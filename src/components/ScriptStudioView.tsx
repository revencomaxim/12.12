import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore';
import { syncCreditsFromResponse } from '../utils/billingEvents';
import { LinkToAgentButton } from './LinkToAgentButton';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { ObsidianSelect } from './ObsidianSelect';
import { DirectorPulseBar } from './DirectorPulseBar';
import type { ProactiveNudgeChip } from '../utils/proactiveNudgesClient';
import { ScriptBriefInterviewModal, type ScriptBriefInterviewModalProps } from './ScriptBriefInterviewModal';
import { ScriptAiPlaybookModal, type PlaybookTab } from './ScriptAiPlaybookModal';
import { VoiceDictationButton } from './VoiceDictationButton';
import { ProvenBlueprintsGallery } from './ProvenBlueprintsGallery';
import type { ProvenScriptBlueprint } from '../data/provenScriptBlueprints';
import { compileProvenBlueprintByIdContract } from '../utils/provenStructureContract';
import { snapBriefDurationSec } from '../utils/scriptBriefModalUtils';
import type { ScriptBriefMode } from '../types/scriptBrief';
import type {
  GoldenExemplar,
  ScriptPlaybookRule,
  ScriptPlaybookStats,
} from '../types/scriptPlaybook';
import {
  DEFAULT_VIDEO_TAXONOMY_UI_STATE,
  type VideoTaxonomyUiState,
} from '../constants/videoTaxonomy';
import {
  toTaxonomyRequestPayload,
} from './VideoTaxonomySelectorBar';
import {
  Copy,
  Check,
  Trash2,
  Plus,
  Loader2,
  FileText,
  Wand2,
  ChevronDown,
  Download,
  ExternalLink,
  Sparkles,
  Video,
  Layers,
  Columns3,
  RefreshCw,
  Undo2,
  X,
  Archive,
  ArchiveRestore,
  Clapperboard,
  Search,
  ArrowRight,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Star,
  Activity,
  MoreHorizontal,
  Clock,
  Link2,
  PanelLeft,
  PanelRight,
  Bookmark,
  Scissors,
  Mic,
  LayoutTemplate,
  ShieldCheck,
} from 'lucide-react';
import {
  ProductionFormat,
  ProductionSettings,
  ProductionStage,
  ScriptBlueprint,
  ScriptLearningInsight,
  StyleDNA,
  TextHookOption,
  TimelineBeat,
} from '../types/script';
import {
  inferBestProductionFormatForExistingScript,
} from '../utils/productionFormatUtils';
import {
  syncScriptSpokenFieldsFromTimeline,
} from '../utils/agentScriptPipelineUtils';
import { ScriptStudioDesktopCanvas } from './ScriptStudioDesktopCanvas';
import {
  ScriptPreFlightDrawer,
  type PreFlightAuditResponse,
} from './ScriptPreFlightDrawer';
import {
  isVisualMontageProject,
  lintSpokenScript,
  type DeliveryPace,
  type SpokenCraftLintResult,
} from '../utils/spokenCraftLinter';
import {
  updateSkillMasteryFromPreFlight,
  type SkillMasteryProfile,
} from '../utils/creatorMasteryProfile';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import { ScriptStudioDesktopInspector } from './ScriptStudioDesktopInspector';
import { StoryboardFrameLightbox } from './StoryboardFrameLightbox';
import { ViralHookAdaptationBar } from './ViralHookAdaptationBar';
import { applyViralHookToScript } from '../utils/reelToScriptExpressModel';
import { ScriptReviewShareModal } from './ScriptReviewShareModal';
import { ClientReviewModeView } from './ClientReviewModeView';
import {
  buildClientReviewSnapshot,
  loadClientReviewFeedback,
  mergeClientReviewStates,
  type ScriptReviewShareConfig,
  type ScriptReviewState,
} from '../utils/clientReviewModel';
import { MobileSheet } from './layout/MobileSheet';
import { updateLiveWorkspaceState } from '../utils/ecosystemBus';
import type { VisualKitSummary } from './visual-studio/types';
import {
  buildStarterProjectForFormat,
  buildStudioLibraryCardSummary,
  computeStudioShelfCounts,
  filterScriptsByShelfAndFormat,
  formatReferenceBlueprintBadge,
  getDualRoleScriptBadgeLabel,
  getHybridStoryboardBadgeLabel,
  getShelfFormats,
  getShotListBadgeLabel,
  getStudioShelfConfig,
  isSafeStoryboardFrameUrl,
  isScriptDraftEmpty,
  isShotListScript,
  reclassifyScriptFormatAndShelf,
  resolvePostAdaptShelfRouting,
  resolveStudioCanvasMode,
  resolveStudioShelf,
  SCRIPT_STUDIO_CANVAS_TABS,
  STORYBOARD_FRAME_CREDIT_COST,
  STUDIO_SHELF_ORDER,
  supportsStoryboardReferenceFrames,
  type DesktopInspectorTab,
  type DesktopScriptCanvasMode,
  type StoryboardFrameErrorState,
  type StoryboardFrameStylePreset,
  type StudioShelfFilter,
  type StudioShelfId,
} from '../utils/scriptStudioUtils';
import { StudioNewProjectPicker } from './StudioNewProjectPicker';
import { CreateProjectLaunchpad } from './CreateProjectLaunchpad';
import {
  VIDEO_RADAR_FORMAT_BY_ID,
  type VideoRadarFormatId,
} from '../utils/videoRadarFormats';
import {
  analyzeScriptPacing,
  applyDirectorPolishTimelineUpdates,
  computeScriptTotalDurationSeconds,
  countSpokenWords,
  estimateDurationSeconds,
  evaluatePacing,
  getWordBudgetForSeconds,
  scriptToMarkdown,
  VIDEO_LENGTH_PRESETS,
} from '../utils/scriptUtils';
import {
  parsePitchDurationSeconds,
  resolvePitchTargetDurationSeconds,
} from '../utils/scriptGenerationGuard';
import {
  downloadScriptAsJson,
  downloadScriptAsMarkdown,
  downloadScriptAsPdf,
  downloadScriptAsText,
  downloadScriptAsWord,
  ScriptExportFormat,
  scriptToMarkdownDocument,
  scriptToPlainText,
} from '../utils/scriptExport';
import {
  buildNleProjectFromScript,
  generateEdl,
  generateFcpxml,
  generateSrt,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import type { CarouselDeck } from '../utils/carouselUtils';
import {
  DEFAULT_PRODUCTION_SETTINGS,
  getScriptStage,
  getStageMeta,
  PRODUCTION_STAGES,
  SCRIPT_REDO_PRESETS,
  WeeklyConsistencyStats,
} from '../utils/workflowUtils';
import { ConfirmDialog } from './ConfirmDialog';
import { ProductionCalendarDashboard } from './ProductionCalendarDashboard';
import { PipelineBoardSection } from './PipelineBoardSection';
import type { CaptionListStyle } from '../utils/captionUtils';
import type { AnalyzeScriptPerformanceInput } from './ScriptLearningAnalyzerSection';
import {
  filterScriptLibrary,
  isScriptArchived,
  isScriptFavorite,
  partitionScriptsByArchive,
  pickNextVisibleScriptId,
  ScriptLibraryView,
  setScriptFavoriteState,
} from '../utils/scriptArchiveUtils';
import type { StudioMobileScreen, StudioViewMode } from '../utils/mobileNavUtils';
import { getScriptDocSyncStatus } from '../utils/syncEngineUtils';
import { resolveFullscreenShortcutAction } from '../utils/viewportUtils';
import {
  buildScriptNextMoveChips,
  type NextMoveActionChip,
} from '../utils/copilotAgentUtils';
import {
  reorderTimelineBeats,
  resizeTimelineBeatDuration,
} from '../utils/beatTimelineUtils';
import { supportsFcpxmlExport } from '../utils/gravityPromptUtils';
import type {
  InjectedRhythmPhrase,
  ValidatedRhythmPassResult,
} from '../utils/scriptRhythmUtils';

interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  className = '',
  rows = 2,
  inputRef,
  ...rest
}) => {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const activeRef = inputRef ?? internalRef;

  useLayoutEffect(() => {
    const el = activeRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, activeRef]);

  return (
    <textarea
      ref={activeRef}
      rows={rows}
      value={value}
      className={`overflow-hidden resize-none ${className}`}
      {...rest}
    />
  );
};

interface ScriptStudioViewProps {
  scripts: ScriptBlueprint[];
  activeScriptId: string;
  onSelectScript: (id: string) => void;
  onUpdateScript: (script: ScriptBlueprint) => void;
  onCreateBlankScript: () => void;
  onOpenVideoRadar?: () => void;
  onDeleteScript: (id: string) => void;
  onQuickGenerateScript: (payload: {
    topic: string;
    personalNotes: string;
    dayNumber: number;
    seriesTotal: number;
    targetDurationSeconds: number;
    styleId?: string;
    videoFormat?: string;
    editingStyle?: string;
    contentArchetype?: string;
  }) => Promise<void>;
  onOpenGoogleDocsExport: (scriptId: string) => void;
  activeStyle: StyleDNA;
  styleProfiles?: StyleDNA[];
  onSelectStyle?: (id: string) => void;
  isGeneratingQuick: boolean;
  ultraEcoMode?: boolean;
  carouselDecks?: CarouselDeck[];
  onOpenCarousel?: (deckId: string) => void;
  onAdvanceCarouselStage?: (deck: CarouselDeck, nextStage: ProductionStage) => void;
  onStartFilmingMode?: (scriptId: string) => void;
  onRepurposeToCarousel?: (script: ScriptBlueprint) => Promise<void>;
  isRepurposingToCarousel?: boolean;
  onReviseScript?: (params: {
    script: ScriptBlueprint;
    adjustmentInstructions: string;
    targetDurationSeconds: number;
    mode: 'replace' | 'copy';
    styleId?: string;
    videoFormat?: string;
    editingStyle?: string;
    contentArchetype?: string;
  }) => Promise<void>;
  isRevisingScript?: boolean;
  performanceContext?: string;
  consistencyStats?: WeeklyConsistencyStats;
  productionSettings?: ProductionSettings;
  onUpdateProductionSettings?: (next: ProductionSettings) => void;
  onOpenSettings?: () => void;
  scriptLearnings?: ScriptLearningInsight[];
  onAnalyzeScriptPerformance?: (input: AnalyzeScriptPerformanceInput) => Promise<void>;
  isAnalyzingScriptPerformance?: boolean;
  scriptAnalysisError?: string | null;
  onToggleArchiveScript?: (scriptId: string, archived: boolean) => void;
  onOpenStoryboardForScript?: (script: ScriptBlueprint) => void;
  mobileScreen?: StudioMobileScreen;
  onChangeMobileScreen?: (screen: StudioMobileScreen) => void;
  viewMode?: StudioViewMode;
  onChangeViewMode?: (mode: StudioViewMode) => void;
  autoDocSyncEnabled?: boolean;
  hasGoogleDocsToken?: boolean;
  docSyncingScriptIds?: ReadonlySet<string>;
  docSyncErrorMap?: Record<string, string>;
  onManualSyncScriptDoc?: (scriptId: string) => void;
  onToggleScriptAutoDocSync?: (scriptId: string, enabled: boolean) => void;
  viralFormulaBias?: string;
  onTriggerScriptNextMoveChip?: (chip: NextMoveActionChip, script: ScriptBlueprint) => void;
  onAddToPipeline?: (script: ScriptBlueprint) => void;
  onLoadMultipliedCarousel?: (payload: {
    title: string;
    subtitle: string;
    slides: Array<{
      slideNumber: number;
      role: string;
      headline: string;
      body: string;
      visualCue: string;
    }>;
  }) => void;
  speakingPaceWpm?: 125 | 150 | 175;
  editingSoftware?: string;
  defaultCaptionListStyle?: CaptionListStyle;
  savedCtas?: Array<{ id: string; label?: string; text: string }>;
  defaultTargetDurationSeconds?: number;
  creatorHandle?: string;
  defaultCarouselSlideCount?: number;
  onOpenSfxVault?: () => void;
  activeProfileId?: string;
  imageNotesRefreshKey?: number;
  onOpenImageNoteForScript?: (scriptId: string, scriptTitle: string) => void;
  onSaveBriefScript?: (rawScript: unknown, replaceExisting?: ScriptBlueprint | null) => void;
  onOpenVisualStudio?: (seed: import('./visual-studio/types').VisualStudioSeedPayload) => void;
  visualKit?: VisualKitSummary | null;
  externalInspectorRequest?: {
    id: number;
    tab: DesktopInspectorTab;
    openSheet?: boolean;
  } | null;
  onConsumeExternalInspectorRequest?: () => void;
  onOpenVideoEditor?: (scriptId?: string | null) => void;
  onOpenPipelineTab?: () => void;
  userId?: string;
  nicheHint?: string;
  onRunDirectorNudge?: (nudge: ProactiveNudgeChip) => void;
  onCreateProjectForFormat?: (
    formatId: VideoRadarFormatId,
    options?: { shelfId?: StudioShelfId }
  ) => ScriptBlueprint | void;
  postAdaptToast?: {
    id: string;
    message: string;
    shelfId: StudioShelfId;
  } | null;
  onDismissPostAdaptToast?: () => void;
  autoSelectShelfForScriptId?: string | null;
  openNewProjectNonce?: number;
  showCreateLaunchpad?: boolean;
  onDismissCreateLaunchpad?: () => void;
  onOpenLibraryProjects?: () => void;
  creatorMasteryDna?: CreatorPersonalization['aiWorkspace'] | null;
  onUpdateSkillMastery?: (nextMastery: SkillMasteryProfile) => void;
  readyToFilmUnshotCount?: number;
  aiAgentOpen?: boolean;
  onDuplicateScript?: (script: ScriptBlueprint) => void;
}

export const ScriptStudioView: React.FC<ScriptStudioViewProps> = ({
  scripts,
  activeScriptId,
  onSelectScript,
  onUpdateScript,
  onCreateBlankScript,
  onOpenVideoRadar,
  onDeleteScript,
  onQuickGenerateScript,
  onOpenGoogleDocsExport,
  activeStyle,
  styleProfiles,
  onSelectStyle,
  isGeneratingQuick,
  ultraEcoMode = true,
  carouselDecks = [],
  onOpenCarousel,
  onAdvanceCarouselStage,
  onStartFilmingMode,
  onRepurposeToCarousel,
  isRepurposingToCarousel = false,
  onReviseScript,
  isRevisingScript = false,
  performanceContext = '',
  consistencyStats,
  productionSettings = DEFAULT_PRODUCTION_SETTINGS,
  onUpdateProductionSettings,
  onOpenSettings,
  scriptLearnings = [],
  onAnalyzeScriptPerformance,
  isAnalyzingScriptPerformance = false,
  scriptAnalysisError = null,
  onToggleArchiveScript,
  onOpenStoryboardForScript,
  mobileScreen = 'overview',
  onChangeMobileScreen,
  viewMode,
  onChangeViewMode,
  autoDocSyncEnabled = false,
  hasGoogleDocsToken = false,
  docSyncingScriptIds,
  docSyncErrorMap,
  onManualSyncScriptDoc,
  onToggleScriptAutoDocSync,
  viralFormulaBias = '',
  onTriggerScriptNextMoveChip,
  onAddToPipeline,
  onLoadMultipliedCarousel,
  speakingPaceWpm = 150,
  editingSoftware,
  defaultCaptionListStyle = 'cinematic',
  savedCtas = [],
  defaultTargetDurationSeconds,
  creatorHandle,
  defaultCarouselSlideCount = 7,
  onOpenSfxVault,
  activeProfileId,
  imageNotesRefreshKey = 0,
  onOpenImageNoteForScript,
  onSaveBriefScript,
  onOpenVisualStudio,
  visualKit = null,
  externalInspectorRequest = null,
  onConsumeExternalInspectorRequest,
  onOpenVideoEditor,
  onOpenPipelineTab,
  userId,
  nicheHint,
  onRunDirectorNudge,
  onCreateProjectForFormat,
  postAdaptToast = null,
  onDismissPostAdaptToast,
  autoSelectShelfForScriptId = null,
  openNewProjectNonce = 0,
  showCreateLaunchpad = false,
  onDismissCreateLaunchpad,
  onOpenLibraryProjects,
  creatorMasteryDna = null,
  onUpdateSkillMastery,
  readyToFilmUnshotCount = 0,
  aiAgentOpen = false,
  onDuplicateScript,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [studioBriefModalState, setStudioBriefModalState] = useState<{
    isOpen: boolean;
    mode: ScriptBriefMode;
    editingScript: ScriptBlueprint | null;
    initialBriefOverride?: ScriptBriefInterviewModalProps['initialBrief'];
  } | null>(null);
  const seriesModeEnabled = productionSettings.seriesModeEnabled;
  const activeScript = useMemo(
    () =>
      scripts.find((s) => s.id === activeScriptId) ??
      scripts.find((s) => !s.archived) ??
      scripts[0] ??
      null,
    [scripts, activeScriptId]
  );

  // Sprint D2 — Per-beat Storyboard Reference Frame state (Shot Lists & Storyboards only)
  const [storyboardFrameCreditCost, setStoryboardFrameCreditCost] = useState<number>(
    STORYBOARD_FRAME_CREDIT_COST
  );
  const [generatingFrameBeatIds, setGeneratingFrameBeatIds] = useState<Record<string, boolean>>({});
  const [frameErrorByBeatId, setFrameErrorByBeatId] = useState<
    Record<string, StoryboardFrameErrorState | undefined>
  >({});
  const [frameStyleByBeatId, setFrameStyleByBeatId] = useState<
    Record<string, StoryboardFrameStylePreset | undefined>
  >({});
  const [storyboardLightboxBeatId, setStoryboardLightboxBeatId] = useState<string | null>(null);

  useEffect(() => {
    setStoryboardLightboxBeatId(null);
  }, [activeScript?.id]);

  // Keep storyboard frame credit badge synced with server planCatalog when on visual shelves
  const activeSupportsFrames = activeScript
    ? supportsStoryboardReferenceFrames(resolveStudioShelf(activeScript))
    : false;
  useEffect(() => {
    if (!activeSupportsFrames) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/scripts/storyboard-frame/config', {
          credentials: 'include',
          headers: { 'X-UI-Language': getActiveUiLanguage() },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          creditCost?: unknown;
        };
        const serverCost = Number(data?.creditCost);
        if (!cancelled && Number.isFinite(serverCost) && serverCost > 0) {
          setStoryboardFrameCreditCost(Math.floor(serverCost));
        }
      } catch {
        // Silent fallback to STORYBOARD_FRAME_CREDIT_COST
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSupportsFrames]);
  const matchedSfxInput = useMemo(() => {
    if (!activeScript) {
      return { contentText: '', explicitCues: [] as string[], packTitle: '' };
    }
    const explicitCues: string[] = [];
    for (const beat of activeScript.timeline || []) {
      const cue = String(beat.audioOrCutCue || '').trim();
      if (cue) explicitCues.push(cue);
    }
    const textParts: string[] = [];
    const pushIf = (v?: string | null) => {
      const s = String(v || '').trim();
      if (s) textParts.push(s);
    };
    pushIf(activeScript.title);
    pushIf(activeScript.audioDirection);
    pushIf(activeScript.full_spoken_script);
    for (const sec of activeScript.sections || []) {
      pushIf(sec.spoken_line);
      pushIf(sec.visual_cue);
      pushIf(sec.delivery_note);
    }
    for (const beat of activeScript.timeline || []) {
      pushIf(beat.audioOrCutCue);
      pushIf(beat.visualCue);
      pushIf(beat.spokenScript);
      pushIf(beat.voiceover);
      pushIf(beat.onScreenText);
      pushIf(beat.notesOrDeliverable);
    }
    return {
      contentText: textParts.join('\n'),
      explicitCues,
      packTitle: activeScript.title || 'Script',
    };
  }, [activeScript]);
  const activeFormat: ProductionFormat = useMemo(
    () => (activeScript ? inferBestProductionFormatForExistingScript(activeScript) : 'talking_head'),
    [activeScript]
  );
  const [desktopCanvasMode, setDesktopCanvasMode] = useState<DesktopScriptCanvasMode>('spoken');
  const [desktopInspectorTab, setDesktopInspectorTab] = useState<DesktopInspectorTab>('brief');
  const [mobileLibrarySheetOpen, setMobileLibrarySheetOpen] = useState(false);
  const [mobileInspectorSheetOpen, setMobileInspectorSheetOpen] = useState(false);
  const [isXlViewport, setIsXlViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1280px)').matches
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(max-width: 767px)').matches
  );
  const [isLibraryCollapsed, setIsLibraryCollapsed] = useState<boolean>(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1280px)').matches
  );
  // Auto-collapse right Script Inspector when Ask AI drawer opens at <= 1440px so middle studio column stays >= 320px
  useEffect(() => {
    if (!aiAgentOpen || typeof window === 'undefined') return;
    if (window.innerWidth <= 1440) {
      setIsInspectorOpen(false);
    }
  }, [aiAgentOpen]);
  const [newScriptMenuOpen, setNewScriptMenuOpen] = useState(false);
  const [mobileNewScriptSheetOpen, setMobileNewScriptSheetOpen] = useState(false);
  const [newProjectPickerOpen, setNewProjectPickerOpen] = useState(false);
  const lastHandledNewProjectNonceRef = useRef<number>(0);
  useEffect(() => {
    if (openNewProjectNonce > 0 && openNewProjectNonce !== lastHandledNewProjectNonceRef.current) {
      lastHandledNewProjectNonceRef.current = openNewProjectNonce;
      setNewProjectPickerOpen(true);
    }
  }, [openNewProjectNonce]);
  const [mobileAiSheetOpen, setMobileAiSheetOpen] = useState(false);
  const [mobileExportSheetOpen, setMobileExportSheetOpen] = useState(false);
  const [mobileMoreSheetOpen, setMobileMoreSheetOpen] = useState(false);
  const [copiedPlainText, setCopiedPlainText] = useState(false);
  const [blueprintsModalOpen, setBlueprintsModalOpen] = useState(false);
  const [voiceBrainstormOpen, setVoiceBrainstormOpen] = useState(false);
  const [voiceBrainstormText, setVoiceBrainstormText] = useState('');
  const [voiceBrainstormError, setVoiceBrainstormError] = useState<string | null>(null);
  const [localShelfToast, setLocalShelfToast] = useState<{
    id: string;
    message: string;
    shelfId: StudioShelfId;
  } | null>(null);
  const shelfToastTimerRef = useRef<number | null>(null);
  const [dismissedStarterScriptIds, setDismissedStarterScriptIds] = useState<Record<string, boolean>>({});
  const [clientReviewModalOpen, setClientReviewModalOpen] = useState(false);
  const [clientReviewPreviewConfig, setClientReviewPreviewConfig] =
    useState<ScriptReviewShareConfig | null>(null);
  const newScriptMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqXl = window.matchMedia('(min-width: 1280px)');
    const mqMobile = window.matchMedia('(max-width: 767px)');
    const onXlChange = (event: MediaQueryListEvent) => {
      setIsXlViewport(event.matches);
      setIsInspectorOpen(event.matches);
    };
    const onMobileChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches);
    };
    setIsXlViewport(mqXl.matches);
    setIsMobileViewport(mqMobile.matches);
    if (typeof mqXl.addEventListener === 'function') {
      mqXl.addEventListener('change', onXlChange);
      mqMobile.addEventListener('change', onMobileChange);
      return () => {
        mqXl.removeEventListener('change', onXlChange);
        mqMobile.removeEventListener('change', onMobileChange);
      };
    }
    mqXl.addListener(onXlChange);
    mqMobile.addListener(onMobileChange);
    return () => {
      mqXl.removeListener(onXlChange);
      mqMobile.removeListener(onMobileChange);
    };
  }, []);

  useEffect(() => {
    updateLiveWorkspaceState({
      activeStudioInspectorTab: desktopInspectorTab,
      openMobileSheet: mobileLibrarySheetOpen
        ? 'script-library'
        : mobileInspectorSheetOpen
          ? 'script-inspector'
          : null,
    });
  }, [desktopInspectorTab, mobileLibrarySheetOpen, mobileInspectorSheetOpen]);

  useEffect(() => {
    if (!externalInspectorRequest) return;
    setDesktopInspectorTab(externalInspectorRequest.tab);
    if (externalInspectorRequest.openSheet !== false) {
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setMobileInspectorSheetOpen(true);
      } else {
        setIsInspectorOpen(true);
      }
    }
    onConsumeExternalInspectorRequest?.();
  }, [externalInspectorRequest, onConsumeExternalInspectorRequest]);

  const lastAdaptiveScriptKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeScript) return;
    const key = `${activeScript.id}::${activeScript.format || activeScript.productionFormat || ''}`;
    if (lastAdaptiveScriptKeyRef.current !== key) {
      lastAdaptiveScriptKeyRef.current = key;
      setDesktopCanvasMode('spoken');
      updateLiveWorkspaceState({ activeBeatIndex: 0 });
    }
  }, [activeScript]);
  const captionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isEditorFullscreen, setIsEditorFullscreen] = useState(false);
  const activeScriptLearning = useMemo(
    () =>
      activeScript
        ? scriptLearnings.find((l) => l.sourceScriptId === activeScript.id) ?? null
        : null,
    [scriptLearnings, activeScript]
  );

  // Self-Teaching AI Playbook state & non-blocking background learning hooks
  const [isPlaybookOpen, setIsPlaybookOpen] = useState(false);
  const [playbookInitialTab, setPlaybookInitialTab] = useState<PlaybookTab>('rules');
  const [playbookRules, setPlaybookRules] = useState<ScriptPlaybookRule[]>([]);
  const [playbookExemplars, setPlaybookExemplars] = useState<GoldenExemplar[]>([]);
  const [playbookStats, setPlaybookStats] = useState<ScriptPlaybookStats>({
    totalRules: 0,
    totalExemplars: 0,
    rulesAppliedCount: 0,
  });
  const [playbookLoading, setPlaybookLoading] = useState(false);
  const [isPinningGolden, setIsPinningGolden] = useState(false);
  const [learningToast, setLearningToast] = useState<{
    message: string;
    tab: PlaybookTab;
  } | null>(null);
  const learnDebounceTimerRef = useRef<number | null>(null);
  const learningToastTimerRef = useRef<number | null>(null);
  const activeScriptRef = useRef<ScriptBlueprint | null>(activeScript);
  activeScriptRef.current = activeScript;

  const playbookBadgeCount = playbookStats.totalRules + playbookStats.totalExemplars;

  const showPlaybookToast = (message: string, tab: PlaybookTab = 'rules') => {
    setLearningToast({ message, tab });
    if (learningToastTimerRef.current) {
      window.clearTimeout(learningToastTimerRef.current);
    }
    learningToastTimerRef.current = window.setTimeout(() => {
      setLearningToast(null);
      learningToastTimerRef.current = null;
    }, 6500);
  };

  const refreshPlaybook = async () => {
    setPlaybookLoading(true);
    try {
      const profileParam = encodeURIComponent(activeProfileId || 'default');
      const res = await aiFetch(`/api/scripts/playbook?profileId=${profileParam}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok) {
        setPlaybookRules(Array.isArray(data.rules) ? data.rules : []);
        setPlaybookExemplars(Array.isArray(data.exemplars) ? data.exemplars : []);
        setPlaybookStats(
          data.stats || {
            totalRules: Array.isArray(data.rules) ? data.rules.length : 0,
            totalExemplars: Array.isArray(data.exemplars) ? data.exemplars.length : 0,
            rulesAppliedCount: 0,
          }
        );
      }
    } catch {
      // fail-open; never block script editing
    } finally {
      setPlaybookLoading(false);
    }
  };

  useEffect(() => {
    void refreshPlaybook();
    return () => {
      if (learnDebounceTimerRef.current) window.clearTimeout(learnDebounceTimerRef.current);
      if (learningToastTimerRef.current) window.clearTimeout(learningToastTimerRef.current);
    };
  }, [activeProfileId]);

  const isActiveScriptGolden = useMemo(() => {
    if (!activeScript) return false;
    return playbookExemplars.some((ex) => ex.scriptId === activeScript.id && ex.pinned);
  }, [activeScript, playbookExemplars]);

  const fireBackgroundEditLearning = async (params: {
    script: ScriptBlueprint;
    quickRewriteFeedback?: string;
    overrideStage?: ProductionStage;
  }) => {
    const { script, quickRewriteFeedback, overrideStage } = params;
    const hasSnapshot =
      Array.isArray(script.initialAiBeatsSnapshot) && script.initialAiBeatsSnapshot.length > 0;
    const hasFeedback = Boolean(quickRewriteFeedback && quickRewriteFeedback.trim().length >= 8);
    if (!hasSnapshot && !hasFeedback) return;

    try {
      const res = await aiFetch('/api/scripts/learn-from-edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: activeProfileId || 'default',
          scriptId: script.id,
          title: script.title,
          format: script.productionFormat || script.format || 'talking_head',
          idealLength: script.targetLength || '35-45s',
          structureArchetype: script.structureArchetype,
          initialBeats: script.initialAiBeatsSnapshot || [],
          currentBeats: (script.timeline || []).map((b, idx) => ({
            id: b.id,
            beatIndex: idx,
            label: b.section,
            section: b.section,
            spokenScript: b.spokenScript,
            voiceover: b.voiceover,
            onScreenText: b.onScreenText,
          })),
          lastDistilledDiffHash: script.lastDistilledDiffHash || null,
          quickRewriteFeedback: quickRewriteFeedback || null,
          appliedRuleIds: script.appliedRuleIds || [],
          productionStage: overrideStage || script.productionStage || null,
          qualityAudit: script.qualityAudit || null,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.ok) return;

      const latest = activeScriptRef.current;
      if (
        latest &&
        latest.id === script.id &&
        typeof data.diffHash === 'string' &&
        data.diffHash &&
        data.diffHash !== latest.lastDistilledDiffHash &&
        !data.skipped
      ) {
        onUpdateScript({
          ...latest,
          lastDistilledDiffHash: data.diffHash,
        });
      }

      const newRulesCount = Array.isArray(data.newRules) ? data.newRules.length : 0;
      const reinforcedCount = Array.isArray(data.reinforcedRules) ? data.reinforcedRules.length : 0;
      const promotedExemplar = Boolean(data.autoPromotedExemplar);

      if (newRulesCount > 0 || reinforcedCount > 0 || promotedExemplar) {
        void refreshPlaybook();
      }
      if (newRulesCount > 0) {
        showPlaybookToast(
          t('studio:plurals.playbookLearnedPrefs', { count: newRulesCount }),
          'rules'
        );
      } else if (promotedExemplar) {
        showPlaybookToast(t('studio:plurals.playbookSavedExemplar'), 'exemplars');
      }
    } catch {
      // strictly non-blocking fail-open
    }
  };

  const scheduleSilentEditLearning = (nextScript: ScriptBlueprint) => {
    if (
      !Array.isArray(nextScript.initialAiBeatsSnapshot) ||
      nextScript.initialAiBeatsSnapshot.length === 0
    ) {
      return;
    }
    if (learnDebounceTimerRef.current) {
      window.clearTimeout(learnDebounceTimerRef.current);
    }
    learnDebounceTimerRef.current = window.setTimeout(() => {
      learnDebounceTimerRef.current = null;
      const latest = activeScriptRef.current;
      if (latest && latest.id === nextScript.id) {
        void fireBackgroundEditLearning({ script: latest });
      }
    }, 2800);
  };

  const handleTogglePinGoldenExemplar = async (targetScript: ScriptBlueprint) => {
    if (isPinningGolden) return;
    setIsPinningGolden(true);
    try {
      const res = await aiFetch('/api/scripts/playbook/pin-exemplar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: activeProfileId || 'default',
          scriptId: targetScript.id,
          title: targetScript.title || 'Untitled Script',
          structureArchetype: targetScript.structureArchetype,
          format: targetScript.productionFormat || targetScript.format || 'talking_head',
          idealLength: targetScript.targetLength || '35-45s',
          beats: (targetScript.timeline || []).map((b, idx) => ({
            index: idx,
            section: b.section,
            spokenScript: b.spokenScript,
            voiceover: b.voiceover,
            onScreenText: b.onScreenText,
            visualCue: b.visualCue,
          })),
          whyItWorked: targetScript.goal || targetScript.subtitle || 'Creator-pinned Golden Example.',
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      await refreshPlaybook();
      if (data?.pinned) {
        showPlaybookToast('✦ Pinned to AI Playbook as a Golden Example', 'exemplars');
      }
    } catch {
      // ignore network failure
    } finally {
      setIsPinningGolden(false);
    }
  };

  const handleTogglePinRule = async (rule: ScriptPlaybookRule) => {
    const profileParam = encodeURIComponent(activeProfileId || 'default');
    const res = await aiFetch(`/api/scripts/playbook/${encodeURIComponent(rule.id)}?profileId=${profileParam}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: activeProfileId || 'default',
        pinned: !rule.pinned,
      }),
    });
    if (res.ok) {
      await refreshPlaybook();
    }
  };

  const handleEditRuleText = async (ruleId: string, nextRuleText: string) => {
    const profileParam = encodeURIComponent(activeProfileId || 'default');
    const res = await aiFetch(`/api/scripts/playbook/${encodeURIComponent(ruleId)}?profileId=${profileParam}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: activeProfileId || 'default',
        ruleText: nextRuleText,
      }),
    });
    if (res.ok) {
      await refreshPlaybook();
    }
  };

  const handleDeletePlaybookItem = async (itemId: string) => {
    const profileParam = encodeURIComponent(activeProfileId || 'default');
    const res = await aiFetch(`/api/scripts/playbook/${encodeURIComponent(itemId)}?profileId=${profileParam}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await refreshPlaybook();
    }
  };

  const handleTogglePinExemplarItem = async (exemplar: GoldenExemplar) => {
    const profileParam = encodeURIComponent(activeProfileId || 'default');
    const res = await aiFetch(`/api/scripts/playbook/${encodeURIComponent(exemplar.id)}?profileId=${profileParam}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: activeProfileId || 'default',
        pinned: !exemplar.pinned,
      }),
    });
    if (res.ok) {
      await refreshPlaybook();
    }
  };


  const [internalStudioViewMode, setInternalStudioViewMode] = useState<'editor' | 'pipeline'>('editor');
  const studioViewMode = viewMode ?? internalStudioViewMode;
  const setStudioViewMode = (nextMode: 'editor' | 'pipeline') => {
    if (onChangeViewMode) {
      onChangeViewMode(nextMode);
    } else {
      setInternalStudioViewMode(nextMode);
    }
  };
  const docErrorIds = useMemo(
    () => new Set(Object.keys(docSyncErrorMap || {}).filter((k) => Boolean(docSyncErrorMap?.[k]))),
    [docSyncErrorMap]
  );
  const activeDocSyncStatus = activeScript
    ? getScriptDocSyncStatus(activeScript, {
        syncingIds: docSyncingScriptIds,
        errorIds: docErrorIds,
      })
    : 'unlinked';
  const [libraryView, setLibraryView] = useState<ScriptLibraryView>('active');
  const [librarySearch, setLibrarySearch] = useState('');
  const [stageFilter, setStageFilter] = useState<ProductionStage | 'all'>('all');
  const [activeShelfFilter, setActiveShelfFilter] = useState<StudioShelfFilter>('all');
  const [activeFormatFilter, setActiveFormatFilter] = useState<VideoRadarFormatId | 'all'>('all');
  const [archiveNotice, setArchiveNotice] = useState<{
    scriptId: string;
    title: string;
    archived: boolean;
  } | null>(null);

  const { active: activeScripts, favorites: favoriteScripts, archived: archivedScripts } = useMemo(
    () => partitionScriptsByArchive(scripts),
    [scripts]
  );

  // Base pool respects Active / Favorites / Archive tab for shelf live counts
  const libraryViewPool = useMemo(
    () =>
      libraryView === 'archive'
        ? archivedScripts
        : libraryView === 'favorites'
          ? favoriteScripts
          : activeScripts,
    [libraryView, activeScripts, favoriteScripts, archivedScripts]
  );

  const shelfCounts = useMemo(
    () => computeStudioShelfCounts(libraryViewPool),
    [libraryViewPool]
  );

  const filteredScripts = useMemo(() => {
    const base = filterScriptLibrary(scripts, {
      view: libraryView,
      stageFilter,
      searchQuery: librarySearch,
    });
    return filterScriptsByShelfAndFormat(base, activeShelfFilter, activeFormatFilter);
  }, [scripts, libraryView, stageFilter, librarySearch, activeShelfFilter, activeFormatFilter]);

  const showShelfConfirmationToast = (message: string, shelfId: StudioShelfId) => {
    setLocalShelfToast({ id: `${Date.now()}`, message, shelfId });
    if (shelfToastTimerRef.current) {
      window.clearTimeout(shelfToastTimerRef.current);
    }
    shelfToastTimerRef.current = window.setTimeout(() => {
      setLocalShelfToast(null);
      shelfToastTimerRef.current = null;
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (shelfToastTimerRef.current) {
        window.clearTimeout(shelfToastTimerRef.current);
      }
    };
  }, []);

  // Auto-route shelf filter when Express Adapt or external redirect lands on a project
  const lastAutoRoutedScriptIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autoSelectShelfForScriptId) return;
    if (lastAutoRoutedScriptIdRef.current === autoSelectShelfForScriptId) return;
    const target = scripts.find((s) => s.id === autoSelectShelfForScriptId);
    if (!target) return;
    lastAutoRoutedScriptIdRef.current = autoSelectShelfForScriptId;
    const targetShelf = resolveStudioShelf(target);
    setActiveShelfFilter((prev) => (prev === 'all' || prev === targetShelf ? prev : targetShelf));
    setActiveFormatFilter('all');
    setLibraryView('active');
    setDesktopCanvasMode('spoken');
  }, [autoSelectShelfForScriptId, scripts]);

  const handleSelectShelfFilter = (nextShelf: StudioShelfFilter) => {
    setActiveShelfFilter(nextShelf);
    setActiveFormatFilter('all');
  };

  const handleCreateFromFormatPicker = (
    formatId: VideoRadarFormatId,
    shelfId?: StudioShelfId
  ) => {
    setNewProjectPickerOpen(false);
    setNewScriptMenuOpen(false);
    setMobileNewScriptSheetOpen(false);
    const resolvedShelf = shelfId || getStudioShelfConfig(
      formatId === 'talking_head'
        ? 'scripts'
        : formatId === 'cinematic_broll' || formatId === 'before_after' || formatId === 'pov_day_in_life'
          ? 'shot_lists'
          : formatId === 'street_interview' || formatId === 'skit_character'
            ? 'dialogue_skits'
            : 'storyboards'
    ).id;

    let created: ScriptBlueprint | void = undefined;
    if (onCreateProjectForFormat) {
      created = onCreateProjectForFormat(formatId, { shelfId: resolvedShelf });
    } else if (onSaveBriefScript) {
      const starter = buildStarterProjectForFormat(formatId, {
        dayNumber: activeScripts.length + 1,
        seriesTotal: productionSettings.seriesTotal || 30,
        targetDurationSeconds: defaultTargetDurationSeconds || undefined,
      });
      onSaveBriefScript(starter, null);
      created = starter;
    } else {
      onCreateBlankScript();
    }

    const nextShelf = created ? resolveStudioShelf(created) : resolvedShelf;
    setActiveShelfFilter((prev) => (prev === 'all' ? 'all' : nextShelf));
    setActiveFormatFilter('all');
    setLibraryView('active');
    setDesktopCanvasMode('spoken');
    onChangeMobileScreen?.('editor');
    if (created) {
      setDismissedStarterScriptIds((prev) => ({ ...prev, [created.id]: true }));
      const routing = resolvePostAdaptShelfRouting(created);
      showShelfConfirmationToast(routing.toastMessage, routing.shelfId);
    } else {
      const shelfCfg = getStudioShelfConfig(nextShelf);
      showShelfConfirmationToast(`Created in ${shelfCfg.label}`, nextShelf);
    }
  };

  const handleFavoriteAction = (targetScript: ScriptBlueprint, nextFavorite: boolean) => {
    onUpdateScript(setScriptFavoriteState(targetScript, nextFavorite));
  };

  const handleArchiveAction = (targetScript: ScriptBlueprint, nextArchived: boolean) => {
    if (onToggleArchiveScript) {
      onToggleArchiveScript(targetScript.id, nextArchived);
    } else {
      onUpdateScript({
        ...targetScript,
        archived: nextArchived,
        archivedAt: nextArchived ? new Date().toISOString() : undefined,
        updatedAt: new Date().toISOString(),
      });
    }
    setArchiveNotice({
      scriptId: targetScript.id,
      title: targetScript.title || 'Untitled Script',
      archived: nextArchived,
    });
    if (activeScript?.id === targetScript.id) {
      const nextId = pickNextVisibleScriptId(scripts, targetScript.id, libraryView);
      if (nextId) onSelectScript(nextId);
    }
  };

  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const nextSuggestedDay = useMemo(
    () => scripts.reduce((m, s) => Math.max(m, s.dayNumber), 30) + 1,
    [scripts]
  );

  // Quick-generate inline panel
  const [showQuickGen, setShowQuickGen] = useState(false);
  const [quickTopic, setQuickTopic] = useState('');
  const [quickNotes, setQuickNotes] = useState('');
  const [quickDay, setQuickDay] = useState(nextSuggestedDay);
  const [quickTargetSeconds, setQuickTargetSeconds] = useState<number>(40);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [taxonomyState, setTaxonomyState] = useState<VideoTaxonomyUiState>(
    DEFAULT_VIDEO_TAXONOMY_UI_STATE
  );

  // Per-beat AI Rewrite state
  const [rewritingBeatId, setRewritingBeatId] = useState<string | null>(null);
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);

  // Alternative On-Screen Text Hooks (0-5s) generation & one-click copy state
  const [isGeneratingHooks, setIsGeneratingHooks] = useState(false);
  const [hooksError, setHooksError] = useState<string | null>(null);
  const [copiedHookId, setCopiedHookId] = useState<string | null>(null);
  const copiedHookTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedHookTimerRef.current) {
        window.clearTimeout(copiedHookTimerRef.current);
      }
    };
  }, []);

  // Read-through rehearsal timer
  const [showRehearsal, setShowRehearsal] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  // Delete confirmation modal
  const [pendingDeleteScript, setPendingDeleteScript] = useState<ScriptBlueprint | null>(null);

  // Full Script Redo / Adjust drawer state
  const [showRedoPanel, setShowRedoPanel] = useState(false);
  const [redoInstruction, setRedoInstruction] = useState('');
  const [redoTargetSeconds, setRedoTargetSeconds] = useState<number>(40);
  const [redoError, setRedoError] = useState<string | null>(null);
  const [undoRedoSnapshot, setUndoRedoSnapshot] = useState<ScriptBlueprint | null>(null);

  // 2nd-Pass "Director Polish" state (Gemini 3.1 Pro High / Medium quality pass + Undo snapshot)
  const [isPolishingScript, setIsPolishingScript] = useState(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [prePolishSnapshot, setPrePolishSnapshot] = useState<ScriptBlueprint | null>(null);
  const [polishReviewReport, setPolishReviewReport] = useState<{
    scriptId: string;
    summary: string;
    isFallback?: boolean;
    upgrades: Array<{
      target: string;
      before: string;
      after: string;
      reason: string;
    }>;
  } | null>(null);

  // Context-Aware "Add Rhythm & Liveness" cadence pass + Undo snapshot + brief inline highlights
  const [isRunningRhythmPass, setIsRunningRhythmPass] = useState(false);
  const [rhythmError, setRhythmError] = useState<string | null>(null);
  const [preRhythmSnapshot, setPreRhythmSnapshot] = useState<ScriptBlueprint | null>(null);
  const [rhythmReviewReport, setRhythmReviewReport] = useState<{
    scriptId: string;
    summary: string;
    totalInjected: number;
    changedBeatCount: number;
    byBeatId: Record<string, InjectedRhythmPhrase[]>;
    isFlashActive: boolean;
  } | null>(null);
  const rhythmFlashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rhythmFlashTimerRef.current) {
        window.clearTimeout(rhythmFlashTimerRef.current);
      }
    };
  }, []);

  // Unified Export / Download menu (.txt, .pdf, .docx, .fcpxml, .edl, .srt, Google Docs)
  const [exportingFormat, setExportingFormat] = useState<ScriptExportFormat | 'fcpxml' | 'edl' | 'srt' | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  // Desktop organized action toolbar popovers (AI Enhance, Export, More)
  const [aiEnhanceMenuOpen, setAiEnhanceMenuOpen] = useState(false);
  const [desktopExportMenuOpen, setDesktopExportMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [addedToPipelineMap, setAddedToPipelineMap] = useState<Record<string, boolean>>({});
  const aiEnhanceMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopExportMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const availableStyleProfiles = useMemo(
    () => (styleProfiles && styleProfiles.length > 0 ? styleProfiles : [activeStyle]),
    [styleProfiles, activeStyle]
  );
  const [quickStyleId, setQuickStyleId] = useState<string>(activeStyle.id);
  const [redoStyleId, setRedoStyleId] = useState<string>(activeStyle.id);

  useEffect(() => {
    setQuickStyleId(activeStyle.id);
    setRedoStyleId(activeStyle.id);
  }, [activeStyle.id]);

  // One-Shoot Campaign Multiplier state
  const [showMultiplierModal, setShowMultiplierModal] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!activeScript || studioViewMode !== 'editor') return;
      const target = event.target as HTMLElement | null;
      const blocked = showMultiplierModal || Boolean(pendingDeleteScript);
      const action = resolveFullscreenShortcutAction(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          targetTagName: target?.tagName,
          targetIsContentEditable: target?.isContentEditable,
        },
        isEditorFullscreen,
        blocked
      );
      if (action === 'enter') {
        event.preventDefault();
        setIsEditorFullscreen(true);
      } else if (action === 'exit') {
        event.preventDefault();
        setIsEditorFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeScript, isEditorFullscreen, studioViewMode, showMultiplierModal, pendingDeleteScript]);
  const [isMultiplyingCampaign, setIsMultiplyingCampaign] = useState(false);
  const [multiplierError, setMultiplierError] = useState<string | null>(null);
  const [copiedMultKey, setCopiedMultKey] = useState<string | null>(null);
  const [multiplierResult, setMultiplierResult] = useState<{
    carouselTitle: string;
    carouselSlides: Array<{
      slideNumber: number;
      role: string;
      headline: string;
      body: string;
      visualCue: string;
    }>;
    trialHooks: Array<{
      angle: string;
      visualOpener: string;
      spokenHook: string;
      whyItWorks: string;
    }>;
    storyTeasers: Array<{
      frameLabel: string;
      overlayCopy: string;
      interactiveSticker: string;
    }>;
  } | null>(null);

  useEffect(() => {
    if (!aiEnhanceMenuOpen && !desktopExportMenuOpen && !moreMenuOpen && !newScriptMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (aiEnhanceMenuOpen && aiEnhanceMenuRef.current && !aiEnhanceMenuRef.current.contains(target)) {
        setAiEnhanceMenuOpen(false);
      }
      if (
        desktopExportMenuOpen &&
        desktopExportMenuRef.current &&
        !desktopExportMenuRef.current.contains(target)
      ) {
        setDesktopExportMenuOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
      if (newScriptMenuOpen && newScriptMenuRef.current && !newScriptMenuRef.current.contains(target)) {
        setNewScriptMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAiEnhanceMenuOpen(false);
        setDesktopExportMenuOpen(false);
        setMoreMenuOpen(false);
        setNewScriptMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [aiEnhanceMenuOpen, desktopExportMenuOpen, moreMenuOpen, newScriptMenuOpen]);

  const handleSelectProvenBlueprint = (blueprint: ProvenScriptBlueprint) => {
    setBlueprintsModalOpen(false);
    const structureContract = compileProvenBlueprintByIdContract(blueprint.id);
    setStudioBriefModalState({
      isOpen: true,
      mode: 'from_scratch',
      editingScript: null,
      initialBriefOverride: {
        blueprintId: blueprint.id,
        blueprintName: blueprint.name,
        targetDurationSec: snapBriefDurationSec(blueprint.durationSec),
        structureContract,
      },
    });
  };

  const handleRunVoiceBrainstorm = async () => {
    const cleaned = voiceBrainstormText.trim();
    if (cleaned.length < 3) {
      setVoiceBrainstormError('Speak or type at least a quick phrase about your video idea.');
      return;
    }
    setVoiceBrainstormError(null);
    try {
      await onQuickGenerateScript({
        topic: cleaned.slice(0, 120),
        personalNotes: cleaned,
        dayNumber: activeScripts.length + 1,
        seriesTotal: productionSettings.seriesTotal || 30,
        targetDurationSeconds:
          defaultTargetDurationSeconds || activeStyle.targetDurationSeconds || 40,
        styleId: quickStyleId,
      });
      setVoiceBrainstormText('');
      setVoiceBrainstormOpen(false);
    } catch (err) {
      setVoiceBrainstormError(
        err instanceof Error ? err.message : 'Could not generate a draft right now. Please try again.'
      );
    }
  };

  const handleStartWritingBlank = () => {
    if (!activeScript) {
      onCreateBlankScript();
      return;
    }
    setDismissedStarterScriptIds((prev) => ({ ...prev, [activeScript.id]: true }));
    setDesktopCanvasMode('spoken');
    const firstBeatId = activeScript.timeline?.[0]?.id;
    window.requestAnimationFrame(() => {
      const target =
        (firstBeatId
          ? (document.getElementById(`beat-spoken-${firstBeatId}`) as HTMLTextAreaElement | null)
          : null) ||
        (document.querySelector('[data-testid="desktop-script-spoken-canvas"] textarea') as HTMLTextAreaElement | null);
      target?.focus();
    });
  };

  const openNewScriptAction = (path: 'brief' | 'blueprints' | 'voice' | 'blank') => {
    setNewScriptMenuOpen(false);
    setMobileNewScriptSheetOpen(false);
    if (path === 'brief') {
      setStudioBriefModalState({
        isOpen: true,
        mode: 'from_scratch',
        editingScript: null,
      });
      return;
    }
    if (path === 'blueprints') {
      setBlueprintsModalOpen(true);
      return;
    }
    if (path === 'voice') {
      setVoiceBrainstormError(null);
      setVoiceBrainstormOpen(true);
      return;
    }
    onCreateBlankScript();
    setDesktopCanvasMode('spoken');
  };

  useEffect(() => {
    if (!timerRunning) return;
    const start = Date.now() - elapsedMs;
    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  const wordCount = activeScript ? countSpokenWords(activeScript.timeline) : 0;
  const estSeconds = activeScript
    ? computeScriptTotalDurationSeconds(activeScript, speakingPaceWpm)
    : 0;
  const activeCanvasLayoutMode = resolveStudioCanvasMode(activeScript);
  const activeShelfId = resolveStudioShelf(activeScript);
  const activeShelfConfig = getStudioShelfConfig(activeShelfId);
  const activeIsShotList = activeCanvasLayoutMode === 'shot_list';
  const activeIsHybridStoryboard = activeCanvasLayoutMode === 'hybrid_storyboard';
  const activeIsDualRoleScript = activeCanvasLayoutMode === 'dual_role_script';
  const activeCanvasTabs = activeScript ? activeShelfConfig.tabs : SCRIPT_STUDIO_CANVAS_TABS;
  const shotListTimelineSeconds =
    activeIsShotList && activeScript?.timeline?.length
      ? Math.round(
          activeScript.timeline.reduce(
            (sum, beat) =>
              sum +
              (typeof beat.targetDurationSeconds === 'number' && beat.targetDurationSeconds > 0
                ? beat.targetDurationSeconds
                : 0),
            0
          )
        )
      : 0;
  const scriptTargetSeconds =
    activeIsShotList &&
    typeof activeScript?.targetDurationSeconds === 'number' &&
    activeScript.targetDurationSeconds > 0
      ? Math.round(activeScript.targetDurationSeconds)
      : activeIsShotList && shotListTimelineSeconds > 0
        ? shotListTimelineSeconds
        : activeScript
          ? resolvePitchTargetDurationSeconds({
              pitchTargetLength: activeScript.targetDurationSeconds ?? activeScript.targetLength,
              styleTargetSeconds: defaultTargetDurationSeconds || activeStyle.targetDurationSeconds,
              fallbackSeconds: 50,
            })
          : resolvePitchTargetDurationSeconds({
              styleTargetSeconds: defaultTargetDurationSeconds || activeStyle.targetDurationSeconds,
              fallbackSeconds: 50,
            });
  const [dynamicMinWords, dynamicMaxWords] = getWordBudgetForSeconds(
    scriptTargetSeconds,
    speakingPaceWpm
  );

  // Live zero-cost spoken-craft linter (debounced 300ms, 0 API calls) & Pre-Flight Audit state
  const activeSpokenText = useMemo(() => {
    if (!activeScript) return '';
    const beatLines = (activeScript.timeline || [])
      .map((b) => String(b.spokenScript || '').trim())
      .filter(Boolean);
    if (beatLines.length > 0) return beatLines.join('\n');
    return String(activeScript.full_spoken_script || '').trim();
  }, [activeScript]);

  const isVisualOnlyMontage = useMemo(() => {
    if (!activeScript) return false;
    return isVisualMontageProject({
      audioStyle: (activeScript.creativeBrief as { audioStyle?: string } | undefined)?.audioStyle,
      audioDirection: activeScript.audioDirection,
      format: activeScript.format,
      productionFormat: activeScript.productionFormat,
      spokenText: activeSpokenText,
      shotCount: activeScript.timeline?.length ?? 0,
    });
  }, [activeScript, activeSpokenText]);

  const activeDeliveryPace: DeliveryPace =
    speakingPaceWpm <= 135 ? 'calm' : speakingPaceWpm >= 165 ? 'brisk' : 'natural';

  const [liveCraftLint, setLiveCraftLint] = useState<SpokenCraftLintResult | null>(() =>
    activeSpokenText && !isVisualOnlyMontage
      ? lintSpokenScript({
          text: activeSpokenText,
          targetDurationSec: scriptTargetSeconds,
          deliveryPace: activeDeliveryPace,
        })
      : null
  );

  useEffect(() => {
    if (!activeSpokenText || isVisualOnlyMontage) {
      setLiveCraftLint(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setLiveCraftLint(
        lintSpokenScript({
          text: activeSpokenText,
          targetDurationSec: scriptTargetSeconds,
          deliveryPace: activeDeliveryPace,
        })
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [activeSpokenText, isVisualOnlyMontage, scriptTargetSeconds, activeDeliveryPace]);

  const [preFlightDrawerOpen, setPreFlightDrawerOpen] = useState(false);
  const [preFlightLoading, setPreFlightLoading] = useState(false);
  const [preFlightError, setPreFlightError] = useState<string | null>(null);
  const [preFlightVerdict, setPreFlightVerdict] = useState<PreFlightAuditResponse | null>(null);

  useEffect(() => {
    setPreFlightVerdict(null);
    setPreFlightError(null);
  }, [activeScript?.id]);

  const handleRunPreFlightCheck = async () => {
    if (!activeScript) return;
    setPreFlightDrawerOpen(true);
    const spoken = activeSpokenText.trim();
    const visualShotLines = (activeScript.timeline || [])
      .map((b, idx) => {
        const beatAny = b as unknown as Record<string, unknown>;
        const visualDesc =
          b.actionAndLighting ||
          (typeof beatAny.visualDirection === 'string' ? beatAny.visualDirection : '') ||
          (typeof beatAny.visualCue === 'string' ? beatAny.visualCue : '') ||
          b.notesOrDeliverable ||
          '';
        const parts = [
          `Shot ${idx + 1} (${b.timeSegment || '—'} · ${b.section || 'Beat'})`,
          visualDesc ? `Visual: ${visualDesc}` : '',
          b.onScreenText ? `Text: "${b.onScreenText}"` : '',
          b.audioOrCutCue ? `Audio/Cut: ${b.audioOrCutCue}` : '',
          b.deliveryNote ? `Note: ${b.deliveryNote}` : '',
        ].filter(Boolean);
        return parts.join(' | ');
      })
      .filter(Boolean)
      .join('\n');

    if (!isVisualOnlyMontage && !spoken) {
      setPreFlightError('Add at least one spoken line before running a Pre-Flight Check.');
      setPreFlightVerdict(null);
      return;
    }
    if (isVisualOnlyMontage && !visualShotLines && !spoken) {
      setPreFlightError('Add at least one shot beat before running a visual montage Pre-Flight Check.');
      setPreFlightVerdict(null);
      return;
    }

    setPreFlightLoading(true);
    setPreFlightError(null);
    try {
      const res = await aiFetch('/api/scripts/preflight-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptText: spoken,
          mode: isVisualOnlyMontage ? 'visual_montage' : 'spoken',
          shotCount: activeScript.timeline?.length || 0,
          audioStyle: isVisualOnlyMontage
            ? 'music_sfx_only'
            : (activeScript.creativeBrief as { audioStyle?: string } | undefined)?.audioStyle,
          visualNotes:
            visualShotLines ||
            (activeScript.audioDirection ? `Audio: ${activeScript.audioDirection}` : undefined),
          targetDurationSec: scriptTargetSeconds,
          deliveryPace: activeDeliveryPace,
          platform: 'instagram_reels',
          creatorDna: creatorMasteryDna || undefined,
          pipelineContext: {
            readyToFilmUnshotCount,
          },
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (PreFlightAuditResponse & { error?: string; retryAfterSec?: number; retryAfterSeconds?: number })
        | null;
      if (res.status === 429) {
        const waitSec =
          data?.retryAfterSec ??
          data?.retryAfterSeconds ??
          (Number(res.headers.get('Retry-After')) || 30);
        setPreFlightError(
          data?.error ||
            `Too many Pre-Flight checks right now — please wait ${waitSec}s and try again. Your edits are safely kept.`
        );
        return;
      }
      if (res.status === 401) {
        setPreFlightError(
          'Session expired — sign in again to save/run (your draft is safely kept locally).'
        );
        return;
      }
      if (!res.ok || !data || data.ok !== true) {
        throw new Error(data?.error || 'Pre-Flight Audit could not complete. Please retry.');
      }
      setPreFlightVerdict(data);
      if (onUpdateScript && activeScript) {
        onUpdateScript({
          ...activeScript,
          lastPreFlightScore: data.finalScore,
          lastPreFlightAt: new Date().toISOString(),
        });
      }
      if (onUpdateSkillMastery) {
        const nextMastery = updateSkillMasteryFromPreFlight(
          creatorMasteryDna?.skillMastery,
          data
        );
        onUpdateSkillMastery(nextMastery);
      }
    } catch (err) {
      setPreFlightError(
        err instanceof Error ? err.message : 'Pre-Flight Audit failed. Please retry.'
      );
    } finally {
      setPreFlightLoading(false);
    }
  };
  const pacing = evaluatePacing(wordCount, dynamicMinWords, dynamicMaxWords);

  const paceReport = useMemo(
    () => (activeScript ? analyzeScriptPacing(activeScript, speakingPaceWpm) : null),
    [activeScript, speakingPaceWpm]
  );
  const [focusedPaceBeatId, setFocusedPaceBeatId] = useState<string | null>(null);

  const handleFocusPaceBeat = (beatId: string) => {
    setFocusedPaceBeatId(beatId);
    if (desktopCanvasMode === 'teleprompter') {
      setDesktopCanvasMode('spoken');
    }
    const idx = activeScript?.timeline?.findIndex((b) => b.id === beatId) ?? -1;
    if (idx >= 0) {
      updateLiveWorkspaceState({ activeBeatIndex: idx });
    }
    window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-beat-id="${beatId}"]`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    window.setTimeout(() => {
      setFocusedPaceBeatId((curr) => (curr === beatId ? null : curr));
    }, 2200);
  };

  useEffect(() => {
    setRedoTargetSeconds(scriptTargetSeconds || 40);
    setRedoError(null);
    setUndoRedoSnapshot(null);
  }, [activeScript?.id, scriptTargetSeconds]);

  const handleRunScriptRedo = async (mode: 'replace' | 'copy') => {
    if (!activeScript || !onReviseScript) return;
    setRedoError(null);
    const trimmed = redoInstruction.trim();
    const isLengthChanged = Math.round(redoTargetSeconds) !== Math.round(scriptTargetSeconds);
    if (!trimmed && !isLengthChanged) {
      setRedoError('Describe what to adjust or pick a new target length first.');
      return;
    }
    const previousSnapshot = mode === 'replace' ? { ...activeScript } : null;
    try {
      await onReviseScript({
        script: activeScript,
        adjustmentInstructions:
          trimmed || `Re-pace and refine this script cleanly to ~${redoTargetSeconds} seconds.`,
        targetDurationSeconds: redoTargetSeconds,
        mode,
        styleId: redoStyleId,
        ...toTaxonomyRequestPayload(taxonomyState),
      });
      if (previousSnapshot) {
        setUndoRedoSnapshot(previousSnapshot);
      }
      setRedoInstruction('');
      setShowRedoPanel(false);
    } catch (err) {
      setRedoError(err instanceof Error ? err.message : 'Failed to redo script.');
    }
  };

  const handleRunDirectorPolish = async () => {
    if (!activeScript || isPolishingScript) return;
    setIsPolishingScript(true);
    setPolishError(null);
    const exactSnapshot: ScriptBlueprint = JSON.parse(JSON.stringify(activeScript));
    try {
      const res = await aiFetch('/api/director/polish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'script',
          script: activeScript,
          productionFormat: activeFormat,
          cameraGear: productionSettings.cameraGear || '',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        summaryNote?: string;
        polishedTitle?: string;
        polishedSubtitle?: string;
        polishedCaption?: string;
        timelineUpdates?: Array<{
          beatIndex?: number;
          onScreenText?: string;
          spokenScript?: string;
          visualCue?: string;
          cameraAndFraming?: string;
          actionAndLighting?: string;
          audioOrCutCue?: string;
          voiceover?: string;
          notesOrDeliverable?: string;
        }>;
        changes?: Array<{
          target: string;
          before: string;
          after: string;
          reason: string;
        }>;
        _structuredFallback?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Director Polish could not complete.');
      }

      const incomingUpdates = Array.isArray(data.timelineUpdates) ? data.timelineUpdates : [];
      const mergedTimeline: TimelineBeat[] = applyDirectorPolishTimelineUpdates(
        activeScript.timeline,
        incomingUpdates,
        activeFormat
      );

      const polishedBlueprint: ScriptBlueprint = {
        ...activeScript,
        productionFormat: activeFormat,
        title: data.polishedTitle?.trim() || activeScript.title,
        subtitle: data.polishedSubtitle?.trim() || activeScript.subtitle,
        timeline: mergedTimeline,
        caption: data.polishedCaption?.trim() || activeScript.caption,
        updatedAt: new Date().toISOString(),
      };

      setPrePolishSnapshot(exactSnapshot);
      onUpdateScript(polishedBlueprint);
      setPolishReviewReport({
        scriptId: activeScript.id,
        summary:
          data.summaryNote ||
          'Director Polish tightened the 3-second hook, spoken rhythm, and camera framing.',
        isFallback: Boolean(data._structuredFallback),
        upgrades: Array.isArray(data.changes) ? data.changes : [],
      });
    } catch (err) {
      setPolishError(err instanceof Error ? err.message : 'Director Polish failed.');
    } finally {
      setIsPolishingScript(false);
    }
  };

  const handleUndoDirectorPolish = () => {
    if (!prePolishSnapshot) return;
    onUpdateScript({
      ...prePolishSnapshot,
      updatedAt: new Date().toISOString(),
    });
    setPrePolishSnapshot(null);
    setPolishReviewReport(null);
  };

  const handleAcceptDirectorPolish = () => {
    setPrePolishSnapshot(null);
    setPolishReviewReport(null);
  };

  const handleRunRhythmAndLiveness = async () => {
    if (!activeScript || isRunningRhythmPass) return;
    setRhythmError(null);
    setIsRunningRhythmPass(true);

    const exactSnapshot: ScriptBlueprint = {
      ...activeScript,
      studioSetup: { ...activeScript.studioSetup },
      timeline: activeScript.timeline.map((b) => ({
        ...b,
        ...(Array.isArray(b.rhythmPhrases) ? { rhythmPhrases: [...b.rhythmPhrases] } : {}),
      })),
      ...(activeScript.textHooks
        ? { textHooks: activeScript.textHooks.map((h) => ({ ...h })) }
        : {}),
    };

    try {
      const beatsPayload = activeScript.timeline.map((beat) => ({
        id: beat.id,
        timeSegment: beat.timeSegment || '',
        section: beat.section || '',
        spokenScript:
          activeFormat === 'voiceover_broll'
            ? (beat.voiceover || beat.spokenScript || '').trim()
            : (beat.spokenScript || '').trim(),
        visualCue: beat.visualCue || '',
        onScreenText: beat.onScreenText || '',
      }));

      if (!beatsPayload.some((b) => b.spokenScript.length > 0)) {
        throw new Error('Add spoken script lines before running Add Rhythm & Liveness.');
      }

      const res = await aiFetch('/api/scripts/rhythm-liveness', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeScript.title,
          targetDurationSeconds: scriptTargetSeconds || activeScript.targetDurationSeconds,
          productionFormat: activeFormat,
          beats: beatsPayload,
          styleDNA: activeStyle,
          ecoMode: ultraEcoMode,
        }),
      });

      const data = (await res.json()) as Partial<ValidatedRhythmPassResult> & {
        error?: string;
        _structuredFallback?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Add Rhythm & Liveness could not complete.');
      }

      const validatedBeats = Array.isArray(data.beats) ? data.beats : [];
      const byBeatId: Record<string, InjectedRhythmPhrase[]> = {};

      const updatedTimeline: TimelineBeat[] = activeScript.timeline.map((beat, idx) => {
        const matched =
          validatedBeats.find((item) => item.beatId === beat.id) || validatedBeats[idx];
        if (!matched) return beat;

        const injected = Array.isArray(matched.injectedPhrases) ? matched.injectedPhrases : [];
        if (injected.length > 0) {
          byBeatId[beat.id] = injected;
        }

        const nextSpoken = matched.spokenScript || beat.spokenScript;
        const nextRhythmPhrases =
          injected.length > 0 ? injected.map((p) => p.phrase) : undefined;

        if (activeFormat === 'voiceover_broll') {
          return {
            ...beat,
            voiceover: nextSpoken,
            spokenScript: beat.spokenScript?.trim() ? nextSpoken : beat.spokenScript,
            rhythmPhrases: nextRhythmPhrases,
          };
        }
        return {
          ...beat,
          spokenScript: nextSpoken,
          rhythmPhrases: nextRhythmPhrases,
        };
      });

      const updatedBlueprint: ScriptBlueprint = {
        ...activeScript,
        productionFormat: activeFormat,
        timeline: updatedTimeline,
        updatedAt: new Date().toISOString(),
      };

      setPreRhythmSnapshot(exactSnapshot);
      onUpdateScript(updatedBlueprint);
      setRhythmReviewReport({
        scriptId: activeScript.id,
        summary:
          data.summary ||
          'Injected context-matched rhythm beats synced to your Edit Guide.',
        totalInjected: typeof data.totalInjected === 'number' ? data.totalInjected : Object.values(byBeatId).reduce((acc, arr) => acc + arr.length, 0),
        changedBeatCount:
          typeof data.changedBeatCount === 'number'
            ? data.changedBeatCount
            : Object.keys(byBeatId).length,
        byBeatId,
        isFlashActive: true,
      });

      if (rhythmFlashTimerRef.current) {
        window.clearTimeout(rhythmFlashTimerRef.current);
      }
      rhythmFlashTimerRef.current = window.setTimeout(() => {
        setRhythmReviewReport((curr) =>
          curr ? { ...curr, isFlashActive: false } : null
        );
      }, 4500);
    } catch (err) {
      setRhythmError(
        err instanceof Error ? err.message : 'Add Rhythm & Liveness failed.'
      );
    } finally {
      setIsRunningRhythmPass(false);
    }
  };

  const handleUndoRhythmPass = () => {
    if (!preRhythmSnapshot) return;
    if (rhythmFlashTimerRef.current) {
      window.clearTimeout(rhythmFlashTimerRef.current);
      rhythmFlashTimerRef.current = null;
    }
    onUpdateScript({
      ...preRhythmSnapshot,
      updatedAt: new Date().toISOString(),
    });
    setPreRhythmSnapshot(null);
    setRhythmReviewReport(null);
    setRhythmError(null);
  };

  const handleDismissRhythmReview = () => {
    setPreRhythmSnapshot(null);
    setRhythmReviewReport(null);
    setRhythmError(null);
  };

  const handleFieldChange = <K extends keyof ScriptBlueprint>(
    field: K,
    value: ScriptBlueprint[K]
  ) => {
    if (!activeScript) return;
    let updatedScript: ScriptBlueprint;
    if (field === 'productionFormat') {
      const nextProd = value as ProductionFormat;
      const formatMap: Record<ProductionFormat, VideoRadarFormatId> = {
        talking_head: 'talking_head',
        cinematic_visual: 'cinematic_broll',
        text_over_broll: 'pov_day_in_life',
        voiceover_broll: 'voiceover_broll',
        hybrid:
          activeScript.creativeBrief?.adaptFormatId === 'street_interview' ||
          activeScript.creativeBrief?.adaptFormatId === 'skit_character' ||
          activeScript.creativeBrief?.adaptFormatId === 'split_screen_comparison'
            ? activeScript.creativeBrief.adaptFormatId
            : 'split_screen_comparison',
        custom_plan: 'talking_head',
      };
      updatedScript = {
        ...reclassifyScriptFormatAndShelf(activeScript, formatMap[nextProd] || 'talking_head'),
        productionFormat: nextProd,
      };
    } else {
      const extraFields: Partial<ScriptBlueprint> =
        field === 'targetLength'
          ? { targetDurationSeconds: parsePitchDurationSeconds(String(value)) ?? undefined }
          : {};
      updatedScript = {
        ...activeScript,
        [field]: value,
        ...extraFields,
        updatedAt: new Date().toISOString(),
      };
    }
    onUpdateScript(updatedScript);
    if (
      field === 'productionStage' &&
      (value === 'shot' || value === 'edited' || value === 'posted')
    ) {
      void fireBackgroundEditLearning({
        script: updatedScript,
        overrideStage: value as ProductionStage,
      });
    }
  };

  const handleStudioSetupChange = (
    field: 'framingAndLighting' | 'bRollNeeded',
    value: string
  ) => {
    if (!activeScript) return;
    onUpdateScript({
      ...activeScript,
      studioSetup: {
        ...activeScript.studioSetup,
        [field]: value,
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleApplyTextHook = (hookText: string) => {
    if (!activeScript || activeScript.timeline.length === 0) return;
    const firstBeat = activeScript.timeline[0];
    const nextTimeline = activeScript.timeline.map((b, idx) =>
      idx === 0 ? { ...b, onScreenText: hookText } : b
    );
    onUpdateScript({
      ...activeScript,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    });
    void firstBeat;
  };

  const handleGenerateTextHooks = async () => {
    if (!activeScript) return;
    setHooksError(null);
    setIsGeneratingHooks(true);
    try {
      const firstBeat = activeScript.timeline[0];
      const res = await aiFetch('/api/scripts/text-hooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeScript.title,
          subtitle: activeScript.subtitle,
          goal: activeScript.goal,
          openingSpokenScript: firstBeat?.spokenScript || '',
          currentHook: firstBeat?.onScreenText || '',
          performanceContext: performanceContext || undefined,
          ecoMode: ultraEcoMode,
          ...toTaxonomyRequestPayload(taxonomyState),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate text hook alternatives.');
      }
      const nextHooks: TextHookOption[] = Array.isArray(data.textHooks)
        ? data.textHooks
            .filter((h: { text?: string }) => typeof h?.text === 'string' && h.text.trim())
            .map((h: { id?: string; style?: string; label?: string; text: string }, idx: number) => ({
              id: h.id || `hook-${Date.now()}-${idx}`,
              style: (h.style || 'simple') as TextHookOption['style'],
              label: h.label || 'Hook',
              text: h.text.trim(),
            }))
        : [];
      if (nextHooks.length === 0) {
        throw new Error('No hook alternatives were returned. Try again.');
      }
      onUpdateScript({
        ...activeScript,
        textHooks: nextHooks,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setHooksError(err instanceof Error ? err.message : 'Hook generation failed.');
    } finally {
      setIsGeneratingHooks(false);
    }
  };

  const handleCopyTextHook = async (hook: TextHookOption) => {
    const hookText = hook.text;
    let didCopy = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(hookText);
        didCopy = true;
      }
    } catch {
      didCopy = false;
    }

    if (!didCopy) {
      try {
        const ta = document.createElement('textarea');
        ta.value = hookText;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        didCopy = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        didCopy = false;
      }
    }

    if (didCopy) {
      setCopiedHookId(hook.id);
      if (copiedHookTimerRef.current) {
        window.clearTimeout(copiedHookTimerRef.current);
      }
      copiedHookTimerRef.current = window.setTimeout(() => {
        setCopiedHookId((curr) => (curr === hook.id ? null : curr));
        copiedHookTimerRef.current = null;
      }, 1500);
    }
  };

  const handleReorderBeats = (fromIndex: number, toIndex: number) => {
    if (!activeScript) return;
    const nextTimeline = reorderTimelineBeats(activeScript.timeline, fromIndex, toIndex);
    if (nextTimeline === activeScript.timeline) return;
    onUpdateScript({
      ...activeScript,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleResizeBeatDuration = (beatId: string, nextDurationSeconds: number) => {
    if (!activeScript) return;
    const nextTimeline = resizeTimelineBeatDuration(
      activeScript.timeline,
      beatId,
      nextDurationSeconds
    );
    if (nextTimeline === activeScript.timeline) return;
    onUpdateScript({
      ...activeScript,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleBeatChange = (
    beatId: string,
    field: keyof TimelineBeat,
    value: string
  ) => {
    if (!activeScript) return;
    const layoutMode = resolveStudioCanvasMode(activeScript);
    const usesStructuredVisuals =
      layoutMode === 'shot_list' || layoutMode === 'hybrid_storyboard';
    const nextTimeline = activeScript.timeline.map((b) => {
      if (b.id !== beatId) return b;
      const nextCamera = field === 'cameraAndFraming' ? value : (b.cameraAndFraming || '');
      const nextAction = field === 'actionAndLighting' ? value : (b.actionAndLighting || '');
      const visualCueSync =
        usesStructuredVisuals && (field === 'cameraAndFraming' || field === 'actionAndLighting')
          ? {
              visualCue: [nextCamera.trim(), nextAction.trim()].filter(Boolean).join(' — '),
            }
          : field === 'cameraAndFraming' && !b.visualCue
            ? { visualCue: value }
            : {};

      return {
        ...b,
        [field]: value,
        ...(field === 'spokenScript' ? { voiceover: value } : {}),
        ...(field === 'voiceover' ? { spokenScript: value } : {}),
        ...visualCueSync,
        ...(field === 'timeSegment' ? { targetDurationSeconds: undefined } : {}),
      };
    });
    const updatedScript: ScriptBlueprint = {
      ...activeScript,
      timeline: nextTimeline,
      ...syncScriptSpokenFieldsFromTimeline(nextTimeline),
      updatedAt: new Date().toISOString(),
    };
    onUpdateScript(updatedScript);
    scheduleSilentEditLearning(updatedScript);
  };

  const handleAddBeat = () => {
    if (!activeScript) return;
    const nextIdx = activeScript.timeline.length + 1;
    const layoutMode = resolveStudioCanvasMode(activeScript);
    const activeIsShotList = layoutMode === 'shot_list' || activeFormat === 'cinematic_visual';
    const activeIsHybrid = layoutMode === 'hybrid_storyboard';
    const activeIsDualRole = layoutMode === 'dual_role_script';
    const isInterview = activeScript.creativeBrief?.adaptFormatId === 'street_interview';
    const shotNum = String(nextIdx).padStart(2, '0');
    const newBeat: TimelineBeat = {
      id: `beat-${Date.now()}`,
      timeSegment: activeIsShotList
        ? `0:${String(Math.min(55, (nextIdx - 1) * 3)).padStart(2, '0')}–0:${String(
            Math.min(59, nextIdx * 3)
          ).padStart(2, '0')}`
        : `0:${String(Math.min(55, (nextIdx - 1) * 5)).padStart(2, '0')} – 0:${String(
            Math.min(59, nextIdx * 5)
          ).padStart(2, '0')}`,
      section: activeIsShotList
        ? `Shot ${shotNum}`
        : activeIsHybrid || activeIsDualRole
          ? `Beat ${shotNum}`
          : activeFormat === 'custom_plan'
            ? `Block ${nextIdx}`
            : `Beat ${nextIdx}`,
      visualCue: activeIsDualRole
        ? isInterview
          ? 'Tight street two-shot · mic pass to guest'
          : 'Shot / reverse-shot · Role A camera-right, Role B camera-left'
        : activeIsShotList || activeIsHybrid
          ? 'Medium shot · handheld movement'
          : 'B-Roll cutaway',
      onScreenText: activeIsShotList || activeIsHybrid || activeIsDualRole ? '' : 'KEY TAKEAWAY',
      spokenScript: activeIsDualRole
        ? isInterview
          ? 'HOST: \nGUEST: '
          : 'ROLE A: \nROLE B: '
        : '',
      ...(activeIsShotList
        ? {
            cameraAndFraming: 'Medium shot · eye-level · slow push-in',
            actionAndLighting: 'Subject action with natural directional key light',
            audioOrCutCue: 'Ambient sound design / crisp match cut',
            notesOrDeliverable: '24fps or 60fps slow-mo · hold steady for 2.5s',
          }
        : activeIsDualRole
          ? {
              cameraAndFraming: isInterview
                ? 'Handheld medium two-shot · whip cut on guest reaction'
                : 'Locked tripod · Role A looking camera-right, Role B looking camera-left',
              actionAndLighting: isInterview
                ? 'Pass handheld mic toward guest; natural street light'
                : '1-second prop/hoodie role swap; consistent practical desk light',
              audioOrCutCue: isInterview
                ? 'Live street ambience · hard cut on strongest answer'
                : '0.5s deadpan pause -> hard snap cut',
              notesOrDeliverable: isInterview
                ? 'Hold mic 2 extra seconds after answer to draw out follow-up'
                : 'Batch-film all Role A lines first, then swap prop for Role B',
            }
          : activeIsHybrid || activeFormat === 'voiceover_broll'
            ? {
                voiceover: '',
                cameraAndFraming: 'Close-up hands or process detail · slow handheld drift',
                actionAndLighting: 'Tactile physical action unfolding under natural/practical light',
                audioOrCutCue: 'Subtle ambient foley ducked -18dB under VO',
                notesOrDeliverable: 'Record VO close to mic; capture 60fps B-roll cutaway',
              }
            : activeFormat === 'text_over_broll'
              ? {
                  audioOrCutCue: 'Beat drop / cut cue',
                }
              : activeFormat === 'custom_plan'
              ? {
                  notesOrDeliverable: 'Deliverable notes & assets',
                }
              : {}),
    };
    onUpdateScript({
      ...activeScript,
      timeline: [...activeScript.timeline, newBeat],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRemoveBeat = (beatId: string) => {
    if (!activeScript || activeScript.timeline.length <= 1) return;
    onUpdateScript({
      ...activeScript,
      timeline: activeScript.timeline.filter((b) => b.id !== beatId),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRewriteBeat = async (beatId: string, overrideInstruction?: string) => {
    if (!activeScript) return;
    setRewriteError(null);
    const effectiveInstruction = (overrideInstruction ?? rewriteInstruction).trim();
    if (!effectiveInstruction) {
      setRewriteError('Enter a short instruction for how to punch up this beat.');
      return;
    }

    setRewritingBeatId(beatId);
    setIsRewriting(true);
    try {
      const res = await aiFetch('/api/scripts/rewrite-beat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: activeScript,
          beatId,
          instruction: effectiveInstruction,
          productionFormat: activeFormat,
          cameraGear: productionSettings.cameraGear || '',
          styleDNA: activeStyle,
          ecoMode: ultraEcoMode,
          ...toTaxonomyRequestPayload(taxonomyState),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not rewrite beat.');
      }

      const nextTimeline = activeScript.timeline.map((b) =>
        b.id === beatId
          ? {
              ...b,
              visualCue: data.visualCue ?? b.visualCue,
              onScreenText: data.onScreenText ?? b.onScreenText,
              spokenScript: data.spokenScript ?? b.spokenScript,
              ...(typeof data.cameraAndFraming === 'string'
                ? { cameraAndFraming: data.cameraAndFraming }
                : {}),
              ...(typeof data.actionAndLighting === 'string'
                ? { actionAndLighting: data.actionAndLighting }
                : {}),
              ...(typeof data.audioOrCutCue === 'string'
                ? { audioOrCutCue: data.audioOrCutCue }
                : {}),
              ...(typeof data.voiceover === 'string' ? { voiceover: data.voiceover } : {}),
              ...(typeof data.notesOrDeliverable === 'string'
                ? { notesOrDeliverable: data.notesOrDeliverable }
                : {}),
            }
          : b
      );
      const updatedAfterRewrite: ScriptBlueprint = {
        ...activeScript,
        timeline: nextTimeline,
        updatedAt: new Date().toISOString(),
      };
      onUpdateScript(updatedAfterRewrite);
      setRewritingBeatId(null);
      setRewriteInstruction('');
      // Non-blocking lightweight learning from explicit Quick Rewrite instruction
      void fireBackgroundEditLearning({
        script: updatedAfterRewrite,
        quickRewriteFeedback: effectiveInstruction,
      });
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : 'Beat rewrite failed.');
    } finally {
      setIsRewriting(false);
    }
  };

  const handleChangeFrameStylePreset = (
    beatId: string,
    preset: StoryboardFrameStylePreset
  ) => {
    setFrameStyleByBeatId((prev) => ({ ...prev, [beatId]: preset }));
  };

  const handleGenerateStoryboardFrame = async (
    beatId: string,
    preset: StoryboardFrameStylePreset = 'photoreal_frame'
  ) => {
    const currentScript = activeScriptRef.current;
    if (!currentScript) return;
    const targetBeat = currentScript.timeline.find((b) => b.id === beatId);
    if (!targetBeat) return;

    const scriptIdAtStart = currentScript.id;
    setFrameStyleByBeatId((prev) => ({ ...prev, [beatId]: preset }));
    setFrameErrorByBeatId((prev) => {
      if (!prev[beatId]) return prev;
      const next = { ...prev };
      delete next[beatId];
      return next;
    });
    setGeneratingFrameBeatIds((prev) => ({ ...prev, [beatId]: true }));

    try {
      const res = await aiFetch('/api/scripts/storyboard-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptId: currentScript.id,
          beatId,
          section: targetBeat.section || '',
          cameraAndFraming: targetBeat.cameraAndFraming || '',
          actionAndLighting: targetBeat.actionAndLighting || '',
          visualCue: targetBeat.visualCue || '',
          studioFramingAndLighting: currentScript.studioSetup?.framingAndLighting || '',
          cameraGear: productionSettings.cameraGear || '',
          formatId: currentScript.creativeBrief?.adaptFormatId || currentScript.format || '',
          aspectRatio: '9:16',
          stylePreset: preset,
          creatorVisualStyle: [activeStyle?.visualSignature, activeStyle?.defaultFraming]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
            .join(' · '),
        }),
      });
      await syncCreditsFromResponse(res);

      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        data = {};
      }

      const refunded =
        res.headers.get('X-Credits-Refunded')?.trim().toLowerCase() === 'true' ||
        Boolean(data.refunded);

      if (!res.ok) {
        const message =
          (typeof data.error === 'string' && data.error.trim()) ||
          (typeof data.message === 'string' && data.message.trim()) ||
          'Could not generate reference frame.';
        setFrameErrorByBeatId((prev) => ({
          ...prev,
          [beatId]: { message, refunded },
        }));
        return;
      }

      const imageUrl = typeof data.imageUrl === 'string' ? data.imageUrl.trim() : '';
      if (!isSafeStoryboardFrameUrl(imageUrl)) {
        setFrameErrorByBeatId((prev) => ({
          ...prev,
          [beatId]: {
            message: 'Received an invalid reference frame URL from the server.',
            refunded,
          },
        }));
        return;
      }

      const latestScript = activeScriptRef.current;
      if (!latestScript || latestScript.id !== scriptIdAtStart) return;

      const compiledPrompt =
        typeof data.compiledPrompt === 'string' ? data.compiledPrompt : undefined;
      const aspectRatio = data.aspectRatio === '16:9' ? '16:9' : '9:16';
      const nowIso = new Date().toISOString();

      const nextTimeline = latestScript.timeline.map((b) =>
        b.id === beatId
          ? {
              ...b,
              storyboardFrameUrl: imageUrl,
              storyboardFramePrompt: compiledPrompt,
              storyboardFrameAspect: aspectRatio as '9:16' | '16:9',
              storyboardFrameUpdatedAt: nowIso,
            }
          : b
      );
      const updatedScript: ScriptBlueprint = {
        ...latestScript,
        timeline: nextTimeline,
        updatedAt: nowIso,
      };
      activeScriptRef.current = updatedScript;
      onUpdateScript(updatedScript);
    } catch (err) {
      setFrameErrorByBeatId((prev) => ({
        ...prev,
        [beatId]: {
          message:
            err instanceof Error && err.message
              ? err.message
              : 'Network error while generating reference frame.',
          refunded: false,
        },
      }));
    } finally {
      setGeneratingFrameBeatIds((prev) => {
        const next = { ...prev };
        delete next[beatId];
        return next;
      });
    }
  };

  const handleRemoveStoryboardFrame = (beatId: string) => {
    const latestScript = activeScriptRef.current;
    if (!latestScript) return;
    const nowIso = new Date().toISOString();
    const nextTimeline = latestScript.timeline.map((b) => {
      if (b.id !== beatId) return b;
      const nextBeat: TimelineBeat = { ...b };
      delete nextBeat.storyboardFrameUrl;
      delete nextBeat.storyboardFramePrompt;
      delete nextBeat.storyboardFrameAspect;
      delete nextBeat.storyboardFrameUpdatedAt;
      return nextBeat;
    });
    const updatedScript: ScriptBlueprint = {
      ...latestScript,
      timeline: nextTimeline,
      updatedAt: nowIso,
    };
    activeScriptRef.current = updatedScript;
    onUpdateScript(updatedScript);
    setFrameErrorByBeatId((prev) => {
      if (!prev[beatId]) return prev;
      const next = { ...prev };
      delete next[beatId];
      return next;
    });
    if (storyboardLightboxBeatId === beatId) {
      setStoryboardLightboxBeatId(null);
    }
  };

  const handleQuickGenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickError(null);
    if (!quickTopic.trim()) {
      setQuickError('Enter a topic or episode title first.');
      return;
    }
    try {
      await onQuickGenerateScript({
        topic: quickTopic.trim(),
        personalNotes: quickNotes.trim(),
        dayNumber: quickDay,
        seriesTotal: 30,
        targetDurationSeconds: quickTargetSeconds,
        styleId: quickStyleId,
        ...toTaxonomyRequestPayload(taxonomyState),
      });
      setQuickTopic('');
      setQuickNotes('');
      setShowQuickGen(false);
      onChangeMobileScreen?.('editor');
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Generation failed.');
    }
  };

  const handleCopyMarkdown = async () => {
    if (!activeScript) return;
    try {
      await navigator.clipboard.writeText(scriptToMarkdownDocument(activeScript));
      setCopiedMarkdown(true);
      setExportFeedback('Copied Markdown');
      window.setTimeout(() => setCopiedMarkdown(false), 1800);
      window.setTimeout(() => setExportFeedback(null), 2400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyPlainText = async () => {
    if (!activeScript) return;
    try {
      await navigator.clipboard.writeText(scriptToPlainText(activeScript));
      setCopiedPlainText(true);
      setExportFeedback('Copied Plain Text');
      window.setTimeout(() => setCopiedPlainText(false), 1800);
      window.setTimeout(() => setExportFeedback(null), 2400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyCaption = async () => {
    if (!activeScript) return;
    try {
      await navigator.clipboard.writeText(activeScript.caption);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadExport = async (format: ScriptExportFormat | 'fcpxml' | 'edl' | 'srt') => {
    if (!activeScript) return;
    setExportingFormat(format);
    setExportFeedback(null);
    try {
      const slug = (activeScript.title || 'script')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || 'script';
      if (format === 'md') {
        downloadScriptAsMarkdown(activeScript);
        setExportFeedback('Downloaded .md');
      } else if (format === 'txt') {
        downloadScriptAsText(activeScript);
        setExportFeedback('Downloaded .txt');
      } else if (format === 'json') {
        downloadScriptAsJson(activeScript);
        setExportFeedback('Downloaded .json');
      } else if (format === 'pdf') {
        await downloadScriptAsPdf(activeScript);
        setExportFeedback('Downloaded .pdf');
      } else if (format === 'docx') {
        await downloadScriptAsWord(activeScript);
        setExportFeedback('Downloaded .docx');
      } else {
        const nleProject = buildNleProjectFromScript(activeScript, 24);
        if (format === 'fcpxml') {
          triggerTextFileDownload(`${slug}.fcpxml`, generateFcpxml(nleProject), 'application/xml');
          setExportFeedback('Downloaded .fcpxml');
        } else if (format === 'edl') {
          triggerTextFileDownload(`${slug}.edl`, generateEdl(nleProject), 'text/plain');
          setExportFeedback('Downloaded .edl');
        } else {
          triggerTextFileDownload(`${slug}.srt`, generateSrt(nleProject), 'application/x-subrip');
          setExportFeedback('Downloaded .srt');
        }
      }
      setDesktopExportMenuOpen(false);
      setMobileExportSheetOpen(false);
      window.setTimeout(() => setExportFeedback(null), 2600);
    } catch {
      setExportFeedback('Export failed');
      window.setTimeout(() => setExportFeedback(null), 2600);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleMultiplyCampaign = async () => {
    if (!activeScript || isMultiplyingCampaign) return;
    setShowMultiplierModal(true);
    setIsMultiplyingCampaign(true);
    setMultiplierError(null);
    try {
      const res = await aiFetch('/api/campaign/multiply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: {
            title: activeScript.title,
            category: activeScript.category,
            goal: activeScript.goal,
            lightingVisualVibe: activeScript.studioSetup?.framingAndLighting || '',
            timeline: (activeScript.timeline || []).map((b) => ({
              beatName: b.section,
              spokenAudio: b.spokenScript,
              visualAction: b.visualCue,
            })),
          },
          styleSummary: `${activeStyle.name} · ${activeStyle.voiceTone}`,
          viralFormulaBias,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not multiply this script right now.');
      }
      setMultiplierResult({
        carouselTitle: String(data.carouselTitle || activeScript.title),
        carouselSlides: Array.isArray(data.carouselSlides) ? data.carouselSlides : [],
        trialHooks: Array.isArray(data.trialHooks) ? data.trialHooks : [],
        storyTeasers: Array.isArray(data.storyTeasers) ? data.storyTeasers : [],
      });
    } catch (err) {
      setMultiplierError(err instanceof Error ? err.message : 'Campaign multiplication failed.');
    } finally {
      setIsMultiplyingCampaign(false);
    }
  };

  const copyMultiplierSnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMultKey(key);
      window.setTimeout(() => setCopiedMultKey(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const elapsedSeconds = (elapsedMs / 1000).toFixed(1);

  const renderLibraryPanelContent = (inMobileSheet: boolean) => (
    <div className={inMobileSheet ? 'space-y-3' : 'bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-3'}>
      {!inMobileSheet && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-left">
            <h2 className="font-display text-lg font-semibold tracking-tight text-[#f7f8f8]">
              {t('studio:scriptStudio.yourScriptLibrary')}
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#8a8f98]">
              (
              {libraryView === 'archive'
                ? archivedScripts.length
                : libraryView === 'favorites'
                  ? favoriteScripts.length
                  : activeScripts.length}
              )
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-testid={inMobileSheet ? 'mobile-sheet-guided-script-btn' : 'desktop-guided-script-btn'}
          onClick={() => {
            if (inMobileSheet) setMobileLibrarySheetOpen(false);
            setStudioBriefModalState({
              isOpen: true,
              mode: 'from_scratch',
              editingScript: null,
            });
          }}
          className="inline-flex items-center justify-center gap-1.5 w-full min-h-[44px] md:min-h-0 px-3 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('studio:scriptStudio.guidedScript')}</span>
        </button>
        <div className="flex flex-wrap gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              onCreateBlankScript();
              if (inMobileSheet) setMobileLibrarySheetOpen(false);
              onChangeMobileScreen?.('editor');
            }}
            className="flex-1 min-w-[84px] inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 text-xs font-medium text-[#d0d6e0] bg-[#191a1f] hover:text-[#f7f8f8] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{t('studio:scriptStudio.blank')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowQuickGen((prev) => !prev)}
            className="flex-1 min-w-[104px] inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[34px] px-2.5 py-1.5 text-xs font-medium text-[#f7f8f8] bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t('studio:scriptStudio.quickDraft')}</span>
          </button>
        </div>
      </div>

      {/* Quick AI Draft Form */}
      {showQuickGen && (
        <form
          onSubmit={async (e) => {
            await handleQuickGenSubmit(e);
            if (inMobileSheet) setMobileLibrarySheetOpen(false);
          }}
          className="pt-3 border-t border-[#1A2830] space-y-3"
        >
          <div>
            <label htmlFor={`quick-topic-${inMobileSheet ? 'm' : 'd'}`} className="block text-xs font-medium text-[#A2B3BC] mb-1">
              {t('studio:scriptStudio.episodeTopic')}
            </label>
            <input
              id={`quick-topic-${inMobileSheet ? 'm' : 'd'}`}
              type="text"
              value={quickTopic}
              onChange={(e) => setQuickTopic(e.target.value)}
              placeholder={t('studio:scriptStudio.eG3MistakesKillingRetention')}
              className="w-full px-2.5 py-1.5 min-h-[44px] md:min-h-0 text-base md:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
          <div>
            <label htmlFor={`quick-notes-${inMobileSheet ? 'm' : 'd'}`} className="block text-xs font-medium text-[#A2B3BC] mb-1">
              {t('studio:scriptStudio.yourSpecificAngleSettings')}
            </label>
            <textarea
              id={`quick-notes-${inMobileSheet ? 'm' : 'd'}`}
              rows={2}
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder={t('studio:scriptStudio.eGYourCoreTopicSetup')}
              className="w-full px-2.5 py-1.5 text-base md:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
          <div className={seriesModeEnabled ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
            {seriesModeEnabled && (
              <div>
                <label htmlFor={`quick-day-${inMobileSheet ? 'm' : 'd'}`} className="block text-xs font-medium text-[#A2B3BC] mb-1">
                  {t('studio:scriptStudio.dayNumber')}
                </label>
                <input
                  id={`quick-day-${inMobileSheet ? 'm' : 'd'}`}
                  type="number"
                  min={1}
                  max={365}
                  value={quickDay}
                  onChange={(e) => setQuickDay(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-1.5 min-h-[44px] md:min-h-0 text-base md:text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            )}
            <div>
              <label htmlFor={`quick-length-${inMobileSheet ? 'm' : 'd'}`} className="block text-xs font-medium text-[#A2B3BC] mb-1">
                {t('studio:scriptStudio.targetLength')}
              </label>
              <ObsidianSelect
                id={`quick-length-${inMobileSheet ? 'm' : 'd'}`}
                ariaLabel={t('studio:ariaLabels.targetLength')}
                size="sm"
                value={String(quickTargetSeconds)}
                onChange={(nextVal) => setQuickTargetSeconds(Number(nextVal) || 40)}
                options={VIDEO_LENGTH_PRESETS.map((sec) => ({
                  value: String(sec),
                  label: `~${sec} seconds`,
                }))}
                className="font-mono tabular-nums"
              />
            </div>
          </div>
          {availableStyleProfiles.length > 0 && (
            <div>
              <label htmlFor={`quick-style-${inMobileSheet ? 'm' : 'd'}`} className="block text-xs font-medium text-[#A2B3BC] mb-1">
                {t('studio:scriptStudio.scriptStyle')}
              </label>
              <ObsidianSelect
                id={`quick-style-${inMobileSheet ? 'm' : 'd'}`}
                ariaLabel={t('studio:ariaLabels.scriptStyle')}
                data-testid={inMobileSheet ? 'quick-gen-style-select-mobile' : 'quick-gen-style-select'}
                size="sm"
                value={quickStyleId}
                onChange={(nextVal) => {
                  setQuickStyleId(nextVal);
                  onSelectStyle?.(nextVal);
                }}
                options={availableStyleProfiles.map((profile) => ({
                  value: profile.id,
                  label: profile.name,
                }))}
              />
            </div>
          )}
          {quickError && (
            <p role="alert" className="text-xs text-[#FCA5A5]">
              {quickError}
            </p>
          )}
          <button
            type="submit"
            disabled={isGeneratingQuick}
            className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {isGeneratingQuick && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isGeneratingQuick ? 'Generating...' : t('studio:auto.generateScript')}</span>
            {!isGeneratingQuick && (
              <span className="ml-0.5 rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/10 text-[#08090a]/80 tabular-nums">
                5 cr
              </span>
            )}
          </button>
        </form>
      )}

      {/* Active vs Favorites vs Archive Library Switcher + Search */}
      <div className="space-y-2 pt-2 border-t border-white/[0.08]">
        <div
          role="tablist"
          aria-label={t('studio:scriptStudio.scriptLibraryView')}
          className="grid grid-cols-[1.25fr_1fr_1fr] gap-1 bg-[#08090a] border border-white/[0.09] rounded-lg p-1"
        >
          <button
            type="button"
            role="tab"
            data-testid={inMobileSheet ? 'mobile-script-library-tab-active' : 'script-library-tab-active'}
            aria-selected={libraryView === 'active'}
            onClick={() => setLibraryView('active')}
            className={`min-h-[40px] md:min-h-0 px-1 py-1.5 text-[10.5px] font-semibold rounded-md transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'active'
                ? 'bg-[#ffffff] text-[#08090a]'
                : 'text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            {t('studio:scriptStudio.active')}{activeScripts.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid={inMobileSheet ? 'mobile-script-library-tab-favorites' : 'script-library-tab-favorites'}
            aria-selected={libraryView === 'favorites'}
            onClick={() => setLibraryView('favorites')}
            className={`min-h-[40px] md:min-h-0 inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] font-semibold rounded-md transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'favorites'
                ? 'bg-[#ffffff] text-[#08090a]'
                : 'text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            <Star
              className={`w-3 h-3 shrink-0 ${libraryView === 'favorites' ? 'fill-[#08090a]' : 'text-[#8a8f98]'}`}
              aria-hidden="true"
            />
            {t('studio:scriptStudio.fav')}{favoriteScripts.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid={inMobileSheet ? 'mobile-script-library-tab-archive' : 'script-library-tab-archive'}
            aria-selected={libraryView === 'archive'}
            onClick={() => setLibraryView('archive')}
            className={`min-h-[40px] md:min-h-0 inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] font-semibold rounded-md transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'archive'
                ? 'bg-[#ffffff] text-[#08090a]'
                : 'text-[#8a8f98] hover:text-[#f7f8f8]'
            }`}
          >
            <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
            {t('studio:scriptStudio.arch')}{archivedScripts.length})
          </button>
        </div>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[#8a8f98] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label={t('studio:scriptStudio.searchScriptsInLibrary')}
            value={librarySearch}
            onChange={(e) => setLibrarySearch(e.target.value)}
            placeholder={
              libraryView === 'archive'
                ? t('studio:auto.searchArchivedScripts')
                : libraryView === 'favorites'
                  ? t('studio:auto.searchFavoriteScripts')
                  : t('studio:auto.searchActiveScripts')
            }
            className="w-full pl-8 pr-2.5 py-1.5 min-h-[44px] md:min-h-0 text-base md:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] bg-[#191a1f] border border-white/[0.12] rounded-lg focus:outline-none focus:border-[#7c3aed]"
          />
        </div>
      </div>

      {/* Production Shelf Filter Bar inside Mobile Library Sheet */}
      {inMobileSheet && (
        <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
          <div
            role="tablist"
            aria-label={t('studio:scriptStudio.productionStudioShelves')}
            data-testid="mobile-studio-shelf-filter-bar"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeShelfFilter === 'all'}
              data-testid="mobile-studio-shelf-tab-all"
              onClick={() => handleSelectShelfFilter('all')}
              className={`shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeShelfFilter === 'all'
                  ? 'bg-[#F1F5F6] text-[#070B0E] border-[#F1F5F6]'
                  : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6] hover:border-white/[0.22]'
              }`}
            >
              <span>{t('studio:scriptStudio.all')}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-80">
                ({shelfCounts.all})
              </span>
            </button>
            {STUDIO_SHELF_ORDER.map((shelfId) => {
              const cfg = getStudioShelfConfig(shelfId);
              const isActive = activeShelfFilter === shelfId;
              return (
                <button
                  key={shelfId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`mobile-studio-shelf-tab-${shelfId}`}
                  onClick={() => handleSelectShelfFilter(shelfId)}
                  className={`shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? cfg.accent.activePill
                      : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6] hover:border-white/[0.22]'
                  }`}
                >
                  {!isActive && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.accent.cardDot}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{cfg.label}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({shelfCounts[shelfId]})
                  </span>
                </button>
              );
            })}
          </div>
          {activeShelfFilter !== 'all' && getShelfFormats(activeShelfFilter).length > 1 && (
            <div
              role="group"
              aria-label={t('studio:auto.filterByFormat', { v1: getStudioShelfConfig(activeShelfFilter).label })}
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={activeFormatFilter === 'all'}
                onClick={() => setActiveFormatFilter('all')}
                className={`shrink-0 inline-flex items-center min-h-[32px] px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                  activeFormatFilter === 'all'
                    ? 'bg-white/[0.14] text-[#F1F5F6] border-white/[0.28] font-semibold'
                    : 'bg-[#090F13] text-[#7D939E] border-white/[0.08] hover:text-[#CBD5E1]'
                }`}
              >
                {t('studio:scriptStudio.allFormats')}
              </button>
              {getShelfFormats(activeShelfFilter).map((fmtId) => {
                const isFmtActive = activeFormatFilter === fmtId;
                const label =
                  fmtId === 'voiceover_broll'
                    ? 'VO + B-Roll'
                    : fmtId === 'storytelling_minidoc'
                      ? 'Mini-Doc'
                      : fmtId === 'tutorial_breakdown'
                        ? 'Tutorial'
                        : fmtId === 'listicle_tips'
                          ? 'Listicle'
                          : fmtId === 'split_screen_comparison'
                            ? 'Split-Screen'
                            : fmtId === 'before_after'
                              ? 'Before & After'
                              : VIDEO_RADAR_FORMAT_BY_ID[fmtId]?.shortLabel || fmtId;
                return (
                  <button
                    key={fmtId}
                    type="button"
                    aria-pressed={isFmtActive}
                    onClick={() => setActiveFormatFilter(fmtId)}
                    className={`shrink-0 inline-flex items-center min-h-[32px] px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                      isFmtActive
                        ? `${getStudioShelfConfig(activeShelfFilter).accent.badge} font-semibold`
                        : 'bg-[#090F13] text-[#7D939E] border-white/[0.08] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pipeline Stage Filter Row */}
      <div
        className="flex flex-wrap gap-1"
        role="group"
        aria-label={t('studio:scriptStudio.filterScriptsByProductionStage')}
      >
        <button
          type="button"
          onClick={() => setStageFilter('all')}
          className={`min-h-[36px] md:min-h-0 px-2 py-1 text-[11px] font-mono rounded-md border cursor-pointer transition-colors ${
            stageFilter === 'all'
              ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
              : 'bg-[#08090a] text-[#8a8f98] border-white/[0.09] hover:text-[#f7f8f8]'
          }`}
        >
          {t('studio:scriptStudio.all')}
        </button>
        {PRODUCTION_STAGES.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => setStageFilter(st.id)}
            className={`min-h-[36px] md:min-h-0 px-2 py-1 text-[11px] font-mono rounded-md border cursor-pointer transition-colors ${
              stageFilter === st.id
                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                : 'bg-[#08090a] text-[#8a8f98] border-white/[0.09] hover:text-[#f7f8f8]'
            }`}
          >
            {st.shortLabel}
          </button>
        ))}
      </div>

      {/* Saved Scripts List */}
      <div
        data-testid={inMobileSheet ? 'mobile-script-library-list' : 'script-library-list'}
        className={`divide-y divide-[#1A2830] border-t border-[#1A2830] ${
          inMobileSheet ? '' : '-mx-4 px-4 md:max-h-[56dvh] overflow-y-auto'
        }`}
      >
        {filteredScripts.length === 0 ? (
          <p className="py-6 text-xs text-[#7D939E] text-center">
            {libraryView === 'archive'
              ? archivedScripts.length === 0
                ? t('studio:auto.yourArchiveLibraryIsEmpty')
                : t('studio:auto.noArchivedScriptsMatchThis')
              : libraryView === 'favorites'
                ? favoriteScripts.length === 0
                  ? t('studio:auto.noFavoriteScriptsYetTap')
                  : t('studio:auto.noFavoriteScriptsMatchThis')
                : activeScripts.length === 0
                  ? archivedScripts.length === 0
                    ? t('studio:auto.noScriptsYetCreateYour')
                    : t('studio:auto.allScriptsAreArchivedCreate')
                  : t('studio:auto.noActiveScriptsMatch', { v1: librarySearch || getStageMeta(stageFilter as ProductionStage).label })}
          </p>
        ) : (
          filteredScripts.map((item) => {
            const isSelected = activeScript?.id === item.id;
            const summary = buildStudioLibraryCardSummary(item, speakingPaceWpm);
            const shelfCfg = getStudioShelfConfig(summary.shelfId);
            const stageLabel = getStageMeta(getScriptStage(item)).shortLabel;
            const archived = isScriptArchived(item);
            const favorited = isScriptFavorite(item);
            return (
              <div
                key={item.id}
                data-testid={`studio-library-card-${item.id}`}
                data-shelf={summary.shelfId}
                className={`py-2.5 pl-2.5 border-l-2 flex flex-col gap-1 transition-colors ${shelfCfg.accent.cardBorder} ${
                  isSelected
                    ? inMobileSheet
                      ? 'bg-[#121E25] pr-2 rounded-r-lg'
                      : 'bg-[#121E25] -mr-4 pr-4'
                    : 'hover:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-semibold uppercase tracking-wide whitespace-nowrap ${shelfCfg.accent.badge}`}
                  >
                    {summary.formatLabel}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {!archived && (
                      <button
                        type="button"
                        data-testid={`script-favorite-btn-${item.id}`}
                        aria-pressed={favorited}
                        title={favorited ? t('studio:auto.removeFromFavorites') : t('studio:auto.addToFavorites')}
                        aria-label={
                          favorited
                            ? t('studio:auto.removeFromFavorites2', { v1: item.title })
                            : t('studio:auto.favoriteScript', { v1: item.title })
                        }
                        onClick={() => handleFavoriteAction(item, !favorited)}
                        className={`inline-flex items-center justify-center min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 p-1 rounded-md transition-colors cursor-pointer ${
                          favorited
                            ? 'text-[#7dd3fc] hover:text-[#7dd3fc]'
                            : 'text-[#6D828D] hover:text-[#7dd3fc]'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${favorited ? 'fill-[#7dd3fc]' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                    <button
                      type="button"
                      title={archived ? t('studio:auto.restoreScriptToActive') : t('studio:auto.moveScriptToArchiveLibrary')}
                      aria-label={
                        archived
                          ? t('studio:auto.restoreScriptToActive2', { v1: item.title })
                          : t('studio:auto.archiveScript', { v1: item.title })
                      }
                      onClick={() => handleArchiveAction(item, !archived)}
                      className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 p-1 text-[#6D828D] hover:text-[#2BB3C0] rounded-md transition-colors cursor-pointer"
                    >
                      {archived ? (
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={t('studio:auto.deleteScript', { v1: item.title })}
                      onClick={() => setPendingDeleteScript(item)}
                      className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 p-1 text-[#6D828D] hover:text-[#F87171] rounded-md transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`script-library-item-${item.id}`}
                  onClick={() => {
                    onSelectScript(item.id);
                    if (inMobileSheet) setMobileLibrarySheetOpen(false);
                    onChangeMobileScreen?.('editor');
                  }}
                  className="w-full min-w-0 min-h-[44px] md:min-h-0 flex flex-col justify-center text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#38bdf8] gap-1"
                >
                  <div
                    className={`text-[13.5px] leading-snug line-clamp-2 ${
                      isSelected ? 'font-semibold text-[#F1F5F6]' : 'font-medium text-[#CBD5E1]'
                    }`}
                  >
                    {item.title || t('studio:auto.untitled', { v1: shelfCfg.singular })}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[10.5px] tabular-nums text-[#8CA0AB]">
                    <span className="text-[#9EB1BC]">{stageLabel}</span>
                    <span aria-hidden="true" className="text-[#2C404C]">·</span>
                    {seriesModeEnabled && summary.shelfId === 'scripts' && (
                      <span className="text-[#2BB3C0]">
                        D{item.dayNumber}/{item.seriesTotal}
                      </span>
                    )}
                    <span className="text-[#CBD5E1]">{summary.primaryStat}</span>
                    <span aria-hidden="true" className="text-[#2C404C]">·</span>
                    <span>{summary.secondaryStat}</span>
                    {summary.tagLabel && (
                      <>
                        <span aria-hidden="true" className="text-[#2C404C]">·</span>
                        <span className={`whitespace-nowrap ${shelfCfg.accent.text}`}>{summary.tagLabel}</span>
                      </>
                    )}
                  </div>
                  {summary.speakerRoles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {summary.speakerRoles.slice(0, 3).map((role) => (
                        <span
                          key={role}
                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-500/12 border border-emerald-400/30 font-mono text-[9.5px] font-bold uppercase text-[#6EE7B7]"
                        >
                          {role}
                        </span>
                      ))}
                    </div>
                  )}
                  {summary.previewText && (
                    <div className="text-[11px] text-[#6D828D] line-clamp-1 leading-tight">
                      “{summary.previewText}”
                    </div>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const renderNewScriptOptions = () => (
    <div className="space-y-1">
      <button
        type="button"
        role="menuitem"
        data-testid="new-script-path-brief"
        onClick={() => openNewScriptAction('brief')}
        className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <span className="w-8 h-8 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/35 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-[#8b5cf6]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.guidedAiBrief')}</div>
          <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.smartStructureAwareInterview')}</div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="new-script-path-blueprints"
        onClick={() => openNewScriptAction('blueprints')}
        className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <span className="w-8 h-8 rounded-lg bg-[#2BB3C0]/15 border border-[#2BB3C0]/35 flex items-center justify-center shrink-0">
          <LayoutTemplate className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.n10ProvenBlueprints')}</div>
          <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.pickABattleTestedViralFormat')}</div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="new-script-path-voice"
        onClick={() => openNewScriptAction('voice')}
        className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <span className="w-8 h-8 rounded-lg bg-[#34D399]/15 border border-[#34D399]/35 flex items-center justify-center shrink-0">
          <Mic className="w-4 h-4 text-[#34D399]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.voiceBrainstorm')}</div>
          <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.speakARoughIdeaIntoAn')}</div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="new-script-path-blank"
        onClick={() => openNewScriptAction('blank')}
        className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <span className="w-8 h-8 rounded-lg bg-white/[0.06] border border-white/[0.12] flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4 text-[#C6D4DB]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.blankScript')}</div>
          <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.writeDirectlyFromScratch')}</div>
        </div>
      </button>
    </div>
  );

  const renderAiActionsContent = (forMobileSheet: boolean) => {
    if (!activeScript) return null;
    const closeMenu = () => {
      setAiEnhanceMenuOpen(false);
      setMobileAiSheetOpen(false);
    };
    const launchStoriesChip = buildScriptNextMoveChips(activeScript).find(
      (c) => c.actionKind === 'draft-launch-stories'
    );
    const itemCls = forMobileSheet
      ? 'w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left rounded-xl hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50'
      : 'w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50';

    return (
      <div className="space-y-0.5">
        {forMobileSheet ? (
          <button
            type="button"
            role="menuitem"
            data-testid="mobile-edit-brief-btn"
            onClick={() => {
              closeMenu();
              setStudioBriefModalState({
                isOpen: true,
                mode: activeScript.creativeBrief?.mode || 'from_scratch',
                editingScript: activeScript,
              });
            }}
            className={itemCls}
          >
            <RefreshCw className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.editBrief')}</div>
              <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.tuneAngleDurationStructure')}</div>
            </div>
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            data-testid="desktop-edit-brief-regenerate-btn"
            onClick={() => {
              closeMenu();
              setStudioBriefModalState({
                isOpen: true,
                mode: activeScript.creativeBrief?.mode || 'from_scratch',
                editingScript: activeScript,
              });
            }}
            className={itemCls}
          >
            <RefreshCw className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.editBrief')}</div>
              <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.tuneAngleDurationStructure')}</div>
            </div>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          data-testid="studio-ai-blueprints-btn"
          onClick={() => {
            closeMenu();
            setBlueprintsModalOpen(true);
          }}
          className={itemCls}
        >
          <LayoutTemplate className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.n10ProvenBlueprints')}</div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.startAScriptFromAViral')}</div>
          </div>
        </button>

        <button
          type="button"
          role="menuitem"
          data-testid="desktop-playbook-btn"
          onClick={() => {
            closeMenu();
            setPlaybookInitialTab('rules');
            setIsPlaybookOpen(true);
            void refreshPlaybook();
          }}
          className={itemCls}
        >
          <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#7dd3fc]">
              {t('studio:scriptStudio.aiPlaybook')}{playbookBadgeCount})
            </div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.learnedPreferencesGoldenExamples')}</div>
          </div>
        </button>

        <button
          type="button"
          role="menuitem"
          data-testid="desktop-pin-golden-btn"
          disabled={isPinningGolden}
          aria-pressed={isActiveScriptGolden}
          onClick={() => {
            closeMenu();
            void handleTogglePinGoldenExemplar(activeScript);
          }}
          className={itemCls}
        >
          <Bookmark
            className={`w-4 h-4 shrink-0 ${
              isActiveScriptGolden ? 'text-[#38bdf8] fill-[#38bdf8]' : 'text-[#38bdf8]'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F1F5F6]">
              {isActiveScriptGolden ? t('studio:auto.pinnedAsGoldenExample') : t('studio:auto.pinAsGoldenExample')}
            </div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.teachAiToMatchThisScript')}</div>
          </div>
        </button>

        <div className="my-1.5 border-t border-white/[0.08]" />

        <button
          type="button"
          role="menuitem"
          disabled={isPolishingScript}
          onClick={() => {
            closeMenu();
            void handleRunDirectorPolish();
          }}
          className={itemCls}
        >
          <Wand2 className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F5F6]">
                {isPolishingScript ? t('studio:auto.polishingScript') : t('studio:auto.directorPolish')}
              </span>
              <span className="font-mono text-[10px] text-[#7D939E] tabular-nums shrink-0">
                1 cr
              </span>
            </div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.n2ndPassHookCadenceQualityGate')}</div>
          </div>
        </button>

        <button
          type="button"
          role="menuitem"
          disabled={isRunningRhythmPass}
          onClick={() => {
            closeMenu();
            void handleRunRhythmAndLiveness();
          }}
          className={itemCls}
        >
          <Activity className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F5F6]">
                {isRunningRhythmPass ? t('studio:auto.addingRhythm') : t('studio:auto.addRhythmLiveness')}
              </span>
              <span className="font-mono text-[10px] text-[#7D939E] tabular-nums shrink-0">
                1 cr
              </span>
            </div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.naturalSpokenCadencePunchInSync')}</div>
          </div>
        </button>

        {preRhythmSnapshot && preRhythmSnapshot.id === activeScript.id && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu();
              handleUndoRhythmPass();
            }}
            className={itemCls}
          >
            <Undo2 className="w-4 h-4 text-[#7dd3fc] shrink-0" aria-hidden="true" />
            <div className="text-xs font-semibold text-[#7dd3fc]">{t('studio:scriptStudio.undoRhythmPass')}</div>
          </button>
        )}

        {onReviseScript && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu();
              setShowRedoPanel((prev) => !prev);
            }}
            className={itemCls}
          >
            <RefreshCw className="w-4 h-4 text-[#A2B3BC] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.redoAdjust')}</div>
              <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.changeAngleLengthOrScriptStyle')}</div>
            </div>
          </button>
        )}

        <div className="my-1.5 border-t border-white/[0.08]" />

        {onRepurposeToCarousel && (
          <button
            type="button"
            role="menuitem"
            disabled={isRepurposingToCarousel}
            onClick={() => {
              closeMenu();
              void onRepurposeToCarousel(activeScript);
            }}
            className={itemCls}
          >
            <Columns3 className="w-4 h-4 text-[#7DE3ED] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F1F5F6]">
                {isRepurposingToCarousel ? t('studio:auto.buildingCarousel') : t('studio:auto.turnIntoCarousel')}
              </div>
              <div className="text-[11px] text-[#7D939E]">
                {t('studio:scriptStudio.open')}{' '}{defaultCarouselSlideCount}{t('studio:scriptStudio.slideDeckInCarousels')}
              </div>
            </div>
          </button>
        )}

        {launchStoriesChip && onTriggerScriptNextMoveChip && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeMenu();
              onTriggerScriptNextMoveChip(launchStoriesChip, activeScript);
            }}
            className={itemCls}
          >
            <Layers className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F1F5F6]">{t('studio:scriptStudio.draft3LaunchStories')}</div>
              <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.teaserStoryFramesStickerPrompts')}</div>
            </div>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          disabled={isMultiplyingCampaign}
          onClick={() => {
            closeMenu();
            void handleMultiplyCampaign();
          }}
          className={itemCls}
        >
          <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F1F5F6]">
              {isMultiplyingCampaign ? 'Multiplying...' : t('studio:auto.multiplyCampaign')}
            </div>
            <div className="text-[11px] text-[#7D939E]">{t('studio:scriptStudio.trialHooksCarouselStoryPack')}</div>
          </div>
        </button>
      </div>
    );
  };

  const renderMoreActionsContent = (forMobileSheet: boolean) => {
    if (!activeScript) return null;
    const closeMenu = () => {
      setMoreMenuOpen(false);
      setMobileMoreSheetOpen(false);
    };
    const isFavorited = isScriptFavorite(activeScript);
    const isArchived = isScriptArchived(activeScript);
    const stageNow = getScriptStage(activeScript);
    const isInPipeline = stageNow !== 'idea' || Boolean(addedToPipelineMap[activeScript.id]);
    const itemCls = forMobileSheet
      ? 'w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] text-left text-xs font-medium text-[#E2EBEE] rounded-xl hover:bg-white/[0.06] transition-colors cursor-pointer'
      : 'w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer';

    return (
      <div className="space-y-0.5">
        {onOpenVideoEditor && (
          <button
            type="button"
            role="menuitem"
            data-testid="studio-open-video-editor-btn"
            onClick={() => {
              closeMenu();
              onOpenVideoEditor(activeScript.id);
            }}
            className={`${itemCls} text-[#7dd3fc] bg-[#38bdf8]/10 border border-[#38bdf8]/30 hover:bg-[#38bdf8]/20`}
          >
            <Scissors className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <span className="flex-1 font-semibold">{t('studio:scriptStudio.editFootageInVideoEditor')}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
          </button>
        )}

        {onOpenStoryboardForScript && (
          <button
            type="button"
            role="menuitem"
            data-testid="desktop-storyboard-btn"
            onClick={() => {
              closeMenu();
              onOpenStoryboardForScript(activeScript);
            }}
            className={itemCls}
          >
            <Clapperboard className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <span>{t('studio:scriptStudio.storyboard')}</span>
          </button>
        )}

        {forMobileSheet ? (
          <button
            type="button"
            role="menuitem"
            data-testid="mobile-inspector-sheet-btn"
            onClick={() => {
              closeMenu();
              setMobileInspectorSheetOpen(true);
            }}
            className={itemCls}
          >
            <PanelRight className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
            <span>{t('studio:scriptStudio.inspectorSettings')}</span>
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            data-testid="studio-toggle-inspector-btn"
            onClick={() => {
              closeMenu();
              setIsInspectorOpen((prev) => !prev);
            }}
            className={itemCls}
          >
            <PanelRight className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
            <span>{isInspectorOpen ? t('studio:auto.hideInspector') : t('studio:auto.showInspectorSettings')}</span>
          </button>
        )}

        {onDuplicateScript && (
          <button
            type="button"
            role="menuitem"
            data-testid="studio-duplicate-script-btn"
            onClick={() => {
              closeMenu();
              onDuplicateScript(activeScript);
            }}
            className={itemCls}
          >
            <Copy className="w-4 h-4 text-[#d0d6e0] shrink-0" aria-hidden="true" />
            <span>{t('studio:scriptStudio.duplicateScript')}</span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          data-testid="studio-view-in-pipeline-btn"
          onClick={() => {
            closeMenu();
            if (onOpenPipelineTab) {
              onOpenPipelineTab();
            } else {
              setStudioViewMode('pipeline');
            }
          }}
          className={itemCls}
        >
          <Columns3 className="w-4 h-4 text-[#A2B3BC] shrink-0" aria-hidden="true" />
          <span className="flex-1">{t('studio:scriptStudio.viewInPipeline')}</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#6D828D] shrink-0" aria-hidden="true" />
        </button>

        {onStartFilmingMode && (
          <button
            type="button"
            role="menuitem"
            data-testid="desktop-filming-mode-btn"
            onClick={() => {
              closeMenu();
              onStartFilmingMode(activeScript.id);
            }}
            className={`${itemCls} text-[#7DE3ED]`}
          >
            <Video className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
            <span>{t('studio:scriptStudio.filmingMode')}</span>
          </button>
        )}

        {onAddToPipeline && (
          <button
            type="button"
            role="menuitem"
            data-testid="desktop-add-to-pipeline-btn"
            onClick={() => {
              closeMenu();
              setAddedToPipelineMap((prev) => ({
                ...prev,
                [activeScript.id]: true,
              }));
              onAddToPipeline(activeScript);
            }}
            className={itemCls}
          >
            <Clapperboard className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <span>
              {isInPipeline
                ? t('studio:auto.inPipeline', { v1: getStageMeta(stageNow).shortLabel })
                : t('studio:auto.addToPipeline')}
            </span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            closeMenu();
            setDesktopCanvasMode('teleprompter');
            setShowRehearsal((prev) => !prev);
          }}
          className={itemCls}
        >
          <Clock className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          <span>{showRehearsal ? t('studio:auto.hideReadThroughTimer') : t('studio:auto.readThroughTimer')}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            closeMenu();
            setIsEditorFullscreen((prev) => !prev);
          }}
          className={itemCls}
        >
          {isEditorFullscreen ? (
            <Minimize2 className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
          ) : (
            <Maximize2 className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
          )}
          <span>{isEditorFullscreen ? t('studio:scriptStudio.exitFullscreen') : t('studio:auto.fullscreenMode')}</span>
        </button>

        <div className="my-1.5 border-t border-white/[0.08]" />

        <div className="px-1 py-1">
          <LinkToAgentButton
            testId="script-studio-link-agent-btn-desktop"
            className="w-full justify-start min-h-[38px]"
            asset={{
              id: activeScript.id,
              type: 'script',
              title: activeScript.title || 'Untitled Script',
              subtitle: `${activeScript.format || activeScript.productionFormat || 'talking_head'} · ${activeScript.timeline?.length || 0} beats`,
              payload: {
                format: activeScript.format || activeScript.productionFormat,
                full_spoken_script:
                  activeScript.full_spoken_script ||
                  (activeScript.timeline || [])
                    .map((b) => b.spokenScript)
                    .filter(Boolean)
                    .join('\n\n'),
                sections: activeScript.sections,
                timeline: activeScript.timeline,
              },
            }}
          />
        </div>

        <div className="my-1 border-t border-white/[0.08]" />

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            closeMenu();
            handleFavoriteAction(activeScript, !isFavorited);
          }}
          className={itemCls}
        >
          <Star
            className={`w-4 h-4 shrink-0 ${
              isFavorited ? 'text-[#7dd3fc] fill-[#7dd3fc]' : 'text-[#8CA0AB]'
            }`}
            aria-hidden="true"
          />
          <span>{isFavorited ? t('studio:auto.removeFavorite') : t('studio:auto.favoriteScript2')}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            closeMenu();
            handleArchiveAction(activeScript, !isArchived);
          }}
          className={itemCls}
        >
          {isArchived ? (
            <ArchiveRestore className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          ) : (
            <Archive className="w-4 h-4 text-[#8CA0AB] shrink-0" aria-hidden="true" />
          )}
          <span>{isArchived ? t('studio:auto.restoreFromArchive') : t('studio:auto.archiveScript2')}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            closeMenu();
            setPendingDeleteScript(activeScript);
          }}
          className={`${itemCls} text-[#FCA5A5] hover:bg-[#2A1414]/60`}
        >
          <Trash2 className="w-4 h-4 text-[#F87171] shrink-0" aria-hidden="true" />
          <span>{t('studio:scriptStudio.deleteScript')}</span>
        </button>
      </div>
    );
  };

  const showStarterCanvas =
    Boolean(activeScript) &&
    desktopCanvasMode === 'spoken' &&
    isScriptDraftEmpty(activeScript) &&
    !dismissedStarterScriptIds[activeScript!.id];

  const isInsideActiveBeatEditor =
    Boolean(activeScript) &&
    !showCreateLaunchpad &&
    studioViewMode !== 'pipeline';

  return (
    <div className="max-w-[1520px] mx-auto px-3 sm:px-6 py-1.5 sm:py-5 space-y-2 sm:space-y-4 overflow-x-clip">
      {/* 1-Line Collapsible Production Tracker Pill (auto-collapsed/hidden on mobile inside active beat editor) */}
      <div className={isInsideActiveBeatEditor ? 'hidden md:block' : ''}>
        <ProductionCalendarDashboard
          scripts={scripts}
          activeScriptId={activeScript?.id ?? activeScriptId}
          defaultCollapsed
          onSelectScript={(id) => {
            onSelectScript(id);
            setStudioViewMode('editor');
            onChangeMobileScreen?.('editor');
          }}
          defaultTargetSeconds={
            defaultTargetDurationSeconds || activeStyle.targetDurationSeconds || 40
          }
          consistencyStats={consistencyStats}
          productionSettings={productionSettings}
          onUpdateProductionSettings={onUpdateProductionSettings}
          onOpenSettings={onOpenSettings}
        />
      </div>

      {!isEditorFullscreen && onRunDirectorNudge && (
        <div className={isInsideActiveBeatEditor ? 'hidden md:block' : ''}>
          <DirectorPulseBar
            userId={userId}
            profileId={activeProfileId}
            nicheHint={nicheHint}
            surface="studio"
            onRunNudge={onRunDirectorNudge}
          />
        </div>
      )}

      {/* Post-Adapt / Project Created Toast Pill */}
      {(postAdaptToast || localShelfToast) && (() => {
        const toast = postAdaptToast || localShelfToast!;
        const toastShelfCfg = getStudioShelfConfig(toast.shelfId);
        return (
          <div
            role="status"
            aria-live="polite"
            data-testid="studio-shelf-toast"
            className="flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl border border-white/[0.12] bg-[#0D1418] text-xs shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2 h-2 rounded-full shrink-0 ${toastShelfCfg.accent.cardDot}`} aria-hidden="true" />
              <span className="font-semibold text-[#F1F5F6] truncate">{toast.message}</span>
            </div>
            <button
              type="button"
              aria-label={t('studio:scriptStudio.dismissNotification')}
              onClick={() => {
                if (postAdaptToast) onDismissPostAdaptToast?.();
                setLocalShelfToast(null);
              }}
              className="p-1 text-[#7D939E] hover:text-[#F1F5F6] rounded cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })()}

      {/* Unified 4-Shelf Production Studio Filter Bar (Desktop inline; mobile moved into Library drawer) */}
      {!showCreateLaunchpad && !isEditorFullscreen && studioViewMode !== 'pipeline' && (
        <div className="hidden md:block space-y-2 min-w-0">
          <div
            role="tablist"
            aria-label={t('studio:scriptStudio.productionStudioShelves')}
            data-testid="studio-shelf-filter-bar"
            className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeShelfFilter === 'all'}
              data-testid="studio-shelf-tab-all"
              onClick={() => handleSelectShelfFilter('all')}
              className={`shrink-0 inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 md:px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeShelfFilter === 'all'
                  ? 'bg-[#F1F5F6] text-[#070B0E] border-[#F1F5F6]'
                  : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6] hover:border-white/[0.22]'
              }`}
            >
              <span>{t('studio:scriptStudio.all')}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-80">
                ({shelfCounts.all})
              </span>
            </button>
            {STUDIO_SHELF_ORDER.map((shelfId) => {
              const cfg = getStudioShelfConfig(shelfId);
              const isActive = activeShelfFilter === shelfId;
              return (
                <button
                  key={shelfId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`studio-shelf-tab-${shelfId}`}
                  onClick={() => handleSelectShelfFilter(shelfId)}
                  className={`shrink-0 inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 md:px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? cfg.accent.activePill
                      : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6] hover:border-white/[0.22]'
                  }`}
                >
                  {!isActive && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.accent.cardDot}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{cfg.label}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({shelfCounts[shelfId]})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Optional Secondary Format Filter when inside a multi-format shelf */}
          {activeShelfFilter !== 'all' && getShelfFormats(activeShelfFilter).length > 1 && (
            <div
              role="group"
              aria-label={t('studio:auto.filterByFormat', { v1: getStudioShelfConfig(activeShelfFilter).label })}
              data-testid="studio-shelf-format-filter-bar"
              className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
            >
              <button
                type="button"
                aria-pressed={activeFormatFilter === 'all'}
                onClick={() => setActiveFormatFilter('all')}
                className={`shrink-0 inline-flex items-center min-h-[36px] md:min-h-[26px] px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                  activeFormatFilter === 'all'
                    ? 'bg-white/[0.14] text-[#F1F5F6] border-white/[0.28] font-semibold'
                    : 'bg-[#090F13] text-[#7D939E] border-white/[0.08] hover:text-[#CBD5E1]'
                }`}
              >
                {t('studio:scriptStudio.allFormats')}
              </button>
              {getShelfFormats(activeShelfFilter).map((fmtId) => {
                const isFmtActive = activeFormatFilter === fmtId;
                const label =
                  fmtId === 'voiceover_broll'
                    ? 'VO + B-Roll'
                    : fmtId === 'storytelling_minidoc'
                      ? 'Mini-Doc'
                      : fmtId === 'tutorial_breakdown'
                        ? 'Tutorial'
                        : fmtId === 'listicle_tips'
                          ? 'Listicle'
                          : fmtId === 'split_screen_comparison'
                            ? 'Split-Screen'
                            : fmtId === 'before_after'
                              ? 'Before & After'
                              : VIDEO_RADAR_FORMAT_BY_ID[fmtId]?.shortLabel || fmtId;
                return (
                  <button
                    key={fmtId}
                    type="button"
                    aria-pressed={isFmtActive}
                    data-testid={`studio-format-filter-${fmtId}`}
                    onClick={() => setActiveFormatFilter(fmtId)}
                    className={`shrink-0 inline-flex items-center min-h-[36px] md:min-h-[26px] px-2.5 py-1 rounded-md border font-mono text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                      isFmtActive
                        ? `${getStudioShelfConfig(activeShelfFilter).accent.badge} font-semibold`
                        : 'bg-[#090F13] text-[#7D939E] border-white/[0.08] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {studioViewMode === 'pipeline' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStudioViewMode('editor')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#EEF4F7] bg-[#0D1418] border border-white/[0.12] hover:border-[#38bdf8]/60 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              <span>{t('studio:scriptStudio.backToProjects')}</span>
            </button>
          </div>
          <PipelineBoardSection
            scripts={activeScripts}
            carouselDecks={carouselDecks}
            seriesModeEnabled={seriesModeEnabled}
            onOpenScript={(scriptId) => {
              onSelectScript(scriptId);
              setStudioViewMode('editor');
              onChangeMobileScreen?.('editor');
            }}
            onStartFilmingScript={(scriptId) => {
              onSelectScript(scriptId);
              onStartFilmingMode?.(scriptId);
            }}
            onAdvanceScriptStage={(script, nextStage) =>
              onUpdateScript({
                ...script,
                productionStage: nextStage,
                updatedAt: new Date().toISOString(),
              })
            }
            onOpenCarousel={(deckId) => onOpenCarousel?.(deckId)}
            onAdvanceCarouselStage={(deck, nextStage) =>
              onAdvanceCarouselStage?.(deck, nextStage)
            }
          />
        </div>
      ) : showCreateLaunchpad && !isEditorFullscreen ? (
        <CreateProjectLaunchpad
          savedScripts={scripts}
          onSelectFormat={(formatId, shelfId) => {
            onDismissCreateLaunchpad?.();
            handleCreateFromFormatPicker(formatId, shelfId);
          }}
          onSelectQuickPath={(path) => {
            openNewScriptAction(path);
          }}
          onContinueProject={(scriptId) => {
            const targetScript = scripts.find((s) => s.id === scriptId);
            if (targetScript) {
              const targetShelf = resolveStudioShelf(targetScript);
              setActiveShelfFilter((prev) =>
                prev === 'all' || prev === targetShelf ? prev : targetShelf
              );
              setActiveFormatFilter('all');
              setLibraryView('active');
            }
            onSelectScript(scriptId);
            onDismissCreateLaunchpad?.();
            onChangeMobileScreen?.('editor');
          }}
          onOpenLibraryProjects={() => onOpenLibraryProjects?.()}
        />
      ) : (
      <div className="flex flex-col md:flex-row gap-5 items-start min-w-0 max-w-full overflow-x-clip">
        {/* Left Library Rail on Desktop (hidden on < md; mobile uses MobileSheet) */}
        <aside
          aria-label={t('studio:scriptStudio.savedScriptsLibrary')}
          data-testid="script-library-sidebar"
          className={
            isEditorFullscreen || isLibraryCollapsed
              ? 'hidden'
              : 'hidden md:block w-full md:w-[224px] xl:w-[232px] shrink-0 space-y-4'
          }
        >
          {renderLibraryPanelContent(false)}
        </aside>

        {/* Unified Script Workspace Canvas */}
        <main
          data-testid="script-studio-main"
          data-fullscreen={isEditorFullscreen ? 'true' : 'false'}
          className={
            isEditorFullscreen
              ? 'fixed inset-0 z-[70] w-screen h-[100dvh] overflow-y-auto overscroll-contain bg-[#070B0E] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] px-3 sm:px-8 px-safe'
              : 'flex-1 min-w-0 w-full space-y-2 sm:space-y-3'
          }
        >
          {/* ONE Clean Primary Header Bar: Left = Active Script Selector Pill | Right = Primary + New */}
          <div
            data-testid="mobile-script-top-strip"
            className="flex items-center justify-between gap-2 min-w-0"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {onOpenLibraryProjects && (
                <button
                  type="button"
                  data-testid="studio-back-to-library-btn"
                  onClick={onOpenLibraryProjects}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.18] rounded-xl cursor-pointer transition-colors shrink-0 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('studio:scriptStudio.library')}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="mobile-scripts-sheet-btn"
                onClick={() => {
                  if (isMobileViewport) {
                    setMobileLibrarySheetOpen(true);
                  } else {
                    setIsLibraryCollapsed((prev) => !prev);
                  }
                }}
                className="flex-1 min-w-0 md:flex-none md:max-w-[360px] inline-flex items-center justify-between md:justify-start gap-2 min-h-[38px] px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-xl cursor-pointer transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <PanelLeft className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {activeScript?.title?.trim() || t('studio:auto.selectProject')}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#8a8f98] shrink-0">
                  <span> ({activeScripts.length})</span>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </button>
            </div>

            <div ref={newScriptMenuRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="studio-new-script-btn"
                aria-haspopup="dialog"
                aria-expanded={newProjectPickerOpen}
                onClick={() => {
                  setAiEnhanceMenuOpen(false);
                  setMoreMenuOpen(false);
                  setNewScriptMenuOpen(false);
                  setMobileNewScriptSheetOpen(false);
                  setNewProjectPickerOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                <span>{t('studio:scriptStudio.new')}</span>
              </button>
            </div>
          </div>

          {isEditorFullscreen && activeScript && (
            <div
              data-testid="script-fullscreen-bar"
              className="sticky top-0 z-20 mb-3 -mx-3 sm:-mx-8 px-3 sm:px-8 py-2 bg-[#08090a]/95 backdrop-blur-md border-b border-white/[0.09] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#c4b5fd] shrink-0">
                  {t('studio:scriptStudio.focusScript')}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#f7f8f8] truncate">
                  {activeScript.title || t('studio:common.untitledScript')}
                </span>
                <span className="hidden sm:inline font-mono text-[11px] text-[#8a8f98] tabular-nums shrink-0">
                  · {wordCount}{' '}{t('studio:scriptStudio.words')}{estSeconds}s
                </span>
              </div>
              <button
                type="button"
                data-testid="exit-script-fullscreen-btn"
                onClick={() => setIsEditorFullscreen(false)}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg cursor-pointer shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:scriptStudio.exitFullscreen')}</span>
              </button>
            </div>
          )}
          {!activeScript ? (
            <div
              data-testid="studio-zero-project-empty-state"
              className="mx-auto max-w-xl rounded-2xl border border-white/[0.09] bg-[#111215] p-6 sm:p-10 text-center space-y-5"
            >
              <div className="space-y-2">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#8a8f98]">
                  {t('studio:scriptStudio.productionStudio')}
                </p>
                <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#f7f8f8]">
                  {t('studio:scriptStudio.startFromAProvenViralOutlier')}
                </h1>
                <p className="text-sm text-[#8a8f98] max-w-md mx-auto leading-relaxed">
                  {t('studio:scriptStudio.adaptAnyBreakoutReelIntoA')}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
                {onOpenVideoRadar ? (
                  <button
                    type="button"
                    data-testid="studio-empty-find-viral-reel-btn"
                    onClick={onOpenVideoRadar}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-xl transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>{t('studio:scriptStudio.findAViralReelToAdapt')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="empty-state-guided-script-btn"
                    onClick={() =>
                      setStudioBriefModalState({
                        isOpen: true,
                        mode: 'from_scratch',
                        editingScript: null,
                      })
                    }
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-xl transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>{t('studio:scriptStudio.findAViralReelToAdapt')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="studio-empty-new-from-scratch-btn"
                  onClick={() => {
                    setMobileNewScriptSheetOpen(false);
                    setNewProjectPickerOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-[#f7f8f8] bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] rounded-xl transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('studio:scriptStudio.newFromScratch')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              data-testid="desktop-script-workspace"
              className={`space-y-2.5 sm:space-y-4 min-w-0 ${isEditorFullscreen ? 'max-w-6xl mx-auto' : ''}`}
            >
              {/* Slim 2-Row Script Header */}
              <header
                data-testid="desktop-script-slim-header"
                className="rounded-xl border border-white/[0.09] bg-[#111215] px-2.5 sm:px-5 py-2 sm:py-3.5 space-y-1.5 sm:space-y-2.5"
              >
                {/* Row 1: Editable Title + Compact Stats + Critic Quality Pill */}
                <div className="flex flex-wrap items-start justify-between gap-1.5 sm:gap-2">
                  <div className="flex-1 min-w-0 space-y-0.5 sm:space-y-1">
                    <label htmlFor="desktop-script-title" className="sr-only">
                      {t('studio:scriptStudio.episodeTitle')}
                    </label>
                    <AutoResizeTextarea
                      id="desktop-script-title"
                      data-testid="desktop-script-title-input"
                      rows={1}
                      value={activeScript.title}
                      onChange={(e) => handleFieldChange('title', e.target.value)}
                      placeholder={t('studio:scriptStudio.episodeTitle')}
                      className="w-full font-display text-base sm:text-xl xl:text-2xl font-bold leading-tight text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.12] focus:border-[#2BB3C0] focus:outline-none pb-0.5"
                    />
                    <div className="flex flex-nowrap sm:flex-wrap items-center gap-x-1.5 sm:gap-x-2 gap-y-1 text-[10.5px] sm:text-xs font-mono tabular-nums text-[#8CA0AB] overflow-x-auto scrollbar-none">
                      {seriesModeEnabled && (
                        <>
                          <span className="text-[#C6D4DB]">
                            {t('studio:scriptStudio.day')}{' '}{activeScript.dayNumber}/{activeScript.seriesTotal}
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                        </>
                      )}
                      <label className="inline-flex items-center gap-1 shrink-0">
                        <span className="sr-only">{t('studio:scriptStudio.productionStage')}</span>
                        <select
                          aria-label={t('studio:scriptStudio.productionStage')}
                          data-testid="desktop-stage-select"
                          value={getScriptStage(activeScript)}
                          onChange={(e) =>
                            handleFieldChange('productionStage', e.target.value as ProductionStage)
                          }
                          className="bg-[#090F13] border border-white/[0.1] hover:border-[#2BB3C0]/60 focus:border-[#2BB3C0] rounded px-1.5 md:px-2 py-0.5 min-h-[28px] md:min-h-0 text-[11px] font-mono text-[#7DE3ED] focus:outline-none cursor-pointer"
                        >
                          {PRODUCTION_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span aria-hidden="true" className="text-[#2C404C]">·</span>
                      {activeIsShotList ? (
                        <>
                          <span
                            data-testid="studio-shot-list-badge"
                            className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded border border-[#2BB3C0]/40 bg-[#0B2026] text-[#7DE3ED] whitespace-nowrap"
                          >
                            {getShotListBadgeLabel(activeScript)}
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span>
                            {t('studio:plurals.shotDuration', {
                              count: activeScript.timeline.length,
                              seconds: scriptTargetSeconds,
                            })}
                            {wordCount > 0 ? ` · ${wordCount}w VO` : ''}
                          </span>
                        </>
                      ) : activeIsHybridStoryboard ? (
                        <>
                          <span
                            data-testid="studio-hybrid-storyboard-badge"
                            className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded border border-[#38bdf8]/40 bg-[#191a1f] text-[#7dd3fc] whitespace-nowrap"
                          >
                            {getHybridStoryboardBadgeLabel(activeScript)}
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span>
                            {wordCount}w · ~{estSeconds}s
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span
                            className={
                              pacing.status === 'on-target'
                                ? 'text-[#34D399]'
                                : pacing.status === 'long'
                                  ? 'text-[#F87171]'
                                  : 'text-[#7dd3fc]'
                            }
                          >
                            {pacing.label}
                          </span>
                        </>
                      ) : activeIsDualRoleScript ? (
                        <>
                          <span
                            data-testid="studio-dual-role-badge"
                            className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded border border-[#2BB3C0]/45 bg-[#0B1E24] text-[#99F6E4] whitespace-nowrap"
                          >
                            {getDualRoleScriptBadgeLabel(activeScript)}
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span>
                            {wordCount}w · ~{estSeconds}s
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span
                            className={
                              pacing.status === 'on-target'
                                ? 'text-[#34D399]'
                                : pacing.status === 'long'
                                  ? 'text-[#F87171]'
                                  : 'text-[#7dd3fc]'
                            }
                          >
                            {pacing.label}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            {wordCount}w · ~{estSeconds}s
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span
                            className={
                              pacing.status === 'on-target'
                                ? 'text-[#34D399]'
                                : pacing.status === 'long'
                                  ? 'text-[#F87171]'
                                  : 'text-[#7dd3fc]'
                            }
                          >
                            {pacing.label}
                          </span>
                        </>
                      )}
                      {isVisualOnlyMontage ? (
                        <>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <button
                            type="button"
                            data-testid="live-craft-lint-pill"
                            title={t('studio:scriptStudio.visualMontageModeMusicSfxOnly')}
                            onClick={() => void handleRunPreFlightCheck()}
                            className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[10.5px] font-mono tabular-nums rounded-md border border-sky-400/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/15 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {t('studio:plurals.visualMontagePill', {
                              count: activeScript.timeline.length,
                              seconds: scriptTargetSeconds,
                            })}
                          </button>
                        </>
                      ) : liveCraftLint && liveCraftLint.wordCount > 0 && (() => {
                        const isCritical =
                          liveCraftLint.pacingStatus === 'hard_overflow' ||
                          liveCraftLint.hasTier1Slop;
                        const isWarning =
                          !isCritical &&
                          (liveCraftLint.pacingStatus === 'tight_warning' ||
                            liveCraftLint.hasTier2ClusterFlag ||
                            liveCraftLint.metronomicCadence ||
                            liveCraftLint.tier3bOpeners.length > 0);
                        const slopCount =
                          liveCraftLint.tier1Hits.length +
                          (liveCraftLint.hasTier2ClusterFlag ? liveCraftLint.tier2Hits.length : 0);
                        const pillLabel = isCritical
                          ? [
                              liveCraftLint.pacingStatus === 'hard_overflow' &&
                              liveCraftLint.overflowPct !== null
                                ? t('studio:pacing.overBudgetPct', {
                                    pct: Math.round(liveCraftLint.overflowPct),
                                  })
                                : null,
                              slopCount > 0
                                ? t('studio:pacing.slopCount', { count: slopCount })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : isWarning
                            ? [
                                liveCraftLint.pacingStatus === 'tight_warning' &&
                                liveCraftLint.overflowPct !== null
                                  ? t('studio:pacing.tightPct', {
                                      pct: Math.round(liveCraftLint.overflowPct),
                                    })
                                  : t('studio:pacing.checkCraft'),
                                liveCraftLint.hasTier2ClusterFlag
                                  ? t('studio:pacing.promoCount', {
                                      count: liveCraftLint.tier2Hits.length,
                                    })
                                  : liveCraftLint.metronomicCadence
                                    ? t('studio:pacing.flatCadence')
                                    : liveCraftLint.tier3bOpeners.length > 0
                                      ? t('studio:pacing.slowOpener')
                                      : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : t('studio:pacing.onPaceZeroSlop');
                        const pillClass = isCritical
                          ? 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15'
                          : isWarning
                            ? 'border-sky-400/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/15'
                            : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15';
                        return (
                          <>
                            <span aria-hidden="true" className="text-[#2C404C]">·</span>
                            <button
                              type="button"
                              data-testid="live-craft-lint-pill"
                              disabled={preFlightLoading}
                              title={t('studio:scriptStudio.runBlind7AxisPreFlight')}
                              onClick={() => void handleRunPreFlightCheck()}
                              className={`inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[10.5px] font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                                preFlightVerdict?.stance === 'STRONG_AGREE_STOP_EDITING'
                                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                                  : preFlightVerdict?.stance === 'HARD_DISAGREE'
                                    ? 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15'
                                    : pillClass
                              }`}
                            >
                              {preFlightLoading && (
                                <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" aria-hidden="true" />
                              )}
                              <span>{pillLabel}</span>
                            </button>
                          </>
                        );
                      })()}
                      {typeof activeScript.qualityAudit?.finalScore === 'number' && (
                        <>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <span
                            data-testid="script-quality-audit-badge"
                            title={
                              activeScript.qualityAudit.revised
                                ? t('studio:auto.criticGateAutoRevisedScript', { v1: activeScript.qualityAudit.initialScore ?? activeScript.qualityAudit.finalScore, v2: activeScript.qualityAudit.finalScore })
                                : t('studio:auto.criticGateScore100', { v1: activeScript.qualityAudit.finalScore })
                            }
                            className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded border border-[#34D399]/35 bg-[#0C1F19] text-[#6EE7B7] whitespace-nowrap"
                          >
                            {t('studio:scriptStudio.critic')}{' '}{activeScript.qualityAudit.finalScore}/100
                          </span>
                        </>
                      )}
                      {formatReferenceBlueprintBadge(activeScript) && (
                        <>
                          <span aria-hidden="true" className="text-[#2C404C]">·</span>
                          <button
                            type="button"
                            data-testid="desktop-reference-blueprint-link"
                            onClick={() => {
                              if (isMobileViewport) {
                                setMobileInspectorSheetOpen(true);
                              } else {
                                setIsInspectorOpen(true);
                              }
                              setDesktopInspectorTab('brief');
                            }}
                            className="text-[11px] font-sans text-[#38bdf8] hover:text-[#38bdf8] hover:underline cursor-pointer"
                          >
                            {formatReferenceBlueprintBadge(activeScript)}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Row 2: Mode Tabs (Write | Shoot | Teleprompter) + Compact Menus (Review, Export, ✦ AI, ···) */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pt-1.5 sm:pt-2 border-t border-white/[0.06] min-w-0">
                  <div
                    role="tablist"
                    aria-label={t('studio:scriptStudio.scriptCanvasView')}
                    data-testid="studio-mode-tablist"
                    className="flex flex-nowrap items-center rounded-lg bg-[#08090a] border border-white/[0.09] p-0.5 gap-0.5 min-w-0 max-w-full overflow-x-auto scrollbar-none"
                  >
                    {activeCanvasTabs.map((modeOption) => {
                      const isActive = desktopCanvasMode === modeOption.id;
                      const tabShelf = activeScript ? activeShelfId : 'scripts';
                      const tabLabel = t(`studio:shelves.${tabShelf}.tabs.${modeOption.id}.label`);
                      const tabTitle = t(`studio:shelves.${tabShelf}.tabs.${modeOption.id}.title`);
                      return (
                        <button
                          key={modeOption.id}
                          type="button"
                          role="tab"
                          title={tabTitle}
                          aria-label={tabTitle}
                          aria-selected={isActive}
                          data-testid={`desktop-view-tab-${modeOption.id}`}
                          onClick={() => setDesktopCanvasMode(modeOption.id)}
                          className={`min-h-[32px] px-2 sm:px-2.5 xl:px-3 py-1 text-[11px] sm:text-xs rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                              : 'text-[#8a8f98] hover:text-[#f7f8f8] font-medium'
                          }`}
                        >
                          {tabLabel}
                        </button>
                      );
                    })}
                  </div>

                  {/* Consolidated Secondary Tools: Client Review + Export + AI + More (Pre-Flight merged into live-craft-lint-pill) */}
                  <div className="flex flex-nowrap items-center justify-end gap-1 sm:gap-1.5 shrink-0">
                    {/* Shareable Client Review Link & Script Feedback Mode */}
                    <button
                      type="button"
                      data-testid="studio-client-review-btn"
                      title={t('studio:scriptStudio.shareableClientReviewLinkScriptFeedback')}
                      aria-label={
                        activeScript.reviewFeedback?.status === 'approved'
                          ? t('studio:auto.approved')
                          : t('studio:auto.review')
                      }
                      onClick={() => {
                        setAiEnhanceMenuOpen(false);
                        setMoreMenuOpen(false);
                        setNewScriptMenuOpen(false);
                        setClientReviewModalOpen(true);
                      }}
                      className={`inline-flex items-center justify-center gap-1 min-h-[32px] min-w-[32px] px-2 xl:px-2.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        activeScript.reviewFeedback?.status === 'approved'
                          ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/40 hover:bg-emerald-500/15'
                          : activeScript.reviewFeedback?.status === 'changes_requested'
                            ? 'text-[#f7f8f8] bg-[#191a1f] border-white/[0.24] hover:bg-white/[0.08]'
                            : 'text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border-white/[0.1] hover:border-white/[0.22]'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
                      <span className="hidden xl:inline">
                        {activeScript.reviewFeedback?.status === 'approved'
                          ? t('studio:auto.approved')
                          : t('studio:auto.review')}
                      </span>
                      {(() => {
                        const openNotes = (activeScript.reviewFeedback?.comments || []).filter(
                          (c) => !c.resolved
                        ).length;
                        return openNotes > 0 ? (
                          <span className="font-mono text-[10px] text-[#f7f8f8] tabular-nums">
                            {openNotes}
                          </span>
                        ) : null;
                      })()}
                    </button>

                    {/* Export Multi-Format Menu */}
                    <div ref={desktopExportMenuRef} className="relative">
                      <button
                        type="button"
                        data-testid="studio-export-btn"
                        aria-haspopup="menu"
                        aria-expanded={desktopExportMenuOpen || mobileExportSheetOpen}
                        aria-label={exportFeedback || t('studio:auto.export')}
                        title={t('studio:scriptStudio.exportScriptAsMarkdownPlainText')}
                        onClick={() => {
                          setAiEnhanceMenuOpen(false);
                          setMoreMenuOpen(false);
                          setNewScriptMenuOpen(false);
                          if (isMobileViewport) {
                            setMobileExportSheetOpen(true);
                          } else {
                            setDesktopExportMenuOpen((prev) => !prev);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[32px] min-w-[32px] px-2 xl:px-2.5 text-xs font-semibold text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-white/[0.12] hover:border-white/[0.24] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {exportingFormat ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#f7f8f8] shrink-0" aria-hidden="true" />
                        ) : exportFeedback ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
                        )}
                        <span className="hidden xl:inline">
                          {exportFeedback || t('studio:auto.export')}
                        </span>
                      </button>

                      <AnimatePresence>
                        {desktopExportMenuOpen && (
                          <motion.div
                            role="menu"
                            data-testid="studio-export-menu"
                            aria-label={t('studio:scriptStudio.exportScriptFormats')}
                            initial={{ opacity: 0, y: -6, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -4, scale: 0.98 }}
                            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                            className={`hidden md:block absolute right-0 mt-2 w-80 max-h-[78vh] overflow-y-auto bg-[#0D1418] border border-white/[0.14] rounded-xl shadow-2xl p-2 space-y-2 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
                          >
                            <div className="px-2 pt-1 pb-0.5 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-[#7A919D]">
                                {t('studio:scriptStudio.downloadScript')}
                              </span>
                              <span className="text-[10px] font-mono text-[#5B707B]">
                                {activeScript.timeline?.length || 0}{' '}{t('studio:scriptStudio.beats')}
                              </span>
                            </div>

                            <div className="space-y-1">
                              {(
                                [
                                  {
                                    fmt: 'md' as const,
                                    label: 'Markdown',
                                    ext: '.md',
                                    desc: 'Notion, Obsidian & clean docs',
                                    accent: 'text-[#7DE3ED] border-[#2BB3C0]/35 bg-[#2BB3C0]/10',
                                  },
                                  {
                                    fmt: 'txt' as const,
                                    label: 'Plain Text',
                                    ext: '.txt',
                                    desc: 'Clean notes & teleprompter copy',
                                    accent: 'text-[#7dd3fc] border-[#38bdf8]/35 bg-[#38bdf8]/10',
                                  },
                                  {
                                    fmt: 'pdf' as const,
                                    label: 'Production PDF',
                                    ext: '.pdf',
                                    desc: 'Print-ready table & lighting notes',
                                    accent: 'text-[#FCA5A5] border-[#F87171]/30 bg-[#F87171]/10',
                                  },
                                  {
                                    fmt: 'docx' as const,
                                    label: 'Word Document',
                                    ext: '.docx',
                                    desc: 'Editable doc for clients & teams',
                                    accent: 'text-[#93C5FD] border-[#60A5FA]/30 bg-[#60A5FA]/10',
                                  },
                                  {
                                    fmt: 'json' as const,
                                    label: 'Structured JSON',
                                    ext: '.json',
                                    desc: 'Full data backup & automations',
                                    accent: 'text-[#C4B5FD] border-[#A78BFA]/30 bg-[#A78BFA]/10',
                                  },
                                ]
                              ).map((item) => {
                                const isBusy = exportingFormat === item.fmt;
                                return (
                                  <button
                                    key={item.fmt}
                                    type="button"
                                    role="menuitem"
                                    data-testid={`export-format-${item.fmt}`}
                                    disabled={Boolean(exportingFormat)}
                                    onClick={() => void handleDownloadExport(item.fmt)}
                                    className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold text-[#F1F5F6]">
                                        {item.label}
                                      </div>
                                      <div className="text-[11px] text-[#7D939E] truncate">
                                        {item.desc}
                                      </div>
                                    </div>
                                    <span
                                      className={`inline-flex items-center justify-center min-w-[46px] px-2 py-0.5 rounded-md border font-mono text-[10.5px] font-semibold shrink-0 ${item.accent}`}
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      ) : (
                                        item.ext
                                      )}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            <div className="border-t border-white/[0.08] pt-2 space-y-1.5">
                              <div className="px-2 text-[10px] font-mono uppercase tracking-wider text-[#7A919D]">
                                {t('studio:scriptStudio.copyToClipboard')}
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 px-0.5">
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="export-copy-md"
                                  onClick={() => void handleCopyMarkdown()}
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-2.5 rounded-lg border border-white/[0.1] bg-[#111B21] hover:border-[#2BB3C0]/55 text-xs font-medium text-[#E2EBEE] transition-colors cursor-pointer"
                                >
                                  {copiedMarkdown ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{copiedMarkdown ? t('studio:auto.copied') : t('studio:scriptStudio.markdown')}</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="export-copy-txt"
                                  onClick={() => void handleCopyPlainText()}
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-2.5 rounded-lg border border-white/[0.1] bg-[#111B21] hover:border-[#38bdf8]/55 text-xs font-medium text-[#E2EBEE] transition-colors cursor-pointer"
                                >
                                  {copiedPlainText ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <FileText className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{copiedPlainText ? t('studio:auto.copied') : t('studio:scriptStudio.plainText')}</span>
                                </button>
                              </div>
                            </div>

                            <div className="border-t border-white/[0.08] pt-2 space-y-1.5">
                              <div className="px-2 text-[10px] font-mono uppercase tracking-wider text-[#7A919D]">
                                {t('studio:scriptStudio.editingTimelineCloud')}
                              </div>
                              <div
                                className={
                                  supportsFcpxmlExport(editingSoftware)
                                    ? 'grid grid-cols-3 gap-1 px-0.5'
                                    : 'grid grid-cols-2 gap-1 px-0.5'
                                }
                              >
                                {supportsFcpxmlExport(editingSoftware) && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => void handleDownloadExport('fcpxml')}
                                    className="min-h-[32px] px-2 py-1 text-center text-[11px] font-mono font-medium text-[#D7E2E7] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                  >
                                    {t('studio:scriptStudio.fcpxml')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void handleDownloadExport('edl')}
                                  className="min-h-[32px] px-2 py-1 text-center text-[11px] font-mono font-medium text-[#D7E2E7] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                >
                                  {t('studio:scriptStudio.edl')}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void handleDownloadExport('srt')}
                                  className="min-h-[32px] px-2 py-1 text-center text-[11px] font-mono font-medium text-[#D7E2E7] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                >
                                  {t('studio:scriptStudio.srt')}
                                </button>
                              </div>
                              {activeScript.googleDocId &&
                                activeScript.googleDocSyncMode === 'dedicated' &&
                                onManualSyncScriptDoc && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={activeDocSyncStatus === 'syncing'}
                                    onClick={() => {
                                      setDesktopExportMenuOpen(false);
                                      onManualSyncScriptDoc(activeScript.id);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#D7E2E7] hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-60"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                                    <span>{t('studio:scriptStudio.syncGoogleDocNow')}</span>
                                  </button>
                                )}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setDesktopExportMenuOpen(false);
                                  onOpenGoogleDocsExport(activeScript.id);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#D7E2E7] hover:bg-white/[0.06] transition-colors cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5 text-[#34D399] shrink-0" aria-hidden="true" />
                                <span>
                                  {activeScript.googleDocId
                                    ? t('studio:auto.manageGoogleDocLink')
                                    : t('studio:auto.exportToGoogleDocs')}
                                </span>
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* ✦ AI Menu */}
                    <div ref={aiEnhanceMenuRef} className="relative">
                      <button
                        type="button"
                        data-testid="studio-ai-enhance-btn"
                        aria-haspopup="menu"
                        aria-expanded={aiEnhanceMenuOpen || mobileAiSheetOpen}
                        onClick={() => {
                          setDesktopExportMenuOpen(false);
                          setMoreMenuOpen(false);
                          setNewScriptMenuOpen(false);
                          if (isMobileViewport) {
                            setMobileAiSheetOpen(true);
                          } else {
                            setAiEnhanceMenuOpen((prev) => !prev);
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1 min-h-[32px] min-w-[32px] md:min-w-0 px-2 sm:px-2.5 text-xs font-semibold text-[#f7f8f8] bg-[#191a1f] hover:bg-white/[0.08] border border-white/[0.16] hover:border-white/[0.3] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {isPolishingScript ||
                        isRunningRhythmPass ||
                        isRepurposingToCarousel ||
                        isMultiplyingCampaign ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin text-[#f7f8f8]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                        )}
                        <span>{t('studio:scriptStudio.ai')}</span>
                      </button>

                      {aiEnhanceMenuOpen && (
                        <div
                          role="menu"
                          data-testid="studio-ai-enhance-menu"
                          aria-label={t('studio:scriptStudio.aiScriptActions')}
                          className={`hidden md:block absolute right-0 mt-2 w-72 max-h-[75vh] overflow-y-auto bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
                        >
                          {renderAiActionsContent(false)}
                        </div>
                      )}
                    </div>

                    {/* ··· More Menu */}
                    <div ref={moreMenuRef} className="relative">
                      <button
                        type="button"
                        data-testid="studio-more-menu-btn"
                        aria-haspopup="menu"
                        aria-expanded={moreMenuOpen || mobileMoreSheetOpen}
                        aria-label={t('studio:scriptStudio.moreScriptActions')}
                        title={t('studio:scriptStudio.moreActions')}
                        onClick={() => {
                          setDesktopExportMenuOpen(false);
                          setAiEnhanceMenuOpen(false);
                          setNewScriptMenuOpen(false);
                          if (isMobileViewport) {
                            setMobileMoreSheetOpen(true);
                          } else {
                            setMoreMenuOpen((prev) => !prev);
                          }
                        }}
                        className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] md:min-w-[34px] text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-white/[0.2] rounded-lg transition-colors cursor-pointer"
                      >
                        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {moreMenuOpen && (
                        <div
                          role="menu"
                          data-testid="studio-more-menu"
                          aria-label={t('studio:scriptStudio.moreScriptActions')}
                          className={`hidden md:block absolute right-0 mt-2 w-64 max-h-[75vh] overflow-y-auto bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
                        >
                          {renderMoreActionsContent(false)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </header>

              {/* Conditional Active Notices / Review Panels / Redo Drawer */}
              {archiveNotice && (
                <div
                  role="status"
                  data-testid="archive-undo-banner"
                  className="bg-[#0B1C22] border border-[#2BB3C0]/45 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D7E2E7]"
                >
                  <span>
                    {archiveNotice.archived
                      ? t('studio:auto.movedToYourArchiveLibrary', { v1: archiveNotice.title })
                      : t('studio:auto.restoredToActiveScripts', { v1: archiveNotice.title })}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = scripts.find((s) => s.id === archiveNotice.scriptId);
                        if (target) {
                          handleArchiveAction(target, !archiveNotice.archived);
                          setArchiveNotice(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('studio:scriptStudio.undo')}
                    </button>
                    <button
                      type="button"
                      aria-label={t('studio:scriptStudio.dismissArchiveNotice')}
                      onClick={() => setArchiveNotice(null)}
                      className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {isScriptArchived(activeScript) && (
                <div
                  data-testid="archived-script-banner"
                  className="bg-[#111A20] border border-[#2BB3C0]/40 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#C6D4DB]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Archive className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                    {t('studio:scriptStudio.thisScriptIsInYourArchive')}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleArchiveAction(activeScript, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('studio:scriptStudio.restoreToActive')}
                  </button>
                </div>
              )}

              {polishError && (
                <div
                  role="alert"
                  data-testid="script-polish-error-banner"
                  className="bg-[#2A1414] border border-[#EF4444]/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FCA5A5]"
                >
                  <span>{polishError}</span>
                  <button
                    type="button"
                    data-testid="script-retry-cleanly-btn"
                    onClick={() => void handleRunDirectorPolish()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    {t('studio:scriptStudio.retryCleanly')}
                  </button>
                </div>
              )}

              {polishReviewReport && polishReviewReport.scriptId === activeScript.id && (
                <section
                  data-testid="director-polish-review-panel"
                  aria-label={t('studio:scriptStudio.directorPolishReview')}
                  className="bg-[#091318] border border-[#2BB3C0]/50 rounded-lg p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Wand2 className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                        <span className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">
                          {t('studio:scriptStudio.directorQualityGate2ndPassPolish')}
                        </span>
                      </div>
                      <p className="text-xs text-[#D7E2E7]">{polishReviewReport.summary}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {prePolishSnapshot && (
                        <button
                          type="button"
                          data-testid="director-polish-undo-btn"
                          onClick={handleUndoDirectorPolish}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#38bdf8] rounded-md cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                          {t('studio:scriptStudio.undo')}
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="director-polish-accept-btn"
                        onClick={handleAcceptDirectorPolish}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#6EE7B7] rounded-md cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('studio:scriptStudio.acceptAll')}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {rhythmError && (
                <div
                  role="alert"
                  data-testid="script-rhythm-error-banner"
                  className="bg-[#231013] border border-[#EF4444]/40 rounded-lg px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#FCA5A5]"
                >
                  <span>{rhythmError}</span>
                  <button
                    type="button"
                    onClick={() => setRhythmError(null)}
                    className="text-[#FCA5A5] hover:text-white cursor-pointer"
                    aria-label={t('studio:scriptStudio.dismissRhythmPassError')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {rhythmReviewReport && rhythmReviewReport.scriptId === activeScript.id && (
                <section
                  data-testid="rhythm-liveness-review-panel"
                  aria-label={t('studio:scriptStudio.rhythmLivenessPassSummary')}
                  className={`bg-[#15120B] border rounded-lg p-3.5 space-y-2 ${
                    rhythmReviewReport.isFlashActive
                      ? 'border-[#38bdf8] ring-1 ring-[#38bdf8]/45'
                      : 'border-[#38bdf8]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-semibold text-[#F1F5F6]">
                        {t('studio:scriptStudio.rhythmLivenessApplied')}{rhythmReviewReport.totalInjected}{' '}{t('studio:scriptStudio.beats2')}
                      </div>
                      <p className="text-xs text-[#D7E2E7]">{rhythmReviewReport.summary}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {preRhythmSnapshot && (
                        <button
                          type="button"
                          data-testid="rhythm-liveness-undo-btn"
                          onClick={handleUndoRhythmPass}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#7dd3fc] bg-[#1C160C] border border-[#38bdf8]/50 rounded-md cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                          {t('studio:scriptStudio.undoRhythmPass')}
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="rhythm-liveness-keep-btn"
                        onClick={handleDismissRhythmReview}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] rounded-md cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        {t('studio:scriptStudio.keep')}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {undoRedoSnapshot && undoRedoSnapshot.id === activeScript.id && (
                <div
                  role="status"
                  className="bg-[#0B1F1B] border border-[#34D399]/40 rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D7E2E7]"
                >
                  <span>{t('studio:scriptStudio.scriptRevisedWithYourAdjustments')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateScript({
                          ...undoRedoSnapshot,
                          updatedAt: new Date().toISOString(),
                        });
                        setUndoRedoSnapshot(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] border border-[#24353F] rounded cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('studio:scriptStudio.undoRedo')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setUndoRedoSnapshot(null)}
                      aria-label={t('studio:scriptStudio.dismissUndoNotice')}
                      className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {showRedoPanel && onReviseScript && (
                <section
                  aria-label={t('studio:scriptStudio.redoAndAdjustScript')}
                  data-testid="redo-script-panel"
                  className="bg-[#090F13] border border-[#38bdf8]/45 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
                        {t('studio:scriptStudio.redoAdjustScript')}
                      </div>
                      <p className="text-xs text-[#8CA0AB] mt-0.5">
                        {t('studio:scriptStudio.tellAiWhatToChangeOr')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRedoPanel(false)}
                      aria-label={t('studio:scriptStudio.closeRedoScriptPanel')}
                      className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SCRIPT_REDO_PRESETS.map((preset, presetIdx) => {
                      const redoKeys = ['sharperHook', 'tighterPacing', 'simplerLanguage', 'moreSpecific', 'freshAngle'] as const;
                      const redoKey = redoKeys[presetIdx];
                      const localizedLabel = redoKey ? t(`studio:scriptRedo.${redoKey}.label`) : preset.label;
                      const localizedInstruction = redoKey ? t(`studio:scriptRedo.${redoKey}.instruction`) : preset.instruction;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setRedoInstruction((prev) =>
                              prev.trim() ? `${prev.trim()} ${localizedInstruction}` : localizedInstruction
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0] rounded-md cursor-pointer"
                        >
                          + {localizedLabel}
                        </button>
                      );
                    })}
                  </div>
                  <textarea
                    rows={2}
                    value={redoInstruction}
                    onChange={(e) => setRedoInstruction(e.target.value)}
                    placeholder={t('studio:scriptStudio.whatShouldChange')}
                    className="w-full px-3 py-2 text-xs text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
                  />
                  {redoError && (
                    <p role="alert" className="text-xs text-[#FCA5A5]">
                      {redoError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => void handleRunScriptRedo('replace')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {isRevisingScript ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{isRevisingScript ? 'Redoing...' : t('studio:auto.redoThisScript')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => void handleRunScriptRedo('copy')}
                      className="px-3 py-1.5 text-xs font-medium text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/45 rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {t('studio:scriptStudio.saveAsNewCopy')}
                    </button>
                  </div>
                </section>
              )}

              {/* Responsive 2-Pane Split: Flexible Center Writing Canvas (or Empty-Draft Starter Canvas) + Collapsible Inspector */}
              <div className="flex items-start gap-5 min-w-0">
                <div className="flex-1 min-w-0">
                  {showStarterCanvas ? (
                    <section
                      data-testid="script-empty-starter-canvas"
                      aria-label={t('studio:scriptStudio.startWritingYourScript')}
                      className="rounded-2xl border border-white/[0.08] bg-[#0D1418] p-5 sm:p-8 space-y-5"
                    >
                      <div className="space-y-1.5 max-w-xl">
                        <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('studio:scriptStudio.readyToWrite')}
                        </div>
                        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F1F5F6]">
                          {t('studio:scriptStudio.writeYourFirstVideoScript')}
                        </h2>
                        <p className="text-xs sm:text-sm text-[#8CA0AB] leading-relaxed">
                          {t('studio:scriptStudio.pickHowYouWantToStart')}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          data-testid="empty-state-guided-script-btn"
                          onClick={() => openNewScriptAction('brief')}
                          className="group flex items-start gap-3.5 p-4 min-h-[76px] text-left rounded-xl border border-[#38bdf8]/35 bg-[#15120B] hover:border-[#38bdf8] hover:bg-[#1B160D] transition-all cursor-pointer"
                        >
                          <span className="w-10 h-10 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/40 flex items-center justify-center shrink-0">
                            <Sparkles className="w-5 h-5 text-[#8b5cf6]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-bold text-[#F1F5F6] group-hover:text-[#7dd3fc] transition-colors">
                              {t('studio:scriptStudio.writeWithAiGuide')}
                            </div>
                            <p className="text-xs text-[#9AB0BC]">
                              {t('studio:scriptStudio.answer3QuickQuestionsToGet')}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-testid="starter-canvas-blueprints-btn"
                          onClick={() => openNewScriptAction('blueprints')}
                          className="group flex items-start gap-3.5 p-4 min-h-[76px] text-left rounded-xl border border-white/[0.1] bg-[#090F13] hover:border-[#2BB3C0]/60 hover:bg-[#0E1920] transition-all cursor-pointer"
                        >
                          <span className="w-10 h-10 rounded-xl bg-[#2BB3C0]/15 border border-[#2BB3C0]/35 flex items-center justify-center shrink-0">
                            <LayoutTemplate className="w-5 h-5 text-[#2BB3C0]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-bold text-[#F1F5F6] group-hover:text-[#7DE3ED] transition-colors">
                              {t('studio:scriptStudio.useAProvenTemplate')}
                            </div>
                            <p className="text-xs text-[#9AB0BC]">
                              {t('studio:scriptStudio.pickFrom10ViralShortForm')}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-testid="starter-canvas-voice-btn"
                          onClick={() => openNewScriptAction('voice')}
                          className="group flex items-start gap-3.5 p-4 min-h-[76px] text-left rounded-xl border border-white/[0.1] bg-[#090F13] hover:border-[#34D399]/60 hover:bg-[#0D1A17] transition-all cursor-pointer"
                        >
                          <span className="w-10 h-10 rounded-xl bg-[#34D399]/15 border border-[#34D399]/35 flex items-center justify-center shrink-0">
                            <Mic className="w-5 h-5 text-[#34D399]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-bold text-[#F1F5F6] group-hover:text-[#6EE7B7] transition-colors">
                              {t('studio:scriptStudio.speakYourIdea')}
                            </div>
                            <p className="text-xs text-[#9AB0BC]">
                              {t('studio:scriptStudio.talkOutYourRoughIdeaAnd')}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          data-testid="starter-canvas-blank-btn"
                          onClick={handleStartWritingBlank}
                          className="group flex items-start gap-3.5 p-4 min-h-[76px] text-left rounded-xl border border-white/[0.1] bg-[#090F13] hover:border-white/[0.25] hover:bg-[#111B21] transition-all cursor-pointer"
                        >
                          <span className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5 text-[#C6D4DB]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-bold text-[#F1F5F6]">
                              {t('studio:scriptStudio.blankScript')}
                            </div>
                            <p className="text-xs text-[#9AB0BC]">
                              {t('studio:scriptStudio.startTypingRightAwayOnA')}
                            </p>
                          </div>
                        </button>
                      </div>
                    </section>
                  ) : (
                    <div className="space-y-3 min-w-0">
                      {activeCanvasLayoutMode === 'talking_head' && (
                        <ViralHookAdaptationBar
                          script={activeScript}
                          nicheSummary={activeScript.category || activeStyle?.name || ''}
                          isGeneratingHooks={isGeneratingHooks}
                          onApplyHookToBeatOne={(spokenHook, onScreenText) => {
                            onUpdateScript(
                              applyViralHookToScript(activeScript, {
                                spokenHook,
                                onScreenText,
                              })
                            );
                          }}
                          onRefreshHooksWithAi={() => void handleGenerateTextHooks()}
                          onStartFilmingMode={
                            onStartFilmingMode ? () => onStartFilmingMode(activeScript.id) : undefined
                          }
                        />
                      )}
                      <ScriptStudioDesktopCanvas
                      script={activeScript}
                      canvasMode={desktopCanvasMode}
                      activeFormat={activeFormat}
                      focusedBeatId={focusedPaceBeatId}
                      paceReport={paceReport}
                      rewritingBeatId={rewritingBeatId}
                      rewriteInstruction={rewriteInstruction}
                      isRewriting={isRewriting}
                      rewriteError={rewriteError}
                      rhythmReviewReport={rhythmReviewReport}
                      cameraGear={productionSettings.cameraGear}
                      scriptTargetSeconds={scriptTargetSeconds}
                      showRehearsal={showRehearsal}
                      timerRunning={timerRunning}
                      elapsedSeconds={elapsedSeconds}
                      onToggleRehearsal={() => setShowRehearsal((prev) => !prev)}
                      onToggleTimerRunning={() => setTimerRunning((prev) => !prev)}
                      onResetTimer={() => {
                        setTimerRunning(false);
                        setElapsedMs(0);
                      }}
                      onBeatFieldChange={handleBeatChange}
                      onAddBeat={handleAddBeat}
                      onRemoveBeat={handleRemoveBeat}
                      onTriggerQuickRewrite={(beatId, instruction) => {
                        void handleRewriteBeat(beatId, instruction);
                      }}
                      onOpenCustomRewrite={(beatId) => {
                        setRewriteError(null);
                        setRewriteInstruction('');
                        setRewritingBeatId((curr) => (curr === beatId ? null : beatId));
                      }}
                      onChangeRewriteInstruction={setRewriteInstruction}
                      onApplyRewriteBeat={(beatId) => {
                        void handleRewriteBeat(beatId);
                      }}
                      onCancelRewriteBeat={() => {
                        setRewritingBeatId(null);
                        setRewriteError(null);
                      }}
                      onFocusBeatIndex={(idx) => updateLiveWorkspaceState({ activeBeatIndex: idx })}
                      onOpenVideoEditor={
                        onOpenVideoEditor ? () => onOpenVideoEditor(activeScript.id) : undefined
                      }
                      onStartFilmingMode={
                        onStartFilmingMode ? () => onStartFilmingMode(activeScript.id) : undefined
                      }
                      storyboardFrameCreditCost={storyboardFrameCreditCost}
                      generatingFrameBeatIds={generatingFrameBeatIds}
                      frameErrorByBeatId={frameErrorByBeatId}
                      frameStyleByBeatId={frameStyleByBeatId}
                      onChangeFrameStylePreset={handleChangeFrameStylePreset}
                      onGenerateStoryboardFrame={(beatId, preset) => {
                        void handleGenerateStoryboardFrame(beatId, preset);
                      }}
                      onRemoveStoryboardFrame={handleRemoveStoryboardFrame}
                      onOpenStoryboardLightbox={(beatId) => setStoryboardLightboxBeatId(beatId)}
                    />
                    </div>
                  )}
                </div>

                {isInspectorOpen && isXlViewport && (
                  <div
                    data-testid="desktop-inspector-inline-pane"
                    className="w-[376px] 2xl:w-[408px] shrink-0 min-w-0"
                  >
                    <ScriptStudioDesktopInspector
                      script={activeScript}
                      activeTab={desktopInspectorTab}
                      onChangeTab={setDesktopInspectorTab}
                      activeFormat={activeFormat}
                      activeStyle={activeStyle}
                      availableStyleProfiles={availableStyleProfiles}
                      onSelectStyle={onSelectStyle}
                      scriptTargetSeconds={scriptTargetSeconds}
                      taxonomyState={taxonomyState}
                      onChangeTaxonomyState={setTaxonomyState}
                      onFieldChange={handleFieldChange}
                      onStudioSetupChange={handleStudioSetupChange}
                      onOpenBriefModal={() =>
                        setStudioBriefModalState({
                          isOpen: true,
                          mode: activeScript.creativeBrief?.mode || 'from_scratch',
                          editingScript: activeScript,
                        })
                      }
                      paceReport={paceReport}
                      focusedPaceBeatId={focusedPaceBeatId}
                      onFocusPaceBeat={handleFocusPaceBeat}
                      onReorderBeats={handleReorderBeats}
                      onResizeBeatDuration={handleResizeBeatDuration}
                      isGeneratingHooks={isGeneratingHooks}
                      hooksError={hooksError}
                      copiedHookId={copiedHookId}
                      onGenerateTextHooks={handleGenerateTextHooks}
                      onApplyTextHook={handleApplyTextHook}
                      onCopyTextHook={handleCopyTextHook}
                      matchedSfxInput={matchedSfxInput}
                      onOpenSfxVault={onOpenSfxVault}
                      activeProfileId={activeProfileId}
                      imageNotesRefreshKey={imageNotesRefreshKey}
                      onOpenImageNoteForScript={onOpenImageNoteForScript}
                      captionTextareaRef={captionTextareaRef}
                      copiedCaption={copiedCaption}
                      onCopyCaption={handleCopyCaption}
                      defaultCaptionListStyle={defaultCaptionListStyle}
                      savedCtas={savedCtas}
                      creatorHandle={creatorHandle}
                      productionSettings={productionSettings}
                      ultraEcoMode={ultraEcoMode}
                      editingSoftware={editingSoftware}
                      onUpdateScript={onUpdateScript}
                      onUpdateProductionSettings={onUpdateProductionSettings}
                      activeScriptLearning={activeScriptLearning}
                      isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
                      scriptAnalysisError={scriptAnalysisError}
                      onAnalyzeScriptPerformance={onAnalyzeScriptPerformance}
                    />
                  </div>
                )}

                {isInspectorOpen && !isXlViewport && (
                  <OverlayPortal>
                    <div
                      data-testid="desktop-inspector-drawer-backdrop"
                      className={`hidden md:flex fixed inset-0 bg-[#04070A]/75 backdrop-blur-[2px] justify-end ${LAYER_CLASS.SIDE_DRAWER}`}
                      onClick={(event) => {
                        if (event.target === event.currentTarget) {
                          setIsInspectorOpen(false);
                        }
                      }}
                    >
                      <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={t('studio:scriptStudio.scriptInspector')}
                        data-testid="desktop-inspector-drawer"
                        className="w-full max-w-[420px] h-full bg-[#090F13] border-l border-white/[0.1] p-4 overflow-y-auto shadow-2xl"
                      >
                        <ScriptStudioDesktopInspector
                          script={activeScript}
                          activeTab={desktopInspectorTab}
                          onChangeTab={setDesktopInspectorTab}
                          activeFormat={activeFormat}
                          activeStyle={activeStyle}
                          availableStyleProfiles={availableStyleProfiles}
                          onSelectStyle={onSelectStyle}
                          scriptTargetSeconds={scriptTargetSeconds}
                          taxonomyState={taxonomyState}
                          onChangeTaxonomyState={setTaxonomyState}
                          onFieldChange={handleFieldChange}
                          onStudioSetupChange={handleStudioSetupChange}
                          onOpenBriefModal={() => {
                            setIsInspectorOpen(false);
                            setStudioBriefModalState({
                              isOpen: true,
                              mode: activeScript.creativeBrief?.mode || 'from_scratch',
                              editingScript: activeScript,
                            });
                          }}
                          paceReport={paceReport}
                          focusedPaceBeatId={focusedPaceBeatId}
                          onFocusPaceBeat={handleFocusPaceBeat}
                          onReorderBeats={handleReorderBeats}
                          onResizeBeatDuration={handleResizeBeatDuration}
                          isGeneratingHooks={isGeneratingHooks}
                          hooksError={hooksError}
                          copiedHookId={copiedHookId}
                          onGenerateTextHooks={handleGenerateTextHooks}
                          onApplyTextHook={handleApplyTextHook}
                          onCopyTextHook={handleCopyTextHook}
                          matchedSfxInput={matchedSfxInput}
                          onOpenSfxVault={onOpenSfxVault}
                          activeProfileId={activeProfileId}
                          imageNotesRefreshKey={imageNotesRefreshKey}
                          onOpenImageNoteForScript={onOpenImageNoteForScript}
                          captionTextareaRef={captionTextareaRef}
                          copiedCaption={copiedCaption}
                          onCopyCaption={handleCopyCaption}
                          defaultCaptionListStyle={defaultCaptionListStyle}
                          savedCtas={savedCtas}
                          creatorHandle={creatorHandle}
                          productionSettings={productionSettings}
                          ultraEcoMode={ultraEcoMode}
                          editingSoftware={editingSoftware}
                          onUpdateScript={onUpdateScript}
                          onUpdateProductionSettings={onUpdateProductionSettings}
                          activeScriptLearning={activeScriptLearning}
                          isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
                          scriptAnalysisError={scriptAnalysisError}
                          onAnalyzeScriptPerformance={onAnalyzeScriptPerformance}
                          onCloseDrawer={() => setIsInspectorOpen(false)}
                        />
                      </div>
                    </div>
                  </OverlayPortal>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
      )}

      {/* Wave 2 Mobile Scripts Library Bottom Sheet (< md) */}
      <MobileSheet
        open={mobileLibrarySheetOpen}
        onClose={() => setMobileLibrarySheetOpen(false)}
        title={t('studio:scriptStudio.scriptLibrary')}
        subtitle={t('studio:auto.activeArchived', { v1: activeScripts.length, v2: archivedScripts.length })}
        overlayId="mobile-script-library-sheet"
        testId="mobile-script-library-sheet"
        heightMode="tall"
      >
        {renderLibraryPanelContent(true)}
      </MobileSheet>

      {/* Wave 2 Mobile Script Inspector Bottom Sheet (< md) — exact 5-tab desktop inspector */}
      <MobileSheet
        open={mobileInspectorSheetOpen && Boolean(activeScript)}
        onClose={() => setMobileInspectorSheetOpen(false)}
        title={t('studio:scriptStudio.scriptInspector')}
        subtitle={activeScript?.title || t('studio:auto.briefShootCaptionEditResults')}
        overlayId="mobile-script-inspector-sheet"
        testId="mobile-script-inspector-sheet"
        heightMode="tall"
      >
        {activeScript && (
          <ScriptStudioDesktopInspector
            script={activeScript}
            activeTab={desktopInspectorTab}
            onChangeTab={setDesktopInspectorTab}
            activeFormat={activeFormat}
            activeStyle={activeStyle}
            availableStyleProfiles={availableStyleProfiles}
            onSelectStyle={onSelectStyle}
            scriptTargetSeconds={scriptTargetSeconds}
            taxonomyState={taxonomyState}
            onChangeTaxonomyState={setTaxonomyState}
            onFieldChange={handleFieldChange}
            onStudioSetupChange={handleStudioSetupChange}
            onOpenBriefModal={() => {
              setMobileInspectorSheetOpen(false);
              setStudioBriefModalState({
                isOpen: true,
                mode: activeScript.creativeBrief?.mode || 'from_scratch',
                editingScript: activeScript,
              });
            }}
            paceReport={paceReport}
            focusedPaceBeatId={focusedPaceBeatId}
            onFocusPaceBeat={(beatId) => {
              setMobileInspectorSheetOpen(false);
              handleFocusPaceBeat(beatId);
            }}
            onReorderBeats={handleReorderBeats}
            onResizeBeatDuration={handleResizeBeatDuration}
            isGeneratingHooks={isGeneratingHooks}
            hooksError={hooksError}
            copiedHookId={copiedHookId}
            onGenerateTextHooks={handleGenerateTextHooks}
            onApplyTextHook={handleApplyTextHook}
            onCopyTextHook={handleCopyTextHook}
            matchedSfxInput={matchedSfxInput}
            onOpenSfxVault={() => {
              setMobileInspectorSheetOpen(false);
              onOpenSfxVault?.();
            }}
            activeProfileId={activeProfileId}
            imageNotesRefreshKey={imageNotesRefreshKey}
            onOpenImageNoteForScript={onOpenImageNoteForScript}
            captionTextareaRef={captionTextareaRef}
            copiedCaption={copiedCaption}
            onCopyCaption={handleCopyCaption}
            defaultCaptionListStyle={defaultCaptionListStyle}
            savedCtas={savedCtas}
            creatorHandle={creatorHandle}
            productionSettings={productionSettings}
            ultraEcoMode={ultraEcoMode}
            editingSoftware={editingSoftware}
            onUpdateScript={onUpdateScript}
            onUpdateProductionSettings={onUpdateProductionSettings}
            activeScriptLearning={activeScriptLearning}
            isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
            scriptAnalysisError={scriptAnalysisError}
            onAnalyzeScriptPerformance={onAnalyzeScriptPerformance}
            embeddedInSheet
          />
        )}
      </MobileSheet>

      {/* Sprint D2 — Storyboard Reference Frame Lightbox (OverlayPortal desktop / MobileSheet < md) */}
      {(() => {
        const lightboxIdx =
          activeScript && storyboardLightboxBeatId
            ? activeScript.timeline.findIndex((b) => b.id === storyboardLightboxBeatId)
            : -1;
        const lightboxBeat =
          activeScript && lightboxIdx >= 0 ? activeScript.timeline[lightboxIdx] : null;
        return (
          <StoryboardFrameLightbox
            open={Boolean(lightboxBeat)}
            beat={lightboxBeat}
            beatIndex={Math.max(0, lightboxIdx)}
            creditCost={storyboardFrameCreditCost}
            isGenerating={Boolean(lightboxBeat && generatingFrameBeatIds[lightboxBeat.id])}
            error={lightboxBeat ? (frameErrorByBeatId[lightboxBeat.id] ?? null) : null}
            stylePreset={
              (lightboxBeat && frameStyleByBeatId[lightboxBeat.id]) || 'photoreal_frame'
            }
            onChangeStylePreset={(preset) => {
              if (lightboxBeat) handleChangeFrameStylePreset(lightboxBeat.id, preset);
            }}
            onRegenerate={(preset) => {
              if (lightboxBeat) void handleGenerateStoryboardFrame(lightboxBeat.id, preset);
            }}
            onRemove={() => {
              if (lightboxBeat) handleRemoveStoryboardFrame(lightboxBeat.id);
            }}
            onClose={() => setStoryboardLightboxBeatId(null)}
          />
        );
      })()}

      {/* One-Shoot Campaign Multiplier Modal */}
      {showMultiplierModal && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="campaign-multiplier-modal"
          onForceClose={() => setShowMultiplierModal(false)}
          lockScroll
        >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('studio:scriptStudio.campaignMultiplier')}
          data-testid="campaign-multiplier-modal"
          className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080B]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6`}
        >
          <div className="w-full max-w-4xl max-h-[90dvh] bg-[#0D1418] border border-[#24353F] rounded-xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-[#1A2830] flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">
                  {t('studio:scriptStudio.oneShootCampaignMultiplier')}
                </span>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#F1F5F6]">
                  {activeScript?.title || t('studio:auto.reelCampaign')}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t('studio:scriptStudio.closeCampaignMultiplier')}
                onClick={() => setShowMultiplierModal(false)}
                className="p-2 text-[#8CA0AB] hover:text-[#F1F5F6] rounded-md border border-[#1E2E37] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {isMultiplyingCampaign ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#2BB3C0]">
                  <Loader2 className="w-7 h-7 animate-spin" />
                  <span className="text-xs font-mono">
                    {t('studio:scriptStudio.generating7SlideCarousel3Trial')}
                  </span>
                </div>
              ) : multiplierError ? (
                <div className="p-4 rounded-lg bg-[#261215] border border-[#EF4444]/40 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
                  <span>{multiplierError}</span>
                  <button
                    type="button"
                    onClick={() => void handleMultiplyCampaign()}
                    className="px-3 py-1.5 bg-[#38bdf8] text-[#070B0E] font-semibold rounded cursor-pointer"
                  >
                    {t('studio:scriptStudio.retry')}
                  </button>
                </div>
              ) : multiplierResult ? (
                <>
                  {/* 3 Trial Reel A/B Hooks */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-[#38bdf8]">
                      {t('studio:scriptStudio.n3TrialReelABHooks')}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {multiplierResult.trialHooks.map((hook, idx) => (
                        <div
                          key={idx}
                          className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-3.5 space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <span className="inline-block px-2 py-0.5 text-[10px] font-mono font-semibold text-[#38bdf8] bg-[#1D150B] border border-[#38bdf8]/40 rounded">
                              {hook.angle}
                            </span>
                            <p className="text-xs font-semibold text-[#F1F5F6] leading-snug">
                              {t('studio:scriptStudio.ldquo')}{hook.spokenHook}{t('studio:scriptStudio.rdquo')}
                            </p>
                            <p className="text-[11px] text-[#2BB3C0]">{t('studio:scriptStudio.visual')}{' '}{hook.visualOpener}</p>
                            <p className="text-[11px] text-[#8CA0AB]">{hook.whyItWorks}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void copyMultiplierSnippet(
                                `hook-${idx}`,
                                `${hook.spokenHook}\nVisual: ${hook.visualOpener}`
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                          >
                            {copiedMultKey === `hook-${idx}` ? (
                              <>
                                <Check className="w-3 h-3 text-[#34D399]" />
                                {t('studio:scriptStudio.copied')}
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                {t('studio:scriptStudio.copyHook')}
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* 3 Instagram Story Teasers */}
                  <section className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">
                        {t('studio:scriptStudio.n3InstagramStoryTeasers')}
                      </h3>
                      {onOpenVisualStudio && multiplierResult.storyTeasers.length > 0 && (
                        <button
                          type="button"
                          data-testid="script-story-design-visual-btn"
                          onClick={() =>
                            onOpenVisualStudio({
                              id: `seed-script-story-${Date.now()}`,
                              source: 'script-teaser',
                              title: `${activeScript?.title || 'Story'} Teasers`,
                              aspectRatio: '9:16',
                              slides: multiplierResult.storyTeasers.map((st, sIdx) => ({
                                title: st.frameLabel || `Story ${sIdx + 1}`,
                                tag: st.frameLabel || `STORY 0${sIdx + 1}`,
                                headline: st.overlayCopy,
                                cta: st.interactiveSticker || '',
                              })),
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1A2430] hover:bg-[#233142] border border-[#38bdf8]/50 text-[11px] font-semibold text-[#7dd3fc] cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3 text-[#8b5cf6]" />
                          <span>{t('studio:scriptStudio.designVisual')}</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {multiplierResult.storyTeasers.map((story, idx) => (
                        <div
                          key={idx}
                          className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-3.5 space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono uppercase text-[#2BB3C0]">
                              {story.frameLabel}
                            </span>
                            <p className="text-xs font-semibold text-[#F1F5F6]">
                              {story.overlayCopy}
                            </p>
                            <p className="text-[11px] text-[#34D399]">
                              {t('studio:scriptStudio.sticker')}{' '}{story.interactiveSticker}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void copyMultiplierSnippet(
                                `story-${idx}`,
                                `${story.overlayCopy} [${story.interactiveSticker}]`
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                          >
                            {copiedMultKey === `story-${idx}` ? (
                              <>
                                <Check className="w-3 h-3 text-[#34D399]" />
                                {t('studio:scriptStudio.copied')}
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                {t('studio:scriptStudio.copyStory')}
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* 7-Slide Companion Carousel */}
                  <section className="bg-[#090F13] border border-[#1F3A45] rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-[#34D399]">
                          {t('studio:scriptStudio.n7SlideCompanionCarousel')}
                        </span>
                        <h3 className="text-sm font-bold text-[#F1F5F6]">
                          {multiplierResult.carouselTitle}
                        </h3>
                      </div>
                      {onLoadMultipliedCarousel && multiplierResult.carouselSlides.length > 0 && (
                        <button
                          type="button"
                          data-testid="load-multiplied-carousel-btn"
                          onClick={() => {
                            onLoadMultipliedCarousel({
                              title: multiplierResult.carouselTitle,
                              subtitle: `Multiplied from Reel: ${activeScript?.title || ''}`,
                              slides: multiplierResult.carouselSlides,
                            });
                            setShowMultiplierModal(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>{t('studio:scriptStudio.load7SlideCarouselInPhoto')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {multiplierResult.carouselSlides.map((slide, idx) => (
                        <div
                          key={idx}
                          className="bg-[#0D1418] border border-[#1E2E37] rounded-md p-2.5 space-y-1"
                        >
                          <div className="text-[10px] font-mono text-[#38bdf8]">
                            0{slide.slideNumber || idx + 1} · {slide.role}
                          </div>
                          <div className="text-xs font-semibold text-[#F1F5F6] leading-snug">
                            {slide.headline}
                          </div>
                          <p className="text-[11px] text-[#A2B3BC] leading-snug">{slide.body}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              ) : null}
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}

      {/* Confirmation Dialog for Deleting a Local Script */}
      <ConfirmDialog
        open={pendingDeleteScript !== null}
        title={t('studio:scriptStudio.deleteScriptDraft')}
        description={
          pendingDeleteScript
            ? t('studio:auto.confirmRemoveLocalScript', {
                v1: seriesModeEnabled
                  ? t('studio:auto.dayNumberTitle', {
                      v1: pendingDeleteScript.dayNumber ?? 1,
                      v2: pendingDeleteScript.title,
                    })
                  : pendingDeleteScript.title,
              })
            : ''
        }
        confirmLabel={t('studio:auto.deleteScript')}
        destructive
        onCancel={() => setPendingDeleteScript(null)}
        onConfirm={() => {
          if (pendingDeleteScript) {
            onDeleteScript(pendingDeleteScript.id);
          }
          setPendingDeleteScript(null);
        }}
      />
      {/* Format-First "+ New Project" Picker (Desktop Modal >= md, MobileSheet < md) */}
      <StudioNewProjectPicker
        open={newProjectPickerOpen || mobileNewScriptSheetOpen}
        isMobileViewport={isMobileViewport}
        onClose={() => {
          setNewProjectPickerOpen(false);
          setMobileNewScriptSheetOpen(false);
        }}
        onSelectFormat={(formatId, shelfId) => handleCreateFromFormatPicker(formatId, shelfId)}
        onSelectQuickPath={(path) => {
          setNewProjectPickerOpen(false);
          setMobileNewScriptSheetOpen(false);
          openNewScriptAction(path);
        }}
      />

      {/* Mobile ✦ AI Actions Bottom Sheet (< md) */}
      <MobileSheet
        open={mobileAiSheetOpen && Boolean(activeScript)}
        onClose={() => setMobileAiSheetOpen(false)}
        title={t('studio:scriptStudio.aiStudioTools')}
        subtitle={activeScript?.title || t('studio:auto.briefBlueprintsPlaybookPolish')}
        overlayId="mobile-ai-actions-sheet"
        testId="mobile-ai-actions-sheet"
        heightMode="tall"
      >
        {renderAiActionsContent(true)}
      </MobileSheet>

      {/* Mobile Export Script Bottom Sheet (< md) */}
      <MobileSheet
        open={mobileExportSheetOpen && Boolean(activeScript)}
        onClose={() => setMobileExportSheetOpen(false)}
        title={t('studio:scriptStudio.exportScript')}
        subtitle={activeScript?.title || t('studio:auto.markdownPlainTextPdfWord')}
        overlayId="mobile-export-script-sheet"
        testId="mobile-export-sheet"
        heightMode="tall"
      >
        {activeScript && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#7A919D]">
                {t('studio:scriptStudio.downloadScript')}
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    { fmt: 'md' as const, label: 'Markdown', ext: '.md', desc: 'Notion, Obsidian & clean docs' },
                    { fmt: 'txt' as const, label: 'Plain Text', ext: '.txt', desc: 'Clean notes & teleprompter copy' },
                    { fmt: 'pdf' as const, label: 'Production PDF', ext: '.pdf', desc: 'Print-ready table & lighting notes' },
                    { fmt: 'docx' as const, label: 'Word Document', ext: '.docx', desc: 'Editable doc for clients & teams' },
                    { fmt: 'json' as const, label: 'Structured JSON', ext: '.json', desc: 'Full data backup & automations' },
                  ]
                ).map((item) => (
                  <button
                    key={item.fmt}
                    type="button"
                    data-testid={`mobile-export-format-${item.fmt}`}
                    disabled={Boolean(exportingFormat)}
                    onClick={() => void handleDownloadExport(item.fmt)}
                    className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0D1418] border border-white/[0.1] active:border-[#2BB3C0] text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F1F5F6]">{item.label}</div>
                      <div className="text-xs text-[#8CA0AB]">{item.desc}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-md border border-[#2BB3C0]/35 bg-[#2BB3C0]/10 font-mono text-xs font-semibold text-[#7DE3ED] shrink-0">
                      {exportingFormat === item.fmt ? '...' : item.ext}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#7A919D]">
                {t('studio:scriptStudio.copyToClipboard')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="mobile-export-copy-md"
                  onClick={() => {
                    void handleCopyMarkdown();
                    setMobileExportSheetOpen(false);
                  }}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-[#111B21] text-sm font-semibold text-[#F1F5F6] cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                  <span>{t('studio:scriptStudio.markdown')}</span>
                </button>
                <button
                  type="button"
                  data-testid="mobile-export-copy-txt"
                  onClick={() => {
                    void handleCopyPlainText();
                    setMobileExportSheetOpen(false);
                  }}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-[#111B21] text-sm font-semibold text-[#F1F5F6] cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                  <span>{t('studio:scriptStudio.plainText')}</span>
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#7A919D]">
                {t('studio:scriptStudio.editingTimelineCloud')}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {supportsFcpxmlExport(editingSoftware) && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadExport('fcpxml')}
                    className="min-h-[44px] rounded-xl border border-white/[0.1] bg-[#0D1418] font-mono text-xs font-semibold text-[#E2EBEE] cursor-pointer"
                  >
                    {t('studio:scriptStudio.fcpxml')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadExport('edl')}
                  className="min-h-[44px] rounded-xl border border-white/[0.1] bg-[#0D1418] font-mono text-xs font-semibold text-[#E2EBEE] cursor-pointer"
                >
                  {t('studio:scriptStudio.edl')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadExport('srt')}
                  className="min-h-[44px] rounded-xl border border-white/[0.1] bg-[#0D1418] font-mono text-xs font-semibold text-[#E2EBEE] cursor-pointer"
                >
                  {t('studio:scriptStudio.srt')}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileExportSheetOpen(false);
                  onOpenGoogleDocsExport(activeScript.id);
                }}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 text-sm font-semibold text-[#A7F3D0] cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>
                  {activeScript.googleDocId ? t('studio:auto.manageGoogleDocLink') : t('studio:auto.exportToGoogleDocs')}
                </span>
              </button>
            </div>
          </div>
        )}
      </MobileSheet>

      {/* Mobile ··· More Actions Bottom Sheet (< md) */}
      <MobileSheet
        open={mobileMoreSheetOpen && Boolean(activeScript)}
        onClose={() => setMobileMoreSheetOpen(false)}
        title={t('studio:scriptStudio.moreActions2')}
        subtitle={activeScript?.title || t('studio:auto.videoEditorStoryboardInspectorExport')}
        overlayId="mobile-more-actions-sheet"
        testId="mobile-more-actions-sheet"
        heightMode="tall"
      >
        {renderMoreActionsContent(true)}
      </MobileSheet>

      {/* 10 Proven Blueprints Picker Modal */}
      {blueprintsModalOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="studio-blueprints-modal"
          onForceClose={() => setBlueprintsModalOpen(false)}
          lockScroll
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('studio:scriptStudio.n10ProvenScriptBlueprints')}
            data-testid="studio-blueprints-modal"
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080B]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setBlueprintsModalOpen(false);
            }}
          >
            <div className="w-full max-w-5xl max-h-[90dvh] bg-[#0D1418] border border-white/[0.12] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#38bdf8]">
                    {t('studio:scriptStudio.n10ProvenBlueprints')}
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#F1F5F6]">
                    {t('studio:scriptStudio.chooseAViralScriptFormat')}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label={t('studio:scriptStudio.closeBlueprintsGallery')}
                  onClick={() => setBlueprintsModalOpen(false)}
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] text-[#8CA0AB] hover:text-white rounded-lg border border-white/[0.1] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                <ProvenBlueprintsGallery
                  compactHeader
                  onSelectBlueprint={handleSelectProvenBlueprint}
                />
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Voice Brainstorm Modal */}
      {voiceBrainstormOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="studio-voice-brainstorm-modal"
          onForceClose={() => setVoiceBrainstormOpen(false)}
          lockScroll
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('studio:scriptStudio.voiceBrainstorm')}
            data-testid="studio-voice-brainstorm-modal"
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080B]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setVoiceBrainstormOpen(false);
            }}
          >
            <div className="w-full max-w-lg bg-[#0D1418] border border-white/[0.12] rounded-2xl shadow-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#34D399]">
                    {t('studio:scriptStudio.voiceBrainstorm')}
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#F1F5F6]">
                    {t('studio:scriptStudio.speakYourRoughIdea')}
                  </h2>
                  <p className="text-xs text-[#8CA0AB] mt-0.5">
                    {t('studio:scriptStudio.tapTheMicTalkItOut')}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('studio:scriptStudio.closeVoiceBrainstorm')}
                  onClick={() => setVoiceBrainstormOpen(false)}
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] text-[#8CA0AB] hover:text-white rounded-lg border border-white/[0.1] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#090F13] border border-white/[0.08]">
                <VoiceDictationButton
                  label={t('studio:auto.speakIdea')}
                  onTranscript={(text) => {
                    setVoiceBrainstormError(null);
                    setVoiceBrainstormText((prev) =>
                      prev.trim() ? `${prev.trim()} ${text}` : text
                    );
                  }}
                />
                <span className="text-xs text-[#8CA0AB]">
                  {t('studio:scriptStudio.tapToDictateTranscriptAppendsBelow')}
                </span>
              </div>

              <textarea
                rows={4}
                data-testid="voice-brainstorm-textarea"
                value={voiceBrainstormText}
                onChange={(e) => {
                  setVoiceBrainstormError(null);
                  setVoiceBrainstormText(e.target.value);
                }}
                placeholder={t('studio:scriptStudio.exampleTellFoundersWhyEditing4k')}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] bg-[#090F13] border border-white/[0.1] focus:border-[#34D399] rounded-xl focus:outline-none placeholder-[#556974]"
              />

              {voiceBrainstormError && (
                <p role="alert" className="text-xs text-[#FCA5A5]">
                  {voiceBrainstormError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setVoiceBrainstormOpen(false)}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-[#A2B3BC] hover:text-white rounded-xl border border-white/[0.1] cursor-pointer"
                >
                  {t('studio:scriptStudio.cancel')}
                </button>
                <button
                  type="button"
                  data-testid="voice-brainstorm-generate-btn"
                  disabled={isGeneratingQuick || voiceBrainstormText.trim().length < 3}
                  onClick={() => void handleRunVoiceBrainstorm()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-xs font-bold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingQuick ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isGeneratingQuick ? t('studio:auto.draftingScript') : t('studio:auto.generateScriptDraft')}</span>
                  {!isGeneratingQuick && (
                    <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-black/15 text-[#070B0E]/80 tabular-nums">
                      5 cr
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}

      <ScriptBriefInterviewModal
        isOpen={Boolean(studioBriefModalState?.isOpen)}
        mode={studioBriefModalState?.mode || 'from_scratch'}
        profileId={activeProfileId || 'default'}
        referenceReel={
          studioBriefModalState?.editingScript?.creativeBrief?.referenceReel || null
        }
        initialBrief={
          studioBriefModalState?.initialBriefOverride ||
          studioBriefModalState?.editingScript?.creativeBrief ||
          null
        }
        onClose={() => setStudioBriefModalState(null)}
        onScriptGenerated={(rawScript) => {
          const editingTarget = studioBriefModalState?.editingScript || null;
          setStudioBriefModalState(null);
          if (onSaveBriefScript) {
            onSaveBriefScript(rawScript, editingTarget);
          }
        }}
      />

      {/* Transparent Self-Teaching AI Playbook Modal / Mobile Bottom Sheet (lazy-mounted) */}
      {isPlaybookOpen && (
        <ScriptAiPlaybookModal
          isOpen={isPlaybookOpen}
          onClose={() => setIsPlaybookOpen(false)}
          rules={playbookRules}
          exemplars={playbookExemplars}
          stats={playbookStats}
          loading={playbookLoading}
          initialTab={playbookInitialTab}
          scripts={scripts}
          onTogglePinRule={handleTogglePinRule}
          onEditRuleText={handleEditRuleText}
          onDeleteItem={(id) => handleDeletePlaybookItem(id)}
          onTogglePinExemplar={handleTogglePinExemplarItem}
        />
      )}

      {/* Shareable Client Review Link & Script Feedback Modal */}
      {clientReviewModalOpen && activeScript && (
        <ScriptReviewShareModal
          isOpen={clientReviewModalOpen}
          script={activeScript}
          onClose={() => setClientReviewModalOpen(false)}
          onUpdateReviewState={(nextReviewState: ScriptReviewState) => {
            onUpdateScript({
              ...activeScript,
              reviewFeedback: nextReviewState,
              updatedAt: new Date().toISOString(),
            });
          }}
          onOpenPreviewMode={(snapshotConfig: ScriptReviewShareConfig) => {
            setClientReviewModalOpen(false);
            setClientReviewPreviewConfig(snapshotConfig);
          }}
          onApplyFeedbackToBeat={(beatId: string, feedbackText: string) => {
            const nextTimeline = (activeScript.timeline || []).map((beat) =>
              beat.id === beatId
                ? {
                    ...beat,
                    deliveryNote: beat.deliveryNote
                      ? `${beat.deliveryNote} · Client note: ${feedbackText}`
                      : `Client note: ${feedbackText}`,
                  }
                : beat
            );
            onUpdateScript({
              ...activeScript,
              timeline: nextTimeline,
              updatedAt: new Date().toISOString(),
            });
          }}
        />
      )}

      {/* Fullscreen In-App Client Review Mode Preview */}
      {clientReviewPreviewConfig && activeScript && (
        <OverlayPortal>
          <div className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} overflow-y-auto bg-[#070B0E]`}>
            <ClientReviewModeView
              snapshot={buildClientReviewSnapshot(activeScript, clientReviewPreviewConfig)}
              initialReviewState={mergeClientReviewStates(
                activeScript.reviewFeedback,
                loadClientReviewFeedback(activeScript.id)
              )}
              isInAppPreview
              onExitPreview={() => setClientReviewPreviewConfig(null)}
              onFeedbackChange={(nextReviewState: ScriptReviewState) => {
                onUpdateScript({
                  ...activeScript,
                  reviewFeedback: nextReviewState,
                  updatedAt: new Date().toISOString(),
                });
              }}
            />
          </div>
        </OverlayPortal>
      )}

      {/* 3-Block Blind Pre-Flight Diagnostic Drawer / Mobile Sheet */}
      <ScriptPreFlightDrawer
        open={preFlightDrawerOpen}
        isMobileViewport={isMobileViewport}
        scriptTitle={activeScript?.title || 'Untitled Script'}
        isLoading={preFlightLoading}
        errorMessage={preFlightError}
        liveLint={liveCraftLint}
        verdict={preFlightVerdict}
        onClose={() => setPreFlightDrawerOpen(false)}
        onRerun={() => void handleRunPreFlightCheck()}
        onDiscussWithAiAgent={(verdict) => {
          setPreFlightDrawerOpen(false);
          const vetoStr = verdict.vetoes.length > 0 ? ` Vetoes: ${verdict.vetoes.join('; ')}.` : '';
          const riskStr = verdict.failureRiskMap
            .slice(0, 2)
            .map((r) => `${r.timestamp}: ${r.issue}`)
            .join(' | ');
          onRunDirectorNudge?.({
            id: `preflight-fix-${Date.now()}`,
            kind: 'preflight_fix',
            priority: 1,
            title: 'Pre-Flight Script Fix',
            label: 'Fix Pre-Flight Bottleneck',
            prompt: `Help me fix the Pre-Flight Audit bottleneck on "${activeScript?.title || 'my script'}" (Score: ${verdict.finalScore.toFixed(1)}/10, Stance: ${verdict.stance}).${vetoStr}${riskStr ? ` Risk map: ${riskStr}.` : ''} Minimum Viable Fix: ${verdict.minimumViableFix}`,
          });
        }}
        onOpenTeleprompter={() => {
          setPreFlightDrawerOpen(false);
          setDesktopCanvasMode('teleprompter');
          onChangeMobileScreen?.('editor');
        }}
      />

      {/* Subtle Dismissible AI Playbook Learning Toast */}
      {learningToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="playbook-learning-toast"
          className={`fixed bottom-4 right-4 left-4 md:left-auto md:max-w-md flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0F181D] border border-[#38bdf8]/45 shadow-2xl text-xs text-[#EEF4F7] ${LAYER_CLASS.TOAST_TOOLTIP}`}
        >
          <span className="leading-snug">{learningToast.message}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="playbook-toast-view-btn"
              onClick={() => {
                setPlaybookInitialTab(learningToast.tab);
                setIsPlaybookOpen(true);
                setLearningToast(null);
              }}
              className="min-h-[36px] md:min-h-[26px] px-2.5 rounded-md font-semibold bg-[#38bdf8] text-[#080C0F] hover:bg-[#38bdf8] cursor-pointer"
            >
              {t('studio:scriptStudio.view')}
            </button>
            <button
              type="button"
              aria-label={t('studio:scriptStudio.dismissNotification')}
              onClick={() => setLearningToast(null)}
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] md:min-h-[26px] md:min-w-[26px] rounded-md text-[#8CA0AB] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
