import { Check, ShieldCheck, Vault } from "lucide-react";
import { useState } from "react";
import { executeContractMessagesViaAdena } from "../lib/adena";
import {
  ceilDiv,
  computeTrancheEquitiesUsd,
  formatCompactUsd8,
  formatFixedFloor,
  formatToken6,
  formatUsd8,
  parseDecimalToBigInt,
  toSafeBigInt,
} from "../lib/perpMath";
import type {
  BoltTickFrame,
  EngineState,
  MarketInfo,
  NetworkConfig,
  SolvencySnapshot,
  VaultState,
  VaultTranche,
} from "../types/perp";

interface VaultViewProps {
  network: NetworkConfig;
  account: string;
  ausdcBalance: number;
  markets: MarketInfo[];
  vault?: VaultState;
  engineState?: EngineState;
  solvency?: SolvencySnapshot;
  ticksByFeed: Record<string, BoltTickFrame>;
  onActionDone: (msg: string) => void;
  onError: (err: string) => void;
}

export function VaultView({
  network,
  account,
  ausdcBalance,
  markets,
  vault,
  engineState,
  solvency,
  ticksByFeed,
  onActionDone,
  onError,
}: VaultViewProps) {
  const [selectedTranche, setSelectedTranche] = useState<VaultTranche>("JUNIOR");
  const [depositAmt, setDepositAmt] = useState("1000");
  const [withdrawShares, setWithdrawShares] = useState("500");
  const [rebalanceAusdc, setRebalanceAusdc] = useState("10");
  const [busy, setBusy] = useState(false);

  const trancheEnabled = vault?.salp_total_supply !== undefined;
  const isV2Engine = engineState?.total_cow_matched_usd !== undefined;

  function buildActiveBatch(): string {
    const seen = new Set<string>();
    const lines: string[] = [];
    const addFeed = (fid?: string) => {
      if (!fid || seen.has(fid)) return;
      const tk = ticksByFeed[fid];
      if (!tk?.packed_observations) {
        throw new Error(`Missing fresh Bolt tick for active feed ${fid}`);
      }
      seen.add(fid);
      lines.push(`${fid}|${tk.packed_observations}`);
    };
    for (const m of markets) {
      if (m.long_size_usd > 0 || m.short_size_usd > 0) {
        addFeed(m.feed_id);
        addFeed(m.quote_feed_id);
      }
    }
    return lines.join("\n");
  }

  const seniorPoolAusdc = trancheEnabled ? vault?.senior_pool_ausdc ?? 0 : 0;
  const juniorPoolAusdc = trancheEnabled ? vault?.junior_pool_ausdc ?? 0 : vault?.lp_pool_ausdc ?? 0;
  const totalTranchePoolAusdc = seniorPoolAusdc + juniorPoolAusdc;
  const seniorSupply = trancheEnabled ? vault?.salp_total_supply ?? 0 : 0;
  const juniorSupply = vault?.alp_total_supply ?? 0;
  const seniorFeeShareBps = vault?.senior_fee_share_bps ?? 3000;
  const juniorFeeShareBps = Math.max(0, 10_000 - seniorFeeShareBps);
  const seniorGainShareBps = vault?.senior_pnl_gain_share_bps ?? 2000;
  const juniorGainShareBps = Math.max(0, 10_000 - seniorGainShareBps);
  const minJuniorRatioBps = vault?.min_junior_ratio_bps ?? 2000;

  const netTraderUpnlUsd8 = toSafeBigInt(solvency?.net_trader_upnl_usd);
  const seniorPool6 = toSafeBigInt(Math.round(seniorPoolAusdc));
  const juniorPool6 = toSafeBigInt(Math.round(juniorPoolAusdc));
  const seniorSupply6 = toSafeBigInt(seniorSupply);
  const juniorSupply6 = toSafeBigInt(juniorSupply);
  const { seniorEqUsd8, juniorEqUsd8 } = computeTrancheEquitiesUsd({
    seniorPoolUsd8: seniorPool6 * 100n,
    juniorPoolUsd8: juniorPool6 * 100n,
    netTraderUpnlUsd8,
    seniorPnlGainShareBps: seniorGainShareBps,
    hasSenior: seniorSupply6 > 0n,
    hasJunior: juniorSupply6 > 0n,
  });

  const seniorNav = seniorSupply6 > 0n ? Number(seniorEqUsd8) / 1e8 / (Number(seniorSupply6) / 1e6) : 1.0;
  const juniorNav =
    juniorSupply6 > 0n
      ? Number(juniorEqUsd8) / 1e8 / (Number(juniorSupply6) / 1e6)
      : trancheEnabled
        ? 1.0
        : vault && vault.alp_total_supply > 0 && solvency
          ? solvency.pool_equity_usd / 1e8 / (vault.alp_total_supply / 1e6)
          : 1.0;

  const isSeniorSelected = selectedTranche === "SENIOR";
  const activeShareSymbol = isSeniorSelected ? "sALP" : "ALP";
  const activeShareNav = isSeniorSelected ? seniorNav : juniorNav;
  const activeSupply6 = isSeniorSelected ? seniorSupply6 : juniorSupply6;
  const activeEqUsd8 = isSeniorSelected ? seniorEqUsd8 : juniorEqUsd8;
  const activeEqAusdc6 = activeEqUsd8 > 0n ? activeEqUsd8 / 100n : 0n;
  const userActiveBalance = isSeniorSelected ? vault?.user_salp_balance ?? 0 : vault?.user_alp_balance ?? 0;
  const activeCooldownSec = isSeniorSelected
    ? vault?.senior_withdraw_cooldown_sec ?? vault?.withdraw_cooldown_sec ?? 900
    : vault?.withdraw_cooldown_sec ?? 900;
  const activeLastDeposit = isSeniorSelected ? vault?.user_senior_last_deposit ?? 0 : vault?.user_last_deposit ?? 0;

  const nowSec = Math.floor(Date.now() / 1000);
  const cooldownEnd = activeLastDeposit + activeCooldownSec;
  const cooldownRemain = vault && activeLastDeposit > 0 ? Math.max(0, cooldownEnd - nowSec) : 0;

  const parsedDeposit6 = parseDecimalToBigInt(depositAmt, 6);
  const depositAmt6 = parsedDeposit6 !== null && parsedDeposit6 > 0n ? parsedDeposit6 : 0n;
  const lpFeeBps = Math.max(0, Math.min(10_000, Math.trunc(vault?.lp_fee_bps ?? 20)));
  const lpFeeBpsBig = toSafeBigInt(lpFeeBps);
  const depositFee6 =
    depositAmt6 > 0n && activeSupply6 > 0n && lpFeeBpsBig > 0n
      ? ceilDiv(depositAmt6 * lpFeeBpsBig, 10_000n)
      : 0n;
  const netDepositAusdc6 = depositAmt6 > depositFee6 ? depositAmt6 - depositFee6 : 0n;
  const estMintShares6 =
    depositAmt6 > 0n
      ? activeSupply6 > 0n && activeEqAusdc6 > 0n
        ? (netDepositAusdc6 * activeSupply6) / activeEqAusdc6
        : netDepositAusdc6
      : 0n;

  const parsedWithdraw6 = parseDecimalToBigInt(withdrawShares, 6);
  const withdrawShares6 = parsedWithdraw6 !== null && parsedWithdraw6 > 0n ? parsedWithdraw6 : 0n;
  const grossWithdrawAusdc6 =
    withdrawShares6 > 0n && activeSupply6 > 0n && activeEqAusdc6 > 0n
      ? (withdrawShares6 * activeEqAusdc6) / activeSupply6
      : 0n;
  const withdrawFee6 =
    grossWithdrawAusdc6 > 0n && lpFeeBpsBig > 0n
      ? ceilDiv(grossWithdrawAusdc6 * lpFeeBpsBig, 10_000n)
      : 0n;
  const estNetWithdrawAusdc6 = grossWithdrawAusdc6 > withdrawFee6 ? grossWithdrawAusdc6 - withdrawFee6 : 0n;

  const seniorRatioPct =
    totalTranchePoolAusdc > 0 ? Math.max(0, Math.min(100, (seniorPoolAusdc / totalTranchePoolAusdc) * 100)) : 0;
  const juniorRatioPct = totalTranchePoolAusdc > 0 ? Math.max(0, 100 - seniorRatioPct) : 100;
  const minJuniorPct = minJuniorRatioBps / 100;
  const minJuniorBpsBig = toSafeBigInt(Math.max(0, minJuniorRatioBps));

  const depositCushionBreach = (() => {
    if (!trancheEnabled || !isSeniorSelected || minJuniorBpsBig <= 0n || depositAmt6 <= 0n) return false;
    const seniorAfter = seniorPool6 + netDepositAusdc6;
    const totalAfter = seniorAfter + juniorPool6;
    return seniorAfter > 0n && totalAfter > 0n && juniorPool6 * 10_000n < totalAfter * minJuniorBpsBig;
  })();

  const withdrawCushionBreach = (() => {
    if (!trancheEnabled || isSeniorSelected || minJuniorBpsBig <= 0n || grossWithdrawAusdc6 <= 0n) return false;
    if (seniorPool6 <= 0n) return false;
    const juniorAfter = juniorPool6 > grossWithdrawAusdc6 ? juniorPool6 - grossWithdrawAusdc6 : 0n;
    const totalAfter = seniorPool6 + juniorAfter;
    return totalAfter === 0n || juniorAfter * 10_000n < totalAfter * minJuniorBpsBig;
  })();

  const seniorDisabledV1 = isSeniorSelected && !trancheEnabled;

  async function depositLP() {
    if (!account || !vault?.self_address) return onError("Connect Adena Wallet first.");
    if (seniorDisabledV1) return onError("Deploy Engine v2 before depositing into Senior (sALP).");
    if (depositAmt6 <= 0n) return onError("Invalid deposit amount.");
    setBusy(true);
    try {
      const batch = buildActiveBatch();
      const amtStr = depositAmt6.toString(10);
      const func = trancheEnabled ? "DepositLPTranche" : "DepositLP";
      const args = trancheEnabled ? [selectedTranche, amtStr, batch] : [amtStr, batch];
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.ausdcRealm,
            func: "Approve",
            args: [vault.self_address, amtStr],
          },
          {
            caller: account,
            pkgPath: network.engineRealm,
            func,
            args,
          },
        ],
        memo: trancheEnabled ? `AstroPerp DepositLPTranche ${selectedTranche}` : "AstroPerp DepositLP",
      });
      onActionDone(`Deposited ${depositAmt} aUSDC into ${activeShareSymbol} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function withdrawLP() {
    if (!account) return onError("Connect Adena Wallet first.");
    if (seniorDisabledV1) return onError("Deploy Engine v2 before redeeming Senior (sALP).");
    if (withdrawShares6 <= 0n) return onError(`Invalid ${activeShareSymbol} shares.`);
    setBusy(true);
    try {
      const batch = buildActiveBatch();
      const sharesStr = withdrawShares6.toString(10);
      const rawMinOut = (estNetWithdrawAusdc6 * 9900n) / 10_000n;
      const minOutAusdc6 = estNetWithdrawAusdc6 > 0n ? (rawMinOut > 0n ? rawMinOut : 1n) : 0n;
      const minOutStr = minOutAusdc6.toString(10);
      const func = trancheEnabled ? "WithdrawLPTranche" : "WithdrawLP";
      const args = trancheEnabled
        ? [selectedTranche, sharesStr, minOutStr, batch]
        : [sharesStr, minOutStr, batch];
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.engineRealm,
            func,
            args,
          },
        ],
        memo: trancheEnabled ? `AstroPerp WithdrawLPTranche ${selectedTranche}` : "AstroPerp WithdrawLP",
      });
      onActionDone(`Withdrew ${withdrawShares} ${activeShareSymbol} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function buyTreasuryUgnot() {
    if (!account || !vault?.self_address) return onError("Connect Adena Wallet first.");
    const gnotTk = ticksByFeed["GNOT/USD"];
    if (!gnotTk?.packed_observations) return onError("Missing fresh GNOT/USD Bolt tick.");
    const amt6 = parseDecimalToBigInt(rebalanceAusdc, 6);
    if (amt6 === null || amt6 <= 0n) return onError("Invalid aUSDC amount.");
    const gnotPrice8 = toSafeBigInt(Math.round(gnotTk.mark_price));
    if (gnotPrice8 <= 0n) return onError("Invalid live GNOT/USD oracle price.");
    const discountBps = toSafeBigInt(Math.max(0, Math.min(9999, Math.trunc(vault?.rebalance_discount_bps ?? 50))));
    const discPrice8 = ceilDiv(gnotPrice8 * (10_000n - discountBps), 10_000n);
    if (discPrice8 <= 0n) return onError("Invalid discounted GNOT oracle price.");
    const estUgnotOut6 = (amt6 * 100n * 1_000_000n) / discPrice8;
    const rawMinUgnot = (estUgnotOut6 * 9900n) / 10_000n;
    const minUgnotOut6 = estUgnotOut6 > 0n ? (rawMinUgnot > 0n ? rawMinUgnot : 1n) : 1n;
    setBusy(true);
    try {
      const amtStr = amt6.toString(10);
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.ausdcRealm,
            func: "Approve",
            args: [vault.self_address, amtStr],
          },
          {
            caller: account,
            pkgPath: network.vaultRealm,
            func: "BuyTreasuryUgnot",
            args: [amtStr, minUgnotOut6.toString(10), gnotTk.packed_observations],
          },
        ],
        memo: "AstroPerp BuyTreasuryUgnot",
      });
      onActionDone(`Treasury rebalance swap submitted (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const totalReservedUSD = markets.reduce((acc, m) => acc + m.long_size_usd + m.short_size_usd, 0);
  const poolUSD = (vault?.lp_pool_ausdc ?? 0) * 100;
  const utilPct = poolUSD > 0 ? Math.min(100, (totalReservedUSD / poolUSD) * 100) : 0;
  const maxUtilPct = (vault?.max_utilization_bps ?? 8000) / 100;

  return (
    <div className="page-container">
      <div className="vault-hero-banner">
        <div className="vault-hero-copy">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Vault size={15} color="var(--brand-tint)" />
            <strong style={{ fontSize: 14 }}>AstroPerp Two-Tranche Liquidity Architecture</strong>
            <span className={`v2-pill ${trancheEnabled ? "v2" : "v1"}`}>
              {trancheEnabled ? "Engine v2 Live" : "v1 Preview"}
            </span>
          </div>
          <span className="text-secondary" style={{ fontSize: 12 }}>
            Choose protected senior yield (<strong>sALP</strong>) backed by a {minJuniorPct.toFixed(0)}%+ first-loss
            Junior buffer (<strong>ALP</strong>), paired with an automated Skew Loss Rebate Reserve.
          </span>
        </div>

        <div className="vault-hero-pills mono">
          <span className="v2-pill cow">
            <ShieldCheck size={11} />
            Backing {solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—"}
          </span>
          <span className="v2-pill rebate">
            Rebate Pool {vault ? formatToken6(vault.loss_rebate_ausdc ?? 0, 0) : "0"} aUSDC
          </span>
        </div>
      </div>

      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">LP Pool TVL (aUSDC)</span>
          <span className="kpi-val">{vault ? `${formatToken6(vault.lp_pool_ausdc)} aUSDC` : "—"}</span>
          <span className="kpi-sub">
            ALP: <span className="mono">{vault ? formatToken6(vault.alp_total_supply) : "—"}</span>
            {trancheEnabled && (
              <>
                {" · sALP: "}
                <span className="mono">{formatToken6(seniorSupply)}</span>
              </>
            )}
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{activeShareSymbol} Share Price</span>
          <span className="kpi-val">${activeShareNav.toFixed(4)}</span>
          <span className="kpi-sub">
            Your {activeShareSymbol}: <span className="mono">{vault ? formatToken6(userActiveBalance) : "0.00"}</span>
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Pool Utilization (Cap {maxUtilPct}%)</span>
          <span className="kpi-val">{utilPct.toFixed(2)}%</span>
          <div className="gauge-track">
            <div className="gauge-fill" style={{ width: `${utilPct}%` }} />
            <div className="gauge-cap-mark" style={{ left: `${maxUtilPct}%` }} title={`Cap ${maxUtilPct}%`} />
          </div>
          <span className="kpi-sub">
            OI Reserved: <span className="mono">{formatUsd8(totalReservedUSD)}</span>
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">Solvency & Insurance</span>
          <span className="kpi-val pos-long">
            {solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—"}
          </span>
          <span className="kpi-sub">
            Insurance: <span className="mono">{vault ? formatToken6(vault.insurance_ausdc) : "—"}</span>
            {" · Rebate: "}
            <span className="mono">{vault ? formatToken6(vault.loss_rebate_ausdc ?? 0) : "0.00"}</span>
          </span>
        </div>
      </div>

      <div className="card-panel">
        <div className="pane-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 12 }}>Two-Tranche Liquidity Vault (ALP-Junior & ALP-Senior)</strong>
            <span className={`v2-pill ${trancheEnabled ? "v2" : "v1"}`}>
              {trancheEnabled ? "Engine v2 Live" : "v1 Preview · Single-Tranche Pool"}
            </span>
          </div>
          <span className="mono text-muted" style={{ fontSize: 11 }}>
            Min Junior Cushion: {minJuniorPct.toFixed(0)}% · Active: {activeShareSymbol}
          </span>
        </div>

        <div className="card-panel-body" style={{ gap: 12 }}>
          <div className="v2-cushion-wrap">
            <div className="field-label" style={{ marginBottom: 6 }}>
              <span>
                Tranche Cushion Split (Junior {juniorRatioPct.toFixed(1)}% / Senior {seniorRatioPct.toFixed(1)}%)
              </span>
              <span className="mono text-muted" style={{ fontSize: 11 }}>
                Min Junior Guard: {minJuniorPct.toFixed(0)}%
              </span>
            </div>
            <div className="v2-cushion-bar" role="img" aria-label="Junior and Senior tranche ratio">
              <div className="v2-cushion-junior" style={{ width: `${juniorRatioPct}%` }} />
              <div className="v2-cushion-senior" style={{ width: `${seniorRatioPct}%` }} />
              {minJuniorRatioBps > 0 && (
                <div
                  className="v2-cushion-marker"
                  style={{ left: `${Math.min(98, Math.max(2, minJuniorPct))}%` }}
                  title={`Required min Junior ratio: ${minJuniorPct}%`}
                />
              )}
            </div>
          </div>

          <div className="v2-tranche-grid">
            <button
              type="button"
              className={`v2-tranche-card ${!isSeniorSelected ? "is-active is-junior" : ""}`}
              onClick={() => setSelectedTranche("JUNIOR")}
            >
              <div className="v2-tranche-head">
                <div>
                  {!isSeniorSelected && (
                    <span className="v2-check-dot" aria-hidden="true">
                      <Check size={10} />
                    </span>
                  )}
                  <strong>ALP-Junior · ALP</strong>
                  <span className="v2-pill pnl" style={{ marginLeft: 4 }}>
                    First-Loss · High Yield
                  </span>
                </div>
                <span className="mono" style={{ fontWeight: 600 }}>
                  ${juniorNav.toFixed(4)}
                </span>
              </div>
              <div className="v2-tranche-meta">
                <span>
                  TVL: <b className="mono">{formatToken6(juniorPoolAusdc)}</b> aUSDC
                </span>
                <span>
                  Your Bal: <b className="mono">{vault ? formatToken6(vault.user_alp_balance) : "0.00"}</b> ALP
                </span>
                <span>
                  Fee Split: <b>{(juniorFeeShareBps / 100).toFixed(0)}%</b> · PnL Gain:{" "}
                  <b>{(juniorGainShareBps / 100).toFixed(0)}%</b>
                </span>
                <span>
                  Loss Priority: <b>First-Loss</b> · Lock{" "}
                  <b>{Math.round((vault?.withdraw_cooldown_sec ?? 900) / 60)}m</b>
                </span>
              </div>
              <div className="gauge-track" style={{ height: 4 }}>
                <div className="gauge-fill" style={{ width: `${(juniorFeeShareBps / 100).toFixed(0)}%`, background: "var(--long)" }} />
              </div>
            </button>

            <button
              type="button"
              className={`v2-tranche-card ${isSeniorSelected ? "is-active is-senior" : ""}`}
              onClick={() => setSelectedTranche("SENIOR")}
            >
              <div className="v2-tranche-head">
                <div>
                  {isSeniorSelected && (
                    <span className="v2-check-dot is-senior" aria-hidden="true">
                      <Check size={10} />
                    </span>
                  )}
                  <strong>ALP-Senior · sALP</strong>
                  <span className="v2-pill cow" style={{ marginLeft: 4 }}>
                    Protected · Stable Yield
                  </span>
                </div>
                <span className="mono" style={{ fontWeight: 600 }}>
                  ${seniorNav.toFixed(4)}
                </span>
              </div>
              <div className="v2-tranche-meta">
                <span>
                  TVL: <b className="mono">{formatToken6(seniorPoolAusdc)}</b> aUSDC
                </span>
                <span>
                  Your Bal: <b className="mono">{vault ? formatToken6(vault.user_salp_balance ?? 0) : "0.00"}</b> sALP
                </span>
                <span>
                  Fee Split: <b>{(seniorFeeShareBps / 100).toFixed(0)}%</b> · PnL Gain:{" "}
                  <b>{(seniorGainShareBps / 100).toFixed(0)}%</b>
                </span>
                <span>
                  Loss Priority: <b>Senior Protected</b> · Lock{" "}
                  <b>
                    {Math.round((vault?.senior_withdraw_cooldown_sec ?? vault?.withdraw_cooldown_sec ?? 900) / 60)}m
                  </b>
                </span>
              </div>
              <div className="gauge-track" style={{ height: 4 }}>
                <div className="gauge-fill" style={{ width: `${(seniorFeeShareBps / 100).toFixed(0)}%` }} />
              </div>
            </button>
          </div>
        </div>
      </div>

      <div className="grid-3">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Deposit aUSDC → Mint {activeShareSymbol}</strong>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              {selectedTranche} · Fee {lpFeeBps / 100}%
            </span>
          </div>
          <div className="card-panel-body">
            <div className="field-group">
              <div className="field-label">
                <span>Amount</span>
                {account && (
                  <span
                    className="mono"
                    style={{ cursor: "pointer" }}
                    onClick={() => setDepositAmt(formatFixedFloor(toSafeBigInt(ausdcBalance), 6, 6))}
                  >
                    Wallet: {formatToken6(ausdcBalance)} aUSDC
                  </span>
                )}
              </div>
              <div className="input-box">
                <input value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)} />
                <span className="input-suffix">aUSDC</span>
              </div>
              <div className="ft-hint">
                Est. mint: <span className="mono">{formatToken6(estMintShares6)} {activeShareSymbol}</span>
              </div>
              {depositCushionBreach && (
                <div className="ft-hint is-warn">
                  Requires at least {minJuniorPct.toFixed(0)}% Junior cushion before adding more Senior liquidity.
                </div>
              )}
              {seniorDisabledV1 && (
                <div className="ft-hint is-warn">Deploy Engine v2 to mint sALP</div>
              )}
            </div>
            <button
              className="btn btn-primary"
              style={{ height: 36, width: "100%" }}
              disabled={busy || seniorDisabledV1 || depositCushionBreach}
              onClick={depositLP}
            >
              {seniorDisabledV1 ? "Deploy Engine v2 to mint sALP" : `Approve & Mint ${activeShareSymbol}`}
            </button>
          </div>
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Burn {activeShareSymbol} → Withdraw aUSDC</strong>
            <span className="mono" style={{ fontSize: 11, color: cooldownRemain > 0 ? "var(--warn)" : "var(--text-muted)" }}>
              {cooldownRemain > 0
                ? `Lock ${Math.ceil(cooldownRemain / 60)}m`
                : `Cooldown ${Math.round(activeCooldownSec / 60)}m`}
            </span>
          </div>
          <div className="card-panel-body">
            <div className="field-group">
              <div className="field-label">
                <span>Shares</span>
                {vault && (
                  <span
                    className="mono"
                    style={{ cursor: "pointer" }}
                    onClick={() => setWithdrawShares(formatFixedFloor(toSafeBigInt(userActiveBalance), 6, 6))}
                  >
                    Max: {formatToken6(userActiveBalance)} {activeShareSymbol}
                  </span>
                )}
              </div>
              <div className="input-box">
                <input value={withdrawShares} onChange={(e) => setWithdrawShares(e.target.value)} />
                <span className="input-suffix">{activeShareSymbol}</span>
              </div>
              <div className="ft-hint">
                Est. payout: <span className="mono">{formatToken6(estNetWithdrawAusdc6)} aUSDC</span>
              </div>
              {withdrawCushionBreach && (
                <div className="ft-hint is-warn">
                  Withdrawal would drop Junior cushion below {minJuniorPct.toFixed(0)}% minimum while Senior is active.
                </div>
              )}
              {seniorDisabledV1 && (
                <div className="ft-hint is-warn">Deploy Engine v2 to redeem sALP</div>
              )}
            </div>
            <button
              className="btn"
              style={{ height: 36, width: "100%" }}
              disabled={busy || seniorDisabledV1 || withdrawCushionBreach}
              onClick={withdrawLP}
            >
              {seniorDisabledV1 ? "Deploy Engine v2 to redeem sALP" : `Redeem ${activeShareSymbol}`}
            </button>
          </div>
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Treasury GNOT Rebalance</strong>
            <span className="badge-soft badge-long">{(vault?.rebalance_discount_bps ?? 50) / 100}% Discount</span>
          </div>
          <div className="card-panel-body">
            <div className="field-group">
              <div className="field-label">
                <span>Spend aUSDC</span>
                <span className="mono">
                  Treasury: {vault ? formatToken6(vault.treasury_ugnot) : "0"} GNOT
                </span>
              </div>
              <div className="input-box">
                <input value={rebalanceAusdc} onChange={(e) => setRebalanceAusdc(e.target.value)} />
                <span className="input-suffix">aUSDC</span>
              </div>
            </div>
            <button className="btn" style={{ height: 36, width: "100%" }} disabled={busy} onClick={buyTreasuryUgnot}>
              Swap aUSDC for Treasury GNOT
            </button>
          </div>
        </div>
      </div>

      <div className="card-panel">
        <div className="pane-bar">
          <strong style={{ fontSize: 12 }}>On-Chain Dual-Collateral Custody Buckets</strong>
          <span className="mono text-muted" style={{ fontSize: 11 }}>
            ugnot Factor: {(vault?.ugnot_factor_bps ?? 8500) / 100}%
            {isV2Engine && (
              <>
                {" · Waived "}
                {formatCompactUsd8(engineState?.total_skew_fee_waived_usd ?? 0)}
                {" · Maker "}
                {formatCompactUsd8(engineState?.total_maker_rebates_usd ?? 0)}
                {" · Loss Rebates "}
                {formatCompactUsd8(engineState?.total_loss_rebates_usd ?? 0)}
              </>
            )}
          </span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Bucket</th>
                <th>aUSDC (1e6)</th>
                <th>Native GNOT (1e6)</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>LP Pool Liquidity</td>
                <td className="mono">{vault ? formatToken6(vault.lp_pool_ausdc) : "—"}</td>
                <td className="mono text-muted">0.00</td>
                <td className="text-secondary">Counterparty liquidity backing ALP / sALP shares</td>
              </tr>
              {trancheEnabled && (
                <>
                  <tr>
                    <td style={{ paddingLeft: 24 }} className="text-secondary">
                      ↳ Senior Pool (sALP)
                    </td>
                    <td className="mono">{formatToken6(seniorPoolAusdc)}</td>
                    <td className="mono text-muted">0.00</td>
                    <td className="text-secondary">Protected senior LP liquidity ({(seniorFeeShareBps / 100).toFixed(0)}% fee share)</td>
                  </tr>
                  <tr>
                    <td style={{ paddingLeft: 24 }} className="text-secondary">
                      ↳ Junior Pool (ALP)
                    </td>
                    <td className="mono">{formatToken6(juniorPoolAusdc)}</td>
                    <td className="mono text-muted">0.00</td>
                    <td className="text-secondary">First-loss cushion LP liquidity ({(juniorFeeShareBps / 100).toFixed(0)}% fee share)</td>
                  </tr>
                </>
              )}
              <tr>
                <td>Active Trader Margin</td>
                <td className="mono">{vault ? formatToken6(vault.trader_margin_ausdc) : "—"}</td>
                <td className="mono">{vault ? formatToken6(vault.trader_margin_ugnot) : "—"}</td>
                <td className="text-secondary">Isolated margin locked in open positions</td>
              </tr>
              <tr>
                <td>Pending Commit Collateral</td>
                <td className="mono">{vault ? formatToken6(vault.pending_ausdc) : "—"}</td>
                <td className="mono">{vault ? formatToken6(vault.pending_ugnot) : "—"}</td>
                <td className="text-secondary">Escrowed collateral for pending/limit orders</td>
              </tr>
              <tr>
                <td>Skew Loss Rebate Pool</td>
                <td className="mono pos-long">{vault ? formatToken6(vault.loss_rebate_ausdc ?? 0) : "—"}</td>
                <td className="mono">—</td>
                <td className="text-secondary">
                  {vault?.loss_rebate_share_bps !== undefined
                    ? `Funded by ${(vault.loss_rebate_share_bps / 100).toFixed(1)}% of aUSDC fees + crowded funding to rebate counter-skew losses`
                    : "Counter-skew loss rebate reserve (Engine v2 pool)"}
                </td>
              </tr>
              <tr>
                <td>Insurance Fund</td>
                <td className="mono pos-long">{vault ? formatToken6(vault.insurance_ausdc) : "—"}</td>
                <td className="mono">—</td>
                <td className="text-secondary">First-loss buffer absorbing liquidation shortfalls</td>
              </tr>
              <tr>
                <td>Treasury / Protocol Fees</td>
                <td className="mono">{vault ? formatToken6(vault.protocol_fees_ausdc) : "—"}</td>
                <td className="mono">{vault ? formatToken6(vault.treasury_ugnot) : "—"}</td>
                <td className="text-secondary">Protocol fees & ugnot rebalance inventory</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
