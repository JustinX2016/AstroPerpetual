import type { BoltTickFrame, CandleBar, CollateralDenom, FeeMode, MarketInfo, NetworkConfig, PositionInfo, TickPoint } from "../types/perp";

export function quoteTokenSymbol(net?: Pick<NetworkConfig, "quoteSymbol">): string {
  return net?.quoteSymbol?.trim() || "aUSDC";
}

export function formatStableLabel(text: string, stableSym: string): string {
  return stableSym === "aUSDC" ? text : text.replace(/aUSDC/g, stableSym);
}

const PRICE_SCALE = 100_000_000n;
const TOKEN_SCALE = 1_000_000n;
const BPS_SCALE = 10_000n;
const MAX_UINT64 = (1n << 64n) - 1n;

export function toSafeBigInt(val: unknown): bigint {
  if (typeof val === "bigint") return val;
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return 0n;
    try {
      return BigInt(Math.trunc(val));
    } catch {
      return 0n;
    }
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^-?\d+$/.test(trimmed)) {
      try {
        return BigInt(trimmed);
      } catch {
        return 0n;
      }
    }
  }
  return 0n;
}

export function parseDecimalToBigInt(raw: string, decimals: number): bigint | null {
  if (typeof raw !== "string" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    return null;
  }
  const [intRaw = "", fracRaw = ""] = trimmed.split(".");
  if (fracRaw.length > 36) return null;
  const intPart = intRaw.replace(/^0+/, "") || "0";
  if (intPart.length > 30) return null;
  const fracPart = decimals === 0 ? "" : fracRaw.slice(0, decimals).padEnd(decimals, "0");
  try {
    const value = BigInt(intPart + fracPart);
    if (value < 0n || value > MAX_UINT64) return null;
    return value;
  } catch {
    return null;
  }
}

export function formatFixedFloor(raw: bigint, tokenDecimals: number, displayDecimals = tokenDecimals): string {
  const safeRaw = raw > 0n ? raw : 0n;
  const d = Math.max(0, Math.min(tokenDecimals, Math.trunc(displayDecimals)));
  const drop = tokenDecimals - d;
  const floored = drop > 0 ? safeRaw / 10n ** BigInt(drop) : safeRaw;
  if (d === 0) return floored.toString(10);
  const scaleDisp = 10n ** BigInt(d);
  const whole = floored / scaleDisp;
  const frac = (floored % scaleDisp).toString(10).padStart(d, "0").replace(/0+$/, "");
  return frac ? `${whole.toString(10)}.${frac}` : whole.toString(10);
}

export function formatUtcIso(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return "—";
  const d = new Date(tsSec * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString();
}

export function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r !== 0n && a < 0n ? q - 1n : q;
}

export function ceilDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r !== 0n && a > 0n ? q + 1n : q;
}

export function formatUsd8(raw: number | bigint | string, digits = 2): string {
  const n = Number(raw) / 1e8;
  if (!Number.isFinite(n)) return "$0.00";
  const sign = n < 0 ? "-" : "";
  return sign + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatCompactUsd8(raw: number | bigint | string): string {
  const n = Number(raw) / 1e8;
  if (!Number.isFinite(n)) return "$0";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatToken6(raw: number | bigint | string, digits = 2): string {
  const n = Number(raw) / 1e6;
  if (!Number.isFinite(n)) return "0.00";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatPrice(raw: number | bigint): string {
  const n = Number(raw) / 1e8;
  return formatPriceNum(n);
}

export function formatPriceNum(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "$0.00";
  const digits = n < 1 ? 5 : n < 20 ? 4 : 2;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function aggregateTicksToCandles(ticks: TickPoint[], bucketSec: number): CandleBar[] {
  if (!ticks.length || bucketSec <= 0) return [];
  const sorted = [...ticks].sort((a, b) => a.time - b.time || a.seq - b.seq);
  const buckets = new Map<number, CandleBar>();
  for (const pt of sorted) {
    if (pt.price <= 0 || pt.time <= 0) continue;
    const bucketTime = Math.floor(pt.time / bucketSec) * bucketSec;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: pt.price,
        high: pt.price,
        low: pt.price,
        close: pt.price,
      });
    } else {
      if (pt.price > existing.high) existing.high = pt.price;
      if (pt.price < existing.low) existing.low = pt.price;
      existing.close = pt.price;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Keeps only the trailing contiguous cluster of ticks whose timestamps differ by at most maxGapSec,
 * preventing steep diagonal jumps across long historical gaps (e.g., an old genesis round vs live SSE ticks).
 */
export function filterContinuousTicks(ticks: TickPoint[], maxGapSec = 1800): TickPoint[] {
  const clean = ticks
    .filter((t) => t && t.price > 0 && t.time > 0)
    .sort((a, b) => a.time - b.time || a.seq - b.seq);
  if (clean.length <= 1) return clean;
  let startIdx = 0;
  for (let i = clean.length - 1; i > 0; i--) {
    if (clean[i].time - clean[i - 1].time > maxGapSec) {
      startIdx = i;
      break;
    }
  }
  return clean.slice(startIdx);
}

export function previewExecution(params: {
  oraclePrice: number;
  market: MarketInfo;
  isLong: boolean;
  isIncrease: boolean;
  sizeDeltaUSD8: bigint;
}): { execPrice: bigint; impactBps: number } {
  const op = toSafeBigInt(Math.round(params.oraclePrice));
  const longOI = toSafeBigInt(params.market.long_size_usd);
  const shortOI = toSafeBigInt(params.market.short_size_usd);
  const skewScale = toSafeBigInt(params.market.skew_scale_usd);
  if (op <= 0n || params.sizeDeltaUSD8 <= 0n || skewScale <= 0n) {
    return { execPrice: op, impactBps: 0 };
  }
  const skewBefore = longOI - shortOI;
  const isBuy = params.isLong === params.isIncrease;
  const skewAfter = isBuy ? skewBefore + params.sizeDeltaUSD8 : skewBefore - params.sizeDeltaUSD8;
  const skewSum = skewBefore + skewAfter;
  const denom = 2n * skewScale;
  const rawBps = (skewSum * BPS_SCALE) / denom;
  const clampedBps = rawBps > 5000n ? 5000n : rawBps < -5000n ? -5000n : rawBps;
  const impactBps = Number(clampedBps);

  const absSkew = skewSum < 0n ? -skewSum : skewSum;
  const maxMag = (skewScale * 10_000n) / BPS_SCALE;
  const mag = absSkew > maxMag ? maxMag : absSkew;

  let execPrice = op;
  if (skewSum >= 0n) {
    const d = isBuy ? ceilDiv(mag * op, denom) : floorDiv(mag * op, denom);
    execPrice = op + d;
  } else {
    const d = isBuy ? floorDiv(mag * op, denom) : ceilDiv(mag * op, denom);
    execPrice = d >= op ? 1n : op - d;
  }
  return { execPrice, impactBps };
}

export function previewLiqPrice(params: {
  isLong: boolean;
  collateralDenom: CollateralDenom;
  collateralAmt6: bigint;
  sizeUSD8: bigint;
  entryPrice8: bigint;
  maintMarginBps: bigint;
  takerFeeBps: bigint;
  gnotPrice8: bigint;
  ugnotFactorBps: bigint;
}): number {
  const {
    isLong,
    collateralDenom,
    collateralAmt6,
    sizeUSD8,
    entryPrice8,
    maintMarginBps,
    takerFeeBps,
    gnotPrice8,
    ugnotFactorBps,
  } = params;
  if (entryPrice8 <= 0n || sizeUSD8 <= 0n) return 0;
  const sizeBase = floorDiv(sizeUSD8 * PRICE_SCALE, entryPrice8);
  if (sizeBase <= 0n) return 0;

  const collUSD =
    collateralDenom === "ausdc"
      ? collateralAmt6 * 100n
      : floorDiv(floorDiv(collateralAmt6 * gnotPrice8, TOKEN_SCALE) * ugnotFactorBps, BPS_SCALE);

  const maint = ceilDiv(sizeUSD8 * maintMarginBps, BPS_SCALE);
  const closeFee = ceilDiv(sizeUSD8 * takerFeeBps, BPS_SCALE);
  const netMargin = collUSD - closeFee;

  if (isLong) {
    const target = sizeUSD8 + maint - netMargin;
    if (target <= 0n) return 0;
    return Number(ceilDiv(target * PRICE_SCALE, sizeBase)) / 1e8;
  }
  const target = sizeUSD8 + netMargin - maint;
  if (target <= 0n) return 0;
  return Number(floorDiv(target * PRICE_SCALE, sizeBase)) / 1e8;
}

export function computePositionPnLUSD8(pos: PositionInfo, markPrice8: number): number {
  if (!Number.isFinite(markPrice8) || !markPrice8 || pos.size_base === 0) return 0;
  const base = toSafeBigInt(pos.size_base);
  const mp = toSafeBigInt(Math.round(markPrice8));
  const entry = toSafeBigInt(pos.size_usd);
  if (base <= 0n || mp <= 0n) return 0;
  if (pos.side === "LONG") {
    return Number(floorDiv(base * mp, PRICE_SCALE) - entry);
  }
  return Number(entry - ceilDiv(base * mp, PRICE_SCALE));
}

export interface SkewEdgeInfo {
  favorable: boolean;
  improvedBps: number;
  priceDiffUsd8: bigint;
  savingsUsd8: bigint;
}

export function evaluateSkewEdge(params: {
  oraclePrice8: bigint;
  execPrice8: bigint;
  sizeDeltaUSD8: bigint;
  isBuy: boolean;
}): SkewEdgeInfo {
  const { oraclePrice8, execPrice8, sizeDeltaUSD8, isBuy } = params;
  if (oraclePrice8 <= 0n || execPrice8 <= 0n) {
    return { favorable: false, improvedBps: 0, priceDiffUsd8: 0n, savingsUsd8: 0n };
  }
  const priceDiffUsd8 = isBuy ? oraclePrice8 - execPrice8 : execPrice8 - oraclePrice8;
  const favorable = priceDiffUsd8 > 0n;
  const improvedBps = favorable ? Math.max(0.01, (Number(priceDiffUsd8) / Number(oraclePrice8)) * 10_000) : 0;
  const savingsUsd8 = favorable && sizeDeltaUSD8 > 0n ? floorDiv(sizeDeltaUSD8 * priceDiffUsd8, oraclePrice8) : 0n;
  return { favorable, improvedBps, priceDiffUsd8, savingsUsd8 };
}

export interface FlashTargetPlan {
  tpPrice8: bigint;
  slPrice8: bigint;
  estNetProfitUsd8: bigint;
  estMaxLossUsd8: bigint;
  closeFeeUSD8: bigint;
  tpMovePct: number;
  slMovePct: number;
  tpUnreachable: boolean;
  slBeyondLiq: boolean;
}

export function computeFlashTargets(params: {
  isLong: boolean;
  entryPrice8: bigint;
  collUSD8: bigint;
  sizeDeltaUSD8: bigint;
  openFeeUSD8: bigint;
  takerFeeBps: number;
  tpRoiPct: number;
  slRoiPct: number;
  liqPriceUsd: number;
}): FlashTargetPlan {
  const { isLong, entryPrice8, collUSD8, sizeDeltaUSD8, openFeeUSD8, takerFeeBps, tpRoiPct, slRoiPct, liqPriceUsd } =
    params;

  if (entryPrice8 <= 0n || collUSD8 <= 0n || sizeDeltaUSD8 <= 0n) {
    return {
      tpPrice8: 0n,
      slPrice8: 0n,
      estNetProfitUsd8: 0n,
      estMaxLossUsd8: collUSD8 > 0n ? collUSD8 : 0n,
      closeFeeUSD8: 0n,
      tpMovePct: 0,
      slMovePct: 0,
      tpUnreachable: false,
      slBeyondLiq: false,
    };
  }

  const closeFeeUSD8 = ceilDiv(sizeDeltaUSD8 * toSafeBigInt(takerFeeBps), BPS_SCALE);
  const targetGrossProfit = (collUSD8 * toSafeBigInt(tpRoiPct)) / 100n;
  const tpDelta = ceilDiv(entryPrice8 * targetGrossProfit, sizeDeltaUSD8);

  let tpPrice8 = 0n;
  let tpUnreachable = false;
  if (isLong) {
    tpPrice8 = entryPrice8 + tpDelta;
  } else if (tpDelta >= entryPrice8) {
    tpPrice8 = 0n;
    tpUnreachable = true;
  } else {
    tpPrice8 = entryPrice8 - tpDelta;
  }

  const estNetProfitUsd8 = tpUnreachable ? 0n : targetGrossProfit - openFeeUSD8 - closeFeeUSD8;
  const tpMovePct = tpUnreachable ? 0 : (Number(tpDelta) / Number(entryPrice8)) * 100;

  let slPrice8 = 0n;
  let slBeyondLiq = false;
  let slMovePct = 0;
  let estMaxLossUsd8 = collUSD8;

  if (slRoiPct > 0) {
    const targetGrossLoss = (collUSD8 * toSafeBigInt(slRoiPct)) / 100n;
    const slDelta = floorDiv(entryPrice8 * targetGrossLoss, sizeDeltaUSD8);
    const cand = isLong ? (slDelta >= entryPrice8 ? 0n : entryPrice8 - slDelta) : entryPrice8 + slDelta;
    const candUsd = Number(cand) / 1e8;
    const crossedLiq = liqPriceUsd > 0 && (isLong ? candUsd <= liqPriceUsd : candUsd >= liqPriceUsd);

    if (cand === 0n || crossedLiq) {
      slBeyondLiq = true;
      slPrice8 = 0n;
      estMaxLossUsd8 = collUSD8;
    } else {
      slPrice8 = cand;
      slMovePct = (Number(slDelta) / Number(entryPrice8)) * 100;
      const rawLoss = targetGrossLoss + openFeeUSD8 + closeFeeUSD8;
      estMaxLossUsd8 = rawLoss > collUSD8 ? collUSD8 : rawLoss;
    }
  }

  return {
    tpPrice8,
    slPrice8,
    estNetProfitUsd8,
    estMaxLossUsd8,
    closeFeeUSD8,
    tpMovePct,
    slMovePct,
    tpUnreachable,
    slBeyondLiq,
  };
}

export function isRatioMarket(market?: MarketInfo): boolean {
  return Boolean(market?.is_ratio || market?.quote_feed_id);
}

export function marketQuoteSymbol(market?: MarketInfo): string {
  if (!market || !isRatioMarket(market)) return "USD";
  if (market.quote_feed_id) {
    const leg = market.quote_feed_id.split("/")[0]?.trim();
    if (leg) return leg.toUpperCase();
  }
  const segs = market.market_id.split(/[-/]/);
  return segs[1]?.toUpperCase() || "USD";
}

export function formatMarketPriceNum(price: number, market?: MarketInfo, includeQuote = false): string {
  if (!isRatioMarket(market)) {
    return formatPriceNum(price);
  }
  if (!Number.isFinite(price) || price <= 0) return "0.00";
  const digits = price < 0.01 ? 6 : price < 1 ? 5 : price < 20 ? 4 : 2;
  const base = price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return includeQuote ? `${base} ${marketQuoteSymbol(market)}` : base;
}

export function formatMarketPrice(raw8: number | bigint, market?: MarketInfo, includeQuote = false): string {
  const n = Number(raw8) / 1e8;
  if (!Number.isFinite(n) || n <= 0) return isRatioMarket(market) ? "—" : "$0.00";
  if (!isRatioMarket(market)) {
    return formatPrice(raw8);
  }
  return formatMarketPriceNum(n, market, includeQuote);
}

export function deriveMarketTick(
  market: MarketInfo | undefined,
  ticksByFeed: Record<string, BoltTickFrame>
): BoltTickFrame | undefined {
  if (!market) return undefined;
  if (!isRatioMarket(market)) {
    return ticksByFeed[market.feed_id];
  }
  const base = ticksByFeed[market.feed_id];
  const quote = market.quote_feed_id ? ticksByFeed[market.quote_feed_id] : undefined;
  if (!base || !quote || base.mark_price <= 0 || quote.mark_price <= 0) {
    return undefined;
  }
  const baseMark = toSafeBigInt(base.mark_price);
  const quoteMark = toSafeBigInt(quote.mark_price);
  if (baseMark <= 0n || quoteMark <= 0n) return undefined;
  const mark = (baseMark * PRICE_SCALE) / quoteMark;
  if (mark <= 0n) return undefined;

  const qAsk = toSafeBigInt(quote.ask_price > 0 ? quote.ask_price : quote.mark_price);
  const bBid = toSafeBigInt(base.bid_price > 0 ? base.bid_price : base.mark_price);
  const bid = qAsk > 0n ? (bBid * PRICE_SCALE) / qAsk : mark;

  const qBid = toSafeBigInt(quote.bid_price > 0 ? quote.bid_price : quote.mark_price);
  const bAsk = toSafeBigInt(base.ask_price > 0 ? base.ask_price : base.mark_price);
  const ask = qBid > 0n ? ceilDiv(bAsk * PRICE_SCALE, qBid) : mark;

  const timestamp = Math.min(base.timestamp, quote.timestamp);
  const maxSkew = market.max_leg_skew_sec ?? 0;
  const quorum_met = Boolean(
    base.quorum_met &&
      quote.quorum_met &&
      (maxSkew === 0 || Math.abs(base.timestamp - quote.timestamp) <= maxSkew)
  );
  const packed_observations =
    base.packed_observations && quote.packed_observations && market.quote_feed_id
      ? `${market.feed_id}|${base.packed_observations}\n${market.quote_feed_id}|${quote.packed_observations}`
      : "";

  return {
    feed_id: market.feed_key || `${market.feed_id}:${market.quote_feed_id}`,
    decimals: 8,
    mark_price: Number(mark),
    bid_price: Number(bid > 0n ? bid : mark),
    ask_price: Number(ask > 0n ? ask : mark),
    timestamp,
    threshold: Math.max(base.threshold, quote.threshold),
    signer_count: Math.min(base.signer_count, quote.signer_count),
    quorum_met,
    packed_observations,
  };
}

export function deriveMarketTickHistory(
  market: MarketInfo | undefined,
  historyByFeed: Record<string, TickPoint[]>
): TickPoint[] {
  if (!market) return [];
  const baseHist = historyByFeed[market.feed_id] ?? [];
  if (!isRatioMarket(market)) {
    return baseHist;
  }
  const quoteHist = market.quote_feed_id ? (historyByFeed[market.quote_feed_id] ?? []) : [];
  if (!baseHist.length || !quoteHist.length) return [];

  const out: TickPoint[] = [];
  let j = 0;
  for (let i = 0; i < baseHist.length; i++) {
    const b = baseHist[i];
    if (b.price <= 0 || b.time <= 0) continue;
    while (j + 1 < quoteHist.length && quoteHist[j + 1].time <= b.time) {
      j++;
    }
    const q = quoteHist[j];
    if (!q || q.price <= 0) continue;
    if (q.time > b.time && q.time - b.time > 300) continue;
    const price = b.price / q.price;
    const qAsk = q.ask > 0 ? q.ask : q.price;
    const qBid = q.bid > 0 ? q.bid : q.price;
    const bBid = b.bid > 0 ? b.bid : b.price;
    const bAsk = b.ask > 0 ? b.ask : b.price;
    out.push({
      time: b.time,
      price,
      bid: bBid / qAsk,
      ask: bAsk / qBid,
      signers: Math.min(b.signers, q.signers),
      threshold: Math.max(b.threshold, q.threshold),
      seq: b.seq,
    });
  }
  return out;
}

export function softMaintMarginBps(market?: MarketInfo): number {
  const factor = market?.soft_liq_factor_bps ?? 0;
  if (!market || factor <= 10_000) return 0;
  return Math.ceil((market.maint_margin_bps * factor) / 10_000);
}

export function previewSoftLiqPrice(params: {
  market?: MarketInfo;
  isLong: boolean;
  collateralDenom: CollateralDenom;
  collateralAmt6: bigint;
  sizeUSD8: bigint;
  entryPrice8: bigint;
  gnotPrice8: bigint;
  ugnotFactorBps: bigint;
}): number {
  const { market, ...rest } = params;
  const softMMR = softMaintMarginBps(market);
  if (!market || softMMR <= market.maint_margin_bps) return 0;
  return previewLiqPrice({
    ...rest,
    maintMarginBps: toSafeBigInt(softMMR),
    takerFeeBps: toSafeBigInt(market.taker_fee_bps),
  });
}

export function previewCounterSkewFee(params: {
  market: MarketInfo;
  feeMode: FeeMode;
  notionalUsd8: bigint;
  isBuy: boolean;
  sizeDeltaUsd8: bigint;
  isIncrease?: boolean;
}): {
  baseFeeUsd8: bigint;
  feeUsd8: bigint;
  feeWaivedUsd8: bigint;
  makerRebateUsd8: bigint;
  reducingUsd8: bigint;
  fullCounterSkew: boolean;
} {
  const { market, feeMode, notionalUsd8, isBuy, sizeDeltaUsd8, isIncrease = true } = params;
  const longOI = toSafeBigInt(market.long_size_usd);
  const shortOI = toSafeBigInt(market.short_size_usd);
  const skew = longOI - shortOI;
  let reducingUsd8 = 0n;
  if (sizeDeltaUsd8 > 0n) {
    if (skew > 0n && !isBuy) {
      reducingUsd8 = sizeDeltaUsd8 > skew ? skew : sizeDeltaUsd8;
    } else if (skew < 0n && isBuy) {
      const absSkew = -skew;
      reducingUsd8 = sizeDeltaUsd8 > absSkew ? absSkew : sizeDeltaUsd8;
    }
  }

  if (feeMode === "PNL_SHARE" || notionalUsd8 <= 0n) {
    return {
      baseFeeUsd8: 0n,
      feeUsd8: 0n,
      feeWaivedUsd8: 0n,
      makerRebateUsd8: 0n,
      reducingUsd8,
      fullCounterSkew: false,
    };
  }

  const takerBps = toSafeBigInt(market.taker_fee_bps);
  const baseFeeUsd8 = ceilDiv(notionalUsd8 * takerBps, BPS_SCALE);
  // P1 hardening: close counter-skew fee waiver & maker rebate removed (opens only)
  if (!isIncrease) {
    return {
      baseFeeUsd8,
      feeUsd8: baseFeeUsd8,
      feeWaivedUsd8: 0n,
      makerRebateUsd8: 0n,
      reducingUsd8,
      fullCounterSkew: false,
    };
  }
  const discountBps = toSafeBigInt(Math.max(0, Math.min(market.counter_skew_fee_discount_bps ?? 0, 10_000)));
  const makerBps = toSafeBigInt(Math.max(0, market.counter_skew_maker_rebate_bps ?? 0));

  if (reducingUsd8 === 0n || (discountBps === 0n && makerBps === 0n)) {
    return {
      baseFeeUsd8,
      feeUsd8: baseFeeUsd8,
      feeWaivedUsd8: 0n,
      makerRebateUsd8: 0n,
      reducingUsd8,
      fullCounterSkew: false,
    };
  }

  let eligible = sizeDeltaUsd8 > 0n ? floorDiv(notionalUsd8 * reducingUsd8, sizeDeltaUsd8) : 0n;
  if (eligible > notionalUsd8) eligible = notionalUsd8;
  const nonRed = notionalUsd8 - eligible;
  const nonRedFee = ceilDiv(nonRed * takerBps, BPS_SCALE);
  const keepBps = BPS_SCALE - discountBps;
  const redFee = keepBps > 0n && takerBps > 0n ? ceilDiv(eligible * takerBps * keepBps, BPS_SCALE * BPS_SCALE) : 0n;
  const rawFee = nonRedFee + redFee;
  const feeUsd8 = rawFee > baseFeeUsd8 ? baseFeeUsd8 : rawFee;
  const feeWaivedUsd8 = baseFeeUsd8 > feeUsd8 ? baseFeeUsd8 - feeUsd8 : 0n;
  const makerRebateUsd8 = discountBps === BPS_SCALE && makerBps > 0n ? floorDiv(eligible * makerBps, BPS_SCALE) : 0n;

  return {
    baseFeeUsd8,
    feeUsd8,
    feeWaivedUsd8,
    makerRebateUsd8,
    reducingUsd8,
    fullCounterSkew: reducingUsd8 === sizeDeltaUsd8,
  };
}

export function splitTrancheWeighted(params: {
  amount: bigint;
  seniorPoolAmt: bigint;
  juniorPoolAmt: bigint;
  seniorWeightBps: bigint;
  minJuniorRatioBps: bigint;
  hasSenior: boolean;
  hasJunior: boolean;
}): { seniorAmt: bigint; juniorAmt: bigint; effWeightBps: bigint; recapThrottled: boolean; juniorOnly: boolean } {
  const { amount, seniorPoolAmt, juniorPoolAmt, seniorWeightBps, minJuniorRatioBps, hasSenior, hasJunior } = params;
  if (!hasSenior) {
    return { seniorAmt: 0n, juniorAmt: amount, effWeightBps: 0n, recapThrottled: false, juniorOnly: true };
  }
  if (hasSenior && !hasJunior) {
    return { seniorAmt: amount, juniorAmt: 0n, effWeightBps: BPS_SCALE, recapThrottled: false, juniorOnly: false };
  }
  if (seniorPoolAmt <= 0n) {
    return { seniorAmt: 0n, juniorAmt: amount, effWeightBps: 0n, recapThrottled: false, juniorOnly: true };
  }
  if (juniorPoolAmt <= 0n) {
    return { seniorAmt: amount, juniorAmt: 0n, effWeightBps: seniorWeightBps, recapThrottled: false, juniorOnly: false };
  }

  let effWeight = seniorWeightBps > BPS_SCALE ? BPS_SCALE : seniorWeightBps < 0n ? 0n : seniorWeightBps;
  let recapThrottled = false;
  let juniorOnly = false;

  if (minJuniorRatioBps > 0n && effWeight > 0n) {
    const total = seniorPoolAmt + juniorPoolAmt;
    const jrScaled = juniorPoolAmt * BPS_SCALE;
    const minScaled = total * minJuniorRatioBps;
    if (jrScaled <= minScaled) {
      effWeight = 0n;
      recapThrottled = true;
      juniorOnly = true;
    } else {
      const half = minJuniorRatioBps / 2n;
      const bufBps = minJuniorRatioBps + half > BPS_SCALE ? BPS_SCALE : minJuniorRatioBps + half;
      const bufScaled = total * bufBps;
      if (jrScaled < bufScaled && bufScaled > minScaled) {
        const above = jrScaled - minScaled;
        const band = bufScaled - minScaled;
        effWeight = floorDiv(above * effWeight, band);
        recapThrottled = true;
      }
    }
  }

  if (amount <= 0n) {
    const srW = seniorPoolAmt * effWeight;
    const jrW = juniorPoolAmt * BPS_SCALE;
    const totW = srW + jrW;
    if (totW <= 0n) {
      return { seniorAmt: 0n, juniorAmt: 0n, effWeightBps: effWeight, recapThrottled, juniorOnly };
    }
    return { seniorAmt: 0n, juniorAmt: 0n, effWeightBps: effWeight, recapThrottled, juniorOnly };
  }

  const srW = seniorPoolAmt * effWeight;
  const jrW = juniorPoolAmt * BPS_SCALE;
  const totW = srW + jrW;
  if (totW <= 0n) {
    return { seniorAmt: 0n, juniorAmt: amount, effWeightBps: effWeight, recapThrottled, juniorOnly };
  }
  let srAmt = floorDiv(srW * amount, totW);
  if (srAmt > amount) srAmt = amount;
  return { seniorAmt: srAmt, juniorAmt: amount - srAmt, effWeightBps: effWeight, recapThrottled, juniorOnly };
}

export function computeEffectiveTrancheShareBps(params: {
  seniorPool: bigint;
  juniorPool: bigint;
  seniorWeightBps: bigint;
  minJuniorRatioBps: bigint;
  hasSenior: boolean;
  hasJunior: boolean;
}): { seniorEffBps: number; juniorEffBps: number; effWeightBps: number; recapThrottled: boolean; juniorOnly: boolean } {
  const res = splitTrancheWeighted({
    amount: 10_000n,
    seniorPoolAmt: params.seniorPool,
    juniorPoolAmt: params.juniorPool,
    seniorWeightBps: params.seniorWeightBps,
    minJuniorRatioBps: params.minJuniorRatioBps,
    hasSenior: params.hasSenior,
    hasJunior: params.hasJunior,
  });
  return {
    seniorEffBps: Number(res.seniorAmt),
    juniorEffBps: Number(res.juniorAmt),
    effWeightBps: Number(res.effWeightBps),
    recapThrottled: res.recapThrottled,
    juniorOnly: res.juniorOnly,
  };
}

export function computeVaultUtilization(
  markets: MarketInfo[],
  lpPoolAusdc: number,
  maxUtilBps = 8000
): {
  netSkewUsd8: number;
  grossOiUsd8: number;
  netCapUsd8: number;
  grossCapUsd8: number;
  netPct: number;
  grossPct: number;
} {
  let netSkewUsd8 = 0;
  let grossOiUsd8 = 0;
  for (const m of markets) {
    netSkewUsd8 += Math.abs(m.long_size_usd - m.short_size_usd);
    grossOiUsd8 += m.long_size_usd + m.short_size_usd;
  }
  const poolUsd8 = Math.max(0, lpPoolAusdc) * 100;
  const maxRate = Math.max(0.01, maxUtilBps / 10_000);
  const netCapUsd8 = poolUsd8 * maxRate;
  const grossCapUsd8 = poolUsd8 * (maxRate * 2); // MaxGrossUtilizationFactor = 2 (e.g. 160%)
  const netPct = poolUsd8 > 0 ? (netSkewUsd8 / poolUsd8) * 100 : 0;
  const grossPct = poolUsd8 > 0 ? (grossOiUsd8 / poolUsd8) * 100 : 0;
  return { netSkewUsd8, grossOiUsd8, netCapUsd8, grossCapUsd8, netPct, grossPct };
}

export function computeTrancheEquitiesUsd(params: {
  seniorPoolUsd8: bigint;
  juniorPoolUsd8: bigint;
  netTraderUpnlUsd8: bigint;
  seniorPnlGainShareBps: number;
  hasSenior: boolean;
  hasJunior: boolean;
}): { seniorEqUsd8: bigint; juniorEqUsd8: bigint } {
  const { seniorPoolUsd8, juniorPoolUsd8, netTraderUpnlUsd8, seniorPnlGainShareBps, hasSenior, hasJunior } = params;
  const totalEq = (() => {
    const raw = seniorPoolUsd8 + juniorPoolUsd8 - netTraderUpnlUsd8;
    return raw > 0n ? raw : 0n;
  })();
  if (!hasSenior) {
    return { seniorEqUsd8: 0n, juniorEqUsd8: totalEq };
  }
  if (!hasJunior) {
    return { seniorEqUsd8: totalEq, juniorEqUsd8: 0n };
  }
  if (netTraderUpnlUsd8 === 0n) {
    return { seniorEqUsd8: seniorPoolUsd8, juniorEqUsd8: juniorPoolUsd8 };
  }
  if (netTraderUpnlUsd8 > 0n) {
    if (netTraderUpnlUsd8 <= juniorPoolUsd8) {
      return { seniorEqUsd8: seniorPoolUsd8, juniorEqUsd8: juniorPoolUsd8 - netTraderUpnlUsd8 };
    }
    const rem = netTraderUpnlUsd8 - juniorPoolUsd8;
    return {
      seniorEqUsd8: rem >= seniorPoolUsd8 ? 0n : seniorPoolUsd8 - rem,
      juniorEqUsd8: 0n,
    };
  }
  const gain = -netTraderUpnlUsd8;
  const bps = toSafeBigInt(Math.max(0, Math.min(seniorPnlGainShareBps, 10_000)));
  const { seniorAmt: sGain, juniorAmt: jGain } = splitTrancheWeighted({
    amount: gain,
    seniorPoolAmt: seniorPoolUsd8,
    juniorPoolAmt: juniorPoolUsd8,
    seniorWeightBps: bps,
    minJuniorRatioBps: 0n,
    hasSenior: true,
    hasJunior: true,
  });
  return {
    seniorEqUsd8: seniorPoolUsd8 + sGain,
    juniorEqUsd8: juniorPoolUsd8 + jGain,
  };
}
