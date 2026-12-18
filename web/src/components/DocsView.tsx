import {
  ArrowRight,
  BookOpen,
  Check,
  Coins,
  Copy,
  Cpu,
  ExternalLink,
  Layers,
  Percent,
  Play,
  Repeat,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { qevalJSON } from "../lib/gnoRpc";
import { useI18n } from "../lib/i18n";
import { formatCompactUsd8, isRatioMarket, quoteTokenSymbol } from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import type { EngineState, MarketInfo, NetworkConfig, VaultState } from "../types/perp";
import type { AppTab } from "./Header";
import type { LegalTab } from "./LegalModal";

interface DocsViewProps {
  network: NetworkConfig;
  indexerUrl?: string;
  markets: MarketInfo[];
  engineState?: EngineState;
  vaultState?: VaultState;
  initialSection?: DocSectionId;
  onSectionChange?: (section: DocSectionId) => void;
  onLaunchTrade: (marketId?: string) => void;
  onOpenOnboarding: () => void;
  onOpenLegal: (tab: LegalTab) => void;
  onNavigate: (tab: AppTab) => void;
}

export type DocSectionId = "overview" | "mechanics" | "specs" | "ratio" | "quickstart" | "api";

const DOC_SECTIONS: Array<{ id: DocSectionId; label: string; keywords: string }> = [
  { id: "overview", label: "Architecture Overview", keywords: "realms overview mainnet ausdb astro oracle commit reveal" },
  { id: "mechanics", label: "Protocol Mechanics", keywords: "cow batch pnl-share soft partial liq rebate vault tranche" },
  { id: "specs", label: "Contract & Fee Matrix", keywords: "leverage fee margin bps markets timing" },
  { id: "ratio", label: "Synthetic Ratio Perps", keywords: "eth-btc gnot-atom btc-gnot floorDiv pair cross" },
  { id: "quickstart", label: "Adena & gnokey CLI", keywords: "adena gnokey cli approve requestlpdeposit createorder fillrfqquote" },
  { id: "api", label: "Indexer & Oracle API", keywords: "rest sse bolt ticks qeval curl playground query" },
];

export function DocsView({
  network,
  indexerUrl,
  markets,
  engineState,
  vaultState,
  initialSection,
  onSectionChange,
  onLaunchTrade,
  onOpenOnboarding,
  onOpenLegal,
  onNavigate,
}: DocsViewProps) {
  const { m } = useI18n();
  const md = m.dapp.docs;
  const [section, setSection] = useState<DocSectionId>(initialSection ?? "overview");
  const [docSearch, setDocSearch] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [liveQueryLabel, setLiveQueryLabel] = useState("");
  const [liveQueryBusy, setLiveQueryBusy] = useState(false);
  const [liveQueryOut, setLiveQueryOut] = useState("");
  const [liveQueryMs, setLiveQueryMs] = useState<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  function selectSection(next: DocSectionId) {
    setSection(next);
    onSectionChange?.(next);
  }

  async function runLiveDocQuery(label: string, fn: () => Promise<unknown>) {
    setLiveQueryLabel(label);
    setLiveQueryBusy(true);
    const t0 = performance.now();
    try {
      const data = await fn();
      setLiveQueryMs(Math.round(performance.now() - t0));
      setLiveQueryOut(JSON.stringify(data, null, 2).slice(0, 4000));
    } catch (e) {
      setLiveQueryMs(Math.round(performance.now() - t0));
      setLiveQueryOut(e instanceof Error ? e.message : String(e));
    } finally {
      setLiveQueryBusy(false);
    }
  }

  const dq = docSearch.trim().toLowerCase();
  const docSections = DOC_SECTIONS.map((s) => ({
    id: s.id,
    label: md.sections[s.id],
    keywords: s.keywords,
  })).filter((s) => !dq || `${s.label} ${s.keywords} ${s.id}`.toLowerCase().includes(dq));

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function copyCode(id: string, text: string) {
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopiedId(id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedId(""), 1600);
  }

  const sampleMarket = markets[0];
  const rawIdxBase = indexerUrl !== undefined ? indexerUrl : network.indexerUrl;
  const idxBase = (rawIdxBase || "<INDEXER_URL>").trim().replace(/\/+$/, "");
  const boltBase = network.boltUrl.trim().replace(/\/+$/, "");
  const aggBase = network.aggregatorUrl.trim().replace(/\/+$/, "");
  const gnowebBase = network.gnowebUrl.trim().replace(/\/+$/, "");
  const stripDomain = (p: string) => p.replace(/^gno\.land/, "");
  const engineGnowebUrl = safeHttpUrl(`${gnowebBase}${stripDomain(network.engineRealm)}`);
  const vaultSpender = vaultState?.self_address || "<VAULT_SELF_ADDRESS>";

  const seniorFeeWeight = ((vaultState?.senior_fee_share_bps ?? 5000) / 10_000).toFixed(1);
  const seniorGainWeight = ((vaultState?.senior_pnl_gain_share_bps ?? 3000) / 10_000).toFixed(1);
  const minJuniorPct = ((vaultState?.min_junior_ratio_bps ?? 2000) / 100).toFixed(0);

  const stableSym = quoteTokenSymbol(network);
  const showFaucet = network.faucetEnabled !== false && !network.id.startsWith("mainnet");
  const cliFaucet = `gnokey maketx call -pkgpath "${network.ausdcRealm}" \\
  -func "Faucet" -gas-fee 1000000ugnot -gas-wanted 3000000 -broadcast \\
  -chainid "${network.chainId}" -remote "${network.rpcUrl}" <YOUR_KEY>`;

  const cliVault = `# Step 1: Approve lp_vault to spend 100 ${stableSym} (100000000 base units)
gnokey maketx call -pkgpath "${network.ausdcRealm}" \\
  -func "Approve" -args "${vaultSpender}" -args "100000000" \\
  -gas-fee 1000000ugnot -gas-wanted 3000000 -broadcast \\
  -chainid "${network.chainId}" -remote "${network.rpcUrl}" <YOUR_KEY>

# Step 2: Queue 2-Phase Deposit of 100 ${stableSym} into Senior sALP via engine (keeper settles ~1 blk)
gnokey maketx call -pkgpath "${network.engineRealm}" \\
  -func "RequestLPDeposit" -args "SENIOR" -args "100000000" -args "99000000" \\
  -send "1200000ugnot" -gas-fee 1000000ugnot -gas-wanted 10000000 -broadcast \\
  -chainid "${network.chainId}" -remote "${network.rpcUrl}" <YOUR_KEY>`;

  const cliCommit = `gnokey maketx call -pkgpath "${network.engineRealm}" \\
  -func "CreateOrderWithFeeMode" \\
  -args "BTC-USD" -args "LONG" -args "MARKET" -args "false" -args "ausdc" \\
  -args "100000000" -args "5000000000" -args "0" -args "0" -args "PNL_SHARE" \\
  -send "1200000ugnot" -gas-fee 1000000ugnot -gas-wanted 10000000 -broadcast \\
  -chainid "${network.chainId}" -remote "${network.rpcUrl}" <YOUR_KEY>

# Or execute an atomic Ed25519 Signed RFQ fill (0% skew impact, 2 bps taker fee, ASTROPERP_RFQ_V1)
gnokey maketx call -pkgpath "${network.engineRealm}" \\
  -func "FillRFQQuote" \\
  -args "BTC-USD" -args "<MAKER_G1>" -args "false" -args "false" -args "2000" \\
  -args "<QUOTE_PRICE_1E8>" -args "<MAX_USD_1E8>" -args "<MIN_USD_1E8>" -args "<NONCE>" -args "<EXPIRY>" \\
  -args "" -args "<SIG_HEX>" -args "5000000000" -args "false" -args "100000000" -args "<PACKED_FEED_OBS>" \\
  -gas-fee 1000000ugnot -gas-wanted 12000000 -broadcast \\
  -chainid "${network.chainId}" -remote "${network.rpcUrl}" <YOUR_KEY>`;

  const qevalCmds = [
    `vm/qeval ${network.engineRealm}.ExportStateJSON()`,
    `vm/qeval ${network.engineRealm}.ExportMarketsJSON()`,
    `vm/qeval ${network.vaultRealm}.ExportVaultJSON("")`,
    `vm/qeval ${network.engineRealm}.ExportSolvencyStatelessJSON("")`,
  ].join("\n");

  const indexerCurls = [
    `curl -s "${idxBase}/health"`,
    `curl -s "${idxBase}/v1/markets"`,
    `curl -s "${idxBase}/v1/trades?limit=50"`,
    `curl -s "${idxBase}/v1/orders"`,
    `curl -s "${idxBase}/v1/positions/<GNO_ADDRESS>"`,
    `curl -s "${idxBase}/v1/candles/BTC-USD?resolution=1m&limit=300"`,
    `curl -s "${idxBase}/v1/funding/ETH-BTC"`,
    `curl -s "${idxBase}/v1/vault/stats"`,
    `curl -s "${idxBase}/v1/leaderboard?limit=50"`,
    `curl -N "${idxBase}/v1/stream"`,
  ].join("\n");

  const oracleCurls = [
    `# Bolt SSE M-of-N Ed25519 Signed Frames`,
    `curl -N "${boltBase}/v1/stream"`,
    ``,
    `# Bolt Latest Signed Ticks`,
    `curl -s "${boltBase}/v1/ticks"`,
    ``,
    `# Pull / Latest Aggregate`,
    `curl -s "${aggBase}/v1/prices"`,
  ].join("\n");

  return (
    <div className="page-container">
      <div className="docs-layout">
        <aside className="docs-toc" aria-label="Documentation sections">
          <div className="docs-toc-head">
            <BookOpen size={14} color="var(--brand-tint)" />
            <strong>{md.tocTitle}</strong>
          </div>
          <div className="docs-search-box">
            <Search size={12} color="var(--text-muted)" />
            <input
              value={docSearch}
              onChange={(e) => setDocSearch(e.target.value)}
              placeholder={md.searchPlaceholder}
              aria-label={md.searchPlaceholder}
            />
          </div>
          <div className="docs-toc-list">
            {docSections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`docs-toc-btn ${section === s.id ? "is-active" : ""}`}
                onClick={() => selectSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="docs-toc-foot" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button type="button" className="btn btn-primary btn-sm" style={{ width: "100%" }} onClick={() => onLaunchTrade()}>
              <span>{md.openTerminal}</span>
              <ArrowRight size={12} />
            </button>
            <button type="button" className="btn btn-sm" style={{ width: "100%" }} onClick={() => onNavigate("guide")}>
              <BookOpen size={12} />
              <span>{md.openVisualGuide}</span>
            </button>
          </div>
        </aside>

        <div className="docs-content">
          {section === "overview" && (
            <div className="card-panel">
              <div className="pane-bar">
                <strong>Architecture Overview · AstroPerp v3 on {network.chainId}</strong>
                <span className="v2-pill">Pure Gno Realms</span>
              </div>
              <div className="card-panel-body" style={{ gap: 14 }}>
                <p className="text-secondary" style={{ margin: 0, lineHeight: 1.65 }}>
                  AstroPerp v3 is a non-custodial perpetual futures engine written in pure Gno running deterministically
                  on {network.label} (<span className="mono">{network.chainId}</span>). All price execution verifies M-of-N
                  Ed25519 quorum signatures from <strong>AstroOracle v2</strong> on-chain without custodian risk or
                  orderbook spoofing, pairing CoW batch auctions, 2-phase LP queues, and Ed25519 RFQ settlement.
                </p>

                <div className="docs-flow mono">
                  <span>01. Commit Order (+1.20 GNOT) or Signed RFQ</span>
                  <ArrowRight size={13} />
                  <span>02. Wait ≥ 1 Block (~3.6s)</span>
                  <ArrowRight size={13} />
                  <span>03. Causal Oracle Proof (≤6s)</span>
                  <ArrowRight size={13} />
                  <span>04. CoW Batch / Soft Liq / Vault Settle</span>
                </div>

                <div className="grid-2">
                  <div className="kpi-tile">
                    <span className="stat-label">AstroPerp v3 Engine Realm</span>
                    <span className="mono" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
                      {network.engineRealm}
                    </span>
                    {engineGnowebUrl && (
                      <a
                        className="text-secondary mono"
                        style={{ fontSize: 11, display: "inline-flex", gap: 4, alignItems: "center" }}
                        href={engineGnowebUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span>Inspect on gnoweb</span>
                        <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                  <div className="kpi-tile">
                    <span className="stat-label">Two-Tranche Vault Realm</span>
                    <span className="mono" style={{ fontSize: 11.5, wordBreak: "break-all" }}>
                      {network.vaultRealm}
                    </span>
                    <span className="kpi-sub">
                      {engineState ? `${markets.length} markets · Block #${engineState.block_height}` : `Live on ${network.chainId}`}
                    </span>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Realm Module ({network.chainId})</th>
                        <th>Path</th>
                        <th style={{ textAlign: "right" }}>Inspect</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { name: "Engine v3", path: network.engineRealm },
                        { name: "Two-Tranche LP Vault", path: network.vaultRealm },
                        { name: "Oracle Adapter", path: network.adapterRealm },
                        { name: `Collateral (${stableSym})`, path: network.ausdcRealm },
                        { name: "AstroOracle v2", path: network.oracleRealm },
                        { name: "Proof of Solvency (PoR)", path: network.porRealm },
                      ].map((rm) => {
                        const rUrl = safeHttpUrl(`${gnowebBase}${stripDomain(rm.path)}`);
                        return (
                          <tr key={rm.name}>
                            <td style={{ fontWeight: 600 }}>{rm.name}</td>
                            <td className="mono text-secondary" style={{ fontSize: 11 }}>{rm.path}</td>
                            <td style={{ textAlign: "right" }}>
                              <div style={{ display: "inline-flex", gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn-ghost"
                                  onClick={() => void copyCode(`rm-${rm.name}`, rm.path)}
                                >
                                  {copiedId === `rm-${rm.name}` ? <Check size={11} /> : <Copy size={11} />}
                                </button>
                                {rUrl && (
                                  <a className="btn-ghost" href={rUrl} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink size={11} />
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid rgba(245, 158, 11, 0.32)",
                    background: "rgba(245, 158, 11, 0.08)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12 }}>
                    <ShieldAlert size={14} color="var(--warn)" />
                    <span>
                      <strong>Security Disclosure:</strong> Internal Go fuzzing &amp; Gno.land integration verified; external audit pending.
                    </span>
                  </span>
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button type="button" className="btn btn-sm" onClick={() => onOpenLegal("security")}>
                      Security Status
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => onNavigate("solvency")}>
                      Proof of Solvency
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === "mechanics" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="grid-2">
                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Repeat size={13} color="var(--brand-tint)" /> CoW Frequent Batch Auctions
                    </strong>
                    <span className="v2-pill cow">-50% Fee</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Orders settling in the same market within a block window pair opposing Long vs Short flow directly
                      at Oracle Mid before touching LP Skew impact, cutting taker fees in half on matched USD volume
                      (subject to anti-wash $250K/1h trader cap &amp; cooldowns; batch netting always stays active).
                    </p>
                    <pre className="docs-formula mono">
                      matched_usd = min(batch_long_usd, batch_short_usd){"\n"}
                      cow_fee = flat_fee * (1 - 0.50) // cleared at oracle_mid
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Percent size={13} color="#34d399" /> Zero-Upfront PnL-Share Mode
                    </strong>
                    <span className="v2-pill pnl">$0 Entry Fee</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Select <span className="mono">PNL_SHARE</span> to open with $0 taker fee. At close, 15% of
                      strictly positive realized PnL (floored at a standard flat round-trip fee) is deducted. Closing at
                      a loss after the 300s min-hold guard charges $0.
                    </p>
                    <pre className="docs-formula mono">
                      open_fee = $0{"\n"}
                      close_fee = realized_pnl &gt; 0 ? max(flat_rt_fee, 0.15 * realized_pnl) : (hold_sec &gt;= 300 ? $0 : penalty)
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <ShieldCheck size={13} color="var(--cyan)" /> Skew Loss Rebate &amp; Counter-Skew Edge
                    </strong>
                    <span className="v2-pill rebate">+2 bps Open Rebate</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Counter-skew opens reducing net pool imbalance pay 0% taker fee and earn +2 bps instant {stableSym} maker rebate,
                      plus up to 20% realized-loss rebate (300s min hold, capped at pro-rata net fees paid), funded by 5% of
                      fees and 20% of crowded funding.
                    </p>
                    <pre className="docs-formula mono">
                      fee_split = 55% LP / 25% Treasury / 15% Insurance / 5% Loss Rebate{"\n"}
                      rebate_pool += 0.05 * protocol_fees + 0.20 * crowded_funding
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Scissors size={13} color="var(--warn)" /> Soft Partial Liquidation
                    </strong>
                    <span className="v2-pill soft">1.5x MMR · 25% Trim</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      When margin reaches 1.5x Maintenance Margin (3.0% vs 2.0%), keepers slice only 25% of size instead of
                      wiping 100%, restoring health ratio so positions can survive flash wicks.
                    </p>
                    <pre className="docs-formula mono">
                      soft_trigger_mmr = maint_margin_bps * 1.50{"\n"}
                      trim_size = position_size * 0.25 // bonus = 25 bps
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Cpu size={13} color="var(--brand-tint)" /> Synthetic Ratio Perps
                    </strong>
                    <span className="ratio-pill">Dual Feed</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Express pair relative strength (<span className="mono">ETH-BTC</span>, <span className="mono">GNOT-ATOM</span>,{" "}
                      <span className="mono">BTC-GNOT</span>) on-chain using two AstroOracle proofs verified within <span className="mono">max_leg_skew_sec</span>.
                    </p>
                    <pre className="docs-formula mono">
                      ratio_price8 = floorDiv(base_price8 * 1e8, quote_price8){"\n"}
                      |ts_base - ts_quote| &lt;= max_leg_skew_sec
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Layers size={13} color="#34d399" /> Two-Tranche ALP Vault
                    </strong>
                    <span className="v2-pill">sALP / ALP</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Senior <span className="mono">sALP</span> ({seniorFeeWeight}x fee / {seniorGainWeight}x gain TVL-weighted multiplier)
                      stays cushioned behind Junior <span className="mono">ALP</span> (1.0x weight), enforced by a {minJuniorPct}% minimum
                      junior cushion, linear recapitalization throttle, and 2-phase commit–reveal LP queue.
                    </p>
                    <pre className="docs-formula mono">
                      junior_cushion = junior_ausdc / (senior_ausdc + junior_ausdc) &gt;= {minJuniorPct}%{"\n"}
                      lp_queue = RequestLPDeposit / RequestLPWithdraw → ExecuteLPRequest
                    </pre>
                  </div>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <ShieldCheck size={13} color="var(--brand-tint)" /> Signed Ed25519 RFQ &amp; ugnot Isolation
                    </strong>
                    <span className="v2-pill cow">ASTROPERP_RFQ_V1</span>
                  </div>
                  <div className="card-panel-body">
                    <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                      Instant peer-to-peer Ed25519 RFQ fills (<span className="mono">2 bp / 1 bp</span>, ±1.00% oracle collar) clear
                      at zero skew impact without altering net OI, while <span className="mono">ugnot</span> collateral settles against
                      a dedicated <span className="mono">ugnotReserveAusdc</span> buffer and per-market / global OI caps.
                    </p>
                    <pre className="docs-formula mono">
                      FillRFQQuote(maker, quote_price, sig_hex, ...) // 0 net skew impact{"\n"}
                      ugnot_cap = 20% LP pool · 25% market OI · 250K GNOT treasury cap
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === "specs" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-panel">
                <div className="pane-bar">
                  <strong>Live On-Chain Contract &amp; Fee Matrix ({markets.length} Markets)</strong>
                  <span className="mono text-muted" style={{ fontSize: 11 }}>
                    Source: {network.engineRealm}
                  </span>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Market</th>
                        <th>Feed Formula</th>
                        <th>Max Lev</th>
                        <th>MMR / Soft</th>
                        <th>Taker / CoW</th>
                        <th>PnL-Share</th>
                        <th>Counter-Skew</th>
                        <th>Skew Scale</th>
                        <th>OI Cap (L / S)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {markets.map((m) => (
                        <tr key={m.market_id}>
                          <td style={{ fontWeight: 600 }}>
                            {m.market_id} {isRatioMarket(m) && <span className="ratio-pill">RATIO</span>}
                          </td>
                          <td className="mono text-secondary">
                            {isRatioMarket(m) ? `${m.feed_id} ÷ ${m.quote_feed_id}` : m.feed_id}
                          </td>
                          <td className="mono">{Math.round(m.max_leverage_bps / 10_000)}x</td>
                          <td className="mono">
                            {(m.maint_margin_bps / 100).toFixed(1)}% /{" "}
                            {((m.soft_liq_factor_bps ?? 15000) / 10000).toFixed(1)}x ({((m.soft_liq_close_bps ?? 2500) / 100).toFixed(0)}%)
                          </td>
                          <td className="mono">
                            {m.taker_fee_bps} bp / -{((m.cow_fee_discount_bps ?? 5000) / 100).toFixed(0)}%
                          </td>
                          <td className="mono">
                            {((m.pnl_share_bps ?? 1500) / 100).toFixed(0)}% ({m.pnl_share_min_hold_sec ?? 300}s)
                          </td>
                          <td className="mono" style={{ color: "var(--cyan)" }}>
                            0% + {m.counter_skew_maker_rebate_bps ?? 2} bp
                          </td>
                          <td className="mono">{formatCompactUsd8(m.skew_scale_usd)}</td>
                          <td className="mono text-secondary">
                            {formatCompactUsd8(m.max_long_oi_usd)} / {formatCompactUsd8(m.max_short_oi_usd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="kpi-tile">
                <span className="stat-label">Commit-Reveal Timing &amp; Minimum Bounds</span>
                <span className="mono text-secondary" style={{ fontSize: 12 }}>
                  Min Delay: {sampleMarket?.min_delay_blocks ?? 1} block (~3.6s) · Max Tick Offset:{" "}
                  {sampleMarket?.max_tick_offset_sec ?? 6}s (≤10s) · Settle Window: {sampleMarket?.max_settle_window_sec ?? 45}s ·
                  Min Order: {sampleMarket ? formatCompactUsd8(sampleMarket.min_order_size_usd) : "$10"} · Keeper Bounty:{" "}
                  {(engineState?.min_exec_fee_ugnot ?? 1_200_000) / 1e6} GNOT
                </span>
              </div>
            </div>
          )}

          {section === "ratio" && (
            <div className="card-panel">
              <div className="pane-bar">
                <strong>Synthetic Ratio Perpetuals (ETH-BTC, GNOT-ATOM, BTC-GNOT)</strong>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onLaunchTrade("ETH-BTC")}>
                  <span>Trade ETH-BTC</span>
                  <ArrowRight size={12} />
                </button>
              </div>
              <div className="card-panel-body" style={{ gap: 12 }}>
                <p className="text-secondary" style={{ margin: 0, lineHeight: 1.65 }}>
                  Instead of legging two separate USD positions and paying double fees and two independent funding rates,
                  AstroPerp v3 settles pair relative strength inside a single isolated position backed directly by {stableSym}
                  or native GNOT collateral.
                </p>
                <div className="grid-3">
                  <div className="kpi-tile">
                    <span className="stat-label">ETH-BTC (Up to 20x)</span>
                    <span className="kpi-val">ETH/USD ÷ BTC/USD</span>
                    <span className="kpi-sub">Long ETH relative outperformance vs Bitcoin quoted in BTC.</span>
                  </div>
                  <div className="kpi-tile">
                    <span className="stat-label">GNOT-ATOM (Up to 5x)</span>
                    <span className="kpi-val">GNOT/USD ÷ ATOM/USD</span>
                    <span className="kpi-sub">Trade Gno.land ecosystem relative strength vs Cosmos Hub.</span>
                  </div>
                  <div className="kpi-tile">
                    <span className="stat-label">BTC-GNOT (Up to 5x)</span>
                    <span className="kpi-val">BTC/USD ÷ GNOT/USD</span>
                    <span className="kpi-sub">Synthetic BTC priced directly in GNOT units without wrapping.</span>
                  </div>
                </div>
                <pre className="docs-formula mono">
                  On-chain Ratio Verification:{"\n"}
                  1. Verify Ed25519 quorum proof for base feed (e.g. ETH/USD) &amp; quote feed (BTC/USD){"\n"}
                  2. Enforce |timestamp(base) - timestamp(quote)| &lt;= max_leg_skew_sec{"\n"}
                  3. Execute at deterministic fixed-point floorDiv(base_price8 * 1e8, quote_price8)
                </pre>
              </div>
            </div>
          )}

          {section === "quickstart" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-panel">
                <div className="pane-bar">
                  <strong>Interactive Adena Wallet Onboarding</strong>
                  <button type="button" className="btn btn-primary btn-sm" onClick={onOpenOnboarding}>
                    <Coins size={12} />
                    <span>Open Setup Guide</span>
                  </button>
                </div>
                <div className="card-panel-body">
                  <p className="text-secondary" style={{ margin: 0 }}>
                    For browser trading: install Adena Wallet, add <span className="mono">{network.chainId}</span>,{" "}
                    {showFaucet
                      ? `fund gas from the GNOT faucet, and claim 10,000 free testnet ${stableSym}.`
                      : `ensure your wallet holds GNOT for gas and ${stableSym} collateral.`}
                    {" "}Use <span className="mono">gnokey</span> below for scripted execution.
                  </p>
                </div>
              </div>

              {[
                ...(showFaucet
                  ? [{ id: "cli-faucet", label: `1. Mint 10,000 Testnet ${stableSym}`, code: cliFaucet }]
                  : []),
                {
                  id: "cli-vault",
                  label: `${showFaucet ? "2" : "1"}. Deposit 100 ${stableSym} into Senior sALP Tranche`,
                  code: cliVault,
                },
                {
                  id: "cli-commit",
                  label: `${showFaucet ? "3" : "2"}. Commit $0-Open PnL-Share LONG on BTC-USD`,
                  code: cliCommit,
                },
              ].map((blk) => (
                <div key={blk.id} className="card-panel">
                  <div className="pane-bar">
                    <strong style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <Terminal size={13} color="var(--brand-tint)" /> {blk.label}
                    </strong>
                    <button type="button" className="btn-ghost" onClick={() => copyCode(blk.id, blk.code)}>
                      {copiedId === blk.id ? <Check size={11} /> : <Copy size={11} />}
                      <span style={{ marginLeft: 4 }}>{copiedId === blk.id ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="docs-code mono">{blk.code}</pre>
                </div>
              ))}
            </div>
          )}

          {section === "api" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="docs-live-query">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 12.5 }}>{md.liveQueryTitle}</strong>
                  {liveQueryMs !== null && (
                    <span className="mono text-muted" style={{ fontSize: 11 }}>
                      {liveQueryLabel} · {liveQueryMs}ms
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={liveQueryBusy}
                    onClick={() =>
                      void runLiveDocQuery("Engine State qeval", () =>
                        qevalJSON(network, `${network.engineRealm}.ExportStateJSON()`)
                      )
                    }
                  >
                    <Play size={11} />
                    <span>ExportStateJSON()</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={liveQueryBusy}
                    onClick={() =>
                      void runLiveDocQuery("Markets qeval", () =>
                        qevalJSON(network, `${network.engineRealm}.ExportMarketsJSON()`)
                      )
                    }
                  >
                    <Play size={11} />
                    <span>ExportMarketsJSON()</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={liveQueryBusy}
                    onClick={() =>
                      void runLiveDocQuery("Bolt /v1/ticks", async () => {
                        const r = await fetch(`${boltBase}/v1/ticks`);
                        return r.json();
                      })
                    }
                  >
                    <Play size={11} />
                    <span>Bolt /v1/ticks</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={liveQueryBusy}
                    onClick={() =>
                      void runLiveDocQuery("Solvency qeval", () =>
                        qevalJSON(network, `${network.engineRealm}.ExportSolvencyStatelessJSON("")`)
                      )
                    }
                  >
                    <Play size={11} />
                    <span>ExportSolvencyJSON()</span>
                  </button>
                </div>
                {liveQueryOut && <pre className="docs-query-out">{liveQueryOut}</pre>}
              </div>

              <div className="card-panel">
                <div className="pane-bar">
                  <strong>Indexer REST &amp; SSE Endpoints ({idxBase})</strong>
                  <button type="button" className="btn-ghost" onClick={() => copyCode("api-idx", indexerCurls)}>
                    {copiedId === "api-idx" ? <Check size={11} /> : <Copy size={11} />}
                    <span style={{ marginLeft: 4 }}>{copiedId === "api-idx" ? "Copied" : "Copy All"}</span>
                  </button>
                </div>
                <pre className="docs-code mono">{indexerCurls}</pre>
              </div>

              <div className="grid-2">
                <div className="card-panel">
                  <div className="pane-bar">
                    <strong>AstroOracle v2 Feeds</strong>
                    <button type="button" className="btn-ghost" onClick={() => copyCode("api-ora", oracleCurls)}>
                      {copiedId === "api-ora" ? <Check size={11} /> : <Copy size={11} />}
                      <span style={{ marginLeft: 4 }}>{copiedId === "api-ora" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="docs-code mono">{oracleCurls}</pre>
                </div>

                <div className="card-panel">
                  <div className="pane-bar">
                    <strong>Read-Only Gno ABCI Queries (qeval)</strong>
                    <button type="button" className="btn-ghost" onClick={() => copyCode("api-qeval", qevalCmds)}>
                      {copiedId === "api-qeval" ? <Check size={11} /> : <Copy size={11} />}
                      <span style={{ marginLeft: 4 }}>{copiedId === "api-qeval" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="docs-code mono">{qevalCmds}</pre>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
