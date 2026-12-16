// PKGPATH: gno.land/r/astroperp/enginecaller
package enginecaller

import (
	"chain"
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

	obsBtcInit        = "5000000000000,1700000100,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,815c2353a5ce18fd807c601bb17b364869069355ef502b79cb617061186f44983333f7917db0ea2221195670da7dc7e21596d63d64860604f8ae1d8989f86004;5000000000000,1700000101,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,e2f9d677af39d7fd55a066bdb7c1aa0c933a8280567b081a3fa93428b21bcb0f667bf14b5f9d549aed981363269e2ddf69dc4a04b11a50745281b8cf9023230a;5000000000000,1700000102,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,74f06287451adae817309163ef0fcca749b9ebcf57de5f11f60939ad7b15137c055a45c16968957081f349251f7dc837121919aaa2c15eaabf48c27da497de01"
	obsGnotInit       = "4000000,1700000100,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,ab99325e0fd45857d28bad8ee0e6475610035ed9ce66464e8ffe524d1496dd04b41870a95bfbf2322da2d97aad2234263230abb7228c9204de1facbd40016d05;4000000,1700000101,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,fd4392111bfc6d10110f391c2dcd49f3551fde25b0a15fc2a43b9a3019ee0deb495c3988c230796eae4530aeafd3f26f012345306dc32ecb8b7750b0996f6902;4000000,1700000102,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,e7384715078a2940717b0826efb22841a02cb10584f5613a61272ceea434499e8bc5739ac77a3d55aed48c3d7c4fb8ae4bc8080409ed362c534227dc6c82ca04"
	obsBtc110         = "5000000000000,1700000110,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,2826011a3ea3426b8e52c524c79dd8021a9623248bcc3edbabf8534a15b008e4c92b9faa77fe0dc953cc4e3fcd1880ec4f796451797a63549bfc269728125d00;5000000000000,1700000111,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,1d35e3ec4f25b387e32f0a9942a3e4d3eb0294ede282c0fdf9a6c42a1a99fdf4d1c154ef17e875b5cd087a71b3a6438c16355cb4a45a6089bd6383c17c61bb0b;5000000000000,1700000112,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6c4a7f82f876943945f1936f5fab4cd60adc1cd2329bbcaca401e9a5a670e51d981250f92158ab0475bfdc49b934fb8f8dbd058fc34521a6abd1346fb8fc590b"
	obsBtcSpikeReplay = "6500000000000,1700000105,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,4adfa3055fe10eccb0653bfe00e7756052f2d6d5b5a7c411ec059401f9cd4154d3a9cc97fe99a140f75c17c01350117dde4162f05c7d31d3e8b818eebec3a00d;6500000000000,1700000106,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,64406f4945299f2ccf3d6c09f43df157a3a0f25d18fb6e13d14e7dc1b3fccc9953c9e54aa71a2c94398f602d0235dd3c5be4c110578d7c4eb75fc9ae6570fe00;6500000000000,1700000107,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,feb37ef636d1e765d0a69a6008b33391dea121a9e6e6bb103f209a482f9a8c2061b108478b3901dc2353258b01f0f25e5fff1c076ffe066112e4ec5b7e232800"
	obsBtc120         = "4900000000000,1700000120,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,86a3241da616cd73506e48bdc38d6868d438708205969e59bdcc4ad350d037641c32c438acc8b6fbcce1fa95483b15c5fde30278c2407dd869c853fb9b3e1b0b;4900000000000,1700000121,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,b7405ca945df3b1cff038fe7962af4d9eab8e946b3cbd95cb9478a5abfa976143b830fe27e051fd9b7fe57f5c00e481aae2910abb9da5c4cadf5ea19b1d9010f;4900000000000,1700000122,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,296c0db34c16b9a27848af25a8271b6f2781a43107ce3c965231cc26d94a48785c781a61de9c5a2c01860bd353c73b9470004ef16b9334c3d8719a61c5235902"
	obsBtc200         = "5250000000000,1700000200,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,869e52d20ddd4aad07ea17185e11bf8a4001d951575fce10ed6d908bf9817b6f85f7b5031746de681d2345d120b91900492ceb04f25e4437569e3eca2fa82c01;5250000000000,1700000201,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,78db2c56c3e4c98d6f1c18440d0d4998663ec799aac9fecc6553da6242356d4b070605a1b7b1210b80a835457c658ecc95c3197dd9f7eff1083e230a0df8050b;5250000000000,1700000202,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,6303ec2615695035fb19188723900824bb9b1a939fdc0ae390a28fac0225f32643730c901267eb663dcf6fdd97cc21c24ac32e418d16f559edf547558b1c3900"
	obsBtc3800        = "5250000000000,1700003800,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,8e12eaa82e941e04681f27a90bfee2475425815a2130b4c608bbc8df3c6e28ee715f8b3c58c7c28c7b1bf91889d58a2d65e9cef6c43c518f80247757d8782104;5250000000000,1700003801,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,9a3a9754d0c03ddeef00d1cc58624ebe645616ff5139bdf0ee4e5984d0ec5feb1651ced8c1994e5cc8340d3b8e2f12f50c7cce6614403245148137e55b91d90e;5250000000000,1700003802,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,f2e86e170334e5d1e4fc5aa8da24e45edf046fb8eba0b6ae40db4ee821fed8d3c8294d5bb03658abb042490488fecc675956f99aeca91db969ff6669ac5f7c0a"
	obsBtc3900        = "4550000000000,1700003900,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,864085ffcf62f392749532d09c0d5f4031b77673c02eb6fc526cdf4f5a1297d92547cfe7ff5653fda15d3f543c0a23db7fe4e569433070aaf6530c3078217704;4550000000000,1700003901,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,f19845485ef923685fa02b6bf0e86ea95c6c01f65989c7726eb4490658cf29aaf7f9a21b9e48c90664677451dfcec4d5db87c85a10fe21443bd1715919f24a02;4550000000000,1700003902,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,0b457b2003a3fc5ae65116b1c62dd0e8551c2e8367e32ec07b6c6a59963b6e833fb87126a0f151bc1afe2b6c55d343a0e8c91f97ef44ee4794e7a7f04753f90a"
	obsBtc4000        = "4150000000000,1700004000,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,d14c19f55ae6e32a3c6d7e027798afdc6004ae733885e5a95029015974842bc987eba8b4374ae9300f0089c8a452724c50ccd6b4b7cfcc3defea7b656204640b;4150000000000,1700004001,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,2c0de2e3c67862ccd4b60969cbe5e4d61f9b1bf946c9acd6e7cf885c6c4cb226b509d578e9d2cd34d5c2eee955cdcd511a6ea2b180d064f1f50d55191678e304;4150000000000,1700004002,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,8654c77e1d9f689e9e9b830e7c3ac98356c458b31a1ba1340598d191456ce260bebbe095d0bdccf4b6d4fa2c74475b71d51f17971ce4604c4e4b6300ab2e050a"
	obsGnot4010       = "4000000,1700004010,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,a88216837a610ce23db8427701d25fa6f721a00fec9b9f0816fb8c270493d58ac55b744be3990befa39a811d559de7438275849957c2dd674333e93e1a64d80d;4000000,1700004011,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,98560e146a453afb12c6be46d7e9b2ee028ece39f1cd17b96f672d80fa6a5e69b195dc2df45a6aea114eb3c336d32599c99653e8cdecf24d9038859aa2037f0a;4000000,1700004012,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,dc726518c796c88b854580977d1515bb4a9c28265d4c3c8fedda51639f57271ff4844430766ad901697ac58738aecaa1acb927b4078c66f0fcb0c36afe04ea0d"
	obsGnot4020       = "3700000,1700004020,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,adacd6457ec959a0b667a1098c071e72512afc391ab1439ca2839a46ab0175e31b52d5aff84f795880be0f3a84b4cf83b59c79d1d58d6d9ace49e13ac671160e;3700000,1700004021,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,0c46393db98c6629e54cfb3cdda991c6f811967556438f5bb2bec3ff05644dcd1c00b41cb2255ac91156f7b50d388716bcd4dd48456a9352cff5249527228c0b;3700000,1700004022,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,3f38ead0f15b2ff250dfddfb1927288f6dc255ad41f5f5c3e97c0bd4a5f039712c6587c17d886032267ff1197f32695c09543dbbf12c61c9725551834c275804"
	obsGnot4030       = "3700000,1700004030,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,f6997917c7e5cad734312745ae6c26a679efc74c53356d41a37e1f81f91a2a08a8de248c2a62554043fd2d848c5528091ce576bf9e73f3f1d1a3777d9e11bc04;3700000,1700004031,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,860290c5138bcd2ac7e042b033d07720a2105a1439a5b3fd1d05f94612375043425f7b846010c7d61d8275c9da80e289a95feb2699976938328f8ed79d29a601;3700000,1700004032,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,c0542c77e630d65dd87e91b03f6486e6549f9091c2b80df8c2505f40bc51d8c50a35a6be0996c38b5e174b886f4890c72089116017cad14b0423e0216157ad0f"
	obsGnot4050       = "4050000,1700004050,952be0d1eb247f2eb231adbd705dda45026eab3bdadb9ae95c2caed5af8e38dd,93af110af708f03cd89691abcec199473b09852edd0e78aa6932c3235d2fe64356ff6c27339764a1f1673ef79caae382c32eb5a23d0beae7a37c750aa51eca0f;4050000,1700004051,f10a368264284a88eb120991a244d15752032c9cde47ab8cbcc3121bc5f41e89,6bee2efba2c99e7474fc7dcc04d8ee3d4c0b9fa5a9a8ca3d75cdc49d3473696a56ac2276b61f05fc8eb5ef738cd9804f30473ac776696957e1d122347a846d0d;4050000,1700004052,dd51b4f959b1aac84bb9173142a8710632284073797ce6fd464b3c6191f2e57d,c6d341d88a093302c2b6fd5c665d345724e51f64fabdcd87c7dacdcca1ab3c29086b4964588ea59d5052018403fae5f54d729d706849059f428ac47f3c124c03"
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

	lp := chain.PackageAddress("gno.land/r/test/lp")
	lp2 := chain.PackageAddress("gno.land/r/test/lp2")
	trader1 := chain.PackageAddress("gno.land/r/test/trader1")
	trader2 := chain.PackageAddress("gno.land/r/test/trader2")
	keeper := chain.PackageAddress("gno.land/r/test/keeper")

	// 0. Bootstrap oracle_v2 & AstroPerp realms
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
		50_000_000*fp.UsdScale, 10_000, 3_000,
		400_000*fp.UsdScale, 400_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
	)
	engine.RegisterMarket(
		cross(cur), "GNOT-USD", "GNOT/USD",
		50_000, 800, 10, 150,
		1_000_000*fp.UsdScale, 20_000, 5_000,
		100_000*fp.UsdScale, 100_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 180,
	)

	// 1. Faucet + LP Seed + ALP Cooldown + Cooldown Propagation on ALP Transfer
	ausdc.AdminMint(cross(cur), lp, 200_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), trader1, 50_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), trader2, 50_000*int64(fp.TokenScale))

	setCtx(trader1, 100, 1700000105, nil)
	dripped := ausdc.Faucet(cross(cur))
	if dripped != ausdc.DefaultFaucetAmount {
		panic("unexpected faucet amount")
	}
	assertPanics("faucet cooldown", func() {
		ausdc.Faucet(cross(cur))
	})

	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	shares := engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	if shares != 100_000*fp.TokenScale-lp_vault.DeadLPShares {
		panic("expected 1:1 initial ALP mint minus DeadLPShares")
	}
	lp_vault.SeedInsurance(cross(cur), 5_000*fp.TokenScale)

	// ALP cooldown blocks both withdrawal and transfer while active (without mutating recipient timestamp)
	assertPanics("alp withdraw cooldown", func() {
		engine.WithdrawLP(cross(cur), 1_000*fp.TokenScale, 0, "")
	})
	assertPanics("alp transfer blocked during cooldown", func() {
		lp_vault.Transfer(cross(cur), lp2, int64(1_000*fp.TokenScale))
	})
	if lp_vault.LastDepositTime(lp2) != 0 {
		panic("expected rejected transfer not to mutate recipient deposit time")
	}
	assertInvariants("after step 1")

	// 2. Commit 2 Market orders + anti-free-option + same-block reject
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	o1 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(trader2, 101, 1700000107, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	ausdc.Approve(cross(cur), vaultAddr, 50_000*int64(fp.TokenScale))
	o2 := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 20_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	_ = o2

	// Same-block settle & early cancel MUST fail
	assertPanics("same-block settle", func() {
		engine.ExecuteOrder(cross(cur), o1, obsBtc110, "")
	})
	setCtx(trader1, 102, 1700000112, nil)
	assertPanics("free-option early cancel", func() {
		engine.CancelOrder(cross(cur), o1)
	})

	// 3. Batch settle both Market orders with 1 oracle verification + RoundID == 0 deviation spike test
	setCtx(keeper, 102, 1700000112, nil)
	execCnt, skipCnt := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", "1,2", obsBtc110, "")
	if execCnt != 2 || skipCnt != 0 {
		panic("expected ExecuteOrderBatch 2 executed, 0 skipped")
	}

	// Now latest BTC/USD is at ts=1700000111, price=$50,000.
	// Submit obsBtcSpikeReplay (ts=1700000106 < 1700000111, price=$65,000 = +30% > 10% dev cap).
	// oracle_v2 returns RoundID==0 on replay, so oracle_adapter MUST reject the +30% spike!
	assertPanics("RoundID==0 replay deviation guard", func() {
		oracle_adapter.VerifyAndFetch(cross(cur), "BTC/USD", obsBtcSpikeReplay, 0, 0, 60)
	})
	assertInvariants("after step 3")

	// 4. Slippage auto-cancel still pays keeper execFeeUgnot + Limit / TP / SL lifecycle
	setCtx(trader1, 103, 1700000115, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	// LONG with tight acceptablePrice $48,000 while oracle is $49,000 -> auto-cancels & pays keeper
	oBadSlip := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 500*fp.TokenScale, 2_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	// Conditional TP on trader1 LONG ($52,000) & LIMIT SHORT for trader2 ($52,000) & SL for trader1 ($47,000)
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oTP := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "TP", true, "ausdc", 0, 5_000*fp.UsdScale, 52_000*fp.PriceScale, 51_500*fp.PriceScale)
	setCtx(trader2, 103, 1700000116, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oLimitShort := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "LIMIT", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 52_000*fp.PriceScale, 51_500*fp.PriceScale)
	_ = oLimitShort

	setCtx(keeper, 104, 1700000122, nil)
	okSlip := engine.ExecuteOrder(cross(cur), oBadSlip, obsBtc120, "")
	if okSlip {
		panic("expected unfavorable slippage MARKET order to auto-cancel")
	}

	// Trader1 creates & early-cancels a LIMIT SL order
	setCtx(trader1, 104, 1700000123, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oSLCancel := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "SL", true, "ausdc", 0, 5_000*fp.UsdScale, 47_000*fp.PriceScale, 46_000*fp.PriceScale)
	engine.CancelOrder(cross(cur), oSLCancel)

	// Price rises to $52,500 at t=1700000200 -> TP & Limit Short trigger!
	setCtx(keeper, 105, 1700000202, nil)
	if !engine.ExecuteOrder(cross(cur), oTP, obsBtc200, "") {
		panic("expected TP order to execute")
	}
	if !engine.ExecuteOrder(cross(cur), oLimitShort, obsBtc200, "") {
		panic("expected LIMIT SHORT order to execute")
	}
	assertInvariants("after step 4")

	// 5. Funding & borrow accrual over 1h + AddMargin / RemoveMargin
	setCtx(trader1, 106, 1700003802, nil)
	engine.AddMargin(cross(cur), "BTC-USD", "LONG", 200*fp.TokenScale)
	engine.RemoveMargin(cross(cur), "BTC-USD", "LONG", 400*fp.TokenScale, obsBtc3800, "")
	assertPanics("remove margin past initial leverage", func() {
		engine.RemoveMargin(cross(cur), "BTC-USD", "LONG", 200*fp.TokenScale, obsBtc3800, "")
	})

	// 6. Liquidation (trader1 LONG crashes at $45,500; trader2 LONG & SHORT cleanup)
	setCtx(keeper, 107, 1700003902, nil)
	engine.Liquidate(cross(cur), trader1, "BTC-USD", "LONG", obsBtc3900, "")

	// Drop further to $41,500 so trader2's 10x LONG liquidates cleanly too
	setCtx(keeper, 108, 1700004002, nil)
	liqCnt := engine.LiquidateBatch(cross(cur), "BTC-USD", trader2.String()+":LONG", obsBtc4000, "")
	if liqCnt != 1 {
		panic("expected trader2 LONG liquidated")
	}
	// Close trader2's remaining SHORT at $41,500 (profitable short!)
	setCtx(trader2, 108, 1700003995, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oCloseShort := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 5_000*fp.UsdScale, 0, 43_000*fp.PriceScale)
	setCtx(keeper, 109, 1700004002, nil)
	if !engine.ExecuteOrder(cross(cur), oCloseShort, obsBtc4000, "") {
		panic("expected BTC short close to succeed")
	}
	assertInvariants("after step 6")

	// 7. Native ugnot collateral + loss seized to treasuryUgnot + BuyTreasuryUgnot + profitable ugnot trade paying aUSDC
	setCtx(trader1, 111, 1700004005, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}}) // 1000 GNOT coll + 100 GNOT fee
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}})
	oGnotLoss := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 4_200_000)

	setCtx(keeper, 112, 1700004012, nil)
	if !engine.ExecuteOrder(cross(cur), oGnotLoss, obsGnot4010, "") {
		panic("expected ugnot long open")
	}

	// Price drops $0.04 -> $0.037 -> trader1 closes at loss -> seized into treasuryUgnot
	setCtx(trader1, 113, 1700004015, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGnotCloseLoss := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", true, "ugnot", 0, 100*fp.UsdScale, 0, 3_500_000)

	setCtx(keeper, 114, 1700004022, nil)
	if !engine.ExecuteOrder(cross(cur), oGnotCloseLoss, obsGnot4020, "") {
		panic("expected ugnot close loss")
	}
	if lp_vault.TreasuryUgnot() == 0 {
		panic("expected seized ugnot in treasuryUgnot")
	}

	// Rebalance: trader2 buys treasury ugnot with aUSDC at discount
	setCtx(trader2, 115, 1700004032, nil)
	gotUgnot := lp_vault.BuyTreasuryUgnot(cross(cur), 1*fp.TokenScale, 1, obsGnot4030)
	if gotUgnot == 0 {
		panic("expected BuyTreasuryUgnot to swap > 0 ugnot")
	}

	// Profitable ugnot trade: trader1 opens at $0.037 and closes at $0.0405 -> profit paid in aUSDC + ugnot margin returned
	setCtx(trader1, 116, 1700004025, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_100_000_000}})
	oGnotWinOpen := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", false, "ugnot", 1_000_000_000, 100*fp.UsdScale, 0, 4_200_000)

	setCtx(keeper, 117, 1700004032, nil)
	if !engine.ExecuteOrder(cross(cur), oGnotWinOpen, obsGnot4030, "") {
		panic("expected ugnot win open")
	}
	ausdcBeforeWin := ausdc.BalanceOf(trader1)
	setCtx(trader1, 118, 1700004045, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oGnotWinClose := engine.CreateOrder(cross(cur), "GNOT-USD", "LONG", "MARKET", true, "ugnot", 0, 100*fp.UsdScale, 0, 3_900_000)

	setCtx(keeper, 119, 1700004052, nil)
	if !engine.ExecuteOrder(cross(cur), oGnotWinClose, obsGnot4050, "") {
		panic("expected ugnot win close")
	}
	if ausdc.BalanceOf(trader1) <= ausdcBeforeWin {
		panic("expected ugnot profitable close to pay profit in aUSDC")
	}

	// Verify LP withdrawal after cooldown & clean state invariants
	setCtx(lp, 120, 1700005000, nil)
	outLP := engine.WithdrawLP(cross(cur), 10_000*fp.TokenScale, 0, "")
	if outLP == 0 {
		panic("expected non-zero ALP withdrawal")
	}

	if engine.PendingOrderCount() != 0 {
		panic("expected 0 pending orders")
	}
	if engine.OpenPositionCount() != 0 {
		panic("expected 0 open positions")
	}
	assertInvariants("final")
	println("ALL ASTROPERP E2E TESTS PASSED")
}

// Output:
// ALL ASTROPERP E2E TESTS PASSED
