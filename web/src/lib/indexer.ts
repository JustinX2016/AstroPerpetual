import type { CandleBar, LeaderboardEntry, NetworkConfig, TradeRecordInfo } from "../types/perp";

export interface IndexerResult<T> {
  ok: boolean;
  data: T;
}

export async function fetchIndexerCandlesWithStatus(
  net: NetworkConfig,
  marketID: string,
  resolution = "1m"
): Promise<IndexerResult<CandleBar[]>> {
  const base = (net.indexerUrl || "").trim().replace(/\/+$/, "");
  if (!base) return { ok: false, data: [] };
  try {
    const res = await fetch(
      `${base}/v1/candles/${encodeURIComponent(marketID)}?resolution=${encodeURIComponent(resolution)}&limit=300`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return { ok: false, data: [] };
    const data = (await res.json()) as {
      candles?: Array<{ time: number; open: number; high: number; low: number; close: number }>;
    };
    return {
      ok: true,
      data: (data.candles ?? []).map((c) => ({
        time: c.time,
        open: c.open / 1e8,
        high: c.high / 1e8,
        low: c.low / 1e8,
        close: c.close / 1e8,
      })),
    };
  } catch {
    return { ok: false, data: [] };
  }
}

export async function fetchIndexerTradesWithStatus(
  net: NetworkConfig,
  marketID?: string
): Promise<IndexerResult<TradeRecordInfo[]>> {
  const base = (net.indexerUrl || "").trim().replace(/\/+$/, "");
  if (!base) return { ok: false, data: [] };
  try {
    const q = marketID ? `?market=${encodeURIComponent(marketID)}&limit=50` : "?limit=50";
    const res = await fetch(`${base}/v1/trades${q}`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { ok: false, data: [] };
    const data = (await res.json()) as { trades?: TradeRecordInfo[] };
    return { ok: true, data: data.trades ?? [] };
  } catch {
    return { ok: false, data: [] };
  }
}

export async function fetchLeaderboardWithStatus(net: NetworkConfig): Promise<IndexerResult<LeaderboardEntry[]>> {
  const base = (net.indexerUrl || "").trim().replace(/\/+$/, "");
  if (!base) return { ok: false, data: [] };
  try {
    const res = await fetch(`${base}/v1/leaderboard?limit=50`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { ok: false, data: [] };
    const data = (await res.json()) as { entries?: LeaderboardEntry[] };
    return { ok: true, data: data.entries ?? [] };
  } catch {
    return { ok: false, data: [] };
  }
}

export async function fetchIndexerCandles(
  net: NetworkConfig,
  marketID: string,
  resolution = "1m"
): Promise<CandleBar[]> {
  return (await fetchIndexerCandlesWithStatus(net, marketID, resolution)).data;
}

export async function fetchIndexerTrades(net: NetworkConfig, marketID?: string): Promise<TradeRecordInfo[]> {
  return (await fetchIndexerTradesWithStatus(net, marketID)).data;
}

export async function fetchLeaderboard(net: NetworkConfig): Promise<LeaderboardEntry[]> {
  return (await fetchLeaderboardWithStatus(net)).data;
}
