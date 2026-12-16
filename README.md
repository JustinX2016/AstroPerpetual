# AstroPerp v3.1 — Deterministic Perpetual Futures on Gno.land

![AstroPerp Full-Stack Architecture](docs/assets/astroperp-architecture.svg)

AstroPerp is a full-stack decentralized Perpetual Futures protocol built on **Gno.land** (`onyx-1` live `astroperp_v3`, with `gnoland-1` Mainnet deployment scripts ready and realms pending GPAS enablement), tightly integrated with **AstroOracle v2** low-latency Bolt/Pull Ed25519 threshold-signed price feeds (`g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2`).

It combines **Tracks A + B + C** plus **Engine v3.1** upgrades in a single monorepo:
- **Track A & Engine v3.1 (Core Perpetuals & Two-Tranche ALP Vault):** Isolated-margin USD and synthetic ratio perpetuals across 7 markets (`BTC-USD`, `ETH-USD`, `ATOM-USD`, `GNOT-USD`, `SOL-USD`, `ETH/BTC`, `GNOT/ATOM`) backed by a Senior (`sALP`) / Junior (`ALP`) Two-Tranche `aUSDC` vault with $O(1)$ aggregate unrealized PnL accounting, 2-phase commit-reveal market orders and 2-phase LP queue (`RequestLPDeposit` / `RequestLPWithdraw`), CoW frequent batch netting, Signed Ed25519 RFQ execution (`FillRFQQuote`), Zero-Upfront `PNL_SHARE` fee mode, Skew Loss Rebate Pool, Soft Partial Liquidation (`25%` chunks), limit/TP/SL orders, continuous skew funding, and batch liquidation.
- **Track B (Off-Chain Go Stack + TypeScript SDK + Trading Terminal UI):** Zero-dependency pure Go stdlib keeper (`astro-keeper`), indexer (`astro-indexer`), signed Ed25519 RFQ quoter (`astro-rfq-quoter`), stateless solvency checker (`astro-solvency`), 192-bit math parity fuzzers (`pkg/mathfuzz`), zero-dep TypeScript SDK (`sdk/ts`), and a lazy-chunked React + Lightweight Charts v5 trading terminal (`web`) with multi-language support (EN/VI/ZH/TR).
- **Track C (Dual-Collateral `ugnot`, Treasury Rebalance, TWAP Guard & Proof-of-Reserves):** Native `ugnot` collateral with an 85% collateral factor alongside `aUSDC`, isolated `ugnot` collateral accounting, treasury `ugnot` rebalance swap (`BuyTreasuryUgnot`), optional GnoSwap `TWAPReader` + ring-buffer deviation protection (`oracle_adapter`), and stateless Proof-of-Reserves solvency digests (`ExportSolvencyStatelessJSON` + `astro-solvency`).

---

## Repository Structure

```text
AstroPerpetual/
├── gno/
│   ├── gnowork.toml
│   ├── p/astroperp/          # Pure Gno libraries (fp, ledger, types, math)
│   ├── r/astroperp/          # On-chain realms (ausdc, oracle_adapter, lp_vault, engine)
│   ├── p/astrooracle/        # Synced AstroOracle v2 pure packages + gnoswap_twap
│   ├── r/astrooracle/        # Synced AstroOracle v2 oracle_v2 mirror for local tests
│   └── p/nt/avl/v0/          # Local stdlib mirror for offline gno test / gno list
├── offchain/                 # Pure Go 1.25 stdlib (CGO_ENABLED=0, zero third-party deps)
│   ├── cmd/                  # astro-keeper, astro-indexer, astro-rfq-quoter, astro-solvency
│   ├── pkg/                  # gno, oracle, store, keeper, indexer, rfq, mathfuzz
│   └── deploy/               # Dockerfiles, compose, Caddyfile, Prometheus + alerts
├── sdk/ts/                   # Zero-runtime-dependency TypeScript SDK
├── web/                      # React + Vite + Adena wallet + Lightweight Charts v5 UI
├── scripts/
│   ├── sync-astrooracle.ps1  # Syncs AstroOracle v2 non-test files from ../AstroOracle
│   ├── deploy-onyx.ps1       # Pre-flight tests, namespace staging, addpkg & -Bootstrap
│   ├── deploy-mainnet.ps1    # Mainnet (gnoland-1) staging & deployment script
│   ├── bootstrap-mainnet.ps1 # Mainnet cross-wire & 7-market bootstrap script
│   └── run-local.ps1         # Runs indexer, keeper (dry-run default), and web UI
└── docs/                     # Architecture, Tokenomics/Risk, Security Checklist, Grant Proposal
```

---

## Quick Verification (Local)

### 1. Gno Smart Contracts & Staging
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Namespace "g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x" `
  -StageOnly
```
This runs `gno test -v ./p/astroperp/... ./r/astroperp/...`, rewrites package namespaces into `build/onyx/gno`, scans for unrewritten imports, and verifies the staged dependency graph with `gno list ./...`.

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
Set-Location .\sdk\ts
npm install
npm test

Set-Location ..\web
npm install
npm run build
```

---

## Deployment Environments

- **Onyx Testnet (`onyx-1`, `astroperp_v3`) — Live:** Full protocol stack deployed and served at `https://perp.astroteam.site`.
- **Gno.land Mainnet (`gnoland-1`, `nym-astro000/astroperp_v2`) — Parked / Pending GPAS Enablement:** Full P0–P3 8-package stack submitted at blocks `2324128–2324142`; `scripts/deploy-mainnet.ps1` and `scripts/bootstrap-mainnet.ps1` plus SDK/UI presets are aligned to `nym-astro000/astroperp_v2`.

Always simulate before broadcasting:

```powershell
# 1. Dry-run transaction simulation
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Namespace "<your-bech32-namespace>" `
  -KeyName "<your-gnokey-name>" `
  -SimulateOnly

# 2. Live deploy + cross-wire realms + register 4 markets + seed 100k aUSDC LP / 10k Insurance
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-onyx.ps1 `
  -Namespace "<your-bech32-namespace>" `
  -KeyName "<your-gnokey-name>" `
  -Bootstrap
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TOKENOMICS_RISK.md](docs/TOKENOMICS_RISK.md), [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md), and [docs/GRANT_PROPOSAL.md](docs/GRANT_PROPOSAL.md) for full specifications.
