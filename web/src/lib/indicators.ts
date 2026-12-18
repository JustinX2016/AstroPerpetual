import type { CandleBar } from "../types/perp";

export interface LinePoint {
  time: number;
  value: number;
}

export interface BollingerResult {
  upper: LinePoint[];
  middle: LinePoint[];
  lower: LinePoint[];
}

export function toHeikinAshi(bars: CandleBar[]): CandleBar[] {
  if (!bars.length) return [];
  const out: CandleBar[] = [];
  let prevHaOpen = (bars[0].open + bars[0].close) / 2;
  let prevHaClose = (bars[0].open + bars[0].high + bars[0].low + bars[0].close) / 4;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen = i === 0 ? prevHaOpen : (prevHaOpen + prevHaClose) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    out.push({
      time: b.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: b.volume,
    });
    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }
  return out;
}

export function computeSMA(bars: CandleBar[], period: number): LinePoint[] {
  if (period <= 0 || bars.length < period) return [];
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) {
      sum -= bars[i - period].close;
    }
    if (i >= period - 1) {
      out.push({ time: bars[i].time, value: sum / period });
    }
  }
  return out;
}

export function computeEMA(bars: CandleBar[], period: number): LinePoint[] {
  if (period <= 0 || bars.length < period) return [];
  const out: LinePoint[] = [];
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) {
    seed += bars[i].close;
  }
  let ema = seed / period;
  out.push({ time: bars[period - 1].time, value: ema });
  for (let i = period; i < bars.length; i++) {
    ema = bars[i].close * k + ema * (1 - k);
    out.push({ time: bars[i].time, value: ema });
  }
  return out;
}

export function computeBollingerBands(bars: CandleBar[], period = 20, mult = 2): BollingerResult {
  const upper: LinePoint[] = [];
  const middle: LinePoint[] = [];
  const lower: LinePoint[] = [];
  if (period <= 1 || bars.length < period) return { upper, middle, lower };

  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += bars[j].close;
    }
    const mean = sum / period;
    let sqDiff = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].close - mean;
      sqDiff += d * d;
    }
    const stdDev = Math.sqrt(sqDiff / period);
    const t = bars[i].time;
    middle.push({ time: t, value: mean });
    upper.push({ time: t, value: mean + mult * stdDev });
    lower.push({ time: t, value: Math.max(0, mean - mult * stdDev) });
  }
  return { upper, middle, lower };
}

export function computeVWAP(bars: CandleBar[]): LinePoint[] {
  if (!bars.length) return [];
  const out: LinePoint[] = [];
  let cumPV = 0;
  let cumVol = 0;
  let lastDay = -1;

  for (const b of bars) {
    const day = Math.floor(b.time / 86400);
    if (day !== lastDay) {
      cumPV = 0;
      cumVol = 0;
      lastDay = day;
    }
    const typical = (b.high + b.low + b.close) / 3;
    const vol = b.volume !== undefined && b.volume > 0 ? b.volume : 1;
    cumPV += typical * vol;
    cumVol += vol;
    if (cumVol > 0) {
      out.push({ time: b.time, value: cumPV / cumVol });
    }
  }
  return out;
}

export function computeRSI(bars: CandleBar[], period = 14): LinePoint[] {
  if (period <= 0 || bars.length <= period) return [];
  const out: LinePoint[] = [];
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= period;
  avgLoss /= period;

  const toRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  out.push({ time: bars[period].time, value: toRsi(avgGain, avgLoss) });
  for (let i = period + 1; i < bars.length; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push({ time: bars[i].time, value: toRsi(avgGain, avgLoss) });
  }
  return out;
}
