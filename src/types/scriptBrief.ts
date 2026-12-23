import type {
  ReelDeepAnalysisJson,
  VaultAnalysisStatus,
  VaultDnaAdaptPrepJson,
  VideoRadarFormatId,
  VideoRadarFormatSource,
  VideoRadarStoredFormat,
} from './reelsFeed.ts';

export type CinematicAudioMode = 'music_sfx' | 'minimal_text' | 'short_vo';
export type VoiceoverToneMode = 'raw_reflection' | 'tactical_essay' | 'story_narration';
export type BeforeAfterRevealMode = 'visual_reveal' | 'narrated_vo' | 'split_comparison';
export type PovStyleMode = 'asmr_text' | 'candid_vo' | 'pov_action';
export type StorytellingMode = 'narrated_minidoc' | 'direct_storytime' | 'case_study';
export type TutorialMode = 'step_by_step_vo' | 'camera_demo' | 'silent_text_demo';
export type ListicleMode = 'rapid_spoken_broll' | 'punchy_camera_list' | 'text_over_visuals';
export type ComparisonMode = 'side_by_side_vs' | 'green_screen_reaction' | 'silent_visual_vs';
export type InterviewMode = 'street_rapid_fire' | 'two_person_convo' | 'podcast_clip';
export type SkitMode = 'solo_two_roles' | 'pov_character_rant' | 'duo_dialogue';
export type ExpressFormatModeValue =
  | CinematicAudioMode
  | VoiceoverToneMode
  | BeforeAfterRevealMode
  | PovStyleMode
  | StorytellingMode
  | TutorialMode
  | ListicleMode
  | ComparisonMode
  | InterviewMode
  | SkitMode;

export interface ExpressFormatInputs {
  sceneSubjectLocation?: string;
  moodOrStoryBeat?: string;
  audioMode?: CinematicAudioMode;
  voTone?: VoiceoverToneMode;
  revealMode?: BeforeAfterRevealMode;
  povStyle?: PovStyleMode;
  storyMode?: StorytellingMode;
  tutorialMode?: TutorialMode;
  listMode?: ListicleMode;
  comparisonMode?: ComparisonMode;
  interviewMode?: InterviewMode;
  skitMode?: SkitMode;
  primaryInput?: string;
  secondaryInput?: string;
}

export type ScriptBriefMode = 'adapt_reference' | 'from_scratch';

export type GenerateScriptRequestMode = ScriptBriefMode | 'express';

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

export type DifficultyLevelKey = 'beginner' | 'intermediate' | 'advanced';

export interface BriefSparksRequest {
  profileId?: string;
  idea: string;
  targetLength?: BriefDurationSec;
  deliveryFormat?: string;
  videoGoal?: string;
  angleKey?: StoryAngleKey;
  excludeSuggestions?: string[];
  creatorDna?: Record<string, unknown> | null;
  structureContract?: StructureContract | null;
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
  breakdownCreditEligible?: boolean;
  videoFormat?: VideoRadarStoredFormat | null;
  formatSource?: VideoRadarFormatSource | null;
  audioTitle?: string | null;
  audioIsOriginal?: boolean | null;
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

export type StructureContractSourceType =
  | 'blueprint'
  | 'vault_reel'
  | 'custom_reference';

export interface StructureContractSlot {
  slotId: string;
  label: string;
  question: string;
  placeholder: string;
  powersBeats: number[];
  isHookSlot: boolean;
  required: boolean;
  structuralRule: string;
}

export interface StructureBeatPlanItem {
  index: number;
  label: string;
  timeRange: string;
  structuralJob: string;
  transitionToNext: string;
  targetWordShare: number;
  forbiddenDrift: string;
}

export interface StructureContract {
  contractId: string;
  sourceType: StructureContractSourceType;
  structureName: string;
  structureArchetype: string;
  premiseRule: string;
  premisePromptQuestion: string;
  premisePlaceholder: string;
  beat1HookRule: string;
  requiredSlots: StructureContractSlot[];
  beatPlan: StructureBeatPlanItem[];
}

export interface ScriptCriticViolation {
  beatIndex: number;
  code: string;
  severity?: 'high' | 'medium' | 'low';
  issue: string;
  concreteFix: string;
}

export interface ScriptCriticBreakdown {
  beat1HookFidelity: number;
  beatJobAlignment: number;
  transitionContinuity: number;
  voiceAndAntiCliche: number;
  runtimeWordBudget: number;
}

export interface ScriptVisualCriticBreakdown {
  openingVisualHook: number;
  shotVarietyAndRhythm: number;
  dnaGearAndShootability: number;
  transitionAndAudioSync: number;
  lightingAndMoodCoherence: number;
}

export interface ScriptQualityAudit {
  initialScore: number;
  finalScore: number;
  revised: boolean;
  fixedViolations: string[];
  checkedAt: string;
  breakdown?: ScriptCriticBreakdown;
  visualBreakdown?: ScriptVisualCriticBreakdown;
  formatRubricBreakdown?: Record<string, number>;
  remainingViolations?: string[];
}

export interface InitialAiBeatSnapshot {
  index: number;
  label: string;
  spokenScript: string;
}

export interface CompileStructureRequest {
  profileId?: string;
  sourceType: StructureContractSourceType;
  blueprintId?: string;
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  customStructureText?: string;
  creatorDna?: Record<string, unknown> | null;
}

export interface CompileStructureResponse {
  ok: boolean;
  structureContract: StructureContract;
  cached?: boolean;
  usedFallback?: boolean;
  latencyMs?: number;
}

export interface SlotSuggestionsRequest {
  profileId?: string;
  idea: string;
  structureContract: StructureContract;
  targetLength?: BriefDurationSec;
  deliveryFormat?: string;
  videoGoal?: string;
  excludeBySlot?: Record<string, string[]>;
  creatorDna?: Record<string, unknown> | null;
}

export interface SlotSuggestionsResponse {
  ok: boolean;
  slotSuggestions: Record<string, string[]>;
  usedFallback?: boolean;
  latencyMs?: number;
}

export interface BriefQuestionsResponse {
  ok: boolean;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  structureContract?: StructureContract | null;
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
  structureContract?: StructureContract | null;
  structureArchetype?: string;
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
  difficultyLevel?: DifficultyLevelKey;
  mustIncludeLine?: string;
  keyPoints?: string[];
  selectedConcept?: BriefScriptConcept | null;
  conceptRefinementNote?: string;
  adaptFormatId?: VideoRadarFormatId;
  formatInputs?: ExpressFormatInputs;
  generatedAt: string;
}

export interface BriefScriptConcept {
  id: string;
  angleTag: string;
  title: string;
  premise: string;
  openingHook: string;
  beatOutline: string[];
  whyItWorks: string;
  visualHookIdea?: string;
}

export interface GenerateBriefConceptsResponse {
  ok: boolean;
  concepts: BriefScriptConcept[];
  error?: string;
  abortSource?: string;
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

export interface ExpressAdaptRequest {
  mode: 'express';
  profileId?: string;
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
}

export interface GenerateScriptFromBriefResponse {
  ok: boolean;
  script?: unknown;
  validationPassed?: boolean;
  analysisDepth?: ReferenceAnalysisDepth;
  effectiveDurationSec?: number;
  error?: string;
  refunded?: boolean;
  refundNotice?: string;
  abortSource?: string;
  violations?: string[];
}
