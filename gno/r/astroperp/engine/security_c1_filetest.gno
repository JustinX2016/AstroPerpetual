// PKGPATH: gno.land/r/astroperp/secc1caller
package secc1caller

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/astroperp/fp"
	"gno.land/r/astroperp/engine"
	"gno.land/r/astroperp/lp_vault"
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

func main(cur realm) {
	admin := engine.Admin()
	trader1 := chain.PackageAddress("gno.land/r/test/secc1_t1")
	setCtx(admin, 100, 1700000105, nil)
	lp_vault.SetEngine(cross(cur), engine.SelfAddress())
	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		100*fp.UsdScale, 1, 6, 180,
	)
	// C-1: direct origin call with sizeDeltaUSD = ^uint64(0)/2 + 1 must panic with ErrInvalidOrder.
	setCtx(trader1, 101, 1700000106, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, (^uint64(0))/2+1, 0, 52_000*fp.PriceScale)
}

// Error:
// engine: invalid order parameters
