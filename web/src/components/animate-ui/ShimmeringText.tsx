import React from "react";
import { motion, useReducedMotion } from "motion/react";

interface ShimmeringTextProps {
  children: React.ReactNode;
  duration?: number;
  className?: string;
}

/**
 * Subtle glint-wave shimmering text label inspired by `imskyleen/animate-ui` ShimmeringText.
 */
export const ShimmeringText: React.FC<ShimmeringTextProps> = ({
  children,
  duration = 3.6,
  className = "",
}) => {
  const reduced = useReducedMotion();

  return (
    <motion.span
      className={`shimmer-text ${className}`.trim()}
      animate={reduced ? undefined : { backgroundPosition: ["160% 50%", "-60% 50%"] }}
      transition={
        reduced
          ? undefined
          : { duration, repeat: Infinity, ease: "linear", repeatDelay: 1.2 }
      }
    >
      {children}
    </motion.span>
  );
};
