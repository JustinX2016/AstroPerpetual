import { PanelRightClose } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useI18n } from "../lib/i18n";
import {
  formatCompactUsd8,
  formatMarketPrice,
  formatMarketPriceNum,
  formatUsd8,
  previewExecution,
} from "../lib/perpMath";
import type { BoltTickFrame, MarketInfo, TickPoint, TradeRecordInfo } from "../types/perp";

interface MarketDepthPanelProps {
  market?: MarketInfo;
  tick?: BoltTickFrame;
  tickHistory: TickPoint[];
  recentTrades: TradeRecordInfo[];
  onPickNotional?: (notionalUsd: number) => void;
  onCollapse?: () => void;
}

const LADDER_TIERS_USD = [500, 2_500, 10_000, 25_000, 50_000, 100_000];

export function MarketDepthPanel({
  market,
  tick,
  tickHistory,
  recentTrades,
  onPickNotional,
  onCollapse,
}: MarketDepthPanelProps) {
  const { m } = useI18n();
  const mt = m.dapp.trade;
  const [paneTab, setPaneTab] = useState<"depth" | "tape">("depth");
  const [tapeMode, setTapeMode] = useState<"ticks" | "trades">("ticks");
  const reduced = useReducedMotion();

  const mark8 = tick?.mark_price ?? 0;
  const maxTier = LADDER_TIERS_USD[LADDER_TIERS_USD.length - 1];

  const askRows = [...LADDER_TIERS_USD]
    .reverse()
    .map((usd) => {
      if (!market || mark8 <= 0) {
        return { usd, price: 0, impactBps: 0 };
      }
      const { execPrice, impactBps } = previewExecution({
        oraclePrice: mark8,
        market,
        isLong: true,
        isIncrease: true,
        sizeDeltaUSD8: BigInt(usd) * 100_000_000n,
      });
      return { usd, price: Number(execPrice), impactBps };
    });

  const bidRows = LADDER_TIERS_USD.map((usd) => {
    if (!market || mark8 <= 0) {
      return { usd, price: 0, impactBps: 0 };
    }
    const { execPrice, impactBps } = previewExecution({
      oraclePrice: mark8,
      market,
      isLong: false,
      isIncrease: true,
      sizeDeltaUSD8: BigInt(usd) * 100_000_000n,
    });
    return { usd, price: Number(execPrice), impactBps };
  });

  const longOI = market?.long_size_usd ?? 0;
  const shortOI = market?.short_size_usd ?? 0;
  const totalOI = longOI + shortOI;
  const longPct = totalOI > 0 ? Math.round((longOI / totalOI) * 100) : 50;
  const shortPct = 100 - longPct;

  const spreadBps =
    tick && tick.mark_price > 0 && tick.ask_price >= tick.bid_price
      ? (((tick.ask_price - tick.bid_price) / tick.mark_price) * 10_000).toFixed(2)
      : "0.00";

  const recentTicks = [...tickHistory].slice(-32).reverse();
  const marketTrades = market ? recentTrades.filter((tr) => tr.market_id === market.market_id) : recentTrades;

  return (
    <aside className="pane depth-pane" aria-label="Execution Depth and Live Tape">
      <div className="pane-bar" style={{ padding: "0 10px", gap: 6 }}>
        <div className="u-tabs" style={{ gap: 12 }}>
          <button
            className={`u-tab has-glider ${paneTab === "depth" ? "active" : ""}`}
            onClick={() => setPaneTab("depth")}
          >
            {paneTab === "depth" && (
              <motion.span
                layoutId="depth-tab-line"
                className="u-tab-glider"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">{mt.depthTab}</span>
          </button>
          <button
            className={`u-tab has-glider ${paneTab === "tape" ? "active" : ""}`}
            onClick={() => setPaneTab("tape")}
          >
            {paneTab === "tape" && (
              <motion.span
                layoutId="depth-tab-line"
                className="u-tab-glider"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">{mt.tapeTab}</span>
          </button>
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {paneTab === "tape" && (
            <div className="chip-group">
              <button
                className={`chip-btn ${tapeMode === "ticks" ? "active" : ""}`}
                style={{ padding: "2px 6px" }}
                onClick={() => setTapeMode("ticks")}
              >
                Ticks
              </button>
              <button
                className={`chip-btn ${tapeMode === "trades" ? "active" : ""}`}
                style={{ padding: "2px 6px" }}
                onClick={() => setTapeMode("trades")}
              >
                Trades
              </button>
            </div>
          )}
          {onCollapse && (
            <button
              type="button"
              className="chart-icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={onCollapse}
              title={mt.hideDepth}
              aria-label={mt.hideDepth}
            >
              <PanelRightClose size={12} />
            </button>
          )}
        </div>
      </div>

      {paneTab === "depth" && (
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div className="depth-col-head">
            <span>{mt.depthExecPrice}</span>
            <span>{mt.depthNotional}</span>
            <span>{mt.depthSkew}</span>
          </div>

          <div className="depth-list">
            {askRows.map((row) => (
              <button
                key={`ask-${row.usd}`}
                className="depth-row"
                onClick={() => onPickNotional?.(row.usd)}
                title={`Long ${formatCompactUsd8(row.usd * 1e8)} est. execution`}
              >
                <span className="depth-bar depth-bar-ask" style={{ width: `${(row.usd / maxTier) * 86}%` }} />
                <span className="pos-short">{row.price > 0 ? formatMarketPrice(row.price, market) : "—"}</span>
                <span>{formatCompactUsd8(row.usd * 1e8)}</span>
                <span className="text-secondary">
                  {row.impactBps >= 0 ? "+" : ""}
                  {row.impactBps} bp
                </span>
              </button>
            ))}
          </div>

          <div className="depth-mid-strip">
            <div>
              <div className="stat-label">Oracle Mid</div>
              <div className="mono" style={{ fontSize: 14, fontWeight: 600 }}>
                {tick ? formatMarketPrice(tick.mark_price, market, true) : "—"}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span>Quorum Spread</span>
                {tick && (
                  <span className="mono" style={{ color: tick.quorum_met ? "var(--long)" : "var(--warn)" }}>
                    {tick.signer_count}/{tick.threshold}
                  </span>
                )}
              </div>
              <div className="mono text-secondary" style={{ fontSize: 11 }}>
                {spreadBps} bps
              </div>
            </div>
          </div>

          <div className="depth-list">
            {bidRows.map((row) => (
              <button
                key={`bid-${row.usd}`}
                className="depth-row"
                onClick={() => onPickNotional?.(row.usd)}
                title={`Short ${formatCompactUsd8(row.usd * 1e8)} est. execution`}
              >
                <span className="depth-bar depth-bar-bid" style={{ width: `${(row.usd / maxTier) * 86}%` }} />
                <span className="pos-long">{row.price > 0 ? formatMarketPrice(row.price, market) : "—"}</span>
                <span>{formatCompactUsd8(row.usd * 1e8)}</span>
                <span className="text-secondary">
                  {row.impactBps >= 0 ? "+" : ""}
                  {row.impactBps} bp
                </span>
              </button>
            ))}
          </div>

          <div className="depth-oi-footer">
            <div className="field-label" style={{ fontSize: 10 }}>
              <span className="pos-long">L {longPct}%</span>
              <span className="text-muted">{mt.oiPressure}</span>
              <span className="pos-short">S {shortPct}%</span>
            </div>
            <div className="oi-mini-bar" style={{ width: "100%", height: 4 }}>
              <div style={{ width: `${longPct}%`, background: "var(--long)" }} />
              <div style={{ width: `${shortPct}%`, background: "var(--short)" }} />
            </div>
            <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{mt.depthClickHint}</div>
          </div>
        </div>
      )}

      {paneTab === "tape" && tapeMode === "ticks" && (
        <>
          <div className="depth-col-head">
            <span>Mark Price</span>
            <span>Quorum</span>
            <span>Time</span>
          </div>
          <div className="tape-scroll">
            {recentTicks.length === 0 ? (
              <div className="empty-cell">Waiting for Astro Bolt SSE ticks...</div>
            ) : (
              recentTicks.map((pt, i) => {
                const prev = recentTicks[i + 1];
                const dirCls = !prev ? "" : pt.price > prev.price ? "pos-long" : pt.price < prev.price ? "pos-short" : "";
                const timeStr = new Date(pt.time * 1000).toLocaleTimeString([], {
                  hour12: false,
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                });
                return (
                  <div key={`${pt.time}-${pt.seq}-${i}`} className="tape-row">
                    <span className={dirCls}>{formatMarketPriceNum(pt.price, market)}</span>
                    <span className="text-secondary">
                      {pt.signers}/{pt.threshold}
                    </span>
                    <span className="text-muted">{timeStr}</span>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {paneTab === "tape" && tapeMode === "trades" && (
        <>
          <div className="depth-col-head">
            <span>Price</span>
            <span>Size</span>
            <span>Side</span>
          </div>
          <div className="tape-scroll">
            {marketTrades.length === 0 ? (
              <div className="empty-cell">No settled trades recorded on-chain yet.</div>
            ) : (
              marketTrades.slice(0, 32).map((tr, i) => (
                <div key={`${tr.order_id}-${tr.order_type || "T"}-${i}`} className="tape-row">
                  <span className={tr.side === "LONG" ? "pos-long" : "pos-short"}>
                    {formatMarketPrice(tr.exec_price, market)}
                  </span>
                  <span>{formatUsd8(tr.size_usd, 0)}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: 4 }}>
                    {tr.order_type === "SOFT_LIQ" && <span className="v2-pill soft">SOFT</span>}
                    {(tr.cow_matched_usd ?? 0) > 0 && <span className="v2-pill cow">CoW</span>}
                    {tr.fee_mode === "PNL_SHARE" && <span className="v2-pill pnl">PNL</span>}
                    <span className={tr.side === "LONG" ? "pos-long" : "pos-short"}>{tr.side}</span>
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </aside>
  );
}
