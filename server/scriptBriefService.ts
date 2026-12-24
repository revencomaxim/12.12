import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  FAST_STRUCTURED_LITE_MODEL,
  safeStructuredCall,
  type AiRouterModel,
} from '../src/services/aiRouter.ts';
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
  buildAiLanguageDirective,
  getRequestUiLanguage,
} from './requestLanguage.ts';
import {
  getUiLanguageMeta,
  normalizeUiLanguage,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';
import {
  estimateDurationSecFromTranscript,
  formatBreakdownBeatLine,
  isValidCachedReelAiBreakdown,
  normalizeReelAiBreakdown,
  type ReelAiBreakdown,
  type ReelDeepAnalysisJson,
} from '../src/types/reelsFeed.ts';
import {
  analyzeReelWithAi,
  ensureReelTranscript,
} from '../src/services/reelsDatabaseService.ts';
import {
  getFormatAdaptProfile,
  isDeepVisualAdaptFormatId,
  isShotListFormatId,
  isSilentShotListMode,
  normalizeBeforeAfterRevealMode,
  normalizeCinematicAudioMode,
  normalizeComparisonMode,
  normalizeInterviewMode,
  normalizeListicleMode,
  normalizePovStyleMode,
  normalizeSkitMode,
  normalizeStorytellingMode,
  normalizeTutorialMode,
  normalizeVoiceoverToneMode,
  resolveFormatDeliverableType,
  resolveReelAdaptFormatId,
} from '../src/utils/formatAdaptRegistry.ts';
import {
  isVideoRadarFormatId,
  type VideoRadarFormatId,
} from '../src/utils/videoRadarFormats.ts';
import {
  allocateVisualCutTimestamps,
  buildDeepFormatStage1Prompt,
  CINEMATIC_SHOT_LIST_RESPONSE_SCHEMA,
  extractExpressFormatInputs,
  validateDeepFormatOutput,
} from './formatAdaptRegistry.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { formatBeatForReadability } from '../src/utils/scriptLineFormatter.ts';
import {
  getScriptLearningContext,
  inferStructureArchetype,
} from './scriptPlaybookService.ts';
import {
  listVerifiedPerformanceRules,
  formatPerformanceRulesPromptBlock,
} from '../src/services/brain/performanceLearningService.ts';
import type { EpisodicMemoryRow } from '../src/services/brain/agentMemoryService.ts';
import {
  compileProvenBlueprintByIdContract,
} from '../src/utils/provenStructureContract.ts';
import {
  compileStructureContract,
  scaleBeatPlanToDuration,
  stripQuotedSourcePhrases,
  type CompileStructureContractDeps,
  type CompileStructureContractInput,
  type CompileStructureContractResult,
} from './structureCompilerService.ts';
import {
  getProvenScriptBlueprintById,
  toPromptBlueprintStructure,
} from '../src/data/provenScriptBlueprints.ts';
import {
  normalizeScriptClockTimestamps,
  runCriticAndBoundedRevisionGate,
  type ScriptCriticServiceDeps,
} from './scriptCriticService.ts';
import type { ScriptLearningContext } from '../src/types/scriptPlaybook.ts';
import type {
  AgentScriptFormat,
  ProductionFormat,
  ScriptBlueprint,
  ScriptSectionItem,
  TextHookOption,
  TextHookStyle,
  TimelineBeat,
} from '../src/types/script.ts';
import {
  formatSelectedConceptPromptBlock,
  extractRawConceptCandidates,
  normalizeBriefScriptConcepts,
  sanitizeAvoidConceptTitles,
} from '../src/utils/scriptBriefConceptsModel.ts';
import {
  buildDifficultyPromptDirective,
  normalizeDifficultyLevelKey,
  resolveDifficultyLevelKey,
} from '../src/utils/scriptDifficultyModel.ts';
import type {
  BlueprintPromptStructure,
  BriefDnaSnapshot,
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  BriefScriptConcept,
  BriefSparksResponse,
  CinematicAudioMode,
  DeliveryToneKey,
  DifficultyLevelKey,
  EndingStyleKey,
  ExpressFormatInputs,
  FootageRealityKey,
  HookSelectionMode,
  ReferenceAnalysisDepth,
  ReferenceBeatSkeletonItem,
  ReferenceVideoBlueprint,
  ScriptBriefMode,
  ScriptCreativeBrief,
  ScriptQualityAudit,
  SelectedHookBankItem,
  SlotSuggestionsRequest,
  SlotSuggestionsResponse,
  StoryAngleKey,
  StructureContract,
} from '../src/types/scriptBrief.ts';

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

export function resolveWordBudgetForDuration(durationSec: number): readonly [number, number] {
  const rounded = Math.round(Number(durationSec) || DEFAULT_BRIEF_DURATION_SEC);
  if (
    rounded === 20 ||
    rounded === 35 ||
    rounded === 45 ||
    rounded === 60 ||
    rounded === 90
  ) {
    return BRIEF_WORD_BUDGETS[rounded];
  }
  const clamped = Math.max(15, Math.min(120, rounded));
  const min = Math.max(35, Math.round(clamped * 2.25));
  const max = Math.max(min + 12, Math.round(clamped * 2.65));
  return [min, max] as const;
}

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
  deepAnalysis?: ReelDeepAnalysisJson | null;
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
  structureContract?: StructureContract | null;
  refreshSparksOnly?: boolean;
  creatorDna?: Record<string, unknown> | null;
  uiLanguage?: UiLanguage | string;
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
  effectiveDurationSec?: number;
  shootStyle?: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  difficultyLevel?: DifficultyLevelKey;
  mustIncludeLine?: string;
  keyPoints?: string[];
  selectedConcept?: BriefScriptConcept | null;
  conceptRefinementNote?: string;
  creatorDna?: Record<string, unknown> | null;
  referenceCtaDirective?: string;
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs;
  uiLanguage?: UiLanguage | string;
}

export interface GenerateBriefConceptsParams extends GenerateScriptFromBriefParams {
  avoidConceptTitles?: string[];
}

export interface GenerateBriefConceptsResult {
  concepts: BriefScriptConcept[];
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
  creatorDna?: Record<string, unknown> | null;
  structureContract?: StructureContract | null;
  uiLanguage?: UiLanguage | string;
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
  structureContract?: StructureContract | null;
  qualityAudit?: ScriptQualityAudit;
}

export interface GenerateScriptFromBriefResult {
  script: GeneratedBriefScript;
  validationPassed: true;
  retriedForValidation: boolean;
  analysisDepth?: ReferenceAnalysisDepth;
  effectiveDurationSec?: number;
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
  compileStructureContractFn?: (
    input: CompileStructureContractInput,
    deps?: CompileStructureContractDeps
  ) => Promise<CompileStructureContractResult>;
  fetchReferenceMediaFn?: (videoUrl: string) => Promise<StructuredAiMediaPart | null>;
  callStructuredAiFn?: (params: {
    task: 'questions' | 'sparks' | 'slot-suggestions' | 'script-generate' | 'video-analyze';
    prompt: string;
    systemInstruction?: string;
    mediaParts?: StructuredAiMediaPart[];
    responseSchema?: Record<string, unknown>;
    reasoningOverride?: 'minimal' | 'low' | 'medium' | 'high';
    modelOverride?: AiRouterModel;
    maxOutputTokens?: number;
    timeoutMs?: number;
  }) => Promise<Record<string, unknown>>;
  listVerifiedPerformanceRulesFn?: (params: {
    userId: string;
    profileId: string;
    limit?: number;
  }) => Promise<EpisodicMemoryRow[]>;
  criticDeps?: ScriptCriticServiceDeps;
  hydrateMultimodalBreakdownFn?: (params: {
    shortcode: string;
    videoUrl: string;
  }) => Promise<ReelAiBreakdown | null>;
  getScriptLearningContextFn?: (params: {
    userId: string;
    profileId: string;
    structureArchetype?: string | null;
    format?: string | null;
    trackRetrieval?: boolean;
  }) => Promise<ScriptLearningContext>;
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
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => stripMarkdownPlainText(line))
    .join('\n')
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
    .replace(/#[\p{L}\p{N}_]+/giu, (m) => m.slice(1))
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ');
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

export async function defaultLookupReferenceSignals(params: {
  userId: string;
  profileId: string;
  referenceReel: BriefReferenceReelInput;
  supabaseClient?: SupabaseClient | null;
  hydrateTranscriptFn?: (shortcode: string) => Promise<{ transcript?: string | null } | null>;
}): Promise<CachedReferenceSignals> {
  const { userId, profileId, referenceReel } = params;
  const shortcode = extractShortcodeFromReference(referenceReel);

  let caption = cleanText(referenceReel.caption || '', 2200);
  let transcript = cleanText(referenceReel.transcript || '', 4500);
  let aiBreakdown = isValidCachedReelAiBreakdown(referenceReel.aiBreakdown);
  let deepAnalysis: ReelDeepAnalysisJson | null =
    referenceReel.deepAnalysis && typeof referenceReel.deepAnalysis === 'object'
      ? (referenceReel.deepAnalysis as ReelDeepAnalysisJson)
      : null;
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

  const supabase =
    params.supabaseClient !== undefined ? params.supabaseClient : getBriefSupabaseAdminClient();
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
          // Hard-invalidate legacy v1 / DNA-polluted ai_breakdown rows on read
          aiBreakdown = isValidCachedReelAiBreakdown(gr.ai_breakdown);
        }
        if (!deepAnalysis && gr.deep_analysis_json && typeof gr.deep_analysis_json === 'object' && !Array.isArray(gr.deep_analysis_json)) {
          deepAnalysis = gr.deep_analysis_json as ReelDeepAnalysisJson;
          if (!transcript && typeof deepAnalysis.transcript === 'string' && deepAnalysis.transcript.trim()) {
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
        const grDurationRaw =
          typeof gr.duration_seconds === 'number' &&
          Number.isFinite(gr.duration_seconds) &&
          gr.duration_seconds > 0
            ? gr.duration_seconds
            : typeof gr.duration_sec === 'number' &&
                Number.isFinite(gr.duration_sec) &&
                gr.duration_sec > 0
              ? gr.duration_sec
              : null;
        if ((durationSec === null || durationSec <= 0) && grDurationRaw !== null) {
          durationSec = Math.round(grDurationRaw);
        }
      }
    } catch {
      // Read-only enhancement lookup: never fail the flow if Supabase lookup throws
    }
  }

  // Best-effort fast-bounded transcript hydration: if the user clicks "Adapt in Studio"
  // on a VideoRadar reel that hasn't been transcribed yet, pull its spoken transcript
  // (max 6.5s budget) so the AI analyzes the actual spoken video rather than caption-only metadata.
  if (!transcript && shortcode && (params.hydrateTranscriptFn || supabase)) {
    const transcriptController = new AbortController();
    let transcriptTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      transcriptTimer = setTimeout(() => {
        transcriptController.abort();
      }, 6500);
      const hydrated = params.hydrateTranscriptFn
        ? await params.hydrateTranscriptFn(shortcode).catch(() => null)
        : await ensureReelTranscript(shortcode, {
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

  // Transcript-derived duration recovery: prevent ~196-word (~75s) reels from collapsing to 35s defaults
  if (durationSec === null || durationSec <= 0) {
    const estimatedFromTranscript = estimateDurationSecFromTranscript(transcript);
    if (estimatedFromTranscript !== null) {
      durationSec = estimatedFromTranscript;
    } else if (
      aiBreakdown?.estimatedDurationSec &&
      Number.isFinite(aiBreakdown.estimatedDurationSec) &&
      aiBreakdown.estimatedDurationSec > 0
    ) {
      durationSec = Math.round(aiBreakdown.estimatedDurationSec);
    }
  }

  const hasDissection = Boolean(
    viralPatternMechanics || aiBreakdown || deepAnalysis || transcript.length >= 20
  );

  return {
    caption,
    transcript,
    aiBreakdown,
    ...(deepAnalysis ? { deepAnalysis } : {}),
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
  modelOverride?: AiRouterModel;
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
    ...(params.modelOverride ? { modelOverride: params.modelOverride } : {}),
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
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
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
  if (signals) {
    if (signals.transcript && signals.transcript.trim().length >= 20) {
      return 'transcript_only';
    }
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

  const derivedSignalDuration =
    signals?.durationSec && Number.isFinite(signals.durationSec) && signals.durationSec > 0
      ? Math.round(signals.durationSec)
      : estimateDurationSecFromTranscript(signals?.transcript);
  const rawAiDuration = Number(rec.recommendedDurationSec);
  const aiDurationValid = Number.isFinite(rawAiDuration) && rawAiDuration > 0;
  const effectiveDurationInput =
    derivedSignalDuration !== null &&
    (!aiDurationValid ||
      Math.abs(rawAiDuration - derivedSignalDuration) >
        Math.max(20, derivedSignalDuration * 0.35))
      ? derivedSignalDuration
      : aiDurationValid
        ? rawAiDuration
        : derivedSignalDuration ?? DEFAULT_BRIEF_DURATION_SEC;

  return {
    whyItWorked,
    hookMechanic: hook.mechanicType,
    beatRhythm,
    recommendedDurationSec: snapToNearestBriefDuration(effectiveDurationInput),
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
        `- Retention Beats: ${signals.aiBreakdown.pacingAndRetentionBeats
          .slice(0, 6)
          .map((b, idx) => formatBreakdownBeatLine(b, idx))
          .join(' | ')}`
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
    "recommendedDurationSec": ${
      refSignals?.durationSec && refSignals.durationSec > 0
        ? snapToNearestBriefDuration(refSignals.durationSec)
        : 35
    },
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

  const activeStructureContract = params.structureContract || null;
  const briefArchetype =
    activeStructureContract?.structureArchetype ||
    inferStructureArchetype({
      topic: initialIdea,
      title: params.referenceReel?.title,
      category: brainCtx.dna.primaryNiche,
    });
  const learningCtx = await (
    deps.getScriptLearningContextFn
      ? deps.getScriptLearningContextFn({
          userId,
          profileId,
          structureArchetype: briefArchetype,
          trackRetrieval: false,
        })
      : getScriptLearningContext({
          userId,
          profileId,
          structureArchetype: briefArchetype,
          trackRetrieval: false,
        })
  ).catch(() => null);
  const playbookPromptSuffix = learningCtx?.promptBlock ? `\n${learningCtx.promptBlock}\n` : '';

  const structureContractBlock = activeStructureContract
    ? [
        `ACTIVE STRUCTURE CONTRACT (${activeStructureContract.structureName} · archetype="${activeStructureContract.structureArchetype}"):`,
        `- PREMISE RULE (MANDATORY FOR Q1 SUBJECT IDEA SPARKS): ${activeStructureContract.premiseRule}`,
        `- PREMISE QUESTION PROMPT: ${activeStructureContract.premisePromptQuestion}`,
        `- BEAT 1 HOOK RULE: ${activeStructureContract.beat1HookRule}`,
        '- REQUIRED SLOTS ARE HANDLED IN DYNAMIC TAB 2 UI — DO NOT OUTPUT DUPLICATE additionalQuestions ("additionalQuestions": []).',
      ].join('\n')
    : '';

  const questionsUiLang = normalizeUiLanguage(params.uiLanguage);
  const questionsLangDirective = buildAiLanguageDirective({
    uiLanguage: questionsUiLang,
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });
  const questionsContentLangName =
    brainCtx.dna.contentOutputLanguage?.trim() || getUiLanguageMeta(questionsUiLang).englishName;

  const prompt = `You are a sharp Creative Director generating a fast, DNA-tailored Creative Brief in JSON.
${questionsLangDirective}

${compactDnaBlock}

MODE: ${
    refreshSparksOnly
      ? 'REFRESH IDEA SPARKS & HOOK ANGLES ONLY (FRESH NON-OVERLAPPING BATCH)'
      : isAdaptMode
        ? 'REFERENCE BLUEPRINT + CREATOR-DNA INTERVIEW + PERSONAL MISSING-CONTEXT QUESTIONS'
        : 'NEW ORIGINAL SCRIPT FROM SCRATCH'
  }
${initialIdea ? `INITIAL CREATOR IDEA: "${initialIdea}"` : ''}
${structureContractBlock}
${refBlock}
${blueprintSummaryForPrompt}
${avoidBlock}${playbookPromptSuffix}

CRITICAL RULES:
1. NEVER ask for niche, tone, gear, or language (already in ACTIVE CREATOR DNA).
2. Write interview question prompts/labels/helperText in the UI language and write idea/hook quickOptions in "${questionsContentLangName}", deeply rooted in this creator's actual Niche (${brainCtx.dna.primaryNiche || 'their field'}), Tone (${brainCtx.dna.toneOfVoice || 'direct'}), Offers (${brainCtx.dna.coreOffers || 'their work'}), and Filming Style (${brainCtx.dna.gearFormat || 'their setup'}).
3. Q1 ("subject") quickOptions (4–5 Idea Sparks) and Q4 ("hook_angle") quickOptions (4–5 hook angles) MUST fuse the creator's exact Creator DNA with the reference video's structural mechanic — concrete, niche-native, personal angles (story/turning point, contrarian take, behind-the-scenes moment, practical workflow fix).${
    activeStructureContract
      ? ` EVERY Q1 subject Idea Spark MUST satisfy this Premise Rule: ${activeStructureContract.premiseRule}`
      : ''
  } NEVER output generic beginner/productivity clichés ("Biggest beginner mistake to stop doing", "3-step workflow breakdown I use daily") and NEVER repeat anything in the Anti-Repetition Blacklist or copy the reference @handle.
4. ${
    activeStructureContract
      ? 'STRUCTURE CONTRACT IS ACTIVE: Return "additionalQuestions": [] (do not duplicate requiredSlots in additionalQuestions).'
      : isAdaptMode && !refreshSparksOnly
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
    modelOverride: FAST_STRUCTURED_LITE_MODEL,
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

  // When a dynamic StructureContract is active, Tab 2 renders its structured requiredSlots directly,
  // so suppress duplicate generic additionalQuestions/dynamicQuestions.
  const additionalQuestions =
    activeStructureContract || !isAdaptMode || refreshSparksOnly
      ? []
      : sanitizeDynamicQuestions(
          rawAdditionalQuestions,
          referenceBlueprint,
          brainCtx.dna.tabooWords
        );

  return {
    ok: true,
    referenceBlueprint,
    ...(activeStructureContract ? { structureContract: activeStructureContract } : {}),
    questions,
    additionalQuestions,
    dynamicQuestions: additionalQuestions,
    dnaSnapshot,
  };
}

export function mapShootStyleToFormats(
  shootStyle?: string,
  options?: {
    adaptFormatId?: VideoRadarFormatId | null;
    audioMode?: CinematicAudioMode | null;
    formatInputs?: ExpressFormatInputs | null;
  }
): {
  format: AgentScriptFormat;
  productionFormat: ProductionFormat;
} {
  if (options?.adaptFormatId === 'cinematic_broll') {
    const cleanAudioMode = normalizeCinematicAudioMode(
      options.audioMode ?? options.formatInputs?.audioMode
    );
    if (cleanAudioMode === 'minimal_text') {
      return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
    }
    if (cleanAudioMode === 'short_vo') {
      return { format: 'cinematic_shot_list', productionFormat: 'voiceover_broll' };
    }
    return { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' };
  }

  if (options?.adaptFormatId === 'voiceover_broll') {
    return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
  }

  if (options?.adaptFormatId === 'before_after') {
    const cleanReveal = normalizeBeforeAfterRevealMode(options.formatInputs?.revealMode);
    if (cleanReveal === 'narrated_vo') {
      return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
    }
    if (cleanReveal === 'split_comparison') {
      return { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' };
    }
    return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
  }

  if (options?.adaptFormatId === 'pov_day_in_life') {
    const cleanPov = normalizePovStyleMode(options.formatInputs?.povStyle);
    if (cleanPov === 'candid_vo') {
      return { format: 'hybrid', productionFormat: 'voiceover_broll' };
    }
    if (cleanPov === 'pov_action') {
      return { format: 'cinematic_shot_list', productionFormat: 'cinematic_visual' };
    }
    return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
  }

  if (options?.adaptFormatId === 'storytelling_minidoc') {
    const cleanStory = normalizeStorytellingMode(options.formatInputs?.storyMode);
    if (cleanStory === 'direct_storytime') {
      return { format: 'hybrid', productionFormat: 'hybrid' };
    }
    return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
  }

  if (options?.adaptFormatId === 'tutorial_breakdown') {
    const cleanTutorial = normalizeTutorialMode(options.formatInputs?.tutorialMode);
    if (cleanTutorial === 'silent_text_demo') {
      return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
    }
    if (cleanTutorial === 'camera_demo') {
      return { format: 'hybrid', productionFormat: 'hybrid' };
    }
    return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
  }

  if (options?.adaptFormatId === 'listicle_tips') {
    const cleanList = normalizeListicleMode(options.formatInputs?.listMode);
    if (cleanList === 'text_over_visuals') {
      return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
    }
    if (cleanList === 'punchy_camera_list') {
      return { format: 'hybrid', productionFormat: 'hybrid' };
    }
    return { format: 'voiceover_broll', productionFormat: 'voiceover_broll' };
  }

  if (options?.adaptFormatId === 'split_screen_comparison') {
    const cleanComp = normalizeComparisonMode(options.formatInputs?.comparisonMode);
    if (cleanComp === 'silent_visual_vs') {
      return { format: 'cinematic_shot_list', productionFormat: 'text_over_broll' };
    }
    return { format: 'hybrid', productionFormat: 'hybrid' };
  }

  if (options?.adaptFormatId === 'street_interview') {
    return { format: 'hybrid', productionFormat: 'hybrid' };
  }

  if (options?.adaptFormatId === 'skit_character') {
    return { format: 'hybrid', productionFormat: 'hybrid' };
  }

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
  effectiveDurationSec?: number;
  shootStyle: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  difficultyLevel?: DifficultyLevelKey;
  mustIncludeLine?: string;
  keyPoints?: string[];
  selectedConcept?: BriefScriptConcept | null;
  conceptRefinementNote?: string;
  hasSavedVoiceMemories?: boolean;
  referenceCtaDirective?: string;
}

export const MATCH_REFERENCE_CTA_GOAL = 'match_reference_cta';

/**
 * Strips any accidentally leaked conversational "Creative Director Check" commentary
 * from a generated script's subtitle field while preserving a clean fallback.
 */
export function sanitizeScriptSubtitle(raw: unknown, fallback: string): string {
  const cleaned = cleanText(raw, 240);
  if (!cleaned) return fallback;
  const cdPrefix = /^(?:creative\s+director\s+check\s*[:\-–—]?\s*)/i;
  let result = cleaned;
  if (cdPrefix.test(result)) {
    return fallback;
  }
  const inlineSplit = result.split(/\s*[|•—–-]*\s*creative\s+director\s+check\s*[:\-–—]/i);
  if (inlineSplit.length > 1) {
    result = inlineSplit[0].trim();
  }
  if (!result || cdPrefix.test(result)) {
    return fallback;
  }
  return result.slice(0, 160).trim() || fallback;
}

/**
 * Returns a concise (~180 token) natural spoken-voice guard ONLY for cold-start creators
 * who have zero saved voice memories, golden exemplars, or learned playbook voice rules.
 */
export function buildColdStartSpokenVoiceGuard(hasSavedVoiceMemories: boolean): string {
  if (hasSavedVoiceMemories) return '';
  return [
    'COLD-START SPOKEN VOICE GUARD (NO SAVED VOICE SAMPLES YET):',
    '- Write how a sharp creator actually speaks out loud to one friend on camera—contractions ("it\'s", "don\'t", "you\'re"), short punchy sentences (6–14 words avg), and natural rhythm.',
    '- NEVER use stiff essay transitions, corporate buzzwords, or fake hype ("delve", "unlock", "game-changer", "elevate", "tapestry", "in today\'s fast-paced world", "here\'s the truth nobody talks about", "stop scrolling").',
    '- Lead immediately with the concrete tension or action—zero throat-clearing intros.',
    '- End lines cleanly without robotic recap paragraphs or unsolicited "follow for more" padding.',
  ].join('\n');
}

export interface ExpressCtaAlignmentResult {
  videoGoal: string;
  endingStyle?: EndingStyleKey;
  referenceCtaDirective: string;
  matchedFromReference: boolean;
}

/**
 * Aligns Express Adapt's closing CTA to the reference reel's extracted CTA mechanic
 * unless the user explicitly selected a different video goal override.
 */
export function resolveExpressCtaAlignment(params: {
  requestedVideoGoal?: string | null;
  extractedCtaType?: string | null;
  extractedCtaDescription?: string | null;
}): ExpressCtaAlignmentResult {
  const rawGoal = cleanText(params.requestedVideoGoal || '', 120);
  const normalizedGoal = rawGoal.toLowerCase();
  const isDefaultMatchMode =
    !rawGoal ||
    normalizedGoal === MATCH_REFERENCE_CTA_GOAL ||
    normalizedGoal === 'match reel cta' ||
    normalizedGoal === 'match reference cta' ||
    normalizedGoal === 'auto';

  if (!isDefaultMatchMode) {
    return {
      videoGoal: rawGoal,
      referenceCtaDirective: '',
      matchedFromReference: false,
    };
  }

  const ctaType = cleanText(params.extractedCtaType || '', 60).toLowerCase();
  const ctaDesc = cleanText(params.extractedCtaDescription || '', 240);

  const endingMap: Record<string, EndingStyleKey | undefined> = {
    comment_keyword: 'dm_keyword',
    dm_keyword: 'dm_keyword',
    comment_debate: 'comment_debate',
    follow_identity: 'soft_follow',
    hard_cut_none: 'clean_cut',
    none: 'clean_cut',
    clean_cut: 'clean_cut',
    loop_to_hook: 'loop_to_hook',
  };

  let directive: string;
  switch (ctaType) {
    case 'self_dm_share':
      directive = `REFERENCE CTA ALIGNMENT (SELF-DM / SHARE): ${ctaDesc || 'Prompt the viewer to send/share this reel to someone (or to themselves) to save the exact framework.'} STRICTLY DO NOT tack on generic "follow for more" or "like and subscribe" padding.`;
      break;
    case 'comment_keyword':
    case 'dm_keyword':
      directive = `REFERENCE CTA ALIGNMENT (COMMENT / DM KEYWORD): ${ctaDesc || 'Close with one natural, specific keyword callout aligned to the topic.'} Do NOT add an unrelated "follow for more" tail.`;
      break;
    case 'save_reference':
      directive = `REFERENCE CTA ALIGNMENT (SAVE REFERENCE): ${ctaDesc || 'Encourage saving the post as a shoot-day reference.'} Do NOT tack on "follow for more".`;
      break;
    case 'follow_identity':
      directive = `REFERENCE CTA ALIGNMENT (SOFT IDENTITY FOLLOW): ${ctaDesc || 'Close with a brief, non-pushy identity-based follow line tied directly to the niche.'}`;
      break;
    case 'comment_debate':
      directive = `REFERENCE CTA ALIGNMENT (COMMENT DEBATE): ${ctaDesc || 'Close with one sharp either/or or stance question tied to the topic.'}`;
      break;
    case 'hard_cut_none':
    case 'none':
    case 'clean_cut':
      directive = `REFERENCE CTA ALIGNMENT (CLEAN HARD CUT): ${ctaDesc || 'End sharply on the strongest payoff line with zero generic CTA.'} STRICTLY FORBID "follow for more", "like and subscribe", or "save this".`;
      break;
    default:
      directive = ctaDesc
        ? `REFERENCE CTA ALIGNMENT (MATCH REFERENCE): ${ctaDesc} Do NOT force a generic "follow for more" ending.`
        : 'REFERENCE CTA ALIGNMENT (MATCH REFERENCE): Close in the same restraint/CTA style as the reference reel. Do NOT tack on an unsolicited "follow for more" ending.';
      break;
  }

  return {
    videoGoal: MATCH_REFERENCE_CTA_GOAL,
    endingStyle: endingMap[ctaType],
    referenceCtaDirective: directive,
    matchedFromReference: true,
  };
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
    structureContract,
    answers,
    hookResolution,
    dynamicQuestions = [],
    dynamicAnswers = {},
    targetDurationSec,
    effectiveDurationSec,
    shootStyle,
    extraDirection = '',
    storyAngleKey,
    storyAngleLabel,
    storyAngleAnswer,
    endingStyle,
    deliveryTone,
    footageReality,
    difficultyLevel,
    mustIncludeLine = '',
    keyPoints = [],
    selectedConcept = null,
    conceptRefinementNote = '',
    hasSavedVoiceMemories = true,
    referenceCtaDirective = '',
  } = params;

  const durationForGeneration =
    typeof effectiveDurationSec === 'number' &&
    Number.isFinite(effectiveDurationSec) &&
    effectiveDurationSec >= 15
      ? Math.max(15, Math.min(120, Math.round(effectiveDurationSec)))
      : targetDurationSec;
  const [minWords, maxWords] = resolveWordBudgetForDuration(durationForGeneration);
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
  const resolvedDifficulty = resolveDifficultyLevelKey(difficultyLevel);
  const cleanMustInclude = cleanText(mustIncludeLine, 400);
  const cleanKeyPoints = Array.isArray(keyPoints)
    ? keyPoints.map((p) => cleanText(p, 240)).filter(Boolean).slice(0, 12)
    : [];
  const videoCoreKeyPointsBlock =
    cleanKeyPoints.length > 0
      ? [
          'VIDEO CORE / MANDATORY KEY POINTS (BUILD THE BEATS & DIALOGUE DIRECTLY AROUND EVERY POINT BELOW — PRESERVE EXACT NAMED CONCEPTS & RULES):',
          ...cleanKeyPoints.map((pt, idx) => `${idx + 1}. ${pt}`),
        ].join('\n')
      : '';
  const compiledBrainBlock = compileBrainPromptBlock(brainCtx, {
    skipPerformanceRules: true,
    skipVoicePlaybookRules: true,
    structuredJsonMode: true,
  });

  const resolvedBlueprintStructure: BlueprintPromptStructure | null =
    blueprintStructure ||
    (blueprintId
      ? (() => {
          const bp = getProvenScriptBlueprintById(blueprintId);
          return bp ? toPromptBlueprintStructure(bp) : null;
        })()
      : null);

  const normalizedBp =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

  const slotAnswerEntries = new Map<string, string>();
  for (const [k, v] of Object.entries(answers || {})) {
    if (k.startsWith('slot_')) {
      const cleaned = cleanText(Array.isArray(v) ? v.join(', ') : v, 800);
      if (cleaned) slotAnswerEntries.set(k.replace(/^slot_/, ''), cleaned);
    }
  }
  for (const [k, v] of Object.entries(dynamicAnswers || {})) {
    const cleaned = cleanText(v, 800);
    if (cleaned) slotAnswerEntries.set(k.replace(/^slot_/, ''), cleaned);
  }

  const dynamicSectionLines: string[] = [];
  if (structureContract && structureContract.requiredSlots.length > 0) {
    dynamicSectionLines.push(
      'STRUCTURE CONTRACT CREATOR SLOTS (MAP EACH PROVIDED SLOT DIRECTLY TO ITS TARGET BEATS):'
    );
    for (const slot of structureContract.requiredSlots) {
      const provided =
        slotAnswerEntries.get(slot.slotId) ||
        slotAnswerEntries.get(`slot_${slot.slotId}`) ||
        (slot.isHookSlot && hookResolution.selectedHookText ? hookResolution.selectedHookText : '');
      const beatList = slot.powersBeats.join(', ');
      if (provided) {
        dynamicSectionLines.push(
          `- [Beats ${beatList}] ${slot.label} (${slot.slotId}): "${provided}" | Rule: ${slot.structuralRule}`
        );
      } else {
        dynamicSectionLines.push(
          `- [Beats ${beatList}] ${slot.label} (${slot.slotId}): (Synthesize authentically from Subject + Creator DNA while obeying rule: ${slot.structuralRule})`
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
  } else if (slotAnswerEntries.size > 0) {
    dynamicSectionLines.push('ADDITIONAL CREATOR CONTEXT SLOTS:');
    for (const [k, v] of slotAnswerEntries.entries()) {
      dynamicSectionLines.push(`- ${k}: "${v}"`);
    }
  }

  const provenBlueprintBlock = resolvedBlueprintStructure
    ? [
        `PROVEN VIRAL SCRIPT BLUEPRINT ARCHITECTURE (${resolvedBlueprintStructure.name} — FOLLOW ALL ${resolvedBlueprintStructure.beats.length} exact sequential beats in exact order):`,
        `- Ideal Format & Duration Target: ${resolvedBlueprintStructure.idealFormat} (~${resolvedBlueprintStructure.durationSec}s)`,
        `- Retention Hook Mechanic: ${resolvedBlueprintStructure.retentionHookMechanic}`,
        `- Why It Works: ${resolvedBlueprintStructure.whyItWorks}`,
        ...resolvedBlueprintStructure.beats.map(
          (b) =>
            `  ${b.index}. "${b.label}" (${b.timeRange}) — Purpose: ${b.purpose} | Visual: ${b.visualDirection} | Audio: ${b.audioCue}`
        ),
      ].join('\n')
    : '';

  const targetMidWords = Math.round((minWords + maxWords) / 2);
  const alignedBeatPlan = structureContract
    ? scaleBeatPlanToDuration(structureContract.beatPlan, durationForGeneration)
    : [];

  // Allocate exact integer per-beat word budgets that sum cleanly to targetMidWords
  const perBeatWordBudgets = (() => {
    if (alignedBeatPlan.length === 0) return [] as number[];
    const shareSum =
      alignedBeatPlan.reduce((acc, b) => acc + (b.targetWordShare > 0 ? b.targetWordShare : 0), 0) ||
      1;
    const rawBudgets = alignedBeatPlan.map((b) =>
      Math.max(4, Math.round(((b.targetWordShare > 0 ? b.targetWordShare : 1 / alignedBeatPlan.length) / shareSum) * targetMidWords))
    );
    const diff = targetMidWords - rawBudgets.reduce((acc, n) => acc + n, 0);
    if (diff !== 0 && rawBudgets.length > 0) {
      let maxIdx = 0;
      for (let i = 1; i < rawBudgets.length; i++) {
        if (rawBudgets[i] > rawBudgets[maxIdx]) maxIdx = i;
      }
      rawBudgets[maxIdx] = Math.max(4, rawBudgets[maxIdx] + diff);
    }
    return rawBudgets;
  })();

  // When structureContract is present, consolidate ACTIVE STRUCTURE CONTRACT + FULL REFERENCE VIDEO BLUEPRINT
  // + HOOK SELECTION MODE into ONE crisp, non-contradictory VIRAL STRUCTURE TRANSFER SPEC block (zero duplicate
  // beat lists, aligned timestamps summing to effectiveDurationSec, zero verbatim source-topic quotes).
  const unifiedTransferSpecBlock = structureContract
    ? [
        `VIRAL STRUCTURE TRANSFER SPEC (${structureContract.structureName} · archetype="${structureContract.structureArchetype}" · target=${durationForGeneration}s · ${minWords}–${maxWords} words${normalizedBp ? ` · depth=${normalizedBp.analysisDepth}` : ''} — STRUCTURE/PACING/MECHANICS ONLY, ZERO SOURCE TOPIC OR @HANDLE):`,
        `- Premise Rule: ${stripQuotedSourcePhrases(structureContract.premiseRule) || structureContract.premiseRule}`,
        `- Hook Mode (${hookResolution.mode.toUpperCase()}): ${stripQuotedSourcePhrases(structureContract.beat1HookRule) || structureContract.beat1HookRule}`,
        hookResolution.mode === 'hook_bank' && hookResolution.promptInstruction
          ? `- Selected Hook Bank Override: ${hookResolution.promptInstruction}`
          : '',
        `- ALIGNED ORDERED BEAT PLAN (${alignedBeatPlan.length} sequential beats summing cleanly to ${durationForGeneration}s / ~${targetMidWords} spoken words):`,
        ...alignedBeatPlan.map((b, idx) => {
          const wBudget = perBeatWordBudgets[idx] ?? 12;
          return `  ${b.index}. "${b.label}" (${b.timeRange}, ~${wBudget} words) — Structural Job: ${stripQuotedSourcePhrases(b.structuralJob) || b.structuralJob} | Transition To Next: ${stripQuotedSourcePhrases(b.transitionToNext) || b.transitionToNext} | FORBIDDEN DRIFT: ${b.forbiddenDrift}`;
        }),
        normalizedBp
          ? [
              `- STORYTELLING & RETENTION ARCHITECTURE:`,
              `  * Why Reference Worked: ${stripQuotedSourcePhrases(normalizedBp.whyItWorked) || normalizedBp.whyItWorked}`,
              `  * Open Loops: ${normalizedBp.storytellingAndRetention.openLoops.map((l) => stripQuotedSourcePhrases(l) || l).join(' ; ') || 'Front-loaded curiosity loop closed cleanly in payoff'}`,
              `  * Pattern Interrupts: ${normalizedBp.storytellingAndRetention.patternInterrupts.join(' ; ') || 'Mid-beat visual or cadence reset'}`,
              `  * Pacing & Register: ${normalizedBp.storytellingAndRetention.pacingRhythm} | ${normalizedBp.storytellingAndRetention.tonalRegister}`,
              `- VISUAL GRAMMAR & PRODUCTION CUES (ADAPT TO CREATOR'S OWN GEAR):`,
              `  * Framing & Cut Rhythm: ${normalizedBp.visualGrammar.framingAndBalance} | ${normalizedBp.visualGrammar.cutRhythm}`,
              `  * Text, Lighting & Audio: ${normalizedBp.visualGrammar.onScreenTextUsage} | ${normalizedBp.visualGrammar.lightingAndEnvironment} | ${normalizedBp.visualGrammar.audioSfxMusicCues}`,
              `- CTA ARCHITECTURE:`,
              `  * CTA Type: ${normalizedBp.cta.type} — ${normalizedBp.cta.wordingPattern}`,
            ].join('\n')
          : '',
        referenceReel?.creatorHandle
          ? `- FORBIDDEN LEAK TOKEN: Never write "@${referenceReel.creatorHandle.replace(/^@+/, '')}" or "${referenceReel.creatorHandle.replace(/^@+/, '')}" anywhere in title, hooks, spoken beats, or caption.`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const refBlueprintBlock =
    !structureContract && normalizedBp
      ? [
          `FULL REFERENCE VIDEO BLUEPRINT (STRICT STRUCTURAL FIDELITY — DEPTH: ${normalizedBp.analysisDepth}; STRUCTURE/PACING/VISUAL GRAMMAR ONLY — NEVER COPY REFERENCE TOPIC, NOUNS, @HANDLE, OR CAPTION):`,
          `- Why It Worked: ${normalizedBp.whyItWorked}`,
          `- Reference Opening Hook:`,
          `  * Mechanic: ${normalizedBp.hook.mechanicType}`,
          `  * Opening Cadence: ${stripQuotedSourcePhrases(normalizedBp.hook.openingLine) || normalizedBp.hook.mechanicType}`,
          `  * Visual Hook: ${normalizedBp.hook.visualHook}`,
          `  * First 3 Seconds Action: ${normalizedBp.hook.firstThreeSecondsAction}`,
          `  * Why It Stops Scroll: ${normalizedBp.hook.whyItStopsScroll}`,
          `- ORDERED BEAT SKELETON (FOLLOW BEAT-FOR-BEAT IN EXACT ORDER — MATCH PROPORTIONS & EMOTIONAL SHIFTS):`,
          ...normalizedBp.beatSkeleton.map((b) => {
            const targetBeatSec = Math.max(2, Math.round(b.durationRatio * durationForGeneration));
            const targetBeatWords = Math.max(
              5,
              Math.round(b.wordRatio * targetMidWords)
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
  if (resolvedAngleSpec && personalProof) {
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
  polishDirectiveLines.push(`- ${buildDifficultyPromptDirective(resolvedDifficulty, 'script')}`);
  if (cleanMustInclude) {
    polishDirectiveLines.push(
      `- MUST-INCLUDE DETAIL / LINE: Naturally weave this exact detail, line, gear, or moment into the spoken script or visual direction: "${cleanMustInclude}"`
    );
  }
  const cleanRefCtaDirective = cleanText(referenceCtaDirective, 420);
  if (cleanRefCtaDirective) {
    polishDirectiveLines.push(`- ${cleanRefCtaDirective}`);
  }
  const polishDirectiveBlock =
    polishDirectiveLines.length > 0
      ? `POLISH, STORY ENGINE & FOOTAGE DIRECTIVES (STRICTLY HONOR EVERY ITEM BELOW):\n${polishDirectiveLines.join('\n')}`
      : '';
  const coldStartVoiceGuardBlock = buildColdStartSpokenVoiceGuard(hasSavedVoiceMemories);

  const beatCountDirective = structureContract
    ? `Follow the VIRAL STRUCTURE TRANSFER SPEC beat plan (${alignedBeatPlan.length} exact sequential beats in exact order), obeying the Beat 1 hook rule and every beat's structuralJob & transitionToNext.`
    : resolvedBlueprintStructure
      ? `Follow the PROVEN VIRAL SCRIPT BLUEPRINT ARCHITECTURE (${resolvedBlueprintStructure.beats.length} exact sequential beats in exact order), matching every beat's label and purpose.`
      : normalizedBp
        ? `Match the reference beatSkeleton BEAT-FOR-BEAT (${normalizedBp.beatSkeleton.length} sequential beats in exact order), preserving each beat's durationRatio, wordRatio, emotional shift, open loops, pattern interrupts, visual grammar rhythm, and CTA architecture. Set each beat's "referenceBeatLabel" to the EXACT corresponding reference beat label from beatSkeleton.`
        : `Output 4 to 6 tightly paced sequential beats (each 3–10 seconds for <=60s or 8–18s for 90s; keep each beat concise <=24 spoken words when duration <=60s).`;

  const selectedConceptBlock = formatSelectedConceptPromptBlock(
    selectedConcept,
    conceptRefinementNote
  );

  return `You are a sharp Short-Form Scriptwriter drafting an original, shoot-ready ${durationForGeneration}-second script tailored strictly to this creator's DNA, Creative Brief answers, and Reference Video Blueprint.

${compiledBrainBlock}

CREATIVE BRIEF ANSWERS (NON-NEGOTIABLE SOURCE TRUTH — BUILD AROUND THESE EXACTLY):
- Subject / Core Takeaway: ${subject}
- Video Goal: ${videoGoal || 'Position / Show Expertise'}
- ${resolvedAngleLabel}: ${personalProof || '(grounded in the creator’s actual workflow without fabricating fake stats)'}
- Shoot Style: ${shootStyle}
- Target Duration: ${durationForGeneration} seconds
${extraDirection ? `- Extra Direction from Creator: ${extraDirection}` : ''}
${videoCoreKeyPointsBlock ? `\n${videoCoreKeyPointsBlock}` : ''}

${selectedConceptBlock}

${structureContract ? '' : hookResolution.promptInstruction}

${polishDirectiveBlock}

${coldStartVoiceGuardBlock}

${dynamicSectionLines.join('\n')}

${provenBlueprintBlock}

${unifiedTransferSpecBlock}

${refBlueprintBlock}

STRICT WRITING, PACING & COMPLETENESS RULES:
1. Spoken word budget: calibrate total spoken words across ALL beats combined to ${minWords}–${maxWords} words (~2.4 words/sec for ${durationForGeneration}s).
2. Beats & Structural Fidelity: ${beatCountDirective} Integer startSec and endSec must start at 0 and sum cleanly to ${durationForGeneration}. Always format clock references in valid M:SS (e.g., 1:19, NEVER 0:79).
3. Natural human voice: write word-for-word spokenText strictly in "${brainCtx.dna.contentOutputLanguage}" matching "${brainCtx.dna.toneOfVoice || 'direct conversational clarity'}". ZERO corporate/AI clichés ("reinventing the wheel", "do the heavy lifting", "on autopilot", "doesn't lie", "In today's fast-paced world", "Let's dive in", "Game-changer", "Unlock", "Secret sauce").
3b. SENTENCE-BY-SENTENCE BREATH FORMATTING (MANDATORY FOR READABILITY & TELEPROMPTER): Format every beat's \`spokenText\` sentence-by-sentence — one spoken thought/breath per line separated by blank lines (\`\\n\\n\`). For multi-point frameworks (e.g. V-I-S-U-A-L or numbered lists), place EACH letter/step on its own separate line. For walkthrough examples, place EACH action step on its own separate line. NEVER output a single dense paragraph wall of text!
3c. ACTIVE TOPIC LOCK (ZERO DNA PILLAR BLEED): Lock 100% of spoken lines, examples, analogies, and visual cues strictly to the active brief subject ("${subject}"). NEVER inject or blend unrelated Creator DNA pillars (e.g., never mention fitness/gym/business visuals inside a travel filmmaking script) unless explicitly requested in the brief!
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
8. socialCaption: paste-ready Instagram/Reels caption in "${brainCtx.dna.contentOutputLanguage}" matching their voice, with clean takeaway bullets + CTA + 3-5 relevant hashtags (NEVER "Inspired by @" or copied reference caption text). ${
    resolvedEnding === 'soft_follow' ||
    resolvedEnding === 'comment_debate' ||
    resolvedEnding === 'clean_cut' ||
    resolvedEnding === 'loop_to_hook'
      ? 'Do NOT force a sales offer plug into the caption — match the video\'s follow/comment/clean ending naturally. NEVER copy-paste raw coreOffers strings verbatim with parentheses, slashes, brackets, or internal database formatting.'
      : 'If referencing the creator\'s offer, weave the idea naturally into warm conversational copy — NEVER copy-paste raw coreOffers strings verbatim with parentheses, slashes, brackets, or internal database formatting.'
  }
${
    brainCtx.dna.tabooWords.length > 0
      ? `9. TABOO WORDS (STRICTLY FORBIDDEN ANYWHERE): ${brainCtx.dna.tabooWords.join(', ')}`
      : ''
  }`;
}

const BRIEF_UNICODE_WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function countSpokenWords(text: string | null | undefined): number {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  return (cleaned.match(BRIEF_UNICODE_WORD_RE) || []).length;
}

/**
 * Allocates contiguous integer beat timestamps strictly proportional to each beat's
 * spoken word count using Hamilton largest-remainder apportionment.
 * Guarantees exact sum === targetDurationSec and realistic speaking cadence (~2.4–2.7 w/s).
 */
export function allocateWordProportionalDurations(
  wordCounts: ReadonlyArray<number>,
  targetDurationSec: number
): Array<{ startSec: number; endSec: number; durationSec: number }> {
  const count = wordCounts.length;
  if (count === 0) return [];
  const totalSec = Math.max(count, Math.round(Number(targetDurationSec) || 35));
  const minFloor = Math.min(2, Math.max(1, Math.floor(totalSec / count)));

  const weights = wordCounts.map((w) => Math.max(1, Number.isFinite(w) && w > 0 ? Math.round(w) : 1));
  const weightSum = weights.reduce((acc, w) => acc + w, 0) || count;

  const exactShares = weights.map((w) => (w / weightSum) * totalSec);
  const floors = exactShares.map((share) => Math.max(minFloor, Math.floor(share)));
  let allocated = floors.reduce((acc, d) => acc + d, 0);

  if (allocated < totalSec) {
    const order = exactShares
      .map((share, idx) => ({ idx, rem: share - Math.floor(share) }))
      .sort((a, b) => b.rem - a.rem || weights[b.idx] - weights[a.idx]);
    let cursor = 0;
    while (allocated < totalSec && order.length > 0) {
      floors[order[cursor % order.length].idx] += 1;
      allocated += 1;
      cursor += 1;
    }
  } else if (allocated > totalSec) {
    const order = exactShares
      .map((share, idx) => ({ idx, excess: floors[idx] - share }))
      .sort((a, b) => b.excess - a.excess || floors[b.idx] - floors[a.idx]);
    let guard = 0;
    while (allocated > totalSec && guard < 1000) {
      let reduced = false;
      for (const item of order) {
        if (allocated <= totalSec) break;
        if (floors[item.idx] > minFloor) {
          floors[item.idx] -= 1;
          allocated -= 1;
          reduced = true;
        }
      }
      if (!reduced) {
        for (const item of order) {
          if (allocated <= totalSec) break;
          if (floors[item.idx] > 1) {
            floors[item.idx] -= 1;
            allocated -= 1;
          }
        }
        break;
      }
      guard += 1;
    }
  }

  let startCursor = 0;
  return floors.map((dur, idx) => {
    const startSec = startCursor;
    const endSec = idx === count - 1 ? totalSec : startCursor + dur;
    startCursor = endSec;
    return {
      startSec,
      endSec,
      durationSec: Math.max(1, endSec - startSec),
    };
  });
}

export function reallocateProportionalBeatTimestamps(
  timeline: TimelineBeat[],
  targetDurationSec: number
): TimelineBeat[] {
  if (!Array.isArray(timeline) || timeline.length === 0) return [];
  const wordCounts = timeline.map((b) => countSpokenWords(b.spokenScript));
  const windows = allocateWordProportionalDurations(wordCounts, targetDurationSec);
  return timeline.map((beat, idx) => {
    const win = windows[idx];
    return {
      ...beat,
      timeSegment: formatTimeSegment(win.startSec, win.endSec),
      targetDurationSeconds: win.durationSec,
    };
  });
}

function normalizePhraseForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickSalientAnchorPhrase(spokenText: string): string {
  const words = String(spokenText || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, ''))
    .filter(Boolean);
  if (words.length === 0) return '';
  for (let i = 0; i < words.length; i += 1) {
    const clean = words[i].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (clean.length >= 4 && !STOPWORDS.has(clean)) {
      const slice = words.slice(i, Math.min(words.length, i + 2)).join(' ');
      return slice.slice(0, 36);
    }
  }
  return words.slice(0, Math.min(3, words.length)).join(' ').slice(0, 36);
}

/**
 * Defensive post-revision sanity check: verifies that single-quoted or double-quoted
 * trigger phrases inside deliveryNote / audioOrCutCue actually appear in the revised beat's
 * spokenText. Replaces stale ghost quotes cleanly with an anchor phrase from the live spokenText.
 */
export function reconcileStaleCueQuotes(
  cueText: string,
  revisedSpokenText: string
): string {
  const rawCue = String(cueText || '').trim();
  if (!rawCue) return '';
  const normSpoken = normalizePhraseForMatch(revisedSpokenText);
  const anchor = pickSalientAnchorPhrase(revisedSpokenText);

  const replaceQuoted = (quoteChar: "'" | '"', inner: string): string => {
    const normInner = normalizePhraseForMatch(inner);
    if (!normInner || (normSpoken && normSpoken.includes(normInner))) {
      return `${quoteChar}${inner}${quoteChar}`;
    }
    return anchor ? `${quoteChar}${anchor}${quoteChar}` : '';
  };

  // Single quotes: only match true opening/closing quote pairs so contractions ("don't", "it's") stay intact
  let updated = rawCue.replace(
    /(^|[\s(\[—–-])'([^']{2,60})'(?=[\s.,;:!?)\]]|$)/g,
    (_m, prefix: string, inner: string) => {
      const replacement = replaceQuoted("'", inner);
      return replacement ? `${prefix}${replacement}` : prefix.trimEnd();
    }
  );

  // Double quotes
  updated = updated.replace(
    /"([^"]{2,60})"/g,
    (_m, inner: string) => replaceQuoted('"', inner)
  );

  return updated.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Defensive caption sanitizer: strips verbatim parenthesized/internal DB formatting
 * if the model copied raw `coreOffers` metadata (e.g. `Offer Name (DM "X" / $997)`) directly.
 */
export function sanitizeCaptionCoreOffers(caption: string, coreOffers?: string): string {
  const rawCaption = String(caption || '');
  const rawOffer = String(coreOffers || '').trim();
  if (!rawCaption || !rawOffer || !/[()\[\]/]/.test(rawOffer)) return rawCaption;
  const cleanName = rawOffer
    .replace(/\([^)]*\)/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\/.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const escaped = escapeRegExp(rawOffer);
  const re = new RegExp(escaped, 'gi');
  if (!re.test(rawCaption)) return rawCaption;
  return rawCaption.replace(re, cleanName || '').replace(/[ \t]{2,}/g, ' ').trim();
}

function buildOnScreenTextFromSpoken(spokenText: string): string {
  const words = String(spokenText || '')
    .replace(/[^A-Za-z0-9$\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()));
  const selected = (words.length >= 2 ? words : String(spokenText || '').split(/\s+/))
    .slice(0, 4)
    .map((w) => w.replace(/[^A-Za-z0-9$%-]/g, '').toUpperCase())
    .filter(Boolean);
  return selected.join(' ').slice(0, 48);
}

/**
 * Applies a Stage 3 surgical revision payload synchronously across all beat fields:
 * `spokenScript`, `visualCue`, `deliveryNote`, `audioOrCutCue`, and `onScreenText`.
 * Reconciles stale quoted cue words and reallocates word-proportional beat timestamps.
 */
export function applySurgicalRevisionToScript(
  rawRevisionAi: Record<string, unknown>,
  baseScript: GeneratedBriefScript,
  targetDurationSec?: number,
  options?: {
    isShotList?: boolean;
    isHybridStoryboard?: boolean;
    isSilent?: boolean;
    audioMode?: CinematicAudioMode;
    adaptFormatId?: VideoRadarFormatId;
    formatInputs?: ExpressFormatInputs | null;
  }
): GeneratedBriefScript {
  const revBeats = Array.isArray(rawRevisionAi.beats) ? rawRevisionAi.beats : [];
  const durationTarget =
    typeof targetDurationSec === 'number' && Number.isFinite(targetDurationSec) && targetDurationSec > 0
      ? Math.round(targetDurationSec)
      : baseScript.targetDurationSeconds || 35;

  if (options?.isShotList) {
    const cleanAudioMode = normalizeCinematicAudioMode(
      options.audioMode ?? options.formatInputs?.audioMode
    );
    const enforceSilent =
      typeof options.isSilent === 'boolean'
        ? options.isSilent
        : options.adaptFormatId
          ? isSilentShotListMode(options.adaptFormatId, options.formatInputs)
          : cleanAudioMode !== 'short_vo';

    const updatedTimeline: TimelineBeat[] = baseScript.timeline.map((beat, idx) => {
      const indexedMatch = revBeats.find(
        (item) => Number(asRecord(item)?.index) === idx + 1
      );
      const patch = asRecord(indexedMatch ?? revBeats[idx]) || {};
      const nextLabel = cleanText(patch.label ?? patch.section, 100) || beat.section;
      const nextCamera =
        cleanText(patch.cameraAndFraming ?? patch.camera_and_framing, 400) ||
        beat.cameraAndFraming ||
        beat.visualCue;
      const nextAction =
        cleanText(patch.actionAndLighting ?? patch.action_and_lighting, 400) ||
        beat.actionAndLighting ||
        '';
      const nextVisual =
        cleanText(patch.visualDirection ?? patch.visualCue, 400) ||
        (nextCamera && nextAction ? `${nextCamera} — ${nextAction}`.slice(0, 400) : nextCamera || beat.visualCue);
      const nextAudioCue =
        cleanText(patch.audioOrCutCue ?? patch.audio_or_cut_cue, 260) || beat.audioOrCutCue || '';
      const nextOnScreen =
        patch.onScreenText !== undefined
          ? cleanText(patch.onScreenText, 140)
          : beat.onScreenText || '';
      const nextNotes =
        cleanText(patch.notesOrDeliverable ?? patch.notes_or_deliverable, 320) ||
        beat.notesOrDeliverable ||
        '';
      const nextDelivery =
        cleanText(patch.deliveryNote ?? patch.delivery_note, 320) || beat.deliveryNote || '';
      const nextSpoken = enforceSilent
        ? ''
        : cleanText(patch.spokenText ?? patch.spokenScript, 600) || beat.spokenScript;

      return {
        ...beat,
        section: nextLabel,
        cameraAndFraming: nextCamera,
        actionAndLighting: nextAction,
        visualCue: nextVisual,
        audioOrCutCue: nextAudioCue,
        onScreenText: nextOnScreen,
        notesOrDeliverable: nextNotes,
        deliveryNote: nextDelivery,
        spokenScript: nextSpoken,
      };
    });

    const updatedFullSpoken = updatedTimeline
      .map((b) => b.spokenScript)
      .filter(Boolean)
      .join(' ')
      .trim();
    const updatedSections: ScriptSectionItem[] = updatedTimeline.map((b) => ({
      label: b.section,
      timecode: b.timeSegment,
      spoken_line: b.spokenScript,
      visual_cue: b.visualCue,
      delivery_note: b.deliveryNote,
      ...(b.referenceBeatLabel ? { referenceBeatLabel: b.referenceBeatLabel } : {}),
    }));
    const updatedAudioDirection =
      updatedTimeline
        .map((b) => b.audioOrCutCue)
        .filter(Boolean)
        .slice(0, 4)
        .join(' · ') || baseScript.audioDirection;

    return {
      ...baseScript,
      timeline: updatedTimeline,
      sections: updatedSections,
      full_spoken_script: updatedFullSpoken,
      audioDirection: updatedAudioDirection,
    };
  }

  const isDualRoleRevision =
    options?.adaptFormatId === 'street_interview' ||
    (options?.adaptFormatId === 'skit_character' &&
      resolveFormatDeliverableType(options.adaptFormatId, options.formatInputs) ===
        'dual_role_script');

  const updatedTimelineRaw: TimelineBeat[] = baseScript.timeline.map((beat, idx) => {
    const indexedMatch = revBeats.find(
      (item) => Number(asRecord(item)?.index) === idx + 1
    );
    const patch = asRecord(indexedMatch ?? revBeats[idx]) || {};
    const rawNextSpoken = cleanMultilineText(patch.spokenText ?? patch.spokenScript, 1500);
    const nextSpoken =
      (isDualRoleRevision
        ? rawNextSpoken
        : formatBeatForReadability(rawNextSpoken)) || beat.spokenScript;
    const spokenChanged =
      normalizePhraseForMatch(nextSpoken) !== normalizePhraseForMatch(beat.spokenScript);

    const nextCamera = options?.isHybridStoryboard
      ? cleanText(patch.cameraAndFraming ?? patch.camera_and_framing, 400) ||
        beat.cameraAndFraming ||
        beat.visualCue
      : beat.cameraAndFraming;
    const nextAction = options?.isHybridStoryboard
      ? cleanText(patch.actionAndLighting ?? patch.action_and_lighting, 400) ||
        beat.actionAndLighting ||
        ''
      : beat.actionAndLighting;
    const nextNotes = options?.isHybridStoryboard
      ? cleanText(patch.notesOrDeliverable ?? patch.notes_or_deliverable, 320) ||
        beat.notesOrDeliverable ||
        ''
      : beat.notesOrDeliverable;

    const nextVisual =
      cleanText(patch.visualDirection ?? patch.visualCue, 400) ||
      (options?.isHybridStoryboard && (nextCamera || nextAction)
        ? [nextCamera, nextAction].filter(Boolean).join(' — ').slice(0, 400)
        : beat.visualCue);

    const rawNextDelivery = cleanText(patch.deliveryNote ?? patch.delivery_note, 320) || beat.deliveryNote || '';
    const nextDeliveryNote = reconcileStaleCueQuotes(rawNextDelivery, nextSpoken);

    const rawNextAudioCue = cleanText(patch.audioOrCutCue ?? patch.audio_or_cut_cue, 240) || beat.audioOrCutCue || '';
    const nextAudioOrCutCue = reconcileStaleCueQuotes(rawNextAudioCue, nextSpoken);

    const patchOnScreen = cleanText(patch.onScreenText ?? patch.on_screen_text, 120);
    let nextOnScreenText = patchOnScreen || beat.onScreenText || '';
    if (!patchOnScreen && spokenChanged && beat.onScreenText) {
      const oldSpokenTokens = new Set(extractContentTokens(beat.spokenScript));
      const newSpokenTokens = new Set(extractContentTokens(nextSpoken));
      const onScreenTokens = extractContentTokens(beat.onScreenText);
      const staleMatches = onScreenTokens.filter(
        (t) => oldSpokenTokens.has(t) && !newSpokenTokens.has(t)
      );
      if (staleMatches.length >= 1) {
        nextOnScreenText = buildOnScreenTextFromSpoken(nextSpoken) || nextOnScreenText;
      }
    }

    return {
      ...beat,
      ...(options?.isHybridStoryboard
        ? {
            section: cleanText(patch.label ?? patch.section, 100) || beat.section,
            cameraAndFraming: nextCamera,
            actionAndLighting: nextAction,
            notesOrDeliverable: nextNotes,
          }
        : {}),
      spokenScript: nextSpoken,
      visualCue: nextVisual,
      deliveryNote: nextDeliveryNote,
      audioOrCutCue: nextAudioOrCutCue,
      onScreenText: nextOnScreenText,
    };
  });

  const updatedTimeline = reallocateProportionalBeatTimestamps(updatedTimelineRaw, durationTarget);

  const updatedFullSpoken = updatedTimeline
    .map((b) => b.spokenScript)
    .filter(Boolean)
    .join(' ')
    .trim();

  const updatedSections: ScriptSectionItem[] = updatedTimeline.map((b) => ({
    label: b.section,
    timecode: b.timeSegment,
    spoken_line: b.spokenScript,
    visual_cue: b.visualCue,
    delivery_note: b.deliveryNote,
    ...(b.referenceBeatLabel ? { referenceBeatLabel: b.referenceBeatLabel } : {}),
  }));

  const updatedAudioDirection =
    updatedTimeline
      .map((b) => b.audioOrCutCue)
      .filter(Boolean)
      .slice(0, 4)
      .join(' · ') || baseScript.audioDirection;

  const updatedBeat1Hook = updatedTimeline[0]?.onScreenText || baseScript.activeOnScreenHook;

  return normalizeScriptClockTimestamps({
    ...baseScript,
    timeline: updatedTimeline,
    sections: updatedSections,
    full_spoken_script: updatedFullSpoken,
    audioDirection: updatedAudioDirection,
    activeOnScreenHook: updatedBeat1Hook,
  });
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
  effectiveDurationSec?: number;
  shootStyle?: string;
  extraDirection?: string;
  storyAngleKey?: StoryAngleKey;
  storyAngleLabel?: string;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  difficultyLevel?: DifficultyLevelKey;
  mustIncludeLine?: string;
  keyPoints?: string[];
  structureArchetype?: string;
  appliedRuleIds?: string[];
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs;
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
    effectiveDurationSec,
    shootStyle,
    extraDirection,
    storyAngleKey,
    storyAngleLabel,
    storyAngleAnswer,
    endingStyle,
    deliveryTone,
    footageReality,
    difficultyLevel,
    mustIncludeLine,
    keyPoints,
    structureArchetype,
    appliedRuleIds,
    adaptFormatId,
    formatInputs,
  } = params;

  const durationForGeneration =
    typeof effectiveDurationSec === 'number' &&
    Number.isFinite(effectiveDurationSec) &&
    effectiveDurationSec >= 15
      ? Math.max(15, Math.min(120, Math.round(effectiveDurationSec)))
      : targetDurationSec;

  const nowIso = new Date().toISOString();
  const scriptId = `script-brief-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const subjectText = extractAnswerString(answers, 'subject');
  const isDeepVisual = isDeepVisualAdaptFormatId(adaptFormatId);
  const deliverableType = resolveFormatDeliverableType(adaptFormatId, formatInputs);
  const isShotList = deliverableType === 'shot_list';
  const isHybridStoryboard = isDeepVisual && !isShotList;
  const isSilent = isSilentShotListMode(adaptFormatId, formatInputs);
  const resolvedAudioMode = normalizeCinematicAudioMode(formatInputs?.audioMode);
  const resolvedFormats = mapShootStyleToFormats(shootStyle, {
    adaptFormatId,
    audioMode: resolvedAudioMode,
    formatInputs,
  });

  const normalizedBlueprint =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

  const title = cleanText(rawAi.title, 120) || subjectText.slice(0, 90);
  const subtitle = sanitizeScriptSubtitle(
    rawAi.subtitle,
    `${brainCtx.dna.primaryNiche || 'Creator'} · ${durationForGeneration}s Brief`
  );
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

  // Normalize contiguous timestamps: visual cut windows for shot lists, word-proportional for spoken scripts
  const maxBeatsAllowed = isShotList ? 12 : 8;
  const clampedCount = Math.max(1, Math.min(maxBeatsAllowed, rawBeats.length));
  const slicedRawBeats = rawBeats.slice(0, clampedCount).map((item) => asRecord(item) || {});
  const refNormBreakdown = normalizeReelAiBreakdown(referenceReel?.aiBreakdown);
  const refCutCadenceSec = refNormBreakdown?.visualBlueprint?.cutCadenceSec ?? null;

  const timeline: TimelineBeat[] = isShotList
    ? (() => {
        const visualWindows = allocateVisualCutTimestamps(
          slicedRawBeats,
          durationForGeneration,
          refCutCadenceSec
        );
        return slicedRawBeats.map((rec, idx) => {
          const win = visualWindows[idx];
          const section =
            cleanText(rec.label ?? rec.section, 100) ||
            `Shot ${String(idx + 1).padStart(2, '0')}`;
          const referenceBeatLabel =
            cleanText(rec.referenceBeatLabel, 80) ||
            normalizedBlueprint?.beatSkeleton[idx]?.label ||
            undefined;
          const cameraAndFraming = cleanText(
            rec.cameraAndFraming ?? rec.camera_and_framing ?? rec.visualDirection ?? rec.visualCue,
            400
          );
          const actionAndLighting = cleanText(
            rec.actionAndLighting ?? rec.action_and_lighting,
            400
          );
          const rawVisualDirection = cleanText(
            rec.visualDirection ?? rec.visualCue ?? rec.visual_cue,
            400
          );
          const visualCue =
            rawVisualDirection ||
            [cameraAndFraming, actionAndLighting].filter(Boolean).join(' — ').slice(0, 400);
          const audioOrCutCue = cleanText(rec.audioOrCutCue, 260);
          const notesOrDeliverable = cleanText(
            rec.notesOrDeliverable ?? rec.notes_or_deliverable,
            320
          );
          const deliveryNote = cleanText(rec.deliveryNote ?? rec.delivery_note, 320);
          const rawOnScreen = cleanText(rec.onScreenText, 140);
          const beatOnScreenText =
            adaptFormatId === 'cinematic_broll' && resolvedAudioMode === 'music_sfx'
              ? rawOnScreen
              : rawOnScreen ||
                (idx === 0 &&
                ((adaptFormatId === 'cinematic_broll' && resolvedAudioMode === 'minimal_text') ||
                  adaptFormatId === 'before_after' ||
                  adaptFormatId === 'pov_day_in_life')
                  ? activeOnScreenHook
                  : '');
          const spokenScript = isSilent
            ? ''
            : cleanText(rec.spokenText ?? rec.spokenScript ?? rec.spoken_line, 600);

          return {
            id: `${scriptId}-beat-${idx + 1}`,
            timeSegment: win?.timeSegment || formatTimeSegment(0, durationForGeneration),
            section,
            visualCue,
            cameraAndFraming,
            actionAndLighting,
            notesOrDeliverable,
            onScreenText: beatOnScreenText,
            spokenScript,
            targetDurationSeconds: Math.max(1, Math.round(win?.durationSec ?? 3)),
            deliveryNote,
            audioOrCutCue,
            ...(referenceBeatLabel ? { referenceBeatLabel } : {}),
          };
        });
      })()
    : (() => {
        const beatSpokenWords = slicedRawBeats.map((rec) =>
          countSpokenWords(cleanText(rec.spokenText ?? rec.spokenScript ?? rec.spoken_line, 1500))
        );
        const proportionalWindows = allocateWordProportionalDurations(
          beatSpokenWords,
          durationForGeneration
        );

        return slicedRawBeats.map((rec, idx) => {
          const win = proportionalWindows[idx];
          const startSec = win?.startSec ?? 0;
          const endSec = win?.endSec ?? durationForGeneration;

          const section = cleanText(rec.label ?? rec.section, 100) || `Beat ${idx + 1}`;
          const referenceBeatLabel =
            cleanText(rec.referenceBeatLabel, 80) ||
            normalizedBlueprint?.beatSkeleton[idx]?.label ||
            undefined;
          const isDualRoleDeliverable = deliverableType === 'dual_role_script';
          const rawBeatSpoken = cleanMultilineText(
            rec.spokenText ?? rec.spokenScript ?? rec.spoken_line,
            1500
          );
          const spokenScript = isDualRoleDeliverable
            ? rawBeatSpoken
            : formatBeatForReadability(rawBeatSpoken);
          const deliveryNote = cleanText(rec.deliveryNote ?? rec.delivery_note, 320);
          const cameraAndFraming = isHybridStoryboard
            ? cleanText(
                rec.cameraAndFraming ?? rec.camera_and_framing ?? rec.visualDirection ?? rec.visualCue,
                400
              )
            : '';
          const actionAndLighting = isHybridStoryboard
            ? cleanText(rec.actionAndLighting ?? rec.action_and_lighting, 400)
            : '';
          const notesOrDeliverable = isHybridStoryboard
            ? cleanText(rec.notesOrDeliverable ?? rec.notes_or_deliverable, 320)
            : '';
          const rawVisualCue = cleanText(
            rec.visualDirection ?? rec.visualCue ?? rec.visual_cue,
            400
          );
          const visualCue =
            rawVisualCue ||
            (isHybridStoryboard
              ? [cameraAndFraming, actionAndLighting].filter(Boolean).join(' — ').slice(0, 400)
              : '');
          const audioOrCutCue = cleanText(rec.audioOrCutCue, 260);
          const beatOnScreenText =
            idx === 0
              ? activeOnScreenHook || cleanText(rec.onScreenText, 120)
              : cleanText(rec.onScreenText, 120);

          return {
            id: `${scriptId}-beat-${idx + 1}`,
            timeSegment: formatTimeSegment(startSec, endSec),
            section,
            visualCue,
            ...(isHybridStoryboard
              ? {
                  cameraAndFraming,
                  actionAndLighting,
                  notesOrDeliverable,
                }
              : {}),
            onScreenText: beatOnScreenText,
            spokenScript,
            targetDurationSeconds: Math.max(1, endSec - startSec),
            deliveryNote,
            audioOrCutCue,
            ...(referenceBeatLabel ? { referenceBeatLabel } : {}),
          };
        });
      })();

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
    .join('\n\n')
    .trim();

  const socialCaption = sanitizeCaptionCoreOffers(
    cleanMultilineText(rawAi.socialCaption ?? rawAi.caption, 2400),
    brainCtx.dna.coreOffers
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
    ...(difficultyLevel ? { difficultyLevel } : {}),
    ...(mustIncludeLine ? { mustIncludeLine } : {}),
    ...(Array.isArray(keyPoints) && keyPoints.length > 0 ? { keyPoints } : {}),
    ...(adaptFormatId ? { adaptFormatId } : {}),
    ...(formatInputs ? { formatInputs } : {}),
    generatedAt: nowIso,
  };

  const resolvedStructureArchetype =
    adaptFormatId === 'cinematic_broll'
      ? 'cinematic_visual_montage'
      : adaptFormatId === 'voiceover_broll'
        ? 'voiceover_broll_essay'
        : adaptFormatId === 'before_after'
          ? 'before_after_transformation'
          : adaptFormatId === 'pov_day_in_life'
            ? 'pov_day_in_life_vlog'
            : adaptFormatId === 'storytelling_minidoc'
              ? 'storytelling_minidoc_arc'
              : adaptFormatId === 'tutorial_breakdown'
                ? 'tutorial_step_breakdown'
                : adaptFormatId === 'listicle_tips'
                  ? 'listicle_rapid_tips'
                  : adaptFormatId === 'split_screen_comparison'
                    ? 'split_screen_comparison_vs'
                    : adaptFormatId === 'street_interview'
                      ? 'street_interview_qa'
                      : adaptFormatId === 'skit_character'
                        ? 'skit_character_dialogue'
                        : inferStructureArchetype({
                            structureArchetype,
                            topic: subjectText,
                            title,
                            category: brainCtx.dna.primaryNiche,
                            format: resolvedFormats.productionFormat,
                            templateId: storyAngleKey,
                          });

  const initialAiBeatsSnapshot = timeline.map((b, idx) => ({
    id: b.id,
    beatIndex: idx,
    label: b.section,
    spokenScript: b.spokenScript,
    onScreenText: b.onScreenText,
    visualCue: b.visualCue,
  }));

  const packedScript: GeneratedBriefScript = {
    id: scriptId,
    dayNumber: 1,
    seriesTotal: 30,
    title,
    subtitle,
    category: brainCtx.dna.primaryNiche || 'Reel Script',
    targetLength: `~${durationForGeneration} seconds`,
    targetDurationSeconds: durationForGeneration,
    targetLengthSec: durationForGeneration,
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
    initialAiBeatsSnapshot,
    structureArchetype: resolvedStructureArchetype,
    ...(appliedRuleIds && appliedRuleIds.length > 0 ? { appliedRuleIds } : {}),
  };

  // Preserve visual cut timestamps intact for shot_list deliverables; only run spoken-word clock normalizer for spoken scripts
  return isShotList ? packedScript : normalizeScriptClockTimestamps(packedScript);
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
  const durationForGeneration =
    typeof params.effectiveDurationSec === 'number' &&
    Number.isFinite(params.effectiveDurationSec) &&
    params.effectiveDurationSec >= 15
      ? Math.max(15, Math.min(120, Math.round(params.effectiveDurationSec)))
      : targetDurationSec;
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
  const resolvedDifficultyLevel = resolveDifficultyLevelKey(params.difficultyLevel);
  const resolvedMustIncludeLine = cleanText(params.mustIncludeLine || '', 400) || undefined;

  const activeStructureContract =
    params.structureContract ||
    (params.blueprintId ? compileProvenBlueprintByIdContract(params.blueprintId) : null) ||
    null;

  const resolvedArchetype =
    activeStructureContract?.structureArchetype ||
    inferStructureArchetype({
      topic: subject,
      category: brainCtx.dna.primaryNiche,
      format: mapShootStyleToFormats(shootStyle).productionFormat,
      templateId: resolvedStoryAngleKey || params.blueprintId,
    });

  const [learningCtx, perfRules] = await Promise.all([
    (
      deps.getScriptLearningContextFn
        ? deps.getScriptLearningContextFn({
            userId,
            profileId,
            structureArchetype: resolvedArchetype,
            format: mapShootStyleToFormats(shootStyle).productionFormat,
            trackRetrieval: true,
          })
        : getScriptLearningContext({
            userId,
            profileId,
            structureArchetype: resolvedArchetype,
            format: mapShootStyleToFormats(shootStyle, {
              adaptFormatId: params.adaptFormatId,
              formatInputs: params.formatInputs,
            }).productionFormat,
            trackRetrieval: true,
          })
    ).catch(() => null),
    (
      deps.listVerifiedPerformanceRulesFn
        ? deps.listVerifiedPerformanceRulesFn({ userId, profileId, limit: 5 })
        : Array.isArray(brainCtx.verifiedPerformanceRules)
          ? Promise.resolve(brainCtx.verifiedPerformanceRules)
          : listVerifiedPerformanceRules({ userId, profileId, limit: 5 })
    ).catch(() => [] as EpisodicMemoryRow[]),
  ]);

  const hasSavedVoiceMemories =
    (Array.isArray(learningCtx?.goldenExemplars) && learningCtx.goldenExemplars.length > 0) ||
    (Array.isArray(learningCtx?.learnedRules) && learningCtx.learnedRules.length > 0) ||
    (Array.isArray(brainCtx.voicePlaybookRules) && brainCtx.voicePlaybookRules.length > 0) ||
    (Array.isArray(brainCtx.episodicMemories) &&
      brainCtx.episodicMemories.some(
        (m) => m.category === 'golden_exemplar' || m.category === 'voice_rule'
      ));

  const isDeepVisual = isDeepVisualAdaptFormatId(params.adaptFormatId);
  const resolvedDeliverableType = resolveFormatDeliverableType(
    params.adaptFormatId,
    params.formatInputs
  );
  const isShotList = resolvedDeliverableType === 'shot_list';
  const isHybridStoryboard = isDeepVisual && !isShotList;
  const isSilent = isSilentShotListMode(params.adaptFormatId, params.formatInputs);
  const resolvedAudioMode = normalizeCinematicAudioMode(params.formatInputs?.audioMode);
  const refVisualBlueprint =
    normalizeReelAiBreakdown(params.referenceReel?.aiBreakdown)?.visualBlueprint ?? null;

  const resolvedKeyPoints = Array.isArray(params.keyPoints)
    ? params.keyPoints.map((p) => cleanText(p, 240)).filter(Boolean).slice(0, 12)
    : [];

  const staticBasePrompt =
    isDeepVisual && params.adaptFormatId
      ? buildDeepFormatStage1Prompt({
          adaptFormatId: params.adaptFormatId,
          brainCtx,
          rawCreatorDna: creatorDnaInput,
          referenceReel: params.referenceReel,
          visualBlueprint: refVisualBlueprint,
          structureContract: activeStructureContract,
          primaryInput:
            cleanText(
              params.formatInputs?.primaryInput || params.formatInputs?.sceneSubjectLocation || '',
              1000
            ) || subject,
          secondaryInput:
            cleanText(
              params.formatInputs?.secondaryInput || params.formatInputs?.moodOrStoryBeat || '',
              1200
            ) ||
            resolvedStoryAngleAnswer ||
            undefined,
          keyPoints: resolvedKeyPoints.length > 0 ? resolvedKeyPoints : undefined,
          formatInputs: params.formatInputs,
          shootStyle,
          targetDurationSec: durationForGeneration,
          videoGoal,
          referenceCtaDirective: params.referenceCtaDirective,
        })
      : buildScriptGenerationPrompt({
          brainCtx,
          mode: params.mode,
          referenceReel: params.referenceReel,
          referenceBlueprint: normalizedBlueprint,
          blueprintId: params.blueprintId,
          blueprintStructure: params.blueprintStructure,
          structureContract: activeStructureContract,
          answers: params.answers,
          hookResolution,
          dynamicQuestions: sanitizedDynamicQuestions,
          dynamicAnswers: cleanDynamicAnswers,
          targetDurationSec,
          effectiveDurationSec: durationForGeneration,
          shootStyle,
          extraDirection,
          storyAngleKey: resolvedStoryAngleKey,
          storyAngleLabel: resolvedStoryAngleLabel,
          storyAngleAnswer: resolvedStoryAngleAnswer,
          endingStyle: resolvedEndingStyle,
          deliveryTone: resolvedDeliveryTone,
          footageReality: resolvedFootageReality,
          difficultyLevel: resolvedDifficultyLevel,
          mustIncludeLine: resolvedMustIncludeLine,
          keyPoints: resolvedKeyPoints.length > 0 ? resolvedKeyPoints : undefined,
          selectedConcept: params.selectedConcept || null,
          conceptRefinementNote: cleanText(params.conceptRefinementNote || '', 320) || undefined,
          hasSavedVoiceMemories,
          referenceCtaDirective: params.referenceCtaDirective,
        });

  const perfRulesBlock = formatPerformanceRulesPromptBlock(perfRules, 5);
  // Strictly append Hand 4B performance rules & dynamic AI Playbook AFTER the static prefix-cached prompt head
  const dynamicSuffixes = isShotList
    ? [perfRulesBlock].filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [perfRulesBlock, learningCtx?.promptBlock].filter(
        (s): s is string => typeof s === 'string' && s.trim().length > 0
      );
  const scriptUiLang = normalizeUiLanguage(params.uiLanguage);
  const scriptLangDirective = buildAiLanguageDirective({
    uiLanguage: scriptUiLang,
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });
  const basePromptBody =
    dynamicSuffixes.length > 0
      ? `${staticBasePrompt}\n\n${dynamicSuffixes.join('\n\n')}`
      : staticBasePrompt;
  const basePrompt = `${scriptLangDirective}\n\n${basePromptBody}`;

  const responseSchema: Record<string, unknown> = isDeepVisual
    ? CINEMATIC_SHOT_LIST_RESPONSE_SCHEMA
    : {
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
    answers: params.answers,
    hookSelectionMode: hookResolution.mode,
    selectedHookBankItem:
      hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
    dynamicQuestions: sanitizedDynamicQuestions,
    dynamicAnswers: cleanDynamicAnswers,
    targetDurationSec,
    effectiveDurationSec: durationForGeneration,
    shootStyle,
    extraDirection,
    storyAngleKey: resolvedStoryAngleKey,
    storyAngleLabel: resolvedStoryAngleLabel,
    storyAngleAnswer: resolvedStoryAngleAnswer,
    endingStyle: resolvedEndingStyle,
    deliveryTone: resolvedDeliveryTone,
    footageReality: resolvedFootageReality,
    difficultyLevel: resolvedDifficultyLevel,
    mustIncludeLine: resolvedMustIncludeLine,
    ...(resolvedKeyPoints.length > 0 ? { keyPoints: resolvedKeyPoints } : {}),
    structureArchetype: resolvedArchetype,
    appliedRuleIds: learningCtx?.appliedRuleIds || [],
    adaptFormatId: params.adaptFormatId,
    formatInputs: params.formatInputs,
  });

  const validateCandidate = (scriptObj: GeneratedBriefScript) =>
    isDeepVisual && params.adaptFormatId
      ? validateDeepFormatOutput({
          adaptFormatId: params.adaptFormatId,
          script: scriptObj as unknown as Record<string, unknown>,
          formatInputs: params.formatInputs,
          tabooWords: brainCtx.dna.tabooWords,
        })
      : validateGeneratedScriptOutput({
          script: scriptObj as unknown as Record<string, unknown>,
          mode: params.mode,
          referenceReel: params.referenceReel,
          answers: params.answers,
          tabooWords: brainCtx.dna.tabooWords,
        });

  let validation = validateCandidate(candidateScript);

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
    ...(isDeepVisual
      ? {
          cameraAndFraming: b.cameraAndFraming,
          actionAndLighting: b.actionAndLighting,
          notesOrDeliverable: b.notesOrDeliverable,
        }
      : {}),
    spokenText: b.spokenScript,
    deliveryNote: b.deliveryNote,
    visualDirection: b.visualCue,
    audioOrCutCue: b.audioOrCutCue,
    onScreenText: b.onScreenText,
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
      answers: params.answers,
      hookSelectionMode: hookResolution.mode,
      selectedHookBankItem:
        hookResolution.mode === 'hook_bank' ? params.selectedHookBankItem || null : null,
      dynamicQuestions: sanitizedDynamicQuestions,
      dynamicAnswers: cleanDynamicAnswers,
      targetDurationSec,
      effectiveDurationSec: durationForGeneration,
      shootStyle,
      extraDirection,
      storyAngleKey: resolvedStoryAngleKey,
      storyAngleLabel: resolvedStoryAngleLabel,
      storyAngleAnswer: resolvedStoryAngleAnswer,
      endingStyle: resolvedEndingStyle,
      deliveryTone: resolvedDeliveryTone,
      footageReality: resolvedFootageReality,
      difficultyLevel: resolvedDifficultyLevel,
      mustIncludeLine: resolvedMustIncludeLine,
      ...(resolvedKeyPoints.length > 0 ? { keyPoints: resolvedKeyPoints } : {}),
      structureArchetype: resolvedArchetype,
      appliedRuleIds: learningCtx?.appliedRuleIds || [],
      adaptFormatId: params.adaptFormatId,
      formatInputs: params.formatInputs,
    });

    validation = validateCandidate(candidateScript);

    if (!validation.valid) {
      const err = new Error(
        `Generated script failed validation after corrective retry: ${validation.violations.join('; ')}`
      ) as Error & { violations?: string[]; statusCode?: number };
      err.violations = validation.violations;
      err.statusCode = 502;
      throw err;
    }
  }

  // Bounded Stage 2 -> max-1 Stage 3 surgical revision -> score-gate rollback
  const targetCtaType =
    normalizedBlueprint?.cta?.type ||
    (resolvedEndingStyle ? String(resolvedEndingStyle) : null);
  const criticOutcome = await runCriticAndBoundedRevisionGate(
    {
      stage1Script: candidateScript,
      structureContract: activeStructureContract,
      targetDurationSec: durationForGeneration,
      tabooWords: brainCtx.dna.tabooWords,
      toneOfVoice: brainCtx.dna.toneOfVoice,
      creatorNiche: brainCtx.dna.primaryNiche,
      targetCtaType,
      adaptFormatId: params.adaptFormatId,
      formatInputs: params.formatInputs,
      deliverableType: isDeepVisual ? resolvedDeliverableType : undefined,
      audioMode: isDeepVisual ? resolvedAudioMode : undefined,
      visualBlueprint: isDeepVisual ? refVisualBlueprint : undefined,
      remainingRouteBudgetMs: Math.max(0, routeDeadlineMs - Date.now()),
      applySurgicalRevisionToScript: (rawRevisionAi, baseScript) =>
        applySurgicalRevisionToScript(rawRevisionAi, baseScript, durationForGeneration, {
          isShotList,
          isHybridStoryboard,
          isSilent,
          audioMode: resolvedAudioMode,
          adaptFormatId: params.adaptFormatId,
          formatInputs: params.formatInputs,
        }),
      validateRevisedScript: (candidate) => validateCandidate(candidate).valid,
    },
    deps.criticDeps
  );

  const finalArchetype =
    params.adaptFormatId === 'cinematic_broll'
      ? 'cinematic_visual_montage'
      : params.adaptFormatId === 'voiceover_broll'
        ? 'voiceover_broll_essay'
        : params.adaptFormatId === 'before_after'
          ? 'before_after_transformation'
          : params.adaptFormatId === 'pov_day_in_life'
            ? 'pov_day_in_life_vlog'
            : params.adaptFormatId === 'storytelling_minidoc'
              ? 'storytelling_minidoc_arc'
              : params.adaptFormatId === 'tutorial_breakdown'
                ? 'tutorial_step_breakdown'
                : params.adaptFormatId === 'listicle_tips'
                  ? 'listicle_rapid_tips'
                  : params.adaptFormatId === 'split_screen_comparison'
                    ? 'split_screen_comparison_vs'
                    : params.adaptFormatId === 'street_interview'
                      ? 'street_interview_qa'
                      : params.adaptFormatId === 'skit_character'
                        ? 'skit_character_dialogue'
                        : resolvedArchetype;

  const finalCandidate: GeneratedBriefScript = {
    ...criticOutcome.finalScript,
    ...(activeStructureContract ? { structureContract: activeStructureContract } : {}),
    structureArchetype: finalArchetype,
    qualityAudit: criticOutcome.qualityAudit,
    initialAiBeatsSnapshot: criticOutcome.finalScript.timeline.map((b, idx) => ({
      id: b.id,
      beatIndex: idx,
      index: idx + 1,
      label: b.section,
      spokenScript: b.spokenScript,
      onScreenText: b.onScreenText,
      visualCue: b.visualCue,
    })),
    creativeBrief: {
      ...criticOutcome.finalScript.creativeBrief,
      ...(params.blueprintId ? { blueprintId: params.blueprintId } : {}),
      ...(params.blueprintStructure ? { blueprintStructure: params.blueprintStructure } : {}),
      ...(activeStructureContract ? { structureContract: activeStructureContract } : {}),
      ...(params.selectedConcept ? { selectedConcept: params.selectedConcept } : {}),
      ...(params.conceptRefinementNote
        ? { conceptRefinementNote: cleanText(params.conceptRefinementNote, 320) }
        : {}),
      ...(params.adaptFormatId ? { adaptFormatId: params.adaptFormatId } : {}),
      ...(params.formatInputs ? { formatInputs: params.formatInputs } : {}),
      structureArchetype: finalArchetype,
    },
  };

  return {
    script: finalCandidate,
    validationPassed: true,
    retriedForValidation,
    ...(normalizedBlueprint?.analysisDepth ? { analysisDepth: normalizedBlueprint.analysisDepth } : {}),
    effectiveDurationSec: durationForGeneration,
  };
}

export function buildScriptConceptsPrompt(
  params: BuildScriptGenerationPromptParams & { avoidConceptTitles?: string[] }
): string {
  const {
    brainCtx,
    mode,
    referenceReel,
    referenceBlueprint,
    blueprintId,
    blueprintStructure,
    structureContract,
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
    difficultyLevel,
    mustIncludeLine = '',
    avoidConceptTitles = [],
  } = params;

  const subject = extractAnswerString(answers, 'subject');
  const videoGoal = extractAnswerString(answers, 'video_goal');
  const personalProof =
    cleanText(storyAngleAnswer || '', 800) || extractAnswerString(answers, 'personal_proof');
  const resolvedAngleKey = normalizeStoryAngleKey(storyAngleKey);
  const resolvedAngleLabel =
    cleanText(storyAngleLabel || '', 120) ||
    (resolvedAngleKey ? STORY_ANGLE_SPECS[resolvedAngleKey].label : 'Personal Proof / Real Example');
  const resolvedEnding = normalizeEndingStyleKey(endingStyle);
  const resolvedTone = normalizeDeliveryToneKey(deliveryTone);
  const resolvedFootage = normalizeFootageRealityKey(footageReality);
  const resolvedDifficulty = resolveDifficultyLevelKey(difficultyLevel);
  const cleanMustInclude = cleanText(mustIncludeLine, 400);
  const compiledBrainBlock = compileBrainPromptBlock(brainCtx, {
    skipPerformanceRules: true,
    skipVoicePlaybookRules: true,
    structuredJsonMode: true,
  });

  const normalizedBp =
    mode === 'adapt_reference' && referenceBlueprint
      ? normalizeReferenceVideoBlueprint(referenceBlueprint)
      : null;

  const resolvedBlueprintStructure: BlueprintPromptStructure | null =
    blueprintStructure ||
    (blueprintId
      ? (() => {
          const bp = getProvenScriptBlueprintById(blueprintId);
          return bp ? toPromptBlueprintStructure(bp) : null;
        })()
      : null);

  const slotLines: string[] = [];
  if (structureContract && structureContract.requiredSlots.length > 0) {
    for (const slot of structureContract.requiredSlots) {
      const ans =
        cleanText(dynamicAnswers[`slot_${slot.slotId}`] || dynamicAnswers[slot.slotId] || '', 400) ||
        cleanText(
          Array.isArray(answers[`slot_${slot.slotId}`])
            ? (answers[`slot_${slot.slotId}`] as string[]).join(', ')
            : (answers[`slot_${slot.slotId}`] as string) || '',
          400
        );
      if (ans) slotLines.push(`- ${slot.label}: "${ans}"`);
    }
  } else if (dynamicQuestions.length > 0) {
    for (const dq of dynamicQuestions.slice(0, MAX_DYNAMIC_QUESTIONS)) {
      const ans = cleanText(dynamicAnswers[dq.id] || '', 400);
      if (ans) slotLines.push(`- [${dq.targetBeatLabel}] ${dq.label}: "${ans}"`);
    }
  }

  const refBlock = normalizedBp
    ? [
        `REFERENCE VIDEO STRUCTURE TO ADAPT (ADAPT MECHANICS/PACING ONLY — NEVER COPY TOPIC OR @HANDLE):`,
        `- Why Reference Worked: ${normalizedBp.whyItWorked}`,
        `- Hook Mechanic: ${normalizedBp.hook.mechanicType} (${normalizedBp.hook.whyItStopsScroll})`,
        `- Beat Skeleton: ${normalizedBp.beatSkeleton.map((b) => `${b.index}. ${b.label} (${b.purpose})`).join(' -> ')}`,
        `- Visual Grammar: ${normalizedBp.visualGrammar.framingAndBalance} | Cuts: ${normalizedBp.visualGrammar.cutRhythm}`,
        referenceReel?.creatorHandle
          ? `- FORBIDDEN LEAK TOKEN: Never write "@${referenceReel.creatorHandle.replace(/^@+/, '')}" or "${referenceReel.creatorHandle.replace(/^@+/, '')}" anywhere.`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : resolvedBlueprintStructure
      ? `PROVEN BLUEPRINT: ${resolvedBlueprintStructure.name} (${resolvedBlueprintStructure.retentionHookMechanic}) — Beats: ${resolvedBlueprintStructure.beats.map((b) => b.label).join(' -> ')}`
      : '';

  const avoidList = sanitizeAvoidConceptTitles(avoidConceptTitles);
  const avoidBlock =
    avoidList.length > 0
      ? `PREVIOUS CONCEPTS ALREADY SHOWN (DO NOT REPEAT OR PARAPHRASE THESE — PITCH 3 GENUINELY DIFFERENT DIRECTIONS):\n${avoidList
          .map((t, i) => `${i + 1}. ${t}`)
          .join('\n')}`
      : '';

  const polishLines = [
    resolvedEnding ? `- Ending / CTA Style: ${ENDING_STYLE_DIRECTIVES[resolvedEnding].directive}` : '',
    resolvedTone ? `- Delivery Tone: ${DELIVERY_TONE_DIRECTIVES[resolvedTone].directive}` : '',
    resolvedFootage ? `- Footage Reality: ${FOOTAGE_REALITY_DIRECTIVES[resolvedFootage].directive}` : '',
    `- ${buildDifficultyPromptDirective(resolvedDifficulty, 'concepts')}`,
    cleanMustInclude ? `- Must-Include Detail: "${cleanMustInclude}"` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return `You are a world-class Short-Form Creative Director pitching 3 GENUINELY DISTINCT video script concepts to a creator BEFORE writing the full word-for-word script.
The creator filled out a detailed brief and wants to choose WHICH concept direction feels sharpest before committing to a full ${targetDurationSec}-second script.

${compiledBrainBlock}

CREATOR'S FULL BRIEF INPUTS (GROUND EVERY CONCEPT SPECIFICALLY IN THESE):
- Core Subject / Idea: ${subject}
- Video Goal: ${videoGoal || 'Position / Show Expertise'}
- ${resolvedAngleLabel}: ${personalProof || '(use authentic, grounded creator workflow — never invent fake stats)'}
- Shoot Style: ${shootStyle}
- Target Duration: ${targetDurationSec}s
${extraDirection ? `- Extra Direction: ${extraDirection}` : ''}
${slotLines.length > 0 ? `\nCREATOR SLOT INPUTS:\n${slotLines.join('\n')}` : ''}

${hookResolution.promptInstruction}

${polishLines ? `POLISH & PRODUCTION CONSTRAINTS:\n${polishLines}` : ''}

${refBlock}

${avoidBlock}

PITCH REQUIREMENTS (STRICT — ZERO GENERIC TEMPLATES):
1. Return EXACTLY 3 distinct, shoot-worthy script concepts in the "concepts" array. Each concept MUST take a clearly different creative angle (e.g., Concept 1: sharp contrarian/tension reframe; Concept 2: visual show-don't-tell proof or breakdown; Concept 3: personal story / emotional turning point or unconventional perspective).
2. Write strictly in "${brainCtx.dna.contentOutputLanguage}" matching "${brainCtx.dna.toneOfVoice || 'direct human clarity'}".
3. NEVER write Mad-Libs boilerplate or concatenated niche lists (e.g., NEVER write "Most people in Niche A + Niche B + Niche C miss this...", NEVER write "Adapt '...' for ...", NEVER use "In today's fast-paced world", "Let's dive in", "Game-changer", "Secret sauce", or "[insert ...]").
4. Make every concept concrete, specific to the creator's exact subject & brief answers, and immediately shootable with their gear ("${brainCtx.dna.gearFormat || 'smartphone + natural light'}").
5. Do NOT write the full word-for-word script yet — pitch clear, compelling concepts so the creator can compare and pick their favorite:
   - id: "concept-1", "concept-2", "concept-3"
   - angleTag: 2–4 word crisp angle label (e.g., "Contrarian Reframe", "Visual Proof Test", "Story Turning Point")
   - title: specific, punchy video concept title (6–12 words)
   - premise: 1–2 concrete sentences explaining clearly what this version of the video is about and the twist/payoff
   - openingHook: the exact scroll-stopping opening spoken line preview (1 sharp sentence, natural human speech)
   - visualHookIdea: 1 crisp sentence describing the exact opening 3-second visual frame/action
   - beatOutline: array of 3 to 4 concise sequential story beats (Hook -> Escalation/Proof -> Turn -> Payoff) showing how the narrative flows
   - whyItWorks: 1 sharp sentence explaining why this specific angle fits the creator's voice & target audience
${
    brainCtx.dna.tabooWords.length > 0
      ? `6. TABOO WORDS (STRICTLY FORBIDDEN ANYWHERE): ${brainCtx.dna.tabooWords.join(', ')}`
      : ''
  }`;
}

export async function generateScriptConceptsFromBrief(
  params: GenerateBriefConceptsParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<GenerateBriefConceptsResult> {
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
  const resolvedDifficultyLevel = normalizeDifficultyLevelKey(params.difficultyLevel);
  const resolvedMustIncludeLine = cleanText(params.mustIncludeLine || '', 400) || undefined;
  const activeStructureContract =
    params.structureContract ||
    (params.blueprintId ? compileProvenBlueprintByIdContract(params.blueprintId) : null) ||
    null;

  const conceptsLangDirective = buildAiLanguageDirective({
    uiLanguage: normalizeUiLanguage(params.uiLanguage),
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });
  const basePrompt = `${conceptsLangDirective}\n\n${buildScriptConceptsPrompt({
    brainCtx,
    mode: params.mode,
    referenceReel: params.referenceReel,
    referenceBlueprint: normalizedBlueprint,
    blueprintId: params.blueprintId,
    blueprintStructure: params.blueprintStructure,
    structureContract: activeStructureContract,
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
    difficultyLevel: resolvedDifficultyLevel,
    mustIncludeLine: resolvedMustIncludeLine,
    avoidConceptTitles: params.avoidConceptTitles,
  })}`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      concepts: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            angleTag: { type: Type.STRING },
            title: { type: Type.STRING },
            premise: { type: Type.STRING },
            openingHook: { type: Type.STRING },
            visualHookIdea: { type: Type.STRING },
            beatOutline: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            whyItWorks: { type: Type.STRING },
          },
          required: [
            'angleTag',
            'title',
            'premise',
            'openingHook',
            'beatOutline',
            'whyItWorks',
          ],
        },
      },
    },
    required: ['concepts'],
  };

  const normalizeOpts = {
    referenceCreatorHandle: params.referenceReel?.creatorHandle || null,
    tabooWords: brainCtx.dna.tabooWords,
    minConcepts: 3,
    maxConcepts: 4,
  };

  const rawAttempt1 = await callAi({
    task: 'script-generate',
    prompt: basePrompt,
    responseSchema,
    maxOutputTokens: 4096,
    timeoutMs: 45_000,
  });

  const mergeUniqueConcepts = (
    existing: BriefScriptConcept[],
    incoming: BriefScriptConcept[]
  ): BriefScriptConcept[] => {
    const merged: BriefScriptConcept[] = [];
    const seenTitles = new Set<string>();
    const seenHooks = new Set<string>();
    for (const item of [...existing, ...incoming]) {
      const tk = item.title.trim().toLowerCase();
      const hk = item.openingHook.trim().toLowerCase();
      if (!tk || !hk || seenTitles.has(tk) || seenHooks.has(hk)) continue;
      seenTitles.add(tk);
      seenHooks.add(hk);
      merged.push({
        ...item,
        id: `concept-${merged.length + 1}`,
      });
      if (merged.length >= 3) break;
    }
    return merged;
  };

  let normalized = normalizeBriefScriptConcepts(
    extractRawConceptCandidates(rawAttempt1),
    normalizeOpts
  );
  let collectedConcepts = mergeUniqueConcepts([], normalized.concepts);
  let latestRejectedReasons = [...normalized.rejectedReasons];

  if (collectedConcepts.length < 3) {
    const missingCount = 3 - collectedConcepts.length;
    const alreadyAcceptedTitles = collectedConcepts.map((c) => `"${c.title}"`).join(', ');
    const correctivePrompt = `${basePrompt}

CRITICAL RETRY — YOUR PREVIOUS OUTPUT RETURNED ONLY ${collectedConcepts.length} VALID CONCEPT(S).
${alreadyAcceptedTitles ? `ALREADY ACCEPTED (DO NOT REPEAT THESE ANGLES OR TITLES): ${alreadyAcceptedTitles}\n` : ''}ISSUES TO FIX: ${latestRejectedReasons.join(' | ') || 'Must return 3 distinct, concrete, non-generic concepts with clear titles, premises, hooks, and 3-beat outlines.'}
Return ${collectedConcepts.length === 0 ? 'EXACTLY 3' : `at least ${missingCount} MORE (ideally 3)`} fresh, concrete, distinct concepts now as strict JSON { "concepts": [...] }.`;

    const rawAttempt2 = await callAi({
      task: 'script-generate',
      prompt: correctivePrompt,
      responseSchema,
      reasoningOverride: 'minimal',
      maxOutputTokens: 4096,
      timeoutMs: 35_000,
    });

    const retryNormalized = normalizeBriefScriptConcepts(
      extractRawConceptCandidates(rawAttempt2),
      normalizeOpts
    );
    collectedConcepts = mergeUniqueConcepts(collectedConcepts, retryNormalized.concepts);
    latestRejectedReasons = retryNormalized.rejectedReasons;
  }

  // Final lightweight repair pass ONLY if we still have < 3 valid concepts
  if (collectedConcepts.length < 3) {
    const missingCount = 3 - collectedConcepts.length;
    const existingList = collectedConcepts
      .map((c, idx) => `${idx + 1}. "${c.title}" (Hook: "${c.openingHook}")`)
      .join('\n');
    const repairPrompt = `${basePrompt}

JSON REPAIR PASS:
We need ${missingCount} more distinct, concrete, non-generic video concept(s) to reach 3 total.
${existingList ? `DO NOT repeat or paraphrase these already accepted concepts:\n${existingList}\n` : ''}Every concept MUST have:
- angleTag (short label)
- title (concrete, >= 8 chars, no generic boilerplate)
- premise (concrete, >= 25 chars)
- openingHook (concrete spoken hook, >= 14 chars)
- beatOutline (array of 3 concise beats)
- whyItWorks (concrete rationale)
Return strict JSON object: { "concepts": [ ... ] } with ${Math.max(missingCount, 3)} distinct concepts.`;

    try {
      const rawAttempt3 = await callAi({
        task: 'script-generate',
        prompt: repairPrompt,
        responseSchema,
        reasoningOverride: 'minimal',
        maxOutputTokens: 3072,
        timeoutMs: 25_000,
      });
      const repairNormalized = normalizeBriefScriptConcepts(
        extractRawConceptCandidates(rawAttempt3),
        normalizeOpts
      );
      collectedConcepts = mergeUniqueConcepts(collectedConcepts, repairNormalized.concepts);
      latestRejectedReasons = repairNormalized.rejectedReasons;
    } catch {
      // Fall through to clean 502 below if repair pass also fails
    }
  }

  if (collectedConcepts.length < 3) {
    const err = new Error(
      'Could not generate 3 distinct script ideas from this brief. Please try again.'
    ) as Error & { statusCode?: number; violations?: string[] };
    err.statusCode = 502;
    err.violations = latestRejectedReasons;
    throw err;
  }

  return {
    concepts: collectedConcepts.slice(0, 3),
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

  const sparksArchetype =
    params.structureContract?.structureArchetype ||
    inferStructureArchetype({
      topic: idea,
      category: brainCtx.dna.primaryNiche,
      format: mapShootStyleToFormats(deliveryFormat).productionFormat,
      templateId: angleKey,
    });
  const [sparksLearningCtx, sparksPerfRules] = await Promise.all([
    (
      deps.getScriptLearningContextFn
        ? deps.getScriptLearningContextFn({
            userId,
            profileId,
            structureArchetype: sparksArchetype,
            format: mapShootStyleToFormats(deliveryFormat).productionFormat,
            trackRetrieval: false,
          })
        : getScriptLearningContext({
            userId,
            profileId,
            structureArchetype: sparksArchetype,
            format: mapShootStyleToFormats(deliveryFormat).productionFormat,
            trackRetrieval: false,
          })
    ).catch(() => null),
    (
      deps.listVerifiedPerformanceRulesFn
        ? deps.listVerifiedPerformanceRulesFn({ userId, profileId, limit: 5 })
        : Array.isArray(brainCtx.verifiedPerformanceRules)
          ? Promise.resolve(brainCtx.verifiedPerformanceRules)
          : listVerifiedPerformanceRules({ userId, profileId, limit: 5 })
    ).catch(() => [] as EpisodicMemoryRow[]),
  ]);
  const sparksPerfBlock = formatPerformanceRulesPromptBlock(sparksPerfRules, 5);
  const sparksDynamicParts = [sparksPerfBlock, sparksLearningCtx?.promptBlock].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0
  );
  const sparksPlaybookSuffix =
    sparksDynamicParts.length > 0 ? `\n\n${sparksDynamicParts.join('\n\n')}` : '';

  const sparksUiLang = normalizeUiLanguage(params.uiLanguage);
  const sparksLangDirective = buildAiLanguageDirective({
    uiLanguage: sparksUiLang,
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });
  const sparksOutputLangName =
    brainCtx.dna.contentOutputLanguage?.trim() || getUiLanguageMeta(sparksUiLang).englishName;

  const prompt = `You are a sharp short-form story producer generating ultra-fast, IDEA-LOCKED suggestions for Tab 2 of a video brief.
${sparksLangDirective}

${compactDnaBlock}

LOCKED TAB 1 BRIEF CONTEXT (100% MANDATORY — STAY STRICTLY ON THIS EXACT IDEA):
- Exact Video Idea: "${idea}"
- Target Length: ${targetLength}s
- Delivery Format: ${deliveryFormat}
- Video Goal: ${videoGoal}
- Active Story Angle (${angleSpec.label}): "${angleSpec.question}"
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
2. Match the creator's Tone of Voice and write hooks strictly in "${sparksOutputLangName}".
3. Zero placeholders like "[insert ...]", zero generic labels like "Contrarian myth-bust" or "Side-by-side comparison"—write real usable lines/beats.
${tabooWords.length > 0 ? `4. NEVER use these taboo words: ${tabooWords.join(', ')}.` : ''}${sparksPlaybookSuffix}`;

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

function buildDeterministicSlotFallbackSuggestions(params: {
  idea: string;
  contract: StructureContract;
  excludeBySlot?: Record<string, string[]>;
}): Record<string, string[]> {
  const shortIdea = params.idea.replace(/[.?!]+$/, '').trim().slice(0, 72) || 'this concept';
  const out: Record<string, string[]> = {};

  for (const slot of params.contract.requiredSlots) {
    const excluded = new Set(
      (params.excludeBySlot?.[slot.slotId] || []).map((s) => s.trim().toLowerCase())
    );
    const labelLower = slot.label.toLowerCase();
    const candidates = slot.isHookSlot
      ? [
          `I tested "${shortIdea}" under one strict rule so you see what holds up.`,
          `Most creators get "${shortIdea}" backwards in the first 3 seconds.`,
          `Here is the exact bet I made on "${shortIdea}" before pressing record.`,
        ]
      : /dip|friction|mistake|fail|problem|risk/.test(labelLower)
        ? [
            `Halfway through "${shortIdea}", my first assumption broke completely on set.`,
            `The real slowdown on "${shortIdea}" happened when lighting shifted mid-take.`,
            `I almost scrapped "${shortIdea}" after two rough takes forced a pivot.`,
          ]
        : /verdict|payoff|takeaway|rule|result|fix/.test(labelLower)
          ? [
              `Keep "${shortIdea}" for controlled setups—skip it when speed matters most.`,
              `One simple rule settled "${shortIdea}": cut setup clutter before pressing record.`,
              `Looking back, "${shortIdea}" paid off only because I locked the constraint early.`,
            ]
          : [
              `Concrete ${slot.label} moment captured directly during "${shortIdea}".`,
              `Side-by-side detail from "${shortIdea}" proving "${slot.label}" on screen.`,
              `Unfiltered note from "${shortIdea}" anchoring "${slot.label}" in real work.`,
            ];
    const filtered = candidates.filter((c) => !excluded.has(c.toLowerCase()));
    out[slot.slotId] = (filtered.length >= 2 ? filtered : candidates).slice(0, 3);
  }

  return out;
}

export async function generateDynamicSlotSuggestions(
  params: SlotSuggestionsRequest & {
    userId: string;
    profileId: string;
    uiLanguage?: UiLanguage | string;
  },
  deps: ScriptBriefServiceDeps = {}
): Promise<SlotSuggestionsResponse> {
  const startedAt = Date.now();
  const idea = cleanText(params.idea, 320);
  if (!idea) {
    throw new Error('idea is required to generate dynamic slot suggestions.');
  }
  const contract = params.structureContract;
  if (!contract || !Array.isArray(contract.requiredSlots) || contract.requiredSlots.length === 0) {
    return {
      ok: true,
      slotSuggestions: {},
      usedFallback: true,
      latencyMs: Date.now() - startedAt,
    };
  }

  const userId = cleanText(params.userId || 'local-user', 128) || 'local-user';
  const profileId = cleanText(params.profileId || 'default', 120) || 'default';
  const targetLength =
    normalizeBriefDurationSec(params.targetLength) ?? DEFAULT_BRIEF_DURATION_SEC;
  const deliveryFormat = cleanText(params.deliveryFormat || '', 120) || 'Talking Head + B-Roll';
  const videoGoal = cleanText(params.videoGoal || '', 120) || 'Attract / Reach';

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

  const [learningCtx, perfRules] = await Promise.all([
    (
      deps.getScriptLearningContextFn
        ? deps.getScriptLearningContextFn({
            userId,
            profileId,
            structureArchetype: contract.structureArchetype,
            format: mapShootStyleToFormats(deliveryFormat).productionFormat,
            trackRetrieval: false,
          })
        : getScriptLearningContext({
            userId,
            profileId,
            structureArchetype: contract.structureArchetype,
            format: mapShootStyleToFormats(deliveryFormat).productionFormat,
            trackRetrieval: false,
          })
    ).catch(() => null),
    (
      deps.listVerifiedPerformanceRulesFn
        ? deps.listVerifiedPerformanceRulesFn({ userId, profileId, limit: 5 })
        : Array.isArray(brainCtx.verifiedPerformanceRules)
          ? Promise.resolve(brainCtx.verifiedPerformanceRules)
          : listVerifiedPerformanceRules({ userId, profileId, limit: 5 })
    ).catch(() => [] as EpisodicMemoryRow[]),
  ]);

  const perfRulesBlock = formatPerformanceRulesPromptBlock(perfRules, 5);
  const dynamicSuffix = [perfRulesBlock, learningCtx?.promptBlock]
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .join('\n\n');

  const slotsPromptLines = contract.requiredSlots
    .map(
      (s) =>
        `- slotId="${s.slotId}" | Label: ${s.label} | Question: ${s.question} | Powers Beats: [${s.powersBeats.join(', ')}] | Rule: ${s.structuralRule}`
    )
    .join('\n');

  const excludeEntries = Object.entries(params.excludeBySlot || {})
    .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
    .map(([slotId, arr]) => `  * ${slotId}: ${arr.slice(0, 8).join(' | ')}`)
    .join('\n');

  const slotLangDirective = buildAiLanguageDirective({
    uiLanguage: normalizeUiLanguage(params.uiLanguage),
    contentLanguage: brainCtx.dna.contentOutputLanguage,
    scope: 'script_and_content',
  });

  const prompt = `You are a sharp short-form Script Producer filling structure-locked Tab 2 creator slots in JSON.
${slotLangDirective}

${compactDnaBlock}

STRUCTURE CONTRACT: ${contract.structureName} (${contract.structureArchetype})
BEAT 1 HOOK RULE: ${contract.beat1HookRule}
LOCKED CREATOR IDEA: "${idea}"
TARGET LENGTH: ${targetLength}s | FORMAT: ${deliveryFormat} | GOAL: ${videoGoal}

SLOTS TO POPULATE (RETURN 3 CONCRETE SUGGESTIONS PER slotId):
${slotsPromptLines}
${excludeEntries ? `\nDO NOT REPEAT OR CLOSELY PARAPHRASE:\n${excludeEntries}` : ''}

Return ONLY valid JSON:
{
  "slotSuggestions": {
    "<slotId>": ["3 crisp concrete options <= 20 words each tailored strictly to the Locked Creator Idea and Creator DNA"]
  }
}
${tabooWords.length > 0 ? `\nFORBIDDEN TABOO WORDS: ${tabooWords.join(', ')}` : ''}${dynamicSuffix ? `\n\n${dynamicSuffix}` : ''}`;

  const callAi = deps.callStructuredAiFn || defaultCallStructuredAi;
  const fallbackMap = buildDeterministicSlotFallbackSuggestions({
    idea,
    contract,
    excludeBySlot: params.excludeBySlot,
  });

  try {
    const raw = await callAi({
      task: 'slot-suggestions',
      prompt,
      reasoningOverride: 'minimal',
      maxOutputTokens: 1400,
      timeoutMs: BRIEF_SPARKS_TIMEOUT_MS,
    });

    const rawSlots = asRecord(raw?.slotSuggestions) || {};
    const slotSuggestions: Record<string, string[]> = {};
    let anyFallback = false;

    for (const slot of contract.requiredSlots) {
      const excludedSet = new Set(
        (params.excludeBySlot?.[slot.slotId] || []).map((s) => s.trim().toLowerCase())
      );
      const list = Array.isArray(rawSlots[slot.slotId]) ? (rawSlots[slot.slotId] as unknown[]) : [];
      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const item of list) {
        const text = cleanText(
          tabooWords.length > 0
            ? sanitizeTabooWordsDeterministic(String(item || ''), tabooWords).text
            : String(item || ''),
          180
        );
        if (!text || text.length < 8) continue;
        if (PLACEHOLDER_BRACKET_REGEX.test(text)) continue;
        const lower = text.toLowerCase();
        if (seen.has(lower) || excludedSet.has(lower)) continue;
        seen.add(lower);
        cleaned.push(text);
        if (cleaned.length >= 4) break;
      }

      if (cleaned.length > 0) {
        slotSuggestions[slot.slotId] = cleaned;
      } else {
        slotSuggestions[slot.slotId] = fallbackMap[slot.slotId] || [];
        anyFallback = true;
      }
    }

    return {
      ok: true,
      slotSuggestions,
      usedFallback: anyFallback,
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

export interface GenerateExpressAdaptedScriptParams {
  userId: string;
  profileId: string;
  referenceReelId?: string;
  shortcode?: string;
  referenceReel?: BriefReferenceReelInput | null;
  topic: string;
  optionalProof?: string;
  keyPoints?: string[];
  targetDurationSec?: number | null;
  deliveryFormat?: string;
  videoGoal?: string;
  creatorDna?: Record<string, unknown> | null;
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs;
  uiLanguage?: UiLanguage | string;
}

export interface GenerateExpressAdaptedScriptResult extends GenerateScriptFromBriefResult {
  analysisDepth: ReferenceAnalysisDepth;
  effectiveDurationSec: number;
}

function clampExpressDurationSec(raw: number): number {
  return Math.max(15, Math.min(120, Math.round(raw)));
}

function buildDeterministicExpressBlueprint(params: {
  signals: CachedReferenceSignals;
  contract: StructureContract;
  analysisDepth: ReferenceAnalysisDepth;
  effectiveDurationSec: number;
}): BriefReferenceBlueprint {
  const { signals, contract, analysisDepth, effectiveDurationSec } = params;
  const normBd = signals.aiBreakdown;
  const beatPlan = Array.isArray(contract.beatPlan) ? contract.beatPlan : [];
  const totalShare =
    beatPlan.reduce((sum, b) => sum + (b.targetWordShare > 0 ? b.targetWordShare : 0), 0) ||
    1;

  const beatSkeleton: ReferenceBeatSkeletonItem[] =
    beatPlan.length > 0
      ? beatPlan.map((b, idx) => {
          const share =
            b.targetWordShare > 0
              ? b.targetWordShare / totalShare
              : 1 / Math.max(1, beatPlan.length);
          return {
            index: idx + 1,
            label: cleanText(b.label, 60) || `Beat ${idx + 1}`,
            purpose: cleanText(b.structuralJob, 220) || 'Advance the narrative arc cleanly.',
            durationRatio: Number(share.toFixed(3)),
            wordRatio: Number(share.toFixed(3)),
            emotionalShift:
              idx === 0
                ? 'Scroll-stop hook'
                : idx === beatPlan.length - 1
                  ? 'Resolution / payoff'
                  : 'Escalation / proof',
          };
        })
      : [
          {
            index: 1,
            label: 'Hook',
            purpose: 'Open with immediate tension or a crisp callout.',
            durationRatio: 0.2,
            wordRatio: 0.2,
            emotionalShift: 'Scroll-stop hook',
          },
          {
            index: 2,
            label: 'Core Proof',
            purpose: 'Deliver concrete niche reasoning or real proof.',
            durationRatio: 0.55,
            wordRatio: 0.55,
            emotionalShift: 'Escalation / proof',
          },
          {
            index: 3,
            label: 'Payoff & Close',
            purpose: 'Seal the takeaway with a crisp final line or soft cue.',
            durationRatio: 0.25,
            wordRatio: 0.25,
            emotionalShift: 'Resolution / payoff',
          },
        ];

  const hookMechanic =
    cleanText(stripQuotedSourcePhrases(normBd?.hookMechanics || ''), 200) ||
    cleanText(contract.beat1HookRule, 200) ||
    'Lead immediately with high-contrast opening tension.';
  const whyItWorked =
    cleanText(stripQuotedSourcePhrases(normBd?.whyItOutperformed || ''), 360) ||
    cleanText(contract.premiseRule, 280) ||
    'Clear opening tension paired with tight beat-by-beat progression.';
  const visualStyle = cleanText(normBd?.visualLightingEditingStyle, 280);
  const vb = analysisDepth === 'full_multimodal' ? normBd?.visualBlueprint ?? null : null;
  const deepSpecs =
    analysisDepth === 'full_multimodal' ? signals.deepAnalysis?.productionSpecs ?? null : null;
  const honestVisualNote =
    analysisDepth === 'full_multimodal'
      ? vb?.dominantFraming ||
        deepSpecs?.framing ||
        visualStyle ||
        'Follow reference framing rhythm adapted to your saved gear.'
      : 'Visual framing was not directly inspected; match your saved camera gear and clean cut pacing.';

  const openLoops: string[] = [];
  if (normBd?.openLoopMechanic) {
    openLoops.push(cleanText(stripQuotedSourcePhrases(normBd.openLoopMechanic), 220));
  } else if (signals.deepAnalysis?.viralFormula) {
    openLoops.push(cleanText(stripQuotedSourcePhrases(signals.deepAnalysis.viralFormula), 220));
  } else if (normBd?.storyStructure) {
    openLoops.push(cleanText(stripQuotedSourcePhrases(normBd.storyStructure), 200));
  }

  const patternInterrupts: string[] = [];
  if (vb && vb.cutCadenceSec > 0) {
    patternInterrupts.push(
      `Cut/framing reset every ~${vb.cutCadenceSec}s (${vb.cameraMotionStyle})`
    );
  }
  const distinctTransitions = (contract.beatPlan || [])
    .slice(0, Math.max(0, (contract.beatPlan || []).length - 1))
    .map((b) => cleanText(stripQuotedSourcePhrases(b.transitionToNext), 140))
    .filter(Boolean)
    .slice(0, 3);
  patternInterrupts.push(...distinctTransitions);
  if (patternInterrupts.length === 0 && deepSpecs?.pacing) {
    patternInterrupts.push(cleanText(deepSpecs.pacing, 160));
  }

  const inferredTonalRegister =
    (vb?.audioStyle && cleanText(vb.audioStyle, 140)) ||
    (deepSpecs?.audioStyle && cleanText(deepSpecs.audioStyle, 140)) ||
    (normBd?.detectedFormat === 'pov_day_in_life'
      ? 'Candid first-person POV delivery'
      : normBd?.detectedFormat === 'cinematic_broll'
        ? 'Restrained, deliberate visual cadence'
        : normBd?.storyStructure
          ? `Direct, punchy cadence aligned to ${cleanText(stripQuotedSourcePhrases(normBd.storyStructure), 90)}`
          : 'Natural, direct creator voice');

  const extractedCta = normBd?.extractedCtaMechanic ?? null;
  const resolvedCta = extractedCta
    ? {
        type: extractedCta.type,
        wordingPattern: cleanText(stripQuotedSourcePhrases(extractedCta.description), 220) ||
          `Deliver a natural ${extractedCta.type} close.`,
      }
    : {
        type: 'hard_cut_none',
        wordingPattern: 'Land cleanly on peak clarity without tacking on an unsolicited follow CTA.',
      };

  return {
    whyItWorked,
    hookMechanic,
    beatRhythm: beatSkeleton.map((b) => b.label),
    recommendedDurationSec: snapToNearestBriefDuration(effectiveDurationSec),
    analysisDepth,
    spokenTranscript:
      analysisDepth === 'metadata_only' ? '' : cleanText(signals.transcript, 4000),
    hook: {
      openingLine: hookMechanic,
      visualHook: honestVisualNote,
      mechanicType: hookMechanic,
      firstThreeSecondsAction: cleanText(contract.beat1HookRule, 220) || hookMechanic,
      whyItStopsScroll: whyItWorked,
    },
    beatSkeleton,
    storytellingAndRetention: {
      techniques: [
        cleanText(stripQuotedSourcePhrases(normBd?.storyStructure || ''), 180) ||
          contract.structureName,
      ].filter(Boolean),
      openLoops: openLoops.filter(Boolean),
      patternInterrupts: patternInterrupts.filter(Boolean),
      pacingRhythm:
        vb && vb.cutCadenceSec > 0
          ? `~${effectiveDurationSec}s paced across ${beatSkeleton.length} beats (~${vb.cutCadenceSec}s avg cut cadence, ~${vb.shotCountEst} shots)`
          : `~${effectiveDurationSec}s paced across ${beatSkeleton.length} beats`,
      tonalRegister: inferredTonalRegister,
    },
    visualGrammar: {
      framingAndBalance: honestVisualNote,
      cutRhythm:
        vb && vb.cutCadenceSec > 0
          ? `~${vb.cutCadenceSec}s cut cadence (${vb.cameraMotionStyle}); align cuts to beat transitions.`
          : deepSpecs?.pacing || 'Align cuts cleanly to each beat transition.',
      onScreenTextUsage:
        vb?.onScreenTextStyle || 'Concise 2-6 word uppercase hook/label callouts.',
      lightingAndEnvironment:
        vb?.lightingAndColorMood || deepSpecs?.lighting || honestVisualNote,
      audioSfxMusicCues:
        vb?.audioStyle || deepSpecs?.audioStyle || 'Clean dialogue priority with subtle transition hits.',
    },
    cta: resolvedCta,
  };
}

/**
 * Single-call Express Adapt orchestration:
 * - Hydrates missing transcript / v2 breakdown signals inline
 * - Compiles the StructureContract inline (deterministic <5ms for v2, fast flash-lite otherwise)
 * - Generates the beat-by-beat script, runs Pass 1's non-destructive Critic Gate, and allocates
 *   word-proportional beat timestamps — all inside ONE flat `script_generate` (5 cr) reservation.
 */
export async function generateExpressAdaptedScript(
  params: GenerateExpressAdaptedScriptParams,
  deps: ScriptBriefServiceDeps = {}
): Promise<GenerateExpressAdaptedScriptResult> {
  const userId = cleanText(params.userId, 128);
  const profileId = cleanText(params.profileId, 120) || 'default';
  if (!userId) {
    const err = new Error('Verified userId is required.') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }

  const cleanTopic = cleanText(params.topic, 1000);
  if (!cleanTopic || cleanTopic.length < 2) {
    const err = new Error('topic must be at least 2 characters.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const cleanOptionalProof = cleanText(params.optionalProof || '', 1200);
  const requestedDeliveryFormat = cleanText(params.deliveryFormat || '', 120);
  const requestedVideoGoal = cleanText(params.videoGoal || '', 120);

  const explicitDuration =
    typeof params.targetDurationSec === 'number' &&
    Number.isFinite(params.targetDurationSec) &&
    params.targetDurationSec >= 15 &&
    params.targetDurationSec <= 180
      ? clampExpressDurationSec(params.targetDurationSec)
      : null;

  const baseRef = params.referenceReel && typeof params.referenceReel === 'object'
    ? params.referenceReel
    : null;
  const seedShortcode = cleanText(
    params.shortcode || params.referenceReelId || baseRef?.shortcode || baseRef?.id || '',
    80
  );
  const seedReel: BriefReferenceReelInput | null =
    baseRef || seedShortcode
      ? {
          ...(baseRef || {}),
          ...(seedShortcode
            ? {
                shortcode: baseRef?.shortcode || seedShortcode,
                id: baseRef?.id || seedShortcode,
              }
            : {}),
        }
      : null;

  let mergedReferenceReel: BriefReferenceReelInput | null = seedReel;
  let inlineBlueprint: BriefReferenceBlueprint | null = null;
  let compiledContract: StructureContract | null = null;
  let analysisDepth: ReferenceAnalysisDepth = 'metadata_only';
  let effectiveDurationSec = explicitDuration ?? DEFAULT_BRIEF_DURATION_SEC;
  let resolvedAdaptFormatId: VideoRadarFormatId =
    params.adaptFormatId && isVideoRadarFormatId(params.adaptFormatId)
      ? params.adaptFormatId
      : resolveReelAdaptFormatId(seedReel);

  if (seedReel) {
    const lookupFn = deps.lookupReferenceSignalsFn || defaultLookupReferenceSignals;
    const signals = await lookupFn({
      userId,
      profileId,
      referenceReel: seedReel,
    });

    mergedReferenceReel = {
      ...seedReel,
      shortcode: signals.shortcode || seedReel.shortcode,
      id: seedReel.id || signals.shortcode || seedReel.shortcode,
      creatorHandle: signals.creatorHandle || seedReel.creatorHandle,
      title: signals.title || seedReel.title,
      caption: signals.caption || seedReel.caption,
      transcript: signals.transcript || seedReel.transcript,
      aiBreakdown: signals.aiBreakdown ?? seedReel.aiBreakdown,
      ...(signals.deepAnalysis || seedReel.deepAnalysis
        ? { deepAnalysis: signals.deepAnalysis ?? seedReel.deepAnalysis }
        : {}),
      durationSec: signals.durationSec ?? seedReel.durationSec,
      views: signals.views ?? seedReel.views,
      likes: signals.likes ?? seedReel.likes,
      comments: signals.comments ?? seedReel.comments,
      outlierMultiplier: signals.outlierMultiplier ?? seedReel.outlierMultiplier,
      videoUrl: signals.videoUrl || seedReel.videoUrl,
      thumbnailUrl: signals.thumbnailUrl || seedReel.thumbnailUrl,
    };

    if (!params.adaptFormatId || !isVideoRadarFormatId(params.adaptFormatId)) {
      resolvedAdaptFormatId = resolveReelAdaptFormatId(mergedReferenceReel);
    }

    // Inline R2 Multimodal Hydration for unanalyzed non-talking-head / visual reels:
    // If the reel lacks a hasVisualFrames: true v3 breakdown AND has an R2 videoUrl,
    // run Sprint A's R2 multimodal inspection inline (0 cr extra, summed into this single ledger event's USD telemetry,
    // cached to global_reels.ai_breakdown as v3 DNA-agnostic cache) BEFORE generating the shot list!
    const currentNormBd = normalizeReelAiBreakdown(mergedReferenceReel.aiBreakdown);
    const hasVisualFramesAlready =
      currentNormBd?.hasVisualFrames === true && (currentNormBd.analysisVersion ?? 0) >= 3;
    const hydrationShortcode = mergedReferenceReel.shortcode || mergedReferenceReel.id || '';
    const hydrationVideoUrl = mergedReferenceReel.videoUrl || '';

    if (
      resolvedAdaptFormatId !== 'talking_head' &&
      !hasVisualFramesAlready &&
      hydrationShortcode &&
      hydrationVideoUrl
    ) {
      try {
        let hydratedBreakdown: ReelAiBreakdown | null = null;
        if (deps.hydrateMultimodalBreakdownFn) {
          hydratedBreakdown = await deps.hydrateMultimodalBreakdownFn({
            shortcode: hydrationShortcode,
            videoUrl: hydrationVideoUrl,
          });
        } else {
          const analyzed = await analyzeReelWithAi(hydrationShortcode, { force: true });
          hydratedBreakdown = analyzed?.breakdown ?? null;
        }

        const normalizedHydrated = normalizeReelAiBreakdown(hydratedBreakdown);
        if (normalizedHydrated) {
          signals.aiBreakdown = normalizedHydrated;
          mergedReferenceReel = {
            ...mergedReferenceReel,
            aiBreakdown: normalizedHydrated,
            ...(normalizedHydrated.detectedFormat
              ? { videoFormat: normalizedHydrated.detectedFormat }
              : {}),
            ...(normalizedHydrated.estimatedDurationSec && !mergedReferenceReel.durationSec
              ? { durationSec: normalizedHydrated.estimatedDurationSec }
              : {}),
          };
          if (normalizedHydrated.estimatedDurationSec && !signals.durationSec) {
            signals.durationSec = normalizedHydrated.estimatedDurationSec;
          }
        }
      } catch (hydrateErr) {
        console.warn(
          `[ExpressAdapt] Non-fatal inline R2 multimodal hydration skipped for ${hydrationShortcode}:`,
          hydrateErr instanceof Error ? hydrateErr.message : String(hydrateErr)
        );
      }
    }

    if (
      (signals.aiBreakdown &&
        (signals.aiBreakdown.analysisVersion ?? 0) >= 2 &&
        (signals.aiBreakdown.analysisDepth === 'full_multimodal' ||
          signals.aiBreakdown.hasVisualFrames === true)) ||
      signals.deepAnalysis?.analysisDepth === 'full_multimodal'
    ) {
      analysisDepth = 'full_multimodal';
    } else {
      analysisDepth = resolveHonestAnalysisDepth(signals, false);
    }

    if (explicitDuration !== null) {
      effectiveDurationSec = explicitDuration;
    } else if (signals.durationSec && signals.durationSec > 0) {
      effectiveDurationSec = clampExpressDurationSec(signals.durationSec);
    } else if (mergedReferenceReel.transcript) {
      effectiveDurationSec =
        estimateDurationSecFromTranscript(mergedReferenceReel.transcript) ??
        DEFAULT_BRIEF_DURATION_SEC;
    } else if (mergedReferenceReel.durationSec && mergedReferenceReel.durationSec > 0) {
      effectiveDurationSec = clampExpressDurationSec(mergedReferenceReel.durationSec);
    } else {
      effectiveDurationSec = DEFAULT_BRIEF_DURATION_SEC;
    }

    const compilerFn = deps.compileStructureContractFn || compileStructureContract;
    const compiledResult = await compilerFn({
      userId,
      profileId,
      sourceType: 'vault_reel',
      referenceReel: mergedReferenceReel,
      creatorDna: params.creatorDna,
      targetDurationSec: effectiveDurationSec,
      uiLanguage: params.uiLanguage,
    });
    compiledContract = compiledResult.structureContract;

    inlineBlueprint = buildDeterministicExpressBlueprint({
      signals,
      contract: compiledContract,
      analysisDepth,
      effectiveDurationSec,
    });
  }

  const adaptProfile = getFormatAdaptProfile(resolvedAdaptFormatId);
  const cleanDeliveryFormat =
    requestedDeliveryFormat ||
    adaptProfile.deliveryPresets[0] ||
    'Talking Head + B-Roll';

  const normalizedMergedBreakdown = normalizeReelAiBreakdown(mergedReferenceReel?.aiBreakdown);
  const extractedCtaMechanic = normalizedMergedBreakdown?.extractedCtaMechanic ?? null;
  const ctaAlignment = resolveExpressCtaAlignment({
    requestedVideoGoal,
    extractedCtaType: extractedCtaMechanic?.type || inlineBlueprint?.cta?.type || null,
    extractedCtaDescription:
      extractedCtaMechanic?.description || inlineBlueprint?.cta?.wordingPattern || null,
  });

  const resolvedFormatInputs: ExpressFormatInputs | undefined =
    resolvedAdaptFormatId === 'cinematic_broll'
      ? {
          primaryInput:
            cleanText(
              params.formatInputs?.primaryInput || params.formatInputs?.sceneSubjectLocation || '',
              1000
            ) || cleanTopic,
          sceneSubjectLocation:
            cleanText(
              params.formatInputs?.sceneSubjectLocation || params.formatInputs?.primaryInput || '',
              1000
            ) || cleanTopic,
          ...(cleanText(
            params.formatInputs?.moodOrStoryBeat || params.formatInputs?.secondaryInput || '',
            1200
          ) || cleanOptionalProof
            ? {
                moodOrStoryBeat:
                  cleanText(
                    params.formatInputs?.moodOrStoryBeat || params.formatInputs?.secondaryInput || '',
                    1200
                  ) || cleanOptionalProof,
                secondaryInput:
                  cleanText(
                    params.formatInputs?.secondaryInput || params.formatInputs?.moodOrStoryBeat || '',
                    1200
                  ) || cleanOptionalProof,
              }
            : {}),
          audioMode: normalizeCinematicAudioMode(params.formatInputs?.audioMode),
        }
      : resolvedAdaptFormatId === 'voiceover_broll'
        ? {
            primaryInput:
              cleanText(params.formatInputs?.primaryInput || '', 1000) || cleanTopic,
            ...(cleanText(params.formatInputs?.secondaryInput || '', 1200) || cleanOptionalProof
              ? {
                  secondaryInput:
                    cleanText(params.formatInputs?.secondaryInput || '', 1200) || cleanOptionalProof,
                }
              : {}),
            voTone: normalizeVoiceoverToneMode(params.formatInputs?.voTone),
          }
        : resolvedAdaptFormatId === 'before_after'
          ? {
              primaryInput:
                cleanText(params.formatInputs?.primaryInput || '', 1000) || cleanTopic,
              ...(cleanText(params.formatInputs?.secondaryInput || '', 1200) || cleanOptionalProof
                ? {
                    secondaryInput:
                      cleanText(params.formatInputs?.secondaryInput || '', 1200) ||
                      cleanOptionalProof,
                  }
                : {}),
              revealMode: normalizeBeforeAfterRevealMode(params.formatInputs?.revealMode),
            }
          : resolvedAdaptFormatId === 'pov_day_in_life'
            ? {
                primaryInput:
                  cleanText(params.formatInputs?.primaryInput || '', 1000) || cleanTopic,
                ...(cleanText(params.formatInputs?.secondaryInput || '', 1200) || cleanOptionalProof
                  ? {
                      secondaryInput:
                        cleanText(params.formatInputs?.secondaryInput || '', 1200) ||
                        cleanOptionalProof,
                    }
                  : {}),
                povStyle: normalizePovStyleMode(params.formatInputs?.povStyle),
              }
            : params.formatInputs;

  const answers: Record<string, string> = {
    subject: cleanTopic,
    shoot_style: cleanDeliveryFormat,
    video_goal: ctaAlignment.videoGoal,
    ...(cleanOptionalProof ? { personal_proof: cleanOptionalProof } : {}),
  };

  const outcome = await generateScriptFromBrief(
    {
      userId,
      profileId,
      mode: mergedReferenceReel ? 'adapt_reference' : 'from_scratch',
      referenceReel: mergedReferenceReel,
      referenceBlueprint: inlineBlueprint,
      structureContract: compiledContract,
      answers,
      hookSelectionMode: 'reference_default',
      targetDurationSec: snapToNearestBriefDuration(effectiveDurationSec),
      effectiveDurationSec,
      shootStyle: cleanDeliveryFormat,
      storyAngleKey: cleanOptionalProof ? 'visual_proof' : undefined,
      storyAngleAnswer: cleanOptionalProof || undefined,
      endingStyle: ctaAlignment.endingStyle,
      referenceCtaDirective: ctaAlignment.referenceCtaDirective || undefined,
      difficultyLevel: 'intermediate',
      ...(Array.isArray(params.keyPoints) && params.keyPoints.length > 0
        ? { keyPoints: params.keyPoints }
        : {}),
      creatorDna: params.creatorDna,
      adaptFormatId: resolvedAdaptFormatId,
      formatInputs: resolvedFormatInputs,
      uiLanguage: params.uiLanguage,
    },
    deps
  );

  return {
    script: outcome.script,
    validationPassed: true,
    retriedForValidation: outcome.retriedForValidation,
    analysisDepth,
    effectiveDurationSec,
  };
}

export interface GenerateFromBriefRouteRequest extends Request {
  verifiedActor?: { uid?: string; id?: string };
  user?: { uid?: string };
}

export interface GenerateFromBriefRouteOptions {
  resolveBrainRequestIdentity: (req: GenerateFromBriefRouteRequest) => {
    userId?: string;
    profileId?: string;
  };
  buildBrainDnaInputFromRequest: (
    req: GenerateFromBriefRouteRequest
  ) => Record<string, unknown> | null;
  formatErrorMessage: (err: unknown) => {
    status: number;
    message: string;
    code?: string;
  };
  serviceDeps?: ScriptBriefServiceDeps;
}

/**
 * Shared Express route handler for `POST /api/scripts/generate-from-brief`.
 * Supports BOTH `mode: 'express'` (single-call 5 cr Express Adapt) and the
 * Advanced Brief modes (`adapt_reference` / `from_scratch`).
 *
 * NOTE: Credit reservation, settlement, cost accumulation, and Zero-Data-on-Refund
 * are enforced once by `createCreditMeterMiddleware` mounted on `/api`.
 */
export function createGenerateFromBriefRouteHandler(
  options: GenerateFromBriefRouteOptions
) {
  return async (req: GenerateFromBriefRouteRequest, res: Response) => {
    req.setTimeout?.(120_000);
    res.setTimeout?.(120_000);
    try {
      const verifiedUserId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};

      const rawMode = typeof body.mode === 'string' ? body.mode.trim() : '';
      const brainIdentity = options.resolveBrainRequestIdentity(req);
      const rawProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const creatorDna = options.buildBrainDnaInputFromRequest(req);
      const requestUiLanguage = getRequestUiLanguage(req);

      if (rawMode === 'express') {
        const answersRec =
          body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
            ? (body.answers as Record<string, unknown>)
            : null;
        const rawTopic = body.topic ?? answersRec?.subject;
        const topic = Array.isArray(rawTopic)
          ? rawTopic.map((s) => String(s || '').trim()).filter(Boolean).join(', ')
          : typeof rawTopic === 'string'
            ? rawTopic.trim()
            : '';
        if (!topic || topic.length < 2) {
          return res.status(400).json({
            ok: false,
            error: topic
              ? 'topic must be at least 2 characters.'
              : 'topic is required to adapt a script.',
          });
        }
        if (topic.length > 1000) {
          return res.status(400).json({
            ok: false,
            error: 'topic exceeds maximum length (1000 characters).',
          });
        }

        const optionalProof =
          typeof body.optionalProof === 'string'
            ? body.optionalProof.trim().slice(0, 1200)
            : typeof answersRec?.personal_proof === 'string'
              ? answersRec.personal_proof.trim().slice(0, 1200)
              : undefined;
        if (
          typeof body.optionalProof === 'string' &&
          body.optionalProof.trim().length > 1200
        ) {
          return res.status(400).json({
            ok: false,
            error: 'optionalProof exceeds maximum length (1200 characters).',
          });
        }

        let targetDurationSec: number | null = null;
        if (
          body.targetDurationSec !== undefined &&
          body.targetDurationSec !== null &&
          body.targetDurationSec !== ''
        ) {
          const parsedDur = Number(body.targetDurationSec);
          if (!Number.isFinite(parsedDur) || parsedDur < 15 || parsedDur > 180) {
            return res.status(400).json({
              ok: false,
              error: 'targetDurationSec must be between 15 and 180 seconds.',
            });
          }
          targetDurationSec = Math.round(parsedDur);
        }

        const referenceReel =
          body.referenceReel &&
          typeof body.referenceReel === 'object' &&
          !Array.isArray(body.referenceReel)
            ? (body.referenceReel as BriefReferenceReelInput)
            : null;
        const referenceReelId =
          typeof body.referenceReelId === 'string'
            ? body.referenceReelId.trim().slice(0, 80)
            : undefined;
        const shortcode =
          typeof body.shortcode === 'string'
            ? body.shortcode.trim().slice(0, 80)
            : undefined;
        const deliveryFormat =
          typeof body.deliveryFormat === 'string' && body.deliveryFormat.trim()
            ? body.deliveryFormat.trim().slice(0, 120)
            : typeof body.shootStyle === 'string' && body.shootStyle.trim()
              ? body.shootStyle.trim().slice(0, 120)
              : undefined;
        const videoGoal =
          typeof body.videoGoal === 'string' && body.videoGoal.trim()
            ? body.videoGoal.trim().slice(0, 120)
            : undefined;
        const resolvedProfileId =
          rawProfileId && rawProfileId !== 'default'
            ? rawProfileId
            : brainIdentity.profileId || rawProfileId || 'default';

        const rawAdaptFormatId =
          typeof body.adaptFormatId === 'string' ? body.adaptFormatId.trim().toLowerCase() : '';
        const adaptFormatId = isVideoRadarFormatId(rawAdaptFormatId)
          ? rawAdaptFormatId
          : undefined;
        const formatInputs = extractExpressFormatInputs(body.formatInputs);
        const expressKeyPoints = Array.isArray(body.keyPoints)
          ? body.keyPoints.map((p) => cleanText(p, 240)).filter(Boolean).slice(0, 12)
          : [];

        const outcome = await generateExpressAdaptedScript(
          {
            userId: verifiedUserId,
            profileId: resolvedProfileId,
            referenceReelId,
            shortcode,
            referenceReel,
            topic,
            optionalProof,
            ...(expressKeyPoints.length > 0 ? { keyPoints: expressKeyPoints } : {}),
            targetDurationSec,
            deliveryFormat,
            videoGoal,
            creatorDna,
            uiLanguage: requestUiLanguage,
            ...(adaptFormatId ? { adaptFormatId } : {}),
            ...(formatInputs ? { formatInputs } : {}),
          },
          options.serviceDeps
        );

        return res.json({
          ok: true,
          script: outcome.script,
          validationPassed: outcome.validationPassed,
          analysisDepth: outcome.analysisDepth,
          effectiveDurationSec: outcome.effectiveDurationSec,
        });
      }

      if (!rawProfileId) {
        return res.status(400).json({ ok: false, error: 'profileId is required.' });
      }

      if (rawMode !== 'adapt_reference' && rawMode !== 'from_scratch') {
        return res.status(400).json({
          ok: false,
          error: 'mode must be "adapt_reference", "from_scratch", or "express".',
        });
      }

      const answers =
        body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
          ? (body.answers as Record<string, string | string[]>)
          : null;
      const rawSubject = answers?.subject;
      const subjectStr = Array.isArray(rawSubject)
        ? rawSubject.map((s) => String(s || '').trim()).filter(Boolean).join(', ')
        : typeof rawSubject === 'string'
          ? rawSubject.trim()
          : '';
      if (!answers || !subjectStr) {
        return res.status(400).json({
          ok: false,
          error: 'answers.subject is required to generate a script.',
        });
      }

      const targetDurationSec = normalizeBriefDurationSec(body.targetDurationSec);
      if (!targetDurationSec) {
        return res.status(400).json({
          ok: false,
          error: 'targetDurationSec must be 20, 35, 45, 60, or 90.',
        });
      }

      const referenceReel =
        body.referenceReel &&
        typeof body.referenceReel === 'object' &&
        !Array.isArray(body.referenceReel)
          ? (body.referenceReel as BriefReferenceReelInput)
          : null;
      const referenceBlueprint =
        body.referenceBlueprint &&
        typeof body.referenceBlueprint === 'object' &&
        !Array.isArray(body.referenceBlueprint)
          ? (body.referenceBlueprint as BriefReferenceBlueprint)
          : null;
      const shootStyle =
        typeof body.shootStyle === 'string' ? body.shootStyle.trim().slice(0, 120) : undefined;
      const extraDirection =
        typeof body.extraDirection === 'string'
          ? body.extraDirection.trim().slice(0, 600)
          : undefined;
      const rawHookMode =
        typeof body.hookSelectionMode === 'string' ? body.hookSelectionMode.trim() : '';
      const hookSelectionMode: HookSelectionMode | undefined =
        rawHookMode === 'hook_bank' ||
        rawHookMode === 'custom' ||
        rawHookMode === 'reference_default'
          ? rawHookMode
          : undefined;
      const selectedHookBankItem =
        body.selectedHookBankItem &&
        typeof body.selectedHookBankItem === 'object' &&
        !Array.isArray(body.selectedHookBankItem) &&
        typeof (body.selectedHookBankItem as Record<string, unknown>).text === 'string'
          ? (body.selectedHookBankItem as SelectedHookBankItem)
          : null;
      const rawAdditionalQuestions = Array.isArray(body.additionalQuestions)
        ? (body.additionalQuestions.slice(0, 3) as BriefDynamicQuestion[])
        : Array.isArray(body.dynamicQuestions)
          ? (body.dynamicQuestions.slice(0, 3) as BriefDynamicQuestion[])
          : undefined;
      const dynamicAnswers: Record<string, string> | undefined =
        body.dynamicAnswers &&
        typeof body.dynamicAnswers === 'object' &&
        !Array.isArray(body.dynamicAnswers)
          ? Object.fromEntries(
              Object.entries(body.dynamicAnswers as Record<string, unknown>)
                .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
                .map(([k, v]) => [k.trim().slice(0, 80), String(v).trim().slice(0, 800)])
            )
          : undefined;

      const storyAngleKey = normalizeStoryAngleKey(body.storyAngleKey);
      const storyAngleLabel =
        typeof body.storyAngleLabel === 'string'
          ? body.storyAngleLabel.trim().slice(0, 120)
          : undefined;
      const storyAngleAnswer =
        typeof body.storyAngleAnswer === 'string'
          ? body.storyAngleAnswer.trim().slice(0, 800)
          : undefined;
      const endingStyle = normalizeEndingStyleKey(body.endingStyle);
      const deliveryTone = normalizeDeliveryToneKey(body.deliveryTone);
      const footageReality = normalizeFootageRealityKey(body.footageReality);
      const difficultyLevel = normalizeDifficultyLevelKey(body.difficultyLevel);
      const mustIncludeLine =
        typeof body.mustIncludeLine === 'string'
          ? body.mustIncludeLine.trim().slice(0, 320)
          : undefined;
      const blueprintId =
        typeof body.blueprintId === 'string' && body.blueprintId.trim()
          ? body.blueprintId.trim().slice(0, 120)
          : undefined;
      const blueprintStructure =
        body.blueprintStructure &&
        typeof body.blueprintStructure === 'object' &&
        !Array.isArray(body.blueprintStructure)
          ? (body.blueprintStructure as BlueprintPromptStructure)
          : null;
      const structureContract =
        body.structureContract &&
        typeof body.structureContract === 'object' &&
        !Array.isArray(body.structureContract)
          ? (body.structureContract as StructureContract)
          : null;

      const selectedConcept =
        body.selectedConcept &&
        typeof body.selectedConcept === 'object' &&
        !Array.isArray(body.selectedConcept) &&
        typeof (body.selectedConcept as Record<string, unknown>).title === 'string'
          ? (body.selectedConcept as BriefScriptConcept)
          : null;
      const conceptRefinementNote =
        typeof body.conceptRefinementNote === 'string'
          ? body.conceptRefinementNote.trim().slice(0, 320)
          : undefined;

      const resolvedProfileId =
        rawProfileId && rawProfileId !== 'default'
          ? rawProfileId
          : brainIdentity.profileId || rawProfileId;
      const advancedKeyPoints = Array.isArray(body.keyPoints)
        ? body.keyPoints.map((p) => cleanText(p, 240)).filter(Boolean).slice(0, 12)
        : [];

      const outcome = await generateScriptFromBrief(
        {
          userId: verifiedUserId,
          profileId: resolvedProfileId,
          mode: rawMode as ScriptBriefMode,
          referenceReel,
          referenceBlueprint,
          blueprintId,
          blueprintStructure,
          structureContract,
          answers,
          hookSelectionMode,
          selectedHookBankItem,
          additionalQuestions: rawAdditionalQuestions,
          dynamicQuestions: rawAdditionalQuestions,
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
          difficultyLevel,
          mustIncludeLine,
          ...(advancedKeyPoints.length > 0 ? { keyPoints: advancedKeyPoints } : {}),
          selectedConcept,
          conceptRefinementNote,
          creatorDna,
          uiLanguage: requestUiLanguage,
        },
        options.serviceDeps
      );

      return res.json({
        ok: true,
        script: outcome.script,
        validationPassed: outcome.validationPassed,
        ...(outcome.analysisDepth ? { analysisDepth: outcome.analysisDepth } : {}),
        ...(outcome.effectiveDurationSec
          ? { effectiveDurationSec: outcome.effectiveDurationSec }
          : {}),
      });
    } catch (err) {
      const errWithMeta = err as Error & {
        statusCode?: number;
        violations?: string[];
        code?: string;
        abortSource?: string;
        __abortSource?: string;
      };
      if (errWithMeta?.statusCode === 502 && Array.isArray(errWithMeta.violations)) {
        return res.status(502).json({
          ok: false,
          error: errWithMeta.message,
          violations: errWithMeta.violations,
          retryable: true,
        });
      }
      const rawErrText = String(errWithMeta?.message || err || '');
      const isTimeoutOrAbort =
        errWithMeta?.statusCode === 504 ||
        errWithMeta?.code === 'SERVER_VERTEX_TIMEOUT' ||
        errWithMeta?.code === 'VERTEX_TIMEOUT' ||
        errWithMeta?.abortSource === 'server-vertex-timeout' ||
        errWithMeta?.__abortSource === 'server-vertex-timeout' ||
        errWithMeta?.name === 'AbortError' ||
        /this operation was aborted|timed out|deadline_exceeded|longer than expected/i.test(
          rawErrText
        );
      if (isTimeoutOrAbort) {
        console.error(
          `[scripts/generate-from-brief] abortSource=server-vertex-timeout message=${rawErrText}`
        );
        return res.status(504).json({
          ok: false,
          error:
            'Script generation took longer than expected. Please click Generate My Script to try again.',
          code: 'SERVER_VERTEX_TIMEOUT',
          abortSource: 'server-vertex-timeout',
          retryable: true,
        });
      }
      const { status, message, code } = options.formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  };
}
