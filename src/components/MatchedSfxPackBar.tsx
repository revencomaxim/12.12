import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  AlertTriangle,
  Archive,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import type {
  MatchedSfxCueGroup,
  SfxCatalogItem,
  SfxMatchResponse,
} from '../types/sfxLibrary';

export interface MatchedSfxPackBarProps {
  contentText: string;
  explicitCues?: string[];
  packTitle?: string;
  onOpenVault?: () => void;
  lightMode?: boolean;
  testIdPrefix?: string;
}

const MATCH_DEBOUNCE_MS = 500;
const MAX_TEXT_CHARS = 50_000;
const MAX_CUES_PAYLOAD = 25;

function formatDurationBadge(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function parseDownloadFilenameFromHeader(
  contentDisposition: string | null,
  fallback: string
): string {
  if (!contentDisposition) return fallback;
  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1]).replace(/[/\\:*?"<>|\r\n]/g, '').trim();
      if (decoded) return decoded;
    } catch {
      // fall through
    }
  }
  const plainMatch = contentDisposition.match(/filename="?([^";\r\n]+)"?/i);
  if (plainMatch?.[1]) {
    const cleaned = plainMatch[1].replace(/[/\\:*?"<>|\r\n]/g, '').trim();
    if (cleaned) return cleaned;
  }
  return fallback;
}

function buildFallbackZipName(packTitle?: string): string {
  const slug = String(packTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug ? `${slug}-sfx-pack.zip` : 'sfx-pack.zip';
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 15_000);
}

export const MatchedSfxPackBar: React.FC<MatchedSfxPackBarProps> = ({
  contentText,
  explicitCues,
  packTitle,
  onOpenVault,
  lightMode = false,
  testIdPrefix = 'matched-sfx',
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(true);
  const [showAlternates, setShowAlternates] = useState(false);
  const [loadingMatch, setLoadingMatch] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchData, setMatchData] = useState<SfxMatchResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Audio playback state (Web Audio API primary + HTMLAudioElement blob fallback)
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Download state
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(null);
  const [exportingZip, setExportingZip] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const rawBytesCacheRef = useRef<Map<string, { bytes: ArrayBuffer; contentType: string }>>(
    new Map()
  );
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const fallbackBlobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const playSeqRef = useRef(0);

  const matchSeqRef = useRef(0);
  const lastFingerprintRef = useRef<string>('');

  const normalizedExplicitCues = useMemo(() => {
    if (!Array.isArray(explicitCues)) return [] as string[];
    const cleaned: string[] = [];
    const seen = new Set<string>();
    for (const raw of explicitCues) {
      const s = String(raw || '').trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(s);
      if (cleaned.length >= MAX_CUES_PAYLOAD) break;
    }
    return cleaned;
  }, [explicitCues]);

  const trimmedText = useMemo(
    () => String(contentText || '').trim().slice(0, MAX_TEXT_CHARS),
    [contentText]
  );

  const inputFingerprint = useMemo(
    () =>
      JSON.stringify({
        t: trimmedText,
        c: normalizedExplicitCues,
        title: String(packTitle || '').trim(),
      }),
    [trimmedText, normalizedExplicitCues, packTitle]
  );

  const hasAnalyzableInput = trimmedText.length > 0 || normalizedExplicitCues.length > 0;

  const stopActivePlayback = useCallback(() => {
    playSeqRef.current += 1;
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      activeSourceRef.current = null;
    }
    if (fallbackAudioRef.current) {
      try {
        fallbackAudioRef.current.pause();
        fallbackAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    setPlayingId(null);
    setLoadingAudioId(null);
  }, []);

  // Cleanup audio resources on unmount
  useEffect(() => {
    const blobUrls = fallbackBlobUrlCacheRef.current;
    return () => {
      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.onended = null;
          activeSourceRef.current.stop();
          activeSourceRef.current.disconnect();
        } catch {
          // ignore
        }
        activeSourceRef.current = null;
      }
      if (fallbackAudioRef.current) {
        try {
          fallbackAudioRef.current.pause();
          fallbackAudioRef.current.src = '';
        } catch {
          // ignore
        }
        fallbackAudioRef.current = null;
      }
      for (const url of blobUrls.values()) {
        URL.revokeObjectURL(url);
      }
      blobUrls.clear();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
    };
  }, []);

  const runMatch = useCallback(
    async (force = false) => {
      if (!hasAnalyzableInput) {
        lastFingerprintRef.current = '';
        setMatchData({ cuesDetected: [], matches: [], recommendedPack: [] });
        setSelectedIds(new Set());
        setMatchError(null);
        setLoadingMatch(false);
        return;
      }

      if (!force && lastFingerprintRef.current === inputFingerprint) {
        return;
      }

      const seq = ++matchSeqRef.current;
      lastFingerprintRef.current = inputFingerprint;
      setLoadingMatch(true);
      setMatchError(null);

      try {
        const resp = await aiFetch('/api/sfx/match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: trimmedText,
            cues: normalizedExplicitCues,
            title: packTitle ? String(packTitle).trim().slice(0, 240) : undefined,
            limitPerCue: 2,
          }),
        });

        if (seq !== matchSeqRef.current) return;

        if (!resp.ok) {
          const errBody = await resp.json().catch(() => ({}));
          setMatchError(
            typeof errBody?.error === 'string'
              ? errBody.error
              : 'Could not auto-match SFX cues right now.'
          );
          return;
        }

        const data = (await resp.json()) as SfxMatchResponse;
        if (seq !== matchSeqRef.current) return;

        const safeRecommended = Array.isArray(data.recommendedPack) ? data.recommendedPack : [];
        const safeMatches = Array.isArray(data.matches) ? data.matches : [];
        const safeCues = Array.isArray(data.cuesDetected) ? data.cuesDetected : [];

        setMatchData({
          cuesDetected: safeCues,
          matches: safeMatches,
          recommendedPack: safeRecommended,
        });
        setSelectedIds(new Set(safeRecommended.map((item) => item.id)));
      } catch (err) {
        if (seq !== matchSeqRef.current) return;
        setMatchError(
          err instanceof Error ? err.message : 'Failed to connect to SFX matcher.'
        );
      } finally {
        if (seq === matchSeqRef.current) {
          setLoadingMatch(false);
        }
      }
    },
    [hasAnalyzableInput, inputFingerprint, trimmedText, normalizedExplicitCues, packTitle]
  );

  // Debounced auto-match on content/cues changes
  useEffect(() => {
    if (!hasAnalyzableInput) {
      lastFingerprintRef.current = '';
      setMatchData({ cuesDetected: [], matches: [], recommendedPack: [] });
      setSelectedIds(new Set());
      setMatchError(null);
      setLoadingMatch(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void runMatch(false);
    }, MATCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [hasAnalyzableInput, inputFingerprint, runMatch]);

  // Map each item ID -> primary cue label that matched it
  const itemCueLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of matchData?.matches || []) {
      for (const item of group.items || []) {
        if (!map.has(item.id)) {
          map.set(item.id, group.cue);
        }
      }
    }
    return map;
  }, [matchData]);

  // Alternate groups: cue groups that have > 1 option
  const alternateGroups = useMemo<MatchedSfxCueGroup[]>(() => {
    return (matchData?.matches || []).filter((g) => Array.isArray(g.items) && g.items.length > 1);
  }, [matchData]);

  const totalAlternatesCount = useMemo(
    () => alternateGroups.reduce((acc, g) => acc + Math.max(0, g.items.length - 1), 0),
    [alternateGroups]
  );

  // Visible primary items: recommendedPack plus any user-checked alternate items not already in recommendedPack
  const displayedPrimaryItems = useMemo<SfxCatalogItem[]>(() => {
    const base = matchData?.recommendedPack || [];
    const byId = new Map<string, SfxCatalogItem>();
    for (const item of base) {
      byId.set(item.id, item);
    }
    for (const group of matchData?.matches || []) {
      for (const item of group.items || []) {
        if (selectedIds.has(item.id) && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
    }
    return Array.from(byId.values());
  }, [matchData, selectedIds]);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const playWithHtmlAudioFallback = useCallback(
    async (item: SfxCatalogItem, bytes: ArrayBuffer, contentType: string, seq: number) => {
      let blobUrl = fallbackBlobUrlCacheRef.current.get(item.id);
      if (!blobUrl) {
        const blob = new Blob([bytes], { type: contentType || 'audio/wav' });
        blobUrl = URL.createObjectURL(blob);
        fallbackBlobUrlCacheRef.current.set(item.id, blobUrl);
      }

      if (!fallbackAudioRef.current) {
        fallbackAudioRef.current = new Audio();
      }
      const audio = fallbackAudioRef.current;
      audio.pause();
      audio.src = blobUrl;
      audio.currentTime = 0;
      audio.onended = () => {
        if (playSeqRef.current === seq) {
          setPlayingId(null);
        }
      };
      audio.onerror = () => {
        if (playSeqRef.current === seq) {
          setPlayingId(null);
          setAudioError(`Could not play "${item.title}".`);
        }
      };
      await audio.play();
      if (playSeqRef.current === seq) {
        setPlayingId(item.id);
      }
    },
    []
  );

  const handleTogglePlay = useCallback(
    async (item: SfxCatalogItem) => {
      if (playingId === item.id || loadingAudioId === item.id) {
        stopActivePlayback();
        return;
      }

      stopActivePlayback();
      const seq = ++playSeqRef.current;
      setLoadingAudioId(item.id);
      setAudioError(null);

      try {
        // 1. Check decoded AudioBuffer cache first
        let decoded = audioBufferCacheRef.current.get(item.id) ?? null;
        let cachedRaw = rawBytesCacheRef.current.get(item.id) ?? null;

        if (!decoded && !cachedRaw) {
          const resp = await aiFetch(`/api/sfx/${encodeURIComponent(item.id)}/preview`, {
            method: 'GET',
          });
          if (seq !== playSeqRef.current) return;
          if (!resp.ok) {
            const errJson = await resp.json().catch(() => ({}));
            throw new Error(
              typeof errJson?.error === 'string'
                ? errJson.error
                : `Preview unavailable (${resp.status})`
            );
          }
          const contentType = resp.headers.get('content-type') || 'audio/wav';
          const arrBuf = await resp.arrayBuffer();
          if (seq !== playSeqRef.current) return;
          if (!arrBuf || arrBuf.byteLength === 0) {
            throw new Error('Preview returned empty audio.');
          }
          cachedRaw = { bytes: arrBuf, contentType };
          rawBytesCacheRef.current.set(item.id, cachedRaw);
        }

        // 2. Primary playback via Web Audio API
        const AudioCtxCtor =
          typeof window !== 'undefined'
            ? window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            : undefined;

        if (AudioCtxCtor) {
          try {
            if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
              audioCtxRef.current = new AudioCtxCtor();
            }
            const ctx = audioCtxRef.current;
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            if (!decoded && cachedRaw) {
              decoded = await ctx.decodeAudioData(cachedRaw.bytes.slice(0));
              audioBufferCacheRef.current.set(item.id, decoded);
            }
            if (seq !== playSeqRef.current) return;
            if (decoded) {
              const source = ctx.createBufferSource();
              source.buffer = decoded;
              source.connect(ctx.destination);
              source.onended = () => {
                if (activeSourceRef.current === source) {
                  activeSourceRef.current = null;
                }
                if (playSeqRef.current === seq) {
                  setPlayingId(null);
                }
              };
              activeSourceRef.current = source;
              source.start(0);
              setLoadingAudioId(null);
              setPlayingId(item.id);
              return;
            }
          } catch {
            // Fall through to HTML5 Audio fallback below using cachedRaw
          }
        }

        // 3. Resilient fallback via HTML5 Audio + Object URL
        if (cachedRaw) {
          await playWithHtmlAudioFallback(item, cachedRaw.bytes, cachedRaw.contentType, seq);
          if (seq === playSeqRef.current) {
            setLoadingAudioId(null);
          }
          return;
        }

        throw new Error('Audio playback is not supported in this browser.');
      } catch (err) {
        if (seq !== playSeqRef.current) return;
        setLoadingAudioId(null);
        setPlayingId(null);
        setAudioError(
          err instanceof Error ? err.message : `Failed to preview "${item.title}".`
        );
      }
    },
    [playingId, loadingAudioId, stopActivePlayback, playWithHtmlAudioFallback]
  );

  const handleDownloadSingle = useCallback(async (item: SfxCatalogItem) => {
    setDownloadingSingleId(item.id);
    setZipError(null);
    try {
      const resp = await aiFetch(`/api/sfx/${encodeURIComponent(item.id)}/download`, {
        method: 'GET',
      });
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : `Download failed (${resp.status})`
        );
      }
      const blob = await resp.blob();
      const ext = String(item.file_format || item.file_ext || 'wav')
        .replace(/^\./, '')
        .toLowerCase();
      const fallbackName = `${item.slug || item.id}.${ext}`;
      const fileName = parseDownloadFilenameFromHeader(
        resp.headers.get('content-disposition'),
        fallbackName
      );
      triggerBlobDownload(blob, fileName);
    } catch (err) {
      setZipError(
        err instanceof Error ? err.message : `Could not download "${item.title}".`
      );
    } finally {
      setDownloadingSingleId(null);
    }
  }, []);

  const handleDownloadZipPack = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || exportingZip) return;

    setExportingZip(true);
    setZipError(null);
    try {
      const resp = await aiFetch('/api/sfx/bundle-zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sfxIds: ids,
          packName: packTitle ? String(packTitle).trim().slice(0, 120) : undefined,
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : `Could not build SFX ZIP pack (${resp.status}).`
        );
      }

      const blob = await resp.blob();
      if (!blob || blob.size === 0) {
        throw new Error('Generated ZIP file was empty.');
      }

      const fallbackName = buildFallbackZipName(packTitle);
      const fileName = parseDownloadFilenameFromHeader(
        resp.headers.get('content-disposition'),
        fallbackName
      );
      triggerBlobDownload(blob, fileName);
    } catch (err) {
      setZipError(
        err instanceof Error ? err.message : 'Failed to export matched SFX ZIP pack.'
      );
    } finally {
      setExportingZip(false);
    }
  }, [selectedIds, exportingZip, packTitle]);

  const matchedCount = displayedPrimaryItems.length;
  const selectedCount = selectedIds.size;

  const containerCls = lightMode
    ? 'hidden md:block rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]'
    : 'hidden md:block rounded-xl border border-white/[0.08] bg-[#111419] text-[#F3F4F6]';

  const cardCls = lightMode
    ? 'rounded-lg border border-[#CBD5E1] bg-white hover:border-[#94A3B8]'
    : 'rounded-lg border border-white/[0.08] bg-[#0B0D10] hover:border-white/[0.18]';

  const mutedTextCls = lightMode ? 'text-[#475569]' : 'text-[#9CA3AF]';

  // Subtle single-line / stacked empty state when no sounds matched and not currently loading
  if (!loadingMatch && matchedCount === 0 && !matchError) {
    return (
      <div
        data-testid={`${testIdPrefix}-empty-bar`}
        className={`${containerCls} px-3.5 py-2.5`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex items-center gap-2 shrink-0">
            <Volume2 className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold whitespace-nowrap">{t('studio:sfxPackBar.matchedSfxPack')}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasAnalyzableInput && (
              <button
                type="button"
                onClick={() => void runMatch(true)}
                title={t('studio:sfxPackBar.reScanCues')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  lightMode
                    ? 'text-[#334155] hover:bg-[#E2E8F0]'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>{t('studio:sfxPackBar.rescan')}</span>
              </button>
            )}
            {onOpenVault && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-browse-vault-btn`}
                onClick={onOpenVault}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#38bdf8]/40 bg-[#38bdf8]/10 hover:bg-[#38bdf8]/20 text-[#38bdf8] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>{t('studio:sfxPackBar.browseSfxVault')}</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <p className={`mt-1.5 text-[11px] leading-snug ${mutedTextCls}`}>
          {t('studio:sfxPackBar.noExplicitSfxCuesDetectedYet')}
        </p>
      </div>
    );
  }

  return (
    <section
      aria-label={t('studio:sfxPackBar.matchedSfxPack')}
      data-testid={`${testIdPrefix}-bar`}
      className={`${containerCls} overflow-hidden`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-2 text-left cursor-pointer group shrink-0"
            aria-expanded={expanded}
          >
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#38bdf8]/15 text-[#38bdf8] shrink-0">
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold tracking-tight whitespace-nowrap">
              {t('studio:sfxPackBar.matchedSfxPack')}
            </span>
            {expanded ? (
              <ChevronUp className={`w-3.5 h-3.5 ${mutedTextCls}`} aria-hidden="true" />
            ) : (
              <ChevronDown className={`w-3.5 h-3.5 ${mutedTextCls}`} aria-hidden="true" />
            )}
          </button>

          {loadingMatch ? (
            <span className={`inline-flex items-center gap-1.5 text-[11px] ${mutedTextCls}`}>
              <Loader2 className="w-3 h-3 animate-spin text-[#38bdf8]" aria-hidden="true" />
              {t('studio:sfxPackBar.matchingAudioCues')}
            </span>
          ) : (
            <span
              data-testid={`${testIdPrefix}-count-badge`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#38bdf8]/15 text-[#38bdf8] text-[11px] font-mono font-semibold whitespace-nowrap shrink-0"
            >
              {t('studio:plurals.soundsMatched', { count: matchedCount })}
            </span>
          )}

          {!loadingMatch && matchData && matchData.cuesDetected.length > 0 && (
            <span className={`text-[11px] truncate max-w-full ${mutedTextCls}`}>
              {t('studio:sfxPackBar.cues')}{' '}{matchData.cuesDetected.slice(0, 4).join(', ')}
              {matchData.cuesDetected.length > 4 ? ` +${matchData.cuesDetected.length - 4}` : ''}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {totalAlternatesCount > 0 && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-alternates-toggle`}
              onClick={() => {
                setExpanded(true);
                setShowAlternates((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                showAlternates
                  ? 'border-[#38bdf8]/50 bg-[#38bdf8]/15 text-[#38bdf8]'
                  : lightMode
                  ? 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#E2E8F0]'
                  : 'border-white/[0.1] bg-white/[0.03] text-[#D1D5DB] hover:bg-white/[0.07]'
              }`}
            >
              <Layers className="w-3 h-3" aria-hidden="true" />
              <span>{t('studio:sfxPackBar.alternates')}{totalAlternatesCount})</span>
            </button>
          )}

          <button
            type="button"
            data-testid={`${testIdPrefix}-refresh-btn`}
            onClick={() => void runMatch(true)}
            disabled={loadingMatch}
            title={t('studio:sfxPackBar.refreshMatchedSfx')}
            className={`inline-flex items-center justify-center w-7 h-7 rounded-md border cursor-pointer transition-colors disabled:opacity-50 ${
              lightMode
                ? 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#E2E8F0]'
                : 'border-white/[0.1] bg-white/[0.03] text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingMatch ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>

          {onOpenVault && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-browse-vault-btn`}
              onClick={onOpenVault}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                lightMode
                  ? 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#E2E8F0]'
                  : 'border-white/[0.1] bg-white/[0.03] text-[#D1D5DB] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <span>{t('studio:sfxPackBar.sfxVault')}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid={`${testIdPrefix}-download-zip-btn`}
            disabled={selectedCount === 0 || exportingZip || loadingMatch}
            onClick={() => void handleDownloadZipPack()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {exportingZip ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {exportingZip
                ? t('studio:auto.bundlingZip')
                : t('studio:auto.downloadSfxPack', { v1: selectedCount })}
            </span>
          </button>
        </div>
      </div>

      {/* Inline Errors */}
      {(matchError || audioError || zipError) && (
        <div className="px-3.5 pb-2">
          <div className="flex items-center justify-between gap-2 rounded-md border border-red-500/35 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{zipError || audioError || matchError}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setZipError(null);
                setAudioError(null);
                setMatchError(null);
              }}
              className="text-red-300 hover:text-white cursor-pointer shrink-0"
              aria-label={t('studio:sfxPackBar.dismissError')}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Expanded Mini-Card Strip */}
      {expanded && displayedPrimaryItems.length > 0 && (
        <div
          className={`border-t px-3.5 py-2.5 space-y-2.5 ${
            lightMode ? 'border-[#CBD5E1]' : 'border-white/[0.06]'
          }`}
        >
          <div className="flex flex-wrap gap-2">
            {displayedPrimaryItems.map((item) => {
              const isSelected = selectedIds.has(item.id);
              const isPlaying = playingId === item.id;
              const isLoadingThis = loadingAudioId === item.id;
              const isDownloadingThis = downloadingSingleId === item.id;
              const cueTag = itemCueLabelMap.get(item.id) || item.category;

              return (
                <div
                  key={item.id}
                  data-testid={`${testIdPrefix}-card-${item.id}`}
                  className={`${cardCls} flex items-center gap-2 px-2.5 py-1.5 min-w-[200px] max-w-full flex-1 basis-[210px] transition-colors ${
                    isSelected ? '' : 'opacity-55'
                  }`}
                >
                  {/* Include/Exclude Checkbox */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={t('studio:auto.inZipPack', { v1: isSelected ? 'Exclude' : 'Include', v2: item.title })}
                    onClick={() => handleToggleSelect(item.id)}
                    className={`shrink-0 cursor-pointer transition-colors ${
                      isSelected
                        ? 'text-[#38bdf8]'
                        : lightMode
                        ? 'text-[#94A3B8] hover:text-[#475569]'
                        : 'text-[#6B7280] hover:text-[#D1D5DB]'
                    }`}
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Square className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>

                  {/* Play / Pause Button */}
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-play-${item.id}`}
                    onClick={() => void handleTogglePlay(item)}
                    aria-label={isPlaying ? t('studio:auto.stop', { v1: item.title }) : t('studio:auto.preview', { v1: item.title })}
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'bg-[#38bdf8] text-[#0B0D10]'
                        : lightMode
                        ? 'bg-[#F1F5F9] text-[#0F172A] hover:bg-[#ffffff] hover:text-[#0B0D10]'
                        : 'bg-white/[0.06] text-[#F3F4F6] hover:bg-[#ffffff] hover:text-[#0B0D10]'
                    }`}
                  >
                    {isLoadingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : isPlaying ? (
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
                    )}
                  </button>

                  {/* Title + Cue Tag + Duration */}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate leading-tight" title={item.title}>
                      {item.title}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className="inline-block px-1.5 py-0.2 rounded bg-[#38bdf8]/12 text-[#38bdf8] text-[10px] font-mono truncate max-w-[125px]"
                        title={`Cue: ${cueTag}`}
                      >
                        {cueTag}
                      </span>
                      <span className={`text-[10px] font-mono whitespace-nowrap ${mutedTextCls}`}>
                        {formatDurationBadge(item.duration_ms)}
                      </span>
                    </div>
                  </div>

                  {/* Single Download Icon */}
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-download-single-${item.id}`}
                    onClick={() => void handleDownloadSingle(item)}
                    disabled={isDownloadingThis}
                    title={t('studio:auto.download', { v1: item.title })}
                    aria-label={t('studio:auto.download', { v1: item.title })}
                    className={`inline-flex items-center justify-center w-7 h-7 rounded-md shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                      lightMode
                        ? 'text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]'
                        : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    {isDownloadingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Optional Alternates Drawer */}
          {showAlternates && alternateGroups.length > 0 && (
            <div
              data-testid={`${testIdPrefix}-alternates-panel`}
              className={`rounded-lg border p-2.5 space-y-2 ${
                lightMode
                  ? 'border-[#CBD5E1] bg-white'
                  : 'border-white/[0.06] bg-[#0B0D10]/80'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${mutedTextCls}`}>
                  {t('studio:sfxPackBar.alternateMatchesPerCueCheckTo')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAlternates(false)}
                  className={`text-[11px] cursor-pointer ${mutedTextCls} hover:text-[#38bdf8]`}
                >
                  {t('studio:sfxPackBar.hide')}
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                {alternateGroups.map((group) => {
                  const alts = group.items.slice(1);
                  return (
                    <div
                      key={group.cue}
                      className={`rounded-md border px-2.5 py-2 space-y-1.5 ${
                        lightMode ? 'border-[#E2E8F0]' : 'border-white/[0.06]'
                      }`}
                    >
                      <div className="text-[11px] font-mono text-[#38bdf8] truncate">
                        {t('studio:sfxPackBar.cue')}{' '}{group.cue}
                      </div>
                      {alts.map((alt) => {
                        const isAltSelected = selectedIds.has(alt.id);
                        const isAltPlaying = playingId === alt.id;
                        const isAltLoading = loadingAudioId === alt.id;
                        return (
                          <div
                            key={alt.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isAltSelected}
                                aria-label={`${isAltSelected ? 'Exclude' : 'Include'} alternate ${alt.title}`}
                                onClick={() => handleToggleSelect(alt.id)}
                                className={`shrink-0 cursor-pointer ${
                                  isAltSelected ? 'text-[#38bdf8]' : mutedTextCls
                                }`}
                              >
                                {isAltSelected ? (
                                  <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleTogglePlay(alt)}
                                aria-label={isAltPlaying ? t('studio:auto.stop', { v1: alt.title }) : t('studio:auto.preview', { v1: alt.title })}
                                className={`inline-flex items-center justify-center w-6 h-6 rounded shrink-0 cursor-pointer ${
                                  isAltPlaying
                                    ? 'bg-[#38bdf8] text-[#0B0D10]'
                                    : lightMode
                                    ? 'bg-[#F1F5F9] text-[#0F172A] hover:bg-[#ffffff] hover:text-[#0B0D10]'
                                    : 'bg-white/[0.06] text-[#F3F4F6] hover:bg-[#ffffff] hover:text-[#0B0D10]'
                                }`}
                              >
                                {isAltLoading ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : isAltPlaying ? (
                                  <Pause className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <Play className="w-3 h-3 ml-0.5" aria-hidden="true" />
                                )}
                              </button>
                              <span className="truncate" title={alt.title}>
                                {alt.title}
                              </span>
                            </div>
                            <span className={`text-[10px] font-mono shrink-0 ${mutedTextCls}`}>
                              {formatDurationBadge(alt.duration_ms)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
