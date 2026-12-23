import { ThinkingLevel, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRoutedGenAIClient } from './aiRouter.ts';
import {
  getR2Config,
  isAllowedMediaSourceHost,
  mirrorImagesInBatches,
  mirrorImageToR2,
} from './r2Media.ts';
import { safeFetchPublicUrl } from '../utils/ssrfGuard.ts';
import {
  buildCanonicalReelPermalink,
  callScrapeCreatorsJson,
  getScrapeCreatorsTelemetrySnapshot,
  mergeUpsertGlobalReels,
  parseScrapeCreatorsPostPayload,
  parseScrapeCreatorsUserReelsPayload,
  recordScrapeCreatorsCacheHit,
  rememberEphemeralMediaUrls,
  requireSupabase,
  sanitizePostgrestKeyword,
  type GlobalReelRow,
  type ParsedScrapeCreatorsReel,
  type ReelsServiceDependencies,
} from './reelsDatabaseService.ts';
import {
  extractAudioFromRawReel,
  extractRawItemsFromScrapeCreatorsPayload,
  getAudioTrackSource,
  isCatalogAudioId,
  mapItunesSongToAudioTrack,
  normalizeAndDedupeSounds,
  normalizeAudioSortMode,
  parseInstagramAudioOrReelInput,
  sanitizeAudioId,
  sortAudioTracks,
  type AudioLibrarySortMode,
  type GlobalAudioTrackRow,
  type ItunesSearchSongItem,
} from '../utils/audioLibraryUtils.ts';
import {
  buildCreatorDnaSignature,
  buildDeterministicDnaMusicQueries,
  extractCreatorDnaFromProfile,
  sanitizeDnaQueryPlans,
  type CreatorDnaAudioContext,
  type DnaMusicQueryPlan,
} from '../utils/audioDnaUtils.ts';
import { extractAndUpsertAudioToSupabase } from './audioExtractorCore.ts';
import { rankAndRotateDefaultSounds } from '../utils/soundsRotationUtils.ts';
import {
  hasAnyIgProviderKey,
  igGetTrendingAudio,
  normalizedAudioToLegacyRawItem,
  type NormalizedIgAudio,
} from '../../server/services/igProviders/index.ts';

export const MAX_AUDIO_PULL_CALLS = 2;
export const DEFAULT_SOUNDS_BG_REFRESH_TTL_MS = 8 * 60 * 60 * 1000; // 8-hour cooldown (0 user credits)

const ITUNES_SEARCH_BASE_URL = 'https://itunes.apple.com/search';
const ITUNES_FETCH_TIMEOUT_MS = 4_500;
const SOUND_SC_TIMEOUT_MS = 5_000;
const DNA_SC_TIMEOUT_MS = 4_500;
const CATALOG_CACHE_TTL_MS = 60 * 60 * 1000;
const CATALOG_CACHE_MAX_ENTRIES = 500;
const META_CACHE_MAX_ENTRIES = 2_000;
const DNA_MIX_CACHE_TTL_MS = 30 * 60 * 1000;
const DNA_QUERY_PLAN_CACHE_TTL_MS = 20 * 60 * 1000;
const DNA_MIX_CACHE_MAX_ENTRIES = 120;
const DNA_AI_TIMEOUT_MS = 3_500;

const TRENDING_MUSIC_ROTATION_QUERIES: readonly string[] = [
  'viral reels music',
  'aesthetic instrumental reels',
  'phonk edit beat',
  'lofi background music',
  'cinematic montage instrumental',
  'deep house remix',
  'acoustic chill instrumental',
  'electronic beat drop',
] as const;

const ephemeralCatalogTrackCache = new Map<
  string,
  { track: GlobalAudioTrackRow; expiresAt: number }
>();

interface EphemeralAudioMeta {
  global_usage_count?: number | null;
  global_usage_label?: string | null;
  highlight_start_ms?: number | null;
}

const ephemeralAudioMetaCache = new Map<string, EphemeralAudioMeta>();

const clipHotspotStatsByAudioId = new Map<
  string,
  Map<string, { startSec: number; endSec: number; count: number }>
>();

interface CachedDnaMixEntry {
  queries: DnaMusicQueryPlan[];
  tracks: GlobalAudioTrackRow[];
  dnaSummary: string;
  cachedAt: number;
}

interface CachedDnaQueryPlanEntry {
  queries: DnaMusicQueryPlan[];
  cachedAt: number;
}

const dnaMixCache = new Map<string, CachedDnaMixEntry>();
const dnaQueryPlanCache = new Map<string, CachedDnaQueryPlanEntry>();

// Silent TTL-gated background trending audio refresh lock (0 user credits)
let lastBackgroundTrendingRefreshAtMs = 0;
let backgroundTrendingRefreshInFlight: Promise<BackgroundTrendingRefreshOutcome> | null = null;

export interface BackgroundTrendingRefreshOutcome {
  triggered: boolean;
  reason: 'refreshed' | 'cooldown' | 'in_flight' | 'no_provider' | 'empty' | 'error';
  ingestedCount: number;
  lastRefreshedAt: string | null;
}

export function getBackgroundTrendingAudioRefreshSnapshot(): {
  isRefreshing: boolean;
  lastRefreshedAt: string | null;
} {
  return {
    isRefreshing: Boolean(backgroundTrendingRefreshInFlight),
    lastRefreshedAt:
      lastBackgroundTrendingRefreshAtMs > 0
        ? new Date(lastBackgroundTrendingRefreshAtMs).toISOString()
        : null,
  };
}

export function resetBackgroundTrendingAudioRefreshForTests(): void {
  lastBackgroundTrendingRefreshAtMs = 0;
  backgroundTrendingRefreshInFlight = null;
}

/**
 * Silent, non-blocking, TTL-gated background trending audio refresh using Herascrape
 * (`igGetTrendingAudio`, 0 user credits deducted). Enforces an 8-hour cooldown and
 * in-flight deduplication lock so concurrent visits never trigger duplicate upstream scrapes.
 */
export function maybeTriggerBackgroundTrendingAudioRefresh(
  opts?: {
    ttlMs?: number;
    nowMs?: number;
    fetchTrendingAudio?: () => Promise<{ items: NormalizedIgAudio[] }>;
    upsertTracks?: (rawItems: unknown[], nowIso: string) => Promise<number>;
    hasProviderKey?: () => boolean;
  },
  deps?: ReelsServiceDependencies
): {
  triggered: boolean;
  reason: 'started' | 'cooldown' | 'in_flight' | 'no_provider';
  promise?: Promise<BackgroundTrendingRefreshOutcome>;
  lastRefreshedAt: string | null;
} {
  const nowMs = opts?.nowMs ?? (deps?.nowMs ? deps.nowMs() : Date.now());
  const ttlMs =
    typeof opts?.ttlMs === 'number' && Number.isFinite(opts.ttlMs) && opts.ttlMs > 0
      ? opts.ttlMs
      : DEFAULT_SOUNDS_BG_REFRESH_TTL_MS;
  const lastIso =
    lastBackgroundTrendingRefreshAtMs > 0
      ? new Date(lastBackgroundTrendingRefreshAtMs).toISOString()
      : null;

  if (backgroundTrendingRefreshInFlight) {
    return {
      triggered: false,
      reason: 'in_flight',
      promise: backgroundTrendingRefreshInFlight,
      lastRefreshedAt: lastIso,
    };
  }

  if (lastBackgroundTrendingRefreshAtMs > 0 && nowMs - lastBackgroundTrendingRefreshAtMs < ttlMs) {
    return {
      triggered: false,
      reason: 'cooldown',
      lastRefreshedAt: lastIso,
    };
  }

  const providerAvailable = opts?.hasProviderKey
    ? opts.hasProviderKey()
    : opts?.fetchTrendingAudio
      ? true
      : hasAnyIgProviderKey();
  if (!providerAvailable) {
    return {
      triggered: false,
      reason: 'no_provider',
      lastRefreshedAt: lastIso,
    };
  }

  let runPromise!: Promise<BackgroundTrendingRefreshOutcome>;
  runPromise = (async () => {
    const startedMs = opts?.nowMs ?? (deps?.nowMs ? deps.nowMs() : Date.now());
    const nowIso = new Date(startedMs).toISOString();
    try {
      const page = opts?.fetchTrendingAudio
        ? await opts.fetchTrendingAudio()
        : await igGetTrendingAudio(null, { timeoutMs: 7_000, fetchImpl: deps?.fetchImpl });
      const items = Array.isArray(page?.items) ? page.items : [];
      if (items.length === 0) {
        lastBackgroundTrendingRefreshAtMs = startedMs;
        return {
          triggered: true,
          reason: 'empty',
          ingestedCount: 0,
          lastRefreshedAt: nowIso,
        };
      }
      const rawItems = items.map((item) => normalizedAudioToLegacyRawItem(item));
      let ingestedCount = 0;
      if (opts?.upsertTracks) {
        ingestedCount = await opts.upsertTracks(rawItems, nowIso);
      } else {
        const supabase = requireSupabase(deps);
        const { tracks } = await extractAndUpsertAudioToSupabase(
          supabase,
          rawItems,
          ['trending'],
          true,
          { nowIso, skipGenericOriginal: true }
        );
        rememberAudioMeta(tracks);
        ingestedCount = tracks.length;
      }
      lastBackgroundTrendingRefreshAtMs = startedMs;
      return {
        triggered: true,
        reason: 'refreshed',
        ingestedCount,
        lastRefreshedAt: nowIso,
      };
    } catch {
      lastBackgroundTrendingRefreshAtMs = startedMs;
      return {
        triggered: true,
        reason: 'error',
        ingestedCount: 0,
        lastRefreshedAt: nowIso,
      };
    } finally {
      if (backgroundTrendingRefreshInFlight === runPromise) {
        backgroundTrendingRefreshInFlight = null;
      }
    }
  })();

  backgroundTrendingRefreshInFlight = runPromise;
  return {
    triggered: true,
    reason: 'started',
    promise: runPromise,
    lastRefreshedAt: lastIso,
  };
}

function rememberAudioMeta(tracks: readonly GlobalAudioTrackRow[]): void {
  for (const track of tracks) {
    if (!track.audio_id) continue;
    const hasGlobalCount =
      typeof track.global_usage_count === 'number' &&
      Number.isFinite(track.global_usage_count) &&
      track.global_usage_count > 0;
    const hasGlobalLabel = Boolean(track.global_usage_label && track.global_usage_label.trim());
    const hasHighlight =
      typeof track.highlight_start_ms === 'number' &&
      Number.isFinite(track.highlight_start_ms) &&
      track.highlight_start_ms >= 0;

    if (!hasGlobalCount && !hasGlobalLabel && !hasHighlight) continue;

    if (
      !ephemeralAudioMetaCache.has(track.audio_id) &&
      ephemeralAudioMetaCache.size >= META_CACHE_MAX_ENTRIES
    ) {
      const oldestKey = ephemeralAudioMetaCache.keys().next().value;
      if (oldestKey) ephemeralAudioMetaCache.delete(oldestKey);
    }

    const prev = ephemeralAudioMetaCache.get(track.audio_id) ?? {};
    ephemeralAudioMetaCache.set(track.audio_id, {
      global_usage_count: hasGlobalCount
        ? Math.max(prev.global_usage_count ?? 0, track.global_usage_count!)
        : prev.global_usage_count ?? null,
      global_usage_label:
        hasGlobalLabel &&
        (!prev.global_usage_count || (track.global_usage_count ?? 0) >= prev.global_usage_count)
          ? track.global_usage_label!
          : prev.global_usage_label ?? null,
      highlight_start_ms: hasHighlight ? track.highlight_start_ms! : prev.highlight_start_ms ?? null,
    });
  }
}

export function recordServerClipDownloadStat(
  audioId: string,
  startSec: number,
  endSec: number
): { startSec: number; endSec: number; count: number } | null {
  const cleanId = sanitizeAudioId(audioId);
  if (!cleanId) return null;
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) return null;
  const safeStart = Math.max(0, Math.min(600, Math.round(startSec / 2) * 2));
  const safeEnd = Math.max(safeStart + 2, Math.min(600, Math.round(endSec / 2) * 2));
  const bucketKey = `${safeStart}-${safeEnd}`;

  let buckets = clipHotspotStatsByAudioId.get(cleanId);
  if (!buckets) {
    if (clipHotspotStatsByAudioId.size >= META_CACHE_MAX_ENTRIES) {
      const oldestKey = clipHotspotStatsByAudioId.keys().next().value;
      if (oldestKey) clipHotspotStatsByAudioId.delete(oldestKey);
    }
    buckets = new Map();
    clipHotspotStatsByAudioId.set(cleanId, buckets);
  }

  const prev = buckets.get(bucketKey);
  const nextCount = (prev?.count ?? 0) + 1;
  buckets.set(bucketKey, { startSec: safeStart, endSec: safeEnd, count: nextCount });
  return getTopServerClipHotspot(cleanId);
}

export function getTopServerClipHotspot(
  audioId: string
): { startSec: number; endSec: number; count: number } | null {
  const cleanId = sanitizeAudioId(audioId);
  if (!cleanId) return null;
  const buckets = clipHotspotStatsByAudioId.get(cleanId);
  if (!buckets || buckets.size === 0) return null;
  let best: { startSec: number; endSec: number; count: number } | null = null;
  for (const entry of buckets.values()) {
    if (!best || entry.count > best.count) {
      best = entry;
    }
  }
  return best;
}

export function clearAudioLibraryRuntimeCachesForTests(): void {
  ephemeralCatalogTrackCache.clear();
  ephemeralAudioMetaCache.clear();
  clipHotspotStatsByAudioId.clear();
  dnaMixCache.clear();
  dnaQueryPlanCache.clear();
  itunesFallbackPreviewCache.clear();
  resetBackgroundTrendingAudioRefreshForTests();
}

function rememberCatalogTrack(track: GlobalAudioTrackRow, nowMs = Date.now()): void {
  if (!track.audio_id) return;
  if (ephemeralCatalogTrackCache.size >= CATALOG_CACHE_MAX_ENTRIES) {
    const oldestKey = ephemeralCatalogTrackCache.keys().next().value;
    if (oldestKey) ephemeralCatalogTrackCache.delete(oldestKey);
  }
  ephemeralCatalogTrackCache.set(track.audio_id, {
    track,
    expiresAt: nowMs + CATALOG_CACHE_TTL_MS,
  });
}

function getRememberedCatalogTrack(audioId: string, nowMs = Date.now()): GlobalAudioTrackRow | null {
  const entry = ephemeralCatalogTrackCache.get(audioId);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    ephemeralCatalogTrackCache.delete(audioId);
    return null;
  }
  return entry.track;
}

export type AudioPullMode = 'search' | 'trending' | 'link';

export interface QueryAudioLibraryParams {
  userId?: string | null;
  q?: string;
  sort?: string;
  limit?: number;
  offset?: number;
  includeOriginalAudio?: boolean;
  sessionSeed?: string;
  recentSeenIds?: readonly string[];
  enableBackgroundRefresh?: boolean;
}

export interface QueryAudioLibraryResult {
  tracks: GlobalAudioTrackRow[];
  total_cached: number;
  has_more: boolean;
  sort: AudioLibrarySortMode;
  rotated?: boolean;
  auto_refresh?: {
    status: 'fresh' | 'refreshing';
    last_refreshed_at: string | null;
  };
}

export interface PullCreatorDnaAudioMixParams {
  userId?: string | null;
  dna?: Partial<CreatorDnaAudioContext> | Record<string, unknown> | null;
  force?: boolean;
  page?: number;
  limit?: number;
  excludeIds?: readonly string[];
  includeOriginalAudio?: boolean;
}

export interface PullCreatorDnaAudioMixResult {
  tracks: GlobalAudioTrackRow[];
  queries: DnaMusicQueryPlan[];
  dnaSignature: string;
  dnaSummary: string;
  fromCache: boolean;
  creditsUsed: number;
  has_more: boolean;
  total_available: number;
  warning?: string;
  telemetry: ReturnType<typeof getScrapeCreatorsTelemetrySnapshot>;
}

export interface DnaAudioServiceDependencies extends ReelsServiceDependencies {
  generateDnaQueries?: (dna: CreatorDnaAudioContext) => Promise<DnaMusicQueryPlan[]>;
  dnaAiTimeoutMs?: number;
  soundUpstreamTimeoutMs?: number;
}

export interface PullAudioLibraryParams {
  userId?: string | null;
  query?: string;
  mode?: string;
  url?: string;
  force?: boolean;
  page?: number;
  excludeIds?: readonly string[];
  includeOriginalAudio?: boolean;
}

export interface PullAudioLibraryResult {
  mode: AudioPullMode;
  tracks: GlobalAudioTrackRow[];
  fromCache: boolean;
  creditsUsed: number;
  cachedCount?: number;
  warning?: string;
  telemetry: ReturnType<typeof getScrapeCreatorsTelemetrySnapshot>;
}

export interface AudioTrackReelsResult {
  track: GlobalAudioTrackRow | null;
  reels: GlobalReelRow[];
  fromCache: boolean;
  creditsUsed: number;
  warning?: string;
  telemetry: ReturnType<typeof getScrapeCreatorsTelemetrySnapshot>;
}

export interface ResolvedAudioStreamSource {
  mode: 'r2' | 'upstream';
  streamUrl: string;
  track: GlobalAudioTrackRow;
  refreshed: boolean;
}

function isScrapeCreators503Error(err: unknown): boolean {
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AllIgProvidersExhaustedError') {
    return false;
  }
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return msg.includes('(503)') || msg.includes('http 503') || msg.includes(' 503');
}

function isScrapeCreatorsTimeoutError(err: unknown): boolean {
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AllIgProvidersExhaustedError') {
    return false;
  }
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return msg.includes('timed out') || msg.includes('timeout') || msg.includes('aborted');
}

function isScrapeCreatorsSoftEmptyOr404Error(err: unknown): boolean {
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AllIgProvidersExhaustedError') {
    return false;
  }
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('(404)') ||
    msg.includes('http 404') ||
    msg.includes(' 404') ||
    msg.includes('does not have a popular page') ||
    msg.includes('not found') ||
    msg.includes('no reels found') ||
    msg.includes('no items')
  );
}

/**
 * Calls ScrapeCreators with a strict 7.5s AbortController timeout so a slow upstream
 * request can never stall Sounds Library loading for 60+ seconds.
 */
async function callScrapeCreatorsForSounds(
  pathAndQuery: string,
  deps?: ReelsServiceDependencies,
  timeoutMs = SOUND_SC_TIMEOUT_MS
): Promise<unknown> {
  const baseFetch = deps?.fetchImpl ?? fetch;
  const boundedFetch: typeof fetch = async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init?.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        controller.abort();
      } else {
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
      }
    }
    try {
      return await baseFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  };

  const wrappedDeps: ReelsServiceDependencies = {
    ...deps,
    fetchImpl: boundedFetch,
    scrapeTimeoutMs: timeoutMs,
    scrapeMaxAttempts: 1,
    retryDelayMs:
      typeof deps?.retryDelayMs === 'number' ? Math.min(deps.retryDelayMs, 250) : 250,
  };

  let outerTimer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    outerTimer = setTimeout(() => {
      const err = new Error(`ScrapeCreators sound request timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs + 250);
  });

  try {
    return await Promise.race([
      callScrapeCreatorsJson(pathAndQuery, wrappedDeps),
      timeoutPromise,
    ]);
  } finally {
    if (outerTimer) clearTimeout(outerTimer);
  }
}

async function searchItunesCatalogSongs(
  query: string,
  opts: { nowIso: string; nowMs: number; deps?: ReelsServiceDependencies; timeoutMs?: number }
): Promise<{ tracks: GlobalAudioTrackRow[]; ok: boolean; error?: string }> {
  const trimmed = query.trim();
  if (!trimmed) return { tracks: [], ok: true };

  const effectiveTimeoutMs =
    typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0
      ? opts.timeoutMs
      : ITUNES_FETCH_TIMEOUT_MS;
  const fetchImpl = opts.deps?.fetchImpl ?? fetch;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const err = new Error(`iTunes catalog lookup timed out after ${effectiveTimeoutMs}ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, effectiveTimeoutMs);
  });

  try {
    const url = `${ITUNES_SEARCH_BASE_URL}?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=12`;
    const res = await Promise.race([
      fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }),
      timeoutPromise,
    ]);
    if (!res.ok) {
      return { tracks: [], ok: false, error: `iTunes search returned HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as {
      results?: ItunesSearchSongItem[];
    };
    const rawResults = Array.isArray(data.results) ? data.results : [];
    const mapped: GlobalAudioTrackRow[] = [];
    for (const item of rawResults) {
      const track = mapItunesSongToAudioTrack(item, {
        queryTag: trimmed,
        nowIso: opts.nowIso,
      });
      if (track) {
        rememberCatalogTrack(track, opts.nowMs);
        mapped.push(track);
      }
    }
    return { tracks: mapped, ok: true };
  } catch (err) {
    return {
      tracks: [],
      ok: false,
      error: err instanceof Error ? err.message : 'iTunes catalog lookup failed',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function upsertCatalogTracksToSupabase(
  supabase: SupabaseClient,
  catalogTracks: readonly GlobalAudioTrackRow[]
): Promise<void> {
  if (catalogTracks.length === 0) return;
  const OPTIONAL_COLS = [
    'r2_audio_url',
    'sample_reel_shortcode',
    'avg_reel_views',
    'search_tags',
    'is_trending',
    'last_refreshed_at',
    'updated_at',
  ] as const;

  let payload = catalogTracks.map((track) => {
    const clean = { ...(track as unknown as Record<string, unknown>) };
    delete clean.is_saved;
    delete clean.source;
    delete clean.merged_audio_ids;
    delete clean.unique_creators;
    delete clean.global_usage_count;
    delete clean.global_usage_label;
    delete clean.highlight_start_ms;
    delete clean.dna_fit_reason;
    delete clean.most_downloaded_segment;
    return clean;
  });

  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { error } = await supabase
        .from('global_audio_tracks')
        .upsert(payload, { onConflict: 'audio_id' });
      if (!error) return;
      const lower = String(error.message || '').toLowerCase();
      const missing = OPTIONAL_COLS.filter((col) => lower.includes(col));
      if (missing.length === 0) return;
      payload = payload.map((row) => {
        const copy = { ...row };
        for (const col of missing) delete copy[col];
        return copy;
      });
    }
  } catch {
    // Non-fatal: catalog tracks remain playable via ephemeralCatalogTrackCache
  }
}

function matchesAudioSearchQuery(track: GlobalAudioTrackRow, qLower: string): boolean {
  if (!qLower) return true;
  if (track.title && track.title.toLowerCase().includes(qLower)) return true;
  if (track.artist && track.artist.toLowerCase().includes(qLower)) return true;
  if (track.audio_id && track.audio_id.toLowerCase() === qLower) return true;
  if (Array.isArray(track.search_tags)) {
    for (const tag of track.search_tags) {
      if (typeof tag === 'string' && tag.toLowerCase().includes(qLower)) return true;
    }
  }
  return false;
}

async function fetchSavedAudioMap(
  supabase: SupabaseClient,
  userId?: string | null
): Promise<Map<string, string>> {
  const cleanUid = String(userId || '').trim();
  const map = new Map<string, string>();
  if (!cleanUid) return map;
  try {
    let res = await supabase
      .from('user_saved_audio')
      .select('audio_id, created_at')
      .eq('user_id', cleanUid);

    if (res.error) {
      // Retry without `created_at` in case the table omits `created_at` or PostgREST schema cache is stale
      const fallback = await supabase
        .from('user_saved_audio')
        .select('audio_id')
        .eq('user_id', cleanUid);
      if (!fallback.error) {
        for (const row of (fallback.data || []) as Array<{ audio_id?: string }>) {
          if (row.audio_id) {
            map.set(row.audio_id, '');
          }
        }
        return map;
      }
      console.warn('[AudioLibrary] user_saved_audio lookup warning:', res.error.message);
      return map;
    }

    for (const row of (res.data || []) as Array<{ audio_id?: string; created_at?: string }>) {
      if (row.audio_id) {
        map.set(row.audio_id, row.created_at || '');
      }
    }
  } catch (err) {
    console.warn(
      '[AudioLibrary] Non-fatal user_saved_audio lookup error:',
      err instanceof Error ? err.message : err
    );
  }
  return map;
}

function annotateSavedFlag(
  tracks: readonly GlobalAudioTrackRow[],
  savedMap: ReadonlyMap<string, string>
): GlobalAudioTrackRow[] {
  rememberAudioMeta(tracks);
  return tracks.map((track) => {
    const cachedMeta = ephemeralAudioMetaCache.get(track.audio_id);
    const hotspot = track.most_downloaded_segment ?? getTopServerClipHotspot(track.audio_id);
    const globalUsageCount =
      Math.max(track.global_usage_count ?? 0, cachedMeta?.global_usage_count ?? 0) || null;
    const globalUsageLabel =
      track.global_usage_label ?? cachedMeta?.global_usage_label ?? null;
    const highlightStartMs =
      track.highlight_start_ms ?? cachedMeta?.highlight_start_ms ?? null;

    return {
      ...track,
      source: getAudioTrackSource(track),
      search_tags: Array.isArray(track.search_tags) ? track.search_tags : [],
      is_saved: savedMap.has(track.audio_id),
      ...(globalUsageCount ? { global_usage_count: globalUsageCount } : {}),
      ...(globalUsageLabel ? { global_usage_label: globalUsageLabel } : {}),
      ...(highlightStartMs !== null ? { highlight_start_ms: highlightStartMs } : {}),
      ...(hotspot ? { most_downloaded_segment: hotspot } : {}),
    };
  });
}

async function upsertExtractedReelsZeroBna(
  supabase: SupabaseClient,
  parsedReels: readonly ParsedScrapeCreatorsReel[],
  opts: {
    searchTags?: readonly string[];
    overrideAudioId?: string | null;
    nowIso: string;
    nowMs: number;
    deps?: ReelsServiceDependencies;
  }
): Promise<GlobalReelRow[]> {
  const validReels = parsedReels.filter(
    (item) => item && item.shortcode && (item.views === null || item.views >= 0)
  );
  if (validReels.length === 0) return [];

  const mirrorImg = opts.deps?.mirrorImage ?? mirrorImageToR2;
  const thumbByCode = await mirrorImagesInBatches(
    validReels.map((item) => ({
      id: item.shortcode,
      sourceUrl: item.thumbSourceUrl,
      key: `thumbs/${item.shortcode}.jpg`,
      existingUrl: null,
    })),
    { ...opts.deps?.r2Options, batchSize: 6, mirrorFn: mirrorImg }
  );

  for (const item of validReels) {
    rememberEphemeralMediaUrls(
      item.shortcode,
      { videoUrl: item.videoSourceUrl, thumbUrl: item.thumbSourceUrl },
      opts.nowMs
    );
  }

  const normalizedSearchTags = (opts.searchTags || [])
    .map((t) => String(t || '').trim().toLowerCase())
    .filter(Boolean);

  // Zero Brand DNA contamination: pass NO priorityNicheKey and NO niche_tags!
  const saved = await mergeUpsertGlobalReels(
    supabase,
    validReels.map((item) => ({
      shortcode: item.shortcode,
      permalink: buildCanonicalReelPermalink(item.shortcode),
      creator_handle: item.creatorHandle,
      title: item.title,
      caption: item.caption || null,
      thumb_r2_url: thumbByCode.get(item.shortcode) ?? null,
      views: item.views,
      likes: item.likes,
      comments: item.comments,
      outlier_score: null,
      outlier_basis: 'niche',
      source_type: 'niche_trend',
      posted_at: item.postedAt,
      last_stats_refresh_at: opts.nowIso,
      ...(normalizedSearchTags.length > 0 ? { search_tags: normalizedSearchTags } : {}),
      ...(opts.overrideAudioId || item.audioId
        ? { audio_id: opts.overrideAudioId || item.audioId }
        : {}),
      updated_at: opts.nowIso,
    })),
    { nowIso: opts.nowIso }
  );

  return saved.map((row) => ({
    ...row,
    ...(!row.thumb_r2_url
      ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(row.shortcode)}/thumb` }
      : {}),
  }));
}

async function queryGlobalAudioCandidates(
  supabase: SupabaseClient,
  opts: {
    q?: string;
    sort: AudioLibrarySortMode;
    savedIds?: string[];
    limit: number;
  }
): Promise<{ rows: GlobalAudioTrackRow[]; totalCached: number }> {
  const safeQ = sanitizePostgrestKeyword(opts.q || '');
  const qLower = String(opts.q || '').trim().toLowerCase();

  let totalCached = 0;
  try {
    const { count } = await supabase
      .from('global_audio_tracks')
      .select('*', { count: 'exact', head: true });
    if (typeof count === 'number' && Number.isFinite(count)) {
      totalCached = count;
    }
  } catch {
    totalCached = 0;
  }

  const rowLimit = Math.min(Math.max(opts.limit, 100), 500);

  type OrderStrategy = 'primary' | 'created_fallback' | 'unordered';

  const buildBaseQuery = (withPostgrestOr: boolean, orderStrategy: OrderStrategy) => {
    let query = supabase.from('global_audio_tracks').select('*');

    if (opts.sort === 'saved' && opts.savedIds) {
      if (opts.savedIds.length === 0) {
        return null;
      }
      query = query.in('audio_id', opts.savedIds);
    }

    if (withPostgrestOr && safeQ) {
      const safeTag = safeQ.toLowerCase().replace(/[{}"\\,]/g, '');
      const orClauses = [`title.ilike.%${safeQ}%`, `artist.ilike.%${safeQ}%`];
      if (safeTag) {
        orClauses.push(`search_tags.cs.{${safeTag}}`);
      }
      query = query.or(orClauses.join(','));
    }

    if (orderStrategy === 'primary') {
      if (opts.sort === 'newest') {
        query = query
          .order('updated_at', { ascending: false, nullsFirst: false })
          .order('last_refreshed_at', { ascending: false, nullsFirst: false });
      } else if (opts.sort === 'most_used') {
        query = query
          .order('usage_count', { ascending: false })
          .order('avg_reel_views', { ascending: false, nullsFirst: false });
      } else {
        query = query
          .order('is_trending', { ascending: false })
          .order('usage_count', { ascending: false })
          .order('avg_reel_views', { ascending: false, nullsFirst: false });
      }
    } else if (orderStrategy === 'created_fallback') {
      if (opts.sort === 'newest') {
        query = query.order('created_at', { ascending: false, nullsFirst: false });
      } else {
        query = query.order('usage_count', { ascending: false });
      }
    }

    return query.limit(rowLimit);
  };

  let rawRows: GlobalAudioTrackRow[] = [];
  const attempts: Array<{ withOr: boolean; order: OrderStrategy }> = [
    { withOr: true, order: 'primary' },
    { withOr: false, order: 'created_fallback' },
    { withOr: false, order: 'unordered' },
  ];

  let lastError: string | null = null;
  let succeeded = false;
  for (const attempt of attempts) {
    const candidateQuery = buildBaseQuery(attempt.withOr, attempt.order);
    if (!candidateQuery) {
      return { rows: [], totalCached };
    }
    const res = await candidateQuery;
    if (!res.error) {
      rawRows = (res.data || []) as GlobalAudioTrackRow[];
      succeeded = true;
      break;
    }
    lastError = res.error.message || 'Unknown Supabase query error';
  }

  if (!succeeded && lastError) {
    throw new Error(`Supabase query global_audio_tracks failed: ${lastError}`);
  }

  const filtered = rawRows.filter((row) => {
    if (qLower && !matchesAudioSearchQuery(row, qLower)) return false;
    return true;
  });

  if (totalCached === 0 && rawRows.length > 0) {
    totalCached = rawRows.length;
  }

  return { rows: filtered, totalCached };
}

/**
 * Reusable passive audio extractor helper: extracts licensed & original sound tracks
 * from raw ScrapeCreators Reel objects and upserts them into `public.global_audio_tracks` (0 extra credits).
 */
export async function extractAndUpsertAudio(
  rawReelItems: unknown,
  extraTags: readonly string[] = [],
  markTrending = false,
  deps?: ReelsServiceDependencies
): Promise<{
  tracks: GlobalAudioTrackRow[];
  audioIdByShortcode: Map<string, string>;
}> {
  const supabase = requireSupabase(deps);
  const nowIso = deps?.nowMs ? new Date(deps.nowMs()).toISOString() : new Date().toISOString();
  const result = await extractAndUpsertAudioToSupabase(
    supabase,
    rawReelItems,
    extraTags,
    markTrending,
    {
      nowIso,
    }
  );
  rememberAudioMeta(result.tracks);
  return result;
}

/**
 * `GET /api/audio/library`
 * Queries `public.global_audio_tracks` joined with the authenticated user's `user_saved_audio`.
 */
export async function queryAudioLibrary(
  params: QueryAudioLibraryParams,
  deps?: ReelsServiceDependencies
): Promise<QueryAudioLibraryResult> {
  const supabase = requireSupabase(deps);
  const sort = normalizeAudioSortMode(params.sort);
  const limit = Math.min(Math.max(Math.round(params.limit ?? 30), 1), 100);
  const offset = Math.max(Math.round(params.offset ?? 0), 0);
  const includeOriginalAudio = sort === 'saved' ? true : Boolean(params.includeOriginalAudio);

  const savedMap = await fetchSavedAudioMap(supabase, params.userId);
  const savedIds = Array.from(savedMap.keys());

  if (sort === 'saved' && savedIds.length === 0) {
    const { rows: allRows } = await queryGlobalAudioCandidates(supabase, {
      q: undefined,
      sort: 'trending',
      limit: 250,
    });
    const uniqueTotal = normalizeAndDedupeSounds(annotateSavedFlag(allRows, savedMap), {
      includeOriginalAudio: false,
      preserveSaved: true,
    }).length;
    return { tracks: [], total_cached: uniqueTotal, has_more: false, sort };
  }

  if (sort === 'saved') {
    const [poolRes, savedOnlyRes] = await Promise.all([
      queryGlobalAudioCandidates(supabase, {
        q: params.q,
        sort: 'trending',
        limit: Math.max(limit + offset + 240, 500),
      }),
      queryGlobalAudioCandidates(supabase, {
        q: params.q,
        sort: 'saved',
        savedIds,
        limit: Math.max(savedIds.length + 50, 150),
      }),
    ]);

    const combinedByAudioId = new Map<string, GlobalAudioTrackRow>();
    for (const row of poolRes.rows) {
      combinedByAudioId.set(row.audio_id, row);
    }
    for (const row of savedOnlyRes.rows) {
      if (!combinedByAudioId.has(row.audio_id)) {
        combinedByAudioId.set(row.audio_id, row);
      }
    }

    const annotatedPool = annotateSavedFlag(Array.from(combinedByAudioId.values()), savedMap);
    const dedupedPool = normalizeAndDedupeSounds(annotatedPool, {
      includeOriginalAudio: true,
      preserveSaved: true,
    });
    const savedDeduped = dedupedPool.filter((track) => Boolean(track.is_saved));
    const sorted = sortAudioTracks(savedDeduped, 'saved', savedMap);
    const pageTracks = sorted.slice(offset, offset + limit);

    return {
      tracks: pageTracks,
      total_cached: sorted.length,
      has_more: offset + pageTracks.length < sorted.length,
      sort,
    };
  }

  const { rows } = await queryGlobalAudioCandidates(supabase, {
    q: params.q,
    sort,
    limit: Math.max(limit + offset + 120, 300),
  });

  const annotated = annotateSavedFlag(rows, savedMap);
  const deduped = normalizeAndDedupeSounds(annotated, {
    includeOriginalAudio,
    preserveSaved: false,
  });
  const baseSorted = sortAudioTracks(deduped, sort, savedMap);
  const trimmedQ = String(params.q || '').trim();
  const hasRotationHint =
    !trimmedQ &&
    (Boolean(params.sessionSeed && params.sessionSeed.trim()) ||
      (Array.isArray(params.recentSeenIds) && params.recentSeenIds.length > 0));
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const ordered = hasRotationHint
    ? rankAndRotateDefaultSounds(baseSorted, {
        sessionSeed: params.sessionSeed,
        recentSeenIds: params.recentSeenIds,
        sort,
        query: trimmedQ,
        nowMs,
      })
    : baseSorted;
  const pageTracks = ordered.slice(offset, offset + limit);

  let autoRefreshMeta: QueryAudioLibraryResult['auto_refresh'] | undefined;
  if (!trimmedQ && offset === 0 && params.enableBackgroundRefresh) {
    const triggerRes = maybeTriggerBackgroundTrendingAudioRefresh({ nowMs }, deps);
    const snap = getBackgroundTrendingAudioRefreshSnapshot();
    autoRefreshMeta = {
      status: triggerRes.triggered || snap.isRefreshing ? 'refreshing' : 'fresh',
      last_refreshed_at: snap.lastRefreshedAt ?? triggerRes.lastRefreshedAt,
    };
  }

  return {
    tracks: pageTracks,
    total_cached: ordered.length,
    has_more: offset + pageTracks.length < ordered.length,
    sort,
    ...(hasRotationHint ? { rotated: true } : {}),
    ...(autoRefreshMeta ? { auto_refresh: autoRefreshMeta } : {}),
  };
}

async function resolveDnaContextForUser(
  supabase: SupabaseClient,
  userId?: string | null,
  inputDna?: Partial<CreatorDnaAudioContext> | Record<string, unknown> | null
): Promise<CreatorDnaAudioContext> {
  const fromClient = extractCreatorDnaFromProfile(inputDna);
  const cleanUid = String(userId || '').trim();
  if (!cleanUid || cleanUid === 'guest') {
    return fromClient;
  }

  // Only read Supabase user_radar_profiles if client didn't provide a rich niche/pillars
  if (fromClient.niche && (fromClient.contentPillars?.length ?? 0) > 0 && fromClient.tone) {
    return fromClient;
  }

  try {
    const { data } = await supabase
      .from('user_radar_profiles')
      .select('niche, sub_niche, target_audience, tone, content_pillars, editing_style')
      .eq('user_id', cleanUid)
      .maybeSingle();

    if (!data || typeof data !== 'object') return fromClient;
    const fromDb = extractCreatorDnaFromProfile(data as Record<string, unknown>);
    const mergedPillars =
      (fromClient.contentPillars?.length ?? 0) > 0
        ? fromClient.contentPillars
        : fromDb.contentPillars;
    return {
      niche: fromClient.niche || fromDb.niche,
      subNiche: fromClient.subNiche || fromDb.subNiche,
      targetAudience: fromClient.targetAudience || fromDb.targetAudience,
      tone: fromClient.tone || fromDb.tone,
      editingStyle: fromClient.editingStyle || fromDb.editingStyle,
      ...(mergedPillars && mergedPillars.length > 0 ? { contentPillars: mergedPillars } : {}),
    };
  } catch {
    return fromClient;
  }
}

async function generateAiDnaMusicQueries(
  dna: CreatorDnaAudioContext,
  opts: { cacheKey: string; forceRegenerate?: boolean; nowMs: number },
  deps?: DnaAudioServiceDependencies
): Promise<DnaMusicQueryPlan[]> {
  // Reuse cached DNA query plan for 20 minutes so Page 2, 3, 4+ never wait on Gemini again
  const cachedPlan = dnaQueryPlanCache.get(opts.cacheKey);
  if (
    cachedPlan &&
    !opts.forceRegenerate &&
    opts.nowMs - cachedPlan.cachedAt < DNA_QUERY_PLAN_CACHE_TTL_MS
  ) {
    return cachedPlan.queries;
  }

  const cacheResult = (plans: DnaMusicQueryPlan[]): DnaMusicQueryPlan[] => {
    if (dnaQueryPlanCache.size >= DNA_MIX_CACHE_MAX_ENTRIES) {
      const oldestKey = dnaQueryPlanCache.keys().next().value;
      if (oldestKey) dnaQueryPlanCache.delete(oldestKey);
    }
    dnaQueryPlanCache.set(opts.cacheKey, { queries: plans, cachedAt: opts.nowMs });
    return plans;
  };

  const aiTimeoutMs =
    typeof deps?.dnaAiTimeoutMs === 'number' && deps.dnaAiTimeoutMs > 0
      ? deps.dnaAiTimeoutMs
      : DNA_AI_TIMEOUT_MS;

  if (deps?.generateDnaQueries) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), aiTimeoutMs);
      });
      const injected = await Promise.race([deps.generateDnaQueries(dna), timeoutPromise]);
      if (injected) {
        const sanitized = sanitizeDnaQueryPlans(injected, dna);
        if (sanitized.length >= 2) return cacheResult(sanitized);
      }
    } catch {
      // fall through to deterministic fallback
    } finally {
      if (timer) clearTimeout(timer);
    }
    return cacheResult(buildDeterministicDnaMusicQueries(dna));
  }

  const fallback = buildDeterministicDnaMusicQueries(dna);
  try {
    const ai = createRoutedGenAIClient('soundtrack');
    const prompt = [
      'You are an Instagram Reels music supervisor.',
      'Given this creator profile, generate 6 targeted music/sound search queries that will return real, reusable songs and instrumental beds (NOT generic spoken voiceovers) on Instagram Reels and Apple Music.',
      'Keep each query short (2 to 5 words), specific, and varied (mix background voiceover beds, trending hook tracks, and transition/b-roll vibes).',
      'For each query also provide a super concise DNA Fit badge (3 to 5 words max, e.g., "Voiceover bed · Tech", "High-energy hook · Fitness", "B-roll montage · Lifestyle").',
      `Creator DNA: ${JSON.stringify({
        niche: dna.niche || 'short-form creator',
        subNiche: dna.subNiche || '',
        targetAudience: dna.targetAudience || '',
        tone: dna.tone || '',
        editingStyle: dna.editingStyle || '',
        contentPillars: (dna.contentPillars || []).slice(0, 4),
      })}`,
    ].join('\n');

    const aiPromise = ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            queries: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  query: { type: Type.STRING },
                  fitTag: { type: Type.STRING },
                  vibe: { type: Type.STRING },
                },
                required: ['query', 'fitTag'],
              },
            },
          },
          required: ['queries'],
        },
      },
    });

    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), aiTimeoutMs);
    });
    const response = await Promise.race([aiPromise, timeoutPromise]);
    if (timer) clearTimeout(timer);

    const rawText = response && typeof response.text === 'string' ? response.text : '';
    if (!rawText.trim()) return cacheResult(fallback);

    const parsed = JSON.parse(rawText) as { queries?: unknown };
    const sanitized = sanitizeDnaQueryPlans(parsed?.queries, dna);
    return cacheResult(sanitized.length >= 3 ? sanitized : fallback);
  } catch {
    return cacheResult(fallback);
  }
}

/**
 * `POST /api/sounds/dna-mix`
 * Creator DNA AI Music Discovery: reads creator niche/tone/pillars, asks AI for targeted
 * music search queries + concise DNA-fit tags, resolves tracks via bounded ScrapeCreators (<= 2 calls)
 * + free iTunes Search API, caches per `(userId, dnaSignature)`, and paginates smoothly.
 */
export async function pullCreatorDnaAudioMix(
  params: PullCreatorDnaAudioMixParams,
  deps?: DnaAudioServiceDependencies
): Promise<PullCreatorDnaAudioMixResult> {
  const supabase = requireSupabase(deps);
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const userId = String(params.userId || 'guest').trim() || 'guest';
  const includeOriginalAudio = Boolean(params.includeOriginalAudio);
  const page = Math.max(1, Math.round(params.page ?? 1));
  const limit = Math.min(Math.max(Math.round(params.limit ?? 20), 1), 50);
  const excludeSet = new Set(
    (Array.isArray(params.excludeIds) ? params.excludeIds : [])
      .map((id) => sanitizeAudioId(id))
      .filter(Boolean)
  );

  const dnaCtx = await resolveDnaContextForUser(supabase, userId, params.dna);
  const dnaSignature = buildCreatorDnaSignature(dnaCtx);
  const dnaSummaryParts = [dnaCtx.niche, dnaCtx.subNiche, dnaCtx.tone].filter(Boolean);
  const dnaSummary =
    dnaSummaryParts.length > 0
      ? dnaSummaryParts.join(' · ')
      : 'Short-form Creator · Trending Reels Mix';

  const savedMap = await fetchSavedAudioMap(supabase, userId);
  const cacheKey = `${userId}:${dnaSignature}:${includeOriginalAudio ? 'all' : 'music'}`;
  const cachedEntry = dnaMixCache.get(cacheKey);
  const isCacheFresh =
    Boolean(cachedEntry) && nowMs - (cachedEntry?.cachedAt ?? 0) < DNA_MIX_CACHE_TTL_MS;

  if (isCacheFresh && cachedEntry && !params.force) {
    const hydrated = annotateSavedFlag(cachedEntry.tracks, savedMap);
    const available =
      excludeSet.size > 0
        ? hydrated.filter((t) => !excludeSet.has(t.audio_id))
        : hydrated;
    const startIdx = excludeSet.size > 0 ? 0 : (page - 1) * limit;
    const pageTracks = available.slice(startIdx, startIdx + limit);
    // Serve directly from fresh cache when we have tracks for this page (or on page 1)
    if (pageTracks.length > 0 || page === 1) {
      recordScrapeCreatorsCacheHit(1);
      return {
        tracks: pageTracks,
        queries: cachedEntry.queries,
        dnaSignature,
        dnaSummary: cachedEntry.dnaSummary,
        fromCache: true,
        creditsUsed: 0,
        has_more: startIdx + pageTracks.length < available.length || page < 6,
        total_available: available.length,
        telemetry: getScrapeCreatorsTelemetrySnapshot(),
      };
    }
  }

  const opStartMs = Date.now();
  const queryPlanCacheKey = `${userId}:${dnaSignature}`;
  const queries = await generateAiDnaMusicQueries(
    dnaCtx,
    {
      cacheKey: queryPlanCacheKey,
      forceRegenerate: Boolean(params.force && page === 1),
      nowMs,
    },
    deps
  );
  // Rotate query slice on forced refresh or page > 1 so additional pulls discover fresh tracks
  const rotationOffset =
    params.force || page > 1 ? Math.max(0, page - 1) % Math.max(1, queries.length) : 0;
  const rotatedQueries = [
    ...queries.slice(rotationOffset),
    ...queries.slice(0, rotationOffset),
  ];

  // Bounded live calls in parallel with strict 4.5s timeouts (trimmed to fit overall ~6s budget):
  // at most 2 ScrapeCreators /v2/instagram/reels/search + up to 4 iTunes searches
  const scQueries = rotatedQueries.slice(0, MAX_AUDIO_PULL_CALLS);
  const itunesQueries = rotatedQueries.slice(0, 4);
  const configuredUpstreamCap =
    typeof deps?.soundUpstreamTimeoutMs === 'number' && deps.soundUpstreamTimeoutMs > 0
      ? deps.soundUpstreamTimeoutMs
      : DNA_SC_TIMEOUT_MS;
  const remainingTotalMs = Math.max(1_800, 6_000 - (Date.now() - opStartMs));
  const upstreamTimeoutMs = Math.min(configuredUpstreamCap, remainingTotalMs);

  let creditsUsed = 0;
  const taggedIgTracks: GlobalAudioTrackRow[] = [];
  const taggedCatalogTracks: GlobalAudioTrackRow[] = [];
  let warning: string | undefined;

  const [scResults, itunesResults] = await Promise.all([
    Promise.allSettled(
      scQueries.map(async (plan) => {
        try {
          const payload = await callScrapeCreatorsForSounds(
            `/v2/instagram/reels/search?query=${encodeURIComponent(plan.query)}&page=${page}&cache_max_age=7d`,
            deps,
            upstreamTimeoutMs
          );
          const rawItems = extractRawItemsFromScrapeCreatorsPayload(payload);
          const parsedReels = parseScrapeCreatorsUserReelsPayload(payload, '', {
            strictVideoOnly: true,
          });
          return { plan, rawItems, parsedReels, usedCredit: true, softError: false };
        } catch (err) {
          if (
            isScrapeCreatorsSoftEmptyOr404Error(err) ||
            isScrapeCreators503Error(err) ||
            isScrapeCreatorsTimeoutError(err)
          ) {
            return {
              plan,
              rawItems: [] as Record<string, unknown>[],
              parsedReels: [] as ParsedScrapeCreatorsReel[],
              usedCredit: false,
              softError: true,
            };
          }
          throw err;
        }
      })
    ),
    Promise.allSettled(
      itunesQueries.map(async (plan) => {
        const res = await searchItunesCatalogSongs(plan.query, {
          nowIso,
          nowMs,
          deps,
          timeoutMs: upstreamTimeoutMs,
        });
        return { plan, tracks: res.tracks, ok: res.ok };
      })
    ),
  ]);

  let scSoftErrors = 0;
  for (const outcome of scResults) {
    if (outcome.status !== 'fulfilled') {
      scSoftErrors += 1;
      continue;
    }
    const val = outcome.value;
    if (val.usedCredit) creditsUsed += 1;
    if (val.softError) scSoftErrors += 1;
    if (val.rawItems.length > 0) {
      const { tracks } = await extractAndUpsertAudioToSupabase(
        supabase,
        val.rawItems,
        [val.plan.query.toLowerCase(), 'dna_mix'],
        false,
        { nowIso, skipGenericOriginal: !includeOriginalAudio }
      );
      rememberAudioMeta(tracks);
      for (const track of tracks) {
        taggedIgTracks.push({
          ...track,
          source: 'instagram',
          dna_fit_reason: val.plan.fitTag,
        });
      }
    }
    if (val.parsedReels.length > 0) {
      // Non-blocking background Reel indexing so R2 thumbnail mirroring never delays audio delivery
      void upsertExtractedReelsZeroBna(supabase, val.parsedReels, {
        searchTags: [val.plan.query.toLowerCase()],
        nowIso,
        nowMs,
        deps,
      }).catch(() => undefined);
    }
  }

  for (const outcome of itunesResults) {
    if (outcome.status !== 'fulfilled') continue;
    const { plan, tracks } = outcome.value;
    if (tracks.length > 0) {
      for (const track of tracks) {
        taggedCatalogTracks.push({
          ...track,
          source: 'catalog',
          dna_fit_reason: plan.fitTag,
        });
      }
    }
  }

  if (taggedCatalogTracks.length > 0) {
    await upsertCatalogTracksToSupabase(supabase, taggedCatalogTracks);
  }

  // Merge with any cached DNA pool when refreshing so pagination grows smoothly
  const existingPool = cachedEntry?.tracks ?? [];
  const combinedRaw: GlobalAudioTrackRow[] = [
    ...taggedIgTracks,
    ...taggedCatalogTracks,
    ...existingPool,
  ];

  // If live queries returned sparse results, gently backfill from cached trending music tagged with DNA fallback
  if (combinedRaw.length < 12) {
    const { rows: cachedFallback } = await queryGlobalAudioCandidates(supabase, {
      sort: 'trending',
      limit: 80,
    });
    const fallbackTag = queries[0]?.fitTag || 'Creator DNA · Trending fit';
    for (const row of cachedFallback) {
      combinedRaw.push({
        ...row,
        dna_fit_reason: row.dna_fit_reason || fallbackTag,
      });
    }
    if (scSoftErrors > 0 && taggedIgTracks.length === 0) {
      warning =
        'Instagram search was busy for a few queries — blended your DNA mix with catalog and trending tracks.';
    }
  }

  const dedupedPool = normalizeAndDedupeSounds(annotateSavedFlag(combinedRaw, savedMap), {
    includeOriginalAudio,
    preserveSaved: false,
  });

  // Interleave Instagram matches first, then catalog tracks, preserving viral momentum inside each group
  const igGroup = sortAudioTracks(
    dedupedPool.filter((t) => getAudioTrackSource(t) === 'instagram'),
    'most_used',
    savedMap
  );
  const catalogGroup = dedupedPool.filter((t) => getAudioTrackSource(t) === 'catalog');
  const mergedPool: GlobalAudioTrackRow[] = [];
  let i = 0;
  let c = 0;
  while (i < igGroup.length || c < catalogGroup.length) {
    if (i < igGroup.length) mergedPool.push(igGroup[i++]);
    if (i < igGroup.length) mergedPool.push(igGroup[i++]);
    if (c < catalogGroup.length) mergedPool.push(catalogGroup[c++]);
  }

  if (dnaMixCache.size >= DNA_MIX_CACHE_MAX_ENTRIES) {
    const oldestKey = dnaMixCache.keys().next().value;
    if (oldestKey) dnaMixCache.delete(oldestKey);
  }
  dnaMixCache.set(cacheKey, {
    queries,
    tracks: mergedPool,
    dnaSummary,
    cachedAt: nowMs,
  });

  const available =
    excludeSet.size > 0
      ? mergedPool.filter((t) => !excludeSet.has(t.audio_id))
      : mergedPool;
  const startIdx = excludeSet.size > 0 ? 0 : (page - 1) * limit;
  const pageTracks = available.slice(startIdx, startIdx + limit);

  return {
    tracks: pageTracks,
    queries,
    dnaSignature,
    dnaSummary,
    fromCache: false,
    creditsUsed,
    has_more: startIdx + pageTracks.length < available.length,
    total_available: available.length,
    ...(warning ? { warning } : {}),
    telemetry: getScrapeCreatorsTelemetrySnapshot(),
  };
}

/**
 * `POST /api/audio/pull`
 * Pulls music/audio tracks via:
 * 1. Trending discovery (`/v1/instagram/reels/trending`, filtering out generic original voiceovers)
 * 2. Instagram Audio/Reel URL paste (`/v1/instagram/audio/reels` or `/v1/instagram/post`)
 * 3. Parallel text search: ScrapeCreators `/v2/instagram/reels/search` + free iTunes Search API
 *    (zero raw 404 errors, Instagram matches prioritized first, deduplicated cleanly).
 */
export async function pullAudioLibrary(
  params: PullAudioLibraryParams,
  deps?: ReelsServiceDependencies
): Promise<PullAudioLibraryResult> {
  const supabase = requireSupabase(deps);
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const rawMode = String(params.mode || 'search').trim().toLowerCase();
  let mode: AudioPullMode =
    rawMode === 'trending' ? 'trending' : rawMode === 'link' ? 'link' : 'search';

  const rawUrl = String(params.url || '').trim();
  const rawQuery = String(params.query || '').trim();
  const linkInput = rawUrl || rawQuery;
  const includeOriginalAudio = Boolean(params.includeOriginalAudio);

  // Auto-promote Instagram audio/reel URLs pasted into search
  if (mode === 'search' && linkInput) {
    const parsedLink = parseInstagramAudioOrReelInput(linkInput);
    if (parsedLink && (rawUrl || /instagram\.com/i.test(linkInput))) {
      mode = 'link';
    }
  }

  const savedMap = await fetchSavedAudioMap(supabase, params.userId);
  let creditsUsed = 0;

  if (mode === 'trending') {
    const pullPage = Math.max(1, Math.round(params.page ?? 1));
    const excludeSet = new Set(
      (Array.isArray(params.excludeIds) ? params.excludeIds : [])
        .map((id) => sanitizeAudioId(id))
        .filter(Boolean)
    );

    let rawItems: Record<string, unknown>[] = [];
    let parsedReels: ParsedScrapeCreatorsReel[] = [];
    let rotatedCatalogTracks: GlobalAudioTrackRow[] = [];
    let warning: string | undefined;

    if (pullPage === 1) {
      try {
        if (creditsUsed < MAX_AUDIO_PULL_CALLS) {
          creditsUsed += 1;
          const payload = await callScrapeCreatorsForSounds(
            '/v1/instagram/reels/trending?cache_max_age=7d',
            deps
          );
          rawItems = extractRawItemsFromScrapeCreatorsPayload(payload);
          parsedReels = parseScrapeCreatorsUserReelsPayload(payload, '', { strictVideoOnly: true });
        }
      } catch (err) {
        if (isScrapeCreators503Error(err)) {
          creditsUsed = Math.max(0, creditsUsed - 1);
          warning =
            'Instagram trending reels feed returned HTTP 503 (0 credits charged). Showing cached trending tracks.';
        } else if (isScrapeCreatorsSoftEmptyOr404Error(err) || isScrapeCreatorsTimeoutError(err)) {
          creditsUsed = Math.max(0, creditsUsed - 1);
          warning =
            'Instagram trending reels feed returned no fresh items right now. Showing cached trending tracks.';
        } else {
          throw err;
        }
      }
    } else {
      // Paginated live discovery (Page 2+): rotate trending seed queries in parallel (strict timeouts)
      const qLen = TRENDING_MUSIC_ROTATION_QUERIES.length;
      const scSeed = TRENDING_MUSIC_ROTATION_QUERIES[(pullPage - 2) % qLen];
      const itunesSeeds = [
        TRENDING_MUSIC_ROTATION_QUERIES[(pullPage - 2) % qLen],
        TRENDING_MUSIC_ROTATION_QUERIES[(pullPage - 1) % qLen],
      ];

      const [scOutcome, ...itunesOutcomes] = await Promise.allSettled([
        (async () => {
          const scPageNum = Math.floor((pullPage - 2) / qLen) + 1;
          const payload = await callScrapeCreatorsForSounds(
            `/v2/instagram/reels/search?query=${encodeURIComponent(scSeed)}&page=${scPageNum}&cache_max_age=7d`,
            deps
          );
          return {
            rawItems: extractRawItemsFromScrapeCreatorsPayload(payload),
            parsedReels: parseScrapeCreatorsUserReelsPayload(payload, '', {
              strictVideoOnly: true,
            }),
          };
        })(),
        ...itunesSeeds.map((seed) => searchItunesCatalogSongs(seed, { nowIso, nowMs, deps })),
      ]);

      if (scOutcome.status === 'fulfilled') {
        creditsUsed += 1;
        rawItems = scOutcome.value.rawItems;
        parsedReels = scOutcome.value.parsedReels;
      }

      for (const outcome of itunesOutcomes) {
        if (outcome.status === 'fulfilled' && outcome.value.tracks.length > 0) {
          rotatedCatalogTracks.push(...outcome.value.tracks);
        }
      }
    }

    // Harvest only real named music/reusable audio during trending ingestion (skip generic Original audio spam)
    const { tracks: harvestedTracks } = await extractAndUpsertAudioToSupabase(
      supabase,
      rawItems,
      ['trending'],
      true,
      { nowIso, skipGenericOriginal: true }
    );

    if (rotatedCatalogTracks.length > 0) {
      await upsertCatalogTracksToSupabase(supabase, rotatedCatalogTracks);
    }

    if (parsedReels.length > 0) {
      // Non-blocking background Reel indexing so R2 thumbnail mirroring never delays sounds response
      void upsertExtractedReelsZeroBna(supabase, parsedReels, {
        searchTags: ['trending'],
        nowIso,
        nowMs,
        deps,
      }).catch(() => undefined);
    }

    // Augment with high-performing cached non-original tracks on page 1 so Pull Trending is rich
    let pool: GlobalAudioTrackRow[] = [...harvestedTracks, ...rotatedCatalogTracks];
    if (pullPage === 1 && pool.length < 12) {
      const { rows: cachedRows } = await queryGlobalAudioCandidates(supabase, {
        sort: 'trending',
        limit: 120,
      });
      pool = [...pool, ...cachedRows];
    }

    const dedupedPool = normalizeAndDedupeSounds(annotateSavedFlag(pool, savedMap), {
      includeOriginalAudio,
      preserveSaved: false,
    });
    const unseenPool =
      excludeSet.size > 0
        ? dedupedPool.filter((t) => !excludeSet.has(t.audio_id))
        : dedupedPool;

    const cleanTrending = sortAudioTracks(unseenPool, 'trending', savedMap).slice(0, 40);

    return {
      mode: 'trending',
      tracks: cleanTrending,
      fromCache: false,
      creditsUsed,
      ...(warning ? { warning } : {}),
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  if (mode === 'link') {
    const parsedLink = parseInstagramAudioOrReelInput(linkInput);
    if (!parsedLink) {
      throw new Error(
        'Provide a valid Instagram Audio URL (/audio/<id>) or Reel URL (/reel/<shortcode>).'
      );
    }

    let rawItems: Record<string, unknown>[] = [];
    let parsedReels: ParsedScrapeCreatorsReel[] = [];
    let extraTags: string[] = [];
    let overrideAudioId: string | null = null;
    let warning: string | undefined;

    try {
      if (parsedLink.kind === 'audio') {
        overrideAudioId = parsedLink.audioId;
        extraTags = [`audio:${parsedLink.audioId}`];
        creditsUsed += 1;
        const payload = await callScrapeCreatorsForSounds(
          `/v1/instagram/audio/reels?audio_id=${encodeURIComponent(parsedLink.audioId)}&cache_max_age=7d`,
          deps
        );
        rawItems = extractRawItemsFromScrapeCreatorsPayload(payload);
        parsedReels = parseScrapeCreatorsUserReelsPayload(payload, '', { strictVideoOnly: true });
      } else {
        creditsUsed += 1;
        const payload = await callScrapeCreatorsForSounds(
          `/v1/instagram/post?url=${encodeURIComponent(parsedLink.canonicalUrl)}&cache_max_age=7d`,
          deps
        );
        rawItems = extractRawItemsFromScrapeCreatorsPayload(payload);
        const parsedPost = parseScrapeCreatorsPostPayload(payload, parsedLink.shortcode);
        if (parsedPost) {
          parsedReels = [parsedPost];
        }
      }
    } catch (err) {
      if (
        isScrapeCreatorsSoftEmptyOr404Error(err) ||
        isScrapeCreators503Error(err) ||
        isScrapeCreatorsTimeoutError(err)
      ) {
        creditsUsed = Math.max(0, creditsUsed - 1);
        warning =
          'No Instagram audio track could be extracted from that link right now. Double-check the URL or search by song title.';
      } else {
        throw err;
      }
    }

    const { tracks } = await extractAndUpsertAudioToSupabase(
      supabase,
      rawItems,
      extraTags,
      false,
      { nowIso }
    );

    if (parsedReels.length > 0) {
      await upsertExtractedReelsZeroBna(supabase, parsedReels, {
        searchTags: extraTags,
        overrideAudioId,
        nowIso,
        nowMs,
        deps,
      }).catch(() => undefined);
    }

    // Preserve explicit URL-pasted track even if it is an Original Audio clip
    const dedupedLinkTracks = normalizeAndDedupeSounds(annotateSavedFlag(tracks, savedMap), {
      includeOriginalAudio: true,
    });

    return {
      mode: 'link',
      tracks: dedupedLinkTracks,
      fromCache: false,
      creditsUsed,
      ...(warning ? { warning } : {}),
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  // mode === 'search'
  const tagKey = rawQuery.toLowerCase();
  if (!tagKey) {
    throw new Error('Provide a song, artist, or topic search query.');
  }

  // Check Supabase cache first (0 credits if >= 6 clean unique matching tracks and not forced)
  const { rows: cachedMatchesRaw } = await queryGlobalAudioCandidates(supabase, {
    q: tagKey,
    sort: 'most_used',
    limit: 80,
  });
  const cachedMatches = normalizeAndDedupeSounds(annotateSavedFlag(cachedMatchesRaw, savedMap), {
    includeOriginalAudio,
    preserveSaved: false,
  });

  if (cachedMatches.length >= 6 && !params.force) {
    recordScrapeCreatorsCacheHit(1);
    return {
      mode: 'search',
      tracks: sortAudioTracks(cachedMatches, 'most_used', savedMap).slice(0, 30),
      fromCache: true,
      creditsUsed: 0,
      cachedCount: cachedMatches.length,
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  // Parallel multi-source search:
  // 1) ScrapeCreators /v2/instagram/reels/search (never /v1/instagram/search/popular which 404s on song titles)
  // 2) Free iTunes Search API for universal song metadata + playable 30s .m4a previews
  const [igOutcome, itunesOutcome] = await Promise.allSettled([
    (async () => {
      if (creditsUsed >= MAX_AUDIO_PULL_CALLS) {
        return { rawItems: [] as Record<string, unknown>[], parsedReels: [] as ParsedScrapeCreatorsReel[], softEmpty: false, hardError: null as string | null, usedCredit: false };
      }
      try {
        const searchPayload = await callScrapeCreatorsForSounds(
          `/v2/instagram/reels/search?query=${encodeURIComponent(rawQuery)}&page=1&cache_max_age=7d`,
          deps
        );
        const searchRaw = extractRawItemsFromScrapeCreatorsPayload(searchPayload);
        const searchReels = parseScrapeCreatorsUserReelsPayload(searchPayload, '', {
          strictVideoOnly: true,
        });
        return {
          rawItems: searchRaw,
          parsedReels: searchReels,
          softEmpty: false,
          hardError: null as string | null,
          usedCredit: true,
        };
      } catch (err) {
        if (
          isScrapeCreatorsSoftEmptyOr404Error(err) ||
          isScrapeCreators503Error(err) ||
          isScrapeCreatorsTimeoutError(err)
        ) {
          return {
            rawItems: [] as Record<string, unknown>[],
            parsedReels: [] as ParsedScrapeCreatorsReel[],
            softEmpty: true,
            hardError: null as string | null,
            usedCredit: false,
          };
        }
        return {
          rawItems: [] as Record<string, unknown>[],
          parsedReels: [] as ParsedScrapeCreatorsReel[],
          softEmpty: false,
          hardError: err instanceof Error ? err.message : 'Instagram Reels search failed',
          usedCredit: false,
        };
      }
    })(),
    searchItunesCatalogSongs(rawQuery, { nowIso, nowMs, deps }),
  ]);

  let igRawItems: Record<string, unknown>[] = [];
  let igParsedReels: ParsedScrapeCreatorsReel[] = [];
  let igHardError: string | null = null;
  if (igOutcome.status === 'fulfilled') {
    igRawItems = igOutcome.value.rawItems;
    igParsedReels = igOutcome.value.parsedReels;
    igHardError = igOutcome.value.hardError;
    if (igOutcome.value.usedCredit) {
      creditsUsed += 1;
    }
  } else {
    igHardError =
      igOutcome.reason instanceof Error ? igOutcome.reason.message : 'Instagram search failed';
  }

  let catalogTracks: GlobalAudioTrackRow[] = [];
  let itunesHardError: string | null = null;
  if (itunesOutcome.status === 'fulfilled') {
    catalogTracks = itunesOutcome.value.tracks;
    if (!itunesOutcome.value.ok) {
      itunesHardError = itunesOutcome.value.error || 'Catalog search failed';
    }
  } else {
    itunesHardError =
      itunesOutcome.reason instanceof Error ? itunesOutcome.reason.message : 'Catalog search failed';
  }

  // Only surface an error if BOTH upstream providers failed due to a hard outage and cache is empty
  if (igHardError && itunesHardError && cachedMatches.length === 0) {
    throw new Error('Audio search services are temporarily unreachable. Please try again shortly.');
  }

  const { tracks: upsertedIgTracks } = await extractAndUpsertAudioToSupabase(
    supabase,
    igRawItems,
    [tagKey],
    false,
    { nowIso }
  );

  if (igParsedReels.length > 0) {
    // Non-blocking background Reel indexing so R2 thumbnail mirroring never delays audio search results
    void upsertExtractedReelsZeroBna(supabase, igParsedReels, {
      searchTags: [tagKey],
      nowIso,
      nowMs,
      deps,
    }).catch(() => undefined);
  }

  if (catalogTracks.length > 0) {
    await upsertCatalogTracksToSupabase(supabase, catalogTracks);
  }

  // Prioritize Instagram-verified matches first, followed by deduplicated iTunes catalog matches
  const igCombined = [
    ...upsertedIgTracks.map((t) => ({ ...t, source: 'instagram' as const })),
    ...cachedMatches.filter((c) => getAudioTrackSource(c) === 'instagram'),
  ];
  const catalogCombined = [
    ...catalogTracks,
    ...cachedMatches.filter((c) => getAudioTrackSource(c) === 'catalog'),
  ];

  const dedupedAll = normalizeAndDedupeSounds(
    annotateSavedFlag([...igCombined, ...catalogCombined], savedMap),
    {
      includeOriginalAudio,
      preserveSaved: false,
    }
  );

  const igMatched = dedupedAll.filter((t) => getAudioTrackSource(t) === 'instagram');
  const catalogMatched = dedupedAll.filter((t) => getAudioTrackSource(t) === 'catalog');

  // Keep Instagram tracks matching the query text ahead of broader topical Reel tracks,
  // then follow with exact iTunes catalog song matches
  const igDirectQueryHits = sortAudioTracks(
    igMatched.filter((t) => matchesAudioSearchQuery(t, tagKey)),
    'most_used',
    savedMap
  );
  const igRelatedHits = sortAudioTracks(
    igMatched.filter((t) => !matchesAudioSearchQuery(t, tagKey)),
    'most_used',
    savedMap
  );

  const finalTracks = [...igDirectQueryHits, ...catalogMatched, ...igRelatedHits].slice(0, 30);

  return {
    mode: 'search',
    tracks: finalTracks,
    fromCache: false,
    creditsUsed,
    cachedCount: cachedMatches.length,
    telemetry: getScrapeCreatorsTelemetrySnapshot(),
  };
}

/**
 * `POST /api/audio/:audio_id/save` (and `DELETE /api/audio/:audio_id/save`)
 * Toggles (or explicitly sets) bookmark status for `(user_id, audio_id)` inside `public.user_saved_audio`.
 * Avoids passing explicit `created_at` columns so schema defaults and stale PostgREST caches never fail.
 */
export async function toggleUserSavedAudio(
  params: { userId: string; audioId: string; saved?: boolean },
  deps?: ReelsServiceDependencies
): Promise<{ saved: boolean; audio_id: string; track?: GlobalAudioTrackRow | null }> {
  const supabase = requireSupabase(deps);
  const cleanUid = String(params.userId || '').trim();
  if (!cleanUid) {
    throw new Error('Authentication required to save audio tracks.');
  }
  const cleanAudioId = sanitizeAudioId(params.audioId);
  if (!cleanAudioId) {
    throw new Error('Invalid Instagram audio_id.');
  }

  const { data: existing, error: readErr } = await supabase
    .from('user_saved_audio')
    .select('audio_id')
    .eq('user_id', cleanUid)
    .eq('audio_id', cleanAudioId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`Supabase read user_saved_audio failed: ${readErr.message}`);
  }

  const shouldRemove =
    params.saved === false || (params.saved === undefined && Boolean(existing));

  if (shouldRemove) {
    const { error: delErr } = await supabase
      .from('user_saved_audio')
      .delete()
      .eq('user_id', cleanUid)
      .eq('audio_id', cleanAudioId);
    if (delErr) {
      throw new Error(`Supabase delete user_saved_audio failed: ${delErr.message}`);
    }
    return { saved: false, audio_id: cleanAudioId };
  }

  // Ensure any ephemeral iTunes/catalog track is materialized in `global_audio_tracks`
  // so `GET /api/audio/library?sort=saved` always joins & renders it cleanly.
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const rememberedTrack = getRememberedCatalogTrack(cleanAudioId, nowMs);
  if (rememberedTrack) {
    try {
      await supabase
        .from('global_audio_tracks')
        .upsert(rememberedTrack, { onConflict: 'audio_id' });
    } catch {
      // Non-fatal: continue saving bookmark even if catalog upsert fails
    }
  }

  if (!existing) {
    const rowPayload = { user_id: cleanUid, audio_id: cleanAudioId };
    let { error: insErr } = await supabase
      .from('user_saved_audio')
      .upsert(rowPayload, { onConflict: 'user_id,audio_id' });

    if (insErr) {
      const msg = (insErr.message || '').toLowerCase();
      const code = String((insErr as { code?: string }).code || '');
      if (
        code === '42P10' ||
        msg.includes('on conflict') ||
        msg.includes('unique or exclusion constraint')
      ) {
        const insertRes = await supabase.from('user_saved_audio').insert(rowPayload);
        insErr = insertRes.error;
      }
    }

    if (insErr) {
      const code = String((insErr as { code?: string }).code || '');
      const msg = (insErr.message || '').toLowerCase();
      // Duplicate primary/unique key means the row is already saved — treat as success
      if (code !== '23505' && !msg.includes('duplicate key')) {
        throw new Error(`Supabase save user_saved_audio failed: ${insErr.message}`);
      }
    }
  }

  let savedTrack: GlobalAudioTrackRow | null = null;
  try {
    const { data: trackRow } = await supabase
      .from('global_audio_tracks')
      .select('*')
      .eq('audio_id', cleanAudioId)
      .maybeSingle();
    if (trackRow) {
      savedTrack = {
        ...(trackRow as GlobalAudioTrackRow),
        is_saved: true,
      };
    } else if (rememberedTrack) {
      savedTrack = { ...rememberedTrack, is_saved: true };
    }
  } catch {
    if (rememberedTrack) {
      savedTrack = { ...rememberedTrack, is_saved: true };
    }
  }

  return {
    saved: true,
    audio_id: cleanAudioId,
    ...(savedTrack ? { track: savedTrack } : {}),
  };
}

/**
 * `GET /api/audio/:audio_id/reels`
 * Returns Reels using `:audio_id`. Checks Supabase `global_reels` first (`>= 4` -> 0 credits),
 * otherwise calls ScrapeCreators `/v1/instagram/audio/reels?audio_id=...&cache_max_age=7d` once.
 */
export async function getAudioTrackReels(
  params: { userId?: string | null; audioId: string },
  deps?: ReelsServiceDependencies
): Promise<AudioTrackReelsResult> {
  const supabase = requireSupabase(deps);
  const cleanAudioId = sanitizeAudioId(params.audioId);
  if (!cleanAudioId) {
    throw new Error('Invalid Instagram audio_id.');
  }

  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const savedMap = await fetchSavedAudioMap(supabase, params.userId);

  const { data: trackRaw } = await supabase
    .from('global_audio_tracks')
    .select('*')
    .eq('audio_id', cleanAudioId)
    .maybeSingle();
  let track =
    (trackRaw as GlobalAudioTrackRow | null) ??
    getRememberedCatalogTrack(cleanAudioId, nowMs) ??
    null;

  let cachedReels: GlobalReelRow[] = [];
  try {
    const { data: reelsRaw, error: reelsErr } = await supabase
      .from('global_reels')
      .select('*')
      .eq('audio_id', cleanAudioId)
      .order('views', { ascending: false, nullsFirst: false })
      .limit(30);
    if (!reelsErr && Array.isArray(reelsRaw)) {
      cachedReels = (reelsRaw as GlobalReelRow[]).filter((r) => r.media_unavailable !== true);
    }
  } catch {
    cachedReels = [];
  }

  const formatReel = (r: GlobalReelRow): GlobalReelRow => ({
    ...r,
    ...(!r.thumb_r2_url
      ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
      : {}),
  });

  if (cachedReels.length >= 4) {
    recordScrapeCreatorsCacheHit(1);
    return {
      track: track ? annotateSavedFlag([track], savedMap)[0] : null,
      reels: cachedReels.map(formatReel),
      fromCache: true,
      creditsUsed: 0,
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  let creditsUsed = 0;
  let warning: string | undefined;
  let liveSavedReels: GlobalReelRow[] = [];

  try {
    if (isCatalogAudioId(cleanAudioId)) {
      // For iTunes catalog tracks, search Instagram Reels on demand using "title artist"
      const queryPhrase = track ? `${track.title} ${track.artist}`.trim() : '';
      if (queryPhrase) {
        creditsUsed = 1;
        const payload = await callScrapeCreatorsForSounds(
          `/v2/instagram/reels/search?query=${encodeURIComponent(queryPhrase)}&page=1&cache_max_age=7d`,
          deps
        );
        const parsedReels = parseScrapeCreatorsUserReelsPayload(payload, '', {
          strictVideoOnly: true,
        });
        if (parsedReels.length > 0) {
          liveSavedReels = await upsertExtractedReelsZeroBna(supabase, parsedReels, {
            searchTags: [queryPhrase.toLowerCase()],
            overrideAudioId: cleanAudioId,
            nowIso,
            nowMs,
            deps,
          });
        }
      }
    } else {
      creditsUsed = 1;
      const payload = await callScrapeCreatorsForSounds(
        `/v1/instagram/audio/reels?audio_id=${encodeURIComponent(cleanAudioId)}&cache_max_age=7d`,
        deps
      );
      const rawItems = extractRawItemsFromScrapeCreatorsPayload(payload);
      const { tracks: updatedTracks } = await extractAndUpsertAudioToSupabase(
        supabase,
        rawItems,
        [`audio:${cleanAudioId}`],
        false,
        { nowIso }
      );
      const matchingTrack =
        updatedTracks.find((t) => t.audio_id === cleanAudioId) ?? updatedTracks[0] ?? null;
      if (matchingTrack) {
        track = matchingTrack;
      }

      const parsedReels = parseScrapeCreatorsUserReelsPayload(payload, '', {
        strictVideoOnly: true,
      });
      if (parsedReels.length > 0) {
        liveSavedReels = await upsertExtractedReelsZeroBna(supabase, parsedReels, {
          searchTags: [`audio:${cleanAudioId}`],
          overrideAudioId: cleanAudioId,
          nowIso,
          nowMs,
          deps,
        });
      }
    }
  } catch (err) {
    if (isScrapeCreators503Error(err)) {
      creditsUsed = 0;
      warning = 'Instagram audio reels endpoint temporarily returned HTTP 503 (0 credits charged).';
    } else if (isScrapeCreatorsSoftEmptyOr404Error(err) || isScrapeCreatorsTimeoutError(err)) {
      creditsUsed = 0;
      warning = 'No public Instagram Reels found for this track yet.';
    } else if (cachedReels.length === 0 && !track) {
      throw err;
    } else {
      creditsUsed = 0;
      warning = err instanceof Error ? err.message : 'Unable to refresh live reels for this track.';
    }
  }

  const mergedByCode = new Map<string, GlobalReelRow>();
  for (const r of liveSavedReels) mergedByCode.set(r.shortcode, r);
  for (const r of cachedReels) {
    if (!mergedByCode.has(r.shortcode)) mergedByCode.set(r.shortcode, formatReel(r));
  }

  const sortedReels = Array.from(mergedByCode.values()).sort(
    (a, b) => (b.views || 0) - (a.views || 0)
  );

  return {
    track: track ? annotateSavedFlag([track], savedMap)[0] : null,
    reels: sortedReels.slice(0, 30),
    fromCache: false,
    creditsUsed,
    ...(warning ? { warning } : {}),
    telemetry: getScrapeCreatorsTelemetrySnapshot(),
  };
}

/**
 * Resolves a playable/downloadable audio stream URL for `audio_id` with R2 priority
 * and a 1-time self-healing refresh (`cache_max_age=7d`) when `audio_stream_url` is missing or expired.
 */
export async function resolveAudioStreamSource(
  audioId: string,
  opts?: { forceRefresh?: boolean },
  deps?: ReelsServiceDependencies
): Promise<ResolvedAudioStreamSource | null> {
  const supabase = requireSupabase(deps);
  const cleanAudioId = sanitizeAudioId(audioId);
  if (!cleanAudioId) return null;
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();

  const { data: trackRaw, error } = await supabase
    .from('global_audio_tracks')
    .select('*')
    .eq('audio_id', cleanAudioId)
    .maybeSingle();

  const track =
    (!error && trackRaw ? (trackRaw as GlobalAudioTrackRow) : null) ??
    getRememberedCatalogTrack(cleanAudioId, nowMs);

  if (!track) {
    return null;
  }

  // 1. Always prefer permanent R2 audio URL when available (0 SC credits)
  if (track.r2_audio_url && track.r2_audio_url.trim()) {
    return {
      mode: 'r2',
      streamUrl: track.r2_audio_url.trim(),
      track,
      refreshed: false,
    };
  }

  // 2. Serve cached audio_stream_url (and always directly for iTunes catalog tracks)
  if (
    track.audio_stream_url &&
    track.audio_stream_url.trim() &&
    (!opts?.forceRefresh || isCatalogAudioId(cleanAudioId))
  ) {
    return {
      mode: 'upstream',
      streamUrl: track.audio_stream_url.trim(),
      track,
      refreshed: false,
    };
  }

  if (isCatalogAudioId(cleanAudioId)) {
    return null;
  }

  // 3. Self-heal ONCE via sample_reel_shortcode post OR /v1/instagram/audio/reels (`cache_max_age=7d`)
  const nowIso = new Date(nowMs).toISOString();
  let refreshedPayload: unknown = null;
  try {
    if (track.sample_reel_shortcode) {
      const permalink = buildCanonicalReelPermalink(track.sample_reel_shortcode);
      refreshedPayload = await callScrapeCreatorsForSounds(
        `/v1/instagram/post?url=${encodeURIComponent(permalink)}&cache_max_age=7d`,
        deps
      );
    } else {
      refreshedPayload = await callScrapeCreatorsForSounds(
        `/v1/instagram/audio/reels?audio_id=${encodeURIComponent(cleanAudioId)}&cache_max_age=7d`,
        deps
      );
    }
  } catch {
    return null;
  }

  const rawItems = extractRawItemsFromScrapeCreatorsPayload(refreshedPayload);
  let refreshedUrl: string | null = null;
  for (const raw of rawItems) {
    const candidate = extractAudioFromRawReel(raw);
    if (!candidate?.audio_stream_url) continue;
    if (candidate.audio_id === cleanAudioId) {
      refreshedUrl = candidate.audio_stream_url;
      break;
    }
    if (!refreshedUrl) refreshedUrl = candidate.audio_stream_url;
  }

  // Also allow passive extraction to refresh metadata cleanly
  await extractAndUpsertAudioToSupabase(supabase, rawItems, [], false, { nowIso }).catch(
    () => undefined
  );

  if (!refreshedUrl) {
    return null;
  }

  // Ensure the exact requested `cleanAudioId` row stores the fresh `audio_stream_url` + `last_refreshed_at`
  const updatedTrack: GlobalAudioTrackRow = {
    ...track,
    audio_stream_url: refreshedUrl,
    last_refreshed_at: nowIso,
    updated_at: nowIso,
  };
  try {
    await supabase
      .from('global_audio_tracks')
      .update({
        audio_stream_url: refreshedUrl,
        last_refreshed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('audio_id', cleanAudioId);
  } catch {
    // Non-fatal metadata update failure
  }

  return {
    mode: 'upstream',
    streamUrl: refreshedUrl,
    track: updatedTrack,
    refreshed: true,
  };
}

const ITUNES_FALLBACK_CACHE_TTL_MS = 30 * 60 * 1000;
const ITUNES_FALLBACK_CACHE_MAX_ENTRIES = 1_000;
const AUDIO_CANDIDATE_PROBE_TIMEOUT_MS = 5_000;

interface CachedItunesFallbackEntry {
  previewUrl: string;
  matchedTitle: string;
  matchedArtist: string;
  expiresAt: number;
}

const itunesFallbackPreviewCache = new Map<string, CachedItunesFallbackEntry>();

export function isAllowedAudioMediaHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!clean) return false;
  if (isAllowedMediaSourceHost(clean)) return true;
  if (
    clean === 'itunes.apple.com' ||
    clean.endsWith('.itunes.apple.com') ||
    clean === 'mzstatic.com' ||
    clean.endsWith('.mzstatic.com')
  ) {
    return true;
  }
  try {
    const r2Base = getR2Config().publicBaseUrl;
    if (r2Base) {
      const r2Host = new URL(r2Base).hostname.trim().toLowerCase().replace(/\.$/, '');
      if (r2Host && clean === r2Host) return true;
    }
  } catch {
    // ignore invalid R2_PUBLIC_BASE_URL
  }
  return false;
}

export function isValidPlayableAudioContentType(contentType: string | null | undefined): boolean {
  const normalized = String(contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!normalized) return false;
  return (
    normalized.startsWith('audio/') ||
    normalized === 'video/mp4' ||
    normalized === 'application/octet-stream'
  );
}

/**
 * Extracts `trackId` (and optional `title`/`artist` query hints) from a relative same-origin
 * audio route such as `/api/audio/:id/stream` or `/api/audio/:id/download`.
 */
export function extractAudioTrackFromRelativePath(rawUrl: string | null | undefined): {
  isRelativeAudioPath: boolean;
  trackId: string | null;
  titleHint: string;
  artistHint: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || !trimmed.startsWith('/')) {
    return { isRelativeAudioPath: false, trackId: null, titleHint: '', artistHint: '' };
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    const match = parsed.pathname.match(/^\/api\/audio\/([^/?#]+)\/(stream|download)\/?$/i);
    if (!match) {
      return { isRelativeAudioPath: true, trackId: null, titleHint: '', artistHint: '' };
    }
    const decodedId = decodeURIComponent(match[1]);
    return {
      isRelativeAudioPath: true,
      trackId: sanitizeAudioId(decodedId),
      titleHint: (parsed.searchParams.get('title') || '').trim(),
      artistHint: (parsed.searchParams.get('artist') || '').trim(),
    };
  } catch {
    return { isRelativeAudioPath: true, trackId: null, titleHint: '', artistHint: '' };
  }
}

/**
 * Strips featured artist credits, bracketed tags, and remaster/version suffixes
 * for a clean secondary iTunes search query when the full `title + artist` query yields 0 matches.
 */
export function cleanAudioTitleForFallbackSearch(rawTitle: string): string {
  return String(rawTitle || '')
    .replace(/\((?:feat\.?|ft\.?|featuring|with)\b[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\s*[-–—]\s*(?:remaster(?:ed)?|radio edit|single version|album version|original mix|clean|explicit|slowed|sped up|reverb|instrumental|acoustic|live|deluxe|bonus track).*$/i,
      ' '
    )
    .replace(/\([^)]*(?:remaster|edit|mix|version|slowed|sped up|reverb|explicit|clean)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAudioLookupToken(raw: string | null | undefined): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPlaceholderArtistName(artist: string): boolean {
  const norm = normalizeAudioLookupToken(artist);
  return !norm || norm === 'unknown artist' || norm === 'original audio' || norm === 'unknown';
}

function scoreItunesPreviewCandidate(
  item: ItunesSearchSongItem,
  targetTitle: string,
  targetArtist: string
): number {
  const preview = typeof item.previewUrl === 'string' ? item.previewUrl.trim() : '';
  if (!preview) return -1;
  try {
    const parsed = new URL(preview);
    if (parsed.protocol !== 'https:' || !isAllowedAudioMediaHost(parsed.hostname)) {
      return -1;
    }
  } catch {
    return -1;
  }

  let score = 10;
  if (/\.m4a(\?|$)/i.test(preview)) score += 5;

  const normTargetTitle = normalizeAudioLookupToken(targetTitle);
  const normCleanTitle = normalizeAudioLookupToken(cleanAudioTitleForFallbackSearch(targetTitle));
  const normTargetArtist = isPlaceholderArtistName(targetArtist)
    ? ''
    : normalizeAudioLookupToken(targetArtist);
  const candTitle = normalizeAudioLookupToken(item.trackName);
  const candArtist = normalizeAudioLookupToken(item.artistName);

  if (normTargetTitle && candTitle === normTargetTitle) score += 40;
  else if (normCleanTitle && candTitle === normCleanTitle) score += 35;
  else if (normCleanTitle && (candTitle.includes(normCleanTitle) || normCleanTitle.includes(candTitle))) {
    score += 22;
  }

  if (normTargetArtist && candArtist) {
    if (candArtist === normTargetArtist) score += 30;
    else if (candArtist.includes(normTargetArtist) || normTargetArtist.includes(candArtist)) {
      score += 18;
    } else {
      const artistWords = normTargetArtist.split(' ').filter((w) => w.length >= 3);
      if (artistWords.some((w) => candArtist.includes(w))) {
        score += 10;
      }
    }
  }

  return score;
}

async function queryItunesPreviewFallback(
  title: string,
  artist: string,
  opts?: { nowMs?: number; fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<{ previewUrl: string; matchedTitle: string; matchedArtist: string; fromCache: boolean } | null> {
  const cleanTitleInput = String(title || '').trim();
  const cleanArtistInput = isPlaceholderArtistName(artist) ? '' : String(artist || '').trim();
  if (!cleanTitleInput && !cleanArtistInput) return null;

  const nowMs = opts?.nowMs ?? Date.now();
  const cacheKey = `${normalizeAudioLookupToken(cleanTitleInput)}::${normalizeAudioLookupToken(cleanArtistInput)}`;
  const cached = itunesFallbackPreviewCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return {
      previewUrl: cached.previewUrl,
      matchedTitle: cached.matchedTitle,
      matchedArtist: cached.matchedArtist,
      fromCache: true,
    };
  }
  if (cached) {
    itunesFallbackPreviewCache.delete(cacheKey);
  }

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? ITUNES_FETCH_TIMEOUT_MS;

  const runSearchOnce = async (term: string): Promise<ItunesSearchSongItem[]> => {
    const trimmedTerm = term.trim();
    if (!trimmedTerm) return [];
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`iTunes fallback timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    try {
      const url = `${ITUNES_SEARCH_BASE_URL}?term=${encodeURIComponent(trimmedTerm)}&media=music&entity=song&limit=5`;
      const resp = await Promise.race([
        fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }),
        timeoutPromise,
      ]);
      if (!resp.ok) return [];
      const data = (await resp.json().catch(() => ({}))) as {
        results?: ItunesSearchSongItem[];
      };
      return Array.isArray(data.results) ? data.results : [];
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const primaryTerm = [cleanTitleInput, cleanArtistInput].filter(Boolean).join(' ').trim();
  let items = await runSearchOnce(primaryTerm);

  const pickBest = (candidates: readonly ItunesSearchSongItem[]) => {
    let best: { item: ItunesSearchSongItem; score: number } | null = null;
    for (const item of candidates) {
      const score = scoreItunesPreviewCandidate(item, cleanTitleInput, cleanArtistInput);
      if (score < 0) continue;
      if (!best || score > best.score) {
        best = { item, score };
      }
    }
    return best?.item ?? null;
  };

  let winner = pickBest(items);

  // If 0 usable matches, retry ONCE with cleaned title (stripping `(feat. ...)`, `[...]`, `- Remastered`)
  if (!winner && cleanTitleInput) {
    const cleanedTitleOnly = cleanAudioTitleForFallbackSearch(cleanTitleInput);
    if (cleanedTitleOnly && cleanedTitleOnly.toLowerCase() !== primaryTerm.toLowerCase()) {
      items = await runSearchOnce(cleanedTitleOnly);
      winner = pickBest(items);
    }
  }

  if (!winner || !winner.previewUrl) return null;

  const entry: CachedItunesFallbackEntry = {
    previewUrl: winner.previewUrl.trim(),
    matchedTitle: String(winner.trackName || cleanTitleInput).trim(),
    matchedArtist: String(winner.artistName || cleanArtistInput).trim(),
    expiresAt: nowMs + ITUNES_FALLBACK_CACHE_TTL_MS,
  };

  if (
    !itunesFallbackPreviewCache.has(cacheKey) &&
    itunesFallbackPreviewCache.size >= ITUNES_FALLBACK_CACHE_MAX_ENTRIES
  ) {
    const oldest = itunesFallbackPreviewCache.keys().next().value;
    if (oldest) itunesFallbackPreviewCache.delete(oldest);
  }
  itunesFallbackPreviewCache.set(cacheKey, entry);

  return {
    previewUrl: entry.previewUrl,
    matchedTitle: entry.matchedTitle,
    matchedArtist: entry.matchedArtist,
    fromCache: false,
  };
}

export interface ResolvePlayableAudioSourceInput {
  trackId?: string | null;
  url?: string | null;
  title?: string | null;
  artist?: string | null;
  rangeHeader?: string | null;
  forceRefresh?: boolean;
}

export interface ResolvedPlayableAudioResult {
  response: globalThis.Response;
  sourceUrl: string;
  sourceKind: 'r2' | 'stored' | 'direct_url' | 'itunes_fallback';
  trackId: string | null;
  title: string;
  artist: string;
  track: GlobalAudioTrackRow | null;
}

export interface ResolvePlayableAudioDeps extends ReelsServiceDependencies {
  safeFetchImpl?: typeof safeFetchPublicUrl;
  itunesFetchImpl?: typeof fetch;
  probeTimeoutMs?: number;
  itunesTimeoutMs?: number;
}

/**
 * Shared audio stream/trim resolver used by BOTH `GET /api/audio/:id/stream` (and `/download`)
 * and `GET /api/sounds/audio-proxy`:
 * 1. Extracts `trackId` cleanly if `url` is a relative same-origin path (`/api/audio/:id/stream`).
 * 2. Looks up `global_audio_tracks` by `trackId` (if present) for `r2_audio_url`, `preview_url`,
 *    `audio_stream_url` / `audio_url`, `title`, and `artist`.
 * 3. Probes stored R2 -> stored preview/stream URL -> explicit safe external `url` (`5000ms` timeout),
 *    strictly rejecting non-2xx AND rejecting HTML/JSON responses whose Content-Type is not
 *    `audio/*`, `video/mp4`, or `application/octet-stream`.
 * 4. If missing, expired (`403`/`404`/`410`), timed out, or non-audio: automatically falls back
 *    to iTunes Search API (`4500ms` timeout, 30-min memory cache, single cleaned-title retry, and
 *    opportunistic DB persistence of valid `audio_stream_url`) and returns the live audio Response.
 */
export async function resolvePlayableAudioSource(
  input: ResolvePlayableAudioSourceInput,
  deps?: ResolvePlayableAudioDeps
): Promise<ResolvedPlayableAudioResult | null> {
  const nowMs = deps?.nowMs ? deps.nowMs() : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const safeFetch = deps?.safeFetchImpl ?? safeFetchPublicUrl;
  const probeTimeoutMs = deps?.probeTimeoutMs ?? AUDIO_CANDIDATE_PROBE_TIMEOUT_MS;
  const itunesTimeoutMs = deps?.itunesTimeoutMs ?? ITUNES_FETCH_TIMEOUT_MS;

  const rawUrl = String(input.url || '').trim();
  const relInfo = extractAudioTrackFromRelativePath(rawUrl);

  const resolvedTrackId =
    sanitizeAudioId(input.trackId) || relInfo.trackId || null;

  let track: GlobalAudioTrackRow | null = null;
  let supabase: SupabaseClient | null = null;
  if (resolvedTrackId) {
    try {
      supabase = requireSupabase(deps);
      const { data: trackRaw, error } = await supabase
        .from('global_audio_tracks')
        .select('*')
        .eq('audio_id', resolvedTrackId)
        .maybeSingle();
      if (!error && trackRaw) {
        track = trackRaw as GlobalAudioTrackRow;
      }
    } catch {
      // Allow fallback via metadata hints even if Supabase is unavailable or track is ephemeral
    }
    if (!track) {
      track = getRememberedCatalogTrack(resolvedTrackId, nowMs);
    }
  }

  const effectiveTitle =
    String(input.title || '').trim() ||
    relInfo.titleHint ||
    String(track?.title || '').trim();
  const effectiveArtist =
    String(input.artist || '').trim() ||
    relInfo.artistHint ||
    String(track?.artist || '').trim();

  const rawRange = String(input.rangeHeader || '').trim();
  const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';

  const buildUpstreamHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    if (safeRange) headers.Range = safeRange;
    return headers;
  };

  const candidates: Array<{ url: string; kind: 'r2' | 'stored' | 'direct_url' }> = [];
  const seenUrls = new Set<string>();
  const addCandidate = (candidateUrl: unknown, kind: 'r2' | 'stored' | 'direct_url') => {
    if (typeof candidateUrl !== 'string') return;
    const trimmed = candidateUrl.trim();
    if (!trimmed || trimmed.startsWith('/') || seenUrls.has(trimmed)) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
      if (!isAllowedAudioMediaHost(parsed.hostname)) return;
      seenUrls.add(trimmed);
      candidates.push({ url: parsed.toString(), kind });
    } catch {
      // ignore invalid URLs
    }
  };

  const trackRecord = track as (GlobalAudioTrackRow & {
    preview_url?: string | null;
    audio_url?: string | null;
  }) | null;

  if (trackRecord && !input.forceRefresh) {
    addCandidate(trackRecord.r2_audio_url, 'r2');
    addCandidate(trackRecord.preview_url, 'stored');
    addCandidate(trackRecord.audio_stream_url, 'stored');
    addCandidate(trackRecord.audio_url, 'stored');
  } else if (trackRecord && input.forceRefresh) {
    // On explicit forceRefresh, still keep permanent R2 or iTunes preview URLs
    addCandidate(trackRecord.r2_audio_url, 'r2');
    if (
      trackRecord.audio_stream_url &&
      /(?:itunes\.apple\.com|mzstatic\.com)/i.test(trackRecord.audio_stream_url)
    ) {
      addCandidate(trackRecord.audio_stream_url, 'stored');
    }
  }

  if (rawUrl && !relInfo.isRelativeAudioPath) {
    addCandidate(rawUrl, 'direct_url');
  }

  const probeCandidate = async (
    candidateUrl: string,
    timeoutMs = probeTimeoutMs
  ): Promise<globalThis.Response | null> => {
    try {
      const { response } = await safeFetch(candidateUrl, {
        method: 'GET',
        headers: buildUpstreamHeaders(),
        maxRedirects: 5,
        timeoutMs,
        allowedHostCheck: isAllowedAudioMediaHost,
        dnsLookup: deps?.dnsLookup,
      });

      const isOkStatus = response.status === 206 || (response.status >= 200 && response.status < 300);
      if (!isOkStatus || !isValidPlayableAudioContentType(response.headers.get('content-type'))) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        return null;
      }

      const contentLength = response.headers.get('content-length');
      const parsedLen = contentLength ? Number(contentLength) : 0;
      if (Number.isFinite(parsedLen) && parsedLen > 35 * 1024 * 1024) {
        try {
          await response.body?.cancel();
        } catch {
          // ignore
        }
        return null;
      }

      return response;
    } catch {
      return null;
    }
  };

  for (const candidate of candidates) {
    const resp = await probeCandidate(candidate.url, probeTimeoutMs);
    if (resp) {
      return {
        response: resp,
        sourceUrl: candidate.url,
        sourceKind: candidate.kind,
        trackId: resolvedTrackId,
        title: effectiveTitle || 'Audio Track',
        artist: effectiveArtist || 'Unknown Artist',
        track,
      };
    }
  }

  // Automatic iTunes Search API fallback when stored/Instagram audio URLs are missing, expired, or non-audio
  if (effectiveTitle) {
    const fallback = await queryItunesPreviewFallback(effectiveTitle, effectiveArtist, {
      nowMs,
      fetchImpl: deps?.itunesFetchImpl ?? deps?.fetchImpl,
      timeoutMs: itunesTimeoutMs,
    });

    if (fallback?.previewUrl) {
      const fallbackResp = await probeCandidate(fallback.previewUrl, Math.max(probeTimeoutMs, 8_000));
      if (fallbackResp) {
        // Opportunistically persist valid iTunes preview URL back to global_audio_tracks when safe
        if (supabase && resolvedTrackId && track && !track.r2_audio_url) {
          const persistWork = Promise.resolve(
            supabase
              .from('global_audio_tracks')
              .update({
                audio_stream_url: fallback.previewUrl,
                last_refreshed_at: nowIso,
                updated_at: nowIso,
              })
              .eq('audio_id', resolvedTrackId)
          ).catch(() => undefined);
          if (deps?.skipBackgroundWorkers) {
            await persistWork;
          } else {
            void persistWork;
          }
        }

        return {
          response: fallbackResp,
          sourceUrl: fallback.previewUrl,
          sourceKind: 'itunes_fallback',
          trackId: resolvedTrackId,
          title: effectiveTitle || fallback.matchedTitle,
          artist: effectiveArtist || fallback.matchedArtist,
          track: track
            ? { ...track, audio_stream_url: fallback.previewUrl, last_refreshed_at: nowIso }
            : null,
        };
      }
    }
  }

  return null;
}
