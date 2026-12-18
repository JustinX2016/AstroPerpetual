import { AlertTriangle, Check, Clock, ShieldCheck, Vault } from "lucide-react";
import { useEffect, useState } from "react";
import { executeContractMessagesViaAdena } from "../lib/adena";
import { useI18n } from "../lib/i18n";
import { fetchBoltTickAfter } from "../lib/oracle";
import {
  ceilDiv,
  computeEffectiveTrancheShareBps,
  computeTrancheEquitiesUsd,
  computeVaultUtilization,
  formatCompactUsd8,
  formatFixedFloor,
  formatStableLabel,
  formatToken6,
  formatUsd8,
  parseDecimalToBigInt,
  quoteTokenSymbol,
  toSafeBigInt,
} from "../lib/perpMath";
import { safeHttpUrl } from "../lib/url";
import type {
  BoltTickFrame,
  EngineState,
  LPRequestInfo,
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
  ugnotBalance?: number;
  markets: MarketInfo[];
  vault?: VaultState;
  engineState?: EngineState;
  solvency?: SolvencySnapshot;
  lpRequests?: LPRequestInfo[];
  userUnpaidClaimAusdc?: number;
  minExecFeeUgnot?: number;
  blockHeight?: number;
  blockTime?: number;
  ticksByFeed: Record<string, BoltTickFrame>;
  onActionDone: (msg: string) => void;
  onError: (err: string) => void;
}

export function VaultView({
  network,
  account,
  ausdcBalance,
  ugnotBalance,
  markets,
  vault,
  engineState,
  solvency,
  lpRequests = [],
  userUnpaidClaimAusdc = 0,
  minExecFeeUgnot = 1_200_000,
  blockHeight = 0,
  blockTime = Math.floor(Date.now() / 1000),
  ticksByFeed,
  onActionDone,
  onError,
}: VaultViewProps) {
  const { m } = useI18n();
  const mv = m.dapp.vault;
  const stableSym = quoteTokenSymbol(network);
  const safeMintUrl = safeHttpUrl(network.mintStableUrl);
  const [selectedTranche, setSelectedTranche] = useState<VaultTranche>("JUNIOR");
  const [deskTab, setDeskTab] = useState<"deposit" | "withdraw" | "rebalance">("deposit");
  const [depositAmt, setDepositAmt] = useState("1000");
  const [withdrawShares, setWithdrawShares] = useState("500");
  const [rebalanceAusdc, setRebalanceAusdc] = useState("10");
  const [simDepositUsd, setSimDepositUsd] = useState("2500");
  const [simTranche, setSimTranche] = useState<VaultTranche>("SENIOR");
  const [simScenario, setSimScenario] = useState<"lose" | "flat" | "win">("lose");
  const [busy, setBusy] = useState(false);

  const trancheEnabled = vault?.salp_total_supply !== undefined;
  const isV2Engine = engineState?.total_cow_matched_usd !== undefined;
  const isV3Queue = engineState?.lp_commit_required === true;
  const supportsQueue = engineState?.lp_commit_required !== undefined;
  const insufficientKeeperGnot =
    isV3Queue && Boolean(account) && ugnotBalance !== undefined && ugnotBalance < minExecFeeUgnot;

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
    for (const mkt of markets) {
      if (mkt.long_size_usd > 0 || mkt.short_size_usd > 0) {
        addFeed(mkt.feed_id);
        addFeed(mkt.quote_feed_id);
      }
    }
    return lines.join("\n");
  }

  async function buildPostCommitBatch(commitTime: number, maxOffsetSec: number): Promise<string> {
    const seen = new Set<string>();
    const lines: string[] = [];
    const feedsNeeded: string[] = [];
    for (const mkt of markets) {
      if (mkt.long_size_usd > 0 || mkt.short_size_usd > 0) {
        if (mkt.feed_id && !seen.has(mkt.feed_id)) {
          seen.add(mkt.feed_id);
          feedsNeeded.push(mkt.feed_id);
        }
        if (mkt.quote_feed_id && !seen.has(mkt.quote_feed_id)) {
          seen.add(mkt.quote_feed_id);
          feedsNeeded.push(mkt.quote_feed_id);
        }
      }
    }
    const ticks = await Promise.all(
      feedsNeeded.map(async (fid) => ({
        fid,
        tk: await fetchBoltTickAfter(network, fid, commitTime, commitTime + Math.max(1, maxOffsetSec)),
      }))
    );
    for (const item of ticks) {
      lines.push(`${item.fid}|${item.tk.packed_observations}`);
    }
    return lines.join("\n");
  }

  const seniorPoolAusdc = trancheEnabled ? vault?.senior_pool_ausdc ?? 0 : 0;
  const juniorPoolAusdc = trancheEnabled ? vault?.junior_pool_ausdc ?? 0 : vault?.lp_pool_ausdc ?? 0;
  const totalTranchePoolAusdc = seniorPoolAusdc + juniorPoolAusdc;
  const seniorSupply = trancheEnabled ? vault?.salp_total_supply ?? 0 : 0;
  const juniorSupply = vault?.alp_total_supply ?? 0;
  // P1 TVL-weighted multipliers: Senior default 0.5x fee (5000) & 0.3x gain (3000) vs Junior 1.0x (10000)
  const seniorFeeWeightBps = vault?.senior_fee_share_bps ?? 5000;
  const seniorGainWeightBps = vault?.senior_pnl_gain_share_bps ?? 3000;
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
    seniorPnlGainShareBps: seniorGainWeightBps,
    hasSenior: seniorSupply6 > 0n,
    hasJunior: juniorSupply6 > 0n,
  });

  const feeShareInfo = computeEffectiveTrancheShareBps({
    seniorPool: seniorPool6,
    juniorPool: juniorPool6,
    seniorWeightBps: toSafeBigInt(seniorFeeWeightBps),
    minJuniorRatioBps: toSafeBigInt(minJuniorRatioBps),
    hasSenior: seniorSupply6 > 0n,
    hasJunior: juniorSupply6 > 0n,
  });
  const gainShareInfo = computeEffectiveTrancheShareBps({
    seniorPool: seniorPool6,
    juniorPool: juniorPool6,
    seniorWeightBps: toSafeBigInt(seniorGainWeightBps),
    minJuniorRatioBps: 0n,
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

  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const cooldownEnd = activeLastDeposit + activeCooldownSec;
  const cooldownRemain = vault && activeLastDeposit > 0 ? Math.max(0, cooldownEnd - nowSec) : 0;

  useEffect(() => {
    if (cooldownRemain <= 0) return;
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, [cooldownRemain > 0]);

  const parsedDeposit6 = parseDecimalToBigInt(depositAmt, 6);
  const depositAmt6 = parsedDeposit6 !== null && parsedDeposit6 > 0n ? parsedDeposit6 : 0n;
  const depositInsufficientBal = Boolean(account && depositAmt6 > toSafeBigInt(ausdcBalance));
  const depositPaused = Boolean(vault?.paused || vault?.close_only || engineState?.paused || engineState?.close_only);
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
  const totalUnpaidClaims6 = vault?.total_unpaid_claims_ausdc ?? 0;
  const withdrawBlockedByClaims = totalUnpaidClaims6 > 0;

  // Dual Utilization: Net Skew <= 80%, Gross OI <= 160%
  const util = computeVaultUtilization(markets, vault?.lp_pool_ausdc ?? 0, vault?.max_utilization_bps ?? 8000);
  const maxNetUtilPct = (vault?.max_utilization_bps ?? 8000) / 100;
  const maxGrossUtilPct = maxNetUtilPct * 2;

  // P1 Protocol Fee Split: 55% LP / 25% Treasury / 15% Insurance / 5% Loss Rebate (adaptive via vault bps)
  const lossRebateSplitBps = vault?.loss_rebate_share_bps ?? 500;
  const treasurySplitBps = vault?.protocol_fee_share_bps ?? 2500;
  const insuranceSplitBps = vault?.insurance_share_bps ?? 1500;
  const lpSplitBps = Math.max(0, 10_000 - lossRebateSplitBps - treasurySplitBps - insuranceSplitBps);

  // P2 ugnot Risk Isolation & Reserve metrics
  const ugnotReserve6 = vault?.ugnot_reserve_ausdc ?? engineState?.ugnot_reserve_ausdc ?? 0;
  const ugnotReserveTarget6 = vault?.ugnot_reserve_target_ausdc ?? engineState?.ugnot_reserve_target_ausdc ?? 0;
  const ugnotReservePct =
    ugnotReserveTarget6 > 0 ? Math.min(100, (ugnotReserve6 / ugnotReserveTarget6) * 100) : 0;
  const totalUgnotOiUsd8 =
    engineState?.total_ugnot_oi_usd ??
    markets.reduce((acc, mkt) => acc + (mkt.long_ugnot_size_usd ?? 0) + (mkt.short_ugnot_size_usd ?? 0), 0);
  const maxUgnotOiBps = vault?.max_ugnot_oi_bps ?? engineState?.max_ugnot_oi_bps ?? 0;
  const maxUgnotOiUsd8 =
    maxUgnotOiBps > 0 && vault ? ((vault.lp_pool_ausdc * 100) * maxUgnotOiBps) / 10_000 : 0;
  const ugnotOiCapPct = maxUgnotOiUsd8 > 0 ? Math.min(100, (totalUgnotOiUsd8 / maxUgnotOiUsd8) * 100) : 0;
  const maxTreasuryUgnot6 = vault?.max_treasury_ugnot ?? engineState?.max_treasury_ugnot ?? 0;
  const treasuryUgnot6 = vault?.treasury_ugnot ?? 0;
  const ugnotOpensPaused = maxTreasuryUgnot6 > 0 && treasuryUgnot6 >= maxTreasuryUgnot6;
  const treasuryCapPct = maxTreasuryUgnot6 > 0 ? Math.min(100, (treasuryUgnot6 / maxTreasuryUgnot6) * 100) : 0;

  async function depositLP() {
    if (!account || !vault?.self_address) return onError("Connect Adena Wallet first.");
    if (seniorDisabledV1) return onError("Switch to Mainnet or Onyx v3 to mint sALP.");
    if (depositAmt6 <= 0n) return onError("Invalid deposit amount.");
    setBusy(true);
    try {
      const amtStr = depositAmt6.toString(10);
      if (isV3Queue) {
        const execFee = toSafeBigInt(minExecFeeUgnot || 1_200_000);
        const minSharesOut =
          activeSupply6 > 0n && estMintShares6 > 0n ? (estMintShares6 * 9950n) / 10_000n : 0n;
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
              func: "RequestLPDeposit",
              send: `${execFee.toString(10)}ugnot`,
              args: [selectedTranche, amtStr, minSharesOut.toString(10)],
            },
          ],
          memo: `AstroPerp RequestLPDeposit ${selectedTranche}`,
        });
        onActionDone(
          `Queued deposit of ${depositAmt} ${stableSym} → ${activeShareSymbol} (${hash}). Keeper settles next block.`
        );
      } else {
        const batch = buildActiveBatch();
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
        onActionDone(`Deposited ${depositAmt} ${stableSym} into ${activeShareSymbol} (${hash})`);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function withdrawLP() {
    if (!account) return onError("Connect Adena Wallet first.");
    if (seniorDisabledV1) return onError("Switch to Mainnet or Onyx v3 to redeem sALP.");
    if (withdrawShares6 <= 0n) return onError(`Invalid ${activeShareSymbol} shares.`);
    if (withdrawBlockedByClaims) {
      return onError("LP redemptions are paused while unpaid trader profit claims are pending.");
    }
    setBusy(true);
    try {
      const sharesStr = withdrawShares6.toString(10);
      const rawMinOut = (estNetWithdrawAusdc6 * 9900n) / 10_000n;
      const minOutAusdc6 = estNetWithdrawAusdc6 > 0n ? (rawMinOut > 0n ? rawMinOut : 1n) : 0n;
      const minOutStr = minOutAusdc6.toString(10);

      if (isV3Queue) {
        const execFee = toSafeBigInt(minExecFeeUgnot || 1_200_000);
        const hash = await executeContractMessagesViaAdena({
          messages: [
            {
              caller: account,
              pkgPath: network.engineRealm,
              func: "RequestLPWithdraw",
              send: `${execFee.toString(10)}ugnot`,
              args: [selectedTranche, sharesStr, minOutStr],
            },
          ],
          memo: `AstroPerp RequestLPWithdraw ${selectedTranche}`,
        });
        onActionDone(
          `Queued withdrawal of ${withdrawShares} ${activeShareSymbol} (${hash}). Keeper settles next block.`
        );
      } else {
        const batch = buildActiveBatch();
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
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function executeLPReq(req: LPRequestInfo) {
    if (!account) return onError("Connect Adena Wallet first.");
    setBusy(true);
    try {
      const maxOffset = engineState?.lp_max_tick_offset_sec ?? 6;
      const batch = await buildPostCommitBatch(req.commit_time, maxOffset);
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.engineRealm,
            func: "ExecuteLPRequest",
            args: [String(req.request_id), batch],
          },
        ],
        memo: `Execute LP Request #${req.request_id}`,
      });
      onActionDone(`Executed LP request #${req.request_id} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancelExpiredLPReq(req: LPRequestInfo) {
    if (!account) return onError("Connect Adena Wallet first.");
    setBusy(true);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.engineRealm,
            func: "CancelExpiredLPRequest",
            args: [String(req.request_id)],
          },
        ],
        memo: `Cancel Expired LP Request #${req.request_id}`,
      });
      onActionDone(`Cancelled & refunded LP request #${req.request_id} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function claimUnpaidProfit() {
    if (!account) return onError("Connect Adena Wallet first.");
    setBusy(true);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.vaultRealm,
            func: "ClaimUnpaidProfit",
            args: ["0"],
          },
        ],
        memo: "AstroPerp ClaimUnpaidProfit",
      });
      onActionDone(`Claimed unpaid profit from vault (${hash})`);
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
    if (amt6 === null || amt6 <= 0n) return onError(`Invalid ${stableSym} amount.`);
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

  const totalReservedUSD = util.grossOiUsd8;

  return (
    <div className="page-container">
      <div className="vault-hero-banner">
        <div className="vault-hero-copy">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Vault size={15} color="var(--brand-tint)" />
            <strong style={{ fontSize: 14 }}>{mv.title}</strong>
            <span className={`v2-pill ${supportsQueue ? "v2" : trancheEnabled ? "cow" : "v1"}`}>
              {supportsQueue ? "v3 · 2-Phase LP Queue" : trancheEnabled ? mv.eyebrow : "v1"}
            </span>
          </div>
          <span className="text-secondary" style={{ fontSize: 12 }}>
            {mv.desc}
          </span>
        </div>

        <div className="vault-hero-pills mono">
          <span className="v2-pill cow">
            <ShieldCheck size={11} />
            {mv.solvencyLabel} {solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—"}
          </span>
          <span className="v2-pill rebate">
            {m.home.kpiRebateTitle} {vault ? formatToken6(vault.loss_rebate_ausdc ?? 0, 0) : "0"} {stableSym}
          </span>
        </div>
      </div>

      {(totalUnpaidClaims6 > 0 || userUnpaidClaimAusdc > 0) && (
        <div className="unpaid-claim-banner" role="alert">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <AlertTriangle size={16} color="var(--warn)" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong style={{ fontSize: 12.5 }}>Unpaid Profit Claims Queue Active</strong>
              <div className="text-secondary" style={{ fontSize: 11.5 }}>
                Pending queue: <span className="mono">{formatToken6(totalUnpaidClaims6)} {stableSym}</span> · Funded
                claimable: <span className="mono pos-long">{formatToken6(vault?.claimable_ausdc ?? 0)} {stableSym}</span>
                {account && userUnpaidClaimAusdc > 0 && (
                  <>
                    {" · "}Your owed claim: <strong className="mono pos-long">{formatToken6(userUnpaidClaimAusdc)} {stableSym}</strong>
                  </>
                )}
                . LP withdrawals remain paused until unpaid claims clear.
              </div>
            </div>
          </div>
          {account && userUnpaidClaimAusdc > 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || (vault?.claimable_ausdc ?? 0) <= 0}
              onClick={claimUnpaidProfit}
            >
              Claim Unpaid Profit
            </button>
          )}
        </div>
      )}

      <div className="grid-4">
        <div className="kpi-tile">
          <span className="stat-label">{formatStableLabel(mv.tvlLabel, stableSym)}</span>
          <span className="kpi-val">{vault ? `${formatToken6(vault.lp_pool_ausdc)} ${stableSym}` : "—"}</span>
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
          <span className="stat-label">{activeShareSymbol} · {mv.sharePriceLabel}</span>
          <span className="kpi-val">${activeShareNav.toFixed(4)}</span>
          <span className="kpi-sub">
            {activeShareSymbol}: <span className="mono">{vault ? formatToken6(userActiveBalance) : "0.00"}</span>
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">
            Net Skew {util.netPct.toFixed(1)}%/{maxNetUtilPct}% · Gross {util.grossPct.toFixed(1)}%/{maxGrossUtilPct}%
          </span>
          <span className="kpi-val">{util.netPct.toFixed(2)}%</span>
          <div className="dual-util-grid">
            <div className="gauge-track" title={`Net Skew ${util.netPct.toFixed(2)}% (Cap ${maxNetUtilPct}%)`}>
              <div className="gauge-fill" style={{ width: `${Math.min(100, util.netPct)}%` }} />
              <div className="gauge-cap-mark" style={{ left: `${Math.min(98, maxNetUtilPct)}%` }} />
            </div>
            <div className="gauge-track" style={{ height: 4 }} title={`Gross OI ${util.grossPct.toFixed(2)}% (Cap ${maxGrossUtilPct}%)`}>
              <div
                className="gauge-fill"
                style={{
                  width: `${Math.min(100, (util.grossPct / Math.max(1, maxGrossUtilPct)) * 100)}%`,
                  background: "var(--cyan)",
                }}
              />
            </div>
          </div>
          <span className="kpi-sub">
            Gross OI: <span className="mono">{formatUsd8(totalReservedUSD)}</span>
          </span>
        </div>

        <div className="kpi-tile">
          <span className="stat-label">{mv.solvencyLabel}</span>
          <span className="kpi-val pos-long">
            {solvency ? `${(solvency.backing_ratio_bps / 100).toFixed(2)}%` : "—"}
          </span>
          <span className="kpi-sub">
            Ins: <span className="mono">{vault ? formatToken6(vault.insurance_ausdc) : "—"}</span>
            {" · Rebate: "}
            <span className="mono">{vault ? formatToken6(vault.loss_rebate_ausdc ?? 0) : "0.00"}</span>
          </span>
        </div>
      </div>

      {/* P1 Fee Split Waterfall + P2 ugnot Risk Isolation */}
      <div className="grid-2">
        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Protocol Fee Waterfall ({stableSym})</strong>
            <span className="v2-pill cow">P1 Economically Rebalanced</span>
          </div>
          <div className="card-panel-body" style={{ gap: 10 }}>
            <div className="fee-waterfall-bar" role="img" aria-label="Protocol fee split 55% LP, 25% Treasury, 15% Insurance, 5% Loss Rebate">
              <div style={{ width: `${lpSplitBps / 100}%`, background: "var(--long)" }} title={`LP Pool ${(lpSplitBps / 100).toFixed(0)}%`} />
              <div style={{ width: `${treasurySplitBps / 100}%`, background: "var(--brand-light)" }} title={`Protocol Treasury ${(treasurySplitBps / 100).toFixed(0)}%`} />
              <div style={{ width: `${insuranceSplitBps / 100}%`, background: "var(--warn)" }} title={`Insurance Fund ${(insuranceSplitBps / 100).toFixed(0)}%`} />
              <div style={{ width: `${lossRebateSplitBps / 100}%`, background: "var(--cyan)" }} title={`Loss Rebate ${(lossRebateSplitBps / 100).toFixed(0)}%`} />
            </div>

            <div className="fee-waterfall-legend mono">
              <div className="fee-waterfall-item">
                <span style={{ color: "var(--long)" }}>LP Vault (ALP/sALP)</span>
                <strong>{(lpSplitBps / 100).toFixed(0)}%</strong>
              </div>
              <div className="fee-waterfall-item">
                <span style={{ color: "var(--brand-tint)" }}>Protocol Treasury</span>
                <strong>{(treasurySplitBps / 100).toFixed(0)}%</strong>
              </div>
              <div className="fee-waterfall-item">
                <span style={{ color: "var(--warn)" }}>Insurance Fund</span>
                <strong>{(insuranceSplitBps / 100).toFixed(0)}%</strong>
              </div>
              <div className="fee-waterfall-item">
                <span style={{ color: "var(--cyan)" }}>Skew Loss Rebate</span>
                <strong>{(lossRebateSplitBps / 100).toFixed(1)}%</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>ugnot Isolated Reserve &amp; OI Risk Caps</strong>
            <span className={`v2-pill ${ugnotOpensPaused ? "soft" : "pnl"}`}>
              {ugnotOpensPaused ? "ugnot Opens Paused" : "Isolated Collateral Active"}
            </span>
          </div>
          <div className="card-panel-body" style={{ gap: 10 }}>
            <div className="ugnot-risk-grid">
              <div>
                <div className="field-label">
                  <span>ugnot PnL Reserve</span>
                  <span className="mono">
                    {formatToken6(ugnotReserve6, 0)} / {ugnotReserveTarget6 > 0 ? formatToken6(ugnotReserveTarget6, 0) : "0"} {stableSym}
                  </span>
                </div>
                <div className="gauge-track" style={{ marginTop: 4 }}>
                  <div className="gauge-fill" style={{ width: `${ugnotReservePct}%`, background: "var(--long)" }} />
                </div>
              </div>
              <div>
                <div className="field-label">
                  <span>Global ugnot OI ({(maxUgnotOiBps / 100).toFixed(0)}% LP cap)</span>
                  <span className="mono">
                    {formatCompactUsd8(totalUgnotOiUsd8)} / {maxUgnotOiUsd8 > 0 ? formatCompactUsd8(maxUgnotOiUsd8) : "Uncapped"}
                  </span>
                </div>
                <div className="gauge-track" style={{ marginTop: 4 }}>
                  <div className="gauge-fill" style={{ width: `${ugnotOiCapPct}%`, background: "var(--cyan)" }} />
                </div>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 11.5 }} className="text-secondary">
              <span>
                Treasury ugnot Cap:{" "}
                <span className="mono">
                  {formatToken6(treasuryUgnot6, 0)} / {maxTreasuryUgnot6 > 0 ? formatToken6(maxTreasuryUgnot6, 0) : "∞"} GNOT
                </span>{" "}
                ({treasuryCapPct.toFixed(1)}%)
              </span>
              <span className="mono text-muted">
                Refill priority: Claims → ugnot Reserve → LP
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="card-panel">
        <div className="pane-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 12 }}>{mv.selectTrancheTitle}</strong>
            <span className={`v2-pill ${trancheEnabled ? "v2" : "v1"}`}>
              {trancheEnabled ? "TVL-Weighted Senior/Junior" : "v1 Single-Tranche Pool"}
            </span>
            {feeShareInfo.recapThrottled && (
              <span className="v2-pill soft">
                {feeShareInfo.juniorOnly ? "Recap Mode: 100% Fees to Junior" : "Recap Throttle Active"}
              </span>
            )}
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
                    1.0x Weight · First-Loss
                  </span>
                </div>
                <span className="mono" style={{ fontWeight: 600 }}>
                  ${juniorNav.toFixed(4)}
                </span>
              </div>
              <div className="v2-tranche-meta">
                <span>
                  TVL: <b className="mono">{formatToken6(juniorPoolAusdc)}</b> {stableSym}
                </span>
                <span>
                  Your Bal: <b className="mono">{vault ? formatToken6(vault.user_alp_balance) : "0.00"}</b> ALP
                </span>
                <span>
                  Eff. Fee Share: <b>{(feeShareInfo.juniorEffBps / 100).toFixed(1)}%</b> · Eff. Gain:{" "}
                  <b>{(gainShareInfo.juniorEffBps / 100).toFixed(1)}%</b>
                </span>
                <span>
                  Multiplier: <b>1.0x Fee / 1.0x PnL</b> · Lock{" "}
                  <b>{Math.round((vault?.withdraw_cooldown_sec ?? 900) / 60)}m</b>
                </span>
              </div>
              <div className="gauge-track" style={{ height: 4 }}>
                <div className="gauge-fill" style={{ width: `${(feeShareInfo.juniorEffBps / 100).toFixed(1)}%`, background: "var(--long)" }} />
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
                    {(seniorFeeWeightBps / 10_000).toFixed(1)}x Weight · Protected
                  </span>
                </div>
                <span className="mono" style={{ fontWeight: 600 }}>
                  ${seniorNav.toFixed(4)}
                </span>
              </div>
              <div className="v2-tranche-meta">
                <span>
                  TVL: <b className="mono">{formatToken6(seniorPoolAusdc)}</b> {stableSym}
                </span>
                <span>
                  Your Bal: <b className="mono">{vault ? formatToken6(vault.user_salp_balance ?? 0) : "0.00"}</b> sALP
                </span>
                <span>
                  Eff. Fee Share: <b>{(feeShareInfo.seniorEffBps / 100).toFixed(1)}%</b> · Eff. Gain:{" "}
                  <b>{(gainShareInfo.seniorEffBps / 100).toFixed(1)}%</b>
                </span>
                <span>
                  Multiplier: <b>{(seniorFeeWeightBps / 10_000).toFixed(1)}x Fee / {(seniorGainWeightBps / 10_000).toFixed(1)}x PnL</b> · Lock{" "}
                  <b>
                    {Math.round((vault?.senior_withdraw_cooldown_sec ?? vault?.withdraw_cooldown_sec ?? 900) / 60)}m
                  </b>
                </span>
              </div>
              <div className="gauge-track" style={{ height: 4 }}>
                <div className="gauge-fill" style={{ width: `${(feeShareInfo.seniorEffBps / 100).toFixed(1)}%` }} />
              </div>
            </button>
          </div>
        </div>
      </div>

      <div className="vault-desk-grid">
        <div className="card-panel">
          <div className="pane-bar" style={{ gap: 10 }}>
            <div className="u-tabs" role="tablist" aria-label="Vault actions">
              {(
                [
                  { id: "deposit", label: "Deposit" },
                  { id: "withdraw", label: "Withdraw" },
                  { id: "rebalance", label: "Treasury Swap" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={deskTab === t.id}
                  className={`u-tab ${deskTab === t.id ? "active" : ""}`}
                  onClick={() => setDeskTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              {deskTab === "rebalance"
                ? `${(vault?.rebalance_discount_bps ?? 50) / 100}% Discount`
                : `${selectedTranche} (${activeShareSymbol}) · Fee ${lpFeeBps / 100}%`}
            </span>
          </div>

          {deskTab === "deposit" && (
            <div className="card-panel-body">
              <div className="field-group">
                <div className="field-label">
                  <span>{formatStableLabel(mv.depositTitlePrefix, stableSym)} → {activeShareSymbol}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {safeMintUrl && (
                      <a
                        href={safeMintUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontSize: 10.5, color: "var(--cyan)", textDecoration: "none" }}
                      >
                        {m.nav.mintPrefix} {stableSym} ↗
                      </a>
                    )}
                    {account && (
                      <span
                        className="mono"
                        style={{ cursor: "pointer" }}
                        onClick={() => setDepositAmt(formatFixedFloor(toSafeBigInt(ausdcBalance), 6, 6))}
                      >
                        Wallet: {formatToken6(ausdcBalance)} {stableSym}
                      </span>
                    )}
                  </span>
                </div>
                <div className="input-box">
                  <input value={depositAmt} onChange={(e) => setDepositAmt(e.target.value)} />
                  <span className="input-suffix">{stableSym}</span>
                </div>
                <div className="ft-hint">
                  Est. mint: <span className="mono">{formatToken6(estMintShares6)} {activeShareSymbol}</span>
                  {isV3Queue && (
                    <>
                      {" · "}2-phase queue ({engineState?.lp_min_delay_blocks ?? 1} blk, ≤{engineState?.lp_max_tick_offset_sec ?? 6}s tick)
                    </>
                  )}
                </div>
                {depositInsufficientBal && (
                  <div className="ft-hint is-warn">
                    Insufficient {stableSym} balance (wallet has {formatToken6(ausdcBalance)} {stableSym}).
                  </div>
                )}
                {depositPaused && (
                  <div className="ft-hint is-warn">
                    Vault or engine is currently paused / close-only for deposits.
                  </div>
                )}
                {depositCushionBreach && (
                  <div className="ft-hint is-warn">
                    Requires at least {minJuniorPct.toFixed(0)}% Junior cushion before adding more Senior liquidity.
                  </div>
                )}
                {insufficientKeeperGnot && (
                  <div className="ft-hint is-warn">
                    2-phase LP queue requires at least {(minExecFeeUgnot / 1e6).toFixed(2)} GNOT keeper bounty (wallet has{" "}
                    {formatToken6(ugnotBalance ?? 0)} GNOT).
                  </div>
                )}
                {seniorDisabledV1 && (
                  <div className="ft-hint is-warn">Switch to Mainnet or Onyx v3 to mint sALP</div>
                )}
              </div>
              <button
                className="btn btn-primary"
                style={{ height: 38, width: "100%" }}
                disabled={busy || seniorDisabledV1 || depositPaused || depositInsufficientBal || depositCushionBreach || depositAmt6 <= 0n}
                onClick={depositLP}
              >
                {seniorDisabledV1
                  ? "Engine v3+ required"
                  : isV3Queue
                    ? `Queue Deposit → ${activeShareSymbol}`
                    : `${mv.approveMintBtnPrefix} ${activeShareSymbol}`}
              </button>
            </div>
          )}

          {deskTab === "withdraw" && (
            <div className="card-panel-body">
              <div className="field-group">
                <div className="field-label">
                  <span>{mv.withdrawTitlePrefix} ({activeShareSymbol})</span>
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
                  Est. payout: <span className="mono">{formatToken6(estNetWithdrawAusdc6)} {stableSym}</span>
                  {cooldownRemain > 0
                    ? ` · Lock ${Math.floor(cooldownRemain / 60)}m ${String(cooldownRemain % 60).padStart(2, "0")}s`
                    : ` · Cooldown ${Math.round(activeCooldownSec / 60)}m`}
                  {isV3Queue && ` · +${(minExecFeeUgnot / 1e6).toFixed(2)} GNOT bounty`}
                </div>
                {account && withdrawShares6 > toSafeBigInt(userActiveBalance) && (
                  <div className="ft-hint is-warn">
                    Requested shares exceed wallet balance ({formatToken6(userActiveBalance)} {activeShareSymbol}).
                  </div>
                )}
                {cooldownRemain > 0 && (
                  <div className="ft-hint is-warn">
                    Withdraw cooldown active — unlocks in {Math.floor(cooldownRemain / 60)}m {String(cooldownRemain % 60).padStart(2, "0")}s.
                  </div>
                )}
                {withdrawBlockedByClaims && (
                  <div className="ft-hint is-warn">
                    LP withdrawals are paused while {formatToken6(totalUnpaidClaims6)} {stableSym} unpaid profit claims remain open.
                  </div>
                )}
                {withdrawCushionBreach && (
                  <div className="ft-hint is-warn">
                    Withdrawal would drop Junior cushion below {minJuniorPct.toFixed(0)}% minimum while Senior is active.
                  </div>
                )}
                {insufficientKeeperGnot && (
                  <div className="ft-hint is-warn">
                    2-phase LP queue requires at least {(minExecFeeUgnot / 1e6).toFixed(2)} GNOT keeper bounty (wallet has{" "}
                    {formatToken6(ugnotBalance ?? 0)} GNOT).
                  </div>
                )}
                {seniorDisabledV1 && (
                  <div className="ft-hint is-warn">Switch to Mainnet or Onyx v3 to redeem sALP</div>
                )}
              </div>
              <button
                className="btn"
                style={{ height: 38, width: "100%" }}
                disabled={busy || seniorDisabledV1 || Boolean(vault?.paused || engineState?.paused) || cooldownRemain > 0 || (Boolean(account) && withdrawShares6 > toSafeBigInt(userActiveBalance)) || withdrawCushionBreach || withdrawBlockedByClaims || withdrawShares6 <= 0n}
                onClick={withdrawLP}
              >
                {seniorDisabledV1
                  ? "Engine v3+ required"
                  : isV3Queue
                    ? `Queue Redeem (${activeShareSymbol})`
                    : `${mv.redeemBtnPrefix} ${activeShareSymbol}`}
              </button>
            </div>
          )}

          {deskTab === "rebalance" && (
            <div className="card-panel-body">
              <div className="field-group">
                <div className="field-label">
                  <span>Spend {stableSym}</span>
                  <span className="mono">
                    Treasury: {vault ? formatToken6(vault.treasury_ugnot) : "0"} GNOT
                  </span>
                </div>
                <div className="input-box">
                  <input value={rebalanceAusdc} onChange={(e) => setRebalanceAusdc(e.target.value)} />
                  <span className="input-suffix">{stableSym}</span>
                </div>
                <div className="ft-hint">
                  Refills unpaid claims → ugnot PnL reserve → LP pool at {(vault?.rebalance_discount_bps ?? 50) / 100}% discount.
                </div>
              </div>
              <button className="btn" style={{ height: 38, width: "100%" }} disabled={busy} onClick={buyTreasuryUgnot}>
                {formatStableLabel(mv.swapGnotBtn, stableSym)}
              </button>
            </div>
          )}
        </div>

        <div className="card-panel">
          <div className="pane-bar">
            <strong style={{ fontSize: 12 }}>Tranche Cushion &amp; Claim Priority</strong>
            <span className="badge-soft badge-long">
              Junior {juniorRatioPct.toFixed(1)}% / Guard {minJuniorPct.toFixed(0)}%
            </span>
          </div>
          <div className="card-panel-body" style={{ gap: 10 }}>
            <div className="v2-cushion-track">
              <div className="v2-cushion-bar" role="img" aria-label="Junior ratio vs 20% threshold">
                <div className="v2-cushion-junior" style={{ width: `${juniorRatioPct}%` }} />
                <div className="v2-cushion-senior" style={{ width: `${seniorRatioPct}%` }} />
                {minJuniorRatioBps > 0 && (
                  <div
                    className="v2-cushion-threshold"
                    style={{ left: `${Math.min(98, Math.max(2, minJuniorPct))}%` }}
                    title={`Minimum Junior Cushion Threshold: ${minJuniorPct}%`}
                  />
                )}
              </div>
            </div>
            <div className="summary-row" style={{ fontSize: 11.5 }}>
              <span>Senior Fee / PnL Weight</span>
              <strong className="mono">{(seniorFeeWeightBps / 10_000).toFixed(1)}x Fee / {(seniorGainWeightBps / 10_000).toFixed(1)}x PnL</strong>
            </div>
            <div className="summary-row" style={{ fontSize: 11.5 }}>
              <span>Active Cooldown</span>
              <strong className="mono">
                {cooldownRemain > 0
                  ? `${Math.floor(cooldownRemain / 60)}m ${String(cooldownRemain % 60).padStart(2, "0")}s remaining`
                  : `${Math.round(activeCooldownSec / 60)}m standard lock`}
              </strong>
            </div>
            <div className="summary-row" style={{ fontSize: 11.5 }}>
              <span>Unpaid Profit Claims</span>
              <strong className="mono">
                {formatToken6(totalUnpaidClaims6)} {stableSym} total
              </strong>
            </div>
            {userUnpaidClaimAusdc > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={claimUnpaidProfit}
              >
                Claim {formatToken6(userUnpaidClaimAusdc)} {stableSym}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Interactive LP Yield & Stress Simulator */}
      {(() => {
        const simAmt = Math.max(0, Number(simDepositUsd) || 0);
        const senBase = seniorPoolAusdc / 1e6;
        const junBase = juniorPoolAusdc / 1e6;
        const newSen = simTranche === "SENIOR" ? senBase + simAmt : senBase;
        const newJun = simTranche === "JUNIOR" ? junBase + simAmt : junBase;
        const senShare = newSen * (seniorFeeWeightBps / 10_000) + newJun;
        const myWeighted = simTranche === "SENIOR" ? simAmt * (seniorFeeWeightBps / 10_000) : simAmt;
        const feeSharePct = senShare > 0 ? (myWeighted / senShare) * 100 : 0;
        const totalPoolSim = Math.max(1, newSen + newJun);
        const traderShockUsd = totalPoolSim * (simScenario === "lose" ? -0.1 : simScenario === "win" ? 0.1 : 0);
        const baseEstMonthlyFees = totalPoolSim * 0.018;
        let simNetDeltaUsd = simAmt > 0 && senShare > 0 ? (baseEstMonthlyFees * myWeighted) / senShare : 0;

        if (traderShockUsd < 0) {
          // Traders lose -> LP wins: Senior gains weighted share, Junior takes remainder
          const poolGain = -traderShockUsd;
          const gainDenom = newSen * (seniorGainWeightBps / 10_000) + newJun;
          const myGainW = simTranche === "SENIOR" ? simAmt * (seniorGainWeightBps / 10_000) : simAmt;
          if (gainDenom > 0) simNetDeltaUsd += (poolGain * myGainW) / gainDenom;
        } else if (traderShockUsd > 0) {
          // Traders win -> LP absorbs loss: Junior first-loss cushion protects Senior
          const junAbsorb = Math.min(newJun, traderShockUsd);
          const senSpill = Math.max(0, traderShockUsd - newJun);
          if (simTranche === "JUNIOR" && newJun > 0) {
            simNetDeltaUsd -= (junAbsorb * simAmt) / newJun;
          } else if (simTranche === "SENIOR" && newSen > 0 && senSpill > 0) {
            simNetDeltaUsd -= (senSpill * simAmt) / newSen;
          }
        }
        const simRoiPct = simAmt > 0 ? (simNetDeltaUsd / simAmt) * 100 : 0;

        return (
          <div className="card-panel vault-sim-card">
            <div className="pane-bar">
              <strong style={{ fontSize: 12 }}>{mv.simTitle}</strong>
              <span className="v2-pill cow mono">
                {simTranche} · {simAmt.toLocaleString("en-US")} {stableSym}
              </span>
            </div>
            <div className="card-panel-body vault-sim-grid">
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="ft-chip-row-4">
                  {["500", "2500", "10000", "25000"].map((v) => (
                    <button
                      key={`sim-${v}`}
                      type="button"
                      className={`pct-chip ${simDepositUsd === v ? "active" : ""}`}
                      onClick={() => setSimDepositUsd(v)}
                    >
                      ${Number(v).toLocaleString("en-US")}
                    </button>
                  ))}
                </div>
                <div className="side-split">
                  <button
                    type="button"
                    className={`side-btn ${simTranche === "JUNIOR" ? "is-long" : ""}`}
                    onClick={() => setSimTranche("JUNIOR")}
                  >
                    ALP-Junior (1.0x Fee · First-Loss)
                  </button>
                  <button
                    type="button"
                    className={`side-btn ${simTranche === "SENIOR" ? "is-long" : ""}`}
                    onClick={() => setSimTranche("SENIOR")}
                  >
                    ALP-Senior ({(seniorFeeWeightBps / 10_000).toFixed(1)}x Fee · Protected)
                  </button>
                </div>
                <div className="chip-group" role="group" aria-label="Trader PnL stress scenario">
                  {(
                    [
                      { id: "lose", label: mv.simScenarioLose },
                      { id: "flat", label: mv.simScenarioFlat },
                      { id: "win", label: mv.simScenarioWin },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      className={`chip-btn ${simScenario === sc.id ? "active" : ""}`}
                      style={{ flex: 1 }}
                      onClick={() => setSimScenario(sc.id)}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vault-sim-results">
                <div className="kpi-tile">
                  <span className="stat-label">Fee Weight Share</span>
                  <span className="kpi-val">{feeSharePct.toFixed(2)}%</span>
                  <span className="kpi-sub">
                    {simTranche === "SENIOR" ? `${(seniorFeeWeightBps / 10_000).toFixed(1)}x weight` : "1.0x base weight"}
                  </span>
                </div>
                <div className="kpi-tile">
                  <span className="stat-label">Projected 30d Delta</span>
                  <span className={`kpi-val ${simNetDeltaUsd >= 0 ? "pos-long" : "pos-short"}`}>
                    {simNetDeltaUsd >= 0 ? "+" : "-"}${Math.abs(simNetDeltaUsd).toFixed(2)}
                  </span>
                  <span className={`kpi-sub mono ${simRoiPct >= 0 ? "pos-long" : "pos-short"}`}>
                    {simRoiPct >= 0 ? "+" : ""}
                    {simRoiPct.toFixed(2)}% (30d est.)
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* P2 2-Phase LP Commit-Reveal Queue Panel */}
      {supportsQueue && (
        <div className="card-panel">
          <div className="pane-bar">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Clock size={13} color="var(--brand-tint)" />
              <strong style={{ fontSize: 12 }}>2-Phase Commit–Reveal LP Queue</strong>
              <span className="v2-pill cow">
                {lpRequests.length} Pending
              </span>
            </div>
            <span className="mono text-muted" style={{ fontSize: 11 }}>
              Min Delay {engineState?.lp_min_delay_blocks ?? 1} blk · Causal Tick ≤{engineState?.lp_max_tick_offset_sec ?? 6}s · Window {engineState?.lp_max_settle_window_sec ?? 45}s
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Provider</th>
                  <th>Action</th>
                  <th>Tranche</th>
                  <th>Amount / Shares</th>
                  <th>Min Out</th>
                  <th>Window</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {lpRequests.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      No pending LP requests — keeper settles queued deposits &amp; withdrawals using post-commit Bolt ticks.
                    </td>
                  </tr>
                ) : (
                  lpRequests.map((req) => {
                    const minHeight = req.commit_height + (engineState?.lp_min_delay_blocks ?? 1);
                    const winEnd = req.commit_time + (engineState?.lp_max_settle_window_sec ?? 45);
                    const remSec = winEnd - blockTime;
                    const expired = remSec < 0;
                    const ready = !expired && blockHeight >= minHeight && blockTime >= req.commit_time + 1;
                    return (
                      <tr key={req.request_id}>
                        <td className="mono">#{req.request_id}</td>
                        <td className="mono text-secondary">
                          {req.provider.slice(0, 8)}...{req.provider.slice(-5)}
                        </td>
                        <td>
                          <span className={`badge-soft ${req.action === "DEPOSIT" ? "badge-long" : "badge-short"}`}>
                            {req.action}
                          </span>
                        </td>
                        <td className="mono">{req.tranche}</td>
                        <td className="mono">
                          {formatToken6(req.amount)} {req.action === "DEPOSIT" ? stableSym : req.tranche === "SENIOR" ? "sALP" : "ALP"}
                        </td>
                        <td className="mono text-secondary">{formatToken6(req.min_out)}</td>
                        <td className="mono" style={{ color: expired ? "var(--short)" : ready ? "var(--long)" : "var(--warn)" }}>
                          <div>{expired ? "Expired" : ready ? `Ready (${remSec}s)` : `Wait blk #${minHeight}`}</div>
                          <div className="lp-stepper" style={{ marginTop: 3 }}>
                            <span className="lp-step-dot is-done">Commit</span>
                            <span className={`lp-step-dot ${ready ? "is-done" : "is-active"}`}>Delay</span>
                            <span className={`lp-step-dot ${ready && !expired ? "is-active" : ""}`}>Settle</span>
                          </div>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          {expired ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy}
                              onClick={() => void cancelExpiredLPReq(req)}
                            >
                              Cancel &amp; Refund
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy || !ready}
                              onClick={() => void executeLPReq(req)}
                            >
                              Execute
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
                <th>{stableSym} (1e6)</th>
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
                    <td className="text-secondary">
                      Protected senior LP liquidity ({(seniorFeeWeightBps / 10_000).toFixed(1)}x fee ·{" "}
                      {(seniorGainWeightBps / 10_000).toFixed(1)}x gain TVL-weighted, eff. {(feeShareInfo.seniorEffBps / 100).toFixed(1)}%)
                    </td>
                  </tr>
                  <tr>
                    <td style={{ paddingLeft: 24 }} className="text-secondary">
                      ↳ Junior Pool (ALP)
                    </td>
                    <td className="mono">{formatToken6(juniorPoolAusdc)}</td>
                    <td className="mono text-muted">0.00</td>
                    <td className="text-secondary">
                      First-loss cushion LP liquidity (1.0x weight, eff. {(feeShareInfo.juniorEffBps / 100).toFixed(1)}%)
                    </td>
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
              {vault?.pending_lp_deposit_ausdc !== undefined && (
                <tr>
                  <td>Pending LP Escrow</td>
                  <td className="mono">{formatToken6(vault.pending_lp_deposit_ausdc)}</td>
                  <td className="mono text-muted">
                    {formatToken6(vault.pending_lp_shares_junior ?? 0)} ALP · {formatToken6(vault.pending_lp_shares_senior ?? 0)} sALP
                  </td>
                  <td className="text-secondary">2-phase commit–reveal escrowed LP deposits &amp; redemption shares</td>
                </tr>
              )}
              {vault?.ugnot_reserve_ausdc !== undefined && (
                <tr>
                  <td>ugnot Isolated Reserve</td>
                  <td className="mono pos-long">{formatToken6(vault.ugnot_reserve_ausdc)}</td>
                  <td className="mono text-muted">—</td>
                  <td className="text-secondary">
                    Dedicated {stableSym} buffer absorbing ugnot-collateral profits ahead of LP &amp; Insurance (target {formatToken6(vault.ugnot_reserve_target_ausdc ?? 0, 0)} {stableSym})
                  </td>
                </tr>
              )}
              {(vault?.total_unpaid_claims_ausdc !== undefined || vault?.claimable_ausdc !== undefined) && (
                <tr>
                  <td>Unpaid Trader Profit Claims</td>
                  <td className="mono">{formatToken6(vault?.claimable_ausdc ?? 0)}</td>
                  <td className="mono text-muted">Owed: {formatToken6(vault?.total_unpaid_claims_ausdc ?? 0)}</td>
                  <td className="text-secondary">Funded claimable buffer &amp; remaining unpaid PnL claim queue</td>
                </tr>
              )}
              <tr>
                <td>Skew Loss Rebate Pool</td>
                <td className="mono pos-long">{vault ? formatToken6(vault.loss_rebate_ausdc ?? 0) : "—"}</td>
                <td className="mono">—</td>
                <td className="text-secondary">
                  {vault?.loss_rebate_share_bps !== undefined
                    ? `Funded by ${(vault.loss_rebate_share_bps / 100).toFixed(1)}% of ${stableSym} fees + crowded funding to rebate counter-skew losses`
                    : "Counter-skew loss rebate reserve"}
                </td>
              </tr>
              <tr>
                <td>Insurance Fund</td>
                <td className="mono pos-long">{vault ? formatToken6(vault.insurance_ausdc) : "—"}</td>
                <td className="mono">{vault ? formatToken6(0) : "—"}</td>
                <td className="text-secondary">Funded by 15% of fees; absorbs bad-debt &amp; liquidation shortfalls</td>
              </tr>
              <tr>
                <td>Treasury / Protocol Fees</td>
                <td className="mono">{vault ? formatToken6(vault.protocol_fees_ausdc) : "—"}</td>
                <td className="mono">
                  {vault ? `${formatToken6(vault.treasury_ugnot)} · Fee ${formatToken6(vault.protocol_fees_ugnot ?? 0)}` : "—"}
                </td>
                <td className="text-secondary">Protocol fee split (25%) &amp; ugnot rebalance inventory</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
