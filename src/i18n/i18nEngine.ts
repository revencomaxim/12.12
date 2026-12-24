import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from './supportedLanguages.ts';

export type I18nNamespace =
  | 'public'
  | 'common'
  | 'workspace'
  | 'explore'
  | 'board'
  | 'studio'
  | 'visual'
  | 'settings';

export type TranslationDict = Record<string, unknown>;
export type TranslationParams = Record<string, string | number>;

type LazyJsonLoader = () => Promise<{ default?: TranslationDict } | TranslationDict>;

// Lazy Vite code-split map (NEVER `{ eager: true }`) so anonymous `/` loads 0 extra locale JSONs.
// Note: Vite statically transforms bare `import.meta.glob(...)` at build time; wrapping in try/catch
// keeps Node 22 native ESM tests safe without guarding with `typeof import.meta.glob === 'function'`
// (which evaluates to false in compiled browser bundles).
let localeGlobLoaders: Record<string, LazyJsonLoader> = {};
try {
  localeGlobLoaders = import.meta.glob('./locales/*/*.json') as Record<string, LazyJsonLoader>;
} catch {
  localeGlobLoaders = {};
}

const namespaceCache = new Map<string, TranslationDict>();
const inflightLoads = new Map<string, Promise<TranslationDict>>();
const pluralRulesCache = new Map<string, Intl.PluralRules>();

function getPluralRules(lang: UiLanguage): Intl.PluralRules {
  const bcp47 = getUiLanguageMeta(lang).bcp47;
  let rules = pluralRulesCache.get(bcp47);
  if (!rules) {
    rules = new Intl.PluralRules(bcp47);
    pluralRulesCache.set(bcp47, rules);
  }
  return rules;
}

const KNOWN_NAMESPACES = new Set<I18nNamespace>([
  'public',
  'common',
  'workspace',
  'explore',
  'board',
  'studio',
  'visual',
  'settings',
]);

export function parseNamespacedKey(rawKey: string): {
  ns: I18nNamespace | null;
  key: string;
} {
  const colonIdx = rawKey.indexOf(':');
  if (colonIdx > 0) {
    const candidate = rawKey.slice(0, colonIdx) as I18nNamespace;
    if (KNOWN_NAMESPACES.has(candidate)) {
      return { ns: candidate, key: rawKey.slice(colonIdx + 1) };
    }
  }
  return { ns: null, key: rawKey };
}

export function resolveNestedKey(dict: TranslationDict | undefined | null, rawKey: string): string | null {
  if (!dict || typeof dict !== 'object' || !rawKey) return null;
  const { key } = parseNamespacedKey(rawKey);
  if (!key) return null;
  // Direct flat lookup first (supports legacy flat camelCase keys cleanly)
  const direct = dict[key];
  if (typeof direct === 'string') return direct;

  if (!key.includes('.')) return null;
  const parts = key.split('.');
  let cursor: unknown = dict;
  for (const part of parts) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return null;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === 'string' ? cursor : null;
}

/**
 * Evaluates ICU-style `{varName, plural, =0 {...} =1 {...} one {...} few {...} many {...} other {...}}`
 * blocks using native `Intl.PluralRules(bcp47)` (accurate for Russian 1/2-4/5-20 and Romanian 1/2-19/20+).
 */
function evaluatePluralBlocks(
  template: string,
  lang: UiLanguage,
  params?: TranslationParams
): string {
  if (!template.includes(', plural,')) return template;

  const rules = getPluralRules(lang);
  let output = '';
  let idx = 0;

  while (idx < template.length) {
    const start = template.indexOf('{', idx);
    if (start === -1) {
      output += template.slice(idx);
      break;
    }
    // Skip double-brace `{{var}}` interpolation tokens
    if (template[start + 1] === '{') {
      const closeDouble = template.indexOf('}}', start + 2);
      if (closeDouble === -1) {
        output += template.slice(idx);
        break;
      }
      output += template.slice(idx, closeDouble + 2);
      idx = closeDouble + 2;
      continue;
    }

    // Check if this `{` opens a `{var, plural, ...}` block
    const headerMatch = /^\{([a-zA-Z0-9_]+)\s*,\s*plural\s*,/.exec(template.slice(start));
    if (!headerMatch) {
      output += template.slice(idx, start + 1);
      idx = start + 1;
      continue;
    }

    // Find matching closing `}` with brace depth tracking
    let depth = 0;
    let end = -1;
    for (let j = start; j < template.length; j += 1) {
      const ch = template[j];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end === -1) {
      output += template.slice(idx);
      break;
    }

    output += template.slice(idx, start);
    const varName = headerMatch[1];
    const body = template.slice(start + headerMatch[0].length, end).trim();
    const rawVal = params?.[varName];
    const numVal = typeof rawVal === 'number' ? rawVal : Number(rawVal ?? 0);
    const safeCount = Number.isFinite(numVal) ? numVal : 0;

    // Parse plural arms: `=0 {...} one {...} few {...} many {...} other {...}`
    const arms: Record<string, string> = {};
    let cursor = 0;
    while (cursor < body.length) {
      while (cursor < body.length && /\s/.test(body[cursor])) cursor += 1;
      if (cursor >= body.length) break;
      const selectorStart = cursor;
      while (cursor < body.length && !/[\s{]/.test(body[cursor])) cursor += 1;
      const selector = body.slice(selectorStart, cursor).trim();
      while (cursor < body.length && /\s/.test(body[cursor])) cursor += 1;
      if (body[cursor] !== '{') break;
      let armDepth = 0;
      const armContentStart = cursor + 1;
      let armEnd = -1;
      for (let k = cursor; k < body.length; k += 1) {
        if (body[k] === '{') armDepth += 1;
        else if (body[k] === '}') {
          armDepth -= 1;
          if (armDepth === 0) {
            armEnd = k;
            break;
          }
        }
      }
      if (armEnd === -1) break;
      arms[selector] = body.slice(armContentStart, armEnd);
      cursor = armEnd + 1;
    }

    const exactKey = `=${safeCount}`;
    const category = rules.select(safeCount);
    const chosen =
      arms[exactKey] ?? arms[category] ?? arms.other ?? Object.values(arms)[0] ?? '';

    const formattedCount = String(safeCount);
    output += chosen.replace(/#/g, formattedCount);
    idx = end + 1;
  }

  return output;
}

function interpolateParams(text: string, params?: TranslationParams): string {
  if (!params || !text.includes('{{')) return text;
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, varName: string) => {
    if (Object.prototype.hasOwnProperty.call(params, varName)) {
      return String(params[varName]);
    }
    return match;
  });
}

/**
 * Pure non-React translator usable inside `src/utils/**`, `server/**`, and React components.
 */
export function tFromDict(
  lang: UiLanguage | string,
  dict: TranslationDict | undefined | null,
  key: string,
  params?: TranslationParams,
  fallbackDict?: TranslationDict | null
): string {
  const normalizedLang = normalizeUiLanguage(lang);
  const rawTemplate =
    resolveNestedKey(dict, key) ?? resolveNestedKey(fallbackDict, key);
  if (rawTemplate === null) return key;
  const withPlurals = evaluatePluralBlocks(rawTemplate, normalizedLang, params);
  return interpolateParams(withPlurals, params);
}

function cacheKey(lang: UiLanguage, ns: I18nNamespace): string {
  return `${lang}:${ns}`;
}

export function getCachedLocaleNamespace(
  lang: UiLanguage,
  ns: I18nNamespace
): TranslationDict | undefined {
  return namespaceCache.get(cacheKey(normalizeUiLanguage(lang), ns));
}

export function setCachedLocaleNamespace(
  lang: UiLanguage,
  ns: I18nNamespace,
  dict: TranslationDict
): void {
  namespaceCache.set(cacheKey(normalizeUiLanguage(lang), ns), dict);
}

export function clearLocaleCacheForTests(): void {
  namespaceCache.clear();
  inflightLoads.clear();
}

export function hasLocaleGlobLoaders(): boolean {
  return Object.keys(localeGlobLoaders).length > 0;
}

export async function loadLocaleNamespace(
  rawLang: UiLanguage | string,
  ns: I18nNamespace
): Promise<TranslationDict> {
  const lang = normalizeUiLanguage(rawLang);
  const key = cacheKey(lang, ns);
  const cached = namespaceCache.get(key);
  if (cached) return cached;

  const existing = inflightLoads.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<TranslationDict> => {
    const loaderPath = `./locales/${lang}/${ns}.json`;
    const loader = localeGlobLoaders[loaderPath];
    if (loader) {
      try {
        const mod = await loader();
        const dict =
          mod && typeof mod === 'object' && 'default' in mod && mod.default
            ? (mod.default as TranslationDict)
            : (mod as TranslationDict);
        if (dict && typeof dict === 'object') {
          namespaceCache.set(key, dict);
          return dict;
        }
      } catch {
        // fall through to 'en' fallback
      }
    }

    if (lang !== 'en') {
      const enFallback = await loadLocaleNamespace('en', ns);
      namespaceCache.set(key, enFallback);
      return enFallback;
    }

    const empty: TranslationDict = {};
    namespaceCache.set(key, empty);
    return empty;
  })();

  inflightLoads.set(key, promise);
  try {
    return await promise;
  } finally {
    inflightLoads.delete(key);
  }
}
