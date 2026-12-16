import { ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  deriveMarketTick,
  deriveMarketTickHistory,
  filterContinuousTicks,
  formatCompactUsd8,
  formatMarketPrice,
  formatMarketPriceNum,
  isRatioMarket,
  marketQuoteSymbol,
  softMaintMarginBps,
} from "../lib/perpMath";
import type { BoltTickFrame, MarketInfo, PriceDirection, TickPoint } from "../types/perp";
import { SlidingNumber } from "./animate-ui";
import { AssetBadge } from "./AssetBadge";

interface MarketBarProps {
  markets: MarketInfo[];
  selectedMarketId: string;
  onSelectMarket: (id: string) => void;
  ticksByFeed: Record<string, BoltTickFrame>;
  priceDirByFeed: Record<string, { dir: PriceDirection; nonce: number }>;
  tickHistoryByFeed: Record<string, TickPoint[]>;
}

function OracleAgeStat({ tick }: { tick?: BoltTickFrame }) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const ageSec = tick ? Math.max(0, nowSec - tick.timestamp) : null;
  return (
    <div className="ticker-stat">
      <span className="stat-label">Oracle Quorum</span>
      <span
        className="stat-value"
        style={{ color: tick?.quorum_met ? "var(--long)" : "var(--warn)" }}
      >
        {tick ? `${tick.signer_count}/${tick.threshold} · ${ageSec}s ago` : "Connecting..."}
      </span>
    </div>
  );
}

export function MarketBar({
  markets,
  selectedMarketId,
  onSelectMarket,
  ticksByFeed,
  priceDirByFeed,
  tickHistoryByFeed,
}: MarketBarProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "usd" | "ratio">("all");
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const active = markets.find((m) => m.market_id === selectedMarketId) ?? markets[0];
  const ratio = isRatioMarket(active);
  const quoteSym = marketQuoteSymbol(active);
  const tick = deriveMarketTick(active, ticksByFeed);
  const dirState = active ? priceDirByFeed[active.feed_id] : undefined;
  const history = active ? filterContinuousTicks(deriveMarketTickHistory(active, tickHistoryByFeed)) : [];

  const sessionDeltaPct = (() => {
    if (!tick || history.length < 2) return null;
    const first = history[0]?.price;
    const cur = tick.mark_price / 1e8;
    if (!first || !cur) return null;
    return ((cur - first) / first) * 100;
  })();

  const spreadBps =
    tick && tick.mark_price > 0 && tick.ask_price >= tick.bid_price
      ? (((tick.ask_price - tick.bid_price) / tick.mark_price) * 10_000).toFixed(2)
      : "0.00";

  const skewPct =
    active && active.skew_scale_usd > 0
      ? ((active.long_size_usd - active.short_size_usd) / active.skew_scale_usd) *
        (active.max_funding_rate_per_year_bps / 100)
      : 0;
  const clampedFundYr = active
    ? Math.max(
        -(active.max_funding_rate_per_year_bps / 100),
        Math.min(active.max_funding_rate_per_year_bps / 100, skewPct)
      )
    : 0;
  const hourlyFund = clampedFundYr / (365 * 24);

  const totalOI = active ? active.long_size_usd + active.short_size_usd : 0;
  const longPct = totalOI > 0 && active ? (active.long_size_usd / totalOI) * 100 : 50;

  const usdCount = markets.filter((m) => !isRatioMarket(m)).length;
  const ratioCount = markets.length - usdCount;
  const hasRatioMarkets = ratioCount > 0;
  const filteredMarkets = markets.filter((m) => {
    const matchesQ = m.market_id.toLowerCase().includes(query.trim().toLowerCase());
    if (!matchesQ) return false;
    if (kindFilter === "usd") return !isRatioMarket(m);
    if (kindFilter === "ratio") return isRatioMarket(m);
    return true;
  });

  const flashClass =
    dirState?.dir === "up"
      ? "pos-long flash-long"
      : dirState?.dir === "down"
        ? "pos-short flash-short"
        : "";
  const heroNum = tick ? tick.mark_price / 1e8 : 0;
  const heroDigits =
    ratio && heroNum > 0 && heroNum < 0.01
      ? 6
      : heroNum > 0 && heroNum < 1
        ? 5
        : heroNum > 0 && heroNum < 20
          ? 4
          : 2;

  const softMMR = softMaintMarginBps(active);
  const cowDiscountBps = active?.cow_fee_discount_bps ?? 0;
  const counterDiscountBps = active?.counter_skew_fee_discount_bps ?? 0;
  const makerRebateBps = active?.counter_skew_maker_rebate_bps ?? 0;
  const lossRebateBps = active?.loss_rebate_bps ?? 0;

  return (
    <div className="market-bar">
      <div className="market-selector-wrap" ref={popRef}>
        <button
          className="market-trigger"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Switch perpetual market"
        >
          <AssetBadge symbol={active?.market_id ?? selectedMarketId} size={22} />
          <span className="market-pair">{active?.market_id ?? selectedMarketId}</span>
          {ratio && <span className="v2-pill ratio">RATIO</span>}
          {active && (
            <span className="lev-tag">{(active.max_leverage_bps / 10000).toFixed(0)}x</span>
          )}
          <ChevronDown size={14} color="#8c97ab" />
        </button>

        {open && (
          <div className="market-popover" role="listbox">
            <div className="market-popover-search">
              <Search size={13} color="#586377" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search market (BTC, ETH, ATOM, GNOT)..."
              />
              {hasRatioMarkets && (
                <div className="chip-group" style={{ marginLeft: 6 }}>
                  {(
                    [
                      ["all", `All (${markets.length})`],
                      ["usd", `USD (${usdCount})`],
                      ["ratio", `Ratio (${ratioCount})`],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip-btn ${kindFilter === k ? "active" : ""}`}
                      style={{ padding: "2px 7px" }}
                      onClick={() => setKindFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="market-popover-list">
              <div className="market-popover-row is-head">
                <span style={{ textAlign: "left" }}>Market</span>
                <span>Oracle Mark</span>
                <span>Session Δ</span>
                <span>Open Interest</span>
                <span>Max Lev</span>
              </div>
              {filteredMarkets.map((m) => {
                const tk = deriveMarketTick(m, ticksByFeed);
                const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
                const dPct =
                  tk && hist.length >= 2 && hist[0].price > 0
                    ? (((tk.mark_price / 1e8) - hist[0].price) / hist[0].price) * 100
                    : null;
                const mRatio = isRatioMarket(m);
                const hasCow = (m.cow_fee_discount_bps ?? 0) > 0;
                return (
                  <button
                    key={m.market_id}
                    className={`market-popover-row is-item ${m.market_id === selectedMarketId ? "is-selected" : ""}`}
                    onClick={() => {
                      onSelectMarket(m.market_id);
                      setOpen(false);
                      setQuery("");
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6, textAlign: "left", minWidth: 0 }}>
                      <AssetBadge symbol={m.market_id} size={18} />
                      <strong>{m.market_id}</strong>
                      {mRatio && <span className="v2-pill ratio">RATIO</span>}
                      {hasCow && <span className="v2-pill cow">CoW</span>}
                    </span>
                    <span className="mono">{tk ? formatMarketPrice(tk.mark_price, m, mRatio) : "—"}</span>
                    <span
                      className={`mono ${
                        dPct === null ? "text-muted" : dPct >= 0 ? "pos-long" : "pos-short"
                      }`}
                    >
                      {dPct === null ? "—" : `${dPct >= 0 ? "+" : ""}${dPct.toFixed(2)}%`}
                    </span>
                    <span className="mono text-secondary">
                      {formatCompactUsd8(m.long_size_usd + m.short_size_usd)}
                    </span>
                    <span className="mono">{(m.max_leverage_bps / 10000).toFixed(0)}x</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className={`market-hero-price ${flashClass}`}>
        {tick ? (
          <span style={{ display: "inline-flex", alignItems: "baseline", gap: 5 }}>
            <SlidingNumber
              key={active?.market_id ?? selectedMarketId}
              number={heroNum}
              decimalPlaces={heroDigits}
              prefix={ratio ? "" : "$"}
            />
            {ratio && (
              <span className="mono text-muted" style={{ fontSize: 11, fontWeight: 500 }}>
                {quoteSym}
              </span>
            )}
          </span>
        ) : (
          "—"
        )}
      </div>

      <div className="v-divider" />

      <div className="ticker-metrics">
        <div className="ticker-stat">
          <span className="stat-label">Session Δ</span>
          <span
            className={`stat-value ${
              sessionDeltaPct === null
                ? "text-muted"
                : sessionDeltaPct >= 0
                  ? "pos-long"
                  : "pos-short"
            }`}
          >
            {sessionDeltaPct === null
              ? history.length > 0
                ? "0.00%"
                : "—"
              : `${sessionDeltaPct >= 0 ? "+" : ""}${sessionDeltaPct.toFixed(2)}%`}
          </span>
        </div>

        <div className="ticker-stat">
          <span className="stat-label">Bid / Ask ({spreadBps} bps)</span>
          <span className="stat-value">
            {tick ? (
              <>
                <span className="pos-long">{formatMarketPriceNum(tick.bid_price / 1e8, active)}</span>
                <span className="text-muted"> / </span>
                <span className="pos-short">{formatMarketPriceNum(tick.ask_price / 1e8, active)}</span>
              </>
            ) : (
              "—"
            )}
          </span>
        </div>

        <div className="ticker-stat">
          <span className="stat-label">Funding / 1h</span>
          <span className={`stat-value ${hourlyFund >= 0 ? "pos-long" : "pos-short"}`}>
            {hourlyFund >= 0 ? "+" : ""}
            {hourlyFund.toFixed(4)}%
          </span>
        </div>

        {active && (
          <>
            <div className="ticker-stat">
              <span className="stat-label">Open Interest (L / S)</span>
              <span className="stat-value">
                <span className="pos-long">{formatCompactUsd8(active.long_size_usd)}</span>
                <span className="text-muted"> / </span>
                <span className="pos-short">{formatCompactUsd8(active.short_size_usd)}</span>
              </span>
              <div className="oi-mini-bar" title={`Long ${longPct.toFixed(0)}% / Short ${(100 - longPct).toFixed(0)}%`}>
                <div style={{ width: `${longPct}%`, background: "var(--long)" }} />
                <div style={{ width: `${100 - longPct}%`, background: "var(--short)" }} />
              </div>
            </div>

            <div className="ticker-stat">
              <span className="stat-label">Skew Scale</span>
              <span className="stat-value">{formatCompactUsd8(active.skew_scale_usd)}</span>
            </div>

            {active.long_size_usd !== active.short_size_usd && (() => {
              const favoredSide = active.long_size_usd > active.short_size_usd ? "SHORT" : "LONG";
              const edgeHint =
                counterDiscountBps === 10_000 && makerRebateBps > 0
                  ? `${favoredSide} 0% fee +${makerRebateBps}bp`
                  : counterDiscountBps > 0
                    ? `${favoredSide} -${(counterDiscountBps / 100).toFixed(0)}% fee`
                    : `${favoredSide} bonus`;
              const lossNote = lossRebateBps > 0 ? ` · ${(lossRebateBps / 100).toFixed(0)}% loss rebate` : "";
              return (
                <div
                  className="ticker-stat"
                  title={`Counter-skew ${favoredSide} improves fill price${lossRebateBps > 0 ? ` and qualifies for ${(lossRebateBps / 100).toFixed(0)}% Skew Loss Rebate` : ""}`}
                >
                  <span className="stat-label">Skew Edge</span>
                  <span className={`stat-value ${favoredSide === "LONG" ? "pos-long" : "pos-short"}`}>
                    {edgeHint}
                    {lossNote && <span className="text-muted" style={{ fontSize: 10 }}>{lossNote}</span>}
                  </span>
                </div>
              );
            })()}

            {cowDiscountBps > 0 && (
              <div
                className="ticker-stat"
                title={`Frequent Batch Auction CoW netting discount · Matched ${formatCompactUsd8(active.total_cow_matched_usd ?? 0)}`}
              >
                <span className="stat-label">CoW Batch</span>
                <span className="stat-value" style={{ color: "var(--cobalt-soft)" }}>
                  -{(cowDiscountBps / 100).toFixed(0)}% fee
                  {(active.total_cow_matched_usd ?? 0) > 0 && (
                    <span className="text-muted" style={{ fontSize: 10 }}>
                      {" "}· {formatCompactUsd8(active.total_cow_matched_usd ?? 0)}
                    </span>
                  )}
                </span>
              </div>
            )}

            {softMMR > active.maint_margin_bps && (
              <div
                className="ticker-stat"
                title={`Soft partial liquidation trims ${((active.soft_liq_close_bps ?? 0) / 100).toFixed(0)}% before hard liq`}
              >
                <span className="stat-label">Soft Liq</span>
                <span className="stat-value" style={{ color: "var(--warn)" }}>
                  {((active.soft_liq_factor_bps ?? 0) / 10_000).toFixed(2)}x · {((active.soft_liq_close_bps ?? 0) / 100).toFixed(0)}%
                </span>
              </div>
            )}
          </>
        )}

        <OracleAgeStat tick={tick} />
      </div>
    </div>
  );
}
