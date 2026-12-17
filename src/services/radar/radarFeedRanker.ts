import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
} from '../../../server/scrapeCreatorsPool.ts';
import type { CreatorDnaRadarInput } from '../../../server/services/videoRadarQueryPlanner.ts';
import {
  classifyReelVideoFormat,
  getVideoRadarFormatMeta,
  normalizeStoredVideoFormat,
  normalizeVideoRadarFormat,
  reelMatchesVideoFormat,
  type VideoRadarFormatFilter,
  type VideoRadarStoredFormat,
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
const IN_FLIGHT_LOCK_TTL_MS = 45_000;
const RECENT_CREATORS_MAX_USERS = 2_000;
const RECENT_CREATORS_WINDOW = 16;

interface TimedFeedLockEntry {
  promise: Promise<VideoRadarV2FeedResult>;
  startedAt: number;
}

// Guards ONLY explicit live ScrapeCreators fresh-pull scrapes (never blocks fast Supabase DB reads)
const inFlightFeedByUserLock = new Map<string, TimedFeedLockEntry>();
const recentCreatorsByUserScope = new Map<string, string[]>();

export function clearRadarFeedRankerCachesForTests(): void {
  inFlightFeedByUserLock.clear();
  recentCreatorsByUserScope.clear();
}

export function getActiveRadarFreshLockCountForTests(): number {
  return inFlightFeedByUserLock.size;
}

export function buildUserFeedLockKey(params: {
  userId?: string | null;
  profileId?: string | null;
  scope: VideoRadarScope;
  formatFilter: VideoRadarFormatFilter;
  minViews?: number;
  sortBy?: ReelsFeedSortBy;
  postedWithinDays?: number;
  keyword?: string;
  freshPull?: boolean;
}): string {
  const uid = String(params.userId || 'anon').trim() || 'anon';
  const pid = String(params.profileId || 'default').trim() || 'default';
  const minViewsKey =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews > 0
      ? Math.round(params.minViews)
      : 0;
  const sortKey = params.sortBy || 'fresh_mix';
  const daysKey =
    typeof params.postedWithinDays === 'number' &&
    Number.isFinite(params.postedWithinDays) &&
    params.postedWithinDays > 0
      ? Math.round(params.postedWithinDays)
      : 0;
  const kwKey = String(params.keyword || '').trim().toLowerCase();
  return `${uid}:${pid}:${params.scope}:${params.formatFilter}:v${minViewsKey}:${sortKey}:d${daysKey}:k${kwKey}:${params.freshPull ? 'fresh' : 'warm'}`;
}

export interface StrictRadarFilterCriteria {
  minViews?: number;
  formatFilter?: VideoRadarFormatFilter | string | null;
  postedWithinDays?: number;
  keyword?: string;
  targetClusters?: string[];
  nowMs?: number;
}

const FITNESS_CLUSTER_RE =
  /\b(fitness|gym|workout|strength|bodybuilding|weightlifting|powerlifting|hypertrophy|calisthenics|crossfit|athletic|personal\s+trainer|running|cardio|fat\s+loss|muscle)\b/i;

const BEAUTY_NAIL_CLUSTER_RE =
  /\b(beauty|nail|nails|manicure|pedicure|salon|makeup|skincare|hair|lash|brow|cosmetic|esthetician|crochet|knitting)\b/i;

const OFF_DOMAIN_BEAUTY_NAIL_RE =
  /\b(nail\s*tech|nails|manicure|pedicure|acrylics?|biab|gel[\s-]?x|gel\s+polish|builder\s+gel|cuticle|press[\s-]?on\s+nails|nail\s+prep|nail\s+lifting|gel\s+lifting|lash\s*tech|eyelash|lash\s+extensions|brow\s+lamination|microblading|balayage|hair\s+salon|hairstylist|wigs?\b|lip\s+gloss|eyeshadow|foundation\s+shade|makeup\s+tutorial|sephora|skincare\s+routine|esthetician|facial\s+massage|crochet|knitting)\b/i;

const STRONG_FITNESS_ANCHOR_RE =
  /\b(gym|workout|barbell|dumbbell|deadlift|squat|bench\s*press|hypertrophy|glutes|hamstrings|quads|biceps|triceps|calisthenics|cardio|marathon|treadmill|protein|macros|creatine|personal\s+trainer|physique|bodybuilding|powerlifting|crossfit|kettlebell|pull[\s-]?ups?|push[\s-]?ups?|pilates|yoga|mobility|fitness\s+coach|weightlifting)\b/i;

/**
 * Rejects homonym domain pollution (e.g. nail-tech "gel lifting" reels tagged under "lifting"
 * matching a user's Fitness / Gym niche) unless genuine fitness anchors are also present.
 */
export function isDomainMismatchForClusters(
  row: Pick<RadarScoutReelRow, 'title' | 'caption' | 'creator_handle' | 'niche_tags' | 'niche_clusters'>,
  targetClusters?: string[] | null
): boolean {
  if (!Array.isArray(targetClusters) || targetClusters.length === 0) return false;
  const clusterText = targetClusters.join(' ');
  const isFitnessTarget =
    FITNESS_CLUSTER_RE.test(clusterText) && !BEAUTY_NAIL_CLUSTER_RE.test(clusterText);
  if (!isFitnessTarget) return false;

  const haystack = [
    row.title || '',
    row.caption || '',
    row.creator_handle || '',
    ...(Array.isArray(row.niche_tags) ? row.niche_tags : []),
    ...(Array.isArray(row.niche_clusters) ? row.niche_clusters : []),
  ].join(' ');

  if (!haystack.trim()) return false;
  return OFF_DOMAIN_BEAUTY_NAIL_RE.test(haystack) && !STRONG_FITNESS_ANCHOR_RE.test(haystack);
}

/**
 * Hard, unbreakable filter enforcement shared across DB post-read, cold-start scout merge,
 * and final pre-response assertion. NEVER relaxes or pads off-filter reels.
 */
export function applyStrictRadarFilters<T extends RadarScoutReelRow>(
  rows: T[],
  criteria: StrictRadarFilterCriteria
): T[] {
  const minViews =
    typeof criteria.minViews === 'number' && Number.isFinite(criteria.minViews) && criteria.minViews > 0
      ? Math.round(criteria.minViews)
      : 0;
  const canonicalFormat = normalizeVideoRadarFormat(criteria.formatFilter);
  const postedWithinDays =
    typeof criteria.postedWithinDays === 'number' &&
    Number.isFinite(criteria.postedWithinDays) &&
    criteria.postedWithinDays > 0
      ? criteria.postedWithinDays
      : 0;
  const cutoffMs =
    postedWithinDays > 0 ? (criteria.nowMs ?? Date.now()) - postedWithinDays * 24 * 60 * 60 * 1000 : 0;
  const kw = String(criteria.keyword || '').trim().toLowerCase();

  return rows.filter((row) => {
    if (row.media_unavailable === true) return false;
    if (row.is_low_craft === true) return false;

    // 0. Domain homonym guard (e.g. prevent nail-tech "lifting" reels leaking into fitness feeds)
    if (isDomainMismatchForClusters(row, criteria.targetClusters)) {
      return false;
    }

    // 1. Hard minimum views check (rejects null / 0 / below-threshold rows)
    if (minViews > 0) {
      const viewsNum = typeof row.views === 'number' ? row.views : Number(row.views);
      if (!Number.isFinite(viewsNum) || viewsNum < minViews) {
        return false;
      }
    }

    // 2. Hard canonical video format check (strict primary format + confidence threshold)
    if (canonicalFormat !== 'all') {
      if (
        !reelMatchesVideoFormat(row, canonicalFormat, {
          strictConfidence: true,
          allowSecondary: false,
        })
      ) {
        return false;
      }
    }

    // 3. Hard postedWithinDays recency check
    if (cutoffMs > 0) {
      const postedMs = row.posted_at ? Date.parse(row.posted_at) : NaN;
      if (!Number.isFinite(postedMs) || postedMs < cutoffMs) {
        return false;
      }
    }

    // 4. Hard keyword check
    if (kw) {
      const hay = `${row.title || ''} ${row.caption || ''} ${row.creator_handle || ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }

    return true;
  });
}

function formatCompactViewsLabel(minViews: number): string {
  if (minViews >= 1_000_000) return `${(minViews / 1_000_000).toFixed(1).replace(/\.0$/, '')}M+`;
  if (minViews >= 1_000) return `${Math.round(minViews / 1_000)}K+`;
  return `${minViews}+`;
}

function buildFilterEmptyReason(params: {
  formatFilter: VideoRadarFormatFilter;
  minViews: number;
  postedWithinDays?: number;
  keyword?: string;
  backgroundScoutTriggered: boolean;
}): string | null {
  const parts: string[] = [];
  const fmtMeta = params.formatFilter !== 'all' ? getVideoRadarFormatMeta(params.formatFilter) : null;
  if (fmtMeta) parts.push(fmtMeta.shortLabel);
  if (params.minViews > 0) parts.push(`${formatCompactViewsLabel(params.minViews)} views`);
  if (params.postedWithinDays && params.postedWithinDays > 0) {
    parts.push(`last ${params.postedWithinDays}d`);
  }
  if (params.keyword && params.keyword.trim()) {
    parts.push(`"${params.keyword.trim()}"`);
  }

  if (parts.length === 0) return null;

  const descriptor = fmtMeta
    ? `${fmtMeta.shortLabel} reels${params.minViews > 0 ? ` with ${formatCompactViewsLabel(params.minViews)} views` : ''}`
    : `reels matching ${parts.join(' · ')}`;

  const relaxHint =
    fmtMeta && params.minViews > 0
      ? 'relax Minimum Views or Video Format'
      : fmtMeta
        ? 'switch to All Formats'
        : params.minViews > 0
          ? 'lower Minimum Views'
          : 'broaden your filters';

  return params.backgroundScoutTriggered
    ? `Scouting more ${descriptor} in the background — check back shortly or ${relaxHint}.`
    : `No unseen ${descriptor} available right now — try again shortly or ${relaxHint}.`;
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
  filterEmptyReason?: string | null;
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
  filterEmptyReason?: string | null;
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
  /** Rolling window of recently rendered normalized lowercase @creator_handle values to strictly exclude from adjacent batches */
  excludeHandles?: string[];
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

function getMetricSortValue(reel: RadarScoutReelRow, sortBy: Exclude<ReelsFeedSortBy, 'fresh_mix'>): number {
  if (sortBy === 'views') {
    const v = Number(reel.views || 0);
    return Number.isFinite(v) ? v : 0;
  }
  if (sortBy === 'outlier_score') {
    const o = Number(reel.outlier_score || 0);
    return Number.isFinite(o) ? o : 0;
  }
  if (sortBy === 'posted_at') {
    const ts = reel.posted_at ? Date.parse(reel.posted_at) : NaN;
    return Number.isFinite(ts) ? ts : 0;
  }
  const e = Number(reel.engagement_rate || 0);
  return Number.isFinite(e) ? e : 0;
}

/**
 * Pure hybrid diversity re-ranker.
 *
 * Enforces:
 * 1. On `fresh_mix`:
 *    - Scoring: `dnaClusterOverlapBoost + outlierBoost + recencyScore + aiVisionFormatBoost - globalExposurePenalty + smallControlledJitter`
 *    - Hard Creator-Match Cap: max 40–45% `creator_match` per batch (`Math.floor(batchSize * 0.45)`),
 *      filling at least 55–60% with `open_discovery` from diverse/untracked creators.
 *    - Hard Creator Diversity Cap: max 1 reel per `@creator_handle` per batch, penalizing recent creators.
 *    - Format Balance: on `All Formats`, caps any single format at max 35% whenever other formats exist.
 *    - When a strict `formatFilter` is active, prioritizes `format_source === 'ai_vision'` ahead of `'heuristic'`.
 * 2. On explicit metric sorts (`views`, `outlier_score`, `posted_at`, `engagement_rate`):
 *    - Strictly orders candidates descending by that exact metric while preserving max 1 reel per `@creator_handle`.
 */
export function rankAndComposeHybridBatch<T extends RadarScoutReelRow>(params: {
  candidates: T[];
  targetClusters: string[];
  scope: VideoRadarScope;
  formatFilter: VideoRadarFormatFilter;
  batchSize: number;
  sortBy?: ReelsFeedSortBy;
  recentCreatorHandles?: Iterable<string>;
  /** Strictly excluded creator handles (e.g. rolling last 15 rendered cards) — never emitted in this batch */
  excludeCreatorHandles?: Iterable<string>;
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

  const strictExcludedCreatorSet = new Set(
    Array.from(params.excludeCreatorHandles || [])
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );

  // Enforce strict rolling-window creator exclusion before ranking/sorting so the same creator
  // never appears twice across adjacent pagination rows.
  const eligibleCandidates =
    strictExcludedCreatorSet.size > 0
      ? candidates.filter((row) => {
          const creator = normalizeInstagramHandle(row.creator_handle || '');
          return !creator || !strictExcludedCreatorSet.has(creator);
        })
      : candidates;

  // Explicit metric sorts (`views`, `outlier_score`, `posted_at`, `engagement_rate`):
  // Honor strict descending order by the chosen metric + max 1 reel per @creator_handle
  if (sortBy !== 'fresh_mix') {
    const ordered = [...eligibleCandidates].sort((a, b) => {
      const diff = getMetricSortValue(b, sortBy) - getMetricSortValue(a, sortBy);
      if (diff !== 0) return diff;
      // Tie-breaker: verified AI Vision format first when a format filter is active
      if (formatFilter !== 'all') {
        const aiA = a.format_source === 'ai_vision' ? 1 : 0;
        const aiB = b.format_source === 'ai_vision' ? 1 : 0;
        if (aiB !== aiA) return aiB - aiA;
      }
      const viewsDiff = Number(b.views || 0) - Number(a.views || 0);
      if (viewsDiff !== 0) return viewsDiff;
      return String(a.shortcode || '').localeCompare(String(b.shortcode || ''));
    });

    const selectedRows: T[] = [];
    const usedShortcodes = new Set<string>();
    const usedCreators = new Set<string>();
    let creatorMatchCount = 0;
    let openDiscoveryCount = 0;
    let adjacentCraftCount = 0;

    for (const row of ordered) {
      if (selectedRows.length >= batchSize) break;
      if (usedShortcodes.has(row.shortcode)) continue;
      const creator = normalizeInstagramHandle(row.creator_handle || '');
      if (creator && usedCreators.has(creator)) continue;

      usedShortcodes.add(row.shortcode);
      if (creator) usedCreators.add(creator);
      selectedRows.push(row);

      const channel = resolveScoutChannel(row);
      if (channel === 'creator_match') creatorMatchCount += 1;
      else if (channel === 'adjacent_craft') adjacentCraftCount += 1;
      else openDiscoveryCount += 1;
    }

    const remaining = ordered.filter((r) => !usedShortcodes.has(r.shortcode));
    const remainingCreatorMatchCount = remaining.filter(
      (r) => resolveScoutChannel(r) === 'creator_match'
    ).length;
    const remainingOpenDiscoveryCount = remaining.length - remainingCreatorMatchCount;

    return {
      selected: selectedRows,
      creatorMatchCount,
      openDiscoveryCount,
      adjacentCraftCount,
      uniqueCreatorsCount: usedCreators.size,
      remainingCreatorMatchCount,
      remainingOpenDiscoveryCount,
      tasteGuidedCount: 0,
      explorationCount: selectedRows.length,
    };
  }

  const hasActiveTaste = Boolean(tasteProfile && tasteProfile.signalCount > 0);
  const targetClusterSet = new Set(targetClusters.map((c) => c.toLowerCase()));
  const recentCreatorSet = new Set(
    Array.from(params.recentCreatorHandles || [])
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );

  interface ScoredCandidate {
    reel: T;
    channel: RadarScoutChannel;
    creator: string;
    format: VideoRadarStoredFormat;
    isAiVisionFormat: boolean;
    baseScore: number;
    tasteScore: number;
    wasRecentCreator: boolean;
  }

  const scored: ScoredCandidate[] = eligibleCandidates.map((reel) => {
    const channel = resolveScoutChannel(reel);
    const creator = normalizeInstagramHandle(reel.creator_handle || '');
    const format = classifyReelVideoFormat(reel).primaryFormat;
    const isAiVisionFormat = reel.format_source === 'ai_vision';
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
    const globalExposurePenalty =
      Math.min(28, Math.log2(serveCount + 1) * 7) + recentlyServedPenalty;

    // Penalize creators shown in the immediately preceding batch
    const recentCreatorPenalty = wasRecentCreator ? 24 : 0;

    // Prioritize AI-Vision verified reels when a specific format filter is active
    const aiVisionPriorityBoost = formatFilter !== 'all' && isAiVisionFormat ? 32 : 0;

    // Small controlled jitter so refreshes feel fresh without chaos
    const jitter = deterministicUnitJitter(sessionSeed, reel.shortcode) * 5.5;

    const baseScore =
      dnaClusterOverlapBoost +
      outlierBoost +
      recencyScore +
      aiVisionPriorityBoost -
      globalExposurePenalty -
      recentCreatorPenalty +
      jitter;

    let tasteScore = baseScore;
    if (hasActiveTaste) {
      const affinity = computeTasteAffinityScore(reel, tasteProfile, 28);
      let effectiveBoost = affinity.totalBoost;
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
      isAiVisionFormat,
      baseScore,
      tasteScore,
      wasRecentCreator,
    };
  });

  const compareScored = (a: ScoredCandidate, b: ScoredCandidate, useTaste: boolean): number => {
    // When a specific format filter is active, strictly prioritize `ai_vision` verified reels ahead of `heuristic`
    if (formatFilter !== 'all' && a.isAiVisionFormat !== b.isAiVisionFormat) {
      return a.isAiVisionFormat ? -1 : 1;
    }
    return useTaste ? b.tasteScore - a.tasteScore : b.baseScore - a.baseScore;
  };

  const byExploreScore = [...scored].sort((a, b) => compareScored(a, b, false));
  const byTasteScore = hasActiveTaste
    ? [...scored].sort((a, b) => compareScored(a, b, true))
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
  const formatCounts = new Map<VideoRadarStoredFormat, number>();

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
 * `language`, `is_low_craft = false`, `media_unavailable IS NOT TRUE`, strict `views >= minViews`,
 * and strict canonical `video_format`.
 */
async function queryIndexedRadarCandidates(params: {
  supabase: SupabaseClient | null;
  targetClusters: string[];
  languageCode: string;
  formatFilter: VideoRadarFormatFilter;
  minViews?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  limit?: number;
}): Promise<RadarScoutReelRow[]> {
  const { supabase, targetClusters, languageCode, formatFilter } = params;
  if (!supabase) return [];

  const fetchLimit = Math.max(40, Math.min(200, params.limit ?? 150));
  const minViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews > 0
      ? Math.round(params.minViews)
      : 0;
  const postedSinceIso =
    typeof params.postedWithinDays === 'number' && params.postedWithinDays > 0
      ? new Date(Date.now() - params.postedWithinDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  const dbOrderColumn =
    params.sortBy === 'views'
      ? 'views'
      : params.sortBy === 'outlier_score'
        ? 'outlier_score'
        : params.sortBy === 'engagement_rate'
          ? 'engagement_rate'
          : 'posted_at';

  // Attempt 1: Full V2 indexed query (`niche_clusters` GIN overlap + `language` + `is_low_craft` + `video_format` + `views`)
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
      .order(dbOrderColumn, { ascending: false, nullsFirst: false })
      .limit(fetchLimit);

    if (!error && Array.isArray(data)) {
      return applyStrictRadarFilters(data as RadarScoutReelRow[], {
        minViews,
        formatFilter,
        postedWithinDays: params.postedWithinDays,
        keyword: params.keyword,
      });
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

  // Attempt 2: Legacy-schema-compatible fallback (`niche_tags` overlap + strict post-filter)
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
      .order(dbOrderColumn, { ascending: false, nullsFirst: false })
      .limit(fetchLimit);

    if (!error && Array.isArray(data)) {
      const langFiltered = (data as RadarScoutReelRow[]).filter((row) => {
        if (row.language && String(row.language).toLowerCase() !== languageCode) return false;
        return true;
      });
      return applyStrictRadarFilters(langFiltered, {
        minViews,
        formatFilter,
        postedWithinDays: params.postedWithinDays,
        keyword: params.keyword,
      });
    }
  } catch {
    // Return empty so cold-start scout can populate
  }

  return [];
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
  const storedFormat: VideoRadarStoredFormat =
    row.video_format && row.video_format !== 'unclassified'
      ? normalizeStoredVideoFormat(row.video_format)
      : fmt.primaryFormat;
  return {
    ...row,
    thumb_proxy_url:
      row.thumb_proxy_url || `/api/reels/${encodeURIComponent(row.shortcode)}/thumb`,
    video_format: storedFormat,
    video_format_secondary: row.video_format_secondary ?? fmt.secondaryFormat ?? null,
    format_source: row.format_source === 'ai_vision' ? 'ai_vision' : fmt.formatSource,
    format_confidence:
      typeof row.format_confidence === 'number' && Number.isFinite(row.format_confidence)
        ? row.format_confidence
        : fmt.numericConfidence,
  };
}

/**
 * Primary VideoRadar V2 read path (handles Page 1, `load-more`, and `Try Fresh Pull`):
 * - Per-user+profile+filter single-flight lock (zero cross-user or cross-filter lock collision).
 * - Fast indexed Supabase read + `user_seen_videos` exclusion (<400ms on warm pools, ZERO synchronous Vertex AI calls).
 * - Unbreakable strict filter enforcement (`minViews`, `videoFormat`, `postedWithinDays`, `keyword`)
 *   with ZERO silent relaxation or off-filter padding.
 * - Strict hybrid sourcing ratio (max 40–45% `creator_match`, min 55–60% `open_discovery`) on `fresh_mix`,
 *   or exact descending sort on `views`, `outlier_score`, `posted_at`, `engagement_rate`.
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
  const minViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews > 0
      ? Math.round(params.minViews)
      : 0;
  const sortBy: ReelsFeedSortBy = params.sortBy || 'fresh_mix';
  const freshPull = Boolean(params.freshPull);
  const resolvedParams = { ...params, scope, formatFilter, minViews, sortBy, freshPull };

  // Fast Supabase DB reads (`!freshPull`) NEVER acquire or block on the scrape single-flight lock!
  // Only explicit live ScrapeCreators `freshPull` scrapes coalesce per-user+filter (with a bounded 45s safety TTL).
  if (!freshPull) {
    return executeServeVideoRadarV2Feed(resolvedParams, deps);
  }

  const lockKey = buildUserFeedLockKey({
    userId: params.userId,
    profileId: params.profileId,
    scope,
    formatFilter,
    minViews,
    sortBy,
    postedWithinDays: params.postedWithinDays,
    keyword: params.keyword,
    freshPull: true,
  });

  const nowMs = Date.now();
  const existingEntry = inFlightFeedByUserLock.get(lockKey);
  if (existingEntry) {
    if (nowMs - existingEntry.startedAt < IN_FLIGHT_LOCK_TTL_MS) {
      return existingEntry.promise;
    }
    inFlightFeedByUserLock.delete(lockKey);
  }

  let runPromise!: Promise<VideoRadarV2FeedResult>;
  runPromise = executeServeVideoRadarV2Feed(resolvedParams, deps).finally(() => {
    const current = inFlightFeedByUserLock.get(lockKey);
    if (current && current.promise === runPromise) {
      inFlightFeedByUserLock.delete(lockKey);
    }
  });

  setBoundedMapEntry(
    inFlightFeedByUserLock,
    lockKey,
    { promise: runPromise, startedAt: nowMs },
    IN_FLIGHT_USER_LOCK_MAX
  );
  return runPromise;
}

async function executeServeVideoRadarV2Feed(
  params: VideoRadarV2FeedParams & {
    scope: VideoRadarScope;
    formatFilter: VideoRadarFormatFilter;
    minViews: number;
    sortBy: ReelsFeedSortBy;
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

  const strictFilterCriteria: StrictRadarFilterCriteria = {
    minViews: params.minViews,
    formatFilter: params.formatFilter,
    postedWithinDays: params.postedWithinDays,
    keyword: params.keyword,
    targetClusters,
  };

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
      sortBy: params.sortBy,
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

  const filterUnseen = (
    rows: RadarScoutReelRow[]
  ): { unseen: RadarScoutReelRow[]; excludedCount: number } => {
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

  const strictDbCandidates = applyStrictRadarFilters(rawCandidates, strictFilterCriteria);
  let { unseen: unseenCandidates, excludedCount: excludedSeenCount } = filterUnseen(strictDbCandidates);

  // Step 2: Decide between instant DB read vs. bounded Wave 1 cold scout (ONLY if < 6 unseen or explicit freshPull)
  let coldScoutMs = 0;
  let coldScoutResult: RadarScoutResult | null = null;
  let coldStartSeeding = false;
  let keysExhausted = false;
  let rateLimited = false;
  let warning: string | undefined;

  const hasStrictFilter =
    params.formatFilter !== 'all' ||
    params.minViews > 0 ||
    Boolean(params.postedWithinDays && params.postedWithinDays > 0) ||
    Boolean(params.keyword && params.keyword.trim());

  // Never block filtered warm/sparse reads on a multi-second synchronous ScrapeCreators cold wave;
  // return matching warm DB reels (or an honest empty state) immediately (<400ms) and let Step 5
  // trigger non-blocking background replenishment via radarScoutWorker.
  const needsColdWave =
    params.freshPull || (!hasStrictFilter && unseenCandidates.length < V2_COLD_START_MIN_POOL);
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
      // CRITICAL: Apply the exact same strict filter criteria to live cold-scout results so
      // low-view or off-format scraped reels can NEVER bypass filters or pad the batch!
      const strictColdReels = applyStrictRadarFilters(
        coldScoutResult.savedReels,
        strictFilterCriteria
      );
      if (strictColdReels.length > 0) {
        const merged = filterUnseen([...strictColdReels, ...unseenCandidates]);
        unseenCandidates = merged.unseen;
        excludedSeenCount += merged.excludedCount;
      }
    }

    // NEVER silently return HTTP 200 with [] when ScrapeCreators hit 429 or key exhaustion!
    if (unseenCandidates.length === 0) {
      if (rateLimited) {
        throw new AllScrapeCreatorsKeysRateLimitedError(
          warning ||
            'All ScrapeCreators API keys are temporarily rate limited. Please wait a moment and try again.'
        );
      }
      if (keysExhausted) {
        throw new AllScrapeCreatorsKeysExhaustedError(
          warning ||
            'All ScrapeCreators API keys are currently exhausted. Add or top up a key in Doppler.'
        );
      }
    }
  }

  // Step 3: Hybrid mix & diversity re-ranking (or exact metric sort)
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
    excludeCreatorHandles: params.excludeHandles,
    sessionSeed: params.sessionSeed || `${plan.dnaSignature}:${currentPage}`,
    tasteProfile,
  });
  const rankMs = Math.max(0, Math.round(performance.now() - rankStart));

  // Hard final assertion: guarantee ZERO reels violating minViews / videoFormat / postedWithinDays / keyword ever leave the server
  const strictlyVerifiedSelected = applyStrictRadarFilters(ranked.selected, strictFilterCriteria);
  const selectedReels = strictlyVerifiedSelected.map(sanitizeReelForClient);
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
    void incrementServeCountersAsync(supabase, strictlyVerifiedSelected).catch(() => undefined);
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

  const filterEmptyReason =
    selectedReels.length === 0
      ? buildFilterEmptyReason({
          formatFilter: params.formatFilter,
          minViews: params.minViews,
          postedWithinDays: params.postedWithinDays,
          keyword: params.keyword,
          backgroundScoutTriggered,
        })
      : null;

  const totalMs = Math.max(0, Math.round(performance.now() - totalStart));
  const freshLiveNewCount = coldScoutResult
    ? applyStrictRadarFilters(coldScoutResult.savedReels, strictFilterCriteria).length
    : 0;
  const dbRecycledCount = Math.max(
    0,
    selectedReels.length - Math.min(selectedReels.length, freshLiveNewCount)
  );
  const dbRatioPercent =
    selectedReels.length > 0 ? Math.round((dbRecycledCount / selectedReels.length) * 100) : 0;

  return {
    reels: selectedReels,
    total: unseenCandidates.length,
    hasMore:
      !keysExhausted &&
      selectedReels.length > 0 &&
      (remainingUnseenBuffer > 0 || backgroundScoutTriggered || selectedReels.length >= batchSize),
    nextPage: currentPage >= 11 ? 1 : currentPage + 1,
    unseenRemaining: remainingUnseenBuffer,
    coldStartSeeding: coldStartSeeding && selectedReels.length === 0,
    keysExhausted,
    rateLimited,
    ...(filterEmptyReason ? { filterEmptyReason } : {}),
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
      ...(filterEmptyReason ? { filterEmptyReason } : {}),
    },
    ...(warning ? { warning } : {}),
  };
}
