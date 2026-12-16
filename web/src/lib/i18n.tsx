import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { en } from "./locales/en";
import { DEFAULT_LOCALE, type Locale, type Messages } from "./locales/types";

const STORAGE_LOCALE_KEY = "astroperp:locale:v1";

const loadedDicts: Partial<Record<Locale, Messages>> = { en };

async function loadLocaleMessages(loc: Locale): Promise<Messages> {
  if (loadedDicts[loc]) return loadedDicts[loc]!;
  if (loc === "vi") {
    const mod = await import("./locales/vi");
    loadedDicts.vi = mod.vi;
    return mod.vi;
  }
  if (loc === "zh") {
    const mod = await import("./locales/zh");
    loadedDicts.zh = mod.zh;
    return mod.zh;
  }
  if (loc === "tr") {
    const mod = await import("./locales/tr");
    loadedDicts.tr = mod.tr;
    return mod.tr;
  }
  return en;
}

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
  const [messages, setMessages] = useState<Messages>(() => loadedDicts[locale] ?? en);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
    let cancelled = false;
    const cached = loadedDicts[locale];
    if (cached) {
      setMessages(cached);
    } else {
      void loadLocaleMessages(locale).then((loaded) => {
        if (!cancelled) setMessages(loaded);
      });
    }
    return () => {
      cancelled = true;
    };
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
    <I18nContext.Provider value={{ locale, setLocale, m: messages }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
