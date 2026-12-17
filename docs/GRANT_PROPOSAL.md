# Gno.land Ecosystem & Hackathon Overview — AstroPerp v3.1

## Project Summary
**AstroPerp** is a deterministic, oracle-backed Perpetual Futures protocol built natively for **Gno.land** — live on **Gno.land Mainnet (`gnoland-1`)** settled in **Astro aUSD Beta (`aUSDb`)** and native **`ugnot`**, and live 24/7 on **Onyx Testnet (`onyx-1`)** — powered by **AstroOracle v2**.

The live application is accessible at [https://perp.astroteam.site](https://perp.astroteam.site), paired directly with the Astro aUSD CDP minting portal at [https://stable.astroteam.site](https://stable.astroteam.site).

---

## Why AstroPerp Matters for Gno.land
1. **Production Mainnet Consumer for AstroOracle v2 & Astro aUSD (`aUSDb`):** Combines low-latency Bolt/Pull Ed25519 threshold-signed price verification (`oracle_v2`) with Gno.land's decentralized stablecoin (`astrousd_beta/ausd`) inside an end-to-end DeFi derivatives stack.
2. **Native GNOT Utility with Isolated Risk:** Traders can post native `ugnot` (`85%` collateral factor) directly as margin without wrapping, bounded by per-market (`25%`), global (`20%`), and treasury (`250,000 GNOT`) OI caps plus discounted `BuyTreasuryUgnot` vault rebalancing.
3. **Capital-Efficient Market Microstructure:** Combines 2-phase commit-reveal execution, CoW frequent batch netting with anti-wash guards, Signed Ed25519 RFQ (`ASTROPERP_RFQ_V1`), `$0`-upfront `PNL_SHARE` fees, counter-skew incentives + Skew Loss Rebate Pool, Soft Partial Liquidations (`25%` trims at `1.5x MMR`), and a Two-Tranche `sALP`/`ALP` liquidity vault with $O(1)$ aggregate unrealized PnL tracking.
4. **Zero-Bloat Deterministic Full Stack:** Pure stateless Gno math (`192`-bit fixed-point), zero-dependency Go 1.25 off-chain automation (`CGO_ENABLED=0`), zero-dependency TypeScript SDK (`@astroperp/sdk`), and a multi-language React trading terminal (`EN` / `VI` / `ZH` / `TR`).

---

## Delivered Stack (Tracks A + B + C & Engine v3.1)
- **Track A & Engine v3.1 (On-Chain Core):**
  - `gno/p/astroperp/`: `fp` (192-bit `MulDiv`), `ledger` (AVL-backed shares), `types`, and `math` (piecewise skew impact, funding/borrowing, ratio pricing, CoW batch clearing, soft partial liquidation, two-tranche splits).
  - `gno/r/astroperp/`: `engine`, `lp_vault`, `oracle_adapter`, and `ausdc` (plus Mainnet `grc20/v0` `CallerTeller` integration with `astrousd_beta/ausd`).
  - Verified across unit tests and **12/12** multi-actor GnoVM `engine` E2E filetests.
- **Track B (Off-Chain Infrastructure, SDK & UI):**
  - Pure Go 1.25 stdlib `astro-keeper`, `astro-indexer` (REST + SSE), `astro-rfq-quoter`, `astro-solvency`, Prometheus/Caddy deployment configs, and `pkg/mathfuzz` parity fuzzers (`>2.3M` runs).
  - Zero-runtime-dependency `@astroperp/sdk` and React 19 + Vite 6 + Lightweight Charts v5 web terminal.
- **Track C (Risk Isolation, Governance & Proof of Solvency):**
  - Dual collateral (`aUSDb`/`aUSDC` + `ugnot`), 2-phase LP commit-reveal queue, Unpaid Profit Claim Queue, Vault parameter timelocks, two-step admin handover, Guardian pause, ring-buffer / GnoSwap TWAP hooks, and stateless `ASTRO_POR_V1` solvency exports.

---

## Milestones

1. **Milestone 1 — Core Protocol & Verification (Completed):**
   - Built 192-bit Gno math, `engine`/`lp_vault`/`oracle_adapter`/`ausdc` realms, pure Go off-chain services, math fuzzing, `@astroperp/sdk`, and React terminal.
   - Completed full-stack internal security audit (`72` findings documented in [SECURITY_AUDIT_2026-12-11.md](SECURITY_AUDIT_2026-12-11.md)) and P0–P3 hardening (`v3.1`).
2. **Milestone 2 — Onyx Testnet & Gno.land Mainnet Launch (Completed):**
   - Deployed `astroperp_v3` across `onyx-1` with 24/7 VPS hosting of `astro-indexer`, `astro-keeper`, `astro-rfq-quoter`, `astro-solvency`, and public HTTPS terminal at `https://perp.astroteam.site`.
   - Deployed & enabled `astroperp_v3/lp_vault` (`#2345382`) and `astroperp_v3/engine` (`#2345384`) on **Gno.land Mainnet (`gnoland-1`)**, wired directly to live **Astro aUSD Beta (`aUSDb`)** (`astrousd_beta/ausd`) and **AstroOracle v2**, and bootstrapped all **7 markets** (`BTC-USD`, `ETH-USD`, `ATOM-USD`, `GNOT-USD`, `ETH-BTC`, `GNOT-ATOM`, `BTC-GNOT`) with `lp_vault.CheckInvariants() == nil`.
3. **Milestone 3 — Institutional Hardening & Ecosystem Growth (In Progress):**
   - Rotate realm ownership to cold/multisig governance and activate Mainnet Vault Timelock delay (`SetTimelockDelay`).
   - Enable GnoSwap CLMM `TWAPReader` cross-checks as Mainnet DEX liquidity deepens and onboard external RFQ makers.
   - Complete an independent third-party smart contract audit prior to scaling TVL and OI caps.

---

## Verified Live Deployments

### Gno.land Mainnet (`gnoland-1`)
- **Pure Packages (`astroperp_v2`, reused by `v3`):** `gno.land/p/nym-astro000/astroperp_v2/{fp,ledger,types,math}`
- **Oracle Adapter (`astroperp_v2`, reused by `v3`):** `gno.land/r/nym-astro000/astroperp_v2/oracle_adapter`
- **LP Vault (`astroperp_v3`):** `gno.land/r/nym-astro000/astroperp_v3/lp_vault` (`SelfAddress`: `g1z25hdsy09eu2r8kljrtqdlrmq0xld8nf3gdjj8`, deploy height `#2345382`)
- **Engine (`astroperp_v3`):** `gno.land/r/nym-astro000/astroperp_v3/engine` (`SelfAddress`: `g15zlyas2e0q6rxfpvgxm48kj337j5c2l0f0hwfj`, deploy height `#2345384`)
- **Settlement Token (Astro aUSD Beta `aUSDb`):** `gno.land/r/nym-astro000/astrousd_beta/ausd` (`g1lrrm0mpnc7q0s8vzmr0qere6j65c5u5nr00mcq`)
- **Oracle & PoR:** `gno.land/r/nym-astro000/astrooracle/{oracle_v2,por_v2}`

### Onyx Testnet (`onyx-1`)
- **Realms (`astroperp_v3`):** `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/{engine,lp_vault,ausdc,oracle_adapter}`
- **Oracle & PoR:** `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/{oracle_v2,por}`

### Observed AstroOracle v2 Latency Benchmarks (Testnet Baseline)
- **Bolt SSE Stream (`/api/bolt/v1/stream`):** `P50` `183–193ms`, `P95` `214–246ms` in browser
- **Bolt Snapshot Ticks (`/api/bolt/v1/ticks`):** `P50` `232.2ms`, `P95` `256.4ms`
- **Pull Aggregator (`/api/pull/v1/prices`):** `P50` `228.0ms`, `P95` `237.6ms`
