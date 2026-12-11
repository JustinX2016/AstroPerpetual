import { Check, Copy, Download, Eye, EyeOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import { formatUsd8 } from "../lib/perpMath";
import type { FeeMode, Side } from "../types/perp";
import { AstroLogo } from "./AssetBadge";

export interface PnlCardData {
  marketId: string;
  side: Side;
  isRatio: boolean;
  entryPriceFormatted: string;
  markOrExitPriceFormatted: string;
  priceLabel: "Mark Price" | "Exit Price";
  pnlUsd8: number;
  roiPct: number | null;
  leverageLabel: string;
  sizeUsd8: number;
  feeMode?: FeeMode;
  rebateUsd8?: number;
  isClosed: boolean;
  chainId: string;
  timestampSec?: number;
}

interface PnlShareModalProps {
  card: PnlCardData | null;
  onClose: () => void;
}

export function PnlShareModal({ card, onClose }: PnlShareModalProps) {
  const { m } = useI18n();
  const pt = m.modals.pnlShare;
  const [showDollar, setShowDollar] = useState(true);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!card) return;
    setCopied(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, onClose]);

  if (!card) return null;

  const isWin = card.pnlUsd8 >= 0;
  const signedUsd = `${isWin ? "+" : ""}${formatUsd8(card.pnlUsd8)}`;
  const heroMetric =
    card.roiPct !== null ? `${card.roiPct >= 0 ? "+" : ""}${card.roiPct.toFixed(2)}%` : signedUsd;

  function handleDownloadPng() {
    if (!card) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1120;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#06070b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cobalt = ctx.createRadialGradient(840, 160, 20, 840, 160, 560);
    cobalt.addColorStop(0, "rgba(8, 71, 247, 0.34)");
    cobalt.addColorStop(1, "rgba(6, 7, 11, 0)");
    ctx.fillStyle = cobalt;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const statusGlow = ctx.createRadialGradient(240, 390, 20, 240, 390, 420);
    statusGlow.addColorStop(0, isWin ? "rgba(16, 185, 129, 0.16)" : "rgba(239, 68, 68, 0.16)");
    statusGlow.addColorStop(1, "rgba(6, 7, 11, 0)");
    ctx.fillStyle = statusGlow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(59, 130, 246, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(36, 36, canvas.width - 72, canvas.height - 72, 22);
    ctx.stroke();

    ctx.fillStyle = "#f4f6fb";
    ctx.font = "700 28px Plus Jakarta Sans, Inter, sans-serif";
    ctx.fillText("AstroPerp", 84, 108);

    ctx.fillStyle = "#60a5fa";
    ctx.font = "600 15px JetBrains Mono, monospace";
    ctx.fillText(`ENGINE V2 · ${card.chainId.toUpperCase()}`, 84, 136);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 46px Plus Jakarta Sans, Inter, sans-serif";
    ctx.fillText(card.marketId, 84, 214);

    ctx.fillStyle = card.side === "LONG" ? "#34d399" : "#f87171";
    ctx.font = "700 20px JetBrains Mono, monospace";
    const metaTags = `${card.side} · ${card.leverageLabel}${card.isRatio ? " · RATIO PERP" : ""}${
      card.feeMode === "PNL_SHARE" ? " · PNL-SHARE" : ""
    }`;
    ctx.fillText(metaTags, 84, 248);

    ctx.fillStyle = isWin ? "#34d399" : "#f87171";
    ctx.font = "800 84px JetBrains Mono, monospace";
    ctx.fillText(heroMetric, 84, 362);

    if (showDollar && card.roiPct !== null) {
      ctx.fillStyle = "#dce6f7";
      ctx.font = "600 28px JetBrains Mono, monospace";
      ctx.fillText(`${signedUsd} ${card.isClosed ? "Realized" : "Unrealized"} PnL`, 84, 410);
    }

    const stats = [
      { label: "ENTRY PRICE", value: card.entryPriceFormatted },
      { label: card.priceLabel.toUpperCase(), value: card.markOrExitPriceFormatted },
      { label: "POSITION SIZE", value: formatUsd8(card.sizeUsd8) },
      {
        label: card.rebateUsd8 && card.rebateUsd8 > 0 ? "REBATE EARNED" : "SETTLEMENT",
        value: card.rebateUsd8 && card.rebateUsd8 > 0 ? `+${formatUsd8(card.rebateUsd8)}` : "AstroOracle v2",
      },
    ];

    stats.forEach((st, idx) => {
      const x = 84 + idx * 244;
      ctx.fillStyle = "#8a9ab8";
      ctx.font = "600 13px Inter, sans-serif";
      ctx.fillText(st.label, x, 488);
      ctx.fillStyle = "#f4f6fb";
      ctx.font = "600 21px JetBrains Mono, monospace";
      ctx.fillText(st.value, x, 520);
    });

    const link = document.createElement("a");
    link.download = `astroperp-${card.marketId.toLowerCase()}-pnl.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  async function handleCopySummary() {
    if (!card) return;
    const lines = [
      `AstroPerp Engine v2 (${card.chainId}) — ${card.marketId} ${card.side} ${card.leverageLabel}`,
      `${card.isClosed ? "Realized" : "Unrealized"}: ${heroMetric}${showDollar && card.roiPct !== null ? ` (${signedUsd})` : ""}`,
      `Entry: ${card.entryPriceFormatted} | ${card.priceLabel}: ${card.markOrExitPriceFormatted} | Size: ${formatUsd8(card.sizeUsd8)}`,
    ];
    const ok = await copyToClipboard(lines.join("\n"));
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className="ap-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pnl-share-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ap-modal" style={{ maxWidth: 600 }}>
        <div className="ap-modal-head">
          <div>
            <span className="stat-label">{pt.eyebrow}</span>
            <h3 id="pnl-share-title" style={{ margin: "2px 0 0", fontSize: 16 }}>
              {pt.titlePrefix}: {card.marketId}
            </h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setShowDollar((v) => !v)}
              title="Toggle exact USD PnL visibility"
            >
              {showDollar ? <Eye size={13} /> : <EyeOff size={13} />}
              <span style={{ marginLeft: 4 }}>{showDollar ? pt.hideUsd : pt.showUsd}</span>
            </button>
            <button type="button" className="btn-ghost" aria-label="Close share modal" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="ap-modal-body">
          <div className={`pnl-card-preview ${isWin ? "is-win" : "is-loss"}`}>
            <div className="pnl-card-top">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AstroLogo size={18} />
                <strong>AstroPerp</strong>
                <span className="brand-tag is-v2">V2</span>
              </div>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                ENGINE V2 · {card.chainId.toUpperCase()}
              </span>
            </div>

            <div className="pnl-card-pair">
              <strong style={{ fontSize: 22 }}>{card.marketId}</strong>
              <span className={`badge-soft ${card.side === "LONG" ? "badge-long" : "badge-short"}`}>
                {card.side} · {card.leverageLabel}
              </span>
              {card.isRatio && <span className="ratio-pill">RATIO</span>}
              {card.feeMode === "PNL_SHARE" && <span className="v2-pill pnl">PnL-SHARE</span>}
            </div>

            <div className={`pnl-card-hero mono ${isWin ? "pos-long" : "pos-short"}`}>
              <div>{heroMetric}</div>
              {showDollar && card.roiPct !== null && (
                <div className="pnl-card-usd">
                  {signedUsd} {card.isClosed ? "Realized" : "Unrealized"}
                </div>
              )}
            </div>

            <div className="pnl-card-meta">
              <div>
                <span className="stat-label">{pt.entryLabel}</span>
                <span className="mono">{card.entryPriceFormatted}</span>
              </div>
              <div>
                <span className="stat-label">
                  {card.priceLabel === "Exit Price" ? pt.exitPriceLabel : pt.markPriceLabel}
                </span>
                <span className="mono">{card.markOrExitPriceFormatted}</span>
              </div>
              <div>
                <span className="stat-label">{pt.sizeLabel}</span>
                <span className="mono">{formatUsd8(card.sizeUsd8)}</span>
              </div>
              {card.rebateUsd8 && card.rebateUsd8 > 0 ? (
                <div>
                  <span className="stat-label">{pt.rebateLabel}</span>
                  <span className="mono pos-long">+{formatUsd8(card.rebateUsd8)}</span>
                </div>
              ) : (
                <div>
                  <span className="stat-label">{pt.oracleLabel}</span>
                  <span className="mono">AstroOracle v2</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="ap-modal-foot">
          <button type="button" className="btn" onClick={handleCopySummary}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? pt.copied : pt.copySummary}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
            <Download size={13} />
            <span>{pt.downloadPng}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
