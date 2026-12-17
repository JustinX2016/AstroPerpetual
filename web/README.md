# AstroPerp Web Trading Terminal (`web/`)

React 19 + TypeScript + Vite 6 + TradingView Lightweight Charts v5 trading terminal for **AstroPerp v3.1**, served live at [https://perp.astroteam.site](https://perp.astroteam.site).

---

## Key Capabilities

- **Multi-Network Switcher:** Configured via [`public/network-config.json`](public/network-config.json) with **Gno.land Mainnet (`gnoland-1`, Astro aUSD `aUSDb`)** as default, alongside **Onyx Testnet (`onyx-1`, `aUSDC`)** and **Local Devnet (`dev`)**.
- **Adena Wallet Multi-Message Signing:** Builds atomic `Approve` + `CreateOrder` / `CreateOrderWithFeeMode` / `RequestLPDeposit` / `FillRFQQuote` transactions targeting the resolved `lp_vault` address and engine realm.
- **Full v3.1 Protocol Surface:** USD & Ratio Perpetuals, `STANDARD` / `PNL_SHARE` fee selector, CoW & Skew Incentive estimators, Signed RFQ execution, Two-Tranche `sALP` / `ALP` Vault & 2-Phase LP Queue UI, Soft Partial Liquidation metrics, Leaderboard, Rewards, Docs, and Proof-of-Solvency status diagnostics.
- **Multi-Language UI:** English (`en`, default), Vietnamese (`vi`), Chinese (`zh`), and Turkish (`tr`) dictionaries under `src/lib/locales/`.

---

## Local Development & Build

```bash
npm install
npm run dev      # Start Vite dev server
npm run build    # Type-check (tsc -b) and emit production bundle to dist/
npm run preview  # Preview production dist/ bundle locally
```
