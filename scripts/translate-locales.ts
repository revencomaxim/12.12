#!/usr/bin/env npx tsx
/**
 * YouTuMax Auto-Translator CLI (CLI-only — NEVER import from src/ or server.ts).
 *
 * Usage:
 *   npx tsx scripts/translate-locales.ts --ns workspace,settings --dry-run
 *   npx tsx scripts/translate-locales.ts --ns workspace,settings
 *   npx tsx scripts/translate-locales.ts --all
 *
 * Credentials supported (zero secrets printed):
 *   1. GEMINI_API_KEY (or GOOGLE_API_KEY) via AI Studio
 *   2. GOOGLE_VERTEX_CREDENTIALS_JSON / GOOGLE_CLOUD_PROJECT / GOOGLE_APPLICATION_CREDENTIALS via Vertex AI
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const TARGET_LOCALES = ['de', 'ro', 'es', 'fr', 'it', 'pt', 'ru'] as const;
export type TargetLocale = (typeof TARGET_LOCALES)[number];

export const DEFAULT_PRIMARY_MODEL =
  process.env.TRANSLATE_LOCALES_MODEL?.trim() || 'gemini-3.1-flash-lite';
export const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const;
export const BATCH_SIZE = 70; // 60-80 keys per request
export const LOCALE_CONCURRENCY = 4;

const LOCALE_META: Record<
  TargetLocale,
  { englishName: string; nativeName: string; pluralSpec: string }
> = {
  de: {
    englishName: 'German',
    nativeName: 'Deutsch',
    pluralSpec: 'Use standard German ICU plural forms: one {...} other {...} (and =0 if present in source).',
  },
  ro: {
    englishName: 'Romanian',
    nativeName: 'Română',
    pluralSpec:
      'Use valid Romanian ICU plural forms: one {...} few {...} other {...} (e.g. one {# clip} few {# clipuri} other {# de clipuri}).',
  },
  es: {
    englishName: 'Spanish',
    nativeName: 'Español',
    pluralSpec: 'Use standard Spanish ICU plural forms: one {...} other {...}.',
  },
  fr: {
    englishName: 'French',
    nativeName: 'Français',
    pluralSpec: 'Use standard French ICU plural forms: one {...} other {...}.',
  },
  it: {
    englishName: 'Italian',
    nativeName: 'Italiano',
    pluralSpec: 'Use standard Italian ICU plural forms: one {...} other {...}.',
  },
  pt: {
    englishName: 'Portuguese',
    nativeName: 'Português (BR)',
    pluralSpec: 'Use standard Brazilian Portuguese ICU plural forms: one {...} other {...}.',
  },
  ru: {
    englishName: 'Russian',
    nativeName: 'Русский',
    pluralSpec:
      'Use valid Russian Cyrillic ICU plural forms: one {...} few {...} many {...} other {...} (e.g. 1 клип / 2 клипа / 5 клипов).',
  },
};

export type NestedDict = Record<string, unknown>;

export function flattenLocaleDict(obj: NestedDict, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === 'string') {
      out[fullKey] = val;
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      Object.assign(out, flattenLocaleDict(val as NestedDict, fullKey));
    } else {
      throw new Error(`Invalid non-string leaf at key "${fullKey}" (got ${typeof val})`);
    }
  }
  return out;
}

export function sortObjectDeep(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = sortObjectDeep((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

export function unflattenLocaleDict(flat: Record<string, string>): NestedDict {
  const root: NestedDict = {};
  for (const fullKey of Object.keys(flat).sort()) {
    const parts = fullKey.split('.');
    let cursor: NestedDict = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const part = parts[i];
      if (!cursor[part] || typeof cursor[part] !== 'object' || Array.isArray(cursor[part])) {
        cursor[part] = {};
      }
      cursor = cursor[part] as NestedDict;
    }
    cursor[parts[parts.length - 1]] = flat[fullKey];
  }
  return sortObjectDeep(root) as NestedDict;
}

export function extractPlaceholders(value: string): string[] {
  const found = new Set<string>();
  const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    found.add(m[1]);
  }
  return Array.from(found).sort();
}

export function extractPluralVarNames(value: string): string[] {
  const found = new Set<string>();
  const re = /\{([a-zA-Z0-9_]+)\s*,\s*plural\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    found.add(m[1]);
  }
  return Array.from(found).sort();
}

export function hasBalancedBraces(value: string): boolean {
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '{') depth += 1;
    else if (value[i] === '}') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function stripMarkdownJsonFences(raw: string): string {
  const trimmed = String(raw || '').trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  // Also handle cases where prose accidentally precedes or trails a JSON object
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1).trim();
  }
  return trimmed;
}

export interface BatchValidationResult {
  ok: boolean;
  errors: string[];
  parsed?: Record<string, string>;
}

export function validateTranslatedBatch(
  sourceBatch: Record<string, string>,
  rawText: string,
  locale: TargetLocale
): BatchValidationResult {
  const cleaned = stripMarkdownJsonFences(rawText);
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON output: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    return { ok: false, errors: ['Expected a flat JSON object mapping keys to translated strings.'] };
  }

  const candidate = parsedRaw as Record<string, unknown>;
  const sourceKeys = Object.keys(sourceBatch);
  const candidateKeys = Object.keys(candidate);
  const sourceKeySet = new Set(sourceKeys);
  const errors: string[] = [];

  for (const k of sourceKeys) {
    if (!Object.prototype.hasOwnProperty.call(candidate, k)) {
      errors.push(`Missing key: "${k}"`);
      continue;
    }
    const v = candidate[k];
    if (typeof v !== 'string' || !v.trim()) {
      errors.push(`Empty or non-string value for key: "${k}"`);
      continue;
    }
    const expectedPh = extractPlaceholders(sourceBatch[k]);
    const actualPh = extractPlaceholders(v);
    if (JSON.stringify(expectedPh) !== JSON.stringify(actualPh)) {
      errors.push(
        `Placeholder mismatch on "${k}": expected [${expectedPh.join(', ')}], got [${actualPh.join(', ')}]`
      );
    }
    const expectedPlural = extractPluralVarNames(sourceBatch[k]);
    const actualPlural = extractPluralVarNames(v);
    if (JSON.stringify(expectedPlural) !== JSON.stringify(actualPlural)) {
      errors.push(
        `ICU plural variable mismatch on "${k}": expected [${expectedPlural.join(', ')}], got [${actualPlural.join(', ')}]`
      );
    }
    if (expectedPlural.length > 0) {
      if (!hasBalancedBraces(v)) {
        errors.push(`Unbalanced ICU plural braces on "${k}"`);
      }
      if (!/\bother\s*\{/.test(v)) {
        errors.push(`ICU plural block missing "other {...}" arm on "${k}"`);
      }
      if (locale === 'ru' && (!/\bone\s*\{/.test(v) || !/\bfew\s*\{/.test(v) || !/\bmany\s*\{/.test(v))) {
        errors.push(`Russian ICU plural block on "${k}" must include one/few/many/other arms`);
      }
      if (locale === 'ro' && (!/\bone\s*\{/.test(v) || !/\bfew\s*\{/.test(v))) {
        errors.push(`Romanian ICU plural block on "${k}" must include one/few/other arms`);
      }
    }
  }

  for (const k of candidateKeys) {
    if (!sourceKeySet.has(k)) {
      errors.push(`Unexpected extra key: "${k}"`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const out: Record<string, string> = {};
  for (const k of sourceKeys) {
    out[k] = String(candidate[k]);
  }
  return { ok: true, errors: [], parsed: out };
}

export interface LocaleTranslationPlan {
  locale: TargetLocale;
  namespace: string;
  totalSourceKeys: number;
  preservedKeys: number;
  droppedOrphanKeys: number;
  missingKeys: string[];
  batchCount: number;
  preservedMap: Record<string, string>;
}

export const STRICT_NON_TRANSLATABLE_BRANDS = new Set([
  'YouTuMax', 'YouTuMax AI', 'Instagram', 'Instagram Reels', 'TikTok', 'YouTube', 'YouTube Shorts',
  'VideoRadar', 'DaVinci Resolve', 'DaVinci', 'CTA', 'CTAs', 'B-Roll', 'AI', 'DNA', 'ADN', 'FAQ',
  'OK', 'PRO', 'Pro', 'URL', 'URLs', 'PDF', 'PNG', 'JPG', 'JPEG', 'WEBP', 'MP4', 'MOV', 'MP3',
  'WAV', 'OGG', 'CSV', 'JSON', 'SRT', 'VTT', 'FPS', 'WPM', 'LUT', 'LUTs', 'SFX', 'POV', 'VO',
  'UI', 'API', 'HD', '4K', '2K', '1080p', '9:16', '16:9', '4:5', '1:1', 'Stripe', 'Supabase',
  'Cloudflare R2', 'Google Docs', 'Google', 'Apple Pay', 'PayPal', 'Link', 'Meta', 'ChatGPT',
  'Gemini', 'Vertex AI', 'ScrapeCreators', 'Herascrape', 'ShortVidAPI', 'IG', 'YT', 'DM', 'DMs',
  'ID', 'Esc', 'Enter', 'Tab', 'Ctrl', 'Cmd', 'Shift', 'Alt', 'Space', 'cURL', 'n8n', 'Make',
  'HTTP', 'HTTPS', 'MCP', 'BYOK', 'OAuth', 'OTP', 'EUR', 'USD', 'cr', 'MB', 'KB', 'GB', 'ms',
  'BPM', 'px', 'HEX', 'RGB', 'H1', 'H2', 'H3', 'A-Roll', 'J-Cut', 'L-Cut', 'Reels', 'Shorts',
  'iPhone', 'Sony', 'Canon', 'Nikon', 'DJI', 'CapCut', 'Premiere', 'Final Cut', 'Notion',
  'Slack', 'WhatsApp', 'LinkedIn', 'X', 'Twitter', 'Threads', 'Facebook', 'Snapchat',
  'Pinterest', 'Reddit', 'Impressum', 'GDPR', 'DSGVO', 'EU', 'DE', 'EN', 'RO', 'ES', 'FR',
  'IT', 'PT', 'RU', 'YM', 'Beta', 'LIVE', 'FCPXML', 'EDL', 'XML', 'SRT', 'LUT', 'SDR', 'HDR',
]);

export const MIXED_LANGUAGE_ENGLISH_UI_PHRASES: readonly RegExp[] = [
  /\bAdapt Script\b/,
  /\bBuild Shot List\b/,
  /\bBuild Tutorial\b/,
  /\bBuild Storyboard\b/,
  /\bBuild Listicle\b/,
  /\bPull Fresh Videos?\b/,
  /\bLoad Fresh Videos?\b/,
  /\bMore like this\b/i,
  /\bUse this idea\b/i,
  /\bFeed Memory\b/,
  /\bVideo Editor\b/,
  /\bVideo Analyzer\b/,
  /\bChannel Pulse\b/,
  /\bScript Studio\b/,
  /\bShot Lists?\b/,
  /\bDialogue & Skits\b/,
  /\bTalking Head\b/,
  /\bBlueprints \/ Hooks\b/,
  /\bDM Inbox\b/,
  /\bMy Niche\b/,
  /\bCreative Inspo\b/,
  /\bQuick Notes\b/,
  /\bAI Sound Lab\b/,
  /\bFree Preview\b/,
  /\bPro Preview\b/,
];

export function isStrictBrandOrTechnicalToken(val: string): boolean {
  const t = String(val || '').trim();
  if (!t) return true;
  if (STRICT_NON_TRANSLATABLE_BRANDS.has(t)) return true;
  const stripped = t
    .replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
    .replace(/\/api\/[a-zA-Z0-9_/:.-]+/g, '')
    .replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, '')
    .replace(/\.[a-z0-9]{2,4}\b/gi, '')
    .replace(/[0-9€$£%+:.,/·—–\-_()[\]!?#@&*→←↑↓↗…•'"`~\s]+/g, '');
  if (stripped.length <= 1) return true;
  const words = t
    .replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, ' ')
    .replace(/[()[\]·—–\-_/|,:;!?•→←↑↓↗+"'&]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (
    words.length > 0 &&
    words.every(
      (w) =>
        STRICT_NON_TRANSLATABLE_BRANDS.has(w) ||
        /^[0-9]+(?:[.,][0-9]+)?(?:%|x|s|ms|px|cr|k|M|K|fps|wpm|d|h|m|p|GB|MB|KB)?$/i.test(w) ||
        /^[A-Z0-9_]{2,}$/.test(w)
    )
  ) {
    return true;
  }
  return false;
}

export function isUntranslatedOrMixedEnglishCopy(enVal: string, curVal: string): boolean {
  const enTrim = String(enVal || '').trim();
  const curTrim = String(curVal || '').trim();
  if (!curTrim) return true;
  if (curTrim === enTrim && !isStrictBrandOrTechnicalToken(enTrim)) {
    return true;
  }
  if (curTrim !== enTrim) {
    for (const re of MIXED_LANGUAGE_ENGLISH_UI_PHRASES) {
      if (re.test(curTrim)) return true;
    }
  }
  return false;
}

export function planLocaleTranslation(
  localesRoot: string,
  namespace: string,
  enFlat: Record<string, string>,
  locale: TargetLocale,
  batchSize = BATCH_SIZE,
  fixEnglishCopies = false
): LocaleTranslationPlan {
  const targetPath = path.join(localesRoot, locale, `${namespace}.json`);
  let existingFlat: Record<string, string> = {};
  if (fs.existsSync(targetPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as NestedDict;
      existingFlat = flattenLocaleDict(parsed);
    } catch {
      existingFlat = {};
    }
  }

  const preservedMap: Record<string, string> = {};
  const missingKeys: string[] = [];
  const enKeySet = new Set(Object.keys(enFlat));

  for (const [k, enVal] of Object.entries(enFlat)) {
    const cur = existingFlat[k];
    if (typeof cur === 'string' && cur.trim()) {
      const phMatch =
        JSON.stringify(extractPlaceholders(enVal)) === JSON.stringify(extractPlaceholders(cur));
      const pluralMatch =
        JSON.stringify(extractPluralVarNames(enVal)) === JSON.stringify(extractPluralVarNames(cur));
      const needsEnglishFix = fixEnglishCopies && isUntranslatedOrMixedEnglishCopy(enVal, cur);
      if (phMatch && pluralMatch && hasBalancedBraces(cur) && !needsEnglishFix) {
        preservedMap[k] = cur;
        continue;
      }
    }
    missingKeys.push(k);
  }

  let droppedOrphanKeys = 0;
  for (const existingKey of Object.keys(existingFlat)) {
    if (!enKeySet.has(existingKey)) droppedOrphanKeys += 1;
  }

  return {
    locale,
    namespace,
    totalSourceKeys: Object.keys(enFlat).length,
    preservedKeys: Object.keys(preservedMap).length,
    droppedOrphanKeys,
    missingKeys,
    batchCount: missingKeys.length === 0 ? 0 : Math.ceil(missingKeys.length / batchSize),
    preservedMap,
  };
}

function buildTranslationSystemPrompt(locale: TargetLocale): string {
  const meta = LOCALE_META[locale];
  return [
    `You are a native ${meta.englishName} (${meta.nativeName}) product localization specialist for YouTuMax, a short-form video creator studio.`,
    `Translate EVERY string value in the input JSON object from English into idiomatic, natural ${meta.englishName}. Avoid literal robotic translations.`,
    `Creator glossary rules:`,
    `- Keep ONLY strict brand/platform/acronym tokens untouched: "YouTuMax", "Instagram", "Instagram Reels", "TikTok", "YouTube", "YouTube Shorts", "VideoRadar", "DaVinci Resolve", "Stripe", "Supabase", "Cloudflare R2", "Google Docs", "CTA", "B-Roll", "AI", "DNA", "SFX", "POV", "VO", "FPS", "WPM", "LUT", "PDF", "PNG", "MP4", "CSV", "JSON", "URL", "API".`,
    `- ALWAYS translate ALL generic UI, navigation, feature, format, and button labels — including 1-to-3 word labels — into natural ${meta.englishName}. NEVER leave English words or phrases like "Video Editor", "Brainstorm", "Video Analyzer", "Carousels", "Repurpose", "Channel Pulse", "DM Inbox", "Script Studio", "Shot Lists", "Talking Head", "Blueprints / Hooks", "Feed Memory", "Adapt Script", "Build Shot List", "Build Tutorial", "Pull Fresh Videos", "Load Fresh Videos", "More like this", "Use this idea", "My Niche", "Creative Inspo", "Quick Notes", "Draft", "Save", "Change", "Dictate", "Copy", "Compact", "Outlier", "Voiceover", "Active", "Ready", "Shots", "Beats", "Slides", or "Visual Studio" untranslated or mixed inside ${meta.englishName} sentences!`,
    `- Keep short navigation tabs, badges, and pill labels concise (<= 16 characters where possible so 1024px desktop headers never overflow).`,
    `- Preserve EVERY {{placeholder}} variable token VERBATIM (exact spelling & braces, never translate variable names).`,
    `- ONLY use ICU plural blocks ({var, plural, ...}) when the English source value ALREADY contains ", plural,". NEVER convert a plain {{count}} placeholder into an ICU plural block.`,
    `- ${meta.pluralSpec} Keep the variable name and # intact inside ICU plural blocks.`,
    `- Return ONLY a valid flat JSON object with the EXACT same keys as the input and translated string values. No markdown fences, no commentary.`,
  ].join('\n');
}

function createCliGenAiClient(): { client: GoogleGenAI; providerLabel: string } {
  const preferVertex = process.env.TRANSLATE_PREFER_VERTEX === '1';
  const rawGeminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const isPlaceholder = /^(?:MY_GEMINI_API_KEY|YOUR_API_KEY|PLACEHOLDER)$/i.test(rawGeminiKey);
  if (!preferVertex && rawGeminiKey && !isPlaceholder) {
    return {
      client: new GoogleGenAI({ apiKey: rawGeminiKey }),
      providerLabel: 'AI Studio (GEMINI_API_KEY)',
    };
  }

  const rawVertexJson = (process.env.GOOGLE_VERTEX_CREDENTIALS_JSON || '').trim();
  let credentials: Record<string, unknown> | undefined;
  if (rawVertexJson) {
    try {
      credentials = JSON.parse(rawVertexJson) as Record<string, unknown>;
    } catch {
      try {
        credentials = JSON.parse(Buffer.from(rawVertexJson, 'base64').toString('utf8')) as Record<
          string,
          unknown
        >;
      } catch {
        credentials = undefined;
      }
    }
  }

  const project =
    (process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || '').trim() ||
    (typeof credentials?.project_id === 'string' ? credentials.project_id.trim() : '');
  const location = (process.env.GOOGLE_CLOUD_LOCATION || 'global').trim() || 'global';
  const hasAdc = Boolean(
    credentials ||
      (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim() ||
      (process.env.K_SERVICE || '').trim()
  );

  if (project && hasAdc) {
    return {
      client: new GoogleGenAI({
        vertexai: true,
        project,
        location,
        ...(credentials ? { googleAuthOptions: { credentials } } : {}),
      }),
      providerLabel: `Vertex AI (${location})`,
    };
  }

  throw new Error(
    'No Gemini API or Vertex AI credentials detected in environment. Set GEMINI_API_KEY (or GOOGLE_VERTEX_CREDENTIALS_JSON + GOOGLE_CLOUD_PROJECT), or run with --dry-run.'
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientApiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(429|500|502|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|rate.?limit|overloaded|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
    msg
  );
}

async function generateBatchJson(
  client: GoogleGenAI,
  modelCandidates: string[],
  systemInstruction: string,
  userPrompt: string
): Promise<{ text: string; modelUsed: string }> {
  let lastErr: unknown = null;
  const backoffMs = [2500, 6000, 14000, 28000];
  for (const model of modelCandidates) {
    for (let attempt = 0; attempt <= backoffMs.length; attempt += 1) {
      try {
        const configWithThinking: Record<string, unknown> = {
          systemInstruction,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
          temperature: 0.2,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        };
        try {
          const resp = await client.models.generateContent({
            model,
            contents: userPrompt,
            config: configWithThinking as any,
          });
          const text = String(resp.text || '').trim();
          if (text) return { text, modelUsed: model };
        } catch (thinkingErr) {
          const msg = thinkingErr instanceof Error ? thinkingErr.message : String(thinkingErr);
          // Retry once without thinkingConfig if the model/endpoint rejects thinkingLevel
          if (/thinking/i.test(msg)) {
            const resp = await client.models.generateContent({
              model,
              contents: userPrompt,
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                maxOutputTokens: 8192,
                temperature: 0.2,
              },
            });
            const text = String(resp.text || '').trim();
            if (text) return { text, modelUsed: model };
          }
          throw thinkingErr;
        }
      } catch (err) {
        lastErr = err;
        if (isTransientApiError(err) && attempt < backoffMs.length) {
          const delay = backoffMs[attempt];
          console.warn(
            `  [translate-locales] Transient error on ${model} (attempt ${attempt + 1}/${backoffMs.length + 1}), retrying in ${Math.round(delay / 1000)}s...`
          );
          await sleepMs(delay);
          continue;
        }
        break;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Translation call failed'));
}

async function translateBatchWithRetry(
  client: GoogleGenAI,
  modelCandidates: string[],
  locale: TargetLocale,
  batchObj: Record<string, string>
): Promise<Record<string, string>> {
  const systemInstruction = buildTranslationSystemPrompt(locale);
  const basePrompt = `Translate the following flat key-value JSON object into ${LOCALE_META[locale].englishName} (${LOCALE_META[locale].nativeName}):\n${JSON.stringify(batchObj, null, 2)}`;

  let lastErrors: string[] = [];
  for (let round = 0; round < 3; round += 1) {
    const prompt =
      round === 0
        ? basePrompt
        : [
            basePrompt,
            '',
            'Your previous response failed validation with these exact errors. Fix EVERY single error and return ONLY the corrected flat JSON object:',
            ...lastErrors.map((e) => `- ${e}`),
          ].join('\n');

    const res = await generateBatchJson(client, modelCandidates, systemInstruction, prompt);
    const check = validateTranslatedBatch(batchObj, res.text, locale);
    if (check.ok && check.parsed) {
      return check.parsed;
    }
    lastErrors = check.errors;
  }

  const keys = Object.keys(batchObj);
  if (keys.length > 1) {
    const mid = Math.ceil(keys.length / 2);
    const leftObj: Record<string, string> = {};
    const rightObj: Record<string, string> = {};
    for (let i = 0; i < keys.length; i += 1) {
      if (i < mid) leftObj[keys[i]] = batchObj[keys[i]];
      else rightObj[keys[i]] = batchObj[keys[i]];
    }
    console.warn(
      `  [${locale}] Splitting batch of ${keys.length} keys into ${mid} + ${keys.length - mid} after validation mismatch...`
    );
    const [leftRes, rightRes] = await Promise.all([
      translateBatchWithRetry(client, modelCandidates, locale, leftObj),
      translateBatchWithRetry(client, modelCandidates, locale, rightObj),
    ]);
    return { ...leftRes, ...rightRes };
  }

  throw new Error(
    `[${locale}] Batch failed validation after retries:\n${lastErrors.slice(0, 12).join('\n')}`
  );
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

export interface CliOptions {
  namespaces: string[];
  all: boolean;
  dryRun: boolean;
  fixEnglishCopies: boolean;
  model: string;
  localesRoot: string;
}

export function parseCliArgs(argv: string[], rootDir = process.cwd()): CliOptions {
  let nsRaw = '';
  let all = false;
  let dryRun = false;
  let fixEnglishCopies = false;
  let model = DEFAULT_PRIMARY_MODEL;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') {
      all = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--fix-english-copies' || arg === '--retranslate-untranslated') {
      fixEnglishCopies = true;
    } else if (arg === '--ns' && argv[i + 1]) {
      nsRaw = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--ns=')) {
      nsRaw = arg.slice('--ns='.length);
    } else if (arg === '--model' && argv[i + 1]) {
      model = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--model=')) {
      model = arg.slice('--model='.length);
    }
  }

  const localesRoot = path.resolve(rootDir, 'src/i18n/locales');
  const enDir = path.join(localesRoot, 'en');
  let namespaces: string[] = [];

  if (all) {
    namespaces = fs
      .readdirSync(enDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
  } else if (nsRaw.trim()) {
    namespaces = nsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    namespaces = ['workspace', 'settings'];
  }

  return { namespaces, all, dryRun, fixEnglishCopies, model, localesRoot };
}

export async function runTranslateCli(opts: CliOptions): Promise<void> {
  const modelCandidates = Array.from(new Set([opts.model, ...FALLBACK_MODELS]));

  for (const ns of opts.namespaces) {
    const enPath = path.join(opts.localesRoot, 'en', `${ns}.json`);
    if (!fs.existsSync(enPath)) {
      throw new Error(`Missing English source locale file: ${enPath}`);
    }
    const enRaw = JSON.parse(fs.readFileSync(enPath, 'utf8')) as NestedDict;
    const enFlat = flattenLocaleDict(enRaw);
    const totalKeys = Object.keys(enFlat).length;

    // Validate English source placeholders & ICU plural syntax
    for (const [k, v] of Object.entries(enFlat)) {
      if (!v.trim()) {
        throw new Error(`[en/${ns}] Empty string value at key "${k}"`);
      }
      if (!hasBalancedBraces(v)) {
        throw new Error(`[en/${ns}] Unbalanced braces at key "${k}"`);
      }
    }

    const plans = TARGET_LOCALES.map((locale) =>
      planLocaleTranslation(opts.localesRoot, ns, enFlat, locale, BATCH_SIZE, opts.fixEnglishCopies)
    );

    console.log(
      `\n[translate-locales] Namespace "${ns}" — English source valid (${totalKeys} keys, batch size ${BATCH_SIZE})`
    );
    for (const plan of plans) {
      console.log(
        `  - ${plan.locale}/${ns}.json: preserved=${plan.preservedKeys}, missing=${plan.missingKeys.length}, droppedOrphans=${plan.droppedOrphanKeys}, batches=${plan.batchCount}`
      );
    }

    if (opts.dryRun) {
      continue;
    }

    const { client, providerLabel } = createCliGenAiClient();
    console.log(
      `[translate-locales] Executing live translation via ${providerLabel} (primary model: ${modelCandidates[0]}, concurrency=${LOCALE_CONCURRENCY})...`
    );

    await runWithConcurrency(plans, LOCALE_CONCURRENCY, async (plan) => {
      const merged: Record<string, string> = { ...plan.preservedMap };
      const targetDir = path.join(opts.localesRoot, plan.locale);
      const targetPath = path.join(targetDir, `${ns}.json`);
      fs.mkdirSync(targetDir, { recursive: true });

      for (let offset = 0; offset < plan.missingKeys.length; offset += BATCH_SIZE) {
        const batchKeys = plan.missingKeys.slice(offset, offset + BATCH_SIZE);
        const batchObj: Record<string, string> = {};
        for (const k of batchKeys) {
          batchObj[k] = enFlat[k];
        }
        const batchNum = Math.floor(offset / BATCH_SIZE) + 1;
        console.log(
          `  [${plan.locale}/${ns}] Translating batch ${batchNum}/${plan.batchCount} (${batchKeys.length} keys)...`
        );
        const translated = await translateBatchWithRetry(client, modelCandidates, plan.locale, batchObj);
        Object.assign(merged, translated);
        // Checkpoint progress after every batch so transient interruptions never lose completed batches
        const unflattenedCheckpoint = unflattenLocaleDict(merged);
        fs.writeFileSync(targetPath, `${JSON.stringify(unflattenedCheckpoint, null, 2)}\n`, 'utf8');
      }

      const unflattened = unflattenLocaleDict(merged);
      fs.writeFileSync(targetPath, `${JSON.stringify(unflattened, null, 2)}\n`, 'utf8');
      console.log(
        `  [${plan.locale}/${ns}] Wrote ${Object.keys(merged).length} keys -> ${path.relative(process.cwd(), targetPath)}`
      );
    });
  }

  if (opts.dryRun) {
    console.log('\n[translate-locales] DRY-RUN PASS: 0 API calls made, English JSON validated cleanly.');
  } else {
    console.log('\n[translate-locales] ALL NAMESPACES TRANSLATED & VALIDATED SUCCESSFULLY.');
  }
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const opts = parseCliArgs(process.argv.slice(2));
  runTranslateCli(opts).catch((err) => {
    console.error(`[translate-locales] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
