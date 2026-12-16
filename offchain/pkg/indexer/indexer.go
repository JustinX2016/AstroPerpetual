// Package indexer polls Tendermint2 block_results & vm/qeval from Gno.land,
// ingests AstroOracle Bolt ticks into OHLCV candles, persists data via pkg/store,
// and serves CORS-enabled REST + SSE endpoints for the AstroPerp trading UI.
package indexer

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/oracle"
	"github.com/astroperpetual/offchain/pkg/store"
)

const (
	maxSSEClients       = 256
	sseKeepaliveTimeout = 20 * time.Second
	defaultCacheTTL     = 3 * time.Second
	maxQEvalConcurrent  = 16
)

var gnoAddrRE = regexp.MustCompile(`^g1[0-9a-z]{38}$`)

type Config struct {
	EngineRealm  string
	VaultRealm   string
	PollInterval time.Duration
	StartHeight  int64
}

type GnoReader interface {
	Status(ctx context.Context) (gno.StatusInfo, error)
	BlockTime(ctx context.Context, height int64) (time.Time, error)
	QEvalJSON(ctx context.Context, expr string, dst any) error
	BlockEvents(ctx context.Context, height int64) ([]gno.GnoEvent, error)
}

type cachedQEval struct {
	data      []byte
	expiresAt time.Time
}

type Service struct {
	cfg             Config
	rpc             GnoReader
	ora             *oracle.Client
	store           store.Store
	synced          atomic.Int64
	lastOK          atomic.Int64
	lastCandlesOK   atomic.Int64
	lastEventsOK    atomic.Int64
	lastVaultOK     atomic.Int64
	lastCandleFlush time.Time
	lastVaultSnap   store.VaultSnapshot
	hasVaultSnap    bool

	qevalSem  chan struct{}
	cacheMu   sync.Mutex
	respCache map[string]cachedQEval

	mu   sync.Mutex
	subs map[chan store.Trade]struct{}
}

func NewService(cfg Config, rpc GnoReader, ora *oracle.Client, st store.Store) *Service {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 3 * time.Second
	}
	return &Service{
		cfg:       cfg,
		rpc:       rpc,
		ora:       ora,
		store:     st,
		qevalSem:  make(chan struct{}, maxQEvalConcurrent),
		respCache: make(map[string]cachedQEval),
		subs:      make(map[chan store.Trade]struct{}),
	}
}

func (s *Service) Run(ctx context.Context) {
	ticker := time.NewTicker(s.cfg.PollInterval)
	defer ticker.Stop()
	if err := s.SyncOnce(ctx); err != nil {
		log.Printf("indexer: sync error: %v", err)
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.SyncOnce(ctx); err != nil {
				log.Printf("indexer: sync error: %v", err)
			}
		}
	}
}

func (s *Service) SyncOnce(ctx context.Context) error {
	st, err := s.rpc.Status(ctx)
	if err != nil {
		return err
	}

	// Poll live markets once via batched Bolt endpoint for OHLC candle ingestion
	var mktsWrap struct {
		Markets []struct {
			MarketID    string `json:"market_id"`
			FeedID      string `json:"feed_id"`
			QuoteFeedID string `json:"quote_feed_id"`
		} `json:"markets"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportMarketsJSON()", &mktsWrap); err != nil {
		log.Printf("indexer: ExportMarketsJSON error: %v", err)
	} else if s.ora != nil {
		ticks, err := s.ora.FetchAllLatest(ctx)
		if err != nil {
			log.Printf("indexer: FetchAllLatest error: %v", err)
		} else {
			ingested := false
			for _, m := range mktsWrap.Markets {
				if m.QuoteFeedID != "" {
					baseTk, okB := ticks[strings.ToUpper(m.FeedID)]
					quoteTk, okQ := ticks[strings.ToUpper(m.QuoteFeedID)]
					if okB && okQ && baseTk.EffectivePrice() > 0 && quoteTk.EffectivePrice() > 0 {
						num := new(big.Int).Mul(new(big.Int).SetUint64(baseTk.EffectivePrice()), big.NewInt(100_000_000))
						ratio := num.Quo(num, new(big.Int).SetUint64(quoteTk.EffectivePrice()))
						if ratio.IsUint64() && ratio.Uint64() > 0 {
							ts := baseTk.EffectiveTimestamp()
							if qt := quoteTk.EffectiveTimestamp(); qt < ts {
								ts = qt
							}
							s.store.AddCandlePrice(m.MarketID, ts, ratio.Uint64(), 0)
							ingested = true
						}
					}
					continue
				}
				if tk, ok := ticks[strings.ToUpper(m.FeedID)]; ok && tk.EffectivePrice() > 0 {
					s.store.AddCandlePrice(m.MarketID, tk.EffectiveTimestamp(), tk.EffectivePrice(), 0)
					ingested = true
				}
			}
			s.lastCandlesOK.Store(time.Now().Unix())
			if ingested && (s.lastCandleFlush.IsZero() || time.Since(s.lastCandleFlush) >= 15*time.Second) {
				if err := s.store.FlushCandles(); err != nil {
					log.Printf("indexer: FlushCandles error: %v", err)
				} else {
					s.lastCandleFlush = time.Now()
				}
			}
		}
	} else {
		s.lastCandlesOK.Store(time.Now().Unix())
	}

	type recentTradeRow struct {
		OrderID     uint64 `json:"order_id"`
		Trader      string `json:"trader"`
		MarketID    string `json:"market_id"`
		Side        string `json:"side"`
		OrderType   string `json:"order_type"`
		SizeUSD     uint64 `json:"size_usd"`
		ExecPrice   uint64 `json:"exec_price"`
		FeeUSD      uint64 `json:"fee_usd"`
		RealizedPnL string `json:"realized_pnl"`
	}
	var recentTradesCache []recentTradeRow
	var recentTradesFetched bool
	backfillLiq := func(tr *store.Trade) {
		if tr.SizeUSD > 0 {
			return
		}
		if !recentTradesFetched {
			recentTradesFetched = true
			var wrap struct {
				Trades []recentTradeRow `json:"trades"`
			}
			if qErr := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportRecentTradesJSON(50)", &wrap); qErr == nil {
				recentTradesCache = wrap.Trades
			}
		}
		for _, rt := range recentTradesCache {
			if rt.Trader == tr.Trader && rt.MarketID == tr.MarketID && rt.Side == tr.Side && rt.ExecPrice == tr.ExecPrice && rt.SizeUSD > 0 {
				tr.SizeUSD = rt.SizeUSD
				if tr.FeeUSD == 0 {
					tr.FeeUSD = rt.FeeUSD
				}
				if tr.RealizedPnL == "" {
					tr.RealizedPnL = rt.RealizedPnL
				}
				break
			}
		}
	}

	cursor := s.store.LastHeight()
	if cursor == 0 {
		if s.cfg.StartHeight > 0 {
			cursor = s.cfg.StartHeight - 1
		} else if st.BlockHeight > 25 {
			cursor = st.BlockHeight - 25
		}
	}

	maxCatchup := int64(25)
	processed := int64(0)
	lastProcessed := cursor
	var blockErr error
	for h := cursor + 1; h <= st.BlockHeight && processed < maxCatchup; h++ {
		evs, err := s.rpc.BlockEvents(ctx, h)
		if err != nil {
			log.Printf("indexer: BlockEvents(%d) error: %v", h, err)
			blockErr = err
			break
		}
		blockTS := st.BlockTime.Unix()
		if h < st.BlockHeight {
			if bt, btErr := s.rpc.BlockTime(ctx, h); btErr == nil && !bt.IsZero() {
				blockTS = bt.Unix()
			}
		}
		for _, ev := range evs {
			if ev.PkgPath != s.cfg.EngineRealm {
				continue
			}
			switch ev.Type {
			case "OrderExecuted":
				oid, _ := strconv.ParseUint(ev.Attrs["order_id"], 10, 64)
				sz, _ := strconv.ParseUint(ev.Attrs["size_usd"], 10, 64)
				px, _ := strconv.ParseUint(ev.Attrs["exec_price"], 10, 64)
				fee, _ := strconv.ParseUint(ev.Attrs["fee_usd"], 10, 64)
				cowMatched, _ := strconv.ParseUint(ev.Attrs["cow_matched_usd"], 10, 64)
				rebateUSD, _ := strconv.ParseUint(ev.Attrs["rebate_usd"], 10, 64)
				tr := store.Trade{
					OrderID:       oid,
					Trader:        ev.Attrs["trader"],
					MarketID:      ev.Attrs["market_id"],
					Side:          ev.Attrs["side"],
					ReduceOnly:    ev.Attrs["reduce_only"] == "true",
					SizeUSD:       sz,
					ExecPrice:     px,
					FeeUSD:        fee,
					CowMatchedUSD: cowMatched,
					RebateUSD:     rebateUSD,
					FeeMode:       ev.Attrs["fee_mode"],
					ClearingMode:  ev.Attrs["clearing_mode"],
					RealizedPnL:   ev.Attrs["realized_pnl"],
					Timestamp:     blockTS,
					BlockHeight:   h,
				}
				if err := s.store.AppendTradeNoSave(tr); err != nil {
					log.Printf("indexer: AppendTradeNoSave(OrderExecuted height=%d order=%d) error: %v", h, oid, err)
				} else {
					s.publishTrade(tr)
				}
			case "PositionSoftLiquidated":
				sz, _ := strconv.ParseUint(ev.Attrs["closed_usd"], 10, 64)
				px, _ := strconv.ParseUint(ev.Attrs["mark_price"], 10, 64)
				bonus, _ := strconv.ParseUint(ev.Attrs["bonus_usd"], 10, 64)
				tr := store.Trade{
					OrderType:   "SOFT_LIQ",
					Trader:      ev.Attrs["trader"],
					MarketID:    ev.Attrs["market_id"],
					Side:        ev.Attrs["side"],
					ReduceOnly:  true,
					SizeUSD:     sz,
					ExecPrice:   px,
					FeeUSD:      bonus,
					RealizedPnL: ev.Attrs["realized_pnl"],
					Timestamp:   blockTS,
					BlockHeight: h,
				}
				if err := s.store.AppendTradeNoSave(tr); err != nil {
					log.Printf("indexer: AppendTradeNoSave(PositionSoftLiquidated height=%d) error: %v", h, err)
				} else {
					s.publishTrade(tr)
				}
			case "PositionLiquidated":
				sz, _ := strconv.ParseUint(ev.Attrs["size_usd"], 10, 64)
				px, _ := strconv.ParseUint(ev.Attrs["mark_price"], 10, 64)
				fee, _ := strconv.ParseUint(ev.Attrs["fee_usd"], 10, 64)
				tr := store.Trade{
					OrderType:    "LIQ",
					ClearingMode: ev.Attrs["kind"],
					Trader:       ev.Attrs["trader"],
					MarketID:     ev.Attrs["market_id"],
					Side:         ev.Attrs["side"],
					ReduceOnly:   true,
					SizeUSD:      sz,
					ExecPrice:    px,
					FeeUSD:       fee,
					RealizedPnL:  ev.Attrs["realized_pnl"],
					Timestamp:    blockTS,
					BlockHeight:  h,
				}
				backfillLiq(&tr)
				if err := s.store.AppendTradeNoSave(tr); err != nil {
					log.Printf("indexer: AppendTradeNoSave(PositionLiquidated height=%d) error: %v", h, err)
				} else {
					s.publishTrade(tr)
				}
			case "RFQFilled":
				nonce, _ := strconv.ParseUint(ev.Attrs["nonce"], 10, 64)
				sz, _ := strconv.ParseUint(ev.Attrs["fill_size_usd"], 10, 64)
				px, _ := strconv.ParseUint(ev.Attrs["quote_price"], 10, 64)
				makerIsBuy := ev.Attrs["maker_is_buy"] == "true"
				makerSide := "SHORT"
				takerSide := "LONG"
				if makerIsBuy {
					makerSide = "LONG"
					takerSide = "SHORT"
				}
				legs := []store.Trade{
					{
						Nonce:        nonce,
						OrderType:    "rfq",
						ClearingMode: "rfq",
						Trader:       ev.Attrs["maker"],
						MarketID:     ev.Attrs["market_id"],
						Side:         makerSide,
						ReduceOnly:   ev.Attrs["maker_reduce_only"] == "true",
						SizeUSD:      sz,
						ExecPrice:    px,
						RealizedPnL:  "0",
						Timestamp:    blockTS,
						BlockHeight:  h,
					},
					{
						Nonce:        nonce,
						OrderType:    "rfq",
						ClearingMode: "rfq",
						Trader:       ev.Attrs["taker"],
						MarketID:     ev.Attrs["market_id"],
						Side:         takerSide,
						ReduceOnly:   ev.Attrs["taker_reduce_only"] == "true",
						SizeUSD:      sz,
						ExecPrice:    px,
						RealizedPnL:  "0",
						Timestamp:    blockTS,
						BlockHeight:  h,
					},
				}
				for _, tr := range legs {
					if tr.Trader == "" {
						continue
					}
					if err := s.store.AppendTradeNoSave(tr); err != nil {
						log.Printf("indexer: AppendTradeNoSave(RFQFilled height=%d nonce=%d) error: %v", h, nonce, err)
					} else {
						s.publishTrade(tr)
					}
				}
			}
		}
		lastProcessed = h
		processed++
	}
	if err := s.store.Flush(); err != nil {
		log.Printf("indexer: Flush error: %v", err)
		return err
	}
	if lastProcessed > cursor {
		if err := s.store.SetLastHeight(lastProcessed); err != nil {
			log.Printf("indexer: SetLastHeight(%d) error: %v", lastProcessed, err)
			return err
		}
		s.synced.Store(lastProcessed)
	}
	if blockErr != nil {
		return blockErr
	}
	s.lastEventsOK.Store(time.Now().Unix())

	// Periodic vault snapshot (on state change or >= 60s cadence)
	var vault struct {
		LPPoolAusdc     uint64 `json:"lp_pool_ausdc"`
		ALPSupply       int64  `json:"alp_total_supply"`
		InsuranceAusdc  uint64 `json:"insurance_ausdc"`
		LossRebateAusdc uint64 `json:"loss_rebate_ausdc"`
		SeniorPoolAusdc uint64 `json:"senior_pool_ausdc"`
		JuniorPoolAusdc uint64 `json:"junior_pool_ausdc"`
		SALPSupply      int64  `json:"salp_total_supply"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.VaultRealm+`.ExportVaultJSON("")`, &vault); err != nil {
		log.Printf("indexer: ExportVaultJSON error: %v", err)
	} else {
		nowSec := time.Now().Unix()
		s.lastVaultOK.Store(nowSec)
		changed := !s.hasVaultSnap ||
			vault.LPPoolAusdc != s.lastVaultSnap.LPPoolAusdc ||
			vault.ALPSupply != s.lastVaultSnap.ALPSupply ||
			vault.InsuranceAusdc != s.lastVaultSnap.InsuranceAusdc ||
			vault.LossRebateAusdc != s.lastVaultSnap.LossRebateAusdc ||
			vault.SeniorPoolAusdc != s.lastVaultSnap.SeniorPoolAusdc ||
			vault.JuniorPoolAusdc != s.lastVaultSnap.JuniorPoolAusdc ||
			vault.SALPSupply != s.lastVaultSnap.SALPSupply
		if changed || nowSec-s.lastVaultSnap.Timestamp >= 60 {
			snap := store.VaultSnapshot{
				Timestamp:       nowSec,
				BlockHeight:     st.BlockHeight,
				LPPoolAusdc:     vault.LPPoolAusdc,
				ALPSupply:       vault.ALPSupply,
				InsuranceAusdc:  vault.InsuranceAusdc,
				LossRebateAusdc: vault.LossRebateAusdc,
				SeniorPoolAusdc: vault.SeniorPoolAusdc,
				JuniorPoolAusdc: vault.JuniorPoolAusdc,
				SALPSupply:      vault.SALPSupply,
			}
			if err := s.store.RecordVaultSnapshot(snap); err != nil {
				log.Printf("indexer: RecordVaultSnapshot error: %v", err)
			} else {
				s.lastVaultSnap = snap
				s.hasVaultSnap = true
			}
		}
	}
	s.lastOK.Store(time.Now().Unix())
	return nil
}

func (s *Service) publishTrade(tr store.Trade) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch := range s.subs {
		select {
		case ch <- tr:
		default:
		}
	}
}

func withCORS(next http.Handler) http.Handler {
	rawOrigin := strings.TrimSpace(os.Getenv("ASTROPERP_CORS_ORIGIN"))
	var allowed []string
	allowAll := false
	if rawOrigin == "" || rawOrigin == "*" {
		allowAll = true
	} else {
		seen := make(map[string]struct{})
		for _, part := range strings.Split(rawOrigin, ",") {
			o := strings.TrimRight(strings.TrimSpace(part), "/")
			if o == "" {
				continue
			}
			if o == "*" {
				allowAll = true
				break
			}
			if _, dup := seen[o]; !dup {
				seen[o] = struct{}{}
				allowed = append(allowed, o)
			}
		}
		if !allowAll && len(allowed) == 0 {
			allowAll = true
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if allowAll {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		} else {
			reqOrigin := strings.TrimRight(strings.TrimSpace(r.Header.Get("Origin")), "/")
			matched := ""
			for _, candidate := range allowed {
				if reqOrigin == candidate {
					matched = candidate
					break
				}
			}
			if matched == "" && reqOrigin == "" && len(allowed) == 1 {
				matched = allowed[0]
			}
			if matched != "" {
				w.Header().Set("Access-Control-Allow-Origin", matched)
			}
			w.Header().Add("Vary", "Origin")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD, OPTIONS")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Service) qevalCachedRaw(ctx context.Context, cacheKey, expr string) ([]byte, error) {
	now := time.Now()
	if s.respCache != nil {
		s.cacheMu.Lock()
		entry, ok := s.respCache[cacheKey]
		s.cacheMu.Unlock()
		if ok && now.Before(entry.expiresAt) {
			return entry.data, nil
		}
	}
	if s.qevalSem != nil {
		select {
		case s.qevalSem <- struct{}{}:
			defer func() { <-s.qevalSem }()
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	var raw json.RawMessage
	if err := s.rpc.QEvalJSON(ctx, expr, &raw); err != nil {
		return nil, err
	}
	if s.respCache != nil {
		s.cacheMu.Lock()
		if len(s.respCache) > 512 {
			for k, v := range s.respCache {
				if !now.Before(v.expiresAt) {
					delete(s.respCache, k)
				}
			}
		}
		s.respCache[cacheKey] = cachedQEval{
			data:      raw,
			expiresAt: time.Now().Add(defaultCacheTTL),
		}
		s.cacheMu.Unlock()
	}
	return raw, nil
}

func parsePageParams(r *http.Request, defLimit, maxLimit int) (int, int) {
	offset := 0
	if raw := strings.TrimSpace(r.URL.Query().Get("offset")); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 {
			offset = v
		}
	}
	limit := defLimit
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 {
			limit = v
		}
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	return offset, limit
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("indexer: writeJSON error: %v", err)
	}
}

func writeRawJSON(w http.ResponseWriter, raw []byte) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func writeRPCError(w http.ResponseWriter, route string, err error) {
	log.Printf("indexer: %s upstream rpc error: %v", route, err)
	http.Error(w, "upstream rpc error", http.StatusBadGateway)
}

func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{
			"status":             "ok",
			"synced_height":      s.synced.Load(),
			"last_height":        s.store.LastHeight(),
			"last_ok_ts":         s.lastOK.Load(),
			"last_candles_ok_ts": s.lastCandlesOK.Load(),
			"last_events_ok_ts":  s.lastEventsOK.Load(),
			"last_vault_ok_ts":   s.lastVaultOK.Load(),
		})
	})
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		if _, err := fmt.Fprintf(w,
			"astroperp_indexer_synced_height %d\n"+
				"astroperp_indexer_last_ok_timestamp %d\n"+
				"astroperp_indexer_last_candles_ok_timestamp %d\n"+
				"astroperp_indexer_last_events_ok_timestamp %d\n"+
				"astroperp_indexer_last_vault_ok_timestamp %d\n",
			s.store.LastHeight(), s.lastOK.Load(), s.lastCandlesOK.Load(), s.lastEventsOK.Load(), s.lastVaultOK.Load(),
		); err != nil {
			log.Printf("indexer: /metrics write error: %v", err)
		}
	})
	mux.HandleFunc("/v1/markets", func(w http.ResponseWriter, r *http.Request) {
		raw, err := s.qevalCachedRaw(r.Context(), "markets", s.cfg.EngineRealm+".ExportMarketsJSON()")
		if err != nil {
			writeRPCError(w, "/v1/markets", err)
			return
		}
		writeRawJSON(w, raw)
	})
	mux.HandleFunc("/v1/trades", func(w http.ResponseWriter, r *http.Request) {
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		writeJSON(w, map[string]any{
			"trades": s.store.Trades(r.URL.Query().Get("market"), r.URL.Query().Get("trader"), limit),
		})
	})
	mux.HandleFunc("/v1/orders", func(w http.ResponseWriter, r *http.Request) {
		offset, limit := parsePageParams(r, 200, 200)
		cacheKey := fmt.Sprintf("orders:%d:%d", offset, limit)
		expr := fmt.Sprintf("%s.ExportPendingOrdersJSON(%d,%d)", s.cfg.EngineRealm, offset, limit)
		raw, err := s.qevalCachedRaw(r.Context(), cacheKey, expr)
		if err != nil {
			writeRPCError(w, "/v1/orders", err)
			return
		}
		writeRawJSON(w, raw)
	})
	mux.HandleFunc("/v1/lp-requests", func(w http.ResponseWriter, r *http.Request) {
		offset, limit := parsePageParams(r, 100, 200)
		cacheKey := fmt.Sprintf("lp_requests:%d:%d", offset, limit)
		expr := fmt.Sprintf("%s.ExportPendingLPRequestsJSON(%d,%d)", s.cfg.EngineRealm, offset, limit)
		raw, err := s.qevalCachedRaw(r.Context(), cacheKey, expr)
		if err != nil {
			writeRPCError(w, "/v1/lp-requests", err)
			return
		}
		writeRawJSON(w, raw)
	})
	mux.HandleFunc("/v1/positions/", func(w http.ResponseWriter, r *http.Request) {
		addr := strings.Trim(strings.TrimPrefix(r.URL.Path, "/v1/positions/"), "/")
		if !gnoAddrRE.MatchString(addr) {
			http.Error(w, "invalid address", http.StatusBadRequest)
			return
		}
		expr := fmt.Sprintf(`%s.ExportPositionsJSON(%q)`, s.cfg.EngineRealm, addr)
		raw, err := s.qevalCachedRaw(r.Context(), "pos:"+addr, expr)
		if err != nil {
			writeRPCError(w, "/v1/positions/", err)
			return
		}
		writeRawJSON(w, raw)
	})
	mux.HandleFunc("/v1/candles/", func(w http.ResponseWriter, r *http.Request) {
		mkt := strings.Trim(strings.TrimPrefix(r.URL.Path, "/v1/candles/"), "/")
		res := r.URL.Query().Get("resolution")
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		writeJSON(w, map[string]any{
			"market_id":  mkt,
			"resolution": res,
			"candles":    s.store.Candles(mkt, res, limit),
		})
	})
	mux.HandleFunc("/v1/funding/", func(w http.ResponseWriter, r *http.Request) {
		mktID := strings.Trim(strings.TrimPrefix(r.URL.Path, "/v1/funding/"), "/")
		raw, err := s.qevalCachedRaw(r.Context(), "markets", s.cfg.EngineRealm+".ExportMarketsJSON()")
		if err != nil {
			writeRPCError(w, "/v1/funding/", err)
			return
		}
		var mkts struct {
			Markets []map[string]any `json:"markets"`
		}
		if err := json.Unmarshal(raw, &mkts); err != nil {
			writeRPCError(w, "/v1/funding/", err)
			return
		}
		for _, m := range mkts.Markets {
			if strings.EqualFold(fmt.Sprint(m["market_id"]), mktID) {
				writeJSON(w, m)
				return
			}
		}
		http.Error(w, "market not found", http.StatusNotFound)
	})
	mux.HandleFunc("/v1/vault/stats", func(w http.ResponseWriter, r *http.Request) {
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		writeJSON(w, map[string]any{"snapshots": s.store.VaultStats(limit)})
	})
	mux.HandleFunc("/v1/leaderboard", func(w http.ResponseWriter, r *http.Request) {
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		writeJSON(w, map[string]any{"entries": s.store.Leaderboard(limit)})
	})
	mux.HandleFunc("/v1/stream", func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		ch := make(chan store.Trade, 32)
		s.mu.Lock()
		if len(s.subs) >= maxSSEClients {
			s.mu.Unlock()
			http.Error(w, "too many stream subscribers", http.StatusServiceUnavailable)
			return
		}
		s.subs[ch] = struct{}{}
		s.mu.Unlock()
		defer func() {
			s.mu.Lock()
			delete(s.subs, ch)
			s.mu.Unlock()
		}()
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		if _, err := fmt.Fprint(w, "retry: 1500\n\n"); err != nil {
			return
		}
		flusher.Flush()
		keepalive := time.NewTicker(sseKeepaliveTimeout)
		defer keepalive.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-keepalive.C:
				if _, err := fmt.Fprint(w, ": keepalive\n\n"); err != nil {
					return
				}
				flusher.Flush()
			case tr := <-ch:
				b, err := json.Marshal(tr)
				if err != nil {
					log.Printf("indexer: marshal sse trade error: %v", err)
					continue
				}
				if _, err := fmt.Fprintf(w, "event: trade\ndata: %s\n\n", b); err != nil {
					return
				}
				flusher.Flush()
			}
		}
	})
	return withCORS(mux)
}
