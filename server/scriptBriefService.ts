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
  type ReelDeepAnalysisJson,
} from '../src/types/reelsFeed.ts';
import { ensureReelTranscript } from '../src/services/reelsDatabaseService.ts';
import { deepAnalysisToReferenceBlueprint } from '../src/utils/vaultAnalysisUtils.ts';
import {
  awaitInFlightVaultAnalysisForShortcode,
  isValidDeepAnalysisJson,
} from './vaultAutoAnalysisService.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import type { EpisodicMemoryRow } from '../src/services/brain/agentMemoryService.ts';
import {
  formatPerformanceRulesPromptBlock,
  listVerifiedPerformanceRules,
} from '../src/services/brain/performanceLearningService.ts';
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
  BlueprintPromptStructure,
  BriefDnaSnapshot,
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  BriefSparksResponse,
  DeliveryToneKey,
  EndingStyleKey,
  FootageRealityKey,
  HookSelectionMode,
  InitialAiBeatSnapshot,
  ReferenceAnalysisDepth,
  ReferenceBeatSkeletonItem,
  ReferenceVideoBlueprint,
  ScriptBriefMode,
  ScriptCreativeBrief,
  ScriptQualityAudit,
  SelectedHookBankItem,
  SlotSuggestionsResponse,
  StoryAngleKey,
  StructureContract,
} from '../src/types/scriptBrief.ts';
import {
  getProvenScriptBlueprintById,
  toPromptBlueprintStructure,
} from '../src/data/provenScriptBlueprints.ts';
import { compileProvenBlueprintContract } from '../src/utils/provenStructureContract.ts';
import {
  runCriticAndBoundedRevisionGate,
  type ScriptCriticServiceDeps,
} from './scriptCriticService.ts';

export const ALLOWED_BRIEF_DURATIONS = [20, 35, 45, 60, 90] as const;
export const DEFAULT_BRIEF_DURATION_SEC: BriefDurationSec = 35;
export const MAX_DYNAMIC_QUESTIONS = 3;
export const BRIEF_QUESTIONS_BACKEND_TIMEOUT_MS = 45_000;
export const BRIEF_SPARKS_TIMEOUT_MS = 12_000;
export const SCRIPT_GENERATE_ATTEMPT_TIMEOUT_MS = 75_000;
export const SCRIPT_GENERATE_ROUTE_BUDGET_MS = 110_000;
export const SCRIPT_GENERATE_REPAIR_MIN_TIMEOUT_MS = 20_000;
export const SCRIPT_GENERATE_TIMEOUT_MESSAGE =
  'Script generation took longer than expected. Please click Generate My Script to try again.';
const MAX_AVOID_RECENT_ANGLES = 35;
const MAX_VIDEO_INLINE_BYTES = 12 * 1024 * 1024;
const BLUEPRINT_CACHE_MAX = 80;

const STORY_ANGLE_SPECS: Record<
  StoryAngleKey,
  { label: string; question: string; roleInScript: string }
> = {
  turning_point: {
    label: 'The Turning Point / Payoff',
    question: "What changed your mind—or what's the one rule the viewer walks away with?",
    roleInScript:
      'Build the middle beats toward this exact turning point and make it the unmistakable realization or rule the viewer remembers.',
  },
  visual_proof: {
    label: 'Your Visual Proof / Receipt',
    question: 'What real clip, timeline, or before/after proves your point on screen?',
    roleInScript:
      'Anchor the middle proof beats around this exact on-screen receipt, comparison, or real-world demonstration without fabricating extra stats.',
  },
  friction_mistake: {
    label: 'The Friction / Honest Mistake',
    question: 'What went wrong, felt awkward, or do most people get wrong here?',
    roleInScript:
      'Lean into this candid friction or mistake early in the middle beats so the story earns authenticity before delivering the takeaway.',
  },
  debatable_take: {
    label: 'The Debatable Take',
    question: 'What opinion here will make half the comments agree and half push back?',
    roleInScript:
      'State this sharp, defensible opinion clearly in the core argument beats and back it with grounded reasoning that sparks genuine discussion.',
  },
};

const ENDING_STYLE_DIRECTIVES: Record<EndingStyleKey, { label: string; directive: string }> = {
  clean_cut: {
    label: 'No CTA (Clean Cut)',
    directive:
      'ENDING STYLE — NO CTA (CLEAN CUT): End sharply on the strongest final thought, punchline, or visual image. STRICTLY FORBID generic "follow for more", "like and subscribe", "save this post", or "drop a comment below" endings.',
  },
  comment_debate: {
    label: 'Comment Debate',
    directive:
      'ENDING STYLE — COMMENT DEBATE: Close the final beat with one crisp, low-friction either/or or stance question directly tied to the story tension so viewers naturally reply with their take.',
  },
  dm_keyword: {
    label: 'DM Keyword',
    directive:
      'ENDING STYLE — DM KEYWORD: Close with one natural, specific keyword callout tied to the creator’s core offer or workflow breakdown (never sound spammy or pushy).',
  },
  loop_to_hook: {
    label: 'Loop to Hook',
    directive:
      'ENDING STYLE — LOOP TO HOOK: Craft the very last spoken clause so it syntactically and rhythmically loops straight back into Beat 1’s Opening Hook when the reel replays.',
  },
  soft_follow: {
    label: 'Soft Follow',
    directive:
      'ENDING STYLE — SOFT FOLLOW: End with a brief, grounded, non-pushy follow cue anchored to what the viewer will learn next from this creator.',
  },
};

const DELIVERY_TONE_DIRECTIVES: Record<DeliveryToneKey, { label: string; directive: string }> = {
  raw_unfiltered: {
    label: 'Raw & Unfiltered',
    directive:
      'DELIVERY TONE — RAW & UNFILTERED: Write like a real creator speaking candidly to a peer—short natural contractions, honest admissions, zero scripted stiffness or polished brochure phrasing.',
  },
  cinematic_calm: {
    label: 'Cinematic & Calm',
    directive:
      'DELIVERY TONE — CINEMATIC & CALM: Use measured, unhurried cadence, sensory visual detail, intentional pauses in deliveryNote, and reflective restraint.',
  },
  sharp_contrarian: {
    label: 'Sharp & Contrarian',
    directive:
      'DELIVERY TONE — SHARP & CONTRARIAN: Open and pivot with crisp contrast, challenge conventional wisdom directly, and keep sentences tight and decisive.',
  },
  tactical_fast: {
    label: 'Tactical & Fast',
    directive:
      'DELIVERY TONE — TACTICAL & FAST: Pack dense, immediately usable steps with zero fluff, crisp transitions, and brisk momentum across every beat.',
  },
};

const FOOTAGE_REALITY_DIRECTIVES: Record<FootageRealityKey, { label: string; directive: string }> = {
  shooting_fresh: {
    label: 'Shooting Fresh',
    directive:
      'FOOTAGE REALITY — SHOOTING FRESH: Write concrete, filmable A-cam framing, movement, and B-roll blocking cues tailored strictly to the creator’s saved camera gear.',
  },
  existing_broll: {
    label: 'Already Have B-Roll',
    directive:
      'FOOTAGE REALITY — ALREADY HAVE B-ROLL: Write adaptable voiceover-over-B-roll pacing and shot-selection cues (e.g., wide establishing clip, detail cut, motion clip) so the creator can cut this from existing clips—STRICTLY DO NOT fabricate elaborate studio setups, multiple actors, or complex new shoots.',
  },
  screen_timeline: {
    label: 'Screen / Timeline',
    directive:
      'FOOTAGE REALITY — SCREEN / TIMELINE: Anchor every beat’s visualDirection around screen recordings, NLE timeline scrubs, before/after toggles, and zoomed-in UI callouts matching the creator’s saved NLE.',
  },
  image_notes: {
    label: 'From Image Notes',
    directive:
      'FOOTAGE REALITY — FROM IMAGE NOTES: Direct visualDirection around still photos, screenshots, handwritten/digital notes, subtle Ken Burns push-ins, and clean text overlays.',
  },
};

export function normalizeStoryAngleKey(raw: unknown): StoryAngleKey | undefined {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (
    s === 'turning_point' ||
    s === 'visual_proof' ||
    s === 'friction_mistake' ||
    s === 'debatable_take'
  ) {
    return s;
  }
  return undefined;
}

export function normalizeEndingStyleKey(raw: unknown): EndingStyleKey | undefined {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (
    s === 'clean_cut' ||
    s === 'comment_debate' ||
    s === 'dm_keyword' ||
    s === 'loop_to_hook' ||
    s === 'soft_follow'
  ) {
    return s;
  }
  return undefined;
}

export function normalizeDeliveryToneKey(raw: unknown): DeliveryToneKey | undefined {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (
    s === 'raw_unfiltered' ||
    s === 'cinematic_calm' ||
    s === 'sharp_contrarian' ||
    s === 'tactical_fast'
  ) {
    return s;
  }
  return undefined;
}

export function normalizeFootageRealityKey(raw: unknown): FootageRealityKey | undefined {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (
    s === 'shooting_fresh' ||
    s === 'existing_broll' ||
    s === 'screen_timeline' ||
    s === 'image_notes'
  ) {
    return s;
  }
  return undefined;
}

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
  deepAnalysis?: ReelDeepAnalysisJson | null;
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
  structureContract?: StructureContract | null;
  refreshSparksOnly?: boolean;
  creatorDna?: Record<string, unknown> | null;
}

export interface GenerateScriptFromBriefParams {
  userId: string;
  profileId: string;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  blueprintId?: string;
  blueprintStructure?: BlueprintPromptStructure | null;
  structureContract?: StructureContract | null;
  answers: Record<string, string | string[]>;
  hookSelectionMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
  additionalQuestions?: BriefDynamicQuestion[];
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  mustIncludeLine?: string;
  creatorDna?: Record<string, unknown> | null;
}

export interface GenerateIdeaLockedBriefSparksParams {
  userId: string;
  profileId: string;
  idea: string;
  targetLength?: BriefDurationSec;
  deliveryFormat?: string;
  videoGoal?: string;
  angleKey?: StoryAngleKey;
  excludeSuggestions?: string[];
  structureContract?: StructureContract | null;
  creatorDna?: Record<string, unknown> | null;
}

export interface GenerateDynamicSlotSuggestionsParams {
  userId: string;
  profileId: string;
  idea: string;
  structureContract: StructureContract;
  targetLength?: BriefDurationSec;
  deliveryFormat?: string;
  videoGoal?: string;
  excludeBySlot?: Record<string, string[]>;
  creatorDna?: Record<string, unknown> | null;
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
  structureArchetype?: string;
  structureContract?: StructureContract | null;
  qualityAudit?: ScriptQualityAudit | null;
  initialAiBeatsSnapshot?: InitialAiBeatSnapshot[];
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
    creatorDna?: Record<string, unknown> | null;
  }) => Promise<CreatorBrainContext>;
  lookupReferenceSignalsFn?: (params: {
    userId: string;
    profileId: string;
    referenceReel: BriefReferenceReelInput;
  }) => Promise<CachedReferenceSignals>;
  fetchReferenceMediaFn?: (videoUrl: string) => Promise<StructuredAiMediaPart | null>;
  callStructuredAiFn?: (params: {
    task: 'questions' | 'sparks' | 'slot-suggestions' | 'script-generate' | 'video-analyze';
    prompt: string;
    systemInstruction?: string;
    mediaParts?: StructuredAiMediaPart[];
    responseSchema?: Record<string, unknown>;
    reasoningOverride?: 'minimal' | 'low' | 'medium' | 'high';
    maxOutputTokens?: number;
    timeoutMs?: number;
  }) => Promise<Record<string, unknown>>;
  listVerifiedPerformanceRulesFn?: (params: {
    userId: string;
    profileId: string;
    limit: number;
  }) => Promise<EpisodicMemoryRow[]>;
  criticDeps?: ScriptCriticServiceDeps;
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
  let deepAnalysis: ReelDeepAnalysisJson | null = isValidDeepAnalysisJson(
    referenceReel.deepAnalysis
  )
    ? referenceReel.deepAnalysis
    : null;

  // Single-flight coalescing: if Vault background Layer 1 is currently analyzing this shortcode,
  // await that existing promise instead of triggering duplicate transcript/Gemini work.
  if (!deepAnalysis && shortcode) {
    const coalesced = await awaitInFlightVaultAnalysisForShortcode(shortcode, {
      timeoutMs: 10_000,
    }).catch(() => null);
    if (coalesced && isValidDeepAnalysisJson(coalesced)) {
      deepAnalysis = coalesced;
      if (!transcript && coalesced.transcript) {
        transcript = cleanText(coalesced.transcript, 4500);
      }
    }
  }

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
        if (!deepAnalysis && isValidDeepAnalysisJson(gr.deep_analysis_json)) {
          deepAnalysis = gr.deep_analysis_json;
          if (!transcript && deepAnalysis.transcript) {
            transcript = cleanText(deepAnalysis.transcript, 4500);
          }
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

  // Best-effort fast-bounded transcript hydration: if the user clicks "Adapt in Studio"
  // on a VideoRadar reel that hasn't been transcribed yet, pull its spoken transcript
  // (max 6.5s budget) so the AI analyzes the actual spoken video rather than caption-only metadata.
  if (!transcript && shortcode && supabase) {
    const transcriptController = new AbortController();
    let transcriptTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      transcriptTimer = setTimeout(() => {
        transcriptController.abort();
      }, 6500);
      const hydrated = await ensureReelTranscript(shortcode, {
        signal: transcriptController.signal,
        scrapeTimeoutMs: 6500,
        scrapeMaxAttempts: 1,
        skipKeyCooldownOnTimeout: true,
        scrapeNoRetryOnTimeout: true,
      }).catch(() => null);
      if (hydrated && typeof hydrated.transcript === 'string' && hydrated.transcript.trim()) {
        transcript = cleanText(hydrated.transcript, 4500);
      }
    } catch {
      // Non-fatal: continue smoothly with caption/metrics if transcript is unavailable
    } finally {
      if (transcriptTimer !== null) clearTimeout(transcriptTimer);
    }
  }

  const hasDissection = Boolean(
    deepAnalysis || viralPatternMechanics || aiBreakdown || transcript.length >= 20
  );

  return {
    caption,
    transcript,
    aiBreakdown,
    viralPatternMechanics,
    deepAnalysis,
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
    const configuredR2 = String(
      process.env.R2_PUBLIC_BASE_URL || process.env.R2_PUBLIC_URL || ''
    ).trim();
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
  task: 'questions' | 'sparks' | 'slot-suggestions' | 'script-generate' | 'video-analyze';
  prompt: string;
  systemInstruction?: string;
  mediaParts?: StructuredAiMediaPart[];
  responseSchema?: Record<string, unknown>;
  reasoningOverride?: 'minimal' | 'low' | 'medium' | 'high';
  maxOutputTokens?: number;
  timeoutMs?: number;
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
    ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
    ...(params.reasoningOverride ? { reasoningOverride: params.reasoningOverride } : {}),
    ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
    ...(params.timeoutMs ? { timeoutMs: params.timeoutMs } : {}),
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
    const rawReason = String(result.failureReason || '');
    const isTimeoutOrAbort =
      /this operation was aborted|timed out|longer than expected|deadline_exceeded/i.test(rawReason);
    if (isTimeoutOrAbort) {
      console.error(
        `[scriptBriefService] abortSource=server-vertex-timeout task=${params.task} timeoutMs=${params.timeoutMs ?? 'default'} reason=${rawReason}`
      );
      const timeoutErr = new Error(SCRIPT_GENERATE_TIMEOUT_MESSAGE) as Error & {
        statusCode?: number;
        code?: string;
        abortSource?: string;
      };
      timeoutErr.statusCode = 504;
      timeoutErr.code = 'SERVER_VERTEX_TIMEOUT';
      timeoutErr.abortSource = 'server-vertex-timeout';
      throw timeoutErr;
    }
    throw new Error(rawReason || 'AI generation returned an invalid response.');
  }
  return result.data;
}

/**
 * Compact, high-signal Creator DNA block for fast interactive brief/spark generation.
 * Keeps input tokens lean while guaranteeing niche, tone, storytelling/visual style,
 * gear, core offers, memory rules, and avoid-list are always front-and-center.
 */
export function buildCompactBriefDnaBlock(brainCtx: CreatorBrainContext): string {
  const { dna } = brainCtx;
  const lines: string[] = ['ACTIVE CREATOR DNA (TAILOR EVERY SPARK, HOOK, AND QUESTION TO THIS CREATOR):'];
  if (dna.brandName || dna.handle) {
    lines.push(
      `- Brand / Creator: ${[dna.brandName, dna.handle ? `@${dna.handle.replace(/^@+/, '')}` : ''].filter(Boolean).join(' ')}`
    );
  }
  lines.push(`- Primary Niche: ${dna.primaryNiche || 'Creator Content'}`);
  if (dna.secondaryNiches.length > 0) {
    lines.push(`- Secondary Niches: ${dna.secondaryNiches.slice(0, 4).join(', ')}`);
  }
  if (dna.subNiches.length > 0) {
    lines.push(`- Sub-Niches: ${dna.subNiches.slice(0, 4).join(', ')}`);
  }
  if (dna.targetAudience) {
    lines.push(`- Target Audience: ${cleanText(dna.targetAudience, 220)}`);
  }
  if (dna.coreOffers) {
    lines.push(`- Core Offers / Focus: ${cleanText(dna.coreOffers, 220)}`);
  }
  lines.push(`- Tone & Storytelling Voice: ${cleanText(dna.toneOfVoice, 220) || 'Direct, practical, conversational'}`);
  if (dna.visualVibe) {
    lines.push(`- Visual / Storytelling Vibe: ${cleanText(dna.visualVibe, 180)}`);
  }
  lines.push(`- Filming Style & Gear: ${cleanText(dna.gearFormat, 180) || 'Smartphone + natural lighting'}`);
  lines.push(`- Output Language: ${dna.contentOutputLanguage || 'English'}`);
  if (dna.creatorMemoryRules.length > 0) {
    lines.push(`- Creator Rules: ${dna.creatorMemoryRules.slice(0, 6).map((r) => cleanText(r, 100)).join(' | ')}`);
  }
  const avoidItems = [
    ...dna.tabooWords,
    ...dna.dislikedFormats,
    ...dna.dislikedStyles,
  ].filter(Boolean);
  if (avoidItems.length > 0) {
    lines.push(`- Avoid-List / Taboo Words (NEVER USE): ${avoidItems.slice(0, 15).join(', ')}`);
  }
  return lines.join('\n');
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
  hasAttachedVideoMedia = false,
  compact = false
): string {
  const analysisDepth = resolveHonestAnalysisDepth(signals, hasAttachedVideoMedia);
  const captionLimit = compact ? 800 : 2200;
  const transcriptLimit = compact ? 1800 : 4500;
  const lines: string[] = [
    `VERIFIED REFERENCE SIGNALS (HONEST DEPTH: "${analysisDepth}" — ONLY USE REAL FACTS LISTED HERE):`,
  ];
  if (signals.creatorHandle) {
    lines.push(`- Reference Handle (NEVER mention in output): @${signals.creatorHandle}`);
  }
  if (signals.title) lines.push(`- Title: ${cleanText(signals.title, 180)}`);
  if (signals.views !== null) lines.push(`- Views: ${signals.views.toLocaleString()}`);
  if (signals.outlierMultiplier !== null) {
    lines.push(`- Outlier Multiplier: ${signals.outlierMultiplier.toFixed(1)}x`);
  }
  if (signals.durationSec !== null) lines.push(`- Duration: ~${signals.durationSec}s`);
  if (signals.caption) {
    lines.push(`- Reference Caption: """${cleanText(signals.caption, captionLimit)}"""`);
  }
  if (signals.transcript) {
    lines.push(`- Reference Spoken Transcript: """${cleanText(signals.transcript, transcriptLimit)}"""`);
  } else if (!hasAttachedVideoMedia) {
    lines.push('- Reference Spoken Transcript: NOT AVAILABLE');
  }
  if (signals.aiBreakdown) {
    lines.push(`- Hook Mechanics: ${cleanText(signals.aiBreakdown.hookMechanics, 260) || '(none)'}`);
    if (signals.aiBreakdown.storyStructure) {
      lines.push(`- Story Structure: ${cleanText(signals.aiBreakdown.storyStructure, 300)}`);
    }
    if (signals.aiBreakdown.whyItOutperformed) {
      lines.push(`- Why It Worked: ${cleanText(signals.aiBreakdown.whyItOutperformed, 300)}`);
    }
    if (signals.aiBreakdown.pacingAndRetentionBeats.length > 0) {
      lines.push(
        `- Retention Beats: ${signals.aiBreakdown.pacingAndRetentionBeats.slice(0, 6).join(' | ')}`
      );
    }
  } else if (signals.viralPatternMechanics) {
    const vp = signals.viralPatternMechanics;
    if (typeof vp.why_it_worked === 'string' && vp.why_it_worked) {
      lines.push(`- Dissected Why It Worked: ${cleanText(vp.why_it_worked, 300)}`);
    }
    if (typeof vp.hook_type === 'string' && vp.hook_type) {
      lines.push(`- Hook Type: ${cleanText(vp.hook_type, 160)}`);
    }
  }
  if (analysisDepth === 'metadata_only') {
    lines.push(
      '- HONEST EXTRACTION GUARDRAIL: No transcript/video frames available. Set analysisDepth="metadata_only" and infer structure honestly from caption/metrics without fabricating quotes.'
    );
  } else if (analysisDepth === 'transcript_only') {
    lines.push(
      '- HONEST EXTRACTION GUARDRAIL: Transcript available, no video frames attached. Set analysisDepth="transcript_only" and extract beats from the transcript.'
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
  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: initialIdea || cleanText(params.referenceReel?.title || '', 120),
        goalHint: initialIdea,
        creatorDna: creatorDnaInput,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: initialIdea || cleanText(params.referenceReel?.title || '', 120),
        goalHint: initialIdea,
        creatorDna: creatorDnaInput,
      });

  const dnaSnapshot = buildDnaSnapshot(brainCtx);
  const compactDnaBlock = buildCompactBriefDnaBlock(brainCtx);
  const isAdaptMode = params.mode === 'adapt_reference';
  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  let refSignals: CachedReferenceSignals | null = null;
  let cachedOrProvidedBlueprint: ReferenceVideoBlueprint | null = null;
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
        } else if (refSignals.deepAnalysis) {
          const fromDeep = deepAnalysisToReferenceBlueprint(refSignals.deepAnalysis, {
            durationSec: refSignals.durationSec,
            fallbackCaption: refSignals.caption,
          });
          if (fromDeep) {
            cachedOrProvidedBlueprint = fromDeep;
            setCachedBlueprint(blueprintCacheKey, fromDeep);
          }
        }
      }
      // NOTE: Intentionally keep interactive brief question generation strictly fast text/metadata/
      // transcript/cached-breakdown based (NO blocking 12MB video download or heavy video-analyze escalation).
    }
  }

  const avoidBlock =
    avoidRecentAngles.length > 0
      ? [
          'ANTI-REPETITION BLACKLIST (DO NOT REPEAT OR PARAPHRASE THESE RECENT ANGLES / HOOKS):',
          ...avoidRecentAngles.map((a, i) => `${i + 1}. ${a}`),
        ].join('\n')
      : '';

  const needsBlueprintExtraction = isAdaptMode && !cachedOrProvidedBlueprint;
  const blueprintSummaryForPrompt = cachedOrProvidedBlueprint
    ? [
        'EXTRACTED REFERENCE VIDEO BLUEPRINT (USE THIS TO TAILOR SPARKS & ADDITIONAL PERSONAL QUESTIONS):',
        `- Analysis Depth: ${cachedOrProvidedBlueprint.analysisDepth}`,
        `- Hook Mechanic: ${cachedOrProvidedBlueprint.hook.mechanicType} (${cachedOrProvidedBlueprint.hook.whyItStopsScroll})`,
        `- Beat Skeleton: ${cachedOrProvidedBlueprint.beatSkeleton
          .map(
            (b) =>
              `[${b.index}] ${b.label}: ${b.purpose}${
                b.requiredCreatorSlot ? ` (Needs creator detail: ${b.requiredCreatorSlot})` : ''
              }`
          )
          .join(' | ')}`,
        `- Storytelling & Retention: ${cachedOrProvidedBlueprint.storytellingAndRetention.techniques.join(', ')} | Tone: ${cachedOrProvidedBlueprint.storytellingAndRetention.tonalRegister}`,
        `- CTA Pattern: ${cachedOrProvidedBlueprint.cta.type}`,
      ].join('\n')
    : '';

  const refBlock = refSignals
    ? formatReferenceSignalsBlock(refSignals, false, true)
    : '';

  const jsonShapeExample = needsBlueprintExtraction
    ? `{
  "referenceBlueprint": {
    "analysisDepth": "full_multimodal" | "transcript_only" | "metadata_only",
    "whyItWorked": "1-2 crisp sentences",
    "hookMechanic": "short hook mechanic name",
    "beatRhythm": ["Beat 1", "Beat 2", "Beat 3", "Beat 4"],
    "recommendedDurationSec": 35,
    "spokenTranscript": "real transcript excerpt or empty string",
    "hook": { "openingLine": "", "visualHook": "", "mechanicType": "", "firstThreeSecondsAction": "", "whyItStopsScroll": "" },
    "beatSkeleton": [{ "index": 1, "label": "", "purpose": "", "durationRatio": 0.2, "wordRatio": 0.2, "emotionalShift": "", "requiredCreatorSlot": "" }],
    "storytellingAndRetention": { "techniques": [""], "openLoops": [""], "patternInterrupts": [""], "pacingRhythm": "", "tonalRegister": "" },
    "visualGrammar": { "framingAndBalance": "", "cutRhythm": "", "onScreenTextUsage": "", "lightingAndEnvironment": "", "audioSfxMusicCues": "" },
    "cta": { "type": "", "wordingPattern": "" }
  },
  "questions": [
    { "id": "subject", "label": "...", "prompt": "...", "helperText": "...", "required": true, "selectionMode": "text_with_chips", "quickOptions": ["4-5 DNA-tailored sparks"], "placeholder": "..." },
    { "id": "video_goal", "label": "...", "prompt": "...", "required": false, "selectionMode": "single", "quickOptions": ${JSON.stringify(VIDEO_GOAL_OPTIONS)} },
    { "id": "personal_proof", "label": "...", "prompt": "...", "helperText": "...", "required": false, "selectionMode": "text_with_chips", "quickOptions": ["3 DNA-grounded proof chips"], "placeholder": "..." },
    { "id": "hook_angle", "label": "...", "prompt": "...", "helperText": "...", "required": false, "selectionMode": "text_with_chips", "quickOptions": ["4-5 DNA-tailored hook angles"], "placeholder": "..." },
    { "id": "shoot_style", "label": "...", "prompt": "...", "required": false, "selectionMode": "single", "quickOptions": ${JSON.stringify(SHOOT_STYLE_OPTIONS)} }
  ],
  "additionalQuestions": [
    { "id": "unique_snake_case_id", "label": "Short title", "question": "Specific personal/background/story/location/proof question needed by a reference beat", "whyNeeded": "1 crisp sentence explaining why this script structure needs this creator detail", "targetBeatIndex": 2, "targetBeatLabel": "Beat label", "quickOptions": ["2-3 concise creator-DNA quick options"], "placeholder": "..." }
  ]
}`
    : `{
  "questions": [
    { "id": "subject", "label": "...", "prompt": "...", "helperText": "...", "required": true, "selectionMode": "text_with_chips", "quickOptions": ["4-5 fresh DNA-tailored sparks"], "placeholder": "..." },
    { "id": "video_goal", "label": "...", "prompt": "...", "required": false, "selectionMode": "single", "quickOptions": ${JSON.stringify(VIDEO_GOAL_OPTIONS)} },
    { "id": "personal_proof", "label": "...", "prompt": "...", "helperText": "...", "required": false, "selectionMode": "text_with_chips", "quickOptions": ["3 DNA-grounded proof chips"], "placeholder": "..." },
    { "id": "hook_angle", "label": "...", "prompt": "...", "helperText": "...", "required": false, "selectionMode": "text_with_chips", "quickOptions": ["4-5 fresh DNA-tailored hook angles"], "placeholder": "..." },
    { "id": "shoot_style", "label": "...", "prompt": "...", "required": false, "selectionMode": "single", "quickOptions": ${JSON.stringify(SHOOT_STYLE_OPTIONS)} }
  ],
  "additionalQuestions": [
    { "id": "unique_snake_case_id", "label": "Short title", "question": "...", "whyNeeded": "...", "targetBeatIndex": 2, "targetBeatLabel": "...", "quickOptions": ["2-3 concise options"], "placeholder": "..." }
  ]
}`;

  const structureContract = params.structureContract ?? null;
  const contractPremiseConstraintBlock = structureContract
    ? [
        'ACTIVE STRUCTURE CONTRACT PREMISE CONSTRAINT (NON-NEGOTIABLE — EVERY Q1 "subject" IDEA SPARK MUST STRICTLY OBEY THIS):',
        `- Active Structure: ${structureContract.structureName} (${structureContract.structureArchetype})`,
        `- Premise Rule: ${structureContract.premiseRule}`,
        `- Tab 1 Question Asked: "${structureContract.premisePromptQuestion}"`,
        `- Beat 1 Opening Mandate: ${structureContract.beat1HookRule}`,
        '- MANDATORY: Every quickOptions spark for Q1 ("subject") MUST fit that exact Premise Rule above. NEVER suggest generic filming tips or generic advice that violates this structure.',
      ].join('\n')
    : '';

  const prompt = `You are a sharp Creative Director generating a fast, DNA-tailored Creative Brief in JSON.

${compactDnaBlock}

MODE: ${
    refreshSparksOnly
      ? 'REFRESH IDEA SPARKS & HOOK ANGLES ONLY (FRESH NON-OVERLAPPING BATCH)'
      : isAdaptMode
        ? 'REFERENCE BLUEPRINT + CREATOR-DNA INTERVIEW + PERSONAL MISSING-CONTEXT QUESTIONS'
        : 'NEW ORIGINAL SCRIPT FROM SCRATCH'
  }
${initialIdea ? `INITIAL CREATOR IDEA: "${initialIdea}"` : ''}
${contractPremiseConstraintBlock}
${refBlock}
${blueprintSummaryForPrompt}
${avoidBlock}

CRITICAL RULES:
1. NEVER ask for niche, tone, gear, or language (already in ACTIVE CREATOR DNA).
2. Write EVERY field strictly in "${brainCtx.dna.contentOutputLanguage}" deeply rooted in this creator's actual Niche (${brainCtx.dna.primaryNiche || 'their field'}), Tone (${brainCtx.dna.toneOfVoice || 'direct'}), Offers (${brainCtx.dna.coreOffers || 'their work'}), and Filming Style (${brainCtx.dna.gearFormat || 'their setup'}).
3. Q1 ("subject") quickOptions (4–5 Idea Sparks) and Q4 ("hook_angle") quickOptions (4–5 hook angles) MUST fuse the creator's exact Creator DNA with ${
    structureContract
      ? `the ACTIVE STRUCTURE CONTRACT Premise Rule ("${structureContract.premiseRule}")`
      : "the reference video's structural mechanic"
  } — concrete, niche-native, personal angles matching the exact structure required. NEVER output generic beginner/productivity clichés ("Biggest beginner mistake to stop doing", "3-step workflow breakdown I use daily") and NEVER repeat anything in the Anti-Repetition Blacklist or copy the reference @handle.
4. ${
    isAdaptMode && !refreshSparksOnly && !structureContract
      ? `ADDITIONAL PERSONAL / MISSING-CONTEXT QUESTIONS ("additionalQuestions"):
   Inspect the reference video's beats against Q1–Q5. Whenever the reference structure depends on personal background, past experiences, specific locations/gear, before/after contrast, client objections, or story details that Q1–Q5 do NOT cover, return 1 to 3 targeted items in "additionalQuestions" (each with id, label, question, whyNeeded, targetBeatIndex, targetBeatLabel, quickOptions). Return [] ONLY if Q1–Q5 genuinely cover every single beat cleanly.`
      : 'Return "additionalQuestions": [].'
  }
5. ZERO taboo words anywhere${
    brainCtx.dna.tabooWords.length > 0
      ? ` (Banned: ${brainCtx.dna.tabooWords.join(', ')})`
      : ''
  }.

Return ONLY valid JSON matching this exact shape (no markdown fences, no commentary):
${jsonShapeExample}`;

  const aiResult = await callAi({
    task: 'questions',
    prompt,
    reasoningOverride: 'low',
    maxOutputTokens: needsBlueprintExtraction ? 3400 : 2200,
    timeoutMs: BRIEF_QUESTIONS_BACKEND_TIMEOUT_MS,
  });

  let referenceBlueprint: BriefReferenceBlueprint | null = null;
  if (isAdaptMode) {
    if (cachedOrProvidedBlueprint) {
      referenceBlueprint = cachedOrProvidedBlueprint;
    } else {
      referenceBlueprint = normalizeReferenceVideoBlueprint(aiResult.referenceBlueprint, {
        signals: refSignals,
        hasAttachedVideoMedia: false,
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

  const rawAdditionalQuestions = Array.isArray(aiResult.additionalQuestions)
    ? aiResult.additionalQuestions
    : aiResult.dynamicQuestions;

  const additionalQuestions =
    isAdaptMode && !refreshSparksOnly && !structureContract
      ? sanitizeDynamicQuestions(
          rawAdditionalQuestions,
          referenceBlueprint,
          brainCtx.dna.tabooWords
        )
      : [];

  return {
    ok: true,
    referenceBlueprint,
    ...(structureContract ? { structureContract } : {}),
    questions,
    additionalQuestions,
    dynamicQuestions: additionalQuestions,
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
  blueprintId?: string;
  blueprintStructure?: BlueprintPromptStructure | null;
  structureContract?: StructureContract | null;
  answers: Record<string, string | string[]>;
  hookResolution: ResolvedHookSelection;
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  mustIncludeLine?: string;
  performanceRulesBlock?: string;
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
    blueprintId,
    blueprintStructure,
    structureContract: explicitContract = null,
    answers,
    hookResolution,
    dynamicQuestions = [],
    dynamicAnswers = {},
    targetDurationSec,
    shootStyle,
    extraDirection = '',
    storyAngleKey,
    storyAngleLabel,
    storyAngleAnswer,
    endingStyle,
    deliveryTone,
    footageReality,
    mustIncludeLine = '',
    performanceRulesBlock = '',
  } = params;

  const [minWords, maxWords] = BRIEF_WORD_BUDGETS[targetDurationSec];
  const subject = extractAnswerString(answers, 'subject');
  const videoGoal = extractAnswerString(answers, 'video_goal');
  const personalProof =
    cleanText(storyAngleAnswer || '', 800) || extractAnswerString(answers, 'personal_proof');
  const resolvedAngleKey: StoryAngleKey | undefined = normalizeStoryAngleKey(storyAngleKey);
  const resolvedAngleSpec = resolvedAngleKey ? STORY_ANGLE_SPECS[resolvedAngleKey] : null;
  const resolvedAngleLabel =
    cleanText(storyAngleLabel || '', 120) ||
    resolvedAngleSpec?.label ||
    'Personal Proof / Real Example';
  const resolvedEnding = normalizeEndingStyleKey(endingStyle);
  const resolvedTone = normalizeDeliveryToneKey(deliveryTone);
  const resolvedFootage = normalizeFootageRealityKey(footageReality);
  const cleanMustInclude = cleanText(mustIncludeLine, 400);
  const compiledBrainBlock = compileBrainPromptBlock(brainCtx);

  const normalizedBp =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

  const resolvedProvenStructure: BlueprintPromptStructure | null =
    blueprintStructure && Array.isArray(blueprintStructure.beats) && blueprintStructure.beats.length > 0
      ? blueprintStructure
      : blueprintId
        ? (() => {
            const found = getProvenScriptBlueprintById(blueprintId);
            return found ? toPromptBlueprintStructure(found) : null;
          })()
        : null;

  const activeContract: StructureContract | null =
    explicitContract && Array.isArray(explicitContract.beatPlan) && explicitContract.beatPlan.length > 0
      ? explicitContract
      : !normalizedBp && blueprintId
        ? (() => {
            const found = getProvenScriptBlueprintById(blueprintId);
            return found ? compileProvenBlueprintContract(found) : null;
          })()
        : null;

  const dynamicSectionLines: string[] = [];
  if (activeContract) {
    dynamicSectionLines.push(
      `STRUCTURE CONTRACT SLOT ANSWERS (ACTIVE ARCHETYPE: ${activeContract.structureName} [${activeContract.structureArchetype}]):`
    );
    for (const slot of activeContract.requiredSlots) {
      const prefixed = `slot_${slot.slotId}`;
      const ans =
        cleanText(dynamicAnswers[prefixed] || dynamicAnswers[slot.slotId] || '', 800) ||
        extractAnswerString(answers, prefixed) ||
        extractAnswerString(answers, slot.slotId) ||
        (slot.isHookSlot ? extractAnswerString(answers, 'hook_angle') : '');
      const beatList = slot.powersBeats.map((n) => `Beat ${n}`).join(', ');
      if (ans) {
        dynamicSectionLines.push(
          `- [${beatList}] ${slot.label} (Rule: ${slot.structuralRule}): "${ans}"`
        );
      } else {
        dynamicSectionLines.push(
          `- [${beatList}] ${slot.label} (Rule: ${slot.structuralRule}): (OPTIONAL SLOT LEFT BLANK — synthesize faithfully from Subject + Creator DNA without inventing fake stats)`
        );
      }
    }
  } else if (dynamicQuestions.length > 0) {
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

  const polishDirectiveLines: string[] = [];
  if (resolvedAngleSpec && personalProof && !activeContract) {
    polishDirectiveLines.push(
      `- STORY ENGINE PIVOT (${resolvedAngleLabel} [${resolvedAngleKey}]): "${personalProof}" — ${resolvedAngleSpec.roleInScript}`
    );
  }
  if (resolvedEnding) {
    polishDirectiveLines.push(`- ${ENDING_STYLE_DIRECTIVES[resolvedEnding].directive}`);
  }
  if (resolvedTone) {
    polishDirectiveLines.push(`- ${DELIVERY_TONE_DIRECTIVES[resolvedTone].directive}`);
  }
  if (resolvedFootage) {
    polishDirectiveLines.push(`- ${FOOTAGE_REALITY_DIRECTIVES[resolvedFootage].directive}`);
  }
  if (cleanMustInclude) {
    polishDirectiveLines.push(
      `- MUST-INCLUDE DETAIL / LINE: Naturally weave this exact detail, line, gear, or moment into the spoken script or visual direction: "${cleanMustInclude}"`
    );
  }
  const polishDirectiveBlock =
    polishDirectiveLines.length > 0
      ? `POLISH, STORY ENGINE & FOOTAGE DIRECTIVES (STRICTLY HONOR EVERY ITEM BELOW):\n${polishDirectiveLines.join('\n')}`
      : '';

  const structureContractBlock = activeContract
    ? [
        `ARCHITECTURAL STRUCTURE CONTRACT (${activeContract.structureName} · Archetype: ${activeContract.structureArchetype}):`,
        `- Premise Rule: ${activeContract.premiseRule}`,
        `- BEAT 1 HOOK RULE (CRITICAL): ${activeContract.beat1HookRule}`,
        `- THINK-IN-ADVANCE REFRAMING MANDATE: NEVER copy-paste loose or off-structure user phrasing verbatim under a beat header! Reframe and elevate every slot answer in "architecturalPlan" first so Beat 1 obeys beat1HookRule and every downstream beat strictly executes its structuralJob & transitionToNext.`,
        `- CONTRACT BEAT PLAN (${activeContract.beatPlan.length} EXACT BEATS — MATCH ORDER, JOBS, TRANSITIONS & WORD BUDGET ~2.4 words/sec):`,
        ...activeContract.beatPlan.map((b) => {
          const targetBeatSec = Math.max(2, Math.round(b.targetWordShare * targetDurationSec));
          const targetBeatWords = Math.max(
            6,
            Math.round(b.targetWordShare * ((minWords + maxWords) / 2))
          );
          return `  ${b.index}. [${b.label}] (${b.timeRange}, ~${targetBeatSec}s, ~${targetBeatWords} words, ${Math.round(b.targetWordShare * 100)}%) — Job: ${b.structuralJob} | Transition -> ${b.transitionToNext} | Forbidden Drift: ${b.forbiddenDrift}`;
        }),
      ].join('\n')
    : '';

  const provenBlueprintBlock =
    !normalizedBp && resolvedProvenStructure
      ? [
          `PROVEN VIRAL SCRIPT BLUEPRINT ARCHITECTURE (${resolvedProvenStructure.name} — FOLLOW EXACTLY BEAT-FOR-BEAT):`,
          `- Ideal Format: ${resolvedProvenStructure.idealFormat} | Retention Hook Mechanic: ${resolvedProvenStructure.retentionHookMechanic}`,
          `- Why This Blueprint Works: ${resolvedProvenStructure.whyItWorks}`,
          `- ORDERED BEAT TIMELINE (${resolvedProvenStructure.beats.length} EXACT BEATS — PRESERVE COUNT, TIMING RATIOS, RETENTION TURNS & AUDIO/VISUAL RHYTHM):`,
          ...resolvedProvenStructure.beats.map((b) => {
            const targetBeatSec = Math.max(2, Math.round((b.durationPct / 100) * targetDurationSec));
            return `  ${b.index}. [${b.label}] (${b.timeRange}, ~${targetBeatSec}s / ${b.durationPct}% runtime) — Retention Psychology: ${b.purpose} | Visual Direction Pattern: ${b.visualDirection} | SFX/Cut Pattern: ${b.audioCue}`;
          }),
        ].join('\n')
      : '';

  const beatCountDirective = activeContract
    ? `Follow the Contract Beat Plan BEAT-FOR-BEAT (${activeContract.beatPlan.length} exact sequential beats in exact order), hitting each beat's structuralJob, transitionToNext, and targetWordShare (~2.4 words/sec total). Set each beat's "referenceBeatLabel" to the EXACT Contract Beat label (${activeContract.beatPlan.map((b) => `"${b.label}"`).join(', ')}). Populate "architecturalPlan" BEFORE finalizing beats so you verify transitions and Beat 1 reframing cleanly.`
    : normalizedBp
      ? `Match the reference beatSkeleton BEAT-FOR-BEAT (${normalizedBp.beatSkeleton.length} sequential beats in exact order), preserving each beat's durationRatio, wordRatio, emotional shift, open loops, pattern interrupts, visual grammar rhythm, and CTA architecture. Set each beat's "referenceBeatLabel" to the EXACT corresponding reference beat label from beatSkeleton.`
      : resolvedProvenStructure
        ? `Match the Proven Viral Blueprint structure BEAT-FOR-BEAT (${resolvedProvenStructure.beats.length} exact sequential beats in exact order), preserving each beat's durationPct timing ratio, retention psychology turn, visual contrast, and SFX/cut rhythm. Set each beat's "referenceBeatLabel" to the EXACT matching blueprint beat label (${resolvedProvenStructure.beats.map((b) => `"${b.label}"`).join(', ')}).`
        : `Output 4 to 6 tightly paced sequential beats (each 3–10 seconds for <=60s or 8–18s for 90s; keep each beat concise <=24 spoken words when duration <=60s).`;

  return `You are a sharp Short-Form Scriptwriter drafting an original, shoot-ready ${targetDurationSec}-second script tailored strictly to this creator's DNA, Creative Brief answers, and Structure Contract.

${compiledBrainBlock}
${performanceRulesBlock ? `\n${performanceRulesBlock}\n` : ''}
CREATIVE BRIEF ANSWERS (NON-NEGOTIABLE SOURCE TRUTH — BUILD AROUND THESE EXACTLY):
- Subject / Core Takeaway: ${subject}
- Video Goal: ${videoGoal || 'Position / Show Expertise'}
${!activeContract ? `- ${resolvedAngleLabel}: ${personalProof || '(grounded in the creator’s actual workflow without fabricating fake stats)'}\n` : ''}- Shoot Style: ${shootStyle}
- Target Duration: ${targetDurationSec} seconds
${extraDirection ? `- Extra Direction from Creator: ${extraDirection}` : ''}

${hookResolution.promptInstruction}

${polishDirectiveBlock}

${dynamicSectionLines.join('\n')}

${[structureContractBlock, refBlueprintBlock || provenBlueprintBlock].filter(Boolean).join('\n\n')}

STRICT WRITING, PACING & COMPLETENESS RULES:
1. Spoken word budget: calibrate total spoken words across ALL beats combined to ${minWords}–${maxWords} words (~2.4 words/sec for ${targetDurationSec}s).
2. Beats & Structural Fidelity: ${beatCountDirective} Integer startSec and endSec must start at 0 and sum cleanly to ${targetDurationSec}.
3. Think-in-Advance Architecture: Include an "architecturalPlan" object explaining how each user slot answer maps into the target beats and how Beat 1 was reframed to guarantee it executes beat1HookRule natively—never paste off-structure phrasing verbatim!
4. Natural human voice: write word-for-word spokenText strictly in "${brainCtx.dna.contentOutputLanguage}" matching "${brainCtx.dna.toneOfVoice || 'direct conversational clarity'}". ZERO corporate/AI clichés ("In today's fast-paced world", "Let's dive in", "Game-changer", "Unlock", "Secret sauce").
5. ZERO PLACEHOLDERS OR STUBS: Never write "[insert ...]", "[your ...]", "Rewrite your opening hook", "Core points from reference", "Tight 2-second cuts with crisp visual proof", "Save this breakdown for your next shoot", "Inspired by @", or duplicate episodeGoal verbatim inside any beat's spokenText.
6. Every single beat MUST include concrete non-empty:
   - label (e.g. "Visual Hook", "Tension Setup", "Proof Beat", "Payoff & CTA")
   - referenceBeatLabel (${activeContract ? 'exact matching label from contract.beatPlan' : normalizedBp ? 'exact matching beat label from reference beatSkeleton' : resolvedProvenStructure ? 'exact matching beat label from proven blueprint' : 'concise structural role label'})
   - spokenText (exact spoken lines)
   - deliveryNote (pacing, pause, vocal emphasis, or eye-line cue aligned to reference tonalRegister)
   - visualDirection (concrete shootable shot & B-roll direction reflecting reference visualGrammar using ONLY saved gear: "${brainCtx.dna.gearFormat || 'smartphone + natural light'}")
   - audioOrCutCue (explicit SFX / edit transition trigger reflecting reference cutRhythm & audioSfxMusicCues)
   - onScreenText (2–6 crisp uppercase words matching reference onScreenTextUsage)
7. studioSetup:
   - framingLighting: specific framing and lighting setup matching "${brainCtx.dna.gearFormat || 'creator owned setup'}" (NEVER "Tight 2-second cuts with crisp visual proof").
   - bRollNeeded: list 3 to 5 specific shootable B-roll shots supporting the subject (NEVER paste an Instagram URL or "Reference cut rhythm from @").
8. activeOnScreenHook + 3 distinct hookAlternatives (original, mobile-readable, zero banned words).
9. socialCaption: paste-ready Instagram/Reels caption in "${brainCtx.dna.contentOutputLanguage}" matching their voice & core offer, with clean takeaway bullets + CTA + 3-5 relevant hashtags (NEVER "Inspired by @" or copied reference caption text).
${
    brainCtx.dna.tabooWords.length > 0
      ? `10. TABOO WORDS (STRICTLY FORBIDDEN ANYWHERE): ${brainCtx.dna.tabooWords.join(', ')}`
      : ''
  }`;
}

function normalizeAndPackScriptFromAi(params: {
  rawAi: Record<string, unknown>;
  brainCtx: CreatorBrainContext;
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  blueprintId?: string;
  blueprintStructure?: BlueprintPromptStructure | null;
  structureContract?: StructureContract | null;
  answers: Record<string, string | string[]>;
  hookSelectionMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
  dynamicQuestions?: BriefDynamicQuestion[];
  dynamicAnswers?: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  mustIncludeLine?: string;
}): GeneratedBriefScript {
  const {
    rawAi,
    brainCtx,
    mode,
    referenceReel,
    referenceBlueprint,
    blueprintId,
    blueprintStructure,
    structureContract,
    answers,
    hookSelectionMode,
    selectedHookBankItem,
    dynamicQuestions,
    dynamicAnswers,
    targetDurationSec,
    shootStyle,
    extraDirection,
    storyAngleKey,
    storyAngleLabel,
    storyAngleAnswer,
    endingStyle,
    deliveryTone,
    footageReality,
    mustIncludeLine,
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
    ...(blueprintId ? { blueprintId } : {}),
    ...(blueprintStructure ? { blueprintStructure } : {}),
    ...(structureContract ? { structureContract, structureArchetype: structureContract.structureArchetype } : {}),
    answers,
    ...(hookSelectionMode ? { hookSelectionMode } : {}),
    ...(selectedHookBankItem ? { selectedHookBankItem } : {}),
    ...(dynamicQuestions && dynamicQuestions.length > 0
      ? { additionalQuestions: dynamicQuestions, dynamicQuestions }
      : {}),
    ...(dynamicAnswers && Object.keys(dynamicAnswers).length > 0 ? { dynamicAnswers } : {}),
    targetDurationSec,
    ...(shootStyle ? { shootStyle } : {}),
    ...(extraDirection ? { extraDirection } : {}),
    ...(storyAngleKey ? { storyAngleKey } : {}),
    ...(storyAngleLabel ? { storyAngleLabel } : {}),
    ...(storyAngleAnswer ? { storyAngleAnswer } : {}),
    ...(endingStyle ? { endingStyle } : {}),
    ...(deliveryTone ? { deliveryTone } : {}),
    ...(footageReality ? { footageReality } : {}),
    ...(mustIncludeLine ? { mustIncludeLine } : {}),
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
    ...(structureContract
      ? {
          structureArchetype: structureContract.structureArchetype,
          structureContract,
        }
      : {}),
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

  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: subject,
        goalHint: videoGoal || subject,
        formatHint: shootStyle,
        creatorDna: creatorDnaInput,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: subject,
        goalHint: videoGoal || subject,
        formatHint: shootStyle,
        creatorDna: creatorDnaInput,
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

  const incomingExtraQuestions =
    Array.isArray(params.additionalQuestions) && params.additionalQuestions.length > 0
      ? params.additionalQuestions
      : params.dynamicQuestions || [];

  const sanitizedDynamicQuestions = sanitizeDynamicQuestions(
    incomingExtraQuestions,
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

  const resolvedStoryAngleKey = normalizeStoryAngleKey(params.storyAngleKey);
  const resolvedStoryAngleLabel =
    cleanText(params.storyAngleLabel || '', 120) ||
    (resolvedStoryAngleKey ? STORY_ANGLE_SPECS[resolvedStoryAngleKey].label : undefined);
  const resolvedStoryAngleAnswer =
    cleanText(params.storyAngleAnswer || '', 800) ||
    extractAnswerString(params.answers, 'personal_proof') ||
    undefined;
  const resolvedEndingStyle = normalizeEndingStyleKey(params.endingStyle);
  const resolvedDeliveryTone = normalizeDeliveryToneKey(params.deliveryTone);
  const resolvedFootageReality = normalizeFootageRealityKey(params.footageReality);
  const resolvedMustIncludeLine = cleanText(params.mustIncludeLine || '', 400) || undefined;

  const listPerfFn =
    deps.listVerifiedPerformanceRulesFn ??
    ((p: { userId: string; profileId: string; limit: number }) => listVerifiedPerformanceRules(p));
  const verifiedPerfRules = await listPerfFn({
    userId,
    profileId,
    limit: 5,
  }).catch(() => [] as EpisodicMemoryRow[]);
  const performanceRulesBlock = formatPerformanceRulesPromptBlock(verifiedPerfRules, 5);

  const normalizedProvenStructure =
    params.blueprintStructure &&
    Array.isArray(params.blueprintStructure.beats) &&
    params.blueprintStructure.beats.length > 0
      ? params.blueprintStructure
      : params.blueprintId
        ? (() => {
            const found = getProvenScriptBlueprintById(params.blueprintId);
            return found ? toPromptBlueprintStructure(found) : null;
          })()
        : null;
  const normalizedBlueprintId =
    cleanText(params.blueprintId || '', 80) ||
    normalizedProvenStructure?.blueprintId ||
    undefined;

  const resolvedStructureContract: StructureContract | null =
    params.structureContract &&
    Array.isArray(params.structureContract.beatPlan) &&
    params.structureContract.beatPlan.length > 0
      ? params.structureContract
      : !normalizedBlueprint && normalizedBlueprintId
        ? (() => {
            const found = getProvenScriptBlueprintById(normalizedBlueprintId);
            return found ? compileProvenBlueprintContract(found) : null;
          })()
        : null;

  const basePrompt = buildScriptGenerationPrompt({
    brainCtx,
    performanceRulesBlock,
    mode: params.mode,
    referenceReel: params.referenceReel,
    referenceBlueprint: normalizedBlueprint,
    blueprintId: normalizedBlueprintId,
    blueprintStructure: normalizedProvenStructure,
    structureContract: resolvedStructureContract,
    answers: params.answers,
    hookResolution,
    dynamicQuestions: sanitizedDynamicQuestions,
    dynamicAnswers: cleanDynamicAnswers,
    targetDurationSec,
    shootStyle,
    extraDirection,
    storyAngleKey: resolvedStoryAngleKey,
    storyAngleLabel: resolvedStoryAngleLabel,
    storyAngleAnswer: resolvedStoryAngleAnswer,
    endingStyle: resolvedEndingStyle,
    deliveryTone: resolvedDeliveryTone,
    footageReality: resolvedFootageReality,
    mustIncludeLine: resolvedMustIncludeLine,
  });

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      architecturalPlan: {
        type: Type.OBJECT,
        properties: {
          beat1ReframingNote: { type: Type.STRING },
          transitions: { type: Type.STRING },
        },
      },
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

  const routeDeadlineMs = Date.now() + SCRIPT_GENERATE_ROUTE_BUDGET_MS;

  const rawAttempt1 = await callAi({
    task: 'script-generate',
    prompt: basePrompt,
    responseSchema,
    maxOutputTokens: 8192,
    timeoutMs: SCRIPT_GENERATE_ATTEMPT_TIMEOUT_MS,
  });

  let candidateScript = normalizeAndPackScriptFromAi({
    rawAi: rawAttempt1,
    brainCtx,
    mode: params.mode,
    referenceReel: params.referenceReel,
    referenceBlueprint: normalizedBlueprint,
    blueprintId: normalizedBlueprintId,
    blueprintStructure: normalizedProvenStructure,
    structureContract: resolvedStructureContract,
    answers: params.answers,
    hookSelectionMode: hookResolution.mode,
    selectedHookBankItem:
      hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
    dynamicQuestions: sanitizedDynamicQuestions,
    dynamicAnswers: cleanDynamicAnswers,
    targetDurationSec,
    shootStyle,
    extraDirection,
    storyAngleKey: resolvedStoryAngleKey,
    storyAngleLabel: resolvedStoryAngleLabel,
    storyAngleAnswer: resolvedStoryAngleAnswer,
    endingStyle: resolvedEndingStyle,
    deliveryTone: resolvedDeliveryTone,
    footageReality: resolvedFootageReality,
    mustIncludeLine: resolvedMustIncludeLine,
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

    // Run lightweight validation repair on fast Vertex AI gemini-3.8-flash (low)
    // within the remaining 110s route budget instead of stacking a second heavy gemini-4-hydrogen pass.
    const remainingRouteMs = Math.max(
      SCRIPT_GENERATE_REPAIR_MIN_TIMEOUT_MS,
      Math.min(45_000, routeDeadlineMs - Date.now())
    );

    const rawAttempt2 = await callAi({
      task: 'script-generate',
      prompt: correctivePrompt,
      responseSchema,
      reasoningOverride: 'minimal',
      maxOutputTokens: 8192,
      timeoutMs: remainingRouteMs,
    });

    candidateScript = normalizeAndPackScriptFromAi({
      rawAi: rawAttempt2,
      brainCtx,
      mode: params.mode,
      referenceReel: params.referenceReel,
      referenceBlueprint: normalizedBlueprint,
      blueprintId: normalizedBlueprintId,
      blueprintStructure: normalizedProvenStructure,
      structureContract: resolvedStructureContract,
      answers: params.answers,
      hookSelectionMode: hookResolution.mode,
      selectedHookBankItem:
        hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
      dynamicQuestions: sanitizedDynamicQuestions,
      dynamicAnswers: cleanDynamicAnswers,
      targetDurationSec,
      shootStyle,
      extraDirection,
      storyAngleKey: resolvedStoryAngleKey,
      storyAngleLabel: resolvedStoryAngleLabel,
      storyAngleAnswer: resolvedStoryAngleAnswer,
      endingStyle: resolvedEndingStyle,
      deliveryTone: resolvedDeliveryTone,
      footageReality: resolvedFootageReality,
      mustIncludeLine: resolvedMustIncludeLine,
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

  // Stage 2 & bounded Stage 3 Grounded Rubric Critic Gate + Score-Gate Rollback
  const remainingForCriticMs = routeDeadlineMs - Date.now();
  const criticOutcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: candidateScript,
      structureContract: resolvedStructureContract,
      targetDurationSec,
      tabooWords: brainCtx.dna.tabooWords,
      toneOfVoice: brainCtx.dna.toneOfVoice,
      creatorNiche: brainCtx.dna.primaryNiche,
      remainingRouteBudgetMs: remainingForCriticMs,
      applySurgicalRevisionToScript: (rawRevAi, base) => {
        const revBeatsRaw = Array.isArray(rawRevAi.beats) ? rawRevAi.beats : [];
        if (revBeatsRaw.length === 0) return base;
        const nextTimeline = base.timeline.map((origBeat, idx) => {
          const rec = asRecord(revBeatsRaw[idx]);
          if (!rec) return origBeat;
          const nextSpoken = cleanText(rec.spokenText ?? rec.spokenScript, 1500);
          const nextVisual = cleanText(rec.visualDirection ?? rec.visualCue, 400);
          return {
            ...origBeat,
            ...(nextSpoken ? { spokenScript: nextSpoken } : {}),
            ...(nextVisual ? { visualCue: nextVisual } : {}),
          };
        });
        const nextFullSpoken = nextTimeline
          .map((b) => b.spokenScript)
          .filter(Boolean)
          .join(' ')
          .trim();
        const nextSections: ScriptSectionItem[] = nextTimeline.map((b) => ({
          label: b.section,
          timecode: b.timeSegment,
          spoken_line: b.spokenScript,
          visual_cue: b.visualCue,
          delivery_note: b.deliveryNote,
          ...(b.referenceBeatLabel ? { referenceBeatLabel: b.referenceBeatLabel } : {}),
        }));
        return {
          ...base,
          timeline: nextTimeline,
          sections: nextSections,
          full_spoken_script: nextFullSpoken || base.full_spoken_script,
        };
      },
      validateRevisedScript: (candidate) =>
        validateGeneratedScriptOutput({
          script: candidate as unknown as Record<string, unknown>,
          mode: params.mode,
          referenceReel: params.referenceReel,
          answers: params.answers,
          tabooWords: brainCtx.dna.tabooWords,
        }).valid,
    },
    deps.criticDeps || {}
  );

  candidateScript = criticOutcome.finalScript;
  const initialAiBeatsSnapshot: InitialAiBeatSnapshot[] = candidateScript.timeline.map(
    (beat, idx) => ({
      index: idx + 1,
      label: beat.section,
      spokenScript: beat.spokenScript,
    })
  );

  candidateScript = {
    ...candidateScript,
    ...(resolvedStructureContract
      ? {
          structureArchetype: resolvedStructureContract.structureArchetype,
          structureContract: resolvedStructureContract,
        }
      : {}),
    qualityAudit: criticOutcome.qualityAudit,
    initialAiBeatsSnapshot,
  };

  return {
    script: candidateScript,
    validationPassed: true,
    retriedForValidation,
  };
}

function buildDeterministicIdeaLockedSparksFallback(params: {
  idea: string;
  angleKey: StoryAngleKey;
  deliveryFormat: string;
  videoGoal: string;
  excludeSet: Set<string>;
}): { hooks: string[]; angleSuggestions: string[] } {
  const shortIdea = params.idea.replace(/[.?!]+$/, '').trim().slice(0, 88);
  const hookCandidates = [
    `Everyone gets "${shortIdea}" backwards on their first try.`,
    `I almost skipped the moment that made "${shortIdea}" click.`,
    `Here is what actually changed once I slowed down on "${shortIdea}".`,
    `If you are still forcing "${shortIdea}" the usual way, watch this first.`,
    `The quiet detail inside "${shortIdea}" nobody talks about until after.`,
  ];

  const angleMap: Record<StoryAngleKey, string[]> = {
    turning_point: [
      `The exact shift when "${shortIdea}" stopped feeling forced and started clicking`,
      `The one simple rule I now follow every time I approach "${shortIdea}"`,
      `What changed my mind mid-way through "${shortIdea}"`,
      `Why doing half as much on "${shortIdea}" produced a cleaner result`,
    ],
    visual_proof: [
      `Side-by-side clip showing the difference before and after fixing "${shortIdea}"`,
      `Raw unedited clip from "${shortIdea}" vs the final cut`,
      `Real timeline breakdown of how "${shortIdea}" actually played out`,
      `Close-up visual receipt proving why "${shortIdea}" worked`,
    ],
    friction_mistake: [
      `The awkward mistake I made early on with "${shortIdea}" before catching it`,
      `What went sideways right in the middle of "${shortIdea}"`,
      `The hidden friction almost everyone hits with "${shortIdea}"`,
      `Why trying to make "${shortIdea}" look perfect almost ruined it`,
    ],
    debatable_take: [
      `Unpopular take: most popular advice on "${shortIdea}" makes it worse`,
      `Doing "${shortIdea}" slower beats trying to optimize every second`,
      `You do not need fancy gear or rigid rules to pull off "${shortIdea}"`,
      `Half of creators swear by over-planning "${shortIdea}"—I think that kills the moment`,
    ],
  };

  const filterFresh = (items: string[]) => {
    const fresh = items.filter((item) => !params.excludeSet.has(item.toLowerCase()));
    return (fresh.length >= 3 ? fresh : items).slice(0, 4);
  };

  return {
    hooks: filterFresh(hookCandidates),
    angleSuggestions: filterFresh(angleMap[params.angleKey] || angleMap.visual_proof),
  };
}

/**
 * Fast, idea-locked Tab 2 sparks generator strictly routed to Vertex AI `gemini-3.8-flash` (`low` thinking)
 * with a 12s timeout and deterministic idea-locked fallback so Tab 2 suggestions ALWAYS match the exact Idea
 * chosen on Tab 1 and never leak off-topic prompts or unhandled abort errors.
 */
export async function generateIdeaLockedBriefSparks(
  params: GenerateIdeaLockedBriefSparksParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<BriefSparksResponse> {
  const startedAt = Date.now();
  const idea = cleanText(params.idea, 320);
  if (!idea) {
    throw new Error('idea is required to generate idea-locked sparks.');
  }

  const userId = cleanText(params.userId || 'local-user', 128) || 'local-user';
  const profileId = cleanText(params.profileId || 'default', 120) || 'default';
  const targetLength =
    normalizeBriefDurationSec(params.targetLength) ?? DEFAULT_BRIEF_DURATION_SEC;
  const deliveryFormat = cleanText(params.deliveryFormat || '', 120) || 'Talking Head + B-Roll';
  const videoGoal = cleanText(params.videoGoal || '', 120) || 'Position / Show Expertise';
  const angleKey: StoryAngleKey = normalizeStoryAngleKey(params.angleKey) || 'visual_proof';
  const angleSpec = STORY_ANGLE_SPECS[angleKey];

  const excludeSuggestions = Array.isArray(params.excludeSuggestions)
    ? params.excludeSuggestions
        .map((s) => cleanText(s, 180))
        .filter(Boolean)
        .slice(0, 24)
    : [];
  const excludeSet = new Set(excludeSuggestions.map((s) => s.toLowerCase()));

  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: idea,
        formatHint: deliveryFormat,
        goalHint: videoGoal,
        creatorDna: creatorDnaInput,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: idea,
        formatHint: deliveryFormat,
        goalHint: videoGoal,
        creatorDna: creatorDnaInput,
      });

  const compactDnaBlock = buildCompactBriefDnaBlock(brainCtx);
  const tabooWords = brainCtx.dna.tabooWords || [];
  const listPerfFn =
    deps.listVerifiedPerformanceRulesFn ??
    ((p: { userId: string; profileId: string; limit: number }) => listVerifiedPerformanceRules(p));
  const verifiedPerfRules = await listPerfFn({
    userId,
    profileId,
    limit: 5,
  }).catch(() => [] as EpisodicMemoryRow[]);
  const performanceRulesBlock = formatPerformanceRulesPromptBlock(verifiedPerfRules, 5);

  const contractHookRule = params.structureContract?.beat1HookRule
    ? `\nACTIVE STRUCTURE CONTRACT BEAT 1 RULE: ${params.structureContract.beat1HookRule}\nPREMISE RULE: ${params.structureContract.premiseRule}`
    : '';

  const prompt = `You are a sharp short-form story producer generating ultra-fast, IDEA-LOCKED suggestions for Tab 2 of a video brief.

${compactDnaBlock}
${performanceRulesBlock ? `\n${performanceRulesBlock}\n` : ''}
LOCKED TAB 1 BRIEF CONTEXT (100% MANDATORY — STAY STRICTLY ON THIS EXACT IDEA):
- Exact Video Idea: "${idea}"
- Target Length: ${targetLength}s
- Delivery Format: ${deliveryFormat}
- Video Goal: ${videoGoal}
- Active Story Angle (${angleSpec.label}): "${angleSpec.question}"${contractHookRule}
${
  excludeSuggestions.length > 0
    ? `- DO NOT REPEAT OR CLOSELY PARAPHRASE ANY OF THESE PREVIOUSLY SHOWN SUGGESTIONS:\n${excludeSuggestions.map((s) => `  * ${s}`).join('\n')}`
    : ''
}

TASK:
Return ONLY valid JSON with this exact shape:
{
  "hooks": ["3 to 4 crisp, scroll-stopping opening hooks (<= 16 words each) 100% locked to the Exact Video Idea above"],
  "angleSuggestions": ["3 to 4 concrete, specific answers (<= 20 words each) to the Active Story Angle question above, 100% locked to the Exact Video Idea above"]
}

STRICT RULES:
1. EVERY SINGLE hook and angleSuggestion MUST explicitly connect to "${idea}". NEVER drift into unrelated niches, gym/fitness clichés, or generic advice.
2. Match the creator's Tone of Voice and write strictly in "${brainCtx.dna.contentOutputLanguage || 'English'}".
3. Zero placeholders like "[insert ...]", zero generic labels like "Contrarian myth-bust" or "Side-by-side comparison"—write real usable lines/beats.
${tabooWords.length > 0 ? `4. NEVER use these taboo words: ${tabooWords.join(', ')}.` : ''}`;

  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  const sanitizeList = (raw: unknown, maxItems = 4): string[] => {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const cleaned = cleanText(
        tabooWords.length > 0
          ? sanitizeTabooWordsDeterministic(String(item || ''), tabooWords).text
          : String(item || ''),
        180
      );
      if (!cleaned || cleaned.length < 8) continue;
      if (PLACEHOLDER_BRACKET_REGEX.test(cleaned)) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower) || excludeSet.has(lower)) continue;
      seen.add(lower);
      out.push(cleaned);
      if (out.length >= maxItems) break;
    }
    return out;
  };

  try {
    const raw = await callAi({
      task: 'sparks',
      prompt,
      reasoningOverride: 'minimal',
      maxOutputTokens: 1024,
      timeoutMs: BRIEF_SPARKS_TIMEOUT_MS,
    });

    const hooks = sanitizeList(raw?.hooks, 4);
    const angleSuggestions = sanitizeList(raw?.angleSuggestions, 4);

    if (hooks.length >= 2 && angleSuggestions.length >= 2) {
      return {
        ok: true,
        hooks,
        angleSuggestions,
        angleKey,
        usedFallback: false,
        latencyMs: Date.now() - startedAt,
      };
    }

    const fallback = buildDeterministicIdeaLockedSparksFallback({
      idea,
      angleKey,
      deliveryFormat,
      videoGoal,
      excludeSet,
    });
    return {
      ok: true,
      hooks: hooks.length >= 2 ? hooks : fallback.hooks,
      angleSuggestions:
        angleSuggestions.length >= 2 ? angleSuggestions : fallback.angleSuggestions,
      angleKey,
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn(
      `[scriptBriefService] generateIdeaLockedBriefSparks fallback used after ${Date.now() - startedAt}ms:`,
      err instanceof Error ? err.message : String(err)
    );
    const fallback = buildDeterministicIdeaLockedSparksFallback({
      idea,
      angleKey,
      deliveryFormat,
      videoGoal,
      excludeSet,
    });
    return {
      ok: true,
      hooks: fallback.hooks,
      angleSuggestions: fallback.angleSuggestions,
      angleKey,
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  }
}

function buildDeterministicSlotSuggestionsFallback(params: {
  idea: string;
  structureContract: StructureContract;
  excludeBySlot?: Record<string, string[]>;
}): Record<string, string[]> {
  const shortIdea = params.idea.replace(/[.?!]+$/, '').trim().slice(0, 76);
  const out: Record<string, string[]> = {};
  for (const slot of params.structureContract.requiredSlots) {
    const excludeSet = new Set(
      (params.excludeBySlot?.[slot.slotId] || []).map((x) => x.trim().toLowerCase())
    );
    const candidates = slot.isHookSlot
      ? [
          `I tested "${shortIdea}" under strict daily rules so you can see the honest numbers first.`,
          `What happened when I forced "${shortIdea}" without any shortcuts for 14 straight tries.`,
          `Watch what broke the moment I started "${shortIdea}"—before the real turnaround hit.`,
        ]
      : slot.powersBeats.includes(params.structureContract.beatPlan.length)
        ? [
            `One tiny variable flipped everything on "${shortIdea}"—save this takeaway before trying yours.`,
            `Honest verdict after "${shortIdea}": worth copying only if your baseline pacing is already solid.`,
            `Skip the bloated version—use this stripped-down takeaway from "${shortIdea}" instead.`,
          ]
        : [
            `Midway through "${shortIdea}", pacing dropped hard until I cut the slow context completely.`,
            `Strict rule that exposed the real gap in "${shortIdea}": identical format, zero shortcuts.`,
            `Before fixing "${shortIdea}", the obvious tweak actually backfired and stalled results.`,
          ];
    const filtered = candidates.filter((c) => !excludeSet.has(c.toLowerCase()));
    out[slot.slotId] = (filtered.length >= 2 ? filtered : candidates).slice(0, 3);
  }
  return out;
}

/**
 * Generates 3-4 idea-locked & structure-rule-locked chip suggestions per slot
 * in `structureContract.requiredSlots` using Vertex AI `gemini-3.8-flash` (`low` thinking, 10s timeout)
 * + Brain V2 Hand 4B `listVerifiedPerformanceRules` injection + deterministic fallback.
 */
export async function generateDynamicSlotSuggestions(
  params: GenerateDynamicSlotSuggestionsParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<SlotSuggestionsResponse> {
  const startedAt = Date.now();
  const idea = cleanText(params.idea, 320);
  if (!idea) {
    throw new Error('idea is required to generate dynamic slot suggestions.');
  }
  if (
    !params.structureContract ||
    !Array.isArray(params.structureContract.requiredSlots) ||
    params.structureContract.requiredSlots.length === 0
  ) {
    throw new Error('structureContract with requiredSlots is required.');
  }

  const userId = cleanText(params.userId || 'local-user', 128) || 'local-user';
  const profileId = cleanText(params.profileId || 'default', 120) || 'default';
  const targetLength =
    normalizeBriefDurationSec(params.targetLength) ?? DEFAULT_BRIEF_DURATION_SEC;
  const deliveryFormat = cleanText(params.deliveryFormat || '', 120) || 'Talking Head + B-Roll';
  const videoGoal = cleanText(params.videoGoal || '', 120) || 'Position / Show Expertise';
  const contract = params.structureContract;

  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  const brainCtx = deps.buildBrainContextFn
    ? await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: idea,
        formatHint: deliveryFormat,
        goalHint: videoGoal,
        creatorDna: creatorDnaInput,
      })
    : await buildBrainContext({
        userId,
        profileId,
        taskType: 'script_studio',
        topicHint: idea,
        formatHint: deliveryFormat,
        goalHint: videoGoal,
        creatorDna: creatorDnaInput,
      });

  const compactDnaBlock = buildCompactBriefDnaBlock(brainCtx);
  const tabooWords = brainCtx.dna.tabooWords || [];
  const listPerfFn =
    deps.listVerifiedPerformanceRulesFn ??
    ((p: { userId: string; profileId: string; limit: number }) => listVerifiedPerformanceRules(p));
  const verifiedPerfRules = await listPerfFn({
    userId,
    profileId,
    limit: 5,
  }).catch(() => [] as EpisodicMemoryRow[]);
  const performanceRulesBlock = formatPerformanceRulesPromptBlock(verifiedPerfRules, 5);

  const slotsPromptBlock = contract.requiredSlots
    .map(
      (s, i) =>
        `${i + 1}. slotId="${s.slotId}" | Label="${s.label}" | Powers=${s.powersBeats.map((b) => `Beat ${b}`).join(',')} | isHookSlot=${s.isHookSlot}\n   Question: "${s.question}"\n   Structural Rule: "${s.structuralRule}"${
          Array.isArray(params.excludeBySlot?.[s.slotId]) &&
          (params.excludeBySlot?.[s.slotId]?.length ?? 0) > 0
            ? `\n   Avoid repeating: ${params.excludeBySlot?.[s.slotId]?.slice(0, 8).join(' | ')}`
            : ''
        }`
    )
    .join('\n');

  const prompt = `You are a Sharp Short-Form Creative Producer generating Tab 2 dynamic slot chips that 100% obey BOTH the Creator's locked Tab 1 Idea AND the StructureContract's hidden structural rules.

${compactDnaBlock}
${performanceRulesBlock ? `\n${performanceRulesBlock}\n` : ''}
ACTIVE STRUCTURE CONTRACT: ${contract.structureName} (${contract.structureArchetype})
- Premise Rule: ${contract.premiseRule}
- Beat 1 Hook Rule: ${contract.beat1HookRule}

LOCKED TAB 1 BRIEF CONTEXT:
- Exact Idea: "${idea}"
- Target Length: ${targetLength}s | Delivery Format: ${deliveryFormat} | Video Goal: ${videoGoal}

SLOTS TO FILL (GENERATE 3 TO 4 CONCRETE SUGGESTIONS FOR EACH slotId):
${slotsPromptBlock}

OUTPUT STRICT JSON ONLY:
{
  "slotSuggestions": {
${contract.requiredSlots.map((s) => `    "${s.slotId}": ["3-4 distinct concrete ideas/angles <= 22 words matching ${s.slotId} structuralRule"]`).join(',\n')}
  }
}

RULES:
1. Every suggestion MUST combine the creator's Exact Idea ("${idea}") WITH that specific slot's Structural Rule (and Beat 1 Hook Rule when isHookSlot=true).
2. Zero cross-slot repetition—each slot drives different beats.
3. Zero bracket placeholders like "[insert ...]"; write real usable phrasing in "${brainCtx.dna.contentOutputLanguage || 'English'}".
${tabooWords.length > 0 ? `4. BANNED WORDS: ${tabooWords.join(', ')}` : ''}`;

  const fallbackMap = buildDeterministicSlotSuggestionsFallback({
    idea,
    structureContract: contract,
    excludeBySlot: params.excludeBySlot,
  });

  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;

  try {
    const raw = await callAi({
      task: 'slot-suggestions',
      prompt,
      reasoningOverride: 'low',
      maxOutputTokens: 1600,
      timeoutMs: 10_000,
    });

    const rawMap = asRecord(raw?.slotSuggestions) || asRecord(raw) || {};
    const finalMap: Record<string, string[]> = {};
    let populatedCount = 0;

    for (const slot of contract.requiredSlots) {
      const excludeSet = new Set(
        (params.excludeBySlot?.[slot.slotId] || []).map((x) => x.trim().toLowerCase())
      );
      const rawItems = Array.isArray(rawMap[slot.slotId]) ? (rawMap[slot.slotId] as unknown[]) : [];
      const cleanItems: string[] = [];
      const seen = new Set<string>();
      for (const item of rawItems) {
        const cleaned = cleanText(
          tabooWords.length > 0
            ? sanitizeTabooWordsDeterministic(String(item || ''), tabooWords).text
            : String(item || ''),
          180
        );
        if (!cleaned || cleaned.length < 8 || PLACEHOLDER_BRACKET_REGEX.test(cleaned)) continue;
        const lower = cleaned.toLowerCase();
        if (seen.has(lower) || excludeSet.has(lower)) continue;
        seen.add(lower);
        cleanItems.push(cleaned);
        if (cleanItems.length >= 4) break;
      }
      if (cleanItems.length >= 2) {
        finalMap[slot.slotId] = cleanItems;
        populatedCount += 1;
      } else {
        finalMap[slot.slotId] = fallbackMap[slot.slotId] || [];
      }
    }

    return {
      ok: true,
      slotSuggestions: finalMap,
      usedFallback: populatedCount === 0,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.warn(
      `[scriptBriefService] generateDynamicSlotSuggestions fallback used after ${Date.now() - startedAt}ms:`,
      err instanceof Error ? err.message : String(err)
    );
    return {
      ok: true,
      slotSuggestions: fallbackMap,
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  }
}
