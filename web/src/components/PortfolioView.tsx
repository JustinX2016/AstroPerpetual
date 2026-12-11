import { ArrowRight, Coins, Download, Layers, Share2, ShieldCheck, Vault, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import {
  computePositionPnLUSD8,
  computeTrancheEquitiesUsd,
  deriveMarketTick,
  formatMarketPrice,
  formatMarketPriceNum,
  formatToken6,
  formatUsd8,
  formatUtcIso,
  isRatioMarket,
  previewLiqPrice,
  previewSoftLiqPrice,
  toSafeBigInt,
} from "../lib/perpMath";
import type {
  BoltTickFrame,
  MarketInfo,
  NetworkConfig,
  PendingOrderInfo,
  PositionInfo,
  SolvencySnapshot,
  TradeRecordInfo,
  VaultState,
} from "../types/perp";
import { AnimatedTabs, SpotlightCard, type AnimatedTabItem } from "./animate-ui";
import type { PnlCardData } from "./PnlShareModal";

interface PortfolioViewProps {
  network: NetworkConfig;
  account: string;
  ausdcBalance: number;
  ugnotBalance: number;
  markets: MarketInfo[];
  positions: PositionInfo[];
  pendingOrders: PendingOrderInfo[];
  recentTrades: TradeRecordInfo[];
  vaultState?: VaultState;
  solvency?: SolvencySnapshot;
  ticksByFeed: Record<string, BoltTickFrame>;
  onConnect: () => void;
  onOpenOnboarding: () => void;
  onLaunchTrade: (marketId?: string) => void;
  onNavigateVault: () => void;
  onSharePnl: (card: PnlCardData) => void;
}

type PortSubTab = "positions" | "orders" | "lp" | "history";

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  const safe = /^[\t\r\n=+\-@|]|^\s+[=+\-@|]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function PortfolioView({
  network,
  account,
  ausdcBalance,
  ugnotBalance,
  markets,
  positions,
  pendingOrders,
  recentTrades,
  vaultState,
  solvency,
  ticksByFeed,
  onConnect,
  onOpenOnboarding,
  onLaunchTrade,
  onNavigateVault,
  onSharePnl,
}: PortfolioViewProps) {
  const [subTab, setSubTab] = useState<PortSubTab>("positions");

  const mktById = useMemo(() => new Map(markets.map((m) => [m.market_id, m])), [markets]);
  const gnotPrice8 = ticksByFeed["GNOT/USD"]?.mark_price ?? 0;

  const userOrders = useMemo(
    () => (account ? pendingOrders.filter((o) => o.trader === account) : []),
    [pendingOrders, account]
  );
  const userTrades = useMemo(
    () => (account ? recentTrades.filter((t) => t.trader === account) : []),
    [recentTrades, account]
  );

  const walletAusdcUsd8 = ausdcBalance * 100;
  const walletGnotUsd8 = Math.floor((ugnotBalance * gnotPrice8) / 1e6);

  let perpLockedUsd8 = 0;
  let perpUpnlUsd8 = 0;
  for (const p of positions) {
    const mkt = mktById.get(p.market_id);
    const mark8 = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
    perpLockedUsd8 += p.collateral_denom === "ausdc" ? p.collateral_amt * 100 : Math.floor((p.collateral_amt * gnotPrice8) / 1e6);
    perpUpnlUsd8 += computePositionPnLUSD8(p, mark8);
  }

  const trancheEnabled = vaultState?.salp_total_supply !== undefined;
  const userAlp = vaultState?.user_alp_balance ?? 0;
  const userSalp = vaultState?.user_salp_balance ?? 0;
  const seniorFeeBps = vaultState?.senior_fee_share_bps ?? 3000;
  const juniorFeeBps = Math.max(0, 10_000 - seniorFeeBps);
  const seniorGainBps = vaultState?.senior_pnl_gain_share_bps ?? 2000;
  const juniorGainBps = Math.max(0, 10_000 - seniorGainBps);
  const ugnotFactorBps = toSafeBigInt(vaultState?.ugnot_factor_bps ?? 8500);
  const gnotPrice8Big = toSafeBigInt(gnotPrice8);

  const trancheEq = useMemo(() => {
    if (!vaultState) return { seniorEqUsd8: 0n, juniorEqUsd8: 0n };
    return computeTrancheEquitiesUsd({
      seniorPoolUsd8: toSafeBigInt(vaultState.senior_pool_ausdc ?? 0) * 100n,
      juniorPoolUsd8: toSafeBigInt((trancheEnabled ? vaultState.junior_pool_ausdc : vaultState.lp_pool_ausdc) ?? 0) * 100n,
      netTraderUpnlUsd8: toSafeBigInt(solvency?.net_trader_upnl_usd),
      seniorPnlGainShareBps: seniorGainBps,
      hasSenior: (vaultState.salp_total_supply ?? 0) > 0,
      hasJunior: (vaultState.alp_total_supply ?? 0) > 0,
    });
  }, [vaultState, trancheEnabled, solvency?.net_trader_upnl_usd, seniorGainBps]);

  const alpSupplyBig = toSafeBigInt(vaultState?.alp_total_supply ?? 0);
  const salpSupplyBig = toSafeBigInt(vaultState?.salp_total_supply ?? 0);
  const alpValueUsd8 =
    alpSupplyBig > 0n ? Number((toSafeBigInt(userAlp) * trancheEq.juniorEqUsd8) / alpSupplyBig) : 0;
  const salpValueUsd8 =
    salpSupplyBig > 0n ? Number((toSafeBigInt(userSalp) * trancheEq.seniorEqUsd8) / salpSupplyBig) : 0;

  const lpTotalUsd8 = alpValueUsd8 + salpValueUsd8;
  const perpEquityUsd8 = Math.max(0, perpLockedUsd8 + perpUpnlUsd8);
  const totalEquityUsd8 = walletAusdcUsd8 + walletGnotUsd8 + perpEquityUsd8 + lpTotalUsd8;

  let totalRebatesUsd8 = 0n;
  let estCowSavedUsd8 = 0n;
  for (const t of userTrades) {
    totalRebatesUsd8 += toSafeBigInt(t.rebate_usd ?? 0);
    const cowMatched = toSafeBigInt(t.cow_matched_usd ?? 0);
    if (cowMatched > 0n) {
      const mkt = mktById.get(t.market_id);
      const takerBps = toSafeBigInt(mkt?.taker_fee_bps ?? 6);
      const cowDiscBps = toSafeBigInt(mkt?.cow_fee_discount_bps ?? 5000);
      estCowSavedUsd8 += (cowMatched * takerBps * cowDiscBps) / 100_000_000n;
    }
  }
  const totalSavingsUsd8 = totalRebatesUsd8 + estCowSavedUsd8;

  // Chronological cumulative realized PnL curve
  const pnlSeries = useMemo(() => {
    const chrono = [...userTrades].sort((a, b) => a.timestamp - b.timestamp || a.order_id - b.order_id);
    let cum = 0;
    return chrono.map((t) => {
      cum += Number(t.realized_pnl || "0");
      return {
        label: `#${t.order_id} ${t.market_id}`,
        cumUsd8: cum,
      };
    });
  }, [userTrades]);

  function handleExportCsv() {
    if (!userTrades.length) return;
    const header = [
      "order_id",
      "timestamp_utc",
      "market_id",
      "side",
      "order_type",
      "fee_mode",
      "size_usd",
      "exec_price",
      "fee_usd",
      "cow_matched_usd",
      "rebate_usd",
      "realized_pnl_usd",
      "block_height",
    ];
    const rows = userTrades.map((t) => [
      t.order_id,
      formatUtcIso(t.timestamp),
      t.market_id,
      t.side,
      t.order_type || (t.reduce_only ? "CLOSE" : "FILL"),
      t.fee_mode ?? "FLAT",
      (t.size_usd / 1e8).toFixed(4),
      (t.exec_price / 1e8).toFixed(6),
      (t.fee_usd / 1e8).toFixed(4),
      ((t.cow_matched_usd ?? 0) / 1e8).toFixed(4),
      ((t.rebate_usd ?? 0) / 1e8).toFixed(4),
      (Number(t.realized_pnl || "0") / 1e8).toFixed(4),
      t.block_height,
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astroperp-trades-${account.slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!account) {
    return (
      <div className="page-container">
        <SpotlightCard className="card-panel" glowColor="rgba(59, 130, 246, 0.16)">
          <div className="card-panel-body dapp-empty" style={{ padding: "36px 20px" }}>
            <span className="dapp-empty-icon">
              <Wallet size={17} />
            </span>
            <h2 style={{ margin: "4px 0 0", fontSize: 18 }}>Connect Adena Wallet to View Portfolio</h2>
            <p className="text-secondary" style={{ margin: 0, maxWidth: 520, fontSize: 13 }}>
              Track live wallet balances, isolated perpetual margin &amp; unrealized PnL, Two-Tranche Senior/Junior vault
              equity, realized CoW fee savings, and downloadable trade CSV history on {network.label}.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
              <button type="button" className="btn btn-primary" onClick={onConnect}>
                <Wallet size={13} />
                <span>Connect Adena Wallet</span>
              </button>
              <button type="button" className="btn" onClick={onOpenOnboarding}>
                <Coins size={13} />
                <span>Testnet Setup Guide</span>
              </button>
            </div>
          </div>
        </SpotlightCard>

        <div className="grid-4">
          <div className="kpi-tile">
            <span className="stat-label">Account Equity Tracking</span>
            <span className="kpi-sub">Spot aUSDC + GNOT, isolated perp margin, and ALP/sALP LP positions.</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">Perp Margin &amp; Soft Liq</span>
            <span className="kpi-sub">Real-time health vs 1.5x Soft Partial Trim and Hard Liquidation prices.</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">CoW &amp; Skew Savings</span>
            <span className="kpi-sub">Verify cumulative fee waivers, maker rebates, and loss rebates paid in aUSDC.</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">PnL Cards &amp; CSV Export</span>
            <span className="kpi-sub">Generate shareable PNG performance cards or export complete settlement logs.</span>
          </div>
        </div>
      </div>
    );
  }

  const allocSegments = [
    { label: "Wallet aUSDC", val: walletAusdcUsd8, color: "var(--brand-light)" },
    { label: "Wallet GNOT", val: walletGnotUsd8, color: "#93c5fd" },
    { label: "Perp Equity", val: perpEquityUsd8, color: "var(--cyan)" },
    { label: "Junior ALP", val: alpValueUsd8, color: "#34d399" },
    { label: "Senior sALP", val: salpValueUsd8, color: "var(--warn)" },
  ];
  const allocDenom = Math.max(1, allocSegments.reduce((s, seg) => s + seg.val, 0));

  const subTabs: AnimatedTabItem<PortSubTab>[] = [
    { id: "positions", label: "Positions", badge: positions.length },
    { id: "orders", label: "Pending Orders", badge: userOrders.length },
    { id: "lp", label: "Vault LP", badge: (userAlp > 0 ? 1 : 0) + (userSalp > 0 ? 1 : 0) },
    { id: "history", label: "Trade History", badge: userTrades.length },
  ];

  // Sparkline SVG coordinates
  const svgW = 460;
  const svgH = 92;
  const pnlVals = pnlSeries.map((pt) => pt.cumUsd8);
  const pnlMin = pnlVals.length ? Math.min(0, ...pnlVals) : 0;
  const pnlMax = pnlVals.length ? Math.max(0, ...pnlVals) : 1;
  const pnlSpan = Math.max(1, pnlMax - pnlMin);
  const polylinePts = pnlSeries
    .map((pt, i) => {
      const x = pnlSeries.length === 1 ? svgW / 2 : (i / (pnlSeries.length - 1)) * (svgW - 16) + 8;
      const y = svgH - 10 - ((pt.cumUsd8 - pnlMin) / pnlSpan) * (svgH - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const lastPnlUsd8 = pnlSeries.length ? pnlSeries[pnlSeries.length - 1].cumUsd8 : 0;

  return (
    <div className="page-container">
      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">Total Account Equity</span>
          <span className="kpi-val">{formatUsd8(totalEquityUsd8)}</span>
          <span className="kpi-sub mono">
            Wallet {formatToken6(ausdcBalance)} aUSDC · {formatToken6(ugnotBalance)} GNOT
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Perp Margin &amp; uPnL</span>
          <span className={`kpi-val ${perpUpnlUsd8 >= 0 ? "pos-long" : "pos-short"}`}>
            {perpUpnlUsd8 >= 0 ? "+" : ""}
            {formatUsd8(perpUpnlUsd8)}
          </span>
          <span className="kpi-sub">
            Locked margin <span className="mono">{formatUsd8(perpLockedUsd8)}</span> across {positions.length} pos
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">LP Vault Holdings</span>
          <span className="kpi-val">{formatUsd8(lpTotalUsd8)}</span>
          <span className="kpi-sub mono">
            {formatToken6(userAlp)} ALP · {formatToken6(userSalp)} sALP
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">v2 Rebates &amp; CoW Saved</span>
          <span className="kpi-val" style={{ color: "var(--cyan)" }}>
            {formatUsd8(totalSavingsUsd8)}
          </span>
          <span className="kpi-sub">
            Rebates {formatUsd8(totalRebatesUsd8)} · CoW est. {formatUsd8(estCowSavedUsd8)}
          </span>
        </div>
      </div>

      <div className="grid-2">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Capital Allocation Breakdown</strong>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              {account.slice(0, 8)}...{account.slice(-5)}
            </span>
          </div>
          <div className="card-panel-body">
            <div className="alloc-bar" aria-label="Account capital allocation bar">
              {allocSegments.map((seg) => {
                const pct = (seg.val / allocDenom) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={seg.label}
                    className="alloc-seg"
                    style={{ width: `${pct}%`, background: seg.color }}
                    title={`${seg.label}: ${formatUsd8(seg.val)} (${pct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>
            <div className="alloc-legend">
              {allocSegments.map((seg) => (
                <div key={seg.label} className="alloc-legend-item">
                  <span className="alloc-dot" style={{ background: seg.color }} />
                  <span className="text-secondary">{seg.label}</span>
                  <strong className="mono">{formatUsd8(seg.val)}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Cumulative Realized PnL</strong>
            <span className={`mono ${lastPnlUsd8 >= 0 ? "pos-long" : "pos-short"}`} style={{ fontSize: 11 }}>
              {pnlSeries.length > 0 ? `${lastPnlUsd8 >= 0 ? "+" : ""}${formatUsd8(lastPnlUsd8)}` : "No settled PnL"}
            </span>
          </div>
          <div className="card-panel-body">
            {pnlSeries.length < 2 ? (
              <div className="dapp-empty" style={{ padding: "14px 8px" }}>
                <span className="text-muted" style={{ fontSize: 12 }}>
                  {pnlSeries.length === 1
                    ? `1 execution recorded (${lastPnlUsd8 >= 0 ? "+" : ""}${formatUsd8(lastPnlUsd8)}). Complete 2+ executions to plot equity curve.`
                    : "No settled executions indexed for this wallet yet."}
                </span>
              </div>
            ) : (
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="pnl-curve-svg" role="img" aria-label="Cumulative realized PnL curve">
                <polyline
                  fill="none"
                  stroke={lastPnlUsd8 >= 0 ? "#10b981" : "#ef4444"}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePts}
                />
              </svg>
            )}
          </div>
        </div>
      </div>

      <div className="card-panel">
        <div className="pane-bar" style={{ gap: 10 }}>
          <AnimatedTabs
            items={subTabs}
            value={subTab}
            onChange={setSubTab}
            layoutId="portfolio-sub-tabs"
            variant="segmented"
            ariaLabel="Portfolio sections"
          />

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {subTab === "history" && userTrades.length > 0 && (
              <button type="button" className="btn btn-sm" onClick={handleExportCsv}>
                <Download size={12} />
                <span>Export CSV</span>
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onLaunchTrade()}>
              <span>Open Terminal</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="table-wrap">
          {subTab === "positions" && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Side</th>
                  <th>Size (USD)</th>
                  <th>Collateral</th>
                  <th>Entry / Mark</th>
                  <th>Soft / Hard Liq</th>
                  <th>Unrealized PnL</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {positions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      No open isolated perpetual positions for this wallet.
                    </td>
                  </tr>
                ) : (
                  positions.map((p) => {
                    const mkt = mktById.get(p.market_id);
                    const ratio = isRatioMarket(mkt);
                    const mark8 = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? p.entry_price;
                    const upnl = computePositionPnLUSD8(p, mark8);
                    const collUsd8 =
                      p.collateral_denom === "ausdc"
                        ? Number(toSafeBigInt(p.collateral_amt) * 100n)
                        : Number((((toSafeBigInt(p.collateral_amt) * gnotPrice8Big) / 1_000_000n) * ugnotFactorBps) / 10_000n);
                    const roi = collUsd8 > 0 ? (upnl / collUsd8) * 100 : 0;
                    const lev = collUsd8 > 0 ? p.size_usd / collUsd8 : 0;
                    const liq = mkt
                      ? previewLiqPrice({
                          isLong: p.side === "LONG",
                          collateralDenom: p.collateral_denom,
                          collateralAmt6: toSafeBigInt(p.collateral_amt),
                          sizeUSD8: toSafeBigInt(p.size_usd),
                          entryPrice8: toSafeBigInt(p.entry_price),
                          maintMarginBps: toSafeBigInt(mkt.maint_margin_bps),
                          takerFeeBps: toSafeBigInt(mkt.taker_fee_bps),
                          gnotPrice8: gnotPrice8Big,
                          ugnotFactorBps,
                        })
                      : 0;
                    const softLiq = mkt
                      ? previewSoftLiqPrice({
                          market: mkt,
                          isLong: p.side === "LONG",
                          collateralDenom: p.collateral_denom,
                          collateralAmt6: toSafeBigInt(p.collateral_amt),
                          sizeUSD8: toSafeBigInt(p.size_usd),
                          entryPrice8: toSafeBigInt(p.entry_price),
                          gnotPrice8: gnotPrice8Big,
                          ugnotFactorBps,
                        })
                      : 0;
                    const entryFmt = formatMarketPrice(p.entry_price, mkt, ratio);
                    const markFmt = formatMarketPrice(mark8, mkt, ratio);

                    return (
                      <tr key={`${p.market_id}:${p.side}`}>
                        <td style={{ fontWeight: 600 }}>
                          {p.market_id} {ratio && <span className="ratio-pill">RATIO</span>}
                          {p.fee_mode === "PNL_SHARE" && (
                            <span className="v2-pill pnl" style={{ marginLeft: 5 }}>
                              PnL-SHARE
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`badge-soft ${p.side === "LONG" ? "badge-long" : "badge-short"}`}>
                            {p.side} · {lev.toFixed(1)}x
                          </span>
                        </td>
                        <td className="mono">{formatUsd8(p.size_usd)}</td>
                        <td className="mono">
                          {formatToken6(p.collateral_amt)} {p.collateral_denom === "ausdc" ? "aUSDC" : "GNOT"}
                        </td>
                        <td className="mono">
                          {entryFmt} → {markFmt}
                        </td>
                        <td className="mono text-secondary">
                          {softLiq > 0 ? `${formatMarketPriceNum(softLiq, mkt, ratio)} / ` : ""}
                          {liq > 0 ? formatMarketPriceNum(liq, mkt, ratio) : "—"}
                        </td>
                        <td className={`mono ${upnl >= 0 ? "pos-long" : "pos-short"}`}>
                          {upnl >= 0 ? "+" : ""}
                          {formatUsd8(upnl)} ({roi >= 0 ? "+" : ""}
                          {roi.toFixed(1)}%)
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              title="Share PnL Card"
                              onClick={() =>
                                onSharePnl({
                                  marketId: p.market_id,
                                  side: p.side,
                                  isRatio: ratio,
                                  entryPriceFormatted: entryFmt,
                                  markOrExitPriceFormatted: markFmt,
                                  priceLabel: "Mark Price",
                                  pnlUsd8: upnl,
                                  roiPct: roi,
                                  leverageLabel: `${lev.toFixed(1)}x`,
                                  sizeUsd8: p.size_usd,
                                  feeMode: p.fee_mode,
                                  isClosed: false,
                                  chainId: network.chainId,
                                })
                              }
                            >
                              <Share2 size={11} />
                            </button>
                            <button type="button" className="btn-ghost" onClick={() => onLaunchTrade(p.market_id)}>
                              Manage
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {subTab === "orders" && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Market</th>
                  <th>Side / Type</th>
                  <th>Size Delta</th>
                  <th>Commit Height</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {userOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      No active pending commits for this wallet.
                    </td>
                  </tr>
                ) : (
                  userOrders.map((o) => (
                    <tr key={o.order_id}>
                      <td className="mono">#{o.order_id}</td>
                      <td style={{ fontWeight: 600 }}>{o.market_id}</td>
                      <td>
                        <span className={`badge-soft ${o.side === "LONG" ? "badge-long" : "badge-short"}`}>
                          {o.side} · {o.order_type}
                        </span>
                      </td>
                      <td className="mono">{formatUsd8(o.size_delta_usd)}</td>
                      <td className="mono">#{o.commit_height}</td>
                      <td className="mono text-secondary">{o.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {subTab === "lp" && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tranche</th>
                  <th>Share Token Balance</th>
                  <th>Est. Equity Value</th>
                  <th>Fee / Gain Split</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Layers size={13} color="var(--brand-tint)" /> ALP-Junior
                    </strong>
                  </td>
                  <td className="mono">{formatToken6(userAlp)} ALP</td>
                  <td className="mono">{formatUsd8(alpValueUsd8)}</td>
                  <td className="text-secondary">
                    First-loss cushion · {(juniorFeeBps / 100).toFixed(0)}% fee / {(juniorGainBps / 100).toFixed(0)}% gain
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="btn-ghost" onClick={onNavigateVault}>
                      Manage Vault
                    </button>
                  </td>
                </tr>
                {trancheEnabled && (
                  <tr>
                    <td>
                      <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <ShieldCheck size={13} color="#34d399" /> ALP-Senior
                      </strong>
                    </td>
                    <td className="mono">{formatToken6(userSalp)} sALP</td>
                    <td className="mono">{formatUsd8(salpValueUsd8)}</td>
                    <td className="text-secondary">
                      Protected tranche · {(seniorFeeBps / 100).toFixed(0)}% fee / {(seniorGainBps / 100).toFixed(0)}% gain
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button type="button" className="btn-ghost" onClick={onNavigateVault}>
                        <Vault size={11} style={{ marginRight: 4 }} />
                        Manage sALP
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {subTab === "history" && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Market</th>
                  <th>Type / Mode</th>
                  <th>Size</th>
                  <th>Exec Price</th>
                  <th>Fee / Rebate</th>
                  <th style={{ textAlign: "right" }}>Realized PnL</th>
                </tr>
              </thead>
              <tbody>
                {userTrades.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-cell">
                      No settled trades recorded for this wallet yet.
                    </td>
                  </tr>
                ) : (
                  userTrades.map((t, idx) => {
                    const mkt = mktById.get(t.market_id);
                    const ratio = isRatioMarket(mkt);
                    const pnl = Number(t.realized_pnl || "0");
                    const execFmt = formatMarketPrice(t.exec_price, mkt, ratio);
                    const iso = formatUtcIso(t.timestamp);
                    return (
                      <tr key={`${t.order_id}-${t.order_type || "T"}-${t.block_height}-${idx}`}>
                        <td className="mono text-muted">
                          {iso === "—" ? "—" : `${iso.slice(11, 19)} UTC`}
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {t.market_id}{" "}
                          <span className={t.side === "LONG" ? "pos-long" : "pos-short"}>{t.side}</span>
                        </td>
                        <td className="text-secondary">
                          <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                            <span>{t.order_type || (t.reduce_only ? "CLOSE" : "FILL")}</span>
                            {(t.cow_matched_usd ?? 0) > 0 && <span className="v2-pill cow">CoW</span>}
                            {t.fee_mode === "PNL_SHARE" && <span className="v2-pill pnl">PNL</span>}
                          </span>
                        </td>
                        <td className="mono">{formatUsd8(t.size_usd)}</td>
                        <td className="mono">{execFmt}</td>
                        <td className="mono">
                          <span>{formatUsd8(t.fee_usd)}</span>
                          {(t.rebate_usd ?? 0) > 0 && (
                            <span className="pos-long" style={{ marginLeft: 5 }}>
                              +{formatUsd8(t.rebate_usd ?? 0)}
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <span className={`mono ${pnl >= 0 ? "pos-long" : "pos-short"}`}>
                              {pnl >= 0 ? "+" : ""}
                              {formatUsd8(pnl)}
                            </span>
                            {(t.reduce_only || pnl !== 0) && (
                              <button
                                type="button"
                                className="btn-ghost"
                                title="Share PnL Card"
                                onClick={() =>
                                  onSharePnl({
                                    marketId: t.market_id,
                                    side: t.side,
                                    isRatio: ratio,
                                    entryPriceFormatted: "—",
                                    markOrExitPriceFormatted: execFmt,
                                    priceLabel: "Exit Price",
                                    pnlUsd8: pnl,
                                    roiPct: null,
                                    leverageLabel: t.order_type || "CLOSE",
                                    sizeUsd8: t.size_usd,
                                    feeMode: t.fee_mode,
                                    rebateUsd8: t.rebate_usd,
                                    isClosed: true,
                                    chainId: network.chainId,
                                    timestampSec: t.timestamp,
                                  })
                                }
                              >
                                <Share2 size={11} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
