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
