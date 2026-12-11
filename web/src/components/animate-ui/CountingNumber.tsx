import React, { useEffect, useRef, useState } from "react";
import { useInView, useMotionValue, useReducedMotion, useSpring } from "motion/react";

interface CountingNumberProps {
  number: number;
  fromNumber?: number;
  decimalPlaces?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

/**
 * Viewport-triggered spring counter inspired by `imskyleen/animate-ui` CountingNumber.
 */
export const CountingNumber: React.FC<CountingNumberProps> = ({
  number,
  fromNumber = 0,
  decimalPlaces = 0,
  prefix = "",
  suffix = "",
  className = "",
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.25 });
  const reduced = useReducedMotion();
  const mv = useMotionValue(fromNumber);
  const spring = useSpring(mv, { stiffness: 90, damping: 20 });
  const [display, setDisplay] = useState<string>(
    fromNumber.toLocaleString("en-US", {
      minimumFractionDigits: decimalPlaces,
      maximumFractionDigits: decimalPlaces,
    })
  );

  useEffect(() => {
    if (reduced) {
      setDisplay(
        number.toLocaleString("en-US", {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        })
      );
      return;
    }
    if (inView) {
      mv.set(number);
    }
  }, [inView, number, reduced, mv, decimalPlaces]);

  useEffect(() => {
    if (reduced) return;
    const unsub = spring.on("change", (latest) => {
      setDisplay(
        latest.toLocaleString("en-US", {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        })
      );
    });
    return () => unsub();
  }, [spring, decimalPlaces, reduced]);

  return (
    <span ref={ref} className={`mono ${className}`.trim()}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
};
