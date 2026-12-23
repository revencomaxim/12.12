import fs from 'node:fs';
import type { NextFunction, Request, Response } from 'express';
import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';
import {
  tFromDict,
  type TranslationDict,
  type TranslationParams,
} from '../src/i18n/i18nEngine.ts';

export const UI_LANGUAGE_HEADER = 'x-ui-language';

export interface RequestWithUiLanguage extends Request {
  uiLanguage?: UiLanguage;
}

type LanguageRequestLike = {
  uiLanguage?: UiLanguage;
  headers?: Record<string, unknown>;
  header?: (name: string) => string | undefined;
  body?: Record<string, unknown> | unknown;
  query?: Record<string, unknown>;
};

function readHeaderValue(req: LanguageRequestLike, name: string): string {
  if (typeof req.header === 'function') {
    const val = req.header(name);
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string' && raw[0].trim()) return raw[0].trim();
  return '';
}

/**
 * Resolves the active `UiLanguage` for any incoming Express request.
 * Priority: explicit body `preferredLanguage`/`uiLanguage` -> `X-UI-Language` header -> query `uiLanguage` -> `req.uiLanguage` -> `'en'`.
 */
export function resolveRequestUiLanguage(req?: LanguageRequestLike | null): UiLanguage {
  if (!req) return 'en';
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : null;

  const bodyPref =
    (typeof body?.preferredLanguage === 'string' && body.preferredLanguage.trim()) ||
    (typeof body?.uiLanguage === 'string' && body.uiLanguage.trim()) ||
    '';
  if (bodyPref) return normalizeUiLanguage(bodyPref);

  const headerVal = readHeaderValue(req, UI_LANGUAGE_HEADER);
  if (headerVal) return normalizeUiLanguage(headerVal);

  const queryVal =
    (typeof req.query?.uiLanguage === 'string' && req.query.uiLanguage.trim()) ||
    (typeof req.query?.preferredLanguage === 'string' && req.query.preferredLanguage.trim()) ||
    '';
  if (queryVal) return normalizeUiLanguage(queryVal);

  if (req.uiLanguage) return normalizeUiLanguage(req.uiLanguage);
  return 'en';
}

export function getRequestUiLanguage(req?: LanguageRequestLike | null): UiLanguage {
  if (req?.uiLanguage) return normalizeUiLanguage(req.uiLanguage);
  return resolveRequestUiLanguage(req);
}

/**
 * Express middleware attaching normalized `req.uiLanguage` cleanly on every request.
 */
export function attachRequestUiLanguageMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  (req as RequestWithUiLanguage).uiLanguage = resolveRequestUiLanguage(req);
  next();
}

export type AiLanguageDirectiveScope =
  | 'chat_and_coaching'
  | 'script_and_content'
  | 'all_fields';

/**
 * Compact (`<= 220` chars) deterministic language directive for all AI Strategist,
 * Co-Pilot, Script Generation, and Pre-Flight Critic prompts.
 */
export function buildAiLanguageDirective(opts: {
  uiLanguage: UiLanguage | string;
  contentLanguage?: string | null;
  scope?: AiLanguageDirectiveScope;
}): string {
  const uiLang = normalizeUiLanguage(opts.uiLanguage);
  const uiMeta = getUiLanguageMeta(uiLang);
  const rawContent = String(opts.contentLanguage || '').trim();
  const hasExplicitContent =
    Boolean(rawContent) &&
    !/^(?:auto|all|any|default)$/i.test(rawContent);
  const contentLang = hasExplicitContent ? normalizeUiLanguage(rawContent) : uiLang;
  const contentMeta = getUiLanguageMeta(contentLang);
  const scope = opts.scope ?? 'all_fields';

  if (scope === 'all_fields' || !hasExplicitContent || contentLang === uiLang) {
    if (uiLang === 'en') {
      return '[LANG=English (en)] Write all user-visible fields natively in natural English.';
    }
    return `[LANG=${uiMeta.englishName} (${uiMeta.code})] Write ALL user-visible text & JSON fields natively in ${uiMeta.englishName} (${uiMeta.nativeName}). Zero English leaks except natural short-form terms.`;
  }

  return `[LANG=UI:${uiMeta.englishName}|SCRIPT:${contentMeta.englishName}] Coaching, critiques & labels in ${uiMeta.englishName}; spoken dialogue, hooks & captions in ${contentMeta.englishName} unless user requests ${uiMeta.englishName}.`;
}

// Lazy disk cache for server-side localized error messages from `src/i18n/locales/{lang}/common.json`
const commonDictDiskCache = new Map<UiLanguage, TranslationDict>();

function loadCommonDictFromDisk(lang: UiLanguage): TranslationDict {
  const normalized = normalizeUiLanguage(lang);
  const cached = commonDictDiskCache.get(normalized);
  if (cached) return cached;

  try {
    const fileUrl = new URL(`../src/i18n/locales/${normalized}/common.json`, import.meta.url);
    const parsed = JSON.parse(fs.readFileSync(fileUrl, 'utf8')) as TranslationDict;
    commonDictDiskCache.set(normalized, parsed);
    return parsed;
  } catch {
    if (normalized !== 'en') {
      return loadCommonDictFromDisk('en');
    }
    return {};
  }
}

export interface LocalizedServerErrorPayload {
  ok: false;
  code: string;
  params?: TranslationParams;
  error: string;
}

/**
 * Localizes standardized server error responses (`{ ok: false, code, params, error }`)
 * using `src/i18n/locales/{lang}/common.json` with safe English fallback.
 */
export function localizeServerError(
  code: string,
  uiLanguage: UiLanguage | string,
  fallbackEn: string,
  params?: TranslationParams
): LocalizedServerErrorPayload {
  const lang = normalizeUiLanguage(uiLanguage);
  const key = `errors.${code}`;
  const dict = loadCommonDictFromDisk(lang);
  const enDict = lang === 'en' ? dict : loadCommonDictFromDisk('en');
  const resolved = tFromDict(lang, dict, key, params, enDict);
  const finalError = resolved && resolved !== key ? resolved : fallbackEn;
  return {
    ok: false,
    code,
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
    error: finalError,
  };
}

export type PreFlightVetoCode =
  | 'HOOK_LE_4'
  | 'BRIDGE_LE_4'
  | 'FUNNEL_LE_3'
  | 'AXIS_LE_3'
  | 'PACING_OVERFLOW_25';

const PREFLIGHT_VETO_LABELS: Readonly<
  Record<UiLanguage, Readonly<Record<PreFlightVetoCode, string>>>
> = {
  en: {
    HOOK_LE_4: 'HARD_VETO: Hook <= 4',
    BRIDGE_LE_4: 'HARD_VETO: Bridge 3-7s <= 4',
    FUNNEL_LE_3: 'HARD_VETO: Funnel/Trust <= 3',
    AXIS_LE_3: 'HARD_VETO: Axis <= 3',
    PACING_OVERFLOW_25: 'HARD_VETO: Pacing Overflow >25%',
  },
  de: {
    HOOK_LE_4: 'STOPP-VETO: Hook <= 4',
    BRIDGE_LE_4: 'STOPP-VETO: Brücke 3–7s <= 4',
    FUNNEL_LE_3: 'STOPP-VETO: Funnel/Vertrauen <= 3',
    AXIS_LE_3: 'STOPP-VETO: Kriterium <= 3',
    PACING_OVERFLOW_25: 'STOPP-VETO: Sprechtempo >25% über Ziel',
  },
  ro: {
    HOOK_LE_4: 'VETO_DUR: Hook <= 4',
    BRIDGE_LE_4: 'VETO_DUR: Tranziție 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_DUR: Funnel/Încredere <= 3',
    AXIS_LE_3: 'VETO_DUR: Criteriu <= 3',
    PACING_OVERFLOW_25: 'VETO_DUR: Ritm depășit cu >25%',
  },
  es: {
    HOOK_LE_4: 'VETO_DURO: Gancho <= 4',
    BRIDGE_LE_4: 'VETO_DURO: Puente 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_DURO: Embudo/Confianza <= 3',
    AXIS_LE_3: 'VETO_DURO: Criterio <= 3',
    PACING_OVERFLOW_25: 'VETO_DURO: Ritmo excedido >25%',
  },
  fr: {
    HOOK_LE_4: 'VETO_STRICT : Accroche <= 4',
    BRIDGE_LE_4: 'VETO_STRICT : Transition 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_STRICT : Funnel/Confiance <= 3',
    AXIS_LE_3: 'VETO_STRICT : Critère <= 3',
    PACING_OVERFLOW_25: 'VETO_STRICT : Débit dépassé >25%',
  },
  it: {
    HOOK_LE_4: 'VETO_NETTO: Hook <= 4',
    BRIDGE_LE_4: 'VETO_NETTO: Ponte 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_NETTO: Funnel/Fiducia <= 3',
    AXIS_LE_3: 'VETO_NETTO: Criterio <= 3',
    PACING_OVERFLOW_25: 'VETO_NETTO: Ritmo oltre il +25%',
  },
  pt: {
    HOOK_LE_4: 'VETO_RIGOROSO: Gancho <= 4',
    BRIDGE_LE_4: 'VETO_RIGOROSO: Ponte 3–7s <= 4',
    FUNNEL_LE_3: 'VETO_RIGOROSO: Funil/Confiança <= 3',
    AXIS_LE_3: 'VETO_RIGOROSO: Critério <= 3',
    PACING_OVERFLOW_25: 'VETO_RIGOROSO: Ritmo acima de +25%',
  },
  ru: {
    HOOK_LE_4: 'ЖЁСТКОЕ_ВЕТО: Хук <= 4',
    BRIDGE_LE_4: 'ЖЁСТКОЕ_ВЕТО: Связка 3–7с <= 4',
    FUNNEL_LE_3: 'ЖЁСТКОЕ_ВЕТО: Воронка/Доверие <= 3',
    AXIS_LE_3: 'ЖЁСТКОЕ_ВЕТО: Критерий <= 3',
    PACING_OVERFLOW_25: 'ЖЁСТКОЕ_ВЕТО: Перегруз темпа >25%',
  },
};

export function localizePreFlightVeto(
  code: PreFlightVetoCode,
  uiLanguage: UiLanguage | string = 'en'
): string {
  const lang = normalizeUiLanguage(uiLanguage);
  return PREFLIGHT_VETO_LABELS[lang]?.[code] ?? PREFLIGHT_VETO_LABELS.en[code];
}
