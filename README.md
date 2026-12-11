# AstroPerp — Oracle-Based Perpetual Futures on Gno.land (Onyx Testnet)

AstroPerp is a full-stack decentralized Perpetual Futures protocol built on **Gno.land** (`onyx-1`), tightly integrated with the live **AstroOracle v2** low-latency Bolt/Pull threshold-signed price feed (`g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2`).

It combines **Tracks A + B + C** in a single monorepo:
- **Track A (Core Perpetuals Engine & Single-Asset LP Vault):** Isolated-margin perpetuals (`BTC-USD`, `ETH-USD`, `ATOM-USD`, `GNOT-USD`) backed by an `aUSDC` / `ALP` liquidity vault with $O(1)$ aggregate unrealized PnL accounting, 2-phase commit-reveal market orders (anti-free-option lock), limit/TP/SL orders, skew-based price impact, continuous skew funding, borrowing fees, batch execution, and batch liquidation.
- **Track B (Off-Chain Go Stack + TypeScript SDK + Trading Terminal UI):** Zero-dependency pure Go stdlib keeper (`astro-keeper`), indexer (`astro-indexer`), stateless solvency checker (`astro-solvency`), 192-bit math parity fuzzers (`pkg/mathfuzz`), zero-dep TypeScript SDK (`sdk/ts`), and a React + Lightweight Charts trading terminal (`web`).
- **Track C (Dual-Collateral `ugnot`, Treasury Rebalance, TWAP Guard & Proof-of-Reserves):** Native `ugnot` collateral with an 85% collateral factor alongside `aUSDC`, treasury `ugnot` rebalance swap (`BuyTreasuryUgnot`), optional GnoSwap `TWAPReader` + ring-buffer deviation protection (`oracle_adapter`), and stateless Proof-of-Reserves solvency digests (`ExportSolvencyStatelessJSON` + `astro-solvency`).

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
│   ├── cmd/                  # astro-keeper, astro-indexer, astro-solvency
│   ├── pkg/                  # gno, oracle, store, keeper, indexer, mathfuzz
│   └── deploy/               # Dockerfiles, compose, Caddyfile, Prometheus + alerts
├── sdk/ts/                   # Zero-runtime-dependency TypeScript SDK
├── web/                      # React + Vite + Adena wallet + Lightweight Charts v5 UI
├── scripts/
│   ├── sync-astrooracle.ps1  # Syncs AstroOracle v2 non-test files from ../AstroOracle
│   ├── deploy-onyx.ps1       # Pre-flight tests, namespace staging, addpkg & -Bootstrap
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

## Deploying to Gno.land Onyx Testnet (`onyx-1`)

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
