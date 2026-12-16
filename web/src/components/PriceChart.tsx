import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  aggregateTicksToCandles,
  filterContinuousTicks,
  formatMarketPriceNum,
  isRatioMarket,
  previewLiqPrice,
  previewSoftLiqPrice,
  toSafeBigInt,
} from "../lib/perpMath";
import type { BoltTickFrame, CandleBar, MarketInfo, PositionInfo, TickPoint, VaultState } from "../types/perp";
import type { FlashChartPreview } from "./OrderTicket";

interface PriceChartProps {
  marketID: string;
  market?: MarketInfo;
  vault?: VaultState;
  candles: CandleBar[];
  tickHistory: TickPoint[];
  latestTick?: BoltTickFrame;
  gnotTick?: BoltTickFrame;
  openPosition?: PositionInfo;
  flashPreview?: FlashChartPreview | null;
  onResolutionChange?: (resolution: string) => void;
}

type ChartMode = "area" | "candles";
type BucketSec = 10 | 60 | 300 | 900 | 3600;

const BUCKET_OPTIONS: Array<[BucketSec, string]> = [
  [10, "10s"],
  [60, "1m"],
  [300, "5m"],
  [900, "15m"],
  [3600, "1h"],
];

const RESOLUTION_BY_SEC: Record<BucketSec, string> = {
  10: "10s",
  60: "1m",
  300: "5m",
  900: "15m",
  3600: "1h",
};

export function PriceChart({
  marketID,
  market,
  vault,
  candles,
  tickHistory,
  latestTick,
  gnotTick,
  openPosition,
  flashPreview,
  onResolutionChange,
}: PriceChartProps) {
  const [mode, setMode] = useState<ChartMode>("area");
  const [bucketSec, setBucketSec] = useState<BucketSec>(60);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const defaultOverlayRef = useRef<HTMLDivElement | null>(null);
  const crosshairOverlayRef = useRef<HTMLDivElement | null>(null);
  const marketRef = useRef<MarketInfo | undefined>(market);
  marketRef.current = market;
  const chartRef = useRef<IChartApi | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const entryLineRef = useRef<IPriceLine | null>(null);
  const liqLineRef = useRef<IPriceLine | null>(null);
  const softLiqLineRef = useRef<IPriceLine | null>(null);
  const previewTpLineRef = useRef<IPriceLine | null>(null);
  const previewSlLineRef = useRef<IPriceLine | null>(null);
  const lastPointTimeRef = useRef<number>(0);
  const firstPointTimeRef = useRef<number>(0);
  const hydratedSeriesKeyRef = useRef<string>("");
  const didFitRef = useRef<boolean>(false);
  const activeCandleRef = useRef<CandleBar | null>(null);
  const lastCandleCloseRef = useRef<number>(0);

  const ratio = isRatioMarket(market);
  const continuousTicks = useMemo(() => filterContinuousTicks(tickHistory), [tickHistory]);

  const samplePrice =
    latestTick?.mark_price
      ? latestTick.mark_price / 1e8
      : continuousTicks[continuousTicks.length - 1]?.price ?? tickHistory[tickHistory.length - 1]?.price ?? 0;
  const priceDigits =
    ratio && samplePrice > 0 && samplePrice < 0.01
      ? 6
      : samplePrice > 0 && samplePrice < 1
        ? 5
        : samplePrice > 0 && samplePrice < 20
          ? 4
          : 2;
  const minMove = priceDigits >= 6 ? 0.000001 : priceDigits === 5 ? 0.00001 : priceDigits === 4 ? 0.0001 : 0.01;

  const computedCandles = useMemo(() => {
    if (candles.length > 0) return candles;
    return aggregateTicksToCandles(continuousTicks, bucketSec);
  }, [candles, continuousTicks, bucketSec]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0c0e14" },
        textColor: "#94a3b8",
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.032)" },
        horzLines: { color: "rgba(255, 255, 255, 0.032)" },
      },
      crosshair: {
        vertLine: { color: "rgba(96, 165, 250, 0.42)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#191b25" },
        horzLine: { color: "rgba(96, 165, 250, 0.42)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#191b25" },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        scaleMargins: { top: 0.14, bottom: 0.12 },
      },
      localization: {
        priceFormatter: (p: number) => formatMarketPriceNum(p, marketRef.current),
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        timeVisible: true,
        secondsVisible: mode === "area" || bucketSec === 10,
      },
      width: el.clientWidth,
      height: Math.max(380, el.clientHeight || 400),
    });

    if (mode === "area") {
      const s = chart.addSeries(AreaSeries, {
        lineColor: "#3b82f6",
        topColor: "rgba(8, 71, 247, 0.30)",
        bottomColor: "rgba(8, 71, 247, 0.01)",
        lineWidth: 2,
        priceFormat: { type: "price", precision: priceDigits, minMove },
      });
      areaRef.current = s;
      candleRef.current = null;
    } else {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        borderUpColor: "#10b981",
        borderDownColor: "#ef4444",
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
        priceFormat: { type: "price", precision: priceDigits, minMove },
      });
      candleRef.current = s;
      areaRef.current = null;
    }

    chartRef.current = chart;
    lastPointTimeRef.current = 0;
    didFitRef.current = false;
    activeCandleRef.current = null;
    lastCandleCloseRef.current = 0;

    chart.subscribeCrosshairMove((param) => {
      const box = crosshairOverlayRef.current;
      const defaultBox = defaultOverlayRef.current;
      if (!box) return;
      const activeSeries = areaRef.current ?? candleRef.current;
      if (!activeSeries) return;
      const datum = param.time ? param.seriesData.get(activeSeries) : undefined;
      box.replaceChildren();
      if (!datum) {
        box.style.display = "none";
        if (defaultBox) defaultBox.style.display = "";
        return;
      }
      const appendMetric = (label: string, valueText: string, color?: string) => {
        const span = document.createElement("span");
        span.appendChild(document.createTextNode(`${label} `));
        const bold = document.createElement("b");
        if (color) bold.style.color = color;
        bold.textContent = valueText;
        span.appendChild(bold);
        box.appendChild(span);
      };
      const curMarket = marketRef.current;
      if (
        "open" in datum &&
        "high" in datum &&
        "low" in datum &&
        "close" in datum &&
        typeof datum.open === "number" &&
        typeof datum.high === "number" &&
        typeof datum.low === "number" &&
        typeof datum.close === "number"
      ) {
        const cls = datum.close >= datum.open ? "var(--long)" : "var(--short)";
        appendMetric("O", formatMarketPriceNum(datum.open, curMarket), cls);
        appendMetric("H", formatMarketPriceNum(datum.high, curMarket), cls);
        appendMetric("L", formatMarketPriceNum(datum.low, curMarket), cls);
        appendMetric("C", formatMarketPriceNum(datum.close, curMarket), cls);
        box.style.display = "";
        if (defaultBox) defaultBox.style.display = "none";
      } else if ("value" in datum && typeof datum.value === "number") {
        appendMetric("Mark", formatMarketPriceNum(datum.value, curMarket));
        box.style.display = "";
        if (defaultBox) defaultBox.style.display = "none";
      } else {
        box.style.display = "none";
        if (defaultBox) defaultBox.style.display = "";
      }
    });

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
          height: Math.max(380, containerRef.current.clientHeight || 400),
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      if (crosshairOverlayRef.current) {
        crosshairOverlayRef.current.replaceChildren();
        crosshairOverlayRef.current.style.display = "none";
      }
      if (defaultOverlayRef.current) {
        defaultOverlayRef.current.style.display = "";
      }
      chartRef.current = null;
      areaRef.current = null;
      candleRef.current = null;
      entryLineRef.current = null;
      liqLineRef.current = null;
      softLiqLineRef.current = null;
      previewTpLineRef.current = null;
      previewSlLineRef.current = null;
      lastPointTimeRef.current = 0;
      firstPointTimeRef.current = 0;
      hydratedSeriesKeyRef.current = "";
      didFitRef.current = false;
      activeCandleRef.current = null;
      lastCandleCloseRef.current = 0;
    };
  }, [marketID, mode, bucketSec, priceDigits, minMove, ratio]);

  // Hydrate series data on market/mode/timeframe switch or historical prepend only (live ticks use .update())
  useEffect(() => {
    const baseKey = `${marketID}|${mode}|${bucketSec}|${priceDigits}|${minMove}|${ratio ? 1 : 0}|c:${candles.length}`;
    if (mode === "area" && areaRef.current) {
      const ptsMap = new Map<number, number>();
      for (const tk of continuousTicks) {
        if (tk.price > 0 && tk.time > 0) ptsMap.set(tk.time, tk.price);
      }
      if (ptsMap.size === 0 && candles.length > 0) {
        for (const c of candles) ptsMap.set(c.time, c.close);
      }
      const data = Array.from(ptsMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
      if (data.length > 0) {
        const firstT = Number(data[0].time);
        const needHydrate =
          hydratedSeriesKeyRef.current !== baseKey ||
          lastPointTimeRef.current === 0 ||
          (firstPointTimeRef.current > 0 && firstT < firstPointTimeRef.current);
        if (needHydrate) {
          areaRef.current.setData(data);
          hydratedSeriesKeyRef.current = baseKey;
          firstPointTimeRef.current = firstT;
          lastPointTimeRef.current = Number(data[data.length - 1].time);
          if (!didFitRef.current) {
            chartRef.current?.timeScale().fitContent();
            didFitRef.current = true;
          }
        }
      }
    } else if (mode === "candles" && candleRef.current) {
      if (computedCandles.length > 0) {
        const firstT = computedCandles[0].time;
        const needHydrate =
          hydratedSeriesKeyRef.current !== baseKey ||
          lastPointTimeRef.current === 0 ||
          (firstPointTimeRef.current > 0 && firstT < firstPointTimeRef.current);
        if (needHydrate) {
          const data = computedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }));
          candleRef.current.setData(data);
          hydratedSeriesKeyRef.current = baseKey;
          firstPointTimeRef.current = firstT;
          const last = computedCandles[computedCandles.length - 1];
          lastPointTimeRef.current = last.time;
          activeCandleRef.current = { ...last };
          lastCandleCloseRef.current = last.close;
          if (!didFitRef.current) {
            chartRef.current?.timeScale().fitContent();
            didFitRef.current = true;
          }
        }
      }
    }
  }, [marketID, mode, bucketSec, priceDigits, minMove, ratio, candles, continuousTicks, computedCandles]);

  // Stream incremental tick update
  useEffect(() => {
    if (!latestTick || latestTick.mark_price <= 0) return;
    const price = latestTick.mark_price / 1e8;
    if (mode === "area" && areaRef.current) {
      const t = Math.max(latestTick.timestamp, lastPointTimeRef.current);
      lastPointTimeRef.current = t;
      areaRef.current.update({ time: t as UTCTimestamp, value: price });
    } else if (mode === "candles" && candleRef.current) {
      const barTime = Math.floor(latestTick.timestamp / bucketSec) * bucketSec;
      if (lastPointTimeRef.current > 0 && barTime < lastPointTimeRef.current) {
        return;
      }
      if (barTime > lastPointTimeRef.current) {
        const openPrice = lastCandleCloseRef.current > 0 ? lastCandleCloseRef.current : price;
        const bar: CandleBar = {
          time: barTime,
          open: openPrice,
          high: Math.max(openPrice, price),
          low: Math.min(openPrice, price),
          close: price,
        };
        lastPointTimeRef.current = barTime;
        activeCandleRef.current = bar;
        lastCandleCloseRef.current = price;
        candleRef.current.update({
          time: barTime as UTCTimestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        });
      } else {
        const prev = activeCandleRef.current ?? {
          time: barTime,
          open: price,
          high: price,
          low: price,
          close: price,
        };
        const merged: CandleBar = {
          time: barTime,
          open: prev.open,
          high: Math.max(prev.high, price),
          low: Math.min(prev.low, price),
          close: price,
        };
        activeCandleRef.current = merged;
        lastCandleCloseRef.current = price;
        candleRef.current.update({
          time: barTime as UTCTimestamp,
          open: merged.open,
          high: merged.high,
          low: merged.low,
          close: merged.close,
        });
      }
    }
  }, [latestTick, mode, bucketSec]);

  // Position Entry + Est. Liquidation price lines
  useEffect(() => {
    const activeSeries = areaRef.current ?? candleRef.current;
    if (!activeSeries) return;

    if (entryLineRef.current) {
      try {
        activeSeries.removePriceLine(entryLineRef.current);
      } catch {
        // already removed
      }
      entryLineRef.current = null;
    }
    if (liqLineRef.current) {
      try {
        activeSeries.removePriceLine(liqLineRef.current);
      } catch {
        // already removed
      }
      liqLineRef.current = null;
    }
    if (softLiqLineRef.current) {
      try {
        activeSeries.removePriceLine(softLiqLineRef.current);
      } catch {
        // already removed
      }
      softLiqLineRef.current = null;
    }

    if (!openPosition || openPosition.entry_price <= 0) return;

    const entryPrice = openPosition.entry_price / 1e8;
    entryLineRef.current = activeSeries.createPriceLine({
      price: entryPrice,
      color: openPosition.side === "LONG" ? "#10b981" : "#ef4444",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: `${openPosition.side} ENTRY`,
    });

    if (market) {
      const softLiq = previewSoftLiqPrice({
        market,
        isLong: openPosition.side === "LONG",
        collateralDenom: openPosition.collateral_denom,
        collateralAmt6: toSafeBigInt(openPosition.collateral_amt),
        sizeUSD8: toSafeBigInt(openPosition.size_usd),
        entryPrice8: toSafeBigInt(openPosition.entry_price),
        gnotPrice8: toSafeBigInt(gnotTick?.mark_price ?? 0),
        ugnotFactorBps: toSafeBigInt(vault?.ugnot_factor_bps ?? 8500),
      });
      if (softLiq > 0) {
        softLiqLineRef.current = activeSeries.createPriceLine({
          price: softLiq,
          color: "#60a5fa",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "SOFT LIQ",
        });
      }

      const liq = previewLiqPrice({
        isLong: openPosition.side === "LONG",
        collateralDenom: openPosition.collateral_denom,
        collateralAmt6: toSafeBigInt(openPosition.collateral_amt),
        sizeUSD8: toSafeBigInt(openPosition.size_usd),
        entryPrice8: toSafeBigInt(openPosition.entry_price),
        maintMarginBps: toSafeBigInt(market.maint_margin_bps),
        takerFeeBps: toSafeBigInt(market.taker_fee_bps),
        gnotPrice8: toSafeBigInt(gnotTick?.mark_price ?? 0),
        ugnotFactorBps: toSafeBigInt(vault?.ugnot_factor_bps ?? 8500),
      });
      if (liq > 0) {
        liqLineRef.current = activeSeries.createPriceLine({
          price: liq,
          color: "#f59e0b",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "EST. LIQ",
        });
      }
    }
  }, [openPosition, market, vault, gnotTick, marketID, mode, bucketSec, priceDigits, minMove, ratio]);

  // Flash Target TP / SL preview price lines
  useEffect(() => {
    const activeSeries = areaRef.current ?? candleRef.current;
    if (!activeSeries) return;

    if (previewTpLineRef.current) {
      try {
        activeSeries.removePriceLine(previewTpLineRef.current);
      } catch {
        // already removed
      }
      previewTpLineRef.current = null;
    }
    if (previewSlLineRef.current) {
      try {
        activeSeries.removePriceLine(previewSlLineRef.current);
      } catch {
        // already removed
      }
      previewSlLineRef.current = null;
    }

    if (!flashPreview) return;

    if (flashPreview.tpPrice > 0) {
      previewTpLineRef.current = activeSeries.createPriceLine({
        price: flashPreview.tpPrice,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: `TARGET +${flashPreview.tpRoiPct}%`,
      });
    }

    if (flashPreview.slPrice > 0) {
      previewSlLineRef.current = activeSeries.createPriceLine({
        price: flashPreview.slPrice,
        color: "#ef4444",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: `STOP -${flashPreview.slRoiPct}%`,
      });
    }
  }, [flashPreview, marketID, mode, bucketSec, priceDigits, minMove, ratio]);

  const sourceLabel =
    mode === "candles" && candles.length > 0
      ? `Indexer OHLC · ${candles.length} bars`
      : `Astro Bolt · ${continuousTicks.length} ticks`;

  return (
    <section className="pane chart-pane">
      <div className="pane-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="chip-group" role="group" aria-label="Chart mode">
            <button
              className={`chip-btn ${mode === "area" ? "active" : ""}`}
              onClick={() => setMode("area")}
            >
              Area
            </button>
            <button
              className={`chip-btn ${mode === "candles" ? "active" : ""}`}
              onClick={() => setMode("candles")}
            >
              Candles
            </button>
          </div>

          <div className="chip-group" role="group" aria-label="Candle interval">
            {BUCKET_OPTIONS.map(([sec, lbl]) => (
              <button
                key={sec}
                className={`chip-btn ${bucketSec === sec ? "active" : ""}`}
                disabled={mode !== "candles"}
                onClick={() => {
                  setBucketSec(sec);
                  onResolutionChange?.(RESOLUTION_BY_SEC[sec]);
                }}
                title={mode === "candles" ? `${lbl} OHLC aggregation` : "Switch to Candles mode to select interval"}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            className="btn-ghost"
            onClick={() => chartRef.current?.timeScale().fitContent()}
            title="Fit time scale"
          >
            <RotateCcw size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
            Fit
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {openPosition && (
            <span className={`badge-soft ${openPosition.side === "LONG" ? "badge-long" : "badge-short"}`}>
              {openPosition.side} @ {formatMarketPriceNum(openPosition.entry_price / 1e8, market)}
            </span>
          )}
          {ratio && market?.quote_feed_id && (
            <span className="v2-pill ratio">
              {market.feed_id} ÷ {market.quote_feed_id}
            </span>
          )}
          <span className="mono text-muted" style={{ fontSize: 11 }}>
            {sourceLabel}
          </span>
        </div>
      </div>

      <div className="chart-body">
        <div ref={defaultOverlayRef} className="chart-ohlc-overlay">
          {latestTick && (
            <span>
              Mark <b>{formatMarketPriceNum(latestTick.mark_price / 1e8, market)}</b>
            </span>
          )}
        </div>
        <div ref={crosshairOverlayRef} className="chart-ohlc-overlay" style={{ display: "none" }} />
        <div ref={containerRef} className="chart-canvas" />
      </div>
    </section>
  );
}
