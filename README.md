# AstroPerp v3.1 — Deterministic Perpetual Futures on Gno.land

![AstroPerp Full-Stack Architecture](docs/assets/astroperp-architecture.svg)

**AstroPerp** is a full-stack, oracle-backed Perpetual Futures protocol built on **Gno.land**, powered by **AstroOracle v2** threshold-signed Bolt/Pull price feeds and settled in **Astro aUSD Beta (`aUSDb`)** and native **`ugnot`** on **Gno.land Mainnet (`gnoland-1`)**, with a live companion deployment on **Onyx Testnet (`onyx-1`)** using faucet-enabled `aUSDC`.

It unifies **Tracks A + B + C** and **Engine v3.1** protocol upgrades in a single monorepo:

- **Live Trading Terminal:** [https://perp.astroteam.site](https://perp.astroteam.site)
- **Mint Mainnet Settlement Collateral (`aUSDb`):** [https://stable.astroteam.site](https://stable.astroteam.site)
- **License:** [Apache-2.0](LICENSE)

---

## Live Endpoints & Deployment Overview

| Environment | Status | Settlement Stablecoin | Primary Oracle APIs | Public Interface / Explorer |
| :--- | :--- | :--- | :--- | :--- |
| **Gno.land Mainnet (`gnoland-1`)** | **Live & Enabled (Default)** | **Astro aUSD Beta (`aUSDb`)** (`1e6`, 100% CF) + native `ugnot` (85% CF) | Bolt: `https://astroteam.site/api/mainnet/bolt`<br>Pull: `https://astroteam.site/api/mainnet/pull` | App: [perp.astroteam.site](https://perp.astroteam.site)<br>Engine: [gno.land/r/nym-astro000/astroperp_v3/engine](https://gno.land/r/nym-astro000/astroperp_v3/engine) |
| **Onyx Testnet (`onyx-1`)** | **Live 24/7** | **Testnet `aUSDC`** (`1e6`, public faucet) + native `ugnot` (85% CF) | Bolt: `https://astroteam.site/api/bolt`<br>Pull: `https://astroteam.site/api/pull` | Engine: [onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine](https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine) |

> **Collateral Compatibility Note:** On-chain order and margin functions retain `"ausdc"` as the canonical quote-collateral identifier across both Mainnet (`aUSDb` via `grc20/v0` `CallerTeller`) and Onyx Testnet (`aUSDC`). SDK builders (`@astroperp/sdk`) and the Web UI preserve `"ausdc"` on the wire while displaying `aUSDb` on Mainnet.

---

## Core Protocol Capabilities (Tracks A + B + C & Engine v3.1)

### Track A & Engine v3.1 — On-Chain Perpetuals & Two-Tranche Vault
- **7 Perpetual Markets:** 4 USD-quoted perpetuals (`BTC-USD` 25x, `ETH-USD` 20x, `ATOM-USD` 10x, `GNOT-USD` 5x) and 3 synthetic cross-asset Ratio perpetuals (`ETH-BTC` 20x, `GNOT-ATOM` 5x, `BTC-GNOT` 5x) with bounded leg timestamp skew (`<= 3s`).
- **Two-Phase Commit-Reveal Market Execution:** Traders lock collateral at `CommitHeight` and orders become eligible only after `MinDelayBlocks` (`1` block) within tight causal bounds (`MaxTickOffsetSec = 6s`, `MaxSettleWindowSec = 45s` on Mainnet), blocking oracle front-running and free-option cancellation.
- **CoW Batch Netting & Anti-Wash Guards:** Opposing flow in `ExecuteOrderBatch` nets internally prior to vault liquidity impact with a `50%` CoW fee discount governed by rolling trader caps (`$250,000` / `3600s`) and trader/flip/pair cooldowns.
- **Signed Off-Chain RFQ (`ASTROPERP_RFQ_V1`):** Atomic settlement of Ed25519-signed maker quotes (`FillRFQQuote`) inside a `100 bps` oracle deviation collar (`2 bps` taker / `1 bps` maker fee) with zero skew impact.
- **Zero-Upfront `PNL_SHARE` & Skew Loss Rebates:** Traders can choose `PNL_SHARE` (`0%` open fee, `15%` fee on winning closes above a flat floor, `300s` min-hold, `25%` skew cap) or `STANDARD` (`FLAT`) with a `50%` counter-skew open discount and a Skew Loss Rebate Pool (`20%` realized loss rebate after `300s` min-hold, funded by `5%` of fees + `10%` of diverted skew funding).
- **Soft Partial Liquidation:** Unhealthy positions between `1.0x` and `1.5x` maintenance margin trigger `25%` partial trims before reaching hard liquidation.
- **Two-Tranche `sALP` / `ALP` Vault & 2-Phase LP Queue:** Senior (`sALP`: `0.50x` fee weight, `0.30x` PnL gain weight) and Junior (`ALP`: `1.00x` weight, Junior-first loss absorption, `20%` minimum Junior cushion with linear recapitalization throttle) operate with $O(1)$ aggregate unrealized PnL accounting, `15m` withdrawal cooldowns, initial deposit dust-attack protection (`MinInitialLPDepositAusdc = 1.00`, `DeadLPShares = 1,000` burned), and 2-phase LP commit-reveal queues (`RequestLPDeposit` / `RequestLPWithdraw`).

### Track B — Pure Go Off-Chain Stack, TypeScript SDK & Web Terminal
- **Zero-Dependency Go 1.25 Services (`offchain/`):** Pure stdlib (`CGO_ENABLED=0`) `astro-keeper`, `astro-indexer` (REST + SSE), `astro-rfq-quoter`, `astro-solvency`, Prometheus metrics/alerts, Caddy reverse proxy, and 192-bit cross-language math fuzzers (`pkg/mathfuzz`).
- **Zero-Runtime-Dependency TypeScript SDK (`sdk/ts/`):** `@astroperp/sdk` provides Mainnet (`aUSDb`) and Onyx presets, `vm/qeval` state decoders, fixed-point `BigInt` math helpers, and atomic multi-message Adena builders.
- **Trading Terminal (`web/`):** React 19 + Vite 6 + Lightweight Charts v5 terminal with Adena wallet integration and 4 UI localizations (`EN` default, `VI`, `ZH`, `TR`).

### Track C — Dual Collateral (`ugnot`), Solvency Queue & Proof-of-Reserves
- **Native `ugnot` Collateral & Isolated Reserve:** Traders can post native `ugnot` (`85%` collateral factor) bounded by global (`20%` of OI), per-market (`25%`), and treasury (`250,000 GNOT`) risk caps, alongside `BuyTreasuryUgnot` / `RebalanceInsuranceUgnot` swaps (`0.50%` discount).
- **Unpaid Profit Claim Queue & Stateless PoR:** Protects vault cash during acute liquidity spikes with prioritized `ClaimUnpaidProfit` payouts and `ExportSolvencyStatelessJSON` + `ASTRO_POR_V1` canonical digests.
- **Governance & Timelocks:** Two-step `ProposeAdmin` / `AcceptAdmin` handover, dedicated Guardian `EmergencyPause`, and configurable Vault Timelock (`up to 7 days`).

---

## Verified Live Deployments

### 1. Gno.land Mainnet (`gnoland-1` — Primary Default)

- **RPC:** `https://rpc.gno.land:443`
- **Deployer / Admin Namespace:** `nym-astro000` (`g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`)

| Component | Version | Chain Path / Address | Deploy Height | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Pure Math (`fp`)** | `v2` (reused) | `gno.land/p/nym-astro000/astroperp_v2/fp` | `2324128` | Enabled |
| **Pure Ledger (`ledger`)** | `v2` (reused) | `gno.land/p/nym-astro000/astroperp_v2/ledger` | `2324130` | Enabled |
| **Pure Types (`types`)** | `v2` (reused) | `gno.land/p/nym-astro000/astroperp_v2/types` | `2324131` | Enabled |
| **Pure Engine Math (`math`)** | `v2` (reused) | `gno.land/p/nym-astro000/astroperp_v2/math` | `2324132` | Enabled |
| **Oracle Adapter (`oracle_adapter`)** | `v2` (reused) | `gno.land/r/nym-astro000/astroperp_v2/oracle_adapter` | `2324138` | Enabled |
| **LP Vault (`lp_vault`)** | `v3.1` | `gno.land/r/nym-astro000/astroperp_v3/lp_vault`<br>`g1z25hdsy09eu2r8kljrtqdlrmq0xld8nf3gdjj8` | `2345382` | Enabled & Bootstrapped |
| **Perp Engine (`engine`)** | `v3.1` | `gno.land/r/nym-astro000/astroperp_v3/engine`<br>`g15zlyas2e0q6rxfpvgxm48kj337j5c2l0f0hwfj` | `2345384` | Enabled & Bootstrapped |
| **Astro aUSD Beta (`ausd`)** | `grc20/v0` | `gno.land/r/nym-astro000/astrousd_beta/ausd`<br>`g1lrrm0mpnc7q0s8vzmr0qere6j65c5u5nr00mcq` | External (`astrousd_beta`) | Enabled |
| **Astro aUSD CDP Engine** | `astrousd_beta` | `gno.land/r/nym-astro000/astrousd_beta/cdp_engine` | External (`astrousd_beta`) | Enabled |
| **AstroOracle v2 & PoR** | `v2` | `gno.land/r/nym-astro000/astrooracle/oracle_v2`<br>`gno.land/r/nym-astro000/astrooracle/por_v2` | External (`astrooracle`) | Enabled |

### 2. Onyx Testnet (`onyx-1` — Live)

- **RPC:** `https://gno.rpc.testnet.cumulo.me:443` (fallbacks: `https://gnoland-testnet-rpc.itrocket.net:443`, `https://rpc.onyx.testnets.gno.land:443`)
- **Pure Packages:** `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/{fp,ledger,types,math}`
- **Realms (`astroperp_v3`):** `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/{engine,lp_vault,ausdc,oracle_adapter}`
- **AstroOracle v2 & PoR:** `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/{oracle_v2,por}`

---

## Repository Structure

```text
AstroPerpetual/
├── README.md                        # Repository overview, live deployments & quickstart
├── SECURITY.md                      # Vulnerability disclosure policy & supported versions
├── LICENSE                          # Apache-2.0 license
├── gno/
│   ├── gnowork.toml                 # Gno workspace manifest
│   ├── p/astroperp/                 # Pure Gno libraries (fp, ledger, types, math)
│   ├── r/astroperp/                 # On-chain realms (ausdc, oracle_adapter, lp_vault, engine)
│   ├── p/astrooracle/               # Synced AstroOracle v2 pure packages + gnoswap_twap
│   ├── r/astrooracle/               # Synced AstroOracle v2 mirror for local gno tests
│   └── p/nt/avl/v0/                 # Local AVL mirror for offline gno test / gno list
├── offchain/                        # Pure Go 1.25 stdlib stack (CGO_ENABLED=0)
│   ├── README.md                    # Operator & developer guide for Go services
│   ├── cmd/                         # astro-keeper, astro-indexer, astro-rfq-quoter, astro-solvency
│   ├── pkg/                         # gno, oracle, store, keeper, indexer, rfq, mathfuzz
│   └── deploy/                      # Dockerfiles, compose, Caddyfile, Prometheus + .env examples
├── sdk/ts/                          # Zero-runtime-dependency TypeScript SDK (@astroperp/sdk)
│   └── README.md                    # SDK quickstart, queries & Adena builders
├── web/                             # React 19 + Vite 6 + Lightweight Charts v5 UI
│   └── README.md                    # Frontend setup, network config & localization guide
├── scripts/
│   ├── deploy-mainnet.ps1           # Mainnet staging, namespace rewriting & addpkg script
│   ├── bootstrap-mainnet.ps1        # Idempotent Mainnet wiring & 7-market bootstrap
│   ├── deploy-onyx.ps1              # Onyx testnet staging, deploy & bootstrap script
│   ├── rotate-admin.ps1             # Two-step ProposeAdmin / AcceptAdmin / SetGuardian helper
│   ├── sync-astrooracle.ps1         # Syncs upstream AstroOracle v2 packages for tests
│   └── run-local.ps1                # Starts local indexer, keeper (dry-run default), and web UI
└── docs/
    ├── ARCHITECTURE.md              # Full-stack topology, Gno realms & execution lifecycles
    ├── TOKENOMICS_RISK.md           # Market params, fee waterfall, two-tranche LP & risk model
    ├── SECURITY_CHECKLIST.md        # Protocol invariants, hardening controls & roadmap
    ├── SECURITY_AUDIT_2026-12-11.md # Full-stack internal audit report & resolution status
    ├── GRANT_PROPOSAL.md            # Ecosystem overview, milestones & performance metrics
    └── assets/                      # Architecture diagrams (SVG & PNG)
```

---

## Local Verification & Quickstart

### 1. Gno Smart Contracts & Staging

Run all unit suites (`fp`, `ledger`, `math`) and all 12 `engine` E2E filetests, then verify namespace rewriting and dependency resolution (`gno list ./...`):

```powershell
# Run full Gno unit + filetest suites
Set-Location .\gno
gno test -v ./p/astroperp/... ./r/astroperp/...
Set-Location ..

# Stage Mainnet astroperp_v3 namespaces & verify dependency graph without broadcasting
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-mainnet.ps1 `
  -Namespace "nym-astro000" `
  -Prefix "astroperp_v3" `
  -BasePrefix "astroperp_v2" `
  -StablecoinRealm "gno.land/r/nym-astro000/astrousd_beta/ausd" `
  -StageOnly
```

### 2. Off-Chain Go Services & Math Parity Fuzzing

```powershell
Set-Location .\offchain
$env:CGO_ENABLED = "0"
go vet ./...
go test -v -count=1 ./...
go test ./pkg/mathfuzz -fuzz=FuzzMulDivU128x64 -fuzztime=3s
go test ./pkg/mathfuzz -fuzz=FuzzPositionPnL -fuzztime=3s
go build ./...
```

### 3. TypeScript SDK & Web Frontend

```powershell
# Build and test @astroperp/sdk
Set-Location .\sdk\ts
npm install
npm test

# Type-check and build the React terminal
Set-Location ..\web
npm install
npm run build
```

---

## Deployment & Operations Workflows

Always run `-StageOnly` or `-SimulateOnly` before broadcasting state-changing transactions:

### Gno.land Mainnet (`gnoland-1` with Astro aUSD `aUSDb`)

```powershell
# 1. Simulate AstroPerp v3 deployment referencing astroperp_v2 pure/adapter packages and aUSDb
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-mainnet.ps1 `
  -Namespace "nym-astro000" `
  -Prefix "astroperp_v3" `
  -BasePrefix "astroperp_v2" `
  -StablecoinRealm "gno.land/r/nym-astro000/astrousd_beta/ausd" `
  -StablecoinSymbol "aUSDb" `
  -KeyName "<your-gnokey-name>" `
  -SimulateOnly

# 2. After GPAS enablement, idempotently wire vault <-> engine and configure all 7 markets
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-mainnet.ps1 `
  -Namespace "nym-astro000" `
  -Prefix "astroperp_v3" `
  -BasePrefix "astroperp_v2" `
  -StablecoinRealm "gno.land/r/nym-astro000/astrousd_beta/ausd" `
  -KeyName "<your-gnokey-name>"
```

### Onyx Testnet (`onyx-1`) & Admin Governance

```powershell
# Simulate or deploy + bootstrap on Onyx Testnet
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Namespace "<your-bech32-namespace>" `
  -KeyName "<your-gnokey-name>" `
  -SimulateOnly

# Two-step admin rotation & guardian delegation (defaults to -DryRun:$true)
powershell -ExecutionPolicy Bypass -File .\scripts\rotate-admin.ps1 `
  -Action Propose `
  -Candidate "<new-admin-g1-address>" `
  -KeyName "<current-admin-key>" `
  -ChainID "gnoland-1" `
  -Namespace "nym-astro000" `
  -Prefix "astroperp_v3"
```

---

## Documentation Index

| Document | Description |
| :--- | :--- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System topology, Gno package/realm design, `aUSDb` integration, CoW/RFQ/LP lifecycles & off-chain stack |
| [docs/TOKENOMICS_RISK.md](docs/TOKENOMICS_RISK.md) | Complete 7-market parameter table, fee waterfall, `PNL_SHARE`, skew rebates, two-tranche `sALP`/`ALP`, `ugnot` caps & PoR |
| [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md) | Verified security invariants, P0–P3 hardening controls, operational safeguards & open governance items |
| [docs/SECURITY_AUDIT_2026-12-11.md](docs/SECURITY_AUDIT_2026-12-11.md) | Full-stack audit report (72 findings across Gno, Go, Web & SDK) and post-audit v3.1 resolution status |
| [docs/GRANT_PROPOSAL.md](docs/GRANT_PROPOSAL.md) | Protocol summary, ecosystem value on Gno.land, milestone delivery & observed oracle latency benchmarks |
| [SECURITY.md](SECURITY.md) | Security disclosure policy, supported deployments & immutability notes |
| [sdk/ts/README.md](sdk/ts/README.md) | `@astroperp/sdk` installation, presets, read queries, math helpers & Adena transaction builders |
| [offchain/README.md](offchain/README.md) | Configuration, CLI flags, HTTP/Prometheus routes & Docker Compose deployment for Go services |
| [web/README.md](web/README.md) | React trading terminal setup, `network-config.json` schema & multi-language UI guide |

---

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
