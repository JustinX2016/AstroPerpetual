# Security & Audit Checklist

This checklist documents invariants verified across AstroPerp's on-chain Gno code and off-chain Go services.

## 1. Oracle & Latency Arbitrage Controls
- [x] **2-Phase Commit-Reveal Market Orders:** Orders commit at `H_commit` and cannot settle until `H_current >= H_commit + MinDelayBlocks`, preventing traders from front-running incoming oracle updates.
- [x] **Staleness & Window Enforcement:** `oracle_adapter` enforces `maxAgeSec` (`120s` bootstrapped on testnet); `engine` enforces settlement within `MaxSettleWindowSec` (`180s`) and tick alignment (`MaxTickOffsetSec = 25s`).
- [x] **TWAP / Ring-Buffer Deviation Guard:** `oracle_adapter` supports ring-buffer TWAP and GnoSwap `TWAPReader` bounds checking with an explicit `RoundID == 0` guard when verifying stateless pull batches.

## 2. Fixed-Point Arithmetic & Solvency Conservation
- [x] **192-Bit Intermediate Precision (`p/astroperp/fp`):** `MulDivU128x64` and `MulDivI128x64FavorPool` avoid 64-bit multiplication overflows on notional/index scaling (`AccScale` scaled before `yearDenom`).
- [x] **Favor-Pool Rounding:** Fee charges and trader debit paths round in favor of `lp_vault` solvency (`PoolEquity` conservation invariant checked via `lp_vault.CheckInvariants() == nil`).
- [x] **Off-Chain Cross-Language Fuzzing (`offchain/pkg/mathfuzz`):** Over 2,300,000 total fuzz executions across `FuzzMulDivU128x64` and `FuzzPositionPnL` validating 192-bit parity with on-chain Gno math.
- [x] **Partial-Close Clamping Order:** `engine.gno` clamps close size to position size *prior* to computing `execPrice`, `grossPnL`, `closeFeeUSD`, and `netPnL`, eliminating dust/over-close PnL distortion.
- [x] **Keeper `Int128` Full Magnitude Check:** `offchain/pkg/keeper/keeper.go` checks both `pnl.Mag.Hi` and `pnl.Mag.Lo` when evaluating `IsLikelyLiquidatable`.

## 3. Vault Custody & Access Control
- [x] **Strict Engine <-> Vault Binding:** Mutating vault accounting transitions verify caller address matches registered `engine` (`SetEngine`), cross-wired explicitly via `SelfAddress()`.
- [x] **LP Cooldown Transfer Propagation:** `TransferALP` copies cooldown timestamps (`max(destCooldown, srcCooldown)`) to stop users from bypassing the 15-minute withdrawal lock via wallet transfers.
- [x] **Native `ugnot` Accounting:** Only `std.OriginSend` (`chain.OriginSend`) values received inside the transaction are credited; `filetest` validates bank balances strictly.

## 4. Operational & Deployment Safety
- [x] **Namespace Isolation & Leak Guard:** `scripts/deploy-onyx.ps1` rewrites all `gno.land/(p|r)/astroperp/` imports to the deployer's namespace, scans staged files for any leftover unrewritten imports, and validates `gno list ./...` before deployment.
- [x] **Zero Third-Party Off-Chain Dependencies:** `offchain/go.mod` uses Go 1.25 stdlib only (`CGO_ENABLED=0`), eliminating supply-chain CVE exposure in keeper and indexer binaries.
- [x] **Dry-Run Default:** Both `astro-keeper` and `scripts/run-local.ps1` default to `-dry-run=true`, requiring explicit opt-in to broadcast live transactions.
- [x] **Stateless PoR Monitoring:** `ExportSolvencyStatelessJSON` allows `astro-solvency` to verify vault reserve ratios using fresh signed oracle batches without gas-consuming state writes.

## 5. Open Pre-Mainnet Action Items
- [ ] **Rotate Admin Keys:** Execute two-step `ProposeAdmin` → `AcceptAdmin` handover across `ausdc`, `oracle_adapter`, `lp_vault`, and `engine` via [rotate-admin.ps1](../scripts/rotate-admin.ps1) off the testnet deployer mnemonic shared during setup.
- [ ] **Assign Guardian Multisig:** Call `SetGuardian` on `oracle_adapter`, `lp_vault`, and `engine` to delegate `EmergencyPause` to a dedicated responder multisig.
- [ ] **Dedicated Keeper Hot Wallet:** Run `astro-keeper` from a separate low-privilege wallet funded only with working gas rather than the protocol admin address.
- [ ] **Continuous On-Chain Oracle Relayer & Tighter `maxAgeSec`:** Sustain periodic on-chain round updates in upstream AstroOracle v2 and tighten `oracle_adapter` `maxAgeSec` below `120s`.
- [ ] **Enable Ring-Buffer TWAP & GnoSwap `TWAPReader`:** Activate `enableRingTWAP` and bind live `gnoswap_twap` pool readers once Onyx pools have reliable depth.
- [ ] **Native Canonical Go Tx Signing:** Replace `gnokey` subprocess execution in `offchain/pkg/gno` with native canonical `std.Tx` signing in Go for lower latency under liquidation bursts.
- [ ] **External Third-Party Security Audit:** Complete independent audit of `p/astroperp/fp`, `p/astroperp/math`, `r/astroperp/lp_vault`, and `r/astroperp/engine` prior to mainnet deployment.
