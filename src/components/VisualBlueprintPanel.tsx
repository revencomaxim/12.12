import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  Film,
  ImagePlus,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Target,
  Upload,
  Volume2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type {
  BrainstormIdea,
  VideoAnalysisJobState,
  VideoAnalysisResult,
  VisualBlueprintScene,
} from '../types/script';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import {
  SETUP_GROUP_META,
  VISUAL_BLUEPRINT_SETUP_GROUPS,
  cleanOnScreenText,
  deriveShortSceneTitle,
  formatTimestampMMSS,
  normalizeVisualBlueprintResult,
} from '../utils/visualBlueprintUtils';
import {
  buildBlueprintNextMoveChips,
  type NextMoveActionChip,
} from '../utils/copilotAgentUtils';
import {
  buildNleProjectFromVideoAnalysis,
  generateEdl,
  generateResolveCsvMarkers,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import {
  formatCanonicalDurationLabel,
  normalizeFixActionsDisplay,
  resolveCanonicalVideoDurationSec,
} from '../utils/videoAnalyzerLinkUtils';
import type { EditingSoftwareOption } from '../types/creatorPersonalization';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

interface VisualBlueprintPanelProps {
  analysis: VideoAnalysisResult;
  activeTab: 'blueprint' | 'critique';
  onChangeTab: (tab: 'blueprint' | 'critique') => void;
  hasVideoPreview: boolean;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  videoPreviewUrl?: string | null;
  activeCutRange?: { sceneNumber: number; startSec: number; endSec: number } | null;
  activeCutSceneNumber: number | null;
  onClearActiveCutRange?: () => void;
  hasClearableVideo?: boolean;
  selectedFileName?: string | null;
  highDetail?: boolean;
  onHighDetailChange?: (next: boolean) => void;
  onReplaceVideo?: () => void;
  onClearVideo?: () => void;
  onReRunFresh?: () => void;
  isRunning?: boolean;
  jobState?: VideoAnalysisJobState | null;
  statusError?: string | null;
  dismissedNotice?: boolean;
  onDismissNotice?: () => void;
  isExtractingFrames: boolean;
  frameProgress: { completed: number; total: number } | null;
  frameExtractionError: string | null;
  creatorCameraGear?: string;
  editingSoftware?: EditingSoftwareOption;
  onAttachVideoForFrames: (file: File) => void;
  onPlaySceneCut: (scene: VisualBlueprintScene) => void;
  onStopSceneCut: () => void;
  onUpdateAnalysis: (updated: VideoAnalysisResult) => void;
  onImportToBoard?: (analysis: VideoAnalysisResult) => Promise<void> | void;
  onSendToFilmingMode?: (
    analysis: VideoAnalysisResult,
    orderMode: 'chronological' | 'setup-grouped'
  ) => void;
  onTriggerNextMoveChip?: (chip: NextMoveActionChip, analysis: VideoAnalysisResult) => void;
  onDraftFromIdea?: (
    idea: BrainstormIdea,
    targetSeconds: number,
    sourceNotes: string
  ) => Promise<void>;
  onSendIdeaToBrainstorm?: (idea: BrainstormIdea, targetSeconds: number) => void;
  draftingIdeaId?: string | null;
  targetSeconds?: number;
  brandNotes?: string;
  /** Hides the duplicate sticky top tab bar on desktop when parent renders unified top bar */
  hideTopTabs?: boolean;
}

async function compressReferenceImageDataUrl(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(64, Math.round((img.width || maxSide) * scale));
        const h = Math.max(64, Math.round((img.height || maxSide) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export const VisualBlueprintPanel: React.FC<VisualBlueprintPanelProps> = ({
  analysis,
  activeTab,
  onChangeTab,
  hasVideoPreview,
  videoRef,
  videoPreviewUrl,
  activeCutRange,
  activeCutSceneNumber,
  onClearActiveCutRange,
  hasClearableVideo = false,
  selectedFileName,
  highDetail = false,
  onHighDetailChange,
  onReplaceVideo,
  onClearVideo,
  onReRunFresh,
  isRunning = false,
  jobState = null,
  statusError = null,
  dismissedNotice = false,
  onDismissNotice,
  isExtractingFrames,
  frameProgress,
  frameExtractionError,
  creatorCameraGear,
  editingSoftware,
  onAttachVideoForFrames,
  onPlaySceneCut,
  onStopSceneCut,
  onUpdateAnalysis,
  onImportToBoard,
  onSendToFilmingMode,
  onTriggerNextMoveChip,
  onDraftFromIdea,
  onSendIdeaToBrainstorm,
  draftingIdeaId = null,
  targetSeconds = 40,
  brandNotes = '',
  hideTopTabs = false,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const normalized = useMemo(() => normalizeVisualBlueprintResult(analysis), [analysis]);
  const scenes = normalized.scenes ?? [];
  const summary = normalized.blueprintSummary!;
  const critique = normalized.critique!;
  const canonicalDurationSec = useMemo(
    () => resolveCanonicalVideoDurationSec(normalized),
    [normalized]
  );
  const canonicalDurationLabel = useMemo(
    () => formatCanonicalDurationLabel(canonicalDurationSec),
    [canonicalDurationSec]
  );
  const fixActionsDisplay = useMemo(
    () => normalizeFixActionsDisplay(critique.top3FixActions),
    [critique.top3FixActions]
  );
  const extractedFramesCount = useMemo(() => {
    if (typeof normalized.extractedFrameCount === 'number') {
      return Math.max(0, Math.round(normalized.extractedFrameCount));
    }
    const thumbCount = scenes.filter((sc) => Boolean(sc.thumbnailDataUrl)).length;
    if (thumbCount > 0) return thumbCount;
    return normalized.analysisMode === 'transcript-only' ? 0 : scenes.length;
  }, [normalized.analysisMode, normalized.extractedFrameCount, scenes]);
  const isTranscriptOnly =
    normalized.analysisMode === 'transcript-only' || extractedFramesCount === 0;
  const hasTranscriptFlag =
    typeof normalized.hasTranscript === 'boolean' ? normalized.hasTranscript : true;
  const nextMoveChips = useMemo(
    () => buildBlueprintNextMoveChips(normalized, editingSoftware),
    [normalized, editingSoftware]
  );

  const [remixConcept, setRemixConcept] = useState(analysis.remixedConcept || '');
  const [showRemixBar, setShowRemixBar] = useState(Boolean(analysis.remixedConcept));
  const [showLookAudioNotes, setShowLookAudioNotes] = useState(false);
  const [isRemixing, setIsRemixing] = useState(false);
  const [remixError, setRemixError] = useState<string | null>(null);
  const [showVoiceoverScript, setShowVoiceoverScript] = useState(false);
  const [showRecreationStrip, setShowRecreationStrip] = useState(
    Boolean(analysis.remixedConcept || scenes.some((s) => Boolean(s.yourRecreation)))
  );
  const [expandedScenes, setExpandedScenes] = useState<Record<number, boolean>>({});
  const [isImportingBoard, setIsImportingBoard] = useState(false);
  const [boardImportedToast, setBoardImportedToast] = useState(false);
  const [filmingOrderMode, setFilmingOrderMode] = useState<'chronological' | 'setup-grouped'>(
    'chronological'
  );
  const attachVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Reset per-blueprint UI toggles cleanly when switching between videos/analyses
  useEffect(() => {
    setRemixConcept(analysis.remixedConcept || '');
    setShowRemixBar(Boolean(analysis.remixedConcept));
    setRemixError(null);
    setShowVoiceoverScript(false);
    setExpandedScenes({});
    setShowRecreationStrip(
      Boolean(
        analysis.remixedConcept ||
          (analysis.scenes || []).some((s) => Boolean(s.yourRecreation))
      )
    );
  }, [analysis.id]);

  const missingThumbnailsCount = useMemo(
    () => scenes.filter((sc) => !sc.thumbnailDataUrl).length,
    [scenes]
  );

  const activeSetupGroups = useMemo(() => {
    const present = new Set(scenes.map((s) => s.setupGroup));
    return VISUAL_BLUEPRINT_SETUP_GROUPS.filter((g) => present.has(g));
  }, [scenes]);

  const voiceoverByScene = useMemo(() => {
    const map = new Map<number, string>();
    for (const line of analysis.remixedVoiceover || []) {
      map.set(line.sceneNumber, line.spokenLine);
    }
    return map;
  }, [analysis.remixedVoiceover]);

  const allExpanded = scenes.length > 0 && scenes.every((sc) => Boolean(expandedScenes[sc.sceneNumber]));

  const toggleSceneDetails = (sceneNumber: number) => {
    setExpandedScenes((prev) => ({ ...prev, [sceneNumber]: !prev[sceneNumber] }));
  };

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedScenes({});
    } else {
      const next: Record<number, boolean> = {};
      for (const sc of scenes) {
        next[sc.sceneNumber] = true;
      }
      setExpandedScenes(next);
    }
  };

  const handleSceneFieldUpdate = (
    sceneNumber: number,
    patch: Partial<VisualBlueprintScene>
  ) => {
    const baseScenes = normalized.scenes ?? [];
    const nextScenes = baseScenes.map((sc) =>
      sc.sceneNumber === sceneNumber ? { ...sc, ...patch } : sc
    );
    onUpdateAnalysis({
      ...normalized,
      scenes: nextScenes,
    });
  };

  const handleTimelineBlockClick = (scene: VisualBlueprintScene) => {
    const card = document.getElementById(`scene-card-${scene.sceneNumber}`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (hasVideoPreview) {
      onPlaySceneCut(scene);
    }
  };

  const handleRemixSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanConcept = remixConcept.trim();
    if (!cleanConcept || scenes.length === 0 || isRemixing) return;
    setIsRemixing(true);
    setRemixError(null);
    try {
      const res = await aiFetch('/api/video/blueprint/remix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concept: cleanConcept,
          analysis: normalized,
          cameraGear: creatorCameraGear || '',
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = (await res.json()) as {
        concept?: string;
        sceneUpdates?: Array<{
          sceneNumber: number;
          yourRecreation?: string;
          onScreenText?: string | null;
        }>;
        voiceoverScript?: Array<{
          sceneNumber: number;
          startSec: number;
          endSec: number;
          spokenLine: string;
        }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remix Visual Blueprint.');
      }

      const updateMap = new Map<number, { yourRecreation?: string; onScreenText?: string | null }>();
      for (const item of data.sceneUpdates || []) {
        updateMap.set(Number(item.sceneNumber), item);
      }

      const updatedScenes = scenes.map((sc) => {
        const upd = updateMap.get(sc.sceneNumber);
        if (!upd) return sc;
        const nextText =
          upd.onScreenText !== undefined ? cleanOnScreenText(upd.onScreenText) : sc.onScreenText;
        return {
          ...sc,
          yourRecreation: upd.yourRecreation ? String(upd.yourRecreation).trim() : sc.yourRecreation,
          onScreenText: nextText,
        };
      });

      onUpdateAnalysis({
        ...normalized,
        scenes: updatedScenes,
        remixedConcept: cleanConcept,
        remixedVoiceover: Array.isArray(data.voiceoverScript) ? data.voiceoverScript : [],
      });

      // Auto-expand Your Recreation strip on remixed cards immediately
      setShowRecreationStrip(true);
      if (Array.isArray(data.voiceoverScript) && data.voiceoverScript.length > 0) {
        setShowVoiceoverScript(true);
      }
    } catch (err) {
      setRemixError(err instanceof Error ? err.message : 'Failed to remix shot list.');
    } finally {
      setIsRemixing(false);
    }
  };

  const handleImportBoardClick = async () => {
    if (!onImportToBoard || isImportingBoard) return;
    setIsImportingBoard(true);
    try {
      await onImportToBoard(normalized);
      setBoardImportedToast(true);
      window.setTimeout(() => setBoardImportedToast(false), 3000);
    } finally {
      setIsImportingBoard(false);
    }
  };

  const handleExportEdl = () => {
    const project = buildNleProjectFromVideoAnalysis(normalized, 30);
    const safeSlug = sanitizeDownloadFilename(normalized.fileName.replace(/\.[^.]+$/, ''), 'visual-blueprint', 48, '_');
    triggerTextFileDownload(`${safeSlug || 'blueprint'}_YouTuMax.edl`, generateEdl(project), 'text/plain;charset=utf-8');
  };

  const handleExportCsv = () => {
    const project = buildNleProjectFromVideoAnalysis(normalized, 30);
    const safeSlug = sanitizeDownloadFilename(normalized.fileName.replace(/\.[^.]+$/, ''), 'visual-blueprint', 48, '_');
    triggerTextFileDownload(
      `${safeSlug || 'blueprint'}_ResolveMarkers.csv`,
      generateResolveCsvMarkers(project),
      'text/csv;charset=utf-8'
    );
  };

  const visualLookText = summary.visualStyle || summary.colorAndMoodOverview;
  const audioPaceText = summary.audioPace || summary.audioStrategy;

  return (
    <section
      data-testid="visual-blueprint-panel"
      className="min-w-0 max-w-full overflow-x-hidden bg-[#070C10] text-[#F1F5F6]"
    >
      <input
        ref={attachVideoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mov,.mp4,.webm,.m4v"
        className="sr-only"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) onAttachVideoForFrames(picked);
          e.target.value = '';
        }}
      />

      {/* Sticky Sub-Header: hidden on desktop when parent unified top bar owns the tabs (kept on mobile < 768px) */}
      <div
        className={`${
          hideTopTabs &&
          (dismissedNotice || (!statusError && !isRunning)) &&
          !(isExtractingFrames && frameProgress)
            ? 'md:hidden '
            : ''
        }sticky top-0 z-20 px-3 sm:px-5 py-2 border-b border-white/[0.08] bg-[#090C11]/95 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2`}
      >
        <div
          role="tablist"
          aria-label={t('visual:visualBlueprint.analysisViews')}
          className={`${hideTopTabs ? 'md:hidden ' : ''}inline-flex items-center bg-[#060A0D] border border-[#1E2E37] rounded-lg p-0.5 max-w-full`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'blueprint'}
            data-testid="blueprint-tab-scenes"
            onClick={() => onChangeTab('blueprint')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'blueprint'
                ? 'bg-[#2BB3C0] text-[#060A0D]'
                : 'text-[#8CA0AB] hover:text-white'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('visual:visualBlueprint.visualBlueprint')}</span>
            {' '}
            <span
              className={`px-1.5 py-0.25 text-[10px] font-mono tabular-nums rounded ${
                activeTab === 'blueprint'
                  ? 'bg-[#060A0D]/20 text-[#060A0D]'
                  : 'bg-[#121E26] text-[#7DE3ED]'
              }`}
            >
              {scenes.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'critique'}
            data-testid="blueprint-tab-critique"
            onClick={() => onChangeTab('critique')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'critique'
                ? 'bg-[#38bdf8] text-[#060A0D]'
                : 'text-[#8CA0AB] hover:text-white'
            }`}
          >
            <Target className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('visual:visualBlueprint.critiqueAmpHook')}</span>
          </button>
        </div>

        {/* Compact Status / Progress Indicator */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {!dismissedNotice && (statusError || isRunning) && (
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] max-w-full ${
                statusError
                  ? 'border-[#F87171]/55 bg-[#240D10] text-[#FCA5A5]'
                  : 'border-[#2BB3C0]/50 bg-[#0B1C23] text-[#7DE3ED]'
              }`}
            >
              {isRunning && jobState ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  <span className="truncate">
                    {jobState.stageLabel} ({jobState.progressPercent}%)
                  </span>
                </>
              ) : (
                <span role="alert" className="truncate">
                  {statusError}
                </span>
              )}
              {!isRunning && onDismissNotice && (
                <button
                  type="button"
                  aria-label={t('visual:visualBlueprint.dismissAnalyzerNotice')}
                  onClick={onDismissNotice}
                  className="text-[#8CA0AB] hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {isExtractingFrames && frameProgress && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2BB3C0]/40 bg-[#0A1920] text-[11px] font-mono tabular-nums text-[#7DE3ED]">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>{t('visual:visualBlueprint.frames')}{frameProgress.completed}/{frameProgress.total}
              </span>
            </span>
          )}

          {normalized.cached && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#1E3A34] bg-[#091814] text-[10px] font-mono text-[#6EE7B7]">{t('visual:visualBlueprint.cached0AiCalls')}</span>
          )}
        </div>
      </div>

      {activeTab === 'blueprint' ? (
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-4 pb-28 space-y-4">
          {/* Transparent Extraction Provenance Strip */}
          <div
            data-testid="blueprint-provenance-strip"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0B0F15] px-3.5 py-2 text-[11px]"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-300 font-mono">
              <span>{t('visual:visualBlueprint.framesExtracted')}{' '}{extractedFramesCount}</span>
              <span className="text-zinc-600">·</span>
              <span>{t('visual:visualBlueprint.transcript')}{' '}{hasTranscriptFlag ? t('visual:auto.yes') : 'No'}</span>
              <span className="text-zinc-600">·</span>
              <span>{t('visual:visualBlueprint.duration')}{' '}{canonicalDurationLabel}</span>
              <span className="text-zinc-600">·</span>
              <span>{t('visual:visualBlueprint.source')}{' '}{normalized.cached ? t('visual:auto.cachedResult') : t('visual:auto.liveAnalysis')}</span>
            </div>
            {isTranscriptOnly && (
              <span
                data-testid="blueprint-partial-transcript-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border border-[#38bdf8]/40 bg-[#38bdf8]/12 text-[#7dd3fc] font-semibold text-[11px]"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{t('visual:visualBlueprint.partialTranscriptOnlyAnalysis')}</span>
              </span>
            )}
          </div>

          {/* Compact 2-Column Top Workspace: Left = Video Player + Controls, Right = Metrics + Timeline + Collapsible Look/Audio + Actions */}
          <div
            data-testid="blueprint-top-workspace"
            className="grid grid-cols-1 lg:grid-cols-[minmax(260px,330px)_minmax(0,1fr)] gap-4 items-start rounded-2xl border border-white/[0.08] bg-[#111419]/85 p-3.5 sm:p-4"
          >
            {/* LEFT COLUMN: Video Player + Direct Controls Underneath */}
            <div data-testid="analyzer-live-monitor-stage" className="min-w-0 space-y-2">
              <div className="relative rounded-xl border border-[#1B2B34] bg-[#05080B] overflow-hidden">
                {videoPreviewUrl ? (
                  <div className="relative flex items-center justify-center bg-black min-h-[180px] max-h-[250px] sm:max-h-[270px]">
                    <video
                      ref={videoRef}
                      controls
                      playsInline
                      src={videoPreviewUrl}
                      data-testid="analyzer-live-video"
                      onTimeUpdate={(e) => {
                        if (!activeCutRange) return;
                        const vid = e.currentTarget;
                        if (vid.currentTime >= activeCutRange.endSec) {
                          vid.currentTime = activeCutRange.startSec;
                        }
                      }}
                      onPause={() => {
                        onClearActiveCutRange?.();
                      }}
                      className="w-full max-h-[250px] sm:max-h-[270px] object-contain bg-black"
                    />
                    {activeCutRange && (
                      <div className="absolute top-2 left-2 z-20 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#070B0E]/90 border border-[#38bdf8]/70 text-[10px] font-mono text-[#7dd3fc]">
                        <span>{t('visual:visualBlueprint.loop')}{activeCutRange.sceneNumber}</span>
                        <button
                          type="button"
                          aria-label={t('visual:visualBlueprint.stopCutLoop')}
                          onClick={onStopSceneCut}
                          className="text-white hover:text-[#38bdf8] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 text-center space-y-2.5 bg-[#081016]">
                    <div className="w-9 h-9 rounded-lg bg-[#10242D] border border-[#2BB3C0]/35 flex items-center justify-center mx-auto">
                      <Film className="w-4 h-4 text-[#2BB3C0]" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-[#E6EFF2] truncate">
                        {normalized.fileName}
                      </p>
                      <p className="text-[11px] text-[#8CA0AB]">{t('visual:visualBlueprint.attachLocalMp4MovTo')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => attachVideoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2BB3C0] hover:bg-[#3CC8D6] text-[#060A0D] text-xs font-semibold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{t('visual:visualBlueprint.attachVideoForFrames')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Controls Directly Underneath Player */}
              <div className="flex flex-wrap items-center gap-1.5">
                {onReplaceVideo && (
                  <button
                    type="button"
                    data-testid="blueprint-replace-video-btn"
                    disabled={isRunning}
                    onClick={onReplaceVideo}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#13222B] text-[11px] font-medium text-[#E2EBEE] cursor-pointer disabled:opacity-45"
                  >
                    <Upload className="w-3 h-3 text-[#2BB3C0]" />
                    <span>{videoPreviewUrl ? t('visual:videoAnalyzer.replace') : t('visual:photoCarousel.upload')}</span>
                  </button>
                )}

                {hasClearableVideo && onClearVideo && (
                  <button
                    type="button"
                    data-testid="blueprint-clear-video-btn"
                    disabled={isRunning}
                    onClick={onClearVideo}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#1B1717] hover:border-[#F87171]/50 text-[11px] font-medium text-[#C5D4DC] hover:text-[#FCA5A5] cursor-pointer disabled:opacity-45"
                  >
                    <X className="w-3 h-3" />
                    <span>{t('visual:visualBlueprint.clear')}</span>
                  </button>
                )}

                {onHighDetailChange && (
                  <label
                    data-testid="blueprint-high-detail-toggle"
                    title={t('visual:visualBlueprint.enableHighDetail3fps30s')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#13222B] text-[11px] font-medium text-[#D7E2E7] cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={highDetail}
                      disabled={isRunning}
                      onChange={(e) => onHighDetailChange(e.target.checked)}
                      className="accent-[#2BB3C0] rounded cursor-pointer"
                    />
                    <span>{t('visual:visualBlueprint.highDetail')}</span>
                  </label>
                )}

                {onReRunFresh && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={onReRunFresh}
                    title={t('visual:visualBlueprint.reRunFreshAnalysisBypass')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#13222B] text-[11px] font-medium text-[#D7E2E7] cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3 text-[#2BB3C0]" />
                    <span>{t('visual:visualBlueprint.reRun')}</span>
                  </button>
                )}

                {videoPreviewUrl && missingThumbnailsCount > 0 && !isExtractingFrames && (
                  <button
                    type="button"
                    onClick={() => attachVideoInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2BB3C0]/40 bg-[#0A1B22] text-[11px] font-medium text-[#7DE3ED] hover:bg-[#112A35] cursor-pointer"
                  >
                    <Camera className="w-3 h-3" />
                    <span>{t('visual:visualBlueprint.extractFrames')}</span>
                  </button>
                )}
              </div>

              {(selectedFileName || frameExtractionError) && (
                <div className="space-y-1">
                  {selectedFileName && (
                    <p className="text-[11px] font-mono text-[#7C95A3] truncate">
                      {selectedFileName} · {canonicalDurationLabel}
                    </p>
                  )}
                  {frameExtractionError && (
                    <p className="text-[11px] text-[#7dd3fc] leading-snug">
                      {frameExtractionError}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: 4 Metric Pills + Interactive Cut Timeline + 2 Crisp Callouts + Primary Action Bar */}
            <div className="min-w-0 space-y-3">
              {/* 4 Compact Metric Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-white/[0.08] bg-[#090C11] px-3 py-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#7C95A3]">{t('visual:visualBlueprint.cuts')}</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#F1F5F6] mt-0.5">
                    {summary.totalCuts}
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#090C11] px-3 py-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#7C95A3]">{t('visual:visualBlueprint.avgShot')}</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#7DE3ED] mt-0.5">
                    {summary.averageShotLengthSec}s
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#090C11] px-3 py-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#7C95A3]">{t('visual:visualBlueprint.first3s')}</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#7dd3fc] mt-0.5">
                    {t('visual:plurals.cuts', { count: summary.hookCutsFirst3Sec })}
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#090C11] px-3 py-2 min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#7C95A3]">{t('visual:visualBlueprint.pace')}</div>
                  <div
                    title={summary.pacingStyle}
                    className="text-xs font-semibold text-[#F1F5F6] mt-1 truncate"
                  >
                    {summary.pacingStyle}
                  </div>
                </div>
              </div>

              {/* Interactive Proportional Cut Timeline */}
              <div className="rounded-xl border border-white/[0.08] bg-[#090C11] p-2.5 space-y-2 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-[#9BB0BC] tabular-nums">{t('visual:visualBlueprint.cutTimeline000')}{formatTimestampMMSS(canonicalDurationSec)}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeSetupGroups.map((group) => (
                      <span
                        key={group}
                        className="inline-flex items-center gap-1 text-[10px] text-[#A8BCC6]"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: SETUP_GROUP_META[group].color }}
                        />
                        <span>{SETUP_GROUP_META[group].shortLabel}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  data-testid="blueprint-cut-timeline"
                  className="flex items-stretch gap-0.5 h-8 rounded-md overflow-hidden bg-[#05080B] border border-[#17232B] p-0.5 w-full"
                >
                  {scenes.map((sc) => {
                    const meta = SETUP_GROUP_META[sc.setupGroup];
                    const widthPct = Math.max(
                      3,
                      (sc.durationSec / Math.max(0.5, summary.totalDurationSec)) * 100
                    );
                    const isPlaying = activeCutSceneNumber === sc.sceneNumber;
                    const shortTitle = sc.sceneTitle || deriveShortSceneTitle(sc, sc.sceneNumber);
                    return (
                      <button
                        key={sc.sceneNumber}
                        type="button"
                        onClick={() => handleTimelineBlockClick(sc)}
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: isPlaying ? meta.color : meta.bg,
                          borderColor: isPlaying ? '#FFFFFF' : meta.border,
                        }}
                        title={`#${sc.sceneNumber} ${shortTitle} · ${formatTimestampMMSS(sc.startSec)}–${formatTimestampMMSS(sc.endSec)} (${sc.durationSec}s)`}
                        className="relative h-full min-w-[14px] border rounded-[3px] flex items-center justify-center text-[10px] font-mono font-bold transition-transform hover:brightness-125 cursor-pointer overflow-hidden"
                      >
                        <span className={isPlaying ? 'text-[#060A0D]' : 'text-[#F1F5F6]'}>
                          {sc.sceneNumber}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Collapsible Look & Audio Notes (clean by default, 1-click expandable) */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowLookAudioNotes((prev) => !prev)}
                  data-testid="blueprint-toggle-look-audio"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {showLookAudioNotes ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[#38bdf8]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#38bdf8]" />
                  )}
                  <span>{showLookAudioNotes ? t('visual:auto.hideLookAudioNotes') : t('visual:auto.lookAudioNotes')}</span>
                </button>

                {showLookAudioNotes && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="rounded-lg border border-white/[0.08] bg-[#090C11] px-3 py-2 flex items-start gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0 mt-0.5" />
                      <p className="text-xs text-zinc-200 leading-snug min-w-0 break-words">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8] mr-1.5">{t('visual:visualBlueprint.look')}</span>
                        {visualLookText}
                      </p>
                    </div>

                    <div className="rounded-lg border border-white/[0.08] bg-[#090C11] px-3 py-2 flex items-start gap-2 min-w-0">
                      <Volume2 className="w-3.5 h-3.5 text-[#38bdf8] shrink-0 mt-0.5" />
                      <p className="text-xs text-zinc-200 leading-snug min-w-0 break-words">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8] mr-1.5">{t('visual:visualBlueprint.audio')}</span>
                        {audioPaceText}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Action Bar: Remix, Agent Board, Filming Mode, EDL/CSV */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="blueprint-toggle-remix-btn"
                  onClick={() => setShowRemixBar((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    showRemixBar || normalized.remixedConcept
                      ? 'bg-[#2BB3C0] text-[#060A0D]'
                      : 'bg-[#102630] hover:bg-[#163442] border border-[#2BB3C0]/55 text-[#E8F8FA]'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{t('visual:visualBlueprint.remix')}</span>
                </button>

                {onImportToBoard && (
                  <button
                    type="button"
                    data-testid="blueprint-import-board-btn"
                    disabled={isImportingBoard}
                    onClick={() => void handleImportBoardClick()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#263A46] bg-[#0C171E] hover:bg-[#132530] text-xs font-semibold text-[#E2EBEE] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isImportingBoard ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
                    ) : boardImportedToast ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                    ) : (
                      <LayoutGrid className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    )}
                    <span>{boardImportedToast ? t('visual:auto.pinnedToBoard') : t('visual:auto.agentBoard')}</span>
                  </button>
                )}

                {onSendToFilmingMode && (
                  <div className="inline-flex items-center rounded-md border border-[#38bdf8]/55 bg-[#16100A] overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setFilmingOrderMode((m) =>
                          m === 'chronological' ? 'setup-grouped' : 'chronological'
                        )
                      }
                      title={t('visual:visualBlueprint.toggleFilmingOrderChronological1')}
                      className="px-2 py-1.5 text-[10px] font-mono text-[#7dd3fc] hover:bg-[#24190F] border-r border-[#38bdf8]/35 cursor-pointer whitespace-nowrap"
                    >
                      {filmingOrderMode === 'chronological' ? '1→N' : t('visual:auto.bySetup')}
                    </button>
                    <button
                      type="button"
                      data-testid="blueprint-send-filming-btn"
                      onClick={() => onSendToFilmingMode(normalized, filmingOrderMode)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#060A0D] text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Clapperboard className="w-3.5 h-3.5" />
                      <span>{t('visual:visualBlueprint.filmingMode')}</span>
                    </button>
                  </div>
                )}

                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="blueprint-export-edl-btn"
                    onClick={handleExportEdl}
                    title={t('visual:visualBlueprint.exportCmx3600EdlFor')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#13222B] text-[11px] font-mono text-[#C5D4DC] hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3 text-[#2BB3C0]" />
                    <span>{t('visual:visualBlueprint.edl')}</span>
                  </button>
                  {editingSoftware === 'DaVinci Resolve' && (
                    <button
                      type="button"
                      data-testid="blueprint-export-csv-btn"
                      onClick={handleExportCsv}
                      title={t('visual:visualBlueprint.exportDavinciResolveTimelineMarkers')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#24353F] bg-[#0B1318] hover:bg-[#13222B] text-[11px] font-mono text-[#C5D4DC] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3 h-3 text-[#38bdf8]" />
                      <span>{t('visual:visualBlueprint.csv')}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Inline Remix Form (opens when Remix clicked or already remixed) */}
              {showRemixBar && (
                <form
                  onSubmit={(e) => void handleRemixSubmit(e)}
                  data-testid="blueprint-remix-form"
                  className="rounded-lg border border-[#2BB3C0]/35 bg-[#09151B] p-2.5 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={remixConcept}
                      onChange={(e) => setRemixConcept(e.target.value)}
                      placeholder={t('visual:visualBlueprint.yourConceptEGSolo')}
                      data-testid="blueprint-remix-input"
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-md bg-[#060B0F] border border-[#24353F] text-xs text-[#F1F5F6] placeholder:text-[#667D8A] focus:outline-none focus:border-[#2BB3C0]"
                    />
                    <button
                      type="submit"
                      disabled={isRemixing || !remixConcept.trim()}
                      data-testid="blueprint-remix-submit-btn"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2BB3C0] hover:bg-[#3CC8D6] text-[#060A0D] text-xs font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {isRemixing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{t('visual:visualBlueprint.remixing')}</span>
                        </>
                      ) : (
                        <>
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>{t('visual:visualBlueprint.remixBlueprintToMyConcept')}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {remixError && (
                    <p className="text-[11px] text-[#FCA5A5]" role="alert">
                      {remixError}
                    </p>
                  )}

                  {normalized.remixedVoiceover && normalized.remixedVoiceover.length > 0 && (
                    <div className="pt-1 border-t border-[#162933] space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setShowVoiceoverScript((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-[#7DE3ED] hover:text-white cursor-pointer"
                      >
                        {showVoiceoverScript ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>{t('visual:visualBlueprint.beatTimedVoiceover')}{normalized.remixedVoiceover.length}{t('visual:visualBlueprint.beats')}</span>
                      </button>
                      {showVoiceoverScript && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {normalized.remixedVoiceover.map((line) => (
                            <div
                              key={line.sceneNumber}
                              className="rounded border border-[#1B2E38] bg-[#060B0F] px-2.5 py-1.5 text-[11px] text-[#DCE6EA]"
                            >
                              <span className="font-mono text-[#2BB3C0] mr-1.5">
                                #{line.sceneNumber} ({formatTimestampMMSS(line.startSec)})
                              </span>
                              <span>{t('visual:visualBlueprint.ldquo')}{line.spokenLine}{t('visual:visualBlueprint.rdquo')}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>

          {/* Storyboard Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#152129]">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-mono uppercase tracking-wider text-[#9BB0BC]">{t('visual:visualBlueprint.storyboard')}{scenes.length} {scenes.length === 1 ? t('visual:visualBlueprint.scene') : t('visual:auto.scenes')}
              </h2>
              {normalized.remixedConcept && (
                <span className="px-2 py-0.5 rounded bg-[#2BB3C0]/15 border border-[#2BB3C0]/35 text-[10px] font-medium text-[#7DE3ED] truncate max-w-[260px]">{t('visual:visualBlueprint.remixed')}{normalized.remixedConcept}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleExpandAll}
                className="text-[11px] font-medium text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
              >
                {allExpanded ? t('visual:auto.collapseDetails') : t('visual:auto.expandAllDetails')}
              </button>
            </div>
          </div>

          {/* Scannable Filmmaker Scene Cards */}
          <div data-testid="blueprint-scenes-list" className="space-y-2.5">
            {scenes.map((sc) => {
              const meta = SETUP_GROUP_META[sc.setupGroup];
              const isPlaying = activeCutSceneNumber === sc.sceneNumber;
              const isExpanded = Boolean(expandedScenes[sc.sceneNumber]);
              const thumbSrc = sc.customImageDataUrl || sc.thumbnailDataUrl;
              const title = sc.sceneTitle || deriveShortSceneTitle(sc, sc.sceneNumber);
              const actionLine = sc.whatHappens || sc.actionAndSubject;
              const cutAudioLine = sc.cutAndAudio || sc.cutAndAudioTrigger;
              const lightingLine = sc.lightingAndColor || sc.lightingAndFraming;
              const soloTipLine = sc.soloTip || sc.soloCreatorTip;
              const cleanText = cleanOnScreenText(sc.onScreenText);
              const voLine = voiceoverByScene.get(sc.sceneNumber);

              return (
                <article
                  key={sc.sceneNumber}
                  id={`scene-card-${sc.sceneNumber}`}
                  data-testid={`blueprint-scene-card-${sc.sceneNumber}`}
                  className={`rounded-xl border transition-colors overflow-hidden min-w-0 ${
                    isPlaying
                      ? 'border-[#38bdf8] bg-[#11171C]'
                      : 'border-[#192831] bg-[#0A1116] hover:border-[#263C49]'
                  }`}
                >
                  {/* Default 2-Second Glance View */}
                  <div className="grid grid-cols-1 sm:grid-cols-[176px_minmax(0,1fr)] gap-3 p-3 items-start">
                    {/* Sharp Frame Thumbnail with Timestamp Pill + Click-to-Play Cut */}
                    <button
                      type="button"
                      disabled={!hasVideoPreview}
                      onClick={() => (isPlaying ? onStopSceneCut() : onPlaySceneCut(sc))}
                      aria-label={
                        isPlaying
                          ? t('visual:auto.stopScene', { v1: sc.sceneNumber })
                          : t('visual:auto.playSceneCut', { v1: sc.sceneNumber })
                      }
                      className={`group relative w-full rounded-lg overflow-hidden bg-[#05080B] border border-[#1B2B34] flex items-center justify-center shrink-0 text-left ${
                        thumbSrc ? 'aspect-video' : 'h-24 sm:h-auto sm:aspect-video'
                      } ${
                        hasVideoPreview ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={t('visual:auto.scene', { v1: sc.sceneNumber, v2: title })}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1 text-[#546B78]">
                          <Film className="w-5 h-5" />
                          <span className="text-[10px] font-mono">{t('visual:visualBlueprint.scene')}{' '}{sc.sceneNumber}</span>
                        </div>
                      )}

                      {/* Top-left scene index */}
                      <span
                        style={{
                          backgroundColor: '#060A0DD9',
                          borderColor: meta.border,
                          color: meta.color,
                        }}
                        className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold tabular-nums"
                      >
                        #{sc.sceneNumber}
                      </span>

                      {/* Bottom-left timestamp pill */}
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#060A0D]/85 border border-white/10 text-[10px] font-mono tabular-nums text-[#F1F5F6]">
                        {formatTimestampMMSS(sc.startSec)}–{formatTimestampMMSS(sc.endSec)}
                      </span>

                      {/* Play / Stop overlay */}
                      {hasVideoPreview && (
                        <span
                          className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                            isPlaying
                              ? 'bg-black/35 opacity-100'
                              : 'bg-black/30 opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-full bg-[#060A0D]/90 border border-[#38bdf8] flex items-center justify-center text-[#38bdf8]">
                            {isPlaying ? (
                              <Square className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            )}
                          </span>
                        </span>
                      )}
                    </button>

                    {/* Right Glance Content */}
                    <div className="min-w-0 space-y-2">
                      {/* Header Row: Bold Scene Title + Compact Tag Pills + Details & Remix Toggle */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[#F1F5F6] leading-tight break-words">
                              {title}
                            </h3>
                            <span className="text-[11px] font-mono tabular-nums text-[#7C95A3]">
                              {' '}· {sc.durationSec.toFixed(1)}s
                            </span>
                          </div>

                          {/* Compact Technical Tags: Shot Size, Angle, Move, Setup */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-[#101C24] border border-[#1E313D] text-[#D7E4EA] font-medium">
                              {sc.shotSize}
                            </span>
                            {' '}
                            <span className="px-2 py-0.5 rounded bg-[#101C24] border border-[#1E313D] text-[#B7CBD4]">
                              {sc.cameraAngle}
                            </span>
                            {' '}
                            <span className="px-2 py-0.5 rounded bg-[#101C24] border border-[#1E313D] text-[#B7CBD4]">
                              {sc.cameraMovement}
                            </span>
                            {' '}
                            <span
                              style={{
                                borderColor: meta.border,
                                backgroundColor: meta.bg,
                                color: '#F1F5F6',
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-medium"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: meta.color }}
                              />
                              <span>{meta.shortLabel}</span>
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          data-testid={`scene-details-toggle-${sc.sceneNumber}`}
                          onClick={() => toggleSceneDetails(sc.sceneNumber)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#22343F] bg-[#0D171E] hover:bg-[#152530] text-[11px] font-medium text-[#B8CDD6] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <span>{t('visual:visualBlueprint.detailsAmpRemix')}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 text-[#2BB3C0]" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-[#2BB3C0]" />
                          )}
                        </button>
                      </div>

                      {/* ONLY 2 Clean 1-Line Rows: Action + Cut / Audio */}
                      <div className="space-y-1 text-xs">
                        <p className="text-[#E6EFF2] leading-snug break-words">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#7DE3ED] mr-1.5">{t('visual:visualBlueprint.action')}</span>{' '}
                          {actionLine}
                        </p>
                        <p className="text-[#B5C8D1] leading-snug break-words">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#7dd3fc] mr-1.5">{t('visual:visualBlueprint.cutAudio')}</span>{' '}
                          {cutAudioLine}
                        </p>
                      </div>

                      {/* Tiny Quoted Text Badge ONLY if onScreenText is non-null */}
                      {cleanText && (
                        <div className="pt-0.5">
                          <span
                            data-testid={`scene-text-badge-${sc.sceneNumber}`}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#142029] border border-[#283E4C] text-[11px] text-[#E9F2F5] max-w-full"
                          >
                            <span className="font-mono text-[10px] uppercase text-[#7DE3ED] shrink-0">{t('visual:visualBlueprint.text')}</span>
                            <span className="truncate">{t('visual:visualBlueprint.ldquo')}{cleanText}{t('visual:visualBlueprint.rdquo')}</span>
                          </span>
                        </div>
                      )}

                      {/* Auto-expanded Your Recreation strip when user runs Remix (even before expanding full details) */}
                      {showRecreationStrip && !isExpanded && sc.yourRecreation && (
                        <div className="mt-1.5 rounded-lg border border-[#2BB3C0]/35 bg-[#08161D] px-2.5 py-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]">{t('visual:visualBlueprint.yourRecreation')}</span>
                            {voLine && (
                              <span className="text-[10px] font-mono text-[#7dd3fc] truncate">{t('visual:visualBlueprint.voLdquo')}{voLine}{t('visual:visualBlueprint.rdquo')}</span>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            value={sc.yourRecreation}
                            onChange={(e) =>
                              handleSceneFieldUpdate(sc.sceneNumber, {
                                yourRecreation: e.target.value,
                              })
                            }
                            data-testid={`scene-recreation-inline-${sc.sceneNumber}`}
                            className="w-full bg-transparent text-xs text-[#E8F4F7] leading-snug resize-none focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Progressive Disclosure Drawer (Details & Remix) */}
                  {isExpanded && (
                    <div
                      data-testid={`scene-details-drawer-${sc.sceneNumber}`}
                      className="px-3 py-3 border-t border-[#16232B] bg-[#070D11] space-y-3"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                        <div className="rounded-lg border border-[#192831] bg-[#0A1217] p-2.5 space-y-0.5">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]">{t('visual:visualBlueprint.lightingAmpColor')}</div>
                          <p className="text-[#DCE6EA] leading-snug break-words">{lightingLine}</p>
                        </div>

                        <div className="rounded-lg border border-[#192831] bg-[#0A1217] p-2.5 space-y-0.5">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]">{t('visual:visualBlueprint.lensDepth')}</div>
                          <p className="text-[#DCE6EA] leading-snug break-words">
                            {sc.lensAndDepth}
                          </p>
                        </div>

                        <div className="rounded-lg border border-[#192831] bg-[#0A1217] p-2.5 space-y-0.5">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7dd3fc]">{t('visual:visualBlueprint.soloTip')}</div>
                          <p className="text-[#DCE6EA] leading-snug break-words">{soloTipLine}</p>
                        </div>
                      </div>

                      {voLine && (
                        <div className="rounded-lg border border-[#2A2218] bg-[#130E09] px-3 py-2 text-xs text-[#F4E3D1]">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#7dd3fc] mr-1.5">{t('visual:visualBlueprint.beatVo')}</span>{t('visual:visualBlueprint.ldquo')}{voLine}{t('visual:visualBlueprint.rdquo')}</div>
                      )}

                      {/* Editable Your Recreation + Custom Ref Still Upload */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor={`scene-recreation-${sc.sceneNumber}`}
                            className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]"
                          >{t('visual:visualBlueprint.yourRecreationPlan')}</label>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#24353F] bg-[#0C151B] hover:border-[#2BB3C0] text-[11px] text-[#C5D4DC] hover:text-white cursor-pointer">
                              <ImagePlus className="w-3 h-3 text-[#2BB3C0]" />
                              <span>{t('visual:visualBlueprint.customRefStill')}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="sr-only"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  const compressed = await compressReferenceImageDataUrl(file);
                                  if (compressed) {
                                    handleSceneFieldUpdate(sc.sceneNumber, {
                                      customImageDataUrl: compressed,
                                    });
                                  }
                                }}
                              />
                            </label>

                            {sc.customImageDataUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSceneFieldUpdate(sc.sceneNumber, {
                                    customImageDataUrl: undefined,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-[#9EB2BC] hover:text-white cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                                <span>{t('visual:visualBlueprint.resetFrame')}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <textarea
                          id={`scene-recreation-${sc.sceneNumber}`}
                          data-testid={`scene-recreation-input-${sc.sceneNumber}`}
                          rows={2}
                          value={sc.yourRecreation || ''}
                          onChange={(e) =>
                            handleSceneFieldUpdate(sc.sceneNumber, {
                              yourRecreation: e.target.value,
                            })
                          }
                          placeholder={t('visual:visualBlueprint.writeYourOwnShotVariation')}
                          className="w-full rounded-lg border border-[#1E2E37] bg-[#060B0F] px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B727F] focus:outline-none focus:border-[#2BB3C0]"
                        />
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Proactive Next Moves — Clean Bottom Row (keeps Scene #1 immediately above the fold) */}
          {onTriggerNextMoveChip && nextMoveChips.length > 0 && (
            <div
              data-testid="blueprint-next-moves-row"
              className="rounded-xl border border-[#1B2B34] bg-[#0A1116] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#7DE3ED]">
                <Zap className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{t('visual:visualBlueprint.nextMoves')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {nextMoveChips.map((chip, idx) => (
                  <button
                    key={chip.id || `next-move-${idx}`}
                    type="button"
                    data-testid={`blueprint-next-move-${chip.id || idx}`}
                    onClick={() => onTriggerNextMoveChip(chip, normalized)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#243946] bg-[#0D1820] hover:bg-[#142633] hover:border-[#2BB3C0]/60 text-xs font-medium text-[#E5F0F4] transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-[#2BB3C0] shrink-0" />
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Secondary Tab: Critique & Hook Audit */
        <div
          className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-4 pb-28 space-y-4"
          data-testid="blueprint-critique-view"
        >
          <div className="rounded-xl border border-[#1B2B34] bg-[#090F13] p-4 space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:visualBlueprint.overallPerformanceDiagnosis')}{normalized.fileName} ({canonicalDurationLabel})
            </div>
            <p className="text-sm font-semibold text-[#F1F5F6] leading-relaxed">
              {normalized.overallScoreWhyItWorked}
            </p>
            <p className="text-xs text-[#9EB2BC]">{normalized.summary}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#1F3A30] bg-[#071510] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#34D399]">
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('visual:visualBlueprint.whatAposSWorking')}</span>
              </div>
              <ul className="space-y-1.5 text-xs text-[#D5E6DF]">
                {critique.whatsWorking.map((item, i) => (
                  <li key={i} className="leading-snug">
                    • {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-[#442C1F] bg-[#160F0B] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#38bdf8]">
                <AlertCircle className="w-4 h-4" />
                <span>{t('visual:visualBlueprint.whatAposSNotWorking')}</span>
              </div>
              {critique.whatsNotWorking.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#EBDAD0]">
                  {critique.whatsNotWorking.map((item, i) => (
                    <li key={i} className="leading-snug">
                      • {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#A99B93]">{t('visual:visualBlueprint.tightExecutionReRunFresh')}</p>
              )}
            </div>

            <div className="rounded-xl border border-[#203846] bg-[#09151C] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#7DE3ED]">
                <Target className="w-4 h-4" />
                <span>{fixActionsDisplay.headingLabel}</span>
              </div>
              {fixActionsDisplay.items.length > 0 ? (
                <ol className="space-y-1.5 text-xs text-[#DCE9EE]">
                  {fixActionsDisplay.items.map((item, i) => (
                    <li key={i} className="leading-snug">
                      <span className="font-mono text-[#2BB3C0] mr-1">0{i + 1}.</span>{' '}
                      {item}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[#9EB2BC]">{t('visual:visualBlueprint.noCriticalFixActionsFlagged')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-[#1C2C35] bg-[#090F13] p-3 space-y-1">
              <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:visualBlueprint.k01VisualHook')}</div>
              <p className="text-xs text-[#E2EBEE] leading-snug">
                {normalized.hookDeconstruction.visualHook}
              </p>
            </div>
            <div className="rounded-lg border border-[#1C2C35] bg-[#090F13] p-3 space-y-1">
              <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:visualBlueprint.k02SpokenHook')}</div>
              <p className="text-xs text-[#E2EBEE] leading-snug">
                {normalized.hookDeconstruction.spokenHook || t('visual:auto.visualFirstOpeningHook')}
              </p>
            </div>
            <div className="rounded-lg border border-[#1C2C35] bg-[#090F13] p-3 space-y-1">
              <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:visualBlueprint.k03OnScreenText')}</div>
              <p className="text-xs text-[#E2EBEE] leading-snug">
                {normalized.hookDeconstruction.onScreenTextStyle}
              </p>
            </div>
            <div className="rounded-lg border border-[#1C2C35] bg-[#090F13] p-3 space-y-1">
              <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:visualBlueprint.k04AudioAmpSfx')}</div>
              <p className="text-xs text-[#E2EBEE] leading-snug">
                {normalized.hookDeconstruction.audioAndSfxHook}
              </p>
            </div>
          </div>

          {normalized.adaptedIdeas.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#38bdf8]">
                <Lightbulb className="w-3.5 h-3.5" />
                <span>{t('visual:visualBlueprint.adaptedOriginalConcepts')}</span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {normalized.adaptedIdeas.map((idea, idx) => (
                  <div
                    key={idea.id || `adapted-idea-${idx}`}
                    className="rounded-xl border border-[#1D2D36] bg-[#090F13] p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-[#F1F5F6]">{idea.title}</div>
                      <div className="text-[11px] text-[#7DE3ED]">{idea.subtitle}</div>
                      <p className="text-[11px] text-[#A9BCC6] leading-snug">
                        {idea.visualHookConcept}
                      </p>
                    </div>
                    {(onDraftFromIdea || onSendIdeaToBrainstorm) && (
                      <div className="flex items-center gap-1.5 pt-1">
                        {onDraftFromIdea && (
                          <button
                            type="button"
                            disabled={draftingIdeaId === idea.id}
                            onClick={() => void onDraftFromIdea(idea, targetSeconds, brandNotes)}
                            className="flex-1 px-2.5 py-1.5 rounded bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#060A0D] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {draftingIdeaId === idea.id ? 'Drafting...' : t('visual:auto.draftScript')}
                          </button>
                        )}
                        {onSendIdeaToBrainstorm && (
                          <button
                            type="button"
                            onClick={() => onSendIdeaToBrainstorm(idea, targetSeconds)}
                            className="px-2.5 py-1.5 rounded border border-[#24353F] bg-[#0D161C] text-[11px] text-[#E2EBEE] hover:border-[#2BB3C0] cursor-pointer"
                          >{t('visual:visualBlueprint.brainstorm')}</button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
