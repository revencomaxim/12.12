import crypto from 'node:crypto';
import { Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { safeStructuredCall } from '../src/services/aiRouter.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  type CreatorBrainContext,
} from './creatorBrain.ts';
import {
  sanitizeTabooWordsDeterministic,
  scanTextForTabooWords,
} from './aiPolicyGates.ts';
import {
  normalizeReelAiBreakdown,
  type ReelAiBreakdown,
} from '../src/types/reelsFeed.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import type {
  AgentScriptFormat,
  ProductionFormat,
  ScriptBlueprint,
  ScriptSectionItem,
  TextHookOption,
  TextHookStyle,
  TimelineBeat,
} from '../src/types/script.ts';
import type {
  BriefDnaSnapshot,
  BriefDurationSec,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  ScriptBriefMode,
  ScriptCreativeBrief,
} from '../src/types/scriptBrief.ts';

export const ALLOWED_BRIEF_DURATIONS = [20, 35, 45, 60, 90] as const;
export const DEFAULT_BRIEF_DURATION_SEC: BriefDurationSec = 35;

export const BRIEF_WORD_BUDGETS: Record<BriefDurationSec, readonly [number, number]> = {
  20: [42, 52],
  35: [78, 92],
  45: [100, 118],
  60: [135, 155],
  90: [200, 225],
};

export const BANNED_PLACEHOLDER_LITERALS: readonly string[] = [
  'Rewrite your opening hook',
  'Core points from reference',
  'Lead with the strongest visual/spoken contrast in the first 2 seconds',
  'Tight 2-second cuts with crisp visual proof',
  'Reference cut rhythm from @',
  'Save this breakdown for your next shoot',
  'Inspired by @',
];

export const PLACEHOLDER_BRACKET_REGEX =
  /\[(insert|your|topic|add\s+your)[^\]]*\]/i;

const VIDEO_GOAL_OPTIONS = [
  'Attract / Reach',
  'Nurture / Build Trust',
  'Position / Show Expertise',
  'Spark Discussion',
] as const;

const SHOOT_STYLE_OPTIONS = [
  'Talking Head + B-Roll',
  'Voiceover + B-Roll',
  'POV / Walk & Talk',
  'Raw 1-Take to Camera',
] as const;

const VALID_TEXT_HOOK_STYLES: readonly TextHookStyle[] = [
  'controversial',
  'simple',
  'curious',
  'negative',
  'positive',
  'story',
];

const STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'also', 'and', 'any', 'are', 'around',
  'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'can', 'could',
  'did', 'does', 'doing', 'done', 'down', 'during', 'each', 'even', 'every', 'few', 'for',
  'from', 'further', 'get', 'getting', 'got', 'had', 'has', 'have', 'having', 'her', 'here',
  'hers', 'herself', 'him', 'himself', 'his', 'how', 'into', 'its', 'itself', 'just', 'like',
  'make', 'making', 'many', 'may', 'more', 'most', 'much', 'must', 'need', 'not', 'now',
  'off', 'once', 'one', 'only', 'other', 'our', 'ours', 'out', 'over', 'own', 'reel', 'same',
  'see', 'she', 'should', 'some', 'such', 'take', 'than', 'that', 'the', 'their', 'theirs',
  'them', 'then', 'there', 'these', 'they', 'thing', 'things', 'this', 'those', 'through',
  'time', 'too', 'under', 'until', 'use', 'using', 'very', 'video', 'want', 'was', 'way',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with',
  'would', 'you', 'your', 'yours', 'yourself',
]);

export interface ScriptValidationResult {
  valid: boolean;
  violations: string[];
}

export interface ScriptValidationInput {
  script: Record<string, unknown>;
  mode?: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  answers?: Record<string, string | string[]>;
  tabooWords?: string[];
  creatorDna?: { tabooWords?: string[] } | null;
}

export interface CachedReferenceSignals {
  caption: string;
  transcript: string;
  aiBreakdown: ReelAiBreakdown | null;
  viralPatternMechanics: Record<string, unknown> | null;
  durationSec: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  outlierMultiplier: number | null;
  creatorHandle: string;
  title: string;
  shortcode: string;
  hasDissection: boolean;
}

export interface GenerateBriefQuestionsParams {
  userId: string;
  profileId: string;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  initialIdea?: string;
}

export interface GenerateScriptFromBriefParams {
  userId: string;
  profileId: string;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  answers: Record<string, string | string[]>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
}

export interface GeneratedBriefScript extends ScriptBlueprint {
  creativeBrief: ScriptCreativeBrief;
  activeOnScreenHook: string;
  hookAlternatives: string[];
  episodeGoal: string;
  targetLengthSec: number;
  socialCaption: string;
}

export interface GenerateScriptFromBriefResult {
  script: GeneratedBriefScript;
  validationPassed: true;
  retriedForValidation: boolean;
}

export interface ScriptBriefServiceDeps {
  buildBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    topicHint?: string;
    formatHint?: string;
    goalHint?: string;
  }) => Promise<CreatorBrainContext>;
  lookupReferenceSignalsFn?: (params: {
    userId: string;
    profileId: string;
    referenceReel: BriefReferenceReelInput;
  }) => Promise<CachedReferenceSignals>;
  callStructuredAiFn?: (params: {
    task: 'questions' | 'script-generate';
    prompt: string;
    systemInstruction?: string;
    responseSchema: Record<string, unknown>;
    maxOutputTokens?: number;
  }) => Promise<Record<string, unknown>>;
}

let cachedBriefSupabase: SupabaseClient | null = null;
let cachedBriefSupabaseSig = '';

function getBriefSupabaseAdminClient(
  env: NodeJS.ProcessEnv = process.env
): SupabaseClient | null {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();
  if (!url || !serviceKey) return null;

  const sig = `${url}:${serviceKey.length}`;
  if (cachedBriefSupabase && cachedBriefSupabaseSig === sig) {
    return cachedBriefSupabase;
  }

  cachedBriefSupabaseSig = sig;
  cachedBriefSupabase = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  });
  return cachedBriefSupabase;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function cleanText(raw: unknown, maxLen = 4000): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanMultilineText(raw: unknown, maxLen = 4000): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeBriefDurationSec(raw: unknown): BriefDurationSec | null {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_BRIEF_DURATION_SEC;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  if (num === 20 || num === 35 || num === 45 || num === 60 || num === 90) {
    return num;
  }
  return null;
}

function snapToNearestBriefDuration(raw: unknown): BriefDurationSec {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_BRIEF_DURATION_SEC;
  let best: BriefDurationSec = DEFAULT_BRIEF_DURATION_SEC;
  let bestDiff = Infinity;
  for (const candidate of ALLOWED_BRIEF_DURATIONS) {
    const diff = Math.abs(num - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
}

function extractAnswerString(
  answers: Record<string, string | string[]> | undefined,
  key: string
): string {
  if (!answers) return '';
  const val = answers[key];
  if (Array.isArray(val)) {
    return val.map((v) => cleanText(v, 500)).filter(Boolean).join(', ');
  }
  return cleanText(val, 1500);
}

function extractShortcodeFromReference(ref?: BriefReferenceReelInput | null): string {
  if (!ref) return '';
  const direct = cleanText(ref.shortcode || '', 80);
  if (direct && /^[A-Za-z0-9_-]{5,40}$/.test(direct)) return direct;
  const url = cleanText(ref.url || '', 600);
  if (url) {
    const m = url.match(/instagram\.com\/(?:[^/]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
    if (m?.[1]) return m[1];
  }
  const idStr = cleanText(ref.id || '', 120);
  if (idStr && /^[A-Za-z0-9_-]{5,40}$/.test(idStr)) return idStr;
  return '';
}

function extractContentTokens(raw: string): string[] {
  const normalized = cleanText(raw, 4000)
    .toLowerCase()
    .replace(/#[a-z0-9_]+/gi, (m) => m.slice(1))
    .replace(/[^a-z0-9\s]+/g, ' ');
  return normalized
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

function isDifferentTopicFromReference(
  subject: string,
  referenceText: string
): boolean {
  const subjectTokens = Array.from(new Set(extractContentTokens(subject)));
  const refTokenSet = new Set(extractContentTokens(referenceText));
  if (subjectTokens.length === 0 || refTokenSet.size < 4) return false;
  let shared = 0;
  for (const tok of subjectTokens) {
    if (refTokenSet.has(tok)) shared += 1;
  }
  const ratio = shared / subjectTokens.length;
  return ratio < 0.35;
}

function formatSecondsAsClock(sec: number): string {
  const clamped = Math.max(0, Math.round(sec));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${mins}:${rem < 10 ? `0${rem}` : rem}`;
}

function formatTimeSegment(startSec: number, endSec: number): string {
  return `${formatSecondsAsClock(startSec)} – ${formatSecondsAsClock(endSec)}`;
}

/**
 * Pure deterministic anti-placeholder, anti-reference-leak, taboo, and completeness validator.
 */
export function validateGeneratedScriptOutput(
  input: ScriptValidationInput | Record<string, unknown>
): ScriptValidationResult {
  const rawInput = asRecord(input) || {};
  const hasWrapper =
    rawInput.script !== undefined && typeof rawInput.script === 'object';
  const script = hasWrapper
    ? asRecord(rawInput.script) || {}
    : rawInput;

  const mode =
    rawInput.mode === 'adapt_reference' || rawInput.mode === 'from_scratch'
      ? rawInput.mode
      : undefined;
  const referenceReel = asRecord(rawInput.referenceReel) as BriefReferenceReelInput | null;
  const answers = asRecord(rawInput.answers) as
    | Record<string, string | string[]>
    | undefined;

  const rawTabooWords: string[] = [];
  if (Array.isArray(rawInput.tabooWords)) {
    for (const w of rawInput.tabooWords) {
      if (typeof w === 'string' && w.trim()) rawTabooWords.push(w.trim());
    }
  }
  const creatorDnaRec = asRecord(rawInput.creatorDna);
  if (Array.isArray(creatorDnaRec?.tabooWords)) {
    for (const w of creatorDnaRec.tabooWords) {
      if (typeof w === 'string' && w.trim()) rawTabooWords.push(w.trim());
    }
  }
  const tabooWords = Array.from(new Set(rawTabooWords));

  const violations: string[] = [];

  const title = typeof script.title === 'string' ? script.title.trim() : '';
  const episodeGoal = cleanText(
    script.episodeGoal ?? script.goal ?? '',
    1000
  );
  const setupRec = asRecord(script.studioSetup);
  const framingLighting = cleanText(
    setupRec?.framingLighting ?? setupRec?.framingAndLighting ?? '',
    1000
  );
  const bRollNeeded = cleanText(setupRec?.bRollNeeded ?? '', 1000);
  const socialCaption = cleanMultilineText(
    script.socialCaption ?? script.caption ?? '',
    3000
  );

  const rawBeats = Array.isArray(script.timeline)
    ? script.timeline
    : Array.isArray(script.sections)
      ? script.sections
      : [];

  const parsedBeats = rawBeats.map((b, idx) => {
    const rec = asRecord(b) || {};
    const label = cleanText(rec.label ?? rec.section ?? `Beat ${idx + 1}`, 120);
    const spokenText = cleanText(
      rec.spokenText ?? rec.spokenScript ?? rec.spoken_line ?? '',
      2000
    );
    const deliveryNote = cleanText(
      rec.deliveryNote ?? rec.delivery_note ?? '',
      600
    );
    const visualDirection = cleanText(
      rec.visualDirection ?? rec.visualCue ?? rec.visual_cue ?? '',
      800
    );
    const audioOrCutCue = cleanText(rec.audioOrCutCue ?? '', 400);
    const onScreenText = cleanText(rec.onScreenText ?? '', 300);
    return {
      index: idx,
      label,
      spokenText,
      deliveryNote,
      visualDirection,
      audioOrCutCue,
      onScreenText,
    };
  });

  const rawHookAlternatives = Array.isArray(script.hookAlternatives)
    ? script.hookAlternatives
    : Array.isArray(script.textHooks)
      ? script.textHooks
      : [];

  const hookAlternativeTexts = rawHookAlternatives
    .map((h) => {
      if (typeof h === 'string') return h.trim();
      const rec = asRecord(h);
      return rec && typeof rec.text === 'string' ? rec.text.trim() : '';
    })
    .filter(Boolean);

  const activeOnScreenHook = cleanText(
    script.activeOnScreenHook ??
      parsedBeats[0]?.onScreenText ??
      hookAlternativeTexts[0] ??
      '',
    300
  );

  // Structural presence checks
  if (!title) violations.push('title is missing or empty.');
  if (!episodeGoal) violations.push('episodeGoal is missing or empty.');
  if (!framingLighting) {
    violations.push('studioSetup.framingLighting is missing or empty.');
  }
  if (!bRollNeeded) {
    violations.push('studioSetup.bRollNeeded is missing or empty.');
  }
  if (!activeOnScreenHook) {
    violations.push('activeOnScreenHook is missing or empty.');
  }
  if (hookAlternativeTexts.length === 0) {
    violations.push('hookAlternatives must contain distinct hook options.');
  }
  if (!socialCaption) {
    violations.push('socialCaption is missing or empty.');
  }
  if (parsedBeats.length === 0) {
    violations.push('Script must include at least 1 timeline beat.');
  }

  // Per-beat completeness & anti-duplication checks
  const normalizedGoalLower = episodeGoal.toLowerCase();
  for (const beat of parsedBeats) {
    if (!beat.spokenText) {
      violations.push(
        `Beat ${beat.index + 1} (${beat.label}) has empty spokenText.`
      );
    }
    if (!beat.deliveryNote) {
      violations.push(
        `Beat ${beat.index + 1} (${beat.label}) has empty deliveryNote.`
      );
    }
    if (
      normalizedGoalLower &&
      beat.spokenText &&
      beat.spokenText.toLowerCase() === normalizedGoalLower
    ) {
      violations.push(
        `Beat ${beat.index + 1} (${beat.label}) duplicates episodeGoal verbatim as spokenText.`
      );
    }
  }

  // Rule 1: Banned placeholder strings & bracket tokens
  const placeholderTargets: Array<{ label: string; value: string }> = [
    { label: 'title', value: title },
    { label: 'episodeGoal', value: episodeGoal },
    { label: 'studioSetup.framingLighting', value: framingLighting },
    { label: 'studioSetup.bRollNeeded', value: bRollNeeded },
    { label: 'activeOnScreenHook', value: activeOnScreenHook },
    { label: 'socialCaption', value: socialCaption },
    ...hookAlternativeTexts.map((txt, idx) => ({
      label: `hookAlternatives[${idx}]`,
      value: txt,
    })),
    ...parsedBeats.flatMap((b) => [
      { label: `beat[${b.index}].spokenText`, value: b.spokenText },
      { label: `beat[${b.index}].deliveryNote`, value: b.deliveryNote },
      { label: `beat[${b.index}].visualDirection`, value: b.visualDirection },
      { label: `beat[${b.index}].onScreenText`, value: b.onScreenText },
    ]),
  ];

  for (const target of placeholderTargets) {
    if (!target.value) continue;
    const lowerVal = target.value.toLowerCase();
    for (const banned of BANNED_PLACEHOLDER_LITERALS) {
      if (lowerVal.includes(banned.toLowerCase())) {
        violations.push(
          `Banned placeholder "${banned}" found in ${target.label}.`
        );
      }
    }
    const bracketMatch = PLACEHOLDER_BRACKET_REGEX.exec(target.value);
    if (bracketMatch) {
      violations.push(
        `Bracket placeholder "${bracketMatch[0]}" found in ${target.label}.`
      );
    }
  }

  // Rule 2: Reference leak checks (when mode === 'adapt_reference' and referenceReel present)
  if (mode === 'adapt_reference' && referenceReel) {
    const rawHandle =
      typeof referenceReel.creatorHandle === 'string'
        ? referenceReel.creatorHandle.trim().replace(/^@+/, '')
        : '';

    if (rawHandle) {
      const escapedHandle = escapeRegExp(rawHandle);
      const handleWithAtRegex = new RegExp(
        `(^|[^a-z0-9._])@${escapedHandle}(?=$|[^a-z0-9._])`,
        'i'
      );
      const handleBareRegex =
        rawHandle.length >= 3
          ? new RegExp(
              `(^|[^a-z0-9._])${escapedHandle}(?=$|[^a-z0-9._])`,
              'i'
            )
          : null;

      const handleCheckTargets: Array<{ label: string; value: string }> = [
        { label: 'title', value: title },
        { label: 'activeOnScreenHook', value: activeOnScreenHook },
        { label: 'socialCaption', value: socialCaption },
        ...parsedBeats.map((b) => ({
          label: `beat[${b.index}].spokenText`,
          value: b.spokenText,
        })),
      ];

      for (const target of handleCheckTargets) {
        if (!target.value) continue;
        if (
          handleWithAtRegex.test(target.value) ||
          (handleBareRegex && handleBareRegex.test(target.value))
        ) {
          violations.push(
            `Reference handle "@${rawHandle}" leaked into ${target.label}.`
          );
        }
      }
    }

    const refCaption =
      typeof referenceReel.caption === 'string'
        ? referenceReel.caption.trim()
        : '';
    const refTitle =
      typeof referenceReel.title === 'string' ? referenceReel.title.trim() : '';
    const subjectAnswer = extractAnswerString(answers, 'subject');

    if (
      refCaption &&
      subjectAnswer &&
      isDifferentTopicFromReference(subjectAnswer, `${refCaption} ${refTitle}`)
    ) {
      const refTokenSet = new Set(extractContentTokens(refCaption));
      if (refTokenSet.size >= 5) {
        const captionTokens = extractContentTokens(socialCaption);
        if (captionTokens.length >= 4) {
          const copiedCaptionCount = captionTokens.filter((t) =>
            refTokenSet.has(t)
          ).length;
          const captionOverlap = copiedCaptionCount / captionTokens.length;
          if (captionOverlap > 0.4) {
            violations.push(
              `socialCaption copies ${Math.round(captionOverlap * 100)}% of tokens from referenceReel.caption instead of using the user's subject.`
            );
          }
        }

        const allSpokenText = parsedBeats.map((b) => b.spokenText).join(' ');
        const spokenTokens = extractContentTokens(allSpokenText);
        if (spokenTokens.length >= 6) {
          const copiedSpokenCount = spokenTokens.filter((t) =>
            refTokenSet.has(t)
          ).length;
          const spokenOverlap = copiedSpokenCount / spokenTokens.length;
          if (spokenOverlap > 0.4) {
            violations.push(
              `spokenText copies ${Math.round(spokenOverlap * 100)}% of tokens from referenceReel.caption instead of using the user's subject.`
            );
          }
        }
      }
    }
  }

  // Rule 3: Taboo words from active Creator DNA
  if (tabooWords.length > 0) {
    const tabooCheckTargets: Array<{ label: string; value: string }> = [
      { label: 'title', value: title },
      { label: 'activeOnScreenHook', value: activeOnScreenHook },
      { label: 'socialCaption', value: socialCaption },
      ...parsedBeats.map((b) => ({
        label: `beat[${b.index}].spokenText`,
        value: b.spokenText,
      })),
    ];

    for (const target of tabooCheckTargets) {
      if (!target.value) continue;
      const hits = scanTextForTabooWords(target.value, tabooWords);
      if (hits.length > 0) {
        violations.push(
          `Taboo phrase violation in ${target.label}: ${hits.join(', ')}.`
        );
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

async function defaultLookupReferenceSignals(params: {
  userId: string;
  profileId: string;
  referenceReel: BriefReferenceReelInput;
}): Promise<CachedReferenceSignals> {
  const { userId, profileId, referenceReel } = params;
  const shortcode = extractShortcodeFromReference(referenceReel);

  let caption = cleanText(referenceReel.caption || '', 2200);
  let transcript = cleanText(referenceReel.transcript || '', 3000);
  let aiBreakdown = normalizeReelAiBreakdown(referenceReel.aiBreakdown);
  let viralPatternMechanics: Record<string, unknown> | null = null;
  let durationSec =
    typeof referenceReel.durationSec === 'number' &&
    Number.isFinite(referenceReel.durationSec) &&
    referenceReel.durationSec > 0
      ? Math.round(referenceReel.durationSec)
      : null;
  let views =
    typeof referenceReel.views === 'number' && Number.isFinite(referenceReel.views)
      ? Math.round(referenceReel.views)
      : null;
  let likes =
    typeof referenceReel.likes === 'number' && Number.isFinite(referenceReel.likes)
      ? Math.round(referenceReel.likes)
      : null;
  let comments =
    typeof referenceReel.comments === 'number' && Number.isFinite(referenceReel.comments)
      ? Math.round(referenceReel.comments)
      : null;
  let outlierMultiplier =
    typeof referenceReel.outlierMultiplier === 'number' &&
    Number.isFinite(referenceReel.outlierMultiplier)
      ? Number(referenceReel.outlierMultiplier)
      : null;
  let creatorHandle = cleanText(referenceReel.creatorHandle || '', 80).replace(/^@+/, '');
  let title = cleanText(referenceReel.title || '', 220);

  const supabase = getBriefSupabaseAdminClient();
  const cleanUrl = cleanText(referenceReel.url || '', 600);

  if (supabase && (shortcode || cleanUrl)) {
    try {
      const queries: Array<Promise<unknown>> = [];

      if (shortcode) {
        queries.push(
          Promise.resolve(
            supabase
              .from('viral_patterns')
              .select('*')
              .eq('source_shortcode', shortcode)
              .eq('is_active', true)
              .or(`scope.eq.global,and(scope.eq.personal,user_id.eq.${userId})`)
              .limit(1)
              .maybeSingle()
          ).catch(() => ({ data: null }))
        );
        queries.push(
          Promise.resolve(
            supabase
              .from('niche_learning_items')
              .select('*')
              .eq('user_id', userId)
              .eq('profile_id', profileId)
              .eq('source_shortcode', shortcode)
              .eq('status', 'completed')
              .limit(1)
              .maybeSingle()
          ).catch(() => ({ data: null }))
        );
        queries.push(
          Promise.resolve(
            supabase
              .from('global_reels')
              .select('*')
              .eq('shortcode', shortcode)
              .limit(1)
              .maybeSingle()
          ).catch(() => ({ data: null }))
        );
      } else if (cleanUrl) {
        queries.push(
          Promise.resolve(
            supabase
              .from('viral_patterns')
              .select('*')
              .eq('source_url', cleanUrl)
              .eq('is_active', true)
              .or(`scope.eq.global,and(scope.eq.personal,user_id.eq.${userId})`)
              .limit(1)
              .maybeSingle()
          ).catch(() => ({ data: null }))
        );
        queries.push(Promise.resolve({ data: null }));
        queries.push(
          Promise.resolve(
            supabase
              .from('global_reels')
              .select('*')
              .eq('permalink', cleanUrl)
              .limit(1)
              .maybeSingle()
          ).catch(() => ({ data: null }))
        );
      }

      const [vpRes, nliRes, grRes] = (await Promise.all(queries)) as Array<{
        data?: Record<string, unknown> | null;
      }>;

      const vp = asRecord(vpRes?.data);
      if (vp) {
        viralPatternMechanics = vp;
        if (!caption && typeof vp.raw_caption === 'string') {
          caption = cleanText(vp.raw_caption, 2200);
        }
        if (!transcript && typeof vp.raw_transcript === 'string') {
          transcript = cleanText(vp.raw_transcript, 3000);
        }
        if (durationSec === null && typeof vp.duration_sec === 'number') {
          durationSec = Math.round(vp.duration_sec);
        }
        if (views === null && typeof vp.views === 'number') {
          views = Math.round(vp.views);
        }
        if (outlierMultiplier === null && typeof vp.outlier_score === 'number') {
          outlierMultiplier = Number(vp.outlier_score);
        }
        if (!creatorHandle && typeof vp.creator_handle === 'string') {
          creatorHandle = cleanText(vp.creator_handle, 80).replace(/^@+/, '');
        }
      }

      const nli = asRecord(nliRes?.data);
      if (nli) {
        if (!viralPatternMechanics && asRecord(nli.mechanics_json)) {
          viralPatternMechanics = asRecord(nli.mechanics_json);
        }
        if (!caption && typeof nli.raw_caption === 'string') {
          caption = cleanText(nli.raw_caption, 2200);
        }
        if (!transcript && typeof nli.raw_transcript === 'string') {
          transcript = cleanText(nli.raw_transcript, 3000);
        }
        if (durationSec === null && typeof nli.duration_sec === 'number') {
          durationSec = Math.round(nli.duration_sec);
        }
      }

      const gr = asRecord(grRes?.data);
      if (gr) {
        if (!caption && typeof gr.caption === 'string') {
          caption = cleanText(gr.caption, 2200);
        }
        if (!transcript && typeof gr.transcript === 'string') {
          transcript = cleanText(gr.transcript, 3000);
        }
        if (!aiBreakdown && gr.ai_breakdown) {
          aiBreakdown = normalizeReelAiBreakdown(gr.ai_breakdown);
        }
        if (!title && typeof gr.title === 'string') {
          title = cleanText(gr.title, 220);
        }
        if (!creatorHandle && typeof gr.creator_handle === 'string') {
          creatorHandle = cleanText(gr.creator_handle, 80).replace(/^@+/, '');
        }
        if (views === null && typeof gr.views === 'number') {
          views = Math.round(gr.views);
        }
        if (likes === null && typeof gr.likes === 'number') {
          likes = Math.round(gr.likes);
        }
        if (comments === null && typeof gr.comments === 'number') {
          comments = Math.round(gr.comments);
        }
        if (outlierMultiplier === null && typeof gr.outlier_score === 'number') {
          outlierMultiplier = Number(gr.outlier_score);
        }
      }
    } catch {
      // Read-only enhancement lookup: never fail the flow if Supabase lookup throws
    }
  }

  const hasDissection = Boolean(
    viralPatternMechanics || aiBreakdown || transcript.length >= 20
  );

  return {
    caption,
    transcript,
    aiBreakdown,
    viralPatternMechanics,
    durationSec,
    views,
    likes,
    comments,
    outlierMultiplier,
    creatorHandle,
    title,
    shortcode,
    hasDissection,
  };
}

async function defaultCallStructuredAi(params: {
  task: 'questions' | 'script-generate';
  prompt: string;
  systemInstruction?: string;
  responseSchema: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<Record<string, unknown>> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: params.task,
    contents: params.prompt,
    ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
    responseSchema: params.responseSchema,
    ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
    skipCreatorContext: true,
    throwOnQuotaOrAuthError: true,
    buildFallback: () => ({}),
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['Expected a JSON object response.'] };
      }
      return { ok: true };
    },
  });

  if (!result.ok || result.usedFallback) {
    throw new Error(
      result.failureReason || 'AI generation returned an invalid response.'
    );
  }
  return result.data;
}

function buildDnaSnapshot(brainCtx: CreatorBrainContext): BriefDnaSnapshot {
  const { dna } = brainCtx;
  return {
    primaryNiche: dna.primaryNiche || 'Creator Content',
    secondaryNiches: dna.secondaryNiches,
    voiceSummary: dna.toneOfVoice || 'Direct, practical, conversational',
    gearSummary: dna.gearFormat || 'Smartphone + natural lighting',
    language: dna.contentOutputLanguage || 'English',
    activeRulesCount: dna.creatorMemoryRules.length + dna.tabooWords.length,
    tabooWordsCount: dna.tabooWords.length,
  };
}

function sanitizeQuestionsList(
  rawQuestions: unknown,
  tabooWords: string[]
): BriefInterviewQuestion[] {
  const list = Array.isArray(rawQuestions) ? rawQuestions : [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of list) {
    const rec = asRecord(item);
    if (rec && typeof rec.id === 'string') {
      byId.set(rec.id.trim(), rec);
    }
  }

  const scrub = (s: unknown, fallback: string, maxLen = 220): string => {
    const base = cleanText(s, maxLen) || fallback;
    return tabooWords.length > 0
      ? sanitizeTabooWordsDeterministic(base, tabooWords).text
      : base;
  };

  const scrubChips = (rawChips: unknown, defaults: string[], min = 3, max = 4): string[] => {
    const arr = Array.isArray(rawChips) ? rawChips : [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const c of arr) {
      const cleaned = scrub(c, '', 140);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= max) break;
    }
    for (const d of defaults) {
      if (out.length >= min) break;
      const cleaned = scrub(d, '', 140);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
    return out.slice(0, max);
  };

  const subjectRec = byId.get('subject');
  const goalRec = byId.get('video_goal');
  const proofRec = byId.get('personal_proof');
  const hookRec = byId.get('hook_angle');
  const styleRec = byId.get('shoot_style');

  return [
    {
      id: 'subject',
      label: scrub(subjectRec?.label, 'Exact Subject / Takeaway', 80),
      prompt: scrub(
        subjectRec?.prompt,
        'What specific problem, mistake, or insight is this video centered on?'
      ),
      helperText: scrub(
        subjectRec?.helperText,
        'Pick one of these DNA-matched ideas or type your exact topic.',
        180
      ),
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: scrubChips(
        subjectRec?.quickOptions,
        [
          'The #1 beginner mistake slowing down results',
          'Step-by-step breakdown of my exact workflow',
          'Before vs. after side-by-side comparison',
        ],
        3,
        4
      ),
      placeholder: 'Type your exact topic or click a chip above...',
    },
    {
      id: 'video_goal',
      label: scrub(goalRec?.label, 'Video Objective', 80),
      prompt: scrub(
        goalRec?.prompt,
        'What should this Reel accomplish for your channel right now?'
      ),
      required: false,
      selectionMode: 'single',
      quickOptions: [...VIDEO_GOAL_OPTIONS],
    },
    {
      id: 'personal_proof',
      label: scrub(proofRec?.label, 'Your Proof / Angle', 80),
      prompt: scrub(
        proofRec?.prompt,
        'What real example, client pattern, or hands-on proof anchors this point?'
      ),
      helperText: scrub(
        proofRec?.helperText,
        'Optional — adds credibility so the script sounds distinctly like you.',
        180
      ),
      required: false,
      selectionMode: 'text_with_chips',
      quickOptions: scrubChips(
        proofRec?.quickOptions,
        [
          'A real project/session I completed this week',
          'Side-by-side comparison showing the fix live',
          'Common myth I keep correcting in my audience',
        ],
        3,
        3
      ),
      placeholder: 'Optional real example, test result, or client observation...',
    },
    {
      id: 'hook_angle',
      label: scrub(hookRec?.label, 'Opening Hook Angle', 80),
      prompt: scrub(
        hookRec?.prompt,
        'Which opening angle fits how you want to earn the first 3 seconds?'
      ),
      required: false,
      selectionMode: 'text_with_chips',
      quickOptions: scrubChips(
        hookRec?.quickOptions,
        [
          'Call out the exact costly mistake up front',
          'Show the finished result first, then rewind',
          'Contrast what most people do vs. what actually works',
        ],
        3,
        3
      ),
      placeholder: 'Pick an opening angle or write your own line...',
    },
    {
      id: 'shoot_style',
      label: scrub(styleRec?.label, 'Shoot Format', 80),
      prompt: scrub(
        styleRec?.prompt,
        'How are you filming this on your current setup?'
      ),
      required: false,
      selectionMode: 'single',
      quickOptions: [...SHOOT_STYLE_OPTIONS],
    },
  ];
}

function formatReferenceSignalsBlock(signals: CachedReferenceSignals): string {
  const lines: string[] = ['VERIFIED REFERENCE SIGNALS (ONLY USE REAL FACTS LISTED HERE):'];
  if (signals.creatorHandle) lines.push(`- Reference Handle (NEVER mention in output): @${signals.creatorHandle}`);
  if (signals.title) lines.push(`- Title: ${signals.title}`);
  if (signals.views !== null) lines.push(`- Views: ${signals.views.toLocaleString()}`);
  if (signals.likes !== null) lines.push(`- Likes: ${signals.likes.toLocaleString()}`);
  if (signals.comments !== null) lines.push(`- Comments: ${signals.comments.toLocaleString()}`);
  if (signals.outlierMultiplier !== null) {
    lines.push(`- Outlier Multiplier: ${signals.outlierMultiplier.toFixed(1)}x`);
  }
  if (signals.durationSec !== null) lines.push(`- Duration: ~${signals.durationSec}s`);
  if (signals.caption) lines.push(`- Reference Caption: """${signals.caption}"""`);
  if (signals.transcript) {
    lines.push(`- Reference Spoken Transcript: """${signals.transcript}"""`);
  } else {
    lines.push('- Reference Spoken Transcript: NOT AVAILABLE');
  }
  if (signals.aiBreakdown) {
    lines.push(`- Hook Mechanics: ${signals.aiBreakdown.hookMechanics || '(none)'}`);
    if (signals.aiBreakdown.storyStructure) {
      lines.push(`- Story Structure: ${signals.aiBreakdown.storyStructure}`);
    }
    if (signals.aiBreakdown.whyItOutperformed) {
      lines.push(`- Why It Worked: ${signals.aiBreakdown.whyItOutperformed}`);
    }
    if (signals.aiBreakdown.pacingAndRetentionBeats.length > 0) {
      lines.push(
        `- Retention Beats: ${signals.aiBreakdown.pacingAndRetentionBeats.join(' | ')}`
      );
    }
  } else if (signals.viralPatternMechanics) {
    const vp = signals.viralPatternMechanics;
    if (typeof vp.why_it_worked === 'string' && vp.why_it_worked) {
      lines.push(`- Dissected Why It Worked: ${vp.why_it_worked}`);
    }
    if (typeof vp.hook_type === 'string' && vp.hook_type) {
      lines.push(`- Hook Type: ${vp.hook_type}`);
    }
  } else {
    lines.push(
      '- Cached Visual Dissection: NOT AVAILABLE (analysisDepth MUST be "caption_and_metrics"; DO NOT invent unverified camera angles or visual scenes).'
    );
  }
  return lines.join('\n');
}

export async function generateBriefQuestions(
  params: GenerateBriefQuestionsParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<BriefQuestionsResponse> {
  const userId = cleanText(params.userId, 128);
  const profileId = cleanText(params.profileId, 120);
  if (!userId) throw new Error('Verified userId is required.');
  if (!profileId) throw new Error('profileId is required.');

  const initialIdea = cleanText(params.initialIdea || '', 400);
  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: initialIdea || cleanText(params.referenceReel?.title || '', 120),
        goalHint: initialIdea,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: initialIdea || cleanText(params.referenceReel?.title || '', 120),
        goalHint: initialIdea,
      });

  const dnaSnapshot = buildDnaSnapshot(brainCtx);
  const compiledBrainBlock = compileBrainPromptBlock(brainCtx);

  let refSignals: CachedReferenceSignals | null = null;
  if (params.mode === 'adapt_reference' && params.referenceReel) {
    refSignals = deps.lookupReferenceSignalsFn
      ? await deps.lookupReferenceSignalsFn({
          userId,
          profileId,
          referenceReel: params.referenceReel,
        })
      : await defaultLookupReferenceSignals({
          userId,
          profileId,
          referenceReel: params.referenceReel,
        });
  }

  const refBlock = refSignals ? formatReferenceSignalsBlock(refSignals) : '';
  const isAdaptMode = params.mode === 'adapt_reference';

  const prompt = `You are a sharp Creative Director preparing a 60-second Interactive Creative Brief for a creator before scripting.

${compiledBrainBlock}

MODE: ${isAdaptMode ? 'ADAPT REFERENCE STRUCTURE TO CREATOR DNA' : 'NEW ORIGINAL SCRIPT FROM SCRATCH'}
${initialIdea ? `INITIAL CREATOR IDEA / SEED: "${initialIdea}"` : ''}
${refBlock}

CRITICAL RULES:
1. NEVER ask questions whose answers already exist in ACTIVE CREATOR DNA above (do NOT ask what their niche, tone, camera gear, or language is).
2. Write every question, prompt, and quickOption chip strictly in "${brainCtx.dna.contentOutputLanguage}" and strictly aligned to their niche (${brainCtx.dna.primaryNiche || 'their field'}), Core Offers (${brainCtx.dna.coreOffers || 'their content'}), and Tone (${brainCtx.dna.toneOfVoice || 'direct & human'}).
3. ${
    isAdaptMode
      ? `Analyze ONLY the real available reference signals above (never invent fake visual scenes if transcript/dissection is absent). Build referenceBlueprint capturing WHY the structure worked psychologically and its beat rhythm (4-5 structural labels), WITHOUT naming the reference creator's @handle or copying their niche nouns into the creator's chips.`
      : 'Set referenceBlueprint to null since mode is from_scratch.'
  }
4. Produce EXACTLY 5 sharp brief questions in this exact id order:
   - id: "subject" (required: true, selectionMode: "text_with_chips", 3-4 concrete DNA-grounded topic chips tailored to their niche & offer)
   - id: "video_goal" (required: false, selectionMode: "single", quickOptions MUST be: ${JSON.stringify(VIDEO_GOAL_OPTIONS)})
   - id: "personal_proof" (required: false, selectionMode: "text_with_chips", 3 grounded proof chips realistic for this creator's real workflow)
   - id: "hook_angle" (required: false, selectionMode: "text_with_chips", 3 sharp original hook angle ideas in their voice — ZERO generic AI clichés or fake failure stories)
   - id: "shoot_style" (required: false, selectionMode: "single", quickOptions MUST be: ${JSON.stringify(SHOOT_STYLE_OPTIONS)})
5. ZERO taboo words anywhere in labels, prompts, or chips${
    brainCtx.dna.tabooWords.length > 0
      ? ` (Banned: ${brainCtx.dna.tabooWords.join(', ')})`
      : ''
  }.`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      ...(isAdaptMode
        ? {
            referenceBlueprint: {
              type: Type.OBJECT,
              properties: {
                whyItWorked: { type: Type.STRING },
                hookMechanic: { type: Type.STRING },
                beatRhythm: { type: Type.ARRAY, items: { type: Type.STRING } },
                recommendedDurationSec: { type: Type.INTEGER },
                analysisDepth: { type: Type.STRING },
              },
              required: [
                'whyItWorked',
                'hookMechanic',
                'beatRhythm',
                'recommendedDurationSec',
                'analysisDepth',
              ],
            },
          }
        : {}),
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            label: { type: Type.STRING },
            prompt: { type: Type.STRING },
            helperText: { type: Type.STRING },
            required: { type: Type.BOOLEAN },
            selectionMode: { type: Type.STRING },
            quickOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
            placeholder: { type: Type.STRING },
          },
          required: ['id', 'label', 'prompt', 'required', 'selectionMode', 'quickOptions'],
        },
      },
    },
    required: isAdaptMode ? ['referenceBlueprint', 'questions'] : ['questions'],
  };

  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;
  const aiResult = await callAi({
    task: 'questions',
    prompt,
    responseSchema,
  });

  let referenceBlueprint: BriefReferenceBlueprint | null = null;
  if (isAdaptMode) {
    const rawBp = asRecord(aiResult.referenceBlueprint) || {};
    const rawBeatRhythm = Array.isArray(rawBp.beatRhythm)
      ? rawBp.beatRhythm.map((b) => cleanText(b, 80)).filter(Boolean).slice(0, 5)
      : [];
    const beatRhythm =
      rawBeatRhythm.length >= 4
        ? rawBeatRhythm
        : [
            'Pattern-Interrupt Hook',
            'Stakes & Contrast Setup',
            'Core Proof / Demonstration',
            'Practical Takeaway & Close',
          ];

    referenceBlueprint = {
      whyItWorked:
        cleanText(rawBp.whyItWorked, 360) ||
        'Opens with an immediate contrast claim that sparks curiosity before delivering compact proof.',
      hookMechanic:
        cleanText(rawBp.hookMechanic, 120) || 'Direct contrast opener with curiosity gap',
      beatRhythm,
      recommendedDurationSec: snapToNearestBriefDuration(
        rawBp.recommendedDurationSec ?? refSignals?.durationSec ?? DEFAULT_BRIEF_DURATION_SEC
      ),
      analysisDepth: refSignals?.hasDissection ? 'full_dissection' : 'caption_and_metrics',
    };
  }

  const questions = sanitizeQuestionsList(aiResult.questions, brainCtx.dna.tabooWords);

  return {
    ok: true,
    referenceBlueprint,
    questions,
    dnaSnapshot,
  };
}

function mapShootStyleToFormats(shootStyle?: string): {
  format: AgentScriptFormat;
  productionFormat: ProductionFormat;
} {
  const lower = String(shootStyle || '').toLowerCase();
  if (lower.includes('voiceover')) {
    return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
  }
  if (lower.includes('pov') || lower.includes('walk')) {
    return { format: 'hybrid', productionFormat: 'hybrid' };
  }
  return { format: 'talking_head', productionFormat: 'talking_head' };
}

function normalizeAndPackScriptFromAi(params: {
  rawAi: Record<string, unknown>;
  brainCtx: CreatorBrainContext;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  answers: Record<string, string | string[]>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
}): GeneratedBriefScript {
  const {
    rawAi,
    brainCtx,
    mode,
    referenceReel,
    referenceBlueprint,
    answers,
    targetDurationSec,
    shootStyle,
    extraDirection,
  } = params;

  const nowIso = new Date().toISOString();
  const scriptId = `script-brief-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const subjectText = extractAnswerString(answers, 'subject');
  const resolvedFormats = mapShootStyleToFormats(shootStyle);

  const title = cleanText(rawAi.title, 120) || subjectText.slice(0, 90);
  const subtitle =
    cleanText(rawAi.subtitle, 160) ||
    `${brainCtx.dna.primaryNiche || 'Creator'} · ${targetDurationSec}s Brief`;
  const episodeGoal = cleanText(rawAi.episodeGoal ?? rawAi.goal, 400);

  const rawSetup = asRecord(rawAi.studioSetup) || {};
  const framingAndLighting = cleanText(
    rawSetup.framingLighting ?? rawSetup.framingAndLighting,
    500
  );
  const bRollNeeded = cleanText(rawSetup.bRollNeeded, 600);

  const activeOnScreenHook = cleanText(rawAi.activeOnScreenHook, 140);
  const rawAlts = Array.isArray(rawAi.hookAlternatives)
    ? rawAi.hookAlternatives
    : Array.isArray(rawAi.textHooks)
      ? rawAi.textHooks
      : [];
  const hookAltStrings: string[] = [];
  const seenHooks = new Set<string>();
  const pushHook = (candidate: unknown) => {
    const cleaned =
      typeof candidate === 'string'
        ? cleanText(candidate, 140)
        : cleanText(asRecord(candidate)?.text, 140);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seenHooks.has(key)) return;
    seenHooks.add(key);
    hookAltStrings.push(cleaned);
  };
  for (const alt of rawAlts) pushHook(alt);

  const textHooks: TextHookOption[] = [];
  const hookPool = activeOnScreenHook
    ? [activeOnScreenHook, ...hookAltStrings.filter((h) => h.toLowerCase() !== activeOnScreenHook.toLowerCase())]
    : hookAltStrings;

  hookPool.slice(0, 4).forEach((text, idx) => {
    const style = VALID_TEXT_HOOK_STYLES[idx % VALID_TEXT_HOOK_STYLES.length];
    textHooks.push({
      id: `${scriptId}-hook-${idx + 1}`,
      style,
      label: idx === 0 ? 'Primary Hook' : `Alternative ${idx}`,
      text,
    });
  });

  const rawBeats = Array.isArray(rawAi.beats)
    ? rawAi.beats
    : Array.isArray(rawAi.timeline)
      ? rawAi.timeline
      : Array.isArray(rawAi.sections)
        ? rawAi.sections
        : [];

  // Normalize contiguous timestamps summing cleanly to targetDurationSec
  const clampedCount = Math.max(1, Math.min(8, rawBeats.length));
  const rawDurations = rawBeats.slice(0, clampedCount).map((item) => {
    const rec = asRecord(item) || {};
    const s = Number(rec.startSec);
    const e = Number(rec.endSec);
    const d = Number(rec.durationSec ?? rec.targetDurationSeconds);
    if (Number.isFinite(d) && d >= 2 && d <= 45) return Math.round(d);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
      return Math.max(2, Math.min(45, Math.round(e - s)));
    }
    return Math.max(3, Math.round(targetDurationSec / clampedCount));
  });

  const rawSum = rawDurations.reduce((acc, v) => acc + v, 0) || targetDurationSec;
  const allocatedDurations = rawDurations.map((d) =>
    Math.max(2, Math.round((d / rawSum) * targetDurationSec))
  );
  if (allocatedDurations.length > 0) {
    const currentTotal = allocatedDurations.reduce((a, b) => a + b, 0);
    const diff = targetDurationSec - currentTotal;
    const lastIdx = allocatedDurations.length - 1;
    allocatedDurations[lastIdx] = Math.max(2, allocatedDurations[lastIdx] + diff);
  }

  let cursor = 0;
  const timeline: TimelineBeat[] = rawBeats.slice(0, clampedCount).map((item, idx) => {
    const rec = asRecord(item) || {};
    const dur = allocatedDurations[idx] ?? Math.max(3, Math.round(targetDurationSec / clampedCount));
    const startSec = cursor;
    const endSec = idx === clampedCount - 1 ? targetDurationSec : cursor + dur;
    cursor = endSec;

    const section = cleanText(rec.label ?? rec.section, 80) || `Beat ${idx + 1}`;
    const spokenScript = cleanText(
      rec.spokenText ?? rec.spokenScript ?? rec.spoken_line,
      1500
    );
    const deliveryNote = cleanText(rec.deliveryNote ?? rec.delivery_note, 320);
    const visualCue = cleanText(
      rec.visualDirection ?? rec.visualCue ?? rec.visual_cue,
      400
    );
    const audioOrCutCue = cleanText(rec.audioOrCutCue, 240);
    const beatOnScreenText =
      idx === 0
        ? activeOnScreenHook || cleanText(rec.onScreenText, 120)
        : cleanText(rec.onScreenText, 120);

    return {
      id: `${scriptId}-beat-${idx + 1}`,
      timeSegment: formatTimeSegment(startSec, endSec),
      section,
      visualCue,
      onScreenText: beatOnScreenText,
      spokenScript,
      targetDurationSeconds: Math.max(1, endSec - startSec),
      deliveryNote,
      audioOrCutCue,
    };
  });

  const sections: ScriptSectionItem[] = timeline.map((beat) => ({
    label: beat.section,
    timecode: beat.timeSegment,
    spoken_line: beat.spokenScript,
    visual_cue: beat.visualCue,
    delivery_note: beat.deliveryNote,
  }));

  const fullSpokenScript = timeline
    .map((b) => b.spokenScript)
    .filter(Boolean)
    .join(' ')
    .trim();

  const socialCaption = cleanMultilineText(
    rawAi.socialCaption ?? rawAi.caption,
    2400
  );

  const audioDirection =
    cleanText(rawAi.audioDirection, 400) ||
    timeline
      .map((b) => b.audioOrCutCue)
      .filter(Boolean)
      .slice(0, 4)
      .join(' · ');

  const creativeBrief: ScriptCreativeBrief = {
    mode,
    referenceReel:
      mode === 'adapt_reference' && referenceReel
        ? {
            ...(referenceReel.id ? { id: referenceReel.id } : {}),
            ...(referenceReel.shortcode ? { shortcode: referenceReel.shortcode } : {}),
            ...(referenceReel.creatorHandle
              ? { creatorHandle: referenceReel.creatorHandle }
              : {}),
            ...(typeof referenceReel.views === 'number'
              ? { views: referenceReel.views }
              : {}),
            ...(typeof referenceReel.outlierMultiplier === 'number'
              ? { outlierMultiplier: referenceReel.outlierMultiplier }
              : {}),
            ...(referenceReel.url ? { url: referenceReel.url } : {}),
          }
        : null,
    referenceBlueprint: referenceBlueprint || null,
    answers,
    targetDurationSec,
    ...(shootStyle ? { shootStyle } : {}),
    ...(extraDirection ? { extraDirection } : {}),
    generatedAt: nowIso,
  };

  return {
    id: scriptId,
    dayNumber: 1,
    seriesTotal: 30,
    title,
    subtitle,
    category: brainCtx.dna.primaryNiche || 'Reel Script',
    targetLength: `~${targetDurationSec} seconds`,
    targetDurationSeconds: targetDurationSec,
    targetLengthSec: targetDurationSec,
    goal: episodeGoal,
    episodeGoal,
    format: resolvedFormats.format,
    productionFormat: resolvedFormats.productionFormat,
    full_spoken_script: fullSpokenScript,
    sections,
    audioDirection,
    studioSetup: {
      framingAndLighting,
      bRollNeeded,
    },
    timeline,
    textHooks,
    activeOnScreenHook: activeOnScreenHook || textHooks[0]?.text || '',
    hookAlternatives: hookAltStrings.slice(0, 3),
    caption: socialCaption,
    socialCaption,
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
    creativeBrief,
  };
}

export async function generateScriptFromBrief(
  params: GenerateScriptFromBriefParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<GenerateScriptFromBriefResult> {
  const userId = cleanText(params.userId, 128);
  const profileId = cleanText(params.profileId, 120);
  if (!userId) throw new Error('Verified userId is required.');
  if (!profileId) throw new Error('profileId is required.');

  const subject = extractAnswerString(params.answers, 'subject');
  if (!subject) throw new Error('answers.subject is required.');

  const targetDurationSec =
    normalizeBriefDurationSec(params.targetDurationSec) ?? DEFAULT_BRIEF_DURATION_SEC;
  const [minWords, maxWords] = BRIEF_WORD_BUDGETS[targetDurationSec];
  const shootStyle =
    cleanText(
      params.shootStyle || extractAnswerString(params.answers, 'shoot_style'),
      120
    ) || 'Talking Head + B-Roll';
  const extraDirection = cleanText(params.extraDirection || '', 600);
  const videoGoal = extractAnswerString(params.answers, 'video_goal');
  const personalProof = extractAnswerString(params.answers, 'personal_proof');
  const hookAngle = extractAnswerString(params.answers, 'hook_angle');

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: subject,
        goalHint: videoGoal || subject,
        formatHint: shootStyle,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: subject,
        goalHint: videoGoal || subject,
        formatHint: shootStyle,
      });

  const compiledBrainBlock = compileBrainPromptBlock(brainCtx);
  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  const refBlueprintBlock =
    params.mode === 'adapt_reference' && params.referenceBlueprint
      ? [
          'STRUCTURAL PACING BLUEPRINT TO BORROW (STRUCTURE ONLY — NEVER COPY TOPIC, HANDLE, OR CAPTION):',
          `- Why Structure Worked: ${params.referenceBlueprint.whyItWorked}`,
          `- Hook Mechanic: ${params.referenceBlueprint.hookMechanic}`,
          `- Beat Rhythm: ${params.referenceBlueprint.beatRhythm.join(' -> ')}`,
          params.referenceReel?.creatorHandle
            ? `- FORBIDDEN LEAK TOKEN: Never write "@${params.referenceReel.creatorHandle.replace(/^@+/, '')}" or "${params.referenceReel.creatorHandle.replace(/^@+/, '')}" anywhere in title, hooks, spoken beats, or caption.`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';

  const basePrompt = `You are a sharp Short-Form Scriptwriter drafting an original, shoot-ready ${targetDurationSec}-second script tailored strictly to this creator's DNA and Creative Brief answers.

${compiledBrainBlock}

CREATIVE BRIEF ANSWERS (NON-NEGOTIABLE SOURCE TRUTH — BUILD AROUND THESE EXACTLY):
- Subject / Core Takeaway: ${subject}
- Video Goal: ${videoGoal || 'Position / Show Expertise'}
- Personal Proof / Real Example: ${personalProof || '(grounded in the creator’s actual workflow without fabricating fake stats)'}
- Hook Angle: ${hookAngle || '(create a sharp, natural opening line matching their Tone of Voice)'}
- Shoot Style: ${shootStyle}
- Target Duration: ${targetDurationSec} seconds
${extraDirection ? `- Extra Direction from Creator: ${extraDirection}` : ''}

${refBlueprintBlock}

STRICT WRITING, PACING & COMPLETENESS RULES:
1. Spoken word budget: calibrate total spoken words across ALL beats combined to ${minWords}–${maxWords} words (~2.4 words/sec for ${targetDurationSec}s).
2. Beats: output 4 to 6 tightly paced sequential beats (each 3–10 seconds for <=60s or 8–18s for 90s; keep each beat concise <=24 spoken words when duration <=60s) with integer startSec and endSec starting at 0 and summing cleanly to ${targetDurationSec}.
3. Natural human voice: write word-for-word spokenText strictly in "${brainCtx.dna.contentOutputLanguage}" matching "${brainCtx.dna.toneOfVoice || 'direct conversational clarity'}". ZERO corporate/AI clichés ("In today's fast-paced world", "Let's dive in", "Game-changer", "Unlock", "Secret sauce").
4. ZERO PLACEHOLDERS OR STUBS: Never write "[insert ...]", "[your ...]", "Rewrite your opening hook", "Core points from reference", "Tight 2-second cuts with crisp visual proof", "Save this breakdown for your next shoot", "Inspired by @", or duplicate episodeGoal verbatim inside any beat's spokenText.
5. Every single beat MUST include concrete non-empty:
   - label (e.g. "Visual Hook", "Tension Setup", "Proof Beat", "Payoff & CTA")
   - spokenText (exact spoken lines)
   - deliveryNote (pacing, pause, vocal emphasis, or eye-line cue)
   - visualDirection (concrete shootable shot using ONLY saved gear: "${brainCtx.dna.gearFormat || 'smartphone + natural light'}")
   - audioOrCutCue (explicit SFX / edit transition trigger like "Crisp whoosh on punch-in cut" or "Subtle bass riser into step 1")
   - onScreenText (2–6 crisp uppercase words)
6. studioSetup:
   - framingLighting: specific framing and lighting setup matching "${brainCtx.dna.gearFormat || 'creator owned setup'}" (NEVER "Tight 2-second cuts with crisp visual proof").
   - bRollNeeded: list 3 to 5 specific shootable B-roll shots supporting the subject (NEVER paste an Instagram URL or "Reference cut rhythm from @").
7. activeOnScreenHook + 3 distinct hookAlternatives (original, mobile-readable, zero banned words).
8. socialCaption: paste-ready Instagram/Reels caption in "${brainCtx.dna.contentOutputLanguage}" matching their voice & core offer, with clean takeaway bullets + CTA + 3-5 relevant hashtags (NEVER "Inspired by @" or copied reference caption text).
${
    brainCtx.dna.tabooWords.length > 0
      ? `9. TABOO WORDS (STRICTLY FORBIDDEN ANYWHERE): ${brainCtx.dna.tabooWords.join(', ')}`
      : ''
  }`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      subtitle: { type: Type.STRING },
      episodeGoal: { type: Type.STRING },
      audioDirection: { type: Type.STRING },
      studioSetup: {
        type: Type.OBJECT,
        properties: {
          framingLighting: { type: Type.STRING },
          bRollNeeded: { type: Type.STRING },
        },
        required: ['framingLighting', 'bRollNeeded'],
      },
      activeOnScreenHook: { type: Type.STRING },
      hookAlternatives: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      beats: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: { type: Type.STRING },
            startSec: { type: Type.INTEGER },
            endSec: { type: Type.INTEGER },
            spokenText: { type: Type.STRING },
            deliveryNote: { type: Type.STRING },
            visualDirection: { type: Type.STRING },
            audioOrCutCue: { type: Type.STRING },
            onScreenText: { type: Type.STRING },
          },
          required: [
            'label',
            'startSec',
            'endSec',
            'spokenText',
            'deliveryNote',
            'visualDirection',
            'audioOrCutCue',
            'onScreenText',
          ],
        },
      },
      socialCaption: { type: Type.STRING },
    },
    required: [
      'title',
      'episodeGoal',
      'studioSetup',
      'activeOnScreenHook',
      'hookAlternatives',
      'beats',
      'socialCaption',
    ],
  };

  const rawAttempt1 = await callAi({
    task: 'script-generate',
    prompt: basePrompt,
    responseSchema,
    maxOutputTokens: 8192,
  });

  let candidateScript = normalizeAndPackScriptFromAi({
    rawAi: rawAttempt1,
    brainCtx,
    mode: params.mode,
    referenceReel: params.referenceReel,
    referenceBlueprint: params.referenceBlueprint,
    answers: params.answers,
    targetDurationSec,
    shootStyle,
    extraDirection,
  });

  let validation = validateGeneratedScriptOutput({
    script: candidateScript as unknown as Record<string, unknown>,
    mode: params.mode,
    referenceReel: params.referenceReel,
    answers: params.answers,
    tabooWords: brainCtx.dna.tabooWords,
  });

  let retriedForValidation = false;

  if (!validation.valid) {
    retriedForValidation = true;
    const correctivePrompt = `${basePrompt}

CRITICAL CORRECTIVE RETRY — YOUR PREVIOUS DRAFT FAILED VALIDATION FOR THESE EXACT VIOLATIONS:
${validation.violations.map((v, i) => `${i + 1}. ${v}`).join('\n')}

PREVIOUS DRAFT (FIX EVERY SINGLE VIOLATION LISTED ABOVE):
${JSON.stringify({
  title: candidateScript.title,
  episodeGoal: candidateScript.goal,
  studioSetup: candidateScript.studioSetup,
  activeOnScreenHook: candidateScript.activeOnScreenHook,
  hookAlternatives: candidateScript.hookAlternatives,
  beats: candidateScript.timeline.map((b) => ({
    label: b.section,
    spokenText: b.spokenScript,
    deliveryNote: b.deliveryNote,
    visualDirection: b.visualCue,
    audioOrCutCue: b.audioOrCutCue,
  })),
  socialCaption: candidateScript.caption,
})}`;

    const rawAttempt2 = await callAi({
      task: 'script-generate',
      prompt: correctivePrompt,
      responseSchema,
      maxOutputTokens: 8192,
    });

    candidateScript = normalizeAndPackScriptFromAi({
      rawAi: rawAttempt2,
      brainCtx,
      mode: params.mode,
      referenceReel: params.referenceReel,
      referenceBlueprint: params.referenceBlueprint,
      answers: params.answers,
      targetDurationSec,
      shootStyle,
      extraDirection,
    });

    validation = validateGeneratedScriptOutput({
      script: candidateScript as unknown as Record<string, unknown>,
      mode: params.mode,
      referenceReel: params.referenceReel,
      answers: params.answers,
      tabooWords: brainCtx.dna.tabooWords,
    });

    if (!validation.valid) {
      const err = new Error(
        `Generated script failed validation after corrective retry: ${validation.violations.join('; ')}`
      ) as Error & { violations?: string[]; statusCode?: number };
      err.violations = validation.violations;
      err.statusCode = 502;
      throw err;
    }
  }

  return {
    script: candidateScript,
    validationPassed: true,
    retriedForValidation,
  };
}
