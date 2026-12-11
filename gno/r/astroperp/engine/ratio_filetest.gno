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
	s1Pub = "a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5"
	s2Pub = "8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16"
	s3Pub = "cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed"

	obsBtcInit  = "5000000000000,1700000100,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,17c956144affbac309e982445afcc343407103703bffbcba4c995607eb85afeb10e4e9ce4054b5ea6af4db0013232c51a7944fee206127dd8496bebec9791b09;5000000000000,1700000101,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,a27aba08f35a7e312e9a28d72802adf8e4a80e1016e0b6cd0e7da2abc5c7ffeb6efe46aecd292b2fc89147884b50ab26ba722e1398699bc6f0fb54a9f293dc00;5000000000000,1700000102,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,5aadcb93d0440a4260b5dafd7b61e461304556322e63576e68a05f3253c3f379db45827efbcfa3675a4955ab15ce0af4a958cb7c5397123a9d7c9763e29c2b0e"
	obsGnotInit = "4000000,1700000100,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,300e27e8a41ac4403400651818b77e6731f06a0cd91dd8ab4a5e6e3da650a30fdf3672c1fac0871aac703b9b46617e0fa8922ecb7f259e6332e8a09693383408;4000000,1700000101,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,c6a5ac230b6cea252e844baf3e6e621ca0d51fde22d1d5c5388812c257704d0665dd9e9ca804d3579f0dbe030230b22b95fda6d1f6af2d54f62d5791245e4207;4000000,1700000102,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,7c88be40909579d16fe43b5fd3ff1daaa3a6c93235918972c5e06421b1052f75d5910586c38c0fb4e4590f521491bb95f0d431835b9e64e8e14989556de4c70d"
	obsBtc3900  = "4550000000000,1700003900,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,b3a533d29d278af8f2fc87c948508eb55bc7d680a1dd3b193eec9832e0605a05b1403420d923cc5c233583a753b6d11608c6b40bf6ff172aaaf0f795d4081507;4550000000000,1700003901,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,470475b83a06d8902114f2c40ae66cee15fadc03dc0c6020230a0db5bb1270bb88003e22b35f09767459e351206073313cd456f93292bfe7b46b1c7439f4f80b;4550000000000,1700003902,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,4875f75df15fb30d9ff8fc7ffcbcbb2e66a7760c6574741f064aec1d5ad35b051e0634fa443c9c443e9f2e0a6a3e21450658406b5f00fd8574d6cef83d11cd00"
	obsBtc4000  = "4150000000000,1700004000,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,67acae757abb96760ba60f2a13276a0f93e21ad6ede7a6ff260abe359cac926b38d2af787ab60ac69bd23b4c4a9560c155c396490cb7a1d894d4b4889e92db07;4150000000000,1700004001,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,a89690bc59b3d73d1e4690e00c353411e998f143cd957b6c331b4936d2dfc8f0c8688fa3e11a1ccaac27bc066e3bcddcb71cbf86e5ab5dfffe1df71a5ae90009;4150000000000,1700004002,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,1fb34d5a237c41c849dd8d7c49a61f80f4bdcd171a78cf3b92a67adf15c193b672d8eca645aabcbda460aced610b36a2351673b86820da97e1c35227761b340b"
	obsGnot4003 = "4000000,1700004002,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,732877b51a43213de7e2ddce533940af0505cc13ccacb964793d308ab0569955b375f3ccb3fd77f621b8f9d3247247a4635b6654cd75bd656a4357eb4ca9cd06;4000000,1700004003,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,c045414d339aba9f7620a00d59803079d006576f3deab171636cdbd64d56000e718908443d3bcaeb4c22bf04e261ec9e640a87c1c0cf35be5cf033bba57b1e03;4000000,1700004004,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,3a2fe1ee036dbbfc68015f5f81cf9367bbcdf1de0c901eecdde80527eed269c33752fc2486cd6c15de9fb34276aab82436e04bcf9966eb2b1034064b3ba66608"
	obsGnot4005 = "3700000,1700004004,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,da26e8e32379027e722ce74f51539fe1903c672d2d11c51d878ca350e5a63519184b4d08ec2dbbbcb556d157ed846ab8b4478cf244cf3badddbc7b2f4dc1b30b;3700000,1700004005,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,2b7ac78ee627e20161733d77208dda3cb7c70f5e2cccf78bcb7540c383839e246a11f7c3d886cac9df618428cd502add340265e0bbf00c88fcc6eca74e756e0e;3700000,1700004006,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,2ee3577706bfc4e36b948fd77f0361f87c611b8bdf1a4fe8a5b4d93a99f22cb4bb424715fc19fe650782fa65a2454dcf49a8d6ec461769d91d6af9754c074605"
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
		10*fp.UsdScale, 1, 6, 180,
	)

	// Registration guard assertions
	setCtx(trader1, 100, 1700000105, nil)
	assertPanics("non-admin RegisterRatioMarket", func() {
		engine.RegisterRatioMarket(cross(cur), "BTC-GNOT", "BTC/USD", "GNOT/USD", 3, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	setCtx(admin, 100, 1700000105, nil)
	assertPanics("duplicate market ID", func() {
		engine.RegisterRatioMarket(cross(cur), "BTC-USD", "BTC/USD", "GNOT/USD", 3, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("empty quote feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD1", "BTC/USD", "", 3, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("identical base/quote feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD2", "BTC/USD", "BTC/USD", 3, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("delimiter in feed", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD3", "BTC:USD", "GNOT/USD", 3, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("maxLegSkewSec == 0", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD4", "BTC/USD", "GNOT/USD", 0, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("maxLegSkewSec > MaxAllowedLegSkewSec", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD5", "BTC/USD", "GNOT/USD", 6, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})

	engine.RegisterRatioMarket(
		cross(cur), "BTC-GNOT", "BTC/USD", "GNOT/USD", 3,
		200_000, 200, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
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

	// pairObs1: BTC/USD=$41,500 @ 1700004001, GNOT/USD=$0.04 @ 1700004003 (skew=2s <= 3, ratio=1,037,500e8)
	pairObs1 := "BTC/USD|" + obsBtc4000 + "\nGNOT/USD|" + obsGnot4003

	// 1. Commit CoW pair orders + ugnot collateral + causality guard order
	setCtx(trader1, 101, 1700003999, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 105_000_000_000_000)

	setCtx(trader2, 101, 1700004000, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2 := engine.CreateOrder(cross(cur), "BTC-GNOT", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 102_000_000_000_000)

	// Native ugnot collateral on BTC-GNOT (tests GNOT/USD verification reuse when packedGnotObs == "")
	setCtx(trader3, 101, 1700004000, chain.Coins{{Denom: "ugnot", Amount: 1_001_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_001_200_000}})
	oUgnot := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 106_000_000_000_000)

	// Committed AT BTC/USD ts (4001) and BEFORE GNOT/USD ts (4003) -> MUST fail causality on base leg!
	setCtx(trader3, 101, 1700004001, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPreCommit := engine.CreateOrder(cross(cur), "BTC-GNOT", "SHORT", "MARKET", false, "ausdc", 100*fp.TokenScale, 100*fp.UsdScale, 0, 90_000_000_000_000)

	// Verify single-leg obs rejection and FeedKey isolation
	setCtx(keeper, 102, 1700004005, nil)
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
	// Skew between 4001 and 4005 is 4s > MaxLegSkewSec (3s).
	// Commit before obsBtc4000 (ts=1700004001) so both legs satisfy strict post-commit causality.
	setCtx(trader1, 103, 1700004000, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCloseTP := engine.CreateOrder(cross(cur), "BTC-GNOT", "LONG", "TP", true, "ausdc", 0, 10_000*fp.UsdScale, 105_000_000_000_000, 104_000_000_000_000)

	pairObs2 := "BTC/USD|" + obsBtc4000 + "\nGNOT/USD|" + obsGnot4005
	setCtx(keeper, 104, 1700004008, nil)
	assertPanicsContains("ratio leg skew exceeded", "max timestamp skew", func() {
		engine.ExecuteOrder(cross(cur), oCloseTP, pairObs2, "")
	})

	// Test SetRatioMaxLegSkew governance guards, then raise BTC-GNOT skew bound to 5s
	assertPanics("non-admin SetRatioMaxLegSkew", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 5)
	})
	setCtx(admin, 104, 1700004008, nil)
	assertPanics("SetRatioMaxLegSkew on single-leg market", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-USD", 5)
	})
	assertPanics("SetRatioMaxLegSkew == 0", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 0)
	})
	assertPanics("SetRatioMaxLegSkew > MaxAllowedLegSkewSec", func() {
		engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 6)
	})
	engine.SetRatioMaxLegSkew(cross(cur), "BTC-GNOT", 5)

	// DepositLP & ExportSolvencyStatelessJSON MUST price open BTC-GNOT ratio positions from pairObs2
	setCtx(lp, 104, 1700004008, nil)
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
	setCtx(keeper, 104, 1700004008, nil)
	if !engine.ExecuteOrder(cross(cur), oCloseTP, pairObs2, "") {
		panic("expected ratio TP close to execute after raising MaxLegSkewSec to 5")
	}
	balAfter := ausdc.BalanceOf(trader1)
	if balAfter <= balBefore+1_700*int64(fp.TokenScale) {
		panic("expected profitable BTC-GNOT LONG close payout > 1700 aUSDC, delta=" + strconv.FormatInt(balAfter-balBefore, 10))
	}

	// RemoveMargin on trader3's open ugnot-collateralized BTC-GNOT position using pairObs2 (reusing quote leg)
	setCtx(trader3, 104, 1700004008, nil)
	engine.RemoveMargin(cross(cur), "BTC-GNOT", "LONG", 200_000_000, pairObs2, "")

	// Cancel expired oPreCommit cleanly
	setCtx(keeper, 105, 1700004200, nil)
	engine.CancelOrder(cross(cur), oPreCommit)

	mktsJSON := engine.ExportMarketsJSON()
	if !strings.Contains(mktsJSON, `"quote_feed_id":"GNOT/USD"`) ||
		!strings.Contains(mktsJSON, `"max_leg_skew_sec":5`) ||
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
