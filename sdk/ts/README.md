# `@astroperp/sdk`

Zero-runtime-dependency TypeScript client, 192-bit-safe fixed-point `BigInt` math helpers, and atomic multi-message Adena transaction builders for **AstroPerp v3.1** on **Gno.land Mainnet (`gnoland-1`)** and **Onyx Testnet (`onyx-1`)**.

---

## Installation & Build

```bash
npm install
npm run build
npm test
```

Targets Node.js 22+ and modern browsers (ESM + `.d.ts` declarations emitted under `dist/`).

---

## Quickstart

### Initialize Client (`Mainnet aUSDb` or `Onyx aUSDC`)

```ts
import {
  AstroPerpClient,
  MAINNET_PERP_PRESET,
  ONYX_PERP_PRESET,
  parseFixedBigInt,
} from "@astroperp/sdk";

// Gno.land Mainnet (gnoland-1, settled in Astro aUSD Beta / aUSDb)
const mainnet = AstroPerpClient.forMainnet();
// Alias: AstroPerpClient.forMainnetAusd()

// Onyx Testnet (onyx-1, settled in testnet aUSDC)
const onyx = AstroPerpClient.forOnyx();

const markets = await mainnet.getMarkets();
const vault = await mainnet.getVaultState("g1...");
const ticks = await mainnet.fetchLatestTicks(["BTC/USD", "ETH/USD", "GNOT/USD"]);
```

> **Collateral Identifier Note:** Both `MAINNET_PERP_PRESET` (`aUSDb` at `gno.land/r/nym-astro000/astrousd_beta/ausd`) and `ONYX_PERP_PRESET` (`aUSDC` at `gno.land/r/.../astroperp_v3/ausdc`) pass `"ausdc"` as the canonical `collateralDenom` argument to on-chain `engine` methods (`CreateOrder`, `CreateOrderWithFeeMode`, `AddMargin`).

---

## Read Queries (`vm/qeval` & AstroOracle Bolt)

| Method | Description |
| :--- | :--- |
| `getState()` | Fetches engine configuration, market count, RFQ state, LP queue state & protocol counters |
| `getMarkets()` | Lists all registered perpetual & ratio markets with OI, skew, funding/borrow & risk bounds |
| `getPositions(trader)` | Lists open isolated positions for a `g1...` address |
| `getPendingOrders(offset, limit)` | Paginates pending commit-reveal & conditional trigger orders |
| `getPendingLPRequests(offset, limit)` | Paginates pending 2-phase LP deposit/withdraw queue requests |
| `getRecentTrades(limit)` | Returns recent on-chain trade settlements and CoW/RFQ/soft-liq metadata |
| `getVaultState(trader?)` | Reads two-tranche (`sALP` / `ALP`) pool liquidity, insurance, `ugnot` caps & trader balances |
| `getVaultAddress()` | Resolves the live `lp_vault` realm address (`SelfAddress`) required for `Approve` calls |
| `getVaultInvariants()` | Queries `lp_vault.CheckInvariants()` directly on-chain |
| `getSolvencyStateless(packedBatchObs?)` | Queries `ExportSolvencyStatelessJSON` reserve & liability metrics |
| `getRFQMakerPubKey(maker)` / `getRFQMakerMinNonce(maker)` | Reads registered Ed25519 RFQ maker public keys & minimum replay nonce |
| `fetchLatestTicks(feeds?)` / `fetchTickAfter(feedID, afterTs, maxTs?)` | Fetches & validates AstroOracle v2 quorum-signed Bolt frames |

---

## Atomic Multi-Message Adena Builders

Every quote-collateral `Approve` message targets **`lpVaultAddress`** (not `engineRealm`), because `lp_vault` executes `TransferFrom`:

```ts
const lpVaultAddress = await mainnet.getVaultAddress();

// Open a BTC-USD LONG using Zero-Upfront PNL_SHARE fee mode
const msgs = mainnet.buildPlaceOrderWithFeeMode({
  caller: traderAddr,
  lpVaultAddress,
  marketID: "BTC-USD",
  side: "LONG",
  orderType: "MARKET",
  reduceOnly: false,
  collateralDenom: "ausdc", // targets aUSDb on Mainnet, aUSDC on Onyx
  collateralDelta: parseFixedBigInt("100", 6), // 100.00 aUSDb
  sizeDeltaUSD: parseFixedBigInt("1000", 8),   // $1,000 notional (10x)
  acceptablePrice: parseFixedBigInt("105000", 8),
  feeMode: "PNL_SHARE",
});
```

Available builders:
- **Trading:** `buildApproveAusdc`, `buildApproveAndCreateOrder`, `buildPlaceOrderWithFeeMode`, `buildCancelOrder`, `buildAddMargin`, `buildRemoveMargin`
- **Two-Tranche LP & 2-Phase Queue:** `buildApproveAndDepositLP`, `buildWithdrawLP`, `buildDepositLPTranche`, `buildWithdrawLPTranche`, `buildRequestLPDeposit`, `buildRequestLPWithdraw`, `buildCancelExpiredLPRequest`
- **Signed RFQ, Claims, Treasury & Testnet:** `buildFillRFQQuote`, `buildClaimUnpaidProfit`, `buildBuyTreasuryUgnot`, `buildFaucetCall`
- **CLI Generator:** `buildGnokeyCallCommand` (shell-escaped `gnokey maketx call ... -broadcast`)

---

## Fixed-Point Math Helpers (`src/math.ts`)

Exports `BigInt`-safe helpers aligned with `gno/p/astroperp/math`:
- `parseFixedBigInt`, `formatFixedBigInt`, `ceilDivBigInt`, `floorDivBigInt`
- `priceFromSkewRange`, `estimateExecutionPrice`, `computeRatioPrice`
- `estimatePositionEquity`, `evaluatePosition`, `estimateLiquidationPrice`, `computePnLShareCloseFee`
- `validateSendCoins`
