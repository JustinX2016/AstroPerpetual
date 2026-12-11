import { ArrowRight, Check, Coins, Copy, ExternalLink, ShieldAlert, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { formatToken6 } from "../lib/perpMath";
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
  const step3Done = ugnotBalance >= 100_000;
  const step4Done = ausdcBalance > 0 || hasTraded;
  const completedCount = [step1Done, step2Done, step3Done, step4Done].filter(Boolean).length;

  const safeFaucetUrl = safeHttpUrl(network.faucetUrl);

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
            <span className="stat-label">Testnet Onboarding Checklist</span>
            <h3 id="onboard-title" style={{ margin: "2px 0 0", fontSize: 16 }}>
              Get Started on {network.label}
            </h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="v2-pill cow mono">{completedCount}/4 Ready</span>
            <button type="button" className="btn-ghost" aria-label="Close onboarding modal" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="ap-modal-body">
          <div className={`onboard-step ${step1Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step1Done ? <Check size={13} /> : "01"}</div>
            <div className="onboard-step-copy">
              <strong>Install Adena Wallet</strong>
              <span className="text-secondary">
                {hasAdena
                  ? "Adena browser extension detected."
                  : "Install the Gno.land Adena browser extension to sign Onyx commit-reveal transactions."}
              </span>
            </div>
            <a
              className="btn btn-sm"
              href="https://www.adena.app/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: "none" }}
            >
              <span>{hasAdena ? "Website" : "Install Adena"}</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div className={`onboard-step ${step2Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step2Done ? <Check size={13} /> : "02"}</div>
            <div className="onboard-step-copy">
              <strong>Connect Wallet &amp; Switch to {network.chainId}</strong>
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
                <span>{copiedAddr ? "Copied" : "Copy"}</span>
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={onConnect}>
                <Wallet size={12} />
                <span>Connect Adena</span>
              </button>
            )}
          </div>

          <div className={`onboard-step ${step3Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step3Done ? <Check size={13} /> : "03"}</div>
            <div className="onboard-step-copy">
              <strong>Fund Testnet GNOT for Gas &amp; Keeper Bounty</strong>
              <span className="text-secondary">
                Live balance: <span className="mono">{formatToken6(ugnotBalance)} GNOT</span> · Each commit reserves{" "}
                <span className="mono">0.10 GNOT</span> keeper bounty.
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
                <span>GNOT Faucet</span>
                <ExternalLink size={12} />
              </a>
            ) : (
              <span className="v2-pill">Local gnodev</span>
            )}
          </div>

          <div className={`onboard-step ${step4Done ? "is-done" : ""}`}>
            <div className="onboard-step-num mono">{step4Done ? <Check size={13} /> : "04"}</div>
            <div className="onboard-step-copy">
              <strong>Claim 10,000 aUSDC Testnet Margin</strong>
              <span className="text-secondary">
                Live balance: <span className="mono">{formatToken6(ausdcBalance)} aUSDC</span> · Zero-KYC collateral for
                all 7 perpetuals or ALP Vault tranches.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!account || busy}
              onClick={onClaimFaucet}
              title={!account ? "Connect Adena first" : "Mint 10,000 testnet aUSDC"}
            >
              <Coins size={12} />
              <span>Claim +10k aUSDC</span>
            </button>
          </div>
        </div>

        <div className="ap-modal-foot">
          <span className="v2-pill" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <ShieldAlert size={11} color="var(--warn)" />
            Onyx Testnet · Non-monetary tokens
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onLaunchTrade();
            }}
          >
            <span>Launch Terminal</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
