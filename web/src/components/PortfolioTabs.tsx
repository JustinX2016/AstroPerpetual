import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Layers, Share2, X, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { executeContractMessagesViaAdena, type AdenaCallMessage } from "../lib/adena";
import { useI18n } from "../lib/i18n";
import type { PnlCardData } from "./PnlShareModal";
import { fetchLatestFeedTick, fetchMarketTick } from "../lib/oracle";
import {
  computePositionPnLUSD8,
  deriveMarketTick,
  formatFixedFloor,
  formatMarketPrice,
  formatMarketPriceNum,
  formatStableLabel,
  formatToken6,
  formatUsd8,
  isRatioMarket,
  marketQuoteSymbol,
  parseDecimalToBigInt,
  previewLiqPrice,
  previewSoftLiqPrice,
  quoteTokenSymbol,
  toSafeBigInt,
} from "../lib/perpMath";
import { loadFlashPresets, removeFlashPreset, type FlashBracketPreset } from "../lib/tpslPresets";
import type {
  BoltTickFrame,
  MarketInfo,
  NetworkConfig,
  PendingOrderInfo,
  PositionInfo,
  Side,
  TradeRecordInfo,
  VaultState,
} from "../types/perp";

interface PortfolioTabsProps {
  network: NetworkConfig;
  account: string;
  selectedMarketId: string;
  onSelectMarket: (marketID: string) => void;
  markets: MarketInfo[];
  vault?: VaultState;
  positions: PositionInfo[];
  pendingOrders: PendingOrderInfo[];
  recentTrades: TradeRecordInfo[];
  ticksByFeed: Record<string, BoltTickFrame>;
  blockHeight: number;
  blockTime: number;
  minExecFeeUgnot: number;
  ausdcBalance: number;
  ugnotBalance: number;
  flashPresetsVersion?: number;
  onFlashPresetsChanged?: () => void;
  onConnect?: () => void;
  onOpenOnboarding?: () => void;
  onSharePnl?: (card: PnlCardData) => void;
  onLaunchOppositeSide?: (marketId: string, side: Side) => void;
  onActionDone: (msg: string) => void;
  onError: (err: string) => void;
}

function isConditionalTriggerMet(o: PendingOrderInfo, markPrice: number): boolean {
  if (markPrice <= 0 || o.trigger_price <= 0) return false;
  switch (o.order_type) {
    case "LIMIT":
      return o.side === "LONG" ? markPrice <= o.trigger_price : markPrice >= o.trigger_price;
    case "TP":
      return o.side === "LONG" ? markPrice >= o.trigger_price : markPrice <= o.trigger_price;
    case "SL":
      return o.side === "LONG" ? markPrice <= o.trigger_price : markPrice >= o.trigger_price;
    default:
      return false;
  }
}

export function PortfolioTabs({
  network,
  account,
  selectedMarketId,
  onSelectMarket,
  markets,
  vault,
  positions,
  pendingOrders,
  recentTrades,
  ticksByFeed,
  blockHeight,
  blockTime,
  minExecFeeUgnot,
  ausdcBalance,
  ugnotBalance,
  flashPresetsVersion,
  onFlashPresetsChanged,
  onConnect: _onConnect,
  onOpenOnboarding,
  onSharePnl,
  onLaunchOppositeSide,
  onActionDone,
  onError,
}: PortfolioTabsProps) {
  const { m } = useI18n();
  const mt = m.dapp.trade;
  const stableSym = quoteTokenSymbol(network);
  const [tab, setTab] = useState<"positions" | "orders" | "trades">("positions");
  const [activeOnly, setActiveOnly] = useState(false);
  const [busyKey, setBusyKey] = useState("");

  const [marginModalKey, setMarginModalKey] = useState<{ market_id: string; side: Side } | null>(null);
  const [marginMode, setMarginMode] = useState<"add" | "remove">("add");
  const [marginInput, setMarginInput] = useState("");

  const [tpslModalKey, setTpslModalKey] = useState<{ market_id: string; side: Side } | null>(null);
  const [tpInput, setTpInput] = useState("");
  const [slInput, setSlInput] = useState("");
  const reduced = useReducedMotion();

  const marginModalPos = useMemo(
    () =>
      marginModalKey
        ? positions.find((p) => p.market_id === marginModalKey.market_id && p.side === marginModalKey.side) ?? null
        : null,
    [marginModalKey, positions]
  );
  const tpslModalPos = useMemo(
    () =>
      tpslModalKey
        ? positions.find((p) => p.market_id === tpslModalKey.market_id && p.side === tpslModalKey.side) ?? null
        : null,
    [tpslModalKey, positions]
  );

  const presetMap = useMemo(() => {
    const map = new Map<string, FlashBracketPreset>();
    if (!account) return map;
    for (const p of loadFlashPresets(network.id, account)) {
      map.set(`${p.marketId}:${p.side}`, p);
    }
    return map;
  }, [network.id, account, flashPresetsVersion]);

  useEffect(() => {
    if (!marginModalPos && !tpslModalPos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMarginModalKey(null);
        setTpslModalKey(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [marginModalPos, tpslModalPos]);

  const mktByID = new Map(markets.map((m) => [m.market_id, m]));
  const gnotPrice8 = toSafeBigInt(ticksByFeed["GNOT/USD"]?.mark_price ?? 0);
  const ugnotFactorBps = toSafeBigInt(vault?.ugnot_factor_bps ?? 8500);

  const visiblePositions = activeOnly
    ? positions.filter((p) => p.market_id === selectedMarketId)
    : positions;
  const visibleOrders = activeOnly
    ? pendingOrders.filter((o) => o.market_id === selectedMarketId)
    : pendingOrders;
  const visibleTrades = activeOnly
    ? recentTrades.filter((t) => t.market_id === selectedMarketId)
    : recentTrades;

  function buildReduceOrderCall(
    pos: PositionInfo,
    orderType: "MARKET" | "TP" | "SL",
    sizeUsd: number | bigint,
    trig8: bigint,
    acceptable8: bigint
  ): AdenaCallMessage {
    const isPnLShare = pos.fee_mode === "PNL_SHARE";
    const baseArgs = [
      pos.market_id,
      pos.side,
      orderType,
      "true",
      pos.collateral_denom,
      "0",
      sizeUsd.toString(),
      trig8.toString(),
      acceptable8.toString(),
    ];
    return {
      caller: account,
      pkgPath: network.engineRealm,
      func: isPnLShare ? "CreateOrderWithFeeMode" : "CreateOrder",
      send: `${minExecFeeUgnot || 1_200_000}ugnot`,
      args: isPnLShare ? [...baseArgs, "PNL_SHARE"] : baseArgs,
    };
  }

  async function closeFraction(pos: PositionInfo, pct: 25 | 50 | 100) {
    const mkt = mktByID.get(pos.market_id);
    const tk = deriveMarketTick(mkt, ticksByFeed);
    if (!mkt || !tk) {
      onError("Missing live oracle tick for close.");
      return;
    }
    const closeUsd =
      pct === 100 ? pos.size_usd : Math.floor((pos.size_usd * pct) / 100);
    if (closeUsd <= 0) return;
    const mark8 = toSafeBigInt(Math.round(tk.mark_price));
    if (mark8 <= 0n) {
      onError("Missing live oracle tick for close.");
      return;
    }
    setBusyKey(`close-${pos.market_id}-${pos.side}-${pct}`);
    try {
      const acceptable =
        pos.side === "LONG"
          ? (mark8 * 9800n) / 10_000n
          : (mark8 * 10_200n + 9999n) / 10_000n;
      const hash = await executeContractMessagesViaAdena({
        messages: [buildReduceOrderCall(pos, "MARKET", closeUsd, 0n, acceptable)],
        memo: `Close ${pct}% ${pos.side} ${pos.market_id}`,
      });
      onActionDone(`Close ${pct}% order submitted (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  async function reversePosition(pos: PositionInfo) {
    const mkt = mktByID.get(pos.market_id);
    const tk = deriveMarketTick(mkt, ticksByFeed);
    if (!mkt || !tk || tk.mark_price <= 0) {
      onError("Missing live oracle tick for reverse.");
      return;
    }
    const oppSide: Side = pos.side === "LONG" ? "SHORT" : "LONG";
    setBusyKey(`rev-${pos.market_id}-${pos.side}`);
    try {
      const mark8 = toSafeBigInt(Math.round(tk.mark_price));
      const acceptable =
        pos.side === "LONG"
          ? (mark8 * 9800n) / 10_000n
          : (mark8 * 10_200n + 9999n) / 10_000n;
      const hash = await executeContractMessagesViaAdena({
        messages: [buildReduceOrderCall(pos, "MARKET", pos.size_usd, 0n, acceptable)],
        memo: `Reverse ${pos.side} -> ${oppSide} ${pos.market_id}`,
      });
      onLaunchOppositeSide?.(pos.market_id, oppSide);
      onActionDone(`Closing ${pos.side} to reverse -> ${oppSide} ${pos.market_id} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  async function closeAllPositions() {
    if (!account || positions.length === 0) return;
    setBusyKey("close-all");
    try {
      const msgs: AdenaCallMessage[] = [];
      for (const pos of positions) {
        const mkt = mktByID.get(pos.market_id);
        const tk = deriveMarketTick(mkt, ticksByFeed);
        if (!mkt || !tk || tk.mark_price <= 0) continue;
        const mark8 = toSafeBigInt(Math.round(tk.mark_price));
        const acceptable =
          pos.side === "LONG"
            ? (mark8 * 9800n) / 10_000n
            : (mark8 * 10_200n + 9999n) / 10_000n;
        msgs.push(buildReduceOrderCall(pos, "MARKET", pos.size_usd, 0n, acceptable));
      }
      if (msgs.length === 0) {
        throw new Error("Missing live oracle ticks for open positions.");
      }
      const hash = await executeContractMessagesViaAdena({
        messages: msgs,
        memo: `Close All (${msgs.length} positions)`,
      });
      onActionDone(`Close All (${msgs.length}) submitted (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  async function cancelOrder(orderID: number) {
    setBusyKey(`cancel-${orderID}`);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.engineRealm,
            func: "CancelOrder",
            args: [String(orderID)],
          },
        ],
        memo: `Cancel Order #${orderID}`,
      });
      onActionDone(`Cancelled #${orderID} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  async function settleOrder(o: PendingOrderInfo) {
    if (!account) {
      onError("Connect Adena Wallet to settle orders.");
      return;
    }
    const mkt = mktByID.get(o.market_id);
    if (!mkt) {
      onError(`Unknown market ${o.market_id}`);
      return;
    }
    setBusyKey(`settle-${o.order_id}`);
    try {
      const feedTick = await fetchMarketTick(
        network,
        mkt,
        o.order_type === "MARKET" ? o.commit_time : undefined,
        o.order_type === "MARKET" && mkt.max_tick_offset_sec > 0 ? o.commit_time + mkt.max_tick_offset_sec : 0
      );
      let gnotObs = "";
      if (o.collateral_denom === "ugnot" && mkt.feed_id !== "GNOT/USD" && mkt.quote_feed_id !== "GNOT/USD") {
        const gTick = await fetchLatestFeedTick(network, "GNOT/USD");
        gnotObs = gTick.packed_observations;
      }
      const hash = await executeContractMessagesViaAdena({
        messages: [
          {
            caller: account,
            pkgPath: network.engineRealm,
            func: "ExecuteOrder",
            args: [String(o.order_id), feedTick.packed_observations, gnotObs],
          },
        ],
        memo: `Settle Order #${o.order_id}`,
      });
      onActionDone(`Settled #${o.order_id} (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  function openMarginModal(pos: PositionInfo) {
    setMarginModalKey({ market_id: pos.market_id, side: pos.side });
    setMarginMode("add");
    setMarginInput("");
  }

  function openTpslModal(pos: PositionInfo) {
    setTpslModalKey({ market_id: pos.market_id, side: pos.side });
    setTpInput("");
    setSlInput("");
  }

  async function submitMarginChange() {
    if (!marginModalPos) return;
    if (!account) {
      onError("Connect Adena Wallet to adjust margin.");
      return;
    }
    const amt6 = parseDecimalToBigInt(marginInput, 6);
    if (amt6 === null || amt6 <= 0n) {
      onError("Enter a valid positive margin amount.");
      return;
    }
    const pos = marginModalPos;
    const mkt = mktByID.get(pos.market_id);

    setBusyKey(`margin-${pos.market_id}-${pos.side}`);
    try {
      if (marginMode === "add") {
        const msgs: AdenaCallMessage[] = [];
        if (pos.collateral_denom === "ausdc") {
          if (!vault?.self_address) {
            throw new Error("Vault address not loaded yet.");
          }
          msgs.push({
            caller: account,
            pkgPath: network.ausdcRealm,
            func: "Approve",
            args: [vault.self_address, amt6.toString(10)],
          });
          msgs.push({
            caller: account,
            pkgPath: network.engineRealm,
            func: "AddMargin",
            args: [pos.market_id, pos.side, amt6.toString(10)],
          });
        } else {
          msgs.push({
            caller: account,
            pkgPath: network.engineRealm,
            func: "AddMargin",
            send: `${amt6.toString(10)}ugnot`,
            args: [pos.market_id, pos.side, amt6.toString(10)],
          });
        }
        const hash = await executeContractMessagesViaAdena({
          messages: msgs,
          memo: `Add Margin ${pos.side} ${pos.market_id}`,
        });
        onActionDone(`Added margin on ${pos.market_id} (${hash})`);
        setMarginModalKey(null);
      } else {
        if (amt6 >= toSafeBigInt(pos.collateral_amt)) {
          throw new Error("Removed margin must be strictly less than current collateral.");
        }
        if (!mkt) {
          throw new Error("Market metadata not loaded.");
        }
        const feedTick = await fetchMarketTick(network, mkt);
        let gnotObs = "";
        if (pos.collateral_denom === "ugnot" && mkt.feed_id !== "GNOT/USD" && mkt.quote_feed_id !== "GNOT/USD") {
          const gTick = await fetchLatestFeedTick(network, "GNOT/USD");
          gnotObs = gTick.packed_observations;
        }
        const hash = await executeContractMessagesViaAdena({
          messages: [
            {
              caller: account,
              pkgPath: network.engineRealm,
              func: "RemoveMargin",
              args: [pos.market_id, pos.side, amt6.toString(10), feedTick.packed_observations, gnotObs],
            },
          ],
          memo: `Remove Margin ${pos.side} ${pos.market_id}`,
        });
        onActionDone(`Removed margin on ${pos.market_id} (${hash})`);
        setMarginModalKey(null);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  function buildTriggerMsg(pos: PositionInfo, kind: "TP" | "SL", trig8: bigint): AdenaCallMessage {
    // Closing LONG sells (>= acceptable); closing SHORT buys (<= acceptable)
    const acceptable =
      pos.side === "LONG"
        ? (trig8 * 9800n) / 10_000n
        : (trig8 * 10_200n + 9999n) / 10_000n;
    return buildReduceOrderCall(pos, kind, pos.size_usd, trig8, acceptable);
  }

  function price8ToInput(price8: bigint): string {
    if (price8 <= 0n) return "";
    const num = Number(price8) / 1e8;
    const digits = num < 0.01 ? 6 : num < 1 ? 5 : num < 20 ? 4 : 2;
    return num.toFixed(digits);
  }

  function formatPresetTooltip(preset: FlashBracketPreset, mkt?: MarketInfo): string {
    const tp8 = toSafeBigInt(preset.tpPrice8 || "0");
    const sl8 = toSafeBigInt(preset.slPrice8 || "0");
    const parts: string[] = [];
    if (tp8 > 0n) parts.push(`TP +${preset.tpRoiPct}% (${formatMarketPrice(Number(tp8), mkt)})`);
    if (sl8 > 0n && preset.slRoiPct > 0) parts.push(`SL -${preset.slRoiPct}% (${formatMarketPrice(Number(sl8), mkt)})`);
    return `${parts.join(" · ")} · Exec fee ${((minExecFeeUgnot || 1_200_000) / 1e6).toFixed(2)} GNOT/order`;
  }

  async function armFlashPreset(pos: PositionInfo, preset: FlashBracketPreset) {
    if (!account) {
      onError("Connect Adena Wallet to arm TP/SL orders.");
      return;
    }
    const mkt = mktByID.get(pos.market_id);
    const markRaw = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
    const mark8 = toSafeBigInt(markRaw > 0 ? Math.round(markRaw) : pos.entry_price);

    const tp8 = toSafeBigInt(preset.tpPrice8 || "0");
    const sl8 = toSafeBigInt(preset.slPrice8 || "0");
    const hasTp = tp8 > 0n;
    const hasSl = sl8 > 0n;

    const tpInvalid = hasTp && (pos.side === "LONG" ? tp8 <= mark8 : tp8 >= mark8);
    const slInvalid = hasSl && (pos.side === "LONG" ? sl8 >= mark8 : sl8 <= mark8);

    if ((!hasTp && !hasSl) || tpInvalid || slInvalid) {
      setTpslModalKey({ market_id: pos.market_id, side: pos.side });
      setTpInput(price8ToInput(tp8));
      setSlInput(price8ToInput(sl8));
      onError("Mark price crossed your queued Flash target — adjust TP/SL below.");
      return;
    }

    const msgs: AdenaCallMessage[] = [];
    if (hasTp) msgs.push(buildTriggerMsg(pos, "TP", tp8));
    if (hasSl) msgs.push(buildTriggerMsg(pos, "SL", sl8));

    setBusyKey(`arm-${pos.market_id}-${pos.side}`);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: msgs,
        memo: `Arm Flash TP/SL ${pos.side} ${pos.market_id}`,
      });
      removeFlashPreset(network.id, account, pos.market_id, pos.side);
      onFlashPresetsChanged?.();
      onActionDone(`Armed ${msgs.length} Flash TP/SL order(s) (${hash})`);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  async function submitTpslOrders() {
    if (!tpslModalPos) return;
    if (!account) {
      onError("Connect Adena Wallet to place TP/SL orders.");
      return;
    }
    const pos = tpslModalPos;
    const mkt = mktByID.get(pos.market_id);
    const markRaw = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
    const mark8 = toSafeBigInt(markRaw > 0 ? Math.round(markRaw) : pos.entry_price);

    const hasTp = tpInput.trim() !== "";
    const hasSl = slInput.trim() !== "";
    if (!hasTp && !hasSl) {
      onError("Enter a Take Profit or Stop Loss trigger price.");
      return;
    }

    const tp8 = hasTp ? parseDecimalToBigInt(tpInput, 8) : 0n;
    const sl8 = hasSl ? parseDecimalToBigInt(slInput, 8) : 0n;
    if (hasTp && (tp8 === null || tp8 <= 0n)) {
      onError("Take Profit price must be a valid positive number.");
      return;
    }
    if (hasSl && (sl8 === null || sl8 <= 0n)) {
      onError("Stop Loss price must be a valid positive number.");
      return;
    }

    const safeTp8 = tp8 ?? 0n;
    const safeSl8 = sl8 ?? 0n;
    if (pos.side === "LONG") {
      if (hasTp && safeTp8 <= mark8) {
        onError("LONG Take Profit must be strictly above current mark price.");
        return;
      }
      if (hasSl && safeSl8 >= mark8) {
        onError("LONG Stop Loss must be strictly below current mark price.");
        return;
      }
    } else {
      if (hasTp && safeTp8 >= mark8) {
        onError("SHORT Take Profit must be strictly below current mark price.");
        return;
      }
      if (hasSl && safeSl8 <= mark8) {
        onError("SHORT Stop Loss must be strictly above current mark price.");
        return;
      }
    }

    const msgs: AdenaCallMessage[] = [];
    if (hasTp) msgs.push(buildTriggerMsg(pos, "TP", safeTp8));
    if (hasSl) msgs.push(buildTriggerMsg(pos, "SL", safeSl8));

    setBusyKey(`tpsl-${pos.market_id}-${pos.side}`);
    try {
      const hash = await executeContractMessagesViaAdena({
        messages: msgs,
        memo: `Attach TP/SL ${pos.side} ${pos.market_id}`,
      });
      removeFlashPreset(network.id, account, pos.market_id, pos.side);
      onFlashPresetsChanged?.();
      onActionDone(`Placed ${msgs.length} TP/SL order(s) (${hash})`);
      setTpslModalKey(null);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKey("");
    }
  }

  return (
    <section className="pane portfolio-pane" aria-label="Portfolio">
      <div className="pane-bar">
        <div className="u-tabs">
          <button
            className={`u-tab has-glider ${tab === "positions" ? "active" : ""}`}
            onClick={() => setTab("positions")}
          >
            {tab === "positions" && (
              <motion.span
                layoutId="portfolio-tab-line"
                className="u-tab-glider"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">
              {mt.tabPositions}
              <span className="u-tab-count">{visiblePositions.length}</span>
            </span>
          </button>
          <button
            className={`u-tab has-glider ${tab === "orders" ? "active" : ""}`}
            onClick={() => setTab("orders")}
          >
            {tab === "orders" && (
              <motion.span
                layoutId="portfolio-tab-line"
                className="u-tab-glider"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">
              {mt.tabOrders}
              <span className="u-tab-count">{visibleOrders.length}</span>
            </span>
          </button>
          <button
            className={`u-tab has-glider ${tab === "trades" ? "active" : ""}`}
            onClick={() => setTab("trades")}
          >
            {tab === "trades" && (
              <motion.span
                layoutId="portfolio-tab-line"
                className="u-tab-glider"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="animated-tab-label">
              {mt.tabHistory}
              <span className="u-tab-count">{visibleTrades.length}</span>
            </span>
          </button>
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          {account && positions.length >= 2 && (
            <button
              type="button"
              className="btn-ghost"
              style={{ color: "var(--short)", borderColor: "rgba(239, 68, 68, 0.35)" }}
              disabled={busyKey !== ""}
              onClick={closeAllPositions}
            >
              {mt.closeAllBtn} ({positions.length})
            </button>
          )}
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11,
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={activeOnly}
              onChange={(e) => setActiveOnly(e.target.checked)}
              style={{ accentColor: "var(--accent)", cursor: "pointer" }}
            />
            <span>{selectedMarketId} {mt.onlySuffix}</span>
          </label>
        </div>
      </div>

      {tab === "positions" && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{mt.colMarket}</th>
                <th>{mt.colSideLev}</th>
                <th>{mt.colSize}</th>
                <th>{mt.colCollateral}</th>
                <th>{mt.colEntry}</th>
                <th>{mt.colMark}</th>
                <th>{mt.colEstLiq}</th>
                <th>{mt.colUpnlRoi}</th>
                <th style={{ textAlign: "right" }}>{mt.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {visiblePositions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    {!account ? (
                      <div className="dapp-empty-compact">
                        <Layers size={14} color="var(--text-muted)" />
                        <span>
                          <strong>{mt.emptyConnectTitle}</strong> — {formatStableLabel(mt.emptyConnectDesc, stableSym)}
                        </span>
                        {onOpenOnboarding && (
                          <button type="button" className="btn btn-sm" onClick={onOpenOnboarding}>
                            {mt.setupGuideBtn}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="dapp-empty">
                        <span className="dapp-empty-icon">
                          <Layers size={15} />
                        </span>
                        <strong>{mt.emptyOpenTitle}</strong>
                        <span className="text-muted">{mt.emptyOpenDesc}</span>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                visiblePositions.map((p) => {
                  const mkt = mktByID.get(p.market_id);
                  const mark = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
                  const upnl = computePositionPnLUSD8(p, mark);

                  const collUsd8 =
                    p.collateral_denom === "ausdc"
                      ? Number(toSafeBigInt(p.collateral_amt) * 100n)
                      : Number(
                          (((toSafeBigInt(p.collateral_amt) * gnotPrice8) / 1_000_000n) * ugnotFactorBps) / 10_000n
                        );
                  const lev = collUsd8 > 0 ? p.size_usd / collUsd8 : 0;
                  const roi = collUsd8 > 0 ? (upnl / collUsd8) * 100 : 0;

                  const liq = mkt
                    ? previewLiqPrice({
                        isLong: p.side === "LONG",
                        collateralDenom: p.collateral_denom,
                        collateralAmt6: toSafeBigInt(p.collateral_amt),
                        sizeUSD8: toSafeBigInt(p.size_usd),
                        entryPrice8: toSafeBigInt(p.entry_price),
                        maintMarginBps: toSafeBigInt(mkt.maint_margin_bps),
                        takerFeeBps: toSafeBigInt(mkt.taker_fee_bps),
                        gnotPrice8,
                        ugnotFactorBps,
                      })
                    : 0;
                  const softLiq = mkt
                    ? previewSoftLiqPrice({
                        market: mkt,
                        isLong: p.side === "LONG",
                        collateralDenom: p.collateral_denom,
                        collateralAmt6: toSafeBigInt(p.collateral_amt),
                        sizeUSD8: toSafeBigInt(p.size_usd),
                        entryPrice8: toSafeBigInt(p.entry_price),
                        gnotPrice8,
                        ugnotFactorBps,
                      })
                    : 0;
                  const markUsd = mark > 0 ? mark / 1e8 : 0;
                  const inSoftZone =
                    softLiq > 0 &&
                    markUsd > 0 &&
                    (p.side === "LONG" ? markUsd <= softLiq : markUsd >= softLiq);

                  return (
                    <tr key={`${p.market_id}-${p.side}`}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <button
                            className="btn-ghost"
                            style={{ border: "none", padding: 0, color: "var(--text-primary)", fontWeight: 600 }}
                            onClick={() => onSelectMarket(p.market_id)}
                          >
                            {p.market_id}
                          </button>
                          {p.fee_mode === "PNL_SHARE" && (
                            <span className="v2-pill pnl" title="Zero-Upfront PnL-Share Fee Mode">
                              PNL {((p.pnl_share_bps ?? mkt?.pnl_share_bps ?? 1500) / 100).toFixed(0)}%
                            </span>
                          )}
                          {p.skew_rebate_eligible && (
                            <span className="v2-pill rebate" title="Eligible for Skew Loss Rebate Pool on losing close">
                              Rebate
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`badge-soft ${p.side === "LONG" ? "badge-long" : "badge-short"}`}>
                          {p.side} {lev > 0 ? `${lev.toFixed(1)}x` : ""}
                        </span>
                      </td>
                      <td className="mono">{formatUsd8(p.size_usd)}</td>
                      <td className="mono">
                        {formatToken6(p.collateral_amt)} {p.collateral_denom === "ausdc" ? stableSym : "GNOT"}
                      </td>
                      <td className="mono">{formatMarketPrice(p.entry_price, mkt)}</td>
                      <td className="mono">{mark ? formatMarketPrice(mark, mkt) : "—"}</td>
                      <td className="mono" style={{ color: liq > 0 ? "var(--warn)" : "var(--text-muted)" }}>
                        <div className="pos-health-wrap">
                          <span>{liq > 0 ? formatMarketPriceNum(liq, mkt) : "—"}</span>
                          {liq > 0 && markUsd > 0 && (() => {
                            const distToLiqPct =
                              p.side === "LONG"
                                ? ((markUsd - liq) / markUsd) * 100
                                : ((liq - markUsd) / markUsd) * 100;
                            const fillPct = Math.max(6, Math.min(100, distToLiqPct * 4));
                            const healthClass =
                              distToLiqPct <= 4 ? "is-danger" : inSoftZone ? "is-warn" : "is-safe";
                            return (
                              <div
                                className="pos-health-track"
                                title={`Distance to Est. Liq: ${distToLiqPct.toFixed(2)}%`}
                              >
                                <div className={`pos-health-fill ${healthClass}`} style={{ width: `${fillPct}%` }} />
                              </div>
                            );
                          })()}
                          {softLiq > 0 && (
                            <div className={`v2-soft-hint ${inSoftZone ? "v2-soft-warn" : ""}`}>
                              Soft {formatMarketPriceNum(softLiq, mkt)}
                              {inSoftZone && <span className="badge-soft badge-warn" style={{ marginLeft: 4 }}>Soft Liq</span>}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className={`mono ${upnl >= 0 ? "pos-long" : "pos-short"}`}>
                        {upnl >= 0 ? "+" : ""}
                        {formatUsd8(upnl)} ({roi >= 0 ? "+" : ""}
                        {roi.toFixed(1)}%)
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                          {(() => {
                            const queued = presetMap.get(`${p.market_id}:${p.side}`);
                            if (!queued) return null;
                            return (
                              <>
                                <button
                                  className="btn-arm-tpsl"
                                  disabled={busyKey !== "" || !account}
                                  title={formatPresetTooltip(queued, mkt)}
                                  onClick={() => armFlashPreset(p, queued)}
                                >
                                  <Zap size={10} />
                                  Arm TP/SL
                                </button>
                                <button
                                  className="btn-arm-dismiss"
                                  title="Dismiss queued Flash TP/SL"
                                  aria-label="Dismiss queued Flash TP/SL"
                                  onClick={() => {
                                    removeFlashPreset(network.id, account, p.market_id, p.side);
                                    onFlashPresetsChanged?.();
                                  }}
                                >
                                  ×
                                </button>
                              </>
                            );
                          })()}
                          {onSharePnl && (
                            <button
                              type="button"
                              className="btn-ghost"
                              title="Share PnL Card"
                              onClick={() => {
                                const ratio = isRatioMarket(mkt);
                                onSharePnl({
                                  marketId: p.market_id,
                                  side: p.side,
                                  isRatio: ratio,
                                  entryPriceFormatted: formatMarketPrice(p.entry_price, mkt, ratio),
                                  markOrExitPriceFormatted: formatMarketPrice(mark, mkt, ratio),
                                  priceLabel: "Mark Price",
                                  pnlUsd8: upnl,
                                  roiPct: roi,
                                  leverageLabel: `${lev.toFixed(1)}x`,
                                  sizeUsd8: p.size_usd,
                                  feeMode: p.fee_mode,
                                  isClosed: false,
                                  chainId: network.chainId,
                                });
                              }}
                            >
                              <Share2 size={11} />
                            </button>
                          )}
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => openMarginModal(p)}
                          >
                            Margin
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => openTpslModal(p)}
                          >
                            TP/SL
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => closeFraction(p, 25)}
                          >
                            25%
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => closeFraction(p, 50)}
                          >
                            50%
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => reversePosition(p)}
                            title={`Close ${p.side} and prefill opposite side`}
                          >
                            {mt.reverseBtn}
                          </button>
                          <button
                            className="btn-ghost"
                            disabled={busyKey !== "" || !account}
                            onClick={() => closeFraction(p, 100)}
                          >
                            Close
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "orders" && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Market</th>
                <th>Type</th>
                <th>Side</th>
                <th>Size</th>
                <th>Trigger / Limit</th>
                <th>Commit Window</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    No open pending orders.
                  </td>
                </tr>
              ) : (
                visibleOrders.map((o) => {
                  const mkt = mktByID.get(o.market_id);
                  const mark = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
                  const isExpired = o.order_type === "MARKET" && blockTime > 0 && blockTime > o.expire_time;
                  const lockedMarket = o.order_type === "MARKET" && !isExpired;
                  const remain = Math.max(0, o.expire_time - blockTime);
                  const delayMet = mkt ? blockHeight === 0 || blockHeight >= o.commit_height + mkt.min_delay_blocks : false;
                  const canSettle = Boolean(mkt) && (o.order_type === "MARKET" ? !isExpired && delayMet : mark > 0 && isConditionalTriggerMet(o, mark));
                  const isOwner = Boolean(account) && o.trader === account;
                  const canCancel = o.order_type === "MARKET" ? isExpired : isOwner;
                  const shortTrader = o.trader ? `${o.trader.slice(0, 8)}...${o.trader.slice(-5)}` : "";

                  return (
                    <tr key={o.order_id}>
                      <td className="mono" title={shortTrader ? `Trader: ${shortTrader}` : undefined}>
                        #{o.order_id}
                        {isOwner && (
                          <span className="badge-soft badge-neutral" style={{ marginLeft: 6, fontSize: 9 }}>
                            YOU
                          </span>
                        )}
                      </td>
                      <td>{o.market_id}</td>
                      <td>
                        <span className="badge-soft badge-neutral">
                          {o.order_type}
                          {o.reduce_only ? " · R" : ""}
                        </span>
                        {o.fee_mode === "PNL_SHARE" && (
                          <span className="v2-pill pnl" style={{ marginLeft: 5 }}>
                            PNL
                          </span>
                        )}
                        {(() => {
                          if (!isOwner || o.reduce_only || o.order_type !== "MARKET") return null;
                          const queuedOrder = presetMap.get(`${o.market_id}:${o.side}`);
                          if (!queuedOrder) return null;
                          return (
                            <span
                              className="badge-soft badge-brand"
                              style={{ marginLeft: 5, fontSize: 9 }}
                              title={formatPresetTooltip(queuedOrder, mkt)}
                            >
                              TP/SL queued
                            </span>
                          );
                        })()}
                      </td>
                      <td>
                        <span className={`badge-soft ${o.side === "LONG" ? "badge-long" : "badge-short"}`}>
                          {o.side}
                        </span>
                      </td>
                      <td className="mono">{formatUsd8(o.size_delta_usd)}</td>
                      <td className="mono">
                        {o.trigger_price > 0
                          ? formatMarketPrice(o.trigger_price, mkt)
                          : formatMarketPrice(o.acceptable_price, mkt)}
                      </td>
                      <td className="mono text-secondary">
                        {o.order_type === "MARKET" ? (lockedMarket ? `Locked ${remain}s` : "Expired") : "GTC"}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          {canSettle && (
                            <button
                              className="btn-ghost"
                              disabled={!account || busyKey !== ""}
                              title="Settle permissionlessly via Adena & earn exec fee"
                              onClick={() => settleOrder(o)}
                            >
                              Settle
                            </button>
                          )}
                          <button
                            className="btn-ghost"
                            disabled={!account || !canCancel || busyKey !== ""}
                            onClick={() => cancelOrder(o.order_id)}
                          >
                            {o.order_type === "MARKET" && isExpired ? "Refund" : "Cancel"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "trades" && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Market</th>
                <th>Side</th>
                <th>Type</th>
                <th>Notional</th>
                <th>Exec Price</th>
                <th>Fee</th>
                <th style={{ textAlign: "right" }}>Realized PnL</th>
              </tr>
            </thead>
            <tbody>
              {visibleTrades.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    No settled trades recorded yet.
                  </td>
                </tr>
              ) : (
                visibleTrades.map((t, idx) => {
                  const mkt = mktByID.get(t.market_id);
                  const pnl = Number(t.realized_pnl || "0");
                  const isSoftLiq = t.order_type === "SOFT_LIQ";
                  return (
                    <tr key={`${t.order_id}-${t.order_type || "T"}-${idx}`}>
                      <td className="mono">#{t.order_id}</td>
                      <td>{t.market_id}</td>
                      <td>
                        <span className={`badge-soft ${t.side === "LONG" ? "badge-long" : "badge-short"}`}>
                          {t.side}
                        </span>
                      </td>
                      <td className="text-secondary">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                          {isSoftLiq ? (
                            <span className="v2-pill soft">SOFT LIQ</span>
                          ) : (
                            <span>{t.order_type || (t.reduce_only ? "CLOSE" : "FILL")}</span>
                          )}
                          {(t.clearing_mode ?? "").toUpperCase() === "RFQ" && (
                            <span className="v2-pill cow">RFQ</span>
                          )}
                          {(t.cow_matched_usd ?? 0) > 0 && (
                            <span className="v2-pill cow" title={`CoW matched ${formatUsd8(t.cow_matched_usd ?? 0)}`}>
                              CoW
                            </span>
                          )}
                          {t.fee_mode === "PNL_SHARE" && <span className="v2-pill pnl">PNL</span>}
                        </span>
                      </td>
                      <td className="mono">{formatUsd8(t.size_usd)}</td>
                      <td className="mono">{formatMarketPrice(t.exec_price, mkt)}</td>
                      <td className="mono text-secondary">
                        <div>{formatUsd8(t.fee_usd)}</div>
                        {(t.rebate_usd ?? 0) > 0 && (
                          <div className="pos-long" style={{ fontSize: 10 }}>
                            +{formatUsd8(t.rebate_usd ?? 0)} rebate
                          </div>
                        )}
                      </td>
                      <td className={`mono ${pnl >= 0 ? "pos-long" : "pos-short"}`} style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span>
                            {pnl >= 0 ? "+" : ""}
                            {formatUsd8(pnl)}
                          </span>
                          {onSharePnl && (t.reduce_only || pnl !== 0) && (
                            <button
                              type="button"
                              className="btn-ghost"
                              title="Share PnL Card"
                              onClick={() => {
                                const ratio = isRatioMarket(mkt);
                                onSharePnl({
                                  marketId: t.market_id,
                                  side: t.side,
                                  isRatio: ratio,
                                  entryPriceFormatted: "—",
                                  markOrExitPriceFormatted: formatMarketPrice(t.exec_price, mkt, ratio),
                                  priceLabel: "Exit Price",
                                  pnlUsd8: pnl,
                                  roiPct: null,
                                  leverageLabel: t.order_type || "CLOSE",
                                  sizeUsd8: t.size_usd,
                                  feeMode: t.fee_mode,
                                  rebateUsd8: t.rebate_usd,
                                  isClosed: true,
                                  chainId: network.chainId,
                                  timestampSec: t.timestamp,
                                });
                              }}
                            >
                              <Share2 size={11} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
      <AnimatePresence>
      {marginModalPos && (() => {
        const pos = marginModalPos;
        const mkt = mktByID.get(pos.market_id);
        const unitLabel = pos.collateral_denom === "ausdc" ? stableSym : "GNOT";
        const delta6 = parseDecimalToBigInt(marginInput, 6) ?? 0n;
        const curColl6 = toSafeBigInt(pos.collateral_amt);
        const nextColl6 =
          marginMode === "add"
            ? curColl6 + delta6
            : delta6 < curColl6
              ? curColl6 - delta6
              : 0n;
        const toUsd8 = (c6: bigint) =>
          pos.collateral_denom === "ausdc"
            ? c6 * 100n
            : (((c6 * gnotPrice8) / 1_000_000n) * ugnotFactorBps) / 10_000n;
        const curUsd8 = toUsd8(curColl6);
        const nextUsd8 = toUsd8(nextColl6);
        const curLev = curUsd8 > 0n ? pos.size_usd / Number(curUsd8) : 0;
        const nextLev = nextUsd8 > 0n ? pos.size_usd / Number(nextUsd8) : 0;
        const curLiq = mkt
          ? previewLiqPrice({
              isLong: pos.side === "LONG",
              collateralDenom: pos.collateral_denom,
              collateralAmt6: curColl6,
              sizeUSD8: toSafeBigInt(pos.size_usd),
              entryPrice8: toSafeBigInt(pos.entry_price),
              maintMarginBps: toSafeBigInt(mkt.maint_margin_bps),
              takerFeeBps: toSafeBigInt(mkt.taker_fee_bps),
              gnotPrice8,
              ugnotFactorBps,
            })
          : 0;
        const nextLiq = mkt && nextColl6 > 0n
          ? previewLiqPrice({
              isLong: pos.side === "LONG",
              collateralDenom: pos.collateral_denom,
              collateralAmt6: nextColl6,
              sizeUSD8: toSafeBigInt(pos.size_usd),
              entryPrice8: toSafeBigInt(pos.entry_price),
              maintMarginBps: toSafeBigInt(mkt.maint_margin_bps),
              takerFeeBps: toSafeBigInt(mkt.taker_fee_bps),
              gnotPrice8,
              ugnotFactorBps,
            })
          : 0;
        const maxTokens6 =
          marginMode === "add"
            ? pos.collateral_denom === "ausdc"
              ? toSafeBigInt(ausdcBalance)
              : toSafeBigInt(Math.max(0, ugnotBalance - 250_000))
            : curColl6;
        const maxTokens = Number(maxTokens6) / 1e6;

        return (
          <motion.div
            key="margin-modal"
            className="modal-backdrop"
            initial={reduced ? undefined : { opacity: 0 }}
            animate={reduced ? undefined : { opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setMarginModalKey(null)}
          >
            <motion.div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label="Adjust Position Margin"
              initial={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
              animate={reduced ? undefined : { opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong>Adjust Margin</strong>
                  <span className={`badge-soft ${pos.side === "LONG" ? "badge-long" : "badge-short"}`}>
                    {pos.market_id} {pos.side}
                  </span>
                </div>
                <button className="toast-close" aria-label="Close modal" onClick={() => setMarginModalKey(null)}>
                  <X size={15} />
                </button>
              </div>

              <div className="modal-body">
                <div className="side-split">
                  <button
                    className={`side-btn ${marginMode === "add" ? "is-long" : ""}`}
                    onClick={() => {
                      setMarginMode("add");
                      setMarginInput("");
                    }}
                  >
                    Add Margin
                  </button>
                  <button
                    className={`side-btn ${marginMode === "remove" ? "is-short" : ""}`}
                    onClick={() => {
                      setMarginMode("remove");
                      setMarginInput("");
                    }}
                  >
                    Remove Margin
                  </button>
                </div>

                <div className="field-group">
                  <div className="field-label">
                    <span>Amount ({unitLabel})</span>
                    <span className="mono text-secondary">
                      {marginMode === "add" ? "Avail" : "Current"}: {maxTokens.toFixed(2)} {unitLabel}
                    </span>
                  </div>
                  <div className="input-box">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0.00"
                      value={marginInput}
                      onChange={(e) => setMarginInput(e.target.value)}
                    />
                    <span className="input-suffix">{unitLabel}</span>
                  </div>
                  <div className="pct-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                    {[25, 50, 75].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className="pct-chip"
                        onClick={() => {
                          const v6 = (maxTokens6 * toSafeBigInt(pct)) / 100n;
                          setMarginInput(formatFixedFloor(v6, 6, 6));
                        }}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="summary-panel">
                  <div className="summary-row">
                    <span>Collateral</span>
                    <strong>
                      {formatToken6(pos.collateral_amt)} → {formatToken6(Number(nextColl6))} {unitLabel}
                    </strong>
                  </div>
                  <div className="summary-row">
                    <span>Leverage</span>
                    <strong>
                      {curLev > 0 ? `${curLev.toFixed(2)}x` : "—"} → {nextLev > 0 ? `${nextLev.toFixed(2)}x` : "—"}
                    </strong>
                  </div>
                  <div className="summary-row">
                    <span>Est. Liq Price</span>
                    <strong style={{ color: "var(--warn)" }}>
                      {curLiq > 0 ? formatMarketPriceNum(curLiq, mkt) : "—"} →{" "}
                      {nextLiq > 0 ? formatMarketPriceNum(nextLiq, mkt) : "—"}
                    </strong>
                  </div>
                </div>

                <div className="modal-actions">
                  <button className="btn" onClick={() => setMarginModalKey(null)}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-primary"
                    disabled={busyKey !== "" || delta6 <= 0n}
                    onClick={submitMarginChange}
                  >
                    {busyKey ? "Signing..." : marginMode === "add" ? "Confirm Add Margin" : "Confirm Remove Margin"}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        );
      })()}

      {tpslModalPos && (() => {
        const pos = tpslModalPos;
        const mkt = mktByID.get(pos.market_id);
        const mark8 = deriveMarketTick(mkt, ticksByFeed)?.mark_price ?? 0;
        const markUsd = mark8 > 0 ? mark8 / 1e8 : pos.entry_price / 1e8;
        const unit = isRatioMarket(mkt) ? marketQuoteSymbol(mkt) : "USD";
        const tp8Big = tpInput.trim() ? (parseDecimalToBigInt(tpInput, 8) ?? 0n) : 0n;
        const sl8Big = slInput.trim() ? (parseDecimalToBigInt(slInput, 8) ?? 0n) : 0n;
        const tpPnl = tp8Big > 0n ? computePositionPnLUSD8(pos, Number(tp8Big)) : null;
        const slPnl = sl8Big > 0n ? computePositionPnLUSD8(pos, Number(sl8Big)) : null;

        return (
          <motion.div
            key="tpsl-modal"
            className="modal-backdrop"
            initial={reduced ? undefined : { opacity: 0 }}
            animate={reduced ? undefined : { opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setTpslModalKey(null)}
          >
            <motion.div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label="Attach TP/SL"
              initial={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
              animate={reduced ? undefined : { opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong>Attach TP / SL</strong>
                  <span className={`badge-soft ${pos.side === "LONG" ? "badge-long" : "badge-short"}`}>
                    {pos.market_id} {pos.side}
                  </span>
                </div>
                <button className="toast-close" aria-label="Close modal" onClick={() => setTpslModalKey(null)}>
                  <X size={15} />
                </button>
              </div>

              <div className="modal-body">
                <div className="summary-panel">
                  <div className="summary-row">
                    <span>Size (Reduce-Only)</span>
                    <strong>{formatUsd8(pos.size_usd)}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Entry / Mark</span>
                    <strong>
                      {formatMarketPrice(pos.entry_price, mkt)} / {formatMarketPriceNum(markUsd, mkt)}
                    </strong>
                  </div>
                </div>

                <div className="field-group">
                  <div className="field-label">
                    <span>Take Profit Price ({unit})</span>
                    <span className="mono pos-long">
                      {tpPnl !== null ? `${tpPnl >= 0 ? "+" : ""}${formatUsd8(tpPnl)} est.` : pos.side === "LONG" ? "> Mark" : "< Mark"}
                    </span>
                  </div>
                  <div className="input-box">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Optional TP trigger..."
                      value={tpInput}
                      onChange={(e) => setTpInput(e.target.value)}
                    />
                    <span className="input-suffix">{unit}</span>
                  </div>
                </div>

                <div className="field-group">
                  <div className="field-label">
                    <span>Stop Loss Price ({unit})</span>
                    <span className="mono pos-short">
                      {slPnl !== null ? `${slPnl >= 0 ? "+" : ""}${formatUsd8(slPnl)} est.` : pos.side === "LONG" ? "< Mark" : "> Mark"}
                    </span>
                  </div>
                  <div className="input-box">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Optional SL trigger..."
                      value={slInput}
                      onChange={(e) => setSlInput(e.target.value)}
                    />
                    <span className="input-suffix">{unit}</span>
                  </div>
                </div>

                <div className="modal-actions">
                  <button className="btn" onClick={() => setTpslModalKey(null)}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-primary"
                    disabled={busyKey !== "" || (!tpInput.trim() && !slInput.trim())}
                    onClick={submitTpslOrders}
                  >
                    {busyKey ? "Signing..." : "Submit TP / SL"}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        );
      })()}
      </AnimatePresence>
    </section>
  );
}
