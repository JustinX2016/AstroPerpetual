import {
  Activity,
  BarChart3,
  BookOpen,
  Coins,
  Compass,
  Copy,
  FileCheck2,
  Gift,
  GraduationCap,
  Layers,
  Search,
  ShieldCheck,
  Trophy,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import { deriveMarketTick, formatMarketPrice, isRatioMarket } from "../lib/perpMath";
import type { BoltTickFrame, MarketInfo } from "../types/perp";
import { AssetBadge } from "./AssetBadge";
import type { AppTab } from "./Header";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  markets: MarketInfo[];
  ticksByFeed: Record<string, BoltTickFrame>;
  account: string;
  engineRealm: string;
  density?: "comfortable" | "compact";
  palette?: "classic" | "colorblind";
  depthCollapsed?: boolean;
  onSelectMarket: (marketId: string) => void;
  onNavigate: (tab: AppTab) => void;
  onOpenOnboarding: () => void;
  onConnect: () => void;
  onCopied: (msg: string) => void;
  onToggleDensity?: () => void;
  onTogglePalette?: () => void;
  onToggleDepth?: () => void;
  onCycleLocale?: () => void;
}

interface PaletteItem {
  id: string;
  group: "Markets" | "Pages" | "Quick Actions";
  label: string;
  hint: string;
  badge?: string;
  icon: ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  markets,
  ticksByFeed,
  account,
  engineRealm,
  density,
  palette,
  depthCollapsed,
  onSelectMarket,
  onNavigate,
  onOpenOnboarding,
  onConnect,
  onCopied,
  onToggleDensity,
  onTogglePalette,
  onToggleDepth,
  onCycleLocale,
}: CommandPaletteProps) {
  const { m } = useI18n();
  const mc = m.modals.cmd;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const id = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(id);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteItem[] = [];

    for (const m of markets) {
      const hay = `${m.market_id} ${m.feed_id} ${m.quote_feed_id ?? ""}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      const tk = deriveMarketTick(m, ticksByFeed);
      const ratio = isRatioMarket(m);
      const priceText = tk && tk.mark_price > 0 ? formatMarketPrice(tk.mark_price, m, ratio) : "—";
      out.push({
        id: `mkt-${m.market_id}`,
        group: "Markets",
        label: m.market_id,
        hint: `${priceText} · ${Math.round(m.max_leverage_bps / 10_000)}x`,
        badge: ratio ? "RATIO" : "PERP",
        icon: <AssetBadge symbol={m.market_id} size={18} />,
        run: () => {
          onSelectMarket(m.market_id);
          onClose();
        },
      });
    }

    const pages: Array<{ id: AppTab; label: string; hint: string; icon: ReactNode }> = [
      { id: "home", label: mc.pages.home.label, hint: mc.pages.home.hint, icon: <Compass size={14} /> },
      { id: "trade", label: mc.pages.trade.label, hint: mc.pages.trade.hint, icon: <Activity size={14} /> },
      { id: "markets", label: mc.pages.markets.label, hint: mc.pages.markets.hint, icon: <BarChart3 size={14} /> },
      { id: "vault", label: mc.pages.vault.label, hint: mc.pages.vault.hint, icon: <Vault size={14} /> },
      { id: "portfolio", label: mc.pages.portfolio.label, hint: mc.pages.portfolio.hint, icon: <Layers size={14} /> },
      { id: "guide", label: mc.pages.guide.label, hint: mc.pages.guide.hint, icon: <GraduationCap size={14} /> },
      { id: "rewards", label: mc.pages.rewards.label, hint: mc.pages.rewards.hint, icon: <Gift size={14} /> },
      { id: "leaderboard", label: mc.pages.leaderboard.label, hint: mc.pages.leaderboard.hint, icon: <Trophy size={14} /> },
      { id: "docs", label: mc.pages.docs.label, hint: mc.pages.docs.hint, icon: <BookOpen size={14} /> },
      { id: "status", label: mc.pages.status.label, hint: mc.pages.status.hint, icon: <ShieldCheck size={14} /> },
      { id: "solvency", label: mc.pages.solvency.label, hint: mc.pages.solvency.hint, icon: <FileCheck2 size={14} /> },
    ];

    for (const p of pages) {
      if (q && !`${p.label} ${p.hint} ${p.id}`.toLowerCase().includes(q)) continue;
      out.push({
        id: `page-${p.id}`,
        group: "Pages",
        label: p.label,
        hint: p.hint,
        icon: p.icon,
        run: () => {
          onNavigate(p.id);
          onClose();
        },
      });
    }

    const actions: PaletteItem[] = [
      {
        id: "act-onboard",
        group: "Quick Actions",
        label: mc.actOnboardLabel,
        hint: mc.actOnboardHint,
        icon: <Coins size={14} />,
        run: () => {
          onClose();
          onOpenOnboarding();
        },
      },
      ...(!account
        ? [
            {
              id: "act-connect",
              group: "Quick Actions" as const,
              label: mc.actConnectLabel,
              hint: mc.actConnectHint,
              icon: <Wallet size={14} />,
              run: () => {
                onClose();
                onConnect();
              },
            },
          ]
        : []),
      {
        id: "act-copy-realm",
        group: "Quick Actions",
        label: mc.actCopyRealmLabel,
        hint: engineRealm,
        icon: <Copy size={14} />,
        run: () => {
          void copyToClipboard(engineRealm).then((ok) => {
            if (ok) onCopied(`${mc.actCopyRealmLabel}: ${engineRealm}`);
          });
          onClose();
        },
      },
      ...(onToggleDensity
        ? [
            {
              id: "act-density",
              group: "Quick Actions" as const,
              label: mc.actToggleDensityLabel,
              hint: density === "compact" ? "Compact -> Comfortable" : "Comfortable -> Compact",
              icon: <Layers size={14} />,
              run: () => {
                onToggleDensity();
                onClose();
              },
            },
          ]
        : []),
      ...(onTogglePalette
        ? [
            {
              id: "act-palette",
              group: "Quick Actions" as const,
              label: mc.actTogglePaletteLabel,
              hint: palette === "colorblind" ? "Blue/Orange -> Emerald/Rose" : "Emerald/Rose -> Blue/Orange",
              icon: <Activity size={14} />,
              run: () => {
                onTogglePalette();
                onClose();
              },
            },
          ]
        : []),
      ...(onToggleDepth
        ? [
            {
              id: "act-depth",
              group: "Quick Actions" as const,
              label: mc.actToggleDepthLabel,
              hint: depthCollapsed ? "Collapsed -> Visible" : "Visible -> Collapsed",
              icon: <BarChart3 size={14} />,
              run: () => {
                onToggleDepth();
                onClose();
              },
            },
          ]
        : []),
      ...(onCycleLocale
        ? [
            {
              id: "act-locale",
              group: "Quick Actions" as const,
              label: mc.actCycleLocaleLabel,
              hint: "EN -> VI -> ZH -> TR",
              icon: <Compass size={14} />,
              run: () => {
                onCycleLocale();
                onClose();
              },
            },
          ]
        : []),
    ];

    for (const a of actions) {
      if (q && !`${a.label} ${a.hint}`.toLowerCase().includes(q)) continue;
      out.push(a);
    }

    return out;
  }, [
    markets,
    ticksByFeed,
    query,
    account,
    engineRealm,
    mc,
    density,
    palette,
    depthCollapsed,
    onSelectMarket,
    onNavigate,
    onOpenOnboarding,
    onConnect,
    onCopied,
    onToggleDensity,
    onTogglePalette,
    onToggleDepth,
    onCycleLocale,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex((idx) => (items.length === 0 ? 0 : Math.min(idx, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter" && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  const groups: Array<PaletteItem["group"]> = ["Markets", "Pages", "Quick Actions"];

  return (
    <div
      className="ap-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ap-modal cmd-modal">
        <div className="cmd-input-row">
          <Search size={15} color="var(--brand-tint)" />
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder={mc.placeholder}
            aria-label={mc.placeholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
          />
          <button type="button" className="btn-ghost" aria-label="Close search" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="cmd-list">
          {items.length === 0 ? (
            <div className="empty-cell" style={{ padding: 24, textAlign: "center" }}>
              {mc.emptyPrefix} "{query}".
            </div>
          ) : (
            groups.map((grp) => {
              const subset = items.filter((it) => it.group === grp);
              if (subset.length === 0) return null;
              const groupTitle =
                grp === "Markets" ? mc.grpMarkets : grp === "Pages" ? mc.grpPages : mc.grpActions;
              return (
                <div key={grp} className="cmd-group">
                  <div className="cmd-group-title">{groupTitle}</div>
                  {subset.map((item) => {
                    const idx = items.indexOf(item);
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`cmd-item ${active ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.run}
                      >
                        <span className="cmd-item-left">
                          {item.icon}
                          <strong>{item.label}</strong>
                          {item.badge && (
                            <span className={item.badge === "RATIO" ? "ratio-pill" : "v2-pill"}>{item.badge}</span>
                          )}
                        </span>
                        <span className="cmd-item-hint mono">{item.hint}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
