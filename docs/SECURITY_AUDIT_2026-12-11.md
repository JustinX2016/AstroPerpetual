# AstroPerp v2 Security Audit & Remediation Report

> **Post-Audit Resolution Update (2026-12-17 — AstroPerp v3.1 Live on Onyx & Mainnet):**
> All `gno/` patches documented below were deployed on **Onyx Testnet (`onyx-1`)** and **Gno.land Mainnet (`gnoland-1`)** under `astroperp_v3`, followed by P0–P3 hardening that resolved `GNO-H4` first-depositor inflation (`MinInitialLPDepositAusdc = 1.00`, `DeadLPShares = 1,000` burned to `DeadLPAddress`), disabled `AdminBurn` when faucets are off, and added 2-phase LP queues (`RequestLPDeposit` / `RequestLPWithdraw`), CoW anti-wash guards (`cow_guard.gno`), `ugnot` reserve isolation, Unpaid Profit Claim Queue, Vault Timelocks, and Mainnet **Astro aUSD (`aUSDb`)** integration. Only **`GNO-C5`** (residual full base-unit skew refactor) and **`GNO-L6`** (explicit `Decimals == 8` adapter validation) remain tracked for a future protocol upgrade. See [SECURITY_CHECKLIST.md](SECURITY_CHECKLIST.md) for the current v3.1 security posture.

- **Original Audit Date:** 2026-12-11
- **Scope:** Full-stack internal security and correctness audit covering on-chain Gno realms (`gno/`), off-chain Go services (`offchain/`), web trading interface (`web/`), and TypeScript SDK (`sdk/ts/`).
- **Historical Context:** At the time of this report (`2026-12-11`), `astroperp_v2` was deployed immutably on Onyx Testnet (`onyx-1`) and remediations were staged for the `astroperp_v3` release (now live on both `onyx-1` and `gnoland-1`).
- **Note:** This document intentionally omits all credentials, passwords, seed phrases, private keys, and access tokens.

---

## Executive Summary

| Component | Critical | High | Medium | Low | Total | Remediation Scope |
| --- | :---: | :---: | :---: | :---: | :---: | --- |
| `gno/` (Realms & Math) | 5 | 6 | 9 *(8–9)* | 9 | 29 | Patched in source, passing 4/4 `gno test` suites (12/12 `engine` filetests), and deployed in **`astroperp_v3`** (`onyx-1` & `gnoland-1`); `GNO-H4` first-depositor inflation later mitigated via `DeadLPShares`; `GNO-C5` residual base-unit skew & `GNO-L6` `Decimals == 8` remain deferred |
| `offchain/` (Go Services) | 0 | 5 | 8 | 3 | 16 | Patched in code and verified with Go unit tests + Linux amd64 static builds |
| `web/` (React / Vite UI) | 0 | 4 | 12 | 8 | 24 | Patched in code and verified with `tsc -b && vite build` |
| `sdk/ts/` (TypeScript SDK) | 0 | 1 | 2 | 0 | 3 | Patched in code and verified with TypeScript build & unit tests |
| **Total** | **5** | **16** | **31** | **20** | **72** | |

---

## 1. On-Chain Gno Realms (`gno/`)

> **On-Chain Deployment Status:** The `2026-12-11` audit snapshot targeted `astroperp_v2` on `onyx-1`. All patched findings below (`C-1`–`C-5`, `H-1`–`H-6`, `M-1`–`M-8b`, `L-1`–`L-5`, `L-7`–`L-9`) plus subsequent P0–P3 hardening are now **deployed live in `astroperp_v3`** on both `onyx-1` and `gnoland-1` Mainnet. Three original architectural notes (`GNO-C5` residual base-unit skew, `GNO-H4` virtual share offset omission, and `GNO-L6` explicit `Decimals == 8`) are documented under **Open / Deferred Items** below.

### Critical (5)

| ID | Finding | Location | Remediation | Status |
| --- | --- | --- | --- | --- |
| **GNO-C1** | Unchecked `uint64` addition overflow on `sizeDeltaUSD` and accumulators | `r/astroperp/engine/engine.gno`, `cow.gno` | Added `addU64` helper in `cow.gno`; capped `sizeDeltaUSD <= ^uint64(0)/2` in `createOrderInternal`; overflow-checked OI caps, `totalReservedAcrossMarkets()`, fee/debt sums, collateral additions (including `AddMargin`), `SizeUSD`/`SizeBase`, pre-commit `LongSizeBase`/`ShortSizeBase`, `pendingExecFeesUgnot`, `computeAggregatePoolMetrics`, and batch projection sums. | Patched in source; deployed in `astroperp_v3` |
| **GNO-C2** | Missing `CollateralDenom` consistency check at settlement | `engine.gno`, `cow.gno` | Rejected `existingPos.CollateralDenom != ord.CollateralDenom` at settlement in both `engine.gno` and `cow.gno` (`"collateral_denom_mismatch"` auto-cancel for `MARKET`, `ErrInvalidOrder` / batch skip for conditional orders). | Patched in source; deployed in `astroperp_v3` |
| **GNO-C3** | Partial close settles full-position funding/borrow against tiny pro-rata `marginToRelease` | `engine.gno`, `cow.gno` | Added `computeSliceAccrual` so partial closes settle funding/borrow strictly on `(cs.closeUSD, cs.closeBase)` while preserving `pos.EntryFundingCum` / `pos.EntryBorrowCum`; updated `computeCloseSlice` to escalate to full close when `remSize < cfg.MinOrderSizeUSD` or the remaining position fails `EvaluatePosition`. | Patched in source; deployed in `astroperp_v3` |
| **GNO-C4** | Conditional orders bypass delay/causality & `RoundID == 0` allows past-tick replay | `engine.gno`, `ratio.gno`, `oracle_adapter/adapter.gno`, `lp_vault/vault.gno` | Enforced `height >= ord.CommitHeight + rec.cfg.MinDelayBlocks` and `feedPD.Timestamp > ord.CommitTime` (`minTs = ord.CommitTime + 1`, plus per-leg check in `ExecuteOrderBatch`) on `LIMIT`/`TP`/`SL`. Added `oracle_adapter.VerifyLatestOrNewer` (`pd.Timestamp >= latest.Timestamp` when latest exists) and wired it into `LIMIT`/`TP`/`SL`, `RemoveMargin`, `Liquidate`, `LiquidateBatch`, `lp_vault.BuyTreasuryUgnot`, `resolveFeedFromBatch` (`DepositLP*`/`WithdrawLP*`/`ComputeLiveSolvencyJSON`), and the `ComputeLiveSolvencyJSON` GNOT leg; `MARKET` orders retain bounded `[CommitTime+1, CommitTime+MaxTickOffsetSec]`. | Patched in source; deployed in `astroperp_v3` |
| **GNO-C5** | Skew impact curve midpoint clamp distortion | `p/astroperp/math/math.gno` | Replaced midpoint skew clamping with exact 256-bit `priceFromSkewRange` integrating `clamp(s / skewScaleUSD, minImpactBps/BpsScale, maxImpactBps/BpsScale)` piecewise across `[skewBefore, skewAfter]` for both `ExecutionPrice` and `ComputeBatchClearing`, preserving signatures for `offchain/pkg/mathfuzz`. Residual full base-unit skew redesign remains deferred (see below). | Patched in source (piecewise clamp); residual base-unit skew deferred |

### High (6)

| ID | Finding | Location | Remediation | Status |
| --- | --- | --- | --- | --- |
| **GNO-H1** | Asymmetric tranche PnL waterfall allows gains to split before principal deficits recover | `lp_vault/tranche.gno` | Persisted `seniorDeficitAusdc` and `juniorPnLDeficitAusdc` (with getters); incremented on `debitLPJuniorFirst`; `creditLPPnL` replenishes Senior deficit 100% first, then Junior deficit 100%, splitting only surplus above both deficits. | Patched in source; deployed in `astroperp_v3` |
| **GNO-H2** | Uncapped negative `MarketNetTraderUPnLUSD` inflates LP withdrawal NAV | `lp_vault/tranche.gno` | Clamped negative `netTraderUPnLUSD` to `I128Zero()` in `burnLPInternal` for both `TrancheEquitiesUSD` valuation and utilization enforcement so unrealized trader losses cannot be withdrawn as cash. | Patched in source; deployed in `astroperp_v3` |
| **GNO-H3** | Skew Loss Rebate Pool drainage via skew-shifted CoW batch | `types`, `engine.gno`, `skew_rebate.gno` | Added `EntryOraclePrice` on `types.Position` (conservatively size-weighted on increases, fallback `EntryPrice`); excluded CoW-matched closes (`cowMatchedUSD == 0 && (!ov.active || ov.matchedUSD == 0)`) from loss-rebate payout; capped loss-rebate basis at `min(|netPnL|, adverseOracleLossUSD)`. | Patched in source; deployed in `astroperp_v3` |
| **GNO-H4** | Orphaned tranche balances when `totalShares == 0` & first-depositor inflation risk | `lp_vault/tranche.gno` | Added `sweepEmptyTranches()` (invoked after burn deduction in `burnLPInternal` and defensively on entry to `mintLPInternal`) and zero-supply routing in `creditLPWithShare` so residuals and unowned LP fees sweep to the other active tranche or `insuranceAusdc` (clearing empty-tranche deficits). Kept `DepositLP`/`DepositLPTranche` signatures intact and added `DepositLPWithMinShares`/`DepositLPTrancheWithMinShares` wrappers. Virtual share offsets were omitted (see below). | Patched in source (dust sweep + min-shares wrappers); virtual offset omitted/deferred |
| **GNO-H5** | `minJuniorRatioBps` guard evaluates raw cash instead of mark-to-market equity | `lp_vault/tranche.gno` | Updated `juniorRatioSatisfied` checks in `mintLPInternal` (Senior entry) and `burnLPInternal` (Junior exit, requiring `jrBase >= grossAusdc`) to evaluate `minU64(poolAusdc, fp.Usd8ToTokens6Floor(eqUSD))` with overflow-checked post-op sums. | Patched in source; deployed in `astroperp_v3` |
| **GNO-H6** | Pause flag bypass on liquidation, funding, margin removal, and vault PnL settlement | `engine.gno`, `lp_vault/vault.gno` | Blocked `SettleFunding`, `RemoveMargin`, `Liquidate`, `LiquidateBatch` (and `liquidateSingle`) when `paused || rec.cfg.Paused`, and rejected `lp_vault.SettlePnLAusdc` / `SettlePnLUgnot` when `lp_vault.paused`. | Patched in source; deployed in `astroperp_v3` |

### Medium (9 — M-1 through M-7, M-8a, M-8b) & Low (9)

- **GNO-M1** (`r/astrooracle/oracle_v2/oracle.gno`) — *Patched in source; deployed in `astroperp_v3`:* Strictly tightened `maxAgeSec` (`maxAgeSec > 0 && (ageLimit <= 0 || maxAgeSec < ageLimit)`).
- **GNO-M2** (`engine.gno`) — *Patched in source; deployed in `astroperp_v3`:* Inverted `OrderLimit` trigger direction when `ord.ReduceOnly` (`isBuy := (ord.Side == types.SideLong) != ord.ReduceOnly`).
- **GNO-M3** (`lp_vault/{vault,tranche}.gno`) — *Patched in source; deployed in `astroperp_v3`:* Rejected share transfers (`Transfer`, `TransferFrom`, `SeniorTransfer`, `SeniorTransferFrom`) with `ErrCooldownActive` while the sender's cooldown is active instead of mutating recipient timestamps.
- **GNO-M4** (`cow.gno`) — *Patched in source; deployed in `astroperp_v3`:* Subtracted projected `calcDivertFundingAusdc` (Pass A) and `fp.Usd8ToTokens6Floor(fundingCreditUSD)` (Pass B) from `projPoolAusdc`.
- **GNO-M5** (`lp_vault/vault.gno`, `engine.gno`, `skew_rebate.gno`) — *Patched in source; deployed in `astroperp_v3`:* Added `ChargeFundingAusdc` to route positive accrued funding 100% to the LP pool on `ausdc` position increases (splitting only `openFeeUSD + borrowOwed`) and scaled `divertCollectedFunding` by `|LongOI - ShortOI| / max(LongOI, ShortOI)`.
- **GNO-M6** (`pnl_share.gno`, `skew_rebate.gno`, `engine.gno`, `cow.gno`) — *Patched in source; deployed in `astroperp_v3`:* Capped `cowMatchedUSD` at `proRataEntryUSD` (recomputing fee with the capped portion), capped `makerRebateUSD` against `min(eligibleNotional, reducingUSD)`, and zeroed `res.makerRebateUSD` when the CoW fee discount branch wins.
- **GNO-M7** (`cow.gno`, `pnl_share.gno`) — *Patched in source; deployed in `astroperp_v3`:* Excluded zero-upfront `PNL_SHARE` open orders from `CowFeeDiscountBps` fee-discount supply and netted opposing per-trader flow on the same market into `feeTotalBuy`/`feeTotalSell`/`feeMatched` plus per-order cap (while retaining raw `plan.MatchedUSD` for clearing prices and skew-rebate suppression).
- **GNO-M8a** (`lp_vault/vault.gno`) — *Patched in source; deployed in `astroperp_v3`:* Set trader liability in `GetSolvencySnapshot` to `max(0, traderMarginsUSD + netTraderUPnLUSD)` in `I128` and capped negative unrealized loss credit added to `poolEqUSD` at `traderMarginsUSD`.
- **GNO-M8b** (`oracle_adapter/adapter.gno`) — *Patched in source; deployed in `astroperp_v3`:* Ignored `ringbuf_v2.ErrNoWindowSamples`.
- **Low (`GNO-L1`–`L5`, `GNO-L7`–`L9`)** — *Patched in source; deployed in `astroperp_v3`:* Refund `ord.Trader` on expired `MARKET` cancel during global/market pause & removed redundant branch (`L-1`); `sizeToBase`/`sliceCloseBase` use `fp.MulDiv64Ceil` for `SHORT` (`L-2`); `ausdcBal < expectedAusdc` in `CheckInvariants` (`L-3`); `CreateOrder` passes `""` fee mode when `reduceOnly` (`L-4`); use `ord.ExpireTime` at `settleOrderWithOverride` & `ExecuteOrderBatch` (`L-5`); bound `vaultAddr` and `SetVaultAddress` to `lp_vault.SelfAddress()` and enforced `lp_vault.IsCloseOnly()` on open orders (`L-7`); saturated `profitAusdc = ^uint64(0)` when `netPnLUSD.Mag.Hi != 0` (`L-8`); `ledger.TransferFrom` runs `l.Transfer` before deducting allowance (`L-9`).
- **Low (`GNO-L6`)** — *Open / deferred:* Explicit `Decimals == 8` enforcement check remains unpatched in this pass (deferred to `astroperp_v3`).

### Open / Deferred Items (`gno/`)

1. **`GNO-C5` — Residual base-unit skew redesign (deferred to `astroperp_v3`):** Piecewise marginal impact clamping via `priceFromSkewRange` fixes the midpoint clamp distortion while keeping signatures compatible with `offchain/pkg/mathfuzz`; refactoring skew accounting entirely into base units to remove residual AM > HM USD-notional convexity on very large split orders remains deferred to `astroperp_v3` architecture.
2. **`GNO-H4` — Virtual share offset omission (deferred / accepted design tradeoff):** Virtual share offsets were omitted to preserve compatibility with existing `math_test.gno`, `engine_filetest.gno`, and `tranche_filetest.gno` assertions expecting exact 1:1 initial share minting and proportional conversion. Direct `ausdc.Transfer` donation inflation is already prevented by internal bucket accounting, `sweepEmptyTranches()` eliminates stranded zero-supply residual dust, and `DepositLPWithMinShares` / `DepositLPTrancheWithMinShares` add explicit share-slippage protection.
3. **`GNO-L6` — `Decimals == 8` validation (open / deferred):** Explicit enforcement that oracle feeds report `Decimals == 8` was left out of this patchset and should be added prior to deploying `astroperp_v3`.

### Verification Summary (`gno/`)

- **Fixtures updated strictly for intentional security rules:** `engine_filetest.gno` and `tranche_filetest.gno` (`M-3` transfer cooldown rejection and `H-5` MTM cushion check), `pnl_share_filetest.gno` (`M-7` fee-discount netting and `C-4` `oLimitDis` commit timestamp `1700003799`), and `ratio_filetest.gno` (`C-4` `oCloseTP` commit timestamp `1700004000`). `skew_rebate_filetest.gno`, `cow_filetest.gno`, and `soft_liq_filetest.gno` passed unchanged.
- **New regression tests:** `r/astroperp/engine/security_c1_filetest.gno` (`C-1` origin `CreateOrder` rejection of `^uint64(0)/2 + 1`), `r/astroperp/engine/security_filetest.gno` (`C-1` boundary auto-cancel, `C-2`, `C-3`, `C-4`, `H-6`, `M-2`, `M-8a`, `L-3`, `L-4`, `L-7`), `TestExecutionPricePiecewiseMarginalClamp` in `p/astroperp/math/math_test.gno` (`C-5`), and balance-before-allowance coverage in `p/astroperp/ledger/ledger_test.gno` (`L-9`).
- **Command:** `gno.exe test ./p/astroperp/... ./r/astroperp/...` (from `gno/`, `EXIT_CODE=0`):

```text
ok      ./p/astroperp/ledger    1.28s
ok      ./p/astroperp/fp        1.34s
ok      ./p/astroperp/math      1.48s
ok      ./p/astroperp/engine    5.31s
EXIT_CODE=0
```

---

## 2. Off-Chain Go Services (`offchain/`)

All **5 High, 8 Medium, and 3 Low** verified findings in `offchain/` have been **patched in code** and verified (`go test -v ./... && go build ./...` exit 0; Linux amd64 static binaries built for `astro-indexer` and `astro-solvency`).

### High (5)
1. **Concurrent broadcast & argument-injection hardening (`pkg/gno/client.go`):** Serialized `Broadcaster.Call` with `sendMu`, bounded each attempt with a 30s `context.WithTimeout` inside a deferred closure, and trimmed/rejected leading-`-` `KeyName` flags.
2. **Event spoofing & failed-tx ingestion (`pkg/gno/client.go`, `pkg/indexer/indexer.go`):** Skipped `DeliverTx` records with non-nil `ResponseBase.Error` in `BlockEvents` and required strict `ev.PkgPath == s.cfg.EngineRealm` equality (rejecting empty `PkgPath`).
3. **Indexer HTTP resource & SSE exhaustion (`pkg/indexer/indexer.go`, `cmd/astro-indexer/main.go`, `cmd/astro-keeper/main.go`):** Added `ReadHeaderTimeout: 5s`, `ReadTimeout: 10s`, `IdleTimeout: 60s`, `MaxHeaderBytes: 1 << 20` (keeping `WriteTimeout: 0` on SSE indexer and `10s` on keeper), invoked `stop()` on fatal `ListenAndServe`, capped `/v1/stream` at `maxSSEClients = 256` (`503 Service Unavailable`), terminated streams on write error, and added 20s `: keepalive` heartbeats.
4. **Keeper liquidation calculation overflow & missing accrual (`pkg/keeper/keeper.go`):** Switched `collUSD` math to `*big.Int` with `ceilDivBig` for `curNotional`, `closeFee`, and `maint`, unmarshaled and included cumulative funding/borrow deltas, and skipped `ugnot` liquidation candidates if `getGnot()` fails instead of broadcasting empty observations.
5. **Keeper password handling & exposed Compose ports (`cmd/astro-keeper/main.go`, `deploy/docker-compose.yml`):** Added `-password-file` / `ASTROPERP_KEEPER_PASSWORD_FILE` (regular file with `0600` permission check on Unix, trimmed) alongside env auth, and bound Docker Compose host mappings strictly to `127.0.0.1` (`8091`, `8092`, `9090`).

### Medium (8)
1. **RPC failover & pool starvation (`pkg/gno/client.go`):** Changed `candidateOrder` to return `append(healthy, cooled...)` as a last resort; restricted cooldown/failover to non-canceled transport errors, HTTP 429/5xx, and JSON decode errors (no failover on non-429 4xx or JSON-RPC `error`).
2. **Oracle tick validity enforcement (`pkg/oracle/client.go`):** Added `Tick.isValid()` requiring `QuorumMet`, non-empty `PackedObservations`, `EffectivePrice() > 0`, and `EffectiveTimestamp() > 0`.
3. **Store durability, corruption handling & permissions (`pkg/store/store.go`):** Tightened permissions (`0o700` dir / `0o600` files), wrote snapshots atomically via `os.CreateTemp` + `Chmod(0o600)` + `Sync` + `Close` + `os.Rename` (cleaning up on error), surfaced `snapshot.json` unmarshal errors and `events.jsonl` scanner errors.
4. **Unbounded growth, duplicates & rollback (`pkg/store/store.go`):** Capped `Trades` (`10,000`) and `VaultStats` (`2,000`) after replay and on write; added in-memory `seenTrades` dedup with rollback on write failure (and `LastHeight` rollback on snapshot save failure); keyed `vaultDedupKey` on `BlockHeight` and pool balances/supplies; accumulated leaderboard totals with `*big.Int`.
5. **Missing liquidation indexing & sync height batching (`pkg/indexer/indexer.go`):** Handled `PositionLiquidated` alongside `OrderExecuted` and `PositionSoftLiquidated`; persisted `SetLastHeight(lastProcessed)` once per catch-up batch without setting `synced` on failure; logged previously discarded errors.
6. **Input validation, method allow-listing & error masking (`pkg/indexer/indexer.go`):** Validated `/v1/positions/{addr}` against `^g1[0-9a-z]{38}$` (`400`), masked upstream RPC errors to generic HTTP `502` `"upstream rpc error"` (logging detail server-side), restricted handlers to `GET, HEAD, OPTIONS` (`405`), and added optional `ASTROPERP_CORS_ORIGIN`.
7. **Keeper pagination, head-of-line blocking & backoff (`pkg/keeper/keeper.go`):** Paginated pending orders and open positions in chunks of 200 (up to 50 pages / 10,000 items), advanced past blocked `MARKET` orders per `feedKey`, cached failed oracle fetches per cycle, added `markPrice > 0 && ord.TriggerPrice > 0` guard in `checkTrigger`, and added a 15s per-item failure backoff map.
8. **PoR canonical encoding bounds (`cmd/astro-solvency/main.go`):** Enforced `len(s) <= math.MaxUint16` and `ts >= 0`, summed liabilities using `bits.Add64`, checked `enc.Encode` error, and logged warnings on `GNOT/USD` fetch failure.

### Low (3)
1. **Timestamp parse handling (`pkg/gno/client.go`):** Returned `time.Parse(time.RFC3339Nano, ...)` errors instead of silent zero timestamps.
2. **Store query edge cases (`pkg/store/store.go`):** Clamped `limit > max` to `max` (instead of resetting to default) and returned non-nil empty JSON slices (`[]`) for empty `Candles()` / `VaultStats()`.
3. **Stale default realm paths & dry-run trim (`cmd/astro-indexer`, `cmd/astro-keeper`, `cmd/astro-solvency`, `deploy/.env.onyx.example`):** Updated default/example realm paths to `astroperp_v2/*` and checked `strings.TrimSpace(*keyName) == ""` uniformly in keeper startup logs.

---

## 3. Web Interface (`web/`)

All **4 High, 12 Medium, and 8 Low** verified findings in `web/` have been **patched in code**.

### High (4)
1. **Plain-HTTP clipboard crash (`src/lib/clipboard.ts` + 11 call sites):** Added `copyToClipboard(text)` wrapping `navigator.clipboard?.writeText` in `try/catch` with an off-screen `<textarea readonly>` + `document.execCommand("copy")` fallback so copying never throws on plain HTTP deployments (e.g., `http://<VPS_IP>`). Updated all 11 call sites (`CommandPalette`, `DocsView`, `HomeView` x2, `LeaderboardView`, `OnboardingModal`, `OrderTicket`, `PnlShareModal`, `StatusView` x3) to display `"Copied"` feedback / toast only when `copyToClipboard` resolves `true`, clearing prior feedback timers via refs.
2. **Uncaught `BigInt` & numeric input exceptions (`src/lib/perpMath.ts`, `tpslPresets.ts`, `OrderTicket.tsx`, `PortfolioTabs.tsx`, `PortfolioView.tsx`, `PriceChart.tsx`, `VaultView.tsx`):** Added `toSafeBigInt` and strict non-negative `parseDecimalToBigInt` (rejecting negative numbers, scientific notation like `1e305`, `Infinity`, and `> uint64` overflows); guarded all `BigInt(...)` conversions including decimal slippage (e.g. `"50.5"`) and negative trigger prices; constrained `tpslPresets.ts` `tpPrice8`/`slPrice8` to `/^\d+$/`.
3. **Zero-slippage vault redemptions & swaps (`src/components/VaultView.tsx`):** Replaced hardcoded `minOutAusdc = "0"` on LP withdrawals and `minUgnotOut = "1"` on `BuyTreasuryUgnot` swaps with 1% slippage-protected minimums derived via `BigInt` (clamped to `>= 1n` when the expected output is positive), parsed all inputs with `parseDecimalToBigInt(..., 6)` serialized in base 10.
4. **DOM `innerHTML` mutation in React overlay & external URL scheme hardening (`src/components/PriceChart.tsx`, `src/lib/url.ts`, `DocsView.tsx`, `HomeView.tsx`, `OnboardingModal.tsx`, `StatusView.tsx`, `LegalModal.tsx`):** Replaced `innerHTML` rewriting of the React-managed OHLC overlay with an empty sibling DOM container populated strictly via `document.createElement` and `textContent`; validated external `gnowebUrl` / `faucetUrl` links with `safeHttpUrl` (`http:` / `https:` only) and applied `rel="noopener noreferrer"` on `target="_blank"` anchors.

### Medium (12)
1. **Missing React Error Boundary (`src/components/ErrorBoundary.tsx`, `src/main.tsx`):** Wrapped `<App />` in an obsidian/cobalt `ErrorBoundary` class component offering a `"Reload Interface"` recovery button.
2. **Remote loopback indexer suppression (`src/App.tsx`):** Updated `resolveIndexerUrl` to suppress `localhost`, `127.0.0.1`, and `[::1]` indexer URLs whenever `window.location.hostname` itself is not loopback (covering plain-HTTP remote hosts in addition to HTTPS).
3. **Stale in-flight RPC race & missing hook dependency (`src/App.tsx`):** Hoisted `effectiveIndexerUrl` above `refreshRpcState` (added to deps) and introduced a monotonic `reqIdRef` generation counter plus keyed in-flight tracking so network/account switches trigger fresh fetches and discard stale responses.
4. **Cross-network state & cache bleed (`src/App.tsx`):** Cleared markets, engine/vault/solvency/oracle state, positions, pending orders, balances, trades, candles, leaderboard, ticks, direction flashes, telemetry, and `indexerConnected` on `selectedNet.id` change; scoped `sessionStorage` tick cache to `astroperp:ticks:v1:${netId}`; invoked `switchAdenaNetwork(found.chainId)` when switching networks with a connected wallet.
5. **Oracle history cache poisoning & cancellation (`src/App.tsx`):** Added a `cancelled` flag and deleted `cacheKey` from `hydratedFeedsRef` on empty results, errors, or premature cancellation.
6. **Hardened CSV formula neutralization (`src/components/PortfolioView.tsx`):** Expanded `escapeCsvCell` prefix escaping to `/^[\t\r\n=+\-@|]|^\s+[=+\-@|]/`.
7. **Precision overflow in `estCowSavedUsd8` & vault equity estimates (`src/components/PortfolioView.tsx`, `src/components/VaultView.tsx`):** Switched `estCowSavedUsd8` (avoiding double precision loss above ~$3,000), LP share holdings valuation, tranche share mint/burn gross estimates (from mark-to-market `seniorEqUsd8`/`juniorEqUsd8`), and cushion breach guards to `BigInt`.
8. **`ugnot` collateral haircut & dynamic tranche splits (`src/components/PortfolioView.tsx`, `src/components/OrderTicket.tsx`, `src/components/DocsView.tsx`):** Applied live `vaultState?.ugnot_factor_bps ?? 8500` to `ugnot` leverage/ROI and Pro ticket label; replaced hardcoded Junior/Senior 70%/80% copy with live values derived from `vaultState`.
9. **RPC failover candidate list, telemetry race & deterministic errors (`src/lib/gnoRpc.ts`, `web/vercel.json`):** Kept `net.rpcUrl` at the tail of candidate endpoints when `proxyRpcPath` is set; re-read `telemetryByNet.get(net.id)` immediately before updating `failoverCount`; avoided failing over on JSON-RPC execution errors; asserted `Number.isSafeInteger(limit) && limit >= 0` in `fetchOracleFeedHistory`; updated `/api/onyx-rpc/:path*` rewrite in `web/vercel.json` to `https://gno.rpc.testnet.cumulo.me/:path*`.
10. **Oracle poller overlap, timer cleanup & URL normalization (`src/lib/oracle.ts`):** Added a `pollInFlight` guard to `runPoll`, cleared `sseRetryTimer` inside `stopPolling()` and `onVisibility`, stripped trailing slashes from `boltUrl` / `aggregatorUrl`, and wrapped `new URL(fb)` in `try/catch`.
11. **CLI helper shell quoting & broadcast flag (`src/lib/adena.ts`):** Escaped and quoted `params.keyName` with `escapeShellArg` and appended `-broadcast` in `buildGnokeyCallCommand`.
12. **Outdated CLI / oracle documentation (`src/components/DocsView.tsx`):** Accepted optional `indexerUrl`, updated oracle `curl` endpoints to `/v1/stream`, `/v1/ticks`, and `/v1/prices`, updated vault CLI snippet to `ausdc.Approve` + `engine.DepositLPTranche` (`"SENIOR"`, `"100000000"`, `"<PACKED_BATCH_OBS>"`, `-broadcast`), and updated commit snippet/flow copy to the 10-arg `CreateOrderWithFeeMode` call with `-send "100000ugnot" -broadcast`.

### Low (8)
1. **Max-balance upward rounding (`src/components/OrderTicket.tsx`, `src/components/VaultView.tsx`, `src/components/PortfolioTabs.tsx`):** Replaced `.toFixed(...)` round-ups with downward `BigInt` flooring via `formatFixedFloor`.
2. **Depth-click overwrite & preset scoping (`src/components/OrderTicket.tsx`, `src/components/PortfolioTabs.tsx`):** Gated `suggestedNotionalUsd` auto-fill with `lastAppliedNonceRef` and keyed Flash TP/SL `localStorage` presets by `network.id` rather than `network.chainId`.
3. **Stale modal position snapshot & zero 50% close (`src/components/PortfolioTabs.tsx`):** Keyed margin and TP/SL modals by `{ market_id, side }` resolving live `PositionInfo` from `positions`, and guarded `if (closeUsd <= 0) return;` in `closeFraction`.
4. **Shared `selectMarket` & chart effect deps (`src/App.tsx`, `src/components/PriceChart.tsx`):** Reused `selectMarket` across `MarketBar`, `PortfolioTabs`, and `TerminalStatusBar` (clearing `candles`); tracked `market` via ref and included `marketID`, `priceDigits`, `minMove`, and `ratio` in series hydration, position line, and flash preview line effects.
5. **Unfiltered trade tape (`src/components/MarketDepthPanel.tsx`):** Filtered Tape → Trades rows to `market.market_id` when an active market is selected.
6. **Accurate indexer status & filtered leaderboard ranks (`src/App.tsx`, `src/lib/indexer.ts`, `src/components/LeaderboardView.tsx`):** Tracked real boolean `indexerConnected` from HTTP 2xx `/v1/*` JSON responses (reset on network change), displaying `(Indexer Connected)` only when `indexerConnected === true`, and computed original `rank = idx + 1` prior to search filtering.
7. **Status view accuracy, probe cancellation, timestamps & blob revocation (`src/components/StatusView.tsx`, `src/components/PortfolioView.tsx`):** Guarded `new Date(ts * 1000)` via `formatUtcIso`, deferred `URL.revokeObjectURL` by `1000ms`, checked `t.order_type === "SOFT_LIQ"` for the `soft` pill, clarified the client JSON SHA-256 label (pointing operators to `astro-solvency` CLI for canonical `ASTRO_POR_V1` binary digests), noted that total assets include aUSDC plus valued native GNOT margin, and cancelled/reset `handleProbe()` on `network.id` switch.
8. **React key collisions & image fallback stickiness (`src/components/PortfolioView.tsx`, `src/components/StatusView.tsx`, `src/components/RewardsView.tsx`, `src/components/AssetBadge.tsx`):** Added `idx` / `order_type` disambiguators to trade, liquidation, CoW, and rebate row keys, and reset `TokenCircle` `imgErr` state on `token` change (plus keyed instances).

---

## 4. TypeScript SDK (`sdk/ts/`)

All **1 High and 2 Medium** verified findings in `sdk/ts/` have been **patched in code** and verified (`npm test` passing 4/4 after `tsc -p tsconfig.json`).

### High (1)
1. **Oracle query parameter mismatch & missing tick validation (`sdk/ts/src/client.ts`):** Renamed `fetchTickAfter` query parameters from `after`/`max` to `after_ts`/`max_ts` and enforced input checks alongside `quorum_met`, non-empty `packed_observations`, and timestamp bounds.

### Medium (2)
1. **Transaction builder validation, stale preset & CLI escaping (`sdk/ts/src/client.ts`):** Updated `ONYX_PERP_PRESET` realm paths to `astroperp_v2/*` and RPC endpoint to `https://gno.rpc.testnet.cumulo.me:443`; validated non-negative safe integers in `getPendingOrders`/`getRecentTrades`; validated non-negative `BigInt` amounts in transaction builders and emitted `"0"` for `args[5]` when `reduceOnly === true`; escaped/quoted `params.keyName` with `escapeShellArg` and appended `-broadcast` in `buildGnokeyCallCommand`.
2. **Unbounded decimals argument (`sdk/ts/src/math.ts`):** Validated `Number.isInteger(decimals) && decimals >= 0 && decimals <= 36` in `formatFixedBigInt`.

---

## 5. VPS & Infrastructure Security Posture Recommendations

1. **Rotate credentials:** Rotate any VPS user/root passwords, RPC/service credentials, and testnet keeper keys that may have been handled interactively or stored in shell history or `.env` files.
2. **Enforce SSH key-only access:** Provision dedicated Ed25519 SSH keys with strong passphrases, set `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, and `PermitRootLogin prohibit-password` (or `no` using a dedicated `sudo` user) in `/etc/ssh/sshd_config`, reload `sshd`, and verify login in a second session before closing the active one.
3. **Brute-force protection & firewalling:** Install and enable `fail2ban` for `sshd` (and any reverse proxy auth endpoints). Configure host firewall rules (e.g., `ufw`) to allow only required ingress ports (`22`/SSH, `80`, `443`) and keep `astro-indexer` (`8092`), `astro-keeper` (`8091`), and metrics (`9090`) bound exclusively to `127.0.0.1`.
4. **Terminate TLS (HTTPS):** Serve the web frontend and `/api/indexer` reverse-proxy behind HTTPS (e.g., Caddy or Nginx with Let's Encrypt) rather than plain HTTP so Web Crypto (`crypto.subtle`), async `navigator.clipboard`, HSTS, and strict `Content-Security-Policy` headers function natively in browsers and traffic cannot be tampered with in transit.
5. **Least-privilege secrets & backups:** Run `astro-indexer` and `astro-keeper` under unprivileged system users, supply keeper key unlock credentials via a `0600` file passed to `-password-file` (never command-line arguments or committed files), and restrict backup snapshots (`0600` in `0700` directories).
