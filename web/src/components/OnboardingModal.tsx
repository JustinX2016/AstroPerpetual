import { ArrowRight, Check, Coins, Copy, ExternalLink, ShieldAlert, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import { formatToken6, quoteTokenSymbol } from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import type { NetworkConfig } from "../types/perp";

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  network: NetworkConfig;
  account: string;
  ugnotBalance: number;
  ausdcBalance: number;
  hasTraded: boolean;
  busy: boolean;
  onConnect: () => void;
  onClaimFaucet: () => void;
  onLaunchTrade: () => void;
}

export function OnboardingModal({
  open,
  onClose,
  network,
  account,
  ugnotBalance,
  ausdcBalance,
  hasTraded,
  busy,
  onConnect,
  onClaimFaucet,
  onLaunchTrade,
}: OnboardingModalProps) {
  const { m } = useI18n();
  const t = m.modals.onboarding;
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const hasAdena = typeof window !== "undefined" && Boolean((window as unknown as { adena?: unknown }).adena);
  const step1Done = hasAdena || Boolean(account);
  const step2Done = Boolean(account);
  const step3Done = ugnotBalance >= 1_200_000;
  const step4Done = ausdcBalance > 0 || hasTraded;
  const completedCount = [step1Done, step2Done, step3Done, step4Done].filter(Boolean).length;

  const hasFaucet = network.faucetEnabled !== false && !network.id.startsWith("mainnet");
  const isMainnet = network.id.startsWith("mainnet");
  const stableSym = quoteTokenSymbol(network);
  const safeFaucetUrl = hasFaucet ? safeHttpUrl(network.faucetUrl) : "";
  const safeMintUrl = safeHttpUrl(network.mintStableUrl);

  return (
    <div
      className="ap-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ap-modal" style={{ maxWidth: 560 }}>
        <div className="ap-modal-head">
          <div>
            <span className="stat-label">{isMainnet ? "Mainnet Wallet Setup" : t.eyebrow}</span>
            <h3 id="onboard-title" style={{ margin: "2px 0 0", fontSize: 16 }}>
              {t.titlePrefix} {network.label}
            </h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="v2-pill cow mono">{completedCount}/4 {t.readySuffix}</span>
            <button type="button" className="btn-ghost" aria-label="Close onboarding modal" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="ap-modal-body">
          <div className={`onboard-step ${step1Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step1Done ? <Check size={13} /> : "01"}</div>
            <div className="onboard-step-copy">
              <strong>{t.step1Title}</strong>
              <span className="text-secondary">
                {hasAdena ? t.step1Detected : t.step1Missing}
              </span>
            </div>
            <a
              className="btn btn-sm"
              href="https://www.adena.app/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: "none" }}
            >
              <span>{hasAdena ? t.step1BtnHave : t.step1BtnInstall}</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div className={`onboard-step ${step2Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step2Done ? <Check size={13} /> : "02"}</div>
            <div className="onboard-step-copy">
              <strong>{t.step2TitlePrefix} {network.chainId}</strong>
              <span className="text-secondary mono">
                {account ? `${account.slice(0, 11)}...${account.slice(-6)}` : `Chain ID: ${network.chainId}`}
              </span>
            </div>
            {account ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  const ok = await copyToClipboard(account);
                  if (!ok) return;
                  setCopiedAddr(true);
                  if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                  copyTimerRef.current = setTimeout(() => setCopiedAddr(false), 1600);
                }}
              >
                {copiedAddr ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedAddr ? m.modals.pnlShare.copied : "Copy"}</span>
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={onConnect}>
                <Wallet size={12} />
                <span>{t.step2ConnectBtn}</span>
              </button>
            )}
          </div>

          <div className={`onboard-step ${step3Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step3Done ? <Check size={13} /> : "03"}</div>
            <div className="onboard-step-copy">
              <strong>{isMainnet ? "Fund Mainnet GNOT for Gas & Keeper Bounty" : t.step3Title}</strong>
              <span className="text-secondary">
                <span className="mono">{formatToken6(ugnotBalance)} GNOT</span> · 1.20 GNOT keeper bounty
              </span>
            </div>
            {safeFaucetUrl ? (
              <a
                className="btn btn-sm"
                href={safeFaucetUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none" }}
              >
                <span>{t.step3Btn}</span>
                <ExternalLink size={12} />
              </a>
            ) : !hasFaucet ? (
              <span className="v2-pill">Fund GNOT directly</span>
            ) : (
              <span className="v2-pill">Local gnodev</span>
            )}
          </div>

          <div className={`onboard-step ${step4Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step4Done ? <Check size={13} /> : "04"}</div>
            <div className="onboard-step-copy">
              <strong>{hasFaucet ? t.step4Title : `Mint ${stableSym} Collateral`}</strong>
              <span className="text-secondary">
                <span className="mono">{formatToken6(ausdcBalance)} {stableSym}</span> ·{" "}
                {hasFaucet
                  ? "Zero-KYC Testnet Collateral"
                  : safeMintUrl
                    ? `CDP-backed Astro aUSD (${stableSym}) on ${network.chainId}`
                    : "Mainnet collateral (no public faucet)"}
              </span>
            </div>
            {hasFaucet ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!account || busy}
                onClick={onClaimFaucet}
                title={!account ? t.step2ConnectBtn : t.step4Btn}
              >
                <Coins size={12} />
                <span>{t.step4Btn}</span>
              </button>
            ) : safeMintUrl ? (
              <a
                className="btn btn-primary btn-sm"
                href={safeMintUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none" }}
              >
                <span>Mint {stableSym}</span>
                <ExternalLink size={12} />
              </a>
            ) : (
              <span className="v2-pill">Bridge / Swap</span>
            )}
          </div>
        </div>

        <div className="ap-modal-foot">
          <span className="v2-pill" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <ShieldAlert size={11} color="var(--warn)" />
            {isMainnet ? "Gno.land Mainnet (gnoland-1) · Non-custodial" : t.footPill}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onLaunchTrade();
            }}
          >
            <span>{t.launchBtn}</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
