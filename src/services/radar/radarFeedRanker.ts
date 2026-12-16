import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
} from '../../../server/scrapeCreatorsPool.ts';
import type { CreatorDnaRadarInput } from '../../../server/services/videoRadarQueryPlanner.ts';
import {
  classifyReelVideoFormat,
  normalizeVideoRadarFormat,
  reelMatchesVideoFormat,
  type VideoRadarFormatFilter,
  type VideoRadarFormatId,
} from '../../utils/videoRadarFormats.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import {
  enqueueReelsForBackgroundR2Mirror,
  getSupabaseAdminClient,
  normalizeInstagramHandle,
  type GlobalReelRow,
  type ReelsFeedSortBy,
} from '../reelsDatabaseService.ts';
import {
  normalizeVideoRadarScope,
  resolveAndCacheDnaRadarPlan,
  type DnaRadarPlan,
  type VideoRadarScope,
} from './dnaRadarPlanner.ts';
import {
  loadUserSeenVideoIds,
  normalizeRadarVideoId,
  recordUserSeenVideoIds,
} from './radarSeenService.ts';
import {
  executeHybridRadarScout,
  triggerBackgroundRadarScout,
  type RadarScoutChannel,
  type RadarScoutDependencies,
  type RadarScoutReelRow,
  type RadarScoutResult,
} from './radarScoutWorker.ts';
import {
  computeTasteAffinityScore,
  getRadarTasteProfile,
  type RadarTasteProfile,
} from './radarTasteService.ts';
import type { RadarFeedTasteDiagnostics } from '../../types/reelsFeed.ts';

export const V2_DEFAULT_BATCH_SIZE = 10;
export const V2_COLD_START_MIN_POOL = 6;
export const V2_REPLENISH_BUFFER_THRESHOLD = 25;
export const V2_CHANNEL_LOW_THRESHOLD = 10;
export const V2_MAX_CREATOR_MATCH_RATIO = 0.45; // Max 40–45% creator_match -> min 55–60% open_discovery
export const V2_MAX_SINGLE_FORMAT_RATIO = 0.35; // Max 30–35% of any single format on All Formats

const IN_FLIGHT_USER_LOCK_MAX = 1_000;
const RECENT_CREATORS_MAX_USERS = 2_000;
const RECENT_CREATORS_WINDOW = 16;

const inFlightFeedByUserLock = new Map<string, Promise<VideoRadarV2FeedResult>>();
const recentCreatorsByUserScope = new Map<string, string[]>();

export function clearRadarFeedRankerCachesForTests(): void {
  inFlightFeedByUserLock.clear();
  recentCreatorsByUserScope.clear();
}

export function buildUserFeedLockKey(params: {
  userId?: string | null;
  profileId?: string | null;
  scope: VideoRadarScope;
  formatFilter: VideoRadarFormatFilter;
  freshPull?: boolean;
}): string {
  const uid = String(params.userId || 'anon').trim() || 'anon';
  const pid = String(params.profileId || 'default').trim() || 'default';
  return `${uid}:${pid}:${params.scope}:${params.formatFilter}:${params.freshPull ? 'fresh' : 'warm'}`;
}

export interface VideoRadarV2Timings {
  dbMs: number;
  rankMs: number;
  coldScoutMs: number;
  totalMs: number;
  // Backward-compatible telemetry aliases
  cacheMs: number;
  searchMs: number;
  filterMs: number;
  enrichMs: number;
  scrapeMs: number;
  classifyMs: number;
  mode: 'cache_instant' | 'cache_plus_live' | 'live_parallel';
  wavesRun: number;
  parallelCalls: number;
}

export interface VideoRadarV2Composition {
  totalReturned: number;
  creatorMatchCount: number;
  openDiscoveryCount: number;
  adjacentCraftCount: number;
  uniqueCreatorsCount: number;
  remainingUnseenBuffer: number;
  backgroundScoutTriggered: boolean;
  scope: VideoRadarScope;
  activeFormat: VideoRadarFormatFilter;
  nicheClusters: string[];
  // Backward-compatible diagnostic fields
  freshLiveNewCount: number;
  dbRecycledCount: number;
  dbRatioPercent: number;
  excludedSeenCount: number;
  excludedAlreadyInDbCount: number;
  filteredOffLanguageCount: number;
  filteredMemeSpamCount: number;
  firstSlotSource: 'live_new' | 'db_fallback';
  queriesUsed: string[];
}

export interface VideoRadarV2FeedResult {
  reels: GlobalReelRow[];
  total: number;
  hasMore: boolean;
  nextPage: number;
  unseenRemaining: number;
  coldStartSeeding: boolean;
  keysExhausted: boolean;
  rateLimited: boolean;
  plan: {
    dnaSignature: string;
    primaryNiche: string;
    nicheClusters: string[];
    adjacentClusters: string[];
    targetLanguage: string;
  };
  taste: RadarFeedTasteDiagnostics;
  likedVideoIds: string[];
  timings: VideoRadarV2Timings;
  composition: VideoRadarV2Composition;
  warning?: string;
}

export interface VideoRadarV2FeedParams {
  userId?: string | null;
  profileId?: string | null;
  scope?: VideoRadarScope | string | null;
  formatFilter?: VideoRadarFormatFilter | string | null;
  creatorDna?: CreatorDnaRadarInput | Record<string, unknown> | null;
  primaryNiche?: string | null;
  secondaryNiches?: string[] | null;
  targetAudience?: string | null;
  dnaKeywords?: string[] | null;
  targetLanguage?: string | null;
  minViews?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  batchSize?: number;
  page?: number;
  excludeIds?: string[];
  freshPull?: boolean;
  sessionSeed?: string;
}

export interface RadarFeedRankerDependencies {
  supabase?: SupabaseClient | null;
  scoutDeps?: RadarScoutDependencies;
  /** Optional custom scout runner for deterministic tests */
  runColdScoutImpl?: typeof executeHybridRadarScout;
  triggerBackgroundScoutImpl?: typeof triggerBackgroundRadarScout;
  skipR2Mirror?: boolean;
  awaitSeenWrite?: boolean;
}

function deterministicUnitJitter(seed: string, shortcode: string): number {
  let h = 2166136261;
  const input = `${seed}:${shortcode}`;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function resolveScoutChannel(row: RadarScoutReelRow): RadarScoutChannel {
  if (
    row.scout_channel === 'creator_match' ||
    row.scout_channel === 'open_discovery' ||
    row.scout_channel === 'adjacent_craft'
  ) {
    return row.scout_channel;
  }
  const tags = Array.isArray(row.search_tags) ? row.search_tags : [];
  for (const tag of tags) {
    if (tag === 'ch:creator_match') return 'creator_match';
    if (tag === 'ch:adjacent_craft') return 'adjacent_craft';
    if (tag === 'ch:open_discovery') return 'open_discovery';
  }
  if (row.source_type === 'channel_sync') return 'creator_match';
  return 'open_discovery';
}

function getRowClusters(row: RadarScoutReelRow): string[] {
  const fromClusters = Array.isArray(row.niche_clusters) ? row.niche_clusters : [];
  const fromTags = Array.isArray(row.niche_tags) ? row.niche_tags : [];
  return Array.from(
    new Set(
      [...fromClusters, ...fromTags]
        .map((c) => String(c || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

/**
 * Pure hybrid diversity re-ranker.
 *
 * Enforces:
 * 1. Scoring: `dnaClusterOverlapBoost + outlierBoost + recencyScore - globalExposurePenalty(serve_count, last_served_at) + smallControlledJitter`
 * 2. Hard Creator-Match Cap: max 40–45% `creator_match` per batch (`Math.floor(batchSize * 0.45)`),
 *    filling at least 55–60% with `open_discovery` from diverse/untracked creators (only relaxed
 *    temporarily when one channel has 0 unseen reels left).
 * 3. Hard Creator Diversity Cap: max 1 reel per `@creator_handle` per batch, and skips/penalizes
 *    any `@creator_handle` shown in the immediately preceding batch.
 * 4. Format Balance: on `All Formats`, caps any single format (especially `cinematic_broll`) at
 *    max 35% of the batch whenever other formats exist.
 */
export function rankAndComposeHybridBatch<T extends RadarScoutReelRow>(params: {
  candidates: T[];
  targetClusters: string[];
  scope: VideoRadarScope;
  formatFilter: VideoRadarFormatFilter;
  batchSize: number;
  sortBy?: ReelsFeedSortBy;
  recentCreatorHandles?: Iterable<string>;
  sessionSeed?: string;
  tasteProfile?: RadarTasteProfile | null;
  nowMs?: number;
}): {
  selected: T[];
  creatorMatchCount: number;
  openDiscoveryCount: number;
  adjacentCraftCount: number;
  uniqueCreatorsCount: number;
  remainingCreatorMatchCount: number;
  remainingOpenDiscoveryCount: number;
  tasteGuidedCount: number;
  explorationCount: number;
} {
  const {
    candidates,
    targetClusters,
    scope,
    formatFilter,
    batchSize,
    sortBy = 'fresh_mix',
    sessionSeed = 'v2',
    tasteProfile,
    nowMs = Date.now(),
  } = params;

  const hasActiveTaste = Boolean(tasteProfile && tasteProfile.signalCount > 0);
  const targetClusterSet = new Set(targetClusters.map((c) => c.toLowerCase()));
  const recentCreatorSet = new Set(
    Array.from(params.recentCreatorHandles || [])
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );

  // Score every candidate cleanly (storing both neutral baseScore and taste-blended tasteScore)
  interface ScoredCandidate {
    reel: T;
    channel: RadarScoutChannel;
    creator: string;
    format: VideoRadarFormatId;
    baseScore: number;
    tasteScore: number;
    wasRecentCreator: boolean;
  }

  const scored: ScoredCandidate[] = candidates.map((reel) => {
    const channel = resolveScoutChannel(reel);
    const creator = normalizeInstagramHandle(reel.creator_handle || '');
    const format = classifyReelVideoFormat(reel).primaryFormat;
    const wasRecentCreator = Boolean(creator && recentCreatorSet.has(creator));

    // DNA cluster overlap boost
    const rowClusters = getRowClusters(reel);
    let overlapHits = 0;
    for (const c of rowClusters) {
      if (targetClusterSet.has(c)) overlapHits += 1;
    }
    const dnaClusterOverlapBoost = Math.min(36, overlapHits * 14);

    // Outlier & performance boost
    const outlier = Number(reel.outlier_score || 0);
    const views = Number(reel.views || 0);
    const outlierBoost =
      outlier > 0
        ? Math.min(42, Math.log10(outlier + 1) * 32)
        : views > 0
          ? Math.min(26, Math.log10(views + 1) * 4.2)
          : 6;

    // Recency score (decays smoothly over 30 days)
    const postedTs = reel.posted_at ? Date.parse(reel.posted_at) : NaN;
    const ageDays = Number.isFinite(postedTs)
      ? Math.max(0, (nowMs - postedTs) / (24 * 60 * 60 * 1000))
      : 14;
    const recencyScore = Math.max(0, 22 - Math.min(22, ageDays * 0.7));

    // Global exposure penalty so fresh/less-served reels bubble to the top
    const serveCount = Math.max(0, Number(reel.serve_count || 0));
    const lastServedTs = reel.last_served_at ? Date.parse(reel.last_served_at) : NaN;
    const recentlyServedPenalty =
      Number.isFinite(lastServedTs) && nowMs - lastServedTs < 6 * 60 * 60 * 1000 ? 6 : 0;
    const globalExposurePenalty = Math.min(28, Math.log2(serveCount + 1) * 7) + recentlyServedPenalty;

    // Penalize creators shown in the immediately preceding batch
    const recentCreatorPenalty = wasRecentCreator ? 24 : 0;

    // Small controlled jitter so refreshes feel fresh without chaos
    const jitter = deterministicUnitJitter(sessionSeed, reel.shortcode) * 5.5;

    let baseScore =
      dnaClusterOverlapBoost +
      outlierBoost +
      recencyScore -
      globalExposurePenalty -
      recentCreatorPenalty +
      jitter;

    if (sortBy === 'views') {
      baseScore = Math.log10(Math.max(1, views)) * 30 - recentCreatorPenalty + jitter * 0.2;
    } else if (sortBy === 'outlier_score') {
      baseScore = outlier * 10 + outlierBoost - recentCreatorPenalty + jitter * 0.2;
    } else if (sortBy === 'posted_at') {
      baseScore =
        (Number.isFinite(postedTs) ? postedTs / 1e9 : 0) - recentCreatorPenalty + jitter * 0.1;
    } else if (sortBy === 'engagement_rate') {
      baseScore = Number(reel.engagement_rate || 0) * 12 - recentCreatorPenalty + jitter * 0.2;
    }

    let tasteScore = baseScore;
    if (hasActiveTaste) {
      const affinity = computeTasteAffinityScore(reel, tasteProfile, 28);
      let effectiveBoost = sortBy === 'fresh_mix' ? affinity.totalBoost : affinity.totalBoost * 0.25;
      // Strict cap: positive taste boost never exceeds ~34% of combined score (max 30-35% cap)
      if (effectiveBoost > 0 && baseScore > 0) {
        effectiveBoost = Math.min(effectiveBoost, baseScore * 0.52);
      }
      tasteScore = baseScore + effectiveBoost;
    }

    return {
      reel,
      channel,
      creator,
      format,
      baseScore,
      tasteScore,
      wasRecentCreator,
    };
  });

  const byExploreScore = [...scored].sort((a, b) => b.baseScore - a.baseScore);
  const byTasteScore = hasActiveTaste
    ? [...scored].sort((a, b) => b.tasteScore - a.tasteScore)
    : byExploreScore;

  const creatorMatchExplorePool = byExploreScore.filter((c) => c.channel === 'creator_match');
  const openDiscoveryExplorePool = byExploreScore.filter((c) => c.channel !== 'creator_match');

  const creatorMatchTastePool = hasActiveTaste
    ? byTasteScore.filter((c) => c.channel === 'creator_match')
    : creatorMatchExplorePool;
  const openDiscoveryTastePool = hasActiveTaste
    ? byTasteScore.filter((c) => c.channel !== 'creator_match')
    : openDiscoveryExplorePool;

  const maxCreatorMatch =
    scope === 'adjacent_craft'
      ? Math.floor(batchSize * 0.2)
      : Math.floor(batchSize * V2_MAX_CREATOR_MATCH_RATIO);
  const maxSingleFormat =
    formatFilter === 'all'
      ? Math.max(2, Math.floor(batchSize * V2_MAX_SINGLE_FORMAT_RATIO))
      : batchSize;

  const selected: ScoredCandidate[] = [];
  const usedShortcodes = new Set<string>();
  const usedCreators = new Set<string>();
  const formatCounts = new Map<VideoRadarFormatId, number>();

  const canPick = (
    cand: ScoredCandidate,
    opts: { enforceFormatCap: boolean; enforceRecentCreatorSkip: boolean }
  ): boolean => {
    if (usedShortcodes.has(cand.reel.shortcode)) return false;
    // HARD cap: maximum 1 reel per @creator_handle per batch
    if (cand.creator && usedCreators.has(cand.creator)) return false;
    if (opts.enforceRecentCreatorSkip && cand.wasRecentCreator) return false;
    if (opts.enforceFormatCap && formatFilter === 'all') {
      const currentFmtCount = formatCounts.get(cand.format) || 0;
      if (currentFmtCount >= maxSingleFormat) return false;
    }
    return true;
  };

  const pickNextFromPool = (
    pool: ScoredCandidate[],
    opts: { enforceFormatCap: boolean; enforceRecentCreatorSkip: boolean }
  ): ScoredCandidate | null => {
    for (const cand of pool) {
      if (canPick(cand, opts)) {
        usedShortcodes.add(cand.reel.shortcode);
        if (cand.creator) usedCreators.add(cand.creator);
        formatCounts.set(cand.format, (formatCounts.get(cand.format) || 0) + 1);
        return cand;
      }
    }
    return null;
  };

  let pickedCreatorMatch = 0;
  let pickedOpenDiscovery = 0;
  let pickedAdjacent = 0;
  let tasteGuidedCount = 0;
  let explorationCount = 0;

  // Anti-echo-chamber split when taste is active: ~60% Taste-Guided / ~40% Pure Exploration
  const tasteGuidedTarget = hasActiveTaste ? Math.round(batchSize * 0.6) : 0;
  const exploreTarget = Math.max(0, batchSize - tasteGuidedTarget);

  // Strict hybrid interleave (open_discovery first, interleaving creator_match up to hard 40–45% cap)
  for (let slot = 0; slot < batchSize; slot += 1) {
    const useExploreMode =
      !hasActiveTaste ||
      (explorationCount < exploreTarget &&
        (tasteGuidedCount >= tasteGuidedTarget ||
          (slot > 0 && Math.floor((slot + 1) * (exploreTarget / batchSize)) > explorationCount)));

    const creatorPool = useExploreMode ? creatorMatchExplorePool : creatorMatchTastePool;
    const openPool = useExploreMode ? openDiscoveryExplorePool : openDiscoveryTastePool;

    const preferCreatorMatch =
      scope === 'my_niche' &&
      pickedCreatorMatch < maxCreatorMatch &&
      slot % 2 === 1 &&
      creatorPool.length > 0;

    const primaryPool = preferCreatorMatch ? creatorPool : openPool;
    const secondaryPool = preferCreatorMatch ? openPool : creatorPool;

    let picked = pickNextFromPool(primaryPool, {
      enforceFormatCap: true,
      enforceRecentCreatorSkip: true,
    });
    if (!picked) {
      picked = pickNextFromPool(primaryPool, {
        enforceFormatCap: true,
        enforceRecentCreatorSkip: false,
      });
    }
    if (!picked) {
      picked = pickNextFromPool(primaryPool, {
        enforceFormatCap: false,
        enforceRecentCreatorSkip: false,
      });
    }

    // Only fall back to the secondary pool if respecting the creator_match cap OR openPool is truly empty
    if (!picked) {
      const allowSecondary =
        secondaryPool === openPool ||
        pickedCreatorMatch < maxCreatorMatch ||
        !openPool.some(
          (c) => !usedShortcodes.has(c.reel.shortcode) && (!c.creator || !usedCreators.has(c.creator))
        );

      if (allowSecondary) {
        picked =
          pickNextFromPool(secondaryPool, {
            enforceFormatCap: true,
            enforceRecentCreatorSkip: true,
          }) ||
          pickNextFromPool(secondaryPool, {
            enforceFormatCap: true,
            enforceRecentCreatorSkip: false,
          }) ||
          pickNextFromPool(secondaryPool, {
            enforceFormatCap: false,
            enforceRecentCreatorSkip: false,
          });
      }
    }

    if (!picked) break;
    selected.push(picked);
    if (picked.channel === 'creator_match') pickedCreatorMatch += 1;
    else if (picked.channel === 'adjacent_craft') pickedAdjacent += 1;
    else pickedOpenDiscovery += 1;

    if (hasActiveTaste && !useExploreMode) {
      tasteGuidedCount += 1;
    } else {
      explorationCount += 1;
    }
  }

  const remainingCreatorMatchCount = creatorMatchExplorePool.filter(
    (c) => !usedShortcodes.has(c.reel.shortcode)
  ).length;
  const remainingOpenDiscoveryCount = openDiscoveryExplorePool.filter(
    (c) => !usedShortcodes.has(c.reel.shortcode)
  ).length;

  return {
    selected: selected.map((s) => s.reel),
    creatorMatchCount: pickedCreatorMatch,
    openDiscoveryCount: pickedOpenDiscovery,
    adjacentCraftCount: pickedAdjacent,
    uniqueCreatorsCount: usedCreators.size,
    remainingCreatorMatchCount,
    remainingOpenDiscoveryCount,
    tasteGuidedCount,
    explorationCount,
  };
}

/**
 * Fast, indexed Supabase query against `public.global_reels` using `niche_clusters` GIN overlap
 * (gracefully falling back to `niche_tags` if an unmigrated DB lacks `niche_clusters`),
 * `language`, `is_low_craft = false`, `media_unavailable IS NOT TRUE`, and optional `video_format`.
 */
async function queryIndexedRadarCandidates(params: {
  supabase: SupabaseClient | null;
  targetClusters: string[];
  languageCode: string;
  formatFilter: VideoRadarFormatFilter;
  minViews?: number;
  postedWithinDays?: number;
  keyword?: string;
  limit?: number;
}): Promise<RadarScoutReelRow[]> {
  const { supabase, targetClusters, languageCode, formatFilter } = params;
  if (!supabase) return [];

  const fetchLimit = Math.max(40, Math.min(180, params.limit ?? 140));
  const minViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews > 0
      ? Math.round(params.minViews)
      : 0;
  const postedSinceIso =
    typeof params.postedWithinDays === 'number' && params.postedWithinDays > 0
      ? new Date(Date.now() - params.postedWithinDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  // Attempt 1: Full V2 indexed query (`niche_clusters` GIN overlap + `language` + `is_low_craft` + `video_format`)
  try {
    let q = supabase
      .from('global_reels')
      .select('*')
      .eq('is_low_craft', false)
      .eq('language', languageCode)
      .or('media_unavailable.is.null,media_unavailable.eq.false');

    if (targetClusters.length > 0) {
      q = q.overlaps('niche_clusters', targetClusters);
    }
    if (formatFilter !== 'all') {
      q = q.eq('video_format', formatFilter);
    }
    if (minViews > 0) {
      q = q.gte('views', minViews);
    }
    if (postedSinceIso) {
      q = q.gte('posted_at', postedSinceIso);
    }

    const { data, error } = await q
      .order('posted_at', { ascending: false, nullsFirst: false })
      .limit(fetchLimit);

    if (!error && Array.isArray(data)) {
      return applyInMemoryKeywordFilter(data as RadarScoutReelRow[], params.keyword);
    }

    // If V2 columns aren't migrated yet, fall back cleanly to legacy indexed columns
    const errMsg = String(error?.message || '').toLowerCase();
    const isMissingV2Column =
      errMsg.includes('niche_clusters') ||
      errMsg.includes('is_low_craft') ||
      errMsg.includes('language') ||
      errMsg.includes('video_format');
    if (!isMissingV2Column && error) {
      console.warn('[RadarFeedRanker] Indexed V2 query warning:', error.message);
    }
  } catch (err) {
    console.warn(
      '[RadarFeedRanker] Indexed V2 query error:',
      err instanceof Error ? err.message : String(err)
    );
  }

  // Attempt 2: Legacy-schema-compatible fallback (`niche_tags` overlap, in-memory format check)
  try {
    let q = supabase
      .from('global_reels')
      .select('*')
      .or('media_unavailable.is.null,media_unavailable.eq.false');

    if (targetClusters.length > 0) {
      q = q.overlaps('niche_tags', targetClusters);
    }
    if (minViews > 0) {
      q = q.gte('views', minViews);
    }
    if (postedSinceIso) {
      q = q.gte('posted_at', postedSinceIso);
    }

    const { data, error } = await q
      .order('posted_at', { ascending: false, nullsFirst: false })
      .limit(fetchLimit);

    if (!error && Array.isArray(data)) {
      const rows = (data as RadarScoutReelRow[]).filter((row) => {
        if (row.is_low_craft === true) return false;
        if (row.language && String(row.language).toLowerCase() !== languageCode) return false;
        if (formatFilter !== 'all' && !reelMatchesVideoFormat(row, formatFilter)) return false;
        return true;
      });
      return applyInMemoryKeywordFilter(rows, params.keyword);
    }
  } catch {
    // Return empty so cold-start scout can populate
  }

  return [];
}

function applyInMemoryKeywordFilter(
  rows: RadarScoutReelRow[],
  keyword?: string
): RadarScoutReelRow[] {
  const kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return rows;
  return rows.filter((r) => {
    const hay = `${r.title || ''} ${r.caption || ''} ${r.creator_handle || ''}`.toLowerCase();
    return hay.includes(kw);
  });
}

async function incrementServeCountersAsync(
  supabase: SupabaseClient | null,
  reels: RadarScoutReelRow[]
): Promise<void> {
  if (!supabase || reels.length === 0) return;
  const nowIso = new Date().toISOString();
  const updates = reels.map((r) => ({
    shortcode: r.shortcode,
    serve_count: Math.max(0, Number(r.serve_count || 0)) + 1,
    last_served_at: nowIso,
  }));
  try {
    await supabase.from('global_reels').upsert(updates, { onConflict: 'shortcode' });
  } catch {
    // Non-fatal if serve_count/last_served_at columns are absent
  }
}

function sanitizeReelForClient(row: RadarScoutReelRow): GlobalReelRow {
  const fmt = classifyReelVideoFormat(row);
  return {
    ...row,
    thumb_proxy_url:
      row.thumb_proxy_url || `/api/reels/${encodeURIComponent(row.shortcode)}/thumb`,
    video_format: row.video_format || fmt.primaryFormat,
    video_format_secondary: row.video_format_secondary ?? fmt.secondaryFormat ?? null,
  };
}

/**
 * Primary VideoRadar V2 read path (handles Page 1, `load-more`, and `Try Fresh Pull`):
 * - Per-user+profile single-flight lock (zero cross-user lock collision).
 * - Fast indexed Supabase read + `user_seen_videos` exclusion (~150–400ms on warm pools).
 * - Strict hybrid sourcing ratio (max 40–45% `creator_match`, min 55–60% `open_discovery`),
 *   hard creator diversity cap (max 1 per handle per batch), and format balancing.
 * - Non-blocking background replenishment via `radarScoutWorker` whenever unseen buffer < 25
 *   or either channel < 10.
 * - Bounded Wave 1 cold scout ONLY on true cold start (< 6 unseen reels) or explicit `freshPull`.
 * - Never swallows 429 or key exhaustion silently into HTTP 200 `[]`.
 */
export async function serveVideoRadarV2Feed(
  params: VideoRadarV2FeedParams,
  deps?: RadarFeedRankerDependencies
): Promise<VideoRadarV2FeedResult> {
  const scope = normalizeVideoRadarScope(params.scope);
  const formatFilter = normalizeVideoRadarFormat(params.formatFilter);
  const freshPull = Boolean(params.freshPull);
  const lockKey = buildUserFeedLockKey({
    userId: params.userId,
    profileId: params.profileId,
    scope,
    formatFilter,
    freshPull,
  });

  const existingInFlight = inFlightFeedByUserLock.get(lockKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runPromise = executeServeVideoRadarV2Feed(
    { ...params, scope, formatFilter, freshPull },
    deps
  ).finally(() => {
    inFlightFeedByUserLock.delete(lockKey);
  });

  setBoundedMapEntry(inFlightFeedByUserLock, lockKey, runPromise, IN_FLIGHT_USER_LOCK_MAX);
  return runPromise;
}

async function executeServeVideoRadarV2Feed(
  params: VideoRadarV2FeedParams & {
    scope: VideoRadarScope;
    formatFilter: VideoRadarFormatFilter;
    freshPull: boolean;
  },
  deps?: RadarFeedRankerDependencies
): Promise<VideoRadarV2FeedResult> {
  const totalStart = performance.now();
  const userId = String(params.userId || '').trim();
  const profileId = String(params.profileId || 'default').trim() || 'default';
  const batchSize = Math.max(6, Math.min(24, Math.round(params.batchSize ?? V2_DEFAULT_BATCH_SIZE)));
  const currentPage = Math.max(1, Math.min(11, Math.round(params.page ?? 1)));
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();

  const plan: DnaRadarPlan = await resolveAndCacheDnaRadarPlan({
    userId,
    profileId,
    creatorDna: params.creatorDna,
    primaryNiche: params.primaryNiche,
    secondaryNiches: params.secondaryNiches,
    targetAudience: params.targetAudience,
    dnaKeywords: params.dnaKeywords,
    targetLanguage: params.targetLanguage,
    formatFilter: params.formatFilter,
    supabase,
  });

  const targetClusters =
    params.scope === 'adjacent_craft' ? plan.adjacentClusters : plan.nicheClusters;

  // Step 1: Parallel fast indexed DB read + single-source seen set read + taste profile read
  const dbStart = performance.now();
  const [rawCandidates, seenSet, tasteProfile] = await Promise.all([
    queryIndexedRadarCandidates({
      supabase,
      targetClusters,
      languageCode: plan.targetLanguageCode,
      formatFilter: params.formatFilter,
      minViews: params.minViews,
      postedWithinDays: params.postedWithinDays,
      keyword: params.keyword,
      limit: 150,
    }),
    loadUserSeenVideoIds({
      userId,
      clientExcludeIds: params.excludeIds,
      supabase,
    }),
    getRadarTasteProfile({
      userId,
      profileId,
      supabase,
    }),
  ]);
  const dbMs = Math.max(0, Math.round(performance.now() - dbStart));

  const filterUnseen = (rows: RadarScoutReelRow[]): { unseen: RadarScoutReelRow[]; excludedCount: number } => {
    const unseen: RadarScoutReelRow[] = [];
    const dedupe = new Set<string>();
    let excludedCount = 0;
    for (const row of rows) {
      const normCode = normalizeRadarVideoId(row.shortcode);
      const normLink = row.permalink ? normalizeRadarVideoId(row.permalink) : null;
      if (!normCode) continue;
      if (seenSet.has(normCode) || (normLink && seenSet.has(normLink))) {
        excludedCount += 1;
        continue;
      }
      if (dedupe.has(normCode)) continue;
      dedupe.add(normCode);
      unseen.push(row);
    }
    return { unseen, excludedCount };
  };

  let { unseen: unseenCandidates, excludedCount: excludedSeenCount } = filterUnseen(rawCandidates);

  // Step 2: Decide between instant DB read vs. bounded Wave 1 cold scout (ONLY if < 6 unseen or explicit freshPull)
  let coldScoutMs = 0;
  let coldScoutResult: RadarScoutResult | null = null;
  let coldStartSeeding = false;
  let keysExhausted = false;
  let rateLimited = false;
  let warning: string | undefined;

  const needsColdWave = params.freshPull || unseenCandidates.length < V2_COLD_START_MIN_POOL;
  if (needsColdWave) {
    coldStartSeeding = !params.freshPull && unseenCandidates.length === 0;
    const coldStart = performance.now();
    const runColdScout = deps?.runColdScoutImpl || executeHybridRadarScout;
    coldScoutResult = await runColdScout({
      plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      freshPull: params.freshPull,
      mode: 'cold_wave',
      requestedPage: currentPage,
      deps: {
        ...deps?.scoutDeps,
        supabase,
        skipR2Mirror: deps?.skipR2Mirror,
      },
    });
    coldScoutMs = Math.max(0, Math.round(performance.now() - coldStart));
    keysExhausted = coldScoutResult.keysExhausted;
    rateLimited = coldScoutResult.rateLimited;
    if (coldScoutResult.error) warning = coldScoutResult.error;

    if (coldScoutResult.savedReels.length > 0) {
      const merged = filterUnseen([...coldScoutResult.savedReels, ...unseenCandidates]);
      unseenCandidates = merged.unseen;
      excludedSeenCount += merged.excludedCount;
    }

    // NEVER silently return HTTP 200 with [] when ScrapeCreators hit 429 or key exhaustion!
    if (unseenCandidates.length === 0) {
      if (rateLimited) {
        throw new AllScrapeCreatorsKeysRateLimitedError(
          warning || 'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and try again.'
        );
      }
      if (keysExhausted) {
        throw new AllScrapeCreatorsKeysExhaustedError(
          warning || 'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
        );
      }
    }
  }

  // Step 3: Hybrid mix & diversity re-ranking
  const rankStart = performance.now();
  const recentKey = `${userId || 'anon'}:${profileId}:${params.scope}`;
  const recentCreators = touchBoundedMapEntry(recentCreatorsByUserScope, recentKey) || [];

  const ranked = rankAndComposeHybridBatch({
    candidates: unseenCandidates,
    targetClusters,
    scope: params.scope,
    formatFilter: params.formatFilter,
    batchSize,
    sortBy: params.sortBy,
    recentCreatorHandles: recentCreators,
    sessionSeed: params.sessionSeed || `${plan.dnaSignature}:${currentPage}`,
    tasteProfile,
  });
  const rankMs = Math.max(0, Math.round(performance.now() - rankStart));

  const selectedReels = ranked.selected.map(sanitizeReelForClient);
  const remainingUnseenBuffer = Math.max(0, unseenCandidates.length - selectedReels.length);

  // Update bounded recent-creator window for next batch diversity
  if (selectedReels.length > 0) {
    const nextRecent = [
      ...selectedReels.map((r) => normalizeInstagramHandle(r.creator_handle || '')).filter(Boolean),
      ...recentCreators,
    ].slice(0, RECENT_CREATORS_WINDOW);
    setBoundedMapEntry(recentCreatorsByUserScope, recentKey, nextRecent, RECENT_CREATORS_MAX_USERS);
  }

  // Step 4: Record delivered reels as seen & increment serve counters asynchronously
  if (selectedReels.length > 0) {
    const deliveredCodes = selectedReels.map((r) => r.shortcode);
    await recordUserSeenVideoIds({
      userId,
      videoIds: deliveredCodes,
      supabase,
      awaitDb: Boolean(deps?.awaitSeenWrite),
    });
    void incrementServeCountersAsync(supabase, ranked.selected).catch(() => undefined);
    if (!deps?.skipR2Mirror) {
      enqueueReelsForBackgroundR2Mirror(selectedReels, {
        maxItems: Math.min(12, selectedReels.length),
        resolveIfMissing: false,
      });
    }
  }

  // Step 5: Non-blocking background replenishment if buffer < 25 or either channel < 10
  let backgroundScoutTriggered = false;
  const channelRunningLow =
    params.scope === 'my_niche' &&
    (ranked.remainingCreatorMatchCount < V2_CHANNEL_LOW_THRESHOLD ||
      ranked.remainingOpenDiscoveryCount < V2_CHANNEL_LOW_THRESHOLD);
  const shouldTriggerBackground =
    !keysExhausted &&
    !rateLimited &&
    (remainingUnseenBuffer < V2_REPLENISH_BUFFER_THRESHOLD || channelRunningLow);

  if (shouldTriggerBackground) {
    const triggerBg = deps?.triggerBackgroundScoutImpl || triggerBackgroundRadarScout;
    const bgRes = triggerBg({
      plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      tasteProfile,
      deps: {
        ...deps?.scoutDeps,
        supabase,
        skipR2Mirror: deps?.skipR2Mirror,
      },
    });
    backgroundScoutTriggered = bgRes.triggered;
  }

  const totalMs = Math.max(0, Math.round(performance.now() - totalStart));
  const freshLiveNewCount = coldScoutResult ? coldScoutResult.savedReels.length : 0;
  const dbRecycledCount = Math.max(0, selectedReels.length - Math.min(selectedReels.length, freshLiveNewCount));
  const dbRatioPercent =
    selectedReels.length > 0 ? Math.round((dbRecycledCount / selectedReels.length) * 100) : 0;

  return {
    reels: selectedReels,
    total: unseenCandidates.length,
    hasMore: !keysExhausted && (remainingUnseenBuffer > 0 || backgroundScoutTriggered || selectedReels.length > 0),
    nextPage: currentPage >= 11 ? 1 : currentPage + 1,
    unseenRemaining: remainingUnseenBuffer,
    coldStartSeeding: coldStartSeeding && selectedReels.length === 0,
    keysExhausted,
    rateLimited,
    plan: {
      dnaSignature: plan.dnaSignature,
      primaryNiche: plan.primaryNiche,
      nicheClusters: plan.nicheClusters,
      adjacentClusters: plan.adjacentClusters,
      targetLanguage: plan.targetLanguageLabel,
    },
    taste: {
      active: tasteProfile.signalCount > 0,
      signalCount: tasteProfile.signalCount,
      tasteGuidedCount: ranked.tasteGuidedCount,
      explorationCount: ranked.explorationCount,
      topFormats: tasteProfile.summary.topFormats,
      topAngles: tasteProfile.summary.topAngles,
      topClusters: tasteProfile.summary.topClusters,
    },
    likedVideoIds: tasteProfile.likedVideoIds,
    timings: {
      dbMs,
      rankMs,
      coldScoutMs,
      totalMs,
      cacheMs: dbMs,
      searchMs: coldScoutMs,
      filterMs: rankMs,
      enrichMs: 0,
      scrapeMs: coldScoutMs,
      classifyMs: 0,
      mode: coldScoutResult ? 'live_parallel' : 'cache_instant',
      wavesRun: coldScoutResult ? 1 : 0,
      parallelCalls: coldScoutResult?.apiCallsMade ?? 0,
    },
    composition: {
      totalReturned: selectedReels.length,
      creatorMatchCount: ranked.creatorMatchCount,
      openDiscoveryCount: ranked.openDiscoveryCount,
      adjacentCraftCount: ranked.adjacentCraftCount,
      uniqueCreatorsCount: ranked.uniqueCreatorsCount,
      remainingUnseenBuffer,
      backgroundScoutTriggered,
      scope: params.scope,
      activeFormat: params.formatFilter,
      nicheClusters: plan.nicheClusters,
      freshLiveNewCount,
      dbRecycledCount,
      dbRatioPercent,
      excludedSeenCount,
      excludedAlreadyInDbCount: 0,
      filteredOffLanguageCount: coldScoutResult?.filteredOffLanguageCount ?? 0,
      filteredMemeSpamCount: coldScoutResult?.filteredMemeSpamCount ?? 0,
      firstSlotSource: coldScoutResult && freshLiveNewCount > 0 ? 'live_new' : 'db_fallback',
      queriesUsed: coldScoutResult?.queriesUsed ?? [],
    },
    ...(warning ? { warning } : {}),
  };
}
