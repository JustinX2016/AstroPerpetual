// PKGPATH: gno.land/r/astroperp/tranchecaller
package tranchecaller

import (
	"chain"
	"strconv"
	"strings"
	"testing"
	"time"

	"gno.land/p/astrooracle/types_v2"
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
	if lp_vault.SeniorPoolAusdc()+lp_vault.JuniorPoolAusdc() != lp_vault.LPPoolAusdc() {
		panic(label + ": tranche sums != lpPoolAusdc")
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

	lpJr := chain.PackageAddress("gno.land/r/test/tr_lp_jr")
	lpSr := chain.PackageAddress("gno.land/r/test/tr_lp_sr")
	srPeer := chain.PackageAddress("gno.land/r/test/tr_sr_peer")
	trader1 := chain.PackageAddress("gno.land/r/test/tr_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/tr_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/tr_t3")
	keeper := chain.PackageAddress("gno.land/r/test/tr_keeper")

	// 0. Bootstrap oracle_v2 & AstroPerp (3600s max age so open positions survive cross-window LP cooldown tests)
	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 3600, 1500, 3000, 300, 120, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 3600, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.SetVaultAddress(cross(cur), vaultAddr)

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		100*fp.UsdScale, 1, 6, 180,
	)

	for _, a := range []address{lpJr, lpSr, srPeer, trader1, trader2, trader3} {
		ausdc.AdminMint(cross(cur), a, 200_000*int64(fp.TokenScale))
	}
	for _, a := range []address{lpJr, lpSr, srPeer, trader1, trader2, trader3} {
		setCtx(a, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	}
	lp_vault.SeedInsurance(cross(cur), 5_000*fp.TokenScale)

	// 1. Governance bounds on SetTrancheConfig
	setCtx(lpSr, 100, 1700000105, nil)
	assertPanics("non-admin SetTrancheConfig", func() {
		lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 2000, 1200)
	})
	setCtx(admin, 100, 1700000105, nil)
	assertPanics("srFee > 10000", func() {
		lp_vault.SetTrancheConfig(cross(cur), 10_001, 2000, 2000, 1200)
	})
	assertPanics("srPnL > 10000", func() {
		lp_vault.SetTrancheConfig(cross(cur), 3000, 10_001, 2000, 1200)
	})
	assertPanics("minJrRatio > 9000", func() {
		lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 9_001, 1200)
	})
	assertPanics("srCooldown < 0", func() {
		lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 2000, -1)
	})
	lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 2000, 1200)

	// 2. Empty Junior rejects Senior; invalid tranche rejected
	setCtx(lpSr, 100, 1700000105, nil)
	assertPanics("invalid tranche name", func() {
		engine.DepositLPTranche(cross(cur), "GOLD", 10_000*fp.TokenScale, "")
	})
	assertPanics("senior deposit with zero junior cushion", func() {
		engine.DepositLPTranche(cross(cur), "SENIOR", 10_000*fp.TokenScale, "")
	})

	// 3. Deposit 20,000 JUNIOR, reject 85,000 SENIOR (<20% buffer), accept 80,000 SENIOR (=20% buffer)
	setCtx(lpJr, 100, 1700000105, nil)
	jrShares := engine.DepositLPTranche(cross(cur), "JUNIOR", 20_000*fp.TokenScale, "")
	if jrShares != 20_000*fp.TokenScale-lp_vault.DeadLPShares || lp_vault.BalanceOf(lpJr) != int64(20_000*fp.TokenScale-lp_vault.DeadLPShares) {
		panic("expected 1:1 initial ALP Junior mint minus DeadLPShares")
	}

	setCtx(lpSr, 100, 1700000105, nil)
	assertPanics("senior deposit breaching 20% junior ratio", func() {
		engine.DepositLPTranche(cross(cur), "SENIOR", 85_000*fp.TokenScale, "")
	})
	srShares := engine.DepositLPTranche(cross(cur), "SENIOR", 80_000*fp.TokenScale, "")
	if srShares != 80_000*fp.TokenScale-lp_vault.DeadLPShares || lp_vault.SeniorBalanceOf(lpSr) != int64(80_000*fp.TokenScale-lp_vault.DeadLPShares) {
		panic("expected 1:1 initial sALP Senior mint minus DeadLPShares")
	}
	assertInvariants("after dual-tranche bootstrap")

	// 4. Recapitalization throttle at exact 20% Junior boundary (20k / 100k == minJuniorRatioBps):
	// Trader1 opens $50,000 LONG @ $50,000 -> $30.00 fee -> 15% Ins (4.5M), 25% Prot (7.5M), 5% Rebate (1.5M), 55% LP (16.5M):
	// All 16,500,000 uUSDC LP fee routes to Junior (0 to Senior) while jrRatio <= minJuniorRatioBps.
	srBeforeFee := lp_vault.SeniorPoolAusdc()
	jrBeforeFee := lp_vault.JuniorPoolAusdc()
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 10_000*fp.TokenScale, 50_000*fp.UsdScale, 0, 52_500*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), o1Open, obsBtc110, "") {
		panic("expected trader1 LONG open to execute")
	}
	if lp_vault.SeniorPoolAusdc()-srBeforeFee != 0 || lp_vault.JuniorPoolAusdc()-jrBeforeFee != 16_500_000 {
		panic("expected 100% LP fee yield routed to Junior at minJuniorRatioBps boundary")
	}
	assertInvariants("after fee split")

	// 5. Mark-to-market unrealized waterfall via TrancheEquitiesUSD:
	srPoolUSD, _ := fp.Tokens6ToUsd8(lp_vault.SeniorPoolAusdc())
	jrPoolUSD, _ := fp.Tokens6ToUsd8(lp_vault.JuniorPoolAusdc())
	srEq, jrEq := lp_vault.TrancheEquitiesUSD(types_v2.I128FromUint64(5_000 * fp.UsdScale))
	if srEq != srPoolUSD || jrEq != jrPoolUSD-5_000*fp.UsdScale {
		panic("expected +$5k trader win absorbed 100% by Junior equity, Senior untouched")
	}
	srEq2, jrEq2 := lp_vault.TrancheEquitiesUSD(types_v2.I128FromUint64(25_000 * fp.UsdScale))
	if jrEq2 != 0 || srEq2 >= srPoolUSD {
		panic("expected +$25k trader win to wipe Junior to 0 and spill into Senior")
	}

	// 6. Realized trader LOSS split (20% Senior / 80% Junior):
	// Trader1 closes losing $50,000 LONG at obsBtc120 ($49,000) -> LP realizes ~+$2,250 gain, split 20% Senior / 80% Junior.
	srBeforeLoss := lp_vault.SeniorPoolAusdc()
	jrBeforeLoss := lp_vault.JuniorPoolAusdc()
	setCtx(trader1, 103, 1700000115, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 50_000*fp.UsdScale, 0, 46_000*fp.PriceScale)

	// Queue Trader2 $10,000 LONG + balanced CoW pair Trader3 ($50k LONG) & Trader1 ($50k SHORT) @ $49,000 (`obsBtc120`).
	// Trader3's entry is spot $49,000 (0 bps CoW skew) and stays open to prove Junior wipeout -> Senior spillover @ $52,500!
	setCtx(trader2, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(trader3, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 6_000*fp.TokenScale, 30_000*fp.UsdScale, 0, 51_000*fp.PriceScale)

	setCtx(trader1, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1Short := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 6_000*fp.TokenScale, 30_000*fp.UsdScale, 0, 47_000*fp.PriceScale)

	setCtx(admin, 104, 1700000122, nil)
	lp_vault.SetTrancheConfig(cross(cur), 5000, 3000, 1000, 1200)
	setCtx(keeper, 104, 1700000122, nil)
	if !engine.ExecuteOrder(cross(cur), o1Close, obsBtc120, "") {
		panic("expected trader1 losing LONG close to execute")
	}
	srGain := lp_vault.SeniorPoolAusdc() - srBeforeLoss
	jrGain := lp_vault.JuniorPoolAusdc() - jrBeforeLoss
	if srGain == 0 || jrGain == 0 {
		panic("expected TVL-weighted realized trader loss split into Senior and Junior pools")
	}
	if !engine.ExecuteOrder(cross(cur), o2Open, obsBtc120, "") {
		panic("expected trader2 LONG open @ $49k to execute")
	}
	csvPair := strconv.FormatUint(o3Open, 10) + "," + strconv.FormatUint(o1Short, 10)
	if execC, skipC := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", csvPair, obsBtc120, ""); execC != 2 || skipC != 0 {
		panic("expected balanced CoW pair o3Open+o1Short to execute")
	}

	// 7. Realized trader PROFIT absorbed 100% by Junior while Senior stays untouched:
	setCtx(trader2, 105, 1700000195, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o2Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 10_000*fp.UsdScale, 0, 50_000*fp.PriceScale)

	setCtx(trader1, 105, 1700000195, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o1ShortClose := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 30_000*fp.UsdScale, 0, 55_000*fp.PriceScale)

	setCtx(keeper, 106, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), o1ShortClose, obsBtc200, "") {
		panic("expected trader1 losing SHORT close @ $52,500 to execute")
	}
	srBeforeWin := lp_vault.SeniorPoolAusdc()
	jrBeforeWin := lp_vault.JuniorPoolAusdc()
	if !engine.ExecuteOrder(cross(cur), o2Close, obsBtc200, "") {
		panic("expected trader2 profitable LONG close @ $52,500 to execute")
	}
	if lp_vault.SeniorPoolAusdc() < srBeforeWin {
		panic("expected SeniorPoolAusdc protected when Junior covers realized trader profit")
	}
	if lp_vault.JuniorPoolAusdc() >= jrBeforeWin {
		panic("expected JuniorPoolAusdc to absorb realized trader profit")
	}
	assertInvariants("after Junior-absorbed trader profit")
	setCtx(admin, 106, 1700000202, nil)
	lp_vault.SetTrancheConfig(cross(cur), 5000, 3000, 2000, 1200)

	// 8. Cooldown transfer lock, anti-rug Junior cushion guard & Senior profitable redemption (always using fresh 0s-old oracle):
	batch200 := "BTC/USD|" + obsBtc200
	batch3800 := "BTC/USD|" + obsBtc3800
	setCtx(lpSr, 106, 1700000202, nil)
	assertPanics("senior transfer blocked before 1200s cooldown", func() {
		lp_vault.SeniorTransfer(cross(cur), srPeer, 10_000*int64(fp.TokenScale))
	})
	if lp_vault.SeniorLastDepositTime(srPeer) != 0 {
		panic("expected rejected SeniorTransfer not to mutate recipient deposit timestamp")
	}

	// At t=202 (before both 900s Junior & 1200s Senior cooldowns), both tranches reject withdrawals with ErrCooldownActive.
	setCtx(lpJr, 106, 1700000202, nil)
	assertPanics("junior withdrawal before 900s cooldown", func() {
		engine.WithdrawLPTranche(cross(cur), "JUNIOR", 1_000*fp.TokenScale, 0, batch200)
	})
	setCtx(lpSr, 106, 1700000202, nil)
	assertPanics("senior withdrawal before 1200s cooldown", func() {
		engine.WithdrawLPTranche(cross(cur), "SENIOR", 5_000*fp.TokenScale, 0, batch200)
	})

	// Advance to t=1700003802 (> 1200s): Junior is past its cooldown yet still blocked by 20% cushion guard;
	// lpSr can now transfer 10,000 sALP to srPeer without stamping srPeer's deposit time, and srPeer redeems > 10,000 aUSDC.
	setCtx(lpSr, 108, 1700003802, nil)
	lp_vault.SeniorTransfer(cross(cur), srPeer, 10_000*int64(fp.TokenScale))
	if lp_vault.SeniorLastDepositTime(srPeer) != 0 {
		panic("expected SeniorTransfer after cooldown not to stamp recipient deposit timestamp")
	}
	setCtx(lpJr, 108, 1700003802, nil)
	assertPanics("junior withdrawal breaching 20% minJuniorRatioBps", func() {
		engine.WithdrawLPTranche(cross(cur), "JUNIOR", 5_000*fp.TokenScale, 0, batch3800)
	})
	setCtx(srPeer, 108, 1700003802, nil)
	srOut := engine.WithdrawLPTranche(cross(cur), "SENIOR", 10_000*fp.TokenScale, 0, batch3800)
	if srOut <= 10_000*fp.TokenScale {
		panic("expected senior withdrawal after cooldown to earn yield > 10,000 aUSDC")
	}
	assertInvariants("after srPeer senior withdrawal")

	// 9. Junior wipeout & Senior spillover:
	// Lower minJuniorRatioBps to 100 (1%): under mark-to-market equity guarding (H-5), trimming 19,900 ALP
	// while Trader3 holds large positive uPnL is rejected; temporarily set minJuniorRatioBps=0 to trim down
	// to the small residual buffer, then restore 100 bps before closing Trader3 so Junior exhausts to 0 and spills to Senior.
	setCtx(admin, 108, 1700003802, nil)
	lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 100, 1200)
	setCtx(lpJr, 108, 1700003802, nil)
	assertPanics("MTM junior cushion blocks 19,900 ALP trim at 100 bps minJuniorRatioBps", func() {
		engine.WithdrawLPTranche(cross(cur), "JUNIOR", 19_900*fp.TokenScale, 0, batch3800)
	})
	setCtx(admin, 108, 1700003802, nil)
	lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 0, 1200)
	setCtx(lpJr, 108, 1700003802, nil)
	engine.WithdrawLPTranche(cross(cur), "JUNIOR", 19_900*fp.TokenScale, 0, batch3800)
	setCtx(admin, 108, 1700003802, nil)
	lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 100, 1200)

	srBeforeSpill := lp_vault.SeniorPoolAusdc()
	jrBeforeSpill := lp_vault.JuniorPoolAusdc()
	if jrBeforeSpill == 0 {
		panic("expected non-zero junior buffer before spillover")
	}

	setCtx(trader3, 109, 1700003795, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	o3Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 30_000*fp.UsdScale, 0, 50_000*fp.PriceScale)

	setCtx(keeper, 110, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), o3Close, obsBtc3800, "") {
		panic("expected trader3 winning $30k LONG close to execute")
	}
	if lp_vault.JuniorPoolAusdc() >= jrBeforeSpill/5 {
		panic("expected JuniorPoolAusdc depleted to near 0 (retaining only close-fee recapitalization), got " + strconv.FormatUint(lp_vault.JuniorPoolAusdc(), 10))
	}
	if lp_vault.SeniorPoolAusdc() >= srBeforeSpill {
		panic("expected SeniorPoolAusdc to absorb remaining profit spillover after Junior exhaustion")
	}
	assertInvariants("after Junior wipeout & Senior spillover")

	// 10. With Junior depleted well below minJuniorRatioBps, Senior deposit is blocked until cushion is restored or ratio=0.
	setCtx(srPeer, 111, 1700003802, nil)
	assertPanics("senior deposit blocked while junior ratio << minJuniorRatioBps (100)", func() {
		engine.DepositLPTranche(cross(cur), "SENIOR", 2_000*fp.TokenScale, "")
	})
	setCtx(admin, 111, 1700003802, nil)
	lp_vault.SetTrancheConfig(cross(cur), 3000, 2000, 0, 1200)
	setCtx(srPeer, 111, 1700003802, nil)
	srDep := engine.DepositLPTranche(cross(cur), "SENIOR", 2_000*fp.TokenScale, "")

	setCtx(srPeer, 112, 1700004802, nil)
	assertPanics("senior withdrawal at +1000s (< 1200s) must fail", func() {
		engine.WithdrawLPTranche(cross(cur), "SENIOR", srDep, 0, "")
	})
	setCtx(srPeer, 113, 1700005102, nil)
	srOut2 := engine.WithdrawLPTranche(cross(cur), "SENIOR", srDep, 0, "")
	if srOut2 == 0 {
		panic("expected senior withdrawal after 1300s (> 1200s) to succeed")
	}

	// Export JSON & Render checks
	vaultJSON := lp_vault.ExportVaultJSON(lpSr.String())
	stateJSON := engine.ExportStateJSON()
	renderOut := lp_vault.Render("")
	for _, chk := range []struct {
		name, body, needle string
	}{
		{"vault", vaultJSON, `"salp_total_supply":`},
		{"vault", vaultJSON, `"senior_pool_ausdc":`},
		{"vault", vaultJSON, `"junior_pool_ausdc":`},
		{"vault", vaultJSON, `"min_junior_ratio_bps":0`},
		{"state", stateJSON, `"senior_pool_ausdc":`},
		{"state", stateJSON, `"junior_pool_ausdc":`},
		{"render", renderOut, "Senior Pool aUSDC"},
	} {
		if !strings.Contains(chk.body, chk.needle) {
			panic("missing " + chk.needle + " in " + chk.name + ": " + chk.body)
		}
	}

	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders")
	}

	assertInvariants("final")
	println("ALL TWO-TRANCHE ALP VAULT TESTS PASSED")
}

// Output:
// ALL TWO-TRANCHE ALP VAULT TESTS PASSED
