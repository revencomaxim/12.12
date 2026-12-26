import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatCompactNumber } from '../i18n/formatters';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  Info,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  aiFetch,
  getActiveAuthToken,
  getActiveCreatorAIContext,
  getActiveCreatorMemory,
  getActiveVoiceDna,
} from '../utils/aiClientUtils';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { syncCreditsFromResponse } from '../utils/billingEvents';
import {
  clearBriefDraftFromSession,
  loadBriefDraftFromSession,
  saveBriefDraftToSession,
} from '../utils/qaWave3Helpers';
import { BriefHookBankPickerModal } from './BriefHookBankPickerModal';
import {
  ScriptBriefCopilotPanel,
  type BriefCopilotContextUsed,
  type BriefCopilotIdeaOption,
  type BriefCopilotMessage,
  type BriefCopilotPatch,
} from './ScriptBriefCopilotPanel';
import {
  applyBriefCopilotPatchToModalState,
  findLatestCopilotHydratablePatch,
  hasBriefUpdateClaimText,
  looksLikeRawJsonLeak,
  mergeCopilotKeyPoints,
  normalizeCopilotAudioStyle,
  normalizeCopilotTutorialMode,
  normalizeExpressModeAndDeliveryState,
  parseBriefCopilotResponse,
  resolveUnifiedBriefDnaContext,
  sanitizeCopilotIdeaOptions,
  sanitizeCopilotKeyPoints,
  sanitizeCopilotSuggestedPatch,
  stripFalseBriefUpdateClaimText,
  type BriefCopilotCurrentBriefSnapshot,
} from '../utils/briefCopilotUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { GenerationStepProgress } from './GenerationStepProgress';
import type {
  BeforeAfterRevealMode,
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
  ComparisonMode,
  CompileStructureResponse,
  DeliveryToneKey,
  DifficultyLevelKey,
  EndingStyleKey,
  ExpressFormatInputs,
  FootageRealityKey,
  GenerateBriefConceptsResponse,
  HookSelectionMode,
  InterviewMode,
  ListicleMode,
  PovStyleMode,
  ReferenceAnalysisDepth,
  ScriptBriefMode,
  SelectedHookBankItem,
  SkitMode,
  SlotSuggestionsResponse,
  StoryAngleKey,
  StorytellingMode,
  StructureContract,
  StructureContractSlot,
  TutorialMode,
  VoiceoverToneMode,
} from '../types/scriptBrief';
import type { GenerationFlowKind } from '../utils/generationStepsModel';
import {
  ALL_ADAPT_FORMAT_IDS,
  getAdaptFormatBadgeLabel,
  getCinematicAudioModeLabel,
  getFormatAdaptProfile,
  getLocalizedFormatAdaptProfile,
  getFormatModeOptionLabel,
  isDeepVisualAdaptFormatId,
  localizeFormatDeliveryPreset,
  resolveReelAdaptFormatId,
} from '../utils/formatAdaptRegistry';
import type { VideoRadarFormatId } from '../utils/videoRadarFormats';
import {
  BRIEF_DURATION_OPTIONS,
  BRIEF_QUESTIONS_TIMEOUT_MS,
  BRIEF_SPARKS_CLIENT_TIMEOUT_MS,
  DELIVERY_TONE_OPTIONS,
  ENDING_STYLE_OPTIONS,
  EXPRESS_GOAL_PRESETS,
  FOOTAGE_REALITY_OPTIONS,
  SCRIPT_GENERATE_CLIENT_TIMEOUT_MS,
  STORY_ANGLE_MAP,
  STORY_ANGLE_OPTIONS,
  type AdaptModalViewMode,
  type BriefModalTabId,
  type ScriptGenerationAbortSource,
  buildBriefCreatorDnaPayload,
  buildDefaultBriefQuestions,
  buildExpressAdaptRequestPayload,
  buildExpressReferenceSummary,
  buildExpressTopicPlaceholderChips,
  localizeBriefOptionLabel,
  classifyScriptGenerationError,
  computeBriefTabStatus,
  deriveHookSelectionMode,
  evaluateBriefGenerationReadiness,
  extractCreatorNichePillars,
  isCustomBriefOptionValue,
  readSlotAnswerFromState,
  resolveDefaultAdaptViewMode,
  resolveDefaultStoryAngleKey,
  resolveInitialBriefState,
  shouldAutoFetchBriefQuestionsOnOpen,
  shouldShowLegacyReferenceBeatContext,
  sliceProgressiveOptions,
  snapBriefDurationSec,
  suggestDefaultEndingStyle,
  toggleChipAnswerValue,
} from '../utils/scriptBriefModalUtils';
import { compileProvenBlueprintByIdContract } from '../utils/provenStructureContract';
import {
  DEFAULT_DIFFICULTY_LEVEL,
  DIFFICULTY_LEVEL_OPTIONS,
  getDifficultyLevelOption,
  resolveDifficultyLevelKey,
} from '../utils/scriptDifficultyModel';
import {
  buildAvoidRecentAngles,
  recordShownSparkAngles,
} from '../utils/sparkHistoryUtils';
import {
  buildInstantHydratedBriefFromVaultPrep,
  computeCreatorDnaFingerprint,
  normalizeVaultAnalysisStatus,
} from '../utils/vaultAnalysisUtils';
import type {
  ReelDeepAnalysisJson,
  VaultDnaAdaptPrepJson,
} from '../types/reelsFeed';

export interface ScriptBriefInterviewModalProps {
  isOpen: boolean;
  mode: ScriptBriefMode;
  profileId: string;
  userId?: string;
  creatorDna?: Record<string, unknown> | null;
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
    keyPoints?: string[];
  } | null;
  onClose: () => void;
  onScriptGenerated: (script: unknown) => void | Promise<void>;
}

const DEFAULT_DELIVERY_PRESETS = [
  'Talking Head + B-Roll',
  'Voiceover + B-Roll',
  'POV / Walk & Talk',
  'Raw 1-Take to Camera',
];

const DEFAULT_GOAL_PRESETS = [
  'Attract / Reach',
  'Nurture / Build Trust',
  'Position / Show Expertise',
  'Spark Discussion',
];

function formatViewsLabel(
  views?: number,
  outlierMultiplier?: number,
  lang: string = 'en',
  t?: (key: string, params?: Record<string, string | number>, fallback?: string) => string
): string {
  const parts: string[] = [];
  if (typeof views === 'number' && Number.isFinite(views) && views > 0) {
    const formatted = formatCompactNumber(views, lang);
    parts.push(t ? t('studio:common.viewsCount', { count: formatted }) : `${formatted} views`);
  }
  if (
    typeof outlierMultiplier === 'number' &&
    Number.isFinite(outlierMultiplier) &&
    outlierMultiplier > 1
  ) {
    const mult = outlierMultiplier.toFixed(1).replace(/\.0$/, '');
    parts.push(t ? t('studio:common.outlierBadge', { multiplier: mult }) : `${mult}x outlier`);
  }
  return parts.join(' · ');
}

function formatAnalysisDepthBadge(depth?: ReferenceAnalysisDepth | string): string {
  if (depth === 'full_multimodal' || depth === 'full_dissection') {
    return 'Full Multimodal Analysis';
  }
  if (depth === 'transcript_only') {
    return 'Transcript Analysis';
  }
  return 'Caption & Metrics';
}

function collectSparkOptionsFromQuestions(questions: BriefInterviewQuestion[]): string[] {
  const collected: string[] = [];
  for (const q of questions) {
    if (q.id === 'subject' || q.id === 'hook_angle') {
      for (const opt of q.quickOptions || []) {
        if (opt && opt.trim()) collected.push(opt.trim());
      }
    }
  }
  return collected;
}

function preventEnterSubmit(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
  }
}

function appendDictatedTranscript(existingValue: string, spokenText: string): string {
  const cleanSpoken = spokenText.trim();
  if (!cleanSpoken) return existingValue;
  const cleanExisting = existingValue.trimEnd();
  if (!cleanExisting) return cleanSpoken;
  return `${cleanExisting} ${cleanSpoken}`;
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 767 : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(window.innerWidth <= 767 || mq.matches);
    sync();
    window.addEventListener('resize', sync);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => {
        window.removeEventListener('resize', sync);
        mq.removeEventListener('change', sync);
      };
    }
    mq.addListener(sync);
    return () => {
      window.removeEventListener('resize', sync);
      mq.removeListener(sync);
    };
  }, []);
  return isMobile;
}

export const ScriptBriefInterviewModal: React.FC<ScriptBriefInterviewModalProps> = ({
  isOpen,
  mode,
  profileId,
  userId = 'local-user',
  creatorDna = null,
  referenceReel = null,
  initialBrief = null,
  onClose,
  onScriptGenerated,
}) => {
  useRequireNamespace('studio');
  const { t, language } = useLanguage();
  const isMobileViewport = useIsMobileViewport();
  const [adaptViewMode, setAdaptViewMode] = useState<AdaptModalViewMode>(() =>
    resolveDefaultAdaptViewMode({ mode, referenceReel, initialBrief })
  );
  const [expressTopic, setExpressTopic] = useState('');
  const [expressProof, setExpressProof] = useState('');
  const [copilotProofHint, setCopilotProofHint] = useState<string | null>(null);
  const [expressDurationMode, setExpressDurationMode] = useState<'match_reel' | BriefDurationSec>(
    'match_reel'
  );
  const [expressDeliveryFormat, setExpressDeliveryFormat] = useState('Talking Head + B-Roll');
  const [expressVideoGoal, setExpressVideoGoal] = useState<string>('Match Reel CTA');
  const [expressAdaptFormatId, setExpressAdaptFormatId] = useState<VideoRadarFormatId>(() =>
    resolveReelAdaptFormatId(referenceReel)
  );
  const [expressShowFormatPicker, setExpressShowFormatPicker] = useState(false);
  const [expressFormatModeValue, setExpressFormatModeValue] = useState<string>(() => {
    const initialFormat = resolveReelAdaptFormatId(referenceReel);
    return getFormatAdaptProfile(initialFormat).modeSelector?.defaultValue || 'music_sfx';
  });
  const [briefKeyPoints, setBriefKeyPoints] = useState<string[]>(() =>
    sanitizeCopilotKeyPoints(initialBrief?.keyPoints)
  );
  const [showKeyPointsEditor, setShowKeyPointsEditor] = useState<boolean>(
    () => sanitizeCopilotKeyPoints(initialBrief?.keyPoints).length > 0
  );
  const [newKeyPointDraft, setNewKeyPointDraft] = useState('');
  const [expressShowFormula, setExpressShowFormula] = useState(false);
  const [expressShowSettings, setExpressShowSettings] = useState(false);
  const [expressThumbFailed, setExpressThumbFailed] = useState(false);
  const [expressThumbUsedProxy, setExpressThumbUsedProxy] = useState(false);
  const [expressBreakdownCreditEligible, setExpressBreakdownCreditEligible] = useState<boolean>(
    Boolean(referenceReel?.breakdownCreditEligible)
  );
  const [generateRefundNotice, setGenerateRefundNotice] = useState<string | null>(null);
  const advancedBriefHydratedRef = useRef(false);

  // Ask AI Co-Pilot session state (lives in modal state — zero DB schema changes)
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [mobilePanelTab, setMobilePanelTab] = useState<'brief' | 'copilot'>('brief');
  const [copilotMessages, setCopilotMessages] = useState<BriefCopilotMessage[]>([]);
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [copilotContextUsed, setCopilotContextUsed] = useState<BriefCopilotContextUsed | null>(null);
  const [copilotGroundedNiche, setCopilotGroundedNiche] = useState<string | null>(null);
  const [copilotUndoStack, setCopilotUndoStack] = useState<
    Array<{
      messageId: string;
      expressTopic: string;
      expressProof: string;
      expressVideoGoal: string;
      expressDeliveryFormat: string;
      expressDurationMode: 'match_reel' | BriefDurationSec;
      expressFormatModeValue: string;
      briefKeyPoints: string[];
      answers: Record<string, string>;
      angleDrafts: Record<StoryAngleKey, string>;
      storyAngleKey: StoryAngleKey;
      mustIncludeLine: string;
      targetDurationSec: BriefDurationSec;
      shootStyle: string;
    }>
  >([]);
  const [copilotAppliedToast, setCopilotAppliedToast] = useState<{
    text: string;
    messageId: string;
  } | null>(null);
  const [highlightedCopilotFields, setHighlightedCopilotFields] = useState<Record<string, boolean>>(
    {}
  );
  const [expressValidationHint, setExpressValidationHint] = useState<string | null>(null);
  const expressTopicInputRef = useRef<HTMLTextAreaElement | null>(null);
  const copilotAbortRef = useRef<AbortController | null>(null);
  const copilotLastSentRef = useRef<string>('');
  const copilotHighlightTimerRef = useRef<number | null>(null);
  const copilotToastTimerRef = useRef<number | null>(null);

  const [questions, setQuestions] = useState<BriefInterviewQuestion[]>(() =>
    buildDefaultBriefQuestions(mode, referenceReel)
  );
  const [dynamicQuestions, setDynamicQuestions] = useState<BriefDynamicQuestion[]>(
    () =>
      (initialBrief?.additionalQuestions ?? initialBrief?.dynamicQuestions)?.slice(0, 3) ?? []
  );
  const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, string>>(
    () => initialBrief?.dynamicAnswers ?? {}
  );
  const [referenceBlueprint, setReferenceBlueprint] = useState<BriefReferenceBlueprint | null>(
    initialBrief?.referenceBlueprint ?? null
  );
  const [showBlueprintInspector, setShowBlueprintInspector] = useState(false);

  const [activeTab, setActiveTab] = useState<BriefModalTabId>('idea');
  const [showDnaPopover, setShowDnaPopover] = useState(false);
  const [expandedSparkGroups, setExpandedSparkGroups] = useState<Record<string, boolean>>({});
  const [expandedWhyIds, setExpandedWhyIds] = useState<Record<string, boolean>>({});
  const [showCustomShootInput, setShowCustomShootInput] = useState(false);
  const [showCustomGoalInput, setShowCustomGoalInput] = useState(false);

  const [dnaSnapshot, setDnaSnapshot] = useState<BriefDnaSnapshot | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hookSelectionMode, setHookSelectionMode] =
    useState<HookSelectionMode>('reference_default');
  const [selectedHookBankItem, setSelectedHookBankItem] =
    useState<SelectedHookBankItem | null>(null);
  const [hookBankOpen, setHookBankOpen] = useState(false);

  const [targetDurationSec, setTargetDurationSec] = useState<BriefDurationSec>(35);
  const [shootStyle, setShootStyle] = useState<string>('Talking Head + B-Roll');

  // Tab 2: Adaptive + swappable Story Engine state & per-angle draft preservation
  const [storyAngleKey, setStoryAngleKey] = useState<StoryAngleKey>('visual_proof');
  const [angleDrafts, setAngleDrafts] = useState<Record<StoryAngleKey, string>>({
    turning_point: '',
    visual_proof: '',
    friction_mistake: '',
    debatable_take: '',
  });
  const [swapAngleMenuOpen, setSwapAngleMenuOpen] = useState(false);

  // Tab 2: Idea-locked sparks state (strictly isolated from script generation state)
  const [ideaLockedHooks, setIdeaLockedHooks] = useState<string[]>([]);
  const [ideaLockedAngleSuggestions, setIdeaLockedAngleSuggestions] = useState<string[]>([]);
  const [isLoadingTab2Sparks, setIsLoadingTab2Sparks] = useState(false);
  const [isRefreshingTab2Sparks, setIsRefreshingTab2Sparks] = useState(false);
  const [tab2SparksError, setTab2SparksError] = useState<string | null>(null);

  // Tab 3: Polish & Footage optional selectors + 1-line must-include
  const [endingStyle, setEndingStyle] = useState<EndingStyleKey | undefined>(undefined);
  const [deliveryTone, setDeliveryTone] = useState<DeliveryToneKey | undefined>(undefined);
  const [footageReality, setFootageReality] = useState<FootageRealityKey | undefined>(undefined);
  const [difficultyLevel, setDifficultyLevel] = useState<DifficultyLevelKey>(
    () => resolveDifficultyLevelKey(initialBrief?.difficultyLevel)
  );
  const [mustIncludeLine, setMustIncludeLine] = useState<string>('');

  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isRefreshingQuestions, setIsRefreshingQuestions] = useState(false);
  const [questionsError, setQuestionsError] = useState<{
    message: string;
    wasRefresh: boolean;
  } | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateStageIndex, setGenerateStageIndex] = useState<0 | 1>(0);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [modalStage, setModalStage] = useState<'brief' | 'concepts'>('brief');
  const [scriptConcepts, setScriptConcepts] = useState<BriefScriptConcept[]>([]);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [conceptRefinementNote, setConceptRefinementNote] = useState<string>('');
  const [isGeneratingConcepts, setIsGeneratingConcepts] = useState(false);
  const [conceptsError, setConceptsError] = useState<string | null>(null);
  const [conceptsRefundNotice, setConceptsRefundNotice] = useState<string | null>(null);
  const [vaultWhyItFits, setVaultWhyItFits] = useState<string | null>(null);
  const [isVaultInstantHydrated, setIsVaultInstantHydrated] = useState(false);
  const [isVaultDnaStale, setIsVaultDnaStale] = useState(false);
  const [isRefreshingVaultDna, setIsRefreshingVaultDna] = useState(false);
  const [isAwaitingVaultBackground, setIsAwaitingVaultBackground] = useState(false);
  const [activeBlueprintId, setActiveBlueprintId] = useState<string | undefined>(undefined);
  const [activeBlueprintName, setActiveBlueprintName] = useState<string | undefined>(undefined);
  const [activeBlueprintStructure, setActiveBlueprintStructure] =
    useState<BlueprintPromptStructure | null>(null);
  const [preloadedHookSparks, setPreloadedHookSparks] = useState<string[]>([]);
  const [blueprintDnaFitNote, setBlueprintDnaFitNote] = useState<string | null>(null);
  const [showProvenBlueprintBeats, setShowProvenBlueprintBeats] = useState(false);

  // Dynamic Structure Contract + Per-Slot Suggestion state (Prompt A)
  const [structureContract, setStructureContract] = useState<StructureContract | null>(
    () =>
      initialBrief?.structureContract ??
      (initialBrief?.blueprintId
        ? compileProvenBlueprintByIdContract(initialBrief.blueprintId)
        : null)
  );
  const [showCustomStructureCompiler, setShowCustomStructureCompiler] = useState(false);
  const [customStructureInput, setCustomStructureInput] = useState('');
  const [isCompilingStructure, setIsCompilingStructure] = useState(false);
  const [compileStructureError, setCompileStructureError] = useState<string | null>(null);
  const [slotSuggestions, setSlotSuggestions] = useState<Record<string, string[]>>({});
  const [isLoadingSlotSuggestions, setIsLoadingSlotSuggestions] = useState(false);
  const [isRefreshingSlotSuggestions, setIsRefreshingSlotSuggestions] = useState(false);
  const [slotSuggestionsError, setSlotSuggestionsError] = useState<string | null>(null);

  const questionsAbortRef = useRef<AbortController | null>(null);
  const sparksAbortRef = useRef<AbortController | null>(null);
  const structureAbortRef = useRef<AbortController | null>(null);
  const slotSuggestionsAbortRef = useRef<AbortController | null>(null);
  const conceptsAbortRef = useRef<AbortController | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const generateAbortSourceRef = useRef<ScriptGenerationAbortSource | null>(null);
  const isGeneratingConceptsRef = useRef(false);
  const isGeneratingRef = useRef(false);
  const shownConceptTitlesRef = useRef<string[]>([]);
  const durationTouchedRef = useRef(false);
  const angleManuallySwappedRef = useRef(false);
  const sparksCacheRef = useRef<
    Map<string, { hooks: string[]; angleSuggestions: string[]; latencyMs?: number }>
  >(new Map());
  const slotSuggestionsCacheRef = useRef<Map<string, Record<string, string[]>>>(new Map());
  const shownSlotSuggestionsRef = useRef<Record<string, Set<string>>>({});
  const lastSlotSuggestionsKeyRef = useRef('');
  const vaultPrehydratedSparksRef = useRef<{
    ideaSparks: Set<string>;
    hookSparks: string[];
    angleSparks: string[];
    storyAngleKey: StoryAngleKey;
  } | null>(null);
  const lastSparksKeyRef = useRef('');
  const shownTab2SparksRef = useRef<Set<string>>(new Set());
  const activeSessionKeyRef = useRef('');
  const latestOpenParamsRef = useRef({ referenceReel, initialBrief, creatorDna });
  latestOpenParamsRef.current = { referenceReel, initialBrief, creatorDna };
  const latestQuestionsRef = useRef(questions);
  latestQuestionsRef.current = questions;
  const latestBlueprintRef = useRef(referenceBlueprint);
  latestBlueprintRef.current = referenceBlueprint;
  const latestStructureContractRef = useRef(structureContract);
  latestStructureContractRef.current = structureContract;

  const referenceKey =
    referenceReel?.shortcode ||
    referenceReel?.id ||
    referenceReel?.url ||
    initialBrief?.blueprintId ||
    '';
  const initialBriefAnswersKey = useMemo(
    () => JSON.stringify({ answers: initialBrief?.answers || null, blueprintId: initialBrief?.blueprintId || null }),
    [initialBrief?.answers, initialBrief?.blueprintId]
  );

  const resolveLiveCreatorDnaPayload = useCallback(() => {
    return buildBriefCreatorDnaPayload({
      propCreatorDna: latestOpenParamsRef.current.creatorDna,
      aiContext: getActiveCreatorAIContext() as Record<string, unknown> | null,
      voiceDna: getActiveVoiceDna() as Record<string, unknown> | null,
      creatorMemory: getActiveCreatorMemory() as Record<string, unknown> | null,
    });
  }, []);

  const fetchBriefQuestions = useCallback(
    async (
      opts: {
        isRefresh?: boolean;
        refreshSparksOnly?: boolean;
        seedIdeaOverride?: string;
        structureContractOverride?: StructureContract | null;
      } = {}
    ) => {
      const isRefresh = Boolean(opts.isRefresh);
      const refreshSparksOnly = Boolean(opts.refreshSparksOnly);
      if (questionsAbortRef.current) {
        questionsAbortRef.current.abort();
      }
      const controller = new AbortController();
      questionsAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, BRIEF_QUESTIONS_TIMEOUT_MS);

      if (isRefresh) {
        setIsRefreshingQuestions(true);
      } else {
        setIsLoadingQuestions(true);
      }
      setQuestionsError(null);

      const { referenceReel: activeRefReel, initialBrief: activeInitBrief } =
        latestOpenParamsRef.current;

      const currentlyShownSparks = collectSparkOptionsFromQuestions(latestQuestionsRef.current);
      if (isRefresh && currentlyShownSparks.length > 0) {
        recordShownSparkAngles(profileId, currentlyShownSparks);
      }
      const avoidRecentAngles = buildAvoidRecentAngles(
        profileId,
        isRefresh ? currentlyShownSparks : []
      );

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const initialIdea =
          typeof opts.seedIdeaOverride === 'string' && opts.seedIdeaOverride.trim()
            ? opts.seedIdeaOverride.trim().slice(0, 300)
            : typeof answers.subject === 'string' && answers.subject.trim()
              ? answers.subject.trim().slice(0, 300)
              : undefined;

        const liveCreatorDna = resolveLiveCreatorDnaPayload();
        const activeContract =
          opts.structureContractOverride !== undefined
            ? opts.structureContractOverride
            : latestStructureContractRef.current;

        const res = await aiFetch('/api/scripts/brief-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            profileId: profileId || 'default',
            mode,
            referenceReel: mode === 'adapt_reference' ? activeRefReel : null,
            ...(activeContract ? { structureContract: activeContract } : {}),
            ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
            ...(initialIdea ? { initialIdea } : {}),
            ...(avoidRecentAngles.length > 0 ? { avoidRecentAngles } : {}),
            ...(refreshSparksOnly && latestBlueprintRef.current
              ? {
                  existingBlueprint: latestBlueprintRef.current,
                  refreshSparksOnly: true,
                }
              : {}),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BriefQuestionsResponse> & {
          error?: string;
        };

        if (controller.signal.aborted && !didTimeout) return;

        if (!res.ok || !Array.isArray(payload.questions) || payload.questions.length === 0) {
          throw new Error(
            payload.error || `Brief API returned HTTP ${res.status}.`
          );
        }

        const mergedQuestions =
          Array.isArray(activeInitBrief?.preloadedIdeaSparks) &&
          activeInitBrief.preloadedIdeaSparks.length > 0
            ? payload.questions.map((q) => {
                if (q.id !== 'subject') return q;
                const combined = Array.from(
                  new Set([...activeInitBrief.preloadedIdeaSparks!, ...(q.quickOptions || [])])
                ).slice(0, 6);
                return { ...q, quickOptions: combined };
              })
            : payload.questions;
        setQuestions(mergedQuestions);
        recordShownSparkAngles(profileId, collectSparkOptionsFromQuestions(mergedQuestions));

        if (!refreshSparksOnly && !activeInitBrief?.blueprintId && !activeContract) {
          const extraQs = Array.isArray(payload.additionalQuestions)
            ? payload.additionalQuestions
            : Array.isArray(payload.dynamicQuestions)
              ? payload.dynamicQuestions
              : [];
          setDynamicQuestions(extraQs.slice(0, 3));
        }
        if (payload.dnaSnapshot) {
          setDnaSnapshot(payload.dnaSnapshot);
        }
        if (mode === 'adapt_reference' && payload.referenceBlueprint) {
          setReferenceBlueprint(payload.referenceBlueprint);
          if (!activeInitBrief?.targetDurationSec && !durationTouchedRef.current) {
            setTargetDurationSec(
              snapBriefDurationSec(payload.referenceBlueprint.recommendedDurationSec)
            );
          }
          if (!latestStructureContractRef.current) {
            void latestCompileStructureRef.current({
              sourceType: 'vault_reel',
              referenceReel: activeRefReel,
              referenceBlueprint: payload.referenceBlueprint,
              refreshIdeaSparks: false,
            });
          }
        } else if (mode === 'from_scratch') {
          setReferenceBlueprint(null);
        }
      } catch (err) {
        if (didTimeout) {
          if (!isRefresh) {
            setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
          }
          setQuestionsError({
            message: t('studio:briefModal.requestTimedOutSec', { seconds: Math.round(BRIEF_QUESTIONS_TIMEOUT_MS / 1000) }),
            wasRefresh: isRefresh,
          });
          return;
        }
        if (controller.signal.aborted) {
          return;
        }
        if (!isRefresh) {
          setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
        }
        const shortReason =
          err instanceof Error && err.message.trim()
            ? err.message.trim().slice(0, 180)
            : 'Could not load Creator DNA sparks right now.';
        setQuestionsError({
          message: shortReason,
          wasRefresh: isRefresh,
        });
      } finally {
        window.clearTimeout(timeoutId);
        if (questionsAbortRef.current === controller) {
          questionsAbortRef.current = null;
        }
        setIsLoadingQuestions(false);
        setIsRefreshingQuestions(false);
      }
    },
    [mode, profileId, answers.subject, resolveLiveCreatorDnaPayload]
  );

  const latestFetchQuestionsRef = useRef(fetchBriefQuestions);
  latestFetchQuestionsRef.current = fetchBriefQuestions;

  const fetchTab2Sparks = useCallback(
    async (opts: {
      idea: string;
      deliveryFormat: string;
      videoGoal: string;
      angleKey: StoryAngleKey;
      targetLength: BriefDurationSec;
      forceRefresh?: boolean;
    }) => {
      const cleanIdea = opts.idea.trim();
      if (!cleanIdea) return;

      const cacheKey = `${cleanIdea.toLowerCase()}::${opts.deliveryFormat.trim().toLowerCase()}::${opts.videoGoal.trim().toLowerCase()}::${opts.angleKey}`;
      if (!opts.forceRefresh) {
        const cached = sparksCacheRef.current.get(cacheKey);
        if (cached) {
          lastSparksKeyRef.current = cacheKey;
          setIdeaLockedHooks(cached.hooks);
          setIdeaLockedAngleSuggestions(cached.angleSuggestions);
          setTab2SparksError(null);
          setIsLoadingTab2Sparks(false);
          setIsRefreshingTab2Sparks(false);
          return;
        }
      }

      // Strictly isolated AbortController — never touches generateAbortRef!
      if (sparksAbortRef.current) {
        sparksAbortRef.current.abort();
      }
      const controller = new AbortController();
      sparksAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, BRIEF_SPARKS_CLIENT_TIMEOUT_MS);

      if (opts.forceRefresh) {
        setIsRefreshingTab2Sparks(true);
      } else {
        setIsLoadingTab2Sparks(true);
      }
      setTab2SparksError(null);
      lastSparksKeyRef.current = cacheKey;

      const excludeSuggestions = opts.forceRefresh
        ? Array.from(shownTab2SparksRef.current).slice(-20)
        : [];

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const liveCreatorDna = resolveLiveCreatorDnaPayload();
        const res = await aiFetch(
          '/api/scripts/brief-sparks',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              profileId: profileId || 'default',
              idea: cleanIdea.slice(0, 320),
              targetLength: opts.targetLength,
              deliveryFormat: opts.deliveryFormat.trim() || 'Talking Head + B-Roll',
              videoGoal: opts.videoGoal.trim() || 'Position / Show Expertise',
              angleKey: opts.angleKey,
              ...(excludeSuggestions.length > 0 ? { excludeSuggestions } : {}),
              ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
            }),
          },
          { disableAutoRetry: true }
        );

        const payload = (await res.json().catch(() => ({}))) as Partial<BriefSparksResponse> & {
          error?: string;
        };

        if (controller.signal.aborted && !didTimeout) return;

        if (!res.ok || !Array.isArray(payload.hooks) || !Array.isArray(payload.angleSuggestions)) {
          throw new Error(payload.error || `Sparks endpoint returned HTTP ${res.status}.`);
        }

        const nextHooks = payload.hooks.filter((h) => typeof h === 'string' && h.trim()).slice(0, 4);
        const nextAngles = payload.angleSuggestions
          .filter((a) => typeof a === 'string' && a.trim())
          .slice(0, 4);

        for (const h of nextHooks) shownTab2SparksRef.current.add(h);
        for (const a of nextAngles) shownTab2SparksRef.current.add(a);

        sparksCacheRef.current.set(cacheKey, {
          hooks: nextHooks,
          angleSuggestions: nextAngles,
          latencyMs: payload.latencyMs,
        });

        setIdeaLockedHooks(nextHooks);
        setIdeaLockedAngleSuggestions(nextAngles);
        setTab2SparksError(null);
      } catch (err) {
        if (controller.signal.aborted && !didTimeout) {
          return;
        }
        lastSparksKeyRef.current = '';
        setTab2SparksError(
          didTimeout
            ? 'Idea-matched suggestions took too long. Click Refresh to try again or write your own.'
            : err instanceof Error && err.message.trim()
              ? err.message.trim().slice(0, 160)
              : 'Could not refresh idea-matched suggestions right now.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (sparksAbortRef.current === controller) {
          sparksAbortRef.current = null;
        }
        setIsLoadingTab2Sparks(false);
        setIsRefreshingTab2Sparks(false);
      }
    },
    [profileId, resolveLiveCreatorDnaPayload]
  );

  const compileStructureFromSource = useCallback(
    async (opts: {
      sourceType: 'vault_reel' | 'custom_reference' | 'blueprint';
      blueprintId?: string;
      referenceReel?: BriefReferenceReelInput | null;
      referenceBlueprint?: BriefReferenceBlueprint | null;
      customStructureText?: string;
      refreshIdeaSparks?: boolean;
    }) => {
      if (structureAbortRef.current) {
        structureAbortRef.current.abort();
      }
      const controller = new AbortController();
      structureAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, BRIEF_SPARKS_CLIENT_TIMEOUT_MS);

      setIsCompilingStructure(true);
      setCompileStructureError(null);

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const liveCreatorDna = resolveLiveCreatorDnaPayload();
        const res = await aiFetch(
          '/api/scripts/compile-structure',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              profileId: profileId || 'default',
              sourceType: opts.sourceType,
              ...(opts.blueprintId ? { blueprintId: opts.blueprintId } : {}),
              ...(opts.referenceReel ? { referenceReel: opts.referenceReel } : {}),
              ...(opts.referenceBlueprint ? { referenceBlueprint: opts.referenceBlueprint } : {}),
              ...(opts.customStructureText ? { customStructureText: opts.customStructureText } : {}),
              ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
            }),
          },
          { disableAutoRetry: true }
        );

        const data = (await res.json().catch(() => ({}))) as Partial<CompileStructureResponse> & {
          error?: string;
        };

        if (controller.signal.aborted && !didTimeout) return;
        if (!res.ok || !data?.structureContract) {
          throw new Error(data?.error || 'Could not compile that structure right now.');
        }

        latestStructureContractRef.current = data.structureContract;
        setStructureContract(data.structureContract);
        setDynamicQuestions([]);
        slotSuggestionsCacheRef.current.clear();
        shownSlotSuggestionsRef.current = {};
        lastSlotSuggestionsKeyRef.current = '';
        setSlotSuggestions({});
        setSlotSuggestionsError(null);
        if (opts.sourceType === 'custom_reference') {
          setShowCustomStructureCompiler(false);
        }
        if (opts.refreshIdeaSparks) {
          void latestFetchQuestionsRef.current({
            isRefresh: true,
            refreshSparksOnly: true,
            structureContractOverride: data.structureContract,
          });
        }
      } catch (err) {
        if (controller.signal.aborted && !didTimeout) return;
        setCompileStructureError(
          didTimeout
            ? 'Structure compilation timed out. Try again or trim your pasted script.'
            : err instanceof Error && err.message.trim()
              ? err.message.trim().slice(0, 160)
              : 'Could not compile that structure right now.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (structureAbortRef.current === controller) {
          structureAbortRef.current = null;
        }
        setIsCompilingStructure(false);
      }
    },
    [profileId, resolveLiveCreatorDnaPayload]
  );

  const latestCompileStructureRef = useRef(compileStructureFromSource);
  latestCompileStructureRef.current = compileStructureFromSource;

  const fetchDynamicSlotSuggestions = useCallback(
    async (opts: {
      idea: string;
      contract: StructureContract;
      deliveryFormat: string;
      videoGoal: string;
      targetLength: BriefDurationSec;
      forceRefresh?: boolean;
    }) => {
      const cleanIdea = opts.idea.trim();
      if (!cleanIdea) return;

      const cacheKey = `${opts.contract.contractId}::${cleanIdea.toLowerCase()}::${opts.deliveryFormat.trim().toLowerCase()}::${opts.videoGoal.trim().toLowerCase()}`;
      if (!opts.forceRefresh) {
        const cached = slotSuggestionsCacheRef.current.get(cacheKey);
        if (cached) {
          lastSlotSuggestionsKeyRef.current = cacheKey;
          setSlotSuggestions(cached);
          setSlotSuggestionsError(null);
          setIsLoadingSlotSuggestions(false);
          setIsRefreshingSlotSuggestions(false);
          return;
        }
      }

      if (slotSuggestionsAbortRef.current) {
        slotSuggestionsAbortRef.current.abort();
      }
      const controller = new AbortController();
      slotSuggestionsAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, BRIEF_SPARKS_CLIENT_TIMEOUT_MS);

      if (opts.forceRefresh) {
        setIsRefreshingSlotSuggestions(true);
      } else {
        setIsLoadingSlotSuggestions(true);
      }
      setSlotSuggestionsError(null);
      lastSlotSuggestionsKeyRef.current = cacheKey;

      const excludeBySlot: Record<string, string[]> = {};
      if (opts.forceRefresh) {
        for (const [slotId, setVals] of Object.entries(shownSlotSuggestionsRef.current)) {
          if (setVals.size > 0) {
            excludeBySlot[slotId] = Array.from(setVals).slice(-12);
          }
        }
      }

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const liveCreatorDna = resolveLiveCreatorDnaPayload();
        const res = await aiFetch(
          '/api/scripts/slot-suggestions',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              profileId: profileId || 'default',
              idea: cleanIdea.slice(0, 320),
              structureContract: opts.contract,
              targetLength: opts.targetLength,
              deliveryFormat: opts.deliveryFormat.trim() || 'Talking Head + B-Roll',
              videoGoal: opts.videoGoal.trim() || 'Position / Show Expertise',
              ...(Object.keys(excludeBySlot).length > 0 ? { excludeBySlot } : {}),
              ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
            }),
          },
          { disableAutoRetry: true }
        );

        const data = (await res.json().catch(() => ({}))) as Partial<SlotSuggestionsResponse> & {
          error?: string;
        };

        if (controller.signal.aborted && !didTimeout) return;
        if (!res.ok || !data?.slotSuggestions) {
          throw new Error(data?.error || 'Could not load slot suggestions right now.');
        }

        const cleaned: Record<string, string[]> = {};
        for (const slot of opts.contract.requiredSlots) {
          const items = Array.isArray(data.slotSuggestions[slot.slotId])
            ? data.slotSuggestions[slot.slotId]
                .filter((v) => typeof v === 'string' && v.trim().length > 0)
                .slice(0, 4)
            : [];
          cleaned[slot.slotId] = items;
          if (!shownSlotSuggestionsRef.current[slot.slotId]) {
            shownSlotSuggestionsRef.current[slot.slotId] = new Set();
          }
          for (const item of items) {
            shownSlotSuggestionsRef.current[slot.slotId].add(item);
          }
        }

        slotSuggestionsCacheRef.current.set(cacheKey, cleaned);
        setSlotSuggestions(cleaned);
        setSlotSuggestionsError(null);
      } catch (err) {
        if (controller.signal.aborted && !didTimeout) return;
        lastSlotSuggestionsKeyRef.current = '';
        setSlotSuggestionsError(
          didTimeout
            ? t('studio:briefModal.slotSuggestionsTimedOut')
            : err instanceof Error && err.message.trim()
              ? err.message.trim().slice(0, 160)
              : t('studio:briefModal.slotSuggestionsLoadFailed')
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (slotSuggestionsAbortRef.current === controller) {
          slotSuggestionsAbortRef.current = null;
        }
        setIsLoadingSlotSuggestions(false);
        setIsRefreshingSlotSuggestions(false);
      }
    },
    [profileId, resolveLiveCreatorDnaPayload]
  );

  const abortInFlightGenerationAsUserCancel = useCallback(() => {
    if (conceptsAbortRef.current && !conceptsAbortRef.current.signal.aborted) {
      conceptsAbortRef.current.abort('user-cancel');
    }
    if (generateAbortRef.current && !generateAbortRef.current.signal.aborted) {
      generateAbortSourceRef.current = 'user-cancel';
      console.info('[ScriptBriefInterviewModal] abortSource=user-cancel');
      generateAbortRef.current.abort('user-cancel');
    }
  }, []);

  const handleRequestClose = useCallback(() => {
    sparksAbortRef.current?.abort();
    structureAbortRef.current?.abort();
    slotSuggestionsAbortRef.current?.abort();
    abortInFlightGenerationAsUserCancel();
    onClose();
  }, [abortInFlightGenerationAsUserCancel, onClose]);

  useEffect(() => {
    if (!isOpen) {
      questionsAbortRef.current?.abort();
      sparksAbortRef.current?.abort();
      structureAbortRef.current?.abort();
      slotSuggestionsAbortRef.current?.abort();
      abortInFlightGenerationAsUserCancel();
      activeSessionKeyRef.current = '';
      isGeneratingConceptsRef.current = false;
      isGeneratingRef.current = false;
      shownConceptTitlesRef.current = [];
      angleManuallySwappedRef.current = false;
      sparksCacheRef.current.clear();
      slotSuggestionsCacheRef.current.clear();
      shownSlotSuggestionsRef.current = {};
      lastSlotSuggestionsKeyRef.current = '';
      vaultPrehydratedSparksRef.current = null;
      lastSparksKeyRef.current = '';
      shownTab2SparksRef.current.clear();
      latestStructureContractRef.current = null;
      setModalStage('brief');
      setScriptConcepts([]);
      setSelectedConceptId(null);
      setConceptRefinementNote('');
      setIsGeneratingConcepts(false);
      setConceptsError(null);
      setDifficultyLevel(DEFAULT_DIFFICULTY_LEVEL);
      setIsLoadingQuestions(false);
      setIsRefreshingQuestions(false);
      setIsLoadingTab2Sparks(false);
      setIsRefreshingTab2Sparks(false);
      setTab2SparksError(null);
      setIdeaLockedHooks([]);
      setIdeaLockedAngleSuggestions([]);
      setStructureContract(null);
      setShowCustomStructureCompiler(false);
      setCustomStructureInput('');
      setIsCompilingStructure(false);
      setCompileStructureError(null);
      setSlotSuggestions({});
      setIsLoadingSlotSuggestions(false);
      setIsRefreshingSlotSuggestions(false);
      setSlotSuggestionsError(null);
      setVaultWhyItFits(null);
      setIsVaultInstantHydrated(false);
      setIsVaultDnaStale(false);
      setIsRefreshingVaultDna(false);
      setIsAwaitingVaultBackground(false);
      setActiveBlueprintId(undefined);
      setActiveBlueprintName(undefined);
      setActiveBlueprintStructure(null);
      setPreloadedHookSparks([]);
      setBlueprintDnaFitNote(null);
      setShowProvenBlueprintBeats(false);
      setSwapAngleMenuOpen(false);
      setIsGenerating(false);
      setGenerateError(null);
      setGenerateRefundNotice(null);
      setQuestionsError(null);
      setHookBankOpen(false);
      setShowBlueprintInspector(false);
      setShowDnaPopover(false);
      setActiveTab('idea');
      setExpandedSparkGroups({});
      setExpandedWhyIds({});
      setShowCustomShootInput(false);
      setShowCustomGoalInput(false);
      setExpressTopic('');
      setExpressProof('');
      setExpressDurationMode('match_reel');
      setExpressDeliveryFormat('Talking Head + B-Roll');
      setExpressVideoGoal('Match Reel CTA');
      setExpressShowFormula(false);
      setExpressShowSettings(false);
      setExpressThumbFailed(false);
      setExpressBreakdownCreditEligible(false);
      advancedBriefHydratedRef.current = false;
      return;
    }

    const sessionKey = `${mode}::${profileId}::${referenceKey}::${initialBriefAnswersKey}`;
    if (activeSessionKeyRef.current === sessionKey) {
      return;
    }
    activeSessionKeyRef.current = sessionKey;
    durationTouchedRef.current = false;
    sparksCacheRef.current.clear();
    vaultPrehydratedSparksRef.current = null;
    lastSparksKeyRef.current = '';
    shownTab2SparksRef.current.clear();
    advancedBriefHydratedRef.current = false;

    const { referenceReel: activeRefReel, initialBrief: activeInitBrief } =
      latestOpenParamsRef.current;

    const defaultViewMode = resolveDefaultAdaptViewMode({
      mode,
      referenceReel: activeRefReel,
      initialBrief: activeInitBrief,
    });

    const initialState = resolveInitialBriefState({
      mode,
      referenceReel: activeRefReel,
      initialBrief: activeInitBrief,
    });

    const liveDnaPayload = resolveLiveCreatorDnaPayload();
    const currentDnaFingerprint = computeCreatorDnaFingerprint(liveDnaPayload);

    const buildLocalDnaSnapshot = (): BriefDnaSnapshot | null => {
      const primaryNiche = String(liveDnaPayload.primaryNiche || '').trim();
      if (!primaryNiche) return null;
      return {
        primaryNiche,
        secondaryNiches: Array.isArray(liveDnaPayload.secondaryNiches)
          ? (liveDnaPayload.secondaryNiches as string[]).slice(0, 4)
          : [],
        voiceSummary: String(liveDnaPayload.toneOfVoice || liveDnaPayload.voiceSummary || '').trim(),
        gearSummary: String(liveDnaPayload.gearFormat || '').trim(),
        language: String(liveDnaPayload.contentOutputLanguage || 'English').trim() || 'English',
        activeRulesCount: Array.isArray(liveDnaPayload.styleRules)
          ? (liveDnaPayload.styleRules as unknown[]).length
          : 0,
        tabooWordsCount: Array.isArray(liveDnaPayload.tabooWords)
          ? (liveDnaPayload.tabooWords as unknown[]).length
          : 0,
      };
    };

    const applyVaultInstantHydration = (
      hydrated: NonNullable<ReturnType<typeof buildInstantHydratedBriefFromVaultPrep>>
    ) => {
      angleManuallySwappedRef.current = true;
      const mergedAnswers = {
        ...initialState.answers,
        shoot_style: initialState.answers.shoot_style || hydrated.shootStyle,
        video_goal: initialState.answers.video_goal || hydrated.videoGoal,
      };
      const initialAngleText =
        initialState.storyAngleAnswer || initialState.answers.personal_proof || '';

      setAnswers(mergedAnswers);
      setTargetDurationSec(hydrated.targetDurationSec);
      setShootStyle(mergedAnswers.shoot_style || hydrated.shootStyle);
      setStoryAngleKey(hydrated.storyAngleKey);
      setAngleDrafts({
        turning_point: hydrated.storyAngleKey === 'turning_point' ? initialAngleText : '',
        visual_proof: hydrated.storyAngleKey === 'visual_proof' ? initialAngleText : '',
        friction_mistake: hydrated.storyAngleKey === 'friction_mistake' ? initialAngleText : '',
        debatable_take: hydrated.storyAngleKey === 'debatable_take' ? initialAngleText : '',
      });
      setSwapAngleMenuOpen(false);
      setIdeaLockedHooks(hydrated.hookSparks);
      setIdeaLockedAngleSuggestions(hydrated.angleSparks);
      setIsLoadingTab2Sparks(false);
      setIsRefreshingTab2Sparks(false);
      setTab2SparksError(null);
      setEndingStyle(hydrated.endingStyle);
      setDeliveryTone(hydrated.deliveryTone);
      setFootageReality(hydrated.footageReality);
      setDifficultyLevel(resolveDifficultyLevelKey(initialState.difficultyLevel));
      setMustIncludeLine(initialState.mustIncludeLine || '');
      setReferenceBlueprint(hydrated.referenceBlueprint || initialState.referenceBlueprint);
      setHookSelectionMode(initialState.hookSelectionMode);
      setSelectedHookBankItem(initialState.selectedHookBankItem);
      setDynamicQuestions(
        hydrated.dynamicQuestions.length > 0
          ? hydrated.dynamicQuestions
          : initialState.dynamicQuestions
      );
      setDynamicAnswers(initialState.dynamicAnswers);
      setShowBlueprintInspector(false);
      setShowDnaPopover(false);
      setActiveTab('idea');
      setExpandedSparkGroups({});
      setExpandedWhyIds({});
      setShowCustomShootInput(false);
      setShowCustomGoalInput(false);
      setHookBankOpen(false);
      setDnaSnapshot(buildLocalDnaSnapshot());
      setQuestions(hydrated.questions);
      setQuestionsError(null);
      setGenerateError(null);
      setGenerateRefundNotice(null);
      setIsGenerating(false);
      setGenerateStageIndex(0);
      setIsLoadingQuestions(false);
      setIsAwaitingVaultBackground(false);
      setVaultWhyItFits(hydrated.whyItFitsYourDna);
      setIsVaultInstantHydrated(true);
      setIsVaultDnaStale(hydrated.isDnaStale);

      const resolvedVaultContract = initialState.structureContract ?? null;
      latestStructureContractRef.current = resolvedVaultContract;
      setStructureContract(resolvedVaultContract);
      if (!resolvedVaultContract && activeRefReel) {
        void latestCompileStructureRef.current({
          sourceType: 'vault_reel',
          referenceReel: activeRefReel,
          referenceBlueprint: hydrated.referenceBlueprint || initialState.referenceBlueprint,
          refreshIdeaSparks: false,
        });
      }

      const subjectQ = hydrated.questions.find((q) => q.id === 'subject');
      vaultPrehydratedSparksRef.current = {
        ideaSparks: new Set(
          (subjectQ?.quickOptions || []).map((s) => s.trim().toLowerCase()).filter(Boolean)
        ),
        hookSparks: hydrated.hookSparks,
        angleSparks: hydrated.angleSparks,
        storyAngleKey: hydrated.storyAngleKey,
      };
    };

    // Initialize Express Adapt defaults synchronously (0ms, zero API calls)
    const detectedFormatId = resolveReelAdaptFormatId(activeRefReel);
    const detectedProfile = getFormatAdaptProfile(detectedFormatId);
    setAdaptViewMode(defaultViewMode);
    setExpressAdaptFormatId(detectedFormatId);
    setExpressShowFormatPicker(false);
    setExpressFormatModeValue(detectedProfile.modeSelector?.defaultValue || 'music_sfx');
    const draftReelKey = referenceReel?.id || referenceReel?.shortcode || `${mode}_${profileId}`;
    const savedDraft =
      typeof window !== 'undefined'
        ? loadBriefDraftFromSession(window.sessionStorage, draftReelKey)
        : null;
    const hydratedKeyPoints =
      savedDraft?.briefKeyPoints && savedDraft.briefKeyPoints.length > 0
        ? sanitizeCopilotKeyPoints(savedDraft.briefKeyPoints)
        : sanitizeCopilotKeyPoints(activeInitBrief?.keyPoints);
    setBriefKeyPoints(hydratedKeyPoints);
    setShowKeyPointsEditor(hydratedKeyPoints.length > 0);
    setNewKeyPointDraft('');
    setExpressTopic(
      savedDraft?.expressTopic !== undefined && savedDraft.expressTopic.trim().length > 0
        ? savedDraft.expressTopic
        : String(initialState.answers.subject || '').trim()
    );
    setExpressProof(
      savedDraft?.expressProof !== undefined && savedDraft.expressProof.trim().length > 0
        ? savedDraft.expressProof
        : String(initialState.storyAngleAnswer || initialState.answers.personal_proof || '').trim()
    );
    setExpressDurationMode(
      savedDraft?.expressDurationMode
        ? savedDraft.expressDurationMode === 'match_reel'
          ? 'match_reel'
          : snapBriefDurationSec(savedDraft.expressDurationMode)
        : activeInitBrief?.targetDurationSec
          ? snapBriefDurationSec(activeInitBrief.targetDurationSec)
          : 'match_reel'
    );
    setExpressDeliveryFormat(
      savedDraft?.expressDeliveryFormat ||
        (detectedFormatId === 'talking_head'
          ? initialState.shootStyle || 'Talking Head + B-Roll'
          : detectedProfile.deliveryPresets[0] || 'Handheld / Gimbal Cinematic')
    );
    setExpressVideoGoal(
      savedDraft?.expressVideoGoal ||
        String(initialState.answers.video_goal || '').trim() ||
        'Match Reel CTA'
    );
    setExpressShowFormula(false);
    setExpressShowSettings(false);
    setExpressThumbFailed(false);
    setExpressBreakdownCreditEligible(Boolean(referenceReel?.breakdownCreditEligible));
    setGenerateRefundNotice(null);
    setGenerateError(null);
    setIsGenerating(false);
    setGenerateStageIndex(0);
    setModalStage('brief');
    copilotAbortRef.current?.abort();
    copilotAbortRef.current = null;
    if (copilotHighlightTimerRef.current !== null) {
      window.clearTimeout(copilotHighlightTimerRef.current);
      copilotHighlightTimerRef.current = null;
    }
    if (copilotToastTimerRef.current !== null) {
      window.clearTimeout(copilotToastTimerRef.current);
      copilotToastTimerRef.current = null;
    }
    setCopilotOpen(false);
    setMobilePanelTab('brief');
    setCopilotMessages([]);
    setCopilotInput('');
    setCopilotLoading(false);
    setCopilotError(null);
    setCopilotContextUsed(null);
    setCopilotGroundedNiche(null);
    setCopilotProofHint(null);
    setCopilotUndoStack([]);
    setCopilotAppliedToast(null);
    setHighlightedCopilotFields({});
    copilotLastSentRef.current = '';

    const defaultAngle =
      initialState.storyAngleKey ||
      resolveDefaultStoryAngleKey(
        initialState.answers.shoot_style || initialState.shootStyle,
        initialState.answers.video_goal || ''
      );
    angleManuallySwappedRef.current = Boolean(initialState.storyAngleKey);
    const initialAngleText =
      initialState.storyAngleAnswer || initialState.answers.personal_proof || '';

    setAnswers(initialState.answers);
    setTargetDurationSec(initialState.targetDurationSec);
    setShootStyle(initialState.shootStyle);
    setStoryAngleKey(defaultAngle);
    setAngleDrafts({
      turning_point: defaultAngle === 'turning_point' ? initialAngleText : '',
      visual_proof: defaultAngle === 'visual_proof' ? initialAngleText : '',
      friction_mistake: defaultAngle === 'friction_mistake' ? initialAngleText : '',
      debatable_take: defaultAngle === 'debatable_take' ? initialAngleText : '',
    });
    setSwapAngleMenuOpen(false);
    setIdeaLockedHooks([]);
    setIdeaLockedAngleSuggestions([]);
    setVaultWhyItFits(null);
    setIsVaultInstantHydrated(false);
    setIsVaultDnaStale(false);
    setIsRefreshingVaultDna(false);
    setIsLoadingTab2Sparks(false);
    setIsRefreshingTab2Sparks(false);
    setTab2SparksError(null);
    setEndingStyle(initialState.endingStyle);
    setDeliveryTone(initialState.deliveryTone);
    setFootageReality(initialState.footageReality);
    setDifficultyLevel(resolveDifficultyLevelKey(initialState.difficultyLevel));
    setMustIncludeLine(initialState.mustIncludeLine || '');
    setReferenceBlueprint(initialState.referenceBlueprint);
    setActiveBlueprintId(initialState.blueprintId);
    setActiveBlueprintName(initialState.blueprintName);
    setActiveBlueprintStructure(initialState.blueprintStructure ?? null);
    const resolvedContract =
      initialState.structureContract ??
      (initialState.blueprintId
        ? compileProvenBlueprintByIdContract(initialState.blueprintId)
        : null);
    latestStructureContractRef.current = resolvedContract;
    setStructureContract(resolvedContract);
    setShowCustomStructureCompiler(false);
    setCustomStructureInput('');
    setCompileStructureError(null);
    setSlotSuggestions({});
    setSlotSuggestionsError(null);
    setPreloadedHookSparks(initialState.preloadedHookSparks || []);
    setBlueprintDnaFitNote(initialState.whyItFitsYourDna || null);
    setShowProvenBlueprintBeats(false);
    setHookSelectionMode(initialState.hookSelectionMode);
    setSelectedHookBankItem(initialState.selectedHookBankItem);
    setDynamicQuestions(resolvedContract ? [] : initialState.dynamicQuestions);
    setDynamicAnswers(initialState.dynamicAnswers);
    setShowBlueprintInspector(false);
    setShowDnaPopover(false);
    setActiveTab('idea');
    setExpandedSparkGroups({});
    setExpandedWhyIds({});
    setShowCustomShootInput(false);
    setShowCustomGoalInput(false);
    setHookBankOpen(false);
    setDnaSnapshot(buildLocalDnaSnapshot());
    const defaultQs = buildDefaultBriefQuestions(mode, activeRefReel);
    setQuestions(
      initialState.preloadedIdeaSparks && initialState.preloadedIdeaSparks.length > 0
        ? defaultQs.map((q) =>
            q.id === 'subject'
              ? {
                  ...q,
                  quickOptions: Array.from(
                    new Set([...initialState.preloadedIdeaSparks!, ...(q.quickOptions || [])])
                  ).slice(0, 6),
                }
              : q
          )
        : defaultQs
    );
    setQuestionsError(null);

    // STRICT ZERO-SILENT-CREDITS GUARD: Opening Express Adapt fires ZERO network requests.
    if (!shouldAutoFetchBriefQuestionsOnOpen({ viewMode: defaultViewMode, mode })) {
      setIsLoadingQuestions(false);
      setIsAwaitingVaultBackground(false);
      return () => {
        questionsAbortRef.current?.abort();
        sparksAbortRef.current?.abort();
      };
    }

    advancedBriefHydratedRef.current = true;

    // ZERO-WAIT 0ms FAST PATH: Vault Reel already has ready Layer 1 + Layer 2 pre-analysis!
    const instantVaultHydration =
      mode === 'adapt_reference' && !activeInitBrief
        ? buildInstantHydratedBriefFromVaultPrep({
            referenceReel: activeRefReel,
            currentDnaFingerprint,
          })
        : null;

    if (instantVaultHydration && instantVaultHydration.canHydrateInstantly) {
      applyVaultInstantHydration(instantVaultHydration);
      return () => {
        questionsAbortRef.current?.abort();
        sparksAbortRef.current?.abort();
      };
    }

    const seedIdea =
      typeof initialState.answers.subject === 'string' && initialState.answers.subject.trim()
        ? initialState.answers.subject.trim().slice(0, 300)
        : undefined;

    // IN-FLIGHT AWAITING PATH: if user opened Advanced Brief while Vault background analysis is running,
    // wait calmly on the existing background job (polling up to 14s) and hydrate the instant it finishes!
    const vaultStatus = normalizeVaultAnalysisStatus(activeRefReel?.analysisStatus);
    if (
      mode === 'adapt_reference' &&
      !activeInitBrief &&
      activeRefReel?.shortcode &&
      (vaultStatus === 'queued' || vaultStatus === 'analyzing')
    ) {
      let cancelled = false;
      const pollAbort = new AbortController();
      setIsAwaitingVaultBackground(true);
      setIsLoadingQuestions(true);

      const awaitVaultJob = async () => {
        const deadline = Date.now() + 14_000;
        while (!cancelled && Date.now() < deadline) {
          try {
            const params = new URLSearchParams({
              shortcodes: activeRefReel.shortcode!,
              profileId: profileId || 'default',
            });
            const res = await aiFetch(`/api/reels/vault/analysis-status?${params.toString()}`, {
              method: 'GET',
              signal: pollAbort.signal,
            });
            if (res.ok && !cancelled) {
              const data = (await res.json().catch(() => ({}))) as {
                statuses?: Record<
                  string,
                  {
                    status?: string;
                    dnaFingerprint?: string | null;
                    dnaAdaptPrep?: VaultDnaAdaptPrepJson | null;
                    deepAnalysis?: ReelDeepAnalysisJson | null;
                  }
                >;
              };
              const st = data?.statuses?.[activeRefReel.shortcode!];
              if (st?.status === 'ready' && st.dnaAdaptPrep) {
                const hydrated = buildInstantHydratedBriefFromVaultPrep({
                  referenceReel: {
                    ...activeRefReel,
                    dnaFingerprint: st.dnaFingerprint ?? activeRefReel.dnaFingerprint,
                    dnaAdaptPrep: st.dnaAdaptPrep,
                    deepAnalysis: st.deepAnalysis ?? activeRefReel.deepAnalysis,
                  },
                  currentDnaFingerprint,
                });
                if (hydrated && !cancelled) {
                  applyVaultInstantHydration(hydrated);
                  return;
                }
              }
              if (st?.status === 'failed') {
                break;
              }
            }
          } catch {
            if (cancelled) return;
          }
          await new Promise((r) => window.setTimeout(r, 1800));
        }
        if (!cancelled) {
          setIsAwaitingVaultBackground(false);
          void latestFetchQuestionsRef.current({
            isRefresh: false,
            refreshSparksOnly: false,
            seedIdeaOverride: seedIdea,
          });
        }
      };

      void awaitVaultJob();
      return () => {
        cancelled = true;
        pollAbort.abort();
        questionsAbortRef.current?.abort();
        sparksAbortRef.current?.abort();
      };
    }

    setIsAwaitingVaultBackground(false);
    void latestFetchQuestionsRef.current({
      isRefresh: false,
      refreshSparksOnly: false,
      seedIdeaOverride: seedIdea,
    });

    return () => {
      questionsAbortRef.current?.abort();
      sparksAbortRef.current?.abort();
    };
  }, [isOpen, mode, profileId, referenceKey, initialBriefAnswersKey, resolveLiveCreatorDnaPayload]);

  useEffect(() => {
    if (!isGenerating) {
      setGenerateStageIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setGenerateStageIndex(1);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [isGenerating]);

  // Persist unsaved brief drafts in sessionStorage keyed by reelId so closing & reopening preserves work
  const briefDraftReelId = referenceReel?.id || referenceReel?.shortcode || `${mode}_${profileId}`;
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    saveBriefDraftToSession(window.sessionStorage, briefDraftReelId, {
      expressTopic,
      expressProof,
      expressVideoGoal,
      expressDeliveryFormat,
      expressDurationMode,
      briefKeyPoints,
    });
  }, [
    isOpen,
    briefDraftReelId,
    expressTopic,
    expressProof,
    expressVideoGoal,
    expressDeliveryFormat,
    expressDurationMode,
    briefKeyPoints,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (hookBankOpen) {
          setHookBankOpen(false);
        } else if (showDnaPopover) {
          setShowDnaPopover(false);
        } else {
          handleRequestClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, hookBankOpen, showDnaPopover, handleRequestClose]);

  const activeAngleMeta = STORY_ANGLE_MAP[storyAngleKey];
  const activeAngleAnswer =
    angleDrafts[storyAngleKey] !== undefined
      ? angleDrafts[storyAngleKey]
      : String(answers.personal_proof || '');

  const generationReadiness = useMemo(
    () =>
      evaluateBriefGenerationReadiness({
        answers,
        targetDurationSec,
        shootStyle,
        storyAngleKey,
        storyAngleAnswer: activeAngleAnswer,
        structureContract,
        dynamicAnswers,
        isGenerating,
      }),
    [
      answers,
      targetDurationSec,
      shootStyle,
      storyAngleKey,
      activeAngleAnswer,
      structureContract,
      dynamicAnswers,
      isGenerating,
    ]
  );
  const canGenerateScript = generationReadiness.canGenerateScript;

  const effectiveHookMode = useMemo(
    () =>
      deriveHookSelectionMode({
        hookAngleText: answers.hook_angle || '',
        explicitMode: hookSelectionMode,
        selectedHookBankItem,
      }),
    [answers.hook_angle, hookSelectionMode, selectedHookBankItem]
  );

  const handleSelectChip = (question: BriefInterviewQuestion, chip: string) => {
    setGenerateError(null);
    const current =
      question.id === 'shoot_style'
        ? String(answers.shoot_style !== undefined ? answers.shoot_style : shootStyle)
        : String(answers[question.id] || '');
    const nextVal = toggleChipAnswerValue(current, chip, question.selectionMode);
    setAnswers((prev) => ({
      ...prev,
      [question.id]: nextVal,
    }));
    if (question.id === 'shoot_style') {
      setShootStyle(nextVal);
    }
    if (question.id === 'hook_angle') {
      setSelectedHookBankItem(null);
      setHookSelectionMode(nextVal.trim() ? 'custom' : 'reference_default');
    }
  };

  const handleTextAnswerChange = (questionId: string, value: string) => {
    setGenerateError(null);
    setAnswers((prev) => ({
      ...prev,
      [questionId]: value,
    }));
    if (questionId === 'shoot_style') {
      setShootStyle(value);
    }
    if (questionId === 'hook_angle') {
      setSelectedHookBankItem(null);
      setHookSelectionMode(value.trim() ? 'custom' : 'reference_default');
    }
  };

  const handleAngleAnswerChange = (value: string) => {
    setGenerateError(null);
    setAngleDrafts((prev) => ({
      ...prev,
      [storyAngleKey]: value,
    }));
    setAnswers((prev) => ({
      ...prev,
      personal_proof: value,
    }));
  };

  const handleSwapStoryAngle = (nextKey: StoryAngleKey) => {
    if (nextKey === storyAngleKey) {
      setSwapAngleMenuOpen(false);
      return;
    }
    angleManuallySwappedRef.current = true;
    const restoredDraft = angleDrafts[nextKey] || '';
    setAngleDrafts((prev) => ({
      ...prev,
      [storyAngleKey]: activeAngleAnswer,
    }));
    setStoryAngleKey(nextKey);
    setAnswers((prev) => ({
      ...prev,
      personal_proof: restoredDraft,
    }));
    setSwapAngleMenuOpen(false);
  };

  const handleSelectFromHookBank = (item: SelectedHookBankItem) => {
    setGenerateError(null);
    setSelectedHookBankItem(item);
    setHookSelectionMode('hook_bank');
    setAnswers((prev) => ({
      ...prev,
      hook_angle: item.text,
    }));
    const hookSlot = structureContract?.requiredSlots?.find((s) => s.isHookSlot);
    if (hookSlot) {
      setDynamicAnswers((prev) => ({
        ...prev,
        [`slot_${hookSlot.slotId}`]: item.text,
      }));
    }
  };

  const handleResetToReferenceHook = () => {
    setGenerateError(null);
    setSelectedHookBankItem(null);
    setHookSelectionMode('reference_default');
    setAnswers((prev) => ({
      ...prev,
      hook_angle: '',
    }));
    const hookSlot = structureContract?.requiredSlots?.find((s) => s.isHookSlot);
    if (hookSlot) {
      setDynamicAnswers((prev) => ({
        ...prev,
        [`slot_${hookSlot.slotId}`]: '',
      }));
    }
  };

  const handleDynamicAnswerChange = (questionId: string, value: string) => {
    setGenerateError(null);
    setDynamicAnswers((prev) => ({
      ...prev,
      [questionId]: value,
    }));
  };

  const handleSlotAnswerChange = (slot: StructureContractSlot, value: string) => {
    setGenerateError(null);
    setDynamicAnswers((prev) => ({
      ...prev,
      [`slot_${slot.slotId}`]: value,
    }));
    if (slot.isHookSlot) {
      setSelectedHookBankItem(null);
      setHookSelectionMode(value.trim() ? 'custom' : 'reference_default');
      setAnswers((prev) => ({
        ...prev,
        hook_angle: value,
      }));
    }
  };

  const buildBriefRequestPayload = () => {
    const cleanAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(answers)) {
      const trimmed = String(v || '').trim();
      if (trimmed) cleanAnswers[k] = trimmed;
    }
    if (!cleanAnswers.shoot_style && shootStyle.trim()) {
      cleanAnswers.shoot_style = shootStyle.trim();
    }
    const trimmedAngleAnswer = activeAngleAnswer.trim();
    if (trimmedAngleAnswer) {
      cleanAnswers.personal_proof = trimmedAngleAnswer;
    }

    const cleanDynamicAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(dynamicAnswers)) {
      const trimmed = String(v || '').trim();
      if (trimmed) cleanDynamicAnswers[k] = trimmed;
    }

    const liveCreatorDna = resolveLiveCreatorDnaPayload();
    const trimmedMustInclude = mustIncludeLine.trim();

    return {
      profileId: profileId || 'default',
      mode,
      referenceReel: mode === 'adapt_reference' ? referenceReel : null,
      referenceBlueprint: mode === 'adapt_reference' ? referenceBlueprint : null,
      ...(activeBlueprintId ? { blueprintId: activeBlueprintId } : {}),
      ...(activeBlueprintStructure ? { blueprintStructure: activeBlueprintStructure } : {}),
      ...(structureContract ? { structureContract } : {}),
      ...(structureContract?.structureArchetype
        ? { structureArchetype: structureContract.structureArchetype }
        : {}),
      ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
      answers: cleanAnswers,
      hookSelectionMode: effectiveHookMode,
      selectedHookBankItem:
        effectiveHookMode === 'hook_bank' ? selectedHookBankItem : null,
      additionalQuestions: structureContract ? [] : dynamicQuestions.slice(0, 3),
      dynamicQuestions: structureContract ? [] : dynamicQuestions.slice(0, 3),
      dynamicAnswers: cleanDynamicAnswers,
      targetDurationSec,
      shootStyle: cleanAnswers.shoot_style || shootStyle,
      storyAngleKey,
      storyAngleLabel: activeAngleMeta.label,
      storyAngleAnswer: trimmedAngleAnswer || undefined,
      ...(endingStyle ? { endingStyle } : {}),
      ...(deliveryTone ? { deliveryTone } : {}),
      ...(footageReality ? { footageReality } : {}),
      difficultyLevel,
      ...(trimmedMustInclude ? { mustIncludeLine: trimmedMustInclude } : {}),
      ...(briefKeyPoints.length > 0 ? { keyPoints: sanitizeCopilotKeyPoints(briefKeyPoints) } : {}),
    };
  };

  const handleFetchScriptConcepts = async (options?: { isRegenerate?: boolean }) => {
    const isRegenerate = Boolean(options?.isRegenerate);
    const liveReadiness = evaluateBriefGenerationReadiness({
      answers,
      targetDurationSec,
      shootStyle,
      storyAngleKey,
      storyAngleAnswer: activeAngleAnswer,
      structureContract,
      dynamicAnswers,
      isGenerating: isGeneratingRef.current || isGeneratingConceptsRef.current,
    });
    if (!liveReadiness.canGenerateScript || isGeneratingConceptsRef.current || isGeneratingRef.current) {
      return;
    }

    conceptsAbortRef.current?.abort();
    const controller = new AbortController();
    conceptsAbortRef.current = controller;
    isGeneratingConceptsRef.current = true;
    setModalStage('concepts');
    setIsGeneratingConcepts(true);
    setConceptsError(null);
    setConceptsRefundNotice(null);
    setGenerateError(null);

    const clientTimeoutId = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort('client-timeout');
      }
    }, 75_000);

    try {
      const token = await getActiveAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const payload = buildBriefRequestPayload();
      const avoidTitles = isRegenerate ? shownConceptTitlesRef.current.slice(-12) : [];

      const res = await aiFetch(
        '/api/scripts/generate-concepts-from-brief',
        {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            ...payload,
            ...(avoidTitles.length > 0 ? { avoidConceptTitles: avoidTitles } : {}),
          }),
        },
        { disableAutoRetry: true }
      );

      const data = (await res.json().catch(() => ({}))) as Partial<GenerateBriefConceptsResponse> & {
        refunded?: boolean;
        refundNotice?: string;
      };
      const wasRefunded =
        data?.refunded === true || res.headers.get('X-Credits-Refunded') === 'true';
      if (!res.ok || !Array.isArray(data?.concepts) || data.concepts.length === 0) {
        if (wasRefunded) {
          setConceptsRefundNotice(data?.refundNotice || 'No credits were charged.');
        }
        throw new Error(
          data?.error || 'Could not pitch script ideas from this brief right now. Please try again.'
        );
      }

      const nextConcepts = data.concepts;
      setScriptConcepts(nextConcepts);
      setSelectedConceptId(nextConcepts[0]?.id ?? null);
      setConceptRefinementNote('');

      for (const item of nextConcepts) {
        if (item.title && !shownConceptTitlesRef.current.includes(item.title)) {
          shownConceptTitlesRef.current.push(item.title);
        }
      }
    } catch (err) {
      if (controller.signal.aborted && controller.signal.reason === 'user-cancel') {
        return;
      }
      const message =
        controller.signal.aborted && controller.signal.reason === 'client-timeout'
          ? 'Generating script ideas took longer than expected. Click Try Again to retry.'
          : err instanceof Error && err.message
            ? err.message
            : 'Could not pitch script ideas right now. Please try again.';
      setConceptsError(message);
    } finally {
      window.clearTimeout(clientTimeoutId);
      if (conceptsAbortRef.current === controller) {
        conceptsAbortRef.current = null;
      }
      isGeneratingConceptsRef.current = false;
      setIsGeneratingConcepts(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleFetchScriptConcepts({ isRegenerate: false });
  };

  const handleDevelopSelectedConcept = async () => {
    const liveReadiness = evaluateBriefGenerationReadiness({
      answers,
      targetDurationSec,
      shootStyle,
      storyAngleKey,
      storyAngleAnswer: activeAngleAnswer,
      structureContract,
      dynamicAnswers,
      isGenerating: isGeneratingRef.current || isGeneratingConceptsRef.current,
    });
    if (!liveReadiness.canGenerateScript || isGeneratingRef.current || isGeneratingConceptsRef.current) {
      return;
    }

    const chosenConcept =
      scriptConcepts.find((item) => item.id === selectedConceptId) || scriptConcepts[0] || null;

    isGeneratingRef.current = true;
    setGenerateError(null);
    setConceptsError(null);
    setIsGenerating(true);
    setGenerateStageIndex(0);

    const controller = new AbortController();
    generateAbortRef.current = controller;
    generateAbortSourceRef.current = null;
    const clientTimeoutId = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        generateAbortSourceRef.current = 'client-timeout';
        console.warn(
          `[ScriptBriefInterviewModal] abortSource=client-timeout timeoutMs=${SCRIPT_GENERATE_CLIENT_TIMEOUT_MS}`
        );
        controller.abort('client-timeout');
      }
    }, SCRIPT_GENERATE_CLIENT_TIMEOUT_MS);

    let lastHttpStatus: number | null = null;
    let lastServerAbortSource: string | null = null;

    try {
      const token = await getActiveAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const payload = buildBriefRequestPayload();
      const trimmedRefinement = conceptRefinementNote.trim();

      const res = await aiFetch(
        '/api/scripts/generate-from-brief',
        {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            ...payload,
            ...(chosenConcept ? { selectedConcept: chosenConcept } : {}),
            ...(trimmedRefinement ? { conceptRefinementNote: trimmedRefinement } : {}),
          }),
        },
        { disableAutoRetry: true }
      );

      lastHttpStatus = res.status;
      void syncCreditsFromResponse(res);

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        script?: unknown;
        error?: string;
        abortSource?: string;
        violations?: string[];
        refunded?: boolean;
        refundNotice?: string;
      };
      const wasRefunded =
        data?.refunded === true || res.headers.get('X-Credits-Refunded') === 'true';

      if (typeof data?.abortSource === 'string') {
        lastServerAbortSource = data.abortSource;
      }

      if (!res.ok || !data?.script) {
        if (wasRefunded) {
          setGenerateRefundNotice(data?.refundNotice || 'No credits were charged.');
        }
        const detail =
          Array.isArray(data?.violations) && data.violations.length > 0
            ? `${data.error || 'Generation failed validation.'} (${data.violations[0]})`
            : data?.error || 'Could not generate your script right now. Please try again.';
        throw new Error(detail);
      }

      if (typeof window !== 'undefined') {
        clearBriefDraftFromSession(window.sessionStorage, briefDraftReelId);
      }
      await Promise.resolve(onScriptGenerated(data.script));
      onClose();
    } catch (err) {
      const classified = classifyScriptGenerationError(err, {
        abortSource: generateAbortSourceRef.current,
        serverAbortSource: lastServerAbortSource,
        httpStatus: lastHttpStatus,
      });
      if (classified.suppressBanner) {
        return;
      }
      if (
        classified.abortSource === 'client-timeout' ||
        classified.abortSource === 'server-vertex-timeout'
      ) {
        console.error(
          `[ScriptBriefInterviewModal] Script generation failed (abortSource=${classified.abortSource})`,
          err
        );
      }
      setGenerateError(classified.userMessage);
    } finally {
      window.clearTimeout(clientTimeoutId);
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      generateAbortSourceRef.current = null;
      isGeneratingRef.current = false;
      setIsGenerating(false);
    }
  };

  const expressRefSummary = useMemo(
    () => buildExpressReferenceSummary(referenceReel),
    [referenceReel, language]
  );

  // Hydrate 2 cr breakdown credit offset only when a breakdown exists and caller didn't supply the flag
  useEffect(() => {
    if (!isOpen || mode !== 'adapt_reference') return;
    const sc = referenceReel?.shortcode || referenceReel?.id || '';
    if (!sc) {
      setExpressBreakdownCreditEligible(false);
      return;
    }
    if (typeof referenceReel?.breakdownCreditEligible === 'boolean') {
      setExpressBreakdownCreditEligible(referenceReel.breakdownCreditEligible);
      return;
    }
    const hasCachedBreakdown = Boolean(referenceReel?.aiBreakdown || referenceReel?.deepAnalysis);
    if (!hasCachedBreakdown) {
      setExpressBreakdownCreditEligible(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await aiFetch(`/api/reels/${encodeURIComponent(sc)}/adapt-cost`, {
          method: 'GET',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { breakdownCreditEligible?: boolean };
        if (!cancelled && typeof data?.breakdownCreditEligible === 'boolean') {
          setExpressBreakdownCreditEligible(data.breakdownCreditEligible);
        }
      } catch {
        // Non-fatal: keep default 5 cr display.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    mode,
    referenceReel?.shortcode,
    referenceReel?.id,
    referenceReel?.breakdownCreditEligible,
    referenceReel?.aiBreakdown,
    referenceReel?.deepAnalysis,
  ]);

  const expressAdaptProfile = useMemo(
    () => getLocalizedFormatAdaptProfile(expressAdaptFormatId),
    [expressAdaptFormatId, language]
  );
  const isExpressShotList = expressAdaptFormatId === 'cinematic_broll';
  const isExpressTalkingHead = expressAdaptFormatId === 'talking_head';
  const isExpressDeepVisual = isDeepVisualAdaptFormatId(expressAdaptFormatId);

  const expressGenerationFlow: GenerationFlowKind =
    expressAdaptFormatId === 'cinematic_broll'
      ? 'express_adapt_shot_list'
      : expressAdaptFormatId === 'voiceover_broll'
        ? 'express_adapt_voiceover_broll'
        : expressAdaptFormatId === 'before_after'
          ? 'express_adapt_before_after'
          : expressAdaptFormatId === 'pov_day_in_life'
            ? 'express_adapt_pov_day_in_life'
            : expressAdaptFormatId === 'storytelling_minidoc'
              ? 'express_adapt_storytelling_minidoc'
              : expressAdaptFormatId === 'tutorial_breakdown'
                ? 'express_adapt_tutorial_breakdown'
                : expressAdaptFormatId === 'listicle_tips'
                  ? 'express_adapt_listicle_tips'
                  : expressAdaptFormatId === 'split_screen_comparison'
                    ? 'express_adapt_split_screen_comparison'
                    : expressAdaptFormatId === 'street_interview'
                      ? 'express_adapt_street_interview'
                      : expressAdaptFormatId === 'skit_character'
                        ? 'express_adapt_skit_character'
                        : 'express_adapt';

  const handleSelectExpressAdaptFormat = useCallback((nextFormatId: VideoRadarFormatId) => {
    const nextProfile = getFormatAdaptProfile(nextFormatId);
    setExpressAdaptFormatId(nextFormatId);
    setExpressShowFormatPicker(false);
    setExpressFormatModeValue(nextProfile.modeSelector?.defaultValue || 'music_sfx');
    setExpressDeliveryFormat(
      nextFormatId === 'talking_head'
        ? 'Talking Head + B-Roll'
        : nextProfile.deliveryPresets[0] || 'Talking Head + B-Roll'
    );
  }, []);

  const unifiedBriefDna = useMemo(
    () => resolveUnifiedBriefDnaContext(resolveLiveCreatorDnaPayload()),
    [resolveLiveCreatorDnaPayload, isOpen, creatorDna]
  );

  const expressTopicChips = useMemo(
    () =>
      buildExpressTopicPlaceholderChips(
        resolveLiveCreatorDnaPayload(),
        referenceReel,
        expressAdaptFormatId
      ),
    [resolveLiveCreatorDnaPayload, isOpen, creatorDna, referenceReel, expressAdaptFormatId, language]
  );

  const expressDurationDisplay = useMemo(() => {
    if (expressDurationMode === 'match_reel') {
      return expressRefSummary.durationSource === 'default'
        ? t('studio:auto.matchReelAuto')
        : t('studio:auto.matchReelS', { v1: expressRefSummary.inheritedDurationSec });
    }
    return `${expressDurationMode}s`;
  }, [expressDurationMode, expressRefSummary, t]);

  const canSubmitExpressAdapt = expressTopic.trim().length >= 2 && !isGenerating;

  const handleSwitchAdaptViewMode = useCallback(
    (nextMode: AdaptModalViewMode) => {
      if (nextMode === adaptViewMode || isGenerating || isGeneratingConcepts) return;
      setGenerateError(null);
      setGenerateRefundNotice(null);

      if (nextMode === 'advanced') {
        const cleanTopic = expressTopic.trim();
        const cleanProof = expressProof.trim();
        setAnswers((prev) => ({
          ...prev,
          ...(cleanTopic ? { subject: cleanTopic } : {}),
          ...(cleanProof ? { personal_proof: cleanProof } : {}),
          shoot_style: expressDeliveryFormat || prev.shoot_style || 'Talking Head + B-Roll',
        }));
        if (cleanProof) {
          setAngleDrafts((prev) => ({
            ...prev,
            [storyAngleKey]: cleanProof,
          }));
        }
        setShootStyle(expressDeliveryFormat || shootStyle || 'Talking Head + B-Roll');
        if (expressDurationMode !== 'match_reel') {
          setTargetDurationSec(expressDurationMode);
        } else if (expressRefSummary.durationSource !== 'default') {
          setTargetDurationSec(snapBriefDurationSec(expressRefSummary.inheritedDurationSec));
        }
        setModalStage('brief');
        setAdaptViewMode('advanced');

        if (!advancedBriefHydratedRef.current) {
          advancedBriefHydratedRef.current = true;
          void latestFetchQuestionsRef.current({
            isRefresh: false,
            refreshSparksOnly: false,
            seedIdeaOverride: cleanTopic || undefined,
          });
        }
        return;
      }

      // Switching Advanced -> Express: preserve typed idea/proof/format
      const syncedTopic = String(answers.subject || '').trim();
      const syncedProof = String(
        angleDrafts[storyAngleKey] || answers.personal_proof || ''
      ).trim();
      if (syncedTopic) setExpressTopic(syncedTopic);
      if (syncedProof) setExpressProof(syncedProof);
      if (shootStyle.trim()) setExpressDeliveryFormat(shootStyle.trim());
      setModalStage('brief');
      setAdaptViewMode('express');
    },
    [
      adaptViewMode,
      isGenerating,
      isGeneratingConcepts,
      expressTopic,
      expressProof,
      expressDeliveryFormat,
      expressDurationMode,
      expressRefSummary,
      storyAngleKey,
      shootStyle,
      answers,
      angleDrafts,
    ]
  );

  const handleExpressAdaptSubmit = async (
    e?: React.FormEvent,
    overrides?: {
      topic?: string;
      proof?: string;
      keyPoints?: string[];
      deliveryFormat?: string;
      formatModeValue?: string;
      videoGoal?: string;
      durationMode?: 'match_reel' | BriefDurationSec;
    }
  ) => {
    if (e) e.preventDefault();
    const effectiveTopic = (overrides?.topic ?? expressTopic).trim();
    const effectiveProof = (overrides?.proof ?? expressProof).trim();
    const effectiveKeyPoints = overrides?.keyPoints ?? briefKeyPoints;
    const normalizedModeDelivery = normalizeExpressModeAndDeliveryState({
      adaptFormatId: expressAdaptFormatId,
      deliveryFormat: overrides?.deliveryFormat ?? expressDeliveryFormat,
      formatModeValue: overrides?.formatModeValue ?? expressFormatModeValue,
      changedField: 'patch',
    });
    const effectiveDeliveryFormat = normalizedModeDelivery.deliveryFormat;
    const effectiveFormatModeValue = normalizedModeDelivery.formatModeValue;
    const effectiveVideoGoal = overrides?.videoGoal ?? expressVideoGoal;
    const effectiveDurationMode = overrides?.durationMode ?? expressDurationMode;

    if (isGeneratingRef.current || isGeneratingConceptsRef.current) {
      return;
    }
    if (effectiveTopic.length < 2) {
      setExpressValidationHint(t('studio:briefCopilot.fillTopicBeforeGenerate'));
      if (isMobileViewport) {
        setMobilePanelTab('brief');
      }
      window.requestAnimationFrame(() => {
        expressTopicInputRef.current?.focus();
      });
      return;
    }

    isGeneratingRef.current = true;
    setExpressValidationHint(null);
    setGenerateError(null);
    setGenerateRefundNotice(null);
    setIsGenerating(true);

    const controller = new AbortController();
    generateAbortRef.current = controller;
    generateAbortSourceRef.current = null;
    const clientTimeoutId = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        generateAbortSourceRef.current = 'client-timeout';
        controller.abort('client-timeout');
      }
    }, SCRIPT_GENERATE_CLIENT_TIMEOUT_MS);

    let lastHttpStatus: number | null = null;
    let lastServerAbortSource: string | null = null;

    try {
      const token = await getActiveAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const dynamicFormatInputs: ExpressFormatInputs | undefined =
        expressAdaptFormatId === 'cinematic_broll'
          ? {
              primaryInput: effectiveTopic,
              sceneSubjectLocation: effectiveTopic,
              ...(effectiveProof
                ? { moodOrStoryBeat: effectiveProof, secondaryInput: effectiveProof }
                : {}),
              audioMode: effectiveFormatModeValue as CinematicAudioMode,
            }
          : expressAdaptFormatId === 'voiceover_broll'
            ? {
                primaryInput: effectiveTopic,
                ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                voTone: effectiveFormatModeValue as VoiceoverToneMode,
              }
            : expressAdaptFormatId === 'before_after'
              ? {
                  primaryInput: effectiveTopic,
                  ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                  revealMode: effectiveFormatModeValue as BeforeAfterRevealMode,
                }
              : expressAdaptFormatId === 'pov_day_in_life'
                ? {
                    primaryInput: effectiveTopic,
                    ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                    povStyle: effectiveFormatModeValue as PovStyleMode,
                  }
                : expressAdaptFormatId === 'storytelling_minidoc'
                  ? {
                      primaryInput: effectiveTopic,
                      ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                      storyMode: effectiveFormatModeValue as StorytellingMode,
                    }
                  : expressAdaptFormatId === 'tutorial_breakdown'
                    ? {
                        primaryInput: effectiveTopic,
                        ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                        tutorialMode: effectiveFormatModeValue as TutorialMode,
                      }
                    : expressAdaptFormatId === 'listicle_tips'
                      ? {
                          primaryInput: effectiveTopic,
                          ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                          listMode: effectiveFormatModeValue as ListicleMode,
                        }
                      : expressAdaptFormatId === 'split_screen_comparison'
                        ? {
                            primaryInput: effectiveTopic,
                            ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                            comparisonMode: effectiveFormatModeValue as ComparisonMode,
                          }
                        : expressAdaptFormatId === 'street_interview'
                          ? {
                              primaryInput: effectiveTopic,
                              ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                              interviewMode: effectiveFormatModeValue as InterviewMode,
                            }
                          : expressAdaptFormatId === 'skit_character'
                            ? {
                                primaryInput: effectiveTopic,
                                ...(effectiveProof ? { secondaryInput: effectiveProof } : {}),
                                skitMode: effectiveFormatModeValue as SkitMode,
                              }
                            : undefined;

      const payload = buildExpressAdaptRequestPayload({
        profileId,
        referenceReel,
        topic: effectiveTopic,
        optionalProof: effectiveProof,
        keyPoints: effectiveKeyPoints,
        durationSelection: effectiveDurationMode,
        inheritedDurationSec: expressRefSummary.inheritedDurationSec,
        durationSource: expressRefSummary.durationSource,
        deliveryFormat: effectiveDeliveryFormat,
        videoGoal: effectiveVideoGoal,
        creatorDna: resolveLiveCreatorDnaPayload(),
        adaptFormatId: expressAdaptFormatId,
        ...(dynamicFormatInputs ? { formatInputs: dynamicFormatInputs } : {}),
      });

      const res = await aiFetch(
        '/api/scripts/generate-from-brief',
        {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify(payload),
        },
        { disableAutoRetry: true }
      );

      lastHttpStatus = res.status;
      void syncCreditsFromResponse(res);

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        script?: unknown;
        error?: string;
        abortSource?: string;
        violations?: string[];
        refunded?: boolean;
        refundNotice?: string;
      };
      const wasRefunded =
        data?.refunded === true || res.headers.get('X-Credits-Refunded') === 'true';

      if (typeof data?.abortSource === 'string') {
        lastServerAbortSource = data.abortSource;
      }

      if (!res.ok || !data?.script || typeof data.script !== 'object') {
        if (wasRefunded) {
          setGenerateRefundNotice(data?.refundNotice || 'No credits were charged.');
        }
        const detail =
          Array.isArray(data?.violations) && data.violations.length > 0
            ? `${data.error || 'Generation failed validation.'} (${data.violations[0]})`
            : data?.error || 'Could not adapt your script right now. Please try again.';
        throw new Error(detail);
      }

      if (typeof window !== 'undefined') {
        clearBriefDraftFromSession(window.sessionStorage, briefDraftReelId);
      }
      await Promise.resolve(onScriptGenerated(data.script));
      onClose();
    } catch (err) {
      const classified = classifyScriptGenerationError(err, {
        abortSource: generateAbortSourceRef.current,
        serverAbortSource: lastServerAbortSource,
        httpStatus: lastHttpStatus,
      });
      if (classified.suppressBanner) {
        return;
      }
      setGenerateError(classified.userMessage);
    } finally {
      window.clearTimeout(clientTimeoutId);
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      generateAbortSourceRef.current = null;
      isGeneratingRef.current = false;
      setIsGenerating(false);
    }
  };

  const refHandleClean = useMemo(
    () => String(referenceReel?.creatorHandle || '').replace(/^@+/, '').trim(),
    [referenceReel?.creatorHandle]
  );

  const refMetricsLabel = useMemo(
    () => formatViewsLabel(referenceReel?.views, referenceReel?.outlierMultiplier, language, t),
    [referenceReel?.views, referenceReel?.outlierMultiplier, language, t]
  );

  const questionsById = useMemo(() => {
    const map = new Map<string, BriefInterviewQuestion>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const subjectQuestion = questionsById.get('subject');
  const videoGoalQuestion = questionsById.get('video_goal');
  const shootStyleQuestion = questionsById.get('shoot_style');
  const hookAngleQuestion = questionsById.get('hook_angle');
  const extraBaseQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          q.id !== 'subject' &&
          q.id !== 'video_goal' &&
          q.id !== 'shoot_style' &&
          q.id !== 'hook_angle' &&
          q.id !== 'personal_proof'
      ),
    [questions]
  );

  const tabStatus = useMemo(
    () =>
      computeBriefTabStatus({
        answers,
        dynamicQuestions,
        dynamicAnswers,
        structureContract,
        targetDurationSec,
        shootStyle,
        storyAngleKey,
        storyAngleAnswer: activeAngleAnswer,
        endingStyle,
        deliveryTone,
        footageReality,
        mustIncludeLine,
      }),
    [
      answers,
      dynamicQuestions,
      dynamicAnswers,
      structureContract,
      targetDurationSec,
      shootStyle,
      storyAngleKey,
      activeAngleAnswer,
      endingStyle,
      deliveryTone,
      footageReality,
      mustIncludeLine,
    ]
  );

  const shootPresets = useMemo(
    () =>
      shootStyleQuestion?.quickOptions?.length
        ? shootStyleQuestion.quickOptions
        : DEFAULT_DELIVERY_PRESETS,
    [shootStyleQuestion]
  );
  const goalPresets = useMemo(
    () =>
      videoGoalQuestion?.quickOptions?.length
        ? videoGoalQuestion.quickOptions
        : DEFAULT_GOAL_PRESETS,
    [videoGoalQuestion]
  );

  const shootAnswer =
    answers.shoot_style !== undefined ? String(answers.shoot_style) : shootStyle;
  const goalAnswer = String(answers.video_goal || '');
  const isCustomShootVisible =
    showCustomShootInput || isCustomBriefOptionValue(shootAnswer, shootPresets);
  const isCustomGoalVisible =
    showCustomGoalInput || isCustomBriefOptionValue(goalAnswer, goalPresets);

  const suggestedEndingStyle = useMemo(
    () => suggestDefaultEndingStyle(goalAnswer, shootAnswer),
    [goalAnswer, shootAnswer]
  );

  // Auto-select adaptive Story Angle default from Tab 1 Format + Goal unless user manually swapped
  useEffect(() => {
    if (!isOpen || adaptViewMode !== 'advanced' || angleManuallySwappedRef.current) return;
    const nextDefault = resolveDefaultStoryAngleKey(shootAnswer, goalAnswer);
    if (nextDefault !== storyAngleKey) {
      setStoryAngleKey(nextDefault);
      setAnswers((prev) => ({
        ...prev,
        personal_proof: angleDrafts[nextDefault] || '',
      }));
    }
  }, [isOpen, adaptViewMode, shootAnswer, goalAnswer, storyAngleKey, angleDrafts]);

  // Auto-fetch idea-locked Tab 2 slot suggestions OR legacy Tab 2 sparks when entering Tab 2
  const subjectTextForSparks = String(answers.subject || '').trim();
  const hasActiveStructureContract = Boolean(
    structureContract && Array.isArray(structureContract.requiredSlots) && structureContract.requiredSlots.length > 0
  );
  useEffect(() => {
    if (!isOpen || adaptViewMode !== 'advanced' || activeTab !== 'hook_proof') return;
    if (hasActiveStructureContract && structureContract) {
      if (!subjectTextForSparks) {
        setSlotSuggestions({});
        setSlotSuggestionsError(null);
        return;
      }
      const cacheKey = `${structureContract.contractId}::${subjectTextForSparks.toLowerCase()}::${shootAnswer.trim().toLowerCase()}::${goalAnswer.trim().toLowerCase()}`;
      if (lastSlotSuggestionsKeyRef.current === cacheKey) return;
      void fetchDynamicSlotSuggestions({
        idea: subjectTextForSparks,
        contract: structureContract,
        deliveryFormat: shootAnswer,
        videoGoal: goalAnswer,
        targetLength: targetDurationSec,
        forceRefresh: false,
      });
      return;
    }

    const prehydrated = vaultPrehydratedSparksRef.current;
    if (
      prehydrated &&
      prehydrated.storyAngleKey === storyAngleKey &&
      (!subjectTextForSparks ||
        prehydrated.ideaSparks.has(subjectTextForSparks.toLowerCase()))
    ) {
      const cacheKey = `${subjectTextForSparks.toLowerCase()}::${shootAnswer.trim().toLowerCase()}::${goalAnswer.trim().toLowerCase()}::${storyAngleKey}`;
      lastSparksKeyRef.current = cacheKey;
      setIdeaLockedHooks(prehydrated.hookSparks);
      setIdeaLockedAngleSuggestions(prehydrated.angleSparks);
      setTab2SparksError(null);
      return;
    }
    if (!subjectTextForSparks) {
      setIdeaLockedHooks([]);
      setIdeaLockedAngleSuggestions([]);
      setTab2SparksError(null);
      return;
    }
    const cacheKey = `${subjectTextForSparks.toLowerCase()}::${shootAnswer.trim().toLowerCase()}::${goalAnswer.trim().toLowerCase()}::${storyAngleKey}`;
    if (lastSparksKeyRef.current === cacheKey) return;
    void fetchTab2Sparks({
      idea: subjectTextForSparks,
      deliveryFormat: shootAnswer,
      videoGoal: goalAnswer,
      angleKey: storyAngleKey,
      targetLength: targetDurationSec,
      forceRefresh: false,
    });
  }, [
    isOpen,
    adaptViewMode,
    activeTab,
    hasActiveStructureContract,
    structureContract,
    subjectTextForSparks,
    shootAnswer,
    goalAnswer,
    storyAngleKey,
    targetDurationSec,
    fetchTab2Sparks,
    fetchDynamicSlotSuggestions,
  ]);

  const handleRefreshForUpdatedDna = useCallback(async () => {
    const sc = referenceReel?.shortcode;
    setIsRefreshingVaultDna(true);
    try {
      if (sc) {
        void aiFetch(`/api/reels/vault/${encodeURIComponent(sc)}/reanalyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profileId || 'default',
            creatorDna: resolveLiveCreatorDnaPayload(),
          }),
        }).catch(() => null);
      }
      vaultPrehydratedSparksRef.current = null;
      setIsVaultDnaStale(false);
      await fetchBriefQuestions({
        isRefresh: true,
        refreshSparksOnly: Boolean(referenceBlueprint),
      });
    } finally {
      setIsRefreshingVaultDna(false);
    }
  }, [fetchBriefQuestions, profileId, referenceBlueprint, referenceReel?.shortcode, resolveLiveCreatorDnaPayload]);

  if (!isOpen) return null;

  const beatCount =
    referenceBlueprint?.beatSkeleton?.length || referenceBlueprint?.beatRhythm?.length || 0;

  const handleTabStepNext = () => {
    if (activeTab === 'idea') setActiveTab('hook_proof');
    else if (activeTab === 'hook_proof') setActiveTab('beat_details');
  };

  const handleTabStepBack = () => {
    if (activeTab === 'beat_details') setActiveTab('hook_proof');
    else if (activeTab === 'hook_proof') setActiveTab('idea');
  };

  const showAdaptModeSwitcher =
    mode === 'adapt_reference' && Boolean(referenceReel) && modalStage === 'brief';

  const modalTitle =
    modalStage === 'concepts'
      ? t('studio:briefInterview.pickYourScriptDirection')
      : showAdaptModeSwitcher && adaptViewMode === 'express'
        ? expressAdaptProfile.ctaVerb
        : mode === 'adapt_reference'
          ? t('studio:briefInterview.adaptThisFormat')
          : t('studio:briefInterview.buildScriptBrief');

  const handleSafeModalClose = () => {
    if (!isGenerating && !isGeneratingConcepts && !hookBankOpen) {
      handleRequestClose();
    }
  };

  const expressDepthBadgeClass =
    expressRefSummary.depthBadgeKind === 'full_multimodal'
      ? 'bg-[#122D28] border-[#34D399]/40 text-[#6EE7B7]'
      : expressRefSummary.depthBadgeKind === 'transcript_blueprint'
        ? 'bg-[#0E1E24] border-[#2BB3C0]/40 text-[#7DE3ED]'
        : expressRefSummary.depthBadgeKind === 'caption_only'
          ? 'bg-[#191a1f] border-[#38bdf8]/35 text-[#7dd3fc]'
          : 'bg-[#131C24] border-[#293B47] text-[#B8C7CF]';

  const getCopilotFieldHighlightClass = (fieldKey: string) =>
    highlightedCopilotFields[fieldKey]
      ? 'ring-2 ring-white/45 border-white/60 bg-[#1e2028] transition-all duration-300'
      : 'transition-colors duration-300';

  const buildCopilotRequestPayload = (userMessage: string) => {
    const rawDna = resolveLiveCreatorDnaPayload();
    const unifiedDna = resolveUnifiedBriefDnaContext(rawDna);

    const deepAnalysisObj =
      referenceReel?.deepAnalysis && typeof referenceReel.deepAnalysis === 'object'
        ? (referenceReel.deepAnalysis as unknown as Record<string, unknown>)
        : null;
    const hookAnalysisObj =
      deepAnalysisObj?.hook_analysis && typeof deepAnalysisObj.hook_analysis === 'object'
        ? (deepAnalysisObj.hook_analysis as Record<string, unknown>)
        : null;
    const aiBreakdownObj =
      referenceReel?.aiBreakdown && typeof referenceReel.aiBreakdown === 'object'
        ? (referenceReel.aiBreakdown as Record<string, unknown>)
        : null;

    const hookFromDeepAnalysis =
      (typeof hookAnalysisObj?.opening_line === 'string' && hookAnalysisObj.opening_line.trim()) ||
      (typeof aiBreakdownObj?.hookLine === 'string' && aiBreakdownObj.hookLine.trim()) ||
      undefined;
    const hookFormula =
      (typeof hookAnalysisObj?.hook_formula === 'string' && hookAnalysisObj.hook_formula.trim()) ||
      (typeof aiBreakdownObj?.hookFormula === 'string' && aiBreakdownObj.hookFormula.trim()) ||
      undefined;
    const storyStructure =
      (typeof deepAnalysisObj?.story_structure === 'string' && deepAnalysisObj.story_structure.trim()) ||
      (typeof aiBreakdownObj?.storyStructure === 'string' && aiBreakdownObj.storyStructure.trim()) ||
      undefined;
    const pacingNotes =
      (typeof deepAnalysisObj?.pacing_notes === 'string' && deepAnalysisObj.pacing_notes.trim()) ||
      (typeof aiBreakdownObj?.pacingNotes === 'string' && aiBreakdownObj.pacingNotes.trim()) ||
      undefined;
    const rawBeats = Array.isArray(deepAnalysisObj?.beats)
      ? deepAnalysisObj.beats
      : Array.isArray(aiBreakdownObj?.beats)
        ? aiBreakdownObj.beats
        : [];
    const beats = rawBeats
      .slice(0, 6)
      .map((b) => {
        if (typeof b === 'string') return b.trim();
        if (b && typeof b === 'object') {
          const rec = b as Record<string, unknown>;
          const seg = typeof rec.time_range === 'string' ? rec.time_range : typeof rec.label === 'string' ? rec.label : '';
          const desc =
            typeof rec.description === 'string'
              ? rec.description
              : typeof rec.summary === 'string'
                ? rec.summary
                : typeof rec.function === 'string'
                  ? rec.function
                  : '';
          return [seg, desc].filter(Boolean).join(': ').trim();
        }
        return '';
      })
      .filter(Boolean);

    const sourceReel = referenceReel
      ? {
          ...(referenceReel.shortcode ? { shortcode: referenceReel.shortcode } : {}),
          ...(referenceReel.url ? { url: referenceReel.url } : {}),
          ...(referenceReel.title ? { title: referenceReel.title } : {}),
          ...(referenceReel.caption ? { caption: referenceReel.caption } : {}),
          ...(referenceReel.creatorHandle ? { creatorHandle: referenceReel.creatorHandle } : {}),
          ...(referenceReel.videoFormat ? { videoFormat: referenceReel.videoFormat } : {}),
          ...(typeof referenceReel.durationSec === 'number' && referenceReel.durationSec > 0
            ? { durationSeconds: Math.round(referenceReel.durationSec) }
            : expressRefSummary.inheritedDurationSec > 0
              ? { durationSeconds: expressRefSummary.inheritedDurationSec }
              : {}),
          ...(typeof referenceReel.views === 'number' && referenceReel.views > 0
            ? { views: referenceReel.views }
            : {}),
          ...(typeof referenceReel.outlierMultiplier === 'number' &&
          referenceReel.outlierMultiplier > 0
            ? { outlierScore: referenceReel.outlierMultiplier }
            : {}),
          ...(hookFromDeepAnalysis ? { hook: hookFromDeepAnalysis } : {}),
          ...(hookFormula ? { hookFormula } : {}),
          ...(storyStructure ? { storyStructure } : {}),
          ...(pacingNotes ? { pacingNotes } : {}),
          ...(beats.length > 0 ? { beats } : {}),
          ...(referenceReel.transcript
            ? { transcriptSnippet: referenceReel.transcript.slice(0, 1400) }
            : {}),
        }
      : null;

    const creatorDnaPayload = {
      ...(unifiedDna.brandName ? { brandName: unifiedDna.brandName } : {}),
      ...(unifiedDna.handle ? { handle: unifiedDna.handle } : {}),
      ...(unifiedDna.primaryNiche
        ? { primaryNiche: unifiedDna.primaryNiche, niche: unifiedDna.primaryNiche }
        : {}),
      ...(unifiedDna.secondaryNiches.length > 0
        ? { secondaryNiches: unifiedDna.secondaryNiches }
        : {}),
      ...(unifiedDna.audience ? { audience: unifiedDna.audience } : {}),
      ...(unifiedDna.coreOffers ? { coreOffers: unifiedDna.coreOffers } : {}),
      ...(unifiedDna.tone ? { tone: unifiedDna.tone } : {}),
      ...(unifiedDna.voice ? { voice: unifiedDna.voice } : {}),
      ...(expressVideoGoal ? { goal: expressVideoGoal } : {}),
      ...(unifiedDna.gearFormat ? { gearFormat: unifiedDna.gearFormat } : {}),
      ...(unifiedDna.contentOutputLanguage
        ? { contentOutputLanguage: unifiedDna.contentOutputLanguage }
        : {}),
      ...(unifiedDna.tabooWords.length > 0 ? { tabooWords: unifiedDna.tabooWords } : {}),
      ...(unifiedDna.creatorMemoryRules.length > 0
        ? { creatorMemoryRules: unifiedDna.creatorMemoryRules }
        : {}),
    };

    const activeAudioStyle =
      expressAdaptProfile.modeSelector?.id === 'audioMode'
        ? normalizeCopilotAudioStyle(expressFormatModeValue)
        : undefined;
    const activeTutorialMode =
      expressAdaptProfile.modeSelector?.id === 'tutorialMode'
        ? normalizeCopilotTutorialMode(expressFormatModeValue)
        : undefined;
    const modalMode: 'adapt_script' | 'build_shot_list' = isExpressShotList
      ? 'build_shot_list'
      : 'adapt_script';

    const currentBrief: Record<string, string | number | string[]> = {
      ...(expressTopic.trim() ? { expressTopic: expressTopic.trim() } : {}),
      ...(expressProof.trim() ? { expressProof: expressProof.trim() } : {}),
      ...(briefKeyPoints.length > 0 ? { keyPoints: briefKeyPoints } : {}),
      ...(activeAudioStyle ? { audioStyle: activeAudioStyle } : {}),
      ...(activeTutorialMode ? { tutorialMode: activeTutorialMode } : {}),
      ...(expressVideoGoal.trim() ? { expressVideoGoal: expressVideoGoal.trim() } : {}),
      ...(expressDeliveryFormat.trim()
        ? { expressDeliveryFormat: expressDeliveryFormat.trim() }
        : {}),
      ...(answers.subject?.trim() ? { subject: answers.subject.trim() } : {}),
      ...(answers.hook_angle?.trim() ? { hook_angle: answers.hook_angle.trim() } : {}),
      ...(answers.personal_proof?.trim() ? { personal_proof: answers.personal_proof.trim() } : {}),
      ...(answers.video_goal?.trim() ? { video_goal: answers.video_goal.trim() } : {}),
      ...(answers.shoot_style?.trim() || shootStyle.trim()
        ? { shoot_style: (answers.shoot_style || shootStyle).trim() }
        : {}),
      ...((angleDrafts[storyAngleKey] || answers.story_angle || '').trim()
        ? { storyAngleAnswer: (angleDrafts[storyAngleKey] || answers.story_angle || '').trim() }
        : {}),
      ...(mustIncludeLine.trim() ? { mustIncludeLine: mustIncludeLine.trim() } : {}),
      targetDurationSec:
        adaptViewMode === 'express' && expressDurationMode !== 'match_reel'
          ? expressDurationMode
          : targetDurationSec,
    };

    return {
      userMessage,
      history: copilotMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
      mode: adaptViewMode,
      modalMode,
      adaptFormatId: expressAdaptFormatId,
      formatModeValue: expressFormatModeValue,
      ...(activeAudioStyle ? { audioStyle: activeAudioStyle } : {}),
      profileId: profileId || 'default',
      sourceReel,
      creatorDna: Object.keys(creatorDnaPayload).length > 0 ? creatorDnaPayload : null,
      currentBrief,
    };
  };

  const handleSendCopilotMessage = async (overrideText?: string) => {
    const isComposerSend = overrideText === undefined;
    const previousDraft = copilotInput;
    const trimmed = (overrideText ?? copilotInput).trim().slice(0, 800);
    if (!trimmed || copilotLoading) return;

    copilotAbortRef.current?.abort();
    const controller = new AbortController();
    copilotAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 25_000);

    copilotLastSentRef.current = trimmed;
    setCopilotError(null);
    setCopilotLoading(true);
    if (isComposerSend) {
      setCopilotInput('');
    }

    const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setCopilotMessages((prev) => [...prev, { id: userMsgId, role: 'user', text: trimmed }]);

    try {
      const response = await aiFetch('/api/scripts/brief-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCopilotRequestPayload(trimmed)),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        intentMode?: string;
        reply?: string;
        ideaOptions?: BriefCopilotIdeaOption[];
        suggestedPatch?: BriefCopilotPatch | null;
        briefPatch?: BriefCopilotPatch | null;
        followUpChips?: string[];
        suggestedFollowUps?: string[];
        contextUsed?: BriefCopilotContextUsed | null;
        groundedNiche?: string | null;
        error?: string;
        message?: string;
      };

      if (!response.ok || payload.ok === false) {
        const retrySec =
          (payload as { retryAfterSec?: number; retryAfterSeconds?: number }).retryAfterSec ??
          (payload as { retryAfterSeconds?: number }).retryAfterSeconds ??
          (Number(response.headers.get('Retry-After')) || 30);
        const msg =
          response.status === 429
            ? payload.error ||
              payload.message ||
              `Rate limit reached — please wait ${retrySec}s and try again. Your chat and brief are safely kept.`
            : response.status === 401
              ? 'Session expired — sign in again to save/run (your draft is safely kept locally).'
              : payload.error ||
                payload.message ||
                'Ask AI is temporarily unavailable. Your brief is safe — try again.';
        setCopilotError(msg);
        return;
      }

      if (payload.contextUsed && typeof payload.contextUsed === 'object') {
        setCopilotContextUsed({
          hasDna: Boolean(payload.contextUsed.hasDna),
          hasBrainMemory: Boolean(payload.contextUsed.hasBrainMemory),
          hasChannelPulse: Boolean(payload.contextUsed.hasChannelPulse),
        });
      }
      if (typeof payload.groundedNiche === 'string' && payload.groundedNiche.trim()) {
        setCopilotGroundedNiche(payload.groundedNiche.trim());
      }

      // Defense-in-depth client recovery if a server/proxy ever returns raw/truncated JSON inside `reply`
      const rawReply = typeof payload.reply === 'string' ? payload.reply.trim() : '';
      const recovered = rawReply && looksLikeRawJsonLeak(rawReply)
        ? parseBriefCopilotResponse(rawReply, adaptViewMode)
        : null;

      let cleanReply =
        (recovered ? recovered.reply : rawReply) ||
        'Here is a sharper angle you can apply straight to your brief.';
      const ideaOptions = sanitizeCopilotIdeaOptions(
        Array.isArray(payload.ideaOptions) && payload.ideaOptions.length > 0
          ? payload.ideaOptions
          : recovered?.ideaOptions || []
      );
      const rawIncomingPatch =
        payload.briefPatch ?? payload.suggestedPatch ?? recovered?.suggestedPatch ?? null;
      const suggestedPatch = rawIncomingPatch
        ? sanitizeCopilotSuggestedPatch(rawIncomingPatch, adaptViewMode)
        : null;
      const rawChips = Array.isArray(payload.followUpChips)
        ? payload.followUpChips
        : Array.isArray(payload.suggestedFollowUps)
          ? payload.suggestedFollowUps
          : recovered?.followUpChips || [];

      const intentMode =
        typeof payload.intentMode === 'string'
          ? (payload.intentMode as BriefCopilotMessage['intentMode'])
          : recovered?.intentMode;
      const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      let autoApplied = false;
      if (suggestedPatch && ideaOptions.length === 0) {
        const appliedResult = applyPatchToLiveModalState(assistantMsgId, suggestedPatch, {
          autoApply: true,
        });
        autoApplied = appliedResult.hasChanges;
      }

      // Honest Hydration Invariant: never render "I have updated your brief" if no valid patch actually hydrated
      if (!autoApplied && !suggestedPatch && hasBriefUpdateClaimText(cleanReply)) {
        cleanReply = stripFalseBriefUpdateClaimText(cleanReply, language);
      }

      setCopilotMessages((prev) => [
        ...prev,
        {
          id: assistantMsgId,
          role: 'assistant',
          ...(intentMode ? { intentMode } : {}),
          text: cleanReply,
          ideaOptions,
          selectedIdeaIdx: null,
          suggestedPatch,
          followUpChips: rawChips
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .slice(0, 3),
          applied: autoApplied,
          undone: false,
        },
      ]);
    } catch (err) {
      if (isComposerSend && previousDraft.trim()) {
        setCopilotInput((curr) => (curr ? curr : previousDraft));
      }
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      setCopilotError(
        aborted
          ? 'Ask AI timed out. Your brief is safe — tap Retry.'
          : 'Could not reach Ask AI right now. Your brief is safe — tap Retry.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (copilotAbortRef.current === controller) {
        copilotAbortRef.current = null;
      }
      setCopilotLoading(false);
    }
  };

  const handleSelectCopilotIdea = (
    messageId: string,
    ideaIndex: number,
    idea: BriefCopilotIdeaOption
  ) => {
    setCopilotUndoStack((prev) => [
      ...prev,
      {
        messageId,
        expressTopic,
        expressProof,
        expressVideoGoal,
        expressDeliveryFormat,
        expressDurationMode,
        expressFormatModeValue,
        briefKeyPoints: [...briefKeyPoints],
        answers: { ...answers },
        angleDrafts: { ...angleDrafts },
        storyAngleKey,
        mustIncludeLine,
        targetDurationSec,
        shootStyle,
      },
    ]);

    const changedHighlights: Record<string, boolean> = {};
    const cleanTopic = idea.topic.trim();
    if (cleanTopic) {
      setExpressTopic(cleanTopic);
      setAnswers((prev) => ({
        ...prev,
        subject: cleanTopic,
      }));
      changedHighlights.expressTopic = true;
      changedHighlights.subject = true;
    }
    // Rule #19 Safe Proof Handling: show proofPrompt ONLY as a subtle placeholder/helper hint —
    // NEVER copy AI meta-instructions into the saved proof value or overwrite user-typed proof.
    if (idea.proofPrompt?.trim()) {
      setCopilotProofHint(idea.proofPrompt.trim());
    } else {
      setCopilotProofHint(null);
    }

    setGenerateError(null);
    setGenerateRefundNotice(null);
    setCopilotMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, selectedIdeaIdx: ideaIndex, applied: true, undone: false }
          : m
      )
    );

    if (copilotHighlightTimerRef.current !== null) {
      window.clearTimeout(copilotHighlightTimerRef.current);
    }
    setHighlightedCopilotFields(changedHighlights);
    copilotHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightedCopilotFields({});
      copilotHighlightTimerRef.current = null;
    }, 1800);

    if (copilotToastTimerRef.current !== null) {
      window.clearTimeout(copilotToastTimerRef.current);
    }
    setCopilotAppliedToast({ text: t('studio:briefModal.ideaFilledIntoBrief'), messageId });
    copilotToastTimerRef.current = window.setTimeout(() => {
      setCopilotAppliedToast(null);
      copilotToastTimerRef.current = null;
    }, 5000);

    if (isMobileViewport) {
      setMobilePanelTab('brief');
    }
  };

  const applyPatchToLiveModalState = (
    messageId: string,
    patch: BriefCopilotPatch,
    options?: { autoApply?: boolean; suppressMobileSwitch?: boolean }
  ) => {
    const prePatchSnapshot = {
      expressTopic,
      expressProof,
      expressVideoGoal,
      expressDeliveryFormat,
      expressDurationMode,
      expressFormatModeValue,
      briefKeyPoints: [...briefKeyPoints],
      answers: { ...answers },
      angleDrafts: { ...angleDrafts },
      storyAngleKey,
      mustIncludeLine,
      targetDurationSec,
      shootStyle,
    };

    const result = applyBriefCopilotPatchToModalState(prePatchSnapshot, patch, {
      adaptFormatId: expressAdaptFormatId,
    });

    if (!result.hasChanges) {
      return result;
    }

    // Capture exact pre-patch state for instant 1-click Undo
    setCopilotUndoStack((prev) => [
      ...prev,
      {
        messageId,
        ...prePatchSnapshot,
      },
    ]);

    const { nextState, changedHighlights } = result;
    setExpressTopic(nextState.expressTopic);
    setExpressProof(nextState.expressProof);
    setExpressVideoGoal(nextState.expressVideoGoal);
    setExpressDeliveryFormat(nextState.expressDeliveryFormat);
    setExpressDurationMode(nextState.expressDurationMode);
    setExpressFormatModeValue(nextState.expressFormatModeValue);
    setBriefKeyPoints(nextState.briefKeyPoints);
    if (changedHighlights.keyPoints) {
      setShowKeyPointsEditor(true);
    }
    setAnswers(nextState.answers);
    setAngleDrafts(nextState.angleDrafts);
    setMustIncludeLine(nextState.mustIncludeLine);
    setTargetDurationSec(nextState.targetDurationSec);
    setShootStyle(nextState.shootStyle);

    setExpressValidationHint(null);
    setGenerateError(null);
    setGenerateRefundNotice(null);

    if (!options?.autoApply) {
      setCopilotMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, applied: true, undone: false } : m))
      );
    }

    if (copilotHighlightTimerRef.current !== null) {
      window.clearTimeout(copilotHighlightTimerRef.current);
    }
    setHighlightedCopilotFields(changedHighlights);
    copilotHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightedCopilotFields({});
      copilotHighlightTimerRef.current = null;
    }, 1800);

    if (copilotToastTimerRef.current !== null) {
      window.clearTimeout(copilotToastTimerRef.current);
    }
    setCopilotAppliedToast({
      text: options?.autoApply
        ? t('studio:briefCopilot.autoUpdatedBrief')
        : t('studio:briefModal.appliedToBrief'),
      messageId,
    });
    copilotToastTimerRef.current = window.setTimeout(() => {
      setCopilotAppliedToast(null);
      copilotToastTimerRef.current = null;
    }, 5000);

    if (isMobileViewport && !options?.autoApply && !options?.suppressMobileSwitch) {
      setMobilePanelTab('brief');
    }

    return result;
  };

  const handleApplyCopilotPatch = (messageId: string, patch: BriefCopilotPatch) => {
    applyPatchToLiveModalState(messageId, patch, { autoApply: false });
  };

  const handleCopilotTriggerGenerate = () => {
    if (isGeneratingRef.current || isGeneratingConceptsRef.current) return;

    if (adaptViewMode === 'express') {
      if (expressTopic.trim().length >= 2) {
        setExpressValidationHint(null);
        void handleExpressAdaptSubmit();
        return;
      }
      const fallbackPatch = findLatestCopilotHydratablePatch(copilotMessages);
      if (fallbackPatch) {
        const hydrated = applyPatchToLiveModalState(
          `auto-gen-${Date.now()}`,
          fallbackPatch,
          { autoApply: true, suppressMobileSwitch: true }
        );
        if (hydrated.canSubmitExpress) {
          void handleExpressAdaptSubmit(undefined, {
            topic: hydrated.nextState.expressTopic,
            proof: hydrated.nextState.expressProof,
            keyPoints: hydrated.nextState.briefKeyPoints,
            deliveryFormat: hydrated.nextState.expressDeliveryFormat,
            formatModeValue: hydrated.nextState.expressFormatModeValue,
            videoGoal: hydrated.nextState.expressVideoGoal,
            durationMode: hydrated.nextState.expressDurationMode,
          });
          return;
        }
      }
      setExpressValidationHint(t('studio:briefCopilot.fillTopicBeforeGenerate'));
      if (isMobileViewport) {
        setMobilePanelTab('brief');
      }
      window.requestAnimationFrame(() => {
        expressTopicInputRef.current?.focus();
      });
      return;
    }

    if (modalStage === 'concepts') {
      if (scriptConcepts.length > 0) {
        void handleDevelopSelectedConcept();
      }
      return;
    }

    if (canGenerateScript) {
      void handleFetchScriptConcepts({ isRegenerate: false });
      return;
    }

    if (isMobileViewport) {
      setMobilePanelTab('brief');
    }
    setGenerateError(
      generationReadiness.missingHint || t('studio:briefCopilot.fillTopicBeforeGenerate')
    );
  };

  const handleUndoCopilotPatch = (messageId?: string) => {
    setCopilotUndoStack((prev) => {
      if (prev.length === 0) return prev;
      let targetIdx = prev.length - 1;
      if (messageId) {
        const foundIdx = [...prev].reverse().findIndex((s) => s.messageId === messageId);
        if (foundIdx >= 0) targetIdx = prev.length - 1 - foundIdx;
      }
      const snapshot = prev[targetIdx];
      setExpressTopic(snapshot.expressTopic);
      setExpressProof(snapshot.expressProof);
      setExpressVideoGoal(snapshot.expressVideoGoal);
      setExpressDeliveryFormat(snapshot.expressDeliveryFormat);
      setExpressDurationMode(snapshot.expressDurationMode);
      setExpressFormatModeValue(snapshot.expressFormatModeValue);
      setBriefKeyPoints(snapshot.briefKeyPoints);
      setShowKeyPointsEditor(snapshot.briefKeyPoints.length > 0);
      setAnswers(snapshot.answers);
      setAngleDrafts(snapshot.angleDrafts);
      setStoryAngleKey(snapshot.storyAngleKey);
      setMustIncludeLine(snapshot.mustIncludeLine);
      setTargetDurationSec(snapshot.targetDurationSec);
      setShootStyle(snapshot.shootStyle);
      setHighlightedCopilotFields({});
      setCopilotMessages((msgs) =>
        msgs.map((m) =>
          m.id === snapshot.messageId ? { ...m, undone: true, selectedIdeaIdx: null } : m
        )
      );
      return prev.slice(0, targetIdx);
    });
    if (copilotToastTimerRef.current !== null) {
      window.clearTimeout(copilotToastTimerRef.current);
      copilotToastTimerRef.current = null;
    }
    setCopilotAppliedToast(null);
  };

  const copilotCurrentBriefSnapshot: BriefCopilotCurrentBriefSnapshot = {
    expressTopic: expressTopic.trim() || undefined,
    expressProof: expressProof.trim() || undefined,
    moodOrBeat: isExpressShotList ? expressProof.trim() || undefined : undefined,
    expressVideoGoal: expressVideoGoal.trim() || undefined,
    expressDeliveryFormat: expressDeliveryFormat.trim() || undefined,
    audioStyle:
      expressAdaptProfile.modeSelector?.id === 'audioMode'
        ? expressFormatModeValue
        : undefined,
    tutorialMode:
      expressAdaptProfile.modeSelector?.id === 'tutorialMode'
        ? expressFormatModeValue
        : undefined,
    keyPoints: briefKeyPoints,
    subject: answers.subject?.trim() || undefined,
    hook_angle: answers.hook_angle?.trim() || undefined,
    personal_proof: answers.personal_proof?.trim() || undefined,
    video_goal: answers.video_goal?.trim() || undefined,
    shoot_style: (answers.shoot_style || shootStyle).trim() || undefined,
    storyAngleAnswer: (angleDrafts[storyAngleKey] || answers.story_angle || '').trim() || undefined,
    mustIncludeLine: mustIncludeLine.trim() || undefined,
    targetDurationSec:
      adaptViewMode === 'express' && expressDurationMode !== 'match_reel'
        ? expressDurationMode
        : targetDurationSec,
  };

  const handleAddManualKeyPoint = () => {
    const clean = newKeyPointDraft.trim().slice(0, 220);
    if (!clean) return;
    setBriefKeyPoints((prev) => mergeCopilotKeyPoints(prev, [clean], 'append'));
    setNewKeyPointDraft('');
    setShowKeyPointsEditor(true);
    setGenerateError(null);
  };

  const handleUpdateKeyPoint = (idx: number, nextValue: string) => {
    setBriefKeyPoints((prev) => prev.map((pt, i) => (i === idx ? nextValue.slice(0, 220) : pt)));
    setGenerateError(null);
  };

  const handleRemoveKeyPoint = (idx: number) => {
    setBriefKeyPoints((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) setShowKeyPointsEditor(false);
      return next;
    });
  };

  const videoCoreKeyPointsSectionNode = (
    <section
      data-testid="brief-key-points-section"
      className="space-y-2"
    >
      {briefKeyPoints.length === 0 && !showKeyPointsEditor ? (
        <button
          type="button"
          data-testid="brief-key-points-add-trigger"
          disabled={isGenerating}
          onClick={() => setShowKeyPointsEditor(true)}
          className="w-full min-h-[44px] md:min-h-[36px] px-3 py-2 rounded-xl border border-dashed border-white/[0.14] bg-[#111215] hover:border-white/[0.24] text-left text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <span>{t('studio:briefInterview.addKeyPointsOrDetailsFor')}</span>
        </button>
      ) : (
        <div
          data-testid="brief-key-points-container"
          className={`rounded-xl border border-white/[0.10] bg-[#111215] p-3 space-y-2.5 ${getCopilotFieldHighlightClass('keyPoints')}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#f7f8f8]">
              {t('studio:briefInterview.videoCoreKeyPointsDetails')}
            </span>
            {briefKeyPoints.length > 0 && (
              <span
                data-testid="brief-key-points-count-badge"
                className="inline-flex items-center rounded-md border border-[#22c55e]/30 bg-[#22c55e]/12 px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#34d399] tabular-nums"
              >
                {t('studio:plurals.keyPointsLocked', { count: briefKeyPoints.length })}
              </span>
            )}
          </div>

          {briefKeyPoints.length > 0 && (
            <div className="space-y-1.5">
              {briefKeyPoints.map((pt, idx) => (
                <div
                  key={`kp-${idx}`}
                  data-testid={`brief-key-point-row-${idx}`}
                  className="flex items-center gap-1.5"
                >
                  <span className="font-mono text-[11px] text-[#38bdf8] w-5 text-right shrink-0 tabular-nums">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    data-testid={`brief-key-point-input-${idx}`}
                    disabled={isGenerating}
                    value={pt}
                    onKeyDown={preventEnterSubmit}
                    onChange={(e) => handleUpdateKeyPoint(idx, e.target.value)}
                    aria-label={t('studio:auto.keyPoint', { v1: idx + 1 })}
                    className="flex-1 min-w-0 min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#191a1f] border border-white/[0.09] focus:border-[#8b5cf6] focus:outline-none text-base md:text-xs text-[#f7f8f8] leading-snug disabled:opacity-60"
                  />
                  <button
                    type="button"
                    data-testid={`brief-key-point-remove-${idx}`}
                    disabled={isGenerating}
                    aria-label={t('studio:auto.removeKeyPoint', { v1: idx + 1 })}
                    onClick={() => handleRemoveKeyPoint(idx)}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-[#f43f5e]/40 hover:text-[#fb7185] text-[#8a8f98] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {briefKeyPoints.length < 12 && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                data-testid="brief-key-point-new-input"
                disabled={isGenerating}
                value={newKeyPointDraft}
                onChange={(e) => setNewKeyPointDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddManualKeyPoint();
                  }
                }}
                placeholder={t('studio:briefInterview.addARuleStoryBeatOr')}
                className="flex-1 min-w-0 min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#08090a] border border-white/[0.09] focus:border-[#8b5cf6] focus:outline-none text-base md:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] disabled:opacity-60"
              />
              <button
                type="button"
                data-testid="brief-key-point-new-add-btn"
                disabled={isGenerating || !newKeyPointDraft.trim()}
                onClick={handleAddManualKeyPoint}
                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[34px] px-3 rounded-lg bg-[#191a1f] hover:bg-[#23252c] border border-white/[0.12] text-xs font-semibold text-[#f7f8f8] transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:briefInterview.add')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );

  const copilotPanelNode = (
    <ScriptBriefCopilotPanel
      messages={copilotMessages}
      inputValue={copilotInput}
      isLoading={copilotLoading}
      isGenerating={isGenerating || isGeneratingConcepts}
      errorMessage={copilotError}
      canUndo={copilotUndoStack.length > 0}
      mode={adaptViewMode}
      currentBrief={copilotCurrentBriefSnapshot}
      sourceReelHandle={referenceReel?.creatorHandle ?? null}
      contextUsed={copilotContextUsed}
      groundedNiche={copilotGroundedNiche || unifiedBriefDna.nicheDisplayLabel || null}
      onChangeInput={setCopilotInput}
      onSendMessage={handleSendCopilotMessage}
      onTriggerGenerate={handleCopilotTriggerGenerate}
      onSelectIdea={handleSelectCopilotIdea}
      onApplyPatch={handleApplyCopilotPatch}
      onUndoPatch={handleUndoCopilotPatch}
      onRetryLast={
        copilotLastSentRef.current
          ? () => handleSendCopilotMessage(copilotLastSentRef.current)
          : undefined
      }
      onCloseDesktop={() => setCopilotOpen(false)}
      isMobile={isMobileViewport}
    />
  );

  const modalHeaderNode = (
    <div className="space-y-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2.5 min-w-0">
        <div className="min-w-0">
          <h2
            id="script-brief-modal-title"
            className="font-display text-base sm:text-lg font-bold tracking-[-0.02em] text-[#f7f8f8] truncate min-w-0"
          >
            {modalTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="brief-ask-ai-toggle-btn"
            aria-expanded={copilotOpen}
            onClick={() => setCopilotOpen((prev) => !prev)}
            className={`hidden md:inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              copilotOpen
                ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                : 'bg-[#191a1f] border-white/[0.1] text-[#d0d6e0] hover:border-white/[0.22] hover:text-[#f7f8f8]'
            }`}
          >
            <MessageSquare
              className={`w-3 h-3 ${copilotOpen ? 'text-[#08090a]' : 'text-[#7c3aed]'}`}
              aria-hidden="true"
            />
            <span>{t('studio:briefInterview.askAi')}</span>
            {copilotMessages.length > 0 && !copilotOpen && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[#22c55e]"
              />
            )}
          </button>

          {dnaSnapshot && (
            <button
              type="button"
              data-testid="brief-dna-snapshot-pill"
              aria-expanded={showDnaPopover}
              onClick={() => setShowDnaPopover((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[30px] px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showDnaPopover
                  ? 'bg-[#191a1f] border-white/[0.2] text-[#f7f8f8]'
                  : 'bg-[#191a1f] border-white/[0.1] text-[#d0d6e0] hover:border-white/[0.2] hover:text-[#f7f8f8]'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e] shrink-0" aria-hidden="true" />
              <span>{t('studio:briefInterview.dnaActive')}</span>
              {showDnaPopover ? (
                <ChevronUp className="w-3 h-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            aria-label={t('studio:briefInterview.close')}
            data-testid="script-brief-close-btn"
            onClick={handleRequestClose}
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] sm:h-8 sm:w-8 rounded-lg border border-white/[0.1] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showAdaptModeSwitcher && (
        <div
          role="tablist"
          aria-label={t('studio:briefInterview.adaptWorkflowMode')}
          data-testid="adapt-mode-switcher"
          className="grid grid-cols-2 p-1 rounded-xl border border-white/[0.09] bg-[#08090a] gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={adaptViewMode === 'express'}
            data-testid="adapt-mode-express-btn"
            disabled={isGenerating || isGeneratingConcepts}
            onClick={() => handleSwitchAdaptViewMode('express')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              adaptViewMode === 'express'
                ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" aria-hidden="true" />
            <span>{t('studio:briefInterview.expressAdapt')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adaptViewMode === 'advanced'}
            data-testid="adapt-mode-advanced-btn"
            disabled={isGenerating || isGeneratingConcepts}
            onClick={() => handleSwitchAdaptViewMode('advanced')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              adaptViewMode === 'advanced'
                ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
            <span>{t('studio:briefInterview.advancedBrief')}</span>
          </button>
        </div>
      )}
    </div>
  );

  const expressBodyNode = (
    <form
      id="express-adapt-form"
      onSubmit={(e) => void handleExpressAdaptSubmit(e)}
      data-testid="express-adapt-form"
      className="space-y-3 md:space-y-4 pb-8 overflow-x-hidden"
    >
      {/* Compact Reference Formula Header */}
      <section
        aria-label={t('studio:briefInterview.referenceVideoFormula')}
        data-testid="express-reference-header"
        className="rounded-xl border border-white/[0.09] bg-[#191a1f]/60 p-2.5 md:p-3 space-y-2 md:space-y-2.5 overflow-hidden"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-14 rounded-lg bg-[#08090a] border border-white/[0.09] overflow-hidden flex items-center justify-center shrink-0">
            {(() => {
              const proxyThumbUrl = referenceReel?.shortcode
                ? `/api/reels/${encodeURIComponent(referenceReel.shortcode)}/thumb`
                : '';
              const activeRefThumb = expressThumbUsedProxy
                ? proxyThumbUrl
                : expressRefSummary.thumbnailUrl || proxyThumbUrl;
              if (activeRefThumb && !expressThumbFailed) {
                return (
                  <img
                    src={activeRefThumb}
                    alt={referenceReel?.title || t('studio:auto.referenceVideo')}
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (!expressThumbUsedProxy && proxyThumbUrl && proxyThumbUrl !== activeRefThumb) {
                        setExpressThumbUsedProxy(true);
                      } else {
                        setExpressThumbFailed(true);
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                );
              }
              return (
                <div
                  data-testid="express-ref-thumb-fallback"
                  className="w-full h-full flex items-center justify-center bg-[#111215]"
                >
                  <Film className="w-4 h-4 text-[#8a8f98]" aria-hidden="true" />
                </div>
              );
            })()}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                {expressRefSummary.creatorHandle ? (
                  <span className="font-mono text-xs font-semibold text-[#F1F5F6] truncate">
                    @{expressRefSummary.creatorHandle}
                  </span>
                ) : (
                  <span className="font-mono text-xs font-semibold text-[#F1F5F6] truncate">
                    {t('studio:briefInterview.referenceVideo')}
                  </span>
                )}
                {refMetricsLabel && (
                  <span className="font-mono text-[11px] text-[#8CA0AB] tabular-nums">
                    {refMetricsLabel}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="express-format-change-btn"
                aria-expanded={expressShowFormatPicker}
                disabled={isGenerating}
                onClick={() => setExpressShowFormatPicker((prev) => !prev)}
                className="inline-flex items-center justify-center min-h-[34px] md:min-h-[26px] px-2.5 rounded-md border border-white/[0.12] bg-[#08090a] hover:border-white/[0.24] text-[11px] font-semibold text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {expressShowFormatPicker ? t('studio:briefInterview.close') : t('studio:auto.change')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span
                data-testid="express-depth-badge"
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-semibold leading-tight ${expressDepthBadgeClass}`}
              >
                {expressRefSummary.depthBadgeLabel}
              </span>
              <span
                data-testid="express-duration-badge"
                className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#08090a] px-2 py-0.5 font-mono text-[10.5px] text-[#d0d6e0] tabular-nums"
              >
                <Clock className="w-3 h-3 text-[#8a8f98] shrink-0" aria-hidden="true" />
                <span>{expressRefSummary.durationBadgeLabel}</span>
              </span>
              <span
                data-testid="express-format-badge"
                className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#191a1f] px-2 py-0.5 text-[10.5px] font-semibold leading-tight text-[#d0d6e0]"
              >
                <span>{t('studio:briefInterview.format')}{' '}{getAdaptFormatBadgeLabel(expressAdaptFormatId)}</span>
              </span>
            </div>

            {expressShowFormatPicker && (
              <div
                data-testid="express-format-picker"
                role="listbox"
                aria-label={t('studio:briefInterview.chooseAdaptationFormat')}
                className="mt-2 rounded-lg border border-[#223440] bg-[#070B0E] p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8CA0AB]">
                    {t('studio:briefInterview.selectFormat')}{ALL_ADAPT_FORMAT_IDS.length})
                  </span>
                  <span className="text-[10px] text-[#6A7F8B]">
                    {t('studio:briefInterview.adaptsIntakeOutputStructure')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 sm:max-h-none overflow-y-auto pr-0.5">
                  {ALL_ADAPT_FORMAT_IDS.map((fmtId) => {
                    const isSelected = expressAdaptFormatId === fmtId;
                    const fmtLabel = getAdaptFormatBadgeLabel(fmtId);
                    return (
                      <button
                        key={fmtId}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-testid={`express-format-option-${fmtId}`}
                        onClick={() => handleSelectExpressAdaptFormat(fmtId)}
                        className={`flex items-center justify-between gap-2 min-h-[44px] md:min-h-[32px] px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                            : 'bg-[#0C1318] border-[#1B2933] text-[#C6D4DB] hover:border-[#2BB3C0]/50 hover:text-[#F1F5F6]'
                        }`}
                      >
                        <span className="truncate">{fmtLabel}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {expressRefSummary.passiveStatusNote && (
              <p
                data-testid="express-passive-note"
                className="text-[11px] text-[#94A8B4] leading-snug"
              >
                {expressRefSummary.passiveStatusNote}
              </p>
            )}
          </div>
        </div>

        {/* Collapsible Preview Viral Formula Accordion (hidden when reel has zero extracted beats/hook) */}
        {(expressRefSummary.formulaBeats.length > 0 || Boolean(expressRefSummary.hookFormula)) && (
        <div className="pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            data-testid="express-formula-accordion-toggle"
            aria-expanded={expressShowFormula}
            onClick={() => setExpressShowFormula((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 min-h-[44px] md:min-h-[32px] px-2.5 rounded-lg bg-[#080D11] border border-[#1A2630] hover:border-[#2BB3C0]/50 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Layers className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t('studio:briefInterview.previewViralFormula')}
                {expressRefSummary.formulaBeats.length > 0
                  ? ` (${expressRefSummary.formulaBeats.length} beats)`
                  : ''}
              </span>
            </span>
            {expressShowFormula ? (
              <ChevronUp className="w-4 h-4 text-[#8CA0AB] shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#8CA0AB] shrink-0" aria-hidden="true" />
            )}
          </button>

          {expressShowFormula && (
            <div
              data-testid="express-formula-accordion-body"
              className="mt-2 rounded-lg bg-[#070B0E] border border-[#18242C] p-3 space-y-2 text-xs"
            >
              {expressRefSummary.hookFormula && (
                <p className="text-[11px] text-[#7DE3ED] leading-snug pb-2 border-b border-white/[0.06] break-words">
                  <span className="font-semibold text-[#7dd3fc]">{t('studio:briefInterview.hookMechanic')}{' '}</span>
                  {expressRefSummary.hookFormula}
                </p>
              )}
              {expressRefSummary.formulaBeats.length > 0 ? (
                <div className="space-y-1.5">
                  {expressRefSummary.formulaBeats.map((beat, idx) => (
                    <div
                      key={`${beat.timecode}-${idx}`}
                      className="flex items-start justify-between gap-2.5 min-w-0"
                    >
                      <span className="font-mono text-[10.5px] text-[#38bdf8] tabular-nums shrink-0 pt-0.5">
                        {beat.timecode}
                      </span>
                      <div className="min-w-0 flex-1 break-words">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[#F1F5F6] text-[11.5px]">
                            {beat.label}
                          </span>
                          {beat.wordCountEst ? (
                            <span className="rounded px-1 py-0.5 bg-[#123138] border border-[#1D4D57] font-mono text-[10px] text-[#8CC5CE] tabular-nums">
                              ~{beat.wordCountEst}w
                            </span>
                          ) : null}
                        </div>
                        {beat.purpose && (
                          <p className="text-[11px] text-[#9AB0BC] leading-snug mt-0.5 break-words">
                            {beat.purpose}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-[#9AB0BC] leading-relaxed">
                  {t('studio:briefInterview.exactTimestampedBeatsWillBeExtracted')}
                </p>
              )}
            </div>
          )}
        </div>
        )}
      </section>

      {/* Field 1 (Required): Topic / Scene & Location */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="express-topic-input"
            data-testid="express-primary-field-label"
            className="text-sm font-semibold text-[#F1F5F6]"
          >
            {isExpressTalkingHead
              ? t('studio:auto.whatIsYourVideoAbout')
              : expressAdaptProfile.primaryField.label}
          </label>
          <VoiceDictationButton
            compact
            subtle
            label={t('studio:dictation.defaultLabel')}
            disabled={isGenerating}
            className="[&>button]:min-h-[44px] [&>button]:min-w-[44px] md:[&>button]:min-h-0 md:[&>button]:min-w-0"
            onTranscript={(spoken) => {
              setGenerateError(null);
              setGenerateRefundNotice(null);
              setExpressTopic((prev) => appendDictatedTranscript(prev, spoken));
            }}
          />
        </div>

        <textarea
          ref={expressTopicInputRef}
          id="express-topic-input"
          data-testid="express-topic-input"
          rows={4}
          required
          aria-required="true"
          disabled={isGenerating}
          value={expressTopic}
          onChange={(e) => {
            setExpressValidationHint(null);
            setGenerateError(null);
            setGenerateRefundNotice(null);
            setExpressTopic(e.target.value);
          }}
          placeholder={
            isExpressTalkingHead
              ? t('studio:auto.eGWhyMostCreators')
              : expressAdaptProfile.primaryField.placeholder
          }
          className={`w-full min-h-[128px] md:min-h-[76px] px-3.5 py-2.5 text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/70 bg-[#191a1f] border border-white/[0.1] rounded-xl focus:outline-none focus:border-[#7c3aed] disabled:opacity-60 resize-none leading-relaxed ${getCopilotFieldHighlightClass('expressTopic')}`}
        />

        {expressValidationHint && (
          <div
            role="alert"
            data-testid="express-topic-validation-hint"
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.14] bg-[#191a1f] px-3 py-2 text-xs text-[#f7f8f8]"
          >
            <AlertCircle className="w-3.5 h-3.5 text-[#f43f5e] shrink-0" aria-hidden="true" />
            <span>{expressValidationHint}</span>
          </div>
        )}

        {/* 3 lightweight structure-aware + DNA-derived placeholder chips */}
        <div
          data-testid="express-topic-chips"
          className="flex flex-wrap gap-1.5 pr-1 max-w-full"
        >
          {expressTopicChips.map((chip, idx) => {
            const isSelected = expressTopic.trim() === chip;
            return (
              <button
                key={`${idx}-${chip}`}
                type="button"
                data-testid={`express-topic-chip-${idx}`}
                aria-pressed={isSelected}
                disabled={isGenerating}
                onClick={() => {
                  setGenerateError(null);
                  setGenerateRefundNotice(null);
                  setExpressTopic(chip);
                }}
                className={`inline-flex items-center min-h-[44px] md:min-h-[30px] px-3 py-2 md:py-1 rounded-lg border text-[12px] md:text-[11.5px] leading-snug text-left whitespace-normal break-words transition-colors cursor-pointer disabled:opacity-50 max-w-full ${
                  isSelected
                    ? 'border-[#ffffff] bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-[#d0d6e0] hover:text-[#f7f8f8]'
                }`}
              >
                <span>{chip}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Video Core · Key Points & Details */}
      {videoCoreKeyPointsSectionNode}

      {/* Field 2 (Optional): Real Proof / Mood & Story Beat */}
      <section className="space-y-1.5">
        <label
          htmlFor="express-proof-input"
          data-testid="express-secondary-field-label"
          className="block text-sm font-semibold text-[#F1F5F6]"
        >
          {isExpressTalkingHead ? (
            <>
              {t('studio:briefInterview.yourRealProofOrStoryDetail')}{' '}
              <span className="text-xs font-normal text-[#7D939E]">{t('studio:briefInterview.optional')}</span>
            </>
          ) : (
            <>
              {expressAdaptProfile.secondaryField.label.replace(/\s*\([^)]*\)\s*$/, '')}{' '}
              {expressAdaptProfile.secondaryField.optional && (
                <span className="text-xs font-normal text-[#7D939E]">{t('studio:briefInterview.optional')}</span>
              )}
            </>
          )}
        </label>
        <textarea
          id="express-proof-input"
          data-testid="express-proof-input"
          rows={2}
          disabled={isGenerating}
          value={expressProof}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
            }
          }}
          onChange={(e) => {
            setGenerateError(null);
            setGenerateRefundNotice(null);
            setExpressProof(e.target.value);
          }}
          placeholder={
            copilotProofHint
              ? t('studio:auto.ideaCue', { v1: copilotProofHint })
              : isExpressTalkingHead
                ? t('studio:auto.eGAdded25Lb')
                : expressAdaptProfile.secondaryField.placeholder
          }
          className={`w-full min-h-[68px] md:min-h-[46px] px-3.5 py-2.5 text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/70 bg-[#191a1f] border border-white/[0.1] rounded-xl focus:outline-none focus:border-[#7c3aed] disabled:opacity-60 resize-none leading-snug ${getCopilotFieldHighlightClass('expressProof')}`}
        />
        {copilotProofHint && !expressProof.trim() && (
          <p
            data-testid="express-proof-cue-hint"
            className="text-[11px] text-[#8a8f98] leading-snug"
          >
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8] mr-1.5">
              {t('studio:briefInterview.proofCue')}
            </span>
            {copilotProofHint}
          </p>
        )}
      </section>

      {/* Dynamic Format Mode Selector (Cinematic B-Roll, Voiceover + B-Roll, Before / After, POV / Day in the Life) */}
      {expressAdaptProfile.modeSelector && (
        <section
          data-testid={
            expressAdaptProfile.modeSelector.id === 'audioMode'
              ? 'express-audio-mode-selector'
              : 'express-format-mode-selector'
          }
          data-mode-selector-id={expressAdaptProfile.modeSelector.id}
          className="space-y-1.5"
        >
          <span className="block text-xs font-semibold text-[#C6D4DB]">
            {expressAdaptProfile.modeSelector.label}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            {expressAdaptProfile.modeSelector.options.map((opt) => {
              const isSelected = expressFormatModeValue === opt.value;
              const isAudioSelector = expressAdaptProfile.modeSelector?.id === 'audioMode';
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={
                    isAudioSelector
                      ? `express-audio-mode-${opt.value}`
                      : `express-mode-option-${opt.value}`
                  }
                  aria-pressed={isSelected}
                  disabled={isGenerating}
                  onClick={() => {
                    const normalized = normalizeExpressModeAndDeliveryState({
                      adaptFormatId: expressAdaptFormatId,
                      deliveryFormat: expressDeliveryFormat,
                      formatModeValue: opt.value,
                      changedField: 'mode',
                    });
                    setExpressFormatModeValue(normalized.formatModeValue);
                    if (normalized.deliveryFormat && normalized.deliveryFormat !== expressDeliveryFormat) {
                      setExpressDeliveryFormat(normalized.deliveryFormat);
                      setShootStyle(normalized.deliveryFormat);
                      setAnswers((prev) => ({ ...prev, shoot_style: normalized.deliveryFormat }));
                    }
                  }}
                  className={`flex flex-col items-start justify-center min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc]'
                      : 'bg-[#080D11] border-[#1E2E38] text-[#C6D4DB] hover:border-[#324654]'
                  }`}
                >
                  <span className="text-xs font-semibold leading-tight">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Auto-Inherited Settings Strip (Collapsed by Default) */}
      <section
        data-testid="express-settings-strip"
        className={`rounded-xl border border-white/[0.09] bg-[#191a1f]/60 px-3 py-2 space-y-2.5 ${
          highlightedCopilotFields.expressDeliveryFormat ||
          highlightedCopilotFields.expressFormatModeValue ||
          highlightedCopilotFields.audioStyle
            ? 'ring-2 ring-white/45 border-white/60 bg-[#1e2028] transition-all duration-300'
            : 'transition-colors duration-300'
        }`}
      >
        {(() => {
          const canonicalStripState = normalizeExpressModeAndDeliveryState({
            adaptFormatId: expressAdaptFormatId,
            deliveryFormat: expressDeliveryFormat,
            formatModeValue: expressFormatModeValue,
            changedField: 'patch',
          });
          return (
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 text-[11.5px] text-[#d0d6e0] truncate">
                <span>{expressDurationDisplay}</span>
                <span className="mx-1.5 text-[#8a8f98]">·</span>
                <span>
                  {isExpressShotList
                    ? t('studio:auto.cinematicShotList')
                    : localizeFormatDeliveryPreset(canonicalStripState.deliveryFormat)}
                </span>
                <span className="mx-1.5 text-[#8a8f98]">·</span>
                <span>
                  {isExpressShotList
                    ? getCinematicAudioModeLabel(canonicalStripState.formatModeValue as CinematicAudioMode)
                    : expressAdaptProfile.modeSelector
                      ? getFormatModeOptionLabel(expressAdaptFormatId, canonicalStripState.formatModeValue) ||
                        localizeBriefOptionLabel(expressVideoGoal)
                      : localizeBriefOptionLabel(expressVideoGoal)}
                </span>
              </div>
              <button
                type="button"
                data-testid="express-settings-toggle"
                aria-expanded={expressShowSettings}
                disabled={isGenerating}
                onClick={() => setExpressShowSettings((prev) => !prev)}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[30px] md:min-w-0 px-2.5 rounded-lg border border-white/[0.1] bg-[#08090a] hover:border-white/[0.22] text-[11.5px] font-semibold text-[#f7f8f8] shrink-0 transition-colors cursor-pointer disabled:opacity-50"
              >
                {expressShowSettings ? t('studio:filmingMode.done') : t('studio:auto.change')}
              </button>
            </div>
          );
        })()}

        {expressShowSettings && (
          <div
            data-testid="express-settings-panel"
            className="pt-2.5 border-t border-white/[0.06] space-y-3"
          >
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#9EB1BC]">{t('studio:briefInterview.length')}</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="express-duration-match"
                  aria-pressed={expressDurationMode === 'match_reel'}
                  onClick={() => setExpressDurationMode('match_reel')}
                  className={`inline-flex items-center min-h-[44px] md:min-h-[32px] px-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    expressDurationMode === 'match_reel'
                      ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                      : 'bg-[#080D11] border-[#1E2E38] text-[#B8C7CF] hover:border-[#324654]'
                  }`}
                >
                  {expressRefSummary.durationSource === 'default'
                    ? t('studio:auto.matchReelAuto')
                    : t('studio:auto.matchReelS', { v1: expressRefSummary.inheritedDurationSec })}
                </button>
                {BRIEF_DURATION_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`express-duration-${sec}s`}
                    aria-pressed={expressDurationMode === sec}
                    onClick={() => setExpressDurationMode(sec)}
                    className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-0 px-2.5 rounded-lg border font-mono text-xs cursor-pointer transition-colors ${
                      expressDurationMode === sec
                        ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                        : 'bg-[#080D11] border-[#1E2E38] text-[#B8C7CF] hover:border-[#324654]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#9EB1BC]">
                {isExpressDeepVisual ? t('studio:auto.cameraShootStyle') : t('studio:briefInterview.deliveryFormat')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(isExpressTalkingHead
                  ? DEFAULT_DELIVERY_PRESETS
                  : getFormatAdaptProfile(expressAdaptFormatId).deliveryPresets
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={expressDeliveryFormat === preset}
                    onClick={() => {
                      const normalized = normalizeExpressModeAndDeliveryState({
                        adaptFormatId: expressAdaptFormatId,
                        deliveryFormat: preset,
                        formatModeValue: expressFormatModeValue,
                        changedField: 'delivery',
                      });
                      setExpressDeliveryFormat(normalized.deliveryFormat);
                      setShootStyle(normalized.deliveryFormat);
                      setAnswers((prev) => ({ ...prev, shoot_style: normalized.deliveryFormat }));
                      if (normalized.formatModeValue && normalized.formatModeValue !== expressFormatModeValue) {
                        setExpressFormatModeValue(normalized.formatModeValue);
                      }
                    }}
                    className={`inline-flex items-center min-h-[44px] md:min-h-[32px] px-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      expressDeliveryFormat === preset
                        ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                        : 'bg-[#080D11] border-[#1E2E38] text-[#B8C7CF] hover:border-[#324654]'
                    }`}
                  >
                    {localizeFormatDeliveryPreset(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#9EB1BC]">{t('studio:briefInterview.goal')}</span>
              <div className="flex flex-wrap gap-1.5">
                {EXPRESS_GOAL_PRESETS.map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    aria-pressed={expressVideoGoal === goal}
                    onClick={() => setExpressVideoGoal(goal)}
                    className={`inline-flex items-center min-h-[44px] md:min-h-[32px] px-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      expressVideoGoal === goal
                        ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] font-semibold'
                        : 'bg-[#080D11] border-[#1E2E38] text-[#B8C7CF] hover:border-[#324654]'
                    }`}
                  >
                    {localizeBriefOptionLabel(goal)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Latency-Calibrated 4-Stage Progress Bar */}
      <GenerationStepProgress
        flow={expressGenerationFlow}
        active={isGenerating}
        variant="panel"
      />
    </form>
  );

  const dnaDrawerNode = dnaSnapshot && showDnaPopover ? (
    <div
      data-testid="brief-dna-popover"
      className="px-4 sm:px-5 py-3 border-b border-[#18242C] bg-[#0D161C] text-xs space-y-2 shrink-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-[#7DE3ED]">
          {extractCreatorNichePillars({
            primaryNiche: dnaSnapshot.primaryNiche,
            secondaryNiches: dnaSnapshot.secondaryNiches,
          }).join(' · ') || dnaSnapshot.primaryNiche}
        </div>
        <div className="font-mono text-[11px] text-[#8CA0AB]">
          {dnaSnapshot.language} · {dnaSnapshot.activeRulesCount}{' '}{t('studio:briefInterview.rules')}
          {typeof dnaSnapshot.tabooWordsCount === 'number' && dnaSnapshot.tabooWordsCount > 0
            ? ` · ${dnaSnapshot.tabooWordsCount} taboo`
            : ''}
        </div>
      </div>
      {dnaSnapshot.voiceSummary && (
        <p className="text-[11px] text-[#C6D4DB] leading-snug">
          <span className="text-[#7D939E]">{t('studio:briefInterview.voice')}{' '}</span>
          {dnaSnapshot.voiceSummary}
        </p>
      )}
      {dnaSnapshot.gearSummary && (
        <p className="text-[11px] text-[#A8BAC4] leading-snug">
          <span className="text-[#7D939E]">{t('studio:briefInterview.setup')}{' '}</span>
          {dnaSnapshot.gearSummary}
        </p>
      )}
    </div>
  ) : null;

  const advancedNavOrStageBar =
    adaptViewMode === 'express' ? null : modalStage === 'concepts' ? (
      <div
        data-testid="brief-concepts-stage-bar"
        className="px-4 sm:px-5 py-2.5 border-b border-[#18242C] bg-[#0D1419] flex flex-wrap items-center justify-between gap-2.5 shrink-0"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-[#A8BAC4]">
            {t('studio:briefInterview.compareThese3DirectionsFromYour')}
          </p>
          <span className="inline-block font-mono text-[11px] font-semibold text-[#38bdf8]">
            {targetDurationSec}s · {shootStyle} · {getDifficultyLevelOption(difficultyLevel).label}
          </span>
        </div>
        <div
          role="group"
          aria-label={t('studio:briefInterview.outputComplexityLevel')}
          data-testid="brief-concepts-difficulty-switcher"
          className="inline-flex items-center rounded-lg border border-[#1E2E38] bg-[#080D11] p-0.5 shrink-0"
        >
          {DIFFICULTY_LEVEL_OPTIONS.map((opt) => {
            const active = difficultyLevel === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                data-testid={`brief-concepts-difficulty-${opt.key}`}
                disabled={isGenerating || isGeneratingConcepts}
                aria-pressed={active}
                onClick={() => setDifficultyLevel(opt.key)}
                className={`px-2.5 py-1 min-h-[44px] sm:min-h-[30px] rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[#191a1f] text-[#7dd3fc] border border-[#38bdf8]/70'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    ) : (
      <nav
        aria-label={t('studio:briefInterview.briefSteps')}
        className="grid grid-cols-3 border-b border-[#18242C] bg-[#090D11] shrink-0"
      >
        <button
          type="button"
          data-testid="brief-tab-idea"
          onClick={() => setActiveTab('idea')}
          className={`relative flex items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[40px] px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer text-center leading-tight min-w-0 ${
            activeTab === 'idea'
              ? 'text-[#F1F5F6] bg-[#0E151B]'
              : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
          }`}
        >
          {tabStatus.ideaReady ? (
            <>
              <Check
                data-testid="brief-tab-idea-check"
                className="w-3.5 h-3.5 text-[#34D399] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[#34D399] truncate">
                <span className="sm:hidden">{t('studio:briefInterview.n1Idea')}</span>
                <span className="hidden sm:inline">{t('studio:briefInterview.n1IdeaSetup')}</span>
              </span>
            </>
          ) : (
            <>
              <span className="font-mono text-[11px] text-[#38bdf8] shrink-0">1.</span>
              <span className="truncate">
                <span className="sm:hidden">{t('studio:briefInterview.idea')}</span>
                <span className="hidden sm:inline">{t('studio:briefInterview.ideaSetup')}</span>
              </span>
            </>
          )}
          {activeTab === 'idea' && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-0.5 bg-[#ffffff]"
            />
          )}
        </button>

        <button
          type="button"
          data-testid="brief-tab-hook_proof"
          onClick={() => setActiveTab('hook_proof')}
          className={`relative flex items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[40px] px-1.5 sm:px-2 py-2.5 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border-x border-[#141F26] min-w-0 ${
            activeTab === 'hook_proof'
              ? 'text-[#F1F5F6] bg-[#0E151B]'
              : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
          }`}
        >
          {tabStatus.hookProofReady ? (
            <>
              <Check
                data-testid="brief-tab-hook_proof-check"
                className="w-3.5 h-3.5 text-[#34D399] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[#34D399] truncate">
                <span>{t('studio:briefInterview.n2HookProof')}</span>
              </span>
              <span className="font-mono text-[10px] text-[#34D399] shrink-0">
                ({tabStatus.hookProofFilledCount}/{tabStatus.hookProofTotalCount})
              </span>
            </>
          ) : (
            <>
              <span className="truncate">{t('studio:briefInterview.n2HookProof')}</span>
              {tabStatus.hookProofFilledCount > 0 ? (
                <span className="font-mono text-[10px] text-[#7D939E] shrink-0">
                  ({tabStatus.hookProofFilledCount}/{tabStatus.hookProofTotalCount})
                </span>
              ) : (
                <span className="hidden sm:inline text-[10px] text-[#5B707B] shrink-0">
                  {t('studio:briefInterview.optional2')}
                </span>
              )}
            </>
          )}
          {activeTab === 'hook_proof' && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-0.5 bg-[#ffffff]"
            />
          )}
        </button>

        <button
          type="button"
          data-testid="brief-tab-beat_details"
          onClick={() => setActiveTab('beat_details')}
          className={`relative flex items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] sm:min-h-[40px] px-1.5 sm:px-2 py-2.5 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
            activeTab === 'beat_details'
              ? 'text-[#F1F5F6] bg-[#0E151B]'
              : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
          }`}
        >
          <span className="truncate">
            <span className="sm:hidden">{t('studio:briefInterview.n3Polish')}</span>
            <span className="hidden sm:inline">{t('studio:briefInterview.n3PolishBeatMap')}</span>
          </span>
          {tabStatus.polishFilledCount + tabStatus.beatDetailsFilledCount > 0 ? (
            <span className="font-mono text-[10px] text-[#7DE3ED] shrink-0">
              ({tabStatus.polishFilledCount + tabStatus.beatDetailsFilledCount})
            </span>
          ) : (
            <span className="hidden sm:inline text-[10px] text-[#5B707B] shrink-0">
              {t('studio:briefInterview.optional2')}
            </span>
          )}
          {activeTab === 'beat_details' && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-0.5 bg-[#ffffff]"
            />
          )}
        </button>
      </nav>
    );

  const innerContentNode =
    adaptViewMode === 'express' ? (
      <div className={isMobileViewport ? 'overflow-x-hidden' : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4'}>
        {expressBodyNode}
      </div>
    ) : (
      <>
            {/* Stage 2: Interactive 3-Idea Concept Picker */}
            {modalStage === 'concepts' ? (
              <motion.div
                key="brief-stage-concepts"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                data-testid="brief-concepts-picker"
                className={
                  isMobileViewport
                    ? 'overflow-x-hidden space-y-3 pb-4'
                    : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pt-4 pb-6 space-y-4'
                }
              >
                {isGeneratingConcepts ? (
                  <div className="space-y-3.5" data-testid="brief-concepts-loading">
                    <GenerationStepProgress
                      flow="brief_concepts"
                      active={isGeneratingConcepts}
                      variant="panel"
                      badgeText={getDifficultyLevelOption(difficultyLevel).label}
                    />
                    <div className="space-y-2.5">
                      {[0, 1, 2].map((skeletonIdx) => (
                        <motion.div
                          key={skeletonIdx}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 0.72, y: 0 }}
                          transition={{ duration: 0.28, delay: skeletonIdx * 0.08 }}
                          className="rounded-xl border border-[#1B2933] bg-[#0E151B] p-4 space-y-2.5 animate-pulse"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="h-3.5 w-32 rounded bg-[#18252E]" />
                            <div className="h-4 w-4 rounded-full bg-[#18252E]" />
                          </div>
                          <div className="h-4 w-3/4 rounded bg-[#1A2933]" />
                          <div className="h-3 w-full rounded bg-[#142029]" />
                        </motion.div>
                      ))}
                    </div>
                  </div>
                ) : conceptsError ? (
                  <div
                    role="alert"
                    data-testid="brief-concepts-error"
                    className="rounded-xl border border-[#EF4444]/40 bg-[#231013] p-4 space-y-3"
                  >
                    <div className="flex items-start gap-2.5 text-xs text-[#FCA5A5]">
                      <AlertCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[#FECACA]">{t('studio:briefInterview.couldNotGenerateScriptIdeas')}</p>
                          {conceptsRefundNotice && (
                            <span
                              data-testid="brief-concepts-refund-pill"
                              className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-200"
                            >
                              {conceptsRefundNotice}
                            </span>
                          )}
                        </div>
                        <p className="leading-relaxed">{conceptsError}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="brief-concepts-retry-btn"
                        onClick={() => void handleFetchScriptConcepts({ isRegenerate: false })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('studio:briefInterview.tryAgain')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConceptsError(null);
                          setModalStage('brief');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#2C3F4D] bg-[#10181E] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('studio:briefInterview.backToBrief')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Live Multi-Step Progress When Developing Full Script From Selected Concept */}
                    <GenerationStepProgress
                      flow="full_script"
                      active={isGenerating}
                      variant="panel"
                      subtitle={
                        (
                          scriptConcepts.find((c) => c.id === selectedConceptId) ||
                          scriptConcepts[0]
                        )?.title
                      }
                      badgeText={getDifficultyLevelOption(difficultyLevel).label}
                    />

                    <div
                      className={`space-y-2.5 sm:space-y-3 transition-opacity duration-200 ${
                        isGenerating ? 'opacity-45 pointer-events-none' : 'opacity-100'
                      }`}
                    >
                      {scriptConcepts.map((concept, idx) => {
                        const isSelected = (selectedConceptId || scriptConcepts[0]?.id) === concept.id;
                        return (
                          <motion.button
                            key={concept.id || idx}
                            type="button"
                            data-testid={`brief-concept-card-${idx}`}
                            aria-pressed={isSelected}
                            disabled={isGenerating}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.28,
                              delay: idx * 0.06,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            onClick={() => setSelectedConceptId(concept.id)}
                            className={`w-full text-left rounded-xl border p-3 sm:p-4 transition-all cursor-pointer disabled:opacity-60 ${
                              isSelected
                                ? 'bg-[#191a1f] border-[#38bdf8] ring-1 ring-[#38bdf8]/40 shadow-lg '
                                : 'bg-[#0E151B] border-[#1D2B34] hover:border-[#334A59] hover:bg-[#101920]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                                <span
                                  className={`font-mono text-[10.5px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded ${
                                    isSelected
                                      ? 'bg-[#38bdf8] text-[#070B0E]'
                                      : 'bg-[#16222B] text-[#8FA5B2]'
                                  }`}
                                >
                                  0{idx + 1}
                                </span>
                                <span
                                  className={`text-[10.5px] sm:text-[11px] font-semibold uppercase tracking-wider ${
                                    isSelected ? 'text-[#7dd3fc]' : 'text-[#7DE3ED]'
                                  }`}
                                >
                                  {concept.angleTag}
                                </span>
                              </div>
                              <span
                                className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                  isSelected
                                    ? 'bg-[#38bdf8] border-[#38bdf8] text-[#070B0E]'
                                    : 'border-[#324654] bg-[#0A1015]'
                                }`}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />}
                              </span>
                            </div>

                            <h3 className="mt-2 sm:mt-2.5 text-sm sm:text-[15px] font-bold text-[#F1F5F6] leading-snug">
                              {concept.title}
                            </h3>
                            <p className="mt-1 sm:mt-1.5 text-xs text-[#C6D4DB] leading-snug sm:leading-relaxed">
                              {concept.premise}
                            </p>

                            {/* Opening Hook Preview */}
                            <div className="mt-2 sm:mt-3 rounded-lg bg-[#070B0E] border border-[#1B2832] px-2.5 sm:px-3 py-2 sm:py-2.5 space-y-1">
                              <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">
                                {t('studio:briefInterview.openingHookPreview')}
                              </div>
                              <p className="text-xs sm:text-[13px] font-medium text-[#F1F5F6] leading-snug">
                                {t('studio:briefInterview.ldquo')}{concept.openingHook}{t('studio:briefInterview.rdquo')}
                              </p>
                              {concept.visualHookIdea && (
                                <p className="text-[11px] text-[#8CA0AB] leading-snug pt-0.5">
                                  <span className="text-[#7DE3ED] font-medium">{t('studio:briefInterview.openingVisual')}{' '}</span>
                                  {concept.visualHookIdea}
                                </p>
                              )}
                            </div>

                            {/* Story Beat Flow */}
                            {concept.beatOutline.length > 0 && (
                              <div className="mt-2 sm:mt-3 space-y-1 sm:space-y-1.5">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                                  {t('studio:briefInterview.scriptBeatOutline')}
                                </div>
                                <ol className="space-y-0.5 sm:space-y-1">
                                  {concept.beatOutline.map((beat, beatIdx) => (
                                    <li
                                      key={beatIdx}
                                      className="flex items-start gap-2 text-xs text-[#C6D4DB] leading-snug"
                                    >
                                      <span className="font-mono text-[10px] text-[#7DE3ED] mt-0.5 shrink-0">
                                        {beatIdx + 1}.
                                      </span>
                                      <span>{beat}</span>
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            )}

                            {/* Why It Fits Your DNA */}
                            {concept.whyItWorks && (
                              <p className="mt-2 sm:mt-3 pt-2 sm:pt-2.5 border-t border-[#18242D] text-[11px] text-[#92B0BC] leading-snug">
                                <span className="text-[#7DE3ED] font-semibold">{t('studio:briefInterview.whyItFits')}{' '}</span>
                                {concept.whyItWorks}
                              </p>
                            )}
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* Optional Final Direction Tweak before writing the full script */}
                    <div className="pt-1 space-y-1.5">
                      <label
                        htmlFor="brief-concept-refinement-input"
                        className="block text-xs font-semibold text-[#D5DFE4]"
                      >
                        {t('studio:briefInterview.optionalTweakBeforeWritingTheFull')}
                      </label>
                      <input
                        id="brief-concept-refinement-input"
                        data-testid="brief-concept-refinement-input"
                        type="text"
                        disabled={isGenerating}
                        value={conceptRefinementNote}
                        onChange={(e) => setConceptRefinementNote(e.target.value)}
                        placeholder={t('studio:briefInterview.eGMakeTheEndingLoop')}
                        className="w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60"
                      />
                    </div>
                  </>
                )}
              </motion.div>
            ) : (
            /* Scrollable Tab Body */
            <form
              id="script-brief-form"
              onSubmit={handleGenerate}
              className={
                isMobileViewport
                  ? 'space-y-4 overflow-x-hidden pb-2'
                  : 'flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-5'
              }
            >
              <GenerationStepProgress
                flow="full_script"
                active={isGenerating}
                variant="panel"
                badgeText={getDifficultyLevelOption(difficultyLevel).label}
              />
              {/* Inline Error Notice for Sparks Fetch */}
              {questionsError && (
                <div
                  role="status"
                  data-testid="brief-questions-fallback-notice"
                  className="rounded-lg border border-[#38bdf8]/40 bg-[#1B150C] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#7dd3fc]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                    <span className="break-words">{questionsError.message}</span>
                  </div>
                  <button
                    type="button"
                    data-testid="brief-questions-retry-btn"
                    disabled={isLoadingQuestions || isRefreshingQuestions || isGenerating}
                    onClick={() =>
                      void fetchBriefQuestions({
                        isRefresh: questionsError.wasRefresh,
                        refreshSparksOnly: questionsError.wasRefresh && Boolean(referenceBlueprint),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#38bdf8]/50 bg-[#2A1E0E] hover:bg-[#3A2912] text-[11px] font-semibold text-[#7dd3fc] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${
                        isLoadingQuestions || isRefreshingQuestions ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{t('studio:briefInterview.retry')}</span>
                  </button>
                </div>
              )}

              {/* ==================== TAB 1: IDEA ==================== */}
              {activeTab === 'idea' && (
                <div className="space-y-5" data-testid="brief-tabpanel-idea">
                  {/* Calm inline notice when opened while Vault background job is still finishing */}
                  {isAwaitingVaultBackground && (
                    <div
                      data-testid="brief-awaiting-vault-analysis"
                      className="rounded-lg border border-[#38bdf8]/35 bg-[#1B140A] px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#7dd3fc]"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8] shrink-0" />
                      <span>
                        {t('studio:briefInterview.finishingYourVaultDnaAnalysisPre')}
                      </span>
                    </div>
                  )}

                  {/* Crisp 1-line "Why this fits your DNA" callout from Zero-Wait Vault Prep */}
                  {vaultWhyItFits && isVaultInstantHydrated && (
                    <div
                      data-testid="brief-why-fits-dna-callout"
                      className="rounded-lg border border-[#38B27A]/35 bg-[#0D1C17] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <Sparkles
                          className="w-3.5 h-3.5 text-[#38B27A] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <p className="text-[#D8F3E5] leading-snug">
                          <span className="font-semibold text-[#6EE7B7]">
                            {t('studio:briefInterview.whyThisFitsYourDna')}{' '}
                          </span>
                          {vaultWhyItFits}
                        </p>
                      </div>
                      {isVaultDnaStale && (
                        <button
                          type="button"
                          data-testid="brief-refresh-updated-dna-btn"
                          disabled={isRefreshingVaultDna || isGenerating}
                          onClick={() => void handleRefreshForUpdatedDna()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#38bdf8]/50 bg-[#1D150A] hover:bg-[#ffffff] text-[11px] font-semibold text-[#7dd3fc] hover:text-[#0B0E11] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isRefreshingVaultDna ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>
                            {isRefreshingVaultDna ? 'Refreshing...' : t('studio:auto.refreshForUpdatedDna')}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Proven Script Blueprint Pre-Hydration Banner */}
                  {activeBlueprintId && activeBlueprintStructure && (
                    <section
                      aria-label={t('studio:briefInterview.selectedProvenViralScriptBlueprint')}
                      data-testid="brief-proven-blueprint-strip"
                      className="rounded-lg border border-[#38bdf8]/40 bg-[#15120B] overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8] font-semibold">
                              {t('studio:briefInterview.provenBlueprint')}
                            </span>
                            <span className="text-[#64748B]" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-semibold text-[#7dd3fc] truncate">
                              {activeBlueprintName || activeBlueprintStructure.name}
                            </span>
                            <span className="font-mono text-[11px] text-[#94A3B8]">
                              ({activeBlueprintStructure.beats.length}{' '}{t('studio:briefInterview.beats')}
                            </span>
                          </div>
                          {blueprintDnaFitNote && (
                            <p className="text-[11px] text-[#D8F3E5] leading-snug">
                              {blueprintDnaFitNote}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowProvenBlueprintBeats((prev) => !prev)}
                          aria-expanded={showProvenBlueprintBeats}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#38bdf8]/35 bg-[#0B0E11] hover:border-[#38bdf8] text-[11px] font-medium text-[#7dd3fc] cursor-pointer shrink-0"
                        >
                          <Layers className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
                          <span>{t('studio:briefInterview.arc')}</span>
                          {showProvenBlueprintBeats ? (
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {showProvenBlueprintBeats && (
                        <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.06] space-y-1 text-[11px]">
                          {activeBlueprintStructure.beats.map((b) => (
                            <div
                              key={b.index}
                              className="flex items-baseline justify-between gap-2 text-[#CBD5E1]"
                            >
                              <span className="truncate">
                                <span className="font-mono text-[#38bdf8] mr-1.5">{b.index}.</span>
                                <span className="font-medium text-[#F8FAFC]">{b.label}</span>
                                <span className="text-[#94A3B8] ml-1.5">· {b.timeRange}</span>
                              </span>
                              <span className="font-mono text-[10px] text-[#94A3B8] shrink-0">
                                {b.durationPct}%
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Collapsible Reference Blueprint Strip */}
                  {mode === 'adapt_reference' && (
                    <section
                      aria-label={t('studio:briefInterview.referenceReelStructuralBlueprint')}
                      data-testid="brief-reference-blueprint-strip"
                      className="rounded-lg border border-[#1B2831] bg-[#0E1419]"
                    >
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 text-xs text-[#A8BAC4] truncate">
                          {refHandleClean && (
                            <span className="font-semibold text-[#F1F5F6]">@{refHandleClean}</span>
                          )}
                          {refMetricsLabel && (
                            <span className="font-mono tabular-nums text-[11px] text-[#9AB0BC]">
                              {refHandleClean ? ' · ' : ''}
                              {refMetricsLabel}
                            </span>
                          )}
                          {beatCount > 0 && (
                            <span className="font-mono tabular-nums text-[11px] text-[#7D939E]">
                              {refHandleClean || refMetricsLabel ? ' · ' : ''}
                              {beatCount}{' '}{t('studio:briefInterview.beats2')}
                            </span>
                          )}
                          {!referenceBlueprint && isLoadingQuestions && (
                            <span className="ml-2 text-[11px] text-[#7DE3ED]">
                              {t('studio:briefInterview.extractingBlueprint')}
                            </span>
                          )}
                        </div>

                        {referenceBlueprint ? (
                          <button
                            type="button"
                            data-testid="brief-toggle-blueprint-inspector"
                            aria-expanded={showBlueprintInspector}
                            onClick={() => setShowBlueprintInspector((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#22323C] bg-[#0B1116] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer shrink-0"
                          >
                            <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                            <span>{t('studio:briefInterview.blueprint')}</span>
                            {showBlueprintInspector ? (
                              <ChevronUp className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#2BB3C0] shrink-0">
                            {t('studio:briefInterview.structureOnly')}
                          </span>
                        )}
                      </div>

                      {referenceBlueprint && showBlueprintInspector && (
                        <div
                          data-testid="brief-blueprint-inspector-panel"
                          className="px-3.5 pb-3.5 pt-3 border-t border-[#1A2630] space-y-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span
                              data-testid="brief-analysis-depth-badge"
                              className="font-medium text-[#7DE3ED]"
                            >
                              {formatAnalysisDepthBadge(referenceBlueprint.analysisDepth)}
                            </span>
                            <span className="text-[#2BB3C0]">{t('studio:briefInterview.structureOnlyYourVoice')}</span>
                          </div>

                          {referenceBlueprint.whyItWorked && (
                            <p className="text-xs text-[#C6D4DB] leading-relaxed">
                              {referenceBlueprint.whyItWorked}
                            </p>
                          )}

                          {referenceBlueprint.beatRhythm.length > 0 && (
                            <div className="text-[11px] text-[#E2EBEE] leading-relaxed">
                              {referenceBlueprint.beatRhythm.map((beat, idx) => (
                                <React.Fragment key={`${beat}-${idx}`}>
                                  <span className="font-medium">{beat}</span>
                                  {idx < referenceBlueprint.beatRhythm.length - 1 && (
                                    <span className="mx-1.5 text-[#5B707B]" aria-hidden="true">
                                      →
                                    </span>
                                  )}
                                </React.Fragment>
                              ))}
                            </div>
                          )}

                          <div className="pt-2.5 border-t border-[#18232C] grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                            <div className="space-y-1">
                              <div className="font-mono uppercase tracking-wider text-[10px] text-[#38bdf8]">
                                {t('studio:briefInterview.openingHookMechanic')}
                              </div>
                              <p className="font-semibold text-[#F1F5F6]">
                                {referenceBlueprint.hook?.mechanicType ||
                                  referenceBlueprint.hookMechanic}
                              </p>
                              {referenceBlueprint.hook?.firstThreeSecondsAction && (
                                <p className="text-[#A8BAC4] leading-snug">
                                  {referenceBlueprint.hook.firstThreeSecondsAction}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1">
                              <div className="font-mono uppercase tracking-wider text-[10px] text-[#2BB3C0]">
                                {t('studio:briefInterview.visualGrammarPacing')}
                              </div>
                              <p className="text-[#C6D4DB] leading-snug">
                                {referenceBlueprint.visualGrammar?.cutRhythm ||
                                  referenceBlueprint.storytellingAndRetention?.pacingRhythm}
                              </p>
                              {referenceBlueprint.visualGrammar?.framingAndBalance && (
                                <p className="text-[#8CA0AB] leading-snug">
                                  {referenceBlueprint.visualGrammar.framingAndBalance}
                                </p>
                              )}
                            </div>
                          </div>

                          {Array.isArray(referenceBlueprint.beatSkeleton) &&
                            referenceBlueprint.beatSkeleton.length > 0 && (
                              <div className="pt-2.5 border-t border-[#18232C] space-y-1.5 text-[11px]">
                                <div className="font-mono uppercase tracking-wider text-[10px] text-[#7DE3ED]">
                                  {t('studio:briefInterview.orderedBeatSkeleton')}{referenceBlueprint.beatSkeleton.length}{' '}
                                  {t('studio:briefInterview.beats3')}
                                </div>
                                <div className="divide-y divide-[#152028]">
                                  {referenceBlueprint.beatSkeleton.map((b) => (
                                    <div
                                      key={`skeleton-${b.index}-${b.label}`}
                                      className="flex items-baseline justify-between gap-3 py-1"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-mono text-[#7D939E] mr-1.5">
                                          {b.index}.
                                        </span>
                                        <span className="font-semibold text-[#E6F1F5]">
                                          {b.label}
                                        </span>
                                        <span className="text-[#9AB0BC] ml-1.5">
                                          — {b.purpose}
                                        </span>
                                      </div>
                                      <span className="font-mono tabular-nums text-[10px] text-[#7DE3ED] shrink-0">
                                        {Math.round((b.durationRatio || 0) * 100)}%
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                          {referenceBlueprint.cta?.type && (
                            <div className="pt-2 border-t border-[#18232C] text-[11px]">
                              <span className="font-mono uppercase tracking-wider text-[10px] text-[#38bdf8] mr-2">
                                {t('studio:briefInterview.ctaPattern')}
                              </span>
                              <span className="text-[#E2EBEE] font-medium">
                                {referenceBlueprint.cta.type}
                              </span>
                              {referenceBlueprint.cta.wordingPattern && (
                                <span className="text-[#9AB0BC] ml-1.5">
                                  · {referenceBlueprint.cta.wordingPattern}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Custom Script / Reference Structure Compiler (optional in from_scratch mode) */}
                  {mode === 'from_scratch' && !activeBlueprintId && (
                    <section
                      aria-label={t('studio:briefInterview.customScriptOrReferenceStructure')}
                      data-testid="brief-custom-structure-section"
                      className="rounded-lg border border-[#1B2831] bg-[#0C1318] overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2 text-xs">
                          <Layers className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                          {structureContract?.sourceType === 'custom_reference' ? (
                            <span className="text-[#7dd3fc] font-medium truncate">
                              {t('studio:briefInterview.customContract')}{' '}{structureContract.structureName} ({structureContract.beatPlan.length}{' '}{t('studio:briefInterview.beats')}
                            </span>
                          ) : (
                            <span className="text-[#B8C7CF]">
                              {t('studio:briefInterview.haveAWinningScriptOrOutline')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {structureContract?.sourceType === 'custom_reference' && (
                            <button
                              type="button"
                              data-testid="brief-clear-custom-structure-btn"
                              disabled={isGenerating || isCompilingStructure}
                              onClick={() => {
                                latestStructureContractRef.current = null;
                                setStructureContract(null);
                                setSlotSuggestions({});
                                lastSlotSuggestionsKeyRef.current = '';
                                void latestFetchQuestionsRef.current({
                                  isRefresh: false,
                                  refreshSparksOnly: true,
                                  structureContractOverride: null,
                                });
                              }}
                              className="text-[11px] font-medium text-[#9EB1BC] hover:text-[#F1F5F6] cursor-pointer"
                            >
                              {t('studio:briefInterview.clear')}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="brief-toggle-custom-structure-btn"
                            disabled={isGenerating || isCompilingStructure}
                            onClick={() => setShowCustomStructureCompiler((prev) => !prev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#22323C] bg-[#090E13] hover:border-[#38bdf8]/60 text-[11px] font-medium text-[#7dd3fc] cursor-pointer"
                          >
                            <span>
                              {showCustomStructureCompiler
                                ? t('studio:desktopCanvas.hide')
                                : structureContract?.sourceType === 'custom_reference'
                                  ? t('studio:auto.editStructure')
                                  : t('studio:auto.useCustomScriptReference')}
                            </span>
                          </button>
                        </div>
                      </div>

                      {showCustomStructureCompiler && (
                        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[#16212A] space-y-2.5">
                          <label
                            htmlFor="brief-custom-structure-input"
                            className="block text-[11px] text-[#9EB1BC]"
                          >
                            {t('studio:briefInterview.pasteAnySampleScriptTranscriptOr')}
                          </label>
                          <textarea
                            id="brief-custom-structure-input"
                            data-testid="brief-custom-structure-textarea"
                            rows={3}
                            disabled={isGenerating || isCompilingStructure}
                            value={customStructureInput}
                            onChange={(e) => {
                              setCompileStructureError(null);
                              setCustomStructureInput(e.target.value);
                            }}
                            placeholder={t('studio:briefInterview.eG1PatternInterruptClaim')}
                            className="w-full px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 resize-y leading-snug"
                          />
                          {compileStructureError && (
                            <p
                              role="alert"
                              className="text-[11px] text-[#FCA5A5]"
                            >
                              {compileStructureError}
                            </p>
                          )}
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              data-testid="brief-compile-custom-structure-btn"
                              disabled={
                                isGenerating ||
                                isCompilingStructure ||
                                customStructureInput.trim().length < 15
                              }
                              onClick={() =>
                                void compileStructureFromSource({
                                  sourceType: 'custom_reference',
                                  customStructureText: customStructureInput.trim(),
                                  refreshIdeaSparks: true,
                                })
                              }
                              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E] text-xs font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              {isCompilingStructure ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  <span>{t('studio:briefInterview.compilingStructure')}</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('studio:briefInterview.compileStructure')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* Story Concept (Required) — immediately interactive even while sparks load */}
                  {(() => {
                    const currentSubject = String(answers.subject || '');
                    const subjectOptions = subjectQuestion?.quickOptions ?? [];
                    const progressive = sliceProgressiveOptions(
                      subjectOptions,
                      Boolean(expandedSparkGroups.subject),
                      currentSubject,
                      4
                    );
                    const handleChipSelect = (chip: string) => {
                      if (subjectQuestion) {
                        handleSelectChip(subjectQuestion, chip);
                      } else {
                        handleTextAnswerChange('subject', currentSubject.trim() === chip.trim() ? '' : chip);
                      }
                    };
                    return (
                      <section
                        data-testid="brief-question-subject"
                        className="space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-[#F1F5F6]">
                              {t('studio:briefInterview.ideaSparks')}
                            </span>
                            <span className="text-[11px] font-medium text-[#fb7185]">
                              {t('studio:briefInterview.required')}
                            </span>
                          </div>

                          <button
                            type="button"
                            data-testid="brief-refresh-sparks-btn"
                            disabled={
                              isLoadingQuestions || isRefreshingQuestions || isGenerating
                            }
                            onClick={() =>
                              void fetchBriefQuestions({
                                isRefresh: true,
                                refreshSparksOnly: true,
                              })
                            }
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-md border border-[#22323C] bg-[#0E161C] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${
                                isRefreshingQuestions ? 'animate-spin' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {isRefreshingQuestions ? 'Refreshing...' : t('studio:auto.refreshSparks')}
                            </span>
                          </button>
                        </div>

                        <p
                          data-testid="brief-premise-prompt-question"
                          className="text-xs text-[#9EB1BC] leading-relaxed"
                        >
                          {structureContract?.premisePromptQuestion ||
                            subjectQuestion?.prompt ||
                            t('studio:auto.whatCoreTopicStoryOr')}
                        </p>

                        {isLoadingQuestions ? (
                          <div
                            data-testid="brief-questions-skeleton"
                            className="space-y-2 py-0.5"
                            aria-busy="true"
                          >
                            <div className="flex items-center gap-2 text-xs text-[#7DE3ED]">
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]"
                                aria-hidden="true"
                              />
                              <span>{t('studio:briefInterview.tailoringIdeaSparksToYourCreator')}</span>
                            </div>
                            {[1, 2].map((row) => (
                              <div
                                key={row}
                                className="h-9 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                              />
                            ))}
                          </div>
                        ) : (
                          progressive.visibleOptions.length > 0 && (
                            <div className="space-y-1.5">
                              {progressive.visibleOptions.map((chip) => {
                                const selected = currentSubject.trim() === chip.trim();
                                return (
                                  <button
                                    key={chip}
                                    type="button"
                                    disabled={isGenerating}
                                    onClick={() => handleChipSelect(chip)}
                                    aria-pressed={selected}
                                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                      selected
                                        ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                        : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                    }`}
                                  >
                                    <span className="leading-snug">{chip}</span>
                                    {selected && (
                                      <Check
                                        className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                );
                              })}

                              {subjectOptions.length > 4 && (
                                <button
                                  type="button"
                                  data-testid="brief-sparks-toggle-subject"
                                  onClick={() =>
                                    setExpandedSparkGroups((prev) => ({
                                      ...prev,
                                      subject: !progressive.isExpanded,
                                    }))
                                  }
                                  className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                                >
                                  {progressive.isExpanded
                                    ? t('studio:auto.showFewerIdeas')
                                    : t('studio:plurals.showMoreIdeas', { count: progressive.hiddenCount })}
                                </button>
                              )}
                            </div>
                          )
                        )}

                        <div className="space-y-1.5 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor="brief-input-subject"
                              className="block text-xs font-medium text-[#C6D4DB]"
                            >
                              {t('studio:briefInterview.yourVideoIdea')}{' '}
                              <span className="text-[#7D939E] font-normal">
                                {t('studio:briefInterview.pickASparkAboveOrWrite')}
                              </span>
                            </label>
                            <VoiceDictationButton
                              compact
                              subtle
                              label={t('studio:dictation.defaultLabel')}
                              disabled={isGenerating}
                              onTranscript={(spoken) =>
                                handleTextAnswerChange(
                                  'subject',
                                  appendDictatedTranscript(currentSubject, spoken)
                                )
                              }
                            />
                          </div>
                          <textarea
                            id="brief-input-subject"
                            rows={2}
                            aria-required="true"
                            disabled={isGenerating}
                            value={currentSubject}
                            onChange={(e) => handleTextAnswerChange('subject', e.target.value)}
                            placeholder={
                              structureContract?.premisePlaceholder ||
                              t('studio:auto.describeTheSpecificMomentRealization')
                            }
                            className={`w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 resize-none leading-snug ${getCopilotFieldHighlightClass('subject')}`}
                          />
                        </div>
                      </section>
                    );
                  })()}

                  {/* Video Core · Key Points & Details */}
                  {videoCoreKeyPointsSectionNode}

                  {/* Quick Setup Strip */}
                  <section
                    aria-label={t('studio:briefInterview.quickSetupOptions')}
                    className="pt-4 border-t border-[#1A2630] space-y-4"
                  >
                    {/* Target Length */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                          <Clock className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                          <span>{t('studio:briefInterview.targetLength')}</span>
                          <span className="text-[11px] font-medium text-[#fb7185]">{t('studio:briefInterview.required')}</span>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#8CA0AB]">
                          ~{Math.round(targetDurationSec * 2.4)}{' '}{t('studio:briefInterview.words')}
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        {BRIEF_DURATION_OPTIONS.map((sec) => {
                          const active = targetDurationSec === sec;
                          return (
                            <button
                              key={sec}
                              type="button"
                              data-testid={`brief-duration-${sec}s`}
                              disabled={isGenerating}
                              aria-pressed={active}
                              onClick={() => {
                                setGenerateError(null);
                                durationTouchedRef.current = true;
                                setTargetDurationSec(sec);
                              }}
                              className={`py-2 rounded-lg font-mono tabular-nums text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                active
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-bold'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {sec}s
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Delivery Format */}
                    <div
                      data-testid="brief-question-shoot_style"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                          <span>{t('studio:briefInterview.deliveryFormat')}</span>
                          <span className="text-[11px] font-medium text-[#fb7185]">{t('studio:briefInterview.required')}</span>
                        </span>
                        <button
                          type="button"
                          data-testid="brief-custom-shoot-toggle"
                          disabled={isGenerating}
                          onClick={() => setShowCustomShootInput((prev) => !prev)}
                          className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] cursor-pointer"
                        >
                          {isCustomShootVisible ? t('studio:auto.hideCustom') : t('studio:auto.custom2')}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {shootPresets.map((preset) => {
                          const selected = shootAnswer.trim() === preset.trim();
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() => {
                                if (shootStyleQuestion) {
                                  handleSelectChip(shootStyleQuestion, preset);
                                } else {
                                  handleTextAnswerChange(
                                    'shoot_style',
                                    selected ? '' : preset
                                  );
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{localizeFormatDeliveryPreset(preset)}</span>
                            </button>
                          );
                        })}
                      </div>

                      {isCustomShootVisible && (
                        <input
                          id="brief-input-shoot_style"
                          type="text"
                          disabled={isGenerating}
                          value={shootAnswer}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) =>
                            handleTextAnswerChange('shoot_style', e.target.value)
                          }
                          placeholder={t('studio:briefInterview.typeACustomDeliveryFormat')}
                          className="w-full px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60"
                        />
                      )}
                    </div>

                    {/* Video Goal */}
                    <div
                      data-testid="brief-question-video_goal"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                          <span>{t('studio:briefInterview.videoGoal')}</span>
                          <span className="text-[11px] font-medium text-[#fb7185]">{t('studio:briefInterview.required')}</span>
                        </span>
                        <button
                          type="button"
                          data-testid="brief-custom-goal-toggle"
                          disabled={isGenerating}
                          onClick={() => setShowCustomGoalInput((prev) => !prev)}
                          className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] cursor-pointer"
                        >
                          {isCustomGoalVisible ? t('studio:auto.hideCustom') : t('studio:auto.custom2')}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {goalPresets.map((preset) => {
                          const selected = goalAnswer.trim() === preset.trim();
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() => {
                                if (videoGoalQuestion) {
                                  handleSelectChip(videoGoalQuestion, preset);
                                } else {
                                  handleTextAnswerChange(
                                    'video_goal',
                                    selected ? '' : preset
                                  );
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{localizeBriefOptionLabel(preset)}</span>
                            </button>
                          );
                        })}
                      </div>

                      {isCustomGoalVisible && (
                        <input
                          id="brief-input-video_goal"
                          type="text"
                          disabled={isGenerating}
                          value={goalAnswer}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) =>
                            handleTextAnswerChange('video_goal', e.target.value)
                          }
                          placeholder={t('studio:briefInterview.typeACustomVideoGoal')}
                          className="w-full px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60"
                        />
                      )}
                    </div>

                    {/* Difficulty Level / Output Complexity */}
                    <div
                      data-testid="brief-difficulty-selector"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                          <Layers className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                          <span>{t('studio:briefInterview.difficultyLevel')}</span>
                        </span>
                        <span className="text-[11px] text-[#8CA0AB]">
                          {getDifficultyLevelOption(difficultyLevel).tagline}
                        </span>
                      </div>

                      <div
                        role="group"
                        aria-label={t('studio:briefInterview.difficultyLevel2')}
                        className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                      >
                        {DIFFICULTY_LEVEL_OPTIONS.map((opt) => {
                          const selected = difficultyLevel === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              data-testid={`brief-difficulty-${opt.key}`}
                              disabled={isGenerating || isGeneratingConcepts}
                              aria-pressed={selected}
                              onClick={() => {
                                setGenerateError(null);
                                setDifficultyLevel(opt.key);
                              }}
                              className={`text-left rounded-lg border p-2.5 min-h-[44px] transition-colors cursor-pointer disabled:opacity-50 space-y-1 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc]'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-semibold">
                                  {opt.label}
                                </span>
                                {selected ? (
                                  <Check
                                    className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <span className="font-mono text-[10px] text-[#7D939E]">
                                    {opt.shortLabel}
                                  </span>
                                )}
                              </div>
                              <p
                                className={`text-[11px] leading-snug ${
                                  selected ? 'text-[#7dd3fc]' : 'text-[#8CA0AB]'
                                }`}
                              >
                                {opt.summary}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {/* ==================== TAB 2: STRUCTURE SLOTS / LEGACY HOOK & ENGINE ==================== */}
              {activeTab === 'hook_proof' && (
                <div className="space-y-5" data-testid="brief-tabpanel-hook_proof">
                  {hasActiveStructureContract && structureContract ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p
                          data-testid="brief-structure-slots-subheader"
                          className="text-xs text-[#C6D4DB]"
                        >
                          <span className="font-semibold text-[#38bdf8]">
                            {structureContract.structureName}
                          </span>{' '}
                          {t('studio:briefInterview.optionalStoryIngredientsAiAutoFills')}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {subjectTextForSparks && (
                            <span
                              data-testid="brief-idea-locked-badge"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E1E24] border border-[#2BB3C0]/35 text-[10px] font-medium text-[#7DE3ED] max-w-full truncate"
                            >
                              <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{t('studio:briefInterview.lockedToYourTab1Idea')}</span>
                            </span>
                          )}
                          {subjectTextForSparks && (
                            <button
                              type="button"
                              data-testid="brief-refresh-slot-suggestions-btn"
                              disabled={
                                isLoadingSlotSuggestions ||
                                isRefreshingSlotSuggestions ||
                                isGenerating
                              }
                              onClick={() =>
                                void fetchDynamicSlotSuggestions({
                                  idea: subjectTextForSparks,
                                  contract: structureContract,
                                  deliveryFormat: shootAnswer,
                                  videoGoal: goalAnswer,
                                  targetLength: targetDurationSec,
                                  forceRefresh: true,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0E161C] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  isLoadingSlotSuggestions || isRefreshingSlotSuggestions
                                    ? 'animate-spin'
                                    : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>{t('studio:briefInterview.refreshSlots')}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {!subjectTextForSparks && (
                        <div
                          data-testid="brief-tab2-needs-idea-notice"
                          className="rounded-lg border border-[#38bdf8]/35 bg-[#19130B] px-3 py-2 text-xs text-[#7dd3fc] flex items-center justify-between gap-2"
                        >
                          <span>
                            {t('studio:briefInterview.addYourVideoIdeaInStep')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('idea')}
                            className="text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer shrink-0"
                          >
                            {t('studio:briefInterview.goToStep1')}
                          </button>
                        </div>
                      )}

                      {slotSuggestionsError && (
                        <div
                          role="status"
                          data-testid="brief-slot-suggestions-error"
                          className="rounded-lg border border-[#38bdf8]/35 bg-[#1B150C] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#7dd3fc]"
                        >
                          <span>{slotSuggestionsError}</span>
                          {subjectTextForSparks && (
                            <button
                              type="button"
                              onClick={() =>
                                void fetchDynamicSlotSuggestions({
                                  idea: subjectTextForSparks,
                                  contract: structureContract,
                                  deliveryFormat: shootAnswer,
                                  videoGoal: goalAnswer,
                                  targetLength: targetDurationSec,
                                  forceRefresh: true,
                                })
                              }
                              disabled={
                                isLoadingSlotSuggestions ||
                                isRefreshingSlotSuggestions ||
                                isGenerating
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#38bdf8]/50 bg-[#2A1E0E] hover:bg-[#3A2912] text-[11px] font-semibold text-[#7dd3fc] cursor-pointer shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              <span>{t('studio:briefInterview.retry')}</span>
                            </button>
                          )}
                        </div>
                      )}

                      <div className="divide-y divide-[#1A2630] space-y-4">
                        {structureContract.requiredSlots.map((slot, slotIdx) => {
                          const slotVal = readSlotAnswerFromState(slot, answers, dynamicAnswers);
                          const chips = slotSuggestions[slot.slotId] || [];
                          const progressive = sliceProgressiveOptions(
                            chips,
                            Boolean(expandedSparkGroups[`slot:${slot.slotId}`]),
                            slotVal,
                            4
                          );
                          const slotInputId = `brief-slot-input-${slot.slotId}`;
                          const powersLabel =
                            slot.powersBeats.length === 1
                              ? `Powers Beat ${slot.powersBeats[0]}`
                              : `Powers Beats ${slot.powersBeats.join(', ')}`;

                          return (
                            <section
                              key={slot.slotId}
                              data-testid={`brief-contract-slot-${slot.slotId}`}
                              className={`${slotIdx === 0 ? '' : 'pt-4'} space-y-2.5`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <label
                                    htmlFor={slotInputId}
                                    className="text-sm font-semibold text-[#F1F5F6]"
                                  >
                                    {slot.label}
                                  </label>
                                  <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#1B150C] border border-[#38bdf8]/35 text-[#7dd3fc]">
                                    {powersLabel}
                                  </span>
                                  <span className="text-[11px] font-medium text-[#7D939E]">
                                    {t('studio:briefInterview.optional3')}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <VoiceDictationButton
                                    compact
                                    subtle
                                    label={t('studio:dictation.defaultLabel')}
                                    disabled={isGenerating}
                                    onTranscript={(spoken) =>
                                      handleSlotAnswerChange(
                                        slot,
                                        appendDictatedTranscript(slotVal, spoken)
                                      )
                                    }
                                  />

                                  {slot.isHookSlot && effectiveHookMode === 'hook_bank' && (
                                    <span
                                      data-testid="brief-hook-bank-active-badge"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#10272E] border border-[#2BB3C0]/45 text-[10px] font-semibold text-[#7DE3ED]"
                                    >
                                      <Bookmark className="w-2.5 h-2.5" aria-hidden="true" />
                                      {t('studio:briefInterview.hookBank')}
                                    </span>
                                  )}

                                  {slot.isHookSlot &&
                                    effectiveHookMode !== 'reference_default' &&
                                    mode === 'adapt_reference' && (
                                      <button
                                        type="button"
                                        data-testid="brief-reset-reference-hook-btn"
                                        disabled={isGenerating}
                                        onClick={handleResetToReferenceHook}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0B1217] hover:border-[#38bdf8]/60 text-[11px] text-[#B8C7CF] hover:text-[#7dd3fc] transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('studio:briefInterview.resetHook')}</span>
                                      </button>
                                    )}

                                  {slot.isHookSlot && (
                                    <button
                                      type="button"
                                      data-testid="brief-open-hook-bank-btn"
                                      disabled={isGenerating}
                                      onClick={() => setHookBankOpen(true)}
                                      className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded-md border border-[#2BB3C0]/55 bg-[#0E2329] hover:bg-[#13313A] text-[11px] font-semibold text-[#8CE9F2] transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      <Bookmark className="w-3 h-3" aria-hidden="true" />
                                      <span>{t('studio:briefInterview.openHookBank')}</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              <p className="text-xs text-[#9EB1BC] leading-relaxed">
                                {slot.question}
                              </p>

                              {slot.isHookSlot &&
                                mode === 'adapt_reference' &&
                                effectiveHookMode === 'reference_default' && (
                                  <div
                                    data-testid="brief-reference-hook-default-indicator"
                                    className="flex items-center gap-1.5 text-[11px] text-[#8CC5CE]"
                                  >
                                    <Sparkles
                                      className="w-3 h-3 text-[#2BB3C0] shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {t('studio:briefInterview.referenceHookRule')}{' '}{structureContract.beat1HookRule}
                                    </span>
                                  </div>
                                )}

                              {subjectTextForSparks &&
                              isLoadingSlotSuggestions &&
                              progressive.visibleOptions.length === 0 ? (
                                <div
                                  data-testid={`brief-slot-skeleton-${slot.slotId}`}
                                  className="space-y-1.5"
                                  aria-busy="true"
                                >
                                  {[1, 2, 3].map((idx) => (
                                    <div
                                      key={`slot-skel-${slot.slotId}-${idx}`}
                                      className="h-9 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                                    />
                                  ))}
                                </div>
                              ) : (
                                progressive.visibleOptions.length > 0 && (
                                  <div className="space-y-1.5">
                                    {progressive.visibleOptions.map((chip) => {
                                      const selected = slotVal.trim() === chip.trim();
                                      return (
                                        <button
                                          key={chip}
                                          type="button"
                                          disabled={isGenerating}
                                          onClick={() =>
                                            handleSlotAnswerChange(slot, selected ? '' : chip)
                                          }
                                          aria-pressed={selected}
                                          className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                            selected
                                              ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                              : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                          }`}
                                        >
                                          <span className="leading-snug">{chip}</span>
                                          {selected && (
                                            <Check
                                              className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                              aria-hidden="true"
                                            />
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )
                              )}

                              <textarea
                                id={slotInputId}
                                data-testid={`brief-slot-textarea-${slot.slotId}`}
                                rows={2}
                                disabled={isGenerating}
                                value={slotVal}
                                onChange={(e) => handleSlotAnswerChange(slot, e.target.value)}
                                placeholder={slot.placeholder}
                                className="w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 resize-none leading-snug"
                              />
                            </section>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p
                          data-testid="brief-hook-proof-subheader"
                          className="text-xs text-[#C6D4DB]"
                        >
                          <span className="font-semibold text-[#7DE3ED]">{t('studio:briefInterview.optional2')}</span>{' '}{t('studio:briefInterview.pickOrWriteYourOpeningHook')}
                        </p>
                        {subjectTextForSparks && (
                          <span
                            data-testid="brief-idea-locked-badge"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E1E24] border border-[#2BB3C0]/35 text-[10px] font-medium text-[#7DE3ED] max-w-full truncate"
                          >
                            <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{t('studio:briefInterview.lockedToYourTab1Idea')}</span>
                          </span>
                        )}
                      </div>

                      {!subjectTextForSparks && !isVaultInstantHydrated && (
                        <div
                          data-testid="brief-tab2-needs-idea-notice"
                          className="rounded-lg border border-[#38bdf8]/35 bg-[#19130B] px-3 py-2 text-xs text-[#7dd3fc] flex items-center justify-between gap-2"
                        >
                          <span>
                            {t('studio:briefInterview.addYourVideoIdeaInStep2')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('idea')}
                            className="text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer shrink-0"
                          >
                            {t('studio:briefInterview.goToStep1')}
                          </button>
                        </div>
                      )}

                      {tab2SparksError && (
                        <div
                          role="status"
                          data-testid="brief-tab2-sparks-error"
                          className="rounded-lg border border-[#38bdf8]/35 bg-[#1B150C] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#7dd3fc]"
                        >
                          <span>{tab2SparksError}</span>
                          {subjectTextForSparks && (
                            <button
                              type="button"
                              onClick={() =>
                                void fetchTab2Sparks({
                                  idea: subjectTextForSparks,
                                  deliveryFormat: shootAnswer,
                                  videoGoal: goalAnswer,
                                  angleKey: storyAngleKey,
                                  targetLength: targetDurationSec,
                                  forceRefresh: true,
                                })
                              }
                              disabled={
                                isLoadingTab2Sparks || isRefreshingTab2Sparks || isGenerating
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#38bdf8]/50 bg-[#2A1E0E] hover:bg-[#3A2912] text-[11px] font-semibold text-[#7dd3fc] cursor-pointer shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              <span>{t('studio:briefInterview.retry')}</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Opening Hook Angle (Idea-Locked) */}
                      {(() => {
                        const currentHook = String(answers.hook_angle || '');
                        const activeHookOptions = subjectTextForSparks
                          ? ideaLockedHooks
                          : preloadedHookSparks.length > 0
                            ? Array.from(
                                new Set([
                                  ...preloadedHookSparks,
                                  ...(hookAngleQuestion?.quickOptions || []),
                                ])
                              )
                            : hookAngleQuestion?.quickOptions || [];
                        const progressive = sliceProgressiveOptions(
                          activeHookOptions,
                          Boolean(expandedSparkGroups.hook_angle),
                          currentHook,
                          4
                        );
                        return (
                          <section
                            data-testid="brief-question-hook_angle"
                            className="space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="brief-input-hook_angle"
                                className="text-sm font-semibold text-[#F1F5F6] inline-flex items-center gap-1.5"
                              >
                                <span>{t('studio:briefInterview.openingHook')}</span>
                                <span className="text-[11px] font-medium text-[#7D939E]">
                                  {t('studio:briefInterview.optional3')}
                                </span>
                              </label>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <VoiceDictationButton
                                  compact
                                  subtle
                                  label={t('studio:dictation.defaultLabel')}
                                  disabled={isGenerating}
                                  onTranscript={(spoken) =>
                                    handleTextAnswerChange(
                                      'hook_angle',
                                      appendDictatedTranscript(currentHook, spoken)
                                    )
                                  }
                                />

                                {effectiveHookMode === 'hook_bank' && (
                                  <span
                                    data-testid="brief-hook-bank-active-badge"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#10272E] border border-[#2BB3C0]/45 text-[10px] font-semibold text-[#7DE3ED]"
                                  >
                                    <Bookmark className="w-2.5 h-2.5" aria-hidden="true" />
                                    {t('studio:briefInterview.hookBank')}
                                  </span>
                                )}

                                {effectiveHookMode !== 'reference_default' &&
                                  mode === 'adapt_reference' && (
                                    <button
                                      type="button"
                                      data-testid="brief-reset-reference-hook-btn"
                                      disabled={isGenerating}
                                      onClick={handleResetToReferenceHook}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0B1217] hover:border-[#38bdf8]/60 text-[11px] text-[#B8C7CF] hover:text-[#7dd3fc] transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                      <span>{t('studio:briefInterview.resetHook')}</span>
                                    </button>
                                  )}

                                {subjectTextForSparks && (
                                  <button
                                    type="button"
                                    data-testid="brief-refresh-hook-sparks-btn"
                                    disabled={
                                      isLoadingTab2Sparks || isRefreshingTab2Sparks || isGenerating
                                    }
                                    onClick={() =>
                                      void fetchTab2Sparks({
                                        idea: subjectTextForSparks,
                                        deliveryFormat: shootAnswer,
                                        videoGoal: goalAnswer,
                                        angleKey: storyAngleKey,
                                        targetLength: targetDurationSec,
                                        forceRefresh: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0E161C] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw
                                      className={`w-3 h-3 ${
                                        isLoadingTab2Sparks || isRefreshingTab2Sparks
                                          ? 'animate-spin'
                                          : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span>{t('studio:briefInterview.refresh')}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  data-testid="brief-open-hook-bank-btn"
                                  disabled={isGenerating}
                                  onClick={() => setHookBankOpen(true)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2BB3C0]/55 bg-[#0E2329] hover:bg-[#13313A] text-[11px] font-semibold text-[#8CE9F2] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Bookmark className="w-3 h-3" aria-hidden="true" />
                                  <span>{t('studio:briefInterview.openHookBank')}</span>
                                </button>
                              </div>
                            </div>

                            <p className="text-xs text-[#9EB1BC] leading-relaxed">
                              {t('studio:briefInterview.howShouldTheFirst3Seconds')}
                            </p>

                            {mode === 'adapt_reference' &&
                              effectiveHookMode === 'reference_default' && (
                                <div
                                  data-testid="brief-reference-hook-default-indicator"
                                  className="flex items-center gap-1.5 text-[11px] text-[#8CC5CE]"
                                >
                                  <Sparkles
                                    className="w-3 h-3 text-[#2BB3C0] shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {t('studio:briefInterview.referenceHookStructure')}
                                    {referenceBlueprint?.hook?.mechanicType
                                      ? ` (${referenceBlueprint.hook.mechanicType})`
                                      : ''}
                                  </span>
                                </div>
                              )}

                            {subjectTextForSparks &&
                            isLoadingTab2Sparks &&
                            activeHookOptions.length === 0 ? (
                              <div
                                data-testid="brief-tab2-hooks-skeleton"
                                className="space-y-1.5"
                                aria-busy="true"
                              >
                                {[1, 2, 3].map((idx) => (
                                  <div
                                    key={`hook-skel-${idx}`}
                                    className="h-9 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                                  />
                                ))}
                              </div>
                            ) : (
                              progressive.visibleOptions.length > 0 && (
                                <div className="space-y-1.5">
                                  {progressive.visibleOptions.map((chip) => {
                                    const selected = currentHook.trim() === chip.trim();
                                    return (
                                      <button
                                        key={chip}
                                        type="button"
                                        disabled={isGenerating}
                                        onClick={() => {
                                          const nextVal = selected ? '' : chip;
                                          handleTextAnswerChange('hook_angle', nextVal);
                                        }}
                                        aria-pressed={selected}
                                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                          selected
                                            ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                            : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                        }`}
                                      >
                                        <span className="leading-snug">{chip}</span>
                                        {selected && (
                                          <Check
                                            className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )
                            )}

                            <input
                              id="brief-input-hook_angle"
                              type="text"
                              disabled={isGenerating}
                              value={currentHook}
                              onKeyDown={preventEnterSubmit}
                              onChange={(e) => handleTextAnswerChange('hook_angle', e.target.value)}
                              placeholder={t('studio:briefInterview.pickAHookAboveOrWrite')}
                              className={`w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 ${getCopilotFieldHighlightClass('hook_angle')}`}
                            />
                          </section>
                        );
                      })()}

                      {/* Adaptive + Swappable Story Engine Question (Optional) */}
                      {(() => {
                        const progressive = sliceProgressiveOptions(
                          ideaLockedAngleSuggestions,
                          Boolean(expandedSparkGroups[`angle:${storyAngleKey}`]),
                          activeAngleAnswer,
                          4
                        );
                        return (
                          <section
                            data-testid="brief-question-personal_proof"
                            className="pt-4 border-t border-[#1A2630] space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="brief-input-personal_proof"
                                data-testid="brief-active-angle-label"
                                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#F1F5F6]"
                              >
                                <span>{t(`studio:briefOptions.angles.${activeAngleMeta.key}.label`)}</span>
                                <span className="text-[11px] font-medium text-[#7D939E]">
                                  {t('studio:briefInterview.optional3')}
                                </span>
                              </label>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <VoiceDictationButton
                                  compact
                                  subtle
                                  label={t('studio:dictation.defaultLabel')}
                                  disabled={isGenerating}
                                  onTranscript={(spoken) =>
                                    handleAngleAnswerChange(
                                      appendDictatedTranscript(activeAngleAnswer, spoken)
                                    )
                                  }
                                />

                                <button
                                  type="button"
                                  data-testid="brief-swap-angle-btn"
                                  aria-expanded={swapAngleMenuOpen}
                                  disabled={isGenerating}
                                  onClick={() => setSwapAngleMenuOpen((prev) => !prev)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                    swapAngleMenuOpen
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc]'
                                      : 'bg-[#0E161C] border-[#22323C] text-[#C6D4DB] hover:border-[#38bdf8]/60 hover:text-[#7dd3fc]'
                                  }`}
                                >
                                  <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                                  <span>{t('studio:briefInterview.swapQuestion')}</span>
                                </button>

                                {subjectTextForSparks && (
                                  <button
                                    type="button"
                                    data-testid="brief-refresh-angle-sparks-btn"
                                    disabled={
                                      isLoadingTab2Sparks || isRefreshingTab2Sparks || isGenerating
                                    }
                                    onClick={() =>
                                      void fetchTab2Sparks({
                                        idea: subjectTextForSparks,
                                        deliveryFormat: shootAnswer,
                                        videoGoal: goalAnswer,
                                        angleKey: storyAngleKey,
                                        targetLength: targetDurationSec,
                                        forceRefresh: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0E161C] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw
                                      className={`w-3 h-3 ${
                                        isLoadingTab2Sparks || isRefreshingTab2Sparks
                                          ? 'animate-spin'
                                          : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span>{t('studio:briefInterview.refresh')}</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Inline 4-Angle Swap Selector */}
                            {swapAngleMenuOpen && (
                              <div
                                data-testid="brief-swap-angle-menu"
                                className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg border border-[#22323C] bg-[#090E13]"
                              >
                                {STORY_ANGLE_OPTIONS.map((opt) => {
                                  const isCurrent = opt.key === storyAngleKey;
                                  const hasDraft = Boolean((angleDrafts[opt.key] || '').trim());
                                  return (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      data-testid={`brief-angle-option-${opt.key}`}
                                      onClick={() => handleSwapStoryAngle(opt.key)}
                                      className={`flex items-start justify-between gap-2 px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                                        isCurrent
                                          ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc]'
                                          : 'bg-[#0E151B] border-[#1B2831] text-[#C6D4DB] hover:border-[#324654]'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold flex items-center gap-1.5">
                                          <span>{t(`studio:briefOptions.angles.${opt.key}.label`)}</span>
                                          {hasDraft && !isCurrent && (
                                            <span className="text-[10px] font-normal text-[#7DE3ED]">
                                              {t('studio:briefInterview.draftSaved')}
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-[#8CA0AB] mt-0.5 leading-snug">
                                          {t(`studio:briefOptions.angles.${opt.key}.question`)}
                                        </p>
                                      </div>
                                      {isCurrent && (
                                        <Check
                                          className="w-3.5 h-3.5 text-[#38bdf8] shrink-0 mt-0.5"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <p
                              data-testid="brief-active-angle-question"
                              className="text-xs text-[#9EB1BC] leading-relaxed"
                            >
                              {t(`studio:briefOptions.angles.${activeAngleMeta.key}.question`)}
                            </p>

                            {subjectTextForSparks &&
                            isLoadingTab2Sparks &&
                            progressive.visibleOptions.length === 0 ? (
                              <div
                                data-testid="brief-tab2-angles-skeleton"
                                className="space-y-1.5"
                                aria-busy="true"
                              >
                                {[1, 2, 3].map((idx) => (
                                  <div
                                    key={`angle-skel-${idx}`}
                                    className="h-9 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                                  />
                                ))}
                              </div>
                            ) : (
                              progressive.visibleOptions.length > 0 && (
                                <div className="space-y-1.5">
                                  {progressive.visibleOptions.map((chip) => {
                                    const selected = activeAngleAnswer.trim() === chip.trim();
                                    return (
                                      <button
                                        key={chip}
                                        type="button"
                                        disabled={isGenerating}
                                        onClick={() =>
                                          handleAngleAnswerChange(selected ? '' : chip)
                                        }
                                        aria-pressed={selected}
                                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                          selected
                                            ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                            : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                        }`}
                                      >
                                        <span className="leading-snug">{chip}</span>
                                        {selected && (
                                          <Check
                                            className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )
                            )}

                            <textarea
                              id="brief-input-personal_proof"
                              rows={3}
                              disabled={isGenerating}
                              value={activeAngleAnswer}
                              onChange={(e) => handleAngleAnswerChange(e.target.value)}
                              placeholder={t(`studio:briefOptions.angles.${activeAngleMeta.key}.placeholder`)}
                              className="w-full min-h-[84px] sm:min-h-[68px] px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 resize-none leading-snug"
                            />
                          </section>
                        );
                      })()}

                      {/* Any extra non-standard base questions returned by backend */}
                      {extraBaseQuestions.map((question) => {
                        const currentValue = String(answers[question.id] || '');
                        const progressive = sliceProgressiveOptions(
                          question.quickOptions,
                          Boolean(expandedSparkGroups[question.id]),
                          currentValue,
                          3
                        );
                        const inputId = `brief-input-${question.id}`;
                        return (
                          <section
                            key={question.id}
                            data-testid={`brief-question-${question.id}`}
                            className="pt-4 border-t border-[#1A2630] space-y-2.5"
                          >
                            <label
                              htmlFor={inputId}
                              className="block text-sm font-semibold text-[#F1F5F6]"
                            >
                              {question.label}
                            </label>
                            <p className="text-xs text-[#9EB1BC] leading-relaxed">
                              {question.prompt}
                            </p>
                            {progressive.visibleOptions.length > 0 && (
                              <div className="space-y-1.5">
                                {progressive.visibleOptions.map((chip) => {
                                  const selected = currentValue.trim() === chip.trim();
                                  return (
                                    <button
                                      key={chip}
                                      type="button"
                                      disabled={isGenerating}
                                      onClick={() => handleSelectChip(question, chip)}
                                      aria-pressed={selected}
                                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                        selected
                                          ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                          : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                      }`}
                                    >
                                      <span className="leading-snug">{chip}</span>
                                      {selected && (
                                        <Check
                                          className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <input
                              id={inputId}
                              type="text"
                              disabled={isGenerating}
                              value={currentValue}
                              onKeyDown={preventEnterSubmit}
                              onChange={(e) => handleTextAnswerChange(question.id, e.target.value)}
                              placeholder={question.placeholder || t('studio:auto.typeYourOwnAnswer')}
                              className="w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60"
                            />
                          </section>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {/* ==================== TAB 3: POLISH & BEAT MAP ==================== */}
              {activeTab === 'beat_details' && (
                <div className="space-y-5" data-testid="brief-tabpanel-beat_details">
                  {/* Pre-Flight Beat Map Preview (shown whenever active StructureContract governs the brief) */}
                  {hasActiveStructureContract && structureContract && (
                    <section
                      aria-label={t('studio:briefInterview.preFlightBeatMapPreview')}
                      data-testid="brief-preflight-beat-map"
                      className="rounded-lg border border-[#38bdf8]/30 bg-[#12100B] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7dd3fc]">
                          <Layers className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                          <span>{t('studio:briefInterview.preFlightBeatMap')}</span>
                        </div>
                        <span className="font-mono text-[10px] text-[#9EB1BC]">
                          {structureContract.beatPlan.length}{' '}{t('studio:briefInterview.beats4')}{' '}{targetDurationSec}s (~
                          {Math.round(targetDurationSec * 2.4)}w)
                        </span>
                      </div>
                      <div className="divide-y divide-white/[0.06]">
                        {structureContract.beatPlan.map((beat) => {
                          const mappedSlots = structureContract.requiredSlots.filter((s) =>
                            s.powersBeats.includes(beat.index)
                          );
                          const mappedAnswer = mappedSlots
                            .map((s) => readSlotAnswerFromState(s, answers, dynamicAnswers))
                            .find(Boolean);
                          return (
                            <div
                              key={`beat-map-${beat.index}`}
                              data-testid={`brief-beat-map-row-${beat.index}`}
                              className="py-2 first:pt-0 last:pb-0 space-y-1"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                                <span className="font-semibold text-[#F1F5F6]">
                                  <span className="font-mono text-[#38bdf8] mr-1.5">
                                    {String(beat.index).padStart(2, '0')}
                                  </span>
                                  {beat.label}
                                </span>
                                <span className="font-mono text-[10px] text-[#7D939E]">
                                  {beat.timeRange} · {Math.round(beat.targetWordShare * 100)}%
                                </span>
                              </div>
                              <p className="text-[11px] text-[#9EB1BC] leading-snug">
                                {beat.structuralJob}
                              </p>
                              <div className="text-[11px] text-[#7DE3ED] leading-snug truncate">
                                {mappedAnswer ? (
                                  <span>{t('studio:briefInterview.yourInput')}{' '}{mappedAnswer}</span>
                                ) : (
                                  <span className="text-[#6E828D]">
                                    {t('studio:briefInterview.aiDraftsCleanlyFromYourIdea')}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Legacy Blueprint Beat-Specific Questions (strictly hidden whenever StructureContract is active!) */}
                  {shouldShowLegacyReferenceBeatContext(structureContract, dynamicQuestions) && (
                    <section
                      aria-label={t('studio:briefInterview.referenceBeatContext')}
                      data-testid="brief-dynamic-questions-section"
                      className="space-y-3 pb-4 border-b border-[#1A2630]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#7dd3fc]">
                          {t('studio:briefInterview.referenceBeatContext2')}
                        </span>
                        <span className="text-[11px] text-[#8CA0AB]">
                          {t('studio:briefInterview.optionalAiAutoFillsIfSkipped')}
                        </span>
                      </div>

                      <div className="divide-y divide-[#1A2630]">
                        {dynamicQuestions.map((dq, index) => {
                          const val = String(dynamicAnswers[dq.id] || '');
                          const dynInputId = `brief-dynamic-input-${dq.id}`;
                          const whyExpanded = Boolean(expandedWhyIds[dq.id]);
                          const progressive = sliceProgressiveOptions(
                            dq.quickOptions,
                            Boolean(expandedSparkGroups[`dyn:${dq.id}`]),
                            val,
                            3
                          );

                          return (
                            <div
                              key={dq.id}
                              data-testid={`brief-dynamic-question-${dq.id}`}
                              className={`${index === 0 ? 'pb-4' : 'py-4'} space-y-2.5`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8]">
                                    {t('studio:briefInterview.beat')}{' '}{dq.targetBeatIndex}: {dq.targetBeatLabel}
                                  </span>
                                  <label
                                    htmlFor={dynInputId}
                                    className="text-sm font-semibold text-[#F1F5F6]"
                                  >
                                    {dq.label}
                                  </label>
                                </div>

                                {dq.whyNeeded && (
                                  <button
                                    type="button"
                                    data-testid={`brief-dynamic-why-toggle-${dq.id}`}
                                    aria-expanded={whyExpanded}
                                    onClick={() =>
                                      setExpandedWhyIds((prev) => ({
                                        ...prev,
                                        [dq.id]: !prev[dq.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] text-[#9AB0BC] hover:text-[#7dd3fc] transition-colors cursor-pointer shrink-0"
                                  >
                                    <Info className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
                                    <span>{t('studio:briefInterview.whyThisMatters')}</span>
                                    {whyExpanded ? (
                                      <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                              </div>

                              {dq.whyNeeded && whyExpanded && (
                                <p
                                  data-testid={`brief-dynamic-why-${dq.id}`}
                                  className="text-[11px] text-[#7dd3fc] leading-snug bg-[#17120A] border-l-2 border-[#38bdf8] pl-2.5 py-1"
                                >
                                  {dq.whyNeeded}
                                </p>
                              )}

                              <p className="text-xs text-[#C6D4DB] leading-relaxed">
                                {dq.question}
                              </p>

                              {progressive.visibleOptions.length > 0 && (
                                <div className="space-y-1.5">
                                  {progressive.visibleOptions.map((chip) => {
                                    const selected = val.trim() === chip.trim();
                                    return (
                                      <button
                                        key={chip}
                                        type="button"
                                        disabled={isGenerating}
                                        onClick={() =>
                                          handleDynamicAnswerChange(
                                            dq.id,
                                            selected ? '' : chip
                                          )
                                        }
                                        aria-pressed={selected}
                                        className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                          selected
                                            ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                            : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                        }`}
                                      >
                                        <span className="leading-snug">{chip}</span>
                                        {selected && (
                                          <Check
                                            className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </button>
                                    );
                                  })}

                                  {dq.quickOptions.length > 3 && (
                                    <button
                                      type="button"
                                      data-testid={`brief-sparks-toggle-dyn-${dq.id}`}
                                      onClick={() =>
                                        setExpandedSparkGroups((prev) => ({
                                          ...prev,
                                          [`dyn:${dq.id}`]: !progressive.isExpanded,
                                        }))
                                      }
                                      className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                                    >
                                      {progressive.isExpanded
                                        ? t('studio:auto.showFewerIdeas')
                                        : t('studio:plurals.showMoreIdeas', { count: progressive.hiddenCount })}
                                    </button>
                                  )}
                                </div>
                              )}

                              <input
                                id={dynInputId}
                                type="text"
                                disabled={isGenerating}
                                value={val}
                                onKeyDown={preventEnterSubmit}
                                onChange={(e) =>
                                  handleDynamicAnswerChange(dq.id, e.target.value)
                                }
                                placeholder={
                                  dq.placeholder || t('studio:auto.optionalTypeYourOwnDetail')
                                }
                                className="w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Always-Active Optional Polish & Footage Controls (Never an empty dead screen) */}
                  <section
                    aria-label={t('studio:briefInterview.polishAndFootageControls')}
                    data-testid="brief-polish-footage-section"
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F1F5F6]">
                        {t('studio:briefInterview.polishFootageControls')}
                      </span>
                      <span className="text-[11px] text-[#8CA0AB]">
                        {t('studio:briefInterview.allOptionalTapWhatMattersSkip')}
                      </span>
                    </div>

                    {/* 1. Ending / CTA Style */}
                    <div
                      data-testid="brief-polish-ending-style"
                      className="space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E2EBEE]">
                          {t('studio:briefInterview.endingCtaStyle')}
                        </span>
                        <span className="text-[11px] text-[#7D939E]">{t('studio:briefInterview.optional2')}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ENDING_STYLE_OPTIONS.map((opt) => {
                          const selected = endingStyle === opt.key;
                          const isSuggested = !endingStyle && suggestedEndingStyle === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              data-testid={`brief-ending-${opt.key}`}
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() =>
                                setEndingStyle((prev) => (prev === opt.key ? undefined : opt.key))
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                  : isSuggested
                                    ? 'bg-[#0D1A20] border-[#2BB3C0]/45 text-[#CFE9ED] hover:border-[#2BB3C0]'
                                    : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{t(`studio:briefOptions.ending.${opt.key}`)}</span>
                              {isSuggested && (
                                <span className="text-[10px] font-medium text-[#7DE3ED]">
                                  {t('studio:briefInterview.suggested')}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Delivery Tone */}
                    <div
                      data-testid="brief-polish-delivery-tone"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E2EBEE]">
                          {t('studio:briefInterview.deliveryTone')}
                        </span>
                        <span className="text-[11px] text-[#7D939E]">{t('studio:briefInterview.optional2')}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {DELIVERY_TONE_OPTIONS.map((opt) => {
                          const selected = deliveryTone === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              data-testid={`brief-tone-${opt.key}`}
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() =>
                                setDeliveryTone((prev) => (prev === opt.key ? undefined : opt.key))
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{t(`studio:briefOptions.tone.${opt.key}`)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3. Footage Reality */}
                    <div
                      data-testid="brief-polish-footage-reality"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E2EBEE]">
                          {t('studio:briefInterview.footageReality')}
                        </span>
                        <span className="text-[11px] text-[#7D939E]">{t('studio:briefInterview.optional2')}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {FOOTAGE_REALITY_OPTIONS.map((opt) => {
                          const selected = footageReality === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              data-testid={`brief-footage-${opt.key}`}
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() =>
                                setFootageReality((prev) =>
                                  prev === opt.key ? undefined : opt.key
                                )
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-[#7dd3fc] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{t(`studio:briefOptions.footage.${opt.key}`)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 4. Optional 1-Line Must-Include */}
                    <div
                      data-testid="brief-polish-must-include"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="brief-input-must-include"
                          className="block text-xs font-semibold text-[#E2EBEE]"
                        >
                          {t('studio:briefInterview.mustIncludeLineOrDetail')}{' '}
                          <span className="text-[#7D939E] font-normal">{t('studio:briefInterview.optional4')}</span>
                        </label>
                        <VoiceDictationButton
                          compact
                          subtle
                          label={t('studio:dictation.defaultLabel')}
                          disabled={isGenerating}
                          onTranscript={(spoken) =>
                            setMustIncludeLine((prev) => appendDictatedTranscript(prev, spoken))
                          }
                        />
                      </div>
                      <input
                        id="brief-input-must-include"
                        type="text"
                        disabled={isGenerating}
                        value={mustIncludeLine}
                        onKeyDown={preventEnterSubmit}
                        onChange={(e) => setMustIncludeLine(e.target.value)}
                        placeholder={t('studio:briefInterview.mustIncludeLineOrDetailOptional')}
                        className={`w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#38bdf8] disabled:opacity-60 ${getCopilotFieldHighlightClass('mustIncludeLine')}`}
                      />
                    </div>
                  </section>
                </div>
              )}
            </form>
            )}
      </>
    );

  const isExpressSubmitReady = expressTopic.trim().length >= 2 && !isGenerating;

  const showErrorOrHintBanner =
    Boolean(generateError) ||
    (adaptViewMode === 'advanced' &&
      modalStage === 'brief' &&
      !isGenerating &&
      !canGenerateScript &&
      Boolean(generationReadiness.missingHint));

  const errorOrHintBannerNode = showErrorOrHintBanner ? (
    generateError ? (
      <div
        role="alert"
        data-testid="script-brief-generate-error"
        className="rounded-lg border border-[#EF4444]/45 bg-[#231013] px-3 py-2 flex items-start gap-2 text-xs text-[#FCA5A5]"
      >
        <AlertCircle
          className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F87171]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
          <span className="break-words">{generateError}</span>
          {generateRefundNotice && (
            <span
              data-testid="express-refund-notice-pill"
              className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-200 shrink-0"
            >
              {generateRefundNotice}
            </span>
          )}
        </div>
      </div>
    ) : (
      <div
        data-testid="script-brief-missing-hint"
        className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]"
      >
        <Info className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" aria-hidden="true" />
        <span>{generationReadiness.missingHint}</span>
      </div>
    )
  ) : null;

  const modalFooterInnerNode =
    adaptViewMode === 'express' ? (
      <>
        <button
          type="button"
          data-testid="script-brief-cancel-btn"
          onClick={handleRequestClose}
          className="px-3.5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {t('studio:briefInterview.cancel')}
        </button>

        <div className="flex-1 sm:flex-none flex flex-col items-stretch sm:items-end gap-0.5 min-w-0">
          <button
            type="button"
            data-testid="express-adapt-submit-btn"
            disabled={!isExpressSubmitReady}
            aria-disabled={!isExpressSubmitReady}
            onClick={() => void handleExpressAdaptSubmit()}
            className={`group w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[48px] rounded-xl text-sm font-semibold whitespace-nowrap transition-none ${
              isExpressSubmitReady
                ? 'bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] border border-transparent cursor-pointer'
                : 'bg-[#191a1f] text-[#8a8f98] border border-white/[0.1] cursor-not-allowed'
            }`}
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>
                  {expressAdaptFormatId === 'cinematic_broll'
                    ? t('studio:auto.buildingShotList')
                    : expressAdaptFormatId === 'voiceover_broll'
                      ? t('studio:auto.buildingStoryboard')
                      : expressAdaptFormatId === 'before_after'
                        ? t('studio:auto.buildingTransformation')
                        : expressAdaptFormatId === 'pov_day_in_life'
                          ? t('studio:auto.buildingPovPlan')
                          : expressAdaptFormatId === 'storytelling_minidoc'
                            ? t('studio:auto.buildingStoryboard')
                            : expressAdaptFormatId === 'tutorial_breakdown'
                              ? t('studio:auto.buildingTutorial')
                              : expressAdaptFormatId === 'listicle_tips'
                                ? t('studio:auto.buildingListicle')
                                : expressAdaptFormatId === 'split_screen_comparison'
                                  ? t('studio:auto.buildingComparison')
                                  : expressAdaptFormatId === 'street_interview'
                                    ? t('studio:auto.buildingInterviewGuide')
                                    : expressAdaptFormatId === 'skit_character'
                                      ? t('studio:auto.buildingSkitScript')
                                      : t('studio:auto.adaptingScript')}
                </span>
              </>
            ) : (
              <>
                <span>{expressAdaptProfile.ctaVerb}</span>
                <span
                  data-testid="express-adapt-credit-badge"
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    isExpressSubmitReady
                      ? 'bg-black/10 text-[#08090a]'
                      : 'bg-white/[0.1] text-[#d0d6e0]'
                  }`}
                >
                  {t('studio:briefInterview.creditsCount', { count: expressBreakdownCreditEligible ? 3 : 5 })}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
          {expressBreakdownCreditEligible && !isGenerating && (
            <span
              data-testid="express-breakdown-credited-hint"
              className="text-[10.5px] font-medium text-[#22c55e] text-center sm:text-right leading-tight"
            >
              {t('studio:briefInterview.n2CrBreakdownCredited')}
            </span>
          )}
        </div>
      </>
    ) : modalStage === 'concepts' ? (
      <>
        <button
          type="button"
          data-testid="brief-concepts-back-btn"
          disabled={isGenerating}
          onClick={() => {
            conceptsAbortRef.current?.abort('user-cancel');
            setConceptsError(null);
            setGenerateError(null);
            setGenerateRefundNotice(null);
            setModalStage('brief');
          }}
          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('studio:briefInterview.editBrief')}</span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="brief-concepts-regenerate-btn"
            disabled={isGeneratingConcepts || isGenerating}
            onClick={() => void handleFetchScriptConcepts({ isRegenerate: true })}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isGeneratingConcepts ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t('studio:briefInterview.n3NewIdeas')}</span>
            <span className="sm:hidden">{t('studio:briefInterview.refresh')}</span>
            {!isGeneratingConcepts && (
              <span className="rounded px-1 py-0.5 font-mono text-[10px] bg-white/[0.08] text-[#8a8f98] tabular-nums">
                1 cr
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="brief-develop-selected-concept-btn"
            disabled={
              isGeneratingConcepts ||
              isGenerating ||
              scriptConcepts.length === 0
            }
            onClick={() => void handleDevelopSelectedConcept()}
            className="group inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer disabled:bg-[#191a1f] disabled:hover:bg-[#191a1f] disabled:text-[#8a8f98] disabled:border disabled:border-white/[0.1] disabled:cursor-not-allowed whitespace-nowrap"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>{t('studio:briefInterview.writingScript')}</span>
              </>
            ) : (
              <>
                <span>{t('studio:briefInterview.developFullScript')}</span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-black/10 text-[#08090a]/85 group-disabled:bg-white/[0.1] group-disabled:text-[#d0d6e0] tabular-nums">
                  {t('studio:briefInterview.creditsCount', { count: 5 })}
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </>
    ) : (
      <>
        {activeTab === 'idea' || isGenerating || isGeneratingConcepts ? (
          <button
            type="button"
            data-testid="script-brief-cancel-btn"
            onClick={handleRequestClose}
            className="px-3.5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer whitespace-nowrap"
          >
            {t('studio:briefInterview.cancel')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="script-brief-back-btn"
            onClick={handleTabStepBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('studio:briefInterview.back')}</span>
          </button>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto sm:shrink-0">
          {activeTab !== 'beat_details' && (
            <button
              type="button"
              data-testid="script-brief-next-btn"
              disabled={isGenerating || isGeneratingConcepts}
              onClick={handleTabStepNext}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <span>{t('studio:briefInterview.next')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="submit"
            form="script-brief-form"
            data-testid="script-brief-generate-btn"
            disabled={!canGenerateScript || isGeneratingConcepts}
            aria-disabled={!canGenerateScript || isGeneratingConcepts}
            title={!canGenerateScript && generationReadiness.missingHint ? generationReadiness.missingHint : undefined}
            className="group flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-5 py-2 min-h-[44px] sm:min-h-[40px] rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer disabled:bg-[#191a1f] disabled:hover:bg-[#191a1f] disabled:text-[#8a8f98] disabled:border disabled:border-white/[0.1] disabled:cursor-not-allowed whitespace-normal sm:whitespace-nowrap text-center leading-tight"
          >
            {isGeneratingConcepts ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>{t('studio:briefInterview.pitchingIdeas')}</span>
              </>
            ) : (
              <>
                <span>{t('studio:briefInterview.generate3ScriptIdeas')}</span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-black/10 text-[#08090a]/85 group-disabled:bg-white/[0.1] group-disabled:text-[#d0d6e0] tabular-nums">
                  1 cr
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </>
    );

  return (
    <>
      {isMobileViewport ? (
        <MobileSheet
          open={isOpen}
          onClose={handleSafeModalClose}
          overlayId="script-brief-interview-modal"
          heightMode="tall"
          testId="script-brief-interview-modal"
          ariaLabel={modalTitle}
          headerContent={
            <>
              {modalHeaderNode}
              {/* Mobile segmented top tabs: Brief | Ask AI (>= 44px touch targets) */}
              <div
                role="tablist"
                aria-label={t('studio:briefInterview.briefAndAskAiTabs')}
                data-testid="mobile-brief-copilot-tabs"
                className="grid grid-cols-2 p-1 mt-2.5 rounded-xl border border-white/[0.09] bg-[#08090a] gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePanelTab === 'brief'}
                  data-testid="mobile-brief-tab-btn"
                  onClick={() => setMobilePanelTab('brief')}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mobilePanelTab === 'brief'
                      ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                      : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  <span>{t('studio:briefInterview.brief')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePanelTab === 'copilot'}
                  data-testid="mobile-ask-ai-tab-btn"
                  onClick={() => setMobilePanelTab('copilot')}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mobilePanelTab === 'copilot'
                      ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                      : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" aria-hidden="true" />
                  <span>{t('studio:briefInterview.askAi')}</span>
                  <span className="rounded px-1 py-0.5 font-mono text-[9.5px] bg-[#22c55e]/15 text-[#22c55e] tabular-nums">
                    {t('studio:briefInterview.creditsCount', { count: 0 })}
                  </span>
                </button>
              </div>
              {copilotAppliedToast && (
                <div
                  data-testid="copilot-applied-toast"
                  className="mt-2 rounded-lg border border-[#22c55e]/40 bg-[#0d1912] px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-[#dcfce7]"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium truncate">
                    <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" aria-hidden="true" />
                    <span>{copilotAppliedToast.text}</span>
                  </span>
                  <button
                    type="button"
                    data-testid="copilot-toast-undo-btn"
                    onClick={() => handleUndoCopilotPatch(copilotAppliedToast.messageId)}
                    className="inline-flex items-center gap-1 min-h-[44px] -my-1.5 px-2.5 text-xs font-semibold text-[#f7f8f8] hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('studio:briefInterview.undo')}</span>
                  </button>
                </div>
              )}
              {mobilePanelTab === 'brief' && (dnaDrawerNode || advancedNavOrStageBar) && (
                <div className="-mx-4 -mb-3 mt-2.5 border-t border-white/[0.09] overflow-hidden">
                  {dnaDrawerNode}
                  {advancedNavOrStageBar}
                </div>
              )}
            </>
          }
          footerContent={
            mobilePanelTab === 'brief' ? (
              <div className="space-y-2">
                {errorOrHintBannerNode ? <div className="-mx-1">{errorOrHintBannerNode}</div> : null}
                <div className="flex items-center justify-between gap-2">{modalFooterInnerNode}</div>
              </div>
            ) : undefined
          }
        >
          {mobilePanelTab === 'copilot' ? (
            <div className="h-[58dvh] min-h-[340px] flex flex-col -mx-4 -my-3.5 overflow-hidden">
              {copilotPanelNode}
            </div>
          ) : (
            innerContentNode
          )}
        </MobileSheet>
      ) : (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayTier="modal"
          overlayId="script-brief-interview-modal"
          onForceClose={handleSafeModalClose}
          lockScroll
        >
          <div
            data-modal-portal="true"
            className="fixed inset-0 z-[120] bg-[#08090a]/82 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={handleSafeModalClose}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="script-brief-modal-title"
              data-testid="script-brief-interview-modal"
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className={`w-[calc(100vw-16px)] sm:w-[672px] ${
                copilotOpen ? 'md:w-full md:max-w-[1120px]' : 'sm:max-w-[672px]'
              } max-w-full max-h-[92dvh] sm:max-h-[88dvh] rounded-2xl border border-white/[0.1] bg-[#111215] shadow-2xl flex flex-col overflow-hidden min-w-0 transition-[max-width] duration-200`}
            >
              <header className="px-4 sm:px-5 py-3.5 border-b border-white/[0.09] bg-[#08090a]/95 shrink-0 min-w-0">
                {modalHeaderNode}
              </header>
              {copilotOpen ? (
                <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_380px] flex-1 min-h-0 min-w-0 overflow-hidden">
                  <div className="flex flex-col min-h-0 min-w-0 overflow-hidden">
                    {dnaDrawerNode}
                    {advancedNavOrStageBar}
                    {innerContentNode}
                  </div>
                  {copilotPanelNode}
                </div>
              ) : (
                <div className="flex flex-col flex-1 min-h-0 min-w-0 overflow-y-auto">
                  {dnaDrawerNode}
                  {advancedNavOrStageBar}
                  {innerContentNode}
                </div>
              )}
              {errorOrHintBannerNode && (
                <div className="px-4 sm:px-5 py-2 border-t border-white/[0.09] bg-[#08090a]/95 shrink-0 min-w-0">
                  {errorOrHintBannerNode}
                </div>
              )}
              <footer className="px-4 sm:px-5 py-3 border-t border-white/[0.09] bg-[#08090a]/95 flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
                {modalFooterInnerNode}
              </footer>
            </motion.div>
          </div>
        </OverlayPortal>
      )}

      {/* In-Place Smart Hook Bank Picker Modal (analyzes live Q1–Q4 + Reference + DNA; preserves all answers) */}
      <BriefHookBankPickerModal
        isOpen={hookBankOpen}
        userId={userId}
        profileId={profileId}
        mode={mode}
        selectedHookId={selectedHookBankItem?.id ?? null}
        hookSelectionMode={effectiveHookMode}
        briefContext={{
          subject: answers.subject || '',
          videoGoal: answers.video_goal || '',
          personalProof: answers.personal_proof || '',
          currentHookDraft:
            (structureContract?.requiredSlots?.find((s) => s.isHookSlot)
              ? readSlotAnswerFromState(
                  structureContract.requiredSlots.find((s) => s.isHookSlot)!,
                  answers,
                  dynamicAnswers
                )
              : '') ||
            answers.hook_angle ||
            '',
          shootStyle: answers.shoot_style || shootStyle,
        }}
        referenceReel={mode === 'adapt_reference' ? referenceReel : null}
        referenceBlueprint={mode === 'adapt_reference' ? referenceBlueprint : null}
        creatorDna={resolveLiveCreatorDnaPayload()}
        onClose={() => setHookBankOpen(false)}
        onSelectHook={handleSelectFromHookBank}
        onUseReferenceHook={mode === 'adapt_reference' ? handleResetToReferenceHook : undefined}
      />
    </>
  );
};
