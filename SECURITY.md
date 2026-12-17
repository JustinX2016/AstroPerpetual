# Security Policy

## Supported Deployments

Only the active **`astroperp_v3`** deployments and the current `main` branch off-chain/frontend components are actively supported with security updates:

| Component | Environment | Status | Notes |
| :--- | :--- | :--- | :--- |
| On-chain Core (`astroperp_v3/lp_vault`, `astroperp_v3/engine`) | `gnoland-1` (Mainnet) | Supported (Immutable) | Wired to `astrousd_beta/ausd` (`aUSDb`) & `astroperp_v2/oracle_adapter` |
| On-chain Core (`astroperp_v3/{engine,lp_vault,ausdc,oracle_adapter}`) | `onyx-1` (Testnet) | Supported (Immutable) | Public testnet environment |
| Legacy `astroperp_v1` / `astroperp_v2` engine & vault realms | `onyx-1` | Deprecated | Superseded by `astroperp_v3` |
| Off-Chain Go Services (`offchain/`) | Mainnet / Onyx | Supported | Pure Go 1.25 stdlib (`CGO_ENABLED=0`) |
| TypeScript SDK (`sdk/ts/`) & Web Terminal (`web/`) | Mainnet / Onyx | Supported | Served live at `https://perp.astroteam.site` |

> **On-Chain Immutability Notice:** Deployed Gno.land realms are immutable. Critical issues discovered in immutable realms must be mitigated via Guardian/Admin emergency controls (`EmergencyPause`, `SetCloseOnly`), parameter timelocks, or redeployment under a versioned realm prefix paired with state/liquidity migration where applicable.

---

## Reporting a Vulnerability

**Please do not open public GitHub issues for suspected security vulnerabilities.**

If you discover a potential vulnerability in the Gno smart contracts, off-chain Go services, TypeScript SDK, or web application:

1. Use **GitHub Private Vulnerability Reporting** (`Security` tab -> `Report a vulnerability` on [https://github.com/JustinX2016/AstroPerpetual](https://github.com/JustinX2016/AstroPerpetual)).
2. Include the affected component and realm path (or commit hash), reproduction steps or proof-of-concept (preferably a minimal Gno `filetest` or Go unit test), and estimated financial or operational impact.
3. Never test exploits against live Mainnet (`gnoland-1`) user funds or third-party infrastructure; verify contract findings locally using `gno test ./p/astroperp/... ./r/astroperp/...`.

---

## Security Audits & Hardening Documentation

- **Full-Stack Security Audit & Remediation Report:** [docs/SECURITY_AUDIT_2026-12-11.md](docs/SECURITY_AUDIT_2026-12-11.md)
- **Protocol Security Invariants & Pre-/Post-Mainnet Checklist:** [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md)
- **Risk Model & Solvency Specification:** [docs/TOKENOMICS_RISK.md](docs/TOKENOMICS_RISK.md)
