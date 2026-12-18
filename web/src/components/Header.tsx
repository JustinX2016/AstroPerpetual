import {
  Activity,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Coins,
  Compass,
  FileCheck2,
  Gift,
  Globe,
  GraduationCap,
  Layers,
  Menu,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";
import { LOCALE_OPTIONS } from "../lib/locales/types";
import { quoteTokenSymbol } from "../lib/perpMath";
import type { UiDensity, UiPalette } from "../lib/uiPrefs";
import { safeHttpUrl } from "../lib/url";
import type { NetworkConfig, OracleTelemetry } from "../types/perp";
import { AnimatedTabs, type AnimatedTabItem } from "./animate-ui";
import { AstroLogo } from "./AssetBadge";

export type AppTab =
  | "home"
  | "trade"
  | "markets"
  | "vault"
  | "portfolio"
  | "guide"
  | "rewards"
  | "leaderboard"
  | "docs"
  | "status"
  | "solvency";

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  networks: NetworkConfig[];
  selectedNetwork: NetworkConfig;
  onSelectNetwork: (id: string) => void;
  account: string;
  ausdcBalance: number;
  ugnotBalance: number;
  telemetry: OracleTelemetry;
  busy: boolean;
  density?: UiDensity;
  palette?: UiPalette;
  onChangeDensity?: (d: UiDensity) => void;
  onChangePalette?: (p: UiPalette) => void;
  onConnect: () => void;
  onClaimFaucet: () => void;
  onOpenOnboarding: () => void;
  onOpenSearch: () => void;
}

export function Header({
  activeTab,
  onSelectTab,
  networks,
  selectedNetwork,
  onSelectNetwork,
  account,
  ausdcBalance,
  ugnotBalance,
  telemetry,
  busy,
  density = "comfortable",
  palette = "classic",
  onChangeDensity,
  onChangePalette,
  onConnect,
  onClaimFaucet,
  onOpenOnboarding,
  onOpenSearch,
}: HeaderProps) {
  const { locale, setLocale, m } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);
  const displayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen && !langOpen && !displayOpen && !mobileOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreOpen && moreRef.current && !moreRef.current.contains(target)) {
        setMoreOpen(false);
      }
      if (langOpen && langRef.current && !langRef.current.contains(target)) {
        setLangOpen(false);
      }
      if (displayOpen && displayRef.current && !displayRef.current.contains(target)) {
        setDisplayOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setLangOpen(false);
        setDisplayOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen, langOpen, displayOpen, mobileOpen]);

  const navItems: AnimatedTabItem<AppTab>[] = [
    { id: "home", label: m.nav.overview, icon: <Compass size={13} /> },
    { id: "trade", label: m.nav.trade, icon: <Activity size={13} /> },
    { id: "markets", label: m.nav.markets, icon: <BarChart3 size={13} /> },
    { id: "vault", label: m.nav.vault, icon: <Vault size={13} /> },
    { id: "portfolio", label: m.nav.portfolio, icon: <Layers size={13} /> },
    { id: "guide", label: m.nav.guide, icon: <GraduationCap size={13} /> },
  ];

  const moreItems: Array<{ id: AppTab; label: string; desc: string; icon: ReactNode }> = [
    { id: "rewards", label: m.nav.moreItems.rewards.label, desc: m.nav.moreItems.rewards.desc, icon: <Gift size={13} /> },
    { id: "leaderboard", label: m.nav.moreItems.leaderboard.label, desc: m.nav.moreItems.leaderboard.desc, icon: <Trophy size={13} /> },
    { id: "docs", label: m.nav.moreItems.docs.label, desc: m.nav.moreItems.docs.desc, icon: <BookOpen size={13} /> },
    { id: "status", label: m.nav.moreItems.status.label, desc: m.nav.moreItems.status.desc, icon: <ShieldCheck size={13} /> },
    { id: "solvency", label: m.nav.moreItems.solvency.label, desc: m.nav.moreItems.solvency.desc, icon: <FileCheck2 size={13} /> },
  ];

  function shortNetLabel(net: NetworkConfig): string {
    if (net.id === "mainnet") {
      return net.quoteSymbol && net.quoteSymbol !== "aUSDC"
        ? `${m.nav.netLabels.mainnet ?? "Mainnet"} (${net.quoteSymbol})`
        : (m.nav.netLabels.mainnet ?? "Mainnet");
    }
    if (net.id === "onyx") return m.nav.netLabels.onyx;
    if (net.id === "onyx-v2") return m.nav.netLabels.onyxV2 ?? "Onyx v2";
    if (net.id === "onyx-v1") return m.nav.netLabels.onyxV1;
    if (net.id === "local") return m.nav.netLabels.local;
    return net.label;
  }

  const stableSym = quoteTokenSymbol(selectedNetwork);
  const safeMintUrl = safeHttpUrl(selectedNetwork.mintStableUrl);
  const shortAddr = account ? `${account.slice(0, 7)}...${account.slice(-4)}` : m.nav.connectAdena;
  const activeMoreItem = moreItems.find((item) => item.id === activeTab);
  const currentLangOpt = LOCALE_OPTIONS.find((opt) => opt.code === locale) ?? LOCALE_OPTIONS[0];

  const dotClass =
    telemetry.transport === "sse"
      ? "is-live"
      : telemetry.transport === "poll-bolt" || telemetry.transport === "poll-pull" || telemetry.transport === "connecting"
        ? "is-poll"
        : "is-off";

  const streamLabel =
    telemetry.transport === "sse"
      ? "SSE"
      : telemetry.transport === "poll-bolt"
        ? "BOLT"
        : telemetry.transport === "poll-pull"
          ? "PULL"
          : telemetry.transport === "connecting"
            ? "SYNC"
            : "OFFLINE";

  const latencyLabel = telemetry.lastRttMs !== null ? `${telemetry.lastRttMs}ms` : "—";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="brand"
          onClick={() => onSelectTab("home")}
          aria-label="AstroPerp Overview"
        >
          <AstroLogo size={17} />
          <span>AstroPerp</span>
          <span className={`brand-tag ${selectedNetwork.id.startsWith("mainnet") || selectedNetwork.id === "onyx" || selectedNetwork.id === "onyx-v2" ? "is-v2" : ""}`}>
            {selectedNetwork.id === "onyx-v2" ? "v2" : selectedNetwork.id === "onyx-v1" ? "v1" : selectedNetwork.id === "local" ? "DEV" : "v3.1"}
          </span>
        </button>

        <AnimatedTabs
          items={navItems}
          value={activeTab}
          onChange={onSelectTab}
          layoutId="topbar-nav-glider"
          variant="nav"
          ariaLabel="Primary navigation"
        />

        <div className="more-nav-wrap" ref={moreRef}>
          <button
            type="button"
            className={`more-nav-btn ${activeMoreItem ? "is-active" : ""}`}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            onClick={() => {
              setLangOpen(false);
              setMoreOpen((v) => !v);
            }}
          >
            <span>{activeMoreItem ? activeMoreItem.label : m.nav.more}</span>
            <ChevronDown size={12} style={{ transform: moreOpen ? "rotate(180deg)" : "none", transition: "transform 150ms ease" }} />
          </button>

          {moreOpen && (
            <div className="more-nav-menu" role="menu">
              {moreItems.map((item) => {
                const isCur = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={`more-nav-item ${isCur ? "is-active" : ""}`}
                    onClick={() => {
                      setMoreOpen(false);
                      onSelectTab(item.id);
                    }}
                  >
                    <span className="more-nav-icon">{item.icon}</span>
                    <span className="more-nav-copy">
                      <strong>{item.label}</strong>
                      <span>{item.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="topbar-actions">
        <div className="lang-nav-wrap" ref={langRef}>
          <button
            type="button"
            className={`lang-nav-btn ${langOpen ? "is-active" : ""}`}
            aria-expanded={langOpen}
            aria-haspopup="menu"
            aria-label={m.nav.langLabel}
            title={m.nav.langLabel}
            onClick={() => {
              setMoreOpen(false);
              setLangOpen((v) => !v);
            }}
          >
            <Globe size={13} />
            <span className="mono">{currentLangOpt.short}</span>
            <ChevronDown size={11} style={{ transform: langOpen ? "rotate(180deg)" : "none", transition: "transform 150ms ease" }} />
          </button>

          {langOpen && (
            <div className="lang-nav-menu" role="menu" aria-label={m.nav.langLabel}>
              {LOCALE_OPTIONS.map((opt) => {
                const active = opt.code === locale;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`lang-nav-item ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setLocale(opt.code);
                      setLangOpen(false);
                    }}
                  >
                    <span className="lang-nav-code mono">{opt.short}</span>
                    <span className="lang-nav-names">
                      <strong>{opt.nativeLabel}</strong>
                      <span>{opt.nameEn}</span>
                    </span>
                    {active && <Check size={12} color="#34d399" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          className="cmd-trigger"
          onClick={onOpenSearch}
          title={`${m.nav.searchAria} (Ctrl+K)`}
          aria-label={m.nav.searchAria}
        >
          <Search size={12} />
          <kbd className="mono">{m.nav.searchHint}</kbd>
        </button>

        {(onChangeDensity || onChangePalette) && (
          <div className="display-pop-wrap" ref={displayRef}>
            <button
              type="button"
              className={`lang-nav-btn ${displayOpen ? "is-active" : ""}`}
              aria-expanded={displayOpen}
              aria-label={m.nav.displaySettings}
              title={m.nav.displaySettings}
              onClick={() => {
                setMoreOpen(false);
                setLangOpen(false);
                setDisplayOpen((v) => !v);
              }}
            >
              <SlidersHorizontal size={13} />
            </button>
            {displayOpen && (
              <div className="display-popover" role="dialog" aria-label={m.nav.displaySettings}>
                {onChangeDensity && (
                  <div className="display-pop-group">
                    <span className="display-pop-label">{m.nav.densityLabel}</span>
                    <div className="display-pop-row">
                      <button
                        type="button"
                        className={`display-pop-opt ${density === "comfortable" ? "active" : ""}`}
                        onClick={() => onChangeDensity("comfortable")}
                      >
                        {m.nav.densityComfort}
                      </button>
                      <button
                        type="button"
                        className={`display-pop-opt ${density === "compact" ? "active" : ""}`}
                        onClick={() => onChangeDensity("compact")}
                      >
                        {m.nav.densityCompact}
                      </button>
                    </div>
                  </div>
                )}
                {onChangePalette && (
                  <div className="display-pop-group">
                    <span className="display-pop-label">{m.nav.paletteLabel}</span>
                    <div className="display-pop-row">
                      <button
                        type="button"
                        className={`display-pop-opt ${palette === "classic" ? "active" : ""}`}
                        onClick={() => onChangePalette("classic")}
                      >
                        {m.nav.paletteClassic}
                      </button>
                      <button
                        type="button"
                        className={`display-pop-opt ${palette === "colorblind" ? "active" : ""}`}
                        onClick={() => onChangePalette("colorblind")}
                      >
                        {m.nav.paletteColorblind}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="net-select-wrap">
          <span
            className={`live-dot net-status-dot ${dotClass}`}
            title={`${streamLabel} · ${latencyLabel}`}
            onClick={() => onSelectTab("status")}
            style={{ cursor: "pointer" }}
          />
          <select
            aria-label={m.nav.selectNetwork}
            className="select-compact"
            value={selectedNetwork.id}
            onChange={(e) => onSelectNetwork(e.target.value)}
          >
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {shortNetLabel(n)}
              </option>
            ))}
          </select>
        </div>

        {selectedNetwork.faucetEnabled !== false && !selectedNetwork.id.startsWith("mainnet") ? (
          <button
            className="btn topbar-mint-btn"
            disabled={busy}
            onClick={() => {
              if (account && ugnotBalance >= 100_000) {
                onClaimFaucet();
              } else {
                onOpenOnboarding();
              }
            }}
            title={account && ugnotBalance >= 100_000 ? m.nav.faucetTitleReady : m.nav.faucetTitleOnboard}
          >
            <Coins size={13} />
            <span>{m.nav.faucetBtn}</span>
          </button>
        ) : safeMintUrl ? (
          <a
            className="btn topbar-mint-btn"
            href={safeMintUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: "none" }}
            title={`${m.nav.mintPrefix} ${stableSym} via Astro aUSD CDP`}
          >
            <Coins size={13} />
            <span>{m.nav.mintPrefix} {stableSym}</span>
          </a>
        ) : null}

        <button className={`btn-wallet ${account ? "" : "is-connect"}`} disabled={busy} onClick={onConnect}>
          {account && <span className="live-dot is-live" />}
          {!account && <Wallet size={13} />}
          <span className="mono">{shortAddr}</span>
          {account && (
            <span className="mono wallet-bal-chip">
              {(ausdcBalance / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} {stableSym}
            </span>
          )}
        </button>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((v) => !v)}
        >
          {mobileOpen ? <X size={16} /> : <Menu size={16} />}
        </button>
      </div>

      {mobileOpen && (
        <nav className="mobile-nav-drawer" aria-label="Mobile navigation">
          {[...navItems, ...moreItems].map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`mobile-nav-item ${active ? "is-active" : ""}`}
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileOpen(false);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
          {selectedNetwork.faucetEnabled !== false && !selectedNetwork.id.startsWith("mainnet") ? (
            <button
              type="button"
              className="mobile-nav-item"
              disabled={busy}
              onClick={() => {
                setMobileOpen(false);
                if (account && ugnotBalance >= 100_000) {
                  onClaimFaucet();
                } else {
                  onOpenOnboarding();
                }
              }}
            >
              <Coins size={14} />
              <span>{m.nav.faucetBtn}</span>
            </button>
          ) : safeMintUrl ? (
            <a
              className="mobile-nav-item"
              href={safeMintUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: "none" }}
              onClick={() => setMobileOpen(false)}
            >
              <Coins size={14} />
              <span>{m.nav.mintPrefix} {stableSym}</span>
            </a>
          ) : null}
        </nav>
      )}
    </header>
  );
}
