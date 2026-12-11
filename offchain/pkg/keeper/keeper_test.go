package keeper

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"

	"github.com/astroperpetual/offchain/pkg/oracle"
)

type mockRPC struct {
	state     ChainState
	markets   []Market
	orders    []Order
	positions []Position
}

func (m *mockRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	var raw []byte
	switch {
	case strings.Contains(expr, "ExportStateJSON"):
		raw, _ = json.Marshal(m.state)
	case strings.Contains(expr, "ExportMarketsJSON"):
		raw, _ = json.Marshal(map[string]any{"markets": m.markets})
	case strings.Contains(expr, "ExportPendingOrdersJSON"):
		raw, _ = json.Marshal(map[string]any{"orders": m.orders})
	case strings.Contains(expr, "ExportAllOpenPositionsJSON"):
		raw, _ = json.Marshal(map[string]any{"positions": m.positions})
	case strings.Contains(expr, "ExportVaultJSON"):
		raw = []byte(`{"ugnot_factor_bps":8500}`)
	}
	return json.Unmarshal(raw, dst)
}

type mockOracle struct {
	ticks map[string]oracle.Tick
}

func (o *mockOracle) FetchTickAfter(_ context.Context, feedID string, _, _ int64) (oracle.Tick, error) {
	return o.ticks[feedID], nil
}

func (o *mockOracle) FetchLatest(_ context.Context, feedID string) (oracle.Tick, error) {
	return o.ticks[feedID], nil
}

type mockCall struct {
	fn   string
	args []string
}

type mockBroadcaster struct {
	calls []mockCall
}

func (b *mockBroadcaster) Call(_ context.Context, _ string, fn string, args []string, _ string) (string, error) {
	b.calls = append(b.calls, mockCall{fn: fn, args: args})
	return "tx-ok", nil
}

func TestKeeperBatchesOrdersCancelsExpiredAndLiquidates(t *testing.T) {
	rpc := &mockRPC{
		state: ChainState{BlockHeight: 110, BlockTime: 1700000200},
		markets: []Market{{
			MarketID:       "BTC-USD",
			FeedID:         "BTC/USD",
			MaintMarginBps: 150,
			TakerFeeBps:    6,
			MinDelayBlocks: 1,
			MaxTickOffset:  25,
			MaxSettleWin:   180,
		}},
		orders: []Order{
			{OrderID: 1, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 108, CommitTime: 1700000180},
			{OrderID: 2, MarketID: "BTC-USD", Side: "SHORT", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 108, CommitTime: 1700000182},
			{OrderID: 3, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 10, CommitTime: 1700000000}, // expired
		},
		positions: []Position{{
			Trader:          "g1victim",
			MarketID:        "BTC-USD",
			Side:            "LONG",
			CollateralDenom: "ausdc",
			CollateralAmt:   1000_000000, // $1,000
			SizeUSD:         10000_00000000,
			SizeBase:        20_000_000, // 0.2 BTC
			EntryPrice:      50000_00000000,
		}},
	}
	ora := &mockOracle{
		ticks: map[string]oracle.Tick{
			"BTC/USD": {
				FeedID:             "BTC/USD",
				MarkPrice:          45500_00000000, // -9% -> $100 equity <= $150 MMR
				Timestamp:          1700000190,
				QuorumMet:          true,
				PackedObservations: "packed-btc",
			},
		},
	}
	tx := &mockBroadcaster{}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", DryRun: true}, rpc, ora, tx)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}

	var gotCancel, gotBatch, gotLiq bool
	for _, c := range tx.calls {
		switch c.fn {
		case "CancelOrder":
			if c.args[0] == "3" {
				gotCancel = true
			}
		case "ExecuteOrderBatch":
			if c.args[0] == "BTC/USD" && c.args[1] == "1,2" {
				gotBatch = true
			}
		case "LiquidateBatch":
			if c.args[0] == "BTC-USD" && c.args[1] == "g1victim:LONG" {
				gotLiq = true
			}
		}
	}
	if !gotCancel || !gotBatch || !gotLiq {
		t.Fatalf("expected cancel, batch exec, and batch liq; got calls=%+v", tx.calls)
	}
}

type windowTrackingOracle struct {
	afterCalls []struct {
		feed  string
		after int64
		max   int64
	}
	afterErr   error
	afterTick  oracle.Tick
	latestTick oracle.Tick
}

func (o *windowTrackingOracle) FetchTickAfter(_ context.Context, feedID string, afterTs, maxTs int64) (oracle.Tick, error) {
	o.afterCalls = append(o.afterCalls, struct {
		feed  string
		after int64
		max   int64
	}{feed: feedID, after: afterTs, max: maxTs})
	if o.afterErr != nil {
		return oracle.Tick{}, o.afterErr
	}
	return o.afterTick, nil
}

func (o *windowTrackingOracle) FetchLatest(_ context.Context, _ string) (oracle.Tick, error) {
	return o.latestTick, nil
}

func TestKeeperAnchorsEarliestMarketAndDoesNotStarveConditionals(t *testing.T) {
	// (a) Two non-overlapping MARKET orders: CommitTime 100 & 140, MaxTickOffset 25 -> anchor at 100..125, settle #10
	rpcA := &mockRPC{
		state: ChainState{BlockHeight: 200, BlockTime: 145},
		markets: []Market{{
			MarketID:       "BTC-USD",
			FeedID:         "BTC/USD",
			MaintMarginBps: 150,
			TakerFeeBps:    6,
			MinDelayBlocks: 1,
			MaxTickOffset:  25,
			MaxSettleWin:   180,
		}},
		orders: []Order{
			{OrderID: 11, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 195, CommitTime: 140, ExpireTime: 320},
			{OrderID: 10, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 190, CommitTime: 100, ExpireTime: 280},
		},
	}
	oraA := &windowTrackingOracle{
		afterTick: oracle.Tick{
			FeedID:             "BTC/USD",
			MarkPrice:          50000_00000000,
			Timestamp:          110,
			QuorumMet:          true,
			PackedObservations: "obs-110",
		},
	}
	txA := &mockBroadcaster{}
	svcA := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", DryRun: true}, rpcA, oraA, txA)
	if err := svcA.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(oraA.afterCalls) != 1 || oraA.afterCalls[0].after != 100 || oraA.afterCalls[0].max != 125 {
		t.Fatalf("expected FetchTickAfter(100, 125), got %+v", oraA.afterCalls)
	}
	if len(txA.calls) != 1 || txA.calls[0].fn != "ExecuteOrderBatch" || txA.calls[0].args[1] != "10" {
		t.Fatalf("expected ExecuteOrderBatch settling only order 10, got %+v", txA.calls)
	}

	// (b) Triggered LIMIT order executes via FetchLatest even when MARKET FetchTickAfter fails
	rpcB := &mockRPC{
		state: ChainState{BlockHeight: 200, BlockTime: 145},
		markets: []Market{{
			MarketID:       "BTC-USD",
			FeedID:         "BTC/USD",
			MaintMarginBps: 150,
			TakerFeeBps:    6,
			MinDelayBlocks: 1,
			MaxTickOffset:  25,
			MaxSettleWin:   180,
		}},
		orders: []Order{
			{OrderID: 20, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 195, CommitTime: 140, ExpireTime: 320},
			{OrderID: 21, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", CollateralDenom: "ausdc", TriggerPrice: 49500_00000000, CommitHeight: 150, CommitTime: 100},
		},
	}
	oraB := &windowTrackingOracle{
		afterErr: errors.New("no tick yet after 140"),
		latestTick: oracle.Tick{
			FeedID:             "BTC/USD",
			MarkPrice:          49000_00000000,
			Timestamp:          144,
			QuorumMet:          true,
			PackedObservations: "obs-limit",
		},
	}
	txB := &mockBroadcaster{}
	svcB := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", DryRun: true}, rpcB, oraB, txB)
	if err := svcB.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(txB.calls) != 1 || txB.calls[0].fn != "ExecuteOrderBatch" || txB.calls[0].args[1] != "21" {
		t.Fatalf("expected LIMIT order 21 to execute despite MARKET FetchTickAfter error, got %+v", txB.calls)
	}
}

func TestRatioMarketHelpersAndBatchFraming(t *testing.T) {
	mkt := Market{
		MarketID:       "ETH-BTC",
		FeedID:         "ETH/USD",
		QuoteFeedID:    "BTC/USD",
		MaxLegSkewSec:  30,
		IsRatio:        true,
		MaintMarginBps: 150,
		TakerFeeBps:    6,
		MinDelayBlocks: 1,
		MaxTickOffset:  25,
		MaxSettleWin:   180,
	}
	if !mkt.IsRatioMarket() {
		t.Fatal("expected ETH-BTC to be detected as ratio market")
	}
	if got := mkt.EffectiveFeedKey(); got != "ETH/USD:BTC/USD" {
		t.Fatalf("unexpected EffectiveFeedKey: %s", got)
	}
	if _, ok := computeRatioPrice(3000_00000000, 0); ok {
		t.Fatal("expected computeRatioPrice with zero quote to fail")
	}
	px, ok := computeRatioPrice(3500_00000000, 100000_00000000)
	if !ok || px != 3_500_000 { // 0.035 * 1e8
		t.Fatalf("expected ratio price 3500000, got %d (ok=%v)", px, ok)
	}
	if !withinLegSkew(1700000100, 1700000130, 30) || withinLegSkew(1700000100, 1700000131, 30) {
		t.Fatal("withinLegSkew boundary failed")
	}

	rpc := &mockRPC{
		state:   ChainState{BlockHeight: 110, BlockTime: 1700000200},
		markets: []Market{mkt},
		orders: []Order{
			{OrderID: 50, MarketID: "ETH-BTC", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 108, CommitTime: 1700000180},
			{OrderID: 51, MarketID: "ETH-BTC", Side: "SHORT", OrderType: "LIMIT", TriggerPrice: 3_400_000, CollateralDenom: "ausdc", CommitHeight: 105, CommitTime: 1700000150},
		},
	}
	ora := &mockOracle{
		ticks: map[string]oracle.Tick{
			"ETH/USD": {FeedID: "ETH/USD", MarkPrice: 3500_00000000, Timestamp: 1700000190, QuorumMet: true, PackedObservations: "obs-eth"},
			"BTC/USD": {FeedID: "BTC/USD", MarkPrice: 100000_00000000, Timestamp: 1700000192, QuorumMet: true, PackedObservations: "obs-btc"},
		},
	}
	tx := &mockBroadcaster{}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", DryRun: true}, rpc, ora, tx)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(tx.calls) != 2 {
		t.Fatalf("expected 2 ExecuteOrderBatch calls (market + limit), got %+v", tx.calls)
	}
	wantObs := "ETH/USD|obs-eth\nBTC/USD|obs-btc"
	for _, c := range tx.calls {
		if c.fn != "ExecuteOrderBatch" || c.args[0] != "ETH/USD:BTC/USD" || c.args[2] != wantObs {
			t.Fatalf("unexpected ratio ExecuteOrderBatch call: %+v", c)
		}
	}
}

func TestIsLikelyLiquidatableSoftLiqAndPnLShare(t *testing.T) {
	pos := Position{
		Trader:          "g1alice",
		MarketID:        "BTC-USD",
		Side:            "LONG",
		CollateralDenom: "ausdc",
		CollateralAmt:   220_000000, // $220 equity before close fee
		SizeUSD:         10000_00000000,
		SizeBase:        20_000_000, // 0.2 BTC @ 50k
		EntryPrice:      50000_00000000,
	}
	v1Mkt := Market{MaintMarginBps: 150, TakerFeeBps: 6} // hard maint = $150
	if IsLikelyLiquidatable(pos, v1Mkt, 50000_00000000, 0, 8500) {
		t.Fatal("should not be hard liquidatable at $220 equity vs $150 maint")
	}

	softMkt := Market{MaintMarginBps: 150, TakerFeeBps: 6, SoftLiqFactorBps: 15000} // soft maint = 225 bps ($225)
	if !IsLikelyLiquidatable(pos, softMkt, 50000_00000000, 0, 8500) {
		t.Fatal("expected position in soft buffer zone ($214 net equity <= $225 soft maint) to be liquidatable")
	}

	pnlSharePos := Position{
		Trader:          "g1pnl",
		MarketID:        "BTC-USD",
		Side:            "LONG",
		CollateralDenom: "ausdc",
		CollateralAmt:   100_000000, // $100 collateral
		SizeUSD:         10000_00000000,
		SizeBase:        20_000_000,
		EntryPrice:      50000_00000000,
		FeeMode:         "PNL_SHARE",
		PnLShareBps:     5000, // 50% PnL share reserve -> reduces net equity from $300 to $200 vs $225 soft maint
	}
	// Mark = $51,000 -> +$200 gross PnL -> $100 share fee -> net equity = $200 <= 2.25% * $10,200 = $229.50
	if !IsLikelyLiquidatable(pnlSharePos, softMkt, 51000_00000000, 0, 8500) {
		t.Fatal("expected PNL_SHARE close fee reserve to tighten liquidation equity check")
	}

	// Funding & borrow cumulative deltas push an otherwise healthy position below maintenance margin.
	fundedPos := pos
	fundedPos.EntryFundingCum = "100000000000000000000" // 100 * 1e18
	fundedPos.EntryBorrowCum = "0"
	fundedMkt := v1Mkt
	// 0.2 BTC (2e7 base units) * delta (500 * 1e18) / 1e18 = 1e10 ($100) funding owed -> $220 - $100 - $6 = $114 <= $150.
	fundedMkt.CumFundingLong = "600000000000000000000"
	if !IsLikelyLiquidatable(fundedPos, fundedMkt, 50000_00000000, 0, 8500) {
		t.Fatal("expected accrued funding owed to trigger liquidation eligibility")
	}

	borrowedMkt := v1Mkt
	// $10,000 * 0.01 = $100 borrow owed -> $220 - $100 - $6 = $114 <= $150.
	borrowedMkt.CumBorrowLong = "10000000000000000"
	if !IsLikelyLiquidatable(pos, borrowedMkt, 50000_00000000, 0, 8500) {
		t.Fatal("expected accrued borrow owed to trigger liquidation eligibility")
	}

	// Huge ausdc collateral must not wrap uint64 when multiplied by 100.
	whalePos := pos
	whalePos.CollateralAmt = math.MaxUint64
	if IsLikelyLiquidatable(whalePos, v1Mkt, 50000_00000000, 0, 8500) {
		t.Fatal("expected huge ausdc collateral not to overflow uint64")
	}

	// Zero mark price or zero trigger price must never trigger.
	if checkTrigger(Order{OrderType: "LIMIT", Side: "LONG", TriggerPrice: 100}, 0) {
		t.Fatal("expected markPrice=0 not to trigger")
	}
	if checkTrigger(Order{OrderType: "LIMIT", Side: "SHORT", TriggerPrice: 0}, 100) {
		t.Fatal("expected TriggerPrice=0 not to trigger")
	}
}

type pagedRPC struct {
	state     ChainState
	markets   []Market
	orders    []Order
	positions []Position
}

func (p *pagedRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	var raw []byte
	switch {
	case strings.Contains(expr, "ExportStateJSON"):
		raw, _ = json.Marshal(p.state)
	case strings.Contains(expr, "ExportMarketsJSON"):
		raw, _ = json.Marshal(map[string]any{"markets": p.markets})
	case strings.Contains(expr, "ExportPendingOrdersJSON"):
		var offset, limit int
		_, _ = fmt.Sscanf(expr[strings.Index(expr, "("):], "(%d,%d)", &offset, &limit)
		end := offset + limit
		if offset > len(p.orders) {
			offset = len(p.orders)
		}
		if end > len(p.orders) {
			end = len(p.orders)
		}
		raw, _ = json.Marshal(map[string]any{"total": len(p.orders), "orders": p.orders[offset:end]})
	case strings.Contains(expr, "ExportAllOpenPositionsJSON"):
		var offset, limit int
		_, _ = fmt.Sscanf(expr[strings.Index(expr, "("):], "(%d,%d)", &offset, &limit)
		end := offset + limit
		if offset > len(p.positions) {
			offset = len(p.positions)
		}
		if end > len(p.positions) {
			end = len(p.positions)
		}
		raw, _ = json.Marshal(map[string]any{"total": len(p.positions), "positions": p.positions[offset:end]})
	case strings.Contains(expr, "ExportVaultJSON"):
		raw = []byte(`{"ugnot_factor_bps":8500}`)
	}
	return json.Unmarshal(raw, dst)
}

type selectiveOracle struct {
	latestCalls map[string]int
}

func (o *selectiveOracle) FetchTickAfter(_ context.Context, feedID string, afterTs, _ int64) (oracle.Tick, error) {
	if afterTs == 100 {
		return oracle.Tick{}, errors.New("missing historical tick")
	}
	return oracle.Tick{
		FeedID:             feedID,
		MarkPrice:          50000_00000000,
		Timestamp:          afterTs + 5,
		QuorumMet:          true,
		PackedObservations: "obs-second",
	}, nil
}

func (o *selectiveOracle) FetchLatest(_ context.Context, feedID string) (oracle.Tick, error) {
	if o.latestCalls == nil {
		o.latestCalls = make(map[string]int)
	}
	o.latestCalls[feedID]++
	if feedID == "GNOT/USD" {
		return oracle.Tick{}, errors.New("gnot down")
	}
	return oracle.Tick{
		FeedID:             feedID,
		MarkPrice:          45500_00000000,
		Timestamp:          150,
		QuorumMet:          true,
		PackedObservations: "obs-btc",
	}, nil
}

type failingBroadcaster struct {
	calls int
}

func (f *failingBroadcaster) Call(_ context.Context, _, _ string, _ []string, _ string) (string, error) {
	f.calls++
	return "", errors.New("broadcast failed")
}

func TestKeeperPaginationNoHOLBlockingNegCacheAndBackoff(t *testing.T) {
	mkt := Market{
		MarketID:       "BTC-USD",
		FeedID:         "BTC/USD",
		MaintMarginBps: 150,
		TakerFeeBps:    6,
		MinDelayBlocks: 1,
		MaxTickOffset:  25,
		MaxSettleWin:   180,
	}
	// 205 pending orders to span 2 pages; first has unfillable window (CommitTime 100), second is fillable (140).
	orders := make([]Order, 0, 205)
	orders = append(orders,
		Order{OrderID: 1, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 190, CommitTime: 100, ExpireTime: 300},
		Order{OrderID: 2, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 195, CommitTime: 140, ExpireTime: 320},
	)
	for i := uint64(3); i <= 205; i++ {
		orders = append(orders, Order{OrderID: i, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", TriggerPrice: 1, CommitHeight: 190, CommitTime: 100})
	}
	positions := []Position{
		{Trader: "g1u1", MarketID: "BTC-USD", Side: "LONG", CollateralDenom: "ugnot", CollateralAmt: 100, SizeUSD: 10000_00000000, SizeBase: 20_000_000, EntryPrice: 50000_00000000},
		{Trader: "g1u2", MarketID: "BTC-USD", Side: "LONG", CollateralDenom: "ugnot", CollateralAmt: 100, SizeUSD: 10000_00000000, SizeBase: 20_000_000, EntryPrice: 50000_00000000},
	}
	rpc := &pagedRPC{state: ChainState{BlockHeight: 200, BlockTime: 150}, markets: []Market{mkt}, orders: orders, positions: positions}
	ora := &selectiveOracle{}
	tx := &failingBroadcaster{}
	svc := NewService(Config{EngineRealm: "r/engine", VaultRealm: "r/vault", DryRun: true}, rpc, ora, tx)

	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := svc.pendingCount.Load(); got != 205 {
		t.Fatalf("expected 205 paginated pending orders, got %d", got)
	}
	// Order #2 must bypass failed anchor #1 and attempt broadcast once; ugnot liqs skipped because GNOT/USD failed.
	if tx.calls != 1 {
		t.Fatalf("expected 1 broadcast attempt for order #2 (and 0 for ugnot liqs), got %d", tx.calls)
	}
	// Negative cache ensures GNOT/USD is only fetched once across both ugnot positions.
	if ora.latestCalls["GNOT/USD"] != 1 {
		t.Fatalf("expected negative-cached single GNOT/USD fetch, got %d", ora.latestCalls["GNOT/USD"])
	}
	// Second immediate cycle must respect failure backoff for order #2.
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if tx.calls != 1 {
		t.Fatalf("expected order #2 to stay in backoff on second cycle, got %d calls", tx.calls)
	}
}
