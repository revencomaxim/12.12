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
import { AdminSfxImporterModal } from './AdminSfxImporterModal';

export interface SfxVaultViewProps {
  onBackToSoundsLibrary?: () => void;
}

function formatSfxDuration(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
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

  // Single-instance shared HTMLAudioElement + session Blob cache + smooth RAF progress
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobCacheRef = useRef<Map<string, string>>(new Map());
  const rafRef = useRef<number | null>(null);
  const playSeqRef = useRef<number>(0);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState<number>(0);
  const [playbackErrors, setPlaybackErrors] = useState<Record<string, string>>({});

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

  const stopProgressLoop = useCallback(() => {
    if (rafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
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
    stopProgressLoop();
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current.pause();
      try {
        audioRef.current.currentTime = 0;
      } catch {
        // ignore if metadata not loaded yet
      }
    }
    setPlayingId(null);
    setLoadingAudioId(null);
    setPlayProgress(0);
  }, [stopProgressLoop]);

  // Clean up shared audio element, RAF loop, and ALL cached blob: URLs on unmount
  useEffect(() => {
    const cacheMap = blobCacheRef.current;
    return () => {
      playSeqRef.current += 1;
      stopProgressLoop();
      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.ontimeupdate = null;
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
    };
  }, [stopProgressLoop]);

  const startProgressTracking = useCallback(
    (audio: HTMLAudioElement, item: SfxLibraryRow, seq: number) => {
      stopProgressLoop();
      const updateBar = () => {
        if (playSeqRef.current !== seq) return;
        const duration =
          audio.duration && Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : item.duration_ms && item.duration_ms > 0
              ? item.duration_ms / 1000
              : 0;
        if (duration > 0) {
          setPlayProgress(Math.min(100, Math.max(0, (audio.currentTime / duration) * 100)));
        }
      };

      audio.ontimeupdate = updateBar;
      const tick = () => {
        if (playSeqRef.current !== seq || audio.paused || audio.ended) return;
        updateBar();
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    },
    [stopProgressLoop]
  );

  const playFromSrc = useCallback(
    (
      audio: HTMLAudioElement,
      src: string,
      item: SfxLibraryRow,
      seq: number,
      onFail: (reason: string) => void
    ) => {
      let failed = false;
      const handleFailure = (reason: string) => {
        if (failed || playSeqRef.current !== seq) return;
        failed = true;
        stopProgressLoop();
        onFail(reason);
      };

      audio.onended = () => {
        if (playSeqRef.current !== seq) return;
        stopProgressLoop();
        setPlayingId(null);
        setLoadingAudioId(null);
        setPlayProgress(0);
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
      setPlayingId(item.id);
      setLoadingAudioId(null);
      setPlayProgress(0);
      startProgressTracking(audio, item, seq);

      void audio.play().catch((err: unknown) => {
        if (playSeqRef.current !== seq) return;
        // AbortError happens when the user rapidly switches tracks; ignore if superseded
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : String(err || 'Browser blocked playback');
        handleFailure(msg);
      });
    },
    [startProgressTracking, stopProgressLoop]
  );

  const playViaAuthenticatedPreview = useCallback(
    async (item: SfxLibraryRow, seq: number, priorReason?: string) => {
      if (playSeqRef.current !== seq) return;
      setLoadingAudioId(item.id);
      setPlayingId(null);
      setPlayProgress(0);

      try {
        const resp = await aiFetch(`/api/sfx/${encodeURIComponent(item.id)}/preview`, {
          method: 'GET',
        });
        if (playSeqRef.current !== seq) return;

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
        if (playSeqRef.current !== seq) return;
        if (!blob || blob.size === 0) {
          throw new Error('Empty audio preview stream');
        }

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
          setPlayingId(null);
          setLoadingAudioId(null);
          setPlayProgress(0);
          setPlaybackErrors((prev) => ({
            ...prev,
            [item.id]: `Playback failed: ${blobErr}`,
          }));
        });
      } catch (err) {
        if (playSeqRef.current !== seq) return;
        const reason = err instanceof Error ? err.message : priorReason || 'Preview stream unavailable';
        setPlayingId(null);
        setLoadingAudioId(null);
        setPlayProgress(0);
        setPlaybackErrors((prev) => ({
          ...prev,
          [item.id]: `Playback failed: ${reason}`,
        }));
      }
    },
    [getSharedAudioElement, playFromSrc]
  );

  const handleTogglePlay = (item: SfxLibraryRow) => {
    // Clicking the currently playing/loading card pauses & resets cleanly
    if (playingId === item.id || loadingAudioId === item.id) {
      playSeqRef.current += 1;
      stopActivePlayback();
      return;
    }

    const seq = playSeqRef.current + 1;
    playSeqRef.current = seq;
    stopActivePlayback();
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
        if (playingId === id || loadingAudioId === id) {
          playSeqRef.current += 1;
          stopActivePlayback();
        }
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
            const isLoadingAudio = loadingAudioId === item.id;
            const cardPlaybackError = playbackErrors[item.id];
            return (
              <div
                key={item.id}
                className={`p-4 rounded-xl bg-[#111419]/90 border transition-colors flex flex-col justify-between gap-3 ${
                  isPlaying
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
                    aria-label={isPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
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
                      <span className="text-[11px] font-mono text-[#94A3B8] shrink-0">
                        {formatSfxDuration(item.duration_ms)}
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

                {/* Progress bar */}
                <div className="w-full h-1 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full bg-[#F59E0B] transition-[width] duration-75"
                    style={{ width: isPlaying ? `${playProgress}%` : '0%' }}
                  />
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
