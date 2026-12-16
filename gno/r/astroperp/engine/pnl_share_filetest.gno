// PKGPATH: gno.land/r/astroperp/pnlsharecaller
package pnlsharecaller

import (
	"chain"
	"strconv"
	"strings"
	"testing"
	"time"

	"gno.land/p/astroperp/fp"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astroperp/ausdc"
	"gno.land/r/astroperp/engine"
	"gno.land/r/astroperp/lp_vault"
	"gno.land/r/astroperp/oracle_adapter"
)

const (
	s1Pub = "952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd"
	s2Pub = "f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89"
	s3Pub = "dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d"

	obsBtcInit = "5000000000000,1700000100,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,815c2353a5ce18fd807c601bb17b364869069355ef502b79cb617061186f44983333f7917db0ea2221195670da7dc7e21596d63d64860604f8ae1d8989f86004;5000000000000,1700000101,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,e2f9d677af39d7fd55a066bdb7c1aa0c933a8280567b081a3fa93428b21bcb0f667bf14b5f9d549aed981363269e2ddf69dc4a04b11a50745281b8cf9023230a;5000000000000,1700000102,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,74f06287451adae817309163ef0fcca749b9ebcf57de5f11f60939ad7b15137c055a45c16968957081f349251f7dc837121919aaa2c15eaabf48c27da497de01"
	obsBtc110  = "5000000000000,1700000110,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,2826011a3ea3426b8e52c524c79dd8021a9623248bcc3edbabf8534a15b008e4c92b9faa77fe0dc953cc4e3fcd1880ec4f796451797a63549bfc269728125d00;5000000000000,1700000111,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,1d35e3ec4f25b387e32f0a9942a3e4d3eb0294ede282c0fdf9a6c42a1a99fdf4d1c154ef17e875b5cd087a71b3a6438c16355cb4a45a6089bd6383c17c61bb0b;5000000000000,1700000112,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6c4a7f82f876943945f1936f5fab4cd60adc1cd2329bbcaca401e9a5a670e51d981250f92158ab0475bfdc49b934fb8f8dbd058fc34521a6abd1346fb8fc590b"
	obsBtc120  = "4900000000000,1700000120,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,86a3241da616cd73506e48bdc38d6868d438708205969e59bdcc4ad350d037641c32c438acc8b6fbcce1fa95483b15c5fde30278c2407dd869c853fb9b3e1b0b;4900000000000,1700000121,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,b7405ca945df3b1cff038fe7962af4d9eab8e946b3cbd95cb9478a5abfa976143b830fe27e051fd9b7fe57f5c00e481aae2910abb9da5c4cadf5ea19b1d9010f;4900000000000,1700000122,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,296c0db34c16b9a27848af25a8271b6f2781a43107ce3c965231cc26d94a48785c781a61de9c5a2c01860bd353c73b9470004ef16b9334c3d8719a61c5235902"
	obsBtc200  = "5250000000000,1700000200,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,869e52d20ddd4aad07ea17185e11bf8a4001d951575fce10ed6d908bf9817b6f85f7b5031746de681d2345d120b91900492ceb04f25e4437569e3eca2fa82c01;5250000000000,1700000201,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,78db2c56c3e4c98d6f1c18440d0d4998663ec799aac9fecc6553da6242356d4b070605a1b7b1210b80a835457c658ecc95c3197dd9f7eff1083e230a0df8050b;5250000000000,1700000202,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6303ec2615695035fb19188723900824bb9b1a939fdc0ae390a28fac0225f32643730c901267eb663dcf6fdd97cc21c24ac32e418d16f559edf547558b1c3900"
	obsBtc3800 = "5250000000000,1700003800,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,8e12eaa82e941e04681f27a90bfee2475425815a2130b4c608bbc8df3c6e28ee715f8b3c58c7c28c7b1bf91889d58a2d65e9cef6c43c518f80247757d8782104;5250000000000,1700003801,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,9a3a9754d0c03ddeef00d1cc58624ebe645616ff5139bdf0ee4e5984d0ec5feb1651ced8c1994e5cc8340d3b8e2f12f50c7cce6614403245148137e55b91d90e;5250000000000,1700003802,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,f2e86e170334e5d1e4fc5aa8da24e45edf046fb8eba0b6ae40db4ee821fed8d3c8294d5bb03658abb042490488fecc675956f99aeca91db969ff6669ac5f7c0a"
)

func assertPanicsContains(label, substr string, fn func()) {
	r := revive(fn)
	if r == nil {
		panic(label + ": expected panic containing " + substr + ", got none")
	}
	if substr != "" {
		msg := ""
		if err, ok := r.(error); ok {
			msg = err.Error()
		} else if s, ok := r.(string); ok {
			msg = s
		}
		if !strings.Contains(msg, substr) {
			panic(label + ": expected panic containing " + substr + ", got " + msg)
		}
	}
}

func assertPanics(label string, fn func()) {
	assertPanicsContains(label, "", fn)
}

func assertInvariants(label string) {
	if err := lp_vault.CheckInvariants(); err != nil {
		panic(label + ": vault invariant failed: " + err.Error())
	}
}

func setCtx(caller address, height, unixTs int64, send chain.Coins) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = height
	ctx.Time = time.Unix(unixTs, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	ctx.OriginSend = send
	testing.SetContext(ctx)
}

func main(cur realm) {
	admin := engine.Admin()
	engineAddr := chain.PackageAddress("gno.land/r/astroperp/engine")
	vaultAddr := chain.PackageAddress("gno.land/r/astroperp/lp_vault")

	lp := chain.PackageAddress("gno.land/r/test/ps_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/ps_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/ps_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/ps_t3")
	trader4 := chain.PackageAddress("gno.land/r/test/ps_t4")
	trader5 := chain.PackageAddress("gno.land/r/test/ps_t5")
	keeper := chain.PackageAddress("gno.land/r/test/ps_keeper")

	// 0. Bootstrap oracle_v2 & AstroPerp
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 300, 1500, 3000, 300, 120, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 90, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.SetVaultAddress(cross(cur), vaultAddr)

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
	)

	ausdc.AdminMint(cross(cur), lp, 200_000*int64(fp.TokenScale))
	for _, tr := range []address{trader1, trader2, trader3, trader4, trader5} {
		ausdc.AdminMint(cross(cur), tr, 50_000*int64(fp.TokenScale))
	}
	for _, tr := range []address{trader1, trader2, trader3, trader4, trader5} {
		setCtx(tr, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	}
	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	lp_vault.SeedInsurance(cross(cur), 5_000*fp.TokenScale)

	// 1. Open PNL_SHARE ($0 upfront) alongside FLAT ($3 CoW discounted) in one balanced batch @ $50,000
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale, "PNL_SHARE")

	setCtx(trader2, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale, "PNL_SHARE")

	setCtx(trader3, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale, "PNL_SHARE")

	setCtx(trader4, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale, "FLAT")

	setCtx(trader5, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 48_000*fp.PriceScale, "PNL_SHARE")

	setCtx(keeper, 102, 1700000112, nil)
	csv1 := strconv.FormatUint(o1, 10) + "," + strconv.FormatUint(o2, 10) + "," + strconv.FormatUint(o3, 10) + "," + strconv.FormatUint(o4, 10)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csv1, obsBtc110, "")
	if execCnt != 4 || skipCnt != 0 {
		panic("expected 4 executed in initial PNL_SHARE/FLAT CoW batch")
	}
	if !engine.ExecuteOrder(cross(cur), o5, obsBtc110, "") {
		panic("expected trader5 PNL_SHARE short to settle")
	}

	p1, _ := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if p1.CollateralAmt != 1_000*fp.TokenScale || p1.FeeMode != "PNL_SHARE" || p1.PnLShareBps != 1500 || p1.OpenedAtTime != 1700000112 {
		panic("unexpected trader1 PNL_SHARE open position")
	}
	// Zero-upfront PNL_SHARE opens are excluded from CoW fee-discount supply, so trader4 pays full $6 fee (994 aUSDC remaining).
	p4, _ := engine.GetPosition(trader4, "BTC-USD", "SHORT")
	if p4.CollateralAmt != 994*fp.TokenScale || p4.FeeMode != "FLAT" {
		panic("unexpected trader4 FLAT open position")
	}

	// Mixing fee modes or invalid mode MUST panic
	setCtx(trader1, 102, 1700000113, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	assertPanics("FLAT increase on PNL_SHARE position", func() {
		engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 100*fp.TokenScale, 1_000*fp.UsdScale, 0, 51_000*fp.PriceScale)
	})
	assertPanics("FLAT reduce-only on PNL_SHARE position", func() {
		engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 49_000*fp.PriceScale, "FLAT")
	})
	assertPanics("invalid feeMode string", func() {
		engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 100*fp.TokenScale, 1_000*fp.UsdScale, 0, 49_000*fp.PriceScale, "BOGUS")
	})

	// 2. Early-close anti-spam guard (obsBtc120 @ $49,000, heldSec = 10 < 60):
	// Losing LONG close still pays round-trip fallback fee (2 * 6 bps > $11).
	setCtx(trader3, 103, 1700000115, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oEarlyClose := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 45_000*fp.PriceScale, "")

	setCtx(keeper, 104, 1700000122, nil)
	if !engine.ExecuteOrder(cross(cur), oEarlyClose, obsBtc120, "") {
		panic("expected trader3 early close to execute")
	}
	_, stEarly, _ := engine.GetMarket("BTC-USD")
	if stEarly.TotalPnLShareFeesUSD <= 11*fp.UsdScale {
		panic("expected early close round-trip fallback fee > $11, got " + strconv.FormatUint(stEarly.TotalPnLShareFeesUSD, 10))
	}
	earlyTradeJSON := engine.ExportRecentTradesJSON(1)
	if !strings.Contains(earlyTradeJSON, `"fee_mode":"PNL_SHARE"`) {
		panic("expected fee_mode PNL_SHARE in recent trades: " + earlyTradeJSON)
	}
	assertInvariants("after early close")

	// 3. Snapshot lock (raise to 40% while open) + held win pays locked 15% + held loss pays $0 (anti-CoW dodge):
	setCtx(admin, 104, 1700000180, nil)
	engine.SetPnLShareConfig(cross(cur), "BTC-USD", 4000, 60, 0)

	setCtx(trader1, 104, 1700000195, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCloseWin := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 50_500*fp.PriceScale, "")

	setCtx(trader2, 104, 1700000196, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCloseLoss := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 54_000*fp.PriceScale, "")

	_, stBeforeWin, _ := engine.GetMarket("BTC-USD")
	setCtx(keeper, 105, 1700000202, nil)
	csv2 := strconv.FormatUint(oCloseWin, 10) + "," + strconv.FormatUint(oCloseLoss, 10)
	execCnt, skipCnt = engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csv2, obsBtc200, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("expected CoW close pair to execute cleanly")
	}
	_, stAfterWin, _ := engine.GetMarket("BTC-USD")
	winFee := stAfterWin.TotalPnLShareFeesUSD - stBeforeWin.TotalPnLShareFeesUSD
	// Expected ~$43.50 locked 15% profit share on ~$290 profit (execPrice $51,450 = -200 bps spot skew; NOT ~40%=$116 and NOT halved 7.5%=$21.75)
	if winFee < 40*fp.UsdScale || winFee > 50*fp.UsdScale {
		panic("unexpected locked 15% PNL_SHARE win fee (got " + strconv.FormatUint(winFee, 10) + ")")
	}
	// Last trade executed in batch (OrderID oCloseLoss > oCloseWin) MUST have fee_usd: 0!
	lastTwoTrades := engine.ExportRecentTradesJSON(2)
	if !strings.Contains(lastTwoTrades, `"order_id":`+strconv.FormatUint(oCloseLoss, 10)+`,`) ||
		!strings.Contains(lastTwoTrades, `"fee_usd":0,`) {
		panic("expected losing held PNL_SHARE close to charge fee_usd: 0: " + lastTwoTrades)
	}
	assertInvariants("after held CoW closes")

	// 4. Aged-dust reset & upgrade (obsBtc3800 @ $52,500) + PnLShareMaxSkewBps skew cap
	setCtx(admin, 105, 1700003780, nil)
	engine.SetPnLShareConfig(cross(cur), "BTC-USD", 2500, 60, 0)

	setCtx(trader5, 105, 1700003795, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oUpgrade5 := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 500*fp.TokenScale, 5_000*fp.UsdScale, 0, 50_000*fp.PriceScale, "PNL_SHARE")

	setCtx(keeper, 106, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oUpgrade5, obsBtc3800, "") {
		panic("expected trader5 PNL_SHARE position increase to succeed")
	}
	p5, _ := engine.GetPosition(trader5, "BTC-USD", "SHORT")
	if p5.PnLShareBps != 2500 || p5.OpenedAtTime <= 1700000112 || p5.OpenedAtTime >= 1700003802 {
		panic("expected PNL_SHARE increase to upgrade PnLShareBps=2500 and compute weighted OpenedAtTime")
	}

	// Enforce skew cap 5% of $1M ($50,000 max skew): current OI skew is -$25k SHORT, so $60k SHORT pushes to -$85k -> auto-cancels!
	setCtx(admin, 106, 1700003790, nil)
	engine.SetPnLShareConfig(cross(cur), "BTC-USD", 1500, 60, 500)

	setCtx(trader1, 106, 1700003796, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oSkewBlocked := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 10_000*fp.TokenScale, 60_000*fp.UsdScale, 0, 48_000*fp.PriceScale, "PNL_SHARE")

	setCtx(keeper, 107, 1700003802, nil)
	if engine.ExecuteOrder(cross(cur), oSkewBlocked, obsBtc3800, "") {
		panic("expected PNL_SHARE order exceeding PnLShareMaxSkewBps to auto-cancel")
	}

	// 5. Governance validation & disabling (pnlShareBps = 0 disables PNL_SHARE opens)
	assertPanics("non-admin SetPnLShareConfig", func() {
		engine.SetPnLShareConfig(cross(cur), "BTC-USD", 1000, 60, 500)
	})
	setCtx(admin, 107, 1700003805, nil)
	assertPanics("pnlShareBps > 5000", func() {
		engine.SetPnLShareConfig(cross(cur), "BTC-USD", 5001, 60, 0)
	})
	assertPanics("minHoldSec < 0", func() {
		engine.SetPnLShareConfig(cross(cur), "BTC-USD", 1500, -1, 0)
	})
	assertPanics("minHoldSec > 86400", func() {
		engine.SetPnLShareConfig(cross(cur), "BTC-USD", 1500, 86401, 0)
	})
	assertPanics("maxSkewBps > 10000", func() {
		engine.SetPnLShareConfig(cross(cur), "BTC-USD", 1500, 60, 10_001)
	})

	// Queue a conditional PNL_SHARE LIMIT order while still enabled (before obsBtc3800 ts=1700003801 for causality), then disable PNL_SHARE before settlement.
	setCtx(trader1, 107, 1700003799, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oLimitDis := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "LIMIT", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 55_000*fp.PriceScale, 56_000*fp.PriceScale, "PNL_SHARE")

	setCtx(admin, 107, 1700003800, nil)
	engine.SetPnLShareConfig(cross(cur), "BTC-USD", 0, 60, 0)

	setCtx(keeper, 108, 1700003808, nil)
	assertPanicsContains("disabled PNL_SHARE open rejected", "pnl-share fee mode", func() {
		engine.ExecuteOrder(cross(cur), oLimitDis, obsBtc3800, "")
	})
	setCtx(trader1, 108, 1700003809, nil)
	engine.CancelOrder(cross(cur), oLimitDis)

	stateJSON := engine.ExportStateJSON()
	if !strings.Contains(stateJSON, `"total_pnl_share_fees_usd":`) {
		panic("missing total_pnl_share_fees_usd in ExportStateJSON: " + stateJSON)
	}
	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders")
	}
	assertInvariants("final")
	println("ALL PNL SHARE FEE MODE TESTS PASSED")
}

// Output:
// ALL PNL SHARE FEE MODE TESTS PASSED
