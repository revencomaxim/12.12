import {
  LEGACY_UI_LANGUAGE_STORAGE_KEY,
  UI_LANGUAGE_STORAGE_KEY,
  normalizeUiLanguage,
  type UiLanguage,
} from './supportedLanguages.ts';

type UiLanguageListener = (lang: UiLanguage) => void;

function readInitialUiLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const v2 = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
    if (v2 && v2.trim()) {
      return normalizeUiLanguage(v2);
    }
    const legacy = window.localStorage.getItem(LEGACY_UI_LANGUAGE_STORAGE_KEY);
    if (legacy && legacy.trim()) {
      const migrated = normalizeUiLanguage(legacy);
      window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, migrated);
      return migrated;
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  return 'en';
}

let activeUiLanguage: UiLanguage = readInitialUiLanguage();
const listeners = new Set<UiLanguageListener>();

export function getActiveUiLanguage(): UiLanguage {
  return activeUiLanguage;
}

export function setActiveUiLanguage(lang: UiLanguage | string): UiLanguage {
  const normalized = normalizeUiLanguage(lang);
  activeUiLanguage = normalized;
  for (const listener of listeners) {
    try {
      listener(normalized);
    } catch {
      // ignore subscriber errors
    }
  }
  return normalized;
}

export const RADAR_LANG_OVERRIDE_STORAGE_KEY = 'ytm_radar_lang_override_v1';

export function hasExplicitRadarLanguageOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(RADAR_LANG_OVERRIDE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { mode?: string } | null;
    return Boolean(
      parsed &&
        (parsed.mode === 'smart_mix' || parsed.mode === 'strict' || parsed.mode === 'all')
    );
  } catch {
    return false;
  }
}

/**
 * When switching UI language without an explicit VideoRadar filter override,
 * aligns default Smart Mix (35% local + 65% global for non-English) cleanly
 * and notifies active listeners.
 */
export function alignRadarSmartMixOnLanguageSwitch(nextLang: UiLanguage): {
  mode: 'smart_mix' | 'strict';
  preservedOverride: boolean;
} {
  const preservedOverride = hasExplicitRadarLanguageOverride();
  const mode: 'smart_mix' | 'strict' = nextLang !== 'en' ? 'smart_mix' : 'strict';
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(
        new CustomEvent('ytm:ui-language-changed', {
          detail: { language: nextLang, radarMode: mode, preservedOverride },
        })
      );
    } catch {
      // ignore CustomEvent errors in restricted environments
    }
  }
  return { mode, preservedOverride };
}

export function subscribeActiveUiLanguage(listener: UiLanguageListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let fetchInterceptorInstalled = false;

/**
 * Installs a lightweight, idempotent wrapper on `window.fetch` so EVERY same-origin
 * `/api/*` request across the entire website automatically carries `X-UI-Language`
 * with the active UI language (unless the caller explicitly supplied one).
 */
export function installGlobalApiLanguageFetchInterceptor(): void {
  if (fetchInterceptorInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  fetchInterceptorInstalled = true;
  const nativeFetch = window.fetch.bind(window);
  const wrappedFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const isSameOriginApi =
        rawUrl.startsWith('/api/') ||
        (window.location?.origin && rawUrl.startsWith(`${window.location.origin}/api/`));
      if (isSameOriginApi) {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined)
        );
        if (!headers.has('X-UI-Language')) {
          headers.set('X-UI-Language', getActiveUiLanguage());
        }
        return nativeFetch(input, { ...init, headers });
      }
    } catch {
      // Never block network requests if URL/Headers construction throws
    }
    return nativeFetch(input, init);
  };

  try {
    window.fetch = wrappedFetch;
  } catch {
    // Some browsers/sandboxes expose window.fetch as a getter-only or non-writable property.
    try {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        configurable: true,
        writable: true,
      });
    } catch {
      // Non-configurable window.fetch in locked-down environments: skip global patch cleanly.
    }
  }
}

export type ActiveTranslatorFn = (
  key: string,
  params?: Record<string, string | number>,
  fallback?: string
) => string;

let registeredTranslator: ActiveTranslatorFn | null = null;

export function registerActiveTranslator(fn: ActiveTranslatorFn): void {
  registeredTranslator = fn;
}

/**
 * Pure-TS isomorphic translator safe for Node 22 native ESM modules and unit tests.
 * In the browser, LanguageContext registers the live dictionary lookup on startup.
 * In Node/SSR/tests without a registered browser cache, interpolates `fallback` cleanly.
 */
export function translateFromActiveLanguage(
  key: string,
  params?: Record<string, string | number>,
  fallback?: string
): string {
  if (registeredTranslator) {
    return registeredTranslator(key, params, fallback);
  }
  if (typeof fallback === 'string') {
    if (!params) return fallback;
    return fallback.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, k: string) => {
      const val = params[k];
      return val === null || val === undefined ? '' : String(val);
    });
  }
  return key;
}
