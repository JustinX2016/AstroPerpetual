import { motion, useReducedMotion } from "motion/react";
import { ArrowLeftRight, Check, Copy, RefreshCw, Settings2, Sparkles, Terminal, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildGnokeyCallCommand, executeContractMessagesViaAdena } from "../lib/adena";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import {
  ceilDiv,
  computeFlashTargets,
  computeVaultUtilization,
  evaluateSkewEdge,
  floorDiv,
  formatCompactUsd8,
  formatFixedFloor,
  formatMarketPrice,
  formatMarketPriceNum,
  formatToken6,
  formatUsd8,
  isRatioMarket,
  marketQuoteSymbol,
  parseDecimalToBigInt,
  previewCounterSkewFee,
  previewExecution,
  previewLiqPrice,
  previewSoftLiqPrice,
  quoteTokenSymbol,
  toSafeBigInt,
} from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import { saveFlashPreset, type FlashBracketPreset } from "../lib/tpslPresets";
import type {
  BoltTickFrame,
  CollateralDenom,
  EngineState,
  FeeMode,
  MarketInfo,
  NetworkConfig,
  OrderType,
  PositionInfo,
  RfqQuotePayload,
  Side,
  VaultState,
} from "../types/perp";
import { RippleButton } from "./animate-ui";

export type TicketMode = "pro" | "flash" | "rfq";

export interface FlashChartPreview {
  side: Side;
  entryPrice: number;
  tpPrice: number;
  slPrice: number;
  tpRoiPct: number;
  slRoiPct: number;
}

interface OrderTicketProps {
  network: NetworkConfig;
  account: string;
  ausdcBalance: number;
  ugnotBalance: number;
  market?: MarketInfo;
  markets?: MarketInfo[];
  vault?: VaultState;
  engineState?: EngineState;
  positions?: PositionInfo[];
  tick?: BoltTickFrame;
  gnotTick?: BoltTickFrame;
  minExecFeeUgnot: number;
  suggestedNotionalUsd?: { usd: number; nonce: number } | null;
  suggestedPrice?: { price: number; nonce: number } | null;
  externalSide?: { side: Side; nonce: number } | null;
  externalFeeMode?: { feeMode: FeeMode; nonce: number } | null;
  onConnect: () => void;
  onSubmitted: (msg: string) => void;
  onError: (err: string) => void;
  onFlashPresetSaved?: (preset: FlashBracketPreset) => void;
  onFlashPreviewChange?: (preview: FlashChartPreview | null) => void;
}

const SLIPPAGE_PRESETS = ["50", "100", "200"];
const LEV_STOPS = [1, 2, 5, 10, 20, 25];
const FLASH_STAKE_PRESETS = ["10", "25", "50", "100"];
const FLASH_TP_PRESETS = [25, 50, 100, 200];
const FLASH_SL_PRESETS = [25, 50, 75, 0];

export function OrderTicket({
  network,
  account,
  ausdcBalance,
  ugnotBalance,
  market,
  markets,
  vault,
  engineState,
  positions,
  tick,
  gnotTick,
  minExecFeeUgnot,
  suggestedNotionalUsd,
  suggestedPrice,
  externalSide,
  externalFeeMode,
  onConnect,
  onSubmitted,
  onError,
  onFlashPresetSaved,
  onFlashPreviewChange,
}: OrderTicketProps) {
  const { m } = useI18n();
  const mt = m.dapp.trade;
  const stableSym = quoteTokenSymbol(network);
  const safeMintUrl = safeHttpUrl(network.mintStableUrl);
  const [ticketMode, setTicketMode] = useState<TicketMode>("pro");
  const [side, setSide] = useState<Side>("LONG");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [feeMode, setFeeMode] = useState<FeeMode>("FLAT");
  const [collateralDenom, setCollateralDenom] = useState<CollateralDenom>("ausdc");
  const [collateralInput, setCollateralInput] = useState("100");
  const [flashStakeUsd, setFlashStakeUsd] = useState("25");
  const [flashTpPct, setFlashTpPct] = useState(50);
  const [flashSlPct, setFlashSlPct] = useState(50);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [reduceSizeUsdInput, setReduceSizeUsdInput] = useState("500");
  const [leverage, setLeverage] = useState(5);
  const [triggerInput, setTriggerInput] = useState("");
  const [slippageBps, setSlippageBps] = useState("100");
  const [showSlippage, setShowSlippage] = useState(false);
  const [showCli, setShowCli] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rfqSizeUsdInput, setRfqSizeUsdInput] = useState("500");
  const [rfqCollInput, setRfqCollInput] = useState("100");
  const [rfqQuote, setRfqQuote] = useState<RfqQuotePayload | null>(null);
  const [rfqFetching, setRfqFetching] = useState(false);
  const [rfqFetchError, setRfqFetchError] = useState("");
  const [showRfqPaste, setShowRfqPaste] = useState(false);
  const [rfqPasteRaw, setRfqPasteRaw] = useState("");
  const [nowSecState, setNowSecState] = useState(() => Math.floor(Date.now() / 1000));
  const lastAppliedNonceRef = useRef(0);
  const lastPriceNonceRef = useRef(0);
  const lastSideNonceRef = useRef(0);
  const lastFeeModeNonceRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isFlash = ticketMode === "flash";
  const isRfq = ticketMode === "rfq";
  const effReduceOnly = isFlash ? false : reduceOnly;
  const effOrderType: OrderType = isFlash ? "MARKET" : orderType;

  useEffect(() => {
    if (!isRfq) return;
    setNowSecState(Math.floor(Date.now() / 1000));
    const id = setInterval(() => setNowSecState(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [isRfq]);

  useEffect(() => {
    setRfqQuote(null);
    setRfqFetchError("");
  }, [network.id, market?.market_id]);

  const isV2Engine = engineState?.total_cow_matched_usd !== undefined;
  const pnlShareEnabled = (market?.pnl_share_bps ?? 0) > 0;
  const ratio = isRatioMarket(market);
  const quoteSym = marketQuoteSymbol(market);
  const existingPos = positions?.find((p) => p.market_id === market?.market_id && p.side === side);
  const lockedMode: FeeMode | undefined = existingPos
    ? existingPos.fee_mode === "PNL_SHARE"
      ? "PNL_SHARE"
      : "FLAT"
    : undefined;

  useEffect(() => {
    if (lockedMode) {
      setFeeMode(lockedMode);
    } else if (!pnlShareEnabled) {
      setFeeMode("FLAT");
    }
  }, [lockedMode, pnlShareEnabled, market?.market_id, side]);

  const effectiveFeeMode: FeeMode = effReduceOnly
    ? lockedMode ?? "FLAT"
    : pnlShareEnabled
      ? lockedMode ?? feeMode
      : "FLAT";

  const maxLev = market ? Math.max(1, Math.floor(market.max_leverage_bps / 10000)) : 25;
  const effectiveLev = Math.min(leverage, maxLev);
  const ugnotFactorBps = toSafeBigInt(vault?.ugnot_factor_bps ?? 8500);
  const gnotPrice8 = toSafeBigInt(gnotTick?.mark_price ?? 0);
  const oraclePrice8 = tick?.mark_price ?? 0;

  useEffect(() => {
    if (!suggestedNotionalUsd || suggestedNotionalUsd.usd <= 0) return;
    if (suggestedNotionalUsd.nonce === lastAppliedNonceRef.current) return;
    lastAppliedNonceRef.current = suggestedNotionalUsd.nonce;
    if (ticketMode === "flash") {
      setFlashStakeUsd((suggestedNotionalUsd.usd / Math.max(1, effectiveLev)).toFixed(2));
      return;
    }
    if (reduceOnly) {
      setReduceSizeUsdInput(String(suggestedNotionalUsd.usd));
      return;
    }
    const targetCollUsd = suggestedNotionalUsd.usd / Math.max(1, effectiveLev);
    if (collateralDenom === "ausdc") {
      setCollateralInput(targetCollUsd.toFixed(2));
    } else if (gnotPrice8 > 0n) {
      const gnotUsd = (Number(gnotPrice8) / 1e8) * (Number(ugnotFactorBps) / 10_000);
      if (gnotUsd > 0) {
        setCollateralInput((targetCollUsd / gnotUsd).toFixed(2));
      }
    }
  }, [suggestedNotionalUsd, effectiveLev, collateralDenom, gnotPrice8, ugnotFactorBps, reduceOnly, ticketMode]);

  useEffect(() => {
    if (!suggestedPrice || suggestedPrice.price <= 0) return;
    if (suggestedPrice.nonce === lastPriceNonceRef.current) return;
    lastPriceNonceRef.current = suggestedPrice.nonce;
    if (ticketMode !== "pro") {
      setTicketMode("pro");
    }
    if (orderType === "MARKET") {
      setOrderType("LIMIT");
    }
    const ratioMarket = isRatioMarket(market);
    const digits =
      ratioMarket && suggestedPrice.price < 0.01
        ? 6
        : suggestedPrice.price < 1
          ? 5
          : suggestedPrice.price < 20
            ? 4
            : 2;
    setTriggerInput(suggestedPrice.price.toFixed(digits));
  }, [suggestedPrice, ticketMode, orderType, market]);

  useEffect(() => {
    if (!externalSide || externalSide.nonce === lastSideNonceRef.current) return;
    lastSideNonceRef.current = externalSide.nonce;
    setSide(externalSide.side);
  }, [externalSide]);

  useEffect(() => {
    if (!externalFeeMode || externalFeeMode.nonce === lastFeeModeNonceRef.current) return;
    lastFeeModeNonceRef.current = externalFeeMode.nonce;
    if (pnlShareEnabled || externalFeeMode.feeMode === "FLAT") {
      setFeeMode(externalFeeMode.feeMode);
    }
  }, [externalFeeMode, pnlShareEnabled]);

  const availTokenDisplay = collateralDenom === "ausdc" ? ausdcBalance : ugnotBalance;

  function applyPercent(pct: number) {
    const avail6 = toSafeBigInt(availTokenDisplay);
    if (avail6 <= 0n) return;
    const bufferUgnot =
      collateralDenom === "ugnot" && pct === 100
        ? toSafeBigInt(Math.max(1_400_000, minExecFeeUgnot + 200_000))
        : 0n;
    const usable6 = avail6 > bufferUgnot ? avail6 - bufferUgnot : 0n;
    const amt6 = (usable6 * toSafeBigInt(pct)) / 100n;
    setCollateralInput(formatFixedFloor(amt6, 6, 6));
  }

  const preview = useMemo(() => {
    if (!market) return null;
    const MAX_U64 = (1n << 64n) - 1n;

    let collAmt6 = 0n;
    let collUSD8 = 0n;
    let sizeDeltaUSD8 = 0n;

    if (isFlash) {
      if (collateralDenom === "ausdc") {
        const parsed = parseDecimalToBigInt(flashStakeUsd, 6);
        if (parsed === null || parsed <= 0n) return null;
        collAmt6 = parsed;
        collUSD8 = collAmt6 * 100n;
      } else {
        if (gnotPrice8 <= 0n) return null;
        const effPrice8 = floorDiv(gnotPrice8 * ugnotFactorBps, 10_000n);
        if (effPrice8 <= 0n) return null;
        const targetUsd8 = parseDecimalToBigInt(flashStakeUsd, 8);
        if (targetUsd8 === null || targetUsd8 <= 0n) return null;
        collAmt6 = ceilDiv(targetUsd8 * 1_000_000n, effPrice8);
        if (collAmt6 <= 0n || collAmt6 > MAX_U64) return null;
        collUSD8 = floorDiv(floorDiv(collAmt6 * gnotPrice8, 1_000_000n) * ugnotFactorBps, 10_000n);
      }
      sizeDeltaUSD8 = collUSD8 * toSafeBigInt(effectiveLev);
    } else if (effReduceOnly) {
      const parsed = parseDecimalToBigInt(reduceSizeUsdInput, 8);
      if (parsed === null || parsed <= 0n) return null;
      sizeDeltaUSD8 = parsed;
    } else {
      const parsed = parseDecimalToBigInt(collateralInput, 6);
      if (parsed === null || parsed <= 0n) return null;
      collAmt6 = parsed;
      collUSD8 = collAmt6 * 100n;
      if (collateralDenom === "ugnot") {
        if (gnotPrice8 <= 0n) return null;
        collUSD8 = (((collAmt6 * gnotPrice8) / 1_000_000n) * ugnotFactorBps) / 10_000n;
      }
      sizeDeltaUSD8 = collUSD8 * toSafeBigInt(effectiveLev);
    }
    if (sizeDeltaUSD8 <= 0n || sizeDeltaUSD8 > MAX_U64 || collUSD8 > MAX_U64) {
      return null;
    }

    const { execPrice, impactBps } = previewExecution({
      oraclePrice: oraclePrice8,
      market,
      isLong: side === "LONG",
      isIncrease: !effReduceOnly,
      sizeDeltaUSD8,
    });
    const isBuy = (side === "LONG") === !effReduceOnly;
    const skewFee = previewCounterSkewFee({
      market,
      feeMode: effectiveFeeMode,
      notionalUsd8: sizeDeltaUSD8,
      isBuy,
      sizeDeltaUsd8: sizeDeltaUSD8,
      isIncrease: !effReduceOnly,
    });
    const feeUSD8 = skewFee.feeUsd8;
    const parsedSlip = parseDecimalToBigInt(slippageBps, 0);
    const rawSlip = parsedSlip !== null && parsedSlip > 0n ? parsedSlip : 100n;
    const slip = rawSlip < 10n ? 10n : rawSlip > 2000n ? 2000n : rawSlip;
    const acceptable = isBuy
      ? (execPrice * (10_000n + slip)) / 10_000n
      : (execPrice * (10_000n - slip)) / 10_000n;

    let trig8 = 0n;
    if (effOrderType !== "MARKET") {
      if (triggerInput.trim() === "") {
        trig8 = toSafeBigInt(Math.round(oraclePrice8));
      } else {
        const parsedTrig = parseDecimalToBigInt(triggerInput, 8);
        if (parsedTrig === null || parsedTrig <= 0n) return null;
        trig8 = parsedTrig;
      }
    }

    const safeOracle8 = toSafeBigInt(Math.round(oraclePrice8));
    const entryForLiq = execPrice > 0n ? execPrice : safeOracle8;
    const liqPrice =
      !effReduceOnly && collAmt6 > 0n
        ? previewLiqPrice({
            isLong: side === "LONG",
            collateralDenom,
            collateralAmt6: collAmt6,
            sizeUSD8: sizeDeltaUSD8,
            entryPrice8: entryForLiq,
            maintMarginBps: toSafeBigInt(market.maint_margin_bps),
            takerFeeBps: toSafeBigInt(market.taker_fee_bps),
            gnotPrice8,
            ugnotFactorBps,
          })
        : 0;
    const softLiqPrice =
      !effReduceOnly && collAmt6 > 0n
        ? previewSoftLiqPrice({
            market,
            isLong: side === "LONG",
            collateralDenom,
            collateralAmt6: collAmt6,
            sizeUSD8: sizeDeltaUSD8,
            entryPrice8: entryForLiq,
            gnotPrice8,
            ugnotFactorBps,
          })
        : 0;

    const skewEdge = evaluateSkewEdge({
      oraclePrice8: safeOracle8,
      execPrice8: execPrice,
      sizeDeltaUSD8,
      isBuy,
    });

    return {
      collAmt6,
      collUSD8,
      sizeDeltaUSD8,
      execPrice,
      impactBps,
      feeUSD8,
      baseFeeUSD8: skewFee.baseFeeUsd8,
      feeWaivedUSD8: skewFee.feeWaivedUsd8,
      makerRebateUSD8: skewFee.makerRebateUsd8,
      fullCounterSkew: skewFee.fullCounterSkew,
      acceptable,
      trig8,
      liqPrice,
      softLiqPrice,
      skewEdge,
    };
  }, [
    market,
    isFlash,
    flashStakeUsd,
    effReduceOnly,
    reduceSizeUsdInput,
    collateralInput,
    collateralDenom,
    effectiveLev,
    oraclePrice8,
    gnotPrice8,
    ugnotFactorBps,
    side,
    slippageBps,
    effOrderType,
    triggerInput,
    effectiveFeeMode,
  ]);

  const flashTargets = useMemo(() => {
    if (!isFlash || !market || !preview || preview.execPrice <= 0n) return null;
    return computeFlashTargets({
      isLong: side === "LONG",
      entryPrice8: preview.execPrice,
      collUSD8: preview.collUSD8,
      sizeDeltaUSD8: preview.sizeDeltaUSD8,
      openFeeUSD8: preview.feeUSD8,
      takerFeeBps: market.taker_fee_bps,
      tpRoiPct: flashTpPct,
      slRoiPct: flashSlPct,
      liqPriceUsd: preview.liqPrice,
    });
  }, [isFlash, market, preview, side, flashTpPct, flashSlPct]);

  const belowMinNotional = Boolean(
    market && preview && market.min_order_size_usd > 0 && preview.sizeDeltaUSD8 < toSafeBigInt(market.min_order_size_usd)
  );

  const pnlShareSkewBlocked = useMemo(() => {
    if (!market || !preview || effReduceOnly || effectiveFeeMode !== "PNL_SHARE") return false;
    const capBps = market.pnl_share_max_skew_bps ?? 0;
    if (capBps <= 0 || market.skew_scale_usd <= 0 || preview.sizeDeltaUSD8 <= 0n) return false;
    const skewBefore = toSafeBigInt(market.long_size_usd) - toSafeBigInt(market.short_size_usd);
    const delta = side === "LONG" ? preview.sizeDeltaUSD8 : -preview.sizeDeltaUSD8;
    const skewAfter = skewBefore + delta;
    const absBefore = skewBefore < 0n ? -skewBefore : skewBefore;
    const absAfter = skewAfter < 0n ? -skewAfter : skewAfter;
    if (absAfter <= absBefore) return false;
    return absAfter * 10_000n > toSafeBigInt(market.skew_scale_usd) * toSafeBigInt(capBps);
  }, [market, preview, effReduceOnly, effectiveFeeMode, side]);

  const ugnotCapReason = useMemo(() => {
    if (isRfq || !market || !preview || effReduceOnly || collateralDenom !== "ugnot") return "";
    const maxTreas = toSafeBigInt(vault?.max_treasury_ugnot ?? engineState?.max_treasury_ugnot ?? 0);
    const curTreas = toSafeBigInt(vault?.treasury_ugnot ?? 0);
    if (maxTreas > 0n && curTreas >= maxTreas) {
      return `Treasury ugnot cap (${formatToken6(maxTreas, 0)} GNOT) reached — switch to ${stableSym} collateral.`;
    }
    const maxSide = toSafeBigInt(side === "LONG" ? market.max_ugnot_long_oi_usd : market.max_ugnot_short_oi_usd);
    const curSide = toSafeBigInt(side === "LONG" ? market.long_ugnot_size_usd : market.short_ugnot_size_usd);
    if (maxSide > 0n && curSide + preview.sizeDeltaUSD8 > maxSide) {
      return `Exceeds ${market.market_id} ${side} ugnot OI cap (${formatCompactUsd8(maxSide)}).`;
    }
    const maxGlobalBps = toSafeBigInt(vault?.max_ugnot_oi_bps ?? engineState?.max_ugnot_oi_bps ?? 0);
    if (maxGlobalBps > 0n && vault) {
      const lpUsd8 = toSafeBigInt(Math.round(vault.lp_pool_ausdc)) * 100n;
      const globalCapUsd8 = (lpUsd8 * maxGlobalBps) / 10_000n;
      const curGlobal = toSafeBigInt(engineState?.total_ugnot_oi_usd ?? 0);
      if (globalCapUsd8 > 0n && curGlobal + preview.sizeDeltaUSD8 > globalCapUsd8) {
        return `Exceeds global ugnot OI limit (${Number(maxGlobalBps) / 100}% of LP pool).`;
      }
    }
    return "";
  }, [isRfq, market, preview, effReduceOnly, collateralDenom, vault, engineState, side]);

  const allMarketsForUtil = useMemo(
    () => (markets && markets.length > 0 ? markets : market ? [market] : []),
    [markets, market]
  );

  const orderSafetyError = useMemo(() => {
    if (!market) return "";
    if (market.paused || engineState?.paused || vault?.paused) {
      return `${market.market_id} or engine is currently paused.`;
    }
    if ((engineState?.close_only || vault?.close_only || market.reduce_only) && !effReduceOnly) {
      return "Protocol/market is in close-only mode — enable Reduce-Only to exit.";
    }
    if (!preview || isRfq) return "";
    if (account) {
      const reqExecUgnot = toSafeBigInt(minExecFeeUgnot || 1_200_000);
      const reqCollUgnot = !effReduceOnly && collateralDenom === "ugnot" ? preview.collAmt6 : 0n;
      const totalUgnotNeeded = reqExecUgnot + reqCollUgnot;
      if (toSafeBigInt(ugnotBalance) < totalUgnotNeeded) {
        return `Insufficient GNOT: need ${formatToken6(totalUgnotNeeded)} GNOT (${collateralDenom === "ugnot" && !effReduceOnly ? "collateral + " : ""}${(Number(reqExecUgnot) / 1e6).toFixed(2)} GNOT keeper bounty).`;
      }
      if (!effReduceOnly && collateralDenom === "ausdc" && preview.collAmt6 > toSafeBigInt(ausdcBalance)) {
        return `Insufficient ${stableSym} balance: need ${formatToken6(preview.collAmt6)}, wallet has ${formatToken6(ausdcBalance)}.`;
      }
    }
    if (!effReduceOnly && preview.sizeDeltaUSD8 > 0n) {
      const capUsd8 = toSafeBigInt(side === "LONG" ? market.max_long_oi_usd : market.max_short_oi_usd);
      const curUsd8 = toSafeBigInt(side === "LONG" ? market.long_size_usd : market.short_size_usd);
      if (capUsd8 > 0n && curUsd8 + preview.sizeDeltaUSD8 > capUsd8) {
        return `Exceeds ${market.market_id} ${side} OI cap (${formatCompactUsd8(capUsd8)}).`;
      }
      if (vault && vault.lp_pool_ausdc > 0) {
        const nextMarkets = allMarketsForUtil.map((mkt) =>
          mkt.market_id !== market.market_id
            ? mkt
            : {
                ...mkt,
                long_size_usd: side === "LONG" ? mkt.long_size_usd + Number(preview.sizeDeltaUSD8) : mkt.long_size_usd,
                short_size_usd: side === "SHORT" ? mkt.short_size_usd + Number(preview.sizeDeltaUSD8) : mkt.short_size_usd,
              }
        );
        const maxBps = vault.max_utilization_bps ?? 8000;
        const utilAfter = computeVaultUtilization(nextMarkets, vault.lp_pool_ausdc, maxBps);
        const utilBefore = computeVaultUtilization(allMarketsForUtil, vault.lp_pool_ausdc, maxBps);
        const maxNetPct = maxBps / 100;
        const maxGrossPct = maxNetPct * 2;
        if (utilAfter.netPct > maxNetPct && utilAfter.netPct > utilBefore.netPct) {
          return `Order pushes Vault net utilization to ${utilAfter.netPct.toFixed(1)}% (limit ${maxNetPct}%).`;
        }
        if (utilAfter.grossPct > maxGrossPct && utilAfter.grossPct > utilBefore.grossPct) {
          return `Order pushes Vault gross utilization to ${utilAfter.grossPct.toFixed(1)}% (limit ${maxGrossPct}%).`;
        }
      }
    }
    if (effOrderType !== "MARKET") {
      if (preview.trig8 <= 0n) {
        return `${effOrderType} order requires a trigger price > 0.`;
      }
      const mark8 = toSafeBigInt(oraclePrice8);
      if (mark8 > 0n) {
        if (effOrderType === "LIMIT") {
          const isBuy = (side === "LONG") !== effReduceOnly;
          if (isBuy && preview.trig8 > mark8) {
            return "LIMIT buy trigger should be at or below oracle mark (use MARKET for immediate fill).";
          }
          if (!isBuy && preview.trig8 < mark8) {
            return "LIMIT sell trigger should be at or above oracle mark (use MARKET for immediate fill).";
          }
        } else if (effOrderType === "TP") {
          if (side === "LONG" && preview.trig8 <= mark8) {
            return "LONG Take-Profit trigger must be strictly above current oracle mark.";
          }
          if (side === "SHORT" && preview.trig8 >= mark8) {
            return "SHORT Take-Profit trigger must be strictly below current oracle mark.";
          }
        } else if (effOrderType === "SL") {
          if (side === "LONG" && preview.trig8 >= mark8) {
            return "LONG Stop-Loss trigger must be strictly below current oracle mark.";
          }
          if (side === "SHORT" && preview.trig8 <= mark8) {
            return "SHORT Stop-Loss trigger must be strictly above current oracle mark.";
          }
        }
      }
    }
    return "";
  }, [
    market,
    engineState?.paused,
    engineState?.close_only,
    vault,
    effReduceOnly,
    preview,
    isRfq,
    account,
    minExecFeeUgnot,
    collateralDenom,
    ugnotBalance,
    ausdcBalance,
    side,
    allMarketsForUtil,
    effOrderType,
    oraclePrice8,
  ]);

  const orderSafetyWarn = useMemo(() => {
    if (!preview || isRfq) return "";
    const warns: string[] = [];
    const slip = Number(slippageBps || "0");
    if (slip > 200) {
      warns.push(`High slippage tolerance (${(slip / 100).toFixed(2)}% > 2.00%)`);
    }
    const absImpact = preview.impactBps < 0n ? -preview.impactBps : preview.impactBps;
    if (absImpact >= 50n) {
      warns.push(`High skew price impact (${absImpact.toString()} bps)`);
    }
    return warns.join(" · ");
  }, [preview, isRfq, slippageBps]);

  const rfqFillSize8 = useMemo(() => {
    const parsed = parseDecimalToBigInt(rfqSizeUsdInput, 8);
    return parsed !== null && parsed > 0n ? parsed : 0n;
  }, [rfqSizeUsdInput]);

  const rfqColl6 = useMemo(() => {
    if (effReduceOnly) return 0n;
    const parsed = parseDecimalToBigInt(rfqCollInput, 6);
    return parsed !== null && parsed > 0n ? parsed : 0n;
  }, [effReduceOnly, rfqCollInput]);

  const rfqValidationError = useMemo(() => {
    if (!isRfq || !market) return "";
    if (!engineState?.rfq_enabled) return "RFQ execution is currently disabled on this network.";
    if (engineState?.paused || market.paused || vault?.paused) {
      return "Trading is currently paused on this market.";
    }
    if (engineState?.close_only && !effReduceOnly) {
      return "Engine is in close-only mode (enable Reduce-Only).";
    }
    if (rfqFillSize8 <= 0n) return "Enter a positive RFQ fill notional in USD.";
    if (market.min_order_size_usd > 0 && rfqFillSize8 < toSafeBigInt(market.min_order_size_usd)) {
      return `Below market minimum notional (${formatUsd8(market.min_order_size_usd)}).`;
    }
    if (!effReduceOnly) {
      if (rfqColl6 <= 0n) return `Enter ${stableSym} collateral for non-reduce RFQ fill.`;
      const collUsd8 = rfqColl6 * 100n;
      if (rfqFillSize8 * 10_000n > collUsd8 * toSafeBigInt(market.max_leverage_bps)) {
        return `Leverage exceeds market max (${maxLev}x). Increase ${stableSym} collateral or reduce size.`;
      }
    }
    if (!rfqQuote) return "";
    if (rfqQuote.market_id && rfqQuote.market_id !== market.market_id) {
      return `Quote market (${rfqQuote.market_id}) does not match selected ${market.market_id}.`;
    }
    const takerIsBuy = (side === "LONG") === !effReduceOnly;
    if (rfqQuote.maker_is_buy === takerIsBuy) {
      return "Quote direction does not match your order side (maker must take opposite side).";
    }
    if (rfqQuote.bound_taker && account && rfqQuote.bound_taker !== account) {
      return `Quote is bound to another taker address (${rfqQuote.bound_taker.slice(0, 10)}...).`;
    }
    if (rfqQuote.expiry <= nowSecState) {
      return "RFQ quote has expired — request or paste a fresh quote.";
    }
    const qMin = toSafeBigInt(rfqQuote.min_size_usd);
    const qMax = toSafeBigInt(rfqQuote.max_size_usd);
    if ((qMin > 0n && rfqFillSize8 < qMin) || (qMax > 0n && rfqFillSize8 > qMax)) {
      return `Fill size must fall between ${formatCompactUsd8(qMin)} and ${formatCompactUsd8(qMax)}.`;
    }
    const qPrice8 = toSafeBigInt(rfqQuote.quote_price);
    const mark8 = toSafeBigInt(Math.round(oraclePrice8));
    const devCap = toSafeBigInt(engineState?.rfq_max_oracle_dev_bps ?? rfqQuote.max_oracle_dev_bps ?? 100);
    if (qPrice8 > 0n && mark8 > 0n && devCap > 0n) {
      const diff = qPrice8 >= mark8 ? qPrice8 - mark8 : mark8 - qPrice8;
      if (diff * 10_000n > mark8 * devCap) {
        return `Quote price exceeds ±${(Number(devCap) / 100).toFixed(2)}% oracle deviation collar.`;
      }
    }
    const sigNorm = (rfqQuote.sig_hex || "").trim().replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]{128}$/.test(sigNorm)) {
      return "Indicative preview only — signed 64-byte Ed25519 maker quote required to settle on-chain.";
    }
    if (!/^g1[0-9a-z]{38}$/.test((rfqQuote.maker || "").trim())) {
      return "Missing valid g1... registered maker address.";
    }
    return "";
  }, [isRfq, market, engineState, vault?.paused, rfqFillSize8, rfqColl6, effReduceOnly, maxLev, rfqQuote, side, account, nowSecState, oraclePrice8]);

  const rfqCanSubmit = Boolean(isRfq && rfqQuote && !rfqValidationError && (tick?.packed_observations || rfqQuote.packed_feed_obs));

  const execPriceStr = preview ? preview.execPrice.toString() : "0";
  const tpPriceStr = flashTargets ? flashTargets.tpPrice8.toString() : "0";
  const slPriceStr = flashTargets ? flashTargets.slPrice8.toString() : "0";

  useEffect(() => {
    if (!onFlashPreviewChange) return;
    if (!isFlash || execPriceStr === "0") {
      onFlashPreviewChange(null);
      return;
    }
    onFlashPreviewChange({
      side,
      entryPrice: Number(execPriceStr) / 1e8,
      tpPrice: Number(tpPriceStr) / 1e8,
      slPrice: Number(slPriceStr) / 1e8,
      tpRoiPct: flashTpPct,
      slRoiPct: flashSlPct,
    });
    return () => onFlashPreviewChange(null);
  }, [isFlash, side, execPriceStr, tpPriceStr, slPriceStr, flashTpPct, flashSlPct, onFlashPreviewChange]);

  const orderFunc = effectiveFeeMode === "PNL_SHARE" && pnlShareEnabled ? "CreateOrderWithFeeMode" : "CreateOrder";

  const cliFallback = useMemo(() => {
    if (!market) return "";
    if (isRfq) {
      if (!rfqQuote) return "";
      const obs = (rfqQuote.packed_feed_obs || tick?.packed_observations || "<PACKED_FEED_OBS>").trim();
      return buildGnokeyCallCommand({
        remote: network.rpcUrl,
        chainId: network.chainId,
        pkgPath: network.engineRealm,
        func: "FillRFQQuote",
        args: [
          rfqQuote.market_id || market.market_id,
          rfqQuote.maker || "<MAKER_G1_ADDR>",
          rfqQuote.maker_is_buy ? "true" : "false",
          rfqQuote.maker_reduce_only ? "true" : "false",
          String(rfqQuote.maker_collateral_bps ?? 2000),
          String(rfqQuote.quote_price),
          String(rfqQuote.max_size_usd),
          String(rfqQuote.min_size_usd),
          String(rfqQuote.nonce),
          String(rfqQuote.expiry),
          rfqQuote.bound_taker || "",
          rfqQuote.sig_hex || "<ED25519_SIG_HEX>",
          rfqFillSize8.toString(),
          effReduceOnly ? "true" : "false",
          effReduceOnly ? "0" : rfqColl6.toString(),
          obs,
        ],
      });
    }
    if (!preview) return "";
    const execFee = toSafeBigInt(minExecFeeUgnot || 1_200_000);
    const sendUgnot =
      !effReduceOnly && collateralDenom === "ugnot" ? (preview.collAmt6 + execFee).toString() : execFee.toString();
    const args = [
      market.market_id,
      side,
      effOrderType,
      effReduceOnly ? "true" : "false",
      collateralDenom,
      preview.collAmt6.toString(),
      preview.sizeDeltaUSD8.toString(),
      preview.trig8.toString(),
      preview.acceptable.toString(),
    ];
    if (orderFunc === "CreateOrderWithFeeMode") {
      args.push("PNL_SHARE");
    }
    return buildGnokeyCallCommand({
      remote: network.rpcUrl,
      chainId: network.chainId,
      pkgPath: network.engineRealm,
      func: orderFunc,
      send: `${sendUgnot}ugnot`,
      args,
    });
  }, [
    market,
    isRfq,
    rfqQuote,
    tick?.packed_observations,
    rfqFillSize8,
    rfqColl6,
    preview,
    minExecFeeUgnot,
    collateralDenom,
    effReduceOnly,
    network,
    side,
    effOrderType,
    orderFunc,
  ]);

  async function requestRfqQuote() {
    if (!market) return;
    const base = (network.rfqUrl || "").trim().replace(/\/+$/, "");
    if (!base) {
      setRfqFetchError("No RFQ quoter endpoint configured on this network.");
      return;
    }
    if (rfqFillSize8 <= 0n || rfqFillSize8 > BigInt(Number.MAX_SAFE_INTEGER)) {
      setRfqFetchError("Enter an RFQ notional USD amount between $0.01 and $90,000,000.");
      return;
    }
    setRfqFetching(true);
    setRfqFetchError("");
    try {
      const takerIsBuy = (side === "LONG") === !effReduceOnly;
      const res = await fetch(`${base}/v1/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          market_id: market.market_id,
          taker_is_buy: takerIsBuy,
          fill_size_usd: Number(rfqFillSize8),
          taker_reduce_only: effReduceOnly,
          bound_taker: account || "",
        }),
        signal: AbortSignal.timeout(6000),
      });
      const rawText = await res.text();
      let body: (RfqQuotePayload & { error?: string }) | null = null;
      if (rawText) {
        try {
          body = JSON.parse(rawText) as RfqQuotePayload & { error?: string };
        } catch {
          body = null;
        }
      }
      if (!res.ok) {
        const fallbackMsg = rawText.trim().slice(0, 140);
        throw new Error(body?.error || (fallbackMsg ? `RFQ HTTP ${res.status}: ${fallbackMsg}` : `RFQ HTTP ${res.status}`));
      }
      if (!body || typeof body !== "object") {
        throw new Error("Invalid non-JSON response from RFQ quoter.");
      }
      setRfqQuote(body);
    } catch (e) {
      setRfqFetchError(e instanceof Error ? e.message : String(e));
    } finally {
      setRfqFetching(false);
    }
  }

  function handleApplyRfqJson(raw: string) {
    setRfqPasteRaw(raw);
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed) as RfqQuotePayload;
      if (!parsed || typeof parsed !== "object" || typeof parsed.quote_price !== "number") {
        setRfqFetchError("JSON missing quote_price.");
        return;
      }
      setRfqQuote(parsed);
      setRfqFetchError("");
    } catch {
      setRfqFetchError("Invalid RFQ JSON format.");
    }
  }

  async function submitRfqOrder() {
    if (!account) {
      onConnect();
      return;
    }
    if (!market || !vault?.self_address || !rfqQuote) {
      onError("Market, vault, or signed RFQ quote missing.");
      return;
    }
    if (rfqValidationError) {
      onError(rfqValidationError);
      return;
    }
    const obs = (tick?.packed_observations || rfqQuote.packed_feed_obs || "").trim();
    if (!obs) {
      onError(`Missing fresh Bolt oracle proof for ${market.market_id}.`);
      return;
    }
    setBusy(true);
    try {
      const msgs = [];
      if (!effReduceOnly && rfqColl6 > 0n) {
        msgs.push({
          caller: account,
          pkgPath: network.ausdcRealm,
          func: "Approve",
          args: [vault.self_address, rfqColl6.toString(10)],
        });
      }
      msgs.push({
        caller: account,
        pkgPath: network.engineRealm,
        func: "FillRFQQuote",
        args: [
          rfqQuote.market_id || market.market_id,
          rfqQuote.maker,
          rfqQuote.maker_is_buy ? "true" : "false",
          rfqQuote.maker_reduce_only ? "true" : "false",
          String(rfqQuote.maker_collateral_bps ?? 2000),
          String(rfqQuote.quote_price),
          String(rfqQuote.max_size_usd),
          String(rfqQuote.min_size_usd),
          String(rfqQuote.nonce),
          String(rfqQuote.expiry),
          rfqQuote.bound_taker || "",
          rfqQuote.sig_hex.trim(),
          rfqFillSize8.toString(10),
          effReduceOnly ? "true" : "false",
          effReduceOnly ? "0" : rfqColl6.toString(10),
          obs,
        ],
      });
      const hash = await executeContractMessagesViaAdena({
        messages: msgs,
        memo: `AstroPerp FillRFQQuote ${market.market_id}`,
      });
      onSubmitted(`Atomic RFQ fill executed (${hash})`);
      setRfqQuote(null);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitOrder() {
    if (!account) {
      onConnect();
      return;
    }
    if (!market || !preview || !vault?.self_address) {
      onError("Market or vault state not loaded yet.");
      return;
    }
    if (ugnotCapReason) {
      onError(ugnotCapReason);
      return;
    }
    if (orderSafetyError) {
      onError(orderSafetyError);
      return;
    }
    if (belowMinNotional) {
      onError(`Minimum order notional is ${formatUsd8(market.min_order_size_usd)}.`);
      return;
    }
    if (pnlShareSkewBlocked) {
      onError("Market skew exceeds PNL_SHARE cap — switch to Flat fee or counter-skew side.");
      return;
    }
    if (isFlash && flashTargets?.tpUnreachable) {
      onError("Selected Take Profit target falls below 0. Lower TP ROI or increase multiplier.");
      return;
    }
    setBusy(true);
    try {
      const execFee = toSafeBigInt(minExecFeeUgnot || 1_200_000);
      const msgs = [];
      if (!effReduceOnly && collateralDenom === "ausdc" && preview.collAmt6 > 0n) {
        msgs.push({
          caller: account,
          pkgPath: network.ausdcRealm,
          func: "Approve",
          args: [vault.self_address, preview.collAmt6.toString()],
        });
      }
      const sendAmt = !effReduceOnly && collateralDenom === "ugnot" ? preview.collAmt6 + execFee : execFee;
      const args = [
        market.market_id,
        side,
        effOrderType,
        effReduceOnly ? "true" : "false",
        collateralDenom,
        preview.collAmt6.toString(),
        preview.sizeDeltaUSD8.toString(),
        preview.trig8.toString(),
        preview.acceptable.toString(),
      ];
      if (orderFunc === "CreateOrderWithFeeMode") {
        args.push("PNL_SHARE");
      }
      msgs.push({
        caller: account,
        pkgPath: network.engineRealm,
        func: orderFunc,
        send: `${sendAmt.toString()}ugnot`,
        args,
      });
      const hash = await executeContractMessagesViaAdena({
        messages: msgs,
        memo: isFlash
          ? `AstroPerp Flash ${side} ${market.market_id}`
          : `AstroPerp ${side} ${market.market_id}`,
      });
      if (isFlash && flashTargets && (flashTargets.tpPrice8 > 0n || flashTargets.slPrice8 > 0n)) {
        const preset: FlashBracketPreset = {
          chainId: network.id,
          account,
          marketId: market.market_id,
          side,
          tpPrice8: flashTargets.tpPrice8.toString(),
          slPrice8: flashTargets.slPrice8.toString(),
          tpRoiPct: flashTpPct,
          slRoiPct: flashTargets.slPrice8 > 0n ? flashSlPct : 0,
          leverage: effectiveLev,
          stakeLabel:
            collateralDenom === "ausdc"
              ? `$${Number(flashStakeUsd).toFixed(0)} ${stableSym}`
              : `${formatToken6(preview.collAmt6)} GNOT`,
          createdAtMs: Date.now(),
        };
        saveFlashPreset(preset);
        onFlashPresetSaved?.(preset);
        onSubmitted(`Flash ${side} committed (${hash}). Click "Arm TP/SL" in Positions once filled.`);
      } else {
        onSubmitted(`Order committed (${hash}). Keeper will settle next block.`);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const sliderPct = maxLev > 1 ? ((effectiveLev - 1) / (maxLev - 1)) * 100 : 100;
  const visibleStops = LEV_STOPS.filter((s) => s <= maxLev);
  const availPoolAusdc = vault ? vault.lp_pool_ausdc : 0;

  const counterSkewSide: Side | null =
    market && market.long_size_usd !== market.short_size_usd
      ? market.long_size_usd > market.short_size_usd
        ? "SHORT"
        : "LONG"
      : null;

  const rawStakeNum = Number(flashStakeUsd);
  const rawStakeClean = Number.isFinite(rawStakeNum) && rawStakeNum > 0 ? rawStakeNum.toFixed(0) : "0";
  const tpSuffix =
    flashTargets && flashTargets.tpPrice8 > 0n ? ` · TP +${flashTpPct}%` : "";

  function renderFeeModeSwitch() {
    if (effReduceOnly) return null;
    const sharePct = ((market?.pnl_share_bps ?? 1500) / 100).toFixed(0);
    const flatLocked = lockedMode === "PNL_SHARE";
    const shareLocked = lockedMode === "FLAT" || !pnlShareEnabled;
    const hint = lockedMode
      ? `Locked to ${lockedMode} position`
      : !pnlShareEnabled
        ? "Requires v2+ engine (PNL_SHARE)"
        : `${market?.pnl_share_min_hold_sec ?? 300}s min hold · win floor`;

    return (
      <div className="field-group" style={{ gap: 4 }}>
        <div className="field-label">
          <span>{mt.feeModelLabel}</span>
          <span className="mono text-muted" style={{ fontSize: 10 }}>
            {hint}
          </span>
        </div>
        <div className="v2-fee-toggle" role="group" aria-label={mt.feeModelLabel}>
          <button
            type="button"
            disabled={flatLocked}
            title={flatLocked ? "Existing position on this side uses PNL_SHARE" : "Standard taker fee on open & close"}
            className={`v2-fee-btn ${effectiveFeeMode === "FLAT" ? "active" : ""}`}
            onClick={() => setFeeMode("FLAT")}
          >
            <strong>{mt.flatLabel}</strong>
            <span>{market?.taker_fee_bps ?? 6} bps</span>
          </button>
          <button
            type="button"
            disabled={shareLocked}
            title={
              !pnlShareEnabled
                ? "Requires PNL_SHARE active on market"
                : lockedMode === "FLAT"
                  ? "Existing position on this side uses FLAT fee mode"
                  : `Pay $0 upfront; share ${sharePct}% of winning close PnL`
            }
            className={`v2-fee-btn ${effectiveFeeMode === "PNL_SHARE" ? "active is-pnl" : ""}`}
            onClick={() => setFeeMode("PNL_SHARE")}
          >
            <strong>
              {mt.pnlShareLabel}
              {pnlShareEnabled && <em className="v2-free-tag">{mt.freeOpenTag}</em>}
            </strong>
            <span>$0 · {sharePct}%</span>
          </button>
        </div>
      </div>
    );
  }

  function renderSkewEdgeNotice() {
    if (preview?.skewEdge.favorable || (preview && (preview.feeWaivedUSD8 > 0n || preview.makerRebateUSD8 > 0n))) {
      const bpsText =
        preview.skewEdge.improvedBps >= 10
          ? preview.skewEdge.improvedBps.toFixed(1)
          : preview.skewEdge.improvedBps.toFixed(2);
      const rebateBps = market?.loss_rebate_bps ?? 0;
      const lossBadge = preview.fullCounterSkew && rebateBps > 0;
      return (
        <div className="skew-bonus-banner" role="status">
          <div className="skew-bonus-top">
            <span className="skew-bonus-title">
              <Sparkles size={12} />
              Counter-Skew Edge
            </span>
            <span className="skew-bonus-bps">
              {preview.skewEdge.favorable ? `-${bpsText} bps` : "Skew Rebate"}
            </span>
          </div>
          <div className="skew-bonus-sub" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span>
              {preview.skewEdge.favorable ? `Price save ${formatUsd8(preview.skewEdge.savingsUsd8)}` : "Counter-skew flow"}
              {preview.feeWaivedUSD8 > 0n ? ` · ${formatUsd8(preview.feeWaivedUSD8)} fee waived` : ""}
              {preview.makerRebateUSD8 > 0n ? ` · +${formatUsd8(preview.makerRebateUSD8)} rebate` : ""}
            </span>
            {lossBadge && (
              <span className="v2-pill rebate">
                {(rebateBps / 100).toFixed(0)}% Loss Rebate eligible
              </span>
            )}
          </div>
        </div>
      );
    }
    if (counterSkewSide && !effReduceOnly) {
      return (
        <div className="skew-rebalance-hint">
          <span>
            <strong className={counterSkewSide === "LONG" ? "pos-long" : "pos-short"}>{counterSkewSide}</strong>{" "}
            currently gets counter-skew price improvement
          </span>
          <button
            type="button"
            className="skew-switch-btn"
            onClick={() => setSide(counterSkewSide)}
          >
            Switch
          </button>
        </div>
      );
    }
    return null;
  }

  return (
    <aside className="pane ticket-pane" aria-label="Order Entry">
      <div className="ticket-head">
        <div className="ticket-mode-switch" role="tablist" aria-label="Order ticket mode">
          <button
            type="button"
            role="tab"
            aria-selected={ticketMode === "pro"}
            className={`ticket-mode-btn ${ticketMode === "pro" ? "active" : ""}`}
            onClick={() => setTicketMode("pro")}
          >
            {ticketMode === "pro" && (
              <motion.span
                layoutId="ticket-mode-pill"
                className="ticket-mode-pill"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">Pro</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ticketMode === "flash"}
            className={`ticket-mode-btn ${ticketMode === "flash" ? "active" : ""}`}
            onClick={() => setTicketMode("flash")}
          >
            {ticketMode === "flash" && (
              <motion.span
                layoutId="ticket-mode-pill"
                className="ticket-mode-pill is-flash"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Zap size={11} />
              Flash
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ticketMode === "rfq"}
            className={`ticket-mode-btn ${ticketMode === "rfq" ? "active" : ""}`}
            onClick={() => setTicketMode("rfq")}
          >
            {ticketMode === "rfq" && (
              <motion.span
                layoutId="ticket-mode-pill"
                className="ticket-mode-pill is-rfq"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <ArrowLeftRight size={11} />
              RFQ
            </span>
          </button>
        </div>

        <div className="ticket-head-tools">
          {cliFallback && (
            <button
              type="button"
              className={`ticket-icon-pill ${showCli ? "active" : ""}`}
              onClick={() => setShowCli((v) => !v)}
              title="Toggle gnokey CLI command"
              aria-label="Toggle gnokey CLI command"
            >
              <Terminal size={12} />
            </button>
          )}
          <button
            className="btn-ghost"
            onClick={() => setShowSlippage((v) => !v)}
            title="Max slippage settings"
          >
            <Settings2 size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
            <span className="mono">
              {(() => {
                const parsed = parseDecimalToBigInt(slippageBps, 0);
                const val = parsed !== null && parsed > 0n ? Number(parsed < 10n ? 10n : parsed > 2000n ? 2000n : parsed) : 100;
                return (val / 100).toFixed(2);
              })()}
              %
            </span>
          </button>
        </div>
      </div>

      {showSlippage && (
        <div className="summary-panel" style={{ gap: 8 }}>
          <div className="field-label">
            <span>Max Execution Slippage</span>
            <span className="mono text-muted">bps (100 = 1%)</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr) 1.2fr", gap: 4 }}>
            {SLIPPAGE_PRESETS.map((preset) => (
              <button
                key={preset}
                className={`pct-chip ${slippageBps === preset ? "active" : ""}`}
                onClick={() => setSlippageBps(preset)}
              >
                {(Number(preset) / 100).toFixed(1)}%
              </button>
            ))}
            <input
              className="pct-chip mono"
              style={{ textAlign: "center", padding: "0 4px", color: "var(--text-primary)" }}
              value={slippageBps}
              onChange={(e) => setSlippageBps(e.target.value)}
              aria-label="Slippage in bps"
            />
          </div>
        </div>
      )}

      {isFlash ? (
        <>
          <div className="side-split">
            <button
              type="button"
              className={`side-btn ${side === "LONG" ? "is-long" : ""}`}
              onClick={() => setSide("LONG")}
            >
              <TrendingUp size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
              Up · Long
            </button>
            <button
              type="button"
              className={`side-btn ${side === "SHORT" ? "is-short" : ""}`}
              onClick={() => setSide("SHORT")}
            >
              <TrendingDown size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
              Down · Short
            </button>
          </div>

          <div className="field-group">
            <div className="field-label">
              <span>Max Risk (Isolated)</span>
              <div className="ft-denom-toggle" role="group" aria-label="Collateral asset">
                <button
                  type="button"
                  className={`ft-denom-btn ${collateralDenom === "ausdc" ? "active" : ""}`}
                  onClick={() => setCollateralDenom("ausdc")}
                >
                  {stableSym}
                </button>
                <button
                  type="button"
                  className={`ft-denom-btn ${collateralDenom === "ugnot" ? "active" : ""}`}
                  onClick={() => setCollateralDenom("ugnot")}
                >
                  GNOT
                </button>
              </div>
            </div>

            <div className="input-box">
              <input
                value={flashStakeUsd}
                onChange={(e) => setFlashStakeUsd(e.target.value)}
                placeholder="25"
                aria-label="Max risk stake in USD"
              />
              <span className="input-suffix">USD</span>
            </div>

            {collateralDenom === "ugnot" && (
              <div className="ft-hint">
                {gnotPrice8 > 0n && preview
                  ? `≈ ${formatToken6(preview.collAmt6)} GNOT @ ${Number(ugnotFactorBps) / 100}% collateral factor`
                  : "Waiting for live GNOT/USD oracle tick..."}
              </div>
            )}

            <div className="ft-chip-row-4">
              {FLASH_STAKE_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={`pct-chip ${flashStakeUsd === amt ? "active" : ""}`}
                  onClick={() => setFlashStakeUsd(amt)}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <div className="field-label">
              <span>Multiplier</span>
              <span className="mono" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                {effectiveLev}x <span className="text-muted">/ {maxLev}x</span>
              </span>
            </div>
            <input
              type="range"
              className="lev-slider"
              min={1}
              max={maxLev}
              value={effectiveLev}
              onChange={(e) => setLeverage(Number(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--accent) ${sliderPct}%, var(--border) ${sliderPct}%)`,
              }}
              aria-label="Multiplier"
            />
            <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
              {visibleStops.map((stop) => (
                <button
                  key={stop}
                  type="button"
                  className={`pct-chip ${effectiveLev === stop ? "active" : ""}`}
                  style={{ flex: 1 }}
                  onClick={() => setLeverage(stop)}
                >
                  {stop}x
                </button>
              ))}
            </div>
          </div>

          <div className="field-group">
            <div className="field-label">
              <span>Take Profit (ROI)</span>
              <span className="mono pos-long">
                {flashTargets && !flashTargets.tpUnreachable
                  ? `+${flashTargets.tpMovePct.toFixed(2)}% move`
                  : flashTargets?.tpUnreachable
                    ? "Unreachable"
                    : "—"}
              </span>
            </div>
            <div className="ft-chip-row-4">
              {FLASH_TP_PRESETS.map((pct) => {
                const disabledShort = side === "SHORT" && pct >= effectiveLev * 98;
                return (
                  <button
                    key={pct}
                    type="button"
                    disabled={disabledShort}
                    title={disabledShort ? "Target price cannot drop below $0" : `Take profit at +${pct}% ROI`}
                    className={`pct-chip ${flashTpPct === pct && !disabledShort ? "active" : ""}`}
                    onClick={() => setFlashTpPct(pct)}
                  >
                    +{pct}%
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field-group">
            <div className="field-label">
              <span>Stop Loss (ROI)</span>
              <span className="mono pos-short">
                {flashSlPct === 0 || flashTargets?.slBeyondLiq
                  ? "Liq. cap"
                  : flashTargets
                    ? `${side === "LONG" ? "-" : "+"}${flashTargets.slMovePct.toFixed(2)}% move`
                    : "—"}
              </span>
            </div>
            <div className="ft-chip-row-4">
              {FLASH_SL_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`pct-chip ${flashSlPct === pct ? "active" : ""}`}
                  onClick={() => setFlashSlPct(pct)}
                >
                  {pct === 0 ? "Max" : `-${pct}%`}
                </button>
              ))}
            </div>
            {flashTargets?.slBeyondLiq && preview && preview.liqPrice > 0 && (
              <div className="ft-hint is-warn">
                Isolated liq. ({formatMarketPriceNum(preview.liqPrice, market)}) triggers before -{flashSlPct}% — SL skipped.
              </div>
            )}
          </div>

          {renderFeeModeSwitch()}

          <div className="ft-payoff-card">
            <div className="ft-payoff-grid">
              <div className="ft-payoff-cell is-tp">
                <span className="ft-payoff-label">TARGET</span>
                <strong className="ft-payoff-price">
                  {flashTargets
                    ? flashTargets.tpUnreachable
                      ? "Unreachable"
                      : formatMarketPrice(flashTargets.tpPrice8, market)
                    : "—"}
                </strong>
                <span className="ft-payoff-pnl">
                  {flashTargets && !flashTargets.tpUnreachable
                    ? `${flashTargets.estNetProfitUsd8 >= 0n ? "+" : ""}${formatUsd8(flashTargets.estNetProfitUsd8)} net`
                    : "Adjust TP/Lev"}
                </span>
              </div>

              <div className="ft-payoff-cell is-sl">
                <span className="ft-payoff-label">
                  {flashTargets && flashTargets.slPrice8 === 0n ? "LIQ. CAP" : "STOP"}
                </span>
                <strong className="ft-payoff-price">
                  {flashTargets
                    ? flashTargets.slPrice8 > 0n
                      ? formatMarketPrice(flashTargets.slPrice8, market)
                      : preview && preview.liqPrice > 0
                        ? formatMarketPriceNum(preview.liqPrice, market)
                        : "—"
                    : "—"}
                </strong>
                <span className="ft-payoff-pnl">
                  {flashTargets ? `-${formatUsd8(flashTargets.estMaxLossUsd8)} max` : "—"}
                </span>
              </div>
            </div>

            <div className="ft-payoff-meta">
              <span>Entry {preview && preview.execPrice > 0n ? formatMarketPrice(preview.execPrice, market) : "—"}</span>
              <span>Size {preview ? formatCompactUsd8(preview.sizeDeltaUSD8) : "—"}</span>
              <span>
                {effectiveFeeMode === "PNL_SHARE"
                  ? `$0 open · ${((market?.pnl_share_bps ?? 1500) / 100).toFixed(0)}% win`
                  : `Fee ${preview ? formatUsd8(preview.feeUSD8) : "—"}`}
              </span>
            </div>
          </div>

          {renderSkewEdgeNotice()}

          {pnlShareSkewBlocked && (
            <div className="ft-hint is-warn">
              PNL_SHARE skew cap reached — switch to Flat fee or pick the counter-skew side.
            </div>
          )}

          {belowMinNotional && market && (
            <div className="ft-hint is-warn">
              Min notional is {formatUsd8(market.min_order_size_usd)} — increase stake or multiplier.
            </div>
          )}

          {ugnotCapReason && (
            <div className="ft-hint is-warn">{ugnotCapReason}</div>
          )}
          {orderSafetyError && (
            <div className="ft-hint is-warn">{orderSafetyError}</div>
          )}
          {!orderSafetyError && orderSafetyWarn && (
            <div className="ft-hint is-warn">{orderSafetyWarn}</div>
          )}

          <div className="ft-v1-note">
            {isV2Engine
              ? `Commit–reveal: Step 1 escrows margin + ${(minExecFeeUgnot / 1e6).toFixed(2)} GNOT bounty (CoW batched if matched). Click Arm TP/SL in Positions once filled.`
              : "Legacy v1 commit-reveal: Step 1 commits market entry. Once filled (~1 block), click Arm TP/SL in Positions to attach targets in 1 tx."}
          </div>

          {!account ? (
            <RippleButton variant="primary" style={{ height: 40, width: "100%" }} onClick={onConnect}>
              Connect Adena Wallet
            </RippleButton>
          ) : (
            <RippleButton
              variant={side === "LONG" ? "long" : "short"}
              style={{ width: "100%" }}
              disabled={busy || !preview || belowMinNotional || pnlShareSkewBlocked || Boolean(ugnotCapReason) || Boolean(orderSafetyError) || Boolean(flashTargets?.tpUnreachable)}
              onClick={submitOrder}
            >
              {busy
                ? "Signing in Adena..."
                : `Open ${side === "LONG" ? "Up" : "Down"} · $${rawStakeClean}${tpSuffix}`}
            </RippleButton>
          )}
        </>
      ) : isRfq ? (
        <>
          <div className="side-split">
            <button
              type="button"
              className={`side-btn ${side === "LONG" ? "is-long" : ""}`}
              onClick={() => setSide("LONG")}
            >
              Long
            </button>
            <button
              type="button"
              className={`side-btn ${side === "SHORT" ? "is-short" : ""}`}
              onClick={() => setSide("SHORT")}
            >
              Short
            </button>
          </div>

          <div className="ft-v1-note" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <span>{stableSym} · FLAT · 0% Skew Impact</span>
            <span className="mono" style={{ color: "var(--cyan)" }}>
              Taker {(engineState?.rfq_taker_fee_bps ?? 2)} bp · ±{((engineState?.rfq_max_oracle_dev_bps ?? 100) / 100).toFixed(2)}%
            </span>
          </div>

          <div className="field-group">
            <div className="field-label">
              <span>Fill Notional (USD)</span>
              <span className="mono text-muted">Zero-Impact Atomic Swap</span>
            </div>
            <div className="input-box">
              <input
                value={rfqSizeUsdInput}
                onChange={(e) => setRfqSizeUsdInput(e.target.value)}
                placeholder="500"
                aria-label="RFQ fill size USD"
              />
              <span className="input-suffix">USD</span>
            </div>
            <div className="ft-chip-row-4">
              {["100", "500", "2500", "10000"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`pct-chip ${rfqSizeUsdInput === preset ? "active" : ""}`}
                  onClick={() => setRfqSizeUsdInput(preset)}
                >
                  ${Number(preset).toLocaleString("en-US")}
                </button>
              ))}
            </div>
          </div>

          {!effReduceOnly && (
            <div className="field-group">
              <div className="field-label">
                <span>{stableSym} Collateral (Max {maxLev}x)</span>
                {account && (
                  <span
                    className="mono"
                    style={{ cursor: "pointer" }}
                    onClick={() => setRfqCollInput(formatFixedFloor(toSafeBigInt(ausdcBalance), 6, 6))}
                  >
                    Avail: {formatToken6(ausdcBalance)} {stableSym}
                  </span>
                )}
              </div>
              <div className="input-box">
                <input
                  value={rfqCollInput}
                  onChange={(e) => setRfqCollInput(e.target.value)}
                  placeholder="100"
                  aria-label={`RFQ ${stableSym} collateral`}
                />
                <span className="input-suffix">{stableSym}</span>
              </div>
            </div>
          )}

          <label
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 12,
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <span>{mt.reduceOnlyLabel} (Close via RFQ)</span>
            <input
              type="checkbox"
              checked={reduceOnly}
              onChange={(e) => setReduceOnly(e.target.checked)}
              style={{ accentColor: "var(--cyan)", cursor: "pointer" }}
            />
          </label>

          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              disabled={rfqFetching || !network.rfqUrl}
              onClick={() => void requestRfqQuote()}
            >
              <RefreshCw size={11} />
              <span>{rfqFetching ? "Quoting..." : "Request Quote"}</span>
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setShowRfqPaste((v) => !v)}
            >
              {showRfqPaste ? "Hide JSON" : "Paste Signed JSON"}
            </button>
          </div>

          {showRfqPaste && (
            <textarea
              className="rfq-paste-box"
              value={rfqPasteRaw}
              onChange={(e) => handleApplyRfqJson(e.target.value)}
              placeholder='{"market_id":"BTC-USD","maker":"g1...","maker_is_buy":false,"maker_reduce_only":false,"maker_collateral_bps":2000,"quote_price":...,"sig_hex":"..."}'
              aria-label="Paste signed RFQ quote JSON"
            />
          )}

          {rfqFetchError && (
            <div className="ft-hint is-warn">{rfqFetchError}</div>
          )}

          {rfqQuote && (() => {
            const ttlTotal = Math.max(1, rfqQuote.ttl_sec || 15);
            const remSec = Math.max(0, rfqQuote.expiry - nowSecState);
            const ttlPct = Math.min(100, (remSec / ttlTotal) * 100);
            const isSigned = Boolean(/^[0-9a-fA-F]{128}$/.test((rfqQuote.sig_hex || "").trim()) && rfqQuote.maker);
            const feeUsd8 = (rfqFillSize8 * toSafeBigInt(engineState?.rfq_taker_fee_bps ?? rfqQuote.taker_fee_bps ?? 2)) / 10_000n;
            return (
              <div className="rfq-quote-card">
                <div className="rfq-quote-head">
                  <span className={`v2-pill ${isSigned ? "pnl" : "cow"}`}>
                    {isSigned ? "SIGNED QUOTE" : "INDICATIVE"}
                  </span>
                  <span className="mono text-muted" style={{ fontSize: 11 }}>
                    {remSec > 0 ? `TTL ${remSec}s` : "Expired"} · #{rfqQuote.nonce}
                  </span>
                </div>
                <div className="rfq-quote-price mono">
                  {formatMarketPrice(rfqQuote.quote_price, market, ratio)}
                </div>
                <div className="rfq-ttl-track">
                  <div className="rfq-ttl-fill" style={{ width: `${ttlPct}%` }} />
                </div>
                <div className="summary-row" style={{ fontSize: 11 }}>
                  <span>RFQ Taker Fee ({engineState?.rfq_taker_fee_bps ?? 2} bp)</span>
                  <strong>{formatUsd8(feeUsd8)} {stableSym}</strong>
                </div>
                <div className="summary-row" style={{ fontSize: 11 }}>
                  <span>Maker Counterparty</span>
                  <strong className="mono">
                    {rfqQuote.maker ? `${rfqQuote.maker.slice(0, 8)}...${rfqQuote.maker.slice(-5)}` : "No maker key (indicative)"}
                  </strong>
                </div>
              </div>
            );
          })()}

          {rfqValidationError && (
            <div className="ft-hint is-warn">{rfqValidationError}</div>
          )}

          {!account ? (
            <RippleButton variant="primary" style={{ height: 40, width: "100%" }} onClick={onConnect}>
              {mt.connectToTrade}
            </RippleButton>
          ) : (
            <RippleButton
              variant={side === "LONG" ? "long" : "short"}
              style={{ width: "100%" }}
              disabled={busy || !rfqCanSubmit}
              onClick={submitRfqOrder}
            >
              {busy ? "Settling RFQ..." : `Fill RFQ Quote (${market?.market_id ?? ""})`}
            </RippleButton>
          )}
        </>
      ) : (
        <>
          <div className="side-split">
            <button
              className={`side-btn ${side === "LONG" ? "is-long" : ""}`}
              onClick={() => setSide("LONG")}
            >
              Long
            </button>
            <button
              className={`side-btn ${side === "SHORT" ? "is-short" : ""}`}
              onClick={() => setSide("SHORT")}
            >
              Short
            </button>
          </div>

          <div className="ticket-subtabs">
            {(["MARKET", "LIMIT", "TP", "SL"] as OrderType[]).map((t) => {
              const isActive = orderType === t;
              return (
                <button
                  key={t}
                  type="button"
                  className={`u-tab has-glider ${isActive ? "active" : ""}`}
                  style={{ fontSize: 11 }}
                  onClick={() => setOrderType(t)}
                >
                  {isActive && (
                    <motion.span
                      layoutId="ticket-type-line"
                      className="u-tab-glider"
                      transition={
                        reduced
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 34 }
                      }
                    />
                  )}
                  <span className="animated-tab-label">{t}</span>
                </button>
              );
            })}
          </div>

          {!reduceOnly ? (
            <div className="field-group">
              <div className="field-label">
                <span>{mt.collateralLabel} ({collateralDenom === "ugnot" ? `${Number(ugnotFactorBps) / 100}% Factor` : "100% USD"})</span>
                {account && (
                  <span className="mono" style={{ cursor: "pointer" }} onClick={() => applyPercent(100)}>
                    Avail: {formatToken6(availTokenDisplay)} {collateralDenom === "ausdc" ? stableSym : "GNOT"}
                  </span>
                )}
              </div>

              <div className="side-split">
                <button
                  className={`side-btn ${collateralDenom === "ausdc" ? "active" : ""}`}
                  style={{
                    height: 27,
                    fontSize: 11,
                    background: collateralDenom === "ausdc" ? "var(--bg-elevated)" : "transparent",
                    color: collateralDenom === "ausdc" ? "var(--text-primary)" : undefined,
                    borderColor: collateralDenom === "ausdc" ? "var(--border-strong)" : "transparent",
                  }}
                  onClick={() => setCollateralDenom("ausdc")}
                >
                  {stableSym}
                </button>
                <button
                  className={`side-btn ${collateralDenom === "ugnot" ? "active" : ""}`}
                  style={{
                    height: 27,
                    fontSize: 11,
                    background: collateralDenom === "ugnot" ? "var(--bg-elevated)" : "transparent",
                    color: collateralDenom === "ugnot" ? "var(--text-primary)" : undefined,
                    borderColor: collateralDenom === "ugnot" ? "var(--border-strong)" : "transparent",
                  }}
                  onClick={() => setCollateralDenom("ugnot")}
                >
                  GNOT (ugnot)
                </button>
              </div>

              <div className="input-box">
                <input
                  value={collateralInput}
                  onChange={(e) => setCollateralInput(e.target.value)}
                  placeholder={collateralDenom === "ausdc" ? "100.00" : "1000.00"}
                  aria-label="Collateral amount"
                />
                <span className="input-suffix">{collateralDenom === "ausdc" ? stableSym : "GNOT"}</span>
              </div>
              {collateralDenom === "ausdc" && account && ausdcBalance === 0 && safeMintUrl && (
                <div className="ft-hint">
                  Need collateral?{" "}
                  <a href={safeMintUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--cyan)" }}>
                    Mint {stableSym} ↗
                  </a>
                </div>
              )}

              {collateralDenom === "ausdc" && (
                <div className="dollar-preset-row">
                  {["25", "100", "500", "1000"].map((amt) => (
                    <button
                      key={`usd-${amt}`}
                      className={`pct-chip ${collateralInput === amt ? "active" : ""}`}
                      type="button"
                      onClick={() => setCollateralInput(amt)}
                    >
                      ${amt === "1000" ? "1k" : amt}
                    </button>
                  ))}
                </div>
              )}

              <div className="pct-row">
                {[10, 25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    className="pct-chip"
                    type="button"
                    onClick={() => applyPercent(pct)}
                    disabled={!account || availTokenDisplay <= 0}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="field-group">
              <div className="field-label">
                <span>Close Notional (USD)</span>
                <span className="mono text-muted">0 collateral required</span>
              </div>
              <div className="input-box">
                <input
                  value={reduceSizeUsdInput}
                  onChange={(e) => setReduceSizeUsdInput(e.target.value)}
                  placeholder="500"
                  aria-label="Reduce notional USD"
                />
                <span className="input-suffix">USD</span>
              </div>
            </div>
          )}

          {orderType !== "MARKET" && (
            <div className="field-group">
              <div className="field-label">
                <span>Trigger Price ({ratio ? quoteSym : "USD"})</span>
                <button
                  className="btn-ghost"
                  style={{ height: 20, fontSize: 10 }}
                  onClick={() =>
                    oraclePrice8 > 0 && setTriggerInput((oraclePrice8 / 1e8).toFixed(ratio && oraclePrice8 < 1e8 ? 5 : 2))
                  }
                >
                  Mid
                </button>
              </div>
              <div className="input-box">
                <input
                  value={triggerInput}
                  onChange={(e) => setTriggerInput(e.target.value)}
                  placeholder={oraclePrice8 > 0 ? (oraclePrice8 / 1e8).toFixed(ratio && oraclePrice8 < 1e8 ? 5 : 2) : "0.00"}
                  aria-label={`Trigger price ${ratio ? quoteSym : "USD"}`}
                />
                <span className="input-suffix">{ratio ? quoteSym : "USD"}</span>
              </div>
            </div>
          )}

          {renderFeeModeSwitch()}

          {!reduceOnly && (
            <div className="field-group">
              <div className="field-label">
                <span>{mt.leverageLabel}</span>
                <span className="mono" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                  {effectiveLev}x <span className="text-muted">/ {maxLev}x</span>
                </span>
              </div>
              <input
                type="range"
                className="lev-slider"
                min={1}
                max={maxLev}
                value={effectiveLev}
                onChange={(e) => setLeverage(Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent) ${sliderPct}%, var(--border) ${sliderPct}%)`,
                }}
                aria-label={mt.leverageLabel}
              />
              <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                {visibleStops.map((stop) => (
                  <button
                    key={stop}
                    className={`pct-chip ${effectiveLev === stop ? "active" : ""}`}
                    style={{ flex: 1 }}
                    onClick={() => setLeverage(stop)}
                  >
                    {stop}x
                  </button>
                ))}
              </div>
            </div>
          )}

          <label
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 12,
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <span>{mt.reduceOnlyLabel}</span>
            <input
              type="checkbox"
              checked={reduceOnly}
              onChange={(e) => setReduceOnly(e.target.checked)}
              style={{ accentColor: "var(--accent)", cursor: "pointer" }}
            />
          </label>

          {renderSkewEdgeNotice()}

          <div className="summary-panel">
            <div className="summary-row">
              <span>{mt.orderNotional}</span>
              <strong>{preview ? formatUsd8(preview.sizeDeltaUSD8) : "—"}</strong>
            </div>
            <div className="summary-row">
              <span>{mt.estExecution}</span>
              <strong>{preview && preview.execPrice > 0n ? formatMarketPrice(preview.execPrice, market, ratio) : "—"}</strong>
            </div>
            <div className="summary-row">
              <span>{mt.skewImpact}</span>
              <strong
                style={{
                  color: preview?.skewEdge.favorable
                    ? "var(--long)"
                    : preview && Math.abs(preview.impactBps) >= 25
                      ? "var(--warn)"
                      : undefined,
                }}
              >
                {preview
                  ? `${preview.impactBps >= 0 ? "+" : ""}${preview.impactBps} bps${preview.skewEdge.favorable ? " (Bonus)" : ""}`
                  : "—"}
              </strong>
            </div>
            {!reduceOnly && preview && preview.softLiqPrice > 0 && (
              <div className="summary-row">
                <span>{mt.estSoftLiq}</span>
                <strong style={{ color: "var(--cobalt-soft)" }}>
                  {formatMarketPriceNum(preview.softLiqPrice, market)}
                </strong>
              </div>
            )}
            {!reduceOnly && (
              <div className="summary-row">
                <span>{mt.estLiqPrice}</span>
                <strong style={{ color: preview && preview.liqPrice > 0 ? "var(--warn)" : undefined }}>
                  {preview && preview.liqPrice > 0 ? formatMarketPriceNum(preview.liqPrice, market) : "—"}
                </strong>
              </div>
            )}
            <div className="summary-row">
              <span>{mt.feeAndBounty}</span>
              <strong>
                {effectiveFeeMode === "PNL_SHARE" ? (
                  <>
                    <span className="pos-long">$0.00 open</span> ({((market?.pnl_share_bps ?? 1500) / 100).toFixed(0)}% win)
                  </>
                ) : preview && preview.feeWaivedUSD8 > 0n ? (
                  <>
                    <s className="text-muted" style={{ fontWeight: 400, marginRight: 4 }}>
                      {formatUsd8(preview.baseFeeUSD8)}
                    </s>
                    <span className="pos-long">{formatUsd8(preview.feeUSD8)}</span>
                  </>
                ) : preview ? (
                  formatUsd8(preview.feeUSD8)
                ) : (
                  "—"
                )}{" "}
                + {(minExecFeeUgnot / 1e6).toFixed(2)} GNOT
              </strong>
            </div>
            {preview && preview.makerRebateUSD8 > 0n && (
              <div className="summary-row">
                <span>Est. Maker Rebate</span>
                <strong className="pos-long">+{formatUsd8(preview.makerRebateUSD8)} {stableSym}</strong>
              </div>
            )}
            {(market?.cow_fee_discount_bps ?? 0) > 0 && effectiveFeeMode === "FLAT" && (
              <div className="summary-row">
                <span>CoW Batch Auction</span>
                <strong
                  style={{ color: "var(--cobalt-soft)" }}
                  title={
                    (market?.cow_trader_window_sec ?? 0) > 0
                      ? `Discount cap ${formatCompactUsd8(market?.cow_trader_window_cap_usd ?? 0)} / ${Math.round((market?.cow_trader_window_sec ?? 3600) / 60)}m; ${market?.cow_trader_cooldown_sec ?? 30}s cooldown. Batch netting stays active.`
                      : undefined
                  }
                >
                  up to {((market?.cow_fee_discount_bps ?? 0) / 100).toFixed(0)}% fee off
                </strong>
              </div>
            )}
          </div>

          {preview && preview.sizeDeltaUSD8 > 0n && !reduceOnly && (() => {
            const takerBps = toSafeBigInt(market?.taker_fee_bps ?? 6);
            const cowDiscBps = toSafeBigInt(market?.cow_fee_discount_bps ?? 5000);
            const flatFee8 = (preview.sizeDeltaUSD8 * takerBps) / 10_000n;
            const cowFee8 = (flatFee8 * (10_000n - cowDiscBps)) / 10_000n;
            const pnlPct = ((market?.pnl_share_bps ?? 1500) / 100).toFixed(0);
            return (
              <div className="fee-compare-strip" aria-label="Fee mode cost comparison">
                <div className={`fee-compare-cell ${effectiveFeeMode === "FLAT" ? "is-active" : ""}`}>
                  <span>{mt.feeCompareFlat}</span>
                  <strong>{preview.feeWaivedUSD8 > 0n && effectiveFeeMode === "FLAT" ? "$0.00" : formatUsd8(flatFee8)}</strong>
                </div>
                <div className={`fee-compare-cell ${effectiveFeeMode === "FLAT" && (market?.cow_fee_discount_bps ?? 0) > 0 ? "" : ""}`}>
                  <span>{mt.feeCompareCow}</span>
                  <strong style={{ color: "var(--cobalt-soft)" }}>{formatUsd8(cowFee8)}</strong>
                </div>
                <div className={`fee-compare-cell ${effectiveFeeMode === "PNL_SHARE" ? "is-active" : ""}`}>
                  <span>{mt.feeComparePnl}</span>
                  <strong className="pos-long">$0 ({pnlPct}%)</strong>
                </div>
              </div>
            );
          })()}

          {ugnotCapReason && (
            <div className="ft-hint is-warn">{ugnotCapReason}</div>
          )}

          {pnlShareSkewBlocked && (
            <div className="ft-hint is-warn">
              PNL_SHARE skew cap reached — switch to Flat fee or pick the counter-skew side.
            </div>
          )}

          {belowMinNotional && market && (
            <div className="ft-hint is-warn">
              Min notional is {formatUsd8(market.min_order_size_usd)} — increase collateral or leverage.
            </div>
          )}
          {orderSafetyError && (
            <div className="ft-hint is-warn">{orderSafetyError}</div>
          )}
          {!orderSafetyError && orderSafetyWarn && (
            <div className="ft-hint is-warn">{orderSafetyWarn}</div>
          )}

          {!account ? (
            <RippleButton variant="primary" style={{ height: 40, width: "100%" }} onClick={onConnect}>
              {mt.connectToTrade}
            </RippleButton>
          ) : (
            <RippleButton
              variant={side === "LONG" ? "long" : "short"}
              style={{ width: "100%" }}
              disabled={busy || !preview || belowMinNotional || pnlShareSkewBlocked || Boolean(ugnotCapReason) || Boolean(orderSafetyError)}
              onClick={submitOrder}
            >
              {busy
                ? "..."
                : `${reduceOnly ? mt.reduceOnlyLabel : side === "LONG" ? mt.placeLong : mt.placeShort} ${market?.market_id ?? ""} (${orderType})`}
            </RippleButton>
          )}
        </>
      )}

      {showCli && cliFallback && (
        <div className="cli-box">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <span className="mono text-muted" style={{ fontSize: 10 }}>gnokey CLI</span>
            <button
              className="btn-ghost"
              style={{ height: 22 }}
              onClick={async () => {
                const ok = await copyToClipboard(cliFallback);
                if (!ok) return;
                setCopiedCli(true);
                if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                copyTimerRef.current = setTimeout(() => setCopiedCli(false), 1800);
              }}
            >
              {copiedCli ? <Check size={11} /> : <Copy size={11} />}
              <span style={{ marginLeft: 4 }}>{copiedCli ? "Copied" : "Copy"}</span>
            </button>
          </div>
          {cliFallback}
        </div>
      )}

      <div className="margin-footer-compact">
        <div className="summary-row" style={{ fontSize: 11 }}>
          <span>{mt.lpVaultLiquidity}</span>
          <strong>{vault ? formatCompactUsd8(availPoolAusdc * 100) : "—"}</strong>
        </div>
        {vault && (() => {
          const utilPct =
            availPoolAusdc > 0 && market
              ? Math.min(100, (Math.abs(market.long_size_usd - market.short_size_usd) / (availPoolAusdc * 100)) * 100)
              : 0;
          const maxNetPct = (vault.max_utilization_bps ?? 8000) / 100;
          const totalUtil = computeVaultUtilization(allMarketsForUtil, availPoolAusdc, vault.max_utilization_bps ?? 8000);
          return (
          <div style={{ marginTop: 2 }}>
            <div className="gauge-track" style={{ height: 4 }}>
              <div
                className="gauge-fill"
                style={{ width: `${utilPct}%` }}
              />
            </div>
            <div className="mono text-muted" style={{ fontSize: 10, marginTop: 3, display: "flex", justifyContent: "space-between" }}>
              <span>
                Net {totalUtil ? totalUtil.netPct.toFixed(1) : "0.0"}%/{maxNetPct}% · Gross {totalUtil ? totalUtil.grossPct.toFixed(1) : "0.0"}%/{maxNetPct * 2}%
              </span>
              <span>CoW {(market?.cow_fee_discount_bps ?? 0) / 100}% off</span>
            </div>
          </div>
          );
        })()}
      </div>
    </aside>
  );
}
