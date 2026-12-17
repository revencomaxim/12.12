import type {
  ReelDeepAnalysisJson,
  VaultAnalysisStatus,
  VaultDnaAdaptPrepJson,
} from './reelsFeed.ts';

export type ScriptBriefMode = 'adapt_reference' | 'from_scratch';

export type BriefDurationSec = 20 | 35 | 45 | 60 | 90;

export type BriefQuestionSelectionMode = 'text_with_chips' | 'single';

export type ReferenceAnalysisDepth =
  | 'full_multimodal'
  | 'transcript_only'
  | 'metadata_only';

export type HookSelectionMode = 'hook_bank' | 'custom' | 'reference_default';

export type StoryAngleKey =
  | 'turning_point'
  | 'visual_proof'
  | 'friction_mistake'
  | 'debatable_take';

export type EndingStyleKey =
  | 'clean_cut'
  | 'comment_debate'
  | 'dm_keyword'
  | 'loop_to_hook'
  | 'soft_follow';

export type DeliveryToneKey =
  | 'raw_unfiltered'
  | 'cinematic_calm'
  | 'sharp_contrarian'
  | 'tactical_fast';

export type FootageRealityKey =
  | 'shooting_fresh'
  | 'existing_broll'
  | 'screen_timeline'
  | 'image_notes';

export interface BriefSparksRequest {
  profileId?: string;
  idea: string;
  targetLength?: BriefDurationSec;
  deliveryFormat?: string;
  videoGoal?: string;
  angleKey?: StoryAngleKey;
  excludeSuggestions?: string[];
  creatorDna?: Record<string, unknown> | null;
}

export interface BriefSparksResponse {
  ok: boolean;
  hooks: string[];
  angleSuggestions: string[];
  angleKey: StoryAngleKey;
  usedFallback?: boolean;
  latencyMs?: number;
}

export interface BriefReferenceReelInput {
  id?: string;
  shortcode?: string;
  creatorHandle?: string;
  title?: string;
  caption?: string;
  transcript?: string;
  views?: number;
  likes?: number;
  comments?: number;
  engagementRate?: number;
  outlierMultiplier?: number;
  durationSec?: number;
  url?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  aiBreakdown?: unknown;
  analysisStatus?: VaultAnalysisStatus | null;
  vaultCategory?: string | null;
  vaultTags?: string[] | null;
  dnaFingerprint?: string | null;
  dnaAdaptPrep?: VaultDnaAdaptPrepJson | null;
  deepAnalysis?: ReelDeepAnalysisJson | null;
}

export interface ReferenceHookBlueprint {
  openingLine: string;
  visualHook: string;
  mechanicType: string;
  firstThreeSecondsAction: string;
  whyItStopsScroll: string;
}

export interface ReferenceBeatSkeletonItem {
  index: number;
  label: string;
  purpose: string;
  durationRatio: number;
  wordRatio: number;
  emotionalShift: string;
  requiredCreatorSlot?: string;
}

export interface ReferenceStorytellingBlueprint {
  techniques: string[];
  openLoops: string[];
  patternInterrupts: string[];
  pacingRhythm: string;
  tonalRegister: string;
}

export interface ReferenceVisualGrammarBlueprint {
  framingAndBalance: string;
  cutRhythm: string;
  onScreenTextUsage: string;
  lightingAndEnvironment: string;
  audioSfxMusicCues: string;
}

export interface ReferenceCtaBlueprint {
  type: string;
  wordingPattern: string;
}

export interface BriefReferenceBlueprint {
  // Compact summary fields (kept for backward compatibility & summary strip)
  whyItWorked: string;
  hookMechanic: string;
  beatRhythm: string[];
  recommendedDurationSec: BriefDurationSec;
  analysisDepth: ReferenceAnalysisDepth;
  // Deep structured blueprint fields
  spokenTranscript: string;
  hook: ReferenceHookBlueprint;
  beatSkeleton: ReferenceBeatSkeletonItem[];
  storytellingAndRetention: ReferenceStorytellingBlueprint;
  visualGrammar: ReferenceVisualGrammarBlueprint;
  cta: ReferenceCtaBlueprint;
}

export type ReferenceVideoBlueprint = BriefReferenceBlueprint;

export interface BriefInterviewQuestion {
  id: string;
  label: string;
  prompt: string;
  helperText?: string;
  required: boolean;
  selectionMode: BriefQuestionSelectionMode;
  quickOptions: string[];
  placeholder?: string;
}

export interface BriefDynamicQuestion {
  id: string;
  label: string;
  question: string;
  whyNeeded: string;
  targetBeatIndex: number;
  targetBeatLabel: string;
  quickOptions: string[];
  placeholder?: string;
}

export interface SelectedHookBankItem {
  id?: string;
  title?: string;
  text: string;
  category?: string;
  psychologyTag?: string;
}

export interface BriefDnaSnapshot {
  primaryNiche: string;
  secondaryNiches?: string[];
  voiceSummary: string;
  gearSummary: string;
  language: string;
  activeRulesCount: number;
  tabooWordsCount?: number;
}

export interface BriefQuestionsResponse {
  ok: boolean;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  questions: BriefInterviewQuestion[];
  additionalQuestions?: BriefDynamicQuestion[];
  dynamicQuestions?: BriefDynamicQuestion[];
  dnaSnapshot: BriefDnaSnapshot;
  fallbackUsed?: boolean;
}

export interface BlueprintPromptBeat {
  index: number;
  label: string;
  timeRange: string;
  durationPct: number;
  purpose: string;
  visualDirection: string;
  audioCue: string;
}

export interface BlueprintPromptStructure {
  blueprintId: string;
  name: string;
  idealFormat: string;
  durationSec: BriefDurationSec;
  retentionHookMechanic: string;
  whyItWorks: string;
  beats: BlueprintPromptBeat[];
}

export interface BlueprintDnaPreviewBeat {
  index: number;
  label: string;
  spokenLine: string;
  visualShot: string;
}

export interface BlueprintDnaPreviewResponse {
  ok: boolean;
  blueprintId: string;
  topicExample: string;
  whyItFitsYourDna: string;
  ideaSparks: string[];
  hookSparks: string[];
  adaptedBeats: BlueprintDnaPreviewBeat[];
  cached?: boolean;
  usedFallback?: boolean;
  latencyMs?: number;
}

export interface BlueprintReferenceClipExample {
  shortcode: string;
  handle: string;
  title: string;
  captionSnippet: string;
  views: number;
  outlierScore: number | null;
  videoFormat: string | null;
  durationSec: number | null;
  thumbUrl: string;
  videoUrl: string;
  permalink: string;
}

export interface BlueprintExamplesResponse {
  ok: boolean;
  blueprintId: string;
  clips: BlueprintReferenceClipExample[];
  hasClips: boolean;
}

export interface ScriptCreativeBrief {
  mode: ScriptBriefMode;
  referenceReel?: {
    id?: string;
    shortcode?: string;
    creatorHandle?: string;
    views?: number;
    outlierMultiplier?: number;
    url?: string;
    videoUrl?: string;
    thumbnailUrl?: string;
  } | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  blueprintId?: string;
  blueprintName?: string;
  blueprintStructure?: BlueprintPromptStructure | null;
  preloadedIdeaSparks?: string[];
  preloadedHookSparks?: string[];
  whyItFitsYourDna?: string | null;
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
  generatedAt: string;
}

export interface CompactHookBankCandidate {
  id: string;
  text: string;
  category?: string;
  psychologyTag?: string;
  isCustom?: boolean;
  isSaved?: boolean;
}

export interface RankedHookBankMatch {
  hookId: string;
  reason: string;
  fitScore?: number;
}

export interface HookBankReferenceSummary {
  creatorHandle?: string;
  title?: string;
  caption?: string;
  hookMechanic?: string;
  whyItWorked?: string;
  beatRhythm?: string[];
}

export interface RankHookBankRequest {
  profileId?: string;
  mode?: ScriptBriefMode;
  subject?: string;
  videoGoal?: string;
  personalProof?: string;
  currentHookDraft?: string;
  shootStyle?: string;
  referenceSummary?: HookBankReferenceSummary | null;
  creatorDna?: Record<string, unknown> | null;
  hooks: CompactHookBankCandidate[];
  maxResults?: number;
}

export interface RankHookBankResponse {
  ok: boolean;
  matches: RankedHookBankMatch[];
  usedFallback: boolean;
  hasSubjectContext: boolean;
  evaluatedCount: number;
  promptCandidateCount?: number;
  notice?: string;
  warning?: string;
  fallbackReason?: string;
}
