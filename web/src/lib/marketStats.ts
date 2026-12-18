import { fetchMarketHistory } from "./marketHistory";
import type { MarketInfo } from "../types/perp";

export interface Market24hStats {
  change24hPct: number;
  high24h: number;
  low24h: number;
  sparkline: number[];
  source: string;
}

const FAV_STORAGE_KEY = "astroperp:favMarkets:v1";

export function loadFavoriteMarkets(): string[] {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown[];
    if (!Array.isArray(arr)) return [];
    return arr.filter((x): x is string => typeof x === "string" && x.length > 0);
  } catch {
    return [];
  }
}

export function toggleFavoriteMarket(marketId: string): string[] {
  const cur = loadFavoriteMarkets();
  const next = cur.includes(marketId) ? cur.filter((id) => id !== marketId) : [...cur, marketId];
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export async function fetchMarket24hStats(
  marketID: string,
  market?: MarketInfo
): Promise<Market24hStats | null> {
  const res = await fetchMarketHistory(marketID, "1h", market);
  if (!res.bars.length) return null;
  const recent = res.bars.slice(-24);
  const firstOpen = recent[0].open;
  const lastClose = recent[recent.length - 1].close;
  let high24h = recent[0].high;
  let low24h = recent[0].low;
  const sparkline: number[] = [];

  for (const bar of recent) {
    if (bar.high > high24h) high24h = bar.high;
    if (bar.low < low24h) low24h = bar.low;
    sparkline.push(bar.close);
  }

  const change24hPct = firstOpen > 0 ? ((lastClose - firstOpen) / firstOpen) * 100 : 0;
  return {
    change24hPct,
    high24h,
    low24h,
    sparkline,
    source: res.source,
  };
}

export async function fetchAllMarkets24hStats(
  markets: MarketInfo[]
): Promise<Record<string, Market24hStats>> {
  const entries = await Promise.allSettled(
    markets.map(async (m) => ({
      id: m.market_id,
      stats: await fetchMarket24hStats(m.market_id, m),
    }))
  );
  const out: Record<string, Market24hStats> = {};
  for (const item of entries) {
    if (item.status === "fulfilled" && item.value.stats) {
      out[item.value.id] = item.value.stats;
    }
  }
  return out;
}
