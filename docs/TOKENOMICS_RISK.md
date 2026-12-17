# Tokenomics & Risk Model (v3.1)

## 1. Dual-Asset Collateral & Risk Isolation

### Supported Margin Collateral

| Asset | Scale | Collateral Factor | Custody Mechanism | Environment |
| :--- | :--- | :--- | :--- | :--- |
| **Astro aUSD Beta (`aUSDb`)** | `1e6` (`1.00 aUSDb`) | `100%` (`10000 bps`) | `lp_vault` via `grc20/v0` `CallerTeller` (`astrousd_beta/ausd`) | Mainnet (`gnoland-1`) |
| **Testnet `aUSDC`** | `1e6` (`1.00 aUSDC`) | `100%` (`10000 bps`) | `lp_vault` via `ausdc` GRC20 realm | Onyx Testnet (`onyx-1`) |
| **Native GNOT (`ugnot`)** | `1e6` (`1.00 GNOT`) | `85%` (`8500 bps`) | `lp_vault` bank balance via `OriginSend` | Mainnet & Onyx |

> **Canonical On-Chain Denom:** Contract calls (`CreateOrder`, `CreateOrderWithFeeMode`, `AddMargin`) always pass `"ausdc"` for quote-stablecoin margin on both Mainnet (`aUSDb`) and Onyx (`aUSDC`), or `"ugnot"` for native GNOT margin.

### `ugnot` Isolated Reserve & Caps (Bootstrapped Mainnet Configuration)
Native `ugnot` allows gas-token margin efficiency with an `85%` valuation haircut (`15%` volatility buffer) while strict protocol caps prevent GNOT price shocks from draining stablecoin LP reserves:
- **Global `ugnot` OI Limit:** `20.00%` of total pool equity (`max_ugnot_oi_bps = 2000`).
- **Per-Market `ugnot` OI Caps:** `25%` of each market's max Long/Short USD OI cap.
- **Stablecoin Reserve Target:** `10,000 aUSDb` (`ugnotReserveTargetAusdc = 10_000_000_000`) earmarked as a dedicated `ugnot` settlement reserve.
- **Treasury `ugnot` Cap:** `250,000 GNOT` (`max_treasury_ugnot = 250_000_000_000 ugnot`). Excess `ugnot` accumulated from fees or liquidations can be swapped into quote stablecoin by any user via `BuyTreasuryUgnot` / `RebalanceInsuranceUgnot` at a `0.50%` (`50 bps`) oracle discount, subject to configurable linear vesting.

---

## 2. Mainnet Market Specifications (7 Live Markets)

All 7 Mainnet markets are registered and active under `gno.land/r/nym-astro000/astroperp_v3/engine` (`UsdScale = 1e8`):

| Market | Feed(s) | Category | Max Leverage | Maint Margin | Taker Fee | Hard / Soft Liq Bonus | Skew Scale | Max OI (Long / Short) | Max `ugnot` OI (L/S) | Max Funding / Borrow (APR) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BTC-USD** | `BTC/USD` | USD Perp | `25x` | `1.50%` | `6 bps` | `50` / `30 bps` | `$8,000,000` | `$400,000` | `$100,000` | `100%` / `30%` |
| **ETH-USD** | `ETH/USD` | USD Perp | `20x` | `2.00%` | `6 bps` | `50` / `30 bps` | `$5,000,000` | `$350,000` | `$87,500` | `100%` / `30%` |
| **ATOM-USD** | `ATOM/USD` | USD Perp | `10x` | `4.00%` | `8 bps` | `100` / `50 bps` | `$1,500,000` | `$200,000` | `$50,000` | `150%` / `40%` |
| **GNOT-USD** | `GNOT/USD` | USD Perp | `5x` | `8.00%` | `10 bps` | `150` / `75 bps` | `$500,000` | `$100,000` | `$25,000` | `200%` / `50%` |
| **ETH-BTC** | `ETH/USD ÷ BTC/USD` | Ratio Perp | `20x` | `2.00%` | `6 bps` | `50` / `30 bps` | `$4,000,000` | `$250,000` | `$62,500` | `100%` / `30%` |
| **GNOT-ATOM** | `GNOT/USD ÷ ATOM/USD` | Ratio Perp | `5x` | `8.00%` | `10 bps` | `150` / `75 bps` | `$500,000` | `$100,000` | `$25,000` | `150%` / `40%` |
| **BTC-GNOT** | `BTC/USD ÷ GNOT/USD` | Ratio Perp | `5x` | `8.00%` | `10 bps` | `150` / `75 bps` | `$750,000` | `$100,000` | `$25,000` | `150%` / `40%` |

### Shared Execution & Timing Bounds (Mainnet)
- **Min Order Size:** `$10.00` (`1_000_000_000` in `1e8` USD units)
- **Commit-Reveal Delay:** `MinDelayBlocks = 1` block
- **Oracle Causal Window (`MARKET`):** `MaxTickOffsetSec = 6s` (max hard ceiling `10s` in `engine.gno`)
- **Settlement Window:** `MaxSettleWindowSec = 45s`
- **Ratio Market Leg Skew:** `MaxLegSkewSec = 3s` (`<= 5s` hard limit between base and quote oracle timestamps)
- **Keeper Execution Bounty:** `DefaultMinExecFeeUgnot = 1,200,000 ugnot` (`1.20 GNOT`), refunded on order cancellation (`CancelOrder`)

---

## 3. Fee Distribution, CoW Netting & Zero-Upfront Modes

### Protocol Fee Waterfall (`lp_vault`)
Stablecoin protocol/trading/LP fees are distributed across four deterministic buckets (`Default*Bps` summing to `10,000 bps`):

| Recipient Bucket | Share | Purpose |
| :--- | :--- | :--- |
| **LP Pool (`sALP` + `ALP`)** | **`55%`** | Real yield accrued directly to Senior/Junior vault liquidity providers |
| **Protocol Treasury** | **`25%`** | Protocol sustainability, keeper operations & development |
| **Insurance Fund** | **`15%`** | First-loss shortfall reserve before any LP tranche principal is debited |
| **Skew Loss Rebate Pool** | **`5%`** | Funds partial realized-loss rebates for traders trading against heavy pool skew |

Additional fee parameters:
- **LP Mint / Burn Fee:** `20 bps` (`0.20%`)
- **Signed RFQ (`ASTROPERP_RFQ_V1`) Fees:** `2 bps` taker / `1 bps` maker, with `100 bps` max oracle deviation band

### Execution Fee Modes
1. **`STANDARD` (`FLAT`) + CoW Batch Discount:**
   - Opposing market orders inside `ExecuteOrderBatch` match via CoW batch netting and receive a **`50%` fee discount** (`DefaultCowFeeDiscountBps = 5000`, capped at `8000` so the protocol always retains `>= 20%`).
   - Protected against self-wash farming on Mainnet by `SetCowDiscountGuard`: `3600s` rolling window, `$250,000` discounted notional cap per trader/market, `30s` trader cooldown, `120s` direction-flip cooldown, and `120s` repeated-pair cooldown.
2. **`PNL_SHARE` (Zero-Upfront Open Fee):**
   - `0%` trading fee on position open (available when `market.skew <= 25%` of `SkewScaleUSD` or on counter-skew opens).
   - Winning closes pay `15%` of positive pre-fee PnL (`DefaultPnLShareBps = 1500`) floored by the standard flat close fee (`max(15% * pnl, flatCloseFee)`).
   - Losing closes below `300s` (`minHoldSec`) pay standard close fees; once held `>= 300s` (with `pnl <= 0`), close fee drops to `$0`. Excluded from CoW fee discounts (`GNO-M7`).

### Counter-Skew Incentives & Loss Rebates (`SetSkewIncentives`)
- **Counter-Skew Open Discount:** Trades reducing net market skew receive a **`50%` open fee discount** (`counter_skew_fee_discount_bps = 5000`; `maker_rebate_bps` configurable up to `50 bps`, currently `0` on initial Mainnet bootstrap) on the skew-reducing portion not already discounted by CoW.
- **Skew Loss Rebate Pool:** Funded by `5%` of stablecoin fees plus `10%` (`1000 bps`) of net skew-imbalanced positive funding. If a position opened against skew incurs a realized loss after holding `>= 300s` without CoW suppression, up to **`20%` (`2000 bps`)** of `min(|netPnL|, adverseOracleLossUSD)` is rebated from `lossRebateAusdc` (capped per payout to prevent pool drainage).

---

## 4. Two-Tranche `sALP` / `ALP` Liquidity Vault

LPs provide quote collateral (`aUSDb` on Mainnet, `aUSDC` on Onyx) into either tranche:

| Parameter | Senior (`sALP`) | Junior (`ALP`) |
| :--- | :--- | :--- |
| **Fee Yield Weight** | `0.50x` TVL-weighted (`5000 bps`) | `1.00x` TVL-weighted |
| **Trader Loss PnL Gain Weight** | `0.30x` TVL-weighted (`3000 bps`) | `1.00x` TVL-weighted |
| **Loss Absorption Priority** | Absorbs bad PnL only after Junior pool is exhausted | First-loss cushion |
| **Minimum Junior Ratio Cushion** | Senior deposits & Junior withdrawals must preserve `>= 20%` (`2000 bps`) Junior share of MTM pool equity | Enforced dynamically |
| **Recapitalization Recovery** | `seniorDeficitAusdc` repaid `100%` first from positive LP PnL credits | `juniorPnLDeficitAusdc` repaid `100%` second before gains split |
| **2-Phase LP Queue (`Mainnet`)** | `RequestLPDeposit` / `RequestLPWithdraw` (`1` block delay, `6s` tick, `45s` window) | Same |
| **Withdrawal Cooldown** | `15m` (`900s`, max `7d`); share transfers rejected while cooldown active | Same |

### Solvency Conservation & Share Accounting
- **$O(1)$ Aggregate Unrealized PnL:** Each market maintains `LongSizeUSD`, `ShortSizeUSD`, `LongSizeBase`, and `ShortSizeBase` so `lp_vault` evaluates aggregate `NetTraderUPnLUSD` in $O(\text{Markets})$ without scanning individual positions.
- **Utilization Limits:** `MaxUtilizationBps = 8000` (`80%` net skew exposure; gross OI limited to `2x` max net utilization).
- **Initial Deposit & Inflation Protection:** First tranche deposit must be `>= 1.00` quote token (`1,000,000`), burning `DeadLPShares = 1,000` to `DeadLPAddress`; `sweepEmptyTranches()` eliminates zero-supply residual dust.
- **Unpaid Profit Claim Queue:** When pool cash cannot immediately settle an extreme positive payout, the remainder is recorded in `unpaidClaimsAusdc`, prioritized 100% ahead of LP tranche profits when subsequent trader losses or LP deposits arrive, and withdrawn via `ClaimUnpaidProfit`.

---

## 5. Pricing, Funding & Two-Stage Liquidation

1. **Piecewise Skew Price Impact (`math.gno`):**
   - Execution price integrates marginal skew impact linearly across `[skewBefore, skewAfter]` normalized by `SkewScaleUSD` (`priceFromSkewRange`) in 256-bit arithmetic, avoiding midpoint clamp distortion on large fills.
2. **Continuous Funding & Borrowing:**
   - Funding accrues proportionally to `Skew / SkewScaleUSD`, capped at `MaxFundingRatePerYearBps`. Borrow fees accrue continuously based on pool utilization up to `MaxBorrowRatePerYearBps` and route to LPs.
3. **Soft Partial Liquidation (`SetSoftLiqConfig`):**
   - Triggered when margin ratio drops between `1.0x` and **`1.5x` (`soft_liq_factor_bps = 15000`)** of `MaintMarginBps`.
   - Closes **`25%` (`2500 bps`)** of position size (`30–75 bps` soft keeper bonus depending on market), verifying that equity-to-notional ratio strictly improves; escalates to full close if the remainder falls below `$10`.
4. **Hard Liquidation Waterfall (`LiquidateBatch`):**
   - Below `1.0x` `MaintMarginBps`, remaining positive equity after keeper `LiqBonusBps` flows to `InsuranceFund`; any bad debt is covered first by `InsuranceFund`, then Junior (`ALP`), and finally Senior (`sALP`).
5. **Stateless Proof of Solvency (`ASTRO_POR_V1`):**
   - Anyone can call `engine.ExportSolvencyStatelessJSON` with current AstroOracle ticks or run `astro-solvency` to verify liabilities (`traderMargins + unpaidClaims + LP pools`) against backing assets (`vault stablecoin + haircut ugnot + insurance`) and `lp_vault.CheckInvariants() == nil`.
