import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  AlertTriangle,
  AudioLines,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Film,
  Focus,
  Layers,
  LayoutGrid,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import type { VisualKitSummary } from './visual-studio/types';
import { aiFetch } from '../utils/aiClientUtils';
import { MobileSheet } from './layout/MobileSheet';
import {
  DEFAULT_SILENCE_OPTIONS,
  computeEditedTimelineStats,
  detectSilenceAndSegmentsFromSamples,
  findSkipCutPlaybackAction,
  hasMultiClipSegments,
  mergeAiAlignmentIntoSegments,
  mergeSilenceRecalcPreservingManualOverrides,
  mixAudioBufferToMono,
  type RoughCutSegment,
  type SilenceAnalysisResult,
  type SilenceDetectionOptions,
} from '../services/videoEditor/audioSilenceAnalyzer';
import { extractCompactMonoWavForAi } from '../services/videoEditor/monoAudioExtractor';
import {
  toNativeAudioBuffer,
  type AudioBufferLike,
} from '../services/videoEditor/offlineAudioMaster';
import {
  VOICE_POLISH_PRESETS,
  attachVoicePolishController,
  type VoicePolishController,
  type VoicePolishPreset,
} from '../services/videoEditor/voicePolishChain';
import {
  downloadFcpxml,
  formatCutSheetText,
  generateFcpxmlV110,
  type SupportedFcpxmlFps,
} from '../services/videoEditor/fcpxmlExporter';
import {
  detectExportCapabilities,
  type ExportCapabilities,
  type ExportResolutionPreset,
} from '../services/videoEditor/exportCapabilities';
import type { RoughCutExportProgress } from '../services/videoEditor/webCodecsMp4Exporter';
import { createLocalDemoVideoClipFile } from '../utils/demoVideoClipGenerator';
import {
  DEFAULT_AUTO_PUNCH_IN,
  ZOOM_CUT_MODES,
  computeSegmentPunchInMap,
  getPunchInScaleAtSourceTime,
  type AutoPunchInConfig,
  type PunchInScalePct,
} from '../services/videoEditor/punchInPlanner';
import {
  CAPTION_ANIMATION_STYLES,
  CAPTION_STYLE_PRESETS,
  computeCaptionAnimationFrame,
  downloadSrtFile,
  exportSrt,
  findActiveCaptionCueAtTime,
  generateFallbackCaptionCuesFromSegments,
  remapCaptionCuesToEditedTimeline,
  resolveCreatorDnaCaptionTheme,
  type CaptionAnimationStyle,
  type CaptionCue,
  type CaptionPlacement,
  type CaptionStylePreset,
} from '../services/videoEditor/captionEngine';
import {
  SFX_CUE_PRESETS,
  autoSuggestSfxCuesForTimeline,
  createSfxCue,
  playSfxCueAudition,
  type RoughCutSfxCue,
  type SfxCueKind,
} from '../services/videoEditor/sfxLayerEngine';
import {
  clearLocalRoughCutEdl,
  doesFileMatchEdlFingerprint,
  resolveBestRoughCutEdl,
  sanitizeRoughCutEdl,
  saveLocalRoughCutEdl,
  type RoughCutEdl,
  type RoughCutMusicLaneConfig,
} from '../services/videoEditor/roughCutEdlStorage';
import {
  assembleClipsLocallyFallback,
  buildSequenceTimelineLayout,
  findActiveBrollOverlayAtTime,
  mapEditedTimeToClipTarget,
  mapSourceTimeToEditedTime,
  prepareClipsAudioSlicesForAi,
  processClipsSequentially,
  revokeClipObjectUrl,
  toClipFingerprint,
  type BrollOverlayItem,
  type RoughCutClip,
} from '../services/videoEditor/multiClipPool';
import {
  buildAutoDuckingEnvelope,
  evaluateDuckingGainAtTime,
  extractSpeechWindowsFromEditedSegments,
} from '../services/videoEditor/autoDuckingEngine';
import {
  analyzeRetentionHeatmap,
  applyRetentionWarningFix,
  type RetentionWarning,
} from '../services/videoEditor/retentionHeatmapEngine';
import {
  VIDEO_EDITOR_TABS,
  countActivePolishEnhancements,
  formatExportDefaultSummary,
  getAiAlignActionLabel,
  shouldShowExportStudio,
  shouldShowMediaPoolSection,
  type VideoEditorTab,
} from '../services/videoEditor/videoEditorUiModel';

export const STANDALONE_ROUGH_CUT_PROJECT_ID = 'standalone-rough-cut';

export interface RoughCutLiveEditorState {
  clipCount: number;
  cutCount: number;
  savedSec: number;
  missingBeats: number[];
}

export interface ScriptRoughCutEditorProps {
  script?: ScriptBlueprint | null;
  visualKit?: VisualKitSummary | null;
  onUpdateScript?: (script: ScriptBlueprint) => void;
  onEditorStateChange?: (state: RoughCutLiveEditorState) => void;
}

interface ExportReceiptState {
  url: string;
  fileName: string;
  containerLabel: string;
  width: number;
  height: number;
  sizeBytes: number;
  inputLufs: number;
  outputLufs: number;
  peakDbTp: number;
  durationSec: number;
}

function formatTimeMMSS(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatDetailedTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const rem = (safe % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

function formatBytesCompact(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe >= 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(safe / 1024))} KB`;
}

function triggerBlobDownload(url: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

const SUPPORTED_FPS_OPTIONS: readonly SupportedFcpxmlFps[] = [24, 25, 30, 60];
const PUNCH_IN_SCALE_OPTIONS: readonly PunchInScalePct[] = [108, 112, 116];
const DUCK_DEPTH_OPTIONS = [
  { db: -12, label: '-12 dB (Subtle)' },
  { db: -16, label: '-16 dB (Balanced)' },
  { db: -22, label: '-22 dB (Deep)' },
] as const;

interface SoundsLibraryTrackOption {
  audio_id: string;
  title: string;
  artist: string;
  duration_ms: number | null;
  audio_stream_url: string | null;
  r2_audio_url?: string | null;
}

interface SfxLibraryTrackOption {
  id: string;
  title: string;
  category: string;
  duration_ms: number | null;
  public_url?: string | null;
}

async function decodeAudioArrayBuffer(arrayBuffer: ArrayBuffer): Promise<AudioBufferLike> {
  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtxCtor) {
    throw new Error('WebAudio API is unavailable to decode music track.');
  }
  const ctx = new AudioCtxCtor();
  try {
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore close error
    }
  }
}

export const ScriptRoughCutEditor: React.FC<ScriptRoughCutEditorProps> = ({
  script = null,
  visualKit = null,
  onUpdateScript,
  onEditorStateChange,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const edlStorageId = script?.id || STANDALONE_ROUGH_CUT_PROJECT_ID;
  const effectiveScriptTitle = script?.title?.trim() || 'Freeform Rough Cut';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const addClipsInputRef = useRef<HTMLInputElement | null>(null);
  const musicFileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const brollVideoRef = useRef<HTMLVideoElement | null>(null);
  const voicePolishRef = useRef<VoicePolishController | null>(null);
  const waveformSvgRef = useRef<SVGSVGElement | null>(null);

  // Multi-clip local pool + primary clip state
  const [clips, setClips] = useState<RoughCutClip[]>([]);
  const [primaryClipId, setPrimaryClipId] = useState<string | null>(null);
  const [activeVideoClipId, setActiveVideoClipId] = useState<string | null>(null);
  const [brollOverlays, setBrollOverlays] = useState<BrollOverlayItem[]>([]);
  const [clipDecodeProgress, setClipDecodeProgress] = useState<{
    index: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [isAssemblingMultiClip, setIsAssemblingMultiClip] = useState(false);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isCreatingDemoClip, setIsCreatingDemoClip] = useState(false);

  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodedAudioBuffer, setDecodedAudioBuffer] = useState<AudioBufferLike | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [segments, setSegments] = useState<RoughCutSegment[]>([]);
  const [latestSilenceAnalysis, setLatestSilenceAnalysis] =
    useState<SilenceAnalysisResult | null>(null);

  const [silenceOptions, setSilenceOptions] = useState<SilenceDetectionOptions>(
    DEFAULT_SILENCE_OPTIONS
  );

  // Playback & Voice DSP state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [editedPlayheadSec, setEditedPlayheadSec] = useState(0);
  const [previewCutsEnabled, setPreviewCutsEnabled] = useState(true);
  const [voicePreset, setVoicePreset] = useState<VoicePolishPreset>('clean_voice');

  // Auto Punch-In Zoom & Safe Zones
  const [autoPunchIn, setAutoPunchIn] = useState<AutoPunchInConfig>(DEFAULT_AUTO_PUNCH_IN);
  const [safeZoneOverlay, setSafeZoneOverlay] = useState(false);

  // Creator DNA Captions state
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionStylePreset, setCaptionStylePreset] = useState<CaptionStylePreset>('dna_clean');
  const [captionAnimationStyle, setCaptionAnimationStyle] = useState<CaptionAnimationStyle>('pop');
  const [captionPlacement, setCaptionPlacement] = useState<CaptionPlacement>('lower_third');
  const [captionCues, setCaptionCues] = useState<CaptionCue[]>([]);

  // Independent SFX Layering Track (persisted separately from Background Music!)
  const [sfxCues, setSfxCues] = useState<RoughCutSfxCue[]>([]);
  const lastFiredSfxCueRef = useRef<{ id: string; playheadSec: number } | null>(null);

  // Sounds Library & Auto-Ducking Music Lane state
  const [musicTrack, setMusicTrack] = useState<RoughCutMusicLaneConfig | null>(null);
  const [musicAudioBuffer, setMusicAudioBuffer] = useState<AudioBufferLike | null>(null);
  const [isLoadingMusicAudio, setIsLoadingMusicAudio] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [musicPanelExpanded, setMusicPanelExpanded] = useState(false);
  const [musicCatalogTab, setMusicCatalogTab] = useState<'library' | 'sfx'>('library');
  const [musicSearchQuery, setMusicSearchQuery] = useState('');
  const [libraryTracks, setLibraryTracks] = useState<SoundsLibraryTrackOption[]>([]);
  const [sfxItems, setSfxItems] = useState<SfxLibraryTrackOption[]>([]);
  const [isFetchingMusicCatalog, setIsFetchingMusicCatalog] = useState(false);

  // Swipe-Risk Retention Heatmap state
  const [selectedWarningId, setSelectedWarningId] = useState<string | null>(null);

  // Persistent EDL & Smart Relink state
  const [savedEdl, setSavedEdl] = useState<RoughCutEdl | null>(() =>
    resolveBestRoughCutEdl(edlStorageId, script?.roughCutEdl)
  );
  const [relinkNotice, setRelinkNotice] = useState<string | null>(null);

  // AI Script Alignment state
  const [isAligningAi, setIsAligningAi] = useState(false);
  const [aiStepLabel, setAiStepLabel] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [missingBeats, setMissingBeats] = useState<number[]>([]);

  // Export & Mobile Drawer state
  const [exportResolution, setExportResolution] = useState<ExportResolutionPreset>('1080p');
  const [exportFps, setExportFps] = useState<SupportedFcpxmlFps>(30);
  const [normalizeTo14Lufs, setNormalizeTo14Lufs] = useState(true);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number } | null>(
    null
  );
  const [exportCapabilities, setExportCapabilities] = useState<ExportCapabilities | null>(null);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [exportProgress, setExportProgress] = useState<RoughCutExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportReceipt, setExportReceipt] = useState<ExportReceiptState | null>(null);
  const [copiedCutSheet, setCopiedCutSheet] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [mobileTuneSheetOpen, setMobileTuneSheetOpen] = useState(false);

  // Simplified 3-tab mobile-first studio layout & progressive disclosure state
  const [activeEditorTab, setActiveEditorTab] = useState<VideoEditorTab>('cut');
  const [segmentsExpanded, setSegmentsExpanded] = useState(false);
  const [tuneSlidersExpanded, setTuneSlidersExpanded] = useState(false);
  const [proExportExpanded, setProExportExpanded] = useState(false);

  const exportAbortRef = useRef<AbortController | null>(null);
  const receiptUrlRef = useRef<string | null>(null);
  const lastSavedSignatureRef = useRef<string>('');
  const latestScriptRef = useRef<ScriptBlueprint | null>(script);
  latestScriptRef.current = script;
  const latestEdlStorageIdRef = useRef<string>(edlStorageId);
  latestEdlStorageIdRef.current = edlStorageId;
  const onUpdateScriptRef = useRef(onUpdateScript);
  onUpdateScriptRef.current = onUpdateScript;
  const onEditorStateChangeRef = useRef(onEditorStateChange);
  onEditorStateChangeRef.current = onEditorStateChange;

  const clipsRef = useRef<RoughCutClip[]>(clips);
  clipsRef.current = clips;
  const pendingClipSeekRef = useRef<{
    clipId: string;
    srcTimeSec: number;
    autoPlay: boolean;
  } | null>(null);

  const musicAudioCtxRef = useRef<AudioContext | null>(null);
  const musicSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const musicGainNodeRef = useRef<GainNode | null>(null);

  const revokeReceiptUrl = useCallback(() => {
    if (receiptUrlRef.current) {
      URL.revokeObjectURL(receiptUrlRef.current);
      receiptUrlRef.current = null;
    }
  }, []);

  const dnaTheme = useMemo(() => resolveCreatorDnaCaptionTheme(visualKit), [visualKit]);

  const scriptBeats = useMemo(
    () =>
      (script?.timeline || []).map((b, idx) => ({
        index: idx + 1,
        label: (b.section || `Beat ${idx + 1}`).trim(),
        spokenText: (b.spokenScript || b.voiceover || '').trim(),
      })),
    [script?.timeline]
  );

  // Sync saved EDL when switching active scripts cleanly (or toggling Freeform mode)
  useEffect(() => {
    const resolved = resolveBestRoughCutEdl(edlStorageId, script?.roughCutEdl);
    setSavedEdl(resolved);
    setRelinkNotice(null);

    if (resolved && !videoFile) {
      setSilenceOptions((prev) => ({
        ...prev,
        silenceThresholdDb: resolved.silenceSettings.silenceThresholdDb,
        minSilenceSec: resolved.silenceSettings.minSilenceSec,
        paddingMs: resolved.silenceSettings.paddingMs,
      }));
      setVoicePreset(resolved.voicePreset);
      setNormalizeTo14Lufs(resolved.normalizeTo14Lufs);
      setAutoPunchIn(resolved.autoPunchIn);
      setSafeZoneOverlay(resolved.safeZoneOverlay);
      setCaptionsEnabled(resolved.captions.enabled);
      setCaptionStylePreset(resolved.captions.stylePreset);
      setCaptionAnimationStyle(resolved.captions.animationStyle ?? 'pop');
      setCaptionPlacement(resolved.captions.placement);
      setCaptionCues(resolved.captions.cues);
      if (resolved.brollOverlays) {
        setBrollOverlays(resolved.brollOverlays);
      }
      if (resolved.musicLane) {
        setMusicTrack(resolved.musicLane);
      }
      setSfxCues(resolved.sfxCues ?? []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edlStorageId]);

  // Revoke all local clip objectUrls cleanly on unmount
  useEffect(() => {
    return () => {
      clipsRef.current.forEach((c) => revokeClipObjectUrl(c));
    };
  }, []);

  // Clean up export receipt URL, music AudioContext, and active export on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      revokeReceiptUrl();
      try {
        musicSourceNodeRef.current?.stop();
        musicSourceNodeRef.current?.disconnect();
      } catch {
        // ignore
      }
      try {
        void musicAudioCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [revokeReceiptUrl]);

  // Probe WebCodecs GPU capabilities for the active resolution/FPS/dimensions
  useEffect(() => {
    let cancelled = false;
    void detectExportCapabilities({
      width: videoDimensions?.width ?? 1080,
      height: videoDimensions?.height ?? 1920,
      fps: exportFps,
      resolution: exportResolution,
    }).then((caps) => {
      if (!cancelled) {
        setExportCapabilities(caps);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [exportFps, exportResolution, videoDimensions]);

  // Bind WebAudio Voice Polish chain safely (WeakMap prevents InvalidStateError across mounts)
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoObjectUrl) return;
    const ctrl = attachVoicePolishController(videoEl, voicePreset);
    voicePolishRef.current = ctrl;
    return () => {
      ctrl.destroy();
      if (voicePolishRef.current === ctrl) {
        voicePolishRef.current = null;
      }
    };
    // Intentionally attach once per mounted video element
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(videoObjectUrl)]);

  // Sync live Voice Polish preset changes
  useEffect(() => {
    voicePolishRef.current?.setPreset(voicePreset);
  }, [voicePreset]);

  // Recalculate silence cuts dynamically whenever sensitivity sliders move (preserving manual & AI cuts)
  // In multi-clip assembled mode, keep assembled sequence intact unless user only has single raw clip
  useEffect(() => {
    if (!decodedAudioBuffer) return;
    if (hasMultiClipSegments(segments) || clips.length > 1) return;
    const mono = mixAudioBufferToMono(decodedAudioBuffer);
    const updated = detectSilenceAndSegmentsFromSamples(
      mono,
      decodedAudioBuffer.sampleRate,
      decodedAudioBuffer.duration,
      silenceOptions
    );
    setLatestSilenceAnalysis(updated);
    setWaveformPeaks(updated.waveformPeaks);
    setSegments((prev) => mergeSilenceRecalcPreservingManualOverrides(prev, updated));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    decodedAudioBuffer,
    silenceOptions.silenceThresholdDb,
    silenceOptions.minSilenceSec,
    silenceOptions.paddingMs,
  ]);

  // Auto-persist lightweight EDL (`<= 24 KB`, zero binary media) to localStorage + studio_records
  useEffect(() => {
    if (!videoFile || segments.length === 0 || durationSec <= 0) return;

    const candidate: RoughCutEdl = {
      version: 1,
      fileFingerprint: {
        name: videoFile.name,
        sizeBytes: videoFile.size,
        durationSec: Math.round(durationSec * 1000) / 1000,
      },
      ...(clips.length > 0 ? { clips: clips.map(toClipFingerprint) } : {}),
      ...(brollOverlays.length > 0 ? { brollOverlays } : {}),
      ...(musicTrack ? { musicLane: musicTrack } : {}),
      ...(sfxCues.length > 0 ? { sfxCues } : {}),
      silenceSettings: {
        silenceThresholdDb: silenceOptions.silenceThresholdDb,
        minSilenceSec: silenceOptions.minSilenceSec,
        paddingMs: silenceOptions.paddingMs,
      },
      voicePreset,
      normalizeTo14Lufs,
      autoPunchIn,
      safeZoneOverlay,
      segments,
      captions: {
        enabled: captionsEnabled,
        stylePreset: captionStylePreset,
        animationStyle: captionAnimationStyle,
        placement: captionPlacement,
        cues: captionCues,
      },
      ...(aiSummary ? { aiSummary } : {}),
      ...(missingBeats.length > 0 ? { missingBeats } : {}),
      updatedAt: new Date().toISOString(),
    };

    const sanitized = sanitizeRoughCutEdl(candidate);
    if (!sanitized) return;

    const { updatedAt: _ignoredTs, ...contentOnly } = sanitized;
    const signature = JSON.stringify(contentOnly);
    if (signature === lastSavedSignatureRef.current) return;

    const timer = window.setTimeout(() => {
      lastSavedSignatureRef.current = signature;
      const savedLocal = saveLocalRoughCutEdl(latestEdlStorageIdRef.current, sanitized);
      if (savedLocal) {
        setSavedEdl(savedLocal);
      }
      if (onUpdateScriptRef.current && latestScriptRef.current) {
        onUpdateScriptRef.current({
          ...latestScriptRef.current,
          roughCutEdl: sanitized,
          updatedAt: sanitized.updatedAt,
        });
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    aiSummary,
    autoPunchIn,
    brollOverlays,
    captionAnimationStyle,
    captionCues,
    captionPlacement,
    captionStylePreset,
    captionsEnabled,
    clips,
    durationSec,
    missingBeats,
    musicTrack,
    normalizeTo14Lufs,
    safeZoneOverlay,
    segments,
    sfxCues,
    silenceOptions.minSilenceSec,
    silenceOptions.paddingMs,
    silenceOptions.silenceThresholdDb,
    videoFile,
    voicePreset,
  ]);

  const sequenceLayout = useMemo(
    () => buildSequenceTimelineLayout(segments, primaryClipId || '__primary__'),
    [segments, primaryClipId]
  );

  const isMultiClipTimeline = useMemo(
    () => hasMultiClipSegments(segments) || clips.length > 1,
    [segments, clips.length]
  );

  // Live SFX Layer Trigger during preview playback
  useEffect(() => {
    if (!isPlaying || sfxCues.length === 0) {
      if (!isPlaying) lastFiredSfxCueRef.current = null;
      return;
    }
    const playhead = isMultiClipTimeline ? editedPlayheadSec : currentTimeSec;
    const matched = sfxCues.find(
      (cue) => cue.enabled && Math.abs(playhead - cue.timeSec) <= 0.14
    );
    if (matched) {
      const prev = lastFiredSfxCueRef.current;
      if (!prev || prev.id !== matched.id || Math.abs(playhead - prev.playheadSec) > 0.5) {
        lastFiredSfxCueRef.current = { id: matched.id, playheadSec: playhead };
        playSfxCueAudition(matched.kind, matched.volumeDb);
      }
    }
  }, [isPlaying, isMultiClipTimeline, editedPlayheadSec, currentTimeSec, sfxCues]);

  const speechWindows = useMemo(
    () => extractSpeechWindowsFromEditedSegments(segments, primaryClipId || '__primary__'),
    [segments, primaryClipId]
  );

  const musicDuckingEnvelope = useMemo(() => {
    if (!musicTrack || !musicTrack.enabled) return [];
    const totalEdited = Math.max(0.1, sequenceLayout.totalEditedSec || durationSec || 1);
    return buildAutoDuckingEnvelope({
      editedDurationSec: totalEdited,
      speechWindows,
      baseVolumeDb: musicTrack.baseVolumeDb,
      duckedVolumeDb: musicTrack.duckedVolumeDb,
      enabled: musicTrack.duckingEnabled,
    });
  }, [musicTrack, sequenceLayout.totalEditedSec, durationSec, speechWindows]);

  const stopMusicPreview = useCallback(() => {
    if (musicSourceNodeRef.current) {
      try {
        musicSourceNodeRef.current.stop();
        musicSourceNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      musicSourceNodeRef.current = null;
    }
    if (musicGainNodeRef.current) {
      try {
        musicGainNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      musicGainNodeRef.current = null;
    }
  }, []);

  const startMusicPreviewAtEditedTime = useCallback(
    async (editedSec: number) => {
      stopMusicPreview();
      if (!musicTrack || !musicTrack.enabled || !musicAudioBuffer) return;

      const AudioCtxCtor =
        typeof window !== 'undefined'
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!AudioCtxCtor) return;

      try {
        if (!musicAudioCtxRef.current || musicAudioCtxRef.current.state === 'closed') {
          musicAudioCtxRef.current = new AudioCtxCtor();
        }
        const ctx = musicAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const nativeBuf = toNativeAudioBuffer(musicAudioBuffer);
        const srcNode = ctx.createBufferSource();
        srcNode.buffer = nativeBuf;
        srcNode.loop = true;

        const gainNode = ctx.createGain();
        const now = ctx.currentTime;
        const env = musicDuckingEnvelope;
        const startGain = evaluateDuckingGainAtTime(env, editedSec);
        gainNode.gain.setValueAtTime(startGain, now);
        for (const pt of env) {
          if (pt.timeSec > editedSec + 0.002) {
            gainNode.gain.linearRampToValueAtTime(pt.gainLinear, now + (pt.timeSec - editedSec));
          }
        }

        srcNode.connect(gainNode);
        gainNode.connect(ctx.destination);

        const offset =
          ((musicTrack.startOffsetSec || 0) + Math.max(0, editedSec)) %
          Math.max(0.1, nativeBuf.duration);
        srcNode.start(now, offset);

        musicSourceNodeRef.current = srcNode;
        musicGainNodeRef.current = gainNode;
      } catch {
        // non-fatal audio context restriction
      }
    },
    [musicAudioBuffer, musicDuckingEnvelope, musicTrack, stopMusicPreview]
  );

  // Re-sync live music preview if music track settings change while playing
  useEffect(() => {
    if (!isPlaying) return;
    if (!musicTrack?.enabled || !musicAudioBuffer) {
      stopMusicPreview();
      return;
    }
    void startMusicPreviewAtEditedTime(editedPlayheadSec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    musicTrack?.enabled,
    musicTrack?.duckingEnabled,
    musicTrack?.baseVolumeDb,
    musicTrack?.duckedVolumeDb,
    musicTrack?.startOffsetSec,
    musicAudioBuffer,
  ]);

  // Sync muted B-roll cutaway overlay video whenever activeBrollMatch changes
  const activeBrollMatch = useMemo(
    () => findActiveBrollOverlayAtTime(brollOverlays, editedPlayheadSec),
    [brollOverlays, editedPlayheadSec]
  );
  const activeBrollClip = useMemo(
    () => (activeBrollMatch ? clips.find((c) => c.clipId === activeBrollMatch.overlay.clipId) ?? null : null),
    [activeBrollMatch, clips]
  );

  useEffect(() => {
    const bEl = brollVideoRef.current;
    if (!bEl) return;
    if (!activeBrollMatch || !activeBrollClip) {
      if (!bEl.paused) bEl.pause();
      return;
    }
    if (bEl.getAttribute('data-clip-id') !== activeBrollClip.clipId) {
      bEl.src = activeBrollClip.objectUrl;
      bEl.setAttribute('data-clip-id', activeBrollClip.clipId);
    }
    if (Math.abs((bEl.currentTime || 0) - activeBrollMatch.brollSourceTimeSec) > 0.22) {
      try {
        bEl.currentTime = activeBrollMatch.brollSourceTimeSec;
      } catch {
        // ignore metadata not ready
      }
    }
    if (isPlaying && bEl.paused) {
      void bEl.play().catch(() => {});
    } else if (!isPlaying && !bEl.paused) {
      bEl.pause();
    }
  }, [activeBrollClip, activeBrollMatch, isPlaying]);

  // Keep latest refs for smooth 60fps requestAnimationFrame playback across single or multi-clip timelines
  const segmentsRef = useRef<RoughCutSegment[]>(segments);
  segmentsRef.current = segments;
  const previewCutsRef = useRef<boolean>(previewCutsEnabled);
  previewCutsRef.current = previewCutsEnabled;
  const sequenceLayoutRef = useRef(sequenceLayout);
  sequenceLayoutRef.current = sequenceLayout;
  const isMultiClipRef = useRef(isMultiClipTimeline);
  isMultiClipRef.current = isMultiClipTimeline;
  const activeVideoClipIdRef = useRef<string | null>(activeVideoClipId ?? primaryClipId);
  activeVideoClipIdRef.current = activeVideoClipId ?? primaryClipId;
  const clipsByIdMap = useMemo(() => {
    const map = new Map<string, RoughCutClip>();
    clips.forEach((c) => map.set(c.clipId, c));
    return map;
  }, [clips]);
  const clipsByIdMapRef = useRef(clipsByIdMap);
  clipsByIdMapRef.current = clipsByIdMap;
  const editedPlayheadRef = useRef(editedPlayheadSec);
  editedPlayheadRef.current = editedPlayheadSec;

  const activeVideoClip =
    (activeVideoClipId && clipsByIdMap.get(activeVideoClipId)) ||
    (primaryClipId && clipsByIdMap.get(primaryClipId)) ||
    clips[0] ||
    null;
  const stageVideoSrc = activeVideoClip?.objectUrl || videoObjectUrl || '';

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoObjectUrl) return;

    let rafId = 0;
    const tick = () => {
      const t = videoEl.currentTime;
      setCurrentTimeSec(t);

      if (!videoEl.paused && !videoEl.ended) {
        const layout = sequenceLayoutRef.current;
        const activeCid = activeVideoClipIdRef.current || '__primary__';

        if (isMultiClipRef.current && previewCutsRef.current && layout.slots.length > 0) {
          // Multi-clip / sequence playback: step across slots smoothly and switch <video> src across clips
          let slotIdx = layout.slots.findIndex(
            (s) =>
              s.clipId === activeCid &&
              t >= s.srcStartSec - 0.04 &&
              t <= s.srcEndSec + 0.04 &&
              Math.abs(s.timelineStartSec + (t - s.srcStartSec) - editedPlayheadRef.current) < 0.75
          );
          if (slotIdx < 0) {
            slotIdx = layout.slots.findIndex(
              (s) => s.clipId === activeCid && t >= s.srcStartSec - 0.04 && t <= s.srcEndSec + 0.04
            );
          }

          if (slotIdx >= 0) {
            const slot = layout.slots[slotIdx];
            if (t >= slot.srcEndSec - 0.025) {
              const nextSlot = layout.slots[slotIdx + 1];
              if (!nextSlot) {
                videoEl.pause();
                stopMusicPreview();
                setEditedPlayheadSec(layout.totalEditedSec);
                setIsPlaying(false);
                return;
              }
              setEditedPlayheadSec(nextSlot.timelineStartSec);
              if (nextSlot.clipId === activeCid) {
                videoEl.currentTime = nextSlot.srcStartSec;
                setCurrentTimeSec(nextSlot.srcStartSec);
              } else {
                const targetClip = clipsByIdMapRef.current.get(nextSlot.clipId);
                if (targetClip) {
                  pendingClipSeekRef.current = {
                    clipId: nextSlot.clipId,
                    srcTimeSec: nextSlot.srcStartSec,
                    autoPlay: true,
                  };
                  setActiveVideoClipId(nextSlot.clipId);
                  return;
                }
              }
            } else {
              const ed = Math.max(
                slot.timelineStartSec,
                Math.min(slot.timelineEndSec, slot.timelineStartSec + Math.max(0, t - slot.srcStartSec))
              );
              setEditedPlayheadSec(ed);
            }
          }
        } else {
          // Single-clip raw/skip-cut playback
          const decision = findSkipCutPlaybackAction(
            segmentsRef.current,
            t,
            previewCutsRef.current
          );
          if (decision.action === 'jump' && typeof decision.targetTimeSec === 'number') {
            videoEl.currentTime = decision.targetTimeSec;
            setCurrentTimeSec(decision.targetTimeSec);
            setEditedPlayheadSec(mapSourceTimeToEditedTime(layout, activeCid, decision.targetTimeSec));
          } else if (decision.action === 'end') {
            videoEl.pause();
            stopMusicPreview();
            if (typeof decision.targetTimeSec === 'number') {
              videoEl.currentTime = decision.targetTimeSec;
              setCurrentTimeSec(decision.targetTimeSec);
            }
            setEditedPlayheadSec(layout.totalEditedSec);
            setIsPlaying(false);
            return;
          } else {
            setEditedPlayheadSec(mapSourceTimeToEditedTime(layout, activeCid, t));
          }
        }
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      void voicePolishRef.current?.resumeOnPlay();
      const layout = sequenceLayoutRef.current;
      const activeCid = activeVideoClipIdRef.current || '__primary__';
      let currentEd = editedPlayheadRef.current;

      if (!isMultiClipRef.current) {
        const decision = findSkipCutPlaybackAction(
          segmentsRef.current,
          videoEl.currentTime,
          previewCutsRef.current
        );
        if (decision.action === 'jump' && typeof decision.targetTimeSec === 'number') {
          videoEl.currentTime = decision.targetTimeSec;
        } else if (decision.action === 'end') {
          const firstKept = segmentsRef.current.find((s) => s.enabled);
          if (firstKept) videoEl.currentTime = firstKept.startSec;
        }
        currentEd = mapSourceTimeToEditedTime(layout, activeCid, videoEl.currentTime);
        setEditedPlayheadSec(currentEd);
      }

      void startMusicPreviewAtEditedTime(currentEd);
      rafId = window.requestAnimationFrame(tick);
    };

    const onPause = () => {
      setIsPlaying(false);
      stopMusicPreview();
      if (rafId) window.cancelAnimationFrame(rafId);
    };

    const onEnded = () => {
      // In multi-clip mode, check if there is another slot after this clip ends
      const layout = sequenceLayoutRef.current;
      const activeCid = activeVideoClipIdRef.current || '__primary__';
      if (isMultiClipRef.current && previewCutsRef.current && layout.slots.length > 0) {
        const nextIdx = layout.slots.findIndex(
          (s) => s.timelineStartSec > editedPlayheadRef.current + 0.05
        );
        if (nextIdx >= 0) {
          const nextSlot = layout.slots[nextIdx];
          if (nextSlot.clipId !== activeCid && clipsByIdMapRef.current.has(nextSlot.clipId)) {
            pendingClipSeekRef.current = {
              clipId: nextSlot.clipId,
              srcTimeSec: nextSlot.srcStartSec,
              autoPlay: true,
            };
            setEditedPlayheadSec(nextSlot.timelineStartSec);
            setActiveVideoClipId(nextSlot.clipId);
            return;
          }
        }
      }
      setIsPlaying(false);
      stopMusicPreview();
      if (rafId) window.cancelAnimationFrame(rafId);
    };

    const onTimeUpdate = () => {
      setCurrentTimeSec(videoEl.currentTime);
    };

    videoEl.addEventListener('play', onPlay);
    videoEl.addEventListener('pause', onPause);
    videoEl.addEventListener('ended', onEnded);
    videoEl.addEventListener('timeupdate', onTimeUpdate);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      videoEl.removeEventListener('play', onPlay);
      videoEl.removeEventListener('pause', onPause);
      videoEl.removeEventListener('ended', onEnded);
      videoEl.removeEventListener('timeupdate', onTimeUpdate);
    };
  }, [videoObjectUrl, startMusicPreviewAtEditedTime, stopMusicPreview]);

  const timelineStats = useMemo(() => computeEditedTimelineStats(segments), [segments]);

  useEffect(() => {
    onEditorStateChangeRef.current?.({
      clipCount: clips.length > 0 ? clips.length : videoFile ? 1 : 0,
      cutCount: timelineStats.cutCount,
      savedSec: Math.round(timelineStats.savedSec * 10) / 10,
      missingBeats,
    });
  }, [clips.length, videoFile, timelineStats.cutCount, timelineStats.savedSec, missingBeats]);
  const punchInMap = useMemo(
    () => computeSegmentPunchInMap(segments, autoPunchIn),
    [segments, autoPunchIn]
  );
  const activeZoomScale = useMemo(() => {
    if (activeBrollMatch) return 1.0;
    return getPunchInScaleAtSourceTime(
      segments,
      punchInMap,
      currentTimeSec,
      previewCutsEnabled && autoPunchIn.enabled
    );
  }, [activeBrollMatch, segments, punchInMap, currentTimeSec, previewCutsEnabled, autoPunchIn.enabled]);

  const editedCaptionCues = useMemo(
    () => remapCaptionCuesToEditedTimeline(captionCues, segments),
    [captionCues, segments]
  );

  const activePreviewCue = useMemo(() => {
    if (!captionsEnabled) return null;
    if (isMultiClipTimeline && editedCaptionCues.length > 0) {
      return findActiveCaptionCueAtTime(editedCaptionCues, editedPlayheadSec);
    }
    if (captionCues.length === 0) return null;
    return findActiveCaptionCueAtTime(captionCues, currentTimeSec);
  }, [captionsEnabled, isMultiClipTimeline, editedCaptionCues, editedPlayheadSec, captionCues, currentTimeSec]);

  // Fast <5ms Swipe-Risk & Retention Heatmap diagnostics
  const retentionAnalysis = useMemo(
    () =>
      analyzeRetentionHeatmap({
        segments,
        brollOverlays,
        autoPunchIn,
        captionsEnabled,
        beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
        clips,
        missingBeats,
      }),
    [segments, brollOverlays, autoPunchIn, captionsEnabled, scriptBeats, clips, missingBeats]
  );

  const selectedWarning = useMemo(
    () =>
      selectedWarningId
        ? retentionAnalysis.warnings.find((w) => w.id === selectedWarningId) ?? null
        : null,
    [retentionAnalysis.warnings, selectedWarningId]
  );

  const handleSelectClipBatch = useCallback(
    async (files: File[], mode: 'replace' | 'append') => {
      if (!files || files.length === 0) return;
      setDecodeError(null);
      setAiError(null);
      setExportFeedback(null);
      setRelinkNotice(null);

      if (mode === 'replace') {
        exportAbortRef.current?.abort();
        exportAbortRef.current = null;
        revokeReceiptUrl();
        stopMusicPreview();
        setExportReceipt(null);
        setExportProgress(null);
        setExportError(null);
        setVideoDimensions(null);
        clipsRef.current.forEach((c) => revokeClipObjectUrl(c));
        setClips([]);
        setBrollOverlays([]);
        setCurrentTimeSec(0);
        setEditedPlayheadSec(0);
        setIsPlaying(false);
      }

      setIsDecodingAudio(true);

      try {
        const result = await processClipsSequentially(files, {
          silenceOptions,
          existingCount: mode === 'append' ? clipsRef.current.length : 0,
          onProgress: (index, total, fileName) => {
            setClipDecodeProgress({ index, total, fileName });
          },
        });

        if (result.errors.length > 0 && result.clips.length === 0) {
          setDecodeError(result.errors.join(' '));
          return;
        }
        if (result.errors.length > 0) {
          setDecodeError(result.errors.join(' '));
        }
        if (result.clips.length === 0) return;

        const nextClips =
          mode === 'append' ? [...clipsRef.current, ...result.clips] : result.clips;
        setClips(nextClips);

        const primary =
          (mode === 'append' && primaryClipId
            ? nextClips.find((c) => c.clipId === primaryClipId)
            : null) ||
          nextClips.find((c) => c.role !== 'broll' && c.hasSpeech) ||
          nextClips[0];

        if (!primary) return;

        if (mode === 'replace' || !videoFile) {
          setPrimaryClipId(primary.clipId);
          setActiveVideoClipId(primary.clipId);
          setVideoFile(primary.file);
          setVideoObjectUrl(primary.objectUrl);
          setVideoDimensions({ width: primary.width, height: primary.height });
          setDecodedAudioBuffer(primary.audioBuffer ?? null);
          setDurationSec(primary.durationSec);
          setWaveformPeaks(primary.waveformPeaks);

          const currentSavedEdl =
            savedEdl ?? resolveBestRoughCutEdl(edlStorageId, script?.roughCutEdl);
          const isSingleClipRelink =
            nextClips.length === 1 &&
            currentSavedEdl &&
            currentSavedEdl.segments.length > 0 &&
            doesFileMatchEdlFingerprint(
              {
                name: primary.fileName,
                size: primary.sizeBytes,
                durationSec: primary.durationSec,
              },
              currentSavedEdl.fileFingerprint
            );

          if (isSingleClipRelink && currentSavedEdl) {
            setSegments(
              currentSavedEdl.segments.map((s) => ({
                ...s,
                clipId: s.clipId || primary.clipId,
              }))
            );
            setSilenceOptions((prev) => ({
              ...prev,
              silenceThresholdDb: currentSavedEdl.silenceSettings.silenceThresholdDb,
              minSilenceSec: currentSavedEdl.silenceSettings.minSilenceSec,
              paddingMs: currentSavedEdl.silenceSettings.paddingMs,
            }));
            setVoicePreset(currentSavedEdl.voicePreset);
            setNormalizeTo14Lufs(currentSavedEdl.normalizeTo14Lufs);
            setAutoPunchIn(currentSavedEdl.autoPunchIn);
            setSafeZoneOverlay(currentSavedEdl.safeZoneOverlay);
            setCaptionsEnabled(currentSavedEdl.captions.enabled);
            setCaptionStylePreset(currentSavedEdl.captions.stylePreset);
            setCaptionPlacement(currentSavedEdl.captions.placement);
            setCaptionCues(currentSavedEdl.captions.cues);
            setBrollOverlays(currentSavedEdl.brollOverlays || []);
            if (currentSavedEdl.musicLane) {
              setMusicTrack(currentSavedEdl.musicLane);
            }
            setAiSummary(currentSavedEdl.aiSummary || null);
            setMissingBeats(currentSavedEdl.missingBeats || []);

            const cutCount = currentSavedEdl.segments.filter((s) => !s.enabled).length;
            const cueCount = currentSavedEdl.captions.cues.length;
            setRelinkNotice(
              `Restored saved timeline (${cutCount} cuts · ${cueCount} captions) without re-running AI.`
            );
          } else if (nextClips.length > 1) {
            // Multi-clip initial batch: build instant local stitch ready for preview & AI beat assembly
            const stitched = assembleClipsLocallyFallback({
              clips: nextClips,
              beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
            });
            setSegments(stitched.assembledSegments);
            setBrollOverlays(stitched.brollOverlays);
            setAiSummary(stitched.assemblySummary);
            setMissingBeats(stitched.missingBeats);
          } else {
            setSegments(primary.rawSegments || []);
            setLatestSilenceAnalysis(
              primary.rawSegments
                ? {
                    segments: primary.rawSegments,
                    silenceRanges: primary.silenceRanges || [],
                    durationSec: primary.durationSec,
                    sampleRate: primary.audioBuffer?.sampleRate || 16_000,
                    waveformPeaks: primary.waveformPeaks,
                  }
                : null
            );
            setAiSummary(null);
            setMissingBeats([]);
          }
        } else {
          // Appended clips cleanly added to pool; inform creator they can run Assemble Takes & B-Roll
          setExportFeedback(
            `Added ${result.clips.length} clip(s) to Media Pool (${nextClips.length} total).`
          );
          window.setTimeout(() => setExportFeedback(null), 3200);
        }
      } catch (err) {
        if (mode === 'replace') {
          setDecodedAudioBuffer(null);
          setSegments([]);
          setWaveformPeaks([]);
        }
        setDecodeError(
          err instanceof Error
            ? err.message
            : 'Unable to analyze local video audio track.'
        );
      } finally {
        setIsDecodingAudio(false);
        setClipDecodeProgress(null);
      }
    },
    [
      edlStorageId,
      primaryClipId,
      revokeReceiptUrl,
      savedEdl,
      script?.roughCutEdl,
      scriptBeats,
      silenceOptions,
      stopMusicPreview,
      videoFile,
    ]
  );

  const handleSelectLocalVideoFile = useCallback(
    async (file: File) => {
      await handleSelectClipBatch([file], 'replace');
    },
    [handleSelectClipBatch]
  );

  const handleLoadDemoClip = useCallback(async () => {
    if (isCreatingDemoClip) return;
    setDecodeError(null);
    setIsCreatingDemoClip(true);
    try {
      const demoFile = await createLocalDemoVideoClipFile(3600);
      await handleSelectClipBatch([demoFile], 'replace');
    } catch (err) {
      setDecodeError(
        err instanceof Error
          ? err.message
          : 'Could not generate a demo clip in this browser. Select a local MP4/MOV/WEBM file instead.'
      );
    } finally {
      setIsCreatingDemoClip(false);
    }
  }, [handleSelectClipBatch, isCreatingDemoClip]);

  const handleClearVideo = () => {
    exportAbortRef.current?.abort();
    exportAbortRef.current = null;
    revokeReceiptUrl();
    stopMusicPreview();
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (brollVideoRef.current) {
      brollVideoRef.current.pause();
    }
    clipsRef.current.forEach((c) => revokeClipObjectUrl(c));
    setClips([]);
    setPrimaryClipId(null);
    setActiveVideoClipId(null);
    setBrollOverlays([]);
    setVideoFile(null);
    setVideoObjectUrl(null);
    setVideoDimensions(null);
    setDecodedAudioBuffer(null);
    setDurationSec(0);
    setWaveformPeaks([]);
    setSegments([]);
    setLatestSilenceAnalysis(null);
    setDecodeError(null);
    setAiError(null);
    setAiSummary(null);
    setMissingBeats([]);
    setExportError(null);
    setExportProgress(null);
    setExportReceipt(null);
    setExportFeedback(null);
    setRelinkNotice(null);
    setCurrentTimeSec(0);
    setEditedPlayheadSec(0);
    setSelectedWarningId(null);
    setActiveEditorTab('cut');
    setSegmentsExpanded(false);
    setProExportExpanded(false);
    setIsPlaying(false);
  };

  const handleStartFreshEdl = () => {
    clearLocalRoughCutEdl(edlStorageId);
    setSavedEdl(null);
    setRelinkNotice(null);
    setCaptionCues([]);
    setCaptionsEnabled(false);
    setAiSummary(null);
    setMissingBeats([]);
    lastSavedSignatureRef.current = '';
    if (onUpdateScript && script) {
      onUpdateScript({
        ...script,
        roughCutEdl: undefined,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleSeekAndPlay = useCallback(
    (timeSec: number, autoPlay = false, targetClipId?: string) => {
      const videoEl = videoRef.current;
      if (!videoEl) return;
      const desiredClipId = targetClipId || activeVideoClipId || primaryClipId;
      const targetClip = desiredClipId ? clipsByIdMap.get(desiredClipId) : null;

      if (targetClip && desiredClipId && desiredClipId !== (activeVideoClipId || primaryClipId)) {
        pendingClipSeekRef.current = {
          clipId: desiredClipId,
          srcTimeSec: Math.max(0, Math.min(targetClip.durationSec || 9999, timeSec)),
          autoPlay,
        };
        setActiveVideoClipId(desiredClipId);
        return;
      }

      const maxDur = targetClip?.durationSec || durationSec || videoEl.duration || 0;
      const clamped = Math.max(0, Math.min(maxDur, timeSec));
      videoEl.currentTime = clamped;
      setCurrentTimeSec(clamped);
      const edTime = mapSourceTimeToEditedTime(
        sequenceLayout,
        desiredClipId || '__primary__',
        clamped
      );
      setEditedPlayheadSec(edTime);

      if (autoPlay && videoEl.paused) {
        void videoEl.play().catch(() => {});
      } else if (!videoEl.paused && musicTrack?.enabled && musicAudioBuffer) {
        void startMusicPreviewAtEditedTime(edTime);
      }
    },
    [
      activeVideoClipId,
      clipsByIdMap,
      durationSec,
      musicAudioBuffer,
      musicTrack?.enabled,
      primaryClipId,
      sequenceLayout,
      startMusicPreviewAtEditedTime,
    ]
  );

  const handleSeekToEditedTime = useCallback(
    (editedSec: number, autoPlay = false) => {
      const target = mapEditedTimeToClipTarget(sequenceLayout, editedSec);
      setEditedPlayheadSec(Math.max(0, Math.min(sequenceLayout.totalEditedSec, editedSec)));
      if (!target) {
        handleSeekAndPlay(editedSec, autoPlay);
        return;
      }
      handleSeekAndPlay(target.srcTimeSec, autoPlay, target.clipId);
    },
    [handleSeekAndPlay, sequenceLayout]
  );

  const handleToggleClipRole = (clipId: string) => {
    setClips((prev) =>
      prev.map((c) => {
        if (c.clipId !== clipId) return c;
        const nextRole = c.role === 'broll' ? 'talking_head' : 'broll';
        return { ...c, role: nextRole };
      })
    );
  };

  const handleRemoveClip = (clipId: string) => {
    const target = clipsRef.current.find((c) => c.clipId === clipId);
    if (!target) return;
    if (clipsRef.current.length <= 1) {
      handleClearVideo();
      return;
    }
    revokeClipObjectUrl(target);
    const remaining = clipsRef.current.filter((c) => c.clipId !== clipId);
    setClips(remaining);
    setBrollOverlays((prev) => prev.filter((b) => b.clipId !== clipId));
    setSegments((prev) => prev.filter((s) => s.clipId !== clipId));
    if (primaryClipId === clipId || activeVideoClipId === clipId) {
      const nextPrimary =
        remaining.find((c) => c.role !== 'broll' && c.hasSpeech) ?? remaining[0];
      if (nextPrimary) {
        setPrimaryClipId(nextPrimary.clipId);
        setActiveVideoClipId(nextPrimary.clipId);
        setVideoFile(nextPrimary.file);
        setVideoObjectUrl(nextPrimary.objectUrl);
        setDecodedAudioBuffer(nextPrimary.audioBuffer ?? null);
        setDurationSec(nextPrimary.durationSec);
        setWaveformPeaks(nextPrimary.waveformPeaks);
      }
    }
  };

  const handleToggleBrollOverlay = (overlayId: string) => {
    setBrollOverlays((prev) =>
      prev.map((b) => (b.id === overlayId ? { ...b, enabled: !b.enabled } : b))
    );
  };

  const handleAssembleMultiClip = async () => {
    if (clips.length === 0 || isAssemblingMultiClip) return;
    setIsAssemblingMultiClip(true);
    setAiError(null);
    setAiStepLabel(`Preparing ${clips.length} clip(s) for beat assembly...`);

    try {
      const clipPayloads = await prepareClipsAudioSlicesForAi(clips);
      setAiStepLabel('Vertex AI is ordering takes & B-roll cutaways...');
      const resp = await aiFetch('/api/scripts/rough-cut-assemble', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptTitle: effectiveScriptTitle,
          beats: scriptBeats,
          clips: clipPayloads,
        }),
      });

      const payload = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        assembledSegments?: Array<{
          clipId: string;
          startSec: number;
          endSec: number;
          kind: 'keep' | 'retake' | 'filler';
          matchedBeatIndex?: number;
          text?: string;
          reason?: string;
        }>;
        brollOverlays?: Array<{
          id: string;
          clipId: string;
          sourceStartSec: number;
          sourceEndSec: number;
          timelineStartSec: number;
          timelineEndSec: number;
          targetBeatIndex?: number;
          reason: string;
        }>;
        assemblySummary?: string;
        missingBeats?: number[];
        fallbackToLocal?: boolean;
        error?: string;
      } | null;

      if (resp.ok && payload?.ok && Array.isArray(payload.assembledSegments) && payload.assembledSegments.length > 0) {
        const nextSegs: RoughCutSegment[] = payload.assembledSegments.map((s, idx) => ({
          id: `asm-${idx}`,
          clipId: s.clipId,
          startSec: s.startSec,
          endSec: s.endSec,
          kind: s.kind === 'keep' ? 'speech' : s.kind,
          enabled: s.kind === 'keep',
          ...(typeof s.matchedBeatIndex === 'number' ? { matchedBeatIndex: s.matchedBeatIndex } : {}),
          ...(s.text ? { transcriptSnippet: s.text } : {}),
          ...(s.reason ? { reason: s.reason } : {}),
        }));
        const nextOverlays: BrollOverlayItem[] = (payload.brollOverlays || []).map((b) => ({
          ...b,
          enabled: true,
        }));
        setSegments(nextSegs);
        setBrollOverlays(nextOverlays);
        setAiSummary(payload.assemblySummary || 'Assembled multi-clip sequence.');
        setMissingBeats(Array.isArray(payload.missingBeats) ? payload.missingBeats : []);

        if (captionCues.length === 0) {
          const fallbackCues = generateFallbackCaptionCuesFromSegments(
            nextSegs,
            scriptBeats.map((b) => b.spokenText).filter(Boolean)
          );
          if (fallbackCues.length > 0) {
            setCaptionCues(fallbackCues);
          }
        }
        return;
      }

      // Deterministic local fallback if AI unavailable/timed out
      const local = assembleClipsLocallyFallback({
        clips,
        beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
      });
      setSegments(local.assembledSegments);
      setBrollOverlays(local.brollOverlays);
      setAiSummary(local.assemblySummary);
      setMissingBeats(local.missingBeats);
      if (payload?.error) {
        setAiError(`${payload.error} Used deterministic local multi-clip stitch instead.`);
      }
    } catch {
      const local = assembleClipsLocallyFallback({
        clips,
        beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
      });
      setSegments(local.assembledSegments);
      setBrollOverlays(local.brollOverlays);
      setAiSummary(local.assemblySummary);
      setMissingBeats(local.missingBeats);
    } finally {
      setIsAssemblingMultiClip(false);
      setAiStepLabel(null);
    }
  };

  const fetchMusicCatalog = useCallback(async (queryText: string) => {
    setIsFetchingMusicCatalog(true);
    setMusicError(null);
    try {
      const libParams = new URLSearchParams({
        sort: 'trending',
        limit: '24',
      });
      const sfxParams = new URLSearchParams({ limit: '40' });
      if (queryText.trim()) {
        libParams.set('q', queryText.trim());
        sfxParams.set('q', queryText.trim());
      }

      const [libRes, sfxRes] = await Promise.all([
        aiFetch(`/api/audio/library?${libParams.toString()}`, { method: 'GET' }),
        aiFetch(`/api/sfx?${sfxParams.toString()}`, { method: 'GET' }),
      ]);

      if (libRes.ok) {
        const libData = (await libRes.json().catch(() => null)) as {
          tracks?: SoundsLibraryTrackOption[];
        } | null;
        if (Array.isArray(libData?.tracks)) {
          setLibraryTracks(libData.tracks);
        }
      }
      if (sfxRes.ok) {
        const sfxData = (await sfxRes.json().catch(() => null)) as {
          items?: SfxLibraryTrackOption[];
        } | null;
        if (Array.isArray(sfxData?.items)) {
          setSfxItems(sfxData.items);
        }
      }
    } catch (err) {
      setMusicError(
        err instanceof Error ? err.message : 'Could not load Sounds Library catalog.'
      );
    } finally {
      setIsFetchingMusicCatalog(false);
    }
  }, []);

  useEffect(() => {
    if (
      musicPanelExpanded &&
      libraryTracks.length === 0 &&
      sfxItems.length === 0 &&
      !isFetchingMusicCatalog
    ) {
      void fetchMusicCatalog('');
    }
  }, [
    fetchMusicCatalog,
    isFetchingMusicCatalog,
    libraryTracks.length,
    musicPanelExpanded,
    sfxItems.length,
  ]);

  const handleSelectLibraryTrack = async (track: SoundsLibraryTrackOption) => {
    const rawUrl = track.r2_audio_url || track.audio_stream_url || '';
    const proxyUrl = `/api/sounds/audio-proxy?trackId=${encodeURIComponent(
      track.audio_id
    )}&url=${encodeURIComponent(rawUrl)}&title=${encodeURIComponent(
      track.title
    )}&artist=${encodeURIComponent(track.artist || '')}&full=1`;

    setIsLoadingMusicAudio(true);
    setMusicError(null);
    try {
      const resp = await aiFetch(proxyUrl, { method: 'GET' });
      if (!resp.ok) {
        throw new Error('Audio stream is unavailable for this track right now.');
      }
      const arr = await resp.arrayBuffer();
      const decoded = await decodeAudioArrayBuffer(arr);
      setMusicAudioBuffer(decoded);
      setMusicTrack((prev) => ({
        trackId: track.audio_id,
        sourceType: 'library',
        title: track.title,
        artist: track.artist,
        streamUrl: proxyUrl,
        enabled: true,
        duckingEnabled: prev?.duckingEnabled ?? true,
        baseVolumeDb: prev?.baseVolumeDb ?? -6,
        duckedVolumeDb: prev?.duckedVolumeDb ?? -16,
        startOffsetSec: 0,
      }));
    } catch (err) {
      setMusicError(
        err instanceof Error ? err.message : 'Could not decode Sounds Library track.'
      );
    } finally {
      setIsLoadingMusicAudio(false);
    }
  };

  const handleSelectSfxItem = async (item: SfxLibraryTrackOption) => {
    const previewUrl = `/api/sfx/${encodeURIComponent(item.id)}/preview`;
    setIsLoadingMusicAudio(true);
    setMusicError(null);
    try {
      const resp = await aiFetch(previewUrl, { method: 'GET' });
      if (!resp.ok) {
        throw new Error('SFX preview audio is unavailable right now.');
      }
      const arr = await resp.arrayBuffer();
      const decoded = await decodeAudioArrayBuffer(arr);
      setMusicAudioBuffer(decoded);
      setMusicTrack((prev) => ({
        trackId: item.id,
        sourceType: 'sfx',
        title: item.title,
        artist: item.category,
        streamUrl: previewUrl,
        enabled: true,
        duckingEnabled: prev?.duckingEnabled ?? true,
        baseVolumeDb: prev?.baseVolumeDb ?? -6,
        duckedVolumeDb: prev?.duckedVolumeDb ?? -16,
        startOffsetSec: 0,
      }));
    } catch (err) {
      setMusicError(err instanceof Error ? err.message : 'Could not load SFX audio.');
    } finally {
      setIsLoadingMusicAudio(false);
    }
  };

  const handleSelectLocalMusicFile = async (file: File) => {
    setIsLoadingMusicAudio(true);
    setMusicError(null);
    try {
      const arr = await file.arrayBuffer();
      const decoded = await decodeAudioArrayBuffer(arr);
      setMusicAudioBuffer(decoded);
      setMusicTrack((prev) => ({
        sourceType: 'local',
        title: file.name,
        enabled: true,
        duckingEnabled: prev?.duckingEnabled ?? true,
        baseVolumeDb: prev?.baseVolumeDb ?? -6,
        duckedVolumeDb: prev?.duckedVolumeDb ?? -16,
        startOffsetSec: 0,
      }));
    } catch (err) {
      setMusicError(
        err instanceof Error ? err.message : 'Could not decode local audio file (.mp3/.wav/.m4a).'
      );
    } finally {
      setIsLoadingMusicAudio(false);
    }
  };

  const handleClearMusicTrack = () => {
    stopMusicPreview();
    setMusicTrack(null);
    setMusicAudioBuffer(null);
    setMusicError(null);
  };

  const handleApplyRetentionFix = (warning: RetentionWarning) => {
    const fixed = applyRetentionWarningFix(
      {
        segments,
        brollOverlays,
        autoPunchIn,
        captionsEnabled,
        clips,
      },
      warning
    );
    setSegments(fixed.segments);
    setBrollOverlays(fixed.brollOverlays);
    setAutoPunchIn(fixed.autoPunchIn);
    setCaptionsEnabled(fixed.captionsEnabled);
    if (fixed.captionsEnabled && captionCues.length === 0) {
      const cues = generateFallbackCaptionCuesFromSegments(
        fixed.segments,
        scriptBeats.map((b) => b.spokenText).filter(Boolean),
        true
      );
      if (cues.length > 0) setCaptionCues(cues);
    }
    setSelectedWarningId(null);
    setExportFeedback(`Applied fix: ${warning.fixLabel || warning.title}`);
    window.setTimeout(() => setExportFeedback(null), 2800);
  };

  const handleTogglePlayPause = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.paused || videoEl.ended) {
      void videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  };

  const handleToggleSegmentEnabled = (segId: string) => {
    setSegments((prev) =>
      prev.map((seg) =>
        seg.id === segId
          ? {
              ...seg,
              enabled: !seg.enabled,
              manualOverride: true,
            }
          : seg
      )
    );
  };

  const handleBulkToggle = (action: 'cut_silences' | 'cut_retakes' | 'restore_all') => {
    setSegments((prev) =>
      prev.map((seg) => {
        if (action === 'restore_all') {
          return { ...seg, enabled: true, manualOverride: true };
        }
        if (action === 'cut_silences' && seg.kind === 'silence') {
          return { ...seg, enabled: false, manualOverride: false };
        }
        if (action === 'cut_retakes' && (seg.kind === 'retake' || seg.kind === 'filler')) {
          return { ...seg, enabled: false, manualOverride: false };
        }
        return seg;
      })
    );
  };

  const handleRunAiScriptAlign = async () => {
    if (!decodedAudioBuffer || isAligningAi) return;
    setIsAligningAi(true);
    setAiError(null);
    setAiStepLabel('Extracting compact 16 kHz mono voice track...');

    try {
      const extracted = await extractCompactMonoWavForAi(decodedAudioBuffer);
      setAiStepLabel(
        `Matching spoken takes & captions to ${scriptBeats.length || 'your'} script beats...`
      );

      const silenceHints = (latestSilenceAnalysis?.silenceRanges || []).slice(0, 60);

      const response = await aiFetch('/api/scripts/rough-cut-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: extracted.wavBase64,
          mimeType: extracted.mimeType,
          durationSec: extracted.durationSec,
          scriptTitle: effectiveScriptTitle,
          beats: scriptBeats,
          existingSilences: silenceHints,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        segments?: Array<{
          startSec: number;
          endSec: number;
          text: string;
          kind: 'keep' | 'retake' | 'filler';
          matchedBeatIndex?: number;
          reason?: string;
        }>;
        captionCues?: CaptionCue[];
        bestTakeSummary?: string;
        missingBeats?: number[];
        error?: string;
        fallbackToLocalSilence?: boolean;
      } | null;

      if (!response.ok || !payload?.ok || !Array.isArray(payload.segments) || payload.segments.length === 0) {
        setAiError(
          payload?.error ||
            'AI alignment could not finish — local silence cuts remain ready to preview & export.'
        );
        return;
      }

      const merged = mergeAiAlignmentIntoSegments(
        durationSec || decodedAudioBuffer.duration,
        payload.segments,
        latestSilenceAnalysis?.silenceRanges || []
      );
      setSegments(merged);
      setAiSummary(payload.bestTakeSummary || null);
      setMissingBeats(Array.isArray(payload.missingBeats) ? payload.missingBeats : []);

      // Hydrate Creator DNA Auto-Captions from AI captionCues or deterministic segment fallback
      const aiCues =
        Array.isArray(payload.captionCues) && payload.captionCues.length > 0
          ? payload.captionCues
          : generateFallbackCaptionCuesFromSegments(
              merged,
              scriptBeats.map((b) => b.spokenText).filter(Boolean)
            );
      if (aiCues.length > 0) {
        setCaptionCues(aiCues);
        setCaptionsEnabled(true);
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'AI alignment failed — local silence cuts remain intact.'
      );
    } finally {
      setIsAligningAi(false);
      setAiStepLabel(null);
    }
  };

  const handleGenerateLocalCaptions = () => {
    const scriptLines = scriptBeats.map((b) => b.spokenText).filter(Boolean);
    const fallbackLines =
      scriptLines.length > 0
        ? scriptLines
        : [
            'Stop guessing what to film every week.',
            'Cut dead air and punch in on key moments.',
            'Export crisp vertical reels in one click.',
          ];
    const generated = generateFallbackCaptionCuesFromSegments(
      segments,
      fallbackLines,
      true
    );
    if (generated.length > 0) {
      setCaptionCues(generated);
      setCaptionsEnabled(true);
    }
  };

  const handleApplyOneClickViralPolish = () => {
    const scriptLines = scriptBeats.map((b) => b.spokenText).filter(Boolean);
    const fallbackLines =
      scriptLines.length > 0
        ? scriptLines
        : [
            'Stop guessing what to film every week.',
            'Cut dead air and punch in on key moments.',
            'Export crisp vertical reels in one click.',
          ];
    const generated = generateFallbackCaptionCuesFromSegments(
      segments,
      fallbackLines,
      true
    );
    if (generated.length > 0) {
      setCaptionCues(generated);
    }
    setCaptionsEnabled(true);
    setCaptionStylePreset('high_contrast_pill');
    setCaptionAnimationStyle('pop');
    setAutoPunchIn((prev) => ({
      ...prev,
      enabled: true,
      scalePct: prev.scalePct || 112,
      mode: prev.mode || 'dynamic_beats',
    }));
    if (sfxCues.length === 0) {
      const suggested = autoSuggestSfxCuesForTimeline(
        segments,
        sequenceLayout.totalEditedSec || durationSec
      );
      if (suggested.length > 0) {
        setSfxCues(suggested);
      }
    }
    setVoicePreset('broadcast');
  };

  const handleAutoPlaceSfxLayer = () => {
    const suggested = autoSuggestSfxCuesForTimeline(
      segments,
      sequenceLayout.totalEditedSec || durationSec
    );
    setSfxCues(suggested);
    if (suggested[0]) {
      playSfxCueAudition(suggested[0].kind, suggested[0].volumeDb);
    }
  };

  const handleAddSfxCueAtPlayhead = (kind: SfxCueKind) => {
    const playhead = isMultiClipTimeline ? editedPlayheadSec : currentTimeSec;
    const nextCue = createSfxCue(kind, playhead);
    setSfxCues((prev) => [...prev, nextCue].sort((a, b) => a.timeSec - b.timeSec));
    playSfxCueAudition(nextCue.kind, nextCue.volumeDb);
  };

  const handleUpdateCaptionCueText = (cueId: string, nextText: string) => {
    setCaptionCues((prev) =>
      prev.map((cue) => (cue.id === cueId ? { ...cue, text: nextText, words: undefined } : cue))
    );
  };

  const handleWaveformClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const svg = waveformSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    if (isMultiClipTimeline && sequenceLayout.totalEditedSec > 0) {
      handleSeekToEditedTime(ratio * sequenceLayout.totalEditedSec, false);
    } else if (durationSec > 0) {
      handleSeekAndPlay(ratio * durationSec, false);
    }
  };

  const handleExportFcpxml = () => {
    if (!videoFile || segments.length === 0) return;
    const xml = generateFcpxmlV110({
      fileName: videoFile.name,
      durationSec,
      fps: exportFps,
      keptSegments: segments,
      scriptTitle: script?.title || 'YouTuMax Rough Cut',
      beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
      autoPunchIn,
      ...(clips.length > 0
        ? {
            clips: clips.map((c) => ({
              clipId: c.clipId,
              fileName: c.fileName,
              durationSec: c.durationSec,
            })),
          }
        : {}),
      ...(brollOverlays.length > 0 ? { brollOverlays } : {}),
      ...(musicTrack?.enabled
        ? {
            musicTrack: {
              title: musicTrack.title,
              fileName: musicTrack.title,
              durationSec: musicAudioBuffer?.duration || 30,
              startOffsetSec: musicTrack.startOffsetSec,
              envelopePoints: musicDuckingEnvelope,
            },
          }
        : {}),
    });
    downloadFcpxml(xml, `${script?.title || 'rough-cut'}-${exportFps}fps`);
    setExportFeedback(
      `Downloaded .fcpxml (${exportFps} fps) with Beat markers${autoPunchIn.enabled ? ` & ${autoPunchIn.scalePct}% punch-ins` : ''}${musicTrack?.enabled ? ' + Auto-Ducked Music' : ''}.`
    );
    window.setTimeout(() => setExportFeedback(null), 3200);
  };

  const handleExportSrt = () => {
    if (editedCaptionCues.length === 0) return;
    const srt = exportSrt(editedCaptionCues);
    if (!srt) return;
    downloadSrtFile(srt, `${script?.title || videoFile?.name || 'rough-cut'}-captions`);
    setExportFeedback(`Downloaded .SRT (${editedCaptionCues.length} edited caption cues).`);
    window.setTimeout(() => setExportFeedback(null), 3200);
  };

  const handleExportMasteredWav = async () => {
    if (!videoFile || !decodedAudioBuffer || segments.length === 0 || isExportingWav) return;
    setIsExportingWav(true);
    setExportError(null);
    setExportFeedback(null);
    try {
      const [{ masterRoughCutAudio, encodeStereoWavBlob }, streamingMod] = await Promise.all([
        import('../services/videoEditor/offlineAudioMaster'),
        decodedAudioBuffer.sampleRate < 44_100
          ? import('../services/videoEditor/streamingAudioDemux')
          : Promise.resolve(null),
      ]);

      let sourceForMaster = decodedAudioBuffer;
      if (streamingMod && decodedAudioBuffer.sampleRate < 44_100) {
        try {
          sourceForMaster = await streamingMod.extractFullRateAudioViaStreaming(
            videoFile,
            segments
          );
        } catch {
          sourceForMaster = decodedAudioBuffer;
        }
      }

      const sourceBuffersByClipId: Record<string, AudioBufferLike> = {};
      for (const c of clips) {
        if (c.audioBuffer) {
          sourceBuffersByClipId[c.clipId] = c.audioBuffer;
        }
      }
      if (primaryClipId) {
        sourceBuffersByClipId[primaryClipId] = sourceForMaster;
      }

      const mastered = await masterRoughCutAudio({
        sourceBuffer: sourceForMaster,
        sourceBuffersByClipId,
        segments,
        voicePreset,
        normalizeTo14Lufs,
        musicMix:
          musicTrack && musicTrack.enabled && musicAudioBuffer
            ? {
                buffer: musicAudioBuffer,
                enabled: true,
                duckingEnabled: musicTrack.duckingEnabled,
                baseVolumeDb: musicTrack.baseVolumeDb,
                duckedVolumeDb: musicTrack.duckedVolumeDb,
                startOffsetSec: musicTrack.startOffsetSec,
                envelopePoints: musicDuckingEnvelope,
              }
            : null,
        sfxCues,
      });
      const wavBlob = encodeStereoWavBlob(mastered.masteredBuffer);
      const wavUrl = URL.createObjectURL(wavBlob);
      const baseName = (script?.title || videoFile.name || 'rough-cut')
        .replace(/\.[^/.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      triggerBlobDownload(
        wavUrl,
        `${baseName || 'rough-cut'}-mastered-${normalizeTo14Lufs ? '14lufs' : 'polish'}.wav`
      );
      window.setTimeout(() => URL.revokeObjectURL(wavUrl), 4000);
      setExportFeedback(
        `Downloaded Mastered .WAV · ${mastered.inputLufs.toFixed(1)} → ${mastered.outputLufs.toFixed(1)} LUFS (${mastered.peakDbTp.toFixed(1)} dBTP)`
      );
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to export mastered .WAV audio.'
      );
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleExportVideo = async () => {
    if (!videoFile || segments.length === 0 || isExportingVideo) return;
    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;

    revokeReceiptUrl();
    setExportReceipt(null);
    setExportError(null);
    setExportFeedback(null);
    setIsExportingVideo(true);
    setExportProgress({
      phase: 'audio',
      pct: 2,
      label: normalizeTo14Lufs
        ? '1/3 Mastering voice to -14 LUFS...'
        : '1/3 Preparing GPU video pipeline...',
    });

    try {
      const { exportRoughCutVideo } = await import(
        '../services/videoEditor/webCodecsMp4Exporter'
      );
      const clipFilesById: Record<string, File> = {};
      const clipAudioBuffersById: Record<string, AudioBufferLike | null> = {};
      clips.forEach((c) => {
        clipFilesById[c.clipId] = c.file;
        clipAudioBuffersById[c.clipId] = c.audioBuffer ?? null;
      });

      const result = await exportRoughCutVideo({
        videoFile,
        decodedAudioBuffer,
        clipFilesById,
        clipAudioBuffersById,
        primaryClipId: primaryClipId || undefined,
        brollOverlays,
        musicMix:
          musicTrack && musicTrack.enabled && musicAudioBuffer
            ? {
                buffer: musicAudioBuffer,
                enabled: true,
                duckingEnabled: musicTrack.duckingEnabled,
                baseVolumeDb: musicTrack.baseVolumeDb,
                duckedVolumeDb: musicTrack.duckedVolumeDb,
                startOffsetSec: musicTrack.startOffsetSec,
                envelopePoints: musicDuckingEnvelope,
              }
            : null,
        keptSegments: segments,
        fps: exportFps,
        resolution: exportResolution,
        voicePreset,
        normalizeTo14Lufs,
        autoPunchIn,
        sfxCues,
        captions: {
          enabled: captionsEnabled,
          stylePreset: captionStylePreset,
          animationStyle: captionAnimationStyle,
          placement: captionPlacement,
          cues: captionCues,
          visualKit,
        },
        signal: controller.signal,
        onProgress: (prog) => {
          setExportProgress(prog);
        },
      });

      if (controller.signal.aborted) return;

      const nextUrl = URL.createObjectURL(result.blob);
      receiptUrlRef.current = nextUrl;
      setExportReceipt({
        url: nextUrl,
        fileName: result.fileName,
        containerLabel: result.container.toUpperCase(),
        width: result.stats.width,
        height: result.stats.height,
        sizeBytes: result.stats.sizeBytes,
        inputLufs: result.stats.inputLufs,
        outputLufs: result.stats.outputLufs,
        peakDbTp: result.stats.peakDbTp,
        durationSec: result.stats.durationSec,
      });
      triggerBlobDownload(nextUrl, result.fileName);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setExportFeedback('GPU video export canceled.');
      } else {
        setExportError(
          err instanceof Error
            ? err.message
            : 'GPU video export failed — try 720p or Export .FCPXML + Mastered .WAV.'
        );
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      setIsExportingVideo(false);
      setExportProgress(null);
    }
  };

  const handleCancelVideoExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleCopyCutSheet = async () => {
    if (!videoFile || segments.length === 0) return;
    const txt = formatCutSheetText({
      scriptTitle: effectiveScriptTitle,
      fileName: videoFile.name,
      segments,
      stats: timelineStats,
      beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
    });
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedCutSheet(true);
      window.setTimeout(() => setCopiedCutSheet(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const renderTuneSliders = () => (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="rc-silence-db" className="text-[#CBD5E1] font-medium">
            {t('studio:roughCutEditor.silenceSensitivity')}
          </label>
          <span className="font-mono tabular-nums text-[#2BB3C0]">
            {silenceOptions.silenceThresholdDb}{' '}{t('studio:roughCutEditor.db')}
          </span>
        </div>
        <input
          id="rc-silence-db"
          type="range"
          min={-50}
          max={-20}
          step={1}
          value={silenceOptions.silenceThresholdDb}
          onChange={(e) =>
            setSilenceOptions((prev) => ({
              ...prev,
              silenceThresholdDb: Number(e.target.value),
            }))
          }
          className="w-full accent-[#38bdf8] cursor-pointer h-8 md:h-5"
        />
        <div className="flex justify-between text-[10px] font-mono text-[#64748B]">
          <span>{t('studio:roughCutEditor.n50DbQuiet')}</span>
          <span>{t('studio:roughCutEditor.n20DbAggressive')}</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="rc-min-pause" className="text-[#CBD5E1] font-medium">
            {t('studio:roughCutEditor.minDeadAirPause')}
          </label>
          <span className="font-mono tabular-nums text-[#2BB3C0]">
            {silenceOptions.minSilenceSec.toFixed(2)}s
          </span>
        </div>
        <input
          id="rc-min-pause"
          type="range"
          min={0.2}
          max={1.2}
          step={0.05}
          value={silenceOptions.minSilenceSec}
          onChange={(e) =>
            setSilenceOptions((prev) => ({
              ...prev,
              minSilenceSec: Number(e.target.value),
            }))
          }
          className="w-full accent-[#38bdf8] cursor-pointer h-8 md:h-5"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="rc-breath-padding" className="text-[#CBD5E1] font-medium">
            {t('studio:roughCutEditor.breathConsonantPadding')}
          </label>
          <span className="font-mono tabular-nums text-[#2BB3C0]">
            {silenceOptions.paddingMs}{' '}{t('studio:roughCutEditor.ms')}
          </span>
        </div>
        <input
          id="rc-breath-padding"
          type="range"
          min={40}
          max={200}
          step={10}
          value={silenceOptions.paddingMs}
          onChange={(e) =>
            setSilenceOptions((prev) => ({
              ...prev,
              paddingMs: Number(e.target.value),
            }))
          }
          className="w-full accent-[#2BB3C0] cursor-pointer h-8 md:h-5"
        />
      </div>
    </div>
  );

  const renderCaptionsBody = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: dnaTheme.accentHex }}
            aria-hidden="true"
          />
          <span className="text-xs font-medium text-[#CBD5E1]">
            {t('studio:roughCutEditor.creatorDna')}{' '}{dnaTheme.fontPairingLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="rough-cut-generate-captions-btn"
            onClick={handleGenerateLocalCaptions}
            disabled={segments.length === 0}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
            <span>{t('studio:roughCutEditor.generateFromTakes')}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={captionsEnabled}
            data-testid="rough-cut-captions-toggle"
            onClick={() => setCaptionsEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-2 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
              captionsEnabled
                ? 'bg-[#10242A] border-[#2BB3C0]/55 text-[#E2F7FA]'
                : 'bg-[#0D1418] border-white/[0.1] text-[#94A3B8]'
            }`}
          >
            <Captions className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{captionsEnabled ? t('studio:auto.captionsOn') : t('studio:auto.captionsOff')}</span>
          </button>
        </div>
      </div>

      {/* Style Presets + Vertical Placement */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={t('studio:roughCutEditor.captionStylePreset')}
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1 max-w-full"
        >
          {CAPTION_STYLE_PRESETS.map((preset) => {
            const active = captionStylePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                aria-pressed={active}
                data-testid={`caption-preset-${preset.id}`}
                onClick={() => {
                  setCaptionStylePreset(preset.id);
                  if (!captionsEnabled && captionCues.length > 0) {
                    setCaptionsEnabled(true);
                  }
                }}
                className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={t('studio:roughCutEditor.captionSafeZonePlacement')}
          className="inline-flex items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
        >
          {(
            [
              { id: 'center', label: 'Center' },
              { id: 'lower_third', label: 'Lower Third' },
            ] as const
          ).map((pos) => {
            const active = captionPlacement === pos.id;
            return (
              <button
                key={pos.id}
                type="button"
                aria-pressed={active}
                data-testid={`caption-placement-${pos.id}`}
                onClick={() => setCaptionPlacement(pos.id)}
                className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                }`}
              >
                {pos.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Caption Motion / Animation Style */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
        <span className="text-[11px] font-mono uppercase tracking-[0.06em] text-[#94A3B8]">
          {t('studio:roughCutEditor.captionAnimation')}
        </span>
        <div
          role="group"
          aria-label={t('studio:roughCutEditor.captionAnimationStyle')}
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1 max-w-full"
        >
          {CAPTION_ANIMATION_STYLES.map((animOpt) => {
            const active = captionAnimationStyle === animOpt.id;
            return (
              <button
                key={animOpt.id}
                type="button"
                title={animOpt.description}
                aria-pressed={active}
                data-testid={`caption-anim-${animOpt.id}`}
                onClick={() => {
                  setCaptionAnimationStyle(animOpt.id);
                  if (!captionsEnabled && captionCues.length > 0) {
                    setCaptionsEnabled(true);
                  }
                }}
                className={`min-h-[38px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                }`}
              >
                {animOpt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Editable Caption Cues */}
      {captionCues.length === 0 ? (
        <p className="text-xs text-[#7D939E] bg-[#0D1418] border border-white/[0.06] rounded-lg px-3 py-3">
          {t('studio:roughCutEditor.run')}{' '}<span className="text-[#8b5cf6] font-medium">{t('studio:roughCutEditor.aiScriptAlign')}</span>{' '}{t('studio:roughCutEditor.orTap')}{' '}
          <span className="text-[#F1F5F6] font-medium">{t('studio:roughCutEditor.generateFromTakes')}</span>{' '}{t('studio:roughCutEditor.toPopulateTimedCreatorDnaCaptions')}
        </p>
      ) : (
        <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
          {captionCues.map((cue) => (
            <div
              key={cue.id}
              className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg bg-[#0D1418] border border-white/[0.08] p-2"
            >
              <button
                type="button"
                onClick={() => handleSeekAndPlay(cue.startSec, true)}
                className="min-h-[44px] md:min-h-0 md:h-7 px-2 text-left text-[11px] font-mono tabular-nums text-[#7DE3ED] hover:text-[#2BB3C0] shrink-0 cursor-pointer"
              >
                {formatDetailedTime(cue.startSec)} – {formatDetailedTime(cue.endSec)}
              </button>
              <input
                type="text"
                value={cue.text}
                aria-label={t('studio:auto.editCaptionAt', { v1: formatDetailedTime(cue.startSec) })}
                onChange={(e) => handleUpdateCaptionCueText(cue.id, e.target.value)}
                className="w-full min-w-0 px-2.5 py-2 md:py-1 text-base md:text-xs text-[#F1F5F6] bg-[#060A0D] border border-white/[0.1] focus:border-[#2BB3C0] rounded-md focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderMusicBody = () => {
    const maxMusicOffset = Math.max(
      10,
      Math.floor(musicAudioBuffer?.duration ?? 30)
    );
    return (
      <div className="space-y-3.5">
        {/* Selected Track & Auto-Ducking Controls */}
        {musicTrack ? (
          <div className="rounded-lg border border-[#2BB3C0]/35 bg-[#0A181D] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                  <Music2 className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                  <span className="truncate">{musicTrack.title}</span>
                </div>
                <p className="text-[11px] font-mono text-[#7DE3ED]">
                  {musicTrack.sourceType === 'sfx'
                    ? `SFX · ${musicTrack.artist || 'Vault'}`
                    : musicTrack.sourceType === 'local'
                      ? t('studio:auto.localAudioFile')
                      : musicTrack.artist || t('studio:roughCutEditor.soundsLibrary')}
                  {musicAudioBuffer
                    ? ` · ${formatDetailedTime(musicAudioBuffer.duration)}`
                    : t('studio:auto.ready')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={musicTrack.duckingEnabled}
                  data-testid="rough-cut-autoduck-toggle"
                  onClick={() =>
                    setMusicTrack((prev) =>
                      prev ? { ...prev, duckingEnabled: !prev.duckingEnabled } : prev
                    )
                  }
                  className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                    musicTrack.duckingEnabled
                      ? 'bg-[#10242A] border-[#2BB3C0]/55 text-[#E2F7FA]'
                      : 'bg-[#0D1418] border-white/[0.1] text-[#94A3B8]'
                  }`}
                >
                  <span>
                    {t('studio:roughCutEditor.autoDuckUnderVoice')}{musicTrack.duckingEnabled ? 'ON' : 'OFF'})
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t('studio:roughCutEditor.removeMusicTrack')}
                  onClick={handleClearMusicTrack}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 text-[#94A3B8] hover:text-[#FCA5A5] bg-[#0D1418] border border-white/[0.1] rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs md:text-[11px]">
                  <label htmlFor="rc-music-level" className="text-[#CBD5E1]">
                    {t('studio:roughCutEditor.musicLevel')}
                  </label>
                  <span className="font-mono tabular-nums text-[#2BB3C0]">
                    {musicTrack.baseVolumeDb}{' '}{t('studio:roughCutEditor.db')}
                  </span>
                </div>
                <input
                  id="rc-music-level"
                  type="range"
                  min={-24}
                  max={0}
                  step={1}
                  value={musicTrack.baseVolumeDb}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setMusicTrack((prev) =>
                      prev
                        ? {
                            ...prev,
                            baseVolumeDb: val,
                            duckedVolumeDb: Math.min(prev.duckedVolumeDb, val),
                          }
                        : prev
                    );
                  }}
                  className="w-full accent-[#38bdf8] cursor-pointer h-8 md:h-5"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs md:text-[11px]">
                  <label htmlFor="rc-music-offset" className="text-[#CBD5E1]">
                    {t('studio:roughCutEditor.trackStartOffset')}
                  </label>
                  <span className="font-mono tabular-nums text-[#2BB3C0]">
                    {musicTrack.startOffsetSec.toFixed(1)}s
                  </span>
                </div>
                <input
                  id="rc-music-offset"
                  type="range"
                  min={0}
                  max={maxMusicOffset}
                  step={0.5}
                  value={musicTrack.startOffsetSec}
                  onChange={(e) =>
                    setMusicTrack((prev) =>
                      prev ? { ...prev, startOffsetSec: Number(e.target.value) } : prev
                    )
                  }
                  className="w-full accent-[#2BB3C0] cursor-pointer h-8 md:h-5"
                />
              </div>
            </div>

            {musicTrack.duckingEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                <span className="text-[11px] font-mono text-[#94A3B8]">{t('studio:roughCutEditor.duckDepth')}</span>
                <div
                  role="group"
                  aria-label={t('studio:roughCutEditor.musicDuckDepthPresets')}
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
                >
                  {DUCK_DEPTH_OPTIONS.map((opt) => {
                    const active = Math.abs(musicTrack.duckedVolumeDb - opt.db) <= 2;
                    return (
                      <button
                        key={opt.db}
                        type="button"
                        data-testid={`duck-depth-${Math.abs(opt.db)}`}
                        aria-pressed={active}
                        onClick={() =>
                          setMusicTrack((prev) =>
                            prev ? { ...prev, duckedVolumeDb: opt.db } : prev
                          )
                        }
                        className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] font-mono rounded-md cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                            : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-[#8CA0AB] bg-[#0D1418] border border-white/[0.06] rounded-lg px-3 py-2.5">
            {t('studio:roughCutEditor.attachATrackFromYoutumaxS')}{' '}<span className="text-[#F1F5F6] font-medium">{t('studio:roughCutEditor.soundsLibrary')}</span>{' '}{t('studio:roughCutEditor.orYourDeviceItAutomaticallyDucks')}
          </p>
        )}

        {musicError && (
          <p
            role="alert"
            className="text-xs text-[#FCA5A5] bg-[#231013] border border-[#EF4444]/40 rounded-lg px-3 py-2"
          >
            {musicError}
          </p>
        )}

        {/* Sounds Library / SFX Picker + Local File Upload */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label={t('studio:roughCutEditor.musicAndSfxCatalog')}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={musicCatalogTab === 'library'}
                onClick={() => setMusicCatalogTab('library')}
                className={`min-h-[44px] md:min-h-0 md:h-7 px-3 text-xs md:text-[11px] rounded-md cursor-pointer whitespace-nowrap ${
                  musicCatalogTab === 'library'
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                }`}
              >
                {t('studio:roughCutEditor.soundsLibrary2')}{libraryTracks.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={musicCatalogTab === 'sfx'}
                onClick={() => setMusicCatalogTab('sfx')}
                className={`min-h-[44px] md:min-h-0 md:h-7 px-3 text-xs md:text-[11px] rounded-md cursor-pointer whitespace-nowrap ${
                  musicCatalogTab === 'sfx'
                    ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                }`}
              >
                {t('studio:roughCutEditor.sfxVault')}{sfxItems.length})
              </button>
            </div>

            <button
              type="button"
              data-testid="rough-cut-upload-music-btn"
              onClick={() => musicFileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              <span>{t('studio:roughCutEditor.localMp3Wav')}</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchMusicCatalog(musicSearchQuery);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={musicSearchQuery}
                onChange={(e) => setMusicSearchQuery(e.target.value)}
                placeholder={
                  musicCatalogTab === 'library'
                    ? t('studio:auto.searchSoundsLibraryTracks')
                    : t('studio:auto.searchRisersWhooshesHits')
                }
                aria-label={t('studio:roughCutEditor.searchSoundsLibraryOrSfx')}
                className="w-full min-w-0 pl-8 pr-3 py-2 md:py-1.5 text-base md:text-xs text-[#F1F5F6] bg-[#060A0D] border border-white/[0.1] focus:border-[#2BB3C0] rounded-lg focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isFetchingMusicCatalog}
              className="min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {isFetchingMusicCatalog ? 'Loading...' : t('studio:auto.search')}
            </button>
          </form>

          {isLoadingMusicAudio && (
            <div className="flex items-center gap-2 text-xs text-[#7DE3ED] px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>{t('studio:roughCutEditor.decodingStudioAudioForAutoDucked')}</span>
            </div>
          )}

          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
            {musicCatalogTab === 'library' ? (
              libraryTracks.length === 0 ? (
                <p className="text-xs text-[#64748B] py-3 text-center">
                  {isFetchingMusicCatalog
                    ? t('studio:auto.loadingSoundsLibrary')
                    : t('studio:auto.noLibraryTracksMatchedTry')}
                </p>
              ) : (
                libraryTracks.slice(0, 18).map((track) => {
                  const selected = musicTrack?.trackId === track.audio_id;
                  return (
                    <div
                      key={track.audio_id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                        selected
                          ? 'bg-[#0E2026] border-[#2BB3C0]/60'
                          : 'bg-[#0D1418] border-white/[0.08]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F1F5F6] truncate">
                          {track.title}
                        </div>
                        <div className="text-[11px] font-mono text-[#7D939E] truncate">
                          {track.artist || t('studio:auto.creatorAudio')}
                          {track.duration_ms
                            ? ` · ${formatTimeMMSS(track.duration_ms / 1000)}`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isLoadingMusicAudio}
                        onClick={() => void handleSelectLibraryTrack(track)}
                        className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                          selected
                            ? 'bg-[#2BB3C0] text-[#070B0E]'
                            : 'bg-[#131D24] text-[#E2EBEE] hover:bg-[#1A2730] border border-white/[0.1]'
                        }`}
                      >
                        {selected ? t('studio:auto.active') : t('studio:auto.useTrack')}
                      </button>
                    </div>
                  );
                })
              )
            ) : sfxItems.length === 0 ? (
              <p className="text-xs text-[#64748B] py-3 text-center">
                {isFetchingMusicCatalog ? t('studio:auto.loadingSfxVault') : t('studio:auto.noSfxItemsMatched')}
              </p>
            ) : (
              sfxItems.slice(0, 18).map((item) => {
                const selected = musicTrack?.trackId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                      selected
                        ? 'bg-[#1B1308] border-[#38bdf8]/60'
                        : 'bg-[#0D1418] border-white/[0.08]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F1F5F6] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] font-mono text-[#7D939E] truncate">
                        {item.category}
                        {item.duration_ms
                          ? ` · ${(item.duration_ms / 1000).toFixed(1)}s`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isLoadingMusicAudio}
                      onClick={() => void handleSelectSfxItem(item)}
                      className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                        selected
                          ? 'bg-[#38bdf8] text-[#070B0E]'
                          : 'bg-[#131D24] text-[#E2EBEE] hover:bg-[#1A2730] border border-white/[0.1]'
                      }`}
                    >
                      {selected ? t('studio:auto.active') : t('studio:auto.useSfx')}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  };

  // Multi-clip stitched waveform when >1 clip assembled; single-clip raw waveform otherwise
  const activeTimelineDurationSec =
    isMultiClipTimeline && sequenceLayout.totalEditedSec > 0
      ? sequenceLayout.totalEditedSec
      : durationSec;

  const displayWaveformPeaks = useMemo(() => {
    if (!isMultiClipTimeline || sequenceLayout.totalEditedSec <= 0 || sequenceLayout.slots.length === 0) {
      return waveformPeaks;
    }
    const barCount = 160;
    const total = sequenceLayout.totalEditedSec;
    const out: number[] = [];
    for (let i = 0; i < barCount; i += 1) {
      const edSec = ((i + 0.5) / barCount) * total;
      const target = mapEditedTimeToClipTarget(sequenceLayout, edSec);
      const clip = target ? clipsByIdMap.get(target.clipId) : null;
      if (!target || !clip || clip.waveformPeaks.length === 0 || clip.durationSec <= 0) {
        out.push(0.2);
        continue;
      }
      const idx = Math.max(
        0,
        Math.min(
          clip.waveformPeaks.length - 1,
          Math.floor((target.srcTimeSec / clip.durationSec) * clip.waveformPeaks.length)
        )
      );
      out.push(clip.waveformPeaks[idx] ?? 0.25);
    }
    return out;
  }, [clipsByIdMap, isMultiClipTimeline, sequenceLayout, waveformPeaks]);

  const playheadPct =
    isMultiClipTimeline && sequenceLayout.totalEditedSec > 0
      ? Math.max(0, Math.min(100, (editedPlayheadSec / sequenceLayout.totalEditedSec) * 100))
      : durationSec > 0
        ? Math.max(0, Math.min(100, (currentTimeSec / durationSec) * 100))
        : 0;

  const savedCutCount = savedEdl ? savedEdl.segments.filter((s) => !s.enabled).length : 0;
  const savedCueCount = savedEdl ? savedEdl.captions.cues.length : 0;

  return (
    <div
      data-testid="rough-cut-studio"
      className="space-y-4 min-w-0 max-w-full pb-20 md:pb-2 overflow-x-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"
        aria-label={t('studio:roughCutEditor.chooseRawLocalVideoFiles')}
        data-testid="rough-cut-file-input"
        className="sr-only"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) {
            void handleSelectClipBatch(files, 'replace');
          }
          e.target.value = '';
        }}
      />

      <input
        ref={addClipsInputRef}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"
        aria-label={t('studio:roughCutEditor.addAdditionalTakesOrBRoll')}
        data-testid="rough-cut-add-clips-input"
        className="sr-only"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) {
            void handleSelectClipBatch(files, 'append');
          }
          e.target.value = '';
        }}
      />

      <input
        ref={musicFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
        aria-label={t('studio:roughCutEditor.chooseLocalMusicOrSfxAudio')}
        data-testid="rough-cut-music-file-input"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void handleSelectLocalMusicFile(f);
          }
          e.target.value = '';
        }}
      />

      {/* Smart Relink Banner when script already has saved EDL cuts/captions but no local file attached */}
      {(!videoFile || !videoObjectUrl) && savedEdl && (
        <div
          data-testid="rough-cut-relink-banner"
          className="rounded-xl border border-[#2BB3C0]/45 bg-[#0A1B20] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-semibold text-[#E2F7FA]">
              {t('studio:roughCutEditor.savedRoughCutFound')}{savedCutCount}{' '}{t('studio:roughCutEditor.cuts')}{' '}{savedCueCount}{' '}{t('studio:roughCutEditor.captionsForLsquo')}
              {savedEdl.fileFingerprint.name || t('studio:auto.localVideo')}{t('studio:roughCutEditor.rsquo')}
            </div>
            <p className="text-[11px] text-[#94B0BC]">
              {t('studio:roughCutEditor.relinkYourRawLocalClipTo')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="rough-cut-relink-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('studio:roughCutEditor.relinkVideoFile')}</span>
            </button>
            <button
              type="button"
              data-testid="rough-cut-start-fresh-btn"
              onClick={handleStartFreshEdl}
              className="inline-flex items-center justify-center min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap"
            >
              {t('studio:roughCutEditor.startFresh')}
            </button>
          </div>
        </div>
      )}

      {/* Empty / Dropzone State — Calm single-focus screen (Export Studio hidden until a clip is loaded) */}
      {!videoFile || !videoObjectUrl ? (
        <div
          data-testid="rough-cut-dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const droppedFiles = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
            if (droppedFiles.length > 0) {
              void handleSelectClipBatch(droppedFiles, 'replace');
            }
          }}
          className={`rounded-2xl border-2 border-dashed px-5 py-10 sm:px-10 sm:py-14 text-center transition-colors ${
            isDragOver
              ? 'border-[#38bdf8] bg-[#16120B]'
              : 'border-white/[0.14] bg-[#090F13] hover:border-[#38bdf8]/50'
          }`}
        >
          <div className="mx-auto max-w-md space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#0D1418] border border-white/[0.1] flex items-center justify-center">
              <Scissors className="w-5 h-5 text-[#38bdf8]" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-mono text-[#7DE3ED]">
                {script ? (
                  <>
                    <span className="truncate max-w-[240px] sm:max-w-[280px]">
                      {t('studio:roughCutEditor.linkedLdquo')}{script.title || t('studio:auto.activeScript')}{t('studio:roughCutEditor.rdquo')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{scriptBeats.length}{' '}{t('studio:roughCutEditor.beats')}</span>
                  </>
                ) : (
                  <span data-testid="rough-cut-freeform-indicator">
                    {t('studio:roughCutEditor.freeformModeNoScriptRequired')}
                  </span>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-semibold text-[#F4F6F8] tracking-tight text-balance">
                {t('studio:roughCutEditor.dropAVideoToStartCutting')}
              </h2>
              <p className="text-xs sm:text-sm text-[#8CA0AB] leading-relaxed">
                {t('studio:roughCutEditor.runs100LocallyInYourBrowser')}
              </p>
            </div>

            {decodeError && (
              <p
                role="alert"
                className="text-xs text-[#FCA5A5] bg-[#231013] border border-[#EF4444]/40 rounded-lg px-3 py-2"
              >
                {decodeError}
              </p>
            )}

            <div className="pt-1 flex flex-col items-center gap-2.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  data-testid="rough-cut-pick-video-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('studio:roughCutEditor.selectVideoClips')}</span>
                </button>
                <button
                  type="button"
                  data-testid="rough-cut-load-demo-btn"
                  disabled={isCreatingDemoClip}
                  onClick={() => {
                    void handleLoadDemoClip();
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 text-sm font-semibold text-[#E2EBEE] bg-[#111920] hover:bg-[#17222B] border border-white/[0.12] hover:border-[#38bdf8]/50 rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {isCreatingDemoClip ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8] shrink-0" aria-hidden="true" />
                      <span>{t('studio:roughCutEditor.buildingDemoClip')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                      <span>{t('studio:roughCutEditor.tryDemoClip')}</span>
                    </>
                  )}
                </button>
              </div>
              <span className="text-[11px] font-mono text-[#64748B]">
                {t('studio:roughCutEditor.mp4MovWebmSingleOrMulti')}
              </span>
            </div>
          </div>
        </div>
      ) : (
        (() => {
          const hasLoadedVideo = Boolean(videoFile && videoObjectUrl);
          const hasKeptSegments = timelineStats.keptRanges.length > 0;
          const showMediaPool = shouldShowMediaPoolSection(clips.length, brollOverlays.length);
          const activePolishCount = countActivePolishEnhancements({
            voicePreset,
            captionsEnabled,
            captionCueCount: editedCaptionCues.length,
            autoPunchInEnabled: autoPunchIn.enabled,
            safeZoneOverlay,
            musicEnabled: Boolean(musicTrack?.enabled),
          });
          const isWebmFallback = exportCapabilities?.container === 'webm';
          const gpuBlockedByBrowser = Boolean(
            exportCapabilities && !exportCapabilities.canExportVideo
          );
          const gpuButtonDisabled =
            !hasLoadedVideo ||
            !hasKeptSegments ||
            isDecodingAudio ||
            isExportingVideo ||
            gpuBlockedByBrowser;
          const secondaryDisabled = !hasLoadedVideo || !hasKeptSegments || isDecodingAudio;
          const exportDefaultSummary = formatExportDefaultSummary({
            resolution: exportResolution,
            fps: exportFps,
            normalizeTo14Lufs,
            voicePreset,
            containerLabel: exportCapabilities
              ? exportCapabilities.container.toUpperCase()
              : 'MP4',
          });
          const aiAlignLabel = getAiAlignActionLabel({
            isAligning: isAligningAi,
            stepLabel: aiStepLabel,
            hasLinkedScript: Boolean(script),
          });

          return (
            <div className="space-y-3.5 min-w-0">
              {/* Compact 1-Row Clip Summary & Quick Clip Actions */}
              <div className="rounded-xl border border-white/[0.08] bg-[#090F13] px-3 py-2.5 sm:px-4 sm:py-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex items-center gap-1.5 text-xs text-[#94A3B8] min-w-0">
                    <Film className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                    <span className="font-medium text-[#F1F5F6] truncate">
                      {clips.length > 1
                        ? `${clips.length} clips · ${videoFile.name}`
                        : videoFile.name}
                    </span>
                  </div>
                  <div
                    data-testid="rough-cut-savings-pill"
                    className="text-xs font-mono tabular-nums text-[#CBD5E1] truncate"
                  >
                    {formatTimeMMSS(timelineStats.originalSec)}{' '}{t('studio:roughCutEditor.label')}{' '}
                    <span className="text-[#34D399] font-semibold">
                      {formatTimeMMSS(timelineStats.editedSec)}
                    </span>{' '}
                    <span className="sm:hidden text-[#8CA0AB]">
                      · -{timelineStats.savedPct}% ({timelineStats.cutCount})
                    </span>
                    <span className="hidden sm:inline text-[#8CA0AB]">
                      · {timelineStats.savedPct}{t('studio:roughCutEditor.tighter')}{timelineStats.cutCount}{' '}{t('studio:roughCutEditor.cuts2')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="rough-cut-add-clips-btn"
                    onClick={() => addClipsInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-8 px-2.5 sm:px-3 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('studio:roughCutEditor.clip')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="rough-cut-replace-video-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-8 px-2.5 sm:px-3 text-xs font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.1] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('studio:roughCutEditor.swap')}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('studio:roughCutEditor.unloadLocalVideo')}
                    onClick={handleClearVideo}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 text-[#94A3B8] hover:text-[#FCA5A5] bg-[#0D1418] border border-white/[0.1] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Multi-Clip Media Pool — shown only when 2+ clips or B-roll overlays exist */}
              {showMediaPool && (
                <section
                  data-testid="rough-cut-media-pool"
                  className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3 sm:p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <Layers className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                      <span className="font-semibold text-[#F1F5F6]">
                        {t('studio:roughCutEditor.mediaPool')}{clips.length})
                      </span>
                    </div>

                    {clips.length >= 2 && (
                      <button
                        type="button"
                        data-testid="rough-cut-assemble-btn"
                        disabled={isAssemblingMultiClip || isDecodingAudio}
                        onClick={() => void handleAssembleMultiClip()}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {isAssemblingMultiClip ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {isAssemblingMultiClip
                            ? aiStepLabel || t('studio:auto.assemblingTakes')
                            : t('studio:auto.assembleTakesBRoll')}
                        </span>
                        {!isAssemblingMultiClip && (
                          <span className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/15 text-[#070B0E]/80 tabular-nums">
                            2 cr
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {clips.map((clip) => (
                      <div
                        key={clip.clipId}
                        data-testid={`media-pool-clip-${clip.clipId}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0D1418] px-2.5 py-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[#F1F5F6] truncate">
                            {clip.fileName}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#7D939E]">
                            {formatDetailedTime(clip.durationSec)} ·{' '}
                            {clip.hasSpeech ? t('studio:auto.speech') : t('studio:auto.visual')}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`clip-role-toggle-${clip.clipId}`}
                            onClick={() => handleToggleClipRole(clip.clipId)}
                            className={`min-h-[44px] md:min-h-0 md:h-7 px-2 text-[11px] font-mono font-semibold rounded-md border cursor-pointer whitespace-nowrap ${
                              clip.role === 'broll'
                                ? 'bg-[#1D150A] border-[#38bdf8]/50 text-[#7dd3fc]'
                                : 'bg-[#0F2429] border-[#2BB3C0]/50 text-[#7DE3ED]'
                            }`}
                          >
                            {clip.role === 'broll' ? 'B-Roll' : 'A-Roll'}
                          </button>

                          {clips.length > 1 && (
                            <button
                              type="button"
                              aria-label={t('studio:auto.remove', { v1: clip.fileName })}
                              onClick={() => handleRemoveClip(clip.clipId)}
                              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 text-[#94A3B8] hover:text-[#FCA5A5] bg-[#090F13] border border-white/[0.08] rounded-md cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {brollOverlays.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
                      <span className="text-[11px] font-mono text-[#94A3B8] mr-1">
                        {t('studio:roughCutEditor.bRollCutaways')}
                      </span>
                      {brollOverlays.map((ov) => {
                        const bClip = clipsByIdMap.get(ov.clipId);
                        return (
                          <button
                            key={ov.id}
                            type="button"
                            data-testid={`broll-overlay-toggle-${ov.id}`}
                            aria-pressed={ov.enabled}
                            onClick={() => handleToggleBrollOverlay(ov.id)}
                            className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-[11px] font-mono rounded-md border cursor-pointer whitespace-nowrap ${
                              ov.enabled
                                ? 'bg-[#191a1f] border-[#38bdf8]/50 text-[#7dd3fc]'
                                : 'bg-[#090F13] border-white/[0.08] text-[#64748B] line-through'
                            }`}
                          >
                            {formatDetailedTime(ov.timelineStartSec)}–
                            {formatDetailedTime(ov.timelineEndSec)} ·{' '}
                            {bClip?.fileName.slice(0, 18) || ov.clipId}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {relinkNotice && (
                <div
                  role="status"
                  data-testid="rough-cut-relink-restored"
                  className="rounded-lg border border-[#34D399]/35 bg-[#0A1F18] px-3.5 py-2 text-xs text-[#6EE7B7]"
                >
                  {relinkNotice}
                </div>
              )}

              {decodeError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#EF4444]/40 bg-[#231013] px-3.5 py-2.5 text-xs text-[#FCA5A5]"
                >
                  {decodeError}
                </div>
              )}

              {/* Responsive 2-Column Studio Split on Desktop / Sticky Preview + 3-Tab Stack on Mobile */}
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(340px,430px)_minmax(0,1fr)] gap-4 items-start min-w-0">
                {/* Sticky Video Preview Stage + Minimal 1-Row Transport Bar */}
                <section
                  data-testid="video-editor-sticky-preview"
                  className="sticky top-0 lg:top-4 z-20 rounded-xl border border-white/[0.08] bg-[#090F13]/95 backdrop-blur-md p-2.5 sm:p-3.5 space-y-2.5 shadow-lg shadow-black/30 min-w-0"
                >
                  <div className="relative flex justify-center bg-[#040709] rounded-lg border border-white/[0.06] overflow-hidden">
                    <div className="relative inline-flex justify-center max-w-full overflow-hidden">
                      <video
                        ref={videoRef}
                        src={stageVideoSrc}
                        playsInline
                        preload="metadata"
                        onLoadedMetadata={(e) => {
                          const vw = e.currentTarget.videoWidth;
                          const vh = e.currentTarget.videoHeight;
                          if (vw > 0 && vh > 0) {
                            setVideoDimensions({ width: vw, height: vh });
                          }
                        }}
                        onLoadedData={(e) => {
                          const pending = pendingClipSeekRef.current;
                          const curCid = activeVideoClipId || primaryClipId;
                          if (pending && (!curCid || pending.clipId === curCid)) {
                            pendingClipSeekRef.current = null;
                            e.currentTarget.currentTime = pending.srcTimeSec;
                            setCurrentTimeSec(pending.srcTimeSec);
                            if (pending.autoPlay) {
                              void e.currentTarget.play().catch(() => {});
                            }
                          }
                        }}
                        onClick={handleTogglePlayPause}
                        style={{
                          transform: `scale(${activeZoomScale})`,
                          transformOrigin: '50% 35%',
                        }}
                        className="max-h-[175px] sm:max-h-[255px] lg:max-h-[460px] w-auto max-w-full object-contain cursor-pointer transition-transform duration-100 ease-out"
                      />

                      {/* Muted B-Roll Cutaway Overlay Layer */}
                      <video
                        ref={brollVideoRef}
                        data-testid="rough-cut-broll-overlay"
                        muted
                        playsInline
                        preload="auto"
                        onClick={handleTogglePlayPause}
                        className={`absolute inset-0 w-full h-full object-contain bg-[#040709] cursor-pointer transition-opacity duration-150 ${
                          activeBrollMatch && activeBrollClip
                            ? 'opacity-100 pointer-events-auto'
                            : 'opacity-0 pointer-events-none'
                        }`}
                      />

                      {activeBrollMatch && activeBrollClip && (
                        <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-[#070B0E]/85 border border-[#38bdf8]/60 px-2 py-0.5 text-[10px] font-mono text-[#7dd3fc]">
                          {t('studio:roughCutEditor.bRoll')}{' '}{activeBrollClip.fileName}
                        </div>
                      )}

                      {/* IG / TikTok 9:16 Safe-Zone Preview Overlay (pointer-events-none, NEVER exported) */}
                      {safeZoneOverlay && (
                        <div
                          data-testid="rough-cut-safe-zones-overlay"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                        >
                          <div className="absolute top-0 left-0 right-0 h-[14%] bg-[#EF4444]/18 border-b border-dashed border-[#FCA5A5]/70 flex items-end justify-center pb-1">
                            <span className="text-[9px] font-mono uppercase tracking-wider text-[#FECACA]"> {t('studio:auto.topUi14')} </span>
                          </div>
                          <div className="absolute top-[14%] right-0 bottom-[26%] w-[18%] bg-[#38bdf8]/16 border-l border-dashed border-[#7dd3fc]/70 flex items-center justify-center">
                            <span className="text-[9px] font-mono uppercase tracking-wider text-[#7dd3fc] [writing-mode:vertical-rl]"> {t('studio:auto.icons18')} </span>
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 h-[26%] bg-[#EF4444]/18 border-t border-dashed border-[#FCA5A5]/70 flex items-start justify-center pt-1">
                            <span className="text-[9px] font-mono uppercase tracking-wider text-[#FECACA]"> {t('studio:auto.captionBar26')} </span>
                          </div>
                        </div>
                      )}

                      {/* Live Creator DNA Kinetic Animated Captions inside Safe Zone */}
                      {captionsEnabled && activePreviewCue && (() => {
                        const previewPlayhead = isMultiClipTimeline
                          ? editedPlayheadSec
                          : currentTimeSec;
                        const anim = computeCaptionAnimationFrame(
                          activePreviewCue.cue,
                          previewPlayhead,
                          captionAnimationStyle
                        );
                        return (
                          <div
                            data-testid="rough-cut-live-caption"
                            data-caption-animation={captionAnimationStyle}
                            aria-live="off"
                            className={`pointer-events-none absolute inset-x-2 sm:left-1.5 sm:right-[19%] flex justify-center px-1 ${
                              captionPlacement === 'center'
                                ? 'top-1/2 -translate-y-1/2'
                                : 'bottom-[26%] sm:bottom-[28%]'
                            }`}
                            style={{ fontFamily: dnaTheme.fontFamily }}
                          >
                            <div
                              className={`inline-flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-center leading-tight px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg max-w-full transition-transform duration-100 ${
                                captionStylePreset === 'high_contrast_pill'
                                  ? 'bg-[#070B0E]/90 border border-white/15 font-extrabold text-[11px] sm:text-base shadow-lg'
                                  : captionStylePreset === 'minimal_cinema'
                                    ? 'bg-[#070B0E]/65 font-semibold text-[10px] sm:text-sm tracking-wide'
                                    : 'font-extrabold text-[11px] sm:text-base '
                              }`}
                              style={{
                                opacity: anim.opacity,
                                transform: `translateY(${anim.translateYPx}px) scale(${anim.blockScale})`,
                              }}
                            >
                              {activePreviewCue.cue.text
                                .trim()
                                .split(/\s+/)
                                .map((word, wi) => {
                                  const isCurrent = wi === activePreviewCue.activeWordIndex;
                                  if (captionStylePreset === 'high_contrast_pill' && isCurrent) {
                                    return (
                                      <span
                                        key={wi}
                                        className="inline-block whitespace-nowrap px-1.5 py-0.5 rounded text-[#070B0E] transition-transform duration-75"
                                        style={{
                                          backgroundColor: dnaTheme.accentHex,
                                          transform: `scale(${anim.activeWordScale})`,
                                        }}
                                      >
                                        {word}
                                      </span>
                                    );
                                  }
                                  return (
                                    <span
                                      key={wi}
                                      className="inline-block whitespace-nowrap transition-transform duration-75"
                                      style={{
                                        color:
                                          (captionStylePreset === 'dna_clean' ||
                                            captionAnimationStyle === 'karaoke_glow') &&
                                          isCurrent
                                            ? dnaTheme.accentHex
                                            : '#FFFFFF',
                                        transform: isCurrent
                                          ? `scale(${anim.activeWordScale})`
                                          : undefined,
                                        textShadow:
                                          isCurrent && anim.glowBlurPx > 0
                                            ? `0 0 ${anim.glowBlurPx}px ${dnaTheme.accentHex}`
                                            : undefined,
                                      }}
                                    >
                                      {word}
                                    </span>
                                  );
                                })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Minimal Single-Row Transport Bar (Play + Timecode + Preview Cuts) */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        data-testid="rough-cut-play-btn"
                        onClick={handleTogglePlayPause}
                        aria-label={isPlaying ? t('studio:auto.pauseRoughCutPreview') : t('studio:auto.playRoughCutPreview')}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isPlaying ? (
                          <>
                            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('studio:roughCutEditor.pause')}</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('studio:roughCutEditor.play')}</span>
                          </>
                        )}
                      </button>

                      <span className="font-mono text-xs tabular-nums text-[#CBD5E1] whitespace-nowrap">
                        {formatDetailedTime(
                          isMultiClipTimeline ? editedPlayheadSec : currentTimeSec
                        )}{' '}
                        /{' '}
                        {formatDetailedTime(
                          isMultiClipTimeline && sequenceLayout.totalEditedSec > 0
                            ? sequenceLayout.totalEditedSec
                            : durationSec
                        )}
                      </span>
                    </div>

                    <button
                      type="button"
                      data-testid="rough-cut-preview-mode-toggle"
                      aria-pressed={previewCutsEnabled}
                      onClick={() => setPreviewCutsEnabled((prev) => !prev)}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        previewCutsEnabled
                          ? 'bg-[#10242A] text-[#7DE3ED] border-[#2BB3C0]/55'
                          : 'bg-[#0D1418] text-[#94A3B8] border-white/[0.1]'
                      }`}
                    >
                      <Scissors className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('studio:roughCutEditor.cuts3')}{' '}{previewCutsEnabled ? 'ON' : t('studio:auto.raw')}</span>
                    </button>
                  </div>
                </section>

                {/* Right / Bottom Studio Column: 3 Clean Tabs (Cut | Polish | Export) */}
                <div className="space-y-3.5 min-w-0">
                  {/* Single-Row 3-Tab Switcher (zero wrap at 390px) */}
                  <div
                    role="tablist"
                    aria-label={t('studio:roughCutEditor.videoEditorWorkspaceModes')}
                    data-testid="video-editor-mode-tablist"
                    className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0D1418] border border-white/[0.08] flex-nowrap"
                  >
                    {VIDEO_EDITOR_TABS.map((tab) => {
                      const active = activeEditorTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`video-editor-tab-${tab.id}`}
                          onClick={() => setActiveEditorTab(tab.id)}
                          className={`min-h-[44px] md:min-h-0 md:h-9 px-3 rounded-lg text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                            active
                              ? 'bg-[#38bdf8] text-[#070B0E]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F6] hover:bg-white/[0.03]'
                          }`}
                        >
                          <span>{tab.label}</span>
                          {tab.id === 'polish' && activePolishCount > 0 && (
                            <span
                              className={`text-[11px] font-mono tabular-nums ${
                                active ? 'text-[#070B0E]/80' : 'text-[#7DE3ED]'
                              }`}
                            >
                              · {activePolishCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* TAB 1: CUT — Waveform, Retention Heatmap, AI Align, Silence Tuning & Collapsible Segments */}
                  {activeEditorTab === 'cut' && (
                    <div data-testid="video-editor-panel-cut" className="space-y-3.5 min-w-0">
                      <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm font-semibold text-[#F4F6F8]">
                              {t('studio:roughCutEditor.waveformCuts')}
                            </h3>
                            <span aria-hidden="true" className="text-[#475569]">
                              ·
                            </span>
                            <span
                              data-testid="rough-cut-retention-badge"
                              className={`text-xs font-mono tabular-nums font-semibold ${
                                retentionAnalysis.retentionScore >= 80
                                  ? 'text-[#34D399]'
                                  : retentionAnalysis.retentionScore >= 55
                                    ? 'text-[#7dd3fc]'
                                    : 'text-[#FCA5A5]'
                              }`}
                            >
                              {retentionAnalysis.retentionScore}/100 {retentionAnalysis.grade}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto">
                            <button
                              type="button"
                              data-testid="rough-cut-ai-align-btn"
                              disabled={!decodedAudioBuffer || isDecodingAudio || isAligningAi}
                              onClick={() => void handleRunAiScriptAlign()}
                              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              {isAligningAi ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{aiAlignLabel}</span>
                              {!isAligningAi && (
                                <span className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold bg-black/15 text-[#070B0E]/80 tabular-nums">
                                  2 cr
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              data-testid="rough-cut-tune-btn"
                              onClick={() => {
                                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                  setMobileTuneSheetOpen(true);
                                } else {
                                  setTuneSlidersExpanded((prev) => !prev);
                                }
                              }}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.tune')}</span>
                            </button>
                          </div>
                        </div>

                        {isDecodingAudio ? (
                          <div className="h-24 rounded-lg bg-[#0D1418] border border-white/[0.06] flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
                            <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                            <span>
                              {clipDecodeProgress
                                ? t('studio:auto.analyzingClipOf', { v1: clipDecodeProgress.index, v2: clipDecodeProgress.total, v3: clipDecodeProgress.fileName })
                                : t('studio:auto.streamingAudioTrackAnalyzingWaveform')}
                            </span>
                          </div>
                        ) : (
                          <>
                            {/* Swipe-Risk & Retention Heatmap Strip */}
                            {retentionAnalysis.heatmapBuckets.length > 0 && (
                              <div className="space-y-2">
                                <div
                                  data-testid="rough-cut-retention-heatmap"
                                  className="relative w-full h-2.5 rounded-full bg-[#060A0D] border border-white/[0.08] overflow-visible flex"
                                >
                                  {retentionAnalysis.heatmapBuckets.map((bucket) => {
                                    const bgClass =
                                      bucket.color === 'red'
                                        ? 'bg-[#EF4444]'
                                        : bucket.color === 'amber'
                                          ? 'bg-[#38bdf8]'
                                          : 'bg-[#34D399]/80';
                                    return (
                                      <button
                                        key={bucket.index}
                                        type="button"
                                        title={bucket.label}
                                        onClick={() => handleSeekToEditedTime(bucket.startSec, false)}
                                        className={`flex-1 h-full first:rounded-l-full last:rounded-r-full transition-opacity hover:opacity-100 opacity-90 cursor-pointer ${bgClass}`}
                                        aria-label={bucket.label}
                                      />
                                    );
                                  })}

                                  {retentionAnalysis.warnings.map((w) => {
                                    const leftPct = Math.max(
                                      2,
                                      Math.min(
                                        98,
                                        (w.timelineSec /
                                          Math.max(0.1, retentionAnalysis.editedDurationSec)) *
                                          100
                                      )
                                    );
                                    return (
                                      <button
                                        key={w.id}
                                        type="button"
                                        data-testid={`retention-pin-${w.id}`}
                                        aria-label={t('studio:auto.jumpToWarning', { v1: w.title })}
                                        title={w.title}
                                        onClick={() => {
                                          handleSeekToEditedTime(w.timelineSec, false);
                                          setSelectedWarningId((prev) =>
                                            prev === w.id ? null : w.id
                                          );
                                        }}
                                        style={{ left: `${leftPct}%` }}
                                        className={`absolute -top-1.5 -translate-x-1/2 w-5 h-5 rounded-full border-2 border-[#060A0D] flex items-center justify-center shadow cursor-pointer ${
                                          w.severity === 'red'
                                            ? 'bg-[#EF4444] text-white'
                                            : 'bg-[#38bdf8] text-[#070B0E]'
                                        }`}
                                      >
                                        <span className="text-[9px] font-bold">!</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                {retentionAnalysis.warnings.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {retentionAnalysis.warnings.map((w) => {
                                      const isSelected = selectedWarning?.id === w.id;
                                      return (
                                        <button
                                          key={w.id}
                                          type="button"
                                          data-testid={`retention-chip-${w.id}`}
                                          onClick={() => {
                                            handleSeekToEditedTime(w.timelineSec, false);
                                            setSelectedWarningId(w.id);
                                          }}
                                          className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-[11px] font-mono rounded-md border cursor-pointer whitespace-nowrap ${
                                            isSelected
                                              ? 'bg-[#251315] border-[#EF4444] text-[#FEE2E2]'
                                              : w.severity === 'red'
                                                ? 'bg-[#1D1012] border-[#EF4444]/40 text-[#FCA5A5]'
                                                : 'bg-[#1B1408] border-[#38bdf8]/40 text-[#7dd3fc]'
                                          }`}
                                        >
                                          <AlertTriangle
                                            className="w-3 h-3 shrink-0"
                                            aria-hidden="true"
                                          />
                                          <span>
                                            {w.timeLabel} · {w.fixLabel || w.title}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Interactive SVG Waveform */}
                            <div className="relative rounded-lg bg-[#060A0D] border border-white/[0.08] p-2 overflow-hidden">
                              <svg
                                ref={waveformSvgRef}
                                data-testid="rough-cut-waveform-svg"
                                viewBox="0 0 1000 100"
                                preserveAspectRatio="none"
                                onClick={handleWaveformClick}
                                className="w-full h-24 sm:h-28 cursor-pointer select-none block"
                                role="img"
                                aria-label={t('studio:roughCutEditor.audioWaveformWithCutZonesAnd')}
                              >
                                {!isMultiClipTimeline &&
                                  durationSec > 0 &&
                                  segments.map((seg) => {
                                    const x = (seg.startSec / durationSec) * 1000;
                                    const w = Math.max(
                                      1.5,
                                      ((seg.endSec - seg.startSec) / durationSec) * 1000
                                    );
                                    let fill = 'rgba(43, 179, 192, 0.12)';
                                    if (!seg.enabled) {
                                      fill =
                                        seg.kind === 'retake' || seg.kind === 'filler'
                                          ? 'rgba(56, 189, 248, 0.24)'
                                          : 'rgba(239, 68, 68, 0.22)';
                                    }
                                    return (
                                      <rect
                                        key={seg.id}
                                        x={x}
                                        y={0}
                                        width={w}
                                        height={100}
                                        fill={fill}
                                      />
                                    );
                                  })}

                                {isMultiClipTimeline &&
                                  sequenceLayout.totalEditedSec > 0 &&
                                  sequenceLayout.slots.map((slot, sIdx) => {
                                    const x =
                                      (slot.timelineStartSec / sequenceLayout.totalEditedSec) *
                                      1000;
                                    const w = Math.max(
                                      1.5,
                                      ((slot.timelineEndSec - slot.timelineStartSec) /
                                        sequenceLayout.totalEditedSec) *
                                        1000
                                    );
                                    return (
                                      <rect
                                        key={slot.segment.id}
                                        x={x}
                                        y={0}
                                        width={w}
                                        height={100}
                                        fill={
                                          sIdx % 2 === 0
                                            ? 'rgba(43, 179, 192, 0.12)'
                                            : 'rgba(56, 189, 248, 0.11)'
                                        }
                                      />
                                    );
                                  })}

                                {displayWaveformPeaks.map((peak, idx) => {
                                  const barWidth = 1000 / Math.max(1, displayWaveformPeaks.length);
                                  const barSec =
                                    activeTimelineDurationSec > 0
                                      ? ((idx + 0.5) / displayWaveformPeaks.length) *
                                        activeTimelineDurationSec
                                      : 0;
                                  const seg = !isMultiClipTimeline
                                    ? segments.find(
                                        (s) => barSec >= s.startSec && barSec <= s.endSec
                                      )
                                    : undefined;
                                  const h = Math.max(6, peak * 84);
                                  const y = (100 - h) / 2;
                                  let color = '#2BB3C0';
                                  if (seg && !seg.enabled) {
                                    color =
                                      seg.kind === 'retake' || seg.kind === 'filler'
                                        ? '#38bdf8'
                                        : '#64748B';
                                  }
                                  return (
                                    <rect
                                      key={idx}
                                      x={idx * barWidth + 0.4}
                                      y={y}
                                      width={Math.max(1, barWidth - 1)}
                                      height={h}
                                      rx={1}
                                      fill={color}
                                      opacity={seg && !seg.enabled ? 0.55 : 0.92}
                                    />
                                  );
                                })}
                              </svg>

                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#EF4444]"
                                style={{ left: `${playheadPct}%` }}
                              />
                            </div>

                            {/* Inline Retention Fix Card */}
                            {selectedWarning && (
                              <div
                                data-testid="rough-cut-retention-fix-card"
                                className="rounded-lg border border-[#38bdf8]/45 bg-[#161209] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-[#7dd3fc]">
                                    <AlertTriangle
                                      className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {selectedWarning.timeLabel} · {selectedWarning.title}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#CBD5E1]">
                                    {selectedWarning.detail}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {selectedWarning.fixActionId && (
                                    <button
                                      type="button"
                                      data-testid="rough-cut-apply-fix-btn"
                                      onClick={() => handleApplyRetentionFix(selectedWarning)}
                                      className="inline-flex items-center justify-center min-h-[44px] md:min-h-0 md:h-8 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg cursor-pointer whitespace-nowrap"
                                    >
                                      {selectedWarning.fixLabel || t('studio:auto.applyFix')}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={t('studio:roughCutEditor.dismissRetentionTip')}
                                    onClick={() => setSelectedWarningId(null)}
                                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 text-[#94A3B8] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] rounded-lg cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Compact Bulk Actions Row */}
                            <div className="grid grid-cols-3 gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleBulkToggle('cut_silences')}
                                className="min-h-[44px] md:min-h-0 md:h-8 px-2 text-xs md:text-[11px] font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.1] rounded-lg cursor-pointer whitespace-nowrap truncate"
                              >
                                {t('studio:roughCutEditor.cutSilences')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleBulkToggle('cut_retakes')}
                                className="min-h-[44px] md:min-h-0 md:h-8 px-2 text-xs md:text-[11px] font-medium text-[#7dd3fc] bg-[#1A1308] hover:bg-[#23190B] border border-[#38bdf8]/40 rounded-lg cursor-pointer whitespace-nowrap truncate"
                              >
                                {t('studio:roughCutEditor.cutRetakes')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleBulkToggle('restore_all')}
                                className="min-h-[44px] md:min-h-0 md:h-8 inline-flex items-center justify-center gap-1 px-2 text-xs md:text-[11px] font-medium text-[#94A3B8] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{t('studio:roughCutEditor.restore')}</span>
                              </button>
                            </div>

                            {/* Desktop Inline Silence Sliders (disclosed via Tune button) */}
                            {tuneSlidersExpanded && (
                              <div className="hidden md:block pt-3 border-t border-white/[0.06]">
                                {renderTuneSliders()}
                              </div>
                            )}
                          </>
                        )}

                        {aiSummary && (
                          <div
                            data-testid="rough-cut-ai-summary"
                            className="rounded-lg border border-[#2BB3C0]/35 bg-[#0C1D22] px-3.5 py-2.5 text-xs text-[#D7E2E7] flex items-start gap-2"
                          >
                            <Wand2
                              className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{aiSummary}</span>
                          </div>
                        )}

                        {aiError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-[#38bdf8]/40 bg-[#1B1408] px-3.5 py-2.5 text-xs text-[#7dd3fc]"
                          >
                            {aiError}
                          </div>
                        )}

                        {missingBeats.length > 0 && (
                          <div
                            data-testid="rough-cut-missing-beats"
                            className="rounded-lg border border-[#38bdf8]/40 bg-[#161109] px-3.5 py-2.5 text-xs text-[#7dd3fc] flex items-start gap-2"
                          >
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-[#38bdf8] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>
                              {t('studio:roughCutEditor.missingInRecording')}{' '}
                              {missingBeats
                                .map((idx) => {
                                  const b = scriptBeats.find((sb) => sb.index === idx);
                                  return b
                                    ? `Beat ${String(idx).padStart(2, '0')} (${b.label})`
                                    : `Beat ${idx}`;
                                })
                                .join(', ')}
                            </span>
                          </div>
                        )}
                      </section>

                      {/* Collapsible Beat-Aligned Timeline Segments */}
                      <section className="rounded-xl border border-white/[0.08] bg-[#090F13] overflow-hidden">
                        <button
                          type="button"
                          data-testid="rough-cut-segments-toggle"
                          aria-expanded={segmentsExpanded}
                          onClick={() => setSegmentsExpanded((prev) => !prev)}
                          className="w-full min-h-[48px] px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs sm:text-[13px] font-semibold text-[#F1F5F6]">
                              {t('studio:roughCutEditor.timelineSegments')}{segments.length})
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#8CA0AB]">
                              {timelineStats.keptRanges.length}{' '}{t('studio:roughCutEditor.kept')}{' '}{timelineStats.cutCount}{' '}{t('studio:roughCutEditor.cutTapToFineTuneIndividual')}
                            </div>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-[#94A3B8] shrink-0 transition-transform ${
                              segmentsExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>

                        {segmentsExpanded && (
                          <div className="px-3.5 sm:px-4 pb-4 pt-1 border-t border-white/[0.06]">
                            {segments.length === 0 ? (
                              <p className="text-xs text-[#7D939E] py-4 text-center">
                                {t('studio:roughCutEditor.noSegmentsAnalyzedYet')}
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5">
                                {segments.map((seg) => {
                                  const matchedBeat = seg.matchedBeatIndex
                                    ? scriptBeats.find((b) => b.index === seg.matchedBeatIndex)
                                    : undefined;
                                  const segClip = seg.clipId
                                    ? clipsByIdMap.get(seg.clipId)
                                    : undefined;
                                  const isActivePlayhead =
                                    (!seg.clipId ||
                                      seg.clipId === (activeVideoClipId || primaryClipId)) &&
                                    currentTimeSec >= seg.startSec &&
                                    currentTimeSec < seg.endSec;
                                  const segScale = punchInMap[seg.id] ?? 1.0;

                                  let kindLabel = 'Speech';
                                  if (seg.kind === 'retake') kindLabel = 'Retake';
                                  else if (seg.kind === 'filler') kindLabel = 'Filler';
                                  else if (seg.kind === 'silence') kindLabel = 'Silence';
                                  else if (matchedBeat) kindLabel = 'Best Take';

                                  return (
                                    <div
                                      key={seg.id}
                                      data-testid={`rough-cut-seg-${seg.id}`}
                                      className={`rounded-lg border p-3 transition-colors flex flex-col justify-between gap-2.5 ${
                                        seg.enabled
                                          ? isActivePlayhead
                                            ? 'bg-[#0E2026] border-[#2BB3C0]'
                                            : 'bg-[#0D1418] border-white/[0.08]'
                                          : 'bg-[#090C10] border-white/[0.05] opacity-75'
                                      }`}
                                    >
                                      <div className="space-y-1.5 min-w-0">
                                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono tabular-nums">
                                          <span className="text-[#94A3B8]">
                                            {formatDetailedTime(seg.startSec)} –{' '}
                                            {formatDetailedTime(seg.endSec)}
                                            {clips.length > 1 && segClip
                                              ? ` · ${segClip.fileName.slice(0, 14)}`
                                              : ''}
                                          </span>
                                          <span
                                            className={`font-semibold ${
                                              !seg.enabled
                                                ? seg.kind === 'retake' || seg.kind === 'filler'
                                                  ? 'text-[#38bdf8]'
                                                  : 'text-[#FCA5A5]'
                                                : 'text-[#34D399]'
                                            }`}
                                          >
                                            {kindLabel} · {seg.enabled ? 'KEPT' : 'CUT'}
                                            {seg.enabled && autoPunchIn.enabled && segScale > 1.01
                                              ? ` · ${Math.round(segScale * 100)}%`
                                              : ''}
                                          </span>
                                        </div>

                                        {matchedBeat && (
                                          <div className="text-[11px] font-medium text-[#7DE3ED]">
                                            {t('studio:roughCutEditor.beat')}{' '}{String(matchedBeat.index).padStart(2, '0')} ·{' '}
                                            {matchedBeat.label}
                                          </div>
                                        )}

                                        <p
                                          className={`text-xs leading-relaxed ${
                                            seg.enabled
                                              ? 'text-[#F1F5F6]'
                                              : 'text-[#64748B] line-through'
                                          }`}
                                        >
                                          {seg.transcriptSnippet ||
                                            seg.reason ||
                                            (seg.kind === 'silence'
                                              ? 'Detected dead-air pause'
                                              : 'Detected spoken segment')}
                                        </p>
                                      </div>

                                      <div className="flex items-center gap-2 pt-1 border-t border-white/[0.06]">
                                        <button
                                          type="button"
                                          onClick={() => handleToggleSegmentEnabled(seg.id)}
                                          className={`flex-1 min-h-[44px] md:min-h-0 md:h-8 px-2.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                            seg.enabled
                                              ? 'text-[#FCA5A5] bg-[#1C1013] border-[#EF4444]/35 hover:bg-[#271519]'
                                              : 'text-[#34D399] bg-[#0B1F1B] border-[#34D399]/35 hover:bg-[#102C26]'
                                          }`}
                                        >
                                          {seg.enabled ? t('studio:auto.cut') : t('studio:roughCutEditor.restore')}
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={t('studio:auto.jumpPlayheadTo', { v1: formatDetailedTime(seg.startSec) })}
                                          onClick={() =>
                                            handleSeekAndPlay(seg.startSec, true, seg.clipId)
                                          }
                                          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:px-2.5 text-xs text-[#CBD5E1] bg-[#090F13] border border-white/[0.1] hover:border-[#2BB3C0] rounded-md cursor-pointer"
                                        >
                                          <Play className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </section>
                    </div>
                  )}

                  {/* TAB 2: POLISH — Voice DSP, Auto Punch-In, Safe Zones, Creator DNA Captions, Music/SFX */}
                  {activeEditorTab === 'polish' && (
                    <div data-testid="video-editor-panel-polish" className="space-y-3.5 min-w-0">
                      {/* 1-Click Viral Polish: Animated Captions + Zoom Punch-In + Broadcast Voice + SFX */}
                      <section
                        data-testid="rough-cut-viral-polish-card"
                        className="rounded-xl border border-[#38bdf8]/30 bg-gradient-to-r from-[#17120A] via-[#10161B] to-[#0B1217] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                            <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                            <span>{t('studio:roughCutEditor.n1ClickViralPolish')}</span>
                          </div>
                          <p className="text-xs text-[#9BB0BC] leading-relaxed">
                            {scriptBeats.length > 0
                              ? t('studio:auto.syncsLinkedScriptBeatsInto', { v1: scriptBeats.length })
                              : t('studio:auto.enablesAnimatedWordByWord')}
                          </p>
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            data-testid="rough-cut-viral-polish-btn"
                            onClick={handleApplyOneClickViralPolish}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {captionsEnabled && autoPunchIn.enabled && voicePreset === 'broadcast'
                                ? t('studio:auto.reSyncViralPolish')
                                : t('studio:auto.applyViralPolish')}
                            </span>
                          </button>
                          <button
                            type="button"
                            data-testid="rough-cut-quick-sfx-btn"
                            onClick={() => {
                              setMusicCatalogTab('sfx');
                              setMusicPanelExpanded(true);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#162129] border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Music2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                            <span>{t('studio:roughCutEditor.addSfx')}</span>
                          </button>
                        </div>
                      </section>

                      {/* Voice Polish & Visual Framing */}
                      <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                              <Volume2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.voicePolish')}</span>
                            </span>
                            <span className="text-[11px] font-mono text-[#8CA0AB]">
                              {t('studio:roughCutEditor.livePreviewExport')}
                            </span>
                          </div>
                          <div
                            role="group"
                            aria-label={t('studio:roughCutEditor.studioVoicePolishPresets')}
                            className="grid grid-cols-3 gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
                          >
                            {VOICE_POLISH_PRESETS.map((preset) => {
                              const active = voicePreset === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  title={preset.description}
                                  aria-pressed={active}
                                  data-testid={`voice-polish-preset-${preset.id}`}
                                  onClick={() => setVoicePreset(preset.id)}
                                  className={`min-h-[44px] md:min-h-0 md:h-8 px-1.5 sm:px-2 text-[11px] sm:text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                                    active
                                      ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                                      : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                                  }`}
                                >
                                  {preset.id === 'broadcast' ? (
                                    <>
                                      <span className="sm:hidden">{t('studio:roughCutEditor.broadcast')}</span>
                                      <span className="hidden sm:inline">{preset.label}</span>
                                    </>
                                  ) : (
                                    preset.label
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                          <div className="text-xs font-semibold text-[#F1F5F6]">
                            {t('studio:roughCutEditor.framingGuides')}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1">
                              <button
                                type="button"
                                data-testid="rough-cut-punch-in-toggle"
                                aria-pressed={autoPunchIn.enabled}
                                onClick={() =>
                                  setAutoPunchIn((prev) => ({ ...prev, enabled: !prev.enabled }))
                                }
                                className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                                  autoPunchIn.enabled
                                    ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                                    : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                                }`}
                              >
                                <Focus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{t('studio:roughCutEditor.autoPunchIn')}</span>
                              </button>
                              {autoPunchIn.enabled &&
                                PUNCH_IN_SCALE_OPTIONS.map((pctOpt) => {
                                  const active = autoPunchIn.scalePct === pctOpt;
                                  return (
                                    <button
                                      key={pctOpt}
                                      type="button"
                                      data-testid={`punch-in-scale-${pctOpt}`}
                                      aria-pressed={active}
                                      onClick={() =>
                                        setAutoPunchIn((prev) => ({ ...prev, scalePct: pctOpt }))
                                      }
                                      className={`min-h-[44px] md:min-h-0 md:h-8 px-2.5 text-xs font-mono tabular-nums rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                                        active
                                          ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                                          : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                                      }`}
                                    >
                                      {pctOpt}%
                                    </button>
                                  );
                                })}
                            </div>

                            {autoPunchIn.enabled && (
                              <div
                                role="group"
                                aria-label={t('studio:roughCutEditor.zoomCutCadenceMode')}
                                className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
                              >
                                {ZOOM_CUT_MODES.map((modeOpt) => {
                                  const active =
                                    (autoPunchIn.mode ?? 'alternating_cuts') === modeOpt.id;
                                  return (
                                    <button
                                      key={modeOpt.id}
                                      type="button"
                                      title={modeOpt.description}
                                      data-testid={`zoom-cut-mode-${modeOpt.id}`}
                                      aria-pressed={active}
                                      onClick={() =>
                                        setAutoPunchIn((prev) => ({
                                          ...prev,
                                          mode: modeOpt.id,
                                        }))
                                      }
                                      className={`min-h-[38px] md:min-h-0 md:h-8 px-2.5 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                                        active
                                          ? 'bg-[#38bdf8]/20 border border-[#38bdf8]/50 text-[#7dd3fc] font-semibold'
                                          : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                                      }`}
                                    >
                                      {modeOpt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <button
                              type="button"
                              data-testid="rough-cut-safe-zones-toggle"
                              aria-pressed={safeZoneOverlay}
                              onClick={() => setSafeZoneOverlay((prev) => !prev)}
                              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-10 px-3.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                                safeZoneOverlay
                                  ? 'bg-[#191a1f] text-[#7dd3fc] border-[#38bdf8]/55'
                                  : 'bg-[#0D1418] text-[#94A3B8] border-white/[0.1]'
                              }`}
                            >
                              <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.igSafeZones')}</span>
                            </button>
                          </div>
                        </div>

                        {/* Independent SFX Layering Track (plays & mixes cleanly alongside Music) */}
                        <div
                          data-testid="rough-cut-sfx-layer-panel"
                          className="pt-3 border-t border-white/[0.06] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                              <AudioLines className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.sfxLayerTrack')}</span>
                              <span className="font-mono text-[11px] font-normal text-[#8CA0AB] tabular-nums">
                                ({sfxCues.filter((c) => c.enabled).length}{' '}{t('studio:roughCutEditor.active')}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-testid="rough-cut-sfx-auto-place-btn"
                              onClick={handleAutoPlaceSfxLayer}
                              className="inline-flex items-center gap-1.5 min-h-[36px] md:h-7 px-2.5 rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/12 hover:bg-[#38bdf8]/20 text-[11px] font-semibold text-[#7dd3fc] cursor-pointer whitespace-nowrap"
                            >
                              <Wand2 className="w-3 h-3" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.autoPlaceCutSfx')}</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {SFX_CUE_PRESETS.map((preset) => (
                              <button
                                key={preset.kind}
                                type="button"
                                title={t('studio:auto.clickToDropAtPlayhead', { v1: preset.description })}
                                data-testid={`sfx-add-${preset.kind}`}
                                onClick={() => handleAddSfxCueAtPlayhead(preset.kind)}
                                className="inline-flex items-center gap-1 min-h-[36px] md:h-7 px-2.5 rounded-lg border border-white/[0.1] bg-[#0D1418] hover:border-[#38bdf8]/50 text-[11px] font-medium text-[#E2E8F0] hover:text-white cursor-pointer whitespace-nowrap"
                              >
                                <Plus className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
                                <span>{preset.shortLabel}</span>
                              </button>
                            ))}
                          </div>

                          {sfxCues.length > 0 ? (
                            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                              {sfxCues.map((cue) => (
                                <div
                                  key={cue.id}
                                  data-testid={`sfx-cue-row-${cue.kind}`}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0D1418] px-2.5 py-1.5 text-xs"
                                >
                                  <button
                                    type="button"
                                    onClick={() => playSfxCueAudition(cue.kind, cue.volumeDb)}
                                    className="inline-flex items-center gap-2 min-w-0 text-left text-[#F1F5F6] hover:text-[#7dd3fc] cursor-pointer"
                                  >
                                    <Play className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
                                    <span className="font-mono text-[11px] text-[#7DE3ED] tabular-nums shrink-0">
                                      {formatDetailedTime(cue.timeSec)}
                                    </span>
                                    <span className="truncate font-medium">{cue.label}</span>
                                  </button>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSfxCues((prev) =>
                                          prev.map((c) =>
                                            c.id === cue.id ? { ...c, enabled: !c.enabled } : c
                                          )
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                                        cue.enabled
                                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                                          : 'bg-white/[0.05] text-[#64748B] border border-white/[0.08]'
                                      }`}
                                    >
                                      {cue.enabled ? 'ON' : 'MUTED'}
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={t('studio:auto.remove', { v1: cue.label })}
                                      onClick={() =>
                                        setSfxCues((prev) => prev.filter((c) => c.id !== cue.id))
                                      }
                                      className="p-1 text-[#94A3B8] hover:text-rose-300 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-[#7D939E]">
                              {t('studio:roughCutEditor.addWhooshRiserPopHitOr')}
                            </p>
                          )}
                        </div>
                      </section>

                      {/* Creator DNA Auto-Captions (unified mobile & desktop) */}
                      <section
                        data-testid="rough-cut-captions-panel"
                        className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-3"
                      >
                        <div className="space-y-0.5">
                          <h3 className="text-xs font-semibold text-[#F1F5F6]">
                            {t('studio:roughCutEditor.creatorDnaAutoCaptions')}{editedCaptionCues.length})
                          </h3>
                          <p className="text-xs text-[#8CA0AB]">
                            {t('studio:roughCutEditor.styledFromYourBrandFontAccent')}
                          </p>
                        </div>
                        {renderCaptionsBody()}
                      </section>

                      {/* Music / SFX & Auto-Ducking (unified mobile & desktop) */}
                      <section
                        data-testid="rough-cut-music-panel"
                        className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <h3 className="text-xs font-semibold text-[#F1F5F6]">
                              {t('studio:roughCutEditor.musicAutoDucking')}
                            </h3>
                            <p className="text-xs text-[#8CA0AB] truncate">
                              {musicTrack
                                ? `${musicTrack.title} · Auto-duck ${
                                    musicTrack.duckingEnabled
                                      ? `${musicTrack.duckedVolumeDb} dB`
                                      : 'OFF'
                                  }`
                                : t('studio:auto.addATrackOrSfx')}
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid="rough-cut-music-expand-btn"
                            onClick={() => setMusicPanelExpanded((prev) => !prev)}
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Music2 className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                            <span>
                              {musicPanelExpanded
                                ? t('studio:auto.hidePicker')
                                : musicTrack
                                  ? t('studio:auto.adjustSwap')
                                  : t('studio:auto.addMusicSfx')}
                            </span>
                          </button>
                        </div>
                        {(musicPanelExpanded || Boolean(musicTrack)) && renderMusicBody()}
                      </section>
                    </div>
                  )}

                  {/* TAB 3: EXPORT — 1-Tap MP4 First, Pro Settings & NLE Formats in Collapsible Drawer */}
                  {activeEditorTab === 'export' && shouldShowExportStudio(hasLoadedVideo) && (
                    <section
                      data-testid="rough-cut-export-studio"
                      className="rounded-xl border border-white/[0.08] bg-[#090F13] p-4 sm:p-5 space-y-4"
                    >
                      <div className="space-y-1">
                        <h3 className="text-sm sm:text-base font-semibold text-[#F4F6F8]">
                          {t('studio:roughCutEditor.readyToExport')}
                        </h3>
                        <p
                          data-testid="rough-cut-export-summary"
                          className="text-xs font-mono tabular-nums text-[#7DE3ED]"
                        >
                          {exportDefaultSummary}
                          <span className="hidden sm:inline">{' '}{t('studio:roughCutEditor.n100LocalGpu')}</span>
                        </p>
                      </div>

                      {/* Primary 1-Tap Export MP4 CTA */}
                      <button
                        type="button"
                        data-testid="rough-cut-export-mp4-btn"
                        disabled={gpuButtonDisabled}
                        title={
                          isWebmFallback
                            ? t('studio:auto.aacAudioencoderIsUnavailableOn')
                            : gpuBlockedByBrowser
                              ? exportCapabilities?.reason
                              : t('studio:auto.renderHardwareAcceleratedVideo14')
                        }
                        onClick={() => void handleExportVideo()}
                        className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-xl transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {isExportingVideo ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                        ) : (
                          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {isExportingVideo
                            ? t('studio:auto.renderingVideo')
                            : isWebmFallback
                              ? t('studio:auto.exportWebm')
                              : t('studio:auto.exportMp4')}
                        </span>
                      </button>

                      {/* Live Export Progress Strip */}
                      {isExportingVideo && exportProgress && (
                        <div
                          data-testid="rough-cut-export-progress"
                          className="rounded-lg border border-[#2BB3C0]/40 bg-[#0B161B] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs text-[#E2F7FA] min-w-0">
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin text-[#2BB3C0] shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">{exportProgress.label}</span>
                            </div>

                            <div className="flex items-center gap-2.5">
                              <span className="font-mono text-xs tabular-nums text-[#7DE3ED]">
                                {exportProgress.pct}%
                              </span>
                              <button
                                type="button"
                                data-testid="rough-cut-cancel-export-btn"
                                onClick={handleCancelVideoExport}
                                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs font-medium text-[#FCA5A5] bg-[#1C1013] hover:bg-[#271519] border border-[#EF4444]/40 rounded-md cursor-pointer whitespace-nowrap"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('studio:roughCutEditor.cancel')}</span>
                              </button>
                            </div>
                          </div>

                          <div className="h-1.5 w-full rounded-full bg-[#060A0D] overflow-hidden">
                            <div
                              className="h-full bg-[#38bdf8] transition-[width] duration-150"
                              style={{
                                width: `${Math.max(2, Math.min(100, exportProgress.pct))}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {gpuBlockedByBrowser && exportCapabilities?.reason && (
                        <p
                          data-testid="rough-cut-gpu-unsupported-note"
                          className="text-xs text-[#7dd3fc] bg-[#1B1408] border border-[#38bdf8]/35 rounded-lg px-3 py-2"
                        >
                          {exportCapabilities.reason}
                        </p>
                      )}

                      {exportError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-[#EF4444]/40 bg-[#231013] px-3 py-2 text-xs text-[#FCA5A5]"
                        >
                          {exportError}
                        </div>
                      )}

                      {exportFeedback && (
                        <p role="status" className="text-xs text-[#34D399] font-mono tabular-nums">
                          {exportFeedback}
                        </p>
                      )}

                      {/* Export Ready Receipt */}
                      {exportReceipt && (
                        <div
                          data-testid="rough-cut-export-receipt"
                          className="rounded-lg border border-[#34D399]/40 bg-[#0A1E18] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#6EE7B7]">
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>{t('studio:roughCutEditor.exportReady')}</span>
                              <span aria-hidden="true" className="text-[#34D399]/60">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-[#F1F5F6]">
                                {exportReceipt.containerLabel} · {exportReceipt.width}×
                                {exportReceipt.height} · {formatBytesCompact(exportReceipt.sizeBytes)}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#A7F3D0]">
                              {t('studio:roughCutEditor.audio')}{' '}{exportReceipt.inputLufs.toFixed(1)}{' '}{t('studio:roughCutEditor.lufs')}{' '}
                              {exportReceipt.outputLufs.toFixed(1)}{' '}{t('studio:roughCutEditor.lufs2')}
                              {exportReceipt.peakDbTp.toFixed(1)}{' '}{t('studio:roughCutEditor.dbtp')}
                            </div>
                          </div>

                          <button
                            type="button"
                            data-testid="rough-cut-download-again-btn"
                            onClick={() =>
                              triggerBlobDownload(exportReceipt.url, exportReceipt.fileName)
                            }
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#6EE7B7] rounded-md cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t('studio:roughCutEditor.downloadAgain')}</span>
                          </button>
                        </div>
                      )}

                      {/* Collapsible Pro Settings & NLE Formats Drawer */}
                      <div className="rounded-xl border border-white/[0.08] bg-[#0D1418]/70 overflow-hidden">
                        <button
                          type="button"
                          data-testid="rough-cut-pro-export-toggle"
                          aria-expanded={proExportExpanded}
                          onClick={() => setProExportExpanded((prev) => !prev)}
                          className="w-full min-h-[48px] px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#E2EBEE]">
                              {t('studio:roughCutEditor.proSettingsFormats')}
                            </div>
                            <div className="text-[11px] font-mono text-[#8CA0AB]">
                              {t('studio:roughCutEditor.resolutionFps14LufsFcpxmlSrt')}
                            </div>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-[#94A3B8] shrink-0 transition-transform ${
                              proExportExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>

                        {proExportExpanded && (
                          <div
                            data-testid="rough-cut-pro-export-drawer"
                            className="px-3.5 pb-4 pt-3 border-t border-white/[0.06] space-y-3.5"
                          >
                            {/* Resolution + FPS + -14 LUFS */}
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <div
                                  role="group"
                                  aria-label={t('studio:roughCutEditor.exportResolution')}
                                  className="inline-flex flex-wrap items-center rounded-lg bg-[#090F13] border border-white/[0.08] p-1 max-w-full"
                                >
                                  {(
                                    [
                                      { id: '1080p', label: '1080p' },
                                      { id: '720p', label: '720p (Fast)' },
                                    ] as const
                                  ).map((opt) => {
                                    const active = exportResolution === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        data-testid={`export-resolution-${opt.id}`}
                                        aria-pressed={active}
                                        disabled={isExportingVideo}
                                        onClick={() => setExportResolution(opt.id)}
                                        className={`min-h-[44px] md:min-h-0 md:h-7 px-3 text-xs md:text-[11px] font-mono rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                                          active
                                            ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                                            : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>

                                <div
                                  role="group"
                                  aria-label={t('studio:roughCutEditor.timelineFrameRate')}
                                  className="inline-flex flex-wrap items-center rounded-lg bg-[#090F13] border border-white/[0.08] p-1 max-w-full"
                                >
                                  {SUPPORTED_FPS_OPTIONS.map((fpsOpt) => {
                                    const active = exportFps === fpsOpt;
                                    return (
                                      <button
                                        key={fpsOpt}
                                        type="button"
                                        data-testid={`export-fps-${fpsOpt}`}
                                        aria-pressed={active}
                                        disabled={isExportingVideo}
                                        onClick={() => setExportFps(fpsOpt)}
                                        className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-7 px-2.5 text-xs md:text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                                          active
                                            ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                                            : 'text-[#94A3B8] hover:text-[#F1F5F6]'
                                        }`}
                                      >
                                        {fpsOpt}{' '}{t('studio:roughCutEditor.fps')}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={normalizeTo14Lufs}
                                data-testid="export-lufs-toggle"
                                disabled={isExportingVideo}
                                onClick={() => setNormalizeTo14Lufs((prev) => !prev)}
                                className={`w-full sm:w-auto inline-flex items-center justify-between gap-3 min-h-[44px] md:min-h-0 md:h-9 px-3 rounded-lg border text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                                  normalizeTo14Lufs
                                    ? 'bg-[#10242A] border-[#2BB3C0]/55 text-[#E2F7FA]'
                                    : 'bg-[#090F13] border-white/[0.1] text-[#94A3B8]'
                                }`}
                              >
                                <span className="font-mono tabular-nums truncate">
                                  {t('studio:roughCutEditor.masterTo14Lufs15')}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded shrink-0 ${
                                    normalizeTo14Lufs
                                      ? 'bg-[#2BB3C0] text-[#070B0E]'
                                      : 'bg-[#1E293B] text-[#94A3B8]'
                                  }`}
                                >
                                  {normalizeTo14Lufs ? 'ON' : 'OFF'}
                                </span>
                              </button>
                            </div>

                            {/* Pro NLE Output Buttons */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
                              <button
                                type="button"
                                data-testid="rough-cut-export-fcpxml-btn"
                                disabled={secondaryDisabled}
                                onClick={handleExportFcpxml}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#E2EBEE] bg-[#090F13] hover:bg-[#131D24] border border-white/[0.12] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                <Download
                                  className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('studio:roughCutEditor.exportFcpxml')}</span>
                              </button>

                              <button
                                type="button"
                                data-testid="rough-cut-export-srt-btn"
                                disabled={editedCaptionCues.length === 0}
                                onClick={handleExportSrt}
                                title={
                                  editedCaptionCues.length === 0
                                    ? t('studio:auto.generateOrAlignCaptionsIn')
                                    : t('studio:auto.downloadSubripSrtCaptionsSynced')
                                }
                                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#E2EBEE] bg-[#090F13] hover:bg-[#131D24] border border-white/[0.12] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                <Subtitles
                                  className="w-3.5 h-3.5 text-[#38bdf8] shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('studio:roughCutEditor.exportSrt')}</span>
                              </button>

                              <button
                                type="button"
                                data-testid="rough-cut-export-wav-btn"
                                disabled={
                                  secondaryDisabled ||
                                  !decodedAudioBuffer ||
                                  isExportingWav ||
                                  isExportingVideo
                                }
                                onClick={() => void handleExportMasteredWav()}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#E2EBEE] bg-[#090F13] hover:bg-[#131D24] border border-white/[0.12] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                {isExportingWav ? (
                                  <Loader2
                                    className="w-3.5 h-3.5 animate-spin text-[#2BB3C0] shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <AudioLines
                                    className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{t('studio:roughCutEditor.exportMasteredWav')}</span>
                              </button>

                              <button
                                type="button"
                                data-testid="rough-cut-copy-sheet-btn"
                                disabled={secondaryDisabled}
                                onClick={() => void handleCopyCutSheet()}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#CBD5E1] bg-[#090F13] hover:bg-[#131D24] border border-white/[0.12] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                {copiedCutSheet ? (
                                  <>
                                    <Check
                                      className="w-3.5 h-3.5 text-[#34D399]"
                                      aria-hidden="true"
                                    />
                                    <span>{t('studio:roughCutEditor.copiedCutSheet')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{t('studio:roughCutEditor.copyCutSheet')}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* Mobile Sheet for Silence Tuning Sliders (<768px) */}
      {mobileTuneSheetOpen && (
        <MobileSheet
          open={mobileTuneSheetOpen}
          onClose={() => setMobileTuneSheetOpen(false)}
          overlayId="rough-cut-tune-sheet"
          testId="rough-cut-tune-sheet"
          title={t('studio:roughCutEditor.tuneSilenceBreathPadding')}
          heightMode="auto"
        >
          <div className="p-4 space-y-4">
            {renderTuneSliders()}
            <button
              type="button"
              onClick={() => setMobileTuneSheetOpen(false)}
              className="w-full min-h-[44px] text-xs font-semibold text-[#070B0E] bg-[#38bdf8] rounded-lg cursor-pointer"
            >
              {t('studio:roughCutEditor.done')}
            </button>
          </div>
        </MobileSheet>
      )}
    </div>
  );
};
