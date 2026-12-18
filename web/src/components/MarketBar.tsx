import { ChevronDown, Info, Search, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import type { Market24hStats } from "../lib/marketStats";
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
import { AssetBadge } from "./AssetBadge";

interface MarketBarProps {
  markets: MarketInfo[];
  selectedMarketId: string;
  onSelectMarket: (id: string) => void;
  ticksByFeed: Record<string, BoltTickFrame>;
  priceDirByFeed: Record<string, { dir: PriceDirection; nonce: number }>;
  tickHistoryByFeed: Record<string, TickPoint[]>;
  stats24h?: Record<string, Market24hStats>;
  favorites?: string[];
  onToggleFavorite?: (marketId: string) => void;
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
  stats24h = {},
  favorites = [],
  onToggleFavorite,
}: MarketBarProps) {
  const { m } = useI18n();
  const mt = m.dapp.trade;
  const [open, setOpen] = useState(false);
  const [specsOpen, setSpecsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "usd" | "ratio">("all");
  const popRef = useRef<HTMLDivElement | null>(null);
  const specsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open && !specsOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (open && popRef.current && !popRef.current.contains(target)) {
        setOpen(false);
      }
      if (specsOpen && specsRef.current && !specsRef.current.contains(target)) {
        setSpecsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setSpecsOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, specsOpen]);

  const active = markets.find((mkt) => mkt.market_id === selectedMarketId) ?? markets[0];
  const ratio = isRatioMarket(active);
  const quoteSym = marketQuoteSymbol(active);
  const tick = deriveMarketTick(active, ticksByFeed);
  const dirState = active ? priceDirByFeed[active.feed_id] : undefined;
  const history = active ? filterContinuousTicks(deriveMarketTickHistory(active, tickHistoryByFeed)) : [];
  const active24h = active ? stats24h[active.market_id] : undefined;

  const sessionDeltaPct = (() => {
    if (!tick || history.length < 2) return null;
    const first = history[0]?.price;
    const cur = tick.mark_price / 1e8;
    if (!first || !cur) return null;
    return ((cur - first) / first) * 100;
  })();

  const displayChangePct = active24h ? active24h.change24hPct : sessionDeltaPct;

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

  const usdCount = markets.filter((mkt) => !isRatioMarket(mkt)).length;
  const ratioCount = markets.length - usdCount;
  const hasRatioMarkets = ratioCount > 0;
  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const filteredMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return markets
      .filter((mkt) => {
        const matchesQ = mkt.market_id.toLowerCase().includes(q);
        if (!matchesQ) return false;
        if (kindFilter === "usd") return !isRatioMarket(mkt);
        if (kindFilter === "ratio") return isRatioMarket(mkt);
        return true;
      })
      .sort((a, b) => {
        const aFav = favSet.has(a.market_id) ? 1 : 0;
        const bFav = favSet.has(b.market_id) ? 1 : 0;
        return bFav - aFav;
      });
  }, [markets, query, kindFilter, favSet]);

  const flashClass =
    dirState?.dir === "up"
      ? "pos-long flash-long"
      : dirState?.dir === "down"
        ? "pos-short flash-short"
        : "";
  const heroNum = tick ? tick.mark_price / 1e8 : 0;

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
                <span>{mt.change24h}</span>
                <span>Open Interest</span>
                <span>Max Lev</span>
              </div>
              {filteredMarkets.map((mkt) => {
                const tk = deriveMarketTick(mkt, ticksByFeed);
                const mStat = stats24h[mkt.market_id];
                const hist = filterContinuousTicks(deriveMarketTickHistory(mkt, tickHistoryByFeed));
                const dPct = mStat
                  ? mStat.change24hPct
                  : tk && hist.length >= 2 && hist[0].price > 0
                    ? (((tk.mark_price / 1e8) - hist[0].price) / hist[0].price) * 100
                    : null;
                const mRatio = isRatioMarket(mkt);
                const hasCow = (mkt.cow_fee_discount_bps ?? 0) > 0;
                const isFav = favSet.has(mkt.market_id);
                return (
                  <div
                    key={mkt.market_id}
                    className={`market-popover-row is-item ${mkt.market_id === selectedMarketId ? "is-selected" : ""}`}
                    role="option"
                    aria-selected={mkt.market_id === selectedMarketId}
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      onSelectMarket(mkt.market_id);
                      setOpen(false);
                      setQuery("");
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 6, textAlign: "left", minWidth: 0 }}>
                      {onToggleFavorite && (
                        <button
                          type="button"
                          className={`fav-star-btn ${isFav ? "is-fav" : ""}`}
                          title={isFav ? "Remove favorite" : "Favorite market"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(mkt.market_id);
                          }}
                        >
                          <Star size={12} fill={isFav ? "currentColor" : "none"} />
                        </button>
                      )}
                      <AssetBadge symbol={mkt.market_id} size={18} />
                      <strong>{mkt.market_id}</strong>
                      {mRatio && <span className="v2-pill ratio">RATIO</span>}
                      {hasCow && <span className="v2-pill cow">CoW</span>}
                    </span>
                    <span className="mono">{tk ? formatMarketPrice(tk.mark_price, mkt, mRatio) : "—"}</span>
                    <span
                      className={`mono ${
                        dPct === null ? "text-muted" : dPct >= 0 ? "pos-long" : "pos-short"
                      }`}
                    >
                      {dPct === null ? "—" : `${dPct >= 0 ? "+" : ""}${dPct.toFixed(2)}%`}
                    </span>
                    <span className="mono text-secondary">
                      {formatCompactUsd8(mkt.long_size_usd + mkt.short_size_usd)}
                    </span>
                    <span className="mono">{(mkt.max_leverage_bps / 10000).toFixed(0)}x</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className={`market-hero-price ${flashClass}`}>
        {tick ? (
          <span style={{ display: "inline-flex", alignItems: "baseline", gap: 5 }}>
            <span>{formatMarketPriceNum(heroNum, active)}</span>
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
          <span className="stat-label">{active24h ? mt.change24h : "Session Δ"}</span>
          <span
            className={`stat-value ${
              displayChangePct === null
                ? "text-muted"
                : displayChangePct >= 0
                  ? "pos-long"
                  : "pos-short"
            }`}
          >
            {displayChangePct === null
              ? history.length > 0
                ? "0.00%"
                : "—"
              : `${displayChangePct >= 0 ? "+" : ""}${displayChangePct.toFixed(2)}%`}
          </span>
        </div>

        <div className="ticker-stat">
          <span className="stat-label">{mt.highLow24h}</span>
          <span className="stat-value">
            {active24h ? (
              <>
                <span className="pos-long">{formatMarketPriceNum(active24h.high24h, active)}</span>
                <span className="text-muted"> / </span>
                <span className="pos-short">{formatMarketPriceNum(active24h.low24h, active)}</span>
              </>
            ) : (
              "—"
            )}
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
        )}

        <OracleAgeStat tick={tick} />

        {active && (
          <div className="specs-pop-wrap" ref={specsRef}>
            <button
              type="button"
              className={`chart-tool-btn ${specsOpen ? "active" : ""}`}
              onClick={() => setSpecsOpen((v) => !v)}
              aria-expanded={specsOpen}
              title="View contract parameters & risk limits"
            >
              <Info size={12} />
              <span>{mt.specsBtn}</span>
            </button>
            {specsOpen && (
              <div className="specs-popover" role="dialog" aria-label="Contract specifications">
                <div className="specs-pop-row">
                  <span>Max Leverage / Maint Margin</span>
                  <b>{(active.max_leverage_bps / 10000).toFixed(0)}x / {(active.maint_margin_bps / 100).toFixed(2)}%</b>
                </div>
                <div className="specs-pop-row">
                  <span>Skew Scale</span>
                  <b>{formatCompactUsd8(active.skew_scale_usd)}</b>
                </div>
                <div className="specs-pop-row">
                  <span>Max OI (Long / Short)</span>
                  <b>{formatCompactUsd8(active.max_long_oi_usd)} / {formatCompactUsd8(active.max_short_oi_usd)}</b>
                </div>
                {cowDiscountBps > 0 && (
                  <div className="specs-pop-row">
                    <span>CoW Batch Discount</span>
                    <b style={{ color: "var(--cobalt-soft)" }}>-{(cowDiscountBps / 100).toFixed(0)}% fee</b>
                  </div>
                )}
                {softMMR > active.maint_margin_bps && (
                  <div className="specs-pop-row">
                    <span>Soft Partial Liq</span>
                    <b style={{ color: "var(--warn)" }}>
                      {((active.soft_liq_factor_bps ?? 0) / 10_000).toFixed(2)}x · {((active.soft_liq_close_bps ?? 0) / 100).toFixed(0)}% trim
                    </b>
                  </div>
                )}
                {active.long_size_usd !== active.short_size_usd && (
                  <div className="specs-pop-row">
                    <span>Counter-Skew Edge</span>
                    <b>
                      {active.long_size_usd > active.short_size_usd ? "SHORT" : "LONG"}{" "}
                      {counterDiscountBps > 0 ? `-${(counterDiscountBps / 100).toFixed(0)}%` : ""}
                      {makerRebateBps > 0 ? ` +${makerRebateBps}bp` : ""}
                      {lossRebateBps > 0 ? ` · ${(lossRebateBps / 100).toFixed(0)}% rebate` : ""}
                    </b>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
