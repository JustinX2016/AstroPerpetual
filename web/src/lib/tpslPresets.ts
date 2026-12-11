import type { Side } from "../types/perp";

export interface FlashBracketPreset {
  chainId: string;
  account: string;
  marketId: string;
  side: Side;
  tpPrice8: string;
  slPrice8: string;
  tpRoiPct: number;
  slRoiPct: number;
  leverage: number;
  stakeLabel: string;
  createdAtMs: number;
}

const STORAGE_KEY = "astroperp:flash-brackets:v1";
const PRESET_TTL_MS = 24 * 60 * 60 * 1000;

export function presetKey(chainId: string, account: string, marketId: string, side: Side): string {
  return `${chainId}:${account.toLowerCase()}:${marketId}:${side}`;
}

const UNSIGNED_INT_RE = /^\d+$/;

function isValidPreset(item: unknown): item is FlashBracketPreset {
  if (!item || typeof item !== "object") return false;
  const p = item as Partial<FlashBracketPreset>;
  return (
    typeof p.chainId === "string" &&
    typeof p.account === "string" &&
    typeof p.marketId === "string" &&
    (p.side === "LONG" || p.side === "SHORT") &&
    typeof p.tpPrice8 === "string" &&
    UNSIGNED_INT_RE.test(p.tpPrice8) &&
    typeof p.slPrice8 === "string" &&
    UNSIGNED_INT_RE.test(p.slPrice8) &&
    typeof p.tpRoiPct === "number" &&
    Number.isFinite(p.tpRoiPct) &&
    typeof p.slRoiPct === "number" &&
    Number.isFinite(p.slRoiPct) &&
    typeof p.leverage === "number" &&
    Number.isFinite(p.leverage) &&
    typeof p.stakeLabel === "string" &&
    typeof p.createdAtMs === "number" &&
    Number.isFinite(p.createdAtMs)
  );
}

function readAllPresets(): FlashBracketPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const fresh = parsed.filter((item): item is FlashBracketPreset => {
      return isValidPreset(item) && now - item.createdAtMs <= PRESET_TTL_MS && item.createdAtMs <= now + 60_000;
    });
    if (fresh.length !== parsed.length) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    }
    return fresh;
  } catch {
    return [];
  }
}

function writeAllPresets(items: FlashBracketPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function loadFlashPresets(chainId: string, account: string): FlashBracketPreset[] {
  if (!chainId || !account) return [];
  const normAccount = account.toLowerCase();
  return readAllPresets().filter((p) => p.chainId === chainId && p.account.toLowerCase() === normAccount);
}

export function saveFlashPreset(preset: FlashBracketPreset): void {
  const targetKey = presetKey(preset.chainId, preset.account, preset.marketId, preset.side);
  const existing = readAllPresets().filter(
    (p) => presetKey(p.chainId, p.account, p.marketId, p.side) !== targetKey
  );
  existing.push(preset);
  writeAllPresets(existing);
}

export function removeFlashPreset(chainId: string, account: string, marketId: string, side: Side): void {
  if (!chainId || !account) return;
  const targetKey = presetKey(chainId, account, marketId, side);
  const next = readAllPresets().filter((p) => presetKey(p.chainId, p.account, p.marketId, p.side) !== targetKey);
  writeAllPresets(next);
}
