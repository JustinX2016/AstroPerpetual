// PKGPATH: gno.land/r/astroperp/securitycaller
package securitycaller

import (
	"chain"
	"strconv"
	"strings"
	"testing"
	"time"

	"gno.land/p/astrooracle/types_v2"
	"gno.land/p/astroperp/fp"
	"gno.land/p/astroperp/math"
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
)

func checkPanicVal(label, substr string, r any) {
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

func assertPanicsContains(label, substr string, fn func()) {
	checkPanicVal(label, substr, revive(fn))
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
	engineAddr := engine.SelfAddress()
	vaultAddr := lp_vault.SelfAddress()

	lp := chain.PackageAddress("gno.land/r/test/sec_lp")
	trader1 := chain.PackageAddress("gno.land/r/test/sec_t1")
	trader2 := chain.PackageAddress("gno.land/r/test/sec_t2")
	trader3 := chain.PackageAddress("gno.land/r/test/sec_t3")
	keeper := chain.PackageAddress("gno.land/r/test/sec_keeper")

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

	// L-7: SetVaultAddress rejects any address other than lp_vault.SelfAddress()
	assertPanicsContains("SetVaultAddress mismatch", "invalid address", func() {
		engine.SetVaultAddress(cross(cur), keeper)
	})

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		100*fp.UsdScale, 1, 6, 180,
	)

	ausdc.AdminMint(cross(cur), lp, 200_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), trader1, 50_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), trader2, 50_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), trader3, 50_000*int64(fp.TokenScale))

	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	// L-3: unsolicited aUSDC transfer directly to vault must not break CheckInvariants
	ausdc.Transfer(cross(cur), vaultAddr, 123_456)
	if err := lp_vault.CheckInvariants(); err != nil {
		panic("L-3: direct aUSDC transfer broke CheckInvariants: " + err.Error())
	}

	setCtx(trader1, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	setCtx(trader2, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	setCtx(trader3, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))

	// L-7: lp_vault close-only auto-cancels pending MARKET open orders at settlement
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oVaultCloseOnly := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(admin, 101, 1700000106, nil)
	lp_vault.SetCloseOnly(cross(cur), true)
	setCtx(keeper, 102, 1700000112, nil)
	if engine.ExecuteOrder(cross(cur), oVaultCloseOnly, obsBtc110, "") {
		panic("L-7: expected pending MARKET open to auto-cancel when lp_vault is close-only")
	}
	setCtx(admin, 101, 1700000106, nil)
	lp_vault.SetCloseOnly(cross(cur), false)

	// C-2: queue both ausdc and ugnot LONG MARKET orders before position exists; second must auto-cancel on collateral_denom_mismatch
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oAusdc := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}})
	oUgnotMismatch := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 52_000*fp.PriceScale)

	// Also queue a trader2 SHORT @ $50k for M-2 reduce-only LIMIT SHORT test
	setCtx(trader2, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oShort2 := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	// Queue a C-1 boundary order (sizeDeltaUSD = ^uint64(0)/2) that must cleanly auto-cancel against max_oi without wrapping
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oHuge := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, (^uint64(0))/2, 0, 80_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oAusdc, obsBtc110, "") {
		panic("expected trader1 ausdc LONG open to execute")
	}
	if engine.ExecuteOrder(cross(cur), oUgnotMismatch, obsBtc110, obsGnotInit) {
		panic("C-2: expected mismatched ugnot LONG open to auto-cancel")
	}
	if engine.ExecuteOrder(cross(cur), oHuge, obsBtc110, "") {
		panic("C-1: expected boundary huge order to auto-cancel instead of overflowing")
	}
	p1Init, ok := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if !ok || p1Init.CollateralDenom != "ausdc" || p1Init.SizeUSD != 10_000*fp.UsdScale {
		panic("C-1/C-2: trader1 position corrupted after rejected add-ons")
	}
	if !engine.ExecuteOrder(cross(cur), oShort2, obsBtc110, "") {
		panic("expected trader2 SHORT open to execute")
	}

	// C-2 (ReduceOnly): stale ausdc reduce-only LIMIT close must auto-cancel (not run with gnotPrice==0 and seize ugnot margin)
	// in both ExecuteOrder and ExecuteOrderBatch after trader3 closes ausdc LONG and reopens ugnot LONG.
	setCtx(trader3, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oT3AusdcOpen := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 500*fp.TokenScale, 1_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oT3AusdcOpen, obsBtc110, "") {
		panic("C-2 ReduceOnly setup: expected trader3 ausdc LONG open")
	}
	setCtx(trader3, 102, 1700000110, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oStaleSingle := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "LIMIT", true, "ausdc", 0, 500*fp.UsdScale, 48_000*fp.PriceScale, 47_000*fp.PriceScale)
	setCtx(trader3, 102, 1700000110, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oStaleBatch := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "LIMIT", true, "ausdc", 0, 500*fp.UsdScale, 48_000*fp.PriceScale, 47_000*fp.PriceScale)
	setCtx(trader3, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oT3AusdcClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 1_000*fp.UsdScale, 0, 48_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oT3AusdcClose, obsBtc110, "") {
		panic("C-2 ReduceOnly setup: expected trader3 ausdc LONG close")
	}
	setCtx(trader3, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_001_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_001_200_000}})
	oT3UgnotOpen := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oT3UgnotOpen, obsBtc110, obsGnotInit) {
		panic("C-2 ReduceOnly setup: expected trader3 ugnot LONG open")
	}
	p3Before, ok := engine.GetPosition(trader3, "BTC-USD", "LONG")
	if !ok || p3Before.CollateralDenom != "ugnot" {
		panic("C-2 ReduceOnly setup: expected trader3 ugnot LONG position")
	}
	treasBefore := lp_vault.TreasuryUgnot()
	setCtx(keeper, 103, 1700000112, nil)
	if engine.ExecuteOrder(cross(cur), oStaleSingle, obsBtc110, "") {
		panic("C-2 ReduceOnly: expected stale ausdc LIMIT close to auto-cancel on ugnot position")
	}
	if _, exists := engine.GetOrder(oStaleSingle); exists {
		panic("C-2 ReduceOnly: expected oStaleSingle removed after auto-cancel")
	}
	execStale, skipStale := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(oStaleBatch, 10), obsBtc110, "")
	if execStale != 0 || skipStale != 1 {
		panic("C-2 ReduceOnly batch: expected 0 executed, 1 skipped")
	}
	if _, exists := engine.GetOrder(oStaleBatch); exists {
		panic("C-2 ReduceOnly batch: expected oStaleBatch removed after auto-cancel")
	}
	p3After, ok := engine.GetPosition(trader3, "BTC-USD", "LONG")
	if !ok || p3After.CollateralDenom != "ugnot" || p3After.CollateralAmt != p3Before.CollateralAmt || lp_vault.TreasuryUgnot() != treasBefore {
		panic("C-2 ReduceOnly: trader3 ugnot position altered or seized")
	}
	// Close trader3 ugnot LONG so subsequent checks start with clean book
	setCtx(trader3, 102, 1700000109, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oT3UgnotClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ugnot", 0, 100*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 103, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oT3UgnotClose, obsBtc110, obsGnotInit) {
		panic("C-2 ReduceOnly cleanup: expected trader3 ugnot close")
	}

	// M-2 & C-4: reduce-only LIMIT SHORT (trigger $49,500) must wait MinDelayBlocks, must NOT trigger at $50k, and MUST trigger at $49k (obsBtc120)
	setCtx(trader2, 102, 1700000110, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oLimCloseShort := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "LIMIT", true, "ausdc", 0, 5_000*fp.UsdScale, 49_500*fp.PriceScale, 50_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	assertPanicsContains("C-4 conditional same-block settle", "min block delay", func() {
		engine.ExecuteOrder(cross(cur), oLimCloseShort, obsBtc110, "")
	})
	setCtx(keeper, 103, 1700000112, nil)
	assertPanicsContains("M-2 reduce-only LIMIT SHORT above trigger", "trigger price not met", func() {
		engine.ExecuteOrder(cross(cur), oLimCloseShort, obsBtc110, "")
	})
	setCtx(keeper, 104, 1700000122, nil)
	if !engine.ExecuteOrder(cross(cur), oLimCloseShort, obsBtc120, "") {
		panic("M-2: expected reduce-only LIMIT SHORT to fill at $49,000 <= $49,500")
	}

	// C-4: VerifyLatestOrNewer rejects replaying older obsBtc110 (ts=111) once obsBtc120 (ts=121) is committed
	setCtx(trader1, 104, 1700000122, nil)
	assertPanicsContains("C-4 RemoveMargin past-tick replay", "outside allowed age or commit bounds", func() {
		engine.RemoveMargin(cross(cur), "BTC-USD", "LONG", 10*fp.TokenScale, obsBtc110, "")
	})

	// M-2: reduce-only LIMIT LONG (trigger $52,000) must NOT trigger at $49k and MUST trigger at $52.5k (obsBtc200)
	setCtx(trader1, 104, 1700000120, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oLimCloseLong := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "LIMIT", true, "ausdc", 0, 1_000*fp.UsdScale, 52_000*fp.PriceScale, 51_000*fp.PriceScale)
	setCtx(keeper, 105, 1700000122, nil)
	assertPanicsContains("M-2 reduce-only LIMIT LONG below trigger", "trigger price not met", func() {
		engine.ExecuteOrder(cross(cur), oLimCloseLong, obsBtc120, "")
	})
	setCtx(keeper, 106, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), oLimCloseLong, obsBtc200, "") {
		panic("M-2: expected reduce-only LIMIT LONG to fill at $52,500 >= $52,000")
	}

	// H-6: pause blocks SettleFunding, RemoveMargin, Liquidate, LiquidateBatch
	setCtx(admin, 106, 1700000202, nil)
	engine.SetPaused(cross(cur), true)
	setCtx(keeper, 106, 1700000202, nil)
	assertPanicsContains("H-6 SettleFunding paused", "paused", func() {
		engine.SettleFunding(cross(cur), "BTC-USD")
	})
	assertPanicsContains("H-6 Liquidate paused", "paused", func() {
		engine.Liquidate(cross(cur), trader1, "BTC-USD", "LONG", obsBtc200, "")
	})
	assertPanicsContains("H-6 LiquidateBatch paused", "paused", func() {
		engine.LiquidateBatch(cross(cur), "BTC-USD", trader1.String()+":LONG", obsBtc200, "")
	})
	setCtx(trader1, 106, 1700000202, nil)
	assertPanicsContains("H-6 RemoveMargin paused", "paused", func() {
		engine.RemoveMargin(cross(cur), "BTC-USD", "LONG", 10*fp.TokenScale, obsBtc200, "")
	})
	setCtx(admin, 106, 1700000202, nil)
	engine.SetPaused(cross(cur), false)

	// C-3: partial close after +3600s settles ONLY the closed slice's funding/borrow and preserves EntryFundingCum / EntryBorrowCum
	p1Pre, _ := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if p1Pre.EntryFundingCum.Cmp(p1Init.EntryFundingCum) != 0 || p1Pre.EntryBorrowCum.Cmp(p1Init.EntryBorrowCum) != 0 {
		panic("C-3: earlier partial close altered EntryFundingCum or EntryBorrowCum")
	}
	balBeforePart := ausdc.BalanceOf(trader1)
	setCtx(trader1, 107, 1700003795, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPart := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 1_800*fp.UsdScale, 0, 50_000*fp.PriceScale) // 20% of $9,000
	setCtx(keeper, 108, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oPart, obsBtc3800, "") {
		panic("C-3: expected 20% partial close to execute")
	}
	p1Post, ok := engine.GetPosition(trader1, "BTC-USD", "LONG")
	if !ok || p1Post.SizeUSD != 7_200*fp.UsdScale {
		panic("C-3: expected $7,200 remaining size after 20% partial close")
	}
	if p1Post.EntryFundingCum.Cmp(p1Pre.EntryFundingCum) != 0 || p1Post.EntryBorrowCum.Cmp(p1Pre.EntryBorrowCum) != 0 {
		panic("C-3: partial close must leave EntryFundingCum and EntryBorrowCum unchanged")
	}
	_, stPost, _ := engine.GetMarket("BTC-USD")
	if !stPost.CumFundingLong.IsPos() || stPost.CumBorrowLong.IsZero() {
		panic("C-3: expected non-zero accrued funding and borrow after +3600s")
	}
	fullBorrow, _ := math.BorrowOwedUSD(p1Pre.SizeUSD, stPost.CumBorrowLong, p1Pre.EntryBorrowCum)
	sliceBorrow, _ := math.BorrowOwedUSD(1_800*fp.UsdScale, stPost.CumBorrowLong, p1Pre.EntryBorrowCum)
	if fullBorrow <= sliceBorrow*4 {
		panic("C-3: sanity check failed on full vs slice borrow accrual")
	}
	if ausdc.BalanceOf(trader1) <= balBeforePart {
		panic("C-3: expected positive payout on profitable partial close")
	}

	// C-3 dust escalation: closing $7,150 of $7,200 leaves $50 < $100 MinOrderSizeUSD -> escalates to full close
	setCtx(trader1, 108, 1700003796, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oDust := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 7_150*fp.UsdScale, 0, 50_000*fp.PriceScale)
	setCtx(keeper, 109, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oDust, obsBtc3800, "") {
		panic("C-3: expected dust partial close to escalate and execute")
	}
	if _, stillOpen := engine.GetPosition(trader1, "BTC-USD", "LONG"); stillOpen {
		panic("C-3: expected remaining size below MinOrderSizeUSD to escalate to full close")
	}

	// M-8a: solvency snapshot detects insolvency when netTraderUPnLUSD exceeds LP pool equity
	poolUSD, _ := fp.Tokens6ToUsd8(lp_vault.LPPoolAusdc())
	snapInsolv := lp_vault.GetSolvencySnapshot(types_v2.I128FromUint64(poolUSD+50_000*fp.UsdScale), 4_000_000)
	if snapInsolv.BackingRatioBps >= fp.BpsScale {
		panic("M-8a: expected backing ratio < 10000 bps when trader uPnL exceeds LP pool, got " + strconv.FormatUint(snapInsolv.BackingRatioBps, 10))
	}
	snapBadDebt := lp_vault.GetSolvencySnapshot(types_v2.I128FromUint64(500_000*fp.UsdScale).Negate(), 4_000_000)
	if snapBadDebt.PoolEquityUSD != poolUSD {
		panic("M-8a: expected negative uPnL credit capped at traderMarginsUSD (0), got " + strconv.FormatUint(snapBadDebt.PoolEquityUSD, 10))
	}

	// L-4: CreateOrder (without explicit feeMode) can place reduce-only close on PNL_SHARE position
	setCtx(trader2, 109, 1700003797, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPsOpen := engine.CreateOrderWithFeeMode(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 55_000*fp.PriceScale, "PNL_SHARE")
	setCtx(keeper, 110, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oPsOpen, obsBtc3800, "") {
		panic("L-4: expected PNL_SHARE open to execute")
	}
	setCtx(trader2, 110, 1700003798, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oPsClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 50_000*fp.PriceScale)
	setCtx(keeper, 111, 1700003802, nil)
	if !engine.ExecuteOrder(cross(cur), oPsClose, obsBtc3800, "") {
		panic("L-4: expected CreateOrder reduceOnly=true to close PNL_SHARE position")
	}

	if err := lp_vault.CheckInvariants(); err != nil {
		panic("final invariant check failed: " + err.Error())
	}
	println("ALL SECURITY REGRESSION TESTS PASSED")
}

// Output:
// ALL SECURITY REGRESSION TESTS PASSED
