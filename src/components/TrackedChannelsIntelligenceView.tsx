import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  ExternalLink,
  Flame,
  Layers,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { getSafeR2MediaUrl, type GlobalCreatorItem, type GlobalReelItem } from '../types/reelsFeed';
import {
  buildTrackedHandleSet,
  computeCrossChannelSuggestions,
  computeReelBreakoutMultiplier,
  computeTrackedChannelAudit,
  formatVideoFormatBadgeLabel,
  normalizeInstagramHandle,
  type UserPulseReelLike,
} from '../utils/trackedChannelIntelligence';
import { useReelVideoPlayback } from '../hooks/useReelVideoPlayback';
import { releaseMediaElement } from '../utils/mediaCleanupUtils';
import { saveCachedTrackedOutliers } from '../utils/directorGuidanceEngine';
import { resolveVideoRadarThumbPlan } from '../utils/videoRadarThumbCache';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatCompactNumber, formatRelativeTime } from '../i18n/formatters';
import type { UiLanguage } from '../i18n/supportedLanguages';

export const TRACKED_CHANNELS_SYNC_EVENT = 'youtumax:tracked-channels-updated';

export interface TrackedChannelsIntelligenceViewProps {
  onAdaptInStudio: (reel: GlobalReelItem) => void;
  userPulseReels?: UserPulseReelLike[] | null;
}

function formatCompactViews(num: number, lang: UiLanguage = 'en'): string {
  if (!Number.isFinite(num) || num <= 0) return '—';
  return formatCompactNumber(num, lang);
}

function formatRelativeUpdated(
  iso: string | null | undefined,
  lang: UiLanguage,
  liveLabel: string
): string {
  if (!iso) return liveLabel;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return liveLabel;
  return formatRelativeTime(ms, lang);
}

function resolveReelThumb(reel: GlobalReelItem): string | null {
  const safeR2 = getSafeR2MediaUrl(reel.thumb_r2_url);
  if (safeR2) return safeR2;
  const plan = resolveVideoRadarThumbPlan({
    shortcode: reel.shortcode,
    thumb_r2_url: reel.thumb_r2_url,
    thumb_proxy_url: reel.thumb_proxy_url,
  });
  return plan.primaryThumbUrl || plan.fallbackThumbUrl || null;
}

interface TrackedReelMediaFrameProps {
  reel: GlobalReelItem;
  multiplier: number;
  isPlaying: boolean;
  isMuted: boolean;
  onStartPlay: () => void;
  onStopPlay: () => void;
  onToggleMute: () => void;
  compact?: boolean;
  testIdPrefix: string;
}

/**
 * Reusable inline video player for Tracked Channels Watchlist & Channel X-Ray Audit.
 * Reuses the exact `useReelVideoPlayback` R2 + `/resolve?fresh=1` proxy pipeline from VideoRadarCard.
 */
const TrackedReelMediaFrame: React.FC<TrackedReelMediaFrameProps> = ({
  reel,
  multiplier,
  isPlaying,
  isMuted,
  onStartPlay,
  onStopPlay,
  onToggleMute,
  compact = false,
  testIdPrefix,
}) => {
  const { t, language } = useLanguage();
  const handle = normalizeInstagramHandle(reel.creator_handle);
  const thumbPlan = useMemo(
    () =>
      resolveVideoRadarThumbPlan({
        shortcode: reel.shortcode,
        thumb_r2_url: reel.thumb_r2_url,
        thumb_proxy_url: reel.thumb_proxy_url,
      }),
    [reel.shortcode, reel.thumb_r2_url, reel.thumb_proxy_url]
  );
  const [usedFallbackThumb, setUsedFallbackThumb] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const activeThumb =
    usedFallbackThumb && thumbPlan.fallbackThumbUrl
      ? thumbPlan.fallbackThumbUrl
      : thumbPlan.primaryThumbUrl || resolveReelThumb(reel);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const attachVideoRef = useCallback((el: HTMLVideoElement | null) => {
    if (!el && videoElRef.current) {
      releaseMediaElement(videoElRef.current);
    }
    videoElRef.current = el;
    if (el) {
      el.setAttribute('webkit-playsinline', 'true');
      el.setAttribute('playsinline', 'true');
      el.playsInline = true;
      el.muted = isMutedRef.current;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (videoElRef.current) {
        releaseMediaElement(videoElRef.current);
        videoElRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (videoElRef.current) {
      videoElRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const attemptPlay = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    el.muted = isMutedRef.current;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!el.muted) {
          el.muted = true;
          const retry = el.play();
          if (retry && typeof retry.catch === 'function') {
            retry.catch(() => {});
          }
        }
      });
    }
  }, []);

  const {
    videoSrc,
    videoReady,
    isResolving,
    videoError,
    markVideoReady,
    handleVideoError,
    handleManualRetry,
  } = useReelVideoPlayback({
    reel,
    active: isPlaying,
    autoPlay: true,
    errorMessage: 'Video stream unavailable',
    videoRef: videoElRef,
    onPlayAttempt: attemptPlay,
  });

  const instagramPermalink =
    reel.permalink || `https://www.instagram.com/reel/${encodeURIComponent(reel.shortcode)}/`;

  return (
    <div
      className={`relative bg-[#08090a] overflow-hidden select-none ${
        compact ? 'w-[104px] sm:w-[116px] aspect-[4/5] rounded-lg border border-white/[0.09] shrink-0' : 'w-full aspect-[4/5]'
      }`}
    >
      {isPlaying ? (
        <>
          {activeThumb && !thumbFailed && !videoReady && (
            <img
              src={activeThumb}
              alt={reel.title || `@${handle} reel`}
              referrerPolicy="no-referrer"
              onError={() => {
                if (
                  !usedFallbackThumb &&
                  thumbPlan.fallbackThumbUrl &&
                  thumbPlan.fallbackThumbUrl !== activeThumb
                ) {
                  setUsedFallbackThumb(true);
                } else {
                  setThumbFailed(true);
                }
              }}
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}

          {videoSrc && !videoError && (
            <video
              ref={attachVideoRef}
              key={`${reel.shortcode}-${videoSrc}`}
              src={videoSrc}
              poster={!thumbFailed && activeThumb ? activeThumb : undefined}
              playsInline
              loop
              muted={isMuted}
              autoPlay
              preload="auto"
              onLoadedData={() => {
                markVideoReady();
                attemptPlay(videoElRef.current);
              }}
              onCanPlay={() => {
                markVideoReady();
                attemptPlay(videoElRef.current);
              }}
              onError={(e) => handleVideoError(e.currentTarget)}
              onClick={(e) => {
                e.stopPropagation();
                onStopPlay();
              }}
              data-testid={`${testIdPrefix}-video-${reel.shortcode}`}
              className="relative z-10 w-full h-full object-cover cursor-pointer"
            />
          )}

          {(isResolving || (!videoReady && !videoError)) && (
            <div
              aria-label={t('explore:trackedChannels.bufferingVideo')}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#08090a]/45"
            >
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#08090a]/80 border border-white/[0.2]">
                <Loader2 className="w-4 h-4 text-[#ffffff] animate-spin" aria-hidden="true" />
              </span>
            </div>
          )}

          {videoError && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[#08090a]/90 p-3 text-center">
              <span className="text-[11px] font-medium text-[#d0d6e0]">
                {compact ? t('explore:auto.unavailable') : t('explore:auto.streamUnavailable')}
              </span>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleManualRetry();
                  }}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-white/[0.14] bg-[#191a1f] text-[11px] font-medium text-[#f7f8f8] hover:border-white/[0.26] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>{t('explore:trackedChannels.retry')}</span>
                </button>
                <a
                  href={instagramPermalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-[#ffffff] text-[#08090a] text-[11px] font-semibold"
                >
                  <span>Instagram</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {!videoError && (
            <div className="absolute inset-x-2 bottom-2 z-20 flex items-center justify-between gap-1.5 pointer-events-none">
              <button
                type="button"
                data-testid={`${testIdPrefix}-pause-btn-${reel.shortcode}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onStopPlay();
                }}
                aria-label={t('explore:trackedChannels.pauseVideo')}
                className="pointer-events-auto inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] px-2.5 rounded-full bg-[#08090a]/80 border border-white/[0.2] text-[11px] font-medium text-[#ffffff] hover:bg-[#08090a] cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                {!compact && <span>{t('explore:trackedChannels.pause')}</span>}
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-mute-btn-${reel.shortcode}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMute();
                }}
                aria-label={isMuted ? t('explore:auto.unmuteVideo') : t('explore:auto.muteVideo')}
                className="pointer-events-auto inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] px-2.5 rounded-full bg-[#08090a]/80 border border-white/[0.2] text-[11px] font-medium text-[#ffffff] hover:bg-[#08090a] cursor-pointer"
              >
                {isMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#22c55e] shrink-0" aria-hidden="true" />
                )}
                {!compact && <span>{isMuted ? t('explore:auto.muted') : t('explore:auto.sound')}</span>}
              </button>
            </div>
          )}
        </>
      ) : (
        <div
          role="button"
          tabIndex={0}
          data-testid={`${testIdPrefix}-play-btn-${reel.shortcode}`}
          aria-label={t('explore:auto.playReelInline', { v1: handle })}
          onClick={onStartPlay}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onStartPlay();
            }
          }}
          className="group relative w-full h-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#38bdf8]"
        >
          {activeThumb && !thumbFailed ? (
            <img
              src={activeThumb}
              alt={reel.title || `@${handle} reel`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => {
                if (!usedFallbackThumb && thumbPlan.fallbackThumbUrl && thumbPlan.fallbackThumbUrl !== activeThumb) {
                  setUsedFallbackThumb(true);
                } else {
                  setThumbFailed(true);
                }
              }}
              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#191a1f] text-[#8a8f98]">
              <Layers className="w-6 h-6" aria-hidden="true" />
            </div>
          )}

          {/* Centered flat Play overlay */}
          <div className="absolute inset-0 flex items-center justify-center bg-[#08090a]/20 group-hover:bg-[#08090a]/30 transition-colors">
            <span
              className={`inline-flex items-center justify-center rounded-full bg-[#08090a]/75 border border-white/[0.22] text-[#ffffff] transition-transform duration-150 group-hover:scale-105 ${
                compact ? 'w-10 h-10' : 'w-12 h-12'
              }`}
            >
              <Play
                className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} fill-current translate-x-[1px]`}
                aria-hidden="true"
              />
            </span>
          </div>
        </div>
      )}

      {/* Top metric badges (always readable on non-compact Watchlist cards) */}
      {!compact && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5">
          <span className="rounded-md bg-[#08090a]/85 border border-[#22c55e]/35 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#22c55e] tabular-nums">
            {multiplier.toFixed(1)}x
          </span>
          <span className="rounded-md bg-[#08090a]/85 border border-white/[0.12] px-2 py-0.5 font-mono text-[10.5px] text-[#f7f8f8] tabular-nums">
            {formatCompactViews(Number(reel.views || 0), language)}
          </span>
        </div>
      )}
    </div>
  );
};

function broadcastTrackedUpdate(handles: string[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(TRACKED_CHANNELS_SYNC_EVENT, {
      detail: { trackedHandles: handles },
    })
  );
}

/**
 * Automatic Tracked Channels Competitor Intelligence System.
 * - ZERO manual Refresh / Sync buttons anywhere.
 * - Serves cached DB Reels & audits instantaneously on mount.
 * - Triggers silent 24h-TTL background ingestion automatically via POST /api/tracked-channels/auto-sync.
 */
export const TrackedChannelsIntelligenceView: React.FC<TrackedChannelsIntelligenceViewProps> = ({
  onAdaptInStudio,
  userPulseReels,
}) => {
  useRequireNamespace('explore');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const [creators, setCreators] = useState<GlobalCreatorItem[]>([]);
  const [trackedHandles, setTrackedHandles] = useState<string[]>([]);
  const [reels, setReels] = useState<GlobalReelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoSyncStatus, setAutoSyncStatus] = useState<'fresh' | 'syncing'>('fresh');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [selectedHandle, setSelectedHandle] = useState<string | null>(null);
  const [feedMode, setFeedMode] = useState<'outliers' | 'latest'>('outliers');
  const [activePlayingKey, setActivePlayingKey] = useState<string | null>(null);
  const [isVideoMuted, setIsVideoMuted] = useState<boolean>(false);

  // Stop any playing video cleanly on unmount or tab backgrounding
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) setActivePlayingKey(null);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      setActivePlayingKey(null);
    };
  }, []);

  const [newHandleInput, setNewHandleInput] = useState('');
  const [isAddingCreator, setIsAddingCreator] = useState(false);
  const [removingHandle, setRemovingHandle] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});

  const autoSyncTriggeredRef = useRef(false);

  const loadCachedTrackedData = useCallback(async () => {
    try {
      const [creatorsRes, feedRes] = await Promise.all([
        aiFetch('/api/reels/creators?limit=100&includeEmpty=1'),
        aiFetch('/api/reels/feed?tab=tracked&limit=100'),
      ]);
      const creatorsData = creatorsRes.ok ? await creatorsRes.json().catch(() => ({})) : {};
      const feedData = feedRes.ok ? await feedRes.json().catch(() => ({})) : {};

      const fetchedCreators = Array.isArray(creatorsData.creators)
        ? (creatorsData.creators as GlobalCreatorItem[])
        : Array.isArray(feedData.creators)
          ? (feedData.creators as GlobalCreatorItem[])
          : [];
      const fetchedReels = Array.isArray(feedData.reels)
        ? (feedData.reels as GlobalReelItem[])
        : [];
      const rawHandles: string[] = [
        ...(Array.isArray(feedData.trackedHandles) ? (feedData.trackedHandles as string[]) : []),
        ...fetchedCreators.filter((c) => c.is_tracked).map((c) => c.handle),
      ];
      const uniqueHandles = Array.from(buildTrackedHandleSet(rawHandles));

      setCreators(fetchedCreators);
      setReels(fetchedReels);
      setTrackedHandles(uniqueHandles);
      broadcastTrackedUpdate(uniqueHandles);

      // Compute newest sync timestamp from cached creators
      let maxTs = 0;
      for (const c of fetchedCreators) {
        if (!c.is_tracked) continue;
        const t = c.last_synced_at ? Date.parse(c.last_synced_at) : 0;
        if (Number.isFinite(t) && t > maxTs) maxTs = t;
      }
      if (maxTs > 0) {
        setLastUpdatedAt(new Date(maxTs).toISOString());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let followupTimer: number | null = null;

    void (async () => {
      await loadCachedTrackedData();
      if (cancelled || autoSyncTriggeredRef.current) return;
      autoSyncTriggeredRef.current = true;

      try {
        const res = await aiFetch('/api/tracked-channels/auto-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json().catch(() => ({}))) as {
          status?: 'fresh' | 'syncing';
          lastUpdatedAt?: string | null;
          trackedHandles?: string[];
        };
        if (data.lastUpdatedAt) setLastUpdatedAt(data.lastUpdatedAt);
        if (Array.isArray(data.trackedHandles) && data.trackedHandles.length > 0) {
          const norm = Array.from(buildTrackedHandleSet(data.trackedHandles));
          setTrackedHandles(norm);
          broadcastTrackedUpdate(norm);
        }
        if (data.status === 'syncing') {
          setAutoSyncStatus('syncing');
          followupTimer = window.setTimeout(() => {
            if (cancelled) return;
            void loadCachedTrackedData().finally(() => {
              if (!cancelled) setAutoSyncStatus('fresh');
            });
          }, 4200);
        } else {
          setAutoSyncStatus('fresh');
        }
      } catch {
        // Silent — cached DB data is already displayed cleanly
      }
    })();

    return () => {
      cancelled = true;
      if (followupTimer !== null) window.clearTimeout(followupTimer);
    };
  }, [loadCachedTrackedData]);

  // Listen for track/untrack updates made on VideoRadar Feed cards
  useEffect(() => {
    const onExternalUpdate = () => {
      void loadCachedTrackedData();
    };
    window.addEventListener(TRACKED_CHANNELS_SYNC_EVENT, onExternalUpdate);
    return () => window.removeEventListener(TRACKED_CHANNELS_SYNC_EVENT, onExternalUpdate);
  }, [loadCachedTrackedData]);

  const trackedCreatorCards = useMemo(() => {
    const byHandle = new Map<string, GlobalCreatorItem>();
    for (const c of creators) {
      const h = normalizeInstagramHandle(c.handle);
      if (h) byHandle.set(h, c);
    }
    return trackedHandles.map((handle) => {
      const creator = byHandle.get(handle);
      const audit = computeTrackedChannelAudit<GlobalReelItem>(handle, reels, {
        uiLanguage,
        t: (key, params) => tUi(key, params),
      });
      return {
        handle,
        displayName: creator?.full_name || creator?.display_name || `@${handle}`,
        avatarUrl: getSafeR2MediaUrl(creator?.avatar_r2_url),
        followers: Number(creator?.followers_count || 0),
        lastSyncedAt: creator?.last_synced_at || null,
        audit,
      };
    });
  }, [trackedHandles, creators, reels, uiLanguage, tUi]);

  const activeAudit = useMemo(() => {
    if (!selectedHandle) return null;
    const found = trackedCreatorCards.find((c) => c.handle === selectedHandle);
    return found ? found : null;
  }, [selectedHandle, trackedCreatorCards]);

  const crossChannelSuggestions = useMemo(
    () =>
      computeCrossChannelSuggestions<GlobalReelItem>(trackedHandles, reels, userPulseReels, {
        uiLanguage,
        t: (key, params) => tUi(key, params),
      }),
    [trackedHandles, reels, userPulseReels, uiLanguage, tUi]
  );

  const watchlistFeedReels = useMemo(() => {
    const trackedSet = buildTrackedHandleSet(trackedHandles);
    const scoped = reels.filter((r) => {
      const h = normalizeInstagramHandle(r.creator_handle);
      if (!h || !trackedSet.has(h)) return false;
      if (selectedHandle && h !== selectedHandle) return false;
      return true;
    });

    const medianByHandle = new Map<string, number>();
    for (const card of trackedCreatorCards) {
      medianByHandle.set(card.handle, card.audit.medianViews);
    }

    const enriched = scoped.map((reel) => {
      const h = normalizeInstagramHandle(reel.creator_handle);
      const mult = computeReelBreakoutMultiplier(reel, medianByHandle.get(h) || 0);
      const postedMs = reel.posted_at ? Date.parse(reel.posted_at) || 0 : 0;
      return { reel, multiplier: mult, postedMs };
    });

    if (feedMode === 'outliers') {
      const outliers = enriched.filter((item) => item.multiplier >= 2);
      const pool = outliers.length > 0 ? outliers : enriched;
      return pool.sort((a, b) =>
        b.multiplier !== a.multiplier
          ? b.multiplier - a.multiplier
          : Number(b.reel.views || 0) - Number(a.reel.views || 0)
      );
    }

    return enriched.sort((a, b) => b.postedMs - a.postedMs);
  }, [reels, trackedHandles, selectedHandle, trackedCreatorCards, feedMode]);

  // Passively cache breakout tracked reels for zero-API-call Director Guidance Center
  useEffect(() => {
    if (reels.length === 0 || trackedHandles.length === 0) return;
    const trackedSet = buildTrackedHandleSet(trackedHandles);
    const medianByHandle = new Map<string, number>();
    for (const card of trackedCreatorCards) {
      medianByHandle.set(card.handle, card.audit.medianViews);
    }
    const breakoutSummaries = reels
      .filter((r) => {
        const h = normalizeInstagramHandle(r.creator_handle);
        return Boolean(h && trackedSet.has(h));
      })
      .map((reel) => {
        const h = normalizeInstagramHandle(reel.creator_handle) || 'creator';
        const mult = computeReelBreakoutMultiplier(reel, medianByHandle.get(h) || 0);
        const postedMs = reel.posted_at ? Date.parse(reel.posted_at) || 0 : 0;
        return {
          shortcode: reel.shortcode,
          creatorHandle: h,
          title: reel.title || 'Tracked Breakout Reel',
          outlierRatio: Math.round(mult * 10) / 10,
          postedAtMs: postedMs,
          views: Number(reel.views || 0),
        };
      })
      .filter((o) => o.outlierRatio >= 2.0 && o.postedAtMs > 0)
      .sort((a, b) => b.outlierRatio - a.outlierRatio)
      .slice(0, 12);
    if (breakoutSummaries.length > 0) {
      saveCachedTrackedOutliers(breakoutSummaries);
    }
  }, [reels, trackedHandles, trackedCreatorCards]);

  const handleTrackNewCreator = async (e: React.FormEvent) => {
    e.preventDefault();
    const handle = normalizeInstagramHandle(newHandleInput);
    if (!handle) {
      setStatusNotice('Enter a valid Instagram handle (e.g., @kallaway).');
      return;
    }
    if (trackedHandles.includes(handle)) {
      setStatusNotice(`@${handle} is already in your Tracked Channels.`);
      setSelectedHandle(handle);
      setNewHandleInput('');
      return;
    }

    setIsAddingCreator(true);
    setStatusNotice(null);
    try {
      const res = await aiFetch('/api/reels/track-channel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle, force: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Could not track @${handle}.`);
      }
      setNewHandleInput('');
      const nextHandles = Array.from(new Set([handle, ...trackedHandles]));
      setTrackedHandles(nextHandles);
      broadcastTrackedUpdate(nextHandles);
      setSelectedHandle(handle);
      setStatusNotice(`Added @${handle} — Reels & X-Ray audit update automatically.`);
      await loadCachedTrackedData();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : `Could not track @${handle}.`);
    } finally {
      setIsAddingCreator(false);
    }
  };

  const handleUntrackCreator = async (handle: string) => {
    const norm = normalizeInstagramHandle(handle);
    if (!norm) return;
    setRemovingHandle(norm);
    setStatusNotice(null);
    try {
      const res = await aiFetch(`/api/reels/track-channel/${encodeURIComponent(norm)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Could not untrack @${norm}.`);
      }
      const nextHandles = trackedHandles.filter((h) => h !== norm);
      setTrackedHandles(nextHandles);
      setCreators((prev) =>
        prev.map((c) =>
          normalizeInstagramHandle(c.handle) === norm ? { ...c, is_tracked: false } : c
        )
      );
      if (selectedHandle === norm) setSelectedHandle(null);
      broadcastTrackedUpdate(nextHandles);
      setStatusNotice(`Removed @${norm} from Tracked Channels.`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : `Could not untrack @${norm}.`);
    } finally {
      setRemovingHandle(null);
    }
  };

  return (
    <div
      data-testid="tracked-channels-intelligence-view"
      className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-6 text-[#f7f8f8]"
    >
      {/* Header Row: Title + Calm Emerald Auto-Updated Status Pill (ZERO manual refresh buttons) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-white/[0.09]">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f7f8f8]">{tUi('explore:trackedChannels.trackedChannels')}{' '}</h1>
            <span
              data-testid="tracked-auto-status-pill"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#22c55e]/30 bg-[#22c55e]/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#22c55e]"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full bg-[#22c55e] ${
                  autoSyncStatus === 'syncing' ? 'animate-pulse' : ''
                }`}
                aria-hidden="true"
              />
              {autoSyncStatus === 'syncing'
                ? tUi('explore:auto.updatingInBackground')
                : tUi('explore:trackedChannels.autoUpdatedAt', {
                    when: formatRelativeUpdated(
                      lastUpdatedAt,
                      uiLanguage,
                      tUi('explore:trackedChannels.live')
                    ),
                  })}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#8a8f98]">{tUi('explore:trackedChannels.competitorBreakouts1ScreenChannelX')}{' '}</p>
        </div>

        {/* Inline + Track Creator Input (mobile >= 44px & >= 16px input) */}
        <form
          onSubmit={handleTrackNewCreator}
          className="flex items-center gap-2 w-full md:w-auto md:min-w-[320px]"
        >
          <input
            type="text"
            data-testid="tracked-add-handle-input"
            value={newHandleInput}
            onChange={(e) => setNewHandleInput(e.target.value)}
            placeholder={tUi('explore:trackedChannels.trackHandleOrReelUrl')}
            aria-label={tUi('explore:trackedChannels.trackInstagramCreatorHandle')}
            className="flex-1 min-w-0 min-h-[44px] md:min-h-[38px] rounded-xl border border-white/[0.09] bg-[#191a1f] px-3.5 py-2 text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#38bdf8] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isAddingCreator || !newHandleInput.trim()}
            data-testid="tracked-add-handle-submit"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isAddingCreator ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{tUi('explore:trackedChannels.track')}</span>
          </button>
        </form>
      </div>

      {statusNotice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.09] bg-[#111215] px-3.5 py-2.5 text-xs text-[#d0d6e0]">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label={tUi('explore:trackedChannels.dismissNotice')}
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[28px] md:min-h-[28px] -my-2 md:my-0 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-white/[0.09] bg-[#111215] p-10 flex items-center justify-center gap-2.5 text-xs font-mono text-[#8a8f98]">
          <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" aria-hidden="true" />
          <span>{tUi('explore:trackedChannels.loadingCompetitorIntelligence')}</span>
        </div>
      ) : trackedHandles.length === 0 ? (
        <div
          data-testid="tracked-channels-empty-state"
          className="rounded-2xl border border-white/[0.09] bg-[#111215] p-8 sm:p-12 text-center space-y-3"
        >
          <div className="mx-auto w-11 h-11 rounded-xl border border-white/[0.09] bg-[#191a1f] flex items-center justify-center">
            <Users className="w-5 h-5 text-[#d0d6e0]" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-[#f7f8f8]">{tUi('explore:trackedChannels.buildYourCompetitorWatchlist')}{' '}</h2>
          <p className="text-xs sm:text-sm text-[#8a8f98] max-w-md mx-auto">{tUi('explore:trackedChannels.add25CreatorsInYour')}{' '}<span className="text-[#f7f8f8] font-medium">{tUi('explore:trackedChannels.track2')}</span>{' '}{tUi('explore:trackedChannels.onAnyVideoradarCardYoutumaxAutomatically')}{' '}</p>
        </div>
      ) : (
        <>
          {/* 1. Cross-Channel "Try This Next" Suggestions */}
          {crossChannelSuggestions.length > 0 && (
            <section
              aria-label={tUi('explore:trackedChannels.tryThisNextSuggestions')}
              data-testid="tracked-try-this-next-section"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[#f7f8f8]">{tUi('explore:trackedChannels.tryThisNext')}{' '}</h2>
                  <span className="rounded-md border border-[#8b5cf6]/30 bg-[#8b5cf6]/12 px-2 py-0.5 font-mono text-[10px] font-medium text-[#a78bfa]">{tUi('explore:trackedChannels.crossChannelPlays')}{' '}</span>
                </div>
                <span className="text-[11px] font-mono text-[#8a8f98]">
                  {tUi('explore:trackedChannels.acrossTrackedCreators', { count: trackedHandles.length })}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {crossChannelSuggestions.map((sug, idx) => (
                  <article
                    key={sug.id}
                    data-testid={`tracked-suggestion-card-${idx}`}
                    className="rounded-xl border border-white/[0.09] bg-[#111215] p-4 flex flex-col justify-between gap-3.5 hover:border-white/[0.18] transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#8b5cf6]/30 bg-[#8b5cf6]/12 px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#a78bfa]">
                          {sug.patternTag}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#22c55e]/30 bg-[#22c55e]/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#22c55e] tabular-nums">
                          <TrendingUp className="w-3 h-3" aria-hidden="true" />
                          {sug.avgMultiplier.toFixed(1)}x
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#f7f8f8] leading-snug">
                        {sug.title}
                      </h3>
                      <p className="text-xs text-[#8a8f98] leading-relaxed">
                        {sug.reason}
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid={`tracked-suggestion-remix-btn-${idx}`}
                      onClick={() => onAdaptInStudio(sug.exampleReel)}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>{tUi('explore:trackedChannels.remixIntoProject')}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* 2. Tracked Creators Roster Strip */}
          <section aria-label={tUi('explore:trackedChannels.trackedCreatorsWatchlist')} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#f7f8f8]">{tUi('explore:trackedChannels.trackedCreators')}{trackedCreatorCards.length})
                </h2>
              </div>
              {selectedHandle && (
                <button
                  type="button"
                  data-testid="tracked-clear-selected-creator-btn"
                  onClick={() => setSelectedHandle(null)}
                  className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg border border-white/[0.12] bg-[#191a1f] text-xs text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer"
                >
                  <span>{tUi('explore:trackedChannels.showAllCreators')}</span>
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {trackedCreatorCards.map((card) => {
                const isSelected = selectedHandle === card.handle;
                return (
                  <div
                    key={card.handle}
                    data-testid={`tracked-creator-card-${card.handle}`}
                    className={`rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-[#191a1f] border-[#38bdf8]/60'
                        : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`tracked-creator-audit-trigger-${card.handle}`}
                      onClick={() => setSelectedHandle(isSelected ? null : card.handle)}
                      className="w-full text-left flex items-start gap-3 min-h-[44px] cursor-pointer"
                    >
                      {card.avatarUrl && !failedAvatars[card.handle] ? (
                        <img
                          src={card.avatarUrl}
                          alt={`@${card.handle}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedAvatars((prev) =>
                              prev[card.handle] ? prev : { ...prev, [card.handle]: true }
                            )
                          }
                          className="w-9 h-9 rounded-full object-cover border border-white/[0.12] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#191a1f] border border-white/[0.12] flex items-center justify-center font-mono text-xs font-semibold text-[#d0d6e0] shrink-0">
                          {card.handle.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-[#f7f8f8] truncate">
                            @{card.handle}
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-[#22c55e]/30 bg-[#22c55e]/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#22c55e] shrink-0">
                            <Check className="w-2.5 h-2.5" aria-hidden="true" />{tUi('explore:trackedChannels.tracked2')}{' '}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-[#8a8f98] tabular-nums">
                          <span>{card.audit.reelCount}{' '}{tUi('explore:trackedChannels.reels')}</span>
                          <span>·</span>
                          <span>{tUi('explore:trackedChannels.med')}{' '}{formatCompactViews(card.audit.medianViews, uiLanguage)}</span>
                          {card.audit.maxOutlierMultiplier >= 2 && (
                            <>
                              <span>·</span>
                              <span className="text-[#22c55e] font-semibold">
                                {card.audit.maxOutlierMultiplier.toFixed(1)}{tUi('explore:trackedChannels.xTop')}{' '}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                      <button
                        type="button"
                        onClick={() => setSelectedHandle(isSelected ? null : card.handle)}
                        className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[28px] px-2 -my-2 md:my-0 text-[11px] font-medium text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isSelected ? tUi('explore:auto.hideXRay') : tUi('explore:auto.channelXRay')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={removingHandle === card.handle}
                        data-testid={`tracked-creator-untrack-${card.handle}`}
                        onClick={() => void handleUntrackCreator(card.handle)}
                        aria-label={tUi('explore:auto.untrack', { v1: card.handle })}
                        className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[28px] px-2 -my-2 md:my-0 rounded-md text-[11px] text-[#8a8f98] hover:text-[#fb7185] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{tUi('explore:trackedChannels.untrack')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. 1-Screen Channel X-Ray Audit Panel (opens when clicking any tracked creator) */}
          {activeAudit && (
            <section
              aria-label={tUi('explore:auto.channelXRayAuditFor', { v1: activeAudit.handle })}
              data-testid="tracked-channel-xray-audit"
              className="rounded-2xl border border-[#38bdf8]/35 bg-[#111215] p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md border border-[#38bdf8]/30 bg-[#38bdf8]/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#38bdf8]">{tUi('explore:trackedChannels.channelXRayAudit')}{' '}</span>
                    <h2 className="text-base font-semibold text-[#f7f8f8]">
                      @{activeAudit.handle}
                    </h2>
                  </div>
                  <p className="text-xs text-[#8a8f98]">{tUi('explore:trackedChannels.computedFrom')}{' '}{activeAudit.audit.reelCount}{' '}{tUi('explore:trackedChannels.cachedReels')}{' '}
                    {activeAudit.lastSyncedAt
                      ? tUi('explore:trackedChannels.autoUpdatedShort', {
                          when: formatRelativeUpdated(
                            activeAudit.lastSyncedAt,
                            uiLanguage,
                            tUi('explore:trackedChannels.live')
                          ),
                        })
                      : tUi('explore:auto.queuedForBackgroundSync')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHandle(null)}
                  aria-label={tUi('explore:trackedChannels.closeChannelXRay')}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] rounded-lg border border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* 4 Key Audit Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8a8f98]">{tUi('explore:trackedChannels.medianViews')}{' '}</div>
                  <div className="mt-1 text-lg font-semibold text-[#f7f8f8] tabular-nums">
                    {formatCompactViews(activeAudit.audit.medianViews, uiLanguage)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8a8f98]">{tUi('explore:trackedChannels.breakoutRatio2x')}{' '}</div>
                  <div className="mt-1 text-lg font-semibold text-[#22c55e] tabular-nums">
                    {activeAudit.audit.breakoutRatioPct}%{' '}
                    <span className="text-xs font-normal text-[#8a8f98]">
                      ({activeAudit.audit.outlierCount}/{activeAudit.audit.reelCount})
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8a8f98]">{tUi('explore:trackedChannels.winningFormat')}{' '}</div>
                  <div className="mt-1 text-sm font-semibold text-[#38bdf8] truncate">
                    {(() => {
                      const cleanWinningFormat = formatVideoFormatBadgeLabel(
                        activeAudit.audit.winningFormat,
                        tUi
                      );
                      return cleanWinningFormat
                        ? `${cleanWinningFormat}${
                            activeAudit.audit.winningFormatAvgMultiplier
                              ? ` · ${activeAudit.audit.winningFormatAvgMultiplier.toFixed(1)}x`
                              : ''
                          }`
                        : 'Gathering data…';
                    })()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#8a8f98]">{tUi('explore:trackedChannels.sweetSpotDuration')}{' '}</div>
                  <div className="mt-1 text-sm font-semibold text-[#38bdf8] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{activeAudit.audit.sweetSpotDuration || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Recurring Hook Patterns */}
              {activeAudit.audit.recurringHooks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono text-[#8a8f98]">{tUi('explore:trackedChannels.recurringHooks')}</span>
                  {activeAudit.audit.recurringHooks.map((hook) => (
                    <span
                      key={hook}
                      className="rounded-md border border-[#8b5cf6]/30 bg-[#8b5cf6]/12 px-2.5 py-1 text-xs font-medium text-[#a78bfa]"
                    >
                      {hook}
                    </span>
                  ))}
                </div>
              )}

              {/* Top Winning Reels for this Creator */}
              {activeAudit.audit.topBreakoutReels.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#d0d6e0]">{tUi('explore:trackedChannels.topWinningReels')}{' '}</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeAudit.audit.topBreakoutReels.map((item) => {
                      const xrayPlayKey = `xray:${item.reel.shortcode}`;
                      const cleanFormatLabel = formatVideoFormatBadgeLabel(item.reel.video_format, tUi);
                      return (
                        <div
                          key={item.reel.shortcode}
                          data-testid={`tracked-xray-reel-card-${item.reel.shortcode}`}
                          className="rounded-xl border border-white/[0.09] bg-[#08090a] p-3 flex items-stretch gap-3"
                        >
                          <TrackedReelMediaFrame
                            reel={item.reel}
                            multiplier={item.multiplier}
                            isPlaying={activePlayingKey === xrayPlayKey}
                            isMuted={isVideoMuted}
                            onStartPlay={() => {
                              setIsVideoMuted(false);
                              setActivePlayingKey(xrayPlayKey);
                            }}
                            onStopPlay={() => setActivePlayingKey(null)}
                            onToggleMute={() => setIsVideoMuted((m) => !m)}
                            compact
                            testIdPrefix="tracked-xray"
                          />
                          <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold bg-[#22c55e]/12 border border-[#22c55e]/30 text-[#22c55e] tabular-nums">
                                  {item.multiplier.toFixed(1)}x
                                </span>
                                <span className="font-mono text-[11px] text-[#8a8f98] tabular-nums">
                                  {formatCompactViews(item.views, uiLanguage)}{' '}{tUi('explore:trackedChannels.views')}{' '}</span>
                                {cleanFormatLabel && (
                                  <span className="rounded border border-[#38bdf8]/30 bg-[#38bdf8]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#38bdf8] truncate max-w-[130px]">
                                    {cleanFormatLabel}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#d0d6e0] line-clamp-3 leading-relaxed">
                                {item.reel.title || item.reel.caption || tUi('explore:auto.reel2', { v1: item.reel.shortcode })}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onAdaptInStudio(item.reel)}
                                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[32px] px-3 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold shrink-0 cursor-pointer"
                              >
                                <span>{tUi('explore:trackedChannels.remix')}</span>
                                <ArrowRight className="w-3 h-3" aria-hidden="true" />
                              </button>
                              {item.reel.permalink && (
                                <a
                                  href={item.reel.permalink}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={tUi('explore:auto.openReelOnInstagram', { v1: item.reel.shortcode })}
                                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[32px] md:min-h-[32px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22]"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 4. Watchlist Breakout Feed (Outliers 2x+ vs Latest Posts) */}
          <section aria-label={tUi('explore:trackedChannels.watchlistBreakoutFeed')} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#22c55e]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#f7f8f8]">{tUi('explore:trackedChannels.watchlistFeed')}{' '}{selectedHandle ? `· @${selectedHandle}` : ''}
                </h2>
              </div>
              <div
                role="tablist"
                aria-label={tUi('explore:trackedChannels.watchlistFeedSort')}
                className="inline-flex items-center p-1 rounded-xl border border-white/[0.09] bg-[#111215] gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'outliers'}
                  data-testid="tracked-feed-filter-outliers"
                  onClick={() => setFeedMode('outliers')}
                  className={`min-h-[44px] md:min-h-[32px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    feedMode === 'outliers'
                      ? 'bg-[#ffffff] text-[#08090a]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >{tUi('explore:trackedChannels.outliers2x')}{' '}</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'latest'}
                  data-testid="tracked-feed-filter-latest"
                  onClick={() => setFeedMode('latest')}
                  className={`min-h-[44px] md:min-h-[32px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    feedMode === 'latest'
                      ? 'bg-[#ffffff] text-[#08090a]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >{tUi('explore:trackedChannels.latestPosts')}{' '}</button>
              </div>
            </div>

            {watchlistFeedReels.length === 0 ? (
              <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-8 text-center text-xs text-[#8a8f98]">{tUi('explore:trackedChannels.reelsForYourTrackedCreatorsAre')}{' '}</div>
            ) : (
              <div
                data-testid="tracked-watchlist-feed-grid"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5"
              >
                {watchlistFeedReels.slice(0, 24).map(({ reel, multiplier }) => {
                  const handle = normalizeInstagramHandle(reel.creator_handle);
                  const playKey = `watchlist:${reel.shortcode}`;
                  const cleanFormatLabel = formatVideoFormatBadgeLabel(reel.video_format, tUi);
                  return (
                    <article
                      key={reel.shortcode}
                      data-testid={`tracked-feed-card-${reel.shortcode}`}
                      className="rounded-xl border border-white/[0.09] bg-[#111215] overflow-hidden flex flex-col justify-between hover:border-white/[0.18] transition-colors"
                    >
                      <div>
                        <TrackedReelMediaFrame
                          reel={reel}
                          multiplier={multiplier}
                          isPlaying={activePlayingKey === playKey}
                          isMuted={isVideoMuted}
                          onStartPlay={() => {
                            setIsVideoMuted(false);
                            setActivePlayingKey(playKey);
                          }}
                          onStopPlay={() => setActivePlayingKey(null)}
                          onToggleMute={() => setIsVideoMuted((m) => !m)}
                          testIdPrefix="tracked-reel"
                        />
                        <div className="p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#8a8f98]">
                            <span className="truncate text-[#d0d6e0]">@{handle}</span>
                            {cleanFormatLabel && (
                              <span
                                data-testid={`tracked-format-badge-${reel.shortcode}`}
                                className="rounded border border-[#38bdf8]/30 bg-[#38bdf8]/12 px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#38bdf8] truncate max-w-[136px]"
                              >
                                {cleanFormatLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#d0d6e0] line-clamp-2 leading-relaxed">
                            {reel.title || reel.caption || tUi('explore:auto.trackedCreatorBreakoutReel')}
                          </p>
                        </div>
                      </div>

                      <div className="px-3.5 pb-3.5 pt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onAdaptInStudio(reel)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <span>{tUi('explore:trackedChannels.remixIntoProject')}</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {reel.permalink && (
                          <a
                            href={reel.permalink}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={tUi('explore:auto.openReelOnInstagram2', { v1: handle })}
                            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] rounded-lg border border-white/[0.1] bg-[#191a1f] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.22]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
