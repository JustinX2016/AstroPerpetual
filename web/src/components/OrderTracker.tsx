import { Check, ChevronDown, ChevronUp, Clock, Layers } from "lucide-react";
import { useEffect, useState } from "react";
import type { LPRequestInfo, PendingOrderInfo } from "../types/perp";

interface OrderTrackerProps {
  account: string;
  pendingOrders: PendingOrderInfo[];
  lpRequests: LPRequestInfo[];
  blockHeight: number;
  blockTime: number;
  onInspectOrders?: () => void;
  onInspectVault?: () => void;
}

export function OrderTracker({
  account,
  pendingOrders,
  lpRequests,
  blockHeight,
  blockTime,
  onInspectOrders,
  onInspectVault,
}: OrderTrackerProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  if (!account) return null;

  const addrLower = account.toLowerCase();
  const activeCommits = pendingOrders.filter(
    (o) => o.trader.toLowerCase() === addrLower && o.order_type === "MARKET"
  );
  const activeLp = lpRequests.filter((r) => r.provider.toLowerCase() === addrLower);

  const totalCount = activeCommits.length + activeLp.length;
  if (totalCount === 0) return null;

  const effectiveNow = Math.max(nowSec, blockTime);

  return (
    <aside className="order-tracker" aria-label="Live Commit-Reveal Tracker">
      <div
        className="order-tracker-head"
        role="button"
        tabIndex={0}
        onClick={() => setCollapsed((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setCollapsed((v) => !v);
          }
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="live-dot is-poll" />
          <strong style={{ fontSize: 11.5 }}>Commit-Reveal Queue ({totalCount})</strong>
        </div>
        {collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </div>

      {!collapsed && (
        <div className="order-tracker-list">
          {activeCommits.map((ord) => {
            const minHeight = ord.commit_height + 1;
            const remWindow = Math.max(0, ord.expire_time - effectiveNow);
            const expired = ord.expire_time > 0 && effectiveNow > ord.expire_time;
            const ready = !expired && blockHeight >= minHeight;
            return (
              <div key={`ord-${ord.order_id}`} className="order-tracker-item">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>
                    <strong className={ord.side === "LONG" ? "pos-long" : "pos-short"}>{ord.side}</strong>{" "}
                    <span>{ord.market_id}</span>{" "}
                    <span className="mono text-muted">#{ord.order_id}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 10, color: expired ? "var(--short)" : ready ? "var(--long)" : "var(--warn)" }}>
                    {expired ? "Expired" : ready ? `Settling (${remWindow}s)` : `Wait blk #${minHeight}`}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div className="lp-stepper">
                    <span className="lp-step-dot is-done">
                      <Check size={9} style={{ verticalAlign: -1 }} /> Commit
                    </span>
                    <span className={`lp-step-dot ${ready ? "is-done" : "is-active"}`}>
                      Delay
                    </span>
                    <span className={`lp-step-dot ${ready && !expired ? "is-active" : ""}`}>
                      Settle
                    </span>
                  </div>
                  {onInspectOrders && (
                    <button type="button" className="btn-ghost" style={{ height: 20, fontSize: 10 }} onClick={onInspectOrders}>
                      View
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {activeLp.map((req) => {
            const minHeight = req.commit_height + 1;
            const ready = blockHeight >= minHeight && effectiveNow >= req.commit_time + 1;
            return (
              <div key={`lp-${req.request_id}`} className="order-tracker-item">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Layers size={11} color="var(--brand-tint)" />
                    <strong>LP {req.action}</strong> ({req.tranche})
                  </span>
                  <span className="mono text-muted" style={{ fontSize: 10 }}>
                    #{req.request_id}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div className="lp-stepper">
                    <span className="lp-step-dot is-done">Commit</span>
                    <span className={`lp-step-dot ${ready ? "is-done" : "is-active"}`}>
                      <Clock size={9} style={{ verticalAlign: -1 }} /> 1 blk
                    </span>
                    <span className={`lp-step-dot ${ready ? "is-active" : ""}`}>Settle</span>
                  </div>
                  {onInspectVault && (
                    <button type="button" className="btn-ghost" style={{ height: 20, fontSize: 10 }} onClick={onInspectVault}>
                      Vault
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
