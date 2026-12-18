import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Coins,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
  Lock,
  Percent,
  Radio,
  Repeat,
  Scissors,
  ShieldCheck,
  Sparkles,
  Terminal,
  Vault,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import type { Market24hStats } from "../lib/marketStats";
import {
  computeEffectiveTrancheShareBps,
  deriveMarketTick,
  deriveMarketTickHistory,
  filterContinuousTicks,
  formatCompactUsd8,
  formatMarketPrice,
  formatToken6,
  formatUsd8,
  isRatioMarket,
  quoteTokenSymbol,
  toSafeBigInt,
} from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import type {
  BoltTickFrame,
  EngineState,
  FeeMode,
  MarketInfo,
  NetworkConfig,
  OracleTelemetry,
  PriceDirection,
  SolvencySnapshot,
  TickPoint,
  VaultState,
} from "../types/perp";
import {
  AnimatedTabs,
  CountingNumber,
  GradientText,
  RippleButton,
  ShimmeringText,
  SlidingNumber,
  SpotlightCard,
  StarsBackground,
  type AnimatedTabItem,
} from "./animate-ui";
import { AssetBadge, AstroLogo } from "./AssetBadge";
import type { AppTab } from "./Header";
import type { LegalTab } from "./LegalModal";
import { MiniSparkline } from "./MiniSparkline";

interface HomeViewProps {
  network: NetworkConfig;
  account: string;
  ugnotBalance?: number;
  ausdcBalance?: number;
  busy: boolean;
  markets: MarketInfo[];
  ticksByFeed: Record<string, BoltTickFrame>;
  priceDirByFeed: Record<string, { dir: PriceDirection; nonce: number }>;
  tickHistoryByFeed: Record<string, TickPoint[]>;
  engineState?: EngineState;
  vaultState?: VaultState;
  solvency?: SolvencySnapshot;
  oracleTelemetry: OracleTelemetry;
  stats24h?: Record<string, Market24hStats>;
  onLaunchTrade: (marketId?: string, opts?: { side?: "LONG" | "SHORT"; feeMode?: FeeMode }) => void;
  onNavigate: (tab: AppTab) => void;
  onConnect: () => void;
  onClaimFaucet: () => void;
  onOpenOnboarding: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

type MarketKindTab = "all" | "usd" | "ratio";
type IncentiveScenario = "win" | "loss" | "counter";

function computeHourlyFundingPct(mkt: MarketInfo): number {
  if (!mkt.skew_scale_usd) return 0;
  const maxPctYr = mkt.max_funding_rate_per_year_bps / 100;
  const rawPctYr = ((mkt.long_size_usd - mkt.short_size_usd) / mkt.skew_scale_usd) * maxPctYr;
  const clamped = Math.max(-maxPctYr, Math.min(maxPctYr, rawPctYr));
  return clamped / (365 * 24);
}

export function HomeView({
  network,
  account,
  ugnotBalance = 0,
  ausdcBalance = 0,
  busy,
  markets,
  ticksByFeed,
  priceDirByFeed,
  tickHistoryByFeed,
  engineState,
  vaultState,
  solvency,
  oracleTelemetry,
  stats24h = {},
  onLaunchTrade,
  onNavigate,
  onConnect,
  onClaimFaucet,
  onOpenOnboarding,
  onOpenLegal,
}: HomeViewProps) {
  const { m } = useI18n();
  const mh = m.home;
  const [stageFilter, setStageFilter] = useState<MarketKindTab>("all");
  const [tableFilter, setTableFilter] = useState<MarketKindTab>("all");
  const [previewMarketId, setPreviewMarketId] = useState<string>("BTC-USD");
  const [previewFeeMode, setPreviewFeeMode] = useState<FeeMode>("PNL_SHARE");
  const [simMode, setSimMode] = useState<"fees" | "softliq">("fees");
  const [calcNotional, setCalcNotional] = useState<number>(5000);
  const [calcScenario, setCalcScenario] = useState<IncentiveScenario>("win");
  const [liqLev, setLiqLev] = useState<10 | 20>(10);
  const [liqDrawdown, setLiqDrawdown] = useState<number>(8.4);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [copiedPor, setCopiedPor] = useState<boolean>(false);
  const [activeStep, setActiveStep] = useState<number>(0);
  const [archTab, setArchTab] = useState<"modules" | "vault" | "lifecycle">("modules");
  const [copiedRealm, setCopiedRealm] = useState<string>("");
  const realmCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const porCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    return () => {
      if (realmCopyTimerRef.current) clearTimeout(realmCopyTimerRef.current);
      if (porCopyTimerRef.current) clearTimeout(porCopyTimerRef.current);
    };
  }, []);

  const isV2Engine = engineState?.total_cow_matched_usd !== undefined;
  const isV3Engine = engineState?.lp_commit_required !== undefined;
  const isMainnet = network.id.startsWith("mainnet");
  const stableSym = quoteTokenSymbol(network);
  const safeMintUrl = safeHttpUrl(network.mintStableUrl);
  const isPartialNet = network.status === "partial" || !engineState;
  const showFaucet = network.faucetEnabled !== false && !isMainnet;
  const gnowebBase = network.gnowebUrl.trim().replace(/\/+$/, "");
  const stripGnoDomain = (pkg: string) => pkg.replace(/^gno\.land/, "");
  const safeFaucetUrl = showFaucet ? safeHttpUrl(network.faucetUrl) : "";
  const safeEngineGnowebUrl = safeHttpUrl(`${gnowebBase}${stripGnoDomain(network.engineRealm)}`);
  const safeVaultGnowebUrl = safeHttpUrl(`${gnowebBase}${stripGnoDomain(network.vaultRealm)}`);

  const btcTick = ticksByFeed["BTC/USD"];
  const streamSpeedMs = oracleTelemetry.p50Ms ?? oracleTelemetry.lastRttMs;
  const streamBadgeLabel =
    oracleTelemetry.transport === "sse"
      ? "SSE"
      : oracleTelemetry.transport === "poll-bolt"
        ? "BOLT"
        : oracleTelemetry.transport === "poll-pull"
          ? "PULL"
          : oracleTelemetry.transport === "connecting"
            ? "SYNC"
            : "OFFLINE";

  const backingDisplay = solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—";

  const marketMeta = useMemo(() => {
    const usdMarkets: MarketInfo[] = [];
    const ratioMarkets: MarketInfo[] = [];
    for (const m of markets) {
      if (isRatioMarket(m)) ratioMarkets.push(m);
      else usdMarkets.push(m);
    }
    return { usdMarkets, ratioMarkets };
  }, [markets]);

  const filterMarkets = (tab: MarketKindTab) =>
    tab === "usd" ? marketMeta.usdMarkets : tab === "ratio" ? marketMeta.ratioMarkets : markets;

  const stageMarkets = filterMarkets(stageFilter);
  const tableMarkets = filterMarkets(tableFilter);

  const focusedMarket =
    markets.find((m) => m.market_id === previewMarketId) ?? stageMarkets[0] ?? markets[0];
  const focusedTick = deriveMarketTick(focusedMarket, ticksByFeed);
  const focusedIsV2Pnl = (focusedMarket?.pnl_share_bps ?? 0) > 0;
  const effectivePreviewMode: FeeMode = focusedIsV2Pnl ? previewFeeMode : "FLAT";
  const sampleTakerBps = focusedMarket?.taker_fee_bps ?? 6;
  const samplePnlPct = ((focusedMarket?.pnl_share_bps ?? 1500) / 100).toFixed(0);
  const sampleFlatFeeUsd = (1000 * sampleTakerBps) / 10_000;

  // Vault Tranche calculations
  const trancheEnabled = vaultState?.salp_total_supply !== undefined;
  const seniorPoolAusdc = trancheEnabled ? vaultState?.senior_pool_ausdc ?? 0 : 0;
  const juniorPoolAusdc = trancheEnabled
    ? vaultState?.junior_pool_ausdc ?? 0
    : vaultState?.lp_pool_ausdc ?? 0;
  const totalPoolAusdc = seniorPoolAusdc + juniorPoolAusdc;
  const seniorPct = totalPoolAusdc > 0 ? Math.max(0, Math.min(100, (seniorPoolAusdc / totalPoolAusdc) * 100)) : 0;
  const juniorPct = totalPoolAusdc > 0 ? Math.max(0, 100 - seniorPct) : 100;
  const minJuniorPct = (vaultState?.min_junior_ratio_bps ?? 2000) / 100;
  const seniorFeeWeightBps = vaultState?.senior_fee_share_bps ?? 5000;
  const seniorGainWeightBps = vaultState?.senior_pnl_gain_share_bps ?? 3000;
  const feeEff = computeEffectiveTrancheShareBps({
    seniorPool: toSafeBigInt(Math.round(seniorPoolAusdc)),
    juniorPool: toSafeBigInt(Math.round(juniorPoolAusdc)),
    seniorWeightBps: toSafeBigInt(seniorFeeWeightBps),
    minJuniorRatioBps: toSafeBigInt(vaultState?.min_junior_ratio_bps ?? 2000),
    hasSenior: (vaultState?.salp_total_supply ?? 0) > 0,
    hasJunior: (vaultState?.alp_total_supply ?? 0) > 0,
  });
  const seniorFeeMult = (seniorFeeWeightBps / 10_000).toFixed(1);
  const seniorGainMult = (seniorGainWeightBps / 10_000).toFixed(1);
  const juniorFeePct = (feeEff.juniorEffBps / 100).toFixed(0);
  const seniorFeePct = (feeEff.seniorEffBps / 100).toFixed(0);

  // Interactive Calculator figures (deterministic from Engine v3 BTC-USD parameters)
  const calcFlatOpen = (calcNotional * 6) / 10_000;
  const calcGrossWin = calcNotional * 0.2;
  const calcGrossLoss = calcNotional * 0.1;
  const calcFlatTotal = calcFlatOpen * 2;
  const calcPnlShareClose = calcScenario === "win" ? Math.max(calcFlatTotal, calcGrossWin * 0.15) : 0;
  const calcCowTotal = calcFlatTotal * 0.5;
  const calcMakerRebate = (calcNotional * 2) / 10_000;
  const calcLossRebate = calcGrossLoss * 0.2;

  // Interactive Soft Partial Liquidation comparison (LONG $1,000 collateral, 2.0% MMR, 1.5x Soft Trigger, 25% trim, 25 bps bonus)
  const liqMaxDrawdown = liqLev === 10 ? 11 : 5;
  const liqColl = 1000;
  const liqNotional = liqColl * liqLev;
  const mmrRate = 0.02;
  const softMmrRate = 0.03;
  const trimFrac = 0.25;
  const softBonusRate = 0.0025;
  const tradLiqPct = (liqColl / liqNotional - mmrRate) * 100;
  const softTrigPct = (liqColl / liqNotional - softMmrRate) * 100;
  const trimNotional = liqNotional * trimFrac;
  const trimLoss = trimNotional * (softTrigPct / 100);
  const trimFee = trimNotional * softBonusRate;
  const postTrimColl = liqColl - trimLoss - trimFee;
  const postTrimNotional = liqNotional * (1 - trimFrac);
  const newHardLiqPct = ((postTrimColl - postTrimNotional * mmrRate) / postTrimNotional) * 100;

  const tradLiquidated = liqDrawdown >= tradLiqPct;
  const v2SoftTriggered = liqDrawdown >= softTrigPct;
  const v2HardLiquidated = liqDrawdown >= newHardLiqPct;
  const tradEquity = tradLiquidated ? 0 : Math.max(0, liqColl - liqNotional * (liqDrawdown / 100));
  const v2Equity = !v2SoftTriggered
    ? Math.max(0, liqColl - liqNotional * (liqDrawdown / 100))
    : v2HardLiquidated
      ? 0
      : Math.max(0, postTrimColl - postTrimNotional * (liqDrawdown / 100));
  const bouncePct = liqLev === 10 ? 5.0 : 2.5;
  const v2RecoveryEquity = v2HardLiquidated
    ? 0
    : (!v2SoftTriggered ? liqNotional : postTrimNotional) * (bouncePct / 100) + v2Equity;

  const marketTabs: AnimatedTabItem<MarketKindTab>[] = [
    { id: "all", label: `${mh.stageAll} (${markets.length})` },
    { id: "usd", label: `${mh.stageUsd} (${marketMeta.usdMarkets.length})` },
    { id: "ratio", label: `${mh.stageRatio} (${marketMeta.ratioMarkets.length})` },
  ];

  const coreModules = [
    {
      icon: Repeat,
      tag: "ETH-BTC · GNOT-ATOM · BTC-GNOT",
      title: mh.bentoRatioTitle,
      body: mh.bentoRatioDesc,
    },
    {
      icon: Sparkles,
      tag: "0% Open Fee · +2 bps · 300s",
      title: mh.bentoSkewTitle,
      body: mh.bentoSkewDesc,
    },
    {
      icon: Scissors,
      tag: "1.50x MMR Buffer · 25% Trim Step",
      title: mh.bentoSoftTitle,
      body: mh.bentoSoftDesc,
    },
    {
      icon: Cpu,
      tag: "192-Bit Math · 2.4M+ Fuzz Runs",
      title: mh.bentoPorTitle,
      body: mh.bentoPorDesc,
    },
  ];

  const currentStep = mh.pipeSteps[activeStep] ?? mh.pipeSteps[0];

  const realms = [
    {
      name: "engine",
      path: network.engineRealm,
      addr: engineState?.self_address,
      role: "CoW anti-wash auctions, Ratio Perps, PNL_SHARE, 2-Phase LP Queue & Ed25519 RFQ",
    },
    {
      name: "lp_vault",
      path: network.vaultRealm,
      addr: vaultState?.self_address,
      role: "TVL-weighted Senior/Junior (sALP/ALP), ugnot Reserve, Claim Queue & PoR",
    },
    {
      name: "oracle_adapter",
      path: network.adapterRealm,
      addr: "",
      role: "AstroOracle v2 Ed25519 bridge, causal staleness & GnoSwap TWAP deviation hooks",
    },
    {
      name: stableSym === "aUSDC" ? "ausdc" : `ausd (${stableSym})`,
      path: network.ausdcRealm,
      addr: "",
      role: showFaucet
        ? "GRC20 6-decimal settlement asset with permissionless testnet faucet"
        : stableSym === "aUSDC"
          ? "GRC20 6-decimal settlement collateral asset on Gno.land"
          : `CDP-backed Astro aUSD (${stableSym}) 6-decimal settlement collateral`,
    },
  ];

  const renderMarqueeItem = (m: MarketInfo, keyPrefix: string) => {
    const tk = deriveMarketTick(m, ticksByFeed);
    const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
    const ratio = isRatioMarket(m);
    const deltaPct =
      tk && hist.length >= 2 && hist[0].price > 0
        ? ((tk.mark_price / 1e8 - hist[0].price) / hist[0].price) * 100
        : null;

    return (
      <button
        key={`${keyPrefix}-${m.market_id}`}
        type="button"
        className="hv2-marquee-item"
        onClick={() => onLaunchTrade(m.market_id)}
      >
        <AssetBadge symbol={m.market_id} size={16} />
        <span className="hv2-marquee-sym">{m.market_id}</span>
        {ratio && <span className="v2-pill ratio">RATIO</span>}
        <span className="mono">{tk ? formatMarketPrice(tk.mark_price, m, ratio) : "—"}</span>
        <span
          className={`mono ${
            deltaPct === null ? "text-muted" : deltaPct >= 0 ? "pos-long" : "pos-short"
          }`}
        >
          {deltaPct === null ? "—" : `${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(2)}%`}
        </span>
      </button>
    );
  };

  return (
    <div className="home-page">
      {/* 1. Edge-to-Edge Live Market Ticker Marquee */}
      {markets.length > 0 && (
        <div className="hv2-marquee" aria-label={`Live ${network.label} Perpetual Markets`}>
          <div className="hv2-marquee-track">
            <div className="hv2-marquee-group">
              {markets.map((m) => renderMarqueeItem(m, "a"))}
            </div>
            <div className="hv2-marquee-group" aria-hidden="true">
              {markets.map((m) => renderMarqueeItem(m, "b"))}
            </div>
          </div>
        </div>
      )}

      <div className="home-inner">
        {/* 2. Cosmic Framed Hero (ApeX Omni Scale + PopDEX Interactive Stage) */}
        <StarsBackground className="hv2-hero-frame">
          <div className="hv2-hero-grid-bg" aria-hidden="true" />
          <div className="hv2-hero-orb" aria-hidden="true" />

          <section className="hv2-hero" aria-label="AstroPerp Engine v3 Overview">
            <div className="hv2-hero-copy">
              <div className="home-eyebrow-row">
                <button
                  type="button"
                  className="home-eyebrow"
                  onClick={() => onNavigate("status")}
                >
                  <span className={`live-dot ${isPartialNet ? "is-poll" : "is-live"}`} />
                  <span>
                    {network.status === "partial" && !engineState
                      ? "GPAS Pending ·"
                      : isV2Engine
                        ? mh.heroLiveOn
                        : mh.heroOffline}{" "}
                    {network.chainId}
                  </span>
                  {engineState?.block_height ? (
                    <>
                      <span className="text-muted">·</span>
                      <SlidingNumber number={engineState.block_height} prefix="#" />
                    </>
                  ) : null}
                </button>

                <span className="badge-soft badge-brand mono">AstroOracle v2 · Ed25519</span>

                <span className="badge-soft badge-neutral">
                  <ShimmeringText>{markets.length || 7} Perps</ShimmeringText>
                </span>
              </div>

              <h1 className="hv2-title">
                <span>{mh.heroTitleTop}</span>
                <GradientText>{mh.heroTitleAccent}</GradientText>
                <span className="hv2-title-sub">{mh.heroTitleSub}</span>
              </h1>

              <p className="home-lead">{mh.heroDesc}</p>

              <div className="hv2-pill-strip mono">
                <span>
                  <ShieldCheck size={12} color="var(--brand-tint)" />
                  {mh.pill1}
                </span>
                <span>
                  <Percent size={12} color="var(--long)" />
                  {mh.pill2}
                </span>
                <span>
                  <Coins size={12} color="var(--cyan)" />
                  {mh.pill3}
                </span>
              </div>

              <div className="home-cta-row">
                <RippleButton
                  variant="primary"
                  className="home-cta"
                  onClick={() => onLaunchTrade(focusedMarket?.market_id)}
                >
                  <span>{mh.ctaStartTrading}</span>
                  <ArrowRight size={14} />
                </RippleButton>
                <RippleButton
                  variant="secondary"
                  className="home-cta"
                  onClick={() => onNavigate("vault")}
                >
                  <Vault size={14} />
                  <span>{mh.ctaEarnVault}</span>
                </RippleButton>
                <button
                  type="button"
                  className="btn-ghost home-cta-ghost"
                  onClick={() => onNavigate("guide")}
                >
                  <BookOpen size={13} />
                  <span>{mh.ctaGuide}</span>
                </button>
                {showFaucet && (
                  <button
                    type="button"
                    className="btn-ghost home-cta-ghost"
                    disabled={busy}
                    onClick={onClaimFaucet}
                  >
                    <Coins size={13} />
                    <span>{mh.ctaFaucet}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Mini Live Terminal Preview */}
            <div className="hv2-stage-card">
              <div className="pane-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="live-dot is-live" />
                  <strong style={{ fontSize: 12 }}>{mh.stageTitle}</strong>
                </div>
                <div className="mono text-secondary" style={{ fontSize: 11, display: "flex", gap: 8 }}>
                  <span>
                    {streamBadgeLabel}
                    {streamSpeedMs !== null ? ` · ${streamSpeedMs}ms` : ""}
                  </span>
                  {btcTick && (
                    <span style={{ color: "var(--long)" }}>
                      {btcTick.signer_count}/{btcTick.threshold} Quorum
                    </span>
                  )}
                </div>
              </div>

              <div className="hv2-stage-filter">
                <div className="chip-group" role="group" aria-label="Filter stage markets">
                  {(
                    [
                      ["all", `${mh.stageAll} (${markets.length})`],
                      ["usd", `${mh.stageUsd} (${marketMeta.usdMarkets.length})`],
                      ["ratio", `${mh.stageRatio} (${marketMeta.ratioMarkets.length})`],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip-btn ${stageFilter === id ? "active" : ""}`}
                      onClick={() => setStageFilter(id)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <span className="mono text-muted" style={{ fontSize: 10.5 }}>
                  {mh.stageClickHint}
                </span>
              </div>

              <div className="hv2-stage-list">
                {stageMarkets.length === 0 ? (
                  <div className="empty-cell">Loading live {network.chainId} markets...</div>
                ) : (
                  stageMarkets.map((m) => {
                    const tk = deriveMarketTick(m, ticksByFeed);
                    const s24 = stats24h[m.market_id];
                    const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
                    const ratio = isRatioMarket(m);
                    const dir = priceDirByFeed[m.feed_id];
                    const deltaPct = s24
                      ? s24.change24hPct
                      : tk && hist.length >= 2 && hist[0].price > 0
                        ? ((tk.mark_price / 1e8 - hist[0].price) / hist[0].price) * 100
                        : null;
                    const stageSpark =
                      s24 && s24.sparkline.length > 1
                        ? s24.sparkline
                        : hist.slice(-20).map((p) => p.price);
                    const flashClass =
                      dir?.dir === "up"
                        ? "pos-long flash-long"
                        : dir?.dir === "down"
                          ? "pos-short flash-short"
                          : "";
                    const isFocused = focusedMarket?.market_id === m.market_id;

                    return (
                      <div
                        key={m.market_id}
                        role="button"
                        tabIndex={0}
                        className={`hv2-stage-row ${isFocused ? "is-focused" : ""}`}
                        onClick={() => setPreviewMarketId(m.market_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setPreviewMarketId(m.market_id);
                          }
                        }}
                      >
                        <div className="home-market-id">
                          <AssetBadge symbol={m.market_id} size={20} />
                          <span style={{ fontWeight: 600 }}>{m.market_id}</span>
                          {ratio && <span className="v2-pill ratio">RATIO</span>}
                          <span className="lev-tag">{(m.max_leverage_bps / 10000).toFixed(0)}x</span>
                        </div>

                        <MiniSparkline
                          values={stageSpark}
                          positive={deltaPct === null || deltaPct >= 0}
                          width={58}
                          height={20}
                          className="hv2-stage-spark"
                        />

                        <div
                          key={`${m.market_id}-${dir?.nonce ?? 0}`}
                          className={`mono home-market-price ${flashClass}`}
                        >
                          {tk ? formatMarketPrice(tk.mark_price, m, ratio) : "—"}
                        </div>

                        <div
                          className={`mono home-market-delta ${
                            deltaPct === null ? "text-muted" : deltaPct >= 0 ? "pos-long" : "pos-short"
                          }`}
                        >
                          {deltaPct === null ? "—" : `${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(2)}%`}
                        </div>

                        <button
                          type="button"
                          className="btn-ghost hv2-row-launch"
                          title={`Trade ${m.market_id}`}
                          aria-label={`Launch terminal on ${m.market_id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onLaunchTrade(m.market_id);
                          }}
                        >
                          <ArrowUpRight size={13} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hv2-stage-preview">
                <div className="hv2-stage-preview-top">
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="stat-label" style={{ margin: 0 }}>
                      $1,000 Preview · {focusedMarket?.market_id ?? "BTC-USD"}
                    </span>
                    {(focusedMarket?.cow_fee_discount_bps ?? 0) > 0 && (
                      <span className="v2-pill cow">
                        CoW -{((focusedMarket?.cow_fee_discount_bps ?? 0) / 100).toFixed(0)}%
                      </span>
                    )}
                  </div>
                  <div className="chip-group">
                    <button
                      type="button"
                      className={`chip-btn ${effectivePreviewMode === "FLAT" ? "active" : ""}`}
                      onClick={() => setPreviewFeeMode("FLAT")}
                    >
                      Flat ({sampleTakerBps} bp)
                    </button>
                    <button
                      type="button"
                      disabled={!focusedIsV2Pnl}
                      className={`chip-btn ${effectivePreviewMode === "PNL_SHARE" ? "active" : ""}`}
                      onClick={() => setPreviewFeeMode("PNL_SHARE")}
                    >
                      PnL-Share ($0 open)
                    </button>
                  </div>
                </div>

                <div className="hv2-stage-preview-bot">
                  <div className="mono" style={{ fontSize: 11.5 }}>
                    <span className="text-muted">{mh.stagePreviewMark} </span>
                    <strong>
                      {focusedTick && focusedMarket
                        ? formatMarketPrice(focusedTick.mark_price, focusedMarket, isRatioMarket(focusedMarket))
                        : "—"}
                    </strong>
                    <span className="text-muted"> · {mh.stageOpenFee} </span>
                    <strong className={effectivePreviewMode === "PNL_SHARE" ? "pos-long" : ""}>
                      {effectivePreviewMode === "PNL_SHARE"
                        ? `$0.00 (${samplePnlPct}%)`
                        : `$${sampleFlatFeeUsd.toFixed(2)}`}
                    </strong>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onLaunchTrade(focusedMarket?.market_id)}
                  >
                    <span>{mh.stageTradeBtn} {focusedMarket?.market_id ?? ""}</span>
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            </div>
          </section>
        </StarsBackground>

        {/* 3. Hairline-Divided Protocol KPI Ribbon */}
        <section className="hv2-kpi-ribbon" aria-label="Live Protocol Telemetry">
          <SpotlightCard className="kpi-card">
            <span className="stat-label">{mh.kpiLpTitle}</span>
            <span className="kpi-val">
              {vaultState ? (
                <CountingNumber number={Math.round(vaultState.lp_pool_ausdc / 1e6)} prefix="$" />
              ) : (
                <span className="skel-line" style={{ width: 96, height: 22 }} />
              )}
            </span>
            <span className="kpi-sub">
              {trancheEnabled
                ? `ALP ${formatToken6(juniorPoolAusdc, 0)} · sALP ${formatToken6(seniorPoolAusdc, 0)}`
                : `Single-asset ${stableSym} · ALP pool`}
            </span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.05} glowColor="rgba(16, 185, 129, 0.16)">
            <span className="stat-label">{mh.kpiSolvencyTitle}</span>
            <span className="kpi-val" style={{ color: "var(--long)" }}>
              {backingDisplay}
            </span>
            <span className="kpi-sub">
              Insurance {vaultState ? `$${formatToken6(vaultState.insurance_ausdc, 0)}` : "—"} · ASTRO_POR_V1
            </span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.1} glowColor="rgba(34, 211, 238, 0.14)">
            <span className="stat-label">{mh.kpiRebateTitle}</span>
            <span className="kpi-val" style={{ color: "var(--cyan)" }}>
              {vaultState ? (
                <CountingNumber number={Math.round((vaultState.loss_rebate_ausdc ?? 0) / 1e6)} prefix="$" />
              ) : (
                "—"
              )}
            </span>
            <span className="kpi-sub">{mh.kpiRebateSub}</span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.15}>
            <span className="stat-label">{mh.kpiOracleTitle}</span>
            <span className="kpi-val">
              {streamSpeedMs !== null ? <SlidingNumber number={streamSpeedMs} suffix=" ms" /> : "—"}
            </span>
            <span className="kpi-sub">
              {streamBadgeLabel} · {markets.length || 7} live
            </span>
          </SpotlightCard>
        </section>

        {/* Built-With Ecosystem Stack Strip */}
        <div className="hv2-eco-strip mono" aria-label="Core Protocol Stack">
          <span className="hv2-eco-label">{mh.ecoLabel}</span>
          <div className="hv2-eco-items">
            <span>Gno.land {network.chainId}</span>
            <span>AstroOracle v2 · Ed25519 Bolt</span>
            <span>Adena Wallet</span>
            <span>Pure Gno Realms</span>
            <span>gnokey CLI</span>
            <span>ASTRO_POR_V1</span>
          </div>
        </div>

        {/* 4. Multi-Market Suite (USD + Ratio Perps) */}
        <section className="home-section hv2-markets-section" aria-label={`Bootstrapped ${network.label} Markets`}>
          <div className="home-section-head">
            <div>
              <span className="stat-label">{mh.marketsEyebrow}</span>
              <h2>{mh.marketsTitle}</h2>
            </div>

            <AnimatedTabs
              items={marketTabs}
              value={tableFilter}
              onChange={setTableFilter}
              layoutId="home-market-tabs"
              variant="segmented"
              ariaLabel="Filter markets by type"
            />
          </div>

          <div className="card-panel">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{mh.thMarket}</th>
                    <th>{mh.thTrend}</th>
                    <th>{mh.thOracleMark}</th>
                    <th>{mh.thMaxLev}</th>
                    <th>{mh.thV2Modules}</th>
                    <th>{mh.thFunding1h}</th>
                    <th>{mh.thOiCap}</th>
                    <th style={{ textAlign: "right" }}>{mh.thAction}</th>
                  </tr>
                </thead>
                <tbody>
                  {tableMarkets.length === 0 ? (
                    [0, 1, 2].map((sk) => (
                      <tr key={`skel-${sk}`}>
                        <td><span className="skel-line" style={{ width: 96, height: 14 }} /></td>
                        <td><span className="skel-line" style={{ width: 76, height: 18 }} /></td>
                        <td><span className="skel-line" style={{ width: 70, height: 14 }} /></td>
                        <td><span className="skel-line" style={{ width: 32, height: 14 }} /></td>
                        <td><span className="skel-line" style={{ width: 110, height: 14 }} /></td>
                        <td><span className="skel-line" style={{ width: 56, height: 14 }} /></td>
                        <td><span className="skel-line" style={{ width: 84, height: 14 }} /></td>
                        <td style={{ textAlign: "right" }}><span className="skel-line" style={{ width: 90, height: 24 }} /></td>
                      </tr>
                    ))
                  ) : (
                    tableMarkets.map((m) => {
                      const tk = deriveMarketTick(m, ticksByFeed);
                      const s24 = stats24h[m.market_id];
                      const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
                      const ratio = isRatioMarket(m);
                      const deltaPct = s24
                        ? s24.change24hPct
                        : tk && hist.length >= 2 && hist[0].price > 0
                          ? ((tk.mark_price / 1e8 - hist[0].price) / hist[0].price) * 100
                          : null;
                      const tableSpark =
                        s24 && s24.sparkline.length > 1
                          ? s24.sparkline
                          : hist.slice(-24).map((p) => p.price);
                      const hourlyFund = computeHourlyFundingPct(m);
                      return (
                        <tr key={m.market_id}>
                          <td>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                              <AssetBadge symbol={m.market_id} size={20} />
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <strong>{m.market_id}</strong>
                                  {ratio && <span className="v2-pill ratio">RATIO</span>}
                                </div>
                                <div className="mono text-muted" style={{ fontSize: 10 }}>
                                  {m.feed_key || m.feed_id}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <MiniSparkline
                              values={tableSpark}
                              positive={deltaPct === null || deltaPct >= 0}
                              width={82}
                              height={22}
                            />
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>
                            {tk ? formatMarketPrice(tk.mark_price, m, ratio) : "—"}
                          </td>
                          <td className="mono">{(m.max_leverage_bps / 10000).toFixed(0)}x</td>
                          <td>
                            <div style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                              {(m.cow_fee_discount_bps ?? 0) > 0 && (
                                <span className="v2-pill cow">
                                  CoW -{((m.cow_fee_discount_bps ?? 0) / 100).toFixed(0)}%
                                </span>
                              )}
                              {(m.pnl_share_bps ?? 0) > 0 && (
                                <span className="v2-pill pnl">
                                  PnL {((m.pnl_share_bps ?? 0) / 100).toFixed(0)}%
                                </span>
                              )}
                              {(m.soft_liq_factor_bps ?? 0) > 10_000 && (
                                <span className="v2-pill soft">
                                  {((m.soft_liq_factor_bps ?? 0) / 10_000).toFixed(1)}x Soft
                                </span>
                              )}
                            </div>
                          </td>
                          <td className={`mono ${hourlyFund >= 0 ? "pos-long" : "pos-short"}`}>
                            {hourlyFund >= 0 ? "+" : ""}
                            {hourlyFund.toFixed(4)}%
                          </td>
                          <td className="mono text-secondary">
                            {formatCompactUsd8(m.max_long_oi_usd)} / {formatCompactUsd8(m.max_short_oi_usd)}
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                              <button
                                type="button"
                                className="btn-ghost pos-long"
                                style={{ padding: "0 7px", borderColor: "var(--long-line)", background: "var(--long-soft)" }}
                                title={`Long ${m.market_id}`}
                                onClick={() => onLaunchTrade(m.market_id, { side: "LONG" })}
                              >
                                L
                              </button>
                              <button
                                type="button"
                                className="btn-ghost pos-short"
                                style={{ padding: "0 7px", borderColor: "var(--short-line)", background: "var(--short-soft)" }}
                                title={`Short ${m.market_id}`}
                                onClick={() => onLaunchTrade(m.market_id, { side: "SHORT" })}
                              >
                                S
                              </button>
                              <button className="btn btn-sm" onClick={() => onLaunchTrade(m.market_id)}>
                                <span>{mh.tradeBtn}</span>
                                <ArrowRight size={11} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="home-table-foot mono">
              <span>
                Timing bounds: Min Delay 1 block (~3.6s) · Causal Tick ≤6s (≤10s) · Settle Window 45s · Min Order
                $10 · Exec Bounty {(engineState?.min_exec_fee_ugnot ?? 1_200_000) / 1e6} GNOT
              </span>
            </div>
          </div>
        </section>

        {/* 5. PopDEX-Inspired Interactive Fee & Soft Partial Liquidation Simulator */}
        <section className="home-section" aria-label="Fee and Rebate Simulator">
          <div className="home-section-head">
            <div>
              <span className="stat-label">
                {simMode === "fees" ? mh.simFeesEyebrow : mh.simSoftEyebrow}
              </span>
              <h2>
                {simMode === "fees" ? mh.simFeesTitle : mh.simSoftTitle}
              </h2>
            </div>
            <div className="chip-group" role="group" aria-label="Simulator mode">
              <button
                type="button"
                className={`chip-btn ${simMode === "fees" ? "active" : ""}`}
                onClick={() => setSimMode("fees")}
              >
                {mh.simTabFees}
              </button>
              <button
                type="button"
                className={`chip-btn ${simMode === "softliq" ? "active" : ""}`}
                onClick={() => setSimMode("softliq")}
              >
                {mh.simTabSoft}
              </button>
            </div>
          </div>

          {simMode === "fees" ? (
          <div className="hv2-incentive-panel">
            <div className="hv2-calc-main">
              <div className="hv2-calc-controls">
                <div className="field-group" style={{ flex: 1 }}>
                  <div className="field-label">
                    <span>{mh.simNotionalLabel}</span>
                    <strong className="mono" style={{ color: "var(--text-primary)" }}>
                      ${calcNotional.toLocaleString("en-US")}
                    </strong>
                  </div>
                  <input
                    type="range"
                    className="lev-slider"
                    min={500}
                    max={25000}
                    step={500}
                    value={calcNotional}
                    onChange={(e) => setCalcNotional(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, var(--accent) ${((calcNotional - 500) / 24500) * 100}%, var(--border) ${((calcNotional - 500) / 24500) * 100}%)`,
                    }}
                    aria-label={mh.simNotionalLabel}
                  />
                </div>

                <div className="chip-group" role="group" aria-label="Trade outcome scenario">
                  {(
                    [
                      ["win", mh.scenWin],
                      ["loss", mh.scenLoss],
                      ["counter", mh.scenCounter],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip-btn ${calcScenario === id ? "active" : ""}`}
                      onClick={() => setCalcScenario(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hv2-calc-cards">
                <div className="hv2-calc-card">
                  <span className="stat-label">{mh.calcFlatTitle}</span>
                  <strong className="mono">
                    ${calcFlatTotal.toFixed(2)} <span className="text-muted">({calcCowTotal.toFixed(2)} CoW)</span>
                  </strong>
                  <span className="text-secondary">
                    {mh.calcFlatDesc} (${calcFlatOpen.toFixed(2)} / side)
                  </span>
                </div>

                <div className="hv2-calc-card is-pnl">
                  <span className="stat-label">{mh.calcPnlTitle}</span>
                  <strong className="mono pos-long">
                    $0.00{" "}
                    <span className="text-secondary">
                      ({calcScenario === "win" ? `+$${calcPnlShareClose.toFixed(2)}` : "$0.00"})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {calcScenario === "win"
                      ? `15% (min 12 bp) · $${calcGrossWin.toLocaleString("en-US")} (≥300s)`
                      : "$0.00 (≥300s)"}
                  </span>
                </div>

                <div className="hv2-calc-card is-rebate">
                  <span className="stat-label">{mh.calcRebateTitle}</span>
                  <strong className="mono" style={{ color: "var(--cyan)" }}>
                    +${calcMakerRebate.toFixed(2)}{" "}
                    <span className="text-secondary">
                      {calcScenario === "loss" ? `+ $${calcLossRebate.toFixed(2)}` : "+2 bps open"}
                    </span>
                  </strong>
                  <span className="text-secondary">{mh.calcRebateDesc}</span>
                </div>
              </div>
            </div>

            <SpotlightCard className="hv2-rebate-box" glowColor="rgba(34, 211, 238, 0.16)">
              <span className="v2-pill rebate" style={{ alignSelf: "flex-start" }}>
                {mh.rebateBoxBadge}
              </span>
              <div className="hv2-rebate-bal mono">
                {vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0)} ${stableSym}` : "—"}
              </div>
              <p className="text-secondary" style={{ margin: 0, fontSize: 12 }}>
                <strong>{((vaultState?.loss_rebate_share_bps ?? 500) / 100).toFixed(1)}%</strong> {stableSym} fees +{" "}
                <strong>20%</strong> funding
              </p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: "auto", width: "100%" }}
                onClick={() => onLaunchTrade()}
              >
                <span>{mh.rebateBoxCta}</span>
                <ArrowRight size={13} />
              </button>
            </SpotlightCard>
          </div>
          ) : (
            <div className="hv2-softliq-panel">
              <div className="hv2-calc-controls">
                <div className="field-group" style={{ flex: 1 }}>
                  <div className="field-label">
                    <span>{mh.softMoveLabel}</span>
                    <strong className="mono pos-short">-{liqDrawdown.toFixed(1)}%</strong>
                  </div>
                  <input
                    type="range"
                    className="lev-slider"
                    min={0}
                    max={liqMaxDrawdown}
                    step={0.1}
                    value={liqDrawdown}
                    onChange={(e) => setLiqDrawdown(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, var(--short) ${(liqDrawdown / liqMaxDrawdown) * 100}%, var(--border) ${(liqDrawdown / liqMaxDrawdown) * 100}%)`,
                    }}
                    aria-label={mh.softMoveLabel}
                  />
                </div>

                <div className="chip-group" role="group" aria-label="Simulated leverage">
                  {([10, 20] as const).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      className={`chip-btn ${liqLev === lv ? "active" : ""}`}
                      onClick={() => {
                        setLiqLev(lv);
                        setLiqDrawdown(lv === 20 ? 3.5 : 8.4);
                      }}
                    >
                      {lv === 10 ? mh.softLev10 : mh.softLev20}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hv2-softliq-track-wrap">
                <div className="hv2-softliq-track">
                  <div
                    className="hv2-softliq-fill"
                    style={{ width: `${Math.min(100, (liqDrawdown / liqMaxDrawdown) * 100)}%` }}
                  />
                  <span
                    className="hv2-softliq-marker is-warn"
                    style={{ left: `${(softTrigPct / liqMaxDrawdown) * 100}%` }}
                    title={`Soft Trim Trigger at -${softTrigPct.toFixed(2)}%`}
                  >
                    <em className="mono">Soft -{softTrigPct.toFixed(1)}%</em>
                  </span>
                  <span
                    className="hv2-softliq-marker is-short"
                    style={{ left: `${(tradLiqPct / liqMaxDrawdown) * 100}%` }}
                    title={`Traditional Full Liquidation at -${tradLiqPct.toFixed(2)}%`}
                  >
                    <em className="mono">Trad. -{tradLiqPct.toFixed(1)}%</em>
                  </span>
                  <span
                    className="hv2-softliq-marker is-long"
                    style={{ left: `${Math.min(97, (newHardLiqPct / liqMaxDrawdown) * 100)}%` }}
                    title={`Engine v3 Post-Trim Hard Liq at -${newHardLiqPct.toFixed(2)}%`}
                  >
                    <em className="mono">v3 Hard -{newHardLiqPct.toFixed(2)}%</em>
                  </span>
                </div>
              </div>

              <div className="grid-2">
                <div className={`hv2-calc-card ${tradLiquidated ? "is-dead" : ""}`}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span className="stat-label">{mh.softTradTitle}</span>
                    <span className={`badge-soft ${tradLiquidated ? "badge-short" : "badge-long"}`}>
                      {tradLiquidated ? "WIPED AT -" + tradLiqPct.toFixed(1) + "%" : "OPEN"}
                    </span>
                  </div>
                  <strong className={`mono ${tradLiquidated ? "pos-short" : ""}`}>
                    ${tradEquity.toFixed(2)}{" "}
                    <span className="text-secondary">
                      ({tradLiquidated ? "0%" : `-$${(liqColl - tradEquity).toFixed(0)}`})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {tradLiquidated
                      ? `100% @ -${tradLiqPct.toFixed(1)}% (+${bouncePct.toFixed(1)}% → $0)`
                      : `Hard Liq @ -${tradLiqPct.toFixed(1)}%`}
                  </span>
                </div>

                <div className={`hv2-calc-card ${v2HardLiquidated ? "is-dead" : "is-pnl"}`}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span className="stat-label">{mh.softV2Title}</span>
                    <span className={`badge-soft ${v2HardLiquidated ? "badge-short" : v2SoftTriggered ? "badge-long" : ""}`}>
                      {v2HardLiquidated ? "HARD LIQ" : v2SoftTriggered ? "25% TRIM · ALIVE" : "HEALTHY"}
                    </span>
                  </div>
                  <strong className={`mono ${v2HardLiquidated ? "pos-short" : "pos-long"}`}>
                    ${v2Equity.toFixed(2)}{" "}
                    <span className="text-secondary">
                      ({v2HardLiquidated ? "0%" : v2SoftTriggered ? "75%" : "100%"})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {v2HardLiquidated
                      ? `-${newHardLiqPct.toFixed(2)}%`
                      : v2SoftTriggered
                        ? `-25% @ -${softTrigPct.toFixed(1)}% → Hard -${newHardLiqPct.toFixed(2)}% (+${bouncePct.toFixed(1)}% → ~$${v2RecoveryEquity.toFixed(0)})`
                        : `25% @ -${softTrigPct.toFixed(1)}% (1.5x MMR)`}
                  </span>
                </div>
              </div>

              <div className="mono text-muted" style={{ fontSize: 11 }}>{mh.softFootnote}</div>
            </div>
          )}
        </section>

        {/* 6. Unified Engine v3 Architecture & Two-Tranche Showcase */}
        <section className="home-section home-arch-tabs" aria-label="Engine v3 Core Architecture">
          <div className="home-section-head">
            <div>
              <span className="stat-label">{mh.bentoEyebrow}</span>
              <h2>{mh.bentoTitle}</h2>
            </div>
            <AnimatedTabs
              items={[
                { id: "modules", label: "Engine v3 Core" },
                { id: "vault", label: mh.vaultTitle },
                { id: "lifecycle", label: mh.pipeTitle },
              ]}
              value={archTab}
              onChange={setArchTab}
              layoutId="home-arch-tabs"
              variant="segmented"
              ariaLabel="Engine architecture views"
            />
          </div>

          {archTab === "modules" && (
            <>
              <div className="hv2-bento-top">
                <SpotlightCard className="home-bento-card hv2-bento-featured">
                  <div className="home-bento-head">
                    <span className="home-icon-box">
                      <Zap size={15} />
                    </span>
                    <span className="mono home-bento-tag">-50% Anti-Wash Cap · Batch Netting</span>
                  </div>
                  <h3>{mh.bentoCowTitle}</h3>
                  <p>{mh.bentoCowDesc}</p>
                  <div className="hv2-micro-diagram mono">
                    <span className="pos-long">LONG Batch</span>
                    <span className="text-muted">⇄ CoW (-50% · $250K/h) ⇄</span>
                    <span className="pos-short">SHORT Batch</span>
                  </div>
                </SpotlightCard>

                <SpotlightCard className="home-bento-card hv2-bento-featured" delay={0.05} glowColor="rgba(16, 185, 129, 0.14)">
                  <div className="home-bento-head">
                    <span className="home-icon-box" style={{ borderColor: "rgba(16,185,129,0.4)", color: "#34d399" }}>
                      <Percent size={15} />
                    </span>
                    <span className="mono home-bento-tag">$0 Open · 15% Win (Flat Floor) · 300s</span>
                  </div>
                  <h3>{mh.bentoPnlTitle}</h3>
                  <p>{mh.bentoPnlDesc}</p>
                  <div className="hv2-micro-diagram mono">
                    <span className="pos-long">$0.00 Entry</span>
                    <span className="text-muted">→ +PnL: 15% · -PnL ≥300s: $0</span>
                  </div>
                </SpotlightCard>
              </div>

              <div className="hv2-bento-sub">
                {coreModules.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <SpotlightCard key={item.title} className="home-bento-card" delay={0.08 + idx * 0.04}>
                      <div className="home-bento-head">
                        <span className="home-icon-box">
                          <Icon size={15} />
                        </span>
                        <span className="mono home-bento-tag">{item.tag}</span>
                      </div>
                      <h3>{item.title}</h3>
                      <p>{item.body}</p>
                    </SpotlightCard>
                  );
                })}
              </div>

              <div className="hv2-bento-sub" style={{ marginTop: 10 }}>
                <SpotlightCard className="home-bento-card" delay={0.18}>
                  <div className="home-bento-head">
                    <span className="home-icon-box"><Lock size={15} /></span>
                    <span className="mono home-bento-tag">≥1 blk · ≤6s Causal Tick · 45s Win</span>
                  </div>
                  <h3>2-Phase Commit–Reveal LP Queue</h3>
                  <p>Eliminates toxic LP front-running on deposits and redemptions via RequestLPDeposit / RequestLPWithdraw with post-commit oracle settlement.</p>
                </SpotlightCard>

                <SpotlightCard className="home-bento-card" delay={0.22}>
                  <div className="home-bento-head">
                    <span className="home-icon-box"><Terminal size={15} /></span>
                    <span className="mono home-bento-tag">Ed25519 · 0% Skew · 2 bp Taker</span>
                  </div>
                  <h3>Signed Off-Chain RFQ Execution</h3>
                  <p>Atomic FillRFQQuote settles ASTROPERP_RFQ_V1 maker quotes inside a ±1.00% oracle collar with zero net skew impact and solvency checks.</p>
                </SpotlightCard>

                <SpotlightCard className="home-bento-card" delay={0.26}>
                  <div className="home-bento-head">
                    <span className="home-icon-box"><ShieldCheck size={15} /></span>
                    <span className="mono home-bento-tag">5K/10K Target · 20% Global Cap</span>
                  </div>
                  <h3>Isolated ugnot Collateral Buffer</h3>
                  <p>Dedicated ugnotReserveAusdc absorbs GNOT-margined trader profits ahead of LP &amp; Insurance, guarded by per-market &amp; 250K GNOT treasury caps.</p>
                </SpotlightCard>

                <SpotlightCard className="home-bento-card" delay={0.3}>
                  <div className="home-bento-head">
                    <span className="home-icon-box"><Layers size={15} /></span>
                    <span className="mono home-bento-tag">55% LP · 25% Treas · 15% Ins · 5% Reb</span>
                  </div>
                  <h3>Recapitalization &amp; Claim Queue</h3>
                  <p>TVL-weighted Senior/Junior fee splits linearly throttle toward 100% Junior near cushion floor, with prioritized unpaid profit claim settlement.</p>
                </SpotlightCard>
              </div>
            </>
          )}

          {archTab === "vault" && (
            <SpotlightCard className="hv2-vault-showcase">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                <span className="stat-label">{mh.vaultEyebrow}</span>
                <button type="button" className="btn btn-sm" onClick={() => onNavigate("vault")}>
                  <Vault size={13} />
                  <span>{mh.vaultExploreCta}</span>
                </button>
              </div>
              <div className="v2-cushion-wrap">
                <div className="field-label" style={{ marginBottom: 7 }}>
                  <span>
                    {mh.vaultSplitTitle}: {vaultState ? `${formatToken6(vaultState.lp_pool_ausdc, 0)} ${stableSym}` : "—"} (
                    {juniorPct.toFixed(1)}% / {seniorPct.toFixed(1)}%)
                  </span>
                  <span className="mono text-muted" style={{ fontSize: 11 }}>
                    Min Junior: {minJuniorPct.toFixed(0)}%
                  </span>
                </div>
                <div className="v2-cushion-bar">
                  <div className="v2-cushion-junior" style={{ width: `${juniorPct}%` }} />
                  <div className="v2-cushion-senior" style={{ width: `${seniorPct}%` }} />
                  <div className="v2-cushion-marker" style={{ left: `${minJuniorPct}%` }} />
                </div>
              </div>

              <div className="hv2-tranche-grid">
                <div className="hv2-tranche-mini is-junior">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong>{mh.vaultJuniorTitle}</strong>
                    <span className="v2-pill pnl">1.0x Weight · {juniorFeePct}% Eff.</span>
                  </div>
                  <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                    {formatToken6(juniorPoolAusdc, 2)} {stableSym}
                  </div>
                  <span className="text-secondary" style={{ fontSize: 12 }}>
                    {mh.vaultJuniorDesc}
                  </span>
                </div>

                <div className="hv2-tranche-mini is-senior">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong>{mh.vaultSeniorTitle}</strong>
                    <span className="v2-pill cow">{seniorFeeMult}x/{seniorGainMult}x · {seniorFeePct}% Eff.</span>
                  </div>
                  <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                    {formatToken6(seniorPoolAusdc, 2)} {stableSym}
                  </div>
                  <span className="text-secondary" style={{ fontSize: 12 }}>
                    {mh.vaultSeniorDesc}
                  </span>
                </div>
              </div>
            </SpotlightCard>
          )}

          {archTab === "lifecycle" && (
            <div className="home-steps-wrap">
              <div className="home-steps-grid" role="tablist" aria-label="Execution phases">
                {mh.pipeSteps.map((st, idx) => {
                  const isActive = idx === activeStep;
                  return (
                    <button
                      key={st.num}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`home-step-card ${isActive ? "active" : ""}`}
                      onClick={() => setActiveStep(idx)}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="commit-phase-bar"
                          className="home-step-glider"
                          transition={
                            reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }
                          }
                        />
                      )}
                      <div className="home-step-top">
                        <span className="mono home-step-num">{st.num}</span>
                        <span className="badge-soft badge-neutral">{st.protection}</span>
                      </div>
                      <strong>{st.title}</strong>
                      <span className="text-secondary" style={{ fontSize: 12 }}>
                        {st.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="home-step-detail" role="tabpanel">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentStep.num}
                    initial={reduced ? undefined : { opacity: 0, y: 4 }}
                    animate={reduced ? undefined : { opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    style={{ display: "flex", flexDirection: "column", gap: 6 }}
                  >
                    <div className="home-step-detail-meta">
                      <span className="mono" style={{ color: "var(--brand-tint)", fontWeight: 600 }}>
                        {currentStep.entrypoint}
                      </span>
                      <span className="badge-soft badge-long">{currentStep.boundPill}</span>
                    </div>
                    <p className="text-secondary" style={{ margin: 0, fontSize: 13 }}>
                      {currentStep.detail}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          )}

          <details className="home-compare-details">
            <summary>
              <span>{mh.compTitle} ({mh.compEyebrow})</span>
              <ChevronDown size={14} />
            </summary>
            <div className="table-wrap">
              <table className="data-table home-compare-table">
                <thead>
                  <tr>
                    <th>{mh.compCap}</th>
                    <th className="home-compare-col" style={{ color: "var(--brand-tint)" }}>
                      AstroPerp Engine v3.1 ({network.chainId})
                    </th>
                    <th>{mh.compLegacy}</th>
                    <th>{mh.compCex}</th>
                  </tr>
                </thead>
                <tbody>
                  {mh.compRows.map((row) => (
                    <tr key={row.cap}>
                      <td style={{ fontWeight: 600 }}>{row.cap}</td>
                      <td className="home-compare-col">
                        <span style={{ display: "inline-flex", alignItems: "flex-start", gap: 6 }}>
                          <Check size={13} color="var(--long)" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{row.astro}</span>
                        </span>
                      </td>
                      <td className="text-secondary">{row.legacy}</td>
                      <td className="text-secondary">{row.cex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        {/* 10. Modular Stack & Verified Onyx Realms */}
        <section className="grid-2" aria-label="System Topology and Deployed Realms">
          <SpotlightCard className="card-panel">
            <div className="pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Layers size={14} color="var(--brand-tint)" />
                <strong>{mh.topoTitle}</strong>
              </div>
              <button type="button" className="btn-ghost mono" style={{ fontSize: 11, padding: 0 }} onClick={() => onNavigate("docs")}>
                {mh.topoCtaDocs}
              </button>
            </div>

            <div className="card-panel-body">
              <div className="home-stack-list">
                <div className="home-stack-layer">
                  <span className="badge-soft badge-brand">Oracle Layer</span>
                  <div>
                    <strong>AstroOracle v2 (Ed25519 M-of-N Bolt / Pull)</strong>
                    <span className="text-secondary">Sub-second SSE ticks &amp; signed observation bundles</span>
                  </div>
                </div>
                <div className="home-stack-connector" aria-hidden="true">
                  ↓
                </div>
                <div className="home-stack-layer">
                  <span className="badge-soft badge-neutral">Adapter</span>
                  <div>
                    <strong>oracle_adapter Realm</strong>
                    <span className="text-secondary">
                      Staleness, deviation &amp; ring-buffer / GnoSwap TWAP hooks
                    </span>
                  </div>
                </div>
                <div className="home-stack-connector" aria-hidden="true">
                  ↓
                </div>
                <div className="home-stack-layer">
                  <span className="badge-soft badge-long">Execution</span>
                  <div>
                    <strong>engine Realm (AstroPerp v3)</strong>
                    <span className="text-secondary">
                      CoW anti-wash netting, Ratio Perps, PNL_SHARE, 2-Phase LP Queue &amp; Ed25519 RFQ
                    </span>
                  </div>
                </div>
                <div className="home-stack-connector" aria-hidden="true">
                  ↓
                </div>
                <div className="home-stack-layer">
                  <span className="badge-soft badge-neutral">Custody</span>
                  <div>
                    <strong>lp_vault Realm (Two-Tranche)</strong>
                    <span className="text-secondary">
                      TVL-weighted Senior/Junior custody, ugnot Reserve, Claim Queue &amp; InsuranceFund
                    </span>
                  </div>
                </div>
              </div>

              <div className="home-chip-strip mono">
                <span>p/astroperp/&#123;fp, ledger, types, math&#125;</span>
                <span>offchain/&#123;keeper, indexer, solvency, rfq-quoter&#125;</span>
                <span>@astroperp/sdk</span>
              </div>
            </div>
          </SpotlightCard>

          <SpotlightCard className="card-panel" delay={0.06}>
            <div className="pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Terminal size={14} color="var(--brand-tint)" />
                <strong>{isMainnet ? mh.mainnetRealmsTitle : mh.realmsTitle} ({network.chainId})</strong>
              </div>
              {isPartialNet ? (
                <span className="badge-soft badge-warn">
                  {network.status === "partial" ? "GPAS PENDING / PARTIAL" : "OFFLINE"}
                </span>
              ) : (
                <span className="badge-soft badge-long">
                  {isV3Engine ? "ENGINE V3 LIVE" : isV2Engine ? "ENGINE V2 LIVE" : "ACTIVE"}
                </span>
              )}
            </div>

            <div className="card-panel-body">
              <div className="home-realm-list">
                {realms.map((r) => {
                  const realmGnowebUrl = safeHttpUrl(`${gnowebBase}${stripGnoDomain(r.path)}`);
                  return (
                  <div key={r.name} className="home-realm-item">
                    <div className="home-realm-top">
                      <span className="mono" style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                        {r.name}
                      </span>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                          onClick={async () => {
                            const ok = await copyToClipboard(r.path);
                            if (!ok) return;
                            setCopiedRealm(r.name);
                            if (realmCopyTimerRef.current) clearTimeout(realmCopyTimerRef.current);
                            realmCopyTimerRef.current = setTimeout(() => setCopiedRealm(""), 1600);
                          }}
                          title="Copy realm path"
                        >
                          {copiedRealm === r.name ? <Check size={11} /> : <Copy size={11} />}
                          <span>{copiedRealm === r.name ? "Copied" : "Copy"}</span>
                        </button>
                        {realmGnowebUrl && (
                          <a
                            className="btn-ghost"
                            href={realmGnowebUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none" }}
                          >
                            <span>gnoweb</span>
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="mono text-secondary" style={{ fontSize: 11, wordBreak: "break-all" }}>
                      {r.path}
                    </div>
                    <div className="text-muted" style={{ fontSize: 11 }}>
                      {r.role}
                      {r.addr ? ` · ${r.addr.slice(0, 12)}...${r.addr.slice(-6)}` : ""}
                    </div>
                  </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingTop: 4 }}>
                <button className="btn" onClick={() => onNavigate("status")}>
                  <Radio size={13} />
                  <span>{mh.realmsDiag}</span>
                </button>
                <button className="btn" disabled={busy} onClick={onOpenOnboarding}>
                  <Coins size={13} />
                  <span>{mh.realmsSetup}</span>
                </button>
              </div>
            </div>
          </SpotlightCard>
        </section>

        {/* Proof-of-Solvency & Pre-Audit Security Strip */}
        <section className="home-section" aria-label="Proof of Solvency and Security">
          <SpotlightCard className="hv2-solv-strip" glowColor="rgba(16, 185, 129, 0.14)">
            <div className="hv2-solv-head">
              <div>
                <span className="stat-label">{mh.solvEyebrow}</span>
                <h2 style={{ margin: "4px 0 6px" }}>{mh.solvTitle}</h2>
                <p className="text-secondary" style={{ margin: 0, fontSize: 12.5, maxWidth: 640 }}>
                  {mh.solvDesc}
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="badge-soft" style={{ color: "var(--warn)", borderColor: "rgba(245, 158, 11, 0.35)", background: "rgba(245, 158, 11, 0.1)" }}>
                  {isMainnet ? mh.mainnetPreAudit : mh.solvBadgePreAudit}
                </span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("solvency")}>
                  <span>{mh.solvInspectBtn}</span>
                  <ArrowRight size={12} />
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onOpenLegal("security")}>
                  <span>{mh.solvSecurityBtn}</span>
                </button>
              </div>
            </div>

            <div className="hv2-solv-metrics">
              <div className="hv2-solv-cell">
                <span className="stat-label">{mh.solvBackingLabel}</span>
                <strong className="mono pos-long" style={{ fontSize: 20 }}>{backingDisplay}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">{mh.solvAssetsLabel}</span>
                <strong className="mono">{solvency ? formatUsd8(solvency.total_assets_usd) : "—"}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">{mh.solvInsuranceLabel}</span>
                <strong className="mono">{solvency ? formatUsd8(solvency.insurance_usd) : "—"}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">{mh.solvRebateLabel}</span>
                <strong className="mono" style={{ color: "var(--cyan)" }}>
                  {solvency ? formatUsd8(solvency.loss_rebate_usd ?? 0) : vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0)} ${stableSym}` : "—"}
                </strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">{mh.solvDigestLabel}</span>
                <button
                  type="button"
                  className="btn-ghost mono"
                  style={{ padding: 0, textAlign: "left", display: "inline-flex", alignItems: "center", gap: 5 }}
                  onClick={async () => {
                    const ok = await copyToClipboard(network.porRealm);
                    if (!ok) return;
                    setCopiedPor(true);
                    if (porCopyTimerRef.current) clearTimeout(porCopyTimerRef.current);
                    porCopyTimerRef.current = setTimeout(() => setCopiedPor(false), 1600);
                  }}
                >
                  <span>{copiedPor ? "Copied PoR Realm" : "ASTRO_POR_V1 · Copy"}</span>
                  {copiedPor ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            </div>
          </SpotlightCard>
        </section>

        {/* Protocol Milestones / Roadmap */}
        <section className="home-section hv2-roadmap" aria-label="Protocol Roadmap">
          <div className="home-section-head">
            <div>
              <span className="stat-label">{mh.roadEyebrow}</span>
              <h2>{mh.roadTitle}</h2>
            </div>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              {network.chainId}
            </span>
          </div>

          <div className="grid-4">
            {mh.roadPhases.map((rp, idx) => (
              <div
                key={rp.phase}
                className={`hv2-phase-card ${idx === 0 ? "is-done" : idx === 1 ? "is-live" : ""}`}
              >
                <div className="hv2-phase-top">
                  <span className="mono stat-label">{rp.phase}</span>
                  <span className={`badge-soft ${idx === 0 ? "badge-long" : idx === 1 ? "badge-cow" : ""}`}>
                    {rp.badge}
                  </span>
                </div>
                <strong>{rp.title}</strong>
                <p className="text-secondary">{rp.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Frequently Asked Questions */}
        <section className="home-section hv2-faq" aria-label="Frequently Asked Questions">
          <div className="home-section-head">
            <div>
              <span className="stat-label">{mh.faqEyebrow}</span>
              <h2>{mh.faqTitle}</h2>
            </div>
            <button type="button" className="btn-ghost" onClick={() => onNavigate("docs")}>
              <span>{mh.faqDocsBtn}</span>
              <ArrowRight size={12} />
            </button>
          </div>

          <div className="hv2-faq-list">
            {mh.faqItems.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q} className={`hv2-faq-item ${isOpen ? "is-open" : ""}`}>
                  <button
                    type="button"
                    className="hv2-faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      size={15}
                      style={{
                        flexShrink: 0,
                        transform: isOpen ? "rotate(180deg)" : "none",
                        transition: "transform 160ms ease",
                      }}
                    />
                  </button>
                  {isOpen && (
                    <div className="hv2-faq-body text-secondary">
                      <p style={{ margin: 0 }}>{item.a}</p>
                      {item.onboardCta && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ marginTop: 10 }}
                          onClick={onOpenOnboarding}
                        >
                          <Coins size={12} />
                          <span>{mh.faqOnboardCta}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 11. Onboarding CTA Banner */}
        <section className="home-cta-banner" aria-label={isMainnet ? mh.mainnetOnboarding : "Quickstart"}>
          <div className="home-cta-banner-copy">
            <span className="stat-label">{isMainnet ? mh.mainnetOnboarding : mh.ctaEyebrow}</span>
            <h2>{isMainnet ? mh.mainnetCtaTitle : mh.ctaTitle}</h2>
            <div className="home-onboard-steps mono">
              <span className={account ? "pos-long" : ""}>
                {account ? <Check size={12} /> : <Lock size={12} />} {mh.ctaStep1}
              </span>
              <span>→</span>
              <span className={ugnotBalance >= 1_200_000 ? "pos-long" : ""}>
                {ugnotBalance >= 1_200_000 ? <Check size={12} /> : null} {mh.ctaStep2}
              </span>
              <span>→</span>
              <span className={ausdcBalance > 0 ? "pos-long" : ""}>
                {ausdcBalance > 0 ? <Check size={12} /> : null} {isMainnet ? `${mh.mainnetStep3Prefix} ${stableSym}` : mh.ctaStep3}
              </span>
            </div>
          </div>

          <div className="home-cta-row">
            <RippleButton variant="primary" className="home-cta" onClick={() => onLaunchTrade()}>
              <span>{mh.ctaLaunch}</span>
              <ArrowRight size={14} />
            </RippleButton>
            <RippleButton variant="secondary" className="home-cta" onClick={onOpenOnboarding}>
              <Coins size={14} />
              <span>{isMainnet ? mh.walletSetupGuide : mh.ctaSetup}</span>
            </RippleButton>
            {safeMintUrl ? (
              <a
                className="btn-ghost home-cta-ghost"
                href={safeMintUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <span>{m.nav.mintPrefix} {stableSym}</span>
                <ExternalLink size={12} />
              </a>
            ) : account ? (
              showFaucet ? (
                <button className="btn-ghost home-cta-ghost" disabled={busy} onClick={onClaimFaucet}>
                  <span>{mh.ctaFaucet}</span>
                </button>
              ) : null
            ) : (
              <button className="btn-ghost home-cta-ghost" disabled={busy} onClick={onConnect}>
                <span>{mh.ctaConnect}</span>
              </button>
            )}
          </div>
        </section>

        {/* Multi-Column Footer */}
        <footer className="home-footer-wrap">
          <div className="hv2-footer-grid">
            <div className="hv2-footer-brand">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AstroLogo size={17} />
                <strong style={{ fontSize: 15 }}>AstroPerp</strong>
                <span className="brand-tag is-v2">v3</span>
              </div>
              <p className="text-secondary" style={{ margin: 0, fontSize: 12, lineHeight: 1.55 }}>
                {mh.footerTagline}
              </p>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                {network.chainId} ·{" "}
                {isMainnet
                  ? "Non-custodial Gno.land Mainnet realms · Internal security review completed · External audit pending"
                  : mh.footerDisclaimer}
              </span>
            </div>

            <div className="hv2-footer-col">
              <h4>{mh.footerColProduct}</h4>
              <button type="button" onClick={() => onNavigate("home")}>{m.nav.overview}</button>
              <button type="button" onClick={() => onNavigate("trade")}>{m.nav.trade}</button>
              <button type="button" onClick={() => onNavigate("markets")}>{m.nav.markets}</button>
              <button type="button" onClick={() => onNavigate("vault")}>{m.nav.vault}</button>
              <button type="button" onClick={() => onNavigate("portfolio")}>{m.nav.portfolio}</button>
              <button type="button" onClick={() => onNavigate("guide")}>{m.nav.guide}</button>
              <button type="button" onClick={() => onNavigate("rewards")}>{m.nav.moreItems.rewards.label}</button>
              <button type="button" onClick={() => onNavigate("leaderboard")}>{m.nav.moreItems.leaderboard.label}</button>
            </div>

            <div className="hv2-footer-col">
              <h4>{mh.footerColProtocol}</h4>
              <button type="button" onClick={() => onNavigate("docs")}>{m.nav.moreItems.docs.label}</button>
              <button type="button" onClick={() => onNavigate("solvency")}>{m.nav.moreItems.solvency.label}</button>
              <button type="button" onClick={() => onOpenLegal("terms")}>{mh.footerLegalTerms}</button>
              <button type="button" onClick={() => onOpenLegal("risk")}>{mh.footerLegalRisk}</button>
              <button type="button" onClick={() => onOpenLegal("security")}>{mh.footerLegalSecurity}</button>
            </div>

            <div className="hv2-footer-col">
              <h4>{mh.footerColDevs}</h4>
              <button type="button" onClick={() => onNavigate("status")}>{m.nav.moreItems.status.label}</button>
              {showFaucet && (
                <button type="button" onClick={onOpenOnboarding}>{mh.footerFaucetGuide}</button>
              )}
              {safeEngineGnowebUrl && (
                <a href={safeEngineGnowebUrl} target="_blank" rel="noopener noreferrer">
                  Engine v3 gnoweb ↗
                </a>
              )}
              {safeVaultGnowebUrl && (
                <a href={safeVaultGnowebUrl} target="_blank" rel="noopener noreferrer">
                  LP Vault gnoweb ↗
                </a>
              )}
              {safeFaucetUrl && (
                <a href={safeFaucetUrl} target="_blank" rel="noopener noreferrer">
                  GNOT Faucet ({network.chainId}) ↗
                </a>
              )}
            </div>
          </div>

          <div className="hv2-footer-bottom mono text-muted">
            <span>{mh.footerBottomLeft}</span>
            <span>{mh.footerBottomRight}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
