import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Brain,
  CheckCircle2,
  Clapperboard,
  Download,
  Eye,
  Film,
  FolderPlus,
  History,
  Layers,
  Lightbulb,
  Link2,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  BrainstormIdea,
  ScriptBlueprint,
  ScriptLearningInsight,
  VideoAnalysisJobState,
  VideoAnalysisResult,
  VisualBlueprintScene,
} from '../types/script';
import {
  formatFileSizeLabel,
  MAX_VIDEO_UPLOAD_BYTES,
} from '../utils/scriptUtils';
import {
  ANALYZER_DOCK_GROUPS,
  AnalyzerDockGroupId,
  toggleDockGroup,
} from '../utils/studioDockUtils';
import { StudioBottomDock, StudioDockItem } from './StudioBottomDock';
import { VideoAnalyzerDockPanels } from './VideoAnalyzerDockPanels';
import { VisualBlueprintPanel } from './VisualBlueprintPanel';
import {
  AnalyzeScriptPerformanceInput,
  ScriptLearningAnalyzerSection,
} from './ScriptLearningAnalyzerSection';
import { ObsidianSelect } from './ObsidianSelect';
import { buildVideoAnalysisHistoryDisplayMap } from '../utils/videoAnalysisHistoryUtils';
import {
  resolveFullscreenShortcutAction,
  resolveWorkspaceFullscreenClasses,
} from '../utils/viewportUtils';
import type { VideoShieldMetadata } from '../utils/videoCompressionUtils';
import {
  extractSceneThumbnailsInBrowser,
  normalizeVisualBlueprintResult,
} from '../utils/visualBlueprintUtils';
import type { NextMoveActionChip } from '../utils/copilotAgentUtils';
import type { EditingSoftwareOption } from '../types/creatorPersonalization';
import {
  buildNleProjectFromVideoAnalysis,
  generateEdl,
  generateResolveCsvMarkers,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

export interface AnalyzedLinkMetadata {
  platform: 'instagram' | 'tiktok' | 'youtube';
  shortcode: string | null;
  canonicalUrl: string;
  creatorHandle: string;
  title: string;
  caption?: string;
  views: number | null;
  views_updated_at?: string | null;
  likeCount: number;
  commentCount: number;
  durationLabel?: string;
  thumbnailUrl?: string;
  videoPreviewUrl?: string;
}

interface VideoAnalyzerViewProps {
  selectedFile: File | null;
  previewUrl: string | null;
  linkMetadata?: AnalyzedLinkMetadata | null;
  videoMetadata?: VideoShieldMetadata | null;
  highDetail?: boolean;
  onHighDetailChange?: (next: boolean) => void;
  brandNotes: string;
  targetSeconds: number;
  jobState: VideoAnalysisJobState | null;
  analysis: VideoAnalysisResult | null;
  savedAnalyses?: VideoAnalysisResult[];
  onSelectSavedAnalysis?: (item: VideoAnalysisResult) => void;
  onDeleteSavedAnalysis?: (analysisId: string) => void;
  onLoadDemoSample?: () => void;
  error: string | null;
  onFilePicked: (file: File | null) => void;
  onClearFile: () => void;
  onBrandNotesChange: (notes: string) => void;
  onTargetSecondsChange: (sec: number) => void;
  onStartAnalysis: (options?: { forceRefresh?: boolean }) => Promise<void>;
  onAnalyzeFromLink?: (url: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  onDraftFromIdea: (idea: BrainstormIdea, targetSeconds: number, sourceNotes: string) => Promise<void>;
  onSendIdeaToBrainstorm: (idea: BrainstormIdea, targetSeconds: number) => void;
  draftingIdeaId: string | null;
  scripts?: ScriptBlueprint[];
  scriptLearnings?: ScriptLearningInsight[];
  isAnalyzingScriptPerformance?: boolean;
  scriptAnalysisError?: string | null;
  ultraEcoMode?: boolean;
  onAnalyzeScriptPerformance?: (input: AnalyzeScriptPerformanceInput) => Promise<void>;
  onToggleScriptLearningActive?: (learningId: string) => void;
  onDeleteScriptLearning?: (learningId: string) => void;
  analyzerMode?: 'video' | 'script-learning';
  onChangeAnalyzerMode?: (mode: 'video' | 'script-learning') => void;
  onClonePacingToStoryboard?: (analysis: VideoAnalysisResult, customTopic?: string) => void;
  onClonePacingToScript?: (analysis: VideoAnalysisResult, customTopic?: string) => void;
  aiBoards?: Array<{ id: string; title: string; groups: Array<{ id: string; title: string }> }>;
  activeAiBoardId?: string;
  onTransferToBoard?: (payload: {
    boardId: string;
    groupId?: string;
    newGroupTitle?: string;
    openChat?: boolean;
    analysis: VideoAnalysisResult | null;
    videoFile: File | null;
    previewUrl: string | null;
  }) => Promise<void> | void;
  onTransferToNotes?: (analysis: VideoAnalysisResult | null, videoFile: File | null) => void;
  onTransferToCopilot?: (analysis: VideoAnalysisResult | null, videoFile: File | null) => void;
  onUpdateAnalysis?: (updated: VideoAnalysisResult) => void;
  onImportBlueprintToBoard?: (analysis: VideoAnalysisResult) => Promise<void> | void;
  onSendBlueprintToFilmingMode?: (
    analysis: VideoAnalysisResult,
    orderMode: 'chronological' | 'setup-grouped'
  ) => void;
  onTriggerBlueprintNextMoveChip?: (
    chip: NextMoveActionChip,
    analysis: VideoAnalysisResult
  ) => void;
  creatorCameraGear?: string;
  editingSoftware?: EditingSoftwareOption;
}

export const VideoAnalyzerView: React.FC<VideoAnalyzerViewProps> = ({
  selectedFile,
  previewUrl,
  linkMetadata = null,
  videoMetadata = null,
  highDetail = false,
  onHighDetailChange,
  brandNotes,
  targetSeconds,
  jobState,
  analysis,
  savedAnalyses = [],
  onSelectSavedAnalysis,
  onDeleteSavedAnalysis,
  onLoadDemoSample,
  error,
  onFilePicked,
  onClearFile,
  onBrandNotesChange,
  onTargetSecondsChange,
  onStartAnalysis,
  onAnalyzeFromLink,
  onDraftFromIdea,
  onSendIdeaToBrainstorm,
  draftingIdeaId,
  scripts = [],
  scriptLearnings = [],
  isAnalyzingScriptPerformance = false,
  scriptAnalysisError = null,
  ultraEcoMode = true,
  onAnalyzeScriptPerformance,
  onToggleScriptLearningActive,
  onDeleteScriptLearning,
  analyzerMode: controlledMode,
  onChangeAnalyzerMode,
  onClonePacingToStoryboard,
  onClonePacingToScript,
  aiBoards = [],
  activeAiBoardId,
  onTransferToBoard,
  onTransferToNotes,
  onTransferToCopilot,
  onUpdateAnalysis,
  onImportBlueprintToBoard,
  onSendBlueprintToFilmingMode,
  onTriggerBlueprintNextMoveChip,
  creatorCameraGear = '',
  editingSoftware,
}) => {
  useRequireNamespace('visual');
  const { t, language } = useLanguage();
  const [internalMode, setInternalMode] = useState<'video' | 'script-learning'>('video');
  const analyzerMode = controlledMode ?? internalMode;
  const setAnalyzerMode = (next: 'video' | 'script-learning') => {
    setInternalMode(next);
    onChangeAnalyzerMode?.(next);
  };

  const [isDragging, setIsDragging] = useState(false);
  const [activeDockGroup, setActiveDockGroup] = useState<AnalyzerDockGroupId | null>(null);
  const [isTallTray, setIsTallTray] = useState(false);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [showToolbarLinkInput, setShowToolbarLinkInput] = useState(false);
  const [historyFilterQuery, setHistoryFilterQuery] = useState('');
  const [headerMoreOpen, setHeaderMoreOpen] = useState(false);
  const headerMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!headerMoreOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (headerMoreRef.current && !headerMoreRef.current.contains(e.target as Node)) {
        setHeaderMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [headerMoreOpen]);

  const handleSubmitLinkAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = linkUrlInput.trim();
    if (!cleaned || !onAnalyzeFromLink || isRunning) return;
    setDismissedNotice(false);
    await onAnalyzeFromLink(cleaned);
    setShowToolbarLinkInput(false);
  };

  // Transfer Video + AI Analysis Modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferDest, setTransferDest] = useState<'board-group' | 'board-chat' | 'notes' | 'copilot'>('board-group');
  const [selectedBoardId, setSelectedBoardId] = useState<string>(
    activeAiBoardId || aiBoards[0]?.id || ''
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [newGroupName, setNewGroupName] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferDoneMsg, setTransferDoneMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (analyzerMode !== 'video') {
      setIsFullscreen(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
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
        isFullscreen,
        transferModalOpen
      );
      if (action === 'enter') {
        event.preventDefault();
        setIsFullscreen(true);
      } else if (action === 'exit') {
        event.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [analyzerMode, isFullscreen, transferModalOpen]);

  useEffect(() => {
    if (!selectedBoardId && (activeAiBoardId || aiBoards[0]?.id)) {
      setSelectedBoardId(activeAiBoardId || aiBoards[0]?.id || '');
    }
  }, [activeAiBoardId, aiBoards, selectedBoardId]);

  const activeTargetBoard = useMemo(
    () => aiBoards.find((b) => b.id === selectedBoardId) || aiBoards[0] || null,
    [aiBoards, selectedBoardId]
  );

  const handleConfirmTransfer = async () => {
    if (isTransferring) return;
    setIsTransferring(true);
    try {
      if (transferDest === 'notes') {
        onTransferToNotes?.(analysis, selectedFile);
        setTransferDoneMsg('Transferred video & AI analysis to Idea Notes tab!');
      } else if (transferDest === 'copilot') {
        onTransferToCopilot?.(analysis, selectedFile);
        setTransferDoneMsg('Loaded video & AI analysis into YouTuMax AI Agent!');
      } else if (activeTargetBoard && onTransferToBoard) {
        await onTransferToBoard({
          boardId: activeTargetBoard.id,
          groupId: selectedGroupId && selectedGroupId !== '__new__' ? selectedGroupId : undefined,
          newGroupTitle: selectedGroupId === '__new__' ? newGroupName.trim() || 'Analyzed Videos' : undefined,
          openChat: transferDest === 'board-chat',
          analysis,
          videoFile: selectedFile,
          previewUrl,
        });
        setTransferDoneMsg(
          transferDest === 'board-chat'
            ? `Transferred to "${activeTargetBoard.title}" & opened YouTuMax AI Agent!`
            : `Transferred video + AI analysis into "${activeTargetBoard.title}"!`
        );
      }
      setTransferModalOpen(false);
      setTimeout(() => setTransferDoneMsg(null), 3200);
    } finally {
      setIsTransferring(false);
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prevAnalysisIdRef = useRef<string | null>(analysis?.id ?? null);
  const attemptedExtractionRef = useRef<Set<string>>(new Set());

  const [blueprintTab, setBlueprintTab] = useState<'blueprint' | 'critique'>('blueprint');
  const [attachedFrameFile, setAttachedFrameFile] = useState<File | null>(null);
  const [attachedFramePreviewUrl, setAttachedFramePreviewUrl] = useState<string | null>(null);
  const [isExtractingFrames, setIsExtractingFrames] = useState(false);
  const [frameProgress, setFrameProgress] = useState<{ completed: number; total: number } | null>(
    null
  );
  const [frameExtractionError, setFrameExtractionError] = useState<string | null>(null);
  const [activeCutRange, setActiveCutRange] = useState<{
    sceneNumber: number;
    startSec: number;
    endSec: number;
  } | null>(null);

  const normalizedAnalysis = useMemo(
    () => (analysis ? normalizeVisualBlueprintResult(analysis) : null),
    [analysis]
  );

  const effectiveVideoPreviewUrl = attachedFramePreviewUrl || previewUrl;

  useEffect(() => {
    const nextId = analysis?.id ?? null;
    if (nextId !== prevAnalysisIdRef.current) {
      setActiveDockGroup(null);
      setDismissedNotice(false);
      setBlueprintTab('blueprint');
      setActiveCutRange(null);
      setFrameExtractionError(null);
      if (!nextId) {
        setIsExtractingFrames(false);
        setFrameProgress(null);
        attemptedExtractionRef.current.clear();
      }
    }
    prevAnalysisIdRef.current = nextId;
  }, [analysis?.id]);

  useEffect(() => {
    return () => {
      if (attachedFramePreviewUrl) {
        URL.revokeObjectURL(attachedFramePreviewUrl);
      }
    };
  }, [attachedFramePreviewUrl]);

  useEffect(() => {
    // Whenever a new file is selected or cleared, wipe transient playback/extraction state immediately
    setActiveCutRange(null);
    setFrameExtractionError(null);
    setIsExtractingFrames(false);
    setFrameProgress(null);
    attemptedExtractionRef.current.clear();
    if (selectedFile && attachedFramePreviewUrl) {
      URL.revokeObjectURL(attachedFramePreviewUrl);
      setAttachedFramePreviewUrl(null);
      setAttachedFrameFile(null);
    }
  }, [selectedFile, attachedFramePreviewUrl]);

  // Automatic $0 Client-Side Canvas Visual Frame Extraction
  useEffect(() => {
    if (!normalizedAnalysis || !onUpdateAnalysis) return;
    const scenes = normalizedAnalysis.scenes || [];
    if (scenes.length === 0) return;
    const missingThumbs = scenes.some((sc) => !sc.thumbnailDataUrl);
    if (!missingThumbs) return;

    const sourceFile = attachedFrameFile || selectedFile || null;
    const sourceUrl = attachedFramePreviewUrl || previewUrl || null;
    if (!sourceFile && !sourceUrl) return;

    const extractionKey = `${normalizedAnalysis.id}::${
      sourceFile ? `${sourceFile.name}:${sourceFile.size}` : sourceUrl || ''
    }`;
    if (attemptedExtractionRef.current.has(extractionKey)) return;
    attemptedExtractionRef.current.add(extractionKey);

    let cancelled = false;
    setIsExtractingFrames(true);
    setFrameExtractionError(null);
    setFrameProgress({ completed: 0, total: scenes.length });

    void extractSceneThumbnailsInBrowser({
      file: sourceFile,
      srcUrl: sourceFile ? undefined : sourceUrl,
      scenes,
      onProgress: (completed, total) => {
        if (!cancelled) {
          setFrameProgress({ completed, total });
        }
      },
    })
      .then((enrichedScenes) => {
        if (cancelled) return;
        const extractedAny = enrichedScenes.some((sc) => Boolean(sc.thumbnailDataUrl));
        if (extractedAny) {
          onUpdateAnalysis({
            ...normalizedAnalysis,
            scenes: enrichedScenes,
          });
        } else if (!sourceFile && sourceUrl) {
          setFrameExtractionError(
            'Could not extract frames directly from remote video stream. Attach the local MP4/MOV file to generate crisp scene stills.'
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFrameExtractionError(
            'Frame extraction paused — attach a local MP4/MOV clip to capture scene thumbnails.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsExtractingFrames(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    normalizedAnalysis,
    attachedFrameFile,
    attachedFramePreviewUrl,
    selectedFile,
    previewUrl,
    onUpdateAnalysis,
  ]);

  useEffect(() => {
    if (error) setDismissedNotice(false);
  }, [error]);

  const activeLearningsCount = scriptLearnings.filter((l) => l.activeForAI !== false).length;

  const isRunning = Boolean(
    jobState &&
      (jobState.status === 'uploading' ||
        jobState.status === 'uploading_to_ai' ||
        jobState.status === 'processing_video' ||
        jobState.status === 'analyzing')
  );

  const handleSeekVideoTo = (seconds: number) => {
    const el = videoRef.current;
    if (!el) return;
    try {
      setActiveCutRange(null);
      el.currentTime = Math.max(0, seconds);
      void el.play().catch(() => {});
    } catch {
      // ignore if media not yet loaded
    }
  };

  const handlePlaySceneCut = (scene: VisualBlueprintScene) => {
    const el = videoRef.current;
    setActiveCutRange({
      sceneNumber: scene.sceneNumber,
      startSec: scene.startSec,
      endSec: scene.endSec,
    });
    if (!el) return;
    try {
      el.currentTime = Math.max(0, scene.startSec);
      void el.play().catch(() => {});
    } catch {
      // ignore
    }
  };

  const handleStopSceneCut = () => {
    setActiveCutRange(null);
    const el = videoRef.current;
    if (!el) return;
    try {
      el.pause();
    } catch {
      // ignore
    }
  };

  const handleAttachVideoForFrames = (file: File) => {
    if (attachedFramePreviewUrl) {
      URL.revokeObjectURL(attachedFramePreviewUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setAttachedFrameFile(file);
    setAttachedFramePreviewUrl(nextUrl);
    setFrameExtractionError(null);
  };

  const analyzerDockItems: readonly StudioDockItem<AnalyzerDockGroupId>[] = useMemo(() => {
    const iconMap: Record<AnalyzerDockGroupId, React.ReactNode> = {
      setup: <Upload className="w-4 h-4" />,
      hooks: <Zap className="w-4 h-4" />,
      pacing: <Activity className="w-4 h-4" />,
      shots: <Layers className="w-4 h-4" />,
      adapt: <Target className="w-4 h-4" />,
      ideas: <Lightbulb className="w-4 h-4" />,
      history: <History className="w-4 h-4" />,
    };
    return ANALYZER_DOCK_GROUPS.map((g) => ({
      ...g,
      icon: iconMap[g.id],
      badge:
        g.id === 'shots'
          ? analysis?.shotByShot.length ?? null
          : g.id === 'ideas'
            ? analysis?.adaptedIdeas.length ?? null
            : g.id === 'history'
              ? savedAnalyses.length > 0
                ? savedAnalyses.length
                : null
              : null,
      hasActivityDot:
        (g.id === 'hooks' && Boolean(analysis)) ||
        (g.id === 'setup' && isRunning),
    }));
  }, [analysis, savedAnalyses.length, isRunning]);

  const renderModeSwitcher = (compact: boolean) => (
    <div
      className="inline-flex items-center bg-[#111215] border border-[#191a1f] rounded-lg p-0.5 shrink-0 max-w-full"
      role="tablist"
      aria-label={t('visual:videoAnalyzer.analyzerTools')}
    >
      <button
        type="button"
        role="tab"
        aria-selected={analyzerMode === 'video'}
        data-testid="analyzer-tab-video"
        onClick={() => setAnalyzerMode('video')}
        className={`inline-flex items-center gap-1.5 ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
        } font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          analyzerMode === 'video'
            ? 'bg-[#ffffff] text-[#08090a]'
            : 'text-[#8a8f98] hover:text-[#f7f8f8]'
        }`}
      >
        <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="sm:hidden">{t('visual:videoAnalyzer.video')}</span>
        <span className="hidden sm:inline">{t('visual:videoAnalyzer.videoReverseEngineer')}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={analyzerMode === 'script-learning'}
        data-testid="analyzer-tab-script-learning"
        onClick={() => setAnalyzerMode('script-learning')}
        className={`inline-flex items-center gap-1.5 ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
        } font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          analyzerMode === 'script-learning'
            ? 'bg-[#ffffff] text-[#08090a]'
            : 'text-[#8a8f98] hover:text-[#f7f8f8]'
        }`}
      >
        <Brain className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="sm:hidden">{t('visual:videoAnalyzer.scriptLab')}</span>
        <span className="hidden sm:inline">{t('visual:videoAnalyzer.scriptLearningLab')}</span>
        {activeLearningsCount > 0 && (
          <span
            className={`ml-0.5 px-1 py-0.25 text-[10px] font-mono tabular-nums rounded ${
              analyzerMode === 'script-learning'
                ? 'bg-[#08090a]/15 text-[#08090a]'
                : 'bg-[#22c55e]/15 text-[#22c55e] border border-[#22c55e]/35'
            }`}
          >
            {activeLearningsCount}
          </span>
        )}
      </button>
    </div>
  );

  // Script Learning Lab keeps a compact single-row header so the workspace starts above the fold
  if (analyzerMode === 'script-learning') {
    return (
      <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-3 sm:py-5 space-y-4 sm:space-y-5 overflow-x-hidden">
        <section className="border-b border-[#191a1f] pb-3 sm:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[11px] font-mono text-[#38bdf8] truncate">{t('visual:videoAnalyzer.aiScriptLearningLabSelf')}</p>
              <h1 className="font-display text-lg sm:text-2xl font-bold text-[#f7f8f8] leading-tight truncate">{t('visual:videoAnalyzer.teachTheAiWhatWorks')}</h1>
            </div>
            {renderModeSwitcher(true)}
          </div>
        </section>

        <ScriptLearningAnalyzerSection
          scripts={scripts}
          learnings={scriptLearnings}
          isAnalyzing={isAnalyzingScriptPerformance}
          error={scriptAnalysisError}
          ultraEcoMode={ultraEcoMode}
          onAnalyzeScript={
            onAnalyzeScriptPerformance ??
            (async () => {
              /* noop */
            })
          }
          onToggleLearningActive={onToggleScriptLearningActive ?? (() => {})}
          onDeleteLearning={onDeleteScriptLearning ?? (() => {})}
        />
      </div>
    );
  }

  // Video Reverse-Engineer Studio: CapCut-style Always-Visible Monitor + Categorized Bottom Dock
  return (
    <div
      data-testid="video-analyzer-studio"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={resolveWorkspaceFullscreenClasses(
        isFullscreen,
        'flex-1 min-h-0 flex flex-col overflow-hidden bg-[#060A0D]',
        'bg-[#060A0D]'
      )}
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        id="video-upload-input"
        type="file"
        disabled={isRunning}
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mov,.mp4,.webm,.m4v"
        className="sr-only"
        onChange={(e) => {
          onFilePicked(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />

      {/* Single-Row Slim Flat Obsidian Top Bar (zero wrapping on desktop & 390x844 mobile) */}
      <div
        data-testid="analyzer-compact-topbar"
        className="shrink-0 px-3 sm:px-4 py-1.5 border-b border-[#191a1f] bg-[#08090a] flex items-center justify-between gap-2 min-w-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto">
          {normalizedAnalysis ? (
            <>
              <button
                type="button"
                data-testid="analyzer-back-to-history-btn"
                onClick={onClearFile}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] text-xs font-medium text-[#d0d6e0] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span className="hidden sm:inline">{t('visual:videoAnalyzer.newHistory')}</span>
              </button>

              <span className="hidden xl:inline-block text-xs font-semibold text-[#f7f8f8] truncate max-w-[220px]">
                {selectedFile?.name || normalizedAnalysis.fileName}
              </span>

              {/* Compact Visual Blueprint | Critique & Hook switch (1-row on mobile & desktop) */}
              <div
                role="tablist"
                aria-label={t('visual:videoAnalyzer.breakdownViews')}
                className="inline-flex items-center bg-[#111215] border border-[#191a1f] rounded-lg p-0.5 shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={blueprintTab === 'blueprint'}
                  data-testid="analyzer-topbar-tab-blueprint"
                  onClick={() => setBlueprintTab('blueprint')}
                  className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    blueprintTab === 'blueprint'
                      ? 'bg-[#191a1f] text-[#f7f8f8] border border-white/[0.12]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8] border border-transparent'
                  }`}
                >
                  <Clapperboard className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span className="hidden sm:inline">{t('visual:videoAnalyzer.visualBlueprint')}</span>
                  <span className="font-mono text-[10px] opacity-80">
                    {normalizedAnalysis.scenes?.length ?? normalizedAnalysis.shotByShot.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={blueprintTab === 'critique'}
                  data-testid="analyzer-topbar-tab-critique"
                  onClick={() => setBlueprintTab('critique')}
                  className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    blueprintTab === 'critique'
                      ? 'bg-[#191a1f] text-[#f7f8f8] border border-white/[0.12]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8] border border-transparent'
                  }`}
                >
                  <Target className="w-3.5 h-3.5 text-[#8b5cf6]" />
                  <span className="hidden sm:inline">{t('visual:videoAnalyzer.critiqueAmpHook')}</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="analyzer-tab-script-learning"
                onClick={() => setAnalyzerMode('script-learning')}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Brain className="w-3.5 h-3.5 text-[#8b5cf6]" />
                <span>{t('visual:videoAnalyzer.scriptLab')}</span>
              </button>
            </>
          ) : (
            renderModeSwitcher(true)
          )}
        </div>

        {/* Grouped Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {normalizedAnalysis ? (
            <>
              {(onTransferToBoard || onTransferToNotes || onTransferToCopilot) && (
                <button
                  type="button"
                  data-testid="analyzer-transfer-btn"
                  onClick={() => {
                    if (activeTargetBoard && !selectedGroupId && activeTargetBoard.groups[0]) {
                      setSelectedGroupId(activeTargetBoard.groups[0].id);
                    }
                    setTransferModalOpen(true);
                  }}
                  className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] text-xs font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>{t('visual:videoAnalyzer.sendToBoard')}</span>
                </button>
              )}

              {onSendBlueprintToFilmingMode && (
                <button
                  type="button"
                  data-testid="analyzer-topbar-filming-btn"
                  onClick={() => onSendBlueprintToFilmingMode(normalizedAnalysis, 'chronological')}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Clapperboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('visual:videoAnalyzer.filmingMode')}</span>
                </button>
              )}

              {/* Grouped More / Export Dropdown (absorbs secondary header tools cleanly on mobile & desktop) */}
              <div ref={headerMoreRef} className="relative">
                <button
                  type="button"
                  data-testid="analyzer-header-more-btn"
                  aria-expanded={headerMoreOpen}
                  aria-label={t('visual:videoAnalyzer.export')}
                  onClick={() => setHeaderMoreOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('visual:videoAnalyzer.export')}</span>
                </button>

                {headerMoreOpen && (
                  <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[#111215] border border-white/[0.12] shadow-2xl py-1.5 z-40">
                    {(onTransferToBoard || onTransferToNotes || onTransferToCopilot) && (
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMoreOpen(false);
                          if (activeTargetBoard && !selectedGroupId && activeTargetBoard.groups[0]) {
                            setSelectedGroupId(activeTargetBoard.groups[0].id);
                          }
                          setTransferModalOpen(true);
                        }}
                        className="md:hidden w-full px-3 py-2 text-left text-xs text-[#f7f8f8] hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5 text-[#38bdf8]" />
                        <span>{t('visual:videoAnalyzer.sendToBoard')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMoreOpen(false);
                        setAnalyzerMode('script-learning');
                      }}
                      className="lg:hidden w-full px-3 py-2 text-left text-xs text-[#f7f8f8] hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
                    >
                      <Brain className="w-3.5 h-3.5 text-[#8b5cf6]" />
                      <span>{t('visual:videoAnalyzer.scriptLab')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const project = buildNleProjectFromVideoAnalysis(normalizedAnalysis, 30);
                        const slug = sanitizeDownloadFilename((normalizedAnalysis.fileName || 'video-blueprint').replace(/\.[^.]+$/, ''), 'video-blueprint', 48, '_');
                        triggerTextFileDownload(
                          `${slug || 'blueprint'}_YouTuMax.edl`,
                          generateEdl(project),
                          'text/plain;charset=utf-8'
                        );
                        setHeaderMoreOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{t('visual:videoAnalyzer.exportEdlPremiereResolve')}</span>
                    </button>
                    {editingSoftware === 'DaVinci Resolve' && (
                      <button
                        type="button"
                        onClick={() => {
                          const project = buildNleProjectFromVideoAnalysis(normalizedAnalysis, 30);
                          const slug = sanitizeDownloadFilename((normalizedAnalysis.fileName || 'video-blueprint').replace(/\.[^.]+$/, ''), 'video-blueprint', 48, '_');
                          triggerTextFileDownload(
                            `${slug || 'blueprint'}_ResolveMarkers.csv`,
                            generateResolveCsvMarkers(project),
                            'text/csv;charset=utf-8'
                          );
                          setHeaderMoreOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{t('visual:videoAnalyzer.exportResolveCsvMarkers')}</span>
                      </button>
                    )}
                    {(selectedFile || linkMetadata?.canonicalUrl) && (
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => {
                          setHeaderMoreOpen(false);
                          if (selectedFile) {
                            void onStartAnalysis({ forceRefresh: true });
                          } else if (linkMetadata?.canonicalUrl && onAnalyzeFromLink) {
                            void onAnalyzeFromLink(linkMetadata.canonicalUrl, { forceRefresh: true });
                          }
                        }}
                        className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{t('visual:videoAnalyzer.reRunFreshAnalysis')}</span>
                      </button>
                    )}
                    {onAnalyzeFromLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowToolbarLinkInput((v) => !v);
                          setHeaderMoreOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{t('visual:videoAnalyzer.analyzeAnotherLink')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setIsFullscreen((prev) => !prev);
                        setHeaderMoreOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2 cursor-pointer border-t border-white/[0.08] mt-1 pt-2"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5 text-zinc-400" />
                      )}
                      <span>{isFullscreen ? t('visual:auto.exitFullscreen') : t('visual:auto.fullscreenModeF')}</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              data-testid="analyzer-fullscreen-btn"
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? t('visual:auto.exitFullscreenVideoAnalyzer') : t('visual:auto.enterFullscreenVideoAnalyzer')}
              title={isFullscreen ? t('visual:auto.exitFullscreenEscF') : t('visual:auto.fullscreenAnalyzerModeF')}
              onClick={() => setIsFullscreen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap transition-colors ${
                isFullscreen
                  ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                  : 'text-[#d0d6e0] bg-[#111215] hover:bg-[#191a1f] border-[#191a1f]'
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-[#38bdf8]" />
              )}
              <span className="hidden sm:inline">{isFullscreen ? t('visual:storyboardStudio.exit') : t('visual:photoCarousel.full')}</span>
            </button>
          )}
        </div>
      </div>

      {videoMetadata?.isOverDurationWarning && (
        <div
          data-testid="analyzer-duration-warning-banner"
          role="status"
          className="shrink-0 px-3 sm:px-4 py-1.5 border-b border-sky-500/35 bg-sky-500/10 flex items-center gap-2 text-xs text-sky-200"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
          <span>{t('visual:videoAnalyzer.videoIsOver3Minutes')}{Math.round(videoMetadata.durationSec)}{t('visual:videoAnalyzer.sLongClipsUseSignificantly')}</span>
        </div>
      )}

      {showToolbarLinkInput && onAnalyzeFromLink && (
        <form
          onSubmit={(e) => void handleSubmitLinkAnalysis(e)}
          className="shrink-0 px-3 sm:px-4 py-2 border-b border-white/[0.08] bg-[#0B0E14] flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[200px]">
            <Link2 className="w-3.5 h-3.5 text-[#38bdf8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              aria-label={t('visual:videoAnalyzer.pasteInstagramReelTiktokOr')}
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="https://www.instagram.com/reel/... (paste public Reel or Short URL)"
              className="w-full min-h-[36px] pl-9 pr-3 py-1 rounded-lg border border-white/[0.10] bg-[#07090D] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#38bdf8]/50"
            />
          </div>
          <button
            type="submit"
            disabled={isRunning || !linkUrlInput.trim()}
            className="min-h-[36px] px-3.5 py-1 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{t('visual:videoAnalyzer.analyzeLink')}</span>
          </button>
        </form>
      )}

      {linkMetadata && normalizedAnalysis && (
        <div
          data-testid="analyzer-link-metadata-bar"
          className="shrink-0 px-3 sm:px-4 py-1 border-b border-[#191a1f] bg-[#08090a] flex items-center justify-between gap-2 text-[11px] min-w-0 overflow-hidden"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="px-1.5 py-0.5 rounded bg-[#fb7185]/15 border border-[#fb7185]/35 text-[#fb7185] font-mono text-[10px] uppercase shrink-0">
              {linkMetadata.platform}
            </span>
            {linkMetadata.creatorHandle && (
              <span className="font-mono text-[#38bdf8] font-semibold shrink-0">{linkMetadata.creatorHandle}</span>
            )}
            <span className="text-[#d0d6e0] truncate min-w-0">{linkMetadata.title}</span>
          </div>
          <div className="flex items-center gap-2.5 font-mono text-[11px] text-[#8a8f98] shrink-0">
            {typeof linkMetadata.views === 'number' && linkMetadata.views > 0 && (
              <span data-testid="analyzer-link-views" className="inline-flex items-center gap-1 text-[#f7f8f8] font-semibold">
                <Eye className="w-3 h-3 text-[#38bdf8]" />
                {linkMetadata.views.toLocaleString(getIntlLocale(language))}<span className="hidden sm:inline">{t('visual:videoAnalyzer.views')}</span>
              </span>
            )}
            {linkMetadata.likeCount > 0 && <span className="hidden md:inline">{linkMetadata.likeCount.toLocaleString(getIntlLocale(language))}{' '}{t('visual:videoAnalyzer.likes')}</span>}
            {linkMetadata.commentCount > 0 && <span className="hidden lg:inline">{linkMetadata.commentCount.toLocaleString(getIntlLocale(language))}{' '}{t('visual:videoAnalyzer.comments')}</span>}
          </div>
        </div>
      )}

      {/* Main Content: Active Breakdown OR Clean Upload/Link + Persistent Recent Analyses History */}
      {normalizedAnalysis ? (
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[#07090D]">
          <VisualBlueprintPanel
            analysis={normalizedAnalysis}
            activeTab={blueprintTab}
            onChangeTab={setBlueprintTab}
            hideTopTabs
            hasVideoPreview={Boolean(effectiveVideoPreviewUrl)}
            videoRef={videoRef}
            videoPreviewUrl={effectiveVideoPreviewUrl}
            activeCutRange={activeCutRange}
            activeCutSceneNumber={activeCutRange?.sceneNumber ?? null}
            onClearActiveCutRange={() => setActiveCutRange(null)}
            hasClearableVideo={Boolean(selectedFile || attachedFrameFile)}
            selectedFileName={selectedFile?.name || attachedFrameFile?.name || null}
            highDetail={highDetail}
            onHighDetailChange={onHighDetailChange}
            onReplaceVideo={() => fileInputRef.current?.click()}
            onClearVideo={() => {
              if (attachedFramePreviewUrl) {
                URL.revokeObjectURL(attachedFramePreviewUrl);
                setAttachedFramePreviewUrl(null);
                setAttachedFrameFile(null);
              } else {
                onClearFile();
              }
            }}
            onReRunFresh={
              selectedFile
                ? () => void onStartAnalysis({ forceRefresh: true })
                : linkMetadata?.canonicalUrl && onAnalyzeFromLink
                  ? () => void onAnalyzeFromLink(linkMetadata.canonicalUrl, { forceRefresh: true })
                  : undefined
            }
            isRunning={isRunning}
            jobState={jobState}
            statusError={error}
            dismissedNotice={dismissedNotice}
            onDismissNotice={() => setDismissedNotice(true)}
            isExtractingFrames={isExtractingFrames}
            frameProgress={frameProgress}
            frameExtractionError={frameExtractionError}
            creatorCameraGear={creatorCameraGear}
            editingSoftware={editingSoftware}
            onAttachVideoForFrames={handleAttachVideoForFrames}
            onPlaySceneCut={handlePlaySceneCut}
            onStopSceneCut={handleStopSceneCut}
            onUpdateAnalysis={(updated) => onUpdateAnalysis?.(updated)}
            onImportToBoard={onImportBlueprintToBoard}
            onSendToFilmingMode={onSendBlueprintToFilmingMode}
            onTriggerNextMoveChip={onTriggerBlueprintNextMoveChip}
            onDraftFromIdea={onDraftFromIdea}
            onSendIdeaToBrainstorm={onSendIdeaToBrainstorm}
            draftingIdeaId={draftingIdeaId}
            targetSeconds={targetSeconds}
            brandNotes={brandNotes}
          />
        </div>
      ) : (
        <div
          data-testid="analyzer-live-monitor-stage"
          onDragOver={(e) => {
            e.preventDefault();
            if (!isRunning) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (isRunning) return;
            const dropped = e.dataTransfer.files?.[0] ?? null;
            if (dropped) onFilePicked(dropped);
          }}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[#07090D]"
        >
          <div className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-5 pb-24 space-y-4 sm:space-y-6">
            {/* Inline Error or Running Progress Banner */}
            {!dismissedNotice && (error || isRunning) && (
              <div
                data-testid={error ? 'analyzer-extraction-error-card' : 'analyzer-running-banner'}
                className={`rounded-2xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                  error
                    ? 'border-rose-500/35 bg-[#161014]/95 text-rose-100 shadow-lg'
                    : 'border-[#38bdf8]/40 bg-[#38bdf8]/10 text-sky-200'
                }`}
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  {isRunning && jobState ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8] shrink-0" />
                      <span className="font-medium">
                        {jobState.stageLabel} ({jobState.progressPercent}%)
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                      <span role="alert" className="leading-relaxed text-rose-100">
                        {error}
                      </span>
                    </>
                  )}
                </div>
                {!isRunning && (
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {error && (
                      <button
                        type="button"
                        data-testid="analyzer-error-upload-mp4-btn"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t('visual:videoAnalyzer.uploadMp4Mov')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={t('visual:videoAnalyzer.dismissAnalyzerNotice')}
                      onClick={() => setDismissedNotice(true)}
                      className="p-1 text-zinc-400 hover:text-white shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Compact Flat Obsidian Upload & Link Card (above the fold on desktop & 390x844 mobile) */}
            <div
              data-testid="analyzer-empty-upload-card"
              className={`rounded-2xl border bg-[#111215] p-4 sm:p-5 transition-colors ${
                isDragging
                  ? 'border-[#38bdf8] bg-[#191a1f]'
                  : 'border-[#191a1f] hover:border-white/[0.14]'
              }`}
            >
              {effectiveVideoPreviewUrl ? (
                <div className="space-y-3.5">
                  <div className="relative rounded-xl overflow-hidden bg-black border border-[#191a1f] flex items-center justify-center max-h-[300px]">
                    <video
                      ref={videoRef}
                      controls
                      playsInline
                      src={effectiveVideoPreviewUrl}
                      data-testid="analyzer-live-video"
                      className="max-h-[300px] max-w-full object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#f7f8f8] truncate">
                        {selectedFile?.name || t('visual:auto.stagedReferenceVideo')}
                      </p>
                      {selectedFile && (
                        <p className="text-xs text-[#8a8f98] font-mono">
                          {formatFileSizeLabel(selectedFile.size)}
                          {videoMetadata?.durationSec ? ` · ${Math.round(videoMetadata.durationSec)}s` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {onHighDetailChange && (
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#08090a] border border-[#191a1f] text-xs text-[#d0d6e0] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={highDetail}
                            disabled={isRunning}
                            onChange={(e) => onHighDetailChange(e.target.checked)}
                            className="accent-[#38bdf8] rounded cursor-pointer"
                          />
                          <span>{t('visual:videoAnalyzer.highDetail')}</span>
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[#191a1f] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#d0d6e0] cursor-pointer"
                      >{t('visual:videoAnalyzer.replace')}</button>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={onClearFile}
                        className="px-3 py-1.5 rounded-lg bg-transparent hover:bg-white/[0.06] border border-[#191a1f] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                      >{t('visual:videoAnalyzer.clear')}</button>
                      <button
                        type="button"
                        disabled={isRunning || !selectedFile}
                        onClick={() => void onStartAnalysis()}
                        data-testid="analyzer-start-cta"
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer disabled:opacity-45"
                      >
                        {isRunning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{isRunning ? 'Analyzing...' : t('visual:videoAnalyzer.analyzeVideo')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#08090a] border border-[#191a1f] flex items-center justify-center shrink-0 mt-0.5">
                        <Film className="w-4 h-4 text-[#38bdf8]" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-semibold text-[#f7f8f8] tracking-tight leading-snug">
                          {jobState?.fileName && isRunning
                            ? t('visual:auto.analyzing', { v1: jobState.fileName })
                            : t('visual:auto.reverseEngineerAnyReelOr')}
                        </h2>
                        <p className="text-xs text-[#8a8f98] mt-0.5">{t('visual:videoAnalyzer.dropAnMp4MovClip')}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => fileInputRef.current?.click()}
                        data-testid="analyzer-upload-video-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t('visual:videoAnalyzer.uploadMp4MovVideo')}</span>
                      </button>

                      {onHighDetailChange && (
                        <label
                          data-testid="analyzer-high-detail-toggle"
                          title={t('visual:videoAnalyzer.enableHighDetailForDense')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#08090a] border border-[#191a1f] text-xs text-[#d0d6e0] cursor-pointer select-none whitespace-nowrap"
                        >
                          <input
                            type="checkbox"
                            checked={highDetail}
                            disabled={isRunning}
                            onChange={(e) => onHighDetailChange(e.target.checked)}
                            className="accent-[#38bdf8] rounded cursor-pointer"
                          />
                          <span>{t('visual:videoAnalyzer.highDetailFrameScan')}</span>
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Paste Public Reel / Video Link */}
                  {onAnalyzeFromLink && (
                    <form
                      onSubmit={(e) => void handleSubmitLinkAnalysis(e)}
                      className="pt-3.5 border-t border-[#191a1f]"
                    >
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Link2 className="w-4 h-4 text-[#8a8f98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="analyzer-link-input"
                            data-testid="analyzer-link-input"
                            type="url"
                            disabled={isRunning}
                            value={linkUrlInput}
                            onChange={(e) => setLinkUrlInput(e.target.value)}
                            placeholder={t('visual:videoAnalyzer.pasteInstagramReelTiktokOr2')}
                            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg border border-[#191a1f] bg-[#08090a] text-base sm:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-[#38bdf8]/50"
                          />
                        </div>
                        <button
                          type="submit"
                          data-testid="analyzer-link-btn"
                          disabled={isRunning || !linkUrlInput.trim()}
                          className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          {isRunning ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>{t('visual:videoAnalyzer.analyzeVideo')}</span>
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8a8f98]">
                    <span className="font-mono">{t('visual:videoAnalyzer.mp4MovWebmUpTo')}{formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES)}
                    </span>
                    {onLoadDemoSample && (
                      <button
                        type="button"
                        onClick={onLoadDemoSample}
                        data-testid="analyzer-try-demo-sample-btn"
                        className="text-[#d0d6e0] hover:text-[#38bdf8] underline underline-offset-4 transition-colors cursor-pointer"
                      >{t('visual:videoAnalyzer.tryDemoSample')}</button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Persistent Analysis History Grid ("Recent Analyses") */}
            <section data-testid="analyzer-recent-history" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#38bdf8]" />
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">{t('visual:videoAnalyzer.recentAnalyses')}</h3>
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] font-mono text-[11px] text-zinc-400">
                    {savedAnalyses.length}
                  </span>
                </div>

                {savedAnalyses.length > 3 && (
                  <div className="relative w-full sm:w-60">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={historyFilterQuery}
                      onChange={(e) => setHistoryFilterQuery(e.target.value)}
                      placeholder={t('visual:videoAnalyzer.filterHistory')}
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#111419] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#38bdf8]/50"
                    />
                  </div>
                )}
              </div>

              {savedAnalyses.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.06] bg-[#111419]/50 px-5 py-8 text-center">
                  <p className="text-xs text-zinc-400">{t('visual:videoAnalyzer.everyVideoYouAnalyzeIs')}</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(() => {
                    const historyDisplayMap = buildVideoAnalysisHistoryDisplayMap(savedAnalyses);
                    return savedAnalyses
                      .filter((item) => {
                        const q = historyFilterQuery.trim().toLowerCase();
                        if (!q) return true;
                        const displayMeta = historyDisplayMap.get(item.id);
                        return (
                          (item.fileName || '').toLowerCase().includes(q) ||
                          (item.summary || '').toLowerCase().includes(q) ||
                          (item.blueprintSummary?.pacingStyle || '').toLowerCase().includes(q) ||
                          (displayMeta?.sourceType || '').toLowerCase().includes(q)
                        );
                      })
                      .map((item) => {
                        const thumb = item.scenes?.find((sc) => Boolean(sc.thumbnailDataUrl))?.thumbnailDataUrl;
                        const cutCount =
                          item.blueprintSummary?.totalCuts ??
                          item.scenes?.length ??
                          item.shotByShot.length;
                        const durationLabel =
                          item.estimatedDuration ||
                          (item.blueprintSummary?.totalDurationSec
                            ? `${item.blueprintSummary.totalDurationSec}s`
                            : 'Analyzed');
                        const pacingLabel = item.blueprintSummary?.pacingStyle || 'Breakdown';
                        const displayMeta = historyDisplayMap.get(item.id);
                        const sourceType = displayMeta?.sourceType || 'Upload';
                        const dateTimeStr = displayMeta?.dateTimeLabel || '';
                        const duplicateIndex = displayMeta?.duplicateIndex ?? null;

                        return (
                          <div
                            key={item.id}
                            data-testid={`analyzer-history-card-${item.id}`}
                            className="group relative rounded-2xl border border-white/[0.08] hover:border-[#38bdf8]/40 bg-[#111419]/90 p-3 flex items-center gap-3 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectSavedAnalysis?.(item)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="w-12 h-16 rounded-lg overflow-hidden bg-[#090C11] border border-white/[0.08] shrink-0 flex items-center justify-center">
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={item.fileName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Film className="w-4 h-4 text-zinc-500" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-semibold text-[#F8FAFC] truncate group-hover:text-[#38bdf8] transition-colors">
                                    {item.fileName}
                                  </span>
                                  {duplicateIndex !== null && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/[0.1] text-[10px] font-mono text-zinc-300">
                                      #{duplicateIndex}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono text-zinc-400">
                                  <span
                                    className={`px-1.5 py-0.2 rounded border text-[10px] font-sans font-medium ${
                                      sourceType === 'Link'
                                        ? 'bg-sky-500/10 border-sky-400/30 text-sky-300'
                                        : 'bg-[#38bdf8]/10 border-[#38bdf8]/30 text-[#7dd3fc]'
                                    }`}
                                  >
                                    {sourceType}
                                  </span>
                                  <span>{durationLabel}</span>
                                  <span className="text-zinc-600">·</span>
                                  <span>{cutCount}{' '}{t('visual:videoAnalyzer.cuts')}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                                  <span className="truncate">{pacingLabel}</span>
                                  {dateTimeStr && (
                                    <span className="shrink-0 font-mono text-zinc-400">
                                      {dateTimeStr}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>

                            {onDeleteSavedAnalysis && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteSavedAnalysis(item.id);
                                }}
                                title={t('visual:videoAnalyzer.deleteAnalysisFromHistory')}
                                aria-label={t('visual:auto.delete2', { v1: item.fileName })}
                                data-testid={`analyzer-history-delete-${item.id}`}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      });
                  })()}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Floating Glass Bottom Pill on Desktop (>= 768px) / Standard Dock Bar on Mobile (< 768px) */}
      <StudioBottomDock
        variant="floating-pill"
        items={analyzerDockItems}
        activeGroup={activeDockGroup}
        onSelectGroup={(id) => {
          const next = toggleDockGroup(activeDockGroup, id);
          setActiveDockGroup(next.activeGroup);
        }}
        onCollapse={() => setActiveDockGroup(null)}
        testIdPrefix="analyzer-dock"
        isTallTray={isTallTray}
        onToggleTallTray={() => setIsTallTray((prev) => !prev)}
      >
        {activeDockGroup && (
          <VideoAnalyzerDockPanels
            activeGroup={activeDockGroup}
            selectedFile={selectedFile}
            hasLiveVideo={Boolean(previewUrl)}
            brandNotes={brandNotes}
            targetSeconds={targetSeconds}
            highDetail={highDetail}
            onHighDetailChange={onHighDetailChange}
            jobState={jobState}
            isRunning={isRunning}
            analysis={analysis}
            savedAnalyses={savedAnalyses}
            draftingIdeaId={draftingIdeaId}
            onTriggerFilePicker={() => fileInputRef.current?.click()}
            onClearFile={onClearFile}
            onBrandNotesChange={onBrandNotesChange}
            onTargetSecondsChange={onTargetSecondsChange}
            onStartAnalysis={(opts) => void onStartAnalysis(opts)}
            onSeekVideoTo={handleSeekVideoTo}
            onDraftFromIdea={onDraftFromIdea}
            onSendIdeaToBrainstorm={onSendIdeaToBrainstorm}
            onSelectSavedAnalysis={(item) => {
              onSelectSavedAnalysis?.(item);
              setActiveDockGroup(null);
            }}
            onDeleteSavedAnalysis={onDeleteSavedAnalysis}
            onClonePacingToStoryboard={onClonePacingToStoryboard}
            onClonePacingToScript={onClonePacingToScript}
          />
        )}
      </StudioBottomDock>

      {transferDoneMsg && (
        <div
          role="status"
          className={`fixed bottom-16 left-1/2 -translate-x-1/2 ${LAYER_CLASS.TOAST_TOOLTIP} px-4 py-2 rounded-full bg-[#0A1820] border border-[#2BB3C0] text-xs font-semibold text-[#7DE3ED] shadow-2xl`}
        >
          {transferDoneMsg}
        </div>
      )}

      {/* Transfer Analyzed Video + AI Insights Destination Modal */}
      {transferModalOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="analyzer-transfer-modal"
          onForceClose={() => setTransferModalOpen(false)}
          lockScroll
        >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('visual:videoAnalyzer.transferVideoAndAiAnalysis')}
          data-testid="analyzer-transfer-modal"
          className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-center justify-center p-4`}
          onClick={() => setTransferModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[#24353F] bg-[#0B1217] text-[#F1F5F6] p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Send className="w-4 h-4 text-[#2BB3C0]" />{t('visual:videoAnalyzer.transferVideoAiAnalysis')}</h3>
                <p className="text-xs text-[#8CA0AB] mt-0.5">{t('visual:videoAnalyzer.send')}<strong>{analysis?.fileName || selectedFile?.name || t('visual:auto.thisReferenceVideo')}</strong>{t('visual:videoAnalyzer.alongWithItsHooksPacing')}</p>
              </div>
              <button
                type="button"
                aria-label={t('visual:videoAnalyzer.closeTransferModal')}
                onClick={() => setTransferModalOpen(false)}
                className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 text-[#8CA0AB] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 4 Destination Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  {
                    id: 'board-group' as const,
                    label: 'Strategy Board Tab',
                    desc: 'Pick exact board & group',
                    icon: FolderPlus,
                  },
                  {
                    id: 'board-chat' as const,
                    label: 'YouTuMax AI Agent Chat',
                    desc: 'Wire & open chat right away',
                    icon: MessageSquare,
                  },
                  {
                    id: 'notes' as const,
                    label: 'Notes Tab',
                    desc: 'Save into Idea Notes Vault',
                    icon: StickyNote,
                  },
                  {
                    id: 'copilot' as const,
                    label: 'YouTuMax AI Agent',
                    desc: 'Load into floating YouTuMax AI Agent',
                    icon: Sparkles,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = transferDest === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`transfer-dest-${opt.id}`}
                    onClick={() => setTransferDest(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#2BB3C0] bg-[#102833] text-white'
                        : 'border-[#1E2E37] bg-[#080E13] text-[#9BB0BC] hover:border-[#2BB3C0]/50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Icon className="w-3.5 h-3.5 text-[#2BB3C0]" />
                      <span>{opt.label}</span>
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Board & Group Picker when transferring to MR Agent Board or MR Agent Chat */}
            {(transferDest === 'board-group' || transferDest === 'board-chat') && aiBoards.length > 0 && (
              <div className="rounded-xl border border-[#1E2E37] bg-[#080E13] p-3.5 space-y-3">
                <div>
                  <label
                    htmlFor="transfer-board-select"
                    className="block text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1"
                  >{t('visual:videoAnalyzer.targetStrategyBoard')}</label>
                  <ObsidianSelect
                    id="transfer-board-select"
                    size="sm"
                    data-testid="transfer-board-select"
                    ariaLabel={t('visual:ariaLabels.targetStrategyBoard')}
                    value={selectedBoardId}
                    onChange={(nextId) => {
                      setSelectedBoardId(nextId);
                      const nextBoard = aiBoards.find((b) => b.id === nextId);
                      setSelectedGroupId(nextBoard?.groups[0]?.id || '');
                    }}
                    options={aiBoards.map((b) => ({
                      value: b.id,
                      label: b.title,
                    }))}
                  />
                </div>

                {activeTargetBoard && (
                  <div>
                    <label
                      htmlFor="transfer-group-select"
                      className="block text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1"
                    >{t('visual:videoAnalyzer.specificGroupTabInsideBoard')}</label>
                    <ObsidianSelect
                      id="transfer-group-select"
                      size="sm"
                      data-testid="transfer-group-select"
                      ariaLabel={t('visual:ariaLabels.specificGroupOrTabInsideBoard')}
                      value={selectedGroupId}
                      onChange={setSelectedGroupId}
                      options={[
                        ...activeTargetBoard.groups.map((g) => ({
                          value: g.id,
                          label: g.title,
                        })),
                        { value: '', label: 'Canvas Center (Standalone Wired Card)' },
                        { value: '__new__', label: '+ Create New Group on This Board...' },
                      ]}
                    />
                    {selectedGroupId === '__new__' && (
                      <input
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder={t('visual:videoAnalyzer.newGroupNameEG')}
                        className="mt-2 w-full px-3 py-2 text-base sm:text-xs rounded-lg border border-[#24353F] bg-[#0D161C] text-[#F1F5F6] focus:outline-none focus:border-[#2BB3C0]"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-[#24353F] text-xs text-[#9BB0BC] hover:text-white cursor-pointer"
              >{t('visual:videoAnalyzer.cancel')}</button>
              <button
                type="button"
                data-testid="transfer-confirm-btn"
                disabled={isTransferring}
                onClick={() => void handleConfirmTransfer()}
                className="px-4 py-2 rounded-xl bg-[#2BB3C0] hover:bg-[#3CC8D6] text-[#070B0E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
              >
                {isTransferring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {isTransferring ? 'Transferring...' : t('visual:auto.transferNow')}
              </button>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};
