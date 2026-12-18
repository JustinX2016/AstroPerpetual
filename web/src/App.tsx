import { MotionConfig } from "motion/react";
import { Activity, AlertTriangle, BarChart3, Layers, Menu, Vault, X } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DocSectionId } from "./components/DocsView";
import { Header, type AppTab } from "./components/Header";
import type { LegalTab } from "./components/LegalModal";
import { MarketBar } from "./components/MarketBar";
import { MarketDepthPanel } from "./components/MarketDepthPanel";
import { OrderTicket, type FlashChartPreview } from "./components/OrderTicket";
import { OrderTracker } from "./components/OrderTracker";
import type { PnlCardData } from "./components/PnlShareModal";
import { PortfolioTabs } from "./components/PortfolioTabs";
import { PriceChart } from "./components/PriceChart";
import { TerminalStatusBar } from "./components/TerminalStatusBar";

const HomeView = lazy(() => import("./components/HomeView").then((mod) => ({ default: mod.HomeView })));
const MarketsView = lazy(() => import("./components/MarketsView").then((mod) => ({ default: mod.MarketsView })));
const VaultView = lazy(() => import("./components/VaultView").then((mod) => ({ default: mod.VaultView })));
const PortfolioView = lazy(() => import("./components/PortfolioView").then((mod) => ({ default: mod.PortfolioView })));
const LeaderboardView = lazy(() =>
  import("./components/LeaderboardView").then((mod) => ({ default: mod.LeaderboardView }))
);
const StatusView = lazy(() => import("./components/StatusView").then((mod) => ({ default: mod.StatusView })));
const DocsView = lazy(() => import("./components/DocsView").then((mod) => ({ default: mod.DocsView })));
const GuideView = lazy(() => import("./components/GuideView").then((mod) => ({ default: mod.GuideView })));
const RewardsView = lazy(() => import("./components/RewardsView").then((mod) => ({ default: mod.RewardsView })));
const LegalModal = lazy(() => import("./components/LegalModal").then((mod) => ({ default: mod.LegalModal })));
const OnboardingModal = lazy(() =>
  import("./components/OnboardingModal").then((mod) => ({ default: mod.OnboardingModal }))
);
const PnlShareModal = lazy(() => import("./components/PnlShareModal").then((mod) => ({ default: mod.PnlShareModal })));
const CommandPalette = lazy(() =>
  import("./components/CommandPalette").then((mod) => ({ default: mod.CommandPalette }))
);
import { connectAdena, executeContractMessagesViaAdena, switchAdenaNetwork } from "./lib/adena";
import {
  fetchOracleFeedHistory,
  getRpcTelemetry,
  qevalJSON,
  qevalNumber,
  queryNativeUgnotBalance,
} from "./lib/gnoRpc";
import {
  fetchIndexerCandlesWithStatus,
  fetchIndexerTradesWithStatus,
  fetchLeaderboardWithStatus,
} from "./lib/indexer";
import { useI18n } from "./lib/i18n";
import { LOCALE_OPTIONS } from "./lib/locales/types";
import {
  fetchAllMarkets24hStats,
  loadFavoriteMarkets,
  toggleFavoriteMarket,
  type Market24hStats,
} from "./lib/marketStats";
import { deriveMarketTick, deriveMarketTickHistory, formatMarketPrice, formatMarketPriceNum, isRatioMarket } from "./lib/perpMath";
import { subscribeBoltStream } from "./lib/oracle";
import {
  applyUiPrefsToDocument,
  clampChartHeightPx,
  loadUiPrefs,
  saveUiPrefs,
  type UiPrefs,
} from "./lib/uiPrefs";
import type {
  BoltTickFrame,
  CandleBar,
  EngineState,
  FeeMode,
  LeaderboardEntry,
  LPRequestInfo,
  MarketInfo,
  NetworkConfig,
  NetworkConfigFile,
  OracleState,
  OracleTelemetry,
  PendingOrderInfo,
  PositionInfo,
  PriceDirection,
  RpcTelemetry,
  Side,
  SolvencySnapshot,
  TickPoint,
  TradeRecordInfo,
  VaultState,
} from "./types/perp";

const STORAGE_TICKS_PREFIX = "astroperp:ticks:v1";
const MAX_TICKS_PER_FEED = 300;
const TICK_TTL_SEC = 6 * 3600;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const LOOPBACK_URL_RE = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

function ticksStorageKey(netId: string): string {
  return `${STORAGE_TICKS_PREFIX}:${netId}`;
}

const VALID_TABS: AppTab[] = [
  "home",
  "trade",
  "markets",
  "vault",
  "portfolio",
  "guide",
  "rewards",
  "leaderboard",
  "docs",
  "status",
  "solvency",
];

const VALID_DOC_SECTIONS: DocSectionId[] = ["overview", "mechanics", "specs", "ratio", "quickstart", "api"];

function readTabAndSubFromHash(): { tab: AppTab; docSection?: DocSectionId } {
  if (typeof window === "undefined") return { tab: "home" };
  const cleaned = window.location.hash.replace(/^#\/?/, "").toLowerCase();
  const [head, sub] = cleaned.split("/");
  const tab = VALID_TABS.includes(head as AppTab) ? (head as AppTab) : "home";
  const docSection =
    tab === "docs" && sub && VALID_DOC_SECTIONS.includes(sub as DocSectionId) ? (sub as DocSectionId) : undefined;
  return { tab, docSection };
}

function resolveIndexerUrl(raw: string): string {
  const envOverride = (import.meta as unknown as { env?: { VITE_INDEXER_URL?: string } }).env?.VITE_INDEXER_URL?.trim();
  const base = envOverride || (raw || "").trim();
  if (!base) return "";
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(host) && LOOPBACK_URL_RE.test(base)) {
      return "";
    }
    if (window.location.protocol === "https:" && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(base)) {
      return "";
    }
  }
  return base.replace(/\/$/, "");
}

const FALLBACK_NETWORK: NetworkConfig = {
  id: "mainnet",
  label: "Gno.land Mainnet (aUSDb)",
  status: "live",
  faucetEnabled: false,
  quoteSymbol: "aUSDb",
  mintStableUrl: "https://stable.astroteam.site",
  chainId: "gnoland-1",
  rpcUrl: "https://rpc.gno.land:443",
  proxyRpcPath: "/api/mainnet-rpc",
  fallbackRpcUrls: [],
  gnowebUrl: "https://gno.land",
  explorerUrl: "https://gnoscan.io",
  faucetUrl: "",
  boltUrl: "https://astroteam.site/api/mainnet/bolt",
  aggregatorUrl: "https://astroteam.site/api/mainnet/pull",
  indexerUrl: "",
  rfqUrl: "",
  engineRealm: "gno.land/r/nym-astro000/astroperp_v3/engine",
  vaultRealm: "gno.land/r/nym-astro000/astroperp_v3/lp_vault",
  ausdcRealm: "gno.land/r/nym-astro000/astrousd_beta/ausd",
  adapterRealm: "gno.land/r/nym-astro000/astroperp_v2/oracle_adapter",
  oracleRealm: "gno.land/r/nym-astro000/astrooracle/oracle_v2",
  porRealm: "gno.land/r/nym-astro000/astrooracle/por_v2",
};

const INITIAL_ORACLE_TELEMETRY: OracleTelemetry = {
  transport: "connecting",
  lastRttMs: null,
  serverFetchMs: null,
  p50Ms: null,
  p95Ms: null,
  tickCount: 0,
  errorCount: 0,
  reconnectCount: 0,
  lastReceivedAtMs: 0,
  samples: [],
};

function loadCachedTickHistory(netId: string): Record<string, TickPoint[]> {
  try {
    const raw = sessionStorage.getItem(ticksStorageKey(netId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TickPoint[]>;
    const cutoff = Math.floor(Date.now() / 1000) - TICK_TTL_SEC;
    const clean: Record<string, TickPoint[]> = {};
    for (const [k, arr] of Object.entries(parsed)) {
      if (!Array.isArray(arr)) continue;
      const filtered = arr.filter((p) => p && p.time >= cutoff && p.price > 0).slice(-MAX_TICKS_PER_FEED);
      if (filtered.length > 0) clean[k] = filtered;
    }
    return clean;
  } catch {
    return {};
  }
}

interface ToastItem {
  id: number;
  kind: "ok" | "error";
  text: string;
}

export function App() {
  const { m, locale, setLocale } = useI18n();
  const [networks, setNetworks] = useState<NetworkConfig[]>([FALLBACK_NETWORK]);
  const [selectedNet, setSelectedNet] = useState<NetworkConfig>(FALLBACK_NETWORK);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [rpcRealmError, setRpcRealmError] = useState("");
  const [tab, setTab] = useState<AppTab>(() => readTabAndSubFromHash().tab);
  const [docsSection, setDocsSection] = useState<DocSectionId>(() => readTabAndSubFromHash().docSection ?? "overview");
  const [mobileTradePane, setMobileTradePane] = useState<"chart" | "book" | "trade">("chart");
  const [account, setAccount] = useState("");
  const [watchAddress, setWatchAddress] = useState("");
  const [ausdcBal, setAusdcBal] = useState(0);
  const [ugnotBal, setUgnotBal] = useState(0);
  const [busy, setBusy] = useState(false);

  const [markets, setMarkets] = useState<MarketInfo[]>([]);
  const [selectedMarketId, setSelectedMarketId] = useState("BTC-USD");
  const [engineState, setEngineState] = useState<EngineState>();
  const [vaultState, setVaultState] = useState<VaultState>();
  const [solvency, setSolvency] = useState<SolvencySnapshot>();
  const [oracleState, setOracleState] = useState<OracleState>();
  const [positions, setPositions] = useState<PositionInfo[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrderInfo[]>([]);
  const [lpRequests, setLpRequests] = useState<LPRequestInfo[]>([]);
  const [userUnpaidClaimAusdc, setUserUnpaidClaimAusdc] = useState(0);
  const [recentTrades, setRecentTrades] = useState<TradeRecordInfo[]>([]);
  const [ticksByFeed, setTicksByFeed] = useState<Record<string, BoltTickFrame>>({});
  const [priceDirByFeed, setPriceDirByFeed] = useState<Record<string, { dir: PriceDirection; nonce: number }>>({});
  const [tickHistoryByFeed, setTickHistoryByFeed] = useState<Record<string, TickPoint[]>>(() =>
    loadCachedTickHistory(FALLBACK_NETWORK.id)
  );
  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [candleResolution, setCandleResolution] = useState("15m");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [indexerConnected, setIndexerConnected] = useState(false);

  const [oracleTelemetry, setOracleTelemetry] = useState<OracleTelemetry>(INITIAL_ORACLE_TELEMETRY);
  const [rpcTelemetry, setRpcTelemetry] = useState<RpcTelemetry>({
    activeUrl: "",
    lastRttMs: null,
    failoverCount: 0,
    lastError: null,
  });
  const [suggestedNotionalUsd, setSuggestedNotionalUsd] = useState<{ usd: number; nonce: number } | null>(null);
  const [suggestedPrice, setSuggestedPrice] = useState<{ price: number; nonce: number } | null>(null);
  const [externalSide, setExternalSide] = useState<{ side: Side; nonce: number } | null>(null);
  const [externalFeeMode, setExternalFeeMode] = useState<{ feeMode: FeeMode; nonce: number } | null>(null);
  const [stats24h, setStats24h] = useState<Record<string, Market24hStats>>({});
  const [favorites, setFavorites] = useState<string[]>(() => loadFavoriteMarkets());
  const [uiPrefs, setUiPrefs] = useState<UiPrefs>(() => loadUiPrefs());
  const [resizingChart, setResizingChart] = useState(false);
  const [flashPresetsVersion, setFlashPresetsVersion] = useState(0);
  const [flashPreview, setFlashPreview] = useState<FlashChartPreview | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shareCard, setShareCard] = useState<PnlCardData | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const prevMarkRef = useRef<Record<string, number>>({});
  const prevNetIdRef = useRef<string>(FALLBACK_NETWORK.id);
  const reqIdRef = useRef(0);
  const rpcInFlightKeyRef = useRef<string | null>(null);
  const hydratedFeedsRef = useRef<Set<string>>(new Set());
  const lastSavedTicksMsRef = useRef(0);
  const toastIdRef = useRef(1);
  const terminalMainRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    applyUiPrefsToDocument(uiPrefs);
    saveUiPrefs(uiPrefs);
  }, [uiPrefs]);

  useEffect(() => {
    if (!markets.length) return;
    let cancelled = false;
    const run = () => {
      if (document.hidden) return;
      void fetchAllMarkets24hStats(markets)
        .then((res) => {
          if (!cancelled && Object.keys(res).length > 0) {
            setStats24h(res);
          }
        })
        .catch(() => {});
    };
    run();
    const id = setInterval(run, 45_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [markets]);

  const handleToggleFavorite = useCallback((marketId: string) => {
    setFavorites(toggleFavoriteMarket(marketId));
  }, []);

  const handleStartChartResize = useCallback((startY: number) => {
    const chartEl = terminalMainRef.current?.querySelector(".chart-pane") as HTMLElement | null;
    const startHeight = chartEl ? chartEl.getBoundingClientRect().height : 460;
    setResizingChart(true);

    const onMove = (ev: PointerEvent) => {
      const next = clampChartHeightPx(startHeight + (ev.clientY - startY));
      setUiPrefs((prev) => ({ ...prev, chartHeightPx: next }));
    };
    const onUp = () => {
      setResizingChart(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  const pushToast = useCallback((kind: "ok" | "error", text: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    if (kind === "ok") {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    }
  }, []);

  const selectTab = useCallback((next: AppTab, subDoc?: DocSectionId) => {
    setTab(next);
    if (subDoc) setDocsSection(subDoc);
    if (typeof window !== "undefined") {
      const targetHash =
        next === "home" ? "#home" : next === "docs" && subDoc ? `#docs/${subDoc}` : `#${next}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, "", targetHash);
      }
      window.scrollTo(0, 0);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = readTabAndSubFromHash();
      setTab(parsed.tab);
      if (parsed.docSection) setDocsSection(parsed.docSection);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectMarket = useCallback((id: string) => {
    setSelectedMarketId(id);
    setCandles([]);
  }, []);

  useEffect(() => {
    if (prevNetIdRef.current === selectedNet.id) return;
    prevNetIdRef.current = selectedNet.id;
    reqIdRef.current += 1;
    rpcInFlightKeyRef.current = null;
    prevMarkRef.current = {};
    lastSavedTicksMsRef.current = 0;
    setMarkets([]);
    setEngineState(undefined);
    setVaultState(undefined);
    setSolvency(undefined);
    setOracleState(undefined);
    setPositions([]);
    setPendingOrders([]);
    setLpRequests([]);
    setUserUnpaidClaimAusdc(0);
    setAusdcBal(0);
    setUgnotBal(0);
    setRecentTrades([]);
    setCandles([]);
    setLeaderboard([]);
    setTicksByFeed({});
    setPriceDirByFeed({});
    setTickHistoryByFeed(loadCachedTickHistory(selectedNet.id));
    setOracleTelemetry(INITIAL_ORACLE_TELEMETRY);
    setRpcTelemetry(getRpcTelemetry(selectedNet.id));
    setRpcRealmError("");
    setIndexerConnected(false);
  }, [selectedNet.id]);

  const handleLaunchTrade = useCallback(
    (marketId?: string, opts?: { side?: Side; feeMode?: FeeMode }) => {
      if (marketId && marketId !== selectedMarketId) {
        selectMarket(marketId);
      }
      if (opts?.side) {
        setExternalSide({ side: opts.side, nonce: Date.now() });
      }
      if (opts?.feeMode) {
        setExternalFeeMode({ feeMode: opts.feeMode, nonce: Date.now() + 1 });
      }
      selectTab("trade");
    },
    [selectedMarketId, selectMarket, selectTab]
  );

  useEffect(() => {
    fetch("/network-config.json")
      .then((r) => r.json())
      .then((cfg: NetworkConfigFile) => {
        if (cfg.networks?.length) {
          setNetworks(cfg.networks);
          const def = cfg.networks.find((n) => n.id === cfg.defaultNetwork) ?? cfg.networks[0];
          setSelectedNet(def);
        }
      })
      .catch(() => {})
      .finally(() => setConfigLoaded(true));
  }, []);

  // Loop 1: Real-time AstroOracle Bolt SSE stream + automatic HTTP polling fallback
  useEffect(() => {
    if (!configLoaded) return;
    let active = true;
    const netId = selectedNet.id;
    const unsub = subscribeBoltStream(selectedNet, {
      onTelemetry: (tel) => {
        if (active) setOracleTelemetry(tel);
      },
      onTicks: (batch) => {
        if (!active || !batch.length) return;
        setTicksByFeed((prev) => {
          const next = { ...prev };
          for (const tk of batch) next[tk.feed_id] = tk;
          return next;
        });

        setPriceDirByFeed((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const tk of batch) {
            const oldPrice = prevMarkRef.current[tk.feed_id];
            prevMarkRef.current[tk.feed_id] = tk.mark_price;
            if (oldPrice !== undefined && tk.mark_price !== oldPrice) {
              changed = true;
              const prevNonce = next[tk.feed_id]?.nonce ?? 0;
              next[tk.feed_id] = {
                dir: tk.mark_price > oldPrice ? "up" : "down",
                nonce: prevNonce + 1,
              };
            }
          }
          return changed ? next : prev;
        });

        setTickHistoryByFeed((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const tk of batch) {
            if (tk.mark_price <= 0 || tk.timestamp <= 0) continue;
            const list = next[tk.feed_id] ?? [];
            const last = list[list.length - 1];
            const priceUsd = tk.mark_price / 1e8;
            const seq = tk.stream_seq ?? tk.timestamp;
            if (!last || tk.timestamp > last.time || priceUsd !== last.price) {
              changed = true;
              const pt: TickPoint = {
                time: tk.timestamp,
                price: priceUsd,
                bid: tk.bid_price / 1e8,
                ask: tk.ask_price / 1e8,
                signers: tk.signer_count,
                threshold: tk.threshold,
                seq,
              };
              const updated = [...list, pt];
              next[tk.feed_id] = updated.length > MAX_TICKS_PER_FEED ? updated.slice(-MAX_TICKS_PER_FEED) : updated;
            }
          }
          if (changed && Date.now() - lastSavedTicksMsRef.current > 2500) {
            lastSavedTicksMsRef.current = Date.now();
            try {
              sessionStorage.setItem(ticksStorageKey(netId), JSON.stringify(next));
            } catch {
              // ignore storage quota errors
            }
          }
          return changed ? next : prev;
        });
      },
    });
    return () => {
      active = false;
      unsub();
    };
  }, [configLoaded, selectedNet]);

  const effectiveIndexerUrl = resolveIndexerUrl(selectedNet.indexerUrl);
  const isLightTab = tab === "home" || tab === "docs" || tab === "guide";

  const activePortfolioAddr = account || watchAddress;

  // Loop 2: On-chain Gno RPC state (throttled via gnoRpc queue to prevent 429 bursts)
  const refreshRpcState = useCallback(async () => {
    if (!configLoaded || document.hidden) return;
    const reqKey = `${selectedNet.id}:${activePortfolioAddr}`;
    if (rpcInFlightKeyRef.current === reqKey) return;
    const reqId = ++reqIdRef.current;
    rpcInFlightKeyRef.current = reqKey;
    try {
      const [oraRes, stRes, mktsRes, ordsRes, tradesRes, vRes, solvRes] = await Promise.allSettled([
        qevalJSON<OracleState>(selectedNet, `${selectedNet.oracleRealm}.ExportStateJSON()`),
        qevalJSON<EngineState>(selectedNet, `${selectedNet.engineRealm}.ExportStateJSON()`),
        qevalJSON<{ markets: MarketInfo[] }>(selectedNet, `${selectedNet.engineRealm}.ExportMarketsJSON()`),
        isLightTab
          ? Promise.resolve({ orders: [] as PendingOrderInfo[] })
          : qevalJSON<{ orders: PendingOrderInfo[] }>(selectedNet, `${selectedNet.engineRealm}.ExportPendingOrdersJSON(0,100)`),
        isLightTab
          ? Promise.resolve({ trades: [] as TradeRecordInfo[] })
          : qevalJSON<{ trades: TradeRecordInfo[] }>(selectedNet, `${selectedNet.engineRealm}.ExportRecentTradesJSON(32)`),
        qevalJSON<VaultState>(selectedNet, `${selectedNet.vaultRealm}.ExportVaultJSON(${JSON.stringify(activePortfolioAddr)})`),
        qevalJSON<SolvencySnapshot>(selectedNet, `${selectedNet.engineRealm}.ExportSolvencyStatelessJSON("")`),
      ]);
      if (reqId !== reqIdRef.current) return;

      if (stRes.status === "fulfilled" && mktsRes.status === "fulfilled") {
        setRpcRealmError("");
      } else {
        const err =
          stRes.status === "rejected"
            ? stRes.reason
            : mktsRes.status === "rejected"
              ? mktsRes.reason
              : null;
        const msg = err instanceof Error ? err.message : String(err || "Engine/market realm query failed");
        setRpcRealmError(msg.slice(0, 180));
      }

      if (oraRes.status === "fulfilled") setOracleState(oraRes.value);
      if (stRes.status === "fulfilled") {
        setEngineState(stRes.value);
        if (!isLightTab && stRes.value.lp_commit_required !== undefined) {
          void qevalJSON<{ total: number; requests: LPRequestInfo[] }>(
            selectedNet,
            `${selectedNet.engineRealm}.ExportPendingLPRequestsJSON(0,100)`
          )
            .then((lpRes) => {
              if (reqId === reqIdRef.current) setLpRequests(lpRes.requests ?? []);
            })
            .catch(() => {});
        } else if (!isLightTab) {
          setLpRequests([]);
        }
      }
      if (mktsRes.status === "fulfilled") setMarkets(mktsRes.value.markets ?? []);
      if (!isLightTab && ordsRes.status === "fulfilled") setPendingOrders(ordsRes.value.orders ?? []);
      if (vRes.status === "fulfilled") setVaultState(vRes.value);
      if (solvRes.status === "fulfilled") setSolvency(solvRes.value);
      if (!isLightTab && tradesRes.status === "fulfilled") {
        const fetched = tradesRes.value.trades ?? [];
        setRecentTrades((prev) => (!effectiveIndexerUrl || fetched.length >= prev.length ? fetched : prev));
      }

      if (activePortfolioAddr) {
        const hasUnpaid = vRes.status === "fulfilled" && (vRes.value.total_unpaid_claims_ausdc ?? 0) > 0;
        const [posRes, aBalRes, gBalRes, claimRes] = await Promise.allSettled([
          qevalJSON<{ positions: PositionInfo[] }>(
            selectedNet,
            `${selectedNet.engineRealm}.ExportPositionsJSON(${JSON.stringify(activePortfolioAddr)})`
          ),
          qevalNumber(selectedNet, `${selectedNet.ausdcRealm}.BalanceOf(${JSON.stringify(activePortfolioAddr)})`),
          queryNativeUgnotBalance(selectedNet, activePortfolioAddr),
          hasUnpaid
            ? qevalNumber(selectedNet, `${selectedNet.vaultRealm}.UnpaidClaimOf(${JSON.stringify(activePortfolioAddr)})`)
            : Promise.resolve(0),
        ]);
        if (reqId !== reqIdRef.current) return;
        if (posRes.status === "fulfilled") setPositions(posRes.value.positions ?? []);
        if (aBalRes.status === "fulfilled") setAusdcBal(aBalRes.value);
        if (gBalRes.status === "fulfilled") setUgnotBal(gBalRes.value);
        if (claimRes.status === "fulfilled") setUserUnpaidClaimAusdc(claimRes.value);
      } else {
        setPositions([]);
        setAusdcBal(0);
        setUgnotBal(0);
        setUserUnpaidClaimAusdc(0);
      }

      setRpcTelemetry(getRpcTelemetry(selectedNet.id));
    } finally {
      if (reqId === reqIdRef.current) {
        rpcInFlightKeyRef.current = null;
      }
    }
  }, [configLoaded, selectedNet, activePortfolioAddr, effectiveIndexerUrl, isLightTab]);

  useEffect(() => {
    if (!configLoaded) return;
    void refreshRpcState();
    const intervalMs = isLightTab ? 18_000 : (rpcTelemetry.rateLimitCount ?? 0) > 0 ? 14_000 : 8_000;
    const id = setInterval(() => void refreshRpcState(), intervalMs);
    const onVis = () => {
      if (!document.hidden) void refreshRpcState();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [configLoaded, isLightTab, rpcTelemetry.rateLimitCount, refreshRpcState]);

  const activeMarket = markets.find((m) => m.market_id === selectedMarketId) ?? markets[0];
  const activeFeedId = activeMarket?.feed_id ?? selectedMarketId.replace("-", "/");
  const activeQuoteFeedId = activeMarket?.quote_feed_id;

  // Hydrate on-chain oracle_v2 ring-buffer history lazily once per feed leg per network
  useEffect(() => {
    let cancelled = false;
    const feedsToHydrate = [activeFeedId];
    if (activeMarket && isRatioMarket(activeMarket) && activeQuoteFeedId) {
      feedsToHydrate.push(activeQuoteFeedId);
    }
    for (const fid of feedsToHydrate) {
      const cacheKey = `${selectedNet.id}:${fid}`;
      if (!fid || hydratedFeedsRef.current.has(cacheKey)) continue;
      hydratedFeedsRef.current.add(cacheKey);
      void fetchOracleFeedHistory(selectedNet, fid, 200)
        .then((rounds) => {
          if (cancelled || !rounds.length) {
            hydratedFeedsRef.current.delete(cacheKey);
            return;
          }
          setTickHistoryByFeed((prev) => {
            const existing = prev[fid] ?? [];
            const minExisting = existing[0]?.time ?? Number.MAX_SAFE_INTEGER;
            const older = rounds.filter((r) => r.time < minExisting);
            if (!older.length) return prev;
            return {
              ...prev,
              [fid]: [...older, ...existing].slice(-MAX_TICKS_PER_FEED),
            };
          });
        })
        .catch(() => {
          hydratedFeedsRef.current.delete(cacheKey);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedNet, activeFeedId, activeQuoteFeedId, activeMarket]);

  // Loop 3: Optional Indexer polling with exponential backoff when offline
  useEffect(() => {
    if (!effectiveIndexerUrl) {
      setIndexerConnected(false);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delayMs = 12_000;

    const runIndexer = async () => {
      if (cancelled) return;
      if (!document.hidden) {
        const netForIndexer: NetworkConfig = { ...selectedNet, indexerUrl: effectiveIndexerUrl };
        try {
          const [cRes, tRes, lRes] = await Promise.all([
            fetchIndexerCandlesWithStatus(netForIndexer, selectedMarketId, candleResolution),
            fetchIndexerTradesWithStatus(netForIndexer),
            fetchLeaderboardWithStatus(netForIndexer),
          ]);
          if (cancelled) return;
          const anyOk = cRes.ok || tRes.ok || lRes.ok;
          setIndexerConnected(anyOk);
          if (cRes.ok && cRes.data.length > 0) setCandles(cRes.data);
          if (tRes.ok && tRes.data.length > 0) setRecentTrades(tRes.data);
          if (lRes.ok && lRes.data.length > 0) setLeaderboard(lRes.data);
          delayMs = anyOk ? 12_000 : Math.min(60_000, Math.round(delayMs * 1.8));
        } catch {
          if (!cancelled) setIndexerConnected(false);
          delayMs = Math.min(60_000, Math.round(delayMs * 1.8));
        }
      }
      if (!cancelled) {
        timer = setTimeout(runIndexer, delayMs);
      }
    };

    void runIndexer();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [selectedNet, effectiveIndexerUrl, selectedMarketId, candleResolution]);

  const activeTick = useMemo(
    () => (activeMarket ? deriveMarketTick(activeMarket, ticksByFeed) : ticksByFeed[activeFeedId]),
    [activeMarket, ticksByFeed, activeFeedId]
  );
  const activeTickHistory = useMemo(
    () => (activeMarket ? deriveMarketTickHistory(activeMarket, tickHistoryByFeed) : tickHistoryByFeed[activeFeedId] ?? []),
    [activeMarket, tickHistoryByFeed, activeFeedId]
  );
  const activePos = positions.find((p) => p.market_id === selectedMarketId);

  // Live page title update
  useEffect(() => {
    const titleMap: Record<AppTab, string> = m.titles;
    if (tab === "trade" && activeTick && activeTick.mark_price > 0) {
      document.title = `${formatMarketPrice(activeTick.mark_price, activeMarket, isRatioMarket(activeMarket))} · ${selectedMarketId} | AstroPerp`;
      return;
    }
    document.title = titleMap[tab] ?? "AstroPerp";
  }, [tab, activeTick, activeMarket, selectedMarketId, m.titles]);

  async function handleConnect() {
    setBusy(true);
    try {
      const acc = await connectAdena("AstroPerp");
      await switchAdenaNetwork(selectedNet.chainId);
      setAccount(acc.address);
      pushToast("ok", `Connected ${acc.address.slice(0, 8)}...${acc.address.slice(-5)}`);
    } catch (e) {
      pushToast("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleFaucet() {
    if (!account) {
      pushToast("error", "Connect Adena Wallet before claiming testnet aUSDC.");
      return;
    }
    setBusy(true);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: selectedNet.ausdcRealm,
            func: "Faucet",
            args: [],
          },
        ],
        memo: "AstroPerp aUSDC Faucet",
      });
      pushToast("ok", `Claimed 10,000 aUSDC (${hash})`);
      void refreshRpcState();
    } catch (e) {
      pushToast("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="app-shell">
      <Header
        activeTab={tab}
        onSelectTab={selectTab}
        networks={networks}
        selectedNetwork={selectedNet}
        onSelectNetwork={(id) => {
          const found = networks.find((n) => n.id === id);
          if (found) {
            setSelectedNet(found);
            if (account) {
              void switchAdenaNetwork(found.chainId);
            }
          }
        }}
        account={account}
        ausdcBalance={ausdcBal}
        ugnotBalance={ugnotBal}
        telemetry={oracleTelemetry}
        busy={busy}
        density={uiPrefs.density}
        palette={uiPrefs.palette}
        onChangeDensity={(density) => setUiPrefs((p) => ({ ...p, density }))}
        onChangePalette={(palette) => setUiPrefs((p) => ({ ...p, palette }))}
        onConnect={handleConnect}
        onClaimFaucet={handleFaucet}
        onOpenOnboarding={() => setOnboardingOpen(true)}
        onOpenSearch={() => setCmdOpen(true)}
      />

      {(selectedNet.status === "partial" || Boolean(rpcRealmError)) && (
        <div className="network-banner" role="status">
          <div className="network-banner-copy">
            <AlertTriangle size={15} color="var(--warn)" style={{ flexShrink: 0 }} />
            <span>
              {selectedNet.status === "partial"
                ? `Notice: ${selectedNet.label} realms (${selectedNet.chainId}) are currently partial / pending GPAS enablement.`
                : `Realm RPC issue on ${selectedNet.label}: ${rpcRealmError}`}
            </span>
          </div>
          {selectedNet.id !== "onyx" && networks.some((n) => n.id === "onyx") && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const onyxNet = networks.find((n) => n.id === "onyx");
                if (onyxNet) {
                  setSelectedNet(onyxNet);
                  if (account) {
                    void switchAdenaNetwork(onyxNet.chainId);
                  }
                }
              }}
            >
              Switch to Onyx Testnet (Live)
            </button>
          )}
        </div>
      )}

      <Suspense fallback={<div className="page-container text-secondary" style={{ padding: 24 }}>Loading...</div>}>
        <div key={tab} className="view-frame">
          {tab === "home" && (
            <HomeView
              network={selectedNet}
              account={account}
              ugnotBalance={ugnotBal}
              ausdcBalance={ausdcBal}
              busy={busy}
              markets={markets}
              ticksByFeed={ticksByFeed}
              priceDirByFeed={priceDirByFeed}
              tickHistoryByFeed={tickHistoryByFeed}
              engineState={engineState}
              vaultState={vaultState}
              solvency={solvency}
              oracleTelemetry={oracleTelemetry}
              stats24h={stats24h}
              onLaunchTrade={handleLaunchTrade}
              onNavigate={selectTab}
              onConnect={handleConnect}
              onClaimFaucet={handleFaucet}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onOpenLegal={setLegalTab}
            />
          )}

          {tab === "trade" && (
            <>
              <MarketBar
                markets={markets}
                selectedMarketId={selectedMarketId}
                onSelectMarket={selectMarket}
                ticksByFeed={ticksByFeed}
                priceDirByFeed={priceDirByFeed}
                tickHistoryByFeed={tickHistoryByFeed}
                stats24h={stats24h}
                favorites={favorites}
                onToggleFavorite={handleToggleFavorite}
              />

              <div className="mobile-trade-tabs" role="tablist" aria-label="Mobile terminal panes">
                {(
                  [
                    { id: "chart", label: "Chart" },
                    { id: "book", label: "Book / Trades" },
                    { id: "trade", label: "Trade" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={mobileTradePane === item.id}
                    className={`chip-btn ${mobileTradePane === item.id ? "active" : ""}`}
                    onClick={() => setMobileTradePane(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <main
                className={`terminal-grid ${uiPrefs.depthCollapsed ? "is-depth-collapsed" : ""}`}
                data-mobile-pane={mobileTradePane}
              >
                <div className="terminal-main" ref={terminalMainRef}>
                  <PriceChart
                    marketID={selectedMarketId}
                    market={activeMarket}
                    vault={vaultState}
                    candles={candles}
                    tickHistory={activeTickHistory}
                    latestTick={activeTick}
                    gnotTick={ticksByFeed["GNOT/USD"]}
                    openPosition={activePos}
                    pendingOrders={pendingOrders}
                    recentTrades={recentTrades}
                    account={account}
                    flashPreview={flashPreview}
                    depthCollapsed={uiPrefs.depthCollapsed}
                    paneHeightPx={uiPrefs.chartHeightPx}
                    onToggleDepth={() =>
                      setUiPrefs((p) => ({ ...p, depthCollapsed: !p.depthCollapsed }))
                    }
                    onResolutionChange={(res) => {
                      setCandleResolution(res);
                      setCandles([]);
                    }}
                    onSelectPrice={(price) => {
                      setSuggestedPrice({ price, nonce: Date.now() });
                      pushToast("ok", `Limit trigger price set to ${formatMarketPriceNum(price, activeMarket)}`);
                    }}
                  />

                  <div
                    className={`terminal-v-resizer ${resizingChart ? "is-dragging" : ""}`}
                    role="separator"
                    aria-orientation="horizontal"
                    title="Drag to resize chart height (double-click to reset)"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleStartChartResize(e.clientY);
                    }}
                    onDoubleClick={() => setUiPrefs((p) => ({ ...p, chartHeightPx: 0 }))}
                  />

                  <PortfolioTabs
                    network={selectedNet}
                    account={account}
                    selectedMarketId={selectedMarketId}
                    onSelectMarket={selectMarket}
                    markets={markets}
                    vault={vaultState}
                    positions={positions}
                    pendingOrders={pendingOrders}
                    recentTrades={recentTrades}
                    ticksByFeed={ticksByFeed}
                    blockHeight={engineState?.block_height ?? 0}
                    blockTime={engineState?.block_time ?? Math.floor(Date.now() / 1000)}
                    minExecFeeUgnot={engineState?.min_exec_fee_ugnot ?? 1_200_000}
                    ausdcBalance={ausdcBal}
                    ugnotBalance={ugnotBal}
                    flashPresetsVersion={flashPresetsVersion}
                    onFlashPresetsChanged={() => setFlashPresetsVersion((v) => v + 1)}
                    onConnect={handleConnect}
                    onOpenOnboarding={() => setOnboardingOpen(true)}
                    onSharePnl={setShareCard}
                    onLaunchOppositeSide={(mktId, oppSide) => {
                      selectMarket(mktId);
                      setExternalSide({ side: oppSide, nonce: Date.now() });
                      setMobileTradePane("trade");
                    }}
                    onActionDone={(m) => {
                      pushToast("ok", m);
                      void refreshRpcState();
                    }}
                    onError={(err) => pushToast("error", err)}
                  />
                </div>

                {!uiPrefs.depthCollapsed && (
                  <MarketDepthPanel
                    market={activeMarket}
                    tick={activeTick}
                    tickHistory={activeTickHistory}
                    recentTrades={recentTrades}
                    onPickNotional={(usd) =>
                      setSuggestedNotionalUsd((prev) => ({ usd, nonce: (prev?.nonce ?? 0) + 1 }))
                    }
                    onCollapse={() => setUiPrefs((p) => ({ ...p, depthCollapsed: true }))}
                  />
                )}

                <OrderTicket
                  network={selectedNet}
                  account={account}
                  ausdcBalance={ausdcBal}
                  ugnotBalance={ugnotBal}
                  market={activeMarket}
                  markets={markets}
                  vault={vaultState}
                  engineState={engineState}
                  positions={positions}
                  tick={activeTick}
                  gnotTick={ticksByFeed["GNOT/USD"]}
                  minExecFeeUgnot={engineState?.min_exec_fee_ugnot ?? 1_200_000}
                  suggestedNotionalUsd={suggestedNotionalUsd}
                  suggestedPrice={suggestedPrice}
                  externalSide={externalSide}
                  externalFeeMode={externalFeeMode}
                  onConnect={handleConnect}
                  onFlashPresetSaved={() => setFlashPresetsVersion((v) => v + 1)}
                  onFlashPreviewChange={setFlashPreview}
                  onSubmitted={(m) => {
                    pushToast("ok", m);
                    void refreshRpcState();
                  }}
                  onError={(err) => pushToast("error", err)}
                />
              </main>

              {mobileTradePane !== "trade" && (
                <div className="mobile-quick-trade" role="region" aria-label="Quick mobile order launch">
                  <button
                    type="button"
                    className="mobile-qt-btn is-long"
                    onClick={() => {
                      setExternalSide({ side: "LONG", nonce: Date.now() });
                      setMobileTradePane("trade");
                    }}
                  >
                    {m.dapp.trade.quickLong}
                  </button>
                  <button
                    type="button"
                    className="mobile-qt-btn is-short"
                    onClick={() => {
                      setExternalSide({ side: "SHORT", nonce: Date.now() });
                      setMobileTradePane("trade");
                    }}
                  >
                    {m.dapp.trade.quickShort}
                  </button>
                </div>
              )}

              <TerminalStatusBar
                network={selectedNet}
                engineState={engineState}
                oracleTelemetry={oracleTelemetry}
                markets={markets}
                selectedMarketId={selectedMarketId}
                ticksByFeed={ticksByFeed}
                onSelectMarket={selectMarket}
                onOpenStatus={() => selectTab("status")}
              />
            </>
          )}

          {tab === "markets" && (
            <MarketsView
              markets={markets}
              engineState={engineState}
              ticksByFeed={ticksByFeed}
              tickHistoryByFeed={tickHistoryByFeed}
              stats24h={stats24h}
              favorites={favorites}
              onToggleFavorite={handleToggleFavorite}
              onLaunchTrade={handleLaunchTrade}
            />
          )}

          {tab === "vault" && (
            <VaultView
              network={selectedNet}
              account={account}
              ausdcBalance={ausdcBal}
              ugnotBalance={ugnotBal}
              markets={markets}
              vault={vaultState}
              engineState={engineState}
              solvency={solvency}
              lpRequests={lpRequests}
              userUnpaidClaimAusdc={userUnpaidClaimAusdc}
              minExecFeeUgnot={engineState?.min_exec_fee_ugnot ?? 1_200_000}
              blockHeight={engineState?.block_height ?? 0}
              blockTime={engineState?.block_time ?? Math.floor(Date.now() / 1000)}
              ticksByFeed={ticksByFeed}
              onActionDone={(m) => {
                pushToast("ok", m);
                void refreshRpcState();
              }}
              onError={(err) => pushToast("error", err)}
            />
          )}

          {tab === "portfolio" && (
            <PortfolioView
              network={selectedNet}
              account={account}
              watchAddress={watchAddress}
              ausdcBalance={ausdcBal}
              ugnotBalance={ugnotBal}
              markets={markets}
              positions={positions}
              pendingOrders={pendingOrders}
              recentTrades={recentTrades}
              vaultState={vaultState}
              solvency={solvency}
              ticksByFeed={ticksByFeed}
              onConnect={handleConnect}
              onSetWatchAddress={setWatchAddress}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onLaunchTrade={handleLaunchTrade}
              onNavigateVault={() => selectTab("vault")}
              onSharePnl={setShareCard}
            />
          )}

          {tab === "guide" && (
            <GuideView
              network={selectedNet}
              account={account}
              ugnotBalance={ugnotBal}
              ausdcBalance={ausdcBal}
              hasPositions={positions.length > 0}
              hasLp={(vaultState?.user_alp_balance ?? 0) > 0 || (vaultState?.user_salp_balance ?? 0) > 0}
              hasTraded={recentTrades.some((t) => Boolean(account) && t.trader === account)}
              onLaunchTrade={handleLaunchTrade}
              onNavigate={selectTab}
              onOpenOnboarding={() => setOnboardingOpen(true)}
            />
          )}

          {tab === "rewards" && (
            <RewardsView
              network={selectedNet}
              account={account}
              ausdcBalance={ausdcBal}
              markets={markets}
              positions={positions}
              recentTrades={recentTrades}
              engineState={engineState}
              vaultState={vaultState}
              onConnect={handleConnect}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onLaunchTrade={handleLaunchTrade}
              onNavigate={selectTab}
            />
          )}

          {tab === "leaderboard" && (
            <LeaderboardView
              entries={leaderboard}
              recentTrades={recentTrades}
              account={account}
              network={selectedNet}
              indexerUrl={effectiveIndexerUrl}
              indexerConnected={indexerConnected}
              vaultState={vaultState}
              onLaunchTrade={() => handleLaunchTrade()}
              onInspectWallet={(addr) => {
                setWatchAddress(addr);
                selectTab("portfolio");
              }}
            />
          )}

          {tab === "docs" && (
            <DocsView
              network={selectedNet}
              indexerUrl={effectiveIndexerUrl}
              markets={markets}
              engineState={engineState}
              vaultState={vaultState}
              initialSection={docsSection}
              onSectionChange={(sec) => selectTab("docs", sec)}
              onLaunchTrade={handleLaunchTrade}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onOpenLegal={setLegalTab}
              onNavigate={selectTab}
            />
          )}

          {(tab === "status" || tab === "solvency") && (
            <StatusView
              network={selectedNet}
              engineState={engineState}
              vaultState={vaultState}
              solvency={solvency}
              recentTrades={recentTrades}
              oracleState={oracleState}
              oracleTelemetry={oracleTelemetry}
              rpcTelemetry={rpcTelemetry}
              ticksByFeed={ticksByFeed}
              initialSection={tab === "solvency" ? "solvency" : "telemetry"}
              onSectionChange={(s) => selectTab(s === "solvency" ? "solvency" : "status")}
            />
          )}
        </div>
      </Suspense>

      <Suspense fallback={null}>
        <OnboardingModal
          open={onboardingOpen}
          onClose={() => setOnboardingOpen(false)}
          network={selectedNet}
          account={account}
          ugnotBalance={ugnotBal}
          ausdcBalance={ausdcBal}
          hasTraded={positions.length > 0 || recentTrades.some((t) => t.trader === account)}
          busy={busy}
          onConnect={handleConnect}
          onClaimFaucet={handleFaucet}
          onLaunchTrade={() => handleLaunchTrade()}
        />

        <LegalModal tab={legalTab} onSelectTab={setLegalTab} onClose={() => setLegalTab(null)} network={selectedNet} />

        <CommandPalette
          open={cmdOpen}
          onClose={() => setCmdOpen(false)}
          markets={markets}
          ticksByFeed={ticksByFeed}
          account={account}
          engineRealm={selectedNet.engineRealm}
          density={uiPrefs.density}
          palette={uiPrefs.palette}
          depthCollapsed={uiPrefs.depthCollapsed}
          onSelectMarket={(id) => handleLaunchTrade(id)}
          onNavigate={selectTab}
          onOpenOnboarding={() => setOnboardingOpen(true)}
          onConnect={handleConnect}
          onCopied={(msg) => pushToast("ok", msg)}
          onToggleDensity={() =>
            setUiPrefs((p) => ({ ...p, density: p.density === "compact" ? "comfortable" : "compact" }))
          }
          onTogglePalette={() =>
            setUiPrefs((p) => ({ ...p, palette: p.palette === "colorblind" ? "classic" : "colorblind" }))
          }
          onToggleDepth={() => setUiPrefs((p) => ({ ...p, depthCollapsed: !p.depthCollapsed }))}
          onCycleLocale={() => {
            const idx = LOCALE_OPTIONS.findIndex((o) => o.code === locale);
            const next = LOCALE_OPTIONS[(idx + 1) % LOCALE_OPTIONS.length];
            setLocale(next.code);
            pushToast("ok", `Language: ${next.nativeLabel}`);
          }}
        />

        <PnlShareModal card={shareCard} onClose={() => setShareCard(null)} />
      </Suspense>

      {(tab === "trade" || tab === "vault") && (
        <OrderTracker
          account={account}
          pendingOrders={pendingOrders}
          lpRequests={lpRequests}
          blockHeight={engineState?.block_height ?? 0}
          blockTime={engineState?.block_time ?? Math.floor(Date.now() / 1000)}
          onInspectOrders={() => selectTab("trade")}
          onInspectVault={() => selectTab("vault")}
        />
      )}

      <nav className="mobile-bottom-nav" aria-label="Mobile quick tabs">
        {(
          [
            { id: "trade", label: m.nav.trade, icon: <Activity size={16} /> },
            { id: "markets", label: m.nav.markets, icon: <BarChart3 size={16} /> },
            { id: "vault", label: m.nav.vault, icon: <Vault size={16} /> },
            { id: "portfolio", label: m.nav.portfolio, icon: <Layers size={16} /> },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-bnav-btn ${tab === item.id ? "is-active" : ""}`}
            onClick={() => selectTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`mobile-bnav-btn ${["guide", "rewards", "leaderboard", "docs", "status", "solvency"].includes(tab) ? "is-active" : ""}`}
          onClick={() => selectTab("guide")}
        >
          <Menu size={16} />
          <span>{m.nav.more}</span>
        </button>
      </nav>

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              <span>{t.text}</span>
              <button
                className="toast-close"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
    </MotionConfig>
  );
}

export default App;
