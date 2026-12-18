import {
  Activity,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Layers,
  Percent,
  RefreshCw,
  Repeat,
  Scissors,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/clipboard";
import { useI18n } from "../lib/i18n";
import { probeEndpoints } from "../lib/oracle";
import { formatCompactUsd8, formatPrice, formatPriceNum, formatStableLabel, formatToken6, formatUsd8, formatUtcIso, quoteTokenSymbol } from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import type {
  BoltTickFrame,
  EndpointProbeResult,
  EngineState,
  NetworkConfig,
  OracleState,
  OracleTelemetry,
  RpcTelemetry,
  SolvencySnapshot,
  TradeRecordInfo,
  VaultState,
} from "../types/perp";
import { AnimatedTabs, type AnimatedTabItem } from "./animate-ui";

const PROBE_CACHE_TTL_MS = 30_000;
const probeCacheByNet = new Map<string, { ts: number; results: EndpointProbeResult[] }>();

interface StatusViewProps {
  network: NetworkConfig;
  engineState?: EngineState;
  vaultState?: VaultState;
  solvency?: SolvencySnapshot;
  recentTrades?: TradeRecordInfo[];
  oracleState?: OracleState;
  oracleTelemetry: OracleTelemetry;
  rpcTelemetry: RpcTelemetry;
  ticksByFeed: Record<string, BoltTickFrame>;
  initialSection?: "telemetry" | "solvency";
  onSectionChange?: (section: "telemetry" | "solvency") => void;
}

export function StatusView({
  network,
  engineState,
  vaultState,
  solvency,
  recentTrades = [],
  oracleState,
  oracleTelemetry,
  rpcTelemetry,
  ticksByFeed,
  initialSection = "telemetry",
  onSectionChange,
}: StatusViewProps) {
  const { m } = useI18n();
  const ms = m.dapp.status;
  const mt = m.dapp.trade;
  const stableSym = quoteTokenSymbol(network);
  const [section, setSection] = useState<"telemetry" | "solvency">(initialSection);
  const [probes, setProbes] = useState<EndpointProbeResult[]>(() => {
    const cached = probeCacheByNet.get(network.id);
    return cached && Date.now() - cached.ts < PROBE_CACHE_TTL_MS ? cached.results : [];
  });
  const [probing, setProbing] = useState(false);
  const [copiedPath, setCopiedPath] = useState("");
  const [clientDigest, setClientDigest] = useState<string>("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probeReqRef = useRef(0);

  const runLiveProbe = useCallback(async () => {
    const reqId = ++probeReqRef.current;
    setProbing(true);
    try {
      const results = await probeEndpoints(network);
      if (reqId !== probeReqRef.current) return;
      probeCacheByNet.set(network.id, { ts: Date.now(), results });
      setProbes(results);
    } finally {
      if (reqId === probeReqRef.current) {
        setProbing(false);
      }
    }
  }, [network]);

  useEffect(() => {
    probeReqRef.current += 1;
    const cached = probeCacheByNet.get(network.id);
    setProbes(cached && Date.now() - cached.ts < PROBE_CACHE_TTL_MS ? cached.results : []);
    setProbing(false);
  }, [network.id]);

  useEffect(() => {
    if (section !== "telemetry") return;
    const cached = probeCacheByNet.get(network.id);
    if (!cached || Date.now() - cached.ts >= PROBE_CACHE_TTL_MS) {
      void runLiveProbe();
    }
  }, [section, network.id, runLiveProbe]);

  useEffect(() => {
    return () => {
      probeReqRef.current += 1;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function copyValue(key: string, text: string) {
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopiedPath(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedPath(""), 1600);
  }

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    let cancelled = false;
    if (!solvency || typeof window === "undefined" || !window.crypto?.subtle) {
      setClientDigest("");
      return;
    }
    const payload = JSON.stringify(solvency);
    const bytes = new TextEncoder().encode(payload);
    void window.crypto.subtle
      .digest("SHA-256", bytes)
      .then((buf) => {
        if (cancelled) return;
        const hex = Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        setClientDigest(hex);
      })
      .catch(() => {
        if (!cancelled) setClientDigest("");
      });
    return () => {
      cancelled = true;
    };
  }, [solvency]);

  function handleSwitchSection(next: "telemetry" | "solvency") {
    setSection(next);
    onSectionChange?.(next);
  }

  function handleProbe() {
    void runLiveProbe();
  }

  function handleDownloadSolvency() {
    if (!solvency) return;
    const blob = new Blob(
      [JSON.stringify({ schema: "ASTRO_POR_V1", snapshot_sha256_client: clientDigest, solvency }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astroperp-solvency-${network.chainId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const realms = [
    { label: "Perp Engine", path: network.engineRealm, addr: engineState?.self_address },
    { label: "LP Vault (ALP)", path: network.vaultRealm, addr: vaultState?.self_address },
    { label: "Oracle Adapter", path: network.adapterRealm },
    { label: stableSym === "aUSDC" ? "aUSDC Token" : `Astro aUSD (${stableSym})`, path: network.ausdcRealm },
    { label: "AstroOracle v2", path: network.oracleRealm },
    { label: "Astro PoR", path: network.porRealm },
  ];

  const samples = oracleTelemetry.samples;
  const maxSampleMs = Math.max(50, ...samples.map((s) => s.ms));
  const nowSec = Math.floor(Date.now() / 1000);

  const feedRows = Array.from(
    new Set([
      ...Object.keys(ticksByFeed),
      ...(oracleState?.feeds?.map((f) => f.feed_id) ?? []),
    ])
  ).sort();

  const onChainByFeed = new Map((oracleState?.feeds ?? []).map((f) => [f.feed_id, f]));

  const sectionTabs: AnimatedTabItem<"telemetry" | "solvency">[] = [
    { id: "telemetry", label: ms.tabTelemetry, icon: <Activity size={13} /> },
    { id: "solvency", label: ms.tabSolvency, icon: <FileCheck2 size={13} /> },
  ];

  const liqEvents = recentTrades.filter((t) => {
    const mode = `${t.clearing_mode ?? ""} ${t.order_type ?? ""}`.toUpperCase();
    return mode.includes("LIQ");
  });

  const seniorAusdc = (vaultState?.senior_pool_ausdc ?? 0) / 1e6;
  const juniorAusdc =
    (vaultState?.salp_total_supply !== undefined ? (vaultState.junior_pool_ausdc ?? 0) : (vaultState?.lp_pool_ausdc ?? 0)) / 1e6;
  const insuranceAusdc = (vaultState?.insurance_ausdc ?? (solvency?.insurance_usd ?? 0) / 100) / 1e6;
  const rebateAusdc = (vaultState?.loss_rebate_ausdc ?? (solvency?.loss_rebate_usd ?? 0) / 100) / 1e6;
  const ugnotReserveRaw6 = vaultState?.ugnot_reserve_ausdc ?? engineState?.ugnot_reserve_ausdc ?? 0;
  const ugnotReserveAusdc = ugnotReserveRaw6 / 1e6;
  const stackTotal = Math.max(1, seniorAusdc + juniorAusdc + insuranceAusdc + rebateAusdc + ugnotReserveAusdc);

  return (
    <div className="page-container">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <AnimatedTabs
          items={sectionTabs}
          value={section}
          onChange={handleSwitchSection}
          layoutId="status-solvency-tabs"
          variant="segmented"
          ariaLabel="Diagnostics view section"
        />
        <span className="mono text-muted" style={{ fontSize: 11 }}>
          Chain {network.chainId} · Quorum {oracleState ? `${oracleState.threshold}/${oracleState.signer_count}` : "—"} · Height #
          {engineState?.block_height ?? solvency?.block_height ?? oracleState?.block_height ?? "—"}
        </span>
      </div>

      {section === "telemetry" ? (
        <>
          <div className="grid-4">
            <div className="kpi-tile">
              <span className="stat-label">{ms.transportLabel}</span>
              <span className="kpi-val" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  className={`live-dot ${
                    oracleTelemetry.transport === "sse"
                      ? "is-live"
                      : oracleTelemetry.transport === "offline"
                        ? "is-off"
                        : "is-poll"
                  }`}
                />
                <span>{oracleTelemetry.transport.toUpperCase()}</span>
              </span>
              <span className="kpi-sub">
                Ticks: <span className="mono">{oracleTelemetry.tickCount}</span> · Reconnects:{" "}
                <span className="mono">{oracleTelemetry.reconnectCount}</span> · Errors:{" "}
                <span className="mono">{oracleTelemetry.errorCount}</span>
              </span>
            </div>

            <div className="kpi-tile">
              <span className="stat-label">{ms.latencyLabel}</span>
              <span className="kpi-val">
                {oracleTelemetry.lastRttMs ?? "—"}ms / {oracleTelemetry.p50Ms ?? "—"}ms /{" "}
                {oracleTelemetry.p95Ms ?? "—"}ms
              </span>
              <span className="kpi-sub">
                Sign: <span className="mono">{oracleTelemetry.serverFetchMs ?? "—"} ms</span>
              </span>
            </div>

            <div className="kpi-tile">
              <span className="stat-label">{ms.rpcLabel}</span>
              <span className="kpi-val" style={{ fontSize: 14, wordBreak: "break-all" }}>
                {rpcTelemetry.activeUrl ? rpcTelemetry.activeUrl.replace(/^https?:\/\//, "") : "..."}
              </span>
              <span className="kpi-sub">
                RTT: <span className="mono">{rpcTelemetry.lastRttMs ?? "—"}ms</span> · Failovers:{" "}
                <span className="mono">{rpcTelemetry.failoverCount}</span> · {ms.rpcRateLimitsLabel}:{" "}
                <span className="mono">{rpcTelemetry.rateLimitCount ?? 0}</span>
              </span>
            </div>

            <div className="kpi-tile">
              <span className="stat-label">{ms.protocolStatusLabel} ({network.chainId})</span>
              <span
                className={`kpi-val ${
                  engineState
                    ? engineState.paused
                      ? "pos-short"
                      : "pos-long"
                    : ""
                }`}
                style={!engineState ? { color: network.status === "partial" ? "var(--warn)" : "var(--text-muted)" } : undefined}
              >
                {engineState
                  ? engineState.paused
                    ? mt.paused
                    : engineState.close_only
                      ? mt.closeOnly
                      : mt.operational
                  : network.status === "partial"
                    ? "Partial (GPAS Pending)"
                    : "Offline"}
              </span>
              <span className="kpi-sub">
                Height <span className="mono">#{engineState?.block_height ?? oracleState?.block_height ?? "—"}</span> · Pos{" "}
                <span className="mono">{engineState?.open_position_count ?? 0}</span> · Ord{" "}
                <span className="mono">{engineState?.pending_order_count ?? 0}</span>
              </span>
            </div>
          </div>

          <div className="grid-2">
            <div className="card-panel">
              <div className="pane-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Activity size={13} color="var(--accent)" />
                  <strong style={{ fontSize: 12 }}>Real-Time Stream Latency Samples (Last {samples.length})</strong>
                </div>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  Max {maxSampleMs}ms
                </span>
              </div>
              <div className="card-panel-body">
                <div className="spark-chart-shell">
                  <div className="spark-axis-labels" aria-hidden="true">
                    <span>{maxSampleMs}ms</span>
                    <span>{Math.round(maxSampleMs / 2)}ms</span>
                    <span>0ms</span>
                  </div>
                  <div className="sparkline-wrap" role="img" aria-label="Oracle latency sparkline">
                    {samples.length === 0 ? (
                      <span className="text-muted" style={{ fontSize: 11, margin: "auto" }}>
                        Collecting stream samples...
                      </span>
                    ) : (
                      samples.map((s, idx) => {
                        const pct = Math.max(8, Math.min(100, (s.ms / maxSampleMs) * 100));
                        const barColor =
                          s.ms < 300 ? "var(--long)" : s.ms < 700 ? "var(--warn)" : "var(--short)";
                        return (
                          <div
                            key={`${s.ts}-${idx}`}
                            className="spark-col"
                            title={`${s.transport.toUpperCase()} · ${s.ms}ms · age ${s.ageSec}s`}
                          >
                            <div className="spark-bar" style={{ height: `${pct}%`, background: barColor }} />
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="card-panel">
              <div className="pane-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong style={{ fontSize: 12 }}>{ms.runProbe}</strong>
                  <span className="mono text-muted" style={{ fontSize: 10 }}>{ms.autoProbeNote}</span>
                </div>
                <button className="btn btn-ghost" disabled={probing} onClick={handleProbe}>
                  <RefreshCw size={11} style={{ marginRight: 4 }} />
                  {probing ? ms.probing : ms.runProbe}
                </button>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Endpoint</th>
                      <th>Status</th>
                      <th>RTT</th>
                      <th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {probes.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="empty-cell">
                          Click "Run Live Probe" to measure live latency from your browser to Bolt, Pull, and {network.chainId} RPCs.
                        </td>
                      </tr>
                    ) : (
                      probes.map((p) => (
                        <tr key={p.label}>
                          <td>{p.label}</td>
                          <td>
                            <span className={`badge-soft ${p.ok ? "badge-long" : "badge-short"}`}>
                              {p.ok ? `OK (${p.status})` : p.status > 0 ? `HTTP ${p.status}` : "ERR"}
                            </span>
                          </td>
                          <td className="mono">{p.ms}ms</td>
                          <td className="mono text-secondary">{p.detail}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card-panel">
            <div className="pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 12 }}>
                  {engineState?.lp_commit_required !== undefined ? "AstroPerp v3 Module Telemetry" : "Engine v2 Module Telemetry"}
                </strong>
                <span className={`v2-pill ${engineState?.total_cow_matched_usd !== undefined ? "v2" : "v1"}`}>
                  {!engineState
                    ? network.status === "partial"
                      ? "Partial / GPAS Pending"
                      : "Offline"
                    : engineState.lp_commit_required !== undefined
                      ? "Engine v3 Live"
                      : engineState.total_cow_matched_usd !== undefined
                        ? "Engine v2"
                        : "Engine v1 (Live)"}
                </span>
              </div>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                CoW · PnL-Share · Soft Liq · 2-Phase LP Queue · RFQ · ugnot Isolation
              </span>
            </div>
            <div className="card-panel-body">
              <div className="v2-telemetry-grid">
                <div className="v2-telemetry-item">
                  <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Repeat size={11} color="var(--brand-tint)" /> CoW Batch Netting
                  </span>
                  <strong className="mono">
                    {engineState?.total_cow_matched_usd !== undefined
                      ? formatCompactUsd8(engineState.total_cow_matched_usd)
                      : "—"}
                  </strong>
                  <span className="text-muted">
                    {engineState?.total_cow_matched_usd !== undefined
                      ? `Saved ${formatUsd8(engineState.total_cow_fee_saved_usd ?? 0)} · ${engineState.total_cow_batches ?? 0} batches`
                      : "Requires Engine v2"}
                  </span>
                </div>

                <div className="v2-telemetry-item">
                  <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Percent size={11} color="#34d399" /> Zero-Upfront PnL-Share
                  </span>
                  <strong className="mono">
                    {engineState?.total_pnl_share_fees_usd !== undefined
                      ? formatUsd8(engineState.total_pnl_share_fees_usd)
                      : "—"}
                  </strong>
                  <span className="text-muted">
                    {engineState?.total_pnl_share_fees_usd !== undefined ? "Win-share fees collected" : "Requires Engine v2"}
                  </span>
                </div>

                <div className="v2-telemetry-item">
                  <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <ShieldCheck size={11} color="var(--cyan)" /> Skew Rebate Pool &amp; Paid
                  </span>
                  <strong className="mono">
                    {vaultState?.loss_rebate_ausdc !== undefined
                      ? `${formatToken6(vaultState.loss_rebate_ausdc)} ${stableSym}`
                      : engineState?.loss_rebate_ausdc !== undefined
                        ? `${formatToken6(engineState.loss_rebate_ausdc)} ${stableSym}`
                        : "—"}
                  </strong>
                  <span className="text-muted">
                    {engineState?.total_loss_rebates_usd !== undefined
                      ? `Waived ${formatUsd8(engineState.total_skew_fee_waived_usd ?? 0)} · Maker ${formatUsd8(engineState.total_maker_rebates_usd ?? 0)} · Loss ${formatUsd8(engineState.total_loss_rebates_usd)}`
                      : "Requires Engine v2"}
                  </span>
                </div>

                <div className="v2-telemetry-item">
                  <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Scissors size={11} color="var(--warn)" /> Soft Partial Liquidation
                  </span>
                  <strong className="mono">
                    {engineState?.total_soft_liq_closed_usd !== undefined
                      ? formatCompactUsd8(engineState.total_soft_liq_closed_usd)
                      : "—"}
                  </strong>
                  <span className="text-muted">
                    {engineState?.total_soft_liq_count !== undefined
                      ? `${engineState.total_soft_liq_count} partial trims`
                      : "Requires Engine v2"}
                  </span>
                </div>

                <div className="v2-telemetry-item">
                  <span className="stat-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Layers size={11} color="var(--brand-tint)" /> Two-Tranche Vault Split
                  </span>
                  <strong className="mono">
                    {vaultState?.salp_total_supply !== undefined
                      ? `${formatToken6(vaultState.senior_pool_ausdc ?? 0)} / ${formatToken6(vaultState.junior_pool_ausdc ?? 0)}`
                      : "—"}
                  </strong>
                  <span className="text-muted">
                    {vaultState?.salp_total_supply !== undefined
                      ? `Senior / Junior ${stableSym} · Min cushion ${((vaultState.min_junior_ratio_bps ?? 2000) / 100).toFixed(0)}%`
                      : "Single-tranche v1 ALP"}
                  </span>
                </div>

                {engineState?.lp_commit_required !== undefined && (
                  <>
                    <div className="v2-telemetry-item">
                      <span className="stat-label">2-Phase LP Queue</span>
                      <strong className="mono">
                        {engineState.pending_lp_request_count ?? 0} Pending
                      </strong>
                      <span className="text-muted">
                        ≥{engineState.lp_min_delay_blocks ?? 1} blk · ≤{engineState.lp_max_tick_offset_sec ?? 6}s · {engineState.lp_max_settle_window_sec ?? 45}s win
                      </span>
                    </div>

                    <div className="v2-telemetry-item">
                      <span className="stat-label">Signed RFQ (ASTROPERP_RFQ_V1)</span>
                      <strong className="mono">
                        {engineState.total_rfq_volume_usd !== undefined ? formatCompactUsd8(engineState.total_rfq_volume_usd) : "$0"}
                      </strong>
                      <span className="text-muted">
                        {engineState.rfq_enabled ? `Live (${engineState.rfq_taker_fee_bps ?? 2}/${engineState.rfq_maker_fee_bps ?? 1} bp · ${engineState.total_rfq_count ?? 0} fills)` : "RFQ Paused"}
                      </span>
                    </div>

                    <div className="v2-telemetry-item">
                      <span className="stat-label">ugnot Isolated Reserve &amp; OI</span>
                      <strong className="mono">
                        {formatToken6(vaultState?.ugnot_reserve_ausdc ?? engineState.ugnot_reserve_ausdc ?? 0, 0)} {stableSym}
                      </strong>
                      <span className="text-muted">
                        OI {formatCompactUsd8(engineState.total_ugnot_oi_usd ?? 0)} · Cap {(engineState.max_ugnot_oi_bps ?? 2000) / 100}% LP
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card-panel">
              <div className="pane-bar">
                <strong style={{ fontSize: 12 }}>AstroOracle v2 Feeds (Live Bolt + On-Chain State)</strong>
                <span className="mono pos-long" style={{ fontSize: 11 }}>
                  Quorum {oracleState ? `${oracleState.threshold}/${oracleState.signer_count}` : "—"}
                </span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Feed</th>
                      <th>Bolt Mark</th>
                      <th>Spread (bps)</th>
                      <th>Age</th>
                      <th>On-Chain Round</th>
                      <th>Dev Cap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feedRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="empty-cell">
                          Loading AstroOracle feeds...
                        </td>
                      </tr>
                    ) : (
                      feedRows.map((fid) => {
                        const tk = ticksByFeed[fid];
                        const oc = onChainByFeed.get(fid);
                        const age = tk ? Math.max(0, nowSec - tk.timestamp) : null;
                        const spread =
                          tk && tk.mark_price > 0
                            ? (((tk.ask_price - tk.bid_price) / tk.mark_price) * 10_000).toFixed(2)
                            : "—";
                        return (
                          <tr key={fid}>
                            <td style={{ fontWeight: 600 }}>{fid}</td>
                            <td className="mono">{tk ? formatPrice(tk.mark_price) : oc ? `$${oc.formatted_price}` : "—"}</td>
                            <td className="mono text-secondary">{spread}</td>
                            <td className="mono" style={{ color: age !== null && age <= 6 ? "var(--long)" : "var(--warn)" }}>
                              {age !== null ? `${age}s` : "—"}
                            </td>
                            <td className="mono text-secondary">
                              {oc ? `${formatPriceNum(oc.price / 1e8)} (#${oc.round_id})` : "—"}
                            </td>
                            <td className="mono text-muted">
                              {oc?.effective_max_deviation_bps ? `${oc.effective_max_deviation_bps} bps` : "—"}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card-panel">
              <div className="pane-bar">
                <strong style={{ fontSize: 12 }}>Deployed Realms ({network.chainId})</strong>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  Namespace {network.engineRealm.split("/")[2]?.slice(0, 10)}...
                </span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Realm Path / Package Addr</th>
                      <th style={{ textAlign: "right" }}>Links</th>
                    </tr>
                  </thead>
                  <tbody>
                    {realms.map((r) => {
                      const realmUrl = safeHttpUrl(
                        `${network.gnowebUrl.trim().replace(/\/+$/, "")}/${r.path.replace(/^gno\.land\//, "")}`
                      );
                      return (
                      <tr key={r.label}>
                        <td style={{ fontWeight: 500 }}>{r.label}</td>
                        <td style={{ whiteSpace: "normal", wordBreak: "break-all" }}>
                          <div className="mono" style={{ fontSize: 11 }}>
                            {r.path}
                          </div>
                          {r.addr && (
                            <div className="mono text-muted" style={{ fontSize: 10 }}>
                              SelfAddress: {r.addr}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              className="btn-ghost"
                              onClick={() => void copyValue(r.path, r.path)}
                              title="Copy realm path"
                            >
                              {copiedPath === r.path ? <Check size={11} /> : <Copy size={11} />}
                            </button>
                            {realmUrl && (
                              <a
                                className="btn-ghost"
                                href={realmUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open in gnoweb"
                              >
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
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={`solv-verdict-banner ${(solvency?.backing_ratio_bps ?? 0) >= 10_000 ? "" : "is-watch"}`}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <ShieldCheck size={15} color={(solvency?.backing_ratio_bps ?? 0) >= 10_000 ? "var(--long)" : "var(--warn)"} />
                <strong style={{ fontSize: 13 }}>
                  {(solvency?.backing_ratio_bps ?? 0) >= 10_000 ? ms.solvVerdictSolvent : ms.solvVerdictWatch}
                </strong>
                {solvency && (
                  <span className="badge-soft badge-long mono">
                    {(solvency.backing_ratio_bps / 100).toFixed(2)}%
                  </span>
                )}
              </div>
              <span className="mono text-secondary" style={{ fontSize: 11.5 }}>
                {ms.solvFormulaLabel}
                {solvency
                  ? ` (${formatUsd8(solvency.total_assets_usd)} >= ${formatUsd8(solvency.pool_equity_usd)})`
                  : ""}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void copyValue("solv-qeval", `vm/qeval ${network.engineRealm}.ExportSolvencyStatelessJSON("")`)
              }
            >
              {copiedPath === "solv-qeval" ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedPath === "solv-qeval" ? ms.copiedJson : ms.copyQevalBtn}</span>
            </button>
          </div>

          <div className="vault-hero-banner">
            <div className="vault-hero-copy">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="v2-pill cow">ASTRO_POR_V1</span>
                <span className="badge-soft badge-long">
                  Backing {solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—"}
                </span>
                {solvency && (() => {
                  const iso = formatUtcIso(solvency.timestamp);
                  return (
                    <span className="mono text-muted" style={{ fontSize: 11 }}>
                      Block #{solvency.block_height} · {iso === "—" ? "—" : `${iso.replace("T", " ").slice(0, 19)} UTC`}
                    </span>
                  );
                })()}
              </div>
              <h2>{ms.solvTitle}</h2>
              <p className="text-secondary" style={{ margin: 0, fontSize: 12.5 }}>
                <span className="mono">ExportSolvencyStatelessJSON("")</span>
              </p>
              {clientDigest && (
                <div className="mono text-muted" style={{ fontSize: 11, wordBreak: "break-all" }}>
                  SHA-256: {clientDigest}
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!solvency}
                onClick={() => {
                  if (!solvency) return;
                  void copyValue("solvency-json", JSON.stringify(solvency, null, 2));
                }}
              >
                {copiedPath === "solvency-json" ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedPath === "solvency-json" ? ms.copiedJson : ms.copyProofJson}</span>
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={!solvency} onClick={handleDownloadSolvency}>
                <Download size={12} />
                <span>{ms.downloadJson}</span>
              </button>
            </div>
          </div>

          <div className="card-panel">
            <div className="pane-bar">
              <strong style={{ fontSize: 12 }}>{formatStableLabel(ms.stackTitle, stableSym)}</strong>
              <span className="mono text-secondary" style={{ fontSize: 11 }}>
                Total Reserves {formatToken6((seniorAusdc + juniorAusdc + insuranceAusdc + rebateAusdc + ugnotReserveAusdc) * 1e6)} {stableSym}
              </span>
            </div>
            <div className="card-panel-body">
              <div className="solv-stack-bar" aria-label="Solvency reserve capital stack">
                <div style={{ width: `${(seniorAusdc / stackTotal) * 100}%`, background: "#34d399" }} title="Senior sALP" />
                <div style={{ width: `${(juniorAusdc / stackTotal) * 100}%`, background: "var(--brand-light)" }} title="Junior ALP" />
                <div style={{ width: `${(insuranceAusdc / stackTotal) * 100}%`, background: "var(--warn)" }} title="Insurance Fund" />
                <div style={{ width: `${(rebateAusdc / stackTotal) * 100}%`, background: "var(--cyan)" }} title="Skew Rebate Pool" />
                {ugnotReserveAusdc > 0 && (
                  <div style={{ width: `${(ugnotReserveAusdc / stackTotal) * 100}%`, background: "#a78bfa" }} title="ugnot Isolated Reserve" />
                )}
              </div>

              <div className="alloc-legend">
                <div className="alloc-legend-item">
                  <span className="alloc-dot" style={{ background: "#34d399" }} />
                  <span className="text-secondary">Senior sALP</span>
                  <strong className="mono">${seniorAusdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
                </div>
                <div className="alloc-legend-item">
                  <span className="alloc-dot" style={{ background: "var(--brand-light)" }} />
                  <span className="text-secondary">Junior ALP</span>
                  <strong className="mono">${juniorAusdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
                </div>
                <div className="alloc-legend-item">
                  <span className="alloc-dot" style={{ background: "var(--warn)" }} />
                  <span className="text-secondary">Insurance Fund</span>
                  <strong className="mono">${insuranceAusdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
                </div>
                <div className="alloc-legend-item">
                  <span className="alloc-dot" style={{ background: "var(--cyan)" }} />
                  <span className="text-secondary">Skew Rebate Pool</span>
                  <strong className="mono">${rebateAusdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
                </div>
                {ugnotReserveAusdc > 0 && (
                  <div className="alloc-legend-item">
                    <span className="alloc-dot" style={{ background: "#a78bfa" }} />
                    <span className="text-secondary">ugnot Reserve</span>
                    <strong className="mono">${ugnotReserveAusdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</strong>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card-panel">
            <div className="pane-bar">
              <strong style={{ fontSize: 12 }}>{ms.balanceSheetTitle}</strong>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                CLI PoR binary: go run ./cmd/astro-solvency (offchain)
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Account Line</th>
                    <th>Side</th>
                    <th>Live Value</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Total Verified Assets</td>
                    <td><span className="badge-soft badge-long">ASSET</span></td>
                    <td className="mono">{solvency ? formatUsd8(solvency.total_assets_usd) : "—"}</td>
                    <td className="text-secondary">
                      Combined vault {stableSym} holdings plus valued native GNOT margin (oracle-priced).
                    </td>
                  </tr>
                  <tr>
                    <td>LP Pool Equity (Senior + Junior)</td>
                    <td><span className="badge-soft">LIABILITY / LP</span></td>
                    <td className="mono">{solvency ? formatUsd8(solvency.pool_equity_usd) : "—"}</td>
                    <td className="text-secondary">Backing Senior sALP and Junior ALP liquidity shares.</td>
                  </tr>
                  <tr>
                    <td>Insurance Fund</td>
                    <td><span className="badge-soft">RESERVE</span></td>
                    <td className="mono">{solvency ? formatUsd8(solvency.insurance_usd) : "—"}</td>
                    <td className="text-secondary">Backstops bad debt ahead of ALP tranche drawdowns.</td>
                  </tr>
                  <tr>
                    <td>Skew Loss Rebate Pool</td>
                    <td><span className="badge-soft">RESERVE</span></td>
                    <td className="mono">{solvency ? formatUsd8(solvency.loss_rebate_usd ?? 0) : "—"}</td>
                    <td className="text-secondary">Dedicated pool paying counter-skew maker &amp; loss rebates.</td>
                  </tr>
                  {ugnotReserveRaw6 > 0 && (
                    <tr>
                      <td>ugnot Isolated Reserve</td>
                      <td><span className="badge-soft">RESERVE</span></td>
                      <td className="mono">{formatToken6(ugnotReserveRaw6)} {stableSym}</td>
                      <td className="text-secondary">
                        Dedicated {stableSym} buffer isolating native GNOT-collateral PnL ahead of LP equity &amp; Insurance.
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td>Trader Margin + Pending Commits</td>
                    <td><span className="badge-soft">LIABILITY</span></td>
                    <td className="mono">
                      {solvency ? formatUsd8(solvency.trader_margins_usd + solvency.pending_usd) : "—"}
                    </td>
                    <td className="text-secondary">Locked isolated collateral + unexecuted commit escrows.</td>
                  </tr>
                  <tr>
                    <td>Net Trader Unrealized PnL</td>
                    <td><span className="badge-soft">DYNAMIC</span></td>
                    <td className="mono">{solvency ? formatUsd8(solvency.net_trader_upnl_usd || "0") : "—"}</td>
                    <td className="text-secondary">Live net mark-to-market obligation across all open positions.</td>
                  </tr>
                  <tr>
                    <td>Protocol Fees &amp; Keeper Treasury</td>
                    <td><span className="badge-soft">RESERVE</span></td>
                    <td className="mono">
                      {solvency ? `${formatUsd8(solvency.protocol_fees_usd)} · ${formatToken6(solvency.treasury_ugnot)} GNOT` : "—"}
                    </td>
                    <td className="text-secondary">Accrued protocol fee share and native GNOT bounty treasury.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid-2">
            <div className="card-panel">
              <div className="pane-bar">
                <strong style={{ fontSize: 12 }}>{ms.liqEventsTitle}</strong>
                <span className="v2-pill soft">
                  {engineState?.total_soft_liq_count ?? 0} total soft trims
                </span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Market</th>
                      <th>Mode</th>
                      <th>Size Closed</th>
                      <th style={{ textAlign: "right" }}>Block</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liqEvents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="empty-cell">
                          No liquidation events in the recent buffer (cumulative soft trims:{" "}
                          <span className="mono">{engineState?.total_soft_liq_count ?? 0}</span> · closed{" "}
                          <span className="mono">
                            {engineState?.total_soft_liq_closed_usd !== undefined
                              ? formatUsd8(engineState.total_soft_liq_closed_usd)
                              : "$0.00"}
                          </span>
                          ).
                        </td>
                      </tr>
                    ) : (
                      liqEvents.map((t, idx) => (
                        <tr key={`liq-${t.order_id}-${t.order_type || "L"}-${t.block_height}-${idx}`}>
                          <td style={{ fontWeight: 600 }}>{t.market_id}</td>
                          <td>
                            <span
                              className={`v2-pill ${
                                t.order_type === "SOFT_LIQ" || (t.clearing_mode ?? "").includes("SOFT") ? "soft" : "cow"
                              }`}
                            >
                              {t.clearing_mode || t.order_type}
                            </span>
                          </td>
                          <td className="mono">{formatUsd8(t.size_usd)}</td>
                          <td className="mono text-muted" style={{ textAlign: "right" }}>
                            #{t.block_height}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card-panel">
              <div className="pane-bar">
                <strong style={{ fontSize: 12 }}>{ms.signersTitle}</strong>
                <span className="mono pos-long" style={{ fontSize: 11 }}>
                  Threshold {oracleState ? `${oracleState.threshold} / ${oracleState.signer_count}` : "—"}
                </span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Signer Label</th>
                      <th>Public Key (Hex)</th>
                      <th style={{ textAlign: "right" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(oracleState?.signers ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={3} className="empty-cell">
                          Loading on-chain Ed25519 signer set...
                        </td>
                      </tr>
                    ) : (
                      (oracleState?.signers ?? []).map((s) => (
                        <tr key={s.pub_key_hex}>
                          <td style={{ fontWeight: 600 }}>{s.label || "Signer"}</td>
                          <td className="mono text-secondary">
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              <span>{s.pub_key_hex.slice(0, 14)}...{s.pub_key_hex.slice(-8)}</span>
                              <button
                                type="button"
                                className="btn-ghost"
                                title="Copy public key"
                                onClick={() => void copyValue(s.pub_key_hex, s.pub_key_hex)}
                              >
                                {copiedPath === s.pub_key_hex ? <Check size={10} /> : <Copy size={10} />}
                              </button>
                            </div>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <span className={`badge-soft ${s.active ? "badge-long" : "badge-short"}`}>
                              {s.active ? "ACTIVE" : "INACTIVE"}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
