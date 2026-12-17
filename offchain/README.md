# AstroPerp Off-Chain Services (`offchain/`)

Pure **Go 1.25 standard library** (`CGO_ENABLED=0`, zero external module dependencies) automation, indexing, RFQ quoting, Proof-of-Reserves auditing, and cross-language math fuzzing stack for **AstroPerp v3.1**.

---

## Binaries (`cmd/`)

| Binary | Default Listen | Responsibility | Key Endpoints |
| :--- | :--- | :--- | :--- |
| **`astro-keeper`** | `127.0.0.1:8091` | Polls AstroOracle Bolt/Pull feeds, executes mature commit-reveal orders (`ExecuteOrderBatch`), triggers conditional orders, settles 2-phase LP queue requests (`ExecuteLPBatch`), runs soft/hard liquidations (`LiquidateBatch`), settles funding, and triggers treasury rebalances. **Defaults to `-dry-run=true`.** | `/health`, `/metrics` |
| **`astro-indexer`** | `127.0.0.1:8092` | Scans committed Gno block events and realm snapshots into an atomic compacted append-log store (`0700`/`0600`) and serves REST + SSE data to the Web UI. | `/health`, `/metrics`, `/v1/markets`, `/v1/trades`, `/v1/orders`, `/v1/lp-requests`, `/v1/positions/{addr}`, `/v1/candles/{market}`, `/v1/funding/{market}`, `/v1/vault/stats`, `/v1/leaderboard`, `/v1/stream` |
| **`astro-rfq-quoter`** | `127.0.0.1:8093` | Serves `ASTROPERP_RFQ_V1` Ed25519-signed maker quotes with configurable bid/ask spread, TTL, open notional cap, optional Bearer token auth, and per-IP rate limiting. | `/health`, `/metrics`, `/v1/info`, `/v1/quote` |
| **`astro-solvency`** | `127.0.0.1:8094` (optional `-listen`) | Fetches fresh oracle batches, verifies `ExportSolvencyStatelessJSON` and `lp_vault.CheckInvariants()`, and outputs `ASTRO_POR_V1` SHA-256 reserve digests. | `/health`, `/metrics` |

---

## Build, Test & Fuzz Locally

```powershell
Set-Location .\offchain
$env:CGO_ENABLED = "0"

go vet ./...
go test -v -count=1 ./...
go test ./pkg/mathfuzz -fuzz=FuzzMulDivU128x64 -fuzztime=5s
go test ./pkg/mathfuzz -fuzz=FuzzPositionPnL -fuzztime=5s
go build ./...
```

---

## Environment Templates & Security Defaults

Configuration templates live under `deploy/`:
- **Gno.land Mainnet (`gnoland-1` + `aUSDb`):** [`deploy/.env.mainnet.example`](deploy/.env.mainnet.example)
- **Onyx Testnet (`onyx-1` + `aUSDC`):** [`deploy/.env.onyx.example`](deploy/.env.onyx.example)

Key security protections enforced in code and Compose manifests:
- `astro-keeper` and `docker-compose.yml` default to `-dry-run=true`; running `-dry-run=false` without `-key` / `ASTROPERP_KEEPER_KEY` fails fast at startup.
- Keeper unlock passwords can be supplied via `-password-file` / `ASTROPERP_KEEPER_PASSWORD_FILE` (validated for `0600` file permissions on Unix).
- All containers bind ports strictly to `127.0.0.1` (`8091`, `8092`, `8093`, `8094`, Prometheus `9090`); enable Caddy reverse proxy via `docker compose --profile proxy up -d`.
- Services verify the target `ChainID` (`gnoland-1` or `onyx-1`) against RPC `/status` on startup before polling or broadcasting.
