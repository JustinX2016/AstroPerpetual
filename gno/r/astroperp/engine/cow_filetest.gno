// PKGPATH: gno.land/r/astroperp/cowcaller
package cowcaller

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
	obsBtc110   = "5000000000000,1700000110,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,2826011a3ea3426b8e52c524c79dd8021a9623248bcc3edbabf8534a15b008e4c92b9faa77fe0dc953cc4e3fcd1880ec4f796451797a63549bfc269728125d00;5000000000000,1700000111,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,1d35e3ec4f25b387e32f0a9942a3e4d3eb0294ede282c0fdf9a6c42a1a99fdf4d1c154ef17e875b5cd087a71b3a6438c16355cb4a45a6089bd6383c17c61bb0b;5000000000000,1700000112,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6c4a7f82f876943945f1936f5fab4cd60adc1cd2329bbcaca401e9a5a670e51d981250f92158ab0475bfdc49b934fb8f8dbd058fc34521a6abd1346fb8fc590b"
	obsBtc120   = "4900000000000,1700000120,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,86a3241da616cd73506e48bdc38d6868d438708205969e59bdcc4ad350d037641c32c438acc8b6fbcce1fa95483b15c5fde30278c2407dd869c853fb9b3e1b0b;4900000000000,1700000121,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,b7405ca945df3b1cff038fe7962af4d9eab8e946b3cbd95cb9478a5abfa976143b830fe27e051fd9b7fe57f5c00e481aae2910abb9da5c4cadf5ea19b1d9010f;4900000000000,1700000122,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,296c0db34c16b9a27848af25a8271b6f2781a43107ce3c965231cc26d94a48785c781a61de9c5a2c01860bd353c73b9470004ef16b9334c3d8719a61c5235902"
	obsBtc200   = "5250000000000,1700000200,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,869e52d20ddd4aad07ea17185e11bf8a4001d951575fce10ed6d908bf9817b6f85f7b5031746de681d2345d120b91900492ceb04f25e4437569e3eca2fa82c01;5250000000000,1700000201,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,78db2c56c3e4c98d6f1c18440d0d4998663ec799aac9fecc6553da6242356d4b070605a1b7b1210b80a835457c658ecc95c3197dd9f7eff1083e230a0df8050b;5250000000000,1700000202,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6303ec2615695035fb19188723900824bb9b1a939fdc0ae390a28fac0225f32643730c901267eb663dcf6fdd97cc21c24ac32e418d16f559edf547558b1c3900"
	obsBtc3800  = "5250000000000,1700003800,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,8e12eaa82e941e04681f27a90bfee2475425815a2130b4c608bbc8df3c6e28ee715f8b3c58c7c28c7b1bf91889d58a2d65e9cef6c43c518f80247757d8782104;5250000000000,1700003801,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,9a3a9754d0c03ddeef00d1cc58624ebe645616ff5139bdf0ee4e5984d0ec5feb1651ced8c1994e5cc8340d3b8e2f12f50c7cce6614403245148137e55b91d90e;5250000000000,1700003802,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,f2e86e170334e5d1e4fc5aa8da24e45edf046fb8eba0b6ae40db4ee821fed8d3c8294d5bb03658abb042490488fecc675956f99aeca91db969ff6669ac5f7c0a"
	obsGnot4010 = "4000000,1700004010,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,a88216837a610ce23db8427701d25fa6f721a00fec9b9f0816fb8c270493d58ac55b744be3990befa39a811d559de7438275849957c2dd674333e93e1a64d80d;4000000,1700004011,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,98560e146a453afb12c6be46d7e9b2ee028ece39f1cd17b96f672d80fa6a5e69b195dc2df45a6aea114eb3c336d32599c99653e8cdecf24d9038859aa2037f0a;4000000,1700004012,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,dc726518c796c88b854580977d1515bb4a9c28265d4c3c8fedda51639f57271ff4844430766ad901697ac58738aecaa1acb927b4078c66f0fcb0c36afe04ea0d"
)

func assertPanics(label string, fn func()) {
	if r := revive(fn); r == nil {
		panic(label + ": expected panic, got none")
	}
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

	lp := chain.PackageAddress("gno.land/r/test/cow_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/cow_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/cow_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/cow_t3")
	trader4 := chain.PackageAddress("gno.land/r/test/cow_t4")
	trader5 := chain.PackageAddress("gno.land/r/test/cow_t5")
	keeper := chain.PackageAddress("gno.land/r/test/cow_keeper")

	// 0. Bootstrap oracle_v2 + AstroPerp with $1M skewScale so impact is crystal clear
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
	engine.RegisterMarket(
		cross(cur), "GNOT-USD", "GNOT/USD",
		50_000, 800, 10, 150,
		1_000_000*fp.UsdScale, 20_000, 5_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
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
	assertInvariants("init")

	// 1. Balanced 100% CoW match + reversed/duplicated CSV ("2,1,1"):
	// Individually LONG $10k would fill at $50,250 (> $50,050 cap), SHORT $10k at $49,750 (< $49,950 floor).
	// CoW nets both cleanly at exact $50,000.00 mid and charges $3.00 each (50% CoW discount).
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 50_050*fp.PriceScale)

	setCtx(trader2, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_950*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	csvA := strconv.FormatUint(o2, 10) + "," + strconv.FormatUint(o1, 10) + "," + strconv.FormatUint(o1, 10)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csvA, obsBtc110, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("scenario 1 expected 2 executed, 0 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	p1, ok := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if !ok || p1.EntryPrice != 50_000*fp.PriceScale || p1.CollateralAmt != 997*fp.TokenScale {
		panic("scenario 1 unexpected trader1 LONG position")
	}
	p2, ok := engine.GetPosition(trader2, "BTC-USD", "SHORT")
	if !ok || p2.EntryPrice != 50_000*fp.PriceScale || p2.CollateralAmt != 997*fp.TokenScale {
		panic("scenario 1 unexpected trader2 SHORT position")
	}
	_, stAfter1, _ := engine.GetMarket("BTC-USD")
	if stAfter1.TotalCowMatchedUSD != 10_000*fp.UsdScale || stAfter1.TotalCowFeeSavedUSD != 6*fp.UsdScale || stAfter1.TotalCowBatches != 1 {
		panic("scenario 1 unexpected CoW counters")
	}
	assertInvariants("after scenario 1")

	// 2. Asymmetric match + phantom under-margined order anti-griefing (obsBtc120 @ $49,000):
	// trader3 LONG $20k (acceptable=$49,500) + trader4 SHORT $10k + trader5 phantom LONG $100k (100 aUSDC margin).
	// Phantom order fails hard leverage check first, so valid trader3 fills with trader4 at $49,245.00 (+50 bps).
	setCtx(trader3, 103, 1700000115, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 20_000*fp.UsdScale, 0, 49_500*fp.PriceScale)

	setCtx(trader4, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 48_800*fp.PriceScale)

	setCtx(trader5, 103, 1700000117, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPhantom := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 100*fp.TokenScale, 100_000*fp.UsdScale, 0, 60_000*fp.PriceScale)

	setCtx(keeper, 104, 1700000122, nil)
	csvB := strconv.FormatUint(o3, 10) + "," + strconv.FormatUint(o4, 10) + "," + strconv.FormatUint(oPhantom, 10)
	execCnt, skipCnt = engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csvB, obsBtc120, "")
	if execCnt != 2 || skipCnt != 1 {
		panic("scenario 2 expected 2 executed, 1 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	p3, ok := engine.GetPosition(trader3, "BTC-USD", "LONG")
	if !ok || p3.CollateralAmt != 1_991*fp.TokenScale {
		panic("scenario 2 expected trader3 collateral 1991 aUSDC, got " + strconv.FormatUint(p3.CollateralAmt, 10))
	}
	p4, ok := engine.GetPosition(trader4, "BTC-USD", "SHORT")
	if !ok || p4.CollateralAmt != 997*fp.TokenScale {
		panic("scenario 2 expected trader4 collateral 997 aUSDC, got " + strconv.FormatUint(p4.CollateralAmt, 10))
	}
	tradesJSON := engine.ExportRecentTradesJSON(2)
	if !strings.Contains(tradesJSON, `"exec_price":4924500000000`) {
		panic("scenario 2 expected uniform clearing price $49,245 in ExportRecentTradesJSON: " + tradesJSON)
	}
	assertInvariants("after scenario 2")

	// 3. Close-before-open CoW right at MaxLongOIUSD = 30,000 USD (obsBtc200 @ $52,500):
	// Current LongSizeUSD = 30k, ShortSizeUSD = 20k (skewBefore = +10k -> +100 bps spot skew -> $53,025.00).
	// trader1 closes LONG $10k while trader5 opens LONG $10k in one batch!
	setCtx(admin, 104, 1700000190, nil)
	engine.UpdateMarketConfig(
		cross(cur), "BTC-USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		30_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
	)

	setCtx(trader1, 104, 1700000195, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oClose1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(trader5, 104, 1700000196, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oOpen5 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 54_000*fp.PriceScale)

	setCtx(keeper, 105, 1700000202, nil)
	csvC := strconv.FormatUint(oOpen5, 10) + "," + strconv.FormatUint(oClose1, 10)
	execCnt, skipCnt = engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csvC, obsBtc200, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("scenario 3 expected 2 executed, 0 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	if _, stillOpen := engine.GetPosition(trader1, "BTC-USD", "LONG"); stillOpen {
		panic("scenario 3 expected trader1 LONG closed")
	}
	p5, ok := engine.GetPosition(trader5, "BTC-USD", "LONG")
	if !ok || p5.CollateralAmt != 997*fp.TokenScale {
		panic("scenario 3 unexpected trader5 LONG collateral: " + strconv.FormatUint(p5.CollateralAmt, 10))
	}
	trades3JSON := engine.ExportRecentTradesJSON(2)
	if !strings.Contains(trades3JSON, `"exec_price":5302500000000`) {
		panic("scenario 3 expected uniform clearing price $53,025 in ExportRecentTradesJSON: " + trades3JSON)
	}
	_, stAfter3, _ := engine.GetMarket("BTC-USD")
	if stAfter3.LongSizeUSD != 30_000*fp.UsdScale || stAfter3.TotalCowMatchedUSD != 30_000*fp.UsdScale {
		panic("scenario 3 unexpected LongSizeUSD or TotalCowMatchedUSD")
	}
	assertInvariants("after scenario 3")

	// 4. Phantom slippage counterparty protection (obsBtc3800 @ $52,500):
	// trader1 submits LONG $10k; trader2 submits SHORT $10k with impossible acceptablePrice = $60,000.
	// trader2 fails slippage pruning and auto-cancels; trader1 fills solo with 0 CoW discount (full $6.00 fee).
	setCtx(admin, 105, 1700003790, nil)
	engine.UpdateMarketConfig(
		cross(cur), "BTC-USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
	)

	setCtx(trader1, 105, 1700003795, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oSolo1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 56_000*fp.PriceScale)

	setCtx(trader2, 105, 1700003796, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oBadShort := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 60_000*fp.PriceScale)

	setCtx(keeper, 106, 1700003802, nil)
	csvD := strconv.FormatUint(oSolo1, 10) + "," + strconv.FormatUint(oBadShort, 10)
	execCnt, skipCnt = engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csvD, obsBtc3800, "")
	if execCnt != 1 || skipCnt != 1 {
		panic("scenario 4 expected 1 executed, 1 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	pSolo, ok := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if !ok || pSolo.CollateralAmt != 994*fp.TokenScale {
		panic("scenario 4 expected solo full $6 fee (994 aUSDC remaining), got " + strconv.FormatUint(pSolo.CollateralAmt, 10))
	}
	assertInvariants("after scenario 4")

	// 5. Same-PositionKey deferral on GNOT-USD (obsGnot4010 @ $0.04):
	// Two LONG $50 orders from trader1 in one batch: first enters uniform clearing, second defers and executes sequentially.
	setCtx(trader1, 110, 1700004005, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	og1 := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", false, "ausdc", 250*fp.TokenScale, 50*fp.UsdScale, 0, 4_200_000)

	setCtx(trader1, 110, 1700004006, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	og2 := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", false, "ausdc", 250*fp.TokenScale, 50*fp.UsdScale, 0, 4_200_000)

	setCtx(keeper, 111, 1700004012, nil)
	csvE := strconv.FormatUint(og1, 10) + "," + strconv.FormatUint(og2, 10)
	execCnt, skipCnt = engine.ExecuteOrderBatch(cross(cur), "GNOT/USD", csvE, obsGnot4010, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("scenario 5 expected 2 executed, 0 skipped; got " + strconv.Itoa(execCnt) + "/" + strconv.Itoa(skipCnt))
	}
	pg, ok := engine.GetPosition(trader1, "GNOT-USD", "LONG")
	if !ok || pg.SizeUSD != 100*fp.UsdScale {
		panic("scenario 5 expected merged GNOT-USD position SizeUSD == $100")
	}
	_, stGnot, _ := engine.GetMarket("GNOT-USD")
	if stGnot.TotalCowMatchedUSD != 0 {
		panic("scenario 5 expected 0 CoW match on same-direction orders")
	}

	// 6. Governance & aggregate ExportStateJSON check
	assertPanics("non-admin SetCowFeeDiscount", func() {
		engine.SetCowFeeDiscount(cross(cur), "BTC-USD", 2500)
	})
	setCtx(admin, 112, 1700004015, nil)
	assertPanics("excess SetCowFeeDiscount", func() {
		engine.SetCowFeeDiscount(cross(cur), "BTC-USD", 8001)
	})
	engine.SetCowFeeDiscount(cross(cur), "BTC-USD", 0)
	cfgBtc, _, _ := engine.GetMarket("BTC-USD")
	if cfgBtc.CowFeeDiscountBps != 0 {
		panic("expected CowFeeDiscountBps == 0 after governance update")
	}
	stateJSON := engine.ExportStateJSON()
	if !strings.Contains(stateJSON, `"total_cow_batches":3`) || !strings.Contains(stateJSON, `"total_cow_matched_usd":3000000000000`) {
		panic("unexpected aggregate CoW counters in ExportStateJSON: " + stateJSON)
	}

	assertInvariants("final")
	println("ALL COW BATCH NETTING TESTS PASSED")
}

// Output:
// ALL COW BATCH NETTING TESTS PASSED
