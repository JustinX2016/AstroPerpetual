// PKGPATH: gno.land/r/astroperp/softliqcaller
package softliqcaller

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

	lp := chain.PackageAddress("gno.land/r/test/sl_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/sl_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/sl_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/sl_t3")
	trader4 := chain.PackageAddress("gno.land/r/test/sl_t4")
	trader5 := chain.PackageAddress("gno.land/r/test/sl_t5")
	trader6 := chain.PackageAddress("gno.land/r/test/sl_t6")
	keeper := chain.PackageAddress("gno.land/r/test/sl_keeper")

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
		1_000*fp.UsdScale, 1, 6, 180,
	)

	traders := []address{trader1, trader2, trader3, trader4, trader5, trader6}
	ausdc.AdminMint(cross(cur), lp, 200_000*int64(fp.TokenScale))
	for _, tr := range traders {
		ausdc.AdminMint(cross(cur), tr, 50_000*int64(fp.TokenScale))
	}
	for _, tr := range traders {
		setCtx(tr, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	}
	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	lp_vault.SeedInsurance(cross(cur), 5_000*fp.TokenScale)

	// 1. Governance validation on SetSoftLiqConfig and UpdateMarketConfig
	setCtx(trader1, 100, 1700000105, nil)
	assertPanics("non-admin SetSoftLiqConfig", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 2_500, 20)
	})

	setCtx(admin, 100, 1700000105, nil)
	assertPanics("factorBps == 10000", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 10_000, 2_500, 20)
	})
	assertPanics("factorBps > 30000", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 30_001, 2_500, 20)
	})
	assertPanics("softMMRBps >= initMMRBps (27000 * 150 = 405 >= 400)", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 27_000, 2_500, 20)
	})
	assertPanics("closeBps < 500", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 499, 20)
	})
	assertPanics("closeBps > 5000", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 5_001, 20)
	})
	assertPanics("bonusBps > LiqBonusBps", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 2_500, 51)
	})
	assertPanics("disabled factorBps=0 with non-zero closeBps", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 0, 2_500, 0)
	})
	assertPanics("disabled factorBps=0 with non-zero bonusBps", func() {
		engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 0, 0, 20)
	})

	// Activate valid soft partial liquidation: 2.0x MMR (300 bps), 25% slice per step, 20 bps bonus
	engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 2_500, 20)
	assertPanics("UpdateMarketConfig raises MaintMarginBps into soft >= init collision", func() {
		engine.UpdateMarketConfig(cross(cur), "BTC-USD", 250_000, 200, 6, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 200_000*fp.UsdScale, 200_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 6, 180)
	})
	assertPanics("UpdateMarketConfig lowers LiqBonusBps below SoftLiqBonusBps", func() {
		engine.UpdateMarketConfig(cross(cur), "BTC-USD", 250_000, 150, 6, 19, 1_000_000*fp.UsdScale, 10_000, 3_000, 200_000*fp.UsdScale, 200_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 6, 180)
	})

	// Anti-instant-soft-liq check: $10,000 LONG with only 300 aUSDC (eq after fees/close fee <= $300) auto-cancels!
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oInstantSoft := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 300*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if engine.ExecuteOrder(cross(cur), oInstantSoft, obsBtc110, "") {
		panic("expected open landing straight in soft-liq zone to auto-cancel")
	}

	// 2. Open balanced CoW batch @ $50,000 (obsBtc110): total Long = $21,200, total Short = $21,200 (spot price, 3 bps CoW fee)
	setCtx(trader1, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 500*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(trader2, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 500*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale)

	setCtx(trader3, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 60*fp.TokenScale, 1_200*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(trader4, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 200*fp.TokenScale, 1_200*fp.UsdScale, 0, 49_000*fp.PriceScale)

	setCtx(trader5, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 420*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(trader6, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o6 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	csv := strconv.FormatUint(o1, 10) + "," + strconv.FormatUint(o2, 10) + "," + strconv.FormatUint(o3, 10) + "," + strconv.FormatUint(o4, 10) + "," + strconv.FormatUint(o5, 10) + "," + strconv.FormatUint(o6, 10)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csv, obsBtc110, "")
	if execCnt != 6 || skipCnt != 0 {
		panic("expected all 6 positions in balanced CoW batch to open")
	}

	// 3. Price drops to $49,000 (obsBtc120, -2%):
	// (a) Trader1 ($10,000 LONG, 497 aUSDC) enters soft zone ($150 < ~$291 <= $300) -> 25% soft trim ($7,500 left, +5 aUSDC bonus)
	keeperBefore := ausdc.BalanceOf(keeper)
	setCtx(keeper, 104, 1700000122, nil)
	engine.Liquidate(cross(cur), trader1, "BTC-USD", "LONG", obsBtc120, "")
	p1After, ok := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if !ok || p1After.SizeUSD != 7_500*fp.UsdScale || p1After.SizeBase != 15_000_000 {
		panic("expected trader1 25% soft trim -> $7,500 remaining")
	}
	if ausdc.BalanceOf(keeper)-keeperBefore != 5_000_000 {
		panic("expected exact 5 aUSDC (20 bps of $2,500) keeper soft bonus")
	}
	assertPanics("second Liquidate on deleveraged trader1 must fail", func() {
		engine.Liquidate(cross(cur), trader1, "BTC-USD", "LONG", obsBtc120, "")
	})
	assertPanics("profitable SHORT trader2 is not liquidatable", func() {
		engine.Liquidate(cross(cur), trader2, "BTC-USD", "SHORT", obsBtc120, "")
	})

	// (b) Trader3 ($1,200 LONG, 59.64 aUSDC -> eq ~$34.47 in ($18, $36]):
	// 25% trim would leave $900 < $1,000 MinOrderSizeUSD -> escalates cleanly to full close at SoftLiqBonusBps (2.40 aUSDC).
	keeperBefore3 := ausdc.BalanceOf(keeper)
	engine.Liquidate(cross(cur), trader3, "BTC-USD", "LONG", obsBtc120, "")
	if _, exists := engine.GetPosition(trader3, "BTC-USD", "LONG"); exists {
		panic("expected dust-clamped trader3 to escalate to full close")
	}
	if ausdc.BalanceOf(keeper)-keeperBefore3 != 2_400_000 {
		panic("expected escalated dust soft liq to pay 2.40 aUSDC (20 bps), not 6.00 aUSDC (50 bps)")
	}

	// (c) Multi-step 10% gradual trims via LiquidateBatch on Trader5 ($10,000 LONG, 417 aUSDC -> eq ~$211)
	setCtx(admin, 104, 1700000122, nil)
	engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 1_000, 20)

	setCtx(keeper, 104, 1700000122, nil)
	liqCnt1 := engine.LiquidateBatch(cross(cur), "BTC-USD", trader5.String()+":LONG,"+trader2.String()+":SHORT", obsBtc120, "")
	if liqCnt1 != 1 {
		panic("expected 1 soft partial liquidation in LiquidateBatch step 1, got " + strconv.Itoa(liqCnt1))
	}
	p5Step1, _ := engine.GetPosition(trader5, "BTC-USD", "LONG")
	if p5Step1.SizeUSD != 9_000*fp.UsdScale {
		panic("expected trader5 trimmed to $9,000 after 10% soft step 1")
	}

	liqCnt2 := engine.LiquidateBatch(cross(cur), "BTC-USD", trader5.String()+":LONG", obsBtc120, "")
	if liqCnt2 != 1 {
		panic("expected 1 soft partial liquidation in LiquidateBatch step 2")
	}
	p5Step2, _ := engine.GetPosition(trader5, "BTC-USD", "LONG")
	if p5Step2.SizeUSD != 8_100*fp.UsdScale {
		panic("expected trader5 trimmed to $8,100 after 10% soft step 2")
	}

	// (d) Disabling soft liquidation leaves trader5 safe inside the buffer until hard MMR is breached
	setCtx(admin, 104, 1700000122, nil)
	engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 0, 0, 0)
	setCtx(keeper, 104, 1700000122, nil)
	assertPanics("disabling soft liq protects position above hard MMR", func() {
		engine.Liquidate(cross(cur), trader5, "BTC-USD", "LONG", obsBtc120, "")
	})
	setCtx(admin, 104, 1700000122, nil)
	engine.SetSoftLiqConfig(cross(cur), "BTC-USD", 20_000, 1_000, 20)

	// 4. Price jumps to $52,500 (obsBtc200, +5%): Trader2 ($10,000 SHORT, 497 aUSDC) drops below hard MMR -> 100% hard liquidation!
	_, mktBeforeHard, _ := engine.GetMarket("BTC-USD")
	setCtx(keeper, 105, 1700000202, nil)
	engine.Liquidate(cross(cur), trader2, "BTC-USD", "SHORT", obsBtc200, "")
	if _, exists := engine.GetPosition(trader2, "BTC-USD", "SHORT"); exists {
		panic("expected trader2 SHORT to be 100% hard-liquidated at $52,500")
	}
	_, mktAfterHard, _ := engine.GetMarket("BTC-USD")
	if mktAfterHard.TotalSoftLiqCount != mktBeforeHard.TotalSoftLiqCount || mktAfterHard.TotalSoftLiqCount != 3 {
		panic("expected exact TotalSoftLiqCount == 3 (1x trader1 + 2x trader5), unchanged by hard liq")
	}
	if mktAfterHard.TotalSoftLiqClosedUSD != 4_400*fp.UsdScale {
		panic("expected TotalSoftLiqClosedUSD == $4,400 ($2,500 + $1,000 + $900), got " + strconv.FormatUint(mktAfterHard.TotalSoftLiqClosedUSD, 10))
	}

	// 5. Verify JSON exports include soft liquidation fields & trade records
	marketsJSON := engine.ExportMarketsJSON()
	stateJSON := engine.ExportStateJSON()
	tradesJSON := engine.ExportRecentTradesJSON(10)
	for _, chk := range []struct {
		name, body, needle string
	}{
		{"markets", marketsJSON, `"soft_liq_factor_bps":20000`},
		{"markets", marketsJSON, `"soft_liq_close_bps":1000`},
		{"markets", marketsJSON, `"soft_liq_bonus_bps":20`},
		{"markets", marketsJSON, `"total_soft_liq_count":3`},
		{"state", stateJSON, `"total_soft_liq_count":3`},
		{"state", stateJSON, `"total_soft_liq_closed_usd":440000000000`},
		{"trades", tradesJSON, `"order_type":"SOFT_LIQ"`},
	} {
		if !strings.Contains(chk.body, chk.needle) {
			panic("missing " + chk.needle + " in " + chk.name + " JSON: " + chk.body)
		}
	}

	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders")
	}
	assertInvariants("final")
	println("ALL SOFT PARTIAL LIQUIDATION TESTS PASSED")
}

// Output:
// ALL SOFT PARTIAL LIQUIDATION TESTS PASSED
