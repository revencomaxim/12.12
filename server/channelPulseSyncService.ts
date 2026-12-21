/**
 * Fast, parallel Channel Pulse sync service using ScrapeCreators API.
 *
 * Design rules (Sprint CP-SYNC):
 * 1. Per-request HTTP timeout: 30_000ms.
 * 2. Exactly 1 automatic backoff retry ONLY on transient 500/502/503 or network/abort errors.
 *    NEVER retries 401, 402, or 404.
 * 3. Fetches `GET /v1/instagram/profile?handle=...&trim=true`,
 *    `GET /v1/instagram/user/reels?handle=...&require_play_counts=true&trim=true`, and
 *    `GET /v2/instagram/user/posts?handle=...` in PARALLEL via `Promise.allSettled` so partial
 *    upstream hiccups still succeed cleanly.
 * 4. Supports `cache_max_age=6h` on non-forced syncs; omits `cache_max_age` on `forceRefresh`.
 *    (Note: `trim=true` is strictly scoped to Channel Pulse profile/reels endpoints, NEVER `/v1/instagram/post`.)
 * 5. Never blocks on `/v2/instagram/media/transcript`, MP4-to-R2 mirroring, or slow AI calibration.
 * 6. Deduplicates concurrent in-flight syncs for the same handle with `try/finally` cleanup.
 * 7. Distinguishes failure causes cleanly: `PROFILE_PRIVATE_OR_NOT_FOUND` (404),
 *    `SC_KEYS_EXHAUSTED` (402/exhausted pool), and `CHANNEL_SYNC_TIMEOUT` (504/abort).
 */

import {
  mergeChannelPulseMediaSources,
  sanitizeInstagramHandleInput,
  type MergedChannelPulsePost,
} from '../src/utils/channelPulseViewMath.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  ScrapeCreatorsNotConfiguredError,
  getScrapeCreatorsKeyPool,
  hasAnyScrapeCreatorsKey,
} from './scrapeCreatorsPool.ts';

export const CHANNEL_PULSE_SC_TIMEOUT_MS = 30_000;
export const CHANNEL_PULSE_CACHE_MAX_AGE = '6h';
export const CHANNEL_PULSE_RETRY_DELAY_MS = 450;

export type ChannelPulseSyncErrorCode =
  | 'INVALID_HANDLE'
  | 'PROFILE_PRIVATE_OR_NOT_FOUND'
  | 'SC_KEYS_EXHAUSTED'
  | 'CHANNEL_SYNC_TIMEOUT'
  | 'UPSTREAM_ERROR';

export class ChannelPulseSyncError extends Error {
  readonly code: ChannelPulseSyncErrorCode;
  readonly statusCode: number;

  constructor(code: ChannelPulseSyncErrorCode, statusCode: number, message: string) {
    super(message);
    this.name = 'ChannelPulseSyncError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ChannelPulseProfileResult {
  username: string;
  fullName: string;
  profileUrl: string;
  followersCount: number;
  postsCount: number;
  rawProfilePicUrl: string;
  isPrivate: boolean;
  fetchedAt: string;
  recentPosts: MergedChannelPulsePost[];
  partialWarnings: string[];
  sourcesSucceeded: Array<'profile' | 'reels' | 'posts'>;
}

export interface ChannelPulseFetchDeps {
  /** Custom ScrapeCreators fetcher for unit tests; receives relative API path + timeoutMs. */
  fetchScPath?: (path: string, timeoutMs: number) => Promise<Response>;
  /** Override sleep delay during transient retries (use 0 in tests). */
  retryDelayMs?: number;
  /** Disable module-level in-flight deduplication when running isolated tests. */
  disableInFlightLock?: boolean;
}

interface EndpointCallOutcome {
  endpoint: 'profile' | 'reels' | 'posts';
  ok: boolean;
  status: number;
  data: unknown;
  errorCode?: ChannelPulseSyncErrorCode;
  errorMessage?: string;
}

const inFlightChannelSyncs = new Map<string, Promise<ChannelPulseProfileResult>>();

function isTransientRetryableStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503;
}

function isAbortOrNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: string };
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  if (e.code === 'ECONNRESET' || e.code === 'ETIMEDOUT' || e.code === 'EAI_AGAIN') return true;
  const msg = String(e.message || '');
  return /aborted|timed?\s*out|timeout|network|fetch failed|econnreset|socket hang up/i.test(msg);
}

function isExhaustedError(err: unknown): boolean {
  if (err instanceof AllScrapeCreatorsKeysExhaustedError) return true;
  if (!err || typeof err !== 'object') return false;
  const e = err as { statusCode?: number; code?: string; name?: string; message?: string };
  return (
    e.statusCode === 402 ||
    e.code === 'SC_KEYS_EXHAUSTED' ||
    e.name === 'AllScrapeCreatorsKeysExhaustedError' ||
    /keys?\s+exhausted|out of credits|insufficient credits|payment required/i.test(
      String(e.message || '')
    )
  );
}

async function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function defaultFetchScPath(path: string, timeoutMs: number): Promise<Response> {
  const pool = getScrapeCreatorsKeyPool();
  return pool.fetch(path, {
    timeoutMs,
    noRetryOnTimeout: true,
    headers: { Accept: 'application/json' },
  });
}

async function callScEndpointWithOneTransientRetry(
  endpoint: 'profile' | 'reels' | 'posts',
  path: string,
  deps?: ChannelPulseFetchDeps
): Promise<EndpointCallOutcome> {
  const fetchFn = deps?.fetchScPath ?? defaultFetchScPath;
  const retryDelay = deps?.retryDelayMs ?? CHANNEL_PULSE_RETRY_DELAY_MS;
  const maxAttempts = 2; // Initial try + 1 automatic backoff retry on 500/502/503 or network/abort

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const resp = await fetchFn(path, CHANNEL_PULSE_SC_TIMEOUT_MS);
      const status = resp.status;

      if (resp.ok) {
        const json = await resp.json().catch(() => null);
        return { endpoint, ok: true, status, data: json };
      }

      // Never retry 401, 402, or 404
      if (status === 404) {
        return {
          endpoint,
          ok: false,
          status,
          data: null,
          errorCode: 'PROFILE_PRIVATE_OR_NOT_FOUND',
          errorMessage: `Endpoint ${endpoint} returned 404.`,
        };
      }
      if (status === 402) {
        return {
          endpoint,
          ok: false,
          status,
          data: null,
          errorCode: 'SC_KEYS_EXHAUSTED',
          errorMessage: `ScrapeCreators returned HTTP 402 on ${endpoint}.`,
        };
      }
      if (status === 401 || status === 403) {
        return {
          endpoint,
          ok: false,
          status,
          data: null,
          errorCode: 'UPSTREAM_ERROR',
          errorMessage: `ScrapeCreators returned HTTP ${status} on ${endpoint}.`,
        };
      }

      // Retry ONCE on transient 500 / 502 / 503
      if (isTransientRetryableStatus(status) && attempt < maxAttempts) {
        await resp.body?.cancel().catch(() => undefined);
        await sleepMs(retryDelay);
        continue;
      }

      return {
        endpoint,
        ok: false,
        status,
        data: null,
        errorCode: status === 504 ? 'CHANNEL_SYNC_TIMEOUT' : 'UPSTREAM_ERROR',
        errorMessage: `Upstream HTTP ${status} on ${endpoint}.`,
      };
    } catch (err) {
      if (isExhaustedError(err)) {
        return {
          endpoint,
          ok: false,
          status: 402,
          data: null,
          errorCode: 'SC_KEYS_EXHAUSTED',
          errorMessage: 'ScrapeCreators API keys are exhausted.',
        };
      }
      if (err instanceof ScrapeCreatorsNotConfiguredError) {
        return {
          endpoint,
          ok: false,
          status: 503,
          data: null,
          errorCode: 'UPSTREAM_ERROR',
          errorMessage: 'ScrapeCreators is not configured.',
        };
      }
      const isTimeoutOrNet = isAbortOrNetworkError(err);
      if (isTimeoutOrNet && attempt < maxAttempts) {
        await sleepMs(retryDelay);
        continue;
      }
      return {
        endpoint,
        ok: false,
        status: isTimeoutOrNet ? 504 : 502,
        data: null,
        errorCode: isTimeoutOrNet ? 'CHANNEL_SYNC_TIMEOUT' : 'UPSTREAM_ERROR',
        errorMessage: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    endpoint,
    ok: false,
    status: 502,
    data: null,
    errorCode: 'UPSTREAM_ERROR',
    errorMessage: `Failed to fetch ${endpoint}.`,
  };
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function extractProfileUserObject(payload: unknown): Record<string, unknown> | null {
  const root = asObj(payload);
  if (!root) return null;
  const data = asObj(root.data);
  if (data) {
    const user = asObj(data.user);
    if (user) return user;
    if (typeof data.username === 'string') return data;
  }
  const user = asObj(root.user);
  if (user) return user;
  if (typeof root.username === 'string') return root;
  return null;
}

function extractMediaArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const root = asObj(payload);
  if (!root) return [];
  if (Array.isArray(root.items)) return root.items;
  if (Array.isArray(root.reels)) return root.reels;
  if (Array.isArray(root.posts)) return root.posts;
  const data = asObj(root.data);
  if (data) {
    if (Array.isArray(data.items)) return data.items;
    if (Array.isArray(data.reels)) return data.reels;
    if (Array.isArray(data.posts)) return data.posts;
    const edges = (data.edges as unknown[]) || [];
    if (Array.isArray(edges) && edges.length > 0) return edges;
    const user = asObj(data.user);
    if (user) {
      const tlEdges = (asObj(user.edge_owner_to_timeline_media)?.edges as unknown[]) || [];
      if (Array.isArray(tlEdges) && tlEdges.length > 0) return tlEdges;
      const felixEdges = (asObj(user.edge_felix_video_timeline)?.edges as unknown[]) || [];
      if (Array.isArray(felixEdges) && felixEdges.length > 0) return felixEdges;
    }
  }
  const user = asObj(root.user);
  if (user) {
    const tlEdges = (asObj(user.edge_owner_to_timeline_media)?.edges as unknown[]) || [];
    if (Array.isArray(tlEdges) && tlEdges.length > 0) return tlEdges;
  }
  return [];
}

function extractProfileTimelineItems(user: Record<string, unknown> | null): unknown[] {
  if (!user) return [];
  const tl = asObj(user.edge_owner_to_timeline_media);
  const felix = asObj(user.edge_felix_video_timeline);
  const tlEdges = Array.isArray(tl?.edges) ? tl.edges : [];
  const felixEdges = Array.isArray(felix?.edges) ? felix.edges : [];
  const recentMedia = Array.isArray(user.recent_media) ? user.recent_media : [];
  return [...tlEdges, ...felixEdges, ...recentMedia];
}

function extractFollowersCount(user: Record<string, unknown> | null): number {
  if (!user) return 0;
  const candidates = [
    asObj(user.edge_followed_by)?.count,
    user.follower_count,
    user.followers_count,
    user.followersCount,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return 0;
}

function extractPostsCount(user: Record<string, unknown> | null, fallbackLen: number): number {
  if (!user) return fallbackLen;
  const candidates = [
    asObj(user.edge_owner_to_timeline_media)?.count,
    user.media_count,
    user.posts_count,
    user.postsCount,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return fallbackLen;
}

export function buildChannelPulseScPaths(
  handle: string,
  options?: { forceRefresh?: boolean }
): { profilePath: string; reelsPath: string; postsPath: string } {
  const encoded = encodeURIComponent(handle);
  const cacheParam = options?.forceRefresh ? '' : `&cache_max_age=${CHANNEL_PULSE_CACHE_MAX_AGE}`;
  return {
    profilePath: `/v1/instagram/profile?handle=${encoded}&trim=true${cacheParam}`,
    reelsPath: `/v1/instagram/user/reels?handle=${encoded}&require_play_counts=true&trim=true${cacheParam}`,
    postsPath: `/v2/instagram/user/posts?handle=${encoded}${cacheParam}`,
  };
}

/**
 * Fetches Instagram profile + reels (with real play_counts) + posts in PARALLEL via
 * ScrapeCreators with per-handle in-flight deduplication and partial-failure resilience.
 */
export async function fetchChannelPulseFast(
  rawHandle: string,
  options?: { forceRefresh?: boolean; maxItems?: number },
  deps?: ChannelPulseFetchDeps
): Promise<ChannelPulseProfileResult> {
  const sanitized = sanitizeInstagramHandleInput(rawHandle);
  if (!sanitized.ok) {
    throw new ChannelPulseSyncError('INVALID_HANDLE', 400, sanitized.error);
  }
  const handle = sanitized.handle;
  const forceRefresh = Boolean(options?.forceRefresh);
  const lockKey = `${handle}:${forceRefresh ? 'live' : 'cached'}`;

  if (!deps?.disableInFlightLock) {
    const existing = inFlightChannelSyncs.get(lockKey);
    if (existing) return existing;
  }

  const execute = async (): Promise<ChannelPulseProfileResult> => {
    const { profilePath, reelsPath, postsPath } = buildChannelPulseScPaths(handle, {
      forceRefresh,
    });

    const settled = await Promise.allSettled([
      callScEndpointWithOneTransientRetry('profile', profilePath, deps),
      callScEndpointWithOneTransientRetry('reels', reelsPath, deps),
      callScEndpointWithOneTransientRetry('posts', postsPath, deps),
    ]);

    const outcomes: EndpointCallOutcome[] = settled.map((s, idx) => {
      const endpoint = (['profile', 'reels', 'posts'] as const)[idx];
      if (s.status === 'fulfilled') return s.value;
      return {
        endpoint,
        ok: false,
        status: 502,
        data: null,
        errorCode: 'UPSTREAM_ERROR',
        errorMessage: s.reason instanceof Error ? s.reason.message : String(s.reason),
      };
    });

    const profileOut = outcomes[0];
    const reelsOut = outcomes[1];
    const postsOut = outcomes[2];

    const partialWarnings: string[] = [];
    const sourcesSucceeded: Array<'profile' | 'reels' | 'posts'> = [];

    for (const o of outcomes) {
      if (o.ok) {
        sourcesSucceeded.push(o.endpoint);
      } else {
        partialWarnings.push(`${o.endpoint}: ${o.errorMessage || `HTTP ${o.status}`}`);
      }
    }

    const userObj = profileOut.ok ? extractProfileUserObject(profileOut.data) : null;
    const isPrivate = Boolean(userObj?.is_private);
    const profileItems = extractProfileTimelineItems(userObj);
    const reelsItems = reelsOut.ok ? extractMediaArray(reelsOut.data) : [];
    const postsItems = postsOut.ok ? extractMediaArray(postsOut.data) : [];

    const mergedPosts = mergeChannelPulseMediaSources({
      username: typeof userObj?.username === 'string' ? userObj.username : handle,
      profileItems,
      reelsItems,
      postsItems,
      maxItems: options?.maxItems ?? 30,
    });

    // If profile succeeded with is_private=true and 0 public media, return clean private/not-found error
    if (isPrivate && mergedPosts.length === 0) {
      throw new ChannelPulseSyncError(
        'PROFILE_PRIVATE_OR_NOT_FOUND',
        404,
        `@${handle} is a private Instagram account.`
      );
    }

    // If NO endpoint succeeded OR we got 0 profile info and 0 media, classify exact root cause
    if (sourcesSucceeded.length === 0 || (!userObj && mergedPosts.length === 0)) {
      const hasExhausted = outcomes.some((o) => o.errorCode === 'SC_KEYS_EXHAUSTED');
      if (hasExhausted) {
        throw new ChannelPulseSyncError(
          'SC_KEYS_EXHAUSTED',
          503,
          'Public Instagram data quota is temporarily exhausted.'
        );
      }
      const profileNotFound = profileOut.errorCode === 'PROFILE_PRIVATE_OR_NOT_FOUND';
      if (profileNotFound || outcomes.every((o) => o.errorCode === 'PROFILE_PRIVATE_OR_NOT_FOUND')) {
        throw new ChannelPulseSyncError(
          'PROFILE_PRIVATE_OR_NOT_FOUND',
          404,
          `Could not find public Instagram profile "@${handle}".`
        );
      }
      const hasTimeout = outcomes.some((o) => o.errorCode === 'CHANNEL_SYNC_TIMEOUT');
      if (hasTimeout) {
        throw new ChannelPulseSyncError(
          'CHANNEL_SYNC_TIMEOUT',
          504,
          `Instagram sync timed out for "@${handle}".`
        );
      }
      throw new ChannelPulseSyncError(
        'UPSTREAM_ERROR',
        502,
        `Could not reach public Instagram data for "@${handle}".`
      );
    }

    const resolvedUsername =
      typeof userObj?.username === 'string' && userObj.username.trim()
        ? userObj.username.trim()
        : handle;
    const fullName =
      typeof userObj?.full_name === 'string' && userObj.full_name.trim()
        ? userObj.full_name.trim()
        : resolvedUsername;
    const rawProfilePicUrl =
      typeof userObj?.profile_pic_url_hd === 'string' && userObj.profile_pic_url_hd.trim()
        ? userObj.profile_pic_url_hd.trim()
        : typeof userObj?.profile_pic_url === 'string' && userObj.profile_pic_url.trim()
          ? userObj.profile_pic_url.trim()
          : '';
    const followersCount = extractFollowersCount(userObj);
    const postsCount = extractPostsCount(userObj, mergedPosts.length);

    return {
      username: resolvedUsername,
      fullName,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(resolvedUsername)}/`,
      followersCount,
      postsCount,
      rawProfilePicUrl,
      isPrivate,
      fetchedAt: new Date().toISOString(),
      recentPosts: mergedPosts,
      partialWarnings,
      sourcesSucceeded,
    };
  };

  if (deps?.disableInFlightLock) {
    return execute();
  }

  const promise = execute().finally(() => {
    inFlightChannelSyncs.delete(lockKey);
  });
  inFlightChannelSyncs.set(lockKey, promise);
  return promise;
}

export function isChannelPulseScrapeCreatorsAvailable(): boolean {
  return hasAnyScrapeCreatorsKey();
}

export function __getActiveChannelPulseLockCountForTests(): number {
  return inFlightChannelSyncs.size;
}
