import { Activity, ArrowRight, Check, Copy, Search, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import { formatCompactUsd8, formatToken6, formatUsd8, quoteTokenSymbol } from "../lib/perpMath";
import type { LeaderboardEntry, NetworkConfig, TradeRecordInfo, VaultState } from "../types/perp";
import { SpotlightCard } from "./animate-ui";

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  recentTrades?: TradeRecordInfo[];
  account?: string;
  network?: NetworkConfig;
  indexerUrl: string;
  indexerConnected?: boolean;
  vaultState?: VaultState;
  onLaunchTrade?: () => void;
  onInspectWallet?: (addr: string) => void;
}

export function LeaderboardView({
  entries,
  recentTrades = [],
  account = "",
  network,
  indexerConnected,
  vaultState,
  onLaunchTrade,
  onInspectWallet,
}: LeaderboardViewProps) {
  const { m } = useI18n();
  const ml = m.dapp.leaderboard;
  const stableSym = quoteTokenSymbol(network);
  const [copiedAddr, setCopiedAddr] = useState("");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"pnl" | "volume" | "trades">("pnl");
  const [timeRange, setTimeRange] = useState<"all" | "30d" | "7d">("all");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const effectiveEntries = useMemo(() => {
    let base: LeaderboardEntry[] = [];
    if (entries.length > 0 && timeRange === "all") {
      base = [...entries];
    } else if (recentTrades.length > 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const cutoff = timeRange === "7d" ? nowSec - 7 * 86400 : timeRange === "30d" ? nowSec - 30 * 86400 : 0;
      const agg = new Map<string, LeaderboardEntry>();
      for (const tr of recentTrades) {
        if (!tr.trader) continue;
        if (cutoff > 0 && tr.timestamp > 0 && tr.timestamp < cutoff) continue;
        const cur = agg.get(tr.trader) ?? { trader: tr.trader, volume_usd: 0, trades: 0, realized_pnl: 0 };
        cur.volume_usd += Number(tr.size_usd || 0);
        cur.trades += 1;
        cur.realized_pnl += Number(tr.realized_pnl || 0);
        agg.set(tr.trader, cur);
      }
      base = Array.from(agg.values());
    } else if (entries.length > 0) {
      base = [...entries];
    }

    return base.sort((a, b) => {
      if (sortBy === "volume") return b.volume_usd - a.volume_usd || b.realized_pnl - a.realized_pnl;
      if (sortBy === "trades") return b.trades - a.trades || b.volume_usd - a.volume_usd;
      return b.realized_pnl !== a.realized_pnl ? b.realized_pnl - a.realized_pnl : b.volume_usd - a.volume_usd;
    });
  }, [entries, recentTrades, sortBy, timeRange]);
  const usingFallback = (entries.length === 0 || timeRange !== "all") && effectiveEntries.length > 0;

  const maxVol = effectiveEntries.reduce((mx, e) => Math.max(mx, e.volume_usd), 0);
  const totalVol = effectiveEntries.reduce((s, e) => s + e.volume_usd, 0);
  const totalTrades = effectiveEntries.reduce((s, e) => s + e.trades, 0);

  const rankedEntries = effectiveEntries.map((e, idx) => ({ ...e, rank: idx + 1 }));
  const visibleEntries = rankedEntries.filter((e) =>
    query.trim() ? e.trader.toLowerCase().includes(query.trim().toLowerCase()) : true
  );

  const podiumSlots = [0, 1, 2] as const;
  const podiumMeta = [
    { rank: "#1", title: ml.podium1, cls: "is-gold" },
    { rank: "#2", title: ml.podium2, cls: "is-silver" },
    { rank: "#3", title: ml.podium3, cls: "is-bronze" },
  ] as const;
  const yourRankRow = account ? rankedEntries.find((r) => r.trader === account) : undefined;

  return (
    <div className="page-container">
      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">{ml.tradersLabel}</span>
          <span className="kpi-val">{effectiveEntries.length}</span>
          <span className="kpi-sub">
            {network?.chainId ?? "onyx-1"}{usingFallback ? " (On-chain fallback)" : ""}
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{ml.volLabel}</span>
          <span className="kpi-val">{totalVol > 0 ? formatCompactUsd8(totalVol) : "$0"}</span>
          <span className="kpi-sub">USD / Ratio</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{ml.execsLabel}</span>
          <span className="kpi-val">{totalTrades}</span>
          <span className="kpi-sub">CoW · Limit · Soft Liq</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{ml.poolLabel}</span>
          <span className="kpi-val pos-long">
            {vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0, 0)} ${stableSym}` : "—"}
          </span>
          <span className="kpi-sub">{m.home.kpiRebateSub}</span>
        </div>
      </div>

      {account && (
        <div className="lb-your-rank">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="v2-pill cow mono">{ml.yourRankLabel}</span>
            <strong className="mono">
              {yourRankRow ? `#${yourRankRow.rank} / ${rankedEntries.length}` : ml.unrankedLabel}
            </strong>
            {yourRankRow && (
              <span className="mono text-secondary" style={{ fontSize: 12 }}>
                Vol {formatCompactUsd8(yourRankRow.volume_usd)} · {yourRankRow.trades} {ml.colTrades} ·{" "}
                <span className={yourRankRow.realized_pnl >= 0 ? "pos-long" : "pos-short"}>
                  {yourRankRow.realized_pnl >= 0 ? "+" : ""}
                  {formatUsd8(yourRankRow.realized_pnl)}
                </span>
              </span>
            )}
          </div>
          {!yourRankRow && onLaunchTrade && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onLaunchTrade}>
              <span>{ml.tradeNow}</span>
              <ArrowRight size={12} />
            </button>
          )}
        </div>
      )}

      <div className="lb-podium">
        {podiumSlots.map((idx) => {
          const e = effectiveEntries[idx];
          const meta = podiumMeta[idx];
          return (
            <SpotlightCard key={meta.rank} className={`lb-podium-card ${meta.cls}`}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span className="mono lb-rank-badge">{meta.rank} · {meta.title}</span>
                <Trophy size={14} color={idx === 0 ? "#fbbf24" : idx === 1 ? "#cbd5e1" : "#f59e0b"} />
              </div>

              {e ? (
                <>
                  <div className="mono" style={{ fontSize: 13, fontWeight: 700, wordBreak: "break-all" }}>
                    {e.trader.slice(0, 10)}...{e.trader.slice(-6)}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                    <span className="text-secondary">
                      Vol: <strong className="mono">{formatCompactUsd8(e.volume_usd)}</strong>
                    </span>
                    <span className={`mono ${e.realized_pnl >= 0 ? "pos-long" : "pos-short"}`} style={{ fontWeight: 600 }}>
                      {e.realized_pnl >= 0 ? "+" : ""}
                      {formatUsd8(e.realized_pnl)}
                    </span>
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div className="text-secondary" style={{ fontSize: 12, fontWeight: 600 }}>
                    {ml.unclaimedSeat}
                  </div>
                  <div className="text-muted" style={{ fontSize: 11 }}>
                    {ml.unclaimedHint} ({network?.chainId ?? "gnoland-1"} · {meta.rank}).
                  </div>
                </div>
              )}
            </SpotlightCard>
          );
        })}
      </div>

      <div className="card-panel">
        <div className="pane-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Trophy size={14} color="var(--warn)" />
            <strong style={{ fontSize: 13 }}>{m.titles.leaderboard}</strong>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              ({indexerConnected === true ? "Live" : "Offline"})
            </span>
          </div>

          <div className="lb-controls-row">
            <div className="chip-group" role="group" aria-label="Leaderboard sort metric">
              {(
                [
                  { id: "pnl", label: ml.sortPnl },
                  { id: "volume", label: ml.sortVol },
                  { id: "trades", label: ml.sortTrades },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`chip-btn ${sortBy === s.id ? "active" : ""}`}
                  onClick={() => setSortBy(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="chip-group" role="group" aria-label="Leaderboard timeframe">
              {(["7d", "30d", "all"] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`chip-btn ${timeRange === tf ? "active" : ""}`}
                  onClick={() => setTimeRange(tf)}
                >
                  {tf.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="lb-search">
              <Search size={12} color="var(--text-muted)" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={ml.searchPlaceholder}
                aria-label={ml.searchPlaceholder}
              />
            </div>
            {onLaunchTrade && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onLaunchTrade}>
                <span>{ml.tradeNow}</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{ml.colRank}</th>
                <th>{ml.colTrader}</th>
                <th>{ml.colTrades}</th>
                <th>{ml.colVolume}</th>
                <th>{ml.colShare}</th>
                <th style={{ textAlign: "right" }}>{ml.colPnl}</th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    <div className="dapp-empty">
                      <span className="dapp-empty-icon">
                        <Activity size={16} />
                      </span>
                      <strong>{ml.emptyTitle}</strong>
                      <span className="text-muted">{ml.emptyDesc}</span>
                      {entries.length === 0 && onLaunchTrade && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={onLaunchTrade}>
                          {ml.tradeNow}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                visibleEntries.map((e) => {
                  const rank = e.rank;
                  const rankColor =
                    rank === 1 ? "var(--warn)" : rank === 2 ? "#cbd5e1" : rank === 3 ? "#d97706" : "var(--text-muted)";
                  const volPct = maxVol > 0 ? Math.min(100, (e.volume_usd / maxVol) * 100) : 0;
                  return (
                    <tr key={e.trader}>
                      <td className="mono" style={{ fontWeight: 700, color: rankColor }}>
                        #{rank}
                      </td>
                      <td>
                        {onInspectWallet ? (
                          <button
                            type="button"
                            className="btn-ghost mono"
                            style={{ border: "none", padding: 0, marginRight: 8, color: "var(--brand-tint)" }}
                            title={ml.inspectWallet}
                            onClick={() => onInspectWallet(e.trader)}
                          >
                            {e.trader}
                          </button>
                        ) : (
                          <span className="mono" style={{ marginRight: 8 }}>
                            {e.trader}
                          </span>
                        )}
                        <button
                          className="btn-ghost"
                          style={{ height: 22, padding: "0 6px" }}
                          onClick={async () => {
                            const ok = await copyToClipboard(e.trader);
                            if (!ok) return;
                            setCopiedAddr(e.trader);
                            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                            copyTimerRef.current = setTimeout(() => setCopiedAddr(""), 1600);
                          }}
                          title="Copy address"
                        >
                          {copiedAddr === e.trader ? <Check size={10} /> : <Copy size={10} />}
                        </button>
                      </td>
                      <td className="mono">{e.trades}</td>
                      <td className="mono">{formatUsd8(e.volume_usd)}</td>
                      <td style={{ minWidth: 110 }}>
                        <div className="gauge-track" style={{ height: 5 }}>
                          <div className="gauge-fill" style={{ width: `${volPct}%` }} />
                        </div>
                      </td>
                      <td className={`mono ${e.realized_pnl >= 0 ? "pos-long" : "pos-short"}`} style={{ textAlign: "right" }}>
                        {e.realized_pnl >= 0 ? "+" : ""}
                        {formatUsd8(e.realized_pnl)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
