import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Flame, Loader2, Repeat, RotateCcw, Scissors } from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  buildClipDownloadFilename,
  buildSeededWaveformBars,
  clampClipRange,
  computeWaveformPeaks,
  detectPeakDropWindow,
  formatAudioSeconds,
  formatSegmentRangeLabel,
  getCachedTrackPeakWindow,
  getTrackPeakStartSec,
  recordLocalClipDownload,
  resolveTrackSegmentHighlight,
  setCachedTrackPeakWindow,
  sliceAudioBufferToWavBlob,
  slideClipRangeWindow,
} from '../utils/audioClipUtils';
import type { GlobalAudioTrackRow } from '../utils/audioLibraryUtils';
import { getSharedAudioContext } from '../utils/mediaCleanupUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SoundScrubberProps {
  track: GlobalAudioTrackRow;
  isActiveTrack: boolean;
  isPlaying: boolean;
  currentTime: number;
  mediaDuration: number;
  isLoopingRange: boolean;
  onSeek: (track: GlobalAudioTrackRow, targetSec: number) => void;
  onJumpToPeakDrop?: (track: GlobalAudioTrackRow, startSec?: number) => void;
  onPlayRange: (track: GlobalAudioTrackRow, startSec: number, endSec: number) => void;
  onUpdateLoopBounds?: (audioId: string, startSec: number, endSec: number) => void;
  onStopLoopRange: () => void;
  onHotspotUpdated?: (
    audioId: string,
    hotspot: { startSec: number; endSec: number; count: number }
  ) => void;
  onPeakWindowResolved?: (
    audioId: string,
    window: { startSec: number; endSec: number },
    durationSec: number
  ) => void;
}

type ScrubberDragMode = 'seek' | 'move-window' | 'resize-start' | 'resize-end' | null;

interface DragSnapshot {
  pointerStartX: number;
  initialInSec: number;
  initialOutSec: number;
  barLeft: number;
  barWidth: number;
}

const WAVEFORM_BAR_COUNT = 44;

export const SoundScrubber: React.FC<SoundScrubberProps> = ({
  track,
  isActiveTrack,
  isPlaying,
  currentTime,
  mediaDuration,
  isLoopingRange,
  onSeek,
  onJumpToPeakDrop,
  onPlayRange,
  onUpdateLoopBounds,
  onStopLoopRange,
  onHotspotUpdated,
  onPeakWindowResolved,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const trackId = track.audio_id;
  const barTrackRef = useRef<HTMLDivElement | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const decodingPromiseRef = useRef<Promise<AudioBuffer | null> | null>(null);
  const pendingBlobUrlsRef = useRef<Set<string>>(new Set());

  const initialCachedPeak = getCachedTrackPeakWindow(trackId);
  const [decodedDuration, setDecodedDuration] = useState<number | null>(
    initialCachedPeak?.durationSec ?? null
  );
  const [waveformBars, setWaveformBars] = useState<number[]>(() =>
    buildSeededWaveformBars(trackId, WAVEFORM_BAR_COUNT)
  );
  const [decodedPeakWindow, setDecodedPeakWindow] = useState<{
    startSec: number;
    endSec: number;
  } | null>(() =>
    initialCachedPeak ? { startSec: initialCachedPeak.startSec, endSec: initialCachedPeak.endSec } : null
  );
  const [localHotspotBump, setLocalHotspotBump] = useState(0);
  const [analyzingWave, setAnalyzingWave] = useState(false);
  const [exportingClip, setExportingClip] = useState(false);
  const [clipError, setClipError] = useState<string | null>(null);
  const [activeDragMode, setActiveDragMode] = useState<ScrubberDragMode>(null);

  const effectiveDuration = useMemo(() => {
    if (isActiveTrack && Number.isFinite(mediaDuration) && mediaDuration > 0.5) {
      return mediaDuration;
    }
    if (decodedDuration && Number.isFinite(decodedDuration) && decodedDuration > 0.5) {
      return decodedDuration;
    }
    if (track.duration_ms && Number.isFinite(track.duration_ms) && track.duration_ms > 500) {
      return track.duration_ms / 1000;
    }
    return 30;
  }, [isActiveTrack, mediaDuration, decodedDuration, track.duration_ms]);

  const highlight = useMemo(
    () =>
      resolveTrackSegmentHighlight({
        audioId: trackId,
        durationSec: effectiveDuration,
        highlightStartMs: track.highlight_start_ms,
        serverHotspot: track.most_downloaded_segment ?? null,
        decodedPeakWindow,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      trackId,
      effectiveDuration,
      track.highlight_start_ms,
      track.most_downloaded_segment,
      decodedPeakWindow,
      localHotspotBump,
    ]
  );

  const [clipRange, setClipRange] = useState<{ startSec: number; endSec: number }>(() =>
    clampClipRange(highlight.startSec, highlight.endSec, effectiveDuration)
  );
  const clipRangeRef = useRef(clipRange);
  clipRangeRef.current = clipRange;
  const userTouchedRangeRef = useRef(false);

  // Sync default trim handles to resolved highlight until user manually drags box/handles
  useEffect(() => {
    if (!userTouchedRangeRef.current) {
      setClipRange(clampClipRange(highlight.startSec, highlight.endSec, effectiveDuration));
    } else {
      setClipRange((prev) => clampClipRange(prev.startSec, prev.endSec, effectiveDuration));
    }
  }, [highlight.startSec, highlight.endSec, effectiveDuration]);

  // Reset per-track decode cache when trackId changes (hydrating any canonical cached peak)
  useEffect(() => {
    decodedBufferRef.current = null;
    decodingPromiseRef.current = null;
    userTouchedRangeRef.current = false;
    const cached = getCachedTrackPeakWindow(trackId);
    setDecodedDuration(cached?.durationSec ?? null);
    setDecodedPeakWindow(cached ? { startSec: cached.startSec, endSec: cached.endSec } : null);
    setClipError(null);
    setWaveformBars(buildSeededWaveformBars(trackId, WAVEFORM_BAR_COUNT));
  }, [trackId]);

  // Revoke any pending clip download blob URLs on unmount to avoid iOS Safari memory buildup
  useEffect(() => {
    const pendingUrls = pendingBlobUrlsRef.current;
    return () => {
      for (const url of pendingUrls) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      pendingUrls.clear();
    };
  }, []);

  const ensureDecodedBuffer = useCallback(async (): Promise<AudioBuffer | null> => {
    if (decodedBufferRef.current) return decodedBufferRef.current;
    if (decodingPromiseRef.current) return decodingPromiseRef.current;

    const sharedCtx = getSharedAudioContext();
    if (!sharedCtx) {
      setClipError('Audio trimming is not supported in this browser.');
      return null;
    }

    const work = (async (): Promise<AudioBuffer | null> => {
      setAnalyzingWave(true);
      setClipError(null);
      try {
        const fetchAudioWithTimeout = async (url: string): Promise<Response> => {
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), 12_000);
          try {
            return await fetch(url, { method: 'GET', signal: controller.signal });
          } finally {
            window.clearTimeout(timeoutId);
          }
        };

        const isAudioPayload = (resp: Response): boolean => {
          if (!resp.ok) return false;
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          return !ct.includes('application/json') && !ct.includes('text/html');
        };

        const streamParams = new URLSearchParams({ full: '1' });
        if (track.title) streamParams.set('title', track.title);
        if (track.artist) streamParams.set('artist', track.artist);
        const primaryUrl = `/api/audio/${encodeURIComponent(trackId)}/stream?${streamParams.toString()}`;

        let res: Response | null = null;
        try {
          const primaryRes = await fetchAudioWithTimeout(primaryUrl);
          if (isAudioPayload(primaryRes)) {
            res = primaryRes;
          }
        } catch {
          // Fall back to unified audio-proxy when primary stream fails or times out
        }

        if (!res) {
          const proxyParams = new URLSearchParams({
            trackId,
            full: '1',
          });
          if (track.title) proxyParams.set('title', track.title);
          if (track.artist) proxyParams.set('artist', track.artist);
          if (track.audio_stream_url && track.audio_stream_url.trim()) {
            proxyParams.set('url', track.audio_stream_url.trim());
          }
          const fallbackProxy = `/api/sounds/audio-proxy?${proxyParams.toString()}`;
          try {
            const proxyRes = await fetchAudioWithTimeout(fallbackProxy);
            if (isAudioPayload(proxyRes)) {
              res = proxyRes;
            }
          } catch {
            // Handled below
          }
        }

        if (!res) {
          throw new Error('Preview audio could not be fetched for trimming.');
        }

        const arrayBuf = await res.arrayBuffer();
        if (!arrayBuf || arrayBuf.byteLength < 64) {
          throw new Error('Audio stream returned empty data.');
        }

        const ctx = getSharedAudioContext();
        if (!ctx) {
          throw new Error('Audio trimming is not supported in this browser.');
        }
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        decodedBufferRef.current = decoded;
        setDecodedDuration(decoded.duration);
        const channel0 = decoded.getChannelData(0);
        setWaveformBars(computeWaveformPeaks(channel0, WAVEFORM_BAR_COUNT));
        const detectedPeak = detectPeakDropWindow(channel0, decoded.sampleRate, decoded.duration, 12);
        setDecodedPeakWindow(detectedPeak);
        setCachedTrackPeakWindow(trackId, {
          startSec: detectedPeak.startSec,
          endSec: detectedPeak.endSec,
          durationSec: decoded.duration,
        });
        onPeakWindowResolved?.(trackId, detectedPeak, decoded.duration);
        return decoded;
      } catch (err) {
        setClipError(
          err instanceof Error
            ? err.message
            : 'Could not decode this track for clipping — try Download .m4a.'
        );
        return null;
      } finally {
        setAnalyzingWave(false);
        decodingPromiseRef.current = null;
      }
    })();

    decodingPromiseRef.current = work;
    return work;
  }, [trackId, track.audio_stream_url, track.title, track.artist, onPeakWindowResolved]);

  // Lazily decode real waveform + peak drop when user plays/opens the scrubber
  useEffect(() => {
    if (!isActiveTrack || decodedBufferRef.current) return;
    const timer = window.setTimeout(() => {
      void ensureDecodedBuffer();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isActiveTrack, ensureDecodedBuffer]);

  const dragModeRef = useRef<ScrubberDragMode>(null);
  const dragSnapshotRef = useRef<DragSnapshot | null>(null);

  const clientXToSeconds = useCallback(
    (clientX: number, barLeft?: number, barWidth?: number): number => {
      let left = barLeft;
      let width = barWidth;
      if (left === undefined || width === undefined || width <= 0) {
        const el = barTrackRef.current;
        if (!el) return 0;
        const rect = el.getBoundingClientRect();
        left = rect.left;
        width = rect.width;
      }
      if (width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - left) / width));
      return Math.round(ratio * effectiveDuration * 10) / 10;
    },
    [effectiveDuration]
  );

  const applyPointerPosition = useCallback(
    (clientX: number, mode: Exclude<ScrubberDragMode, null>) => {
      const snapshot = dragSnapshotRef.current;

      if (mode === 'seek') {
        const sec = clientXToSeconds(clientX, snapshot?.barLeft, snapshot?.barWidth);
        onSeek(track, sec);
        return;
      }

      userTouchedRangeRef.current = true;

      if (mode === 'move-window') {
        if (!snapshot || snapshot.barWidth <= 0) return;
        const deltaSec = ((clientX - snapshot.pointerStartX) / snapshot.barWidth) * effectiveDuration;
        const slid = slideClipRangeWindow(
          snapshot.initialInSec,
          snapshot.initialOutSec,
          deltaSec,
          effectiveDuration
        );
        setClipRange(slid);
        if (isLoopingRange && isActiveTrack) {
          onUpdateLoopBounds?.(trackId, slid.startSec, slid.endSec);
        }
        return;
      }

      const sec = clientXToSeconds(clientX, snapshot?.barLeft, snapshot?.barWidth);
      setClipRange((prev) => {
        const next =
          mode === 'resize-start'
            ? clampClipRange(
                Math.min(sec, Math.max(0, prev.endSec - 2)),
                prev.endSec,
                effectiveDuration,
                2
              )
            : clampClipRange(
                prev.startSec,
                Math.max(sec, Math.min(effectiveDuration, prev.startSec + 2)),
                effectiveDuration,
                2
              );
        if (isLoopingRange && isActiveTrack) {
          onUpdateLoopBounds?.(trackId, next.startSec, next.endSec);
        }
        return next;
      });
    },
    [
      clientXToSeconds,
      effectiveDuration,
      isActiveTrack,
      isLoopingRange,
      onSeek,
      onUpdateLoopBounds,
      track,
      trackId,
    ]
  );

  const handleZonePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    mode: Exclude<ScrubberDragMode, null>
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const barEl = barTrackRef.current;
    const rect = barEl?.getBoundingClientRect();
    dragModeRef.current = mode;
    setActiveDragMode(mode);
    dragSnapshotRef.current = {
      pointerStartX: e.clientX,
      initialInSec: clipRangeRef.current.startSec,
      initialOutSec: clipRangeRef.current.endSec,
      barLeft: rect?.left ?? 0,
      barWidth: rect?.width ?? 0,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer capture restrictions
    }

    // For move-window, wait for actual pointer movement so a tap never nudges the box or seeks playhead
    if (mode !== 'move-window') {
      applyPointerPosition(e.clientX, mode);
    }
  };

  const handleZonePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    e.stopPropagation();
    e.preventDefault();
    applyPointerPosition(e.clientX, mode);
  };

  const handleZonePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragModeRef.current) return;
    e.stopPropagation();
    dragModeRef.current = null;
    dragSnapshotRef.current = null;
    setActiveDragMode(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore release race
    }
  };

  const handleSnapToHighlight = () => {
    userTouchedRangeRef.current = true;
    const snapped = clampClipRange(highlight.startSec, highlight.endSec, effectiveDuration, 2);
    setClipRange(snapped);
    if (onJumpToPeakDrop) {
      const safePeakSec = getTrackPeakStartSec(
        {
          ...track,
          peakStartSec: snapped.startSec > 0 ? snapped.startSec : undefined,
        },
        effectiveDuration
      );
      onJumpToPeakDrop(track, safePeakSec);
      return;
    }
    onPlayRange(track, snapped.startSec, snapped.endSec);
  };

  const handleTogglePreviewClip = () => {
    if (isActiveTrack && isPlaying && isLoopingRange) {
      onStopLoopRange();
      return;
    }
    onPlayRange(track, clipRange.startSec, clipRange.endSec);
  };

  const handleDownloadClip = async () => {
    if (exportingClip) return;
    // Unlock AudioContext synchronously inside the click/tap gesture for mobile browsers
    const sharedCtx = getSharedAudioContext();
    if (sharedCtx && sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => undefined);
    }
    setExportingClip(true);
    setClipError(null);
    try {
      const decoded = await ensureDecodedBuffer();
      if (!decoded) return;
      const safeRange = clampClipRange(clipRange.startSec, clipRange.endSec, decoded.duration, 1);
      const wavBlob = sliceAudioBufferToWavBlob(decoded, safeRange.startSec, safeRange.endSec);
      const filename = buildClipDownloadFilename(track.title, safeRange.startSec, safeRange.endSec);

      const blobUrl = URL.createObjectURL(wavBlob);
      pendingBlobUrlsRef.current.add(blobUrl);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      window.setTimeout(() => {
        try {
          link.remove();
        } catch {
          // ignore if already detached
        }
      }, 1_000);
      window.setTimeout(() => {
        URL.revokeObjectURL(blobUrl);
        pendingBlobUrlsRef.current.delete(blobUrl);
      }, 5_000);

      recordLocalClipDownload(trackId, safeRange.startSec, safeRange.endSec);
      setLocalHotspotBump((v) => v + 1);

      // Fire-and-forget community hotspot stat update
      void aiFetch('/api/sounds/clip-stat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioId: trackId,
          startSec: safeRange.startSec,
          endSec: safeRange.endSec,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              most_downloaded_segment?: { startSec: number; endSec: number; count: number } | null;
            } | null
          ) => {
            if (data?.most_downloaded_segment) {
              onHotspotUpdated?.(trackId, data.most_downloaded_segment);
            }
          }
        )
        .catch(() => undefined);
    } finally {
      setExportingClip(false);
    }
  };

  const playheadPct = useMemo(() => {
    if (!isActiveTrack || effectiveDuration <= 0) return 0;
    return Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100));
  }, [isActiveTrack, currentTime, effectiveDuration]);

  const highlightLeftPct = (highlight.startSec / effectiveDuration) * 100;
  const highlightWidthPct = Math.max(
    4,
    ((highlight.endSec - highlight.startSec) / effectiveDuration) * 100
  );

  const clipLeftPct = (clipRange.startSec / effectiveDuration) * 100;
  const clipRightPct = (clipRange.endSec / effectiveDuration) * 100;
  const clipWidthPct = Math.max(0, clipRightPct - clipLeftPct);
  const clipMidPct = (clipLeftPct + clipRightPct) / 2;
  const clipLabel = formatSegmentRangeLabel(clipRange.startSec, clipRange.endSec);
  const isMovingWindow = activeDragMode === 'move-window';

  return (
    <div
      data-testid={`sound-scrubber-${trackId}`}
      className="rounded-lg border border-white/[0.08] bg-[#0B0D10] px-4 py-2.5 sm:px-4 sm:py-3 space-y-2.5"
    >
      {/* Top Scrubber Telemetry Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#D4D4D8]">
          <span className={isActiveTrack && isPlaying ? 'text-sky-400 font-semibold' : ''}>
            {formatAudioSeconds(isActiveTrack ? currentTime : 0)}
          </span>
          <span className="text-[#52525B]">/</span>
          <span className="text-[#A1A1AA]">{formatAudioSeconds(effectiveDuration)}</span>
          {analyzingWave && (
            <span className="inline-flex items-center gap-1 text-[10px] text-[#71717A]">
              <Loader2 className="w-2.5 h-2.5 animate-spin text-sky-400" />
              <span>{t('explore:soundScrubber.analyzing')}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid={`sound-scrubber-peak-btn-${trackId}`}
          onClick={handleSnapToHighlight}
          title={t('explore:soundScrubber.jumpStraightToPeakDropAnd')}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-500/35 bg-sky-500/12 hover:bg-sky-500/20 text-[10px] font-mono tabular-nums text-sky-300 cursor-pointer transition-colors"
        >
          <Flame className="w-3 h-3 shrink-0 text-sky-400" />
          <span className="truncate">{highlight.label}</span>
        </button>
      </div>

      {/* Interactive Waveform (Zone 3: Seek outside yellow box) + Draggable Clip Window (Zone 1) + Edge Handles (Zone 2) */}
      <div
        ref={barTrackRef}
        role="slider"
        aria-label={t('explore:auto.audioScrubberFor', { v1: track.title })}
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(isActiveTrack ? currentTime : 0)}
        tabIndex={0}
        onPointerDown={(e) => handleZonePointerDown(e, 'seek')}
        onPointerMove={handleZonePointerMove}
        onPointerUp={handleZonePointerUp}
        onPointerCancel={handleZonePointerUp}
        className="relative h-14 w-full rounded-md bg-[#111419] border border-white/[0.06] overflow-visible select-none touch-none cursor-pointer px-1 flex items-center"
      >
        {/* Peak / Most Downloaded Highlight Band */}
        <div
          aria-hidden="true"
          style={{
            left: `${highlightLeftPct}%`,
            width: `${highlightWidthPct}%`,
          }}
          className="pointer-events-none absolute inset-y-0 rounded-sm bg-sky-500/[0.09] border-x border-sky-500/25"
        />

        {/* Waveform Energy Bars */}
        <div className="relative z-10 flex items-center justify-between gap-[2px] w-full h-10 pointer-events-none">
          {waveformBars.map((heightRatio, idx) => {
            const barPct = ((idx + 0.5) / waveformBars.length) * 100;
            const inClip = barPct >= clipLeftPct && barPct <= clipRightPct;
            const passedPlayhead = isActiveTrack && barPct <= playheadPct;
            return (
              <span
                key={idx}
                style={{ height: `${Math.max(16, Math.round(heightRatio * 100))}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  passedPlayhead
                    ? 'bg-sky-400'
                    : inClip
                      ? 'bg-sky-300/80'
                      : 'bg-white/[0.22]'
                }`}
              />
            );
          })}
        </div>

        {/* Zone 1: Directly Draggable Yellow/Amber Clip Window (slides [inSec, outSec] WITHOUT moving white playhead) */}
        <div
          role="group"
          aria-label={t('explore:auto.dragToMoveClipWindow', { v1: clipLabel })}
          data-testid={`sound-clip-window-${trackId}`}
          style={{
            left: `clamp(0%, calc(${clipMidPct}% - max(${clipWidthPct / 2}%, 18px)), calc(100% - 36px))`,
            width: `max(${clipWidthPct}%, 36px)`,
          }}
          onPointerDown={(e) => handleZonePointerDown(e, 'move-window')}
          onPointerMove={handleZonePointerMove}
          onPointerUp={handleZonePointerUp}
          onPointerCancel={handleZonePointerUp}
          className={`absolute inset-y-0.5 z-20 min-w-[36px] rounded-sm border-y transition-shadow select-none touch-none flex items-center justify-center ${
            isMovingWindow
              ? 'cursor-grabbing bg-[#7c3aed]/[0.28] border-[#7c3aed]'
              : 'cursor-grab bg-[#7c3aed]/[0.18] hover:bg-[#7c3aed]/[0.24] border-[#7c3aed]/60'
          }`}
        >
          {/* Subtle top center grip ticks so users immediately see the amber box slides */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 flex items-center gap-[2px] opacity-70"
          >
            <span className="w-[1.5px] h-1.5 rounded-full bg-sky-200/90" />
            <span className="w-[1.5px] h-1.5 rounded-full bg-sky-200/90" />
            <span className="w-[1.5px] h-1.5 rounded-full bg-sky-200/90" />
          </span>

          {/* Zone 2A: Outer-left IN Handle (zero inward overlap with center drag zone) */}
          <div
            role="button"
            aria-label={t('explore:auto.clipStart', { v1: formatAudioSeconds(clipRange.startSec) })}
            data-testid={`sound-clip-in-${trackId}`}
            onPointerDown={(e) => handleZonePointerDown(e, 'resize-start')}
            onPointerMove={handleZonePointerMove}
            onPointerUp={handleZonePointerUp}
            onPointerCancel={handleZonePointerUp}
            className="absolute inset-y-0 -left-3.5 z-30 w-3.5 flex items-center justify-end pr-0.5 cursor-ew-resize select-none touch-none group"
          >
            <span
              className={`w-1.5 h-9 rounded-full bg-[#38bdf8] border border-[#0B0D10] shadow-sm transition-transform ${
                activeDragMode === 'resize-start' ? 'scale-115 bg-sky-300' : 'group-hover:scale-110'
              }`}
            />
          </div>

          {/* Zone 2B: Outer-right OUT Handle (zero inward overlap with center drag zone) */}
          <div
            role="button"
            aria-label={t('explore:auto.clipEnd', { v1: formatAudioSeconds(clipRange.endSec) })}
            data-testid={`sound-clip-out-${trackId}`}
            onPointerDown={(e) => handleZonePointerDown(e, 'resize-end')}
            onPointerMove={handleZonePointerMove}
            onPointerUp={handleZonePointerUp}
            onPointerCancel={handleZonePointerUp}
            className="absolute inset-y-0 -right-3.5 z-30 w-3.5 flex items-center justify-start pl-0.5 cursor-ew-resize select-none touch-none group"
          >
            <span
              className={`w-1.5 h-9 rounded-full bg-[#38bdf8] border border-[#0B0D10] shadow-sm transition-transform ${
                activeDragMode === 'resize-end' ? 'scale-115 bg-sky-300' : 'group-hover:scale-110'
              }`}
            />
          </div>
        </div>

        {/* White Playhead Needle (visual only — never blocks pointer events on the amber box or handles) */}
        {isActiveTrack && (
          <div
            aria-hidden="true"
            data-testid={`sound-playhead-${trackId}`}
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-[25] w-[2px] -translate-x-1/2 bg-[#ffffff]"
          />
        )}
      </div>

      {/* Bottom Clip Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleTogglePreviewClip}
          className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
            isActiveTrack && isPlaying && isLoopingRange
              ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
              : 'border-white/[0.1] bg-[#111419] text-[#D4D4D8] hover:border-sky-500/40 hover:text-[#F8FAFC]'
          }`}
        >
          <Repeat className="w-3 h-3 shrink-0" />
          <span>
            {isActiveTrack && isPlaying && isLoopingRange ? t('explore:auto.loopingClip') : t('explore:auto.previewClip')}
          </span>
        </button>

        <button
          type="button"
          disabled={exportingClip}
          data-testid={`sound-download-clip-btn-${trackId}`}
          onClick={() => void handleDownloadClip()}
          className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-md bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-[11px] font-semibold font-mono tabular-nums cursor-pointer disabled:opacity-60 transition-colors"
        >
          {exportingClip ? (
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
          ) : (
            <Scissors className="w-3 h-3 shrink-0" />
          )}
          <span>{exportingClip ? t('explore:auto.exportingWav') : t('explore:auto.downloadClip', { v1: clipLabel })}</span>
          {!exportingClip && <Download className="w-3 h-3 shrink-0" />}
        </button>
      </div>

      {clipError && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-red-300/90 leading-snug">
          <span>{clipError}</span>
          <button
            type="button"
            data-testid={`sound-scrubber-retry-btn-${trackId}`}
            disabled={analyzingWave || exportingClip}
            onClick={() => {
              decodedBufferRef.current = null;
              decodingPromiseRef.current = null;
              setClipError(null);
              void ensureDecodedBuffer();
            }}
            className="inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 text-[10px] font-medium cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>{t('explore:soundScrubber.retry')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
