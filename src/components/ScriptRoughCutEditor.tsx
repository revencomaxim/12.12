import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { ScriptBlueprint } from '../types/script';
import { aiFetch } from '../utils/aiClientUtils';
import { MobileSheet } from './layout/MobileSheet';
import {
  DEFAULT_SILENCE_OPTIONS,
  analyzeLocalVideoSilence,
  computeEditedTimelineStats,
  detectSilenceAndSegmentsFromSamples,
  findSkipCutPlaybackAction,
  mergeAiAlignmentIntoSegments,
  mergeSilenceRecalcPreservingManualOverrides,
  mixAudioBufferToMono,
  type RoughCutSegment,
  type SilenceAnalysisResult,
  type SilenceDetectionOptions,
} from '../services/videoEditor/audioSilenceAnalyzer';
import { extractCompactMonoWavForAi } from '../services/videoEditor/monoAudioExtractor';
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

export interface ScriptRoughCutEditorProps {
  script: ScriptBlueprint;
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

export const ScriptRoughCutEditor: React.FC<ScriptRoughCutEditorProps> = ({ script }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voicePolishRef = useRef<VoicePolishController | null>(null);
  const waveformSvgRef = useRef<SVGSVGElement | null>(null);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodedAudioBuffer, setDecodedAudioBuffer] = useState<AudioBuffer | null>(null);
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
  const [previewCutsEnabled, setPreviewCutsEnabled] = useState(true);
  const [voicePreset, setVoicePreset] = useState<VoicePolishPreset>('clean_voice');

  // AI Script Alignment state
  const [isAligningAi, setIsAligningAi] = useState(false);
  const [aiStepLabel, setAiStepLabel] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [missingBeats, setMissingBeats] = useState<number[]>([]);

  // Export & Mobile Drawer state
  const [exportFps, setExportFps] = useState<SupportedFcpxmlFps>(30);
  const [copiedCutSheet, setCopiedCutSheet] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [mobileTuneSheetOpen, setMobileTuneSheetOpen] = useState(false);

  const scriptBeats = useMemo(
    () =>
      (script.timeline || []).map((b, idx) => ({
        index: idx + 1,
        label: (b.section || `Beat ${idx + 1}`).trim(),
        spokenText: (b.spokenScript || b.voiceover || '').trim(),
      })),
    [script.timeline]
  );

  // Clean up object URL whenever file changes or component unmounts
  useEffect(() => {
    return () => {
      if (videoObjectUrl) {
        URL.revokeObjectURL(videoObjectUrl);
      }
    };
  }, [videoObjectUrl]);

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
    // Intentionally attach once per loaded video object URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoObjectUrl]);

  // Sync live Voice Polish preset changes
  useEffect(() => {
    voicePolishRef.current?.setPreset(voicePreset);
  }, [voicePreset]);

  // Recalculate silence cuts dynamically whenever sensitivity sliders move (preserving manual & AI cuts)
  useEffect(() => {
    if (!decodedAudioBuffer) return;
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
  }, [
    decodedAudioBuffer,
    silenceOptions.silenceThresholdDb,
    silenceOptions.minSilenceSec,
    silenceOptions.paddingMs,
  ]);

  // Keep latest refs for smooth 60fps requestAnimationFrame skip-cut playback without restarting RAF loop
  const segmentsRef = useRef<RoughCutSegment[]>(segments);
  segmentsRef.current = segments;
  const previewCutsRef = useRef<boolean>(previewCutsEnabled);
  previewCutsRef.current = previewCutsEnabled;

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoObjectUrl) return;

    let rafId = 0;
    const tick = () => {
      const t = videoEl.currentTime;
      setCurrentTimeSec(t);
      if (!videoEl.paused && !videoEl.ended) {
        const decision = findSkipCutPlaybackAction(
          segmentsRef.current,
          t,
          previewCutsRef.current
        );
        if (decision.action === 'jump' && typeof decision.targetTimeSec === 'number') {
          videoEl.currentTime = decision.targetTimeSec;
          setCurrentTimeSec(decision.targetTimeSec);
        } else if (decision.action === 'end') {
          videoEl.pause();
          if (typeof decision.targetTimeSec === 'number') {
            videoEl.currentTime = decision.targetTimeSec;
            setCurrentTimeSec(decision.targetTimeSec);
          }
          setIsPlaying(false);
        }
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPlay = () => {
      setIsPlaying(true);
      void voicePolishRef.current?.resumeOnPlay();
      // If playhead is currently inside a cut region while Preview Cuts is ON, jump to next kept start right away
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
      rafId = window.requestAnimationFrame(tick);
    };

    const onPause = () => {
      setIsPlaying(false);
      if (rafId) window.cancelAnimationFrame(rafId);
    };

    const onEnded = () => {
      setIsPlaying(false);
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
  }, [videoObjectUrl]);

  const timelineStats = useMemo(() => computeEditedTimelineStats(segments), [segments]);

  const handleSelectLocalVideoFile = useCallback(
    async (file: File) => {
      setDecodeError(null);
      setAiError(null);
      setAiSummary(null);
      setMissingBeats([]);
      setExportFeedback(null);

      const isSupportedExt = /\.(mp4|mov|webm|m4v|quicktime)$/i.test(file.name);
      const isSupportedMime = !file.type || file.type.startsWith('video/');
      if (!isSupportedExt && !isSupportedMime) {
        setDecodeError('Please choose a .mp4, .mov, or .webm video file.');
        return;
      }

      if (videoObjectUrl) {
        URL.revokeObjectURL(videoObjectUrl);
      }
      const nextUrl = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoObjectUrl(nextUrl);
      setCurrentTimeSec(0);
      setIsPlaying(false);
      setIsDecodingAudio(true);

      try {
        const analysis = await analyzeLocalVideoSilence(file, silenceOptions);
        setDecodedAudioBuffer(analysis.audioBuffer);
        setDurationSec(analysis.durationSec);
        setWaveformPeaks(analysis.waveformPeaks);
        setLatestSilenceAnalysis(analysis);
        setSegments(analysis.segments);
      } catch (err) {
        setDecodedAudioBuffer(null);
        setSegments([]);
        setWaveformPeaks([]);
        setDecodeError(
          err instanceof Error
            ? err.message
            : 'Unable to analyze local video audio track.'
        );
      } finally {
        setIsDecodingAudio(false);
      }
    },
    [silenceOptions, videoObjectUrl]
  );

  const handleClearVideo = () => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (videoObjectUrl) {
      URL.revokeObjectURL(videoObjectUrl);
    }
    setVideoFile(null);
    setVideoObjectUrl(null);
    setDecodedAudioBuffer(null);
    setDurationSec(0);
    setWaveformPeaks([]);
    setSegments([]);
    setLatestSilenceAnalysis(null);
    setDecodeError(null);
    setAiError(null);
    setAiSummary(null);
    setMissingBeats([]);
    setCurrentTimeSec(0);
    setIsPlaying(false);
  };

  const handleSeekAndPlay = (timeSec: number, autoPlay = false) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const clamped = Math.max(0, Math.min(durationSec || videoEl.duration || 0, timeSec));
    videoEl.currentTime = clamped;
    setCurrentTimeSec(clamped);
    if (autoPlay && videoEl.paused) {
      void videoEl.play().catch(() => {});
    }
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
        `Matching spoken takes to ${scriptBeats.length || 'your'} script beats...`
      );

      const silenceHints = (latestSilenceAnalysis?.silenceRanges || []).slice(0, 60);

      const response = await aiFetch('/api/scripts/rough-cut-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: extracted.wavBase64,
          mimeType: extracted.mimeType,
          durationSec: extracted.durationSec,
          scriptTitle: script.title || 'Untitled Script',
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

  const handleWaveformClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const svg = waveformSvgRef.current;
    if (!svg || durationSec <= 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const clickedSec = ratio * durationSec;
    handleSeekAndPlay(clickedSec, false);
  };

  const handleExportFcpxml = () => {
    if (!videoFile || segments.length === 0) return;
    const xml = generateFcpxmlV110({
      fileName: videoFile.name,
      durationSec,
      fps: exportFps,
      keptSegments: segments,
      scriptTitle: script.title || 'YouTuMax Rough Cut',
      beats: scriptBeats.map((b) => ({ index: b.index, label: b.label })),
    });
    downloadFcpxml(xml, `${script.title || 'rough-cut'}-${exportFps}fps`);
    setExportFeedback(`Downloaded .fcpxml (${exportFps} fps) with Beat markers.`);
    window.setTimeout(() => setExportFeedback(null), 3200);
  };

  const handleCopyCutSheet = async () => {
    if (!videoFile || segments.length === 0) return;
    const txt = formatCutSheetText({
      scriptTitle: script.title || 'Untitled Script',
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
            Silence Sensitivity
          </label>
          <span className="font-mono tabular-nums text-[#2BB3C0]">
            {silenceOptions.silenceThresholdDb} dB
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
          className="w-full accent-[#F28C28] cursor-pointer h-8 md:h-5"
        />
        <div className="flex justify-between text-[10px] font-mono text-[#64748B]">
          <span>-50 dB (Quiet)</span>
          <span>-20 dB (Aggressive)</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="rc-min-pause" className="text-[#CBD5E1] font-medium">
            Min Dead-Air Pause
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
          className="w-full accent-[#F28C28] cursor-pointer h-8 md:h-5"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="rc-breath-padding" className="text-[#CBD5E1] font-medium">
            Breath &amp; Consonant Padding
          </label>
          <span className="font-mono tabular-nums text-[#2BB3C0]">
            {silenceOptions.paddingMs} ms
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

  const playheadPct =
    durationSec > 0 ? Math.max(0, Math.min(100, (currentTimeSec / durationSec) * 100)) : 0;

  return (
    <div
      data-testid="rough-cut-studio"
      className="space-y-4 min-w-0 max-w-full pb-6 md:pb-2"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"
        aria-label="Choose raw local video file"
        data-testid="rough-cut-file-input"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleSelectLocalVideoFile(file);
          }
          e.target.value = '';
        }}
      />

      {/* Empty / Dropzone State */}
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
            const file = e.dataTransfer?.files?.[0];
            if (file) {
              void handleSelectLocalVideoFile(file);
            }
          }}
          className={`rounded-xl border-2 border-dashed p-5 sm:p-10 text-center transition-colors ${
            isDragOver
              ? 'border-[#F28C28] bg-[#16120B]'
              : 'border-white/[0.14] bg-[#090F13] hover:border-[#2BB3C0]/55'
          }`}
        >
          <div className="mx-auto max-w-lg space-y-3.5 sm:space-y-4">
            <div className="mx-auto w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#0D1418] border border-white/[0.1] flex items-center justify-center">
              <Scissors className="w-5 h-5 text-[#F28C28]" aria-hidden="true" />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] font-mono text-[#7DE3ED]">
                <span>Rough Cut &amp; Voice Studio</span>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[240px] sm:max-w-[260px]">
                  Matched to: &ldquo;{script.title || 'Active Script'}&rdquo;
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{scriptBeats.length} beats</span>
              </div>

              <h3 className="text-lg sm:text-xl font-semibold text-[#F4F6F8] tracking-tight">
                Drop or pick your raw talking-head take
              </h3>
              <p className="text-xs sm:text-sm text-[#8CA0AB] leading-relaxed">
                Processed 100% locally in your browser — your raw video never uploads. Auto-cuts
                dead air, matches takes to your script beats, previews Studio Voice Polish live, and
                exports an <span className="font-mono text-[#F1F5F6]">.FCPXML</span> timeline.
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

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                data-testid="rough-cut-pick-video-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg transition-colors cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Tap or Drop Raw Video (.MP4, .MOV, .WEBM)</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4 min-w-0">
          {/* Top Summary & Actions Strip */}
          <div className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                <Film className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                <span className="font-medium text-[#F1F5F6] truncate max-w-[200px] sm:max-w-[300px]">
                  {videoFile.name}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] tabular-nums text-[#7DE3ED]">
                  100% Local
                </span>
              </div>
              <div
                data-testid="rough-cut-savings-pill"
                className="text-xs sm:text-[13px] font-mono tabular-nums text-[#F4F6F8]"
              >
                {formatTimeMMSS(timelineStats.originalSec)} &rarr;{' '}
                <span className="text-[#34D399] font-semibold">
                  {formatTimeMMSS(timelineStats.editedSec)}
                </span>{' '}
                <span className="text-[#8CA0AB]">
                  · Cut {formatTimeMMSS(timelineStats.savedSec)} ({timelineStats.savedPct}% tighter
                  · {timelineStats.cutCount} cuts)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="rough-cut-replace-video-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.1] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Swap Video</span>
              </button>
              <button
                type="button"
                aria-label="Unload local video"
                onClick={handleClearVideo}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 text-[#94A3B8] hover:text-[#FCA5A5] bg-[#0D1418] border border-white/[0.1] rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {decodeError && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#231013] px-3.5 py-2.5 text-xs text-[#FCA5A5]"
            >
              {decodeError}
            </div>
          )}

          {/* Video Preview Stage + Live Voice Polish */}
          <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3 sm:p-4 space-y-3">
            <div className="relative flex justify-center bg-[#040709] rounded-lg border border-white/[0.06] overflow-hidden">
              <video
                ref={videoRef}
                src={videoObjectUrl}
                playsInline
                preload="metadata"
                onClick={handleTogglePlayPause}
                className="max-h-[340px] sm:max-h-[400px] w-auto max-w-full object-contain cursor-pointer"
              />
            </div>

            {/* Playback + Skip-Cut Toggle + Voice Polish Preset Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="rough-cut-play-btn"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Pause rough cut preview' : 'Play rough cut preview'}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-4 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>

                <span className="font-mono text-xs tabular-nums text-[#CBD5E1] px-1">
                  {formatDetailedTime(currentTimeSec)} / {formatDetailedTime(durationSec)}
                </span>

                <button
                  type="button"
                  data-testid="rough-cut-preview-mode-toggle"
                  aria-pressed={previewCutsEnabled}
                  onClick={() => setPreviewCutsEnabled((prev) => !prev)}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    previewCutsEnabled
                      ? 'bg-[#10242A] text-[#7DE3ED] border-[#2BB3C0]/55'
                      : 'bg-[#0D1418] text-[#94A3B8] border-white/[0.1]'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Preview Cuts: {previewCutsEnabled ? 'ON' : 'Raw'}</span>
                </button>
              </div>

              {/* 3-Preset WebAudio Voice Polish Selector */}
              <div
                role="group"
                aria-label="Studio voice polish presets"
                className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0D1418] border border-white/[0.08] p-1"
              >
                <span className="inline-flex items-center gap-1 px-2 text-[11px] font-mono text-[#7D939E]">
                  <Volume2 className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                  <span className="hidden sm:inline">Voice:</span>
                </span>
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
                      className={`min-h-[44px] md:min-h-0 md:h-7 px-2.5 text-xs md:text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                          : 'text-[#94A3B8] hover:text-[#F1F5F6] font-medium'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Interactive Waveform Timeline + Auto-Cut Controls */}
          <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5 min-w-0">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#F28C28]">
                  Waveform &amp; Smart Cuts
                </h4>
                <p className="text-xs text-[#8CA0AB]">
                  Teal = kept speech · Red = cut dead air · Amber = cut retake/filler
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="rough-cut-ai-align-btn"
                  disabled={!decodedAudioBuffer || isDecodingAudio || isAligningAi}
                  onClick={() => void handleRunAiScriptAlign()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isAligningAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {isAligningAi
                      ? aiStepLabel || 'Aligning to Script...'
                      : '✦ AI Script-Align & Remove Retakes'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileTuneSheetOpen(true)}
                  className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span>Tune Silences</span>
                </button>
              </div>
            </div>

            {isDecodingAudio ? (
              <div className="h-24 rounded-lg bg-[#0D1418] border border-white/[0.06] flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
                <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                <span>Analyzing local waveform &amp; silence pauses...</span>
              </div>
            ) : (
              <>
                {/* SVG Waveform with color-coded cut zones & playhead */}
                <div className="relative rounded-lg bg-[#060A0D] border border-white/[0.08] p-2 overflow-hidden">
                  <svg
                    ref={waveformSvgRef}
                    data-testid="rough-cut-waveform-svg"
                    viewBox="0 0 1000 100"
                    preserveAspectRatio="none"
                    onClick={handleWaveformClick}
                    className="w-full h-24 sm:h-28 cursor-pointer select-none block"
                    role="img"
                    aria-label="Audio waveform with cut zones and playhead"
                  >
                    {/* Background segment bands */}
                    {durationSec > 0 &&
                      segments.map((seg) => {
                        const x = (seg.startSec / durationSec) * 1000;
                        const w = Math.max(1.5, ((seg.endSec - seg.startSec) / durationSec) * 1000);
                        let fill = 'rgba(43, 179, 192, 0.12)';
                        if (!seg.enabled) {
                          fill =
                            seg.kind === 'retake' || seg.kind === 'filler'
                              ? 'rgba(245, 158, 11, 0.24)'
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

                    {/* Peak bars colored by segment state */}
                    {waveformPeaks.map((peak, idx) => {
                      const barWidth = 1000 / Math.max(1, waveformPeaks.length);
                      const barSec =
                        durationSec > 0
                          ? ((idx + 0.5) / waveformPeaks.length) * durationSec
                          : 0;
                      const seg = segments.find(
                        (s) => barSec >= s.startSec && barSec <= s.endSec
                      );
                      const h = Math.max(6, peak * 84);
                      const y = (100 - h) / 2;
                      let color = '#2BB3C0';
                      if (seg && !seg.enabled) {
                        color =
                          seg.kind === 'retake' || seg.kind === 'filler'
                            ? '#D97706'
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

                  {/* Vertical Playhead */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#EF4444]"
                    style={{ left: `${playheadPct}%` }}
                  />
                </div>

                {/* Clickable Segment Strip for Direct Timeline Toggling */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleBulkToggle('cut_silences')}
                    className="min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs md:text-[11px] font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.1] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Cut All Silences
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkToggle('cut_retakes')}
                    className="min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs md:text-[11px] font-medium text-[#FDE68A] bg-[#1A1308] hover:bg-[#23190B] border border-[#F28C28]/40 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Cut All Retakes
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkToggle('restore_all')}
                    className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 text-xs md:text-[11px] font-medium text-[#94A3B8] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Restore All</span>
                  </button>
                </div>

                {/* Desktop Inline Tuning Sliders */}
                <div className="hidden md:grid grid-cols-3 gap-4 pt-2 border-t border-white/[0.06]">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <label htmlFor="rc-desk-db" className="text-[#94A3B8]">
                        Silence Sensitivity
                      </label>
                      <span className="font-mono tabular-nums text-[#2BB3C0]">
                        {silenceOptions.silenceThresholdDb} dB
                      </span>
                    </div>
                    <input
                      id="rc-desk-db"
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
                      className="w-full accent-[#F28C28] cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <label htmlFor="rc-desk-pause" className="text-[#94A3B8]">
                        Min Dead-Air Pause
                      </label>
                      <span className="font-mono tabular-nums text-[#2BB3C0]">
                        {silenceOptions.minSilenceSec.toFixed(2)}s
                      </span>
                    </div>
                    <input
                      id="rc-desk-pause"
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
                      className="w-full accent-[#F28C28] cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <label htmlFor="rc-desk-pad" className="text-[#94A3B8]">
                        Breath Padding
                      </label>
                      <span className="font-mono tabular-nums text-[#2BB3C0]">
                        {silenceOptions.paddingMs} ms
                      </span>
                    </div>
                    <input
                      id="rc-desk-pad"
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
                      className="w-full accent-[#2BB3C0] cursor-pointer"
                    />
                  </div>
                </div>
              </>
            )}

            {aiSummary && (
              <div
                data-testid="rough-cut-ai-summary"
                className="rounded-lg border border-[#2BB3C0]/35 bg-[#0C1D22] px-3.5 py-2.5 text-xs text-[#D7E2E7] flex items-start gap-2"
              >
                <Wand2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{aiSummary}</span>
              </div>
            )}

            {aiError && (
              <div
                role="alert"
                className="rounded-lg border border-[#F59E0B]/40 bg-[#1B1408] px-3.5 py-2.5 text-xs text-[#FDE68A]"
              >
                {aiError}
              </div>
            )}

            {missingBeats.length > 0 && (
              <div
                data-testid="rough-cut-missing-beats"
                className="rounded-lg border border-[#F28C28]/40 bg-[#161109] px-3.5 py-2.5 text-xs text-[#FDE68A] flex items-start gap-2"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-[#F28C28] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Missing in recording:{' '}
                  {missingBeats
                    .map((idx) => {
                      const b = scriptBeats.find((sb) => sb.index === idx);
                      return b ? `Beat ${String(idx).padStart(2, '0')} (${b.label})` : `Beat ${idx}`;
                    })
                    .join(', ')}
                </span>
              </div>
            )}
          </section>

          {/* Interactive Beat-Aligned Transcript (Descript-Style) */}
          <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">
                  Beat-Aligned Timeline Segments ({segments.length})
                </h4>
                <p className="text-xs text-[#8CA0AB]">
                  Tap any block to toggle keep vs cut, or jump playhead directly to that take.
                </p>
              </div>
            </div>

            {segments.length === 0 ? (
              <p className="text-xs text-[#7D939E] py-4 text-center">
                No segments analyzed yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {segments.map((seg) => {
                  const matchedBeat = seg.matchedBeatIndex
                    ? scriptBeats.find((b) => b.index === seg.matchedBeatIndex)
                    : undefined;
                  const isActivePlayhead =
                    currentTimeSec >= seg.startSec && currentTimeSec < seg.endSec;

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
                            {formatDetailedTime(seg.startSec)} – {formatDetailedTime(seg.endSec)}
                          </span>
                          <span
                            className={`font-semibold ${
                              !seg.enabled
                                ? seg.kind === 'retake' || seg.kind === 'filler'
                                  ? 'text-[#F59E0B]'
                                  : 'text-[#FCA5A5]'
                                : 'text-[#34D399]'
                            }`}
                          >
                            {kindLabel} · {seg.enabled ? 'KEPT' : 'CUT'}
                          </span>
                        </div>

                        {matchedBeat && (
                          <div className="text-[11px] font-medium text-[#7DE3ED]">
                            Beat {String(matchedBeat.index).padStart(2, '0')} · {matchedBeat.label}
                          </div>
                        )}

                        <p
                          className={`text-xs leading-relaxed ${
                            seg.enabled ? 'text-[#F1F5F6]' : 'text-[#64748B] line-through'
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
                          {seg.enabled ? 'Cut Segment' : 'Restore Segment'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Jump playhead to ${formatDetailedTime(seg.startSec)}`}
                          onClick={() => handleSeekAndPlay(seg.startSec, true)}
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
          </section>

          {/* Export Bar */}
          <section className="rounded-xl border border-white/[0.08] bg-[#090F13] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#F1F5F6]">
                  Export Timeline
                </span>
                <span aria-hidden="true" className="text-[#475569]">
                  ·
                </span>
                <span className="text-[11px] font-mono text-[#7D939E]">
                  MP4 Export (Coming Next · Sprint 3)
                </span>
              </div>
              {exportFeedback && (
                <p role="status" className="text-xs text-[#34D399]">
                  {exportFeedback}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <label htmlFor="rc-fps-select" className="sr-only">
                Timeline frame rate
              </label>
              <select
                id="rc-fps-select"
                aria-label="Timeline frame rate"
                value={exportFps}
                onChange={(e) => setExportFps(Number(e.target.value) as SupportedFcpxmlFps)}
                className="min-h-[44px] md:min-h-0 md:h-9 px-2.5 text-base md:text-xs font-mono text-[#F1F5F6] bg-[#0D1418] border border-white/[0.12] rounded-lg focus:outline-none focus:border-[#2BB3C0] cursor-pointer"
              >
                <option value={24}>24 fps</option>
                <option value={25}>25 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>

              <button
                type="button"
                data-testid="rough-cut-copy-sheet-btn"
                onClick={() => void handleCopyCutSheet()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-3 text-xs font-medium text-[#CBD5E1] bg-[#0D1418] hover:bg-[#131D24] border border-white/[0.12] rounded-lg cursor-pointer whitespace-nowrap"
              >
                {copiedCutSheet ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                    <span>Copied Cut Sheet</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Cut Sheet (.TXT)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="rough-cut-export-fcpxml-btn"
                disabled={timelineStats.keptRanges.length === 0}
                onClick={handleExportFcpxml}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-9 px-4 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Export .FCPXML (DaVinci / Premiere)</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Mobile Sheet for Silence Tuning Sliders (<768px) */}
      <MobileSheet
        open={mobileTuneSheetOpen}
        onClose={() => setMobileTuneSheetOpen(false)}
        overlayId="rough-cut-tune-sheet"
        testId="rough-cut-tune-sheet"
        title="Tune Silence & Breath Padding"
        heightMode="auto"
      >
        <div className="p-4 space-y-4">
          {renderTuneSliders()}
          <button
            type="button"
            onClick={() => setMobileTuneSheetOpen(false)}
            className="w-full min-h-[44px] text-xs font-semibold text-[#070B0E] bg-[#F28C28] rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>
      </MobileSheet>
    </div>
  );
};
