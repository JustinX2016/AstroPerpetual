import { useId } from "react";

interface MiniSparklineProps {
  values: number[];
  positive?: boolean;
  width?: number;
  height?: number;
  className?: string;
}

export function MiniSparkline({
  values,
  positive = true,
  width = 88,
  height = 24,
  className,
}: MiniSparklineProps) {
  const gradId = useId();
  const clean = values.filter((v) => Number.isFinite(v) && v > 0);
  const stroke = positive ? "#10b981" : "#ef4444";

  if (clean.length < 2) {
    const midY = (height / 2).toFixed(1);
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={className}
        aria-hidden="true"
      >
        <line
          x1="2"
          y1={midY}
          x2={width - 2}
          y2={midY}
          stroke="rgba(148, 163, 184, 0.28)"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  let min = clean[0];
  let max = clean[0];
  for (const v of clean) {
    if (v < min) min = v;
    if (v > max) max = v;
  }

  if (max === min) {
    const midY = (height / 2).toFixed(1);
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={className}
        aria-hidden="true"
      >
        <line
          x1="2"
          y1={midY}
          x2={width - 2}
          y2={midY}
          stroke={stroke}
          strokeWidth="1.4"
          strokeOpacity="0.55"
          strokeDasharray="2.5 2.5"
        />
      </svg>
    );
  }

  const padX = 2;
  const padY = 3;
  const spanX = width - padX * 2;
  const spanY = height - padY * 2;
  const range = max - min;

  const coords = clean.map((v, i) => {
    const x = padX + (i / (clean.length - 1)) * spanX;
    const y = padY + (1 - (v - min) / range) * spanY;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const linePts = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const areaPts = `${coords[0][0]},${height} ${linePts} ${coords[coords.length - 1][0]},${height}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <polygon points={areaPts} fill={`url(#${gradId})`} />
      <polyline
        points={linePts}
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
