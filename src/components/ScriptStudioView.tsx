import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { aiFetch, getActiveCreatorAIContext, getActiveVoiceDna } from '../utils/aiClientUtils';
import { LinkToAgentButton } from './LinkToAgentButton';
import { LAYER_CLASS } from '../utils/layerScale';
import { AnchoredPopover, OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { updateLiveWorkspaceState } from '../utils/ecosystemBus';
import { ObsidianSelect } from './ObsidianSelect';
import { ScriptBriefInterviewModal } from './ScriptBriefInterviewModal';
import { ProvenBlueprintsGallery } from './ProvenBlueprintsGallery';
import { BlueprintInteractiveModal } from './BlueprintInteractiveModal';
import type {
  BlueprintDnaPreviewResponse,
  ScriptBriefMode,
  ScriptCreativeBrief,
} from '../types/scriptBrief';
import type { ProvenScriptBlueprint } from '../data/provenScriptBlueprints';
import {
  buildBriefCreatorDnaPayload,
  buildInitialBriefFromProvenBlueprint,
} from '../utils/scriptBriefModalUtils';
import {
  DEFAULT_VIDEO_TAXONOMY_UI_STATE,
  type VideoTaxonomyUiState,
} from '../constants/videoTaxonomy';
import {
  VideoTaxonomySelectorBar,
  toTaxonomyRequestPayload,
} from './VideoTaxonomySelectorBar';
import {
  Copy,
  Check,
  Trash2,
  Plus,
  Play,
  Square,
  RotateCcw,
  Loader2,
  FileText,
  Wand2,
  ChevronDown,
  ChevronUp,
  Download,
  FileDown,
  FileType,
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
  Gauge,
  ArrowRight,
  CloudUpload,
  Maximize2,
  Minimize2,
  Star,
  Activity,
  MoreHorizontal,
  Clock,
  Link2,
  PanelLeft,
  PanelRight,
} from 'lucide-react';
import {
  ProductionFormat,
  ProductionSettings,
  ProductionStage,
  ScriptBlueprint,
  ScriptLearningInsight,
  ScriptPerformanceLog,
  StyleDNA,
  TextHookOption,
  TimelineBeat,
} from '../types/script';
import {
  ALL_PRODUCTION_FORMATS,
  DynamicBeatFieldKey,
  PRODUCTION_FORMAT_META,
  buildBeatUpdatePatchForField,
  getStudioColumnsForFormat,
  inferBestProductionFormatForExistingScript,
  readBeatDynamicFieldValue,
} from '../utils/productionFormatUtils';
import {
  resolveDefaultScriptStudioViewMode,
  syncScriptSpokenFieldsFromTimeline,
  type ScriptStudioViewMode,
} from '../utils/agentScriptPipelineUtils';
import { ScriptStudioDesktopCanvas } from './ScriptStudioDesktopCanvas';
import { ScriptStudioDesktopInspector } from './ScriptStudioDesktopInspector';
import {
  formatReferenceBlueprintBadge,
  type DesktopInspectorTab,
  type DesktopScriptCanvasMode,
} from '../utils/scriptStudioUtils';
import { MatchedSfxPackBar } from './MatchedSfxPackBar';
import { AttachedVisualNotesStrip } from './AttachedVisualNotesStrip';
import {
  analyzeScriptPacing,
  applyDirectorPolishTimelineUpdates,
  countSpokenWords,
  estimateDurationSeconds,
  evaluatePacing,
  getWordBudgetForSeconds,
  parseTargetSeconds,
  scriptToMarkdown,
  VIDEO_LENGTH_PRESETS,
} from '../utils/scriptUtils';
import {
  parsePitchDurationSeconds,
  resolvePitchTargetDurationSeconds,
} from '../utils/scriptGenerationGuard';
import {
  downloadScriptAsPdf,
  downloadScriptAsText,
  downloadScriptAsWord,
  ScriptExportFormat,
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
  formatCompactMetric,
  getScriptStage,
  getStageMeta,
  PRODUCTION_STAGES,
  SCRIPT_REDO_PRESETS,
  WeeklyConsistencyStats,
} from '../utils/workflowUtils';
import { ConfirmDialog } from './ConfirmDialog';
import { ProductionCalendarDashboard } from './ProductionCalendarDashboard';
import { PipelineBoardSection } from './PipelineBoardSection';
import { PerformanceLogCard } from './PerformanceLogCard';
import { InstagramCaptionToolbar } from './InstagramCaptionToolbar';
import { extractPointsFromScript, type CaptionListStyle } from '../utils/captionUtils';
import {
  AnalyzeScriptPerformanceInput,
  serializeScriptForPerformanceAnalysis,
} from './ScriptLearningAnalyzerSection';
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
import { BeatTimelineBar } from './BeatTimelineBar';
import { GravityEditPromptCard } from './GravityEditPromptCard';
import { supportsFcpxmlExport } from '../utils/gravityPromptUtils';
import {
  segmentTextWithRhythmHighlights,
  type InjectedRhythmPhrase,
  type ValidatedRhythmPassResult,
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
  externalInspectorRequest?: {
    id: number;
    tab: DesktopInspectorTab;
    openSheet?: boolean;
  } | null;
  onConsumeExternalInspectorRequest?: () => void;
  visualKit?: import('./visual-studio/types').VisualKitSummary | null;
}

export const ScriptStudioView: React.FC<ScriptStudioViewProps> = ({
  scripts,
  activeScriptId,
  onSelectScript,
  onUpdateScript,
  onCreateBlankScript,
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
  externalInspectorRequest = null,
  onConsumeExternalInspectorRequest,
  visualKit = null,
}) => {
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [studioBriefModalState, setStudioBriefModalState] = useState<{
    isOpen: boolean;
    mode: ScriptBriefMode;
    editingScript: ScriptBlueprint | null;
    initialBrief?: Partial<ScriptCreativeBrief> | null;
  } | null>(null);
  const [selectedProvenBlueprint, setSelectedProvenBlueprint] =
    useState<ProvenScriptBlueprint | null>(null);
  const [showQualityAuditReceipt, setShowQualityAuditReceipt] = useState(false);
  const qualityReceiptAnchorRef = useRef<HTMLButtonElement | null>(null);
  const seriesModeEnabled = productionSettings.seriesModeEnabled;
  const activeScript = useMemo(
    () =>
      scripts.find((s) => s.id === activeScriptId) ??
      scripts.find((s) => !s.archived) ??
      scripts[0] ??
      null,
    [scripts, activeScriptId]
  );
  useEffect(() => {
    setShowQualityAuditReceipt(false);
  }, [activeScript?.id]);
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
  const studioColumns = useMemo(
    () => getStudioColumnsForFormat(activeFormat),
    [activeFormat]
  );
  const activeFormatMeta = PRODUCTION_FORMAT_META[activeFormat];
  const [adaptiveViewMode, setAdaptiveViewMode] = useState<ScriptStudioViewMode>(() =>
    activeScript ? resolveDefaultScriptStudioViewMode(activeScript) : 'spoken'
  );
  const [desktopCanvasMode, setDesktopCanvasMode] = useState<DesktopScriptCanvasMode>('spoken');
  const [desktopInspectorTab, setDesktopInspectorTab] = useState<DesktopInspectorTab>('brief');
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 768px)').matches
  );
  const [isXlViewport, setIsXlViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1280px)').matches
  );
  const [isLibraryCollapsed, setIsLibraryCollapsed] = useState<boolean>(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1280px)').matches
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqMd = window.matchMedia('(min-width: 768px)');
    const mqXl = window.matchMedia('(min-width: 1280px)');
    const onMdChange = (event: MediaQueryListEvent) => setIsDesktopViewport(event.matches);
    const onXlChange = (event: MediaQueryListEvent) => {
      setIsXlViewport(event.matches);
      setIsInspectorOpen(event.matches);
    };
    setIsDesktopViewport(mqMd.matches);
    setIsXlViewport(mqXl.matches);
    if (typeof mqMd.addEventListener === 'function') {
      mqMd.addEventListener('change', onMdChange);
      mqXl.addEventListener('change', onXlChange);
      return () => {
        mqMd.removeEventListener('change', onMdChange);
        mqXl.removeEventListener('change', onXlChange);
      };
    }
    mqMd.addListener(onMdChange);
    mqXl.addListener(onXlChange);
    return () => {
      mqMd.removeListener(onMdChange);
      mqXl.removeListener(onXlChange);
    };
  }, []);

  const lastAdaptiveScriptKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeScript) return;
    const key = `${activeScript.id}::${activeScript.format || activeScript.productionFormat || ''}`;
    if (lastAdaptiveScriptKeyRef.current !== key) {
      lastAdaptiveScriptKeyRef.current = key;
      setAdaptiveViewMode(resolveDefaultScriptStudioViewMode(activeScript));
      setDesktopCanvasMode('spoken');
    }
  }, [activeScript]);

  // Keep Brain V2 liveSurfaceContext synced with activeStudioInspectorTab across desktop & mobile
  useEffect(() => {
    updateLiveWorkspaceState({ activeStudioInspectorTab: desktopInspectorTab });
  }, [desktopInspectorTab]);

  // Honor Brain V2 / Proactive Nudge inspector tab deep-links (e.g. jumping straight to Results tab)
  const consumedExtReqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!externalInspectorRequest || externalInspectorRequest.id === consumedExtReqRef.current) {
      return;
    }
    consumedExtReqRef.current = externalInspectorRequest.id;
    setDesktopInspectorTab(externalInspectorRequest.tab);
    if (externalInspectorRequest.openSheet !== false) {
      setIsInspectorOpen(true);
    }
    onConsumeExternalInspectorRequest?.();
  }, [externalInspectorRequest, onConsumeExternalInspectorRequest]);
  const captionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isEditorFullscreen, setIsEditorFullscreen] = useState(false);
  const activeScriptLearning = useMemo(
    () =>
      activeScript
        ? scriptLearnings.find((l) => l.sourceScriptId === activeScript.id) ?? null
        : null,
    [scriptLearnings, activeScript]
  );


  const [internalStudioViewMode, setInternalStudioViewMode] = useState<'editor' | 'pipeline'>('editor');
  const [isBlueprintsTabActive, setIsBlueprintsTabActive] = useState(false);
  const studioViewMode = viewMode ?? internalStudioViewMode;
  const setStudioViewMode = (nextMode: 'editor' | 'pipeline') => {
    setIsBlueprintsTabActive(false);
    if (onChangeViewMode) {
      onChangeViewMode(nextMode);
    } else {
      setInternalStudioViewMode(nextMode);
    }
  };
  useEffect(() => {
    if (viewMode === 'pipeline') {
      setIsBlueprintsTabActive(false);
    }
  }, [viewMode]);
  const liveAiCtx = getActiveCreatorAIContext();
  const liveVoiceDna = getActiveVoiceDna();
  const activeCreatorDnaSummary = useMemo<Record<string, unknown> | null>(() => {
    const payload = buildBriefCreatorDnaPayload({
      aiContext: (liveAiCtx ?? null) as unknown as Record<string, unknown> | null,
      voiceDna: (liveVoiceDna ?? null) as unknown as Record<string, unknown> | null,
    });
    if (activeStyle?.name && !payload.toneOfVoice) {
      payload.toneOfVoice = activeStyle.name;
    }
    return Object.keys(payload).length > 0 ? payload : null;
  }, [liveAiCtx, liveVoiceDna, activeStyle]);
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
  const [archiveNotice, setArchiveNotice] = useState<{
    scriptId: string;
    title: string;
    archived: boolean;
  } | null>(null);

  const { active: activeScripts, favorites: favoriteScripts, archived: archivedScripts } = useMemo(
    () => partitionScriptsByArchive(scripts),
    [scripts]
  );

  const filteredScripts = useMemo(
    () =>
      filterScriptLibrary(scripts, {
        view: libraryView,
        stageFilter,
        searchQuery: librarySearch,
      }),
    [scripts, libraryView, stageFilter, librarySearch]
  );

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
  // Mobile Script Library sheet state (< md)
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);

  // Sync open mobile sheet to Brain V2 liveSurfaceContext
  useEffect(() => {
    if (isDesktopViewport) return;
    if (mobileLibraryOpen) {
      updateLiveWorkspaceState({ openMobileSheet: 'script-library' });
    } else if (isInspectorOpen) {
      updateLiveWorkspaceState({ openMobileSheet: 'script-inspector' });
    } else {
      updateLiveWorkspaceState({ openMobileSheet: null });
    }
    return () => {
      updateLiveWorkspaceState({ openMobileSheet: null });
    };
  }, [isDesktopViewport, mobileLibraryOpen, isInspectorOpen]);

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
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ScriptExportFormat | 'fcpxml' | 'edl' | 'srt' | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Organized action toolbar popovers (AI Enhance, Export, More)
  const [aiEnhanceMenuOpen, setAiEnhanceMenuOpen] = useState(false);
  const [desktopExportMenuOpen, setDesktopExportMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [addedToPipelineMap, setAddedToPipelineMap] = useState<Record<string, boolean>>({});
  const aiEnhanceMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopExportMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuBtnRef = useRef<HTMLButtonElement | null>(null);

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
    if (!exportMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!timerRunning) return;
    const start = Date.now() - elapsedMs;
    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  const wordCount = activeScript ? countSpokenWords(activeScript.timeline) : 0;
  const estSeconds = estimateDurationSeconds(wordCount, speakingPaceWpm);
  const scriptTargetSeconds = activeScript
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
  const pacing = evaluatePacing(wordCount, dynamicMinWords, dynamicMaxWords);

  const paceReport = useMemo(
    () => (activeScript ? analyzeScriptPacing(activeScript, speakingPaceWpm) : null),
    [activeScript, speakingPaceWpm]
  );
  const beatPaceById = useMemo(() => {
    const map = new Map<string, NonNullable<typeof paceReport>['beats'][number]>();
    if (paceReport) {
      for (const b of paceReport.beats) map.set(b.beatId, b);
    }
    return map;
  }, [paceReport]);
  const [focusedPaceBeatId, setFocusedPaceBeatId] = useState<string | null>(null);

  const handleFocusBeatIndex = (index: number) => {
    updateLiveWorkspaceState({ activeBeatIndex: index });
  };

  const handleFocusPaceBeat = (beatId: string) => {
    setFocusedPaceBeatId(beatId);
    const beatIdx = activeScript?.timeline.findIndex((b) => b.id === beatId) ?? -1;
    if (beatIdx >= 0) {
      updateLiveWorkspaceState({ activeBeatIndex: beatIdx });
    }
    if (desktopCanvasMode === 'teleprompter' || desktopCanvasMode === 'rough_cut') {
      setDesktopCanvasMode('spoken');
    }
    if (!isDesktopViewport) {
      setIsInspectorOpen(false);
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
    const extraFields: Partial<ScriptBlueprint> =
      field === 'targetLength'
        ? { targetDurationSeconds: parsePitchDurationSeconds(String(value)) ?? undefined }
        : {};
    onUpdateScript({
      ...activeScript,
      [field]: value,
      ...extraFields,
      updatedAt: new Date().toISOString(),
    });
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
    const nextTimeline = activeScript.timeline.map((b) =>
      b.id === beatId
        ? {
            ...b,
            [field]: value,
            ...(field === 'spokenScript' ? { voiceover: value } : {}),
            ...(field === 'voiceover' ? { spokenScript: value } : {}),
            ...(field === 'cameraAndFraming' && !b.visualCue ? { visualCue: value } : {}),
            ...(field === 'timeSegment' ? { targetDurationSeconds: undefined } : {}),
          }
        : b
    );
    onUpdateScript({
      ...activeScript,
      timeline: nextTimeline,
      ...syncScriptSpokenFieldsFromTimeline(nextTimeline),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDynamicBeatFieldChange = (
    beat: TimelineBeat,
    fieldKey: DynamicBeatFieldKey,
    value: string
  ) => {
    if (!activeScript) return;
    const patch = buildBeatUpdatePatchForField(beat, fieldKey, value);
    const nextTimeline = activeScript.timeline.map((b) =>
      b.id === beat.id ? { ...b, ...patch } : b
    );
    onUpdateScript({
      ...activeScript,
      timeline: nextTimeline,
      ...syncScriptSpokenFieldsFromTimeline(nextTimeline),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddBeat = () => {
    if (!activeScript) return;
    const nextIdx = activeScript.timeline.length + 1;
    const newBeat: TimelineBeat = {
      id: `beat-${Date.now()}`,
      timeSegment: `0:${String(Math.min(55, (nextIdx - 1) * 5)).padStart(2, '0')} – 0:${String(
        Math.min(59, nextIdx * 5)
      ).padStart(2, '0')}`,
      section:
        activeFormat === 'cinematic_visual'
          ? `Shot ${nextIdx}`
          : activeFormat === 'custom_plan'
            ? `Block ${nextIdx}`
            : `Beat ${nextIdx}`,
      visualCue: activeFormat === 'cinematic_visual' ? 'Medium shot · handheld movement' : 'B-Roll cutaway',
      onScreenText: activeFormat === 'cinematic_visual' ? '' : 'KEY TAKEAWAY',
      spokenScript: '',
      ...(activeFormat === 'cinematic_visual'
        ? {
            cameraAndFraming: 'Medium shot · eye-level · slow push-in',
            actionAndLighting: 'Subject action with natural directional key light',
            audioOrCutCue: 'Ambient sound design / crisp match cut',
          }
        : activeFormat === 'voiceover_broll'
          ? {
              voiceover: '',
              audioOrCutCue: 'Music swell / room tone',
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

      onUpdateScript({
        ...activeScript,
        timeline: activeScript.timeline.map((b) =>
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
        ),
        updatedAt: new Date().toISOString(),
      });
      setRewritingBeatId(null);
      setRewriteInstruction('');
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : 'Beat rewrite failed.');
    } finally {
      setIsRewriting(false);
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
      await navigator.clipboard.writeText(scriptToMarkdown(activeScript));
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 1800);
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
      if (format === 'txt') {
        downloadScriptAsText(activeScript);
        setExportFeedback('Downloaded .txt');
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
      setExportMenuOpen(false);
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

  const renderLibraryPanelBody = (isMobileSheet: boolean) => (
    <div className="space-y-3">
      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-testid={isMobileSheet ? 'mobile-guided-script-btn' : 'desktop-guided-script-btn'}
          onClick={() => {
            if (isMobileSheet) setMobileLibraryOpen(false);
            setStudioBriefModalState({
              isOpen: true,
              mode: 'from_scratch',
              editingScript: null,
            });
          }}
          className="inline-flex items-center justify-center gap-1.5 w-full min-h-[44px] md:min-h-0 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Guided Script</span>
        </button>
        <button
          type="button"
          data-testid={isMobileSheet ? 'mobile-proven-blueprints-btn' : 'desktop-proven-blueprints-btn'}
          onClick={() => {
            if (isMobileSheet) setMobileLibraryOpen(false);
            setIsBlueprintsTabActive(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 w-full min-h-[44px] md:min-h-0 px-3 py-2 text-xs font-semibold text-[#FDE68A] bg-[#16130D] hover:bg-[#221C11] border border-[#E89D3C]/45 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#E89D3C]" aria-hidden="true" />
          <span>Start from 10 Proven Blueprints</span>
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid={isMobileSheet ? 'mobile-blank-script-btn' : 'desktop-blank-script-btn'}
            onClick={() => {
              onCreateBlankScript();
              if (isMobileSheet) setMobileLibraryOpen(false);
              onChangeMobileScreen?.('editor');
            }}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-2.5 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Blank</span>
          </button>
          <button
            type="button"
            data-testid={isMobileSheet ? 'mobile-quick-draft-btn' : 'desktop-quick-draft-btn'}
            onClick={() => setShowQuickGen((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-2.5 py-2 text-xs font-medium text-[#F28C28] bg-[#111B21] hover:bg-[#17242C] border border-[#F28C28]/40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Quick Draft</span>
          </button>
        </div>
      </div>

      {/* Quick AI Draft Form */}
      {showQuickGen && (
        <form
          onSubmit={handleQuickGenSubmit}
          className="pt-3 border-t border-[#1A2830] space-y-3"
        >
          <div>
            <label
              htmlFor={isMobileSheet ? 'mobile-quick-topic' : 'quick-topic'}
              className="block text-xs font-medium text-[#A2B3BC] mb-1"
            >
              Episode Topic
            </label>
            <input
              id={isMobileSheet ? 'mobile-quick-topic' : 'quick-topic'}
              type="text"
              value={quickTopic}
              onChange={(e) => setQuickTopic(e.target.value)}
              placeholder="e.g., 3 mistakes killing retention in the first 3 seconds"
              className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
          <div>
            <label
              htmlFor={isMobileSheet ? 'mobile-quick-notes' : 'quick-notes'}
              className="block text-xs font-medium text-[#A2B3BC] mb-1"
            >
              Your Specific Angle / Settings
            </label>
            <textarea
              id={isMobileSheet ? 'mobile-quick-notes' : 'quick-notes'}
              rows={2}
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder="e.g., Your core topic, setup, or step-by-step angle..."
              className="w-full px-2.5 py-1.5 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
          <div className={seriesModeEnabled ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
            {seriesModeEnabled && (
              <div>
                <label
                  htmlFor={isMobileSheet ? 'mobile-quick-day' : 'quick-day'}
                  className="block text-xs font-medium text-[#A2B3BC] mb-1"
                >
                  Day Number
                </label>
                <input
                  id={isMobileSheet ? 'mobile-quick-day' : 'quick-day'}
                  type="number"
                  min={1}
                  max={365}
                  value={quickDay}
                  onChange={(e) => setQuickDay(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            )}
            <div>
              <label
                htmlFor={isMobileSheet ? 'mobile-quick-length' : 'quick-length'}
                className="block text-xs font-medium text-[#A2B3BC] mb-1"
              >
                Target Length
              </label>
              <ObsidianSelect
                id={isMobileSheet ? 'mobile-quick-length' : 'quick-length'}
                ariaLabel="Target Length"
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
              <label
                htmlFor={isMobileSheet ? 'mobile-quick-style' : 'quick-style'}
                className="block text-xs font-medium text-[#A2B3BC] mb-1"
              >
                Script Style
              </label>
              <ObsidianSelect
                id={isMobileSheet ? 'mobile-quick-style' : 'quick-style'}
                ariaLabel="Script Style"
                data-testid="quick-gen-style-select"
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
            className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50"
          >
            {isGeneratingQuick && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isGeneratingQuick ? 'Generating...' : 'Generate Full Blueprint'}
          </button>
        </form>
      )}

      {/* Active vs Favorites vs Archive Library Switcher + Search */}
      <div className="space-y-2 pt-2 border-t border-[#1A2830]">
        <div
          role="tablist"
          aria-label="Script library view"
          className="grid grid-cols-[1.25fr_1fr_1fr] gap-1 bg-[#090F13] border border-[#1E2E37] rounded-md p-1"
        >
          <button
            type="button"
            role="tab"
            data-testid="script-library-tab-active"
            aria-selected={libraryView === 'active'}
            onClick={() => setLibraryView('active')}
            className={`min-h-[44px] md:min-h-0 px-1 py-1.5 text-[11px] md:text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'active'
                ? 'bg-[#F28C28] text-[#070B0E]'
                : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            Active ({activeScripts.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid="script-library-tab-favorites"
            aria-selected={libraryView === 'favorites'}
            onClick={() => setLibraryView('favorites')}
            className={`min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] md:text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'favorites'
                ? 'bg-[#FBBF24] text-[#070B0E]'
                : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <Star
              className={`w-3 h-3 shrink-0 ${libraryView === 'favorites' ? 'fill-[#070B0E]' : 'text-[#FBBF24]'}`}
              aria-hidden="true"
            />
            Fav ({favoriteScripts.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid="script-library-tab-archive"
            aria-selected={libraryView === 'archive'}
            onClick={() => setLibraryView('archive')}
            className={`min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] md:text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
              libraryView === 'archive'
                ? 'bg-[#2BB3C0] text-[#070B0E]'
                : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />
            Arch ({archivedScripts.length})
          </button>
        </div>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[#6D828D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search scripts in library"
            value={librarySearch}
            onChange={(e) => setLibrarySearch(e.target.value)}
            placeholder={
              libraryView === 'archive'
                ? 'Search archived scripts...'
                : libraryView === 'favorites'
                  ? 'Search favorite scripts...'
                  : 'Search active scripts...'
            }
            className="w-full pl-8 pr-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
          />
        </div>
      </div>

      {/* Pipeline Stage Filter Row */}
      <div
        className="flex flex-wrap gap-1.5 md:gap-1"
        role="group"
        aria-label="Filter scripts by production stage"
      >
        <button
          type="button"
          onClick={() => setStageFilter('all')}
          className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
            stageFilter === 'all'
              ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
              : 'bg-[#090F13] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
          }`}
        >
          All
        </button>
        {PRODUCTION_STAGES.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => setStageFilter(st.id)}
            className={`min-h-[44px] md:min-h-0 px-3 md:px-2 py-1.5 md:py-1 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
              stageFilter === st.id
                ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28] font-semibold'
                : 'bg-[#090F13] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
            }`}
          >
            {st.shortLabel}
          </button>
        ))}
      </div>

      {/* Saved Scripts List */}
      <div
        data-testid="script-library-list"
        className={
          isMobileSheet
            ? 'divide-y divide-[#1A2830] border-t border-[#1A2830]'
            : 'divide-y divide-[#1A2830] border-t border-[#1A2830] -mx-4 px-4 md:max-h-[56dvh] overflow-y-auto'
        }
      >
        {filteredScripts.length === 0 ? (
          <p className="py-6 text-xs text-[#7D939E] text-center">
            {libraryView === 'archive'
              ? archivedScripts.length === 0
                ? 'Your Archive Library is empty. Archive used or saved-for-later scripts without deleting them.'
                : 'No archived scripts match this filter.'
              : libraryView === 'favorites'
                ? favoriteScripts.length === 0
                  ? 'No favorite scripts yet. Tap the star icon on any script you love to pin it here.'
                  : 'No favorite scripts match this filter.'
                : activeScripts.length === 0
                  ? archivedScripts.length === 0
                    ? 'No scripts yet — create your first script or adapt one from VideoRadar.'
                    : 'All scripts are archived! Create a new draft above or restore one from Archive.'
                  : `No active scripts match "${librarySearch || getStageMeta(stageFilter as ProductionStage).label}".`}
          </p>
        ) : (
          filteredScripts.map((item) => {
            const isSelected = activeScript?.id === item.id;
            const words = countSpokenWords(item.timeline);
            const stageLabel = getStageMeta(getScriptStage(item)).shortLabel;
            const archived = isScriptArchived(item);
            const favorited = isScriptFavorite(item);
            return (
              <div
                key={item.id}
                className={`py-2.5 md:py-3 flex items-center justify-between gap-1.5 ${
                  isSelected
                    ? isMobileSheet
                      ? 'bg-[#121E25] -mx-4 px-4'
                      : 'bg-[#121E25] -mx-4 px-4'
                    : ''
                }`}
              >
                <button
                  type="button"
                  data-testid={`script-library-item-${item.id}`}
                  onClick={() => {
                    onSelectScript(item.id);
                    setMobileLibraryOpen(false);
                    onChangeMobileScreen?.('editor');
                  }}
                  className="flex-1 min-w-0 min-h-[44px] md:min-h-0 flex flex-col justify-center text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F28C28]"
                >
                  <div className="text-xs font-mono tabular-nums text-[#2BB3C0]">
                    {seriesModeEnabled
                      ? `Day ${item.dayNumber}/${item.seriesTotal} · `
                      : `${item.targetLength || '~40s'} · `}
                    {words}w · <span className="text-[#8CA0AB]">{stageLabel}</span>
                  </div>
                  <div
                    className={`mt-0.5 text-sm leading-snug truncate ${
                      isSelected ? 'font-semibold text-[#F1F5F6]' : 'font-medium text-[#A2B3BC]'
                    }`}
                  >
                    {item.title || 'Untitled Script'}
                  </div>
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  {!archived && (
                    <button
                      type="button"
                      data-testid={`script-favorite-btn-${item.id}`}
                      aria-pressed={favorited}
                      title={favorited ? 'Remove from Favorites' : 'Add to Favorites'}
                      aria-label={
                        favorited
                          ? `Remove ${item.title} from favorites`
                          : `Favorite script ${item.title}`
                      }
                      onClick={() => handleFavoriteAction(item, !favorited)}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 rounded-md transition-colors cursor-pointer ${
                        favorited
                          ? 'text-[#FBBF24] hover:text-[#FCD34D]'
                          : 'text-[#6D828D] hover:text-[#FBBF24]'
                      }`}
                    >
                      <Star
                        className={`w-4 h-4 md:w-3.5 md:h-3.5 ${favorited ? 'fill-[#FBBF24]' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    title={archived ? 'Restore script to Active' : 'Move script to Archive Library'}
                    aria-label={
                      archived
                        ? `Restore script ${item.title} to active`
                        : `Archive script ${item.title}`
                    }
                    onClick={() => handleArchiveAction(item, !archived)}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#2BB3C0] rounded-md transition-colors cursor-pointer"
                  >
                    {archived ? (
                      <ArchiveRestore className="w-4 h-4 md:w-3.5 md:h-3.5" />
                    ) : (
                      <Archive className="w-4 h-4 md:w-3.5 md:h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete script ${item.title}`}
                    onClick={() => {
                      if (isMobileSheet) setMobileLibraryOpen(false);
                      setPendingDeleteScript(item);
                    }}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="max-w-[1520px] mx-auto px-3 sm:px-6 py-3.5 sm:py-6 space-y-4 sm:space-y-5 overflow-x-hidden">
      {/* Studio Mode Switcher: Blueprint Editor vs Proven Blueprints (10) vs Visual Pipeline Board */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="inline-flex flex-wrap sm:flex-nowrap bg-[#0D1418] border border-[#1C2A32] rounded-lg p-1 gap-1 w-full sm:w-auto"
          role="group"
          aria-label="Script Studio view mode"
        >
          <button
            type="button"
            data-testid="studio-mode-editor-tab"
            aria-pressed={!isBlueprintsTabActive && studioViewMode === 'editor'}
            onClick={() => setStudioViewMode('editor')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 md:py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              !isBlueprintsTabActive && studioViewMode === 'editor'
                ? 'bg-[#F28C28] text-[#070B0E]'
                : 'bg-transparent text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Blueprint Editor</span>
          </button>
          <button
            type="button"
            data-testid="studio-mode-blueprints-tab"
            aria-pressed={isBlueprintsTabActive}
            onClick={() => setIsBlueprintsTabActive(true)}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 md:py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              isBlueprintsTabActive
                ? 'bg-[#E89D3C] text-[#0B0E11]'
                : 'bg-transparent text-[#FDE68A]/90 hover:text-[#FEF3C7]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>✦ Blueprints (10)</span>
          </button>
          <button
            type="button"
            data-testid="studio-mode-pipeline-tab"
            aria-pressed={!isBlueprintsTabActive && studioViewMode === 'pipeline'}
            onClick={() => setStudioViewMode('pipeline')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 md:py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              !isBlueprintsTabActive && studioViewMode === 'pipeline'
                ? 'bg-[#F28C28] text-[#070B0E]'
                : 'bg-transparent text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pipeline ({activeScripts.length + carouselDecks.length})</span>
          </button>
        </div>
      </div>

      {isBlueprintsTabActive ? (
        <ProvenBlueprintsGallery
          onSelectBlueprint={(bp) => setSelectedProvenBlueprint(bp)}
          activeCreatorNiche={
            typeof activeCreatorDnaSummary?.primaryNiche === 'string'
              ? activeCreatorDnaSummary.primaryNiche
              : undefined
          }
        />
      ) : studioViewMode === 'pipeline' ? (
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
      ) : (
      <div className="flex flex-col md:flex-row gap-4 md:gap-5 items-start min-w-0 max-w-full overflow-x-hidden">
        {/* Desktop Left Library Rail (collapsible rail on >= md) */}
        <aside
          aria-label="Saved scripts library"
          data-testid="script-library-sidebar"
          className={
            isEditorFullscreen || isLibraryCollapsed
              ? 'hidden'
              : 'hidden md:block w-full md:w-[224px] xl:w-[232px] shrink-0 space-y-4'
          }
        >
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-left">
                <h2 className="font-display text-lg font-bold text-[#F1F5F6]">
                  Your Script Library
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#2BB3C0]">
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
            {renderLibraryPanelBody(false)}
          </div>
        </aside>

        {/* Mobile Script Library Bottom Sheet (< md) */}
        <MobileSheet
          open={!isDesktopViewport && mobileLibraryOpen}
          onClose={() => setMobileLibraryOpen(false)}
          title="Script Library"
          subtitle={`${activeScripts.length} active · ${favoriteScripts.length} favorites · ${archivedScripts.length} archived`}
          heightMode="tall"
          overlayId="script-studio-library-sheet"
          testId="mobile-script-library-sheet"
        >
          {renderLibraryPanelBody(true)}
        </MobileSheet>
        {/* Main Blueprint Editor (Unified Script Studio V2 across desktop & mobile) */}
        <main
          data-testid="script-studio-main"
          data-fullscreen={isEditorFullscreen ? 'true' : 'false'}
          className={
            isEditorFullscreen
              ? `fixed inset-0 ${LAYER_CLASS.SIDE_DRAWER} w-screen h-[100dvh] overflow-y-auto overscroll-contain bg-[#070B0E] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] px-3 sm:px-8 px-safe`
              : 'flex-1 min-w-0 w-full'
          }
        >
          {isEditorFullscreen && activeScript && (
            <div
              data-testid="script-fullscreen-bar"
              className="sticky top-0 z-20 mb-3 -mx-3 sm:-mx-8 px-3 sm:px-8 py-2 bg-[#090F13]/95 backdrop-blur-md border-b border-[#1E2E37] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#F28C28] shrink-0">
                  Focus Script
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#F1F5F6] truncate">
                  {activeScript.title || 'Untitled Script'}
                </span>
                <span className="hidden sm:inline font-mono text-[11px] text-[#7D939E] tabular-nums shrink-0">
                  · {wordCount} words · ~{estSeconds}s
                </span>
              </div>
              <button
                type="button"
                data-testid="exit-script-fullscreen-btn"
                onClick={() => setIsEditorFullscreen(false)}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          )}
          {!activeScript ? (
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-6 sm:p-12 text-center space-y-4">
              <div className="flex md:hidden justify-start pb-2 border-b border-white/[0.06]">
                <button
                  type="button"
                  data-testid="mobile-scripts-sheet-btn"
                  onClick={() => setMobileLibraryOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs font-semibold text-[#E2EBEE] bg-[#111B21] border border-white/[0.12] rounded-lg cursor-pointer"
                >
                  <PanelLeft className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                  <span>Scripts ({activeScripts.length})</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#8CA0AB]" aria-hidden="true" />
                </button>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F1F5F6]">
                No Script Selected
              </h1>
              <p className="text-sm text-[#A2B3BC] max-w-md mx-auto">
                Start a guided script with your Creator DNA, open a blank 6-beat blueprint, or draft quickly with AI.
              </p>
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5">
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
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Guided Script</span>
                </button>
                <button
                  type="button"
                  data-testid="empty-state-proven-blueprints-btn"
                  onClick={() => setIsBlueprintsTabActive(true)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#FDE68A] bg-[#16130D] hover:bg-[#221C11] border border-[#E89D3C]/50 rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#E89D3C]" aria-hidden="true" />
                  <span>Browse 10 Proven Blueprints</span>
                </button>
                <button
                  type="button"
                  onClick={onCreateBlankScript}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Blank Blueprint</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickGen(true);
                    if (!isDesktopViewport) {
                      setMobileLibraryOpen(true);
                    } else {
                      setIsLibraryCollapsed(false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#F28C28] bg-[#111B21] hover:bg-[#17242C] border border-[#F28C28]/40 rounded-lg cursor-pointer"
                >
                  <Wand2 className="w-4 h-4" aria-hidden="true" />
                  <span>Quick Draft</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              data-testid="desktop-script-workspace"
              className={`space-y-3.5 sm:space-y-4 min-w-0 ${isEditorFullscreen ? 'max-w-6xl mx-auto' : ''}`}
            >
              {/* Mobile Studio Top Action Strip (< md, >= 44px tap targets, zero horizontal overflow) */}
              <div
                data-testid="mobile-script-top-strip"
                className="md:hidden flex items-center justify-between gap-2 min-w-0"
              >
                <button
                  type="button"
                  data-testid="mobile-scripts-sheet-btn"
                  aria-label="Open Scripts Library"
                  onClick={() => setMobileLibraryOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-[#0D1418] border border-white/[0.1] text-xs font-semibold text-[#F1F5F6] active:bg-[#142028] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <PanelLeft className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                  <span>Scripts</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#8CA0AB] shrink-0" aria-hidden="true" />
                </button>

                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    data-testid="mobile-edit-brief-btn"
                    onClick={() =>
                      setStudioBriefModalState({
                        isOpen: true,
                        mode: activeScript.creativeBrief?.mode || 'from_scratch',
                        editingScript: activeScript,
                      })
                    }
                    className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-xl bg-[#10242A] border border-[#2BB3C0]/45 text-xs font-semibold text-[#7DE3ED] active:bg-[#163139] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{activeScript.creativeBrief ? 'Edit Brief' : 'Guided Brief'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="mobile-inspector-sheet-btn"
                    aria-pressed={isInspectorOpen}
                    onClick={() => setIsInspectorOpen(true)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-[#F28C28] text-[#070B0E] text-xs font-semibold active:bg-[#FF9E3D] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <PanelRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Inspector</span>
                  </button>
                </div>
              </div>

              {/* Slim 2-Row Top Header (Responsive across Desktop & Mobile) */}
              <header
                data-testid="desktop-script-slim-header"
                className="rounded-xl border border-white/[0.08] bg-[#0D1418] px-3.5 sm:px-5 py-3 sm:py-3.5 space-y-2.5 min-w-0"
              >
                {/* Row 1: Editable Title + Inline Stage + Word Count/Duration + Subtle Reference Link */}
                <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <label htmlFor="desktop-script-title" className="sr-only">
                      Episode Title
                    </label>
                    <AutoResizeTextarea
                      id="desktop-script-title"
                      data-testid="desktop-script-title-input"
                      rows={1}
                      value={activeScript.title}
                      onChange={(e) => handleFieldChange('title', e.target.value)}
                      placeholder="Episode Title"
                      className="w-full font-display text-lg sm:text-xl xl:text-2xl font-bold leading-tight text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.12] focus:border-[#2BB3C0] focus:outline-none pb-0.5"
                    />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs font-mono tabular-nums text-[#8CA0AB]">
                      {seriesModeEnabled && (
                        <>
                          <span className="text-[#C6D4DB]">
                            Day {activeScript.dayNumber}/{activeScript.seriesTotal}
                          </span>
                          <span aria-hidden="true" className="text-[#2C404C]">
                            ·
                          </span>
                        </>
                      )}
                      <label className="inline-flex items-center gap-1.5">
                        <span className="sr-only">Production stage</span>
                        <select
                          aria-label="Production stage"
                          data-testid="desktop-stage-select"
                          value={getScriptStage(activeScript)}
                          onChange={(e) =>
                            handleFieldChange('productionStage', e.target.value as ProductionStage)
                          }
                          className="min-h-[36px] md:min-h-0 bg-[#090F13] border border-white/[0.1] hover:border-[#2BB3C0]/60 focus:border-[#2BB3C0] rounded px-2 py-1 md:py-0.5 text-xs md:text-[11px] font-mono text-[#7DE3ED] focus:outline-none cursor-pointer"
                        >
                          {PRODUCTION_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span aria-hidden="true" className="text-[#2C404C]">
                        ·
                      </span>
                      <span>
                        {wordCount} words · ~{estSeconds}s
                      </span>
                      <span aria-hidden="true" className="text-[#2C404C]">
                        ·
                      </span>
                      <span
                        className={
                          pacing.status === 'on-target'
                            ? 'text-[#34D399]'
                            : pacing.status === 'long'
                              ? 'text-[#F87171]'
                              : 'text-[#FBBF24]'
                        }
                      >
                        {pacing.label}
                      </span>
                      {formatReferenceBlueprintBadge(activeScript) && (
                        <>
                          <span aria-hidden="true" className="text-[#2C404C]">
                            ·
                          </span>
                          <button
                            type="button"
                            data-testid="desktop-reference-blueprint-link"
                            onClick={() => {
                              setIsInspectorOpen(true);
                              setDesktopInspectorTab('brief');
                            }}
                            className="text-[11px] font-sans text-[#F28C28] hover:text-[#FFB162] hover:underline cursor-pointer"
                          >
                            {formatReferenceBlueprintBadge(activeScript)}
                          </button>
                        </>
                      )}
                      {activeScript.qualityAudit && (
                        <>
                          <span aria-hidden="true" className="text-[#2C404C]">
                            ·
                          </span>
                          <button
                            ref={qualityReceiptAnchorRef}
                            type="button"
                            data-testid="script-quality-audit-pill"
                            aria-expanded={showQualityAuditReceipt}
                            onClick={() => setShowQualityAuditReceipt((prev) => !prev)}
                            className={`inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 rounded border text-[11px] font-sans font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              activeScript.qualityAudit.revised
                                ? 'bg-[#1D160D] border-[#E89D3C]/50 text-[#FDE68A] hover:border-[#E89D3C]'
                                : 'bg-[#0C1D18] border-[#34D399]/40 text-[#6EE7B7] hover:border-[#34D399]/80'
                            }`}
                          >
                            <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>
                              {activeScript.qualityAudit.revised
                                ? `Critic fixed ${activeScript.qualityAudit.fixedViolations.length} ${activeScript.qualityAudit.fixedViolations.length === 1 ? 'mismatch' : 'mismatches'} · ${activeScript.qualityAudit.finalScore}/100`
                                : `Structure Match · ${activeScript.qualityAudit.finalScore}/100`}
                            </span>
                            {showQualityAuditReceipt ? (
                              <ChevronUp className="w-3 h-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                          <AnchoredPopover
                            isOpen={showQualityAuditReceipt}
                            anchorRef={qualityReceiptAnchorRef}
                            onClose={() => setShowQualityAuditReceipt(false)}
                            overlayId="script-quality-audit-popover"
                            preferredAlign="start"
                            className="w-[min(340px,calc(100vw-2rem))] rounded-lg border border-white/[0.12] bg-[#0B1217] p-3.5 shadow-2xl text-xs text-[#E2EBEE] space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#FEF3C7]">
                                Structure Critic Receipt
                              </span>
                              <span className="font-mono text-[11px] text-[#34D399]">
                                {activeScript.qualityAudit.revised
                                  ? `${activeScript.qualityAudit.initialScore} → ${activeScript.qualityAudit.finalScore}/100`
                                  : `${activeScript.qualityAudit.finalScore}/100`}
                              </span>
                            </div>
                            {activeScript.qualityAudit.breakdown && (
                              <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-[#080D11] border border-white/[0.06] rounded-md p-2">
                                <div className="flex justify-between gap-1">
                                  <span className="text-[#8CA0AB]">Beat 1 Hook</span>
                                  <span className="font-mono text-[#F1F5F6]">
                                    {activeScript.qualityAudit.breakdown.beat1HookFidelity}/25
                                  </span>
                                </div>
                                <div className="flex justify-between gap-1">
                                  <span className="text-[#8CA0AB]">Beat Jobs</span>
                                  <span className="font-mono text-[#F1F5F6]">
                                    {activeScript.qualityAudit.breakdown.beatJobAlignment}/25
                                  </span>
                                </div>
                                <div className="flex justify-between gap-1">
                                  <span className="text-[#8CA0AB]">Flow</span>
                                  <span className="font-mono text-[#F1F5F6]">
                                    {activeScript.qualityAudit.breakdown.transitionContinuity}/20
                                  </span>
                                </div>
                                <div className="flex justify-between gap-1">
                                  <span className="text-[#8CA0AB]">Voice</span>
                                  <span className="font-mono text-[#F1F5F6]">
                                    {activeScript.qualityAudit.breakdown.voiceAndAntiCliche}/15
                                  </span>
                                </div>
                                <div className="flex justify-between gap-1 col-span-2 pt-1 border-t border-white/[0.06]">
                                  <span className="text-[#8CA0AB]">Runtime Word Budget</span>
                                  <span className="font-mono text-[#7DE3ED]">
                                    {activeScript.qualityAudit.breakdown.runtimeWordBudget}/15
                                  </span>
                                </div>
                              </div>
                            )}
                            {activeScript.qualityAudit.fixedViolations.length > 0 && (
                              <div className="space-y-1">
                                <div className="font-mono text-[10px] uppercase tracking-wider text-[#E89D3C]">
                                  Repaired Before Delivery
                                </div>
                                <ul className="space-y-1 text-[11px] text-[#CBD5E1]">
                                  {activeScript.qualityAudit.fixedViolations.map((fix, idx) => (
                                    <li key={`critic-fix-${idx}`} className="flex items-start gap-1.5">
                                      <Check className="w-3 h-3 text-[#34D399] shrink-0 mt-0.5" aria-hidden="true" />
                                      <span>{fix}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </AnchoredPopover>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Row 2: Library Toggle + Segmented View Switch + Primary Actions */}
                <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-2 pt-2.5 border-t border-white/[0.06] min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 w-full md:w-auto">
                    {!isEditorFullscreen && (
                      <button
                        type="button"
                        data-testid="studio-toggle-library-btn"
                        aria-pressed={!isLibraryCollapsed}
                        title={isLibraryCollapsed ? 'Show Script Library' : 'Hide Script Library'}
                        onClick={() => setIsLibraryCollapsed((prev) => !prev)}
                        className={`hidden md:inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                          isLibraryCollapsed
                            ? 'text-[#7DE3ED] bg-[#10242A] border-[#2BB3C0]/45 hover:border-[#2BB3C0]'
                            : 'text-[#B3C4CD] bg-[#111B21] hover:bg-[#17242C] border-white/[0.1] hover:border-white/[0.2]'
                        }`}
                      >
                        <PanelLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{isLibraryCollapsed ? 'Library' : 'Hide Library'}</span>
                      </button>
                    )}

                    <div
                      role="tablist"
                      aria-label="Script canvas view"
                      className="grid grid-cols-2 sm:grid-cols-4 w-full md:w-auto md:inline-flex items-center rounded-lg bg-[#090F13] border border-white/[0.08] p-0.5 gap-0.5 shrink-0"
                    >
                      {(
                        [
                          {
                            id: 'spoken',
                            mobileLabel: 'Spoken Script',
                            desktopLabel: 'Spoken Script',
                            title: 'Spoken Script',
                          },
                          {
                            id: 'two_column',
                            mobileLabel: 'Shot Sheet',
                            desktopLabel: 'Shoot Sheet (2-Col)',
                            title: 'Shot Sheet',
                          },
                          {
                            id: 'teleprompter',
                            mobileLabel: 'Teleprompter',
                            desktopLabel: 'Teleprompter',
                            title: 'Clean Read / Teleprompter',
                          },
                          {
                            id: 'rough_cut',
                            mobileLabel: 'Rough Cut',
                            desktopLabel: 'Rough Cut',
                            title: 'Rough Cut & Voice Studio',
                          },
                        ] as const
                      ).map((modeOption) => {
                        const isActive = desktopCanvasMode === modeOption.id;
                        return (
                          <button
                            key={modeOption.id}
                            type="button"
                            role="tab"
                            title={modeOption.title}
                            aria-label={modeOption.title}
                            aria-selected={isActive}
                            data-testid={`desktop-view-tab-${modeOption.id}`}
                            onClick={() => setDesktopCanvasMode(modeOption.id)}
                            className={`min-h-[44px] md:min-h-0 px-2.5 py-2 md:py-1 text-[11.5px] md:text-[11px] rounded-md cursor-pointer whitespace-nowrap truncate ${
                              isActive
                                ? 'bg-[#F28C28] text-[#070B0E] font-semibold'
                                : 'text-[#8CA0AB] hover:text-[#F1F5F6] font-medium'
                            }`}
                          >
                            <span className="md:hidden">{modeOption.mobileLabel}</span>
                            <span className="hidden md:inline">{modeOption.desktopLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      data-testid="studio-toggle-inspector-btn"
                      aria-pressed={isInspectorOpen}
                      title={isInspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
                      onClick={() => setIsInspectorOpen((prev) => !prev)}
                      className={`hidden md:inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isInspectorOpen
                          ? 'text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border-white/[0.12] hover:border-white/[0.22]'
                          : 'text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] border-[#2BB3C0] font-semibold'
                      }`}
                    >
                      <PanelRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{isInspectorOpen ? 'Hide Inspector' : 'Show Inspector'}</span>
                    </button>
                    {activeScript.creativeBrief && (
                      <button
                        type="button"
                        data-testid="desktop-edit-brief-regenerate-btn"
                        title="Edit Brief & Regenerate"
                        aria-label="Edit Brief & Regenerate"
                        onClick={() =>
                          setStudioBriefModalState({
                            isOpen: true,
                            mode: activeScript.creativeBrief!.mode || 'from_scratch',
                            editingScript: activeScript,
                          })
                        }
                        className="hidden md:inline-flex items-center gap-1 h-7 px-2 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/45 hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Edit Brief</span>
                      </button>
                    )}

                    {onOpenStoryboardForScript && (
                      <button
                        type="button"
                        data-testid="desktop-storyboard-btn"
                        title="Open in Storyboard"
                        onClick={() => onOpenStoryboardForScript(activeScript)}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-7 px-2.5 md:px-2 text-xs md:text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#F28C28]/60 rounded-lg md:rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Clapperboard className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#F28C28] shrink-0" aria-hidden="true" />
                        <span>Storyboard</span>
                      </button>
                    )}

                    {/* Export Popover (Portaled + Viewport-Clamped via AnchoredPopover) */}
                    <div className="relative">
                      <button
                        ref={desktopExportMenuBtnRef}
                        type="button"
                        data-testid="studio-export-menu-btn"
                        aria-haspopup="menu"
                        aria-expanded={desktopExportMenuOpen}
                        disabled={Boolean(exportingFormat)}
                        onClick={() => {
                          setAiEnhanceMenuOpen(false);
                          setMoreMenuOpen(false);
                          setDesktopExportMenuOpen((prev) => !prev);
                        }}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#2BB3C0]/60 rounded-lg md:rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {exportingFormat ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>.{exportingFormat}</span>
                          </>
                        ) : exportFeedback ? (
                          <>
                            <Check className="w-3 h-3 text-[#34D399]" />
                            <span>{exportFeedback}</span>
                          </>
                        ) : copiedMarkdown ? (
                          <>
                            <Check className="w-3 h-3 text-[#34D399]" />
                            <span>Copied MD</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3 text-[#2BB3C0]" />
                            <span>Export</span>
                            <ChevronDown
                              className={`w-3 h-3 text-[#8CA0AB] transition-transform ${
                                desktopExportMenuOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </>
                        )}
                      </button>

                      <AnchoredPopover
                        isOpen={desktopExportMenuOpen}
                        anchorRef={desktopExportMenuBtnRef}
                        onClose={() => setDesktopExportMenuOpen(false)}
                        overlayId="studio-export-popover"
                        preferredAlign="end"
                        estimatedWidth={288}
                        estimatedHeight={340}
                        testId="studio-export-menu"
                        ariaLabel="Export and sync options"
                        className="w-72 max-w-[calc(100vw-24px)] bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5"
                      >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDesktopExportMenuOpen(false);
                              void handleCopyMarkdown();
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <Copy className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F1F5F6]">
                                Copy Markdown
                              </div>
                              <div className="text-[11px] text-[#7D939E]">
                                Full script &amp; shot timeline to clipboard
                              </div>
                            </div>
                          </button>

                          <div className="my-1.5 border-t border-white/[0.08]" />
                          <div className="px-2.5 pt-0.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6D828D]">
                            Download Script
                          </div>

                          <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                            {(['txt', 'pdf', 'docx'] as const).map((fmt) => (
                              <button
                                key={fmt}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setDesktopExportMenuOpen(false);
                                  void handleDownloadExport(fmt);
                                }}
                                className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                              >
                                .{fmt}
                              </button>
                            ))}
                          </div>

                          <div className="px-2.5 pt-1 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6D828D]">
                            Timeline &amp; Captions
                          </div>
                          <div
                            className={
                              supportsFcpxmlExport(editingSoftware)
                                ? 'grid grid-cols-3 gap-1 px-1 pb-1'
                                : 'grid grid-cols-2 gap-1 px-1 pb-1'
                            }
                          >
                            {supportsFcpxmlExport(editingSoftware) && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setDesktopExportMenuOpen(false);
                                  void handleDownloadExport('fcpxml');
                                }}
                                className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                              >
                                .fcpxml
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setDesktopExportMenuOpen(false);
                                void handleDownloadExport('edl');
                              }}
                              className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                            >
                              .edl
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setDesktopExportMenuOpen(false);
                                void handleDownloadExport('srt');
                              }}
                              className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                            >
                              .srt
                            </button>
                          </div>

                          <div className="my-1.5 border-t border-white/[0.08]" />
                          <div className="px-2.5 pt-0.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6D828D]">
                            Google Docs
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
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                                <div className="text-xs font-semibold text-[#F1F5F6]">
                                  Sync Google Doc Now
                                </div>
                              </button>
                            )}

                          {activeScript.googleDocId &&
                            activeScript.googleDocSyncMode === 'dedicated' &&
                            onToggleScriptAutoDocSync && (
                              <label className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-[#A2B3BC] cursor-pointer rounded-lg hover:bg-white/[0.04]">
                                <span>Auto-sync edits</span>
                                <input
                                  type="checkbox"
                                  checked={activeScript.autoDocSync !== false}
                                  onChange={(e) =>
                                    onToggleScriptAutoDocSync(activeScript.id, e.target.checked)
                                  }
                                  className="accent-[#F28C28] rounded cursor-pointer"
                                />
                              </label>
                            )}

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDesktopExportMenuOpen(false);
                              onOpenGoogleDocsExport(activeScript.id);
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-4 h-4 text-[#34D399] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F1F5F6]">
                                {activeScript.googleDocId
                                  ? 'Manage Google Doc Link'
                                  : 'Google Doc Sync / Link'}
                              </div>
                              <div className="text-[11px] text-[#7D939E]">
                                Create or append in Google Docs
                              </div>
                            </div>
                          </button>
                      </AnchoredPopover>
                    </div>

                    {/* AI Enhance Popover (Portaled + Viewport-Clamped) */}
                    {(() => {
                      const launchStoriesChip = buildScriptNextMoveChips(activeScript).find(
                        (c) => c.actionKind === 'draft-launch-stories'
                      );
                      return (
                        <div className="relative">
                          <button
                            ref={aiEnhanceMenuBtnRef}
                            type="button"
                            data-testid="studio-ai-enhance-btn"
                            aria-haspopup="menu"
                            aria-expanded={aiEnhanceMenuOpen}
                            onClick={() => {
                              setDesktopExportMenuOpen(false);
                              setMoreMenuOpen(false);
                              setAiEnhanceMenuOpen((prev) => !prev);
                            }}
                            className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-7 px-2.5 md:px-2 text-xs md:text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#2BB3C0]/60 rounded-lg md:rounded-md transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {isPolishingScript ||
                            isRunningRhythmPass ||
                            isRepurposingToCarousel ||
                            isMultiplyingCampaign ? (
                              <Loader2
                                className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-[#2BB3C0]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Sparkles
                                className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#F28C28]"
                                aria-hidden="true"
                              />
                            )}
                            <span>AI Enhance</span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 md:w-3 md:h-3 text-[#8CA0AB] transition-transform ${
                                aiEnhanceMenuOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          <AnchoredPopover
                            isOpen={aiEnhanceMenuOpen}
                            anchorRef={aiEnhanceMenuBtnRef}
                            onClose={() => setAiEnhanceMenuOpen(false)}
                            overlayId="studio-ai-enhance-popover"
                            preferredAlign="end"
                            estimatedWidth={256}
                            estimatedHeight={360}
                            testId="studio-ai-enhance-menu"
                            ariaLabel="AI Enhance script actions"
                            className="w-64 max-w-[calc(100vw-24px)] bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5"
                          >
                              <button
                                type="button"
                                role="menuitem"
                                disabled={isPolishingScript}
                                onClick={() => {
                                  setAiEnhanceMenuOpen(false);
                                  void handleRunDirectorPolish();
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Wand2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#F1F5F6]">
                                    {isPolishingScript ? 'Polishing Script...' : 'Director Polish'}
                                  </div>
                                  <div className="text-[11px] text-[#7D939E]">
                                    2nd-pass hook &amp; cadence quality gate
                                  </div>
                                </div>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                disabled={isRunningRhythmPass}
                                onClick={() => {
                                  setAiEnhanceMenuOpen(false);
                                  void handleRunRhythmAndLiveness();
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Activity className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#F1F5F6]">
                                    {isRunningRhythmPass
                                      ? 'Adding Rhythm...'
                                      : 'Add Rhythm & Liveness'}
                                  </div>
                                  <div className="text-[11px] text-[#7D939E]">
                                    Natural spoken cadence &amp; punch-in sync
                                  </div>
                                </div>
                              </button>

                              {preRhythmSnapshot && preRhythmSnapshot.id === activeScript.id && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAiEnhanceMenuOpen(false);
                                    handleUndoRhythmPass();
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                                >
                                  <Undo2 className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                                  <div className="text-xs font-semibold text-[#FDE68A]">
                                    Undo Rhythm Pass
                                  </div>
                                </button>
                              )}

                              {onReviseScript && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAiEnhanceMenuOpen(false);
                                    setShowRedoPanel((prev) => !prev);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5 text-[#A2B3BC] shrink-0" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[#F1F5F6]">
                                      Redo / Adjust
                                    </div>
                                    <div className="text-[11px] text-[#7D939E]">
                                      Change angle, length, or script style
                                    </div>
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
                                    setAiEnhanceMenuOpen(false);
                                    void onRepurposeToCarousel(activeScript);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Columns3 className="w-3.5 h-3.5 text-[#7DE3ED] shrink-0" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[#F1F5F6]">
                                      {isRepurposingToCarousel
                                        ? 'Building Carousel...'
                                        : 'Turn Into Carousel'}
                                    </div>
                                    <div className="text-[11px] text-[#7D939E]">
                                      Open {defaultCarouselSlideCount}-slide deck in Carousels
                                    </div>
                                  </div>
                                </button>
                              )}

                              {launchStoriesChip && onTriggerScriptNextMoveChip && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setAiEnhanceMenuOpen(false);
                                    onTriggerScriptNextMoveChip(launchStoriesChip, activeScript);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                                >
                                  <Layers className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[#F1F5F6]">
                                      Draft 3 Launch Stories
                                    </div>
                                    <div className="text-[11px] text-[#7D939E]">
                                      Teaser Story frames + sticker prompts
                                    </div>
                                  </div>
                                </button>
                              )}

                              <button
                                type="button"
                                role="menuitem"
                                disabled={isMultiplyingCampaign}
                                onClick={() => {
                                  setAiEnhanceMenuOpen(false);
                                  void handleMultiplyCampaign();
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#F1F5F6]">
                                    {isMultiplyingCampaign ? 'Multiplying...' : 'Multiply Campaign'}
                                  </div>
                                  <div className="text-[11px] text-[#7D939E]">
                                    Trial hooks + carousel + story pack
                                  </div>
                                </div>
                              </button>
                          </AnchoredPopover>
                        </div>
                      );
                    })()}

                    {/* Overflow Utilities Menu (⋯) — Portaled + Viewport-Clamped */}
                    {(() => {
                      const isFavorited = isScriptFavorite(activeScript);
                      const isArchived = isScriptArchived(activeScript);
                      const stageNow = getScriptStage(activeScript);
                      const isInPipeline =
                        stageNow !== 'idea' || Boolean(addedToPipelineMap[activeScript.id]);
                      return (
                        <div className="relative">
                          <button
                            ref={moreMenuBtnRef}
                            type="button"
                            data-testid="studio-more-menu-btn"
                            aria-haspopup="menu"
                            aria-expanded={moreMenuOpen}
                            aria-label="More script actions"
                            title="More actions"
                            onClick={() => {
                              setAiEnhanceMenuOpen(false);
                              setDesktopExportMenuOpen(false);
                              setMoreMenuOpen((prev) => !prev);
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-white/[0.2] rounded-lg md:rounded-md transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                          </button>

                          <AnchoredPopover
                            isOpen={moreMenuOpen}
                            anchorRef={moreMenuBtnRef}
                            onClose={() => setMoreMenuOpen(false)}
                            overlayId="studio-more-popover"
                            preferredAlign="end"
                            estimatedWidth={224}
                            estimatedHeight={380}
                            testId="studio-more-menu"
                            ariaLabel="Additional script utilities"
                            className="w-56 max-w-[calc(100vw-24px)] bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 space-y-0.5"
                          >
                              {onStartFilmingMode && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="desktop-filming-mode-btn"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    onStartFilmingMode(activeScript.id);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#7DE3ED] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                                >
                                  <Video className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                  <span>Filming Mode</span>
                                </button>
                              )}

                              {onAddToPipeline && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="desktop-add-to-pipeline-btn"
                                  onClick={() => {
                                    setMoreMenuOpen(false);
                                    setAddedToPipelineMap((prev) => ({
                                      ...prev,
                                      [activeScript.id]: true,
                                    }));
                                    onAddToPipeline(activeScript);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                                >
                                  <Clapperboard className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                  <span>
                                    {isInPipeline
                                      ? `In Pipeline · ${getStageMeta(stageNow).shortLabel}`
                                      : 'Add to Pipeline'}
                                  </span>
                                </button>
                              )}

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setDesktopCanvasMode('teleprompter');
                                  setShowRehearsal((prev) => !prev);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                <span>
                                  {showRehearsal ? 'Hide Read-Through Timer' : 'Read-Through Timer'}
                                </span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setIsEditorFullscreen((prev) => !prev);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                {isEditorFullscreen ? (
                                  <Minimize2 className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                ) : (
                                  <Maximize2 className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                )}
                                <span>
                                  {isEditorFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}
                                </span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                data-testid="studio-copy-share-link-btn"
                                onClick={() => {
                                  try {
                                    const shareUrl = new URL(window.location.href);
                                    shareUrl.searchParams.set('tab', 'studio');
                                    shareUrl.searchParams.set('script', activeScript.id);
                                    void navigator.clipboard.writeText(shareUrl.toString());
                                    setCopiedShareLink(true);
                                    window.setTimeout(() => setCopiedShareLink(false), 1800);
                                  } catch {
                                    // ignore clipboard restrictions
                                  }
                                  setMoreMenuOpen(false);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                {copiedShareLink ? (
                                  <Check className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                                ) : (
                                  <Link2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                )}
                                <span>
                                  {copiedShareLink ? 'Share Link Copied' : 'Copy Share Link'}
                                </span>
                              </button>

                              {activeScript.googleDocUrl && (
                                <a
                                  href={activeScript.googleDocUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  role="menuitem"
                                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#34D399] rounded-lg hover:bg-white/[0.06]"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                  <span>Open Linked Google Doc</span>
                                </a>
                              )}

                              <div className="px-1 py-1">
                                <LinkToAgentButton
                                  testId="script-studio-link-agent-btn-desktop"
                                  className="w-full justify-start min-h-[34px]"
                                  asset={{
                                    id: activeScript.id,
                                    type: 'script',
                                    title: activeScript.title || 'Untitled Script',
                                    subtitle: `${activeScript.format || activeScript.productionFormat || 'talking_head'} · ${activeScript.timeline?.length || 0} beats`,
                                    payload: {
                                      format:
                                        activeScript.format || activeScript.productionFormat,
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
                                  setMoreMenuOpen(false);
                                  handleFavoriteAction(activeScript, !isFavorited);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isFavorited
                                      ? 'text-[#FBBF24] fill-[#FBBF24]'
                                      : 'text-[#8CA0AB]'
                                  }`}
                                />
                                <span>{isFavorited ? 'Remove Favorite' : 'Favorite Script'}</span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  handleArchiveAction(activeScript, !isArchived);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                {isArchived ? (
                                  <ArchiveRestore className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                ) : (
                                  <Archive className="w-3.5 h-3.5 text-[#8CA0AB] shrink-0" />
                                )}
                                <span>
                                  {isArchived ? 'Restore from Archive' : 'Archive Script'}
                                </span>
                              </button>
                          </AnchoredPopover>
                        </div>
                      );
                    })()}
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
                      ? `Moved "${archiveNotice.title}" to your Archive Library.`
                      : `Restored "${archiveNotice.title}" to Active Scripts.`}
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
                      Undo
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss archive notice"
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
                    This script is in your Archive Library.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleArchiveAction(activeScript, false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                    Restore to Active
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Retry cleanly
                  </button>
                </div>
              )}

              {polishReviewReport && polishReviewReport.scriptId === activeScript.id && (
                <section
                  data-testid="director-polish-review-panel"
                  aria-label="Director Polish review"
                  className="bg-[#091318] border border-[#2BB3C0]/50 rounded-lg p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Wand2 className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                        <span className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">
                          Director Quality Gate · 2nd-Pass Polish Applied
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
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#F28C28] rounded-md cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                          Undo
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="director-polish-accept-btn"
                        onClick={handleAcceptDirectorPolish}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#6EE7B7] rounded-md cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Accept All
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
                    aria-label="Dismiss rhythm pass error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {rhythmReviewReport && rhythmReviewReport.scriptId === activeScript.id && (
                <section
                  data-testid="rhythm-liveness-review-panel"
                  aria-label="Rhythm & Liveness pass summary"
                  className={`bg-[#15120B] border rounded-lg p-3.5 space-y-2 ${
                    rhythmReviewReport.isFlashActive
                      ? 'border-[#F28C28] ring-1 ring-[#F28C28]/45'
                      : 'border-[#F28C28]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-semibold text-[#F1F5F6]">
                        Rhythm &amp; Liveness Applied ({rhythmReviewReport.totalInjected} beats)
                      </div>
                      <p className="text-xs text-[#D7E2E7]">{rhythmReviewReport.summary}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {preRhythmSnapshot && (
                        <button
                          type="button"
                          data-testid="rhythm-liveness-undo-btn"
                          onClick={handleUndoRhythmPass}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#FDE68A] bg-[#1C160C] border border-[#F28C28]/50 rounded-md cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                          Undo Rhythm Pass
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="rhythm-liveness-keep-btn"
                        onClick={handleDismissRhythmReview}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] rounded-md cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Keep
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
                  <span>Script revised with your adjustments.</span>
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
                      Undo Redo
                    </button>
                    <button
                      type="button"
                      onClick={() => setUndoRedoSnapshot(null)}
                      aria-label="Dismiss undo notice"
                      className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {showRedoPanel && onReviseScript && (
                <section
                  aria-label="Redo and adjust script"
                  data-testid="redo-script-panel"
                  className="bg-[#090F13] border border-[#F28C28]/45 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                        Redo / Adjust Script
                      </div>
                      <p className="text-xs text-[#8CA0AB] mt-0.5">
                        Tell AI what to change or pick a new length—we&apos;ll rebuild the beats, hooks, and caption.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRedoPanel(false)}
                      aria-label="Close redo script panel"
                      className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SCRIPT_REDO_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setRedoInstruction((prev) =>
                            prev.trim() ? `${prev.trim()} ${preset.instruction}` : preset.instruction
                          )
                        }
                        className="px-2.5 py-1 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0] rounded-md cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={redoInstruction}
                    onChange={(e) => setRedoInstruction(e.target.value)}
                    placeholder="What should change?"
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {isRevisingScript ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{isRevisingScript ? 'Redoing...' : 'Redo This Script'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => void handleRunScriptRedo('copy')}
                      className="px-3 py-1.5 text-xs font-medium text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/45 rounded-md cursor-pointer disabled:opacity-50"
                    >
                      Save as New Copy
                    </button>
                  </div>
                </section>
              )}

              {/* Responsive 2-Pane Split: Flexible Center Writing Canvas + Collapsible 396px-416px Inspector (Inline on xl+, Slide-Over Drawer on < xl) */}
              <div className="flex items-start gap-5 min-w-0">
                <div className="flex-1 min-w-0">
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
                    onFocusBeatIndex={handleFocusBeatIndex}
                    visualKit={visualKit}
                    onUpdateScript={onUpdateScript}
                  />
                </div>

                {/* Desktop xl+: Inline Right Inspector Pane */}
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

                {/* Tablet (768px–1279px): Slide-Over Drawer */}
                {isInspectorOpen && isDesktopViewport && !isXlViewport && (
                  <OverlayPortal>
                    <div
                      data-testid="desktop-inspector-drawer-backdrop"
                      className={`fixed inset-0 bg-[#04070A]/75 backdrop-blur-[2px] flex justify-end ${LAYER_CLASS.SIDE_DRAWER}`}
                      onClick={(event) => {
                        if (event.target === event.currentTarget) {
                          setIsInspectorOpen(false);
                        }
                      }}
                    >
                      <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Script Inspector"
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

                {/* Mobile (< 768px): Exact 5-Tab Inspector inside Wave 1 Swipe-Down MobileSheet (85dvh, keyboard-safe) */}
                <MobileSheet
                  open={isInspectorOpen && !isDesktopViewport}
                  onClose={() => setIsInspectorOpen(false)}
                  title="Script Inspector"
                  subtitle={activeScript.title || 'Untitled Script'}
                  heightMode="auto"
                  overlayId="script-studio-inspector-sheet"
                  testId="mobile-script-inspector-sheet"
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
                    embeddedInSheet
                  />
                </MobileSheet>
              </div>
            </div>
          )}
        </main>
      </div>
      )}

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
          aria-label="Campaign Multiplier"
          data-testid="campaign-multiplier-modal"
          className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080B]/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6`}
        >
          <div className="w-full max-w-4xl max-h-[90dvh] bg-[#0D1418] border border-[#24353F] rounded-xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-[#1A2830] flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                  One-Shoot Campaign Multiplier
                </span>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#F1F5F6]">
                  {activeScript?.title || 'Reel Campaign'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close campaign multiplier"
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
                    Generating 7-Slide Carousel + 3 Trial Hooks + 3 Story Teasers...
                  </span>
                </div>
              ) : multiplierError ? (
                <div className="p-4 rounded-lg bg-[#261215] border border-[#EF4444]/40 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
                  <span>{multiplierError}</span>
                  <button
                    type="button"
                    onClick={() => void handleMultiplyCampaign()}
                    className="px-3 py-1.5 bg-[#F28C28] text-[#070B0E] font-semibold rounded cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : multiplierResult ? (
                <>
                  {/* 3 Trial Reel A/B Hooks */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-[#F28C28]">
                      3 Trial Reel A/B Hooks
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {multiplierResult.trialHooks.map((hook, idx) => (
                        <div
                          key={idx}
                          className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-3.5 space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <span className="inline-block px-2 py-0.5 text-[10px] font-mono font-semibold text-[#F28C28] bg-[#1D150B] border border-[#F28C28]/40 rounded">
                              {hook.angle}
                            </span>
                            <p className="text-xs font-semibold text-[#F1F5F6] leading-snug">
                              &ldquo;{hook.spokenHook}&rdquo;
                            </p>
                            <p className="text-[11px] text-[#2BB3C0]">Visual: {hook.visualOpener}</p>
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
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy Hook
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
                        3 Instagram Story Teasers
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
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1A2430] hover:bg-[#233142] border border-[#E89D3C]/50 text-[11px] font-semibold text-[#F5D29A] cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3 text-[#E89D3C]" />
                          <span>Design Visual</span>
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
                              Sticker: {story.interactiveSticker}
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
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy Story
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
                          7-Slide Companion Carousel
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
                          <span>Load 7-Slide Carousel in Photo Designer</span>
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
                          <div className="text-[10px] font-mono text-[#F28C28]">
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
        title="Delete Script Draft?"
        description={
          pendingDeleteScript
            ? `Are you sure you want to permanently remove "${
                seriesModeEnabled
                  ? `Day ${pendingDeleteScript.dayNumber}: ${pendingDeleteScript.title}`
                  : pendingDeleteScript.title
              }" from your local library?`
            : ''
        }
        confirmLabel="Delete Script"
        destructive
        onCancel={() => setPendingDeleteScript(null)}
        onConfirm={() => {
          if (pendingDeleteScript) {
            onDeleteScript(pendingDeleteScript.id);
          }
          setPendingDeleteScript(null);
        }}
      />
      <BlueprintInteractiveModal
        blueprint={selectedProvenBlueprint}
        profileId={activeProfileId || 'default'}
        creatorDna={activeCreatorDnaSummary}
        onClose={() => setSelectedProvenBlueprint(null)}
        onAdaptBlueprint={(blueprint, dnaPreview: BlueprintDnaPreviewResponse | null) => {
          const preHydratedBrief = buildInitialBriefFromProvenBlueprint({
            blueprint,
            dnaPreview,
          });
          setSelectedProvenBlueprint(null);
          setStudioBriefModalState({
            isOpen: true,
            mode: 'from_scratch',
            editingScript: null,
            initialBrief: preHydratedBrief,
          });
        }}
      />

      <ScriptBriefInterviewModal
        isOpen={Boolean(studioBriefModalState?.isOpen)}
        mode={studioBriefModalState?.mode || 'from_scratch'}
        profileId={activeProfileId || 'default'}
        creatorDna={activeCreatorDnaSummary}
        referenceReel={
          studioBriefModalState?.editingScript?.creativeBrief?.referenceReel || null
        }
        initialBrief={
          studioBriefModalState?.initialBrief ??
          studioBriefModalState?.editingScript?.creativeBrief ??
          null
        }
        onClose={() => setStudioBriefModalState(null)}
        onScriptGenerated={(rawScript) => {
          setIsBlueprintsTabActive(false);
          if (onSaveBriefScript) {
            onSaveBriefScript(rawScript, studioBriefModalState?.editingScript || null);
          }
        }}
      />
    </div>
  );
};
