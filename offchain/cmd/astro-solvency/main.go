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
	"math/bits"
	"os"
	"strings"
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

func main() {
	rpcURL := flag.String("rpc", envOr("ASTROPERP_GNO_RPC", defaultRPCCSV), "Comma-separated Gno RPC endpoints")
	chainID := flag.String("chain-id", envOr("ASTROPERP_CHAIN_ID", "onyx-1"), "Gno chain ID")
	porRealm := flag.String("por-realm", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por", "AstroOracle PoR realm")
	reserveID := flag.String("reserve-id", "ASTROPERP-LP-VAULT", "Reserve ID for ASTRO_POR_V1")
	engineRealm := flag.String("engine", envOr("ASTROPERP_ENGINE_REALM", "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v2/engine"), "AstroPerp engine realm")
	boltURL := flag.String("bolt-url", envOr("ASTRO_BOLT_URL", "https://astro-oracle-six.vercel.app/api/bolt"), "AstroOracle Bolt URL")
	aggURL := flag.String("agg-url", envOr("ASTRO_AGGREGATOR_URL", "https://astro-oracle-six.vercel.app/api/pull"), "AstroOracle Pull URL")
	flag.Parse()

	rpcCli, err := gno.NewClient(strings.Split(*rpcURL, ","), 8*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	oraCli := oracle.NewClient(*boltURL, *aggURL, 5*time.Second)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	var mkts struct {
		Markets []struct {
			FeedID       string `json:"feed_id"`
			QuoteFeedID  string `json:"quote_feed_id"`
			LongSizeUSD  uint64 `json:"long_size_usd"`
			ShortSizeUSD uint64 `json:"short_size_usd"`
		} `json:"markets"`
	}
	if err := rpcCli.QEvalJSON(ctx, *engineRealm+".ExportMarketsJSON()", &mkts); err != nil {
		log.Fatalf("query markets: %v", err)
	}

	var lines []string
	seen := map[string]bool{}
	addFeed := func(feedID string) {
		if feedID == "" || seen[feedID] {
			return
		}
		tk, err := oraCli.FetchLatest(ctx, feedID)
		if err != nil {
			log.Fatalf("fetch %s: %v", feedID, err)
		}
		lines = append(lines, feedID+"|"+tk.PackedObservations)
		seen[feedID] = true
	}
	for _, m := range mkts.Markets {
		if m.LongSizeUSD > 0 || m.ShortSizeUSD > 0 {
			addFeed(m.FeedID)
			addFeed(m.QuoteFeedID)
		}
	}
	if !seen["GNOT/USD"] {
		if tk, err := oraCli.FetchLatest(ctx, "GNOT/USD"); err != nil {
			log.Printf("warning: fetch GNOT/USD failed (continuing without GNOT feed): %v", err)
		} else {
			lines = append(lines, "GNOT/USD|"+tk.PackedObservations)
		}
	}

	var solv struct {
		TotalAssetsUSD   uint64 `json:"total_assets_usd"`
		PoolEquityUSD    uint64 `json:"pool_equity_usd"`
		TraderMarginsUSD uint64 `json:"trader_margins_usd"`
		PendingUSD       uint64 `json:"pending_usd"`
		ProtocolFeesUSD  uint64 `json:"protocol_fees_usd"`
		LossRebateUSD    uint64 `json:"loss_rebate_usd"`
		BackingRatioBps  uint64 `json:"backing_ratio_bps"`
		Timestamp        int64  `json:"timestamp"`
		BlockHeight      int64  `json:"block_height"`
	}
	expr := fmt.Sprintf(`%s.ExportSolvencyStatelessJSON(%q)`, *engineRealm, strings.Join(lines, "\n"))
	if err := rpcCli.QEvalJSON(ctx, expr, &solv); err != nil {
		log.Fatalf("query solvency: %v", err)
	}

	liabilities, ok := sumUint64Checked(solv.PoolEquityUSD, solv.TraderMarginsUSD, solv.PendingUSD, solv.ProtocolFeesUSD, solv.LossRebateUSD)
	if !ok {
		log.Fatal("liabilities sum overflowed uint64")
	}
	payload, err := encodePoRPayload(*chainID, *porRealm, *reserveID, solv.TotalAssetsUSD, liabilities, solv.PoolEquityUSD, solv.Timestamp)
	if err != nil {
		log.Fatalf("encode PoR payload: %v", err)
	}
	digest := sha256.Sum256(payload)

	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(map[string]any{
		"reserve_id":          *reserveID,
		"por_realm":           *porRealm,
		"chain_id":            *chainID,
		"reserves_scaled":     solv.TotalAssetsUSD,
		"liabilities_scaled":  liabilities,
		"nav_scaled":          solv.PoolEquityUSD,
		"loss_rebate_scaled":  solv.LossRebateUSD,
		"backing_ratio_bps":   solv.BackingRatioBps,
		"timestamp":           solv.Timestamp,
		"block_height":        solv.BlockHeight,
		"astro_por_v1_digest": hex.EncodeToString(digest[:]),
	}); err != nil {
		log.Fatalf("encode report JSON: %v", err)
	}
}
