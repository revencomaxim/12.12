import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Type } from '@google/genai';
import {
  executeRoutedGenerateContent,
  inspectAiProviderReadiness,
  TIER_2_CREATIVE_MODEL,
} from './aiRouter.ts';
import { setBoundedMapEntry } from '../utils/boundedMap.ts';
import { buildAiLanguageDirective } from '../../server/requestLanguage.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';
import {
  getR2Config,
  getR2TlsCircuitStatus,
  isAllowedMediaSourceHost,
  isR2TlsHandshakeError,
  mirrorImageToR2,
  mirrorImagesInBatches,
  mirrorVideoToR2,
  testR2WriteHealth,
  type R2MirrorOptions,
  type R2UploadMode,
} from './r2Media.ts';
import {
  checkPublicR2VideoExists,
  clearR2VideoMirrorCachesForTests,
  enqueueReelVideoMirrorToR2,
  markPublicR2VideoKnownPresent,
} from '../../server/r2VideoMirror.ts';
import {
  buildScrapeCreatorsPostPath,
  buildScrapeCreatorsUserReelsFallbackPath,
  classifyScrapeCreatorsLookupFailure,
  extractCanonicalInstagramShortcode,
  extractVideoUrlFromDashManifest,
  formatScNoVideoUrlDiagnosticLine,
  isExplicitPhotoOnlyPostPayload,
  isInstagramCdnUrlExpired,
  isPolarisSyntheticId,
  isPureNumericId,
  isUuidLike,
  isValidDirectR2VideoUrl,
  NEGATIVE_STREAM_CACHE_TTL_MS,
  resolveCanonicalShortcodeFromRecord,
  STREAM_CACHED_IG_PROBE_TIMEOUT_MS,
  STREAM_RESOLVE_TIMEOUT_MS,
  STREAM_UPSTREAM_HEADERS_TIMEOUT_MS,
  unescapeInstagramMediaUrl,
  type ReelMediaFailureReason,
} from '../../server/reelMediaResolver.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  discoverKeysFromEnv,
  getScrapeCreatorsPoolSummary,
  hasAnyScrapeCreatorsKey,
  resetScrapeCreatorsPoolForTests,
  scrapeCreatorsFetch,
  ScrapeCreatorsNotConfiguredError,
  type ScrapeCreatorsPoolSummary,
} from '../../server/scrapeCreatorsPool.ts';
import {
  AllIgProvidersExhaustedError,
  hasAnyIgProviderKey,
  hasNonScIgProviderConfigured,
  routeLegacyInstagramPath,
} from '../../server/services/igProviders/index.ts';
import {
  cleanCaptionHookLine,
  isRawShortcodeTitle,
} from '../utils/reelOutlierUtils.ts';
import {
  interleaveCreatorsWindow,
  passesReadPathTriageFilter,
} from '../../server/videoRadarTriageService.ts';
import {
  normalizeNicheKey,
  unionDedupeTags,
} from '../utils/nicheKeyUtils.ts';
import {
  isSafePublicUrl,
  safeFetchPublicUrl,
  type DnsLookupFn,
} from '../utils/ssrfGuard.ts';
import {
  attachCachedFormatsToSearchTags,
  classifyReelVideoFormat,
  normalizeVideoRadarFormat,
  reelMatchesVideoFormat,
  type VideoRadarFormatFilter,
  type VideoRadarFormatId,
  type VideoRadarFormatSource,
  type VideoRadarStoredFormat,
} from '../utils/videoRadarFormats.ts';
import {
  appendUpstreamNegativeExclusions,
  buildDiscoverQueryPlan,
  buildForYouQueryMatrix,
  composeDiscoverFeedOrder,
  extractFullCreatorDnaSignals,
  getTargetMarketRegionsForLanguage,
  isReelInCreatorPrimaryDna,
  pickNextMatrixQueryAndPage,
  type CreatorDnaRadarInput,
} from '../../server/services/videoRadarQueryPlanner.ts';
import {
  CURRENT_REEL_ANALYSIS_VERSION,
  MULTIMODAL_REEL_ANALYSIS_VERSION,
  estimateDurationSecFromTranscript,
  isValidCachedReelAiBreakdown,
  normalizeReelAiBreakdown,
  type ReelAiBreakdown,
  type ReelAiBreakdownBeat,
  type VideoRadarFeedComposition,
  type VideoRadarFeedTimingMode,
  type VideoRadarFeedTimings,
} from '../types/reelsFeed.ts';
import {
  extractCanonicalVideoIdKeys,
  normalizeExcludeVideoIds,
  toCanonicalVideoIdKey,
  VIDEO_RADAR_SEEN_MAX_IDS,
  VIDEO_RADAR_SEEN_TTL_MS,
} from '../utils/videoRadarSeenHistory.ts';
import {
  buildForYouPersonalizationOrder,
  buildFreshMixOrder,
  dedupeImpressionItems,
  normalizeReelInteraction,
  prioritizeInteraction,
  type ReelImpressionRecord,
  type ReelInteractionType,
} from '../utils/freshMixUtils.ts';
import {
  buildFallbackSuggestedTerms,
  clampScrapeCreatorsPageOrCursor,
  createInitialUniversalLaneState,
  detectUniversalSearchIntent,
  mergeSearchTags,
  normalizeHashtagTerm,
  normalizeUniversalLaneState,
  type DetectedSearchIntent,
  type UniversalSearchCreatorMatch,
  type UniversalSearchLaneState,
  type UniversalSearchScope,
} from '../utils/universalSearchUtils.ts';
import {
  extractAudioFromRawReel,
  extractRawItemsFromScrapeCreatorsPayload,
} from '../utils/audioLibraryUtils.ts';
import { extractAndUpsertAudioToSupabase } from './audioExtractorCore.ts';
import {
  normalizeRadarSortOption,
  sortSearchReels,
} from '../utils/videoRadarStateUtils.ts';
import {
  evaluateReelLanguageAndQuality,
  normalizeTargetLanguage,
  type ReelFilterOptions,
  type ReelFilterResult,
} from '../../server/reelLanguageQualityFilter.ts';
import {
  buildForYouFeedCacheKey,
  computeRadarNicheSignature,
  normalizeRadarProfileScopeKey,
} from '../utils/videoRadarNicheUtils.ts';

export {
  CURRENT_REEL_ANALYSIS_VERSION,
  estimateDurationSecFromTranscript,
  normalizeNicheKey,
  unionDedupeTags,
  normalizeReelAiBreakdown,
  computeRadarNicheSignature,
  buildForYouFeedCacheKey,
  normalizeRadarProfileScopeKey,
  type ReelAiBreakdown,
  type ReelAiBreakdownBeat,
  type VideoRadarFeedTimingMode,
  type VideoRadarFeedTimings,
};
export type {
  ReelInteractionType,
  UniversalSearchScope,
  DetectedSearchIntent,
  UniversalSearchCreatorMatch,
  UniversalSearchLaneState,
};

export const DEFAULT_SUPABASE_URL = 'https://xlirqpvowubvczggdmdn.supabase.co';
export const SCRAPECREATORS_BASE_URL = 'https://api.scrapecreators.com';

export const CHANNEL_SYNC_FRESHNESS_MS = 12 * 60 * 60 * 1000; // 12 hours
export const NICHE_SCOUT_FRESHNESS_MS = 12 * 60 * 60 * 1000; // 12 hours
export const MANUAL_SCOUT_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours
export const BOOTSTRAP_MIN_READY_REELS = 16;
export const BOOTSTRAP_NICHE_SCOUT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const BOOTSTRAP_PRECACHE_TOP_N = 6;
export const BOOTSTRAP_AUTO_LINK_CREATORS_MAX = 5;
export const REEL_BACKGROUND_REFRESH_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
export const REEL_BACKGROUND_REFRESH_STALE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const REEL_FREEZE_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const MAX_BACKGROUND_REFRESH_PER_FEED = 2;

export const DEFAULT_DISCOVERY_MIN_VIEWS = 25_000;
export const DEFAULT_FEED_DISCOVERY_MIN_VIEWS = 10_000;
export const DISCOVERY_TARGET_FILL_REELS = 12;
export const DISCOVERY_FALLBACK_THRESHOLD = 8;
export const CACHE_INSTANT_MIN_REELS = 6;
export const BACKGROUND_PREWARM_THRESHOLD = 12;
export const BACKGROUND_PREWARM_DEBOUNCE_MS = 45_000;
export const FEED_SCRAPECREATORS_TIMEOUT_MS = 9_000;
export const FEED_WAVE_TIME_BUDGET_MS = 7_500;
export const WAVE2_MIN_CLEAN_REELS = 7;
export const MAX_DISCOVERY_API_CALLS_PER_BATCH = 4;
export const MAX_ZERO_VIEW_CREATOR_SYNCS_PER_BATCH = 3;
export const MIN_HIGH_REACH_CREATOR_FOLLOWERS = 10_000;

export type ReelsFeedSortBy =
  | 'fresh_mix'
  | 'outlier_score'
  | 'views'
  | 'posted_at'
  | 'engagement_rate';

export type ReelsFeedTab = 'all' | 'tracked' | 'vault';
export type OutlierBasis = 'creator' | 'niche';
export type ReelSourceType = 'channel_sync' | 'niche_trend' | 'direct_url' | 'instagram_dm';

export interface GlobalCreatorRow {
  handle: string;
  display_name?: string | null;
  full_name: string | null;
  avatar_r2_url: string | null;
  followers_count: number;
  median_views: number;
  last_synced_at: string | null;
  last_reels_pulled_at?: string | null;
  creator_pk?: string | null;
  niche_tags?: string[] | null;
  niche_clusters?: string[] | null;
  dna_archetypes?: string[] | null;
  trend_keywords?: string[] | null;
  language?: string | null;
  is_tracked?: boolean;
  updated_at?: string | null;
}

export interface GlobalReelRow {
  shortcode: string;
  permalink: string;
  creator_handle: string;
  title: string;
  caption: string | null;
  thumb_r2_url: string | null;
  thumb_proxy_url?: string | null;
  video_r2_url: string | null;
  video_cached: boolean;
  media_unavailable?: boolean | null;
  views: number | null;
  likes: number;
  comments: number;
  outlier_score: number | null;
  outlier_basis?: OutlierBasis | null;
  source_type?: ReelSourceType | null;
  engagement_rate: number;
  posted_at: string | null;
  last_stats_refresh_at: string | null;
  niche_tags?: string[] | null;
  niche_clusters?: string[] | null;
  trend_keywords?: string[] | null;
  search_tags?: string[] | null;
  video_format?: VideoRadarStoredFormat | null;
  video_format_secondary?: VideoRadarFormatId | null;
  format_source?: VideoRadarFormatSource | null;
  format_confidence?: number | null;
  verified_niche?: string | null;
  niche_confidence?: number | null;
  is_shock_or_graphic?: boolean | null;
  is_low_craft?: boolean | null;
  language?: string | null;
  scout_channel?: 'creator_match' | 'open_discovery' | 'adjacent_craft' | null;
  transcript?: string | null;
  ai_breakdown?: ReelAiBreakdown | Record<string, unknown> | string | null;
  audio_id?: string | null;
  audio_title?: string | null;
  audio_artist?: string | null;
  audio_is_original?: boolean | null;
  duration_seconds?: number | null;
  duration_sec?: number | null;
  vault_saved?: boolean;
  saved_from?: string | null;
  analysis_status?: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' | null;
  analysis_error?: string | null;
  analysis_started_at?: string | null;
  analysis_completed_at?: string | null;
  vault_category?: string | null;
  vault_tags?: string[] | null;
  dna_fingerprint?: string | null;
  dna_adapt_prep_json?: Record<string, unknown> | null;
  deep_analysis_json?: Record<string, unknown> | null;
  deep_analysis_status?: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' | null;
  deep_analysis_updated_at?: string | null;
  updated_at?: string | null;
}

export interface NicheSyncLogRow {
  niche_key: string;
  niche_label?: string | null;
  generated_keywords?: string[] | null;
  sub_tags?: string[] | null;
  query_cursors?: Record<string, string> | null;
  suggested_terms?: string[] | null;
  used_queries?: string[] | null;
  snowball_handles?: string[] | null;
  synced_handles?: string[] | null;
  last_synced_at?: string | null;
  last_scouted_at?: string | null;
  reels_discovered?: number | null;
}

export type RadarProfileStatus = 'idle' | 'seeding' | 'ready' | 'error';

export interface UserRadarProfileRow {
  user_id: string;
  profile_id?: string | null;
  niche_key: string;
  niche_label: string;
  niche_signature?: string | null;
  voice_summary: string | null;
  interest_tags: string[];
  radar_status: RadarProfileStatus;
  radar_seeded_count: number;
  seeded_at: string | null;
  radar_last_error: string | null;
  updated_at: string;
}

export interface OnboardingRadarAnalysisInput {
  niche?: string;
  niches?: string[];
  customNiches?: string[];
  occupationsSkills?: string[];
  businessModels?: string[];
  brandVoices?: string[];
  speakingCadence?: string;
  targetAudience?: string;
  coreOffer?: string;
  primaryGrowthObjective?: string;
  instagramHandle?: string;
  voiceDnaSummary?: string;
  writingSample?: string;
}

export interface OnboardingRadarAnalysisResult {
  niche_label: string;
  niche_key: string;
  voice_summary: string;
  interest_tags: string[];
}

export interface RadarBootstrapResult {
  source: 'database' | 'seeding' | 'cold_seed';
  radarStatus: RadarProfileStatus;
  count: number;
  nicheKey: string;
  nicheLabel: string;
  nicheSignature?: string;
  interestTags: string[];
  creditsUsed: number;
  linkedCreatorsCount: number;
  skippedRecentScout?: boolean;
  lastError?: string | null;
}

export interface UserRadarStatusResult {
  radarStatus: RadarProfileStatus;
  profileId?: string | null;
  nicheKey: string | null;
  nicheLabel: string | null;
  nicheSignature?: string | null;
  voiceSummary: string | null;
  interestTags: string[];
  seededCount: number;
  seededAt: string | null;
  lastError: string | null;
  cooldownRemainingMs: number;
  nextScoutAllowedAt: string | null;
}

export interface ReelsFeedQueryParams {
  userId?: string | null;
  profileId?: string | null;
  nicheSignature?: string | null;
  primaryNiche?: string | null;
  secondaryNiches?: string[];
  targetAudience?: string | null;
  bypassForYouCache?: boolean;
  tab?: ReelsFeedTab;
  perspective?: 'discover' | 'for_you';
  videoFormat?: VideoRadarFormatFilter;
  creatorDna?: CreatorDnaRadarInput | null;
  nicheKey?: string | null;
  dnaKeywords?: string[];
  includeAllNiches?: boolean;
  channels?: string[];
  minOutlier?: number;
  maxOutlier?: number;
  minViews?: number;
  maxViews?: number;
  minEngagement?: number;
  maxEngagement?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  seed?: string;
  allowBackgroundUnseenRotation?: boolean;
  vaultOnly?: boolean;
  targetLanguage?: string;
  limit?: number;
  offset?: number;
  maxDbRows?: number;
  preloadedRadarProfile?: UserRadarProfileRow | null;
  hasPreloadedRadarProfile?: boolean;
  preloadedImpressionsByShortcode?: Map<string, ReelImpressionRecord>;
}

export interface ReelsServiceDependencies {
  supabase?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  dnsLookup?: DnsLookupFn;
  mirrorImage?: typeof mirrorImageToR2;
  mirrorVideo?: typeof mirrorVideoToR2;
  r2Options?: R2MirrorOptions;
  nowMs?: () => number;
  scrapeTimeoutMs?: number;
  scrapeMaxAttempts?: number;
  skipKeyCooldownOnTimeout?: boolean;
  scrapeNoRetryOnTimeout?: boolean;
  waveBudgetMs?: number;
  allowBackgroundPrewarmInTests?: boolean;
  backgroundPrewarmDebounceMs?: number;
  onBackgroundPrewarmScheduled?: (key: string) => void;
  universalSearchDeadlineMs?: number;
  thumbMirrorBudgetMs?: number;
  generateNicheKeywords?: (nicheLabel: string) => Promise<{
    keywords: string[];
    subTags: string[];
  }>;
  analyzeOnboardingProfile?: (
    input: OnboardingRadarAnalysisInput
  ) => Promise<OnboardingRadarAnalysisResult>;
  analyzeReelBreakdown?: (input: {
    shortcode: string;
    title: string;
    creatorHandle: string;
    caption: string;
    transcript: string;
    views: number;
    likes: number;
    comments: number;
    outlierScore: number | null;
    engagementRate: number;
  }) => Promise<ReelAiBreakdown>;
  executeReelAnalysisAi?: (params: {
    systemInstruction: string;
    contents: string;
    responseSchema: Record<string, unknown>;
    hasVisualFrames?: boolean;
    inlineVideo?: { base64: string; mimeType: string; byteLength: number } | null;
    modelOverride?: string;
  }) => Promise<Record<string, unknown>>;
  fetchR2VideoFn?: (
    videoUrl: string,
    opts?: { maxBytes?: number; timeoutMs?: number }
  ) => Promise<{ base64: string; mimeType: string; byteLength: number } | null>;
  skipBackgroundWorkers?: boolean;
  retryDelayMs?: number;
}

let cachedSupabaseSig = '';
let cachedSupabaseClient: SupabaseClient | null = null;

// In-memory in-flight locks to prevent React double-mounts or concurrent clicks
// from double-billing ScrapeCreators API credits or duplicating R2 uploads.
const inFlightSyncs = new Map<string, Promise<unknown>>();
const inFlightScouts = new Map<string, Promise<unknown>>();
const inFlightBootstraps = new Map<string, Promise<{ count: number; creditsUsed: number; error: string | null }>>();
const radarProfileMemoryFallback = new Map<string, UserRadarProfileRow>();
const inFlightVideoCaches = new Map<
  string,
  Promise<{
    videoUrl: string;
    cached: boolean;
    reel: GlobalReelRow;
    creditsUsed: number;
    fallbackStreamUrl?: string | null;
    r2Unavailable?: boolean;
    r2Diagnostic?: string | null;
  }>
>();
const inFlightThumbRepairs = new Set<string>();
const recentThumbRepairAttempts = new Map<string, number>();
const unavailableMediaShortcodes = new Set<string>();
const inFlightLoadMore = new Map<string, Promise<unknown>>();
const creatorPaginationCursors = new Map<
  string,
  { nextMaxId: string | null; page: number; exhausted: boolean }
>();
const nicheDiscoveryStateMemory = new Map<string, NicheSyncLogRow>();
const impressionMemoryFallback = new Map<string, ReelImpressionRecord>();
const recentUnseenRotationTriggers = new Map<string, number>();
const inFlightBackgroundPrewarms = new Map<string, Promise<unknown>>();
const recentBackgroundPrewarms = new Map<string, number>();

export function getBackgroundPrewarmStatsForTests(): {
  inFlightCount: number;
  recentKeys: string[];
  waitForAllInFlight: () => Promise<void>;
} {
  return {
    inFlightCount: inFlightBackgroundPrewarms.size,
    recentKeys: Array.from(recentBackgroundPrewarms.keys()),
    waitForAllInFlight: async () => {
      await Promise.allSettled(Array.from(inFlightBackgroundPrewarms.values()));
    },
  };
}

const FOR_YOU_FEED_CACHE_TTL_MS = 60_000; // 60 seconds
const FOR_YOU_FEED_CACHE_MAX_ENTRIES = 200;
interface ForYouFeedCacheEntry {
  at: number;
  userId: string;
  profileId: string;
  nicheSignature: string;
  payload: QueryReelsFeedResult;
}
const forYouFeedCache = new Map<string, ForYouFeedCacheEntry>();
const lastProfileNicheSignatureMap = new Map<string, string>();

export function invalidateForYouFeedCache(params?: {
  userId?: string | null;
  profileId?: string | null;
  clearRadarProfile?: boolean;
}): number {
  const targetUser = params?.userId ? String(params.userId).trim() : '';
  const targetProfile = params?.profileId ? String(params.profileId).trim() : '';
  let removed = 0;

  for (const [key, entry] of forYouFeedCache.entries()) {
    const userMatch = !targetUser || entry.userId === targetUser;
    const profileMatch = !targetProfile || entry.profileId === targetProfile;
    if (userMatch && profileMatch) {
      forYouFeedCache.delete(key);
      removed += 1;
    }
  }

  if (params?.clearRadarProfile && targetUser) {
    if (targetProfile) {
      const scopeKey = normalizeRadarProfileScopeKey(targetUser, targetProfile);
      radarProfileMemoryFallback.delete(scopeKey);
      lastProfileNicheSignatureMap.delete(scopeKey);
    } else {
      const prefix = `${targetUser}::`;
      for (const k of Array.from(radarProfileMemoryFallback.keys())) {
        if (k === targetUser || k.startsWith(prefix)) {
          radarProfileMemoryFallback.delete(k);
        }
      }
      for (const k of Array.from(lastProfileNicheSignatureMap.keys())) {
        if (k.startsWith(prefix)) {
          lastProfileNicheSignatureMap.delete(k);
        }
      }
    }
  }

  return removed;
}

export function getForYouFeedCacheStatsForTests(): {
  size: number;
  keys: string[];
  signatures: Record<string, string>;
} {
  return {
    size: forYouFeedCache.size,
    keys: Array.from(forYouFeedCache.keys()),
    signatures: Object.fromEntries(lastProfileNicheSignatureMap.entries()),
  };
}

export interface ScrapeCreatorsTelemetrySnapshot {
  api_calls_made: number;
  cache_hits_count: number;
  credits_saved_est: number;
}

const scrapeCreatorsTelemetry: ScrapeCreatorsTelemetrySnapshot = {
  api_calls_made: 0,
  cache_hits_count: 0,
  credits_saved_est: 0,
};

export function getScrapeCreatorsTelemetrySnapshot(): ScrapeCreatorsTelemetrySnapshot {
  return { ...scrapeCreatorsTelemetry };
}

export function recordScrapeCreatorsCacheHit(savedCredits = 1): void {
  const delta = Number.isFinite(savedCredits) && savedCredits > 0 ? Math.round(savedCredits) : 1;
  scrapeCreatorsTelemetry.cache_hits_count += 1;
  scrapeCreatorsTelemetry.credits_saved_est += delta;
}

const EPHEMERAL_MEDIA_TTL_MS = 15 * 60 * 1000; // 15 minutes
const EPHEMERAL_MEDIA_MAX_ENTRIES = 500;
const THUMB_REPAIR_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const AUTO_PRECACHE_TOP_N = 8;
const AUTO_PRECACHE_CONCURRENCY = 2;
const MAX_BACKGROUND_THUMB_BACKFILL = 6;

interface EphemeralMediaCacheEntry {
  videoUrl?: string;
  thumbUrl?: string;
  cachedAtMs: number;
  expiresAt: number;
}

const ephemeralMediaUrlCache = new Map<string, EphemeralMediaCacheEntry>();

export function rememberEphemeralMediaUrls(
  shortcode: string,
  urls: { videoUrl?: string | null; thumbUrl?: string | null },
  nowMs = Date.now()
): void {
  const code = String(shortcode || '').trim();
  if (!code) return;
  const videoUrl = typeof urls.videoUrl === 'string' ? urls.videoUrl.trim() : '';
  const thumbUrl = typeof urls.thumbUrl === 'string' ? urls.thumbUrl.trim() : '';
  if (!videoUrl && !thumbUrl) return;

  const existing = ephemeralMediaUrlCache.get(code);
  ephemeralMediaUrlCache.set(code, {
    videoUrl: videoUrl || existing?.videoUrl,
    thumbUrl: thumbUrl || existing?.thumbUrl,
    cachedAtMs: videoUrl ? nowMs : (existing?.cachedAtMs ?? nowMs),
    expiresAt: nowMs + EPHEMERAL_MEDIA_TTL_MS,
  });

  if (ephemeralMediaUrlCache.size > EPHEMERAL_MEDIA_MAX_ENTRIES) {
    const oldestKey = ephemeralMediaUrlCache.keys().next().value;
    if (oldestKey) ephemeralMediaUrlCache.delete(oldestKey);
  }
}

export function getEphemeralMediaUrls(
  shortcode: string,
  nowMs = Date.now()
): { videoUrl: string | null; thumbUrl: string | null; cachedAtMs: number | null } {
  const code = String(shortcode || '').trim();
  if (!code) return { videoUrl: null, thumbUrl: null, cachedAtMs: null };
  const entry = ephemeralMediaUrlCache.get(code);
  if (!entry) return { videoUrl: null, thumbUrl: null, cachedAtMs: null };
  if (entry.expiresAt <= nowMs) {
    ephemeralMediaUrlCache.delete(code);
    return { videoUrl: null, thumbUrl: null, cachedAtMs: null };
  }
  let validVideoUrl: string | null = entry.videoUrl || null;
  if (
    validVideoUrl &&
    isInstagramCdnUrlExpired(validVideoUrl, { cachedAtMs: entry.cachedAtMs, nowMs })
  ) {
    validVideoUrl = null;
    clearEphemeralMediaVideoUrl(code);
  }
  return {
    videoUrl: validVideoUrl,
    thumbUrl: entry.thumbUrl || null,
    cachedAtMs: validVideoUrl ? entry.cachedAtMs : null,
  };
}

export function clearEphemeralMediaVideoUrl(shortcode: string): void {
  const code = String(shortcode || '').trim();
  if (!code) return;
  const entry = ephemeralMediaUrlCache.get(code);
  if (!entry) return;
  if (entry.thumbUrl) {
    ephemeralMediaUrlCache.set(code, {
      thumbUrl: entry.thumbUrl,
      cachedAtMs: entry.cachedAtMs,
      expiresAt: entry.expiresAt,
    });
  } else {
    ephemeralMediaUrlCache.delete(code);
  }
}

const RESOLVED_IG_STREAM_TTL_MS = 20 * 60 * 1000; // 20 minutes for fresh Instagram MP4 URLs
const RESOLVED_R2_STREAM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for permanent R2 edge URLs
const RESOLVED_STREAM_MAX_ENTRIES = 1_000;
const NEGATIVE_STREAM_410_TTL_MS = NEGATIVE_STREAM_CACHE_TTL_MS; // Strictly <= 30s (always bypassed on ?fresh=1)

export interface ResolvedStreamCacheEntry {
  url: string;
  isR2: boolean;
  cachedAtMs: number;
  expiresAt: number;
}

interface NegativeStreamCacheEntry {
  statusCode: 404 | 410 | 422 | 502 | 503;
  reason: ReelMediaFailureReason;
  details: string;
  expiresAt: number;
}

const resolvedStreamUrlCache = new Map<string, ResolvedStreamCacheEntry>();
const negativeStreamCache = new Map<string, NegativeStreamCacheEntry>();

export function rememberResolvedStreamUrl(
  shortcode: string,
  entry: { url: string; isR2: boolean },
  nowMs = Date.now()
): void {
  const code = String(shortcode || '').trim();
  const cleanUrl = String(entry.url || '').trim();
  if (!code || !cleanUrl) return;
  const ttlMs = entry.isR2 ? RESOLVED_R2_STREAM_TTL_MS : RESOLVED_IG_STREAM_TTL_MS;
  resolvedStreamUrlCache.set(code, {
    url: cleanUrl,
    isR2: entry.isR2,
    cachedAtMs: nowMs,
    expiresAt: nowMs + ttlMs,
  });
  negativeStreamCache.delete(code);
  if (entry.isR2) {
    markPublicR2VideoKnownPresent(code, cleanUrl, nowMs);
  }
  if (resolvedStreamUrlCache.size > RESOLVED_STREAM_MAX_ENTRIES) {
    const oldest = resolvedStreamUrlCache.keys().next().value;
    if (oldest) resolvedStreamUrlCache.delete(oldest);
  }
}

export function getResolvedStreamCacheEntry(
  shortcode: string,
  nowMs = Date.now()
): ResolvedStreamCacheEntry | null {
  const code = String(shortcode || '').trim();
  if (!code) return null;
  const entry = resolvedStreamUrlCache.get(code);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    resolvedStreamUrlCache.delete(code);
    return null;
  }
  if (
    !entry.isR2 &&
    isInstagramCdnUrlExpired(entry.url, { cachedAtMs: entry.cachedAtMs, nowMs })
  ) {
    resolvedStreamUrlCache.delete(code);
    return null;
  }
  return entry;
}

export function clearResolvedStreamCacheEntry(shortcode: string): void {
  const code = String(shortcode || '').trim();
  if (!code) return;
  resolvedStreamUrlCache.delete(code);
  negativeStreamCache.delete(code);
}

export function clearReelsServiceCachesForTests(): void {
  ephemeralMediaUrlCache.clear();
  resolvedStreamUrlCache.clear();
  negativeStreamCache.clear();
  inFlightStreamResolveMap.clear();
  clearR2VideoMirrorCachesForTests();
  inFlightVideoCaches.clear();
  inFlightThumbRepairs.clear();
  recentThumbRepairAttempts.clear();
  inFlightBootstraps.clear();
  radarProfileMemoryFallback.clear();
  unavailableMediaShortcodes.clear();
  inFlightLoadMore.clear();
  creatorPaginationCursors.clear();
  nicheDiscoveryStateMemory.clear();
  impressionMemoryFallback.clear();
  recentUnseenRotationTriggers.clear();
  inFlightBackgroundPrewarms.clear();
  recentBackgroundPrewarms.clear();
  forYouFeedCache.clear();
  lastProfileNicheSignatureMap.clear();
  serverSeenVideoMemory.clear();
  recentQueryEntropyStore.clear();
  userSeenVideosTableMissing = false;
  userSeenVideosMissingWarned = false;
  scrapeCreatorsTelemetry.api_calls_made = 0;
  scrapeCreatorsTelemetry.cache_hits_count = 0;
  scrapeCreatorsTelemetry.credits_saved_est = 0;
  resetScrapeCreatorsPoolForTests();
}

export function isReelMediaUnavailable(shortcode: string): boolean {
  return unavailableMediaShortcodes.has(String(shortcode || '').trim());
}

export function getInFlightLockCounts(): { syncs: number; scouts: number; bootstraps: number } {
  return {
    syncs: inFlightSyncs.size,
    scouts: inFlightScouts.size,
    bootstraps: inFlightBootstraps.size,
  };
}

export function getSupabaseConfig(env: NodeJS.ProcessEnv = process.env): {
  url: string;
  secretKey: string;
  configured: boolean;
} {
  const url = (env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const secretKey = (env.SUPABASE_SECRET_KEY || '').trim();
  return {
    url,
    secretKey,
    configured: Boolean(url && secretKey),
  };
}

export function getSupabaseAdminClient(
  env: NodeJS.ProcessEnv = process.env
): SupabaseClient | null {
  const cfg = getSupabaseConfig(env);
  if (!cfg.configured) return null;
  const sig = `${cfg.url}:${cfg.secretKey.length}`;
  if (cachedSupabaseClient && cachedSupabaseSig === sig) {
    return cachedSupabaseClient;
  }
  cachedSupabaseSig = sig;
  cachedSupabaseClient = createClient(cfg.url, cfg.secretKey, {
    auth: { persistSession: false },
  });
  return cachedSupabaseClient;
}

export function getScrapeCreatorsApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return discoverKeysFromEnv(env)[0]?.key || '';
}

/**
 * Normalizes an Instagram handle (lowercase, strips leading @ and profile URL wrappers).
 */
export function normalizeInstagramHandle(raw: string | null | undefined): string {
  let str = String(raw || '').trim();
  if (!str) return '';
  const urlMatch = str.match(/instagram\.com\/([A-Za-z0-9._]{1,30})(?:\/|\?|$)/i);
  if (
    urlMatch?.[1] &&
    !['reel', 'reels', 'p', 'tv', 'stories', 'explore', 'share'].includes(
      urlMatch[1].toLowerCase()
    )
  ) {
    str = urlMatch[1];
  }
  str = str.replace(/^@+/, '').replace(/\/+$/, '').trim().toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(str)) {
    return '';
  }
  return str;
}

/**
 * Extracts the EXACT case-sensitive Instagram shortcode from a Reel/Post URL or bare code.
 * Handles `/reel/`, `/reels/`, `/p/`, `/tv/`, and `/{username}/reel/`.
 * NEVER calls `.toUpperCase()` or `.toLowerCase()`.
 */
export function extractExactInstagramShortcode(raw: string | null | undefined): string | null {
  return extractCanonicalInstagramShortcode(raw);
}

export function buildCanonicalReelPermalink(shortcode: string): string {
  return `https://www.instagram.com/reel/${shortcode.trim()}/`;
}

export function isAllowedInstagramShareHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  return (
    clean === 'instagram.com' ||
    clean === 'www.instagram.com' ||
    clean === 'm.instagram.com' ||
    clean === 'l.instagram.com' ||
    clean === 'ig.me'
  );
}

/**
 * Full Instagram URL & Mobile `/share/` Redirect Resolver:
 * - If URL contains `/share/` (iOS/Android mobile share link), safely follows redirects
 *   server-side (restricted to Instagram hosts via SSRF guard) and reads final response.url.
 * - Extracts exact case-sensitive shortcode using `/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/`.
 * - Always returns canonical permalink `https://www.instagram.com/reel/${shortcode}/`.
 */
export async function resolveInstagramShortcode(
  rawUrl: string | null | undefined,
  deps?: Pick<ReelsServiceDependencies, 'fetchImpl' | 'dnsLookup'>
): Promise<{
  shortcode: string;
  permalink: string;
  resolvedFromShare: boolean;
} | null> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  // Direct fast-path (non-share URL or bare shortcode)
  if (!/\/share\//i.test(trimmed)) {
    const directCode = extractExactInstagramShortcode(trimmed);
    if (!directCode) return null;
    return {
      shortcode: directCode,
      permalink: buildCanonicalReelPermalink(directCode),
      resolvedFromShare: false,
    };
  }

  // Mobile `/share/` URL — validate strictly against Instagram allowlist before fetching
  const safeUrl = await isSafePublicUrl(trimmed, {
    dnsLookup: deps?.dnsLookup,
    allowedHostCheck: isAllowedInstagramShareHost,
  });
  if (!safeUrl) {
    throw new Error('Only valid https://instagram.com/share/... links are supported.');
  }

  try {
    const { response, finalUrl } = await safeFetchPublicUrl(trimmed, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      maxRedirects: 6,
      timeoutMs: 10_000,
      fetchImpl: deps?.fetchImpl,
      dnsLookup: deps?.dnsLookup,
      allowedHostCheck: isAllowedInstagramShareHost,
    });

    const candidateUrl = String(response.url || finalUrl?.toString() || '').trim();
    const resolvedCode = extractExactInstagramShortcode(candidateUrl);
    if (resolvedCode) {
      return {
        shortcode: resolvedCode,
        permalink: buildCanonicalReelPermalink(resolvedCode),
        resolvedFromShare: true,
      };
    }

    // Fallback: inspect canonical/og:url meta tag in HTML if Instagram returned a soft redirect page
    const html = (await response.text().catch(() => '')).slice(0, 48_000);
    const metaMatch = html.match(
      /https?:\/\/(?:www\.)?instagram\.com\/(?:[^"'\s]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,32})/i
    );
    if (metaMatch?.[1]) {
      return {
        shortcode: metaMatch[1],
        permalink: buildCanonicalReelPermalink(metaMatch[1]),
        resolvedFromShare: true,
      };
    }

    return null;
  } catch (err) {
    console.warn(
      '[ReelsShareResolver] Failed to follow Instagram /share/ redirect:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

/**
 * Derives a clean, human-readable title from the first sentence/hook line of a caption
 * (trimmed to ~60 chars). Never returns a raw shortcode string.
 */
export function deriveHumanReadableReelTitle(
  caption?: string | null,
  postedAt?: string | null,
  shortcode?: string | null
): string {
  const cleaned = cleanCaptionHookLine(caption, 60);
  if (cleaned && !isRawShortcodeTitle(cleaned, shortcode)) {
    return cleaned;
  }
  if (postedAt) {
    const parsed = new Date(postedAt);
    if (!Number.isNaN(parsed.getTime())) {
      const formatted = parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return `Instagram Reel · ${formatted}`;
    }
  }
  return 'Untitled Instagram Reel';
}

function isPlaceholderTitle(title: string | null | undefined, shortcode: string): boolean {
  const trimmed = String(title || '').trim();
  if (!trimmed) return true;
  if (isRawShortcodeTitle(trimmed, shortcode)) return true;
  if (trimmed.startsWith('Instagram Reel ·')) return true;
  if (trimmed === 'Untitled Instagram Reel') return true;
  return false;
}

export function computeMedianViews(
  viewCounts: ReadonlyArray<number | null | undefined>
): number {
  const valid = viewCounts
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return Math.round(valid[mid]);
  }
  return Math.round((valid[mid - 1] + valid[mid]) / 2);
}

export const DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS = 25_000;

export function computeOutlierScore(
  views: number | null | undefined,
  medianViews: number | null | undefined,
  opts?: { allowNullWhenNoMedian?: boolean }
): number | null {
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) {
    return null;
  }
  if (typeof medianViews !== 'number' || !Number.isFinite(medianViews) || medianViews <= 0) {
    return opts?.allowNullWhenNoMedian ? null : 1.0;
  }
  return Number((views / medianViews).toFixed(1));
}

export function resolveEffectiveOutlierScore(
  views: number | null | undefined,
  storedOutlier: number | null | undefined,
  creatorMedianViews?: number | null
): number | null {
  if (typeof storedOutlier === 'number' && Number.isFinite(storedOutlier) && storedOutlier > 0) {
    return Number(storedOutlier.toFixed(1));
  }
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) {
    return null;
  }
  const basisMedian =
    typeof creatorMedianViews === 'number' &&
    Number.isFinite(creatorMedianViews) &&
    creatorMedianViews > 0
      ? creatorMedianViews
      : DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS;
  return computeOutlierScore(views, basisMedian);
}

export function computeEngagementRate(
  views: number | null | undefined,
  likes: number | null | undefined,
  comments: number | null | undefined
): number | null {
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) return null;
  const safeLikes = typeof likes === 'number' && Number.isFinite(likes) && likes > 0 ? likes : 0;
  const safeComments =
    typeof comments === 'number' && Number.isFinite(comments) && comments > 0 ? comments : 0;
  const totalEng = safeLikes + safeComments;
  if (totalEng > views) return null;
  const pct = (totalEng / views) * 100;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return Number(Math.min(100, pct).toFixed(2));
}

/**
 * Sanitizes keyword input before inserting into PostgREST `.or()` ilike filters
 * to prevent filter syntax injection.
 */
export function sanitizePostgrestKeyword(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .slice(0, 100)
    .replace(/[.,()\\*%_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isReelEligibleForBackgroundRefresh(
  reel: Pick<GlobalReelRow, 'posted_at' | 'last_stats_refresh_at'>,
  nowMs: number = Date.now()
): boolean {
  if (!reel.posted_at) return false;
  const postedMs = Date.parse(reel.posted_at);
  if (Number.isNaN(postedMs)) return false;
  const ageMs = nowMs - postedMs;
  if (ageMs < 0 || ageMs >= REEL_FREEZE_AGE_MS || ageMs >= REEL_BACKGROUND_REFRESH_MAX_AGE_MS) {
    return false;
  }
  if (!reel.last_stats_refresh_at) return true;
  const lastRefreshMs = Date.parse(reel.last_stats_refresh_at);
  if (Number.isNaN(lastRefreshMs)) return true;
  return nowMs - lastRefreshMs > REEL_BACKGROUND_REFRESH_STALE_MS;
}

const OVERSIZED_RAW_REEL_KEYS = [
  'raw',
  'raw_json',
  'raw_payload',
  'rawPayload',
  'rawItem',
  'rawData',
  'xdt_shortcode_media',
  'shortcode_media',
  'edge_sidecar_to_children',
  'edge_media_to_comment',
  'edge_media_to_caption',
  'edge_liked_by',
  'edge_media_preview_like',
  'dash_info',
  'video_dash_manifest',
  'video_versions',
  'image_versions2',
  'clips_metadata',
  'saved_from',
  'thumb_proxy_url',
  'thumb_source_url',
] as const;

const MAX_DB_CAPTION_LEN = 8_000;
const MAX_DB_TITLE_LEN = 300;
const MAX_DB_TRANSCRIPT_LEN = 24_000;
const MAX_DB_TAGS_PER_COL = 48;

function isClassifiedVideoFormat(value: unknown): value is VideoRadarStoredFormat {
  if (typeof value !== 'string') return false;
  const norm = value.trim().toLowerCase();
  return Boolean(norm && norm !== 'unclassified' && norm !== 'other');
}

function pickLatestIsoTimestamp(
  a?: string | null,
  b?: string | null
): string | null {
  const aTrim = typeof a === 'string' && a.trim() ? a.trim() : null;
  const bTrim = typeof b === 'string' && b.trim() ? b.trim() : null;
  if (!aTrim) return bTrim;
  if (!bTrim) return aTrim;
  const aMs = Date.parse(aTrim);
  const bMs = Date.parse(bTrim);
  if (!Number.isFinite(aMs)) return bTrim;
  if (!Number.isFinite(bMs)) return aTrim;
  return aMs >= bMs ? aTrim : bTrim;
}

/**
 * Strips oversized raw Instagram API payloads and transient client-only keys before
 * persisting into `public.global_reels` so rows remain lean (~2-3 KB/row at 100k+ scale).
 */
export function sanitizeGlobalReelRowForDb(
  row: Record<string, unknown>
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...row };
  for (const key of OVERSIZED_RAW_REEL_KEYS) {
    delete clean[key];
  }
  if (typeof clean.caption === 'string' && clean.caption.length > MAX_DB_CAPTION_LEN) {
    clean.caption = clean.caption.slice(0, MAX_DB_CAPTION_LEN);
  }
  if (typeof clean.title === 'string' && clean.title.length > MAX_DB_TITLE_LEN) {
    clean.title = clean.title.slice(0, MAX_DB_TITLE_LEN);
  }
  if (typeof clean.transcript === 'string' && clean.transcript.length > MAX_DB_TRANSCRIPT_LEN) {
    clean.transcript = clean.transcript.slice(0, MAX_DB_TRANSCRIPT_LEN);
  }
  for (const tagCol of ['niche_tags', 'niche_clusters', 'trend_keywords', 'search_tags'] as const) {
    const val = clean[tagCol];
    if (Array.isArray(val) && val.length > MAX_DB_TAGS_PER_COL) {
      clean[tagCol] = val.slice(0, MAX_DB_TAGS_PER_COL);
    }
  }
  return clean;
}

/**
 * Safe Merge-Upsert helper for `global_creators`:
 * - Unions & deduplicates `niche_tags` (preserving `ig_pk:<digits>`), `niche_clusters`, and `trend_keywords`
 * - Never wipes existing `avatar_r2_url`, `full_name`, `followers_count`, `median_views`, or `last_reels_pulled_at`
 */
export function mergeCreatorRow(
  existing: GlobalCreatorRow | null | undefined,
  incoming: Partial<GlobalCreatorRow> & { handle: string },
  opts?: { priorityNicheKey?: string | null; nowIso?: string }
): GlobalCreatorRow {
  const nowIso = opts?.nowIso || new Date().toISOString();
  const handle = normalizeInstagramHandle(incoming.handle) || existing?.handle || incoming.handle;
  const rawCreatorPk =
    typeof incoming.creator_pk === 'string' && /^\d{4,24}$/.test(incoming.creator_pk.trim())
      ? incoming.creator_pk.trim()
      : typeof existing?.creator_pk === 'string' && /^\d{4,24}$/.test(existing.creator_pk.trim())
        ? existing.creator_pk.trim()
        : null;
  const pkTags = rawCreatorPk ? [`ig_pk:${rawCreatorPk}`] : [];
  const mergedNicheTags = unionDedupeTags(
    existing?.niche_tags,
    [...(incoming.niche_tags || []), ...pkTags],
    opts?.priorityNicheKey
  );
  const mergedNicheClusters = unionDedupeTags(
    existing?.niche_clusters,
    incoming.niche_clusters,
    opts?.priorityNicheKey
  );
  const mergedTrendKeywords = unionDedupeTags(
    existing?.trend_keywords,
    incoming.trend_keywords
  );
  const mergedArchetypes = unionDedupeTags(
    existing?.dna_archetypes,
    incoming.dna_archetypes
  );

  const incomingFullName = (incoming.display_name || incoming.full_name || '').trim();
  const existingFullName = (existing?.display_name || existing?.full_name || '').trim();
  const fullName =
    incomingFullName && incomingFullName.toLowerCase() !== handle
      ? incomingFullName
      : existingFullName || incomingFullName || handle;

  const incomingFollowers =
    typeof incoming.followers_count === 'number' && Number.isFinite(incoming.followers_count)
      ? incoming.followers_count
      : 0;
  const incomingMedian =
    typeof incoming.median_views === 'number' && Number.isFinite(incoming.median_views)
      ? incoming.median_views
      : 0;
  const existingAvatar =
    typeof existing?.avatar_r2_url === 'string' && existing.avatar_r2_url.trim()
      ? existing.avatar_r2_url.trim()
      : null;
  const incomingAvatar =
    typeof incoming.avatar_r2_url === 'string' && incoming.avatar_r2_url.trim()
      ? incoming.avatar_r2_url.trim()
      : null;
  const lastPulledAt = pickLatestIsoTimestamp(
    existing?.last_reels_pulled_at,
    incoming.last_reels_pulled_at
  );
  const lastSyncedAt = pickLatestIsoTimestamp(
    existing?.last_synced_at,
    incoming.last_synced_at
  );
  const language =
    (typeof incoming.language === 'string' && incoming.language.trim()) ||
    (typeof existing?.language === 'string' && existing.language.trim()) ||
    null;

  return {
    handle,
    display_name: fullName,
    full_name: fullName,
    avatar_r2_url: incomingAvatar || existingAvatar || null,
    followers_count: incomingFollowers > 0 ? incomingFollowers : existing?.followers_count || 0,
    median_views: incomingMedian > 0 ? incomingMedian : existing?.median_views || 0,
    last_synced_at: lastSyncedAt,
    ...(lastPulledAt ? { last_reels_pulled_at: lastPulledAt } : {}),
    ...(rawCreatorPk ? { creator_pk: rawCreatorPk } : {}),
    ...(mergedNicheTags.length > 0 ? { niche_tags: mergedNicheTags } : {}),
    ...(mergedNicheClusters.length > 0 ? { niche_clusters: mergedNicheClusters } : {}),
    ...(mergedArchetypes.length > 0 ? { dna_archetypes: mergedArchetypes } : {}),
    ...(mergedTrendKeywords.length > 0 ? { trend_keywords: mergedTrendKeywords } : {}),
    ...(language ? { language } : {}),
    updated_at: incoming.updated_at || nowIso,
  };
}

/**
 * Safe Merge-Upsert helper for `global_reels`:
 * - Unions & deduplicates `niche_tags`, `niche_clusters`, `trend_keywords`, and `search_tags` (incl. `presenter:*`)
 * - Preserves existing non-empty `caption`, `title`, `video_r2_url`, `video_cached`, `thumb_r2_url`,
 *   `transcript`, `ai_breakdown`, and classified `video_format` whenever an incoming payload omits them
 * - Never overwrites a higher existing `views` count with `0`, `null`, or a smaller partial count
 */
export function mergeReelRow(
  existing: GlobalReelRow | null | undefined,
  incoming: Partial<GlobalReelRow> & { shortcode: string },
  opts?: { priorityNicheKey?: string | null; nowIso?: string }
): GlobalReelRow {
  const nowIso = opts?.nowIso || new Date().toISOString();
  const shortcode = incoming.shortcode.trim();
  const permalink = buildCanonicalReelPermalink(shortcode);

  const incomingViews =
    typeof incoming.views === 'number' && Number.isFinite(incoming.views) && incoming.views >= 0
      ? Math.round(incoming.views)
      : null;
  const existingViews =
    typeof existing?.views === 'number' && Number.isFinite(existing.views) && existing.views >= 0
      ? Math.round(existing.views)
      : null;
  const incomingLikes =
    typeof incoming.likes === 'number' && Number.isFinite(incoming.likes) ? incoming.likes : 0;
  const incomingComments =
    typeof incoming.comments === 'number' && Number.isFinite(incoming.comments)
      ? incoming.comments
      : 0;

  // Never overwrite an existing positive views count with null, 0, or a lower partial count
  const views: number | null =
    incomingViews !== null && incomingViews > 0 && existingViews !== null && existingViews > 0
      ? Math.max(existingViews, incomingViews)
      : incomingViews !== null && incomingViews > 0
        ? incomingViews
        : existingViews !== null && existingViews > 0
          ? existingViews
          : incomingViews ?? existingViews ?? null;
  const likes =
    incomingLikes > 0 && (existing?.likes || 0) > 0
      ? Math.max(existing?.likes || 0, incomingLikes)
      : incomingLikes > 0
        ? incomingLikes
        : existing?.likes || 0;
  const comments =
    incomingComments > 0 && (existing?.comments || 0) > 0
      ? Math.max(existing?.comments || 0, incomingComments)
      : incomingComments > 0
        ? incomingComments
        : existing?.comments || 0;

  const incomingCaption = typeof incoming.caption === 'string' ? incoming.caption.trim() : '';
  const existingCaption = typeof existing?.caption === 'string' ? existing.caption.trim() : '';
  const rawCaption =
    incomingCaption && incomingCaption.length >= existingCaption.length
      ? incomingCaption
      : existingCaption || incomingCaption || null;
  const caption =
    rawCaption && rawCaption.length > MAX_DB_CAPTION_LEN
      ? rawCaption.slice(0, MAX_DB_CAPTION_LEN)
      : rawCaption;

  const postedAt = incoming.posted_at || existing?.posted_at || null;

  const existingTitleValid =
    existing?.title && !isPlaceholderTitle(existing.title, shortcode) ? existing.title.trim() : '';
  const incomingTitleValid =
    incoming.title && !isPlaceholderTitle(incoming.title, shortcode) ? incoming.title.trim() : '';
  const rawTitle =
    existingTitleValid ||
    incomingTitleValid ||
    deriveHumanReadableReelTitle(caption, postedAt, shortcode);
  const title = rawTitle.slice(0, MAX_DB_TITLE_LEN);

  const incomingThumbR2 =
    typeof incoming.thumb_r2_url === 'string' && incoming.thumb_r2_url.trim()
      ? incoming.thumb_r2_url.trim()
      : null;
  const existingThumbR2 =
    typeof existing?.thumb_r2_url === 'string' && existing.thumb_r2_url.trim()
      ? existing.thumb_r2_url.trim()
      : null;
  const thumbR2Url = incomingThumbR2 || existingThumbR2 || null;

  const incomingVideoR2 =
    typeof incoming.video_r2_url === 'string' && incoming.video_r2_url.trim()
      ? incoming.video_r2_url.trim()
      : null;
  const existingVideoR2 =
    typeof existing?.video_r2_url === 'string' && existing.video_r2_url.trim()
      ? existing.video_r2_url.trim()
      : null;
  const videoR2Url = incomingVideoR2 || existingVideoR2 || null;
  const videoCached = Boolean(
    (incoming.video_cached && incomingVideoR2) ||
      (existing?.video_cached && existingVideoR2) ||
      videoR2Url
  );

  const transcript =
    (typeof incoming.transcript === 'string' && incoming.transcript.trim()) ||
    (typeof existing?.transcript === 'string' && existing.transcript.trim()) ||
    null;

  const aiBreakdown = incoming.ai_breakdown ?? existing?.ai_breakdown ?? null;

  const mergedNicheTags = unionDedupeTags(
    existing?.niche_tags,
    incoming.niche_tags,
    opts?.priorityNicheKey
  );
  const mergedNicheClusters = unionDedupeTags(
    existing?.niche_clusters,
    incoming.niche_clusters,
    opts?.priorityNicheKey
  );
  const mergedTrendKeywords = unionDedupeTags(
    existing?.trend_keywords,
    incoming.trend_keywords
  );
  let mergedSearchTags: string[] = Array.isArray(existing?.search_tags)
    ? [...existing.search_tags]
    : [];
  if (Array.isArray(incoming.search_tags)) {
    for (const tag of incoming.search_tags) {
      mergedSearchTags = mergeSearchTags(mergedSearchTags, tag);
    }
  }

  // Non-destructive format preservation: never overwrite classified format with null/unclassified/other
  const existingClassifiedFmt = isClassifiedVideoFormat(existing?.video_format)
    ? existing!.video_format!
    : null;
  const incomingClassifiedFmt = isClassifiedVideoFormat(incoming.video_format)
    ? incoming.video_format!
    : null;
  const keepExistingVisionFormat = Boolean(
    existingClassifiedFmt &&
      existing?.format_source === 'ai_vision' &&
      incoming.format_source !== 'ai_vision'
  );
  const resolvedVideoFormat = keepExistingVisionFormat
    ? existingClassifiedFmt
    : incomingClassifiedFmt ??
      existingClassifiedFmt ??
      incoming.video_format ??
      existing?.video_format ??
      undefined;
  const resolvedVideoFormatSecondary = keepExistingVisionFormat
    ? existing?.video_format_secondary ?? incoming.video_format_secondary ?? null
    : incoming.video_format_secondary ?? existing?.video_format_secondary ?? undefined;
  const resolvedFormatSource = keepExistingVisionFormat
    ? existing?.format_source
    : incomingClassifiedFmt
      ? incoming.format_source ?? existing?.format_source
      : existingClassifiedFmt
        ? existing?.format_source
        : incoming.format_source ?? existing?.format_source;
  const resolvedFormatConfidence = keepExistingVisionFormat
    ? existing?.format_confidence
    : incomingClassifiedFmt
      ? incoming.format_confidence ?? existing?.format_confidence
      : existingClassifiedFmt
        ? existing?.format_confidence
        : incoming.format_confidence ?? existing?.format_confidence;

  const existingVerifiedNiche =
    typeof existing?.verified_niche === 'string' &&
    existing.verified_niche.trim() &&
    existing.verified_niche !== 'other'
      ? existing.verified_niche.trim()
      : null;
  const incomingVerifiedNiche =
    typeof incoming.verified_niche === 'string' &&
    incoming.verified_niche.trim() &&
    incoming.verified_niche !== 'other'
      ? incoming.verified_niche.trim()
      : null;
  const resolvedVerifiedNiche =
    incomingVerifiedNiche ??
    existingVerifiedNiche ??
    incoming.verified_niche ??
    existing?.verified_niche ??
    undefined;

  const creatorHandle =
    (incoming.creator_handle && incoming.creator_handle !== 'unknown'
      ? incoming.creator_handle
      : '') ||
    existing?.creator_handle ||
    incoming.creator_handle ||
    'unknown';

  const incomingOutlier =
    typeof incoming.outlier_score === 'number' &&
    Number.isFinite(incoming.outlier_score) &&
    incoming.outlier_score > 0
      ? Number(incoming.outlier_score.toFixed(1))
      : null;
  const existingOutlier =
    typeof existing?.outlier_score === 'number' &&
    Number.isFinite(existing.outlier_score) &&
    existing.outlier_score > 0
      ? Number(existing.outlier_score.toFixed(1))
      : null;
  const outlierScore =
    incomingOutlier ??
    existingOutlier ??
    (views !== null && views > 0
      ? computeOutlierScore(views, DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS)
      : null);

  const outlierBasis: OutlierBasis | null =
    incoming.outlier_basis ?? existing?.outlier_basis ?? (outlierScore !== null ? 'creator' : 'niche');

  const sourceType: ReelSourceType | null =
    incoming.source_type ?? existing?.source_type ?? null;

  const computedEng = computeEngagementRate(views, likes, comments);
  const existingValidEng =
    typeof existing?.engagement_rate === 'number' &&
    Number.isFinite(existing.engagement_rate) &&
    existing.engagement_rate > 0 &&
    existing.engagement_rate <= 100
      ? existing.engagement_rate
      : null;
  const incomingValidEng =
    typeof incoming.engagement_rate === 'number' &&
    Number.isFinite(incoming.engagement_rate) &&
    incoming.engagement_rate > 0 &&
    incoming.engagement_rate <= 100
      ? incoming.engagement_rate
      : null;
  const engagementRate =
    computedEng !== null && computedEng > 0
      ? computedEng
      : incomingValidEng !== null
        ? incomingValidEng
        : existingValidEng ?? computedEng ?? 0;

  const durationSec =
    (typeof incoming.duration_sec === 'number' && Number.isFinite(incoming.duration_sec) && incoming.duration_sec > 0
      ? incoming.duration_sec
      : null) ??
    (typeof existing?.duration_sec === 'number' && Number.isFinite(existing.duration_sec) && existing.duration_sec > 0
      ? existing.duration_sec
      : null);

  return {
    shortcode,
    permalink,
    creator_handle: creatorHandle,
    title,
    caption,
    thumb_r2_url: thumbR2Url,
    video_r2_url: videoR2Url,
    video_cached: videoCached,
    views,
    likes,
    comments,
    outlier_score: outlierScore,
    outlier_basis: outlierBasis,
    source_type: sourceType,
    engagement_rate: engagementRate,
    posted_at: postedAt,
    last_stats_refresh_at:
      incoming.last_stats_refresh_at || existing?.last_stats_refresh_at || nowIso,
    ...(mergedNicheTags.length > 0 ? { niche_tags: mergedNicheTags } : {}),
    ...(mergedNicheClusters.length > 0 ? { niche_clusters: mergedNicheClusters } : {}),
    ...(mergedTrendKeywords.length > 0 ? { trend_keywords: mergedTrendKeywords } : {}),
    ...(mergedSearchTags.length > 0 ? { search_tags: mergedSearchTags } : {}),
    ...(resolvedVideoFormat !== undefined ? { video_format: resolvedVideoFormat } : {}),
    ...(resolvedVideoFormatSecondary !== undefined
      ? { video_format_secondary: resolvedVideoFormatSecondary }
      : {}),
    ...(resolvedFormatSource !== undefined ? { format_source: resolvedFormatSource } : {}),
    ...(resolvedFormatConfidence !== undefined ? { format_confidence: resolvedFormatConfidence } : {}),
    ...(resolvedVerifiedNiche !== undefined ? { verified_niche: resolvedVerifiedNiche } : {}),
    ...(incoming.niche_confidence !== undefined || existing?.niche_confidence !== undefined
      ? { niche_confidence: incoming.niche_confidence ?? existing?.niche_confidence }
      : {}),
    ...(incoming.is_shock_or_graphic !== undefined || existing?.is_shock_or_graphic !== undefined
      ? {
          is_shock_or_graphic: Boolean(
            incoming.is_shock_or_graphic || existing?.is_shock_or_graphic
          ),
        }
      : {}),
    ...(incoming.is_low_craft !== undefined || existing?.is_low_craft !== undefined
      ? { is_low_craft: incoming.is_low_craft ?? existing?.is_low_craft }
      : {}),
    ...(incoming.language || existing?.language
      ? { language: incoming.language || existing?.language || null }
      : {}),
    ...(incoming.scout_channel || existing?.scout_channel
      ? { scout_channel: incoming.scout_channel || existing?.scout_channel || null }
      : {}),
    ...(durationSec !== null ? { duration_sec: durationSec } : {}),
    ...(transcript !== null ? { transcript } : {}),
    ...(aiBreakdown !== null ? { ai_breakdown: aiBreakdown } : {}),
    ...(incoming.audio_id || existing?.audio_id
      ? { audio_id: incoming.audio_id || existing?.audio_id || null }
      : {}),
    ...(incoming.audio_title || existing?.audio_title
      ? { audio_title: incoming.audio_title || existing?.audio_title || null }
      : {}),
    ...(incoming.audio_artist || existing?.audio_artist
      ? { audio_artist: incoming.audio_artist || existing?.audio_artist || null }
      : {}),
    ...(incoming.audio_is_original !== undefined || existing?.audio_is_original !== undefined
      ? { audio_is_original: incoming.audio_is_original ?? existing?.audio_is_original ?? null }
      : {}),
    ...(incoming.media_unavailable !== undefined || existing?.media_unavailable !== undefined
      ? { media_unavailable: incoming.media_unavailable ?? existing?.media_unavailable ?? false }
      : {}),
    ...(incoming.vault_saved !== undefined || existing?.vault_saved !== undefined
      ? { vault_saved: incoming.vault_saved ?? existing?.vault_saved }
      : {}),
    updated_at: incoming.updated_at || nowIso,
  };
}

function toSafeCount(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  if (typeof val === 'string' && val.trim()) {
    const n = Number(val.replace(/,/g, '').trim());
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  return 0;
}

function toNullableCount(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  if (typeof val === 'string' && val.trim()) {
    const n = Number(val.replace(/,/g, '').trim());
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return null;
}

function pickNullableCount(...candidates: unknown[]): number | null {
  let firstExplicitZero: number | null = null;
  for (const c of candidates) {
    const n = toNullableCount(c);
    if (n !== null) {
      if (n > 0) return n;
      if (firstExplicitZero === null) firstExplicitZero = n;
    }
  }
  return firstExplicitZero;
}

function pickFirstPositiveCount(...candidates: unknown[]): number {
  for (const c of candidates) {
    const n = toSafeCount(c);
    if (n > 0) return n;
  }
  return 0;
}

function toCleanIdString(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return String(Math.trunc(val));
  return '';
}

function toIsoTimestamp(val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    const ms = val > 1e12 ? val : val * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    const numeric = Number(val.trim());
    if (Number.isFinite(numeric) && numeric > 1_000_000_000) {
      const ms = numeric > 1e12 ? numeric : numeric * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const d = new Date(val.trim());
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function pickFirstString(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return '';
}

export interface ParsedScrapeCreatorsProfile {
  handle: string;
  fullName: string;
  avatarUrl: string;
  followersCount: number;
  relatedAccounts: string[];
}

export function parseScrapeCreatorsProfilePayload(
  payload: unknown,
  fallbackHandle: string
): ParsedScrapeCreatorsProfile {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<
    string,
    unknown
  >;
  const user = (data.user && typeof data.user === 'object' ? data.user : data) as Record<
    string,
    unknown
  >;
  const edgeFollowedBy = (
    user.edge_followed_by && typeof user.edge_followed_by === 'object'
      ? user.edge_followed_by
      : {}
  ) as Record<string, unknown>;

  const handle =
    normalizeInstagramHandle(pickFirstString(user.username, user.handle, fallbackHandle)) ||
    normalizeInstagramHandle(fallbackHandle);

  const fullName = pickFirstString(user.full_name, user.fullName, user.name, handle);
  const avatarUrl = pickFirstString(
    user.profile_pic_url_hd,
    user.profile_pic_url,
    user.profilePicUrl,
    user.avatar_url
  );
  const followersCount = toSafeCount(
    user.follower_count ??
      user.followers_count ??
      user.followersCount ??
      edgeFollowedBy.count
  );

  // Extract related_accounts / edge_related_profiles / chaining_results for High-Reach Creator Snowballing
  const edgeRelated =
    user.edge_related_profiles && typeof user.edge_related_profiles === 'object'
      ? (user.edge_related_profiles as Record<string, unknown>)
      : data.edge_related_profiles && typeof data.edge_related_profiles === 'object'
        ? (data.edge_related_profiles as Record<string, unknown>)
        : null;

  const candidateRelatedArrays: unknown[] = [
    root.related_accounts,
    data.related_accounts,
    user.related_accounts,
    root.chaining_results,
    data.chaining_results,
    user.chaining_results,
    root.similar_accounts,
    data.similar_accounts,
    user.similar_accounts,
    edgeRelated?.edges,
  ];

  const seenRelated = new Set<string>();
  const relatedAccounts: string[] = [];
  for (const arr of candidateRelatedArrays) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      let candidateHandle = '';
      if (typeof entry === 'string') {
        candidateHandle = normalizeInstagramHandle(entry);
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const node =
          obj.node && typeof obj.node === 'object'
            ? (obj.node as Record<string, unknown>)
            : obj.user && typeof obj.user === 'object'
              ? (obj.user as Record<string, unknown>)
              : obj;
        if (node.is_private === true) continue;
        candidateHandle = normalizeInstagramHandle(
          pickFirstString(node.username, node.handle, obj.username, obj.handle)
        );
      }
      if (!candidateHandle || candidateHandle === handle || seenRelated.has(candidateHandle)) {
        continue;
      }
      seenRelated.add(candidateHandle);
      relatedAccounts.push(candidateHandle);
      if (relatedAccounts.length >= 12) break;
    }
    if (relatedAccounts.length >= 12) break;
  }

  return {
    handle,
    fullName,
    avatarUrl,
    followersCount,
    relatedAccounts,
  };
}

export interface ParsedScrapeCreatorsReel {
  shortcode: string;
  permalink: string;
  creatorHandle: string;
  creatorUserId?: string;
  creatorFullName: string;
  creatorAvatarUrl: string;
  caption: string;
  title: string;
  thumbSourceUrl: string;
  videoSourceUrl: string;
  views: number | null;
  likes: number;
  comments: number;
  engagementRate: number;
  postedAt: string | null;
  audioId?: string | null;
  audioTitle?: string | null;
  audioArtist?: string | null;
  isOriginalAudio?: boolean | null;
  durationSec?: number | null;
  locationName?: string | null;
}

function evaluateParsedReelQuality(
  item: ParsedScrapeCreatorsReel,
  targetLanguage?: string | null,
  filterOpts?: ReelFilterOptions
): ReelFilterResult {
  const combinedCaption =
    item.caption && item.caption.trim()
      ? item.caption
      : item.title && !isRawShortcodeTitle(item.title)
        ? item.title
        : '';
  return evaluateReelLanguageAndQuality(
    {
      caption: combinedCaption,
      creatorHandle: item.creatorHandle,
      creatorName: item.creatorFullName,
      locationName: item.locationName ?? null,
      audioTitle: item.audioTitle ?? null,
      audioArtist: item.audioArtist ?? null,
      views: item.views,
      likes: item.likes,
      comments: item.comments,
      durationSec: item.durationSec ?? null,
    },
    normalizeTargetLanguage(targetLanguage),
    filterOpts
  );
}

function evaluateGlobalReelRowQuality(
  row: GlobalReelRow,
  targetLanguage?: string | null,
  creatorName?: string | null,
  filterOpts?: ReelFilterOptions
): ReelFilterResult {
  const combinedCaption =
    row.caption && row.caption.trim()
      ? row.caption
      : row.title && !isRawShortcodeTitle(row.title)
        ? row.title
        : '';
  const rowTags = [
    ...(Array.isArray(row.search_tags) ? row.search_tags : []),
    ...(Array.isArray(row.trend_keywords) ? row.trend_keywords : []),
    ...(Array.isArray(row.niche_tags) ? row.niche_tags : []),
  ];
  return evaluateReelLanguageAndQuality(
    {
      caption: combinedCaption,
      transcript: row.transcript ?? null,
      creatorHandle: row.creator_handle,
      creatorName: creatorName ?? null,
      hashtags: rowTags.length > 0 ? rowTags : null,
      audioTitle: row.audio_title ?? null,
      audioArtist: row.audio_artist ?? null,
      views: row.views,
      likes: row.likes,
      comments: row.comments,
      durationSec: row.duration_seconds ?? row.duration_sec ?? null,
    },
    normalizeTargetLanguage(targetLanguage),
    filterOpts
  );
}

function extractCaptionText(rawItem: Record<string, unknown>): string {
  if (rawItem.caption && typeof rawItem.caption === 'object') {
    const capObj = rawItem.caption as Record<string, unknown>;
    if (typeof capObj.text === 'string' && capObj.text.trim()) return capObj.text.trim();
  }
  const edgeCaption = rawItem.edge_media_to_caption as Record<string, unknown> | undefined;
  if (edgeCaption && Array.isArray(edgeCaption.edges) && edgeCaption.edges.length > 0) {
    const node = (edgeCaption.edges[0] as Record<string, unknown>)?.node as
      | Record<string, unknown>
      | undefined;
    if (typeof node?.text === 'string' && node.text.trim()) return node.text.trim();
  }
  if (typeof rawItem.caption === 'string') return rawItem.caption.trim();
  if (typeof rawItem.title === 'string') return rawItem.title.trim();
  return '';
}

function unwrapScrapeCreatorsMediaNode(rawObj: Record<string, unknown>): {
  media: Record<string, unknown>;
  rawData: Record<string, unknown>;
} {
  const rawData = (
    rawObj.data && typeof rawObj.data === 'object' && !Array.isArray(rawObj.data)
      ? rawObj.data
      : {}
  ) as Record<string, unknown>;

  const media = (
    (rawData.xdt_shortcode_media && typeof rawData.xdt_shortcode_media === 'object'
      ? rawData.xdt_shortcode_media
      : null) ||
    (rawObj.xdt_shortcode_media && typeof rawObj.xdt_shortcode_media === 'object'
      ? rawObj.xdt_shortcode_media
      : null) ||
    (rawData.shortcode_media && typeof rawData.shortcode_media === 'object'
      ? rawData.shortcode_media
      : null) ||
    (rawObj.shortcode_media && typeof rawObj.shortcode_media === 'object'
      ? rawObj.shortcode_media
      : null) ||
    (rawObj.media && typeof rawObj.media === 'object' ? rawObj.media : null) ||
    (rawObj.item && typeof rawObj.item === 'object' ? rawObj.item : null) ||
    (rawData.media && typeof rawData.media === 'object' ? rawData.media : null) ||
    (rawData.item && typeof rawData.item === 'object' ? rawData.item : null) ||
    rawObj
  ) as Record<string, unknown>;

  return { media, rawData };
}

function extractThumbUrl(
  media: Record<string, unknown>,
  rawObj?: Record<string, unknown>,
  rawData?: Record<string, unknown>
): string {
  const imageVersions = media.image_versions2 as Record<string, unknown> | undefined;
  const candidateFirst =
    imageVersions && Array.isArray(imageVersions.candidates) && imageVersions.candidates.length > 0
      ? ((imageVersions.candidates[0] as Record<string, unknown>)?.url as string | undefined)
      : undefined;

  return pickFirstString(
    media.display_url,
    media.thumbnail_src,
    media.thumbnail_url,
    candidateFirst,
    media.cover_frame_url,
    rawObj?.display_url,
    rawObj?.thumbnail_url,
    rawData?.display_url,
    rawData?.thumbnail_url,
    media.image_url
  );
}

function isHttpVideoCandidateUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = unescapeInstagramMediaUrl(val);
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Ignore obvious static image URLs when scanning generic media_url/carousel nodes
  const lower = trimmed.toLowerCase();
  if (/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(lower) && !lower.includes('.mp4')) {
    return false;
  }
  return true;
}

function pickBestFromVideoVersions(versions: unknown): string {
  if (!Array.isArray(versions) || versions.length === 0) return '';
  let bestUrl = '';
  let bestScore = -1;

  for (let i = 0; i < versions.length; i++) {
    const entry = versions[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawUrl = unescapeInstagramMediaUrl(
      pickFirstString(rec.url, rec.video_url, rec.videoUrl, rec.src)
    );
    if (!isHttpVideoCandidateUrl(rawUrl)) continue;

    const lowerUrl = rawUrl.toLowerCase();
    const codec = String(rec.codec ?? rec.mime_type ?? rec.type ?? '').toLowerCase();
    let score = 100 - Math.min(i, 20); // Preserve IG's default priority as baseline
    if (lowerUrl.includes('.mp4')) score += 40;
    if (codec.includes('avc1') || codec.includes('h264') || codec.includes('mp4')) score += 35;
    if (rec.type === 101 || rec.type === 102 || rec.type === 103) score += 25; // IG H.264 progressive MP4 types
    if (lowerUrl.includes('vp9') || lowerUrl.includes('hevc') || codec.includes('vp9') || codec.includes('hev1')) {
      score -= 30;
    }
    if (lowerUrl.includes('.m3u8') || lowerUrl.includes('.mpd')) {
      score -= 80;
    }
    const width = Number(rec.width || 0);
    if (Number.isFinite(width) && width >= 480 && width <= 1080) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUrl = rawUrl;
    }
  }
  return bestUrl;
}

/**
 * Recursively extracts the best H.264 MP4 URL across ALL Instagram / ScrapeCreators JSON shapes:
 * - `video_url`, `videoUrl`
 * - `data.xdt_shortcode_media.video_url`, `data.shortcode_media.video_url`
 * - `items[0].video_versions[0].url`, `video_versions` (preferring H.264 MP4)
 * - `media.video_url`, `reel.video_url`, `node.video_url`, `clips_metadata`
 * - Video slides inside `edge_sidecar_to_children` and `carousel_media`
 * Always unescapes `&amp;` and `\u0026` so Instagram's `oh=` HMAC signature stays valid.
 */
export function extractBestMp4VideoUrl(payload: unknown): string {
  const visited = new Set<object>();

  const walk = (node: unknown, depth: number): string => {
    if (!node || typeof node !== 'object' || depth > 7) return '';
    if (visited.has(node)) return '';
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        const found = walk(item, depth + 1);
        if (found) return found;
      }
      return '';
    }

    const obj = node as Record<string, unknown>;

    // 1. Direct MP4 fields on this node
    const direct = unescapeInstagramMediaUrl(pickFirstString(obj.video_url, obj.videoUrl));
    if (isHttpVideoCandidateUrl(direct)) return direct;

    // 2. `video_versions` array on this node (prefer H.264 MP4)
    const fromVersions = pickBestFromVideoVersions(obj.video_versions);
    if (fromVersions) return fromVersions;

    // 3. Priority nested wrappers used by Instagram GraphQL & ScrapeCreators
    const priorityChildren: unknown[] = [
      obj.xdt_shortcode_media,
      obj.shortcode_media,
      obj.media,
      obj.post,
      obj.reel,
      obj.item,
      obj.node,
      obj.data,
      obj.items,
      obj.clips_metadata,
      obj.carousel_media,
      (obj.edge_sidecar_to_children as Record<string, unknown> | undefined)?.edges,
    ];
    for (const child of priorityChildren) {
      if (!child) continue;
      const found = walk(child, depth + 1);
      if (found) return found;
    }

    // 4. Direct `media_url` if it looks like a video (not a JPEG/WebP photo)
    const mediaUrl = unescapeInstagramMediaUrl(pickFirstString(obj.media_url, obj.mediaUrl));
    if (isHttpVideoCandidateUrl(mediaUrl)) {
      const lower = mediaUrl.toLowerCase();
      const mediaTypeNum = Number(obj.media_type ?? 0);
      const isVideoFlag = obj.is_video === true || mediaTypeNum === 2;
      if (isVideoFlag || lower.includes('.mp4') || lower.includes('video')) {
        return mediaUrl;
      }
    }

    // 5. Fallback shallow walk across any remaining nested objects
    for (const key of Object.keys(obj)) {
      if (
        key === 'xdt_shortcode_media' ||
        key === 'shortcode_media' ||
        key === 'media' ||
        key === 'post' ||
        key === 'reel' ||
        key === 'item' ||
        key === 'node' ||
        key === 'data' ||
        key === 'items' ||
        key === 'clips_metadata' ||
        key === 'carousel_media' ||
        key === 'edge_sidecar_to_children' ||
        key === 'video_versions' ||
        key === 'image_versions2' ||
        key === 'owner' ||
        key === 'user' ||
        key === 'comments' ||
        key === 'edge_media_to_comment' ||
        key === 'edge_media_to_parent_comment'
      ) {
        continue;
      }
      const val = obj[key];
      if (val && typeof val === 'object') {
        const found = walk(val, depth + 1);
        if (found) return found;
      }
    }

    // 6. DASH manifest XML fallback (`<BaseURL>` inside `video_dash_manifest`) when progressive URLs are absent
    const dashUrl = extractVideoUrlFromDashManifest(
      obj.video_dash_manifest ?? obj.dash_manifest ?? obj.videoDashManifest
    );
    if (isHttpVideoCandidateUrl(dashUrl)) {
      return dashUrl;
    }

    return '';
  };

  return walk(payload, 0);
}

function extractVideoUrl(
  media: Record<string, unknown>,
  rawObj?: Record<string, unknown>,
  rawData?: Record<string, unknown>
): string {
  const fromMedia = extractBestMp4VideoUrl(media);
  if (fromMedia) return fromMedia;
  if (rawData) {
    const fromData = extractBestMp4VideoUrl(rawData);
    if (fromData) return fromData;
  }
  if (rawObj) {
    const fromRaw = extractBestMp4VideoUrl(rawObj);
    if (fromRaw) return fromRaw;
  }
  return '';
}

function extractOwnerInfo(
  media: Record<string, unknown>,
  rawObj: Record<string, unknown>
): {
  owner: Record<string, unknown>;
  userId: string;
  handle: string;
  fullName: string;
  avatarUrl: string;
  followersCount: number;
} {
  const owner = (
    (media.owner && typeof media.owner === 'object' ? media.owner : null) ||
    (media.user && typeof media.user === 'object' ? media.user : null) ||
    (rawObj.owner && typeof rawObj.owner === 'object' ? rawObj.owner : null) ||
    (rawObj.user && typeof rawObj.user === 'object' ? rawObj.user : null) ||
    {}
  ) as Record<string, unknown>;

  const userId =
    toCleanIdString(owner.id) ||
    toCleanIdString(owner.pk) ||
    toCleanIdString(owner.pk_id) ||
    toCleanIdString(owner.user_id) ||
    toCleanIdString(media.owner_id) ||
    toCleanIdString(media.user_id) ||
    toCleanIdString(rawObj.owner_id) ||
    toCleanIdString(rawObj.user_id);

  const handle = normalizeInstagramHandle(
    pickFirstString(
      owner.username,
      owner.handle,
      media.owner_username,
      media.username,
      media.creator_handle,
      rawObj.owner_username,
      rawObj.username
    )
  );

  const fullName = pickFirstString(owner.full_name, owner.name);
  const avatarUrl = pickFirstString(owner.profile_pic_url_hd, owner.profile_pic_url);
  const followersCount = toSafeCount(
    owner.follower_count ??
      owner.followers_count ??
      owner.followersCount ??
      rawObj.owner_followers_count ??
      rawObj.followers_count
  );

  return { owner, userId, handle, fullName, avatarUrl, followersCount };
}

/**
 * Defensive ScrapeCreators normalizer covering all Instagram GraphQL & REST field variants
 * (`/v1/instagram/post`, `/v1/instagram/user/reels`, `/v2/instagram/reels/search`, `/v1/instagram/search/popular`).
 * Checks all ScrapeCreators metric field names using `pickFirstPositiveCount` so a 0/null on one field
 * never shadows a positive count on another field, and computes `engagementRate`.
 */
export function parseSingleReelObject(
  rawObj: Record<string, unknown>,
  fallbackHandle = '',
  fallbackShortcode = ''
): ParsedScrapeCreatorsReel | null {
  const { media, rawData } = unwrapScrapeCreatorsMediaNode(rawObj);

  const rawPermalink = pickFirstString(
    media.permalink,
    media.instagram_url,
    media.reel_url,
    media.url,
    media.link,
    rawObj.permalink,
    rawObj.instagram_url,
    rawObj.reel_url,
    rawObj.url
  );
  // Iterate candidates in priority order so a synthetic `POLARIS_...` or UUID in one field
  // never shadows a real canonical shortcode in `media.code` or `permalink`.
  const shortcodeCandidates: Array<unknown> = [
    media.shortcode,
    media.code,
    rawObj.shortcode,
    rawObj.code,
    rawPermalink,
    media.url,
    rawObj.url,
    fallbackShortcode,
  ];
  let shortcode = '';
  for (const candidate of shortcodeCandidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    const extracted = extractCanonicalInstagramShortcode(candidate);
    if (extracted) {
      shortcode = extracted;
      break;
    }
  }
  if (!shortcode) return null;

  const ownerInfo = extractOwnerInfo(media, rawObj);
  const creatorHandle =
    ownerInfo.handle || normalizeInstagramHandle(fallbackHandle) || 'unknown';
  const creatorUserId = ownerInfo.userId;
  const creatorFullName = ownerInfo.fullName;
  const creatorAvatarUrl = ownerInfo.avatarUrl;

  const caption = extractCaptionText(media) || extractCaptionText(rawObj);
  const postedAt = toIsoTimestamp(
    media.taken_at_timestamp ??
      media.taken_at ??
      media.timestamp ??
      media.created_at ??
      media.posted_at ??
      rawObj.taken_at_timestamp ??
      rawObj.taken_at
  );
  const title = deriveHumanReadableReelTitle(caption, postedAt, shortcode);

  const rawNestedMedia = (
    rawObj.media && typeof rawObj.media === 'object' ? rawObj.media : {}
  ) as Record<string, unknown>;
  const rawXdtMedia = (
    rawData.xdt_shortcode_media && typeof rawData.xdt_shortcode_media === 'object'
      ? rawData.xdt_shortcode_media
      : {}
  ) as Record<string, unknown>;

  const edgeLiked = media.edge_media_preview_like as Record<string, unknown> | undefined;
  const edgeLikedBy = media.edge_liked_by as Record<string, unknown> | undefined;
  const rawEdgeLiked = rawObj.edge_media_preview_like as Record<string, unknown> | undefined;
  const xdtEdgeLiked = rawXdtMedia.edge_media_preview_like as Record<string, unknown> | undefined;
  const edgeParentComments = media.edge_media_to_parent_comment as
    | Record<string, unknown>
    | undefined;
  const edgeComments = media.edge_media_to_comment as Record<string, unknown> | undefined;
  const rawEdgeParentComments = rawObj.edge_media_to_parent_comment as
    | Record<string, unknown>
    | undefined;
  const xdtEdgeParentComments = rawXdtMedia.edge_media_to_parent_comment as
    | Record<string, unknown>
    | undefined;
  const clipsMeta = (
    media.clips_metadata && typeof media.clips_metadata === 'object' ? media.clips_metadata : {}
  ) as Record<string, unknown>;
  const metricsObj = (
    media.metrics && typeof media.metrics === 'object'
      ? media.metrics
      : rawObj.metrics && typeof rawObj.metrics === 'object'
        ? rawObj.metrics
        : {}
  ) as Record<string, unknown>;

  const views = pickNullableCount(
    media.play_count,
    media.video_play_count,
    media.ig_play_count,
    media.video_view_count,
    media.view_count,
    media.views,
    rawNestedMedia.play_count,
    rawNestedMedia.video_play_count,
    rawNestedMedia.ig_play_count,
    rawNestedMedia.video_view_count,
    rawNestedMedia.view_count,
    rawXdtMedia.video_play_count,
    rawXdtMedia.play_count,
    rawXdtMedia.ig_play_count,
    rawXdtMedia.video_view_count,
    rawObj.play_count,
    rawObj.video_play_count,
    rawObj.ig_play_count,
    rawObj.video_view_count,
    rawObj.view_count,
    rawObj.views,
    rawData.play_count,
    rawData.video_play_count,
    rawData.ig_play_count,
    rawData.video_view_count,
    rawData.view_count,
    rawData.views,
    clipsMeta.play_count,
    metricsObj.play_count,
    metricsObj.view_count,
    metricsObj.views
  );
  const likes = pickFirstPositiveCount(
    media.like_count,
    media.likes,
    edgeLiked?.count,
    edgeLikedBy?.count,
    media.likes_count,
    rawNestedMedia.like_count,
    xdtEdgeLiked?.count,
    rawObj.like_count,
    rawObj.likes,
    rawEdgeLiked?.count,
    rawObj.likes_count,
    rawData.like_count,
    rawData.likes,
    metricsObj.like_count,
    metricsObj.likes
  );
  const comments = pickFirstPositiveCount(
    media.comment_count,
    media.comments,
    edgeParentComments?.count,
    edgeComments?.count,
    media.comments_count,
    rawNestedMedia.comment_count,
    xdtEdgeParentComments?.count,
    rawObj.comment_count,
    rawObj.comments,
    rawEdgeParentComments?.count,
    rawObj.comments_count,
    rawData.comment_count,
    rawData.comments,
    metricsObj.comment_count,
    metricsObj.comments
  );
  const engagementRate = computeEngagementRate(views, likes, comments);

  const thumbSourceUrl = extractThumbUrl(media, rawObj, rawData);
  const videoSourceUrl = extractVideoUrl(media, rawObj, rawData);

  if (views === null || views === 0 || !thumbSourceUrl) {
    console.warn(
      `[ScrapeCreatorsParser] Missing ${[
        views === null ? 'views(null)' : views === 0 ? 'views(0)' : '',
        !thumbSourceUrl ? 'thumbUrl' : '',
      ]
        .filter(Boolean)
        .join('&')} for ${shortcode}. Top-level keys:`,
      Object.keys(media).slice(0, 25)
    );
  }

  const audioCandidate = extractAudioFromRawReel(rawObj);
  const rawDuration = Number(
    media.video_duration ?? rawObj.video_duration ?? rawData.video_duration ?? Number.NaN
  );
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
  const locObj = (media.location ?? rawObj.location ?? rawData.location) as
    | Record<string, unknown>
    | undefined;
  const locationName =
    locObj && typeof locObj.name === 'string' && locObj.name.trim() ? locObj.name.trim() : null;

  return {
    shortcode,
    permalink: buildCanonicalReelPermalink(shortcode),
    creatorHandle,
    ...(creatorUserId ? { creatorUserId } : {}),
    creatorFullName,
    creatorAvatarUrl,
    caption,
    title,
    thumbSourceUrl,
    videoSourceUrl,
    views,
    likes,
    comments,
    engagementRate: engagementRate ?? 0,
    postedAt,
    ...(audioCandidate?.audio_id ? { audioId: audioCandidate.audio_id } : {}),
    ...(audioCandidate?.title ? { audioTitle: audioCandidate.title } : {}),
    ...(audioCandidate?.artist ? { audioArtist: audioCandidate.artist } : {}),
    ...(typeof audioCandidate?.is_original === 'boolean'
      ? { isOriginalAudio: audioCandidate.is_original }
      : {}),
    ...(durationSec !== null ? { durationSec } : {}),
    ...(locationName ? { locationName } : {}),
  };
}

/**
 * Returns true if the item is explicitly a static photo or carousel without a video URL.
 */
export function isExplicitNonVideoNode(rawObj: Record<string, unknown>): boolean {
  const { media, rawData } = unwrapScrapeCreatorsMediaNode(rawObj);
  const mediaTypeNum = Number(media.media_type ?? rawObj.media_type ?? rawData.media_type ?? 0);
  const productType = pickFirstString(
    media.product_type,
    rawObj.product_type,
    rawData.product_type
  ).toLowerCase();
  const typeVal = pickFirstString(
    media.type,
    rawObj.type,
    rawData.type,
    media.__typename,
    rawObj.__typename
  ).toLowerCase();
  const videoUrl = extractVideoUrl(media, rawObj, rawData);

  if (videoUrl) return false;

  return (
    mediaTypeNum === 1 ||
    mediaTypeNum === 8 ||
    typeVal === 'photo' ||
    typeVal === 'image' ||
    typeVal === 'carousel' ||
    typeVal === 'graphimage' ||
    typeVal === 'graphsidecar' ||
    productType === 'carousel_container' ||
    productType === 'feed'
  );
}

/**
 * Strict Video-Only Gatekeeper:
 * Rejects static photo/carousel posts and requires at least one verified video/Reel indicator:
 * `media_type === 2 || product_type === "clips" || type === "reel" || type === "video" || Boolean(videoUrl)`
 * (or positive video play count `play_count / video_play_count / ig_play_count > 0` on non-photo nodes).
 */
export function isInstagramReelNode(rawObj: Record<string, unknown>): boolean {
  if (isExplicitNonVideoNode(rawObj)) return false;

  const { media, rawData } = unwrapScrapeCreatorsMediaNode(rawObj);
  const mediaTypeNum = Number(media.media_type ?? rawObj.media_type ?? rawData.media_type ?? 0);
  const productType = pickFirstString(
    media.product_type,
    rawObj.product_type,
    rawData.product_type
  ).toLowerCase();
  const typeVal = pickFirstString(
    media.type,
    rawObj.type,
    rawData.type,
    media.__typename,
    rawObj.__typename
  ).toLowerCase();
  const videoUrl = extractVideoUrl(media, rawObj, rawData);
  const positiveVideoPlayCount = pickFirstPositiveCount(
    media.play_count,
    media.video_play_count,
    media.ig_play_count,
    media.video_view_count,
    rawObj.play_count,
    rawObj.video_play_count,
    rawObj.ig_play_count,
    rawObj.video_view_count
  );

  return (
    mediaTypeNum === 2 ||
    productType === 'clips' ||
    typeVal === 'reel' ||
    typeVal === 'video' ||
    typeVal === 'graphvideo' ||
    typeVal === 'xdtgraphvideo' ||
    media.is_video === true ||
    rawObj.is_video === true ||
    Boolean(videoUrl) ||
    positiveVideoPlayCount > 0
  );
}

export function parseScrapeCreatorsUserReelsPayload(
  payload: unknown,
  fallbackHandle = '',
  opts?: { strictVideoOnly?: boolean }
): ParsedScrapeCreatorsReel[] {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const data = (
    root.data && typeof root.data === 'object' && !Array.isArray(root.data) ? root.data : root
  ) as Record<string, unknown>;

  const rawArray =
    (Array.isArray(root.items) && root.items) ||
    (Array.isArray(data.items) && data.items) ||
    (Array.isArray(root.reels) && root.reels) ||
    (Array.isArray(data.reels) && data.reels) ||
    (Array.isArray(root.medias) && root.medias) ||
    (Array.isArray(data.medias) && data.medias) ||
    (Array.isArray(root.posts) && root.posts) ||
    (Array.isArray(data.posts) && data.posts) ||
    (Array.isArray(root.data) && root.data) ||
    [];

  const seen = new Set<string>();
  const out: ParsedScrapeCreatorsReel[] = [];
  for (const item of rawArray) {
    if (!item || typeof item !== 'object') continue;
    const rawObj = item as Record<string, unknown>;
    if (isExplicitNonVideoNode(rawObj)) continue;
    if (opts?.strictVideoOnly && !isInstagramReelNode(rawObj)) continue;

    const parsed = parseSingleReelObject(rawObj, fallbackHandle);
    if (!parsed || seen.has(parsed.shortcode)) continue;
    seen.add(parsed.shortcode);
    out.push(parsed);
  }
  return out;
}

export interface ParsedPopularSearchCreatorCandidate {
  handle: string;
  userId?: string;
  followersCount: number;
  topViews: number;
}

export interface ParsedZeroViewCreatorLead {
  userId: string;
  handle: string;
}

export interface ParsedPopularSearchResult {
  reels: ParsedScrapeCreatorsReel[];
  cursor: string | null;
  suggestedTerms: string[];
  creatorCandidates: ParsedPopularSearchCreatorCandidate[];
  zeroViewCreators: ParsedZeroViewCreatorLead[];
  zeroViewStubCount: number;
}

/**
 * Parses ScrapeCreators `GET /v1/instagram/search/popular?query=...&cursor=...`:
 * - Rejects non-video/static photo posts (`isInstagramReelNode`)
 * - HARD DROP on 0-view stubs (`views <= 0`): NEVER includes 0-view stubs in `reels`,
 *   and instead harvests their `owner.id` / `owner.username` into `zeroViewCreators` (`creatorsToSync`)
 *   so the discovery batch syncs that creator's verified Reels via `/v1/instagram/user/reels?require_play_counts=true`.
 * - Extracts pagination `cursor`, `suggested_terms`, and high-reach `creatorCandidates`.
 */
export function parseScrapeCreatorsPopularSearchPayload(
  payload: unknown
): ParsedPopularSearchResult {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const data = (
    root.data && typeof root.data === 'object' && !Array.isArray(root.data) ? root.data : root
  ) as Record<string, unknown>;

  const rawArray =
    (Array.isArray(root.posts) && root.posts) ||
    (Array.isArray(data.posts) && data.posts) ||
    (Array.isArray(root.items) && root.items) ||
    (Array.isArray(data.items) && data.items) ||
    (Array.isArray(root.reels) && root.reels) ||
    (Array.isArray(data.reels) && data.reels) ||
    (Array.isArray(root.medias) && root.medias) ||
    (Array.isArray(data.medias) && data.medias) ||
    (Array.isArray(root.data) && root.data) ||
    [];

  const seenCodes = new Set<string>();
  const reels: ParsedScrapeCreatorsReel[] = [];
  const creatorMap = new Map<string, ParsedPopularSearchCreatorCandidate>();
  const zeroViewCreators: ParsedZeroViewCreatorLead[] = [];
  const seenZeroViewCreatorKeys = new Set<string>();
  let zeroViewStubCount = 0;

  for (const item of rawArray) {
    if (!item || typeof item !== 'object') continue;
    const rawObj = item as Record<string, unknown>;
    if (isExplicitNonVideoNode(rawObj)) continue;

    const { media } = unwrapScrapeCreatorsMediaNode(rawObj);
    const ownerInfo = extractOwnerInfo(media, rawObj);
    const isReelNode = isInstagramReelNode(rawObj);
    const parsed = parseSingleReelObject(rawObj, ownerInfo.handle);

    // If views === null or <= 0 (missing play_count from Instagram's topic page):
    // 1) Do NOT save the missing/0-view stub row!
    // 2) Add that creator (owner.id / owner.username) to zeroViewCreators (creatorsToSync queue)
    if (!parsed || parsed.views === null || parsed.views <= 0) {
      if (parsed && (parsed.views === null || parsed.views <= 0)) {
        zeroViewStubCount += 1;
      }
      const leadUserId = ownerInfo.userId;
      const leadHandle =
        ownerInfo.handle && ownerInfo.handle !== 'unknown' ? ownerInfo.handle : '';
      if (leadUserId || leadHandle) {
        const key = `${leadUserId || '_'}:${leadHandle || '_'}`;
        const alreadyByHandle =
          Boolean(leadHandle) && zeroViewCreators.some((c) => c.handle === leadHandle);
        const alreadyById =
          Boolean(leadUserId) && zeroViewCreators.some((c) => c.userId === leadUserId);
        if (!seenZeroViewCreatorKeys.has(key) && !alreadyByHandle && !alreadyById) {
          seenZeroViewCreatorKeys.add(key);
          zeroViewCreators.push({ userId: leadUserId, handle: leadHandle });
        }
      }
      continue;
    }

    if (!isReelNode || seenCodes.has(parsed.shortcode)) continue;
    seenCodes.add(parsed.shortcode);
    reels.push(parsed);

    const handle = normalizeInstagramHandle(parsed.creatorHandle);
    if (handle && handle !== 'unknown') {
      const existing = creatorMap.get(handle);
      if (existing) {
        existing.followersCount = Math.max(existing.followersCount, ownerInfo.followersCount);
        existing.topViews = Math.max(existing.topViews, parsed.views);
        if (!existing.userId && ownerInfo.userId) existing.userId = ownerInfo.userId;
      } else {
        creatorMap.set(handle, {
          handle,
          ...(ownerInfo.userId ? { userId: ownerInfo.userId } : {}),
          followersCount: ownerInfo.followersCount,
          topViews: parsed.views,
        });
      }
    }
  }

  const pagingInfo =
    (data.paging_info && typeof data.paging_info === 'object'
      ? (data.paging_info as Record<string, unknown>)
      : null) ||
    (root.paging_info && typeof root.paging_info === 'object'
      ? (root.paging_info as Record<string, unknown>)
      : null);

  const cursor =
    pickFirstString(
      root.cursor,
      data.cursor,
      root.next_cursor,
      data.next_cursor,
      root.end_cursor,
      data.end_cursor,
      root.next_max_id,
      data.next_max_id,
      pagingInfo?.cursor,
      pagingInfo?.next_cursor,
      pagingInfo?.max_id
    ) || null;

  const candidateSuggestedArrays: unknown[] = [
    root.suggested_terms,
    data.suggested_terms,
    root.suggestedTerms,
    data.suggestedTerms,
    root.related_queries,
    data.related_queries,
    root.suggestions,
    data.suggestions,
  ];

  const seenTerms = new Set<string>();
  const suggestedTerms: string[] = [];
  for (const arr of candidateSuggestedArrays) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      let term = '';
      if (typeof entry === 'string') {
        term = entry.trim();
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        term = pickFirstString(obj.term, obj.query, obj.keyword, obj.name, obj.text);
      }
      const cleaned = term.replace(/^#+/, '').trim();
      const lower = cleaned.toLowerCase();
      if (!cleaned || cleaned.length < 2 || seenTerms.has(lower)) continue;
      seenTerms.add(lower);
      suggestedTerms.push(cleaned);
      if (suggestedTerms.length >= 16) break;
    }
    if (suggestedTerms.length >= 16) break;
  }

  return {
    reels,
    cursor,
    suggestedTerms,
    creatorCandidates: Array.from(creatorMap.values()),
    zeroViewCreators,
    zeroViewStubCount,
  };
}

export function parseScrapeCreatorsPostPayload(
  payload: unknown,
  fallbackShortcode = ''
): ParsedScrapeCreatorsReel | null {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const data = (
    root.data && typeof root.data === 'object' && !Array.isArray(root.data) ? root.data : root
  ) as Record<string, unknown>;

  if (Array.isArray(data.items) && data.items[0] && typeof data.items[0] === 'object') {
    return parseSingleReelObject(data.items[0] as Record<string, unknown>, '', fallbackShortcode);
  }
  return parseSingleReelObject(root, '', fallbackShortcode);
}

function ensureRequiredScrapeCreatorsParams(pathAndQuery: string): string {
  if (
    (pathAndQuery.includes('/v1/instagram/user/reels') ||
      pathAndQuery.includes('/v2/instagram/user/posts')) &&
    !pathAndQuery.includes('require_play_counts=')
  ) {
    return `${pathAndQuery}${pathAndQuery.includes('?') ? '&' : '?'}require_play_counts=true`;
  }
  return pathAndQuery;
}

async function fetchScrapeCreatorsJson(
  pathAndQuery: string,
  deps?: ReelsServiceDependencies
): Promise<unknown> {
  const env = deps?.env;
  const normalizedPath = ensureRequiredScrapeCreatorsParams(pathAndQuery);
  const timeoutMs =
    typeof deps?.scrapeTimeoutMs === 'number' && Number.isFinite(deps.scrapeTimeoutMs) && deps.scrapeTimeoutMs > 0
      ? Math.max(200, Math.round(deps.scrapeTimeoutMs))
      : 35_000;

  if (hasNonScIgProviderConfigured(env)) {
    const supabaseClient =
      deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(env ?? process.env);
    const bridged = await routeLegacyInstagramPath(normalizedPath, {
      env,
      fetchImpl: deps?.fetchImpl,
      signal: deps?.signal,
      timeoutMs,
      supabase: supabaseClient,
    });
    if (bridged.handled) {
      scrapeCreatorsTelemetry.api_calls_made += 1;
      return bridged.payload;
    }
  }

  const retryDelayMs =
    typeof deps?.retryDelayMs === 'number' && Number.isFinite(deps.retryDelayMs) && deps.retryDelayMs >= 0
      ? deps.retryDelayMs
      : 600;
  const maxAttempts =
    typeof deps?.scrapeMaxAttempts === 'number' && Number.isFinite(deps.scrapeMaxAttempts) && deps.scrapeMaxAttempts >= 1
      ? Math.min(3, Math.round(deps.scrapeMaxAttempts))
      : 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let resp: Response;
    try {
      resp = await scrapeCreatorsFetch(normalizedPath, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        timeoutMs,
        signal: deps?.signal,
        skipKeyCooldownOnTimeout: deps?.skipKeyCooldownOnTimeout,
        noRetryOnTimeout: deps?.scrapeNoRetryOnTimeout,
        env,
        fetchImpl: deps?.fetchImpl,
      });
    } catch (err) {
      if (
        err instanceof AllScrapeCreatorsKeysExhaustedError ||
        err instanceof ScrapeCreatorsNotConfiguredError
      ) {
        throw err;
      }
      throw err;
    }

    const text = await resp.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text.slice(0, 300) };
    }
    if (!resp.ok) {
      if (
        resp.status === 404 &&
        normalizedPath.startsWith('/v1/instagram/search/profiles')
      ) {
        // ScrapeCreators returns HTTP 404 ("No profiles found") for zero-match profile searches.
        // Treat this as a clean empty result set rather than an unhandled API error.
        scrapeCreatorsTelemetry.api_calls_made += 1;
        return { users: [], profiles: [], data: [] };
      }
      if (resp.status === 503 && attempt === 0 && maxAttempts > 1) {
        console.warn(
          `[ScrapeCreators] HTTP 503 missing play counts (0 credits charged) on ${normalizedPath}; retrying once after ${retryDelayMs}ms.`
        );
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        continue;
      }
      const errDetail =
        json && typeof json === 'object' && 'message' in json
          ? String((json as Record<string, unknown>).message)
          : `HTTP ${resp.status}`;
      throw new Error(`ScrapeCreators API error (${resp.status}): ${errDetail}`);
    }
    scrapeCreatorsTelemetry.api_calls_made += 1;
    return json;
  }
  throw new Error('ScrapeCreators API request exhausted retries.');
}

function requireSupabase(deps?: ReelsServiceDependencies): SupabaseClient {
  const client =
    deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(deps?.env ?? process.env);
  if (!client) {
    throw new Error(
      'SUPABASE_SECRET_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
  }
  return client;
}

const OPTIONAL_CREATOR_COLUMNS = [
  'display_name',
  'full_name',
  'creator_pk',
  'last_reels_pulled_at',
  'niche_tags',
  'niche_clusters',
  'dna_archetypes',
  'trend_keywords',
  'language',
  'creator_quality_score',
  'updated_at',
];
const OPTIONAL_REEL_COLUMNS = [
  'media_unavailable',
  'vault_saved',
  'transcript',
  'ai_breakdown',
  'audio_id',
  'audio_title',
  'audio_artist',
  'audio_is_original',
  'duration_sec',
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
  'outlier_basis',
  'source_type',
  'engagement_rate',
  'last_stats_refresh_at',
  'updated_at',
];

function hasAnyIgProviderConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return hasAnyIgProviderKey(env) || hasAnyScrapeCreatorsKey(env);
}

function isScrapeCreatorsKeyOrConfigError(
  err: unknown
): err is
  | AllScrapeCreatorsKeysExhaustedError
  | AllIgProvidersExhaustedError
  | ScrapeCreatorsNotConfiguredError {
  return (
    err instanceof AllScrapeCreatorsKeysExhaustedError ||
    err instanceof AllIgProvidersExhaustedError ||
    err instanceof ScrapeCreatorsNotConfiguredError
  );
}

function isScrapeCreatorsMediaUnavailableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('(404)') ||
    msg.includes('http 404') ||
    msg.includes('not found') ||
    msg.includes('private') ||
    msg.includes('media_unavailable') ||
    msg.includes('unavailable') ||
    msg.includes('deleted') ||
    msg.includes('does not exist')
  );
}

async function markReelMediaUnavailable(
  supabase: SupabaseClient,
  shortcode: string,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  const cleanCode = String(shortcode || '').trim();
  if (!cleanCode) return;
  unavailableMediaShortcodes.add(cleanCode);
  try {
    await safeMergeUpsertReels(
      supabase,
      [{ shortcode: cleanCode, media_unavailable: true, updated_at: nowIso }],
      { nowIso }
    );
  } catch (err) {
    console.warn(
      `[ReelsMediaUnavailable] Could not persist media_unavailable for ${cleanCode}:`,
      err instanceof Error ? err.message : err
    );
  }
}

export function extractScrapeCreatorsNextMaxId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;
  const pagingInfo =
    (data.paging_info && typeof data.paging_info === 'object'
      ? (data.paging_info as Record<string, unknown>)
      : null) ||
    (root.paging_info && typeof root.paging_info === 'object'
      ? (root.paging_info as Record<string, unknown>)
      : null);

  const candidate = pickFirstString(
    root.next_max_id,
    data.next_max_id,
    root.next_cursor,
    data.next_cursor,
    root.cursor,
    data.cursor,
    pagingInfo?.max_id,
    pagingInfo?.next_max_id,
    pagingInfo?.next_cursor,
    pagingInfo?.cursor,
    root.max_id,
    data.max_id,
    root.end_cursor,
    data.end_cursor
  );
  return candidate || null;
}

function stripUnknownColumnFromRows(
  rows: Array<Record<string, unknown>>,
  errorMessage: string,
  optionalColumns: readonly string[]
): { stripped: Array<Record<string, unknown>>; removedAny: boolean } {
  const lower = errorMessage.toLowerCase();
  const toRemove = optionalColumns.filter((col) => lower.includes(col));
  if (toRemove.length === 0) {
    return { stripped: rows, removedAny: false };
  }
  return {
    removedAny: true,
    stripped: rows.map((row) => {
      const copy = { ...row };
      for (const col of toRemove) delete copy[col];
      return copy;
    }),
  };
}

/**
 * Safe Merge-Upsert into `global_creators`:
 * Always fetches existing creator rows first, merges tags/metadata in TypeScript,
 * and gracefully strips optional columns if absent from the live schema.
 */
export async function safeMergeUpsertCreators(
  supabase: SupabaseClient,
  incomingRows: Array<Partial<GlobalCreatorRow> & { handle: string }>,
  opts?: { priorityNicheKey?: string | null; nowIso?: string }
): Promise<GlobalCreatorRow[]> {
  if (incomingRows.length === 0) return [];
  const handles = Array.from(
    new Set(incomingRows.map((r) => normalizeInstagramHandle(r.handle)).filter(Boolean))
  );
  let existingRaw: unknown[] = [];
  if (handles.length > 0) {
    try {
      const table = supabase.from('global_creators');
      const sel = typeof table.select === 'function' ? table.select('*') : null;
      if (sel && typeof sel.in === 'function') {
        const res = await sel.in('handle', handles);
        if (Array.isArray(res?.data)) {
          existingRaw = res.data;
        }
      }
    } catch {
      existingRaw = [];
    }
  }
  const existingMap = new Map<string, GlobalCreatorRow>(
    (existingRaw as GlobalCreatorRow[]).map((c) => [c.handle, c])
  );

  const merged = incomingRows.map((inc) =>
    mergeCreatorRow(existingMap.get(normalizeInstagramHandle(inc.handle)), inc, opts)
  );

  let payload = merged.map((row) => {
    const clean = { ...(row as unknown as Record<string, unknown>) };
    delete clean.is_tracked;
    delete clean.creator_pk; // Persisted inside niche_tags (`ig_pk:<digits>`) unless explicit column exists
    return clean;
  });

  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await supabase
      .from('global_creators')
      .upsert(payload, { onConflict: 'handle' });
    if (!error) return merged;

    const { stripped, removedAny } = stripUnknownColumnFromRows(
      payload,
      String(error.message || ''),
      OPTIONAL_CREATOR_COLUMNS
    );
    if (!removedAny) {
      throw new Error(`Supabase upsert global_creators failed: ${error.message}`);
    }
    payload = stripped;
  }

  return merged;
}

/**
 * Safe Merge-Upsert into `global_reels`:
 * Always fetches existing rows by shortcode first, merges in TypeScript so cached R2 MP4s,
 * captions, transcripts, ai_breakdown, and other niches' tags are NEVER wiped,
 * and gracefully handles optional columns.
 */
const DEFAULT_THUMB_MIRROR_FAST_BUDGET_MS = 1_200;

/**
 * Mirrors reel cover thumbnails to R2 with high concurrency (`batchSize: 12`) and a tight
 * fast-path budget (`1.2s` default). If all thumbnails finish within the budget (including
 * fast R2/mock runs), their R2 URLs are returned immediately; otherwise the HTTP response
 * proceeds immediately using `/api/reels/:shortcode/thumb` (backed by in-memory ephemeral URLs)
 * while the remaining R2 uploads finish in the background and patch Supabase.
 */
async function mirrorThumbnailsWithFastBudget(
  items: Array<{
    id: string;
    sourceUrl?: string | null;
    key: string;
    existingUrl?: string | null;
  }>,
  opts: {
    supabase: SupabaseClient;
    nowIso: string;
    deps?: ReelsServiceDependencies;
    mirrorFn: typeof mirrorImageToR2;
  }
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  if (items.length === 0) return result;
  for (const item of items) {
    if (item.existingUrl) {
      result.set(item.id, item.existingUrl);
    }
  }

  const mirrorPromise = mirrorImagesInBatches(items, {
    ...opts.deps?.r2Options,
    batchSize: 12,
    mirrorFn: opts.mirrorFn,
  });

  if (opts.deps?.skipBackgroundWorkers) {
    return mirrorPromise;
  }

  const budgetMs =
    typeof opts.deps?.thumbMirrorBudgetMs === 'number' &&
    Number.isFinite(opts.deps.thumbMirrorBudgetMs) &&
    opts.deps.thumbMirrorBudgetMs >= 0
      ? opts.deps.thumbMirrorBudgetMs
      : DEFAULT_THUMB_MIRROR_FAST_BUDGET_MS;

  let settledBeforeBudget = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const raceResult = await Promise.race([
    mirrorPromise.then((map) => {
      settledBeforeBudget = true;
      return map;
    }),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), budgetMs);
    }),
  ]);
  if (timer) clearTimeout(timer);

  if (settledBeforeBudget && raceResult) {
    return raceResult;
  }

  // Slow CDN thumbnails finish non-blocking in the background and patch `thumb_r2_url`
  void mirrorPromise
    .then(async (thumbByCode) => {
      const updates = Array.from(thumbByCode.entries())
        .filter(([, url]) => Boolean(url))
        .map(([shortcode, thumb_r2_url]) => ({ shortcode, thumb_r2_url }));
      if (updates.length > 0) {
        await safeMergeUpsertReels(opts.supabase, updates, { nowIso: opts.nowIso }).catch(
          () => undefined
        );
      }
    })
    .catch(() => undefined);

  return result;
}

export async function safeMergeUpsertReels(
  supabase: SupabaseClient,
  incomingRows: Array<Partial<GlobalReelRow> & { shortcode: string }>,
  opts?: {
    priorityNicheKey?: string | null;
    nowIso?: string;
    preloadedExistingByCode?: Map<string, GlobalReelRow>;
  }
): Promise<GlobalReelRow[]> {
  if (incomingRows.length === 0) return [];
  const codes = Array.from(new Set(incomingRows.map((r) => r.shortcode.trim()).filter(Boolean)));
  let existingMap: Map<string, GlobalReelRow>;
  if (opts?.preloadedExistingByCode) {
    existingMap = opts.preloadedExistingByCode;
  } else {
    let existingRaw: unknown[] = [];
    if (codes.length > 0) {
      try {
        const table = supabase.from('global_reels');
        const sel = typeof table.select === 'function' ? table.select('*') : null;
        if (sel && typeof sel.in === 'function') {
          const res = await sel.in('shortcode', codes);
          if (Array.isArray(res?.data)) {
            existingRaw = res.data;
          }
        }
      } catch {
        existingRaw = [];
      }
    }
    existingMap = new Map<string, GlobalReelRow>(
      (existingRaw as GlobalReelRow[]).map((r) => [r.shortcode, r])
    );
  }

  const merged = incomingRows.map((inc) =>
    mergeReelRow(existingMap.get(inc.shortcode.trim()), inc, opts)
  );

  let payload = merged.map((row) =>
    sanitizeGlobalReelRowForDb(row as unknown as Record<string, unknown>)
  );

  for (let attempt = 0; attempt < 8; attempt++) {
    const { error } = await supabase
      .from('global_reels')
      .upsert(payload, { onConflict: 'shortcode' });
    if (!error) return merged;

    const errMsg = String(error.message || '');
    const lowerErr = errMsg.toLowerCase();
    // Graceful compatibility if an unmigrated live database column still has NOT NULL on views
    if (lowerErr.includes('null value in column') && lowerErr.includes('views')) {
      payload = payload.map((row) =>
        row.views === null ? { ...row, views: 0 } : row
      );
      continue;
    }

    const { stripped, removedAny } = stripUnknownColumnFromRows(
      payload,
      errMsg,
      OPTIONAL_REEL_COLUMNS
    );
    if (!removedAny) {
      throw new Error(`Supabase upsert global_reels failed: ${error.message}`);
    }
    payload = stripped;
  }

  return merged;
}

/**
 * Instant, zero-latency deterministic keyword & sub-tag builder (<1ms, 0 LLM calls).
 * Used on every VideoRadar feed / load-more / batch-more hot path so feed requests never block on Vertex AI.
 */
export function buildDeterministicNicheKeywords(
  nicheLabel: string
): { keywords: string[]; subTags: string[] } {
  const nicheKey = normalizeNicheKey(nicheLabel);
  const cleanLabel = String(nicheLabel || '').trim();
  const baseWords = cleanLabel
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const candidates = cleanLabel
    ? [
        cleanLabel,
        `${cleanLabel} tips`,
        `${cleanLabel} breakdown`,
        `${cleanLabel} mistakes`,
        `${cleanLabel} workflow`,
        ...baseWords.slice(0, 2),
      ]
    : baseWords;

  const seenLower = new Set<string>();
  const keywords: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || seenLower.has(lower)) continue;
    seenLower.add(lower);
    keywords.push(trimmed);
    if (keywords.length >= 5) break;
  }

  const subTags = unionDedupeTags(baseWords.slice(0, 4), [], nicheKey);
  return { keywords, subTags };
}

/**
 * Generates niche search keywords & sub-tags using server-side Gemini (`gemini-4-hydrogen`),
 * with a crisp deterministic fallback if `GEMINI_API_KEY` is unavailable.
 * NOTE: Never awaited on the VideoRadar feed / load-more / Discover hot path.
 */
async function generateNicheKeywordsWithGemini(
  nicheLabel: string,
  env: NodeJS.ProcessEnv = process.env,
  dnaEnvelopeBlock?: string
): Promise<{ keywords: string[]; subTags: string[] }> {
  const nicheKey = normalizeNicheKey(nicheLabel);
  const cleanLabel = nicheLabel.trim();
  const baseWords = cleanLabel
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const fallbackKeywords = Array.from(
    new Set([cleanLabel, ...baseWords.slice(0, 2)].filter(Boolean))
  ).slice(0, 3);
  const fallbackSubTags = unionDedupeTags(baseWords.slice(0, 4), [], nicheKey);

  const readiness = inspectAiProviderReadiness(env as Record<string, string | undefined>);
  if (!readiness.vertexAi.ready && !readiness.aiStudio.ready) {
    return { keywords: fallbackKeywords, subTags: fallbackSubTags };
  }

  try {
    const routed = await executeRoutedGenerateContent({
      task: 'query-extract',
      reasoningOverride: 'low',
      params: {
        contents: `Given the creator niche "${cleanLabel}", return 3 concise Instagram Reels search queries (2-3 words each) that surface high-performing viral Reels in this niche, plus 4 short lowercase snake_case sub_tags.`,
        config: {
          ...(dnaEnvelopeBlock ? { systemInstruction: dnaEnvelopeBlock } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              keywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              subTags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['keywords', 'subTags'],
          },
        },
      },
    });
    const rawText = (routed.response?.text || '').trim();
    const parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords
          .map((k) => String(k || '').trim())
          .filter((k) => k.length >= 2)
          .slice(0, 3)
      : fallbackKeywords;
    const subTags = Array.isArray(parsed.subTags)
      ? unionDedupeTags(
          parsed.subTags.map((t) => normalizeNicheKey(String(t || ''))).filter(Boolean),
          [],
          nicheKey
        )
      : fallbackSubTags;

    return {
      keywords: keywords.length > 0 ? keywords : fallbackKeywords,
      subTags: subTags.length > 0 ? subTags : fallbackSubTags,
    };
  } catch (err) {
    console.warn(
      '[ReelsNicheScout] Gemini keyword expansion fallback used:',
      err instanceof Error ? err.message : err
    );
    return { keywords: fallbackKeywords, subTags: fallbackSubTags };
  }
}

/**
 * Health check verifying all 3 backend services (including a real R2 write test to health/ping.txt)
 * without exposing any secrets.
 */
export async function checkReelsServiceHealth(
  deps?: ReelsServiceDependencies
): Promise<{
  supabaseOk: boolean;
  r2Ok: boolean;
  r2Mode: R2UploadMode;
  r2Bucket: string;
  r2Error: string | null;
  r2Configured: boolean;
  scrapeCreatorsConfigured: boolean;
  scrapeCreatorsOk: boolean;
  scrapeCreatorsPool: ScrapeCreatorsPoolSummary;
}> {
  const env = deps?.env ?? process.env;
  const r2Cfg = getR2Config(env);
  const r2Configured = r2Cfg.configured;
  const scrapeCreatorsPool = getScrapeCreatorsPoolSummary(env);
  const scrapeCreatorsConfigured = hasAnyIgProviderConfigured(env);
  const scrapeCreatorsOk =
    hasNonScIgProviderConfigured(env) ||
    (scrapeCreatorsPool.totalKeys > 0 &&
      (scrapeCreatorsPool.activeKeys > 0 || scrapeCreatorsPool.rateLimitedKeys > 0));

  let supabaseOk = false;
  try {
    const client =
      deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(env);
    if (client) {
      const { error } = await client.from('global_creators').select('handle').limit(1);
      supabaseOk = !error;
    }
  } catch {
    supabaseOk = false;
  }

  const r2Health = await testR2WriteHealth({
    client: deps?.r2Options?.client,
    fetchImpl: deps?.r2Options?.fetchImpl ?? deps?.fetchImpl,
    env,
  });

  return {
    supabaseOk,
    r2Ok: r2Health.r2Ok,
    r2Mode: r2Health.r2Mode,
    r2Bucket: r2Health.r2Bucket,
    r2Error: r2Health.r2Error,
    r2Configured,
    scrapeCreatorsConfigured,
    scrapeCreatorsOk,
    scrapeCreatorsPool,
  };
}

export interface GlobalVaultGrowthStats {
  totalCachedReels: number;
  totalTrackedCreators: number;
  thumbCachedReels: number;
  r2ThumbnailCoveragePct: number;
  newReelsLast24h: number;
  checkedAt: string;
}

/**
 * Lightweight exact-count read-only telemetry for Admin Panel (`global_reels` & `global_creators`).
 * Uses `{ head: true, count: 'exact' }` so zero row data is transferred over the wire.
 */
export async function getGlobalVaultGrowthStats(
  deps?: ReelsServiceDependencies
): Promise<GlobalVaultGrowthStats> {
  const env = deps?.env ?? process.env;
  const client =
    deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(env);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const checkedAt = new Date(nowMs).toISOString();
  if (!client) {
    throw new Error('Supabase admin client is not configured.');
  }
  const since24hIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();

  const [totalReelsRes, totalCreatorsRes, thumbReelsRes, new24hRes] = await Promise.all([
    client.from('global_reels').select('shortcode', { count: 'exact', head: true }),
    client.from('global_creators').select('handle', { count: 'exact', head: true }),
    client
      .from('global_reels')
      .select('shortcode', { count: 'exact', head: true })
      .not('thumb_r2_url', 'is', null),
    client
      .from('global_reels')
      .select('shortcode', { count: 'exact', head: true })
      .gte('created_at', since24hIso),
  ]);

  if (totalReelsRes.error) {
    throw new Error(`Failed to count global_reels: ${totalReelsRes.error.message}`);
  }
  if (totalCreatorsRes.error) {
    throw new Error(`Failed to count global_creators: ${totalCreatorsRes.error.message}`);
  }

  const totalCachedReels = Math.max(0, Number(totalReelsRes.count ?? 0) || 0);
  const totalTrackedCreators = Math.max(0, Number(totalCreatorsRes.count ?? 0) || 0);
  const thumbCachedReels = thumbReelsRes.error
    ? 0
    : Math.max(0, Number(thumbReelsRes.count ?? 0) || 0);
  const newReelsLast24h = new24hRes.error
    ? 0
    : Math.max(0, Number(new24hRes.count ?? 0) || 0);
  const r2ThumbnailCoveragePct =
    totalCachedReels > 0
      ? Math.min(100, Math.round((thumbCachedReels / totalCachedReels) * 1000) / 10)
      : 0;

  return {
    totalCachedReels,
    totalTrackedCreators,
    thumbCachedReels,
    r2ThumbnailCoveragePct,
    newReelsLast24h,
    checkedAt,
  };
}

/**
 * A) Track a competitor/creator handle with 12-hour Read-Through caching + in-flight dedupe lock.
 */
export async function syncCreatorChannel(
  params: { handle: string; force?: boolean; nicheTags?: string[] },
  deps?: ReelsServiceDependencies
): Promise<{
  creator: GlobalCreatorRow;
  reels: GlobalReelRow[];
  fromCache: boolean;
  creditsUsed: number;
}> {
  const handle = normalizeInstagramHandle(params.handle);
  if (!handle) {
    throw new Error('Please provide a valid Instagram handle (e.g. @creatorhandle).');
  }

  const lockKey = `${handle}:${params.force ? 'force' : 'normal'}`;
  const existingInFlight = inFlightSyncs.get(lockKey);
  if (existingInFlight) {
    return existingInFlight as Promise<{
      creator: GlobalCreatorRow;
      reels: GlobalReelRow[];
      fromCache: boolean;
      creditsUsed: number;
    }>;
  }

  const work = (async () => {
    const supabase = requireSupabase(deps);
    const nowMs = (deps?.nowMs ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;

    // 1. Check global_creators first (12h freshness window -> 0 API credits!)
    const { data: existingCreatorData } = await supabase
      .from('global_creators')
      .select('*')
      .eq('handle', handle)
      .maybeSingle();

    const existingCreator = existingCreatorData as GlobalCreatorRow | null;
    const lastSyncedMs = existingCreator?.last_synced_at
      ? Date.parse(existingCreator.last_synced_at)
      : Number.NaN;
    const lastPulledMs = (existingCreator as (GlobalCreatorRow & { last_reels_pulled_at?: string | null }) | null)?.last_reels_pulled_at
      ? Date.parse(
          String(
            (existingCreator as GlobalCreatorRow & { last_reels_pulled_at?: string | null })
              .last_reels_pulled_at
          )
        )
      : Number.NaN;
    const mostRecentPullMs =
      Number.isFinite(lastSyncedMs) && Number.isFinite(lastPulledMs)
        ? Math.max(lastSyncedMs, lastPulledMs)
        : Number.isFinite(lastPulledMs)
          ? lastPulledMs
          : lastSyncedMs;
    const isFresh =
      !params.force &&
      Boolean(existingCreator) &&
      Number.isFinite(mostRecentPullMs) &&
      nowMs - mostRecentPullMs < CHANNEL_SYNC_FRESHNESS_MS;

    if (isFresh && existingCreator) {
      const { data: cachedReels } = await supabase
        .from('global_reels')
        .select('*')
        .eq('creator_handle', handle)
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(100);
      return {
        creator: existingCreator,
        reels: (cachedReels || []) as GlobalReelRow[],
        fromCache: true,
        creditsUsed: 0,
      };
    }

    // 2. Call ScrapeCreators for user reels (+ profile once if new or missing avatar/followers)
    let creditsUsed = 0;
    let profileInfo: ParsedScrapeCreatorsProfile = {
      handle,
      fullName: existingCreator?.full_name || handle,
      avatarUrl: '',
      followersCount: existingCreator?.followers_count || 0,
      relatedAccounts: [],
    };

    const needsProfileFetch =
      !existingCreator ||
      !existingCreator.avatar_r2_url ||
      !existingCreator.followers_count;

    if (needsProfileFetch) {
      try {
        const profilePayload = await fetchScrapeCreatorsJson(
          `/v1/instagram/profile?handle=${encodeURIComponent(handle)}&trim=true&cache_max_age=7d`,
          deps
        );
        creditsUsed += 1;
        profileInfo = parseScrapeCreatorsProfilePayload(profilePayload, handle);
      } catch (err) {
        console.warn(
          `[ReelsSync] Profile lookup warning for @${handle}:`,
          err instanceof Error ? err.message : err
        );
      }
    }

    const reelsPayload = await fetchScrapeCreatorsJson(
      `/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true&trim=true&cache_max_age=1d`,
      deps
    );
    creditsUsed += 1;

    const fetchedReels = parseScrapeCreatorsUserReelsPayload(reelsPayload, handle);
    const initialNextMaxId = extractScrapeCreatorsNextMaxId(reelsPayload);
    creatorPaginationCursors.set(handle, {
      nextMaxId: initialNextMaxId,
      page: 1,
      exhausted: !initialNextMaxId && fetchedReels.length === 0,
    });

    if (!profileInfo.avatarUrl && fetchedReels[0]?.creatorAvatarUrl) {
      profileInfo.avatarUrl = fetchedReels[0].creatorAvatarUrl;
    }
    if ((!profileInfo.fullName || profileInfo.fullName === handle) && fetchedReels[0]?.creatorFullName) {
      profileInfo.fullName = fetchedReels[0].creatorFullName;
    }

    // 3. Mirror avatar to R2 (skip if already mirrored)
    let avatarR2Url = existingCreator?.avatar_r2_url || null;
    if (!avatarR2Url && profileInfo.avatarUrl) {
      avatarR2Url = await mirrorImg(
        profileInfo.avatarUrl,
        `avatars/${handle}.jpg`,
        deps?.r2Options
      );
    }

    // 4. Load existing stored Reels for this creator so we compute true median_views across ALL stored Reels
    const { data: existingCreatorReelsRaw } = await supabase
      .from('global_reels')
      .select('*')
      .eq('creator_handle', handle);
    const existingReels = (existingCreatorReelsRaw || []) as GlobalReelRow[];
    const existingByCode = new Map<string, GlobalReelRow>(
      existingReels.map((r) => [r.shortcode, r])
    );

    // Mirror thumbnails in parallel batches of 6 via Promise.allSettled (NEVER download MP4s during bulk sync!)
    const thumbByCode = await mirrorImagesInBatches(
      fetchedReels.map((item) => ({
        id: item.shortcode,
        sourceUrl: item.thumbSourceUrl,
        key: `thumbs/${item.shortcode}.jpg`,
        existingUrl: existingByCode.get(item.shortcode)?.thumb_r2_url ?? null,
      })),
      {
        ...deps?.r2Options,
        batchSize: 6,
        mirrorFn: mirrorImg,
      }
    );

    // Combine positive views from all stored + newly fetched reels for true median_views (exclude null/0)
    const mergedViewsByCode = new Map<string, number | null>();
    for (const r of existingReels) {
      mergedViewsByCode.set(r.shortcode, typeof r.views === 'number' && r.views > 0 ? r.views : null);
    }
    for (const r of fetchedReels) {
      const prevViews = mergedViewsByCode.get(r.shortcode) ?? null;
      if (r.views !== null && r.views > 0) {
        mergedViewsByCode.set(r.shortcode, r.views);
      } else if (prevViews === null) {
        mergedViewsByCode.set(r.shortcode, null);
      }
    }
    const medianViews = computeMedianViews(Array.from(mergedViewsByCode.values()));

    const [savedCreator] = await safeMergeUpsertCreators(
      supabase,
      [
        {
          handle,
          display_name: profileInfo.fullName || handle,
          full_name: profileInfo.fullName || handle,
          avatar_r2_url: avatarR2Url,
          followers_count: profileInfo.followersCount || existingCreator?.followers_count || 0,
          median_views: medianViews,
          last_synced_at: nowIso,
          last_reels_pulled_at: nowIso,
          niche_tags: params.nicheTags,
          updated_at: nowIso,
        },
      ],
      { nowIso }
    );

    const incomingReels: Array<Partial<GlobalReelRow> & { shortcode: string }> = [];
    const fetchedCodes = new Set<string>();

    for (const item of fetchedReels) {
      fetchedCodes.add(item.shortcode);
      const prev = existingByCode.get(item.shortcode);
      const effectiveViews =
        item.views !== null && item.views > 0
          ? item.views
          : prev?.views !== null && prev?.views !== undefined && prev.views > 0
            ? prev.views
            : null;

      incomingReels.push({
        shortcode: item.shortcode,
        permalink: buildCanonicalReelPermalink(item.shortcode),
        creator_handle: handle,
        title: item.title,
        caption: item.caption || null,
        thumb_r2_url: thumbByCode.get(item.shortcode) ?? prev?.thumb_r2_url ?? null,
        views: item.views,
        likes: item.likes,
        comments: item.comments,
        outlier_score: computeOutlierScore(effectiveViews, medianViews),
        outlier_basis: 'creator',
        source_type: prev?.source_type ?? 'channel_sync',
        posted_at: item.postedAt,
        last_stats_refresh_at: nowIso,
        niche_tags: params.nicheTags,
        ...(item.audioId ? { audio_id: item.audioId } : {}),
        updated_at: nowIso,
      });
    }

    // Recalculate outlier_score on older stored reels for this creator when median changes
    for (const prev of existingReels) {
      if (fetchedCodes.has(prev.shortcode)) continue;
      const nextOutlier = computeOutlierScore(prev.views, medianViews);
      if (nextOutlier !== prev.outlier_score) {
        incomingReels.push({
          shortcode: prev.shortcode,
          outlier_score: nextOutlier,
          outlier_basis: 'creator',
          updated_at: nowIso,
        });
      }
    }

    // Remember fresh MP4/thumbnail URLs and immediately enqueue background R2 mirroring for EVERY synced reel
    for (const item of fetchedReels) {
      rememberEphemeralMediaUrls(
        item.shortcode,
        { videoUrl: item.videoSourceUrl, thumbUrl: item.thumbSourceUrl },
        nowMs
      );
      if (item.videoSourceUrl) {
        rememberResolvedStreamUrl(
          item.shortcode,
          { url: unescapeInstagramMediaUrl(item.videoSourceUrl), isR2: false },
          nowMs
        );
      }
    }

    const mergedReels = await safeMergeUpsertReels(supabase, incomingReels, { nowIso });

    await extractAndUpsertAudioToSupabase(
      supabase,
      extractRawItemsFromScrapeCreatorsPayload(reelsPayload),
      [...(params.nicheTags || []), `@${handle}`],
      false,
      { nowIso }
    ).catch(() => undefined);

    const { data: finalReels } = await supabase
      .from('global_reels')
      .select('*')
      .eq('creator_handle', handle)
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .limit(100);

    const outputReels = (finalReels || mergedReels) as GlobalReelRow[];

    // MP4 mirroring remains strictly on-demand (Play / Deep Breakdown / Express Adapt).

    return {
      creator: savedCreator,
      reels: outputReels,
      fromCache: false,
      creditsUsed,
    };
  })();

  inFlightSyncs.set(lockKey, work);
  try {
    return await work;
  } finally {
    inFlightSyncs.delete(lockKey);
  }
}

/**
 * Unified High-View Native Discovery + Hard Ingestion View Floor Engine (Outcomes 1 & 2):
 *
 * Discovery Priority:
 * 1. Primary Source — Instagram Native Popular Search (`GET /v1/instagram/search/popular?query=...&cursor=...`):
 *    - Filters returned `posts` to Reels (`type === "reel"` or has `video_url` / `play_count`).
 *    - Saves `cursor` inside `niche_sync_log.query_cursors` for pagination on future batches.
 *    - Harvests `suggested_terms` as pre-vetted niche angles for subsequent batches (never repeating `used_queries`).
 * 2. Secondary Source — High-Reach Creator Snowballing:
 *    - Takes creators discovered from Popular Search AND `/v1/instagram/search/profiles?query=...`
 *      filtering to creators with real reach (`followers_count >= 10000` or top Reels `>= minViews`).
 *    - Syncs their Reels via `/v1/instagram/user/reels` and pulls `related_accounts` from `/v1/instagram/profile`
 *      for top-performing niche creators so future batches automatically expand into peer accounts.
 * 3. Fallback Only — `/v2/instagram/reels/search`:
 *    - Only used if Popular Search + Creator Snowballing yields fewer than 8 qualifying Reels,
 *      strictly enforcing `views >= minViews` on every result.
 *
 * Hard Ingestion View Floor & Target Fill Loop:
 * - Pre-Upload Gatekeeper: Discards any Reel with `views < minViews` BEFORE mirroring thumbnails to Cloudflare R2
 *   and BEFORE upserting into `global_reels`.
 * - Target Fill Loop: If a single Popular Search page or creator sync yields fewer than 12 Reels passing
 *   `views >= minViews`, automatically advances to the next `cursor`, `suggested_term`, or snowball creator
 *   within the same batch request (capped at max 4 API calls per batch so credits stay protected).
 */
export interface HighViewDiscoveryBatchParams {
  nicheLabel: string;
  nicheKey?: string;
  interestTags?: string[];
  perspective?: 'discover' | 'for_you';
  videoFormat?: VideoRadarFormatFilter;
  creatorDna?: CreatorDnaRadarInput | null;
  minViews?: number;
  maxApiCalls?: number;
  targetFillReels?: number;
  requireUnseenForNiche?: boolean;
  excludeAllExistingDbShortcodes?: boolean;
  updateScoutTimestamp?: boolean;
  page?: number;
  excludeShortcodes?: string[];
  canonicalExcludeSet?: Set<string>;
  entropyScopeKey?: string;
  sessionSeed?: string;
  freshPull?: boolean;
  dnaEnvelopeBlock?: string;
  targetLanguage?: string;
  userId?: string | null;
  profileId?: string | null;
}

export interface HighViewDiscoveryBatchResult {
  nicheKey: string;
  nicheLabel: string;
  keywords: string[];
  subTags: string[];
  reels: GlobalReelRow[];
  creditsUsed: number;
  apiCallsUsed: number;
  discardedLowViewCount: number;
  discardedQualityFilterCount?: number;
  filteredOffLanguageCount?: number;
  filteredMemeSpamCount?: number;
  usedPopularSearch: boolean;
  usedCreatorSnowball: boolean;
  usedFallbackSearch: boolean;
  exhausted: boolean;
  hasMore: boolean;
  rawFetchedCount: number;
  filteredOutCount: number;
  excludedSeenCount?: number;
  excludedAlreadyInDbCount?: number;
  cacheCount: number;
  liveCount: number;
  queriesTried: string[];
  remainingQueries: number;
  keysExhausted: boolean;
  keyExhausted?: boolean;
  rateLimited?: boolean;
  keyError?: string;
  activeFormatFilter: VideoRadarFormatFilter;
  timings?: VideoRadarFeedTimings;
}

// ============================================================================
// SERVER-SIDE PERSISTENT SEEN TRACKING + ROLLING QUERY/PAGE/REGION ENTROPY
// ============================================================================

const SERVER_SEEN_MEMORY_MAX_PER_USER = 1_500;
const SERVER_SEEN_MEMORY_MAX_USERS = 2_000;
const RECENT_QUERY_ENTROPY_MAX_ENTRIES = 2_000;
const IMPRESSION_MEMORY_FALLBACK_MAX_ENTRIES = 5_000;
const RECENT_QUERY_ENTROPY_TTL_MS = 30 * 60 * 1000;
const SCRAPECREATORS_ROTATION_REGIONS = ['US', 'GB', 'CA', 'AU'] as const;

const serverSeenVideoMemory = new Map<string, Map<string, number>>();
const recentQueryEntropyStore = new Map<
  string,
  { usedCombos: Set<string>; refreshCount: number; updatedAtMs: number }
>();
let userSeenVideosTableMissing = false;
let userSeenVideosMissingWarned = false;

function isMissingUserSeenVideosTableError(err: unknown): boolean {
  const msg = String(
    (err && typeof err === 'object' && 'message' in err ? (err as { message?: unknown }).message : err) || ''
  ).toLowerCase();
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('user_seen_videos') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function getOrCreateUserSeenMemory(userKey: string, nowMs: number): Map<string, number> {
  const existing = serverSeenVideoMemory.get(userKey);
  if (existing) {
    const cutoff = nowMs - VIDEO_RADAR_SEEN_TTL_MS;
    for (const [k, ts] of existing.entries()) {
      if (ts < cutoff) existing.delete(k);
    }
    return existing;
  }
  const fresh = new Map<string, number>();
  setBoundedMapEntry(
    serverSeenVideoMemory,
    userKey,
    fresh,
    SERVER_SEEN_MEMORY_MAX_USERS,
    (bucket) => bucket.size === 0
  );
  return fresh;
}

function addCanonicalIdsToMemory(
  userKey: string,
  ids: Iterable<string>,
  nowMs: number
): void {
  const bucket = getOrCreateUserSeenMemory(userKey, nowMs);
  for (const raw of ids) {
    const key = toCanonicalVideoIdKey(raw);
    if (key) bucket.set(key, nowMs);
  }
  if (bucket.size > SERVER_SEEN_MEMORY_MAX_PER_USER) {
    const sorted = Array.from(bucket.entries()).sort((a, b) => b[1] - a[1]);
    bucket.clear();
    for (const [k, ts] of sorted.slice(0, SERVER_SEEN_MEMORY_MAX_PER_USER)) {
      bucket.set(k, ts);
    }
  }
}

async function loadUserSeenVideoIdsWithImpressions(
  supabase: SupabaseClient,
  userId: string,
  clientExcludeIds?: readonly string[],
  nowMs = Date.now()
): Promise<{
  seenCanonicalSet: Set<string>;
  impressionsMap: Map<string, ReelImpressionRecord>;
}> {
  const canonicalSet = new Set<string>();
  let resolvedImpressions = new Map<string, ReelImpressionRecord>();
  const cleanUserId = String(userId || '').trim() || 'guest';

  // 1. Merge client-supplied rolling excludeIds (up to 1,000 normalized IDs / URLs)
  const normalizedClient = normalizeExcludeVideoIds(clientExcludeIds, VIDEO_RADAR_SEEN_MAX_IDS);
  for (const rawId of normalizedClient) {
    const key = toCanonicalVideoIdKey(rawId);
    if (key) canonicalSet.add(key);
  }

  // 2. Merge fast server in-memory seen history (survives instant refreshes even before DB commit)
  const memBucket = getOrCreateUserSeenMemory(cleanUserId, nowMs);
  for (const key of memBucket.keys()) {
    canonicalSet.add(key);
  }

  // 3. Merge Supabase `public.user_seen_videos` + `public.user_reel_impressions` in parallel
  if (cleanUserId && cleanUserId !== 'guest') {
    const seenTablePromise = userSeenVideosTableMissing
      ? Promise.resolve<string[]>([])
      : (async () => {
          try {
            const { data, error } = await supabase
              .from('user_seen_videos')
              .select('video_id')
              .eq('user_id', cleanUserId)
              .order('seen_at', { ascending: false })
              .limit(VIDEO_RADAR_SEEN_MAX_IDS);
            if (error) {
              if (isMissingUserSeenVideosTableError(error)) {
                userSeenVideosTableMissing = true;
                if (!userSeenVideosMissingWarned) {
                  userSeenVideosMissingWarned = true;
                  console.warn(
                    '[VideoRadarSeen] public.user_seen_videos table not found — falling back seamlessly to user_reel_impressions + server memory + client excludeIds.'
                  );
                }
              }
              return [];
            }
            return Array.isArray(data)
              ? (data as Array<{ video_id?: unknown }>)
                  .map((r) => String(r.video_id || '').trim())
                  .filter(Boolean)
              : [];
          } catch (err) {
            if (isMissingUserSeenVideosTableError(err)) {
              userSeenVideosTableMissing = true;
              if (!userSeenVideosMissingWarned) {
                userSeenVideosMissingWarned = true;
                console.warn(
                  '[VideoRadarSeen] public.user_seen_videos table not found — falling back seamlessly to user_reel_impressions + server memory + client excludeIds.'
                );
              }
            }
            return [];
          }
        })();

    const impressionsPromise = listUserReelImpressions(supabase, cleanUserId).catch(
      () => new Map<string, ReelImpressionRecord>()
    );

    const [seenRows, impressionsMap] = await Promise.all([seenTablePromise, impressionsPromise]);
    resolvedImpressions = impressionsMap;
    for (const vid of seenRows) {
      const key = toCanonicalVideoIdKey(vid);
      if (key) canonicalSet.add(key);
    }
    for (const code of impressionsMap.keys()) {
      const key = toCanonicalVideoIdKey(code);
      if (key) canonicalSet.add(key);
    }
  }

  // Sync any client-supplied exclusions into in-memory bucket too so back-to-back calls remember them
  if (normalizedClient.length > 0) {
    addCanonicalIdsToMemory(cleanUserId, normalizedClient, nowMs);
  }

  return {
    seenCanonicalSet: canonicalSet,
    impressionsMap: resolvedImpressions,
  };
}

export async function loadUserSeenVideoIds(
  supabase: SupabaseClient,
  userId: string,
  clientExcludeIds?: readonly string[],
  nowMs = Date.now()
): Promise<Set<string>> {
  const { seenCanonicalSet } = await loadUserSeenVideoIdsWithImpressions(
    supabase,
    userId,
    clientExcludeIds,
    nowMs
  );
  return seenCanonicalSet;
}

export function recordUserSeenVideoIds(
  supabase: SupabaseClient,
  userId: string,
  reels: ReadonlyArray<Pick<GlobalReelRow, 'shortcode' | 'permalink'>>,
  nowMs = Date.now(),
  skipDbWrite = false
): void {
  const cleanUserId = String(userId || '').trim() || 'guest';
  if (!Array.isArray(reels) || reels.length === 0) return;

  const nowIso = new Date(nowMs).toISOString();
  const canonicalKeys: string[] = [];
  const rawShortcodes: string[] = [];

  for (const r of reels) {
    const code = String(r.shortcode || '').trim();
    if (code) rawShortcodes.push(code);
    for (const k of extractCanonicalVideoIdKeys(r)) {
      canonicalKeys.push(k);
    }
  }

  // Always update in-memory store synchronously so immediate back-to-back refreshes have 0 duplicates
  addCanonicalIdsToMemory(cleanUserId, canonicalKeys, nowMs);

  // Also seed impressionMemoryFallback synchronously (bounded)
  for (const code of rawShortcodes) {
    const memKey = `${cleanUserId}:${code}`;
    const prev = impressionMemoryFallback.get(memKey);
    setBoundedMapEntry(
      impressionMemoryFallback,
      memKey,
      {
        user_id: cleanUserId,
        shortcode: code,
        seen_count: (prev?.seen_count ?? 0) + 1,
        last_seen_at: nowIso,
        interaction: prioritizeInteraction(prev?.interaction, 'viewed'),
      },
      IMPRESSION_MEMORY_FALLBACK_MAX_ENTRIES
    );
  }

  if (skipDbWrite || !cleanUserId || cleanUserId === 'guest' || rawShortcodes.length === 0) {
    return;
  }

  // Fire-and-forget persistent upsert to `public.user_seen_videos` (falls back gracefully if table missing)
  if (!userSeenVideosTableMissing) {
    const rows = Array.from(new Set(rawShortcodes)).map((video_id) => ({
      user_id: cleanUserId,
      video_id,
      seen_at: nowIso,
    }));
    void Promise.resolve(
      supabase.from('user_seen_videos').upsert(rows, { onConflict: 'user_id,video_id' })
    )
      .then((res) => {
        if (res?.error && isMissingUserSeenVideosTableError(res.error)) {
          userSeenVideosTableMissing = true;
          if (!userSeenVideosMissingWarned) {
            userSeenVideosMissingWarned = true;
            console.warn(
              '[VideoRadarSeen] public.user_seen_videos table not found — falling back seamlessly to user_reel_impressions + server memory + client excludeIds.'
            );
          }
        }
      })
      .catch((err) => {
        if (isMissingUserSeenVideosTableError(err)) {
          userSeenVideosTableMissing = true;
          if (!userSeenVideosMissingWarned) {
            userSeenVideosMissingWarned = true;
            console.warn(
              '[VideoRadarSeen] public.user_seen_videos table not found — falling back seamlessly to user_reel_impressions + server memory + client excludeIds.'
            );
          }
        }
      });
  }
}

function hashEntropyString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function advanceEntropyScope(
  scopeKey: string,
  nowMs: number
): { usedCombos: Set<string>; refreshCount: number } {
  const existing = recentQueryEntropyStore.get(scopeKey);
  if (existing && nowMs - existing.updatedAtMs < RECENT_QUERY_ENTROPY_TTL_MS) {
    existing.refreshCount += 1;
    existing.updatedAtMs = nowMs;
    if (existing.usedCombos.size > 240) {
      existing.usedCombos.clear();
    }
    return existing;
  }
  const fresh = {
    usedCombos: new Set<string>(),
    refreshCount: 1,
    updatedAtMs: nowMs,
  };
  setBoundedMapEntry(
    recentQueryEntropyStore,
    scopeKey,
    fresh,
    RECENT_QUERY_ENTROPY_MAX_ENTRIES,
    (entry) => nowMs - entry.updatedAtMs >= RECENT_QUERY_ENTROPY_TTL_MS
  );
  return fresh;
}

function pickFreshEntropyV2Slot(params: {
  candidateQueries: string[];
  entropyState: { usedCombos: Set<string>; refreshCount: number };
  excludeQueriesLower: Set<string>;
  slotIndex: number;
  sessionSeed: string;
  regions?: readonly string[];
}): {
  query: string;
  page: number;
  region: string;
  rotatedToFreshQuery: boolean;
  v2PageKey: string;
} | null {
  const pool = Array.from(
    new Set(params.candidateQueries.map((q) => String(q || '').trim()).filter(Boolean))
  );
  if (pool.length === 0) return null;
  const regionPool =
    params.regions && params.regions.length > 0 ? params.regions : SCRAPECREATORS_ROTATION_REGIONS;

  const baseSeed = `${params.sessionSeed}:r${params.entropyState.refreshCount}:s${params.slotIndex}`;
  const queryStartIdx =
    (hashEntropyString(baseSeed) + (params.entropyState.refreshCount - 1) * 3 + params.slotIndex) %
    pool.length;

  for (let attempt = 0; attempt < pool.length * 4; attempt += 1) {
    const qIdx = (queryStartIdx + attempt) % pool.length;
    const query = pool[qIdx];
    const qLower = query.toLowerCase();
    if (params.excludeQueriesLower.has(qLower) && attempt < pool.length) {
      continue;
    }

    // Rotate page across ScrapeCreators' valid 1..11 range so refreshes never repeat page=1 on the same queries
    const pageSeed = hashEntropyString(`${baseSeed}:${qLower}:a${attempt}`);
    const page = ((pageSeed + params.entropyState.refreshCount * 2 + params.slotIndex) % 11) + 1;
    const region =
      regionPool[(pageSeed + params.entropyState.refreshCount + attempt) % regionPool.length];
    const comboKey = `${qLower}#p${page}#r${region}`;
    if (params.entropyState.usedCombos.has(comboKey)) {
      continue;
    }

    params.entropyState.usedCombos.add(comboKey);
    return {
      query,
      page,
      region,
      rotatedToFreshQuery: true,
      v2PageKey: `v2_page:${qLower}`,
    };
  }

  // Fallback if entire combo space was explored inside TTL window
  const fallbackQuery = pool[queryStartIdx];
  const qLower = fallbackQuery.toLowerCase();
  const page = ((params.entropyState.refreshCount * 3 + params.slotIndex) % 11) + 1;
  const region =
    regionPool[(params.entropyState.refreshCount + params.slotIndex) % regionPool.length];
  return {
    query: fallbackQuery,
    page,
    region,
    rotatedToFreshQuery: true,
    v2PageKey: `v2_page:${qLower}`,
  };
}

async function getNicheSyncLogWithMemory(
  supabase: SupabaseClient,
  nicheKey: string
): Promise<NicheSyncLogRow | null> {
  const cleanKey = normalizeNicheKey(nicheKey);
  if (!cleanKey) return null;
  const mem = nicheDiscoveryStateMemory.get(cleanKey) || null;
  let dbRow: NicheSyncLogRow | null = null;
  try {
    const { data: logRaw } = await supabase
      .from('niche_sync_log')
      .select('*')
      .eq('niche_key', cleanKey)
      .maybeSingle();
    dbRow = (logRaw as NicheSyncLogRow | null) ?? null;
  } catch {
    dbRow = null;
  }
  if (!dbRow && !mem) return null;
  const merged: NicheSyncLogRow = {
    niche_key: cleanKey,
    niche_label: dbRow?.niche_label || mem?.niche_label || cleanKey,
    generated_keywords:
      (Array.isArray(dbRow?.generated_keywords) && dbRow!.generated_keywords!.length > 0
        ? dbRow!.generated_keywords
        : mem?.generated_keywords) || [],
    sub_tags:
      (Array.isArray(dbRow?.sub_tags) && dbRow!.sub_tags!.length > 0
        ? dbRow!.sub_tags
        : mem?.sub_tags) || [],
    query_cursors: {
      ...(mem?.query_cursors && typeof mem.query_cursors === 'object' ? mem.query_cursors : {}),
      ...(dbRow?.query_cursors && typeof dbRow.query_cursors === 'object'
        ? dbRow.query_cursors
        : {}),
    },
    suggested_terms: Array.from(
      new Set([
        ...(Array.isArray(mem?.suggested_terms) ? mem!.suggested_terms! : []),
        ...(Array.isArray(dbRow?.suggested_terms) ? dbRow!.suggested_terms! : []),
      ])
    ),
    used_queries: Array.from(
      new Set([
        ...(Array.isArray(mem?.used_queries) ? mem!.used_queries! : []),
        ...(Array.isArray(dbRow?.used_queries) ? dbRow!.used_queries! : []),
      ])
    ),
    snowball_handles: Array.from(
      new Set([
        ...(Array.isArray(mem?.snowball_handles) ? mem!.snowball_handles! : []),
        ...(Array.isArray(dbRow?.snowball_handles) ? dbRow!.snowball_handles! : []),
      ])
    ),
    synced_handles: Array.from(
      new Set([
        ...(Array.isArray(mem?.synced_handles) ? mem!.synced_handles! : []),
        ...(Array.isArray(dbRow?.synced_handles) ? dbRow!.synced_handles! : []),
      ])
    ),
    last_synced_at: dbRow?.last_synced_at || mem?.last_synced_at || null,
    last_scouted_at: dbRow?.last_scouted_at || mem?.last_scouted_at || null,
    reels_discovered: dbRow?.reels_discovered ?? mem?.reels_discovered ?? 0,
  };
  nicheDiscoveryStateMemory.set(cleanKey, merged);
  return merged;
}

export async function runHighViewNicheDiscoveryBatch(
  params: HighViewDiscoveryBatchParams,
  deps?: ReelsServiceDependencies
): Promise<HighViewDiscoveryBatchResult> {
  const batchStartPerf = performance.now();
  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
  const isLiveProductionRun = !deps?.skipBackgroundWorkers && !deps?.supabase;

  let scrapeMs = 0;
  let filterMs = 0;
  let classifyMs = 0;
  let dbMs = 0;
  let wavesRun = 0;
  let parallelCalls = 0;

  const rawLabel = String(params.nicheLabel || params.nicheKey || '').trim();
  const nicheKey = normalizeNicheKey(params.nicheKey || rawLabel);
  if (!nicheKey) {
    throw new Error('Provide a valid niche label to scout (e.g. "Cinematic Filmmaking").');
  }
  const nicheLabel = rawLabel || nicheKey.replace(/_/g, ' ');

  const effectiveMinViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews >= 0
      ? Math.max(0, Math.round(params.minViews))
      : DEFAULT_DISCOVERY_MIN_VIEWS;
  const maxApiCalls =
    typeof params.maxApiCalls === 'number' && params.maxApiCalls > 0
      ? Math.min(MAX_DISCOVERY_API_CALLS_PER_BATCH, Math.round(params.maxApiCalls))
      : MAX_DISCOVERY_API_CALLS_PER_BATCH;
  const targetFill =
    typeof params.targetFillReels === 'number' && params.targetFillReels > 0
      ? Math.round(params.targetFillReels)
      : DISCOVERY_TARGET_FILL_REELS;

  const initDbStart = performance.now();
  const alreadyInNicheCodes = new Set<string>();
  const existingLog = await getNicheSyncLogWithMemory(supabase, nicheKey);
  dbMs += performance.now() - initDbStart;

  // Resolve base keywords & sub-tags deterministically (<1ms, ZERO blocking Vertex AI LLM calls on feed hot path)
  let baseKeywords: string[] =
    existingLog?.generated_keywords && existingLog.generated_keywords.length > 0
      ? existingLog.generated_keywords.slice(0, 3)
      : [];
  let subTags: string[] =
    existingLog?.sub_tags && existingLog.sub_tags.length > 0 ? existingLog.sub_tags : [];

  if (baseKeywords.length === 0) {
    const generated = deps?.generateNicheKeywords
      ? await deps.generateNicheKeywords(nicheLabel)
      : buildDeterministicNicheKeywords(nicheLabel);
    baseKeywords = generated.keywords.slice(0, 3);
    subTags = generated.subTags;
  }

  const interestQueries = (params.interestTags || [])
    .map((t) => String(t || '').replace(/[-_]+/g, ' ').trim())
    .filter((t) => t.length >= 2);

  const canonicalSubTags = unionDedupeTags(
    [...subTags, ...(params.interestTags || [])],
    [],
    nicheKey
  );

  const selectedFormat = normalizeVideoRadarFormat(params.videoFormat);
  const isDiscoverBatch = params.perspective === 'discover';
  const normalizedDna = extractFullCreatorDnaSignals({
    primaryNiche: nicheLabel,
    interestTags: params.interestTags || [],
    ...(params.creatorDna || {}),
  });

  // Load discovery state (query_cursors, suggested_terms, used_queries, snowball_handles, synced_handles)
  const queryCursors: Record<string, string> = {
    ...(existingLog?.query_cursors && typeof existingLog.query_cursors === 'object'
      ? existingLog.query_cursors
      : {}),
  };
  const usedQueriesSet = new Set<string>(
    (existingLog?.used_queries || []).map((q) => String(q || '').trim().toLowerCase()).filter(Boolean)
  );
  const suggestedTermsList: string[] = Array.from(
    new Set(
      (existingLog?.suggested_terms || [])
        .map((t) => String(t || '').trim())
        .filter((t) => t.length >= 2)
    )
  );
  const snowballQueue: string[] = [];
  const snowballSeen = new Set<string>();
  const snowballUserIdByHandle = new Map<string, string>();
  const syncedHandlesSet = new Set<string>(
    (existingLog?.synced_handles || [])
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );
  const syncedUserIdsSet = new Set<string>();

  // Queue of creators discovered from 0-view Popular Search hits (Outcome 2)
  const creatorsToSync: Array<{ userId: string; handle: string }> = [];
  const creatorsToSyncSeen = new Set<string>();

  const enqueueZeroViewCreator = (lead: { userId?: string | null; handle?: string | null }) => {
    const userId = toCleanIdString(lead.userId);
    const handle = normalizeInstagramHandle(lead.handle);
    if ((!handle || handle === 'unknown') && !userId) return;
    if (handle && syncedHandlesSet.has(handle)) return;
    if (userId && syncedUserIdsSet.has(userId)) return;
    if (handle && userId) snowballUserIdByHandle.set(handle, userId);

    const dedupeKey = `${userId || '_'}:${handle || '_'}`;
    if (creatorsToSyncSeen.has(dedupeKey)) return;
    if (handle && creatorsToSync.some((c) => c.handle === handle)) return;
    if (userId && creatorsToSync.some((c) => c.userId === userId)) return;

    creatorsToSyncSeen.add(dedupeKey);
    creatorsToSync.push({ userId, handle });
  };

  const enqueueSnowballHandle = (
    rawHandle: string | null | undefined,
    rawUserId?: string | null
  ) => {
    const h = normalizeInstagramHandle(rawHandle);
    const uid = toCleanIdString(rawUserId);
    if (h && uid) snowballUserIdByHandle.set(h, uid);
    if (!h || h === 'unknown' || syncedHandlesSet.has(h) || snowballSeen.has(h)) return;
    snowballSeen.add(h);
    snowballQueue.push(h);
  };

  for (const h of existingLog?.snowball_handles || []) {
    enqueueSnowballHandle(h);
  }

  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  const targetMarketRegions = getTargetMarketRegionsForLanguage(effectiveTargetLanguage);
  const reelFilterOpts: ReelFilterOptions = {
    requireNarrativeSubstance: selectedFormat !== 'cinematic_broll',
    allowVisualOnly: selectedFormat === 'cinematic_broll',
  };
  const useParallelWaves =
    isDiscoverBatch ||
    params.perspective === 'for_you' ||
    selectedFormat !== 'all' ||
    Boolean(params.freshPull);
  const excludeShortcodesSet = new Set(
    (params.excludeShortcodes || [])
      .map((c) => String(c || '').trim())
      .filter(Boolean)
  );
  const canonicalExcludeSet = new Set<string>();
  for (const raw of excludeShortcodesSet) {
    const key = toCanonicalVideoIdKey(raw);
    if (key) canonicalExcludeSet.add(key);
  }
  if (params.canonicalExcludeSet) {
    for (const key of params.canonicalExcludeSet) {
      if (key) canonicalExcludeSet.add(key);
    }
  }
  let apiCallsUsed = 0;
  let discardedLowViewCount = 0;
  let discardedQualityFilterCount = 0;
  let filteredOffLanguageCount = 0;
  let filteredMemeSpamCount = 0;
  let rawFetchedCount = 0;
  let filteredOutCount = 0;
  let excludedSeenCount = 0;
  let excludedAlreadyInDbCount = 0;
  let postFilteredMatchCount = 0;
  let adjacentDnaMatchCount = 0;
  let zeroViewCreatorsSynced = 0;
  let usedPopularSearch = false;
  let usedCreatorSnowball = false;
  let usedFallbackSearch = false;
  let profileSearchAttempted = false;
  const queriesTriedList: string[] = [];

  const qualifyingByCode = new Map<
    string,
    {
      parsed: ParsedScrapeCreatorsReel;
      matchedKeywords: Set<string>;
      sourceType: ReelSourceType;
      creatorMedianViews?: number;
      matchesActiveFilter: boolean;
    }
  >();

  const snowballCreatorMedians = new Map<string, number>();
  const snowballCreatorRows: Array<Partial<GlobalCreatorRow> & { handle: string }> = [];

  const addQualifyingReel = (
    item: ParsedScrapeCreatorsReel,
    keywordOrSource: string,
    sourceType: ReelSourceType,
    creatorMedianViews?: number
  ) => {
    rawFetchedCount += 1;
    // Allow missing views (null) from /v2/instagram/reels/search without triggering blocking /post waterfalls
    // when the reel has strong engagement, while still strictly rejecting explicit 0-view stubs & low-view reels.
    const hasMissingViews = item.views === null || item.views === undefined;
    const itemViews = hasMissingViews ? 0 : Number(item.views || 0);
    const allowMissingViewsPass =
      hasMissingViews && useParallelWaves && (Number(item.likes || 0) >= 100 || effectiveMinViews === 0);
    if (!allowMissingViewsPass && (itemViews <= 0 || itemViews < effectiveMinViews)) {
      discardedLowViewCount += 1;
      filteredOutCount += 1;
      return false;
    }
    const filterStart = performance.now();
    const langQuality = evaluateParsedReelQuality(item, effectiveTargetLanguage, reelFilterOpts);
    filterMs += performance.now() - filterStart;
    if (!langQuality.allowed) {
      discardedQualityFilterCount += 1;
      if (langQuality.category === 'off_language') {
        filteredOffLanguageCount += 1;
      } else if (langQuality.category === 'meme_spam') {
        filteredMemeSpamCount += 1;
      }
      filteredOutCount += 1;
      return false;
    }
    const canonicalItemKey = toCanonicalVideoIdKey(item.shortcode);
    if (
      excludeShortcodesSet.has(item.shortcode) ||
      (canonicalItemKey && canonicalExcludeSet.has(canonicalItemKey))
    ) {
      excludedSeenCount += 1;
      filteredOutCount += 1;
      return false;
    }
    if (
      (params.requireUnseenForNiche || params.excludeAllExistingDbShortcodes) &&
      (alreadyInNicheCodes.has(item.shortcode) ||
        (canonicalItemKey && alreadyInNicheCodes.has(canonicalItemKey)))
    ) {
      excludedAlreadyInDbCount += 1;
      filteredOutCount += 1;
      return false;
    }
    const existing = qualifyingByCode.get(item.shortcode);
    if (existing) {
      if (keywordOrSource) existing.matchedKeywords.add(keywordOrSource);
      return false;
    }

    const formatMatches =
      selectedFormat === 'all' ||
      reelMatchesVideoFormat(
        {
          title: item.title,
          caption: item.caption,
          trend_keywords: keywordOrSource ? [keywordOrSource] : [],
        },
        selectedFormat
      );
    let dnaAllowed = true;
    if (isDiscoverBatch) {
      const inPrimaryDna = isReelInCreatorPrimaryDna(
        {
          shortcode: item.shortcode,
          title: item.title,
          caption: item.caption,
          creator_handle: item.creatorHandle,
          views: item.views,
          trend_keywords: keywordOrSource ? [keywordOrSource] : [],
        },
        normalizedDna
      );
      if (inPrimaryDna) {
        if (adjacentDnaMatchCount < 2) {
          adjacentDnaMatchCount += 1;
        } else {
          dnaAllowed = false;
        }
      }
    }

    const matchesActiveFilter = formatMatches && dnaAllowed;
    if (matchesActiveFilter) {
      postFilteredMatchCount += 1;
    } else {
      filteredOutCount += 1;
    }

    qualifyingByCode.set(item.shortcode, {
      parsed: item,
      matchedKeywords: new Set(keywordOrSource ? [keywordOrSource] : []),
      sourceType,
      ...(creatorMedianViews && creatorMedianViews > 0 ? { creatorMedianViews } : {}),
      matchesActiveFilter,
    });
    return matchesActiveFilter;
  };

  // Helper to expand compound UI niche labels like "Marketing & Growth" into clean Instagram Popular Search terms
  const expandPopularSearchCandidates = (rawQuery: string): string[] => {
    const raw = String(rawQuery || '').trim();
    if (!raw) return [];
    const results: string[] = [];
    const pushClean = (val: string) => {
      const normalized = val
        .replace(/[^a-zA-Z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (normalized.length >= 2 && !results.some((r) => r.toLowerCase() === normalized.toLowerCase())) {
        results.push(normalized);
      }
    };

    if (/[&/|,+:;—–]/.test(raw)) {
      for (const part of raw.split(/[&/|,+:;—–]+/)) {
        pushClean(part);
      }
      pushClean(raw.replace(/[&/|,+:;—–]+/g, ' '));
    } else {
      pushClean(raw);
    }
    return results;
  };

  const queryMatrixPlan = isDiscoverBatch
    ? buildDiscoverQueryPlan({
        dna: normalizedDna,
        selectedFormat,
        usedQueries: usedQueriesSet,
        seed: `${nicheKey}:${nowMs >> 16}`,
      }).queries
    : buildForYouQueryMatrix({
        dna: normalizedDna,
        selectedFormat,
        usedQueries: usedQueriesSet,
        seed: `${nicheKey}:${nowMs >> 16}`,
      }).queries;

  // Helper to pick the next Popular Search query + cursor without repeating exhausted used_queries
  const pickNextPopularQuery = (): { query: string; cursor: string | null } | null => {
    // When a specific video format or Discover perspective is requested, lead with matrix-steered queries
    // instead of resuming an old single-niche cursor.
    if (selectedFormat === 'all' && !isDiscoverBatch) {
      for (const [qKey, cur] of Object.entries(queryCursors)) {
        if (qKey.startsWith('v2_page:')) continue;
        if (cur && typeof cur === 'string' && cur.trim()) {
          return { query: qKey, cursor: cur.trim() };
        }
      }
    }
    const rawCandidates = isDiscoverBatch
      ? [...queryMatrixPlan, ...suggestedTermsList]
      : params.perspective === 'for_you' || selectedFormat !== 'all'
        ? [
            ...queryMatrixPlan,
            ...baseKeywords,
            ...interestQueries,
            ...suggestedTermsList,
            nicheLabel,
          ]
        : [
            ...baseKeywords,
            ...queryMatrixPlan,
            ...interestQueries,
            ...suggestedTermsList,
            nicheLabel,
          ];
    for (const rawQ of rawCandidates) {
      for (const cleaned of expandPopularSearchCandidates(rawQ)) {
        const lower = cleaned.toLowerCase();
        if (!cleaned || usedQueriesSet.has(lower)) continue;
        return { query: cleaned, cursor: null };
      }
    }
    // Once all popular search terms are visited, let `/v2/instagram/reels/search` paginate across the matrix (1..11)
    return null;
  };

  const feedScrapeDeps: ReelsServiceDependencies = {
    ...deps,
    scrapeTimeoutMs:
      typeof deps?.scrapeTimeoutMs === 'number' &&
      Number.isFinite(deps.scrapeTimeoutMs) &&
      deps.scrapeTimeoutMs > 0
        ? deps.scrapeTimeoutMs
        : FEED_SCRAPECREATORS_TIMEOUT_MS,
    skipKeyCooldownOnTimeout: deps?.skipKeyCooldownOnTimeout ?? true,
    scrapeNoRetryOnTimeout: deps?.scrapeNoRetryOnTimeout ?? true,
    scrapeMaxAttempts:
      typeof deps?.scrapeMaxAttempts === 'number' && deps.scrapeMaxAttempts >= 1
        ? deps.scrapeMaxAttempts
        : 1,
  };
  const cacheMaxAgeParam = params.freshPull ? '' : '&cache_max_age=7d';
  const trendingEndpointPath = params.freshPull
    ? '/v1/instagram/reels/trending'
    : '/v1/instagram/reels/trending?cache_max_age=7d';
  const waveBudgetMs =
    typeof deps?.waveBudgetMs === 'number' &&
    Number.isFinite(deps.waveBudgetMs) &&
    deps.waveBudgetMs > 0
      ? deps.waveBudgetMs
      : FEED_WAVE_TIME_BUDGET_MS;

  const rawAudioHarvestItems: Record<string, unknown>[] = [];
  let batchKeyError:
    | AllScrapeCreatorsKeysExhaustedError
    | AllScrapeCreatorsKeysRateLimitedError
    | AllIgProvidersExhaustedError
    | ScrapeCreatorsNotConfiguredError
    | null = null;

  // Global /v1/instagram/reels/trending is intentionally disabled for Discover:
  // it has no region filter and skews heavily toward off-language / meme spam.
  const shouldAttemptTrending = false;

  const queriesTriedInThisBatch = new Set<string>();
  const lastQueryAttemptedKey = '__last_v2_query_page';
  const lastAttemptedVal = queryCursors[lastQueryAttemptedKey] || '';
  let lastSearchDuplicateRatio = 0;

  const entropyState = params.entropyScopeKey
    ? advanceEntropyScope(params.entropyScopeKey, nowMs)
    : null;
  let entropySlotCounter = 0;

  const pickNextV2Slot = (
    excludeQueriesLower: Set<string>
  ): {
    query: string;
    page: number;
    region: string;
    rotatedToFreshQuery: boolean;
    v2PageKey: string;
  } | null => {
    if (entropyState) {
      const candidateMatrix =
        queryMatrixPlan.length > 0
          ? queryMatrixPlan
          : [...suggestedTermsList, ...baseKeywords, nicheLabel];
      return pickFreshEntropyV2Slot({
        candidateQueries: candidateMatrix,
        entropyState,
        excludeQueriesLower,
        slotIndex: entropySlotCounter++,
        sessionSeed: params.sessionSeed || `${nicheKey}:${nowMs}`,
        regions: targetMarketRegions,
      });
    }

    const legacyPageMode =
      !isDiscoverBatch &&
      !params.perspective &&
      !params.creatorDna &&
      selectedFormat === 'all' &&
      baseKeywords.length > 0 &&
      typeof params.page === 'number' &&
      params.page >= 2 &&
      !params.freshPull &&
      lastSearchDuplicateRatio < 0.65;

    let picked: {
      query: string;
      page: number;
      region?: string;
      rotatedToFreshQuery: boolean;
      v2PageKey: string;
    };
    if (legacyPageMode) {
      const legacyPool = Array.from(
        new Set([...baseKeywords, ...suggestedTermsList, nicheLabel].filter(Boolean))
      );
      const legacyQuery =
        legacyPool.find((q) => !excludeQueriesLower.has(q.toLowerCase())) || legacyPool[0];
      if (!legacyQuery) return null;
      const legacyKey = `v2_page:${legacyQuery.toLowerCase()}`;
      const storedLegacyPage = Number.parseInt(String(queryCursors[legacyKey] || '0'), 10);
      const legacyNextPage = Math.min(
        11,
        Math.max(
          Number.isFinite(storedLegacyPage) && storedLegacyPage > 0 ? storedLegacyPage + 1 : 1,
          params.page || 1
        )
      );
      picked = {
        query: legacyQuery,
        page: legacyNextPage,
        rotatedToFreshQuery: false,
        v2PageKey: legacyKey,
      };
    } else {
      const candidateMatrix =
        queryMatrixPlan.length > 0
          ? queryMatrixPlan
          : [...suggestedTermsList, ...baseKeywords, nicheLabel];
      const unattemptedMatrix = candidateMatrix.filter(
        (q) => !excludeQueriesLower.has(q.toLowerCase())
      );
      if (unattemptedMatrix.length === 0 && excludeQueriesLower.size > 0) {
        return null;
      }
      const activeMatrix = unattemptedMatrix.length > 0 ? unattemptedMatrix : candidateMatrix;
      if (activeMatrix.length === 0) return null;

      picked = pickNextMatrixQueryAndPage({
        matrix: activeMatrix,
        queryCursors,
        usedQueries: usedQueriesSet,
        requestedPage: params.page,
        maxPagesPerQuery: 3,
        lastDuplicateRatio: lastSearchDuplicateRatio,
      });

      // On freshPull, never repeat the exact same (query, page) that ran on the immediately preceding request
      const attemptSig = `${picked.query.toLowerCase()}#${picked.page}`;
      if (params.freshPull && lastAttemptedVal === attemptSig && activeMatrix.length > 1) {
        const alternate = activeMatrix.find((q) => q.toLowerCase() !== picked.query.toLowerCase());
        if (alternate) {
          const altKey = `v2_page:${alternate.toLowerCase()}`;
          const altStored = Number.parseInt(String(queryCursors[altKey] || '0'), 10);
          const altNext =
            Number.isFinite(altStored) && altStored > 0 && altStored < 11 ? altStored + 1 : 1;
          picked = {
            query: alternate,
            page: altNext,
            rotatedToFreshQuery: altNext === 1,
            v2PageKey: altKey,
          };
        }
      }
    }

    if (picked.page > 11) return null;
    const regionIdx =
      (hashEntropyString(`${picked.query.toLowerCase()}:${picked.page}:${params.sessionSeed || ''}`) +
        entropySlotCounter++) %
      targetMarketRegions.length;
    return {
      ...picked,
      region: picked.region || targetMarketRegions[regionIdx],
    };
  };

  // Run one Popular Search API call (`/v1/instagram/search/popular`)
  const executePopularSearchStep = async (
    preselected?: { query: string; cursor: string | null }
  ): Promise<boolean> => {
    if (!preselected && (batchKeyError || apiCallsUsed >= maxApiCalls)) return false;
    const nextQ = preselected ?? pickNextPopularQuery();
    if (!nextQ) return false;

    const canonicalQuery = nextQ.query.trim().toLowerCase();
    const qLower = canonicalQuery;
    const runPopularRequest = async (cursor: string | null, countApiCall: boolean): Promise<boolean> => {
      const cursorParam = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
      if (countApiCall) {
        apiCallsUsed += 1;
        queriesTriedList.push(`popular:${canonicalQuery}`);
      }
      usedPopularSearch = true;

      const payload = await fetchScrapeCreatorsJson(
        `/v1/instagram/search/popular?query=${encodeURIComponent(canonicalQuery)}${cacheMaxAgeParam}${cursorParam}`,
        feedScrapeDeps
      );
      rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(payload));
      const parsedPop = parseScrapeCreatorsPopularSearchPayload(payload);

      discardedLowViewCount += parsedPop.zeroViewStubCount;

      if (
        parsedPop.cursor &&
        parsedPop.cursor !== cursor &&
        (parsedPop.reels.length > 0 || parsedPop.zeroViewCreators.length > 0)
      ) {
        queryCursors[qLower] = parsedPop.cursor;
      } else {
        delete queryCursors[qLower];
      }
      usedQueriesSet.add(qLower);

      for (const term of parsedPop.suggestedTerms) {
        const termLower = term.toLowerCase();
        if (usedQueriesSet.has(termLower)) continue;
        if (!suggestedTermsList.some((existing) => existing.toLowerCase() === termLower)) {
          suggestedTermsList.push(term);
        }
      }

      for (const zeroLead of parsedPop.zeroViewCreators) {
        enqueueZeroViewCreator(zeroLead);
      }

      for (const cand of parsedPop.creatorCandidates) {
        if (
          cand.followersCount >= MIN_HIGH_REACH_CREATOR_FOLLOWERS ||
          cand.topViews >= Math.max(effectiveMinViews, MIN_HIGH_REACH_CREATOR_FOLLOWERS)
        ) {
          enqueueSnowballHandle(cand.handle, cand.userId);
        }
      }

      for (const reelItem of parsedPop.reels) {
        addQualifyingReel(reelItem, nextQ.query, 'niche_trend');
      }
      return true;
    };

    try {
      return await runPopularRequest(nextQ.cursor, !preselected);
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        if (!batchKeyError) batchKeyError = err;
        return false;
      }
      delete queryCursors[qLower];
      const errMsg = err instanceof Error ? err.message : String(err || '');
      const lowerErr = errMsg.toLowerCase();
      const isCursorMismatch =
        Boolean(nextQ.cursor) &&
        (lowerErr.includes('cursor does not match') ||
          lowerErr.includes('invalid cursor') ||
          lowerErr.includes('expired cursor'));

      if (isCursorMismatch) {
        if (apiCallsUsed < maxApiCalls) {
          try {
            return await runPopularRequest(null, true);
          } catch (retryErr) {
            if (isScrapeCreatorsKeyOrConfigError(retryErr)) {
              if (!batchKeyError) batchKeyError = retryErr;
              return false;
            }
            delete queryCursors[qLower];
            usedQueriesSet.add(qLower);
            const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr || '');
            const isExpectedRetry404 =
              /\b404\b/.test(retryMsg) ||
              retryMsg.toLowerCase().includes('does not have a popular page');
            if (!isExpectedRetry404) {
              console.warn(
                `[ReelsPopularSearch] Popular search warning for "${canonicalQuery}":`,
                retryMsg
              );
            }
            return false;
          }
        }
        usedQueriesSet.add(qLower);
        return false;
      }

      usedQueriesSet.add(qLower);
      const isExpectedNoPopularPage404 =
        /\b404\b/.test(errMsg) || lowerErr.includes('does not have a popular page');
      if (!isExpectedNoPopularPage404) {
        console.warn(
          `[ReelsPopularSearch] Popular search warning for "${canonicalQuery}":`,
          errMsg
        );
      }
      return false;
    }
  };

  // Outcome 2: Sync a queued 0-view Popular Search creator lead via
  // `GET /v1/instagram/user/reels?user_id=${id}&require_play_counts=true`
  // (falling back to `handle=${username}&require_play_counts=true`)
  const executeZeroViewCreatorSyncStep = async (
    preselectedLead?: { userId: string; handle: string }
  ): Promise<boolean> => {
    if (
      !preselectedLead &&
      (batchKeyError ||
        apiCallsUsed >= maxApiCalls ||
        zeroViewCreatorsSynced >= MAX_ZERO_VIEW_CREATOR_SYNCS_PER_BATCH)
    ) {
      return false;
    }
    const nextLead = preselectedLead ?? creatorsToSync.shift();
    if (!nextLead) return false;

    if (nextLead.handle) syncedHandlesSet.add(nextLead.handle);
    if (nextLead.userId) syncedUserIdsSet.add(nextLead.userId);
    if (!preselectedLead) {
      zeroViewCreatorsSynced += 1;
    }

    let creatorReels: ParsedScrapeCreatorsReel[] = [];
    let primarySucceeded = false;
    let usedReservedSlot = Boolean(preselectedLead);

    if (nextLead.userId && (usedReservedSlot || apiCallsUsed < maxApiCalls)) {
      if (!usedReservedSlot) {
        apiCallsUsed += 1;
      }
      usedReservedSlot = false;
      usedCreatorSnowball = true;
      try {
        const reelsPayloadById = await fetchScrapeCreatorsJson(
          `/v1/instagram/user/reels?user_id=${encodeURIComponent(nextLead.userId)}&require_play_counts=true&trim=true${cacheMaxAgeParam}`,
          feedScrapeDeps
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(reelsPayloadById));
        creatorReels = parseScrapeCreatorsUserReelsPayload(reelsPayloadById, nextLead.handle);
        primarySucceeded = creatorReels.length > 0;
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          if (!batchKeyError) batchKeyError = err;
          return false;
        }
        console.warn(
          `[ReelsZeroViewLead] user_id=${nextLead.userId} reels sync warning, trying handle fallback:`,
          err instanceof Error ? err.message : err
        );
      }
    }

    if (!primarySucceeded && nextLead.handle && (usedReservedSlot || apiCallsUsed < maxApiCalls)) {
      if (!usedReservedSlot) {
        apiCallsUsed += 1;
      }
      usedCreatorSnowball = true;
      try {
        const reelsPayloadByHandle = await fetchScrapeCreatorsJson(
          `/v1/instagram/user/reels?handle=${encodeURIComponent(nextLead.handle)}&require_play_counts=true&trim=true${cacheMaxAgeParam}`,
          feedScrapeDeps
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(reelsPayloadByHandle));
        creatorReels = parseScrapeCreatorsUserReelsPayload(reelsPayloadByHandle, nextLead.handle);
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          if (!batchKeyError) batchKeyError = err;
          return false;
        }
        console.warn(
          `[ReelsZeroViewLead] handle=${nextLead.handle} reels sync warning:`,
          err instanceof Error ? err.message : err
        );
        return false;
      }
    }

    const resolvedHandle =
      normalizeInstagramHandle(nextLead.handle || creatorReels[0]?.creatorHandle || '') ||
      'unknown';
    if (resolvedHandle !== 'unknown') {
      syncedHandlesSet.add(resolvedHandle);
    }

    const positiveViewReels = creatorReels.filter(
      (r) => typeof r.views === 'number' && r.views > 0
    );
    const medianViews = computeMedianViews(positiveViewReels.map((r) => r.views));

    let addedFromCreator = 0;
    for (const item of creatorReels) {
      const normalizedItem: ParsedScrapeCreatorsReel =
        resolvedHandle !== 'unknown' && (!item.creatorHandle || item.creatorHandle === 'unknown')
          ? { ...item, creatorHandle: resolvedHandle }
          : item;
      if (addQualifyingReel(normalizedItem, `@${resolvedHandle}`, 'channel_sync', medianViews)) {
        addedFromCreator += 1;
      }
    }

    if (positiveViewReels.length > 0 && addedFromCreator > 0 && resolvedHandle !== 'unknown') {
      snowballCreatorMedians.set(resolvedHandle, medianViews);
      snowballCreatorRows.push({
        handle: resolvedHandle,
        display_name: creatorReels[0]?.creatorFullName || resolvedHandle,
        full_name: creatorReels[0]?.creatorFullName || resolvedHandle,
        followers_count: 0,
        median_views: medianViews,
        last_synced_at: nowIso,
        niche_tags: canonicalSubTags,
        trend_keywords: baseKeywords,
        updated_at: nowIso,
      });
    }

    return addedFromCreator > 0;
  };

  // Run one High-Reach Creator Snowballing step
  const executeCreatorSnowballStep = async (): Promise<boolean> => {
    if (batchKeyError || apiCallsUsed >= maxApiCalls) return false;

    if (snowballQueue.length === 0 && !profileSearchAttempted && apiCallsUsed < maxApiCalls) {
      profileSearchAttempted = true;
      const primaryProfileQuery = (baseKeywords[0] || nicheLabel || '').trim();
      const candidateProfileQueries: string[] = [];
      if (primaryProfileQuery) {
        candidateProfileQueries.push(primaryProfileQuery);
        const fallbackCandidates = [
          nicheLabel?.trim() || '',
          ...primaryProfileQuery
            .split(/\s+/)
            .map((w) => w.replace(/[^a-z0-9_]/gi, '').trim())
            .filter(
              (w) =>
                w.length >= 4 &&
                !/^(viral|best|hooks|reels|ideas|tips|video|videos|shorts|trends|trending)$/i.test(
                  w
                )
            ),
        ].filter(Boolean);
        const fallbackTerm = fallbackCandidates.find(
          (term) => term.toLowerCase() !== primaryProfileQuery.toLowerCase()
        );
        if (fallbackTerm) {
          candidateProfileQueries.push(fallbackTerm);
        }
      }

      for (const profileQuery of candidateProfileQueries) {
        if (batchKeyError || snowballQueue.length > 0 || apiCallsUsed >= maxApiCalls) break;
        if (
          candidateProfileQueries.indexOf(profileQuery) > 0 &&
          qualifyingByCode.size < DISCOVERY_FALLBACK_THRESHOLD &&
          apiCallsUsed >= maxApiCalls - 1
        ) {
          break;
        }
        apiCallsUsed += 1;
        try {
          const profileSearchPayload = await fetchScrapeCreatorsJson(
            `/v1/instagram/search/profiles?query=${encodeURIComponent(profileQuery)}${cacheMaxAgeParam}`,
            feedScrapeDeps
          );
          const foundHandles = parseScrapeCreatorsProfileSearchPayload(
            profileSearchPayload,
            5,
            MIN_HIGH_REACH_CREATOR_FOLLOWERS
          );
          for (const h of foundHandles) {
            enqueueSnowballHandle(h);
          }
        } catch (err) {
          if (isScrapeCreatorsKeyOrConfigError(err)) {
            if (!batchKeyError) batchKeyError = err;
            return false;
          }
          const errMsg = err instanceof Error ? err.message : String(err);
          if (!/\(404\)|no profiles found/i.test(errMsg)) {
            console.warn(
              `[ReelsSnowball] Profile search warning for "${profileQuery}":`,
              errMsg
            );
          }
        }
      }
    }

    if (batchKeyError || apiCallsUsed >= maxApiCalls) return false;
    const nextHandle = snowballQueue.shift();
    if (!nextHandle) return false;

    syncedHandlesSet.add(nextHandle);
    apiCallsUsed += 1;
    usedCreatorSnowball = true;

    try {
      const reelsPayload = await fetchScrapeCreatorsJson(
        `/v1/instagram/user/reels?handle=${encodeURIComponent(nextHandle)}&require_play_counts=true&trim=true${cacheMaxAgeParam}`,
        feedScrapeDeps
      );
      rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(reelsPayload));
      const creatorReels = parseScrapeCreatorsUserReelsPayload(reelsPayload, nextHandle);
      const medianViews = computeMedianViews(creatorReels.map((r) => r.views));
      const topCreatorViews = creatorReels.reduce((max, r) => Math.max(max, r.views || 0), 0);

      const isTopPerformingCreator =
        topCreatorViews >= Math.max(effectiveMinViews, MIN_HIGH_REACH_CREATOR_FOLLOWERS);

      let addedFromCreator = 0;
      for (const item of creatorReels) {
        if (addQualifyingReel(item, `@${nextHandle}`, 'channel_sync', medianViews)) {
          addedFromCreator += 1;
        }
      }

      if (creatorReels.length > 0 && addedFromCreator > 0) {
        snowballCreatorMedians.set(nextHandle, medianViews);
        snowballCreatorRows.push({
          handle: nextHandle,
          display_name: creatorReels[0]?.creatorFullName || nextHandle,
          full_name: creatorReels[0]?.creatorFullName || nextHandle,
          followers_count: 0,
          median_views: medianViews,
          last_synced_at: nowIso,
          niche_tags: canonicalSubTags,
          trend_keywords: baseKeywords,
          updated_at: nowIso,
        });
      }

      if (
        isTopPerformingCreator &&
        apiCallsUsed < maxApiCalls &&
        (qualifyingByCode.size >= DISCOVERY_FALLBACK_THRESHOLD || apiCallsUsed < maxApiCalls - 1)
      ) {
        apiCallsUsed += 1;
        try {
          const profilePayload = await fetchScrapeCreatorsJson(
            `/v1/instagram/profile?handle=${encodeURIComponent(nextHandle)}&trim=true${cacheMaxAgeParam}`,
            feedScrapeDeps
          );
          const parsedProfile = parseScrapeCreatorsProfilePayload(profilePayload, nextHandle);
          if (parsedProfile.followersCount > 0) {
            const creatorEntry = snowballCreatorRows.find((c) => c.handle === nextHandle);
            if (creatorEntry) {
              creatorEntry.followers_count = parsedProfile.followersCount;
              creatorEntry.full_name = parsedProfile.fullName || creatorEntry.full_name;
              creatorEntry.display_name = parsedProfile.fullName || creatorEntry.display_name;
            }
          }
          for (const relatedHandle of parsedProfile.relatedAccounts) {
            enqueueSnowballHandle(relatedHandle);
          }
        } catch (err) {
          if (isScrapeCreatorsKeyOrConfigError(err)) {
            if (!batchKeyError) batchKeyError = err;
            return addedFromCreator > 0;
          }
          console.warn(
            `[ReelsSnowball] Related accounts profile fetch warning for @${nextHandle}:`,
            err instanceof Error ? err.message : err
          );
        }
      }

      return addedFromCreator > 0 || isTopPerformingCreator;
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        if (!batchKeyError) batchKeyError = err;
        return false;
      }
      console.warn(
        `[ReelsSnowball] User reels sync warning for @${nextHandle}:`,
        err instanceof Error ? err.message : err
      );
      return false;
    }
  };

  const extractV2OpaqueCursor = (payload: unknown): string | null => {
    if (!payload || typeof payload !== 'object') return null;
    const root = payload as Record<string, unknown>;
    const data =
      root.data && typeof root.data === 'object' && !Array.isArray(root.data)
        ? (root.data as Record<string, unknown>)
        : null;
    const paging =
      (data?.paging_info && typeof data.paging_info === 'object'
        ? (data.paging_info as Record<string, unknown>)
        : null) ||
      (root.paging_info && typeof root.paging_info === 'object'
        ? (root.paging_info as Record<string, unknown>)
        : null);
    const candidate = pickFirstString(
      root.next_cursor,
      root.cursor,
      root.next_page_token,
      data?.next_cursor,
      data?.cursor,
      data?.next_page_token,
      paging?.next_cursor,
      paging?.cursor
    );
    if (!candidate) return null;
    // Pure numeric values are handled via page=1..11; preserve opaque string cursors as-is
    return /^\d+$/.test(candidate) ? null : candidate;
  };

  // Run a single `/v2/instagram/reels/search` task (used inside parallel Wave 1 / Wave 2)
  const executeV2SearchTask = async (slot: {
    query: string;
    page: number;
    region?: string;
    rotatedToFreshQuery?: boolean;
    v2PageKey: string;
  }): Promise<void> => {
    const { query: fallbackQuery, page: nextFallbackPage, region, v2PageKey } = slot;
    const qLower = fallbackQuery.toLowerCase();
    const v2CursorKey = `v2_cursor:${qLower}`;
    usedFallbackSearch = true;
    queryCursors[lastQueryAttemptedKey] = `${qLower}#${nextFallbackPage}`;
    const effectiveRegion = region || targetMarketRegions[0] || 'US';
    const regionParam = `&region=${encodeURIComponent(effectiveRegion)}`;
    const upstreamQuery = appendUpstreamNegativeExclusions(fallbackQuery, { selectedFormat });

    const storedOpaqueCursor =
      !slot.rotatedToFreshQuery &&
      typeof queryCursors[v2CursorKey] === 'string' &&
      queryCursors[v2CursorKey].trim() &&
      !/^\d+$/.test(queryCursors[v2CursorKey].trim())
        ? queryCursors[v2CursorKey].trim()
        : null;
    const paginationParam = storedOpaqueCursor
      ? `&cursor=${encodeURIComponent(storedOpaqueCursor)}`
      : `&page=${nextFallbackPage}`;

    try {
      const fallbackPayload = await fetchScrapeCreatorsJson(
        `/v2/instagram/reels/search?query=${encodeURIComponent(upstreamQuery)}&trim=true${paginationParam}${regionParam}${cacheMaxAgeParam}`,
        feedScrapeDeps
      );
      rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(fallbackPayload));
      const parsedFallback = parseScrapeCreatorsUserReelsPayload(fallbackPayload, '', {
        strictVideoOnly: true,
      });
      const returnedOpaqueCursor = extractV2OpaqueCursor(fallbackPayload);
      if (returnedOpaqueCursor) {
        queryCursors[v2CursorKey] = returnedOpaqueCursor;
      } else {
        delete queryCursors[v2CursorKey];
      }
      queryCursors[v2PageKey] = String(nextFallbackPage);
      usedQueriesSet.add(qLower);

      let matchedFromThisCall = 0;
      for (const item of parsedFallback) {
        if (addQualifyingReel(item, fallbackQuery, 'niche_trend')) {
          matchedFromThisCall += 1;
        }
      }
      if (parsedFallback.length === 0) {
        queryCursors[v2PageKey] = '11';
        delete queryCursors[v2CursorKey];
        lastSearchDuplicateRatio = 1;
      } else if (matchedFromThisCall < 4) {
        lastSearchDuplicateRatio = 0.85;
      } else {
        lastSearchDuplicateRatio = 1 - matchedFromThisCall / parsedFallback.length;
      }
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        if (!batchKeyError) batchKeyError = err;
        return;
      }
      delete queryCursors[v2CursorKey];
      console.warn(
        `[ReelsDiscoveryFallback] Fallback /v2/instagram/reels/search warning for "${fallbackQuery}":`,
        err instanceof Error ? err.message : err
      );
      usedQueriesSet.add(qLower);
      lastSearchDuplicateRatio = 1;
    }
  };

  // =========================================================================
  // PARALLEL WAVE ENGINE (For You, Discover, Format Filter, Try Fresh Pull)
  // Wave 1: up to 3 distinct region-locked /v2/instagram/reels/search queries in parallel
  // Wave 2: up to 1-2 queries ONLY if Wave 1 yields < WAVE2_MIN_CLEAN_REELS AND keys healthy AND elapsed < waveBudgetMs
  // =========================================================================
  const scrapeStartPerf = performance.now();

  if (useParallelWaves) {
    type ParallelWaveTask =
      | { kind: 'trending' }
      | { kind: 'popular'; query: string; cursor: string | null }
      | {
          kind: 'v2';
          query: string;
          page: number;
          region?: string;
          rotatedToFreshQuery?: boolean;
          v2PageKey: string;
        }
      | { kind: 'zero_view_lead'; lead: { userId: string; handle: string } };

    const runWave = async (tasks: ParallelWaveTask[]): Promise<void> => {
      if (tasks.length === 0) return;
      wavesRun += 1;
      parallelCalls += tasks.length;
      await Promise.allSettled(
        tasks.map(async (task) => {
          if (task.kind === 'trending') {
            return;
          }
          if (task.kind === 'popular') {
            await executePopularSearchStep({ query: task.query, cursor: task.cursor });
            return;
          }
          if (task.kind === 'v2') {
            await executeV2SearchTask(task);
            return;
          }
          if (task.kind === 'zero_view_lead') {
            await executeZeroViewCreatorSyncStep(task.lead);
          }
        })
      );
    };

    // Wave 1: schedule up to 3 distinct region-locked, negative-excluded /v2/instagram/reels/search calls
    const wave1Limit = Math.min(3, maxApiCalls - apiCallsUsed);
    const wave1Tasks: ParallelWaveTask[] = [];
    const scheduledLower = new Set<string>();

    // Global /trending and /search/popular have no region/exclusion controls and cause slow 0-view creator syncs;
    // always route parallel VideoRadar waves through region-locked /v2/instagram/reels/search.
    const allowPopularInWave1 = false;
    if (shouldAttemptTrending && wave1Tasks.length < wave1Limit) {
      apiCallsUsed += 1;
      queriesTriedList.push('trending');
      wave1Tasks.push({ kind: 'trending' });
    }
    if (allowPopularInWave1 && wave1Tasks.length < wave1Limit) {
      const popQ = pickNextPopularQuery();
      if (popQ) {
        const qLower = popQ.query.trim().toLowerCase();
        apiCallsUsed += 1;
        queriesTriedList.push(`popular:${qLower}`);
        scheduledLower.add(qLower);
        queriesTriedInThisBatch.add(qLower);
        usedQueriesSet.add(qLower);
        wave1Tasks.push({ kind: 'popular', query: popQ.query, cursor: popQ.cursor });
      }
    }

    while (wave1Tasks.length < wave1Limit) {
      const slot = pickNextV2Slot(scheduledLower);
      if (!slot) break;
      const qLower = slot.query.toLowerCase();
      apiCallsUsed += 1;
      scheduledLower.add(qLower);
      queriesTriedInThisBatch.add(qLower);
      queriesTriedList.push(
        `v2:${slot.query}#p${slot.page}${slot.region ? `#${slot.region}` : ''}`
      );
      wave1Tasks.push({ kind: 'v2', ...slot });
    }

    await runWave(wave1Tasks);

    // Wave 2: ONLY trigger if Wave 1 returned fewer than min(targetFill, WAVE2_MIN_CLEAN_REELS) clean reels,
    // keys are still healthy (!batchKeyError), call budget remains, AND elapsed time < waveBudgetMs (7.5s).
    const elapsedAfterWave1 = performance.now() - scrapeStartPerf;
    const wave2Threshold = Math.min(targetFill, WAVE2_MIN_CLEAN_REELS);
    if (
      !batchKeyError &&
      postFilteredMatchCount < wave2Threshold &&
      apiCallsUsed < maxApiCalls &&
      elapsedAfterWave1 < waveBudgetMs
    ) {
      const wave2Limit = Math.min(2, maxApiCalls - apiCallsUsed);
      const wave2Tasks: ParallelWaveTask[] = [];

      while (wave2Tasks.length < wave2Limit) {
        const slot = pickNextV2Slot(queriesTriedInThisBatch);
        if (!slot) break;
        const qLower = slot.query.toLowerCase();
        apiCallsUsed += 1;
        queriesTriedInThisBatch.add(qLower);
        queriesTriedList.push(
          `v2:${slot.query}#p${slot.page}${slot.region ? `#${slot.region}` : ''}`
        );
        wave2Tasks.push({ kind: 'v2', ...slot });
      }

      await runWave(wave2Tasks);
    }
  } else {
    // Legacy niche-scout snowball path (perspective=undefined & format=all & !freshPull)
    // Preserves Popular Search -> parallel 0-view lead sync -> snowball -> parallel v2 fallback.
    if (!batchKeyError && postFilteredMatchCount < targetFill && apiCallsUsed < maxApiCalls) {
      wavesRun += 1;
      parallelCalls += 1;
      await executePopularSearchStep();
    }

    while (
      !batchKeyError &&
      postFilteredMatchCount < targetFill &&
      creatorsToSync.length > 0 &&
      zeroViewCreatorsSynced < MAX_ZERO_VIEW_CREATOR_SYNCS_PER_BATCH &&
      apiCallsUsed < maxApiCalls
    ) {
      const remainingLeadSlots = Math.min(
        2,
        creatorsToSync.length,
        MAX_ZERO_VIEW_CREATOR_SYNCS_PER_BATCH - zeroViewCreatorsSynced,
        maxApiCalls - apiCallsUsed
      );
      wavesRun += 1;
      parallelCalls += remainingLeadSlots;
      if (remainingLeadSlots > 1) {
        await Promise.allSettled(
          Array.from({ length: remainingLeadSlots }, () => executeZeroViewCreatorSyncStep())
        );
      } else {
        await executeZeroViewCreatorSyncStep();
      }
    }

    while (
      !batchKeyError &&
      postFilteredMatchCount < targetFill &&
      apiCallsUsed < maxApiCalls
    ) {
      if (
        creatorsToSync.length > 0 &&
        zeroViewCreatorsSynced < MAX_ZERO_VIEW_CREATOR_SYNCS_PER_BATCH
      ) {
        wavesRun += 1;
        parallelCalls += 1;
        await executeZeroViewCreatorSyncStep();
        if (batchKeyError || postFilteredMatchCount >= targetFill || apiCallsUsed >= maxApiCalls) break;
        continue;
      }

      const shouldReserveForFallback =
        postFilteredMatchCount < DISCOVERY_FALLBACK_THRESHOLD &&
        apiCallsUsed === maxApiCalls - 1 &&
        usedPopularSearch &&
        (usedCreatorSnowball || (profileSearchAttempted && snowballQueue.length === 0));
      if (shouldReserveForFallback) {
        break;
      }

      if (snowballQueue.length > 0 || !profileSearchAttempted) {
        wavesRun += 1;
        parallelCalls += 1;
        const snowballed = await executeCreatorSnowballStep();
        if (batchKeyError || postFilteredMatchCount >= targetFill || apiCallsUsed >= maxApiCalls) break;
        if (snowballed) continue;
      }

      if (postFilteredMatchCount < DISCOVERY_FALLBACK_THRESHOLD && apiCallsUsed >= maxApiCalls - 1) {
        break;
      }

      wavesRun += 1;
      parallelCalls += 1;
      const advancedPopular = await executePopularSearchStep();
      if (batchKeyError) break;
      if (!advancedPopular && snowballQueue.length === 0 && creatorsToSync.length === 0) {
        break;
      }
    }

    // Parallel fallback v2 wave if budget still remains
    if (
      !batchKeyError &&
      postFilteredMatchCount < targetFill &&
      apiCallsUsed < maxApiCalls &&
      performance.now() - scrapeStartPerf < waveBudgetMs
    ) {
      const remainingV2Slots = Math.min(2, maxApiCalls - apiCallsUsed);
      const v2Slots: Array<{ query: string; page: number; v2PageKey: string }> = [];
      while (v2Slots.length < remainingV2Slots) {
        const slot = pickNextV2Slot(queriesTriedInThisBatch);
        if (!slot) break;
        apiCallsUsed += 1;
        queriesTriedInThisBatch.add(slot.query.toLowerCase());
        queriesTriedList.push(`v2:${slot.query}#p${slot.page}`);
        v2Slots.push(slot);
      }
      if (v2Slots.length > 0) {
        wavesRun += 1;
        parallelCalls += v2Slots.length;
        await Promise.allSettled(v2Slots.map((slot) => executeV2SearchTask(slot)));
      }
    }
  }
  scrapeMs += performance.now() - scrapeStartPerf;

  // Final hard pre-upload gatekeeper check: guarantee 0 low-view or non-target-language/meme Reels ever reach R2 or global_reels
  let qualifyingList = Array.from(qualifyingByCode.values()).filter((entry) => {
    const hasMissingViews = entry.parsed.views === null || entry.parsed.views === undefined;
    const allowMissingViewsPass =
      hasMissingViews &&
      useParallelWaves &&
      (Number(entry.parsed.likes || 0) >= 100 || effectiveMinViews === 0);
    const v = hasMissingViews ? 0 : Number(entry.parsed.views || 0);
    if (!allowMissingViewsPass && (v <= 0 || v < effectiveMinViews)) return false;
    return evaluateParsedReelQuality(entry.parsed, effectiveTargetLanguage, reelFilterOpts).allowed;
  });

  if (qualifyingList.length === 0 && batchKeyError) {
    throw batchKeyError;
  }

  // Kick off snowball creator upsert + passive audio extraction concurrently so they never block the hot path
  const snowballUpsertPromise =
    snowballCreatorRows.length > 0
      ? safeMergeUpsertCreators(supabase, snowballCreatorRows, {
          priorityNicheKey: nicheKey,
          nowIso,
        }).catch(() => undefined)
      : Promise.resolve();

  const audioHarvestPromise =
    rawAudioHarvestItems.length > 0
      ? extractAndUpsertAudioToSupabase(
          supabase,
          rawAudioHarvestItems,
          canonicalSubTags,
          false,
          { nowIso }
        ).catch(() => undefined)
      : Promise.resolve();

  let savedReels: GlobalReelRow[] = [];
  let knownCreatorTagUpsertPromise: Promise<unknown> = Promise.resolve();
  let reelsBulkUpsertPromise: Promise<unknown> = Promise.resolve();

  if (qualifyingList.length > 0) {
    const handles = Array.from(
      new Set(
        qualifyingList
          .map((d) => d.parsed.creatorHandle)
          .filter((h) => h && h !== 'unknown')
      )
    );
    const codes = qualifyingList.map((d) => d.parsed.shortcode);

    // Parallelize existing creator & existing reel lookups in ONE round-trip
    const lookupDbStart = performance.now();
    const [creatorsRes, existingReelsRes] = await Promise.all([
      handles.length > 0
        ? supabase.from('global_creators').select('*').in('handle', handles)
        : Promise.resolve({ data: [] as GlobalCreatorRow[] }),
      codes.length > 0
        ? supabase.from('global_reels').select('*').in('shortcode', codes)
        : Promise.resolve({ data: [] as GlobalReelRow[] }),
    ]);
    dbMs += performance.now() - lookupDbStart;

    const knownCreatorsMap = new Map<string, GlobalCreatorRow>();
    for (const c of ((creatorsRes as { data?: unknown[] }).data || []) as GlobalCreatorRow[]) {
      knownCreatorsMap.set(c.handle, c);
    }
    const existingByCode = new Map<string, GlobalReelRow>();
    for (const r of ((existingReelsRes as { data?: unknown[] }).data || []) as GlobalReelRow[]) {
      existingByCode.set(r.shortcode, r);
    }

    // Targeted post-wave DB deduplication (replaces full 400-row pre-scan with exact `.in('shortcode', codes)` lookup)
    if (params.excludeAllExistingDbShortcodes || params.requireUnseenForNiche) {
      const targetNicheLower = nicheKey.toLowerCase();
      qualifyingList = qualifyingList.filter((d) => {
        const existingRow = existingByCode.get(d.parsed.shortcode);
        if (!existingRow) return true;
        if (params.excludeAllExistingDbShortcodes) {
          excludedAlreadyInDbCount += 1;
          filteredOutCount += 1;
          return false;
        }
        const tags = Array.isArray(existingRow.niche_tags)
          ? existingRow.niche_tags.map((t) => String(t || '').toLowerCase())
          : [];
        if (tags.includes(targetNicheLower)) {
          excludedAlreadyInDbCount += 1;
          filteredOutCount += 1;
          return false;
        }
        return true;
      });
    }

    if (qualifyingList.length > 0 && knownCreatorsMap.size > 0) {
      knownCreatorTagUpsertPromise = safeMergeUpsertCreators(
        supabase,
        Array.from(knownCreatorsMap.values()).map((c) => ({
          handle: c.handle,
          niche_tags: canonicalSubTags,
          trend_keywords: baseKeywords,
          updated_at: nowIso,
        })),
        { priorityNicheKey: nicheKey, nowIso }
      ).catch(() => undefined);
    }

    // Populate ephemeral media cache BEFORE any R2 mirroring so `/api/reels/:shortcode/thumb`
    // and instant playback work immediately with 0ms R2 wait.
    for (const d of qualifyingList) {
      rememberEphemeralMediaUrls(
        d.parsed.shortcode,
        { videoUrl: d.parsed.videoSourceUrl, thumbUrl: d.parsed.thumbSourceUrl },
        nowMs
      );
      if (d.parsed.videoSourceUrl) {
        rememberResolvedStreamUrl(
          d.parsed.shortcode,
          { url: unescapeInstagramMediaUrl(d.parsed.videoSourceUrl), isR2: false },
          nowMs
        );
      }
    }

    // R2 thumbnail mirroring: in live production, run 100% asynchronously so the HTTP response
    // NEVER blocks waiting on CDN/R2 uploads (cards render immediately via `/api/reels/:shortcode/thumb`).
    const thumbMirrorItems = qualifyingList.map((d) => ({
      id: d.parsed.shortcode,
      sourceUrl: d.parsed.thumbSourceUrl,
      key: `thumbs/${d.parsed.shortcode}.jpg`,
      existingUrl: existingByCode.get(d.parsed.shortcode)?.thumb_r2_url ?? null,
    }));
    let thumbByCode = new Map<string, string | null>();
    if (isLiveProductionRun && !deps?.mirrorImage) {
      for (const item of thumbMirrorItems) {
        if (item.existingUrl) thumbByCode.set(item.id, item.existingUrl);
      }
      void mirrorImagesInBatches(thumbMirrorItems, {
        ...deps?.r2Options,
        batchSize: 12,
        mirrorFn: mirrorImg,
      })
        .then(async (mirroredMap) => {
          const updates = Array.from(mirroredMap.entries())
            .filter(([, url]) => Boolean(url))
            .map(([shortcode, thumb_r2_url]) => ({ shortcode, thumb_r2_url }));
          if (updates.length > 0) {
            await safeMergeUpsertReels(supabase, updates, { nowIso }).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    } else {
      thumbByCode = await mirrorThumbnailsWithFastBudget(thumbMirrorItems, {
        supabase,
        nowIso,
        deps,
        mirrorFn: mirrorImg,
      });
    }

    const nicheMedianViews = computeMedianViews(qualifyingList.map((d) => d.parsed.views));

    const classifyStart = performance.now();
    const incomingReels: Array<Partial<GlobalReelRow> & { shortcode: string }> =
      qualifyingList.map(({ parsed, matchedKeywords, sourceType, creatorMedianViews }) => {
        const knownCreator = knownCreatorsMap.get(parsed.creatorHandle);
        const resolvedCreatorMedian =
          (creatorMedianViews && creatorMedianViews > 0 ? creatorMedianViews : 0) ||
          (knownCreator && knownCreator.median_views > 0 ? knownCreator.median_views : 0) ||
          snowballCreatorMedians.get(parsed.creatorHandle) ||
          0;
        const hasCreatorMedian = resolvedCreatorMedian > 0;
        const outlierBasis: OutlierBasis = hasCreatorMedian ? 'creator' : 'niche';
        const basisMedian = hasCreatorMedian
          ? resolvedCreatorMedian
          : nicheMedianViews > 0
            ? nicheMedianViews
            : DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS;
        const outlierScore = computeOutlierScore(parsed.views, basisMedian);
        const engagementRate = computeEngagementRate(parsed.views, parsed.likes, parsed.comments);

        const formatCls = classifyReelVideoFormat({
          title: parsed.title,
          caption: parsed.caption,
          trend_keywords: Array.from(matchedKeywords),
          search_tags: existingByCode.get(parsed.shortcode)?.search_tags,
        });
        const cachedSearchTags = attachCachedFormatsToSearchTags(
          existingByCode.get(parsed.shortcode)?.search_tags,
          formatCls
        );

        return {
          shortcode: parsed.shortcode,
          permalink: buildCanonicalReelPermalink(parsed.shortcode),
          creator_handle: parsed.creatorHandle,
          title: parsed.title,
          caption: parsed.caption || null,
          thumb_r2_url: thumbByCode.get(parsed.shortcode) ?? null,
          views: parsed.views,
          likes: parsed.likes,
          comments: parsed.comments,
          engagement_rate: engagementRate ?? 0,
          outlier_score: outlierScore,
          outlier_basis: outlierBasis,
          source_type: hasCreatorMedian ? 'channel_sync' : sourceType,
          posted_at: parsed.postedAt,
          last_stats_refresh_at: nowIso,
          niche_tags: isDiscoverBatch ? ['discover_cross_niche'] : canonicalSubTags,
          trend_keywords: Array.from(matchedKeywords),
          search_tags: cachedSearchTags,
          video_format: formatCls.primaryFormat,
          ...(formatCls.secondaryFormat ? { video_format_secondary: formatCls.secondaryFormat } : {}),
          ...(parsed.audioId ? { audio_id: parsed.audioId } : {}),
          updated_at: nowIso,
        };
      });
    classifyMs += performance.now() - classifyStart;

    if (qualifyingList.length > 0) {
      if (isLiveProductionRun) {
        // Return merged reel cards immediately; persist via ONE single bulk `.upsert(rows)` asynchronously
        savedReels = incomingReels.map((inc) => {
          const mergedRow = mergeReelRow(existingByCode.get(inc.shortcode.trim()), inc, {
            priorityNicheKey: nicheKey,
            nowIso,
          });
          return {
            ...mergedRow,
            ...(inc.video_format ? { video_format: inc.video_format } : {}),
            ...(inc.video_format_secondary
              ? { video_format_secondary: inc.video_format_secondary }
              : {}),
            ...(!mergedRow.thumb_r2_url
              ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(mergedRow.shortcode)}/thumb` }
              : {}),
          };
        });
        reelsBulkUpsertPromise = safeMergeUpsertReels(supabase, incomingReels, {
          priorityNicheKey: nicheKey,
          nowIso,
          preloadedExistingByCode: existingByCode,
        }).catch((err) => {
          console.warn(
            `[VideoRadar] Async bulk global_reels upsert warning for ${nicheKey}:`,
            err instanceof Error ? err.message : err
          );
        });
      } else {
        const writeDbStart = performance.now();
        savedReels = await safeMergeUpsertReels(supabase, incomingReels, {
          priorityNicheKey: nicheKey,
          nowIso,
          preloadedExistingByCode: existingByCode,
        });
        dbMs += performance.now() - writeDbStart;
      }

      if (params.userId) {
        invalidateForYouFeedCache({
          userId: params.userId,
          ...(params.profileId ? { profileId: params.profileId } : {}),
        });
      }
      // Thumbnails mirror cleanly above; full MP4 mirroring remains strictly on-demand (Play / Breakdown / Adapt).
    }
  }

  // Carry over any remaining unsynced zero-view creator handles into snowballQueue for the next batch
  for (const remainingLead of creatorsToSync) {
    if (remainingLead.handle) {
      enqueueSnowballHandle(remainingLead.handle, remainingLead.userId);
    }
  }

  // Persist cursor pagination, harvested suggested_terms, used_queries, and snowball creator queue in niche_sync_log
  const updatedLogRow: NicheSyncLogRow = {
    niche_key: nicheKey,
    niche_label: nicheLabel,
    generated_keywords: baseKeywords,
    sub_tags: canonicalSubTags,
    query_cursors: queryCursors,
    suggested_terms: suggestedTermsList.slice(0, 24),
    used_queries: Array.from(usedQueriesSet).slice(-40),
    snowball_handles: snowballQueue.slice(0, 24),
    synced_handles: Array.from(syncedHandlesSet).slice(-40),
    last_synced_at: nowIso,
    last_scouted_at:
      params.updateScoutTimestamp !== false
        ? nowIso
        : existingLog?.last_scouted_at || nowIso,
    reels_discovered: (existingLog?.reels_discovered || 0) + savedReels.length,
  };
  nicheDiscoveryStateMemory.set(nicheKey, updatedLogRow);

  if (isLiveProductionRun) {
    // Non-blocking background persistence so the feed response returns immediately
    void Promise.allSettled([
      reelsBulkUpsertPromise,
      upsertNicheSyncLog(supabase, updatedLogRow),
      snowballUpsertPromise,
      knownCreatorTagUpsertPromise,
      audioHarvestPromise,
    ]).catch(() => undefined);
  } else {
    const tailDbStart = performance.now();
    await Promise.all([
      upsertNicheSyncLog(supabase, updatedLogRow),
      snowballUpsertPromise,
      knownCreatorTagUpsertPromise,
      Promise.race([audioHarvestPromise, new Promise((resolve) => setTimeout(resolve, 150))]),
    ]);
    dbMs += performance.now() - tailDbStart;
  }

  const hasRemainingCursors = Object.entries(queryCursors).some(
    ([key, c]) => !key.startsWith('v2_page:') && !key.startsWith('__') && Boolean(c && c.trim())
  );
  const hasRemainingSuggested = suggestedTermsList.some(
    (t) => !usedQueriesSet.has(t.toLowerCase())
  );
  const remainingQueries = queryMatrixPlan.filter((q) => {
    const lower = q.toLowerCase();
    const storedPage = Number.parseInt(String(queryCursors[`v2_page:${lower}`] || '0'), 10);
    return !usedQueriesSet.has(lower) || !Number.isFinite(storedPage) || storedPage < 11;
  }).length;
  const finalBatchKeyError = batchKeyError as
    | AllScrapeCreatorsKeysExhaustedError
    | AllScrapeCreatorsKeysRateLimitedError
    | AllIgProvidersExhaustedError
    | ScrapeCreatorsNotConfiguredError
    | null;
  const keysExhausted =
    finalBatchKeyError instanceof AllScrapeCreatorsKeysExhaustedError ||
    finalBatchKeyError instanceof AllIgProvidersExhaustedError;
  const rateLimited = finalBatchKeyError instanceof AllScrapeCreatorsKeysRateLimitedError;
  const hasMore =
    !finalBatchKeyError &&
    (remainingQueries > 0 || hasRemainingCursors || hasRemainingSuggested || snowballQueue.length > 0);
  const exhausted = !hasMore;

  const totalMs = Math.round(performance.now() - batchStartPerf);
  const roundedScrapeMs = Math.round(scrapeMs);
  const roundedFilterMs = Math.round(filterMs);
  const timings: VideoRadarFeedTimings = {
    cacheMs: 0,
    searchMs: roundedScrapeMs,
    filterMs: roundedFilterMs,
    enrichMs: 0,
    scrapeMs: roundedScrapeMs,
    classifyMs: Math.round(classifyMs),
    dbMs: Math.round(dbMs),
    totalMs,
    mode: 'live_parallel',
    wavesRun,
    parallelCalls,
  };

  return {
    nicheKey,
    nicheLabel,
    keywords: baseKeywords,
    subTags: canonicalSubTags,
    reels: savedReels,
    creditsUsed: apiCallsUsed,
    apiCallsUsed,
    discardedLowViewCount,
    discardedQualityFilterCount,
    filteredOffLanguageCount,
    filteredMemeSpamCount,
    usedPopularSearch,
    usedCreatorSnowball,
    usedFallbackSearch,
    exhausted,
    hasMore,
    rawFetchedCount,
    filteredOutCount,
    excludedSeenCount,
    excludedAlreadyInDbCount,
    cacheCount: 0,
    liveCount: savedReels.length,
    queriesTried: queriesTriedList,
    remainingQueries,
    keysExhausted,
    ...(keysExhausted ? { keyExhausted: true } : {}),
    ...(rateLimited ? { rateLimited: true } : {}),
    ...(finalBatchKeyError ? { keyError: finalBatchKeyError.message } : {}),
    activeFormatFilter: selectedFormat,
    timings,
  };
}

/**
 * Scouts high-view viral Reels across Instagram for a canonical `niche_key` using
 * Popular Search (`/v1/instagram/search/popular`) + High-Reach Creator Snowballing +
 * `/v2/instagram/reels/search` fallback, with a hard pre-upload `minViews` gatekeeper (default: 25,000).
 * - Never returns cache-only when Supabase has fewer than `DISCOVERY_FALLBACK_THRESHOLD` (8) reels:
 *   keeps matching cached reels AND automatically runs live pulls in the same request.
 */
export async function scoutNicheReels(
  params: { nicheLabel: string; force?: boolean; minViews?: number; targetLanguage?: string },
  deps?: ReelsServiceDependencies
): Promise<{
  nicheKey: string;
  nicheLabel: string;
  keywords: string[];
  subTags: string[];
  reels: GlobalReelRow[];
  fromCache: boolean;
  creditsUsed: number;
  discardedLowViewCount?: number;
  hasMore?: boolean;
  keysExhausted?: boolean;
  keyExhausted?: boolean;
  keyError?: string;
  cacheCount?: number;
  liveCount?: number;
}> {
  const nicheLabel = String(params.nicheLabel || '').trim();
  const nicheKey = normalizeNicheKey(nicheLabel);
  if (!nicheKey) {
    throw new Error('Provide a valid niche label to scout (e.g. "Cinematic Filmmaking").');
  }
  const effectiveMinViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews >= 0
      ? Math.max(0, Math.round(params.minViews))
      : DEFAULT_DISCOVERY_MIN_VIEWS;
  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);

  const lockKey = `${nicheKey}:${params.force ? 'force' : 'normal'}:${effectiveMinViews}:${effectiveTargetLanguage.toLowerCase()}`;
  const existingInFlight = inFlightScouts.get(lockKey);
  if (existingInFlight) {
    return existingInFlight as Promise<{
      nicheKey: string;
      nicheLabel: string;
      keywords: string[];
      subTags: string[];
      reels: GlobalReelRow[];
      fromCache: boolean;
      creditsUsed: number;
      discardedLowViewCount?: number;
      hasMore?: boolean;
      keysExhausted?: boolean;
      keyExhausted?: boolean;
      keyError?: string;
      cacheCount?: number;
      liveCount?: number;
    }>;
  }

  const work = (async () => {
    const supabase = requireSupabase(deps);
    const nowMs = (deps?.nowMs ?? Date.now)();

    // 1. Check niche_sync_log for 12h cache hit
    const existingLog = await getNicheSyncLogWithMemory(supabase, nicheKey);
    const lastSyncedMs = existingLog?.last_synced_at
      ? Date.parse(existingLog.last_synced_at)
      : Number.NaN;
    const isFresh =
      !params.force &&
      Boolean(existingLog) &&
      Number.isFinite(lastSyncedMs) &&
      nowMs - lastSyncedMs < NICHE_SCOUT_FRESHNESS_MS;

    let cachedReels: GlobalReelRow[] = [];
    if (isFresh && existingLog) {
      const cachedFeed = await queryReelsFeed(
        {
          nicheKey,
          tab: 'all',
          minViews: effectiveMinViews,
          targetLanguage: effectiveTargetLanguage,
          limit: 60,
        },
        deps
      );
      cachedReels = cachedFeed.reels;
      if (cachedReels.length >= DISCOVERY_FALLBACK_THRESHOLD) {
        return {
          nicheKey,
          nicheLabel: existingLog.niche_label || nicheLabel,
          keywords: existingLog.generated_keywords || [],
          subTags: unionDedupeTags(existingLog.sub_tags, [], nicheKey),
          reels: cachedReels,
          fromCache: true,
          creditsUsed: 0,
          discardedLowViewCount: 0,
          hasMore: true,
          cacheCount: cachedReels.length,
          liveCount: 0,
        };
      }
    }

    let batchRes: HighViewDiscoveryBatchResult;
    try {
      batchRes = await runHighViewNicheDiscoveryBatch(
        {
          nicheLabel,
          nicheKey,
          minViews: effectiveMinViews,
          maxApiCalls: MAX_DISCOVERY_API_CALLS_PER_BATCH,
          targetFillReels: DISCOVERY_TARGET_FILL_REELS,
          excludeShortcodes: cachedReels.map((r) => r.shortcode),
          updateScoutTimestamp: true,
          targetLanguage: effectiveTargetLanguage,
        },
        deps
      );
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err) && cachedReels.length > 0) {
        const isExhausted =
          err instanceof AllScrapeCreatorsKeysExhaustedError ||
          err instanceof AllIgProvidersExhaustedError;
        return {
          nicheKey,
          nicheLabel: existingLog?.niche_label || nicheLabel,
          keywords: existingLog?.generated_keywords || [],
          subTags: unionDedupeTags(existingLog?.sub_tags, [], nicheKey),
          reels: cachedReels,
          fromCache: true,
          creditsUsed: 0,
          discardedLowViewCount: 0,
          hasMore: false,
          keysExhausted: isExhausted,
          ...(isExhausted ? { keyExhausted: true } : {}),
          keyError: err instanceof Error ? err.message : String(err),
          cacheCount: cachedReels.length,
          liveCount: 0,
        };
      }
      throw err;
    }

    const seenCodes = new Set<string>();
    const mergedReels: GlobalReelRow[] = [];
    for (const r of [...batchRes.reels, ...cachedReels]) {
      if (seenCodes.has(r.shortcode)) continue;
      seenCodes.add(r.shortcode);
      mergedReels.push(r);
    }

    return {
      nicheKey: batchRes.nicheKey,
      nicheLabel: batchRes.nicheLabel,
      keywords: batchRes.keywords,
      subTags: batchRes.subTags,
      reels: mergedReels,
      fromCache: false,
      creditsUsed: batchRes.creditsUsed,
      discardedLowViewCount: batchRes.discardedLowViewCount,
      hasMore: batchRes.hasMore,
      keysExhausted: batchRes.keysExhausted,
      ...(batchRes.keysExhausted ? { keyExhausted: true } : {}),
      ...(batchRes.keyError ? { keyError: batchRes.keyError } : {}),
      cacheCount: cachedReels.length,
      liveCount: batchRes.reels.length,
    };
  })();

  inFlightScouts.set(lockKey, work);
  try {
    return await work;
  } finally {
    inFlightScouts.delete(lockKey);
  }
}

/**
 * Debounced, in-flight deduplicated non-blocking background pre-warmer for VideoRadar.
 * Fires whenever the remaining unseen cache buffer drops below `BACKGROUND_PREWARM_THRESHOLD` (12)
 * so the creator's next scroll is already warm in Supabase.
 */
function scheduleDebouncedBackgroundPrewarm(
  input: {
    userId?: string | null;
    tab: ReelsFeedTab;
    perspective?: 'discover' | 'for_you';
    videoFormat: VideoRadarFormatFilter;
    nicheKey: string;
    nicheLabel: string;
    creatorDna?: CreatorDnaRadarInput | null;
    interestTags?: string[];
    minViews?: number;
    excludeShortcodes?: string[];
    targetLanguage?: string;
  },
  deps?: ReelsServiceDependencies
): boolean {
  const env = deps?.env ?? process.env;
  if (!hasAnyIgProviderConfigured(env)) return false;
  if (deps?.skipBackgroundWorkers && !deps?.allowBackgroundPrewarmInTests) return false;

  const nowMs = (deps?.nowMs ?? Date.now)();
  const debounceMs =
    typeof deps?.backgroundPrewarmDebounceMs === 'number' &&
    Number.isFinite(deps.backgroundPrewarmDebounceMs) &&
    deps.backgroundPrewarmDebounceMs >= 0
      ? deps.backgroundPrewarmDebounceMs
      : BACKGROUND_PREWARM_DEBOUNCE_MS;

  const prewarmKey = `${input.userId || 'guest'}:${input.tab}:${input.perspective || 'default'}:${input.videoFormat}:${input.nicheKey || 'global'}`;
  if (inFlightBackgroundPrewarms.has(prewarmKey)) return false;
  const lastAt = recentBackgroundPrewarms.get(prewarmKey) || 0;
  if (lastAt > 0 && nowMs - lastAt < debounceMs) return false;

  recentBackgroundPrewarms.set(prewarmKey, nowMs);
  deps?.onBackgroundPrewarmScheduled?.(prewarmKey);

  const task = runHighViewNicheDiscoveryBatch(
    {
      nicheLabel: input.nicheLabel,
      nicheKey: input.nicheKey,
      perspective: input.perspective,
      videoFormat: input.videoFormat,
      creatorDna: input.creatorDna,
      interestTags: input.interestTags || [],
      minViews: input.minViews,
      maxApiCalls: 3,
      targetFillReels: DISCOVERY_TARGET_FILL_REELS,
      requireUnseenForNiche: true,
      excludeShortcodes: input.excludeShortcodes,
      updateScoutTimestamp: false,
      targetLanguage: input.targetLanguage,
    },
    { ...deps, skipBackgroundWorkers: true }
  )
    .catch((err) => {
      console.warn(
        `[VideoRadarPrewarm] Background top-up warning for ${prewarmKey}:`,
        err instanceof Error ? err.message : err
      );
    })
    .finally(() => {
      inFlightBackgroundPrewarms.delete(prewarmKey);
    });

  inFlightBackgroundPrewarms.set(prewarmKey, task);
  return true;
}

/**
 * Explicitly batches the next wave of high-view Reels (`POST /api/reels/batch-more`),
 * serving instantly from Supabase cache when >= 6 unseen matching reels are ready
 * (with debounced background pre-warming when remaining buffer < 12), or running parallel live pulls.
 */
export async function batchMoreNicheReels(
  params: {
    userId?: string | null;
    nicheLabel?: string | null;
    nicheKey?: string | null;
    perspective?: 'discover' | 'for_you';
    videoFormat?: VideoRadarFormatFilter;
    creatorDna?: CreatorDnaRadarInput | null;
    minViews?: number;
    excludeShortcodes?: string[];
    freshPull?: boolean;
    dnaEnvelopeBlock?: string | null;
    targetLanguage?: string;
  },
  deps?: ReelsServiceDependencies
): Promise<HighViewDiscoveryBatchResult> {
  const fnStartPerf = performance.now();
  const userId = String(params.userId || '').trim();
  const selectedFormat = normalizeVideoRadarFormat(params.videoFormat);
  let profile: UserRadarProfileRow | null = null;
  if (userId) {
    profile = await getUserRadarProfile(userId, deps);
  }
  const nicheLabel =
    String(params.nicheLabel || params.nicheKey || profile?.niche_label || 'viral reels').trim();
  const nicheKey = normalizeNicheKey(params.nicheKey || nicheLabel) || 'creator_content';
  const effectiveNicheKey = params.perspective === 'discover' ? 'discover_cross_niche' : nicheKey;
  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  const excludeSet = new Set(
    (params.excludeShortcodes || []).map((c) => String(c || '').trim()).filter(Boolean)
  );

  // When caller provides excludeShortcodes (UI state), check Supabase for unseen cached reels first;
  // serve instantly when >= CACHE_INSTANT_MIN_REELS (6) AND !freshPull, and prewarm in background if remaining < 12.
  let cachedUnseen: GlobalReelRow[] = [];
  let cacheMs = 0;
  let cacheClassifyMs = 0;
  let cacheDbMs = 0;
  if (Array.isArray(params.excludeShortcodes) && !params.freshPull) {
    const cacheStart = performance.now();
    const cachedRes = await queryReelsFeed(
      {
        userId,
        tab: 'all',
        perspective: params.perspective,
        videoFormat: selectedFormat,
        creatorDna: params.creatorDna,
        nicheKey: params.perspective === 'discover' ? undefined : nicheKey,
        includeAllNiches: params.perspective === 'discover',
        minViews: params.minViews,
        targetLanguage: effectiveTargetLanguage,
        limit: 60,
      },
      deps
    ).catch(() => null);
    cacheMs = Math.round(performance.now() - cacheStart);
    cacheClassifyMs = cachedRes?.timings?.classifyMs ?? 0;
    cacheDbMs = cachedRes?.timings?.dbMs ?? cacheMs;

    if (cachedRes?.reels?.length) {
      cachedUnseen = cachedRes.reels.filter((r) => !excludeSet.has(r.shortcode));
    }
    if (cachedUnseen.length >= CACHE_INSTANT_MIN_REELS) {
      const sliced = cachedUnseen.slice(0, DISCOVERY_TARGET_FILL_REELS);
      const remainingBuffer = Math.max(0, cachedUnseen.length - sliced.length);
      if (remainingBuffer < BACKGROUND_PREWARM_THRESHOLD) {
        scheduleDebouncedBackgroundPrewarm(
          {
            userId,
            tab: 'all',
            perspective: params.perspective,
            videoFormat: selectedFormat,
            nicheKey: effectiveNicheKey,
            nicheLabel,
            creatorDna: params.creatorDna,
            interestTags: profile?.interest_tags || [],
            minViews: params.minViews,
            excludeShortcodes: [...excludeSet, ...cachedUnseen.map((r) => r.shortcode)],
            targetLanguage: effectiveTargetLanguage,
          },
          deps
        );
      }
      return {
        nicheKey: effectiveNicheKey,
        nicheLabel,
        keywords: [],
        subTags: [],
        reels: sliced,
        creditsUsed: 0,
        apiCallsUsed: 0,
        discardedLowViewCount: 0,
        usedPopularSearch: false,
        usedCreatorSnowball: false,
        usedFallbackSearch: false,
        exhausted: false,
        hasMore: true,
        rawFetchedCount: sliced.length,
        filteredOutCount: 0,
        cacheCount: sliced.length,
        liveCount: 0,
        queriesTried: [],
        remainingQueries: 10,
        keysExhausted: false,
        activeFormatFilter: selectedFormat,
        timings: {
          cacheMs,
          searchMs: 0,
          filterMs: 0,
          enrichMs: 0,
          scrapeMs: 0,
          classifyMs: cacheClassifyMs,
          dbMs: cacheDbMs,
          totalMs: Math.round(performance.now() - fnStartPerf),
          mode: 'cache_instant',
          wavesRun: 0,
          parallelCalls: 0,
        },
      };
    }
  }

  const combinedExclude = Array.from(
    new Set([...excludeSet, ...cachedUnseen.map((r) => r.shortcode)])
  );

  let batchRes: HighViewDiscoveryBatchResult;
  try {
    batchRes = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel,
        nicheKey: effectiveNicheKey,
        perspective: params.perspective,
        videoFormat: selectedFormat,
        creatorDna: params.creatorDna,
        interestTags: profile?.interest_tags || [],
        minViews: params.minViews,
        maxApiCalls: MAX_DISCOVERY_API_CALLS_PER_BATCH,
        targetFillReels: Math.max(4, DISCOVERY_TARGET_FILL_REELS - cachedUnseen.length),
        requireUnseenForNiche: true,
        excludeShortcodes: combinedExclude,
        freshPull: params.freshPull,
        updateScoutTimestamp: false,
        targetLanguage: effectiveTargetLanguage,
      },
      deps
    );
  } catch (err) {
    if (isScrapeCreatorsKeyOrConfigError(err) && cachedUnseen.length > 0) {
      const isExhausted =
        err instanceof AllScrapeCreatorsKeysExhaustedError ||
        err instanceof AllIgProvidersExhaustedError;
      const isRateLimited = err instanceof AllScrapeCreatorsKeysRateLimitedError;
      return {
        nicheKey: effectiveNicheKey,
        nicheLabel,
        keywords: [],
        subTags: [],
        reels: cachedUnseen.slice(0, DISCOVERY_TARGET_FILL_REELS),
        creditsUsed: 0,
        apiCallsUsed: 0,
        discardedLowViewCount: 0,
        usedPopularSearch: false,
        usedCreatorSnowball: false,
        usedFallbackSearch: false,
        exhausted: true,
        hasMore: false,
        rawFetchedCount: cachedUnseen.length,
        filteredOutCount: 0,
        cacheCount: cachedUnseen.length,
        liveCount: 0,
        queriesTried: [],
        remainingQueries: 0,
        keysExhausted: isExhausted,
        ...(isExhausted ? { keyExhausted: true } : {}),
        ...(isRateLimited ? { rateLimited: true } : {}),
        keyError: err instanceof Error ? err.message : String(err),
        activeFormatFilter: selectedFormat,
        timings: {
          cacheMs,
          searchMs: 0,
          filterMs: 0,
          enrichMs: 0,
          scrapeMs: 0,
          classifyMs: cacheClassifyMs,
          dbMs: cacheDbMs,
          totalMs: Math.round(performance.now() - fnStartPerf),
          mode: 'cache_plus_live',
          wavesRun: 0,
          parallelCalls: 0,
        },
      };
    }
    throw err;
  }

  const seenOut = new Set<string>();
  const combinedReels: GlobalReelRow[] = [];
  for (const r of [...cachedUnseen, ...batchRes.reels]) {
    if (seenOut.has(r.shortcode) || excludeSet.has(r.shortcode)) continue;
    seenOut.add(r.shortcode);
    combinedReels.push(r);
  }
  const finalReels =
    selectedFormat !== 'all'
      ? combinedReels.filter((r) => reelMatchesVideoFormat(r, selectedFormat))
      : combinedReels;

  const mode: VideoRadarFeedTimingMode =
    cachedUnseen.length > 0 ? 'cache_plus_live' : 'live_parallel';

  return {
    ...batchRes,
    reels: finalReels,
    cacheCount: cachedUnseen.length,
    liveCount: Math.max(0, finalReels.length - cachedUnseen.length),
    timings: {
      cacheMs,
      searchMs: batchRes.timings?.searchMs ?? batchRes.timings?.scrapeMs ?? 0,
      filterMs: batchRes.timings?.filterMs ?? 0,
      enrichMs: 0,
      scrapeMs: batchRes.timings?.scrapeMs ?? 0,
      classifyMs: cacheClassifyMs + (batchRes.timings?.classifyMs ?? 0),
      dbMs: cacheDbMs + (batchRes.timings?.dbMs ?? 0),
      totalMs: Math.round(performance.now() - fnStartPerf),
      mode,
      wavesRun: batchRes.timings?.wavesRun ?? 0,
      parallelCalls: batchRes.timings?.parallelCalls ?? 0,
    },
  };
}

/**
 * Per-user Supabase `public.user_tracked_channels` & `public.user_vault_reels` helpers
 */
export async function listUserTrackedHandles(
  userId: string,
  deps?: ReelsServiceDependencies
): Promise<string[]> {
  if (!userId) return [];
  const supabase = requireSupabase(deps);
  const { data, error } = await supabase
    .from('user_tracked_channels')
    .select('creator_handle')
    .eq('user_id', userId);
  if (error) {
    console.warn('[ReelsUserTables] user_tracked_channels read skipped:', error.message);
    return [];
  }
  return Array.from(
    new Set(
      ((data || []) as Array<{ creator_handle?: string }>)
        .map((r) => normalizeInstagramHandle(r.creator_handle))
        .filter(Boolean)
    )
  );
}

export interface UserVaultRecordMeta {
  shortcode: string;
  saved_from: string;
  analysis_status?: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' | null;
  analysis_error?: string | null;
  analysis_started_at?: string | null;
  analysis_completed_at?: string | null;
  vault_category?: string | null;
  vault_tags?: string[] | null;
  dna_fingerprint?: string | null;
  dna_adapt_prep_json?: Record<string, unknown> | null;
}

export async function listUserVaultRecords(
  userId: string,
  deps?: ReelsServiceDependencies
): Promise<Map<string, UserVaultRecordMeta>> {
  const map = new Map<string, UserVaultRecordMeta>();
  if (!userId) return map;
  const supabase = requireSupabase(deps);
  let { data, error } = await supabase
    .from('user_vault_reels')
    .select(
      'shortcode, saved_from, analysis_status, analysis_error, analysis_started_at, analysis_completed_at, vault_category, vault_tags, dna_fingerprint, dna_adapt_prep_json'
    )
    .eq('user_id', userId);
  if (error) {
    // Graceful fallback if test mock or legacy schema only exposes basic columns
    const fallback = await supabase
      .from('user_vault_reels')
      .select('shortcode, saved_from')
      .eq('user_id', userId);
    data = fallback.data as typeof data;
    error = fallback.error;
  }
  if (error) {
    console.warn('[ReelsUserTables] user_vault_reels read skipped:', error.message);
    return map;
  }
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const shortcode = typeof row.shortcode === 'string' ? row.shortcode.trim() : '';
    if (!shortcode) continue;
    map.set(shortcode, {
      shortcode,
      saved_from: typeof row.saved_from === 'string' && row.saved_from ? row.saved_from : 'manual',
      analysis_status: (row.analysis_status as UserVaultRecordMeta['analysis_status']) ?? null,
      analysis_error: typeof row.analysis_error === 'string' ? row.analysis_error : null,
      analysis_started_at:
        typeof row.analysis_started_at === 'string' ? row.analysis_started_at : null,
      analysis_completed_at:
        typeof row.analysis_completed_at === 'string' ? row.analysis_completed_at : null,
      vault_category: typeof row.vault_category === 'string' ? row.vault_category : null,
      vault_tags: Array.isArray(row.vault_tags)
        ? row.vault_tags.map((t) => String(t || '').trim()).filter(Boolean)
        : null,
      dna_fingerprint: typeof row.dna_fingerprint === 'string' ? row.dna_fingerprint : null,
      dna_adapt_prep_json:
        row.dna_adapt_prep_json && typeof row.dna_adapt_prep_json === 'object'
          ? (row.dna_adapt_prep_json as Record<string, unknown>)
          : null,
    });
  }
  return map;
}

export async function listUserVaultShortcodes(
  userId: string,
  deps?: ReelsServiceDependencies
): Promise<Map<string, string>> {
  const records = await listUserVaultRecords(userId, deps);
  const map = new Map<string, string>();
  for (const [sc, rec] of records.entries()) {
    map.set(sc, rec.saved_from || 'manual');
  }
  return map;
}

export async function trackUserChannel(
  params: {
    userId: string;
    handle: string;
    force?: boolean;
    /** When false (e.g., Free tier), saves the bookmark and serves cached DB reels only with 0 ScrapeCreators calls. */
    allowLiveSync?: boolean;
  },
  deps?: ReelsServiceDependencies
): Promise<{
  creator: GlobalCreatorRow;
  reels: GlobalReelRow[];
  fromCache: boolean;
  creditsUsed: number;
  liveSyncSkipped?: boolean;
  reason?: string;
}> {
  const handle = normalizeInstagramHandle(params.handle);
  if (!handle) {
    throw new Error('Provide a valid Instagram handle.');
  }
  const supabase = requireSupabase(deps);

  // Always allow saving the tracked handle to user_tracked_channels (bookmarking a creator is free)
  if (params.userId) {
    const { error } = await supabase
      .from('user_tracked_channels')
      .upsert(
        {
          user_id: params.userId,
          creator_handle: handle,
        },
        { onConflict: 'user_id,creator_handle' }
      );
    if (error) {
      console.warn('[ReelsUserTables] user_tracked_channels upsert warning:', error.message);
    }
    invalidateForYouFeedCache({ userId: params.userId });
  }

  // Gate any live ScrapeCreators pull when allowLiveSync is explicitly false (Free tier)
  if (params.allowLiveSync === false) {
    const [{ data: existingCreatorData }, { data: cachedReels }] = await Promise.all([
      supabase.from('global_creators').select('*').eq('handle', handle).maybeSingle(),
      supabase
        .from('global_reels')
        .select('*')
        .eq('creator_handle', handle)
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(100),
    ]);
    const existingCreator = existingCreatorData as GlobalCreatorRow | null;
    const creatorRow: GlobalCreatorRow = existingCreator
      ? { ...existingCreator, is_tracked: true }
      : {
          handle,
          full_name: handle,
          avatar_r2_url: null,
          followers_count: 0,
          median_views: 0,
          last_synced_at: null,
          is_tracked: true,
        };
    return {
      creator: creatorRow,
      reels: (cachedReels || []) as GlobalReelRow[],
      fromCache: true,
      creditsUsed: 0,
      liveSyncSkipped: true,
      reason: 'free_tier_cached_only',
    };
  }

  const syncResult = await syncCreatorChannel({ handle, force: false }, deps);

  return {
    ...syncResult,
    creator: { ...syncResult.creator, is_tracked: true },
  };
}

export async function untrackUserChannel(
  params: { userId: string; handle: string },
  deps?: ReelsServiceDependencies
): Promise<{ handle: string; removed: boolean }> {
  const handle = normalizeInstagramHandle(params.handle);
  if (!handle) {
    throw new Error('Provide a valid Instagram handle.');
  }
  const supabase = requireSupabase(deps);
  const { error } = await supabase
    .from('user_tracked_channels')
    .delete()
    .eq('user_id', params.userId)
    .eq('creator_handle', handle);
  if (error) {
    throw new Error(`Failed to untrack channel: ${error.message}`);
  }
  if (params.userId) invalidateForYouFeedCache({ userId: params.userId });
  return { handle, removed: true };
}

export async function saveUserVaultReel(
  params: {
    userId: string;
    shortcode?: string;
    url?: string;
    savedFrom?: string;
  },
  deps?: ReelsServiceDependencies
): Promise<{
  reel: GlobalReelRow;
  saved: boolean;
  analysisStatus: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed';
}> {
  const resolved =
    (params.url ? await resolveInstagramShortcode(params.url, deps) : null) ||
    (params.shortcode ? await resolveInstagramShortcode(params.shortcode, deps) : null);
  if (!resolved) {
    throw new Error('Provide a valid Instagram Reel shortcode or URL.');
  }
  const supabase = requireSupabase(deps);
  const shortcode = resolved.shortcode;
  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();

  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  let reel = existingRaw as GlobalReelRow | null;

  if (!reel) {
    const ingested = await ingestReelByUrl(
      {
        url: params.url,
        shortcode,
        userId: params.userId,
        markVaultSaved: true,
        savedFrom: params.savedFrom || 'manual',
      },
      deps
    );
    reel = ingested.reel;
  } else {
    // Non-blocking save: NEVER await slow MP4 mirroring inline on Save click.
    // The background Vault Auto-Analysis worker handles R2 mirroring + dissection asynchronously.
    const [updated] = await safeMergeUpsertReels(supabase, [
      { shortcode, vault_saved: true },
    ]);
    reel = updated || reel;
  }

  let analysisStatus: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' = 'queued';
  let existingVaultMeta: UserVaultRecordMeta | null = null;

  if (params.userId) {
    try {
      const { data: existingVaultRow } = await supabase
        .from('user_vault_reels')
        .select(
          'shortcode, saved_from, analysis_status, vault_category, vault_tags, dna_fingerprint, dna_adapt_prep_json'
        )
        .eq('user_id', params.userId)
        .eq('shortcode', shortcode)
        .maybeSingle();
      if (existingVaultRow && typeof existingVaultRow === 'object') {
        const rec = existingVaultRow as Record<string, unknown>;
        if (rec.analysis_status === 'ready' && rec.dna_adapt_prep_json) {
          analysisStatus = 'ready';
          existingVaultMeta = {
            shortcode,
            saved_from: params.savedFrom || 'manual',
            analysis_status: 'ready',
            vault_category: typeof rec.vault_category === 'string' ? rec.vault_category : null,
            vault_tags: Array.isArray(rec.vault_tags)
              ? rec.vault_tags.map((t) => String(t || '').trim()).filter(Boolean)
              : null,
            dna_fingerprint: typeof rec.dna_fingerprint === 'string' ? rec.dna_fingerprint : null,
            dna_adapt_prep_json: rec.dna_adapt_prep_json as Record<string, unknown>,
          };
        }
      }
    } catch {
      // Non-fatal
    }

    const upsertPayload: Record<string, unknown> = {
      user_id: params.userId,
      shortcode,
      saved_from: params.savedFrom || 'manual',
    };
    if (analysisStatus !== 'ready') {
      upsertPayload.analysis_status = 'queued';
      upsertPayload.analysis_error = null;
      upsertPayload.analysis_started_at = nowIso;
    }

    const { error } = await supabase
      .from('user_vault_reels')
      .upsert(upsertPayload, { onConflict: 'user_id,shortcode' });
    if (error) {
      // Fallback for test mocks or minimal schema
      const { error: fallbackErr } = await supabase
        .from('user_vault_reels')
        .upsert(
          {
            user_id: params.userId,
            shortcode,
            saved_from: params.savedFrom || 'manual',
          },
          { onConflict: 'user_id,shortcode' }
        );
      if (fallbackErr) {
        console.warn('[ReelsUserTables] user_vault_reels upsert warning:', fallbackErr.message);
      }
    }
    invalidateForYouFeedCache({ userId: params.userId });
  }

  return {
    reel: {
      ...reel,
      vault_saved: true,
      saved_from: params.savedFrom || 'manual',
      analysis_status: analysisStatus,
      ...(existingVaultMeta
        ? {
            vault_category: existingVaultMeta.vault_category,
            vault_tags: existingVaultMeta.vault_tags,
            dna_fingerprint: existingVaultMeta.dna_fingerprint,
            dna_adapt_prep_json: existingVaultMeta.dna_adapt_prep_json,
          }
        : {}),
    },
    saved: true,
    analysisStatus,
  };
}

export async function removeUserVaultReel(
  params: { userId: string; shortcode: string },
  deps?: ReelsServiceDependencies
): Promise<{ shortcode: string; removed: boolean }> {
  const shortcode = extractExactInstagramShortcode(params.shortcode);
  if (!shortcode) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }
  const supabase = requireSupabase(deps);
  if (params.userId) {
    const { error } = await supabase
      .from('user_vault_reels')
      .delete()
      .eq('user_id', params.userId)
      .eq('shortcode', shortcode);
    if (error) {
      console.warn('[ReelsUserTables] user_vault_reels delete warning:', error.message);
    }
    invalidateForYouFeedCache({ userId: params.userId });
  }
  return { shortcode, removed: true };
}

/**
 * B) Ingest a single Instagram Reel URL ("Add video URL" button & @youtumaxapp DM bot):
 * - Resolves `/share/` mobile links via `resolveInstagramShortcode`
 * - Checks global_reels first (returns immediately if video_cached === true -> 0 credits)
 * - Calls ScrapeCreators `/v1/instagram/post` with `download_media=false`
 * - Mirrors BOTH thumbnail AND MP4 to Cloudflare R2 immediately
 * - Inserts into `public.user_vault_reels` when `userId` and `markVaultSaved` are provided
 */
export async function ingestReelByUrl(
  params: {
    url?: string;
    shortcode?: string;
    userId?: string | null;
    markVaultSaved?: boolean;
    savedFrom?: string;
  },
  deps?: ReelsServiceDependencies
): Promise<{
  reel: GlobalReelRow;
  fromCache: boolean;
  creditsUsed: number;
}> {
  const resolved =
    (params.url ? await resolveInstagramShortcode(params.url, deps) : null) ||
    (params.shortcode ? await resolveInstagramShortcode(params.shortcode, deps) : null);

  if (!resolved) {
    throw new Error('Could not find a valid Instagram Reel or Post shortcode in that URL.');
  }

  const { shortcode, permalink } = resolved;
  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
  const mirrorVid = deps?.mirrorVideo ?? mirrorVideoToR2;

  const recordUserVaultEntry = async () => {
    if (!params.userId || !params.markVaultSaved) return;
    try {
      await supabase.from('user_vault_reels').upsert(
        {
          user_id: params.userId,
          shortcode,
          saved_from: params.savedFrom || 'manual',
        },
        { onConflict: 'user_id,shortcode' }
      );
    } catch {
      // Non-fatal if user_vault_reels table is unavailable
    }
  };

  // 1. Read-through check: if already cached with R2 MP4, return immediately (0 API credits)
  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  const existing = existingRaw as GlobalReelRow | null;

  if (existing && existing.video_cached === true && existing.video_r2_url) {
    await recordUserVaultEntry();
    if (params.markVaultSaved && !existing.vault_saved) {
      const [updated] = await safeMergeUpsertReels(
        supabase,
        [{ shortcode, vault_saved: true, updated_at: nowIso }],
        { nowIso }
      );
      return {
        reel: { ...updated, vault_saved: true, saved_from: params.savedFrom || 'manual' },
        fromCache: true,
        creditsUsed: 0,
      };
    }
    return {
      reel: {
        ...existing,
        vault_saved: params.markVaultSaved ? true : existing.vault_saved,
        saved_from: params.savedFrom || existing.saved_from,
      },
      fromCache: true,
      creditsUsed: 0,
    };
  }

  // 2. Call ScrapeCreators single post endpoint (NEVER download_media=true!)
  const postPayload = await fetchScrapeCreatorsJson(
    `/v1/instagram/post?url=${encodeURIComponent(permalink)}&cache_max_age=7d&include_play_count=true&download_media=false`,
    deps
  );
  const parsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
  if (!parsed) {
    throw new Error('ScrapeCreators did not return metadata for this Instagram Reel.');
  }

  // 3. Mirror BOTH thumbnail and MP4 to Cloudflare R2 immediately
  const thumbPromise = existing?.thumb_r2_url
    ? Promise.resolve(existing.thumb_r2_url)
    : parsed.thumbSourceUrl
      ? mirrorImg(parsed.thumbSourceUrl, `thumbs/${shortcode}.jpg`, deps?.r2Options)
      : Promise.resolve(null);

  const videoPromise = parsed.videoSourceUrl
    ? mirrorVid(parsed.videoSourceUrl, shortcode, {
        ...deps?.r2Options,
        alreadyCached: Boolean(existing?.video_cached && existing?.video_r2_url),
      }).catch((err) => {
        if (!isR2TlsHandshakeError(err)) {
          console.warn(
            `[ReelsIngest] MP4 mirror warning for ${shortcode}:`,
            err instanceof Error ? err.message : err
          );
        }
        return existing?.video_r2_url ?? null;
      })
    : Promise.resolve(existing?.video_r2_url ?? null);

  const [thumbR2Url, videoR2Url] = await Promise.all([thumbPromise, videoPromise]);

  const creatorHandle = parsed.creatorHandle || existing?.creator_handle || 'unknown';
  let creatorMedianViews = 0;

  if (creatorHandle && creatorHandle !== 'unknown') {
    const { data: creatorRaw } = await supabase
      .from('global_creators')
      .select('*')
      .eq('handle', creatorHandle)
      .maybeSingle();
    const creatorRow = creatorRaw as GlobalCreatorRow | null;
    creatorMedianViews = creatorRow?.median_views || 0;

    if (!creatorRow || parsed.creatorUserId) {
      const avatarR2 = creatorRow?.avatar_r2_url
        ? creatorRow.avatar_r2_url
        : parsed.creatorAvatarUrl
          ? await mirrorImg(parsed.creatorAvatarUrl, `avatars/${creatorHandle}.jpg`, deps?.r2Options)
          : null;
      await safeMergeUpsertCreators(
        supabase,
        [
          {
            handle: creatorHandle,
            full_name: parsed.creatorFullName || creatorRow?.full_name || creatorHandle,
            avatar_r2_url: avatarR2,
            followers_count: creatorRow?.followers_count || 0,
            median_views: creatorRow?.median_views || (parsed.views ?? 0),
            ...(parsed.creatorUserId ? { creator_pk: parsed.creatorUserId } : {}),
            last_synced_at: creatorRow?.last_synced_at ?? null,
            updated_at: nowIso,
          },
        ],
        { nowIso }
      );
    }
  }

  const effectiveViews =
    parsed.views !== null && parsed.views > 0
      ? parsed.views
      : existing?.views !== null && existing?.views !== undefined && existing.views > 0
        ? existing.views
        : null;
  const sourceType: ReelSourceType =
    params.savedFrom === 'instagram_dm' ? 'instagram_dm' : 'direct_url';

  const [savedRow] = await safeMergeUpsertReels(
    supabase,
    [
      {
        shortcode,
        permalink,
        creator_handle: creatorHandle,
        title: parsed.title,
        caption: parsed.caption || null,
        thumb_r2_url: thumbR2Url,
        video_r2_url: videoR2Url,
        video_cached: Boolean(videoR2Url),
        views: parsed.views,
        likes: parsed.likes,
        comments: parsed.comments,
        outlier_score: computeOutlierScore(
          effectiveViews,
          creatorMedianViews > 0 ? creatorMedianViews : DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS
        ),
        outlier_basis: creatorMedianViews > 0 ? 'creator' : 'niche',
        source_type: sourceType,
        posted_at: parsed.postedAt,
        last_stats_refresh_at: nowIso,
        ...(parsed.audioId ? { audio_id: parsed.audioId } : {}),
        ...(parsed.audioTitle ? { audio_title: parsed.audioTitle } : {}),
        ...(parsed.audioArtist ? { audio_artist: parsed.audioArtist } : {}),
        ...(typeof parsed.isOriginalAudio === 'boolean'
          ? { audio_is_original: parsed.isOriginalAudio }
          : {}),
        ...(typeof parsed.durationSec === 'number' ? { duration_sec: parsed.durationSec } : {}),
        vault_saved: params.markVaultSaved ? true : existing?.vault_saved,
        updated_at: nowIso,
      },
    ],
    { nowIso }
  );

  await extractAndUpsertAudioToSupabase(
    supabase,
    extractRawItemsFromScrapeCreatorsPayload(postPayload),
    [],
    false,
    { nowIso }
  ).catch(() => undefined);

  await recordUserVaultEntry();

  return {
    reel: {
      ...savedRow,
      vault_saved: params.markVaultSaved ? true : savedRow.vault_saved,
      saved_from: params.savedFrom || savedRow.saved_from,
    },
    fromCache: false,
    creditsUsed: 1,
  };
}

/**
 * C) On-Demand / Background MP4 Caching with in-flight deduplication and ephemeral URL reuse.
 * Throws a crisp diagnostic error if MP4 fetch or R2 upload fails so callers can surface the real cause.
 */
export async function ensureReelVideoCached(
  rawShortcode: string,
  deps?: ReelsServiceDependencies & {
    preResolvedVideoUrl?: string | null;
    preResolvedThumbUrl?: string | null;
    allowStreamProxyFallback?: boolean;
  }
): Promise<{
  videoUrl: string;
  cached: boolean;
  reel: GlobalReelRow;
  creditsUsed: number;
  fallbackStreamUrl?: string | null;
  r2Unavailable?: boolean;
  r2Diagnostic?: string | null;
}> {
  const resolved = await resolveInstagramShortcode(rawShortcode, deps);
  if (!resolved) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }
  const { shortcode } = resolved;

  const existingLock = inFlightVideoCaches.get(shortcode);
  if (existingLock) {
    return existingLock;
  }

  const allowProxyFallback = deps?.allowStreamProxyFallback === true;

  const work = (async () => {
    const supabase = requireSupabase(deps);
    const env = deps?.env ?? process.env;
    const r2Cfg = getR2Config(env);
    const nowMs = (deps?.nowMs ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
    const mirrorVid = deps?.mirrorVideo ?? mirrorVideoToR2;
    const buildFallbackUrl = () => `/api/reels/${encodeURIComponent(shortcode)}/stream?fresh=1`;

    const { data: existingRaw } = await supabase
      .from('global_reels')
      .select('*')
      .eq('shortcode', shortcode)
      .maybeSingle();
    const existing = existingRaw as GlobalReelRow | null;

    if (!existing) {
      const ingested = await ingestReelByUrl({ shortcode }, deps);
      if (!ingested.reel.video_r2_url) {
        if (allowProxyFallback) {
          const circuit = getR2TlsCircuitStatus(r2Cfg.endpoint);
          const fallbackStreamUrl = buildFallbackUrl();
          return {
            videoUrl: fallbackStreamUrl,
            fallbackStreamUrl,
            cached: false,
            r2Unavailable: true,
            r2Diagnostic:
              circuit.diagnostic ||
              (r2Cfg.configured
                ? `Cloudflare R2 MP4 mirror unavailable for bucket "${r2Cfg.bucketName}".`
                : 'Cloudflare R2 credentials are not configured.'),
            reel: ingested.reel,
            creditsUsed: ingested.creditsUsed,
          };
        }
        throw new Error('Could not cache MP4 video for this Reel into Cloudflare R2.');
      }
      return {
        videoUrl: ingested.reel.video_r2_url,
        cached: ingested.fromCache,
        reel: ingested.reel,
        creditsUsed: ingested.creditsUsed,
      };
    }

    if (existing.video_cached === true && existing.video_r2_url) {
      return {
        videoUrl: existing.video_r2_url,
        cached: true,
        reel: existing,
        creditsUsed: 0,
      };
    }

    const permalink = existing.permalink || buildCanonicalReelPermalink(shortcode);
    const ephemeral = getEphemeralMediaUrls(shortcode, nowMs);
    let candidateVideoUrl = (deps?.preResolvedVideoUrl || ephemeral.videoUrl || '').trim();
    let candidateThumbUrl = (deps?.preResolvedThumbUrl || ephemeral.thumbUrl || '').trim();
    let parsed: ParsedScrapeCreatorsReel | null = null;
    let creditsUsed = 0;

    const fetchFreshFromScrapeCreators = async () => {
      const postPayload = await fetchScrapeCreatorsJson(
        buildScrapeCreatorsPostPath(permalink, { forceFresh: true }),
        deps
      );
      creditsUsed += 1;
      const freshParsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
      if (!freshParsed || !freshParsed.videoSourceUrl) {
        throw new Error(
          `Instagram MP4 stream URL was not returned by ScrapeCreators for ${shortcode}.`
        );
      }
      rememberEphemeralMediaUrls(
        shortcode,
        { videoUrl: freshParsed.videoSourceUrl, thumbUrl: freshParsed.thumbSourceUrl },
        nowMs
      );
      parsed = freshParsed;
      candidateVideoUrl = freshParsed.videoSourceUrl;
      if (freshParsed.thumbSourceUrl) {
        candidateThumbUrl = freshParsed.thumbSourceUrl;
      }
    };

    if (!candidateVideoUrl || allowProxyFallback) {
      await fetchFreshFromScrapeCreators();
    }

    const preCircuit = getR2TlsCircuitStatus(r2Cfg.endpoint, env);
    if ((!r2Cfg.configured || (!r2Cfg.workerConfigured && preCircuit.tripped)) && allowProxyFallback) {
      const fallbackStreamUrl = buildFallbackUrl();
      return {
        videoUrl: fallbackStreamUrl,
        fallbackStreamUrl,
        cached: false,
        r2Unavailable: true,
        r2Diagnostic:
          preCircuit.diagnostic ||
          'Cloudflare R2 credentials (R2_UPLOAD_WORKER_URL / R2_UPLOAD_SECRET) are not configured.',
        reel: existing,
        creditsUsed,
      };
    }

    let videoR2Url: string | null = null;
    try {
      videoR2Url = await mirrorVid(candidateVideoUrl, shortcode, deps?.r2Options);
    } catch (firstErr) {
      const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const isCdnDownloadFailure = firstMsg.toLowerCase().includes('download instagram mp4');
      // If an ephemeral CDN URL expired, retry once with a fresh ScrapeCreators post lookup
      if (creditsUsed === 0 && isCdnDownloadFailure) {
        await fetchFreshFromScrapeCreators();
        try {
          videoR2Url = await mirrorVid(candidateVideoUrl, shortcode, deps?.r2Options);
        } catch (retryErr) {
          if (allowProxyFallback) {
            const fallbackStreamUrl = buildFallbackUrl();
            return {
              videoUrl: fallbackStreamUrl,
              fallbackStreamUrl,
              cached: false,
              r2Unavailable: true,
              r2Diagnostic: retryErr instanceof Error ? retryErr.message : String(retryErr),
              reel: existing,
              creditsUsed,
            };
          }
          throw retryErr;
        }
      } else if (allowProxyFallback) {
        const fallbackStreamUrl = buildFallbackUrl();
        return {
          videoUrl: fallbackStreamUrl,
          fallbackStreamUrl,
          cached: false,
          r2Unavailable: true,
          r2Diagnostic: firstMsg,
          reel: existing,
          creditsUsed,
        };
      } else {
        throw firstErr;
      }
    }

    const thumbR2Url = existing.thumb_r2_url
      ? existing.thumb_r2_url
      : candidateThumbUrl
        ? await mirrorImg(candidateThumbUrl, `thumbs/${shortcode}.jpg`, deps?.r2Options)
        : null;

    if (!videoR2Url) {
      const diagMsg = r2Cfg.configured
        ? `Failed to mirror MP4 to Cloudflare R2 bucket "${r2Cfg.bucketName}".`
        : 'Cloudflare R2 credentials (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY) are not configured.';
      if (allowProxyFallback) {
        const fallbackStreamUrl = buildFallbackUrl();
        return {
          videoUrl: fallbackStreamUrl,
          fallbackStreamUrl,
          cached: false,
          r2Unavailable: true,
          r2Diagnostic: diagMsg,
          reel: existing,
          creditsUsed,
        };
      }
      throw new Error(diagMsg);
    }

    const parsedRef = parsed as ParsedScrapeCreatorsReel | null;
    const healedViews =
      parsedRef?.views !== null &&
      parsedRef?.views !== undefined &&
      parsedRef.views > 0 &&
      (existing.views === null || existing.views <= 0 || parsedRef.views > existing.views)
        ? parsedRef.views
        : existing.views;
    const healedLikes =
      parsedRef && parsedRef.likes > existing.likes ? parsedRef.likes : existing.likes;
    const healedComments =
      parsedRef && parsedRef.comments > existing.comments
        ? parsedRef.comments
        : existing.comments;
    const [updatedRow] = await safeMergeUpsertReels(
      supabase,
      [
        {
          shortcode,
          permalink,
          caption: parsedRef?.caption || existing.caption || null,
          title: parsedRef?.title || existing.title,
          thumb_r2_url: thumbR2Url,
          video_r2_url: videoR2Url,
          video_cached: true,
          views: healedViews,
          likes: healedLikes,
          comments: healedComments,
          engagement_rate:
            healedViews !== null && healedViews > 0
              ? (computeEngagementRate(healedViews, healedLikes, healedComments) ?? 0)
              : existing.engagement_rate,
          posted_at: parsedRef?.postedAt ?? existing.posted_at,
          ...(parsedRef ? { last_stats_refresh_at: nowIso } : {}),
          updated_at: nowIso,
        },
      ],
      { nowIso }
    );

    return {
      videoUrl: videoR2Url,
      cached: false,
      reel: updatedRow,
      creditsUsed,
    };
  })();

  inFlightVideoCaches.set(shortcode, work);
  try {
    return await work;
  } finally {
    inFlightVideoCaches.delete(shortcode);
  }
}

/**
 * Zero-credit self-healing helper: whenever `/v1/instagram/post?include_play_count=true`
 * returns fresh positive views/likes/comments/caption during stream, thumb, repair, or AI
 * analysis, patch `global_reels` immediately without overwriting stronger existing values.
 */
async function selfHealReelFromParsedPost(
  supabase: SupabaseClient,
  existing: GlobalReelRow,
  parsed: ParsedScrapeCreatorsReel | null,
  nowIso: string
): Promise<GlobalReelRow> {
  if (!parsed) return existing;

  const hasFreshViews = parsed.views !== null && parsed.views > 0;
  const shouldUpdateViews =
    hasFreshViews && (existing.views === null || existing.views <= 0 || parsed.views! > existing.views);
  const nextViews = shouldUpdateViews ? parsed.views! : existing.views;

  const shouldUpdateLikes = parsed.likes > 0 && parsed.likes > (existing.likes || 0);
  const nextLikes = shouldUpdateLikes ? parsed.likes : existing.likes || 0;

  const shouldUpdateComments = parsed.comments > 0 && parsed.comments > (existing.comments || 0);
  const nextComments = shouldUpdateComments ? parsed.comments : existing.comments || 0;

  const nextCaption = !existing.caption && parsed.caption ? parsed.caption : existing.caption;
  const shouldUpdateCaption = Boolean(nextCaption && nextCaption !== existing.caption);

  if (!shouldUpdateViews && !shouldUpdateLikes && !shouldUpdateComments && !shouldUpdateCaption) {
    return existing;
  }

  let creatorMedian: number | null = null;
  if (existing.creator_handle && existing.creator_handle !== 'unknown' && nextViews !== null && nextViews > 0) {
    const { data: creatorRaw } = await supabase
      .from('global_creators')
      .select('median_views')
      .eq('handle', existing.creator_handle)
      .maybeSingle();
    const creatorRow = creatorRaw as { median_views?: number | null } | null;
    if (creatorRow && typeof creatorRow.median_views === 'number' && creatorRow.median_views > 0) {
      creatorMedian = creatorRow.median_views;
    }
  }

  const nextEngagementRate =
    nextViews !== null && nextViews > 0
      ? (computeEngagementRate(nextViews, nextLikes, nextComments) ?? 0)
      : existing.engagement_rate;
  const nextOutlierScore =
    nextViews !== null && nextViews > 0 && creatorMedian && creatorMedian > 0
      ? computeOutlierScore(nextViews, creatorMedian)
      : existing.outlier_score ?? null;

  try {
    const [updated] = await safeMergeUpsertReels(
      supabase,
      [
        {
          shortcode: existing.shortcode,
          permalink: existing.permalink || parsed.permalink || buildCanonicalReelPermalink(existing.shortcode),
          views: nextViews,
          likes: nextLikes,
          comments: nextComments,
          engagement_rate: nextEngagementRate,
          outlier_score: nextOutlierScore,
          ...(shouldUpdateCaption ? { caption: nextCaption } : {}),
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
      { nowIso }
    );
    return updated ?? existing;
  } catch (err) {
    console.warn(
      `[ReelsSelfHeal] Non-fatal stats patch warning for ${existing.shortcode}:`,
      err instanceof Error ? err.message : err
    );
    return existing;
  }
}

export class ReelStreamUnavailableError extends Error {
  readonly statusCode: 404 | 410 | 422 | 502 | 503;
  readonly code = 'STREAM_UNAVAILABLE' as const;
  readonly reason: ReelMediaFailureReason;
  readonly details: string;
  readonly shortcode?: string;

  constructor(
    details: string,
    statusCode: 404 | 410 | 422 | 502 | 503 = 410,
    reason: ReelMediaFailureReason = statusCode === 502 ? 'UPSTREAM_TIMEOUT' : 'SC_NO_VIDEO_URL',
    shortcode?: string
  ) {
    super('Stream unavailable');
    this.name = 'ReelStreamUnavailableError';
    this.statusCode = statusCode;
    this.reason = reason;
    this.details = details;
    this.shortcode = shortcode;
  }
}

export const STREAM_SCRAPECREATORS_TIMEOUT_MS = STREAM_RESOLVE_TIMEOUT_MS;
export { STREAM_CACHED_IG_PROBE_TIMEOUT_MS, STREAM_UPSTREAM_HEADERS_TIMEOUT_MS };
export const STREAM_UPSTREAM_TIMEOUT_MS = STREAM_SCRAPECREATORS_TIMEOUT_MS;

type ResolvedReelStreamSource =
  | { mode: 'redirect'; redirectUrl: string; reel: GlobalReelRow }
  | { mode: 'proxy'; upstreamVideoUrl: string; reel: GlobalReelRow; fromEphemeralCache: boolean };

const inFlightStreamResolveMap = new Map<string, Promise<ResolvedReelStreamSource>>();

async function persistMirroredR2VideoUrlToSupabase(
  supabase: SupabaseClient,
  shortcode: string,
  r2Url: string,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  rememberResolvedStreamUrl(shortcode, { url: r2Url, isR2: true });
  try {
    await safeMergeUpsertReels(
      supabase,
      [
        {
          shortcode,
          permalink: buildCanonicalReelPermalink(shortcode),
          video_r2_url: r2Url,
          video_cached: true,
          updated_at: nowIso,
        },
      ],
      { nowIso }
    );
  } catch (err) {
    console.warn(
      `[ReelsStream] Non-fatal Supabase video_r2_url persist warning for ${shortcode}:`,
      err instanceof Error ? err.message : err
    );
  }
}

// On-demand R2 MP4 mirroring is handled strictly via `resolveReelStreamSource`,
// `ingestReelByUrl` (+ Add URL), and `ensureReelVideoCached` (Deep Breakdown / Express Adapt).

/**
 * Non-blocking helper hooked into `/api/reels/feed`, `/api/reels/batch-more`,
 * `/api/reels/universal-search`, `/api/reels/:shortcode/stream`, and `/resolve`:
 * Enqueues uncached Reels into the concurrency-limited (max 3) R2 video mirror queue,
 * using hot in-memory MP4 URLs whenever available (0 extra ScrapeCreators credits) or
 * resolving via R2 HEAD / ScrapeCreators when `resolveIfMissing` is true.
 */
export function enqueueReelsForBackgroundR2Mirror(
  reels: ReadonlyArray<Pick<GlobalReelRow, 'shortcode' | 'video_r2_url' | 'video_cached' | 'permalink'>>,
  options?: {
    maxItems?: number;
    resolveIfMissing?: boolean;
    deps?: ReelsServiceDependencies;
  }
): string[] {
  const deps = options?.deps;
  if (deps?.skipBackgroundWorkers) return [];

  const env = deps?.env ?? process.env;
  const r2Cfg = getR2Config(env);
  if (
    !r2Cfg.configured ||
    (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)
  ) {
    return [];
  }

  const supabase = deps?.supabase ?? getSupabaseAdminClient(env);
  if (!supabase) return [];

  const limit = Math.max(1, Math.min(40, options?.maxItems ?? AUTO_PRECACHE_TOP_N));
  const nowMs = (deps?.nowMs ?? Date.now)();
  const enqueued: string[] = [];

  for (const reel of reels) {
    if (enqueued.length >= limit) break;
    const code = extractCanonicalInstagramShortcode(reel.shortcode || reel.permalink);
    if (!code || (reel.video_r2_url && reel.video_cached !== false)) continue;

    const cachedResolved = getResolvedStreamCacheEntry(code, nowMs);
    if (cachedResolved?.isR2) {
      // Already in R2; patch DB row silently so future feed queries include video_r2_url
      void persistMirroredR2VideoUrlToSupabase(supabase, code, cachedResolved.url);
      continue;
    }

    const ephemeral = getEphemeralMediaUrls(code, nowMs);
    const hotSourceUrl =
      (cachedResolved && !cachedResolved.isR2 ? cachedResolved.url : null) ||
      ephemeral.videoUrl ||
      null;

    if (!hotSourceUrl && !options?.resolveIfMissing) {
      continue;
    }

    enqueued.push(code);
    void enqueueReelVideoMirrorToR2(code, {
      sourceUrl: hotSourceUrl,
      resolveSourceUrl: !hotSourceUrl
        ? async () => {
            // Check R2 edge first (0 ScrapeCreators credits!)
            const alreadyOnR2 = await checkPublicR2VideoExists(code, { env });
            if (alreadyOnR2) return alreadyOnR2;
            const resolved = await resolveReelStreamSource(
              code,
              {
                requireExistingInDb: false,
                triggerBackgroundR2Cache: false,
                urlHint: reel.permalink || undefined,
                timeoutMs: STREAM_SCRAPECREATORS_TIMEOUT_MS,
              },
              deps
            ).catch(() => null);
            if (!resolved) return null;
            return resolved.mode === 'redirect' ? resolved.redirectUrl : resolved.upstreamVideoUrl;
          }
        : undefined,
      env,
      fetchImpl: deps?.fetchImpl,
      dnsLookup: deps?.dnsLookup,
      onMirrored: async (mirroredCode, r2Url) => {
        await persistMirroredR2VideoUrlToSupabase(supabase, mirroredCode, r2Url);
      },
    });
  }

  return enqueued;
}

/**
 * Resolves the instant playback source for `GET /api/reels/:shortcode/stream` and `GET /api/reels/:shortcode/resolve`:
 * - Fast path 1: In-memory `resolvedStreamUrlCache` (24h for R2, 20m for fresh IG URLs).
 * - Fast path 2: Permanent `video_r2_url` from Supabase `global_reels` (or cached R2 HEAD check).
 * - Fallback: Deduped ScrapeCreators post fetch (`6000ms` timeout, `/reel/` with automatic `/p/` fallback)
 *   + recursive H.264 MP4 extraction + non-blocking concurrency-limited background R2 mirror!
 */
export async function resolveReelStreamSource(
  rawIdentifier: string,
  options?: {
    requireExistingInDb?: boolean;
    triggerBackgroundR2Cache?: boolean;
    forceFresh?: boolean;
    urlHint?: string;
    timeoutMs?: number;
  },
  deps?: ReelsServiceDependencies
): Promise<ResolvedReelStreamSource> {
  // Detach shared in-flight resolution from individual HTTP request aborts and deduplicate BOTH
  // normal and forceFresh requests so Chrome's second Range request immediately joins the same promise!
  const cleanId = String(rawIdentifier || '').trim();
  const dedupeKey = !deps && cleanId ? `${cleanId}:${options?.forceFresh ? 'fresh' : 'cached'}` : '';
  if (dedupeKey) {
    // If a fresh resolution is already in flight for this Reel, join it even for a normal request
    const inFlightFresh = inFlightStreamResolveMap.get(`${cleanId}:fresh`);
    if (inFlightFresh) {
      return inFlightFresh;
    }
    const existingInFlight = inFlightStreamResolveMap.get(dedupeKey);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const runPromise = resolveReelStreamSourceInternal(rawIdentifier, options, deps);
  if (dedupeKey) {
    inFlightStreamResolveMap.set(dedupeKey, runPromise);
    const cleanup = () => {
      if (inFlightStreamResolveMap.get(dedupeKey) === runPromise) {
        inFlightStreamResolveMap.delete(dedupeKey);
      }
    };
    runPromise.then(cleanup, cleanup);
  }
  return runPromise;
}

async function resolveReelStreamSourceInternal(
  rawIdentifier: string,
  options?: {
    requireExistingInDb?: boolean;
    triggerBackgroundR2Cache?: boolean;
    forceFresh?: boolean;
    urlHint?: string;
    timeoutMs?: number;
  },
  deps?: ReelsServiceDependencies
): Promise<ResolvedReelStreamSource> {
  const trimmedId = String(rawIdentifier || '').trim();
  const identifierLooksLikeDbId =
    isUuidLike(trimmedId) || isPureNumericId(trimmedId) || isPolarisSyntheticId(trimmedId);
  const parsedShortcodeFromId = extractCanonicalInstagramShortcode(trimmedId);
  const parsedShortcodeFromHint = options?.urlHint
    ? extractCanonicalInstagramShortcode(options.urlHint)
    : null;

  if (!trimmedId || trimmedId.length > 128 || !/^[A-Za-z0-9_-]+$/.test(trimmedId)) {
    throw new ReelStreamUnavailableError(
      'Invalid Instagram Reel shortcode or id format.',
      404,
      'BAD_SHORTCODE'
    );
  }

  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const initialCacheCode = parsedShortcodeFromId || parsedShortcodeFromHint || '';

  if (options?.forceFresh && initialCacheCode) {
    clearResolvedStreamCacheEntry(initialCacheCode);
    clearEphemeralMediaVideoUrl(initialCacheCode);
  } else if (!options?.forceFresh && initialCacheCode && !deps?.supabase && !options?.requireExistingInDb) {
    // Ultra-fast memory short-circuit (0 DB round-trips, 0 ScrapeCreators credits)
    const cachedHit = getResolvedStreamCacheEntry(initialCacheCode, nowMs);
    if (cachedHit) {
      const placeholderReel = mergeReelRow(null, {
        shortcode: initialCacheCode,
        permalink: buildCanonicalReelPermalink(initialCacheCode),
        video_r2_url: cachedHit.isR2 ? cachedHit.url : null,
        video_cached: cachedHit.isR2,
      });
      if (cachedHit.isR2 && isValidDirectR2VideoUrl(cachedHit.url)) {
        return {
          mode: 'redirect',
          redirectUrl: cachedHit.url,
          reel: placeholderReel,
        };
      }
      if (!cachedHit.isR2) {
        return {
          mode: 'proxy',
          upstreamVideoUrl: unescapeInstagramMediaUrl(cachedHit.url),
          reel: placeholderReel,
          fromEphemeralCache: true,
        };
      }
    }

    const negHit = negativeStreamCache.get(initialCacheCode);
    if (negHit && negHit.expiresAt > nowMs) {
      throw new ReelStreamUnavailableError(
        negHit.details,
        negHit.statusCode,
        negHit.reason,
        initialCacheCode
      );
    }
  }

  const supabase = requireSupabase(deps);

  let existing: GlobalReelRow | null = null;
  if (parsedShortcodeFromId) {
    const { data: byShortcode } = await supabase
      .from('global_reels')
      .select('*')
      .eq('shortcode', parsedShortcodeFromId)
      .maybeSingle();
    existing = (byShortcode as GlobalReelRow | null) ?? null;
  }

  // Fallback lookup by database `id` when caller passes a UUID, numeric PK, or `ig_<shortcode>` id
  if (!existing) {
    try {
      const { data: byDbId, error: byIdErr } = await supabase
        .from('global_reels')
        .select('*')
        .eq('id', trimmedId)
        .maybeSingle();
      if (!byIdErr && byDbId) {
        existing = byDbId as GlobalReelRow;
      }
    } catch {
      // Table may key purely on shortcode without an `id` column
    }
  }

  const existingExtra = existing as
    | (GlobalReelRow & { instagram_url?: string | null; reel_url?: string | null; url?: string | null })
    | null;
  const shortcode = resolveCanonicalShortcodeFromRecord(
    existingExtra,
    trimmedId,
    options?.urlHint
  );

  if (!existing && (options?.requireExistingInDb === true || (!shortcode && identifierLooksLikeDbId))) {
    throw new ReelStreamUnavailableError(
      `Reel not found in database for identifier "${trimmedId}".`,
      404,
      'DB_REEL_NOT_FOUND'
    );
  }

  if (!shortcode) {
    throw new ReelStreamUnavailableError(
      `Could not extract a valid canonical Instagram shortcode for "${trimmedId}".`,
      410,
      'BAD_SHORTCODE'
    );
  }

  if (existing && !existing.shortcode) {
    existing = { ...existing, shortcode };
  }

  // 1. Fast R2 short-circuit from Supabase `global_reels.video_r2_url` (always prefer confirmed R2 URL
  //    so R2-backed playback NEVER calls ScrapeCreators or triggers SC_KEYS_EXHAUSTED).
  if (existing && existing.video_r2_url && isValidDirectR2VideoUrl(existing.video_r2_url)) {
    rememberResolvedStreamUrl(shortcode, { url: existing.video_r2_url, isR2: true }, nowMs);
    return {
      mode: 'redirect',
      redirectUrl: existing.video_r2_url,
      reel: existing,
    };
  }

  if (options?.forceFresh) {
    clearResolvedStreamCacheEntry(shortcode);
    clearEphemeralMediaVideoUrl(shortcode);
  }

  // 2. Fast in-memory resolved URL cache check (by resolved canonical shortcode)
  if (!options?.forceFresh) {
    const cachedByCode = getResolvedStreamCacheEntry(shortcode, nowMs);
    if (cachedByCode && cachedByCode.isR2 && isValidDirectR2VideoUrl(cachedByCode.url)) {
      return {
        mode: 'redirect',
        redirectUrl: cachedByCode.url,
        reel:
          existing ||
          mergeReelRow(null, { shortcode, video_r2_url: cachedByCode.url, video_cached: true }),
      };
    }
    const negByCode = negativeStreamCache.get(shortcode);
    if (negByCode && negByCode.expiresAt > nowMs) {
      throw new ReelStreamUnavailableError(
        negByCode.details,
        negByCode.statusCode,
        negByCode.reason,
        shortcode
      );
    }
  }

  const env = deps?.env ?? process.env;
  const r2Cfg = getR2Config(env);

  // 3. Cached R2 edge existence check (`HEAD https://.../videos/${shortcode}.mp4`) in case R2 already has the MP4
  if (
    !options?.forceFresh &&
    !deps?.fetchImpl &&
    !deps?.skipBackgroundWorkers &&
    r2Cfg.publicBaseUrl
  ) {
    const existingOnR2Url = await checkPublicR2VideoExists(shortcode, { env, nowMs });
    if (existingOnR2Url && isValidDirectR2VideoUrl(existingOnR2Url)) {
      rememberResolvedStreamUrl(shortcode, { url: existingOnR2Url, isR2: true }, nowMs);
      void persistMirroredR2VideoUrlToSupabase(supabase, shortcode, existingOnR2Url, nowIso);
      const patchedRow: GlobalReelRow = existing
        ? { ...existing, video_r2_url: existingOnR2Url, video_cached: true }
        : mergeReelRow(null, {
            shortcode,
            permalink: buildCanonicalReelPermalink(shortcode),
            video_r2_url: existingOnR2Url,
            video_cached: true,
          });
      return {
        mode: 'redirect',
        redirectUrl: existingOnR2Url,
        reel: patchedRow,
      };
    }
  }

  const safeUrlHint =
    options?.urlHint && /^https:\/\/(www\.)?instagram\.com\//i.test(options.urlHint.trim())
      ? options.urlHint.trim()
      : null;
  const rawStoredPermalink =
    existingExtra?.permalink ||
    existingExtra?.instagram_url ||
    existingExtra?.reel_url ||
    existingExtra?.url ||
    null;
  const validStoredPermalink =
    rawStoredPermalink && extractCanonicalInstagramShortcode(rawStoredPermalink) === shortcode
      ? rawStoredPermalink
      : null;
  const permalink = validStoredPermalink || safeUrlHint || buildCanonicalReelPermalink(shortcode);

  const cachedResolvedNonR2 = !options?.forceFresh
    ? getResolvedStreamCacheEntry(shortcode, nowMs)
    : null;
  const ephemeral = getEphemeralMediaUrls(shortcode, nowMs);
  let upstreamVideoUrl = unescapeInstagramMediaUrl(
    (cachedResolvedNonR2 && !cachedResolvedNonR2.isR2 ? cachedResolvedNonR2.url : '') ||
      ephemeral.videoUrl ||
      ''
  );
  let resolvedThumbUrl = ephemeral.thumbUrl || '';
  const fromEphemeralCache = Boolean(upstreamVideoUrl);
  let parsedFromPost: ParsedScrapeCreatorsReel | null = null;

  if (!upstreamVideoUrl) {
    const requestedTimeout =
      options?.timeoutMs ?? deps?.scrapeTimeoutMs ?? STREAM_SCRAPECREATORS_TIMEOUT_MS;
    const boundedTimeoutMs = Math.max(
      500,
      Math.min(requestedTimeout, STREAM_SCRAPECREATORS_TIMEOUT_MS)
    );
    const fastStreamDeps: ReelsServiceDependencies = {
      ...(deps ?? {}),
      scrapeTimeoutMs: boundedTimeoutMs,
      scrapeMaxAttempts: deps?.scrapeMaxAttempts ?? 1,
    };

    const canonicalReelUrl = buildCanonicalReelPermalink(shortcode);
    const postFallbackUrl = `https://www.instagram.com/p/${shortcode}/`;
    const candidateUrls: string[] = [];
    for (const urlCandidate of [permalink, canonicalReelUrl, postFallbackUrl]) {
      if (urlCandidate && !candidateUrls.includes(urlCandidate)) {
        candidateUrls.push(urlCandidate);
      }
    }

    let lastLookupErr: unknown = null;
    let lastPostPayload: unknown = null;
    let bestParsed: ParsedScrapeCreatorsReel | null = null;
    let extractedMp4Url = '';
    let confirmedPhotoOnly = false;
    let fatalPoolError = false;

    // Primary (`/reel/${shortcode}/`) + Fallback A (`/p/${shortcode}/`) via `/v1/instagram/post`
    for (let idx = 0; idx < candidateUrls.length; idx++) {
      const targetIgUrl = candidateUrls[idx];
      try {
        let postPayload = await fetchScrapeCreatorsJson(
          buildScrapeCreatorsPostPath(targetIgUrl, { forceFresh: options?.forceFresh }),
          fastStreamDeps
        );
        lastPostPayload = postPayload;
        let parsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
        let recursiveMp4 = unescapeInstagramMediaUrl(
          parsed?.videoSourceUrl || extractBestMp4VideoUrl(postPayload)
        );

        // If ScrapeCreators returned an Instagram MP4 whose `oe=` signature already expired,
        // re-fetch once so Click 1 gets a valid signed MP4 URL.
        if (
          recursiveMp4 &&
          !options?.forceFresh &&
          isInstagramCdnUrlExpired(recursiveMp4, { nowMs })
        ) {
          try {
            const livePayload = await fetchScrapeCreatorsJson(
              buildScrapeCreatorsPostPath(targetIgUrl, { forceFresh: true }),
              fastStreamDeps
            );
            lastPostPayload = livePayload;
            const liveParsed = parseScrapeCreatorsPostPayload(livePayload, shortcode);
            const liveMp4 = unescapeInstagramMediaUrl(
              liveParsed?.videoSourceUrl || extractBestMp4VideoUrl(livePayload)
            );
            if (liveMp4) {
              postPayload = livePayload;
              parsed = liveParsed;
              recursiveMp4 = liveMp4;
            }
          } catch {
            // Fall back to the original candidate if uncached re-fetch fails
          }
        }

        if (recursiveMp4) {
          bestParsed = parsed ? { ...parsed, videoSourceUrl: recursiveMp4 } : null;
          extractedMp4Url = recursiveMp4;
          break;
        }

        // Photo-only / image carousel post explicitly has NO video track -> stop immediately!
        if (isExplicitPhotoOnlyPostPayload(postPayload, recursiveMp4)) {
          confirmedPhotoOnly = true;
          lastLookupErr = new Error(`Instagram post ${shortcode} is a photo/carousel with no video track.`);
          break;
        }

        // If `/reel/` returned a valid JSON payload with NO video URL, try `/p/` fallback once
        lastLookupErr = new Error(`Instagram MP4 stream URL was not returned for ${shortcode}.`);
      } catch (lookupErr) {
        lastLookupErr = lookupErr;
        if (
          lookupErr instanceof AllScrapeCreatorsKeysExhaustedError ||
          lookupErr instanceof AllIgProvidersExhaustedError ||
          lookupErr instanceof ScrapeCreatorsNotConfiguredError
        ) {
          fatalPoolError = true;
          break;
        }
        const msg = (
          lookupErr instanceof Error ? lookupErr.message : String(lookupErr || '')
        ).toLowerCase();
        // Do not burn a second timeout window if the first lookup already timed out
        if (msg.includes('abort') || msg.includes('timeout') || msg.includes('timed out')) {
          break;
        }
      }
    }

    // Fallback B (Creator Reels Lookup): if `/reel/` & `/p/` returned no video URL and we know
    // `creator_handle`, fetch `/v1/instagram/user/reels?handle=...` via unified IG providers or SC,
    // match `media.code === shortcode`, AND opportunistically refresh sibling reels in RAM/R2!
    const creatorHandleForFallback =
      existing?.creator_handle ||
      (existingExtra as { handle?: string | null } | null)?.handle ||
      '';
    const userReelsFallbackPath =
      !extractedMp4Url && !confirmedPhotoOnly && !fatalPoolError
        ? buildScrapeCreatorsUserReelsFallbackPath(creatorHandleForFallback)
        : '';

    if (userReelsFallbackPath) {
      try {
        let userReelsOk = false;
        let userReelsJson: unknown = null;
        if (hasNonScIgProviderConfigured(env)) {
          const bridged = await routeLegacyInstagramPath(userReelsFallbackPath, {
            env,
            fetchImpl: deps?.fetchImpl,
            timeoutMs: boundedTimeoutMs,
            supabase,
          });
          if (bridged.handled) {
            userReelsOk = true;
            userReelsJson = bridged.payload;
          }
        }
        if (!userReelsOk) {
          const userReelsResp = await scrapeCreatorsFetch(userReelsFallbackPath, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            timeoutMs: boundedTimeoutMs,
            env,
            fetchImpl: deps?.fetchImpl,
          });
          const userReelsText = await userReelsResp.text();
          try {
            userReelsJson = userReelsText ? JSON.parse(userReelsText) : null;
          } catch {
            userReelsJson = null;
          }
          userReelsOk = userReelsResp.ok;
        }

        if (userReelsOk && userReelsJson && typeof userReelsJson === 'object') {
          const parsedCreatorReels = parseScrapeCreatorsUserReelsPayload(
            userReelsJson,
            creatorHandleForFallback
          );
          const peerReelsToMirror: Array<Pick<ParsedScrapeCreatorsReel, 'shortcode' | 'videoSourceUrl'>> = [];

          for (const item of parsedCreatorReels) {
            const itemVideoUrl = unescapeInstagramMediaUrl(item.videoSourceUrl);
            if (!itemVideoUrl || !/^https?:\/\//i.test(itemVideoUrl)) continue;

            if (item.shortcode === shortcode && !extractedMp4Url) {
              extractedMp4Url = itemVideoUrl;
              bestParsed = { ...item, videoSourceUrl: itemVideoUrl };
            } else if (item.shortcode && item.shortcode !== shortcode) {
              // Opportunistically warm sibling reels from the same creator response (0 extra credits!)
              rememberEphemeralMediaUrls(
                item.shortcode,
                { videoUrl: itemVideoUrl, thumbUrl: item.thumbSourceUrl },
                nowMs
              );
              rememberResolvedStreamUrl(
                item.shortcode,
                { url: itemVideoUrl, isR2: false },
                nowMs
              );
              peerReelsToMirror.push({ shortcode: item.shortcode, videoSourceUrl: itemVideoUrl });
            }
          }

          // Sibling stream URLs remain cached in ephemeral memory for instant on-demand playback
          // without bulk-uploading unplayed MP4s into R2.

          // Also scan raw `items[]` directly in case a node didn't pass strict reel parsing
          if (!extractedMp4Url) {
            const rawItems = extractRawItemsFromScrapeCreatorsPayload(userReelsJson);
            for (const rawItem of rawItems) {
              const { media } = unwrapScrapeCreatorsMediaNode(rawItem);
              const candidateCode = resolveCanonicalShortcodeFromRecord({
                shortcode: pickFirstString(
                  media.code,
                  media.shortcode,
                  rawItem.code,
                  rawItem.shortcode
                ),
                permalink: pickFirstString(media.permalink, rawItem.permalink),
                url: pickFirstString(media.url, rawItem.url),
              });
              if (candidateCode !== shortcode) continue;
              const rawMp4 = unescapeInstagramMediaUrl(extractBestMp4VideoUrl(rawItem));
              if (rawMp4) {
                extractedMp4Url = rawMp4;
                break;
              }
            }
          }
        }
      } catch (fallbackErr) {
        if (
          fallbackErr instanceof AllScrapeCreatorsKeysExhaustedError ||
          fallbackErr instanceof AllIgProvidersExhaustedError ||
          fallbackErr instanceof ScrapeCreatorsNotConfiguredError
        ) {
          lastLookupErr = fallbackErr;
        }
      }
    }

    if (confirmedPhotoOnly) {
      const detail = `Instagram post ${shortcode} is a photo or carousel without a video stream.`;
      negativeStreamCache.set(shortcode, {
        statusCode: 422,
        reason: 'NOT_A_VIDEO_POST',
        details: detail,
        expiresAt: nowMs + NEGATIVE_STREAM_410_TTL_MS,
      });
      throw new ReelStreamUnavailableError(detail, 422, 'NOT_A_VIDEO_POST', shortcode);
    }

    if (!extractedMp4Url) {
      const classified = classifyScrapeCreatorsLookupFailure(
        lastLookupErr ?? new Error(`Instagram MP4 stream URL was not returned for ${shortcode}.`)
      );
      const effectiveStatus: 404 | 410 | 422 | 502 | 503 =
        classified.statusCode === 402 ? 503 : classified.statusCode;

      if (classified.reason === 'SC_NO_VIDEO_URL') {
        console.warn(
          formatScNoVideoUrlDiagnosticLine({
            shortcode,
            handle: creatorHandleForFallback,
            payload: lastPostPayload,
          })
        );
      }

      // Strictly cap negative cache at <= 30s and NEVER negative-cache key exhaustion or transient timeouts/5xx
      if (classified.shouldNegativeCache) {
        negativeStreamCache.set(shortcode, {
          statusCode: effectiveStatus,
          reason: classified.reason,
          details: classified.detail,
          expiresAt: nowMs + NEGATIVE_STREAM_410_TTL_MS,
        });
      }
      throw new ReelStreamUnavailableError(
        classified.detail,
        effectiveStatus,
        classified.reason,
        shortcode
      );
    }

    parsedFromPost = bestParsed;
    upstreamVideoUrl = extractedMp4Url;
    resolvedThumbUrl = bestParsed?.thumbSourceUrl || resolvedThumbUrl;
    rememberEphemeralMediaUrls(
      shortcode,
      { videoUrl: upstreamVideoUrl, thumbUrl: resolvedThumbUrl },
      nowMs
    );
    rememberResolvedStreamUrl(shortcode, { url: upstreamVideoUrl, isR2: false }, nowMs);

    // Self-heal metadata in background so video streaming starts immediately without blocking on DB writes
    if (existing && bestParsed && !deps?.skipBackgroundWorkers) {
      void selfHealReelFromParsedPost(supabase, existing, bestParsed, nowIso).catch(() => undefined);
    } else if (existing && bestParsed) {
      existing = await selfHealReelFromParsedPost(supabase, existing, bestParsed, nowIso);
    }
  }

  const safeUpstream = await isSafePublicUrl(upstreamVideoUrl, {
    dnsLookup: deps?.dnsLookup,
    allowedHostCheck: isAllowedMediaSourceHost,
  });
  if (!safeUpstream) {
    throw new ReelStreamUnavailableError(
      'Upstream MP4 URL failed media host validation.',
      410,
      'SC_NO_VIDEO_URL',
      shortcode
    );
  }

  const fallbackReelRow: GlobalReelRow =
    existing ||
    mergeReelRow(null, {
      shortcode,
      permalink,
      creator_handle: parsedFromPost?.creatorHandle || 'unknown',
      title: parsedFromPost?.title || deriveHumanReadableReelTitle(null, null, shortcode),
      caption: parsedFromPost?.caption || null,
      views: parsedFromPost?.views ?? null,
      likes: parsedFromPost?.likes || 0,
      comments: parsedFromPost?.comments || 0,
      posted_at: parsedFromPost?.postedAt || null,
    });

  // Fire-and-forget concurrency-limited (max 3) background R2 mirror; NEVER blocks live playback
  if (
    options?.triggerBackgroundR2Cache !== false &&
    !deps?.skipBackgroundWorkers &&
    r2Cfg.configured &&
    (r2Cfg.workerConfigured || !getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)
  ) {
    void enqueueReelVideoMirrorToR2(shortcode, {
      sourceUrl: upstreamVideoUrl,
      forceOverwrite: Boolean(options?.forceFresh),
      env,
      fetchImpl: deps?.fetchImpl,
      dnsLookup: deps?.dnsLookup,
      onMirrored: async (mirroredCode, r2Url) => {
        await persistMirroredR2VideoUrlToSupabase(supabase, mirroredCode, r2Url);
      },
    });
  }

  return {
    mode: 'proxy',
    upstreamVideoUrl,
    reel: fallbackReelRow,
    fromEphemeralCache,
  };
}

/**
 * Fast fallback cover resolver for `GET /api/reels/:shortcode/thumb`:
 * - If `thumb_r2_url` exists in Supabase -> immediate `{ mode: 'redirect', redirectUrl }` (`302`).
 * - If `media_unavailable === true` -> returns `null` (`404`) immediately without burning credits.
 * - If `thumb_r2_url` is missing -> reuses fresh in-memory ephemeral cover URL if valid, or fetches
 *   a fresh cover URL from ScrapeCreators `/v1/instagram/post?url=${permalink}&cache_max_age=7d&download_media=false`
 *   (never retrying expired Instagram CDN URLs stored in DB), immediately returns `{ mode: 'proxy', upstreamThumbUrl }`
 *   so the browser renders the image right away, and mirrors to Cloudflare R2 + updates Supabase in the background.
 * - If Instagram/ScrapeCreators returns 404/private/no media -> sets `media_unavailable = true` in `global_reels`.
 */
export async function resolveReelThumbSource(
  rawShortcode: string,
  deps?: ReelsServiceDependencies & { forceFresh?: boolean }
): Promise<
  | { mode: 'redirect'; redirectUrl: string }
  | { mode: 'proxy'; upstreamThumbUrl: string }
  | null
> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) return null;
  if (unavailableMediaShortcodes.has(shortcode)) return null;

  const supabase = requireSupabase(deps);
  const env = deps?.env ?? process.env;
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;

  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  const existing = existingRaw as GlobalReelRow | null;

  if (existing?.thumb_r2_url) {
    return { mode: 'redirect', redirectUrl: existing.thumb_r2_url };
  }

  if (existing?.media_unavailable === true) {
    unavailableMediaShortcodes.add(shortcode);
    return null;
  }

  const triggerBackgroundThumbMirror = (
    thumbSourceUrl: string,
    parsedMeta?: ParsedScrapeCreatorsReel | null
  ) => {
    if (deps?.skipBackgroundWorkers || !getR2Config(env).configured) return;
    if (inFlightThumbRepairs.has(shortcode)) return;
    inFlightThumbRepairs.add(shortcode);
    recentThumbRepairAttempts.set(shortcode, nowMs);
    void (async () => {
      try {
        const mirrored = await mirrorImg(thumbSourceUrl, `thumbs/${shortcode}.jpg`, deps?.r2Options);
        if (!mirrored) return;
        await safeMergeUpsertReels(
          supabase,
          [
            {
              shortcode,
              permalink: existing?.permalink || buildCanonicalReelPermalink(shortcode),
              creator_handle: parsedMeta?.creatorHandle || existing?.creator_handle || 'unknown',
              title: parsedMeta?.title || existing?.title || deriveHumanReadableReelTitle(null, null, shortcode),
              caption: parsedMeta?.caption || existing?.caption || null,
              thumb_r2_url: mirrored,
              ...(parsedMeta?.views !== null && parsedMeta?.views !== undefined && parsedMeta.views > 0
                ? { views: parsedMeta.views }
                : {}),
              ...(parsedMeta?.likes ? { likes: parsedMeta.likes } : {}),
              ...(parsedMeta?.comments ? { comments: parsedMeta.comments } : {}),
              ...(parsedMeta ? { last_stats_refresh_at: nowIso } : {}),
              updated_at: nowIso,
            },
          ],
          { nowIso }
        );
      } catch (err) {
        console.warn(
          `[ReelsThumbRoute] Background R2 thumb mirror warning for ${shortcode}:`,
          err instanceof Error ? err.message : err
        );
      } finally {
        inFlightThumbRepairs.delete(shortcode);
      }
    })();
  };

  if (!deps?.forceFresh) {
    const ephemeral = getEphemeralMediaUrls(shortcode, nowMs);
    if (ephemeral.thumbUrl) {
      const safeEphemeral = await isSafePublicUrl(ephemeral.thumbUrl, {
        dnsLookup: deps?.dnsLookup,
        allowedHostCheck: isAllowedMediaSourceHost,
      });
      if (safeEphemeral) {
        triggerBackgroundThumbMirror(ephemeral.thumbUrl, null);
        return { mode: 'proxy', upstreamThumbUrl: ephemeral.thumbUrl };
      }
    }
  }

  if (!hasAnyIgProviderConfigured(env)) {
    return null;
  }

  const permalink = existing?.permalink || buildCanonicalReelPermalink(shortcode);
  try {
    const postPayload = await fetchScrapeCreatorsJson(
      `/v1/instagram/post?url=${encodeURIComponent(permalink)}&cache_max_age=7d&include_play_count=true&download_media=false`,
      deps
    );
    const parsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
    if (!parsed || !parsed.thumbSourceUrl) {
      if (parsed && existing) {
        await selfHealReelFromParsedPost(supabase, existing, parsed, nowIso);
      }
      await markReelMediaUnavailable(supabase, shortcode, nowIso);
      return null;
    }

    rememberEphemeralMediaUrls(
      shortcode,
      { videoUrl: parsed.videoSourceUrl, thumbUrl: parsed.thumbSourceUrl },
      nowMs
    );

    if (existing) {
      await selfHealReelFromParsedPost(supabase, existing, parsed, nowIso);
    }

    const safeUpstream = await isSafePublicUrl(parsed.thumbSourceUrl, {
      dnsLookup: deps?.dnsLookup,
      allowedHostCheck: isAllowedMediaSourceHost,
    });
    if (!safeUpstream) {
      return null;
    }

    triggerBackgroundThumbMirror(parsed.thumbSourceUrl, parsed);
    return { mode: 'proxy', upstreamThumbUrl: parsed.thumbSourceUrl };
  } catch (err) {
    if (isScrapeCreatorsMediaUnavailableError(err)) {
      await markReelMediaUnavailable(supabase, shortcode, nowIso);
    } else {
      console.warn(
        `[ReelsThumbRoute] Fresh cover lookup failed for ${shortcode}:`,
        err instanceof Error ? err.message : err
      );
    }
    return null;
  }
}

/**
 * Non-blocking background worker (`concurrency: 2`) that pre-caches MP4s into R2
 * for the top 8 uncached Reels right after channel sync or niche scout completes.
 */
export function scheduleBackgroundVideoPreCache(
  reels: readonly GlobalReelRow[],
  deps?: ReelsServiceDependencies
): string[] {
  if (deps?.skipBackgroundWorkers) return [];
  const env = deps?.env ?? process.env;
  const r2Cfg = getR2Config(env);
  if (!r2Cfg.configured || (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)) {
    return [];
  }

  const sorted = [...reels]
    .filter((r) => !r.video_cached || !r.video_r2_url)
    .sort((a, b) => {
      const ao = a.outlier_score ?? 0;
      const bo = b.outlier_score ?? 0;
      if (bo !== ao) return bo - ao;
      return (b.views || 0) - (a.views || 0);
    })
    .slice(0, AUTO_PRECACHE_TOP_N);

  const targets = sorted
    .map((r) => r.shortcode)
    .filter((code) => code && !inFlightVideoCaches.has(code));

  if (targets.length === 0) return [];

  void (async () => {
    let cursor = 0;
    const workerCount = Math.min(AUTO_PRECACHE_CONCURRENCY, targets.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < targets.length) {
        if (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped) break;
        const idx = cursor++;
        const code = targets[idx];
        try {
          await ensureReelVideoCached(code, deps);
        } catch (err) {
          if (!isR2TlsHandshakeError(err)) {
            console.warn(
              `[ReelsPreCache] Background MP4 pre-cache skipped for ${code}:`,
              err instanceof Error ? err.message : err
            );
          }
        }
      }
    });
    await Promise.allSettled(workers);
  })();

  return targets;
}

/**
 * Repairs missing thumbnails (`thumb_r2_url === null`) in parallel batches of 6
 * by fetching fresh post metadata via ScrapeCreators (`cache_max_age=7d`),
 * mirroring covers to R2, and updating Supabase. Marks 404/private/dead Reels
 * with `media_unavailable = true` so they never stall future cover reloads.
 */
export async function repairMissingThumbnails(
  params?: { shortcodes?: string[]; limit?: number },
  deps?: ReelsServiceDependencies
): Promise<{
  attemptedCount: number;
  repairedCount: number;
  reels: GlobalReelRow[];
  unavailableShortcodes: string[];
}> {
  const supabase = requireSupabase(deps);
  const env = deps?.env ?? process.env;
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
  const maxItems = Math.max(1, Math.min(24, params?.limit ?? MAX_BACKGROUND_THUMB_BACKFILL));

  let missingReels: GlobalReelRow[] = [];
  const requestedCodes = Array.from(
    new Set(
      (params?.shortcodes || [])
        .map((c) => extractExactInstagramShortcode(c) || '')
        .filter(Boolean)
    )
  ).slice(0, maxItems);

  if (requestedCodes.length > 0) {
    const { data } = await supabase
      .from('global_reels')
      .select('*')
      .in('shortcode', requestedCodes);
    missingReels = ((data || []) as GlobalReelRow[]).filter(
      (r) => !r.thumb_r2_url && !r.media_unavailable && !unavailableMediaShortcodes.has(r.shortcode)
    );
  } else {
    const { data } = await supabase
      .from('global_reels')
      .select('*')
      .is('thumb_r2_url', null)
      .order('views', { ascending: false })
      .limit(maxItems);
    missingReels = ((data || []) as GlobalReelRow[]).filter(
      (r) => !r.media_unavailable && !unavailableMediaShortcodes.has(r.shortcode)
    );
  }

  if (missingReels.length === 0) {
    return { attemptedCount: 0, repairedCount: 0, reels: [], unavailableShortcodes: [] };
  }

  if (!getR2Config(env).configured || !hasAnyIgProviderConfigured(env)) {
    return { attemptedCount: 0, repairedCount: 0, reels: [], unavailableShortcodes: [] };
  }

  const candidates = missingReels
    .slice(0, maxItems)
    .filter((reel) => !inFlightThumbRepairs.has(reel.shortcode));

  const repairedRows: GlobalReelRow[] = [];
  const unavailableShortcodes: string[] = [];
  let attemptedCount = 0;
  const BATCH_SIZE = 6;

  for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
    const chunk = candidates.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      chunk.map(async (reel) => {
        inFlightThumbRepairs.add(reel.shortcode);
        recentThumbRepairAttempts.set(reel.shortcode, nowMs);
        attemptedCount += 1;

        try {
          const ephemeral = getEphemeralMediaUrls(reel.shortcode, nowMs);
          let thumbSourceUrl = ephemeral.thumbUrl || '';
          let parsed: ParsedScrapeCreatorsReel | null = null;

          if (!thumbSourceUrl) {
            const permalink = reel.permalink || buildCanonicalReelPermalink(reel.shortcode);
            const postPayload = await fetchScrapeCreatorsJson(
              `/v1/instagram/post?url=${encodeURIComponent(permalink)}&cache_max_age=7d&include_play_count=true&download_media=false`,
              deps
            );
            parsed = parseScrapeCreatorsPostPayload(postPayload, reel.shortcode);
            if (!parsed || !parsed.thumbSourceUrl) {
              await markReelMediaUnavailable(supabase, reel.shortcode, nowIso);
              unavailableShortcodes.push(reel.shortcode);
              return;
            }
            thumbSourceUrl = parsed.thumbSourceUrl;
            rememberEphemeralMediaUrls(
              reel.shortcode,
              { videoUrl: parsed.videoSourceUrl, thumbUrl: parsed.thumbSourceUrl },
              nowMs
            );
          }

          if (parsed) {
            await selfHealReelFromParsedPost(supabase, reel, parsed, nowIso);
          }

          const mirrored = await mirrorImg(
            thumbSourceUrl,
            `thumbs/${reel.shortcode}.jpg`,
            deps?.r2Options
          );
          if (!mirrored) return;

          const [updated] = await safeMergeUpsertReels(
            supabase,
            [
              {
                shortcode: reel.shortcode,
                thumb_r2_url: mirrored,
                caption: parsed?.caption || reel.caption || null,
                title: parsed?.title || reel.title,
                ...(parsed?.views !== null && parsed?.views !== undefined && parsed.views > 0
                  ? { views: parsed.views }
                  : {}),
                ...(parsed?.likes ? { likes: parsed.likes } : {}),
                ...(parsed?.comments ? { comments: parsed.comments } : {}),
                ...(parsed ? { last_stats_refresh_at: nowIso } : {}),
                updated_at: nowIso,
              },
            ],
            { nowIso }
          );
          if (updated) repairedRows.push(updated);
        } catch (err) {
          if (isScrapeCreatorsMediaUnavailableError(err)) {
            await markReelMediaUnavailable(supabase, reel.shortcode, nowIso);
            unavailableShortcodes.push(reel.shortcode);
          } else {
            console.warn(
              `[ThumbRepair] Failed to repair cover for ${reel.shortcode}:`,
              err instanceof Error ? err.message : err
            );
          }
        } finally {
          inFlightThumbRepairs.delete(reel.shortcode);
        }
      })
    );
  }

  return {
    attemptedCount,
    repairedCount: repairedRows.length,
    reels: repairedRows,
    unavailableShortcodes,
  };
}

export function scheduleMissingThumbnailsBackfill(
  reels: readonly GlobalReelRow[],
  deps?: ReelsServiceDependencies
): string[] {
  if (deps?.skipBackgroundWorkers) return [];
  const env = deps?.env ?? process.env;
  if (!getR2Config(env).configured || !hasAnyIgProviderConfigured(env)) return [];

  const nowMs = (deps?.nowMs ?? Date.now)();
  const missingCodes: string[] = [];
  for (const reel of reels) {
    if (reel.thumb_r2_url) continue;
    if (inFlightThumbRepairs.has(reel.shortcode)) continue;
    const lastAttempt = recentThumbRepairAttempts.get(reel.shortcode) || 0;
    if (nowMs - lastAttempt < THUMB_REPAIR_COOLDOWN_MS) continue;
    missingCodes.push(reel.shortcode);
    if (missingCodes.length >= MAX_BACKGROUND_THUMB_BACKFILL) break;
  }

  if (missingCodes.length === 0) return [];

  void repairMissingThumbnails(
    { shortcodes: missingCodes, limit: MAX_BACKGROUND_THUMB_BACKFILL },
    deps
  ).catch((err) => {
    console.warn(
      '[ThumbBackfill] Non-blocking background cover repair error:',
      err instanceof Error ? err.message : err
    );
  });

  return missingCodes;
}

/**
 * Refreshes stats for a single Reel using ScrapeCreators (manual Refresh Stats button or background SWR).
 * When `options.live === true` or `options.cacheMaxAge === null`, omits `cache_max_age` so ScrapeCreators
 * fetches the live Instagram-side play count immediately on demand.
 */
export async function refreshSingleReelStats(
  rawShortcode: string,
  options?: { cacheMaxAge?: '1d' | '7d' | null; live?: boolean },
  deps?: ReelsServiceDependencies
): Promise<GlobalReelRow> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }

  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  const existing = existingRaw as GlobalReelRow | null;
  if (!existing) {
    const ingested = await ingestReelByUrl({ shortcode }, deps);
    return ingested.reel;
  }

  const permalink = existing.permalink || buildCanonicalReelPermalink(shortcode);
  const useLiveUnached = options?.live === true || options?.cacheMaxAge === null;
  const cacheParam = useLiveUnached
    ? ''
    : `&cache_max_age=${options?.cacheMaxAge || '1d'}`;
  const postPayload = await fetchScrapeCreatorsJson(
    `/v1/instagram/post?url=${encodeURIComponent(permalink)}${cacheParam}&include_play_count=true&download_media=false`,
    deps
  );
  const parsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
  if (!parsed) {
    return existing;
  }

  const { data: creatorRaw } = await supabase
    .from('global_creators')
    .select('median_views')
    .eq('handle', existing.creator_handle)
    .maybeSingle();
  const medianViews = (creatorRaw as { median_views?: number } | null)?.median_views || 0;
  const effectiveViews =
    parsed.views !== null && parsed.views > 0
      ? parsed.views
      : existing.views !== null && existing.views > 0
        ? existing.views
        : null;
  const effectiveLikes = parsed.likes > 0 ? parsed.likes : existing.likes || 0;
  const effectiveComments = parsed.comments > 0 ? parsed.comments : existing.comments || 0;

  const [updated] = await safeMergeUpsertReels(
    supabase,
    [
      {
        shortcode,
        views: effectiveViews,
        likes: effectiveLikes,
        comments: effectiveComments,
        engagement_rate: computeEngagementRate(effectiveViews, effectiveLikes, effectiveComments) ?? 0,
        caption: parsed.caption || null,
        title: parsed.title,
        outlier_score:
          medianViews > 0 && effectiveViews !== null && effectiveViews > 0
            ? computeOutlierScore(effectiveViews, medianViews)
            : existing.outlier_score,
        outlier_basis: medianViews > 0 ? 'creator' : existing.outlier_basis ?? 'niche',
        last_stats_refresh_at: nowIso,
        updated_at: nowIso,
      },
    ],
    { nowIso }
  );

  return updated;
}

const activeBackgroundRefreshes = new Set<string>();

export function triggerBackgroundFreshnessRefresh(
  reels: readonly GlobalReelRow[],
  deps?: ReelsServiceDependencies
): string[] {
  const nowMs = (deps?.nowMs ?? Date.now)();
  const staleCandidates = reels
    .filter(
      (r) =>
        isReelEligibleForBackgroundRefresh(r, nowMs) &&
        !activeBackgroundRefreshes.has(r.shortcode)
    )
    .slice(0, MAX_BACKGROUND_REFRESH_PER_FEED);

  const queuedShortcodes: string[] = [];
  for (const candidate of staleCandidates) {
    activeBackgroundRefreshes.add(candidate.shortcode);
    queuedShortcodes.push(candidate.shortcode);
    void refreshSingleReelStats(candidate.shortcode, { cacheMaxAge: '1d' }, deps)
      .catch((err) => {
        console.warn(
          `[ReelsSWR] Background refresh failed for ${candidate.shortcode}:`,
          err instanceof Error ? err.message : err
        );
      })
      .finally(() => {
        activeBackgroundRefreshes.delete(candidate.shortcode);
      });
  }
  return queuedShortcodes;
}

export interface QueryReelsFeedResult {
  reels: GlobalReelRow[];
  totalMatchingCount: number;
  total_matching: number;
  offset: number;
  hasMoreInDb: boolean;
  has_more_local: boolean;
  nextOffset: number;
  unseen_remaining: number;
  creators: GlobalCreatorRow[];
  trackedHandles: string[];
  backgroundRefreshedShortcodes: string[];
  backgroundRepairedThumbShortcodes: string[];
  nicheSignature?: string | null;
  cacheHit?: boolean;
  adaptingPullTriggered?: boolean;
  filteredOffLanguageCount?: number;
  filteredMemeSpamCount?: number;
  timings?: VideoRadarFeedTimings;
}

const NICHE_LABEL_STOPWORDS = new Set([
  'and',
  'for',
  'the',
  'with',
  'from',
  'into',
  'your',
  'our',
  'how',
  'tips',
  'content',
  'video',
  'videos',
  'reels',
]);

function normalizeSecondaryNichesList(raw?: readonly string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

/**
 * D) Instant Filtered Database Feed (0 API credits, sub-100ms DB query):
 * - Resolves per-user `tracked` channels (`user_tracked_channels`) and `vault` (`user_vault_reels`) directly on the server.
 * - Matches canonical `niche_key` (+ secondary niches / pillars) against `[niche_key, ...expandedSubTags]` and `niche_sync_log.generated_keywords`.
 * - Strictly filters `perspective === 'for_you'` by `(userId, profileId, nicheSignature)` so old/unrelated niches never leak in.
 * - Preserves `niche_trend` Reels (including `outlier_score === null`) in default All Niche Winners view.
 */
export async function queryReelsFeed(
  params: ReelsFeedQueryParams,
  deps?: ReelsServiceDependencies
): Promise<QueryReelsFeedResult> {
  const feedStartPerf = performance.now();
  let dbMs = 0;
  let filterMs = 0;
  let classifyMs = 0;
  let filteredOffLanguageCount = 0;
  let filteredMemeSpamCount = 0;
  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const userId = (params.userId || '').trim();
  const profileId = String(params.profileId || '').trim() || 'default';
  const effectiveTab: ReelsFeedTab =
    params.tab === 'vault' || params.vaultOnly
      ? 'vault'
      : params.tab === 'tracked'
        ? 'tracked'
        : 'all';

  const offset =
    typeof params.offset === 'number' && Number.isFinite(params.offset)
      ? Math.max(0, Math.round(params.offset))
      : 0;
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(200, Math.round(params.limit)))
      : 100;

  const isDiscoverPerspective = params.perspective === 'discover';
  const isForYouPerspective = params.perspective === 'for_you';
  const selectedVideoFormat = normalizeVideoRadarFormat(params.videoFormat);
  const explicitNicheKey = normalizeNicheKey(params.nicheKey);
  const secondaryNichesClean = normalizeSecondaryNichesList(params.secondaryNiches);
  const secondaryNicheKeys = secondaryNichesClean
    .map((s) => normalizeNicheKey(s))
    .filter(Boolean);
  const targetAudienceClean = String(params.targetAudience || '').trim();
  const primaryNicheInput =
    String(params.primaryNiche || '').trim() ||
    (explicitNicheKey ? explicitNicheKey.replace(/_/g, ' ') : '');
  const dnaKeywordHints = Array.isArray(params.dnaKeywords)
    ? params.dnaKeywords.map((k) => String(k || '').trim()).filter(Boolean)
    : [];

  let resolvedNicheSignature = String(params.nicheSignature || '').trim();
  if (
    !resolvedNicheSignature &&
    isForYouPerspective &&
    (primaryNicheInput || secondaryNichesClean.length > 0 || targetAudienceClean)
  ) {
    resolvedNicheSignature = computeRadarNicheSignature({
      primaryNiche: primaryNicheInput,
      secondaryNiches: secondaryNichesClean,
      targetAudience: targetAudienceClean,
      language: params.targetLanguage,
    });
  }

  const profileScopeKey = normalizeRadarProfileScopeKey(userId, profileId);
  if (isForYouPerspective && resolvedNicheSignature) {
    const prevSignature = lastProfileNicheSignatureMap.get(profileScopeKey);
    if (prevSignature && prevSignature !== resolvedNicheSignature) {
      invalidateForYouFeedCache({
        userId: userId || 'guest',
        profileId,
        clearRadarProfile: true,
      });
    }
    lastProfileNicheSignatureMap.set(profileScopeKey, resolvedNicheSignature);
  }

  // Check scoped For You feed cache (strictly partitioned by userId + profileId + nicheSignature + videoFormat)
  let forYouCacheKey = '';
  if (
    isForYouPerspective &&
    !params.bypassForYouCache &&
    resolvedNicheSignature &&
    effectiveTab !== 'vault'
  ) {
    forYouCacheKey = buildForYouFeedCacheKey({
      userId: userId || 'guest',
      profileId,
      nicheSignature: resolvedNicheSignature,
      perspective: params.perspective,
      tab: effectiveTab,
      nicheKey: explicitNicheKey || normalizeNicheKey(primaryNicheInput),
      sortBy: params.sortBy,
      seed: params.seed,
      keyword: params.keyword,
      minViews: params.minViews,
      maxViews: params.maxViews,
      minOutlier: params.minOutlier,
      maxOutlier: params.maxOutlier,
      minEngagement: params.minEngagement,
      maxEngagement: params.maxEngagement,
      postedWithinDays: params.postedWithinDays,
      channels: params.channels,
      targetLanguage: params.targetLanguage,
      videoFormat: selectedVideoFormat,
      limit,
      offset,
    });
    const cached = forYouFeedCache.get(forYouCacheKey);
    if (
      cached &&
      cached.nicheSignature === resolvedNicheSignature &&
      nowMs - cached.at < FOR_YOU_FEED_CACHE_TTL_MS
    ) {
      const hitMs = Math.round(performance.now() - feedStartPerf);
      return {
        ...cached.payload,
        cacheHit: true,
        timings: {
          cacheMs: hitMs,
          searchMs: 0,
          filterMs: 0,
          enrichMs: 0,
          scrapeMs: 0,
          classifyMs: 0,
          dbMs: 0,
          totalMs: hitMs,
          mode: 'cache_instant',
          wavesRun: 0,
          parallelCalls: 0,
        },
      };
    }
  }

  // Resolve per-user Supabase tables on the server (never rely on huge client query strings)
  const userDbStart = performance.now();
  const [userTrackedHandles, userVaultRecordsMap, userRadarProfile] = userId
    ? await Promise.all([
        listUserTrackedHandles(userId, deps),
        listUserVaultRecords(userId, deps),
        params.hasPreloadedRadarProfile
          ? Promise.resolve(params.preloadedRadarProfile ?? null)
          : getUserRadarProfile(userId, deps, {
              profileId,
              expectedNicheKey: explicitNicheKey || normalizeNicheKey(primaryNicheInput),
              expectedNicheSignature: resolvedNicheSignature || undefined,
            }),
      ])
    : [[], new Map<string, UserVaultRecordMeta>(), null];
  dbMs += performance.now() - userDbStart;
  const userVaultMap = new Map<string, string>();
  for (const [sc, rec] of userVaultRecordsMap.entries()) {
    userVaultMap.set(sc, rec.saved_from || 'manual');
  }

  const userTrackedSet = new Set(userTrackedHandles);

  // Resolve canonical niche_key + expanded sub-tags / saved generated_keywords from niche_sync_log
  const usingProfilePersonalization =
    !explicitNicheKey &&
    !normalizeNicheKey(primaryNicheInput) &&
    effectiveTab === 'all' &&
    !isDiscoverPerspective &&
    params.includeAllNiches !== true &&
    Boolean(userRadarProfile?.niche_key);
  const canonicalNicheKey = isDiscoverPerspective
    ? params.includeAllNiches === true
      ? ''
      : explicitNicheKey
    : explicitNicheKey ||
      normalizeNicheKey(primaryNicheInput) ||
      (usingProfilePersonalization ? userRadarProfile?.niche_key || '' : '');

  if (!resolvedNicheSignature && isForYouPerspective && (canonicalNicheKey || dnaKeywordHints.length > 0)) {
    resolvedNicheSignature = computeRadarNicheSignature({
      primaryNiche:
        primaryNicheInput ||
        (canonicalNicheKey ? canonicalNicheKey.replace(/_/g, ' ') : dnaKeywordHints[0] || ''),
      secondaryNiches: secondaryNichesClean,
      targetAudience: targetAudienceClean,
      language: params.targetLanguage,
    });
    const prevSignature = lastProfileNicheSignatureMap.get(profileScopeKey);
    if (prevSignature && prevSignature !== resolvedNicheSignature) {
      invalidateForYouFeedCache({
        userId: userId || 'guest',
        profileId,
        clearRadarProfile: true,
      });
    }
    lastProfileNicheSignatureMap.set(profileScopeKey, resolvedNicheSignature);
  }

  const profileInterestTags =
    usingProfilePersonalization || isForYouPerspective
      ? normalizeInterestTagsList(userRadarProfile?.interest_tags)
      : [];

  let nicheMatchTags: string[] = [];
  let nicheFallbackKeywords: string[] = [];
  const logKeysToQuery = Array.from(
    new Set([canonicalNicheKey, ...secondaryNicheKeys].filter(Boolean))
  ).slice(0, 4);

  const vaultShortcodes = Array.from(userVaultMap.keys());
  const isTrackedEmptyShortCircuit =
    effectiveTab === 'tracked' && Boolean(userId) && userTrackedHandles.length === 0;
  const isVaultEmptyCheck =
    effectiveTab === 'vault' && Boolean(userId) && vaultShortcodes.length === 0;

  const maxDbRowsCap =
    typeof params.maxDbRows === 'number' && Number.isFinite(params.maxDbRows) && params.maxDbRows > 0
      ? Math.min(400, Math.max(20, Math.round(params.maxDbRows)))
      : 400;
  const dbFetchLimit = Math.min(
    maxDbRowsCap,
    Math.max(canonicalNicheKey ? maxDbRowsCap : Math.min(250, maxDbRowsCap), (offset + limit) * 3)
  );

  const explicitChannels = Array.isArray(params.channels)
    ? params.channels.map((c) => normalizeInstagramHandle(c)).filter(Boolean)
    : [];
  const isDiscoveryFeedView = effectiveTab === 'all' && explicitChannels.length === 0;
  const effectiveDiscoveryMinViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews)
      ? Math.max(0, Math.round(params.minViews))
      : DEFAULT_FEED_DISCOVERY_MIN_VIEWS;

  const buildQuery = (useLegacyVaultCol: boolean) => {
    let q = supabase.from('global_reels').select('*');

    if (effectiveTab === 'tracked' && userTrackedHandles.length > 0) {
      const scopedHandles =
        explicitChannels.length > 0
          ? explicitChannels.filter((h) => userTrackedSet.has(h))
          : userTrackedHandles;
      if (scopedHandles.length > 0) {
        q = q.in('creator_handle', scopedHandles);
      } else {
        q = q.in('creator_handle', ['__none__']);
      }
    } else if (explicitChannels.length > 0) {
      q = q.in('creator_handle', explicitChannels);
    }

    if (effectiveTab === 'vault') {
      if (vaultShortcodes.length > 0) {
        q = q.in('shortcode', vaultShortcodes);
      } else {
        q = q.in('shortcode', ['__none__']);
      }
    }

    // Only apply numeric outlier filters when explicitly set (never hide niche_trend null outliers by default!)
    if (typeof params.minOutlier === 'number' && Number.isFinite(params.minOutlier)) {
      q = q.gte('outlier_score', params.minOutlier);
    }
    if (typeof params.maxOutlier === 'number' && Number.isFinite(params.maxOutlier)) {
      q = q.lte('outlier_score', params.maxOutlier);
    }
    if (isDiscoveryFeedView) {
      // Outcome 1: For All Niche Winners and Niche Trends views, ALWAYS apply views IS NOT NULL AND views > 0 AND views >= effectiveMinViews
      q = q.not('views', 'is', null).gt('views', 0);
      if (effectiveDiscoveryMinViews > 0) {
        q = q.gte('views', effectiveDiscoveryMinViews);
      }
    } else if (typeof params.minViews === 'number' && Number.isFinite(params.minViews)) {
      q = q.gte('views', Math.round(params.minViews));
    }
    if (typeof params.maxViews === 'number' && Number.isFinite(params.maxViews)) {
      q = q.lte('views', Math.round(params.maxViews));
    }
    if (typeof params.minEngagement === 'number' && Number.isFinite(params.minEngagement)) {
      q = q.gte('engagement_rate', params.minEngagement);
    }
    if (typeof params.maxEngagement === 'number' && Number.isFinite(params.maxEngagement)) {
      q = q.lte('engagement_rate', params.maxEngagement);
    }
    if (
      typeof params.postedWithinDays === 'number' &&
      Number.isFinite(params.postedWithinDays) &&
      params.postedWithinDays > 0
    ) {
      const cutoffIso = new Date(
        nowMs - params.postedWithinDays * 24 * 60 * 60 * 1000
      ).toISOString();
      q = q.gte('posted_at', cutoffIso);
    }

    const cleanKeyword = sanitizePostgrestKeyword(params.keyword);
    if (cleanKeyword) {
      q = q.or(`title.ilike.%${cleanKeyword}%,caption.ilike.%${cleanKeyword}%`);
    }

    const requestedSort = params.sortBy;
    const dbSortColumn: Exclude<ReelsFeedSortBy, 'fresh_mix'> =
      requestedSort === 'views' ||
      requestedSort === 'posted_at' ||
      requestedSort === 'engagement_rate'
        ? requestedSort
        : 'outlier_score';

    q = q.order(dbSortColumn, { ascending: false, nullsFirst: false });
    q = q.limit(requestedSort === 'fresh_mix' ? maxDbRowsCap : dbFetchLimit);

    return q;
  };

  // Strict per-user Vault isolation: NEVER fall back to global_reels.vault_saved = true
  const useLegacyVaultFallback = false;

  // Parallelize niche_sync_log (single .in query), global_creators, and global_reels in ONE round-trip
  const feedBatchDbStart = performance.now();
  const [syncLogsRows, creatorsQueryRes, preloadedReelsRes] = await Promise.all([
    logKeysToQuery.length > 0
      ? (async () => {
          try {
            const { data } = await supabase
              .from('niche_sync_log')
              .select('*')
              .in('niche_key', logKeysToQuery);
            return Array.isArray(data) ? (data as NicheSyncLogRow[]) : [];
          } catch {
            return [] as NicheSyncLogRow[];
          }
        })()
      : Promise.resolve([] as NicheSyncLogRow[]),
    supabase
      .from('global_creators')
      .select('*')
      .order('last_synced_at', { ascending: false, nullsFirst: false })
      .limit(100),
    isTrackedEmptyShortCircuit || isVaultEmptyCheck
      ? Promise.resolve(null)
      : buildQuery(useLegacyVaultFallback),
  ]);
  dbMs += performance.now() - feedBatchDbStart;

  if (logKeysToQuery.length > 0 || (isForYouPerspective && dnaKeywordHints.length > 0)) {
    const logSubTags: string[] = [];
    for (const entry of syncLogsRows) {
      if (Array.isArray(entry.sub_tags)) logSubTags.push(...entry.sub_tags);
      if (Array.isArray(entry.generated_keywords)) {
        nicheFallbackKeywords.push(...entry.generated_keywords);
      }
    }
    nicheMatchTags = buildExpandedRadarMatchTags(
      canonicalNicheKey || secondaryNicheKeys[0] || '',
      [
        ...secondaryNichesClean,
        ...secondaryNicheKeys,
        ...profileInterestTags,
        ...logSubTags,
        ...dnaKeywordHints,
      ]
    );
  }

  const creatorsData = creatorsQueryRes.data;

  const creators: GlobalCreatorRow[] = ((creatorsData || []) as GlobalCreatorRow[]).map((c) => ({
    ...c,
    display_name: c.display_name || c.full_name || c.handle,
    full_name: c.full_name || c.display_name || c.handle,
    is_tracked: userTrackedSet.has(c.handle.toLowerCase()),
  }));

  // Early short-circuits if user has 0 tracked channels or 0 vault saves on those scoped tabs
  if (isTrackedEmptyShortCircuit) {
    const totalMs = Math.round(performance.now() - feedStartPerf);
    return {
      reels: [],
      totalMatchingCount: 0,
      total_matching: 0,
      offset,
      hasMoreInDb: false,
      has_more_local: false,
      nextOffset: 0,
      unseen_remaining: 0,
      creators,
      trackedHandles: [],
      backgroundRefreshedShortcodes: [],
      backgroundRepairedThumbShortcodes: [],
      timings: {
        cacheMs: totalMs,
        searchMs: 0,
        filterMs: 0,
        enrichMs: 0,
        scrapeMs: 0,
        classifyMs: 0,
        dbMs: Math.round(dbMs),
        totalMs,
        mode: 'cache_instant',
        wavesRun: 0,
        parallelCalls: 0,
      },
    };
  }

  if (isVaultEmptyCheck) {
    // Strict per-user isolation: a user/guest with 0 saved vault reels MUST ALWAYS receive []
    const totalMs = Math.round(performance.now() - feedStartPerf);
    return {
      reels: [],
      totalMatchingCount: 0,
      total_matching: 0,
      offset,
      hasMoreInDb: false,
      has_more_local: false,
      nextOffset: 0,
      unseen_remaining: 0,
      creators,
      trackedHandles: userTrackedHandles,
      backgroundRefreshedShortcodes: [],
      backgroundRepairedThumbShortcodes: [],
      timings: {
        cacheMs: totalMs,
        searchMs: 0,
        filterMs: 0,
        enrichMs: 0,
        scrapeMs: 0,
        classifyMs: 0,
        dbMs: Math.round(dbMs),
        totalMs,
        mode: 'cache_instant',
        wavesRun: 0,
        parallelCalls: 0,
      },
    };
  }

  let reelsData: unknown[] | null = null;
  let reelsErr: { message?: string } | null = null;
  if (preloadedReelsRes) {
    reelsData = preloadedReelsRes.data as unknown[] | null;
    reelsErr = preloadedReelsRes.error as { message?: string } | null;
  } else {
    const reelsDbStart = performance.now();
    const fallbackRes = await buildQuery(useLegacyVaultFallback);
    dbMs += performance.now() - reelsDbStart;
    reelsData = fallbackRes.data as unknown[] | null;
    reelsErr = fallbackRes.error as { message?: string } | null;
  }
  if (
    reelsErr &&
    useLegacyVaultFallback &&
    String(reelsErr.message || '').toLowerCase().includes('vault_saved')
  ) {
    reelsData = [];
    reelsErr = null;
  }
  if (reelsErr) {
    throw new Error(`Supabase feed query failed: ${reelsErr.message}`);
  }

  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  const creatorNameByHandle = new Map<string, string>();
  for (const c of creators) {
    if (c.handle) {
      creatorNameByHandle.set(c.handle.toLowerCase(), c.full_name || c.display_name || '');
    }
  }

  const dbReelFilterOpts: ReelFilterOptions = {
    requireNarrativeSubstance: selectedVideoFormat !== 'cinematic_broll',
    allowVisualOnly: selectedVideoFormat === 'cinematic_broll',
  };

  let reels: GlobalReelRow[] = ((reelsData || []) as GlobalReelRow[])
    .filter((r) => {
      if (r.media_unavailable === true || unavailableMediaShortcodes.has(r.shortcode)) {
        return false;
      }
      if (isDiscoveryFeedView) {
        if (typeof r.views !== 'number' || !Number.isFinite(r.views) || r.views <= 0) {
          return false;
        }
        if (r.views < effectiveDiscoveryMinViews) return false;
      }
      // Read-time strict language, anti-meme & narrative-substance filter for VideoRadar feeds (preserves Vault / Tracked channels)
      if (effectiveTab === 'all') {
        const handleKey = normalizeInstagramHandle(r.creator_handle);
        const filterStart = performance.now();
        const qualityCheck = evaluateGlobalReelRowQuality(
          r,
          effectiveTargetLanguage,
          creatorNameByHandle.get(handleKey) || null,
          dbReelFilterOpts
        );
        filterMs += performance.now() - filterStart;
        if (!qualityCheck.allowed) {
          if (qualityCheck.category === 'off_language') {
            filteredOffLanguageCount += 1;
          } else if (qualityCheck.category === 'meme_spam') {
            filteredMemeSpamCount += 1;
          }
          return false;
        }
        const triageReadCheck = passesReadPathTriageFilter(
          {
            shortcode: r.shortcode,
            username: r.creator_handle,
            creatorFullName: creatorNameByHandle.get(handleKey) || null,
            title: r.title,
            caption: r.caption,
            transcriptSnippet: r.transcript ?? null,
            views: r.views,
            likes: r.likes,
            comments: r.comments,
            search_tags: r.search_tags,
          },
          {
            targetNichePillars: [primaryNicheInput, ...secondaryNichesClean].filter(Boolean),
            targetLanguage: effectiveTargetLanguage,
            strictNichePillarCheck: false,
          }
        );
        if (!triageReadCheck.allowed) {
          if (triageReadCheck.rejectReason === 'language_mismatch') {
            filteredOffLanguageCount += 1;
          } else if (triageReadCheck.rejectReason === 'spam_or_bait') {
            filteredMemeSpamCount += 1;
          }
          return false;
        }
      }
      return true;
    })
    .map((r) => {
      const inUserVault = userVaultMap.has(r.shortcode);
      const vaultMeta = userVaultRecordsMap.get(r.shortcode) ?? null;
      const safeViews =
        typeof r.views === 'number' && Number.isFinite(r.views) && r.views >= 0 ? r.views : null;
      const computedEng = computeEngagementRate(
        safeViews,
        Number(r.likes || 0),
        Number(r.comments || 0)
      );
      const validStoredEng =
        typeof r.engagement_rate === 'number' &&
        Number.isFinite(r.engagement_rate) &&
        r.engagement_rate > 0 &&
        r.engagement_rate <= 100
          ? r.engagement_rate
          : null;
      const engagementRate =
        validStoredEng !== null ? validStoredEng : (computedEng ?? 0);
      return {
        ...r,
        views: safeViews,
        engagement_rate: engagementRate,
        ...(!r.thumb_r2_url
          ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
          : {}),
        vault_saved: userId
          ? inUserVault || Boolean(r.vault_saved && vaultShortcodes.length === 0)
          : Boolean(r.vault_saved),
        saved_from: vaultMeta?.saved_from ?? userVaultMap.get(r.shortcode) ?? r.saved_from ?? null,
        ...(vaultMeta
          ? {
              analysis_status: vaultMeta.analysis_status ?? null,
              analysis_error: vaultMeta.analysis_error ?? null,
              analysis_started_at: vaultMeta.analysis_started_at ?? null,
              analysis_completed_at: vaultMeta.analysis_completed_at ?? null,
              vault_category: vaultMeta.vault_category ?? null,
              vault_tags: vaultMeta.vault_tags ?? null,
              dna_fingerprint: vaultMeta.dna_fingerprint ?? null,
              dna_adapt_prep_json: vaultMeta.dna_adapt_prep_json ?? null,
            }
          : {}),
      };
    });

  // Apply canonical niche_key (+ secondary niches & DNA keywords) matching
  // NOTE: On Discover, NEVER filter the feed down to Creator DNA's primaryNiche/secondaryNiches;
  // Discover uses fullDnaSignals in composeDiscoverFeedOrder to serve ~90% outside-DNA reels.
  const hasNicheFilterCriteria = Boolean(
    isDiscoverPerspective
      ? explicitNicheKey && params.includeAllNiches !== true
      : canonicalNicheKey ||
          secondaryNicheKeys.length > 0 ||
          (isForYouPerspective && dnaKeywordHints.length > 0)
  );
  if (hasNicheFilterCriteria && effectiveTab !== 'vault') {
    const tagSet = new Set(nicheMatchTags.map((t) => t.toLowerCase()));
    const rawKeywords = [
      ...nicheFallbackKeywords,
      ...(isForYouPerspective ? [primaryNicheInput, ...secondaryNichesClean, ...dnaKeywordHints] : []),
    ];
    const kwLower = Array.from(
      new Set(
        rawKeywords
          .map((k) => k.trim().toLowerCase())
          .filter((k) => k.length >= 2)
      )
    );
    const labelWordGroups: string[][] = [canonicalNicheKey, ...secondaryNicheKeys]
      .filter(Boolean)
      .map((key) =>
        key
          .split('_')
          .filter((w) => w.length >= 3 && !NICHE_LABEL_STOPWORDS.has(w))
      )
      .filter((group) => group.length > 0);

    const matched = reels.filter((r) => {
      const reelTags = Array.isArray(r.niche_tags)
        ? r.niche_tags.map((t) => String(t).toLowerCase())
        : [];
      if (reelTags.some((t) => tagSet.has(t))) return true;

      const reelKeywords = [
        ...(Array.isArray(r.trend_keywords) ? r.trend_keywords : []),
        ...(Array.isArray(r.search_tags) ? r.search_tags : []),
      ].map((k) => String(k).toLowerCase());
      if (
        reelKeywords.length > 0 &&
        kwLower.some((kw) => reelKeywords.some((rk) => rk.includes(kw) || kw.includes(rk)))
      ) {
        return true;
      }

      const haystack = `${r.title || ''} ${r.caption || ''}`.toLowerCase();
      if (kwLower.some((kw) => haystack.includes(kw))) return true;
      if (labelWordGroups.some((words) => words.every((w) => haystack.includes(w)))) return true;
      return false;
    });

    if (isForYouPerspective) {
      // STRICT For You isolation: NEVER fall back to serving unrelated/old-niche reels just to fill the page
      reels = matched;
    } else if (matched.length > 0 || !usingProfilePersonalization) {
      reels = matched;
    }
  }

  const fullDnaSignals = extractFullCreatorDnaSignals({
    primaryNiche: primaryNicheInput || userRadarProfile?.niche_label || canonicalNicheKey || '',
    secondaryNiches: secondaryNichesClean,
    targetAudience: targetAudienceClean,
    interestTags: [...profileInterestTags, ...dnaKeywordHints],
    ...(params.creatorDna || {}),
  });

  // Classify every reel's video format deterministically (<10ms for an entire batch, zero AI calls)
  const classifyStart = performance.now();
  reels = reels.map((r) => {
    const cls = classifyReelVideoFormat(r);
    return {
      ...r,
      video_format: cls.primaryFormat,
      format_source: cls.formatSource,
      format_confidence: cls.numericConfidence,
      ...(cls.secondaryFormat ? { video_format_secondary: cls.secondaryFormat } : {}),
    };
  });

  // Apply strict Video Format Filter on BOTH For You and Discover (and Tracked/Vault)
  if (selectedVideoFormat !== 'all') {
    reels = reels.filter((r) =>
      reelMatchesVideoFormat(r, selectedVideoFormat, { strictConfidence: true, allowSecondary: false })
    );
  }
  classifyMs += performance.now() - classifyStart;

  let unseenRemaining = reels.length;

  if (effectiveTab !== 'vault') {
    const impressionsByShortcode = params.preloadedImpressionsByShortcode
      ? params.preloadedImpressionsByShortcode
      : userId
        ? await listUserReelImpressions(
            supabase,
            userId,
            reels.map((r) => r.shortcode)
          )
        : new Map<string, ReelImpressionRecord>();

    if (impressionsByShortcode.size > 0) {
      reels = reels.filter((r) => impressionsByShortcode.get(r.shortcode)?.interaction !== 'skipped');
    }

    if (params.sortBy === 'fresh_mix') {
      if (isForYouPerspective) {
        const forYouResult = buildForYouPersonalizationOrder({
          reels,
          impressionsByShortcode,
          nicheKey: canonicalNicheKey || userRadarProfile?.niche_key || null,
          interestTags: [
            ...profileInterestTags,
            ...nicheMatchTags,
            ...secondaryNichesClean,
            ...dnaKeywordHints,
            ...fullDnaSignals.occupationsSkills,
            ...fullDnaSignals.brandVoices,
            ...fullDnaSignals.contentPillars,
          ],
          nicheKeywords: [
            ...nicheFallbackKeywords,
            ...(primaryNicheInput ? [primaryNicheInput] : []),
            ...secondaryNichesClean,
            ...(targetAudienceClean ? [targetAudienceClean] : []),
            ...(userRadarProfile?.niche_label ? [userRadarProfile.niche_label] : []),
            ...(userRadarProfile?.voice_summary ? [userRadarProfile.voice_summary] : []),
            ...fullDnaSignals.subNiches,
            ...fullDnaSignals.businessModels,
            ...fullDnaSignals.filmingStyle,
          ],
          trackedHandles: userTrackedSet,
          seed: params.seed || 'default-session',
          nowMs,
        });
        reels = forYouResult.orderedReels;
        unseenRemaining = forYouResult.unseenRemaining;
      } else if (isDiscoverPerspective) {
        const seenShortcodes = new Set<string>();
        for (const [code, imp] of impressionsByShortcode.entries()) {
          const lastMs = Date.parse(imp.last_seen_at);
          if (Number.isFinite(lastMs) && nowMs - lastMs <= 14 * 24 * 60 * 60 * 1000) {
            seenShortcodes.add(code);
          }
        }
        const discoverResult = composeDiscoverFeedOrder({
          reels,
          dna: fullDnaSignals,
          selectedFormat: selectedVideoFormat,
          seenShortcodes,
          seed: params.seed || 'default-session',
        });
        reels = discoverResult.ordered;
        unseenRemaining = reels.filter((r) => !seenShortcodes.has(r.shortcode)).length;
      } else {
        const freshMixResult = buildFreshMixOrder({
          reels,
          impressionsByShortcode,
          seed: params.seed || 'default-session',
          nowMs,
        });
        reels = freshMixResult.orderedReels;
        unseenRemaining = freshMixResult.unseenRemaining;
      }
    } else {
      if (isDiscoverPerspective) {
        const discoverResult = composeDiscoverFeedOrder({
          reels,
          dna: fullDnaSignals,
          selectedFormat: selectedVideoFormat,
          seed: params.seed || 'default-session',
        });
        reels = discoverResult.ordered;
      }
      if (impressionsByShortcode.size > 0) {
        unseenRemaining = reels.filter((r) => {
          const imp = impressionsByShortcode.get(r.shortcode);
          if (!imp) return true;
          const lastMs = Date.parse(imp.last_seen_at);
          return !Number.isFinite(lastMs) || nowMs - lastMs > 14 * 24 * 60 * 60 * 1000;
        }).length;
      }
    }
  }

  if (params.sortBy && params.sortBy !== 'fresh_mix') {
    reels = sortSearchReels({
      reels,
      sort: params.sortBy,
    });
  }

  // Interleave creator handles (max 1 card per creator per 4-card window when other creators exist)
  // on discovery feeds without explicit channel scoping.
  if (effectiveTab === 'all' && explicitChannels.length === 0 && reels.length > 1) {
    reels = interleaveCreatorsWindow(reels, 4);
  }

  const totalMatchingCount = reels.length;
  const pagedReels = reels.slice(offset, offset + limit);
  const nextOffset = offset + pagedReels.length;
  const hasMoreInDb = nextOffset < totalMatchingCount;
  let adaptingPullTriggered = false;

  // Non-blocking, credit-capped unseen pool rotation ONLY when explicitly opted-in by HTTP GET /api/reels/feed
  if (
    params.allowBackgroundUnseenRotation === true &&
    !deps?.skipBackgroundWorkers &&
    (params.sortBy === 'fresh_mix' || isForYouPerspective || isDiscoverPerspective) &&
    effectiveTab === 'all' &&
    unseenRemaining < 12 &&
    hasAnyIgProviderConfigured(deps?.env ?? process.env)
  ) {
    const rotationScopeSuffix = `${
      isDiscoverPerspective
        ? 'discover_cross_niche'
        : resolvedNicheSignature || canonicalNicheKey || 'global_discovery'
    }:${selectedVideoFormat}`;
    const rotationKey = `${profileId}:${rotationScopeSuffix}`;
    const lastTriggered = recentUnseenRotationTriggers.get(rotationKey) || 0;
    const bootstrapLockKey = isDiscoverPerspective
      ? `discover_cross_niche_${selectedVideoFormat}`
      : `${canonicalNicheKey || 'viral_reels'}_${selectedVideoFormat}`;
    if (nowMs - lastTriggered > 5 * 60 * 1000 && !inFlightBootstraps.has(bootstrapLockKey)) {
      recentUnseenRotationTriggers.set(rotationKey, nowMs);
      adaptingPullTriggered = true;
      const effectiveLabel =
        primaryNicheInput ||
        userRadarProfile?.niche_label ||
        (canonicalNicheKey ? canonicalNicheKey.replace(/_/g, ' ') : 'viral reels');
      void runHighViewNicheDiscoveryBatch(
        {
          nicheLabel: effectiveLabel,
          nicheKey: isDiscoverPerspective ? 'discover_cross_niche' : canonicalNicheKey || 'viral_reels',
          perspective: params.perspective,
          videoFormat: selectedVideoFormat,
          creatorDna: params.creatorDna,
          interestTags: [
            ...(userRadarProfile?.interest_tags || []),
            ...secondaryNichesClean,
            ...dnaKeywordHints,
          ],
          minViews: effectiveDiscoveryMinViews,
          maxApiCalls: 3,
          targetFillReels: 12,
          requireUnseenForNiche: true,
          updateScoutTimestamp: false,
          targetLanguage: effectiveTargetLanguage,
        },
        { ...deps, skipBackgroundWorkers: true }
      ).catch((err) => {
        console.warn(
          `[FreshMixRotation] Background unseen rotation warning for ${rotationKey}:`,
          err instanceof Error ? err.message : err
        );
      });
    }
  }

  // Trim heavy detail-only fields (transcript, full ai_breakdown) on Vault list cards to keep payloads lean
  const responseReels =
    effectiveTab === 'vault'
      ? pagedReels.map((r) => ({
          ...r,
          transcript: null,
          ai_breakdown: null,
        }))
      : pagedReels;

  const totalFeedMs = Math.round(performance.now() - feedStartPerf);
  const responsePayload: QueryReelsFeedResult = {
    reels: responseReels,
    totalMatchingCount,
    total_matching: totalMatchingCount,
    offset,
    hasMoreInDb,
    has_more_local: hasMoreInDb,
    nextOffset,
    unseen_remaining: unseenRemaining,
    creators,
    trackedHandles: userTrackedHandles,
    backgroundRefreshedShortcodes: [],
    backgroundRepairedThumbShortcodes: [],
    ...(resolvedNicheSignature ? { nicheSignature: resolvedNicheSignature } : {}),
    cacheHit: false,
    ...(adaptingPullTriggered ? { adaptingPullTriggered: true } : {}),
    filteredOffLanguageCount,
    filteredMemeSpamCount,
    timings: {
      cacheMs: totalFeedMs,
      searchMs: 0,
      filterMs: Math.round(filterMs),
      enrichMs: 0,
      scrapeMs: 0,
      classifyMs: Math.round(classifyMs),
      dbMs: Math.round(dbMs),
      totalMs: totalFeedMs,
      mode: 'cache_instant',
      wavesRun: 0,
      parallelCalls: 0,
    },
  };

  if (
    isForYouPerspective &&
    forYouCacheKey &&
    resolvedNicheSignature &&
    effectiveTab !== 'vault' &&
    (!adaptingPullTriggered || pagedReels.length > 0)
  ) {
    forYouFeedCache.set(forYouCacheKey, {
      at: nowMs,
      userId: userId || 'guest',
      profileId,
      nicheSignature: resolvedNicheSignature,
      payload: responsePayload,
    });
    if (forYouFeedCache.size > FOR_YOU_FEED_CACHE_MAX_ENTRIES) {
      const oldestKey = forYouFeedCache.keys().next().value;
      if (oldestKey) forYouFeedCache.delete(oldestKey);
    }
  }

  return responsePayload;
}

/**
 * Fetches the best Outlier Winner for the Start Page banner directly from Supabase `global_reels`.
 * STRICT PERSONAL-HANDLE RULE (Outcome 2):
 * - Filters strictly to `creator_handle === myNormalizedInstagramHandle`.
 * - NEVER falls back to global VideoRadar Reels, tracked competitor handles, or other creators' Vault Reels!
 * - If the user has not linked/synced their own Instagram handle (or has 0 synced personal Reels),
 *   returns `{ reel: null, creator: null, source: null, ownHandle }` so the Start Page displays the personal connect CTA.
 */
export async function getDashboardOutlierWinner(
  params: { userId?: string | null; ownHandle?: string | null },
  deps?: ReelsServiceDependencies
): Promise<{
  reel: GlobalReelRow | null;
  creator: GlobalCreatorRow | null;
  source: 'own_handle' | null;
  ownHandle: string | null;
}> {
  const supabase = requireSupabase(deps);
  const ownHandle = normalizeInstagramHandle(params.ownHandle);

  if (!ownHandle) {
    return { reel: null, creator: null, source: null, ownHandle: null };
  }

  const { data } = await supabase
    .from('global_reels')
    .select('*')
    .eq('creator_handle', ownHandle)
    .order('outlier_score', { ascending: false, nullsFirst: false })
    .limit(15);

  const personalRows = ((data || []) as GlobalReelRow[]).filter(
    (r) =>
      normalizeInstagramHandle(r.creator_handle) === ownHandle &&
      r.media_unavailable !== true &&
      !unavailableMediaShortcodes.has(r.shortcode)
  );

  if (personalRows.length === 0) {
    return { reel: null, creator: null, source: null, ownHandle };
  }

  const sorted = [...personalRows].sort((a, b) => {
    const ao = a.outlier_score ?? 0;
    const bo = b.outlier_score ?? 0;
    if (bo !== ao) return bo - ao;
    return (b.views || 0) - (a.views || 0);
  });
  const best = sorted[0];

  let creator: GlobalCreatorRow | null = null;
  const { data: creatorRaw } = await supabase
    .from('global_creators')
    .select('*')
    .eq('handle', ownHandle)
    .maybeSingle();
  creator = (creatorRaw as GlobalCreatorRow | null) ?? null;

  return {
    reel: {
      ...best,
      ...(!best.thumb_r2_url
        ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(best.shortcode)}/thumb` }
        : {}),
    },
    creator,
    source: 'own_handle',
    ownHandle,
  };
}

export interface ListTrackedCreatorsOptions {
  limit?: number;
  offset?: number;
  includeEmpty?: boolean;
}

export async function listTrackedCreators(
  userId?: string | null,
  deps?: ReelsServiceDependencies,
  options?: ListTrackedCreatorsOptions
): Promise<GlobalCreatorRow[]> {
  const supabase = requireSupabase(deps);
  const limit = Math.max(1, Math.min(100, Math.round(options?.limit ?? 30)));
  const offset = Math.max(0, Math.round(options?.offset ?? 0));
  const includeEmpty = Boolean(options?.includeEmpty);

  const [creatorsRes, trackedHandles] = await Promise.all([
    supabase
      .from('global_creators')
      .select('*')
      .order('last_synced_at', { ascending: false, nullsFirst: false })
      .limit(250),
    userId ? listUserTrackedHandles(userId, deps) : Promise.resolve([]),
  ]);
  if (creatorsRes.error) {
    throw new Error(`Failed to list tracked creators: ${creatorsRes.error.message}`);
  }
  const trackedSet = new Set(trackedHandles);
  const mapped = ((creatorsRes.data || []) as GlobalCreatorRow[]).map((c) => ({
    ...c,
    display_name: c.display_name || c.full_name || c.handle,
    full_name: c.full_name || c.display_name || c.handle,
    is_tracked: trackedSet.has(c.handle.toLowerCase()),
  }));

  const filtered = includeEmpty
    ? mapped
    : mapped.filter((c) => {
        if (c.is_tracked) return true;
        const raw = c as unknown as Record<string, unknown>;
        const followers = Number(c.followers_count ?? raw.followers ?? 0);
        const medianViews = Number(c.median_views ?? 0);
        const avgViews = Number(raw.avg_views ?? 0);
        const reelsCount = Number(raw.reels_count ?? 0);
        return followers > 0 || medianViews > 0 || avgViews > 0 || reelsCount > 0;
      });

  // Sort explicitly tracked creators first, then by followers/recency
  filtered.sort((a, b) => {
    if (Boolean(a.is_tracked) !== Boolean(b.is_tracked)) {
      return a.is_tracked ? -1 : 1;
    }
    const fa = Number(a.followers_count ?? (a as unknown as Record<string, unknown>).followers ?? 0);
    const fb = Number(b.followers_count ?? (b as unknown as Record<string, unknown>).followers ?? 0);
    return fb - fa;
  });

  return filtered.slice(offset, offset + limit);
}

export async function toggleReelVaultSaved(
  rawShortcode: string,
  saved: boolean,
  deps?: ReelsServiceDependencies & { userId?: string | null; savedFrom?: string }
): Promise<GlobalReelRow | null> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }
  const userId = (deps?.userId || '').trim();
  if (saved) {
    const res = await saveUserVaultReel(
      { userId, shortcode, savedFrom: deps?.savedFrom || 'manual' },
      deps
    );
    return res.reel;
  }
  await removeUserVaultReel({ userId, shortcode }, deps);
  const supabase = requireSupabase(deps);
  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  const existing = existingRaw as GlobalReelRow | null;
  if (!existing) return null;
  if (!userId) {
    const [updated] = await safeMergeUpsertReels(supabase, [{ shortcode, vault_saved: false }]);
    return updated;
  }
  return { ...existing, vault_saved: false };
}

/**
 * Fetches and stores the spoken transcript for a Reel via ScrapeCreators
 * `/v2/instagram/media/transcript` when `transcript` is empty.
 */
export async function ensureReelTranscript(
  rawShortcode: string,
  deps?: ReelsServiceDependencies
): Promise<{ transcript: string; cached: boolean; reel: GlobalReelRow | null }> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }
  const supabase = requireSupabase(deps);
  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();

  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  const existing = existingRaw as GlobalReelRow | null;

  if (existing?.transcript && existing.transcript.trim().length > 0) {
    return {
      transcript: existing.transcript.trim(),
      cached: true,
      reel: existing,
    };
  }

  const permalink = existing?.permalink || buildCanonicalReelPermalink(shortcode);
  const payload = await fetchScrapeCreatorsJson(
    `/v2/instagram/media/transcript?url=${encodeURIComponent(permalink)}`,
    deps
  );

  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  let transcriptText = '';

  if (typeof root.transcript === 'string') {
    transcriptText = root.transcript.trim();
  } else if (Array.isArray(root.transcripts) && root.transcripts.length > 0) {
    transcriptText = root.transcripts
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          return String(obj.text || obj.transcript || '').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join(' ')
      .trim();
  } else if (typeof root.text === 'string') {
    transcriptText = root.text.trim();
  } else if (root.data && typeof root.data === 'object') {
    const dataObj = root.data as Record<string, unknown>;
    if (typeof dataObj.transcript === 'string') {
      transcriptText = dataObj.transcript.trim();
    } else if (typeof dataObj.text === 'string') {
      transcriptText = dataObj.text.trim();
    }
  }

  if (transcriptText) {
    const incomingPatch: Partial<GlobalReelRow> & { shortcode: string } = existing
      ? { shortcode, permalink, transcript: transcriptText, updated_at: nowIso }
      : {
          shortcode,
          permalink,
          creator_handle: 'unknown',
          title: deriveHumanReadableReelTitle(null, null, shortcode),
          views: 0,
          likes: 0,
          comments: 0,
          transcript: transcriptText,
          updated_at: nowIso,
        };
    try {
      const [updated] = await safeMergeUpsertReels(
        supabase,
        [incomingPatch],
        { nowIso }
      );
      return {
        transcript: transcriptText,
        cached: false,
        reel: updated ?? existing,
      };
    } catch (persistErr) {
      // Fallback bare upsert for uninserted reels in case optional/metric columns differ
      try {
        const { data: fallbackUpserted, error: fallbackErr } = await supabase
          .from('global_reels')
          .upsert(
            {
              shortcode,
              permalink,
              creator_handle: existing?.creator_handle || 'unknown',
              title: existing?.title || deriveHumanReadableReelTitle(null, null, shortcode),
              transcript: transcriptText,
              updated_at: nowIso,
            },
            { onConflict: 'shortcode' }
          )
          .select('*')
          .maybeSingle();
        if (!fallbackErr && fallbackUpserted) {
          return {
            transcript: transcriptText,
            cached: false,
            reel: fallbackUpserted as GlobalReelRow,
          };
        }
      } catch {
        // Ignore fallback error and warn below
      }
      console.warn(
        `[ensureReelTranscript] Could not persist transcript cache for ${shortcode}:`,
        persistErr instanceof Error ? persistErr.message : persistErr
      );
    }
  }

  return {
    transcript: transcriptText,
    cached: false,
    reel: existing,
  };
}

export interface FreshFirstVideoRadarFeedParams {
  userId?: string | null;
  profileId?: string | null;
  perspective: 'for_you' | 'discover';
  videoFormat?: VideoRadarFormatFilter;
  creatorDna?: CreatorDnaRadarInput | null;
  nicheKey?: string | null;
  nicheLabel?: string | null;
  primaryNiche?: string | null;
  secondaryNiches?: string[];
  targetAudience?: string | null;
  dnaKeywords?: string[];
  minViews?: number;
  postedWithinDays?: number;
  keyword?: string;
  sortBy?: ReelsFeedSortBy;
  page?: number;
  batchSize?: number;
  excludeIds?: string[];
  excludeShortcodes?: string[];
  freshPull?: boolean;
  sessionSeed?: string;
  nicheSignature?: string;
  targetLanguage?: string;
}

export interface FreshFirstVideoRadarFeedResult {
  reels: GlobalReelRow[];
  liveNewShortcodes: string[];
  composition: VideoRadarFeedComposition;
  timings: VideoRadarFeedTimings;
  total_matching: number;
  has_more_local: boolean;
  addedCount: number;
  newly_added_count: number;
  exhausted: boolean;
  hasMore: boolean;
  page: number;
  nextPage: number | null;
  creditsUsed: number;
  discardedLowViewCount: number;
  rawFetchedCount: number;
  filteredOutCount: number;
  cacheCount: number;
  liveCount: number;
  queriesTried: string[];
  remainingQueries: number;
  keysExhausted: boolean;
  keyExhausted?: boolean;
  rateLimited?: boolean;
  keyError?: string;
  activeFormatFilter: VideoRadarFormatFilter;
}

/**
 * Interleaves fresh brand-new live reels in Slots #1..#3 with up to 1-2 unseen low-exposure
 * DB reels placed lower down (Slots #5 and #9) so the user immediately sees brand-new live reels.
 */
function interleaveFreshLiveFirst(
  freshLiveReels: GlobalReelRow[],
  dbRecycledReels: GlobalReelRow[]
): GlobalReelRow[] {
  if (dbRecycledReels.length === 0) return [...freshLiveReels];
  if (freshLiveReels.length === 0) return [...dbRecycledReels];

  const ordered: GlobalReelRow[] = [];
  let liveIdx = 0;
  let dbIdx = 0;
  // Insert DB reels at 0-based indices 4 (Slot #5) and 8 (Slot #9)
  const dbTargetSlots = new Set([4, 8]);
  const totalLen = freshLiveReels.length + dbRecycledReels.length;

  for (let slot = 0; slot < totalLen; slot += 1) {
    if (dbTargetSlots.has(slot) && dbIdx < dbRecycledReels.length && liveIdx >= 3) {
      ordered.push(dbRecycledReels[dbIdx++]);
    } else if (liveIdx < freshLiveReels.length) {
      ordered.push(freshLiveReels[liveIdx++]);
    } else if (dbIdx < dbRecycledReels.length) {
      ordered.push(dbRecycledReels[dbIdx++]);
    }
  }
  return ordered;
}

/**
 * Fresh-First VideoRadar Feed Orchestrator (powers BOTH Page-1 `POST /api/reels/feed` AND
 * `POST /api/reels/load-more` for `For You` and `Discover`):
 * - Hard 10–20% DB cap from Page 1 onward (>= 80–90% genuinely fresh brand-new live reels).
 * - Fresh live reels placed first (Slots #1..#3, `firstSlotSource: 'live_new'`); <= 2 unseen DB reels at Slots #5/#9.
 * - Hard anti-repeat across refreshes/tabs/accounts (`user_seen_videos` + `user_reel_impressions` + server memory + client `excludeIds`).
 * - Strict Discover Non-DNA exclusion on BOTH DB slice and live reels.
 * - Graceful DB fallback (>20% DB) ONLY when ALL ScrapeCreators keys are genuinely exhausted (`keysExhausted: true`).
 */
export async function fetchFreshFirstVideoRadarFeed(
  params: FreshFirstVideoRadarFeedParams,
  deps?: ReelsServiceDependencies
): Promise<FreshFirstVideoRadarFeedResult> {
  const fnStartPerf = performance.now();
  const supabase = requireSupabase(deps);
  const env = deps?.env ?? process.env;
  const nowMs = (deps?.nowMs ?? Date.now)();
  const userId = String(params.userId || '').trim() || 'guest';
  const effectivePerspective = params.perspective === 'discover' ? 'discover' : 'for_you';
  const selectedFormat = normalizeVideoRadarFormat(params.videoFormat);
  const rawPage =
    typeof params.page === 'number' && Number.isFinite(params.page)
      ? Math.min(11, Math.max(1, Math.round(params.page)))
      : 1;
  const batchSize =
    typeof params.batchSize === 'number' && Number.isFinite(params.batchSize)
      ? Math.min(24, Math.max(6, Math.round(params.batchSize)))
      : 12;
  const effectiveMinViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews >= 0
      ? Math.max(0, Math.round(params.minViews))
      : DEFAULT_DISCOVERY_MIN_VIEWS;
  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);

  const mergedRawExcludeIds = normalizeExcludeVideoIds(
    [...(params.excludeIds || []), ...(params.excludeShortcodes || [])],
    VIDEO_RADAR_SEEN_MAX_IDS
  );

  // Phase A: Resolve radar profile + persistent seen ID set (plus impressions) in parallel (~10-20ms)
  const prepStartPerf = performance.now();
  const [profile, seenAndImpressions] = await Promise.all([
    userId && userId !== 'guest'
      ? getUserRadarProfile(userId, deps, {
          profileId: params.profileId || undefined,
          expectedNicheSignature: params.nicheSignature || undefined,
        }).catch(() => null)
      : Promise.resolve(null),
    loadUserSeenVideoIdsWithImpressions(supabase, userId, mergedRawExcludeIds, nowMs),
  ]);
  const { seenCanonicalSet, impressionsMap: preloadedImpressionsByShortcode } = seenAndImpressions;

  const rawNicheLabel = String(
    params.nicheLabel || params.primaryNiche || params.nicheKey || ''
  ).trim();
  const explicitNicheKey = normalizeNicheKey(params.nicheKey || rawNicheLabel);
  const effectiveNicheLabel =
    rawNicheLabel || profile?.niche_label || explicitNicheKey.replace(/_/g, ' ') || 'viral reels';
  const canonicalNicheKey =
    effectivePerspective === 'discover'
      ? 'discover_cross_niche'
      : explicitNicheKey || normalizeNicheKey(effectiveNicheLabel) || 'creator_content';

  const effectiveCreatorDna: CreatorDnaRadarInput | null = params.creatorDna
    ? params.creatorDna
    : params.primaryNiche || params.secondaryNiches?.length || params.dnaKeywords?.length
      ? {
          primaryNiche: params.primaryNiche || effectiveNicheLabel,
          secondaryNiches: params.secondaryNiches || [],
          targetAudience: params.targetAudience || undefined,
          interestTags: params.dnaKeywords || [],
        }
      : null;

  const normalizedDna = extractFullCreatorDnaSignals({
    primaryNiche: effectiveCreatorDna?.primaryNiche || effectiveNicheLabel,
    interestTags: profile?.interest_tags || [],
    ...(effectiveCreatorDna || {}),
  });

  // Phase B: Run parallel Wave 1/2 live ScrapeCreators fetch + small unseen DB candidate slice simultaneously
  const targetLiveCount = Math.max(8, Math.ceil(batchSize * 0.85));
  const entropyScopeKey = `${userId}:${effectivePerspective}:${canonicalNicheKey}:${selectedFormat}`;

  const dbSlicePromise = (async () => {
    const dbStart = performance.now();
    try {
      const dbFeed = await queryReelsFeed(
        {
          userId,
          profileId: params.profileId || undefined,
          nicheSignature: params.nicheSignature,
          tab: 'all',
          perspective: effectivePerspective,
          videoFormat: selectedFormat,
          creatorDna: effectiveCreatorDna,
          primaryNiche: params.primaryNiche || undefined,
          secondaryNiches: params.secondaryNiches,
          targetAudience: params.targetAudience || undefined,
          nicheKey: effectivePerspective === 'discover' ? undefined : canonicalNicheKey,
          dnaKeywords: params.dnaKeywords,
          includeAllNiches: effectivePerspective === 'discover',
          minViews: effectiveMinViews,
          postedWithinDays: params.postedWithinDays,
          keyword: params.keyword,
          sortBy: params.sortBy || 'fresh_mix',
          targetLanguage: effectiveTargetLanguage,
          allowBackgroundUnseenRotation: false,
          limit: 30,
          maxDbRows: 80,
          preloadedRadarProfile: profile,
          hasPreloadedRadarProfile: true,
          preloadedImpressionsByShortcode,
        },
        deps
      );
      const rawDbReels = dbFeed?.reels || [];
      let dbExcludedSeen = 0;
      const unseenDb: GlobalReelRow[] = [];
      for (const reel of rawDbReels) {
        const keys = extractCanonicalVideoIdKeys(reel);
        if (keys.some((k) => seenCanonicalSet.has(k))) {
          dbExcludedSeen += 1;
          continue;
        }
        // Strict Discover Non-DNA guard on DB recycled slice: NEVER leak Creator DNA DB reels into Discover
        if (effectivePerspective === 'discover' && isReelInCreatorPrimaryDna(reel, normalizedDna)) {
          continue;
        }
        unseenDb.push(reel);
      }
      return {
        reels: unseenDb,
        excludedSeen: dbExcludedSeen,
        filteredOffLanguageCount: dbFeed?.filteredOffLanguageCount ?? 0,
        filteredMemeSpamCount: dbFeed?.filteredMemeSpamCount ?? 0,
        cacheMs: Math.round(performance.now() - dbStart),
        filterMs: dbFeed?.timings?.filterMs ?? 0,
        classifyMs: dbFeed?.timings?.classifyMs ?? 0,
        dbMs: dbFeed?.timings?.dbMs ?? Math.round(performance.now() - dbStart),
      };
    } catch {
      return {
        reels: [] as GlobalReelRow[],
        excludedSeen: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        cacheMs: Math.round(performance.now() - dbStart),
        filterMs: 0,
        classifyMs: 0,
        dbMs: 0,
      };
    }
  })();

  const liveBatchPromise = (async (): Promise<{
    liveBatchRes: HighViewDiscoveryBatchResult | null;
    liveKeyError:
      | AllScrapeCreatorsKeysExhaustedError
      | AllScrapeCreatorsKeysRateLimitedError
      | AllIgProvidersExhaustedError
      | ScrapeCreatorsNotConfiguredError
      | null;
  }> => {
    if (!hasAnyIgProviderConfigured(env)) {
      return { liveBatchRes: null, liveKeyError: new ScrapeCreatorsNotConfiguredError() };
    }
    try {
      const batchResult = await runHighViewNicheDiscoveryBatch(
        {
          nicheLabel: effectiveNicheLabel,
          nicheKey: canonicalNicheKey,
          perspective: effectivePerspective,
          videoFormat: selectedFormat,
          creatorDna: effectiveCreatorDna,
          interestTags: profile?.interest_tags || [],
          minViews: effectiveMinViews,
          maxApiCalls: MAX_DISCOVERY_API_CALLS_PER_BATCH,
          targetFillReels: targetLiveCount,
          requireUnseenForNiche: true,
          excludeAllExistingDbShortcodes: true,
          excludeShortcodes: mergedRawExcludeIds,
          canonicalExcludeSet: seenCanonicalSet,
          entropyScopeKey,
          sessionSeed: params.sessionSeed || `${nowMs}`,
          freshPull: Boolean(params.freshPull),
          updateScoutTimestamp: false,
          page: rawPage,
          targetLanguage: effectiveTargetLanguage,
          userId,
          profileId: params.profileId || undefined,
        },
        deps
      );
      return { liveBatchRes: batchResult, liveKeyError: null };
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        return { liveBatchRes: null, liveKeyError: err };
      }
      throw err;
    }
  })();

  const [dbSlice, liveOutcome] = await Promise.all([dbSlicePromise, liveBatchPromise]);
  const { liveBatchRes, liveKeyError } = liveOutcome;
  const prepMs = Math.round(performance.now() - prepStartPerf);

  const postClassifyStart = performance.now();
  const rawLiveReels = liveBatchRes?.reels || [];
  let postExcludedSeen = 0;

  // Format-classify + hard-exclude any seen IDs from live reels
  const formattedLive = rawLiveReels
    .map((r) => {
      const cls = r.video_format
        ? { primaryFormat: r.video_format, secondaryFormat: r.video_format_secondary }
        : classifyReelVideoFormat(r);
      return {
        ...r,
        video_format: cls.primaryFormat,
        ...(cls.secondaryFormat ? { video_format_secondary: cls.secondaryFormat } : {}),
        ...(!r.thumb_r2_url
          ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
          : {}),
      };
    })
    .filter((r) => {
      const keys = extractCanonicalVideoIdKeys(r);
      if (keys.some((k) => seenCanonicalSet.has(k))) {
        postExcludedSeen += 1;
        return false;
      }
      if (selectedFormat !== 'all' && !reelMatchesVideoFormat(r, selectedFormat)) {
        return false;
      }
      if (params.keyword && params.keyword.trim()) {
        const kw = params.keyword.trim().toLowerCase();
        const hay = `${r.title || ''} ${r.caption || ''} ${r.creator_handle || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

  // For Discover, apply strict ~90% outside-DNA / ~10% adjacent ordering on live reels too
  const orderedLive =
    effectivePerspective === 'discover'
      ? composeDiscoverFeedOrder({
          reels: formattedLive,
          dna: normalizedDna,
          selectedFormat,
          excludeCanonicalIds: seenCanonicalSet,
          seed: params.sessionSeed || `discover-${nowMs}`,
        }).ordered
      : formattedLive;

  // Deduplicate fresh live reels by canonical ID
  const dedupedLive: GlobalReelRow[] = [];
  const emittedKeys = new Set<string>();
  for (const r of orderedLive) {
    const keys = extractCanonicalVideoIdKeys(r);
    if (keys.some((k) => emittedKeys.has(k))) continue;
    for (const k of keys) emittedKeys.add(k);
    dedupedLive.push(r);
    if (dedupedLive.length >= batchSize) break;
  }
  const postClassifyMs = performance.now() - postClassifyStart;

  const isKeysExhausted =
    liveKeyError instanceof AllScrapeCreatorsKeysExhaustedError ||
    liveKeyError instanceof AllIgProvidersExhaustedError ||
    Boolean(liveBatchRes?.keysExhausted);
  const isRateLimited =
    liveKeyError instanceof AllScrapeCreatorsKeysRateLimitedError ||
    Boolean(liveBatchRes?.rateLimited);

  // Deduplicate unseen DB candidates against fresh live reels
  const uniqueUnseenDb: GlobalReelRow[] = [];
  for (const r of dbSlice.reels) {
    const keys = extractCanonicalVideoIdKeys(r);
    if (keys.some((k) => emittedKeys.has(k) || seenCanonicalSet.has(k))) continue;
    uniqueUnseenDb.push(r);
  }

  let freshLiveUsed: GlobalReelRow[] = [];
  let dbRecycledUsed: GlobalReelRow[] = [];
  let finalReels: GlobalReelRow[] = [];
  let firstSlotSource: 'live_new' | 'db_fallback' = 'live_new';

  if (dedupedLive.length > 0) {
    // HARD 10–20% DB CAP: db / (live + db) <= 0.20  <=>  db <= Math.floor(live / 4), capped at 2
    const maxDbForRatio = Math.min(2, Math.floor(dedupedLive.length / 4));
    const maxDbForBatch = Math.max(0, Math.min(maxDbForRatio, uniqueUnseenDb.length));
    const liveCap = Math.min(dedupedLive.length, Math.max(1, batchSize - maxDbForBatch));
    freshLiveUsed = dedupedLive.slice(0, liveCap);
    // Re-clamp DB count against final freshLiveUsed so dbRatioPercent is ALWAYS <= 20%
    const clampedDbCount = Math.min(
      maxDbForBatch,
      Math.floor(freshLiveUsed.length / 4)
    );
    dbRecycledUsed = uniqueUnseenDb.slice(0, clampedDbCount);
    finalReels = interleaveFreshLiveFirst(freshLiveUsed, dbRecycledUsed);
    firstSlotSource = 'live_new';
  } else if (isKeysExhausted || isRateLimited || liveKeyError) {
    // GRACEFUL DB FALLBACK WHEN ALL SCRAPECREATORS KEYS ARE EXHAUSTED, RATE-LIMITED (429), OR UNCONFIGURED
    if (uniqueUnseenDb.length === 0 && liveKeyError) {
      throw liveKeyError;
    }
    dbRecycledUsed = uniqueUnseenDb.slice(0, batchSize);
    finalReels = [...dbRecycledUsed];
    firstSlotSource = 'db_fallback';
  } else {
    // Keys are active & healthy, yet strict live filter returned 0 — never exceed 20% DB cap
    finalReels = [];
    firstSlotSource = 'db_fallback';
  }

  // Immediately record all delivered video IDs as seen so the very next refresh NEVER repeats them
  if (finalReels.length > 0) {
    recordUserSeenVideoIds(supabase, userId, finalReels, nowMs, Boolean(deps?.skipBackgroundWorkers));
  }

  const totalReturned = finalReels.length;
  const freshLiveNewCount = freshLiveUsed.length;
  const dbRecycledCount = dbRecycledUsed.length;
  const dbRatioPercent =
    totalReturned > 0 ? Math.round((dbRecycledCount / totalReturned) * 100) : 0;
  const totalExcludedSeenCount =
    (liveBatchRes?.excludedSeenCount ?? 0) + dbSlice.excludedSeen + postExcludedSeen;
  const excludedAlreadyInDbCount = liveBatchRes?.excludedAlreadyInDbCount ?? 0;

  const filteredOffLanguageCount =
    (liveBatchRes?.filteredOffLanguageCount ?? 0) + dbSlice.filteredOffLanguageCount;
  const filteredMemeSpamCount =
    (liveBatchRes?.filteredMemeSpamCount ?? 0) + dbSlice.filteredMemeSpamCount;

  const composition: VideoRadarFeedComposition = {
    totalReturned,
    freshLiveNewCount,
    dbRecycledCount,
    dbRatioPercent,
    excludedSeenCount: totalExcludedSeenCount,
    excludedAlreadyInDbCount,
    filteredOffLanguageCount,
    filteredMemeSpamCount,
    firstSlotSource,
    queriesUsed: liveBatchRes?.queriesTried || [],
  };

  const hasMore =
    !isKeysExhausted &&
    !isRateLimited &&
    ((liveBatchRes?.remainingQueries ?? 0) > 0 || Boolean(liveBatchRes?.hasMore) || freshLiveNewCount > 0);
  const exhausted = !hasMore;
  const nextPage = exhausted ? null : rawPage >= 11 ? 1 : rawPage + 1;
  const mode: VideoRadarFeedTimingMode =
    freshLiveNewCount > 0 && dbRecycledCount > 0
      ? 'cache_plus_live'
      : freshLiveNewCount > 0
        ? 'live_parallel'
        : 'cache_instant';

  const searchMs = liveBatchRes?.timings?.searchMs ?? liveBatchRes?.timings?.scrapeMs ?? 0;
  const totalFilterMs = Math.round(
    dbSlice.filterMs + (liveBatchRes?.timings?.filterMs ?? 0)
  );
  const timings: VideoRadarFeedTimings = {
    cacheMs: dbSlice.cacheMs,
    searchMs,
    filterMs: totalFilterMs,
    enrichMs: 0,
    scrapeMs: searchMs,
    classifyMs: Math.round(
      dbSlice.classifyMs + (liveBatchRes?.timings?.classifyMs ?? 0) + postClassifyMs
    ),
    dbMs: Math.round(dbSlice.dbMs + (liveBatchRes?.timings?.dbMs ?? 0)),
    totalMs: Math.max(prepMs, Math.round(performance.now() - fnStartPerf)),
    mode,
    wavesRun: liveBatchRes?.timings?.wavesRun ?? 0,
    parallelCalls: liveBatchRes?.timings?.parallelCalls ?? 0,
  };

  return {
    reels: finalReels,
    liveNewShortcodes: freshLiveUsed.map((r) => r.shortcode),
    composition,
    timings,
    total_matching: finalReels.length,
    has_more_local: false,
    addedCount: finalReels.length,
    newly_added_count: finalReels.length,
    exhausted,
    hasMore,
    page: rawPage,
    nextPage,
    creditsUsed: liveBatchRes?.creditsUsed ?? 0,
    discardedLowViewCount: liveBatchRes?.discardedLowViewCount ?? 0,
    rawFetchedCount: liveBatchRes?.rawFetchedCount ?? finalReels.length,
    filteredOutCount:
      (liveBatchRes?.filteredOutCount ?? 0) + Math.max(0, rawLiveReels.length - formattedLive.length),
    cacheCount: dbRecycledCount,
    liveCount: freshLiveNewCount,
    queriesTried: liveBatchRes?.queriesTried || [],
    remainingQueries: liveBatchRes?.remainingQueries ?? 0,
    keysExhausted: isKeysExhausted,
    ...(isKeysExhausted ? { keyExhausted: true } : {}),
    ...(isRateLimited ? { rateLimited: true } : {}),
    ...(liveKeyError
      ? { keyError: liveKeyError.message }
      : liveBatchRes?.keyError
        ? { keyError: liveBatchRes.keyError }
        : {}),
    activeFormatFilter: selectedFormat,
  };
}

/**
 * Predictive API Expansion (`POST /api/reels/load-more`, Outcome 4):
 * - For `tab === 'tracked'` (or explicit `channels`): fetches the next page of Reels for tracked creators
 *   via `/v1/instagram/user/reels` using `next_max_id`/`max_id` (or `page`).
 * - For `tab === 'all'` with `perspective` (`for_you` | `discover`): delegates to Fresh-First
 *   `fetchFreshFirstVideoRadarFeed` (hard <=20% DB cap, hard anti-repeat, randomized query/page/region).
 */
export async function loadMoreReelsFromApi(
  params: {
    userId?: string | null;
    profileId?: string | null;
    tab?: ReelsFeedTab;
    perspective?: 'discover' | 'for_you';
    videoFormat?: VideoRadarFormatFilter;
    creatorDna?: CreatorDnaRadarInput | null;
    primaryNiche?: string | null;
    secondaryNiches?: string[];
    targetAudience?: string | null;
    dnaKeywords?: string[];
    nicheSignature?: string | null;
    nicheKey?: string | null;
    nicheLabel?: string | null;
    channels?: string[];
    page?: number;
    minViews?: number;
    excludeIds?: string[];
    excludeShortcodes?: string[];
    freshPull?: boolean;
    sessionSeed?: string;
    batchSize?: number;
    targetLanguage?: string;
  },
  deps?: ReelsServiceDependencies
): Promise<{
  reels: GlobalReelRow[];
  liveNewShortcodes?: string[];
  composition?: VideoRadarFeedComposition;
  addedCount: number;
  newly_added_count: number;
  exhausted: boolean;
  hasMore: boolean;
  page: number;
  nextPage: number | null;
  creditsUsed: number;
  discardedLowViewCount?: number;
  rawFetchedCount?: number;
  filteredOutCount?: number;
  cacheCount?: number;
  liveCount?: number;
  queriesTried?: string[];
  remainingQueries?: number;
  keysExhausted?: boolean;
  keyExhausted?: boolean;
  rateLimited?: boolean;
  keyError?: string;
  activeFormatFilter?: VideoRadarFormatFilter;
  timings?: VideoRadarFeedTimings;
}> {
  const fnStartPerf = performance.now();
  const incomingPage =
    typeof params.page === 'number' && Number.isFinite(params.page)
      ? Math.max(1, Math.round(params.page))
      : 2;
  const rawPage = params.freshPull && incomingPage > 11 ? 1 : incomingPage;

  if (rawPage > 11) {
    const totalMs = Math.round(performance.now() - fnStartPerf);
    return {
      reels: [],
      addedCount: 0,
      newly_added_count: 0,
      exhausted: true,
      hasMore: false,
      page: rawPage,
      nextPage: null,
      creditsUsed: 0,
      timings: {
        cacheMs: 0,
        searchMs: 0,
        filterMs: 0,
        enrichMs: 0,
        scrapeMs: 0,
        classifyMs: 0,
        dbMs: 0,
        totalMs,
        mode: 'cache_instant',
        wavesRun: 0,
        parallelCalls: 0,
      },
    };
  }

  const effectiveTab: ReelsFeedTab = params.tab === 'tracked' ? 'tracked' : 'all';
  const selectedFormat = normalizeVideoRadarFormat(params.videoFormat);
  const effectivePerspective = params.perspective === 'discover' ? 'discover' : 'for_you';
  const explicitChannels = Array.isArray(params.channels)
    ? params.channels.map((c) => normalizeInstagramHandle(c)).filter(Boolean)
    : [];
  const rawNicheLabel = String(params.nicheLabel || params.nicheKey || '').trim();
  const explicitNicheKey = normalizeNicheKey(params.nicheKey || rawNicheLabel);
  const effectiveMinViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews >= 0
      ? Math.max(0, Math.round(params.minViews))
      : DEFAULT_DISCOVERY_MIN_VIEWS;
  const excludeShortcodesList = Array.isArray(params.excludeShortcodes)
    ? params.excludeShortcodes.map((c) => String(c || '').trim()).filter(Boolean)
    : [];

  const lockUserId = String(params.userId || '').trim() || 'guest';
  const lockProfileId = String(params.profileId || '').trim() || 'default';
  const lockLanguage = normalizeTargetLanguage(params.targetLanguage);
  const lockKey = `${lockUserId}:${lockProfileId}:${lockLanguage}:${effectiveTab}:${effectivePerspective}:${selectedFormat}:${explicitNicheKey || 'global'}:${explicitChannels.join(',')}:${rawPage}:${effectiveMinViews}:${params.freshPull ? `fresh:${Date.now()}` : `excl:${excludeShortcodesList.length}`}`;
  const existingInFlight = params.freshPull ? undefined : inFlightLoadMore.get(lockKey);
  if (existingInFlight) {
    return existingInFlight as Promise<{
      reels: GlobalReelRow[];
      addedCount: number;
      newly_added_count: number;
      exhausted: boolean;
      hasMore: boolean;
      page: number;
      nextPage: number | null;
      creditsUsed: number;
      discardedLowViewCount?: number;
      rawFetchedCount?: number;
      filteredOutCount?: number;
      cacheCount?: number;
      liveCount?: number;
      queriesTried?: string[];
      remainingQueries?: number;
      keysExhausted?: boolean;
      keyExhausted?: boolean;
      rateLimited?: boolean;
      keyError?: string;
      activeFormatFilter?: VideoRadarFormatFilter;
      timings?: VideoRadarFeedTimings;
    }>;
  }

  const work = (async () => {
    const supabase = requireSupabase(deps);
    const env = deps?.env ?? process.env;
    const nowMs = (deps?.nowMs ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
    const isLiveProductionRun = !deps?.skipBackgroundWorkers && !deps?.supabase;

    if (!hasAnyIgProviderConfigured(env)) {
      throw new ScrapeCreatorsNotConfiguredError();
    }

    const userId = String(params.userId || '').trim();

    // Branch A: Tracked Creators / Explicit Channel Chips pagination
    // (Manually tracked channels remain exempt from the hard minViews ingestion drop so creator medians stay accurate!)
    if (effectiveTab === 'tracked' || explicitChannels.length > 0) {
      const targetHandles =
        explicitChannels.length > 0
          ? explicitChannels.slice(0, 3)
          : userId
            ? (await listUserTrackedHandles(userId, deps)).slice(0, 3)
            : [];

      if (targetHandles.length === 0) {
        const totalMs = Math.round(performance.now() - fnStartPerf);
        return {
          reels: [],
          addedCount: 0,
          newly_added_count: 0,
          exhausted: true,
          hasMore: false,
          page: rawPage,
          nextPage: null,
          creditsUsed: 0,
          timings: {
            cacheMs: 0,
            searchMs: 0,
            filterMs: 0,
            enrichMs: 0,
            scrapeMs: 0,
            classifyMs: 0,
            dbMs: 0,
            totalMs,
            mode: 'cache_instant' as const,
            wavesRun: 0,
            parallelCalls: 0,
          },
        };
      }

      const trackedScrapeDeps: ReelsServiceDependencies = {
        ...deps,
        scrapeTimeoutMs:
          typeof deps?.scrapeTimeoutMs === 'number' &&
          Number.isFinite(deps.scrapeTimeoutMs) &&
          deps.scrapeTimeoutMs > 0
            ? deps.scrapeTimeoutMs
            : FEED_SCRAPECREATORS_TIMEOUT_MS,
        skipKeyCooldownOnTimeout: deps?.skipKeyCooldownOnTimeout ?? true,
        scrapeNoRetryOnTimeout: deps?.scrapeNoRetryOnTimeout ?? true,
        scrapeMaxAttempts:
          typeof deps?.scrapeMaxAttempts === 'number' && deps.scrapeMaxAttempts >= 1
            ? deps.scrapeMaxAttempts
            : 1,
      };
      const trackedCacheParam = params.freshPull ? '' : '&cache_max_age=7d';

      let creditsUsed = 0;
      const newReelsAcc: GlobalReelRow[] = [];
      let anyHandleHasMore = false;
      let trackedKeyError:
        | AllScrapeCreatorsKeysExhaustedError
        | AllScrapeCreatorsKeysRateLimitedError
        | AllIgProvidersExhaustedError
        | ScrapeCreatorsNotConfiguredError
        | null = null;
      let trackedDbMs = 0;

      // Fetch up to 3 tracked creators in parallel with bounded 13s timeout
      const trackedScrapeStart = performance.now();
      const perHandleResults = await Promise.all(
        targetHandles.map(async (handle) => {
          const cursorState = creatorPaginationCursors.get(handle) || {
            nextMaxId: null,
            page: rawPage - 1,
            exhausted: false,
          };
          if (cursorState.exhausted || cursorState.page >= 11) {
            return {
              reels: [] as GlobalReelRow[],
              credits: 0,
              hasMore: false,
              keyError: null as
                | AllScrapeCreatorsKeysExhaustedError
                | AllScrapeCreatorsKeysRateLimitedError
                | AllIgProvidersExhaustedError
                | ScrapeCreatorsNotConfiguredError
                | null,
            };
          }

          const nextPageNum = Math.min(11, Math.max(rawPage, cursorState.page + 1));
          const querySuffix = cursorState.nextMaxId
            ? `&max_id=${encodeURIComponent(cursorState.nextMaxId)}`
            : `&page=${nextPageNum}`;

          try {
            const [payload, existingCreatorReelsRes] = await Promise.all([
              fetchScrapeCreatorsJson(
                `/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true&trim=true${trackedCacheParam}${querySuffix}`,
                trackedScrapeDeps
              ),
              supabase
                .from('global_reels')
                .select('shortcode, views, thumb_r2_url')
                .eq('creator_handle', handle),
            ]);
            const parsedList = parseScrapeCreatorsUserReelsPayload(payload, handle);
            const nextMaxId = extractScrapeCreatorsNextMaxId(payload);

            const existingList = (existingCreatorReelsRes.data || []) as Array<
              Pick<GlobalReelRow, 'shortcode' | 'views' | 'thumb_r2_url'>
            >;
            const existingCodeSet = new Set(existingList.map((r) => r.shortcode));
            const unseenItems = parsedList.filter((item) => !existingCodeSet.has(item.shortcode));

            if (unseenItems.length === 0) {
              creatorPaginationCursors.set(handle, {
                nextMaxId: null,
                page: nextPageNum,
                exhausted: true,
              });
              return { reels: [] as GlobalReelRow[], credits: 1, hasMore: false, keyError: null };
            }

            const hasMoreForHandle = Boolean(nextMaxId || unseenItems.length > 0) && nextPageNum < 11;
            creatorPaginationCursors.set(handle, {
              nextMaxId,
              page: nextPageNum,
              exhausted: !hasMoreForHandle,
            });

            for (const item of unseenItems) {
              rememberEphemeralMediaUrls(
                item.shortcode,
                { videoUrl: item.videoSourceUrl, thumbUrl: item.thumbSourceUrl },
                nowMs
              );
              if (item.videoSourceUrl) {
                rememberResolvedStreamUrl(
                  item.shortcode,
                  { url: unescapeInstagramMediaUrl(item.videoSourceUrl), isR2: false },
                  nowMs
                );
              }
            }

            const audioPromise = extractAndUpsertAudioToSupabase(
              supabase,
              extractRawItemsFromScrapeCreatorsPayload(payload),
              [`@${handle}`],
              false,
              { nowIso }
            ).catch(() => undefined);

            const thumbItems = unseenItems.map((item) => ({
              id: item.shortcode,
              sourceUrl: item.thumbSourceUrl,
              key: `thumbs/${item.shortcode}.jpg`,
              existingUrl: null,
            }));
            let thumbByCode = new Map<string, string | null>();
            if (isLiveProductionRun && !deps?.mirrorImage) {
              void mirrorImagesInBatches(thumbItems, {
                ...deps?.r2Options,
                batchSize: 12,
                mirrorFn: mirrorImg,
              })
                .then(async (mirroredMap) => {
                  const updates = Array.from(mirroredMap.entries())
                    .filter(([, url]) => Boolean(url))
                    .map(([shortcode, thumb_r2_url]) => ({ shortcode, thumb_r2_url }));
                  if (updates.length > 0) {
                    await safeMergeUpsertReels(supabase, updates, { nowIso }).catch(() => undefined);
                  }
                })
                .catch(() => undefined);
            } else {
              thumbByCode = await mirrorThumbnailsWithFastBudget(thumbItems, {
                supabase,
                nowIso,
                deps,
                mirrorFn: mirrorImg,
              });
            }

            const allViews = [
              ...existingList.map((r) => r.views),
              ...unseenItems.map((r) => r.views),
            ];
            const medianViews = computeMedianViews(allViews);

            const writeDbStart = performance.now();
            const saved = await safeMergeUpsertReels(
              supabase,
              unseenItems.map((item) => ({
                shortcode: item.shortcode,
                permalink: buildCanonicalReelPermalink(item.shortcode),
                creator_handle: handle,
                title: item.title,
                caption: item.caption || null,
                thumb_r2_url: thumbByCode.get(item.shortcode) ?? null,
                views: item.views,
                likes: item.likes,
                comments: item.comments,
                outlier_score: computeOutlierScore(item.views, medianViews),
                outlier_basis: 'creator',
                source_type: 'channel_sync',
                posted_at: item.postedAt,
                last_stats_refresh_at: nowIso,
                ...(item.audioId ? { audio_id: item.audioId } : {}),
                updated_at: nowIso,
              })),
              { nowIso }
            );
            trackedDbMs += performance.now() - writeDbStart;

            // MP4 mirroring remains strictly on-demand (Play / Breakdown / Adapt).

            if (!isLiveProductionRun) {
              await Promise.race([audioPromise, new Promise((resolve) => setTimeout(resolve, 150))]);
            }

            return {
              reels: saved.map((r) => ({
                ...r,
                ...(!r.thumb_r2_url
                  ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
                  : {}),
              })),
              credits: 1,
              hasMore: hasMoreForHandle,
              keyError: null,
            };
          } catch (err) {
            if (isScrapeCreatorsKeyOrConfigError(err)) {
              return { reels: [] as GlobalReelRow[], credits: 0, hasMore: false, keyError: err };
            }
            console.warn(
              `[ReelsLoadMore] Channel load-more warning for @${handle}:`,
              err instanceof Error ? err.message : err
            );
            return { reels: [] as GlobalReelRow[], credits: 0, hasMore: false, keyError: null };
          }
        })
      );
      const trackedScrapeMs = Math.round(performance.now() - trackedScrapeStart);

      for (const res of perHandleResults) {
        creditsUsed += res.credits;
        if (res.hasMore) anyHandleHasMore = true;
        if (res.keyError && !trackedKeyError) trackedKeyError = res.keyError;
        newReelsAcc.push(...res.reels);
      }

      if (newReelsAcc.length === 0 && trackedKeyError) {
        throw trackedKeyError;
      }

      const exhausted = newReelsAcc.length === 0 || !anyHandleHasMore || rawPage >= 11;
      return {
        reels: newReelsAcc,
        addedCount: newReelsAcc.length,
        newly_added_count: newReelsAcc.length,
        exhausted,
        hasMore: !exhausted,
        page: rawPage,
        nextPage: exhausted ? null : rawPage + 1,
        creditsUsed,
        timings: {
          cacheMs: 0,
          searchMs: trackedScrapeMs,
          filterMs: 0,
          enrichMs: 0,
          scrapeMs: trackedScrapeMs,
          classifyMs: 0,
          dbMs: Math.round(trackedDbMs),
          totalMs: Math.round(performance.now() - fnStartPerf),
          mode: 'live_parallel' as const,
          wavesRun: 1,
          parallelCalls: targetHandles.length,
        },
      };
    }

    // Branch B: Fresh-First Discovery Pagination for `For You` and `Discover`
    // (Hard <=20% DB cap, hard anti-repeat, fresh live Slots #1..#3, graceful DB fallback ONLY on keysExhausted)
    if (params.perspective === 'for_you' || params.perspective === 'discover') {
      return await fetchFreshFirstVideoRadarFeed(
        {
          userId,
          profileId: params.profileId || undefined,
          perspective: params.perspective,
          videoFormat: selectedFormat,
          creatorDna: params.creatorDna,
          primaryNiche: params.primaryNiche || undefined,
          secondaryNiches: params.secondaryNiches,
          targetAudience: params.targetAudience || undefined,
          dnaKeywords: params.dnaKeywords,
          nicheSignature: params.nicheSignature || undefined,
          nicheKey: explicitNicheKey || undefined,
          nicheLabel: rawNicheLabel || undefined,
          minViews: effectiveMinViews,
          page: rawPage,
          batchSize: params.batchSize ?? 12,
          excludeIds: params.excludeIds,
          excludeShortcodes: excludeShortcodesList,
          freshPull: params.freshPull,
          sessionSeed: params.sessionSeed,
          targetLanguage: params.targetLanguage,
        },
        deps
      );
    }

    // Legacy non-perspective niche pagination (e.g., direct niche page=2/3 callers)
    let profile: UserRadarProfileRow | null = null;
    if (userId) {
      profile = await getUserRadarProfile(userId, deps);
    }
    const effectiveNicheLabel =
      rawNicheLabel || profile?.niche_label || explicitNicheKey.replace(/_/g, ' ') || 'viral reels';
    const canonicalNicheKey =
      explicitNicheKey || normalizeNicheKey(effectiveNicheLabel) || 'creator_content';
    const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
    const excludeSet = new Set(excludeShortcodesList);
    const cachedUnseen: GlobalReelRow[] = [];
    const cacheMs = 0;
    const cacheClassifyMs = 0;
    const cacheDbMs = 0;
    const combinedExclude = Array.from(excludeSet);

    let batchRes: HighViewDiscoveryBatchResult;
    try {
      batchRes = await runHighViewNicheDiscoveryBatch(
        {
          nicheLabel: effectiveNicheLabel,
          nicheKey: canonicalNicheKey,
          perspective: params.perspective,
          videoFormat: selectedFormat,
          creatorDna: params.creatorDna,
          interestTags: profile?.interest_tags || [],
          minViews: effectiveMinViews,
          maxApiCalls: MAX_DISCOVERY_API_CALLS_PER_BATCH,
          targetFillReels: Math.max(4, DISCOVERY_TARGET_FILL_REELS - cachedUnseen.length),
          requireUnseenForNiche: true,
          excludeShortcodes: combinedExclude,
          freshPull: params.freshPull,
          updateScoutTimestamp: false,
          page: rawPage,
          targetLanguage: effectiveTargetLanguage,
        },
        deps
      );
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err) && cachedUnseen.length > 0) {
        const isExhausted =
          err instanceof AllScrapeCreatorsKeysExhaustedError ||
          err instanceof AllIgProvidersExhaustedError;
        const isRateLimited = err instanceof AllScrapeCreatorsKeysRateLimitedError;
        return {
          reels: cachedUnseen,
          addedCount: cachedUnseen.length,
          newly_added_count: cachedUnseen.length,
          exhausted: true,
          hasMore: false,
          page: rawPage,
          nextPage: null,
          creditsUsed: 0,
          discardedLowViewCount: 0,
          rawFetchedCount: cachedUnseen.length,
          filteredOutCount: 0,
          cacheCount: cachedUnseen.length,
          liveCount: 0,
          queriesTried: [],
          remainingQueries: 0,
          keysExhausted: isExhausted,
          ...(isExhausted ? { keyExhausted: true } : {}),
          ...(isRateLimited ? { rateLimited: true } : {}),
          keyError: err instanceof Error ? err.message : String(err),
          activeFormatFilter: selectedFormat,
          timings: {
            cacheMs,
            searchMs: 0,
            filterMs: 0,
            enrichMs: 0,
            scrapeMs: 0,
            classifyMs: cacheClassifyMs,
            dbMs: cacheDbMs,
            totalMs: Math.round(performance.now() - fnStartPerf),
            mode: 'cache_plus_live' as const,
            wavesRun: 0,
            parallelCalls: 0,
          },
        };
      }
      throw err;
    }

    const postClassifyStart = performance.now();
    const formattedLive = batchRes.reels.map((r) => {
      const cls = r.video_format
        ? { primaryFormat: r.video_format, secondaryFormat: r.video_format_secondary }
        : classifyReelVideoFormat(r);
      return {
        ...r,
        video_format: cls.primaryFormat,
        ...(cls.secondaryFormat ? { video_format_secondary: cls.secondaryFormat } : {}),
        ...(!r.thumb_r2_url
          ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
          : {}),
      };
    });

    const filteredLive =
      selectedFormat !== 'all'
        ? formattedLive.filter((r) => reelMatchesVideoFormat(r, selectedFormat))
        : formattedLive;
    const postClassifyMs = performance.now() - postClassifyStart;

    const seenFinal = new Set<string>();
    const combinedFinal: GlobalReelRow[] = [];
    for (const r of [...cachedUnseen, ...filteredLive]) {
      if (seenFinal.has(r.shortcode) || excludeSet.has(r.shortcode)) continue;
      seenFinal.add(r.shortcode);
      combinedFinal.push(r);
    }

    const keysExhausted = Boolean(batchRes.keysExhausted);
    const hasMore =
      !keysExhausted &&
      !batchRes.rateLimited &&
      (batchRes.remainingQueries > 0 || batchRes.hasMore || combinedFinal.length > 0);
    const exhausted = !hasMore;
    const nextPage = exhausted ? null : rawPage >= 11 ? 1 : rawPage + 1;
    const mode: VideoRadarFeedTimingMode =
      cachedUnseen.length > 0 ? 'cache_plus_live' : 'live_parallel';

    return {
      reels: combinedFinal,
      addedCount: combinedFinal.length,
      newly_added_count: combinedFinal.length,
      exhausted,
      hasMore,
      page: rawPage,
      nextPage,
      creditsUsed: batchRes.creditsUsed,
      discardedLowViewCount: batchRes.discardedLowViewCount,
      rawFetchedCount: batchRes.rawFetchedCount,
      filteredOutCount:
        batchRes.filteredOutCount + Math.max(0, formattedLive.length - filteredLive.length),
      cacheCount: cachedUnseen.length,
      liveCount: Math.max(0, combinedFinal.length - cachedUnseen.length),
      queriesTried: batchRes.queriesTried,
      remainingQueries: batchRes.remainingQueries,
      keysExhausted,
      ...(keysExhausted ? { keyExhausted: true } : {}),
      ...(batchRes.rateLimited ? { rateLimited: true } : {}),
      ...(batchRes.keyError ? { keyError: batchRes.keyError } : {}),
      activeFormatFilter: selectedFormat,
      timings: {
        cacheMs,
        searchMs: batchRes.timings?.searchMs ?? batchRes.timings?.scrapeMs ?? 0,
        filterMs: batchRes.timings?.filterMs ?? 0,
        enrichMs: 0,
        scrapeMs: batchRes.timings?.scrapeMs ?? 0,
        classifyMs: Math.round(cacheClassifyMs + (batchRes.timings?.classifyMs ?? 0) + postClassifyMs),
        dbMs: cacheDbMs + (batchRes.timings?.dbMs ?? 0),
        totalMs: Math.round(performance.now() - fnStartPerf),
        mode,
        wavesRun: batchRes.timings?.wavesRun ?? 0,
        parallelCalls: batchRes.timings?.parallelCalls ?? 0,
      },
    };
  })();

  if (!params.freshPull) {
    inFlightLoadMore.set(lockKey, work);
  }
  try {
    return await work;
  } finally {
    if (!params.freshPull) {
      inFlightLoadMore.delete(lockKey);
    }
  }
}

export const R2_MULTIMODAL_FETCH_TIMEOUT_MS = 12_000;
export const R2_MULTIMODAL_MAX_BYTES = 14 * 1024 * 1024;

export function resolveReelDurationSeconds(
  reel: Pick<GlobalReelRow, 'duration_seconds' | 'duration_sec' | 'transcript'>,
  transcriptOverride?: string | null
): number | null {
  if (
    typeof reel.duration_seconds === 'number' &&
    Number.isFinite(reel.duration_seconds) &&
    reel.duration_seconds > 0
  ) {
    return Math.round(reel.duration_seconds);
  }
  if (
    typeof reel.duration_sec === 'number' &&
    Number.isFinite(reel.duration_sec) &&
    reel.duration_sec > 0
  ) {
    return Math.round(reel.duration_sec);
  }
  return estimateDurationSecFromTranscript(transcriptOverride ?? reel.transcript);
}

/**
 * Safely fetches a cached R2 video for Gemini multimodal visual inspection with a strict
 * timeout (`12_000ms` default) and strict byte guard (`<= 14 MB` via both `Content-Length`
 * check and streaming byte counter abort) so Railway memory stays bounded.
 */
export async function fetchR2VideoBytesForAnalysis(
  videoUrl: string | null | undefined,
  opts?: { maxBytes?: number; timeoutMs?: number; fetchImpl?: typeof fetch }
): Promise<{ base64: string; mimeType: string; byteLength: number } | null> {
  const trimmed = String(videoUrl || '').trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null;

  const maxBytes =
    typeof opts?.maxBytes === 'number' && opts.maxBytes > 0
      ? opts.maxBytes
      : R2_MULTIMODAL_MAX_BYTES;
  const timeoutMs =
    typeof opts?.timeoutMs === 'number' && opts.timeoutMs > 0
      ? opts.timeoutMs
      : R2_MULTIMODAL_FETCH_TIMEOUT_MS;
  const fetchFn = opts?.fetchImpl ?? fetch;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('R2 multimodal video fetch timeout')), timeoutMs);

  try {
    const res = await fetchFn(trimmed, {
      method: 'GET',
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) return null;

    const contentLengthHeader = res.headers.get('content-length');
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      return null;
    }

    const rawMime = (res.headers.get('content-type') || 'video/mp4')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mimeType = rawMime.startsWith('video/') ? rawMime : 'video/mp4';

    if (!res.body) {
      const arr = new Uint8Array(await res.arrayBuffer());
      if (arr.byteLength === 0 || arr.byteLength > maxBytes) return null;
      return {
        base64: Buffer.from(arr).toString('base64'),
        mimeType,
        byteLength: arr.byteLength,
      };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        ctrl.abort(new Error('R2 multimodal video exceeded 14 MB limit'));
        return null;
      }
      chunks.push(value);
    }

    if (total === 0) return null;
    const buf = Buffer.concat(chunks);
    return {
      base64: buf.toString('base64'),
      mimeType,
      byteLength: total,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const GLOBAL_REEL_ANALYSIS_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    detectedFormat: {
      type: Type.STRING,
      enum: [
        'talking_head',
        'cinematic_broll',
        'voiceover_broll',
        'storytelling_minidoc',
        'tutorial_breakdown',
        'pov_day_in_life',
        'split_screen_comparison',
        'street_interview',
        'listicle_tips',
        'skit_character',
        'before_after',
      ],
    },
    hookMechanics: { type: Type.STRING },
    openLoopMechanic: { type: Type.STRING },
    extractedCtaMechanic: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          enum: [
            'self_dm_share',
            'comment_keyword',
            'follow_identity',
            'save_reference',
            'link_bio',
            'hard_cut_none',
          ],
        },
        description: { type: Type.STRING },
      },
      required: ['type', 'description'],
    },
    pacingAndRetentionBeats: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          startSec: { type: Type.INTEGER },
          endSec: { type: Type.INTEGER },
          purpose: { type: Type.STRING },
          hookOrTransitionCue: { type: Type.STRING },
          wordCountEst: { type: Type.INTEGER },
        },
        required: [
          'label',
          'startSec',
          'endSec',
          'purpose',
          'hookOrTransitionCue',
          'wordCountEst',
        ],
      },
    },
    visualLightingEditingStyle: { type: Type.STRING },
    visualBlueprint: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        shotCountEst: { type: Type.INTEGER },
        dominantFraming: { type: Type.STRING },
        cameraMotionStyle: { type: Type.STRING },
        lightingAndColorMood: { type: Type.STRING },
        cutCadenceSec: { type: Type.NUMBER },
        onScreenTextStyle: { type: Type.STRING },
        audioStyle: { type: Type.STRING },
      },
      required: [
        'shotCountEst',
        'dominantFraming',
        'cameraMotionStyle',
        'lightingAndColorMood',
        'cutCadenceSec',
        'onScreenTextStyle',
        'audioStyle',
      ],
    },
    storyStructure: { type: Type.STRING },
    whyItOutperformed: { type: Type.STRING },
    reusableTakeaway: { type: Type.STRING },
  },
  required: [
    'detectedFormat',
    'hookMechanics',
    'openLoopMechanic',
    'extractedCtaMechanic',
    'pacingAndRetentionBeats',
    'visualLightingEditingStyle',
    'storyStructure',
    'whyItOutperformed',
    'reusableTakeaway',
  ],
};

export function buildGlobalReelAnalysisPrompt(input: {
  creatorHandle: string;
  title: string;
  outlierScore: number | null;
  views: number;
  likes: number;
  comments: number;
  engagementRate: number;
  transcript: string;
  caption: string;
  estimatedDurationSec: number | null;
  hasVisualFrames?: boolean;
}): {
  systemInstruction: string;
  contents: string;
  analysisDepth: 'full_multimodal' | 'transcript_only' | 'metadata_only';
} {
  const hasVisualFrames = Boolean(input.hasVisualFrames);
  const hasTranscript = input.transcript.trim().length >= 20;
  const analysisDepth: 'full_multimodal' | 'transcript_only' | 'metadata_only' = hasVisualFrames
    ? 'full_multimodal'
    : hasTranscript
      ? 'transcript_only'
      : 'metadata_only';
  const targetSec =
    typeof input.estimatedDurationSec === 'number' && input.estimatedDurationSec > 0
      ? Math.round(input.estimatedDurationSec)
      : 45;

  const systemInstruction = [
    'You are an objective, niche-agnostic short-form video analyst.',
    'Analyze ONLY the provided reference video signals and extract universal structural mechanics.',
    'STRICT TENANT ISOLATION RULE: NEVER reference, inject, or tailor to any external user Brand DNA, creator niche, target audience, product, or offer. Keep reusableTakeaway strictly as a universal fill-in-the-blank structural formula.',
    hasVisualFrames
      ? 'Full video frames and audio are attached; inspect the actual footage and accurately report framing, camera motion, lighting/color mood, shot count, cut cadence, on-screen text, and audio style inside visualBlueprint and visualLightingEditingStyle.'
      : 'ANTI-HALLUCINATION VISUAL RULE: NO video frames or video bytes were attached. Set visualBlueprint to null. NEVER invent specific camera framing, lighting setups, lenses, locations, or screencasts from hashtags or assumptions. For visualLightingEditingStyle, concisely describe inferred format/pacing from the transcript/caption and explicitly note that visual framing and lighting were not directly inspected.',
  ].join(' ');

  const contents = [
    'Analyze this Instagram Reel and produce a universal, niche-agnostic structured breakdown explaining why it worked.',
    '',
    'Reel Context:',
    `- Creator: @${input.creatorHandle}`,
    `- Title / Hook: ${input.title}`,
    `- Estimated Duration: ~${targetSec}s${input.estimatedDurationSec ? '' : ' (default estimate)'}`,
    `- Analysis Depth: ${analysisDepth}`,
    `- Outlier Score: ${input.outlierScore !== null ? `${input.outlierScore}x` : 'Niche Winner'}`,
    `- Views: ${input.views.toLocaleString()} | Likes: ${input.likes.toLocaleString()} | Comments: ${input.comments.toLocaleString()} | Engagement Rate: ${input.engagementRate}%`,
    `- Spoken Transcript: ${input.transcript || '(No spoken transcript detected — analyze caption hook & pacing only)'}`,
    `- Full Caption: ${input.caption || '(No caption)'}`,
    '',
    'Output rules:',
    '- detectedFormat: Choose the single best match from the 11 canonical formats: talking_head | cinematic_broll | voiceover_broll | storytelling_minidoc | tutorial_breakdown | pov_day_in_life | split_screen_comparison | street_interview | listicle_tips | skit_character | before_after. Use real video frames + spoken density when video frames are attached (use cinematic_broll for visual/music-driven B-roll or atmospheric montages with minimal/no direct talking-head speech; use voiceover_broll when a continuous voiceover narrates mostly B-roll; use talking_head when a speaker delivers primarily direct-to-camera speech with or without supporting B-roll).',
    '- hookMechanics: 2-3 sharp sentences describing the universal scroll-stop mechanic used in the opening (describe the psychological/structural mechanism, not source-niche nouns).',
    '- openLoopMechanic: 1 concise abstract sentence describing the retention loop opened early and closed later (e.g., "5-step escalating countdown promised in Beat 1 and closed in Beat 3").',
    '- extractedCtaMechanic: { type, description } identifying the real closing mechanic (self_dm_share | comment_keyword | follow_identity | save_reference | link_bio | hard_cut_none) and how it lands.',
    `- pacingAndRetentionBeats: Return an ordered array of 3 to 6 crisp timestamped beat objects spanning 0 to ${targetSec}s. Each object MUST have: { label, startSec, endSec, purpose, hookOrTransitionCue, wordCountEst }. Give every adjacent beat a strictly distinct retention job (do NOT duplicate Beat 2's job inside Beat 1). Ensure Beat 1 startSec/endSec reflects actual spoken/visual timing (e.g., a 3–6 word cold open gets ~2s, NOT 5s). For visual/cinematic_broll reels with no dialogue, set wordCountEst to 0 and describe visual cut/motion progression per beat.`,
    hasVisualFrames
      ? '- visualBlueprint: Populate ALL fields from direct video inspection: { shotCountEst, dominantFraming, cameraMotionStyle, lightingAndColorMood, cutCadenceSec, onScreenTextStyle, audioStyle }. On cinematic_broll or visual-heavy reels, be especially precise about dominant shot sizes (wide/medium/macro/close-up mix), camera movements (gimbal push-in, handheld whip-pan, locked tripod, speed-ramp), lighting/color mood, average cut cadence in seconds, audio style (music/SFX-only vs voiceover vs dialogue), and on-screen text pattern (none vs sparse minimal title cards vs kinetic captions).'
      : '- visualBlueprint: MUST be null because no video frames were attached.',
    hasVisualFrames
      ? '- visualLightingEditingStyle: Concisely describe the directly observed framing, lighting, and editing rhythm.'
      : '- visualLightingEditingStyle: State ONLY inferred format/pacing from the transcript/caption and explicitly note that visual framing and lighting were not directly inspected from video frames. Do NOT invent camera gear, lighting rigs, or screencasts from hashtags.',
    '- storyStructure: Describe the overall narrative arc using universal structural labels.',
    '- whyItOutperformed: 2-3 sharp sentences on the psychological/structural drivers behind the metrics.',
    '- reusableTakeaway: A universal, niche-agnostic structural template (e.g., "[Open on sharp contradiction] -> [Expose hidden friction] -> [Deliver concise rule]") with zero user-specific niche, product, or audience assumptions.',
  ].join('\n');

  return { systemInstruction, contents, analysisDepth };
}

function buildDeterministicReelAiBreakdown(input: {
  title: string;
  creatorHandle: string;
  caption: string;
  transcript: string;
  views: number;
  likes: number;
  comments: number;
  outlierScore: number | null;
  engagementRate: number;
  estimatedDurationSec?: number | null;
  nowIso: string;
}): ReelAiBreakdown {
  const hookLine =
    cleanCaptionHookLine(input.transcript || input.caption || input.title, 110) ||
    input.title ||
    'Immediate pattern interrupt in the first 2 seconds.';
  const outlierText =
    typeof input.outlierScore === 'number' && input.outlierScore > 0
      ? `${input.outlierScore.toFixed(1)}x outlier performance (${input.views.toLocaleString()} views)`
      : `${input.views.toLocaleString()} views (${input.engagementRate.toFixed(2)}% engagement)`;
  const hasTranscript = input.transcript.trim().length >= 20;
  const analysisDepth: 'transcript_only' | 'metadata_only' = hasTranscript
    ? 'transcript_only'
    : 'metadata_only';
  const totalSec =
    typeof input.estimatedDurationSec === 'number' && input.estimatedDurationSec > 0
      ? Math.round(input.estimatedDurationSec)
      : estimateDurationSecFromTranscript(input.transcript) ?? 45;

  const firstSentence = hasTranscript
    ? (input.transcript.trim().split(/(?<=[.!?])\s+/)[0] || '').trim()
    : '';
  const firstSentenceWords = firstSentence ? firstSentence.split(/\s+/).filter(Boolean).length : 0;
  const b1End =
    firstSentenceWords > 0 && firstSentenceWords <= 6
      ? Math.max(2, Math.min(3, Math.round(firstSentenceWords / 2.2)))
      : Math.max(2, Math.min(6, Math.round(totalSec * 0.14)));
  const b2End = Math.max(b1End + 4, Math.round(totalSec * 0.74));
  const totalWords = hasTranscript
    ? input.transcript.trim().split(/\s+/).filter(Boolean).length
    : Math.round(totalSec * 2.4);
  const w1 =
    firstSentenceWords > 0 && firstSentenceWords <= 14
      ? firstSentenceWords
      : Math.max(4, Math.round(totalWords * 0.14));
  const w2 = Math.max(12, Math.round((totalWords - w1) * 0.72));
  const w3 = Math.max(6, totalWords - w1 - w2);

  return {
    analysisVersion: CURRENT_REEL_ANALYSIS_VERSION,
    dnaAgnostic: true,
    hasVisualFrames: false,
    analysisDepth,
    estimatedDurationSec: totalSec,
    detectedFormat: hasTranscript ? 'talking_head' : 'cinematic_broll',
    visualBlueprint: null,
    openLoopMechanic:
      'Opens on an unresolved high-curiosity claim in Beat 1 and closes the payoff in the final beat.',
    extractedCtaMechanic: {
      type: 'hard_cut_none',
      description: 'Ends cleanly on the final payoff without a forced sales pitch.',
    },
    hookMechanics: `Opens immediately on a high-curiosity claim ("${hookLine}") with zero throat-clearing, forcing viewers to stay for the explanation or payoff.`,
    pacingAndRetentionBeats: [
      {
        label: 'Opening Hook',
        startSec: 0,
        endSec: b1End,
        purpose: 'Deliver the immediate pattern-interrupt claim or callout to stop the scroll.',
        hookOrTransitionCue: 'Cut directly into context without greeting or preamble.',
        wordCountEst: w1,
      },
      {
        label: 'Core Escalation & Proof',
        startSec: b1End,
        endSec: b2End,
        purpose:
          'Develop the central contrast, stakes, or mechanism using crisp alternating sentence lengths.',
        hookOrTransitionCue: 'Reset attention with a short punch line before the payoff.',
        wordCountEst: w2,
      },
      {
        label: 'Payoff & Close',
        startSec: b2End,
        endSec: totalSec,
        purpose: 'Land the decisive takeaway, resolution, or viewer prompt cleanly.',
        hookOrTransitionCue: 'End immediately on peak clarity or loop smoothly to Beat 1.',
        wordCountEst: w3,
      },
    ],
    visualLightingEditingStyle:
      'Inferred pacing from text signals only — visual framing, camera setup, and lighting were not directly inspected from video frames.',
    storyStructure:
      '3-act short-form arc: (1) Pattern-interrupt opening -> (2) Core escalation & proof -> (3) Crisp payoff takeaway.',
    whyItOutperformed: `Achieved ${outlierText} by pairing an immediately relatable friction point for @${input.creatorHandle}'s audience with a structured payoff inside ~${totalSec}s.`,
    reusableTakeaway:
      '[Open with a sharp contradiction or friction callout] -> [Build concrete contrast/proof in short rhythm beats] -> [Close with one crisp takeaway or rule].',
    generatedAt: input.nowIso,
  };
}

/**
 * Read-only zero-credit DB cache lookup for `ai_breakdown`.
 * Allows routes to return cached deep analysis at 0 credits before reserving any credits.
 * Hard-invalidates legacy v1 or DNA-polluted cache rows (`analysisVersion < 2` or `dnaAgnostic !== true`
 * or missing structured beat objects) so poisoned rows are never served.
 */
// Zero-migration language-isolated cache for non-English Reel AI breakdowns so German/Russian/Romanian/etc.
// users never receive a cached English `global_reels.ai_breakdown` row and never overwrite English DB cache.
const REEL_AI_BREAKDOWN_LANG_CACHE_MAX = 400;
const reelAiBreakdownByLangCache = new Map<string, { breakdown: ReelAiBreakdown; cachedAtMs: number }>();

export function buildReelBreakdownLangCacheKey(shortcode: string, uiLanguage: UiLanguage): string {
  return `${shortcode}::${normalizeUiLanguage(uiLanguage)}`;
}

export async function getCachedReelAiBreakdown(
  rawShortcode: string,
  deps?: ReelsServiceDependencies & { uiLanguage?: UiLanguage }
): Promise<{
  breakdown: ReelAiBreakdown;
  reel: GlobalReelRow;
  cached: true;
  usedFallback?: false;
} | null> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) return null;
  const uiLanguage = normalizeUiLanguage(deps?.uiLanguage ?? 'en');
  try {
    const supabase = requireSupabase(deps);
    const { data: existingRaw } = await supabase
      .from('global_reels')
      .select('*')
      .eq('shortcode', shortcode)
      .maybeSingle();
    const reel = (existingRaw as GlobalReelRow | null) ?? null;
    if (!reel) return null;

    if (uiLanguage !== 'en') {
      const langHit = reelAiBreakdownByLangCache.get(
        buildReelBreakdownLangCacheKey(shortcode, uiLanguage)
      );
      if (!langHit) return null;
      return { breakdown: langHit.breakdown, reel, cached: true, usedFallback: false };
    }

    if (!reel.ai_breakdown) return null;
    const existingBreakdown = isValidCachedReelAiBreakdown(reel.ai_breakdown);
    if (!existingBreakdown) return null;
    return { breakdown: existingBreakdown, reel, cached: true, usedFallback: false };
  } catch {
    return null;
  }
}

export async function analyzeReelWithAi(
  rawShortcode: string,
  opts?: { force?: boolean; dnaEnvelopeBlock?: string; uiLanguage?: UiLanguage },
  deps?: ReelsServiceDependencies
): Promise<{
  breakdown: ReelAiBreakdown;
  reel: GlobalReelRow;
  cached: boolean;
  usedFallback?: boolean;
}> {
  const shortcode = extractExactInstagramShortcode(rawShortcode);
  if (!shortcode) {
    throw new Error('Invalid Instagram Reel shortcode.');
  }

  const uiLanguage = normalizeUiLanguage(opts?.uiLanguage ?? 'en');
  const langCacheKey = buildReelBreakdownLangCacheKey(shortcode, uiLanguage);
  const supabase = requireSupabase(deps);
  const env = deps?.env ?? process.env;
  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();

  const { data: existingRaw } = await supabase
    .from('global_reels')
    .select('*')
    .eq('shortcode', shortcode)
    .maybeSingle();
  let reel = (existingRaw as GlobalReelRow | null) ?? null;

  if (!reel) {
    const ingested = await ingestReelByUrl({ shortcode }, deps);
    reel = ingested.reel;
  }

  // Zero-token fast path ONLY when cached ai_breakdown is strictly valid AND language-isolated:
  // non-English users read only from `reelAiBreakdownByLangCache` keyed by `${shortcode}::${uiLanguage}`.
  if (!opts?.force) {
    if (uiLanguage !== 'en') {
      const langHit = reelAiBreakdownByLangCache.get(langCacheKey);
      if (langHit) {
        return {
          breakdown: langHit.breakdown,
          reel,
          cached: true,
          usedFallback: false,
        };
      }
    } else if (reel.ai_breakdown) {
      const existingBreakdown = isValidCachedReelAiBreakdown(reel.ai_breakdown);
      if (existingBreakdown) {
        return {
          breakdown: existingBreakdown,
          reel,
          cached: true,
          usedFallback: false,
        };
      }
    }
  }

  // Self-heal missing/zero stats from `/v1/instagram/post?include_play_count=true` before running AI analysis
  if ((reel.views === null || reel.views <= 0) && hasAnyIgProviderConfigured(env)) {
    try {
      const permalink = reel.permalink || buildCanonicalReelPermalink(shortcode);
      const postPayload = await fetchScrapeCreatorsJson(
        `/v1/instagram/post?url=${encodeURIComponent(permalink)}&cache_max_age=7d&include_play_count=true&download_media=false`,
        deps
      );
      const parsed = parseScrapeCreatorsPostPayload(postPayload, shortcode);
      if (parsed) {
        rememberEphemeralMediaUrls(
          shortcode,
          { videoUrl: parsed.videoSourceUrl, thumbUrl: parsed.thumbSourceUrl },
          (deps?.nowMs ?? Date.now)()
        );
        const healed = await selfHealReelFromParsedPost(supabase, reel, parsed, nowIso);
        if (healed) {
          reel = healed;
        }
      }
    } catch {
      // Non-fatal: continue with stored stats if post lookup fails
    }
  }

  // Gather transcript if missing (best-effort; never fail analysis if transcript endpoint is unavailable)
  let transcriptText = (reel.transcript || '').trim();
  if (!transcriptText && hasAnyScrapeCreatorsKey(env)) {
    try {
      const trRes = await ensureReelTranscript(shortcode, deps);
      transcriptText = trRes.transcript || '';
      if (trRes.reel) {
        reel = trRes.reel;
      }
    } catch {
      // Continue with caption + outlier metrics if transcript is unavailable
    }
  }

  const storedDurationSec =
    typeof reel.duration_seconds === 'number' &&
    Number.isFinite(reel.duration_seconds) &&
    reel.duration_seconds > 0
      ? Math.round(reel.duration_seconds)
      : typeof reel.duration_sec === 'number' &&
          Number.isFinite(reel.duration_sec) &&
          reel.duration_sec > 0
        ? Math.round(reel.duration_sec)
        : null;
  const estimatedDurationSec = resolveReelDurationSeconds(reel, transcriptText);

  // Attempt real R2 multimodal visual inspection when video_r2_url is cached (<= 14 MB, 12s timeout)
  let inlineVideo: { base64: string; mimeType: string; byteLength: number } | null = null;
  const r2VideoUrl = typeof reel.video_r2_url === 'string' ? reel.video_r2_url.trim() : '';
  if (r2VideoUrl) {
    const fetchVideo = deps?.fetchR2VideoFn ?? fetchR2VideoBytesForAnalysis;
    const fetched = await fetchVideo(r2VideoUrl, {
      maxBytes: R2_MULTIMODAL_MAX_BYTES,
      timeoutMs: R2_MULTIMODAL_FETCH_TIMEOUT_MS,
    }).catch(() => null);
    if (
      fetched &&
      fetched.base64 &&
      fetched.byteLength > 0 &&
      fetched.byteLength <= R2_MULTIMODAL_MAX_BYTES
    ) {
      inlineVideo = fetched;
    }
  }

  const hasVisualFrames = Boolean(inlineVideo);
  const targetAnalysisVersion = hasVisualFrames
    ? MULTIMODAL_REEL_ANALYSIS_VERSION
    : CURRENT_REEL_ANALYSIS_VERSION;

  const analysisInput = {
    shortcode,
    title: reel.title || deriveHumanReadableReelTitle(reel.caption, reel.posted_at, shortcode),
    creatorHandle: reel.creator_handle || 'unknown',
    caption: reel.caption || '',
    transcript: transcriptText,
    views: reel.views || 0,
    likes: reel.likes || 0,
    comments: reel.comments || 0,
    outlierScore: reel.outlier_score ?? null,
    engagementRate:
      (typeof reel.engagement_rate === 'number' &&
      Number.isFinite(reel.engagement_rate) &&
      reel.engagement_rate > 0 &&
      reel.engagement_rate <= 100
        ? reel.engagement_rate
        : computeEngagementRate(reel.views, reel.likes || 0, reel.comments || 0)) ?? 0,
    estimatedDurationSec,
  };

  // Global analysis is STRICTLY DNA-agnostic: intentionally ignore opts?.dnaEnvelopeBlock
  // so no user's Brand DNA / niche / audience / offer ever pollutes `global_reels.ai_breakdown`.
  const basePromptPack = buildGlobalReelAnalysisPrompt({
    ...analysisInput,
    hasVisualFrames,
  });
  const langDirective = buildAiLanguageDirective({ uiLanguage, scope: 'all_fields' });
  const promptPack = {
    ...basePromptPack,
    systemInstruction: `${basePromptPack.systemInstruction}\n${langDirective}`,
  };

  const fallbackBreakdown = buildDeterministicReelAiBreakdown({
    ...analysisInput,
    nowIso,
  });

  let breakdown: ReelAiBreakdown = fallbackBreakdown;
  let usedFallback = true;

  if (deps?.analyzeReelBreakdown) {
    const custom = await deps.analyzeReelBreakdown(analysisInput);
    const customHasVisual = Boolean(custom.hasVisualFrames && hasVisualFrames);
    const normalizedCustom = normalizeReelAiBreakdown({
      ...custom,
      analysisVersion: customHasVisual
        ? MULTIMODAL_REEL_ANALYSIS_VERSION
        : CURRENT_REEL_ANALYSIS_VERSION,
      dnaAgnostic: true,
      hasVisualFrames: customHasVisual,
      analysisDepth: customHasVisual ? 'full_multimodal' : custom.analysisDepth || promptPack.analysisDepth,
      ...(customHasVisual ? {} : { visualBlueprint: null }),
      ...(estimatedDurationSec ? { estimatedDurationSec } : {}),
      generatedAt: custom.generatedAt || nowIso,
    });
    if (normalizedCustom) {
      breakdown = normalizedCustom;
      usedFallback = false;
    }
  } else if (deps?.executeReelAnalysisAi) {
    try {
      const parsed = await deps.executeReelAnalysisAi({
        systemInstruction: promptPack.systemInstruction,
        contents: promptPack.contents,
        responseSchema: GLOBAL_REEL_ANALYSIS_RESPONSE_SCHEMA,
        hasVisualFrames,
        inlineVideo,
        ...(hasVisualFrames ? { modelOverride: TIER_2_CREATIVE_MODEL } : {}),
      });
      const normalized = normalizeReelAiBreakdown({
        ...parsed,
        analysisVersion: targetAnalysisVersion,
        dnaAgnostic: true,
        hasVisualFrames,
        analysisDepth: promptPack.analysisDepth,
        ...(hasVisualFrames ? {} : { visualBlueprint: null }),
        ...(estimatedDurationSec ? { estimatedDurationSec } : {}),
        generatedAt: nowIso,
      });
      if (normalized) {
        breakdown = normalized;
        usedFallback = false;
      }
    } catch (err) {
      console.warn(
        `[ReelAiAnalyze] Custom AI breakdown fallback used for ${shortcode}:`,
        err instanceof Error ? err.message : err
      );
    }
  } else {
    const readiness = inspectAiProviderReadiness(env as Record<string, string | undefined>);
    if (readiness.vertexAi.ready || readiness.aiStudio.ready) {
      try {
        const routedContents = inlineVideo
          ? [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: inlineVideo.mimeType,
                      data: inlineVideo.base64,
                    },
                  },
                  { text: promptPack.contents },
                ],
              },
            ]
          : promptPack.contents;

        const routed = await executeRoutedGenerateContent({
          task: 'director-audit',
          ...(hasVisualFrames
            ? { modelOverride: TIER_2_CREATIVE_MODEL, highDetailVideo: false }
            : {}),
          params: {
            contents: routedContents,
            config: {
              systemInstruction: promptPack.systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: GLOBAL_REEL_ANALYSIS_RESPONSE_SCHEMA,
            },
          },
        });

        const rawText = (routed.response?.text || '').trim();
        const parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        const normalized = normalizeReelAiBreakdown({
          ...parsed,
          analysisVersion: targetAnalysisVersion,
          dnaAgnostic: true,
          hasVisualFrames,
          analysisDepth: promptPack.analysisDepth,
          ...(hasVisualFrames ? {} : { visualBlueprint: null }),
          ...(estimatedDurationSec ? { estimatedDurationSec } : {}),
          generatedAt: nowIso,
        });
        if (normalized) {
          breakdown = normalized;
          usedFallback = false;
        }
      } catch (err) {
        console.warn(
          `[ReelAiAnalyze] Gemini breakdown fallback used for ${shortcode}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  const upgradedFormatFields =
    hasVisualFrames && breakdown.detectedFormat
      ? {
          video_format: breakdown.detectedFormat,
          format_source: 'ai_vision' as const,
          format_confidence: 0.92,
        }
      : {};

  // Language isolation: cache non-English breakdowns in memory keyed by `${shortcode}::${uiLanguage}`
  // and only persist canonical English breakdowns to shared `global_reels.ai_breakdown`.
  if (uiLanguage !== 'en') {
    if (!usedFallback) {
      setBoundedMapEntry(
        reelAiBreakdownByLangCache,
        langCacheKey,
        { breakdown, cachedAtMs: (deps?.nowMs ?? Date.now)() },
        REEL_AI_BREAKDOWN_LANG_CACHE_MAX
      );
    }
    return {
      breakdown,
      reel: { ...reel, ai_breakdown: breakdown },
      cached: false,
      usedFallback,
    };
  }

  const [updatedReel] = await safeMergeUpsertReels(
    supabase,
    [
      {
        shortcode,
        ai_breakdown: breakdown as unknown as Record<string, unknown>,
        ...(transcriptText ? { transcript: transcriptText } : {}),
        ...(estimatedDurationSec && !storedDurationSec
          ? { duration_seconds: estimatedDurationSec }
          : {}),
        ...upgradedFormatFields,
        updated_at: nowIso,
      },
    ],
    { nowIso }
  );

  return {
    breakdown,
    reel: updatedReel || { ...reel, ai_breakdown: breakdown },
    cached: false,
    usedFallback,
  };
}

// ============================================================================
// ONBOARDING AI ANALYSIS + DB-FIRST BACKGROUND VIDEORADAR BOOTSTRAP ENGINE
// ============================================================================

const OPTIONAL_USER_RADAR_COLUMNS = [
  'profile_id',
  'niche_signature',
  'voice_summary',
  'interest_tags',
  'radar_status',
  'radar_seeded_count',
  'seeded_at',
  'radar_last_error',
  'updated_at',
];

const OPTIONAL_NICHE_LOG_COLUMNS = [
  'last_scouted_at',
  'niche_label',
  'generated_keywords',
  'sub_tags',
  'query_cursors',
  'suggested_terms',
  'used_queries',
  'snowball_handles',
  'synced_handles',
  'reels_discovered',
];

/**
 * Normalizes a topic/interest tag into a clean lowercase hyphenated slug (e.g. "color-grading").
 */
export function normalizeInterestTag(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function normalizeInterestTagsList(raw: unknown, maxItems = 6): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const slug = normalizeInterestTag(typeof item === 'string' ? item : String(item || ''));
    if (!slug || slug.length < 2 || seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Builds the full set of tag variations (canonical snake_case niche_key, hyphenated interest slugs,
 * and snake_case interest equivalents) for matching `global_reels.niche_tags` reliably.
 */
export function buildExpandedRadarMatchTags(
  nicheKey: string,
  interestTags: readonly string[] = []
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string | null | undefined) => {
    const trimmed = String(raw || '').trim().toLowerCase();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };

  const canonical = normalizeNicheKey(nicheKey);
  if (canonical) {
    add(canonical);
    add(canonical.replace(/_/g, '-'));
  }
  for (const tag of interestTags) {
    const slug = normalizeInterestTag(tag);
    if (slug) {
      add(slug);
      const snake = normalizeNicheKey(slug);
      if (snake) add(snake);
    }
  }
  return out;
}

function buildDeterministicOnboardingRadarProfile(
  input: OnboardingRadarAnalysisInput
): OnboardingRadarAnalysisResult {
  const nicheCandidates = [
    ...(Array.isArray(input.customNiches) ? input.customNiches : []),
    ...(Array.isArray(input.niches) ? input.niches : []),
    input.niche || '',
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const primaryLabel = nicheCandidates[0] || 'Creator Content & Short-Form Video';
  const niche_label = primaryLabel.slice(0, 90);
  const niche_key = normalizeNicheKey(niche_label) || 'creator_content';

  const voices = Array.isArray(input.brandVoices)
    ? input.brandVoices.map((v) => String(v || '').trim()).filter(Boolean)
    : [];
  const cadence = String(input.speakingCadence || '').trim();
  const explicitVoiceDna = String(input.voiceDnaSummary || '').trim();
  const voiceParts: string[] = [];
  if (explicitVoiceDna) {
    voiceParts.push(explicitVoiceDna);
  } else {
    if (voices.length > 0) voiceParts.push(`Tone: ${voices.slice(0, 3).join(', ')}.`);
    if (cadence) voiceParts.push(`Cadence: ${cadence}.`);
    if (input.targetAudience?.trim()) {
      voiceParts.push(`Speaks directly to ${input.targetAudience.trim().slice(0, 120)}.`);
    }
  }
  const voice_summary =
    voiceParts.join(' ').trim().slice(0, 360) ||
    `Direct, practical ${niche_label} creator voice built for high-retention short-form Reels.`;

  const rawTagSources = [
    ...(Array.isArray(input.customNiches) ? input.customNiches : []),
    ...(Array.isArray(input.niches) ? input.niches : []),
    ...(Array.isArray(input.occupationsSkills) ? input.occupationsSkills : []),
    ...(Array.isArray(input.businessModels) ? input.businessModels : []),
    ...niche_label.split(/[,/&+]+/),
  ];

  const tags: string[] = [];
  const seen = new Set<string>();
  const pushTag = (raw: string) => {
    const slug = normalizeInterestTag(raw);
    if (!slug || slug.length < 3 || seen.has(slug)) return;
    seen.add(slug);
    tags.push(slug);
  };

  for (const source of rawTagSources) {
    pushTag(source);
    if (tags.length >= 6) break;
  }

  // Pad to at least 4 tags using meaningful words from label/audience/offer
  if (tags.length < 4) {
    const extraWords = `${niche_label} ${input.targetAudience || ''} ${input.coreOffer || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !['with', 'that', 'this', 'from', 'your', 'about'].includes(w));
    for (const w of extraWords) {
      pushTag(w);
      if (tags.length >= 4) break;
    }
  }

  const defaults = ['short-form-video', 'content-strategy', 'viral-hooks', 'creator-growth'];
  for (const fallback of defaults) {
    if (tags.length >= 4) break;
    pushTag(fallback);
  }

  return {
    niche_label,
    niche_key,
    voice_summary,
    interest_tags: tags.slice(0, 6),
  };
}

/**
 * Runs ONE structured server-side Gemini analysis (`gemini-4-hydrogen`) on onboarding inputs
 * to produce `niche_label`, `niche_key`, `voice_summary`, and 4–6 normalized `interest_tags`.
 */
export async function analyzeOnboardingRadarProfile(
  input: OnboardingRadarAnalysisInput,
  deps?: ReelsServiceDependencies
): Promise<OnboardingRadarAnalysisResult> {
  const fallback = buildDeterministicOnboardingRadarProfile(input);

  if (deps?.analyzeOnboardingProfile) {
    const custom = await deps.analyzeOnboardingProfile(input);
    const label = String(custom.niche_label || '').trim().slice(0, 90) || fallback.niche_label;
    const key = normalizeNicheKey(custom.niche_key || label) || fallback.niche_key;
    const tags = normalizeInterestTagsList(custom.interest_tags, 6);
    const paddedTags =
      tags.length >= 4
        ? tags
        : normalizeInterestTagsList([...tags, ...fallback.interest_tags], 6);
    return {
      niche_label: label,
      niche_key: key,
      voice_summary: String(custom.voice_summary || '').trim().slice(0, 360) || fallback.voice_summary,
      interest_tags: paddedTags,
    };
  }

  const env = deps?.env ?? process.env;
  const readiness = inspectAiProviderReadiness(env as Record<string, string | undefined>);
  if (!readiness.vertexAi.ready && !readiness.aiStudio.ready) {
    return fallback;
  }

  try {
    const summaryPayload = {
      niche: input.niche || '',
      niches: (input.niches || []).slice(0, 6),
      customNiches: (input.customNiches || []).slice(0, 6),
      occupationsSkills: (input.occupationsSkills || []).slice(0, 6),
      businessModels: (input.businessModels || []).slice(0, 4),
      brandVoices: (input.brandVoices || []).slice(0, 5),
      speakingCadence: input.speakingCadence || '',
      targetAudience: (input.targetAudience || '').slice(0, 240),
      coreOffer: (input.coreOffer || '').slice(0, 240),
      primaryGrowthObjective: input.primaryGrowthObjective || '',
      voiceDnaSummary: (input.voiceDnaSummary || '').slice(0, 280),
      writingSample: (input.writingSample || '').slice(0, 360),
    };

    const profileUiLang = normalizeUiLanguage(
      (input as OnboardingRadarAnalysisInput & { uiLanguage?: UiLanguage }).uiLanguage ?? 'en'
    );
    const profileLangDirective = buildAiLanguageDirective({
      uiLanguage: profileUiLang,
      scope: 'all_fields',
    });

    const routed = await executeRoutedGenerateContent({
      task: 'style-analyze',
      reasoningOverride: 'low',
      params: {
        contents: `Analyze this creator onboarding profile and return clean structured VideoRadar metadata:\n${JSON.stringify(summaryPayload)}\n\nRules:\n- niche_label: 2 to 6 words, crisp human-readable niche (e.g., "Solo Filmmaking & Camera Lighting").\n- voice_summary: 1 to 2 concise sentences capturing their speaking tone, cadence, and Voice DNA.\n- interest_tags: 4 to 6 specific lowercase hyphenated topic slugs (e.g., "color-grading", "davinci-resolve", "sony-cameras", "cinematic-lighting") that match high-performing Instagram Reels sub-topics in their niche.\n- ${profileLangDirective}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              niche_label: { type: Type.STRING },
              voice_summary: { type: Type.STRING },
              interest_tags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['niche_label', 'voice_summary', 'interest_tags'],
          },
        },
      },
    });

    const rawText = (routed.response?.text || '').trim();
    const parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    const niche_label =
      typeof parsed.niche_label === 'string' && parsed.niche_label.trim().length >= 3
        ? parsed.niche_label.trim().slice(0, 90)
        : fallback.niche_label;
    const niche_key = normalizeNicheKey(niche_label) || fallback.niche_key;
    const voice_summary =
      typeof parsed.voice_summary === 'string' && parsed.voice_summary.trim().length >= 8
        ? parsed.voice_summary.trim().slice(0, 360)
        : fallback.voice_summary;
    const aiTags = normalizeInterestTagsList(parsed.interest_tags, 6);
    const interest_tags =
      aiTags.length >= 4
        ? aiTags
        : normalizeInterestTagsList([...aiTags, ...fallback.interest_tags], 6);

    return {
      niche_label,
      niche_key,
      voice_summary,
      interest_tags,
    };
  } catch (err) {
    console.warn(
      '[RadarAnalyze] Gemini onboarding analysis fallback used:',
      err instanceof Error ? err.message : err
    );
    return fallback;
  }
}

async function upsertNicheSyncLog(
  supabase: SupabaseClient,
  row: NicheSyncLogRow
): Promise<void> {
  const cleanKey = normalizeNicheKey(row.niche_key);
  if (cleanKey) {
    const prevMem = nicheDiscoveryStateMemory.get(cleanKey);
    nicheDiscoveryStateMemory.set(cleanKey, {
      ...prevMem,
      ...row,
      niche_key: cleanKey,
    });
  }

  let payload: Array<Record<string, unknown>> = [{ ...(row as unknown as Record<string, unknown>) }];
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const { error } = await supabase
        .from('niche_sync_log')
        .upsert(payload[0], { onConflict: 'niche_key' });
      if (!error) return;
      const { stripped, removedAny } = stripUnknownColumnFromRows(
        payload,
        String(error.message || ''),
        OPTIONAL_NICHE_LOG_COLUMNS
      );
      if (!removedAny) return;
      payload = stripped;
    } catch {
      return;
    }
  }
}

export async function getUserRadarProfile(
  userId: string,
  deps?: ReelsServiceDependencies,
  opts?: {
    profileId?: string | null;
    expectedNicheKey?: string | null;
    expectedNicheSignature?: string | null;
  }
): Promise<UserRadarProfileRow | null> {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return null;
  const cleanProfileId = String(opts?.profileId || '').trim() || 'default';
  const scopeKey = normalizeRadarProfileScopeKey(cleanUserId, cleanProfileId);
  const expectedKey = normalizeNicheKey(opts?.expectedNicheKey);
  const expectedSig = String(opts?.expectedNicheSignature || '').trim();

  const memCandidate =
    radarProfileMemoryFallback.get(scopeKey) ||
    (cleanProfileId === 'default' ? radarProfileMemoryFallback.get(cleanUserId) : undefined) ||
    null;
  if (memCandidate) {
    const sigMismatch =
      Boolean(expectedSig && memCandidate.niche_signature && memCandidate.niche_signature !== expectedSig);
    const keyMismatch =
      Boolean(expectedKey && memCandidate.niche_key && memCandidate.niche_key !== expectedKey);
    if (sigMismatch || keyMismatch) {
      radarProfileMemoryFallback.delete(scopeKey);
    }
  }

  try {
    const supabase = requireSupabase(deps);
    let queryRes =
      cleanProfileId !== 'default'
        ? await supabase
            .from('user_radar_profiles')
            .select('*')
            .eq('user_id', cleanUserId)
            .eq('profile_id', cleanProfileId)
            .maybeSingle()
        : await supabase
            .from('user_radar_profiles')
            .select('*')
            .eq('user_id', cleanUserId)
            .maybeSingle();

    if (
      queryRes.error &&
      cleanProfileId !== 'default' &&
      String(queryRes.error.message || '').toLowerCase().includes('profile_id')
    ) {
      queryRes = await supabase
        .from('user_radar_profiles')
        .select('*')
        .eq('user_id', cleanUserId)
        .maybeSingle();
    }

    const { data, error } = queryRes;

    if (!error && data) {
      const row = data as Partial<UserRadarProfileRow>;
      const rowProfileId = typeof row.profile_id === 'string' ? row.profile_id.trim() : '';
      const rowNicheKey = normalizeNicheKey(row.niche_key || row.niche_label) || '';
      const rowSignature = typeof row.niche_signature === 'string' ? row.niche_signature.trim() : '';

      const profileMismatch =
        cleanProfileId !== 'default' &&
        ((rowProfileId && rowProfileId !== cleanProfileId) ||
          (!rowProfileId && (!expectedKey || rowNicheKey !== expectedKey)));
      const signatureMismatch = Boolean(expectedSig && rowSignature && rowSignature !== expectedSig);
      const nicheMismatch = Boolean(expectedKey && rowNicheKey && rowNicheKey !== expectedKey);

      if (!profileMismatch && !signatureMismatch && !nicheMismatch) {
        const normalized: UserRadarProfileRow = {
          user_id: cleanUserId,
          profile_id: rowProfileId || cleanProfileId,
          niche_key: rowNicheKey,
          niche_label: String(row.niche_label || '').trim(),
          niche_signature: rowSignature || expectedSig || null,
          voice_summary: typeof row.voice_summary === 'string' ? row.voice_summary : null,
          interest_tags: normalizeInterestTagsList(row.interest_tags, 6),
          radar_status:
            row.radar_status === 'seeding' ||
            row.radar_status === 'ready' ||
            row.radar_status === 'error'
              ? row.radar_status
              : 'idle',
          radar_seeded_count:
            typeof row.radar_seeded_count === 'number' && Number.isFinite(row.radar_seeded_count)
              ? Math.max(0, Math.round(row.radar_seeded_count))
              : 0,
          seeded_at: typeof row.seeded_at === 'string' ? row.seeded_at : null,
          radar_last_error: typeof row.radar_last_error === 'string' ? row.radar_last_error : null,
          updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
        };
        radarProfileMemoryFallback.set(scopeKey, normalized);
        return normalized;
      }
    }
  } catch {
    // Fall back gracefully to in-memory mirror if table not provisioned yet
  }

  const fallback =
    radarProfileMemoryFallback.get(scopeKey) ??
    (cleanProfileId === 'default' ? radarProfileMemoryFallback.get(cleanUserId) : undefined) ??
    null;
  if (!fallback) return null;
  if (expectedSig && fallback.niche_signature && fallback.niche_signature !== expectedSig) {
    return null;
  }
  if (expectedKey && fallback.niche_key && fallback.niche_key !== expectedKey) {
    return null;
  }
  return fallback;
}

export async function upsertUserRadarProfile(
  patch: Partial<UserRadarProfileRow> & { user_id: string },
  deps?: ReelsServiceDependencies
): Promise<UserRadarProfileRow> {
  const cleanUserId = String(patch.user_id || '').trim();
  const cleanProfileId = String(patch.profile_id || '').trim() || 'default';
  const scopeKey = normalizeRadarProfileScopeKey(cleanUserId, cleanProfileId);
  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();
  const existing = await getUserRadarProfile(cleanUserId, deps, {
    profileId: cleanProfileId,
    expectedNicheKey: patch.niche_key || patch.niche_label || undefined,
    expectedNicheSignature: patch.niche_signature || undefined,
  });

  const merged: UserRadarProfileRow = {
    user_id: cleanUserId,
    profile_id: cleanProfileId,
    niche_key:
      normalizeNicheKey(patch.niche_key || patch.niche_label) ||
      existing?.niche_key ||
      '',
    niche_label:
      (typeof patch.niche_label === 'string' && patch.niche_label.trim()) ||
      existing?.niche_label ||
      '',
    niche_signature:
      patch.niche_signature !== undefined
        ? patch.niche_signature
        : existing?.niche_signature ?? null,
    voice_summary:
      patch.voice_summary !== undefined
        ? patch.voice_summary
        : existing?.voice_summary ?? null,
    interest_tags:
      patch.interest_tags !== undefined
        ? normalizeInterestTagsList(patch.interest_tags, 6)
        : existing?.interest_tags ?? [],
    radar_status: patch.radar_status ?? existing?.radar_status ?? 'idle',
    radar_seeded_count:
      typeof patch.radar_seeded_count === 'number' && Number.isFinite(patch.radar_seeded_count)
        ? Math.max(0, Math.round(patch.radar_seeded_count))
        : existing?.radar_seeded_count ?? 0,
    seeded_at: patch.seeded_at !== undefined ? patch.seeded_at : existing?.seeded_at ?? null,
    radar_last_error:
      patch.radar_last_error !== undefined
        ? patch.radar_last_error
        : existing?.radar_last_error ?? null,
    updated_at: patch.updated_at || nowIso,
  };

  radarProfileMemoryFallback.set(scopeKey, merged);
  if (cleanProfileId === 'default') {
    radarProfileMemoryFallback.set(cleanUserId, merged);
  }

  try {
    const supabase = requireSupabase(deps);
    let payload: Array<Record<string, unknown>> = [{ ...(merged as unknown as Record<string, unknown>) }];
    for (let attempt = 0; attempt < 8; attempt++) {
      const { error } = await supabase
        .from('user_radar_profiles')
        .upsert(payload[0], { onConflict: 'user_id' });
      if (!error) break;
      const { stripped, removedAny } = stripUnknownColumnFromRows(
        payload,
        String(error.message || ''),
        OPTIONAL_USER_RADAR_COLUMNS
      );
      if (!removedAny) {
        console.warn('[RadarProfile] user_radar_profiles upsert warning:', error.message);
        break;
      }
      payload = stripped;
    }
  } catch (err) {
    console.warn(
      '[RadarProfile] user_radar_profiles persistence warning:',
      err instanceof Error ? err.message : err
    );
  }

  return merged;
}

export async function getNicheScoutCooldownStatus(
  nicheKeyOrLabel: string | null | undefined,
  deps?: ReelsServiceDependencies
): Promise<{
  nicheKey: string;
  cooldownRemainingMs: number;
  nextScoutAllowedAt: string | null;
  lastScoutedAt: string | null;
}> {
  const nicheKey = normalizeNicheKey(nicheKeyOrLabel);
  if (!nicheKey) {
    return {
      nicheKey: '',
      cooldownRemainingMs: 0,
      nextScoutAllowedAt: null,
      lastScoutedAt: null,
    };
  }
  const nowMs = (deps?.nowMs ?? Date.now)();
  try {
    const supabase = requireSupabase(deps);
    const { data: logRaw } = await supabase
      .from('niche_sync_log')
      .select('*')
      .eq('niche_key', nicheKey)
      .maybeSingle();
    const log = logRaw as NicheSyncLogRow | null;
    const lastIso = log?.last_scouted_at || log?.last_synced_at || null;
    const lastMs = lastIso ? Date.parse(lastIso) : Number.NaN;
    if (Number.isFinite(lastMs)) {
      const elapsed = nowMs - lastMs;
      const remaining = Math.max(0, MANUAL_SCOUT_COOLDOWN_MS - elapsed);
      return {
        nicheKey,
        cooldownRemainingMs: remaining,
        nextScoutAllowedAt:
          remaining > 0 ? new Date(lastMs + MANUAL_SCOUT_COOLDOWN_MS).toISOString() : null,
        lastScoutedAt: lastIso,
      };
    }
  } catch {
    // Ignore if table unavailable
  }

  return {
    nicheKey,
    cooldownRemainingMs: 0,
    nextScoutAllowedAt: null,
    lastScoutedAt: null,
  };
}

export async function getUserRadarStatus(
  userId: string,
  deps?: ReelsServiceDependencies,
  opts?: {
    profileId?: string | null;
    nicheKey?: string | null;
    nicheSignature?: string | null;
  }
): Promise<UserRadarStatusResult> {
  const cleanProfileId = String(opts?.profileId || '').trim() || 'default';
  const profile = await getUserRadarProfile(userId, deps, {
    profileId: cleanProfileId,
    expectedNicheKey: opts?.nicheKey,
    expectedNicheSignature: opts?.nicheSignature,
  });
  if (!profile) {
    return {
      radarStatus: 'idle',
      profileId: cleanProfileId,
      nicheKey: null,
      nicheLabel: null,
      nicheSignature: opts?.nicheSignature ?? null,
      voiceSummary: null,
      interestTags: [],
      seededCount: 0,
      seededAt: null,
      lastError: null,
      cooldownRemainingMs: 0,
      nextScoutAllowedAt: null,
    };
  }

  const cooldown = await getNicheScoutCooldownStatus(profile.niche_key, deps);
  return {
    radarStatus: profile.radar_status,
    profileId: profile.profile_id || cleanProfileId,
    nicheKey: profile.niche_key || null,
    nicheLabel: profile.niche_label || null,
    nicheSignature: profile.niche_signature ?? opts?.nicheSignature ?? null,
    voiceSummary: profile.voice_summary ?? null,
    interestTags: profile.interest_tags || [],
    seededCount: profile.radar_seeded_count || 0,
    seededAt: profile.seeded_at ?? null,
    lastError: profile.radar_last_error ?? null,
    cooldownRemainingMs: cooldown.cooldownRemainingMs,
    nextScoutAllowedAt: cooldown.nextScoutAllowedAt,
  };
}

/**
 * Parses ScrapeCreators `/v1/instagram/search/profiles` responses into clean public handles,
 * filtering out low-reach accounts whenever follower count is present (`followers_count < minFollowers`).
 */
export function parseScrapeCreatorsProfileSearchPayload(
  payload: unknown,
  maxHandles = 4,
  minFollowers = MIN_HIGH_REACH_CREATOR_FOLLOWERS
): string[] {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
  const candidateArrays: unknown[] = [
    root.users,
    root.profiles,
    root.items,
    root.results,
    dataObj?.users,
    dataObj?.profiles,
    dataObj?.items,
    dataObj?.results,
    Array.isArray(payload) ? payload : null,
  ];

  const rawItems: Array<Record<string, unknown>> = [];
  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      for (const entry of arr) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const nested =
          obj.user && typeof obj.user === 'object'
            ? (obj.user as Record<string, unknown>)
            : obj.profile && typeof obj.profile === 'object'
              ? (obj.profile as Record<string, unknown>)
              : obj;
        rawItems.push(nested);
      }
      if (rawItems.length > 0) break;
    }
  }

  const seen = new Set<string>();
  const handles: string[] = [];
  for (const item of rawItems) {
    if (item.is_private === true) continue;

    // If follower count is provided in the profile search payload, filter to creators with real reach (>= minFollowers)
    const edgeFollowedBy =
      item.edge_followed_by && typeof item.edge_followed_by === 'object'
        ? (item.edge_followed_by as Record<string, unknown>)
        : null;
    const rawFollowers =
      item.follower_count ??
      item.followers_count ??
      item.followersCount ??
      edgeFollowedBy?.count;
    if (rawFollowers !== undefined && rawFollowers !== null) {
      const followersCount = toSafeCount(rawFollowers);
      if (followersCount > 0 && followersCount < minFollowers) {
        continue;
      }
    }

    const rawHandle = String(item.username || item.handle || '').trim();
    const handle = normalizeInstagramHandle(rawHandle);
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    handles.push(handle);
    if (handles.length >= maxHandles) break;
  }
  return handles;
}

async function queryMatchingReadyReelsInDb(
  supabase: SupabaseClient,
  nicheKey: string,
  interestTags: readonly string[],
  deps?: ReelsServiceDependencies,
  targetLanguage?: string
): Promise<GlobalReelRow[]> {
  const matchTagSet = new Set(buildExpandedRadarMatchTags(nicheKey, interestTags));
  if (matchTagSet.size === 0) return [];

  const r2Cfg = getR2Config(deps?.env ?? process.env);
  const r2TlsTripped = getR2TlsCircuitStatus(r2Cfg.endpoint).tripped;

  const { data, error } = await supabase
    .from('global_reels')
    .select('*')
    .order('outlier_score', { ascending: false, nullsFirst: false })
    .limit(400);

  if (error || !Array.isArray(data)) return [];

  return (data as GlobalReelRow[]).filter((row) => {
    if (!r2TlsTripped && (!row.thumb_r2_url || !String(row.thumb_r2_url).trim())) return false;
    if (!evaluateGlobalReelRowQuality(row, targetLanguage).allowed) return false;
    const tags = Array.isArray(row.niche_tags)
      ? row.niche_tags.map((t) => String(t || '').trim().toLowerCase())
      : [];
    return tags.some((t) => matchTagSet.has(t));
  });
}

async function autoLinkTopNicheCreatorsIfZeroTracked(
  _supabase: SupabaseClient,
  _userId: string,
  _nicheKey: string,
  _interestTags: readonly string[],
  _matchedReels: readonly GlobalReelRow[],
  _deps?: ReelsServiceDependencies
): Promise<number> {
  // Pass 5 strict rule: Fresh accounts MUST start with 0 auto-tracked creators.
  // Creators are tracked strictly when the user explicitly clicks Track.
  return 0;
}

async function preCacheTopOutlierVideos(
  reels: readonly GlobalReelRow[],
  maxCount: number,
  deps?: ReelsServiceDependencies
): Promise<void> {
  if (deps?.skipBackgroundWorkers) return;
  const env = deps?.env ?? process.env;
  const r2Cfg = getR2Config(env);
  if (!r2Cfg.configured || (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)) {
    return;
  }

  const candidates = [...reels]
    .filter((r) => !r.video_cached || !r.video_r2_url)
    .sort((a, b) => {
      const ao = a.outlier_score ?? 0;
      const bo = b.outlier_score ?? 0;
      if (bo !== ao) return bo - ao;
      return (b.views || 0) - (a.views || 0);
    })
    .slice(0, maxCount);

  if (candidates.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(AUTO_PRECACHE_CONCURRENCY, candidates.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < candidates.length) {
      if (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped) break;
      const idx = cursor++;
      const reel = candidates[idx];
      if (!reel) break;
      try {
        await ensureReelVideoCached(reel.shortcode, deps);
      } catch (err) {
        if (!isR2TlsHandshakeError(err)) {
          console.warn(
            `[RadarBootstrap] Pre-cache MP4 warning for ${reel.shortcode}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
    }
  });
  await Promise.allSettled(workers);
}

/**
 * Smart DB-First VideoRadar Batching Engine (`POST /api/radar/bootstrap`):
 * - Guarded by `inFlightBootstraps` lock keyed by `nicheKey`
 * - Step A: Shared Supabase DB first (>= 16 matching Reels with R2 thumbs -> 0 external calls!)
 * - Step B: Cold-niche batch seed (< 16 DB Reels and not scouted within 7 days)
 */
export async function bootstrapUserVideoRadar(
  params: {
    userId: string;
    profileId?: string;
    nicheSignature?: string;
    secondaryNiches?: string[];
    targetAudience?: string;
    nicheKey?: string;
    nicheLabel: string;
    interestTags?: string[];
    voiceSummary?: string;
    awaitBackground?: boolean;
    dnaEnvelopeBlock?: string | null;
    targetLanguage?: string;
    allowLiveScout?: boolean;
  },
  deps?: ReelsServiceDependencies
): Promise<RadarBootstrapResult> {
  const userId = String(params.userId || '').trim();
  const profileId = String(params.profileId || '').trim() || 'default';
  const nicheLabel = String(params.nicheLabel || params.nicheKey || '').trim().slice(0, 90);
  const nicheKey = normalizeNicheKey(params.nicheKey || nicheLabel);
  if (!nicheKey) {
    throw new Error('Provide a valid nicheKey or nicheLabel to bootstrap VideoRadar.');
  }
  const interestTags = normalizeInterestTagsList(params.interestTags, 6);
  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  const effectiveSignature =
    String(params.nicheSignature || '').trim() ||
    computeRadarNicheSignature({
      primaryNiche: nicheLabel || nicheKey,
      secondaryNiches: params.secondaryNiches,
      targetAudience: params.targetAudience,
      language: effectiveTargetLanguage,
    });
  if (userId) {
    invalidateForYouFeedCache({ userId, profileId });
    lastProfileNicheSignatureMap.set(
      normalizeRadarProfileScopeKey(userId, profileId),
      effectiveSignature
    );
  }
  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  // Step A — Shared Supabase Database First (0 Credits Whenever Possible)
  const matchingDbReels = await queryMatchingReadyReelsInDb(
    supabase,
    nicheKey,
    interestTags,
    deps,
    effectiveTargetLanguage
  );
  if (matchingDbReels.length >= BOOTSTRAP_MIN_READY_REELS) {
    const linkedCreatorsCount = await autoLinkTopNicheCreatorsIfZeroTracked(
      supabase,
      userId,
      nicheKey,
      interestTags,
      matchingDbReels,
      deps
    );
    if (userId) {
      await upsertUserRadarProfile(
        {
          user_id: userId,
          profile_id: profileId,
          niche_key: nicheKey,
          niche_label: nicheLabel || nicheKey,
          niche_signature: effectiveSignature,
          ...(params.voiceSummary !== undefined ? { voice_summary: params.voiceSummary } : {}),
          interest_tags: interestTags,
          radar_status: 'ready',
          radar_seeded_count: matchingDbReels.length,
          seeded_at: nowIso,
          radar_last_error: null,
          updated_at: nowIso,
        },
        deps
      );
    }
    return {
      source: 'database',
      radarStatus: 'ready',
      count: matchingDbReels.length,
      nicheKey,
      nicheLabel: nicheLabel || nicheKey,
      nicheSignature: effectiveSignature,
      interestTags,
      creditsUsed: 0,
      linkedCreatorsCount,
    };
  }

  // Step B — Check 7-day niche_sync_log cooldown before spending any ScrapeCreators credits
  const existingLog = await getNicheSyncLogWithMemory(supabase, nicheKey);

  const lastScoutIso = existingLog?.last_scouted_at || existingLog?.last_synced_at || null;
  const lastScoutMs = lastScoutIso ? Date.parse(lastScoutIso) : Number.NaN;
  const scoutedWithin7Days =
    Number.isFinite(lastScoutMs) && nowMs - lastScoutMs < BOOTSTRAP_NICHE_SCOUT_COOLDOWN_MS;

  if (scoutedWithin7Days) {
    const linkedCreatorsCount = await autoLinkTopNicheCreatorsIfZeroTracked(
      supabase,
      userId,
      nicheKey,
      interestTags,
      matchingDbReels,
      deps
    );
    if (userId) {
      await upsertUserRadarProfile(
        {
          user_id: userId,
          profile_id: profileId,
          niche_key: nicheKey,
          niche_label: nicheLabel || existingLog?.niche_label || nicheKey,
          niche_signature: effectiveSignature,
          ...(params.voiceSummary !== undefined ? { voice_summary: params.voiceSummary } : {}),
          interest_tags: interestTags,
          radar_status: 'ready',
          radar_seeded_count: matchingDbReels.length,
          seeded_at: nowIso,
          radar_last_error: null,
          updated_at: nowIso,
        },
        deps
      );
    }
    return {
      source: 'database',
      radarStatus: 'ready',
      count: matchingDbReels.length,
      nicheKey,
      nicheLabel: nicheLabel || existingLog?.niche_label || nicheKey,
      nicheSignature: effectiveSignature,
      interestTags,
      creditsUsed: 0,
      linkedCreatorsCount,
      skippedRecentScout: true,
    };
  }

  // Free-tier / cache-only guard: never trigger live ScrapeCreators seeding.
  if (params.allowLiveScout === false) {
    const linkedCreatorsCount = await autoLinkTopNicheCreatorsIfZeroTracked(
      supabase,
      userId,
      nicheKey,
      interestTags,
      matchingDbReels,
      deps
    );
    if (userId) {
      await upsertUserRadarProfile(
        {
          user_id: userId,
          profile_id: profileId,
          niche_key: nicheKey,
          niche_label: nicheLabel || existingLog?.niche_label || nicheKey,
          niche_signature: effectiveSignature,
          ...(params.voiceSummary !== undefined ? { voice_summary: params.voiceSummary } : {}),
          interest_tags: interestTags,
          radar_status: 'ready',
          radar_seeded_count: matchingDbReels.length,
          seeded_at: nowIso,
          radar_last_error: null,
          updated_at: nowIso,
        },
        deps
      );
    }
    return {
      source: 'database',
      radarStatus: 'ready',
      count: matchingDbReels.length,
      nicheKey,
      nicheLabel: nicheLabel || existingLog?.niche_label || nicheKey,
      nicheSignature: effectiveSignature,
      interestTags,
      creditsUsed: 0,
      linkedCreatorsCount,
      skippedRecentScout: true,
    };
  }

  // Mark user's radar status as 'seeding' immediately before launching cold-niche batch job
  if (userId) {
    await upsertUserRadarProfile(
      {
        user_id: userId,
        profile_id: profileId,
        niche_key: nicheKey,
        niche_label: nicheLabel || nicheKey,
        niche_signature: effectiveSignature,
        ...(params.voiceSummary !== undefined ? { voice_summary: params.voiceSummary } : {}),
        interest_tags: interestTags,
        radar_status: 'seeding',
        radar_seeded_count: matchingDbReels.length,
        radar_last_error: null,
        updated_at: nowIso,
      },
      deps
    );
  }

  const finalizeUserAfterSeed = async (seedOutcome: {
    count: number;
    creditsUsed: number;
    error: string | null;
  }): Promise<RadarBootstrapResult> => {
    const finishIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();
    const freshMatched = await queryMatchingReadyReelsInDb(
      supabase,
      nicheKey,
      interestTags,
      deps,
      effectiveTargetLanguage
    );
    const effectiveCount = Math.max(freshMatched.length, seedOutcome.count);
    const linkedCreatorsCount = await autoLinkTopNicheCreatorsIfZeroTracked(
      supabase,
      userId,
      nicheKey,
      interestTags,
      freshMatched,
      deps
    );

    const finalStatus: RadarProfileStatus =
      seedOutcome.error && effectiveCount === 0 ? 'error' : 'ready';

    if (userId) {
      await upsertUserRadarProfile(
        {
          user_id: userId,
          profile_id: profileId,
          niche_key: nicheKey,
          niche_label: nicheLabel || nicheKey,
          niche_signature: effectiveSignature,
          ...(params.voiceSummary !== undefined ? { voice_summary: params.voiceSummary } : {}),
          interest_tags: interestTags,
          radar_status: finalStatus,
          radar_seeded_count: effectiveCount,
          seeded_at: finalStatus === 'ready' ? finishIso : null,
          radar_last_error: seedOutcome.error,
          updated_at: finishIso,
        },
        deps
      );
      invalidateForYouFeedCache({ userId, profileId });
    }

    return {
      source: 'cold_seed',
      radarStatus: finalStatus,
      count: effectiveCount,
      nicheKey,
      nicheLabel: nicheLabel || nicheKey,
      nicheSignature: effectiveSignature,
      interestTags,
      creditsUsed: seedOutcome.creditsUsed,
      linkedCreatorsCount,
      lastError: seedOutcome.error,
    };
  };

  let sharedSeedPromise = inFlightBootstraps.get(nicheKey);
  if (!sharedSeedPromise) {
    const runColdSeed = (async (): Promise<{
      count: number;
      creditsUsed: number;
      error: string | null;
    }> => {
      try {
        const batchRes = await runHighViewNicheDiscoveryBatch(
          {
            nicheLabel: nicheLabel || nicheKey,
            nicheKey,
            interestTags,
            minViews: DEFAULT_DISCOVERY_MIN_VIEWS,
            maxApiCalls: MAX_DISCOVERY_API_CALLS_PER_BATCH,
            targetFillReels: DISCOVERY_TARGET_FILL_REELS,
            updateScoutTimestamp: true,
            targetLanguage: effectiveTargetLanguage,
            ...(params.dnaEnvelopeBlock ? { dnaEnvelopeBlock: params.dnaEnvelopeBlock } : {}),
          },
          { ...deps, skipBackgroundWorkers: true }
        );

        // Silently pre-cache MP4s for top 6 highest-outlier Reels to R2
        await preCacheTopOutlierVideos(batchRes.reels, BOOTSTRAP_PRECACHE_TOP_N, deps);

        return {
          count: batchRes.reels.length,
          creditsUsed: batchRes.creditsUsed,
          error: null,
        };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'VideoRadar initial batch seeding failed.';
        console.warn(`[RadarBootstrap] Cold seed error for "${nicheKey}":`, message);
        return {
          count: 0,
          creditsUsed: 0,
          error: message.slice(0, 280),
        };
      }
    })();

    sharedSeedPromise = runColdSeed;
    inFlightBootstraps.set(nicheKey, runColdSeed);
    void runColdSeed.finally(() => {
      if (inFlightBootstraps.get(nicheKey) === runColdSeed) {
        inFlightBootstraps.delete(nicheKey);
      }
    });
  }

  if (params.awaitBackground) {
    const outcome = await sharedSeedPromise;
    return finalizeUserAfterSeed(outcome);
  }

  // Fire-and-forget finalization so HTTP response returns immediately with `seeding`
  void sharedSeedPromise
    .then((outcome) => finalizeUserAfterSeed(outcome))
    .catch((err) => {
      console.warn(
        `[RadarBootstrap] Finalization error for user ${userId}:`,
        err instanceof Error ? err.message : err
      );
    });

  return {
    source: 'seeding',
    radarStatus: 'seeding',
    count: matchingDbReels.length,
    nicheKey,
    nicheLabel: nicheLabel || nicheKey,
    nicheSignature: effectiveSignature,
    interestTags,
    creditsUsed: 0,
    linkedCreatorsCount: 0,
  };
}

// ============================================================================
// FRESH MIX IMPRESSION TRACKING & CREDIT-SAFE UNIVERSAL SEARCH
// ============================================================================

function isMissingImpressionsTableError(err: unknown): boolean {
  const msg = String(
    (err && typeof err === 'object' && 'message' in err ? (err as { message?: unknown }).message : err) || ''
  ).toLowerCase();
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('user_reel_impressions') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

async function listUserReelImpressions(
  supabase: SupabaseClient,
  userId: string,
  shortcodes?: readonly string[]
): Promise<Map<string, ReelImpressionRecord>> {
  const out = new Map<string, ReelImpressionRecord>();
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return out;

  // Seed with any in-memory fallback entries first
  for (const [key, rec] of impressionMemoryFallback.entries()) {
    if (key.startsWith(`${cleanUserId}:`)) {
      out.set(rec.shortcode, rec);
    }
  }

  try {
    let q = supabase
      .from('user_reel_impressions')
      .select('user_id, shortcode, seen_count, last_seen_at, interaction')
      .eq('user_id', cleanUserId);

    if (Array.isArray(shortcodes) && shortcodes.length > 0 && shortcodes.length <= 400) {
      q = q.in('shortcode', Array.from(new Set(shortcodes)));
    } else {
      q = q.limit(1000);
    }

    const { data, error } = await q;
    if (error) {
      if (!isMissingImpressionsTableError(error)) {
        console.warn('[ReelImpressions] Read warning:', error.message);
      }
      return out;
    }

    if (Array.isArray(data)) {
      for (const raw of data as Array<Record<string, unknown>>) {
        const code = String(raw.shortcode || '').trim();
        const interaction = normalizeReelInteraction(raw.interaction) || 'viewed';
        if (!code) continue;
        const rec: ReelImpressionRecord = {
          user_id: cleanUserId,
          shortcode: code,
          seen_count:
            typeof raw.seen_count === 'number' && Number.isFinite(raw.seen_count)
              ? Math.max(1, Math.round(raw.seen_count))
              : 1,
          last_seen_at:
            typeof raw.last_seen_at === 'string' && raw.last_seen_at.trim()
              ? raw.last_seen_at
              : new Date().toISOString(),
          interaction,
        };
        out.set(code, rec);
      }
    }
  } catch (err) {
    if (!isMissingImpressionsTableError(err)) {
      console.warn('[ReelImpressions] Query exception:', err instanceof Error ? err.message : err);
    }
  }

  return out;
}

/**
 * Records batched Reel impressions (`viewed` | `played` | `skipped` | `saved`)
 * via server-side Supabase `service_role` client, preserving higher-priority
 * interactions (never downgrading `skipped` or `saved` back to `viewed`).
 */
export async function recordReelImpressions(
  params: {
    userId: string;
    items: ReadonlyArray<{ shortcode: string; interaction: unknown }>;
  },
  deps?: ReelsServiceDependencies
): Promise<{ ok: true; count: number; storage: 'supabase' | 'memory-fallback' }> {
  const cleanUserId = String(params.userId || '').trim() || 'guest';
  const normalizedItems = dedupeImpressionItems(
    (Array.isArray(params.items) ? params.items : []).map((item) => ({
      shortcode:
        extractExactInstagramShortcode(item?.shortcode) ||
        String(item?.shortcode || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64),
      interaction: item?.interaction,
    }))
  ).slice(0, 100);

  if (normalizedItems.length === 0) {
    return { ok: true, count: 0, storage: 'supabase' };
  }

  const nowIso = new Date((deps?.nowMs ?? Date.now)()).toISOString();
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(deps?.env ?? process.env);

  const existingMap = supabase
    ? await listUserReelImpressions(
        supabase,
        cleanUserId,
        normalizedItems.map((i) => i.shortcode)
      )
    : new Map<string, ReelImpressionRecord>();

  const rowsToUpsert: ReelImpressionRecord[] = normalizedItems.map((item) => {
    const prev = existingMap.get(item.shortcode) || impressionMemoryFallback.get(`${cleanUserId}:${item.shortcode}`);
    const nextRecord: ReelImpressionRecord = {
      user_id: cleanUserId,
      shortcode: item.shortcode,
      seen_count: (prev?.seen_count ?? 0) + 1,
      last_seen_at: nowIso,
      interaction: prioritizeInteraction(prev?.interaction, item.interaction),
    };
    setBoundedMapEntry(
      impressionMemoryFallback,
      `${cleanUserId}:${item.shortcode}`,
      nextRecord,
      IMPRESSION_MEMORY_FALLBACK_MAX_ENTRIES
    );
    return nextRecord;
  });

  if (!supabase) {
    invalidateForYouFeedCache({ userId: cleanUserId });
    return { ok: true, count: rowsToUpsert.length, storage: 'memory-fallback' };
  }

  try {
    const { error } = await supabase
      .from('user_reel_impressions')
      .upsert(rowsToUpsert, { onConflict: 'user_id,shortcode' });

    if (error) {
      if (isMissingImpressionsTableError(error)) {
        invalidateForYouFeedCache({ userId: cleanUserId });
        return { ok: true, count: rowsToUpsert.length, storage: 'memory-fallback' };
      }
      throw new Error(`Supabase upsert user_reel_impressions failed: ${error.message}`);
    }
    invalidateForYouFeedCache({ userId: cleanUserId });
    return { ok: true, count: rowsToUpsert.length, storage: 'supabase' };
  } catch (err) {
    if (isMissingImpressionsTableError(err)) {
      invalidateForYouFeedCache({ userId: cleanUserId });
      return { ok: true, count: rowsToUpsert.length, storage: 'memory-fallback' };
    }
    throw err;
  }
}

export function parseScrapeCreatorsProfileSearchDetails(
  payload: unknown,
  maxProfiles = 8
): Array<{
  handle: string;
  fullName: string | null;
  userId: string | null;
  avatarUrl: string | null;
  followersCount: number;
  isVerified: boolean;
}> {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
  const candidateArrays: unknown[] = [
    root.users,
    root.profiles,
    root.items,
    root.results,
    dataObj?.users,
    dataObj?.profiles,
    dataObj?.items,
    dataObj?.results,
    Array.isArray(payload) ? payload : null,
  ];

  const rawItems: Array<Record<string, unknown>> = [];
  for (const arr of candidateArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      for (const entry of arr) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const nested =
          obj.user && typeof obj.user === 'object'
            ? (obj.user as Record<string, unknown>)
            : obj.profile && typeof obj.profile === 'object'
              ? (obj.profile as Record<string, unknown>)
              : obj;
        rawItems.push(nested);
      }
      if (rawItems.length > 0) break;
    }
  }

  const seen = new Set<string>();
  const out: Array<{
    handle: string;
    fullName: string | null;
    userId: string | null;
    avatarUrl: string | null;
    followersCount: number;
    isVerified: boolean;
  }> = [];

  for (const item of rawItems) {
    if (item.is_private === true) continue;
    const handle = normalizeInstagramHandle(String(item.username || item.handle || '').trim());
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);

    const edgeFollowedBy =
      item.edge_followed_by && typeof item.edge_followed_by === 'object'
        ? (item.edge_followed_by as Record<string, unknown>)
        : null;
    const followersCount = toSafeCount(
      item.follower_count ?? item.followers_count ?? item.followersCount ?? edgeFollowedBy?.count
    );
    const fullName = pickFirstString(item.full_name, item.fullName, item.name) || null;
    const avatarUrl =
      pickFirstString(
        item.profile_pic_url_hd,
        item.profile_pic_url,
        item.profilePicUrl,
        item.avatar_url
      ) || null;

    const userId = pickFirstString(item.pk, item.id, item.user_id) || null;
    out.push({
      handle,
      fullName,
      userId,
      avatarUrl,
      followersCount,
      isVerified: Boolean(item.is_verified),
    });
    if (out.length >= maxProfiles) break;
  }

  return out;
}

export interface UniversalReelSearchParams {
  userId?: string | null;
  query: string;
  scope?: UniversalSearchScope;
  sort?:
    | 'fresh_mix'
    | 'top_views'
    | 'highest_outlier'
    | 'newest'
    | 'views'
    | 'outlier_score'
    | 'posted_at'
    | 'engagement_rate';
  seed?: string;
  live?: boolean;
  forceLive?: boolean;
  liveFirst?: boolean;
  localOnly?: boolean;
  previewOnly?: boolean;
  autoLiveIfUnder8?: boolean;
  onlyCallLiveIfLocalCountUnder?: number;
  maxApiCalls?: number;
  minViews?: number;
  cursor?: number | string | null;
  livePage?: number;
  offset?: number;
  limit?: number;
  excludeShortcodes?: string[];
  laneState?: UniversalSearchLaneState | null;
  targetLanguage?: string;
}

export interface UniversalReelSearchResult {
  mode: 'local' | 'live';
  source: 'local_cache' | 'live_instagram';
  resolved_scope: DetectedSearchIntent;
  intent: DetectedSearchIntent;
  scopeUsed: UniversalSearchScope;
  query: string;
  normalizedQuery: string;
  reels: GlobalReelRow[];
  matches?: GlobalReelRow[];
  isZeroMatch?: boolean;
  fallbackPopular?: GlobalReelRow[];
  creators: UniversalSearchCreatorMatch[];
  live_count: number;
  local_count: number;
  cached_count: number;
  cachedCount: number;
  total_matching: number;
  offset: number;
  has_more: boolean;
  has_more_local: boolean;
  can_fetch_more_live: boolean;
  next_live_page: number;
  lane_state: UniversalSearchLaneState;
  newly_added_shortcodes: string[];
  liveFetched: boolean;
  creditsUsed: number;
  keyExhausted?: boolean;
  rateLimited?: boolean;
  keyError?: string | null;
  telemetry: ScrapeCreatorsTelemetrySnapshot;
}

export function doesLiveReelMatchSearchQuery(
  reel: { creatorHandle?: string | null; title?: string | null; caption?: string | null },
  query: string,
  tokens: string[],
  strippedHandleTerm: string,
  tagKey: string
): boolean {
  const haystack = `${reel.creatorHandle || ''} ${reel.title || ''} ${reel.caption || ''}`.toLowerCase();
  if (!haystack.trim()) return false;
  const cleanLower = query.toLowerCase().trim();
  if (cleanLower && haystack.includes(cleanLower)) return true;
  if (strippedHandleTerm && haystack.includes(strippedHandleTerm)) return true;
  if (tagKey && haystack.includes(tagKey)) return true;
  if (tokens.length > 0 && tokens.some((tok) => tok.length >= 2 && haystack.includes(tok))) {
    return true;
  }
  return false;
}

/**
 * Live-First 4-Lane Waterfall Universal Search (`80–90% Live Instagram / 10–20% Local DB`):
 * - Every initial search and infinite-scroll batch actively pulls fresh Instagram Reels across up to
 *   3 ScrapeCreators calls (`cache_max_age=7d`) until >= 14 NEW unseen qualifying Reels are collected:
 *   Lane 1 ("popular") -> Lane 2 ("reels_search") -> Lane 3 ("hashtag") ->
 *   Lane 4 ("creator_snowball") -> Lane 5 ("suggested_terms").
 * - Strictly deduplicates against `excludeShortcodes`, keeps nullable `views` (never fakes 0s),
 *   bulk-upserts live rows into `global_reels` with `search_tags` ONLY (zero Brand DNA contamination),
 *   and fires R2 thumbnail mirroring + `extractAndUpsertAudioToSupabase` non-blockingly.
 */
export async function runUniversalReelSearch(
  params: UniversalReelSearchParams,
  deps?: ReelsServiceDependencies
): Promise<UniversalReelSearchResult> {
  const supabase = requireSupabase(deps);
  const env = deps?.env ?? process.env;
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;

  const userId = String(params.userId || '').trim();
  const parsedIntent = detectUniversalSearchIntent(params.query, params.scope || 'auto');
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(48, Math.round(params.limit)))
      : 20;
  const offset =
    typeof params.offset === 'number' && Number.isFinite(params.offset)
      ? Math.max(0, Math.round(params.offset))
      : 0;
  const minViews =
    typeof params.minViews === 'number' && Number.isFinite(params.minViews) && params.minViews >= 0
      ? Math.round(params.minViews)
      : 0;
  const maxApiCalls =
    typeof params.maxApiCalls === 'number' && Number.isFinite(params.maxApiCalls)
      ? Math.max(1, Math.min(3, Math.round(params.maxApiCalls)))
      : 3;
  const normalizedSort = normalizeRadarSortOption(params.sort);
  const seed = String(params.seed || 'default-session').trim() || 'default-session';
  const livePage = clampScrapeCreatorsPageOrCursor(params.livePage ?? params.cursor, 1);
  const excludedSet = new Set<string>(
    Array.isArray(params.excludeShortcodes)
      ? params.excludeShortcodes.map((c) => String(c || '').trim()).filter(Boolean)
      : []
  );

  const laneState = normalizeUniversalLaneState(
    params.laneState,
    parsedIntent.intent,
    params.livePage
  );

  if (!parsedIntent.normalizedQuery) {
    return {
      mode: 'local',
      source: 'local_cache',
      resolved_scope: parsedIntent.intent,
      intent: parsedIntent.intent,
      scopeUsed: parsedIntent.scopeUsed,
      query: parsedIntent.rawQuery,
      normalizedQuery: '',
      reels: [],
      matches: [],
      isZeroMatch: true,
      creators: [],
      live_count: 0,
      local_count: 0,
      cached_count: 0,
      cachedCount: 0,
      total_matching: 0,
      offset,
      has_more: false,
      has_more_local: false,
      can_fetch_more_live: false,
      next_live_page: 1,
      lane_state: laneState,
      newly_added_shortcodes: [],
      liveFetched: false,
      creditsUsed: 0,
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  const cleanQuery = parsedIntent.normalizedQuery;
  const tagKey = (parsedIntent.hashtag || cleanQuery).toLowerCase().trim();

  const term = cleanQuery.toLowerCase().trim();
  const strippedHandleTerm = term.replace(/^[@#]+/, '');
  const looksLikeCreatorHandle =
    parsedIntent.intent === 'creator' ||
    (parsedIntent.scopeUsed === 'auto' &&
      !term.includes(' ') &&
      /^[a-z0-9._]{3,30}$/i.test(strippedHandleTerm));
  const handleMatchTarget = (
    parsedIntent.handle || (looksLikeCreatorHandle ? strippedHandleTerm : '')
  ).toLowerCase();
  const safePostgrestTerm = sanitizePostgrestKeyword(
    handleMatchTarget || parsedIntent.hashtag || cleanQuery
  );
  const tokens = term
    .split(/\s+/)
    .map((t) => t.replace(/^[@#]+/, ''))
    .filter((t) => t.length >= 2)
    .slice(0, 5);

  const dbSortCol =
    normalizedSort === 'posted_at'
      ? 'posted_at'
      : normalizedSort === 'outlier_score'
        ? 'outlier_score'
        : 'views';

  let localQuery = supabase.from('global_reels').select('*');
  if (minViews > 0) {
    localQuery = localQuery.not('views', 'is', null).gte('views', minViews);
  }

  // Run ALL local Supabase reads in a single parallel wave instead of 4 sequential round-trips
  const [
    userTrackedHandles,
    userVaultMap,
    impressionsMap,
    localReelsRes,
    targetedReelsRaw,
    localCreatorsRes,
  ] = await Promise.all([
    userId ? listUserTrackedHandles(userId, deps) : Promise.resolve([] as string[]),
    userId ? listUserVaultShortcodes(userId, deps) : Promise.resolve(new Map<string, string>()),
    userId
      ? listUserReelImpressions(supabase, userId)
      : Promise.resolve(new Map<string, ReelImpressionRecord>()),
    localQuery.order(dbSortCol, { ascending: false, nullsFirst: false }).limit(600),
    (async (): Promise<GlobalReelRow[]> => {
      if (safePostgrestTerm.length < 2) return [];
      try {
        let targetedQuery = supabase.from('global_reels').select('*');
        if (minViews > 0) {
          targetedQuery = targetedQuery.not('views', 'is', null).gte('views', minViews);
        }
        if (typeof (targetedQuery as { or?: unknown }).or === 'function') {
          const pattern = `%${safePostgrestTerm}%`;
          const { data: targetedData } = await targetedQuery
            .or(`creator_handle.ilike.${pattern},title.ilike.${pattern},caption.ilike.${pattern}`)
            .order(dbSortCol, { ascending: false, nullsFirst: false })
            .limit(200);
          if (Array.isArray(targetedData)) {
            return targetedData as GlobalReelRow[];
          }
        }
      } catch {
        // Fall back gracefully when mock or older query builder does not support `.or()`
      }
      return [];
    })(),
    supabase
      .from('global_creators')
      .select('*')
      .order('followers_count', { ascending: false })
      .limit(100),
  ]);

  const trackedSet = new Set(userTrackedHandles);
  const localReelsRaw = localReelsRes.data;
  const localCreatorsRaw = localCreatorsRes.data;

  const candidateRowsByCode = new Map<string, GlobalReelRow>();
  for (const row of [...targetedReelsRaw, ...((localReelsRaw || []) as GlobalReelRow[])]) {
    if (row?.shortcode && !candidateRowsByCode.has(row.shortcode)) {
      candidateRowsByCode.set(row.shortcode, row);
    }
  }

  const formatReelRow = (r: GlobalReelRow): GlobalReelRow => ({
    ...r,
    ...(!r.thumb_r2_url
      ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
      : {}),
    vault_saved: userId ? userVaultMap.has(r.shortcode) || Boolean(r.vault_saved) : Boolean(r.vault_saved),
    saved_from: userVaultMap.get(r.shortcode) ?? r.saved_from ?? null,
  });

  const extractCaptionHashtags = (text: string | null | undefined): string[] => {
    if (!text) return [];
    const matches = text.match(/#[a-z0-9_]+/gi);
    return matches ? matches.map((m) => m.slice(1).toLowerCase()) : [];
  };

  const effectiveTargetLanguage = normalizeTargetLanguage(params.targetLanguage);
  let directHandleMatchCount = 0;
  const localMatches = Array.from(candidateRowsByCode.values())
    .filter((r) => {
      if (r.media_unavailable === true || unavailableMediaShortcodes.has(r.shortcode)) return false;
      if (r.views !== null && r.views <= 0) return false;
      if (minViews > 0 && (r.views === null || r.views < minViews)) return false;
      if (impressionsMap.get(r.shortcode)?.interaction === 'skipped') return false;
      if (!evaluateGlobalReelRowQuality(r, effectiveTargetLanguage).allowed) return false;

      const normalizedHandle = normalizeInstagramHandle(r.creator_handle);
      const isDirectHandleMatch = Boolean(
        handleMatchTarget &&
          normalizedHandle &&
          (normalizedHandle === handleMatchTarget || normalizedHandle.includes(handleMatchTarget))
      );
      if (isDirectHandleMatch) {
        directHandleMatchCount += 1;
        return true;
      }

      const titleLower = (r.title || '').toLowerCase();
      const captionLower = (r.caption || '').toLowerCase();
      const captionHashtags = extractCaptionHashtags(r.caption);
      const searchTags = Array.isArray(r.search_tags)
        ? r.search_tags.map((t) => String(t).toLowerCase())
        : [];
      const nicheTags = Array.isArray(r.niche_tags)
        ? r.niche_tags.map((t) => String(t).toLowerCase())
        : [];
      const trendKeywords = Array.isArray(r.trend_keywords)
        ? r.trend_keywords.map((t) => String(t).toLowerCase())
        : [];
      const allTags = [...captionHashtags, ...searchTags, ...nicheTags, ...trendKeywords];

      // Explicit @creator search: match handle, @mention, or hashtag/title/caption mention cleanly
      if (parsedIntent.intent === 'creator' && handleMatchTarget) {
        if (
          titleLower.includes(handleMatchTarget) ||
          captionLower.includes(`@${handleMatchTarget}`) ||
          captionLower.includes(handleMatchTarget) ||
          allTags.some((t) => t === handleMatchTarget || t === `@${handleMatchTarget}`)
        ) {
          return true;
        }
        return false;
      }

      const haystack = `${normalizedHandle} ${titleLower} ${captionLower} ${allTags.join(' ')}`;
      if (term && haystack.includes(term)) return true;
      if (strippedHandleTerm && strippedHandleTerm !== term && haystack.includes(strippedHandleTerm)) {
        return true;
      }
      if (tagKey && haystack.includes(tagKey)) return true;
      if (parsedIntent.hashtag && (captionHashtags.includes(parsedIntent.hashtag) || haystack.includes(parsedIntent.hashtag))) {
        return true;
      }
      if (parsedIntent.audioId && haystack.includes(parsedIntent.audioId)) return true;
      return tokens.length > 0 && tokens.every((tok) => haystack.includes(tok));
    })
    .map(formatReelRow);

  const creatorQueryTerm = (handleMatchTarget || term).toLowerCase();
  const localCreatorMatches: UniversalSearchCreatorMatch[] = ((localCreatorsRaw || []) as GlobalCreatorRow[])
    .filter((c) => {
      const hay = `${c.handle || ''} ${c.full_name || ''} ${c.display_name || ''}`.toLowerCase();
      return hay.includes(creatorQueryTerm) || tokens.some((t) => hay.includes(t));
    })
    .slice(0, 8)
    .map((c) => ({
      handle: c.handle,
      full_name: c.full_name || c.display_name || c.handle,
      avatar_url: c.avatar_r2_url || null,
      followers_count: c.followers_count || 0,
      followers: c.followers_count || 0,
      median_views: c.median_views || 0,
      is_tracked: trackedSet.has(c.handle.toLowerCase()),
    }));

  if (localMatches.length > 0 || localCreatorMatches.length > 0) {
    recordScrapeCreatorsCacheHit(1);
  }

  const cachedCount = localMatches.length;
  const hasScrapeKey = hasAnyIgProviderConfigured(env);
  const explicitLocalOnly =
    params.localOnly === true || params.live === false || params.forceLive === false;

  // Preserve Brain tool / explicit local count gate when `onlyCallLiveIfLocalCountUnder` is provided
  const blockedByBrainLocalGate =
    typeof params.onlyCallLiveIfLocalCountUnder === 'number' &&
    localMatches.length >= params.onlyCallLiveIfLocalCountUnder;

  // When searching a creator handle (e.g. `@porsche`, `devin_jatho`, `peter.mckinnon`) with 0 local matches,
  // fall through cleanly to live ScrapeCreators lookup unless localOnly/previewOnly was requested.
  const strongCreatorHandleSignal =
    parsedIntent.intent === 'creator' ||
    (looksLikeCreatorHandle && (/[._]/.test(strippedHandleTerm) || !params.liveFirst));
  const handleZeroLocalFallthrough =
    strongCreatorHandleSignal &&
    Boolean(handleMatchTarget) &&
    directHandleMatchCount === 0 &&
    localMatches.length === 0 &&
    hasScrapeKey &&
    !explicitLocalOnly &&
    !params.previewOnly &&
    !blockedByBrainLocalGate;

  if (handleZeroLocalFallthrough) {
    laneState.lane = 'creator_snowball';
    const existingQueue = (laneState.creator_queue || []).filter(
      (h) => h.toLowerCase() !== handleMatchTarget
    );
    laneState.creator_queue = [handleMatchTarget, ...existingQueue];
    laneState.creator_index = 0;
  }

  const shouldCallLive =
    hasScrapeKey &&
    !blockedByBrainLocalGate &&
    (handleZeroLocalFallthrough ||
      params.liveFirst === true ||
      params.forceLive === true ||
      params.live === true ||
      params.laneState !== undefined ||
      (!explicitLocalOnly && Boolean(params.autoLiveIfUnder8)));

  if (!shouldCallLive) {
    const unseenLocal = localMatches.filter((r) => !excludedSet.has(r.shortcode));
    const sortedLocal = sortSearchReels({
      reels: unseenLocal,
      sort: normalizedSort,
      seed,
      impressionsByShortcode: impressionsMap,
      nowMs,
    });
    // Prioritize direct handle matches at the top when the query looks like a creator handle
    if (handleMatchTarget && directHandleMatchCount > 0) {
      sortedLocal.sort((a, b) => {
        const aExact = normalizeInstagramHandle(a.creator_handle) === handleMatchTarget ? 2 : normalizeInstagramHandle(a.creator_handle).includes(handleMatchTarget) ? 1 : 0;
        const bExact = normalizeInstagramHandle(b.creator_handle) === handleMatchTarget ? 2 : normalizeInstagramHandle(b.creator_handle).includes(handleMatchTarget) ? 1 : 0;
        return bExact - aExact;
      });
    }
    const pagedLocal = sortedLocal.slice(offset, offset + limit);
    const totalMatching = sortedLocal.length;
    const hasMoreLocal = offset + pagedLocal.length < totalMatching;
    const canFetchMoreLive = !params.localOnly && hasScrapeKey;

    const localIsZeroMatch = pagedLocal.length === 0 && localCreatorMatches.length === 0;
    return {
      mode: 'local',
      source: 'local_cache',
      resolved_scope: parsedIntent.intent,
      intent: parsedIntent.intent,
      scopeUsed: parsedIntent.scopeUsed,
      query: parsedIntent.rawQuery,
      normalizedQuery: cleanQuery,
      reels: pagedLocal,
      matches: pagedLocal,
      isZeroMatch: localIsZeroMatch,
      creators: localCreatorMatches,
      live_count: 0,
      local_count: pagedLocal.length,
      cached_count: totalMatching,
      cachedCount: totalMatching,
      total_matching: totalMatching,
      offset,
      has_more: localIsZeroMatch ? false : hasMoreLocal || canFetchMoreLive,
      has_more_local: hasMoreLocal,
      can_fetch_more_live: localIsZeroMatch ? false : canFetchMoreLive,
      next_live_page: livePage,
      lane_state: laneState,
      newly_added_shortcodes: [],
      liveFetched: false,
      creditsUsed: 0,
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  // Step 2: Live-First 4-Lane Waterfall (`cache_max_age=7d`, up to `maxApiCalls` = 3 calls per request)
  // Realistic per-call timeout (9s) + overall soft deadline (12s) with skipKeyCooldownOnTimeout so
  // a tight search soft deadline NEVER locks out a healthy API key for 60s.
  const UNIVERSAL_SEARCH_PER_CALL_TIMEOUT_MS =
    typeof deps?.scrapeTimeoutMs === 'number' && deps.scrapeTimeoutMs > 0
      ? deps.scrapeTimeoutMs
      : 9_000;
  const UNIVERSAL_SEARCH_DEADLINE_MS =
    typeof deps?.universalSearchDeadlineMs === 'number' && deps.universalSearchDeadlineMs > 0
      ? deps.universalSearchDeadlineMs
      : 12_000;
  const searchDeadlineMs = Date.now() + UNIVERSAL_SEARCH_DEADLINE_MS;
  const getSearchLaneDeps = (): ReelsServiceDependencies => {
    const remainingMs = Math.max(350, searchDeadlineMs - Date.now());
    return {
      ...deps,
      scrapeTimeoutMs: Math.min(UNIVERSAL_SEARCH_PER_CALL_TIMEOUT_MS, remainingMs),
      scrapeMaxAttempts: deps?.scrapeMaxAttempts ?? 1,
      skipKeyCooldownOnTimeout: deps?.skipKeyCooldownOnTimeout ?? true,
      retryDelayMs: deps?.retryDelayMs ?? 200,
    };
  };

  const TARGET_NEW_LIVE_REELS = 14;
  let creditsUsed = 0;
  let liveKeyError:
    | AllScrapeCreatorsKeysExhaustedError
    | AllIgProvidersExhaustedError
    | ScrapeCreatorsNotConfiguredError
    | null = null;
  const discoveredParsedReels = new Map<string, ParsedScrapeCreatorsReel>();
  let usedCreatorSnowball = false;
  const liveCreatorsMap = new Map<string, UniversalSearchCreatorMatch>(
    localCreatorMatches.map((c) => [c.handle.toLowerCase(), c])
  );
  const rawAudioHarvestItems: Record<string, unknown>[] = [];

  const mergeSuggestedTerms = (terms: readonly string[]) => {
    const existing = Array.isArray(laneState.suggested_terms) ? laneState.suggested_terms : [];
    const seen = new Set(existing.map((t) => t.toLowerCase()));
    seen.add(cleanQuery.toLowerCase());
    const next = [...existing];
    for (const raw of terms) {
      const cleaned = String(raw || '').trim().replace(/^#+/, '').slice(0, 100);
      const lower = cleaned.toLowerCase();
      if (!cleaned || cleaned.length < 2 || seen.has(lower)) continue;
      seen.add(lower);
      next.push(cleaned);
      if (next.length >= 24) break;
    }
    laneState.suggested_terms = next;
  };

  const enqueueCreators = (handles: ReadonlyArray<string | undefined | null>) => {
    const existing = Array.isArray(laneState.creator_queue) ? laneState.creator_queue : [];
    const seen = new Set(existing.map((h) => h.toLowerCase()));
    const next = [...existing];
    for (const raw of handles) {
      const normalized = normalizeInstagramHandle(raw || '');
      if (!normalized || normalized === 'unknown' || seen.has(normalized)) continue;
      seen.add(normalized);
      next.push(normalized);
      if (next.length >= 40) break;
    }
    laneState.creator_queue = next;
  };

  const addParsedReels = (items: ParsedScrapeCreatorsReel[]) => {
    for (const item of items) {
      if (!item || !item.shortcode) continue;
      if (!evaluateParsedReelQuality(item, effectiveTargetLanguage).allowed) continue;
      if (item.creatorHandle && item.creatorHandle !== 'unknown') {
        enqueueCreators([item.creatorHandle]);
      }
      if (excludedSet.has(item.shortcode)) continue;
      if (impressionsMap.get(item.shortcode)?.interaction === 'skipped') continue;
      if (item.views !== null && item.views <= 0) continue;
      if (minViews > 0 && item.views !== null && item.views < minViews) continue;
      if (!discoveredParsedReels.has(item.shortcode)) {
        discoveredParsedReels.set(item.shortcode, item);
      }
    }
  };

  const fetchProfilesAndPopulateQueue = async () => {
    const profileQuery = parsedIntent.handle || safePostgrestTerm || cleanQuery;
    if (!profileQuery || liveKeyError || creditsUsed >= maxApiCalls || Date.now() >= searchDeadlineMs) {
      return;
    }
    laneState.profiles_fetched = true;
    creditsUsed += 1;
    try {
      const profilePayload = await fetchScrapeCreatorsJson(
        `/v1/instagram/search/profiles?query=${encodeURIComponent(profileQuery)}&cache_max_age=7d`,
        getSearchLaneDeps()
      );
      const parsedProfiles = parseScrapeCreatorsProfileSearchDetails(profilePayload, 8);
      enqueueCreators(parsedProfiles.map((p) => p.handle));

      for (const p of parsedProfiles) {
        liveCreatorsMap.set(p.handle.toLowerCase(), {
          handle: p.handle,
          full_name: p.fullName || p.handle,
          ...(p.userId ? { user_id: p.userId } : {}),
          avatar_url: p.avatarUrl || liveCreatorsMap.get(p.handle.toLowerCase())?.avatar_url || null,
          followers_count: p.followersCount,
          followers: p.followersCount,
          is_verified: p.isVerified,
          is_tracked: trackedSet.has(p.handle.toLowerCase()),
        });
      }

      if (parsedProfiles.length > 0) {
        await safeMergeUpsertCreators(
          supabase,
          parsedProfiles.map((p) => ({
            handle: p.handle,
            display_name: p.fullName || p.handle,
            full_name: p.fullName || p.handle,
            followers_count: p.followersCount,
          })),
          { nowIso }
        ).catch(() => undefined);

        void mirrorImagesInBatches(
          parsedProfiles.map((p) => ({
            id: p.handle,
            sourceUrl: p.avatarUrl || '',
            key: `avatars/${p.handle}.jpg`,
            existingUrl: liveCreatorsMap.get(p.handle.toLowerCase())?.avatar_url ?? null,
          })),
          { ...deps?.r2Options, batchSize: 6, mirrorFn: mirrorImg }
        )
          .then(async (avatarMirrored) => {
            const updates = parsedProfiles
              .map((p) => ({
                handle: p.handle,
                avatar_r2_url: avatarMirrored.get(p.handle) || null,
              }))
              .filter((u) => Boolean(u.avatar_r2_url));
            if (updates.length > 0) {
              await safeMergeUpsertCreators(supabase, updates, { nowIso }).catch(() => undefined);
            }
          })
          .catch(() => undefined);
      }
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        laneState.profiles_fetched = false;
        liveKeyError = err;
        return;
      }
      // Non-fatal: continue advancing waterfall
    }
  };

  let audioSeedHandled = false;
  let exhaustedAllLanes = false;
  let safetyIterations = 0;

  while (
    !liveKeyError &&
    creditsUsed < maxApiCalls &&
    discoveredParsedReels.size < TARGET_NEW_LIVE_REELS &&
    !exhaustedAllLanes &&
    safetyIterations < 14 &&
    Date.now() < searchDeadlineMs
  ) {
    safetyIterations += 1;

    if (parsedIntent.intent === 'audio' && parsedIntent.audioId && !audioSeedHandled) {
      audioSeedHandled = true;
      creditsUsed += 1;
      try {
        const audioPayload = await fetchScrapeCreatorsJson(
          `/v1/instagram/audio/reels?audio_id=${encodeURIComponent(parsedIntent.audioId)}&cache_max_age=7d`,
          getSearchLaneDeps()
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(audioPayload));
        addParsedReels(parseScrapeCreatorsUserReelsPayload(audioPayload, '', { strictVideoOnly: true }));
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          liveKeyError = err;
          break;
        }
        // Continue to remaining lanes
      }
      laneState.lane = (laneState.creator_queue?.length ?? 0) > 0 ? 'creator_snowball' : 'popular';
      continue;
    }

    if (laneState.lane === 'popular') {
      const popularQuery = cleanQuery.trim().toLowerCase();
      const cursorQuery = laneState.popular_cursor
        ? `&cursor=${encodeURIComponent(laneState.popular_cursor)}`
        : '';
      const path = `/v1/instagram/search/popular?query=${encodeURIComponent(popularQuery)}&cache_max_age=7d${cursorQuery}`;
      creditsUsed += 1;
      try {
        const popularPayload = await fetchScrapeCreatorsJson(path, getSearchLaneDeps());
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(popularPayload));
        const pop = parseScrapeCreatorsPopularSearchPayload(popularPayload);
        const fallback = parseScrapeCreatorsUserReelsPayload(popularPayload, '', {
          strictVideoOnly: true,
        });
        mergeSuggestedTerms(pop.suggestedTerms);
        enqueueCreators([
          ...pop.creatorCandidates.map((c) => c.handle),
          ...pop.zeroViewCreators.map((c) => c.handle),
        ]);
        const beforeCount = discoveredParsedReels.size;
        addParsedReels([...pop.reels, ...fallback]);
        const addedThisCall = discoveredParsedReels.size - beforeCount;

        if (pop.cursor && pop.cursor !== laneState.popular_cursor && addedThisCall > 0) {
          laneState.popular_cursor = pop.cursor;
        } else {
          laneState.popular_cursor = null;
          laneState.lane = 'reels_search';
        }
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          liveKeyError = err;
          break;
        }
        laneState.popular_cursor = null;
        laneState.lane = 'reels_search';
      }
      continue;
    }

    if (laneState.lane === 'reels_search') {
      const rawPage = laneState.reels_page ?? 1;
      if (rawPage > 11) {
        laneState.lane = 'hashtag';
        continue;
      }
      const safePage = clampScrapeCreatorsPageOrCursor(rawPage, 1);
      creditsUsed += 1;
      try {
        const searchPayload = await fetchScrapeCreatorsJson(
          `/v2/instagram/reels/search?query=${encodeURIComponent(cleanQuery)}&page=${safePage}&trim=true&cache_max_age=7d`,
          getSearchLaneDeps()
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(searchPayload));
        const parsed = parseScrapeCreatorsUserReelsPayload(searchPayload, '', {
          strictVideoOnly: true,
        });
        const popMeta = parseScrapeCreatorsPopularSearchPayload(searchPayload);
        mergeSuggestedTerms(popMeta.suggestedTerms);
        enqueueCreators([
          ...popMeta.creatorCandidates.map((c) => c.handle),
          ...popMeta.zeroViewCreators.map((c) => c.handle),
        ]);
        const beforeCount = discoveredParsedReels.size;
        addParsedReels(parsed);
        const addedThisCall = discoveredParsedReels.size - beforeCount;

        laneState.reels_page = safePage + 1;
        if (parsed.length === 0 || addedThisCall === 0 || laneState.reels_page > 11) {
          laneState.lane = 'hashtag';
        }
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          liveKeyError = err;
          break;
        }
        laneState.reels_page = safePage + 1;
        laneState.lane = 'hashtag';
      }
      continue;
    }

    if (laneState.lane === 'hashtag') {
      const rawTagPage = laneState.hashtag_page ?? 1;
      const tagSlug = normalizeHashtagTerm(parsedIntent.hashtag || cleanQuery);
      if (!tagSlug || rawTagPage > 11) {
        laneState.lane = 'creator_snowball';
        continue;
      }
      const safeTagPage = clampScrapeCreatorsPageOrCursor(rawTagPage, 1);
      creditsUsed += 1;
      try {
        const tagPayload = await fetchScrapeCreatorsJson(
          `/v1/instagram/search/hashtag?hashtag=${encodeURIComponent(tagSlug)}&media_type=reels&page=${safeTagPage}&cache_max_age=7d`,
          getSearchLaneDeps()
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(tagPayload));
        const pop = parseScrapeCreatorsPopularSearchPayload(tagPayload);
        const fallback = parseScrapeCreatorsUserReelsPayload(tagPayload, '', {
          strictVideoOnly: true,
        });
        mergeSuggestedTerms(pop.suggestedTerms);
        enqueueCreators([
          ...pop.creatorCandidates.map((c) => c.handle),
          ...pop.zeroViewCreators.map((c) => c.handle),
        ]);
        const beforeCount = discoveredParsedReels.size;
        addParsedReels([...pop.reels, ...fallback]);
        const addedThisCall = discoveredParsedReels.size - beforeCount;

        laneState.hashtag_page = safeTagPage + 1;
        if (
          (pop.reels.length === 0 && fallback.length === 0) ||
          addedThisCall === 0 ||
          laneState.hashtag_page > 11
        ) {
          laneState.lane = 'creator_snowball';
        }
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          liveKeyError = err;
          break;
        }
        laneState.hashtag_page = safeTagPage + 1;
        laneState.lane = 'creator_snowball';
      }
      continue;
    }

    if (laneState.lane === 'creator_snowball') {
      if (parsedIntent.intent === 'creator' && parsedIntent.handle) {
        enqueueCreators([parsedIntent.handle]);
      }
      const queueBefore = laneState.creator_queue || [];
      if (queueBefore.length < 3 && !laneState.profiles_fetched) {
        await fetchProfilesAndPopulateQueue();
        if (liveKeyError || creditsUsed >= maxApiCalls || Date.now() >= searchDeadlineMs) break;
      }

      const queue = laneState.creator_queue || [];
      const cIdx = laneState.creator_index ?? 0;
      const currentHandle = queue[cIdx];
      if (!currentHandle) {
        laneState.creator_cursor = null;
        laneState.lane = 'suggested_terms';
        continue;
      }

      const cCursorParam = laneState.creator_cursor
        ? `&cursor=${encodeURIComponent(laneState.creator_cursor)}`
        : '';
      creditsUsed += 1;
      try {
        const userReelsPayload = await fetchScrapeCreatorsJson(
          `/v1/instagram/user/reels?handle=${encodeURIComponent(currentHandle)}&trim=true&cache_max_age=7d${cCursorParam}`,
          getSearchLaneDeps()
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(userReelsPayload));
        const parsed = parseScrapeCreatorsUserReelsPayload(userReelsPayload, currentHandle);
        if (parsed.length > 0) usedCreatorSnowball = true;
        addParsedReels(parsed);

        const nextMaxId = extractScrapeCreatorsNextMaxId(userReelsPayload);
        if (nextMaxId && nextMaxId !== laneState.creator_cursor && parsed.length > 0) {
          laneState.creator_cursor = nextMaxId;
        } else {
          laneState.creator_cursor = null;
          laneState.creator_index = cIdx + 1;
          if (laneState.creator_index >= queue.length) {
            laneState.lane = 'suggested_terms';
          }
        }
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          liveKeyError = err;
          break;
        }
        laneState.creator_cursor = null;
        laneState.creator_index = cIdx + 1;
        if (laneState.creator_index >= queue.length) {
          laneState.lane = 'suggested_terms';
        }
      }
      continue;
    }

    // Lane 5: suggested_terms (Instagram suggested_terms + fallback query expansions)
    const expandedTerms = buildFallbackSuggestedTerms(cleanQuery, laneState.suggested_terms || []);
    laneState.suggested_terms = expandedTerms;
    const sIdx = laneState.suggested_index ?? 0;
    if (sIdx >= expandedTerms.length) {
      exhaustedAllLanes = true;
      break;
    }
    const nextTerm = expandedTerms[sIdx];
    const prevPopularCursor = laneState.popular_cursor ?? null;
    const prevReelsPage = laneState.reels_page ?? 1;
    laneState.popular_cursor = null;
    laneState.reels_page = 1;
    laneState.suggested_index = sIdx + 1;

    creditsUsed += 1;
    let foundOnTerm = 0;
    try {
      const expPopPayload = await fetchScrapeCreatorsJson(
        `/v1/instagram/search/popular?query=${encodeURIComponent(nextTerm)}&cache_max_age=7d`,
        getSearchLaneDeps()
      );
      rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(expPopPayload));
      const pop = parseScrapeCreatorsPopularSearchPayload(expPopPayload);
      const fallback = parseScrapeCreatorsUserReelsPayload(expPopPayload, '', {
        strictVideoOnly: true,
      });
      mergeSuggestedTerms(pop.suggestedTerms);
      enqueueCreators([
        ...pop.creatorCandidates.map((c) => c.handle),
        ...pop.zeroViewCreators.map((c) => c.handle),
      ]);
      const beforeCount = discoveredParsedReels.size;
      addParsedReels([...pop.reels, ...fallback]);
      foundOnTerm = discoveredParsedReels.size - beforeCount;
    } catch (err) {
      if (isScrapeCreatorsKeyOrConfigError(err)) {
        laneState.popular_cursor = prevPopularCursor;
        laneState.reels_page = prevReelsPage;
        laneState.suggested_index = sIdx;
        liveKeyError = err;
        break;
      }
      // Fallback to reels_search on expanded term below
    }

    if (
      !liveKeyError &&
      foundOnTerm < 4 &&
      creditsUsed < maxApiCalls &&
      discoveredParsedReels.size < TARGET_NEW_LIVE_REELS &&
      Date.now() < searchDeadlineMs
    ) {
      creditsUsed += 1;
      try {
        const expSearchPayload = await fetchScrapeCreatorsJson(
          `/v2/instagram/reels/search?query=${encodeURIComponent(nextTerm)}&page=1&trim=true&cache_max_age=7d`,
          getSearchLaneDeps()
        );
        rawAudioHarvestItems.push(...extractRawItemsFromScrapeCreatorsPayload(expSearchPayload));
        addParsedReels(
          parseScrapeCreatorsUserReelsPayload(expSearchPayload, '', { strictVideoOnly: true })
        );
      } catch (err) {
        if (isScrapeCreatorsKeyOrConfigError(err)) {
          laneState.popular_cursor = prevPopularCursor;
          laneState.reels_page = prevReelsPage;
          laneState.suggested_index = sIdx;
          liveKeyError = err;
          break;
        }
        // Continue to next expanded term
      }
    }
  }

  // Ensure suggested_terms includes fallback expansions so `has_more` accurately tracks remaining depth
  laneState.suggested_terms = buildFallbackSuggestedTerms(
    cleanQuery,
    laneState.suggested_terms || []
  );

  // Kick off audio extraction concurrently with bulk DB upsert (bounded wait so requests never hang)
  const audioPromise =
    rawAudioHarvestItems.length > 0
      ? extractAndUpsertAudioToSupabase(
          supabase,
          rawAudioHarvestItems,
          [tagKey],
          false,
          { nowIso }
        ).catch(() => undefined)
      : Promise.resolve();

  let liveSavedReels: GlobalReelRow[] = [];
  const rawParsedList = Array.from(discoveredParsedReels.values());

  // Detect pure unrelated Explore fallback payloads from upstream search endpoints
  // when searching a nonexistent query (0 local matches, 0 matching creators, 0 live reels matching any query token).
  const liveCreatorsList = Array.from(liveCreatorsMap.values());
  const hasRelevantCreator = liveCreatorsList.some((c) => {
    const hay = `${c.handle || ''} ${c.full_name || ''}`.toLowerCase();
    return (
      (term && hay.includes(term)) ||
      (strippedHandleTerm && hay.includes(strippedHandleTerm)) ||
      tokens.some((tok) => tok.length >= 2 && hay.includes(tok))
    );
  });
  const matchingLiveParsed = rawParsedList.filter((item) =>
    doesLiveReelMatchSearchQuery(item, cleanQuery, tokens, strippedHandleTerm, tagKey)
  );
  const isUnrelatedUpstreamFallback =
    localMatches.length === 0 &&
    excludedSet.size === 0 &&
    parsedIntent.intent !== 'audio' &&
    !hasRelevantCreator &&
    rawParsedList.length > 0 &&
    matchingLiveParsed.length === 0;

  const parsedList = isUnrelatedUpstreamFallback ? [] : rawParsedList;
  if (parsedList.length > 0) {
    for (const item of parsedList) {
      rememberEphemeralMediaUrls(
        item.shortcode,
        { videoUrl: item.videoSourceUrl, thumbUrl: item.thumbSourceUrl },
        nowMs
      );
      if (item.videoSourceUrl) {
        rememberResolvedStreamUrl(
          item.shortcode,
          { url: unescapeInstagramMediaUrl(item.videoSourceUrl), isR2: false },
          nowMs
        );
      }
    }

    // ZERO BRAND DNA CONTAMINATION: Pass NO priorityNicheKey and NO niche_tags!
    // Bulk upsert immediately (never block HTTP response on R2 thumbnail downloads).
    liveSavedReels = (
      await safeMergeUpsertReels(
        supabase,
        parsedList.map((item) => ({
          shortcode: item.shortcode,
          permalink: buildCanonicalReelPermalink(item.shortcode),
          creator_handle: item.creatorHandle,
          title: item.title,
          caption: item.caption || null,
          views: item.views,
          likes: item.likes,
          comments: item.comments,
          outlier_score: null,
          outlier_basis: 'niche',
          source_type: 'niche_trend',
          posted_at: item.postedAt,
          last_stats_refresh_at: nowIso,
          search_tags: [tagKey],
          trend_keywords: [tagKey],
          ...(item.audioId ? { audio_id: item.audioId } : {}),
          updated_at: nowIso,
        })),
        { nowIso }
      )
    ).map(formatReelRow);

    // Thumbnails mirror cleanly below; full MP4 mirroring remains strictly on-demand.

    // Non-blocking background R2 thumbnail mirroring
    void mirrorImagesInBatches(
      parsedList.map((item) => ({
        id: item.shortcode,
        sourceUrl: item.thumbSourceUrl,
        key: `thumbs/${item.shortcode}.jpg`,
        existingUrl: null,
      })),
      { ...deps?.r2Options, batchSize: 12, mirrorFn: mirrorImg }
    )
      .then(async (thumbByCode) => {
        const updates = Array.from(thumbByCode.entries())
          .filter(([, url]) => Boolean(url))
          .map(([shortcode, thumb_r2_url]) => ({ shortcode, thumb_r2_url }));
        if (updates.length > 0) {
          await safeMergeUpsertReels(supabase, updates, { nowIso }).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }

  // Wait up to 150ms for audio extraction so fast/mock DB writes land cleanly without ever hanging
  await Promise.race([audioPromise, new Promise((resolve) => setTimeout(resolve, 150))]);

  // 80–90% Live + 10–20% Local Blend (strictly deduplicated against `excludedSet` and `liveCodes`)
  const liveCodes = new Set(liveSavedReels.map((r) => r.shortcode));
  const unseenLocalMatches = sortSearchReels({
    reels: localMatches.filter((r) => !excludedSet.has(r.shortcode) && !liveCodes.has(r.shortcode)),
    sort: normalizedSort,
    seed,
    impressionsByShortcode: impressionsMap,
    nowMs,
  });

  const maxLocalFiller = Math.min(4, Math.max(0, Math.floor(limit * 0.2)));
  const localFillerReels =
    liveSavedReels.length > 0
      ? unseenLocalMatches.slice(0, maxLocalFiller)
      : unseenLocalMatches.slice(0, Math.min(4, limit));

  const liveAllowance =
    localFillerReels.length > 0
      ? Math.max(Math.ceil(limit * 0.8), limit - localFillerReels.length)
      : limit;
  const selectedLiveReels = liveSavedReels.slice(0, Math.min(limit, liveAllowance));

  const newlyAddedShortcodes = selectedLiveReels.map((r) => r.shortcode);
  const combinedRaw = [...selectedLiveReels, ...localFillerReels].slice(0, limit);
  const sortedBatch = sortSearchReels({
    reels: combinedRaw,
    sort: normalizedSort,
    seed,
    impressionsByShortcode: impressionsMap,
    nowMs,
    boostShortcodes:
      normalizedSort === 'fresh_mix' ? new Set(newlyAddedShortcodes) : undefined,
  });

  const filteredCreators = isUnrelatedUpstreamFallback
    ? []
    : liveCreatorsList.slice(0, 8);
  const isZeroMatch =
    isUnrelatedUpstreamFallback ||
    (sortedBatch.length === 0 && filteredCreators.length === 0 && excludedSet.size === 0);

  const hasMoreTermsRemaining =
    laneState.lane !== 'suggested_terms' ||
    (laneState.suggested_index ?? 0) < (laneState.suggested_terms?.length ?? 0);
  const hasMore = !isZeroMatch && !exhaustedAllLanes && hasMoreTermsRemaining;

  const nextLivePage = clampScrapeCreatorsPageOrCursor(laneState.reels_page, livePage + 1);
  const hasLiveResults = selectedLiveReels.length > 0;

  if (liveKeyError && !hasLiveResults && (localFillerReels.length === 0 || excludedSet.size > 0)) {
    throw liveKeyError;
  }

  return {
    mode: hasLiveResults ? 'live' : 'local',
    source: hasLiveResults ? 'live_instagram' : 'local_cache',
    resolved_scope: parsedIntent.intent,
    intent: parsedIntent.intent,
    scopeUsed: parsedIntent.scopeUsed,
    query: cleanQuery,
    normalizedQuery: cleanQuery,
    reels: sortedBatch,
    matches: sortedBatch,
    isZeroMatch,
    creators: filteredCreators,
    live_count: selectedLiveReels.length,
    local_count: localFillerReels.length,
    cached_count: cachedCount,
    cachedCount,
    total_matching: isZeroMatch ? 0 : cachedCount + selectedLiveReels.length,
    offset,
    has_more: hasMore,
    has_more_local: false,
    can_fetch_more_live: hasMore,
    next_live_page: nextLivePage,
    lane_state: laneState,
    newly_added_shortcodes: newlyAddedShortcodes,
    liveFetched: hasLiveResults || creditsUsed > 0,
    creditsUsed,
    ...(liveKeyError && !hasLiveResults
      ? {
          keyExhausted:
            (liveKeyError instanceof AllScrapeCreatorsKeysExhaustedError ||
              liveKeyError instanceof AllIgProvidersExhaustedError) &&
            !(liveKeyError instanceof AllScrapeCreatorsKeysRateLimitedError),
          rateLimited: liveKeyError instanceof AllScrapeCreatorsKeysRateLimitedError,
          keyError: liveKeyError.message,
        }
      : {}),
    telemetry: getScrapeCreatorsTelemetrySnapshot(),
  };
}

const CREATOR_PREVIEW_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/**
 * Preview Reels for a matched creator from Universal Search (`<= 1` API call with `cache_max_age=7d`,
 * respecting our 24h cooldown / cached library). Never alters Brand DNA.
 */
export async function previewCreatorReels(
  params: { userId?: string | null; handle: string; limit?: number },
  deps?: ReelsServiceDependencies
): Promise<{
  handle: string;
  reels: GlobalReelRow[];
  fromCache: boolean;
  creditsUsed: number;
  telemetry: ScrapeCreatorsTelemetrySnapshot;
}> {
  const supabase = requireSupabase(deps);
  const nowMs = (deps?.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const handle = normalizeInstagramHandle(params.handle);
  if (!handle) {
    throw new Error('Provide a valid Instagram creator handle.');
  }

  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(24, Math.round(params.limit)))
      : 12;

  const [{ data: existingCreatorRow }, { data: cachedCreatorReels }] = await Promise.all([
    supabase
      .from('global_creators')
      .select('handle, last_synced_at')
      .eq('handle', handle)
      .maybeSingle(),
    supabase
      .from('global_reels')
      .select('*')
      .eq('creator_handle', handle)
      .not('views', 'is', null)
      .gt('views', 0)
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .limit(limit),
  ]);

  const existingValid = ((cachedCreatorReels || []) as GlobalReelRow[]).filter(
    (r) => r.media_unavailable !== true && !unavailableMediaShortcodes.has(r.shortcode)
  );

  const lastSyncedMs =
    existingCreatorRow && typeof (existingCreatorRow as { last_synced_at?: unknown }).last_synced_at === 'string'
      ? Date.parse((existingCreatorRow as { last_synced_at: string }).last_synced_at)
      : Number.NaN;
  const withinCooldown =
    existingValid.length > 0 &&
    Number.isFinite(lastSyncedMs) &&
    nowMs - lastSyncedMs < CREATOR_PREVIEW_COOLDOWN_MS;

  if (withinCooldown || existingValid.length >= 6) {
    recordScrapeCreatorsCacheHit(1);
    return {
      handle,
      reels: existingValid.map((r) => ({
        ...r,
        ...(!r.thumb_r2_url
          ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
          : {}),
      })),
      fromCache: true,
      creditsUsed: 0,
      telemetry: getScrapeCreatorsTelemetrySnapshot(),
    };
  }

  const payload = await fetchScrapeCreatorsJson(
    `/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true&trim=true&cache_max_age=7d`,
    deps
  );
  const parsed = parseScrapeCreatorsUserReelsPayload(payload, handle).filter(
    (r) => r.views !== null && r.views > 0
  );
  for (const item of parsed) {
    rememberEphemeralMediaUrls(
      item.shortcode,
      { videoUrl: item.videoSourceUrl, thumbUrl: item.thumbSourceUrl },
      nowMs
    );
    if (item.videoSourceUrl) {
      rememberResolvedStreamUrl(
        item.shortcode,
        { url: unescapeInstagramMediaUrl(item.videoSourceUrl), isR2: false },
        nowMs
      );
    }
  }

  const audioPromise = extractAndUpsertAudioToSupabase(
    supabase,
    extractRawItemsFromScrapeCreatorsPayload(payload),
    [`@${handle}`],
    false,
    { nowIso }
  ).catch(() => undefined);

  const mirrorImg = deps?.mirrorImage ?? mirrorImageToR2;
  const thumbByCode = await mirrorThumbnailsWithFastBudget(
    parsed.map((item) => ({
      id: item.shortcode,
      sourceUrl: item.thumbSourceUrl,
      key: `thumbs/${item.shortcode}.jpg`,
      existingUrl: null,
    })),
    {
      supabase,
      nowIso,
      deps,
      mirrorFn: mirrorImg,
    }
  );

  const medianViews = computeMedianViews(parsed.map((p) => p.views));
  const saved = await safeMergeUpsertReels(
    supabase,
    parsed.map((item) => ({
      shortcode: item.shortcode,
      permalink: buildCanonicalReelPermalink(item.shortcode),
      creator_handle: handle,
      title: item.title,
      caption: item.caption || null,
      thumb_r2_url: thumbByCode.get(item.shortcode) ?? null,
      views: item.views,
      likes: item.likes,
      comments: item.comments,
      outlier_score: computeOutlierScore(item.views, medianViews),
      outlier_basis: 'creator',
      source_type: 'channel_sync',
      posted_at: item.postedAt,
      last_stats_refresh_at: nowIso,
      search_tags: [`@${handle}`],
      ...(item.audioId ? { audio_id: item.audioId } : {}),
      updated_at: nowIso,
    })),
    { nowIso }
  );

  await Promise.all([
    Promise.race([audioPromise, new Promise((resolve) => setTimeout(resolve, 150))]),
    safeMergeUpsertCreators(
      supabase,
      [{ handle, last_synced_at: nowIso }],
      { nowIso }
    ).catch(() => undefined),
  ]);

  return {
    handle,
    reels: saved.slice(0, limit).map((r) => ({
      ...r,
      ...(!r.thumb_r2_url
        ? { thumb_proxy_url: `/api/reels/${encodeURIComponent(r.shortcode)}/thumb` }
        : {}),
    })),
    fromCache: false,
    creditsUsed: 1,
    telemetry: getScrapeCreatorsTelemetrySnapshot(),
  };
}

export interface PurgeFilteredGlobalReelsResult {
  scanned: number;
  removed: number;
  reasons: Record<string, number>;
  targetLanguage: string;
  dryRun: boolean;
}

/**
 * Admin cleanup helper: scans `public.global_reels` against `evaluateReelLanguageAndQuality`
 * and removes rejected rows in safe batches so cached non-English / spam Reels are purged cleanly.
 */
export async function purgeFilteredGlobalReels(
  options: { targetLanguage?: string; dryRun?: boolean; maxScan?: number } = {},
  deps?: ReelsServiceDependencies
): Promise<PurgeFilteredGlobalReelsResult> {
  const supabase = requireSupabase(deps);
  const targetLanguage = normalizeTargetLanguage(options.targetLanguage);
  const dryRun = options.dryRun === true;
  const maxScan =
    typeof options.maxScan === 'number' && Number.isFinite(options.maxScan) && options.maxScan > 0
      ? Math.min(20_000, Math.round(options.maxScan))
      : 5_000;

  // Load creator display names once for richer script inspection
  const creatorNameByHandle = new Map<string, string>();
  try {
    const { data: creatorsRaw } = await supabase
      .from('global_creators')
      .select('handle, full_name, display_name')
      .limit(2000);
    for (const c of (creatorsRaw || []) as Array<Partial<GlobalCreatorRow>>) {
      if (c.handle) {
        creatorNameByHandle.set(
          normalizeInstagramHandle(c.handle),
          String(c.full_name || c.display_name || '')
        );
      }
    }
  } catch {
    // Non-fatal if global_creators is unavailable in mocks
  }

  const pageSize = 500;
  let offset = 0;
  let scanned = 0;
  const rejectedShortcodes: string[] = [];
  const reasons: Record<string, number> = {};

  while (scanned < maxScan) {
    const remaining = maxScan - scanned;
    const batchLimit = Math.min(pageSize, remaining);
    const extendedRes = await supabase
      .from('global_reels')
      .select(
        'shortcode, creator_handle, title, caption, transcript, views, likes, comments, audio_title, audio_artist, search_tags, trend_keywords, niche_tags, duration_seconds'
      )
      .range(offset, offset + batchLimit - 1);

    let data: unknown[] | null = (extendedRes.data as unknown[] | null) ?? null;
    let error: { message?: string } | null = extendedRes.error ?? null;

    if (error && /column .* does not exist/i.test(error.message || '')) {
      const fallbackRes = await supabase
        .from('global_reels')
        .select('shortcode, creator_handle, title, caption, transcript, views, likes, comments')
        .range(offset, offset + batchLimit - 1);
      data = (fallbackRes.data as unknown[] | null) ?? null;
      error = fallbackRes.error ?? null;
    }

    if (error) {
      throw new Error(`Failed scanning global_reels for language/quality purge: ${error.message}`);
    }
    const rows = (data || []) as GlobalReelRow[];
    if (rows.length === 0) break;

    for (const row of rows) {
      scanned += 1;
      if (!row?.shortcode) continue;
      const handleKey = normalizeInstagramHandle(row.creator_handle);
      const check = evaluateGlobalReelRowQuality(
        row,
        targetLanguage,
        creatorNameByHandle.get(handleKey) || null
      );
      if (!check.allowed) {
        rejectedShortcodes.push(row.shortcode);
        const reasonKey = check.reason || 'filtered';
        reasons[reasonKey] = (reasons[reasonKey] || 0) + 1;
      }
    }

    if (rows.length < batchLimit) break;
    offset += rows.length;
  }

  let removed = 0;
  if (!dryRun && rejectedShortcodes.length > 0) {
    const deleteBatchSize = 100;
    for (let i = 0; i < rejectedShortcodes.length; i += deleteBatchSize) {
      const slice = rejectedShortcodes.slice(i, i + deleteBatchSize);
      const { error: delErr } = await supabase
        .from('global_reels')
        .delete()
        .in('shortcode', slice);
      if (delErr) {
        throw new Error(`Failed deleting filtered global_reels batch: ${delErr.message}`);
      }
      removed += slice.length;
    }
  }

  return {
    scanned,
    removed: dryRun ? rejectedShortcodes.length : removed,
    reasons,
    targetLanguage,
    dryRun,
  };
}

export {
  fetchScrapeCreatorsJson as callScrapeCreatorsJson,
  requireSupabase,
  safeMergeUpsertReels as mergeUpsertGlobalReels,
};



