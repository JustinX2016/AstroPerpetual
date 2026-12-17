import { validateSendCoins } from "./math.js";
import type {
  AdenaMessage,
  AstroPerpConfig,
  BoltTickFrame,
  CollateralDenom,
  EngineState,
  LPRequestInfo,
  LPTranche,
  MarketInfo,
  OrderRequest,
  OrderType,
  PendingOrderInfo,
  PositionInfo,
  Side,
  SignedRFQQuote,
  SolvencySnapshot,
  TradeRecordInfo,
  VaultState,
} from "./types.js";

export const DEFAULT_EXEC_FEE_UGNOT = 1_200_000n;

export const ONYX_PERP_PRESET: AstroPerpConfig = {
  chainId: "onyx-1",
  rpcUrl: "https://gno.rpc.testnet.cumulo.me:443",
  fallbackRpcUrls: [
    "https://gnoland-testnet-rpc.itrocket.net:443",
    "https://rpc.onyx.testnets.gno.land:443",
  ],
  engineRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/engine",
  vaultRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/lp_vault",
  ausdcRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/ausdc",
  adapterRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v3/oracle_adapter",
  oracleRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2",
  boltUrl: "https://astroteam.site/api/bolt",
  aggregatorUrl: "https://astroteam.site/api/pull",
  porRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por",
};

export const MAINNET_PERP_PRESET: AstroPerpConfig = {
  chainId: "gnoland-1",
  rpcUrl: "https://rpc.gno.land:443",
  fallbackRpcUrls: [],
  engineRealm: "gno.land/r/nym-astro000/astroperp_v2/engine",
  vaultRealm: "gno.land/r/nym-astro000/astroperp_v2/lp_vault",
  ausdcRealm: "gno.land/r/nym-astro000/astroperp_v2/ausdc",
  adapterRealm: "gno.land/r/nym-astro000/astroperp_v2/oracle_adapter",
  oracleRealm: "gno.land/r/nym-astro000/astrooracle/oracle_v2",
  boltUrl: "https://astroteam.site/api/mainnet/bolt",
  aggregatorUrl: "https://astroteam.site/api/mainnet/pull",
  porRealm: "gno.land/r/nym-astro000/astrooracle/por_v2",
};

export const MAINNET_AUSD_PERP_PRESET: AstroPerpConfig = {
  chainId: "gnoland-1",
  rpcUrl: "https://rpc.gno.land:443",
  fallbackRpcUrls: [],
  quoteSymbol: "aUSDb",
  mintStableUrl: "https://stable.astroteam.site",
  engineRealm: "gno.land/r/nym-astro000/astroperp_v3/engine",
  vaultRealm: "gno.land/r/nym-astro000/astroperp_v3/lp_vault",
  ausdcRealm: "gno.land/r/nym-astro000/astrousd_beta/ausd",
  adapterRealm: "gno.land/r/nym-astro000/astroperp_v2/oracle_adapter",
  oracleRealm: "gno.land/r/nym-astro000/astrooracle/oracle_v2",
  boltUrl: "https://astroteam.site/api/mainnet/bolt",
  aggregatorUrl: "https://astroteam.site/api/mainnet/pull",
  porRealm: "gno.land/r/nym-astro000/astrooracle/por_v2",
};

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

function quoteGno(value: string): string {
  return JSON.stringify(value);
}

function escapeShellArg(value: string): string {
  if (/[\0\r\n]/.test(value)) {
    throw new Error("Shell CLI arguments cannot contain NUL or newline characters.");
  }
  return value.replace(/[\\"`$]/g, "\\$&");
}

function assertNonNegSafeInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
}

function toNonNegBigInt(value: bigint | string | number, name: string): bigint {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer`);
  }
  const v = typeof value === "bigint" ? value : BigInt(value);
  if (v < 0n) {
    throw new RangeError(`${name} must be non-negative`);
  }
  return v;
}

function toPosBigInt(value: bigint | string | number, name: string): bigint {
  const v = toNonNegBigInt(value, name);
  if (v <= 0n) {
    throw new RangeError(`${name} must be > 0`);
  }
  return v;
}

function dedupeUrls(urls: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const clean = raw.trim().replace(/\/+$/, "");
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export class AstroPerpClient {
  readonly config: AstroPerpConfig;
  private readonly rpcEndpoints: string[];
  private readonly timeoutMs: number;

  constructor(config: AstroPerpConfig) {
    const cleanPrimary = config.rpcUrl.trim().replace(/\/+$/, "");
    const allRpcs = dedupeUrls([cleanPrimary, ...(config.fallbackRpcUrls ?? [])]);
    this.config = {
      ...config,
      rpcUrl: cleanPrimary,
      fallbackRpcUrls: allRpcs.slice(1),
      boltUrl: config.boltUrl?.replace(/\/+$/, ""),
      aggregatorUrl: config.aggregatorUrl?.replace(/\/+$/, ""),
    };
    this.rpcEndpoints = allRpcs;
    this.timeoutMs = config.requestTimeoutMs ?? 8000;
  }

  static forOnyx(overrides: Partial<AstroPerpConfig> = {}): AstroPerpClient {
    return new AstroPerpClient({ ...ONYX_PERP_PRESET, ...overrides });
  }

  static forMainnet(overrides: Partial<AstroPerpConfig> = {}): AstroPerpClient {
    return new AstroPerpClient({ ...MAINNET_PERP_PRESET, ...overrides });
  }

  static forMainnetAusd(overrides: Partial<AstroPerpConfig> = {}): AstroPerpClient {
    return new AstroPerpClient({ ...MAINNET_AUSD_PERP_PRESET, ...overrides });
  }

  async qevalRaw(expr: string): Promise<string> {
    let lastErr: unknown;
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: "astroperp",
      method: "abci_query",
      params: { path: "vm/qeval", data: encodeBase64(expr) },
    });
    for (const ep of this.rpcEndpoints) {
      let res: Response;
      try {
        res = await fetch(ep, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(this.timeoutMs),
          body,
        });
      } catch (err) {
        lastErr = err;
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`RPC HTTP ${res.status}`);
        continue;
      }
      if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
      const payload = (await res.json()) as {
        result?: { response?: { ResponseBase?: { Data?: string; Error?: unknown } } };
        error?: { code?: number; message?: string };
      };
      if (payload.error?.message) {
        if (payload.error.code === -32603) {
          lastErr = new Error(payload.error.message);
          continue;
        }
        throw new Error(payload.error.message);
      }
      const rb = payload.result?.response?.ResponseBase;
      if (rb?.Error) throw new Error(`qeval error: ${JSON.stringify(rb.Error)}`);
      if (!rb?.Data) throw new Error("empty qeval response");
      return decodeBase64(rb.Data);
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "all RPC endpoints failed"));
  }

  async qevalJSON<T>(expr: string): Promise<T> {
    const raw = await this.qevalRaw(expr);
    const jsonText = unwrapGnoStringResult(raw);
    return JSON.parse(jsonText) as T;
  }

  getState(): Promise<EngineState> {
    return this.qevalJSON<EngineState>(`${this.config.engineRealm}.ExportStateJSON()`);
  }

  async getMarkets(): Promise<MarketInfo[]> {
    const r = await this.qevalJSON<{ markets: MarketInfo[] }>(`${this.config.engineRealm}.ExportMarketsJSON()`);
    return r.markets ?? [];
  }

  async getPositions(trader: string): Promise<PositionInfo[]> {
    const r = await this.qevalJSON<{ positions: PositionInfo[] }>(
      `${this.config.engineRealm}.ExportPositionsJSON(${quoteGno(trader)})`
    );
    return r.positions ?? [];
  }

  async getPendingOrders(offset = 0, limit = 100): Promise<PendingOrderInfo[]> {
    assertNonNegSafeInt(offset, "offset");
    assertNonNegSafeInt(limit, "limit");
    const r = await this.qevalJSON<{ orders: PendingOrderInfo[] }>(
      `${this.config.engineRealm}.ExportPendingOrdersJSON(${offset},${limit})`
    );
    return r.orders ?? [];
  }

  async getRecentTrades(limit = 32): Promise<TradeRecordInfo[]> {
    assertNonNegSafeInt(limit, "limit");
    const r = await this.qevalJSON<{ trades: TradeRecordInfo[] }>(
      `${this.config.engineRealm}.ExportRecentTradesJSON(${limit})`
    );
    return r.trades ?? [];
  }

  getVaultState(trader = ""): Promise<VaultState> {
    return this.qevalJSON<VaultState>(`${this.config.vaultRealm}.ExportVaultJSON(${quoteGno(trader)})`);
  }

  async getVaultAddress(): Promise<string> {
    const st = await this.getVaultState();
    return st.self_address;
  }

  getSolvency(packedBatchObs = ""): Promise<SolvencySnapshot> {
    return this.qevalJSON<SolvencySnapshot>(
      `${this.config.engineRealm}.ExportSolvencyStatelessJSON(${quoteGno(packedBatchObs)})`
    );
  }

  getSolvencyStateless(packedBatchObs = ""): Promise<SolvencySnapshot> {
    return this.getSolvency(packedBatchObs);
  }

  async getPendingLPRequests(offset = 0, limit = 100): Promise<LPRequestInfo[]> {
    assertNonNegSafeInt(offset, "offset");
    assertNonNegSafeInt(limit, "limit");
    const r = await this.qevalJSON<{ requests: LPRequestInfo[] }>(
      `${this.config.engineRealm}.ExportPendingLPRequestsJSON(${offset},${limit})`
    );
    return r.requests ?? [];
  }

  async getVaultInvariants(): Promise<{ ok: boolean; raw: string }> {
    const raw = (await this.qevalRaw(`${this.config.vaultRealm}.CheckInvariants()`)).trim();
    const ok = raw === "" || raw.includes("(nil ") || raw.toLowerCase() === "nil";
    return { ok, raw };
  }

  async getRFQMakerPubKey(maker: string): Promise<string> {
    const raw = await this.qevalRaw(`${this.config.engineRealm}.RFQMakerPubKeyHex(${quoteGno(maker)})`);
    return unwrapGnoStringResult(raw).trim();
  }

  async getRFQMakerMinNonce(maker: string): Promise<bigint> {
    const raw = (await this.qevalRaw(`${this.config.engineRealm}.RFQMakerMinNonce(${quoteGno(maker)})`)).trim();
    const m = raw.match(/^\(?(\d+)/);
    return m ? BigInt(m[1]) : 0n;
  }

  async fetchTickAfter(feedID: string, afterTs: number, maxTs?: number): Promise<BoltTickFrame> {
    if (!this.config.boltUrl) throw new Error("boltUrl is not configured");
    assertNonNegSafeInt(afterTs, "afterTs");
    if (maxTs !== undefined) {
      assertNonNegSafeInt(maxTs, "maxTs");
      if (maxTs > 0 && maxTs <= afterTs) {
        throw new RangeError("maxTs must be greater than afterTs");
      }
    }
    const u = new URL(`${this.config.boltUrl}/v1/ticks/at`);
    u.searchParams.set("feed", feedID);
    u.searchParams.set("after_ts", String(afterTs));
    if (maxTs && maxTs > 0) u.searchParams.set("max_ts", String(maxTs));
    const res = await fetch(u, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`Bolt HTTP ${res.status}`);
    const tick = (await res.json()) as BoltTickFrame;
    if (!tick || tick.quorum_met !== true) {
      throw new Error("Bolt tick quorum not met");
    }
    if (typeof tick.packed_observations !== "string" || tick.packed_observations.length === 0) {
      throw new Error("Bolt tick missing packed_observations");
    }
    if (typeof tick.timestamp !== "number" || !Number.isFinite(tick.timestamp) || tick.timestamp <= afterTs) {
      throw new Error(`Bolt tick timestamp ${tick.timestamp} is not strictly after ${afterTs}`);
    }
    if (maxTs && maxTs > 0 && tick.timestamp > maxTs) {
      throw new Error(`Bolt tick timestamp ${tick.timestamp} exceeds max_ts ${maxTs}`);
    }
    return tick;
  }

  async fetchLatestTicks(feeds?: string[]): Promise<BoltTickFrame[]> {
    if (!this.config.boltUrl) throw new Error("boltUrl is not configured");
    const u = new URL(`${this.config.boltUrl}/v1/ticks`);
    if (feeds && feeds.length > 0) u.searchParams.set("feeds", feeds.join(","));
    const res = await fetch(u, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`Bolt HTTP ${res.status}`);
    const body = (await res.json()) as { ticks?: BoltTickFrame[] };
    return body.ticks ?? [];
  }

  // --- Atomic Multi-Message Adena Builders ---
  // NOTE: Traders ALWAYS approve `lpVaultAddress` (NOT engineRealm), because lp_vault executes ausdc.TransferFrom.

  buildApproveAusdc(caller: string, lpVaultAddress: string, amountAusdc: bigint | string): AdenaMessage[] {
    const amt = toPosBigInt(amountAusdc, "amountAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Approve",
          args: [lpVaultAddress, amt],
        },
      },
    ];
  }

  buildApproveAndCreateOrder(params: OrderRequest): AdenaMessage[] {
    const rawCollDelta = toNonNegBigInt(params.collateralDelta, "collateralDelta");
    const collDelta = params.reduceOnly ? 0n : rawCollDelta;
    const sizeDeltaUSD = toPosBigInt(params.sizeDeltaUSD, "sizeDeltaUSD");
    const triggerPrice = toNonNegBigInt(params.triggerPrice ?? 0n, "triggerPrice");
    const acceptablePrice = toNonNegBigInt(params.acceptablePrice, "acceptablePrice");
    const execFee = toNonNegBigInt(params.execFeeUgnot ?? DEFAULT_EXEC_FEE_UGNOT, "execFeeUgnot");
    const messages: AdenaMessage[] = [];

    if (!params.reduceOnly && params.collateralDenom === "ausdc" && collDelta > 0n) {
      messages.push(...this.buildApproveAusdc(params.caller, params.lpVaultAddress, collDelta));
    }

    const totalUgnotSend =
      !params.reduceOnly && params.collateralDenom === "ugnot" ? collDelta + execFee : execFee;

    const baseArgs = [
      params.marketID,
      params.side,
      params.orderType,
      String(params.reduceOnly),
      params.collateralDenom,
      collDelta.toString(),
      sizeDeltaUSD.toString(),
      triggerPrice.toString(),
      acceptablePrice.toString(),
    ];
    const useFeeMode = params.feeMode !== undefined && params.feeMode !== "STANDARD";

    messages.push({
      type: "/vm.m_call",
      value: {
        caller: params.caller,
        send: totalUgnotSend > 0n ? validateSendCoins(`${totalUgnotSend.toString()}ugnot`) : "",
        pkg_path: this.config.engineRealm,
        func: useFeeMode ? "CreateOrderWithFeeMode" : "CreateOrder",
        args: useFeeMode ? [...baseArgs, params.feeMode!] : baseArgs,
      },
    });
    return messages;
  }

  buildPlaceOrderWithFeeMode(params: OrderRequest): AdenaMessage[] {
    return this.buildApproveAndCreateOrder({
      ...params,
      feeMode: params.feeMode ?? "PNL_SHARE",
    });
  }

  buildCancelOrder(caller: string, orderID: number | bigint): AdenaMessage[] {
    const id = toNonNegBigInt(orderID, "orderID");
    return [
      {
        type: "/vm.m_call",
        value: {
          caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "CancelOrder",
          args: [id.toString()],
        },
      },
    ];
  }

  buildAddMargin(params: {
    caller: string;
    lpVaultAddress: string;
    marketID: string;
    side: Side;
    collateralDenom: CollateralDenom;
    amount: bigint | string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.amount, "amount");
    const msgs: AdenaMessage[] = [];
    if (params.collateralDenom === "ausdc") {
      msgs.push(...this.buildApproveAusdc(params.caller, params.lpVaultAddress, amt));
    }
    msgs.push({
      type: "/vm.m_call",
      value: {
        caller: params.caller,
        send: params.collateralDenom === "ugnot" ? validateSendCoins(`${amt.toString()}ugnot`) : "",
        pkg_path: this.config.engineRealm,
        func: "AddMargin",
        args: [params.marketID, params.side, amt.toString()],
      },
    });
    return msgs;
  }

  buildRemoveMargin(params: {
    caller: string;
    marketID: string;
    side: Side;
    amount: bigint | string;
    packedFeedObs: string;
    packedGnotObs?: string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.amount, "amount");
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "RemoveMargin",
          args: [
            params.marketID,
            params.side,
            amt.toString(),
            params.packedFeedObs,
            params.packedGnotObs ?? "",
          ],
        },
      },
    ];
  }

  buildApproveAndDepositLP(params: {
    caller: string;
    lpVaultAddress: string;
    amountAusdc: bigint | string;
    packedBatchObs: string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.amountAusdc, "amountAusdc").toString();
    return [
      ...this.buildApproveAusdc(params.caller, params.lpVaultAddress, amt),
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "DepositLP",
          args: [amt, params.packedBatchObs],
        },
      },
    ];
  }

  buildWithdrawLP(params: {
    caller: string;
    sharesAlp: bigint | string;
    minOutAusdc: bigint | string;
    packedBatchObs: string;
  }): AdenaMessage[] {
    const shares = toPosBigInt(params.sharesAlp, "sharesAlp").toString();
    const minOut = toNonNegBigInt(params.minOutAusdc, "minOutAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "WithdrawLP",
          args: [shares, minOut, params.packedBatchObs],
        },
      },
    ];
  }

  buildDepositLPTranche(params: {
    caller: string;
    lpVaultAddress: string;
    tranche: LPTranche;
    amountAusdc: bigint | string;
    minSharesOut?: bigint | string;
    packedBatchObs: string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.amountAusdc, "amountAusdc").toString();
    const minShares = toNonNegBigInt(params.minSharesOut ?? 0n, "minSharesOut");
    const call: AdenaMessage =
      minShares > 0n
        ? {
            type: "/vm.m_call",
            value: {
              caller: params.caller,
              send: "",
              pkg_path: this.config.engineRealm,
              func: "DepositLPTrancheWithMinShares",
              args: [params.tranche, amt, minShares.toString(), params.packedBatchObs],
            },
          }
        : {
            type: "/vm.m_call",
            value: {
              caller: params.caller,
              send: "",
              pkg_path: this.config.engineRealm,
              func: "DepositLPTranche",
              args: [params.tranche, amt, params.packedBatchObs],
            },
          };
    return [...this.buildApproveAusdc(params.caller, params.lpVaultAddress, amt), call];
  }

  buildWithdrawLPTranche(params: {
    caller: string;
    tranche: LPTranche;
    shares: bigint | string;
    minOutAusdc: bigint | string;
    packedBatchObs: string;
  }): AdenaMessage[] {
    const shares = toPosBigInt(params.shares, "shares").toString();
    const minOut = toNonNegBigInt(params.minOutAusdc, "minOutAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "WithdrawLPTranche",
          args: [params.tranche, shares, minOut, params.packedBatchObs],
        },
      },
    ];
  }

  buildRequestLPDeposit(params: {
    caller: string;
    lpVaultAddress: string;
    tranche: LPTranche;
    amountAusdc: bigint | string;
    minSharesOut?: bigint | string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.amountAusdc, "amountAusdc").toString();
    const minShares = toNonNegBigInt(params.minSharesOut ?? 0n, "minSharesOut").toString();
    return [
      ...this.buildApproveAusdc(params.caller, params.lpVaultAddress, amt),
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "RequestLPDeposit",
          args: [params.tranche, amt, minShares],
        },
      },
    ];
  }

  buildRequestLPWithdraw(params: {
    caller: string;
    tranche: LPTranche;
    shares: bigint | string;
    minOutAusdc?: bigint | string;
  }): AdenaMessage[] {
    const shares = toPosBigInt(params.shares, "shares").toString();
    const minOut = toNonNegBigInt(params.minOutAusdc ?? 0n, "minOutAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "RequestLPWithdraw",
          args: [params.tranche, shares, minOut],
        },
      },
    ];
  }

  buildCancelExpiredLPRequest(caller: string, requestID: number | bigint): AdenaMessage[] {
    const id = toNonNegBigInt(requestID, "requestID").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller,
          send: "",
          pkg_path: this.config.engineRealm,
          func: "CancelExpiredLPRequest",
          args: [id],
        },
      },
    ];
  }

  buildFillRFQQuote(params: {
    caller: string;
    lpVaultAddress: string;
    quote: SignedRFQQuote;
    fillSizeUSD: bigint | string;
    takerReduceOnly: boolean;
    takerCollateralDelta: bigint | string;
    packedFeedObs?: string;
  }): AdenaMessage[] {
    const q = params.quote;
    if (!q.sig_hex || !q.maker) {
      throw new Error("Signed RFQ quote with maker and sig_hex is required");
    }
    const fillSize = toPosBigInt(params.fillSizeUSD, "fillSizeUSD");
    const collDelta = params.takerReduceOnly
      ? 0n
      : toNonNegBigInt(params.takerCollateralDelta, "takerCollateralDelta");
    const msgs: AdenaMessage[] = [];
    if (collDelta > 0n) {
      msgs.push(...this.buildApproveAusdc(params.caller, params.lpVaultAddress, collDelta));
    }
    msgs.push({
      type: "/vm.m_call",
      value: {
        caller: params.caller,
        send: "",
        pkg_path: this.config.engineRealm,
        func: "FillRFQQuote",
        args: [
          q.market_id,
          q.maker,
          String(q.maker_is_buy),
          String(q.maker_reduce_only),
          toNonNegBigInt(q.maker_collateral_bps, "maker_collateral_bps").toString(),
          toPosBigInt(q.quote_price, "quote_price").toString(),
          toPosBigInt(q.max_size_usd, "max_size_usd").toString(),
          toNonNegBigInt(q.min_size_usd, "min_size_usd").toString(),
          toNonNegBigInt(q.nonce, "nonce").toString(),
          toNonNegBigInt(q.expiry, "expiry").toString(),
          q.bound_taker ?? "",
          q.sig_hex,
          fillSize.toString(),
          String(params.takerReduceOnly),
          collDelta.toString(),
          params.packedFeedObs ?? q.packed_feed_obs ?? "",
        ],
      },
    });
    return msgs;
  }

  buildClaimUnpaidProfit(caller: string, maxAmountAusdc: bigint | string = 0n): AdenaMessage[] {
    const amt = toNonNegBigInt(maxAmountAusdc, "maxAmountAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller,
          send: "",
          pkg_path: this.config.vaultRealm,
          func: "ClaimUnpaidProfit",
          args: [amt],
        },
      },
    ];
  }

  buildBuyTreasuryUgnot(params: {
    caller: string;
    lpVaultAddress: string;
    ausdcAmount: bigint | string;
    minUgnotOut: bigint | string;
    packedGnotObs: string;
  }): AdenaMessage[] {
    const amt = toPosBigInt(params.ausdcAmount, "ausdcAmount").toString();
    const minOut = toNonNegBigInt(params.minUgnotOut, "minUgnotOut").toString();
    return [
      ...this.buildApproveAusdc(params.caller, params.lpVaultAddress, amt),
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.vaultRealm,
          func: "BuyTreasuryUgnot",
          args: [amt, minOut, params.packedGnotObs],
        },
      },
    ];
  }

  buildFaucetCall(caller: string): AdenaMessage[] {
    return [
      {
        type: "/vm.m_call",
        value: {
          caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Faucet",
          args: [],
        },
      },
    ];
  }

  buildGnokeyCallCommand(params: {
    pkgPath: string;
    func: string;
    args: string[];
    send?: string;
    keyName?: string;
  }): string {
    const parts = [
      "gnokey maketx call",
      `-pkgpath "${escapeShellArg(params.pkgPath)}"`,
      `-func "${escapeShellArg(params.func)}"`,
    ];
    const send = validateSendCoins(params.send);
    if (send) parts.push(`-send "${escapeShellArg(send)}"`);
    for (const a of params.args) parts.push(`-args="${escapeShellArg(a)}"`);
    const keyArg = params.keyName !== undefined ? `"${escapeShellArg(params.keyName)}"` : "<your-key>";
    parts.push(
      "-gas-fee 1000000ugnot",
      "-gas-wanted 60000000",
      "-max-deposit 10000000ugnot",
      `-chainid "${escapeShellArg(this.config.chainId)}"`,
      `-remote "${escapeShellArg(this.config.rpcUrl)}"`,
      "-broadcast",
      keyArg
    );
    return parts.join(" ");
  }
}
