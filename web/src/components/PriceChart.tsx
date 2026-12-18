import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  Activity,
  BarChart2,
  Camera,
  Check,
  ChevronDown,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Ruler,
  Target,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import {
  computeBollingerBands,
  computeEMA,
  computeRSI,
  computeSMA,
  computeVWAP,
  toHeikinAshi,
} from "../lib/indicators";
import {
  fetchMarketHistory,
  getCachedMarketHistory,
  mergeHistoryWithTicks,
  sanitizeBars,
  type MarketHistoryInterval,
} from "../lib/marketHistory";
import {
  aggregateTicksToCandles,
  filterContinuousTicks,
  formatMarketPriceNum,
  isRatioMarket,
  previewLiqPrice,
  previewSoftLiqPrice,
  toSafeBigInt,
} from "../lib/perpMath";
import type {
  BoltTickFrame,
  CandleBar,
  MarketInfo,
  PendingOrderInfo,
  PositionInfo,
  TickPoint,
  TradeRecordInfo,
  VaultState,
} from "../types/perp";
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
  pendingOrders?: PendingOrderInfo[];
  recentTrades?: TradeRecordInfo[];
  account?: string;
  flashPreview?: FlashChartPreview | null;
  depthCollapsed?: boolean;
  paneHeightPx?: number;
  onToggleDepth?: () => void;
  onResolutionChange?: (resolution: string) => void;
  onSelectPrice?: (price: number) => void;
}

type ChartStyleMode = "candles" | "hollow" | "heikin" | "area" | "line";
type BucketSec = 10 | 60 | 300 | 900 | 3600 | 14400 | 86400;
type ChartScaleMode = "normal" | "log" | "pct";
type ChartTool = "cursor" | "hline" | "measure" | "limit";
type PopoverMenu = "style" | "indicators" | "overlays" | null;

interface IndicatorPrefs {
  vol: boolean;
  ema9: boolean;
  ema21: boolean;
  sma50: boolean;
  bb: boolean;
  vwap: boolean;
  rsi: boolean;
}

interface OverlayPrefs {
  position: boolean;
  orders: boolean;
  trades: boolean;
  bidAsk: boolean;
}

interface ChartPrefs {
  style: ChartStyleMode;
  bucketSec: BucketSec;
  scaleMode: ChartScaleMode;
  indicators: IndicatorPrefs;
  overlays: OverlayPrefs;
}

interface MeasurePoint {
  time: number;
  price: number;
  logical: number;
}

interface IndicatorLookupEntry {
  ema9?: number;
  ema21?: number;
  sma50?: number;
  bbU?: number;
  bbL?: number;
  vwap?: number;
  rsi?: number;
}

const PREFS_KEY = "astroperp:chartPrefs:v2";
const HLINES_KEY_PREFIX = "astroperp:chartLines:v1:";

const DEFAULT_PREFS: ChartPrefs = {
  style: "candles",
  bucketSec: 900,
  scaleMode: "normal",
  indicators: {
    vol: true,
    ema9: true,
    ema21: true,
    sma50: false,
    bb: false,
    vwap: false,
    rsi: false,
  },
  overlays: {
    position: true,
    orders: true,
    trades: true,
    bidAsk: false,
  },
};

const BUCKET_OPTIONS: Array<[BucketSec, string]> = [
  [10, "10s"],
  [60, "1m"],
  [300, "5m"],
  [900, "15m"],
  [3600, "1h"],
  [14400, "4h"],
  [86400, "1D"],
];

const RESOLUTION_BY_SEC: Record<BucketSec, string> = {
  10: "10s",
  60: "1m",
  300: "5m",
  900: "15m",
  3600: "1h",
  14400: "4h",
  86400: "1d",
};

const HISTORY_INTERVAL_BY_SEC: Partial<Record<BucketSec, MarketHistoryInterval>> = {
  60: "1m",
  300: "5m",
  900: "15m",
  3600: "1h",
  14400: "4h",
  86400: "1d",
};

const STYLE_OPTIONS: Array<{ id: ChartStyleMode; label: string }> = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow Candles" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "area", label: "Area" },
  { id: "line", label: "Line" },
];

function loadChartPrefs(): ChartPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ChartPrefs>;
    const validBucket = BUCKET_OPTIONS.some(([sec]) => sec === parsed.bucketSec)
      ? (parsed.bucketSec as BucketSec)
      : DEFAULT_PREFS.bucketSec;
    const validStyle = STYLE_OPTIONS.some((s) => s.id === parsed.style)
      ? (parsed.style as ChartStyleMode)
      : DEFAULT_PREFS.style;
    const validScale: ChartScaleMode =
      parsed.scaleMode === "log" || parsed.scaleMode === "pct" || parsed.scaleMode === "normal"
        ? parsed.scaleMode
        : DEFAULT_PREFS.scaleMode;
    return {
      style: validStyle,
      bucketSec: validBucket,
      scaleMode: validScale,
      indicators: { ...DEFAULT_PREFS.indicators, ...(parsed.indicators ?? {}) },
      overlays: { ...DEFAULT_PREFS.overlays, ...(parsed.overlays ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadMarketHLines(marketID: string): number[] {
  try {
    const raw = localStorage.getItem(`${HLINES_KEY_PREFIX}${marketID}`);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown[];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 10);
  } catch {
    return [];
  }
}

function formatCountdown(remainingSec: number): string {
  const s = Math.max(0, Math.floor(remainingSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatDurationSpan(sec: number): string {
  const abs = Math.max(0, Math.round(Math.abs(sec)));
  if (abs < 60) return `${abs}s`;
  if (abs < 3600) return `${Math.floor(abs / 60)}m`;
  if (abs < 86400) {
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

function formatVolumeCompact(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "0";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(4);
}

function isCandleSeriesStyle(style: ChartStyleMode): boolean {
  return style === "candles" || style === "hollow" || style === "heikin";
}

function computeLivePositionPnlText(pos: PositionInfo, markPrice: number): string {
  const entry = pos.entry_price / 1e8;
  const sizeUsd = pos.size_usd / 1e8;
  if (entry <= 0 || markPrice <= 0 || sizeUsd <= 0) {
    return `${pos.side} ENTRY`;
  }
  const priceDeltaRatio = pos.side === "LONG" ? (markPrice - entry) / entry : (entry - markPrice) / entry;
  const pnlUsd = sizeUsd * priceDeltaRatio;
  const sign = pnlUsd >= 0 ? "+" : "-";
  const absStr = Math.abs(pnlUsd) >= 1000 ? Math.abs(pnlUsd).toFixed(0) : Math.abs(pnlUsd).toFixed(2);
  const collUsd = pos.collateral_denom === "ausdc" ? pos.collateral_amt / 1e6 : 0;
  if (collUsd > 0) {
    const roe = (pnlUsd / collUsd) * 100;
    const roeSign = roe >= 0 ? "+" : "-";
    return `${pos.side} ${sign}$${absStr} (${roeSign}${Math.abs(roe).toFixed(1)}%)`;
  }
  return `${pos.side} ${sign}$${absStr}`;
}

export function PriceChart({
  marketID,
  market,
  vault,
  candles,
  tickHistory,
  latestTick,
  gnotTick,
  openPosition,
  pendingOrders,
  recentTrades,
  account,
  flashPreview,
  depthCollapsed = false,
  paneHeightPx = 0,
  onToggleDepth,
  onResolutionChange,
  onSelectPrice,
}: PriceChartProps) {
  const { m } = useI18n();
  const mt = m.dapp.trade;
  const [prefs, setPrefs] = useState<ChartPrefs>(() => loadChartPrefs());
  const { style, bucketSec, scaleMode, indicators, overlays } = prefs;

  const [openMenu, setOpenMenu] = useState<PopoverMenu>(null);
  const [activeTool, setActiveTool] = useState<ChartTool>("cursor");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hLines, setHLines] = useState<number[]>(() => loadMarketHLines(marketID));
  const [measureAnchor, setMeasureAnchor] = useState<MeasurePoint | null>(null);
  const [measureCurrent, setMeasureCurrent] = useState<MeasurePoint | null>(null);
  const [measureLocked, setMeasureLocked] = useState(false);
  const [countdownSec, setCountdownSec] = useState(() =>
    bucketSec - (Math.floor(Date.now() / 1000) % bucketSec)
  );
  const [historyState, setHistoryState] = useState<{
    key: string;
    bars: CandleBar[];
    source: string;
    loading: boolean;
  }>({ key: "", bars: [], source: "", loading: false });

  const paneRef = useRef<HTMLElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const defaultOverlayRef = useRef<HTMLDivElement | null>(null);
  const crosshairOverlayRef = useRef<HTMLDivElement | null>(null);

  const marketRef = useRef<MarketInfo | undefined>(market);
  marketRef.current = market;
  const activeToolRef = useRef<ChartTool>(activeTool);
  activeToolRef.current = activeTool;
  const measureAnchorRef = useRef<MeasurePoint | null>(measureAnchor);
  measureAnchorRef.current = measureAnchor;
  const measureLockedRef = useRef<boolean>(measureLocked);
  measureLockedRef.current = measureLocked;
  const onSelectPriceRef = useRef(onSelectPrice);
  onSelectPriceRef.current = onSelectPrice;
  const indicatorsRef = useRef<IndicatorPrefs>(indicators);
  indicatorsRef.current = indicators;
  const indicatorLookupRef = useRef<Map<number, IndicatorLookupEntry>>(new Map());
  const styleRef = useRef<ChartStyleMode>(style);
  styleRef.current = style;
  const latestTickRef = useRef<BoltTickFrame | undefined>(latestTick);
  latestTickRef.current = latestTick;

  const chartRef = useRef<IChartApi | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ema9Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const ema21Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const sma50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbMidRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vwapRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  const entryLineRef = useRef<IPriceLine | null>(null);
  const liqLineRef = useRef<IPriceLine | null>(null);
  const softLiqLineRef = useRef<IPriceLine | null>(null);
  const previewTpLineRef = useRef<IPriceLine | null>(null);
  const previewSlLineRef = useRef<IPriceLine | null>(null);
  const bidLineRef = useRef<IPriceLine | null>(null);
  const askLineRef = useRef<IPriceLine | null>(null);
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const userHLinesRef = useRef<IPriceLine[]>([]);

  const lastPointTimeRef = useRef<number>(0);
  const firstPointTimeRef = useRef<number>(0);
  const hydratedSeriesKeyRef = useRef<string>("");
  const hydratedCountRef = useRef<number>(0);
  const didFitRef = useRef<boolean>(false);
  const lastHydratedWasRichRef = useRef<boolean>(false);
  const activeCandleRef = useRef<CandleBar | null>(null);
  const lastCandleCloseRef = useRef<number>(0);

  // Sync resolution upstream on initial mount if stored pref differs from default
  useEffect(() => {
    onResolutionChange?.(RESOLUTION_BY_SEC[bucketSec]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist user chart preferences
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  // Reload horizontal lines when switching markets
  useEffect(() => {
    setHLines(loadMarketHLines(marketID));
    setMeasureAnchor(null);
    setMeasureCurrent(null);
    setMeasureLocked(false);
    setActiveTool("cursor");
  }, [marketID]);

  // Persist horizontal lines per market
  useEffect(() => {
    try {
      localStorage.setItem(`${HLINES_KEY_PREFIX}${marketID}`, JSON.stringify(hLines));
    } catch {
      // Ignore storage errors
    }
  }, [marketID, hLines]);

  // Live candle close countdown timer
  useEffect(() => {
    const update = () => {
      const nowSec = Math.floor(Date.now() / 1000);
      setCountdownSec(bucketSec - (nowSec % bucketSec));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [bucketSec]);

  // Escape key & outside click handling for popovers, tools, and fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (openMenu) {
        setOpenMenu(null);
        return;
      }
      if (activeToolRef.current !== "cursor" || measureAnchorRef.current) {
        setActiveTool("cursor");
        setMeasureAnchor(null);
        setMeasureCurrent(null);
        setMeasureLocked(false);
        return;
      }
      if (isFullscreen) {
        setIsFullscreen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!openMenu) return;
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [openMenu, isFullscreen]);

  const ratio = isRatioMarket(market);
  const continuousTicks = useMemo(() => filterContinuousTicks(tickHistory), [tickHistory]);

  // Fetch multi-source historical OHLCV whenever bucket >= 1m and indexer candles are absent
  const histInterval = HISTORY_INTERVAL_BY_SEC[bucketSec];
  const histKey = histInterval ? `${marketID}|${histInterval}` : "";

  useEffect(() => {
    if (!histInterval || candles.length >= 10) {
      return;
    }
    const syncCached = getCachedMarketHistory(marketID, histInterval);
    if (syncCached && syncCached.bars.length > 0) {
      setHistoryState({
        key: histKey,
        bars: syncCached.bars,
        source: syncCached.source,
        loading: false,
      });
      return;
    }
    let cancelled = false;
    setHistoryState((prev) =>
      prev.key === histKey && prev.bars.length > 0
        ? prev
        : { key: histKey, bars: [], source: "", loading: true }
    );
    void fetchMarketHistory(marketID, histInterval, market)
      .then((res) => {
        if (cancelled) return;
        setHistoryState({
          key: histKey,
          bars: res.bars,
          source: res.source,
          loading: false,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setHistoryState({ key: histKey, bars: [], source: "", loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [marketID, histInterval, histKey, candles.length, market]);

  // Compose raw market bars (from Indexer, Multi-source OHLCV + Bolt ticks, or Bolt ticks)
  const { rawBars, dataSourceLabel } = useMemo(() => {
    if (bucketSec === 10) {
      if (candles.length > 0) {
        return {
          rawBars: sanitizeBars(candles),
          dataSourceLabel: `Indexer 10s · ${candles.length} bars`,
        };
      }
      const tickBars = sanitizeBars(aggregateTicksToCandles(continuousTicks, 10));
      return {
        rawBars: tickBars,
        dataSourceLabel: `Astro Bolt · ${continuousTicks.length} ticks`,
      };
    }

    if (candles.length >= 10) {
      const merged = mergeHistoryWithTicks(candles, continuousTicks, bucketSec);
      return {
        rawBars: merged,
        dataSourceLabel: `Indexer + Bolt · ${merged.length} bars`,
      };
    }

    if (historyState.key === histKey && historyState.bars.length > 0) {
      const merged = mergeHistoryWithTicks(historyState.bars, continuousTicks, bucketSec);
      return {
        rawBars: merged,
        dataSourceLabel: `${historyState.source} + Bolt · ${merged.length} bars`,
      };
    }

    const fallbackBars = sanitizeBars(aggregateTicksToCandles(continuousTicks, bucketSec));
    return {
      rawBars: fallbackBars,
      dataSourceLabel: historyState.loading
        ? "Loading OHLCV..."
        : `Astro Bolt · ${continuousTicks.length} ticks`,
    };
  }, [bucketSec, candles, continuousTicks, historyState, histKey]);

  const samplePrice =
    latestTick?.mark_price
      ? latestTick.mark_price / 1e8
      : rawBars[rawBars.length - 1]?.close ??
        continuousTicks[continuousTicks.length - 1]?.price ??
        tickHistory[tickHistory.length - 1]?.price ??
        0;

  const priceDigits =
    ratio && samplePrice > 0 && samplePrice < 0.01
      ? 6
      : samplePrice > 0 && samplePrice < 1
        ? 5
        : samplePrice > 0 && samplePrice < 20
          ? 4
          : 2;
  const minMove =
    priceDigits >= 6 ? 0.000001 : priceDigits === 5 ? 0.00001 : priceDigits === 4 ? 0.0001 : 0.01;

  // Compute technical indicator datasets from rawBars
  const indicatorData = useMemo(() => {
    const ema9 = computeEMA(rawBars, 9);
    const ema21 = computeEMA(rawBars, 21);
    const sma50 = computeSMA(rawBars, 50);
    const bb = computeBollingerBands(rawBars, 20, 2);
    const vwap = computeVWAP(rawBars);
    const rsi = computeRSI(rawBars, 14);

    const lookup = new Map<number, IndicatorLookupEntry>();
    const setField = <K extends keyof IndicatorLookupEntry>(
      arr: Array<{ time: number; value: number }>,
      key: K
    ) => {
      for (const pt of arr) {
        let entry = lookup.get(pt.time);
        if (!entry) {
          entry = {};
          lookup.set(pt.time, entry);
        }
        entry[key] = pt.value;
      }
    };
    setField(ema9, "ema9");
    setField(ema21, "ema21");
    setField(sma50, "sma50");
    setField(bb.upper, "bbU");
    setField(bb.lower, "bbL");
    setField(vwap, "vwap");
    setField(rsi, "rsi");

    return { ema9, ema21, sma50, bb, vwap, rsi, lookup };
  }, [rawBars]);

  indicatorLookupRef.current = indicatorData.lookup;

  // Display bars (transformed for Heikin Ashi when selected)
  const displayBars = useMemo(
    () => (style === "heikin" ? toHeikinAshi(rawBars) : rawBars),
    [rawBars, style]
  );

  // Create chart & persistent overlay series only on core structural changes (no flicker on indicator toggles)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0b0e16" },
        textColor: "#94a3b8",
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
        panes: {
          separatorColor: "rgba(148, 163, 184, 0.16)",
          separatorHoverColor: "rgba(59, 130, 246, 0.45)",
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.03)" },
        horzLines: { color: "rgba(255, 255, 255, 0.03)" },
      },
      crosshair: {
        vertLine: {
          color: "rgba(96, 165, 250, 0.45)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1b2131",
        },
        horzLine: {
          color: "rgba(96, 165, 250, 0.45)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1b2131",
        },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        scaleMargins: { top: 0.14, bottom: indicators.rsi ? 0.24 : 0.20 },
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        timeVisible: true,
        secondsVisible: bucketSec === 10 || style === "area" || style === "line",
        rightOffset: 6,
        barSpacing: 7,
        minBarSpacing: 2,
      },
      width: el.clientWidth,
      height: Math.max(400, el.clientHeight || 440),
    });

    const mainPriceFormat = {
      type: "custom" as const,
      minMove,
      formatter: (p: number) => formatMarketPriceNum(p, marketRef.current),
    };

    let mainSeries: ISeriesApi<"Candlestick"> | ISeriesApi<"Area"> | ISeriesApi<"Line">;
    if (style === "area") {
      const s = chart.addSeries(AreaSeries, {
        lineColor: "#3b82f6",
        topColor: "rgba(59, 130, 246, 0.30)",
        bottomColor: "rgba(59, 130, 246, 0.01)",
        lineWidth: 2,
        priceFormat: mainPriceFormat,
      });
      areaRef.current = s;
      candleRef.current = null;
      lineRef.current = null;
      mainSeries = s;
    } else if (style === "line") {
      const s = chart.addSeries(LineSeries, {
        color: "#60a5fa",
        lineWidth: 2,
        priceFormat: mainPriceFormat,
      });
      lineRef.current = s;
      areaRef.current = null;
      candleRef.current = null;
      mainSeries = s;
    } else if (style === "hollow") {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: "transparent",
        downColor: "#ef4444",
        borderUpColor: "#10b981",
        borderDownColor: "#ef4444",
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
        priceFormat: mainPriceFormat,
      });
      candleRef.current = s;
      areaRef.current = null;
      lineRef.current = null;
      mainSeries = s;
    } else {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        borderUpColor: "#10b981",
        borderDownColor: "#ef4444",
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
        priceFormat: mainPriceFormat,
      });
      candleRef.current = s;
      areaRef.current = null;
      lineRef.current = null;
      mainSeries = s;
    }

    markersPluginRef.current = createSeriesMarkers(mainSeries, []);

    const volSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: "volume",
      priceFormat: { type: "volume" },
      priceLineVisible: false,
      lastValueVisible: false,
      visible: indicatorsRef.current.vol,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      borderVisible: false,
    });
    volumeRef.current = volSeries;

    const makeOverlayLine = (color: string, lineWidth: 1 | 2 = 1, lineStyle = LineStyle.Solid, visible = false) =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth,
        lineStyle,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        visible,
      });

    ema9Ref.current = makeOverlayLine("#f59e0b", 1, LineStyle.Solid, indicatorsRef.current.ema9);
    ema21Ref.current = makeOverlayLine("#38bdf8", 1, LineStyle.Solid, indicatorsRef.current.ema21);
    sma50Ref.current = makeOverlayLine("#c084fc", 1, LineStyle.Solid, indicatorsRef.current.sma50);
    bbUpperRef.current = makeOverlayLine("rgba(148, 163, 184, 0.65)", 1, LineStyle.Dashed, indicatorsRef.current.bb);
    bbMidRef.current = makeOverlayLine("rgba(148, 163, 184, 0.45)", 1, LineStyle.Dotted, indicatorsRef.current.bb);
    bbLowerRef.current = makeOverlayLine("rgba(148, 163, 184, 0.65)", 1, LineStyle.Dashed, indicatorsRef.current.bb);
    vwapRef.current = makeOverlayLine("#f472b6", 1, LineStyle.Solid, indicatorsRef.current.vwap);

    if (indicators.rsi) {
      const rsiSeries = chart.addSeries(
        LineSeries,
        {
          color: "#a78bfa",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          priceFormat: { type: "price", precision: 1, minMove: 0.1 },
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: 5, maxValue: 95 },
          }),
        },
        1
      );
      rsiSeries.createPriceLine({
        price: 70,
        color: "rgba(239, 68, 68, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "70",
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: "rgba(16, 185, 129, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "30",
      });
      rsiRef.current = rsiSeries;
      const panes = chart.panes();
      if (panes[1]) {
        panes[1].setHeight(92);
      }
    } else {
      rsiRef.current = null;
    }

    chartRef.current = chart;
    lastPointTimeRef.current = 0;
    firstPointTimeRef.current = 0;
    hydratedSeriesKeyRef.current = "";
    hydratedCountRef.current = 0;
    didFitRef.current = false;
    lastHydratedWasRichRef.current = false;
    activeCandleRef.current = null;
    lastCandleCloseRef.current = 0;

    chart.subscribeCrosshairMove((param) => {
      const box = crosshairOverlayRef.current;
      const defaultBox = defaultOverlayRef.current;

      // Update live ruler preview when Measure tool has an unlocked anchor
      if (
        activeToolRef.current === "measure" &&
        measureAnchorRef.current &&
        !measureLockedRef.current &&
        param.point &&
        param.logical !== undefined
      ) {
        const hoverPrice = mainSeries.coordinateToPrice(param.point.y);
        if (hoverPrice !== null && Number.isFinite(hoverPrice) && hoverPrice > 0) {
          setMeasureCurrent({
            time: typeof param.time === "number" ? param.time : measureAnchorRef.current.time,
            price: hoverPrice,
            logical: Number(param.logical),
          });
        }
      }

      if (!box) return;
      const datum = param.time ? param.seriesData.get(mainSeries) : undefined;
      box.replaceChildren();
      if (!datum) {
        box.style.display = "none";
        if (defaultBox) defaultBox.style.display = "";
        return;
      }

      const appendMetric = (label: string, valueText: string, color?: string) => {
        const span = document.createElement("span");
        span.className = "chart-legend-item";
        if (label) {
          const lbl = document.createElement("span");
          lbl.className = "chart-legend-lbl";
          lbl.textContent = label;
          span.appendChild(lbl);
        }
        const bold = document.createElement("b");
        if (color) bold.style.color = color;
        bold.textContent = valueText;
        span.appendChild(bold);
        box.appendChild(span);
      };

      const curMarket = marketRef.current;
      const barTimeSec = typeof param.time === "number" ? param.time : 0;
      const volDatum = volumeRef.current && param.time ? param.seriesData.get(volumeRef.current) : undefined;
      const indVals = barTimeSec > 0 ? indicatorLookupRef.current.get(barTimeSec) : undefined;
      const activeInd = indicatorsRef.current;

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
        const chgPct = datum.open > 0 ? ((datum.close - datum.open) / datum.open) * 100 : 0;
        const ampPct = datum.low > 0 ? ((datum.high - datum.low) / datum.low) * 100 : 0;
        appendMetric("O", formatMarketPriceNum(datum.open, curMarket), cls);
        appendMetric("H", formatMarketPriceNum(datum.high, curMarket), cls);
        appendMetric("L", formatMarketPriceNum(datum.low, curMarket), cls);
        appendMetric("C", formatMarketPriceNum(datum.close, curMarket), cls);
        appendMetric("Δ", `${chgPct >= 0 ? "+" : ""}${chgPct.toFixed(2)}% (${ampPct.toFixed(2)}%)`, cls);
      } else if ("value" in datum && typeof datum.value === "number") {
        appendMetric("Price", formatMarketPriceNum(datum.value, curMarket));
      } else {
        box.style.display = "none";
        if (defaultBox) defaultBox.style.display = "";
        return;
      }

      if (volDatum && "value" in volDatum && typeof volDatum.value === "number" && volDatum.value > 0) {
        appendMetric("Vol", formatVolumeCompact(volDatum.value));
      }
      if (activeInd.ema9 && indVals?.ema9 !== undefined) {
        appendMetric("EMA9", formatMarketPriceNum(indVals.ema9, curMarket), "#f59e0b");
      }
      if (activeInd.ema21 && indVals?.ema21 !== undefined) {
        appendMetric("EMA21", formatMarketPriceNum(indVals.ema21, curMarket), "#38bdf8");
      }
      if (activeInd.sma50 && indVals?.sma50 !== undefined) {
        appendMetric("SMA50", formatMarketPriceNum(indVals.sma50, curMarket), "#c084fc");
      }
      if (activeInd.vwap && indVals?.vwap !== undefined) {
        appendMetric("VWAP", formatMarketPriceNum(indVals.vwap, curMarket), "#f472b6");
      }
      if (activeInd.rsi && indVals?.rsi !== undefined) {
        appendMetric("RSI", indVals.rsi.toFixed(1), "#a78bfa");
      }

      box.style.display = "";
      if (defaultBox) defaultBox.style.display = "none";
    });

    chart.subscribeClick((param) => {
      if (!param.point) return;
      if (param.paneIndex !== undefined && param.paneIndex !== 0) return;
      const clickedPrice = mainSeries.coordinateToPrice(param.point.y);
      if (clickedPrice === null || !Number.isFinite(clickedPrice) || clickedPrice <= 0) return;

      const tool = activeToolRef.current;
      const shiftClicked = Boolean(param.sourceEvent?.shiftKey);

      if (tool === "limit" || (tool === "cursor" && shiftClicked)) {
        onSelectPriceRef.current?.(clickedPrice);
        if (tool === "limit") setActiveTool("cursor");
        return;
      }

      if (tool === "hline") {
        setHLines((prev) => [...prev.slice(-9), clickedPrice]);
        setActiveTool("cursor");
        return;
      }

      if (tool === "measure") {
        const pt: MeasurePoint = {
          time:
            typeof param.time === "number"
              ? param.time
              : latestTickRef.current?.timestamp ?? Math.floor(Date.now() / 1000),
          price: clickedPrice,
          logical: param.logical !== undefined ? Number(param.logical) : 0,
        };
        if (!measureAnchorRef.current || measureLockedRef.current) {
          setMeasureAnchor(pt);
          setMeasureCurrent(pt);
          setMeasureLocked(false);
        } else {
          setMeasureCurrent(pt);
          setMeasureLocked(true);
        }
      }
    });

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
          height: Math.max(400, containerRef.current.clientHeight || 440),
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      if (markersPluginRef.current) {
        try {
          markersPluginRef.current.detach();
        } catch {
          // ignore
        }
        markersPluginRef.current = null;
      }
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
      lineRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      ema9Ref.current = null;
      ema21Ref.current = null;
      sma50Ref.current = null;
      bbUpperRef.current = null;
      bbMidRef.current = null;
      bbLowerRef.current = null;
      vwapRef.current = null;
      rsiRef.current = null;
      entryLineRef.current = null;
      liqLineRef.current = null;
      softLiqLineRef.current = null;
      previewTpLineRef.current = null;
      previewSlLineRef.current = null;
      bidLineRef.current = null;
      askLineRef.current = null;
      orderLinesRef.current = [];
      userHLinesRef.current = [];
      lastPointTimeRef.current = 0;
      firstPointTimeRef.current = 0;
      hydratedSeriesKeyRef.current = "";
      hydratedCountRef.current = 0;
      didFitRef.current = false;
      lastHydratedWasRichRef.current = false;
      activeCandleRef.current = null;
      lastCandleCloseRef.current = 0;
    };
    // Note: toggling overlay indicators/scaleMode updates in-place without recreating chart
  }, [marketID, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // Apply price scale mode & main-series formatter reactively without flicker
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const modeEnum =
      scaleMode === "log"
        ? PriceScaleMode.Logarithmic
        : scaleMode === "pct"
          ? PriceScaleMode.Percentage
          : PriceScaleMode.Normal;
    chart.priceScale("right").applyOptions({
      mode: modeEnum,
      autoScale: true,
    });
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (mainSeries) {
      mainSeries.applyOptions({
        priceFormat:
          scaleMode === "pct"
            ? { type: "price", precision: 2, minMove: 0.01 }
            : {
                type: "custom",
                minMove,
                formatter: (p: number) => formatMarketPriceNum(p, marketRef.current),
              },
      });
    }
  }, [scaleMode, marketID, style, indicators.rsi, minMove]);

  // Hydrate primary series (Candles / Hollow / Heikin / Area / Line) + Volume
  const sourceSig =
    candles.length >= 10
      ? `idx:${candles.length}`
      : historyState.key === histKey && historyState.bars.length > 0
        ? `ext:${historyState.bars.length}:${historyState.source}`
        : "bolt";

  useEffect(() => {
    const baseKey = `${marketID}|${style}|${bucketSec}|${priceDigits}|${minMove}|${ratio ? 1 : 0}|${sourceSig}`;
    const firstT = displayBars[0]?.time ?? 0;
    const needHydrate =
      hydratedSeriesKeyRef.current !== baseKey ||
      hydratedCountRef.current === 0 ||
      lastPointTimeRef.current === 0 ||
      (firstPointTimeRef.current > 0 && firstT > 0 && firstT < firstPointTimeRef.current);

    if (!needHydrate) return;

    if (style === "area" && areaRef.current) {
      const pts =
        bucketSec === 10 && continuousTicks.length > 0
          ? continuousTicks
              .filter((tk) => tk.price > 0 && tk.time > 0)
              .map((tk) => ({ time: tk.time as UTCTimestamp, value: tk.price }))
          : displayBars.map((b) => ({ time: b.time as UTCTimestamp, value: b.close }));

      const dedup = Array.from(new Map(pts.map((p) => [Number(p.time), p])).values()).sort(
        (a, b) => Number(a.time) - Number(b.time)
      );
      if (dedup.length > 0) {
        areaRef.current.setData(dedup);
        hydratedSeriesKeyRef.current = baseKey;
        hydratedCountRef.current = dedup.length;
        firstPointTimeRef.current = Number(dedup[0].time);
        lastPointTimeRef.current = Number(dedup[dedup.length - 1].time);
      }
    } else if (style === "line" && lineRef.current && displayBars.length > 0) {
      const pts = displayBars.map((b) => ({ time: b.time as UTCTimestamp, value: b.close }));
      lineRef.current.setData(pts);
      hydratedSeriesKeyRef.current = baseKey;
      hydratedCountRef.current = pts.length;
      firstPointTimeRef.current = Number(pts[0].time);
      lastPointTimeRef.current = Number(pts[pts.length - 1].time);
    } else if (isCandleSeriesStyle(style) && candleRef.current && displayBars.length > 0) {
      const data = displayBars.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      candleRef.current.setData(data);
      hydratedSeriesKeyRef.current = baseKey;
      hydratedCountRef.current = data.length;
      firstPointTimeRef.current = displayBars[0].time;
      const last = displayBars[displayBars.length - 1];
      lastPointTimeRef.current = last.time;
      activeCandleRef.current = { ...last };
      lastCandleCloseRef.current = last.close;
    }

    if (volumeRef.current && rawBars.length > 0) {
      volumeRef.current.setData(
        rawBars.map((b) => ({
          time: b.time as UTCTimestamp,
          value: b.volume ?? 0,
          color: b.close >= b.open ? "rgba(16, 185, 129, 0.34)" : "rgba(239, 68, 68, 0.34)",
        }))
      );
    }

    const isRichHistory = hydratedCountRef.current >= 20;
    if ((!didFitRef.current || (!lastHydratedWasRichRef.current && isRichHistory)) && chartRef.current && hydratedCountRef.current > 0) {
      const len = hydratedCountRef.current;
      chartRef.current.timeScale().applyOptions({ barSpacing: 7, rightOffset: 6 });
      if (len > 95) {
        chartRef.current.timeScale().setVisibleLogicalRange({
          from: len - 95,
          to: len + 6,
        });
      } else {
        chartRef.current.timeScale().fitContent();
      }
      didFitRef.current = true;
      lastHydratedWasRichRef.current = isRichHistory;
    }
  }, [marketID, style, bucketSec, priceDigits, minMove, ratio, sourceSig, displayBars, rawBars, continuousTicks]);

  // Update all technical indicator overlay series in-place without flickering
  useEffect(() => {
    const toSeriesPts = (arr: Array<{ time: number; value: number }>) =>
      arr.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));

    volumeRef.current?.applyOptions({ visible: indicators.vol });

    if (ema9Ref.current) {
      ema9Ref.current.applyOptions({ visible: indicators.ema9 });
      if (indicators.ema9) ema9Ref.current.setData(toSeriesPts(indicatorData.ema9));
    }
    if (ema21Ref.current) {
      ema21Ref.current.applyOptions({ visible: indicators.ema21 });
      if (indicators.ema21) ema21Ref.current.setData(toSeriesPts(indicatorData.ema21));
    }
    if (sma50Ref.current) {
      sma50Ref.current.applyOptions({ visible: indicators.sma50 });
      if (indicators.sma50) sma50Ref.current.setData(toSeriesPts(indicatorData.sma50));
    }
    if (bbUpperRef.current && bbMidRef.current && bbLowerRef.current) {
      bbUpperRef.current.applyOptions({ visible: indicators.bb });
      bbMidRef.current.applyOptions({ visible: indicators.bb });
      bbLowerRef.current.applyOptions({ visible: indicators.bb });
      if (indicators.bb) {
        bbUpperRef.current.setData(toSeriesPts(indicatorData.bb.upper));
        bbMidRef.current.setData(toSeriesPts(indicatorData.bb.middle));
        bbLowerRef.current.setData(toSeriesPts(indicatorData.bb.lower));
      }
    }
    if (vwapRef.current) {
      vwapRef.current.applyOptions({ visible: indicators.vwap });
      if (indicators.vwap) vwapRef.current.setData(toSeriesPts(indicatorData.vwap));
    }
    if (rsiRef.current && indicators.rsi) {
      rsiRef.current.setData(toSeriesPts(indicatorData.rsi));
    }
  }, [indicators, indicatorData, style, marketID]);

  // Stream incremental live tick update (AstroOracle Bolt SSE)
  useEffect(() => {
    if (!latestTick || latestTick.mark_price <= 0) return;
    const price = latestTick.mark_price / 1e8;

    if (style === "area" && areaRef.current) {
      const pointTime = bucketSec === 10 ? latestTick.timestamp : Math.floor(latestTick.timestamp / bucketSec) * bucketSec;
      const t = Math.max(pointTime, lastPointTimeRef.current);
      if (t > 0) {
        lastPointTimeRef.current = t;
        areaRef.current.update({ time: t as UTCTimestamp, value: price });
      }
    } else if (style === "line" && lineRef.current) {
      const barTime = Math.floor(latestTick.timestamp / bucketSec) * bucketSec;
      const t = Math.max(barTime, lastPointTimeRef.current);
      if (t > 0) {
        lastPointTimeRef.current = t;
        lineRef.current.update({ time: t as UTCTimestamp, value: price });
      }
    } else if (isCandleSeriesStyle(style) && candleRef.current) {
      const barTime = Math.floor(latestTick.timestamp / bucketSec) * bucketSec;
      if (lastPointTimeRef.current > 0 && barTime < lastPointTimeRef.current) {
        return;
      }
      if (barTime > lastPointTimeRef.current) {
        const openPrice = lastCandleCloseRef.current > 0 ? lastCandleCloseRef.current : price;
        const rawBar: CandleBar = {
          time: barTime,
          open: openPrice,
          high: Math.max(openPrice, price),
          low: Math.min(openPrice, price),
          close: price,
        };
        const renderBar =
          style === "heikin" && activeCandleRef.current
            ? (() => {
                const haOpen = (activeCandleRef.current.open + activeCandleRef.current.close) / 2;
                const haClose = (rawBar.open + rawBar.high + rawBar.low + rawBar.close) / 4;
                return {
                  time: barTime,
                  open: haOpen,
                  high: Math.max(rawBar.high, haOpen, haClose),
                  low: Math.min(rawBar.low, haOpen, haClose),
                  close: haClose,
                };
              })()
            : rawBar;
        lastPointTimeRef.current = barTime;
        activeCandleRef.current = renderBar;
        lastCandleCloseRef.current = price;
        candleRef.current.update({
          time: barTime as UTCTimestamp,
          open: renderBar.open,
          high: renderBar.high,
          low: renderBar.low,
          close: renderBar.close,
        });
      } else {
        const prev = activeCandleRef.current ?? {
          time: barTime,
          open: price,
          high: price,
          low: price,
          close: price,
        };
        const merged: CandleBar =
          style === "heikin"
            ? (() => {
                const haClose = (prev.open + Math.max(prev.high, price) + Math.min(prev.low, price) + price) / 4;
                return {
                  time: barTime,
                  open: prev.open,
                  high: Math.max(prev.high, price, haClose),
                  low: Math.min(prev.low, price, haClose),
                  close: haClose,
                };
              })()
            : {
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
  }, [latestTick, style, bucketSec]);

  // Open position lines (Entry with live floating PnL + Soft Liq + Est. Liq)
  useEffect(() => {
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (!mainSeries) return;

    const clearLine = (ref: { current: IPriceLine | null }) => {
      if (ref.current) {
        try {
          mainSeries.removePriceLine(ref.current);
        } catch {
          // already removed
        }
        ref.current = null;
      }
    };

    clearLine(entryLineRef);
    clearLine(liqLineRef);
    clearLine(softLiqLineRef);

    if (!overlays.position || !openPosition || openPosition.entry_price <= 0) return;

    const entryPrice = openPosition.entry_price / 1e8;
    const markPrice = latestTickRef.current?.mark_price ? latestTickRef.current.mark_price / 1e8 : entryPrice;
    entryLineRef.current = mainSeries.createPriceLine({
      price: entryPrice,
      color: openPosition.side === "LONG" ? "#10b981" : "#ef4444",
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: computeLivePositionPnlText(openPosition, markPrice),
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
        softLiqLineRef.current = mainSeries.createPriceLine({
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
        liqLineRef.current = mainSeries.createPriceLine({
          price: liq,
          color: "#f59e0b",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "EST. LIQ",
        });
      }
    }
  }, [overlays.position, openPosition, market, vault, gnotTick, marketID, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // Keep open position Entry label PnL live without recreating price lines
  useEffect(() => {
    if (!entryLineRef.current || !openPosition || !latestTick?.mark_price) return;
    entryLineRef.current.applyOptions({
      title: computeLivePositionPnlText(openPosition, latestTick.mark_price / 1e8),
    });
  }, [latestTick?.mark_price, openPosition]);

  // Active conditional order lines (LIMIT / TP / SL)
  useEffect(() => {
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (!mainSeries) return;
    for (const ln of orderLinesRef.current) {
      try {
        mainSeries.removePriceLine(ln);
      } catch {
        // ignore
      }
    }
    orderLinesRef.current = [];
    if (!overlays.orders || !pendingOrders?.length) return;

    const matching = pendingOrders
      .filter(
        (o) =>
          o.market_id === marketID &&
          o.trigger_price > 0 &&
          (!account || o.trader.toLowerCase() === account.toLowerCase())
      )
      .slice(0, 8);

    for (const ord of matching) {
      const price = ord.trigger_price / 1e8;
      const color =
        ord.order_type === "TP" ? "#10b981" : ord.order_type === "SL" ? "#ef4444" : "#38bdf8";
      orderLinesRef.current.push(
        mainSeries.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${ord.order_type} ${ord.side}`,
        })
      );
    }
  }, [overlays.orders, pendingOrders, marketID, account, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // Oracle Bid / Ask spread hairlines
  useEffect(() => {
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (!mainSeries) return;
    const clear = (ref: { current: IPriceLine | null }) => {
      if (ref.current) {
        try {
          mainSeries.removePriceLine(ref.current);
        } catch {
          // ignore
        }
        ref.current = null;
      }
    };
    if (!overlays.bidAsk || !latestTick || latestTick.bid_price <= 0 || latestTick.ask_price <= 0) {
      clear(bidLineRef);
      clear(askLineRef);
      return;
    }
    const bid = latestTick.bid_price / 1e8;
    const ask = latestTick.ask_price / 1e8;
    if (bidLineRef.current) {
      bidLineRef.current.applyOptions({ price: bid });
    } else {
      bidLineRef.current = mainSeries.createPriceLine({
        price: bid,
        color: "rgba(16, 185, 129, 0.55)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: "BID",
      });
    }
    if (askLineRef.current) {
      askLineRef.current.applyOptions({ price: ask });
    } else {
      askLineRef.current = mainSeries.createPriceLine({
        price: ask,
        color: "rgba(239, 68, 68, 0.55)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: "ASK",
      });
    }
  }, [overlays.bidAsk, latestTick, marketID, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // Flash Target TP / SL preview lines
  useEffect(() => {
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (!mainSeries) return;
    const clear = (ref: { current: IPriceLine | null }) => {
      if (ref.current) {
        try {
          mainSeries.removePriceLine(ref.current);
        } catch {
          // ignore
        }
        ref.current = null;
      }
    };
    clear(previewTpLineRef);
    clear(previewSlLineRef);
    if (!flashPreview) return;

    if (flashPreview.tpPrice > 0) {
      previewTpLineRef.current = mainSeries.createPriceLine({
        price: flashPreview.tpPrice,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: `TARGET +${flashPreview.tpRoiPct}%`,
      });
    }
    if (flashPreview.slPrice > 0) {
      previewSlLineRef.current = mainSeries.createPriceLine({
        price: flashPreview.slPrice,
        color: "#ef4444",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: `STOP -${flashPreview.slRoiPct}%`,
      });
    }
  }, [flashPreview, marketID, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // User-drawn horizontal S/R price levels
  useEffect(() => {
    const mainSeries = candleRef.current ?? areaRef.current ?? lineRef.current;
    if (!mainSeries) return;
    for (const ln of userHLinesRef.current) {
      try {
        mainSeries.removePriceLine(ln);
      } catch {
        // ignore
      }
    }
    userHLinesRef.current = [];
    for (const price of hLines) {
      userHLinesRef.current.push(
        mainSeries.createPriceLine({
          price,
          color: "#eab308",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "LEVEL",
        })
      );
    }
  }, [hLines, marketID, style, indicators.rsi, priceDigits, minMove, ratio, bucketSec]);

  // Recent trade fill markers
  useEffect(() => {
    const plugin = markersPluginRef.current;
    if (!plugin) return;
    if (!overlays.trades || !recentTrades?.length || displayBars.length === 0) {
      plugin.setMarkers([]);
      return;
    }
    const minT = displayBars[0].time;
    const maxT = displayBars[displayBars.length - 1].time + bucketSec;
    const relevant = recentTrades
      .filter((t) => t.market_id === marketID && t.timestamp >= minT && t.timestamp <= maxT)
      .slice(-24);

    if (!relevant.length) {
      plugin.setMarkers([]);
      return;
    }

    const barTimes = displayBars.map((b) => b.time);
    const snapToBarTime = (ts: number) => {
      const bucketed = Math.floor(ts / bucketSec) * bucketSec;
      let best = barTimes[0];
      let bestDist = Math.abs(best - bucketed);
      for (let i = 1; i < barTimes.length; i++) {
        const d = Math.abs(barTimes[i] - bucketed);
        if (d < bestDist) {
          best = barTimes[i];
          bestDist = d;
        }
      }
      return best;
    };

    const markers: SeriesMarker<Time>[] = relevant
      .map((t) => {
        const isBuy = (t.side === "LONG" && !t.reduce_only) || (t.side === "SHORT" && t.reduce_only);
        return {
          time: snapToBarTime(t.timestamp) as UTCTimestamp,
          position: (isBuy ? "belowBar" : "aboveBar") as "belowBar" | "aboveBar",
          color: isBuy ? "#10b981" : "#ef4444",
          shape: (isBuy ? "arrowUp" : "arrowDown") as "arrowUp" | "arrowDown",
          text: isBuy ? "B" : "S",
        };
      })
      .sort((a, b) => Number(a.time) - Number(b.time));

    plugin.setMarkers(markers);
  }, [overlays.trades, recentTrades, displayBars, bucketSec, marketID, style, indicators.rsi]);

  const handleFit = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().applyOptions({ barSpacing: 7, rightOffset: 6 });
    if (displayBars.length > 95) {
      chart.timeScale().setVisibleLogicalRange({
        from: displayBars.length - 95,
        to: displayBars.length + 6,
      });
    } else {
      chart.timeScale().fitContent();
    }
  };

  const handleScreenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot(true, false);
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `astroperp-${marketID.toLowerCase()}-${RESOLUTION_BY_SEC[bucketSec]}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // Ignore screenshot export failure
    }
  };

  const toggleIndicator = (key: keyof IndicatorPrefs) => {
    setPrefs((prev) => ({
      ...prev,
      indicators: { ...prev.indicators, [key]: !prev.indicators[key] },
    }));
  };

  const toggleOverlay = (key: keyof OverlayPrefs) => {
    setPrefs((prev) => ({
      ...prev,
      overlays: { ...prev.overlays, [key]: !prev.overlays[key] },
    }));
  };

  const activeIndicatorCount = Object.values(indicators).filter(Boolean).length;
  const activeStyleLabel = STYLE_OPTIONS.find((s) => s.id === style)?.label ?? "Candles";
  const lastRawBar = rawBars[rawBars.length - 1];
  const lastIndicator = lastRawBar ? indicatorData.lookup.get(lastRawBar.time) : undefined;
  const liveMark = latestTick?.mark_price ? latestTick.mark_price / 1e8 : lastRawBar?.close ?? 0;
  const spreadBps =
    latestTick && latestTick.mark_price > 0 && latestTick.ask_price > latestTick.bid_price
      ? (((latestTick.ask_price - latestTick.bid_price) / latestTick.mark_price) * 10000).toFixed(1)
      : null;

  const barChgPct =
    lastRawBar && lastRawBar.open > 0 ? ((liveMark - lastRawBar.open) / lastRawBar.open) * 100 : 0;

  const measureDelta =
    measureAnchor && measureCurrent && measureAnchor.price > 0
      ? {
          priceDiff: measureCurrent.price - measureAnchor.price,
          pct: ((measureCurrent.price - measureAnchor.price) / measureAnchor.price) * 100,
          bars: Math.abs(Math.round(measureCurrent.logical - measureAnchor.logical)),
          timeSpan: formatDurationSpan(measureCurrent.time - measureAnchor.time),
        }
      : null;

  const cursorClass =
    activeTool === "hline" || activeTool === "measure" || activeTool === "limit"
      ? "chart-canvas has-cross-tool"
      : "chart-canvas";

  return (
    <section
      ref={paneRef}
      className={`pane chart-pane ${isFullscreen ? "is-fullscreen" : ""}`}
      style={!isFullscreen && paneHeightPx > 0 ? { height: paneHeightPx, flex: "none" } : undefined}
      aria-label="Interactive Perpetuals Price Chart"
    >
      <div ref={toolbarRef} className="pane-bar chart-toolbar is-single-row">
        <div className="chart-toolbar-group">
          <div className="chip-group" role="group" aria-label="Chart timeframe">
            {BUCKET_OPTIONS.map(([sec, lbl]) => (
              <button
                key={sec}
                type="button"
                className={`chip-btn ${bucketSec === sec ? "active" : ""}`}
                onClick={() => {
                  setPrefs((prev) => ({ ...prev, bucketSec: sec }));
                  onResolutionChange?.(RESOLUTION_BY_SEC[sec]);
                }}
                title={`${lbl} interval`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Chart Style Menu */}
          <div className="chart-menu-wrap">
            <button
              type="button"
              className={`chart-tool-btn ${openMenu === "style" ? "active" : ""}`}
              onClick={() => setOpenMenu((menu) => (menu === "style" ? null : "style"))}
              title="Chart style"
            >
              <BarChart2 size={12} />
              <span>{activeStyleLabel}</span>
              <ChevronDown size={11} />
            </button>
            {openMenu === "style" && (
              <div className="chart-popover" role="menu">
                {STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`chart-popover-item ${style === opt.id ? "selected" : ""}`}
                    onClick={() => {
                      setPrefs((prev) => ({ ...prev, style: opt.id }));
                      setOpenMenu(null);
                    }}
                  >
                    <span>{opt.label}</span>
                    {style === opt.id && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Indicators Menu */}
          <div className="chart-menu-wrap">
            <button
              type="button"
              className={`chart-tool-btn ${openMenu === "indicators" || activeIndicatorCount > 0 ? "has-count" : ""} ${openMenu === "indicators" ? "active" : ""}`}
              onClick={() => setOpenMenu((menu) => (menu === "indicators" ? null : "indicators"))}
              title={mt.chartIndicators}
            >
              <Activity size={12} />
              <span>{mt.chartIndicators}</span>
              {activeIndicatorCount > 0 && <span className="chart-count-pill">{activeIndicatorCount}</span>}
            </button>
            {openMenu === "indicators" && (
              <div className="chart-popover" role="menu">
                {(
                  [
                    { key: "vol", label: "Volume", color: "#10b981" },
                    { key: "ema9", label: "EMA 9", color: "#f59e0b" },
                    { key: "ema21", label: "EMA 21", color: "#38bdf8" },
                    { key: "sma50", label: "SMA 50", color: "#c084fc" },
                    { key: "bb", label: "Bollinger (20, 2)", color: "#94a3b8" },
                    { key: "vwap", label: "VWAP (Session)", color: "#f472b6" },
                    { key: "rsi", label: "RSI (14) Sub-Pane", color: "#a78bfa" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`chart-popover-item ${indicators[item.key] ? "selected" : ""}`}
                    onClick={() => toggleIndicator(item.key)}
                  >
                    <span className="chart-popover-label">
                      <span className="chart-dot" style={{ background: item.color }} />
                      {item.label}
                    </span>
                    {indicators[item.key] && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Overlays Menu */}
          <div className="chart-menu-wrap">
            <button
              type="button"
              className={`chart-tool-btn ${openMenu === "overlays" ? "active" : ""}`}
              onClick={() => setOpenMenu((menu) => (menu === "overlays" ? null : "overlays"))}
              title={mt.chartOverlays}
            >
              <Layers size={12} />
              <span>{mt.chartOverlays}</span>
            </button>
            {openMenu === "overlays" && (
              <div className="chart-popover" role="menu">
                {(
                  [
                    { key: "position", label: "Position Entry & Liq" },
                    { key: "orders", label: "Pending Limit / TP / SL" },
                    { key: "trades", label: "Recent Trade Markers" },
                    { key: "bidAsk", label: "Oracle Bid / Ask Spread" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`chart-popover-item ${overlays[item.key] ? "selected" : ""}`}
                    onClick={() => toggleOverlay(item.key)}
                  >
                    <span>{item.label}</span>
                    {overlays[item.key] && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="chart-toolbar-group chart-toolbar-right">
          {/* Scale Controls */}
          <div className="chip-group" role="group" aria-label="Price scale mode">
            <button
              type="button"
              className={`chip-btn ${scaleMode === "log" ? "active" : ""}`}
              onClick={() =>
                setPrefs((p) => ({ ...p, scaleMode: p.scaleMode === "log" ? "normal" : "log" }))
              }
              title="Toggle Logarithmic price scale"
            >
              Log
            </button>
            <button
              type="button"
              className={`chip-btn ${scaleMode === "pct" ? "active" : ""}`}
              onClick={() =>
                setPrefs((p) => ({ ...p, scaleMode: p.scaleMode === "pct" ? "normal" : "pct" }))
              }
              title="Toggle Percentage scale"
            >
              %
            </button>
            <button type="button" className="chip-btn" onClick={handleFit} title="Reset zoom & fit recent candles">
              <RotateCcw size={11} style={{ marginRight: 3, verticalAlign: -1 }} />
              Fit
            </button>
          </div>

          <button type="button" className="chart-icon-btn" onClick={handleScreenshot} title="Export PNG snapshot">
            <Camera size={12} />
          </button>
          <button
            type="button"
            className="chart-icon-btn"
            onClick={() => setIsFullscreen((f) => !f)}
            title={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen chart"}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
          {onToggleDepth && (
            <button
              type="button"
              className={`chart-icon-btn ${!depthCollapsed ? "active" : ""}`}
              onClick={onToggleDepth}
              title={depthCollapsed ? mt.showDepth : mt.hideDepth}
              aria-label={depthCollapsed ? mt.showDepth : mt.hideDepth}
            >
              {depthCollapsed ? <PanelRightOpen size={12} /> : <PanelRightClose size={12} />}
            </button>
          )}

          <span className="chart-countdown" title="Time remaining in active candle">
            <span className="chart-live-dot" />
            {formatCountdown(countdownSec)}
          </span>
        </div>
      </div>

      {/* TradingView-Style Left Tool Rail + Interactive Canvas */}
      <div className="chart-stage">
        <div className="chart-left-rail" role="toolbar" aria-label="Chart drawing and order tools">
          <button
            type="button"
            className={`chart-rail-btn ${activeTool === "cursor" ? "active" : ""}`}
            onClick={() => setActiveTool("cursor")}
            title="Crosshair Cursor"
          >
            <MousePointer2 size={13} />
          </button>
          <button
            type="button"
            className={`chart-rail-btn ${activeTool === "hline" ? "active" : ""}`}
            onClick={() => setActiveTool((t) => (t === "hline" ? "cursor" : "hline"))}
            title="Draw Horizontal Price Level (click chart)"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className={`chart-rail-btn ${activeTool === "measure" ? "active" : ""}`}
            onClick={() => {
              setMeasureAnchor(null);
              setMeasureCurrent(null);
              setMeasureLocked(false);
              setActiveTool((t) => (t === "measure" ? "cursor" : "measure"));
            }}
            title="Measure price % and time span (click two points)"
          >
            <Ruler size={13} />
          </button>
          {onSelectPrice && (
            <button
              type="button"
              className={`chart-rail-btn ${activeTool === "limit" ? "active" : ""}`}
              onClick={() => setActiveTool((t) => (t === "limit" ? "cursor" : "limit"))}
              title="Click chart to fill Limit Trigger Price (or Shift+Click anytime)"
            >
              <Target size={13} />
            </button>
          )}
          {hLines.length > 0 && (
            <button
              type="button"
              className="chart-rail-btn"
              onClick={() => setHLines([])}
              title={`Clear ${hLines.length} drawn price level(s)`}
            >
              <Trash2 size={12} />
              <span className="chart-rail-badge">{hLines.length}</span>
            </button>
          )}
        </div>

        <div className="chart-body">
        <div ref={defaultOverlayRef} className="chart-ohlc-overlay chart-legend-stack">
          <div className="chart-legend-row">
            <span className="chart-legend-symbol">
              {marketID} · {RESOLUTION_BY_SEC[bucketSec]}
            </span>
            {lastRawBar ? (
              <>
                <span className="chart-legend-item">
                  <span className="chart-legend-lbl">O</span>
                  <b>{formatMarketPriceNum(lastRawBar.open, market)}</b>
                </span>
                <span className="chart-legend-item">
                  <span className="chart-legend-lbl">H</span>
                  <b>{formatMarketPriceNum(lastRawBar.high, market)}</b>
                </span>
                <span className="chart-legend-item">
                  <span className="chart-legend-lbl">L</span>
                  <b>{formatMarketPriceNum(lastRawBar.low, market)}</b>
                </span>
                <span className="chart-legend-item">
                  <span className="chart-legend-lbl">C</span>
                  <b style={{ color: barChgPct >= 0 ? "var(--long)" : "var(--short)" }}>
                    {formatMarketPriceNum(liveMark, market)}
                  </b>
                </span>
                <span
                  className="chart-legend-item"
                  style={{ color: barChgPct >= 0 ? "var(--long)" : "var(--short)" }}
                >
                  {barChgPct >= 0 ? "+" : ""}
                  {barChgPct.toFixed(2)}%
                </span>
                {lastRawBar.volume !== undefined && lastRawBar.volume > 0 && (
                  <span className="chart-legend-item">
                    <span className="chart-legend-lbl">Vol</span>
                    <b>{formatVolumeCompact(lastRawBar.volume)}</b>
                  </span>
                )}
              </>
            ) : (
              latestTick && (
                <span className="chart-legend-item">
                  <span className="chart-legend-lbl">Mark</span>
                  <b>{formatMarketPriceNum(latestTick.mark_price / 1e8, market)}</b>
                </span>
              )
            )}
            {spreadBps && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl">Sprd</span>
                <b>{spreadBps} bps</b>
              </span>
            )}
          </div>

          <div className="chart-legend-row chart-legend-sub">
            {indicators.ema9 && lastIndicator?.ema9 !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl" style={{ color: "#f59e0b" }}>EMA9</span>
                <b>{formatMarketPriceNum(lastIndicator.ema9, market)}</b>
              </span>
            )}
            {indicators.ema21 && lastIndicator?.ema21 !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl" style={{ color: "#38bdf8" }}>EMA21</span>
                <b>{formatMarketPriceNum(lastIndicator.ema21, market)}</b>
              </span>
            )}
            {indicators.sma50 && lastIndicator?.sma50 !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl" style={{ color: "#c084fc" }}>SMA50</span>
                <b>{formatMarketPriceNum(lastIndicator.sma50, market)}</b>
              </span>
            )}
            {indicators.bb && lastIndicator?.bbU !== undefined && lastIndicator?.bbL !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl">BB(20)</span>
                <b>
                  {formatMarketPriceNum(lastIndicator.bbU, market)} / {formatMarketPriceNum(lastIndicator.bbL, market)}
                </b>
              </span>
            )}
            {indicators.vwap && lastIndicator?.vwap !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl" style={{ color: "#f472b6" }}>VWAP</span>
                <b>{formatMarketPriceNum(lastIndicator.vwap, market)}</b>
              </span>
            )}
            {indicators.rsi && lastIndicator?.rsi !== undefined && (
              <span className="chart-legend-item">
                <span className="chart-legend-lbl" style={{ color: "#a78bfa" }}>RSI(14)</span>
                <b>{lastIndicator.rsi.toFixed(1)}</b>
              </span>
            )}
            <span className="chart-source-inline">{dataSourceLabel}</span>
            {ratio && market?.quote_feed_id && (
              <span className="v2-pill ratio" style={{ padding: "1px 6px", fontSize: 9 }}>
                {market.feed_id} ÷ {market.quote_feed_id}
              </span>
            )}
          </div>
        </div>

        <div
          ref={crosshairOverlayRef}
          className="chart-ohlc-overlay chart-legend-hover"
          style={{ display: "none" }}
        />

        {activeTool !== "cursor" && (
          <div className="chart-tool-banner">
            <Crosshair size={12} />
            <span>
              {activeTool === "hline"
                ? "Click chart to place horizontal S/R level (Esc to cancel)"
                : activeTool === "limit"
                  ? "Click price on chart to fill Limit Trigger Price (Esc to cancel)"
                  : measureAnchor
                    ? measureLocked
                      ? "Measurement locked — click anywhere to restart or Esc to clear"
                      : "Click second point on chart to lock measurement"
                    : "Click starting point on chart to measure % & bars"}
            </span>
          </div>
        )}

        {measureDelta && (
          <div className="chart-measure-card">
            <b style={{ color: measureDelta.priceDiff >= 0 ? "var(--long)" : "var(--short)" }}>
              {measureDelta.priceDiff >= 0 ? "+" : ""}
              {formatMarketPriceNum(measureDelta.priceDiff, market)} ({measureDelta.pct >= 0 ? "+" : ""}
              {measureDelta.pct.toFixed(2)}%)
            </b>
            <span>
              {measureDelta.bars} bars · {measureDelta.timeSpan}
            </span>
          </div>
        )}

        {historyState.loading && rawBars.length < 5 && (
          <div className="chart-loading-pill">Loading {marketID} {RESOLUTION_BY_SEC[bucketSec]} OHLCV...</div>
        )}

        <div ref={containerRef} className={cursorClass} />
      </div>
      </div>
    </section>
  );
}
