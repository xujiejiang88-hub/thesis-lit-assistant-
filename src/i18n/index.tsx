import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en } from './en';
import { zh, type MessageKey, type Messages } from './zh';

export type { MessageKey, Messages };
export type Locale = 'zh' | 'en';

export const LANG_STORAGE_KEY = 'tla.lang.v1';

const DICTIONARIES: Record<Locale, Messages> = { zh, en };

export function loadStoredLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'en' || raw === 'zh') return raw;
  } catch {
    /* localStorage unavailable */
  }
  return 'zh';
}

export function saveStoredLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, locale);
  } catch {
    /* ignore storage errors */
  }
}

export function formatMessage(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value === undefined ? match : String(value);
  });
}

interface I18nContextValue {
  locale: Locale;
  messages: Messages;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => loadStoredLocale());

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    saveStoredLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: Locale = prev === 'zh' ? 'en' : 'zh';
      saveStoredLocale(next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    document.title = DICTIONARIES[locale].appTitle;
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const messages = DICTIONARIES[locale];
    return {
      locale,
      messages,
      setLocale,
      toggleLocale,
      t: (key, vars) => formatMessage(messages[key], vars),
    };
  }, [locale, setLocale, toggleLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    const messages = DICTIONARIES.zh;
    return {
      locale: 'zh',
      messages,
      setLocale: () => {},
      toggleLocale: () => {},
      t: (key, vars) => formatMessage(messages[key], vars),
    };
  }
  return ctx;
}
