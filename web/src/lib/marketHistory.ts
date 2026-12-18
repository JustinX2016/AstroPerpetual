import { aggregateTicksToCandles, isRatioMarket } from "./perpMath";
import type { CandleBar, MarketInfo, TickPoint } from "../types/perp";

export type MarketHistoryInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export interface MarketHistoryResult {
  bars: CandleBar[];
  source: string;
}

const HISTORY_CACHE_TTL_MS = 45_000;
const historyCache = new Map<string, { fetchedAt: number; result: MarketHistoryResult }>();
const inFlightRequests = new Map<string, Promise<MarketHistoryResult>>();

const BINANCE_SPOT_SYMBOLS: Record<string, string> = {
  "BTC-USD": "BTCUSDT",
  "ETH-USD": "ETHUSDT",
  "ATOM-USD": "ATOMUSDT",
  "ETH-BTC": "ETHBTC",
};

const OKX_INST_IDS: Record<string, string> = {
  "BTC-USD": "BTC-USDT",
  "ETH-USD": "ETH-USDT",
  "ATOM-USD": "ATOM-USDT",
  "ETH-BTC": "ETH-BTC",
};

const OKX_BAR_BY_INTERVAL: Record<MarketHistoryInterval, string> = {
  "1m": "1m",
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1Dutc",
};

const COINBASE_PRODUCTS: Record<string, string> = {
  "BTC-USD": "BTC-USD",
  "ETH-USD": "ETH-USD",
  "ATOM-USD": "ATOM-USD",
  "ETH-BTC": "ETH-BTC",
};

const COINBASE_GRANULARITY: Partial<Record<MarketHistoryInterval, number>> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "1d": 86400,
};

const HTX_PERIOD_BY_INTERVAL: Record<MarketHistoryInterval, string> = {
  "1m": "1min",
  "5m": "5min",
  "15m": "15min",
  "1h": "60min",
  "4h": "4hour",
  "1d": "1day",
};

export function sanitizeBars(bars: CandleBar[]): CandleBar[] {
  const byTime = new Map<number, CandleBar>();
  for (const raw of bars) {
    const time = Math.floor(raw.time);
    const open = Number(raw.open);
    const close = Number(raw.close);
    let high = Number(raw.high);
    let low = Number(raw.low);
    const volume = raw.volume !== undefined && Number.isFinite(raw.volume) && raw.volume >= 0 ? raw.volume : 0;

    if (
      !Number.isFinite(time) ||
      time <= 0 ||
      !Number.isFinite(open) ||
      open <= 0 ||
      !Number.isFinite(close) ||
      close <= 0 ||
      !Number.isFinite(high) ||
      high <= 0 ||
      !Number.isFinite(low) ||
      low <= 0
    ) {
      continue;
    }
    const maxOC = Math.max(open, close);
    const minOC = Math.min(open, close);
    if (high < maxOC) high = maxOC;
    if (low > minOC) low = minOC;
    byTime.set(time, { time, open, high, low, close, volume });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

async function fetchBinanceKlines(symbol: string, interval: MarketHistoryInterval): Promise<CandleBar[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=280`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const rows = (await res.json()) as Array<[number, string, string, string, string, string]>;
  const parsed: CandleBar[] = rows.map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
  return sanitizeBars(parsed);
}

async function fetchOkxKlines(instId: string, interval: MarketHistoryInterval): Promise<CandleBar[]> {
  const bar = OKX_BAR_BY_INTERVAL[interval];
  const url = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=${encodeURIComponent(bar)}&limit=280`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`OKX HTTP ${res.status}`);
  const body = (await res.json()) as { data?: Array<[string, string, string, string, string, string]> };
  const parsed: CandleBar[] = (body.data ?? []).map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
  return sanitizeBars(parsed);
}

async function fetchCoinbaseKlines(product: string, interval: MarketHistoryInterval): Promise<CandleBar[]> {
  const gran = COINBASE_GRANULARITY[interval];
  if (!gran) throw new Error("Coinbase granularity unsupported");
  const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(product)}/candles?granularity=${gran}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Coinbase HTTP ${res.status}`);
  const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
  const parsed: CandleBar[] = rows.slice(0, 280).map((r) => ({
    time: Math.floor(Number(r[0])),
    low: Number(r[1]),
    high: Number(r[2]),
    open: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
  return sanitizeBars(parsed);
}

async function fetchHtxGnotKlines(interval: MarketHistoryInterval): Promise<CandleBar[]> {
  const period = HTX_PERIOD_BY_INTERVAL[interval];
  const url = `https://api.huobi.pro/market/history/kline?symbol=gnotusdt&period=${encodeURIComponent(period)}&size=280`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTX HTTP ${res.status}`);
  const body = (await res.json()) as {
    status?: string;
    data?: Array<{ id: number; open: number; high: number; low: number; close: number; amount?: number }>;
  };
  if (body.status !== "ok" || !body.data?.length) {
    throw new Error("HTX empty klines");
  }
  const parsed: CandleBar[] = body.data.map((r) => ({
    time: Math.floor(Number(r.id)),
    open: Number(r.open),
    high: Number(r.high),
    low: Number(r.low),
    close: Number(r.close),
    volume: Number(r.amount ?? 0),
  }));
  return sanitizeBars(parsed);
}

function synthesizeRatioBars(baseBars: CandleBar[], quoteBars: CandleBar[]): CandleBar[] {
  const quoteByTime = new Map<number, CandleBar>();
  for (const q of quoteBars) quoteByTime.set(q.time, q);
  const out: CandleBar[] = [];
  for (const b of baseBars) {
    const q = quoteByTime.get(b.time);
    if (!q || q.open <= 0 || q.close <= 0 || q.high <= 0 || q.low <= 0) continue;
    const open = b.open / q.open;
    const close = b.close / q.close;
    const maxOC = Math.max(open, close);
    const minOC = Math.min(open, close);
    const rawHigh = b.high / q.low;
    const rawLow = b.low / q.high;
    const high = Math.max(maxOC, b.high / Math.max(q.open, q.close), Math.min(rawHigh, maxOC * 1.15));
    const low = Math.min(minOC, b.low / Math.min(q.open, q.close), Math.max(rawLow, minOC * 0.85));
    out.push({
      time: b.time,
      open,
      high,
      low,
      close,
      volume: b.volume ?? 0,
    });
  }
  return sanitizeBars(out);
}

function feedIdToSpotMarket(feedID: string): string {
  return feedID.replace("/", "-").toUpperCase();
}

async function loadMarketHistoryUncached(
  marketID: string,
  interval: MarketHistoryInterval,
  market?: MarketInfo
): Promise<MarketHistoryResult> {
  const id = marketID.toUpperCase();

  if (id === "GNOT-USD") {
    try {
      const bars = await fetchHtxGnotKlines(interval);
      if (bars.length > 0) return { bars, source: "HTX OHLCV" };
    } catch {
      // Fall through cleanly
    }
    return { bars: [], source: "" };
  }

  if (id in BINANCE_SPOT_SYMBOLS) {
    try {
      const bars = await fetchBinanceKlines(BINANCE_SPOT_SYMBOLS[id], interval);
      if (bars.length > 0) return { bars, source: "Binance OHLCV" };
    } catch {
      // Fallback to OKX / Coinbase below
    }
    try {
      const bars = await fetchOkxKlines(OKX_INST_IDS[id], interval);
      if (bars.length > 0) return { bars, source: "OKX OHLCV" };
    } catch {
      // Fallback to Coinbase below
    }
    if (COINBASE_GRANULARITY[interval] && id in COINBASE_PRODUCTS) {
      try {
        const bars = await fetchCoinbaseKlines(COINBASE_PRODUCTS[id], interval);
        if (bars.length > 0) return { bars, source: "Coinbase OHLCV" };
      } catch {
        // Exhausted spot adapters
      }
    }
    return { bars: [], source: "" };
  }

  if (id === "GNOT-ATOM" || id === "BTC-GNOT" || (market && isRatioMarket(market) && market.quote_feed_id)) {
    const baseKey =
      id === "GNOT-ATOM"
        ? "GNOT-USD"
        : id === "BTC-GNOT"
          ? "BTC-USD"
          : feedIdToSpotMarket(market?.feed_id ?? "ETH/USD");
    const quoteKey =
      id === "GNOT-ATOM"
        ? "ATOM-USD"
        : id === "BTC-GNOT"
          ? "GNOT-USD"
          : feedIdToSpotMarket(market?.quote_feed_id ?? "BTC/USD");

    const [baseRes, quoteRes] = await Promise.all([
      fetchMarketHistory(baseKey, interval),
      fetchMarketHistory(quoteKey, interval),
    ]);
    if (baseRes.bars.length > 0 && quoteRes.bars.length > 0) {
      const bars = synthesizeRatioBars(baseRes.bars, quoteRes.bars);
      if (bars.length > 0) {
        return { bars, source: "Synthetic Ratio OHLCV" };
      }
    }
  }

  return { bars: [], source: "" };
}

export function getCachedMarketHistory(
  marketID: string,
  interval: MarketHistoryInterval
): MarketHistoryResult | null {
  const key = `${marketID.toUpperCase()}|${interval}`;
  const cached = historyCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS) {
    return cached.result;
  }
  return null;
}

export async function fetchMarketHistory(
  marketID: string,
  interval: MarketHistoryInterval,
  market?: MarketInfo
): Promise<MarketHistoryResult> {
  const key = `${marketID.toUpperCase()}|${interval}`;
  const cached = historyCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS) {
    return cached.result;
  }
  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise;
  }
  const promise = loadMarketHistoryUncached(marketID, interval, market)
    .then((result) => {
      if (result.bars.length > 0) {
        historyCache.set(key, { fetchedAt: Date.now(), result });
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });
  inFlightRequests.set(key, promise);
  return promise;
}

/**
 * Stitches historical OHLCV bars with real-time AstroOracle Bolt ticks for the active bucket
 * without rewriting prior completed candles.
 */
export function mergeHistoryWithTicks(
  historyBars: CandleBar[],
  ticks: TickPoint[],
  bucketSec: number
): CandleBar[] {
  const cleanHistory = sanitizeBars(historyBars);
  const tickBars = aggregateTicksToCandles(ticks, bucketSec);
  if (!cleanHistory.length) return sanitizeBars(tickBars);
  if (!tickBars.length) return cleanHistory;

  const byTime = new Map<number, CandleBar>();
  for (const bar of cleanHistory) {
    byTime.set(bar.time, bar);
  }
  const lastHistTime = cleanHistory[cleanHistory.length - 1].time;
  const lastHistClose = cleanHistory[cleanHistory.length - 1].close;

  for (const tb of tickBars) {
    if (tb.time < lastHistTime) {
      // Preserve deeper historical OHLCV candles strictly prior to the active trailing candle
      continue;
    }
    const existing = byTime.get(tb.time);
    if (existing) {
      byTime.set(tb.time, {
        time: tb.time,
        open: existing.open,
        high: Math.max(existing.high, tb.high),
        low: Math.min(existing.low, tb.low),
        close: tb.close,
        volume: existing.volume ?? 0,
      });
    } else {
      const open = lastHistClose > 0 ? lastHistClose : tb.open;
      byTime.set(tb.time, {
        time: tb.time,
        open,
        high: Math.max(open, tb.high),
        low: Math.min(open, tb.low),
        close: tb.close,
        volume: 0,
      });
    }
  }
  return sanitizeBars(Array.from(byTime.values()));
}
