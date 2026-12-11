import React, { useMemo } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";

interface StarsLayerProps {
  count: number;
  size: number;
  duration: number;
  color: string;
  spreadX: number;
  spreadY: number;
}

function generateStarsBoxShadow(
  count: number,
  width: number,
  height: number,
  color: string,
  seedOffset: number
): string {
  const shadows: string[] = [];
  let seed = 1337 + seedOffset * 97;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const x = Math.floor(nextRand() * width);
    const y = Math.floor(nextRand() * height);
    shadows.push(`${x}px ${y}px ${color}`);
  }
  return shadows.join(", ");
}

const StarsLayer: React.FC<StarsLayerProps> = ({ count, size, duration, color, spreadX, spreadY }) => {
  const reduced = useReducedMotion();
  const boxShadow = useMemo(
    () => generateStarsBoxShadow(count, spreadX, spreadY, color, count + size * 13),
    [count, spreadX, spreadY, color, size]
  );

  return (
    <motion.div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
      }}
      animate={reduced ? undefined : { y: [0, -spreadY] }}
      transition={
        reduced
          ? undefined
          : {
              repeat: Infinity,
              duration,
              ease: "linear",
            }
      }
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "999px",
          background: "transparent",
          boxShadow,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: spreadY,
          left: 0,
          width: size,
          height: size,
          borderRadius: "999px",
          background: "transparent",
          boxShadow,
        }}
      />
    </motion.div>
  );
};

interface StarsBackgroundProps {
  children?: React.ReactNode;
  className?: string;
  factor?: number;
}

/**
 * Animated 3-layer cosmic starfield following `imskyleen/animate-ui` StarsBackground
 * with cursor spring parallax and automatic `useReducedMotion` compliance.
 */
export const StarsBackground: React.FC<StarsBackgroundProps> = ({
  children,
  className = "",
  factor = 0.03,
}) => {
  const reduced = useReducedMotion();
  const offsetX = useMotionValue(0);
  const offsetY = useMotionValue(0);

  const springX = useSpring(offsetX, { stiffness: 60, damping: 20 });
  const springY = useSpring(offsetY, { stiffness: 60, damping: 20 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    offsetX.set(-(e.clientX - cx) * factor);
    offsetY.set(-(e.clientY - cy) * factor);
  };

  return (
    <div
      className={`stars-wrapper ${className}`.trim()}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => {
        offsetX.set(0);
        offsetY.set(0);
      }}
    >
      <motion.div
        aria-hidden="true"
        className="stars-canvas"
        style={reduced ? undefined : { x: springX, y: springY }}
      >
        <StarsLayer count={130} size={1} duration={65} color="rgba(199,210,254,0.62)" spreadX={1600} spreadY={1200} />
        <StarsLayer count={50} size={2} duration={95} color="rgba(96,165,250,0.46)" spreadX={1600} spreadY={1200} />
        <StarsLayer count={20} size={3} duration={135} color="rgba(34,211,238,0.36)" spreadX={1600} spreadY={1200} />
      </motion.div>
      <div className="stars-content">{children}</div>
    </div>
  );
};
