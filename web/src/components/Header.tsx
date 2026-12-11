import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronDown,
  Coins,
  Compass,
  FileCheck2,
  Gift,
  Layers,
  Search,
  ShieldCheck,
  Trophy,
  Vault,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { NetworkConfig, OracleTelemetry } from "../types/perp";
import { AnimatedTabs, type AnimatedTabItem } from "./animate-ui";
import { AstroLogo } from "./AssetBadge";

export type AppTab =
  | "home"
  | "trade"
  | "markets"
  | "vault"
  | "portfolio"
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
  onConnect: () => void;
  onClaimFaucet: () => void;
  onOpenOnboarding: () => void;
  onOpenSearch: () => void;
}

const NAV_ITEMS: AnimatedTabItem<AppTab>[] = [
  { id: "home", label: "Overview", icon: <Compass size={13} /> },
  { id: "trade", label: "Trade", icon: <Activity size={13} /> },
  { id: "markets", label: "Markets", icon: <BarChart3 size={13} /> },
  { id: "vault", label: "Vault", icon: <Vault size={13} /> },
  { id: "portfolio", label: "Portfolio", icon: <Layers size={13} /> },
];

const MORE_ITEMS: Array<{ id: AppTab; label: string; desc: string; icon: ReactNode }> = [
  { id: "rewards", label: "Rewards & Quests", desc: "Skew Rebate Pool, CoW batches & Onyx checklist", icon: <Gift size={13} /> },
  { id: "leaderboard", label: "Leaderboard", desc: "Indexed trader volume & realized PnL", icon: <Trophy size={13} /> },
  { id: "docs", label: "Docs & Specs", desc: "Litepaper, fee matrix, gnokey & Indexer API", icon: <BookOpen size={13} /> },
  { id: "status", label: "Status & Oracle", desc: "Bolt SSE speed, RPC health & Engine v2 stats", icon: <ShieldCheck size={13} /> },
  { id: "solvency", label: "Proof of Solvency", desc: "ASTRO_POR_V1 balance sheet & Ed25519 signers", icon: <FileCheck2 size={13} /> },
];

function shortNetLabel(net: NetworkConfig): string {
  if (net.id === "onyx") return "Onyx v2";
  if (net.id === "onyx-v1") return "Onyx v1";
  if (net.id === "local") return "Local Dev";
  return net.label;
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
  onConnect,
  onClaimFaucet,
  onOpenOnboarding,
  onOpenSearch,
}: HeaderProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  const shortAddr = account ? `${account.slice(0, 7)}...${account.slice(-4)}` : "Connect Adena";
  const activeMoreItem = MORE_ITEMS.find((m) => m.id === activeTab);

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
          <span className={`brand-tag ${selectedNetwork.id === "onyx" ? "is-v2" : ""}`}>
            {selectedNetwork.id === "onyx" ? "v2" : selectedNetwork.id === "onyx-v1" ? "v1" : "DEV"}
          </span>
        </button>

        <AnimatedTabs
          items={NAV_ITEMS}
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
            onClick={() => setMoreOpen((v) => !v)}
          >
            <span>{activeMoreItem ? activeMoreItem.label : "More"}</span>
            <ChevronDown size={12} style={{ transform: moreOpen ? "rotate(180deg)" : "none", transition: "transform 150ms ease" }} />
          </button>

          {moreOpen && (
            <div className="more-nav-menu" role="menu">
              {MORE_ITEMS.map((item) => {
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
        <button
          type="button"
          className="cmd-trigger"
          onClick={onOpenSearch}
          title="Quick navigation & market search (Ctrl+K)"
          aria-label="Open quick navigation"
        >
          <Search size={12} />
          <kbd className="mono">Ctrl K</kbd>
        </button>

        <button
          className="telemetry-pill"
          onClick={() => onSelectTab("status")}
          title="Live AstroOracle feed transport & RPC diagnostics"
        >
          <span className={`live-dot ${dotClass}`} />
          <span>{streamLabel}</span>
          <span style={{ color: "var(--text-muted)" }}>·</span>
          <span style={{ color: "var(--text-primary)" }}>{latencyLabel}</span>
        </button>

        <select
          aria-label="Select network"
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

        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            if (account && ugnotBalance >= 100_000) {
              onClaimFaucet();
            } else {
              onOpenOnboarding();
            }
          }}
          title={
            account && ugnotBalance >= 100_000
              ? "Claim 10,000 testnet aUSDC"
              : "Open Onyx Testnet setup checklist & faucet guide"
          }
        >
          <Coins size={13} />
          <span>+10k aUSDC</span>
        </button>

        <button className={`btn-wallet ${account ? "" : "is-connect"}`} disabled={busy} onClick={onConnect}>
          {account && <span className="live-dot is-live" />}
          {!account && <Wallet size={13} />}
          <span className="mono">{shortAddr}</span>
          {account && (
            <span className="mono wallet-bal-chip">
              {(ausdcBalance / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} aUSDC
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
