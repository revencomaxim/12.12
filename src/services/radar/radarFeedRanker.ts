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
  getSupabaseAdminClient,
  normalizeInstagramHandle,
  resolveEffectiveOutlierScore,
  type GlobalReelRow,
  type ReelsFeedSortBy,
} from '../reelsDatabaseService.ts';
import {
  evaluateReelLanguageAndQuality,
} from '../../../server/reelLanguageQualityFilter.ts';
import {
  extractPresenterPersonaFromTags,
  extractTriageMetadataFromTags,
  inferDeterministicPresenterPersona,
  interleaveCreatorsWindow,
  passesReadPathTriageFilter,
} from '../../../server/videoRadarTriageService.ts';
export { interleaveCreatorsWindow };
import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
} from '../../types/creatorPersonalization.ts';
import {
  normalizeLanguageCode,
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
  awaitInFlightRadarScoutForCluster,
  executeHybridRadarScout,
  isNicheAutoReplenishOnCooldown,
  isNicheAutoScoutOnCooldown,
  LOW_WATERMARK_UNSEEN,
  TARGET_RESERVOIR_UNSEEN,
  triggerBackgroundRadarScout,
  type RadarScoutChannel,
  type RadarScoutDependencies,
  type RadarScoutReelRow,
  type RadarScoutResult,
  type TriggerBackgroundScoutResponse,
} from './radarScoutWorker.ts';
import {
  enqueueRadarThumbnailsForR2Mirror,
  hasVerifiedR2ThumbUrl,
  RADAR_THUMB_MIRROR_CONCURRENCY,
} from './thumbnailMirrorService.ts';
import {
  deriveFallbackClustersFromPlan,
  isDomainMismatchForClusters,
} from './radarDomainGuard.ts';
import { triggerBackgroundFormatBackfill } from './formatClassifier.ts';
import {
  evaluateReelNicheEligibility,
  getAllowedAdjacentCanonicalNiches,
  isShockOrGraphicReel,
  mapCanonicalNicheToDefaultClusters,
  mapClustersToCanonicalNiches,
  triggerBackgroundNicheBackfill,
  type CanonicalVerifiedNiche,
  type NicheClassifiableReel,
  type NicheClassifierDependencies,
} from './nicheClassifier.ts';
import {
  CREATOR_AXIS_POOL_A_BOOST_SHARE,
  computeTasteAffinityScore,
  extractPresenterPersonaFromReel,
  getRadarTasteProfile,
  hasPinnedFeedMemoryItems,
  type RadarTasteProfile,
} from './radarTasteService.ts';
import type { RadarFeedTasteDiagnostics } from '../../types/reelsFeed.ts';

export { isDomainMismatchForClusters } from './radarDomainGuard.ts';

export const V2_DEFAULT_BATCH_SIZE = 12;
export const V2_DB_FETCH_LIMIT = 350;
export const V2_DEEP_SCAN_MAX_EXTRA_SLICES = 4;
export const V2_COLD_START_MIN_POOL = 6;
export const V2_REPLENISH_BUFFER_THRESHOLD = LOW_WATERMARK_UNSEEN; // 35
export const V2_TARGET_RESERVOIR_UNSEEN = TARGET_RESERVOIR_UNSEEN; // 80
export const V2_R2_VERIFIED_THUMB_BOOST = 6;
export const V2_CHANNEL_LOW_THRESHOLD = 10;
export const V2_LOW_POOL_UNIQUE_CREATORS_THRESHOLD = 12;
export const V2_AUTO_BG_UNSEEN_THRESHOLD = 18;
export const V2_AUTO_BG_LOW_POOL_CREATORS = 6;
export const V2_AUTO_BG_CHANNEL_LOW_THRESHOLD = 5;
export const V2_MAX_CREATOR_MATCH_RATIO = 0.45; // Max 40–45% creator_match -> min 55–60% open_discovery
export const V2_MAX_SINGLE_FORMAT_RATIO = 0.35; // Max 30–35% of any single format on All Formats
export const V2_DISCOVERY_DEFAULT_MIN_VIEWS = 2_500;
export const V2_DISCOVERY_DB_PREFILTER_MIN_VIEWS = 1_500;
export const V2_DISCOVERY_FRESH_OUTLIER_MAX_AGE_DAYS = 7;
export const V2_DISCOVERY_FRESH_MIN_OUTLIER = 1.5;
export const V2_DISCOVERY_DEFAULT_MAX_AGE_DAYS = 120;
export const V2_DISCOVERY_EVERGREEN_MIN_VIEWS = 50_000;
export const V2_EXCLUDE_HANDLES_RELAX_STEPS = [30, 12, 5, 0] as const;
export const MAX_SQL_EXCLUDE_SHORTCODES = 80;
export const V2_CAUGHT_UP_MESSAGE =
  'All caught up for now — try widening filters or check back shortly';

/**
 * PostgREST Crash Guard: NEVER pass hundreds of shortcodes into `.not('shortcode', 'in', ...)`.
 * Caps any SQL-side exclusion list to `<= 80` entries while full `Set` filtering runs in Node memory.
 */
export function capSqlExcludeShortcodes(
  shortcodes: ReadonlyArray<string> | null | undefined,
  maxItems = MAX_SQL_EXCLUDE_SHORTCODES
): string[] {
  if (!Array.isArray(shortcodes) || shortcodes.length === 0) return [];
  const cap = Math.max(0, Math.min(MAX_SQL_EXCLUDE_SHORTCODES, maxItems));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of shortcodes) {
    const code = String(raw || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * Lean projection for VideoRadar feed discovery queries: skips heavy `transcript`,
 * `ai_breakdown`, `deep_analysis_json`, and `dna_adapt_prep_json` blobs across 350-row pages
 * so Supabase reads stay sub-200ms while preserving all filtering, ranking, and card fields.
 */
const RADAR_FEED_LEAN_SELECT_COLUMNS = [
  'shortcode',
  'permalink',
  'creator_handle',
  'title',
  'caption',
  'thumb_r2_url',
  'thumb_source_url',
  'video_r2_url',
  'video_cached',
  'media_unavailable',
  'views',
  'likes',
  'comments',
  'outlier_score',
  'outlier_basis',
  'source_type',
  'engagement_rate',
  'posted_at',
  'last_stats_refresh_at',
  'niche_tags',
  'niche_clusters',
  'trend_keywords',
  'search_tags',
  'video_format',
  'video_format_secondary',
  'format_source',
  'format_confidence',
  'verified_niche',
  'niche_confidence',
  'is_shock_or_graphic',
  'is_low_craft',
  'language',
  'scout_channel',
  'serve_count',
  'last_served_at',
  'audio_title',
  'audio_artist',
  'audio_is_original',
  'duration_sec',
  'updated_at',
].join(',');

let leanSelectDisabledForMissingCol = false;

const IN_FLIGHT_USER_LOCK_MAX = 1_000;
const IN_FLIGHT_LOCK_TTL_MS = 45_000;
const RECENT_CREATORS_MAX_USERS = 2_000;
const RECENT_CREATORS_WINDOW = 16;
const FILTERED_COLD_WAVE_COOLDOWN_MS = 90_000;
const FILTERED_COLD_WAVE_MAX_ENTRIES = 500;

interface TimedFeedLockEntry {
  promise: Promise<VideoRadarV2FeedResult>;
  startedAt: number;
}

// Guards ONLY explicit live ScrapeCreators fresh-pull scrapes (never blocks fast Supabase DB reads)
const inFlightFeedByUserLock = new Map<string, TimedFeedLockEntry>();
const recentCreatorsByUserScope = new Map<string, string[]>();
const filteredColdWaveCooldownByKey = new Map<string, number>();

export function clearRadarFeedRankerCachesForTests(): void {
  inFlightFeedByUserLock.clear();
  recentCreatorsByUserScope.clear();
  filteredColdWaveCooldownByKey.clear();
  leanSelectDisabledForMissingCol = false;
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
  forceFresh?: boolean;
  manualTrigger?: boolean;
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
  const modeKey =
    params.freshPull || params.forceFresh
      ? 'fresh'
      : params.manualTrigger
        ? 'manual'
        : 'warm';
  return `${uid}:${pid}:${params.scope}:${params.formatFilter}:v${minViewsKey}:${sortKey}:d${daysKey}:k${kwKey}:${modeKey}`;
}

export interface StrictRadarFilterCriteria {
  minViews?: number;
  minOutlier?: number;
  minEngagement?: number;
  formatFilter?: VideoRadarFormatFilter | string | null;
  postedWithinDays?: number;
  keyword?: string;
  targetClusters?: string[];
  targetNichePillars?: string[];
  scope?: VideoRadarScope;
  languageCode?: string | null;
  targetLanguageLabel?: string | null;
  /** Enforces sensible discovery baseline (`views >= 2500` or fresh `<7d` `>= 1.5x` outlier, max age `120d` unless evergreen `>= 50K`) when `minViews === 0`. Defaults to `true`. */
  enforceDiscoveryQualityFloor?: boolean;
  nowMs?: number;
}

/**
 * Hard, unbreakable filter enforcement shared across DB post-read, cold-start scout merge,
 * and final pre-response assertion. NEVER relaxes or pads off-filter reels.
 */
export function applyStrictRadarFilters<T extends RadarScoutReelRow>(
  rows: T[],
  criteria: StrictRadarFilterCriteria
): T[] {
  const nowMs = criteria.nowMs ?? Date.now();
  const minViews =
    typeof criteria.minViews === 'number' && Number.isFinite(criteria.minViews) && criteria.minViews > 0
      ? Math.round(criteria.minViews)
      : 0;
  const minOutlier =
    typeof criteria.minOutlier === 'number' &&
    Number.isFinite(criteria.minOutlier) &&
    criteria.minOutlier > 0
      ? criteria.minOutlier
      : 0;
  const minEngagement =
    typeof criteria.minEngagement === 'number' &&
    Number.isFinite(criteria.minEngagement) &&
    criteria.minEngagement > 0
      ? criteria.minEngagement
      : 0;
  const enforceDiscoveryFloor = criteria.enforceDiscoveryQualityFloor !== false;
  const canonicalFormat = normalizeVideoRadarFormat(criteria.formatFilter);
  const postedWithinDays =
    typeof criteria.postedWithinDays === 'number' &&
    Number.isFinite(criteria.postedWithinDays) &&
    criteria.postedWithinDays > 0
      ? criteria.postedWithinDays
      : 0;
  const cutoffMs =
    postedWithinDays > 0 ? nowMs - postedWithinDays * 24 * 60 * 60 * 1000 : 0;
  const kw = String(criteria.keyword || '').trim().toLowerCase();
  const targetLangCode = criteria.languageCode
    ? normalizeLanguageCode(criteria.languageCode).code
    : 'auto';
  const targetLangLabel =
    criteria.targetLanguageLabel ||
    (targetLangCode !== 'auto' ? normalizeLanguageCode(targetLangCode).label : 'English');

  return rows.filter((row) => {
    if (row.media_unavailable === true) return false;
    if (row.is_low_craft === true) return false;

    // Hard global exclusion for shock/gross/medical shock-bait across ALL feeds & scopes
    if (isShockOrGraphicReel(row)) return false;

    // 0. Zero-leak positive niche gate + domain mismatch guard
    if (criteria.targetClusters && criteria.targetClusters.length > 0) {
      const eligibility = evaluateReelNicheEligibility(
        row,
        criteria.targetClusters,
        criteria.scope ?? 'my_niche'
      );
      if (!eligibility.eligible) {
        return false;
      }
    } else if (isDomainMismatchForClusters(row, criteria.targetClusters)) {
      return false;
    }

    // 0b. Strict language gate across ALL rows (even rows previously stamped `language = "en"`),
    //     inspecting caption, title, transcript, handle, tags, and audio metadata so off-language Reels never leak.
    if (targetLangCode && targetLangCode !== 'auto') {
      const rowLangNorm = row.language ? normalizeLanguageCode(row.language).code : 'auto';
      if (row.language && rowLangNorm !== 'auto' && rowLangNorm !== targetLangCode) {
        return false;
      }
      const rowTags = [
        ...(Array.isArray(row.search_tags) ? row.search_tags : []),
        ...(Array.isArray(row.trend_keywords) ? row.trend_keywords : []),
        ...(Array.isArray(row.niche_tags) ? row.niche_tags : []),
      ];
      const langCheck = evaluateReelLanguageAndQuality(
        {
          caption: [row.title, row.caption].filter(Boolean).join(' '),
          transcript: row.transcript ?? null,
          creatorHandle: row.creator_handle,
          hashtags: rowTags.length > 0 ? rowTags : null,
          audioTitle: row.audio_title ?? null,
          audioArtist: row.audio_artist ?? null,
          views: row.views,
          likes: row.likes,
          durationSec: row.duration_sec,
        },
        targetLangLabel,
        { allowVisualOnly: true }
      );
      if (!langCheck.allowed && langCheck.category === 'off_language') {
        return false;
      }
    }

    // 0c. Universal read-path triage & cache-poisoning cleanup guard:
    //     Immediately hides Hinglish/non-Latin disguised captions, IG-SEO/reach spam,
    //     occult homonyms, and previously triaged `spam:true` / `rel:<65` rows without re-scraping.
    const triageReadCheck = passesReadPathTriageFilter(
      {
        shortcode: row.shortcode,
        username: row.creator_handle,
        title: row.title,
        caption: row.caption,
        transcriptSnippet: row.transcript ?? null,
        views: row.views,
        likes: row.likes,
        comments: row.comments,
        search_tags: row.search_tags,
      },
      {
        targetNichePillars: criteria.targetNichePillars,
        targetLanguage:
          targetLangCode && targetLangCode !== 'auto' ? targetLangCode : 'all',
        strictNichePillarCheck: false,
      }
    );
    if (!triageReadCheck.allowed) {
      return false;
    }

    const viewsNum = typeof row.views === 'number' ? row.views : Number(row.views);
    const hasFiniteViews = Number.isFinite(viewsNum);
    const outlierNum =
      typeof row.outlier_score === 'number' ? row.outlier_score : Number(row.outlier_score);
    const postedMs = row.posted_at ? Date.parse(row.posted_at) : NaN;
    const ageDays = Number.isFinite(postedMs)
      ? Math.max(0, (nowMs - postedMs) / (24 * 60 * 60 * 1000))
      : null;

    // 1. Hard minimum views check (explicit user filter is strictly authoritative;
    //    when minViews === 0 on discovery feeds, enforce baseline quality & recency floor)
    if (minViews > 0) {
      if (!hasFiniteViews || viewsNum < minViews) {
        return false;
      }
    } else if (enforceDiscoveryFloor) {
      const isFreshOutlier =
        ageDays !== null &&
        ageDays < V2_DISCOVERY_FRESH_OUTLIER_MAX_AGE_DAYS &&
        Number.isFinite(outlierNum) &&
        outlierNum >= V2_DISCOVERY_FRESH_MIN_OUTLIER;
      const meetsDefaultViews = hasFiniteViews && viewsNum >= V2_DISCOVERY_DEFAULT_MIN_VIEWS;
      if (!meetsDefaultViews && !isFreshOutlier) {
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

    // 3b. Drop broken stub rows missing BOTH posted_at timestamp AND likes on discovery feeds
    if (enforceDiscoveryFloor) {
      const hasValidPostedTs = Number.isFinite(postedMs);
      const likesNum = Number(row.likes ?? 0);
      const hasPositiveLikes = Number.isFinite(likesNum) && likesNum > 0;
      if (!hasValidPostedTs && !hasPositiveLikes) {
        return false;
      }
    }

    // 3. Hard postedWithinDays recency check (or default 120d discovery max age unless evergreen >= 50K views)
    if (cutoffMs > 0) {
      if (!Number.isFinite(postedMs) || postedMs < cutoffMs) {
        return false;
      }
    } else if (enforceDiscoveryFloor && ageDays !== null && ageDays > V2_DISCOVERY_DEFAULT_MAX_AGE_DAYS) {
      const isEvergreenOutlier = hasFiniteViews && viewsNum >= V2_DISCOVERY_EVERGREEN_MIN_VIEWS;
      if (!isEvergreenOutlier) {
        return false;
      }
    }

    // 4. Hard minOutlier / minEngagement checks (using effective outlier fallback when stored value is null)
    if (minOutlier > 0) {
      const effectiveOutlier = resolveEffectiveOutlierScore(viewsNum, row.outlier_score);
      if (effectiveOutlier === null || effectiveOutlier < minOutlier) {
        return false;
      }
    }
    if (minEngagement > 0) {
      const rawEng =
        typeof row.engagement_rate === 'number'
          ? row.engagement_rate
          : Number(row.engagement_rate);
      const computedEng =
        Number.isFinite(rawEng) && rawEng > 0
          ? rawEng
          : hasFiniteViews && viewsNum > 0
            ? ((Math.max(0, Number(row.likes || 0)) + Math.max(0, Number(row.comments || 0))) /
                viewsNum) *
              100
            : NaN;
      if (!Number.isFinite(computedEng) || computedEng < minEngagement) {
        return false;
      }
    }

    // 5. Hard keyword check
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
  scoutingInProgress?: boolean;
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
  emptyReason?: 'filters_too_strict' | 'scout_exhausted' | 'upstream_error' | null;
}

export interface VideoRadarV2FeedResult {
  reels: GlobalReelRow[];
  total: number;
  hasMore: boolean;
  starterBatchCap?: number;
  liveScoutLocked?: boolean;
  scoutingInProgress?: boolean;
  nextPage: number;
  unseenRemaining: number;
  coldStartSeeding: boolean;
  keysExhausted: boolean;
  rateLimited: boolean;
  filterEmptyReason?: string | null;
  emptyReason?: 'filters_too_strict' | 'scout_exhausted' | 'upstream_error' | null;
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
  creatorPersona?: CreatorOnCameraPersona | string | null;
  /** True (default) activates the 65/35 Feed Memory + Persona / Broad Discovery blend when persona or memory signals exist; false serves 100% Broad Discovery. */
  tunedEnabled?: boolean;
  /** Alias for tunedEnabled; when omitted, falls back to persisted tasteProfile.memoryEnabled. */
  memoryEnabled?: boolean;
  targetLanguage?: string | null;
  minViews?: number;
  minOutlier?: number;
  minEngagement?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  batchSize?: number;
  page?: number;
  excludeIds?: string[];
  /** Rolling window of recently rendered normalized lowercase @creator_handle values to exclude from adjacent batches */
  excludeHandles?: string[];
  freshPull?: boolean;
  /** Explicit forced fresh batch/scout trigger from Batch New button */
  forceFresh?: boolean;
  /** Bypasses per-cluster background scout cooldown on explicit user action */
  bypassSearchCooldown?: boolean;
  /** True when user explicitly clicks "Load More Videos" / "Pull Fresh Videos" — awaits a bounded 12s fresh scout if warm pool is empty */
  manualTrigger?: boolean;
  /** True when user explicitly clicks "Load Fresh" / "Pull Fresh Videos" */
  explicitPull?: boolean;
  /** When true, skips writing delivered reels to `user_seen_videos` during fetch; client reports truly viewed shortcodes via POST /api/reels/mark-seen */
  deferSeenTracking?: boolean;
  /** When false, strictly serves warm cached global_reels ONLY — never fires cold-wave or background ScrapeCreators scouts unless `allowColdStartScout` is true for a true <6 unseen cold start. */
  allowLiveScout?: boolean;
  /** Allows ONE bounded cold-start scrape ONLY when Supabase returns < 6 unseen matching reels AND the 15-minute niche cooldown is clear (paid users only). */
  allowColdStartScout?: boolean;
  /** Allows bounded live scroll-replenishment waves (6s burst guard) when a paid user's active scroll hits the warm pool edge. */
  autoReplenish?: boolean;
  /** When true, reads strictly from the warm Supabase pool (skips synchronous cold-wave scraping) for silent background pre-batching */
  backgroundPrefetch?: boolean;
  /** Hard server-side starter batch cap (e.g. 12 for Free tier). Disables live/cold/background scraping and forces hasMore=false + liveScoutLocked=true. */
  starterBatchCap?: number;
  /** When true (Free starter batch), tops up `< starterBatchCap` niches from top cached English global_reels without touching ScrapeCreators. */
  allowGeneralEnglishFallback?: boolean;
  sessionSeed?: string;
}

export interface RadarFeedRankerDependencies {
  supabase?: SupabaseClient | null;
  scoutDeps?: RadarScoutDependencies;
  /** Optional custom scout runner for deterministic tests */
  runColdScoutImpl?: typeof executeHybridRadarScout;
  triggerBackgroundScoutImpl?: (
    params: Parameters<typeof triggerBackgroundRadarScout>[0]
  ) => TriggerBackgroundScoutResponse;
  triggerFormatBackfillImpl?: typeof triggerBackgroundFormatBackfill;
  triggerNicheBackfillImpl?: typeof triggerBackgroundNicheBackfill;
  nicheClassifierDeps?: NicheClassifierDependencies;
  skipFormatBackfill?: boolean;
  skipNicheBackfill?: boolean;
  skipR2Mirror?: boolean;
  awaitSeenWrite?: boolean;
}

/**
 * Pure outlier ranking boost (relevance-first era):
 * - Underperformers (`outlier_score < 1.0`) MUST receive `0` (never a positive boost).
 * - True outliers (`>= 2.0x`) scale strongly up to `48`; mild performers (`1.0x–1.99x`) scale up to `18`.
 * - Missing `outlier_score` fallback based on raw views is strictly capped low (`<= 8`)
 *   so raw vanity views NEVER overpower relevance + true outlier multiplier + engagement completeness.
 */
export function computeRadarOutlierBoost(
  outlierScore: number | null | undefined,
  views: number | null | undefined
): number {
  const outlier = typeof outlierScore === 'number' ? outlierScore : Number(outlierScore);
  const viewsNum = typeof views === 'number' ? views : Number(views);
  if (Number.isFinite(outlier) && outlier > 0) {
    if (outlier < 0.7) return -24;
    if (outlier < 1.0) return 0;
    if (outlier >= 2.0) {
      return Math.min(48, Math.log10(outlier + 1) * 38);
    }
    return Math.min(18, Math.log10(outlier + 1) * 28);
  }
  if (Number.isFinite(viewsNum) && viewsNum >= V2_DISCOVERY_DEFAULT_MIN_VIEWS) {
    return Math.min(8, Math.log10(viewsNum + 1) * 1.1);
  }
  return 0;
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

function isValidEngagementRate(reel: RadarScoutReelRow): boolean {
  const e = Number(reel.engagement_rate);
  if (!Number.isFinite(e) || e <= 0 || e > 100) return false;
  const views = Number(reel.views);
  const likes = Number(reel.likes || 0);
  const comments = Number(reel.comments || 0);
  if (Number.isFinite(views) && views > 0 && likes + comments > views) {
    return false;
  }
  return true;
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
  if (!isValidEngagementRate(reel)) return 0;
  return Number(reel.engagement_rate);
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
  /** User-bookmarked creator handles (`user_tracked_channels`) boosted inside Pool A on fresh_mix */
  trackedCreatorHandles?: Iterable<string>;
  sessionSeed?: string;
  tasteProfile?: RadarTasteProfile | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  tunedEnabled?: boolean;
  memoryEnabled?: boolean;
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
  personaMatchedCount: number;
  tunedMode: 'blended_65_35' | 'broad_100';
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

  const normalizedPersona = normalizeCreatorOnCameraPersona(params.creatorPersona);
  const tunedEnabled =
    typeof params.memoryEnabled === 'boolean'
      ? params.memoryEnabled
      : typeof params.tunedEnabled === 'boolean'
        ? params.tunedEnabled
        : tasteProfile?.memoryEnabled !== false;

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
    const sortPool =
      sortBy === 'views'
        ? (() => {
            const healthy = eligibleCandidates.filter((row) => {
              const hasDate = Boolean(row.posted_at && Number.isFinite(Date.parse(row.posted_at)));
              const hasLikes = Number(row.likes ?? 0) > 0;
              const hasComments = Number(row.comments ?? 0) > 0;
              return hasDate || hasLikes || hasComments;
            });
            return healthy.length > 0 ? healthy : eligibleCandidates;
          })()
        : eligibleCandidates;
    const ordered = [...sortPool].sort((a, b) => {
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
    let personaMatchedCount = 0;

    for (const row of ordered) {
      if (selectedRows.length >= batchSize) break;
      if (usedShortcodes.has(row.shortcode)) continue;
      const creator = normalizeInstagramHandle(row.creator_handle || '');
      if (creator && usedCreators.has(creator)) continue;

      usedShortcodes.add(row.shortcode);
      if (creator) usedCreators.add(creator);
      selectedRows.push(row);

      if (normalizedPersona !== 'any') {
        const detectedPersona =
          extractPresenterPersonaFromTags(row.search_tags) ||
          extractPresenterPersonaFromReel(row) ||
          'unknown';
        if (detectedPersona === normalizedPersona) personaMatchedCount += 1;
      }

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
      personaMatchedCount,
      tunedMode: 'broad_100',
    };
  }

  const positiveSignals = tasteProfile
    ? typeof tasteProfile.positiveSignalCount === 'number'
      ? tasteProfile.positiveSignalCount
      : tasteProfile.signalCount
    : 0;
  const hasActiveTaste = Boolean(
    tasteProfile && (positiveSignals > 0 || hasPinnedFeedMemoryItems(tasteProfile))
  );
  const trackedCreatorSet = new Set(
    Array.from(params.trackedCreatorHandles || [])
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );
  const hasTrackedCreators = trackedCreatorSet.size > 0;
  const hasPersonaPreference = normalizedPersona !== 'any';
  const isTunedBlended = tunedEnabled && (hasActiveTaste || hasPersonaPreference || hasTrackedCreators);
  const tunedMode: 'blended_65_35' | 'broad_100' = isTunedBlended ? 'blended_65_35' : 'broad_100';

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
    presenterPersona: string;
    isExactPersonaMatch: boolean;
    baseScore: number;
    broadScore: number;
    tasteScore: number;
    wasRecentCreator: boolean;
  }

  const computePersonaPoolAAdjustment = (
    detectedPersona: string
  ): { delta: number; isExactMatch: boolean } => {
    if (!hasPersonaPreference) return { delta: 0, isExactMatch: false };
    if (detectedPersona === normalizedPersona) {
      return { delta: 26, isExactMatch: true };
    }
    if (
      detectedPersona === 'unknown' ||
      (detectedPersona === 'couple' &&
        (normalizedPersona === 'female' || normalizedPersona === 'male'))
    ) {
      return { delta: 8, isExactMatch: false };
    }
    if (detectedPersona === 'group') {
      return { delta: 4, isExactMatch: false };
    }
    // Explicit opposite persona receives a soft Pool-A-only penalty (still eligible as fallback if sparse)
    return { delta: -18, isExactMatch: false };
  };

  const scored: ScoredCandidate[] = eligibleCandidates.map((reel) => {
    const channel = resolveScoutChannel(reel);
    const creator = normalizeInstagramHandle(reel.creator_handle || '');
    const format = classifyReelVideoFormat(reel).primaryFormat;
    const isAiVisionFormat = reel.format_source === 'ai_vision';
    const wasRecentCreator = Boolean(creator && recentCreatorSet.has(creator));
    const presenterPersona =
      extractPresenterPersonaFromTags(reel.search_tags) ||
      extractPresenterPersonaFromReel(reel) ||
      'unknown';

    // Relevance-first triage score boost (persisted `rel:NN` or `niche_confidence * 100`)
    const triageMeta = extractTriageMetadataFromTags(reel.search_tags);
    const derivedRelevance =
      triageMeta.relevanceScore !== null
        ? triageMeta.relevanceScore
        : typeof reel.niche_confidence === 'number' && Number.isFinite(reel.niche_confidence)
          ? Math.round(
              reel.niche_confidence <= 1
                ? reel.niche_confidence * 100
                : Math.min(100, reel.niche_confidence)
            )
          : null;
    const relevanceRankBoost =
      derivedRelevance === null
        ? 0
        : derivedRelevance >= 65
          ? 12 + ((derivedRelevance - 65) / 35) * 36
          : -40;

    // DNA cluster overlap boost
    const rowClusters = getRowClusters(reel);
    let overlapHits = 0;
    for (const c of rowClusters) {
      if (targetClusterSet.has(c)) overlapHits += 1;
    }
    const dnaClusterOverlapBoost = Math.min(36, overlapHits * 14);

    // Outlier & performance boost (underperformers < 1.0x receive 0; raw-view fallback capped low)
    const outlierBoost = computeRadarOutlierBoost(reel.outlier_score, reel.views);

    // Engagement completeness boost / missing-ENG penalty:
    // Ensures a 50K-view 6x niche outlier with valid ENG decisively outranks a 1.7M-view missing-ENG reel.
    const rawEngRate =
      typeof reel.engagement_rate === 'number' && Number.isFinite(reel.engagement_rate)
        ? reel.engagement_rate
        : 0;
    const validEng = isValidEngagementRate(reel);
    const engRate = validEng ? rawEngRate : 0;
    const likesCount =
      typeof reel.likes === 'number' && Number.isFinite(reel.likes) ? reel.likes : 0;
    const commentsCount =
      typeof reel.comments === 'number' && Number.isFinite(reel.comments) ? reel.comments : 0;
    const viewsCount = typeof reel.views === 'number' && Number.isFinite(reel.views) ? reel.views : 0;
    const countsPossible = viewsCount <= 0 || likesCount + commentsCount <= viewsCount;
    const hasValidEngagement = validEng || (countsPossible && (likesCount > 0 || commentsCount > 0));
    const engagementCompletenessBoost = hasValidEngagement
      ? 14 + (engRate >= 2 ? Math.min(8, engRate * 1.2) : 0)
      : -22;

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

    // Gentle boost for reels with verified persistent R2 thumbnails for instant zero-flicker scroll
    const verifiedR2ThumbBoost = hasVerifiedR2ThumbUrl(reel.thumb_r2_url)
      ? V2_R2_VERIFIED_THUMB_BOOST
      : 0;

    // Small controlled jitter so refreshes feel fresh without chaos
    const jitter = deterministicUnitJitter(sessionSeed, reel.shortcode) * 5.5;

    const baseScore =
      relevanceRankBoost +
      dnaClusterOverlapBoost +
      outlierBoost +
      engagementCompletenessBoost +
      recencyScore +
      aiVisionPriorityBoost +
      verifiedR2ThumbBoost -
      globalExposurePenalty -
      recentCreatorPenalty +
      jitter;

    // Pool B (Broad Discovery Outliers): ZERO taste boost and ZERO persona penalty, slightly higher outlier emphasis
    const broadScore = baseScore + outlierBoost * 0.15;

    // Pool A (Tuned + Persona): combines baseScore + bounded taste affinity (25% creator cap) + persona tier ladder
    let tasteScore = baseScore;
    let isExactPersonaMatch = false;
    if (isTunedBlended) {
      let tasteDelta = 0;
      if (hasActiveTaste) {
        const affinity = computeTasteAffinityScore(reel, tasteProfile, 28, {
          creatorBoostShare: CREATOR_AXIS_POOL_A_BOOST_SHARE,
        });
        tasteDelta = affinity.totalBoost;
        // Strict cap: positive taste boost never exceeds ~34% of combined score
        if (tasteDelta > 0 && baseScore > 0) {
          tasteDelta = Math.min(tasteDelta, baseScore * 0.52);
        }
      }
      const personaAdj = computePersonaPoolAAdjustment(presenterPersona);
      const trackedBoost = creator && trackedCreatorSet.has(creator) ? 22 : 0;
      isExactPersonaMatch = personaAdj.isExactMatch;
      tasteScore = baseScore + tasteDelta + personaAdj.delta + trackedBoost;
    } else if (hasPersonaPreference) {
      isExactPersonaMatch = presenterPersona === normalizedPersona;
    }

    return {
      reel,
      channel,
      creator,
      format,
      isAiVisionFormat,
      presenterPersona,
      isExactPersonaMatch,
      baseScore,
      broadScore,
      tasteScore,
      wasRecentCreator,
    };
  });

  const compareScored = (a: ScoredCandidate, b: ScoredCandidate, useTaste: boolean): number => {
    // When a specific format filter is active, strictly prioritize `ai_vision` verified reels ahead of `heuristic`
    if (formatFilter !== 'all' && a.isAiVisionFormat !== b.isAiVisionFormat) {
      return a.isAiVisionFormat ? -1 : 1;
    }
    return useTaste ? b.tasteScore - a.tasteScore : b.broadScore - a.broadScore;
  };

  const byExploreScore = [...scored].sort((a, b) => compareScored(a, b, false));
  const byTasteScore = isTunedBlended
    ? [...scored].sort((a, b) => compareScored(a, b, true))
    : byExploreScore;

  const creatorMatchExplorePool = byExploreScore.filter((c) => c.channel === 'creator_match');
  const openDiscoveryExplorePool = byExploreScore.filter((c) => c.channel !== 'creator_match');

  const creatorMatchTastePool = isTunedBlended
    ? byTasteScore.filter((c) => c.channel === 'creator_match')
    : creatorMatchExplorePool;
  const openDiscoveryTastePool = isTunedBlended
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
  const poolAFormats = new Set<VideoRadarStoredFormat>();

  const canPick = (
    cand: ScoredCandidate,
    opts: {
      enforceFormatCap: boolean;
      enforceRecentCreatorSkip: boolean;
      preferDistinctPoolAFormat?: boolean;
    }
  ): boolean => {
    if (usedShortcodes.has(cand.reel.shortcode)) return false;
    // HARD cap: maximum 1 reel per @creator_handle per batch
    if (cand.creator && usedCreators.has(cand.creator)) return false;
    if (opts.enforceRecentCreatorSkip && cand.wasRecentCreator) return false;
    if (opts.enforceFormatCap && formatFilter === 'all') {
      const currentFmtCount = formatCounts.get(cand.format) || 0;
      if (currentFmtCount >= maxSingleFormat) return false;
    }
    if (opts.preferDistinctPoolAFormat && formatFilter === 'all' && poolAFormats.has(cand.format)) {
      return false;
    }
    return true;
  };

  const pickNextFromPool = (
    pool: ScoredCandidate[],
    opts: {
      enforceFormatCap: boolean;
      enforceRecentCreatorSkip: boolean;
      preferDistinctPoolAFormat?: boolean;
    }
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
  let personaMatchedCount = 0;

  // True 65/35 Two-Pool Interleaver when Tuned is active: [T, T, B, T, T, B, ...]
  // Guarantees Math.round(batchSize * 0.35) Broad Discovery slots across all batch sizes (12->8/4, 10->6/4, 6->4/2)
  const targetExplorationSlots = Math.max(1, Math.round(batchSize * 0.35));
  for (let slot = 0; slot < batchSize; slot += 1) {
    const remainingSlotsAfter = batchSize - 1 - slot;
    const needsGuaranteedBroadSlot =
      isTunedBlended && explorationCount + remainingSlotsAfter < targetExplorationSlots;
    const useExploreMode = !isTunedBlended || slot % 3 === 2 || needsGuaranteedBroadSlot;

    const creatorPool = useExploreMode ? creatorMatchExplorePool : creatorMatchTastePool;
    const openPool = useExploreMode ? openDiscoveryExplorePool : openDiscoveryTastePool;

    const preferCreatorMatch =
      scope === 'my_niche' &&
      pickedCreatorMatch < maxCreatorMatch &&
      slot % 2 === 1 &&
      creatorPool.length > 0;

    const primaryPool = preferCreatorMatch ? creatorPool : openPool;
    const secondaryPool = preferCreatorMatch ? openPool : creatorPool;

    const pickWithLadders = (pool: ScoredCandidate[]): ScoredCandidate | null => {
      if (useExploreMode && isTunedBlended && formatFilter === 'all') {
        const distinctFmt = pickNextFromPool(pool, {
          enforceFormatCap: true,
          enforceRecentCreatorSkip: true,
          preferDistinctPoolAFormat: true,
        });
        if (distinctFmt) return distinctFmt;
      }
      return (
        pickNextFromPool(pool, {
          enforceFormatCap: true,
          enforceRecentCreatorSkip: true,
        }) ||
        pickNextFromPool(pool, {
          enforceFormatCap: true,
          enforceRecentCreatorSkip: false,
        }) ||
        pickNextFromPool(pool, {
          enforceFormatCap: false,
          enforceRecentCreatorSkip: false,
        })
      );
    };

    let picked = pickWithLadders(primaryPool);

    // Only fall back to the secondary pool if respecting the creator_match cap OR openPool is truly empty
    if (!picked) {
      const allowSecondary =
        secondaryPool === openPool ||
        pickedCreatorMatch < maxCreatorMatch ||
        !openPool.some(
          (c) => !usedShortcodes.has(c.reel.shortcode) && (!c.creator || !usedCreators.has(c.creator))
        );

      if (allowSecondary) {
        picked = pickWithLadders(secondaryPool);
      }
    }

    if (!picked) break;
    selected.push(picked);
    if (picked.channel === 'creator_match') pickedCreatorMatch += 1;
    else if (picked.channel === 'adjacent_craft') pickedAdjacent += 1;
    else pickedOpenDiscovery += 1;

    if (picked.isExactPersonaMatch) {
      personaMatchedCount += 1;
    }

    if (isTunedBlended && !useExploreMode) {
      tasteGuidedCount += 1;
      poolAFormats.add(picked.format);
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
    personaMatchedCount,
    tunedMode,
  };
}

/**
 * Fast, indexed Supabase query against `public.global_reels` using `niche_clusters` GIN overlap
 * (gracefully falling back to `niche_tags` if an unmigrated DB lacks `niche_clusters`),
 * `language`, `is_low_craft = false`, `media_unavailable IS NOT TRUE`, strict `views >= minViews`,
 * and strict canonical `video_format`.
 */
const CANONICAL_QUERY_CLUSTER_ALIASES: Record<CanonicalVerifiedNiche, readonly string[]> = {
  filmmaking: [
    'solo-filmmaking',
    'cinematic-storytelling',
    'cinematic-filmmaking',
    'visual-storytelling',
    'filmmaking',
    'cinematography',
    'videography',
    'video-editing',
    'color-grading',
    'camera-gear',
    'lighting-craft',
    'sound-music-craft',
    'mini-doc-storytelling',
  ],
  creator_growth: [
    'creator-education',
    'creator-growth',
    'content-strategy',
    'youtube-growth',
    'personal-branding',
  ],
  business_marketing: [
    'founder-storytelling',
    'business-marketing',
    'saas-growth',
    'agency-growth',
    'ecommerce-marketing',
  ],
  fitness: ['fitness-performance', 'fitness', 'strength-training', 'running-endurance'],
  tech_ai: ['tech-ai-building', 'tech-ai', 'ai-workflows', 'software-engineering'],
  cooking_food: ['culinary-craft', 'cooking-food', 'specialty-coffee', 'baking'],
  travel_vanlife: ['travel-outdoor', 'travel-vanlife'],
  fashion_style: ['fashion-style'],
  beauty_skincare: ['beauty-skincare'],
  interior_home: ['interior-home', 'design-architecture'],
  automotive: ['automotive'],
  finance: ['finance-career', 'personal-finance'],
  entertainment_lifestyle: ['entertainment-lifestyle'],
  medical_shock: [],
  other: [],
};

/**
 * Expands cluster slugs ONLY for widening the indexed Postgres lookup so compound DNA strings
 * like "Cinematic Filmmaking + Visual Storytelling" match rows stamped with sibling filmmaking
 * clusters (`filmmaking`, `cinematic-filmmaking`, `visual-storytelling`, `color-grading`, etc.).
 * Strict JS filtering (`applyStrictRadarFilters`) still validates against the user's true clusters.
 */
export function expandTargetClustersForQuery(
  targetClusters: readonly string[],
  scope: VideoRadarScope = 'my_niche'
): string[] {
  const out = new Set<string>();
  for (const c of targetClusters) {
    const clean = String(c || '').trim().toLowerCase();
    if (clean) out.add(clean);
  }
  const canonicalNiches =
    scope === 'adjacent_craft'
      ? getAllowedAdjacentCanonicalNiches(targetClusters)
      : mapClustersToCanonicalNiches(targetClusters);

  for (const niche of canonicalNiches) {
    if (niche === 'medical_shock' || niche === 'other') continue;
    for (const defCluster of mapCanonicalNicheToDefaultClusters(niche)) {
      out.add(defCluster);
    }
    for (const alias of CANONICAL_QUERY_CLUSTER_ALIASES[niche] || []) {
      out.add(alias);
    }
  }
  return Array.from(out);
}

/**
 * Fast, indexed Supabase query against `public.global_reels` using `niche_clusters` GIN overlap
 * (gracefully falling back to `verified_niche` or `niche_tags` if rows are unbackfilled or unmigrated),
 * nullable-safe `is_low_craft` / `is_shock_or_graphic` / `language` handling, `media_unavailable IS NOT TRUE`,
 * strict `views >= minViews`, and strict canonical `video_format`.
 */
export async function queryIndexedRadarCandidates(params: {
  supabase: SupabaseClient | null;
  targetClusters: string[];
  scope: VideoRadarScope;
  languageCode: string;
  targetLanguageLabel?: string;
  formatFilter: VideoRadarFormatFilter;
  minViews?: number;
  minOutlier?: number;
  minEngagement?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  enforceDiscoveryQualityFloor?: boolean;
  limit?: number;
  offset?: number;
  verifiedNicheOnly?: boolean;
}): Promise<{
  candidates: RadarScoutReelRow[];
  unverifiedSample: NicheClassifiableReel[];
  rawRowCount: number;
  sourceAttempt: 'niche_clusters' | 'verified_niche' | 'niche_tags' | 'none';
}> {
  const { supabase, targetClusters, scope, languageCode, targetLanguageLabel, formatFilter } = params;
  // Never run an unfiltered global scan across all niches if targetClusters is empty
  if (!supabase || !Array.isArray(targetClusters) || targetClusters.length === 0) {
    return { candidates: [], unverifiedSample: [], rawRowCount: 0, sourceAttempt: 'none' };
  }

  const fetchLimit = Math.max(40, Math.min(400, params.limit ?? V2_DB_FETCH_LIMIT));
  const offset = Math.max(0, Math.floor(params.offset ?? 0));
  const minViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews > 0
      ? Math.round(params.minViews)
      : 0;
  const minOutlier =
    typeof params.minOutlier === 'number' &&
    Number.isFinite(params.minOutlier) &&
    params.minOutlier > 0
      ? params.minOutlier
      : 0;
  const minEngagement =
    typeof params.minEngagement === 'number' &&
    Number.isFinite(params.minEngagement) &&
    params.minEngagement > 0
      ? params.minEngagement
      : 0;
  const enforceDiscoveryQualityFloor = params.enforceDiscoveryQualityFloor !== false;
  // Push baseline view floor into Postgres so 122/236/822-view duds never consume fetch slots
  const dbMinViews =
    minViews > 0
      ? minViews
      : enforceDiscoveryQualityFloor
        ? V2_DISCOVERY_DB_PREFILTER_MIN_VIEWS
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

  const expandedClusters = expandTargetClustersForQuery(targetClusters, scope);
  const canonicalNiches = (
    scope === 'adjacent_craft'
      ? getAllowedAdjacentCanonicalNiches(targetClusters)
      : mapClustersToCanonicalNiches(targetClusters)
  ).filter((n) => n !== 'medical_shock' && n !== 'other');
  const safeLangCode =
    languageCode && /^[a-z]{2,3}$/i.test(languageCode) ? languageCode.toLowerCase() : 'auto';

  const collectUnverified = (rows: RadarScoutReelRow[]): NicheClassifiableReel[] =>
    rows.filter((r) => !r.verified_niche).slice(0, 25);

  const filterCandidates = (rows: RadarScoutReelRow[]): RadarScoutReelRow[] =>
    applyStrictRadarFilters(rows, {
      minViews,
      minOutlier,
      minEngagement,
      formatFilter,
      postedWithinDays: params.postedWithinDays,
      keyword: params.keyword,
      targetClusters,
      scope,
      languageCode: safeLangCode,
      targetLanguageLabel,
      enforceDiscoveryQualityFloor,
    });

  const applyCommonPostgrestClauses = <Q extends Record<string, unknown>>(qInput: Q): Q => {
    let q = qInput;
    if (typeof (q as { not?: unknown }).not === 'function') {
      q = (q as unknown as { not: (col: string, op: string, val: unknown) => Q }).not(
        'is_low_craft',
        'is',
        true
      );
      q = (q as unknown as { not: (col: string, op: string, val: unknown) => Q }).not(
        'is_shock_or_graphic',
        'is',
        true
      );
    }
    if (safeLangCode !== 'auto' && typeof (q as { or?: unknown }).or === 'function') {
      q = (q as unknown as { or: (clause: string) => Q }).or(
        `language.is.null,language.eq.${safeLangCode},language.eq.auto`
      );
    }
    if (formatFilter !== 'all' && typeof (q as { eq?: unknown }).eq === 'function') {
      q = (q as unknown as { eq: (col: string, val: unknown) => Q }).eq(
        'video_format',
        formatFilter
      );
    }
    if (dbMinViews > 0 && typeof (q as { gte?: unknown }).gte === 'function') {
      q = (q as unknown as { gte: (col: string, val: unknown) => Q }).gte('views', dbMinViews);
    }
    if (minOutlier > 0 && typeof (q as { gte?: unknown }).gte === 'function') {
      q = (q as unknown as { gte: (col: string, val: unknown) => Q }).gte(
        'outlier_score',
        minOutlier
      );
    }
    if (minEngagement > 0 && typeof (q as { gte?: unknown }).gte === 'function') {
      q = (q as unknown as { gte: (col: string, val: unknown) => Q }).gte(
        'engagement_rate',
        minEngagement
      );
    }
    if (postedSinceIso && typeof (q as { gte?: unknown }).gte === 'function') {
      q = (q as unknown as { gte: (col: string, val: unknown) => Q }).gte(
        'posted_at',
        postedSinceIso
      );
    }
    return q;
  };

  const applyPagination = <Q extends Record<string, unknown>>(qOrdered: Q): Promise<{ data: unknown; error: { message?: string } | null }> => {
    if (offset > 0 && typeof (qOrdered as { range?: unknown }).range === 'function') {
      return (
        qOrdered as unknown as {
          range: (from: number, to: number) => Promise<{ data: unknown; error: { message?: string } | null }>;
        }
      ).range(offset, offset + fetchLimit - 1);
    }
    return (
      qOrdered as unknown as {
        limit: (n: number) => Promise<{ data: unknown; error: { message?: string } | null }>;
      }
    ).limit(fetchLimit);
  };

  const selectColumns = leanSelectDisabledForMissingCol ? '*' : RADAR_FEED_LEAN_SELECT_COLUMNS;

  let totalRawRows = 0;

  // Attempt 1: Full V2 indexed query (`niche_clusters` GIN overlap with sibling expansion + nullable-safe flags/language)
  if (!params.verifiedNicheOnly) {
    for (const cols of selectColumns === '*' ? ['*'] : [selectColumns, '*']) {
      try {
        let q = supabase
          .from('global_reels')
          .select(cols)
          .overlaps('niche_clusters', expandedClusters)
          .or('media_unavailable.is.null,media_unavailable.eq.false');

        q = applyCommonPostgrestClauses(q as unknown as Record<string, unknown>) as unknown as typeof q;

        const qOrdered = q.order(dbOrderColumn, { ascending: false, nullsFirst: false });
        const { data, error } = await applyPagination(qOrdered as unknown as Record<string, unknown>);

        if (!error && Array.isArray(data)) {
          const typedRows = data as RadarScoutReelRow[];
          totalRawRows = Math.max(totalRawRows, typedRows.length);
          const unverifiedSample = collectUnverified(typedRows);
          const candidates = filterCandidates(typedRows);
          return {
            candidates,
            unverifiedSample,
            rawRowCount: totalRawRows,
            sourceAttempt: 'niche_clusters',
          };
        } else if (error) {
          const errMsg = String(error.message || '').toLowerCase();
          if (cols !== '*' && (errMsg.includes('column') || errMsg.includes('does not exist'))) {
            leanSelectDisabledForMissingCol = true;
            continue;
          }
          const isMissingV2Column =
            errMsg.includes('niche_clusters') ||
            errMsg.includes('is_low_craft') ||
            errMsg.includes('is_shock_or_graphic') ||
            errMsg.includes('verified_niche') ||
            errMsg.includes('language') ||
            errMsg.includes('video_format');
          if (!isMissingV2Column) {
            console.warn('[RadarFeedRanker] Indexed V2 query warning:', error.message);
          }
          break;
        }
      } catch (err) {
        console.warn(
          '[RadarFeedRanker] Indexed V2 query error:',
          err instanceof Error ? err.message : String(err)
        );
        break;
      }
    }
  }

  // Attempt 1b: Canonical `verified_niche` indexed fallback (recovers valid niche reels whose `niche_clusters` lacked compound slugs)
  if (canonicalNiches.length > 0) {
    const activeCols = leanSelectDisabledForMissingCol ? '*' : RADAR_FEED_LEAN_SELECT_COLUMNS;
    for (const cols of activeCols === '*' ? ['*'] : [activeCols, '*']) {
      try {
        const baseQuery = supabase.from('global_reels').select(cols);
        if (typeof (baseQuery as unknown as { in?: unknown }).in === 'function') {
          let q = (
            baseQuery as unknown as { in: (col: string, vals: readonly string[]) => typeof baseQuery }
          )
            .in('verified_niche', canonicalNiches)
            .or('media_unavailable.is.null,media_unavailable.eq.false');

          q = applyCommonPostgrestClauses(q as unknown as Record<string, unknown>) as unknown as typeof q;

          const qOrdered = q.order(dbOrderColumn, { ascending: false, nullsFirst: false });
          const { data, error } = await applyPagination(qOrdered as unknown as Record<string, unknown>);

          if (!error && Array.isArray(data)) {
            const typedRows = data as RadarScoutReelRow[];
            totalRawRows = Math.max(totalRawRows, typedRows.length);
            const unverifiedSample = collectUnverified(typedRows);
            const candidates = filterCandidates(typedRows);
            if (candidates.length > 0 || params.verifiedNicheOnly) {
              return {
                candidates,
                unverifiedSample,
                rawRowCount: totalRawRows,
                sourceAttempt: 'verified_niche',
              };
            }
            break;
          } else if (error) {
            const errMsg = String(error.message || '').toLowerCase();
            if (cols !== '*' && (errMsg.includes('column') || errMsg.includes('does not exist'))) {
              leanSelectDisabledForMissingCol = true;
              continue;
            }
            break;
          }
        }
        break;
      } catch {
        break;
      }
    }
  }

  if (params.verifiedNicheOnly) {
    return { candidates: [], unverifiedSample: [], rawRowCount: totalRawRows, sourceAttempt: 'none' };
  }

  // Attempt 2: Legacy-schema-compatible fallback (`niche_tags` overlap + strict post-filter; NEVER unfiltered global scan)
  try {
    let q = supabase
      .from('global_reels')
      .select('*')
      .overlaps('niche_tags', expandedClusters)
      .or('media_unavailable.is.null,media_unavailable.eq.false');

    if (formatFilter !== 'all' && typeof (q as { eq?: unknown }).eq === 'function') {
      q = q.eq('video_format', formatFilter);
    }
    if (dbMinViews > 0) {
      q = q.gte('views', dbMinViews);
    }
    if (minOutlier > 0) {
      q = q.gte('outlier_score', minOutlier);
    }
    if (minEngagement > 0) {
      q = q.gte('engagement_rate', minEngagement);
    }
    if (postedSinceIso) {
      q = q.gte('posted_at', postedSinceIso);
    }

    const qOrdered = q.order(dbOrderColumn, { ascending: false, nullsFirst: false });
    const { data, error } = await applyPagination(qOrdered as unknown as Record<string, unknown>);

    if (!error && Array.isArray(data)) {
      const typedRows = data as RadarScoutReelRow[];
      totalRawRows = Math.max(totalRawRows, typedRows.length);
      const unverifiedSample = collectUnverified(typedRows);
      const candidates = filterCandidates(typedRows);
      return {
        candidates,
        unverifiedSample,
        rawRowCount: totalRawRows,
        sourceAttempt: 'niche_tags',
      };
    }
  } catch {
    // Return empty so cold-start scout can populate
  }

  return { candidates: [], unverifiedSample: [], rawRowCount: totalRawRows, sourceAttempt: 'none' };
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

async function loadUserTrackedHandlesForRanker(params: {
  userId: string;
  supabase: SupabaseClient | null;
}): Promise<string[]> {
  const { userId, supabase } = params;
  if (!supabase || !userId || userId === 'guest' || userId === 'local-user' || /^guest[:_-]/i.test(userId)) {
    return [];
  }
  try {
    const { data, error } = await supabase
      .from('user_tracked_channels')
      .select('creator_handle')
      .eq('user_id', userId);
    if (error || !Array.isArray(data)) return [];
    return Array.from(
      new Set(
        (data as Array<{ creator_handle?: string }>)
          .map((r) => normalizeInstagramHandle(r.creator_handle || ''))
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

async function opportunisticBackfillPresenterAndFormatAsync(
  supabase: SupabaseClient | null,
  reels: RadarScoutReelRow[]
): Promise<void> {
  if (!supabase || reels.length === 0) return;
  const patchList: Array<{
    shortcode: string;
    search_tags?: string[];
    video_format?: VideoRadarStoredFormat;
  }> = [];

  for (const row of reels.slice(0, 12)) {
    const shortcode = String(row.shortcode || '').trim();
    if (!shortcode) continue;
    const existingTags = Array.isArray(row.search_tags) ? [...row.search_tags] : [];
    const existingPresenter = extractPresenterPersonaFromTags(existingTags);
    const fmtResult = classifyReelVideoFormat(row);
    const needsFormat =
      (!row.video_format || row.video_format === 'unclassified') &&
      fmtResult.primaryFormat !== 'unclassified';
    const inferredPresenter =
      !existingPresenter || existingPresenter === 'unknown'
        ? inferDeterministicPresenterPersona(
            {
              shortcode,
              username: row.creator_handle,
              title: row.title,
              caption: row.caption,
              search_tags: existingTags,
            },
            fmtResult.primaryFormat
          )
        : 'unknown';
    const needsPresenter =
      (!existingPresenter || existingPresenter === 'unknown') &&
      inferredPresenter !== 'unknown';
    if (!needsFormat && !needsPresenter) continue;

    const patch: {
      shortcode: string;
      search_tags?: string[];
      video_format?: VideoRadarStoredFormat;
    } = { shortcode };
    if (needsFormat) {
      patch.video_format = fmtResult.primaryFormat;
    }
    if (needsPresenter) {
      const cleanedTags = existingTags.filter(
        (t) => typeof t === 'string' && !t.toLowerCase().startsWith('presenter:')
      );
      patch.search_tags = [...cleanedTags, `presenter:${inferredPresenter}`];
    }
    patchList.push(patch);
  }

  for (const patch of patchList) {
    try {
      const fields: Record<string, unknown> = {};
      if (patch.video_format) fields.video_format = patch.video_format;
      if (patch.search_tags) fields.search_tags = patch.search_tags;
      const updateQuery = supabase.from('global_reels').update(fields);
      if (typeof (updateQuery as unknown as { eq?: unknown }).eq === 'function') {
        await (updateQuery as unknown as { eq: (col: string, val: string) => Promise<unknown> }).eq(
          'shortcode',
          patch.shortcode
        );
      }
    } catch {
      // Non-fatal opportunistic backfill
    }
  }
}

export function sanitizeReelForClient(row: RadarScoutReelRow): GlobalReelRow {
  const fmt = classifyReelVideoFormat(row);
  const storedFormat: VideoRadarStoredFormat =
    row.video_format && row.video_format !== 'unclassified'
      ? normalizeStoredVideoFormat(row.video_format)
      : fmt.primaryFormat;
  const directThumbR2Url =
    typeof row.thumb_r2_url === 'string' && /^https?:\/\//i.test(row.thumb_r2_url.trim())
      ? row.thumb_r2_url.trim()
      : null;
  const effectiveOutlierScore = resolveEffectiveOutlierScore(row.views, row.outlier_score);
  const effectiveOutlierBasis =
    row.outlier_basis ||
    (effectiveOutlierScore !== null &&
    !(typeof row.outlier_score === 'number' && Number.isFinite(row.outlier_score) && row.outlier_score > 0)
      ? 'niche'
      : row.outlier_basis ?? null);
  return {
    ...row,
    outlier_score: effectiveOutlierScore,
    outlier_basis: effectiveOutlierBasis,
    thumb_r2_url: directThumbR2Url,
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
 * - Bounded Wave 1 cold scout ONLY on true cold start (< 6 unseen reels), explicit `freshPull`,
 *   or explicit `manualTrigger` when warm DB pool has 0 unseen reels.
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
  const freshPull = Boolean(params.freshPull || params.forceFresh);
  const manualTrigger = Boolean(params.manualTrigger);
  const bypassSearchCooldown = Boolean(
    params.bypassSearchCooldown || params.manualTrigger || params.forceFresh || freshPull
  );
  const deferSeenTracking = Boolean(params.deferSeenTracking);
  const backgroundPrefetch = Boolean(params.backgroundPrefetch);
  const resolvedParams = {
    ...params,
    scope,
    formatFilter,
    minViews,
    sortBy,
    freshPull,
    forceFresh: Boolean(params.forceFresh),
    bypassSearchCooldown,
    manualTrigger,
    deferSeenTracking,
    backgroundPrefetch,
  };

  // Fast Supabase DB reads (`!freshPull && !manualTrigger`) NEVER acquire or block on the scrape single-flight lock!
  // Explicit live scrapes (`freshPull` or `manualTrigger`) coalesce per-user+filter (bounded 45s safety TTL)
  // so duplicate clicks never spawn duplicate ScrapeCreators spend or return HTTP 409.
  if (!freshPull && !manualTrigger) {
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
    freshPull,
    forceFresh: Boolean(params.forceFresh),
    manualTrigger,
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
    forceFresh?: boolean;
    bypassSearchCooldown?: boolean;
    manualTrigger: boolean;
  },
  deps?: RadarFeedRankerDependencies
): Promise<VideoRadarV2FeedResult> {
  const totalStart = performance.now();
  const userId = String(params.userId || '').trim();
  const profileId = String(params.profileId || 'default').trim() || 'default';
  const starterBatchCap =
    typeof params.starterBatchCap === 'number' && Number.isFinite(params.starterBatchCap) && params.starterBatchCap > 0
      ? Math.max(1, Math.min(24, Math.floor(params.starterBatchCap)))
      : undefined;
  const requestedBatchSize = Math.max(6, Math.min(24, Math.round(params.batchSize ?? V2_DEFAULT_BATCH_SIZE)));
  const batchSize = starterBatchCap ? Math.min(requestedBatchSize, starterBatchCap) : requestedBatchSize;
  const currentPage = starterBatchCap ? 1 : Math.max(1, Math.min(11, Math.round(params.page ?? 1)));
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();

  const resolvedCreatorPersona = normalizeCreatorOnCameraPersona(
    params.creatorPersona ??
      (params.creatorDna && typeof params.creatorDna === 'object'
        ? (params.creatorDna as { creatorPersona?: unknown }).creatorPersona
        : undefined)
  );
  const explicitMemoryToggle =
    typeof params.memoryEnabled === 'boolean'
      ? params.memoryEnabled
      : typeof params.tunedEnabled === 'boolean'
        ? params.tunedEnabled
        : undefined;

  const plan: DnaRadarPlan = await resolveAndCacheDnaRadarPlan({
    userId,
    profileId,
    creatorDna: params.creatorDna,
    primaryNiche: params.primaryNiche,
    secondaryNiches: params.secondaryNiches,
    targetAudience: params.targetAudience,
    dnaKeywords: params.dnaKeywords,
    creatorPersona: resolvedCreatorPersona,
    targetLanguage: params.targetLanguage,
    formatFilter: params.formatFilter,
    supabase,
  });

  // Always derive fallback clusters from the user's Creator DNA plan so we NEVER run an unfiltered global scan
  const targetClusters = deriveFallbackClustersFromPlan(plan, params.scope);
  const enforceDiscoveryQualityFloor = (params.scope as string) !== 'tracked';

  const strictFilterCriteria: StrictRadarFilterCriteria = {
    minViews: params.minViews,
    minOutlier: params.minOutlier,
    minEngagement: params.minEngagement,
    formatFilter: params.formatFilter,
    postedWithinDays: params.postedWithinDays,
    keyword: params.keyword,
    targetClusters,
    targetNichePillars: params.scope === 'adjacent_craft' ? [] : plan.nichePillars,
    scope: params.scope,
    languageCode: plan.targetLanguageCode,
    targetLanguageLabel: plan.targetLanguageLabel,
    enforceDiscoveryQualityFloor,
  };

  // Preserve most-recent-first ordering of client excludeHandles (deduped, capped at 30)
  const normalizedExcludeHandles: string[] = [];
  const seenExcludeHandleSet = new Set<string>();
  for (const rawHandle of params.excludeHandles || []) {
    const h = normalizeInstagramHandle(rawHandle);
    if (!h || seenExcludeHandleSet.has(h)) continue;
    seenExcludeHandleSet.add(h);
    normalizedExcludeHandles.push(h);
    if (normalizedExcludeHandles.length >= 30) break;
  }

  const countEffectiveUniqueCreators = (
    rows: RadarScoutReelRow[],
    excludedHandles: readonly string[]
  ): number => {
    const excludedSet = new Set(excludedHandles);
    const uniqueCreators = new Set<string>();
    let anonymousIndex = 0;
    for (const row of rows) {
      const creator = normalizeInstagramHandle(row.creator_handle || '');
      if (creator) {
        if (excludedSet.has(creator)) continue;
        uniqueCreators.add(creator);
      } else {
        anonymousIndex += 1;
        uniqueCreators.add(`__anon_${row.shortcode || anonymousIndex}`);
      }
    }
    return uniqueCreators.size;
  };

  // Step 1: Parallel fast indexed DB read (up to 350 rows) + single-source seen set read + taste profile + tracked handles read
  const dbStart = performance.now();
  const [dbQueryResult, seenSet, tasteProfile, trackedHandles] = await Promise.all([
    queryIndexedRadarCandidates({
      supabase,
      targetClusters,
      scope: params.scope,
      languageCode: plan.targetLanguageCode,
      targetLanguageLabel: plan.targetLanguageLabel,
      formatFilter: params.formatFilter,
      minViews: params.minViews,
      minOutlier: params.minOutlier,
      minEngagement: params.minEngagement,
      postedWithinDays: params.postedWithinDays,
      keyword: params.keyword,
      sortBy: params.sortBy,
      enforceDiscoveryQualityFloor,
      limit: V2_DB_FETCH_LIMIT,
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
    loadUserTrackedHandlesForRanker({
      userId,
      supabase,
    }),
  ]);
  const rawCandidates = dbQueryResult.candidates;
  const unverifiedNicheSample = dbQueryResult.unverifiedSample;
  const dbMs = Math.max(0, Math.round(performance.now() - dbStart));
  const tunedEnabled =
    explicitMemoryToggle !== undefined
      ? explicitMemoryToggle
      : tasteProfile.memoryEnabled !== false;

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

  // Step 1b: Deep Unseen DB Multi-Slice Scan!
  // Active users can easily see the newest 350 rows in `global_reels`. Instead of declaring
  // the warm DB empty when Slice 0 (0..349) was mostly seen, scan up to 4 additional indexed
  // slices (350..699, 700..1049, 1050..1399, 1400..1749) AND union `verified_niche` rows if needed — all strictly filtered.
  const deepScanTargetUnseen = Math.max(batchSize * 2, 24);
  let dbMayHaveMoreBeyondScan = dbQueryResult.rawRowCount >= V2_DB_FETCH_LIMIT;
  if (supabase && unseenCandidates.length < deepScanTargetUnseen) {
    if (dbQueryResult.rawRowCount >= V2_DB_FETCH_LIMIT) {
      let lastSliceWasFull = true;
      for (let sliceIdx = 1; sliceIdx <= V2_DEEP_SCAN_MAX_EXTRA_SLICES; sliceIdx += 1) {
        if (unseenCandidates.length >= deepScanTargetUnseen) break;
        const deeperSlice = await queryIndexedRadarCandidates({
          supabase,
          targetClusters,
          scope: params.scope,
          languageCode: plan.targetLanguageCode,
          targetLanguageLabel: plan.targetLanguageLabel,
          formatFilter: params.formatFilter,
          minViews: params.minViews,
          minOutlier: params.minOutlier,
          minEngagement: params.minEngagement,
          postedWithinDays: params.postedWithinDays,
          keyword: params.keyword,
          sortBy: params.sortBy,
          enforceDiscoveryQualityFloor,
          limit: V2_DB_FETCH_LIMIT,
          offset: sliceIdx * V2_DB_FETCH_LIMIT,
        });
        if (deeperSlice.candidates.length > 0) {
          const deeperStrict = applyStrictRadarFilters(
            deeperSlice.candidates,
            strictFilterCriteria
          );
          const mergedDeep = filterUnseen([...unseenCandidates, ...deeperStrict]);
          unseenCandidates = mergedDeep.unseen;
          excludedSeenCount += mergedDeep.excludedCount;
        }
        lastSliceWasFull = deeperSlice.rawRowCount >= V2_DB_FETCH_LIMIT;
        if (!lastSliceWasFull) {
          break;
        }
      }
      dbMayHaveMoreBeyondScan = lastSliceWasFull;
    }

    // If Attempt 1 (`niche_clusters`) yielded < batchSize unseen reels (including sparse strict-filter
    // queries like 100K+ Talking Head), also union canonical `verified_niche` rows so valid verified
    // reels missing compound slugs are always recovered from warm DB before any live scrape.
    if (
      unseenCandidates.length < batchSize &&
      dbQueryResult.sourceAttempt === 'niche_clusters' &&
      (!params.manualTrigger || dbQueryResult.rawRowCount > 0)
    ) {
      const verifiedSlice = await queryIndexedRadarCandidates({
        supabase,
        targetClusters,
        scope: params.scope,
        languageCode: plan.targetLanguageCode,
        targetLanguageLabel: plan.targetLanguageLabel,
        formatFilter: params.formatFilter,
        minViews: params.minViews,
        minOutlier: params.minOutlier,
        minEngagement: params.minEngagement,
        postedWithinDays: params.postedWithinDays,
        keyword: params.keyword,
        sortBy: params.sortBy,
        enforceDiscoveryQualityFloor,
        limit: V2_DB_FETCH_LIMIT,
        verifiedNicheOnly: true,
      });
      if (verifiedSlice.candidates.length > 0) {
        const verifiedStrict = applyStrictRadarFilters(
          verifiedSlice.candidates,
          strictFilterCriteria
        );
        const mergedVerified = filterUnseen([...unseenCandidates, ...verifiedStrict]);
        unseenCandidates = mergedVerified.unseen;
        excludedSeenCount += mergedVerified.excludedCount;
      }
      if (verifiedSlice.rawRowCount >= V2_DB_FETCH_LIMIT) {
        dbMayHaveMoreBeyondScan = true;
      }
    }

    // Step 1c: Placeholder/generic primary niche ("Custom Niche", "My Niche", "General", empty)
    // OR 0-match recovery on `my_niche`: broaden cached DB read to `plan.adjacentClusters` while
    // keeping strict minViews, videoFormat, language, shock/graphic, and quality filters 100% intact.
    const primaryLower = String(plan.primaryNiche || '').trim().toLowerCase();
    const isGenericPlaceholderNiche =
      !primaryLower ||
      primaryLower === 'custom niche' ||
      primaryLower === 'my niche' ||
      primaryLower === 'general' ||
      primaryLower === 'default' ||
      primaryLower === 'all';
    const hasStrictFilter =
      params.formatFilter !== 'all' ||
      params.minViews > 0 ||
      Boolean(params.postedWithinDays && params.postedWithinDays > 0) ||
      Boolean(params.keyword && params.keyword.trim());
    if (
      params.scope === 'my_niche' &&
      unseenCandidates.length < batchSize &&
      (isGenericPlaceholderNiche || (dbQueryResult.rawRowCount === 0 && !hasStrictFilter)) &&
      Array.isArray(plan.adjacentClusters) &&
      plan.adjacentClusters.length > 0
    ) {
      const broadenedClusters = Array.from(
        new Set([...plan.adjacentClusters, 'visual-essays', 'creator-education'])
      ).slice(0, 6);
      const broadenedSlice = await queryIndexedRadarCandidates({
        supabase,
        targetClusters: broadenedClusters,
        scope: 'adjacent_craft',
        languageCode: plan.targetLanguageCode,
        targetLanguageLabel: plan.targetLanguageLabel,
        formatFilter: params.formatFilter,
        minViews: params.minViews,
        postedWithinDays: params.postedWithinDays,
        keyword: params.keyword,
        sortBy: params.sortBy,
        enforceDiscoveryQualityFloor,
        limit: V2_DB_FETCH_LIMIT,
      });
      if (broadenedSlice.candidates.length > 0) {
        const broadenedStrict = applyStrictRadarFilters(broadenedSlice.candidates, {
          ...strictFilterCriteria,
          targetClusters: broadenedClusters,
          targetNichePillars: [],
          scope: 'adjacent_craft',
        });
        const mergedBroadened = filterUnseen([...unseenCandidates, ...broadenedStrict]);
        unseenCandidates = mergedBroadened.unseen;
        excludedSeenCount += mergedBroadened.excludedCount;
      }
    }
  }

  // Compute effective post-dedup unique-creator candidates (using the minimum 5-handle adjacent guard window)
  const minExcludeWindow = normalizedExcludeHandles.slice(0, 5);
  let effectiveUniqueCreatorsBeforeCold = countEffectiveUniqueCreators(
    unseenCandidates,
    minExcludeWindow
  );

  // Step 2: Decide between instant DB read, piggybacking on an in-flight background scout, or bounded Wave 1 cold scout
  // Uses effective post-dedup unique-creator count so duplicate reels from the same creators never mask exhaustion.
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

  const isAuthenticatedUser = Boolean(
    userId &&
      userId !== 'guest' &&
      userId !== 'local-user' &&
      !/^guest[:_-]/i.test(userId)
  );

  // Step 2a: If warm DB is empty or sparse (< 4 unseen reels) AND a background scout for this exact cluster is
  // ALREADY in-flight, piggyback on that existing promise (zero extra ScrapeCreators spend!) before
  // spawning a separate cold scout or returning a sparse/empty response.
  const piggybackTargetUnseen = Math.min(batchSize, 4);
  if (isAuthenticatedUser && unseenCandidates.length < piggybackTargetUnseen && !deps?.runColdScoutImpl) {
    const piggybackStart = performance.now();
    const inFlightWait = await awaitInFlightRadarScoutForCluster({
      plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      maxWaitMs: params.manualTrigger || params.forceFresh ? 8_000 : 4_500,
    });
    if (inFlightWait.waited) {
      coldScoutMs += Math.max(0, Math.round(performance.now() - piggybackStart));
      if (inFlightWait.result) {
        keysExhausted = keysExhausted || inFlightWait.result.keysExhausted;
        rateLimited = rateLimited || inFlightWait.result.rateLimited;
        if (inFlightWait.result.error && !warning) warning = inFlightWait.result.error;
        if (inFlightWait.result.savedReels.length > 0) {
          const strictPiggyback = applyStrictRadarFilters(
            inFlightWait.result.savedReels,
            strictFilterCriteria
          );
          if (strictPiggyback.length > 0) {
            const merged = filterUnseen([...strictPiggyback, ...unseenCandidates]);
            unseenCandidates = merged.unseen;
            excludedSeenCount += merged.excludedCount;
          }
        }
      }
      // If the in-flight scout completed and saved rows to DB, refresh once if still empty
      if (inFlightWait.completed && unseenCandidates.length === 0 && supabase) {
        const refreshedAfterWait = await queryIndexedRadarCandidates({
          supabase,
          targetClusters,
          scope: params.scope,
          languageCode: plan.targetLanguageCode,
          targetLanguageLabel: plan.targetLanguageLabel,
          formatFilter: params.formatFilter,
          minViews: params.minViews,
          postedWithinDays: params.postedWithinDays,
          keyword: params.keyword,
          sortBy: params.sortBy,
          enforceDiscoveryQualityFloor,
          limit: V2_DB_FETCH_LIMIT,
        });
        if (refreshedAfterWait.candidates.length > 0) {
          const strictRefreshed = applyStrictRadarFilters(
            refreshedAfterWait.candidates,
            strictFilterCriteria
          );
          const merged = filterUnseen([...unseenCandidates, ...strictRefreshed]);
          unseenCandidates = merged.unseen;
        }
      }
      effectiveUniqueCreatorsBeforeCold = countEffectiveUniqueCreators(
        unseenCandidates,
        minExcludeWindow
      );
    }
  }

  const hasKeywordFilter = Boolean(params.keyword && params.keyword.trim());
  const coldWaveMinCreators = Math.min(V2_COLD_START_MIN_POOL, batchSize);
  const filteredColdWaveMinCreators = Math.min(4, batchSize);
  const filteredColdWaveKey = `${plan.dnaSignature}:${params.scope}:${params.formatFilter}:${params.minViews}:${params.postedWithinDays || 0}`;
  const lastFilteredColdWaveAt = touchBoundedMapEntry(
    filteredColdWaveCooldownByKey,
    filteredColdWaveKey
  );
  const nowForColdCooldown = Date.now();
  const filteredColdWaveAllowed =
    !lastFilteredColdWaveAt ||
    nowForColdCooldown - lastFilteredColdWaveAt >= FILTERED_COLD_WAVE_COOLDOWN_MS;
  const needsFilteredColdWave =
    hasStrictFilter &&
    !hasKeywordFilter &&
    effectiveUniqueCreatorsBeforeCold < filteredColdWaveMinCreators &&
    filteredColdWaveAllowed;
  const needsManualFreshScout =
    isAuthenticatedUser &&
    Boolean(params.manualTrigger || params.forceFresh) &&
    unseenCandidates.length === 0;
  const isExplicitLivePull = Boolean(
    params.explicitPull || params.manualTrigger || params.freshPull || params.forceFresh
  );
  const liveScoutAllowed = !starterBatchCap && params.allowLiveScout !== false;
  const nicheCooldownClear = !isNicheAutoScoutOnCooldown(plan, nowForColdCooldown);
  const autoReplenishAllowed =
    !starterBatchCap &&
    Boolean(params.autoReplenish) &&
    liveScoutAllowed &&
    isAuthenticatedUser &&
    !params.backgroundPrefetch &&
    !hasKeywordFilter &&
    !isNicheAutoReplenishOnCooldown(plan, nowForColdCooldown);
  const needsAutoReplenishWave =
    autoReplenishAllowed && unseenCandidates.length < batchSize;
  const trueEmptyCacheColdStart =
    !hasStrictFilter &&
    unseenCandidates.length < V2_COLD_START_MIN_POOL &&
    effectiveUniqueCreatorsBeforeCold < coldWaveMinCreators &&
    nicheCooldownClear;
  const coldStartAllowed =
    !starterBatchCap &&
    Boolean(params.allowColdStartScout) &&
    isAuthenticatedUser &&
    !params.backgroundPrefetch &&
    trueEmptyCacheColdStart;

  const needsColdWave =
    !starterBatchCap &&
    isAuthenticatedUser &&
    !params.backgroundPrefetch &&
    (coldStartAllowed ||
      needsAutoReplenishWave ||
      (liveScoutAllowed &&
        (isExplicitLivePull ||
          needsManualFreshScout ||
          needsFilteredColdWave ||
          (!hasStrictFilter &&
            effectiveUniqueCreatorsBeforeCold < coldWaveMinCreators &&
            nicheCooldownClear))));
  let manualFreshScoutRan = false;
  if (needsColdWave) {
    if (needsFilteredColdWave) {
      setBoundedMapEntry(
        filteredColdWaveCooldownByKey,
        filteredColdWaveKey,
        nowForColdCooldown,
        FILTERED_COLD_WAVE_MAX_ENTRIES
      );
    }
    manualFreshScoutRan = isExplicitLivePull;
    coldStartSeeding =
      !isExplicitLivePull &&
      !needsAutoReplenishWave &&
      effectiveUniqueCreatorsBeforeCold === 0;
    const coldStart = performance.now();
    const runColdScout = deps?.runColdScoutImpl || executeHybridRadarScout;
    coldScoutResult = await runColdScout({
      plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      freshPull:
        params.freshPull ||
        Boolean(params.forceFresh) ||
        Boolean(params.explicitPull) ||
        needsManualFreshScout,
      manualTrigger: Boolean(params.manualTrigger || params.forceFresh || params.explicitPull),
      explicitPull: isExplicitLivePull,
      autoReplenish: needsAutoReplenishWave && !isExplicitLivePull,
      lowPool:
        needsManualFreshScout ||
        needsFilteredColdWave ||
        needsAutoReplenishWave ||
        effectiveUniqueCreatorsBeforeCold < V2_LOW_POOL_UNIQUE_CREATORS_THRESHOLD,
      mode: 'cold_wave',
      maxApiCalls: needsAutoReplenishWave && !isExplicitLivePull ? 2 : undefined,
      source: isExplicitLivePull
        ? 'explicit_pull'
        : needsAutoReplenishWave
          ? 'auto_replenish'
          : 'cold_start',
      requestedPage: currentPage,
      tasteProfile,
      creatorPersona: resolvedCreatorPersona,
      tunedEnabled,
      trackedHandles,
      deps: {
        ...deps?.scoutDeps,
        supabase,
        skipR2Mirror: deps?.skipR2Mirror,
        nicheClassifierDeps: deps?.nicheClassifierDeps ?? deps?.scoutDeps?.nicheClassifierDeps,
      },
    });
    coldScoutMs += Math.max(0, Math.round(performance.now() - coldStart));
    keysExhausted = coldScoutResult.keysExhausted;
    rateLimited = coldScoutResult.rateLimited;
    if (coldScoutResult.error) warning = coldScoutResult.error;

    if (coldScoutResult.savedReels.length > 0) {
      // CRITICAL: Apply the exact same strict filter criteria to live cold-scout results so
      // low-view, off-format, or off-niche scraped reels can NEVER bypass filters or pad the batch!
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

    // When manualTrigger/forceFresh ran (or an auto cold-wave still has 0 candidates while DB might have
    // received concurrently scouted rows), re-query the DB ONCE before responding.
    if ((needsManualFreshScout || unseenCandidates.length === 0) && supabase) {
      const refreshedQuery = await queryIndexedRadarCandidates({
        supabase,
        targetClusters,
        scope: params.scope,
        languageCode: plan.targetLanguageCode,
        targetLanguageLabel: plan.targetLanguageLabel,
        formatFilter: params.formatFilter,
        minViews: params.minViews,
        postedWithinDays: params.postedWithinDays,
        keyword: params.keyword,
        sortBy: params.sortBy,
        enforceDiscoveryQualityFloor,
        limit: V2_DB_FETCH_LIMIT,
      });
      if (refreshedQuery.candidates.length > 0) {
        const refreshedStrict = applyStrictRadarFilters(
          refreshedQuery.candidates,
          strictFilterCriteria
        );
        const mergedRefreshed = filterUnseen([...unseenCandidates, ...refreshedStrict]);
        unseenCandidates = mergedRefreshed.unseen;
      }
    }

    effectiveUniqueCreatorsBeforeCold = countEffectiveUniqueCreators(
      unseenCandidates,
      minExcludeWindow
    );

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

  // Step 3: Hybrid mix & diversity re-ranking with progressive `excludeHandles` relaxation (30 -> 12 -> 5 -> 0).
  // Steps 30 -> 12 -> 5 fill the batch whenever possible; final step -> 0 runs ONLY when 0 candidates remain,
  // while user_seen_videos, max 1 reel per creator per batch, minViews, videoFormat, and niche purity stay 100% strict!
  const rankStart = performance.now();
  const recentKey = `${userId || 'anon'}:${profileId}:${params.scope}`;
  const recentCreators = touchBoundedMapEntry(recentCreatorsByUserScope, recentKey) || [];

  const excludeWindowCandidates: string[][] = [];
  if (normalizedExcludeHandles.length === 0) {
    excludeWindowCandidates.push([]);
  } else {
    excludeWindowCandidates.push(normalizedExcludeHandles);
    if (normalizedExcludeHandles.length > 12) {
      excludeWindowCandidates.push(normalizedExcludeHandles.slice(0, 12));
    }
    if (normalizedExcludeHandles.length > 5) {
      excludeWindowCandidates.push(normalizedExcludeHandles.slice(0, 5));
    }
  }

  let ranked = rankAndComposeHybridBatch({
    candidates: unseenCandidates,
    targetClusters,
    scope: params.scope,
    formatFilter: params.formatFilter,
    batchSize,
    sortBy: params.sortBy,
    recentCreatorHandles: recentCreators,
    excludeCreatorHandles: excludeWindowCandidates[0],
    trackedCreatorHandles: trackedHandles,
    sessionSeed: params.sessionSeed || `${plan.dnaSignature}:${currentPage}`,
    tasteProfile,
    creatorPersona: resolvedCreatorPersona,
    tunedEnabled,
  });

  let activeExcludeHandles = excludeWindowCandidates[0];
  for (let stepIdx = 1; stepIdx < excludeWindowCandidates.length; stepIdx += 1) {
    if (ranked.selected.length >= batchSize) break;
    const nextWindow = excludeWindowCandidates[stepIdx];
    const relaxedRanked = rankAndComposeHybridBatch({
      candidates: unseenCandidates,
      targetClusters,
      scope: params.scope,
      formatFilter: params.formatFilter,
      batchSize,
      sortBy: params.sortBy,
      recentCreatorHandles: recentCreators,
      excludeCreatorHandles: nextWindow,
      trackedCreatorHandles: trackedHandles,
      sessionSeed: params.sessionSeed || `${plan.dnaSignature}:${currentPage}`,
      tasteProfile,
      creatorPersona: resolvedCreatorPersona,
      tunedEnabled,
    });
    if (relaxedRanked.selected.length > ranked.selected.length) {
      ranked = relaxedRanked;
      activeExcludeHandles = nextWindow;
    }
  }

  // Final progressive relaxation step (5 -> 0 recent handles) when batch is empty OR a saturated
  // recent-creator exclusion window (>= 5 handles) left the batch underfilled (< batchSize), while
  // honoring explicit small exclude lists (< 5 handles) and always keeping user_seen_videos, strict
  // filters, and max 1 reel per creator inside this returned batch intact.
  if (
    ranked.selected.length < batchSize &&
    (ranked.selected.length === 0 || activeExcludeHandles.length >= 5) &&
    activeExcludeHandles.length > 0 &&
    unseenCandidates.length > 0
  ) {
    const zeroExcludeRanked = rankAndComposeHybridBatch({
      candidates: unseenCandidates,
      targetClusters,
      scope: params.scope,
      formatFilter: params.formatFilter,
      batchSize,
      sortBy: params.sortBy,
      recentCreatorHandles: recentCreators,
      excludeCreatorHandles: [],
      trackedCreatorHandles: trackedHandles,
      sessionSeed: params.sessionSeed || `${plan.dnaSignature}:${currentPage}`,
      tasteProfile,
      creatorPersona: resolvedCreatorPersona,
      tunedEnabled,
    });
    if (zeroExcludeRanked.selected.length > ranked.selected.length) {
      ranked = zeroExcludeRanked;
      activeExcludeHandles = [];
    }
  }
  const rankMs = Math.max(0, Math.round(performance.now() - rankStart));

  // Hard final assertion: guarantee ZERO reels violating minViews / videoFormat / postedWithinDays / keyword / quality floor ever leave the server
  const strictlyVerifiedSelected = applyStrictRadarFilters(ranked.selected, strictFilterCriteria);
  let selectedReels = strictlyVerifiedSelected.map(sanitizeReelForClient);

  // Free starter-batch cached fallback: if a new Free user's niche has `< starterBatchCap` cached reels,
  // top up from top general English cached Supabase `global_reels` (0 ScrapeCreators calls, never shock/graphic/low-craft).
  if (
    starterBatchCap &&
    params.allowGeneralEnglishFallback &&
    supabase &&
    selectedReels.length < starterBatchCap
  ) {
    try {
      const existingCodes = new Set(selectedReels.map((r) => normalizeRadarVideoId(r.shortcode)));
      const fallbackLimit = Math.min(80, starterBatchCap * 5);
      let fq = supabase
        .from('global_reels')
        .select(leanSelectDisabledForMissingCol ? '*' : RADAR_FEED_LEAN_SELECT_COLUMNS)
        .or('media_unavailable.is.null,media_unavailable.eq.false');
      if (typeof (fq as unknown as { not?: unknown }).not === 'function') {
        fq = (fq as unknown as { not: (col: string, op: string, val: unknown) => typeof fq })
          .not('is_low_craft', 'is', true)
          .not('is_shock_or_graphic', 'is', true);
      }
      if (typeof (fq as unknown as { or?: unknown }).or === 'function') {
        fq = (fq as unknown as { or: (clause: string) => typeof fq }).or(
          'language.is.null,language.eq.en,language.eq.auto'
        );
      }
      const { data: fallbackRows } = await fq
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(fallbackLimit);
      if (Array.isArray(fallbackRows) && fallbackRows.length > 0) {
        const cleanFallback = applyStrictRadarFilters(fallbackRows as unknown as RadarScoutReelRow[], {
          minViews: params.minViews,
          formatFilter: 'all',
          languageCode: 'en',
          targetLanguageLabel: 'English',
          enforceDiscoveryQualityFloor: true,
        });
        const usedHandles = new Set(
          selectedReels.map((r) => normalizeInstagramHandle(r.creator_handle || '')).filter(Boolean)
        );
        for (const row of cleanFallback) {
          if (selectedReels.length >= starterBatchCap) break;
          const code = normalizeRadarVideoId(row.shortcode);
          if (!code || existingCodes.has(code) || seenSet.has(code)) continue;
          const handle = normalizeInstagramHandle(row.creator_handle || '');
          if (handle && usedHandles.has(handle)) continue;
          existingCodes.add(code);
          if (handle) usedHandles.add(handle);
          selectedReels.push(sanitizeReelForClient(row));
        }
        // Second pass allowing repeat creators only if still < starterBatchCap
        if (selectedReels.length < starterBatchCap) {
          for (const row of cleanFallback) {
            if (selectedReels.length >= starterBatchCap) break;
            const code = normalizeRadarVideoId(row.shortcode);
            if (!code || existingCodes.has(code) || seenSet.has(code)) continue;
            existingCodes.add(code);
            selectedReels.push(sanitizeReelForClient(row));
          }
        }
      }
    } catch {
      // Non-fatal fallback read; keep already matched niche starter reels
    }
  }

  if (starterBatchCap && selectedReels.length > starterBatchCap) {
    selectedReels = selectedReels.slice(0, starterBatchCap);
  }

  const selectedCodeSet = new Set(selectedReels.map((r) => r.shortcode));
  const remainingUnseenRows = unseenCandidates.filter((r) => !selectedCodeSet.has(r.shortcode));
  const remainingUnseenBuffer = starterBatchCap ? 0 : remainingUnseenRows.length;
  const effectiveRemainingUniqueCreators = countEffectiveUniqueCreators(
    remainingUnseenRows,
    activeExcludeHandles.slice(0, 5)
  );

  // Update bounded recent-creator window for next batch diversity
  if (selectedReels.length > 0) {
    const nextRecent = [
      ...selectedReels.map((r) => normalizeInstagramHandle(r.creator_handle || '')).filter(Boolean),
      ...recentCreators,
    ].slice(0, RECENT_CREATORS_WINDOW);
    setBoundedMapEntry(recentCreatorsByUserScope, recentKey, nextRecent, RECENT_CREATORS_MAX_USERS);
  }

  // Step 4: Record delivered reels as seen (unless deferred to client viewport-seen tracking) & increment serve counters asynchronously
  if (selectedReels.length > 0) {
    const deliveredCodes = selectedReels.map((r) => r.shortcode);
    if (!params.deferSeenTracking) {
      await recordUserSeenVideoIds({
        userId,
        videoIds: deliveredCodes,
        supabase,
        awaitDb: Boolean(deps?.awaitSeenWrite),
      });
    }
    void incrementServeCountersAsync(supabase, strictlyVerifiedSelected).catch(() => undefined);
    if (!deps?.skipFormatBackfill) {
      void opportunisticBackfillPresenterAndFormatAsync(supabase, strictlyVerifiedSelected).catch(
        () => undefined
      );
    }
    if (!deps?.skipR2Mirror) {
      const missingThumbRows = strictlyVerifiedSelected.filter(
        (r) => !hasVerifiedR2ThumbUrl(r.thumb_r2_url)
      );
      if (missingThumbRows.length > 0) {
        enqueueRadarThumbnailsForR2Mirror(
          missingThumbRows.map((r) => ({
            shortcode: r.shortcode,
            thumb_r2_url: r.thumb_r2_url,
            thumb_source_url: r.thumb_source_url,
          })),
          {
            supabase,
            concurrency: RADAR_THUMB_MIRROR_CONCURRENCY,
          }
        );
      }
      // Full MP4 mirroring remains strictly on-demand (Play / Deep Breakdown / Express Adapt).
    }

    // Fire-and-forget format backfill on warm reads whenever delivered cards still have unclassified/heuristic labels
    const hasNeedsVisionUpgrade = selectedReels.some(
      (r) =>
        !r.video_format ||
        r.video_format === 'unclassified' ||
        r.format_source !== 'ai_vision'
    );
    if (
      hasNeedsVisionUpgrade &&
      !deps?.skipFormatBackfill &&
      !deps?.scoutDeps?.skipVisionClassification &&
      (deps?.triggerFormatBackfillImpl || Boolean(process.env.GOOGLE_VERTEX_CREDENTIALS_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.GCP_SERVICE_ACCOUNT_JSON || process.env.VERTEX_AI_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT))
    ) {
      const triggerBackfill = deps?.triggerFormatBackfillImpl || triggerBackgroundFormatBackfill;
      try {
        triggerBackfill({
          ...deps?.scoutDeps?.visionDeps,
          supabase,
          fetchImpl: deps?.scoutDeps?.visionDeps?.fetchImpl ?? deps?.scoutDeps?.fetchImpl,
        });
      } catch {
        // Non-blocking warm-read backfill must never fail a feed response
      }
    }
  }

  // Step 4b: Strictly non-blocking background niche verification backfill whenever legacy `verified_niche IS NULL` rows are encountered
  if (
    unverifiedNicheSample.length > 0 &&
    !deps?.skipNicheBackfill &&
    (deps?.triggerNicheBackfillImpl ||
      deps?.nicheClassifierDeps?.modelImpl ||
      Boolean(
        process.env.GOOGLE_VERTEX_CREDENTIALS_JSON ||
          process.env.GOOGLE_APPLICATION_CREDENTIALS ||
          process.env.GCP_SERVICE_ACCOUNT_JSON ||
          process.env.VERTEX_AI_PROJECT_ID ||
          process.env.GOOGLE_CLOUD_PROJECT
      ))
  ) {
    const triggerNicheBackfill =
      deps?.triggerNicheBackfillImpl || triggerBackgroundNicheBackfill;
    try {
      triggerNicheBackfill({
        ...deps?.nicheClassifierDeps,
        supabase,
        targetClusters,
        priorityReels: unverifiedNicheSample,
      });
    } catch {
      // Non-blocking niche backfill must never fail a feed response
    }
  }

  // Step 5: Non-blocking background replenishment if buffer < 25, unique creators < 12, or either channel < 10
  // If a manual fresh scout JUST ran and still yielded 0 verified reels, report honest exhaustion (`hasMore: false`)
  // with a clear caught-up message instead of spinning an endless loop.
  const manualScoutExhausted =
    (params.manualTrigger || Boolean(params.forceFresh)) &&
    manualFreshScoutRan &&
    selectedReels.length === 0;

  let backgroundScoutTriggered = false;
  let backgroundScoutInFlight = false;
  let backgroundScoutOnCooldown = false;
  const isLowPool = effectiveRemainingUniqueCreators < V2_AUTO_BG_LOW_POOL_CREATORS;
  const channelRunningLow =
    params.scope === 'my_niche' &&
    (ranked.remainingCreatorMatchCount < V2_AUTO_BG_CHANNEL_LOW_THRESHOLD ||
      ranked.remainingOpenDiscoveryCount < V2_AUTO_BG_CHANNEL_LOW_THRESHOLD);
  const shouldTriggerBackground =
    !starterBatchCap &&
    liveScoutAllowed &&
    isAuthenticatedUser &&
    !manualFreshScoutRan &&
    !params.freshPull &&
    !manualScoutExhausted &&
    !keysExhausted &&
    !rateLimited &&
    (remainingUnseenBuffer < V2_AUTO_BG_UNSEEN_THRESHOLD || isLowPool || channelRunningLow);

  if (shouldTriggerBackground) {
    const triggerBg = deps?.triggerBackgroundScoutImpl || triggerBackgroundRadarScout;
    const bgRes = triggerBg({
      plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      forceBypassCooldown: Boolean(params.bypassSearchCooldown),
      lowPool: isLowPool,
      unseenRemaining: remainingUnseenBuffer,
      tasteProfile,
      creatorPersona: resolvedCreatorPersona,
      tunedEnabled,
      trackedHandles,
      deps: {
        ...deps?.scoutDeps,
        supabase,
        skipR2Mirror: deps?.skipR2Mirror,
        nicheClassifierDeps: deps?.nicheClassifierDeps ?? deps?.scoutDeps?.nicheClassifierDeps,
      },
    });
    backgroundScoutTriggered = Boolean(bgRes?.triggered);
    backgroundScoutInFlight = Boolean(bgRes?.inFlight ?? bgRes?.triggered);
    backgroundScoutOnCooldown = Boolean(bgRes?.onCooldown);
  }

  // Do NOT flip hasMore to false merely because a background scout is in-flight or on cooldown when !keysExhausted,
  // EXCEPT when a manual fresh scout just ran and genuinely produced 0 new verified reels.
  const scoutingInProgress =
    !manualScoutExhausted &&
    !keysExhausted &&
    !rateLimited &&
    (backgroundScoutTriggered ||
      backgroundScoutInFlight ||
      backgroundScoutOnCooldown ||
      shouldTriggerBackground);

  const emptyReason: 'filters_too_strict' | 'scout_exhausted' | 'upstream_error' | null =
    selectedReels.length > 0
      ? null
      : keysExhausted || rateLimited || Boolean(coldScoutResult?.error && !scoutingInProgress)
        ? 'upstream_error'
        : hasStrictFilter
          ? 'filters_too_strict'
          : 'scout_exhausted';

  const filterEmptyReason =
    selectedReels.length === 0
      ? manualScoutExhausted
        ? V2_CAUGHT_UP_MESSAGE
        : buildFilterEmptyReason({
            formatFilter: params.formatFilter,
            minViews: params.minViews,
            postedWithinDays: params.postedWithinDays,
            keyword: params.keyword,
            backgroundScoutTriggered: scoutingInProgress,
          })
      : null;

  if (manualScoutExhausted && !warning) {
    warning = V2_CAUGHT_UP_MESSAGE;
  }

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

  const hasCachedUnseenMore =
    selectedReels.length > 0 && (remainingUnseenBuffer > 0 || dbMayHaveMoreBeyondScan);
  const hasActiveStrictFilter =
    hasStrictFilter ||
    (typeof params.minOutlier === 'number' && params.minOutlier > 0) ||
    (typeof params.minEngagement === 'number' && params.minEngagement > 0);
  const hasMore = starterBatchCap
    ? false
    : hasCachedUnseenMore
      ? true
      : manualScoutExhausted
        ? false
        : !keysExhausted &&
          !rateLimited &&
          (selectedReels.length > 0
            ? scoutingInProgress ||
              (!hasActiveStrictFilter &&
                (selectedReels.length >= batchSize ||
                  !liveScoutAllowed ||
                  Boolean(params.autoReplenish))) ||
              (hasActiveStrictFilter &&
                Boolean(params.autoReplenish) &&
                selectedReels.length >= batchSize)
            : scoutingInProgress ||
              (Boolean(params.autoReplenish) && !hasActiveStrictFilter && currentPage < 11));

  return {
    reels: selectedReels,
    total: starterBatchCap ? selectedReels.length : unseenCandidates.length,
    hasMore,
    ...(starterBatchCap ? { starterBatchCap, liveScoutLocked: true } : {}),
    scoutingInProgress: starterBatchCap ? false : scoutingInProgress,
    nextPage: starterBatchCap ? 1 : currentPage >= 11 ? 1 : currentPage + 1,
    unseenRemaining: remainingUnseenBuffer,
    coldStartSeeding: coldStartSeeding && selectedReels.length === 0,
    keysExhausted,
    rateLimited,
    ...(filterEmptyReason ? { filterEmptyReason } : {}),
    ...(emptyReason ? { emptyReason } : {}),
    plan: {
      dnaSignature: plan.dnaSignature,
      primaryNiche: plan.primaryNiche,
      nicheClusters: plan.nicheClusters,
      adjacentClusters: plan.adjacentClusters,
      targetLanguage: plan.targetLanguageLabel,
    },
    taste: {
      active:
        tunedEnabled &&
        (tasteProfile.positiveSignalCount > 0 ||
          hasPinnedFeedMemoryItems(tasteProfile) ||
          resolvedCreatorPersona !== 'any'),
      signalCount: tasteProfile.signalCount,
      positiveSignalCount: tasteProfile.positiveSignalCount,
      pinnedCount:
        (tasteProfile.pinned?.niche.length || 0) +
        (tasteProfile.pinned?.keyword.length || 0) +
        (tasteProfile.pinned?.creator.length || 0),
      memoryEnabled: tunedEnabled,
      tunedEnabled,
      tunedMode: ranked.tunedMode,
      personaTarget: resolvedCreatorPersona,
      personaMatchedCount: ranked.personaMatchedCount,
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
      scoutingInProgress,
      scope: params.scope,
      activeFormat: params.formatFilter,
      nicheClusters: targetClusters,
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
      ...(emptyReason ? { emptyReason } : {}),
    },
    ...(warning ? { warning } : {}),
  };
}
