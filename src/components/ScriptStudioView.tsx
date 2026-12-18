import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import { LinkToAgentButton } from './LinkToAgentButton';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { ObsidianSelect } from './ObsidianSelect';
import { ScriptBriefInterviewModal } from './ScriptBriefInterviewModal';
import { ScriptAiPlaybookModal, type PlaybookTab } from './ScriptAiPlaybookModal';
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
  Bookmark,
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
import { ScriptStudioAdaptiveEditor } from './ScriptStudioAdaptiveEditor';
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
}) => {
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [studioBriefModalState, setStudioBriefModalState] = useState<{
    isOpen: boolean;
    mode: ScriptBriefMode;
    editingScript: ScriptBlueprint | null;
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
          `✦ AI Playbook learned ${newRulesCount} new preference${newRulesCount === 1 ? '' : 's'} from your edit`,
          'rules'
        );
      } else if (promotedExemplar) {
        showPlaybookToast('✦ AI Playbook saved this clean script as a Golden Exemplar', 'exemplars');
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
  // Collapsible script library on mobile/tablet so editor sits above the fold on iPhone
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const showLibraryBody = mobileScreen === 'overview' || mobileLibraryOpen;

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
    if (!exportMenuOpen && !aiEnhanceMenuOpen && !desktopExportMenuOpen && !moreMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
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
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
        setAiEnhanceMenuOpen(false);
        setDesktopExportMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen, aiEnhanceMenuOpen, desktopExportMenuOpen, moreMenuOpen]);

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

  const handleFocusPaceBeat = (beatId: string) => {
    setFocusedPaceBeatId(beatId);
    if (isDesktopViewport && desktopCanvasMode === 'teleprompter') {
      setDesktopCanvasMode('spoken');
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
    const updatedScript: ScriptBlueprint = {
      ...activeScript,
      [field]: value,
      ...extraFields,
      updatedAt: new Date().toISOString(),
    };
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
    const updatedScript: ScriptBlueprint = {
      ...activeScript,
      timeline: nextTimeline,
      ...syncScriptSpokenFieldsFromTimeline(nextTimeline),
      updatedAt: new Date().toISOString(),
    };
    onUpdateScript(updatedScript);
    scheduleSilentEditLearning(updatedScript);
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

  return (
    <div className="max-w-[1520px] mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
      <div className={mobileScreen === 'editor' && studioViewMode === 'editor' ? 'hidden' : 'block md:hidden'}>
        <ProductionCalendarDashboard
          scripts={scripts}
          activeScriptId={activeScript?.id ?? activeScriptId}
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

      {/* Studio Mode Switcher: Blueprint Editor vs Visual Pipeline Board */}
      <div
        className={`${
          mobileScreen === 'editor' && studioViewMode === 'editor' ? 'hidden md:flex' : 'flex'
        } flex-wrap items-center justify-between gap-3`}
      >
        <div
          className="inline-flex bg-[#0D1418] border border-[#1C2A32] rounded-md p-1 gap-1"
          role="group"
          aria-label="Script Studio view mode"
        >
          <button
            type="button"
            aria-pressed={studioViewMode === 'editor'}
            onClick={() => setStudioViewMode('editor')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
              studioViewMode === 'editor'
                ? 'bg-[#F28C28] text-[#070B0E]'
                : 'bg-transparent text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Blueprint Editor
          </button>
          <button
            type="button"
            aria-pressed={studioViewMode === 'pipeline'}
            onClick={() => setStudioViewMode('pipeline')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
              studioViewMode === 'pipeline'
                ? 'bg-[#F28C28] text-[#070B0E]'
                : 'bg-transparent text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
            Pipeline Board ({activeScripts.length + carouselDecks.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="studio-playbook-btn"
            onClick={() => {
              setPlaybookInitialTab('rules');
              setIsPlaybookOpen(true);
              void refreshPlaybook();
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 py-1.5 text-xs font-semibold text-[#F8C27A] bg-[#16140F] hover:bg-[#221D13] border border-[#E89D3C]/45 hover:border-[#E89D3C] rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" aria-hidden="true" />
            <span>Playbook ({playbookBadgeCount})</span>
          </button>

          {activeScript && onStartFilmingMode && studioViewMode === 'editor' && !isDesktopViewport && (
            <span className="hidden md:inline text-xs font-mono text-[#7D939E]">
              Stage: <strong className="text-[#2BB3C0]">{getStageMeta(getScriptStage(activeScript)).label}</strong>
              {isScriptArchived(activeScript) ? ' · Archived' : ' · Tap Filming Mode on shoot day'}
            </span>
          )}
        </div>
      </div>

      {/* Mobile Overview Quick Resume Card (< md when on Studio overview) */}
      {mobileScreen === 'overview' && studioViewMode === 'editor' && activeScript && (
        <section
          data-testid="mobile-studio-resume-card"
          className="md:hidden bg-[#0D1418] border border-[#F28C28]/45 rounded-lg p-4 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
              Active Script Draft
            </div>
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#F1F5F6] mt-0.5">
              {isScriptFavorite(activeScript) && (
                <Star className="w-3.5 h-3.5 text-[#FBBF24] fill-[#FBBF24] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{activeScript.title || 'Untitled Script'}</span>
            </div>
            <div className="text-xs font-mono text-[#8CA0AB] mt-0.5">
              {wordCount} words · {getStageMeta(getScriptStage(activeScript)).label}
            </div>
          </div>
          <button
            type="button"
            data-testid="mobile-open-active-script-btn"
            onClick={() => onChangeMobileScreen?.('editor')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md shrink-0 cursor-pointer"
          >
            <span>Open Script</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

      {studioViewMode === 'pipeline' ? (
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
      <div
        className={
          isDesktopViewport
            ? 'flex flex-col md:flex-row gap-5 items-start min-w-0 max-w-full overflow-x-hidden'
            : 'grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-6 items-start min-w-0 max-w-full overflow-x-hidden'
        }
      >
        {/* Left Library Rail (Full overview on < md when mobileScreen='overview', collapsible rail on >= md) */}
        <aside
          aria-label="Saved scripts library"
          data-testid="script-library-sidebar"
          className={
            isDesktopViewport
              ? isEditorFullscreen || isLibraryCollapsed
                ? 'hidden'
                : 'w-full md:w-[224px] xl:w-[232px] shrink-0 space-y-4'
              : `md:col-span-4 lg:col-span-3 space-y-4 ${
                  mobileScreen === 'editor' ? 'hidden md:block' : 'block'
                }`
          }
        >
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMobileLibraryOpen((prev) => !prev)}
                aria-expanded={showLibraryBody}
                className="flex items-center gap-2 text-left md:pointer-events-none cursor-pointer"
              >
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
                {mobileScreen !== 'overview' && (
                  <span className="md:hidden text-[#8CA0AB]">
                    {showLibraryBody ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </span>
                )}
              </button>
              <div className="flex items-center gap-1.5 md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    onCreateBlankScript();
                    onChangeMobileScreen?.('editor');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Blank
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileLibraryOpen(true);
                    setShowQuickGen((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] rounded-md cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  AI
                </button>
              </div>
            </div>

            <div className="hidden md:flex flex-col gap-2">
              <button
                type="button"
                data-testid="desktop-guided-script-btn"
                onClick={() =>
                  setStudioBriefModalState({
                    isOpen: true,
                    mode: 'from_scratch',
                    editingScript: null,
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Guided Script</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onCreateBlankScript}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Blank
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickGen((prev) => !prev)}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-[#F28C28] bg-[#111B21] hover:bg-[#17242C] border border-[#F28C28]/40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Quick Draft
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
                  <label htmlFor="quick-topic" className="block text-xs font-medium text-[#A2B3BC] mb-1">
                    Episode Topic
                  </label>
                  <input
                    id="quick-topic"
                    type="text"
                    value={quickTopic}
                    onChange={(e) => setQuickTopic(e.target.value)}
                    placeholder="e.g., 3 mistakes killing retention in the first 3 seconds"
                    className="w-full px-2.5 py-1.5 min-h-[38px] sm:min-h-0 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div>
                  <label htmlFor="quick-notes" className="block text-xs font-medium text-[#A2B3BC] mb-1">
                    Your Specific Angle / Settings
                  </label>
                  <textarea
                    id="quick-notes"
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
                      <label htmlFor="quick-day" className="block text-xs font-medium text-[#A2B3BC] mb-1">
                        Day Number
                      </label>
                      <input
                        id="quick-day"
                        type="number"
                        min={1}
                        max={365}
                        value={quickDay}
                        onChange={(e) => setQuickDay(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-2.5 py-1.5 min-h-[38px] sm:min-h-0 text-base sm:text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="quick-length" className="block text-xs font-medium text-[#A2B3BC] mb-1">
                      Target Length
                    </label>
                    <ObsidianSelect
                      id="quick-length"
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
                    <label htmlFor="quick-style" className="block text-xs font-medium text-[#A2B3BC] mb-1">
                      Script Style
                    </label>
                    <ObsidianSelect
                      id="quick-style"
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
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingQuick && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isGeneratingQuick ? 'Generating...' : 'Generate Full Blueprint'}
                </button>
              </form>
            )}

            {/* Active vs Favorites vs Archive Library Switcher + Search */}
            <div className={`${showLibraryBody ? 'space-y-2' : 'hidden md:block space-y-2'} pt-2 border-t border-[#1A2830]`}>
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
                  className={`px-1 py-1.5 text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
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
                  className={`inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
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
                  className={`inline-flex items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] font-semibold rounded transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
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
                  className="w-full pl-8 pr-2.5 py-1.5 min-h-[38px] sm:min-h-0 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>

            {/* Pipeline Stage Filter Row */}
            <div
              className={`${showLibraryBody ? 'flex' : 'hidden md:flex'} flex-wrap gap-1`}
              role="group"
              aria-label="Filter scripts by production stage"
            >
              <button
                type="button"
                onClick={() => setStageFilter('all')}
                className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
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
                  className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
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
              className={`${
                showLibraryBody ? 'block' : 'hidden md:block'
              } divide-y divide-[#1A2830] border-t border-[#1A2830] -mx-4 px-4 ${
                mobileScreen === 'overview' ? 'max-h-[65dvh]' : 'max-h-[50dvh]'
              } md:max-h-[56dvh] overflow-y-auto`}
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
                      className={`py-3 flex items-start justify-between gap-1.5 ${
                        isSelected ? 'bg-[#121E25] -mx-4 px-4' : ''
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
                        className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F28C28]"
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
                            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                              favorited
                                ? 'text-[#FBBF24] hover:text-[#FCD34D]'
                                : 'text-[#6D828D] hover:text-[#FBBF24]'
                            }`}
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${favorited ? 'fill-[#FBBF24]' : ''}`}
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
                          className="p-1.5 text-[#6D828D] hover:text-[#2BB3C0] rounded-md transition-colors cursor-pointer"
                        >
                          {archived ? (
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete script ${item.title}`}
                          onClick={() => setPendingDeleteScript(item)}
                          className="p-1.5 text-[#6D828D] hover:text-[#F87171] rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* Main Blueprint Editor */}
        <main
          data-testid="script-studio-main"
          data-fullscreen={isEditorFullscreen ? 'true' : 'false'}
          className={
            isEditorFullscreen
              ? 'fixed inset-0 z-[70] w-screen h-[100dvh] overflow-y-auto overscroll-contain bg-[#070B0E] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] px-3 sm:px-8 px-safe'
              : isDesktopViewport
                ? 'flex-1 min-w-0 w-full'
                : `md:col-span-8 lg:col-span-9 min-w-0 ${mobileScreen === 'overview' ? 'hidden md:block' : 'block'}`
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
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer shrink-0"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          )}
          {!activeScript ? (
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-12 text-center space-y-4">
              <h1 className="font-display text-3xl font-bold text-[#F1F5F6]">
                No Script Selected
              </h1>
              <p className="text-sm text-[#A2B3BC] max-w-md mx-auto">
                Start a blank 6-beat blueprint, clone an episode from the Reference Vault, or brainstorm an original pitch with AI.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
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
                  className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Guided Script</span>
                </button>
                <button
                  type="button"
                  onClick={onCreateBlankScript}
                  className="px-4 py-2 text-sm font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
                >
                  Create Blank Blueprint
                </button>
              </div>
            </div>
          ) : isDesktopViewport ? (
            <div
              data-testid="desktop-script-workspace"
              className={`space-y-4 ${isEditorFullscreen ? 'max-w-6xl mx-auto' : ''}`}
            >
              {/* Slim 2-Row Top Header */}
              <header
                data-testid="desktop-script-slim-header"
                className="rounded-xl border border-white/[0.08] bg-[#0D1418] px-5 py-3.5 space-y-2.5"
              >
                {/* Row 1: Editable Title + Inline Stage + Word Count/Duration + Subtle Reference Link */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex-1 min-w-[260px] space-y-1">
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
                      className="w-full font-display text-xl xl:text-2xl font-bold leading-tight text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.12] focus:border-[#2BB3C0] focus:outline-none pb-0.5"
                    />
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-[#8CA0AB]">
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
                          className="bg-[#090F13] border border-white/[0.1] hover:border-[#2BB3C0]/60 focus:border-[#2BB3C0] rounded px-2 py-0.5 text-[11px] font-mono text-[#7DE3ED] focus:outline-none cursor-pointer"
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
                    </div>
                  </div>
                </div>

                {/* Row 2: Library Toggle + Segmented View Switch + Primary Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06] min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {!isEditorFullscreen && (
                      <button
                        type="button"
                        data-testid="studio-toggle-library-btn"
                        aria-pressed={!isLibraryCollapsed}
                        title={isLibraryCollapsed ? 'Show Script Library' : 'Hide Script Library'}
                        onClick={() => setIsLibraryCollapsed((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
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
                      aria-label="Desktop script canvas view"
                      className="inline-flex items-center rounded-lg bg-[#090F13] border border-white/[0.08] p-0.5 gap-0.5 shrink-0"
                    >
                      {(
                        [
                          {
                            id: 'spoken',
                            label: 'Spoken Script',
                            title: 'Spoken Script',
                          },
                          {
                            id: 'two_column',
                            label: 'Shoot Sheet (2-Col)',
                            title: 'Shoot Sheet (2-Col)',
                          },
                          {
                            id: 'teleprompter',
                            label: 'Teleprompter',
                            title: 'Clean Read / Teleprompter',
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
                            className={`px-2 py-1 text-[11px] rounded-md cursor-pointer whitespace-nowrap ${
                              isActive
                                ? 'bg-[#F28C28] text-[#070B0E] font-semibold'
                                : 'text-[#8CA0AB] hover:text-[#F1F5F6] font-medium'
                            }`}
                          >
                            {modeOption.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      data-testid="desktop-playbook-btn"
                      title="Open AI Playbook — Learned Rules & Golden Exemplars"
                      onClick={() => {
                        setPlaybookInitialTab('rules');
                        setIsPlaybookOpen(true);
                        void refreshPlaybook();
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-semibold text-[#F8C27A] bg-[#16140F] hover:bg-[#221D13] border border-[#E89D3C]/45 hover:border-[#E89D3C] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-[#E89D3C] shrink-0" aria-hidden="true" />
                      <span>Playbook ({playbookBadgeCount})</span>
                    </button>
                    <button
                      type="button"
                      data-testid="desktop-pin-golden-btn"
                      disabled={isPinningGolden}
                      aria-pressed={isActiveScriptGolden}
                      title={
                        isActiveScriptGolden
                          ? 'Pinned as Golden Example in your AI Playbook'
                          : 'Pin this script as a Golden Example so AI matches its cadence'
                      }
                      onClick={() => void handleTogglePinGoldenExemplar(activeScript)}
                      className={`inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        isActiveScriptGolden
                          ? 'bg-[#E89D3C]/20 text-[#F8C27A] border-[#E89D3C]/60'
                          : 'text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border-white/[0.1] hover:border-[#E89D3C]/60'
                      }`}
                    >
                      <Bookmark
                        className={`w-3 h-3 shrink-0 ${
                          isActiveScriptGolden ? 'text-[#E89D3C] fill-[#E89D3C]' : 'text-[#E89D3C]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{isActiveScriptGolden ? 'Golden Example' : 'Pin Golden'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="studio-toggle-inspector-btn"
                      aria-pressed={isInspectorOpen}
                      title={isInspectorOpen ? 'Hide Inspector' : 'Show Inspector'}
                      onClick={() => setIsInspectorOpen((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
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
                        className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/45 hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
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
                        className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#F28C28]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Clapperboard className="w-3 h-3 text-[#F28C28] shrink-0" aria-hidden="true" />
                        <span>Storyboard</span>
                      </button>
                    )}

                    {/* Export Popover */}
                    <div ref={desktopExportMenuRef} className="relative">
                      <button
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
                        className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#2BB3C0]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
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

                      {desktopExportMenuOpen && (
                        <div
                          role="menu"
                          data-testid="studio-export-menu"
                          aria-label="Export and sync options"
                          className={`absolute right-0 mt-2 w-72 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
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
                        </div>
                      )}
                    </div>

                    {/* AI Enhance Popover */}
                    {(() => {
                      const launchStoriesChip = buildScriptNextMoveChips(activeScript).find(
                        (c) => c.actionKind === 'draft-launch-stories'
                      );
                      return (
                        <div ref={aiEnhanceMenuRef} className="relative">
                          <button
                            type="button"
                            data-testid="studio-ai-enhance-btn"
                            aria-haspopup="menu"
                            aria-expanded={aiEnhanceMenuOpen}
                            onClick={() => {
                              setDesktopExportMenuOpen(false);
                              setMoreMenuOpen(false);
                              setAiEnhanceMenuOpen((prev) => !prev);
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#2BB3C0]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {isPolishingScript ||
                            isRunningRhythmPass ||
                            isRepurposingToCarousel ||
                            isMultiplyingCampaign ? (
                              <Loader2
                                className="w-3 h-3 animate-spin text-[#2BB3C0]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Sparkles
                                className="w-3 h-3 text-[#F28C28]"
                                aria-hidden="true"
                              />
                            )}
                            <span>AI Enhance</span>
                            <ChevronDown
                              className={`w-3 h-3 text-[#8CA0AB] transition-transform ${
                                aiEnhanceMenuOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          {aiEnhanceMenuOpen && (
                            <div
                              role="menu"
                              data-testid="studio-ai-enhance-menu"
                              aria-label="AI Enhance script actions"
                              className={`absolute right-0 mt-2 w-64 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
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
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Overflow Utilities Menu (⋯) */}
                    {(() => {
                      const isFavorited = isScriptFavorite(activeScript);
                      const isArchived = isScriptArchived(activeScript);
                      const stageNow = getScriptStage(activeScript);
                      const isInPipeline =
                        stageNow !== 'idea' || Boolean(addedToPipelineMap[activeScript.id]);
                      return (
                        <div ref={moreMenuRef} className="relative">
                          <button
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
                            className="inline-flex items-center justify-center h-7 w-7 text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-white/[0.2] rounded-md transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          {moreMenuOpen && (
                            <div
                              role="menu"
                              data-testid="studio-more-menu"
                              aria-label="Additional script utilities"
                              className={`absolute right-0 mt-2 w-56 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 space-y-0.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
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
                            </div>
                          )}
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
                  />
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
              </div>
            </div>
          ) : (
            <div
              className={`bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 sm:p-6 lg:p-8 space-y-6 sm:space-y-8 ${
                isEditorFullscreen ? 'max-w-5xl mx-auto' : ''
              }`}
            >
              {/* Header & Action Bar */}
              <div className="space-y-4 border-b border-[#1A2830] pb-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#8CA0AB]">
                    {seriesModeEnabled && (
                      <>
                        <label className="inline-flex items-center gap-1.5">
                          <span>Day</span>
                          <input
                            type="number"
                            aria-label="Episode day number"
                            min={1}
                            max={365}
                            value={activeScript.dayNumber}
                            onChange={(e) =>
                              handleFieldChange('dayNumber', Math.max(1, Number(e.target.value) || 1))
                            }
                            className="w-16 px-1.5 py-0.5 text-base sm:text-xs text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                        </label>
                        <span aria-hidden="true">/</span>
                        <label className="inline-flex items-center gap-1.5">
                          <span>of</span>
                          <input
                            type="number"
                            aria-label="Series total episodes"
                            min={1}
                            max={365}
                            value={activeScript.seriesTotal}
                            onChange={(e) =>
                              handleFieldChange(
                                'seriesTotal',
                                Math.max(1, Number(e.target.value) || productionSettings.seriesTotal || 30)
                              )
                            }
                            className="w-16 px-1.5 py-0.5 text-base sm:text-xs text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                        </label>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    {activeFormat === 'talking_head' || activeFormat === 'voiceover_broll' ? (
                      <>
                        <span>{wordCount} spoken words</span>
                        <span aria-hidden="true">·</span>
                        <span>Est. ~{estSeconds}s</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {activeScript.timeline.length} {activeFormatMeta.itemNoun}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Target {activeScript.targetLength || `~${scriptTargetSeconds}s`}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        pacing.status === 'on-target'
                          ? 'text-[#34D399] font-medium'
                          : pacing.status === 'long'
                            ? 'text-[#F87171] font-medium'
                            : 'text-[#FBBF24] font-medium'
                      }
                    >
                      {pacing.label}
                    </span>
                    <span aria-hidden="true" className="md:hidden">·</span>
                    <label className="inline-flex md:hidden items-center gap-1.5 text-[11px] font-mono text-[#A1A1AA]">
                      <span className="uppercase tracking-wider text-[#71717A]">Format:</span>
                      <select
                        aria-label="Production Format"
                        data-testid="studio-format-select"
                        value={activeFormat}
                        onChange={(e) =>
                          handleFieldChange('productionFormat', e.target.value as ProductionFormat)
                        }
                        className="px-2 py-0.5 rounded bg-[#121417] border border-white/[0.12] text-[#F4F4F5] hover:border-[#D6A662]/50 focus:outline-none focus:border-[#D6A662] cursor-pointer text-[11px]"
                      >
                        {ALL_PRODUCTION_FORMATS.map((fmtId) => (
                          <option key={fmtId} value={fmtId}>
                            {PRODUCTION_FORMAT_META[fmtId].label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="script-title" className="sr-only">
                      Episode Title
                    </label>
                    <AutoResizeTextarea
                      id="script-title"
                      rows={1}
                      value={activeScript.title}
                      onChange={(e) => handleFieldChange('title', e.target.value)}
                      placeholder="Episode Title"
                      className="w-full font-display text-2xl sm:text-3xl font-bold leading-tight text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none pb-1"
                    />
                    <label htmlFor="script-subtitle" className="sr-only">
                      Episode Subtitle
                    </label>
                    <input
                      id="script-subtitle"
                      type="text"
                      value={activeScript.subtitle}
                      onChange={(e) => handleFieldChange('subtitle', e.target.value)}
                      placeholder="Punchy Subtitle (e.g., The #1 Mistake Beginners Make)"
                      className="w-full text-sm text-[#A2B3BC] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none pb-1"
                    />
                    {activeScript.audioDirection && (
                      <div className="pt-1 flex items-center gap-2 text-xs text-[#D6A662] font-mono">
                        <span className="uppercase tracking-wider text-[10px] text-[#71717A]">
                          Audio Direction:
                        </span>
                        <span className="truncate">{activeScript.audioDirection}</span>
                      </div>
                    )}
                  </div>

                  {/* Desktop Compact Single-Row Production Stepper (replaces stacked Stage, Doc, and Lifecycle boxes) */}
                  {(() => {
                    const currentStage = getScriptStage(activeScript);
                    const currentStageIdx = Math.max(
                      0,
                      PRODUCTION_STAGES.findIndex((s) => s.id === currentStage)
                    );
                    const stagePercent = Math.round(
                      ((currentStageIdx + 1) / PRODUCTION_STAGES.length) * 100
                    );
                    const docLabel =
                      activeDocSyncStatus === 'synced'
                        ? 'Doc Synced'
                        : activeDocSyncStatus === 'pending'
                          ? 'Doc Pending'
                          : activeDocSyncStatus === 'syncing'
                            ? 'Syncing...'
                            : activeDocSyncStatus === 'error'
                              ? 'Doc Error'
                              : 'Link Doc';
                    return (
                      <div
                        data-testid="desktop-script-production-stepper"
                        className="hidden md:flex flex-wrap items-center justify-between gap-2.5 pt-2 pb-1.5 border-t border-white/[0.06]"
                      >
                        {/* Left: Compact clickable stage pills + subtle inline progress indicator */}
                        <div
                          className="flex flex-wrap items-center gap-1"
                          role="group"
                          aria-label="Script production stage"
                        >
                          {PRODUCTION_STAGES.map((stage, idx) => {
                            const isActive = currentStage === stage.id;
                            const isCompleted = idx < currentStageIdx;
                            return (
                              <button
                                key={stage.id}
                                type="button"
                                onClick={() => handleFieldChange('productionStage', stage.id)}
                                aria-pressed={isActive}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                  isActive
                                    ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                                    : isCompleted
                                      ? 'bg-[#0B1E1B] text-[#34D399] border-[#34D399]/30 hover:border-[#34D399]/60'
                                      : 'bg-[#090F13] text-[#8CA0AB] border-white/[0.08] hover:border-white/[0.2] hover:text-[#F1F5F6]'
                                }`}
                              >
                                {isCompleted && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                                {stage.label}
                              </button>
                            );
                          })}
                          <div
                            className="ml-1.5 hidden xl:flex items-center gap-1.5"
                            title={`Production progress: ${currentStageIdx + 1} of ${PRODUCTION_STAGES.length}`}
                          >
                            <div className="w-12 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#2BB3C0] to-[#34D399] transition-all"
                                style={{ width: `${stagePercent}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-mono tabular-nums text-[#7D939E]">
                              {currentStageIdx + 1}/{PRODUCTION_STAGES.length}
                            </span>
                          </div>
                        </div>

                        {/* Right: Compact Format selector + Script Style selector + subtle Google Doc status chip */}
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#8CA0AB]">
                            <span className="text-[#6D828D]">Format</span>
                            <div className="w-[148px] min-w-0">
                              <ObsidianSelect
                                ariaLabel="Production Format"
                                data-testid="studio-format-select-desktop"
                                size="sm"
                                value={activeFormat}
                                onChange={(nextVal) =>
                                  handleFieldChange('productionFormat', nextVal as ProductionFormat)
                                }
                                options={ALL_PRODUCTION_FORMATS.map((fmtId) => ({
                                  value: fmtId,
                                  label: PRODUCTION_FORMAT_META[fmtId].label,
                                }))}
                                className="text-[11px]"
                              />
                            </div>
                          </div>

                          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#8CA0AB]">
                            <span className="text-[#6D828D]">Style</span>
                            <div className="w-[190px] xl:w-[220px] min-w-0">
                              <ObsidianSelect
                                ariaLabel="Script Style"
                                data-testid="studio-style-select"
                                size="sm"
                                value={activeStyle.id}
                                onChange={(nextVal) => onSelectStyle?.(nextVal)}
                                options={availableStyleProfiles.map((profile) => ({
                                  value: profile.id,
                                  label: profile.name,
                                }))}
                                className="text-[11px]"
                              />
                            </div>
                          </div>

                          {activeScript.googleDocUrl ? (
                            <a
                              href={activeScript.googleDocUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="desktop-script-doc-chip"
                              title="Open linked Google Doc"
                              className={`inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-mono rounded-md border transition-colors whitespace-nowrap ${
                                activeDocSyncStatus === 'synced'
                                  ? 'bg-[#0B201A] border-[#34D399]/35 text-[#34D399]'
                                  : activeDocSyncStatus === 'pending'
                                    ? 'bg-[#22190D] border-[#F28C28]/40 text-[#FBBF24]'
                                    : activeDocSyncStatus === 'syncing'
                                      ? 'bg-[#0B1C22] border-[#2BB3C0]/40 text-[#7DE3ED]'
                                      : activeDocSyncStatus === 'error'
                                        ? 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
                                        : 'bg-[#090F13] border-white/[0.08] text-[#8CA0AB] hover:border-white/[0.2] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {activeDocSyncStatus === 'syncing' ? (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <CloudUpload className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{docLabel}</span>
                              <ExternalLink className="w-2.5 h-2.5 opacity-80" aria-hidden="true" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              data-testid="desktop-script-doc-chip"
                              onClick={() => {
                                if (
                                  activeScript.googleDocId &&
                                  activeScript.googleDocSyncMode === 'dedicated' &&
                                  onManualSyncScriptDoc
                                ) {
                                  onManualSyncScriptDoc(activeScript.id);
                                } else {
                                  onOpenGoogleDocsExport(activeScript.id);
                                }
                              }}
                              title="Link or sync this script with Google Docs"
                              className={`inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                activeDocSyncStatus === 'synced'
                                  ? 'bg-[#0B201A] border-[#34D399]/35 text-[#34D399]'
                                  : activeDocSyncStatus === 'pending'
                                    ? 'bg-[#22190D] border-[#F28C28]/40 text-[#FBBF24]'
                                    : activeDocSyncStatus === 'syncing'
                                      ? 'bg-[#0B1C22] border-[#2BB3C0]/40 text-[#7DE3ED]'
                                      : activeDocSyncStatus === 'error'
                                        ? 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
                                        : 'bg-[#090F13] border-white/[0.08] text-[#8CA0AB] hover:border-white/[0.2] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {activeDocSyncStatus === 'syncing' ? (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <CloudUpload className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{docLabel}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Mobile (<768px) Frozen 1-Tap Production Pipeline Stage Strip */}
                  <div
                    className="flex md:hidden flex-wrap items-center gap-1.5 pt-1"
                    role="group"
                    aria-label="Script production stage"
                  >
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#6D828D] mr-1">
                      Stage:
                    </span>
                    {PRODUCTION_STAGES.map((stage) => {
                      const current = getScriptStage(activeScript);
                      const isActive = current === stage.id;
                      return (
                        <button
                          key={stage.id}
                          type="button"
                          onClick={() => handleFieldChange('productionStage', stage.id)}
                          aria-pressed={isActive}
                          className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                              : 'bg-[#090F13] text-[#8CA0AB] border-[#1E2E37] hover:border-[#2BB3C0]/60 hover:text-[#F1F5F6]'
                          }`}
                        >
                          {stage.label}
                        </button>
                      );
                    })}
                    {onAddToPipeline && (
                      <button
                        type="button"
                        data-testid="script-add-to-pipeline-btn"
                        onClick={() => onAddToPipeline(activeScript)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F59E0B] hover:bg-amber-400 text-[#0B0D10] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ml-auto"
                      >
                        <Clapperboard className="w-3.5 h-3.5 shrink-0" />
                        <span>Add to Pipeline</span>
                      </button>
                    )}
                  </div>

                  {/* Mobile (<768px) Frozen Google Doc Auto-Sync Status Strip */}
                  <div className="flex md:hidden flex-wrap items-center gap-2 pt-1">
                    <span
                      data-testid="script-doc-sync-status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border ${
                        activeDocSyncStatus === 'synced'
                          ? 'bg-[#0B201A] border-[#34D399]/40 text-[#34D399]'
                          : activeDocSyncStatus === 'pending'
                            ? 'bg-[#22190D] border-[#F28C28]/45 text-[#FBBF24]'
                            : activeDocSyncStatus === 'syncing'
                              ? 'bg-[#0B1C22] border-[#2BB3C0]/45 text-[#7DE3ED]'
                              : activeDocSyncStatus === 'error'
                                ? 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
                                : 'bg-[#090F13] border-[#1E2E37] text-[#7D939E]'
                      }`}
                    >
                      {activeDocSyncStatus === 'syncing' ? (
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <CloudUpload className="w-3 h-3" aria-hidden="true" />
                      )}
                      {activeDocSyncStatus === 'synced'
                        ? autoDocSyncEnabled && hasGoogleDocsToken
                          ? 'Google Doc Auto-Synced'
                          : 'Google Doc Synced'
                        : activeDocSyncStatus === 'pending'
                          ? 'Google Doc Update Pending'
                          : activeDocSyncStatus === 'syncing'
                            ? 'Syncing to Google Doc...'
                            : activeDocSyncStatus === 'appended-only'
                              ? 'Appended Doc (Manual)'
                              : activeDocSyncStatus === 'error'
                                ? 'Google Doc Sync Error'
                                : 'Google Doc: Not Linked'}
                    </span>

                    {activeScript.googleDocId && activeScript.googleDocSyncMode === 'dedicated' && onManualSyncScriptDoc && (
                      <button
                        type="button"
                        data-testid="script-doc-sync-btn"
                        disabled={activeDocSyncStatus === 'syncing'}
                        onClick={() => onManualSyncScriptDoc(activeScript.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17262E] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${activeDocSyncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                        Sync Doc
                      </button>
                    )}

                    {activeScript.googleDocId && activeScript.googleDocSyncMode === 'dedicated' && onToggleScriptAutoDocSync && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8CA0AB] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeScript.autoDocSync !== false}
                          onChange={(e) => onToggleScriptAutoDocSync(activeScript.id, e.target.checked)}
                          className="accent-[#F28C28] rounded cursor-pointer"
                        />
                        Auto-sync edits
                      </label>
                    )}

                    {activeScript.googleDocUrl && (
                      <a
                        href={activeScript.googleDocUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2BB3C0] hover:text-[#7DE3ED]"
                      >
                        Open Doc
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Archive Notice / Undo Banner + Archived Status + Posted Quick-Archive */}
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

                {isScriptArchived(activeScript) ? (
                  <div
                    data-testid="archived-script-banner"
                    className="bg-[#111A20] border border-[#2BB3C0]/40 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#C6D4DB]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Archive className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                      This script is saved in your Archive Library so your main filming queue stays clean.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleArchiveAction(activeScript, false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
                      Restore to Active
                    </button>
                  </div>
                ) : (
                  getScriptStage(activeScript) === 'posted' && (
                    <div
                      data-testid="posted-quick-archive-prompt"
                      className="bg-[#0B1E1A] border border-[#34D399]/35 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D7E2E7]"
                    >
                      <span>
                        This script is marked <strong className="text-[#34D399]">Posted</strong>. Want to keep your main queue clean?
                      </span>
                      <button
                        type="button"
                        data-testid="quick-archive-posted-btn"
                        onClick={() => handleArchiveAction(activeScript, true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#4ADE80] rounded cursor-pointer whitespace-nowrap"
                      >
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        Move to Archive Library
                      </button>
                    </div>
                  )
                )}

                {/* Project Lifecycle Strip: Idea -> Script -> Filming Checklist -> Carousel -> Published */}
                {(() => {
                  const stage = getScriptStage(activeScript);
                  const hasBeats = (activeScript.timeline || []).some(
                    (b) => (b.spokenScript || '').trim().length > 0
                  );
                  const linkedCarousel = carouselDecks.find(
                    (d) =>
                      d.title.trim().toLowerCase() === activeScript.title.trim().toLowerCase() ||
                      d.title.toLowerCase().includes(activeScript.title.trim().toLowerCase().slice(0, 18))
                  );
                  const hasPublishedResults = Boolean(
                    activeScript.performanceLog &&
                      ((activeScript.performanceLog.views ?? 0) > 0 ||
                        (activeScript.performanceLog.likes ?? 0) > 0 ||
                        (activeScript.performanceLog.saves ?? 0) > 0 ||
                        activeScript.performanceLog.publishedReelUrl)
                  );
                  const filmingDone = stage === 'shot' || stage === 'edited' || stage === 'posted';

                  return (
                    <div
                      data-testid="project-lifecycle-bar"
                      aria-label="Content project lifecycle"
                      className="flex md:hidden flex-wrap items-center gap-1.5 px-3 py-2 rounded-lg bg-[#090F13] border border-[#1A2830] text-[11px] font-mono"
                    >
                      <span className="text-[#34D399] inline-flex items-center gap-1">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Idea
                      </span>
                      <span aria-hidden="true" className="text-[#2C404C]">→</span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          hasBeats ? 'text-[#34D399]' : 'text-[#F28C28] font-semibold'
                        }`}
                      >
                        {hasBeats && <Check className="w-3 h-3" aria-hidden="true" />}
                        Script
                      </span>
                      <span aria-hidden="true" className="text-[#2C404C]">→</span>
                      <button
                        type="button"
                        data-testid="lifecycle-filming-btn"
                        onClick={() => onStartFilmingMode?.(activeScript.id)}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                          filmingDone
                            ? 'text-[#34D399] hover:bg-[#0E241E]'
                            : stage === 'scripted'
                              ? 'text-[#F28C28] font-semibold bg-[#F28C28]/10 hover:bg-[#F28C28]/20'
                              : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                        }`}
                      >
                        {filmingDone && <Check className="w-3 h-3" aria-hidden="true" />}
                        Filming Checklist
                      </button>
                      <span aria-hidden="true" className="text-[#2C404C]">→</span>
                      <button
                        type="button"
                        data-testid="lifecycle-carousel-btn"
                        disabled={isRepurposingToCarousel}
                        onClick={() => {
                          if (linkedCarousel && onOpenCarousel) {
                            onOpenCarousel(linkedCarousel.id);
                          } else if (onRepurposeToCarousel) {
                            void onRepurposeToCarousel(activeScript);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer disabled:opacity-50 ${
                          linkedCarousel
                            ? 'text-[#34D399] hover:bg-[#0E241E]'
                            : 'text-[#8CA0AB] hover:text-[#7DE3ED]'
                        }`}
                      >
                        {linkedCarousel && <Check className="w-3 h-3" aria-hidden="true" />}
                        {linkedCarousel ? 'Open Carousel' : 'Carousel'}
                      </button>
                      <span aria-hidden="true" className="text-[#2C404C]">→</span>
                      <button
                        type="button"
                        data-testid="lifecycle-published-btn"
                        onClick={() => {
                          document
                            .getElementById('script-performance-log')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                          hasPublishedResults
                            ? 'text-[#34D399] font-semibold bg-[#0B221B]'
                            : stage === 'posted'
                              ? 'text-[#F28C28] font-semibold bg-[#F28C28]/10'
                              : 'text-[#8CA0AB] hover:text-[#2BB3C0]'
                        }`}
                      >
                        {hasPublishedResults && <Check className="w-3 h-3" aria-hidden="true" />}
                        {activeScript.performanceLog?.views
                          ? `Published (${formatCompactMetric(activeScript.performanceLog.views)} views)`
                          : 'Published Results'}
                      </button>
                    </div>
                  );
                })()}

                {/* Desktop Single-Row Organized Action Toolbar (Primary Actions + AI Enhance + Storyboard + Export + More) */}
                {(() => {
                  const stageNow = getScriptStage(activeScript);
                  const isInPipeline = stageNow !== 'idea' || Boolean(addedToPipelineMap[activeScript.id]);
                  const launchStoriesChip = buildScriptNextMoveChips(activeScript).find(
                    (c) => c.actionKind === 'draft-launch-stories'
                  );
                  const isFavorited = isScriptFavorite(activeScript);
                  const isArchived = isScriptArchived(activeScript);

                  return (
                    <div
                      data-testid="desktop-script-action-toolbar"
                      className="hidden md:flex flex-wrap items-center justify-between gap-2"
                    >
                      {/* Left: Primary Creation Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        {onStartFilmingMode && (
                          <button
                            type="button"
                            data-testid="desktop-filming-mode-btn"
                            onClick={() => onStartFilmingMode(activeScript.id)}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Filming Mode</span>
                          </button>
                        )}

                        {onAddToPipeline && (
                          <button
                            type="button"
                            data-testid="desktop-add-to-pipeline-btn"
                            onClick={() => {
                              setAddedToPipelineMap((prev) => ({ ...prev, [activeScript.id]: true }));
                              onAddToPipeline(activeScript);
                            }}
                            className={`inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                              isInPipeline
                                ? 'bg-[#0B201A] text-[#34D399] border-[#34D399]/35 hover:border-[#34D399]/60'
                                : 'bg-[#F59E0B] hover:bg-amber-400 text-[#0B0D10] border-[#F59E0B]'
                            }`}
                          >
                            {isInPipeline ? (
                              <>
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>
                                  In Pipeline · {getStageMeta(getScriptStage(activeScript)).shortLabel}
                                </span>
                              </>
                            ) : (
                              <>
                                <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Add to Pipeline</span>
                              </>
                            )}
                          </button>
                        )}

                        {activeScript?.creativeBrief && (
                          <button
                            type="button"
                            data-testid="desktop-edit-brief-regenerate-btn"
                            onClick={() =>
                              setStudioBriefModalState({
                                isOpen: true,
                                mode: activeScript.creativeBrief!.mode || 'from_scratch',
                                editingScript: activeScript,
                              })
                            }
                            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/45 hover:border-[#2BB3C0] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit Brief &amp; Regenerate</span>
                          </button>
                        )}

                        {/* AI Enhance Popover Menu */}
                        <div ref={aiEnhanceMenuRef} className="relative">
                          <button
                            type="button"
                            data-testid="studio-ai-enhance-btn"
                            aria-haspopup="menu"
                            aria-expanded={aiEnhanceMenuOpen}
                            onClick={() => {
                              setDesktopExportMenuOpen(false);
                              setMoreMenuOpen(false);
                              setAiEnhanceMenuOpen((prev) => !prev);
                            }}
                            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] hover:border-[#2BB3C0]/70 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {isPolishingScript || isRunningRhythmPass || isRepurposingToCarousel || isMultiplyingCampaign ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                            )}
                            <span>AI Enhance</span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[#8CA0AB] transition-transform ${
                                aiEnhanceMenuOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          {aiEnhanceMenuOpen && (
                            <div
                              role="menu"
                              data-testid="studio-ai-enhance-menu"
                              aria-label="AI Enhance script actions"
                              className={`absolute left-0 mt-2 w-64 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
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
                                    {isRunningRhythmPass ? 'Adding Rhythm...' : 'Add Rhythm & Liveness'}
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
                                      {isRepurposingToCarousel ? 'Building Carousel...' : 'Turn Into Carousel'}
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
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Utility & Output Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenStoryboardForScript && (
                          <button
                            type="button"
                            data-testid="desktop-storyboard-btn"
                            onClick={() => onOpenStoryboardForScript(activeScript)}
                            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#F28C28]/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Clapperboard className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                            <span>Storyboard</span>
                          </button>
                        )}

                        {/* Unified Export Popover */}
                        <div ref={desktopExportMenuRef} className="relative">
                          <button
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
                            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-[#2BB3C0]/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            {exportingFormat ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Exporting .{exportingFormat}...</span>
                              </>
                            ) : exportFeedback ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#34D399]" />
                                <span>{exportFeedback}</span>
                              </>
                            ) : copiedMarkdown ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#34D399]" />
                                <span>Copied MD</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5 text-[#2BB3C0]" />
                                <span>Export</span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 text-[#8CA0AB] transition-transform ${
                                    desktopExportMenuOpen ? 'rotate-180' : ''
                                  }`}
                                />
                              </>
                            )}
                          </button>

                          {desktopExportMenuOpen && (
                            <div
                              role="menu"
                              data-testid="studio-export-menu"
                              aria-label="Export and sync options"
                              className={`absolute right-0 mt-2 w-72 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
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
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setDesktopExportMenuOpen(false);
                                    void handleDownloadExport('txt');
                                  }}
                                  className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                >
                                  .txt
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setDesktopExportMenuOpen(false);
                                    void handleDownloadExport('pdf');
                                  }}
                                  className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                >
                                  .pdf
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setDesktopExportMenuOpen(false);
                                    void handleDownloadExport('docx');
                                  }}
                                  className="px-2 py-1.5 text-center text-xs font-medium text-[#E2EBEE] bg-white/[0.04] hover:bg-white/[0.1] rounded-md cursor-pointer"
                                >
                                  .docx
                                </button>
                              </div>

                              <div className="px-2.5 pt-1 pb-1 text-[10px] font-mono uppercase tracking-wider text-[#6D828D]">
                                Timeline &amp; Captions
                              </div>
                              <div className={supportsFcpxmlExport(editingSoftware) ? 'grid grid-cols-3 gap-1 px-1 pb-1' : 'grid grid-cols-2 gap-1 px-1 pb-1'}>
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
                                    {activeScript.googleDocId ? 'Manage Google Doc Link' : 'Google Doc Sync / Link'}
                                  </div>
                                  <div className="text-[11px] text-[#7D939E]">
                                    Create or append in Google Docs
                                  </div>
                                </div>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Compact Overflow Menu (⋯) */}
                        <div ref={moreMenuRef} className="relative">
                          <button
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
                            className="inline-flex items-center justify-center h-9 w-9 text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-white/[0.1] hover:border-white/[0.2] rounded-lg transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                          </button>

                          {moreMenuOpen && (
                            <div
                              role="menu"
                              data-testid="studio-more-menu"
                              aria-label="Additional script utilities"
                              className={`absolute right-0 mt-2 w-56 bg-[#0D1418] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 space-y-0.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setShowRehearsal((prev) => !prev);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                                <span>{showRehearsal ? 'Hide Read-Through Timer' : 'Read-Through Timer'}</span>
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
                                <span>{isEditorFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}</span>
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
                                <span>{copiedShareLink ? 'Share Link Copied' : 'Copy Share Link'}</span>
                              </button>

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
                                  setMoreMenuOpen(false);
                                  handleFavoriteAction(activeScript, !isFavorited);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-medium text-[#E2EBEE] rounded-lg hover:bg-white/[0.06] cursor-pointer"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isFavorited ? 'text-[#FBBF24] fill-[#FBBF24]' : 'text-[#8CA0AB]'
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
                                <span>{isArchived ? 'Restore from Archive' : 'Archive Script'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Mobile (<768px) Frozen Primary Toolbar Actions */}
                <div className="flex md:hidden flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="mobile-playbook-btn"
                    onClick={() => {
                      setPlaybookInitialTab('rules');
                      setIsPlaybookOpen(true);
                      void refreshPlaybook();
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-[#F8C27A] bg-[#16140F] border border-[#E89D3C]/50 rounded-md whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" aria-hidden="true" />
                    <span>Playbook ({playbookBadgeCount})</span>
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-pin-golden-btn"
                    disabled={isPinningGolden}
                    aria-pressed={isActiveScriptGolden}
                    onClick={() => void handleTogglePinGoldenExemplar(activeScript)}
                    className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      isActiveScriptGolden
                        ? 'bg-[#E89D3C]/20 text-[#F8C27A] border-[#E89D3C]/60'
                        : 'bg-[#111B21] text-[#E2EBEE] border-[#24353F]'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActiveScriptGolden ? 'text-[#E89D3C] fill-[#E89D3C]' : 'text-[#E89D3C]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{isActiveScriptGolden ? 'Golden Example' : 'Pin Golden'}</span>
                  </button>
                  <LinkToAgentButton
                    testId="script-studio-link-agent-btn"
                    className="min-h-[38px]"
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
                  <button
                    type="button"
                    data-testid="script-fullscreen-btn"
                    aria-pressed={isEditorFullscreen}
                    title={isEditorFullscreen ? 'Exit Fullscreen (Esc / F)' : 'Fullscreen Script Mode (F)'}
                    onClick={() => setIsEditorFullscreen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      isEditorFullscreen
                        ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28]'
                        : 'bg-[#111B21] text-[#E2EBEE] border-[#24353F] hover:border-[#F28C28]'
                    }`}
                  >
                    {isEditorFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                    )}
                    <span>{isEditorFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
                  </button>
                  {onStartFilmingMode && (
                    <button
                      type="button"
                      onClick={() => onStartFilmingMode(activeScript.id)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" aria-hidden="true" />
                      Filming Mode
                    </button>
                  )}
                  {onOpenStoryboardForScript && (
                    <button
                      type="button"
                      data-testid="launch-storyboard-from-script-btn"
                      onClick={() => onOpenStoryboardForScript(activeScript)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
                      Storyboard &amp; Lighting
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="active-script-favorite-btn"
                    aria-pressed={isScriptFavorite(activeScript)}
                    onClick={() => handleFavoriteAction(activeScript, !isScriptFavorite(activeScript))}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      isScriptFavorite(activeScript)
                        ? 'bg-[#2A200D] text-[#FBBF24] border-[#FBBF24]/55 hover:border-[#FBBF24]'
                        : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#FBBF24]'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        isScriptFavorite(activeScript) ? 'text-[#FBBF24] fill-[#FBBF24]' : 'text-[#8CA0AB]'
                      }`}
                      aria-hidden="true"
                    />
                    {isScriptFavorite(activeScript) ? 'Favorited' : 'Favorite'}
                  </button>
                  <button
                    type="button"
                    data-testid="archive-active-script-btn"
                    onClick={() => handleArchiveAction(activeScript, !isScriptArchived(activeScript))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isScriptArchived(activeScript) ? (
                      <>
                        <ArchiveRestore className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        Restore
                      </>
                    ) : (
                      <>
                        <Archive className="w-3.5 h-3.5 text-[#8CA0AB]" aria-hidden="true" />
                        Archive
                      </>
                    )}
                  </button>
                  {onReviseScript && (
                    <button
                      type="button"
                      data-testid="redo-script-toggle-btn"
                      onClick={() => {
                        setRedoError(null);
                        setRedoTargetSeconds(scriptTargetSeconds || 40);
                        setShowRedoPanel((prev) => !prev);
                      }}
                      aria-expanded={showRedoPanel}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        showRedoPanel
                          ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28]'
                          : 'bg-[#171B1E] text-[#F28C28] border-[#F28C28]/45 hover:border-[#F28C28]'
                      }`}
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Redo / Adjust
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="script-rhythm-liveness-btn"
                    disabled={isRunningRhythmPass || isPolishingScript}
                    onClick={() => void handleRunRhythmAndLiveness()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#FDE68A] bg-[#1C160C] hover:bg-[#292011] border border-[#F28C28]/50 hover:border-[#F28C28] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    title="Analyze beat-to-beat transitions and weave short (<=5 words) context-matched rhythm beats into spoken lines"
                  >
                    {isRunningRhythmPass ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F28C28]" aria-hidden="true" />
                        Adding Rhythm...
                      </>
                    ) : (
                      <>
                        <Activity className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                        Add Rhythm &amp; Liveness
                      </>
                    )}
                  </button>
                  {preRhythmSnapshot && preRhythmSnapshot.id === activeScript.id && (
                    <button
                      type="button"
                      data-testid="rhythm-undo-toolbar-btn"
                      onClick={handleUndoRhythmPass}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#FDE68A] bg-[#141E24] hover:bg-[#1B2A32] border border-[#F28C28]/45 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      title="Revert the last Add Rhythm & Liveness pass"
                    >
                      <Undo2 className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                      Undo Rhythm Pass
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="script-director-polish-btn"
                    disabled={isPolishingScript || isRunningRhythmPass}
                    onClick={() => void handleRunDirectorPolish()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#49C8D4] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    title="Run a 2nd-pass Director Quality Gate upgrade on hook, cadence, and shot framing"
                  >
                    {isPolishingScript ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        Polishing...
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Director Polish
                      </>
                    )}
                  </button>
                  {onRepurposeToCarousel && (
                    <button
                      type="button"
                      disabled={isRepurposingToCarousel}
                      onClick={() => void onRepurposeToCarousel(activeScript)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/45 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {isRepurposingToCarousel ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          Building Carousel...
                        </>
                      ) : (
                        <>
                          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                          Turn Into Carousel
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="script-multiply-campaign-btn"
                    disabled={isMultiplyingCampaign}
                    onClick={() => void handleMultiplyCampaign()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#F28C28] bg-[#1A130B] hover:bg-[#241A0E] border border-[#F28C28]/55 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Multiply Campaign</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRehearsal((prev) => !prev)}
                    className={`px-3.5 py-2 text-xs font-medium border rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      showRehearsal
                        ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                        : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
                    }`}
                  >
                    {showRehearsal ? 'Hide Timer' : 'Read-Through Timer'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedMarkdown ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#34D399]" />
                        Copied MD
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Markdown
                      </>
                    )}
                  </button>
                  <div ref={exportMenuRef} className="relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={exportMenuOpen}
                      onClick={() => setExportMenuOpen((prev) => !prev)}
                      disabled={Boolean(exportingFormat)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {exportingFormat ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Exporting .{exportingFormat}...
                        </>
                      ) : exportFeedback ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          {exportFeedback}
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          Export / Download
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              exportMenuOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </>
                      )}
                    </button>

                    {exportMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Export or download script options"
                        className={`absolute left-0 sm:left-auto sm:right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-[#0D1418] border border-[#24353F] rounded-lg shadow-2xl p-1.5 ${LAYER_CLASS.DROPDOWN_POPOVER}`}
                      >
                        <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-mono uppercase tracking-wider text-[#6D828D]">
                          Download to Device
                        </div>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleDownloadExport('txt')}
                          className="w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <FileType className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              Text File (.txt)
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              Clean plain-text script &amp; timeline
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleDownloadExport('pdf')}
                          className="w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <FileDown className="w-4 h-4 text-[#F28C28] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              PDF Document (.pdf)
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              Print-ready production blueprint sheet
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleDownloadExport('docx')}
                          className="w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <FileText className="w-4 h-4 text-[#60A5FA] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              Word Document (.docx)
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              Editable in Microsoft Word &amp; Apple Pages
                            </div>
                          </div>
                        </button>

                        <div className="my-1.5 border-t border-[#1A2830]" />

                        <div className="px-2.5 pt-1 pb-1 text-[11px] font-mono uppercase tracking-wider text-[#6D828D]">
                          Timeline &amp; Captions Export
                        </div>

                        {supportsFcpxmlExport(editingSoftware) && (
                          <button
                            type="button"
                            role="menuitem"
                            data-testid="script-export-fcpxml"
                            onClick={() => void handleDownloadExport('fcpxml')}
                            className="w-full min-h-[42px] flex items-center gap-3 px-2.5 py-1.5 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                          >
                            <Clapperboard className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F1F5F6]">
                                NLE Timeline (.fcpxml)
                              </div>
                              <div className="text-[11px] text-[#7D939E]">
                                Cut markers + title clips for {editingSoftware}
                              </div>
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          role="menuitem"
                          data-testid="script-export-edl"
                          onClick={() => void handleDownloadExport('edl')}
                          className="w-full min-h-[42px] flex items-center gap-3 px-2.5 py-1.5 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <Clapperboard className="w-4 h-4 text-[#F28C28] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              Premiere / Resolve Markers (.edl)
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              CMX 3600 colored timeline markers
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-testid="script-export-srt"
                          onClick={() => void handleDownloadExport('srt')}
                          className="w-full min-h-[42px] flex items-center gap-3 px-2.5 py-1.5 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <FileText className="w-4 h-4 text-[#34D399] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              Auto Captions (.srt)
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              Timed spoken subtitles
                            </div>
                          </div>
                        </button>

                        <div className="my-1.5 border-t border-[#1A2830]" />

                        <div className="px-2.5 pt-1 pb-1 text-[11px] font-mono uppercase tracking-wider text-[#6D828D]">
                          Cloud Workspace
                        </div>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setExportMenuOpen(false);
                            onOpenGoogleDocsExport(activeScript.id);
                          }}
                          className="w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 text-left rounded-md hover:bg-[#131F27] transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-4 h-4 text-[#34D399] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F1F5F6]">
                              Import into Google Docs
                            </div>
                            <div className="text-[11px] text-[#7D939E]">
                              Create or append directly in Google Docs
                            </div>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Proactive "Think-in-Advance" Next-Move Action Chips for Completed Scripts */}
                {(() => {
                  const scriptNextMoveChips = buildScriptNextMoveChips(activeScript);
                  if (scriptNextMoveChips.length === 0) return null;
                  return (
                    <div
                      data-testid="script-next-move-chips"
                      className="rounded-lg border border-[#1E333E] bg-[#091319] px-3.5 py-2.5 flex md:hidden flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                        <Sparkles className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        <span>Proactive Next Moves</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {scriptNextMoveChips.map((chip) => (
                          <button
                            key={chip.id}
                            type="button"
                            data-testid={`script-next-move-chip-${chip.actionKind}`}
                            onClick={() => {
                              if (chip.actionKind === 'build-carousel') {
                                if (onRepurposeToCarousel) {
                                  void onRepurposeToCarousel(activeScript);
                                  return;
                                }
                              }
                              if (chip.actionKind === 'run-director-polish') {
                                void handleRunDirectorPolish();
                                return;
                              }
                              if (onTriggerScriptNextMoveChip) {
                                onTriggerScriptNextMoveChip(chip, activeScript);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2BB3C0]/45 bg-[#0F222B] hover:bg-[#16313E] text-xs font-semibold text-[#7DE3ED] hover:text-white transition-colors cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#F28C28] shrink-0" aria-hidden="true" />
                            <span>{chip.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Desktop Format / Editing Style / Content Archetype Selector Row */}
                <VideoTaxonomySelectorBar
                  testIdPrefix="script-studio-taxonomy"
                  value={taxonomyState}
                  onChange={setTaxonomyState}
                />
              </div>

              {/* 2nd-Pass Director Polish Review & Undo Panel */}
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
                      {polishReviewReport.isFallback && (
                        <button
                          type="button"
                          data-testid="script-retry-cleanly-btn"
                          onClick={() => void handleRunDirectorPolish()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#F28C28] bg-[#1A130B] border border-[#F28C28]/45 rounded-md cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry cleanly
                        </button>
                      )}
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

                  {polishReviewReport.upgrades.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                      {polishReviewReport.upgrades.map((upg, idx) => (
                        <div
                          key={`${upg.target}-${idx}`}
                          data-testid="director-polish-upgrade-item"
                          className="bg-[#0D161C] border border-[#1E313B] rounded-md p-2.5 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[#7DE3ED] font-semibold">
                              {upg.target}
                            </span>
                            <span className="text-[10px] text-[#8CA0AB]">{upg.reason}</span>
                          </div>
                          {upg.before && (
                            <p className="text-[11px] text-[#8CA0AB] line-through decoration-[#EF4444]/60">
                              {upg.before}
                            </p>
                          )}
                          <p className="text-xs text-[#F1F5F6] font-medium">{upg.after}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Context-Aware Rhythm & Liveness Error & Live Highlight / Undo Banner */}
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
                  className={`bg-[#15120B] border rounded-lg p-3.5 space-y-2 transition-all duration-500 ${
                    rhythmReviewReport.isFlashActive
                      ? 'border-[#F28C28] ring-1 ring-[#F28C28]/45'
                      : 'border-[#F28C28]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Activity className="w-4 h-4 text-[#F28C28] shrink-0" aria-hidden="true" />
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          Rhythm &amp; Liveness Applied
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-[#271C0D] text-[#FDE68A] border border-[#F28C28]/35">
                          {rhythmReviewReport.totalInjected}{' '}
                          {rhythmReviewReport.totalInjected === 1 ? 'beat' : 'beats'} · Synced to Gravity 112%–118% punch-ins
                        </span>
                      </div>
                      <p className="text-xs text-[#D7E2E7]">{rhythmReviewReport.summary}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {preRhythmSnapshot && (
                        <button
                          type="button"
                          data-testid="rhythm-liveness-undo-btn"
                          onClick={handleUndoRhythmPass}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#FDE68A] bg-[#1C160C] hover:bg-[#292011] border border-[#F28C28]/50 rounded-md cursor-pointer transition-colors"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                          Undo Rhythm Pass
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="rhythm-liveness-keep-btn"
                        onClick={handleDismissRhythmReview}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#F59E0B] rounded-md cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Keep
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Undo Banner after In-Place Script Redo */}
              {undoRedoSnapshot && undoRedoSnapshot.id === activeScript.id && (
                <div
                  role="status"
                  className="bg-[#0B1F1B] border border-[#34D399]/40 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D7E2E7]"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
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

              {/* Inline Redo / Adjust Script Drawer */}
              {showRedoPanel && onReviseScript && (
                <section
                  aria-label="Redo and adjust script"
                  data-testid="redo-script-panel"
                  className="bg-[#090F13] border border-[#F28C28]/45 rounded-lg p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                        Redo / Adjust Script
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#F1F5F6]">
                        Modify the Idea, Angle, or Target Time
                      </h3>
                      <p className="text-xs text-[#8CA0AB] mt-0.5">
                        Tell AI what to change or pick a new length—we&apos;ll rebuild all 6 beats, hooks, and caption to match.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRedoPanel(false)}
                      aria-label="Close redo script panel"
                      className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Quick 1-Tap Adjustment Chips */}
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
                        className="px-2.5 py-1 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="redo-script-instructions" className="block text-xs font-medium text-[#A2B3BC]">
                      What do you want to change?
                    </label>
                    <textarea
                      id="redo-script-instructions"
                      rows={3}
                      value={redoInstruction}
                      onChange={(e) => setRedoInstruction(e.target.value)}
                      placeholder="e.g., Shift the example from gym to solo travel footage, make the hook punchier, and tighten Step 2..."
                      className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>

                  {/* Target Duration Selector */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#A2B3BC]">
                        Target Video Length
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#2BB3C0]">
                        ~{redoTargetSeconds}s · {getWordBudgetForSeconds(redoTargetSeconds, speakingPaceWpm)[0]}–
                        {getWordBudgetForSeconds(redoTargetSeconds, speakingPaceWpm)[1]} spoken words
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[20, ...VIDEO_LENGTH_PRESETS].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setRedoTargetSeconds(sec)}
                          className={`px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                            redoTargetSeconds === sec
                              ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-bold'
                              : 'bg-[#0D1418] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6]'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                      <label className="inline-flex items-center gap-1.5 ml-1 text-xs font-mono text-[#8CA0AB]">
                        <span>Custom:</span>
                        <input
                          type="number"
                          aria-label="Custom redo target seconds"
                          min={15}
                          max={300}
                          value={redoTargetSeconds}
                          onChange={(e) =>
                            setRedoTargetSeconds(
                              Math.max(15, Math.min(300, Number(e.target.value) || 40))
                            )
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                        />
                        <span>sec</span>
                      </label>
                    </div>
                  </div>

                  {availableStyleProfiles.length > 0 && (
                    <div className="space-y-1.5">
                      <label htmlFor="redo-script-style" className="block text-xs font-medium text-[#A2B3BC]">
                        Script Style Blueprint
                      </label>
                      <div className="w-full sm:w-80">
                        <ObsidianSelect
                          id="redo-script-style"
                          ariaLabel="Script Style Blueprint"
                          data-testid="redo-script-style-select"
                          size="sm"
                          value={redoStyleId}
                          onChange={(nextVal) => {
                            setRedoStyleId(nextVal);
                            onSelectStyle?.(nextVal);
                          }}
                          options={availableStyleProfiles.map((profile) => ({
                            value: profile.id,
                            label: profile.name,
                          }))}
                        />
                      </div>
                    </div>
                  )}

                  {redoError && (
                    <p role="alert" className="text-xs text-[#FCA5A5]">
                      {redoError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => void handleRunScriptRedo('replace')}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isRevisingScript ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          Redoing Script...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Redo This Script
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => void handleRunScriptRedo('copy')}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/45 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Save as New Copy
                    </button>
                    <button
                      type="button"
                      disabled={isRevisingScript}
                      onClick={() => setShowRedoPanel(false)}
                      className="px-3 py-2 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </section>
              )}

              {/* Read-Through Timer Rehearsal Bar */}
              {showRehearsal && (
                <section
                  aria-label="Read-through rehearsal timer"
                  className="bg-[#070B0E] border border-[#24353F] text-[#F1F5F6] rounded-lg p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1A2830] pb-3">
                    <div>
                      <div className="text-xs text-[#2BB3C0] font-mono">Live Spoken Rehearsal</div>
                      <div className="mt-0.5 font-mono text-2xl font-medium tabular-nums">
                        {elapsedSeconds}s{' '}
                        <span className="text-sm text-[#7D939E]">
                          / ~{scriptTargetSeconds}s target
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTimerRunning((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer"
                      >
                        {timerRunning ? (
                          <>
                            <Square className="w-3.5 h-3.5" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            Start Read
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTimerRunning(false);
                          setElapsedMs(0);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C6D4DB] border border-[#24353F] hover:bg-[#111B21] rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2.5 text-base leading-relaxed text-[#E2EBEE]">
                    {activeScript.timeline.map((beat) => (
                      <p key={beat.id}>
                        <span className="font-mono text-xs text-[#2BB3C0] mr-2">
                          [{beat.timeSegment}]
                        </span>
                        {beat.spokenScript ||
                          beat.voiceover ||
                          beat.actionAndLighting ||
                          beat.visualCue ||
                          beat.onScreenText}
                      </p>
                    ))}
                  </div>
                </section>
              )}

              {/* Goal & Target Length */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-3">
                  <label htmlFor="script-goal" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">
                    Episode Goal
                  </label>
                  <AutoResizeTextarea
                    id="script-goal"
                    rows={1}
                    value={activeScript.goal}
                    onChange={(e) => handleFieldChange('goal', e.target.value)}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div>
                  <label htmlFor="script-target-len" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">
                    Target Length
                  </label>
                  <input
                    id="script-target-len"
                    type="text"
                    value={activeScript.targetLength}
                    onChange={(e) => handleFieldChange('targetLength', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {VIDEO_LENGTH_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => handleFieldChange('targetLength', `~${sec} seconds`)}
                        className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border cursor-pointer transition-colors ${
                          scriptTargetSeconds === sec
                            ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28] font-semibold'
                            : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:border-[#2BB3C0]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 1. Studio & Visual Setup */}
              <section className="space-y-3">
                <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">
                  1. Studio & Visual Setup
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="studio-framing"
                      className="block text-xs font-semibold text-[#A2B3BC] mb-1.5"
                    >
                      Framing & Lighting
                    </label>
                    <AutoResizeTextarea
                      id="studio-framing"
                      rows={3}
                      value={activeScript.studioSetup.framingAndLighting}
                      onChange={(e) =>
                        handleStudioSetupChange('framingAndLighting', e.target.value)
                      }
                      className="w-full px-3 py-2.5 text-sm text-[#E2EBEE] bg-[#090F13] border border-[#24353F] rounded-md leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-broll"
                      className="block text-xs font-semibold text-[#A2B3BC] mb-1.5"
                    >
                      B-Roll Needed
                    </label>
                    <AutoResizeTextarea
                      id="studio-broll"
                      rows={3}
                      value={activeScript.studioSetup.bRollNeeded}
                      onChange={(e) => handleStudioSetupChange('bRollNeeded', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm text-[#E2EBEE] bg-[#090F13] border border-[#24353F] rounded-md leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>
                </div>
              </section>

              {/* 2. Opening On-Screen Text Hooks (0–5s) + Second-by-Second Timeline */}
              <section className="space-y-4">
                {activeFormat !== 'cinematic_visual' && (
                  <div
                    data-testid="text-hooks-picker"
                    className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-[#F1F5F6] flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-[#F28C28]" aria-hidden="true" />
                          <span>On-Screen Text Hook Alternatives (First 0–5s)</span>
                        </h2>
                      </div>
                      <button
                        type="button"
                        disabled={isGeneratingHooks}
                        onClick={() => void handleGenerateTextHooks()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isGeneratingHooks ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isGeneratingHooks
                            ? 'Generating...'
                            : activeScript.textHooks && activeScript.textHooks.length > 0
                              ? 'Refresh 6 Hook Styles'
                              : 'Generate 6 Hook Styles'}
                        </span>
                      </button>
                    </div>

                    {hooksError && (
                      <p role="alert" className="text-xs text-[#FCA5A5]">
                        {hooksError}
                      </p>
                    )}

                    {activeScript.textHooks && activeScript.textHooks.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {activeScript.textHooks.map((hook) => {
                          const currentBeatHook = (activeScript.timeline[0]?.onScreenText || '').trim().toLowerCase();
                          const isActive = currentBeatHook === hook.text.trim().toLowerCase();
                          const isCopied = copiedHookId === hook.id;
                          return (
                            <div
                              key={hook.id}
                              role="button"
                              tabIndex={0}
                              data-testid={`text-hook-card-${hook.id}`}
                              onClick={() => handleApplyTextHook(hook.text)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleApplyTextHook(hook.text);
                                }
                              }}
                              className={`p-3 text-left rounded-md border transition-colors cursor-pointer space-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2BB3C0] ${
                                isActive
                                  ? 'bg-[#13222B] border-[#F28C28]'
                                  : 'bg-[#0D1418] border-[#1E2E37] hover:border-[#2BB3C0]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[11px] font-mono uppercase tracking-wider truncate ${
                                    isActive ? 'text-[#F28C28] font-semibold' : 'text-[#2BB3C0]'
                                  }`}
                                >
                                  {hook.label}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {isActive && (
                                    <span className="text-[10px] font-mono text-[#F28C28]">
                                      Active
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    data-testid={`copy-hook-btn-${hook.id}`}
                                    title={isCopied ? 'Copied' : 'Copy hook'}
                                    aria-label="Copy hook"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleCopyTextHook(hook);
                                    }}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F28C28] ${
                                      isCopied
                                        ? 'text-[#34D399] bg-[#0B221B]'
                                        : 'text-[#6D828D] hover:text-[#F28C28] hover:bg-[#17242C]'
                                    }`}
                                  >
                                    {isCopied ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#34D399]" aria-hidden="true" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <Copy className="w-3 h-3" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </div>
                              <div className="text-xs font-semibold text-[#F1F5F6] leading-snug">
                                {hook.text}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-[#7D939E]">
                        Active Beat 1 text:{' '}
                        <span className="font-mono text-[#F1F5F6]">
                          {activeScript.timeline[0]?.onScreenText || 'Not set yet'}
                        </span>
                        . Click <span className="text-[#C6D4DB]">Generate 6 Hook Styles</span> for Controversial, Simple, Curious, Negative, Positive, and Story alternatives.
                      </p>
                    )}
                  </div>
                )}

                <div
                  data-tour="script-studio-timeline"
                  className="space-y-4"
                >
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">
                    {activeFormat === 'cinematic_visual'
                      ? '2. Second-by-Second Shot List & Camera Cue Timeline'
                      : activeFormat === 'voiceover_broll'
                        ? '2. Voiceover & B-Roll Timeline'
                        : activeFormat === 'custom_plan'
                          ? '2. Structured Production Plan & Blocks'
                          : '2. Second-by-Second Script & Visual Timeline'}
                  </h2>
                  <button
                    type="button"
                    onClick={handleAddBeat}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {activeFormat === 'cinematic_visual' ? 'Add Shot' : activeFormat === 'custom_plan' ? 'Add Block' : 'Add Beat'}
                  </button>
                </div>

                {/* Visual Pace Indicator — Beat-by-Beat Timing & Drag Detector */}
                {paceReport && paceReport.beats.length > 0 && (
                  <div
                    data-testid="script-pace-indicator"
                    className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Gauge
                          className={`w-4 h-4 shrink-0 ${
                            paceReport.draggingCount > 0
                              ? 'text-[#F87171]'
                              : paceReport.overallStatus === 'tight'
                                ? 'text-[#2BB3C0]'
                                : 'text-[#34D399]'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F1F5F6] flex flex-wrap items-center gap-2">
                            <span>Visual Pace Indicator</span>
                            <span
                              data-testid="pace-indicator-status"
                              className={`px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded border ${
                                paceReport.draggingCount > 0
                                  ? 'bg-[#261215] text-[#FCA5A5] border-[#EF4444]/50'
                                  : paceReport.overallStatus === 'tight'
                                    ? 'bg-[#0C2126] text-[#7DE3ED] border-[#2BB3C0]/45'
                                    : 'bg-[#0B221B] text-[#34D399] border-[#34D399]/45'
                              }`}
                            >
                              {paceReport.draggingCount > 0
                                ? `${paceReport.draggingCount} ${paceReport.draggingCount === 1 ? 'section' : 'sections'} dragging`
                                : paceReport.overallStatus === 'tight'
                                  ? 'Fast / Tight'
                                  : 'Locked Pace'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8CA0AB] mt-0.5">{paceReport.headline}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-[#A2B3BC]">
                        <span>
                          Est. <strong className="text-[#F1F5F6]">~{paceReport.totalEstimatedSeconds}s</strong> / {paceReport.targetSeconds}s
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            paceReport.hookEstimatedSeconds > 5.5
                              ? 'text-[#FCA5A5] font-semibold'
                              : 'text-[#34D399]'
                          }
                        >
                          Hook ~{paceReport.hookEstimatedSeconds}s
                        </span>
                      </div>
                    </div>

                    {/* Real-Time Draggable & Right-Edge Resizable Beat Pace Bar */}
                    <BeatTimelineBar
                      beats={paceReport.beats}
                      rawTimeline={activeScript.timeline}
                      targetSeconds={paceReport.targetSeconds}
                      totalEstimatedSeconds={paceReport.totalEstimatedSeconds}
                      focusedBeatId={focusedPaceBeatId}
                      onFocusBeat={handleFocusPaceBeat}
                      onReorderBeats={handleReorderBeats}
                      onResizeBeatDuration={handleResizeBeatDuration}
                    />

                    {/* Legend + Helper Caption */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3 text-[#8CA0AB]">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]/80 inline-block" />
                          Balanced
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#EF4444]/85 inline-block" />
                          Dragging (cut/split)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#2BB3C0]/80 inline-block" />
                          Tight / Punchy
                        </span>
                      </div>
                      <span
                        data-testid="beat-timeline-helper-caption"
                        className="text-[10px] font-mono text-[#6D828D]"
                      >
                        Click to jump · Drag segment to reorder · Drag right edge to adjust duration
                      </span>
                    </div>

                    {paceReport.draggingCount > 0 && (
                      <div
                        data-testid="pace-dragging-callout"
                        className="rounded-md bg-[#261215]/70 border border-[#EF4444]/35 px-3 py-2 space-y-1"
                      >
                        <div className="text-[11px] font-semibold text-[#FCA5A5]">
                          Sections dragging retention — tighten or add a visual pattern interrupt:
                        </div>
                        <ul className="space-y-0.5 text-xs text-[#FECACA]">
                          {paceReport.beats
                            .filter((b) => b.status === 'dragging')
                            .map((b) => (
                              <li key={b.beatId} className="flex flex-wrap items-baseline gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleFocusPaceBeat(b.beatId)}
                                  className="font-mono text-[11px] font-semibold text-[#F87171] hover:underline cursor-pointer"
                                >
                                  [{b.section} · ~{b.estimatedSeconds}s]
                                </button>
                                <span className="text-[#FDE2E2]">{b.reason} — {b.suggestion}</span>
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                </div>

                {/* Desktop Auto-Matched SFX Pack Bar */}
                <MatchedSfxPackBar
                  contentText={matchedSfxInput.contentText}
                  explicitCues={matchedSfxInput.explicitCues}
                  packTitle={matchedSfxInput.packTitle}
                  onOpenVault={onOpenSfxVault}
                  testIdPrefix="script-studio-matched-sfx"
                />

                {/* Desktop Attached Visual Notes Strip */}
                {activeProfileId && activeScript && onOpenImageNoteForScript && (
                  <AttachedVisualNotesStrip
                    profileId={activeProfileId}
                    targetType="script"
                    targetId={activeScript.id}
                    targetLabel={activeScript.title || 'Untitled Script'}
                    refreshKey={imageNotesRefreshKey}
                    onAddImageNote={() =>
                      onOpenImageNoteForScript(
                        activeScript.id,
                        activeScript.title || 'Untitled Script'
                      )
                    }
                    testIdPrefix="script-studio-visual-notes"
                  />
                )}

                {/* Adaptive Non-Destructive Script Studio Editor (Spoken Script · 2-Column Shoot Sheet · Shot List) */}
                <ScriptStudioAdaptiveEditor
                  script={activeScript}
                  activeView={adaptiveViewMode}
                  onChangeView={setAdaptiveViewMode}
                  onBeatFieldChange={handleBeatChange}
                  onAddBeat={handleAddBeat}
                  onRemoveBeat={handleRemoveBeat}
                  onRequestRewriteBeat={(beatId) => {
                    setRewriteError(null);
                    setRewriteInstruction('');
                    setRewritingBeatId((curr) => (curr === beatId ? null : beatId));
                  }}
                  rewritingBeatId={rewritingBeatId}
                  rewriteInstruction={rewriteInstruction}
                  onChangeRewriteInstruction={setRewriteInstruction}
                  onApplyRewriteBeat={handleRewriteBeat}
                  onCancelRewriteBeat={() => setRewritingBeatId(null)}
                  isRewriting={isRewriting}
                  rewriteError={rewriteError}
                  cameraGear={productionSettings.cameraGear}
                  focusedBeatId={focusedPaceBeatId}
                />

                {/* Legacy Table Fallback (hidden when adaptive view handles all 3 formats cleanly) */}
                {false && (
                <>
                {/* Mobile & Portrait Tablet Stacked Beat Cards (< lg — zero horizontal table clipping) */}
                <div className="lg:hidden space-y-3">
                  {activeScript.timeline.map((beat, idx) => {
                    const beatPace = beatPaceById.get(beat.id);
                    const isDragging = beatPace?.status === 'dragging';
                    const isFocused = focusedPaceBeatId === beat.id;
                    return (
                    <div
                      key={beat.id}
                      data-beat-id={beat.id}
                      data-beat-index={idx + 1}
                      className={`bg-[#090F13] border rounded-lg p-4 space-y-3 transition-colors ${
                        isFocused
                          ? 'border-[#F28C28] ring-1 ring-[#F28C28]/50'
                          : isDragging
                            ? 'border-[#EF4444]/55 border-l-4 border-l-[#EF4444]'
                            : 'border-[#1E2E37]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1A2830]">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="text-[11px] font-mono tabular-nums text-[#6D828D] shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            aria-label={`Time segment for ${beat.section}`}
                            value={beat.timeSegment}
                            onChange={(e) =>
                              handleBeatChange(beat.id, 'timeSegment', e.target.value)
                            }
                            className="w-24 px-2 py-1 font-mono text-xs tabular-nums text-[#8CA0AB] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                          <input
                            type="text"
                            aria-label="Beat section label"
                            value={beat.section}
                            onChange={(e) =>
                              handleBeatChange(beat.id, 'section', e.target.value)
                            }
                            className="min-w-0 flex-1 px-2 py-1 text-xs font-semibold text-[#2BB3C0] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRewriteError(null);
                              setRewriteInstruction('');
                              setRewritingBeatId((curr) => (curr === beat.id ? null : beat.id));
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] rounded cursor-pointer"
                          >
                            Rewrite
                          </button>
                          {activeScript.timeline.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Remove ${beat.section} beat`}
                              onClick={() => handleRemoveBeat(beat.id)}
                              className="p-1.5 text-[#6D828D] hover:text-[#F87171] rounded cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {beatPace && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                          <span
                            className={
                              beatPace.status === 'dragging'
                                ? 'text-[#FCA5A5] font-semibold'
                                : beatPace.status === 'tight'
                                  ? 'text-[#7DE3ED]'
                                  : beatPace.status === 'empty'
                                    ? 'text-[#6D828D]'
                                    : 'text-[#34D399]'
                            }
                          >
                            ~{beatPace.estimatedSeconds}s ({beatPace.wordCount}w) ·{' '}
                            {beatPace.status === 'dragging'
                              ? 'Dragging'
                              : beatPace.status === 'tight'
                                ? 'Tight'
                                : beatPace.status === 'empty'
                                  ? 'Empty'
                                  : 'Balanced'}
                          </span>
                          {beatPace.status === 'dragging' && (
                            <span className="text-[11px] font-sans text-[#FCA5A5]">
                              {beatPace.reason} — {beatPace.suggestion}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2.5">
                          {studioColumns.map((col) => {
                            const fieldVal = readBeatDynamicFieldValue(beat, col.key, activeFormat);
                            const isSpokenCol = col.key === 'spokenScript' || col.key === 'voiceover';
                            const injectedForBeat =
                              isSpokenCol &&
                              rhythmReviewReport?.scriptId === activeScript.id
                                ? rhythmReviewReport.byBeatId[beat.id] || []
                                : [];
                            return (
                            <div key={col.key}>
                              <label className="block text-[11px] font-semibold text-[#7D939E] mb-1">
                                {col.mobileLabel}
                              </label>
                              <AutoResizeTextarea
                                rows={col.multilineRows}
                                value={fieldVal}
                                placeholder={col.placeholder}
                                onChange={(e) =>
                                  handleDynamicBeatFieldChange(beat, col.key, e.target.value)
                                }
                                className={`w-full px-3 py-2 text-base sm:text-sm leading-relaxed bg-[#0D1418] border rounded-md focus:outline-none focus:border-[#2BB3C0] transition-colors ${
                                  injectedForBeat.length > 0 && rhythmReviewReport?.isFlashActive
                                    ? 'border-[#F28C28]/70 bg-[#17120A]'
                                    : 'border-[#24353F]'
                                } ${col.toneClass}`}
                              />
                              {injectedForBeat.length > 0 && (
                                <div
                                  data-testid={`beat-rhythm-highlight-${beat.id}`}
                                  className={`mt-1.5 rounded-md px-2.5 py-2 border text-xs leading-relaxed transition-colors duration-500 ${
                                    rhythmReviewReport?.isFlashActive
                                      ? 'bg-[#21180B] border-[#F28C28]/60 text-[#E2EBEE]'
                                      : 'bg-[#12161A] border-[#F28C28]/25 text-[#C6D4DB]'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] font-semibold">
                                      Added Rhythm
                                    </span>
                                    {injectedForBeat.map((item, rIdx) => (
                                      <span
                                        key={`${item.phrase}-${rIdx}`}
                                        className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#271C0D] text-[#FDE68A] border border-[#F28C28]/35"
                                        title={item.transitionType ? `Transition: ${item.transitionType}` : item.category}
                                      >
                                        {item.category}
                                      </span>
                                    ))}
                                  </div>
                                  <p className="text-[11px] leading-relaxed">
                                    {segmentTextWithRhythmHighlights(fieldVal, injectedForBeat).map(
                                      (seg, sIdx) =>
                                        seg.highlighted ? (
                                          <mark
                                            key={sIdx}
                                            className="bg-[#F28C28]/25 text-[#FDE68A] px-1 py-0.5 rounded border-b border-[#F28C28] font-semibold"
                                          >
                                            {seg.text}
                                          </mark>
                                        ) : (
                                          <React.Fragment key={sIdx}>{seg.text}</React.Fragment>
                                        )
                                    )}
                                  </p>
                                </div>
                              )}
                            </div>
                            );
                          })}
                        </div>

                        {rewritingBeatId === beat.id && (
                          <div className="pt-2 border-t border-[#1A2830] space-y-2">
                            <input
                              type="text"
                              value={rewriteInstruction}
                              onChange={(e) => setRewriteInstruction(e.target.value)}
                              placeholder={`How to rewrite "${beat.section}"?`}
                              className="w-full px-3 py-2 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleRewriteBeat(beat.id)}
                                disabled={isRewriting}
                                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] rounded-md cursor-pointer disabled:opacity-50"
                              >
                                {isRewriting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                {isRewriting ? 'Rewriting...' : 'Apply Rewrite'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRewritingBeatId(null)}
                                className="px-3 py-2 text-xs text-[#8CA0AB] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            {rewriteError && (
                              <p role="alert" className="text-xs text-[#FCA5A5]">
                                {rewriteError}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Desktop & Landscape Tablet Format-Adaptive Production Table (lg+) */}
                <div className="hidden lg:block overflow-x-auto border border-[#1E2E37] rounded-md">
                  <table data-testid="studio-timeline-table" data-production-format={activeFormat} className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-[#111B21] border-b border-[#1E2E37] text-xs font-semibold text-[#8CA0AB]">
                        <th className="py-2.5 px-2 w-[112px] min-w-[112px]">Time</th>
                        <th className="py-2.5 px-2 w-[136px] min-w-[136px]">Section &amp; Pace</th>
                        {studioColumns.map((col) => (
                          <th key={col.key} className={`py-2.5 px-2 ${col.minWidthClass}`}>
                            {col.label}
                          </th>
                        ))}
                        <th className="py-2.5 px-2 w-[92px] min-w-[92px] text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A2830]">
                      {activeScript.timeline.map((beat, idx) => {
                        const beatPace = beatPaceById.get(beat.id);
                        const isDragging = beatPace?.status === 'dragging';
                        const isFocused = focusedPaceBeatId === beat.id;
                        return (
                        <React.Fragment key={beat.id}>
                          <tr
                            data-beat-id={beat.id}
                            data-beat-index={idx + 1}
                            className={`align-top transition-colors ${
                              isFocused
                                ? 'bg-[#1D170E]'
                                : isDragging
                                  ? 'bg-[#1B0E11]'
                                  : idx % 2 === 1
                                    ? 'bg-[#0A1014]'
                                    : 'bg-[#0D1418]'
                            }`}
                          >
                            <td className="px-1.5 py-2">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] font-mono tabular-nums text-[#6D828D] shrink-0">
                                  #{idx + 1}
                                </span>
                                <input
                                  type="text"
                                  aria-label={`Time segment for ${beat.section}`}
                                  value={beat.timeSegment}
                                  onChange={(e) =>
                                    handleBeatChange(beat.id, 'timeSegment', e.target.value)
                                  }
                                  className="w-full px-1 py-1.5 font-mono text-xs tabular-nums text-[#8CA0AB] bg-transparent border border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:bg-[#090F13] rounded focus:outline-none"
                                />
                              </div>
                            </td>
                            <td className="px-1.5 py-2 space-y-1">
                              <input
                                type="text"
                                aria-label="Beat section label"
                                value={beat.section}
                                onChange={(e) =>
                                  handleBeatChange(beat.id, 'section', e.target.value)
                                }
                                className="w-full px-1.5 py-1.5 text-xs font-semibold text-[#2BB3C0] bg-transparent border border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:bg-[#090F13] rounded focus:outline-none"
                              />
                              {beat.referenceBeatLabel && (
                                <div
                                  data-testid={`beat-ref-label-${beat.id}`}
                                  title={`Mapped to reference video beat: ${beat.referenceBeatLabel}`}
                                  className="mx-1.5 inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#101C22] border border-[#24353F] text-[#9AB0BC] max-w-full truncate"
                                >
                                  Ref: {beat.referenceBeatLabel}
                                </div>
                              )}
                              {beatPace && (
                                <div
                                  data-testid={`beat-pace-badge-${beat.id}`}
                                  title={`${beatPace.reason} — ${beatPace.suggestion}`}
                                  className={`mx-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                                    beatPace.status === 'dragging'
                                      ? 'bg-[#261215] text-[#FCA5A5] border-[#EF4444]/50 font-semibold'
                                      : beatPace.status === 'tight'
                                        ? 'bg-[#0C2126] text-[#7DE3ED] border-[#2BB3C0]/40'
                                        : beatPace.status === 'empty'
                                          ? 'bg-[#111B21] text-[#6D828D] border-[#24353F]'
                                          : 'bg-[#0B221B] text-[#34D399] border-[#34D399]/40'
                                  }`}
                                >
                                  <span>~{beatPace.estimatedSeconds}s</span>
                                  <span>·</span>
                                  <span>
                                    {beatPace.status === 'dragging'
                                      ? 'Dragging'
                                      : beatPace.status === 'tight'
                                        ? 'Tight'
                                        : beatPace.status === 'empty'
                                          ? 'Empty'
                                          : 'Balanced'}
                                  </span>
                                </div>
                              )}
                            </td>
                            {studioColumns.map((col) => {
                              const fieldVal = readBeatDynamicFieldValue(beat, col.key, activeFormat);
                              const isSpokenCol = col.key === 'spokenScript' || col.key === 'voiceover';
                              const injectedForBeat =
                                isSpokenCol &&
                                rhythmReviewReport?.scriptId === activeScript.id
                                  ? rhythmReviewReport.byBeatId[beat.id] || []
                                  : [];
                              return (
                              <td key={col.key} className="p-2.5">
                                <AutoResizeTextarea
                                  rows={col.multilineRows}
                                  aria-label={`${col.label} for ${beat.section}`}
                                  placeholder={col.placeholder}
                                  value={fieldVal}
                                  onChange={(e) =>
                                    handleDynamicBeatFieldChange(beat, col.key, e.target.value)
                                  }
                                  className={`w-full px-2 py-1.5 text-xs sm:text-sm leading-relaxed rounded focus:outline-none transition-colors ${
                                    injectedForBeat.length > 0 && rhythmReviewReport?.isFlashActive
                                      ? 'bg-[#191309] border border-[#F28C28]/65 focus:border-[#F28C28]'
                                      : 'bg-transparent border border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:bg-[#090F13]'
                                  } ${col.toneClass}`}
                                />
                                {injectedForBeat.length > 0 && (
                                  <div
                                    data-testid={`beat-rhythm-highlight-desktop-${beat.id}`}
                                    className={`mt-1.5 rounded-md px-2.5 py-1.5 border text-[11px] leading-relaxed transition-colors duration-500 ${
                                      rhythmReviewReport?.isFlashActive
                                        ? 'bg-[#21180B] border-[#F28C28]/55 text-[#E2EBEE]'
                                        : 'bg-[#0F1418] border-[#F28C28]/25 text-[#B6C7D0]'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] font-semibold">
                                        Rhythm Beat
                                      </span>
                                      {injectedForBeat.map((item, rIdx) => (
                                        <span
                                          key={`${item.phrase}-${rIdx}`}
                                          className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#271C0D] text-[#FDE68A] border border-[#F28C28]/35"
                                          title={item.transitionType ? `${item.category} (${item.transitionType})` : item.category}
                                        >
                                          {item.category}
                                        </span>
                                      ))}
                                      <span className="text-[10px] font-mono text-[#7DE3ED]">
                                        112%–118% punch-in
                                      </span>
                                    </div>
                                    <p>
                                      {segmentTextWithRhythmHighlights(fieldVal, injectedForBeat).map(
                                        (seg, sIdx) =>
                                          seg.highlighted ? (
                                            <mark
                                              key={sIdx}
                                              className="bg-[#F28C28]/25 text-[#FDE68A] px-1 py-0.5 rounded border-b border-[#F28C28] font-semibold"
                                            >
                                              {seg.text}
                                            </mark>
                                          ) : (
                                            <React.Fragment key={sIdx}>{seg.text}</React.Fragment>
                                          )
                                      )}
                                    </p>
                                  </div>
                                )}
                              </td>
                              );
                            })}
                            <td className="p-2.5 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRewriteError(null);
                                    setRewriteInstruction('');
                                    setRewritingBeatId((curr) =>
                                      curr === beat.id ? null : beat.id
                                    );
                                  }}
                                  className="px-2 py-1 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] hover:bg-[#17242C] rounded cursor-pointer transition-colors"
                                >
                                  Rewrite
                                </button>
                                {activeScript.timeline.length > 1 && (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${beat.section} beat`}
                                    onClick={() => handleRemoveBeat(beat.id)}
                                    className="p-1 text-[#6D828D] hover:text-[#F87171] rounded cursor-pointer transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* Inline AI Beat Rewrite Row */}
                          {rewritingBeatId === beat.id && (
                            <tr className="bg-[#111B21]">
                              <td colSpan={3 + studioColumns.length} className="p-3">
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                  <input
                                    type="text"
                                    value={rewriteInstruction}
                                    onChange={(e) => setRewriteInstruction(e.target.value)}
                                    placeholder={`How should we rewrite "${beat.section}"? (e.g., Make the hook punchier using ${productionSettings.cameraGear || 'your camera setup'})`}
                                    className="flex-1 px-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleRewriteBeat(beat.id)}
                                      disabled={isRewriting}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer disabled:opacity-50"
                                    >
                                      {isRewriting && <Loader2 className="w-3 h-3 animate-spin" />}
                                      {isRewriting ? 'Rewriting...' : 'Apply Rewrite'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRewritingBeatId(null)}
                                      className="px-2.5 py-1.5 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                                {rewriteError && (
                                  <p role="alert" className="mt-1.5 text-xs text-[#FCA5A5]">
                                    {rewriteError}
                                  </p>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
                )}
              </section>

              {/* 3. Social Caption */}
              <section className="space-y-3 pt-2 border-t border-[#1A2830]">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">
                    {seriesModeEnabled
                      ? `3. Caption for Day ${activeScript.dayNumber}`
                      : '3. Social Caption (Instagram Ready)'}
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopyCaption}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer transition-colors"
                  >
                    {copiedCaption ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#34D399]" />
                        Copied Caption
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Caption
                      </>
                    )}
                  </button>
                </div>

                <InstagramCaptionToolbar
                  value={activeScript.caption}
                  onChange={(nextCaption) => handleFieldChange('caption', nextCaption)}
                  textareaRef={captionTextareaRef}
                  defaultHook={
                    activeScript.title?.trim() ||
                    activeScript.timeline[0]?.spokenScript?.trim() ||
                    activeScript.timeline[0]?.onScreenText?.trim() ||
                    ''
                  }
                  sourceBuildLabel="Build from Beats"
                  onBuildFromSource={() => extractPointsFromScript(activeScript)}
                  defaultListStyle={defaultCaptionListStyle}
                  savedCtas={savedCtas}
                  creatorHandle={creatorHandle}
                  testIdPrefix="script-ig-caption"
                />

                <label htmlFor="script-caption" className="sr-only">
                  Social caption
                </label>
                <AutoResizeTextarea
                  id="script-caption"
                  inputRef={captionTextareaRef}
                  rows={7}
                  value={activeScript.caption}
                  onChange={(e) => handleFieldChange('caption', e.target.value)}
                  className="w-full px-4 py-3 text-sm text-[#E2EBEE] leading-relaxed bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </section>

              {/* 3b. DaVinci Resolve · Gravity Edit Prompt */}
              <GravityEditPromptCard
                script={activeScript}
                effectiveTotalSeconds={paceReport?.totalEstimatedSeconds ?? 0}
                productionSettings={productionSettings}
                ultraEcoMode={ultraEcoMode}
                editingSoftware={editingSoftware}
                onUpdateScript={onUpdateScript}
                onUpdateProductionSettings={onUpdateProductionSettings}
              />

              {/* 4. Post-Publish Performance Log (Feeds wins back into AI) */}
              <PerformanceLogCard
                script={activeScript}
                existingLearning={activeScriptLearning}
                isAnalyzingWithAI={isAnalyzingScriptPerformance}
                analyzeError={scriptAnalysisError}
                onSavePerformanceLog={(log: ScriptPerformanceLog) => {
                  const hasRealMetrics =
                    Boolean(log.publishedReelUrl) ||
                    (log.views ?? 0) > 0 ||
                    (log.likes ?? 0) > 0 ||
                    (log.comments ?? 0) > 0 ||
                    (log.saves ?? 0) > 0 ||
                    (log.followersGained ?? 0) > 0;
                  onUpdateScript({
                    ...activeScript,
                    performanceLog: log,
                    productionStage: hasRealMetrics ? 'posted' : activeScript.productionStage,
                    updatedAt: new Date().toISOString(),
                  });
                }}
                onAnalyzeWithAI={
                  onAnalyzeScriptPerformance
                    ? async (log: ScriptPerformanceLog) => {
                        await onAnalyzeScriptPerformance({
                          sourceScriptId: activeScript.id,
                          title: activeScript.title || 'Analyzed Script',
                          scriptText: serializeScriptForPerformanceAnalysis(activeScript),
                          outcome: log.outcome,
                          views: log.views,
                          likes: log.likes,
                          saves: log.saves,
                          followersGained: log.followersGained,
                          creatorNotes: log.lesson || undefined,
                        });
                      }
                    : undefined
                }
              />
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
      <ScriptBriefInterviewModal
        isOpen={Boolean(studioBriefModalState?.isOpen)}
        mode={studioBriefModalState?.mode || 'from_scratch'}
        profileId={activeProfileId || 'default'}
        referenceReel={
          studioBriefModalState?.editingScript?.creativeBrief?.referenceReel || null
        }
        initialBrief={studioBriefModalState?.editingScript?.creativeBrief || null}
        onClose={() => setStudioBriefModalState(null)}
        onScriptGenerated={(rawScript) => {
          if (onSaveBriefScript) {
            onSaveBriefScript(rawScript, studioBriefModalState?.editingScript || null);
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
          onTogglePinRule={handleTogglePinRule}
          onEditRuleText={handleEditRuleText}
          onDeleteItem={(id) => handleDeletePlaybookItem(id)}
          onTogglePinExemplar={handleTogglePinExemplarItem}
        />
      )}

      {/* Subtle Dismissible AI Playbook Learning Toast */}
      {learningToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="playbook-learning-toast"
          className={`fixed bottom-4 right-4 left-4 md:left-auto md:max-w-md flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0F181D] border border-[#E89D3C]/45 shadow-2xl text-xs text-[#EEF4F7] ${LAYER_CLASS.TOAST_TOOLTIP}`}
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
              className="min-h-[36px] md:min-h-[26px] px-2.5 rounded-md font-semibold bg-[#E89D3C] text-[#080C0F] hover:bg-[#F3AB4B] cursor-pointer"
            >
              View
            </button>
            <button
              type="button"
              aria-label="Dismiss notification"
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
