/**
 * Fast, parallel Channel Pulse sync service using ScrapeCreators API.
 *
 * Design rules (Sprint CP-SYNC):
 * 1. Per-request HTTP timeout: 30_000ms.
 * 2. Exactly 1 automatic backoff retry ONLY on transient HTTP 500/502/503.
 *    NEVER retries 401, 402, 404, or timeouts/aborts (prevents 60s stalls & wasted credits).
 * 3. Fetches `GET /v1/instagram/profile?handle=...&trim=true`,
 *    `GET /v1/instagram/user/reels?handle=...&require_play_counts=true&trim=true`, and
 *    `GET /v2/instagram/user/posts?handle=...&trim=true` in PARALLEL via `Promise.allSettled`
 *    so partial upstream hiccups still succeed cleanly.
 * 4. Checks our 6h Supabase/memory snapshot cache FIRST on non-forced syncs (0 ScrapeCreators calls),
 *    and sends `cache_max_age=1d` to ScrapeCreators on cache-eligible live fetches; omits
 *    `cache_max_age` ONLY on explicit `forceRefresh`. Never sends `download_media=true`.
 *    (Note: `trim=true` is strictly scoped to Channel Pulse profile/reels/posts endpoints, NEVER `/v1/instagram/post`.)
 * 5. Never blocks on `/v2/instagram/media/transcript`, MP4-to-R2 mirroring, or slow AI calibration.
 * 6. Deduplicates concurrent in-flight syncs for the same handle with 60s TTL & `try/finally` cleanup.
 * 7. Distinguishes failure causes cleanly: `PROFILE_PRIVATE_OR_NOT_FOUND` (404),
 *    `ALL_IG_PROVIDERS_EXHAUSTED` / `SC_KEYS_EXHAUSTED` (402/exhausted pool), and `CHANNEL_SYNC_TIMEOUT` (504/abort).
 */

import { isStudioSyncBackendConfigured } from '../src/db/index.ts';
import { getStudioRecordPayload, upsertStudioRecord } from '../src/db/studioSyncRepo.ts';
import { invalidateBrainCache } from './creatorBrain.ts';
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
import {
  AllIgProvidersExhaustedError,
  IgProviderError,
  createSupabaseCreatorPkHooks,
  getInstagramProviderRouter,
  hasAnyIgProviderKey,
  hasNonScIgProviderConfigured,
  isNumericPkString,
  normalizedProfileToLegacyPayload,
  normalizedReelToLegacyRawItem,
  seedHeraScrapeUserIdCache,
  toCleanIdString,
  type IgProviderCallOptions,
} from './services/igProviders/index.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildCanonicalReelPermalink,
  computeMedianViews,
  computeOutlierScore,
  DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS,
  getSupabaseAdminClient,
  rememberEphemeralMediaUrls,
  safeMergeUpsertCreators,
  safeMergeUpsertReels,
} from '../src/services/reelsDatabaseService.ts';
import {
  enqueueRadarThumbnailsForR2Mirror,
  RADAR_THUMB_MIRROR_CONCURRENCY,
} from '../src/services/radar/thumbnailMirrorService.ts';

export const CHANNEL_PULSE_SC_TIMEOUT_MS = 30_000;
export const CHANNEL_PULSE_CACHE_MAX_AGE = '1d';
export const CHANNEL_PULSE_LOCAL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const CHANNEL_PULSE_LOCK_TTL_MS = 60_000;
export const CHANNEL_PULSE_RETRY_DELAY_MS = 450;
const CHANNEL_PULSE_CACHE_COLLECTION = 'instagram_pulse_cache';
const MAX_CHANNEL_PULSE_CACHE_ENTRIES = 200;

export type ChannelPulseSyncErrorCode =
  | 'INVALID_HANDLE'
  | 'PROFILE_PRIVATE_OR_NOT_FOUND'
  | 'ALL_IG_PROVIDERS_EXHAUSTED'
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
  cacheHit?: boolean;
}

export interface ChannelPulseFetchDeps {
  /** Custom ScrapeCreators fetcher for unit tests; receives relative API path + timeoutMs. */
  fetchScPath?: (path: string, timeoutMs: number) => Promise<Response>;
  /** Override sleep delay during transient retries (use 0 in tests). */
  retryDelayMs?: number;
  /** Disable module-level in-flight deduplication when running isolated tests. */
  disableInFlightLock?: boolean;
  /** Optional clock override for TTL tests. */
  nowMs?: () => number;
  /** Optional bucket UID for 6h Supabase/memory cache lookup on non-forced syncs. */
  cacheBucketUid?: string;
  /** Override cache reader/writer for isolated unit tests. */
  readCache?: (bucketUid: string, handle: string) => Promise<ChannelPulseProfileResult | null>;
  writeCache?: (bucketUid: string, handle: string, result: ChannelPulseProfileResult) => Promise<void>;
  /** Optional env & fetch overrides for provider router tests. */
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Optional Supabase override for deterministic Vault persistence tests (pass null to skip). */
  supabase?: SupabaseClient | null;
  /** Skip Vault persistence or R2 thumbnail mirroring in isolated tests. */
  skipVaultPersist?: boolean;
  skipR2Mirror?: boolean;
  /** Await Vault persistence inline (useful in deterministic unit tests). */
  awaitVaultPersist?: boolean;
}

interface EndpointCallOutcome {
  endpoint: 'profile' | 'reels' | 'posts';
  ok: boolean;
  status: number;
  data: unknown;
  errorCode?: ChannelPulseSyncErrorCode;
  errorMessage?: string;
}

interface InFlightChannelSyncEntry {
  promise: Promise<ChannelPulseProfileResult>;
  startedAt: number;
}

const inFlightChannelSyncs = new Map<string, InFlightChannelSyncEntry>();
const channelPulseCacheMemory = new Map<string, { result: ChannelPulseProfileResult; cachedAtMs: number }>();

function makeCacheKey(bucketUid: string, handle: string): string {
  return `${bucketUid || 'default'}::${handle.toLowerCase()}`;
}

function setChannelPulseMemoryCache(key: string, result: ChannelPulseProfileResult, cachedAtMs: number): void {
  if (channelPulseCacheMemory.has(key)) {
    channelPulseCacheMemory.delete(key);
  }
  channelPulseCacheMemory.set(key, { result, cachedAtMs });
  while (channelPulseCacheMemory.size > MAX_CHANNEL_PULSE_CACHE_ENTRIES) {
    const oldest = channelPulseCacheMemory.keys().next().value;
    if (oldest === undefined) break;
    channelPulseCacheMemory.delete(oldest);
  }
}

export async function readCachedChannelPulseSnapshot(
  bucketUid: string,
  rawHandle: string,
  nowMs = Date.now(),
  ttlMs = CHANNEL_PULSE_LOCAL_CACHE_TTL_MS
): Promise<ChannelPulseProfileResult | null> {
  const sanitized = sanitizeInstagramHandleInput(rawHandle);
  if (!sanitized.ok) return null;
  const handle = sanitized.handle;
  const key = makeCacheKey(bucketUid, handle);

  const inMem = channelPulseCacheMemory.get(key);
  if (inMem && nowMs - inMem.cachedAtMs < ttlMs && inMem.result.recentPosts.length > 0) {
    return { ...inMem.result, cacheHit: true };
  }

  if (
    bucketUid &&
    bucketUid !== '__public_ig_metrics__' &&
    isStudioSyncBackendConfigured()
  ) {
    try {
      const stored = (await getStudioRecordPayload(
        bucketUid,
        CHANNEL_PULSE_CACHE_COLLECTION,
        handle
      )) as (ChannelPulseProfileResult & { cachedAtMs?: number }) | null;
      const fetchedAtMs = stored?.cachedAtMs || (stored?.fetchedAt ? Date.parse(stored.fetchedAt) : 0);
      if (
        stored &&
        Array.isArray(stored.recentPosts) &&
        stored.recentPosts.length > 0 &&
        Number.isFinite(fetchedAtMs) &&
        fetchedAtMs > 0 &&
        nowMs - fetchedAtMs < ttlMs
      ) {
        const cleanResult: ChannelPulseProfileResult = {
          username: stored.username,
          fullName: stored.fullName,
          profileUrl: stored.profileUrl,
          followersCount: stored.followersCount,
          postsCount: stored.postsCount,
          rawProfilePicUrl: stored.rawProfilePicUrl || '',
          isPrivate: Boolean(stored.isPrivate),
          fetchedAt: stored.fetchedAt,
          recentPosts: stored.recentPosts,
          partialWarnings: Array.isArray(stored.partialWarnings) ? stored.partialWarnings : [],
          sourcesSucceeded: Array.isArray(stored.sourcesSucceeded) ? stored.sourcesSucceeded : [],
          cacheHit: true,
        };
        setChannelPulseMemoryCache(key, cleanResult, fetchedAtMs);
        return cleanResult;
      }
    } catch {
      // Non-fatal: fall through to live ScrapeCreators sync
    }
  }

  return null;
}

export async function writeCachedChannelPulseSnapshot(
  bucketUid: string,
  rawHandle: string,
  result: ChannelPulseProfileResult,
  nowMs = Date.now()
): Promise<void> {
  const sanitized = sanitizeInstagramHandleInput(rawHandle);
  if (!sanitized.ok || !result || result.recentPosts.length === 0) return;
  const handle = sanitized.handle;
  const key = makeCacheKey(bucketUid, handle);
  const storedPayload: ChannelPulseProfileResult & { cachedAtMs: number; updatedAt: string } = {
    ...result,
    cacheHit: false,
    cachedAtMs: nowMs,
    updatedAt: new Date(nowMs).toISOString(),
  };
  setChannelPulseMemoryCache(key, { ...result, cacheHit: false }, nowMs);

  if (
    bucketUid &&
    bucketUid !== '__public_ig_metrics__' &&
    isStudioSyncBackendConfigured()
  ) {
    try {
      await upsertStudioRecord(
        bucketUid,
        CHANNEL_PULSE_CACHE_COLLECTION,
        handle,
        storedPayload as unknown as Record<string, unknown>
      );
    } catch {
      // Non-fatal: in-memory cache remains warm
    }
  }
}

export function __clearChannelPulseCacheForTests(): void {
  channelPulseCacheMemory.clear();
}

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
      // NEVER retry timeouts/aborts (prevents 60s stalls and double ScrapeCreators credit burn)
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
    postsPath: `/v2/instagram/user/posts?handle=${encoded}&trim=true${cacheParam}`,
  };
}

function extractCreatorPkFromLegacyObj(userObj: Record<string, unknown> | null): string | null {
  if (!userObj) return null;
  const raw = toCleanIdString(userObj.pk ?? userObj.id ?? userObj.user_id);
  return isNumericPkString(raw) ? raw : null;
}

/**
 * Path 2 Vault Persistence: persists public Channel Pulse synced creator profile + public
 * video/reel posts into Supabase `global_creators` and `global_reels` using non-destructive
 * merge upserts and thumbnail-only R2 mirroring (zero bulk MP4 uploads).
 */
export async function persistChannelPulseToVault(params: {
  result: ChannelPulseProfileResult;
  numericCreatorPk?: string | null;
  supabase?: SupabaseClient | null;
  env?: Record<string, string | undefined>;
  skipR2Mirror?: boolean;
  nowIso?: string;
}): Promise<{ creatorSaved: boolean; reelsSavedCount: number }> {
  const { result } = params;
  if (!result || result.isPrivate) {
    return { creatorSaved: false, reelsSavedCount: 0 };
  }
  const supabase =
    params.supabase !== undefined
      ? params.supabase
      : getSupabaseAdminClient(params.env ?? process.env);
  if (!supabase) {
    return { creatorSaved: false, reelsSavedCount: 0 };
  }

  const sanitized = sanitizeInstagramHandleInput(result.username);
  const handle = sanitized.ok ? sanitized.handle : result.username.replace(/^@+/, '').toLowerCase().trim();
  if (!handle) {
    return { creatorSaved: false, reelsSavedCount: 0 };
  }

  const nowIso = params.nowIso || result.fetchedAt || new Date().toISOString();
  const publicVideoPosts = result.recentPosts.filter(
    (p) => Boolean(p.shortcode) && (p.isVideo || (typeof p.viewCount === 'number' && p.viewCount > 0))
  );

  const medianViews = computeMedianViews(
    publicVideoPosts.map((p) => (typeof p.viewCount === 'number' && p.viewCount > 0 ? p.viewCount : null))
  );
  const cleanPk =
    typeof params.numericCreatorPk === 'string' && isNumericPkString(params.numericCreatorPk.trim())
      ? params.numericCreatorPk.trim()
      : null;
  if (cleanPk) {
    seedHeraScrapeUserIdCache(handle, cleanPk);
  }

  await safeMergeUpsertCreators(
    supabase,
    [
      {
        handle,
        display_name: result.fullName || handle,
        full_name: result.fullName || handle,
        followers_count: Math.max(0, Math.round(result.followersCount || 0)),
        median_views: medianViews,
        ...(cleanPk ? { creator_pk: cleanPk, niche_tags: [`ig_pk:${cleanPk}`] } : {}),
        last_synced_at: nowIso,
        updated_at: nowIso,
      },
    ],
    { nowIso }
  );

  if (publicVideoPosts.length === 0) {
    return { creatorSaved: true, reelsSavedCount: 0 };
  }

  const incomingReels = publicVideoPosts.map((p) => {
    const postedAt =
      typeof p.takenAt === 'number' && Number.isFinite(p.takenAt) && p.takenAt > 0
        ? new Date(p.takenAt * 1000).toISOString()
        : null;
    if (p.rawThumbnailUrl || p.rawVideoUrl) {
      rememberEphemeralMediaUrls(p.shortcode, {
        thumbUrl: p.rawThumbnailUrl || null,
        videoUrl: p.rawVideoUrl || null,
      });
    }
    return {
      shortcode: p.shortcode,
      permalink: buildCanonicalReelPermalink(p.shortcode),
      creator_handle: handle,
      title: p.title,
      caption: p.caption || null,
      views: p.viewCount,
      likes: Math.max(0, Math.round(p.likeCount || 0)),
      comments: Math.max(0, Math.round(p.commentCount || 0)),
      outlier_score: computeOutlierScore(
        p.viewCount,
        medianViews > 0 ? medianViews : DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS
      ),
      outlier_basis: (medianViews > 0 ? 'creator' : 'niche') as 'creator' | 'niche',
      source_type: 'channel_sync' as const,
      posted_at: postedAt,
      last_stats_refresh_at: nowIso,
      updated_at: nowIso,
    };
  });

  const savedReels = await safeMergeUpsertReels(supabase, incomingReels, { nowIso });

  if (!params.skipR2Mirror && savedReels.length > 0) {
    const rawThumbByCode = new Map(
      publicVideoPosts.map((p) => [p.shortcode, p.rawThumbnailUrl] as const)
    );
    enqueueRadarThumbnailsForR2Mirror(
      savedReels.map((r) => ({
        shortcode: r.shortcode,
        thumb_r2_url: r.thumb_r2_url,
        thumb_source_url: rawThumbByCode.get(r.shortcode) || null,
      })),
      {
        supabase,
        concurrency: RADAR_THUMB_MIRROR_CONCURRENCY,
      }
    );
  }

  return { creatorSaved: true, reelsSavedCount: savedReels.length };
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
  const nowMsFn = deps?.nowMs ?? Date.now;
  const lockKey = `${handle}:${forceRefresh ? 'live' : 'cached'}`;

  // 0-credit local Supabase/memory cache check on standard (non-forced) syncs
  if (!forceRefresh && (deps?.cacheBucketUid || deps?.readCache)) {
    const reader = deps?.readCache ?? ((b, h) => readCachedChannelPulseSnapshot(b, h, nowMsFn()));
    const cached = await reader(deps?.cacheBucketUid || '', handle);
    if (cached && cached.recentPosts.length > 0) {
      return { ...cached, cacheHit: true };
    }
  }

  if (!deps?.disableInFlightLock) {
    const existing = inFlightChannelSyncs.get(lockKey);
    if (existing && nowMsFn() - existing.startedAt < CHANNEL_PULSE_LOCK_TTL_MS) {
      return existing.promise;
    }
    if (existing) {
      inFlightChannelSyncs.delete(lockKey);
    }
  }

  const mapRouterErrorToOutcome = (
    endpoint: 'profile' | 'reels' | 'posts',
    err: unknown
  ): EndpointCallOutcome => {
    if (err instanceof AllIgProvidersExhaustedError) {
      return {
        endpoint,
        ok: false,
        status: 402,
        data: null,
        errorCode: 'ALL_IG_PROVIDERS_EXHAUSTED',
        errorMessage: err.message,
      };
    }
    if (err instanceof IgProviderError) {
      if (err.code === 'NOT_FOUND_OR_PRIVATE') {
        return {
          endpoint,
          ok: false,
          status: 404,
          data: null,
          errorCode: 'PROFILE_PRIVATE_OR_NOT_FOUND',
          errorMessage: err.message,
        };
      }
      if (err.code === 'CREDIT_EXHAUSTED') {
        return {
          endpoint,
          ok: false,
          status: 402,
          data: null,
          errorCode: 'ALL_IG_PROVIDERS_EXHAUSTED',
          errorMessage: err.message,
        };
      }
      const isTimeout = err.statusCode === 504 || isAbortOrNetworkError(err);
      return {
        endpoint,
        ok: false,
        status: err.statusCode || 502,
        data: null,
        errorCode: isTimeout ? 'CHANNEL_SYNC_TIMEOUT' : 'UPSTREAM_ERROR',
        errorMessage: err.message,
      };
    }
    const isTimeoutOrNet = isAbortOrNetworkError(err);
    return {
      endpoint,
      ok: false,
      status: isTimeoutOrNet ? 504 : 502,
      data: null,
      errorCode: isTimeoutOrNet ? 'CHANNEL_SYNC_TIMEOUT' : 'UPSTREAM_ERROR',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  };

  const execute = async (): Promise<ChannelPulseProfileResult> => {
    let profileOut: EndpointCallOutcome;
    let reelsOut: EndpointCallOutcome;
    let postsOut: EndpointCallOutcome;
    let usedUnifiedRouter = false;
    let resolvedCreatorPk: string | null = null;

    let didCallPosts = false;

    if (!deps?.fetchScPath && hasNonScIgProviderConfigured(deps?.env)) {
      usedUnifiedRouter = true;
      const router = getInstagramProviderRouter();
      let pkHooks: Pick<IgProviderCallOptions, 'lookupCreatorUserId' | 'persistCreatorUserId'> = {};
      try {
        const supabase = getSupabaseAdminClient(deps?.env);
        pkHooks = createSupabaseCreatorPkHooks(supabase);
      } catch {
        // Non-fatal: in-memory LRU cache still works
      }
      const callOpts: IgProviderCallOptions = {
        timeoutMs: CHANNEL_PULSE_SC_TIMEOUT_MS,
        env: deps?.env,
        fetchImpl: deps?.fetchImpl,
        ...pkHooks,
      };

      const [profileSettled, reelsSettled] = await Promise.allSettled([
        router.getProfile(handle, callOpts),
        router.getUserReels(handle, null, callOpts),
      ]);

      if (profileSettled.status === 'fulfilled') {
        const p = profileSettled.value;
        if (p.username && isNumericPkString(p.userId)) {
          seedHeraScrapeUserIdCache(p.username, p.userId);
          resolvedCreatorPk = p.userId;
        }
        profileOut = {
          endpoint: 'profile',
          ok: true,
          status: 200,
          data: normalizedProfileToLegacyPayload(p),
        };
      } else {
        profileOut = mapRouterErrorToOutcome('profile', profileSettled.reason);
      }

      let reelsPageItems: ReturnType<typeof normalizedReelToLegacyRawItem>[] = [];
      let reelsSucceeded = reelsSettled.status === 'fulfilled';
      if (reelsSettled.status === 'fulfilled') {
        const page = reelsSettled.value;
        reelsPageItems = page.items.map(normalizedReelToLegacyRawItem);
        reelsOut = {
          endpoint: 'reels',
          ok: true,
          status: 200,
          data: {
            items: reelsPageItems,
            next_cursor: page.nextCursor,
            has_more: page.hasMore,
          },
        };
      } else {
        reelsOut = mapRouterErrorToOutcome('reels', reelsSettled.reason);
      }

      const isPrivateProfile =
        profileSettled.status === 'fulfilled' && Boolean(profileSettled.value.isPrivate);

      // If parallel getUserReels failed before getProfile resolved the numeric creator pk,
      // retry once with the resolved pk so real play_count reels are not lost on cold failover.
      if (
        !reelsSucceeded &&
        !isPrivateProfile &&
        resolvedCreatorPk &&
        reelsOut.errorCode !== 'PROFILE_PRIVATE_OR_NOT_FOUND' &&
        reelsOut.errorCode !== 'ALL_IG_PROVIDERS_EXHAUSTED'
      ) {
        try {
          const retryPage = await router.getUserReels(resolvedCreatorPk, null, callOpts);
          reelsSucceeded = true;
          reelsPageItems = retryPage.items.map(normalizedReelToLegacyRawItem);
          reelsOut = {
            endpoint: 'reels',
            ok: true,
            status: 200,
            data: {
              items: reelsPageItems,
              next_cursor: retryPage.nextCursor,
              has_more: retryPage.hasMore,
            },
          };
        } catch (retryErr) {
          reelsOut = mapRouterErrorToOutcome('reels', retryErr);
        }
      }

      const canTryPosts =
        !isPrivateProfile &&
        (profileSettled.status === 'fulfilled' || reelsSucceeded);
      const needsPostsForCaptions =
        !reelsSucceeded ||
        reelsPageItems.length === 0 ||
        reelsPageItems.some((item) => !String(item.caption || '').trim());

      if (canTryPosts && needsPostsForCaptions && typeof router.getUserPosts === 'function') {
        didCallPosts = true;
        try {
          const postsPage = await router.getUserPosts(
            resolvedCreatorPk || handle,
            null,
            callOpts
          );
          postsOut = {
            endpoint: 'posts',
            ok: true,
            status: 200,
            data: {
              items: postsPage.items.map(normalizedReelToLegacyRawItem),
              next_cursor: postsPage.nextCursor,
              has_more: postsPage.hasMore,
            },
          };
        } catch (postsErr) {
          postsOut = mapRouterErrorToOutcome('posts', postsErr);
        }
      } else {
        postsOut = {
          endpoint: 'posts',
          ok: false,
          status: 204,
          data: null,
        };
      }
    } else {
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

      profileOut = outcomes[0];
      reelsOut = outcomes[1];
      postsOut = outcomes[2];
    }

    const activeOutcomes =
      usedUnifiedRouter && !didCallPosts
        ? [profileOut, reelsOut]
        : [profileOut, reelsOut, postsOut];
    const partialWarnings: string[] = [];
    const sourcesSucceeded: Array<'profile' | 'reels' | 'posts'> = [];

    for (const o of activeOutcomes) {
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
      const hasExhausted = activeOutcomes.some(
        (o) => o.errorCode === 'ALL_IG_PROVIDERS_EXHAUSTED' || o.errorCode === 'SC_KEYS_EXHAUSTED'
      );
      if (hasExhausted) {
        throw new ChannelPulseSyncError(
          usedUnifiedRouter ? 'ALL_IG_PROVIDERS_EXHAUSTED' : 'SC_KEYS_EXHAUSTED',
          503,
          'Public Instagram data quota is temporarily exhausted.'
        );
      }
      const profileNotFound = profileOut.errorCode === 'PROFILE_PRIVATE_OR_NOT_FOUND';
      if (
        profileNotFound ||
        activeOutcomes.every((o) => o.errorCode === 'PROFILE_PRIVATE_OR_NOT_FOUND')
      ) {
        throw new ChannelPulseSyncError(
          'PROFILE_PRIVATE_OR_NOT_FOUND',
          404,
          `Could not find public Instagram profile "@${handle}".`
        );
      }
      const hasTimeout = activeOutcomes.some((o) => o.errorCode === 'CHANNEL_SYNC_TIMEOUT');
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

    const result: ChannelPulseProfileResult = {
      username: resolvedUsername,
      fullName,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(resolvedUsername)}/`,
      followersCount,
      postsCount,
      rawProfilePicUrl,
      isPrivate,
      fetchedAt: new Date(nowMsFn()).toISOString(),
      recentPosts: mergedPosts,
      partialWarnings,
      sourcesSucceeded,
      cacheHit: false,
    };

    if ((deps?.cacheBucketUid || deps?.writeCache) && mergedPosts.length > 0) {
      const writer =
        deps?.writeCache ?? ((b, h, r) => writeCachedChannelPulseSnapshot(b, h, r, nowMsFn()));
      await writer(deps?.cacheBucketUid || '', handle, result).catch(() => undefined);
      if (deps?.cacheBucketUid && deps.cacheBucketUid !== '__public_ig_metrics__') {
        invalidateBrainCache(deps.cacheBucketUid);
      }
    }

    if (!result.isPrivate && !deps?.skipVaultPersist) {
      const pkFromUser = resolvedCreatorPk || extractCreatorPkFromLegacyObj(userObj);
      const vaultTask = persistChannelPulseToVault({
        result,
        numericCreatorPk: pkFromUser,
        supabase: deps?.supabase,
        env: deps?.env,
        skipR2Mirror: deps?.skipR2Mirror,
        nowIso: result.fetchedAt,
      }).catch(() => undefined);
      if (deps?.awaitVaultPersist) {
        await vaultTask;
      } else {
        void vaultTask;
      }
    }

    return result;
  };

  if (deps?.disableInFlightLock) {
    return execute();
  }

  const entry: InFlightChannelSyncEntry = {
    promise: null as unknown as Promise<ChannelPulseProfileResult>,
    startedAt: nowMsFn(),
  };
  const promise = execute().finally(() => {
    if (inFlightChannelSyncs.get(lockKey) === entry) {
      inFlightChannelSyncs.delete(lockKey);
    }
  });
  entry.promise = promise;
  inFlightChannelSyncs.set(lockKey, entry);
  return promise;
}

export function isChannelPulseScrapeCreatorsAvailable(): boolean {
  return hasAnyIgProviderKey() || hasAnyScrapeCreatorsKey();
}

export function __getActiveChannelPulseLockCountForTests(): number {
  return inFlightChannelSyncs.size;
}
