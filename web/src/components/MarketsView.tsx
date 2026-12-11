import { ArrowDownUp, ArrowRight, ChevronDown, Search, Sparkles } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import {
  deriveMarketTick,
  deriveMarketTickHistory,
  filterContinuousTicks,
  formatCompactUsd8,
  formatMarketPrice,
  isRatioMarket,
} from "../lib/perpMath";
import type { BoltTickFrame, EngineState, MarketInfo, TickPoint } from "../types/perp";
import { AnimatedTabs, type AnimatedTabItem } from "./animate-ui";
import { AssetBadge } from "./AssetBadge";
import { MiniSparkline } from "./MiniSparkline";

interface MarketsViewProps {
  markets: MarketInfo[];
  engineState?: EngineState;
  ticksByFeed: Record<string, BoltTickFrame>;
  tickHistoryByFeed: Record<string, TickPoint[]>;
  onLaunchTrade: (marketId: string) => void;
}

type KindFilter = "all" | "usd" | "ratio";
type SortCol = "market" | "price" | "change" | "oi" | "funding" | "lev";

function calcHourlyFundingPct(mkt: MarketInfo): number {
  if (!mkt.skew_scale_usd) return 0;
  const maxPctYr = mkt.max_funding_rate_per_year_bps / 100;
  const rawPctYr = ((mkt.long_size_usd - mkt.short_size_usd) / mkt.skew_scale_usd) * maxPctYr;
  const clamped = Math.max(-maxPctYr, Math.min(maxPctYr, rawPctYr));
  return clamped / (365 * 24);
}

export function MarketsView({
  markets,
  engineState,
  ticksByFeed,
  tickHistoryByFeed,
  onLaunchTrade,
}: MarketsViewProps) {
  const [filter, setFilter] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortCol>("oi");
  const [sortDesc, setSortDesc] = useState(true);
  const [expandedId, setExpandedId] = useState<string>("");

  const stats = useMemo(() => {
    let usdCount = 0;
    let ratioCount = 0;
    let totalLong = 0;
    let totalShort = 0;
    let skewedCount = 0;
    for (const m of markets) {
      if (isRatioMarket(m)) ratioCount += 1;
      else usdCount += 1;
      totalLong += m.long_size_usd;
      totalShort += m.short_size_usd;
      if (m.long_size_usd !== m.short_size_usd) skewedCount += 1;
    }
    return { usdCount, ratioCount, totalLong, totalShort, totalOi: totalLong + totalShort, skewedCount };
  }, [markets]);

  const topSkewed = useMemo(() => {
    return markets
      .filter((m) => m.long_size_usd !== m.short_size_usd)
      .map((m) => {
        const diff = Math.abs(m.long_size_usd - m.short_size_usd);
        const ratio = diff / Math.max(1, m.skew_scale_usd);
        const favSide = m.long_size_usd > m.short_size_usd ? "SHORT" : "LONG";
        return { market: m, ratio, favSide };
      })
      .sort((a, b) => b.ratio - a.ratio)
      .slice(0, 3);
  }, [markets]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets
      .filter((m) => {
        if (filter === "usd" && isRatioMarket(m)) return false;
        if (filter === "ratio" && !isRatioMarket(m)) return false;
        if (q && !`${m.market_id} ${m.feed_id} ${m.quote_feed_id ?? ""}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((m) => {
        const tk = deriveMarketTick(m, ticksByFeed);
        const rawHist = deriveMarketTickHistory(m, tickHistoryByFeed);
        const hist = filterContinuousTicks(rawHist);
        const firstP = hist[0]?.price ?? 0;
        const lastP = hist[hist.length - 1]?.price ?? 0;
        const changePct = firstP > 0 && lastP > 0 ? ((lastP - firstP) / firstP) * 100 : 0;
        const funding1h = calcHourlyFundingPct(m);
        const totalOi = m.long_size_usd + m.short_size_usd;
        const lev = m.max_leverage_bps / 10_000;
        return { m, tk, hist, changePct, funding1h, totalOi, lev };
      });

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case "market":
          cmp = a.m.market_id.localeCompare(b.m.market_id);
          break;
        case "price":
          cmp = (a.tk?.mark_price ?? 0) - (b.tk?.mark_price ?? 0);
          break;
        case "change":
          cmp = a.changePct - b.changePct;
          break;
        case "oi":
          cmp = a.totalOi - b.totalOi;
          break;
        case "funding":
          cmp = Math.abs(a.funding1h) - Math.abs(b.funding1h);
          break;
        case "lev":
          cmp = a.lev - b.lev;
          break;
      }
      return sortDesc ? -cmp : cmp;
    });

    return list;
  }, [markets, filter, query, ticksByFeed, tickHistoryByFeed, sortBy, sortDesc]);

  function toggleSort(col: SortCol) {
    if (sortBy === col) setSortDesc((v) => !v);
    else {
      setSortBy(col);
      setSortDesc(col !== "market");
    }
  }

  const tabs: AnimatedTabItem<KindFilter>[] = [
    { id: "all", label: `All (${markets.length})` },
    { id: "usd", label: `USD (${stats.usdCount})` },
    { id: "ratio", label: `Ratio (${stats.ratioCount})` },
  ];

  return (
    <div className="page-container">
      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">Active Markets</span>
          <span className="kpi-val">{markets.length}</span>
          <span className="kpi-sub">
            {stats.usdCount} USD · {stats.ratioCount} Synthetic Ratio
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Total Open Interest</span>
          <span className="kpi-val">{formatCompactUsd8(stats.totalOi)}</span>
          <span className="kpi-sub mono">
            L {formatCompactUsd8(stats.totalLong)} · S {formatCompactUsd8(stats.totalShort)}
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Cumulative CoW Matched</span>
          <span className="kpi-val" style={{ color: "var(--brand-tint)" }}>
            {engineState?.total_cow_matched_usd !== undefined
              ? formatCompactUsd8(engineState.total_cow_matched_usd)
              : "—"}
          </span>
          <span className="kpi-sub">
            Saved {engineState?.total_cow_fee_saved_usd !== undefined ? formatCompactUsd8(engineState.total_cow_fee_saved_usd) : "$0"} in taker fees
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Active Counter-Skew Pairs</span>
          <span className="kpi-val" style={{ color: "var(--cyan)" }}>
            {stats.skewedCount} / {markets.length}
          </span>
          <span className="kpi-sub">0% fee + +2 bps maker rebate on counter-skew side</span>
        </div>
      </div>

      {/* Counter-Skew Opportunity Strip */}
      <div className="mkt-opp-banner">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="dapp-empty-icon" style={{ width: 32, height: 32 }}>
            <Sparkles size={15} />
          </span>
          <div>
            <strong style={{ fontSize: 13 }}>
              {topSkewed.length > 0 ? "Live Counter-Skew Opportunities" : "All Markets Currently Balanced (50% / 50%)"}
            </strong>
            <div className="text-secondary" style={{ fontSize: 12 }}>
              {topSkewed.length > 0
                ? "Take the under-crowded side to waive taker fees, collect +2 bps maker rebate, and qualify for up to 20% loss rebates."
                : "Counter-skew incentives (0% open fee + +2 bps maker rebate + up to 20% loss rebate) activate automatically whenever Long/Short OI tilts."}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {topSkewed.length > 0 ? (
            topSkewed.map(({ market, favSide }) => (
              <button
                key={market.market_id}
                type="button"
                className="btn btn-sm"
                onClick={() => onLaunchTrade(market.market_id)}
              >
                <span>{market.market_id}</span>
                <span className={favSide === "LONG" ? "pos-long" : "pos-short"}>
                  {favSide} +{market.counter_skew_maker_rebate_bps ?? 2} bp
                </span>
              </button>
            ))
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onLaunchTrade("BTC-USD")}>
                <span>Trade BTC-USD</span>
                <ArrowRight size={12} />
              </button>
              <button type="button" className="btn btn-sm" onClick={() => onLaunchTrade("ETH-BTC")}>
                <span>Trade ETH-BTC</span>
                <ArrowRight size={12} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="card-panel">
        <div className="pane-bar" style={{ gap: 12 }}>
          <AnimatedTabs
            items={tabs}
            value={filter}
            onChange={setFilter}
            layoutId="markets-explorer-tabs"
            variant="segmented"
            ariaLabel="Filter markets by type"
          />

          <div className="lb-search-wrap">
            <Search size={13} color="var(--text-muted)" />
            <input
              type="search"
              className="lb-search"
              placeholder="Search BTC-USD, ETH-BTC..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter markets"
            />
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="th-sort" onClick={() => toggleSort("market")}>
                    Market <ArrowDownUp size={10} />
                  </button>
                </th>
                <th>
                  <button type="button" className="th-sort" onClick={() => toggleSort("price")}>
                    Mark Price <ArrowDownUp size={10} />
                  </button>
                </th>
                <th>24h / Session Trend</th>
                <th>
                  <button type="button" className="th-sort" onClick={() => toggleSort("oi")}>
                    Open Interest (L / S) <ArrowDownUp size={10} />
                  </button>
                </th>
                <th>
                  <button type="button" className="th-sort" onClick={() => toggleSort("funding")}>
                    Est. Funding / 1h · APR <ArrowDownUp size={10} />
                  </button>
                </th>
                <th>Skew Edge</th>
                <th>
                  <button type="button" className="th-sort" onClick={() => toggleSort("lev")}>
                    Max Lev <ArrowDownUp size={10} />
                  </button>
                </th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    No markets match "{query}".
                  </td>
                </tr>
              ) : (
                rows.map(({ m, tk, hist, changePct, funding1h, totalOi, lev }) => {
                  const ratio = isRatioMarket(m);
                  const isExp = expandedId === m.market_id;
                  const longPct = totalOi > 0 ? Math.round((m.long_size_usd / totalOi) * 100) : 50;
                  const favSide =
                    m.long_size_usd === m.short_size_usd
                      ? null
                      : m.long_size_usd > m.short_size_usd
                        ? "SHORT"
                        : "LONG";
                  const aprPct = funding1h * 24 * 365;

                  return (
                    <Fragment key={m.market_id}>
                      <tr>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                            <AssetBadge symbol={m.market_id} size={22} />
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                                <span>{m.market_id}</span>
                                {ratio && <span className="ratio-pill">RATIO</span>}
                              </div>
                              <div className="mono text-muted" style={{ fontSize: 10 }}>
                                {ratio ? `${m.feed_id} ÷ ${m.quote_feed_id}` : m.feed_id}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {tk && tk.mark_price > 0 ? formatMarketPrice(tk.mark_price, m, ratio) : "—"}
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <MiniSparkline values={hist.map((pt) => pt.price)} positive={changePct >= 0} height={24} />
                            <span className={`mono ${changePct >= 0 ? "pos-long" : "pos-short"}`} style={{ fontSize: 11 }}>
                              {changePct >= 0 ? "+" : ""}
                              {changePct.toFixed(2)}%
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="mono" style={{ fontSize: 11.5 }}>
                            {formatCompactUsd8(m.long_size_usd)} / {formatCompactUsd8(m.short_size_usd)}
                          </div>
                          <div className="mkt-oi-bar">
                            <span style={{ width: `${longPct}%` }} />
                          </div>
                        </td>
                        <td className="mono">
                          <span className={funding1h >= 0 ? "pos-long" : "pos-short"}>
                            {funding1h >= 0 ? "+" : ""}
                            {funding1h.toFixed(4)}%
                          </span>
                          <div className="text-muted" style={{ fontSize: 10 }}>
                            {aprPct >= 0 ? "+" : ""}
                            {aprPct.toFixed(2)}% APR
                          </div>
                        </td>
                        <td>
                          {favSide ? (
                            <span className="v2-pill rebate">
                              {favSide} +{m.counter_skew_maker_rebate_bps ?? 2} bp
                            </span>
                          ) : (
                            <span className="mono text-muted" style={{ fontSize: 11 }}>
                              Balanced 50/50
                            </span>
                          )}
                        </td>
                        <td className="mono">{Math.round(lev)}x</td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              aria-expanded={isExp}
                              onClick={() => setExpandedId(isExp ? "" : m.market_id)}
                            >
                              <span>Specs</span>
                              <ChevronDown
                                size={11}
                                style={{
                                  marginLeft: 3,
                                  transform: isExp ? "rotate(180deg)" : "none",
                                  transition: "transform 140ms ease",
                                }}
                              />
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => onLaunchTrade(m.market_id)}
                            >
                              <span>Trade</span>
                              <ArrowRight size={11} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExp && (
                        <tr className="mkt-spec-row">
                          <td colSpan={8}>
                            <div className="mkt-spec-grid mono">
                              <div>
                                <span className="stat-label">Feeds</span>
                                <span>{ratio ? `${m.feed_id} / ${m.quote_feed_id}` : m.feed_id}</span>
                              </div>
                              <div>
                                <span className="stat-label">MMR / Soft Trigger</span>
                                <span>
                                  {(m.maint_margin_bps / 100).toFixed(1)}% ·{" "}
                                  {((m.soft_liq_factor_bps ?? 15000) / 10000).toFixed(1)}x (
                                  {((m.soft_liq_close_bps ?? 2500) / 100).toFixed(0)}% trim)
                                </span>
                              </div>
                              <div>
                                <span className="stat-label">Fees (Flat / CoW / PnL)</span>
                                <span>
                                  {m.taker_fee_bps} bp / -{((m.cow_fee_discount_bps ?? 5000) / 100).toFixed(0)}% /{" "}
                                  {((m.pnl_share_bps ?? 1500) / 100).toFixed(0)}% ({m.pnl_share_min_hold_sec ?? 60}s)
                                </span>
                              </div>
                              <div>
                                <span className="stat-label">Skew Scale &amp; OI Cap</span>
                                <span>
                                  {formatCompactUsd8(m.skew_scale_usd)} · Cap{" "}
                                  {formatCompactUsd8(m.max_long_oi_usd)} / {formatCompactUsd8(m.max_short_oi_usd)}
                                </span>
                              </div>
                              <div>
                                <span className="stat-label">Commit Bounds</span>
                                <span>
                                  ≥{m.min_delay_blocks} blk · ≤{m.max_tick_offset_sec}s skew · {m.max_settle_window_sec}s settle
                                </span>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
