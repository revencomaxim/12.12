import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { type ReelPlaybackSourceInput } from '../utils/mediaProxy';
import {
  clearCachedResolvedReelPlayback,
  getCachedResolvedReelPlayback,
  getSafeHttpsR2Url,
  releasePrewarmForReel,
  resolveReelPlaybackDetailed,
} from '../utils/videoPrewarmer';

/**
 * Total non-resetting cold-load deadline from initial Play click / modal open.
 * Switching from Attempt 1 -> silent `/resolve?fresh=1` Attempt 2 MUST NEVER extend this deadline.
 */
export const REEL_COLD_LOAD_DEADLINE_MS = 14_000;
export const PHOTO_ONLY_UNAVAILABLE_MESSAGE = 'Photo / carousel post — open on Instagram';

export function computeRemainingColdDeadlineMs(
  startedAtMs: number | null,
  nowMs: number,
  deadlineMs = REEL_COLD_LOAD_DEADLINE_MS
): number {
  if (startedAtMs === null) return deadlineMs;
  return Math.max(0, deadlineMs - Math.max(0, nowMs - startedAtMs));
}

export function formatReelPlaybackErrorMessage(
  reason: string | null | undefined,
  defaultErrorMessage: string
): string {
  if (reason === 'NOT_A_VIDEO_POST') {
    return PHOTO_ONLY_UNAVAILABLE_MESSAGE;
  }
  return defaultErrorMessage;
}

/**
 * Fast Path URL check (zero network round-trip before mounting `<video>`):
 * - Returns direct `https://` R2 URL when present (`video_cached !== false`).
 * - Returns already-cached resolved URL (from desktop hover prewarm or earlier session lookup).
 * - Returns `''` on Cold Path so the hook resolves via `GET /api/reels/:id/resolve` BEFORE mounting `<video>`.
 */
export function getFastReelPlaybackUrl(reel: ReelPlaybackSourceInput | null | undefined): string {
  if (!reel) return '';
  if (reel.video_cached !== false) {
    const directR2 = getSafeHttpsR2Url(reel.video_r2_url ?? reel.r2VideoUrl);
    if (directR2) {
      return directR2;
    }
  }
  const identifier = String(reel.shortcode || reel.id || '').trim();
  if (!identifier) return '';
  const cached = getCachedResolvedReelPlayback(identifier);
  if (cached?.playableUrl) {
    return cached.playableUrl;
  }
  return '';
}

export function appendCacheBusterToProxyUrl(url: string, nowMs = Date.now()): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('/api/reels/')) return trimmed;
  if (/[?&]t=\d+/.test(trimmed)) return trimmed;
  return `${trimmed}${trimmed.includes('?') ? '&' : '?'}t=${nowMs}`;
}

export function classifyMountedVideoPlaybackError(params: {
  videoSrc: string;
  mediaErrorCode?: number | null;
  lastServerReason?: string | null;
}): string {
  const isR2Url = Boolean(getSafeHttpsR2Url(params.videoSrc));
  if (params.mediaErrorCode === 3) {
    return 'BROWSER_DECODE_ERROR';
  }
  if (isR2Url) {
    return 'R2_OBJECT_MISSING';
  }
  if (params.lastServerReason) {
    return params.lastServerReason;
  }
  return 'BROWSER_DECODE_ERROR';
}

/**
 * Always allows ONE silent fresh recovery on Attempt 1 failure regardless of elapsed time
 * (no premature 3500ms cutoff), while guaranteeing zero infinite retry loops.
 */
export function shouldAttemptSilentFreshRecovery(params: {
  alreadyRetriedFresh: boolean;
  isRecovering: boolean;
  shortcode: string | null | undefined;
}): boolean {
  if (params.alreadyRetriedFresh || params.isRecovering) return false;
  return Boolean(String(params.shortcode || '').trim());
}

export type FreshRecoveryDetailedOutcome =
  | { ok: true; url: string; isR2: boolean }
  | { ok: false; reason: string; status: number };

/**
 * Runs ONE deduplicated silent recovery via `GET /api/reels/:shortcode/resolve?fresh=1`,
 * returning either a fresh playable URL (with `&t=<ts>` cache-buster on proxy URLs)
 * or the exact structured diagnostic `reason` code from the server.
 */
export async function resolveFreshRecoveryDetailed(
  shortcode: string,
  opts?: { fetchImpl?: typeof fetch; nowMs?: number }
): Promise<FreshRecoveryDetailedOutcome> {
  const code = String(shortcode || '').trim();
  if (!code) {
    return { ok: false, reason: 'BAD_SHORTCODE', status: 400 };
  }

  clearCachedResolvedReelPlayback(code);
  const nowMs = opts?.nowMs ?? Date.now();
  const outcome = await resolveReelPlaybackDetailed(code, {
    fresh: true,
    fetchImpl: opts?.fetchImpl,
  });
  if (outcome.ok) {
    const url = outcome.entry.isR2
      ? outcome.entry.playableUrl
      : appendCacheBusterToProxyUrl(outcome.entry.playableUrl, nowMs);
    return { ok: true, url, isR2: outcome.entry.isR2 };
  }
  return { ok: false, reason: outcome.reason, status: outcome.status };
}

/**
 * Backward-compatible helper that resolves a fresh recovery URL via `/resolve?fresh=1`
 * and falls back to `/api/reels/:id/stream?fresh=1&t=<ts>` only on transient upstream errors.
 */
export async function resolveFreshRecoveryVideoUrl(
  shortcode: string,
  opts?: { fetchImpl?: typeof fetch; nowMs?: number }
): Promise<string> {
  const code = String(shortcode || '').trim();
  if (!code) return '';

  const nowMs = opts?.nowMs ?? Date.now();
  const detailed = await resolveFreshRecoveryDetailed(code, opts);
  if (detailed.ok) {
    return detailed.url;
  }
  if (detailed.status >= 500) {
    return `/api/reels/${encodeURIComponent(code)}/stream?fresh=1&t=${nowMs}`;
  }
  return '';
}

export interface UseReelVideoPlaybackParams {
  reel: ReelPlaybackSourceInput | null | undefined;
  active: boolean;
  autoPlay: boolean;
  errorMessage: string;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  onPlayAttempt?: (videoEl: HTMLVideoElement | null) => void;
}

export interface UseReelVideoPlaybackResult {
  videoSrc: string;
  videoReady: boolean;
  isResolving: boolean;
  isRecovering: boolean;
  videoError: string | null;
  errorReason: string | null;
  retryNonce: number;
  markVideoReady: () => void;
  handleVideoError: (videoEl?: HTMLVideoElement | null) => void;
  handleManualRetry: () => void;
}

/**
 * Deterministic Resolve-Before-Mount video playback hook shared by BOTH
 * `VideoRadarCard` inline playback AND `ReelNativePlayerModal` (Video Details):
 * 1. Immediately releases `videoPrewarmer` off-screen `<video>` when playback activates.
 * 2. Fast Path (direct `https://` R2 URL or already-cached resolved URL): mounts `<video>`
 *    immediately (~50–250ms start, zero black flash).
 * 3. Cold Path (older/non-R2 Reel not yet resolved): keeps poster + spinner visible while
 *    making ONE deduped `GET /api/reels/:id/resolve` call BEFORE mounting `<video>`.
 * 4. On mounted `<video>` Attempt 1 `onError`: runs ONE silent `/resolve?fresh=1` recovery,
 *    appending `&t=<ts>` cache-buster on proxy URLs, reloads, and resumes `.play()`.
 * 5. Surfaces exact server diagnostic `errorReason` (incl. `NOT_A_VIDEO_POST`) if `/resolve`
 *    fails, Attempt 2 errors, or the strict non-resetting 14s cold-load deadline expires.
 */
export function useReelVideoPlayback({
  reel,
  active,
  autoPlay,
  errorMessage,
  videoRef,
  onPlayAttempt,
}: UseReelVideoPlaybackParams): UseReelVideoPlaybackResult {
  const shortcode = String(reel?.shortcode || reel?.id || '').trim();
  const initialFastUrl = active && reel ? getFastReelPlaybackUrl(reel) : '';

  const [resolvedSrc, setResolvedSrc] = useState<string>(initialFastUrl);
  const [isResolving, setIsResolving] = useState<boolean>(
    Boolean(active && shortcode && !initialFastUrl)
  );
  const [videoReady, setVideoReady] = useState(false);
  const [isRecovering, setIsRecovering] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const sessionTokenRef = useRef(0);
  const startedAtRef = useRef<number | null>(null);
  const hasAttemptedRecoveryRef = useRef(false);
  const isRecoveringRef = useRef(false);
  const lastServerReasonRef = useRef<string | null>(null);
  const reelRef = useRef(reel);
  reelRef.current = reel;
  const errorMessageRef = useRef(errorMessage);
  errorMessageRef.current = errorMessage;
  const onPlayAttemptRef = useRef(onPlayAttempt);
  onPlayAttemptRef.current = onPlayAttempt;
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;

  const videoSrc = active ? resolvedSrc : '';

  const failPlayback = useCallback((reason: string, customMessage?: string) => {
    hasAttemptedRecoveryRef.current = true;
    isRecoveringRef.current = false;
    lastServerReasonRef.current = reason;
    setIsResolving(false);
    setIsRecovering(false);
    setVideoReady(true);
    setErrorReason(reason);
    setVideoError(
      formatReelPlaybackErrorMessage(reason, customMessage ?? errorMessageRef.current)
    );
  }, []);

  // Reset playback state when activating, deactivating, or switching Reels
  useEffect(() => {
    const token = ++sessionTokenRef.current;
    if (!active || !shortcode) {
      startedAtRef.current = null;
      hasAttemptedRecoveryRef.current = false;
      isRecoveringRef.current = false;
      lastServerReasonRef.current = null;
      setResolvedSrc('');
      setIsResolving(false);
      setVideoReady(false);
      setIsRecovering(false);
      setVideoError(null);
      setErrorReason(null);
      setRetryNonce(0);
      return;
    }

    releasePrewarmForReel(shortcode);
    startedAtRef.current = Date.now();
    hasAttemptedRecoveryRef.current = false;
    isRecoveringRef.current = false;
    lastServerReasonRef.current = null;
    setVideoReady(false);
    setIsRecovering(false);
    setVideoError(null);
    setErrorReason(null);

    const fastUrl = getFastReelPlaybackUrl(reelRef.current);
    if (fastUrl) {
      // Fast Path: direct R2 or already-warmed resolved URL -> mount <video> immediately
      setResolvedSrc(fastUrl);
      setIsResolving(false);
      return;
    }

    // Cold Path: resolve via ONE deduped GET /api/reels/:id/resolve BEFORE mounting <video>
    setResolvedSrc('');
    setIsResolving(true);

    void resolveReelPlaybackDetailed(shortcode).then((outcome) => {
      if (sessionTokenRef.current !== token) return;
      setIsResolving(false);
      if (!outcome.ok) {
        failPlayback(outcome.reason);
        return;
      }
      setResolvedSrc(outcome.entry.playableUrl);
    });
  }, [active, shortcode, failPlayback]);

  const markVideoReady = useCallback(() => {
    isRecoveringRef.current = false;
    setIsResolving(false);
    setIsRecovering(false);
    setVideoReady(true);
    setVideoError(null);
    setErrorReason(null);
  }, []);

  const triggerPlayOnElement = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    if (onPlayAttemptRef.current) {
      onPlayAttemptRef.current(el);
      return;
    }
    if (autoPlayRef.current && typeof el.play === 'function') {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => undefined);
      }
    }
  }, []);

  // Trigger load + play when active `<video>` mounts or switches to a recovered URL
  useEffect(() => {
    if (!active || !videoSrc || videoError) return;
    const vid = videoRef.current;
    if (!vid) return;
    if (hasAttemptedRecoveryRef.current || retryNonce > 0) {
      try {
        vid.load();
      } catch {
        // ignore reload edge cases
      }
    }
    if (autoPlayRef.current) {
      triggerPlayOnElement(vid);
    }
  }, [active, videoSrc, retryNonce, videoError, videoRef, triggerPlayOnElement]);

  // Strict non-resetting 14-second cold-load deadline (NEVER resets when silent recovery runs)
  useEffect(() => {
    if (!active || !shortcode || videoReady || videoError) return;
    const remainingMs = computeRemainingColdDeadlineMs(startedAtRef.current, Date.now());
    const triggerDeadlineFallback = () => {
      const vid = videoRef.current;
      if (vid && (vid.readyState >= 2 || vid.currentTime > 0)) {
        markVideoReady();
        return;
      }
      // Invalidate any late in-flight /resolve promise so it cannot resurrect a timed-out attempt
      sessionTokenRef.current += 1;
      if (vid) {
        try {
          vid.pause();
        } catch {
          // ignore
        }
      }
      failPlayback('UPSTREAM_TIMEOUT', errorMessage);
    };

    if (remainingMs <= 0) {
      triggerDeadlineFallback();
      return;
    }

    const timer = window.setTimeout(triggerDeadlineFallback, remainingMs);
    return () => window.clearTimeout(timer);
  }, [
    active,
    shortcode,
    videoReady,
    videoError,
    retryNonce,
    errorMessage,
    videoRef,
    markVideoReady,
    failPlayback,
  ]);

  const handleVideoError = useCallback(
    (videoEl?: HTMLVideoElement | null) => {
      if (!active || !shortcode) return;

      const allowRecovery = shouldAttemptSilentFreshRecovery({
        alreadyRetriedFresh: hasAttemptedRecoveryRef.current,
        isRecovering: isRecoveringRef.current,
        shortcode,
      });

      if (allowRecovery) {
        const token = sessionTokenRef.current;
        hasAttemptedRecoveryRef.current = true;
        isRecoveringRef.current = true;
        setIsRecovering(true);
        setVideoReady(false);
        setVideoError(null);
        setErrorReason(null);

        void resolveFreshRecoveryDetailed(shortcode).then((outcome) => {
          if (sessionTokenRef.current !== token) return;
          isRecoveringRef.current = false;
          setIsRecovering(false);

          if (!outcome.ok) {
            failPlayback(outcome.reason, errorMessage);
            return;
          }

          setResolvedSrc(outcome.url);
          const targetEl = videoEl ?? videoRef.current;
          if (targetEl) {
            try {
              targetEl.src = outcome.url;
              targetEl.load();
            } catch {
              // React src update will still apply cleanly
            }
            if (autoPlayRef.current) {
              triggerPlayOnElement(targetEl);
            }
          }
        });
        return;
      }

      // If silent recovery is already in flight, ignore duplicate spurious error events from Attempt 1
      if (isRecoveringRef.current) {
        return;
      }

      const targetEl = videoEl ?? videoRef.current;
      const mediaErrorCode = targetEl?.error?.code ?? null;
      if (targetEl) {
        try {
          targetEl.pause();
        } catch {
          // ignore
        }
      }
      const classifiedReason = classifyMountedVideoPlaybackError({
        videoSrc,
        mediaErrorCode,
        lastServerReason: lastServerReasonRef.current,
      });
      failPlayback(classifiedReason, errorMessage);
    },
    [active, shortcode, videoSrc, errorMessage, videoRef, triggerPlayOnElement, failPlayback]
  );

  const handleManualRetry = useCallback(() => {
    if (!shortcode) return;
    releasePrewarmForReel(shortcode);
    const token = ++sessionTokenRef.current;
    startedAtRef.current = Date.now();
    hasAttemptedRecoveryRef.current = true;
    isRecoveringRef.current = true;
    lastServerReasonRef.current = null;
    setIsResolving(true);
    setIsRecovering(true);
    setVideoError(null);
    setErrorReason(null);
    setVideoReady(false);
    setRetryNonce((n) => n + 1);

    void resolveFreshRecoveryDetailed(shortcode).then((outcome) => {
      if (sessionTokenRef.current !== token) return;
      isRecoveringRef.current = false;
      setIsResolving(false);
      setIsRecovering(false);
      if (!outcome.ok) {
        failPlayback(outcome.reason, errorMessage);
        return;
      }
      setResolvedSrc(outcome.url);
      const targetEl = videoRef.current;
      if (targetEl) {
        try {
          targetEl.src = outcome.url;
          targetEl.load();
        } catch {
          // ignore
        }
        if (autoPlayRef.current) {
          triggerPlayOnElement(targetEl);
        }
      }
    });
  }, [shortcode, errorMessage, videoRef, triggerPlayOnElement, failPlayback]);

  return {
    videoSrc,
    videoReady,
    isResolving,
    isRecovering,
    videoError,
    errorReason,
    retryNonce,
    markVideoReady,
    handleVideoError,
    handleManualRetry,
  };
}
