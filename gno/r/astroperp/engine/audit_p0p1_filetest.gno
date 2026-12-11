// PKGPATH: gno.land/r/astroperp/auditp0p1caller
package auditp0p1caller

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
	obsBtc110   = "5000000000000,1700000110,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,8af47c4a97a9b2b9971d032053e865593d740570e9e2a3a6f079c799f5964994f6d78ee7a5b3819937b0f15d35902a3ce5c9427a160b6ad595f8c2a3d10cd40e;5000000000000,1700000111,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,105a52a8423c7f5c26e443f8f88eae1d8342ea6ed7cf7e8b3670af3f0ef877f1904125335c166446b47c1f02358fb62c8edf00989f142e2e5af530f29cf62107;5000000000000,1700000112,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,7432d4196a33fd37c1961feaf015179965608a56b6954b0a91e3fa2c362200be70bf99ed700d879c95fbaa20afbcd4d12216390bc08fc1c19db27dcffa78920d"
	obsBtc500   = "5100000000000,1700000500,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,b0cc3bda0c027cde317086bbe25e3acbc3c138ef0ead7589e2e66aabeec4d125ca315f4691596802edb86288967626e5bff8c969280aaca3c0aa5ca39ce82209;5100000000000,1700000501,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,c944fe7171a3ae1b3c6dfddc4353658207440074d5639f757595282b22a5aa0c26bf67173df9b96324ee5ab9a2b80751aac31f8d256a2b4e18897c3088348603;5100000000000,1700000502,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,34a6be8335ebda0d85fd29883e54a8b61b67b92ba1493072b1e1705a6bbf701b2c524b1cc588c0edeb45c4bcd9dd12388fab30c334e3beb2c2cc6adb4a86110f"
	obsBtc900   = "4500000000000,1700000900,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,02efa120a41dd78e4ca03c57c49f87bb522259372bed4af9e9eaea7a0982d391805ef386591193942aa93aff7c6d46e2e65e7a7de058a3e4cae125df2d660900;4500000000000,1700000901,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,95b2137c498f0c690409b421d03258b36d4ec4d73f0a42c365f612b144f925e0361239c981d913c84cd8a22e14028ec4127f630697b3602692c9fd5ce01ea108;4500000000000,1700000902,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,6a4e7023732f6618ab117d3e62d94c48ea916be5295cf9a6c2b8eb308eca6ef9cb239556d22aa241354ced07e8295cced472c96545ec00667bb7e23c79321e0b"
	obsBtc1300  = "4420000000000,1700001300,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,195cb9cd90251a4cdb923de6d90b9199b0b0ff5deb31e09c94999553d159cb658134bcddcee3cb175f378f561ed90d12533e6502b985f00730fa45739ca6e005;4420000000000,1700001301,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,4fcbcad4a7f270ff7855365350ea56548b52049a84470aec5313777437d07e40cfaf05d92d6599d8356060a43b9ac6e8989e444c72ad330ad9de320f092aca03;4420000000000,1700001302,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,07dabd81e76fbe0beaabd7329b4d86efb225671a7804a318f6606a66ef65ff1e011fb99a707a24353a406e78d408addf2fdf34344257709b0ab5fd56d2bbc503"
	obsBtc1700  = "6500000000000,1700001700,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,775b69843c26bde3fc3e8af4414561b98995f98aec65ca7ec3e6f47343e89bdbd0e9916589af4f4e44ff46641a7b289235e441ab736f9bcf22094efab025a706;6500000000000,1700001701,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,3625db3f58155792c93545464f6d2a0df661f55c3de7ea68a41104121f5e9e50e6155bf948cb1d0453010710842d2e4906ade5f8a052f960c583e70d2c40410a;6500000000000,1700001702,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,61de0a8ba2eac1eca8c1383b8e0296e44e55deaa5621db2f67f5bc699a6f505a0f9c6560dc68a3b2ccc300b1ffb5345b9023fb323cf2b40c50d58f849cc63d01"
	obsBtc1800  = "9500000000000,1700001800,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,714b2f1938852dc792a83635c001af5f965fe562bad7716221107fd0112a1fb07384abd920eedcce8976f486c488bdd0bc98ffc2ba83d0fd60970d455a87820e;9500000000000,1700001801,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,1077e2a82a12c6a7baebfb745330dd55e0ca981f0c1aeddf00c321d5f2c55733a00a35ea483fa1b5617d253aed06ca28f9b6db8a58ed230bced231c9d2bd7107;9500000000000,1700001802,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,50e64c11ee9bcdfa3340e9effc90da3fc8b103340e57d8eb303ef1d6309579c6f0f0fd10e08d9ff595fc4efacfd16aedea7ed9965100935248c55ebd1fbee90f"
	obsBtc1900  = "14000000000000,1700001900,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,50d5abd83ac4b20fd4c6474b082ee210f396fbcb32762b3eddd0bc883d1d09ed534d534a2157398fdc3512b65003fb99b44d3dcf5e952992ce53743a43b0ed0b;14000000000000,1700001901,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,c3ff7b3014a1fe8ae994cba3f95db9695c1fd3af423100744025b2ca08e0d8884cfd04ac0448a268dea7476a3f4aeff4e724021215b84a12a132779e1e44db00;14000000000000,1700001902,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,f47bb1deba54451b88eaae795ef78e232450e60b16a6db4c6830a0dd9747c0ac28485b88853636abb6a1ffbce254cc3afada1f31201e8618d737c279d6acab0b"
)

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

func assertInvariants(label string) {
	if err := lp_vault.CheckInvariants(); err != nil {
		panic(label + ": vault invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	admin := engine.Admin()
	engineAddr := chain.PackageAddress("gno.land/r/astroperp/engine")
	vaultAddr := chain.PackageAddress("gno.land/r/astroperp/lp_vault")

	lpJr := chain.PackageAddress("gno.land/r/test/p0p1_lpjr")
	lpSr := chain.PackageAddress("gno.land/r/test/p0p1_lpsr")
	t1 := chain.PackageAddress("gno.land/r/test/p0p1_t1")
	t2 := chain.PackageAddress("gno.land/r/test/p0p1_t2")
	t3 := chain.PackageAddress("gno.land/r/test/p0p1_t3")
	t4 := chain.PackageAddress("gno.land/r/test/p0p1_t4")
	t5 := chain.PackageAddress("gno.land/r/test/p0p1_t5")
	t6 := chain.PackageAddress("gno.land/r/test/p0p1_t6")
	keeper := chain.PackageAddress("gno.land/r/test/p0p1_keeper")

	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 600, 5000, 5000, 300, 600, 15, 30, 32)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 600, 5000, 5000, 300, 600, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", obsGnotInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 600, 0, false, 0, 0, 0)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 600, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.SetVaultAddress(cross(cur), vaultAddr)

	// 5. Ratio & tickOffset config guards
	assertPanicsContains("maxLegSkew > maxTickOffset", "invalid market config", func() {
		engine.RegisterRatioMarket(cross(cur), "BAD-LEG", "BTC/USD", "GNOT/USD", 4, 100_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 100_000*fp.UsdScale, 100_000*fp.UsdScale, 10*fp.UsdScale, 1, 3, 45)
	})
	assertPanicsContains("maxTickOffset > MaxMarketTickOffsetSec", "invalid market config", func() {
		engine.RegisterMarket(cross(cur), "BAD-OFF", "BTC/USD", 250_000, 150, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 200_000*fp.UsdScale, 200_000*fp.UsdScale, 10*fp.UsdScale, 1, 11, 45)
	})

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 45,
	)
	engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 15_000, 2_500, 30)
	engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 300, 1_000)

	// Mint & approve test funds
	ausdc.AdminMint(cross(cur), lpJr, 200_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), lpSr, 10_000*int64(fp.TokenScale))
	for _, tr := range []address{t1, t2, t3, t4, t5, t6} {
		ausdc.AdminMint(cross(cur), tr, 50_000*int64(fp.TokenScale))
	}
	for _, tr := range []address{t1, t2, t3, t4, t5, t6} {
		setCtx(tr, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	}
	setCtx(lpJr, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	engine.DepositLPTranche(cross(cur), "JUNIOR", 100_000*fp.TokenScale, "")

	setCtx(lpSr, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 10_000*int64(fp.TokenScale))
	engine.DepositLPTranche(cross(cur), "SENIOR", 1*fp.TokenScale, "")

	// 4. Tiny $1 Senior cannot siphon 30% of LP fees alongside $100k Junior
	srBefore := lp_vault.SeniorPoolAusdc()
	setCtx(t1, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o1, obsBtc110, "") {
		panic("expected t1 open to execute")
	}
	srFeeGain := lp_vault.SeniorPoolAusdc() - srBefore
	if srFeeGain > 1_000 { // LP fee = $3.30 (3.3M); weighted share for $1 vs $100k is < $0.001, NOT 30% ($0.99)
		panic("tiny Senior siphoned excessive fee yield: " + strconv.FormatUint(srFeeGain, 10))
	}

	// 2 & 1a. Solo close on empty opposing book pays FULL close fee (no waiver, 0 maker rebate) & routes to Treasury/Ins/Rebate
	protBeforeClose := lp_vault.ProtocolFeesAusdc()
	insBeforeClose := lp_vault.InsuranceAusdc()
	rebBeforeClose := lp_vault.LossRebateAusdc()
	_, stPreClose, _ := engine.GetMarket("BTC-USD")

	setCtx(t1, 103, 1700000498, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 104, 1700000502, nil)
	if !engine.ExecuteOrder(cross(cur), o1Close, obsBtc500, "") {
		panic("expected solo t1 close to execute")
	}
	_, stPostClose, _ := engine.GetMarket("BTC-USD")
	if stPostClose.TotalMakerRebatesUSD != stPreClose.TotalMakerRebatesUSD ||
		stPostClose.TotalSkewFeeWaivedUSD != stPreClose.TotalSkewFeeWaivedUSD {
		panic("solo close must NOT grant skew waiver or maker rebate")
	}
	if lp_vault.ProtocolFeesAusdc() <= protBeforeClose ||
		lp_vault.InsuranceAusdc() <= insBeforeClose ||
		lp_vault.LossRebateAusdc() <= rebBeforeClose {
		panic("FLAT close + borrow fee must route through fee splitter")
	}
	assertInvariants("after solo FLAT close")

	// 1b. PNL_SHARE winning close routes 25% / 15% / 5% of profit-share + borrow fee to Treasury / Ins / Rebate
	setCtx(t2, 105, 1700000499, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Open := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale, "PNL_SHARE")
	setCtx(keeper, 106, 1700000502, nil)
	if !engine.ExecuteOrder(cross(cur), o2Open, obsBtc500, "") {
		panic("expected t2 PNL_SHARE short open")
	}

	protBeforePS := lp_vault.ProtocolFeesAusdc()
	setCtx(t2, 107, 1700000898, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Close := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 48_000*fp.PriceScale, "PNL_SHARE")
	setCtx(keeper, 108, 1700000902, nil)
	if !engine.ExecuteOrder(cross(cur), o2Close, obsBtc900, "") {
		panic("expected t2 PNL_SHARE short winning close")
	}
	if lp_vault.ProtocolFeesAusdc() <= protBeforePS+30*fp.TokenScale { // 25% of ~$176 win fee ~ $44
		panic("expected PNL_SHARE win fee routed to ProtocolFeesAusdc, delta=" + strconv.FormatUint(lp_vault.ProtocolFeesAusdc()-protBeforePS, 10))
	}
	assertInvariants("after PNL_SHARE win close")

	// 3. 2-wallet counter-skew FLAT loss rebate is capped at netFeesPaid (openFeesPaid + closeFeePaid - openMakerRebates)
	setCtx(lpJr, 108, 1700000902, nil)
	lp_vault.SeedLossRebate(cross(cur), 1_000*fp.TokenScale)

	setCtx(t3, 109, 1700000898, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3Short := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 43_000*fp.PriceScale)
	setCtx(keeper, 110, 1700000902, nil)
	if !engine.ExecuteOrder(cross(cur), o3Short, obsBtc900, "") {
		panic("expected t3 short open")
	}

	setCtx(t4, 111, 1700000898, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4Long := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 112, 1700000902, nil)
	if !engine.ExecuteOrder(cross(cur), o4Long, obsBtc900, "") {
		panic("expected t4 counter-skew long open")
	}
	p4Init, _ := engine.GetPosition(t4, "BTC-USD", "LONG")
	if p4Init.OpenFeesPaidUSD != 0 || p4Init.MakerRebatesUSD != 2*fp.UsdScale {
		panic("expected t4 OpenFeesPaid=0 and MakerRebates=2 USD")
	}

	// Also queue t5 (for soft partial liq) and t6 (for skewness/borrow check) at obsBtc900
	setCtx(t5, 112, 1700000899, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5Long := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 420*fp.TokenScale, 10_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 113, 1700000902, nil)
	if !engine.ExecuteOrder(cross(cur), o5Long, obsBtc900, "") {
		panic("expected t5 25x long open")
	}
	p5Init, _ := engine.GetPosition(t5, "BTC-USD", "LONG")

	// Advance to obsBtc1300 ($44,200, +400s):
	// First close t3 & t4; t4 lost ~$178 (uncapped 20% = $35.60), capped to netFeesPaid = 0 + closeFee (~$5.89) - $2.00 = ~$3.89!
	_, stPreT4, _ := engine.GetMarket("BTC-USD")
	setCtx(t3, 114, 1700001298, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3Close := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(t4, 114, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 42_000*fp.PriceScale)

	setCtx(keeper, 115, 1700001302, nil)
	if !engine.ExecuteOrder(cross(cur), o4Close, obsBtc1300, "") {
		panic("expected t4 losing counter-skew close")
	}
	if !engine.ExecuteOrder(cross(cur), o3Close, obsBtc1300, "") {
		panic("expected t3 close")
	}
	_, stPostT4, _ := engine.GetMarket("BTC-USD")
	rebPaid := stPostT4.TotalLossRebatesUSD - stPreT4.TotalLossRebatesUSD
	if rebPaid == 0 || rebPaid > 4*fp.UsdScale {
		panic("expected t4 loss rebate strictly capped at netFeesPaid (~$3.89), got " + strconv.FormatUint(rebPaid, 10))
	}

	// 7. Soft partial liquidation: proportional accrual, preserves EntryFundingCum/EntryBorrowCum, routes fee to protocol
	protBeforeLiq := lp_vault.ProtocolFeesAusdc()
	setCtx(keeper, 116, 1700001302, nil)
	engine.Liquidate(cross(cur), t5, "BTC-USD", "LONG", obsBtc1300, "")
	p5After, ok := engine.GetPosition(t5, "BTC-USD", "LONG")
	if !ok || p5After.SizeUSD != 7_500*fp.UsdScale {
		panic("expected 25% soft partial liq leaving $7,500 size")
	}
	if p5After.EntryFundingCum.String() != p5Init.EntryFundingCum.String() ||
		p5After.EntryBorrowCum.Lo != p5Init.EntryBorrowCum.Lo ||
		p5After.EntryBorrowCum.Hi != p5Init.EntryBorrowCum.Hi {
		panic("soft partial liq MUST preserve EntryFundingCum and EntryBorrowCum on remaining position")
	}
	if lp_vault.ProtocolFeesAusdc() <= protBeforeLiq {
		panic("expected soft partial liquidation to route close/borrow fee to ProtocolFeesAusdc")
	}
	assertInvariants("after soft partial liq")

	// Close remaining t5 slice so Check 6 has crisp numbers
	setCtx(t5, 117, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 7_500*fp.UsdScale, 0, 42_000*fp.PriceScale)
	setCtx(keeper, 118, 1700001302, nil)
	if !engine.ExecuteOrder(cross(cur), o5Close, obsBtc1300, "") {
		panic("expected t5 remainder close")
	}

	// 6. Balanced Gross OI > 80% up to 160%, Net OI capped at 80%
	// LP pool is ~$100,100 -> 80% net limit ~ $80,080, 160% gross limit ~ $160,160.
	setCtx(t1, 119, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGrossL := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 10_000*fp.TokenScale, 70_000*fp.UsdScale, 0, 47_000*fp.PriceScale)

	setCtx(t2, 119, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGrossS := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 10_000*fp.TokenScale, 70_000*fp.UsdScale, 0, 41_000*fp.PriceScale)

	setCtx(t3, 119, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oNetBreach := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 20_000*fp.TokenScale, 85_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 120, 1700001302, nil)
	if !engine.ExecuteOrder(cross(cur), oGrossL, obsBtc1300, "") {
		panic("expected $70k LONG open")
	}
	if !engine.ExecuteOrder(cross(cur), oGrossS, obsBtc1300, "") {
		panic("expected balanced $70k SHORT open pushing gross OI to $140k (>80% LP)")
	}
	// Additional $85k LONG pushes net skew to $85k > 80% (~$80.1k) and gross to $225k > 160% -> MUST auto-cancel!
	if engine.ExecuteOrder(cross(cur), oNetBreach, obsBtc1300, "") {
		panic("expected $85k LONG net skew above 80% utilization cap to auto-cancel")
	}

	// Close $70k L + $70k S cleanly before insolvency test
	setCtx(t1, 121, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGrossLClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 70_000*fp.UsdScale, 0, 42_000*fp.PriceScale)
	setCtx(t2, 121, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGrossSClose := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 70_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 122, 1700001302, nil)
	if !engine.ExecuteOrder(cross(cur), oGrossLClose, obsBtc1300, "") || !engine.ExecuteOrder(cross(cur), oGrossSClose, obsBtc1300, "") {
		panic("expected gross pair closes to succeed")
	}
	assertInvariants("after balanced gross OI pair")

	// 8. Insolvency / Unpaid Profit Claim Queue -> closeOnly -> WithdrawLP blocked -> SeedClaimReserve + ClaimUnpaidProfit
	// Withdraw 95,000 ALP leaving ~$5,000 LP pool (zero totalReserved, t=1302 > 900s cooldown).
	setCtx(lpJr, 123, 1700001302, nil)
	engine.WithdrawLP(cross(cur), 95_000*fp.TokenScale, 0, "BTC/USD|"+obsBtc1300)

	// t6 opens $3,500 LONG @ $44,200 (<= 80% of ~$5,000 LP)
	setCtx(t6, 124, 1700001299, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oInsolvOpen := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 500*fp.TokenScale, 3_500*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 125, 1700001302, nil)
	if !engine.ExecuteOrder(cross(cur), oInsolvOpen, obsBtc1300, "") {
		panic("expected t6 $3.5k LONG open")
	}

	// Step BTC/USD cleanly through +47%/+46%/+47% steps: $44.2k -> $65k -> $95k -> $140k (+216% -> ~$7,580 profit > ~$5k LP+Ins)
	setCtx(oracle_v2.Admin(), 126, 1700001702, nil)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtc1700)
	setCtx(oracle_v2.Admin(), 127, 1700001802, nil)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtc1800)

	setCtx(t6, 128, 1700001898, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oInsolvClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 3_500*fp.UsdScale, 0, 120_000*fp.PriceScale)
	setCtx(keeper, 129, 1700001902, nil)
	if !engine.ExecuteOrder(cross(cur), oInsolvClose, obsBtc1900, "") {
		panic("expected t6 massive winning close to record unpaid claim cleanly instead of reverting")
	}

	unpaid := lp_vault.TotalUnpaidClaimsAusdc()
	if unpaid == 0 || lp_vault.UnpaidClaimOf(t6) != unpaid || !lp_vault.IsCloseOnly() {
		panic("expected non-zero unpaid profit claim for t6 and vault closeOnly=true, got unpaid=" + strconv.FormatUint(unpaid, 10))
	}
	assertInvariants("with unpaid claim pending")

	// BurnLP must panic with ErrUnpaidClaimsPending while unfunded claims exist
	setCtx(lpJr, 130, 1700001902, nil)
	assertPanicsContains("WithdrawLP blocked by unpaid claims", "unpaid trader profit claims", func() {
		engine.WithdrawLP(cross(cur), 1_000*fp.TokenScale, 0, "BTC/USD|"+obsBtc1900)
	})

	// Seed claim reserve (plus $100 excess -> insurance) and let t6 claim full unpaid profit
	insBeforeSeed := lp_vault.InsuranceAusdc()
	setCtx(lpJr, 131, 1700001902, nil)
	lp_vault.SeedClaimReserve(cross(cur), unpaid+100*fp.TokenScale)
	if lp_vault.ClaimableAusdc() != unpaid || lp_vault.InsuranceAusdc() != insBeforeSeed+100*fp.TokenScale {
		panic("unexpected claimable/insurance after SeedClaimReserve")
	}

	t6BalBefore := ausdc.BalanceOf(t6)
	setCtx(t6, 132, 1700001902, nil)
	claimed := lp_vault.ClaimUnpaidProfit(cross(cur), 0)
	if claimed != unpaid || uint64(ausdc.BalanceOf(t6)-t6BalBefore) != unpaid {
		panic("expected t6 to claim full unpaid profit")
	}
	if lp_vault.TotalUnpaidClaimsAusdc() != 0 || lp_vault.ClaimableAusdc() != 0 || lp_vault.UnpaidClaimOf(t6) != 0 {
		panic("expected claims fully cleared after ClaimUnpaidProfit")
	}

	assertInvariants("final")
	println("ALL AUDIT P0/P1 REGRESSION TESTS PASSED")
}

// Output:
// ALL AUDIT P0/P1 REGRESSION TESTS PASSED
