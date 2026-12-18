import type { NetworkConfig, RpcTelemetry, TickPoint } from "../types/perp";

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeBase64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function unwrapGnoStringResult(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("(") && trimmed.endsWith(" string)")) {
    const inner = trimmed.slice(1, -" string)".length).trim();
    return JSON.parse(inner) as string;
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return JSON.parse(trimmed) as string;
  }
  return trimmed;
}

const STICKY_TTL_MS = 60_000;
const RPC_TIMEOUT_MS = 4500;
const MAX_CONCURRENT_RPC = 2;
const MIN_DISPATCH_GAP_MS = 140;

interface StickyEntry {
  url: string;
  expiresAt: number;
}

const stickyByNet = new Map<string, StickyEntry>();
const telemetryByNet = new Map<string, RpcTelemetry>();

class RpcExecutionError extends Error {}

interface QueueState {
  active: number;
  lastDispatchAt: number;
  waiters: Array<() => void>;
}

const queueByNet = new Map<string, QueueState>();

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireRpcSlot(netId: string): Promise<void> {
  let state = queueByNet.get(netId);
  if (!state) {
    state = { active: 0, lastDispatchAt: 0, waiters: [] };
    queueByNet.set(netId, state);
  }
  while (state.active >= MAX_CONCURRENT_RPC) {
    await new Promise<void>((resolve) => state!.waiters.push(resolve));
  }
  state.active += 1;
  const elapsed = Date.now() - state.lastDispatchAt;
  if (elapsed < MIN_DISPATCH_GAP_MS) {
    await sleepMs(MIN_DISPATCH_GAP_MS - elapsed);
  }
  state.lastDispatchAt = Date.now();
}

function releaseRpcSlot(netId: string): void {
  const state = queueByNet.get(netId);
  if (!state) return;
  state.active = Math.max(0, state.active - 1);
  const next = state.waiters.shift();
  if (next) next();
}

function getCandidates(net: NetworkConfig): string[] {
  const primary = (net.proxyRpcPath || net.rpcUrl || "").trim();
  const raw = [primary, ...(net.fallbackRpcUrls ?? []), net.rpcUrl]
    .map((u) => (u || "").trim())
    .filter(Boolean);
  const ordered: string[] = [];
  for (const u of raw) {
    if (!ordered.includes(u)) ordered.push(u);
  }

  const sticky = stickyByNet.get(net.id);
  if (sticky && sticky.expiresAt > Date.now() && ordered.includes(sticky.url)) {
    return [sticky.url, ...ordered.filter((u) => u !== sticky.url)];
  }
  return ordered;
}

function readTelemetryOrDefault(netId: string, fallbackUrl: string): RpcTelemetry {
  return (
    telemetryByNet.get(netId) ?? {
      activeUrl: fallbackUrl,
      lastRttMs: null,
      failoverCount: 0,
      lastError: null,
    }
  );
}

export function getRpcTelemetry(netId: string): RpcTelemetry {
  return (
    telemetryByNet.get(netId) ?? {
      activeUrl: "",
      lastRttMs: null,
      failoverCount: 0,
      lastError: null,
    }
  );
}

export async function rpcPost<T>(net: NetworkConfig, method: string, params: unknown): Promise<T> {
  const candidates = getCandidates(net);
  const primary = candidates[0] ?? net.rpcUrl;

  await acquireRpcSlot(net.id);
  try {
    let lastErr = "No RPC endpoints configured";
    for (let i = 0; i < candidates.length; i++) {
      const url = candidates[i];
      for (let attempt = 0; attempt < 3; attempt++) {
        const t0 = performance.now();
        try {
          const curTel = readTelemetryOrDefault(net.id, primary);
          telemetryByNet.set(net.id, {
            ...curTel,
            totalRequests: (curTel.totalRequests ?? 0) + 1,
          });
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
            body: JSON.stringify({ jsonrpc: "2.0", id: "astroperp-web", method, params }),
          });
          if (res.status === 429 || res.status === 503) {
            const rlTel = readTelemetryOrDefault(net.id, primary);
            telemetryByNet.set(net.id, {
              ...rlTel,
              rateLimitCount: (rlTel.rateLimitCount ?? 0) + 1,
            });
            lastErr = `RPC HTTP ${res.status} (${url})`;
            if (attempt < 2) {
              const raHdr = Number(res.headers.get("retry-after") || "0");
              const retryMs = Number.isFinite(raHdr) && raHdr > 0 ? raHdr * 1000 : 450 * (attempt + 1);
              await sleepMs(Math.min(2000, retryMs));
              continue;
            }
            break;
          }
          if (!res.ok) {
            throw new Error(`RPC HTTP ${res.status} (${url})`);
          }
          const body = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
          if (body.error) {
            throw new RpcExecutionError(body.error.message || `RPC error ${body.error.code ?? "unknown"}`);
          }
          if (body.result === undefined) {
            throw new Error("Empty RPC result");
          }
          const rttMs = Math.round(performance.now() - t0);
          if (url !== (net.proxyRpcPath || net.rpcUrl)) {
            stickyByNet.set(net.id, { url, expiresAt: Date.now() + STICKY_TTL_MS });
          } else {
            stickyByNet.delete(net.id);
          }
          const latestTel = readTelemetryOrDefault(net.id, primary);
          telemetryByNet.set(net.id, {
            ...latestTel,
            activeUrl: url,
            lastRttMs: rttMs,
            failoverCount: latestTel.failoverCount + (i > 0 ? 1 : 0),
            lastError: null,
          });
          return body.result;
        } catch (e) {
          if (e instanceof RpcExecutionError) {
            const latestTel = readTelemetryOrDefault(net.id, primary);
            telemetryByNet.set(net.id, {
              ...latestTel,
              lastError: e.message,
            });
            throw e;
          }
          lastErr = e instanceof Error ? e.message : String(e);
          break;
        }
      }
    }

    const latestTel = readTelemetryOrDefault(net.id, primary);
    telemetryByNet.set(net.id, {
      ...latestTel,
      lastError: lastErr,
    });
    throw new Error(lastErr);
  } finally {
    releaseRpcSlot(net.id);
  }
}

export async function qevalJSON<T>(net: NetworkConfig, expr: string): Promise<T> {
  const result = await rpcPost<{
    response?: { ResponseBase?: { Data?: string; Error?: unknown } };
  }>(net, "abci_query", {
    path: "vm/qeval",
    data: encodeBase64(expr),
  });
  const rb = result.response?.ResponseBase;
  if (rb?.Error) throw new Error(`qeval error: ${JSON.stringify(rb.Error)}`);
  if (!rb?.Data) throw new Error("Empty qeval data");
  const raw = decodeBase64(rb.Data);
  return JSON.parse(unwrapGnoStringResult(raw)) as T;
}

export async function qevalNumber(net: NetworkConfig, expr: string): Promise<number> {
  const result = await rpcPost<{
    response?: { ResponseBase?: { Data?: string; Error?: unknown } };
  }>(net, "abci_query", {
    path: "vm/qeval",
    data: encodeBase64(expr),
  });
  const rb = result.response?.ResponseBase;
  if (rb?.Error || !rb?.Data) return 0;
  const raw = decodeBase64(rb.Data).trim();
  const match = raw.match(/^\((-?\d+)\s+(?:int|int64|uint64)\)$/);
  return match ? Number(match[1]) : 0;
}

export async function queryNativeUgnotBalance(net: NetworkConfig, address: string): Promise<number> {
  if (!address) return 0;
  try {
    const result = await rpcPost<{
      response?: { ResponseBase?: { Data?: string; Error?: unknown } };
    }>(net, "abci_query", {
      path: `bank/balances/${address}`,
      data: "",
    });
    const rb = result.response?.ResponseBase;
    if (rb?.Error || !rb?.Data) return 0;
    const raw = decodeBase64(rb.Data);
    const match = raw.match(/(\d+)\s*ugnot/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

export async function fetchOracleFeedHistory(
  net: NetworkConfig,
  feedID: string,
  limit = 200
): Promise<TickPoint[]> {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError(`Invalid oracle feed history limit: ${String(limit)}`);
  }
  try {
    const res = await qevalJSON<{
      found?: boolean;
      decimals?: number;
      rounds?: Array<{
        round_id: number;
        price: number;
        timestamp: number;
        signer_count: number;
      }>;
    }>(net, `${net.oracleRealm}.ExportFeedHistoryJSON(${JSON.stringify(feedID)}, ${limit})`);
    if (!res?.found || !res.rounds?.length) return [];
    const scale = 10 ** (res.decimals || 8);
    return res.rounds
      .filter((r) => r.price > 0 && r.timestamp > 0)
      .map((r) => {
        const p = r.price / scale;
        return {
          time: r.timestamp,
          price: p,
          bid: p,
          ask: p,
          signers: r.signer_count || 3,
          threshold: 3,
          seq: r.round_id || r.timestamp,
        };
      })
      .sort((a, b) => a.time - b.time);
  } catch {
    return [];
  }
}
