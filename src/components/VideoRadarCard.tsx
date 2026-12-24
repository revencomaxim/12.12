import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Brain,
  ExternalLink,
  EyeOff,
  Film,
  Info,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LinkToAgentButton } from './LinkToAgentButton';
import { ReelDownloadMenu } from './ReelDownloadMenu';
import {
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  formatRelativeReelAge,
  getVideoRadarOutlierBadgeState,
  type GlobalReelItem,
} from '../types/reelsFeed';
import { normalizeVaultAnalysisStatus } from '../utils/vaultAnalysisUtils';
import { releaseMediaElement } from '../utils/mediaCleanupUtils';
import {
  classifyReelVideoFormat,
  getVideoRadarFormatMeta,
} from '../utils/videoRadarFormats';
import {
  computeThumbErrorTransition,
  extractFallbackHookExcerpt,
  recordFailedRadarThumbShortcode,
  recordLoadedRadarThumbUrl,
  resolveInitialCardThumbState,
  resolveVideoRadarThumbPlan,
} from '../utils/videoRadarThumbCache';
import { releasePrewarmForReel } from '../utils/videoPrewarmer';
import {
  computeRemainingColdDeadlineMs,
  REEL_COLD_LOAD_DEADLINE_MS,
  useReelVideoPlayback,
} from '../hooks/useReelVideoPlayback';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface VideoRadarCardProps {
  reel: GlobalReelItem;
  isTracked: boolean;
  isAddedToBoard: boolean;
  isNew: boolean;
  isPlayingInline: boolean;
  isMuted: boolean;
  enableMobileCardSnap: boolean;
  adaptButtonLabel: string;
  thumbRetryVersion: number;
  registerCardRef: (shortcode: string, node: HTMLElement | null) => void;
  onOpenDetails: (reel: GlobalReelItem) => void;
  onStartInlinePlay: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onStopInlinePlay: () => void;
  onToggleMute: () => void;
  onSkipReel: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onQuickVaultToggle: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onQuickAddToBoard: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onAdaptInStudio: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onQuickToggleTrackCreator: (handle: string, e: React.MouseEvent) => void;
  onThumbFailed?: (shortcode: string) => void;
  isTrainedInBrain?: boolean;
  isTrainingBrain?: boolean;
  onTrainBrain?: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  isMoreLikeThis?: boolean;
  isUpdatingTaste?: boolean;
  onToggleMoreLikeThis?: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  hideMoreLikeThis?: boolean;
  cardIndex?: number;
  animateEntrance?: boolean;
  enterDelayMs?: number;
  isVaultView?: boolean;
  isRetryingVaultAnalysis?: boolean;
  onRetryVaultAnalysis?: (e: React.MouseEvent, reel: GlobalReelItem) => void;
  onShowToast?: (message: string) => void;
  /** Subtle tungsten-amber first-win spotlight cue on Card #1's Adapt Script button (no blocking overlay). */
  highlightAdaptCue?: boolean;
}

const releaseVideoElement = releaseMediaElement;
export const INLINE_STALL_WATCHDOG_MS = REEL_COLD_LOAD_DEADLINE_MS;
export const INLINE_STREAM_UNAVAILABLE_MESSAGE = 'Video stream unavailable';

export const VIDEO_RADAR_CARD_SHELL_CLASS =
  'w-full max-w-[440px] md:max-w-none mx-auto max-md:h-[min(calc(100dvh-15rem),604px)] max-md:max-h-[calc(100dvh-14rem)] min-h-[420px] md:h-[660px] lg:h-[640px] bg-[#111215] border border-white/[0.09] hover:border-white/[0.16] rounded-xl overflow-hidden flex flex-col transition-colors duration-150';
export const VIDEO_RADAR_MEDIA_STAGE_CLASS =
  'relative flex-1 min-h-0 max-md:max-h-[56dvh] w-full flex items-center justify-center overflow-hidden bg-[#08090a]';
export const VIDEO_RADAR_MEDIA_OBJECT_CLASS = 'relative z-10 h-full w-full object-contain';
export const VIDEO_RADAR_FOOTER_CLASS = 'shrink-0 px-3 py-2 flex flex-col gap-1.5 bg-[#111215]';

export function computeInlineWatchdogRemainingMs(
  startedAtMs: number | null,
  nowMs: number,
  deadlineMs = INLINE_STALL_WATCHDOG_MS
): number {
  return computeRemainingColdDeadlineMs(startedAtMs, nowMs, deadlineMs);
}

/**
 * Always allows ONE silent fresh recovery on Attempt 1 failure regardless of elapsed time
 * (no premature 3500ms cutoff), preventing false first-click errors while the server resolves.
 */
export function shouldAllowInlineFreshRetry(params: {
  alreadyRetriedFresh: boolean;
  isUsingFreshFallback: boolean;
  currentUrl: string;
  freshUrl: string;
  startedAtMs?: number | null;
  nowMs?: number;
}): boolean {
  if (params.alreadyRetriedFresh || params.isUsingFreshFallback) return false;
  if (params.currentUrl && params.freshUrl && params.currentUrl === params.freshUrl) return false;
  return true;
}

export const VideoRadarCard: React.FC<VideoRadarCardProps> = React.memo(
  ({
    reel,
    isTracked,
    isAddedToBoard,
    isNew,
    isPlayingInline,
    isMuted,
    enableMobileCardSnap,
    adaptButtonLabel,
    thumbRetryVersion,
    registerCardRef,
    onOpenDetails,
    onStartInlinePlay,
    onStopInlinePlay,
    onToggleMute,
    onSkipReel,
    onQuickVaultToggle,
    onQuickAddToBoard,
    onAdaptInStudio,
    onQuickToggleTrackCreator,
    onThumbFailed,
    isTrainedInBrain = false,
    isTrainingBrain = false,
    onTrainBrain,
    isMoreLikeThis = false,
    isUpdatingTaste = false,
    onToggleMoreLikeThis,
    hideMoreLikeThis = false,
    cardIndex,
    animateEntrance = false,
    enterDelayMs = 0,
    isVaultView = false,
    isRetryingVaultAnalysis = false,
    onRetryVaultAnalysis,
    onShowToast,
    highlightAdaptCue = false,
  }) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
    const isPriorityCard = typeof cardIndex === 'number' && cardIndex < 6;
    const [cardMoreMenuOpen, setCardMoreMenuOpen] = useState(false);
    const cardMoreMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      if (!cardMoreMenuOpen) return;
      const onPointerDown = (e: MouseEvent | TouchEvent) => {
        if (cardMoreMenuRef.current && !cardMoreMenuRef.current.contains(e.target as Node)) {
          setCardMoreMenuOpen(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setCardMoreMenuOpen(false);
        }
      };
      document.addEventListener('mousedown', onPointerDown);
      document.addEventListener('touchstart', onPointerDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('mousedown', onPointerDown);
        document.removeEventListener('touchstart', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [cardMoreMenuOpen]);
    const thumbPlan = useMemo(
      () =>
        resolveVideoRadarThumbPlan({
          shortcode: reel.shortcode,
          thumb_r2_url: reel.thumb_r2_url,
          thumb_proxy_url: reel.thumb_proxy_url,
        }),
      [reel.shortcode, reel.thumb_r2_url, reel.thumb_proxy_url]
    );
    const { primaryThumbUrl, fallbackThumbUrl } = thumbPlan;

    const initialThumbState = useMemo(
      () =>
        resolveInitialCardThumbState({
          shortcode: reel.shortcode,
          primaryThumbUrl,
          fallbackThumbUrl,
          thumbRetryVersion,
        }),
      [reel.shortcode, primaryThumbUrl, fallbackThumbUrl, thumbRetryVersion]
    );

    const [thumbLoaded, setThumbLoaded] = useState(initialThumbState.thumbLoaded);
    const [usedProxyFallback, setUsedProxyFallback] = useState(initialThumbState.usedProxyFallback);
    const [thumbFailed, setThumbFailed] = useState(initialThumbState.thumbFailed);
    const activeThumbUrl =
      usedProxyFallback && fallbackThumbUrl ? fallbackThumbUrl : primaryThumbUrl;

    const thumbImgRef = useRef<HTMLImageElement | null>(null);
    const videoElRef = useRef<HTMLVideoElement | null>(null);
    const progressBarRef = useRef<HTMLDivElement | null>(null);
    const isMutedRef = useRef<boolean>(isMuted);
    isMutedRef.current = isMuted;

    // Stable ref callback identity so parent/state re-renders NEVER trigger a null ref pass
    // that would call releaseVideoElement() and wipe out `src` mid-stream.
    // Releases hardware decoder ONLY when `<video>` actually detaches from DOM (stop/unmount).
    const attachVideoRef = useCallback((el: HTMLVideoElement | null) => {
      if (!el && videoElRef.current) {
        releaseVideoElement(videoElRef.current);
      }
      videoElRef.current = el;
      if (el) {
        el.setAttribute('webkit-playsinline', 'true');
        el.setAttribute('playsinline', 'true');
        el.playsInline = true;
        el.muted = isMutedRef.current;
      }
    }, []);

    // Release hardware decoder strictly on component unmount
    useEffect(() => {
      return () => {
        if (videoElRef.current) {
          releaseVideoElement(videoElRef.current);
          videoElRef.current = null;
        }
      };
    }, []);

    // Hydrate from persistent thumb cache on sliding-window remount; only reset on real source/retry changes
    useEffect(() => {
      const next = resolveInitialCardThumbState({
        shortcode: reel.shortcode,
        primaryThumbUrl,
        fallbackThumbUrl,
        thumbRetryVersion,
      });
      setThumbLoaded(next.thumbLoaded);
      setUsedProxyFallback(next.usedProxyFallback);
      setThumbFailed(next.thumbFailed);
    }, [reel.shortcode, primaryThumbUrl, fallbackThumbUrl, thumbRetryVersion]);

    // Guard against cached Safari/Chrome image completion race where onLoad fires before hydration
    useEffect(() => {
      const img = thumbImgRef.current;
      if (img && img.complete && img.naturalWidth > 0 && activeThumbUrl) {
        recordLoadedRadarThumbUrl(reel.shortcode, activeThumbUrl);
        setThumbLoaded(true);
        setThumbFailed(false);
      }
    }, [reel.shortcode, activeThumbUrl, isPlayingInline]);

    // Imperatively keep `video.muted` synced with React `isMuted` state
    useEffect(() => {
      if (videoElRef.current) {
        videoElRef.current.muted = isMuted;
      }
    }, [isMuted, isPlayingInline]);

    const attemptInlinePlay = useCallback((vid: HTMLVideoElement | null) => {
      if (!vid || typeof vid.play !== 'function') return;
      vid.muted = isMutedRef.current;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // If unmuted autoplay was blocked by browser gesture policy, retry muted cleanly
          if (!vid.muted) {
            vid.muted = true;
            const retryMuted = vid.play();
            if (retryMuted && typeof retryMuted.catch === 'function') {
              retryMuted.catch(() => undefined);
            }
          }
        });
      }
    }, []);

    const {
      videoSrc: inlineVideoUrl,
      videoReady,
      isResolving,
      videoError,
      errorReason,
      markVideoReady,
      handleVideoError,
      handleManualRetry,
    } = useReelVideoPlayback({
      reel,
      active: isPlayingInline,
      autoPlay: true,
      errorMessage: INLINE_STREAM_UNAVAILABLE_MESSAGE,
      videoRef: videoElRef,
      onPlayAttempt: attemptInlinePlay,
    });

    useEffect(() => {
      if (!isPlayingInline && progressBarRef.current) {
        progressBarRef.current.style.width = '0%';
      }
    }, [isPlayingInline]);

    const handleRetryInlinePlayback = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        if (progressBarRef.current) {
          progressBarRef.current.style.width = '0%';
        }
        handleManualRetry();
      },
      [handleManualRetry]
    );

    const safeThumb = activeThumbUrl && !thumbFailed ? activeThumbUrl : null;
    const outlierBadge = getVideoRadarOutlierBadgeState(reel.outlier_score, {
      engagementRate: reel.engagement_rate,
      likes: reel.likes,
      comments: reel.comments,
    });
    const instagramPermalink =
      reel.permalink || `https://www.instagram.com/reel/${reel.shortcode}/`;

    const linkToAgentAsset = useMemo(
      () => ({
        id: reel.shortcode,
        type: 'reel' as const,
        title: reel.title || `@${reel.creator_handle}`,
        subtitle: `@${reel.creator_handle}${
          reel.views ? ` · ${formatCompactMetric(reel.views)} views` : ''
        }`,
        shortcode: reel.shortcode,
        thumbnail_url: `/api/reels/${encodeURIComponent(reel.shortcode)}/thumb`,
        payload: {
          creator_handle: reel.creator_handle,
          caption: reel.caption,
          views: reel.views,
          outlier_score: reel.outlier_score,
          transcript: reel.transcript,
          ai_breakdown: reel.ai_breakdown,
        },
      }),
      [
        reel.shortcode,
        reel.title,
        reel.creator_handle,
        reel.views,
        reel.caption,
        reel.outlier_score,
        reel.transcript,
        reel.ai_breakdown,
      ]
    );

    return (
      <article
        ref={(node) => registerCardRef(reel.shortcode, node)}
        data-shortcode={reel.shortcode}
        data-entering={animateEntrance ? 'true' : undefined}
        style={
          animateEntrance
            ? ({
                '--ytm-radar-enter-delay': `${Math.max(0, Math.round(enterDelayMs))}ms`,
              } as React.CSSProperties)
            : undefined
        }
        onClick={() => onOpenDetails(reel)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetails(reel);
          }
        }}
        role="button"
        tabIndex={0}
        data-mobile-card-snap={enableMobileCardSnap ? 'true' : 'false'}
        className={`group ${VIDEO_RADAR_CARD_SHELL_CLASS} ${
          enableMobileCardSnap ? 'max-md:snap-center max-md:snap-always md:snap-none ' : ''
        }cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#38bdf8] [contain:layout_style_paint] [overflow-anchor:none] ${
          animateEntrance ? 'ytm-radar-card-enter' : ''
        }`}
      >
        {/* Uncropped Height-First Media Stage (Lazy Poster Idle / Inline Video on Tap) */}
        <div
          data-testid={`videoradar-media-frame-${reel.shortcode}`}
          className={VIDEO_RADAR_MEDIA_STAGE_CLASS}
        >
          {/* Lightweight dark radial studio backdrop behind letterboxed/pillarboxed frames (zero GPU  layer) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(30,39,50,0.92)_0%,rgba(13,17,23,0.98)_68%,#07090C_100%)]"
          />

          {isPlayingInline ? (
            <>
              {/* Crisp uncropped poster stays directly underneath until first video frame renders -> zero black flash or jump */}
              {safeThumb && !thumbFailed && (
                <img
                  src={safeThumb}
                  alt={reel.title}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  aria-hidden="true"
                  onError={() => {
                    const next = computeThumbErrorTransition({
                      usedProxyFallback,
                      fallbackThumbUrl,
                      primaryThumbUrl,
                    });
                    if (next.nextUsedProxyFallback && !usedProxyFallback) {
                      setUsedProxyFallback(true);
                    }
                    if (next.nextThumbFailed) {
                      recordFailedRadarThumbShortcode(reel.shortcode);
                      setThumbFailed(true);
                    }
                  }}
                  className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-contain"
                />
              )}
              {inlineVideoUrl && (
                <video
                  ref={attachVideoRef}
                  data-testid={`videoradar-inline-video-${reel.shortcode}`}
                  src={inlineVideoUrl}
                  poster={safeThumb || undefined}
                  autoPlay
                  playsInline
                  muted={isMuted}
                  loop
                  preload="auto"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStopInlinePlay();
                  }}
                  onLoadedData={markVideoReady}
                  onCanPlay={(e) => {
                    if (e.currentTarget.readyState >= 2) {
                      markVideoReady();
                    }
                    if (e.currentTarget.paused) {
                      attemptInlinePlay(e.currentTarget);
                    }
                  }}
                  onPlaying={markVideoReady}
                  onTimeUpdate={(e) => {
                    const videoEl = e.currentTarget;
                    if (videoEl.currentTime > 0 && !videoReady) {
                      markVideoReady();
                    }
                    if (
                      progressBarRef.current &&
                      videoEl.duration &&
                      Number.isFinite(videoEl.duration)
                    ) {
                      const pct = Math.min(
                        100,
                        Math.max(0, (videoEl.currentTime / videoEl.duration) * 100)
                      );
                      progressBarRef.current.style.width = `${pct}%`;
                    }
                  }}
                  onError={(e) => {
                    handleVideoError(e.currentTarget);
                  }}
                  className={`relative z-10 h-full w-full object-contain transition-opacity duration-100 ${
                    videoReady && !videoError ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}

              {/* Loading spinner over crisp poster while inline video resolves or buffers */}
              {(!videoReady || isResolving) && !videoError && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/75 border border-white/15">
                    <Loader2 className="h-5 w-5 animate-spin text-[#38bdf8]" />
                  </div>
                </div>
              )}

              {/* Clean inline playback error fallback */}
              {videoError && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-[#0B0E11]/95 px-4 text-center"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#222B35] bg-[#13181E]">
                    <Film className="h-5 w-5 text-[#38bdf8]" />
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <p className="text-[12px] font-medium text-[#F3F5F7] max-w-[230px]">
                      {videoError}
                    </p>
                    {errorReason && (
                      <p
                        data-testid={`videoradar-inline-error-reason-${reel.shortcode}`}
                        className="text-[10px] font-mono text-zinc-500"
                      >
                        {errorReason}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {errorReason !== 'NOT_A_VIDEO_POST' && (
                      <button
                        type="button"
                        data-testid={`videoradar-inline-retry-btn-${reel.shortcode}`}
                        onClick={handleRetryInlinePlayback}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13181E] border border-[#38bdf8]/60 text-[11px] font-semibold text-[#38bdf8] hover:bg-[#38bdf8]/10 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{t('explore:videoRadarCard.retry')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDetails(reel);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#38bdf8] text-[#0B0E11] text-[11px] font-semibold cursor-pointer"
                    >{t('explore:videoRadarCard.openDetails')}{' '}</button>
                    <a
                      href={instagramPermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13181E] border border-[#222B35] text-[11px] font-medium text-[#F3F5F7] hover:border-[#38bdf8]"
                    >
                      <span>Instagram</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              {/* Bottom inline playback controls: pause pill + mute pill + slim progress bar */}
              {!videoError && (
                <>
                  <div className="absolute inset-x-2.5 bottom-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStopInlinePlay();
                      }}
                      aria-label={t('explore:videoRadarCard.pauseVideo')}
                      className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-black/75 border border-white/15 text-[11px] font-medium text-white cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5 fill-white" />
                      <span>{t('explore:videoRadarCard.pause')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`videoradar-inline-mute-btn-${reel.shortcode}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleMute();
                      }}
                      aria-label={isMuted ? t('explore:auto.unmuteVideo') : t('explore:auto.muteVideo')}
                      className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-black/75 border border-white/15 text-[11px] font-medium text-white cursor-pointer"
                    >
                      {isMuted ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5 text-[#d0d6e0]" />
                          <span>{t('explore:videoRadarCard.tapForSound')}</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5 text-[#22c55e]" />
                          <span>{t('explore:videoRadarCard.soundOn')}</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-white/15 z-20"
                    aria-hidden="true"
                  >
                    <div
                      ref={progressBarRef}
                      className="h-full bg-[#ffffff] transition-[width] duration-150"
                      style={{ width: '0%' }}
                    />
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              {safeThumb ? (
                <>
                  {!thumbLoaded && (
                    <div className="absolute inset-0 z-[1] shimmer-skeleton" aria-hidden="true" />
                  )}
                  <img
                    ref={thumbImgRef}
                    src={safeThumb}
                    alt={reel.title}
                    loading={isPriorityCard ? 'eager' : 'lazy'}
                    fetchPriority={isPriorityCard ? 'high' : 'auto'}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={() => {
                      recordLoadedRadarThumbUrl(reel.shortcode, safeThumb);
                      setThumbLoaded(true);
                    }}
                    onError={() => {
                      const next = computeThumbErrorTransition({
                        usedProxyFallback,
                        fallbackThumbUrl,
                        primaryThumbUrl,
                      });
                      if (next.nextUsedProxyFallback && !usedProxyFallback) {
                        setUsedProxyFallback(true);
                      }
                      setThumbLoaded(next.nextThumbLoaded);
                      if (next.nextThumbFailed) {
                        recordFailedRadarThumbShortcode(reel.shortcode);
                        setThumbFailed(true);
                        onThumbFailed?.(reel.shortcode);
                      }
                    }}
                    className={`${VIDEO_RADAR_MEDIA_OBJECT_CLASS} transition-opacity duration-200 ${
                      thumbLoaded ? 'opacity-100' : 'opacity-0'
                    } md:transition-[opacity,transform] md:duration-200 md:group-hover:scale-[1.01]`}
                  />
                </>
              ) : (() => {
                const fmtId = reel.video_format || classifyReelVideoFormat(reel).primaryFormat;
                const fmtMeta = getVideoRadarFormatMeta(fmtId, t);
                const hookExcerpt = extractFallbackHookExcerpt(reel);
                return (
                  <div
                    data-testid={`videoradar-topic-fallback-${reel.shortcode}`}
                    className="relative z-10 flex h-full w-full flex-col justify-between bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.12)_0%,rgba(17,18,21,0.98)_55%,#08090a_100%)] px-5 pt-14 pb-16 text-left"
                  >
                    <div className="flex flex-col gap-2.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-medium text-[#d0d6e0] truncate max-w-[180px]">
                          @{reel.creator_handle}
                        </span>
                        {fmtMeta && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] border font-mono text-[9.5px] font-semibold leading-none whitespace-nowrap ${fmtMeta.badgeClass}`}
                          >
                            {fmtMeta.shortLabel}
                          </span>
                        )}
                      </div>
                      <p className="font-body text-[15px] leading-[1.35] font-semibold text-[#f7f8f8] line-clamp-4">
                        {hookExcerpt}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.09]">
                      <span className="text-[11px] text-[#8a8f98]">{t('explore:videoRadarCard.previewUnavailable')}{' '}</span>
                      <span className="font-mono text-[11px] text-[#d0d6e0] tabular-nums">
                        {formatCompactMetric(reel.views)}{' '}{t('explore:videoRadarCard.views')}{' '}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Centered Inline Play Button (crisp dark fill, zero backdrop-blur for smooth iOS scrolling) */}
              <button
                type="button"
                data-testid={`videoradar-inline-play-btn-${reel.shortcode}`}
                aria-label={t('explore:videoRadarCard.playVideo')}
                onClick={(e) => {
                  releasePrewarmForReel(reel.shortcode);
                  onStartInlinePlay(e, reel);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    releasePrewarmForReel(reel.shortcode);
                    onStartInlinePlay(e as unknown as React.MouseEvent, reel);
                  }
                }}
                className="absolute inset-0 m-auto z-20 w-14 h-14 rounded-full bg-[#08090a]/80 border border-white/20 hover:border-white/45 text-white flex items-center justify-center active:scale-95 transition-transform duration-150 cursor-pointer"
              >
                <Play className="w-6 h-6 fill-white translate-x-0.5" />
              </button>
            </>
          )}

          {/* Light top gradient scrim so badges remain readable over bright frames */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 via-black/25 to-transparent z-[15]"
            aria-hidden="true"
          />

          {/* Full-Width Top Overlay Controls */}
          <div className="absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 px-2.5 pt-2.5 pointer-events-none">
            {/* Top-left Outlier / Trend Badge (hidden below 1.2x) + NEW Live Pull Badge */}
            <div className="flex flex-wrap items-center gap-1 min-w-0 pointer-events-auto">
              {outlierBadge.showBadge && outlierBadge.label && (
                <span
                  data-testid={`videoradar-outlier-badge-${reel.shortcode}`}
                  className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-medium tabular-nums max-w-full truncate shrink-0 md:shrink ${outlierBadge.pillClass}`}
                >
                  {outlierBadge.label.replace(/\bOUTLIER\b/i, t('explore:videoRadarCard.outlier'))}
                </span>
              )}
              {isNew && (
                <span
                  data-testid={`videoradar-new-badge-${reel.shortcode}`}
                  className="px-2 py-0.5 rounded-full bg-[#22c55e] text-[#08090a] font-mono text-[10px] font-bold tracking-[0.04em] shrink-0"
                >{t('explore:videoRadarCard.new')}{' '}</span>
              )}
            </div>

            {/* Top-right Action Buttons (single row on mobile & desktop; >=44x44px tap zones on < md with compact visual pills) */}
            <div
              data-testid={`videoradar-card-top-actions-${reel.shortcode}`}
              className="flex flex-nowrap items-center justify-end gap-0 md:gap-1 -mr-1.5 md:mr-0 -mt-1.5 md:mt-0 shrink-0 pointer-events-auto"
            >
              <button
                type="button"
                data-testid={`videoradar-skip-btn-mobile-${reel.shortcode}`}
                onClick={(e) => onSkipReel(e, reel)}
                aria-label={t('explore:auto.hideAndSkip', { v1: reel.title })}
                title={t('explore:videoRadarCard.hideSkip')}
                className="inline-flex md:hidden items-center justify-center min-w-[44px] min-h-[44px] text-[#d0d6e0] hover:text-[#ef4444] transition-colors duration-[120ms] cursor-pointer shrink-0"
              >
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] border bg-[#08090a]/85 border-white/[0.12] hover:border-[#ef4444]/60">
                  <EyeOff className="w-3.5 h-3.5" />
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => onQuickVaultToggle(e, reel)}
                aria-label={reel.vault_saved ? t('explore:auto.removeFromVault') : t('explore:vaultHookBank.saveToVault')}
                title={reel.vault_saved ? t('explore:auto.savedInVault') : t('explore:vaultHookBank.saveToVault')}
                className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-7 md:h-7 md:rounded-[6px] md:border transition-colors duration-[120ms] cursor-pointer shrink-0 ${
                  reel.vault_saved
                    ? 'md:bg-[#ffffff] md:border-[#ffffff] text-[#08090a]'
                    : 'md:bg-[#08090a]/85 md:border-white/[0.12] text-[#f7f8f8] md:hover:border-white/[0.26]'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-8 h-8 md:w-auto md:h-auto rounded-[8px] md:rounded-none border md:border-0 transition-colors duration-[120ms] ${
                    reel.vault_saved
                      ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a] md:bg-transparent'
                      : 'bg-[#08090a]/85 border-white/[0.12] md:bg-transparent'
                  }`}
                >
                  {reel.vault_saved ? (
                    <BookmarkCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>
              <LinkToAgentButton
                variant="icon"
                testId={`radar-link-agent-${reel.shortcode}`}
                asset={linkToAgentAsset}
              />
              <ReelDownloadMenu
                shortcode={reel.shortcode}
                creatorHandle={reel.creator_handle}
                variant="card"
                onNotify={onShowToast}
              />
            </div>
          </div>

          {/* Bottom-left Media Overlay: Compact toggleable "More like this" pill (>=44px tap zone on < md) */}
          {!hideMoreLikeThis && onToggleMoreLikeThis && (
            <button
              type="button"
              data-testid={`videoradar-more-like-this-btn-${reel.shortcode}`}
              aria-pressed={isMoreLikeThis}
              aria-label={isMoreLikeThis ? t('explore:auto.removeMoreLikeThisFeedback') : t('explore:feedMemoryDrawer.moreLikeThis')}
              title={isMoreLikeThis ? t('explore:auto.tunedClickToUndoMore') : t('explore:auto.tuneRadarForSimilarStyles')}
              disabled={isUpdatingTaste}
              onClick={(e) => {
                e.stopPropagation();
                onToggleMoreLikeThis(e, reel);
              }}
              className={`absolute left-1.5 md:left-2.5 z-20 inline-flex items-center min-h-[44px] md:min-h-0 cursor-pointer disabled:opacity-65 ${
                isPlayingInline && !videoError ? 'bottom-11 md:bottom-12' : 'bottom-1 md:bottom-2.5'
              }`}
            >
              <span
                className={`inline-flex items-center gap-1.5 h-8 md:h-7 px-3 md:px-2.5 rounded-full border font-body text-[11px] font-semibold backdrop-blur-sm transition-all duration-[120ms] ${
                  isMoreLikeThis
                    ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                    : 'bg-[#08090a]/85 border-white/[0.14] text-[#f7f8f8] hover:border-white/[0.28]'
                }`}
              >
                <ThumbsUp className={`w-3 h-3 shrink-0 ${isMoreLikeThis ? 'fill-current' : ''}`} />
                <span>{isMoreLikeThis ? t('explore:auto.moreLikeThis') : t('explore:feedMemoryDrawer.moreLikeThis')}</span>
              </span>
            </button>
          )}
        </div>

        {/* Compact Non-Shrinking Footer (all details, stats & actions visible alongside full video) */}
        <div className={VIDEO_RADAR_FOOTER_CLASS}>
          <div className="flex items-center justify-between gap-2">
            <h2
              className="font-body text-[12.5px] leading-[17px] font-semibold text-[#f7f8f8] truncate min-w-0"
              title={reel.title}
            >
              {reel.title}
            </h2>
            {(() => {
              const fmtId = reel.video_format || classifyReelVideoFormat(reel).primaryFormat;
              const fmtMeta = getVideoRadarFormatMeta(fmtId, t);
              if (!fmtMeta) return null;
              return (
                <span
                  data-testid={`videoradar-format-badge-${reel.shortcode}`}
                  title={fmtMeta.label}
                  className={`px-1.5 py-0.5 rounded-[5px] border font-mono text-[9.5px] font-semibold leading-none whitespace-nowrap shrink-0 ${fmtMeta.badgeClass}`}
                >
                  {fmtMeta.shortLabel}
                </span>
              );
            })()}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span
              className="font-body text-[11.5px] text-[#8a8f98] truncate"
              title={`@${reel.creator_handle}`}
            >
              @{reel.creator_handle} ·{' '}
              {(() => {
                const raw = formatRelativeReelAge(reel.posted_at);
                const m = /^(\d+)(m|h|d|w|mo|y)\s+ago$/i.exec(raw);
                if (!m) return raw;
                return t(`explore:videoRadarCard.age.${m[2].toLowerCase()}`, { count: Number(m[1]) });
              })()}
            </span>
            {reel.creator_handle && reel.creator_handle !== 'unknown' && (
              <button
                type="button"
                onClick={(e) => onQuickToggleTrackCreator(reel.creator_handle, e)}
                data-testid={`card-track-creator-${reel.creator_handle}`}
                className="inline-flex items-center min-h-[44px] md:min-h-0 -my-2 md:my-0 shrink-0 cursor-pointer"
              >
                <span
                  className={`px-2.5 py-1 md:px-2 md:py-0.5 rounded-full border font-body text-[11px] md:text-[10.5px] font-medium transition-colors duration-[120ms] ${
                    isTracked
                      ? 'bg-[#22c55e]/12 border-[#22c55e]/45 text-[#22c55e]'
                      : 'bg-[#191a1f] border-white/[0.1] hover:border-white/[0.22] text-[#f7f8f8]'
                  }`}
                >
                  {isTracked ? t('explore:auto.tracked') : t('explore:reelPlayerModal.track')}
                </span>
              </button>
            )}
          </div>

          {/* Compact Vault Auto-Analysis Live Status Pill & Auto-Categorization */}
          {isVaultView && (() => {
            const vaultStatus = normalizeVaultAnalysisStatus(reel.analysis_status);
            const vaultCategory =
              reel.vault_category ||
              reel.dna_adapt_prep_json?.vaultCategory ||
              reel.deep_analysis_json?.category ||
              null;
            const vaultTags = (
              Array.isArray(reel.vault_tags) && reel.vault_tags.length > 0
                ? reel.vault_tags
                : reel.dna_adapt_prep_json?.vaultTags || []
            ).slice(0, 2);

            if (vaultStatus === 'queued' || vaultStatus === 'analyzing') {
              return (
                <div
                  data-testid={`vault-status-pill-analyzing-${reel.shortcode}`}
                  className="flex items-center gap-1.5 min-w-0 px-2 py-1 rounded-md border border-[#7c3aed]/35 bg-[#7c3aed]/[0.08] text-[10.5px] font-medium text-[#d0d6e0]"
                >
                  <Loader2 className="w-3 h-3 animate-spin text-[#7c3aed] shrink-0" />
                  <span className="truncate">{t('explore:videoRadarCard.analyzingSyncingToDna')}</span>
                </div>
              );
            }

            if (vaultStatus === 'ready') {
              return (
                <div
                  data-testid={`vault-status-pill-ready-${reel.shortcode}`}
                  className="flex flex-col gap-1 min-w-0 px-2 py-1.5 rounded-md border border-[#22c55e]/35 bg-[#22c55e]/[0.08] text-[10.5px]"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#22c55e] whitespace-nowrap shrink-0">
                      <span>✦</span>
                      <span>{t('explore:videoRadarCard.readyToAdapt')}</span>
                    </span>
                    {vaultCategory && (
                      <span
                        data-testid={`vault-category-badge-${reel.shortcode}`}
                        className="font-mono text-[9.5px] uppercase tracking-[0.04em] text-[#d0d6e0] whitespace-nowrap truncate"
                      >
                        {vaultCategory}
                      </span>
                    )}
                  </div>
                  {vaultTags.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap min-w-0 font-mono text-[9.5px] text-[#8a8f98]">
                      {vaultTags.map((tag) => (
                        <span key={tag} className="whitespace-nowrap">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            if (vaultStatus === 'failed') {
              return (
                <div
                  data-testid={`vault-status-pill-failed-${reel.shortcode}`}
                  className="flex items-center justify-between gap-2 min-w-0 px-2 py-1 rounded-md border border-white/[0.09] bg-[#191a1f] text-[10.5px] text-[#8a8f98]"
                >
                  <span className="truncate">{t('explore:videoRadarCard.analysisPaused')}</span>
                  {onRetryVaultAnalysis && (
                    <button
                      type="button"
                      data-testid={`vault-retry-analysis-btn-${reel.shortcode}`}
                      disabled={isRetryingVaultAnalysis}
                      onClick={(e) => onRetryVaultAnalysis(e, reel)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-white/[0.14] bg-[#111215] hover:bg-[#ffffff] text-[#f7f8f8] hover:text-[#08090a] font-mono text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isRetryingVaultAnalysis ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-2.5 h-2.5" />
                      )}
                      <span>{t('explore:videoRadarCard.retryAnalysis')}</span>
                    </button>
                  )}
                </div>
              );
            }

            return null;
          })()}

          <div className="pt-1.5 border-t border-white/[0.08] grid grid-cols-3 gap-1 font-mono text-[10.5px] leading-tight tabular-nums">
            <div className="flex flex-col">
              <span className="text-[9.5px] text-[#8a8f98]">{t('explore:videoRadarCard.views2')}</span>
              <span className="text-[#f7f8f8]">{formatCompactMetric(reel.views)}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9.5px] text-[#8a8f98]">{t('explore:videoRadarCard.eng')}</span>
              <span className="text-[#f7f8f8]">
                {formatEngagementPercent(reel.engagement_rate, reel.views, reel.likes, reel.comments)}
              </span>
            </div>
            <div className="flex flex-col text-right">
              <span className="text-[9.5px] text-[#8a8f98]">{t('explore:videoRadarCard.outlier')}</span>
              <span className={outlierBadge.footerValueClass}>
                {formatOutlierMultiplier(reel.outlier_score)}
              </span>
            </div>
          </div>

          {/* Single Crisp Card Footer Row: Adapt Script | Save | More (...) */}
          {highlightAdaptCue && (
            <div
              data-testid="videoradar-first-win-spotlight-cue"
              className="flex items-center gap-1.5 rounded-md border border-[#7c3aed]/40 bg-[#7c3aed]/[0.1] px-2 py-1 text-[10.5px] font-medium text-[#d0d6e0] leading-tight min-w-0"
            >
              <Sparkles className="w-3 h-3 text-[#7c3aed] shrink-0" aria-hidden="true" />
              <span className="truncate">{t('explore:videoRadarCard.startHereAdaptToYourDna')}</span>
            </div>
          )}
          <div className="pt-1.5 border-t border-white/[0.08] flex items-center gap-1.5 min-w-0 relative">
            <button
              type="button"
              data-testid={`reel-adapt-studio-btn-${reel.shortcode}`}
              title={adaptButtonLabel || t('explore:reelPlayerModal.adaptScript')}
              aria-label={adaptButtonLabel || t('explore:reelPlayerModal.adaptScript')}
              onClick={(e) => onAdaptInStudio(e, reel)}
              className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 2xl:gap-1.5 min-h-[44px] md:min-h-[34px] px-2.5 md:px-2 2xl:px-2.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-[11px] 2xl:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                highlightAdaptCue ? 'ring-2 ring-[#7c3aed]/75 ring-offset-2 ring-offset-[#111215]' : ''
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" />
              <span className="whitespace-nowrap">{adaptButtonLabel?.trim() || t('explore:reelPlayerModal.adaptScript')}</span>
            </button>

            <button
              type="button"
              data-testid={`reel-save-vault-btn-${reel.shortcode}`}
              onClick={(e) => onQuickVaultToggle(e, reel)}
              className={`inline-flex items-center justify-center gap-1 min-w-0 min-h-[44px] md:min-h-[34px] px-2.5 md:px-2 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                reel.vault_saved
                  ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                  : 'bg-[#191a1f] border-white/[0.1] text-[#d0d6e0] hover:border-white/[0.22] hover:text-[#f7f8f8]'
              }`}
            >
              {reel.vault_saved ? (
                <BookmarkCheck className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" />
              ) : (
                <Bookmark className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" />
              )}
              <span>{reel.vault_saved ? t('explore:ideaNotes.saved') : t('explore:imageNoteCapture.save')}</span>
            </button>

            <div className="relative shrink-0" ref={cardMoreMenuRef}>
              <button
                type="button"
                data-testid={`reel-card-more-btn-${reel.shortcode}`}
                aria-label={t('explore:videoRadarCard.moreActions')}
                aria-haspopup="menu"
                aria-expanded={cardMoreMenuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setCardMoreMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4 shrink-0" />
              </button>

              {cardMoreMenuOpen && (
                <div
                  role="menu"
                  aria-label={t('explore:videoRadarCard.reelQuickActions')}
                  data-testid={`reel-card-more-menu-${reel.shortcode}`}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 bottom-full mb-1.5 z-40 w-44 rounded-xl border border-white/[0.12] bg-[#111215] p-1 shadow-2xl space-y-0.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid={`reel-details-btn-${reel.shortcode}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCardMoreMenuOpen(false);
                      onOpenDetails(reel);
                    }}
                    className="w-full inline-flex items-center gap-2 min-h-[44px] md:min-h-[34px] px-2.5 rounded-lg text-left text-[12px] font-medium text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5 shrink-0 text-[#8a8f98]" />
                    <span>{t('explore:videoRadarCard.details')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-testid={`videoradar-add-board-btn-${reel.shortcode}`}
                    onClick={(e) => {
                      setCardMoreMenuOpen(false);
                      onQuickAddToBoard(e, reel);
                    }}
                    className={`w-full inline-flex items-center gap-2 min-h-[44px] md:min-h-[34px] px-2.5 rounded-lg text-left text-[12px] font-medium transition-colors cursor-pointer ${
                      isAddedToBoard
                        ? 'text-[#22c55e] hover:bg-[#191a1f]'
                        : 'text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8]'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5 shrink-0 text-[#8a8f98]" />
                    <span>{isAddedToBoard ? t('explore:auto.onBoard') : t('explore:auto.board')}</span>
                  </button>

                  {onTrainBrain && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid={`videoradar-train-brain-btn-${reel.shortcode}`}
                      disabled={isTrainingBrain}
                      onClick={(e) => {
                        setCardMoreMenuOpen(false);
                        onTrainBrain(e, reel);
                      }}
                      title={
                        isTrainedInBrain
                          ? t('explore:auto.styleSavedToYourProfile')
                          : t('explore:auto.saveThisReelSPacing')
                      }
                      className={`w-full inline-flex items-center gap-2 min-h-[44px] md:min-h-[34px] px-2.5 rounded-lg text-left text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                        isTrainedInBrain
                          ? 'text-[#22c55e] hover:bg-[#191a1f]'
                          : 'text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8]'
                      }`}
                    >
                      {isTrainingBrain ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#7c3aed]" />
                      ) : (
                        <Brain className="w-3.5 h-3.5 shrink-0 text-[#8a8f98]" />
                      )}
                      <span>
                        {isTrainingBrain
                          ? 'Matching...'
                          : isTrainedInBrain
                            ? t('explore:auto.matched')
                            : t('explore:auto.matchStyle')}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    data-testid={`videoradar-skip-btn-${reel.shortcode}`}
                    onClick={(e) => {
                      setCardMoreMenuOpen(false);
                      onSkipReel(e, reel);
                    }}
                    aria-label={t('explore:auto.hideAndSkip', { v1: reel.title })}
                    className="w-full inline-flex items-center gap-2 min-h-[44px] md:min-h-[34px] px-2.5 rounded-lg text-left text-[12px] font-medium text-[#8a8f98] hover:text-[#ef4444] hover:bg-[#ef4444]/10 transition-colors cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('explore:videoRadarCard.hide')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </article>
    );
  }
);

VideoRadarCard.displayName = 'VideoRadarCard';
