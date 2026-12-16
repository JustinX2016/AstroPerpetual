import React, { useRef } from "react";
import { motion, useReducedMotion } from "motion/react";

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  delay?: number;
  glowColor?: string;
  onClick?: () => void;
}

/**
 * Interactive dark institutional card with cursor-following cobalt radial spotlight glow
 * using direct CSS custom properties (no React re-renders per mousemove).
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = "",
  style,
  delay = 0,
  glowColor = "rgba(8, 71, 247, 0.17)",
  onClick,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--my", `${e.clientY - rect.top}px`);
    el.style.setProperty("--spot-opacity", "1");
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (el) el.style.setProperty("--spot-opacity", "0");
  };

  return (
    <motion.div
      ref={cardRef}
      className={`spotlight-card ${className}`.trim()}
      style={{
        ...style,
        ["--spot-color" as string]: glowColor,
      }}
      initial={reduced ? undefined : { opacity: 0, y: 12 }}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
    >
      <div
        aria-hidden="true"
        className="spotlight-glow"
        style={{
          background: "radial-gradient(360px circle at var(--mx, -999px) var(--my, -999px), var(--spot-color, rgba(8, 71, 247, 0.17)), transparent 72%)",
          opacity: "var(--spot-opacity, 0)" as unknown as number,
        }}
      />
      <div className="spotlight-inner">{children}</div>
    </motion.div>
  );
};
