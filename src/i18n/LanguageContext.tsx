import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_UI_LANGUAGE_LIST,
  UI_LANGUAGE_STORAGE_KEY,
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
  type UiLanguageMeta,
} from './supportedLanguages.ts';
import {
  alignRadarSmartMixOnLanguageSwitch,
  getActiveUiLanguage,
  registerActiveTranslator,
  setActiveUiLanguage,
} from './activeUiLanguageStore.ts';
import {
  getCachedLocaleNamespace,
  hasLocaleGlobLoaders,
  loadLocaleNamespace,
  parseNamespacedKey,
  tFromDict,
  type I18nNamespace,
  type TranslationDict,
  type TranslationParams,
} from './i18nEngine.ts';
import { getLocalizedWeekdays } from './formatters.ts';

export type { UiLanguage, UiLanguageMeta, I18nNamespace, TranslationParams };

/**
 * Legacy workspace translation table registered lazily by `src/App.tsx` so anonymous `/`
 * never bundles `src/i18n/translations.ts` (~16 KB) in the critical path.
 */
type LegacyTranslationTable = Partial<Record<UiLanguage, Record<string, unknown>>>;
let legacyTranslationTable: LegacyTranslationTable = {};
const legacyTableListeners = new Set<() => void>();

export function registerLegacyTranslations(table: LegacyTranslationTable): void {
  legacyTranslationTable = { ...legacyTranslationTable, ...table };
  for (const listener of legacyTableListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export interface LanguageContextValue {
  language: UiLanguage;
  locale: string;
  setLanguage: (lang: UiLanguage | string) => Promise<void>;
  t: (key: string, params?: TranslationParams, fallback?: string) => string;
  loadNamespace: (ns: I18nNamespace) => Promise<TranslationDict>;
  weekdays: readonly string[];
  supportedLanguages: readonly UiLanguageMeta[];
}

const DEFAULT_WEEKDAYS = getLocalizedWeekdays('en');

function resolveFromLegacyTable(lang: UiLanguage, key: string): string | null {
  const active = legacyTranslationTable[lang];
  if (active && typeof active[key] === 'string') {
    return active[key] as string;
  }
  const en = legacyTranslationTable.en;
  if (en && typeof en[key] === 'string') {
    return en[key] as string;
  }
  return null;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'en',
  locale: 'en-US',
  setLanguage: async () => {},
  t: (key: string, params?: TranslationParams, fallback?: string) => {
    const parsed = parseNamespacedKey(key);
    if (parsed.ns) {
      const nsDict = getCachedLocaleNamespace('en', parsed.ns);
      const fromNs = tFromDict('en', nsDict, parsed.key, params);
      if (fromNs !== parsed.key) return fromNs;
    }
    const publicDict = getCachedLocaleNamespace('en', 'public');
    const fromPublic = tFromDict('en', publicDict, parsed.key, params);
    if (fromPublic !== parsed.key) return fromPublic;
    const common = getCachedLocaleNamespace('en', 'common');
    const resolved = tFromDict('en', common, parsed.key, params);
    if (resolved !== parsed.key) return resolved;
    const legacy = resolveFromLegacyTable('en', parsed.key);
    if (legacy !== null) return legacy;
    if (typeof fallback === 'string') {
      return params ? tFromDict('en', { __fb: fallback }, '__fb', params) : fallback;
    }
    return key;
  },
  loadNamespace: (ns: I18nNamespace) => loadLocaleNamespace('en', ns),
  weekdays: DEFAULT_WEEKDAYS,
  supportedLanguages: SUPPORTED_UI_LANGUAGE_LIST,
});

const INITIAL_NAMESPACES: I18nNamespace[] = ['common', 'public'];

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<UiLanguage>(() => getActiveUiLanguage());
  const [dictVersion, setDictVersion] = useState(0);
  const [loadedNamespaces, setLoadedNamespaces] = useState<I18nNamespace[]>(INITIAL_NAMESPACES);
  const loadedNamespacesRef = useRef<I18nNamespace[]>(INITIAL_NAMESPACES);
  const [isInitialLocaleReady, setIsInitialLocaleReady] = useState<boolean>(() => {
    if (!hasLocaleGlobLoaders()) return true;
    const initLang = getActiveUiLanguage();
    return Boolean(
      getCachedLocaleNamespace(initLang, 'common') && getCachedLocaleNamespace(initLang, 'public')
    );
  });

  useEffect(() => {
    loadedNamespacesRef.current = loadedNamespaces;
  }, [loadedNamespaces]);

  const setLanguage = useCallback(async (nextRaw: UiLanguage | string): Promise<void> => {
    const next = normalizeUiLanguage(nextRaw);
    const activeNamespaces = Array.from(
      new Set<I18nNamespace>([...loadedNamespacesRef.current, 'common', 'public'])
    );
    const preloadTasks: Promise<TranslationDict>[] = [];
    for (const ns of activeNamespaces) {
      preloadTasks.push(loadLocaleNamespace(next, ns));
    }
    await Promise.all(preloadTasks);

    setActiveUiLanguage(next);
    alignRadarSmartMixOnLanguageSwitch(next);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, next);
      }
    } catch {
      // ignore storage restrictions
    }
    setLanguageState(next);
    setDictVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const bump = () => setDictVersion((v) => v + 1);
    legacyTableListeners.add(bump);
    return () => {
      legacyTableListeners.delete(bump);
    };
  }, []);

  useEffect(() => {
    setActiveUiLanguage(language);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
    let cancelled = false;
    const loads: Promise<TranslationDict>[] = [];
    for (const ns of loadedNamespaces) {
      loads.push(loadLocaleNamespace(language, ns));
    }
    void Promise.all(loads).then(() => {
      if (!cancelled) {
        setIsInitialLocaleReady(true);
        setDictVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [language, loadedNamespaces]);

  const loadNamespace = useCallback(
    async (ns: I18nNamespace): Promise<TranslationDict> => {
      setLoadedNamespaces((prev) => (prev.includes(ns) ? prev : [...prev, ns]));
      const dict = await loadLocaleNamespace(language, ns);
      setDictVersion((v) => v + 1);
      return dict;
    },
    [language]
  );

  const value = useMemo<LanguageContextValue>(() => {
    // Reference dictVersion so memo invalidates cleanly when lazy chunks arrive
    void dictVersion;
    const meta = getUiLanguageMeta(language);
    const activeDicts = loadedNamespaces
      .map((ns) => getCachedLocaleNamespace(language, ns))
      .filter((d): d is TranslationDict => Boolean(d));
    const fallbackDicts =
      language !== 'en'
        ? loadedNamespaces
            .map((ns) => getCachedLocaleNamespace('en', ns))
            .filter((d): d is TranslationDict => Boolean(d))
        : [];

    const t = (key: string, params?: TranslationParams, fallback?: string): string => {
      const parsed = parseNamespacedKey(key);
      if (parsed.ns) {
        const nsActive = getCachedLocaleNamespace(language, parsed.ns);
        const directActive = tFromDict(language, nsActive, parsed.key, params);
        if (directActive !== parsed.key) return directActive;
        const nsFallback = language !== 'en' ? getCachedLocaleNamespace('en', parsed.ns) : undefined;
        const directFb = tFromDict(language, nsFallback, parsed.key, params);
        if (directFb !== parsed.key) return directFb;
      }
      // Always search ALL active-language namespaces BEFORE checking any English fallback dictionary
      // (prevents index misalignment between activeDicts and filtered fallbackDicts from serving EN!).
      for (let i = 0; i < activeDicts.length; i += 1) {
        const translated = tFromDict(language, activeDicts[i], parsed.key, params);
        if (translated !== parsed.key) return translated;
      }
      for (const fb of fallbackDicts) {
        const translated = tFromDict(language, fb, parsed.key, params);
        if (translated !== parsed.key) return translated;
      }
      const legacy = resolveFromLegacyTable(language, parsed.key);
      if (legacy !== null) {
        return params ? tFromDict(language, { [parsed.key]: legacy }, parsed.key, params) : legacy;
      }
      if (typeof fallback === 'string') {
        return params ? tFromDict(language, { __fb: fallback }, '__fb', params) : fallback;
      }
      return key;
    };

    return {
      language,
      locale: meta.bcp47,
      setLanguage,
      t,
      loadNamespace,
      weekdays: getLocalizedWeekdays(language),
      supportedLanguages: SUPPORTED_UI_LANGUAGE_LIST,
    };
  }, [language, setLanguage, loadNamespace, loadedNamespaces, dictVersion]);

  if (!isInitialLocaleReady) {
    return (
      <LanguageContext.Provider value={value}>
        <div className="min-h-[100dvh] bg-[#08090a]" aria-busy="true" />
      </LanguageContext.Provider>
    );
  }

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

export function useRequireNamespace(ns: I18nNamespace): void {
  const { loadNamespace } = useLanguage();
  useEffect(() => {
    void loadNamespace(ns);
  }, [loadNamespace, ns]);
}

/**
 * Non-hook translator for class components (e.g. ErrorBoundary) and module-level helpers
 * that cannot call `useLanguage()` directly.
 */
export function translateFromActiveLanguage(
  key: string,
  params?: TranslationParams,
  fallback?: string
): string {
  const lang = getActiveUiLanguage();
  const parsed = parseNamespacedKey(key);
  if (parsed.ns) {
    const active = getCachedLocaleNamespace(lang, parsed.ns);
    const fb = lang !== 'en' ? getCachedLocaleNamespace('en', parsed.ns) : undefined;
    const direct = tFromDict(lang, active, parsed.key, params, fb);
    if (direct !== parsed.key) return direct;
  }
  const commonActive = getCachedLocaleNamespace(lang, 'common');
  const commonFb = lang !== 'en' ? getCachedLocaleNamespace('en', 'common') : undefined;
  const fromCommon = tFromDict(lang, commonActive, parsed.key, params, commonFb);
  if (fromCommon !== parsed.key) return fromCommon;
  if (typeof fallback === 'string') {
    return params ? tFromDict(lang, { __fb: fallback }, '__fb', params) : fallback;
  }
  return key;
}

registerActiveTranslator(translateFromActiveLanguage);

export { normalizeUiLanguage };
