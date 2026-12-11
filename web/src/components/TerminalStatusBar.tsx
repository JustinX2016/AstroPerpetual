import { deriveMarketTick, formatMarketPrice, isRatioMarket } from "../lib/perpMath";
import type { BoltTickFrame, EngineState, MarketInfo, NetworkConfig, OracleTelemetry } from "../types/perp";

interface TerminalStatusBarProps {
  network: NetworkConfig;
  engineState?: EngineState;
  oracleTelemetry: OracleTelemetry;
  markets: MarketInfo[];
  selectedMarketId: string;
  ticksByFeed: Record<string, BoltTickFrame>;
  onSelectMarket: (marketID: string) => void;
  onOpenStatus: () => void;
}

export function TerminalStatusBar({
  network,
  engineState,
  oracleTelemetry,
  markets,
  selectedMarketId,
  ticksByFeed,
  onSelectMarket,
  onOpenStatus,
}: TerminalStatusBarProps) {
  const isV2 = engineState?.total_cow_matched_usd !== undefined;
  const statusText = engineState?.paused ? "Paused" : engineState?.close_only ? "Close-Only" : "Operational";
  const dotClass = engineState?.paused
    ? "is-off"
    : oracleTelemetry.transport === "sse"
      ? "is-live"
      : "is-poll";
  const transportLabel =
    oracleTelemetry.transport === "sse"
      ? "SSE"
      : oracleTelemetry.transport === "poll-bolt"
        ? "BOLT"
        : oracleTelemetry.transport === "poll-pull"
          ? "PULL"
          : "SYNC";

  return (
    <footer className="tstatus-bar" aria-label="Live Terminal Status & Quick Market Bar">
      <button
        type="button"
        className="tstatus-left"
        onClick={onOpenStatus}
        title="Inspect RPC, Engine v2 Telemetry & Oracle feeds"
      >
        <span className={`live-dot ${dotClass}`} />
        <span style={{ fontWeight: 600, color: engineState?.paused ? "var(--short)" : "var(--long)" }}>
          {statusText}
        </span>
        <span className="text-muted">·</span>
        <span className="mono text-secondary">{network.chainId}</span>
        {engineState?.block_height ? (
          <span className="mono text-muted">#{engineState.block_height.toLocaleString("en-US")}</span>
        ) : null}
        <span className="text-muted">·</span>
        <span className="mono">
          {transportLabel}
          {oracleTelemetry.lastRttMs !== null ? ` · ${oracleTelemetry.lastRttMs}ms` : ""}
        </span>
        {isV2 && <span className="v2-pill v2">Engine v2 · CoW</span>}
      </button>

      <div className="tstatus-tickers" role="navigation" aria-label="Quick market switch">
        {markets.map((m) => {
          const tk = deriveMarketTick(m, ticksByFeed);
          const ratio = isRatioMarket(m);
          const active = m.market_id === selectedMarketId;
          return (
            <button
              key={m.market_id}
              type="button"
              className={`tstatus-chip ${active ? "active" : ""}`}
              onClick={() => onSelectMarket(m.market_id)}
              title={`Switch to ${m.market_id}`}
            >
              <span style={{ fontWeight: 600 }}>{m.market_id}</span>
              <span className="mono text-secondary">
                {tk ? formatMarketPrice(tk.mark_price, m, ratio) : "—"}
              </span>
            </button>
          );
        })}
      </div>
    </footer>
  );
}
