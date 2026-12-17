# Security & Audit Checklist (v3.1)

This checklist documents invariants verified across AstroPerp v3.1's on-chain Gno realms (`gno/`), off-chain Go services (`offchain/`), TypeScript SDK (`sdk/ts/`), and web terminal (`web/`).

## 1. Oracle & Latency Arbitrage Controls
- [x] **2-Phase Commit-Reveal Market Orders:** Orders commit at `H_commit` and cannot execute until `H_current >= H_commit + MinDelayBlocks` (`1` block), blocking oracle update front-running.
- [x] **Tight Causal Bounds:** `oracle_adapter` enforces `maxAgeSec` (`60s` on Mainnet); `engine` enforces settlement within `MaxSettleWindowSec` (`45s` on Mainnet) and `MaxTickOffsetSec` (`6s` on Mainnet, hard ceiling `10s`) strictly after `CommitTime`.
- [x] **Free-Option Cancellation Guard:** `MARKET` orders cannot be cancelled (`ErrFreeOptionCancel`) until `CommitTime + MaxSettleWindowSec` expires.
- [x] **Causal Freshness for Conditional & Vault Actions:** `LIMIT`/`TP`/`SL` orders, `RemoveMargin`, `Liquidate`/`LiquidateBatch`, `BuyTreasuryUgnot`, and `RebalanceInsuranceUgnot` call `oracle_adapter.VerifyLatestOrNewer` (`pd.Timestamp >= latest.Timestamp`) to block past-tick replay even when `RoundID == 0`.
- [x] **Ratio Market Leg Alignment:** `ratio.gno` enforces `|baseTs - quoteTs| <= MaxLegSkewSec` (`3s` on Mainnet, hard cap `5s`) across synthetic ratio legs (`ETH-BTC`, `GNOT-ATOM`, `BTC-GNOT`).
- [x] **TWAP & Ring-Buffer Deviation Guards:** `oracle_adapter` supports ring-buffer TWAP and GnoSwap `TWAPReader` cross-checks with explicit `RoundID == 0` deviation validation.

## 2. Fixed-Point Arithmetic & Solvency Conservation
- [x] **192-Bit Intermediate Precision (`p/astroperp/fp`):** `MulDivU128x64` and `MulDivI128x64FavorPool` prevent intermediate overflows across notional, funding, and borrow-index scaling.
- [x] **Favor-Pool Rounding & Overflow Guards:** Fee deductions, close slices, and `UInt64` additions (`addU64`, `sizeDeltaUSD <= ^uint64(0)/2`) guard against silent wrap-around while rounding in favor of `lp_vault` solvency (`lp_vault.CheckInvariants() == nil`).
- [x] **Piecewise Marginal Skew Impact (`math.gno`):** `priceFromSkewRange` integrates skew clamping piecewise in 256-bit arithmetic (`GNO-C5` mitigation).
- [x] **Cross-Language Math Fuzzing (`offchain/pkg/mathfuzz`):** Over 2,300,000 Go fuzz executions across `FuzzMulDivU128x64` and `FuzzPositionPnL` verify exact parity with on-chain Gno math.
- [x] **Partial-Close Slicing & Negative uPnL Cap:** Partial closes accrue funding/borrow strictly on the closed slice (`computeSliceAccrual`), and `GetSolvencySnapshot` / LP redemptions cap negative trader unrealized losses against locked margins (`GNO-H2`, `GNO-M8a`).

## 3. Vault Custody, Two-Tranche & LP Protection
- [x] **Strict Engine <-> Vault Binding:** Mutating vault entrypoints require `caller == engineAddr`, cross-wired via `SetEngine` / `SetVaultAddress` using `SelfAddress()`.
- [x] **2-Phase Commit-Reveal LP Queue (`lp_queue.gno`):** Mainnet enables `lpCommitRequired = true` so deposits and redemptions commit into escrow (`RequestLPDeposit` / `RequestLPWithdraw`) and settle against causally newer oracle ticks (`ExecuteLPBatch`).
- [x] **Cooldown Enforcement Without Transfer Bypass:** `ALP` / `sALP` withdrawals enforce a `900s` (`15m`, max `7d`) cooldown; `Transfer`, `TransferFrom`, `SeniorTransfer`, and `SeniorTransferFrom` reject with `ErrCooldownActive` whenever the sender's cooldown has not elapsed (`GNO-M3`).
- [x] **First-Depositor Inflation Defense:** Initial tranche deposits require `>= 1,000,000` (`1.00`) quote units, burn `DeadLPShares = 1,000` to `DeadLPAddress`, enforce `minSharesOut` slippage parameters, and invoke `sweepEmptyTranches()` to eliminate zero-supply dust.
- [x] **Two-Tranche Deficit Waterfall & MTM Cushion:** `lp_vault/tranche.gno` prioritizes Senior principal deficit recovery before Junior deficit before surplus splits (`GNO-H1`) and checks Junior cushion (`20%`) on mark-to-market equity (`GNO-H5`).
- [x] **Dual-Asset `aUSDb` + Isolated `ugnot` Accounting:** Mainnet `lp_vault` binds directly to Astro aUSD Beta (`astrousd_beta/ausd`) via `grc20/v0` `CallerTeller`; native `ugnot` credits strictly inspect `OriginSend` and remain isolated under global (`20%` OI), per-market (`25%` OI), and treasury (`250,000 GNOT`) caps.
- [x] **Prioritized Unpaid Profit Claim Queue:** Unfunded extreme profit payouts enter `unpaidClaimsAusdc` and clear 100% ahead of LP gains (`ClaimUnpaidProfit`).

## 4. Execution, Anti-Abuse & Governance Controls
- [x] **CoW Anti-Wash Guards (`cow_guard.gno`):** Enforces rolling per-trader/market discount caps (`$250,000` / `3600s`), trader/flip/pair cooldowns (`30s`/`120s`/`120s`), and excludes `PNL_SHARE` opens from CoW fee discounts (`GNO-M7`).
- [x] **Ed25519 Signed RFQ Security (`rfq.gno`):** Enforces `ASTROPERP_RFQ_V1` domain separation, registered maker keys, replay nonces + `BumpRFQMinNonce`, self-trade rejection (`ErrSelfTrade`), and `<= 100 bps` oracle deviation collars.
- [x] **Soft Partial Liquidation Safety:** Trimming `25%` at `<= 1.5x MMR` verifies strict improvement of equity-to-notional ratio before committing state.
- [x] **Faucet-Off `AdminBurn` Lock (`ausdc.gno`):** Non-admin `AdminBurn` calls panic when the public testnet faucet is disabled.
- [x] **Vault Parameter Timelock & Two-Step Admin:** `lp_vault` supports queued `Propose*` / `Execute*` governance timelocks (`up to 7d`), two-step `ProposeAdmin` -> `AcceptAdmin` ownership transfer, and Guardian `EmergencyPause` (covering liquidations, funding, margin removal, and PnL settlement).

## 5. Off-Chain, Frontend & Deployment Safety
- [x] **Namespace & Stale-Import Guard:** `scripts/deploy-mainnet.ps1` and `scripts/deploy-onyx.ps1` run `gno test`, rewrite namespaces into isolated staging dirs, fail if any unrewritten imports remain, and validate `gno list ./...`.
- [x] **Zero Third-Party Go Dependencies:** `offchain/go.mod` targets Go 1.25 stdlib only (`CGO_ENABLED=0`), eliminating third-party module supply-chain exposure across all 4 binaries.
- [x] **Dry-Run Default & Credential Hardening:** `astro-keeper` defaults to `-dry-run=true`, supports `0600` `-password-file` auth, verifies RPC `ChainID` on startup, and Docker Compose binds all service ports strictly to `127.0.0.1`.
- [x] **Web & SDK Protections:** `BigInt` fixed-point validation (`uint64` bounds), slippage-guarded vault builders, CSV formula neutralization, safe HTTP URL checks (`http:`/`https:` only), plain-HTTP clipboard fallback, and strict `after_ts`/`max_ts` oracle validation.

## 6. Post-Mainnet Hardening & Governance Roadmap
- [ ] **Rotate Admin Keys to Cold Wallet / Multisig:** Execute `ProposeAdmin` -> `AcceptAdmin` across `oracle_adapter`, `lp_vault`, and `engine` via [`scripts/rotate-admin.ps1`](../scripts/rotate-admin.ps1).
- [ ] **Assign Dedicated Guardian Multisig:** Call `SetGuardian` on `oracle_adapter`, `lp_vault`, and `engine` to delegate `EmergencyPause` to an incident-response multisig.
- [ ] **Activate Production Vault Timelock Delay:** Call `SetTimelockDelay` (`24h`–`7d`) on Mainnet `lp_vault` once initial liquidity bootstrapping parameters stabilize.
- [ ] **Enable Ring-Buffer & GnoSwap External TWAP Cross-Checks:** Activate `EnableRingTWAP` and bind live GnoSwap CLMM `TWAPReader` pools once Mainnet DEX depth matures.
- [ ] **Native Canonical Go Tx Signing in `astro-keeper`:** Replace `gnokey` subprocess invocation in `offchain/pkg/gno` with native canonical `std.Tx` signing for lower latency during liquidation bursts.
- [ ] **Independent Third-Party Security Audit:** Complete external audit of `p/astroperp/{fp,math}`, `r/astroperp/{lp_vault,engine}`, and future base-unit skew / explicit `Decimals == 8` upgrades (`GNO-C5`, `GNO-L6`).
