/**
 * Canonical 8-language launch metadata for YouTuMax (isomorphic: browser + Node 22 ESM).
 * Zero React, DOM, or Node-only dependencies so it is safe on anonymous `/` and in `server.ts`.
 */

export const SUPPORTED_UI_LANGUAGES = [
  'en',
  'de',
  'ro',
  'es',
  'fr',
  'it',
  'pt',
  'ru',
] as const;

export type UiLanguage = (typeof SUPPORTED_UI_LANGUAGES)[number];

export const UI_LANGUAGE_STORAGE_KEY = 'ytm_ui_language_v2';
export const LEGACY_UI_LANGUAGE_STORAGE_KEY = 'cutline_ui_language_v1';

export interface UiLanguageMeta {
  code: UiLanguage;
  nativeName: string;
  englishName: string;
  radarLanguageLabel: string;
  bcp47: string;
  shortBadge: string;
  /** Backward-compatible alias for `shortBadge` used by existing settings UIs. */
  shortLabel: string;
  /** Backward-compatible alias for `bcp47` used by existing settings/date UIs. */
  locale: string;
}

export const UI_LANGUAGE_META: Readonly<Record<UiLanguage, UiLanguageMeta>> = {
  en: {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    radarLanguageLabel: 'English',
    bcp47: 'en-US',
    shortBadge: 'EN',
    shortLabel: 'EN',
    locale: 'en-US',
  },
  de: {
    code: 'de',
    nativeName: 'Deutsch',
    englishName: 'German',
    radarLanguageLabel: 'German',
    bcp47: 'de-DE',
    shortBadge: 'DE',
    shortLabel: 'DE',
    locale: 'de-DE',
  },
  ro: {
    code: 'ro',
    nativeName: 'Română',
    englishName: 'Romanian',
    radarLanguageLabel: 'Romanian',
    bcp47: 'ro-RO',
    shortBadge: 'RO',
    shortLabel: 'RO',
    locale: 'ro-RO',
  },
  es: {
    code: 'es',
    nativeName: 'Español',
    englishName: 'Spanish',
    radarLanguageLabel: 'Spanish',
    bcp47: 'es-ES',
    shortBadge: 'ES',
    shortLabel: 'ES',
    locale: 'es-ES',
  },
  fr: {
    code: 'fr',
    nativeName: 'Français',
    englishName: 'French',
    radarLanguageLabel: 'French',
    bcp47: 'fr-FR',
    shortBadge: 'FR',
    shortLabel: 'FR',
    locale: 'fr-FR',
  },
  it: {
    code: 'it',
    nativeName: 'Italiano',
    englishName: 'Italian',
    radarLanguageLabel: 'Italian',
    bcp47: 'it-IT',
    shortBadge: 'IT',
    shortLabel: 'IT',
    locale: 'it-IT',
  },
  pt: {
    code: 'pt',
    nativeName: 'Português',
    englishName: 'Portuguese',
    radarLanguageLabel: 'Portuguese',
    bcp47: 'pt-BR',
    shortBadge: 'PT',
    shortLabel: 'PT',
    locale: 'pt-BR',
  },
  ru: {
    code: 'ru',
    nativeName: 'Русский',
    englishName: 'Russian',
    radarLanguageLabel: 'Russian',
    bcp47: 'ru-RU',
    shortBadge: 'RU',
    shortLabel: 'RU',
    locale: 'ru-RU',
  },
};

export const SUPPORTED_UI_LANGUAGE_LIST: readonly UiLanguageMeta[] =
  SUPPORTED_UI_LANGUAGES.map((code) => UI_LANGUAGE_META[code]);

export function isSupportedUiLanguage(raw: unknown): raw is UiLanguage {
  return (
    typeof raw === 'string' &&
    (SUPPORTED_UI_LANGUAGES as readonly string[]).includes(raw)
  );
}

/**
 * Normalizes BCP-47 tags (`de-DE`, `pt-BR`, `ru-RU`, `ro_RO`), 2/3-letter ISO codes,
 * English names (`Romanian`, `Russian`), or native names (`Русский`, `Română`, `Deutsch`)
 * to one of the 8 supported `UiLanguage` codes, falling back safely to `'en'`.
 */
export function normalizeUiLanguage(raw?: string | null): UiLanguage {
  const cleaned = String(raw || '')
    .trim()
    .replace(/(?:\s*[·•|/()-]+\s*|\s+)auto(?:-filtered)?$/i, '')
    .trim();
  if (!cleaned) return 'en';

  const lower = cleaned.toLowerCase();
  const baseTag = lower.split(/[-_\s,/]+/)[0] || '';

  if (
    baseTag === 'en' ||
    baseTag === 'eng' ||
    lower.startsWith('english') ||
    lower === 'en-us' ||
    lower === 'en-gb'
  ) {
    return 'en';
  }
  if (
    baseTag === 'de' ||
    baseTag === 'deu' ||
    baseTag === 'ger' ||
    lower.includes('german') ||
    lower.includes('deutsch')
  ) {
    return 'de';
  }
  if (
    baseTag === 'ro' ||
    baseTag === 'ron' ||
    baseTag === 'rum' ||
    lower.includes('romanian') ||
    lower.includes('română') ||
    lower.includes('romana')
  ) {
    return 'ro';
  }
  if (
    baseTag === 'es' ||
    baseTag === 'spa' ||
    lower.includes('spanish') ||
    lower.includes('español') ||
    lower.includes('espanol')
  ) {
    return 'es';
  }
  if (
    baseTag === 'fr' ||
    baseTag === 'fra' ||
    baseTag === 'fre' ||
    lower.includes('french') ||
    lower.includes('français') ||
    lower.includes('francais')
  ) {
    return 'fr';
  }
  if (
    baseTag === 'it' ||
    baseTag === 'ita' ||
    lower.includes('italian') ||
    lower.includes('italiano')
  ) {
    return 'it';
  }
  if (
    baseTag === 'pt' ||
    baseTag === 'por' ||
    lower.includes('portuguese') ||
    lower.includes('português') ||
    lower.includes('portugues')
  ) {
    return 'pt';
  }
  if (
    baseTag === 'ru' ||
    baseTag === 'rus' ||
    lower.includes('russian') ||
    lower.includes('русск') ||
    lower.includes('росси')
  ) {
    return 'ru';
  }

  return 'en';
}

export function getUiLanguageMeta(lang?: string | null): UiLanguageMeta {
  return UI_LANGUAGE_META[normalizeUiLanguage(lang)];
}
