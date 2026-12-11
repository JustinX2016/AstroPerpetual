# AstroPerp Technical Architecture

## 1. System Topology

AstroPerp separates stateless verification/math (`p/astroperp/*`), stateful custody & execution (`r/astroperp/*`), and untrusted off-chain automation (`offchain/*`):

```text
  [AstroOracle v2 Relayers / Bolt API]
                  │  packedBatch (Ed25519 M-of-N threshold sigs, decimals=8)
                  ▼
      +-----------------------+         +-------------------------+
      |   oracle_v2 (live)    | ◄────── | oracle_adapter (realm)  |
      |   VerifyBatch / Pull  |         | + RingTWAP / GnoSwap    |
      +-----------------------+         +-------------------------+
                                                    │
  [Traders / Keepers / LPs]                         ▼
        │   commit / execute /           +-------------------------+
        └── settle / liquidate ────────► |     engine (realm)      |
                                         | Isolated Positions +    |
                                         | Commit-Reveal Orders    |
                                         +-------------------------+
                                                    │
                                                    ▼
                                         +-------------------------+
                                         |    lp_vault (realm)     |
                                         | aUSDC + ugnot Custody,  |
                                         | ALP NAV, InsuranceFund  |
                                         +-------------------------+
```

---

## 2. On-Chain Pure Packages (`gno/p/astroperp/`)

| Package | Responsibility |
| :--- | :--- |
| `fp` | Exact 128-bit (`U128`) & signed (`I128`) fixed-point primitives, 192-bit schoolbook division (`MulDivU128x64`, `MulDivI128x64FavorPool`), clamping, scaling. Zero overflow or pool-favorable rounding bias (`PoolEquity` conservation). |
| `ledger` | Storage-efficient `avl.Tree`-backed double-entry / indexed record store with explicit delete/cleanup paths to avoid unbounded state growth. |
| `types` | Canonical market configs, `Position`, `PendingOrder`, `VaultSnapshot`, constants (`PRICE_SCALE = 1e8`, `USD_SCALE = 1e8`, `AUSDC_SCALE = 1e6`, `UGNOT_SCALE = 1e6`, `UGNOT_COLLATERAL_FACTOR_BPS = 8500`). |
| `math` | Skew price impact (`ExecutionPrice`), continuous funding & borrow index accrual, isolated position PnL (`PositionPnL`), O(1) aggregate `NetTraderUPnL` delta computation, liquidation margin health, `aUSDC` <-> `ALP` share conversions. |

---

## 3. On-Chain Realms (`gno/r/astroperp/`)

### `ausdc`
GRC20 synthetic USD margin token (`6` decimals) with realm faucet / admin minting for Onyx testnet onboarding and `Approve`/`TransferFrom` allowance support for `lp_vault`.

### `oracle_adapter`
- Wraps calls to live `gno.land/r/<OracleNamespace>/astrooracle/oracle_v2` (`VerifyBatchStateless` / latest verified state).
- Enforces configurable per-feed staleness limits (`maxAgeSec`), deviation bounds (`maxDevOverrideBps`), and optional ring-buffer / GnoSwap pool `TWAPReader` cross-checks (`RoundID == 0` guard for stateless pulls vs cached rounds).

### `lp_vault`
- Custodies trader & LP collateral (`aUSDC` + native `ugnot`).
- Computes real-time NAV:
  $$\text{PoolEquity} = \text{VaultUSDC} + \text{CollateralDiscountedUgnotUSD} + \text{InsuranceBuffer} - \text{NetTraderUPnL}$$
- Mints and burns `ALP` receipt tokens with configurable LP lock/cooldown (`15m`), propagated across `TransferALP` to prevent cooldown-bypass transfers.
- Maintains `InsuranceFund` (seeded + replenished from liquidation penalties and fee splits) and supports `BuyTreasuryUgnot` so the vault can rebalance excess `ugnot` into `aUSDC` or vice versa under slippage limits.

### `engine`
- **Market Orders (2-Phase Commit-Reveal):**
  1. Trader calls `CreateMarketOrder(...)` committing margin + optional `ugnot`. Order is locked until `CommitHeight + MinDelayBlocks` (anti-free-option protection against latency arbitrage).
  2. Keeper (or trader) calls `ExecuteOrderBatch(packedBatchObs, orderIDs...)` within `[CommitTime, CommitTime + MaxSettleWindowSec]` with oracle tick `>= CommitTime` and `<= MaxTickOffsetSec`.
- **Trigger Orders (`LIMIT`, `TP`, `SL`):** Stored in `PendingOrder` tree and permissionlessly settled by keepers once `oracle_adapter` price satisfies trigger bounds.
- **Funding & Borrowing Indices:** Accrue continuously on every position mutation and batch settlement, bounded per second without intermediate overflows (`AccScale` ordered before `yearDenom`).
- **Batch Liquidation:** `LiquidateBatch(packedBatchObs, posIDs...)` verifies maintenance margin breaches under live prices, pays `LiqBonusBps`, routes residual equity to `InsuranceFund` / `lp_vault`, and emits structured JSON/event logs.
- **Stateless Solvency Digest:** `ExportSolvencyStatelessJSON(packedBatchObs)` evaluates real-time vault assets vs aggregate open liabilities without mutating chain state, consumed by `astro-solvency`.

---

## 4. Off-Chain Services & Frontend

- **`astro-keeper` (`offchain/cmd/astro-keeper`):** Pure Go stdlib worker polling Bolt/Pull oracle observations, tracking pending commit-reveal orders and open positions, batch-executing ready orders (`ExecuteOrderBatch`) and liquidatable positions (`LiquidateBatch`), and exporting Prometheus metrics (`:9092`). Defaults to `-dry-run=true`.
- **`astro-indexer` (`offchain/cmd/astro-indexer`):** Scans ABCI events & realm `qeval` snapshots into an in-memory/file JSON store and serves REST endpoints (`/markets`, `/positions`, `/orders`, `/leaderboard`, `/vault`, `/health`) with CORS support for the React UI.
- **`astro-solvency` (`offchain/cmd/astro-solvency`):** Periodically queries `ExportSolvencyStatelessJSON` with fresh signed oracle batches and reports reserve ratio, bad debt, and insurance coverage.
- **`sdk/ts` & `web`:** Zero-dependency TypeScript client (`AstroPerpClient`) wrapping `vm/qeval` decoders and Adena wallet `DoContract` transaction payloads (`MsgCall` + `coins`), wired into a dark-mode perpetuals terminal using Lightweight Charts v5.
