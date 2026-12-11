import { validateSendCoins } from "./math.js";
import type {
  AdenaMessage,
  AstroPerpConfig,
  BoltTickFrame,
  CollateralDenom,
  EngineState,
  MarketInfo,
  OrderType,
  PendingOrderInfo,
  PositionInfo,
  Side,
  SolvencySnapshot,
  TradeRecordInfo,
  VaultState,
} from "./types.js";

export const ONYX_PERP_PRESET: AstroPerpConfig = {
  chainId: "onyx-1",
  rpcUrl: "https://gno.rpc.testnet.cumulo.me:443",
  engineRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v2/engine",
  vaultRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v2/lp_vault",
  ausdcRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v2/ausdc",
  adapterRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astroperp_v2/oracle_adapter",
  oracleRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/oracle_v2",
  boltUrl: "https://astro-oracle-six.vercel.app/api/bolt",
  aggregatorUrl: "https://astro-oracle-six.vercel.app/api/pull",
  porRealm: "gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/astrooracle/por",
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

export class AstroPerpClient {
  readonly config: AstroPerpConfig;
  private readonly timeoutMs: number;

  constructor(config: AstroPerpConfig) {
    this.config = {
      ...config,
      rpcUrl: config.rpcUrl.replace(/\/+$/, ""),
      boltUrl: config.boltUrl?.replace(/\/+$/, ""),
      aggregatorUrl: config.aggregatorUrl?.replace(/\/+$/, ""),
    };
    this.timeoutMs = config.requestTimeoutMs ?? 8000;
  }

  static forOnyx(overrides: Partial<AstroPerpConfig> = {}): AstroPerpClient {
    return new AstroPerpClient({ ...ONYX_PERP_PRESET, ...overrides });
  }

  async qevalRaw(expr: string): Promise<string> {
    const res = await fetch(this.config.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "astroperp",
        method: "abci_query",
        params: { path: "vm/qeval", data: encodeBase64(expr) },
      }),
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const payload = (await res.json()) as {
      result?: { response?: { ResponseBase?: { Data?: string; Error?: unknown } } };
      error?: { message?: string };
    };
    if (payload.error?.message) throw new Error(payload.error.message);
    const rb = payload.result?.response?.ResponseBase;
    if (rb?.Error) throw new Error(`qeval error: ${JSON.stringify(rb.Error)}`);
    if (!rb?.Data) throw new Error("empty qeval response");
    return decodeBase64(rb.Data);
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

  buildApproveAndCreateOrder(params: {
    caller: string;
    lpVaultAddress: string;
    marketID: string;
    side: Side;
    orderType: OrderType;
    reduceOnly: boolean;
    collateralDenom: CollateralDenom;
    collateralDelta: bigint | string;
    sizeDeltaUSD: bigint | string;
    triggerPrice?: bigint | string;
    acceptablePrice: bigint | string;
    execFeeUgnot?: bigint | string;
  }): AdenaMessage[] {
    const rawCollDelta = toNonNegBigInt(params.collateralDelta, "collateralDelta");
    const collDelta = params.reduceOnly ? 0n : rawCollDelta;
    const sizeDeltaUSD = toNonNegBigInt(params.sizeDeltaUSD, "sizeDeltaUSD");
    const triggerPrice = toNonNegBigInt(params.triggerPrice ?? 0n, "triggerPrice");
    const acceptablePrice = toNonNegBigInt(params.acceptablePrice, "acceptablePrice");
    const execFee = toNonNegBigInt(params.execFeeUgnot ?? 100_000n, "execFeeUgnot");
    const messages: AdenaMessage[] = [];

    if (!params.reduceOnly && params.collateralDenom === "ausdc" && collDelta > 0n) {
      messages.push({
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Approve",
          args: [params.lpVaultAddress, collDelta.toString()],
        },
      });
    }

    const totalUgnotSend =
      !params.reduceOnly && params.collateralDenom === "ugnot" ? collDelta + execFee : execFee;

    messages.push({
      type: "/vm.m_call",
      value: {
        caller: params.caller,
        send: validateSendCoins(`${totalUgnotSend.toString()}ugnot`),
        pkg_path: this.config.engineRealm,
        func: "CreateOrder",
        args: [
          params.marketID,
          params.side,
          params.orderType,
          String(params.reduceOnly),
          params.collateralDenom,
          collDelta.toString(),
          sizeDeltaUSD.toString(),
          triggerPrice.toString(),
          acceptablePrice.toString(),
        ],
      },
    });
    return messages;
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
    const amt = toNonNegBigInt(params.amount, "amount");
    const msgs: AdenaMessage[] = [];
    if (params.collateralDenom === "ausdc") {
      msgs.push({
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Approve",
          args: [params.lpVaultAddress, amt.toString()],
        },
      });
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
    const amt = toNonNegBigInt(params.amount, "amount");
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
    const amt = toNonNegBigInt(params.amountAusdc, "amountAusdc").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Approve",
          args: [params.lpVaultAddress, amt],
        },
      },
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
    const shares = toNonNegBigInt(params.sharesAlp, "sharesAlp").toString();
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

  buildBuyTreasuryUgnot(params: {
    caller: string;
    lpVaultAddress: string;
    ausdcAmount: bigint | string;
    minUgnotOut: bigint | string;
    packedGnotObs: string;
  }): AdenaMessage[] {
    const amt = toNonNegBigInt(params.ausdcAmount, "ausdcAmount").toString();
    const minOut = toNonNegBigInt(params.minUgnotOut, "minUgnotOut").toString();
    return [
      {
        type: "/vm.m_call",
        value: {
          caller: params.caller,
          send: "",
          pkg_path: this.config.ausdcRealm,
          func: "Approve",
          args: [params.lpVaultAddress, amt],
        },
      },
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
    for (const a of params.args) parts.push(`-args "${escapeShellArg(a)}"`);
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
