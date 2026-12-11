import {
  ArrowLeft,
  ArrowRight,
  Check,
  Coins,
  GraduationCap,
  Lightbulb,
  Maximize2,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n";
import { SpotlightCard } from "./animate-ui";
import type { AppTab } from "./Header";

interface GuideViewProps {
  onLaunchTrade: (marketId?: string) => void;
  onNavigate: (tab: AppTab) => void;
  onOpenOnboarding: () => void;
}

const GUIDE_DONE_STORAGE_KEY = "astroperp:guide:done:v1";

function loadCompletedStepIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUIDE_DONE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 32);
  } catch {
    return [];
  }
}

export function GuideView({ onLaunchTrade, onNavigate, onOpenOnboarding }: GuideViewProps) {
  const { m } = useI18n();
  const g = m.guide;
  const steps = g.steps;

  const [activeIdx, setActiveIdx] = useState(0);
  const [activePin, setActivePin] = useState<number | null>(1);
  const [doneIds, setDoneIds] = useState<string[]>(loadCompletedStepIds);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const step = steps[activeIdx] ?? steps[0];
  const isDone = doneIds.includes(step.id);
  const completedCount = steps.filter((s) => doneIds.includes(s.id)).length;
  const progressPct = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;

  useEffect(() => {
    try {
      window.localStorage.setItem(GUIDE_DONE_STORAGE_KEY, JSON.stringify(doneIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [doneIds]);

  useEffect(() => {
    setActivePin(step.pins[0]?.num ?? null);
  }, [step.id, step.pins]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxOpen(false);
      } else if (e.key === "ArrowRight") {
        setActiveIdx((idx) => (idx + 1) % steps.length);
      } else if (e.key === "ArrowLeft") {
        setActiveIdx((idx) => (idx - 1 + steps.length) % steps.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen, steps.length]);

  function toggleDone(id: string) {
    setDoneIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function handleStepAction() {
    if (step.actionKind === "onboarding") {
      onOpenOnboarding();
    } else if (step.actionKind === "trade") {
      onLaunchTrade(step.actionTarget);
    } else if (step.actionKind === "tab" && step.actionTarget) {
      onNavigate(step.actionTarget as AppTab);
    }
  }

  function handleCompleteAndNext() {
    if (!isDone) {
      setDoneIds((prev) => (prev.includes(step.id) ? prev : [...prev, step.id]));
    }
    if (activeIdx < steps.length - 1) {
      setActiveIdx(activeIdx + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const selectedPin = step.pins.find((p) => p.num === activePin) ?? step.pins[0] ?? null;

  return (
    <div className="page-container">
      {/* Guide Hero Banner */}
      <SpotlightCard className="guide-hero" glowColor="rgba(59, 130, 246, 0.18)">
        <div className="guide-hero-top">
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 740 }}>
            <span className="v2-pill cow" style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <GraduationCap size={12} />
              {g.eyebrow}
            </span>
            <h1 style={{ margin: 0, fontSize: 24, letterSpacing: "-0.02em" }}>{g.title}</h1>
            <p className="text-secondary" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
              {g.subtitle}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenOnboarding}>
              <Coins size={12} />
              <span>{g.setupCta}</span>
            </button>
            {doneIds.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDoneIds([])}
                title={g.resetProgress}
              >
                <RotateCcw size={12} />
                <span>{g.resetProgress}</span>
              </button>
            )}
          </div>
        </div>

        <div className="guide-progress-row">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11.5 }}>
            <span className="text-secondary">{g.progressLabel}</span>
            <span className="mono pos-long">
              {completedCount} / {steps.length} {g.completedCountSuffix} ({progressPct}%)
            </span>
          </div>
          <div className="guide-progress-track">
            <div className="guide-progress-fill" style={{ width: `${Math.max(4, progressPct)}%` }} />
          </div>
        </div>
      </SpotlightCard>

      {/* Main 2-Column Interactive Guide */}
      <div className="guide-layout">
        <aside className="guide-sidebar" aria-label={g.allStepsTitle}>
          {steps.map((s, idx) => {
            const cur = idx === activeIdx;
            const done = doneIds.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                className={`guide-step-btn ${cur ? "is-active" : ""} ${done ? "is-done" : ""}`}
                onClick={() => setActiveIdx(idx)}
              >
                <span className="guide-step-badge mono">{done ? <Check size={12} /> : s.num}</span>
                <span className="guide-step-copy">
                  <strong>{s.shortTitle}</strong>
                  <span className="mono text-muted">{s.duration}</span>
                </span>
              </button>
            );
          })}
        </aside>

        <article className="guide-main card-panel">
          <div className="pane-bar" style={{ gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="v2-pill cow mono">
                {g.stepPrefix} {step.num} / {String(steps.length).padStart(2, "0")} · {step.duration}
              </span>
              <span className="v2-pill">{step.badge}</span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${isDone ? "is-guide-done" : ""}`}
                onClick={() => toggleDone(step.id)}
              >
                <Check size={12} />
                <span>{isDone ? g.doneBadge : g.markDone}</span>
              </button>
            </div>
          </div>

          <div className="card-panel-body" style={{ gap: 16 }}>
            <div>
              <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>{step.title}</h2>
              <p className="text-secondary" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                {step.summary}
              </p>
            </div>

            {/* Interactive Screenshot Viewer */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <span className="text-muted" style={{ fontSize: 11.5 }}>
                  {g.pinPrompt}
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setLightboxOpen(true)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <Maximize2 size={12} />
                  <span>{g.zoomBtn}</span>
                </button>
              </div>

              <div className="guide-shot-frame">
                <img
                  src={step.image}
                  alt={step.title}
                  className="guide-shot-img"
                  onClick={() => setLightboxOpen(true)}
                />
                {step.pins.map((pin) => {
                  const pinActive = activePin === pin.num;
                  return (
                    <button
                      key={pin.num}
                      type="button"
                      className={`guide-pin ${pinActive ? "is-active" : ""}`}
                      style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePin(pin.num);
                      }}
                      onMouseEnter={() => setActivePin(pin.num)}
                      aria-label={`${pin.num}. ${pin.label}`}
                    >
                      <span className="mono">{pin.num}</span>
                      {pinActive && <span className="guide-pin-tip">{pin.label}</span>}
                    </button>
                  );
                })}
              </div>

              {/* Callout Legend Cards */}
              <div className="guide-pin-legend">
                {step.pins.map((pin) => {
                  const pinActive = activePin === pin.num;
                  return (
                    <button
                      key={pin.num}
                      type="button"
                      className={`guide-pin-card ${pinActive ? "is-active" : ""}`}
                      onClick={() => setActivePin(pin.num)}
                    >
                      <div className="guide-pin-card-head">
                        <span className="guide-pin-card-num mono">{pin.num}</span>
                        <strong>{pin.label}</strong>
                      </div>
                      <p className="text-secondary">{pin.detail}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Numbered Step Instructions */}
            <div className="guide-steps-box">
              <strong style={{ fontSize: 13 }}>{g.instructionsTitle}</strong>
              <ol className="guide-steps-ol">
                {step.instructions.map((line, i) => (
                  <li key={`${step.id}-inst-${i}`}>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Pro Tip & Optional Warning */}
            <div className="guide-callout is-tip">
              <Lightbulb size={15} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>{g.tipLabel}:</strong> <span>{step.tip}</span>
              </div>
            </div>

            {step.warning && (
              <div className="guide-callout is-warn">
                <ShieldAlert size={15} color="var(--warn)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>{g.warningLabel}:</strong> <span>{step.warning}</span>
                </div>
              </div>
            )}

            {/* Footer Controls */}
            <div className="guide-footer-nav">
              <button
                type="button"
                className="btn"
                disabled={activeIdx === 0}
                onClick={() => {
                  setActiveIdx((i) => Math.max(0, i - 1));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                <ArrowLeft size={13} />
                <span>{g.prevBtn}</span>
              </button>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn" onClick={handleStepAction}>
                  <span>{step.actionLabel}</span>
                  <ArrowRight size={13} />
                </button>

                {activeIdx < steps.length - 1 ? (
                  <button type="button" className="btn btn-primary" onClick={handleCompleteAndNext}>
                    <span>{g.completeNextBtn}</span>
                    <ArrowRight size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (!isDone) setDoneIds((prev) => [...prev, step.id]);
                    }}
                  >
                    <Check size={13} />
                    <span>{g.doneBadge}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </article>
      </div>

      {/* Visual All-8-Steps Thumbnail Grid */}
      <section className="home-section" aria-label={g.allStepsTitle}>
        <div className="home-section-head">
          <div>
            <span className="stat-label">{g.allStepsEyebrow}</span>
            <h2 style={{ margin: "4px 0 0" }}>{g.allStepsTitle}</h2>
          </div>
          <span className="mono text-muted" style={{ fontSize: 11 }}>
            {completedCount}/{steps.length} {g.completedCountSuffix}
          </span>
        </div>

        <div className="guide-overview-grid">
          {steps.map((s, idx) => {
            const cur = idx === activeIdx;
            const done = doneIds.includes(s.id);
            return (
              <button
                key={`thumb-${s.id}`}
                type="button"
                className={`guide-thumb-card ${cur ? "is-active" : ""}`}
                onClick={() => {
                  setActiveIdx(idx);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                <div className="guide-thumb-img-wrap">
                  <img src={s.image} alt={s.shortTitle} loading="lazy" />
                  <span className="guide-thumb-num mono">{s.num}</span>
                  {done && (
                    <span className="guide-thumb-done">
                      <Check size={11} />
                    </span>
                  )}
                </div>
                <div className="guide-thumb-meta">
                  <strong>{s.shortTitle}</strong>
                  <span className="mono text-muted">{g.openStepLabel} →</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Fullscreen Lightbox Modal */}
      {lightboxOpen && (
        <div
          className="ap-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={step.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="ap-modal guide-lightbox">
            <div className="ap-modal-head">
              <div>
                <span className="stat-label mono">
                  {g.stepPrefix} {step.num} / {String(steps.length).padStart(2, "0")} · {step.badge}
                </span>
                <h3 style={{ margin: "2px 0 0", fontSize: 15 }}>{step.title}</h3>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setActiveIdx((idx) => (idx - 1 + steps.length) % steps.length)}
                  aria-label={g.prevBtn}
                >
                  <ArrowLeft size={13} />
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setActiveIdx((idx) => (idx + 1) % steps.length)}
                  aria-label={g.nextBtn}
                >
                  <ArrowRight size={13} />
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setLightboxOpen(false)}
                  aria-label={g.closeLightbox}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="ap-modal-body" style={{ padding: 14 }}>
              <div className="guide-shot-frame">
                <img src={step.image} alt={step.title} className="guide-shot-img" />
                {step.pins.map((pin) => {
                  const pinActive = activePin === pin.num;
                  return (
                    <button
                      key={`lb-pin-${pin.num}`}
                      type="button"
                      className={`guide-pin ${pinActive ? "is-active" : ""}`}
                      style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                      onClick={() => setActivePin(pin.num)}
                      aria-label={`${pin.num}. ${pin.label}`}
                    >
                      <span className="mono">{pin.num}</span>
                    </button>
                  );
                })}
              </div>

              {selectedPin && (
                <div className="guide-callout is-tip" style={{ marginTop: 4 }}>
                  <span className="guide-pin-card-num mono">{selectedPin.num}</span>
                  <div>
                    <strong>{selectedPin.label}:</strong> <span>{selectedPin.detail}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
