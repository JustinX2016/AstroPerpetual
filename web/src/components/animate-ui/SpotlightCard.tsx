import React, { useState } from "react";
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
 * and smooth spring reveal entrance.
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = "",
  style,
  delay = 0,
  glowColor = "rgba(8, 71, 247, 0.17)",
  onClick,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const reduced = useReducedMotion();

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  return (
    <motion.div
      className={`spotlight-card ${className}`.trim()}
      style={style}
      initial={reduced ? undefined : { opacity: 0, y: 12 }}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setPos(null)}
      onClick={onClick}
    >
      {pos && (
        <div
          aria-hidden="true"
          className="spotlight-glow"
          style={{
            background: `radial-gradient(360px circle at ${pos.x}px ${pos.y}px, ${glowColor}, transparent 72%)`,
          }}
        />
      )}
      <div className="spotlight-inner">{children}</div>
    </motion.div>
  );
};
