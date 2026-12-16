package store

import (
	"math"
	"os"
	"path/filepath"
	"testing"
)

func TestFileStorePersistenceAndAggregation(t *testing.T) {
	dir := t.TempDir()
	st, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetLastHeight(1772950); err != nil {
		t.Fatal(err)
	}
	if err := st.AppendTrade(Trade{
		OrderID:     1,
		Trader:      "g1alice",
		MarketID:    "BTC-USD",
		Side:        "LONG",
		SizeUSD:     10000_00000000,
		ExecPrice:   50000_00000000,
		FeeUSD:      6_00000000,
		RealizedPnL: "25000000000",
		Timestamp:   1700000100,
		BlockHeight: 1772951,
	}); err != nil {
		t.Fatal(err)
	}
	st.AddCandlePrice("BTC-USD", 1700000120, 50500_00000000, 0)
	if err := st.FlushCandles(); err != nil {
		t.Fatal(err)
	}

	reopened, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if reopened.LastHeight() != 1772950 {
		t.Fatalf("expected height 1772950, got %d", reopened.LastHeight())
	}
	trades := reopened.Trades("BTC-USD", "g1alice", 10)
	if len(trades) != 1 || trades[0].OrderID != 1 {
		t.Fatalf("unexpected persisted trades: %+v", trades)
	}
	candles := reopened.Candles("BTC-USD", "1m", 10)
	if len(candles) != 1 || candles[0].High != 50500_00000000 || candles[0].VolumeUSD != 10000_00000000 {
		t.Fatalf("unexpected persisted candles across restart: %+v", candles)
	}
	lb := reopened.Leaderboard(10)
	if len(lb) != 1 || lb[0].RealizedPnL != 25000000000 {
		t.Fatalf("unexpected leaderboard: %+v", lb)
	}
}

func TestFileStoreHardening(t *testing.T) {
	dir := t.TempDir()
	st, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	// Empty slices are non-nil.
	if c := st.Candles("MISSING", "1m", 10); c == nil || len(c) != 0 {
		t.Fatalf("expected non-nil empty candles slice, got %#v", c)
	}
	if v := st.VaultStats(10); v == nil || len(v) != 0 {
		t.Fatalf("expected non-nil empty vault stats slice, got %#v", v)
	}

	// Dedup identical trades in-memory.
	tr := Trade{OrderID: 1, Trader: "g1a", MarketID: "BTC-USD", Side: "LONG", SizeUSD: math.MaxUint64 - 10, ExecPrice: 100, RealizedPnL: "9223372036854775800", Timestamp: 100, BlockHeight: 1}
	if err := st.AppendTrade(tr); err != nil {
		t.Fatal(err)
	}
	if err := st.AppendTrade(tr); err != nil {
		t.Fatal(err)
	}
	if got := st.Trades("", "", 9999); len(got) != 1 {
		t.Fatalf("expected 1 deduplicated trade, got %d", len(got))
	}

	// Leaderboard uses big.Int without int64/uint64 wrap-around.
	tr2 := Trade{OrderID: 2, Trader: "g1a", MarketID: "BTC-USD", Side: "LONG", SizeUSD: 100, ExecPrice: 100, RealizedPnL: "100", Timestamp: 101, BlockHeight: 2}
	if err := st.AppendTrade(tr2); err != nil {
		t.Fatal(err)
	}
	lb := st.Leaderboard(999)
	if len(lb) != 1 || lb[0].VolumeUSD != math.MaxUint64 || lb[0].RealizedPnL != math.MaxInt64 {
		t.Fatalf("expected saturated max leaderboard totals, got %+v", lb)
	}

	// Same-second vault snapshots with different block height/balances both survive reload from events.jsonl.
	v1 := VaultSnapshot{Timestamp: 200, BlockHeight: 10, LPPoolAusdc: 1000}
	v2 := VaultSnapshot{Timestamp: 200, BlockHeight: 11, LPPoolAusdc: 2000}
	if err := st.RecordVaultSnapshot(v1); err != nil {
		t.Fatal(err)
	}
	if err := st.RecordVaultSnapshot(v2); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(dir, "snapshot.json")); err != nil {
		t.Fatal(err)
	}
	reloaded, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got := reloaded.VaultStats(999); len(got) != 2 {
		t.Fatalf("expected 2 distinct same-second vault snapshots after replay, got %d", len(got))
	}

	// Limit above max clamps to max (not default).
	if got := clampLimit(999, 100, 500); got != 500 {
		t.Fatalf("expected clampLimit(999, 100, 500) = 500, got %d", got)
	}

	// Corrupt snapshot.json yields error.
	if err := os.WriteFile(filepath.Join(dir, "snapshot.json"), []byte("{corrupt"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := NewFileStore(dir); err == nil {
		t.Fatal("expected error loading corrupt snapshot.json")
	}
}

func TestFileStoreRestartCompactionNoResurrection(t *testing.T) {
	dir := t.TempDir()
	st, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	total := maxTrades + 30
	for i := 1; i <= total; i++ {
		if err := st.AppendTradeNoSave(Trade{
			OrderID:     uint64(i),
			Trader:      "g1trader",
			MarketID:    "BTC-USD",
			Side:        "LONG",
			SizeUSD:     1000,
			ExecPrice:   50000,
			Timestamp:   1700000000 + int64(i),
			BlockHeight: int64(i),
		}); err != nil {
			t.Fatal(err)
		}
	}
	// Two distinct RFQ fills with OrderID==0 at same height/market/size must both persist.
	for n := uint64(1); n <= 2; n++ {
		if err := st.AppendTradeNoSave(Trade{
			OrderID:      0,
			Nonce:        n,
			OrderType:    "rfq",
			ClearingMode: "rfq",
			Trader:       "g1rfq",
			MarketID:     "ETH-USD",
			Side:         "LONG",
			SizeUSD:      2500,
			ExecPrice:    3000,
			Timestamp:    1700020000,
			BlockHeight:  99999,
		}); err != nil {
			t.Fatal(err)
		}
	}
	if err := st.Flush(); err != nil {
		t.Fatal(err)
	}

	reopened, err := NewFileStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(reopened.snap.Trades) != maxTrades {
		t.Fatalf("expected %d trades after compaction reload, got %d", maxTrades, len(reopened.snap.Trades))
	}
	newest := reopened.Trades("", "", 5)
	if len(newest) < 3 || newest[0].OrderType != "rfq" || newest[0].Nonce != 2 || newest[1].Nonce != 1 || int(newest[2].OrderID) != total {
		t.Fatalf("unexpected newest trades after reload: %+v", newest[:3])
	}
	// Evicted OrderID=1..32 must not reappear; oldest remaining BTC-USD trade is OrderID=33.
	if reopened.snap.Trades[0].OrderID != 33 {
		t.Fatalf("expected oldest surviving trade OrderID=33, got %d (evicted resurrection)", reopened.snap.Trades[0].OrderID)
	}
}
