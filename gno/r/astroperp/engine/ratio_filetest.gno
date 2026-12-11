// PKGPATH: gno.land/r/astroperp/ratiocaller
package ratiocaller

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

	obsBtcInit  = "5000000000000,1700000100,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,815c2353a5ce18fd807c601bb17b364869069355ef502b79cb617061186f44983333f7917db0ea2221195670da7dc7e21596d63d64860604f8ae1d8989f86004;5000000000000,1700000101,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,e2f9d677af39d7fd55a066bdb7c1aa0c933a8280567b081a3fa93428b21bcb0f667bf14b5f9d549aed981363269e2ddf69dc4a04b11a50745281b8cf9023230a;5000000000000,1700000102,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,74f06287451adae817309163ef0fcca749b9ebcf57de5f11f60939ad7b15137c055a45c16968957081f349251f7dc837121919aaa2c15eaabf48c27da497de01"
	obsGnotInit = "4000000,1700000100,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,ab99325e0fd45857d28bad8ee0e6475610035ed9ce66464e8ffe524d1496dd04b41870a95bfbf2322da2d97aad2234263230abb7228c9204de1facbd40016d05;4000000,1700000101,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,fd4392111bfc6d10110f391c2dcd49f3551fde25b0a15fc2a43b9a3019ee0deb495c3988c230796eae4530aeafd3f26f012345306dc32ecb8b7750b0996f6902;4000000,1700000102,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,e7384715078a2940717b0826efb22841a02cb10584f5613a61272ceea434499e8bc5739ac77a3d55aed48c3d7c4fb8ae4bc8080409ed362c534227dc6c82ca04"
	obsBtc3900  = "4550000000000,1700003900,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,864085ffcf62f392749532d09c0d5f4031b77673c02eb6fc526cdf4f5a1297d92547cfe7ff5653fda15d3f543c0a23db7fe4e569433070aaf6530c3078217704;4550000000000,1700003901,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,f19845485ef923685fa02b6bf0e86ea95c6c01f65989c7726eb4490658cf29aaf7f9a21b9e48c90664677451dfcec4d5db87c85a10fe21443bd1715919f24a02;4550000000000,1700003902,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,0b457b2003a3fc5ae65116b1c62dd0e8551c2e8367e32ec07b6c6a59963b6e833fb87126a0f151bc1afe2b6c55d343a0e8c91f97ef44ee4794e7a7f04753f90a"
	obsBtc4000  = "4150000000000,1700004000,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,d14c19f55ae6e32a3c6d7e027798afdc6004ae733885e5a95029015974842bc987eba8b4374ae9300f0089c8a452724c50ccd6b4b7cfcc3defea7b656204640b;4150000000000,1700004001,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,2c0de2e3c67862ccd4b60969cbe5e4d61f9b1bf946c9acd6e7cf885c6c4cb226b509d578e9d2cd34d5c2eee955cdcd511a6ea2b180d064f1f50d55191678e304;4150000000000,1700004002,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,8654c77e1d9f689e9e9b830e7c3ac98356c458b31a1ba1340598d191456ce260bebbe095d0bdccf4b6d4fa2c74475b71d51f17971ce4604c4e4b6300ab2e050a"
	obsGnot4010 = "4000000,1700004010,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,a88216837a610ce23db8427701d25fa6f721a00fec9b9f0816fb8c270493d58ac55b744be3990befa39a811d559de7438275849957c2dd674333e93e1a64d80d;4000000,1700004011,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,98560e146a453afb12c6be46d7e9b2ee028ece39f1cd17b96f672d80fa6a5e69b195dc2df45a6aea114eb3c336d32599c99653e8cdecf24d9038859aa2037f0a;4000000,1700004012,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,dc726518c796c88b854580977d1515bb4a9c28265d4c3c8fedda51639f57271ff4844430766ad901697ac58738aecaa1acb927b4078c66f0fcb0c36afe04ea0d"
	obsGnot4020 = "3700000,1700004020,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,adacd6457ec959a0b667a1098c071e72512afc391ab1439ca2839a46ab0175e31b52d5aff84f795880be0f3a84b4cf83b59c79d1d58d6d9ace49e13ac671160e;3700000,1700004021,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,0c46393db98c6629e54cfb3cdda991c6f811967556438f5bb2bec3ff05644dcd1c00b41cb2255ac91156f7b50d388716bcd4dd48456a9352cff5249527228c0b;3700000,1700004022,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,3f38ead0f15b2ff250dfddfb1927288f6dc255ad41f5f5c3e97c0bd4a5f039712c6587c17d886032267ff1197f32695c09543dbbf12c61c9725551834c275804"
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

	lp := chain.PackageAddress("gno.land/r/test/ratio_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/ratio_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/ratio_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/ratio_t3")
	keeper := chain.PackageAddress("gno.land/r/test/ratio_keeper")

	// 0. Bootstrap oracle_v2 & AstroPerp
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 300, 1500, 3000, 300, 120, 15, 30, 32)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 300, 1000, 3000, 300, 120, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", obsGnotInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 90, 0, false, 0, 0, 0)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 90, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.SetVaultAddress(cross(cur), vaultAddr)

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 30, 180,
	)

	// Registration guard assertions
	setCtx(trader1, 100, 1700000105, nil)
	assertPanics("non-admin RegisterRatioMarket", func() {
		engine.RegisterRatioMarket(cross(cur), "BTC-GNOT", "BTC/USD", "GNOT/USD", 10, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	setCtx(admin, 100, 1700000105, nil)
	assertPanics("duplicate market ID", func() {
		engine.RegisterRatioMarket(cross(cur), "BTC-USD", "BTC/USD", "GNOT/USD", 10, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	assertPanics("empty quote feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD1", "BTC/USD", "", 10, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	assertPanics("identical base/quote feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD2", "BTC/USD", "BTC/USD", 10, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	assertPanics("delimiter in feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD3", "BTC:USD", "GNOT/USD", 10, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	assertPanics("maxLegSkewSec == 0", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD4", "BTC/USD", "GNOT/USD", 0, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})
	assertPanics("maxLegSkewSec > MaxAllowedLegSkewSec", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD5", "BTC/USD", "GNOT/USD", 121, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 30, 180)
	})

	engine.RegisterRatioMarket(
		cross(cur), "BTC-GNOT", "BTC/USD", "GNOT/USD", 10,
		200_000, 200, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 30, 180,
	)

	// Mint LP & traders
	ausdc.AdminMint(cross(cur), lp, 200_000*int64(fp.TokenScale))
	for _, tr := range []address{trader1, trader2, trader3} {
		ausdc.AdminMint(cross(cur), tr, 50_000*int64(fp.TokenScale))
	}
	for _, tr := range []address{trader1, trader2, trader3} {
		setCtx(tr, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	}
	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	lp_vault.SeedInsurance(cross(cur), 5_000*fp.TokenScale)

	// Step oracle BTC/USD cleanly through obsBtc3900 ($45,500) so obsBtc4000 ($41,500) fits 15% deviation cap.
	setCtx(oracle_v2.Admin(), 100, 1700003902, nil)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtc3900)

	// pairObs1: BTC/USD=$41,500 @ 1700004001, GNOT/USD=$0.04 @ 1700004011 (skew=10s <= 10, ratio=1,037,500e8)
	pairObs1 := "BTC/USD|" + obsBtc4000 + "\nGNOT/USD|" + obsGnot4010

	// 1. Commit CoW pair orders + ugnot collateral + causality guard order
	setCtx(trader1, 101, 1700003995, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 105_000_000_000_000)

	setCtx(trader2, 101, 1700003996, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	o2 := engine.CreateOrder(cross(cur), "BTC-GNOT", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 102_000_000_000_000)

	// Native ugnot collateral on BTC-GNOT (tests GNOT/USD verification reuse when packedGnotObs == "")
	setCtx(trader3, 101, 1700003996, chain.Coins{{Denom: "ugnot", Amount: 1_000_100_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_000_100_000}})
	oUgnot := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 106_000_000_000_000)

	// Committed AFTER BTC/USD ts (4001) but BEFORE GNOT/USD ts (4011) -> MUST fail causality on base leg!
	setCtx(trader3, 101, 1700004005, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	oPreCommit := engine.CreateOrder(cross(cur), "BTC-GNOT", "SHORT", "MARKET", false, "ausdc", 100*fp.TokenScale, 100*fp.UsdScale, 0, 90_000_000_000_000)

	// Verify single-leg obs rejection and FeedKey isolation
	setCtx(keeper, 102, 1700004012, nil)
	assertPanicsContains("single-leg obs on ratio market", "missing packed price", func() {
		engine.ExecuteOrder(cross(cur), o1, obsBtc4000, "")
	})
	execSingleKey, _ := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(o1, 10), obsBtc4000, "")
	if execSingleKey != 0 {
		panic("expected BTC/USD FeedKey not to settle BTC-GNOT ratio order")
	}
	assertPanics("post-base-leg causality rejection", func() {
		engine.ExecuteOrder(cross(cur), oPreCommit, pairObs1, "")
	})

	// Cancel oPreCommit later once expired (at 1700004190), first execute CoW batch on BTC/USD:GNOT/USD!
	csvCow := strconv.FormatUint(o1, 10) + "," + strconv.FormatUint(o2, 10)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD:GNOT/USD", csvCow, pairObs1, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("expected BTC-GNOT CoW batch 2 executed, 0 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	p1, ok := engine.GetPosition(trader1, "BTC-GNOT", "LONG")
	if !ok || p1.CollateralAmt != 997*fp.TokenScale {
		panic("expected trader1 LONG collateral 997 aUSDC after 50% CoW discount")
	}
	p2, ok := engine.GetPosition(trader2, "BTC-GNOT", "SHORT")
	if !ok || p2.CollateralAmt != 997*fp.TokenScale {
		panic("expected trader2 SHORT collateral 997 aUSDC after 50% CoW discount")
	}
	_, stRatio, _ := engine.GetMarket("BTC-GNOT")
	if stRatio.TotalCowMatchedUSD != 10_000*fp.UsdScale {
		panic("expected BTC-GNOT TotalCowMatchedUSD == 10,000 USD")
	}
	tradesJSON := engine.ExportRecentTradesJSON(2)
	if !strings.Contains(tradesJSON, `"exec_price":103750000000000`) {
		panic("expected exact synthetic ratio exec_price 103750000000000 in trades JSON: " + tradesJSON)
	}

	// Execute trader3 ugnot collateral order with EMPTY packedGnotObs (reusing GNOT/USD quote leg!)
	if !engine.ExecuteOrder(cross(cur), oUgnot, pairObs1, "") {
		panic("expected ugnot-collateralized BTC-GNOT order to succeed reusing quote leg")
	}
	assertInvariants("after pairObs1 settlements")

	// 2. Quote leg drops $0.04 -> $0.037 (BTC flat at $41,500) -> pair ratio rises ~+8.11%!
	// Skew between 4001 and 4021 is 20s > MaxLegSkewSec (10s).
	// Commit before obsBtc4000 (ts=1700004001) so both legs satisfy strict post-commit causality.
	setCtx(trader1, 103, 1700004000, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 100_000}})
	oCloseTP := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "TP", true, "ausdc", 0, 10_000*fp.UsdScale, 105_000_000_000_000, 104_000_000_000_000)

	pairObs2 := "BTC/USD|" + obsBtc4000 + "\nGNOT/USD|" + obsGnot4020
	setCtx(keeper, 104, 1700004022, nil)
	assertPanicsContains("ratio leg skew exceeded", "max timestamp skew", func() {
		engine.ExecuteOrder(cross(cur), oCloseTP, pairObs2, "")
	})

	// Test SetRatioMaxLegSkew governance guards, then raise BTC-GNOT skew bound to 20s
	assertPanics("non-admin SetRatioMaxLegSkew", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 20)
	})
	setCtx(admin, 104, 1700004022, nil)
	assertPanics("SetRatioMaxLegSkew on single-leg market", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-USD", 20)
	})
	assertPanics("SetRatioMaxLegSkew == 0", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 0)
	})
	assertPanics("SetRatioMaxLegSkew > MaxAllowedLegSkewSec", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 121)
	})
	engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 20)

	// DepositLP & ExportSolvencyStatelessJSON MUST price open BTC-GNOT ratio positions from pairObs2
	setCtx(lp, 104, 1700004022, nil)
	assertPanicsContains("DepositLP missing quote leg", "missing packed price", func() {
		engine.DepositLP(cross(cur), 1_000*fp.TokenScale, "BTC/USD|"+obsBtc4000)
	})
	shares2 := engine.DepositLP(cross(cur), 1_000*fp.TokenScale, pairObs2)
	if shares2 == 0 {
		panic("expected non-zero ALP shares on DepositLP with pairObs2")
	}
	solvJSON := engine.ExportSolvencyStatelessJSON(pairObs2)
	if !strings.Contains(solvJSON, `"backing_ratio_bps"`) {
		panic("unexpected ExportSolvencyStatelessJSON output: " + solvJSON)
	}

	// Execute trader1 TP close at pairObs2 -> profit realized purely from GNOT quote depreciation!
	balBefore := ausdc.BalanceOf(trader1)
	setCtx(keeper, 104, 1700004022, nil)
	if !engine.ExecuteOrder(cross(cur), oCloseTP, pairObs2, "") {
		panic("expected ratio TP close to execute after raising MaxLegSkewSec to 20")
	}
	balAfter := ausdc.BalanceOf(trader1)
	if balAfter <= balBefore+1_700*int64(fp.TokenScale) {
		panic("expected profitable BTC-GNOT LONG close payout > 1700 aUSDC, delta=" + strconv.FormatInt(balAfter-balBefore, 10))
	}

	// RemoveMargin on trader3's open ugnot-collateralized BTC-GNOT position using pairObs2 (reusing quote leg)
	setCtx(trader3, 104, 1700004022, nil)
	engine.RemoveMargin(cross(cur), "BTC-GNOT", "LONG", 200_000_000, pairObs2, "")

	// Cancel expired oPreCommit cleanly
	setCtx(keeper, 105, 1700004200, nil)
	engine.CancelOrder(cross(cur), oPreCommit)

	mktsJSON := engine.ExportMarketsJSON()
	if !strings.Contains(mktsJSON, `"quote_feed_id":"GNOT/USD"`) ||
		!strings.Contains(mktsJSON, `"max_leg_skew_sec":20`) ||
		!strings.Contains(mktsJSON, `"is_ratio":true`) ||
		!strings.Contains(mktsJSON, `"feed_key":"BTC/USD:GNOT/USD"`) {
		panic("missing ratio metadata in ExportMarketsJSON: " + mktsJSON)
	}

	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders at end of ratio test")
	}
	assertInvariants("final")
	println("ALL RATIO PERP TESTS PASSED")
}

// Output:
// ALL RATIO PERP TESTS PASSED
