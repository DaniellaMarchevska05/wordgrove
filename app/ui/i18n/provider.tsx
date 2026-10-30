"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  browserLocale,
  confirmedLocaleKey,
  isLocale,
  languageLocales,
  parsePreference,
  preferenceKey,
  type Locale,
  type LocalePreference,
} from "@/lib/i18n/locale";
import {
  translate,
  type MessageKey,
  type Params,
  presentMessage,
  formatDate,
  formatNumber,
  displayLanguage,
  displayInLanguage,
} from "@/lib/i18n/messages";
import type { MessageArgs } from "@/lib/i18n/parameters";
const changed = "wordgrove-interface-language-changed";
function readPreference(): LocalePreference {
  try {
    return parsePreference(localStorage.getItem(preferenceKey));
  } catch {
    return "auto";
  }
}
function subscribe(callback: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === preferenceKey || event.key === null) callback();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(changed, callback);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(changed, callback);
  };
}
const Context = createContext<{
  locale: Locale;
  preference: LocalePreference;
  ready: boolean;
  choose: (value: LocalePreference) => void;
  confirmProfile: (native: string) => void;
}>({
  locale: "en",
  preference: "auto",
  ready: false,
  choose: () => {},
  confirmProfile: () => {},
});
export function InterfaceLanguageProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const preference = useSyncExternalStore(
    subscribe,
    readPreference,
    () => "auto" as LocalePreference,
  );
  const [confirmed, setConfirmed] = useState<Locale | null>(null),
    [bootstrap, setBootstrap] = useState<Locale>("en"),
    [ready, setReady] = useState(false),
    [localPreference, setLocalPreference] = useState<LocalePreference | null>(
      null,
    );
  useEffect(() => {
    let hint: unknown;
    try {
      hint = localStorage.getItem(confirmedLocaleKey);
    } catch {}
    setBootstrap(isLocale(hint) ? hint : browserLocale(navigator.languages));
    setReady(true);
  }, []);
  useEffect(() => {
    const reconcile = (event: StorageEvent) => {
      if (event.key !== preferenceKey && event.key !== null) return;
      try {
        const stored = localStorage.getItem(preferenceKey);
        if (stored === null || stored === "auto" || isLocale(stored))
          setLocalPreference(null);
      } catch {
        /* A temporary explicit choice remains usable while storage is denied. */
      }
    };
    window.addEventListener("storage", reconcile);
    return () => window.removeEventListener("storage", reconcile);
  }, []);
  const choice = localPreference ?? preference,
    locale = choice === "auto" ? (confirmed ?? bootstrap) : choice;
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const choose = useCallback((next: LocalePreference) => {
    const safe = parsePreference(next);
    try {
      localStorage.setItem(preferenceKey, safe);
      setLocalPreference(null);
      window.dispatchEvent(new Event(changed));
    } catch {
      setLocalPreference(safe);
    }
  }, []);
  const confirmProfile = useCallback((native: string) => {
    const next = Object.hasOwn(languageLocales, native)
      ? languageLocales[native]
      : undefined;
    if (!next) return;
    setConfirmed(next);
    try {
      localStorage.setItem(confirmedLocaleKey, next);
    } catch {}
  }, []);
  const value = useMemo(
    () => ({ locale, preference: choice, ready, choose, confirmProfile }),
    [locale, choice, ready, choose, confirmProfile],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useInterfaceLanguage = () => useContext(Context);

export function useI18n() {
  const { locale } = useInterfaceLanguage();
  return useMemo(
    () => ({
      t: <K extends MessageKey>(key: K, ...args: MessageArgs<K>) =>
        translate(locale, key, (args[0] ?? {}) as Params),
      present: (message: Parameters<typeof presentMessage>[1]) =>
        presentMessage(locale, message),
      date: (
        value: number | string | Date,
        options?: Intl.DateTimeFormatOptions,
      ) => formatDate(locale, value, options),
      number: (value: number, options?: Intl.NumberFormatOptions) =>
        formatNumber(locale, value, options),
      language: (canonical: string) => displayLanguage(locale, canonical),
      inLanguage: (canonical: string) => displayInLanguage(locale, canonical),
      locale,
    }),
    [locale],
  );
}
