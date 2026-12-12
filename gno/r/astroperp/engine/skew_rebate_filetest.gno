// PKGPATH: gno.land/r/astroperp/skewrebatecaller
package skewrebatecaller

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

	lp := chain.PackageAddress("gno.land/r/test/sr_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/sr_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/sr_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/sr_t3")
	trader4 := chain.PackageAddress("gno.land/r/test/sr_t4")
	trader5 := chain.PackageAddress("gno.land/r/test/sr_t5")
	trader6 := chain.PackageAddress("gno.land/r/test/sr_t6")
	keeper := chain.PackageAddress("gno.land/r/test/sr_keeper")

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

	assertPanics("SeedLossRebate zero", func() {
		lp_vault.SeedLossRebate(cross(cur), 0)
	})

	// 1. Default 5% aUSDC fee split feeds LossRebateAusdc:
	// Trader1 opens $10,000 LONG @ $50,000 -> $6.00 fee (6_000_000) -> 5% = 300_000 (0.30 aUSDC) into lossRebateAusdc.
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o1, obsBtc110, "") {
		panic("expected trader1 LONG open to execute")
	}
	if lp_vault.LossRebateAusdc() != 300_000 {
		panic("expected 5% fee split = 300000 in lossRebateAusdc, got " + strconv.FormatUint(lp_vault.LossRebateAusdc(), 10))
	}

	// 2. Governance bounds on SetSkewIncentives, UpdateMarketConfig & SetLossRebateShare
	setCtx(trader1, 102, 1700000112, nil)
	assertPanics("non-admin SetSkewIncentives", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 60, 2_500)
	})
	assertPanics("non-admin SetLossRebateShare", func() {
		lp_vault.SetLossRebateShare(cross(cur), 1_000)
	})

	setCtx(admin, 102, 1700000112, nil)
	assertPanics("feeDiscountBps > 10000", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_001, 0, 0, 60, 0)
	})
	assertPanics("makerRebateBps > 50", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 51, 0, 60, 0)
	})
	assertPanics("makerRebateBps > 0 without 100% fee waiver", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 9_999, 2, 0, 60, 0)
	})
	assertPanics("makerRebateBps*2 > TakerFeeBps (round-trip wash guard)", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 4, 0, 60, 0)
	})
	assertPanics("lossRebateBps > 5000", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 5_001, 60, 0)
	})
	assertPanics("lossRebateMinHoldSec < 0", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, -1, 0)
	})
	assertPanics("lossRebateMinHoldSec > 86400", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 86_401, 0)
	})
	assertPanics("fundingSplitBps > 5000", func() {
		engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 60, 5_001)
	})
	assertPanics("ins + prot + lossRebate > 10000", func() {
		lp_vault.SetLossRebateShare(cross(cur), 7_001)
	})

	// Activate valid incentives: 100% fee waiver (0 fee), 2 bps maker rebate, 20% loss rebate after 60s, 25% funding split.
	engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 60, 2_500)
	assertPanics("UpdateMarketConfig cannot lower TakerFeeBps below 2*makerRebate", func() {
		engine.UpdateMarketConfig(cross(cur), "BTC-USD", 250_000, 150, 3, 50, 1_000_000*fp.UsdScale, 10_000, 3_000, 200_000*fp.UsdScale, 200_000*fp.UsdScale, 10*fp.UsdScale, 1, 6, 180)
	})

	// 3. Open o1Add first so Long OI = $20,000 ($12 total fees -> 1.20 aUSDC in lossRebateAusdc).
	// Then o2 ($10k counter-skew SHORT) drains ALL 1.20 aUSDC (vs $2.00 requested) without touching LP pool.
	// Finally o3 ($5k counter-skew SHORT vs remaining +$10k LONG skew) executes cleanly with lossRebateAusdc == 0!
	setCtx(trader1, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Add := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o1Add, obsBtc110, "") {
		panic("expected trader1 add-on LONG to execute")
	}

	lpBefore := lp_vault.LPPoolAusdc()
	t2BalBefore := ausdc.BalanceOf(trader2)
	setCtx(trader2, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 49_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o2, obsBtc110, "") {
		panic("expected trader2 full counter-skew SHORT to execute")
	}
	p2, _ := engine.GetPosition(trader2, "BTC-USD", "SHORT")
	if p2.CollateralAmt != 1_000*fp.TokenScale || !p2.SkewRebateEligible {
		panic("expected trader2 zero fee & SkewRebateEligible=true")
	}
	// Balance decreased by 1,000 aUSDC locked collateral and gained 0.60 aUSDC (available pool cap vs $2.00 requested).
	t2Delta := t2BalBefore - ausdc.BalanceOf(trader2)
	if t2Delta != 1_000*int64(fp.TokenScale)-600_000 {
		panic("expected trader2 to receive 0.60 aUSDC maker rebate, net spent=" + strconv.FormatInt(t2Delta, 10))
	}
	if lp_vault.LossRebateAusdc() != 0 || lp_vault.LPPoolAusdc() != lpBefore {
		panic("expected lossRebateAusdc drained to 0 without touching LPPoolAusdc")
	}

	// 4. Empty lossRebateAusdc still executes counter-skew open with $0 fee and 0 rebate payout!
	t3BalBefore := ausdc.BalanceOf(trader3)
	setCtx(trader3, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 48_500*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o3, obsBtc110, "") {
		panic("expected trader3 counter-skew SHORT to succeed even when lossRebateAusdc == 0")
	}
	p3, _ := engine.GetPosition(trader3, "BTC-USD", "SHORT")
	if p3.CollateralAmt != 1_000*fp.TokenScale || !p3.SkewRebateEligible {
		panic("expected trader3 zero fee and SkewRebateEligible=true")
	}
	if t3BalBefore-ausdc.BalanceOf(trader3) != 1_000*int64(fp.TokenScale) || lp_vault.LPPoolAusdc() != lpBefore {
		panic("expected 0 rebate payout when lossRebateAusdc == 0 and LP untouched")
	}

	// Open trader6 $15k SHORT? Right now Long=$20k, Short=$15k (skew +$5k LONG).
	// Wait: let's add $10k LONG by trader1 temporarily, or first seed 70 aUSDC into LossRebateAusdc!
	setCtx(lp, 102, 1700000112, nil)
	lp_vault.SeedLossRebate(cross(cur), 70*fp.TokenScale)
	if lp_vault.LossRebateAusdc() != 70*fp.TokenScale {
		panic("expected seeded 70 aUSDC in lossRebateAusdc")
	}

	// Skew is currently +$5k LONG. Let trader6 open exact $5k SHORT counter-skew (receives $1.00 maker rebate, eligible=true)
	// or have trader1 temporarily open $15k LONG? Let's have trader6 open $5k SHORT (100% counter-skew, eligible=true, gets $1.00 maker rebate -> pool 69 aUSDC).
	setCtx(trader6, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o6 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 48_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o6, obsBtc110, "") {
		panic("expected trader6 $5k counter-skew SHORT to execute")
	}
	p6, _ := engine.GetPosition(trader6, "BTC-USD", "SHORT")
	if !p6.SkewRebateEligible || p6.CollateralAmt != 1_000*fp.TokenScale {
		panic("expected trader6 zero fee + eligible=true")
	}
	// Now book is balanced ($20k Long / $20k Short), pool has 69.00 aUSDC.
	// Have trader1 add $5,000 LONG -> skew becomes +$5k LONG.
	setCtx(trader1, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Add2 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 500*fp.TokenScale, 5_000*fp.UsdScale, 0, 52_500*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o1Add2, obsBtc110, "") {
		panic("expected trader1 add-on 2 to succeed")
	}
	// 10% of $3.00 fee = +0.30 aUSDC -> pool = 69.30 aUSDC (69_300_000). Net skew = +$5k LONG (25k L / 20k S).

	// 5. Partial overshoot open ($15k SHORT = $5k reducing + $10k overshoot):
	// Pays $6.00 fee ONLY on overshoot ($10k * 6 bps), receives $1.00 maker rebate ONLY on reducing $5k ($5k * 2 bps),
	// and SkewRebateEligible MUST be false!
	t4BalBefore := ausdc.BalanceOf(trader4)
	setCtx(trader4, 101, 1700000109, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o4 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 15_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o4, obsBtc110, "") {
		panic("expected trader4 overshoot SHORT to execute")
	}
	p4, _ := engine.GetPosition(trader4, "BTC-USD", "SHORT")
	if p4.SkewRebateEligible || p4.CollateralAmt != 1_994*fp.TokenScale {
		panic("expected overshoot SHORT collateral=1994 aUSDC and SkewRebateEligible=false, got coll=" + strconv.FormatUint(p4.CollateralAmt, 10))
	}
	// Balance delta: spent 2,000 aUSDC locked collateral, received 1 aUSDC maker rebate.
	if t4BalBefore-ausdc.BalanceOf(trader4) != 1_999*int64(fp.TokenScale) {
		panic("expected trader4 overshoot to receive 1 aUSDC maker rebate")
	}
	// Pool = 69.15 + 0.30 (5% of $6) - 1.00 = 68.45 aUSDC (68_450_000).
	if lp_vault.LossRebateAusdc() != 68_450_000 {
		panic("expected lossRebateAusdc == 68450000, got " + strconv.FormatUint(lp_vault.LossRebateAusdc(), 10))
	}

	// Net skew is now -$10k SHORT ($25k LONG / $35k SHORT).
	// 6. Early losing close guard (< 60s):
	// Trader5 opens $5,000 counter-skew LONG @ $50,000 (`obsBtc110`, t=112), closes @ $49,000 (`obsBtc120`, t=122 -> heldSec = 10 < 60).
	setCtx(trader5, 101, 1700000109, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o5Open, obsBtc110, "") {
		panic("expected trader5 counter-skew LONG to open")
	}
	// Trader5 received $1.00 maker rebate -> pool = 67.90 aUSDC (67_900_000). Skew = -$5k SHORT ($30k L / $35k S).

	_, stBeforeEarly, _ := engine.GetMarket("BTC-USD")
	setCtx(trader5, 103, 1700000115, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o5Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 46_000*fp.PriceScale)

	setCtx(keeper, 104, 1700000122, nil)
	if !engine.ExecuteOrder(cross(cur), o5Close, obsBtc120, "") {
		panic("expected trader5 early losing close to execute")
	}
	_, stAfterEarly, _ := engine.GetMarket("BTC-USD")
	if stAfterEarly.TotalLossRebatesUSD != stBeforeEarly.TotalLossRebatesUSD {
		panic("expected 0 loss rebate on early losing close (< minHoldSec)")
	}

	// 7. Adding skew-widening size clears SkewRebateEligible on Trader2 ($10k SHORT when book is SHORT-heavy -$5k):
	setCtx(trader2, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Widen := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 500*fp.TokenScale, 2_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 104, 1700000122, nil)
	if !engine.ExecuteOrder(cross(cur), o2Widen, obsBtc120, "") {
		panic("expected trader2 skew-widening add to execute")
	}
	p2After, _ := engine.GetPosition(trader2, "BTC-USD", "SHORT")
	if p2After.SkewRebateEligible {
		panic("expected SkewRebateEligible cleared to false after skew-widening add-on")
	}

	// 8. Held losing close (`obsBtc200`, t=1700000202, $52,500, heldSec = 90 >= 60):
	// Book is -$12k SHORT ($25k L / $37k S), so SHORT closes also reduce skew.
	// - Trader2 (SkewRebateEligible == false) closes losing SHORT -> receives 0 loss rebate (only 2 bps maker rebate on counter-skew close).
	// - Trader3 (SkewRebateEligible == true, $5k SHORT @ $50k) closes losing SHORT -> receives 20% partial loss rebate!
	// - Trader6 (SkewRebateEligible == true, $5k SHORT @ $50k) closes losing SHORT after lowering pool if needed, or we check exact math on Trader3 & total rebates.
	_, stPreT2Close, _ := engine.GetMarket("BTC-USD")
	setCtx(trader2, 105, 1700000195, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Close := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 12_000*fp.UsdScale, 0, 56_000*fp.PriceScale)
	setCtx(keeper, 106, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), o2Close, obsBtc200, "") {
		panic("expected trader2 losing close to execute")
	}
	_, stPostT2Close, _ := engine.GetMarket("BTC-USD")
	if stPostT2Close.TotalLossRebatesUSD != stPreT2Close.TotalLossRebatesUSD {
		panic("expected ineligible trader2 close to earn 0 loss rebate")
	}

	// Wait: Long is $25k (trader1), Short is $25k? Wait: Short remaining is trader3 ($5k) + trader6 ($5k) + trader4 ($15k) = $25k!
	// Let's make Long > Short before closing Trader3 so Long=$25k, Short=$25k -> NO, we want Trader3's close or Trader6's close, note LossRebate does NOT require closing into skew, only that opening was strictly counter-skew (`p3.SkewRebateEligible == true`)!
	// Even better: trader3 closes losing SHORT ($5k @ $50k -> $52,500 = ~$250+ loss -> ~$50+ loss rebate from ~65.5 aUSDC pool)!
	t3CloseBefore := ausdc.BalanceOf(trader3)
	poolBeforeT3 := lp_vault.LossRebateAusdc()
	setCtx(trader3, 106, 1700000196, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3Close := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 56_000*fp.PriceScale)
	setCtx(keeper, 107, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), o3Close, obsBtc200, "") {
		panic("expected trader3 eligible held losing close to execute")
	}
	_, stPostT3Close, _ := engine.GetMarket("BTC-USD")
	t3LossRebate := stPostT3Close.TotalLossRebatesUSD - stPostT2Close.TotalLossRebatesUSD
	if t3LossRebate == 0 || t3LossRebate > 4*fp.UsdScale {
		panic("expected fee-capped loss rebate (0 < rebate <= $4) for trader3, got " + strconv.FormatUint(t3LossRebate, 10))
	}
	poolAfterT3 := lp_vault.LossRebateAusdc()
	if poolAfterT3 > poolBeforeT3 {
		panic("expected lossRebateAusdc not to increase after paying trader3 loss rebate")
	}
	// Check Trader3 received returned margin + loss rebate strictly matching settlement.
	if ausdc.BalanceOf(trader3) <= t3CloseBefore {
		panic("expected trader3 balance to increase after position close + rebate")
	}

	// Now Trader6 ($5k SHORT @ $50k, also SkewRebateEligible == true) closes @ $52,500 too!
	// Trader6 received $1.00 open maker rebate, so netFeesPaid is ~$2.15 < t3LossRebate (~$3.15).
	setCtx(trader6, 107, 1700000197, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o6Close := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 56_000*fp.PriceScale)
	setCtx(keeper, 108, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), o6Close, obsBtc200, "") {
		panic("expected trader6 capped loss rebate close to execute cleanly")
	}
	_, stPostT6Close, _ := engine.GetMarket("BTC-USD")
	t6LossRebate := stPostT6Close.TotalLossRebatesUSD - stPostT3Close.TotalLossRebatesUSD
	if t6LossRebate == 0 || t6LossRebate >= t3LossRebate {
		panic("expected trader6 loss rebate capped by netFeesPaid (including $1 open maker rebate deduction), got " + strconv.FormatUint(t6LossRebate, 10))
	}

	// 9. Crowded-side funding split diversion (`LossRebateFundingSplitBps = 2500`):
	// Temporarily set makerRebateBps=0 so the newly diverted funding is not immediately paid back to Trader1's counter-skew close.
	// Currently Long = $25k (trader1), Short = $15k (trader4) -> LONG is crowded side (+$10k).
	// Jump +3600s to `obsBtc3800` (t=1700003802). Trader1 closes LONG -> pays positive funding owed -> 25% diverts into LossRebateAusdc!
	setCtx(admin, 108, 1700003794, nil)
	engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 0, 2_000, 60, 2_500)

	setCtx(trader1, 108, 1700003795, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 25_000*fp.UsdScale, 0, 50_000*fp.PriceScale)
	setCtx(keeper, 109, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), o1Close, obsBtc3800, "") {
		panic("expected trader1 crowded LONG close to execute")
	}
	if lp_vault.LossRebateAusdc() == 0 {
		panic("expected positive funding diversion to replenish lossRebateAusdc")
	}
	setCtx(admin, 109, 1700003802, nil)
	engine.SetSkewIncentives(cross(cur), "BTC-USD", 10_000, 2, 2_000, 60, 2_500)

	// 10. Anti-exploit checks:
	// (a) PNL_SHARE counter-skew open gets SkewRebateEligible=false and 0 maker rebate.
	// (b) CoW batch self-cross on skewed book gets SkewRebateEligible=false and 0 maker rebate.
	// Book right now: Long=$0, Short=$15k (SHORT-heavy).
	setCtx(trader5, 109, 1700003796, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPS := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 55_000*fp.PriceScale, "PNL_SHARE")

	setCtx(trader2, 109, 1700003797, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCowL := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 55_000*fp.PriceScale)

	setCtx(trader3, 109, 1700003797, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCowS := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 50_000*fp.PriceScale)

	_, stBeforeAnti, _ := engine.GetMarket("BTC-USD")
	poolBeforeAnti := lp_vault.LossRebateAusdc()

	setCtx(keeper, 110, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oPS, obsBtc3800, "") {
		panic("expected PNL_SHARE counter-skew open to settle")
	}
	p5PS, _ := engine.GetPosition(trader5, "BTC-USD", "LONG")
	if p5PS.SkewRebateEligible {
		panic("PNL_SHARE position MUST NOT get SkewRebateEligible=true")
	}

	csv := strconv.FormatUint(oCowL, 10) + "," + strconv.FormatUint(oCowS, 10)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csv, obsBtc3800, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("expected CoW batch self-cross pair to execute")
	}
	p2Cow, _ := engine.GetPosition(trader2, "BTC-USD", "LONG")
	if p2Cow.SkewRebateEligible {
		panic("fully CoW-matched order MUST NOT receive SkewRebateEligible=true")
	}
	_, stAfterAnti, _ := engine.GetMarket("BTC-USD")
	if stAfterAnti.TotalMakerRebatesUSD != stBeforeAnti.TotalMakerRebatesUSD {
		panic("expected 0 maker rebates paid to PNL_SHARE or fully CoW-matched flow")
	}
	if lp_vault.LossRebateAusdc() < poolBeforeAnti {
		panic("expected lossRebateAusdc not debited by PNL_SHARE or CoW-matched flow")
	}

	// 11. Regression (CoW pair cooldown): when counter-skew leg takes 100% waiver (saved=0)
	// and opposing leg receives CoW discount (saved>0), pair cooldown must still record and block repeat pair.
	// Note: Create all 4 orders at t=1700003797..3798 BEFORE keeper advances block time to 1700003802 for obsBtc3800.
	setCtx(admin, 109, 1700003797, nil)
	engine.SetCowDiscountGuard(cross(cur), "BTC-USD", 3600, 0, 0, 0, 120)
	setCtx(trader2, 109, 1700003798, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPairL1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 2_000*fp.UsdScale, 0, 55_000*fp.PriceScale)
	setCtx(trader3, 109, 1700003798, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPairS1 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 2_000*fp.UsdScale, 0, 50_000*fp.PriceScale)
	setCtx(trader2, 109, 1700003799, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPairL2 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 2_000*fp.UsdScale, 0, 55_000*fp.PriceScale)
	setCtx(trader3, 109, 1700003799, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPairS2 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 2_000*fp.UsdScale, 0, 50_000*fp.PriceScale)

	setCtx(keeper, 110, 1700003802, nil)
	_, stBeforePair1, _ := engine.GetMarket("BTC-USD")
	exP1, skP1 := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(oPairL1, 10)+","+strconv.FormatUint(oPairS1, 10), obsBtc3800, "")
	if exP1 != 2 || skP1 != 0 {
		panic("expected pair cooldown batch 1 to execute")
	}
	_, stAfterPair1, _ := engine.GetMarket("BTC-USD")
	if stAfterPair1.TotalCowFeeSavedUSD <= stBeforePair1.TotalCowFeeSavedUSD {
		panic("expected opposing leg in pair cooldown batch 1 to receive CoW savings")
	}

	exP2, skP2 := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(oPairL2, 10)+","+strconv.FormatUint(oPairS2, 10), obsBtc3800, "")
	if exP2 != 2 || skP2 != 0 {
		panic("expected pair cooldown batch 2 to execute")
	}
	_, stAfterPair2, _ := engine.GetMarket("BTC-USD")
	if stAfterPair2.TotalCowFeeSavedUSD != stAfterPair1.TotalCowFeeSavedUSD {
		panic("expected pair cooldown to block repeat CoW discount when counter-skew leg had saved=0")
	}
	setCtx(admin, 110, 1700003802, nil)
	engine.SetCowDiscountGuard(cross(cur), "BTC-USD", 0, 0, 0, 0, 0)

	// Verify JSON exports expose all Increment 5 fields
	stateJSON := engine.ExportStateJSON()
	marketsJSON := engine.ExportMarketsJSON()
	tradesJSON := engine.ExportRecentTradesJSON(5)
	vaultJSON := lp_vault.ExportVaultJSON("")
	for _, chk := range []struct {
		name, body, needle string
	}{
		{"state", stateJSON, `"loss_rebate_ausdc":`},
		{"state", stateJSON, `"total_skew_fee_waived_usd":`},
		{"state", stateJSON, `"total_maker_rebates_usd":`},
		{"state", stateJSON, `"total_loss_rebates_usd":`},
		{"markets", marketsJSON, `"counter_skew_fee_discount_bps":10000`},
		{"markets", marketsJSON, `"counter_skew_maker_rebate_bps":2`},
		{"markets", marketsJSON, `"loss_rebate_bps":2000`},
		{"trades", tradesJSON, `"rebate_usd":`},
		{"vault", vaultJSON, `"loss_rebate_share_bps":500`},
	} {
		if !strings.Contains(chk.body, chk.needle) {
			panic("missing " + chk.needle + " in " + chk.name + " JSON: " + chk.body)
		}
	}

	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders")
	}
	assertInvariants("final")
	println("ALL SKEW LOSS REBATE & COUNTER-SKEW FEE TESTS PASSED")
}

// Output:
// ALL SKEW LOSS REBATE & COUNTER-SKEW FEE TESTS PASSED
