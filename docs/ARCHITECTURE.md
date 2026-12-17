# AstroPerp Technical Architecture

![AstroPerp Full-Stack Architecture](assets/astroperp-architecture.svg)

## 1. System Topology

AstroPerp v3.1 cleanly separates stateless fixed-point math and data structures (`gno/p/astroperp/*`), stateful custody and clearinghouse realms (`gno/r/astroperp/*`), external threshold oracle and stablecoin realms (`astrooracle/oracle_v2`, `astrousd_beta/ausd` on Mainnet), and untrusted off-chain automation (`offchain/*`):

```text
  [AstroOracle v2 Bolt / Pull Relayers]
                  │  packedBatch (Ed25519 M-of-N threshold sigs, decimals=8)
                  ▼
      +-----------------------+         +-------------------------+
      |   oracle_v2 (live)    | ◄────── | oracle_adapter (realm)  |
      |   VerifyBatch / Pull  |         | + RingTWAP / GnoSwap    |
      +-----------------------+         +-------------------------+
                                                      │
  [Traders / Keepers / RFQ Makers]                    ▼
        │   commit / CoW batch /         +-------------------------+
        └── FillRFQQuote / liquidate ──► |     engine (v3 realm)   |
                                         | Isolated Positions +    |
                                         | Commit-Reveal + CoW     |
                                         +-------------------------+
                                                      │
                                                      ▼
  [LPs (2-Phase LP Queue)]               +-------------------------+
        │   RequestLPDeposit /           |    lp_vault (v3 realm)  |
        └── RequestLPWithdraw ─────────► | sALP/ALP Tranches,      |
                                         | aUSDb/aUSDC + ugnot     |
                                         +-------------------------+
                                                      │
                                  Cross-realm grc20/v0 CallerTeller
                                                      ▼
                                         +-------------------------+
                                         | Mainnet: astrousd_beta  |
                                         |          /ausd (aUSDb)  |
                                         | Onyx:    ausdc          |
                                         +-------------------------+
```

---

## 2. On-Chain Pure Packages (`gno/p/astroperp/`)

On Mainnet (`gnoland-1`), `astroperp_v3` reuses the already-enabled immutable pure packages deployed under `gno.land/p/nym-astro000/astroperp_v2/*`:

| Package | File(s) | Responsibility |
| :--- | :--- | :--- |
| `fp` | `fp.gno` | Exact 128-bit (`U128`) and signed (`I128`) fixed-point primitives, 192-bit schoolbook division (`MulDivU128x64`, `MulDivI128x64FavorPool`), clamping, scaling, and pool-favorable rounding for `PoolEquity` conservation. |
| `ledger` | `ledger.gno` | Storage-efficient `avl.Tree`-backed GRC20 share ledger (`ALP` / `sALP`) enforcing balance-before-allowance deduction in `TransferFrom` and clean key removal on zero balances. |
| `types` | `types.gno` | Canonical `MarketConfig`, `MarketState`, `Position`, `Order`, `LPRequest`, `TradeRecord`, `SolvencySnapshot`, fee modes (`STANDARD`, `PNL_SHARE`), tranches (`JUNIOR`, `SENIOR`), and scaling constants (`PriceScale = 1e8`, `UsdScale = 1e8`, `TokenScale = 1e6`, `UgnotFactorBps = 8500`). |
| `math` | `math.gno` | Piecewise marginal skew impact (`priceFromSkewRange` / `ExecutionPrice`), batch clearing (`ComputeBatchClearing`), synthetic ratio math (`ComputeRatioPrice`), continuous funding & borrow accrual, isolated `PositionPnLUSD`, `O(1)` aggregate `NetTraderUPnL` delta updates, soft partial liquidation slicing (`ComputeSoftLiqSlice`), `PNL_SHARE` close fee math (`ComputePnLShareCloseFee`), and two-tranche allocation (`SplitTrancheWeighted`). |

---

## 3. On-Chain Realms (`gno/r/astroperp/`)

### Stablecoin Integration (`astrousd_beta/ausd` on Mainnet, `ausdc` on Onyx)
- **Mainnet (`gnoland-1`):** `lp_vault` holds and transfers **Astro aUSD Beta (`aUSDb`, 6 decimals)** from `gno.land/r/nym-astro000/astrousd_beta/ausd` (`g1lrrm0mpnc7q0s8vzmr0qere6j65c5u5nr00mcq`), minted via Astro aUSD's CDP engine (`https://stable.astroteam.site`), using the `StablecoinTeller` / `grc20/v0` `CallerTeller` cross-realm interface (`BalanceOf`, `Transfer`, `TransferFrom`).
- **Onyx Testnet (`onyx-1`):** Uses `gno.land/r/<namespace>/astroperp_v3/ausdc` with a rate-limited testnet `Faucet()` (`AdminBurn` is disabled on non-admin accounts whenever the faucet is off).
- **Wire Identifier Compatibility:** Across both environments, on-chain position/order methods accept `"ausdc"` as the quote collateral denomination identifier.

### `oracle_adapter`
- Wraps calls to live `gno.land/r/<OracleNamespace>/astrooracle/oracle_v2` (`VerifyBatchStateless`, `LatestPrice`). On Mainnet, `astroperp_v3` binds directly to the enabled `gno.land/r/nym-astro000/astroperp_v2/oracle_adapter`.
- Enforces configurable per-feed staleness limits (`maxAgeSec`, clamped to `60s` on Mainnet), deviation guards across `RoundID == 0` stateless pulls (`VerifyLatestOrNewer`), and optional ring-buffer TWAP or GnoSwap CLMM `TWAPReader` bounds checks.

### `lp_vault` (`vault.gno`, `tranche.gno`, `lp_escrow.gno`, `governance.gno`)
- Custodies trader margin, pending order deposits, protocol/insurance/rebate buckets, and Two-Tranche LP capital across **Senior (`sALP`)** and **Junior (`ALP`)** tranches in quote stablecoin (`aUSDb` / `aUSDC`) plus native `ugnot` (`OriginSend`).
- Computes mark-to-market pool equity with negative unrealized trader PnL capped by locked margin (`M8a`):
  $$\text{PoolEquityUSD} = \text{VaultStableUSD} + \text{CollateralDiscountedUgnotUSD} + \text{InsuranceBufferUSD} - \text{NetTraderUPnLUSD}$$
- **Two-Tranche Waterfall & Cushion:** Losses debit Junior (`ALP`) principal before Senior (`sALP`), recording recovery watermarks (`juniorPnLDeficitAusdc`, `seniorDeficitAusdc`). Subsequent LP trading gains repay Senior deficit 100% first, then Junior deficit 100%, before splitting net surplus by TVL-weighted weights (`0.50x` Senior fee weight, `0.30x` Senior PnL weight). Senior entry and Junior exits verify a minimum `20%` Junior cushion (`minJuniorRatioBps`) on mark-to-market equity.
- **Anti-Inflation & Cooldown Enforcement:** First LP deposit requires `>= 1,000,000` (`1.00`) units and burns `DeadLPShares = 1,000` to `DeadLPAddress`; `sweepEmptyTranches()` sweeps unowned residual dust; withdrawals enforce a `900s` (`15m`, max `7d`) cooldown and reject share transfers with `ErrCooldownActive` while cooldown is active.
- **Dual-Collateral Isolation & Unpaid Claim Queue:** Tracks `ugnotReserveAusdc` (`10,000 aUSDb` target on Mainnet) and per-market/global/treasury `ugnot` caps (`max_ugnot_oi_bps = 2000`, `max_treasury_ugnot = 250,000 GNOT`); routes acute stablecoin payouts exceeding liquid cash through a prioritized `unpaidClaimsAusdc` queue (`ClaimUnpaidProfit`); supports discounted `ugnot -> stablecoin` rebalances (`BuyTreasuryUgnot`, `RebalanceInsuranceUgnot`) with configurable vesting.
- **Governance:** Two-step `ProposeAdmin` / `AcceptAdmin`, Guardian `EmergencyPause`, and a Vault Timelock queue (`up to 7 days`) for risk/tranche parameter mutations (`ProposeRiskParams` -> `ExecuteRiskParams`).

### `engine` (`engine.gno`, `cow.gno`, `cow_guard.gno`, `ratio.gno`, `pnl_share.gno`, `skew_rebate.gno`, `soft_liq.gno`, `lp_queue.gno`, `rfq.gno`, `ugnot_risk.gno`, `query.gno`)
- **Commit-Reveal Market Orders & CoW Netting:**
  1. Traders invoke `CreateOrder` or `CreateOrderWithFeeMode` (approving `lp_vault` first for stablecoin margin and attaching `>= 1.20 GNOT` keeper execution bounty in `ugnot`).
  2. Orders unlock at `CommitHeight + MinDelayBlocks` and settle in `ExecuteOrder` / `ExecuteOrderBatch` strictly within `CommitTime + 1 .. CommitTime + MaxTickOffsetSec` (and before `CommitTime + MaxSettleWindowSec`).
  3. Within each batch, opposing buys and sells net via CoW clearing (`ComputeBatchClearing`), granting a `50%` CoW fee discount subject to `cow_guard.gno` anti-wash caps (`3600s` rolling window, `$250,000` cap, `30s`/`120s`/`120s` cooldowns; `PNL_SHARE` opens excluded from CoW fee discounts).
- **Ratio / Pair Perps (`ratio.gno`):** Registers synthetic cross markets (`ETH-BTC`, `GNOT-ATOM`, `BTC-GNOT`) deriving `basePrice / quotePrice` while checking `|baseTs - quoteTs| <= MaxLegSkewSec` (`3s` on Mainnet).
- **Conditional Orders (`LIMIT`, `TP`, `SL`):** Trigger against causally newer oracle ticks (`VerifyLatestOrNewer`) with direction inversion on `ReduceOnly` limits.
- **Signed Ed25519 RFQ (`rfq.gno`):** Keepers or takers execute `FillRFQQuote` against registered makers using domain-separated `ASTROPERP_RFQ_V1` signatures, per-maker nonces / min-nonce invalidation, bounded oracle deviation (`100 bps`), and self-trade prevention.
- **2-Phase LP Queue (`lp_queue.gno`):** When `lpCommitRequired = true` (enabled on Mainnet), `RequestLPDeposit` / `RequestLPWithdraw` escrow stablecoins or LP shares (`sALP`/`ALP`) and settle in `ExecuteLPBatch` only against ticks committed strictly after the request timestamp (`lpMinDelayBlocks = 1`, `lpMaxTickOffsetSec = 6s`, `lpMaxSettleWindowSec = 45s`).
- **Soft & Hard Liquidations (`soft_liq.gno`):** Positions between `1.0x` and `1.5x` MMR undergo a `25%` partial trim (`PositionSoftLiquidated`) provided leverage/equity ratio strictly improves; deeper breaches escalate to full liquidation (`LiquidateBatch`).
- **Read & PoR Exports (`query.gno`):** Provides `vm/qeval` JSON exporters (`ExportStateJSON`, `ExportMarketsJSON`, `ExportPositionsJSON`, `ExportPendingOrdersJSON`, `ExportPendingLPRequestsJSON`, `ExportRecentTradesJSON`, `ExportSolvencyStatelessJSON`).

---

## 4. Off-Chain Services, SDK & Frontend

| Component | Path | Responsibility |
| :--- | :--- | :--- |
| **`astro-keeper`** | `offchain/cmd/astro-keeper` | Polls AstroOracle Bolt/Pull streams, settles mature commit-reveal orders (`ExecuteOrderBatch`), triggers conditional orders, settles 2-phase LP queue requests (`ExecuteLPBatch`), executes soft/hard liquidations (`LiquidateBatch`), accrues funding, and exports Prometheus metrics (`:8091`). Defaults to `-dry-run=true`. |
| **`astro-indexer`** | `offchain/cmd/astro-indexer` | Scans committed Tendermint/Gno block events and realm snapshots into an atomic append-log store (`0700`/`0600`) and serves REST + SSE endpoints (`/v1/markets`, `/v1/trades`, `/v1/orders`, `/v1/lp-requests`, `/v1/positions/{addr}`, `/v1/candles/{market}`, `/v1/funding/{market}`, `/v1/vault/stats`, `/v1/leaderboard`, `/v1/stream`) on `127.0.0.1:8092`. |
| **`astro-rfq-quoter`** | `offchain/cmd/astro-rfq-quoter` | Ed25519 maker quote server (`ASTROPERP_RFQ_V1`) serving `GET /v1/info`, `POST /v1/quote`, `/health`, `/metrics` on `127.0.0.1:8093` with open notional caps and rate limiting. |
| **`astro-solvency`** | `offchain/cmd/astro-solvency` | Periodically queries `ExportSolvencyStatelessJSON` and `CheckInvariants()`, derives canonical `ASTRO_POR_V1` SHA-256 reserve digests, and serves `/health` + `/metrics` (`127.0.0.1:8094`). |
| **`@astroperp/sdk`** | `sdk/ts` | Zero-runtime-dependency TypeScript client (`MAINNET_PERP_PRESET` / `MAINNET_AUSD_PERP_PRESET` / `ONYX_PERP_PRESET`), fixed-point `BigInt` math helpers, and multi-message Adena builders. |
| **Web Terminal** | `web` | React 19 + Vite 6 + Lightweight Charts v5 terminal served at `https://perp.astroteam.site`, switching seamlessly between **Gno.land Mainnet (`aUSDb`)**, **Onyx Testnet v3 (`aUSDC`)**, and **Local Devnet**. |

---

## 5. Network Deployment Matrix

| Network | Chain ID | Engine Realm | Vault Realm | Collateral Realm | Oracle Adapter |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Gno.land Mainnet** | `gnoland-1` | `gno.land/r/nym-astro000/astroperp_v3/engine` | `gno.land/r/nym-astro000/astroperp_v3/lp_vault` | `gno.land/r/nym-astro000/astrousd_beta/ausd` (`aUSDb`) | `gno.land/r/nym-astro000/astroperp_v2/oracle_adapter` |
| **Onyx Testnet** | `onyx-1` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault` | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/ausdc` (`aUSDC`) | `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/oracle_adapter` |
| **Local Devnet** | `dev` | `gno.land/r/astroperp/engine` | `gno.land/r/astroperp/lp_vault` | `gno.land/r/astroperp/ausdc` | `gno.land/r/astroperp/oracle_adapter` |
