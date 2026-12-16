import type { CollateralDenom, Side } from "./types.js";

const PRICE_SCALE = 100_000_000n;
const TOKEN_SCALE = 1_000_000n;
const BPS_SCALE = 10_000n;

function pow10(exp: number): bigint {
  if (!Number.isInteger(exp) || exp < 0 || exp > 36) {
    throw new RangeError(`Invalid decimal exponent: ${exp}`);
  }
  let res = 1n;
  for (let i = 0; i < exp; i++) res *= 10n;
  return res;
}

/** Exact signed floor division: floor(a / b) for b > 0. */
export function floorDivBigInt(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new RangeError("floorDivBigInt divisor must be > 0");
  const q = a / b;
  const r = a % b;
  if (r !== 0n && a < 0n) return q - 1n;
  return q;
}

/** Exact signed ceil division: ceil(a / b) for b > 0. */
export function ceilDivBigInt(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new RangeError("ceilDivBigInt divisor must be > 0");
  const q = a / b;
  const r = a % b;
  if (r !== 0n && a > 0n) return q + 1n;
  return q;
}

export function formatFixedBigInt(value: bigint | number | string, decimals = 8): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new RangeError(`Invalid decimal places: ${decimals}`);
  }
  const v = typeof value === "bigint" ? value : BigInt(value);
  const neg = v < 0n;
  const abs = (neg ? -v : v).toString(10);
  if (decimals === 0) return neg ? `-${abs}` : abs;
  const body =
    abs.length <= decimals
      ? `0.${"0".repeat(decimals - abs.length)}${abs}`
      : `${abs.slice(0, abs.length - decimals)}.${abs.slice(abs.length - decimals)}`;
  return neg ? `-${body}` : body;
}

export function parseFixedBigInt(input: string, decimals = 8): bigint {
  const trimmed = input.trim();
  const m = trimmed.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!m) throw new RangeError(`Invalid decimal value: "${input}"`);
  const sign = m[1] === "-" ? -1n : 1n;
  const frac = m[3] ?? "";
  if (frac.length > decimals) {
    throw new RangeError(`Too many fractional digits: max ${decimals}`);
  }
  const raw = BigInt(`${m[2]}${frac.padEnd(decimals, "0")}`);
  return raw === 0n ? 0n : sign * raw;
}

const VALID_COINS_RE = /^\d+[a-z][a-z0-9/]{1,63}(,\d+[a-z][a-z0-9/]{1,63})*$/;

export function validateSendCoins(send?: string): string {
  const clean = (send ?? "").trim();
  if (!clean) return "";
  if (!VALID_COINS_RE.test(clean)) {
    throw new Error(`Invalid Gno coin string: "${send}"`);
  }
  return clean;
}

/** Exact midpoint skew price impact matching p/astroperp/math.ExecutionPrice. */
export function priceFromSkewRange(
  oraclePrice: bigint,
  skewBefore: bigint,
  skewAfter: bigint,
  skewScaleUSD: bigint,
  isBuy: boolean
): { execPrice: bigint; impactBps: bigint } {
  if (oraclePrice <= 0n || skewScaleUSD <= 0n) {
    return { execPrice: oraclePrice, impactBps: 0n };
  }
  const skewSum = skewBefore + skewAfter;
  const denom = 2n * skewScaleUSD;

  let impactBps = (skewSum * BPS_SCALE) / denom;
  if (impactBps < -5000n) impactBps = -5000n;
  if (impactBps > 5000n) impactBps = 5000n;

  const maxSkewMag = (skewScaleUSD * 10_000n) / BPS_SCALE;
  const absSkew = skewSum < 0n ? -skewSum : skewSum;
  const clampedMag = absSkew > maxSkewMag ? maxSkewMag : absSkew;

  let execPrice = oraclePrice;
  if (skewSum >= 0n) {
    const delta = isBuy
      ? ceilDivBigInt(clampedMag * oraclePrice, denom)
      : floorDivBigInt(clampedMag * oraclePrice, denom);
    execPrice = oraclePrice + delta;
  } else {
    const delta = isBuy
      ? floorDivBigInt(clampedMag * oraclePrice, denom)
      : ceilDivBigInt(clampedMag * oraclePrice, denom);
    execPrice = delta >= oraclePrice ? 1n : oraclePrice - delta;
  }
  return { execPrice, impactBps };
}

/** Mirrors p/astroperp/math.ExecutionPrice skew midpoint formula. */
export function estimateExecutionPrice(params: {
  oraclePrice: bigint;
  longOI: bigint;
  shortOI: bigint;
  sizeDeltaUSD: bigint;
  isLong: boolean;
  isIncrease: boolean;
  skewScaleUSD: bigint;
}): { execPrice: bigint; impactBps: bigint } {
  const { oraclePrice, longOI, shortOI, sizeDeltaUSD, isLong, isIncrease, skewScaleUSD } = params;
  if (oraclePrice <= 0n || sizeDeltaUSD <= 0n || skewScaleUSD <= 0n) {
    return { execPrice: oraclePrice, impactBps: 0n };
  }
  const skewBefore = longOI - shortOI;
  const isBuy = isLong === isIncrease;
  const skewAfter = isBuy ? skewBefore + sizeDeltaUSD : skewBefore - sizeDeltaUSD;
  return priceFromSkewRange(oraclePrice, skewBefore, skewAfter, skewScaleUSD, isBuy);
}

/** Computes synthetic ratio price (basePrice * 1e8 / quotePrice). */
export function computeRatioPrice(basePrice: bigint, quotePrice: bigint): bigint {
  if (basePrice <= 0n || quotePrice <= 0n) {
    throw new RangeError("basePrice and quotePrice must be > 0");
  }
  const out = (basePrice * PRICE_SCALE) / quotePrice;
  if (out <= 0n) {
    throw new RangeError("computed ratio price rounds to 0");
  }
  return out;
}

/** Computes closing fee under PNL_SHARE mode: max(baseCloseFee, ceil(netPnL * pnlShareBps / 10000)). */
export function computePnLShareCloseFee(
  sizeUSD: bigint,
  netPnLBeforeFee: bigint,
  takerFeeBps: bigint,
  pnlShareBps: bigint
): bigint {
  const baseFee = ceilDivBigInt(sizeUSD * takerFeeBps, BPS_SCALE);
  if (netPnLBeforeFee <= 0n || pnlShareBps <= 0n) {
    return baseFee;
  }
  const shareFee = ceilDivBigInt(netPnLBeforeFee * pnlShareBps, BPS_SCALE);
  return shareFee > baseFee ? shareFee : baseFee;
}

/** Full position health evaluation (supports PNL_SHARE, funding/borrow owed, and soft partial liquidation MMR). */
export function evaluatePosition(params: {
  side: Side;
  collateralDenom: CollateralDenom;
  collateralAmt: bigint;
  sizeUSD: bigint;
  sizeBase: bigint;
  markPrice: bigint;
  maintMarginBps: bigint;
  takerFeeBps: bigint;
  feeMode?: "STANDARD" | "PNL_SHARE";
  pnlShareBps?: bigint;
  fundingOwedUSD?: bigint;
  borrowOwedUSD?: bigint;
  softLiqFactorBps?: bigint;
  gnotPriceUSD?: bigint;
  ugnotFactorBps?: bigint;
}): {
  collateralUSD: bigint;
  unrealizedPnL: bigint;
  closeFeeUSD: bigint;
  equityUSD: bigint;
  hardMaintUSD: bigint;
  softMaintUSD: bigint;
  isLiquidatable: boolean;
  isSoftLiquidatable: boolean;
} {
  const {
    side,
    collateralDenom,
    collateralAmt,
    sizeUSD,
    sizeBase,
    markPrice,
    maintMarginBps,
    takerFeeBps,
    feeMode = "STANDARD",
    pnlShareBps = 2000n,
    fundingOwedUSD = 0n,
    borrowOwedUSD = 0n,
    softLiqFactorBps = 10000n,
    gnotPriceUSD = 0n,
    ugnotFactorBps = 8500n,
  } = params;

  const baseEq = estimatePositionEquity({
    side,
    collateralDenom,
    collateralAmt,
    sizeUSD,
    sizeBase,
    markPrice,
    takerFeeBps,
    gnotPriceUSD,
    ugnotFactorBps,
  });
  const curNotional = ceilDivBigInt(sizeBase * markPrice, PRICE_SCALE);
  const netBeforeFee = baseEq.unrealizedPnL - fundingOwedUSD - borrowOwedUSD;
  const closeFeeUSD =
    feeMode === "PNL_SHARE"
      ? computePnLShareCloseFee(curNotional, netBeforeFee, takerFeeBps, pnlShareBps)
      : ceilDivBigInt(curNotional * takerFeeBps, BPS_SCALE);
  const equityUSD = baseEq.collateralUSD + netBeforeFee - closeFeeUSD;
  const maintBase = curNotional > sizeUSD ? curNotional : sizeUSD;
  const hardMaintUSD = ceilDivBigInt(maintBase * maintMarginBps, BPS_SCALE);
  const effSoftBps =
    softLiqFactorBps > BPS_SCALE ? ceilDivBigInt(maintMarginBps * softLiqFactorBps, BPS_SCALE) : maintMarginBps;
  const softMaintUSD = ceilDivBigInt(maintBase * effSoftBps, BPS_SCALE);

  return {
    collateralUSD: baseEq.collateralUSD,
    unrealizedPnL: baseEq.unrealizedPnL,
    closeFeeUSD,
    equityUSD,
    hardMaintUSD,
    softMaintUSD,
    isLiquidatable: equityUSD <= hardMaintUSD,
    isSoftLiquidatable: equityUSD <= softMaintUSD,
  };
}

export function estimatePositionEquity(params: {
  side: Side;
  collateralDenom: CollateralDenom;
  collateralAmt: bigint;
  sizeUSD: bigint;
  sizeBase: bigint;
  markPrice: bigint;
  takerFeeBps: bigint;
  gnotPriceUSD?: bigint;
  ugnotFactorBps?: bigint;
}): { unrealizedPnL: bigint; collateralUSD: bigint; equityUSD: bigint } {
  const {
    side,
    collateralDenom,
    collateralAmt,
    sizeUSD,
    sizeBase,
    markPrice,
    takerFeeBps,
    gnotPriceUSD = 0n,
    ugnotFactorBps = 8500n,
  } = params;

  const collateralUSD =
    collateralDenom === "ausdc"
      ? collateralAmt * 100n
      : floorDivBigInt(
          floorDivBigInt(collateralAmt * gnotPriceUSD, TOKEN_SCALE) * ugnotFactorBps,
          BPS_SCALE
        );

  let unrealizedPnL = 0n;
  if (sizeBase > 0n && markPrice > 0n) {
    if (side === "LONG") {
      unrealizedPnL = floorDivBigInt(sizeBase * markPrice, PRICE_SCALE) - sizeUSD;
    } else {
      unrealizedPnL = sizeUSD - ceilDivBigInt(sizeBase * markPrice, PRICE_SCALE);
    }
  }
  const curNotional = ceilDivBigInt(sizeBase * markPrice, PRICE_SCALE);
  const closeFee = ceilDivBigInt(curNotional * takerFeeBps, BPS_SCALE);
  return {
    unrealizedPnL,
    collateralUSD,
    equityUSD: collateralUSD + unrealizedPnL - closeFee,
  };
}

export function estimateLiquidationPrice(params: {
  side: Side;
  collateralUSD: bigint;
  sizeUSD: bigint;
  sizeBase: bigint;
  maintMarginBps: bigint;
  takerFeeBps: bigint;
}): bigint {
  const { side, collateralUSD, sizeUSD, sizeBase, maintMarginBps, takerFeeBps } = params;
  if (sizeBase <= 0n || sizeUSD <= 0n) return 0n;
  const maint = ceilDivBigInt(sizeUSD * maintMarginBps, BPS_SCALE);
  const closeFee = ceilDivBigInt(sizeUSD * takerFeeBps, BPS_SCALE);
  const netMargin = collateralUSD - closeFee;
  if (side === "LONG") {
    const target = sizeUSD + maint - netMargin;
    if (target <= 0n) return 0n;
    return ceilDivBigInt(target * PRICE_SCALE, sizeBase);
  }
  const target = sizeUSD + netMargin - maint;
  if (target <= 0n) return 0n;
  return floorDivBigInt(target * PRICE_SCALE, sizeBase);
}

export { pow10 };
