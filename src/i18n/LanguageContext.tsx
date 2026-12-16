import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  LS_APP_LANGUAGE_KEY,
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
  type AppLanguage,
  type LanguageOption,
  type TranslationKey,
} from './translations';

interface LanguageContextValue {
  language: AppLanguage;
  locale: string;
  setLanguage: (lang: AppLanguage) => void;
  t: (key: TranslationKey) => string;
  weekdays: readonly string[];
  supportedLanguages: LanguageOption[];
}

function detectInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LS_APP_LANGUAGE_KEY);
    if (saved === 'en' || saved === 'ro') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'en';
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'en',
  locale: 'en-US',
  setLanguage: () => {},
  t: (key) => {
    const val = TRANSLATIONS.en[key];
    return typeof val === 'string' ? val : String(key);
  },
  weekdays: TRANSLATIONS.en.weekdaysMonFirst,
  supportedLanguages: SUPPORTED_LANGUAGES,
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<AppLanguage>(() => detectInitialLanguage());

  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(LS_APP_LANGUAGE_KEY, next);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
    const w =
      typeof window !== 'undefined'
        ? (window as unknown as { __cutlineOrigTextMap?: WeakMap<Text, string> })
        : null;
    if (language === 'en' && !w?.__cutlineOrigTextMap) {
      return undefined;
    }
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void import('./domTranslator').then(({ attachFullAppDomTranslator }) => {
      if (cancelled) return;
      cleanup = attachFullAppDomTranslator(language);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [language]);

  const value = useMemo<LanguageContextValue>(() => {
    const dict = TRANSLATIONS[language] ?? TRANSLATIONS.en;
    const option =
      SUPPORTED_LANGUAGES.find((opt) => opt.code === language) ?? SUPPORTED_LANGUAGES[0];
    return {
      language,
      locale: option.locale,
      setLanguage,
      t: (key: TranslationKey) => {
        const val = dict[key];
        if (typeof val === 'string') return val;
        const fallback = TRANSLATIONS.en[key];
        return typeof fallback === 'string' ? fallback : String(key);
      },
      weekdays: dict.weekdaysMonFirst,
      supportedLanguages: SUPPORTED_LANGUAGES,
    };
  }, [language, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
