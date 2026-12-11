# Gno.land Ecosystem Grant Proposal — AstroPerp

## Project Summary
**AstroPerp** brings a production-grade, oracle-backed Perpetual Futures protocol to **Gno.land** (`onyx-1` testnet and upcoming mainnet), powered by **AstroOracle v2**. It enables leveraged long/short trading (`BTC-USD`, `ETH-USD`, `ATOM-USD`, `GNOT-USD`) with isolated margin, dual collateral (`aUSDC` + native `ugnot`), and a capital-efficient single-asset `ALP` liquidity vault.

## Why Gno.land Needs AstroPerp
1. **Flagship Consumer for AstroOracle v2:** Demonstrates real-time Bolt/Pull Ed25519 batch verification in high-throughput DeFi execution (`ExecuteOrderBatch`, `LiquidateBatch`).
2. **Native GNOT Utility:** Traders can post native `ugnot` (85% collateral factor) directly as margin without wrapping, while an automated `BuyTreasuryUgnot` path lets the vault rebalance collateral composition.
3. **Zero-Bloat Deterministic Architecture:** Built with clean separation between pure stateless libraries (`p/astroperp/{fp,ledger,types,math}`) and audited realm entrypoints (`r/astroperp/{ausdc,oracle_adapter,lp_vault,engine}`), achieving $O(1)$ aggregate unrealized PnL tracking for vault NAV calculations.

## Delivered Stack (Tracks A + B + C)
- **Track A (On-Chain Core):**
  - 192-bit fixed-point library (`fp`), AVL-backed storage cleanup (`ledger`), skew impact & funding/borrowing math (`math`).
  - Full `engine`, `lp_vault`, `oracle_adapter`, and `ausdc` realms passing unit & multi-actor E2E filetests.
- **Track B (Infrastructure, SDK & UI):**
  - Pure Go 1.25 stdlib `astro-keeper`, `astro-indexer`, and Prometheus monitoring stack with zero external Go modules.
  - Zero-dependency TypeScript SDK (`sdk/ts`) and full React trading terminal (`web`) with Adena wallet signing and TradingView Lightweight Charts.
- **Track C (Advanced Risk & PoR):**
  - Dual-collateral `ugnot` margin, `oracle_adapter` GnoSwap `TWAPReader` + ring-buffer cross-checks, and `astro-solvency` stateless Proof-of-Reserves daemon.

## Milestones
1. **Milestone 1 (Complete):** Local implementation, math parity fuzzing, E2E GnoVM filetests, Onyx staging pipeline (`deploy-onyx.ps1`), TypeScript SDK, and trading terminal build.
2. **Milestone 2 (Onyx Testnet Deployed — Hosting & Campaign Remaining):** All 8 packages and realms deployed `[ACTIVE]` on `onyx-1`, bootstrapped across 4 perpetual markets (`BTC-USD` 25x, `ETH-USD` 20x, `ATOM-USD` 10x, `GNOT-USD` 5x) and 5 oracle feeds; Docker packaging, RPC failover, and trading UX upgraded. Remaining: 24/7 VPS hosting of keeper/indexer stack, public frontend deployment, and public testnet trading campaign.
3. **Milestone 3 (External Audit & Mainnet Readiness):** Third-party formal review of `p/astroperp/fp`, `r/astroperp/engine`, and `r/astroperp/lp_vault`, followed by Gno.land mainnet genesis/launch deployment.

## Live Onyx Testnet (`onyx-1`) Deployment
- **Namespace:** `g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x`
- **Active Packages & Realms:**
  - `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/fp` (deploy height `#1773658`, enabled `#1773666`)
  - `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/types` (deploy height `#1773664`, enabled `#1773675`)
  - `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/math` (deploy height `#1773667`, enabled `#1773680`)
  - `gno.land/p/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/ledger` (deploy height `#1773902`)
  - `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/ausdc` (deploy height `#1773916`) — https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/ausdc
  - `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/oracle_adapter` (deploy height `#1773930`) — https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/oracle_adapter
  - `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/lp_vault` (deploy height `#1773941`, `SelfAddress`: `g1qrjuater7484gm0jnl9pvfumfn56m2atg2nr94`) — https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/lp_vault
  - `gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/engine` (deploy height `#1773954`, `SelfAddress`: `g1x2vllrnxf7qrqgcej6yma2wzj8gtjunxuvdch0`) — https://onyx.testnets.gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp/engine
- **Verified Bootstrap State:** `100,000 aUSDC` LP pool (`100000000000`), `10,000 aUSDC` insurance fund (`10000000000`), 4 perpetual markets, 5 AstroOracle feeds (`max_age_sec=120`), and `lp_vault.CheckInvariants() == nil`.
- **Observed Price Feed Performance:** AstroOracle Bolt SSE `/api/bolt/v1/stream` (`P50` 183–193ms, `P95` 214–246ms in browser), `/api/bolt/v1/ticks` (`p50=232.2ms`, `p95=256.4ms`), and `/api/pull/v1/prices` (`p50=228.0ms`, `p95=237.6ms`).
