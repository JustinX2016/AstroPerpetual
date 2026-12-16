package math

import (
	"testing"

	"gno.land/p/astrooracle/types_v2"
	"gno.land/p/astroperp/fp"
	"gno.land/p/astroperp/types"
)

func sampleConfig() types.MarketConfig {
	return types.MarketConfig{
		MarketID:                 "BTC-USD",
		FeedID:                   "BTC/USD",
		MaxLeverageBps:           250_000, // 25x
		MaintMarginBps:           150,     // 1.5%
		TakerFeeBps:              6,       // 0.06%
		LiqBonusBps:              50,      // 0.50%
		SkewScaleUSD:             50_000_000 * fp.UsdScale,
		MaxFundingRatePerYearBps: 10_000, // 100%
		MaxBorrowRatePerYearBps:  3_000,  // 30%
		MaxLongOIUSD:             1_000_000 * fp.UsdScale,
		MaxShortOIUSD:            1_000_000 * fp.UsdScale,
		MinOrderSizeUSD:          10 * fp.UsdScale,
		MinDelayBlocks:           1,
		MaxTickOffsetSec:         25,
		MaxSettleWindowSec:       180,
	}
}

func TestExecutionPriceSkewImpactAndRounding(t *testing.T) {
	oracle := 50_000 * fp.PriceScale
	skewScale := 1_000_000 * fp.UsdScale

	// Long increase on balanced book pushes price UP.
	execLong, impLong, ok := ExecutionPrice(oracle, 0, 0, 100_000*fp.UsdScale, true, true, skewScale)
	if !ok {
		t.Fatalf("ExecutionPrice failed")
	}
	// midpoint skew = 50,000 / 1,000,000 = +5% -> +500 bps -> $52,500
	if execLong != 52_500*fp.PriceScale || impLong != 500 {
		t.Fatalf("unexpected long exec: price=%d impact=%d", execLong, impLong)
	}

	// Short increase on long-heavy book (reduces skew) receives favorable improvement -> price still above oracle but lower than long.
	execShort, impShort, ok := ExecutionPrice(oracle, 200_000*fp.UsdScale, 0, 100_000*fp.UsdScale, false, true, skewScale)
	if !ok || execShort <= oracle || impShort <= 0 {
		t.Fatalf("unexpected short reducing skew: price=%d impact=%d ok=%v", execShort, impShort, ok)
	}
}

func TestExecutionPricePiecewiseMarginalClamp(t *testing.T) {
	oracle := 50_000 * fp.PriceScale
	skewScale := 1_000_000 * fp.UsdScale

	// Buy across [0, 1,000,000] crosses +500,000 (+5000 bps cap) halfway:
	// [0, 500k] averages +2500 bps ($62,500) and [500k, 1M] clamps at +5000 bps ($75,000) -> exact average +3750 bps ($68,750).
	pCross, impCross, ok := ExecutionPrice(oracle, 0, 0, 1_000_000*fp.UsdScale, true, true, skewScale)
	if !ok || impCross != 3750 || pCross != 68_750*fp.PriceScale {
		t.Fatalf("expected piecewise clamped buy $68,750 (+3750 bps), got price=%d impact=%d ok=%v", pCross, impCross, ok)
	}
	pLeg1, _, ok1 := ExecutionPrice(oracle, 0, 0, 500_000*fp.UsdScale, true, true, skewScale)
	pLeg2, _, ok2 := ExecutionPrice(oracle, 500_000*fp.UsdScale, 0, 500_000*fp.UsdScale, true, true, skewScale)
	if !ok1 || !ok2 || (pLeg1+pLeg2)/2 != pCross {
		t.Fatalf("expected split average to equal integrated clamped price: leg1=%d leg2=%d full=%d", pLeg1, pLeg2, pCross)
	}

	// Symmetric negative crossing [0, -1,000,000] -> -3750 bps ($31,250).
	pNeg, impNeg, ok := ExecutionPrice(oracle, 0, 0, 1_000_000*fp.UsdScale, false, true, skewScale)
	if !ok || impNeg != -3750 || pNeg != 31_250*fp.PriceScale {
		t.Fatalf("expected piecewise clamped sell $31,250 (-3750 bps), got price=%d impact=%d ok=%v", pNeg, impNeg, ok)
	}

	// Crossing both -500k and +500k: from -1M to +2M (span 3M):
	// [-1M, -500k] -> -0.5*0.5M, [-500k, 500k] -> 0, [500k, 2M] -> +0.5*1.5M => avg +1/6 (+1666 bps).
	plan, ok := ComputeBatchClearing(oracle, 0, 1_000_000*fp.UsdScale, 3_000_000*fp.UsdScale, 0, skewScale)
	if !ok || plan.ImpactBps != 1666 || plan.BuyExecPrice < plan.SellExecPrice || plan.BuyExecPrice-plan.SellExecPrice > 1 {
		t.Fatalf("unexpected double-saturated batch plan: %+v ok=%v", plan, ok)
	}
}

func TestAggregateNetTraderUPnLMatchesIndividualSum(t *testing.T) {
	p1Entry := uint64(50_000 * fp.PriceScale)
	p2Entry := uint64(52_000 * fp.PriceScale)
	s1Entry := uint64(48_000 * fp.PriceScale)

	pos1SizeUSD := uint64(10_000 * fp.UsdScale)
	pos1Base, _ := fp.MulDiv64Floor(pos1SizeUSD, fp.PriceScale, p1Entry)
	pos2SizeUSD := uint64(15_600 * fp.UsdScale)
	pos2Base, _ := fp.MulDiv64Floor(pos2SizeUSD, fp.PriceScale, p2Entry)
	s1SizeUSD := uint64(12_000 * fp.UsdScale)
	s1Base, _ := fp.MulDiv64Floor(s1SizeUSD, fp.PriceScale, s1Entry)

	st := types.MarketState{
		LongSizeUSD:   pos1SizeUSD + pos2SizeUSD,
		LongSizeBase:  pos1Base + pos2Base,
		ShortSizeUSD:  s1SizeUSD,
		ShortSizeBase: s1Base,
	}

	mark := uint64(55_000 * fp.PriceScale)
	p1, _ := PositionPnLUSD(types.SideLong, pos1SizeUSD, pos1Base, mark)
	p2, _ := PositionPnLUSD(types.SideLong, pos2SizeUSD, pos2Base, mark)
	s1, _ := PositionPnLUSD(types.SideShort, s1SizeUSD, s1Base, mark)

	sumInd, _ := p1.Add(p2)
	sumInd, _ = sumInd.Add(s1)

	agg, ok := MarketNetTraderUPnLUSD(st, mark)
	if !ok {
		t.Fatalf("MarketNetTraderUPnLUSD failed")
	}

	diff, _ := agg.Sub(sumInd)
	if diff.Abs().Hi != 0 || diff.Abs().Lo > 10 {
		t.Fatalf("expected O(1) aggregate PnL within 10 wei of individual sum, agg=%s sum=%s", agg.String(), sumInd.String())
	}
}

func TestFundingBorrowAndLiquidation(t *testing.T) {
	cfg := sampleConfig()
	st := types.MarketState{
		LongSizeUSD:   500_000 * fp.UsdScale,
		LongSizeBase:  10 * fp.PriceScale, // avg $50,000
		ShortSizeUSD:  100_000 * fp.UsdScale,
		ShortSizeBase: 2 * fp.PriceScale,
	}
	poolEq := uint64(1_000_000 * fp.UsdScale)

	dFL, dFS, dBL, dBS, ok := ComputeAccrualDeltas(st, cfg, poolEq, 3600)
	if !ok {
		t.Fatalf("ComputeAccrualDeltas failed")
	}
	if !dFL.IsPos() || !dFS.IsNeg() {
		t.Fatalf("expected long pays (+) and short receives (-), got dFL=%s dFS=%s", dFL.String(), dFS.String())
	}
	if dBL.IsZero() || dBS.IsZero() || dBL.Cmp(dBS) <= 0 {
		t.Fatalf("expected long borrow > short borrow > 0")
	}

	st.CumFundingLong = dFL
	st.CumBorrowLong = dBL

	// 10x long position with $1,000 margin and $10,000 size at $50,000
	pos := types.Position{
		MarketID:        "BTC-USD",
		Side:            types.SideLong,
		CollateralDenom: types.CollateralAUSDC,
		CollateralAmt:   1_000 * fp.TokenScale,
		SizeUSD:         10_000 * fp.UsdScale,
		SizeBase:        20_000_000, // 0.2 BTC
		EntryPrice:      50_000 * fp.PriceScale,
	}

	evalHealthy, ok := EvaluatePosition(pos, st, cfg, 50_000*fp.PriceScale, 0, 8500)
	if !ok || evalHealthy.Liquidatable {
		t.Fatalf("expected position healthy at entry price, eval=%+v", evalHealthy)
	}

	// Price drops 9% to $45,500 -> PnL = -$900, equity ~$100 <= MMR $150 -> liquidatable
	evalLiq, ok := EvaluatePosition(pos, st, cfg, 45_500*fp.PriceScale, 0, 8500)
	if !ok || !evalLiq.Liquidatable {
		t.Fatalf("expected position liquidatable at $45,500, equity=%s maint=%d", evalLiq.EquityUSD.String(), evalLiq.MaintMarginUSD)
	}
}

func TestCollateralAndALPShares(t *testing.T) {
	gnotPrice := uint64(4_000_000) // $0.04
	// 1000 GNOT = 1,000,000,000 ugnot -> $40 * 85% = $34.00
	val, ok := CollateralValueUSD(types.CollateralUGNOT, 1_000_000_000, gnotPrice, 8500)
	if !ok || val != 34*fp.UsdScale {
		t.Fatalf("expected $34 USD collateral value, got %d ok=%v", val, ok)
	}

	shares, ok := CalcMintShares(10_000*fp.TokenScale, 0, 0)
	if !ok || shares != 10_000*fp.TokenScale {
		t.Fatalf("expected 1:1 initial ALP mint")
	}
	// Pool equity grew 20% to $12,000 -> depositing $6,000 mints 5,000 ALP
	shares2, ok := CalcMintShares(6_000*fp.TokenScale, 12_000*fp.TokenScale, 10_000*fp.TokenScale)
	if !ok || shares2 != 5_000*fp.TokenScale {
		t.Fatalf("expected 5000 ALP, got %d", shares2)
	}
	payout, ok := CalcBurnPayout(5_000*fp.TokenScale, 18_000*fp.TokenScale, 15_000*fp.TokenScale)
	if !ok || payout != 6_000*fp.TokenScale {
		t.Fatalf("expected 6000 aUSDC payout, got %d", payout)
	}
}

func TestComputeBatchClearingAndCoWFees(t *testing.T) {
	oracle := 50_000 * fp.PriceScale
	skewScale := 1_000_000 * fp.UsdScale

	// 1. Balanced 100% CoW match on zero-skew book -> exact oracle mid, 0 impact.
	pBal, ok := ComputeBatchClearing(oracle, 0, 0, 100_000*fp.UsdScale, 100_000*fp.UsdScale, skewScale)
	if !ok || pBal.MatchedUSD != 100_000*fp.UsdScale || pBal.BuyExecPrice != oracle || pBal.SellExecPrice != oracle || pBal.ImpactBps != 0 {
		t.Fatalf("unexpected balanced batch plan: %+v ok=%v", pBal, ok)
	}

	// 2. Balanced 100% match on skewed book MUST still price existing spot skew, not drop skewBefore.
	pSkew, ok := ComputeBatchClearing(oracle, 500_000*fp.UsdScale, 0, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10_000_000*fp.UsdScale)
	if !ok || pSkew.ImpactBps != 500 || pSkew.BuyExecPrice <= oracle || pSkew.BuyExecPrice < pSkew.SellExecPrice || pSkew.BuyExecPrice-pSkew.SellExecPrice > 1 {
		t.Fatalf("unexpected skewed balanced batch plan: %+v ok=%v", pSkew, ok)
	}

	// 3. Asymmetric batch: 200k buy vs 100k sell -> net +100k skew -> +500 bps -> $52,500 uniform clearing price.
	pAsym, ok := ComputeBatchClearing(oracle, 0, 0, 200_000*fp.UsdScale, 100_000*fp.UsdScale, skewScale)
	if !ok || pAsym.MatchedUSD != 100_000*fp.UsdScale || pAsym.ImpactBps != 500 || pAsym.BuyExecPrice != 52_500*fp.PriceScale || pAsym.SellExecPrice != 52_500*fp.PriceScale {
		t.Fatalf("unexpected asym batch plan: %+v ok=%v", pAsym, ok)
	}

	// 4. Odd-prime rounding invariance (buy >= sell, diff <= 1).
	oddOracle := uint64(33_333_333_333)
	oddScale := uint64(777_777_777_777)
	pPos, ok := ComputeBatchClearing(oddOracle, 250_000*fp.UsdScale, 10_000*fp.UsdScale, 123_456*fp.UsdScale, 45_678*fp.UsdScale, oddScale)
	if !ok || pPos.BuyExecPrice < pPos.SellExecPrice || pPos.BuyExecPrice-pPos.SellExecPrice > 1 {
		t.Fatalf("positive rounding violation: %+v ok=%v", pPos, ok)
	}
	pNeg, ok := ComputeBatchClearing(oddOracle, 10_000*fp.UsdScale, 250_000*fp.UsdScale, 45_678*fp.UsdScale, 123_456*fp.UsdScale, oddScale)
	if !ok || pNeg.BuyExecPrice < pNeg.SellExecPrice || pNeg.BuyExecPrice-pNeg.SellExecPrice > 1 {
		t.Fatalf("negative rounding violation: %+v ok=%v", pNeg, ok)
	}

	// 5. Pro-rata CoW fee discount math (6 bps base, 50% CoW discount).
	// 100% matched $10k -> $3.00 fee
	f100, m100, ok := BatchSideFeeUSD(10_000*fp.UsdScale, 10_000*fp.UsdScale, 10_000*fp.UsdScale, 6, 5000)
	if !ok || f100 != 3*fp.UsdScale || m100 != 10_000*fp.UsdScale {
		t.Fatalf("expected $3 fee and $10k matched, got fee=%d m=%d ok=%v", f100, m100, ok)
	}
	// 50% matched $10k out of $20k side -> $4.50 fee
	f50, m50, ok := BatchSideFeeUSD(10_000*fp.UsdScale, 20_000*fp.UsdScale, 10_000*fp.UsdScale, 6, 5000)
	if !ok || f50 != 450_000_000 || m50 != 5_000*fp.UsdScale {
		t.Fatalf("expected $4.50 fee and $5k matched, got fee=%d m=%d ok=%v", f50, m50, ok)
	}
	// 0% matched or 0 discount -> full $6.00 fee
	f0, m0, ok := BatchSideFeeUSD(10_000*fp.UsdScale, 10_000*fp.UsdScale, 0, 6, 5000)
	if !ok || f0 != 6*fp.UsdScale || m0 != 0 {
		t.Fatalf("expected $6.00 fee on 0 match, got fee=%d m=%d", f0, m0)
	}
	fNoDisc, _, ok := BatchSideFeeUSD(10_000*fp.UsdScale, 10_000*fp.UsdScale, 10_000*fp.UsdScale, 6, 0)
	if !ok || fNoDisc != 6*fp.UsdScale {
		t.Fatalf("expected $6.00 fee when discount=0, got %d", fNoDisc)
	}
	// Odd takerFeeBps=5 with 50% discount: floor(5 * 5000 / 10000) = 2 discount bps -> 3 bps effective ($3.00).
	fOdd, _, ok := BatchSideFeeUSD(10_000*fp.UsdScale, 10_000*fp.UsdScale, 10_000*fp.UsdScale, 5, 5000)
	if !ok || fOdd != 3*fp.UsdScale {
		t.Fatalf("expected pool-favoring $3.00 on odd fee 5 bps, got %d", fOdd)
	}
}

func TestComputeRatioPrice(t *testing.T) {
	// ETH/BTC = $3,000 / $60,000 = 0.05e8 = 5,000,000; effTs = min(100, 105) = 100.
	r1, ts1, ok := ComputeRatioPrice(3_000*fp.PriceScale, 100, 60_000*fp.PriceScale, 105, 10)
	if !ok || r1 != 5_000_000 || ts1 != 100 {
		t.Fatalf("unexpected ETH/BTC ratio: r=%d ts=%d ok=%v", r1, ts1, ok)
	}

	// GNOT/ATOM = $0.04 / $5.00 = 0.008e8 = 800,000.
	r2, ts2, ok := ComputeRatioPrice(4_000_000, 210, 5*fp.PriceScale, 200, 10)
	if !ok || r2 != 800_000 || ts2 != 200 {
		t.Fatalf("unexpected GNOT/ATOM ratio: r=%d ts=%d ok=%v", r2, ts2, ok)
	}

	// BTC/GNOT = $41,500 / $0.04 = 1,037,500e8 = 103,750,000,000,000.
	r3, ts3, ok := ComputeRatioPrice(41_500*fp.PriceScale, 300, 4_000_000, 310, 10)
	if !ok || r3 != 103_750_000_000_000 || ts3 != 300 {
		t.Fatalf("unexpected BTC/GNOT ratio at exact boundary skew: r=%d ts=%d ok=%v", r3, ts3, ok)
	}

	// Skew exceeding maxLegSkewSec (11 > 10) MUST be rejected.
	if _, _, ok := ComputeRatioPrice(41_500*fp.PriceScale, 300, 4_000_000, 311, 10); ok {
		t.Fatalf("expected reject when |baseTs - quoteTs| > maxLegSkewSec")
	}

	// Invalid / underflow-to-zero inputs MUST be rejected.
	if _, _, ok := ComputeRatioPrice(0, 100, 100, 100, 10); ok {
		t.Fatalf("expected reject on basePrice=0")
	}
	if _, _, ok := ComputeRatioPrice(100, 100, 0, 100, 10); ok {
		t.Fatalf("expected reject on quotePrice=0")
	}
	if _, _, ok := ComputeRatioPrice(100, 0, 100, 100, 10); ok {
		t.Fatalf("expected reject on non-positive timestamp")
	}
	if _, _, ok := ComputeRatioPrice(100, 100, 100, 100, -1); ok {
		t.Fatalf("expected reject on negative maxLegSkewSec")
	}
	if _, _, ok := ComputeRatioPrice(1, 100, 1_000_000_000, 100, 10); ok {
		t.Fatalf("expected reject when ratio truncates to 0")
	}
}

func TestComputePnLShareCloseFeeAndEval(t *testing.T) {
	// heldSec >= minHoldSec: +$500 @ 1500 bps (15%) -> $75.00; 0 -> 0; -$500 -> 0; tiny 1 wei -> clamped to 1.
	fWin, ok := ComputePnLShareCloseFee(10_500*fp.UsdScale, types_v2.I128FromUint64(500*fp.UsdScale), 60, 6, 1500, 60)
	if !ok || fWin != 75*fp.UsdScale {
		t.Fatalf("expected $75 profit share, got %d ok=%v", fWin, ok)
	}
	fZero, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128Zero(), 60, 6, 1500, 60)
	if !ok || fZero != 0 {
		t.Fatalf("expected $0 on breakeven PNL_SHARE, got %d", fZero)
	}
	fLoss, ok := ComputePnLShareCloseFee(9_500*fp.UsdScale, types_v2.I128FromUint64(500*fp.UsdScale).Negate(), 60, 6, 1500, 60)
	if !ok || fLoss != 0 {
		t.Fatalf("expected $0 on held losing PNL_SHARE, got %d", fLoss)
	}
	fWei, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(1), 60, 6, 1500, 60)
	if !ok || fWei != 1 {
		t.Fatalf("expected ceil profit share clamped to profit 1 wei, got %d ok=%v", fWei, ok)
	}

	// Early-close anti-spam guard (heldSec < minHoldSec): charges max(shareFee, 2 * flatCloseFee).
	fEarlyLoss, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(500*fp.UsdScale).Negate(), 10, 6, 1500, 60)
	if !ok || fEarlyLoss != 12*fp.UsdScale {
		t.Fatalf("expected $12 round-trip fallback fee on early close loss, got %d", fEarlyLoss)
	}
	fEarlyWin, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(500*fp.UsdScale), 10, 6, 1500, 60)
	if !ok || fEarlyWin != 75*fp.UsdScale {
		t.Fatalf("expected $75 (> $12) on early close big win, got %d", fEarlyWin)
	}

	// EvaluatePosition reserves accrued profit share for winning PNL_SHARE positions and conservative flat fee on loss.
	cfg := sampleConfig()
	cfg.PnLShareBps = 1500
	st := types.MarketState{}
	pos := types.Position{
		MarketID:        "BTC-USD",
		Side:            types.SideLong,
		CollateralDenom: types.CollateralAUSDC,
		CollateralAmt:   1_000 * fp.TokenScale,
		SizeUSD:         10_000 * fp.UsdScale,
		SizeBase:        20_000_000, // 0.2 BTC @ $50,000
		EntryPrice:      50_000 * fp.PriceScale,
		FeeMode:         types.FeeModePnLShare,
		PnLShareBps:     1500,
	}
	evalWin, ok := EvaluatePosition(pos, st, cfg, 52_500*fp.PriceScale, 0, 8500)
	if !ok || evalWin.CloseFeeUSD != 75*fp.UsdScale {
		t.Fatalf("expected EvaluatePosition CloseFeeUSD == $75 on +$500 win, got %d ok=%v", evalWin.CloseFeeUSD, ok)
	}
	evalLoss, ok := EvaluatePosition(pos, st, cfg, 47_500*fp.PriceScale, 0, 8500)
	// On loss, conservative flat close fee = ceil($9,500 * 6 / 10,000) = $5.70 (570,000,000)
	if !ok || evalLoss.CloseFeeUSD != 570_000_000 {
		t.Fatalf("expected conservative flat CloseFeeUSD $5.70 on loss, got %d ok=%v", evalLoss.CloseFeeUSD, ok)
	}
}

func TestSkewRebateMath(t *testing.T) {
	// 1. SkewReducingPortion
	if got := SkewReducingPortion(100*fp.UsdScale, 100*fp.UsdScale, true, 50*fp.UsdScale); got != 0 {
		t.Fatalf("balanced book should have 0 reducing portion, got %d", got)
	}
	if got := SkewReducingPortion(500*fp.UsdScale, 100*fp.UsdScale, true, 50*fp.UsdScale); got != 0 {
		t.Fatalf("skew-widening buy should have 0 reducing portion, got %d", got)
	}
	if got := SkewReducingPortion(500*fp.UsdScale, 100*fp.UsdScale, false, 150*fp.UsdScale); got != 150*fp.UsdScale {
		t.Fatalf("partial counter-skew sell should reduce full 150, got %d", got)
	}
	if got := SkewReducingPortion(500*fp.UsdScale, 100*fp.UsdScale, false, 400*fp.UsdScale); got != 400*fp.UsdScale {
		t.Fatalf("exact rebalance should reduce full 400, got %d", got)
	}
	if got := SkewReducingPortion(500*fp.UsdScale, 100*fp.UsdScale, false, 700*fp.UsdScale); got != 400*fp.UsdScale {
		t.Fatalf("overshoot sell must clamp reducing portion at 400, got %d", got)
	}
	if got := SkewReducingPortion(100*fp.UsdScale, 500*fp.UsdScale, true, 600*fp.UsdScale); got != 400*fp.UsdScale {
		t.Fatalf("overshoot buy must clamp reducing portion at 400, got %d", got)
	}

	// 2. CounterSkewFeeAndRebate
	// Invalid discount > 10000
	if _, _, ok := CounterSkewFeeAndRebate(10_000*fp.UsdScale, 5_000*fp.UsdScale, 6, 10_001, 0); ok {
		t.Fatalf("expected reject on feeDiscountBps > 10000")
	}
	// 0% discount = full $6 fee, no rebate
	fee0, reb0, ok := CounterSkewFeeAndRebate(10_000*fp.UsdScale, 10_000*fp.UsdScale, 6, 0, 0)
	if !ok || fee0 != 6*fp.UsdScale || reb0 != 0 {
		t.Fatalf("unexpected 0%% discount: fee=%d reb=%d ok=%v", fee0, reb0, ok)
	}
	// 50% discount on odd taker fee (5 bps) over full 10,000 USD -> ceil(2.5) = $2.50, maker rebate suppressed since discount < 10000
	fee50, reb50, ok := CounterSkewFeeAndRebate(10_000*fp.UsdScale, 10_000*fp.UsdScale, 5, 5000, 2)
	if !ok || fee50 != 250_000_000 || reb50 != 0 {
		t.Fatalf("unexpected 50%% discount on odd taker fee: fee=%d reb=%d ok=%v", fee50, reb50, ok)
	}
	// Overshoot: 10,000 USD notional where only 4,000 USD reduces skew, 100% discount + 2 bps rebate
	// non-reducing 6,000 USD pays 6 bps = $3.60; reducing 4,000 USD pays $0 fee + floor(4,000 * 2 bps) = $0.80 rebate
	feeOver, rebOver, ok := CounterSkewFeeAndRebate(10_000*fp.UsdScale, 4_000*fp.UsdScale, 6, 10_000, 2)
	if !ok || feeOver != 360_000_000 || rebOver != 80_000_000 {
		t.Fatalf("unexpected overshoot counter-skew fee/rebate: fee=%d reb=%d ok=%v", feeOver, rebOver, ok)
	}

	// 3. ComputeLossRebateUSD
	loss300 := types_v2.I128FromUint64(300 * fp.UsdScale).Negate()
	win300 := types_v2.I128FromUint64(300 * fp.UsdScale)
	if got := ComputeLossRebateUSD(loss300, 1_000*fp.UsdScale, 2000, 120, 60, false); got != 0 {
		t.Fatalf("ineligible position should get 0 loss rebate, got %d", got)
	}
	if got := ComputeLossRebateUSD(win300, 1_000*fp.UsdScale, 2000, 120, 60, true); got != 0 {
		t.Fatalf("winning trade should get 0 loss rebate, got %d", got)
	}
	if got := ComputeLossRebateUSD(loss300, 1_000*fp.UsdScale, 2000, 30, 60, true); got != 0 {
		t.Fatalf("early close (<minHold) should get 0 loss rebate, got %d", got)
	}
	if got := ComputeLossRebateUSD(loss300, 1_000*fp.UsdScale, 2000, 60, 60, true); got != 60*fp.UsdScale {
		t.Fatalf("expected $60 (20%% of $300) loss rebate, got %d", got)
	}
	// Bad-debt loss ($1,500 > $1,000 spot collateral) must cap rebate basis at $1,000 -> $200
	loss1500 := types_v2.I128FromUint64(1_500 * fp.UsdScale).Negate()
	if got := ComputeLossRebateUSD(loss1500, 1_000*fp.UsdScale, 2000, 120, 60, true); got != 200*fp.UsdScale {
		t.Fatalf("expected loss rebate capped at spot collateral ($200), got %d", got)
	}
}

func TestSoftPartialLiqMath(t *testing.T) {
	// 1. SoftMaintMarginBps
	if mmr, ok := SoftMaintMarginBps(150, 0); !ok || mmr != 0 {
		t.Fatalf("expected disabled soft MMR=0, got %d ok=%v", mmr, ok)
	}
	if _, ok := SoftMaintMarginBps(150, 10_000); ok {
		t.Fatalf("expected reject for softLiqFactorBps <= 10000")
	}
	if mmr, ok := SoftMaintMarginBps(150, 20_000); !ok || mmr != 300 {
		t.Fatalf("expected soft MMR=300 bps for 2.0x of 150 bps, got %d ok=%v", mmr, ok)
	}

	// 2. ComputeSoftLiqSlice
	cUSD, cBase, esc := ComputeSoftLiqSlice(10_000*fp.UsdScale, 20_000_000, 2500, 1_000*fp.UsdScale)
	if esc || cUSD != 2_500*fp.UsdScale || cBase != 5_000_000 {
		t.Fatalf("unexpected 25%% slice: cUSD=%d cBase=%d esc=%v", cUSD, cBase, esc)
	}
	// Dust clamp: $1,200 with 25% trim leaves $900 < $1,000 minOrderSizeUSD -> escalateFull
	cUSD, cBase, esc = ComputeSoftLiqSlice(1_200*fp.UsdScale, 2_400_000, 2500, 1_000*fp.UsdScale)
	if !esc || cUSD != 1_200*fp.UsdScale || cBase != 2_400_000 {
		t.Fatalf("expected dust escalation to full close: cUSD=%d cBase=%d esc=%v", cUSD, cBase, esc)
	}
	if _, _, esc = ComputeSoftLiqSlice(10_000*fp.UsdScale, 20_000_000, 0, 100*fp.UsdScale); !esc {
		t.Fatalf("expected closeBps=0 to escalate full")
	}
	if _, _, esc = ComputeSoftLiqSlice(10_000*fp.UsdScale, 20_000_000, 10_000, 100*fp.UsdScale); !esc {
		t.Fatalf("expected closeBps>=10000 to escalate full")
	}

	// 3. EvaluatePosition 3-zone distinction: healthy vs soft vs hard liquidation
	cfg := sampleConfig()
	cfg.SoftLiqFactorBps = 20_000 // soft MMR = 300 bps ($300 on $10k) vs hard MMR = 150 bps ($150 on $10k)
	cfg.SoftLiqCloseBps = 2500
	cfg.SoftLiqBonusBps = 20
	st := types.MarketState{}
	pos := types.Position{
		MarketID:        "BTC-USD",
		Side:            types.SideLong,
		CollateralDenom: types.CollateralAUSDC,
		CollateralAmt:   497 * fp.TokenScale, // $497 after $3 fee
		SizeUSD:         10_000 * fp.UsdScale,
		SizeBase:        20_000_000, // 0.2 BTC @ $50,000
		EntryPrice:      50_000 * fp.PriceScale,
	}

	// Healthy @ $50,000: eq ~ $491 > $300
	evHealthy, ok := EvaluatePosition(pos, st, cfg, 50_000*fp.PriceScale, 0, 8500)
	if !ok || evHealthy.Liquidatable || evHealthy.SoftLiquidatable || evHealthy.SoftMaintMarginUSD != 300*fp.UsdScale {
		t.Fatalf("expected healthy position outside soft zone: %+v ok=%v", evHealthy, ok)
	}
	// Soft zone @ $49,000 (-$200 PnL): eq ~ $291 in ($150, $300]
	evSoft, ok := EvaluatePosition(pos, st, cfg, 49_000*fp.PriceScale, 0, 8500)
	if !ok || evSoft.Liquidatable || !evSoft.SoftLiquidatable {
		t.Fatalf("expected SoftLiquidatable=true and Liquidatable=false @ $49,000: %+v ok=%v", evSoft, ok)
	}
	// Hard zone @ $48,000 (-$400 PnL): eq ~ $91 <= $150
	evHard, ok := EvaluatePosition(pos, st, cfg, 48_000*fp.PriceScale, 0, 8500)
	if !ok || !evHard.Liquidatable || evHard.SoftLiquidatable {
		t.Fatalf("expected Liquidatable=true and SoftLiquidatable=false @ $48,000: %+v ok=%v", evHard, ok)
	}
}

func TestTwoTrancheMath(t *testing.T) {
	// 1. SplitTrancheAmount
	s, j := SplitTrancheAmount(1_000, 3000, false, true)
	if s != 0 || j != 1_000 {
		t.Fatalf("junior-only split expected (0,1000), got (%d,%d)", s, j)
	}
	s, j = SplitTrancheAmount(1_000, 3000, true, false)
	if s != 1_000 || j != 0 {
		t.Fatalf("senior-only split expected (1000,0), got (%d,%d)", s, j)
	}
	s, j = SplitTrancheAmount(1_000, 3000, false, false)
	if s != 0 || j != 1_000 {
		t.Fatalf("empty vault fallback split expected (0,1000), got (%d,%d)", s, j)
	}
	s, j = SplitTrancheAmount(1_000, 3000, true, true)
	if s != 300 || j != 700 {
		t.Fatalf("30/70 dual-tranche split expected (300,700), got (%d,%d)", s, j)
	}

	// 2. ComputeTrancheEquitiesUSD (80k Senior, 20k Junior, 20% Senior gain share)
	srPool := 80_000 * fp.UsdScale
	jrPool := 20_000 * fp.UsdScale

	// Zero uPnL
	srEq, jrEq := ComputeTrancheEquitiesUSD(srPool, jrPool, types_v2.I128Zero(), 2000, true, true)
	if srEq != srPool || jrEq != jrPool {
		t.Fatalf("zero uPnL expected unchanged pools, got (%d,%d)", srEq, jrEq)
	}
	// Small unrealized trader win (+$5k) absorbed 100% by Junior; Senior untouched
	srEq, jrEq = ComputeTrancheEquitiesUSD(srPool, jrPool, types_v2.I128FromUint64(5_000*fp.UsdScale), 2000, true, true)
	if srEq != 80_000*fp.UsdScale || jrEq != 15_000*fp.UsdScale {
		t.Fatalf("+$5k trader win expected (80k,15k), got (%d,%d)", srEq, jrEq)
	}
	// Large unrealized trader win (+$25k) wipes Junior to 0 and spills $5k into Senior
	srEq, jrEq = ComputeTrancheEquitiesUSD(srPool, jrPool, types_v2.I128FromUint64(25_000*fp.UsdScale), 2000, true, true)
	if srEq != 75_000*fp.UsdScale || jrEq != 0 {
		t.Fatalf("+$25k trader win expected (75k,0), got (%d,%d)", srEq, jrEq)
	}
	// Total wipeout (+$120k) clamps to (0, 0)
	srEq, jrEq = ComputeTrancheEquitiesUSD(srPool, jrPool, types_v2.I128FromUint64(120_000*fp.UsdScale), 2000, true, true)
	if srEq != 0 || jrEq != 0 {
		t.Fatalf("total wipeout expected (0,0), got (%d,%d)", srEq, jrEq)
	}
	// Unrealized trader loss (-$10k) splits TVL-weighted with seniorWeight=2000:
	// srW=80k*2000=160M, jrW=20k*10000=200M -> srGain=floor(10k * 160/360) = 4444.44444444 USD
	srEq, jrEq = ComputeTrancheEquitiesUSD(srPool, jrPool, types_v2.I128FromUint64(10_000*fp.UsdScale).Negate(), 2000, true, true)
	if srEq != srPool+444_444_444_444 || jrEq != jrPool+555_555_555_556 {
		t.Fatalf("-$10k trader loss expected (8444444444444,2555555555556), got (%d,%d)", srEq, jrEq)
	}
}

func TestAuditP0P1MathInvariants(t *testing.T) {
	// 1. SplitTrancheWeighted blocks $1 Senior deposit from capturing 30% of LP fees
	srAmt, jrAmt := SplitTrancheWeighted(100_000_000, 1_000_000, 100_000_000_000, 5000, 2000, true, true)
	// jrRatio = 99.999% >> 30% -> srW = 1*5000, jrW = 100k*10000 -> srAmt ~ 500 microunits ($0.0005), NOT 30%
	if srAmt > 1_000 || jrAmt < 99_999_000 || srAmt+jrAmt != 100_000_000 {
		t.Fatalf("expected tiny Senior share, got (%d,%d)", srAmt, jrAmt)
	}

	// Equal pools ($100k/$100k) with seniorWeight=5000 (0.5x) & jrRatio=50% (> 30% buffer):
	// sr gets 0.5 / 1.5 = 1/3, jr gets 2/3
	srAmt, jrAmt = SplitTrancheWeighted(300_000, 100_000_000, 100_000_000, 5000, 2000, true, true)
	if srAmt != 100_000 || jrAmt != 200_000 {
		t.Fatalf("expected (100000,200000) for equal TVL at 0.5x weight, got (%d,%d)", srAmt, jrAmt)
	}

	// Junior at/below 20% min ratio -> 100% of fees route to Junior for recapitalization
	srAmt, jrAmt = SplitTrancheWeighted(100_000, 80_000_000, 20_000_000, 5000, 2000, true, true)
	if srAmt != 0 || jrAmt != 100_000 {
		t.Fatalf("expected (0,100000) at minJuniorRatioBps, got (%d,%d)", srAmt, jrAmt)
	}

	// Junior halfway in ramp [20%, 30%] -> at 25%, effective senior weight = 2500 bps (0.25x)
	// srW = 75*2500 = 187500, jrW = 25*10000 = 250000 -> sr/tot = 1875/4375 = 3/7
	srAmt, jrAmt = SplitTrancheWeighted(70_000, 75_000_000, 25_000_000, 5000, 2000, true, true)
	if srAmt != 30_000 || jrAmt != 40_000 {
		t.Fatalf("expected (30000,40000) inside recapitalization ramp, got (%d,%d)", srAmt, jrAmt)
	}

	// 2. ComputeAccrualDeltas retains smooth precision on small skew ($1k on $50M skewScale)
	smallSkewCfg := types.MarketConfig{
		SkewScaleUSD:             50_000_000 * fp.UsdScale,
		MaxFundingRatePerYearBps: 10_000,
	}
	smallSkewState := types.MarketState{
		LongSizeUSD:  1_000 * fp.UsdScale,
		LongSizeBase: 2_000_000, // 0.02 BTC @ $50k
	}
	dFL, _, _, _, ok := ComputeAccrualDeltas(smallSkewState, smallSkewCfg, 100_000*fp.UsdScale, 3600)
	if !ok || !dFL.IsPos() {
		t.Fatalf("expected non-zero funding accrual on small $1k skew over 1h, got dFL=%s ok=%v", dFL.String(), ok)
	}

	// 3. ComputePnLShareCloseFee enforces half-taker winning floor past minHoldSec while losing close remains 0
	// Notional $10,000, taker=6 bps -> half-taker floor = $3 ($3e8). Win of +$10 -> 15%=$1.50 < $3 floor -> $3.
	winFee, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(10*fp.UsdScale), 600, 6, 1500, 300)
	if !ok || winFee != 3*fp.UsdScale {
		t.Fatalf("expected half-taker winning floor 3 USD, got %d (ok=%v)", winFee, ok)
	}
	// Tiny win +$1 < $3 floor -> clamped to +$1 profit so fee never turns positive trade negative
	tinyWinFee, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(1*fp.UsdScale), 600, 6, 1500, 300)
	if !ok || tinyWinFee != 1*fp.UsdScale {
		t.Fatalf("expected tiny winning floor clamped to profit 1 USD, got %d (ok=%v)", tinyWinFee, ok)
	}
	// Losing close past minHoldSec -> still 0 fee
	lossFee, ok := ComputePnLShareCloseFee(10_000*fp.UsdScale, types_v2.I128FromUint64(10*fp.UsdScale).Negate(), 600, 6, 1500, 300)
	if !ok || lossFee != 0 {
		t.Fatalf("expected 0 close fee on losing PNL_SHARE trade after minHoldSec, got %d (ok=%v)", lossFee, ok)
	}

	// 4. V3.1 Two-Tranche Wipeout Recapitalization & Burn-at-Zero
	srAmtWipe, jrAmtWipe := SplitTrancheWeighted(100_000, 80_000_000, 0, 5000, 2000, true, true)
	if srAmtWipe != 0 || jrAmtWipe != 100_000 {
		t.Fatalf("expected 100%% fee routing to wiped Junior when minJuniorRatioBps > 0, got (%d,%d)", srAmtWipe, jrAmtWipe)
	}
	zeroPayout, burnZeroOk := CalcBurnPayout(5_000*fp.TokenScale, 0, 10_000*fp.TokenScale)
	if !burnZeroOk || zeroPayout != 0 {
		t.Fatalf("expected zero payout burn at 0 pool equity to succeed, got payout=%d ok=%v", zeroPayout, burnZeroOk)
	}
	srDefEq, jrDefEq := ComputeTrancheEquitiesWithDeficitsUSD(
		75_000*fp.UsdScale,
		0,
		5_000*fp.UsdScale,
		20_000*fp.UsdScale,
		types_v2.I128FromUint64(12_000*fp.UsdScale).Negate(),
		2000,
		2000,
		true,
		true,
	)
	if srDefEq != 80_000*fp.UsdScale || jrDefEq != 7_000*fp.UsdScale {
		t.Fatalf("expected deficit-aware uPnL recovery (80k,7k), got (%d,%d)", srDefEq, jrDefEq)
	}
}
