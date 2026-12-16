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
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  HookSelectionMode,
  ReferenceAnalysisDepth,
  ReferenceBeatSkeletonItem,
  ReferenceVideoBlueprint,
  ScriptBriefMode,
  ScriptCreativeBrief,
  SelectedHookBankItem,
} from '../src/types/scriptBrief.ts';

export const ALLOWED_BRIEF_DURATIONS = [20, 35, 45, 60, 90] as const;
export const DEFAULT_BRIEF_DURATION_SEC: BriefDurationSec = 35;
export const MAX_DYNAMIC_QUESTIONS = 3;
const MAX_AVOID_RECENT_ANGLES = 35;
const MAX_VIDEO_INLINE_BYTES = 12 * 1024 * 1024;
const BLUEPRINT_CACHE_MAX = 80;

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
  videoUrl?: string;
  thumbnailUrl?: string;
  hasDissection: boolean;
}

export interface GenerateBriefQuestionsParams {
  userId: string;
  profileId: string;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  initialIdea?: string;
  avoidRecentAngles?: string[];
  existingBlueprint?: BriefReferenceBlueprint | null;
  refreshSparksOnly?: boolean;
}

export interface GenerateScriptFromBriefParams {
  userId: string;
  profileId: string;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  answers: Record<string, string | string[]>;
  hookSelectionMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
}

export interface ResolvedHookSelection {
  mode: HookSelectionMode;
  selectedHookText: string;
  selectedHookCategory?: string;
  promptInstruction: string;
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

export interface StructuredAiMediaPart {
  inlineData: {
    mimeType: string;
    data: string;
  };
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
  fetchReferenceMediaFn?: (videoUrl: string) => Promise<StructuredAiMediaPart | null>;
  callStructuredAiFn?: (params: {
    task: 'questions' | 'script-generate' | 'video-analyze';
    prompt: string;
    systemInstruction?: string;
    mediaParts?: StructuredAiMediaPart[];
    responseSchema: Record<string, unknown>;
    maxOutputTokens?: number;
  }) => Promise<Record<string, unknown>>;
}

const blueprintSessionCache = new Map<string, ReferenceVideoBlueprint>();

function getCachedBlueprint(key: string): ReferenceVideoBlueprint | null {
  const hit = blueprintSessionCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  blueprintSessionCache.delete(key);
  blueprintSessionCache.set(key, hit);
  return hit;
}

function setCachedBlueprint(key: string, blueprint: ReferenceVideoBlueprint): void {
  if (!key) return;
  if (blueprintSessionCache.has(key)) {
    blueprintSessionCache.delete(key);
  }
  blueprintSessionCache.set(key, blueprint);
  while (blueprintSessionCache.size > BLUEPRINT_CACHE_MAX) {
    const oldest = blueprintSessionCache.keys().next().value;
    if (!oldest) break;
    blueprintSessionCache.delete(oldest);
  }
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
  let transcript = cleanText(referenceReel.transcript || '', 4500);
  let aiBreakdown = normalizeReelAiBreakdown(referenceReel.aiBreakdown);
  let viralPatternMechanics: Record<string, unknown> | null = null;
  let videoUrl = cleanText(referenceReel.videoUrl || '', 1200);
  let thumbnailUrl = cleanText(referenceReel.thumbnailUrl || '', 1200);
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
          transcript = cleanText(vp.raw_transcript, 4500);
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
          transcript = cleanText(nli.raw_transcript, 4500);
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
          transcript = cleanText(gr.transcript, 4500);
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
        if (!videoUrl && typeof gr.video_r2_url === 'string') {
          videoUrl = cleanText(gr.video_r2_url, 1200);
        }
        if (!thumbnailUrl && typeof gr.thumb_r2_url === 'string') {
          thumbnailUrl = cleanText(gr.thumb_r2_url, 1200);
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
    videoUrl: videoUrl || undefined,
    thumbnailUrl: thumbnailUrl || undefined,
    hasDissection,
  };
}

function isTrustedR2MediaUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith('.r2.dev') || host.endsWith('.r2.cloudflarestorage.com')) {
      return true;
    }
    const configuredR2 = String(process.env.R2_PUBLIC_URL || '').trim();
    if (configuredR2) {
      try {
        const r2Host = new URL(configuredR2).hostname.toLowerCase();
        if (r2Host && host === r2Host) return true;
      } catch {
        // ignore invalid env
      }
    }
    return false;
  } catch {
    return false;
  }
}

async function defaultFetchReferenceMedia(
  videoUrl: string
): Promise<StructuredAiMediaPart | null> {
  if (!isTrustedR2MediaUrl(videoUrl)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const resp = await fetch(videoUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const contentLength = Number(resp.headers.get('content-length') || 0);
    if (contentLength > MAX_VIDEO_INLINE_BYTES) return null;
    const rawMime = String(resp.headers.get('content-type') || 'video/mp4')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!rawMime.startsWith('video/') && !rawMime.startsWith('audio/')) {
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_VIDEO_INLINE_BYTES) {
      return null;
    }
    return {
      inlineData: {
        mimeType: rawMime || 'video/mp4',
        data: buf.toString('base64'),
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function defaultCallStructuredAi(params: {
  task: 'questions' | 'script-generate' | 'video-analyze';
  prompt: string;
  systemInstruction?: string;
  mediaParts?: StructuredAiMediaPart[];
  responseSchema: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<Record<string, unknown>> {
  const hasMedia = Array.isArray(params.mediaParts) && params.mediaParts.length > 0;
  // Critical Gemini multimodal rule: place video/audio media parts BEFORE the text prompt
  const contents = hasMedia
    ? [
        {
          role: 'user' as const,
          parts: [...(params.mediaParts || []), { text: params.prompt }],
        },
      ]
    : params.prompt;

  const result = await safeStructuredCall<Record<string, unknown>>({
    task: hasMedia ? 'video-analyze' : params.task,
    contents,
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

function normalizeAngleFingerprint(angle: string): string {
  return String(angle || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeAvoidRecentAngles(raw?: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = cleanText(item, 140);
    if (!clean || clean.length < 4) continue;
    const fp = normalizeAngleFingerprint(clean);
    if (!fp || seen.has(fp)) continue;
    seen.add(fp);
    out.push(clean);
    if (out.length >= MAX_AVOID_RECENT_ANGLES) break;
  }
  return out;
}

function cleanStringList(raw: unknown, maxItems: number, maxItemLen = 140): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const c = cleanText(item, maxItemLen);
    if (!c) continue;
    const key = c.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function resolveHonestAnalysisDepth(
  signals?: Partial<CachedReferenceSignals> | null,
  hasAttachedVideoMedia = false,
  rawDepth?: unknown
): ReferenceAnalysisDepth {
  if (hasAttachedVideoMedia) return 'full_multimodal';
  if (signals?.aiBreakdown || signals?.viralPatternMechanics) {
    return 'full_multimodal';
  }
  if (signals?.transcript && signals.transcript.trim().length >= 20) {
    return 'transcript_only';
  }
  if (signals) {
    return 'metadata_only';
  }
  const depthStr = String(rawDepth || '').trim().toLowerCase();
  if (depthStr === 'full_multimodal' || depthStr === 'full_dissection') {
    return 'full_multimodal';
  }
  if (depthStr === 'transcript_only') return 'transcript_only';
  return 'metadata_only';
}

/**
 * Pure deterministic normalizer & validator for `ReferenceVideoBlueprint`.
 * Handles `full_multimodal`, `transcript_only`, and `metadata_only` cleanly
 * without crashing or dropping beat skeleton, visual grammar, storytelling, or CTA fields.
 */
export function normalizeReferenceVideoBlueprint(
  raw: unknown,
  options?: {
    signals?: Partial<CachedReferenceSignals> | null;
    hasAttachedVideoMedia?: boolean;
  }
): ReferenceVideoBlueprint {
  const rec = asRecord(raw) || {};
  const signals = options?.signals || null;
  const hasMedia = Boolean(options?.hasAttachedVideoMedia);

  const analysisDepth = resolveHonestAnalysisDepth(
    signals,
    hasMedia,
    rec.analysisDepth
  );

  // Honest spokenTranscript handling: never fabricate spoken dialogue when metadata_only
  const verifiedTranscript = cleanText(signals?.transcript || '', 4000);
  const rawSpokenTranscript = cleanText(rec.spokenTranscript, 4000);
  const captionFallback = cleanText(signals?.caption || '', 1200);
  const spokenTranscript =
    verifiedTranscript ||
    (analysisDepth !== 'metadata_only' ? rawSpokenTranscript : '') ||
    (captionFallback ? `[Caption excerpt only — no audio transcript] ${captionFallback}` : '');

  const rawHook = asRecord(rec.hook) || {};
  const hookMechanic =
    cleanText(rawHook.mechanicType ?? rec.hookMechanic, 140) ||
    'Direct contrast opener with curiosity gap';

  const hook = {
    openingLine:
      cleanText(rawHook.openingLine, 260) ||
      (analysisDepth === 'metadata_only'
        ? 'Unavailable (metadata-only analysis — infer opening angle from caption/hook mechanic)'
        : 'Opens with an immediate contrast statement in the first line'),
    visualHook:
      cleanText(rawHook.visualHook, 240) ||
      (analysisDepth === 'full_multimodal'
        ? 'Tight immediate visual focal point establishing stakes in the first 2 seconds'
        : 'Not visually observed (inferred framing rhythm from available text signals)'),
    mechanicType: hookMechanic,
    firstThreeSecondsAction:
      cleanText(rawHook.firstThreeSecondsAction, 240) ||
      (analysisDepth === 'full_multimodal'
        ? 'Delivers core tension immediately with crisp framing shift in first 3 seconds'
        : 'Establishes central hook tension immediately without slow throat-clearing'),
    whyItStopsScroll:
      cleanText(rawHook.whyItStopsScroll ?? rec.whyItWorked, 320) ||
      'Creates immediate pattern interruption and curiosity tension before delivering compact proof.',
  };

  // Normalize beatSkeleton (3..7 beats with clean normalized durationRatio/wordRatio)
  const rawSkeleton = Array.isArray(rec.beatSkeleton) ? rec.beatSkeleton : [];
  const rawBeatRhythm = cleanStringList(rec.beatRhythm, 7, 80);

  const defaultSkeletonTemplates: Array<Omit<ReferenceBeatSkeletonItem, 'index'>> = [
    {
      label: 'Pattern-Interrupt Hook',
      purpose: 'Stop the scroll with immediate contrast or bold claim in first 3 seconds',
      durationRatio: 0.16,
      wordRatio: 0.16,
      emotionalShift: 'Neutral scroll -> sudden curiosity/tension',
    },
    {
      label: 'Stakes & Context Setup',
      purpose: 'Frame why the problem matters and tighten the open loop',
      durationRatio: 0.22,
      wordRatio: 0.22,
      emotionalShift: 'Curiosity -> recognition / relatability',
    },
    {
      label: 'Core Proof / Demonstration',
      purpose: 'Deliver concrete breakdown, demonstration, or story turn',
      durationRatio: 0.42,
      wordRatio: 0.42,
      emotionalShift: 'Tension -> clarity and earned authority',
    },
    {
      label: 'Payoff & CTA Close',
      purpose: 'Land the crisp takeaway and prompt save/comment/action',
      durationRatio: 0.2,
      wordRatio: 0.2,
      emotionalShift: 'Clarity -> decisive momentum',
    },
  ];

  let parsedSkeleton: ReferenceBeatSkeletonItem[] = rawSkeleton
    .slice(0, 7)
    .map((item, idx) => {
      const b = asRecord(item) || {};
      const label =
        cleanText(b.label, 80) ||
        rawBeatRhythm[idx] ||
        defaultSkeletonTemplates[idx % defaultSkeletonTemplates.length].label;
      const purpose =
        cleanText(b.purpose, 240) ||
        defaultSkeletonTemplates[idx % defaultSkeletonTemplates.length].purpose;
      const dRatio = Number(b.durationRatio);
      const wRatio = Number(b.wordRatio);
      const emotionalShift =
        cleanText(b.emotionalShift, 180) ||
        defaultSkeletonTemplates[idx % defaultSkeletonTemplates.length].emotionalShift;
      const requiredCreatorSlot = cleanText(b.requiredCreatorSlot, 160) || undefined;
      return {
        index: idx + 1,
        label,
        purpose,
        durationRatio:
          Number.isFinite(dRatio) && dRatio > 0 && dRatio <= 1 ? dRatio : 0,
        wordRatio:
          Number.isFinite(wRatio) && wRatio > 0 && wRatio <= 1 ? wRatio : 0,
        emotionalShift,
        ...(requiredCreatorSlot ? { requiredCreatorSlot } : {}),
      };
    })
    .filter((b) => Boolean(b.label));

  if (parsedSkeleton.length < 3) {
    if (rawBeatRhythm.length >= 3) {
      const equalRatio = Number((1 / rawBeatRhythm.length).toFixed(2));
      parsedSkeleton = rawBeatRhythm.slice(0, 6).map((label, idx) => ({
        index: idx + 1,
        label,
        purpose:
          defaultSkeletonTemplates[idx % defaultSkeletonTemplates.length].purpose,
        durationRatio: equalRatio,
        wordRatio: equalRatio,
        emotionalShift:
          defaultSkeletonTemplates[idx % defaultSkeletonTemplates.length].emotionalShift,
      }));
    } else {
      parsedSkeleton = defaultSkeletonTemplates.map((t, idx) => ({
        index: idx + 1,
        ...t,
      }));
    }
  }

  // Normalize durationRatio and wordRatio to sum cleanly to 1.0
  const count = parsedSkeleton.length;
  const fallbackEqual = 1 / count;
  const dSum =
    parsedSkeleton.reduce((acc, b) => acc + (b.durationRatio > 0 ? b.durationRatio : fallbackEqual), 0) ||
    1;
  const wSum =
    parsedSkeleton.reduce((acc, b) => acc + (b.wordRatio > 0 ? b.wordRatio : fallbackEqual), 0) ||
    1;
  const beatSkeleton: ReferenceBeatSkeletonItem[] = parsedSkeleton.map((b, idx) => ({
    ...b,
    index: idx + 1,
    durationRatio: Number(
      ((b.durationRatio > 0 ? b.durationRatio : fallbackEqual) / dSum).toFixed(2)
    ),
    wordRatio: Number(
      ((b.wordRatio > 0 ? b.wordRatio : fallbackEqual) / wSum).toFixed(2)
    ),
  }));

  const beatRhythm =
    beatSkeleton.length > 0
      ? beatSkeleton.map((b) => b.label)
      : rawBeatRhythm.length >= 3
        ? rawBeatRhythm
        : defaultSkeletonTemplates.map((t) => t.label);

  const rawStory = asRecord(rec.storytellingAndRetention) || {};
  const storytellingAndRetention = {
    techniques: cleanStringList(rawStory.techniques, 5, 140),
    openLoops: cleanStringList(rawStory.openLoops, 4, 160),
    patternInterrupts: cleanStringList(rawStory.patternInterrupts, 4, 160),
    pacingRhythm:
      cleanText(rawStory.pacingRhythm, 220) ||
      'Tight short-form cadence with crisp beat transitions every 4–7 seconds',
    tonalRegister:
      cleanText(rawStory.tonalRegister, 180) ||
      'Direct, grounded, conversational clarity',
  };
  if (storytellingAndRetention.techniques.length === 0) {
    storytellingAndRetention.techniques = [
      'Front-loaded contrast hook',
      'Compact escalating proof sequence',
    ];
  }

  const rawVisual = asRecord(rec.visualGrammar) || {};
  const visualFallbackSuffix =
    analysisDepth === 'full_multimodal'
      ? ''
      : ' (visuals not directly observed — adapt cleanly to creator gear)';
  const visualGrammar = {
    framingAndBalance:
      cleanText(rawVisual.framingAndBalance, 240) ||
      `Clean subject-centered framing with purposeful B-roll contrast${visualFallbackSuffix}`,
    cutRhythm:
      cleanText(rawVisual.cutRhythm, 220) ||
      `Punchy visual shifts aligned to beat transitions${visualFallbackSuffix}`,
    onScreenTextUsage:
      cleanText(rawVisual.onScreenTextUsage, 220) ||
      'Short high-contrast anchor captions emphasizing key beat phrases',
    lightingAndEnvironment:
      cleanText(rawVisual.lightingAndEnvironment, 220) ||
      `Natural directional lighting in authentic creator workspace${visualFallbackSuffix}`,
    audioSfxMusicCues:
      cleanText(rawVisual.audioSfxMusicCues, 220) ||
      'Crisp vocal presence with subtle transition hits on beat shifts',
  };

  const rawCta = asRecord(rec.cta) || {};
  const cta = {
    type: cleanText(rawCta.type, 100) || 'Value-anchored engagement close',
    wordingPattern:
      cleanText(rawCta.wordingPattern, 220) ||
      'Concise takeaway reinforcement followed by a natural comment or save prompt',
  };

  const whyItWorked =
    cleanText(rec.whyItWorked, 360) ||
    hook.whyItStopsScroll ||
    'Opens with an immediate contrast claim that sparks curiosity before delivering compact proof.';

  return {
    whyItWorked,
    hookMechanic: hook.mechanicType,
    beatRhythm,
    recommendedDurationSec: snapToNearestBriefDuration(
      rec.recommendedDurationSec ?? signals?.durationSec ?? DEFAULT_BRIEF_DURATION_SEC
    ),
    analysisDepth,
    spokenTranscript,
    hook,
    beatSkeleton,
    storytellingAndRetention,
    visualGrammar,
    cta,
  };
}

const CORE_QUESTION_ID_SET = new Set([
  'subject',
  'video_goal',
  'personal_proof',
  'hook_angle',
  'shoot_style',
]);

/**
 * Sanitizes and caps dynamic missing-context questions strictly to 0–3 items.
 * Never pads with filler when 0 extra questions are needed.
 */
export function sanitizeDynamicQuestions(
  rawDynamicQuestions: unknown,
  blueprint: ReferenceVideoBlueprint | null | undefined,
  tabooWords: string[] = []
): BriefDynamicQuestion[] {
  if (!Array.isArray(rawDynamicQuestions) || rawDynamicQuestions.length === 0) {
    return [];
  }

  const scrub = (s: unknown, maxLen = 220): string => {
    const base = cleanText(s, maxLen);
    if (!base) return '';
    return tabooWords.length > 0
      ? sanitizeTabooWordsDeterministic(base, tabooWords).text
      : base;
  };

  const skeleton = blueprint?.beatSkeleton || [];
  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  const out: BriefDynamicQuestion[] = [];

  for (let i = 0; i < rawDynamicQuestions.length; i++) {
    if (out.length >= MAX_DYNAMIC_QUESTIONS) break;
    const rec = asRecord(rawDynamicQuestions[i]);
    if (!rec) continue;

    const questionText = scrub(rec.question ?? rec.prompt, 240);
    if (!questionText || questionText.length < 10) continue;

    const promptKey = normalizeAngleFingerprint(questionText);
    if (!promptKey || seenPrompts.has(promptKey)) continue;

    // Skip anything accidentally duplicating core Q1–Q5
    const rawId = cleanText(rec.id, 60)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (rawId && CORE_QUESTION_ID_SET.has(rawId)) continue;

    const safeId =
      rawId && !seenIds.has(rawId)
        ? rawId
        : `extra_slot_${out.length + 1}`;
    seenIds.add(safeId);
    seenPrompts.add(promptKey);

    const rawIdx = Number(rec.targetBeatIndex);
    const clampedBeatIndex =
      skeleton.length > 0
        ? Math.max(
            1,
            Math.min(
              skeleton.length,
              Number.isFinite(rawIdx) && rawIdx >= 1 ? Math.round(rawIdx) : 1
            )
          )
        : Number.isFinite(rawIdx) && rawIdx >= 1
          ? Math.round(rawIdx)
          : 1;

    const matchedBeat = skeleton[clampedBeatIndex - 1];
    const targetBeatLabel =
      scrub(rec.targetBeatLabel, 80) ||
      matchedBeat?.label ||
      `Beat ${clampedBeatIndex}`;

    const label = scrub(rec.label, 80) || `Context for ${targetBeatLabel}`;
    const whyNeeded =
      scrub(rec.whyNeeded, 220) ||
      `Needed to fill the "${targetBeatLabel}" beat authentically using your real experience.`;

    const rawQuick = Array.isArray(rec.quickOptions) ? rec.quickOptions : [];
    const quickOptions: string[] = [];
    const seenQuick = new Set<string>();
    for (const q of rawQuick) {
      const cleaned = scrub(q, 140);
      if (!cleaned) continue;
      const k = cleaned.toLowerCase();
      if (seenQuick.has(k)) continue;
      seenQuick.add(k);
      quickOptions.push(cleaned);
      if (quickOptions.length >= 3) break;
    }

    const placeholder =
      scrub(rec.placeholder, 140) ||
      'Optional — leave blank and we will adapt this beat cleanly...';

    out.push({
      id: safeId,
      label,
      question: questionText,
      whyNeeded,
      targetBeatIndex: clampedBeatIndex,
      targetBeatLabel,
      quickOptions,
      placeholder,
    });
  }

  return out;
}

function sanitizeQuestionsList(
  rawQuestions: unknown,
  tabooWords: string[],
  avoidRecentAngles: readonly string[] = [],
  dnaHint?: { primaryNiche?: string; gearSummary?: string }
): BriefInterviewQuestion[] {
  const list = Array.isArray(rawQuestions) ? rawQuestions : [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of list) {
    const rec = asRecord(item);
    if (rec && typeof rec.id === 'string') {
      byId.set(rec.id.trim(), rec);
    }
  }

  const avoidFingerprints = new Set(
    avoidRecentAngles.map((a) => normalizeAngleFingerprint(a)).filter(Boolean)
  );

  const scrub = (s: unknown, fallback: string, maxLen = 220): string => {
    const base = cleanText(s, maxLen) || fallback;
    return tabooWords.length > 0
      ? sanitizeTabooWordsDeterministic(base, tabooWords).text
      : base;
  };

  const scrubChips = (
    rawChips: unknown,
    defaults: string[],
    min = 3,
    max = 5,
    enforceAntiRepeat = false
  ): string[] => {
    const arr = Array.isArray(rawChips) ? rawChips : [];
    const out: string[] = [];
    const seen = new Set<string>();
    const skippedDueToRepeat: string[] = [];

    for (const c of arr) {
      const cleaned = scrub(c, '', 140);
      if (!cleaned) continue;
      const key = normalizeAngleFingerprint(cleaned);
      if (!key || seen.has(key)) continue;
      if (enforceAntiRepeat && avoidFingerprints.has(key)) {
        skippedDueToRepeat.push(cleaned);
        continue;
      }
      seen.add(key);
      out.push(cleaned);
      if (out.length >= max) break;
    }

    for (const d of defaults) {
      if (out.length >= min) break;
      const cleaned = scrub(d, '', 140);
      if (!cleaned) continue;
      const key = normalizeAngleFingerprint(cleaned);
      if (!key || seen.has(key)) continue;
      if (enforceAntiRepeat && avoidFingerprints.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }

    // Safety floor: never return empty if user has exhausted all defaults
    for (const fallbackCandidate of [...skippedDueToRepeat, ...defaults]) {
      if (out.length >= min) break;
      const cleaned = scrub(fallbackCandidate, '', 140);
      if (!cleaned) continue;
      const key = normalizeAngleFingerprint(cleaned);
      if (!key || seen.has(key)) continue;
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

  const nicheLabel = cleanText(dnaHint?.primaryNiche || '', 60);
  const proofPlaceholder = nicheLabel
    ? `Optional real ${nicheLabel.toLowerCase()} example, test result, or client moment...`
    : 'Optional real example, test result, or client observation...';

  return [
    {
      id: 'subject',
      label: scrub(subjectRec?.label, 'Exact Subject / Takeaway', 80),
      prompt: scrub(
        subjectRec?.prompt,
        'What specific problem, turning point, or real insight from your experience is this video centered on?'
      ),
      helperText: scrub(
        subjectRec?.helperText,
        'Click an Idea Spark tailored to your Creator DNA or type your own real story/angle.',
        180
      ),
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: scrubChips(
        subjectRec?.quickOptions,
        [
          'A real turning point where changing one habit transformed my output',
          'The popular advice in my niche I actually disagree with — and why',
          'Behind-the-scenes breakdown of a real moment from my recent work',
          'The practical 3-step lesson I wish I knew a year ago',
        ],
        3,
        5,
        true
      ),
      placeholder: 'Type your exact topic, real story, or click an Idea Spark above...',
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
        3,
        false
      ),
      placeholder: scrub(proofRec?.placeholder, proofPlaceholder, 140),
    },
    {
      id: 'hook_angle',
      label: scrub(hookRec?.label, 'Opening Hook Angle', 80),
      prompt: scrub(
        hookRec?.prompt,
        'Pick a DNA-tailored hook angle, open your Hook Bank, or leave blank to mirror the reference video’s opening hook.'
      ),
      helperText: scrub(
        hookRec?.helperText,
        'Optional — leave blank to automatically use the reference video’s opening hook structure.',
        180
      ),
      required: false,
      selectionMode: 'text_with_chips',
      quickOptions: scrubChips(
        hookRec?.quickOptions,
        [
          'Call out the exact costly mistake up front',
          'Show the finished result first, then rewind to how it happened',
          'Contrast what most people obsess over vs. what actually moves the needle',
          'Open mid-moment right before the crucial shift',
        ],
        3,
        5,
        true
      ),
      placeholder: 'Optional custom hook line — or leave blank to use the reference hook...',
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

function formatReferenceSignalsBlock(
  signals: CachedReferenceSignals,
  hasAttachedVideoMedia = false
): string {
  const analysisDepth = resolveHonestAnalysisDepth(signals, hasAttachedVideoMedia);
  const lines: string[] = [
    `VERIFIED REFERENCE SIGNALS (HONEST DEPTH: "${analysisDepth}" — ONLY USE REAL FACTS OBSERVED OR LISTED HERE):`,
  ];
  if (hasAttachedVideoMedia) {
    lines.push(
      '- MULTIMODAL VIDEO ATTACHED: The actual reference video is attached BEFORE this prompt. Inspect the exact spoken words, opening 3 seconds, shot framing, cut rhythm, on-screen text, lighting, audio/SFX cues, and CTA directly from the video!'
    );
  }
  if (signals.creatorHandle) {
    lines.push(`- Reference Handle (NEVER mention in output): @${signals.creatorHandle}`);
  }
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
  } else if (!hasAttachedVideoMedia) {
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
  }
  if (analysisDepth === 'metadata_only') {
    lines.push(
      '- HONEST EXTRACTION GUARDRAIL: Video media and audio transcript are NOT available. Set analysisDepth="metadata_only". DO NOT fabricate fake spoken quotes or pretend you saw camera shots; infer structural beats honestly from the caption, title, and metrics.'
    );
  } else if (analysisDepth === 'transcript_only') {
    lines.push(
      '- HONEST EXTRACTION GUARDRAIL: Transcript is available, video frames are NOT attached. Set analysisDepth="transcript_only". Extract exact verbal hook, beats, loops, and CTA from the transcript without inventing unseen visual camera moves.'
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
  const avoidRecentAngles = sanitizeAvoidRecentAngles(params.avoidRecentAngles);
  const refreshSparksOnly = Boolean(params.refreshSparksOnly);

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
  const isAdaptMode = params.mode === 'adapt_reference';
  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  let refSignals: CachedReferenceSignals | null = null;
  let cachedOrProvidedBlueprint: ReferenceVideoBlueprint | null = null;
  let mediaParts: StructuredAiMediaPart[] = [];
  let blueprintCacheKey = '';

  if (isAdaptMode && params.referenceReel) {
    if (params.existingBlueprint && typeof params.existingBlueprint === 'object') {
      cachedOrProvidedBlueprint = normalizeReferenceVideoBlueprint(params.existingBlueprint);
    }

    if (!refreshSparksOnly || !cachedOrProvidedBlueprint) {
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

      const refIdentity =
        refSignals.shortcode ||
        cleanText(params.referenceReel.url || params.referenceReel.title || '', 140) ||
        crypto.createHash('sha1').update(refSignals.caption || 'ref').digest('hex').slice(0, 12);
      blueprintCacheKey = `${userId}::${profileId}::${refIdentity}`;

      if (!cachedOrProvidedBlueprint) {
        const cacheHit = getCachedBlueprint(blueprintCacheKey);
        if (cacheHit) {
          cachedOrProvidedBlueprint = cacheHit;
        }
      }

      // If no cached full blueprint yet AND videoUrl is available, try safe multimodal media fetch
      if (
        !cachedOrProvidedBlueprint &&
        refSignals.videoUrl &&
        !refSignals.aiBreakdown &&
        !refSignals.viralPatternMechanics
      ) {
        const fetchMedia = deps.fetchReferenceMediaFn || defaultFetchReferenceMedia;
        const part = await fetchMedia(refSignals.videoUrl).catch(() => null);
        if (part) {
          mediaParts = [part];
        }
      }
    }
  }

  const avoidBlock =
    avoidRecentAngles.length > 0
      ? [
          'ANTI-REPETITION BLACKLIST (DO NOT REPEAT, RECYCLE, OR THINLY PARAPHRASE ANY OF THESE RECENT ANGLES / HOOKS):',
          ...avoidRecentAngles.map((a, i) => `${i + 1}. ${a}`),
        ].join('\n')
      : '';

  const needsBlueprintExtraction = isAdaptMode && !cachedOrProvidedBlueprint;
  const blueprintSummaryForPrompt = cachedOrProvidedBlueprint
    ? [
        'EXTRACTED REFERENCE VIDEO BLUEPRINT (ALREADY ANALYZED — USE THIS TO TAILOR SPARKS & MISSING-CONTEXT QUESTIONS):',
        `- Analysis Depth: ${cachedOrProvidedBlueprint.analysisDepth}`,
        `- Hook Mechanic: ${cachedOrProvidedBlueprint.hook.mechanicType} (${cachedOrProvidedBlueprint.hook.whyItStopsScroll})`,
        `- Beat Skeleton: ${cachedOrProvidedBlueprint.beatSkeleton
          .map(
            (b) =>
              `[${b.index}] ${b.label}: ${b.purpose}${
                b.requiredCreatorSlot ? ` (Needs creator slot: ${b.requiredCreatorSlot})` : ''
              }`
          )
          .join(' | ')}`,
        `- Storytelling & Retention: ${cachedOrProvidedBlueprint.storytellingAndRetention.techniques.join(', ')} | Tone: ${cachedOrProvidedBlueprint.storytellingAndRetention.tonalRegister}`,
        `- CTA Pattern: ${cachedOrProvidedBlueprint.cta.type} (${cachedOrProvidedBlueprint.cta.wordingPattern})`,
      ].join('\n')
    : '';

  const refBlock = refSignals
    ? formatReferenceSignalsBlock(refSignals, mediaParts.length > 0)
    : '';

  const prompt = `You are a sharp Creative Director preparing a fast, high-leverage Interactive Creative Brief for a creator before scripting.

${compiledBrainBlock}

MODE: ${
    refreshSparksOnly
      ? 'REFRESH IDEA SPARKS & HOOK ANGLES ONLY (FRESH NON-OVERLAPPING BATCH)'
      : isAdaptMode
        ? 'DEEP REFERENCE BLUEPRINT EXTRACTION + DNA-TAILORED INTERVIEW'
        : 'NEW ORIGINAL SCRIPT FROM SCRATCH'
  }
${initialIdea ? `INITIAL CREATOR IDEA / SEED: "${initialIdea}"` : ''}
${refBlock}
${blueprintSummaryForPrompt}
${avoidBlock}

CRITICAL RULES:
1. NEVER ask questions whose answers already exist in ACTIVE CREATOR DNA above (do NOT ask what their niche, tone, camera gear, or language is).
2. Write every question, prompt, Idea Spark, hook angle, and dynamic question strictly in "${brainCtx.dna.contentOutputLanguage}" and grounded in their niche (${brainCtx.dna.primaryNiche || 'their field'}), Core Offers (${brainCtx.dna.coreOffers || 'their content'}), and Tone (${brainCtx.dna.toneOfVoice || 'direct & human'}).
3. ${
    needsBlueprintExtraction
      ? `Extract a comprehensive, honest referenceBlueprint capturing:
   - analysisDepth ("full_multimodal" | "transcript_only" | "metadata_only" — strictly match real observed evidence, NEVER fabricate spoken quotes or unseen shots)
   - spokenTranscript (full spoken transcript if video/transcript available, else empty string)
   - hook: openingLine, visualHook, mechanicType, firstThreeSecondsAction, whyItStopsScroll
   - beatSkeleton: 4–6 ordered beats with index, label, purpose, durationRatio (0..1), wordRatio (0..1), emotionalShift, and optional requiredCreatorSlot (only if that beat depends on a creator-specific input like a before/after transformation, product/tool name, personal failure story, or concrete metric)
   - storytellingAndRetention: techniques, openLoops, patternInterrupts, pacingRhythm, tonalRegister
   - visualGrammar: framingAndBalance, cutRhythm, onScreenTextUsage, lightingAndEnvironment, audioSfxMusicCues
   - cta: type, wordingPattern
   - summary fields: whyItWorked, hookMechanic, beatRhythm, recommendedDurationSec.
   NEVER copy the reference creator's @handle or niche nouns into the user's chips.`
      : isAdaptMode
        ? 'Use the existing extracted referenceBlueprint above to tailor fresh, non-repeating Creator DNA Idea Sparks and Hook Angles.'
        : 'Mode is from_scratch (no reference blueprint needed).'
  }
4. Produce EXACTLY 5 core brief questions in this exact id order:
   - id: "subject" (required: true, selectionMode: "text_with_chips"): generate 4 to 5 fresh, concise, thought-provoking "Idea Sparks" in quickOptions at the intersection of this creator's DNA and the reference mechanic. Prompt the creator's OWN real experiences across diverse lenses: (a) personal story / turning point, (b) contrarian perspective, (c) behind-the-scenes / visual moment, (d) practical lesson / real workflow fix. NEVER repeat anything in the Anti-Repetition Blacklist.
   - id: "video_goal" (required: false, selectionMode: "single", quickOptions MUST be: ${JSON.stringify(VIDEO_GOAL_OPTIONS)})
   - id: "personal_proof" (required: false, selectionMode: "text_with_chips", 3 grounded proof chips realistic for this creator's real workflow + DNA-aware placeholder)
   - id: "hook_angle" (required: false, selectionMode: "text_with_chips"): generate 4 to 5 fresh, distinct, Creator-DNA-tailored hook angle ideas in quickOptions (also respecting the Anti-Repetition Blacklist — ZERO generic AI clichés).
   - id: "shoot_style" (required: false, selectionMode: "single", quickOptions MUST be: ${JSON.stringify(SHOOT_STYLE_OPTIONS)})
5. ${
    isAdaptMode && !refreshSparksOnly
      ? `ADAPTIVE MISSING-CONTEXT AUDIT (dynamicQuestions):
   Audit the reference video's beatSkeleton against the 5 base questions above (subject, video_goal, personal_proof, hook_angle, shoot_style).
   - Generate 0 to 3 targeted extra questions ONLY for genuine creator-specific slots the 5 base questions do NOT capture (for example: a concrete before/after pair, a specific tool/product/location featured in Beat 3, a personal mistake or turning-point moment, a client objection, or a real metric/timeline).
   - If the 5 base questions already cover every beat cleanly, return an EMPTY array [] — NEVER pad with filler or repeat Q1–Q5!
   - Each dynamic question MUST include: id, label, question, whyNeeded (1 crisp sentence explaining why this script structure needs it), targetBeatIndex (1-based), targetBeatLabel, and 2–3 concise DNA-tailored quickOptions.`
      : 'Return dynamicQuestions as an empty array [].'
  }
6. ZERO taboo words anywhere in labels, prompts, sparks, or dynamic questions${
    brainCtx.dna.tabooWords.length > 0
      ? ` (Banned: ${brainCtx.dna.tabooWords.join(', ')})`
      : ''
  }.`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      ...(needsBlueprintExtraction
        ? {
            referenceBlueprint: {
              type: Type.OBJECT,
              properties: {
                analysisDepth: { type: Type.STRING },
                whyItWorked: { type: Type.STRING },
                hookMechanic: { type: Type.STRING },
                beatRhythm: { type: Type.ARRAY, items: { type: Type.STRING } },
                recommendedDurationSec: { type: Type.INTEGER },
                spokenTranscript: { type: Type.STRING },
                hook: {
                  type: Type.OBJECT,
                  properties: {
                    openingLine: { type: Type.STRING },
                    visualHook: { type: Type.STRING },
                    mechanicType: { type: Type.STRING },
                    firstThreeSecondsAction: { type: Type.STRING },
                    whyItStopsScroll: { type: Type.STRING },
                  },
                  required: [
                    'openingLine',
                    'visualHook',
                    'mechanicType',
                    'firstThreeSecondsAction',
                    'whyItStopsScroll',
                  ],
                },
                beatSkeleton: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      index: { type: Type.INTEGER },
                      label: { type: Type.STRING },
                      purpose: { type: Type.STRING },
                      durationRatio: { type: Type.NUMBER },
                      wordRatio: { type: Type.NUMBER },
                      emotionalShift: { type: Type.STRING },
                      requiredCreatorSlot: { type: Type.STRING },
                    },
                    required: [
                      'index',
                      'label',
                      'purpose',
                      'durationRatio',
                      'wordRatio',
                      'emotionalShift',
                    ],
                  },
                },
                storytellingAndRetention: {
                  type: Type.OBJECT,
                  properties: {
                    techniques: { type: Type.ARRAY, items: { type: Type.STRING } },
                    openLoops: { type: Type.ARRAY, items: { type: Type.STRING } },
                    patternInterrupts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    pacingRhythm: { type: Type.STRING },
                    tonalRegister: { type: Type.STRING },
                  },
                  required: [
                    'techniques',
                    'openLoops',
                    'patternInterrupts',
                    'pacingRhythm',
                    'tonalRegister',
                  ],
                },
                visualGrammar: {
                  type: Type.OBJECT,
                  properties: {
                    framingAndBalance: { type: Type.STRING },
                    cutRhythm: { type: Type.STRING },
                    onScreenTextUsage: { type: Type.STRING },
                    lightingAndEnvironment: { type: Type.STRING },
                    audioSfxMusicCues: { type: Type.STRING },
                  },
                  required: [
                    'framingAndBalance',
                    'cutRhythm',
                    'onScreenTextUsage',
                    'lightingAndEnvironment',
                    'audioSfxMusicCues',
                  ],
                },
                cta: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    wordingPattern: { type: Type.STRING },
                  },
                  required: ['type', 'wordingPattern'],
                },
              },
              required: [
                'analysisDepth',
                'whyItWorked',
                'hookMechanic',
                'beatRhythm',
                'recommendedDurationSec',
                'hook',
                'beatSkeleton',
                'storytellingAndRetention',
                'visualGrammar',
                'cta',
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
      dynamicQuestions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            label: { type: Type.STRING },
            question: { type: Type.STRING },
            whyNeeded: { type: Type.STRING },
            targetBeatIndex: { type: Type.INTEGER },
            targetBeatLabel: { type: Type.STRING },
            quickOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
            placeholder: { type: Type.STRING },
          },
          required: [
            'id',
            'label',
            'question',
            'whyNeeded',
            'targetBeatIndex',
            'targetBeatLabel',
            'quickOptions',
          ],
        },
      },
    },
    required: needsBlueprintExtraction
      ? ['referenceBlueprint', 'questions', 'dynamicQuestions']
      : ['questions'],
  };

  const aiResult = await callAi({
    task: mediaParts.length > 0 ? 'video-analyze' : 'questions',
    prompt,
    ...(mediaParts.length > 0 ? { mediaParts } : {}),
    responseSchema,
    maxOutputTokens: 8192,
  });

  let referenceBlueprint: BriefReferenceBlueprint | null = null;
  if (isAdaptMode) {
    if (cachedOrProvidedBlueprint) {
      referenceBlueprint = cachedOrProvidedBlueprint;
    } else {
      referenceBlueprint = normalizeReferenceVideoBlueprint(aiResult.referenceBlueprint, {
        signals: refSignals,
        hasAttachedVideoMedia: mediaParts.length > 0,
      });
      if (blueprintCacheKey) {
        setCachedBlueprint(blueprintCacheKey, referenceBlueprint);
      }
    }
  }

  const questions = sanitizeQuestionsList(
    aiResult.questions,
    brainCtx.dna.tabooWords,
    avoidRecentAngles,
    {
      primaryNiche: brainCtx.dna.primaryNiche,
      gearSummary: brainCtx.dna.gearFormat,
    }
  );

  const dynamicQuestions =
    isAdaptMode && !refreshSparksOnly
      ? sanitizeDynamicQuestions(
          aiResult.dynamicQuestions,
          referenceBlueprint,
          brainCtx.dna.tabooWords
        )
      : [];

  return {
    ok: true,
    referenceBlueprint,
    questions,
    dynamicQuestions,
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

/**
 * Deterministic hook selection resolver enforcing the Reference Hook Fallback Rule:
 * - `"hook_bank"`: user explicitly picked a Hook Bank item -> integrate into Beat 1 & bridge smoothly to Beat 2.
 * - `"custom"`: user typed/selected a custom hook override -> lead Beat 1 with their custom angle.
 * - `"reference_default"`: user did NOT pick a Hook Bank item or custom hook -> explicitly replicate `blueprint.hook`
 *   mechanics, cadence, and first-3-seconds action adapted to the creator's subject & DNA.
 */
export function resolveHookSelection(params: {
  mode: ScriptBriefMode;
  referenceBlueprint?: ReferenceVideoBlueprint | null;
  answers?: Record<string, string | string[]>;
  hookSelectionMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
}): ResolvedHookSelection {
  const hookAngleAnswer = extractAnswerString(params.answers, 'hook_angle');
  const bankText = cleanText(params.selectedHookBankItem?.text || '', 300);
  const bankCategory = cleanText(params.selectedHookBankItem?.category || '', 120);
  const bp = params.referenceBlueprint || null;

  if (params.hookSelectionMode === 'hook_bank' && (bankText || hookAngleAnswer)) {
    const effectiveLine = bankText || hookAngleAnswer;
    return {
      mode: 'hook_bank',
      selectedHookText: effectiveLine,
      ...(bankCategory ? { selectedHookCategory: bankCategory } : {}),
      promptInstruction: [
        `HOOK SELECTION MODE: HOOK BANK OVERRIDE (${bankCategory || 'Saved Hook'})`,
        `- Selected Hook Bank Pattern: "${effectiveLine}"`,
        '- MANDATE: Adapt this Hook Bank line cleanly into Beat 1 using the creator’s subject, natural voice, and zero bracket placeholders, then bridge seamlessly into Beat 2 of the reference beatSkeleton without losing momentum.',
      ].join('\n'),
    };
  }

  if (
    params.hookSelectionMode === 'custom' ||
    (params.hookSelectionMode !== 'reference_default' && hookAngleAnswer.length > 0)
  ) {
    return {
      mode: 'custom',
      selectedHookText: hookAngleAnswer,
      promptInstruction: [
        'HOOK SELECTION MODE: CUSTOM CREATOR OVERRIDE',
        `- Creator Custom Hook Angle: "${hookAngleAnswer}"`,
        '- MANDATE: Open Beat 1 with this custom hook angle in the creator’s authentic voice while preserving the reference video’s pacing energy and seamlessly bridging into Beat 2.',
      ].join('\n'),
    };
  }

  if (params.mode === 'adapt_reference' && bp) {
    return {
      mode: 'reference_default',
      selectedHookText: '',
      promptInstruction: [
        'HOOK SELECTION MODE: REFERENCE_DEFAULT (NO HOOK OVERRIDE PROVIDED)',
        `- MANDATE: Replicate the reference video's EXACT opening hook structure (blueprint.hook) adapted strictly to the creator's subject and Creator DNA:`,
        `  * Hook Mechanic Type: ${bp.hook.mechanicType}`,
        `  * Reference Opening Cadence / Structure: ${bp.hook.openingLine}`,
        `  * First-3-Seconds Visual & Physical Action: ${bp.hook.visualHook} | ${bp.hook.firstThreeSecondsAction}`,
        `  * Scroll-Stop Psychology: ${bp.hook.whyItStopsScroll}`,
        '- Mirror the reference hook rhythm, tension trigger, and visual contrast WITHOUT copying the reference creator’s topic nouns or @handle.',
      ].join('\n'),
    };
  }

  return {
    mode: 'reference_default',
    selectedHookText: '',
    promptInstruction:
      'HOOK SELECTION MODE: NATURAL DNA OPENER — Craft a sharp, immediate scroll-stopping opening line matching the creator’s Tone of Voice with zero throat-clearing.',
  };
}

export interface BuildScriptGenerationPromptParams {
  brainCtx: CreatorBrainContext;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: ReferenceVideoBlueprint | null;
  answers: Record<string, string | string[]>;
  hookResolution: ResolvedHookSelection;
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle: string;
  extraDirection?: string;
}

/**
 * Pure, unit-testable prompt builder for strict beat-by-beat reference fidelity script generation.
 */
export function buildScriptGenerationPrompt(
  params: BuildScriptGenerationPromptParams
): string {
  const {
    brainCtx,
    mode,
    referenceReel,
    referenceBlueprint,
    answers,
    hookResolution,
    dynamicQuestions = [],
    dynamicAnswers = {},
    targetDurationSec,
    shootStyle,
    extraDirection = '',
  } = params;

  const [minWords, maxWords] = BRIEF_WORD_BUDGETS[targetDurationSec];
  const subject = extractAnswerString(answers, 'subject');
  const videoGoal = extractAnswerString(answers, 'video_goal');
  const personalProof = extractAnswerString(answers, 'personal_proof');
  const compiledBrainBlock = compileBrainPromptBlock(brainCtx);

  const normalizedBp =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

  const dynamicSectionLines: string[] = [];
  if (dynamicQuestions.length > 0) {
    dynamicSectionLines.push(
      'DYNAMIC BEAT-SPECIFIC CREATOR CONTEXT (MAP EACH ANSWER DIRECTLY TO ITS TARGET BEAT):'
    );
    for (const dq of dynamicQuestions.slice(0, MAX_DYNAMIC_QUESTIONS)) {
      const ans = cleanText(dynamicAnswers[dq.id] || '', 800);
      if (ans) {
        dynamicSectionLines.push(
          `- [Beat ${dq.targetBeatIndex}: ${dq.targetBeatLabel}] ${dq.label}: "${ans}" (MUST integrate authentically into this beat)`
        );
      } else {
        dynamicSectionLines.push(
          `- [Beat ${dq.targetBeatIndex}: ${dq.targetBeatLabel}] ${dq.label}: (SKIPPED BY CREATOR — adapt this beat cleanly using their subject and Creator DNA; DO NOT fabricate fake personal history, fake metrics, or invented client anecdotes)`
        );
      }
    }
  } else {
    // Support dynamicAnswers passed directly even without full metadata
    const orphanEntries = Object.entries(dynamicAnswers)
      .map(([k, v]) => [k, cleanText(v, 800)] as const)
      .filter(([, v]) => Boolean(v));
    if (orphanEntries.length > 0) {
      dynamicSectionLines.push('ADDITIONAL CREATOR CONTEXT SLOTS:');
      for (const [k, v] of orphanEntries) {
        dynamicSectionLines.push(`- ${k}: "${v}"`);
      }
    }
  }

  const refBlueprintBlock = normalizedBp
    ? [
        `FULL REFERENCE VIDEO BLUEPRINT (STRICT STRUCTURAL FIDELITY — DEPTH: ${normalizedBp.analysisDepth}; STRUCTURE/PACING/VISUAL GRAMMAR ONLY — NEVER COPY REFERENCE TOPIC, NOUNS, @HANDLE, OR CAPTION):`,
        `- Why It Worked: ${normalizedBp.whyItWorked}`,
        normalizedBp.spokenTranscript
          ? `- Reference Cadence Excerpt (rhythm reference ONLY — never copy words/topic): """${normalizedBp.spokenTranscript.slice(0, 900)}"""`
          : '',
        `- Reference Opening Hook:`,
        `  * Mechanic: ${normalizedBp.hook.mechanicType}`,
        `  * Opening Cadence: ${normalizedBp.hook.openingLine}`,
        `  * Visual Hook: ${normalizedBp.hook.visualHook}`,
        `  * First 3 Seconds Action: ${normalizedBp.hook.firstThreeSecondsAction}`,
        `  * Why It Stops Scroll: ${normalizedBp.hook.whyItStopsScroll}`,
        `- ORDERED BEAT SKELETON (FOLLOW BEAT-FOR-BEAT IN EXACT ORDER — MATCH PROPORTIONS & EMOTIONAL SHIFTS):`,
        ...normalizedBp.beatSkeleton.map((b) => {
          const targetBeatSec = Math.max(2, Math.round(b.durationRatio * targetDurationSec));
          const targetBeatWords = Math.max(
            5,
            Math.round(b.wordRatio * ((minWords + maxWords) / 2))
          );
          return `  ${b.index}. [${b.label}] (~${targetBeatSec}s, ~${targetBeatWords} words, ratio ${Math.round(b.durationRatio * 100)}%) — Purpose: ${b.purpose} | Emotional Shift: ${b.emotionalShift}${
            b.requiredCreatorSlot ? ` | Slot: ${b.requiredCreatorSlot}` : ''
          }`;
        }),
        `- STORYTELLING & RETENTION ARCHITECTURE:`,
        `  * Techniques: ${normalizedBp.storytellingAndRetention.techniques.join(' ; ') || 'Tight contrast & escalation'}`,
        `  * Open Loops: ${normalizedBp.storytellingAndRetention.openLoops.join(' ; ') || 'Front-loaded curiosity tension resolved in payoff'}`,
        `  * Pattern Interrupts: ${normalizedBp.storytellingAndRetention.patternInterrupts.join(' ; ') || 'Mid-beat angle/visual pivot'}`,
        `  * Pacing Rhythm: ${normalizedBp.storytellingAndRetention.pacingRhythm}`,
        `  * Tonal Register: ${normalizedBp.storytellingAndRetention.tonalRegister}`,
        `- VISUAL GRAMMAR & PRODUCTION CUES (ADAPT TO CREATOR'S OWN GEAR):`,
        `  * Framing & Balance: ${normalizedBp.visualGrammar.framingAndBalance}`,
        `  * Cut Rhythm: ${normalizedBp.visualGrammar.cutRhythm}`,
        `  * On-Screen Text Usage: ${normalizedBp.visualGrammar.onScreenTextUsage}`,
        `  * Lighting & Environment: ${normalizedBp.visualGrammar.lightingAndEnvironment}`,
        `  * Audio / SFX / Music Cues: ${normalizedBp.visualGrammar.audioSfxMusicCues}`,
        `- CTA ARCHITECTURE:`,
        `  * CTA Type: ${normalizedBp.cta.type}`,
        `  * CTA Wording Pattern: ${normalizedBp.cta.wordingPattern}`,
        referenceReel?.creatorHandle
          ? `- FORBIDDEN LEAK TOKEN: Never write "@${referenceReel.creatorHandle.replace(/^@+/, '')}" or "${referenceReel.creatorHandle.replace(/^@+/, '')}" anywhere in title, hooks, spoken beats, or caption.`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const beatCountDirective = normalizedBp
    ? `Match the reference beatSkeleton BEAT-FOR-BEAT (${normalizedBp.beatSkeleton.length} sequential beats in exact order), preserving each beat's durationRatio, wordRatio, emotional shift, open loops, pattern interrupts, visual grammar rhythm, and CTA architecture. Set each beat's "referenceBeatLabel" to the EXACT corresponding reference beat label from beatSkeleton.`
    : `Output 4 to 6 tightly paced sequential beats (each 3–10 seconds for <=60s or 8–18s for 90s; keep each beat concise <=24 spoken words when duration <=60s).`;

  return `You are a sharp Short-Form Scriptwriter drafting an original, shoot-ready ${targetDurationSec}-second script tailored strictly to this creator's DNA, Creative Brief answers, and Reference Video Blueprint.

${compiledBrainBlock}

CREATIVE BRIEF ANSWERS (NON-NEGOTIABLE SOURCE TRUTH — BUILD AROUND THESE EXACTLY):
- Subject / Core Takeaway: ${subject}
- Video Goal: ${videoGoal || 'Position / Show Expertise'}
- Personal Proof / Real Example: ${personalProof || '(grounded in the creator’s actual workflow without fabricating fake stats)'}
- Shoot Style: ${shootStyle}
- Target Duration: ${targetDurationSec} seconds
${extraDirection ? `- Extra Direction from Creator: ${extraDirection}` : ''}

${hookResolution.promptInstruction}

${dynamicSectionLines.join('\n')}

${refBlueprintBlock}

STRICT WRITING, PACING & COMPLETENESS RULES:
1. Spoken word budget: calibrate total spoken words across ALL beats combined to ${minWords}–${maxWords} words (~2.4 words/sec for ${targetDurationSec}s).
2. Beats & Structural Fidelity: ${beatCountDirective} Integer startSec and endSec must start at 0 and sum cleanly to ${targetDurationSec}.
3. Natural human voice: write word-for-word spokenText strictly in "${brainCtx.dna.contentOutputLanguage}" matching "${brainCtx.dna.toneOfVoice || 'direct conversational clarity'}". ZERO corporate/AI clichés ("In today's fast-paced world", "Let's dive in", "Game-changer", "Unlock", "Secret sauce").
4. ZERO PLACEHOLDERS OR STUBS: Never write "[insert ...]", "[your ...]", "Rewrite your opening hook", "Core points from reference", "Tight 2-second cuts with crisp visual proof", "Save this breakdown for your next shoot", "Inspired by @", or duplicate episodeGoal verbatim inside any beat's spokenText.
5. Every single beat MUST include concrete non-empty:
   - label (e.g. "Visual Hook", "Tension Setup", "Proof Beat", "Payoff & CTA")
   - referenceBeatLabel (${normalizedBp ? 'exact matching beat label from reference beatSkeleton' : 'concise structural role label'})
   - spokenText (exact spoken lines)
   - deliveryNote (pacing, pause, vocal emphasis, or eye-line cue aligned to reference tonalRegister)
   - visualDirection (concrete shootable shot & B-roll direction reflecting reference visualGrammar using ONLY saved gear: "${brainCtx.dna.gearFormat || 'smartphone + natural light'}")
   - audioOrCutCue (explicit SFX / edit transition trigger reflecting reference cutRhythm & audioSfxMusicCues)
   - onScreenText (2–6 crisp uppercase words matching reference onScreenTextUsage)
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
}

function normalizeAndPackScriptFromAi(params: {
  rawAi: Record<string, unknown>;
  brainCtx: CreatorBrainContext;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  answers: Record<string, string | string[]>;
  hookSelectionMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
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
    hookSelectionMode,
    selectedHookBankItem,
    dynamicQuestions,
    dynamicAnswers,
    targetDurationSec,
    shootStyle,
    extraDirection,
  } = params;

  const nowIso = new Date().toISOString();
  const scriptId = `script-brief-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const subjectText = extractAnswerString(answers, 'subject');
  const resolvedFormats = mapShootStyleToFormats(shootStyle);

  const normalizedBlueprint =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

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
  const rawDurations = rawBeats.slice(0, clampedCount).map((item, idx) => {
    const rec = asRecord(item) || {};
    const s = Number(rec.startSec);
    const e = Number(rec.endSec);
    const d = Number(rec.durationSec ?? rec.targetDurationSeconds);
    if (Number.isFinite(d) && d >= 2 && d <= 45) return Math.round(d);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
      return Math.max(2, Math.min(45, Math.round(e - s)));
    }
    const bpRatio = normalizedBlueprint?.beatSkeleton[idx]?.durationRatio;
    if (typeof bpRatio === 'number' && bpRatio > 0) {
      return Math.max(2, Math.round(bpRatio * targetDurationSec));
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
    const referenceBeatLabel =
      cleanText(rec.referenceBeatLabel, 80) ||
      normalizedBlueprint?.beatSkeleton[idx]?.label ||
      undefined;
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
      ...(referenceBeatLabel ? { referenceBeatLabel } : {}),
    };
  });

  const sections: ScriptSectionItem[] = timeline.map((beat) => ({
    label: beat.section,
    timecode: beat.timeSegment,
    spoken_line: beat.spokenScript,
    visual_cue: beat.visualCue,
    delivery_note: beat.deliveryNote,
    ...(beat.referenceBeatLabel ? { referenceBeatLabel: beat.referenceBeatLabel } : {}),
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
            ...(referenceReel.videoUrl ? { videoUrl: referenceReel.videoUrl } : {}),
            ...(referenceReel.thumbnailUrl ? { thumbnailUrl: referenceReel.thumbnailUrl } : {}),
          }
        : null,
    referenceBlueprint: normalizedBlueprint,
    answers,
    ...(hookSelectionMode ? { hookSelectionMode } : {}),
    ...(selectedHookBankItem ? { selectedHookBankItem } : {}),
    ...(dynamicQuestions && dynamicQuestions.length > 0 ? { dynamicQuestions } : {}),
    ...(dynamicAnswers && Object.keys(dynamicAnswers).length > 0 ? { dynamicAnswers } : {}),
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
  const shootStyle =
    cleanText(
      params.shootStyle || extractAnswerString(params.answers, 'shoot_style'),
      120
    ) || 'Talking Head + B-Roll';
  const extraDirection = cleanText(params.extraDirection || '', 600);
  const videoGoal = extractAnswerString(params.answers, 'video_goal');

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

  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  const normalizedBlueprint =
    params.mode === 'adapt_reference' && params.referenceBlueprint
      ? normalizeReferenceVideoBlueprint(params.referenceBlueprint)
      : null;

  const hookResolution = resolveHookSelection({
    mode: params.mode,
    referenceBlueprint: normalizedBlueprint,
    answers: params.answers,
    hookSelectionMode: params.hookSelectionMode,
    selectedHookBankItem: params.selectedHookBankItem,
  });

  const sanitizedDynamicQuestions = sanitizeDynamicQuestions(
    params.dynamicQuestions || [],
    normalizedBlueprint,
    brainCtx.dna.tabooWords
  );

  const cleanDynamicAnswers: Record<string, string> = {};
  if (params.dynamicAnswers && typeof params.dynamicAnswers === 'object') {
    for (const [k, v] of Object.entries(params.dynamicAnswers)) {
      const ck = cleanText(k, 80);
      const cv = cleanText(v, 800);
      if (ck && cv) cleanDynamicAnswers[ck] = cv;
    }
  }

  const basePrompt = buildScriptGenerationPrompt({
    brainCtx,
    mode: params.mode,
    referenceReel: params.referenceReel,
    referenceBlueprint: normalizedBlueprint,
    answers: params.answers,
    hookResolution,
    dynamicQuestions: sanitizedDynamicQuestions,
    dynamicAnswers: cleanDynamicAnswers,
    targetDurationSec,
    shootStyle,
    extraDirection,
  });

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
            referenceBeatLabel: { type: Type.STRING },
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
    referenceBlueprint: normalizedBlueprint,
    answers: params.answers,
    hookSelectionMode: hookResolution.mode,
    selectedHookBankItem:
      hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
    dynamicQuestions: sanitizedDynamicQuestions,
    dynamicAnswers: cleanDynamicAnswers,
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
    referenceBeatLabel: b.referenceBeatLabel,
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
      referenceBlueprint: normalizedBlueprint,
      answers: params.answers,
      hookSelectionMode: hookResolution.mode,
      selectedHookBankItem:
        hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
      dynamicQuestions: sanitizedDynamicQuestions,
      dynamicAnswers: cleanDynamicAnswers,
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
