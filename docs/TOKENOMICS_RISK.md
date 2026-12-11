# Tokenomics & Risk Model

## 1. Dual-Asset Collateral & ALP Liquidity Pool

### Supported Margin Collateral
| Asset | Unit Scale | Collateral Factor | Custody Realm |
| :--- | :--- | :--- | :--- |
| **aUSDC** | `1e6` (`1.00 aUSDC`) | `100%` (`10000 bps`) | `lp_vault` (GRC20) |
| **Native GNOT (`ugnot`)** | `1e6` (`1.00 GNOT`) | `85%` (`8500 bps`) | `lp_vault` (Bank balance via `OriginSend`) |

Using native `ugnot` with an `85%` valuation factor gives traders capital efficiency on Gno.land's native gas token while absorbing `GNOT/USD` volatility before hitting bad debt.

### ALP Vault Accounting (`lp_vault`)
LPs deposit `aUSDC` to mint `ALP` shares at net asset value (`PoolEquity / TotalALPSupply`).
- **O(1) Aggregate PnL:** Instead of iterating over all open positions during LP deposits/withdrawals, `engine` tracks aggregate signed base quantities and weighted entry notionals per market (`LongBase`, `ShortBase`, `LongEntryUSD`, `ShortEntryUSD`) to compute exact `NetTraderUPnL` in $O(\text{Markets})$ time.
- **Anti-Flash-Deposit Lock:** Every LP mint starts a `15m` (`900s`) cooldown on withdrawals/redemptions. Any `TransferALP` propagates the sender's cooldown timestamp (`max(destCooldown, srcCooldown)`) to block split-account cooldown bypass.

---

## 2. Onyx Market Risk Parameters

Bootstrapped by `scripts/deploy-onyx.ps1 -Bootstrap`:

| Market | Oracle Feed | Max Leverage | Maint Margin | Taker Fee | Liq Bonus | Skew Scale (`$`) | Max Funding/yr | Max Borrow/yr | OI Cap (Long/Short) | Min Size |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **BTC-USD** | `BTC/USD` | `25x` (`250000` bps) | `1.50%` (`150` bps) | `6` bps | `50` bps | `$50,000,000` | `100%` | `30%` | `$400,000` | `$10` |
| **ETH-USD** | `ETH/USD` | `20x` (`200000` bps) | `2.00%` (`200` bps) | `6` bps | `50` bps | `$30,000,000` | `100%` | `30%` | `$350,000` | `$10` |
| **ATOM-USD** | `ATOM/USD` | `10x` (`100000` bps) | `4.00%` (`400` bps) | `8` bps | `100` bps | `$5,000,000` | `150%` | `40%` | `$200,000` | `$10` |
| **GNOT-USD** | `GNOT/USD` | `5x` (`50000` bps) | `8.00%` (`800` bps) | `10` bps | `150` bps | `$1,000,000` | `200%` | `50%` | `$100,000` | `$10` |

Timing bounds across all bootstrapped markets:
- `MinDelayBlocks = 1` block (~3.6s on `onyx-1`)
- `MaxTickOffsetSec = 25` seconds
- `MaxSettleWindowSec = 180` seconds

---

## 3. Pricing, Skew, Funding & Liquidation Mechanics

1. **Skew Price Impact:**
   Execution price shifts away from the pool based on net market skew relative to `SkewScaleUSD`, penalizing trades that worsen pool imbalance and rewarding arbitrage trades that balance OI.
2. **Continuous Skew Funding:**
   Long/short imbalance continuously accrues funding proportional to `Skew / SkewScaleUSD`, capped by `MaxFundingRatePerYearBps`.
3. **Borrowing Fee:**
   Borrowed notional accrues a continuous utilization fee up to `MaxBorrowRatePerYearBps` paid directly to the LP pool to compensate LPs for locked liquidity.
4. **Partial & Full Closes:**
   Partial closes clamp requested size to remaining position size *before* calculating execution price, gross PnL, and close fee, guaranteeing exact equity conservation.
5. **Liquidation Waterfall:**
   When `MarginEquity <= MaintenanceMargin`, keepers trigger `LiquidateBatch`. Liquidation bonus (`LiqBonusBps`) rewards the keeper, remaining positive margin goes to `InsuranceFund`, and any shortfall (socialized deficit) is absorbed first by `InsuranceFund` before impacting `PoolEquity`.
