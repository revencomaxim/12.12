import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  Film,
  Link2,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Plus,
  Radar,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Wand2,
  X,
} from 'lucide-react';
import {
  BrandProfile,
  CopilotSelectedContext,
  ReferenceVideoItem,
  SocialPlatform,
  VaultItem,
} from '../types/aiBoard';
import {
  REFERENCE_VIDEO_FORMATS,
  createStarterReferenceVideos,
} from '../data/referenceVideoLibrary';
import {
  buildDefaultShotFrames,
  convertReferenceVideoToVaultItem,
  convertVaultItemToReferenceVideo,
  filterReferenceVideos,
  resolveVideoEmbedInfo,
  VideoRadarPlatformFilter,
} from '../utils/aiBoardUtils';
import { aiFetch } from '../utils/aiClientUtils';
import { isBrokenLegacyFakeInstagramItem } from '../utils/instagramPulseUtils';
import { extractInstagramShortcode } from '../utils/instagramEnrichmentPipeline';
import {
  RADAR_ROTATION_SCHEDULE,
  RADAR_SEEN_STORAGE_KEY,
  extractCanonicalVideoKey,
  formatMonochromeVideoMetrics,
  getRotatedDiscoveryAngle,
  mergeSeenVideoKeys,
  type RadarSortMode,
} from '../utils/copilotDiscoveryUtils';

import { ReelsResearchFeedView } from './ReelsResearchFeedView';
import type { DissectReelPayload, ReelWorkspaceTransferPayload } from '../types/reelsFeed';

interface AiBoardVideoDatabaseViewProps {
  activeBrand: BrandProfile;
  vaultItems: VaultItem[];
  scoutedVideos: ReferenceVideoItem[];
  onAddScoutedVideos: (videos: ReferenceVideoItem[]) => void;
  onSaveVideoToVault: (item: VaultItem) => void;
  onDeleteSavedVideo?: (vaultId: string) => void;
  onDropVideoOnBoard: (video: ReferenceVideoItem, openChatWithRemix?: boolean) => void;
  onTurnVideoIntoScript: (video: ReferenceVideoItem) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
  onDissectReelIntoScript?: (payload: DissectReelPayload) => void;
  onSendReelToVideoAnalyzer?: (payload: ReelWorkspaceTransferPayload) => void;
  onSendReelToBoardAgent?: (payload: ReelWorkspaceTransferPayload) => void;
}

interface LiveSearchSuggestionState {
  understoodIntent: string;
  refinedQueries: string[];
  videoIdeas: Array<{
    title: string;
    hook: string;
    visualAngle: string;
  }>;
}

const DIVERSE_TOPIC_PRESETS = [
  'Luxury Perfumes',
  'Product Commercials',
  'Fitness & Gym Motivation',
  'Coffee & Travel B-Roll',
  'Tech & Desk Setups',
  'Cinematic Storytelling',
];

interface LiveSocialMeta {
  thumbnailUrl?: string;
  videoUrl?: string;
  statsLabel?: string;
  durationLabel?: string;
  canonicalUrl?: string;
  viewCount?: number | null;
}

const socialMetaClientCache = new Map<string, LiveSocialMeta | null>();

function formatCompactViewCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${Math.round(count)} views`;
}

const VideoCardEmbeddedStage: React.FC<{
  video: ReferenceVideoItem;
  eagerEmbed?: boolean;
  onOpenVisualizer: (initialTab: 'storyboard' | 'embed', frameIdx?: number) => void;
  onFindLiveForTitle: (query: string) => void;
  onMetaLoaded?: () => void;
}> = ({ video, eagerEmbed = false, onOpenVisualizer, onMetaLoaded }) => {
  const frames = useMemo(() => buildDefaultShotFrames(video), [video]);
  const [imgFailed, setImgFailed] = useState(false);
  const [videoPlaybackFailed, setVideoPlaybackFailed] = useState(false);
  const [retriedBypassCache, setRetriedBypassCache] = useState(false);
  const [isPlayingInline, setIsPlayingInline] = useState(video.platform === 'youtube');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(eagerEmbed);

  // Strictly use native sourceUrl — NEVER play a YouTube video disguised as Instagram or TikTok
  const nativeUrl = video.sourceUrl || '';
  const embedInfo = useMemo(
    () =>
      resolveVideoEmbedInfo(nativeUrl, {
        autoplay: isPlayingInline && video.platform !== 'youtube',
      }),
    [nativeUrl, isPlayingInline, video.platform]
  );

  // Embed native platform iframes matching the card's actual platform (YouTube, TikTok, or Instagram /reel/embed/)
  const canEmbedNativeIframe =
    Boolean(embedInfo.isEmbeddable && embedInfo.embedUrl) &&
    ((video.platform === 'youtube' && embedInfo.platform === 'youtube') ||
      (video.platform === 'tiktok' && embedInfo.platform === 'tiktok') ||
      (video.platform === 'instagram' && embedInfo.platform === 'instagram'));

  const isVerticalVideo = useMemo(() => {
    if (video.platform === 'instagram' || video.platform === 'tiktok') return true;
    return (
      nativeUrl.toLowerCase().includes('/shorts/') ||
      video.formatStyle.toLowerCase().includes('9:16') ||
      video.formatStyle.toLowerCase().includes('vertical')
    );
  }, [video.platform, nativeUrl, video.formatStyle]);

  const socialCacheKey = nativeUrl.trim().toLowerCase();
  const [socialMeta, setSocialMeta] = useState<LiveSocialMeta | null>(() =>
    socialCacheKey ? socialMetaClientCache.get(socialCacheKey) ?? null : null
  );
  const [isFetchingMeta, setIsFetchingMeta] = useState(false);

  useEffect(() => {
    if (eagerEmbed || inView) return;
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eagerEmbed, inView]);

  // Always fetch REAL Instagram Reel cover + direct MP4 videoUrl + live stats (and TikTok covers)
  const needsLiveSocialMeta =
    (video.platform === 'instagram' && Boolean(nativeUrl)) ||
    (video.platform === 'tiktok' &&
      Boolean(nativeUrl) &&
      (!video.thumbnailUrl || video.thumbnailUrl.includes('ytimg.com')));

  useEffect(() => {
    if (!inView || !needsLiveSocialMeta || !socialCacheKey) return;
    if (socialMetaClientCache.has(socialCacheKey)) {
      setSocialMeta(socialMetaClientCache.get(socialCacheKey) ?? null);
      return;
    }
    let cancelled = false;
    setIsFetchingMeta(true);
    aiFetch(`/api/board/social-meta?url=${encodeURIComponent(nativeUrl)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LiveSocialMeta | null) => {
        if (cancelled) return;
        const val =
          data && (data.thumbnailUrl || data.videoUrl)
            ? {
                thumbnailUrl: data.thumbnailUrl,
                videoUrl: data.videoUrl,
                statsLabel: data.statsLabel,
                durationLabel: data.durationLabel,
                canonicalUrl: data.canonicalUrl,
                viewCount: data.viewCount,
              }
            : null;
        socialMetaClientCache.set(socialCacheKey, val);
        setSocialMeta(val);
        if (val && (typeof val.viewCount === 'number' || Boolean(val.statsLabel))) {
          onMetaLoaded?.();
        }
      })
      .catch(() => {
        if (!cancelled) socialMetaClientCache.set(socialCacheKey, null);
      })
      .finally(() => {
        if (!cancelled) setIsFetchingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inView, needsLiveSocialMeta, socialCacheKey, nativeUrl, onMetaLoaded]);

  const handleRefreshExpiredMedia = () => {
    if (retriedBypassCache || !nativeUrl || video.platform !== 'instagram') {
      setImgFailed(true);
      return;
    }
    setRetriedBypassCache(true);
    setImgFailed(false);
    setIsFetchingMeta(true);
    aiFetch(`/api/board/social-meta?url=${encodeURIComponent(nativeUrl)}&bypassCache=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LiveSocialMeta | null) => {
        if (data && (data.thumbnailUrl || data.videoUrl)) {
          const val: LiveSocialMeta = {
            thumbnailUrl: data.thumbnailUrl,
            videoUrl: data.videoUrl,
            statsLabel: data.statsLabel,
            durationLabel: data.durationLabel,
            canonicalUrl: data.canonicalUrl,
            viewCount: data.viewCount,
          };
          socialMetaClientCache.set(socialCacheKey, val);
          setSocialMeta(val);
          setVideoPlaybackFailed(false);
          if (typeof val.viewCount === 'number' || Boolean(val.statsLabel)) {
            onMetaLoaded?.();
          }
        } else {
          setImgFailed(true);
        }
      })
      .catch(() => setImgFailed(true))
      .finally(() => setIsFetchingMeta(false));
  };

  // Guard: never display a YouTube thumbnail or YouTube video on an Instagram or TikTok card
  const safeVideoThumb =
    video.platform !== 'youtube' && (video.thumbnailUrl || '').includes('ytimg.com')
      ? ''
      : video.thumbnailUrl || '';
  const remoteThumb =
    !imgFailed &&
    (socialMeta?.thumbnailUrl || safeVideoThumb || (video.platform === 'youtube' ? embedInfo.thumbnailUrl : ''))
      ? socialMeta?.thumbnailUrl || safeVideoThumb || (video.platform === 'youtube' ? embedInfo.thumbnailUrl : '')
      : '';

  const directInstagramVideoUrl =
    video.platform === 'instagram' && !videoPlaybackFailed
      ? socialMeta?.videoUrl ||
        (video.previewVideoUrl && !/youtu\.?be/i.test(video.previewVideoUrl)
          ? video.previewVideoUrl
          : '')
      : '';

  const firstFrame = frames[0];
  const moodColor = /^#[0-9a-fA-F]{6}$/.test(firstFrame?.colorMood || '')
    ? firstFrame.colorMood!
    : '#F28C28';

  const platformBadgeText =
    video.platform === 'instagram'
      ? 'INSTAGRAM REEL · 9:16'
      : video.platform === 'tiktok'
        ? 'TIKTOK · 9:16'
        : isVerticalVideo
          ? 'YOUTUBE SHORT · 9:16'
          : 'YOUTUBE · 16:9';

  const rawStatsDisplay = socialMeta?.statsLabel || video.viewsLabel || '';
  const liveStatsDisplay = rawStatsDisplay.replace(/\b0\s+views?\s*·?\s*/gi, '').trim();

  return (
    <div ref={stageRef} className="flex flex-col gap-2 h-full justify-between">
      {/* Authentic Per-Platform Video Stage — Real Instagram Cover, Native TikTok Player v1, Native YouTube Player */}
      <div
        className="relative w-full rounded-xl overflow-hidden border border-[var(--ab-border)] bg-[#070B0E] flex items-center justify-center"
        style={
          canEmbedNativeIframe && isPlayingInline
            ? undefined
            : {
                background: `radial-gradient(circle at 78% 22%, ${moodColor}3D 0%, rgba(15, 23, 30, 0.96) 58%, #070B0E 100%)`,
              }
        }
      >
        {/* Top-left authentic Platform Badge */}
        <div
          data-testid={`ref-video-platform-badge-${video.id}`}
          className={`absolute top-2 left-2 z-20 px-2 py-0.5 rounded-md text-[9px] font-mono font-bold tracking-wider uppercase border backdrop-blur-md ${
            video.platform === 'instagram'
              ? 'bg-pink-500/25 text-pink-100 border-pink-400/50'
              : video.platform === 'tiktok'
                ? 'bg-cyan-500/25 text-cyan-100 border-cyan-400/50'
                : 'bg-red-500/25 text-red-100 border-red-400/50'
          }`}
        >
          {platformBadgeText}
        </div>

        {video.platform !== 'instagram' && canEmbedNativeIframe && embedInfo.embedUrl ? (
          <div
            className={`relative bg-black bg-cover bg-center overflow-hidden ${
              isVerticalVideo
                ? 'w-[180px] sm:w-[196px] aspect-[9/16] max-h-[295px] mx-auto'
                : 'w-full aspect-video max-h-[265px]'
            }`}
            style={remoteThumb ? { backgroundImage: `url("${remoteThumb}")` } : undefined}
          >
            {inView && isPlayingInline ? (
              <iframe
                data-testid={`ref-video-inline-player-${video.id}`}
                src={embedInfo.embedUrl}
                title={video.title}
                className="w-full h-full border-0 relative z-10"
                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
              />
            ) : (
              <div className="relative w-full h-full">
                {remoteThumb && (
                  <img
                    src={remoteThumb}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/35 flex flex-col items-center justify-center p-3">
                  <button
                    type="button"
                    data-testid={`ref-video-play-inline-${video.id}`}
                    aria-label={`Play ${video.platform} ${video.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsPlayingInline(true);
                    }}
                    className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-xl border border-white/30 cursor-pointer transition-transform hover:scale-105 bg-gradient-to-tr from-[#00F2EA] via-[#111827] to-[#FF0050]"
                  >
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </button>
                  <div className="mt-2 px-2 py-0.5 rounded-full bg-black/70 border border-white/15 text-[10px] font-medium text-white/95 truncate max-w-full">
                    {video.creatorHandle}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Real Instagram Reel: Playable Inline MP4 Video Stream OR Live Instagram Embed Fallback inside 9:16 stage! */
          <div className="relative w-[180px] sm:w-[196px] aspect-[9/16] max-h-[295px] mx-auto bg-black overflow-hidden">
            {isPlayingInline && directInstagramVideoUrl ? (
              <video
                data-testid={`ref-video-inline-player-${video.id}`}
                src={directInstagramVideoUrl}
                poster={remoteThumb || undefined}
                controls
                autoPlay
                playsInline
                loop
                onError={() => {
                  setVideoPlaybackFailed(true);
                  if (!embedInfo.embedUrl) {
                    setIsPlayingInline(false);
                  }
                }}
                className="w-full h-full object-cover bg-black"
              />
            ) : isPlayingInline && canEmbedNativeIframe && embedInfo.embedUrl ? (
              <iframe
                data-testid={`ref-video-inline-player-${video.id}`}
                src={embedInfo.embedUrl}
                title={video.title}
                className="w-full h-full border-0 relative z-10 bg-black"
                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
              />
            ) : (
              <>
                {remoteThumb ? (
                  <img
                    src={remoteThumb}
                    alt={`${video.title} Instagram Reel cover`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={handleRefreshExpiredMedia}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center p-3 text-center"
                    style={{
                      background: `radial-gradient(circle at 70% 20%, ${moodColor}44 0%, #101920 60%, #070B0E 100%)`,
                    }}
                  >
                    {isFetchingMeta && <Loader2 className="w-5 h-5 animate-spin text-pink-300" />}
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/20 to-black/30 p-2.5 flex flex-col items-center justify-end gap-1.5 text-center">
                  {directInstagramVideoUrl || (canEmbedNativeIframe && embedInfo.embedUrl) ? (
                    <button
                      type="button"
                      data-testid={`ref-video-play-inline-${video.id}`}
                      aria-label={`Play Instagram Reel ${video.title} inline`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlayingInline(true);
                      }}
                      className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-xl border border-white/35 transition-transform hover:scale-105 bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] my-auto cursor-pointer"
                    >
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </button>
                  ) : nativeUrl ? (
                    <a
                      href={socialMeta?.canonicalUrl || nativeUrl}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`ref-video-open-native-${video.id}`}
                      aria-label={`Watch ${video.title} on Instagram`}
                      onClick={(e) => e.stopPropagation()}
                      className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-xl border border-white/35 transition-transform hover:scale-105 bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] my-auto"
                    >
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </a>
                  ) : null}

                  <div className="px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-semibold text-white truncate max-w-full">
                    {video.creatorHandle}
                  </div>
                  {liveStatsDisplay && (
                    <div className="text-[9px] font-mono text-pink-200/95 truncate max-w-full bg-black/65 px-2 py-0.5 rounded">
                      {liveStatsDisplay}
                    </div>
                  )}
                  <div className="flex items-center gap-1 w-full">
                    {nativeUrl && (
                      <a
                        href={socialMeta?.canonicalUrl || nativeUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 min-h-[28px] px-2 py-1 rounded-lg bg-gradient-to-r from-[#DD2A7B] to-[#8134AF] text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 hover:opacity-95"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Instagram
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenVisualizer(
                          directInstagramVideoUrl || canEmbedNativeIframe ? 'embed' : 'storyboard',
                          0
                        );
                      }}
                      className="min-h-[28px] px-2 py-1 rounded-lg bg-black/75 border border-white/20 text-white text-[10px] font-medium hover:border-pink-400 cursor-pointer"
                    >
                      Shots
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Compact Stage Footer */}
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--ab-muted)]">
        <span className="truncate">
          {socialMeta?.durationLabel || video.durationLabel || (isVerticalVideo ? '0:35' : 'Video')} ·{' '}
          {video.platform === 'instagram'
            ? 'instagram.com · 9:16'
            : video.platform === 'tiktok'
              ? 'tiktok.com · 9:16'
              : isVerticalVideo
                ? 'youtube.com/shorts · 9:16'
                : 'youtube.com · 16:9'}
        </span>
        <button
          type="button"
          data-testid={`ref-video-visualize-btn-${video.id}`}
          onClick={() =>
            onOpenVisualizer(
              canEmbedNativeIframe || Boolean(directInstagramVideoUrl) ? 'embed' : 'storyboard',
              0
            )
          }
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ab-text)] hover:text-[var(--ab-accent)] cursor-pointer shrink-0"
        >
          <Maximize2 className="w-3 h-3" />
          Theater &amp; Shots
        </button>
      </div>
    </div>
  );
};

export const AiBoardVideoDatabaseView: React.FC<AiBoardVideoDatabaseViewProps> = ({
  activeBrand,
  vaultItems,
  scoutedVideos,
  onAddScoutedVideos,
  onSaveVideoToVault,
  onDeleteSavedVideo,
  onDropVideoOnBoard,
  onTurnVideoIntoScript,
  onSelectCopilotContext,
  onDissectReelIntoScript,
  onSendReelToVideoAnalyzer,
  onSendReelToBoardAgent,
}) => {
  const [workspaceMode, setWorkspaceMode] = useState<'reels-feed' | 'radar'>('reels-feed');
  const [nicheQuery, setNicheQuery] = useState('');
  const [scoutPlatform, setScoutPlatform] = useState('All Videos');
  const [scoutFormat, setScoutFormat] = useState<string>('All Formats');
  const [autoSaveToDb, setAutoSaveToDb] = useState(false);

  const [isScouting, setIsScouting] = useState(false);
  const [isLoadingLiveFeed, setIsLoadingLiveFeed] = useState(false);
  const [scoutError, setScoutError] = useState<string | null>(null);
  const [scoutStatusMessage, setScoutStatusMessage] = useState<string | null>(null);
  const [citations, setCitations] = useState<Array<{ uri: string; title: string }>>([]);

  // Real-time AI Search Intelligence (analyzes whatever user types as they type — e.g. "perfumes")
  const [isAnalyzingQuery, setIsAnalyzingQuery] = useState(false);
  const [liveSuggestions, setLiveSuggestions] = useState<LiveSearchSuggestionState | null>(null);
  const [showIdeaCards, setShowIdeaCards] = useState(false);
  const suggestAbortRef = useRef<AbortController | null>(null);

  // Direct Link Ingestion (Instagram Reel / TikTok / YouTube via Bright Data Instagram Scraper pipeline)
  const [directLinkInput, setDirectLinkInput] = useState('');
  const [isIngestingLink, setIsIngestingLink] = useState(false);

  // Batch Instagram view hydration & sync state (cache-only on load, batched `/trigger` on explicit Sync IG Views)
  const [igViewsByShortcode, setIgViewsByShortcode] = useState<Record<string, number | null>>({});
  const [socialMetaVersion, setSocialMetaVersion] = useState(0);
  const [isSyncingIgViews, setIsSyncingIgViews] = useState(false);

  // Library filters (synced with scoutPlatform — supports Instagram Reels, YouTube Shorts, TikTok, All Platforms, View Range & Sort)
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<VideoRadarPlatformFilter>('all');
  const [formatFilter, setFormatFilter] = useState<string>('All Formats');
  const [viewRangeFilter, setViewRangeFilter] = useState<
    'all' | 'under-1k' | '1k' | '2k' | '10k' | '100k' | '500k' | '1m'
  >('all');
  const [sortBy, setSortBy] = useState<'default' | 'views-desc' | 'views-asc'>('default');
  const [originFilter, setOriginFilter] = useState<'all' | 'ai-scout' | 'saved' | 'curated'>('all');
  const [droppedIds, setDroppedIds] = useState<Record<string, boolean>>({});
  const [modalVideoFailed, setModalVideoFailed] = useState(false);

  // Anti-repeat seen-video memory (persisted in localStorage, capped at 500) + Refresh/Angle rotation
  const [seenVideoKeys, setSeenVideoKeys] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(RADAR_SEEN_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [refreshSeed, setRefreshSeed] = useState<number>(0);
  const [radarSortMode, setRadarSortMode] = useState<RadarSortMode>('breakout-outliers');
  const [activeDiscoveryAngle, setActiveDiscoveryAngle] = useState<string>(
    () => getRotatedDiscoveryAngle(0, 'breakout-outliers').label
  );
  const lastRadarQueryRef = useRef<string>('');

  const persistSeenKeys = useCallback((nextKeys: string[]) => {
    setSeenVideoKeys(nextKeys);
    try {
      window.localStorage.setItem(RADAR_SEEN_STORAGE_KEY, JSON.stringify(nextKeys));
    } catch {
      // ignore quota errors
    }
  }, []);

  const recordSeenVideos = useCallback(
    (videos: ReferenceVideoItem[]) => {
      const incomingKeys = videos
        .map((v) =>
          extractCanonicalVideoKey({
            id: v.id,
            videoId: v.id,
            url: v.sourceUrl,
            platform: v.platform,
          })
        )
        .filter(Boolean);
      if (incomingKeys.length === 0) return;
      setSeenVideoKeys((prev) => {
        const merged = mergeSeenVideoKeys(prev, incomingKeys);
        try {
          window.localStorage.setItem(RADAR_SEEN_STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // ignore quota errors
        }
        return merged;
      });
    },
    []
  );

  const handleResetSeenHistory = useCallback(() => {
    persistSeenKeys([]);
    setRefreshSeed(0);
    lastRadarQueryRef.current = '';
    setScoutStatusMessage('Cleared seen video history — next search will discover a fresh pool.');
  }, [persistSeenKeys]);

  const handleChangeScoutPlatform = (nextVal: string) => {
    setScoutPlatform(nextVal);
    const lower = nextVal.toLowerCase();
    if (lower.includes('instagram') || lower.includes('reel')) {
      setPlatformFilter('instagram');
    } else if (lower.includes('tiktok')) {
      setPlatformFilter('tiktok');
    } else if (lower.includes('youtube short')) {
      setPlatformFilter('youtube-shorts');
    } else if (lower.includes('youtube') || lower.includes('long')) {
      setPlatformFilter('youtube-long');
    } else {
      setPlatformFilter('all');
    }
  };

  const handleChangePlatformFilter = (nextPlat: VideoRadarPlatformFilter) => {
    setPlatformFilter(nextPlat);
    if (nextPlat === 'instagram') {
      setScoutPlatform('Instagram Reels (9:16 Vertical)');
    } else if (nextPlat === 'tiktok') {
      setScoutPlatform('TikTok (9:16 Vertical)');
    } else if (nextPlat === 'youtube-shorts' || nextPlat === 'youtube') {
      setScoutPlatform('YouTube Shorts (9:16 Vertical)');
    } else if (nextPlat === 'youtube-long') {
      setScoutPlatform('YouTube Long-Form (16:9)');
    } else {
      setScoutPlatform('All Videos');
    }
  };

  // In-Site Video Visualizer Modal
  const [visualizingVideo, setVisualizingVideo] = useState<ReferenceVideoItem | null>(null);
  const [visualizerTab, setVisualizerTab] = useState<'storyboard' | 'embed'>('storyboard');
  const [modalFrameIdx, setModalFrameIdx] = useState(0);
  const [isAutoPlayingFrames, setIsAutoPlayingFrames] = useState(true);

  const starterLibrary = useMemo(
    () => createStarterReferenceVideos(activeBrand.id),
    [activeBrand.id]
  );

  const savedVideoItems = useMemo(() => {
    return vaultItems
      .map((v) => convertVaultItemToReferenceVideo(v))
      .filter((v): v is ReferenceVideoItem => Boolean(v));
  }, [vaultItems]);

  const savedTitleToVaultId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of vaultItems) {
      if (item.kind === 'video') {
        map.set(item.title.trim().toLowerCase(), item.id);
      }
    }
    return map;
  }, [vaultItems]);

  // Combine scouted -> starter library (IG Reels + YT Shorts + TikTok) -> saved items
  // Automatically purge any broken legacy fake Instagram items (where old YouTube IDs were cached)
  const combinedDatabase = useMemo(() => {
    const seen = new Set<string>();
    const merged: ReferenceVideoItem[] = [];
    for (const item of [...scoutedVideos, ...starterLibrary, ...savedVideoItems]) {
      if (isBrokenLegacyFakeInstagramItem(item)) continue;
      const key = item.title.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }, [scoutedVideos, starterLibrary, savedVideoItems]);

  const videosWithLiveViews = useMemo(() => {
    return combinedDatabase.map((vid) => {
      const cleanExisting = (vid.viewsLabel || '').replace(/\b0\s+views?\s*·?\s*/gi, '').trim();
      const igExt =
        vid.platform === 'instagram' && vid.sourceUrl
          ? extractInstagramShortcode(vid.sourceUrl)
          : null;
      const hydratedViews = igExt ? igViewsByShortcode[igExt.shortcode] : null;
      const socialMeta = vid.sourceUrl
        ? socialMetaClientCache.get(vid.sourceUrl.trim().toLowerCase())
        : null;
      const socialViews =
        typeof socialMeta?.viewCount === 'number' && socialMeta.viewCount > 0
          ? socialMeta.viewCount
          : null;
      const resolvedNumericViews =
        typeof hydratedViews === 'number' && hydratedViews > 0 ? hydratedViews : socialViews;
      const socialStatsClean = (socialMeta?.statsLabel || '')
        .replace(/\b0\s+views?\s*·?\s*/gi, '')
        .trim();

      let nextViewsLabel = cleanExisting;
      if (resolvedNumericViews && resolvedNumericViews > 0) {
        const viewText = formatCompactViewCount(resolvedNumericViews);
        if (!/\bviews?\b/i.test(nextViewsLabel)) {
          nextViewsLabel = [viewText, nextViewsLabel].filter(Boolean).join(' · ');
        }
      } else if (socialStatsClean && !/\bviews?\b/i.test(nextViewsLabel)) {
        nextViewsLabel = [socialStatsClean, nextViewsLabel].filter(Boolean).join(' · ');
      }

      if (nextViewsLabel === (vid.viewsLabel || '')) return vid;
      return {
        ...vid,
        ...(nextViewsLabel ? { viewsLabel: nextViewsLabel } : {}),
      };
    });
  }, [combinedDatabase, igViewsByShortcode, socialMetaVersion]);

  const platformCounts = useMemo(() => {
    return {
      all: videosWithLiveViews.length,
      instagram: filterReferenceVideos(videosWithLiveViews, { platform: 'instagram' }).length,
      youtubeShorts: filterReferenceVideos(videosWithLiveViews, { platform: 'youtube-shorts' }).length,
      tiktok: filterReferenceVideos(videosWithLiveViews, { platform: 'tiktok' }).length,
    };
  }, [videosWithLiveViews]);

  const radarInstagramItems = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ shortcode: string; url: string; kind: 'reel' | 'p'; title: string }> = [];
    for (const vid of combinedDatabase) {
      if (vid.platform !== 'instagram' || !vid.sourceUrl) continue;
      const ext = extractInstagramShortcode(vid.sourceUrl);
      if (!ext || seen.has(ext.shortcode)) continue;
      seen.add(ext.shortcode);
      out.push({
        shortcode: ext.shortcode,
        url: ext.canonicalUrl,
        kind: ext.kind,
        title: vid.title,
      });
    }
    return out;
  }, [combinedDatabase]);

  const hydrateCachedRadarIgMetrics = useCallback(async (shortcodes: string[]): Promise<number> => {
    if (shortcodes.length === 0) return 0;
    try {
      const resp = await aiFetch(
        `/api/instagram/videos/metrics?shortcodes=${encodeURIComponent(shortcodes.slice(0, 40).join(','))}`
      );
      if (!resp.ok) return 0;
      const data = (await resp.json()) as {
        metrics?: Record<string, { views: number | null }>;
        pendingCount?: number;
      };
      if (data.metrics) {
        const nextMap: Record<string, number | null> = {};
        for (const [sc, entry] of Object.entries(data.metrics)) {
          nextMap[sc] = typeof entry.views === 'number' && entry.views > 0 ? entry.views : null;
        }
        setIgViewsByShortcode((prev) => ({ ...prev, ...nextMap }));
      }
      return Number(data.pendingCount || 0);
    } catch {
      return 0;
    }
  }, []);

  useEffect(() => {
    const codes = radarInstagramItems.map((i) => i.shortcode);
    if (codes.length > 0) {
      void hydrateCachedRadarIgMetrics(codes);
    }
  }, [radarInstagramItems, hydrateCachedRadarIgMetrics]);

  const pollRadarIgMetrics = useCallback(
    (codes: string[], attempt = 1) => {
      if (attempt > 36 || codes.length === 0) {
        setIsSyncingIgViews(false);
        return;
      }
      const delayMs = attempt === 1 ? 3000 : 6000;
      window.setTimeout(() => {
        void hydrateCachedRadarIgMetrics(codes).then((pending) => {
          if (pending > 0) {
            pollRadarIgMetrics(codes, attempt + 1);
          } else {
            setIsSyncingIgViews(false);
          }
        });
      }, delayMs);
    },
    [hydrateCachedRadarIgMetrics]
  );

  const handleBatchSyncIgViews = async () => {
    if (isSyncingIgViews || radarInstagramItems.length === 0) return;
    setIsSyncingIgViews(true);
    setScoutError(null);
    try {
      const resp = await aiFetch('/api/instagram/videos/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: radarInstagramItems.map((it) => ({
            shortcode: it.shortcode,
            url: it.url,
            kind: it.kind,
            title: it.title,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        records?: Array<{ shortcode: string; views: number | null }>;
        queuedCount?: number;
        brightDataConfigured?: boolean;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not sync Instagram views.');
      }
      if (Array.isArray(data.records)) {
        const nextMap: Record<string, number | null> = {};
        for (const r of data.records) {
          nextMap[r.shortcode] = typeof r.views === 'number' && r.views > 0 ? r.views : null;
        }
        setIgViewsByShortcode((prev) => ({ ...prev, ...nextMap }));
      }
      if (data.brightDataConfigured === false) {
        setScoutStatusMessage('Add BRIGHTDATA_API_KEY in AI Studio Secrets to pull real Instagram views.');
        setIsSyncingIgViews(false);
        return;
      }
      if (data.queuedCount && data.queuedCount > 0) {
        setScoutStatusMessage(
          `Enriching ${data.queuedCount} Instagram video${data.queuedCount === 1 ? '' : 's'} via Bright Data batch job...`
        );
        pollRadarIgMetrics(radarInstagramItems.map((i) => i.shortcode));
      } else {
        setScoutStatusMessage('All Instagram Radar metrics are fresh (24h cache cooldown active).');
        setIsSyncingIgViews(false);
      }
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Failed to sync Instagram views.');
      setIsSyncingIgViews(false);
    }
  };

  const viewBounds = useMemo(() => {
    switch (viewRangeFilter) {
      case 'under-1k':
        return { minViews: 0, maxViews: 999 };
      case '1k':
        return { minViews: 1000, maxViews: undefined };
      case '2k':
        return { minViews: 2000, maxViews: undefined };
      case '10k':
        return { minViews: 10000, maxViews: undefined };
      case '100k':
        return { minViews: 100000, maxViews: undefined };
      case '500k':
        return { minViews: 500000, maxViews: undefined };
      case '1m':
        return { minViews: 1000000, maxViews: undefined };
      case 'all':
      default:
        return { minViews: 0, maxViews: undefined };
    }
  }, [viewRangeFilter]);

  const filteredVideos = useMemo(
    () =>
      filterReferenceVideos(videosWithLiveViews, {
        query: searchQuery,
        platform: platformFilter,
        formatStyle: formatFilter,
        origin: originFilter,
        minViews: viewBounds.minViews,
        maxViews: viewBounds.maxViews,
        sortBy,
      }),
    [videosWithLiveViews, searchQuery, platformFilter, formatFilter, originFilter, viewBounds, sortBy]
  );

  const activeModalFrames = useMemo(
    () => (visualizingVideo ? buildDefaultShotFrames(visualizingVideo) : []),
    [visualizingVideo]
  );

  const activeModalEmbed = useMemo(
    () =>
      visualizingVideo
        ? resolveVideoEmbedInfo(visualizingVideo.sourceUrl, { autoplay: true })
        : null,
    [visualizingVideo]
  );

  const activeModalInstagramMeta = useMemo(() => {
    if (!visualizingVideo || visualizingVideo.platform !== 'instagram') return null;
    const key = (visualizingVideo.sourceUrl || '').trim().toLowerCase();
    return key ? socialMetaClientCache.get(key) ?? null : null;
  }, [visualizingVideo]);

  const activeModalInstagramVideoUrl =
    activeModalInstagramMeta?.videoUrl ||
    (visualizingVideo?.platform === 'instagram' &&
    visualizingVideo.previewVideoUrl &&
    !/youtu\.?be/i.test(visualizingVideo.previewVideoUrl)
      ? visualizingVideo.previewVideoUrl
      : '');

  // Real-time AI query comprehension & suggestions while typing (debounced 420ms)
  useEffect(() => {
    const trimmed = nicheQuery.trim();
    if (trimmed.length < 3) {
      suggestAbortRef.current?.abort();
      setIsAnalyzingQuery(false);
      setLiveSuggestions(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setIsAnalyzingQuery(true);
      try {
        const resp = await aiFetch('/api/board/search-suggestions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: trimmed,
            brandName: activeBrand.name,
            brandVoiceSummary: `${activeBrand.voiceSummary} (${activeBrand.toneAttributes.join(', ')})`,
          }),
        });
        if (!resp.ok || controller.signal.aborted) return;
        const data = (await resp.json()) as Partial<LiveSearchSuggestionState>;
        if (controller.signal.aborted) return;
        if (
          data.understoodIntent ||
          (Array.isArray(data.refinedQueries) && data.refinedQueries.length > 0) ||
          (Array.isArray(data.videoIdeas) && data.videoIdeas.length > 0)
        ) {
          setLiveSuggestions({
            understoodIntent: data.understoodIntent || '',
            refinedQueries: Array.isArray(data.refinedQueries) ? data.refinedQueries : [],
            videoIdeas: Array.isArray(data.videoIdeas) ? data.videoIdeas : [],
          });
        }
      } catch {
        // Silent cancel or background failure — never block manual search
      } finally {
        if (!controller.signal.aborted) {
          setIsAnalyzingQuery(false);
        }
      }
    }, 420);

    return () => {
      window.clearTimeout(timer);
    };
  }, [nicheQuery, activeBrand.name, activeBrand.voiceSummary, activeBrand.toneAttributes]);

  useEffect(() => {
    return () => suggestAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!visualizingVideo || visualizerTab !== 'storyboard' || !isAutoPlayingFrames) return;
    if (activeModalFrames.length <= 1) return;
    const timer = window.setInterval(() => {
      setModalFrameIdx((prev) => (prev + 1) % activeModalFrames.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [visualizingVideo, visualizerTab, isAutoPlayingFrames, activeModalFrames.length]);

  useEffect(() => {
    if (!visualizingVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisualizingVideo(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visualizingVideo]);

  const handleOpenVisualizer = (
    video: ReferenceVideoItem,
    preferredTab: 'storyboard' | 'embed',
    initialFrameIdx = 0
  ) => {
    const embed = resolveVideoEmbedInfo(video.sourceUrl);
    const cachedMeta = video.sourceUrl
      ? socialMetaClientCache.get(video.sourceUrl.trim().toLowerCase()) ?? null
      : null;
    const hasDirectIgMp4 =
      video.platform === 'instagram' &&
      Boolean(
        cachedMeta?.videoUrl ||
          (video.previewVideoUrl && !/youtu\.?be/i.test(video.previewVideoUrl))
      );
    setVisualizingVideo(video);
    setModalVideoFailed(false);
    setModalFrameIdx(initialFrameIdx);
    setIsAutoPlayingFrames(true);
    setVisualizerTab(
      preferredTab === 'embed' && (embed.isEmbeddable || hasDirectIgMp4) ? 'embed' : 'storyboard'
    );
  };

  const handleIngestDirectLink = async (overrideUrl?: string) => {
    const rawUrl = (overrideUrl ?? directLinkInput).trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      setScoutError('Paste a valid Instagram Reel, TikTok, or YouTube URL starting with https://');
      return;
    }
    setScoutError(null);
    setScoutStatusMessage(null);
    setIsIngestingLink(true);
    try {
      const lower = rawUrl.toLowerCase();
      if (lower.includes('instagram.com') || lower.includes('tiktok.com')) {
        const resp = await aiFetch(
          `/api/board/social-meta?url=${encodeURIComponent(rawUrl)}&enrich=1`
        );
        const data = (await resp.json().catch(() => ({}))) as {
          platform?: 'instagram' | 'tiktok';
          shortcode?: string;
          videoId?: string;
          canonicalUrl?: string;
          creatorHandle?: string;
          title?: string;
          caption?: string;
          statsLabel?: string;
          durationLabel?: string;
          viewCount?: number | null;
          thumbnailUrl?: string;
          videoUrl?: string;
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || 'Could not load metadata for this link.');
        }
        const plat: SocialPlatform = data.platform === 'tiktok' ? 'tiktok' : 'instagram';
        const cleanStats = (data.statsLabel || '').replace(/\b0\s+views?\s*·?\s*/gi, '').trim();
        const newItem: ReferenceVideoItem = {
          id: `link-${plat}-${data.shortcode || data.videoId || Date.now()}`,
          brandId: activeBrand.id,
          title: (data.title || `${plat === 'instagram' ? 'Instagram Reel' : 'TikTok Video'}`).slice(0, 140),
          creatorHandle: data.creatorHandle || `@${plat}`,
          platform: plat,
          sourceUrl: data.canonicalUrl || rawUrl,
          thumbnailUrl: data.thumbnailUrl || undefined,
          previewVideoUrl: data.videoUrl || undefined,
          ...(cleanStats ? { viewsLabel: cleanStats } : {}),
          durationLabel: data.durationLabel || '0:30',
          niche: activeBrand.niche || 'Reference Link',
          formatStyle: '9:16 Vertical Reel',
          openingHook: data.caption ? data.caption.slice(0, 180) : 'Direct link ingested for hook & pacing breakdown.',
          visualFormula: '9:16 native vertical framing with direct inline playback.',
          whyItTrends:
            typeof data.viewCount === 'number' && data.viewCount > 0
              ? `Verified ${data.viewCount.toLocaleString()} views via Bright Data Instagram Scraper.`
              : 'Added from direct link; background view enrichment scheduled.',
          voiceFitReason: `Saved directly to ${activeBrand.name} Video Radar for remixing.`,
          remakeBlueprint: `Adapt this ${plat} format into ${activeBrand.name}'s signature angle.`,
          tags: ['direct-link', plat],
          origin: 'ai-scout',
          createdAt: new Date().toISOString(),
        };
        onAddScoutedVideos([newItem]);
        if (plat === 'instagram' && data.shortcode) {
          if (typeof data.viewCount === 'number' && data.viewCount > 0) {
            setIgViewsByShortcode((prev) => ({ ...prev, [data.shortcode!]: data.viewCount! }));
          } else {
            pollRadarIgMetrics([data.shortcode]);
          }
        }
        if (autoSaveToDb && !savedTitleToVaultId.has(newItem.title.trim().toLowerCase())) {
          try {
            onSaveVideoToVault(convertReferenceVideoToVaultItem(newItem, activeBrand.id));
          } catch {
            // non-fatal
          }
        }
        setPlatformFilter(plat === 'instagram' ? 'instagram' : 'tiktok');
        setDirectLinkInput('');
        setScoutStatusMessage(
          typeof data.viewCount === 'number' && data.viewCount > 0
            ? `Added ${newItem.creatorHandle} Reel (${data.viewCount.toLocaleString()} verified views).`
            : `Added ${newItem.creatorHandle} link to Video Radar & queued background view enrichment.`
        );
      } else {
        // YouTube direct URL
        const embed = resolveVideoEmbedInfo(rawUrl);
        const newItem: ReferenceVideoItem = {
          id: `link-youtube-${Date.now()}`,
          brandId: activeBrand.id,
          title: `YouTube Reference (${embed.videoId || 'Link'})`,
          creatorHandle: '@youtube',
          platform: 'youtube',
          sourceUrl: rawUrl,
          thumbnailUrl: embed.thumbnailUrl || undefined,
          durationLabel: rawUrl.includes('/shorts/') ? '0:45' : '5:00',
          niche: activeBrand.niche || 'Reference Link',
          formatStyle: rawUrl.includes('/shorts/') ? '9:16 Vertical Short' : '16:9 Long-Form',
          openingHook: 'Direct YouTube link ingested for visual reference.',
          visualFormula: 'Embedded native YouTube reference player.',
          whyItTrends: 'Curated directly from link.',
          voiceFitReason: `Saved to ${activeBrand.name} Video Radar.`,
          remakeBlueprint: `Study the opening 5 seconds and adapt for ${activeBrand.name}.`,
          tags: ['direct-link', 'youtube'],
          origin: 'ai-scout',
          createdAt: new Date().toISOString(),
        };
        onAddScoutedVideos([newItem]);
        setDirectLinkInput('');
        setScoutStatusMessage('Added YouTube reference link to Video Radar.');
      }
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Unable to ingest this video link.');
    } finally {
      setIsIngestingLink(false);
    }
  };

  const handleFetchLiveVideos = async (overrideNiche?: string, forceRefresh = false) => {
    const rawCandidate = (overrideNiche ?? nicheQuery).trim();
    if (/^https?:\/\/(?:www\.)?(?:instagram\.com|tiktok\.com|youtube\.com|youtu\.be)\//i.test(rawCandidate)) {
      await handleIngestDirectLink(rawCandidate);
      return;
    }
    const targetNiche =
      rawCandidate || activeBrand.niche || 'trending product commercials';
    if (overrideNiche !== undefined) setNicheQuery(overrideNiche);
    setScoutError(null);
    setScoutStatusMessage(null);
    setIsLoadingLiveFeed(true);

    const querySignature = `${targetNiche.toLowerCase()}::${scoutPlatform}::${scoutFormat}::${radarSortMode}`;
    const isRepeatOrRefresh =
      forceRefresh || (lastRadarQueryRef.current === querySignature && lastRadarQueryRef.current !== '');
    const nextRefreshSeed = isRepeatOrRefresh ? refreshSeed + 1 : 0;
    lastRadarQueryRef.current = querySignature;
    const rotatedAngle = getRotatedDiscoveryAngle(
      nextRefreshSeed,
      isRepeatOrRefresh ? undefined : radarSortMode
    );

    try {
      const resp = await aiFetch('/api/board/live-videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: targetNiche,
          platform: scoutPlatform,
          format: scoutFormat,
          brandId: activeBrand.id,
          limit: 6,
          refreshSeed: nextRefreshSeed,
          sortMode: rotatedAngle.sortMode,
          timeWindow: rotatedAngle.timeWindow,
          bypassCache: isRepeatOrRefresh,
          seenKeys: seenVideoKeys,
        }),
      });
      const rawBody = await resp.text();
      let data: {
        videos?: ReferenceVideoItem[];
        instagramPendingCodes?: string[];
        discoveryAngle?: string;
        error?: string;
      } = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
      } catch {
        throw new Error(`Live video stream returned HTTP ${resp.status}. Please retry.`);
      }
      if (!resp.ok) {
        throw new Error(data.error || `Live video stream failed (HTTP ${resp.status}).`);
      }

      const rawFound = Array.isArray(data.videos) ? data.videos : [];
      const seenSet = new Set(seenVideoKeys);
      const batchDedup = new Set<string>();
      const found = rawFound.filter((vid) => {
        const key = extractCanonicalVideoKey({
          id: vid.id,
          videoId: vid.id,
          url: vid.sourceUrl,
          platform: vid.platform,
        });
        if (!key) return true;
        if (seenSet.has(key) || batchDedup.has(key)) return false;
        batchDedup.add(key);
        return true;
      });

      setRefreshSeed(nextRefreshSeed);
      setActiveDiscoveryAngle(data.discoveryAngle || rotatedAngle.label);

      if (found.length === 0) {
        setScoutError(
          seenVideoKeys.length > 0
            ? 'No unseen viral matches left for that angle. Click Refresh for a new angle or Reset seen history.'
            : 'No high-relevance playable videos matched that exact search. Try a slightly broader phrase.'
        );
      } else {
        onAddScoutedVideos(found);
        recordSeenVideos(found);
        const foundIgCodes = Array.from(
          new Set([
            ...(Array.isArray(data.instagramPendingCodes) ? data.instagramPendingCodes : []),
            ...found
              .filter((vid) => vid.platform === 'instagram' && vid.sourceUrl && !vid.viewsLabel)
              .map((vid) => extractInstagramShortcode(vid.sourceUrl || '')?.shortcode || '')
              .filter(Boolean),
          ])
        );
        if (foundIgCodes.length > 0) {
          void hydrateCachedRadarIgMetrics(foundIgCodes);
          pollRadarIgMetrics(foundIgCodes);
        }
        if (autoSaveToDb) {
          const unsaved = found.filter(
            (vid) => !savedTitleToVaultId.has(vid.title.trim().toLowerCase())
          );
          unsaved.forEach((vid) => {
            try {
              onSaveVideoToVault(convertReferenceVideoToVaultItem(vid, activeBrand.id));
            } catch {
              // ignore individual storage failure
            }
          });
        }
        setOriginFilter('all');
        setSearchQuery('');
        setScoutStatusMessage(
          `Found ${found.length} fresh ${data.discoveryAngle || rotatedAngle.label} videos for "${targetNiche}".`
        );
      }
    } catch (err) {
      setScoutError(
        err instanceof Error ? err.message : 'Unable to fetch live playable videos right now.'
      );
    } finally {
      setIsLoadingLiveFeed(false);
    }
  };

  const handleRunAutonomousScout = async (overrideNiche?: string, forceRefresh = false) => {
    const targetNiche =
      (overrideNiche ?? nicheQuery).trim() || activeBrand.niche || 'trending creative content';
    if (overrideNiche !== undefined) setNicheQuery(overrideNiche);
    setScoutError(null);
    setScoutStatusMessage(null);
    setIsScouting(true);

    const querySignature = `scout::${targetNiche.toLowerCase()}::${scoutPlatform}::${scoutFormat}::${radarSortMode}`;
    const isRepeatOrRefresh =
      forceRefresh || (lastRadarQueryRef.current === querySignature && lastRadarQueryRef.current !== '');
    const nextRefreshSeed = isRepeatOrRefresh ? refreshSeed + 1 : 0;
    lastRadarQueryRef.current = querySignature;
    const rotatedAngle = getRotatedDiscoveryAngle(
      nextRefreshSeed,
      isRepeatOrRefresh ? undefined : radarSortMode
    );

    try {
      const brandVoiceBlock = [
        `BRAND: ${activeBrand.name} (${activeBrand.handle})`,
        `NICHE: ${activeBrand.niche}`,
        `VOICE SUMMARY: ${activeBrand.voiceSummary}`,
        `TONE: ${activeBrand.toneAttributes.join(', ')}`,
        `SPEAKING STYLE: ${activeBrand.speakingStyle}`,
        `AUDIENCE: ${activeBrand.targetAudience}`,
        activeBrand.topPhrases.length > 0 ? `PHRASES: ${activeBrand.topPhrases.join(' | ')}` : '',
        activeBrand.avoidRules.length > 0 ? `AVOID: ${activeBrand.avoidRules.join(' | ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const resp = await aiFetch('/api/board/scout-videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: targetNiche,
          platform: scoutPlatform,
          formatStyle: scoutFormat,
          brandName: activeBrand.name,
          brandId: activeBrand.id,
          brandVoiceBlock,
          refreshSeed: nextRefreshSeed,
          sortMode: rotatedAngle.sortMode,
          timeWindow: rotatedAngle.timeWindow,
          bypassCache: isRepeatOrRefresh,
          seenKeys: seenVideoKeys,
        }),
      });

      const rawBody = await resp.text();
      let data: {
        videos?: ReferenceVideoItem[];
        instagramPendingCodes?: string[];
        citations?: Array<{ uri: string; title: string }>;
        error?: string;
      } = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
      } catch {
        if (!resp.ok) {
          throw new Error(`Scout server returned HTTP ${resp.status}. Please retry in a moment.`);
        }
        throw new Error('Unexpected response format from Video Scout. Please click Auto-Scout again.');
      }

      if (!resp.ok) {
        throw new Error(data.error || `Video scout failed (HTTP ${resp.status}).`);
      }

      const rawFound = Array.isArray(data.videos) ? data.videos : [];
      const seenSet = new Set(seenVideoKeys);
      const batchDedup = new Set<string>();
      const found = rawFound.filter((vid) => {
        const key = extractCanonicalVideoKey({
          id: vid.id,
          videoId: vid.id,
          url: vid.sourceUrl,
          platform: vid.platform,
        });
        if (!key) return true;
        if (seenSet.has(key) || batchDedup.has(key)) return false;
        batchDedup.add(key);
        return true;
      });

      setRefreshSeed(nextRefreshSeed);
      setActiveDiscoveryAngle(rotatedAngle.label);

      if (found.length === 0) {
        setScoutError(
          seenVideoKeys.length > 0
            ? 'All matching videos for this angle were already shown. Click Refresh or Reset seen history.'
            : 'Live search did not return high-relevance video breakdowns for that exact phrase. Try a broader topic.'
        );
      } else {
        onAddScoutedVideos(found);
        recordSeenVideos(found);
        const foundIgCodes = Array.from(
          new Set([
            ...(Array.isArray(data.instagramPendingCodes) ? data.instagramPendingCodes : []),
            ...found
              .filter((vid) => vid.platform === 'instagram' && vid.sourceUrl && !vid.viewsLabel)
              .map((vid) => extractInstagramShortcode(vid.sourceUrl || '')?.shortcode || '')
              .filter(Boolean),
          ])
        );
        if (foundIgCodes.length > 0) {
          void hydrateCachedRadarIgMetrics(foundIgCodes);
          pollRadarIgMetrics(foundIgCodes);
        }
        if (autoSaveToDb) {
          const unsaved = found.filter(
            (vid) => !savedTitleToVaultId.has(vid.title.trim().toLowerCase())
          );
          unsaved.forEach((vid) => {
            try {
              onSaveVideoToVault(convertReferenceVideoToVaultItem(vid, activeBrand.id));
            } catch {
              // ignore individual storage failure
            }
          });
        }
        setOriginFilter('all');
        setSearchQuery('');
        setScoutStatusMessage(
          `Scouted ${found.length} fresh ${rotatedAngle.label} videos for "${targetNiche}".`
        );
      }
      setCitations(Array.isArray(data.citations) ? data.citations : []);
    } catch (err) {
      setScoutError(
        err instanceof Error ? err.message : 'Unable to scout trending reference videos right now.'
      );
    } finally {
      setIsScouting(false);
    }
  };

  const renderWorkspaceModeBar = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
      <div className="inline-flex rounded-xl border border-white/10 bg-[#0c0d10] p-1">
        <button
          type="button"
          onClick={() => setWorkspaceMode('reels-feed')}
          data-testid="video-workspace-tab-reels-feed"
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
            workspaceMode === 'reels-feed'
              ? 'bg-[#D6A662] text-[#0B0C0E]'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          Instagram Reels Feed &amp; Vault
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('radar')}
          data-testid="video-workspace-tab-radar"
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
            workspaceMode === 'radar'
              ? 'bg-[#D6A662] text-[#0B0C0E]'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          Multi-Platform Video Radar
        </button>
      </div>
    </div>
  );

  if (workspaceMode === 'reels-feed') {
    return (
      <div
        data-testid="ai-board-video-database-view"
        className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 pb-20 lg:pb-8"
        style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
      >
        <div className="max-w-7xl mx-auto space-y-4">
          {renderWorkspaceModeBar()}
          <ReelsResearchFeedView
            initialMode="feed"
            defaultNicheLabel={activeBrand.niche || ''}
            onDissectReelIntoScript={onDissectReelIntoScript}
            onSendReelToVideoAnalyzer={onSendReelToVideoAnalyzer}
            onSendReelToBoardAgent={onSendReelToBoardAgent}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="ai-board-video-database-view"
      className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-6xl mx-auto space-y-3.5">
        {renderWorkspaceModeBar()}
        {/* Compact Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className="text-lg sm:text-xl font-display font-bold tracking-tight">
              Video Radar &amp; Live Discovery
            </h1>
            <span className="text-xs text-[var(--ab-muted)]">
              Instagram Reels · YouTube Shorts · TikTok · inline 9:16 players + instant breakdowns
            </span>
          </div>
          <div className="text-xs font-mono tabular-nums text-[var(--ab-muted)] whitespace-nowrap">
            {platformCounts.instagram} Reels · {platformCounts.youtubeShorts} Shorts · {platformCounts.tiktok} TikToks
          </div>
        </div>

        {/* 1-Tap Platform Switcher Tabs (All / Instagram Reels / YouTube Shorts / TikTok) */}
        <div
          data-testid="video-radar-platform-tabs"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              {
                id: 'all' as VideoRadarPlatformFilter,
                label: 'All Videos',
                count: platformCounts.all,
                testId: 'video-radar-tab-all',
              },
              {
                id: 'instagram' as VideoRadarPlatformFilter,
                label: 'Instagram Reels',
                count: platformCounts.instagram,
                testId: 'video-radar-tab-instagram',
              },
              {
                id: 'youtube-shorts' as VideoRadarPlatformFilter,
                label: 'YouTube Shorts',
                count: platformCounts.youtubeShorts,
                testId: 'video-radar-tab-youtube-shorts',
              },
              {
                id: 'tiktok' as VideoRadarPlatformFilter,
                label: 'TikTok Videos',
                count: platformCounts.tiktok,
                testId: 'video-radar-tab-tiktok',
              },
            ] as const
          ).map((tab) => {
            const active = platformFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={tab.testId}
                onClick={() => handleChangePlatformFilter(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  active
                    ? 'border-[var(--ab-accent)] text-white shadow-sm'
                    : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:border-[var(--ab-accent)]/50'
                }`}
                style={
                  active
                    ? { backgroundColor: 'var(--ab-accent)' }
                    : { backgroundColor: 'var(--ab-surface)' }
                }
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                    active ? 'bg-black/25 text-white' : 'bg-white/5 text-[var(--ab-muted)]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Live Search & AI Query Analysis Toolbar */}
        <section
          className="rounded-2xl border border-[var(--ab-border)] p-3 sm:p-4 space-y-2.5"
          style={{ backgroundColor: 'var(--ab-surface)' }}
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
            <div className="md:col-span-4 relative min-w-0">
              <label className="sr-only" htmlFor="video-scout-niche">
                Search any video topic or describe what you want to make
              </label>
              <Radar className="w-4 h-4 text-[var(--ab-accent)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="video-scout-niche"
                data-testid="video-scout-niche-input"
                value={nicheQuery}
                onChange={(e) => setNicheQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isLoadingLiveFeed && !isScouting) {
                    e.preventDefault();
                    void handleFetchLiveVideos();
                  }
                }}
                placeholder="Search anything (e.g. perfumes, watches, coffee, fitness, ads...)"
                className="w-full min-h-[42px] pl-9 pr-8 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs text-[var(--ab-text)] focus:outline-none focus:border-[var(--ab-accent)]"
              />
              {nicheQuery && (
                <button
                  type="button"
                  aria-label="Clear search topic"
                  onClick={() => setNicheQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:contents gap-2">
              <div className="md:col-span-2 min-w-0">
                <select
                  aria-label="Scout video length or platform"
                  data-testid="video-scout-platform-select"
                  value={scoutPlatform}
                  onChange={(e) => handleChangeScoutPlatform(e.target.value)}
                  className="w-full min-h-[42px] px-2.5 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer"
                >
                  <option value="All Videos">All Platforms (Reels + Shorts + TikTok)</option>
                  <option value="Instagram Reels (9:16 Vertical)">Instagram Reels (9:16 Vertical)</option>
                  <option value="YouTube Shorts (9:16 Vertical)">YouTube Shorts (9:16 Vertical)</option>
                  <option value="TikTok (9:16 Vertical)">TikTok (9:16 Vertical)</option>
                  <option value="YouTube Long-Form (16:9)">YouTube Long-Form (16:9)</option>
                </select>
              </div>

              <div className="md:col-span-2 min-w-0">
                <select
                  aria-label="Preferred video format"
                  value={scoutFormat}
                  onChange={(e) => setScoutFormat(e.target.value)}
                  className="w-full min-h-[42px] px-2.5 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer"
                >
                  {REFERENCE_VIDEO_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="md:col-span-4 flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                data-testid="video-live-feed-btn"
                disabled={isLoadingLiveFeed || isScouting}
                onClick={() => void handleFetchLiveVideos()}
                className="flex-1 min-w-0 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border border-[var(--ab-border)] hover:border-[var(--ab-accent)] text-xs font-semibold text-[var(--ab-text)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
              >
                {isLoadingLiveFeed ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ab-accent)] shrink-0" />
                ) : (
                  <Radio className="w-3.5 h-3.5 text-[var(--ab-accent)] shrink-0" />
                )}
                <span className="truncate">{isLoadingLiveFeed ? 'Searching...' : 'Search Live'}</span>
              </button>
              <button
                type="button"
                data-testid="video-radar-refresh-btn"
                disabled={isLoadingLiveFeed || isScouting}
                title={`Refresh with next discovery angle (current: ${activeDiscoveryAngle})`}
                aria-label="Refresh fresh unseen videos"
                onClick={() => void handleFetchLiveVideos(undefined, true)}
                className="min-h-[42px] px-2.5 py-2 rounded-xl border border-white/[0.10] bg-[#121417] hover:border-white/[0.22] text-xs font-medium text-zinc-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLiveFeed ? 'animate-spin' : ''}`} />
                <span className="hidden xl:inline">Fresh</span>
              </button>
              <button
                type="button"
                data-testid="video-scout-run-btn"
                disabled={isScouting || isLoadingLiveFeed}
                onClick={() => void handleRunAutonomousScout()}
                className="flex-1 min-w-0 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >
                {isScouting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{isScouting ? 'Scouting...' : 'Auto-Scout'}</span>
              </button>
            </div>
          </div>

          {/* Direct Instagram Reel / Video Link Ingestion Bar (Bright Data Instagram Scraper Pipeline) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleIngestDirectLink();
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1 border-t border-[var(--ab-border)]/70"
          >
            <div className="relative flex-1 min-w-0">
              <label className="sr-only" htmlFor="video-radar-direct-link">
                Paste an Instagram Reel, TikTok, or YouTube link
              </label>
              <Link2 className="w-3.5 h-3.5 text-[#2BB3C0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="video-radar-direct-link"
                data-testid="video-radar-direct-link-input"
                type="url"
                value={directLinkInput}
                onChange={(e) => setDirectLinkInput(e.target.value)}
                placeholder="Paste Instagram Reel / Post link directly (e.g. https://www.instagram.com/reel/...)"
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs text-[var(--ab-text)] focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>
            <button
              type="submit"
              data-testid="video-radar-direct-link-btn"
              disabled={isIngestingLink || !directLinkInput.trim()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#2BB3C0]/55 bg-[#2BB3C0]/15 hover:bg-[#2BB3C0]/25 text-xs font-semibold text-[#8FEAF2] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {isIngestingLink ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{isIngestingLink ? 'Adding Link...' : 'Add from Link'}</span>
            </button>
          </form>

          {/* Diverse 1-Tap Topic Presets + Compact Auto-save Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
              <span className="text-[11px] font-mono text-[var(--ab-muted)] shrink-0 mr-0.5">
                Explore:
              </span>
              {DIVERSE_TOPIC_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isScouting || isLoadingLiveFeed}
                  onClick={() => void handleFetchLiveVideos(preset)}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ab-border)] text-[11px] text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                >
                  {preset}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ab-muted)] cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={autoSaveToDb}
                onChange={(e) => setAutoSaveToDb(e.target.checked)}
                className="rounded border-[var(--ab-border)] accent-[var(--ab-accent)] w-3.5 h-3.5"
              />
              <span>Auto-save results</span>
            </label>
          </div>

          {/* Real-Time AI Search Analysis & Ideas Panel (updates automatically while typing) */}
          {(isAnalyzingQuery || liveSuggestions) && nicheQuery.trim().length >= 3 && (
            <div
              data-testid="live-ai-search-suggestions"
              className="rounded-xl border border-[var(--ab-border)] p-3 space-y-2.5"
              style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex items-start gap-2 text-xs">
                  {isAnalyzingQuery ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ab-accent)] shrink-0 mt-0.5" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-[var(--ab-accent)] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--ab-text)] mr-1.5">
                      AI Search Co-Pilot:
                    </span>
                    <span className="text-[var(--ab-muted)]">
                      {isAnalyzingQuery && !liveSuggestions?.understoodIntent
                        ? `Analyzing "${nicheQuery.trim()}" for angles & video ideas...`
                        : liveSuggestions?.understoodIntent}
                    </span>
                  </div>
                </div>

                {liveSuggestions && liveSuggestions.videoIdeas.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowIdeaCards((p) => !p)}
                    className="shrink-0 text-[11px] font-medium text-[var(--ab-accent)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {showIdeaCards ? 'Hide Ideas' : `Show ${liveSuggestions.videoIdeas.length} Ideas`}
                    {showIdeaCards ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              {liveSuggestions && liveSuggestions.refinedQueries.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <span className="text-[11px] font-mono text-[var(--ab-muted)] shrink-0">
                    Try searching:
                  </span>
                  {liveSuggestions.refinedQueries.map((q) => (
                    <button
                      key={q}
                      type="button"
                      data-testid="live-ai-refined-query-btn"
                      onClick={() => void handleFetchLiveVideos(q)}
                      className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[var(--ab-accent)]/40 text-[11px] font-medium text-[var(--ab-text)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      style={{ backgroundColor: 'var(--ab-accent-soft)' }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}

              {showIdeaCards && liveSuggestions && liveSuggestions.videoIdeas.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-0.5">
                  {liveSuggestions.videoIdeas.map((idea, idx) => (
                    <div
                      key={`${idea.title}-${idx}`}
                      className="rounded-lg border border-[var(--ab-border)] p-2.5 flex flex-col justify-between gap-2 text-[11px]"
                      style={{ backgroundColor: 'var(--ab-surface)' }}
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-[var(--ab-text)] line-clamp-1">
                          {idea.title}
                        </div>
                        <div className="text-[var(--ab-muted)] line-clamp-2 leading-snug">
                          <strong className="text-[var(--ab-text)]">Hook:</strong> {idea.hook}
                        </div>
                        <div className="text-[var(--ab-muted)] line-clamp-1">
                          <strong className="text-[var(--ab-text)]">Visual:</strong> {idea.visualAngle}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleFetchLiveVideos(idea.title)}
                          className="flex-1 min-h-[28px] px-2 py-1 rounded border border-[var(--ab-border)] hover:border-[var(--ab-accent)] text-[11px] font-medium text-[var(--ab-text)] cursor-pointer truncate"
                        >
                          Search Videos
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onTurnVideoIntoScript({
                              id: `idea-${Date.now()}-${idx}`,
                              brandId: activeBrand.id,
                              title: idea.title,
                              creatorHandle: activeBrand.handle || '@mr',
                              platform:
                                platformFilter === 'tiktok'
                                  ? 'tiktok'
                                  : platformFilter === 'youtube-shorts' ||
                                      platformFilter === 'youtube-long' ||
                                      platformFilter === 'youtube'
                                    ? 'youtube'
                                    : 'instagram',
                              niche: nicheQuery.trim() || 'custom topic',
                              formatStyle: 'Custom Idea',
                              openingHook: idea.hook,
                              visualFormula: idea.visualAngle,
                              whyItTrends: liveSuggestions.understoodIntent || idea.hook,
                              voiceFitReason: `Tailored for ${activeBrand.name} from live topic exploration.`,
                              remakeBlueprint: `${idea.hook} — ${idea.visualAngle}`,
                              tags: ['ai-idea'],
                              origin: 'ai-scout',
                              createdAt: new Date().toISOString(),
                            })
                          }
                          className="min-h-[28px] px-2 py-1 rounded text-[11px] font-semibold text-white cursor-pointer shrink-0"
                          style={{ backgroundColor: 'var(--ab-accent)' }}
                        >
                          To Script
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {scoutStatusMessage && !scoutError && (
            <div
              data-testid="video-scout-status"
              className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400"
            >
              {scoutStatusMessage}
            </div>
          )}

          {scoutError && (
            <div
              role="alert"
              data-testid="video-scout-error"
              className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400 flex items-center justify-between gap-3"
            >
              <span>{scoutError}</span>
              <button
                type="button"
                onClick={() => void handleFetchLiveVideos()}
                className="shrink-0 min-h-[32px] px-2.5 py-1 rounded-lg border border-red-400/40 text-red-200 hover:bg-red-500/20 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
            </div>
          )}
        </section>

        {/* Compact Filter Bar */}
        <div className="flex flex-col gap-2.5">
          <div className="relative w-full max-w-lg">
            <Search className="w-3.5 h-3.5 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              aria-label="Filter loaded videos"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter loaded library by keyword, creator, or format..."
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All Sources'],
                ['ai-scout', `Live Found (${scoutedVideos.length})`],
                ['saved', `Saved (${savedTitleToVaultId.size})`],
                ['curated', 'Starter Library'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`video-origin-filter-${id}`}
                onClick={() => setOriginFilter(id)}
                className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  originFilter === id
                    ? 'border-[var(--ab-accent)] text-white'
                    : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                }`}
                style={
                  originFilter === id
                    ? { backgroundColor: 'var(--ab-accent)' }
                    : { backgroundColor: 'var(--ab-surface)' }
                }
              >
                {label}
              </button>
            ))}

            {radarInstagramItems.length > 0 && (
              <button
                type="button"
                data-testid="video-radar-sync-ig-views-btn"
                disabled={isSyncingIgViews}
                onClick={() => void handleBatchSyncIgViews()}
                className="min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold border border-[#2BB3C0]/45 bg-[#2BB3C0]/15 text-[#8FEAF2] hover:bg-[#2BB3C0]/25 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isSyncingIgViews ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {isSyncingIgViews ? 'Syncing IG Views...' : 'Sync IG Views'}
              </button>
            )}

            {filteredVideos.some((v) => !savedTitleToVaultId.has(v.title.trim().toLowerCase())) && (
              <button
                type="button"
                data-testid="video-save-all-found-btn"
                onClick={() => {
                  let count = 0;
                  for (const vid of filteredVideos) {
                    if (!savedTitleToVaultId.has(vid.title.trim().toLowerCase())) {
                      onSaveVideoToVault(convertReferenceVideoToVaultItem(vid, activeBrand.id));
                      count += 1;
                    }
                  }
                  if (count > 0) {
                    setScoutStatusMessage(`Saved ${count} video${count === 1 ? '' : 's'} to your permanent Saved library.`);
                  }
                }}
                className="min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save All Found
              </button>
            )}

            <select
              aria-label="Filter by platform"
              data-testid="video-library-platform-filter"
              value={platformFilter}
              onChange={(e) => handleChangePlatformFilter(e.target.value as VideoRadarPlatformFilter)}
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer shrink-0"
            >
              <option value="all">All Platforms ({platformCounts.all})</option>
              <option value="instagram">Instagram Reels ({platformCounts.instagram})</option>
              <option value="youtube-shorts">YouTube Shorts ({platformCounts.youtubeShorts})</option>
              <option value="tiktok">TikTok ({platformCounts.tiktok})</option>
              <option value="youtube-long">YouTube 16:9</option>
            </select>

            <select
              aria-label="Filter by format"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer shrink-0"
            >
              {REFERENCE_VIDEO_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by views"
              data-testid="video-library-min-views-filter"
              value={viewRangeFilter}
              onChange={(e) =>
                setViewRangeFilter(
                  e.target.value as
                    | 'all'
                    | 'under-1k'
                    | '1k'
                    | '2k'
                    | '10k'
                    | '100k'
                    | '500k'
                    | '1m'
                )
              }
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer shrink-0"
            >
              <option value="all">All Views</option>
              <option value="under-1k">Under 1K Views</option>
              <option value="1k">1K+ Views</option>
              <option value="2k">2K+ Views</option>
              <option value="10k">10K+ Views</option>
              <option value="100k">100K+ Views</option>
              <option value="500k">500K+ Views</option>
              <option value="1m">1M+ Views</option>
            </select>

            <select
              aria-label="Sort videos"
              data-testid="video-library-sort-filter"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'default' | 'views-desc' | 'views-asc')}
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs text-[var(--ab-text)] cursor-pointer shrink-0"
            >
              <option value="default">Sort: Relevance</option>
              <option value="views-desc">Sort: Most Views</option>
              <option value="views-asc">Sort: Least Views</option>
            </select>

            <select
              aria-label="Discovery angle"
              data-testid="video-radar-angle-select"
              value={radarSortMode}
              onChange={(e) => {
                const nextSort = e.target.value as RadarSortMode;
                setRadarSortMode(nextSort);
                setActiveDiscoveryAngle(getRotatedDiscoveryAngle(0, nextSort).label);
              }}
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-white/[0.08] bg-[#121417] text-base sm:text-xs text-zinc-200 cursor-pointer shrink-0"
            >
              {RADAR_ROTATION_SCHEDULE.map((item) => (
                <option key={item.sortMode} value={item.sortMode}>
                  Angle: {item.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="radar-reset-seen-btn"
              onClick={handleResetSeenHistory}
              disabled={seenVideoKeys.length === 0}
              title="Clear seen-video memory so previously discovered videos can appear again"
              className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-white/[0.08] bg-[#121417] text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:border-white/[0.18] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-default transition-colors"
            >
              Reset seen history ({seenVideoKeys.length})
            </button>
          </div>
        </div>

        {/* Loading State */}
        {(isScouting || isLoadingLiveFeed) && (
          <div
            className="rounded-2xl border border-[var(--ab-border)] p-4 flex items-center justify-center gap-3 text-xs text-[var(--ab-muted)]"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <Loader2 className="w-4 h-4 animate-spin text-[var(--ab-accent)]" />
            <span>
              {isLoadingLiveFeed
                ? `Loading live playable videos for "${nicheQuery || 'trending topics'}"...`
                : `Scouting live videos & generating ${activeBrand.name} breakdowns...`}
            </span>
          </div>
        )}

        {/* Horizontal Split Cards — Naturally Embedded Video Left + What Video Is About Right (Zero Up/Down Scrolling!) */}
        {filteredVideos.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-[var(--ab-border)] p-10 text-center space-y-2"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <p className="text-sm font-semibold">No videos match these filters</p>
            <p className="text-xs text-[var(--ab-muted)]">
              Type any topic above and press <strong>Search Live</strong> or clear your text filter.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredVideos.map((vid, vidIndex) => {
              const titleKey = vid.title.trim().toLowerCase();
              const savedVaultId = savedTitleToVaultId.get(titleKey);
              const isSaved = Boolean(savedVaultId);
              const isDropped = Boolean(droppedIds[vid.id]);
              const frames = buildDefaultShotFrames(vid);

              return (
                <article
                  key={vid.id}
                  data-testid={`ref-video-card-${vid.id}`}
                  onClick={() =>
                    onSelectCopilotContext?.({
                      kind: 'video',
                      id: vid.id,
                      title: vid.title,
                      subtitle: `${vid.platform.toUpperCase()} · ${vid.creatorHandle} · ${vid.durationLabel || 'Video'}`,
                      snippet: `${vid.openingHook} | Visual: ${vid.visualFormula}`,
                      platform: vid.platform,
                      sourceUrl: vid.sourceUrl,
                    })
                  }
                  className="rounded-2xl border border-[var(--ab-border)] p-3.5 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch hover:border-[var(--ab-accent)]/60 transition-colors"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  {/* LEFT: Naturally Embedded Real-Time Video Player */}
                  <div className="lg:col-span-5">
                    <VideoCardEmbeddedStage
                      video={vid}
                      eagerEmbed={vidIndex < 4}
                      onOpenVisualizer={(tab, beatIdx) => handleOpenVisualizer(vid, tab, beatIdx)}
                      onFindLiveForTitle={(title) => void handleFetchLiveVideos(title)}
                      onMetaLoaded={() => setSocialMetaVersion((v) => v + 1)}
                    />
                  </div>

                  {/* RIGHT: Instant What-It's-About Breakdown + Beats + Actions (Visible at Same Time, Zero Scroll!) */}
                  <div className="lg:col-span-7 flex flex-col justify-between gap-2.5 min-w-0">
                    <div className="space-y-2">
                      {/* Header Meta + Title */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono text-[var(--ab-muted)] flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                vid.platform === 'instagram'
                                  ? 'bg-pink-500/15 text-pink-300 border border-pink-500/30'
                                  : vid.platform === 'tiktok'
                                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                    : 'bg-red-500/15 text-red-300 border border-red-500/30'
                              }`}
                            >
                              {vid.platform === 'instagram'
                                ? 'Instagram Reel'
                                : vid.platform === 'tiktok'
                                  ? 'TikTok'
                                  : (vid.previewVideoUrl || vid.sourceUrl || '').includes('/shorts/') ||
                                      vid.tags?.some((t) => /short|vertical|9:16/i.test(t))
                                    ? 'YouTube Short'
                                    : 'YouTube'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{vid.formatStyle}</span>
                            <span aria-hidden="true">·</span>
                            <span>{vid.creatorHandle}</span>
                            {(() => {
                              const igExt = vid.platform === 'instagram' && vid.sourceUrl
                                ? extractInstagramShortcode(vid.sourceUrl)
                                : null;
                              const hydratedViews = igExt ? igViewsByShortcode[igExt.shortcode] : null;
                              const hydratedLabel =
                                typeof hydratedViews === 'number' && hydratedViews > 0
                                  ? `${hydratedViews >= 1_000_000 ? `${(hydratedViews / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : hydratedViews >= 1_000 ? `${(hydratedViews / 1_000).toFixed(1).replace(/\.0$/, '')}K` : hydratedViews} views`
                                  : '';
                              const cleanExistingLabel = (vid.viewsLabel || '').replace(/\b0\s+views?\s*·?\s*/gi, '').trim();
                              const finalViewsDisplay =
                                hydratedLabel && !/\bviews?\b/i.test(cleanExistingLabel)
                                  ? [hydratedLabel, cleanExistingLabel].filter(Boolean).join(' · ')
                                  : cleanExistingLabel || hydratedLabel;
                              const monochromeMetrics = formatMonochromeVideoMetrics({
                                viewsLabel: finalViewsDisplay || vid.viewsLabel,
                                durationLabel: vid.durationLabel,
                              });
                              const badgeLabel = monochromeMetrics || finalViewsDisplay;
                              if (!badgeLabel) return null;
                              return (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    data-testid={`ref-video-views-badge-${vid.id}`}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-200 border border-white/[0.10] font-medium tabular-nums"
                                  >
                                    <Eye className="w-3 h-3 shrink-0 text-zinc-400" />
                                    {badgeLabel}
                                  </span>
                                </>
                              );
                            })()}
                            {vid.origin === 'ai-scout' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-500 font-semibold">Live Result</span>
                              </>
                            )}
                          </div>
                          <h3 className="text-sm sm:text-base font-semibold leading-snug mt-0.5 line-clamp-2">
                            {vid.title}
                          </h3>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {vid.sourceUrl && (
                            <a
                              href={vid.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open external link for ${vid.title}`}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-[var(--ab-accent)]"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          )}
                          {isSaved && savedVaultId && onDeleteSavedVideo ? (
                            <button
                              type="button"
                              aria-label={`Remove ${vid.title} from saved database`}
                              onClick={() => onDeleteSavedVideo(savedVaultId)}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={isSaved ? 'Saved in database' : `Save ${vid.title} to database`}
                              onClick={() =>
                                onSaveVideoToVault(convertReferenceVideoToVaultItem(vid, activeBrand.id))
                              }
                              className={`min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
                                isSaved
                                  ? 'text-[var(--ab-accent)]'
                                  : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                              }`}
                            >
                              {isSaved ? (
                                <BookmarkCheck className="w-4 h-4" />
                              ) : (
                                <Bookmark className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Immediately Readable What-This-Video-Is-About Details */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs leading-snug">
                        <div
                          className="rounded-xl border border-[var(--ab-border)] p-2.5"
                          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                        >
                          <div className="text-[10px] font-mono uppercase text-[var(--ab-accent)] font-semibold mb-0.5">
                            What It&apos;s About &amp; 0–3s Hook
                          </div>
                          <p className="text-[var(--ab-text)] line-clamp-2">{vid.openingHook}</p>
                        </div>

                        <div
                          className="rounded-xl border border-[var(--ab-border)] p-2.5"
                          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                        >
                          <div className="text-[10px] font-mono uppercase text-[var(--ab-muted)] font-semibold mb-0.5">
                            Visuals &amp; Format Style
                          </div>
                          <p className="text-[var(--ab-muted)] line-clamp-2">{vid.visualFormula}</p>
                        </div>
                      </div>

                      <div className="text-xs leading-snug space-y-1">
                        <div className="line-clamp-1">
                          <span className="font-semibold text-[var(--ab-text)]">Why It Works: </span>
                          <span className="text-[var(--ab-muted)]">{vid.whyItTrends}</span>
                        </div>
                        <div className="line-clamp-2">
                          <span className="font-semibold text-[var(--ab-accent)]">
                            {activeBrand.name} Remake Idea:{' '}
                          </span>
                          <span className="text-[var(--ab-text)]">{vid.remakeBlueprint}</span>
                        </div>
                      </div>

                      {/* 4 Compact Clickable Storyboard Beats */}
                      <div className="grid grid-cols-4 gap-1">
                        {frames.slice(0, 4).map((fr, idx) => (
                          <button
                            key={`${vid.id}-beat-${idx}`}
                            type="button"
                            onClick={() => handleOpenVisualizer(vid, 'storyboard', idx)}
                            className="min-h-[30px] px-2 py-1 rounded-lg border border-[var(--ab-border)] text-left text-[var(--ab-muted)] hover:text-[var(--ab-text)] hover:border-[var(--ab-accent)] transition-colors cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                          >
                            <div className="text-[10px] font-mono font-semibold truncate">
                              {fr.timestamp}
                            </div>
                            <div className="text-[10px] truncate opacity-85">{fr.shotType}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--ab-border)]">
                      <button
                        type="button"
                        data-testid={`ref-video-save-btn-${vid.id}`}
                        title={
                          isSaved
                            ? 'Saved permanently in your Vault & Saved Videos tab (click to remove)'
                            : 'Save this video permanently so it never gets lost'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isSaved && savedVaultId && onDeleteSavedVideo) {
                            onDeleteSavedVideo(savedVaultId);
                          } else {
                            onSaveVideoToVault(convertReferenceVideoToVaultItem(vid, activeBrand.id));
                            setScoutStatusMessage(`Saved "${vid.title}" permanently to Saved Videos & Vault.`);
                          }
                        }}
                        className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap transition-colors ${
                          isSaved
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-[var(--ab-border)] text-[var(--ab-text)] hover:border-emerald-400 hover:text-emerald-300'
                        }`}
                        style={isSaved ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        {isSaved ? (
                          <BookmarkCheck className="w-3.5 h-3.5" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5" />
                        )}
                        {isSaved ? 'Saved' : 'Save Video'}
                      </button>
                      <button
                        type="button"
                        data-testid={`ref-video-send-inspiration-${vid.id}`}
                        title="Send this video straight into your AI Board Inspiration group (wired to YouTuMax AI Agent)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDropVideoOnBoard(vid, false);
                          setDroppedIds((p) => ({ ...p, [vid.id]: true }));
                        }}
                        className="flex-1 min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: 'var(--ab-accent)' }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {isDropped ? 'Sent to Inspiration' : 'Send to Inspiration'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDropVideoOnBoard(vid, true);
                        }}
                        className="min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--ab-border)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        <Wand2 className="w-3.5 h-3.5 text-[var(--ab-accent)]" />
                        Wire &amp; Remix
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTurnVideoIntoScript(vid);
                        }}
                        className="min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--ab-border)] hover:border-[var(--ab-accent)] cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        <Film className="w-3.5 h-3.5" />
                        To Script
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Grounded Citations */}
        {citations.length > 0 && (
          <div
            className="rounded-2xl border border-[var(--ab-border)] p-4 space-y-1.5"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">
              Live Search Citations
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {citations.map((c, idx) => (
                <a
                  key={`${c.uri}-${idx}`}
                  href={c.uri}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[var(--ab-accent)] truncate hover:underline"
                >
                  {c.title || c.uri}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* In-Site Video Theater & Shot Storyboard Modal */}
      {visualizingVideo && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="video-visualizer-modal"
          onForceClose={() => setVisualizingVideo(null)}
          lockScroll
        >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Visual preview for ${visualizingVideo.title}`}
          data-testid="video-visualizer-modal"
          className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto`}
          onClick={() => setVisualizingVideo(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-[var(--ab-border)] overflow-hidden shadow-2xl my-auto max-h-[90dvh] flex flex-col"
            style={{ backgroundColor: 'var(--ab-surface)', color: 'var(--ab-text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-[var(--ab-border)] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-[var(--ab-muted)] flex items-center gap-1.5">
                  <span className="uppercase text-[var(--ab-accent)] font-semibold">
                    {visualizingVideo.platform}
                  </span>
                  <span>·</span>
                  <span>{visualizingVideo.creatorHandle}</span>
                  <span>·</span>
                  <span>{visualizingVideo.durationLabel || '0:30'}</span>
                </div>
                <h2 className="text-sm sm:text-base font-semibold truncate mt-0.5">
                  {visualizingVideo.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {visualizingVideo.sourceUrl && (
                  <a
                    href={visualizingVideo.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[var(--ab-accent)]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Open Original</span>
                  </a>
                )}
                <button
                  type="button"
                  data-testid="video-visualizer-close-btn"
                  aria-label="Close video visualizer"
                  onClick={() => setVisualizingVideo(null)}
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-[var(--ab-border)] hover:border-[var(--ab-accent)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Left Player / Storyboard Stage */}
              <div className="md:col-span-6 space-y-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="visualizer-tab-embed"
                    disabled={!activeModalEmbed?.isEmbeddable && !activeModalInstagramVideoUrl}
                    onClick={() => setVisualizerTab('embed')}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      visualizerTab === 'embed'
                        ? 'border-[var(--ab-accent)] text-white'
                        : 'border-[var(--ab-border)] text-[var(--ab-muted)]'
                    }`}
                    style={
                      visualizerTab === 'embed'
                        ? { backgroundColor: 'var(--ab-accent)' }
                        : { backgroundColor: 'var(--ab-surface-subtle)' }
                    }
                  >
                    <Tv className="w-3.5 h-3.5" />
                    {activeModalInstagramVideoUrl
                      ? 'Inline Reel Player'
                      : activeModalEmbed?.isEmbeddable
                        ? 'Embedded Player'
                        : 'No Direct Embed'}
                  </button>
                  <button
                    type="button"
                    data-testid="visualizer-tab-storyboard"
                    onClick={() => setVisualizerTab('storyboard')}
                    className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      visualizerTab === 'storyboard'
                        ? 'border-[var(--ab-accent)] text-white'
                        : 'border-[var(--ab-border)] text-[var(--ab-muted)]'
                    }`}
                    style={
                      visualizerTab === 'storyboard'
                        ? { backgroundColor: 'var(--ab-accent)' }
                        : { backgroundColor: 'var(--ab-surface-subtle)' }
                    }
                  >
                    <Film className="w-3.5 h-3.5" />
                    Visual Storyboard
                  </button>
                </div>

                {visualizerTab === 'embed' && activeModalInstagramVideoUrl && !modalVideoFailed ? (
                  <div className="space-y-2">
                    <div className="w-full max-w-[235px] mx-auto rounded-2xl overflow-hidden border border-[var(--ab-border)] bg-black aspect-[9/16] max-h-[395px]">
                      <video
                        src={activeModalInstagramVideoUrl}
                        poster={activeModalInstagramMeta?.thumbnailUrl || visualizingVideo.thumbnailUrl}
                        controls
                        autoPlay
                        playsInline
                        loop
                        onError={() => setModalVideoFailed(true)}
                        className="w-full h-full object-cover bg-black"
                      />
                    </div>
                  </div>
                ) : visualizerTab === 'embed' && activeModalEmbed?.embedUrl ? (
                  <div className="space-y-2">
                    <div
                      className={`w-full mx-auto rounded-2xl overflow-hidden border border-[var(--ab-border)] bg-black ${
                        activeModalEmbed.platform === 'youtube' &&
                        !(visualizingVideo.sourceUrl || '').includes('/shorts/')
                          ? 'aspect-video'
                          : 'aspect-[9/16] max-h-[380px]'
                      }`}
                    >
                      <iframe
                        src={activeModalEmbed.embedUrl}
                        title={visualizingVideo.title}
                        className="w-full h-full border-0"
                        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
                      />
                    </div>
                  </div>
                ) : (
                  (() => {
                    const frame = activeModalFrames[modalFrameIdx] || activeModalFrames[0];
                    const mood =
                      frame?.colorMood && /^#[0-9a-fA-F]{6}$/.test(frame.colorMood)
                        ? frame.colorMood
                        : '#F28C28';
                    return (
                      <div className="space-y-2.5">
                        <div
                          className="relative aspect-[9/16] max-h-[360px] w-full max-w-[230px] mx-auto rounded-2xl overflow-hidden border border-[var(--ab-border)] shadow-xl p-3.5 flex flex-col justify-between"
                          style={{
                            background: `radial-gradient(circle at 75% 20%, ${mood}44 0%, #101920 55%, #070B0E 100%)`,
                          }}
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono text-white/85">
                            <span className="font-semibold" style={{ color: mood }}>
                              {frame.timestamp}
                            </span>
                            <span className="text-white/75">{frame.shotType}</span>
                          </div>

                          <div className="my-auto space-y-2.5 text-center">
                            {frame.onScreenText && (
                              <div className="inline-block px-2.5 py-1 rounded-lg bg-black/75 border border-white/20 text-xs font-bold tracking-wide text-white uppercase shadow">
                                {frame.onScreenText}
                              </div>
                            )}
                            <p className="text-xs text-slate-100 leading-relaxed bg-black/45 rounded-xl p-2.5 border border-white/10">
                              {frame.visualDescription}
                            </p>
                          </div>

                          <div className="rounded-xl bg-black/75 border border-white/15 px-2.5 py-1.5 text-[10px] font-mono text-slate-300 line-clamp-2">
                            LIGHT / LENS: {frame.lightingCue || visualizingVideo.visualFormula}
                          </div>
                        </div>

                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            aria-label="Previous shot beat"
                            onClick={() => {
                              setIsAutoPlayingFrames(false);
                              setModalFrameIdx(
                                (p) => (p - 1 + activeModalFrames.length) % activeModalFrames.length
                              );
                            }}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-[var(--ab-border)] cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsAutoPlayingFrames((p) => !p)}
                            className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[var(--ab-border)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                          >
                            {isAutoPlayingFrames ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            )}
                            {isAutoPlayingFrames ? 'Pause' : 'Play'}
                          </button>
                          <button
                            type="button"
                            aria-label="Next shot beat"
                            onClick={() => {
                              setIsAutoPlayingFrames(false);
                              setModalFrameIdx((p) => (p + 1) % activeModalFrames.length);
                            }}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-[var(--ab-border)] cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          {activeModalFrames.slice(0, 4).map((fr, idx) => (
                            <button
                              key={`modal-beat-${idx}`}
                              type="button"
                              onClick={() => {
                                setIsAutoPlayingFrames(false);
                                setModalFrameIdx(idx);
                              }}
                              className={`min-h-[34px] px-2 py-1 rounded-lg border text-left cursor-pointer ${
                                idx === modalFrameIdx
                                  ? 'border-[var(--ab-accent)] text-[var(--ab-text)]'
                                  : 'border-[var(--ab-border)] text-[var(--ab-muted)]'
                              }`}
                              style={{
                                backgroundColor:
                                  idx === modalFrameIdx
                                    ? 'var(--ab-accent-soft)'
                                    : 'var(--ab-surface-subtle)',
                              }}
                            >
                              <div className="text-[10px] font-mono font-bold">{fr.timestamp}</div>
                              <div className="text-[10px] truncate">{fr.shotType}</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>

              {/* Right Strategy & Remake Column */}
              <div className="md:col-span-6 space-y-3 text-xs leading-relaxed flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div>
                    <div className="font-mono uppercase text-[11px] text-[var(--ab-accent)] font-semibold mb-0.5">
                      What It&apos;s About &amp; 0–3s Hook
                    </div>
                    <p className="text-[var(--ab-text)]">{visualizingVideo.openingHook}</p>
                  </div>
                  <div>
                    <div className="font-mono uppercase text-[11px] text-[var(--ab-muted)] font-semibold mb-0.5">
                      Visual Formula
                    </div>
                    <p className="text-[var(--ab-text)]">{visualizingVideo.visualFormula}</p>
                  </div>
                  <div>
                    <div className="font-mono uppercase text-[11px] text-[var(--ab-muted)] font-semibold mb-0.5">
                      Why It Works
                    </div>
                    <p className="text-[var(--ab-text)]">{visualizingVideo.whyItTrends}</p>
                  </div>
                  <div>
                    <div className="font-mono uppercase text-[11px] text-[var(--ab-muted)] font-semibold mb-0.5">
                      Why It Fits {activeBrand.name}
                    </div>
                    <p className="text-[var(--ab-text)]">{visualizingVideo.voiceFitReason}</p>
                  </div>
                  <div
                    className="rounded-xl border border-[var(--ab-border)] p-3"
                    style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                  >
                    <div className="font-semibold text-[var(--ab-accent)] mb-0.5">
                      {activeBrand.name} Remake Blueprint
                    </div>
                    <p className="text-[var(--ab-text)]">{visualizingVideo.remakeBlueprint}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--ab-border)]">
                  {(() => {
                    const modalSavedId = savedTitleToVaultId.get(
                      visualizingVideo.title.trim().toLowerCase()
                    );
                    const modalIsSaved = Boolean(modalSavedId);
                    return (
                      <button
                        type="button"
                        data-testid="video-visualizer-save-btn"
                        onClick={() => {
                          if (modalIsSaved && modalSavedId && onDeleteSavedVideo) {
                            onDeleteSavedVideo(modalSavedId);
                          } else {
                            onSaveVideoToVault(
                              convertReferenceVideoToVaultItem(visualizingVideo, activeBrand.id)
                            );
                            setScoutStatusMessage(
                              `Saved "${visualizingVideo.title}" permanently to Saved Videos & Vault.`
                            );
                          }
                        }}
                        className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                          modalIsSaved
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-[var(--ab-border)] text-[var(--ab-text)] hover:border-emerald-400'
                        }`}
                        style={modalIsSaved ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        {modalIsSaved ? (
                          <BookmarkCheck className="w-3.5 h-3.5" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5" />
                        )}
                        {modalIsSaved ? 'Saved' : 'Save Video'}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      onDropVideoOnBoard(visualizingVideo, false);
                      setDroppedIds((p) => ({ ...p, [visualizingVideo.id]: true }));
                      setVisualizingVideo(null);
                    }}
                    className="flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--ab-accent)' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Send to Inspiration
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = visualizingVideo;
                      setVisualizingVideo(null);
                      onDropVideoOnBoard(target, true);
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium border border-[var(--ab-border)] hover:border-[var(--ab-accent)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[var(--ab-accent)]" /> Wire &amp; Remix
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = visualizingVideo;
                      setVisualizingVideo(null);
                      onTurnVideoIntoScript(target);
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium border border-[var(--ab-border)] hover:border-[var(--ab-accent)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                  >
                    <Film className="w-3.5 h-3.5" /> To Script
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};
