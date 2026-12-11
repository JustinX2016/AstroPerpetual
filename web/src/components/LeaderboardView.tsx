import { Activity, ArrowRight, Check, Copy, Search, Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { formatCompactUsd8, formatToken6, formatUsd8 } from "../lib/perpMath";
import type { LeaderboardEntry, VaultState } from "../types/perp";
import { SpotlightCard } from "./animate-ui";

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  indexerUrl: string;
  indexerConnected?: boolean;
  vaultState?: VaultState;
  onLaunchTrade?: () => void;
}

export function LeaderboardView({ entries, indexerConnected, vaultState, onLaunchTrade }: LeaderboardViewProps) {
  const [copiedAddr, setCopiedAddr] = useState("");
  const [query, setQuery] = useState("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const maxVol = entries.reduce((m, e) => Math.max(m, e.volume_usd), 0);
  const totalVol = entries.reduce((s, e) => s + e.volume_usd, 0);
  const totalTrades = entries.reduce((s, e) => s + e.trades, 0);

  const rankedEntries = entries.map((e, idx) => ({ ...e, rank: idx + 1 }));
  const visibleEntries = rankedEntries.filter((e) =>
    query.trim() ? e.trader.toLowerCase().includes(query.trim().toLowerCase()) : true
  );

  const podiumSlots = [0, 1, 2] as const;
  const podiumMeta = [
    { rank: "#1", title: "1st Place", cls: "is-gold" },
    { rank: "#2", title: "2nd Place", cls: "is-silver" },
    { rank: "#3", title: "3rd Place", cls: "is-bronze" },
  ] as const;

  return (
    <div className="page-container">
      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">Indexed Traders</span>
          <span className="kpi-val">{entries.length}</span>
          <span className="kpi-sub">Active wallet addresses settled</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Cumulative Volume</span>
          <span className="kpi-val">{totalVol > 0 ? formatCompactUsd8(totalVol) : "$0"}</span>
          <span className="kpi-sub">Settled notional across all markets</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Settled Executions</span>
          <span className="kpi-val">{totalTrades}</span>
          <span className="kpi-sub">CoW, Market, Conditional &amp; Soft Liq fills</span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Live Skew Rebate Pool</span>
          <span className="kpi-val pos-long">
            {vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0, 0)} aUSDC` : "—"}
          </span>
          <span className="kpi-sub">0% counter-skew taker fee +2 bps maker</span>
        </div>
      </div>

      <div className="lb-podium">
        {podiumSlots.map((idx) => {
          const e = entries[idx];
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
                    Unclaimed Leaderboard Seat
                  </div>
                  <div className="text-muted" style={{ fontSize: 11 }}>
                    Commit a trade on Onyx v2 via Adena to claim rank {meta.rank}.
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
            <strong style={{ fontSize: 13 }}>Trader Leaderboard</strong>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              ({indexerConnected === true ? "Indexer Connected" : "Offline"})
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="lb-search">
              <Search size={12} color="var(--text-muted)" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter trader g1..."
                aria-label="Filter trader address"
              />
            </div>
            {onLaunchTrade && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onLaunchTrade}>
                <span>Trade Now</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Trader</th>
                <th>Trades</th>
                <th>Volume (USD)</th>
                <th>Share</th>
                <th style={{ textAlign: "right" }}>Realized PnL</th>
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
                      <strong>
                        {entries.length === 0
                          ? "No settled Engine v2 trades indexed yet"
                          : "No trader addresses match your filter"}
                      </strong>
                      <span className="text-muted">
                        {entries.length === 0
                          ? "Open a Flat or $0-upfront PnL-Share position on Onyx to populate the live leaderboard."
                          : "Try clearing the search query."}
                      </span>
                      {entries.length === 0 && onLaunchTrade && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={onLaunchTrade}>
                          Launch Terminal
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
                        <span className="mono" style={{ marginRight: 8 }}>
                          {e.trader}
                        </span>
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
