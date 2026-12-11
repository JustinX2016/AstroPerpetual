import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

interface SlidingNumberProps {
  number: number;
  decimalPlaces?: number;
  thousandSeparator?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
}

const DIGIT_LIST = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

const SlidingDigit: React.FC<{ digit: string }> = ({ digit }) => {
  const num = Number(digit);
  const reduced = useReducedMotion();

  if (Number.isNaN(num)) {
    return <span>{digit}</span>;
  }

  return (
    <span className="sliding-digit-col" aria-hidden="true">
      <motion.span
        className="sliding-digit-track"
        animate={{ y: `${-num * 10}%` }}
        transition={
          reduced
            ? { duration: 0 }
            : { type: "spring", stiffness: 210, damping: 22, mass: 0.7 }
        }
      >
        {DIGIT_LIST.map((d) => (
          <span key={d} className="sliding-digit-item">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
};

/**
 * Odometer-style vertical spring digit roller inspired by `imskyleen/animate-ui` SlidingNumber.
 */
export const SlidingNumber: React.FC<SlidingNumberProps> = ({
  number,
  decimalPlaces = 0,
  thousandSeparator = ",",
  prefix = "",
  suffix = "",
  className = "",
}) => {
  const safe = Number.isFinite(number) ? number : 0;
  const formatted = safe
    .toLocaleString("en-US", {
      minimumFractionDigits: decimalPlaces,
      maximumFractionDigits: decimalPlaces,
      useGrouping: thousandSeparator !== "",
    })
    .replace(/,/g, thousandSeparator);

  const chars = formatted.split("");

  return (
    <span className={`sliding-number mono ${className}`.trim()} aria-label={`${prefix}${formatted}${suffix}`}>
      {prefix && <span>{prefix}</span>}
      <AnimatePresence initial={false} mode="popLayout">
        {chars.map((ch, idx) =>
          /\d/.test(ch) ? (
            <SlidingDigit key={`d-${chars.length - idx}`} digit={ch} />
          ) : (
            <span key={`sep-${chars.length - idx}-${ch}`} className="sliding-sep">
              {ch}
            </span>
          )
        )}
      </AnimatePresence>
      {suffix && <span>{suffix}</span>}
    </span>
  );
};
