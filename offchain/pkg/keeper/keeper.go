// Package keeper watches AstroPerp pending orders and open positions on Gno.land,
// batches ready orders via ExecuteOrderBatch, cancels expired Market orders,
// and triggers LiquidateBatch when position equity drops below maintenance margin.
package keeper

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/mathfuzz"
	"github.com/astroperpetual/offchain/pkg/oracle"
)

type Config struct {
	EngineRealm               string
	VaultRealm                string
	PollInterval              time.Duration
	MarketFailBackoff         time.Duration
	FundingInterval           time.Duration
	MinTreasuryRebalanceUgnot uint64
	RebalanceSlippageBps      uint64
	DryRun                    bool
}

type Market struct {
	MarketID          string `json:"market_id"`
	FeedID            string `json:"feed_id"`
	QuoteFeedID       string `json:"quote_feed_id"`
	MaxLegSkewSec     int64  `json:"max_leg_skew_sec"`
	IsRatio           bool   `json:"is_ratio"`
	FeedKey           string `json:"feed_key"`
	MaxLeverageBps    uint64 `json:"max_leverage_bps"`
	MaintMarginBps    uint64 `json:"maint_margin_bps"`
	TakerFeeBps       uint64 `json:"taker_fee_bps"`
	CowFeeDiscountBps uint64 `json:"cow_fee_discount_bps"`
	PnLShareBps       uint64 `json:"pnl_share_bps"`
	SoftLiqFactorBps  uint64 `json:"soft_liq_factor_bps"`
	SoftLiqCloseBps   uint64 `json:"soft_liq_close_bps"`
	SoftLiqBonusBps   uint64 `json:"soft_liq_bonus_bps"`
	MinDelayBlocks    int64  `json:"min_delay_blocks"`
	MaxTickOffset     int64  `json:"max_tick_offset_sec"`
	MaxSettleWin      int64  `json:"max_settle_window_sec"`
	Paused            bool   `json:"paused"`
	LongSizeUSD       uint64 `json:"long_size_usd"`
	ShortSizeUSD      uint64 `json:"short_size_usd"`
	CumFundingLong    string `json:"cum_funding_long"`
	CumFundingShort   string `json:"cum_funding_short"`
	CumBorrowLong     string `json:"cum_borrow_long"`
	CumBorrowShort    string `json:"cum_borrow_short"`
}

func (m Market) IsRatioMarket() bool {
	return m.IsRatio || m.QuoteFeedID != ""
}

func (m Market) EffectiveFeedKey() string {
	if m.FeedKey != "" {
		return m.FeedKey
	}
	if m.QuoteFeedID != "" {
		return m.FeedID + ":" + m.QuoteFeedID
	}
	return m.FeedID
}

func frameRatioObs(baseFeed, basePacked, quoteFeed, quotePacked string) string {
	return baseFeed + "|" + basePacked + "\n" + quoteFeed + "|" + quotePacked
}

func computeRatioPrice(basePrice, quotePrice uint64) (uint64, bool) {
	if basePrice == 0 || quotePrice == 0 {
		return 0, false
	}
	num := new(big.Int).Mul(new(big.Int).SetUint64(basePrice), new(big.Int).SetUint64(mathfuzz.PriceScale))
	res := num.Quo(num, new(big.Int).SetUint64(quotePrice))
	if !res.IsUint64() || res.Uint64() == 0 {
		return 0, false
	}
	return res.Uint64(), true
}

func withinLegSkew(baseTs, quoteTs, maxSkew int64) bool {
	if maxSkew <= 0 {
		return true
	}
	var diff uint64
	if baseTs >= quoteTs {
		diff = uint64(baseTs) - uint64(quoteTs)
	} else {
		diff = uint64(quoteTs) - uint64(baseTs)
	}
	return diff <= uint64(maxSkew)
}

type Order struct {
	OrderID         uint64 `json:"order_id"`
	Trader          string `json:"trader"`
	MarketID        string `json:"market_id"`
	Side            string `json:"side"`
	OrderType       string `json:"order_type"`
	FeeMode         string `json:"fee_mode"`
	ReduceOnly      bool   `json:"reduce_only"`
	CollateralDenom string `json:"collateral_denom"`
	SizeDeltaUSD    uint64 `json:"size_delta_usd"`
	TriggerPrice    uint64 `json:"trigger_price"`
	AcceptablePrice uint64 `json:"acceptable_price"`
	CommitHeight    int64  `json:"commit_height"`
	CommitTime      int64  `json:"commit_time"`
	ExpireTime      int64  `json:"expire_time"`
}

type Position struct {
	Trader             string `json:"trader"`
	MarketID           string `json:"market_id"`
	Side               string `json:"side"`
	CollateralDenom    string `json:"collateral_denom"`
	CollateralAmt      uint64 `json:"collateral_amt"`
	SizeUSD            uint64 `json:"size_usd"`
	SizeBase           uint64 `json:"size_base"`
	EntryPrice         uint64 `json:"entry_price"`
	EntryFundingCum    string `json:"entry_funding_cum"`
	EntryBorrowCum     string `json:"entry_borrow_cum"`
	FeeMode            string `json:"fee_mode"`
	PnLShareBps        uint64 `json:"pnl_share_bps"`
	SkewRebateEligible bool   `json:"skew_rebate_eligible"`
}

type ChainState struct {
	BlockHeight          int64 `json:"block_height"`
	BlockTime            int64 `json:"block_time"`
	Paused               bool  `json:"paused"`
	LPMinDelayBlocks     int64 `json:"lp_min_delay_blocks"`
	LPMaxTickOffsetSec   int64 `json:"lp_max_tick_offset_sec"`
	LPMaxSettleWindowSec int64 `json:"lp_max_settle_window_sec"`
}

type LPRequest struct {
	RequestID    uint64 `json:"request_id"`
	Provider     string `json:"provider"`
	Action       string `json:"action"`
	Tranche      string `json:"tranche"`
	Amount       uint64 `json:"amount"`
	MinOut       uint64 `json:"min_out"`
	CommitHeight int64  `json:"commit_height"`
	CommitTime   int64  `json:"commit_time"`
}

type Broadcaster interface {
	Call(ctx context.Context, pkgPath, fn string, args []string, send string) (string, error)
}

type RPCClient interface {
	QEvalJSON(ctx context.Context, expr string, dst any) error
}

type OracleClient interface {
	FetchTickAfter(ctx context.Context, feedID string, afterTs, maxTs int64) (oracle.Tick, error)
	FetchLatest(ctx context.Context, feedID string) (oracle.Tick, error)
}

const (
	exportPageSize          = 200
	exportMaxPages          = 50
	defaultFailBackoff      = 15 * time.Second
	defaultMarketFailBackoff = 2 * time.Second
)

var batchExecTupleRe = regexp.MustCompile(`\(\s*(\d+)\s+int\b`)

type Service struct {
	cfg               Config
	rpc               RPCClient
	ora               OracleClient
	tx                Broadcaster
	mu                sync.RWMutex
	backoffUntil      map[string]time.Time
	lastFundingAt     map[string]time.Time
	failBackoff       time.Duration
	marketFailBackoff time.Duration
	cycles            atomic.Uint64
	execs             atomic.Uint64
	liqs              atomic.Uint64
	cancs             atomic.Uint64
	fundingSettled    atomic.Uint64
	rebalances        atomic.Uint64
	lpExecs           atomic.Uint64
	lpCancs           atomic.Uint64
	errs              atomic.Uint64
	lastOK            atomic.Int64
	pendingCount      atomic.Int64
	pendingLPCount    atomic.Int64
	openPosCount      atomic.Int64
	oldestPendingAge  atomic.Int64
}

func NewService(cfg Config, rpc RPCClient, ora OracleClient, tx Broadcaster) *Service {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 2 * time.Second
	}
	mktBackoff := cfg.MarketFailBackoff
	if mktBackoff <= 0 {
		mktBackoff = defaultMarketFailBackoff
	}
	return &Service{
		cfg:               cfg,
		rpc:               rpc,
		ora:               ora,
		tx:                tx,
		backoffUntil:      make(map[string]time.Time),
		lastFundingAt:     make(map[string]time.Time),
		failBackoff:       defaultFailBackoff,
		marketFailBackoff: mktBackoff,
	}
}

func (s *Service) inBackoff(key string, now time.Time) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	until, ok := s.backoffUntil[key]
	return ok && now.Before(until)
}

func (s *Service) recordFailure(key string, now time.Time) {
	s.recordFailureWith(key, now, s.failBackoff)
}

func (s *Service) recordFailureWith(key string, now time.Time, d time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.backoffUntil == nil {
		s.backoffUntil = make(map[string]time.Time)
	}
	if len(s.backoffUntil) > 1024 {
		for k, until := range s.backoffUntil {
			if !now.Before(until) {
				delete(s.backoffUntil, k)
			}
		}
	}
	if d <= 0 {
		d = defaultFailBackoff
	}
	s.backoffUntil[key] = now.Add(d)
}

func parseBatchExecutedCount(out string) uint64 {
	trimmed := strings.TrimSpace(out)
	if trimmed == "" || strings.HasPrefix(trimmed, "dry-run:") {
		return 0
	}
	m := batchExecTupleRe.FindStringSubmatch(trimmed)
	if len(m) < 2 {
		return 0
	}
	v, err := strconv.ParseUint(m[1], 10, 64)
	if err != nil {
		return 0
	}
	return v
}

func (s *Service) clearFailure(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.backoffUntil, key)
}

func (s *Service) fetchAllPendingOrders(ctx context.Context) ([]Order, error) {
	var all []Order
	seen := make(map[uint64]struct{})
	offset := 0
	for page := 0; page < exportMaxPages; page++ {
		var wrap struct {
			Total  int     `json:"total"`
			Orders []Order `json:"orders"`
		}
		expr := fmt.Sprintf("%s.ExportPendingOrdersJSON(%d,%d)", s.cfg.EngineRealm, offset, exportPageSize)
		if err := s.rpc.QEvalJSON(ctx, expr, &wrap); err != nil {
			return nil, err
		}
		if len(wrap.Orders) == 0 {
			break
		}
		for _, ord := range wrap.Orders {
			if _, dup := seen[ord.OrderID]; dup {
				continue
			}
			seen[ord.OrderID] = struct{}{}
			all = append(all, ord)
		}
		offset += len(wrap.Orders)
		if offset >= wrap.Total {
			break
		}
	}
	return all, nil
}

func (s *Service) fetchAllOpenPositions(ctx context.Context) ([]Position, error) {
	var all []Position
	seen := make(map[string]struct{})
	offset := 0
	for page := 0; page < exportMaxPages; page++ {
		var wrap struct {
			Total     int        `json:"total"`
			Positions []Position `json:"positions"`
		}
		expr := fmt.Sprintf("%s.ExportAllOpenPositionsJSON(%d,%d)", s.cfg.EngineRealm, offset, exportPageSize)
		if err := s.rpc.QEvalJSON(ctx, expr, &wrap); err != nil {
			return nil, err
		}
		if len(wrap.Positions) == 0 {
			break
		}
		for _, pos := range wrap.Positions {
			k := pos.Trader + "|" + pos.MarketID + "|" + pos.Side
			if _, dup := seen[k]; dup {
				continue
			}
			seen[k] = struct{}{}
			all = append(all, pos)
		}
		offset += len(wrap.Positions)
		if offset >= wrap.Total {
			break
		}
	}
	return all, nil
}

func (s *Service) Run(ctx context.Context) {
	ticker := time.NewTicker(s.cfg.PollInterval)
	defer ticker.Stop()
	_ = s.StepOnce(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_ = s.StepOnce(ctx)
		}
	}
}

func (s *Service) StepOnce(ctx context.Context) error {
	s.cycles.Add(1)

	var st ChainState
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportStateJSON()", &st); err != nil {
		s.errs.Add(1)
		log.Printf("keeper: ExportStateJSON error: %v", err)
		return err
	}
	if st.Paused {
		s.lastOK.Store(time.Now().Unix())
		return nil
	}

	var mktsWrap struct {
		Markets []Market `json:"markets"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.EngineRealm+".ExportMarketsJSON()", &mktsWrap); err != nil {
		s.errs.Add(1)
		log.Printf("keeper: ExportMarketsJSON error: %v", err)
		return err
	}
	mktByID := make(map[string]Market, len(mktsWrap.Markets))
	for _, m := range mktsWrap.Markets {
		mktByID[m.MarketID] = m
	}

	orders, err := s.fetchAllPendingOrders(ctx)
	if err != nil {
		s.errs.Add(1)
		log.Printf("keeper: ExportPendingOrdersJSON error: %v", err)
		return err
	}

	positions, err := s.fetchAllOpenPositions(ctx)
	if err != nil {
		s.errs.Add(1)
		log.Printf("keeper: ExportAllOpenPositionsJSON error: %v", err)
		return err
	}

	var vaultCfg struct {
		UgnotFactorBps       uint64 `json:"ugnot_factor_bps"`
		TreasuryUgnot        uint64 `json:"treasury_ugnot"`
		RebalanceDiscountBps uint64 `json:"rebalance_discount_bps"`
	}
	if err := s.rpc.QEvalJSON(ctx, s.cfg.VaultRealm+`.ExportVaultJSON("")`, &vaultCfg); err != nil {
		log.Printf("keeper: ExportVaultJSON error (using default ugnot_factor_bps=8500): %v", err)
		vaultCfg.UgnotFactorBps = 8500
	}

	wallNow := time.Now()
	now := st.BlockTime
	if now == 0 {
		now = wallNow.Unix()
	}

	s.pendingCount.Store(int64(len(orders)))
	s.openPosCount.Store(int64(len(positions)))
	var maxAge int64
	for _, ord := range orders {
		if ord.CommitTime > 0 && now > ord.CommitTime {
			age := now - ord.CommitTime
			if age > maxAge {
				maxAge = age
			}
		}
	}
	s.oldestPendingAge.Store(maxAge)

	// Group ready orders separately for MARKET (causal window) and conditional (LIMIT/TP/SL)
	// so a stale or unfillable MARKET order never starves conditional orders on the same feed.
	readyMarketByFeed := make(map[string][]Order)
	readyCondByFeed := make(map[string][]Order)
	for _, ord := range orders {
		mkt, ok := mktByID[ord.MarketID]
		if !ok || mkt.Paused {
			continue
		}
		var expired bool
		if ord.OrderType == "MARKET" {
			expireAt := ord.ExpireTime
			if expireAt == 0 {
				expireAt = ord.CommitTime + mkt.MaxSettleWin
			}
			expired = now > expireAt
		} else {
			expired = ord.ExpireTime > 0 && now > ord.ExpireTime
		}
		if expired {
			cancelKey := "cancel:" + strconv.FormatUint(ord.OrderID, 10)
			if s.inBackoff(cancelKey, wallNow) {
				continue
			}
			out, err := s.tx.Call(ctx, s.cfg.EngineRealm, "CancelOrder", []string{strconv.FormatUint(ord.OrderID, 10)}, "")
			if err == nil {
				s.clearFailure(cancelKey)
				s.cancs.Add(1)
				log.Printf("keeper: cancelled expired %s order #%d (%s): %s", ord.OrderType, ord.OrderID, ord.MarketID, out)
			} else {
				s.recordFailure(cancelKey, wallNow)
				s.errs.Add(1)
				log.Printf("keeper: CancelOrder #%d failed: %v", ord.OrderID, err)
			}
			continue
		}
		orderKey := "order:" + strconv.FormatUint(ord.OrderID, 10)
		if s.inBackoff(orderKey, wallNow) {
			continue
		}
		if st.BlockHeight < ord.CommitHeight+mkt.MinDelayBlocks {
			continue
		}
		feedKey := mkt.EffectiveFeedKey()
		if ord.OrderType == "MARKET" {
			readyMarketByFeed[feedKey] = append(readyMarketByFeed[feedKey], ord)
		} else {
			readyCondByFeed[feedKey] = append(readyCondByFeed[feedKey], ord)
		}
	}

	// Per-cycle oracle cache including negative caching of failed fetches.
	type tickResult struct {
		tick oracle.Tick
		err  error
	}
	tickCache := make(map[string]tickResult)
	getTick := func(fid string) (oracle.Tick, error) {
		if res, exists := tickCache[fid]; exists {
			return res.tick, res.err
		}
		tk, err := s.ora.FetchLatest(ctx, fid)
		tickCache[fid] = tickResult{tick: tk, err: err}
		return tk, err
	}
	var (
		gnotFetched bool
		gnotTick    oracle.Tick
		gnotErr     error
	)
	getGnot := func() (oracle.Tick, error) {
		if gnotFetched {
			return gnotTick, gnotErr
		}
		gnotTick, gnotErr = getTick("GNOT/USD")
		gnotFetched = true
		return gnotTick, gnotErr
	}

	type windowKey struct {
		afterTs int64
		maxTs   int64
	}

	// Batch execute MARKET orders per feed key, advancing past anchors whose causal tick fetch fails
	// so one missing window cannot head-of-line block newer MARKET orders on the same feed.
	for feedKey, list := range readyMarketByFeed {
		sort.Slice(list, func(i, j int) bool {
			if list[i].CommitTime != list[j].CommitTime {
				return list[i].CommitTime < list[j].CommitTime
			}
			return list[i].OrderID < list[j].OrderID
		})
		triedWindows := make(map[windowKey]struct{}, len(list))
		var (
			readyIDs      []string
			needGnot      bool
			packedFeedObs string
		)
		for _, anchor := range list {
			anchorMkt := mktByID[anchor.MarketID]
			afterTs := anchor.CommitTime
			var maxTs int64
			if anchorMkt.MaxTickOffset > 0 {
				maxTs = anchor.CommitTime + anchorMkt.MaxTickOffset
			}
			wk := windowKey{afterTs: afterTs, maxTs: maxTs}
			if _, seen := triedWindows[wk]; seen {
				continue
			}
			triedWindows[wk] = struct{}{}

			var minLegTs, maxLegTs int64
			var candidateObs string
			if anchorMkt.IsRatioMarket() {
				baseTk, err := s.ora.FetchTickAfter(ctx, anchorMkt.FeedID, afterTs, maxTs)
				if err != nil {
					log.Printf("keeper: FetchTickAfter(%s, after=%d, max=%d) skipped: %v", anchorMkt.FeedID, afterTs, maxTs, err)
					continue
				}
				quoteTk, err := s.ora.FetchTickAfter(ctx, anchorMkt.QuoteFeedID, afterTs, maxTs)
				if err != nil {
					log.Printf("keeper: FetchTickAfter(%s, after=%d, max=%d) skipped: %v", anchorMkt.QuoteFeedID, afterTs, maxTs, err)
					continue
				}
				bTs := baseTk.EffectiveTimestamp()
				qTs := quoteTk.EffectiveTimestamp()
				if !withinLegSkew(bTs, qTs, anchorMkt.MaxLegSkewSec) {
					log.Printf("keeper: ratio skew exceeded for %s (%d vs %d, max=%d)", feedKey, bTs, qTs, anchorMkt.MaxLegSkewSec)
					continue
				}
				minLegTs, maxLegTs = bTs, qTs
				if qTs < minLegTs {
					minLegTs = qTs
					maxLegTs = bTs
				}
				candidateObs = frameRatioObs(anchorMkt.FeedID, baseTk.PackedObservations, anchorMkt.QuoteFeedID, quoteTk.PackedObservations)
			} else {
				tk, err := s.ora.FetchTickAfter(ctx, anchorMkt.FeedID, afterTs, maxTs)
				if err != nil {
					log.Printf("keeper: FetchTickAfter(%s, after=%d, max=%d) skipped: %v", anchorMkt.FeedID, afterTs, maxTs, err)
					continue
				}
				minLegTs = tk.EffectiveTimestamp()
				maxLegTs = minLegTs
				candidateObs = tk.PackedObservations
			}

			readyIDs = readyIDs[:0]
			needGnot = false
			for _, ord := range list {
				mkt := mktByID[ord.MarketID]
				if minLegTs <= ord.CommitTime || (mkt.MaxTickOffset > 0 && maxLegTs > ord.CommitTime+mkt.MaxTickOffset) {
					continue
				}
				if ord.CollateralDenom == "ugnot" && mkt.FeedID != "GNOT/USD" && mkt.QuoteFeedID != "GNOT/USD" {
					needGnot = true
				}
				readyIDs = append(readyIDs, strconv.FormatUint(ord.OrderID, 10))
				if len(readyIDs) >= 32 {
					break
				}
			}
			if len(readyIDs) > 0 {
				packedFeedObs = candidateObs
				break
			}
		}
		if len(readyIDs) == 0 {
			continue
		}

		gnotObs := ""
		if needGnot {
			gtk, err := getGnot()
			if err != nil {
				log.Printf("keeper: FetchLatest(GNOT/USD) error for batch %v: %v", readyIDs, err)
				continue
			}
			gnotObs = gtk.PackedObservations
		}

		csvIDs := strings.Join(readyIDs, ",")
		if out, err := s.tx.Call(
			ctx,
			s.cfg.EngineRealm,
			"ExecuteOrderBatch",
			[]string{feedKey, csvIDs, packedFeedObs, gnotObs},
			"",
		); err != nil {
			for _, id := range readyIDs {
				s.recordFailureWith("order:"+id, wallNow, s.marketFailBackoff)
			}
			s.errs.Add(1)
			log.Printf("keeper: ExecuteOrderBatch(market %s ids=[%s]) failed: %v", feedKey, csvIDs, err)
		} else {
			for _, id := range readyIDs {
				s.clearFailure("order:" + id)
			}
			s.execs.Add(parseBatchExecutedCount(out))
			log.Printf("keeper: ExecuteOrderBatch(market %s ids=[%s]) ok: %s", feedKey, csvIDs, out)
		}
	}

	// Batch execute conditional LIMIT / TP / SL orders per feed key
	for feedKey, list := range readyCondByFeed {
		anchorMkt := mktByID[list[0].MarketID]
		var price uint64
		var packedFeedObs string
		if anchorMkt.IsRatioMarket() {
			baseTk, err := getTick(anchorMkt.FeedID)
			if err != nil {
				log.Printf("keeper: FetchLatest(%s) error for conditionals: %v", anchorMkt.FeedID, err)
				continue
			}
			quoteTk, err := getTick(anchorMkt.QuoteFeedID)
			if err != nil {
				log.Printf("keeper: FetchLatest(%s) error for conditionals: %v", anchorMkt.QuoteFeedID, err)
				continue
			}
			if !withinLegSkew(baseTk.EffectiveTimestamp(), quoteTk.EffectiveTimestamp(), anchorMkt.MaxLegSkewSec) {
				continue
			}
			syn, ok := computeRatioPrice(baseTk.EffectivePrice(), quoteTk.EffectivePrice())
			if !ok {
				continue
			}
			price = syn
			packedFeedObs = frameRatioObs(anchorMkt.FeedID, baseTk.PackedObservations, anchorMkt.QuoteFeedID, quoteTk.PackedObservations)
		} else {
			tk, err := getTick(anchorMkt.FeedID)
			if err != nil {
				log.Printf("keeper: FetchLatest(%s) error for conditionals: %v", anchorMkt.FeedID, err)
				continue
			}
			price = tk.EffectivePrice()
			packedFeedObs = tk.PackedObservations
		}
		var readyIDs []string
		var needGnot bool
		for _, ord := range list {
			if !checkTrigger(ord, price) {
				continue
			}
			mkt := mktByID[ord.MarketID]
			if ord.CollateralDenom == "ugnot" && mkt.FeedID != "GNOT/USD" && mkt.QuoteFeedID != "GNOT/USD" {
				needGnot = true
			}
			readyIDs = append(readyIDs, strconv.FormatUint(ord.OrderID, 10))
			if len(readyIDs) >= 32 {
				break
			}
		}
		if len(readyIDs) == 0 {
			continue
		}

		gnotObs := ""
		if needGnot {
			gtk, err := getGnot()
			if err != nil {
				log.Printf("keeper: FetchLatest(GNOT/USD) error for cond batch %v: %v", readyIDs, err)
				continue
			}
			gnotObs = gtk.PackedObservations
		}

		csvIDs := strings.Join(readyIDs, ",")
		if out, err := s.tx.Call(
			ctx,
			s.cfg.EngineRealm,
			"ExecuteOrderBatch",
			[]string{feedKey, csvIDs, packedFeedObs, gnotObs},
			"",
		); err != nil {
			for _, id := range readyIDs {
				s.recordFailure("order:"+id, wallNow)
			}
			s.errs.Add(1)
			log.Printf("keeper: ExecuteOrderBatch(cond %s ids=[%s]) failed: %v", feedKey, csvIDs, err)
		} else {
			for _, id := range readyIDs {
				s.clearFailure("order:" + id)
			}
			s.execs.Add(parseBatchExecutedCount(out))
			log.Printf("keeper: ExecuteOrderBatch(cond %s ids=[%s]) ok: %s", feedKey, csvIDs, out)
		}
	}

	// Scan open positions for liquidations grouped by marketID
	type liqCandidate struct {
		spec     string
		needGnot bool
	}
	liqByMarket := make(map[string][]liqCandidate)
	for _, pos := range positions {
		mkt, ok := mktByID[pos.MarketID]
		if !ok || mkt.Paused {
			continue
		}
		spec := pos.Trader + ":" + pos.Side
		if s.inBackoff("liq:"+pos.MarketID+":"+spec, wallNow) {
			continue
		}
		baseTk, err := getTick(mkt.FeedID)
		if err != nil {
			continue
		}
		markPrice := baseTk.EffectivePrice()
		var quotePrice uint64
		if mkt.IsRatioMarket() {
			quoteTk, err := getTick(mkt.QuoteFeedID)
			if err != nil {
				continue
			}
			if !withinLegSkew(baseTk.EffectiveTimestamp(), quoteTk.EffectiveTimestamp(), mkt.MaxLegSkewSec) {
				continue
			}
			quotePrice = quoteTk.EffectivePrice()
			syn, ok := computeRatioPrice(markPrice, quotePrice)
			if !ok {
				continue
			}
			markPrice = syn
		}
		var gnotPrice uint64
		var posNeedsGnot bool
		if pos.CollateralDenom == "ugnot" {
			if mkt.FeedID == "GNOT/USD" {
				gnotPrice = baseTk.EffectivePrice()
			} else if mkt.IsRatioMarket() && mkt.QuoteFeedID == "GNOT/USD" {
				gnotPrice = quotePrice
			} else {
				gtk, err := getGnot()
				if err != nil {
					continue
				}
				gnotPrice = gtk.EffectivePrice()
				posNeedsGnot = true
			}
		}
		if IsLikelyLiquidatable(pos, mkt, markPrice, gnotPrice, vaultCfg.UgnotFactorBps) {
			liqByMarket[pos.MarketID] = append(liqByMarket[pos.MarketID], liqCandidate{
				spec:     spec,
				needGnot: posNeedsGnot,
			})
		}
	}

	needGnotByMarket := make(map[string]bool, len(liqByMarket))
	for mktID, cands := range liqByMarket {
		if len(cands) > 32 {
			cands = cands[:32]
		}
		specs := make([]string, 0, len(cands))
		for _, c := range cands {
			if c.needGnot {
				needGnotByMarket[mktID] = true
			}
			specs = append(specs, c.spec)
		}
		gnotObs := ""
		if needGnotByMarket[mktID] {
			gtk, err := getGnot()
			if err != nil {
				log.Printf("keeper: FetchLatest(GNOT/USD) error for liquidation batch %s: %v", mktID, err)
				filtered := make([]string, 0, len(cands))
				for _, c := range cands {
					if !c.needGnot {
						filtered = append(filtered, c.spec)
					}
				}
				if len(filtered) == 0 {
					continue
				}
				specs = filtered
			} else {
				gnotObs = gtk.PackedObservations
			}
		}
		mkt := mktByID[mktID]
		baseTk := tickCache[mkt.FeedID].tick
		packedObs := baseTk.PackedObservations
		if mkt.IsRatioMarket() {
			quoteTk := tickCache[mkt.QuoteFeedID].tick
			packedObs = frameRatioObs(mkt.FeedID, baseTk.PackedObservations, mkt.QuoteFeedID, quoteTk.PackedObservations)
		}
		if out, err := s.tx.Call(
			ctx,
			s.cfg.EngineRealm,
			"LiquidateBatch",
			[]string{mktID, strings.Join(specs, ","), packedObs, gnotObs},
			"",
		); err != nil {
			for _, spec := range specs {
				s.recordFailure("liq:"+mktID+":"+spec, wallNow)
			}
			s.errs.Add(1)
			log.Printf("keeper: LiquidateBatch(%s) failed: %v", mktID, err)
		} else {
			for _, spec := range specs {
				s.clearFailure("liq:" + mktID + ":" + spec)
			}
			s.liqs.Add(uint64(len(specs)))
			log.Printf("keeper: LiquidateBatch(%s count=%d) ok: %s", mktID, len(specs), out)
		}
	}

	// Process queued 2-phase commit-reveal LP requests
	if st.LPMaxSettleWindowSec > 0 {
		s.processLPRequests(ctx, st, mktsWrap.Markets, now, wallNow)
	}

	// Periodic SettleFunding on active markets with open OI
	if s.cfg.FundingInterval > 0 {
		for _, mkt := range mktsWrap.Markets {
			if mkt.Paused || (mkt.LongSizeUSD == 0 && mkt.ShortSizeUSD == 0) {
				continue
			}
			fKey := "funding:" + mkt.MarketID
			if s.inBackoff(fKey, wallNow) {
				continue
			}
			s.mu.RLock()
			lastAt, seen := s.lastFundingAt[mkt.MarketID]
			s.mu.RUnlock()
			if seen && wallNow.Sub(lastAt) < s.cfg.FundingInterval {
				continue
			}
			out, err := s.tx.Call(ctx, s.cfg.EngineRealm, "SettleFunding", []string{mkt.MarketID}, "")
			if err != nil {
				s.recordFailure(fKey, wallNow)
				s.errs.Add(1)
				log.Printf("keeper: SettleFunding(%s) failed: %v", mkt.MarketID, err)
			} else {
				s.clearFailure(fKey)
				s.mu.Lock()
				if s.lastFundingAt == nil {
					s.lastFundingAt = make(map[string]time.Time)
				}
				s.lastFundingAt[mkt.MarketID] = wallNow
				s.mu.Unlock()
				s.fundingSettled.Add(1)
				log.Printf("keeper: SettleFunding(%s) ok: %s", mkt.MarketID, out)
			}
		}
	}

	// Optional BuyTreasuryUgnot rebalance when seized ugnot exceeds configured threshold
	if s.cfg.MinTreasuryRebalanceUgnot > 0 && vaultCfg.TreasuryUgnot >= s.cfg.MinTreasuryRebalanceUgnot {
		const rebKey = "rebalance:ugnot"
		if !s.inBackoff(rebKey, wallNow) {
			gtk, err := getGnot()
			if err != nil {
				log.Printf("keeper: FetchLatest(GNOT/USD) error for treasury rebalance: %v", err)
			} else if gnotPrice := gtk.EffectivePrice(); gnotPrice > 0 {
				bpsScale := new(big.Int).SetUint64(mathfuzz.BpsScale)
				discBps := mathfuzz.BpsScale
				if vaultCfg.RebalanceDiscountBps < mathfuzz.BpsScale {
					discBps = mathfuzz.BpsScale - vaultCfg.RebalanceDiscountBps
				}
				discPrice := ceilDivBig(new(big.Int).Mul(new(big.Int).SetUint64(gnotPrice), new(big.Int).SetUint64(discBps)), bpsScale)
				if discPrice.Sign() > 0 {
					denom := new(big.Int).Mul(new(big.Int).SetUint64(mathfuzz.TokenScale), big.NewInt(100))
					ausdcBig := new(big.Int).Quo(new(big.Int).Mul(new(big.Int).SetUint64(vaultCfg.TreasuryUgnot), discPrice), denom)
					if ausdcBig.Sign() > 0 && ausdcBig.IsUint64() {
						ausdcIn := ausdcBig.Uint64()
						usdIn := new(big.Int).Mul(ausdcBig, big.NewInt(100))
						expUgnotBig := new(big.Int).Quo(new(big.Int).Mul(usdIn, new(big.Int).SetUint64(mathfuzz.TokenScale)), discPrice)
						if expUgnotBig.IsUint64() {
							expUgnot := expUgnotBig.Uint64()
							if expUgnot > 0 && expUgnot <= vaultCfg.TreasuryUgnot {
								slipBps := s.cfg.RebalanceSlippageBps
								if slipBps == 0 {
									slipBps = 50
								}
								if slipBps >= mathfuzz.BpsScale {
									slipBps = mathfuzz.BpsScale - 1
								}
								minUgnotBig := new(big.Int).Quo(
									new(big.Int).Mul(expUgnotBig, new(big.Int).SetUint64(mathfuzz.BpsScale-slipBps)),
									bpsScale,
								)
								minUgnotOut := uint64(1)
								if minUgnotBig.Sign() > 0 && minUgnotBig.IsUint64() {
									minUgnotOut = minUgnotBig.Uint64()
								}
								out, callErr := s.tx.Call(
									ctx,
									s.cfg.VaultRealm,
									"BuyTreasuryUgnot",
									[]string{
										strconv.FormatUint(ausdcIn, 10),
										strconv.FormatUint(minUgnotOut, 10),
										gtk.PackedObservations,
									},
									"",
								)
								if callErr != nil {
									s.recordFailure(rebKey, wallNow)
									s.errs.Add(1)
									log.Printf("keeper: BuyTreasuryUgnot(ausdc=%d min=%d) failed: %v", ausdcIn, minUgnotOut, callErr)
								} else {
									s.clearFailure(rebKey)
									s.rebalances.Add(1)
									log.Printf("keeper: BuyTreasuryUgnot(ausdc=%d min=%d) ok: %s", ausdcIn, minUgnotOut, out)
								}
							}
						}
					}
				}
			}
		}
	}

	s.lastOK.Store(time.Now().Unix())
	return nil
}

func (s *Service) fetchAllPendingLPRequests(ctx context.Context) ([]LPRequest, error) {
	var all []LPRequest
	seen := make(map[uint64]struct{})
	offset := 0
	for page := 0; page < exportMaxPages; page++ {
		var wrap struct {
			Total    int         `json:"total"`
			Requests []LPRequest `json:"requests"`
		}
		expr := fmt.Sprintf("%s.ExportPendingLPRequestsJSON(%d,%d)", s.cfg.EngineRealm, offset, exportPageSize)
		if err := s.rpc.QEvalJSON(ctx, expr, &wrap); err != nil {
			return nil, err
		}
		if len(wrap.Requests) == 0 {
			break
		}
		for _, req := range wrap.Requests {
			if _, dup := seen[req.RequestID]; dup {
				continue
			}
			seen[req.RequestID] = struct{}{}
			all = append(all, req)
		}
		offset += len(wrap.Requests)
		if (wrap.Total > 0 && offset >= wrap.Total) || len(wrap.Requests) < exportPageSize {
			break
		}
	}
	return all, nil
}

func (s *Service) processLPRequests(ctx context.Context, st ChainState, markets []Market, now int64, wallNow time.Time) {
	requests, err := s.fetchAllPendingLPRequests(ctx)
	if err != nil {
		s.errs.Add(1)
		log.Printf("keeper: ExportPendingLPRequestsJSON failed: %v", err)
		return
	}
	s.pendingLPCount.Store(int64(len(requests)))
	if len(requests) == 0 {
		return
	}

	feedSet := make(map[string]struct{})
	var activeRatios []Market
	for _, mkt := range markets {
		if mkt.LongSizeUSD == 0 && mkt.ShortSizeUSD == 0 {
			continue
		}
		feedSet[mkt.FeedID] = struct{}{}
		if mkt.IsRatioMarket() {
			feedSet[mkt.QuoteFeedID] = struct{}{}
			activeRatios = append(activeRatios, mkt)
		}
	}
	feedIDs := make([]string, 0, len(feedSet))
	for fid := range feedSet {
		feedIDs = append(feedIDs, fid)
	}
	sort.Strings(feedIDs)

	maxTickOff := st.LPMaxTickOffsetSec
	if maxTickOff <= 0 {
		maxTickOff = 10
	}

	type lpWinKey struct {
		feedID     string
		commitTime int64
	}
	type lpWinRes struct {
		tick oracle.Tick
		err  error
	}
	tickWinCache := make(map[lpWinKey]lpWinRes)
	getWinTick := func(fid string, commitTime int64) (oracle.Tick, error) {
		k := lpWinKey{feedID: fid, commitTime: commitTime}
		if res, ok := tickWinCache[k]; ok {
			return res.tick, res.err
		}
		// FetchTickAfter accepts timestamps strictly > afterTs; passing commitTime allows [commitTime+1..commitTime+maxTickOff].
		tk, err := s.ora.FetchTickAfter(ctx, fid, commitTime, commitTime+maxTickOff)
		tickWinCache[k] = lpWinRes{tick: tk, err: err}
		return tk, err
	}

	for _, req := range requests {
		idStr := strconv.FormatUint(req.RequestID, 10)
		if now > req.CommitTime+st.LPMaxSettleWindowSec {
			cancKey := "lpcancel:" + idStr
			if s.inBackoff(cancKey, wallNow) {
				continue
			}
			out, err := s.tx.Call(ctx, s.cfg.EngineRealm, "CancelExpiredLPRequest", []string{idStr}, "")
			if err != nil {
				s.recordFailure(cancKey, wallNow)
				s.errs.Add(1)
				log.Printf("keeper: CancelExpiredLPRequest #%d failed: %v", req.RequestID, err)
			} else {
				s.clearFailure(cancKey)
				s.lpCancs.Add(1)
				log.Printf("keeper: CancelExpiredLPRequest #%d ok: %s", req.RequestID, out)
			}
			continue
		}

		if st.BlockHeight < req.CommitHeight+st.LPMinDelayBlocks {
			continue
		}
		execKey := "lpexec:" + idStr
		if s.inBackoff(execKey, wallNow) {
			continue
		}

		ticksByFeed := make(map[string]oracle.Tick, len(feedIDs))
		lines := make([]string, 0, len(feedIDs))
		ready := true
		for _, fid := range feedIDs {
			tk, err := getWinTick(fid, req.CommitTime)
			if err != nil {
				log.Printf("keeper: FetchTickAfter(%s, commit=%d) for LP req #%d skipped: %v", fid, req.CommitTime, req.RequestID, err)
				ready = false
				break
			}
			ticksByFeed[fid] = tk
			lines = append(lines, fid+"|"+tk.PackedObservations)
		}
		if !ready {
			continue
		}
		for _, rm := range activeRatios {
			baseTk := ticksByFeed[rm.FeedID]
			quoteTk := ticksByFeed[rm.QuoteFeedID]
			if !withinLegSkew(baseTk.EffectiveTimestamp(), quoteTk.EffectiveTimestamp(), rm.MaxLegSkewSec) {
				log.Printf("keeper: LP req #%d skipped due to ratio leg skew %s", req.RequestID, rm.MarketID)
				ready = false
				break
			}
		}
		if !ready {
			continue
		}

		packedBatch := strings.Join(lines, "\n")
		out, err := s.tx.Call(ctx, s.cfg.EngineRealm, "ExecuteLPRequest", []string{idStr, packedBatch}, "")
		if err != nil {
			s.recordFailureWith(execKey, wallNow, s.marketFailBackoff)
			s.errs.Add(1)
			log.Printf("keeper: ExecuteLPRequest #%d failed: %v", req.RequestID, err)
		} else {
			s.clearFailure(execKey)
			s.lpExecs.Add(1)
			log.Printf("keeper: ExecuteLPRequest #%d ok: %s", req.RequestID, out)
		}
	}
}

func checkTrigger(ord Order, markPrice uint64) bool {
	if markPrice == 0 || ord.TriggerPrice == 0 {
		return false
	}
	switch ord.OrderType {
	case "LIMIT":
		isBuy := (ord.Side == "LONG") != ord.ReduceOnly
		if isBuy {
			return markPrice <= ord.TriggerPrice
		}
		return markPrice >= ord.TriggerPrice
	case "TP":
		if ord.Side == "LONG" {
			return markPrice >= ord.TriggerPrice
		}
		return markPrice <= ord.TriggerPrice
	case "SL":
		if ord.Side == "LONG" {
			return markPrice <= ord.TriggerPrice
		}
		return markPrice >= ord.TriggerPrice
	default:
		return false
	}
}

// ceilDivBig returns ceil(num / den) for den > 0 (rounding toward +infinity).
func ceilDivBig(num, den *big.Int) *big.Int {
	q, r := new(big.Int).QuoRem(num, den, new(big.Int))
	if r.Sign() > 0 {
		q.Add(q, big.NewInt(1))
	}
	return q
}

func parseBigIntOrZero(raw string) (*big.Int, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return new(big.Int), true
	}
	v, ok := new(big.Int).SetString(s, 10)
	return v, ok
}

// IsLikelyLiquidatable checks position equity vs maintenance margin using exact big.Int arithmetic.
func IsLikelyLiquidatable(pos Position, mkt Market, markPrice, gnotPrice, ugnotFactorBps uint64) bool {
	if pos.SizeBase == 0 || pos.SizeUSD == 0 || markPrice == 0 {
		return false
	}
	pnl, ok := mathfuzz.PositionPnLUSD(pos.Side == "LONG", pos.SizeUSD, pos.SizeBase, markPrice)
	if !ok {
		return false
	}
	bpsScale := new(big.Int).SetUint64(mathfuzz.BpsScale)
	collUSD := new(big.Int)
	if pos.CollateralDenom == "ausdc" {
		collUSD.Mul(new(big.Int).SetUint64(pos.CollateralAmt), big.NewInt(100))
	} else if pos.CollateralDenom == "ugnot" {
		if pos.CollateralAmt > 0 && gnotPrice == 0 {
			return false
		}
		if gnotPrice > 0 {
			collUSD.Mul(new(big.Int).SetUint64(pos.CollateralAmt), new(big.Int).SetUint64(gnotPrice))
			collUSD.Quo(collUSD, new(big.Int).SetUint64(mathfuzz.TokenScale))
			collUSD.Mul(collUSD, new(big.Int).SetUint64(ugnotFactorBps))
			collUSD.Quo(collUSD, bpsScale)
		}
	}

	entryFund, ok := parseBigIntOrZero(pos.EntryFundingCum)
	if !ok {
		return false
	}
	entryBorrow, ok := parseBigIntOrZero(pos.EntryBorrowCum)
	if !ok {
		return false
	}
	curFundStr, curBorrowStr := mkt.CumFundingShort, mkt.CumBorrowShort
	if pos.Side == "LONG" {
		curFundStr, curBorrowStr = mkt.CumFundingLong, mkt.CumBorrowLong
	}
	curFund, ok := parseBigIntOrZero(curFundStr)
	if !ok {
		return false
	}
	curBorrow, ok := parseBigIntOrZero(curBorrowStr)
	if !ok {
		return false
	}
	accScale := new(big.Int).SetUint64(mathfuzz.AccScale)
	fundDelta := new(big.Int).Sub(curFund, entryFund)
	fundOwed := ceilDivBig(new(big.Int).Mul(fundDelta, new(big.Int).SetUint64(pos.SizeBase)), accScale)
	borrowOwed := new(big.Int)
	borrowDelta := new(big.Int).Sub(curBorrow, entryBorrow)
	if borrowDelta.Sign() > 0 {
		borrowOwed = ceilDivBig(new(big.Int).Mul(borrowDelta, new(big.Int).SetUint64(pos.SizeUSD)), accScale)
	}

	pnlBig := new(big.Int).SetUint64(pnl.Mag.Hi)
	pnlBig.Lsh(pnlBig, 64)
	pnlBig.Or(pnlBig, new(big.Int).SetUint64(pnl.Mag.Lo))
	if pnl.IsNeg() {
		pnlBig.Neg(pnlBig)
	}
	curNotional := ceilDivBig(
		new(big.Int).Mul(new(big.Int).SetUint64(pos.SizeBase), new(big.Int).SetUint64(markPrice)),
		new(big.Int).SetUint64(mathfuzz.PriceScale),
	)
	closeFee := ceilDivBig(
		new(big.Int).Mul(curNotional, new(big.Int).SetUint64(mkt.TakerFeeBps)),
		bpsScale,
	)
	if pos.FeeMode == "PNL_SHARE" {
		preFee := new(big.Int).Set(pnlBig)
		preFee.Sub(preFee, fundOwed)
		preFee.Sub(preFee, borrowOwed)
		if preFee.Sign() > 0 {
			shareBps := pos.PnLShareBps
			if shareBps == 0 {
				shareBps = mkt.PnLShareBps
			}
			if shareBps > 0 {
				shareFee := ceilDivBig(new(big.Int).Mul(preFee, new(big.Int).SetUint64(shareBps)), bpsScale)
				if shareFee.Cmp(closeFee) > 0 {
					closeFee = shareFee
				}
			}
		}
	}

	equity := new(big.Int).Set(collUSD)
	equity.Add(equity, pnlBig)
	equity.Sub(equity, fundOwed)
	equity.Sub(equity, borrowOwed)
	equity.Sub(equity, closeFee)

	maintBase := curNotional
	if sizeBig := new(big.Int).SetUint64(pos.SizeUSD); sizeBig.Cmp(maintBase) > 0 {
		maintBase = sizeBig
	}
	effectiveMMRBps := new(big.Int).SetUint64(mkt.MaintMarginBps)
	if mkt.SoftLiqFactorBps > mathfuzz.BpsScale {
		softMMR := ceilDivBig(
			new(big.Int).Mul(new(big.Int).SetUint64(mkt.MaintMarginBps), new(big.Int).SetUint64(mkt.SoftLiqFactorBps)),
			bpsScale,
		)
		if softMMR.Cmp(effectiveMMRBps) > 0 {
			effectiveMMRBps = softMMR
		}
	}
	maint := ceilDivBig(new(big.Int).Mul(maintBase, effectiveMMRBps), bpsScale)

	return equity.Cmp(maint) <= 0
}

func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status":                 "ok",
			"dry_run":                s.cfg.DryRun,
			"cycles":                 s.cycles.Load(),
			"executed":               s.execs.Load(),
			"liquidated":             s.liqs.Load(),
			"cancelled":              s.cancs.Load(),
			"funding_settled":        s.fundingSettled.Load(),
			"rebalances":             s.rebalances.Load(),
			"lp_executed":            s.lpExecs.Load(),
			"lp_cancelled":           s.lpCancs.Load(),
			"errors":                 s.errs.Load(),
			"last_ok_ts":             s.lastOK.Load(),
			"pending_orders":         s.pendingCount.Load(),
			"pending_lp_requests":    s.pendingLPCount.Load(),
			"open_positions":         s.openPosCount.Load(),
			"oldest_pending_age_sec": s.oldestPendingAge.Load(),
			"engine":                 s.cfg.EngineRealm,
		})
	})
	mux.HandleFunc("/metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(w,
			"astroperp_keeper_cycles_total %d\n"+
				"astroperp_keeper_executed_orders_total %d\n"+
				"astroperp_keeper_liquidations_total %d\n"+
				"astroperp_keeper_cancelled_orders_total %d\n"+
				"astroperp_keeper_funding_settled_total %d\n"+
				"astroperp_keeper_treasury_rebalances_total %d\n"+
				"astroperp_keeper_lp_executed_total %d\n"+
				"astroperp_keeper_lp_cancelled_total %d\n"+
				"astroperp_keeper_errors_total %d\n"+
				"astroperp_keeper_last_ok_timestamp %d\n"+
				"astroperp_keeper_pending_orders %d\n"+
				"astroperp_keeper_pending_lp_requests %d\n"+
				"astroperp_keeper_open_positions %d\n"+
				"astroperp_keeper_oldest_pending_age_seconds %d\n",
			s.cycles.Load(), s.execs.Load(), s.liqs.Load(), s.cancs.Load(), s.fundingSettled.Load(), s.rebalances.Load(), s.lpExecs.Load(), s.lpCancs.Load(), s.errs.Load(), s.lastOK.Load(),
			s.pendingCount.Load(), s.pendingLPCount.Load(), s.openPosCount.Load(), s.oldestPendingAge.Load(),
		)
	})
	return mux
}

// Compile-time check that *gno.Client satisfies RPCClient and *gno.Broadcaster satisfies Broadcaster.
var (
	_ RPCClient   = (*gno.Client)(nil)
	_ Broadcaster = (*gno.Broadcaster)(nil)
)
