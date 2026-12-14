import { releaseMediaElement } from './mediaCleanupUtils.ts';

export const HOVER_PREWARM_DEBOUNCE_MS = 120;
const CLIENT_R2_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLIENT_PROXY_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const CLIENT_CACHE_MAX_ENTRIES = 400;
const PASSIVE_TOP_R2_WARM_LIMIT = 2;

export interface ClientResolvedReelPlayback {
  playableUrl: string;
  isR2: boolean;
  shortcode: string;
  expiresAt: number;
}

export interface PrewarmableReelLike {
  shortcode?: string | null;
  id?: string | null;
  video_r2_url?: string | null;
  r2VideoUrl?: string | null;
  video_cached?: boolean | null;
}

export type ResolvedReelEndpointOutcome =
  | { ok: true; entry: ClientResolvedReelPlayback }
  | { ok: false; reason: string; status: number; message?: string };

const clientResolvedReelMap = new Map<string, ClientResolvedReelPlayback>();
const inFlightResolveRequests = new Map<string, Promise<ResolvedReelEndpointOutcome>>();
const passivelyWarmedShortcodes = new Set<string>();

let singletonPrewarmVideo: HTMLVideoElement | null = null;
let activePrewarmShortcode: string | null = null;
let hoverDebounceTimer: number | null = null;
let pendingHoverShortcode: string | null = null;
let passiveWarmGeneration = 0;
let activePassiveWarmCleanup: (() => void) | null = null;

/**
 * Strictly gates ALL hover pre-warming and passive metadata warming to desktop fine-pointer devices.
 * Mobile / iPhone (< 768px or coarse touch pointers) ALWAYS returns false.
 */
export function isDesktopFinePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return (
      window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
      window.innerWidth >= 768
    );
  } catch {
    return false;
  }
}

export function getSafeHttpsR2Url(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (/(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$|scontent/i.test(host)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function rememberResolvedReelPlayback(
  shortcode: string,
  entry: { playableUrl: string; isR2: boolean },
  nowMs = Date.now()
): ClientResolvedReelPlayback | null {
  const code = String(shortcode || '').trim();
  const playableUrl = String(entry.playableUrl || '').trim();
  if (!code || !playableUrl) return null;

  const ttlMs = entry.isR2 ? CLIENT_R2_CACHE_TTL_MS : CLIENT_PROXY_CACHE_TTL_MS;
  const record: ClientResolvedReelPlayback = {
    shortcode: code,
    playableUrl,
    isR2: Boolean(entry.isR2),
    expiresAt: nowMs + ttlMs,
  };
  clientResolvedReelMap.set(code, record);

  if (clientResolvedReelMap.size > CLIENT_CACHE_MAX_ENTRIES) {
    const oldest = clientResolvedReelMap.keys().next().value;
    if (oldest) clientResolvedReelMap.delete(oldest);
  }
  return record;
}

export function getCachedResolvedReelPlayback(
  shortcode: string | null | undefined,
  nowMs = Date.now()
): ClientResolvedReelPlayback | null {
  const code = String(shortcode || '').trim();
  if (!code) return null;
  const entry = clientResolvedReelMap.get(code);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    clientResolvedReelMap.delete(code);
    return null;
  }
  return entry;
}

export function clearCachedResolvedReelPlayback(shortcode: string | null | undefined): void {
  const code = String(shortcode || '').trim();
  if (!code) return;
  clientResolvedReelMap.delete(code);
}

export function clearClientVideoPrewarmerForTests(): void {
  clientResolvedReelMap.clear();
  inFlightResolveRequests.clear();
  passivelyWarmedShortcodes.clear();
  releasePrewarmedVideoElement();
}

function getOrCreateSingletonPrewarmVideo(): HTMLVideoElement | null {
  if (typeof document === 'undefined') return null;
  if (!singletonPrewarmVideo) {
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    video.style.position = 'fixed';
    video.style.width = '1px';
    video.style.height = '1px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    video.style.left = '-9999px';
    video.style.top = '-9999px';
    document.body.appendChild(video);
    singletonPrewarmVideo = video;
  }
  return singletonPrewarmVideo;
}

function warmUrlInSingletonVideo(shortcode: string, url: string, preloadMode: 'auto' | 'metadata' = 'auto'): void {
  if (!isDesktopFinePointerDevice()) return;
  const video = getOrCreateSingletonPrewarmVideo();
  if (!video) return;
  if (activePrewarmShortcode === shortcode && video.getAttribute('src') === url) {
    if (preloadMode === 'auto' && video.preload !== 'auto') {
      video.preload = 'auto';
    }
    return;
  }
  try {
    video.pause();
    video.preload = preloadMode;
    video.muted = true;
    video.setAttribute('src', url);
    video.load();
    activePrewarmShortcode = shortcode;
  } catch {
    // Non-fatal browser edge case
  }
}

/**
 * Releases the single reusable off-screen pre-warm `<video>` element so the hardware
 * decoder is immediately freed whenever an inline player starts or VideoRadar unmounts.
 */
export function cancelAllPrewarms(): void {
  passiveWarmGeneration += 1;
  if (hoverDebounceTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(hoverDebounceTimer);
    hoverDebounceTimer = null;
  }
  pendingHoverShortcode = null;
  if (activePassiveWarmCleanup) {
    const cleanup = activePassiveWarmCleanup;
    activePassiveWarmCleanup = null;
    cleanup();
  }
}

export function releasePrewarmedVideoElement(): void {
  cancelAllPrewarms();
  activePrewarmShortcode = null;
  if (singletonPrewarmVideo) {
    releaseMediaElement(singletonPrewarmVideo);
    if (singletonPrewarmVideo.parentNode) {
      singletonPrewarmVideo.parentNode.removeChild(singletonPrewarmVideo);
    }
    singletonPrewarmVideo = null;
  }
}

/**
 * Releases any active or pending pre-warm `<video>` connection/decoder for `shortcode`
 * (or globally when omitted) the instant Play is clicked or `VideoDetailsModal` opens.
 * Prevents competing range requests / hardware decoder contention on Click 1.
 */
export function releasePrewarmForReel(shortcode?: string | null): void {
  const code = String(shortcode || '').trim();
  if (code) {
    cancelDesktopHoverPrewarm(code);
  }
  // Always release the single shared off-screen pre-warm `<video>` element before real playback starts
  releasePrewarmedVideoElement();
}

export function getActivePrewarmShortcodeForTests(): string | null {
  return activePrewarmShortcode;
}

/**
 * Fires at most ONE deduplicated `GET /api/reels/:shortcode/resolve` request for a Reel,
 * caching the resolved `{ playableUrl, isR2 }` in client memory and returning explicit
 * server diagnostic `reason` codes on failure so the UI never fails opaquely.
 */
export async function resolveReelPlaybackDetailed(
  shortcode: string,
  options?: { fresh?: boolean; fetchImpl?: typeof fetch }
): Promise<ResolvedReelEndpointOutcome> {
  const code = String(shortcode || '').trim();
  if (!code) {
    return { ok: false, reason: 'BAD_SHORTCODE', status: 400 };
  }

  if (options?.fresh) {
    clearCachedResolvedReelPlayback(code);
  } else {
    const cached = getCachedResolvedReelPlayback(code);
    if (cached) return { ok: true, entry: cached };
  }

  const dedupeKey = `${code}:${options?.fresh ? 'fresh' : 'cached'}`;
  const existing = inFlightResolveRequests.get(dedupeKey);
  if (existing) return existing;

  const fetchFn = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) {
    return { ok: false, reason: 'UPSTREAM_TIMEOUT', status: 502 };
  }

  const qs = options?.fresh ? '?fresh=1' : '';
  const url = `/api/reels/${encodeURIComponent(code)}/resolve${qs}`;

  const runPromise = (async (): Promise<ResolvedReelEndpointOutcome> => {
    try {
      const res = await fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const headerReason = String(res.headers.get('x-stream-reason') || '').trim();
      const data = (await res.json().catch(() => null)) as {
        playableUrl?: unknown;
        isR2?: unknown;
        shortcode?: unknown;
        reason?: unknown;
        error?: unknown;
      } | null;

      if (!res.ok) {
        const bodyReason =
          typeof data?.reason === 'string' && data.reason.trim() ? data.reason.trim() : '';
        const reason =
          bodyReason ||
          headerReason ||
          (res.status === 404
            ? 'DB_REEL_NOT_FOUND'
            : res.status === 422
              ? 'NOT_A_VIDEO_POST'
              : res.status === 503
                ? 'SC_KEYS_EXHAUSTED'
                : res.status >= 500
                  ? 'UPSTREAM_TIMEOUT'
                  : 'SC_NO_VIDEO_URL');
        return {
          ok: false,
          reason,
          status: res.status,
          message: typeof data?.error === 'string' ? data.error : undefined,
        };
      }

      if (!data || typeof data.playableUrl !== 'string' || !data.playableUrl.trim()) {
        return {
          ok: false,
          reason: headerReason || 'SC_NO_VIDEO_URL',
          status: 410,
        };
      }

      const isR2 = data.isR2 === true;
      const safePlayable = isR2
        ? getSafeHttpsR2Url(data.playableUrl)
        : data.playableUrl.startsWith('/api/reels/')
          ? data.playableUrl.trim()
          : null;
      if (!safePlayable) {
        return {
          ok: false,
          reason: isR2 ? 'R2_OBJECT_MISSING' : 'SC_NO_VIDEO_URL',
          status: 410,
        };
      }

      const canonicalShortcode =
        typeof data.shortcode === 'string' && data.shortcode.trim() ? data.shortcode.trim() : code;
      const stored = rememberResolvedReelPlayback(canonicalShortcode, {
        playableUrl: safePlayable,
        isR2,
      });
      if (canonicalShortcode !== code) {
        rememberResolvedReelPlayback(code, { playableUrl: safePlayable, isR2 });
      }
      if (!stored) {
        return { ok: false, reason: 'SC_NO_VIDEO_URL', status: 410 };
      }
      return { ok: true, entry: stored };
    } catch {
      return { ok: false, reason: 'UPSTREAM_TIMEOUT', status: 502 };
    }
  })();

  inFlightResolveRequests.set(dedupeKey, runPromise);
  const cleanup = () => {
    if (inFlightResolveRequests.get(dedupeKey) === runPromise) {
      inFlightResolveRequests.delete(dedupeKey);
    }
  };
  runPromise.then(cleanup, cleanup);

  return runPromise;
}

/**
 * Fires at most ONE deduplicated `GET /api/reels/:shortcode/resolve` request for a Reel,
 * caching the resolved `{ playableUrl, isR2 }` in client memory.
 */
export async function resolveReelPlaybackEndpoint(
  shortcode: string,
  options?: { fresh?: boolean; fetchImpl?: typeof fetch }
): Promise<ClientResolvedReelPlayback | null> {
  const outcome = await resolveReelPlaybackDetailed(shortcode, options);
  return outcome.ok ? outcome.entry : null;
}

/**
 * Debounced (120ms) desktop hover pre-warmer:
 * - Strictly fine-pointer desktop only (`(hover: hover) and (pointer: fine)` and width >= 768px).
 * - If direct R2 URL exists -> warms the single reusable muted `<video preload="auto">`.
 * - If non-R2 -> fires ONE deduped `GET /api/reels/:shortcode/resolve`, caches the result,
 *   and if R2 is returned, warms the singleton `<video>` immediately!
 */
export function scheduleDesktopHoverPrewarm(reel: PrewarmableReelLike | null | undefined): void {
  if (!reel || !isDesktopFinePointerDevice()) return;
  const code = String(reel.shortcode || reel.id || '').trim();
  if (!code) return;

  if (hoverDebounceTimer !== null) {
    window.clearTimeout(hoverDebounceTimer);
    hoverDebounceTimer = null;
  }
  pendingHoverShortcode = code;

  hoverDebounceTimer = window.setTimeout(() => {
    hoverDebounceTimer = null;
    if (pendingHoverShortcode !== code) return;

    const directR2 =
      reel.video_cached !== false
        ? getSafeHttpsR2Url(reel.video_r2_url ?? reel.r2VideoUrl)
        : null;
    if (directR2) {
      rememberResolvedReelPlayback(code, { playableUrl: directR2, isR2: true });
      warmUrlInSingletonVideo(code, directR2, 'auto');
      return;
    }

    const cached = getCachedResolvedReelPlayback(code);
    if (cached?.isR2) {
      warmUrlInSingletonVideo(code, cached.playableUrl, 'auto');
      return;
    }

    void resolveReelPlaybackEndpoint(code).then((resolved) => {
      if (!resolved) return;
      if (pendingHoverShortcode !== code) return;
      if (resolved.isR2) {
        warmUrlInSingletonVideo(code, resolved.playableUrl, 'auto');
      }
    });
  }, HOVER_PREWARM_DEBOUNCE_MS);
}

export function cancelDesktopHoverPrewarm(shortcode: string | null | undefined): void {
  const code = String(shortcode || '').trim();
  if (!code) return;
  if (pendingHoverShortcode === code) {
    pendingHoverShortcode = null;
    if (hoverDebounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(hoverDebounceTimer);
      hoverDebounceTimer = null;
    }
  }
}

/**
 * Passively warms metadata (`preload="metadata"`) for at most the top 2 visible R2-backed
 * VideoRadar cards on initial desktop load. Each temporary metadata element is released
 * immediately after `loadedmetadata` (or 2.5s timeout) so zero extra decoders stay open.
 */
export function warmTopVisibleR2Reels(reels: readonly PrewarmableReelLike[]): string[] {
  if (!isDesktopFinePointerDevice() || typeof document === 'undefined') return [];

  const targets: Array<{ shortcode: string; url: string }> = [];
  for (const reel of reels) {
    if (targets.length >= PASSIVE_TOP_R2_WARM_LIMIT) break;
    const code = String(reel.shortcode || reel.id || '').trim();
    if (!code || passivelyWarmedShortcodes.has(code)) continue;
    const r2Url =
      reel.video_cached !== false
        ? getSafeHttpsR2Url(reel.video_r2_url ?? reel.r2VideoUrl)
        : null;
    if (!r2Url) continue;
    passivelyWarmedShortcodes.add(code);
    rememberResolvedReelPlayback(code, { playableUrl: r2Url, isR2: true });
    targets.push({ shortcode: code, url: r2Url });
  }

  if (targets.length === 0) return [];

  // Cancel any prior passive metadata preload batch before starting a new one
  passiveWarmGeneration += 1;
  const myGeneration = passiveWarmGeneration;
  if (activePassiveWarmCleanup) {
    const prevCleanup = activePassiveWarmCleanup;
    activePassiveWarmCleanup = null;
    prevCleanup();
  }

  void (async () => {
    for (const target of targets) {
      if (passiveWarmGeneration !== myGeneration) break;
      await new Promise<void>((resolve) => {
        const tempVideo = document.createElement('video');
        tempVideo.muted = true;
        tempVideo.defaultMuted = true;
        tempVideo.playsInline = true;
        tempVideo.preload = 'metadata';

        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          window.clearTimeout(timer);
          if (activePassiveWarmCleanup === done) {
            activePassiveWarmCleanup = null;
          }
          tempVideo.onloadedmetadata = null;
          tempVideo.onerror = null;
          releaseMediaElement(tempVideo);
          resolve();
        };
        activePassiveWarmCleanup = done;
        const timer = window.setTimeout(done, 2_500);
        tempVideo.onloadedmetadata = done;
        tempVideo.onerror = done;
        tempVideo.setAttribute('src', target.url);
        try {
          tempVideo.load();
        } catch {
          done();
        }
      });
    }
  })();

  return targets.map((t) => t.shortcode);
}
