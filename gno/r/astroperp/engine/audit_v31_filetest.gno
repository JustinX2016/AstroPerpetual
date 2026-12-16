// PKGPATH: gno.land/r/astroperp/auditv31caller
package auditv31caller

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

	obsBtcInit = "5000000000000,1700000100,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,17c956144affbac309e982445afcc343407103703bffbcba4c995607eb85afeb10e4e9ce4054b5ea6af4db0013232c51a7944fee206127dd8496bebec9791b09;5000000000000,1700000101,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,a27aba08f35a7e312e9a28d72802adf8e4a80e1016e0b6cd0e7da2abc5c7ffeb6efe46aecd292b2fc89147884b50ab26ba722e1398699bc6f0fb54a9f293dc00;5000000000000,1700000102,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,5aadcb93d0440a4260b5dafd7b61e461304556322e63576e68a05f3253c3f379db45827efbcfa3675a4955ab15ce0af4a958cb7c5397123a9d7c9763e29c2b0e"
	obsBtc110  = "5000000000000,1700000110,a4d3b150b43b390f02fde077d9eb4654aed23003596c099cdcffd7036bb8b4a5,8af47c4a97a9b2b9971d032053e865593d740570e9e2a3a6f079c799f5964994f6d78ee7a5b3819937b0f15d35902a3ce5c9427a160b6ad595f8c2a3d10cd40e;5000000000000,1700000111,8b4780cda57a35061043f9f56b4a61a39c7dd5327ace9a14e45fbae7d4c5ee16,105a52a8423c7f5c26e443f8f88eae1d8342ea6ed7cf7e8b3670af3f0ef877f1904125335c166446b47c1f02358fb62c8edf00989f142e2e5af530f29cf62107;5000000000000,1700000112,cf046d835b73c83fea00cd26410a0ffadeb637bcc87ad7fa536a79bbcc5a23ed,7432d4196a33fd37c1961feaf015179965608a56b6954b0a91e3fa2c362200be70bf99ed700d879c95fbaa20afbcd4d12216390bc08fc1c19db27dcffa78920d"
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

func main(cur realm) {
	admin := engine.Admin()
	engineAddr := chain.PackageAddress("gno.land/r/astroperp/engine")
	vaultAddr := chain.PackageAddress("gno.land/r/astroperp/lp_vault")

	lp := chain.PackageAddress("gno.land/r/test/v31_lp")
	t1 := chain.PackageAddress("gno.land/r/test/v31_t1")
	keeper := chain.PackageAddress("gno.land/r/test/v31_keeper")

	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 600, 5000, 5000, 300, 600, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 600, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 45,
	)

	// 1. First-depositor minimum & AdminBurn disabled when faucet is off
	ausdc.AdminMint(cross(cur), lp, 20_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), t1, 50_000*int64(fp.TokenScale))
	ausdc.SetFaucetConfig(cross(cur), 10_000*int64(fp.TokenScale), 3600, false)
	assertPanicsContains("AdminBurn blocked on non-admin when faucet off", "faucet", func() {
		ausdc.AdminBurn(cross(cur), lp, 100)
	})

	setCtx(lp, 100, 1700000105, nil)
	ausdc.Approve(cross(cur), vaultAddr, 20_000*int64(fp.TokenScale))
	assertPanicsContains("first deposit below 1 aUSDC rejected", "minimum", func() {
		engine.DepositLP(cross(cur), 1_000, "")
	})
	shares := engine.DepositLP(cross(cur), 10_000*fp.TokenScale, "")
	if shares != 10_000*fp.TokenScale-lp_vault.DeadLPShares {
		panic("unexpected initial shares after dead burn: " + strconv.FormatUint(shares, 10))
	}

	// 2. Single-order net skew utilization cap enforcement (80% of $10k pool = $8,000 max net skew)
	setCtx(t1, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	ausdc.Approve(cross(cur), vaultAddr, 10_000*int64(fp.TokenScale))
	oOverUtil := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 9_000*fp.UsdScale, 0, 55_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	if engine.ExecuteOrder(cross(cur), oOverUtil, obsBtc110, "") {
		panic("expected $9k single-order net skew on $10k pool (80% max util = $8k) to auto-cancel instead of bypassing cap")
	}

	// $7,500 single-order fits cleanly under $8,000 cap
	setCtx(t1, 101, 1700000109, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	oOkUtil := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 7_500*fp.UsdScale, 0, 55_000*fp.PriceScale)
	setCtx(keeper, 102, 1700000112, nil)
	if !engine.ExecuteOrder(cross(cur), oOkUtil, obsBtc110, "") {
		panic("expected $7.5k single-order under 80% cap to succeed")
	}

	// 3. Solvency JSON includes new v3.1 liability breakdown fields (while obsBtc110 is fresh)
	solv := engine.ExportSolvencyStatelessJSON("BTC/USD|" + obsBtc110)
	for _, needle := range []string{`"total_liabilities_usd":`, `"senior_pool_usd":`, `"junior_pool_usd":`, `"unpaid_claims_usd":`} {
		if !strings.Contains(solv, needle) {
			panic("missing " + needle + " in solvency JSON: " + solv)
		}
	}

	// 4. Cooldown upper cap & Vault Admin Timelock enforcement
	setCtx(admin, 105, 1700000120, nil)
	assertPanicsContains("cooldown > 7 days rejected", "invalid configuration", func() {
		lp_vault.SetRiskParams(cross(cur), 8000, lp_vault.MaxWithdrawCooldownSec+1, 20, 8500, 50, 1500, 2500)
	})
	lp_vault.SetTimelockDelay(cross(cur), 3600)
	assertPanicsContains("direct SetRiskParams blocked when timelock > 0", "timelock", func() {
		lp_vault.SetRiskParams(cross(cur), 7500, 900, 20, 8500, 50, 1500, 2500)
	})
	propID := lp_vault.ProposeRiskParams(cross(cur), 7500, 900, 20, 8500, 50, 1500, 2500)
	assertPanicsContains("ExecuteRiskParams before delay rejected", "timelock", func() {
		lp_vault.ExecuteRiskParams(cross(cur), propID)
	})
	setCtx(admin, 106, 1700003721, nil)
	lp_vault.ExecuteRiskParams(cross(cur), propID)
	if lp_vault.MaxUtilizationBps() != 7500 {
		panic("expected timelocked MaxUtilizationBps == 7500")
	}

	if err := lp_vault.CheckInvariants(); err != nil {
		panic("vault invariant failed: " + err.Error())
	}
	println("ALL V3.1 AUDIT REGRESSION TESTS PASSED")
}

// Output:
// ALL V3.1 AUDIT REGRESSION TESTS PASSED
