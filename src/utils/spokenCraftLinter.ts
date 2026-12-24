/**
 * Deterministic Spoken-Craft & Anti-Slop Linter (0 API cost, < 1ms).
 *
 * Evaluates spoken short-form scripts for:
 * 1. Exact speaking-rate pacing math with -12% pause overhead (`calm` 130 / `natural` 150 / `brisk` 175 WPM).
 * 2. Tiered banned AI-slop & retention-killer detection (Tier 1 kill-on-sight, Tier 2 promo clusters,
 *    Tier 3B throat-clearing openers, Tier 3C structural AI tics, Tier 3D premature wrap-ups).
 * 3. Oral burstiness (sentence-length Coefficient of Variation), breath-unit violations (> 22w),
 *    and causal-vs-chronology ("but/so/because/therefore" vs "and then") spine telemetry.
 *
 * Pure zero-dependency TypeScript, Node 22 native ESM safe.
 */

import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from '../i18n/supportedLanguages.ts';

export type DeliveryPace = 'calm' | 'natural' | 'brisk';
export type PacingStatus = 'on_budget' | 'tight_warning' | 'hard_overflow' | 'unbounded';

export const PAUSE_OVERHEAD_MULTIPLIER = 0.88; // -12% natural breath & visual beat pauses
export const MAX_BREATH_UNIT_WORDS = 22;
export const METRONOMIC_CV_THRESHOLD = 0.25;
export const MAX_LINTER_PROMPT_CONTEXT_CHARS = 350;

export const DELIVERY_PACE_WPM: Readonly<Record<DeliveryPace, number>> = Object.freeze({
  calm: 130,
  natural: 150,
  brisk: 175,
});

export const LANGUAGE_DELIVERY_PACE_WPM: Readonly<
  Record<UiLanguage, Readonly<Record<DeliveryPace, number>>>
> = Object.freeze({
  en: { calm: 130, natural: 150, brisk: 175 },
  de: { calm: 115, natural: 135, brisk: 155 },
  ru: { calm: 115, natural: 135, brisk: 155 },
  es: { calm: 135, natural: 160, brisk: 185 },
  it: { calm: 135, natural: 160, brisk: 185 },
  fr: { calm: 130, natural: 150, brisk: 175 },
  pt: { calm: 130, natural: 150, brisk: 175 },
  ro: { calm: 130, natural: 150, brisk: 175 },
});

export const DELIVERY_PACE_WPS: Readonly<Record<DeliveryPace, number>> = Object.freeze({
  calm: 2.17,
  natural: 2.5,
  brisk: 2.92,
});

/** Tier 1 (28 words): Kill-on-sight AI slop — hard flag if >= 1 hit. */
export const TIER_1_KILL_ON_SIGHT: readonly string[] = Object.freeze([
  'delve',
  'delving',
  'utilize',
  'leverage',
  'facilitate',
  'elucidate',
  'embark',
  'endeavor',
  'encompass',
  'multifaceted',
  'tapestry',
  'testament',
  'paradigm',
  'synergy',
  'holistic',
  'catalyze',
  'juxtapose',
  'realm',
  'myriad',
  'plethora',
  'underscore',
  'galvanize',
  'epitomize',
  'unravel',
  'supercharge',
  'spearhead',
  'catapult',
  'conceptualize',
]);

/** Tier 2 (44 terms): Promo-cluster buzzwords — flag if >= 2 hits AND >= 2 per 100 words. */
export const TIER_2_PROMO_CLUSTER: readonly string[] = Object.freeze([
  'robust',
  'comprehensive',
  'seamless',
  'cutting-edge',
  'innovative',
  'streamline',
  'empower',
  'foster',
  'enhance',
  'elevate',
  'optimize',
  'scalable',
  'pivotal',
  'intricate',
  'profound',
  'resonate',
  'harness',
  'navigate',
  'cultivate',
  'bolster',
  'cornerstone',
  'game-changer',
  'groundbreaking',
  'transformative',
  'unprecedented',
  'compelling',
  'ever-evolving',
  'meticulous',
  'versatile',
  'bespoke',
  'unwavering',
  'vibrant',
  'unleash',
  'unlock',
  'unveil',
  'craft',
  'hone',
  'tailor',
  'captivate',
  'revolutionize',
  'amplify',
  'illuminate',
  'discern',
  'innovative solutions',
]);

/** Tier 3B (12 phrases): Throat-clearing openers checked in the first 2 sentences. */
export const TIER_3B_THROAT_CLEARING_OPENERS: readonly string[] = Object.freeze([
  'hey guys',
  'welcome back',
  'today i wanted to talk about',
  "in today's fast-paced world",
  "in today's digital age",
  'in a world where',
  "let's dive into",
  "let's explore",
  'when it comes to',
  'picture this',
  'ever wondered',
  "it's no secret that",
]);

/** Tier 3D (7 phrases): Premature wrap-ups checked in the final 2 sentences. */
export const TIER_3D_PREMATURE_WRAP_UPS: readonly string[] = Object.freeze([
  'in conclusion',
  'to summarize',
  'at the end of the day',
  'so remember',
  'the bottom line is',
  'i hope this helped',
  'thanks for watching',
]);

export interface StructuralTicHit {
  category:
    | 'negative_parallelism'
    | 'fake_suspense_question'
    | 'invented_crowd'
    | 'announced_insight';
  match: string;
}

export interface BreathUnitViolation {
  sentenceIndex: number;
  wordCount: number;
  snippet: string;
}

export interface LintSpokenScriptInput {
  text: string;
  targetDurationSec?: number;
  deliveryPace?: DeliveryPace;
  language?: UiLanguage | string;
}

export interface SpokenCraftLintResult {
  language: UiLanguage;
  deliveryPace: DeliveryPace;
  wpm: number;
  wps: number;
  wordCount: number;
  targetDurationSec: number | null;
  effectiveSpeakingSec: number | null;
  targetWordBudget: number | null;
  overflowPct: number | null;
  estimatedDurationSec: number;
  pacingStatus: PacingStatus;
  tier1Hits: string[];
  hasTier1Slop: boolean;
  tier2Hits: string[];
  tier2DensityPer100Words: number;
  hasTier2ClusterFlag: boolean;
  tier3bOpeners: string[];
  tier3cStructuralTics: StructuralTicHit[];
  tier3dWrapUps: string[];
  sentenceCount: number;
  sentenceWordCounts: number[];
  meanSentenceWords: number;
  burstinessCv: number;
  metronomicCadence: boolean;
  maxSentenceWords: number;
  breathUnitViolations: BreathUnitViolation[];
  chronologyCount: number;
  causalPivotCount: number;
  causalRatio: number;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTextForLint(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\r\n/g, '\n')
    // Strip bracketed non-spoken stage/production cues like [pause], [B-roll: ...]
    .replace(/\[[^\]\n]{1,120}\]/g, ' ')
    // Strip markdown heading markers / blockquotes / bold markers
    .replace(/^\s*#{1,6}\s+.*$/gm, (line) => {
      // Drop pure structural section headers like "### HOOK (0:00-0:03)" across 8 languages
      if (
        /^#{1,6}\s+(?:hook|beat|intro|cta|outro|shot|scene|section|bridge|payoff|хук|бит|вступление|крючок|финал|сцена|кадр|einstieg|übergang|cârlig|gancho|accroche)(?![\p{L}\p{N}])/iu.test(
          line.trim()
        )
      ) {
        return '';
      }
      return line.replace(/^\s*#{1,6}\s+/, '');
    })
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_`~]/g, '');
}

const WORD_TOKEN_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const CYRILLIC_CHAR_RE = /[\u0400-\u04FF]/;
const ROMANIAN_DIACRITIC_RE = /[ăâîșțĂÂÎȘȚ]/;
const GERMAN_DIACRITIC_RE = /[ßäöüÄÖÜ]/;

function detectInlineLanguage(text: string): UiLanguage {
  if (CYRILLIC_CHAR_RE.test(text)) return 'ru';
  if (ROMANIAN_DIACRITIC_RE.test(text)) return 'ro';
  if (GERMAN_DIACRITIC_RE.test(text)) return 'de';
  return 'en';
}

function extractWords(text: string, lang: UiLanguage = 'en'): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const bcp47 = getUiLanguageMeta(lang).bcp47;
    const segmenter = new Intl.Segmenter(bcp47, { granularity: 'word' });
    const out: string[] = [];
    for (const seg of segmenter.segment(clean)) {
      if (seg.isWordLike) {
        out.push(seg.segment);
      }
    }
    if (out.length > 0) return out;
  }
  return clean.match(WORD_TOKEN_RE) || [];
}

const ABBREVIATION_PLACEHOLDER_RE =
  /(?<![\p{L}\p{N}])(Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|fig|no|nr|z\.b|d\.h|bzw|usw|p\.ex|p\.ej|т\.е|т\.д|т\.п|напр)\./giu;

/**
 * Splits spoken copy into sentences while preserving decimals (e.g. `3.5s`, `0.88`)
 * and common abbreviations (`Dr.`, `vs.`, `e.g.`). Supports line-by-line scripts too.
 */
export function splitSpokenSentences(cleanedText: string): string[] {
  const normalized = cleanedText.trim();
  if (!normalized) return [];

  // Protect decimals (digit.digit) and common abbreviations before splitting
  const protectedText = normalized
    .replace(/(\d)\.(\d)/g, '$1__DEC__$2')
    .replace(ABBREVIATION_PLACEHOLDER_RE, (m) => m.replace(/\./g, '__ABBR__'));

  const chunks = protectedText
    .split(/(?<=[.!?]+)(?:\s+|$)|\n+/g)
    .map((s) =>
      s
        .replace(/__DEC__/g, '.')
        .replace(/__ABBR__/g, '.')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((s) => extractWords(s).length > 0);

  return chunks;
}

const TIER_1_REGEXES: ReadonlyArray<{ term: string; re: RegExp }> = TIER_1_KILL_ON_SIGHT.map(
  (term) => ({
    term,
    re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu'),
  })
);

// Sort Tier 2 longest-first so multi-word phrases ("innovative solutions") consume spans before single words ("innovative")
const TIER_2_SORTED = [...TIER_2_PROMO_CLUSTER].sort((a, b) => b.length - a.length);
const TIER_2_REGEXES: ReadonlyArray<{ term: string; re: RegExp }> = TIER_2_SORTED.map((term) => ({
  term,
  re: new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(term).replace(/\\ /g, '\\s+')}(?![\\p{L}\\p{N}])`,
    'giu'
  ),
}));

const TIER_3B_REGEXES: ReadonlyArray<{ term: string; re: RegExp }> =
  TIER_3B_THROAT_CLEARING_OPENERS.map((term) => ({
    term,
    re: new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(term).replace(/\\ /g, '\\s+')}(?![\\p{L}\\p{N}])`,
      'iu'
    ),
  }));

const TIER_3D_REGEXES: ReadonlyArray<{ term: string; re: RegExp }> =
  TIER_3D_PREMATURE_WRAP_UPS.map((term) => ({
    term,
    re: new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(term).replace(/\\ /g, '\\s+')}(?![\\p{L}\\p{N}])`,
      'iu'
    ),
  }));

const TIER_3C_PATTERNS: ReadonlyArray<{
  category: StructuralTicHit['category'];
  re: RegExp;
}> = [
  {
    category: 'negative_parallelism',
    re: /\b(?:it'?s|this\s+is|that'?s)\s+not\s+just\b[^.!?\n]{1,90}\b(?:it'?s|this\s+is|that'?s)\b/gi,
  },
  {
    category: 'negative_parallelism',
    re: /\b(?:this|it)\s+isn'?t\s+about\b[^.!?\n]{1,90}\b(?:it'?s|this\s+is)\s+about\b/gi,
  },
  {
    category: 'negative_parallelism',
    re: /\bno\s+[\w\s-]{1,25}\.\s*no\s+[\w\s-]{1,25}\.\s*just\s+[\w\s-]{1,35}/gi,
  },
  {
    category: 'fake_suspense_question',
    re: /\b(?:the\s+result\?|the\s+twist\?|and\s+the\s+best\s+part\?)/gi,
  },
  {
    category: 'invented_crowd',
    re: /\b(?:most\s+people\s+think|studies\s+show|experts\s+agree)\b/gi,
  },
  {
    category: 'announced_insight',
    re: /\b(?:that'?s\s+the\s+real\s+unlock|here'?s\s+the\s+thing)\b/gi,
  },
];

const NON_ENGLISH_THROAT_OPENERS: Readonly<Record<Exclude<UiLanguage, 'en'>, readonly string[]>> =
  Object.freeze({
    de: ['in der heutigen welt', 'hey leute', 'willkommen zurück', 'heute möchte ich über'],
    ro: ['în lumea de azi', 'salutare tuturor', 'bine ați venit', 'astăzi vreau să vorbesc'],
    es: ['en el mundo actual', 'hola a todos', 'bienvenidos de nuevo', 'hoy quiero hablar'],
    fr: ["dans le monde d'aujourd'hui", 'salut tout le monde', 'bienvenue sur ma chaîne'],
    it: ['nel mondo di oggi', 'ciao a tutti', 'benvenuti nel mio canale'],
    pt: ['no mundo de hoje', 'olá pessoal', 'bem-vindos de volta'],
    ru: ['в современном мире', 'привет ребята', 'добро пожаловать на мой канал', 'сегодня я хочу рассказать'],
  });

const NON_ENGLISH_WRAP_UPS: Readonly<Record<Exclude<UiLanguage, 'en'>, readonly string[]>> =
  Object.freeze({
    de: ['zusammenfassend', 'danke fürs zuschauen', 'ich hoffe das hat geholfen'],
    ro: ['în concluzie', 'mulțumesc pentru vizionare', 'sper că te-a ajutat'],
    es: ['en conclusión', 'gracias por ver', 'espero que te haya servido'],
    fr: ['en conclusion', 'merci davoir regardé', "merci d'avoir regardé", "j'espère que ça vous a aidé"],
    it: ['in conclusione', 'grazie per aver guardato', 'spero che ti sia stato utile'],
    pt: ['em conclusão', 'obrigado por assistir', 'espero que tenha ajudado'],
    ru: ['в заключение', 'подводя итог', 'спасибо за просмотр', 'надеюсь это было полезно'],
  });

const CHRONOLOGY_CONNECTOR_RE =
  /(?<![\p{L}\p{N}])(?:and\s+then|und\s+dann|și\s+apoi|y\s+luego|et\s+puis|e\s+poi|e\s+depois|а\s+потом|и\s+потом)(?![\p{L}\p{N}])/giu;
const CAUSAL_PIVOT_RE =
  /(?<![\p{L}\p{N}])(?:but|so|because|therefore|aber|deshalb|weil|dar|deci|pentru\s+că|pero|porque|así\s+que|mais|donc|parce\s+que|ma|quindi|perché|mas|então|но|потому\s+что|поэтому|зато)(?![\p{L}\p{N}])/giu;

export function lintSpokenScript(input: LintSpokenScriptInput): SpokenCraftLintResult {
  const pace: DeliveryPace =
    input.deliveryPace === 'calm' || input.deliveryPace === 'brisk'
      ? input.deliveryPace
      : 'natural';
  const cleaned = normalizeTextForLint(input.text);
  const resolvedLang: UiLanguage = input.language
    ? normalizeUiLanguage(input.language)
    : detectInlineLanguage(cleaned);
  const wpm = LANGUAGE_DELIVERY_PACE_WPM[resolvedLang]?.[pace] ?? DELIVERY_PACE_WPM[pace];
  const exactWps = wpm / 60;
  const wps = Number(exactWps.toFixed(2));

  const words = extractWords(cleaned, resolvedLang);
  const wordCount = words.length;

  const hasTarget =
    typeof input.targetDurationSec === 'number' &&
    Number.isFinite(input.targetDurationSec) &&
    input.targetDurationSec > 0;
  const targetDurationSec = hasTarget ? Number(input.targetDurationSec!.toFixed(1)) : null;
  const effectiveSpeakingSec =
    targetDurationSec !== null
      ? Number((targetDurationSec * PAUSE_OVERHEAD_MULTIPLIER).toFixed(2))
      : null;
  const targetWordBudget =
    effectiveSpeakingSec !== null ? Math.max(1, Math.round(effectiveSpeakingSec * exactWps)) : null;
  const overflowPct =
    targetWordBudget !== null
      ? Number((((wordCount - targetWordBudget) / targetWordBudget) * 100).toFixed(2))
      : null;
  const estimatedDurationSec =
    wordCount > 0 ? Number((wordCount / exactWps / PAUSE_OVERHEAD_MULTIPLIER).toFixed(1)) : 0;

  let pacingStatus: PacingStatus = 'unbounded';
  if (overflowPct !== null) {
    if (overflowPct <= 10) pacingStatus = 'on_budget';
    else if (overflowPct <= 25) pacingStatus = 'tight_warning';
    else pacingStatus = 'hard_overflow';
  }

  const isEnglish = resolvedLang === 'en';

  // Tier 1: Kill-on-sight AI slop (English wordlist gated strictly to English so non-English scripts never get false flags)
  const tier1Hits: string[] = [];
  if (isEnglish) {
    for (const { term, re } of TIER_1_REGEXES) {
      re.lastIndex = 0;
      const matches = cleaned.match(re);
      if (matches) {
        for (let i = 0; i < matches.length; i++) {
          tier1Hits.push(term);
        }
      }
    }
  }

  // Tier 2: Promo cluster (English wordlist gated to English)
  const tier2Hits: string[] = [];
  if (isEnglish) {
    let tier2ScanText = cleaned;
    for (const { term, re } of TIER_2_REGEXES) {
      re.lastIndex = 0;
      const matches = tier2ScanText.match(re);
      if (matches) {
        for (let i = 0; i < matches.length; i++) {
          tier2Hits.push(term);
        }
        if (term.includes(' ')) {
          tier2ScanText = tier2ScanText.replace(re, ' ');
        }
      }
    }
  }
  const tier2DensityPer100Words =
    wordCount > 0 ? Number(((tier2Hits.length / wordCount) * 100).toFixed(2)) : 0;
  const hasTier2ClusterFlag = tier2Hits.length >= 2 && tier2DensityPer100Words >= 2;

  // Sentences for Tier 3B/3D + Burstiness + Breath-Unit Checks
  const sentences = splitSpokenSentences(cleaned);
  const sentenceWordCounts = sentences.map((s) => extractWords(s, resolvedLang).length);

  // Tier 3B: Throat-clearing openers (first 2 sentences only; language-aware)
  const openingWindow = sentences.slice(0, 2).join(' ');
  const openingWindowLower = openingWindow.toLowerCase();
  const tier3bOpeners: string[] = [];
  if (isEnglish) {
    for (const { term, re } of TIER_3B_REGEXES) {
      if (re.test(openingWindow)) {
        tier3bOpeners.push(term);
      }
    }
  } else {
    const localOpeners = NON_ENGLISH_THROAT_OPENERS[resolvedLang] || [];
    for (const phrase of localOpeners) {
      if (openingWindowLower.includes(phrase)) {
        tier3bOpeners.push(phrase);
      }
    }
  }

  // Tier 3C: Structural AI tics across full script (English patterns gated to English)
  const tier3cStructuralTics: StructuralTicHit[] = [];
  if (isEnglish) {
    for (const { category, re } of TIER_3C_PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(cleaned)) !== null) {
        tier3cStructuralTics.push({
          category,
          match: m[0].replace(/\s+/g, ' ').trim().slice(0, 80),
        });
      }
    }
  }

  // Tier 3D: Premature wrap-ups (final 2 sentences only; language-aware)
  const closingWindow = sentences.slice(-2).join(' ');
  const closingWindowLower = closingWindow.toLowerCase();
  const tier3dWrapUps: string[] = [];
  if (isEnglish) {
    for (const { term, re } of TIER_3D_REGEXES) {
      if (re.test(closingWindow)) {
        tier3dWrapUps.push(term);
      }
    }
  } else {
    const localWraps = NON_ENGLISH_WRAP_UPS[resolvedLang] || [];
    for (const phrase of localWraps) {
      if (closingWindowLower.includes(phrase)) {
        tier3dWrapUps.push(phrase);
      }
    }
  }

  // Oral Burstiness (Coefficient of Variation = stdDev / mean)
  const sentenceCount = sentences.length;
  const totalSentenceWords = sentenceWordCounts.reduce((acc, n) => acc + n, 0);
  const meanSentenceWords =
    sentenceCount > 0 ? Number((totalSentenceWords / sentenceCount).toFixed(2)) : 0;
  let burstinessCv = 0;
  if (sentenceCount >= 2 && meanSentenceWords > 0) {
    const variance =
      sentenceWordCounts.reduce((acc, n) => acc + (n - meanSentenceWords) ** 2, 0) / sentenceCount;
    burstinessCv = Number((Math.sqrt(variance) / meanSentenceWords).toFixed(3));
  }
  const metronomicCadence = sentenceCount >= 4 && burstinessCv < METRONOMIC_CV_THRESHOLD;

  // Breath-unit violations (> 22 words)
  let maxSentenceWords = 0;
  const breathUnitViolations: BreathUnitViolation[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const wc = sentenceWordCounts[i] ?? 0;
    if (wc > maxSentenceWords) maxSentenceWords = wc;
    if (wc > MAX_BREATH_UNIT_WORDS) {
      breathUnitViolations.push({
        sentenceIndex: i,
        wordCount: wc,
        snippet: sentences[i].slice(0, 72),
      });
    }
  }

  // Causal vs chronology spine hint (Unicode-safe across all 8 languages)
  const chronologyCount = (cleaned.match(CHRONOLOGY_CONNECTOR_RE) || []).length;
  const causalPivotCount = (cleaned.match(CAUSAL_PIVOT_RE) || []).length;
  const causalRatio = Number(
    (causalPivotCount / Math.max(1, causalPivotCount + chronologyCount)).toFixed(2)
  );

  return {
    language: resolvedLang,
    deliveryPace: pace,
    wpm,
    wps,
    wordCount,
    targetDurationSec,
    effectiveSpeakingSec,
    targetWordBudget,
    overflowPct,
    estimatedDurationSec,
    pacingStatus,
    tier1Hits,
    hasTier1Slop: tier1Hits.length >= 1,
    tier2Hits,
    tier2DensityPer100Words,
    hasTier2ClusterFlag,
    tier3bOpeners,
    tier3cStructuralTics,
    tier3dWrapUps,
    sentenceCount,
    sentenceWordCounts,
    meanSentenceWords,
    burstinessCv,
    metronomicCadence,
    maxSentenceWords,
    breathUnitViolations,
    chronologyCount,
    causalPivotCount,
    causalRatio,
  };
}

/**
 * Formats a compact, strictly <= 350-char factual telemetry block so Critics & Agents
 * cite exact word budgets, slop hits, burstiness CV, and pacing math without guessing.
 */
export function formatLinterPromptContext(result: SpokenCraftLintResult): string {
  const pacingPart =
    result.targetWordBudget !== null && result.overflowPct !== null
      ? `${result.wordCount}/${result.targetWordBudget}w (${result.overflowPct >= 0 ? '+' : ''}${Math.round(result.overflowPct)}%, ${result.pacingStatus}, ~${result.estimatedDurationSec}s @${result.wpm}wpm)`
      : `${result.wordCount}w (~${result.estimatedDurationSec}s @${result.wpm}wpm)`;

  const flags: string[] = [];
  if (result.tier1Hits.length > 0) {
    const uniqueT1 = Array.from(new Set(result.tier1Hits)).slice(0, 4).join(',');
    flags.push(`T1-slop(${result.tier1Hits.length}):${uniqueT1}`);
  }
  if (result.hasTier2ClusterFlag) {
    flags.push(`T2-cluster(${result.tier2DensityPer100Words}/100w)`);
  }
  if (result.tier3bOpeners.length > 0) {
    flags.push(`3B-opener:${result.tier3bOpeners[0]}`);
  }
  if (result.tier3cStructuralTics.length > 0) {
    flags.push(`3C-tics(${result.tier3cStructuralTics.length})`);
  }
  if (result.tier3dWrapUps.length > 0) {
    flags.push(`3D-wrap:${result.tier3dWrapUps[0]}`);
  }
  if (result.metronomicCadence) {
    flags.push(`metronomic(CV=${result.burstinessCv})`);
  } else {
    flags.push(`CV=${result.burstinessCv}`);
  }
  if (result.breathUnitViolations.length > 0) {
    flags.push(`breath>${MAX_BREATH_UNIT_WORDS}w(${result.breathUnitViolations.length},max=${result.maxSentenceWords})`);
  }
  flags.push(`causal=${result.causalPivotCount}/then=${result.chronologyCount}`);

  const full = `[SPOKEN_LINT] ${pacingPart} | ${flags.join(' · ')}`;
  return full.length <= MAX_LINTER_PROMPT_CONTEXT_CHARS
    ? full
    : `${full.slice(0, MAX_LINTER_PROMPT_CONTEXT_CHARS - 1)}…`;
}

export interface VisualMontageDetectInput {
  audioStyle?: string | null;
  audioDirection?: string | null;
  format?: string | null;
  productionFormat?: string | null;
  spokenText?: string | null;
  shotCount?: number | null;
}

const MUSIC_SFX_ONLY_RE =
  /(?:music_sfx_only|music_sfx|music\s*\+\s*sfx\s*only|music\s+and\s+sfx\s+only|silent\s+montage|no\s+voiceover|no\s+spoken)/i;

/**
 * Deterministically detects visual-only (`Music + SFX Only` / cinematic montage) projects
 * so spoken-word budget linters and Pre-Flight critics never emit false 0-word errors.
 */
export function isVisualMontageProject(input: VisualMontageDetectInput): boolean {
  const audioSig = `${input.audioStyle || ''} ${input.audioDirection || ''}`.trim();
  const wordCount = extractWords(normalizeTextForLint(input.spokenText || '')).length;
  if (audioSig && MUSIC_SFX_ONLY_RE.test(audioSig) && wordCount <= 12) {
    return true;
  }
  const fmt = String(input.format || '').trim().toLowerCase();
  const prodFmt = String(input.productionFormat || '').trim().toLowerCase();
  const isShotListFmt =
    fmt === 'cinematic_shot_list' ||
    fmt === 'visual_montage' ||
    prodFmt === 'cinematic_visual';
  if (isShotListFmt && wordCount <= 5 && (input.shotCount ?? 0) > 0) {
    return true;
  }
  return false;
}
