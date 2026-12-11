import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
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
import {
  deriveMarketTick,
  deriveMarketTickHistory,
  filterContinuousTicks,
  formatCompactUsd8,
  formatMarketPrice,
  formatToken6,
  formatUsd8,
  isRatioMarket,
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
  onLaunchTrade: (marketId?: string) => void;
  onNavigate: (tab: AppTab) => void;
  onConnect: () => void;
  onClaimFaucet: () => void;
  onOpenOnboarding: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

interface ExecutionStep {
  num: string;
  title: string;
  subtitle: string;
  entrypoint: string;
  boundPill: string;
  protection: string;
  detail: string;
}

const EXECUTION_STEPS: ExecutionStep[] = [
  {
    num: "01",
    title: "Commit Order",
    subtitle: "Lock collateral + pick Flat or $0 PnL-Share",
    entrypoint: "engine.CreateOrderWithFeeMode",
    boundPill: "180s Lock · $0 Open Option",
    protection: "Anti-Free-Option Lock",
    detail:
      "Trader commits isolated margin in aUSDC (100%) or native ugnot (85% factor) at H_commit with either standard Flat fee or Zero-Upfront PNL_SHARE mode. MARKET cancellations lock for 180s to prevent free-option cherry-picking.",
  },
  {
    num: "02",
    title: "Causal Delay",
    subtitle: "Enforce commit-to-settle block gap",
    entrypoint: "H_current >= H_commit + MinDelayBlocks",
    boundPill: "MinDelayBlocks = 1 (~3.6s Onyx)",
    protection: "Latency Front-Run Guard",
    detail:
      "Mandatory 1-block causal separation guarantees no market order executes against an oracle round timestamped before or within the commitment block, neutralizing latency arbitrage.",
  },
  {
    num: "03",
    title: "CoW & Skew Batch",
    subtitle: "Frequent Batch Auction + dual-leg Ed25519",
    entrypoint: "engine.ExecuteOrderBatch",
    boundPill: "-50% CoW Fee · <=30s Leg Skew",
    protection: "Up to 32 Orders / Proof",
    detail:
      "Opposing orders in the same batch match first via CoW netting for a 50% fee discount. Unmatched residual settles against the Skew Curve — counter-skew flow receives 0% fee + +2 bps maker rebate — with ratio pairs verifying both legs within 30s skew.",
  },
  {
    num: "04",
    title: "Soft Liq & Finality",
    subtitle: "Gradual 25% trims + permissionless Settle",
    entrypoint: "LiquidateBatch / Settle / Refund",
    boundPill: "1.50x Soft Liq · ASTRO_POR_V1",
    protection: "Zero Sequencer Lock-In",
    detail:
      "At-risk positions enter the Soft Partial Liquidation zone at 1.50x MMR and trim 25% per cycle instead of instant wipeout. astro-keeper or any user via Adena can settle or refund permissionlessly.",
  },
];

const CORE_MODULE_CARDS = [
  {
    icon: Repeat,
    tag: "ETH-BTC · GNOT-ATOM · BTC-GNOT",
    title: "Ratio / Pair Perpetuals",
    body: "Synthesize relative value markets on-chain from dual Ed25519 legs guarded by an explicit 30s leg-timestamp skew check and shared GNOT margin reuse.",
  },
  {
    icon: Sparkles,
    tag: "0% Taker · +2 bps Maker · 20% Pool",
    title: "Negative Counter-Skew Fees",
    body: "Orders that balance net OI pay 0% taker fee, earn +2 bps instant aUSDC maker rebate, and qualify for up to 20% partial loss reimbursement.",
  },
  {
    icon: Scissors,
    tag: "1.50x MMR Buffer · 25% Trim Step",
    title: "Soft Partial Liquidation",
    body: "Incremental 25% exposure reductions keep surviving collateral intact to improve equity health ratios instead of liquidating 100% on a wick.",
  },
  {
    icon: Cpu,
    tag: "192-Bit Math · 2.4M+ Fuzz Runs",
    title: "Deterministic Custody & PoR",
    body: "Schoolbook U128/I128 favor-pool rounding, explicit custody buckets, LP transfer cooldown propagation, and live ASTRO_POR_V1 SHA-256 solvency proofs.",
  },
];

const COMPARISON_ROWS = [
  {
    cap: "Order Clearing & MEV",
    astro: "2-phase commit-reveal + CoW Batch Netting (-50% matched fee, 1-block delay)",
    legacy: "Single-tx oracle pull vulnerable to latency sniping",
    cex: "Opaque private matching engine priority",
  },
  {
    cap: "Fee & Rebate Model",
    astro: "Flat OR $0-open PnL-Share (15% win), 0% counter-skew +2 bps maker & 20% loss rebate",
    legacy: "Flat taker fee paid upfront on every open & close",
    cex: "Volume-tiered VIP fees + non-transparent rebate programs",
  },
  {
    cap: "Market Suite",
    astro: "USD Perps + native dual-leg Ratio Perps (ETH-BTC, GNOT-ATOM, BTC-GNOT)",
    legacy: "USD-quoted single-asset perps only",
    cex: "Separate isolated spot/perp/FX margin books",
  },
  {
    cap: "Liquidation Engine",
    astro: "2-stage Soft Partial Liquidation (25% trim @ 1.50x MMR before hard close)",
    legacy: "All-or-nothing sudden 100% liquidation",
    cex: "Opaque ADL queues + punitive liquidation penalties",
  },
  {
    cap: "LP Liquidity Vault",
    astro: "Two-Tranche Senior (sALP protected) / Junior (ALP first-loss) + 20% cushion guard",
    legacy: "Single undifferentiated LP pool share",
    cex: "Unverified market-maker balance sheets",
  },
  {
    cap: "Collateral & Solvency",
    astro: "Dual 100% aUSDC + 85% native ugnot · stateless ASTRO_POR_V1 digest",
    legacy: "Wrapped collateral only · gas-heavy ad-hoc queries",
    cex: "Custodial IOUs & delayed attestation PDFs",
  },
];

const FAQ_ITEMS: Array<{ q: string; a: string; onboardCta?: boolean }> = [
  {
    q: "How does $0-open PnL-Share trading work, and is there a minimum hold period?",
    a: "In PnL-Share mode you pay $0 trading fee on entry. At settlement/close, the protocol takes 15% strictly from positive realized PnL — if your trade closes at a loss after the 60s minimum-hold guard, your close fee is $0.",
  },
  {
    q: "What token settles Synthetic Ratio Perps (ETH-BTC, GNOT-ATOM, BTC-GNOT)?",
    a: "Every ratio market computes a synthetic index price (base_price / quote_price) on-chain from two bounded AstroOracle v2 feeds while settling margin and PnL directly in aUSDC or native GNOT — zero token wrapping or dual-leg funding.",
  },
  {
    q: "Why does AstroPerp use 2-phase Commit-Reveal and a 0.10 GNOT keeper bounty?",
    a: "Phase 1 locks collateral on-chain without trusting any price; Phase 2 settles at the first AstroOracle M-of-N Ed25519 proof at least 1 block later (~3.6s), preventing front-running and sandwich attacks. The 0.10 GNOT bounty reimburses any keeper that settles or runs Soft Liq.",
  },
  {
    q: "How does CoW Frequent Batch Auction save 50% on taker fees?",
    a: "Orders targeting the same market within the commit block window pair opposing Long vs Short delta peer-to-peer at Oracle Mid before touching LP Skew impact, halving standard taker fees on matched flow.",
  },
  {
    q: "How is Counter-Skew incentivized and how is the 5,000 aUSDC Rebate Pool funded?",
    a: "Counter-skew trades reducing net pool imbalance pay 0% open fee and earn an instant +2 bps aUSDC maker rebate, plus up to 20% realized-loss rebate if closed at a loss after hold guard. The pool is replenished on-chain by 10% of protocol aUSDC fees and 20% of crowded-side funding.",
  },
  {
    q: "What is the risk/yield difference between Senior sALP and Junior ALP?",
    a: "Junior ALP receives 70% of fee splits and 80% of vault gains while absorbing net trader profit drawdowns first. Senior sALP earns 30% of fees and stays cushioned by Junior equity (with a 20% minimum junior cushion guard blocking excess Junior withdrawals).",
  },
  {
    q: "How do I get testnet GNOT and aUSDC to trade on Onyx?",
    a: "Install Adena Wallet, switch to onyx-1, claim native GNOT for gas & keeper bounties from the Onyx faucet, then mint 10,000 free testnet aUSDC directly in one click.",
    onboardCta: true,
  },
];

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
  onLaunchTrade,
  onNavigate,
  onConnect,
  onClaimFaucet,
  onOpenOnboarding,
  onOpenLegal,
}: HomeViewProps) {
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
  const gnowebBase = network.gnowebUrl.trim().replace(/\/+$/, "");
  const stripGnoDomain = (pkg: string) => pkg.replace(/^gno\.land/, "");
  const safeFaucetUrl = safeHttpUrl(network.faucetUrl);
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
  const seniorFeePct = ((vaultState?.senior_fee_share_bps ?? 3000) / 100).toFixed(0);
  const juniorFeePct = ((10_000 - (vaultState?.senior_fee_share_bps ?? 3000)) / 100).toFixed(0);
  const seniorGainPct = ((vaultState?.senior_pnl_gain_share_bps ?? 2000) / 100).toFixed(0);
  const juniorGainPct = ((10_000 - (vaultState?.senior_pnl_gain_share_bps ?? 2000)) / 100).toFixed(0);

  // Interactive Calculator figures (deterministic from Engine v2 default BTC-USD parameters)
  const calcFlatOpen = (calcNotional * 6) / 10_000;
  const calcGrossWin = calcNotional * 0.2;
  const calcGrossLoss = calcNotional * 0.1;
  const calcPnlShareClose = calcScenario === "win" ? calcGrossWin * 0.15 : 0;
  const calcFlatTotal = calcFlatOpen * 2;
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
    { id: "all", label: `All (${markets.length})` },
    { id: "usd", label: `USD Perps (${marketMeta.usdMarkets.length})` },
    { id: "ratio", label: `Ratio Perps (${marketMeta.ratioMarkets.length})` },
  ];

  const currentStep = EXECUTION_STEPS[activeStep] ?? EXECUTION_STEPS[0];

  const realms = [
    {
      name: "engine",
      path: network.engineRealm,
      addr: engineState?.self_address,
      role: "CoW batch netting, Ratio Perps, PNL_SHARE, Skew Rebate & Soft Partial Liquidation",
    },
    {
      name: "lp_vault",
      path: network.vaultRealm,
      addr: vaultState?.self_address,
      role: "Two-Tranche Senior/Junior (sALP/ALP) custody, Rebate Pool, InsuranceFund & PoR",
    },
    {
      name: "oracle_adapter",
      path: network.adapterRealm,
      addr: "",
      role: "AstroOracle v2 Ed25519 bridge, causal staleness & GnoSwap TWAP deviation hooks",
    },
    {
      name: "ausdc",
      path: network.ausdcRealm,
      addr: "",
      role: "GRC20 6-decimal settlement asset with permissionless testnet faucet",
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
        <div className="hv2-marquee" aria-label="Live Onyx Perpetual Markets">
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

          <section className="hv2-hero" aria-label="AstroPerp Engine v2 Overview">
            <div className="hv2-hero-copy">
              <div className="home-eyebrow-row">
                <button
                  type="button"
                  className="home-eyebrow"
                  onClick={() => onNavigate("status")}
                >
                  <span className="live-dot is-live" />
                  <span>{isV2Engine ? "Engine v2 Live" : "Live"} on {network.chainId}</span>
                  {engineState?.block_height ? (
                    <>
                      <span className="text-muted">·</span>
                      <SlidingNumber number={engineState.block_height} prefix="#" />
                    </>
                  ) : null}
                </button>

                <span className="badge-soft badge-brand mono">AstroOracle v2 · Ed25519</span>

                <span className="badge-soft badge-neutral">
                  <ShimmeringText>{markets.length || 7} Markets · Zero KYC</ShimmeringText>
                </span>
              </div>

              <h1 className="hv2-title">
                <span>Trade Without</span>
                <GradientText>Upfront Fees.</GradientText>
                <span className="hv2-title-sub">Deterministic Perps on Gno.land.</span>
              </h1>

              <p className="home-lead">
                CoW frequent batch auctions, USD &amp; synthetic Ratio Perps (ETH-BTC, GNOT-ATOM, BTC-GNOT),{" "}
                $0-open PnL-Share trading, negative counter-skew maker rebates, and Soft Partial Liquidations —
                backed by a Two-Tranche Senior/Junior ALP Vault on Onyx.
              </p>

              <div className="hv2-pill-strip mono">
                <span>
                  <ShieldCheck size={12} color="var(--brand-tint)" />
                  Self-Custody · Zero KYC
                </span>
                <span>
                  <Percent size={12} color="var(--long)" />
                  $0 Open · 15% Win-Share
                </span>
                <span>
                  <Coins size={12} color="var(--cyan)" />
                  Native GNOT · Zero Wrap
                </span>
              </div>

              <div className="home-cta-row">
                <RippleButton
                  variant="primary"
                  className="home-cta"
                  onClick={() => onLaunchTrade(focusedMarket?.market_id)}
                >
                  <span>Start Trading</span>
                  <ArrowRight size={14} />
                </RippleButton>
                <RippleButton
                  variant="secondary"
                  className="home-cta"
                  onClick={() => onNavigate("vault")}
                >
                  <Vault size={14} />
                  <span>Earn with sALP / ALP</span>
                </RippleButton>
                <button
                  type="button"
                  className="btn-ghost home-cta-ghost"
                  disabled={busy}
                  onClick={onClaimFaucet}
                >
                  <Coins size={13} />
                  <span>+10k Testnet aUSDC</span>
                </button>
              </div>
            </div>

            {/* Interactive Mini Live Terminal Preview */}
            <div className="hv2-stage-card">
              <div className="pane-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="live-dot is-live" />
                  <strong style={{ fontSize: 12 }}>Interactive Market Stage</strong>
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
                      ["all", `All (${markets.length})`],
                      ["usd", `USD (${marketMeta.usdMarkets.length})`],
                      ["ratio", `Ratio (${marketMeta.ratioMarkets.length})`],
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
                  Click row to preview
                </span>
              </div>

              <div className="hv2-stage-list">
                {stageMarkets.length === 0 ? (
                  <div className="empty-cell">Loading live Onyx v2 markets...</div>
                ) : (
                  stageMarkets.map((m) => {
                    const tk = deriveMarketTick(m, ticksByFeed);
                    const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
                    const ratio = isRatioMarket(m);
                    const dir = priceDirByFeed[m.feed_id];
                    const deltaPct =
                      tk && hist.length >= 2 && hist[0].price > 0
                        ? ((tk.mark_price / 1e8 - hist[0].price) / hist[0].price) * 100
                        : null;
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
                          values={hist.slice(-20).map((p) => p.price)}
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
                    <span className="text-muted">Mark </span>
                    <strong>
                      {focusedTick && focusedMarket
                        ? formatMarketPrice(focusedTick.mark_price, focusedMarket, isRatioMarket(focusedMarket))
                        : "—"}
                    </strong>
                    <span className="text-muted"> · Open Fee </span>
                    <strong className={effectivePreviewMode === "PNL_SHARE" ? "pos-long" : ""}>
                      {effectivePreviewMode === "PNL_SHARE"
                        ? `$0.00 (${samplePnlPct}% win)`
                        : `$${sampleFlatFeeUsd.toFixed(2)}`}
                    </strong>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onLaunchTrade(focusedMarket?.market_id)}
                  >
                    <span>Trade {focusedMarket?.market_id ?? "Perps"}</span>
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
            <span className="stat-label">LP Vault Liquidity</span>
            <span className="kpi-val">
              {vaultState ? (
                <CountingNumber number={Math.round(vaultState.lp_pool_ausdc / 1e6)} prefix="$" />
              ) : (
                "—"
              )}
            </span>
            <span className="kpi-sub">
              {trancheEnabled
                ? `ALP ${formatToken6(juniorPoolAusdc, 0)} · sALP ${formatToken6(seniorPoolAusdc, 0)}`
                : "Single-asset aUSDC · ALP pool"}
            </span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.05} glowColor="rgba(16, 185, 129, 0.16)">
            <span className="stat-label">Solvency Backing</span>
            <span className="kpi-val" style={{ color: "var(--long)" }}>
              {backingDisplay}
            </span>
            <span className="kpi-sub">
              Insurance {vaultState ? `$${formatToken6(vaultState.insurance_ausdc, 0)}` : "—"} · ASTRO_POR_V1
            </span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.1} glowColor="rgba(34, 211, 238, 0.14)">
            <span className="stat-label">Skew Loss Rebate Pool</span>
            <span className="kpi-val" style={{ color: "var(--cyan)" }}>
              {vaultState ? (
                <CountingNumber number={Math.round((vaultState.loss_rebate_ausdc ?? 0) / 1e6)} prefix="$" />
              ) : (
                "—"
              )}
            </span>
            <span className="kpi-sub">
              0% counter-skew fee · +2 bps maker rebate
            </span>
          </SpotlightCard>

          <SpotlightCard className="kpi-card" delay={0.15}>
            <span className="stat-label">Oracle Stream Speed</span>
            <span className="kpi-val">
              {streamSpeedMs !== null ? <SlidingNumber number={streamSpeedMs} suffix=" ms" /> : "—"}
            </span>
            <span className="kpi-sub">
              {streamBadgeLabel} · {markets.length || 7} live markets
            </span>
          </SpotlightCard>
        </section>

        {/* Built-With Ecosystem Stack Strip */}
        <div className="hv2-eco-strip mono" aria-label="Core Protocol Stack">
          <span className="hv2-eco-label">BUILT ON VERIFIABLE PRIMITIVES</span>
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
        <section className="home-section hv2-markets-section" aria-label="Bootstrapped Onyx Markets">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Live On-Chain Configuration</span>
              <h2>USD &amp; Synthetic Ratio Perpetuals</h2>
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
                    <th>Market</th>
                    <th>24h Session</th>
                    <th>Oracle Mark</th>
                    <th>Max Lev</th>
                    <th>v2 Engine Modules</th>
                    <th>Funding / 1h</th>
                    <th>OI Cap (L / S)</th>
                    <th style={{ textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {tableMarkets.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="empty-cell">
                        Fetching live market parameters from {network.engineRealm}...
                      </td>
                    </tr>
                  ) : (
                    tableMarkets.map((m) => {
                      const tk = deriveMarketTick(m, ticksByFeed);
                      const hist = filterContinuousTicks(deriveMarketTickHistory(m, tickHistoryByFeed));
                      const ratio = isRatioMarket(m);
                      const deltaPct =
                        tk && hist.length >= 2 && hist[0].price > 0
                          ? ((tk.mark_price / 1e8 - hist[0].price) / hist[0].price) * 100
                          : null;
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
                              values={hist.slice(-24).map((p) => p.price)}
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
                            <button className="btn btn-sm" onClick={() => onLaunchTrade(m.market_id)}>
                              <span>Trade</span>
                              <ArrowRight size={11} />
                            </button>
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
                Timing bounds: Min Delay 1 block (~3.6s) · Max Tick Offset 25s · Settle Window 180s · Min Order
                $10 · Exec Bounty 0.10 GNOT
              </span>
            </div>
          </div>
        </section>

        {/* 5. PopDEX-Inspired Interactive Fee & Soft Partial Liquidation Simulator */}
        <section className="home-section" aria-label="Fee and Rebate Simulator">
          <div className="home-section-head">
            <div>
              <span className="stat-label">
                {simMode === "fees" ? "Transparent On-Chain Economics" : "Liquidation Protection Engine"}
              </span>
              <h2>
                {simMode === "fees"
                  ? "Tangible Rebates Over Opaque Points"
                  : "Soft Partial Liquidation vs All-or-Nothing Wipe"}
              </h2>
            </div>
            <div className="chip-group" role="group" aria-label="Simulator mode">
              <button
                type="button"
                className={`chip-btn ${simMode === "fees" ? "active" : ""}`}
                onClick={() => setSimMode("fees")}
              >
                Fee &amp; Rebate
              </button>
              <button
                type="button"
                className={`chip-btn ${simMode === "softliq" ? "active" : ""}`}
                onClick={() => setSimMode("softliq")}
              >
                Soft Partial Liq
              </button>
            </div>
          </div>

          {simMode === "fees" ? (
          <div className="hv2-incentive-panel">
            <div className="hv2-calc-main">
              <div className="hv2-calc-controls">
                <div className="field-group" style={{ flex: 1 }}>
                  <div className="field-label">
                    <span>Simulated Trade Notional</span>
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
                    aria-label="Simulated notional size USD"
                  />
                </div>

                <div className="chip-group" role="group" aria-label="Trade outcome scenario">
                  {(
                    [
                      ["win", "Win +20%"],
                      ["loss", "Loss -10%"],
                      ["counter", "Counter-Skew"],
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
                  <span className="stat-label">Standard Flat · CoW</span>
                  <strong className="mono">
                    ${calcFlatTotal.toFixed(2)} <span className="text-muted">({calcCowTotal.toFixed(2)} CoW)</span>
                  </strong>
                  <span className="text-secondary">
                    6 bps open + close (${calcFlatOpen.toFixed(2)} each side); 50% off when matched in CoW batch.
                  </span>
                </div>

                <div className="hv2-calc-card is-pnl">
                  <span className="stat-label">Zero-Upfront PnL-Share</span>
                  <strong className="mono pos-long">
                    $0.00 open{" "}
                    <span className="text-secondary">
                      ({calcScenario === "win" ? `+$${calcPnlShareClose.toFixed(2)} close` : "$0.00 close"})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {calcScenario === "win"
                      ? `15% share on $${calcGrossWin.toLocaleString("en-US")} profit (>=60s hold).`
                      : "Zero fee on entry and $0 close fee when closing at a loss after 60s min-hold."}
                  </span>
                </div>

                <div className="hv2-calc-card is-rebate">
                  <span className="stat-label">Counter-Skew Flow</span>
                  <strong className="mono" style={{ color: "var(--cyan)" }}>
                    +${calcMakerRebate.toFixed(2)}{" "}
                    <span className="text-secondary">
                      {calcScenario === "loss" ? `+ $${calcLossRebate.toFixed(2)} loss rebate` : "instant maker rebate"}
                    </span>
                  </strong>
                  <span className="text-secondary">
                    0% taker fee + +2 bps aUSDC maker rebate paid on fill, plus up to 20% realized-loss rebate.
                  </span>
                </div>
              </div>
            </div>

            <SpotlightCard className="hv2-rebate-box" glowColor="rgba(34, 211, 238, 0.16)">
              <span className="v2-pill rebate" style={{ alignSelf: "flex-start" }}>
                On-Chain Skew Loss Rebate Pool
              </span>
              <div className="hv2-rebate-bal mono">
                {vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0)} aUSDC` : "—"}
              </div>
              <p className="text-secondary" style={{ margin: 0, fontSize: 12 }}>
                Continuously funded by{" "}
                <strong>{((vaultState?.loss_rebate_share_bps ?? 1000) / 100).toFixed(0)}% of protocol aUSDC fees</strong>{" "}
                and <strong>20% of crowded-side funding</strong> to pay counter-skew rebates on-chain.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: "auto", width: "100%" }}
                onClick={() => onLaunchTrade()}
              >
                <span>Capture Counter-Skew Edge</span>
                <ArrowRight size={13} />
              </button>
            </SpotlightCard>
          </div>
          ) : (
            <div className="hv2-softliq-panel">
              <div className="hv2-calc-controls">
                <div className="field-group" style={{ flex: 1 }}>
                  <div className="field-label">
                    <span>Simulated Adverse Move (LONG $1,000 Collateral)</span>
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
                    aria-label="Simulated adverse price drawdown percentage"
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
                      {lv}x Leverage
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
                    title={`Engine v2 Post-Trim Hard Liq at -${newHardLiqPct.toFixed(2)}%`}
                  >
                    <em className="mono">v2 Hard -{newHardLiqPct.toFixed(2)}%</em>
                  </span>
                </div>
              </div>

              <div className="grid-2">
                <div className={`hv2-calc-card ${tradLiquidated ? "is-dead" : ""}`}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span className="stat-label">Traditional Perpetual DEX</span>
                    <span className={`badge-soft ${tradLiquidated ? "badge-short" : "badge-long"}`}>
                      {tradLiquidated ? "WIPED AT -" + tradLiqPct.toFixed(1) + "%" : "OPEN"}
                    </span>
                  </div>
                  <strong className={`mono ${tradLiquidated ? "pos-short" : ""}`}>
                    ${tradEquity.toFixed(2)}{" "}
                    <span className="text-secondary">
                      ({tradLiquidated ? "0% exposure left" : `-$${(liqColl - tradEquity).toFixed(0)} drawdown`})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {tradLiquidated
                      ? `100% position liquidated at -${tradLiqPct.toFixed(1)}%. Even if market rebounds +${bouncePct.toFixed(1)}%, equity stays $0.`
                      : `No partial cushion before -${tradLiqPct.toFixed(1)}% hard liquidation threshold.`}
                  </span>
                </div>

                <div className={`hv2-calc-card ${v2HardLiquidated ? "is-dead" : "is-pnl"}`}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span className="stat-label">AstroPerp Engine v2 Soft Liq</span>
                    <span className={`badge-soft ${v2HardLiquidated ? "badge-short" : v2SoftTriggered ? "badge-long" : ""}`}>
                      {v2HardLiquidated
                        ? "HARD LIQUIDATED"
                        : v2SoftTriggered
                          ? "1 SOFT TRIM · ALIVE"
                          : "HEALTHY"}
                    </span>
                  </div>
                  <strong className={`mono ${v2HardLiquidated ? "pos-short" : "pos-long"}`}>
                    ${v2Equity.toFixed(2)}{" "}
                    <span className="text-secondary">
                      ({v2HardLiquidated ? "0% left" : v2SoftTriggered ? "75% exposure survives" : "100% exposure"})
                    </span>
                  </strong>
                  <span className="text-secondary">
                    {v2HardLiquidated
                      ? `Crossed post-trim hard threshold (-${newHardLiqPct.toFixed(2)}%).`
                      : v2SoftTriggered
                        ? `25% trimmed at -${softTrigPct.toFixed(1)}% pushes Hard Liq to -${newHardLiqPct.toFixed(2)}%. A +${bouncePct.toFixed(1)}% bounce recovers ~$${v2RecoveryEquity.toFixed(0)}.`
                        : `Triggers 25% trim at -${softTrigPct.toFixed(1)}% (1.5x MMR), extending liquidation buffer before hard close.`}
                  </span>
                </div>
              </div>

              <div className="mono text-muted" style={{ fontSize: 11 }}>
                Illustrative simulation for a single 25% soft-liq slice on $1,000 margin (2.0% MMR · 1.5x Soft Trigger · 25 bps bonus).
              </div>
            </div>
          )}
        </section>

        {/* 6. Asymmetric Engine v2 Bento Grid */}
        <section className="home-section" aria-label="Engine v2 Core Differentiators">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Engine v2 Architecture</span>
              <h2>Six Protocol-Level Innovations</h2>
            </div>
          </div>

          <div className="hv2-bento-top">
            <SpotlightCard className="home-bento-card hv2-bento-featured">
              <div className="home-bento-head">
                <span className="home-icon-box">
                  <Zap size={15} />
                </span>
                <span className="mono home-bento-tag">-50% Fee Discount · Uniform Batch Clear</span>
              </div>
              <h3>CoW Frequent Batch Auctions</h3>
              <p>
                Pending orders committed within the same block window net opposing Long vs Short exposure
                peer-to-peer at Oracle Mid before touching LP Skew impact, cutting fees by 50%.
              </p>
              <div className="hv2-micro-diagram mono">
                <span className="pos-long">LONG Batch</span>
                <span className="text-muted">⇄ CoW Match (-50% fee) ⇄</span>
                <span className="pos-short">SHORT Batch</span>
              </div>
            </SpotlightCard>

            <SpotlightCard className="home-bento-card hv2-bento-featured" delay={0.05} glowColor="rgba(16, 185, 129, 0.14)">
              <div className="home-bento-head">
                <span className="home-icon-box" style={{ borderColor: "rgba(16,185,129,0.4)", color: "#34d399" }}>
                  <Percent size={15} />
                </span>
                <span className="mono home-bento-tag">$0 Open · 15% Win Share · 60s Guard</span>
              </div>
              <h3>Zero-Upfront PnL-Share Mode</h3>
              <p>
                Open leveraged positions with $0 upfront trading fee. The protocol takes 15% only from positive
                realized PnL at close — zero close fee if held &ge;60s and closed at a loss.
              </p>
              <div className="hv2-micro-diagram mono">
                <span className="pos-long">$0.00 Entry</span>
                <span className="text-muted">→ Close Profit: 15% Share · Close Loss: $0.00</span>
              </div>
            </SpotlightCard>
          </div>

          <div className="hv2-bento-sub">
            {CORE_MODULE_CARDS.map((item, idx) => {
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
        </section>

        {/* 7. Two-Tranche ALP Vault Spotlight */}
        <section className="home-section" aria-label="Two-Tranche Liquidity Vault">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Structured LP Liquidity</span>
              <h2>Two-Tranche Risk Partitioned Vault</h2>
            </div>
            <button type="button" className="btn" onClick={() => onNavigate("vault")}>
              <Vault size={13} />
              <span>Open Two-Tranche Vault</span>
            </button>
          </div>

          <SpotlightCard className="hv2-vault-showcase">
            <div className="v2-cushion-wrap">
              <div className="field-label" style={{ marginBottom: 7 }}>
                <span>
                  Live Pool Allocation: {vaultState ? `${formatToken6(vaultState.lp_pool_ausdc, 0)} aUSDC` : "—"} (Junior{" "}
                  {juniorPct.toFixed(1)}% / Senior {seniorPct.toFixed(1)}%)
                </span>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  Required Min Junior Cushion: {minJuniorPct.toFixed(0)}%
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
                  <strong>ALP-Junior · ALP</strong>
                  <span className="v2-pill pnl">First-Loss · High Yield</span>
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                  {formatToken6(juniorPoolAusdc, 2)} aUSDC
                </div>
                <span className="text-secondary" style={{ fontSize: 12 }}>
                  Captures <strong>{juniorFeePct}%</strong> of LP fees and <strong>{juniorGainPct}%</strong> of LP
                  realized gains while serving as the first-loss buffer protecting sALP.
                </span>
              </div>

              <div className="hv2-tranche-mini is-senior">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong>ALP-Senior · sALP</strong>
                  <span className="v2-pill cow">Protected · Stable Yield</span>
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                  {formatToken6(seniorPoolAusdc, 2)} aUSDC
                </div>
                <span className="text-secondary" style={{ fontSize: 12 }}>
                  Shielded by the {minJuniorPct.toFixed(0)}%+ Junior cushion while streaming{" "}
                  <strong>{seniorFeePct}%</strong> of protocol LP fee revenue and <strong>{seniorGainPct}%</strong> of
                  LP PnL gains.
                </span>
              </div>
            </div>
          </SpotlightCard>
        </section>

        {/* 8. Interactive Trade Execution Lifecycle */}
        <section className="home-section" aria-label="Commit-Reveal and CoW Execution Lifecycle">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Trade Execution Architecture</span>
              <h2>2-Phase Commit-Reveal + CoW Pipeline</h2>
            </div>
            <span className="mono text-secondary" style={{ fontSize: 11 }}>
              Click any phase to inspect on-chain enforcement
            </span>
          </div>

          <div className="home-steps-wrap">
            <div className="home-steps-grid" role="tablist" aria-label="Execution phases">
              {EXECUTION_STEPS.map((st, idx) => {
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
        </section>

        {/* 9. Architecture Comparison Matrix */}
        <section className="home-section" aria-label="Architecture Comparison">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Protocol Benchmark</span>
              <h2>How AstroPerp v2 Compares</h2>
            </div>
          </div>

          <div className="card-panel">
            <div className="table-wrap">
              <table className="data-table home-compare-table">
                <thead>
                  <tr>
                    <th>Capability</th>
                    <th className="home-compare-col" style={{ color: "var(--brand-tint)" }}>
                      AstroPerp Engine v2 (Onyx)
                    </th>
                    <th>Single-Tx Oracle Perps</th>
                    <th>Centralized-Sequencer Perps</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_ROWS.map((row) => (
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
          </div>
        </section>

        {/* 10. Modular Stack & Verified Onyx Realms */}
        <section className="grid-2" aria-label="System Topology and Deployed Realms">
          <SpotlightCard className="card-panel">
            <div className="pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Layers size={14} color="var(--brand-tint)" />
                <strong>Modular Protocol Topology</strong>
              </div>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                Deterministic + Stateless PoR
              </span>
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
                    <strong>engine Realm (Engine v2)</strong>
                    <span className="text-secondary">
                      CoW netting, Ratio Perps, PNL_SHARE, Skew Rebates &amp; Soft Partial Liq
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
                      Senior sALP + Junior ALP custody, Loss Rebate Pool &amp; InsuranceFund
                    </span>
                  </div>
                </div>
              </div>

              <div className="home-chip-strip mono">
                <span>p/astroperp_v2/&#123;fp, ledger, types, math&#125;</span>
                <span>offchain/&#123;keeper, indexer, solvency&#125;</span>
                <span>@astroperp/sdk</span>
              </div>
            </div>
          </SpotlightCard>

          <SpotlightCard className="card-panel" delay={0.06}>
            <div className="pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Terminal size={14} color="var(--brand-tint)" />
                <strong>Verified Onyx Realms ({network.chainId})</strong>
              </div>
              <span className="badge-soft badge-long">{isV2Engine ? "ENGINE V2 LIVE" : "ACTIVE"}</span>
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
                  <span>Open Diagnostics</span>
                </button>
                <button className="btn" disabled={busy} onClick={onOpenOnboarding}>
                  <Coins size={13} />
                  <span>Setup &amp; Faucet Guide</span>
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
                <span className="stat-label">Verifiable Solvency · ASTRO_POR_V1</span>
                <h2 style={{ margin: "4px 0 6px" }}>On-Chain Backing &amp; Security Transparency</h2>
                <p className="text-secondary" style={{ margin: 0, fontSize: 12.5, maxWidth: 640 }}>
                  Every Engine v2 liability — Senior sALP, Junior ALP, trader margins, and pending commits — is reconciled
                  statelessly via <span className="mono">ExportSolvencyStatelessJSON</span>.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="badge-soft" style={{ color: "var(--warn)", borderColor: "rgba(245, 158, 11, 0.35)", background: "rgba(245, 158, 11, 0.1)" }}>
                  Testnet · Internal Review (Pre-Audit)
                </span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("solvency")}>
                  <span>Inspect Proof of Solvency</span>
                  <ArrowRight size={12} />
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onOpenLegal("security")}>
                  <span>Security &amp; Risks</span>
                </button>
              </div>
            </div>

            <div className="hv2-solv-metrics">
              <div className="hv2-solv-cell">
                <span className="stat-label">Backing Ratio</span>
                <strong className="mono pos-long" style={{ fontSize: 20 }}>{backingDisplay}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">Total Verified Assets</span>
                <strong className="mono">{solvency ? formatUsd8(solvency.total_assets_usd) : "—"}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">Insurance Reserve</span>
                <strong className="mono">{solvency ? formatUsd8(solvency.insurance_usd) : "—"}</strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">Skew Loss Rebate Pool</span>
                <strong className="mono" style={{ color: "var(--cyan)" }}>
                  {solvency ? formatUsd8(solvency.loss_rebate_usd ?? 0) : vaultState ? `${formatToken6(vaultState.loss_rebate_ausdc ?? 0)} aUSDC` : "—"}
                </strong>
              </div>
              <div className="hv2-solv-cell">
                <span className="stat-label">PoR Digest Tooling</span>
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
              <span className="stat-label">Protocol Milestones</span>
              <h2>AstroPerp Development Roadmap</h2>
            </div>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              Onyx-1 Execution Timeline
            </span>
          </div>

          <div className="grid-4">
            <div className="hv2-phase-card is-done">
              <div className="hv2-phase-top">
                <span className="mono stat-label">Phase 1</span>
                <span className="badge-soft badge-long">DONE</span>
              </div>
              <strong>Engine v1 &amp; AstroOracle</strong>
              <p className="text-secondary">
                Ed25519 M-of-N streaming proofs, 2-phase commit-reveal settlement, and dual aUSDC / native GNOT margin.
              </p>
            </div>

            <div className="hv2-phase-card is-live">
              <div className="hv2-phase-top">
                <span className="mono stat-label">Phase 2</span>
                <span className="badge-soft badge-cow">LIVE NOW</span>
              </div>
              <strong>Engine v2 on Onyx</strong>
              <p className="text-secondary">
                CoW batch netting, 3 synthetic Ratio Perps, $0-open PnL-Share, Skew Rebate Pool, Soft Liq, and Senior/Junior Vault.
              </p>
            </div>

            <div className="hv2-phase-card">
              <div className="hv2-phase-top">
                <span className="mono stat-label">Phase 3</span>
                <span className="badge-soft">NEXT</span>
              </div>
              <strong>Hardening &amp; SDK</strong>
              <p className="text-secondary">
                External security audit engagement, TypeScript trader/keeper SDK, funding analytics, and Onyx testnet campaign.
              </p>
            </div>

            <div className="hv2-phase-card">
              <div className="hv2-phase-top">
                <span className="mono stat-label">Phase 4</span>
                <span className="badge-soft">PLANNED</span>
              </div>
              <strong>Mainnet Readiness</strong>
              <p className="text-secondary">
                Gno.land mainnet deployment, permissionless market listing governance, and expanded cross-chain collateral.
              </p>
            </div>
          </div>
        </section>

        {/* Frequently Asked Questions */}
        <section className="home-section hv2-faq" aria-label="Frequently Asked Questions">
          <div className="home-section-head">
            <div>
              <span className="stat-label">Protocol FAQ</span>
              <h2>Answers on Engine v2 Mechanics</h2>
            </div>
            <button type="button" className="btn-ghost" onClick={() => onNavigate("docs")}>
              <span>Read Full Docs</span>
              <ArrowRight size={12} />
            </button>
          </div>

          <div className="hv2-faq-list">
            {FAQ_ITEMS.map((item, idx) => {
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
                          <span>Open Testnet Onboarding &amp; Faucet Guide</span>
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
        <section className="home-cta-banner" aria-label="Testnet Quickstart">
          <div className="home-cta-banner-copy">
            <span className="stat-label">Testnet Onboarding</span>
            <h2>Start Trading on Onyx in Three Steps</h2>
            <div className="home-onboard-steps mono">
              <span className={account ? "pos-long" : ""}>
                {account ? <Check size={12} /> : <Lock size={12} />} 01 Connect Adena
              </span>
              <span>→</span>
              <span className={ugnotBalance >= 100_000 ? "pos-long" : ""}>
                {ugnotBalance >= 100_000 ? <Check size={12} /> : null} 02 Fund GNOT Gas
              </span>
              <span>→</span>
              <span className={ausdcBalance > 0 ? "pos-long" : ""}>
                {ausdcBalance > 0 ? <Check size={12} /> : null} 03 Claim +10k aUSDC &amp; Trade
              </span>
            </div>
          </div>

          <div className="home-cta-row">
            <RippleButton variant="primary" className="home-cta" onClick={() => onLaunchTrade()}>
              <span>Launch Terminal</span>
              <ArrowRight size={14} />
            </RippleButton>
            <RippleButton variant="secondary" className="home-cta" onClick={onOpenOnboarding}>
              <Coins size={14} />
              <span>Testnet Setup Guide</span>
            </RippleButton>
            {account ? (
              <button className="btn-ghost home-cta-ghost" disabled={busy} onClick={onClaimFaucet}>
                <span>+10k aUSDC</span>
              </button>
            ) : (
              <button className="btn-ghost home-cta-ghost" disabled={busy} onClick={onConnect}>
                <span>Connect Adena</span>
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
                <span className="brand-tag is-v2">v2</span>
              </div>
              <p className="text-secondary" style={{ margin: 0, fontSize: 12, lineHeight: 1.55 }}>
                Deterministic perpetual futures on Gno.land with CoW batch auctions, synthetic Ratio Perps, $0-open
                PnL-Share, Skew Loss Rebate Pool, and Two-Tranche ALP liquidity.
              </p>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                Onyx Testnet ({network.chainId}) · Non-monetary tokens · Pre-audit
              </span>
            </div>

            <div className="hv2-footer-col">
              <h4>Product</h4>
              <button type="button" onClick={() => onNavigate("home")}>Overview</button>
              <button type="button" onClick={() => onNavigate("trade")}>Trade Terminal</button>
              <button type="button" onClick={() => onNavigate("markets")}>Markets Explorer</button>
              <button type="button" onClick={() => onNavigate("vault")}>ALP Vault</button>
              <button type="button" onClick={() => onNavigate("portfolio")}>Portfolio</button>
              <button type="button" onClick={() => onNavigate("rewards")}>Rewards &amp; Quests</button>
              <button type="button" onClick={() => onNavigate("leaderboard")}>Leaderboard</button>
            </div>

            <div className="hv2-footer-col">
              <h4>Protocol</h4>
              <button type="button" onClick={() => onNavigate("docs")}>Docs &amp; Fee Matrix</button>
              <button type="button" onClick={() => onNavigate("solvency")}>Proof of Solvency</button>
              <button type="button" onClick={() => onOpenLegal("terms")}>Terms of Use</button>
              <button type="button" onClick={() => onOpenLegal("risk")}>Risk Disclosure</button>
              <button type="button" onClick={() => onOpenLegal("security")}>Security &amp; Audit</button>
            </div>

            <div className="hv2-footer-col">
              <h4>Developers &amp; Network</h4>
              <button type="button" onClick={() => onNavigate("status")}>Oracle &amp; RPC Status</button>
              <button type="button" onClick={onOpenOnboarding}>Testnet Faucet Guide</button>
              {safeEngineGnowebUrl && (
                <a href={safeEngineGnowebUrl} target="_blank" rel="noopener noreferrer">
                  Engine v2 on gnoweb ↗
                </a>
              )}
              {safeVaultGnowebUrl && (
                <a href={safeVaultGnowebUrl} target="_blank" rel="noopener noreferrer">
                  LP Vault on gnoweb ↗
                </a>
              )}
              {safeFaucetUrl && (
                <a href={safeFaucetUrl} target="_blank" rel="noopener noreferrer">
                  Onyx GNOT Faucet ↗
                </a>
              )}
            </div>
          </div>

          <div className="hv2-footer-bottom mono text-muted">
            <span>AstroPerp Engine v2 · Powered by AstroOracle v2 (Ed25519 M-of-N)</span>
            <span>Open-source Gno realms · Verify everything on-chain</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
