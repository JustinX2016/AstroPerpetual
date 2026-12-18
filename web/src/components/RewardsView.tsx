import { ArrowRight, Check, Gift, Repeat, ShieldCheck, Sparkles, Trophy, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../lib/i18n";
import { formatCompactUsd8, formatStableLabel, formatToken6, formatUsd8, isRatioMarket, quoteTokenSymbol } from "../lib/perpMath";
import type { EngineState, MarketInfo, NetworkConfig, PositionInfo, TradeRecordInfo, VaultState } from "../types/perp";
import { SpotlightCard } from "./animate-ui";
import type { AppTab } from "./Header";

interface RewardsViewProps {
  network?: NetworkConfig;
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
  network,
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
  const { m } = useI18n();
  const mr = m.dapp.rewards;
  const stableSym = quoteTokenSymbol(network);
  const isMainnet = Boolean(network?.id.startsWith("mainnet"));
  const [feedScope, setFeedScope] = useState<"all" | "mine">("all");
  const mktById = useMemo(() => new Map(markets.map((m) => [m.market_id, m])), [markets]);

  const userTrades = useMemo(
    () => (account ? recentTrades.filter((t) => t.trader === account) : []),
    [recentTrades, account]
  );

  const scopedTrades = feedScope === "mine" && account ? userTrades : recentTrades;

  const cowTrades = useMemo(
    () => scopedTrades.filter((t) => (t.cow_matched_usd ?? 0) > 0).slice(0, 12),
    [scopedTrades]
  );

  const rebateTrades = useMemo(
    () => scopedTrades.filter((t) => (t.rebate_usd ?? 0) > 0).slice(0, 12),
    [scopedTrades]
  );

  const userTotalSavingsUsd8 = useMemo(() => {
    let total = 0;
    for (const t of userTrades) {
      total += t.rebate_usd ?? 0;
      const cowMatched = t.cow_matched_usd ?? 0;
      if (cowMatched > 0) {
        const mkt = mktById.get(t.market_id);
        const takerBps = mkt?.taker_fee_bps ?? 6;
        const cowDiscBps = mkt?.cow_fee_discount_bps ?? 5000;
        total += Math.floor((cowMatched * takerBps * cowDiscBps) / 100_000_000);
      }
    }
    return total;
  }, [userTrades, mktById]);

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

  const questStatusMap: Record<string, { done: boolean; onAction?: () => void }> = {
    connect: { done: Boolean(account), onAction: account ? undefined : onConnect },
    faucet: { done: hasFunded, onAction: onOpenOnboarding },
    vault: { done: hasLp, onAction: () => onNavigate("vault") },
    pnl: { done: hasPnlShare, onAction: () => onLaunchTrade("BTC-USD") },
    ratio: { done: hasRatio, onAction: () => onLaunchTrade("ETH-BTC") },
    rebate: { done: hasRebate, onAction: () => onNavigate("markets") },
  };

  const quests = mr.quests.map((q) => {
    const st = questStatusMap[q.id] ?? { done: false };
    let title = q.title;
    let desc = q.desc;
    let ctaLabel = st.done ? q.ctaDone : q.ctaPending;
    if (isMainnet) {
      if (q.id === "connect") desc = mr.mainnetQuest1Desc;
      if (q.id === "faucet") {
        title = mr.mainnetQuest2Title;
        desc = mr.mainnetQuest2Desc;
        ctaLabel = mr.mainnetQuest2Cta;
      }
    }
    return {
      ...q,
      title: formatStableLabel(title, stableSym),
      desc: formatStableLabel(desc, stableSym),
      done: st.done,
      ctaLabel: formatStableLabel(ctaLabel, stableSym),
      onAction: st.onAction,
    };
  });

  const completedCount = quests.filter((q) => q.done).length;
  const progressPct = (completedCount / quests.length) * 100;

  return (
    <div className="page-container">
      <SpotlightCard className="vault-hero-banner" glowColor="rgba(34, 211, 238, 0.16)">
        <div className="vault-hero-copy">
          <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Gift size={12} color="var(--cyan)" /> {mr.eyebrow}
          </span>
          <h2>{mr.title}</h2>
          <p className="text-secondary" style={{ margin: 0, maxWidth: 660, fontSize: 12.5 }}>
            {formatStableLabel(mr.desc, stableSym)}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onNavigate("leaderboard")}>
          <Trophy size={13} />
          <span>{mr.viewLeaderboard}</span>
          <ArrowRight size={13} />
        </button>
      </SpotlightCard>

      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">{mr.poolLabel}</span>
          <span className="kpi-val" style={{ color: "var(--cyan)" }}>
            {vaultState?.loss_rebate_ausdc !== undefined
              ? `${formatToken6(vaultState.loss_rebate_ausdc)} ${stableSym}`
              : "—"}
          </span>
          <span className="kpi-sub">
            {((vaultState?.loss_rebate_share_bps ?? 500) / 100).toFixed(0)}% fees + 20% funding
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mr.waiversPaidLabel}</span>
          <span className="kpi-val pos-long">{formatUsd8(totalWaiversAndRebatesUsd8)}</span>
          <span className="kpi-sub">
            {formatUsd8(engineState?.total_skew_fee_waived_usd ?? 0)} · {formatUsd8(engineState?.total_loss_rebates_usd ?? 0)}
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mr.cowVolLabel}</span>
          <span className="kpi-val" style={{ color: "var(--brand-tint)" }}>
            {engineState?.total_cow_matched_usd !== undefined
              ? formatCompactUsd8(engineState.total_cow_matched_usd)
              : "—"}
          </span>
          <span className="kpi-sub">{engineState?.total_cow_batches ?? 0} batches</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mr.cowSavedLabel}</span>
          <span className="kpi-val">{formatUsd8(engineState?.total_cow_fee_saved_usd ?? 0)}</span>
          <span className="kpi-sub">-50% CoW</span>
        </div>
      </div>

      {/* Live Onyx Feature Checklist */}
      <div className="card-panel">
        <div className="pane-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={13} color="var(--cyan)" />
            <strong style={{ fontSize: 12 }}>{mr.checklistTitle}</strong>
          </div>
          <span className="mono pos-long" style={{ fontSize: 11 }}>
            {completedCount} / {quests.length} {mr.completedSuffix}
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
                        <Check size={10} /> {mr.doneBadge}
                      </span>
                    ) : (
                      mr.pendingBadge
                    )}
                  </span>
                </div>
                <p className="text-secondary" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.45 }}>
                  {q.desc}
                </p>
                <div style={{ marginTop: "auto", paddingTop: 4 }}>
                  {!account && q.id !== "faucet" && q.id !== "connect" ? (
                    <button type="button" className="btn-ghost" onClick={onConnect}>
                      <Wallet size={11} style={{ marginRight: 4 }} /> {mr.connectFirst}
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
        </div>
      </div>

      {/* Global Live CoW & Rebate Feeds */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div className="chip-group" role="group" aria-label="Activity feed scope">
          <button
            type="button"
            className={`chip-btn ${feedScope === "all" ? "active" : ""}`}
            onClick={() => setFeedScope("all")}
          >
            {mr.allNetworkTab}
          </button>
          <button
            type="button"
            className={`chip-btn ${feedScope === "mine" ? "active" : ""}`}
            disabled={!account}
            onClick={() => setFeedScope("mine")}
          >
            {mr.myActivityTab}
          </button>
        </div>
        {account && (
          <span className="v2-pill rebate mono">
            {mr.mySavingsLabel}: {formatUsd8(userTotalSavingsUsd8)}
          </span>
        )}
      </div>

      <div className="grid-2">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <Repeat size={13} color="var(--brand-tint)" /> {mr.recentCowTitle}
            </strong>
            <span className="v2-pill cow">CoW</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{mr.colMarket}</th>
                  <th>{mr.colSide}</th>
                  <th>{mr.colCowMatched}</th>
                  <th style={{ textAlign: "right" }}>{mr.colBlock}</th>
                </tr>
              </thead>
              <tbody>
                {cowTrades.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      {mr.emptyCow}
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
              <ShieldCheck size={13} color="var(--cyan)" /> {mr.recentRebatesTitle}
            </strong>
            <span className="v2-pill rebate">
              {((vaultState?.loss_rebate_share_bps ?? 500) / 100).toFixed(0)}% Fees · 20% Funding
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{mr.colMarket}</th>
                  <th>{mr.colSide}</th>
                  <th>{mr.colSize}</th>
                  <th style={{ textAlign: "right" }}>{mr.colRebate} ({stableSym})</th>
                </tr>
              </thead>
              <tbody>
                {rebateTrades.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      {mr.emptyRebates}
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
