package keeper

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"
	"time"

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

func TestCheckTriggerLimitReduceOnly(t *testing.T) {
	longClose := Order{OrderType: "LIMIT", Side: "LONG", ReduceOnly: true, TriggerPrice: 50_000_00000000}
	if checkTrigger(longClose, 49_999_00000000) {
		t.Fatal("reduce-only LONG limit must not trigger below triggerPrice")
	}
	if !checkTrigger(longClose, 50_000_00000000) {
		t.Fatal("reduce-only LONG limit must trigger at markPrice >= triggerPrice")
	}

	shortClose := Order{OrderType: "LIMIT", Side: "SHORT", ReduceOnly: true, TriggerPrice: 50_000_00000000}
	if checkTrigger(shortClose, 50_001_00000000) {
		t.Fatal("reduce-only SHORT limit must not trigger above triggerPrice")
	}
	if !checkTrigger(shortClose, 50_000_00000000) {
		t.Fatal("reduce-only SHORT limit must trigger at markPrice <= triggerPrice")
	}
}

func TestConditionalLimitRespectsDelayAndExpiry(t *testing.T) {
	rpc := &mockRPC{
		state: ChainState{BlockHeight: 100, BlockTime: 1700000200},
		markets: []Market{{
			MarketID:       "BTC-USD",
			FeedID:         "BTC/USD",
			MaintMarginBps: 150,
			TakerFeeBps:    6,
			MinDelayBlocks: 2,
			MaxTickOffset:  25,
			MaxSettleWin:   180,
		}},
		orders: []Order{
			// Delay not elapsed: CommitHeight(99) + MinDelayBlocks(2) = 101 > 100
			{OrderID: 1, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", CollateralDenom: "ausdc", TriggerPrice: 51_000_00000000, CommitHeight: 99, CommitTime: 1700000195},
			// Delay elapsed (90 + 2 <= 100), but expired (ExpireTime 1700000150 < 1700000200)
			{OrderID: 2, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", CollateralDenom: "ausdc", TriggerPrice: 51_000_00000000, CommitHeight: 90, CommitTime: 1700000100, ExpireTime: 1700000150},
			// Eligible triggerable limit order
			{OrderID: 3, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", CollateralDenom: "ausdc", TriggerPrice: 51_000_00000000, CommitHeight: 95, CommitTime: 1700000180, ExpireTime: 1700000500},
		},
	}
	ora := &mockOracle{ticks: map[string]oracle.Tick{
		"BTC/USD": {FeedID: "BTC/USD", MarkPrice: 50_000_00000000, Timestamp: 1700000199, QuorumMet: true, PackedObservations: "obs-btc"},
	}}
	tx := &mockBroadcaster{}
	svc := NewService(Config{EngineRealm: "gno.land/r/astroperp/engine", VaultRealm: "gno.land/r/astroperp/lp_vault"}, rpc, ora, tx)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(tx.calls) != 2 ||
		tx.calls[0].fn != "CancelOrder" || len(tx.calls[0].args) != 1 || tx.calls[0].args[0] != "2" ||
		tx.calls[1].fn != "ExecuteOrderBatch" || len(tx.calls[1].args) < 2 || tx.calls[1].args[1] != "3" {
		t.Fatalf("expected CancelOrder(#2) + ExecuteOrderBatch(#3) (skipping #1 delay), got calls=%+v", tx.calls)
	}
}

type failingMarketBroadcaster struct {
	errToReturn error
	retOut      string
	calls       int
}

func (b *failingMarketBroadcaster) Call(_ context.Context, _, fn string, _ []string, _ string) (string, error) {
	b.calls++
	if fn == "ExecuteOrderBatch" && b.errToReturn != nil {
		return "", b.errToReturn
	}
	return b.retOut, nil
}

func TestMarketFailBackoffAndParseBatchExecutedCount(t *testing.T) {
	if got := parseBatchExecutedCount("(1 int,2 int)"); got != 1 {
		t.Fatalf("expected 1 from tuple, got %d", got)
	}
	if got := parseBatchExecutedCount("dry-run:r/engine.ExecuteOrderBatch(4 args)"); got != 0 {
		t.Fatalf("expected 0 for dry-run, got %d", got)
	}
	if got := parseBatchExecutedCount("ok"); got != 0 {
		t.Fatalf("expected 0 for ok, got %d", got)
	}

	defaultSvc := NewService(Config{}, &mockRPC{}, &mockOracle{}, &mockBroadcaster{})
	if defaultSvc.marketFailBackoff != defaultMarketFailBackoff {
		t.Fatalf("expected defaultMarketFailBackoff 2s, got %v", defaultSvc.marketFailBackoff)
	}

	rpc := &mockRPC{
		state: ChainState{BlockHeight: 110, BlockTime: 1700000200},
		markets: []Market{{
			MarketID: "BTC-USD", FeedID: "BTC/USD", MaintMarginBps: 150, TakerFeeBps: 6,
			MinDelayBlocks: 1, MaxTickOffset: 25, MaxSettleWin: 180,
		}},
		orders: []Order{{
			OrderID: 7, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc",
			CommitHeight: 108, CommitTime: 1700000180,
		}},
	}
	ora := &mockOracle{ticks: map[string]oracle.Tick{
		"BTC/USD": {FeedID: "BTC/USD", MarkPrice: 50_000_00000000, Timestamp: 1700000185, QuorumMet: true, PackedObservations: "obs-btc"},
	}}
	tx := &failingMarketBroadcaster{errToReturn: errors.New("mempool error"), retOut: "(2 int,0 int)"}
	svc := NewService(Config{
		EngineRealm:       "gno.land/r/astroperp/engine",
		VaultRealm:        "gno.land/r/astroperp/lp_vault",
		MarketFailBackoff: 60 * time.Millisecond,
	}, rpc, ora, tx)

	// 1st failure puts order:7 into 60ms backoff (not 15s default)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if tx.calls != 1 {
		t.Fatalf("expected 1 call on failure, got %d", tx.calls)
	}
	// Immediate 2nd cycle stays backed off
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if tx.calls != 1 {
		t.Fatalf("expected immediate retry to skip backed-off order:7, got %d calls", tx.calls)
	}

	// Wait 80ms (> 60ms MarketFailBackoff, well under 15s default) and succeed returning (2 int,0 int)
	time.Sleep(80 * time.Millisecond)
	tx.errToReturn = nil
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if tx.calls != 2 {
		t.Fatalf("expected retry after 60ms MarketFailBackoff, got %d calls", tx.calls)
	}
	if svc.execs.Load() != 2 {
		t.Fatalf("expected execs incremented by 2 from '(2 int,0 int)', got %d", svc.execs.Load())
	}
}

type rebalanceRPC struct {
	state         ChainState
	markets       []Market
	treasuryUgnot uint64
}

func (r *rebalanceRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	var raw []byte
	switch {
	case strings.Contains(expr, "ExportStateJSON"):
		raw, _ = json.Marshal(r.state)
	case strings.Contains(expr, "ExportMarketsJSON"):
		raw, _ = json.Marshal(map[string]any{"markets": r.markets})
	case strings.Contains(expr, "ExportPendingOrdersJSON"):
		raw = []byte(`{"orders":[]}`)
	case strings.Contains(expr, "ExportAllOpenPositionsJSON"):
		raw = []byte(`{"positions":[]}`)
	case strings.Contains(expr, "ExportVaultJSON"):
		raw = []byte(fmt.Sprintf(`{"ugnot_factor_bps":8500,"treasury_ugnot":%d,"rebalance_discount_bps":50}`, r.treasuryUgnot))
	}
	return json.Unmarshal(raw, dst)
}

func TestStepOncePeriodicFundingAndTreasuryRebalance(t *testing.T) {
	rpc := &rebalanceRPC{
		state: ChainState{BlockHeight: 150, BlockTime: 1700000500},
		markets: []Market{
			{MarketID: "BTC-USD", FeedID: "BTC/USD", LongSizeUSD: 50_000_00000000, MaxTickOffset: 25, MaxSettleWin: 180},
			{MarketID: "ETH-USD", FeedID: "ETH/USD", LongSizeUSD: 0, ShortSizeUSD: 0, MaxTickOffset: 25, MaxSettleWin: 180},
		},
		treasuryUgnot: 5_000_000,
	}
	ora := &mockOracle{ticks: map[string]oracle.Tick{
		"GNOT/USD": {FeedID: "GNOT/USD", MarkPrice: 4_000_000, Timestamp: 1700000499, QuorumMet: true, PackedObservations: "obs-gnot"},
	}}
	tx := &mockBroadcaster{}
	svc := NewService(Config{
		EngineRealm:               "gno.land/r/astroperp/engine",
		VaultRealm:                "gno.land/r/astroperp/lp_vault",
		FundingInterval:           time.Hour,
		MinTreasuryRebalanceUgnot: 1_000_000,
		RebalanceSlippageBps:      50,
	}, rpc, ora, tx)

	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if svc.fundingSettled.Load() != 1 {
		t.Fatalf("expected 1 SettleFunding call on active BTC-USD, got %d", svc.fundingSettled.Load())
	}
	if svc.rebalances.Load() != 1 {
		t.Fatalf("expected 1 BuyTreasuryUgnot call, got %d", svc.rebalances.Load())
	}

	var sawFundingBTC, sawBuyTreasury bool
	for _, c := range tx.calls {
		if c.fn == "SettleFunding" && len(c.args) == 1 && c.args[0] == "BTC-USD" {
			sawFundingBTC = true
		}
		if c.fn == "SettleFunding" && len(c.args) == 1 && c.args[0] == "ETH-USD" {
			t.Fatal("must not call SettleFunding on flat market ETH-USD")
		}
		if c.fn == "BuyTreasuryUgnot" && len(c.args) == 3 && c.args[2] == "obs-gnot" {
			sawBuyTreasury = true
		}
	}
	if !sawFundingBTC || !sawBuyTreasury {
		t.Fatalf("missing expected funding or rebalance call: %+v", tx.calls)
	}

	// Immediate 2nd StepOnce skips SettleFunding within FundingInterval
	rpc.treasuryUgnot = 0
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if svc.fundingSettled.Load() != 1 {
		t.Fatalf("expected SettleFunding skipped within FundingInterval, got %d", svc.fundingSettled.Load())
	}
}

type lpQueueRPC struct {
	state      ChainState
	markets    []Market
	lpRequests []LPRequest
}

func (r *lpQueueRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	var raw []byte
	switch {
	case strings.Contains(expr, "ExportStateJSON"):
		raw, _ = json.Marshal(r.state)
	case strings.Contains(expr, "ExportMarketsJSON"):
		raw, _ = json.Marshal(map[string]any{"markets": r.markets})
	case strings.Contains(expr, "ExportPendingOrdersJSON"):
		raw = []byte(`{"orders":[]}`)
	case strings.Contains(expr, "ExportAllOpenPositionsJSON"):
		raw = []byte(`{"positions":[]}`)
	case strings.Contains(expr, "ExportPendingLPRequestsJSON"):
		raw, _ = json.Marshal(map[string]any{"requests": r.lpRequests})
	case strings.Contains(expr, "ExportVaultJSON"):
		raw = []byte(`{"ugnot_factor_bps":8500}`)
	}
	return json.Unmarshal(raw, dst)
}

type lpWindowOracle struct {
	calls []string
}

func (o *lpWindowOracle) FetchTickAfter(_ context.Context, feedID string, afterTs, maxTs int64) (oracle.Tick, error) {
	o.calls = append(o.calls, fmt.Sprintf("%s:%d:%d", feedID, afterTs, maxTs))
	return oracle.Tick{
		FeedID:             feedID,
		MarkPrice:          50_000_00000000,
		Timestamp:          afterTs,
		QuorumMet:          true,
		PackedObservations: "obs-" + feedID,
	}, nil
}

func (o *lpWindowOracle) FetchLatest(_ context.Context, feedID string) (oracle.Tick, error) {
	return oracle.Tick{FeedID: feedID, MarkPrice: 50_000_00000000, Timestamp: 1700000500, QuorumMet: true, PackedObservations: "obs-latest"}, nil
}

func TestStepOnceProcessesAndCancelsLPRequests(t *testing.T) {
	rpc := &lpQueueRPC{
		state: ChainState{
			BlockHeight:          205,
			BlockTime:            1700000500,
			LPMinDelayBlocks:     2,
			LPMaxTickOffsetSec:   6,
			LPMaxSettleWindowSec: 45,
		},
		markets: []Market{
			{MarketID: "BTC-USD", FeedID: "BTC/USD", LongSizeUSD: 10_000_00000000, MaxTickOffset: 6, MaxSettleWin: 45},
			{MarketID: "ETH-USD", FeedID: "ETH/USD", LongSizeUSD: 0, ShortSizeUSD: 0, MaxTickOffset: 6, MaxSettleWin: 45},
		},
		lpRequests: []LPRequest{
			// #1: min delay not met (CommitHeight 204 + 2 = 206 > 205) -> skipped
			{RequestID: 1, Action: "DEPOSIT", Tranche: "JUNIOR", Amount: 1_000_000, CommitHeight: 204, CommitTime: 1700000490},
			// #2: expired (CommitTime 1700000400 + 45 < 1700000500) -> CancelExpiredLPRequest
			{RequestID: 2, Action: "DEPOSIT", Tranche: "SENIOR", Amount: 2_000_000, CommitHeight: 190, CommitTime: 1700000400},
			// #3: ready (CommitHeight 200 + 2 <= 205, CommitTime 1700000480 + 45 >= 1700000500) -> ExecuteLPRequest
			{RequestID: 3, Action: "WITHDRAW", Tranche: "JUNIOR", Amount: 500_000, CommitHeight: 200, CommitTime: 1700000480},
		},
	}
	ora := &lpWindowOracle{}
	tx := &mockBroadcaster{}
	svc := NewService(Config{
		EngineRealm: "gno.land/r/astroperp/engine",
		VaultRealm:  "gno.land/r/astroperp/lp_vault",
	}, rpc, ora, tx)

	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if svc.lpCancs.Load() != 1 || svc.lpExecs.Load() != 1 || svc.pendingLPCount.Load() != 3 {
		t.Fatalf("unexpected LP queue counters: execs=%d cancs=%d pending=%d", svc.lpExecs.Load(), svc.lpCancs.Load(), svc.pendingLPCount.Load())
	}
	if len(tx.calls) != 2 {
		t.Fatalf("expected 2 LP tx calls, got %+v", tx.calls)
	}
	if tx.calls[0].fn != "CancelExpiredLPRequest" || len(tx.calls[0].args) != 1 || tx.calls[0].args[0] != "2" {
		t.Fatalf("unexpected cancel call: %+v", tx.calls[0])
	}
	if tx.calls[1].fn != "ExecuteLPRequest" || len(tx.calls[1].args) != 2 || tx.calls[1].args[0] != "3" || tx.calls[1].args[1] != "BTC/USD|obs-BTC/USD" {
		t.Fatalf("unexpected execute call: %+v", tx.calls[1])
	}
	if len(ora.calls) != 1 || ora.calls[0] != "BTC/USD:1700000480:1700000486" {
		t.Fatalf("expected post-commit FetchTickAfter [481..486] with afterTs=480 for active BTC/USD only, got %v", ora.calls)
	}
}

type pagedLPAndCondRPC struct {
	state      ChainState
	markets    []Market
	orders     []Order
	lpRequests []LPRequest
}

func (p *pagedLPAndCondRPC) QEval(_ context.Context, _ string) (string, error) {
	return "", nil
}

func (p *pagedLPAndCondRPC) QEvalJSON(_ context.Context, expr string, dst any) error {
	var raw []byte
	switch {
	case strings.Contains(expr, "ExportStateJSON"):
		raw, _ = json.Marshal(p.state)
	case strings.Contains(expr, "ExportMarketsJSON"):
		raw, _ = json.Marshal(map[string]any{"markets": p.markets})
	case strings.Contains(expr, "ExportPendingOrdersJSON"):
		raw, _ = json.Marshal(map[string]any{"total": len(p.orders), "orders": p.orders})
	case strings.Contains(expr, "ExportAllOpenPositionsJSON"):
		raw = []byte(`{"total":0,"positions":[]}`)
	case strings.Contains(expr, "ExportPendingLPRequestsJSON"):
		var offset, limit int
		_, _ = fmt.Sscanf(expr[strings.Index(expr, "("):], "(%d,%d)", &offset, &limit)
		if offset > len(p.lpRequests) {
			offset = len(p.lpRequests)
		}
		end := offset + limit
		if end > len(p.lpRequests) {
			end = len(p.lpRequests)
		}
		raw, _ = json.Marshal(map[string]any{"total": len(p.lpRequests), "requests": p.lpRequests[offset:end]})
	case strings.Contains(expr, "ExportVaultJSON"):
		raw = []byte(`{"ugnot_factor_bps":8500}`)
	}
	return json.Unmarshal(raw, dst)
}

func TestKeeperPaginatesLPRequestsAndCancelsExpiredCondOrder(t *testing.T) {
	reqs := make([]LPRequest, 0, 105)
	for i := uint64(1); i <= 104; i++ {
		reqs = append(reqs, LPRequest{RequestID: i, Action: "DEPOSIT", Tranche: "JUNIOR", Amount: 1_000_000, CommitHeight: 205, CommitTime: 1700000495})
	}
	reqs = append(reqs, LPRequest{RequestID: 105, Action: "DEPOSIT", Tranche: "JUNIOR", Amount: 1_000_000, CommitHeight: 190, CommitTime: 1700000400})
	rpc := &pagedLPAndCondRPC{
		state:   ChainState{BlockHeight: 205, BlockTime: 1700000500, LPMinDelayBlocks: 1, LPMaxTickOffsetSec: 6, LPMaxSettleWindowSec: 45},
		markets: []Market{{MarketID: "BTC-USD", FeedID: "BTC/USD", MinDelayBlocks: 1, MaxTickOffset: 6, MaxSettleWin: 45}},
		orders:  []Order{{OrderID: 99, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", CommitHeight: 150, CommitTime: 1700000100, ExpireTime: 1700000400}},
		lpRequests: reqs,
	}
	tx := &mockBroadcaster{}
	svc := NewService(Config{EngineRealm: "gno.land/r/astroperp/engine", VaultRealm: "gno.land/r/astroperp/lp_vault"}, rpc, &lpWindowOracle{}, tx)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if svc.pendingLPCount.Load() != 105 || svc.cancs.Load() != 1 || svc.lpCancs.Load() != 1 {
		t.Fatalf("expected pendingLP=105 cancs=1 lpCancs=1, got pendingLP=%d cancs=%d lpCancs=%d", svc.pendingLPCount.Load(), svc.cancs.Load(), svc.lpCancs.Load())
	}
}

type stepRatioOracle struct {
	steps map[string][]oracle.Tick
}

func (o *stepRatioOracle) FetchTickAfter(ctx context.Context, feedID string, afterTs, maxTs int64) (oracle.Tick, error) {
	return o.FetchTickStep(ctx, feedID, afterTs, maxTs)
}

func (o *stepRatioOracle) FetchTickStep(_ context.Context, feedID string, afterTs, maxTs int64) (oracle.Tick, error) {
	for _, tk := range o.steps[feedID] {
		ts := tk.EffectiveTimestamp()
		if ts > afterTs && (maxTs == 0 || ts <= maxTs) {
			return tk, nil
		}
	}
	return oracle.Tick{}, errors.New("no matching tick")
}

func (o *stepRatioOracle) FetchLatest(_ context.Context, feedID string) (oracle.Tick, error) {
	list := o.steps[feedID]
	if len(list) == 0 {
		return oracle.Tick{}, errors.New("empty")
	}
	return list[len(list)-1], nil
}

func TestKeeperV31ZeroExecBackoffRatioStepAndProfitability(t *testing.T) {
	if exec, skip, ok := parseGnoTwoIntReturn("(2 int)\n(1 int)"); !ok || exec != 2 || skip != 1 {
		t.Fatalf("unexpected multiline tuple parse: ok=%v exec=%d skip=%d", ok, exec, skip)
	}

	// 1) Executed==0 backs off without clearing failure + expired CancelOrder allowed on paused market + AcceptablePrice filter on cond order
	rpc := &mockRPC{
		state: ChainState{BlockHeight: 110, BlockTime: 1700000200},
		markets: []Market{
			{MarketID: "BTC-USD", FeedID: "BTC/USD", MaintMarginBps: 150, TakerFeeBps: 6, MinDelayBlocks: 1, MaxTickOffset: 25, MaxSettleWin: 180, LastAccrualTime: 1700000100},
			{MarketID: "PAUSED-USD", FeedID: "ETH/USD", Paused: true, MaxSettleWin: 60},
		},
		orders: []Order{
			{OrderID: 1, MarketID: "BTC-USD", Side: "LONG", OrderType: "MARKET", CollateralDenom: "ausdc", CommitHeight: 108, CommitTime: 1700000180},
			{OrderID: 2, MarketID: "BTC-USD", Side: "LONG", OrderType: "LIMIT", TriggerPrice: 51_000_00000000, AcceptablePrice: 49_000_00000000, CollateralDenom: "ausdc", CommitHeight: 100, CommitTime: 1700000100},
			{OrderID: 3, MarketID: "PAUSED-USD", Side: "LONG", OrderType: "MARKET", CommitHeight: 10, CommitTime: 1700000000}, // expired on paused market
		},
	}
	ora := &mockOracle{ticks: map[string]oracle.Tick{
		"BTC/USD": {FeedID: "BTC/USD", MarkPrice: 50_000_00000000, Timestamp: 1700000185, QuorumMet: true, PackedObservations: "obs-btc"},
	}}
	tx := &failingMarketBroadcaster{retOut: "(0 int)\n(1 int)"}
	svc := NewService(Config{
		EngineRealm:       "r/engine",
		VaultRealm:        "r/vault",
		MarketFailBackoff: time.Minute,
	}, rpc, ora, tx)
	if err := svc.StepOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !svc.inBackoff("order:1", time.Now()) {
		t.Fatal("expected order:1 in backoff when ExecuteOrderBatch returned executed=0")
	}
	if svc.cancs.Load() != 1 || svc.execs.Load() != 0 {
		t.Fatalf("expected 1 paused expired cancel and 0 execs (LIMIT filtered by AcceptablePrice), got cancs=%d execs=%d", svc.cancs.Load(), svc.execs.Load())
	}

	// 2) StepOracleClient aligns skewed ratio legs within [CommitTime+1..CommitTime+MaxTickOffset]
	ratioOra := &stepRatioOracle{
		steps: map[string][]oracle.Tick{
			"ETH/USD": {
				{FeedID: "ETH/USD", MarkPrice: 3000_00000000, Timestamp: 1700000181, QuorumMet: true, PackedObservations: "eth-1"},
				{FeedID: "ETH/USD", MarkPrice: 3001_00000000, Timestamp: 1700000189, QuorumMet: true, PackedObservations: "eth-2"},
			},
			"BTC/USD": {
				{FeedID: "BTC/USD", MarkPrice: 50000_00000000, Timestamp: 1700000190, QuorumMet: true, PackedObservations: "btc-1"},
			},
		},
	}
	ethBtc := Market{MarketID: "ETH-BTC", FeedID: "ETH/USD", QuoteFeedID: "BTC/USD", IsRatio: true, MaxLegSkewSec: 3}
	bTk, qTk, err := (&Service{ora: ratioOra}).fetchAlignedRatioTicks(context.Background(), ethBtc, 1700000180, 1700000195)
	if err != nil || bTk.EffectiveTimestamp() != 1700000189 || qTk.EffectiveTimestamp() != 1700000190 {
		t.Fatalf("expected stepped ratio alignment (189, 190), got (%d, %d) err=%v", bTk.EffectiveTimestamp(), qTk.EffectiveTimestamp(), err)
	}

	// 3) Unaccrued borrow projection & EstimateLiquidationBonusUSD dust gate
	pos := Position{
		Trader: "g1a", MarketID: "BTC-USD", Side: "LONG", CollateralDenom: "ausdc", CollateralAmt: 160_000000, // $160
		SizeUSD: 10000_00000000, SizeBase: 20_000_000, EntryPrice: 50000_00000000,
	}
	mktProj := Market{
		MarketID: "BTC-USD", MaintMarginBps: 150, TakerFeeBps: 6, LongSizeUSD: 50000_00000000,
		BorrowRateBpsPerHr: 50, LastAccrualTime: 1700000000,
	}
	// At mark=$50k with 0 accrued time -> equity ~$154 > $150 MMR (not liquidatable); after 7200s unaccrued borrow -> equity drops below MMR!
	if IsLikelyLiquidatableAt(pos, mktProj, 50000_00000000, 0, 8500, 1700000000, 100000_00000000) {
		t.Fatal("expected position safe at LastAccrualTime")
	}
	if !IsLikelyLiquidatableAt(pos, mktProj, 50000_00000000, 0, 8500, 1700007200, 100000_00000000) {
		t.Fatal("expected position liquidatable after projecting 2h unaccrued borrow")
	}
	if bonus := EstimateLiquidationBonusUSD(Position{
		Trader: "g1dust", MarketID: "BTC-USD", Side: "LONG", CollateralDenom: "ausdc", CollateralAmt: 5_000000,
		SizeUSD: 5_00000000, SizeBase: 10_000, EntryPrice: 50000_00000000,
	}, Market{SoftLiqCloseBps: 2500, SoftLiqBonusBps: 500}, 50000_00000000, 0, 8500); bonus >= 1_00000000 {
		t.Fatalf("expected dust bonus < $1, got %d", bonus)
	}
}
