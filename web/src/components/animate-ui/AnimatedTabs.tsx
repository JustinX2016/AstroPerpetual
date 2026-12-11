import React from "react";
import { motion, useReducedMotion } from "motion/react";

export interface AnimatedTabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
}

interface AnimatedTabsProps<T extends string> {
  items: AnimatedTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  layoutId: string;
  variant?: "nav" | "segmented" | "underline";
  ariaLabel?: string;
  className?: string;
}

/**
 * Reusable spring-gliding tab bar inspired by `imskyleen/animate-ui` Tabs + MotionHighlight.
 */
export function AnimatedTabs<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  variant = "segmented",
  ariaLabel,
  className = "",
}: AnimatedTabsProps<T>) {
  const reduced = useReducedMotion();

  const containerClass =
    variant === "nav"
      ? "nav-tabs-track"
      : variant === "underline"
        ? "u-tabs"
        : "seg-tabs-track";

  const btnBase =
    variant === "nav"
      ? "nav-link"
      : variant === "underline"
        ? "u-tab has-glider"
        : "seg-tab-btn";

  const gliderClass =
    variant === "nav"
      ? "nav-glider"
      : variant === "underline"
        ? "u-tab-glider"
        : "seg-glider";

  return (
    <div className={`${containerClass} ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`${btnBase} animated-tab-btn ${active ? "active" : ""}`}
            onClick={() => onChange(item.id)}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className={gliderClass}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 420, damping: 34 }
                }
              />
            )}
            <span className="animated-tab-label">
              {item.icon}
              <span>{item.label}</span>
              {item.badge !== undefined && <span className="u-tab-count">{item.badge}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
