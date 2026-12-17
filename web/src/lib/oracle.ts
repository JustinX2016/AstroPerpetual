import { deriveMarketTick, isRatioMarket } from "./perpMath";
import type {
  BoltTickFrame,
  EndpointProbeResult,
  LatencySample,
  MarketInfo,
  NetworkConfig,
  OracleTelemetry,
  OracleTransport,
} from "../types/perp";

export interface FetchTicksResult {
  ticks: BoltTickFrame[];
  source: "poll-bolt" | "poll-pull";
  rttMs: number;
}

function stripTrailingSlashes(url: string): string {
  return (url || "").trim().replace(/\/+$/, "");
}

export async function fetchBoltTicks(net: NetworkConfig): Promise<FetchTicksResult> {
  const boltBase = stripTrailingSlashes(net.boltUrl);
  const aggBase = stripTrailingSlashes(net.aggregatorUrl);
  const t0 = performance.now();
  try {
    const res = await fetch(`${boltBase}/v1/ticks`, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const body = (await res.json()) as { ticks?: BoltTickFrame[] };
      if (body.ticks && body.ticks.length > 0) {
        return {
          ticks: body.ticks,
          source: "poll-bolt",
          rttMs: Math.round(performance.now() - t0),
        };
      }
    }
  } catch {
    // Fallback to Pull API below
  }

  const t1 = performance.now();
  const res = await fetch(`${aggBase}/v1/prices`, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error(`Oracle HTTP ${res.status}`);
  const snap = (await res.json()) as {
    feeds?: Array<{
      feed_id: string;
      decimals: number;
      median_price: number;
      median_timestamp: number;
      threshold: number;
      signer_count: number;
      quorum_met: boolean;
      packed_observations: string;
    }>;
  };
  const rttMs = Math.round(performance.now() - t1);
  return {
    source: "poll-pull",
    rttMs,
    ticks: (snap.feeds ?? []).map((f) => ({
      feed_id: f.feed_id,
      decimals: f.decimals,
      mark_price: f.median_price,
      bid_price: f.median_price,
      ask_price: f.median_price,
      timestamp: f.median_timestamp,
      threshold: f.threshold,
      signer_count: f.signer_count,
      quorum_met: f.quorum_met,
      packed_observations: f.packed_observations,
    })),
  };
}

export async function fetchBoltTickAfter(
  net: NetworkConfig,
  feedID: string,
  afterTs: number,
  maxTs = 0
): Promise<BoltTickFrame> {
  const q = new URLSearchParams({
    feed: feedID,
    after_ts: String(afterTs),
  });
  if (maxTs > afterTs) {
    q.set("max_ts", String(maxTs));
  }
  const boltBase = stripTrailingSlashes(net.boltUrl);
  try {
    const res = await fetch(`${boltBase}/v1/ticks/at?${q.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const tk = (await res.json()) as BoltTickFrame;
      if (
        tk &&
        tk.quorum_met &&
        tk.packed_observations &&
        tk.timestamp > afterTs &&
        (maxTs === 0 || tk.timestamp <= maxTs)
      ) {
        return tk;
      }
    }
  } catch {
    // Fallback to latest batch below
  }

  const snap = await fetchBoltTicks(net);
  const found = snap.ticks.find((t) => t.feed_id.toUpperCase() === feedID.toUpperCase());
  if (!found || !found.quorum_met || !found.packed_observations) {
    throw new Error(`No quorum oracle tick available for ${feedID}`);
  }
  if (found.timestamp <= afterTs) {
    throw new Error(
      `Oracle tick timestamp (${found.timestamp}) is not strictly after commit time (${afterTs}) yet; retry in a few seconds.`
    );
  }
  if (maxTs > 0 && found.timestamp > maxTs) {
    throw new Error(
      `Current oracle tick (${found.timestamp}) is past the settlement window (${maxTs}); wait for expiry to refund.`
    );
  }
  return found;
}

export async function fetchLatestFeedTick(net: NetworkConfig, feedID: string): Promise<BoltTickFrame> {
  const boltBase = stripTrailingSlashes(net.boltUrl);
  try {
    const res = await fetch(`${boltBase}/v1/ticks/${encodeURIComponent(feedID)}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const tk = (await res.json()) as BoltTickFrame;
      if (tk && tk.quorum_met && tk.packed_observations) {
        return tk;
      }
    }
  } catch {
    // Fallback below
  }
  const snap = await fetchBoltTicks(net);
  const found = snap.ticks.find((t) => t.feed_id.toUpperCase() === feedID.toUpperCase());
  if (!found || !found.quorum_met || !found.packed_observations) {
    throw new Error(`No quorum oracle tick available for ${feedID}`);
  }
  return found;
}

export async function fetchMarketTick(
  net: NetworkConfig,
  market: MarketInfo,
  afterTs?: number,
  maxTs = 0
): Promise<BoltTickFrame> {
  const fetchOne = (feedID: string) =>
    afterTs !== undefined ? fetchBoltTickAfter(net, feedID, afterTs, maxTs) : fetchLatestFeedTick(net, feedID);

  if (!isRatioMarket(market) || !market.quote_feed_id) {
    return fetchOne(market.feed_id);
  }
  const [base, quote] = await Promise.all([fetchOne(market.feed_id), fetchOne(market.quote_feed_id)]);
  const maxSkew = market.max_leg_skew_sec ?? 0;
  if (maxSkew > 0 && Math.abs(base.timestamp - quote.timestamp) > maxSkew) {
    throw new Error(
      `Ratio oracle legs diverged by ${Math.abs(base.timestamp - quote.timestamp)}s (max ${maxSkew}s); retry in a moment.`
    );
  }
  const combined = deriveMarketTick(market, {
    [market.feed_id]: base,
    [market.quote_feed_id]: quote,
  });
  if (!combined || !combined.packed_observations) {
    throw new Error(`Unable to assemble ratio oracle tick for ${market.market_id}`);
  }
  return combined;
}

export function computePercentiles(samples: LatencySample[]): { p50Ms: number | null; p95Ms: number | null } {
  if (!samples.length) return { p50Ms: null, p95Ms: null };
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const p50Ms = sorted[Math.floor((sorted.length - 1) * 0.5)];
  const p95Ms = sorted[Math.floor((sorted.length - 1) * 0.95)];
  return { p50Ms, p95Ms };
}

export interface BoltStreamHandlers {
  onTicks: (ticks: BoltTickFrame[]) => void;
  onTelemetry: (telemetry: OracleTelemetry) => void;
}

export function subscribeBoltStream(net: NetworkConfig, handlers: BoltStreamHandlers): () => void {
  const boltBase = stripTrailingSlashes(net.boltUrl);
  let closed = false;
  let pollInFlight = false;
  let es: EventSource | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let sseRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let batchFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingTicks: BoltTickFrame[] = [];

  let consecutiveErrors = 0;
  let sawAnyEvent = false;
  let transport: OracleTransport = "connecting";
  let tickCount = 0;
  let errorCount = 0;
  let reconnectCount = 0;
  let lastReceivedAtMs = 0;
  let lastRttMs: number | null = null;
  let serverFetchMs: number | null = null;
  let samples: LatencySample[] = [];

  const emitTelemetry = () => {
    const { p50Ms, p95Ms } = computePercentiles(samples);
    handlers.onTelemetry({
      transport,
      lastRttMs,
      serverFetchMs,
      p50Ms,
      p95Ms,
      tickCount,
      errorCount,
      reconnectCount,
      lastReceivedAtMs,
      samples: samples.slice(-24),
    });
  };

  const recordSample = (ms: number, mode: OracleTransport, tickTs: number) => {
    const cleanMs = Math.max(1, Math.round(ms));
    const ageSec = Math.max(0, Math.floor(Date.now() / 1000) - tickTs);
    lastRttMs = cleanMs;
    samples = [...samples.slice(-29), { ts: Date.now(), ms: cleanMs, transport: mode, ageSec }];
  };

  const flushBatch = () => {
    batchFlushTimer = null;
    if (closed || pendingTicks.length === 0) return;
    const batch = pendingTicks;
    pendingTicks = [];
    handlers.onTicks(batch);
    emitTelemetry();
  };

  const clearSseRetry = () => {
    if (sseRetryTimer) {
      clearTimeout(sseRetryTimer);
      sseRetryTimer = null;
    }
  };

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    clearSseRetry();
  };

  const stopSse = () => {
    if (es) {
      es.close();
      es = null;
    }
  };

  const startPolling = () => {
    if (closed || pollTimer) return;
    const runPoll = async () => {
      if (closed || document.hidden || pollInFlight) return;
      pollInFlight = true;
      try {
        const res = await fetchBoltTicks(net);
        if (closed) return;
        transport = res.source;
        tickCount += res.ticks.length;
        lastReceivedAtMs = Date.now();
        const firstTs = res.ticks[0]?.timestamp ?? Math.floor(Date.now() / 1000);
        recordSample(res.rttMs, res.source, firstTs);
        handlers.onTicks(res.ticks);
        emitTelemetry();
      } catch {
        if (closed) return;
        errorCount++;
        if (Date.now() - lastReceivedAtMs > 12_000) {
          transport = "offline";
        }
        emitTelemetry();
      } finally {
        pollInFlight = false;
      }
    };
    void runPoll();
    pollTimer = setInterval(runPoll, 1800);

    // Retry SSE every 25s when on HTTP fallback
    if (!sseRetryTimer) {
      sseRetryTimer = setTimeout(() => {
        sseRetryTimer = null;
        if (!closed && !document.hidden) {
          stopPolling();
          consecutiveErrors = 0;
          startSse();
        }
      }, 25_000);
    }
  };

  const startSse = () => {
    if (closed || typeof EventSource === "undefined") {
      startPolling();
      return;
    }
    stopSse();
    transport = "connecting";
    emitTelemetry();

    const streamUrl = `${boltBase}/v1/stream`;
    es = new EventSource(streamUrl);

    es.onopen = () => {
      if (closed) return;
      if (sawAnyEvent) reconnectCount++;
      consecutiveErrors = 0;
      transport = "sse";
      stopPolling();
      emitTelemetry();
    };

    es.addEventListener("tick", (evt) => {
      if (closed) return;
      try {
        const frame = JSON.parse((evt as MessageEvent).data) as BoltTickFrame;
        if (!frame || !frame.feed_id) return;
        sawAnyEvent = true;
        consecutiveErrors = 0;
        transport = "sse";
        tickCount++;
        const nowMs = Date.now();
        lastReceivedAtMs = nowMs;
        if (typeof frame.fetch_latency_ms === "number") {
          serverFetchMs = Math.max(0, Math.round(frame.fetch_latency_ms));
        }
        // Compute effective stream transport lag clamped sensibly; fall back to fetch_latency_ms + local baseline.
        const rawDelta = frame.emitted_at_ms ? nowMs - frame.emitted_at_ms : 0;
        const measuredMs = rawDelta > 0 && rawDelta < 10_000 ? rawDelta : (frame.fetch_latency_ms ?? 25);
        recordSample(measuredMs, "sse", frame.timestamp);

        pendingTicks.push(frame);
        if (!batchFlushTimer) {
          batchFlushTimer = setTimeout(flushBatch, 40);
        }
      } catch {
        errorCount++;
      }
    });

    es.addEventListener("error", () => {
      if (closed) return;
      // Vercel SSE naturally closes after 12 cycles (~24s). Allow EventSource auto-reconnect silently
      // unless 3 consecutive errors occur without an open event or tick.
      consecutiveErrors++;
      if (consecutiveErrors >= 3) {
        errorCount++;
        stopSse();
        startPolling();
      }
    });
  };

  // Immediate cold-start fetch so the terminal paints prices in ~230ms without waiting for SSE handshake.
  void fetchBoltTicks(net)
    .then((res) => {
      if (closed) return;
      tickCount += res.ticks.length;
      lastReceivedAtMs = Date.now();
      const firstTs = res.ticks[0]?.timestamp ?? Math.floor(Date.now() / 1000);
      recordSample(res.rttMs, res.source, firstTs);
      handlers.onTicks(res.ticks);
      emitTelemetry();
    })
    .catch(() => {});

  startSse();

  const onVisibility = () => {
    if (closed) return;
    clearSseRetry();
    if (document.hidden) {
      stopSse();
      stopPolling();
    } else {
      stopPolling();
      consecutiveErrors = 0;
      startSse();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    closed = true;
    document.removeEventListener("visibilitychange", onVisibility);
    stopSse();
    stopPolling();
    if (batchFlushTimer) clearTimeout(batchFlushTimer);
  };
}

export async function probeEndpoints(net: NetworkConfig): Promise<EndpointProbeResult[]> {
  const boltBase = stripTrailingSlashes(net.boltUrl);
  const aggBase = stripTrailingSlashes(net.aggregatorUrl);
  const targets: Array<{ label: string; url: string; kind: "oracle" | "rpc" }> = [
    { label: "Bolt HTTP /v1/ticks", url: `${boltBase}/v1/ticks`, kind: "oracle" },
    { label: "Pull Aggregator /v1/prices", url: `${aggBase}/v1/prices`, kind: "oracle" },
    { label: "Primary RPC (status)", url: `${stripTrailingSlashes(net.proxyRpcPath || net.rpcUrl)}`, kind: "rpc" },
  ];

  for (const fb of net.fallbackRpcUrls ?? []) {
    const cleanFb = stripTrailingSlashes(fb);
    if (!cleanFb) continue;
    let host = cleanFb;
    try {
      host = new URL(cleanFb).hostname || cleanFb;
    } catch {
      // Keep raw URL text when not an absolute URL.
    }
    targets.push({
      label: `Fallback (${host})`,
      url: cleanFb,
      kind: "rpc",
    });
  }

  return Promise.all(
    targets.map(async (t): Promise<EndpointProbeResult> => {
      const t0 = performance.now();
      try {
        const res =
          t.kind === "rpc"
            ? await fetch(t.url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jsonrpc: "2.0", id: "probe", method: "status", params: {} }),
                signal: AbortSignal.timeout(4500),
              })
            : await fetch(t.url, { signal: AbortSignal.timeout(4500) });
        const ms = Math.round(performance.now() - t0);
        if (!res.ok) {
          return { label: t.label, url: t.url, ok: false, status: res.status, ms, detail: `HTTP ${res.status}` };
        }
        const json = (await res.json()) as Record<string, unknown>;
        if (t.kind === "rpc") {
          const sync = (json.result as { sync_info?: { latest_block_height?: string; catching_up?: boolean } })
            ?.sync_info;
          const detail = sync?.latest_block_height
            ? `height #${sync.latest_block_height}${sync.catching_up ? " (syncing)" : ""}`
            : "status ok";
          return { label: t.label, url: t.url, ok: true, status: res.status, ms, detail };
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const ticks = json.ticks as BoltTickFrame[] | undefined;
        const feeds = json.feeds as Array<{ median_timestamp: number }> | undefined;
        const ts = ticks?.[0]?.timestamp ?? feeds?.[0]?.median_timestamp;
        const age = ts ? Math.max(0, nowSec - ts) : null;
        return {
          label: t.label,
          url: t.url,
          ok: true,
          status: res.status,
          ms,
          detail: age !== null ? `tick age ${age}s` : "200 OK",
        };
      } catch (e) {
        const ms = Math.round(performance.now() - t0);
        return {
          label: t.label,
          url: t.url,
          ok: false,
          status: 0,
          ms,
          detail: e instanceof Error ? e.message : "timeout / error",
        };
      }
    })
  );
}
