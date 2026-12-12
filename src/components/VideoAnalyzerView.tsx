import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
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
  RefreshCw,
  Send,
  Sparkles,
  StickyNote,
  Target,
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
}) => {
  const [internalMode, setInternalMode] = useState<'video' | 'script-learning'>('video');
  const analyzerMode = controlledMode ?? internalMode;
  const setAnalyzerMode = (next: 'video' | 'script-learning') => {
    setInternalMode(next);
    onChangeAnalyzerMode?.(next);
  };

  const [isDragging, setIsDragging] = useState(false);
  const [activeDockGroup, setActiveDockGroup] = useState<AnalyzerDockGroupId | null>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return null;
    return analysis ? null : 'setup';
  });
  const [isTallTray, setIsTallTray] = useState(false);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [showToolbarLinkInput, setShowToolbarLinkInput] = useState(false);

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
      className="inline-flex items-center bg-[#090F13] border border-[#24353F] rounded-md p-0.5 shrink-0"
      role="tablist"
      aria-label="Analyzer tools"
    >
      <button
        type="button"
        role="tab"
        aria-selected={analyzerMode === 'video'}
        data-testid="analyzer-tab-video"
        onClick={() => setAnalyzerMode('video')}
        className={`inline-flex items-center gap-1.5 ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-xs'
        } font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
          analyzerMode === 'video'
            ? 'bg-[#2BB3C0] text-[#070B0E]'
            : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
        }`}
      >
        <Film className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="sm:hidden">Video</span>
        <span className="hidden sm:inline">Video Reverse-Engineer</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={analyzerMode === 'script-learning'}
        data-testid="analyzer-tab-script-learning"
        onClick={() => setAnalyzerMode('script-learning')}
        className={`inline-flex items-center gap-1.5 ${
          compact ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-xs'
        } font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
          analyzerMode === 'script-learning'
            ? 'bg-[#F28C28] text-[#070B0E]'
            : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
        }`}
      >
        <Brain className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="sm:hidden">Script Lab</span>
        <span className="hidden sm:inline">Script Learning Lab</span>
        {activeLearningsCount > 0 && (
          <span
            className={`ml-0.5 px-1 py-0.25 text-[10px] font-mono tabular-nums rounded ${
              analyzerMode === 'script-learning'
                ? 'bg-[#070B0E]/20 text-[#070B0E]'
                : 'bg-[#0B221B] text-[#34D399] border border-[#34D399]/40'
            }`}
          >
            {activeLearningsCount}
          </span>
        )}
      </button>
    </div>
  );

  // Script Learning Lab keeps the spacious vertical document layout
  if (analyzerMode === 'script-learning') {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6 sm:space-y-8">
        <section className="border-b border-[#1A2830] pb-5 sm:pb-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-mono text-[#2BB3C0]">
                AI Script Learning Lab · Self-Improving Database
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-tight [text-wrap:balance]">
                Teach the AI what works from your winning scripts
              </h1>
            </div>
            {renderModeSwitcher(false)}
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

      {/* Slim Responsive Studio Top Bar (zero horizontal clipping) */}
      <div className="shrink-0 px-2.5 sm:px-4 py-1.5 border-b border-[#17232B] bg-[#0A1014] flex flex-wrap items-center justify-between gap-2 overflow-x-hidden">
        <div className="flex items-center gap-2 min-w-0">
          {renderModeSwitcher(true)}
          {(selectedFile || analysis) && (
            <span className="hidden md:inline-block font-mono text-[11px] text-[#7DE3ED] truncate max-w-[200px]">
              {selectedFile?.name || analysis?.fileName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="analyzer-fullscreen-btn"
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen video analyzer' : 'Enter fullscreen video analyzer'}
            title={isFullscreen ? 'Exit Fullscreen (Esc / F)' : 'Fullscreen Analyzer Mode (F)'}
            onClick={() => setIsFullscreen((prev) => !prev)}
            className={`inline-flex items-center gap-1 min-h-[34px] sm:min-h-0 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
              isFullscreen
                ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28] font-semibold'
                : 'text-[#E2EBEE] bg-[#0D1418] hover:bg-[#14232C] border-[#24353F]'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-[#2BB3C0]" />
            )}
            <span>{isFullscreen ? 'Exit' : 'Full'}</span>
          </button>

          {onAnalyzeFromLink && (
            <button
              type="button"
              data-testid="analyzer-toolbar-link-toggle"
              disabled={isRunning}
              onClick={() => setShowToolbarLinkInput((v) => !v)}
              className={`inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                showToolbarLinkInput
                  ? 'bg-[#2BB3C0]/20 text-[#9CF2FA] border-[#2BB3C0]'
                  : 'text-[#E2EBEE] bg-[#0D1418] hover:bg-[#14232C] border-[#24353F]'
              }`}
            >
              <Link2 className="w-3 h-3 text-[#2BB3C0]" />
              <span>From Link</span>
            </button>
          )}

          {!normalizedAnalysis && (
            <>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-[11px] font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#14232C] border border-[#24353F] rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-3 h-3 text-[#2BB3C0]" />
                <span>{selectedFile ? 'Replace' : 'Upload'}</span>
              </button>

              {onHighDetailChange && (
                <label
                  data-testid="analyzer-high-detail-toggle"
                  title="Enable Text-Heavy / High Detail Video (MEDIA_RESOLUTION_HIGH) for dense on-screen text or B-roll inspection. Default OFF (MEDIA_RESOLUTION_LOW) saves ~60% quota."
                  className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2 py-1 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] hover:bg-[#14232C] border border-[#24353F] rounded cursor-pointer whitespace-nowrap select-none"
                >
                  <input
                    type="checkbox"
                    checked={highDetail}
                    disabled={isRunning}
                    onChange={(e) => onHighDetailChange(e.target.checked)}
                    className="accent-[#2BB3C0] rounded cursor-pointer"
                  />
                  <span>Text-Heavy / High Detail Video</span>
                </label>
              )}
            </>
          )}

          <button
            type="button"
            disabled={isRunning || !selectedFile}
            onClick={() => void onStartAnalysis()}
            className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {isRunning ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{jobState ? `${jobState.progressPercent}%` : 'Analyzing'}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3 h-3" />
                <span>Analyze</span>
              </>
            )}
          </button>

          {(selectedFile || linkMetadata?.canonicalUrl) && analysis && (
            <button
              type="button"
              data-testid="analyzer-rerun-fresh-btn"
              disabled={isRunning}
              title="Re-run fresh (bypass cached breakdown)"
              aria-label="Re-run fresh analysis"
              onClick={() => {
                if (selectedFile) {
                  void onStartAnalysis({ forceRefresh: true });
                } else if (linkMetadata?.canonicalUrl && onAnalyzeFromLink) {
                  void onAnalyzeFromLink(linkMetadata.canonicalUrl, { forceRefresh: true });
                }
              }}
              className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2 py-1 text-[11px] font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#14232C] border border-[#24353F] rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3 text-[#2BB3C0]" />
              <span className="hidden sm:inline">Re-run fresh</span>
            </button>
          )}

          {(analysis || selectedFile) && (onTransferToBoard || onTransferToNotes || onTransferToCopilot) && (
            <button
              type="button"
              data-testid="analyzer-transfer-btn"
              onClick={() => {
                if (activeTargetBoard && !selectedGroupId && activeTargetBoard.groups[0]) {
                  setSelectedGroupId(activeTargetBoard.groups[0].id);
                }
                setTransferModalOpen(true);
              }}
              className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1 text-[11px] font-semibold text-[#F1F5F6] bg-[#102630] hover:bg-[#173645] border border-[#2BB3C0]/55 rounded cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3 h-3 text-[#2BB3C0]" />
              <span className="sm:hidden">Transfer</span>
              <span className="hidden sm:inline">Transfer to Board / Notes / AI Agent</span>
            </button>
          )}
        </div>
      </div>

      {videoMetadata?.isOverDurationWarning && (
        <div
          data-testid="analyzer-duration-warning-banner"
          role="status"
          className="shrink-0 px-3 sm:px-4 py-1.5 border-b border-amber-500/35 bg-amber-500/10 flex items-center gap-2 text-xs text-amber-200"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span>
            Video is over 3 minutes ({Math.round(videoMetadata.durationSec)}s). Long clips use significantly more free-tier quota—consider trimming to your target Reel or clip first.
          </span>
        </div>
      )}

      {showToolbarLinkInput && onAnalyzeFromLink && (
        <form
          onSubmit={(e) => void handleSubmitLinkAnalysis(e)}
          className="shrink-0 px-3 sm:px-4 py-2 border-b border-[#17232B] bg-[#081016] flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[200px]">
            <Link2 className="w-3.5 h-3.5 text-[#2BB3C0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              aria-label="Paste Instagram Reel, TikTok, or YouTube URL to analyze"
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="https://www.instagram.com/reel/... (uses Bright Data Instagram views + AI breakdown)"
              className="w-full min-h-[36px] pl-9 pr-3 py-1 rounded-lg border border-[#24353F] bg-[#060B0F] text-xs text-[#F1F5F6] focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
          <button
            type="submit"
            disabled={isRunning || !linkUrlInput.trim()}
            className="min-h-[36px] px-3 py-1 rounded-lg bg-[#F28C28] hover:bg-[#FF9E3D] text-[#070B0E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Analyze Link</span>
          </button>
        </form>
      )}

      {linkMetadata && (
        <div
          data-testid="analyzer-link-metadata-bar"
          className="shrink-0 px-3 sm:px-4 py-1.5 border-b border-[#17232B] bg-[#081118] flex flex-wrap items-center justify-between gap-2 text-[11px]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-pink-500/15 border border-pink-400/35 text-pink-200 font-mono text-[10px] uppercase">
              {linkMetadata.platform}
            </span>
            {linkMetadata.creatorHandle && (
              <span className="font-mono text-[#7DE3ED] font-semibold">{linkMetadata.creatorHandle}</span>
            )}
            <span className="text-[#C6D6DF] truncate max-w-[340px]">{linkMetadata.title}</span>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-[#9BB0BC]">
            {typeof linkMetadata.views === 'number' && linkMetadata.views > 0 && (
              <span data-testid="analyzer-link-views" className="inline-flex items-center gap-1 text-white font-semibold">
                <Eye className="w-3 h-3 text-[#F28C28]" />
                {linkMetadata.views.toLocaleString()} views
              </span>
            )}
            {linkMetadata.likeCount > 0 && <span>{linkMetadata.likeCount.toLocaleString()} likes</span>}
            {linkMetadata.commentCount > 0 && <span>{linkMetadata.commentCount.toLocaleString()} comments</span>}
          </div>
        </div>
      )}

      {/* Studio Workspace: Compact 2-Column Top Workspace + Scannable Filmmaker Storyboard */}
      {normalizedAnalysis ? (
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[#060A0D]">
          <VisualBlueprintPanel
            analysis={normalizedAnalysis}
            activeTab={blueprintTab}
            onChangeTab={setBlueprintTab}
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
          className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-2 sm:p-4 bg-[radial-gradient(circle_at_50%_40%,#0E1820_0%,#060A0D_78%)]"
        >
          {/* Floating Error / Completion / Background Progress Pill */}
          {!dismissedNotice && (error || isRunning) && (
            <div
              className={`absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] px-3 py-1 rounded-md bg-[#0A141B]/95 border shadow-lg flex items-center gap-2 text-[11px] backdrop-blur-sm ${
                error
                  ? 'border-[#F87171]/60 text-[#FCA5A5]'
                  : 'border-[#2BB3C0]/55 text-[#7DE3ED]'
              }`}
            >
              {isRunning && jobState ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">
                    {jobState.stageLabel} ({jobState.progressPercent}%)
                  </span>
                </>
              ) : (
                <span role="alert" className="truncate">{error}</span>
              )}
              {!isRunning && (
                <button
                  type="button"
                  aria-label="Dismiss analyzer notice"
                  onClick={() => setDismissedNotice(true)}
                  className="text-[#8CA0AB] hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {effectiveVideoPreviewUrl ? (
            <div className="relative h-full w-full flex items-center justify-center">
              <video
                ref={videoRef}
                controls
                playsInline
                src={effectiveVideoPreviewUrl}
                data-testid="analyzer-live-video"
                className="max-h-full max-w-full rounded-md bg-black border border-[#1E2E37] shadow-[0_18px_48px_rgba(0,0,0,0.65)] object-contain"
              />
              {selectedFile && !isRunning && (
                <button
                  type="button"
                  onClick={onClearFile}
                  aria-label="Clear reference clip"
                  className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0A1116]/85 hover:bg-[#16242D] border border-[#24353F] text-[10px] font-medium text-[#D7E2E7] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          ) : (
            <div
              className={`w-full max-w-lg rounded-xl border border-dashed p-5 sm:p-7 text-center transition-colors ${
                isDragging
                  ? 'border-[#F28C28] bg-[#131E24]'
                  : 'border-[#273B47] bg-[#090F13]/90 hover:border-[#2BB3C0]'
              }`}
            >
              <div className="w-11 h-11 rounded-full bg-[#10242D] border border-[#2BB3C0]/40 flex items-center justify-center mx-auto mb-3">
                <Film className="w-5 h-5 text-[#2BB3C0]" />
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-[#F1F5F6]">
                {jobState?.fileName && isRunning
                  ? `Analyzing ${jobState.fileName}...`
                  : 'Drop a Reel or Short'}
              </h2>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Reference Video</span>
                </button>
                {savedAnalyses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveDockGroup('history')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D7E2E7] bg-[#0D161C] hover:bg-[#13222B] border border-[#24353F] rounded-md cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    <span>Saved ({savedAnalyses.length})</span>
                  </button>
                )}
              </div>

              {onAnalyzeFromLink && (
                <form
                  onSubmit={(e) => void handleSubmitLinkAnalysis(e)}
                  className="mt-4 pt-3.5 border-t border-[#18252E] text-left space-y-2"
                >
                  <label
                    htmlFor="analyzer-link-input"
                    className="block text-[11px] font-medium text-[#9BB0BC]"
                  >
                    Or analyze directly from an Instagram Reel / Video Link
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-[#2BB3C0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="analyzer-link-input"
                        data-testid="analyzer-link-input"
                        type="url"
                        disabled={isRunning}
                        value={linkUrlInput}
                        onChange={(e) => setLinkUrlInput(e.target.value)}
                        placeholder="https://www.instagram.com/reel/..."
                        className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg border border-[#24353F] bg-[#060B0F] text-base sm:text-xs text-[#F1F5F6] focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                    <button
                      type="submit"
                      data-testid="analyzer-link-btn"
                      disabled={isRunning || !linkUrlInput.trim()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#FF9E3D] text-[#070B0E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {isRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>Analyze Link</span>
                    </button>
                  </div>
                </form>
              )}

              <p className="mt-2.5 text-[10px] font-mono text-[#647B86]">
                MP4, MOV, WebM · Resilient chunked upload up to {formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES)}
              </p>
            </div>
          )}
        </div>
      )}

      {/* CapCut-Style Bottom Categorized Tool Dock */}
      <StudioBottomDock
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
          aria-label="Transfer Video and AI Analysis"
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
                  <Send className="w-4 h-4 text-[#2BB3C0]" />
                  Transfer Video + AI Analysis
                </h3>
                <p className="text-xs text-[#8CA0AB] mt-0.5">
                  Send <strong>{analysis?.fileName || selectedFile?.name || 'this reference video'}</strong> along with its hooks, pacing, shot-by-shot breakdown &amp; remake blueprint anywhere in your workspace.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close transfer modal"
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
                  >
                    Target Strategy Board
                  </label>
                  <select
                    id="transfer-board-select"
                    data-testid="transfer-board-select"
                    value={selectedBoardId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedBoardId(nextId);
                      const nextBoard = aiBoards.find((b) => b.id === nextId);
                      setSelectedGroupId(nextBoard?.groups[0]?.id || '');
                    }}
                    className="w-full px-3 py-2 text-base sm:text-xs rounded-lg border border-[#24353F] bg-[#0D161C] text-[#F1F5F6]"
                  >
                    {aiBoards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>

                {activeTargetBoard && (
                  <div>
                    <label
                      htmlFor="transfer-group-select"
                      className="block text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1"
                    >
                      Specific Group / Tab Inside Board
                    </label>
                    <select
                      id="transfer-group-select"
                      data-testid="transfer-group-select"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className="w-full px-3 py-2 text-base sm:text-xs rounded-lg border border-[#24353F] bg-[#0D161C] text-[#F1F5F6]"
                    >
                      {activeTargetBoard.groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                      <option value="">Canvas Center (Standalone Wired Card)</option>
                      <option value="__new__">+ Create New Group on This Board...</option>
                    </select>
                    {selectedGroupId === '__new__' && (
                      <input
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder="New group name (e.g. Analyzed Reference Reels)"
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
              >
                Cancel
              </button>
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
                {isTransferring ? 'Transferring...' : 'Transfer Now'}
              </button>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};
