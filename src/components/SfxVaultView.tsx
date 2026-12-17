import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Loader2,
  Package,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  Waves,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  SFX_CATEGORIES,
  type SfxBootstrapStatus,
  type SfxCategoryId,
  type SfxLibraryRow,
} from '../types/sfxLibrary';
import {
  computeSeekTimeSec,
  formatAuthoritativeSfxDuration,
  isValidAudioDuration,
  SfxTimelineSessionController,
  type SfxTimelineState,
} from '../utils/sfxTimelineUtils';
import { AdminSfxImporterModal } from './AdminSfxImporterModal';
import { subscribeEcosystemEvent, updateLiveWorkspaceState } from '../utils/ecosystemBus';

export interface SfxVaultViewProps {
  onBackToSoundsLibrary?: () => void;
}

function resolveSafeDirectAudioUrl(item: SfxLibraryRow): string | null {
  const candidate = String(item.audioUrl || item.audio_url || item.public_url || '').trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    return parsed.toString();
  } catch {
    return null;
  }
}

function describeMediaError(audio: HTMLAudioElement | null, fallback = 'Audio stream unavailable'): string {
  const code = audio?.error?.code;
  switch (code) {
    case 1:
      return 'Playback aborted';
    case 2:
      return 'Network error loading audio';
    case 3:
      return 'Audio decode error';
    case 4:
      return 'Audio source not supported or blocked';
    default:
      return fallback;
  }
}

export const SfxVaultView: React.FC<SfxVaultViewProps> = ({ onBackToSoundsLibrary }) => {
  const [items, setItems] = useState<SfxLibraryRow[]>([]);
  const [totalActive, setTotalActive] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [selectedCategory, setSelectedCategory] = useState<'all' | SfxCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Auto-bootstrap & storage readiness state from GET /api/sfx
  const [bootstrapStatus, setBootstrapStatus] = useState<SfxBootstrapStatus | null>(null);
  const [storageReady, setStorageReady] = useState(true);
  const [missingConfigKeys, setMissingConfigKeys] = useState<string[]>([]);
  const wasBootstrappingRef = useRef(false);

  // Admin capability check (strictly verified by backend /api/admin/sfx/presets)
  const [isAdmin, setIsAdmin] = useState(false);
  const [importerOpen, setImporterOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Single-instance shared HTMLAudioElement + session Blob cache + authoritative 60fps RAF timeline controller
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const blobCacheRef = useRef<Map<string, string>>(new Map());
  const endedResetTimerRef = useRef<number | null>(null);
  const pendingSeekRatioRef = useRef<number | null>(null);
  const timelineControllerRef = useRef<SfxTimelineSessionController | null>(null);
  const [timelineState, setTimelineState] = useState<SfxTimelineState>({
    sessionId: 0,
    activeTrackId: null,
    status: 'idle',
    progress: 0,
    effectiveDurationSec: null,
    hasAuthoritativeDuration: false,
  });
  const [measuredDurations, setMeasuredDurations] = useState<Record<string, number>>({});
  const [playbackErrors, setPlaybackErrors] = useState<Record<string, string>>({});

  if (!timelineControllerRef.current) {
    timelineControllerRef.current = new SfxTimelineSessionController({
      onStateChange: (next) => {
        setTimelineState(next);
      },
    });
  }

  const activeTrackId = timelineState.activeTrackId;
  const playingId = timelineState.status === 'playing' ? activeTrackId : null;
  const loadingAudioId = timelineState.status === 'loading' ? activeTrackId : null;
  const pausedId = timelineState.status === 'paused' ? activeTrackId : null;
  const endedId = timelineState.status === 'ended' ? activeTrackId : null;
  const playProgress = timelineState.progress * 100;

  useEffect(() => {
    updateLiveWorkspaceState({ activeSfxCategory: selectedCategory });
  }, [selectedCategory]);

  const fetchCatalog = useCallback(
    async (opts?: { category?: 'all' | SfxCategoryId; q?: string; silent?: boolean }) => {
      const cat = opts?.category ?? selectedCategory;
      const q = opts?.q ?? searchQuery;
      const silent = Boolean(opts?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const params = new URLSearchParams();
        if (cat !== 'all') params.set('category', cat);
        if (q.trim()) params.set('q', q.trim());
        params.set('limit', '120');

        const resp = await aiFetch(`/api/sfx?${params.toString()}`, { method: 'GET' });
        if (!resp.ok) {
          if (!silent) {
            const data = await resp.json().catch(() => ({}));
            setError(data.error || 'Could not load SFX Vault.');
          }
          return;
        }
        const data = await resp.json();
        setItems(Array.isArray(data.items) ? data.items : []);
        setCategoryCounts(data.categoryCounts || {});
        setTotalActive(Number(data.totalActive ?? data.total ?? 0));
        setStorageReady(data.storageReady !== false);
        setMissingConfigKeys(
          Array.isArray(data.missingConfigKeys)
            ? data.missingConfigKeys.map((k: unknown) => String(k))
            : []
        );
        const nextBootstrap: SfxBootstrapStatus | null =
          data.bootstrapStatus && (data.bootstrapStatus.active || data.bootstrapStatus.status === 'failed')
            ? data.bootstrapStatus
            : null;
        setBootstrapStatus(nextBootstrap);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Failed to load SFX Vault.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [selectedCategory, searchQuery]
  );

  // Check admin privilege silently against backend
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const resp = await aiFetch('/api/admin/sfx/presets', { method: 'GET' });
        if (active && resp.ok) {
          setIsAdmin(true);
        }
      } catch {
        // Non-admin or unauthenticated: leave hidden
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    return subscribeEcosystemEvent('sfx:updated', () => {
      void fetchCatalog({ silent: true });
    });
  }, [fetchCatalog]);

  // Live 3-second polling while admin auto-bootstrap or batch import is running
  const isBootstrapping = Boolean(isAdmin && bootstrapStatus?.active);
  const [retryingBootstrap, setRetryingBootstrap] = useState(false);

  const handleRetryBootstrap = useCallback(async () => {
    setRetryingBootstrap(true);
    setError(null);
    try {
      const resp = await aiFetch('/api/admin/sfx/import-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeStarter: true }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setError(data.error || 'Could not restart SFX Vault import.');
        return;
      }
      await fetchCatalog({ silent: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restart SFX Vault import.');
    } finally {
      setRetryingBootstrap(false);
    }
  }, [fetchCatalog]);

  useEffect(() => {
    if (isBootstrapping) {
      wasBootstrappingRef.current = true;
      const timer = window.setInterval(() => {
        void fetchCatalog({ silent: true });
      }, 3000);
      return () => {
        window.clearInterval(timer);
      };
    }

    if (wasBootstrappingRef.current) {
      wasBootstrappingRef.current = false;
      void fetchCatalog({ silent: true });
    }
    return undefined;
  }, [isBootstrapping, fetchCatalog]);

  const clearEndedResetTimer = useCallback(() => {
    if (endedResetTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(endedResetTimerRef.current);
      endedResetTimerRef.current = null;
    }
  }, []);

  const detachAudioHandlers = useCallback((audio: HTMLAudioElement | null) => {
    if (!audio) return;
    audio.onloadedmetadata = null;
    audio.ondurationchange = null;
    audio.onplay = null;
    audio.onplaying = null;
    audio.onpause = null;
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
  }, []);

  const getSharedAudioElement = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      // Do NOT set crossOrigin="anonymous" so direct R2 URLs play even when bucket CORS is unconfigured
      const audio = new Audio();
      audio.preload = 'auto';
      audio.volume = 1;
      audio.muted = false;
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const stopActivePlayback = useCallback(() => {
    clearEndedResetTimer();
    pendingSeekRatioRef.current = null;
    timelineControllerRef.current?.reset();
    if (audioRef.current) {
      detachAudioHandlers(audioRef.current);
      audioRef.current.pause();
      try {
        audioRef.current.currentTime = 0;
      } catch {
        // ignore if metadata not loaded yet
      }
    }
  }, [clearEndedResetTimer, detachAudioHandlers]);

  // Clean up shared audio element, RAF loop, AudioContext, and ALL cached blob: URLs on unmount
  useEffect(() => {
    const cacheMap = blobCacheRef.current;
    return () => {
      clearEndedResetTimer();
      timelineControllerRef.current?.reset();
      if (audioRef.current) {
        detachAudioHandlers(audioRef.current);
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
        audioRef.current = null;
      }
      for (const blobUrl of cacheMap.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore revocation errors
        }
      }
      cacheMap.clear();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
    };
  }, [clearEndedResetTimer, detachAudioHandlers]);

  const recordMeasuredDuration = useCallback(
    (
      itemId: string,
      seq: number,
      durationSec: number,
      opts?: { source?: 'media' | 'decoded'; currentTimeSec?: number; ended?: boolean }
    ) => {
      if (!isValidAudioDuration(durationSec)) return;
      const controller = timelineControllerRef.current;
      if (!controller) return;
      const updated = controller.recordDuration(seq, durationSec, opts);
      if (!updated) return;
      const authoritative = controller.getMeasuredDurationSec(itemId);
      if (isValidAudioDuration(authoritative)) {
        setMeasuredDurations((prev) =>
          prev[itemId] !== undefined && Math.abs(prev[itemId] - authoritative) < 0.005
            ? prev
            : { ...prev, [itemId]: authoritative }
        );
      }
    },
    []
  );

  const decodeBlobDurationInBackground = useCallback(
    async (blob: Blob, itemId: string, seq: number) => {
      if (typeof window === 'undefined') return;
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return;
      try {
        const arrBuf = await blob.arrayBuffer();
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtxCtor();
        }
        const decoded = await audioCtxRef.current.decodeAudioData(arrBuf.slice(0));
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        if (isValidAudioDuration(decoded.duration)) {
          const audio = audioRef.current;
          recordMeasuredDuration(itemId, seq, decoded.duration, {
            source: 'decoded',
            currentTimeSec: audio ? audio.currentTime : 0,
            ended: audio ? audio.ended : false,
          });
        }
      } catch {
        // Non-fatal: HTMLAudioElement loadedmetadata/durationchange still provides real duration
      }
    },
    [recordMeasuredDuration]
  );

  const startActiveRafLoop = useCallback((audio: HTMLAudioElement, seq: number) => {
    const controller = timelineControllerRef.current;
    if (!controller) return;
    controller.startLoop(seq, () => ({
      currentTimeSec: audio.currentTime,
      mediaDurationSec: audio.duration,
      paused: audio.paused,
      ended: audio.ended,
    }));
  }, []);

  const playFromSrc = useCallback(
    (
      audio: HTMLAudioElement,
      src: string,
      item: SfxLibraryRow,
      seq: number,
      onFail: (reason: string) => void
    ) => {
      const controller = timelineControllerRef.current;
      if (!controller || controller.getState().sessionId !== seq) return;

      let failed = false;
      const handleFailure = (reason: string) => {
        if (failed || timelineControllerRef.current?.getState().sessionId !== seq) return;
        failed = true;
        controller.cancelLoop();
        onFail(reason);
      };

      const syncDurationAndPendingSeek = () => {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        if (isValidAudioDuration(audio.duration)) {
          recordMeasuredDuration(item.id, seq, audio.duration, {
            source: 'media',
            currentTimeSec: audio.currentTime,
            ended: audio.ended,
          });
        }
        if (pendingSeekRatioRef.current !== null) {
          const effective = controller.getState().effectiveDurationSec;
          const targetSec = computeSeekTimeSec(pendingSeekRatioRef.current, effective);
          if (targetSec !== null && audio.readyState >= 1) {
            pendingSeekRatioRef.current = null;
            try {
              audio.currentTime = targetSec;
              controller.seekToRatio(targetSec / effective!);
            } catch {
              // ignore if browser rejects early seek
            }
          }
        }
      };

      clearEndedResetTimer();
      detachAudioHandlers(audio);

      audio.onloadedmetadata = syncDurationAndPendingSeek;
      audio.ondurationchange = syncDurationAndPendingSeek;
      audio.onplay = () => {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        clearEndedResetTimer();
        syncDurationAndPendingSeek();
        startActiveRafLoop(audio, seq);
      };
      audio.onplaying = () => {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        clearEndedResetTimer();
        syncDurationAndPendingSeek();
        startActiveRafLoop(audio, seq);
      };
      audio.onpause = () => {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        if (audio.ended) return;
        controller.pause(seq, audio.currentTime);
      };
      audio.onended = () => {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        const finalDuration = isValidAudioDuration(audio.duration)
          ? audio.duration
          : isValidAudioDuration(audio.currentTime)
            ? audio.currentTime
            : undefined;
        if (finalDuration !== undefined) {
          recordMeasuredDuration(item.id, seq, finalDuration, {
            source: 'media',
            currentTimeSec: finalDuration,
            ended: true,
          });
        }
        controller.end(seq, finalDuration);
        clearEndedResetTimer();
        endedResetTimerRef.current = window.setTimeout(() => {
          if (timelineControllerRef.current?.getState().sessionId === seq) {
            timelineControllerRef.current.reset();
          }
          endedResetTimerRef.current = null;
        }, 220);
      };
      audio.onerror = () => {
        handleFailure(describeMediaError(audio));
      };

      audio.volume = 1;
      audio.muted = false;
      audio.src = src;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore before metadata
      }

      void audio
        .play()
        .then(() => {
          if (timelineControllerRef.current?.getState().sessionId !== seq) return;
          syncDurationAndPendingSeek();
          if (!audio.paused && !audio.ended) {
            startActiveRafLoop(audio, seq);
          }
        })
        .catch((err: unknown) => {
          if (timelineControllerRef.current?.getState().sessionId !== seq) return;
          // AbortError happens when the user rapidly switches tracks; ignore if superseded
          if (err instanceof DOMException && err.name === 'AbortError') return;
          const msg = err instanceof Error ? err.message : String(err || 'Browser blocked playback');
          handleFailure(msg);
        });
    },
    [clearEndedResetTimer, detachAudioHandlers, recordMeasuredDuration, startActiveRafLoop]
  );

  const playViaAuthenticatedPreview = useCallback(
    async (item: SfxLibraryRow, seq: number, priorReason?: string) => {
      const controller = timelineControllerRef.current;
      if (!controller || controller.getState().sessionId !== seq) return;

      try {
        const resp = await aiFetch(`/api/sfx/${encodeURIComponent(item.id)}/preview`, {
          method: 'GET',
        });
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;

        if (!resp.ok) {
          let detail = `HTTP ${resp.status}`;
          try {
            const errJson = await resp.json();
            if (errJson?.error) detail = String(errJson.error);
          } catch {
            // non-JSON response
          }
          throw new Error(detail);
        }

        const blob = await resp.blob();
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        if (!blob || blob.size === 0) {
          throw new Error('Empty audio preview stream');
        }

        // Measure exact sample-accurate AudioBuffer duration in background (handles VBR MP3s)
        void decodeBlobDurationInBackground(blob, item.id, seq);

        const existingCached = blobCacheRef.current.get(item.id);
        if (existingCached) {
          try {
            URL.revokeObjectURL(existingCached);
          } catch {
            // ignore
          }
        }
        const blobUrl = URL.createObjectURL(blob);
        blobCacheRef.current.set(item.id, blobUrl);

        const audio = getSharedAudioElement();
        playFromSrc(audio, blobUrl, item, seq, (blobErr) => {
          timelineControllerRef.current?.reset();
          setPlaybackErrors((prev) => ({
            ...prev,
            [item.id]: `Playback failed: ${blobErr}`,
          }));
        });
      } catch (err) {
        if (timelineControllerRef.current?.getState().sessionId !== seq) return;
        const reason = err instanceof Error ? err.message : priorReason || 'Preview stream unavailable';
        timelineControllerRef.current?.reset();
        setPlaybackErrors((prev) => ({
          ...prev,
          [item.id]: `Playback failed: ${reason}`,
        }));
      }
    },
    [decodeBlobDurationInBackground, getSharedAudioElement, playFromSrc]
  );

  const startNewTrackPlayback = useCallback(
    (item: SfxLibraryRow, initialSeekRatio?: number) => {
      clearEndedResetTimer();
      const controller = timelineControllerRef.current;
      if (!controller) return;

      if (audioRef.current) {
        detachAudioHandlers(audioRef.current);
        audioRef.current.pause();
        try {
          audioRef.current.currentTime = 0;
        } catch {
          // ignore before metadata
        }
      }

      pendingSeekRatioRef.current =
        typeof initialSeekRatio === 'number' && Number.isFinite(initialSeekRatio)
          ? Math.min(1, Math.max(0, initialSeekRatio))
          : null;

      const seq = controller.beginTrack(item.id, item.duration_ms, 'loading');
      setPlaybackErrors((prev) => {
        if (!(item.id in prev)) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });

      const audio = getSharedAudioElement();

      // 1. Instant playback from session Blob cache if already fetched
      const cachedBlobUrl = blobCacheRef.current.get(item.id);
      if (cachedBlobUrl) {
        playFromSrc(audio, cachedBlobUrl, item, seq, (errReason) => {
          blobCacheRef.current.delete(item.id);
          try {
            URL.revokeObjectURL(cachedBlobUrl);
          } catch {
            // ignore
          }
          void playViaAuthenticatedPreview(item, seq, errReason);
        });
        return;
      }

      // 2. Direct playback of normalized HTTPS R2 URL, with automatic authenticated /preview fallback
      const directUrl = resolveSafeDirectAudioUrl(item);
      if (directUrl) {
        playFromSrc(audio, directUrl, item, seq, (directErr) => {
          void playViaAuthenticatedPreview(item, seq, directErr);
        });
        return;
      }

      // 3. No valid direct URL -> go straight to authenticated /preview stream
      void playViaAuthenticatedPreview(item, seq);
    },
    [clearEndedResetTimer, detachAudioHandlers, getSharedAudioElement, playFromSrc, playViaAuthenticatedPreview]
  );

  const handleTogglePlay = (item: SfxLibraryRow) => {
    const controller = timelineControllerRef.current;
    const state = controller?.getState();
    const audio = audioRef.current;

    // Clicking while loading cancels cleanly
    if (state && state.activeTrackId === item.id && state.status === 'loading') {
      stopActivePlayback();
      return;
    }

    // Clicking Pause on currently playing sound pauses in place
    if (state && state.activeTrackId === item.id && state.status === 'playing' && audio) {
      audio.pause();
      controller?.pause(state.sessionId, audio.currentTime);
      return;
    }

    // Clicking Play on currently paused sound resumes smoothly from paused timestamp
    if (
      state &&
      state.activeTrackId === item.id &&
      state.status === 'paused' &&
      audio &&
      audio.getAttribute('src')
    ) {
      clearEndedResetTimer();
      const seq = state.sessionId;
      void audio
        .play()
        .then(() => {
          if (timelineControllerRef.current?.getState().sessionId !== seq) return;
          if (!audio.paused && !audio.ended) {
            startActiveRafLoop(audio, seq);
          }
        })
        .catch(() => {
          startNewTrackPlayback(item);
        });
      return;
    }

    // Switching tracks or replaying after end starts cleanly from 0%
    startNewTrackPlayback(item);
  };

  const handleTimelineSeek = (
    item: SfxLibraryRow,
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const controller = timelineControllerRef.current;
    const state = controller?.getState();
    const audio = audioRef.current;

    if (
      controller &&
      state &&
      state.activeTrackId === item.id &&
      (state.status === 'playing' || state.status === 'paused') &&
      audio &&
      audio.readyState >= 1
    ) {
      const seek = controller.seekToRatio(ratio);
      if (seek) {
        try {
          audio.currentTime = seek.targetSec;
        } catch {
          // ignore unseekable edge case
        }
      }
      return;
    }

    // Clicking timeline on an inactive/ended card starts it cleanly at the clicked ratio
    startNewTrackPlayback(item, ratio);
  };

  const handleDownload = async (item: SfxLibraryRow) => {
    try {
      const resp = await aiFetch(`/api/sfx/${encodeURIComponent(item.id)}/download`, {
        method: 'GET',
      });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      const ext = (item.file_format || item.file_ext || 'wav').replace(/[^a-z0-9]/gi, '') || 'wav';
      a.download = `${item.slug || item.title || 'sfx'}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
    } catch {
      // ignore download cancellation
    }
  };

  const handleDeleteAdminItem = async (id: string) => {
    setDeletingId(id);
    try {
      const resp = await aiFetch(`/api/admin/sfx/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        if (activeTrackId === id) {
          stopActivePlayback();
        }
        timelineControllerRef.current?.forgetTrack(id);
        setMeasuredDurations((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        const cached = blobCacheRef.current.get(id);
        if (cached) {
          blobCacheRef.current.delete(id);
          try {
            URL.revokeObjectURL(cached);
          } catch {
            // ignore
          }
        }
        await fetchCatalog();
      }
    } finally {
      setDeletingId(null);
    }
  };

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of SFX_CATEGORIES) map.set(c.id, c.label);
    return map;
  }, []);

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {onBackToSoundsLibrary && (
            <button
              type="button"
              onClick={onBackToSoundsLibrary}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-white/[0.08] bg-[#111419] hover:border-[#F59E0B]/40 text-xs font-medium text-[#D4D4D8] hover:text-[#F8FAFC] cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Sounds Library</span>
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold text-[#F8FAFC] tracking-tight">SFX Vault</h1>
              <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-[#94A3B8]">
                {totalActive} sounds
              </span>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Royalty-free CC0 &amp; original editor sound effects hosted on global Cloudflare R2 edge storage
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchCatalog()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-white/[0.08] bg-[#111419] hover:border-[#F59E0B]/40 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {/* Desktop Admin-Only Pack Importer Button */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setImporterOpen(true)}
              className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#F59E0B] hover:bg-amber-400 text-[#0B0D10] text-xs font-semibold cursor-pointer shadow-[0_0_24px_rgba(245,158,11,0.2)] transition-colors"
            >
              <Package className="w-3.5 h-3.5" />
              <span>Fill Vault / Import Packs</span>
            </button>
          )}
        </div>
      </div>

      {/* Admin-only Storage Readiness Diagnostic Banner (env var NAMES only, never secret values) */}
      {isAdmin && !storageReady && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold text-amber-200">
              SFX Vault auto-fill paused — storage environment configuration is incomplete
            </p>
            <p className="text-xs text-[#CBD5E1]">
              Configure the following environment variable{missingConfigKeys.length === 1 ? '' : 's'} on the server to enable automatic R2 audio syncing:
            </p>
            {missingConfigKeys.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {missingConfigKeys.map((keyName) => (
                  <code
                    key={keyName}
                    className="px-2 py-0.5 rounded bg-[#0B0D10]/90 border border-amber-500/30 text-[11px] font-mono text-amber-300"
                  >
                    {keyName}
                  </code>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin-Only Live Auto-Fill / Failure Diagnostic Banner (regular users never see import progress or errors) */}
      {isAdmin && bootstrapStatus && (bootstrapStatus.active || bootstrapStatus.status === 'failed') && (() => {
        const isFailed = !bootstrapStatus.active && bootstrapStatus.status === 'failed';
        const uploadedCount = bootstrapStatus.uploadedCount ?? 0;
        const skippedCount = bootstrapStatus.skippedCount ?? 0;
        const failedCount = bootstrapStatus.failedCount ?? 0;
        const processedFiles = bootstrapStatus.processedFiles ?? 0;
        const totalFiles = bootstrapStatus.totalFiles ?? 0;
        const readySoundsCount = Math.max(totalActive, uploadedCount);
        const displayError = bootstrapStatus.lastError || bootstrapStatus.error || null;

        let pct: number | null = null;
        if (isFailed) {
          pct = 100;
        } else if (bootstrapStatus.batch && bootstrapStatus.batch.totalPacks > 0) {
          const base = (bootstrapStatus.batch.currentPackIndex - 1) / bootstrapStatus.batch.totalPacks;
          const inner =
            totalFiles > 0
              ? Math.min(1, processedFiles / totalFiles) / bootstrapStatus.batch.totalPacks
              : 0.08;
          pct = Math.min(99, Math.max(4, Math.round((base + inner) * 100)));
        } else if (totalFiles > 0) {
          pct = Math.min(99, Math.max(4, Math.round((processedFiles / totalFiles) * 100)));
        }

        return (
          <div
            role="status"
            aria-live="polite"
            className={`hidden md:block p-4 rounded-xl bg-[#111419]/95 border space-y-2.5 ${
              isFailed
                ? 'border-rose-500/40 shadow-[0_0_28px_rgba(244,63,94,0.1)]'
                : 'border-[#F59E0B]/35 shadow-[0_0_28px_rgba(245,158,11,0.08)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {isFailed ? (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <Loader2 className="w-4 h-4 text-[#F59E0B] animate-spin shrink-0" />
                )}
                <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                  {isFailed
                    ? `SFX Vault auto-fill stopped${
                        bootstrapStatus.batch
                          ? ` on Pack ${bootstrapStatus.batch.currentPackIndex}/${bootstrapStatus.batch.totalPacks} (${bootstrapStatus.batch.currentPackLabel})`
                          : ''
                      } · ${failedCount} failed`
                    : bootstrapStatus.batch
                      ? `Auto-filling SFX Vault · Pack ${bootstrapStatus.batch.currentPackIndex}/${bootstrapStatus.batch.totalPacks} (${bootstrapStatus.batch.currentPackLabel}) · ${readySoundsCount} sounds ready...`
                      : `Auto-filling SFX Vault · ${bootstrapStatus.label || 'Importing pack'} · ${readySoundsCount} sounds ready...`}
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-[11px] font-mono text-[#94A3B8] shrink-0">
                <span className="text-emerald-400">{uploadedCount} uploaded</span>
                {skippedCount > 0 && (
                  <span className="text-amber-300">{skippedCount} skipped</span>
                )}
                {failedCount > 0 && (
                  <span className="text-rose-400 font-semibold">{failedCount} failed</span>
                )}
                <button
                  type="button"
                  onClick={() => setImporterOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-[#F59E0B]/15 border border-white/[0.08] hover:border-[#F59E0B]/40 text-[11px] font-sans font-medium text-[#E2E8F0] hover:text-[#F59E0B] cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>View Details</span>
                </button>
                {isFailed && (
                  <button
                    type="button"
                    disabled={retryingBootstrap}
                    onClick={() => void handleRetryBootstrap()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F59E0B] hover:bg-amber-400 disabled:opacity-50 text-[11px] font-sans font-semibold text-[#0B0D10] cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${retryingBootstrap ? 'animate-spin' : ''}`} />
                    <span>Retry Failed Packs</span>
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full transition-all duration-500 ${
                  isFailed ? 'bg-rose-500' : 'bg-[#F59E0B]'
                } ${pct === null ? 'animate-pulse w-2/5' : ''}`}
                style={pct !== null ? { width: `${pct}%` } : undefined}
              />
            </div>

            {displayError && (failedCount > 0 || isFailed) && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] font-mono text-rose-300 break-words">
                {displayError}
              </div>
            )}

            {!isFailed && bootstrapStatus.currentFile && (
              <p className="text-[11px] font-mono text-[#94A3B8] truncate">
                {bootstrapStatus.currentFile}
              </p>
            )}
          </div>
        );
      })()}

      {/* Search + Category Filter Strip */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search whoosh, impact, click, shutter, riser..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#111419]/90 border border-white/[0.08] focus:border-[#F59E0B]/50 focus:outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#F59E0B]'
                : 'bg-[#111419]/80 border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            All ({totalActive})
          </button>
          {SFX_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat.id] || 0;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#F59E0B]'
                    : 'bg-[#111419]/80 border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Catalog Grid */}
      {loading && items.length === 0 ? (
        <div className="py-20 flex items-center justify-center gap-2.5 text-sm text-[#94A3B8]">
          <Loader2 className="w-5 h-5 animate-spin text-[#F59E0B]" />
          <span>Loading SFX Vault...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 px-6 rounded-2xl bg-[#111419]/80 border border-white/[0.08] text-center space-y-3">
          {isAdmin && bootstrapStatus?.active ? (
            <>
              <Loader2 className="w-9 h-9 text-[#F59E0B] animate-spin mx-auto" />
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                Populating your SFX Vault right now...
              </h3>
              <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
                The 24 Starter Sounds and verified CC0 packs are uploading to edge storage in the background. New sounds will stream into this grid automatically within seconds.
              </p>
            </>
          ) : (
            <>
              <Waves className="w-10 h-10 text-[#F59E0B]/60 mx-auto" />
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                {searchQuery.trim() || selectedCategory !== 'all'
                  ? 'No sound effects match your current filter'
                  : 'Your SFX Vault is empty'}
              </h3>
              <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
                {isAdmin
                  ? 'Click "Fill Vault / Import Packs" to seed 24 starter editor sounds or import verified CC0 GitHub sound packs with one click.'
                  : 'Sound effects will appear here as soon as packs are added to the vault.'}
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setImporterOpen(true)}
                  className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F59E0B] hover:bg-amber-400 text-[#0B0D10] text-xs font-semibold cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Fill Vault / Import Packs</span>
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {items.map((item) => {
            const isPlaying = playingId === item.id;
            const isPaused = pausedId === item.id;
            const isEnded = endedId === item.id;
            const isLoadingAudio = loadingAudioId === item.id;
            const isTimelineActive = isPlaying || isPaused || isEnded;
            const cardProgressPct = isTimelineActive ? playProgress : 0;
            const authoritativeDurationSec = measuredDurations[item.id] ?? null;
            const cardPlaybackError = playbackErrors[item.id];
            return (
              <div
                key={item.id}
                className={`p-4 rounded-xl bg-[#111419]/90 border transition-colors flex flex-col justify-between gap-3 ${
                  isPlaying || isPaused
                    ? 'border-[#F59E0B]/50 shadow-[0_0_24px_rgba(245,158,11,0.08)]'
                    : cardPlaybackError
                      ? 'border-rose-500/40'
                      : 'border-white/[0.08] hover:border-[#F59E0B]/30'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleTogglePlay(item)}
                    aria-label={
                      isPlaying
                        ? `Pause ${item.title}`
                        : isPaused
                          ? `Resume ${item.title}`
                          : `Play ${item.title}`
                    }
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'bg-[#F59E0B] text-[#0B0D10]'
                        : 'bg-[#0B0D10] border border-white/[0.08] text-[#F59E0B] hover:border-[#F59E0B]/40'
                    }`}
                  >
                    {isLoadingAudio ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#F8FAFC] truncate" title={item.title}>
                        {item.title}
                      </h3>
                      <span
                        data-testid={`sfx-duration-${item.id}`}
                        className="text-[11px] font-mono text-[#94A3B8] shrink-0"
                      >
                        {formatAuthoritativeSfxDuration(authoritativeDurationSec, item.duration_ms)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-[#94A3B8]">
                      <span className="text-amber-300/90 font-medium">
                        {categoryLabelMap.get(item.category) || item.category}
                      </span>
                      <span className="text-white/20">•</span>
                      <span className="truncate">{item.source_name}</span>
                    </div>
                  </div>
                </div>

                {/* Seekable frame-accurate 60fps progress timeline (no CSS lag) */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={`Timeline for ${item.title}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(cardProgressPct)}
                  onClick={(e) => handleTimelineSeek(item, e)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault();
                      const controller = timelineControllerRef.current;
                      const state = controller?.getState();
                      const audio = audioRef.current;
                      if (
                        controller &&
                        state?.activeTrackId === item.id &&
                        audio &&
                        audio.readyState >= 1
                      ) {
                        const delta = e.key === 'ArrowRight' ? 0.1 : -0.1;
                        const seek = controller.seekToRatio(state.progress + delta);
                        if (seek) {
                          try {
                            audio.currentTime = seek.targetSec;
                          } catch {
                            // ignore
                          }
                        }
                      }
                    }
                  }}
                  className="w-full py-1.5 -my-1.5 cursor-pointer group"
                >
                  <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      data-testid={`sfx-progress-fill-${item.id}`}
                      className="h-full bg-[#F59E0B] will-change-[width]"
                      style={{ width: `${cardProgressPct}%` }}
                    />
                  </div>
                </div>

                {cardPlaybackError && (
                  <p
                    role="alert"
                    className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5 break-words"
                  >
                    {cardPlaybackError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-semibold uppercase text-emerald-300 shrink-0">
                      {item.license_type === 'original' ? 'Original' : 'CC0 1.0'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] font-mono uppercase text-[#94A3B8] shrink-0">
                      {(item.file_format || item.file_ext || 'wav').toUpperCase()}
                    </span>
                    {(item.tags || []).slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] text-[#64748B] truncate"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDownload(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-[#F59E0B]/15 border border-white/[0.08] hover:border-[#F59E0B]/40 text-[11px] font-medium text-[#E2E8F0] hover:text-[#F59E0B] cursor-pointer transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDeleteAdminItem(item.id)}
                        title="Remove from SFX Vault"
                        aria-label={`Remove ${item.title}`}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-500/40 text-[#94A3B8] hover:text-rose-300 cursor-pointer transition-colors"
                      >
                        {deletingId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Desktop Admin Pack Importer Modal */}
      {isAdmin && (
        <AdminSfxImporterModal
          isOpen={importerOpen}
          onClose={() => setImporterOpen(false)}
          onCatalogMutated={() => void fetchCatalog()}
        />
      )}
    </div>
  );
};
