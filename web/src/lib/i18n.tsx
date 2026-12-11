import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { en } from "./locales/en";
import { tr } from "./locales/tr";
import { DEFAULT_LOCALE, type Locale, type Messages } from "./locales/types";
import { vi } from "./locales/vi";
import { zh } from "./locales/zh";

const STORAGE_LOCALE_KEY = "astroperp:locale:v1";

const DICTIONARIES: Record<Locale, Messages> = { en, zh, vi, tr };

function isLocale(raw: unknown): raw is Locale {
  return raw === "en" || raw === "zh" || raw === "vi" || raw === "tr";
}

function loadSavedLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const saved = window.localStorage.getItem(STORAGE_LOCALE_KEY);
    return isLocale(saved) ? saved : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  m: Messages;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  m: en,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(loadSavedLocale);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_LOCALE_KEY, next);
      } catch {
        // Ignore storage quota / private mode failures
      }
    }
  };

  return (
    <I18nContext.Provider value={{ locale, setLocale, m: DICTIONARIES[locale] ?? en }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
