import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
import {
  estimateDurationSecFromTranscript,
  formatClockSec,
  isStructuredBreakdownBeat,
  normalizeReelAiBreakdown,
  type GlobalReelItem,
  type ReelAiBreakdownBeatEntry,
} from '../types/reelsFeed.ts';
import type { ScriptBlueprint, TextHookOption, TimelineBeat } from '../types/script.ts';
import type {
  BlueprintDnaPreviewResponse,
  BlueprintPromptStructure,
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionSelectionMode,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  DeliveryToneKey,
  DifficultyLevelKey,
  EndingStyleKey,
  FootageRealityKey,
  HookSelectionMode,
  InitialAiBeatSnapshot,
  ScriptBriefMode,
  ScriptCreativeBrief,
  ScriptQualityAudit,
  SelectedHookBankItem,
  StoryAngleKey,
  StructureContract,
  StructureContractSlot,
} from '../types/scriptBrief.ts';
import {
  toPromptBlueprintStructure,
  type BlueprintGoalCategory,
  type ProvenScriptBlueprint,
} from '../data/provenScriptBlueprints.ts';
import { compileProvenBlueprintContract } from './provenStructureContract.ts';
import {
  buildFormatPlaceholderChips,
  getFormatAdaptProfile,
  isDeepVisualAdaptFormatId,
} from './formatAdaptRegistry.ts';
import type { VideoRadarFormatId } from './videoRadarFormats.ts';
import type { ExpressFormatInputs } from '../types/scriptBrief.ts';

export const BRIEF_DURATION_OPTIONS: readonly BriefDurationSec[] = [20, 35, 45, 60, 90];
export const DEFAULT_DELIVERY_PRESETS: readonly string[] = [
  'Talking Head + B-Roll',
  'Voiceover + B-Roll',
  'POV / Walk & Talk',
  'Raw 1-Take to Camera',
];
export const DEFAULT_GOAL_PRESETS: readonly string[] = [
  'Attract / Reach',
  'Nurture / Build Trust',
  'Position / Show Expertise',
  'Spark Discussion',
];
export const BRIEF_QUESTIONS_TIMEOUT_MS = 45_000;
export const BRIEF_SPARKS_CLIENT_TIMEOUT_MS = 14_000;
export const SCRIPT_GENERATE_CLIENT_TIMEOUT_MS = 125_000;
export const SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE =
  'Script generation took longer than expected. Please click Generate My Script to try again.';

export interface StoryAngleMeta {
  key: StoryAngleKey;
  label: string;
  shortLabel: string;
  missingFieldLabel: string;
  question: string;
  placeholder: string;
  defaultHint: string;
}

export const STORY_ANGLE_OPTIONS: readonly StoryAngleMeta[] = [
  {
    key: 'turning_point',
    label: 'The Turning Point / Payoff',
    shortLabel: 'Turning Point',
    missingFieldLabel: 'Turning Point',
    question: "What changed your mind—or what's the one rule the viewer walks away with?",
    placeholder: 'e.g., The second I stopped forcing 5 stops a day, every clip felt like cinema.',
    defaultHint: 'Voiceover + B-Roll',
  },
  {
    key: 'visual_proof',
    label: 'Your Visual Proof / Receipt',
    shortLabel: 'Visual Proof',
    missingFieldLabel: 'Visual Proof',
    question: 'What real clip, timeline, or before/after proves your point on screen?',
    placeholder: 'e.g., Side-by-side timeline cut comparing raw footage vs graded pacing.',
    defaultHint: 'Talking Head + B-Roll · Expertise',
  },
  {
    key: 'friction_mistake',
    label: 'The Friction / Honest Mistake',
    shortLabel: 'Friction / Mistake',
    missingFieldLabel: 'Friction / Mistake',
    question: 'What went wrong, felt awkward, or do most people get wrong here?',
    placeholder: 'e.g., I packed 18lbs of gear and missed the only golden-hour moment.',
    defaultHint: 'POV / Walk & Talk · Raw 1-Take',
  },
  {
    key: 'debatable_take',
    label: 'The Debatable Take',
    shortLabel: 'Debatable Take',
    missingFieldLabel: 'Debatable Take',
    question: 'What opinion here will make half the comments agree and half push back?',
    placeholder: 'e.g., Fast-cut itineraries ruin solo travel—slow footage wins every time.',
    defaultHint: 'Spark Discussion',
  },
];

export const STORY_ANGLE_MAP: Record<StoryAngleKey, StoryAngleMeta> = {
  turning_point: STORY_ANGLE_OPTIONS[0],
  visual_proof: STORY_ANGLE_OPTIONS[1],
  friction_mistake: STORY_ANGLE_OPTIONS[2],
  debatable_take: STORY_ANGLE_OPTIONS[3],
};

export interface BriefPolishOption<K extends string> {
  key: K;
  label: string;
  shortHint: string;
}

export const ENDING_STYLE_OPTIONS: readonly BriefPolishOption<EndingStyleKey>[] = [
  { key: 'clean_cut', label: 'No CTA (Clean Cut)', shortHint: 'End sharp on the final thought' },
  { key: 'comment_debate', label: 'Comment Debate', shortHint: 'Low-friction polarizing prompt' },
  { key: 'dm_keyword', label: 'DM Keyword', shortHint: 'Trigger a specific keyword reply' },
  { key: 'loop_to_hook', label: 'Loop to Hook', shortHint: 'Last line loops back to Beat 1' },
  { key: 'soft_follow', label: 'Soft Follow', shortHint: 'Natural, non-pushy follow cue' },
];

export const DELIVERY_TONE_OPTIONS: readonly BriefPolishOption<DeliveryToneKey>[] = [
  { key: 'raw_unfiltered', label: 'Raw & Unfiltered', shortHint: 'Conversational, candid voice' },
  { key: 'cinematic_calm', label: 'Cinematic & Calm', shortHint: 'Measured, reflective pacing' },
  { key: 'sharp_contrarian', label: 'Sharp & Contrarian', shortHint: 'Punchy, direct challenges' },
  { key: 'tactical_fast', label: 'Tactical & Fast', shortHint: 'High-density practical steps' },
];

export const FOOTAGE_REALITY_OPTIONS: readonly BriefPolishOption<FootageRealityKey>[] = [
  { key: 'shooting_fresh', label: 'Shooting Fresh', shortHint: 'Filming new A-cam & B-roll' },
  { key: 'existing_broll', label: 'Already Have B-Roll', shortHint: 'Voiceover over clips you shot' },
  { key: 'screen_timeline', label: 'Screen / Timeline', shortHint: 'NLE timeline or screen walk' },
  { key: 'image_notes', label: 'From Image Notes', shortHint: 'Stills, screenshots, or notes' },
];

export function resolveDefaultStoryAngleKey(
  deliveryFormat?: string | null,
  videoGoal?: string | null
): StoryAngleKey {
  const normGoal = String(videoGoal || '').trim().toLowerCase();
  const normDelivery = String(deliveryFormat || '').trim().toLowerCase();

  if (normGoal.includes('spark discussion') || normGoal.includes('debate')) {
    return 'debatable_take';
  }
  if (
    normDelivery.includes('pov') ||
    normDelivery.includes('walk') ||
    normDelivery.includes('1-take') ||
    normDelivery.includes('one-take') ||
    normDelivery.includes('raw')
  ) {
    return 'friction_mistake';
  }
  if (normDelivery.includes('voiceover')) {
    return 'turning_point';
  }
  if (
    normDelivery.includes('talking head') ||
    normGoal.includes('expertise') ||
    normGoal.includes('position')
  ) {
    return 'visual_proof';
  }
  return 'visual_proof';
}

export function suggestDefaultEndingStyle(
  videoGoal?: string | null,
  deliveryFormat?: string | null
): EndingStyleKey {
  const normGoal = String(videoGoal || '').trim().toLowerCase();
  const normDelivery = String(deliveryFormat || '').trim().toLowerCase();
  if (normGoal.includes('spark discussion') || normGoal.includes('debate')) {
    return 'comment_debate';
  }
  if (normDelivery.includes('voiceover') || normDelivery.includes('pov')) {
    return 'clean_cut';
  }
  if (normGoal.includes('expertise') || normGoal.includes('position')) {
    return 'dm_keyword';
  }
  if (normGoal.includes('attract') || normGoal.includes('reach')) {
    return 'loop_to_hook';
  }
  return 'clean_cut';
}

export function getStoryAngleMeta(key?: StoryAngleKey | string | null): StoryAngleMeta {
  if (key && key in STORY_ANGLE_MAP) {
    return STORY_ANGLE_MAP[key as StoryAngleKey];
  }
  return STORY_ANGLE_MAP.visual_proof;
}

export type ScriptGenerationAbortSource =
  | 'user-cancel'
  | 'client-timeout'
  | 'server-vertex-timeout'
  | 'other';

export interface ClassifiedScriptGenerationError {
  abortSource: ScriptGenerationAbortSource;
  suppressBanner: boolean;
  userMessage: string;
}

/**
 * Classifies frontend script-generation errors so raw JS `"This operation was aborted"`
 * never leaks into the UI banner, explicit user cancellations stay silent, and genuine
 * client/server timeouts show a clear actionable retry message.
 */
export function classifyScriptGenerationError(
  err: unknown,
  context?: {
    abortSource?: ScriptGenerationAbortSource | null;
    serverAbortSource?: string | null;
    httpStatus?: number | null;
  }
): ClassifiedScriptGenerationError {
  if (context?.abortSource === 'user-cancel') {
    return {
      abortSource: 'user-cancel',
      suppressBanner: true,
      userMessage: '',
    };
  }
  if (context?.abortSource === 'client-timeout') {
    return {
      abortSource: 'client-timeout',
      suppressBanner: false,
      userMessage: SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE,
    };
  }

  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String((err as Record<string, unknown>)?.message || '');
  const isAbortException =
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError');
  const mentionsAbortOrTimeout =
    /this operation was aborted|the user aborted a request|timed out|deadline_exceeded|longer than expected/i.test(
      rawMessage
    );

  if (
    context?.serverAbortSource === 'server-vertex-timeout' ||
    context?.httpStatus === 504 ||
    isAbortException ||
    mentionsAbortOrTimeout
  ) {
    return {
      abortSource: 'server-vertex-timeout',
      suppressBanner: false,
      userMessage: SCRIPT_GENERATE_TIMEOUT_USER_MESSAGE,
    };
  }

  return {
    abortSource: 'other',
    suppressBanner: false,
    userMessage:
      rawMessage.trim() ||
      'Script generation failed. Your brief answers are preserved—please try again.',
  };
}

function readNonEmptyString(val: unknown, maxLen = 300): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function collectCleanStrings(sources: unknown[], maxItems = 15, maxLen = 120): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of sources) {
    if (!Array.isArray(src)) continue;
    for (const item of src) {
      const text =
        typeof item === 'string'
          ? item.trim().slice(0, maxLen)
          : item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
            ? String((item as Record<string, unknown>).text).trim().slice(0, maxLen)
            : '';
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= maxItems) return out;
    }
  }
  return out;
}

/**
 * Pure helper that assembles a compact, non-empty Creator DNA payload for
 * `/api/scripts/brief-questions` and `/api/scripts/generate-from-brief` from
 * live frontend profile/store context (propCreatorDna + CompiledAIContext + VoiceDna + CreatorMemory).
 */
export function buildBriefCreatorDnaPayload(params: {
  propCreatorDna?: Record<string, unknown> | null;
  aiContext?: Record<string, unknown> | null;
  voiceDna?: Record<string, unknown> | null;
  creatorMemory?: Record<string, unknown> | null;
}): Record<string, unknown> {
  const prop =
    params.propCreatorDna && typeof params.propCreatorDna === 'object'
      ? params.propCreatorDna
      : {};
  const ai =
    params.aiContext && typeof params.aiContext === 'object' ? params.aiContext : {};
  const aiBrand =
    ai.brandIdentity && typeof ai.brandIdentity === 'object'
      ? (ai.brandIdentity as Record<string, unknown>)
      : {};
  const aiDm =
    ai.dmPersonalization && typeof ai.dmPersonalization === 'object'
      ? (ai.dmPersonalization as Record<string, unknown>)
      : {};
  const voice =
    params.voiceDna && typeof params.voiceDna === 'object'
      ? params.voiceDna
      : ai.voiceDna && typeof ai.voiceDna === 'object'
        ? (ai.voiceDna as Record<string, unknown>)
        : {};
  const memory =
    params.creatorMemory && typeof params.creatorMemory === 'object'
      ? params.creatorMemory
      : ai.creatorMemory && typeof ai.creatorMemory === 'object'
        ? (ai.creatorMemory as Record<string, unknown>)
        : {};

  const brandName =
    readNonEmptyString(prop.brandName, 120) ||
    readNonEmptyString(prop.name, 120) ||
    readNonEmptyString(aiBrand.brandName, 120);

  const handle = (
    readNonEmptyString(prop.handle, 80) ||
    readNonEmptyString(prop.instagramHandle, 80) ||
    readNonEmptyString(ai.creatorHandle, 80)
  ).replace(/^@+/, '');

  const aiSelectedNiches = Array.isArray(ai.selectedNiches)
    ? ai.selectedNiches.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    : [];

  const primaryNiche =
    readNonEmptyString(prop.primaryNiche, 120) ||
    readNonEmptyString(prop.niche, 120) ||
    readNonEmptyString(ai.nicheLabel, 120) ||
    readNonEmptyString(aiSelectedNiches[0], 120);

  const secondaryNiches = collectCleanStrings(
    [prop.secondaryNiches, aiSelectedNiches.slice(1), ai.customNiches],
    6,
    80
  ).filter((n) => n.toLowerCase() !== primaryNiche.toLowerCase());

  const targetAudience =
    readNonEmptyString(prop.targetAudience, 240) ||
    readNonEmptyString(prop.audience, 240) ||
    readNonEmptyString(aiBrand.targetAudience, 240) ||
    readNonEmptyString(ai.positioningStatement, 240);

  const coreOffers =
    readNonEmptyString(prop.coreOffers, 240) ||
    readNonEmptyString(prop.offer, 240) ||
    readNonEmptyString(aiBrand.coreOffer, 240) ||
    readNonEmptyString(aiBrand.coreOffers, 240) ||
    readNonEmptyString(ai.businessTypeLabel, 180);

  const aiBrandVoices = Array.isArray(ai.brandVoices)
    ? ai.brandVoices.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).join(', ')
    : '';

  const toneOfVoice =
    readNonEmptyString(prop.toneOfVoice, 240) ||
    readNonEmptyString(prop.voiceTone, 240) ||
    readNonEmptyString(ai.voiceDnaSummary, 240) ||
    readNonEmptyString(voice.toneSummary, 240) ||
    readNonEmptyString(voice.styleSummary, 240) ||
    readNonEmptyString(aiBrandVoices, 180);

  const visualVibe =
    readNonEmptyString(prop.visualVibe, 220) ||
    readNonEmptyString(prop.storytellingStyle, 220) ||
    readNonEmptyString(ai.visualFramingGuidance, 220) ||
    readNonEmptyString(aiBrand.visualVibe, 220);

  const gearFormat =
    readNonEmptyString(prop.gearFormat, 220) ||
    readNonEmptyString(prop.filmingStyle, 220) ||
    readNonEmptyString(prop.gear, 220) ||
    readNonEmptyString(prop.cameraGear, 220);

  const contentOutputLanguage =
    readNonEmptyString(prop.contentOutputLanguage, 60) ||
    readNonEmptyString(aiDm.contentOutputLanguage, 60);

  const tabooWords = collectCleanStrings(
    [prop.tabooWords, prop.avoidList, ai.avoidList, aiDm.tabooWords, voice.wordsToAvoid],
    20,
    80
  );

  const activeMemoryRules = Array.isArray(memory.rules)
    ? memory.rules.filter(
        (r) => r && typeof r === 'object' && (r as Record<string, unknown>).active !== false
      )
    : [];
  const creatorMemoryRules = collectCleanStrings(
    [prop.creatorMemoryRules, activeMemoryRules],
    10,
    140
  );

  const dislikedFormats = collectCleanStrings([prop.dislikedFormats], 8, 80);
  const dislikedStyles = collectCleanStrings([prop.dislikedStyles], 8, 80);
  const dislikedArchetypes = collectCleanStrings([prop.dislikedArchetypes], 8, 80);

  const out: Record<string, unknown> = {};
  if (brandName) out.brandName = brandName;
  if (handle) out.handle = handle;
  if (primaryNiche) out.primaryNiche = primaryNiche;
  if (secondaryNiches.length > 0) out.secondaryNiches = secondaryNiches;
  if (targetAudience) out.targetAudience = targetAudience;
  if (coreOffers) out.coreOffers = coreOffers;
  if (toneOfVoice) out.toneOfVoice = toneOfVoice;
  if (visualVibe) out.visualVibe = visualVibe;
  if (gearFormat) out.gearFormat = gearFormat;
  if (contentOutputLanguage) out.contentOutputLanguage = contentOutputLanguage;
  if (tabooWords.length > 0) out.tabooWords = tabooWords;
  if (creatorMemoryRules.length > 0) out.creatorMemoryRules = creatorMemoryRules;
  if (dislikedFormats.length > 0) out.dislikedFormats = dislikedFormats;
  if (dislikedStyles.length > 0) out.dislikedStyles = dislikedStyles;
  if (dislikedArchetypes.length > 0) out.dislikedArchetypes = dislikedArchetypes;
  return out;
}

export function snapBriefDurationSec(raw: unknown): BriefDurationSec {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 35;
  let best: BriefDurationSec = 35;
  let minDiff = Infinity;
  for (const allowed of BRIEF_DURATION_OPTIONS) {
    const diff = Math.abs(allowed - num);
    if (diff < minDiff) {
      minDiff = diff;
      best = allowed;
    }
  }
  return best;
}

export function mapGlobalReelToBriefInput(
  reel: GlobalReelItem,
  overrides?: { transcript?: string | null }
): BriefReferenceReelInput {
  return {
    id: reel.shortcode || undefined,
    shortcode: reel.shortcode || undefined,
    creatorHandle: String(reel.creator_handle || '').replace(/^@+/, '').trim() || undefined,
    title: reel.title || undefined,
    caption: reel.caption || undefined,
    transcript: (overrides?.transcript ?? reel.transcript) || undefined,
    views:
      typeof reel.views === 'number' && Number.isFinite(reel.views) ? reel.views : undefined,
    likes:
      typeof reel.likes === 'number' && Number.isFinite(reel.likes) ? reel.likes : undefined,
    comments:
      typeof reel.comments === 'number' && Number.isFinite(reel.comments)
        ? reel.comments
        : undefined,
    engagementRate:
      typeof reel.engagement_rate === 'number' && Number.isFinite(reel.engagement_rate)
        ? reel.engagement_rate
        : undefined,
    outlierMultiplier:
      typeof reel.outlier_score === 'number' && Number.isFinite(reel.outlier_score)
        ? reel.outlier_score
        : undefined,
    durationSec:
      typeof reel.duration_sec === 'number' && Number.isFinite(reel.duration_sec)
        ? reel.duration_sec
        : undefined,
    url: reel.permalink || undefined,
    videoUrl: reel.video_r2_url || undefined,
    thumbnailUrl: reel.thumb_r2_url || undefined,
    aiBreakdown: reel.ai_breakdown ?? undefined,
    analysisStatus: reel.analysis_status ?? undefined,
    vaultCategory: reel.vault_category ?? undefined,
    vaultTags: Array.isArray(reel.vault_tags) ? reel.vault_tags : undefined,
    dnaFingerprint: reel.dna_fingerprint ?? undefined,
    dnaAdaptPrep: reel.dna_adapt_prep_json ?? undefined,
    deepAnalysis: reel.deep_analysis_json ?? undefined,
    ...(typeof reel.breakdownCreditEligible === 'boolean'
      ? { breakdownCreditEligible: reel.breakdownCreditEligible }
      : {}),
    ...(reel.video_format ? { videoFormat: reel.video_format } : {}),
    ...(reel.format_source ? { formatSource: reel.format_source } : {}),
    ...(reel.audio_title ? { audioTitle: reel.audio_title } : {}),
    ...(typeof reel.audio_is_original === 'boolean'
      ? { audioIsOriginal: reel.audio_is_original }
      : {}),
  };
}

export function buildDefaultBriefQuestions(
  mode: ScriptBriefMode,
  referenceReel?: BriefReferenceReelInput | null
): BriefInterviewQuestion[] {
  const handle = String(referenceReel?.creatorHandle || '').replace(/^@+/, '').trim();
  const adaptPrompt = handle
    ? translateFromActiveLanguage(
        'studio:defaultQuestions.adaptPromptWithHandle',
        { handle },
        `Borrowing @${handle}'s pacing structure — what specific topic, angle, or tip from your own niche are we adapting this to?`
      )
    : translateFromActiveLanguage(
        'studio:defaultQuestions.adaptPromptGeneric',
        undefined,
        'What specific topic, opinion, or lesson are you filming for your niche?'
      );

  return [
    {
      id: 'subject',
      label: translateFromActiveLanguage('studio:defaultQuestions.subjectLabel', undefined, 'Your Subject / Core Takeaway'),
      prompt:
        mode === 'adapt_reference'
          ? adaptPrompt
          : translateFromActiveLanguage(
              'studio:defaultQuestions.subjectPrompt',
              undefined,
              'What specific moment, realization, or mistake are we turning into a story today?'
            ),
      helperText: translateFromActiveLanguage(
        'studio:defaultQuestions.subjectHelper',
        undefined,
        'Required — gives the script your exact point of view instead of generic filler.'
      ),
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: [
        translateFromActiveLanguage('studio:defaultQuestions.subjectOpt0', undefined, 'Biggest beginner mistake to stop doing'),
        translateFromActiveLanguage('studio:defaultQuestions.subjectOpt1', undefined, '3-step workflow breakdown I use daily'),
        translateFromActiveLanguage('studio:defaultQuestions.subjectOpt2', undefined, 'Before-and-after proof with one tweak'),
      ],
      placeholder: translateFromActiveLanguage(
        'studio:defaultQuestions.subjectPlaceholder',
        undefined,
        'e.g., Why over-exposing key lights flattens talking-head skin tones'
      ),
    },
    {
      id: 'video_goal',
      label: 'Video Goal',
      prompt: 'What is the primary job of this video?',
      required: true,
      selectionMode: 'single',
      quickOptions: [
        'Attract / Reach',
        'Nurture / Build Trust',
        'Position / Show Expertise',
        'Spark Discussion',
      ],
    },
    {
      id: 'personal_proof',
      label: 'Your Visual Proof',
      prompt: 'What real result, client story, gear test, or visual proof anchors this claim?',
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: [
        'Side-by-side A/B comparison on camera',
        'Specific metric or client outcome',
        'Live setup walkthrough in my workspace',
      ],
      placeholder: 'e.g., Dropped average cut time from 2h to 28m on my A7IV',
    },
    {
      id: 'hook_angle',
      label: 'Opening Hook',
      prompt: 'How should the first 2 seconds earn attention?',
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: [
        'Contrarian myth-bust',
        'Direct mistake callout',
        'Show final outcome first',
      ],
      placeholder: 'Pick a hook angle, use Hook Bank, or type your own opening hook...',
    },
    {
      id: 'shoot_style',
      label: 'Shoot & Delivery Style',
      prompt: 'How will you shoot and deliver this video?',
      required: true,
      selectionMode: 'single',
      quickOptions: [
        'Talking Head + B-Roll',
        'Voiceover + B-Roll',
        'POV / Walk & Talk',
        'Raw 1-Take to Camera',
      ],
    },
  ];
}

export interface BriefInitialFormState {
  answers: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle: string;
  referenceBlueprint: BriefReferenceBlueprint | null;
  blueprintId?: string;
  blueprintName?: string;
  blueprintStructure?: BlueprintPromptStructure | null;
  structureContract?: StructureContract | null;
  structureArchetype?: string;
  preloadedIdeaSparks?: string[];
  preloadedHookSparks?: string[];
  whyItFitsYourDna?: string | null;
  hookSelectionMode: HookSelectionMode;
  selectedHookBankItem: SelectedHookBankItem | null;
  dynamicQuestions: BriefDynamicQuestion[];
  dynamicAnswers: Record<string, string>;
  storyAngleKey?: StoryAngleKey;
  storyAngleAnswer?: string;
  endingStyle?: EndingStyleKey;
  deliveryTone?: DeliveryToneKey;
  footageReality?: FootageRealityKey;
  difficultyLevel?: DifficultyLevelKey;
  mustIncludeLine?: string;
}

export function deriveHookSelectionMode(params: {
  hookAngleText: string;
  explicitMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
}): HookSelectionMode {
  const cleanHook = String(params.hookAngleText || '').trim();
  if (
    params.explicitMode === 'hook_bank' &&
    (params.selectedHookBankItem?.text?.trim() || cleanHook)
  ) {
    return 'hook_bank';
  }
  if (cleanHook.length > 0) {
    return 'custom';
  }
  return 'reference_default';
}

export function resolveInitialBriefState(params: {
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  initialBrief?: {
    answers?: Record<string, string | string[]>;
    targetDurationSec?: BriefDurationSec;
    shootStyle?: string;
    referenceBlueprint?: BriefReferenceBlueprint | null;
    blueprintId?: string;
    blueprintName?: string;
    blueprintStructure?: BlueprintPromptStructure | null;
    structureContract?: StructureContract | null;
    structureArchetype?: string;
    preloadedIdeaSparks?: string[];
    preloadedHookSparks?: string[];
    whyItFitsYourDna?: string | null;
    hookSelectionMode?: HookSelectionMode;
    selectedHookBankItem?: SelectedHookBankItem | null;
    additionalQuestions?: BriefDynamicQuestion[];
    dynamicQuestions?: BriefDynamicQuestion[];
    dynamicAnswers?: Record<string, string>;
    storyAngleKey?: StoryAngleKey;
    storyAngleLabel?: string;
    storyAngleAnswer?: string;
    endingStyle?: EndingStyleKey;
    deliveryTone?: DeliveryToneKey;
    footageReality?: FootageRealityKey;
    difficultyLevel?: DifficultyLevelKey;
    mustIncludeLine?: string;
  } | null;
}): BriefInitialFormState {
  const normalizedAnswers: Record<string, string> = {};
  const rawAnswers = params.initialBrief?.answers;
  if (rawAnswers && typeof rawAnswers === 'object') {
    for (const [k, v] of Object.entries(rawAnswers)) {
      if (Array.isArray(v)) {
        const joined = v.map((item) => String(item || '').trim()).filter(Boolean).join(', ');
        if (joined) normalizedAnswers[k] = joined;
      } else if (typeof v === 'string' && v.trim()) {
        normalizedAnswers[k] = v.trim();
      }
    }
  }

  const initialShoot =
    (typeof params.initialBrief?.shootStyle === 'string' && params.initialBrief.shootStyle.trim()) ||
    normalizedAnswers.shoot_style ||
    'Talking Head + B-Roll';
  if (!normalizedAnswers.shoot_style && params.initialBrief?.shootStyle) {
    normalizedAnswers.shoot_style = initialShoot;
  }

  const referenceBlueprint =
    params.mode === 'adapt_reference' && params.initialBrief?.referenceBlueprint
      ? params.initialBrief.referenceBlueprint
      : null;

  const inheritedRefDuration = resolveExpressInheritedDurationSec(params.referenceReel);
  const targetDurationSec = params.initialBrief?.targetDurationSec
    ? snapBriefDurationSec(params.initialBrief.targetDurationSec)
    : inheritedRefDuration.source !== 'default'
      ? snapBriefDurationSec(inheritedRefDuration.durationSec)
      : 35;

  const selectedHookBankItem = params.initialBrief?.selectedHookBankItem ?? null;
  const hookSelectionMode = deriveHookSelectionMode({
    hookAngleText: normalizedAnswers.hook_angle || '',
    explicitMode: params.initialBrief?.hookSelectionMode,
    selectedHookBankItem,
  });

  const rawExtraQs = Array.isArray(params.initialBrief?.additionalQuestions)
    ? params.initialBrief.additionalQuestions
    : Array.isArray(params.initialBrief?.dynamicQuestions)
      ? params.initialBrief.dynamicQuestions
      : [];
  const dynamicQuestions = rawExtraQs.slice(0, 3);

  const dynamicAnswers: Record<string, string> = {};
  if (params.initialBrief?.dynamicAnswers && typeof params.initialBrief.dynamicAnswers === 'object') {
    for (const [k, v] of Object.entries(params.initialBrief.dynamicAnswers)) {
      if (typeof v === 'string' && v.trim()) {
        dynamicAnswers[k] = v.trim();
      }
    }
  }

  const storyAngleAnswer =
    typeof params.initialBrief?.storyAngleAnswer === 'string' &&
    params.initialBrief.storyAngleAnswer.trim()
      ? params.initialBrief.storyAngleAnswer.trim()
      : normalizedAnswers.personal_proof || undefined;
  if (storyAngleAnswer && !normalizedAnswers.personal_proof) {
    normalizedAnswers.personal_proof = storyAngleAnswer;
  }

  return {
    answers: normalizedAnswers,
    targetDurationSec,
    shootStyle: initialShoot,
    referenceBlueprint,
    blueprintId:
      typeof params.initialBrief?.blueprintId === 'string' && params.initialBrief.blueprintId.trim()
        ? params.initialBrief.blueprintId.trim()
        : undefined,
    blueprintName:
      typeof params.initialBrief?.blueprintName === 'string' &&
      params.initialBrief.blueprintName.trim()
        ? params.initialBrief.blueprintName.trim()
        : undefined,
    blueprintStructure: params.initialBrief?.blueprintStructure ?? null,
    structureContract: params.initialBrief?.structureContract ?? null,
    structureArchetype:
      typeof params.initialBrief?.structureArchetype === 'string' &&
      params.initialBrief.structureArchetype.trim()
        ? params.initialBrief.structureArchetype.trim()
        : params.initialBrief?.structureContract?.structureArchetype,
    preloadedIdeaSparks: Array.isArray(params.initialBrief?.preloadedIdeaSparks)
      ? params.initialBrief.preloadedIdeaSparks
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 6)
      : undefined,
    preloadedHookSparks: Array.isArray(params.initialBrief?.preloadedHookSparks)
      ? params.initialBrief.preloadedHookSparks
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 6)
      : undefined,
    whyItFitsYourDna:
      typeof params.initialBrief?.whyItFitsYourDna === 'string' &&
      params.initialBrief.whyItFitsYourDna.trim()
        ? params.initialBrief.whyItFitsYourDna.trim()
        : null,
    hookSelectionMode,
    selectedHookBankItem,
    dynamicQuestions,
    dynamicAnswers,
    storyAngleKey: params.initialBrief?.storyAngleKey,
    storyAngleAnswer,
    endingStyle: params.initialBrief?.endingStyle,
    deliveryTone: params.initialBrief?.deliveryTone,
    footageReality: params.initialBrief?.footageReality,
    difficultyLevel: params.initialBrief?.difficultyLevel,
    mustIncludeLine:
      typeof params.initialBrief?.mustIncludeLine === 'string'
        ? params.initialBrief.mustIncludeLine.trim()
        : undefined,
  };
}

export function toggleChipAnswerValue(
  currentValue: string,
  chip: string,
  selectionMode: BriefQuestionSelectionMode
): string {
  const trimmedChip = chip.trim();
  const trimmedCurr = String(currentValue || '').trim();
  if (!trimmedChip) return trimmedCurr;
  if (selectionMode === 'single') {
    return trimmedCurr === trimmedChip ? '' : trimmedChip;
  }
  return trimmedCurr === trimmedChip ? '' : trimmedChip;
}

export type BriefModalTabId = 'idea' | 'hook_proof' | 'beat_details';

export interface ProgressiveOptionsResult {
  visibleOptions: string[];
  hiddenCount: number;
  isExpanded: boolean;
}

export function sliceProgressiveOptions(
  options: ReadonlyArray<string>,
  expanded: boolean,
  selectedValue = '',
  previewLimit = 3
): ProgressiveOptionsResult {
  const cleanOptions = options.map((opt) => String(opt || '').trim()).filter(Boolean);
  if (cleanOptions.length <= previewLimit) {
    return {
      visibleOptions: cleanOptions,
      hiddenCount: 0,
      isExpanded: true,
    };
  }
  const normalizedSelected = String(selectedValue || '').trim();
  const selectedIndex = normalizedSelected
    ? cleanOptions.findIndex((opt) => opt === normalizedSelected)
    : -1;
  const effectiveExpanded = expanded || selectedIndex >= previewLimit;
  if (effectiveExpanded) {
    return {
      visibleOptions: cleanOptions,
      hiddenCount: 0,
      isExpanded: true,
    };
  }
  return {
    visibleOptions: cleanOptions.slice(0, previewLimit),
    hiddenCount: cleanOptions.length - previewLimit,
    isExpanded: false,
  };
}

export function isCustomBriefOptionValue(
  value: string,
  presets: ReadonlyArray<string>
): boolean {
  const cleanVal = String(value || '').trim();
  if (!cleanVal) return false;
  return !presets.some((preset) => preset.trim() === cleanVal);
}

export interface BriefGenerationReadiness {
  hasIdea: boolean;
  hasTargetLength: boolean;
  hasDeliveryFormat: boolean;
  hasVideoGoal: boolean;
  hasOpeningHook: boolean;
  hasVisualProof: boolean;
  isIdeaStepComplete: boolean;
  isHookAndProofStepComplete: boolean;
  hookProofFilledCount: number;
  canGenerateScript: boolean;
  missingFields: string[];
  missingHint: string;
}

function formatMissingFieldsList(fields: ReadonlyArray<string>): string {
  if (fields.length === 0) return '';
  if (fields.length === 1) return fields[0];
  const conj = translateFromActiveLanguage('studio:defaultQuestions.listAnd', undefined, ' and ');
  if (fields.length === 2) return `${fields[0]}${conj}${fields[1]}`;
  return `${fields.slice(0, -1).join(', ')}${conj}${fields[fields.length - 1]}`;
}

/**
 * Zero-Duplicate-Questions Guard:
 * Whenever an active StructureContract governs the brief, Tab 3 MUST NOT render
 * the legacy "Reference Beat Context" (dynamicQuestions) section because Tab 2
 * already renders the structure's deduplicated dynamic slots.
 */
export function shouldShowLegacyReferenceBeatContext(
  structureContract: StructureContract | null | undefined,
  dynamicQuestions: ReadonlyArray<BriefDynamicQuestion>
): boolean {
  if (structureContract && Array.isArray(structureContract.requiredSlots) && structureContract.requiredSlots.length > 0) {
    return false;
  }
  return Array.isArray(dynamicQuestions) && dynamicQuestions.length > 0;
}

export function readSlotAnswerFromState(
  slot: Pick<StructureContractSlot, 'slotId' | 'isHookSlot'>,
  answers: Record<string, string>,
  dynamicAnswers?: Record<string, string>
): string {
  const prefixedKey = `slot_${slot.slotId}`;
  const candidates = [
    dynamicAnswers?.[prefixedKey],
    dynamicAnswers?.[slot.slotId],
    answers?.[prefixedKey],
    answers?.[slot.slotId],
    slot.isHookSlot ? answers?.hook_angle : undefined,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
}

/**
 * Single source of truth for required-field gating on "Generate 3 Script Ideas".
 * - Tab 1 (1. Idea & Setup) REQUIRED: Idea, Target Length, Delivery Format, Video Goal.
 * - Tab 2 (2. Hook & Proof / Structure Slots) OPTIONAL: never blocks users from pitching 3 ideas;
 *   completion counts and badges still reflect filled progress accurately.
 * - Tab 3 (3. Polish & Beat Map) OPTIONAL: never blocks script generation.
 */
export function evaluateBriefGenerationReadiness(params: {
  answers: Record<string, string>;
  targetDurationSec?: BriefDurationSec | number | null;
  shootStyle?: string | null;
  storyAngleKey?: StoryAngleKey | null;
  storyAngleAnswer?: string | null;
  structureContract?: StructureContract | null;
  dynamicAnswers?: Record<string, string>;
  isGenerating?: boolean;
}): BriefGenerationReadiness {
  const hasIdea = String(params.answers.subject || '').trim().length > 0;
  const hasTargetLength =
    typeof params.targetDurationSec === 'number' &&
    Number.isFinite(params.targetDurationSec) &&
    BRIEF_DURATION_OPTIONS.includes(params.targetDurationSec as BriefDurationSec);
  const rawDelivery =
    params.answers.shoot_style !== undefined
      ? params.answers.shoot_style
      : (params.shootStyle ?? '');
  const hasDeliveryFormat = String(rawDelivery || '').trim().length > 0;
  const hasVideoGoal = String(params.answers.video_goal || '').trim().length > 0;

  const isIdeaStepComplete = hasIdea && hasTargetLength && hasDeliveryFormat && hasVideoGoal;

  const missingFields: string[] = [];
  if (!hasIdea) missingFields.push(translateFromActiveLanguage('studio:defaultQuestions.fieldIdea', undefined, 'Idea'));
  if (!hasTargetLength) missingFields.push(translateFromActiveLanguage('studio:defaultQuestions.fieldTargetLength', undefined, 'Target Length'));
  if (!hasDeliveryFormat) missingFields.push(translateFromActiveLanguage('studio:defaultQuestions.fieldDeliveryFormat', undefined, 'Delivery Format'));
  if (!hasVideoGoal) missingFields.push(translateFromActiveLanguage('studio:defaultQuestions.fieldVideoGoal', undefined, 'Video Goal'));

  const missingHint =
    missingFields.length > 0
      ? translateFromActiveLanguage(
          'studio:defaultQuestions.completeFieldsToGenerate',
          { fields: formatMissingFieldsList(missingFields) },
          `Complete ${formatMissingFieldsList(missingFields)} to generate`
        )
      : '';

  const canGenerateScript = isIdeaStepComplete && !Boolean(params.isGenerating);

  const contractSlots = params.structureContract?.requiredSlots ?? [];
  if (contractSlots.length > 0) {
    const requiredOnly = contractSlots.filter((s) => s.required !== false);
    const activeRequired = requiredOnly.length > 0 ? requiredOnly : [contractSlots[0]];
    let filledCount = 0;

    for (const slot of activeRequired) {
      const val = readSlotAnswerFromState(slot, params.answers, params.dynamicAnswers);
      if (val.length > 0) {
        filledCount += 1;
      }
    }

    const hookSlot = contractSlots.find((s) => s.isHookSlot) ?? contractSlots[0];
    const hasOpeningHook = hookSlot
      ? readSlotAnswerFromState(hookSlot, params.answers, params.dynamicAnswers).length > 0
      : false;
    const isHookAndProofStepComplete = filledCount === activeRequired.length;

    return {
      hasIdea,
      hasTargetLength,
      hasDeliveryFormat,
      hasVideoGoal,
      hasOpeningHook,
      hasVisualProof: isHookAndProofStepComplete,
      isIdeaStepComplete,
      isHookAndProofStepComplete,
      hookProofFilledCount: filledCount,
      canGenerateScript,
      missingFields,
      missingHint,
    };
  }

  const hasOpeningHook = String(params.answers.hook_angle || '').trim().length > 0;
  const rawAngleAnswer =
    params.storyAngleAnswer !== undefined && params.storyAngleAnswer !== null
      ? params.storyAngleAnswer
      : (params.answers.personal_proof ?? '');
  const hasVisualProof = String(rawAngleAnswer || '').trim().length > 0;

  const hookProofFilledCount = (hasOpeningHook ? 1 : 0) + (hasVisualProof ? 1 : 0);
  const isHookAndProofStepComplete = hasOpeningHook && hasVisualProof;

  return {
    hasIdea,
    hasTargetLength,
    hasDeliveryFormat,
    hasVideoGoal,
    hasOpeningHook,
    hasVisualProof,
    isIdeaStepComplete,
    isHookAndProofStepComplete,
    hookProofFilledCount,
    canGenerateScript,
    missingFields,
    missingHint,
  };
}

export interface BriefTabStatusSummary {
  ideaReady: boolean;
  hookProofReady: boolean;
  hookProofFilledCount: number;
  hookProofTotalCount: number;
  beatDetailsTotal: number;
  beatDetailsFilledCount: number;
  polishFilledCount: number;
}

export function computeBriefTabStatus(params: {
  answers: Record<string, string>;
  dynamicQuestions: ReadonlyArray<BriefDynamicQuestion>;
  dynamicAnswers: Record<string, string>;
  structureContract?: StructureContract | null;
  targetDurationSec?: BriefDurationSec | number | null;
  shootStyle?: string | null;
  storyAngleKey?: StoryAngleKey | null;
  storyAngleAnswer?: string | null;
  endingStyle?: EndingStyleKey | null;
  deliveryTone?: DeliveryToneKey | null;
  footageReality?: FootageRealityKey | null;
  mustIncludeLine?: string | null;
}): BriefTabStatusSummary {
  const readiness = evaluateBriefGenerationReadiness({
    answers: params.answers,
    targetDurationSec:
      params.targetDurationSec !== undefined ? params.targetDurationSec : 35,
    shootStyle:
      params.shootStyle !== undefined ? params.shootStyle : 'Talking Head + B-Roll',
    storyAngleKey: params.storyAngleKey,
    storyAngleAnswer: params.storyAngleAnswer,
    structureContract: params.structureContract,
    dynamicAnswers: params.dynamicAnswers,
  });

  const contractSlots = params.structureContract?.requiredSlots ?? [];
  const requiredContractSlots =
    contractSlots.length > 0
      ? contractSlots.filter((s) => s.required !== false)
      : [];
  const hookProofTotalCount =
    contractSlots.length > 0
      ? Math.max(1, requiredContractSlots.length || contractSlots.length)
      : 2;

  const showLegacyDynamic = shouldShowLegacyReferenceBeatContext(
    params.structureContract,
    params.dynamicQuestions
  );
  const beatDetailsTotal = showLegacyDynamic ? params.dynamicQuestions.length : 0;
  let beatDetailsFilledCount = 0;
  if (showLegacyDynamic) {
    for (const dq of params.dynamicQuestions) {
      if (String(params.dynamicAnswers[dq.id] || '').trim().length > 0) {
        beatDetailsFilledCount += 1;
      }
    }
  }
  const polishFilledCount =
    (params.endingStyle ? 1 : 0) +
    (params.deliveryTone ? 1 : 0) +
    (params.footageReality ? 1 : 0) +
    (String(params.mustIncludeLine || '').trim().length > 0 ? 1 : 0);

  return {
    ideaReady: readiness.isIdeaStepComplete,
    hookProofReady: readiness.isHookAndProofStepComplete,
    hookProofFilledCount: readiness.hookProofFilledCount,
    hookProofTotalCount,
    beatDetailsTotal,
    beatDetailsFilledCount,
    polishFilledCount,
  };
}

export function normalizeGeneratedScriptForStudio(
  rawScript: unknown,
  options: {
    existingCount?: number;
    seriesTotal?: number;
    editingExistingScript?: ScriptBlueprint | null;
    nowIso?: string;
  } = {}
): ScriptBlueprint {
  const rec = (rawScript && typeof rawScript === 'object' ? rawScript : {}) as Record<string, unknown>;
  const existing = options.editingExistingScript ?? null;
  const nowIso = options.nowIso || new Date().toISOString();
  const scriptId =
    existing?.id ||
    (typeof rec.id === 'string' && rec.id.trim()) ||
    `script-brief-${Date.now()}`;

  const dayNumber =
    existing?.dayNumber ??
    (typeof rec.dayNumber === 'number' && rec.dayNumber > 0
      ? rec.dayNumber
      : Math.max(1, (options.existingCount ?? 0) + 1));

  const seriesTotal =
    existing?.seriesTotal ??
    (typeof rec.seriesTotal === 'number' && rec.seriesTotal > 0
      ? rec.seriesTotal
      : Math.max(options.seriesTotal ?? 30, dayNumber));

  const rawDurationCandidate =
    rec.targetDurationSeconds ?? rec.targetLengthSec ?? existing?.targetDurationSeconds;
  const parsedDurationNum = Number(rawDurationCandidate);
  const targetDurationSeconds =
    Number.isFinite(parsedDurationNum) && parsedDurationNum >= 15 && parsedDurationNum <= 180
      ? Math.round(parsedDurationNum)
      : snapBriefDurationSec(rawDurationCandidate ?? 35);

  const rawTimeline = Array.isArray(rec.timeline) && rec.timeline.length > 0
    ? rec.timeline
    : Array.isArray(rec.beats) && rec.beats.length > 0
      ? rec.beats
      : Array.isArray(rec.sections)
        ? rec.sections
        : [];

  const timeline: TimelineBeat[] = rawTimeline.map((item, idx) => {
    const b = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const startSec = typeof b.startSec === 'number' ? b.startSec : idx * 7;
    const endSec = typeof b.endSec === 'number' ? b.endSec : (idx + 1) * 7;
    const fallbackSeg = `0:${String(Math.max(0, startSec)).padStart(2, '0')}–0:${String(Math.max(startSec + 1, endSec)).padStart(2, '0')}`;
    return {
      id: (typeof b.id === 'string' && b.id.trim()) || `${scriptId}-beat-${idx + 1}`,
      timeSegment:
        (typeof b.timeSegment === 'string' && b.timeSegment.trim()) ||
        (typeof b.timecode === 'string' && b.timecode.trim()) ||
        fallbackSeg,
      section:
        (typeof b.section === 'string' && b.section.trim()) ||
        (typeof b.label === 'string' && b.label.trim()) ||
        `Beat ${idx + 1}`,
      visualCue:
        (typeof b.visualCue === 'string' && b.visualCue.trim()) ||
        (typeof b.visualDirection === 'string' && b.visualDirection.trim()) ||
        (typeof b.visual_cue === 'string' && b.visual_cue.trim()) ||
        '',
      onScreenText:
        (typeof b.onScreenText === 'string' && b.onScreenText.trim()) || '',
      spokenScript:
        (typeof b.spokenScript === 'string' && b.spokenScript.trim()) ||
        (typeof b.spokenText === 'string' && b.spokenText.trim()) ||
        (typeof b.spoken_line === 'string' && b.spoken_line.trim()) ||
        '',
      ...(typeof b.targetDurationSeconds === 'number' && b.targetDurationSeconds > 0
        ? { targetDurationSeconds: Math.round(b.targetDurationSeconds) }
        : {}),
      deliveryNote:
        (typeof b.deliveryNote === 'string' && b.deliveryNote.trim()) ||
        (typeof b.delivery_note === 'string' && b.delivery_note.trim()) ||
        undefined,
      audioOrCutCue:
        (typeof b.audioOrCutCue === 'string' && b.audioOrCutCue.trim()) || undefined,
      referenceBeatLabel:
        (typeof b.referenceBeatLabel === 'string' && b.referenceBeatLabel.trim()) || undefined,
      cameraAndFraming:
        (typeof b.cameraAndFraming === 'string' && b.cameraAndFraming.trim()) || undefined,
      actionAndLighting:
        (typeof b.actionAndLighting === 'string' && b.actionAndLighting.trim()) || undefined,
      notesOrDeliverable:
        (typeof b.notesOrDeliverable === 'string' && b.notesOrDeliverable.trim()) || undefined,
      voiceover:
        (typeof b.voiceover === 'string' && b.voiceover.trim()) || undefined,
    };
  });

  const rawHooks = Array.isArray(rec.textHooks) ? rec.textHooks : [];
  const textHooks: TextHookOption[] | undefined =
    rawHooks.length > 0
      ? rawHooks.map((h, i) => {
          const hRec = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>;
          return {
            id: (typeof hRec.id === 'string' && hRec.id.trim()) || `${scriptId}-hook-${i + 1}`,
            style: (typeof hRec.style === 'string' ? hRec.style : 'curious') as TextHookOption['style'],
            label: (typeof hRec.label === 'string' && hRec.label.trim()) || 'Hook',
            text: (typeof hRec.text === 'string' ? hRec.text : '').trim(),
          };
        })
      : undefined;

  const rawStudioSetup = (rec.studioSetup && typeof rec.studioSetup === 'object'
    ? rec.studioSetup
    : {}) as Record<string, unknown>;

  const creativeBrief =
    rec.creativeBrief && typeof rec.creativeBrief === 'object'
      ? (rec.creativeBrief as ScriptCreativeBrief)
      : existing?.creativeBrief;

  return {
    ...(existing || {}),
    id: scriptId,
    dayNumber,
    seriesTotal,
    title:
      (typeof rec.title === 'string' && rec.title.trim()) ||
      existing?.title ||
      'Guided Script Draft',
    subtitle:
      (typeof rec.subtitle === 'string' && rec.subtitle.trim()) ||
      existing?.subtitle ||
      `${targetDurationSeconds}s DNA-Adapted Script`,
    category:
      (typeof rec.category === 'string' && rec.category.trim()) ||
      existing?.category ||
      'Guided Brief',
    targetLength:
      (typeof rec.targetLength === 'string' && rec.targetLength.trim()) ||
      `${targetDurationSeconds}s`,
    targetDurationSeconds,
    goal:
      (typeof rec.goal === 'string' && rec.goal.trim()) ||
      (typeof rec.episodeGoal === 'string' && rec.episodeGoal.trim()) ||
      '',
    format: (rec.format as ScriptBlueprint['format']) || existing?.format,
    productionFormat:
      (rec.productionFormat as ScriptBlueprint['productionFormat']) || existing?.productionFormat,
    full_spoken_script:
      (typeof rec.full_spoken_script === 'string' && rec.full_spoken_script.trim()) ||
      timeline.map((b) => b.spokenScript).filter(Boolean).join(' '),
    sections: Array.isArray(rec.sections)
      ? (rec.sections as ScriptBlueprint['sections'])
      : undefined,
    audioDirection:
      (typeof rec.audioDirection === 'string' && rec.audioDirection.trim()) ||
      existing?.audioDirection,
    studioSetup: {
      framingAndLighting:
        (typeof rawStudioSetup.framingAndLighting === 'string' &&
          rawStudioSetup.framingAndLighting.trim()) ||
        (typeof rawStudioSetup.framingLighting === 'string' &&
          rawStudioSetup.framingLighting.trim()) ||
        '',
      bRollNeeded:
        (typeof rawStudioSetup.bRollNeeded === 'string' &&
          rawStudioSetup.bRollNeeded.trim()) ||
        '',
    },
    timeline,
    textHooks,
    caption:
      (typeof rec.caption === 'string' && rec.caption.trim()) ||
      (typeof rec.socialCaption === 'string' && rec.socialCaption.trim()) ||
      '',
    source: 'generated',
    productionStage: existing?.productionStage || 'scripted',
    creativeBrief,
    structureArchetype:
      (typeof rec.structureArchetype === 'string' && rec.structureArchetype.trim()) ||
      creativeBrief?.structureArchetype ||
      creativeBrief?.structureContract?.structureArchetype ||
      existing?.structureArchetype,
    structureContract:
      rec.structureContract && typeof rec.structureContract === 'object'
        ? (rec.structureContract as StructureContract)
        : creativeBrief?.structureContract ?? existing?.structureContract ?? undefined,
    qualityAudit:
      rec.qualityAudit && typeof rec.qualityAudit === 'object'
        ? (rec.qualityAudit as ScriptQualityAudit)
        : existing?.qualityAudit ?? undefined,
    initialAiBeatsSnapshot: Array.isArray(rec.initialAiBeatsSnapshot)
      ? (rec.initialAiBeatsSnapshot as InitialAiBeatSnapshot[])
      : existing?.initialAiBeatsSnapshot,
    createdAt: existing?.createdAt || (typeof rec.createdAt === 'string' ? rec.createdAt : nowIso),
    updatedAt: nowIso,
  };
}

const BLUEPRINT_GOAL_PRESET_MAP: Record<BlueprintGoalCategory, string> = {
  'Viral Reach': 'Attract / Reach',
  'Authority / Proof': 'Position / Show Expertise',
  'Story / Trust': 'Nurture / Build Trust',
  Debate: 'Spark Discussion',
};

export function buildInitialBriefFromProvenBlueprint(params: {
  blueprint: ProvenScriptBlueprint;
  dnaPreview?: BlueprintDnaPreviewResponse | null;
}): ScriptCreativeBrief {
  const { blueprint, dnaPreview } = params;
  const blueprintStructure = toPromptBlueprintStructure(blueprint);
  const structureContract = compileProvenBlueprintContract(blueprint);
  const videoGoalPreset = BLUEPRINT_GOAL_PRESET_MAP[blueprint.goalCategory] || blueprint.videoGoal;

  // Populate lightweight beat metadata (hidden from Tab 3 whenever structureContract is active)
  const prioritizedBeats =
    blueprint.beats.length >= 4
      ? [blueprint.beats[0], blueprint.beats[2], blueprint.beats[blueprint.beats.length - 1]]
      : blueprint.beats.slice(0, 3);

  const dynamicQuestions: BriefDynamicQuestion[] = prioritizedBeats.map((beat) => ({
    id: `bp_${blueprint.id}_beat_${beat.index}`,
    label: beat.label,
    question: beat.adaptQuestion,
    whyNeeded: beat.retentionPsychology,
    targetBeatIndex: beat.index,
    targetBeatLabel: beat.label,
    quickOptions: [],
    placeholder: beat.adaptPlaceholder,
  }));

  const preloadedIdeaSparks = Array.isArray(dnaPreview?.ideaSparks)
    ? dnaPreview.ideaSparks.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)
    : undefined;
  const preloadedHookSparks = Array.isArray(dnaPreview?.hookSparks)
    ? dnaPreview.hookSparks.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)
    : undefined;

  return {
    mode: 'from_scratch',
    referenceReel: null,
    referenceBlueprint: null,
    blueprintId: blueprint.id,
    blueprintName: blueprint.name,
    blueprintStructure,
    structureContract,
    structureArchetype: structureContract.structureArchetype,
    ...(preloadedIdeaSparks && preloadedIdeaSparks.length > 0 ? { preloadedIdeaSparks } : {}),
    ...(preloadedHookSparks && preloadedHookSparks.length > 0 ? { preloadedHookSparks } : {}),
    ...(dnaPreview?.whyItFitsYourDna ? { whyItFitsYourDna: dnaPreview.whyItFitsYourDna } : {}),
    answers: {
      shoot_style: blueprint.idealFormat,
      video_goal: videoGoalPreset,
    },
    targetDurationSec: blueprint.durationSec,
    shootStyle: blueprint.idealFormat,
    storyAngleKey: blueprint.storyAngleKey,
    endingStyle: blueprint.endingStyle,
    deliveryTone: blueprint.deliveryTone,
    additionalQuestions: dynamicQuestions,
    dynamicQuestions,
    dynamicAnswers: {},
    generatedAt: new Date().toISOString(),
  };
}

export type AdaptModalViewMode = 'express' | 'advanced';

export const EXPRESS_GOAL_PRESETS = [
  'Match Reel CTA',
  'Grow Followers',
  'Build Trust',
  'Show Expertise',
  'Spark Discussion',
] as const;

const BRIEF_OPTION_KEY_MAP: Readonly<Record<string, string>> = {
  'match reel cta': 'studio:briefOptions.goal.matchReelCta',
  'grow followers': 'studio:briefOptions.goal.growFollowers',
  'build trust': 'studio:briefOptions.goal.buildTrust',
  'show expertise': 'studio:briefOptions.goal.showExpertise',
  'spark discussion': 'studio:briefOptions.goal.sparkDiscussion',
  'attract / reach': 'studio:briefOptions.goal.attractReach',
  'nurture / build trust': 'studio:briefOptions.goal.nurtureTrust',
  'position / show expertise': 'studio:briefOptions.goal.positionExpertise',
  'talking head + b-roll': 'studio:adaptFormats.talking_head.deliveryPresets.0',
  'voiceover + b-roll': 'studio:adaptFormats.talking_head.deliveryPresets.1',
  'pov / walk & talk': 'studio:adaptFormats.talking_head.deliveryPresets.2',
  'raw 1-take to camera': 'studio:adaptFormats.talking_head.deliveryPresets.3',
};

export function localizeBriefOptionLabel(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const key = BRIEF_OPTION_KEY_MAP[clean.toLowerCase()];
  return key ? translateFromActiveLanguage(key, undefined, clean) : clean;
}

export type ExpressInheritedDurationSource =
  | 'explicit_duration'
  | 'transcript_estimate'
  | 'breakdown_estimate'
  | 'default';

export type ExpressDepthBadgeKind =
  | 'full_multimodal'
  | 'transcript_blueprint'
  | 'caption_only'
  | 'auto_extract';

export interface ExpressFormulaBeatPreview {
  timecode: string;
  label: string;
  purpose: string;
  wordCountEst?: number;
}

export interface ExpressReferenceSummary {
  creatorHandle: string;
  thumbnailUrl: string | null;
  depthBadgeKind: ExpressDepthBadgeKind;
  depthBadgeLabel: string;
  passiveStatusNote: string | null;
  inheritedDurationSec: number;
  durationSource: ExpressInheritedDurationSource;
  durationBadgeLabel: string;
  formulaBeats: ExpressFormulaBeatPreview[];
  hookFormula: string | null;
  isCachedBreakdown: boolean;
}

function clampInheritedDurationSec(raw: number): number {
  return Math.max(15, Math.min(120, Math.round(raw)));
}

export function resolveDefaultAdaptViewMode(params: {
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  initialBrief?: {
    blueprintId?: string;
    answers?: Record<string, string | string[]>;
  } | null;
}): AdaptModalViewMode {
  if (
    params.mode === 'adapt_reference' &&
    Boolean(params.referenceReel) &&
    !params.initialBrief?.blueprintId &&
    !params.initialBrief?.answers?.hook_angle
  ) {
    return 'express';
  }
  return 'advanced';
}

export function shouldAutoFetchBriefQuestionsOnOpen(params: {
  viewMode: AdaptModalViewMode;
  mode: ScriptBriefMode;
}): boolean {
  if (params.viewMode === 'express') return false;
  return true;
}

export function resolveExpressInheritedDurationSec(
  referenceReel?: BriefReferenceReelInput | null
): { durationSec: number; source: ExpressInheritedDurationSource } {
  if (!referenceReel) {
    return { durationSec: 35, source: 'default' };
  }
  if (
    typeof referenceReel.durationSec === 'number' &&
    Number.isFinite(referenceReel.durationSec) &&
    referenceReel.durationSec > 0
  ) {
    return {
      durationSec: clampInheritedDurationSec(referenceReel.durationSec),
      source: 'explicit_duration',
    };
  }

  const normBreakdown = normalizeReelAiBreakdown(referenceReel.aiBreakdown);
  if (
    normBreakdown?.estimatedDurationSec &&
    Number.isFinite(normBreakdown.estimatedDurationSec) &&
    normBreakdown.estimatedDurationSec > 0
  ) {
    return {
      durationSec: clampInheritedDurationSec(normBreakdown.estimatedDurationSec),
      source: 'breakdown_estimate',
    };
  }

  const fromTranscript = estimateDurationSecFromTranscript(referenceReel.transcript);
  if (fromTranscript !== null) {
    return {
      durationSec: clampInheritedDurationSec(fromTranscript),
      source: 'transcript_estimate',
    };
  }

  const deepRec = referenceReel.deepAnalysis as unknown as { durationSec?: unknown; beats?: Array<{ endSec?: unknown }> } | null | undefined;
  const deepDur = typeof deepRec?.durationSec === 'number'
    ? deepRec.durationSec
    : Array.isArray(deepRec?.beats) && deepRec.beats.length > 0
      ? Number(deepRec.beats[deepRec.beats.length - 1]?.endSec)
      : NaN;
  if (typeof deepDur === 'number' && Number.isFinite(deepDur) && deepDur > 0) {
    return {
      durationSec: clampInheritedDurationSec(deepDur),
      source: 'explicit_duration',
    };
  }

  return { durationSec: 35, source: 'default' };
}

function parseFormulaBeatEntry(
  entry: ReelAiBreakdownBeatEntry,
  index: number
): ExpressFormulaBeatPreview | null {
  if (isStructuredBreakdownBeat(entry)) {
    return {
      timecode: `${formatClockSec(entry.startSec)}–${formatClockSec(entry.endSec)}`,
      label: entry.label?.trim() || `Beat ${index + 1}`,
      purpose: entry.purpose?.trim() || '',
      ...(entry.wordCountEst ? { wordCountEst: entry.wordCountEst } : {}),
    };
  }
  const raw = typeof entry === 'string' ? entry.trim() : '';
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2})?)\s*[:–-]?\s*(.+)$/);
  if (match) {
    return {
      timecode: match[1].replace(/\s+/g, ''),
      label: `Beat ${index + 1}`,
      purpose: match[2].trim(),
    };
  }
  return {
    timecode: `Beat ${index + 1}`,
    label: `Beat ${index + 1}`,
    purpose: raw,
  };
}

export function buildExpressReferenceSummary(
  referenceReel?: BriefReferenceReelInput | null
): ExpressReferenceSummary {
  const creatorHandle = String(referenceReel?.creatorHandle || '')
    .replace(/^@+/, '')
    .trim();
  const shortcode = String(referenceReel?.shortcode || referenceReel?.id || '').trim();
  const thumbnailUrl =
    (typeof referenceReel?.thumbnailUrl === 'string' && referenceReel.thumbnailUrl.trim()) ||
    (shortcode ? `/api/reels/${encodeURIComponent(shortcode)}/thumb` : null);

  const normBd = normalizeReelAiBreakdown(referenceReel?.aiBreakdown);
  const transcriptText = String(referenceReel?.transcript || '').trim();
  const hasRealTranscript = transcriptText.length >= 20;
  const isV2 = (normBd?.analysisVersion ?? 0) >= 2;

  let depthBadgeKind: ExpressDepthBadgeKind;
  let depthBadgeLabel: string;
  let passiveStatusNote: string | null = null;

  if (isV2 && (normBd?.analysisDepth === 'full_multimodal' || normBd?.hasVisualFrames === true)) {
    depthBadgeKind = 'full_multimodal';
    depthBadgeLabel = translateFromActiveLanguage(
      'studio:expressRef.depthFullMultimodal',
      undefined,
      'Multimodal Blueprint'
    );
  } else if (
    normBd &&
    (normBd.analysisDepth === 'transcript_only' || hasRealTranscript)
  ) {
    depthBadgeKind = 'transcript_blueprint';
    depthBadgeLabel = translateFromActiveLanguage(
      'studio:expressRef.depthTranscriptBlueprint',
      undefined,
      'Transcript Blueprint'
    );
  } else if (normBd) {
    depthBadgeKind = 'caption_only';
    depthBadgeLabel = translateFromActiveLanguage(
      'studio:expressRef.depthCaptionOnly',
      undefined,
      'Caption Only'
    );
  } else {
    depthBadgeKind = 'auto_extract';
    depthBadgeLabel = translateFromActiveLanguage(
      'studio:expressRef.depthAutoExtract',
      undefined,
      'Auto-Extract on Generate'
    );
    passiveStatusNote = translateFromActiveLanguage(
      'studio:expressRef.passiveAutoExtractNote',
      undefined,
      'Transcript & beat formula will be pulled automatically'
    );
  }

  const { durationSec, source: durationSource } =
    resolveExpressInheritedDurationSec(referenceReel);
  const durationBadgeLabel =
    durationSource === 'default'
      ? translateFromActiveLanguage('studio:expressRef.durationAuto', undefined, 'Matches Reel · Auto')
      : translateFromActiveLanguage(
          'studio:expressRef.durationSec',
          { sec: durationSec },
          `Matches Reel · ~${durationSec}s`
        );

  const formulaBeats: ExpressFormulaBeatPreview[] = [];
  if (normBd && normBd.pacingAndRetentionBeats.length > 0) {
    for (let i = 0; i < Math.min(6, normBd.pacingAndRetentionBeats.length); i += 1) {
      const parsed = parseFormulaBeatEntry(normBd.pacingAndRetentionBeats[i], i);
      if (parsed) formulaBeats.push(parsed);
    }
  } else if (
    Array.isArray(referenceReel?.deepAnalysis?.beats) &&
    referenceReel.deepAnalysis.beats.length > 0
  ) {
    for (let i = 0; i < Math.min(6, referenceReel.deepAnalysis.beats.length); i += 1) {
      const b = referenceReel.deepAnalysis.beats[i];
      formulaBeats.push({
        timecode: `${formatClockSec(b.startSec)}–${formatClockSec(b.endSec)}`,
        label: b.label?.trim() || `Beat ${i + 1}`,
        purpose: String(b.retentionRole || b.summary || '').trim(),
      });
    }
  }

  return {
    creatorHandle,
    thumbnailUrl,
    depthBadgeKind,
    depthBadgeLabel,
    passiveStatusNote,
    inheritedDurationSec: durationSec,
    durationSource,
    durationBadgeLabel,
    formulaBeats,
    hookFormula: normBd?.hookMechanics?.trim() || null,
    isCachedBreakdown: Boolean(normBd),
  };
}

const NICHE_PILLAR_SPLIT_RE = /[+|/,&]+/;

const PLACEHOLDER_CHIP_NICHES = new Set([
  'custom niche',
  'my niche',
  'your niche',
  'general',
  'general creator',
  'creator',
  'none',
  'n/a',
  'untitled',
]);

function normalizeChipPillar(raw: string, maxChars = 26, maxWords = 3): string {
  const cleaned = raw
    .replace(/^[\s·•\-–—]+|[\s·•\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const words = cleaned.split(' ').slice(0, maxWords);
  let fitted = '';
  for (const word of words) {
    const candidate = fitted ? `${fitted} ${word}` : word;
    if (candidate.length <= maxChars) {
      fitted = candidate;
    } else {
      break;
    }
  }
  if (fitted) return fitted;
  return words[0].slice(0, maxChars).trim();
}

/**
 * Extracts distinct, trimmed Creator DNA niche pillars from `primaryNiche`
 * (and optional secondary niches / pillars), splitting multi-pillar strings
 * joined by `+`, `|`, `/`, `,`, or `&` and deduplicating case-insensitively.
 */
export function extractCreatorNichePillars(
  creatorDna?: Record<string, unknown> | null,
  options?: { maxChars?: number; maxWords?: number }
): string[] {
  if (!creatorDna || typeof creatorDna !== 'object') return [];

  const maxChars = options?.maxChars ?? 0;
  const maxWords = options?.maxWords ?? 0;

  const rawSources: unknown[] = [
    creatorDna.primaryNiche,
    creatorDna.niche,
    creatorDna.secondaryNiches,
    creatorDna.pillars,
    creatorDna.contentPillars,
  ];

  const seen = new Set<string>();
  const pillars: string[] = [];

  const ingestString = (val: string) => {
    const fragments = val.split(NICHE_PILLAR_SPLIT_RE);
    for (const fragment of fragments) {
      const base = fragment
        .replace(/^[\s·•\-–—]+|[\s·•\-–—]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!base) continue;

      const normalized =
        maxChars > 0 || maxWords > 0
          ? normalizeChipPillar(base, maxChars || 26, maxWords || 3)
          : base;
      if (!normalized) continue;

      const dedupeKey = normalized.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      pillars.push(normalized);
    }
  };

  for (const src of rawSources) {
    if (typeof src === 'string') {
      ingestString(src);
    } else if (Array.isArray(src)) {
      for (const item of src) {
        if (typeof item === 'string') {
          ingestString(item);
        }
      }
    }
  }

  return pillars;
}

type ExpressReferenceArchetype =
  | 'numbered_steps'
  | 'paradox_manifesto'
  | 'contrarian_tutorial'
  | 'experiment_challenge'
  | 'story_confession'
  | 'default';

function detectReferenceStructureArchetype(
  referenceReel?: BriefReferenceReelInput | null
): ExpressReferenceArchetype {
  if (!referenceReel) return 'default';
  const bd =
    referenceReel.aiBreakdown && typeof referenceReel.aiBreakdown === 'object'
      ? (referenceReel.aiBreakdown as Record<string, unknown>)
      : null;
  const hay = [
    referenceReel.title,
    referenceReel.caption,
    bd?.hookFormula,
    bd?.storyStructure,
    bd?.detectedFormat,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase();
  if (!hay) return 'default';
  if (/(paradox|manifesto|unpopular|nobody talks about|hard truth|counterintuitive)/i.test(hay)) {
    return 'paradox_manifesto';
  }
  if (/(mistake|wrong|stop doing|contrarian|don't do|never do|why most)/i.test(hay)) {
    return 'contrarian_tutorial';
  }
  if (/(challenge|experiment|tried for|i tested|days of|for 30 days|for 7 days)/i.test(hay)) {
    return 'experiment_challenge';
  }
  if (/(confession|story|i failed|i quit|what happened when|wish i knew|almost gave up)/i.test(hay)) {
    return 'story_confession';
  }
  if (/(\b\d+\s*(steps|tips|rules|ways|lessons|things|mistakes|hacks)\b|framework|breakdown|listicle|blueprint)/i.test(hay)) {
    return 'numbered_steps';
  }
  return 'default';
}

function clampChipText(text: string, maxChars = 54): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced).trim();
}

export function buildExpressTopicPlaceholderChips(
  creatorDna?: Record<string, unknown> | null,
  referenceReel?: BriefReferenceReelInput | null,
  adaptFormatId?: VideoRadarFormatId | null
): string[] {
  const pillars = extractCreatorNichePillars(creatorDna, {
    maxChars: 24,
    maxWords: 3,
  }).filter((p) => !PLACEHOLDER_CHIP_NICHES.has(p.toLowerCase()));

  if (adaptFormatId && isDeepVisualAdaptFormatId(adaptFormatId)) {
    return buildFormatPlaceholderChips(adaptFormatId, pillars, referenceReel);
  }

  const archetype = detectReferenceStructureArchetype(referenceReel);
  const trArch = (
    arch: string,
    kind: 'generic' | 'pillar',
    idx: number,
    fallback: string,
    pillar?: string
  ) =>
    translateFromActiveLanguage(
      `studio:expressChips.${arch}.${kind}.${idx}`,
      pillar ? { p: pillar } : undefined,
      fallback
    );

  if (pillars.length === 0) {
    switch (archetype) {
      case 'numbered_steps':
        return [
          trArch('numbered_steps', 'generic', 0, '3 steps that actually fix this fast'),
          trArch('numbered_steps', 'generic', 1, '4 rules I follow on every project'),
          trArch('numbered_steps', 'generic', 2, '5 lessons I learned the hard way'),
        ];
      case 'paradox_manifesto':
        return [
          trArch('paradox_manifesto', 'generic', 0, 'Why trying harder is slowing you down'),
          trArch('paradox_manifesto', 'generic', 1, 'The quiet habit beating flashy advice'),
          trArch('paradox_manifesto', 'generic', 2, 'What most pros refuse to admit early'),
        ];
      case 'contrarian_tutorial':
        return [
          trArch('contrarian_tutorial', 'generic', 0, 'Stop doing this one beginner habit'),
          trArch('contrarian_tutorial', 'generic', 1, 'Why popular advice fails in practice'),
          trArch('contrarian_tutorial', 'generic', 2, 'The simple swap that fixed my results'),
        ];
      case 'experiment_challenge':
        return [
          trArch('experiment_challenge', 'generic', 0, 'I tested one new habit for 7 days'),
          trArch('experiment_challenge', 'generic', 1, 'What happened when I cut this out'),
          trArch('experiment_challenge', 'generic', 2, 'My honest 30-day experiment results'),
        ];
      case 'story_confession':
        return [
          trArch('story_confession', 'generic', 0, 'The mistake that almost made me quit'),
          trArch('story_confession', 'generic', 1, 'What I wish I knew on day one'),
          trArch('story_confession', 'generic', 2, 'The moment my whole approach changed'),
        ];
      default:
        return [
          trArch('default', 'generic', 0, '1 beginner mistake I wish I knew sooner'),
          trArch('default', 'generic', 1, 'My 3-step workflow breakdown'),
          trArch('default', 'generic', 2, 'The honest truth I learned the hard way'),
        ];
    }
  }

  const localizedPillars = pillars.map((p) => translateNicheFromActiveLanguage(p));
  const p1 = localizedPillars[0];
  const p2 = localizedPillars[1 % localizedPillars.length];
  const p3 = localizedPillars[2 % localizedPillars.length];

  let templates: [string, string, string];
  switch (archetype) {
    case 'numbered_steps':
      templates = [
        trArch('numbered_steps', 'pillar', 0, `3 ${p1} steps I use every time`, p1),
        trArch('numbered_steps', 'pillar', 1, `My 4-step ${p2} framework`, p2),
        trArch('numbered_steps', 'pillar', 2, `3 ${p3} rules I never break`, p3),
      ];
      break;
    case 'paradox_manifesto':
      templates = [
        trArch('paradox_manifesto', 'pillar', 0, `Why less effort wins in ${p1}`, p1),
        trArch('paradox_manifesto', 'pillar', 1, `The quiet truth about ${p2}`, p2),
        trArch('paradox_manifesto', 'pillar', 2, `Why I quit rushing ${p3}`, p3),
      ];
      break;
    case 'contrarian_tutorial':
      templates = [
        trArch('contrarian_tutorial', 'pillar', 0, `Stop this ${p1} mistake today`, p1),
        trArch('contrarian_tutorial', 'pillar', 1, `Why common ${p2} advice fails`, p2),
        trArch('contrarian_tutorial', 'pillar', 2, `The ${p3} swap that worked fast`, p3),
      ];
      break;
    case 'experiment_challenge':
      templates = [
        trArch('experiment_challenge', 'pillar', 0, `I tested ${p1} for 7 straight days`, p1),
        trArch('experiment_challenge', 'pillar', 1, `30 days of changing my ${p2}`, p2),
        trArch('experiment_challenge', 'pillar', 2, `What happened when I tracked ${p3}`, p3),
      ];
      break;
    case 'story_confession':
      templates = [
        trArch('story_confession', 'pillar', 0, `My biggest ${p1} mistake early on`, p1),
        trArch('story_confession', 'pillar', 1, `What I got wrong about ${p2}`, p2),
        trArch('story_confession', 'pillar', 2, `Why I almost quit ${p3}`, p3),
      ];
      break;
    default:
      templates = [
        trArch('default', 'pillar', 0, `1 ${p1} mistake to stop making`, p1),
        trArch('default', 'pillar', 1, `My 3-step ${p2} breakdown`, p2),
        trArch('default', 'pillar', 2, `The honest truth about ${p3}`, p3),
      ];
      break;
  }

  return templates.map((t) => clampChipText(t, 64));
}

export function buildExpressAdaptRequestPayload(params: {
  profileId?: string;
  referenceReel?: BriefReferenceReelInput | null;
  topic: string;
  optionalProof?: string;
  keyPoints?: string[];
  durationSelection: 'match_reel' | BriefDurationSec;
  inheritedDurationSec: number;
  durationSource: ExpressInheritedDurationSource;
  deliveryFormat: string;
  videoGoal: string;
  creatorDna?: Record<string, unknown> | null;
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs;
}): Record<string, unknown> {
  const shortcode =
    params.referenceReel?.shortcode || params.referenceReel?.id || undefined;
  const cleanProof = String(params.optionalProof || '').trim();
  const cleanKeyPoints = Array.isArray(params.keyPoints)
    ? params.keyPoints
        .map((p) => String(p || '').trim().slice(0, 220))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const cleanDna =
    params.creatorDna && typeof params.creatorDna === 'object' ? params.creatorDna : {};

  let resolvedTargetDurationSec: number | undefined;
  if (params.durationSelection === 'match_reel') {
    if (params.durationSource !== 'default' && params.inheritedDurationSec > 0) {
      resolvedTargetDurationSec = params.inheritedDurationSec;
    }
  } else {
    resolvedTargetDurationSec = params.durationSelection;
  }

  const rawGoal = params.videoGoal.trim();
  const resolvedVideoGoal =
    !rawGoal || rawGoal.toLowerCase() === 'match reel cta'
      ? 'match_reference_cta'
      : rawGoal;

  const resolvedProfile = params.adaptFormatId
    ? getFormatAdaptProfile(params.adaptFormatId)
    : null;
  const fallbackDelivery = resolvedProfile
    ? resolvedProfile.deliveryPresets[0] || 'Talking Head + B-Roll'
    : 'Talking Head + B-Roll';

  const cleanFormatInputs: ExpressFormatInputs | undefined =
    params.formatInputs && typeof params.formatInputs === 'object'
      ? {
          ...(params.formatInputs.sceneSubjectLocation?.trim()
            ? { sceneSubjectLocation: params.formatInputs.sceneSubjectLocation.trim() }
            : {}),
          ...(params.formatInputs.moodOrStoryBeat?.trim()
            ? { moodOrStoryBeat: params.formatInputs.moodOrStoryBeat.trim() }
            : {}),
          ...(params.formatInputs.primaryInput?.trim()
            ? { primaryInput: params.formatInputs.primaryInput.trim() }
            : {}),
          ...(params.formatInputs.secondaryInput?.trim()
            ? { secondaryInput: params.formatInputs.secondaryInput.trim() }
            : {}),
          ...(params.formatInputs.audioMode ? { audioMode: params.formatInputs.audioMode } : {}),
          ...(params.formatInputs.voTone ? { voTone: params.formatInputs.voTone } : {}),
          ...(params.formatInputs.revealMode ? { revealMode: params.formatInputs.revealMode } : {}),
          ...(params.formatInputs.povStyle ? { povStyle: params.formatInputs.povStyle } : {}),
          ...(params.formatInputs.storyMode ? { storyMode: params.formatInputs.storyMode } : {}),
          ...(params.formatInputs.tutorialMode
            ? { tutorialMode: params.formatInputs.tutorialMode }
            : {}),
          ...(params.formatInputs.listMode ? { listMode: params.formatInputs.listMode } : {}),
          ...(params.formatInputs.comparisonMode
            ? { comparisonMode: params.formatInputs.comparisonMode }
            : {}),
          ...(params.formatInputs.interviewMode
            ? { interviewMode: params.formatInputs.interviewMode }
            : {}),
          ...(params.formatInputs.skitMode ? { skitMode: params.formatInputs.skitMode } : {}),
        }
      : undefined;

  return {
    mode: 'express',
    profileId: params.profileId || 'default',
    ...(shortcode ? { referenceReelId: shortcode, shortcode } : {}),
    ...(params.referenceReel ? { referenceReel: params.referenceReel } : {}),
    topic: params.topic.trim(),
    ...(cleanProof ? { optionalProof: cleanProof } : {}),
    ...(cleanKeyPoints.length > 0 ? { keyPoints: cleanKeyPoints } : {}),
    ...(resolvedTargetDurationSec !== undefined
      ? { targetDurationSec: resolvedTargetDurationSec }
      : {}),
    deliveryFormat: params.deliveryFormat.trim() || fallbackDelivery,
    videoGoal: resolvedVideoGoal,
    ...(params.adaptFormatId ? { adaptFormatId: params.adaptFormatId } : {}),
    ...(cleanFormatInputs && Object.keys(cleanFormatInputs).length > 0
      ? { formatInputs: cleanFormatInputs }
      : {}),
    ...(Object.keys(cleanDna).length > 0 ? { creatorDna: cleanDna } : {}),
  };
}

