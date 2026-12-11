import { ArrowRight, Check, Gift, Repeat, ShieldCheck, Sparkles, Trophy, Wallet } from "lucide-react";
import { useMemo } from "react";
import { formatCompactUsd8, formatToken6, formatUsd8, isRatioMarket } from "../lib/perpMath";
import type { EngineState, MarketInfo, PositionInfo, TradeRecordInfo, VaultState } from "../types/perp";
import { SpotlightCard } from "./animate-ui";
import type { AppTab } from "./Header";

interface RewardsViewProps {
  account: string;
  ausdcBalance: number;
  markets: MarketInfo[];
  positions: PositionInfo[];
  recentTrades: TradeRecordInfo[];
  engineState?: EngineState;
  vaultState?: VaultState;
  onConnect: () => void;
  onOpenOnboarding: () => void;
  onLaunchTrade: (marketId?: string) => void;
  onNavigate: (tab: AppTab) => void;
}

export function RewardsView({
  account,
  ausdcBalance,
  markets,
  positions,
  recentTrades,
  engineState,
  vaultState,
  onConnect,
  onOpenOnboarding,
  onLaunchTrade,
  onNavigate,
}: RewardsViewProps) {
  const mktById = useMemo(() => new Map(markets.map((m) => [m.market_id, m])), [markets]);

  const userTrades = useMemo(
    () => (account ? recentTrades.filter((t) => t.trader === account) : []),
    [recentTrades, account]
  );

  const cowTrades = useMemo(
    () => recentTrades.filter((t) => (t.cow_matched_usd ?? 0) > 0).slice(0, 12),
    [recentTrades]
  );

  const rebateTrades = useMemo(
    () => recentTrades.filter((t) => (t.rebate_usd ?? 0) > 0).slice(0, 12),
    [recentTrades]
  );

  const totalWaiversAndRebatesUsd8 =
    (engineState?.total_skew_fee_waived_usd ?? 0) +
    (engineState?.total_maker_rebates_usd ?? 0) +
    (engineState?.total_loss_rebates_usd ?? 0);

  const hasLp = (vaultState?.user_alp_balance ?? 0) > 0 || (vaultState?.user_salp_balance ?? 0) > 0;
  const hasFunded = Boolean(account) && (ausdcBalance > 0 || positions.length > 0 || userTrades.length > 0 || hasLp);
  const hasPnlShare =
    positions.some((p) => p.fee_mode === "PNL_SHARE") || userTrades.some((t) => t.fee_mode === "PNL_SHARE");
  const hasRatio =
    positions.some((p) => isRatioMarket(mktById.get(p.market_id))) ||
    userTrades.some((t) => isRatioMarket(mktById.get(t.market_id)));
  const hasRebate =
    positions.some((p) => Boolean(p.skew_rebate_eligible)) || userTrades.some((t) => (t.rebate_usd ?? 0) > 0);

  const quests = [
    {
      id: "connect",
      title: "1. Connect Adena Wallet",
      desc: "Authorize Onyx testnet session for non-custodial signing.",
      done: Boolean(account),
      ctaLabel: account ? "Connected" : "Connect Adena",
      onAction: account ? undefined : onConnect,
    },
    {
      id: "faucet",
      title: "2. Fund / Claim Testnet aUSDC",
      desc: "Hold free Onyx testnet aUSDC collateral or open margin.",
      done: hasFunded,
      ctaLabel: "Setup Guide",
      onAction: onOpenOnboarding,
    },
    {
      id: "vault",
      title: "3. Provide Two-Tranche Liquidity",
      desc: "Mint Senior sALP or Junior ALP shares in the LP Vault.",
      done: hasLp,
      ctaLabel: "Open Vault",
      onAction: () => onNavigate("vault"),
    },
    {
      id: "pnl",
      title: "4. Open a $0-Fee PnL-Share Trade",
      desc: "Commit a position using Zero-Upfront PnL-Share mode.",
      done: hasPnlShare,
      ctaLabel: "Trade PnL-Share",
      onAction: () => onLaunchTrade("BTC-USD"),
    },
    {
      id: "ratio",
      title: "5. Trade a Synthetic Ratio Perp",
      desc: "Execute ETH-BTC, GNOT-ATOM, or BTC-GNOT relative strength.",
      done: hasRatio,
      ctaLabel: "Trade ETH-BTC",
      onAction: () => onLaunchTrade("ETH-BTC"),
    },
    {
      id: "rebate",
      title: "6. Capture a Counter-Skew Rebate",
      desc: "Take the uncrowded side to collect +2 bps aUSDC maker rebate.",
      done: hasRebate,
      ctaLabel: "Find Skew Edge",
      onAction: () => onNavigate("markets"),
    },
  ];

  const completedCount = quests.filter((q) => q.done).length;
  const progressPct = (completedCount / quests.length) * 100;

  return (
    <div className="page-container">
      <SpotlightCard className="vault-hero-banner" glowColor="rgba(34, 211, 238, 0.16)">
        <div className="vault-hero-copy">
          <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Gift size={12} color="var(--cyan)" /> Transparent On-Chain Incentives
          </span>
          <h2>Rebates, CoW Netting &amp; Onyx Checklist</h2>
          <p className="text-secondary" style={{ margin: 0, maxWidth: 660, fontSize: 12.5 }}>
            Real <span className="mono">aUSDC</span> fee waivers, CoW batch discounts, and counter-skew maker rebates paid
            directly by Engine v2 on-chain — zero opaque points formulas.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onNavigate("leaderboard")}>
          <Trophy size={13} />
          <span>View Leaderboard</span>
          <ArrowRight size={13} />
        </button>
      </SpotlightCard>

      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">Skew Loss Rebate Pool</span>
          <span className="kpi-val" style={{ color: "var(--cyan)" }}>
            {vaultState?.loss_rebate_ausdc !== undefined
              ? `${formatToken6(vaultState.loss_rebate_ausdc)} aUSDC`
              : "—"}
          </span>
          <span className="kpi-sub">
            Funded by {((vaultState?.loss_rebate_share_bps ?? 1000) / 100).toFixed(0)}% protocol fees + 20% funding
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Total Waivers &amp; Rebates Paid</span>
          <span className="kpi-val pos-long">{formatUsd8(totalWaiversAndRebatesUsd8)}</span>
          <span className="kpi-sub">
            Waived {formatUsd8(engineState?.total_skew_fee_waived_usd ?? 0)} · Loss {formatUsd8(engineState?.total_loss_rebates_usd ?? 0)}
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">CoW Volume Matched</span>
          <span className="kpi-val" style={{ color: "var(--brand-tint)" }}>
            {engineState?.total_cow_matched_usd !== undefined
              ? formatCompactUsd8(engineState.total_cow_matched_usd)
              : "—"}
          </span>
          <span className="kpi-sub">{engineState?.total_cow_batches ?? 0} peer-to-peer clearing batches</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">CoW Fees Saved</span>
          <span className="kpi-val">{formatUsd8(engineState?.total_cow_fee_saved_usd ?? 0)}</span>
          <span className="kpi-sub">-50% taker fee savings on matched opposite flow</span>
        </div>
      </div>

      {/* Live Onyx Feature Checklist */}
      <div className="card-panel">
        <div className="pane-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={13} color="var(--cyan)" />
            <strong style={{ fontSize: 12 }}>On-Chain Onyx Testnet Feature Checklist</strong>
          </div>
          <span className="mono pos-long" style={{ fontSize: 11 }}>
            {completedCount} / {quests.length} completed
          </span>
        </div>
        <div className="card-panel-body" style={{ gap: 12 }}>
          <div className="tranche-split-track" style={{ height: 7 }}>
            <div className="tranche-split-junior" style={{ width: `${Math.max(4, progressPct)}%` }} />
          </div>

          <div className="quest-grid">
            {quests.map((q) => (
              <div key={q.id} className={`quest-card ${q.done ? "is-done" : ""}`}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{q.title}</strong>
                  <span className={`badge-soft ${q.done ? "badge-long" : ""}`}>
                    {q.done ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                        <Check size={10} /> DONE
                      </span>
                    ) : (
                      "PENDING"
                    )}
                  </span>
                </div>
                <p className="text-secondary" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.45 }}>
                  {q.desc}
                </p>
                <div style={{ marginTop: "auto", paddingTop: 4 }}>
                  {!account && q.id !== "faucet" && q.id !== "connect" ? (
                    <button type="button" className="btn-ghost" onClick={onConnect}>
                      <Wallet size={11} style={{ marginRight: 4 }} /> Connect Adena first
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={q.done && q.id === "connect"}
                      onClick={q.onAction}
                    >
                      <span>{q.ctaLabel}</span>
                      <ArrowRight size={11} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="text-muted" style={{ fontSize: 11 }}>
            Verification reads live wallet balances, open positions, LP vault shares, and loaded recent settlements.
          </div>
        </div>
      </div>

      {/* Global Live CoW & Rebate Feeds */}
      <div className="grid-2">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <Repeat size={13} color="var(--brand-tint)" /> Recent CoW Batch Matches
            </strong>
            <span className="v2-pill cow">Live Settled Flow</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Side</th>
                  <th>CoW Matched</th>
                  <th style={{ textAlign: "right" }}>Block</th>
                </tr>
              </thead>
              <tbody>
                {cowTrades.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      No CoW batch fills recorded yet on this cluster ({engineState?.total_cow_batches ?? 0} cumulative
                      batches). Commit opposing Long/Short orders in the same market window to clear at Oracle Mid with 50% off.
                    </td>
                  </tr>
                ) : (
                  cowTrades.map((t, idx) => (
                    <tr key={`cow-${t.order_id}-${t.order_type || "T"}-${t.block_height}-${idx}`}>
                      <td style={{ fontWeight: 600 }}>{t.market_id}</td>
                      <td>
                        <span className={t.side === "LONG" ? "pos-long" : "pos-short"}>{t.side}</span>
                      </td>
                      <td className="mono">{formatUsd8(t.cow_matched_usd ?? 0)}</td>
                      <td className="mono text-muted" style={{ textAlign: "right" }}>
                        #{t.block_height}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <ShieldCheck size={13} color="var(--cyan)" /> Recent Skew Rebate Payouts
            </strong>
            <span className="v2-pill rebate">10% Fees · 20% Funding</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Side</th>
                  <th>Size</th>
                  <th style={{ textAlign: "right" }}>Rebate (aUSDC)</th>
                </tr>
              </thead>
              <tbody>
                {rebateTrades.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      No counter-skew rebates distributed yet. Pool holds{" "}
                      <span className="mono">
                        {vaultState?.loss_rebate_ausdc !== undefined ? `${formatToken6(vaultState.loss_rebate_ausdc)} aUSDC` : "—"}
                      </span>{" "}
                      ready to pay counter-skew fills (+2 bps maker rebate + up to 20% loss rebate).
                    </td>
                  </tr>
                ) : (
                  rebateTrades.map((t, idx) => (
                    <tr key={`reb-${t.order_id}-${t.order_type || "T"}-${t.block_height}-${idx}`}>
                      <td style={{ fontWeight: 600 }}>{t.market_id}</td>
                      <td>
                        <span className={t.side === "LONG" ? "pos-long" : "pos-short"}>{t.side}</span>
                      </td>
                      <td className="mono">{formatUsd8(t.size_usd)}</td>
                      <td className="mono pos-long" style={{ textAlign: "right" }}>
                        +{formatUsd8(t.rebate_usd ?? 0)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
