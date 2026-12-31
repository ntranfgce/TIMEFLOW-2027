import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './en';
import { vi } from './vi';
import type { Language, TranslationDictionary } from './types';

export const LANGUAGE_STORAGE_KEY = 'timeflow_2027_lang';
export const DEFAULT_LANGUAGE: Language = 'vi';

const DICTIONARIES: Record<Language, TranslationDictionary> = {
  vi,
  en,
};

function readInitialLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === 'vi' || stored === 'en') {
      return stored;
    }
  } catch {
    // Fallback silently if localStorage is blocked or unavailable.
  }
  return DEFAULT_LANGUAGE;
}

interface I18nContextValue {
  language: Language;
  locale: string;
  t: TranslationDictionary;
  setLanguage: (language: Language) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(readInitialLanguage);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore storage persistence errors cleanly.
    }
  }, []);

  useEffect(() => {
    const dict = DICTIONARIES[language];
    document.documentElement.lang = language;
    document.title = `${dict.meta.appName} — ${dict.meta.pageTitleSuffix}`;
  }, [language]);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      locale: language === 'vi' ? 'vi-VN' : 'en-US',
      t: DICTIONARIES[language],
      setLanguage,
    }),
    [language, setLanguage],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider.');
  }
  return context;
}
