import React from "react";
import { motion, useReducedMotion } from "motion/react";

interface GradientTextProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Smooth cobalt-ice-cyan gradient display text inspired by `imskyleen/animate-ui` GradientText.
 */
export const GradientText: React.FC<GradientTextProps> = ({ children, className = "" }) => {
  const reduced = useReducedMotion();

  return (
    <motion.span
      className={`gradient-text ${className}`.trim()}
      animate={
        reduced
          ? undefined
          : { backgroundPosition: ["0% 50%", "100% 50%", "0% 50%"] }
      }
      transition={
        reduced
          ? undefined
          : { duration: 9, repeat: Infinity, ease: "linear" }
      }
    >
      {children}
    </motion.span>
  );
};
