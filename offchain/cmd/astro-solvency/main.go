// astro-solvency queries live AstroPerp vault solvency on Onyx/local RPC and outputs
// an ASTRO_POR_V1-aligned Proof-of-Solvency JSON report with its canonical SHA256 digest.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math"
	"math/big"
	"math/bits"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/astroperpetual/offchain/pkg/gno"
	"github.com/astroperpetual/offchain/pkg/oracle"
)

func encodePoRPayload(chainID, porRealm, reserveID string, reserves, liabilities, nav uint64, ts int64) ([]byte, error) {
	if ts < 0 {
		return nil, fmt.Errorf("invalid negative timestamp: %d", ts)
	}
	var buf []byte
	buf = append(buf, "ASTRO_POR_V1"...)
	var l [2]byte
	for _, s := range []string{chainID, porRealm, reserveID} {
		if len(s) > math.MaxUint16 {
			return nil, fmt.Errorf("field length %d exceeds max uint16 (%d)", len(s), math.MaxUint16)
		}
		binary.BigEndian.PutUint16(l[:], uint16(len(s)))
		buf = append(buf, l[:]...)
		buf = append(buf, s...)
	}
	var u64 [8]byte
	for _, v := range []uint64{reserves, liabilities, nav, uint64(ts)} {
		binary.BigEndian.PutUint64(u64[:], v)
		buf = append(buf, u64[:]...)
	}
	return buf, nil
}

func sumUint64Checked(vals ...uint64) (uint64, bool) {
	var total uint64
	for _, v := range vals {
		sum, carry := bits.Add64(total, v, 0)
		if carry != 0 {
			return 0, false
		}
		total = sum
	}
	return total, true
}

const defaultRPCCSV = "https://gno.rpc.testnet.cumulo.me:443,https://gnoland-testnet-rpc.itrocket.net:443,https://rpc.onyx.testnets.gno.land:443"

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

type solvencyReport struct {
	ReserveID         string `json:"reserve_id"`
	PoRRealm          string `json:"por_realm"`
	ChainID           string `json:"chain_id"`
	InvariantsOK      bool   `json:"invariants_ok"`
	InvariantsDetail  string `json:"invariants_detail,omitempty"`
	ReservesScaled    uint64 `json:"reserves_scaled"`
	LiabilitiesScaled uint64 `json:"liabilities_scaled"`
	NavScaled         uint64 `json:"nav_scaled"`
	SeniorPoolScaled  uint64 `json:"senior_pool_scaled,omitempty"`
	JuniorPoolScaled  uint64 `json:"junior_pool_scaled,omitempty"`
	LossRebateScaled  uint64 `json:"loss_rebate_scaled"`
	UnpaidClaimsScale uint64 `json:"unpaid_claims_scaled,omitempty"`
	NetTraderUPnLUSD  int64  `json:"net_trader_upnl_usd,omitempty"`
	BackingRatioBps   uint64 `json:"backing_ratio_bps"`
	Timestamp         int64  `json:"timestamp"`
	BlockHeight       int64  `json:"block_height"`
	PoRDigestHex      string `json:"astro_por_v1_digest"`
}

func evaluateOnce(
	ctx context.Context,
	rpcCli *gno.Client,
	oraCli *oracle.Client,
	chainID, porRealm, reserveID, engineRealm, vaultRealm string,
) (solvencyReport, error) {
	var mkts struct {
		Markets []struct {
			FeedID       string `json:"feed_id"`
			QuoteFeedID  string `json:"quote_feed_id"`
			LongSizeUSD  uint64 `json:"long_size_usd"`
			ShortSizeUSD uint64 `json:"short_size_usd"`
		} `json:"markets"`
	}
	if err := rpcCli.QEvalJSON(ctx, engineRealm+".ExportMarketsJSON()", &mkts); err != nil {
		return solvencyReport{}, fmt.Errorf("query markets: %w", err)
	}

	var vaultState struct {
		TraderMarginUgnot uint64 `json:"trader_margin_ugnot"`
		PendingUgnot      uint64 `json:"pending_ugnot"`
		TreasuryUgnot     uint64 `json:"treasury_ugnot"`
		InsuranceUgnot    uint64 `json:"insurance_ugnot"`
		ProtocolFeesUgnot uint64 `json:"protocol_fees_ugnot"`
	}
	if err := rpcCli.QEvalJSON(ctx, vaultRealm+`.ExportVaultJSON("")`, &vaultState); err != nil {
		return solvencyReport{}, fmt.Errorf("query vault: %w", err)
	}
	ugnotTotal, ugnotOK := sumUint64Checked(
		vaultState.TraderMarginUgnot,
		vaultState.PendingUgnot,
		vaultState.TreasuryUgnot,
		vaultState.InsuranceUgnot,
		vaultState.ProtocolFeesUgnot,
	)
	if !ugnotOK {
		return solvencyReport{}, fmt.Errorf("ugnot vault balance sum overflowed uint64")
	}

	invRaw, err := rpcCli.QEval(ctx, vaultRealm+".CheckInvariants()")
	if err != nil {
		return solvencyReport{}, fmt.Errorf("query CheckInvariants: %w", err)
	}
	invTrim := strings.TrimSpace(invRaw)
	invOK := invTrim == "" || strings.Contains(invTrim, "(nil ") || strings.EqualFold(invTrim, "nil")

	var lines []string
	seen := map[string]bool{}
	addFeed := func(feedID string) error {
		if feedID == "" || seen[feedID] {
			return nil
		}
		tk, err := oraCli.FetchLatest(ctx, feedID)
		if err != nil {
			return fmt.Errorf("fetch %s: %w", feedID, err)
		}
		lines = append(lines, feedID+"|"+tk.PackedObservations)
		seen[feedID] = true
		return nil
	}
	for _, m := range mkts.Markets {
		if m.LongSizeUSD > 0 || m.ShortSizeUSD > 0 {
			if err := addFeed(m.FeedID); err != nil {
				return solvencyReport{}, err
			}
			if err := addFeed(m.QuoteFeedID); err != nil {
				return solvencyReport{}, err
			}
		}
	}
	if !seen["GNOT/USD"] {
		if tk, err := oraCli.FetchLatest(ctx, "GNOT/USD"); err != nil {
			if ugnotTotal > 0 {
				return solvencyReport{}, fmt.Errorf("fetch GNOT/USD failed with non-zero ugnot balance (%d): %w", ugnotTotal, err)
			}
			log.Printf("warning: fetch GNOT/USD failed (ugnot_total=0, continuing without GNOT feed): %v", err)
		} else {
			lines = append(lines, "GNOT/USD|"+tk.PackedObservations)
		}
	}

	var solv struct {
		TotalAssetsUSD    uint64 `json:"total_assets_usd"`
		TotalLiabilities  uint64 `json:"total_liabilities_usd"`
		PoolEquityUSD     uint64 `json:"pool_equity_usd"`
		SeniorPoolUSD     uint64 `json:"senior_pool_usd"`
		JuniorPoolUSD     uint64 `json:"junior_pool_usd"`
		TraderMarginsUSD  uint64 `json:"trader_margins_usd"`
		NetTraderUPnLUSD  int64  `json:"net_trader_upnl_usd"`
		PendingUSD        uint64 `json:"pending_usd"`
		ProtocolFeesUSD   uint64 `json:"protocol_fees_usd"`
		LossRebateUSD     uint64 `json:"loss_rebate_usd"`
		UnpaidClaimsUSD   uint64 `json:"unpaid_claims_usd"`
		BackingRatioBps   uint64 `json:"backing_ratio_bps"`
		Timestamp         int64  `json:"timestamp"`
		BlockHeight       int64  `json:"block_height"`
	}
	expr := fmt.Sprintf(`%s.ExportSolvencyStatelessJSON(%q)`, engineRealm, strings.Join(lines, "\n"))
	if err := rpcCli.QEvalJSON(ctx, expr, &solv); err != nil {
		return solvencyReport{}, fmt.Errorf("query solvency: %w", err)
	}

	liabilities := solv.TotalLiabilities
	if liabilities == 0 {
		traderSide := new(big.Int).Add(new(big.Int).SetUint64(solv.TraderMarginsUSD), big.NewInt(solv.NetTraderUPnLUSD))
		var effectiveTraderUSD uint64
		if traderSide.Sign() > 0 {
			if !traderSide.IsUint64() {
				return solvencyReport{}, fmt.Errorf("trader liabilities overflowed uint64")
			}
			effectiveTraderUSD = traderSide.Uint64()
		}
		var sumOK bool
		liabilities, sumOK = sumUint64Checked(
			solv.PoolEquityUSD,
			effectiveTraderUSD,
			solv.PendingUSD,
			solv.ProtocolFeesUSD,
			solv.LossRebateUSD,
			solv.UnpaidClaimsUSD,
		)
		if !sumOK {
			return solvencyReport{}, fmt.Errorf("liabilities sum overflowed uint64")
		}
	}

	payload, err := encodePoRPayload(chainID, porRealm, reserveID, solv.TotalAssetsUSD, liabilities, solv.PoolEquityUSD, solv.Timestamp)
	if err != nil {
		return solvencyReport{}, fmt.Errorf("encode PoR payload: %w", err)
	}
	digest := sha256.Sum256(payload)

	return solvencyReport{
		ReserveID:         reserveID,
		PoRRealm:          porRealm,
		ChainID:           chainID,
		InvariantsOK:      invOK,
		InvariantsDetail:  invTrim,
		ReservesScaled:    solv.TotalAssetsUSD,
		LiabilitiesScaled: liabilities,
		NavScaled:         solv.PoolEquityUSD,
		SeniorPoolScaled:  solv.SeniorPoolUSD,
		JuniorPoolScaled:  solv.JuniorPoolUSD,
		LossRebateScaled:  solv.LossRebateUSD,
		UnpaidClaimsScale: solv.UnpaidClaimsUSD,
		NetTraderUPnLUSD:  solv.NetTraderUPnLUSD,
		BackingRatioBps:   solv.BackingRatioBps,
		Timestamp:         solv.Timestamp,
		BlockHeight:       solv.BlockHeight,
		PoRDigestHex:      hex.EncodeToString(digest[:]),
	}, nil
}

func main() {
	rpcURL := flag.String("rpc", envOr("ASTROPERP_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("ASTROPERP_CHAIN_ID", "onyx-1"), "Gno chain ID")
	porRealm := flag.String("por-realm", envOr("ASTROORACLE_POR_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por"), "AstroOracle PoR realm")
	reserveID := flag.String("reserve-id", envOr("ASTROPERP_RESERVE_ID", "ASTROPERP-LP-VAULT"), "Reserve ID for ASTRO_POR_V1")
	engineRealm := flag.String("engine", envOr("ASTROPERP_ENGINE_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine"), "AstroPerp engine realm")
	vaultRealm := flag.String("vault", envOr("ASTROPERP_VAULT_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault"), "AstroPerp LP vault realm")
	boltURL := flag.String("bolt-url", envOr("ASTRO_BOLT_URL", "https://astro-oracle-six.vercel.app/api/bolt"), "AstroOracle Bolt URL")
	aggURL := flag.String("agg-url", envOr("ASTRO_AGGREGATOR_URL", "https://astro-oracle-six.vercel.app/api/pull"), "AstroOracle Pull URL")
	interval := flag.Duration("interval", 0, "Optional daemon poll interval (e.g. 30s; 0 prints one report and exits)")
	listen := flag.String("listen", envOr("ASTROPERP_SOLVENCY_LISTEN", ""), "Optional HTTP listen address for /health and /metrics in daemon mode")
	flag.Parse()

	rpcCli, err := gno.NewClient(strings.Split(*rpcURL, ","), 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	if strings.TrimSpace(*chainID) != "" {
		stCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		stInfo, stErr := rpcCli.Status(stCtx)
		cancel()
		if stErr != nil {
			log.Fatalf("astro-solvency: failed to verify RPC chain-id %q: %v", *chainID, stErr)
		}
		if stInfo.ChainID != *chainID {
			log.Fatalf("astro-solvency: chain-id mismatch: configured %q, RPC reported %q", *chainID, stInfo.ChainID)
		}
	}
	oraCli := oracle.NewClient(*boltURL, *aggURL, 5*time.Second)
	oraCli.SetMaxTickAge(30 * time.Second)

	if *interval <= 0 {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		rep, err := evaluateOnce(ctx, rpcCli, oraCli, *chainID, *porRealm, *reserveID, *engineRealm, *vaultRealm)
		if err != nil {
			log.Fatal(err)
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		if err := enc.Encode(rep); err != nil {
			log.Fatalf("encode report JSON: %v", err)
		}
		return
	}

	var (
		mu       sync.RWMutex
		latest   solvencyReport
		hasRep   bool
		lastOK   atomic.Int64
		errCount atomic.Uint64
	)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if addr := strings.TrimSpace(*listen); addr != "" {
		mux := http.NewServeMux()
		mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			mu.RLock()
			rep := latest
			ok := hasRep
			mu.RUnlock()
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":                ok && rep.InvariantsOK,
				"last_ok_ts":        lastOK.Load(),
				"errors":            errCount.Load(),
				"backing_ratio_bps": rep.BackingRatioBps,
				"invariants_ok":     rep.InvariantsOK,
			})
		})
		mux.HandleFunc("/metrics", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/plain; version=0.0.4")
			mu.RLock()
			rep := latest
			mu.RUnlock()
			invVal := 0
			if rep.InvariantsOK {
				invVal = 1
			}
			_, _ = fmt.Fprintf(w,
				"astroperp_solvency_reserves_usd %d\n"+
					"astroperp_solvency_liabilities_usd %d\n"+
					"astroperp_solvency_backing_ratio_bps %d\n"+
					"astroperp_solvency_backing_ratio %.6f\n"+
					"astroperp_solvency_invariants_ok %d\n"+
					"astroperp_solvency_last_ok_timestamp %d\n"+
					"astroperp_solvency_errors_total %d\n",
				rep.ReservesScaled, rep.LiabilitiesScaled, rep.BackingRatioBps, float64(rep.BackingRatioBps)/10000.0,
				invVal, lastOK.Load(), errCount.Load(),
			)
		})
		srv := &http.Server{
			Addr:              addr,
			Handler:           mux,
			ReadHeaderTimeout: 5 * time.Second,
			ReadTimeout:       10 * time.Second,
			WriteTimeout:      10 * time.Second,
			MaxHeaderBytes:    1 << 20,
		}
		go func() {
			log.Printf("astro-solvency listening on %s (interval=%s)", addr, *interval)
			if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
				log.Printf("http server error: %v", err)
				stop()
			}
		}()
		defer func() {
			shutCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			_ = srv.Shutdown(shutCtx)
		}()
	}

	runCycle := func() {
		cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		rep, err := evaluateOnce(cctx, rpcCli, oraCli, *chainID, *porRealm, *reserveID, *engineRealm, *vaultRealm)
		if err != nil {
			errCount.Add(1)
			log.Printf("astro-solvency error: %v", err)
			return
		}
		mu.Lock()
		latest = rep
		hasRep = true
		mu.Unlock()
		lastOK.Store(time.Now().Unix())
		if !rep.InvariantsOK {
			log.Printf("ALERT astro-solvency CheckInvariants failed: %s", rep.InvariantsDetail)
		}
	}

	runCycle()
	ticker := time.NewTicker(*interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			runCycle()
		}
	}
}
