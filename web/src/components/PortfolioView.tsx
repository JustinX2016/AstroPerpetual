import { ArrowRight, Coins, Download, Layers, Share2, ShieldCheck, Vault, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../lib/i18n";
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
  quoteTokenSymbol,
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
  watchAddress?: string;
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
  onSetWatchAddress?: (addr: string) => void;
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
  watchAddress = "",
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
  onSetWatchAddress,
  onOpenOnboarding,
  onLaunchTrade,
  onNavigateVault,
  onSharePnl,
}: PortfolioViewProps) {
  const { m } = useI18n();
  const mp = m.dapp.portfolio;
  const stableSym = quoteTokenSymbol(network);
  const [subTab, setSubTab] = useState<PortSubTab>("positions");
  const [watchDraft, setWatchDraft] = useState(watchAddress);
  const [marketFilter, setMarketFilter] = useState("all");
  const [timeRange, setTimeRange] = useState<"7d" | "30d" | "all">("all");
  const [hoveredCurveIdx, setHoveredCurveIdx] = useState<number | null>(null);

  const effectiveAddr = account || watchAddress || "";
  const isWatchOnly = !account && Boolean(watchAddress);

  const mktById = useMemo(() => new Map(markets.map((m) => [m.market_id, m])), [markets]);
  const gnotPrice8 = ticksByFeed["GNOT/USD"]?.mark_price ?? 0;

  const userOrders = useMemo(
    () => (effectiveAddr ? pendingOrders.filter((o) => o.trader === effectiveAddr) : []),
    [pendingOrders, effectiveAddr]
  );
  const userTrades = useMemo(
    () => (effectiveAddr ? recentTrades.filter((t) => t.trader === effectiveAddr) : []),
    [recentTrades, effectiveAddr]
  );

  const distinctTradeMarkets = useMemo(
    () => Array.from(new Set(userTrades.map((t) => t.market_id))).sort(),
    [userTrades]
  );

  const filteredTrades = useMemo(() => {
    const nowSec = Math.floor(Date.now() / 1000);
    const cutoff =
      timeRange === "7d" ? nowSec - 7 * 86400 : timeRange === "30d" ? nowSec - 30 * 86400 : 0;
    return userTrades.filter((t) => {
      if (marketFilter !== "all" && t.market_id !== marketFilter) return false;
      if (cutoff > 0 && t.timestamp > 0 && t.timestamp < cutoff) return false;
      return true;
    });
  }, [userTrades, marketFilter, timeRange]);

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
  const seniorFeeWeightBps = vaultState?.senior_fee_share_bps ?? 5000;
  const seniorGainWeightBps = vaultState?.senior_pnl_gain_share_bps ?? 3000;
  const seniorFeeWeightX = (seniorFeeWeightBps / 10_000).toFixed(1);
  const seniorGainWeightX = (seniorGainWeightBps / 10_000).toFixed(1);
  const ugnotFactorBps = toSafeBigInt(vaultState?.ugnot_factor_bps ?? 8500);
  const gnotPrice8Big = toSafeBigInt(gnotPrice8);

  const trancheEq = useMemo(() => {
    if (!vaultState) return { seniorEqUsd8: 0n, juniorEqUsd8: 0n };
    return computeTrancheEquitiesUsd({
      seniorPoolUsd8: toSafeBigInt(vaultState.senior_pool_ausdc ?? 0) * 100n,
      juniorPoolUsd8: toSafeBigInt((trancheEnabled ? vaultState.junior_pool_ausdc : vaultState.lp_pool_ausdc) ?? 0) * 100n,
      netTraderUpnlUsd8: toSafeBigInt(solvency?.net_trader_upnl_usd),
      seniorPnlGainShareBps: seniorGainWeightBps,
      hasSenior: (vaultState.salp_total_supply ?? 0) > 0,
      hasJunior: (vaultState.alp_total_supply ?? 0) > 0,
    });
  }, [vaultState, trancheEnabled, solvency?.net_trader_upnl_usd, seniorGainWeightBps]);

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

  const analytics = useMemo(() => {
    let closedCount = 0;
    let winCount = 0;
    let closedPnlSum = 0;
    let feesPaidUsd8 = 0;
    for (const t of userTrades) {
      feesPaidUsd8 += t.fee_usd ?? 0;
      const pnl = Number(t.realized_pnl || "0");
      if (t.reduce_only || pnl !== 0) {
        closedCount += 1;
        closedPnlSum += pnl;
        if (pnl > 0) winCount += 1;
      }
    }
    const winRatePct = closedCount > 0 ? (winCount / closedCount) * 100 : null;
    const avgPnlUsd8 = closedCount > 0 ? closedPnlSum / closedCount : 0;
    return { closedCount, winCount, winRatePct, avgPnlUsd8, feesPaidUsd8 };
  }, [userTrades]);

  // Chronological cumulative realized PnL curve
  const pnlSeries = useMemo(() => {
    const chrono = [...userTrades].sort((a, b) => a.timestamp - b.timestamp || a.order_id - b.order_id);
    let cum = 0;
    return chrono.map((t) => {
      const tradePnlUsd8 = Number(t.realized_pnl || "0");
      cum += tradePnlUsd8;
      return {
        orderId: t.order_id,
        marketId: t.market_id,
        label: `#${t.order_id} ${t.market_id}`,
        tradePnlUsd8,
        cumUsd8: cum,
      };
    });
  }, [userTrades]);

  function handleExportCsv() {
    if (!filteredTrades.length) return;
    const header = [
      "order_id",
      "timestamp_utc",
      "market_id",
      "side",
      "order_type",
      "clearing_mode",
      "fee_mode",
      "size_usd",
      "exec_price",
      "fee_usd",
      "cow_matched_usd",
      "rebate_usd",
      "realized_pnl_usd",
      "block_height",
    ];
    const rows = filteredTrades.map((t) => [
      t.order_id,
      formatUtcIso(t.timestamp),
      t.market_id,
      t.side,
      t.order_type || (t.reduce_only ? "CLOSE" : "FILL"),
      t.clearing_mode || "POOL",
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
    a.download = `astroperp-trades-${effectiveAddr.slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!effectiveAddr) {
    return (
      <div className="page-container">
        <SpotlightCard className="card-panel" glowColor="rgba(59, 130, 246, 0.16)">
          <div className="card-panel-body dapp-empty" style={{ padding: "36px 20px" }}>
            <span className="dapp-empty-icon">
              <Wallet size={17} />
            </span>
            <h2 style={{ margin: "4px 0 0", fontSize: 18 }}>{mp.connectTitle}</h2>
            <p className="text-secondary" style={{ margin: 0, maxWidth: 520, fontSize: 13 }}>
              {mp.connectDesc} ({network.label})
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
              <button type="button" className="btn btn-primary" onClick={onConnect}>
                <Wallet size={13} />
                <span>{mp.connectBtn}</span>
              </button>
              <button type="button" className="btn" onClick={onOpenOnboarding}>
                <Coins size={13} />
                <span>{mp.setupBtn}</span>
              </button>
            </div>
            {onSetWatchAddress && (
              <form
                className="watch-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = watchDraft.trim();
                  if (/^g1[a-z0-9]{20,60}$/i.test(clean)) {
                    onSetWatchAddress(clean);
                  }
                }}
              >
                <div className="input-box">
                  <input
                    value={watchDraft}
                    onChange={(e) => setWatchDraft(e.target.value)}
                    placeholder={mp.watchPlaceholder}
                    aria-label={mp.watchPlaceholder}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-sm"
                  disabled={!/^g1[a-z0-9]{20,60}$/i.test(watchDraft.trim())}
                >
                  {mp.watchBtn}
                </button>
              </form>
            )}
          </div>
        </SpotlightCard>

        <div className="grid-4">
          <div className="kpi-tile">
            <span className="stat-label">{mp.emptyCard1Title}</span>
            <span className="kpi-sub">{mp.emptyCard1Desc}</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">{mp.emptyCard2Title}</span>
            <span className="kpi-sub">{mp.emptyCard2Desc}</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">{mp.emptyCard3Title}</span>
            <span className="kpi-sub">{mp.emptyCard3Desc}</span>
          </div>
          <div className="kpi-tile">
            <span className="stat-label">{mp.emptyCard4Title}</span>
            <span className="kpi-sub">{mp.emptyCard4Desc}</span>
          </div>
        </div>
      </div>
    );
  }

  const allocSegments = [
    { label: `Wallet ${stableSym}`, val: walletAusdcUsd8, color: "var(--brand-light)" },
    { label: "Wallet GNOT", val: walletGnotUsd8, color: "#93c5fd" },
    { label: "Perp Equity", val: perpEquityUsd8, color: "var(--cyan)" },
    { label: "Junior ALP", val: alpValueUsd8, color: "#34d399" },
    { label: "Senior sALP", val: salpValueUsd8, color: "var(--warn)" },
  ];
  const allocDenom = Math.max(1, allocSegments.reduce((s, seg) => s + seg.val, 0));

  const subTabs: AnimatedTabItem<PortSubTab>[] = [
    { id: "positions", label: mp.tabPositions, badge: positions.length },
    { id: "orders", label: mp.tabOrders, badge: userOrders.length },
    { id: "lp", label: mp.tabLp, badge: (userAlp > 0 ? 1 : 0) + (userSalp > 0 ? 1 : 0) },
    { id: "history", label: mp.tabHistory, badge: userTrades.length },
  ];

  // Sparkline SVG coordinates
  const svgW = 460;
  const svgH = 92;
  const pnlVals = pnlSeries.map((pt) => pt.cumUsd8);
  const pnlMin = pnlVals.length ? Math.min(0, ...pnlVals) : 0;
  const pnlMax = pnlVals.length ? Math.max(0, ...pnlVals) : 1;
  const pnlSpan = Math.max(1, pnlMax - pnlMin);
  const curveCoords = pnlSeries.map((pt, i) => {
    const x = pnlSeries.length === 1 ? svgW / 2 : (i / (pnlSeries.length - 1)) * (svgW - 16) + 8;
    const y = svgH - 10 - ((pt.cumUsd8 - pnlMin) / pnlSpan) * (svgH - 20);
    return { ...pt, x, y };
  });
  const polylinePts = curveCoords.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  const zeroY = svgH - 10 - ((0 - pnlMin) / pnlSpan) * (svgH - 20);
  const areaPts =
    curveCoords.length >= 2
      ? `${curveCoords[0].x.toFixed(1)},${zeroY.toFixed(1)} ${polylinePts} ${curveCoords[curveCoords.length - 1].x.toFixed(1)},${zeroY.toFixed(1)}`
      : "";
  const hoveredPt = hoveredCurveIdx !== null ? curveCoords[hoveredCurveIdx] : null;
  const lastPnlUsd8 = pnlSeries.length ? pnlSeries[pnlSeries.length - 1].cumUsd8 : 0;

  return (
    <div className="page-container">
      {isWatchOnly && (
        <div className="watch-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="v2-pill cow">{mp.watchBanner}</span>
            <span className="mono">{effectiveAddr}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => onSetWatchAddress?.("")}>
              {mp.watchClearBtn}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onConnect}>
              {mp.connectBtn}
            </button>
          </div>
        </div>
      )}

      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">{mp.totalEquity}</span>
          <span className="kpi-val">{formatUsd8(totalEquityUsd8)}</span>
          <span className="kpi-sub mono">
            {formatToken6(ausdcBalance)} {stableSym} · {formatToken6(ugnotBalance)} GNOT
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mp.perpMarginUpnl}</span>
          <span className={`kpi-val ${perpUpnlUsd8 >= 0 ? "pos-long" : "pos-short"}`}>
            {perpUpnlUsd8 >= 0 ? "+" : ""}
            {formatUsd8(perpUpnlUsd8)}
          </span>
          <span className="kpi-sub">
            <span className="mono">{formatUsd8(perpLockedUsd8)}</span> ({positions.length})
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mp.lpHoldings}</span>
          <span className="kpi-val">{formatUsd8(lpTotalUsd8)}</span>
          <span className="kpi-sub mono">
            {formatToken6(userAlp)} ALP · {formatToken6(userSalp)} sALP
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mp.savingsLabel}</span>
          <span className="kpi-val" style={{ color: "var(--cyan)" }}>
            {formatUsd8(totalSavingsUsd8)}
          </span>
          <span className="kpi-sub">
            {formatUsd8(totalRebatesUsd8)} · CoW {formatUsd8(estCowSavedUsd8)}
          </span>
        </div>
      </div>

      <div className="port-analytics-strip">
        <div className="kpi-tile">
          <span className="stat-label">{mp.winRateLabel}</span>
          <span className="kpi-val" style={{ fontSize: 16 }}>
            {analytics.winRatePct !== null ? `${analytics.winRatePct.toFixed(1)}%` : "—"}
          </span>
          <span className="kpi-sub">
            {analytics.winCount}/{analytics.closedCount} closed
          </span>
        </div>
        <div className="kpi-tile">
          <span className="stat-label">{mp.avgPnlLabel}</span>
          <span className={`kpi-val ${analytics.avgPnlUsd8 >= 0 ? "pos-long" : "pos-short"}`} style={{ fontSize: 16 }}>
            {analytics.closedCount > 0
              ? `${analytics.avgPnlUsd8 >= 0 ? "+" : ""}${formatUsd8(analytics.avgPnlUsd8)}`
              : "—"}
          </span>
          <span className="kpi-sub">{userTrades.length} fills</span>
        </div>
        <div className="kpi-tile">
          <span className="stat-label">{mp.feesVsSavedLabel}</span>
          <span className="kpi-val" style={{ fontSize: 16 }}>
            {formatUsd8(analytics.feesPaidUsd8)}
          </span>
          <span className="kpi-sub pos-long">+{formatUsd8(totalSavingsUsd8)} saved</span>
        </div>
        <div className="kpi-tile">
          <span className="stat-label">{mp.tabOrders}</span>
          <span className="kpi-val" style={{ fontSize: 16 }}>{userOrders.length}</span>
          <span className="kpi-sub">{positions.length} active pos</span>
        </div>
      </div>

      <div className="grid-2">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>{mp.allocTitle}</strong>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              {effectiveAddr.slice(0, 8)}...{effectiveAddr.slice(-5)}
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
            <strong style={{ fontSize: 12 }}>{mp.curveTitle}</strong>
            <span className={`mono ${lastPnlUsd8 >= 0 ? "pos-long" : "pos-short"}`} style={{ fontSize: 11 }}>
              {pnlSeries.length > 0 ? `${lastPnlUsd8 >= 0 ? "+" : ""}${formatUsd8(lastPnlUsd8)}` : "—"}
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
              <div className="pnl-curve-wrap" onMouseLeave={() => setHoveredCurveIdx(null)}>
                {hoveredPt && (
                  <div className="pnl-tooltip">
                    <strong>{hoveredPt.label}</strong>
                    <span className={hoveredPt.tradePnlUsd8 >= 0 ? "pos-long" : "pos-short"}>
                      {hoveredPt.tradePnlUsd8 >= 0 ? "+" : ""}
                      {formatUsd8(hoveredPt.tradePnlUsd8)}
                    </span>
                    <span className="text-secondary">
                      Cum {hoveredPt.cumUsd8 >= 0 ? "+" : ""}
                      {formatUsd8(hoveredPt.cumUsd8)}
                    </span>
                  </div>
                )}
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="pnl-curve-svg" role="img" aria-label="Cumulative realized PnL curve">
                  <defs>
                    <linearGradient id="pnlCurveGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={lastPnlUsd8 >= 0 ? "#10b981" : "#ef4444"} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={lastPnlUsd8 >= 0 ? "#10b981" : "#ef4444"} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <line
                    x1="8"
                    x2={svgW - 8}
                    y1={zeroY}
                    y2={zeroY}
                    stroke="rgba(148, 163, 184, 0.25)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  {areaPts && <polygon fill="url(#pnlCurveGrad)" points={areaPts} />}
                  <polyline
                    fill="none"
                    stroke={lastPnlUsd8 >= 0 ? "#10b981" : "#ef4444"}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePts}
                  />
                  {curveCoords.map((pt, idx) => (
                    <circle
                      key={`pt-${pt.orderId}-${idx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredCurveIdx === idx ? 4.5 : 2.6}
                      fill={pt.cumUsd8 >= 0 ? "#34d399" : "#f87171"}
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoveredCurveIdx(idx)}
                      onFocus={() => setHoveredCurveIdx(idx)}
                    />
                  ))}
                </svg>
              </div>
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

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {subTab === "history" && userTrades.length > 0 && (
              <>
                <div className="chip-group">
                  {(["7d", "30d", "all"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`chip-btn ${timeRange === r ? "active" : ""}`}
                      onClick={() => setTimeRange(r)}
                    >
                      {r.toUpperCase()}
                    </button>
                  ))}
                </div>
                {distinctTradeMarkets.length > 1 && (
                  <select
                    className="select-compact"
                    value={marketFilter}
                    onChange={(e) => setMarketFilter(e.target.value)}
                    aria-label={mp.allMarketsOpt}
                  >
                    <option value="all">{mp.allMarketsOpt}</option>
                    {distinctTradeMarkets.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" className="btn btn-sm" onClick={handleExportCsv} disabled={!filteredTrades.length}>
                  <Download size={12} />
                  <span>{mp.exportCsv}</span>
                </button>
              </>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onLaunchTrade()}>
              <span>{mp.openTerminal}</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        <div className="table-wrap">
          {subTab === "positions" && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{mp.colMarket}</th>
                  <th>{mp.colSide}</th>
                  <th>{mp.colSize}</th>
                  <th>{mp.colCollateral}</th>
                  <th>{mp.colEntryMark}</th>
                  <th>{mp.colLiq}</th>
                  <th>{mp.colUpnl}</th>
                  <th style={{ textAlign: "right" }}>{mp.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {positions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      {mp.noPositions}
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
                          {formatToken6(p.collateral_amt)} {p.collateral_denom === "ausdc" ? stableSym : "GNOT"}
                        </td>
                        <td className="mono">
                          {entryFmt} → {markFmt}
                        </td>
                        <td className="mono text-secondary">
                          <div className="pos-health-wrap">
                            <span>
                              {softLiq > 0 ? `${formatMarketPriceNum(softLiq, mkt, ratio)} / ` : ""}
                              {liq > 0 ? formatMarketPriceNum(liq, mkt, ratio) : "—"}
                            </span>
                            {liq > 0 && mark8 > 0 && (() => {
                              const markUsd = mark8 / 1e8;
                              const distPct =
                                p.side === "LONG"
                                  ? ((markUsd - liq) / markUsd) * 100
                                  : ((liq - markUsd) / markUsd) * 100;
                              const fillPct = Math.max(6, Math.min(100, distPct * 4));
                              const inSoft =
                                softLiq > 0 && (p.side === "LONG" ? markUsd <= softLiq : markUsd >= softLiq);
                              const cls = distPct <= 4 ? "is-danger" : inSoft ? "is-warn" : "is-safe";
                              return (
                                <div className="pos-health-track" title={`Distance to Liq: ${distPct.toFixed(2)}%`}>
                                  <div className={`pos-health-fill ${cls}`} style={{ width: `${fillPct}%` }} />
                                </div>
                              );
                            })()}
                          </div>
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
                              {mp.manageBtn}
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
                      {mp.noOrders}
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
                    First-loss cushion · 1.0x TVL-weighted fee &amp; gain share
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="btn-ghost" onClick={onNavigateVault}>
                      {mp.manageBtn} ALP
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
                      Protected tranche · {seniorFeeWeightX}x fee / {seniorGainWeightX}x gain (TVL-weighted)
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button type="button" className="btn-ghost" onClick={onNavigateVault}>
                        <Vault size={11} style={{ marginRight: 4 }} />
                        {mp.manageBtn} sALP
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
                {filteredTrades.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-cell">
                      {mp.noTrades}
                    </td>
                  </tr>
                ) : (
                  filteredTrades.map((t, idx) => {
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
                            {(t.clearing_mode ?? "").toUpperCase() === "RFQ" && <span className="v2-pill cow">RFQ</span>}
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
