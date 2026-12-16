# AstroPerp Technical Architecture

![AstroPerp Full-Stack Architecture](assets/astroperp-architecture.svg)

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
- Custodies trader & LP collateral (`aUSDC` + native `ugnot`) with Two-Tranche Senior (`sALP`) and Junior (`ALP`) vaults.
- Computes real-time NAV:
  $$\text{PoolEquity} = \text{VaultUSDC} + \text{CollateralDiscountedUgnotUSD} + \text{InsuranceBuffer} - \text{NetTraderUPnL}$$
- Settles LP deposits/redemptions through a 2-phase LP queue (`RequestLPDeposit` / `RequestLPWithdraw`) and enforces LP cooldown (`15m`), propagated across `TransferALP` to prevent cooldown-bypass transfers.
- Maintains `InsuranceFund` (seeded + replenished from liquidation penalties and fee splits), Skew Loss Rebate Pool, and supports `BuyTreasuryUgnot` so the vault can rebalance excess `ugnot` into `aUSDC` or vice versa under slippage limits.

### `engine`
- **Market Orders (2-Phase Commit-Reveal + CoW Netting):**
  1. Trader calls `CreateMarketOrder(...)` / `CreateOrderWithFeeMode(...)` committing margin + optional `ugnot`. Order is locked until `CommitHeight + MinDelayBlocks` (anti-free-option protection against latency arbitrage).
  2. Keeper (or trader) calls `ExecuteOrderBatch(packedBatchObs, orderIDs...)` within the settlement window (`[CommitTime, CommitTime + MaxSettleWindowSec]`), netting opposing flow via CoW frequent batch auctions before tapping vault liquidity.
- **Signed RFQ (`FillRFQQuote`):** Atomic settlement of Ed25519-signed maker quotes (`ASTROPERP_RFQ_V1`) inside oracle deviation collars with zero skew impact.
- **Fee Models & Soft Liquidation:** Supports `FLAT` and `$0`-upfront `PNL_SHARE` close fees, `LIMIT`/`TP`/`SL` trigger orders, `25%` Soft Partial Liquidations ahead of hard liquidation (`LiquidateBatch`), and stateless PoR digests (`ExportSolvencyStatelessJSON`).

---

## 4. Off-Chain Services & Frontend

- **`astro-keeper` (`offchain/cmd/astro-keeper`):** Pure Go stdlib worker polling Bolt/Pull oracle observations, tracking pending commit-reveal orders, LP queue requests, and open positions, batch-executing ready orders (`ExecuteOrderBatch`) and liquidatable positions (`LiquidateBatch`), and exporting Prometheus metrics (`:9092`). Defaults to `-dry-run=true`.
- **`astro-indexer` (`offchain/cmd/astro-indexer`):** Scans ABCI events & realm `qeval` snapshots into an atomic compacted append-log store and serves REST/SSE endpoints (`/v1/markets`, `/v1/positions`, `/v1/orders`, `/v1/lp-requests`, `/v1/leaderboard`, `/v1/vault/stats`, `/health`) with CORS support for the React UI.
- **`astro-rfq-quoter` (`offchain/cmd/astro-rfq-quoter`):** Signed Ed25519 maker quote service (`POST /v1/quote`, `GET /v1/info`, `/metrics`) with exposure caps and rate limiting.
- **`astro-solvency` (`offchain/cmd/astro-solvency`):** Periodically queries `ExportSolvencyStatelessJSON`, `ExportVaultJSON`, and `CheckInvariants()` with fresh signed oracle batches and exposes Prometheus metrics.
- **`sdk/ts` & `web`:** Zero-dependency TypeScript client (`AstroPerpClient`) wrapping `vm/qeval` decoders and Adena wallet `DoContract` transaction payloads (`MsgCall` + `coins`), wired into a dark-mode perpetuals terminal using Lightweight Charts v5.
