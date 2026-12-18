export type UiDensity = "comfortable" | "compact";
export type UiPalette = "classic" | "colorblind";

export interface UiPrefs {
  depthCollapsed: boolean;
  chartHeightPx: number;
  density: UiDensity;
  palette: UiPalette;
}

const UI_PREFS_KEY = "astroperp:uiPrefs:v1";

export const DEFAULT_UI_PREFS: UiPrefs = {
  depthCollapsed: false,
  chartHeightPx: 0,
  density: "comfortable",
  palette: "classic",
};

export function clampChartHeightPx(px: number): number {
  if (!Number.isFinite(px) || px <= 0) return 0;
  return Math.max(340, Math.min(760, Math.round(px)));
}

export function loadUiPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<UiPrefs>;
    return {
      depthCollapsed: Boolean(parsed.depthCollapsed),
      chartHeightPx: clampChartHeightPx(Number(parsed.chartHeightPx ?? 0)),
      density: parsed.density === "compact" ? "compact" : "comfortable",
      palette: parsed.palette === "colorblind" ? "colorblind" : "classic",
    };
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

export function saveUiPrefs(prefs: UiPrefs): void {
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function applyUiPrefsToDocument(prefs: UiPrefs): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.density = prefs.density;
  document.documentElement.dataset.palette = prefs.palette;
}
