import { ExternalLink, FileText, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useEffect } from "react";
import { useI18n } from "../lib/i18n";
import { safeHttpUrl } from "../lib/url";
import type { NetworkConfig } from "../types/perp";

export type LegalTab = "terms" | "risk" | "security";

interface LegalModalProps {
  tab: LegalTab | null;
  onSelectTab: (tab: LegalTab) => void;
  onClose: () => void;
  network: NetworkConfig;
}

export function LegalModal({ tab, onSelectTab, onClose, network }: LegalModalProps) {
  const { m } = useI18n();
  const lt = m.modals.legal;

  useEffect(() => {
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, onClose]);

  if (!tab) return null;

  const gnowebBase = network.gnowebUrl.trim().replace(/\/+$/, "");
  const stripDomain = (p: string) => `/${p.replace(/^gno\.land\//, "")}`;
  const engineGnowebUrl = safeHttpUrl(`${gnowebBase}${stripDomain(network.engineRealm)}`);
  const vaultGnowebUrl = safeHttpUrl(`${gnowebBase}${stripDomain(network.vaultRealm)}`);

  return (
    <div
      className="ap-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ap-modal" style={{ maxWidth: 620 }}>
        <div className="ap-modal-head">
          <div>
            <span className="stat-label">{lt.eyebrow}</span>
            <h3 id="legal-modal-title" style={{ margin: "2px 0 0", fontSize: 16 }}>
              {lt.title}
            </h3>
          </div>
          <button type="button" className="btn-ghost" aria-label="Close legal modal" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: "10px 18px 0", display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`chip-btn ${tab === "terms" ? "active" : ""}`}
            onClick={() => onSelectTab("terms")}
          >
            <FileText size={11} style={{ marginRight: 4 }} />
            {lt.tabTerms}
          </button>
          <button
            type="button"
            className={`chip-btn ${tab === "risk" ? "active" : ""}`}
            onClick={() => onSelectTab("risk")}
          >
            <ShieldAlert size={11} style={{ marginRight: 4 }} />
            {lt.tabRisk}
          </button>
          <button
            type="button"
            className={`chip-btn ${tab === "security" ? "active" : ""}`}
            onClick={() => onSelectTab("security")}
          >
            <ShieldCheck size={11} style={{ marginRight: 4 }} />
            {lt.tabSecurity}
          </button>
        </div>

        <div className="ap-modal-body" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
          {tab === "terms" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <p style={{ margin: 0 }}>
                <strong>1. Non-Custodial Interface:</strong> AstroPerp is an open web interface for interacting directly
                with deterministic smart contracts deployed on Gno.land ({network.chainId}). You retain full custody of
                your private keys and sign every transaction independently via Adena Wallet or <span className="mono">gnokey</span>.
              </p>
              <p style={{ margin: 0 }} className="text-secondary">
                <strong>2. {network.id.startsWith("mainnet") ? "Gno.land Mainnet Environment" : "Testnet Environment"}:</strong>{" "}
                {network.id.startsWith("mainnet") ? (
                  <>
                    You are interacting with <span className="mono">{network.label}</span> ({network.chainId}) using{" "}
                    <span className="mono">{network.quoteSymbol || "aUSDC"}</span> settlement.
                    Ensure realms are enabled on-chain and carefully verify asset balances and transaction gas fees
                    before signing any mainnet transaction.
                  </>
                ) : (
                  <>
                    All assets on {network.label} (<span className="mono">aUSDC</span>,{" "}
                    <span className="mono">GNOT</span>, <span className="mono">ALP</span>, and <span className="mono">sALP</span>)
                    are non-monetary testnet tokens used strictly for testing AstroPerp v3 mechanics and carry no real-world value.
                  </>
                )}
              </p>
              <p style={{ margin: 0 }} className="text-secondary">
                <strong>3. Direct On-Chain Execution:</strong> Neither the web client nor any off-chain keeper takes custody
                of collateral. Pending commits enforce on-chain acceptable-price bounds, expiration windows, and replay protection.
              </p>
            </div>
          )}

          {tab === "risk" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <p style={{ margin: 0 }}>
                <strong>1. Leverage &amp; Liquidation Risk:</strong> Perpetual futures involve up to 25x leverage. Even with
                Soft Partial Liquidation (1.5x MMR trigger cutting 25% chunks), rapid adverse moves or gaps can still
                reach hard liquidation (2.0% MMR) and exhaust isolated position margin.
              </p>
              <p style={{ margin: 0 }} className="text-secondary">
                <strong>2. 2-Phase Commit-Reveal Bounds:</strong> Market orders and LP vault queue requests require at least 1 block (~3.6s)
                before settlement, enforce tight causal oracle ticks (≤6s; 10s ceiling), and expire after 45s if unsettled.
              </p>
              <p style={{ margin: 0 }} className="text-secondary">
                <strong>3. Oracle &amp; Ratio Perp Assumptions:</strong> Execution depends on M-of-N Ed25519 AstroOracle v2
                quorum proofs and bounded cross-leg skew (≤3s; 5s ceiling) on synthetic ratio markets (ETH-BTC, GNOT-ATOM, BTC-GNOT).
              </p>
              <p style={{ margin: 0 }} className="text-secondary">
                <strong>4. Two-Tranche Vault Loss Waterfall:</strong> Depositing <span className="mono">ALP</span> (Junior, 1.0x weight)
                absorbs net trader PnL drawdowns first while earning higher TVL-weighted fee/gain shares ahead of{" "}
                <span className="mono">sALP</span> (Senior, 0.5x fee / 0.3x gain multiplier) principal.
              </p>
            </div>
          )}

          {tab === "security" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  background: "rgba(245, 158, 11, 0.08)",
                }}
              >
                <strong style={{ color: "var(--warn)" }}>Pre-Audit Security Disclosure:</strong> AstroPerp v3
                has passed internal Gno unit tests, Go math fuzz tests, security review passes, and Onyx live integration checks, and{" "}
                <strong>has not yet undergone a third-party external security audit</strong>.
              </div>
              <p style={{ margin: 0 }} className="text-secondary">
                All Gno realm source code and deterministic on-chain states are publicly inspectable via <span className="mono">gnoweb</span>{" "}
                and independently verifiable via <span className="mono">ASTRO_POR_V1</span> solvency snapshots.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 4 }}>
                {engineGnowebUrl && (
                  <a
                    className="btn btn-sm"
                    href={engineGnowebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: "none" }}
                  >
                    <span>Inspect Engine Realm</span>
                    <ExternalLink size={12} />
                  </a>
                )}
                {vaultGnowebUrl && (
                  <a
                    className="btn btn-sm"
                    href={vaultGnowebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: "none" }}
                  >
                    <span>Inspect LP Vault Realm</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="ap-modal-foot">
          <span className="mono text-muted" style={{ fontSize: 11 }}>
            Chain {network.chainId} · AstroPerp Engine v3
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {lt.understood}
          </button>
        </div>
      </div>
    </div>
  );
}
