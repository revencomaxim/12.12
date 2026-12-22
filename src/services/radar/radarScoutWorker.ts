import type { SupabaseClient } from '@supabase/supabase-js';
import {
  recordZeroCreditTelemetry,
  runWithCostAccumulator,
} from '../../../server/costTelemetry.ts';
import { getCreditStore } from '../../../server/creditsService.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  ScrapeCreatorsNotConfiguredError,
  scrapeCreatorsFetch,
} from '../../../server/scrapeCreatorsPool.ts';
import {
  AllIgProvidersExhaustedError,
  createSupabaseCreatorPkHooks,
  hasNonScIgProviderConfigured,
  heraScrapeAdapter,
  igGetSimilarCreators,
  IgProviderError,
  isNumericPkString,
  routeLegacyInstagramPath,
  seedHeraScrapeUserIdCache,
  toCleanIdString,
  type IgProviderCallOptions,
  type NormalizedIgPage,
  type NormalizedIgSearchUser,
} from '../../../server/services/igProviders/index.ts';
import {
  evaluateReelLanguageAndQuality,
} from '../../../server/reelLanguageQualityFilter.ts';
import {
  applyTriageDecisionToReel,
  splitMultiPillarNiches,
  triageReelsBatch,
  verifyCandidateCreatorsBatch,
  type TriageReelsBatchOptions,
} from '../../../server/videoRadarTriageService.ts';
import { SCRAPECREATORS_SEARCH_MAX_PAGE } from '../../../server/services/videoRadarQueryPlanner.ts';
import {
  attachCachedFormatsToSearchTags,
  normalizeVideoRadarFormat,
  type VideoRadarFormatFilter,
  type VideoRadarStoredFormat,
} from '../../utils/videoRadarFormats.ts';
import {
  classifyReelFormatDeterministic,
  triggerBackgroundFormatBackfill,
  triggerBackgroundFormatClassification,
  type VisionClassifierDependencies,
} from './formatClassifier.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import {
  buildCanonicalReelPermalink,
  computeEngagementRate,
  computeMedianViews,
  computeOutlierScore,
  deriveHumanReadableReelTitle,
  getEphemeralMediaUrls,
  getSupabaseAdminClient,
  mergeCreatorRow,
  mergeReelRow,
  normalizeInstagramHandle,
  parseScrapeCreatorsPopularSearchPayload,
  parseScrapeCreatorsUserReelsPayload,
  rememberEphemeralMediaUrls,
  sanitizeGlobalReelRowForDb,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type ParsedScrapeCreatorsReel,
} from '../reelsDatabaseService.ts';
import {
  getR2Config,
  getR2TlsCircuitStatus,
  mirrorImageToR2,
  type R2MirrorOptions,
} from '../r2Media.ts';
import {
  buildSafeRadarSearchQuery,
  type DnaRadarPlan,
  type VideoRadarScope,
} from './dnaRadarPlanner.ts';
import {
  deriveFallbackClustersFromPlan,
  hasPositiveTopicalRelevanceForClusters,
  isDomainMismatchForClusters,
} from './radarDomainGuard.ts';
import {
  classifyReelsNicheBatch,
  doesVerifiedNicheMatchClusters,
  hasPositiveNicheEvidence,
  isShockOrGraphicReel,
  mapCanonicalNicheToDefaultClusters,
  mapClustersToCanonicalNiches,
  NICHE_VERIFIED_MIN_CONFIDENCE,
  type NicheClassifierDependencies,
} from './nicheClassifier.ts';
import {
  enqueueRadarThumbnailsForR2Mirror,
  RADAR_THUMB_MIRROR_CONCURRENCY,
} from './thumbnailMirrorService.ts';
import type { RadarTasteProfile } from './radarTasteService.ts';
import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
} from '../../types/creatorPersonalization.ts';

export type RadarScoutChannel = 'creator_match' | 'open_discovery' | 'adjacent_craft';

export interface RadarScoutReelRow extends GlobalReelRow {
  thumb_source_url?: string | null;
  niche_clusters?: string[] | null;
  language?: string | null;
  scout_channel?: RadarScoutChannel | null;
  is_low_craft?: boolean | null;
  serve_count?: number | null;
  last_served_at?: string | null;
}

export interface RadarScoutDependencies {
  supabase?: SupabaseClient | null;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  skipR2Mirror?: boolean;
  /** Skip async Vertex AI Vision classification (useful in isolated unit tests) */
  skipVisionClassification?: boolean;
  visionDeps?: VisionClassifierDependencies;
  /** Optional override for single-call batch Vertex AI niche & shock classifier */
  nicheClassifierDeps?: NicheClassifierDependencies;
  /** Optional override for universal gemini-3.1-flash-lite batch triage gate */
  triageDeps?: Pick<TriageReelsBatchOptions, 'modelCaller' | 'deterministicOnly' | 'forceRetriage'>;
  /** Override ScrapeCreators HTTP JSON fetcher for deterministic unit tests */
  scrapeJsonImpl?: (pathAndQuery: string, opts: { signal?: AbortSignal; timeoutMs: number }) => Promise<unknown>;
}

export interface RadarScoutResult {
  savedReels: RadarScoutReelRow[];
  creatorMatchSavedCount: number;
  openDiscoverySavedCount: number;
  adjacentCraftSavedCount: number;
  filteredOffLanguageCount: number;
  filteredMemeSpamCount: number;
  apiCallsMade: number;
  cacheHitsFree?: number;
  creditsCharged?: number;
  queriesUsed: string[];
  keysExhausted: boolean;
  rateLimited: boolean;
  dedupedSkipped?: number;
  cooldownBlocked?: boolean;
  error?: string;
}

export const LOW_WATERMARK_UNSEEN = 35;
export const TARGET_RESERVOIR_UNSEEN = 80;
export const AUTO_REFILL_NICHE_COOLDOWN_MS = 15 * 60_000; // 15-minute niche auto-refill cooldown
export const BACKGROUND_REFILL_COOLDOWN_MS = 30 * 60_000; // 30-minute passive background refill spacing
export const AUTO_REPLENISH_SCROLL_COOLDOWN_MS = 120_000; // 2-minute anti-burst guard for active paid scroll replenish
export const CLUSTER_SCOUT_COOLDOWN_MS = AUTO_REFILL_NICHE_COOLDOWN_MS;
export const REFILL_SPACING_LOW_MS = AUTO_REFILL_NICHE_COOLDOWN_MS;
export const CLUSTER_SCOUT_LOW_POOL_COOLDOWN_MS = AUTO_REFILL_NICHE_COOLDOWN_MS;
export const REFILL_SPACING_ZERO_MS = AUTO_REFILL_NICHE_COOLDOWN_MS;
export const CREATOR_SNOWBALL_REELS_PER_HANDLE = 20;
export const CREATOR_REFRESH_COOLDOWN_MS = 48 * 60 * 60_000; // 48h creator refresh cooldown
export const CREATOR_SNOWBALL_CRAWL_TTL_MS = 48 * 60 * 60_000; // 48h TTL per crawled creator handle
export const SCOUT_PER_CALL_TIMEOUT_MS = 35_000;
export const SCOUT_BOUNDED_CONCURRENCY = 5;
export const SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS = 90_000; // Hard 90s single-flight lock TTL
const CLUSTER_SCOUT_LOCK_TTL_MS = SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS;
export const DEFAULT_MAX_SCOUT_API_CALLS_COLD = 3;
export const DEFAULT_MAX_SCOUT_API_CALLS_BG = 3;
export const DEFAULT_MAX_AUTO_SCOUT_CALLS_PER_NICHE_DAY = 24;
export const DEFAULT_MAX_GLOBAL_AUTO_SCOUT_CALLS_PER_DAY = 90;
export const ROUTINE_SCOUT_CACHE_MAX_AGE = '48h';
export const PROFILE_SEARCH_CACHE_MAX_AGE = '7d';
const SCOUT_MAP_MAX_ENTRIES = 500;
const COLD_WAVE_TIMEOUT_MS = 32_000;
export const COLD_WAVE_MANUAL_TIMEOUT_MS = 38_000;
const BACKGROUND_CALL_TIMEOUT_MS = 35_000;
export const THUMB_R2_MIRROR_CONCURRENCY = 4;

export const INGEST_FLOP_MIN_VIEWS_AFTER_48H = 1_500;
export const INGEST_FLOP_LOW_OUTLIER_VIEWS = 5_000;
export const INGEST_FLOP_LOW_OUTLIER_SCORE = 0.5;
export const INGEST_FLOP_LOW_ENGAGEMENT_PCT = 1.5;
export const INGEST_MAX_AGE_DAYS = 120;
export const INGEST_EVERGREEN_MIN_VIEWS = 50_000;

interface InFlightClusterScoutEntry {
  promise: Promise<RadarScoutResult>;
  createdAt: number;
}

const inFlightClusterScouts = new Map<string, InFlightClusterScoutEntry>();
const lastClusterScoutAt = new Map<string, number>();
const inFlightNicheScouts = new Map<string, InFlightClusterScoutEntry>();
const lastNicheAutoScoutAt = new Map<string, number>();
const lastNicheAutoReplenishAt = new Map<string, number>();
const queryPageCursorMap = new Map<string, number>();
const nicheQueryRotationCursorMap = new Map<string, number>();
const crawledCreatorAtMap = new Map<string, number>();
const inFlightThumbR2Mirrors = new Set<string>();
const dailyAutoScoutCallsByNiche = new Map<string, number>();
let dailyAutoScoutDayKey = '';
let dailyGlobalAutoScoutCalls = 0;

function getUtcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function rollDailyAutoScoutWindow(nowMs = Date.now()): string {
  const key = getUtcDayKey(nowMs);
  if (dailyAutoScoutDayKey !== key) {
    dailyAutoScoutDayKey = key;
    dailyGlobalAutoScoutCalls = 0;
    dailyAutoScoutCallsByNiche.clear();
  }
  return key;
}

function resolveEnvPositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function getDailyAutoScoutBudgetLimits(
  env: Record<string, string | undefined> = process.env
): { perNicheDay: number; globalDay: number } {
  return {
    perNicheDay: resolveEnvPositiveInt(
      env.RADAR_MAX_AUTO_SCOUT_CALLS_PER_NICHE_DAY,
      DEFAULT_MAX_AUTO_SCOUT_CALLS_PER_NICHE_DAY
    ),
    globalDay: resolveEnvPositiveInt(
      env.RADAR_MAX_GLOBAL_AUTO_SCOUT_CALLS_PER_DAY,
      DEFAULT_MAX_GLOBAL_AUTO_SCOUT_CALLS_PER_DAY
    ),
  };
}

export function getDailyAutoScoutBudgetStatus(
  plan?: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now(),
  env: Record<string, string | undefined> = process.env
): {
  dayKey: string;
  globalUsed: number;
  globalLimit: number;
  nicheUsed: number;
  nicheLimit: number;
  exhausted: boolean;
} {
  const dayKey = rollDailyAutoScoutWindow(nowMs);
  const { perNicheDay, globalDay } = getDailyAutoScoutBudgetLimits(env);
  const guardKey = plan ? buildNicheLanguageGuardKey(plan) : '';
  const nicheUsed = guardKey ? (dailyAutoScoutCallsByNiche.get(guardKey) ?? 0) : 0;
  const exhausted =
    dailyGlobalAutoScoutCalls >= globalDay || (Boolean(guardKey) && nicheUsed >= perNicheDay);
  return {
    dayKey,
    globalUsed: dailyGlobalAutoScoutCalls,
    globalLimit: globalDay,
    nicheUsed,
    nicheLimit: perNicheDay,
    exhausted,
  };
}

function recordDailyAutoScoutCall(guardKey: string, nowMs = Date.now()): void {
  rollDailyAutoScoutWindow(nowMs);
  dailyGlobalAutoScoutCalls += 1;
  const next = (dailyAutoScoutCallsByNiche.get(guardKey) ?? 0) + 1;
  setBoundedMapEntry(dailyAutoScoutCallsByNiche, guardKey, next, SCOUT_MAP_MAX_ENTRIES);
}

export function buildNicheLanguageGuardKey(plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>): string {
  const niche = String(plan.nicheKey || plan.primaryNiche || 'general')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'general';
  const lang = String(plan.targetLanguageCode || 'en').trim().toLowerCase() || 'en';
  return `${niche}:${lang}`;
}

export function isNicheAutoScoutOnCooldown(
  plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now()
): boolean {
  const guardKey = buildNicheLanguageGuardKey(plan);
  const lastAt = lastNicheAutoScoutAt.get(guardKey) ?? 0;
  return lastAt > 0 && nowMs - lastAt < AUTO_REFILL_NICHE_COOLDOWN_MS;
}

export function recordNicheAutoScoutTimestamp(
  plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now()
): void {
  const guardKey = buildNicheLanguageGuardKey(plan);
  setBoundedMapEntry(lastNicheAutoScoutAt, guardKey, nowMs, SCOUT_MAP_MAX_ENTRIES);
}

export function isNicheAutoReplenishOnCooldown(
  plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now()
): boolean {
  const guardKey = buildNicheLanguageGuardKey(plan);
  const lastAt = lastNicheAutoReplenishAt.get(guardKey) ?? 0;
  return lastAt > 0 && nowMs - lastAt < AUTO_REPLENISH_SCROLL_COOLDOWN_MS;
}

export function recordNicheAutoReplenishTimestamp(
  plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now()
): void {
  const guardKey = buildNicheLanguageGuardKey(plan);
  setBoundedMapEntry(lastNicheAutoReplenishAt, guardKey, nowMs, SCOUT_MAP_MAX_ENTRIES);
}

export function getNicheScoutGuardStatus(
  plan: Pick<DnaRadarPlan, 'nicheKey' | 'primaryNiche' | 'targetLanguageCode'>,
  nowMs = Date.now()
): { guardKey: string; inFlight: boolean; onCooldown: boolean; remainingCooldownMs: number } {
  const guardKey = buildNicheLanguageGuardKey(plan);
  const inflight = inFlightNicheScouts.get(guardKey);
  const isLocked = Boolean(inflight && nowMs - inflight.createdAt < SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS);
  const lastAt = lastNicheAutoScoutAt.get(guardKey) ?? 0;
  const elapsed = lastAt > 0 ? nowMs - lastAt : AUTO_REFILL_NICHE_COOLDOWN_MS;
  const remainingCooldownMs = Math.max(0, AUTO_REFILL_NICHE_COOLDOWN_MS - elapsed);
  return {
    guardKey,
    inFlight: isLocked,
    onCooldown: remainingCooldownMs > 0,
    remainingCooldownMs,
  };
}

function logScrapeCreatorsBudgetTelemetry(entry: {
  source: string;
  guardKey: string;
  callsUsed: number;
  cacheHitsFree?: number;
  creditsCharged?: number;
  newReelsInserted: number;
  dedupedSkipped: number;
  cooldownBlocked: boolean;
}): void {
  console.info(
    `[VideoRadar][SC-Budget] ${JSON.stringify({
      source: entry.source,
      guardKey: entry.guardKey,
      callsUsed: entry.callsUsed,
      cacheHitsFree: entry.cacheHitsFree ?? 0,
      creditsCharged: entry.creditsCharged ?? entry.callsUsed,
      newReelsInserted: entry.newReelsInserted,
      dedupedSkipped: entry.dedupedSkipped,
      cooldownBlocked: entry.cooldownBlocked,
    })}`
  );
}

export function clearRadarScoutStateForTests(): void {
  inFlightClusterScouts.clear();
  lastClusterScoutAt.clear();
  inFlightNicheScouts.clear();
  lastNicheAutoScoutAt.clear();
  lastNicheAutoReplenishAt.clear();
  queryPageCursorMap.clear();
  nicheQueryRotationCursorMap.clear();
  crawledCreatorAtMap.clear();
  inFlightThumbR2Mirrors.clear();
  dailyAutoScoutCallsByNiche.clear();
  dailyAutoScoutDayKey = '';
  dailyGlobalAutoScoutCalls = 0;
}

export function getRadarScoutStateCountsForTests(): {
  inFlight: number;
  cooldowns: number;
  cursors: number;
} {
  return {
    inFlight: inFlightClusterScouts.size,
    cooldowns: lastClusterScoutAt.size,
    cursors: queryPageCursorMap.size,
  };
}

/**
 * Bounded concurrent (max 4), fire-and-forget background R2 thumbnail mirror.
 * Mirrors lightweight cover images for newly scouted or served reels where `thumb_r2_url` is null
 * and persists the resulting `thumb_r2_url` back to `global_reels` without blocking feed responses.
 */
export function enqueueThumbnailsForBackgroundR2Mirror(
  reels: ReadonlyArray<Pick<RadarScoutReelRow, 'shortcode' | 'thumb_r2_url' | 'thumb_source_url'>>,
  options?: {
    supabase?: SupabaseClient | null;
    env?: NodeJS.ProcessEnv;
    maxItems?: number;
    concurrency?: number;
    mirrorImageImpl?: (
      sourceUrl: string,
      key: string,
      opts?: R2MirrorOptions
    ) => Promise<string | null>;
    r2Options?: R2MirrorOptions;
  }
): string[] {
  const env = options?.env ?? process.env;
  const mirrorFn = options?.mirrorImageImpl ?? mirrorImageToR2;
  if (!options?.mirrorImageImpl) {
    const r2Cfg = getR2Config(env);
    if (
      !r2Cfg.configured ||
      (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)
    ) {
      return [];
    }
  }

  const supabase = options?.supabase !== undefined ? options.supabase : getSupabaseAdminClient(env);
  const limit = Math.max(1, Math.min(32, options?.maxItems ?? 16));
  const concurrency = Math.max(1, Math.min(THUMB_R2_MIRROR_CONCURRENCY, options?.concurrency ?? THUMB_R2_MIRROR_CONCURRENCY));
  const nowMs = Date.now();

  const queue: Array<{ shortcode: string; sourceUrl: string }> = [];
  const seen = new Set<string>();
  for (const row of reels) {
    if (queue.length >= limit) break;
    const code = String(row.shortcode || '').trim();
    if (!code || seen.has(code)) continue;
    if (row.thumb_r2_url && /^https?:\/\//i.test(row.thumb_r2_url.trim())) continue;
    if (inFlightThumbR2Mirrors.has(code)) continue;

    const ephemeral = getEphemeralMediaUrls(code, nowMs);
    const sourceUrl = (row.thumb_source_url || ephemeral.thumbUrl || '').trim();
    if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) continue;

    seen.add(code);
    inFlightThumbR2Mirrors.add(code);
    queue.push({ shortcode: code, sourceUrl });
  }

  if (queue.length === 0) return [];

  let cursor = 0;
  const workerCount = Math.min(concurrency, queue.length);
  const runWorker = async () => {
    while (cursor < queue.length) {
      const idx = cursor;
      cursor += 1;
      const item = queue[idx];
      if (!item) break;
      try {
        const mirroredUrl = await mirrorFn(item.sourceUrl, `thumbs/${item.shortcode}.jpg`, {
          env,
          ...options?.r2Options,
        });
        if (mirroredUrl && supabase) {
          await supabase
            .from('global_reels')
            .update({
              thumb_r2_url: mirroredUrl,
              updated_at: new Date().toISOString(),
            })
            .eq('shortcode', item.shortcode);
        }
      } catch {
        // Best-effort background thumbnail mirror must never reject or block feed responses
      } finally {
        inFlightThumbR2Mirrors.delete(item.shortcode);
      }
    }
  };

  void Promise.all(Array.from({ length: workerCount }, () => runWorker())).catch(() => undefined);
  return queue.map((q) => q.shortcode);
}

const OPTIONAL_V2_REEL_COLUMNS = [
  'niche_clusters',
  'language',
  'scout_channel',
  'video_format',
  'video_format_secondary',
  'format_source',
  'format_confidence',
  'verified_niche',
  'niche_confidence',
  'is_shock_or_graphic',
  'duration_sec',
  'audio_title',
  'audio_artist',
  'audio_is_original',
  'is_low_craft',
  'serve_count',
  'last_served_at',
  'outlier_basis',
  'source_type',
  'niche_tags',
  'trend_keywords',
  'search_tags',
  'audio_id',
  'media_unavailable',
] as const;

const VAGUE_AMBIGUOUS_SINGLE_WORD_QUERIES = new Set([
  'cinematic',
  'project',
  'story',
  'stories',
  'viral',
  'lifting',
  'tips',
  'video',
  'reel',
  'reels',
  'design',
  'creative',
  'bold',
  'performance',
  'holiday',
  'holidays',
  'niche',
  'content',
  'life',
  'creator',
  'blackmagic',
  'camera',
  'fitness',
  'settings',
  'seo',
  'gym',
  'food',
  'tech',
  'business',
  'travel',
  'cooking',
  'lighting',
  'editing',
  'marketing',
  'sales',
  'saas',
  'startup',
  'cinematography',
  'videography',
  'filmmaker',
  'filmmaking',
  'chef',
]);

const UNAMBIGUOUS_CRAFT_FALLBACK_BY_NICHE: Record<string, readonly string[]> = {
  filmmaking: [
    'cinematography lighting breakdown',
    'filmmaking lighting tips',
    'color grading workflow',
    'videography camera setup',
    'broll tutorial breakdown',
    'camera lighting setup',
    'davinci resolve grading',
    'filmmaker behind the scenes',
  ],
  fitness: [
    'hypertrophy workout',
    'strength training form',
    'gym biomechanics',
    'squat deadlift cues',
  ],
  business_marketing: [
    'startup founder lessons',
    'business marketing strategy',
    'saas growth breakdown',
    'agency client acquisition',
  ],
  creator_growth: [
    'content strategy tips',
    'youtube retention breakdown',
    'video scripting tips',
    'instagram reels strategy',
  ],
  tech_ai: [
    'software engineering tips',
    'ai workflow automation',
    'coding app tutorial',
    'developer productivity',
  ],
  cooking_food: [
    'chef cooking technique',
    'homemade pasta recipe',
    'specialty coffee espresso',
    'culinary knife skills',
  ],
  beauty_skincare: [
    'skincare routine tips',
    'clean beauty essentials',
    'everyday makeup routine',
    'daily glow skincare',
  ],
  fashion_style: [
    'capsule wardrobe essentials',
    'everyday outfit ideas',
    'personal styling tips',
    'minimalist fashion lookbook',
  ],
  entertainment_lifestyle: [
    'morning routine realistic',
    'self care daily habits',
    'healthy relationship habits',
    'day in my life routine',
  ],
  finance: [
    'personal finance habits',
    'investing basics explained',
    'budgeting tips realistic',
    'wealth building strategy',
  ],
  travel_vanlife: [
    'solo travel guide',
    'travel itinerary tips',
    'vanlife daily routine',
    'hidden travel gems',
  ],
  interior_home: [
    'interior design tips',
    'home organization ideas',
    'minimalist apartment tour',
    'home styling makeover',
  ],
  automotive: [
    'car detailing tips',
    'car review walkthrough',
    'motorsport track day',
    'automotive build showcase',
  ],
};

/**
 * Rewrites bare 1-word or ambiguous search terms (like "blackmagic", "viral", "reels",
 * "camera", "fitness", "settings", "seo") into concrete 2-3 word practitioner queries
 * before calling ScrapeCreators. Never falls back to filmmaking for non-filmmaking niches.
 */
export function enforceUnambiguousCraftSearchQuery(
  rawQuery: string,
  targetClusters: readonly string[],
  seedIdx = 0
): string {
  const cleaned = String(rawQuery || '')
    .trim()
    .replace(/\s+/g, ' ');
  const lower = cleaned.toLowerCase();
  const words = lower.split(' ').filter(Boolean);
  const isVague =
    words.length === 0 ||
    words.length === 1 ||
    (words.length <= 2 && words.every((w) => VAGUE_AMBIGUOUS_SINGLE_WORD_QUERIES.has(w)));

  if (!isVague) return cleaned;

  const canonical = mapClustersToCanonicalNiches(targetClusters)[0];
  const craftPool = canonical ? UNAMBIGUOUS_CRAFT_FALLBACK_BY_NICHE[canonical] : undefined;
  if (craftPool && craftPool.length > 0) {
    return craftPool[Math.abs(seedIdx) % craftPool.length];
  }
  const clusterSlug = String(targetClusters[0] || '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (clusterSlug && clusterSlug.split(' ').length >= 2) {
    return `${clusterSlug} tips`;
  }
  if (clusterSlug) {
    return `${clusterSlug} daily routine`;
  }
  return cleaned ? `${cleaned} tips` : 'creator storytelling tips';
}

const OPTIONAL_V2_CREATOR_COLUMNS = [
  'niche_clusters',
  'dna_archetypes',
  'language',
  'creator_quality_score',
  'last_reels_pulled_at',
  'niche_tags',
  'trend_keywords',
  'display_name',
] as const;

function stripUnknownColumns(
  rows: Array<Record<string, unknown>>,
  errorMessage: string,
  optionalColumns: readonly string[]
): { stripped: Array<Record<string, unknown>>; removedAny: boolean } {
  const lower = errorMessage.toLowerCase();
  const toRemove = new Set<string>();
  for (const col of optionalColumns) {
    if (lower.includes(col.toLowerCase())) {
      toRemove.add(col);
    }
  }
  if (toRemove.size === 0) {
    return { stripped: rows, removedAny: false };
  }
  let removedAny = false;
  const stripped = rows.map((row) => {
    const next = { ...row };
    for (const col of toRemove) {
      if (col in next) {
        delete next[col];
        removedAny = true;
      }
    }
    return next;
  });
  return { stripped, removedAny };
}

function clampSearchPage(rawPage: number): number {
  if (!Number.isFinite(rawPage)) return 1;
  return Math.max(1, Math.min(SCRAPECREATORS_SEARCH_MAX_PAGE, Math.round(rawPage)));
}

function nextQueryPage(
  queryKey: string,
  requestedPage?: number,
  advanceExisting = true
): number {
  const prev = touchBoundedMapEntry(queryPageCursorMap, queryKey) ?? 0;
  if (prev >= 1) {
    const advanced = prev >= SCRAPECREATORS_SEARCH_MAX_PAGE ? 1 : prev + 1;
    const next =
      !advanceExisting &&
      typeof requestedPage === 'number' &&
      Number.isFinite(requestedPage) &&
      requestedPage > prev
        ? clampSearchPage(requestedPage)
        : advanced;
    setBoundedMapEntry(queryPageCursorMap, queryKey, next, SCOUT_MAP_MAX_ENTRIES);
    return next;
  }
  const initial =
    typeof requestedPage === 'number' && Number.isFinite(requestedPage) && requestedPage >= 1
      ? clampSearchPage(requestedPage)
      : 1;
  setBoundedMapEntry(queryPageCursorMap, queryKey, initial, SCOUT_MAP_MAX_ENTRIES);
  return initial;
}

function advanceNicheQueryRotationCursor(rotationKey: string, poolSize: number, step: number): number {
  const safePool = Math.max(1, poolSize);
  const current = touchBoundedMapEntry(nicheQueryRotationCursorMap, rotationKey) ?? 0;
  const offset = current % safePool;
  setBoundedMapEntry(
    nicheQueryRotationCursorMap,
    rotationKey,
    (current + Math.max(1, step)) % Math.max(1_000, safePool * 100),
    SCOUT_MAP_MAX_ENTRIES
  );
  return offset;
}

function wasCreatorRecentlyCrawled(handle: string, nowMs = Date.now()): boolean {
  const norm = normalizeInstagramHandle(handle);
  if (!norm) return true;
  const lastAt = crawledCreatorAtMap.get(norm) ?? 0;
  return lastAt > 0 && nowMs - lastAt < CREATOR_SNOWBALL_CRAWL_TTL_MS;
}

function markCreatorCrawled(handle: string, nowMs = Date.now()): void {
  const norm = normalizeInstagramHandle(handle);
  if (!norm) return;
  setBoundedMapEntry(crawledCreatorAtMap, norm, nowMs, SCOUT_MAP_MAX_ENTRIES);
}

/**
 * Queries Supabase `global_reels` for shortcodes that already exist in DB so we never
 * waste Vertex AI batch-classifier slots on duplicate reels scraped in a new wave.
 */
async function queryExistingGlobalReelShortcodes(
  supabase: SupabaseClient | null,
  shortcodes: string[]
): Promise<Set<string>> {
  const existing = new Set<string>();
  if (!supabase || shortcodes.length === 0) return existing;
  try {
    const unique = Array.from(new Set(shortcodes.map((c) => String(c || '').trim()).filter(Boolean)));
    if (unique.length === 0) return existing;
    const base = supabase.from('global_reels').select('shortcode');
    if (typeof (base as unknown as { in?: unknown }).in !== 'function') return existing;
    const { data, error } = await (
      base as unknown as {
        in: (col: string, vals: string[]) => Promise<{ data: unknown[] | null; error: unknown }>;
      }
    ).in('shortcode', unique);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row && typeof row === 'object' && 'shortcode' in row) {
          const code = String((row as { shortcode?: unknown }).shortcode || '').trim();
          if (code) existing.add(code);
        }
      }
    }
  } catch {
    // Non-fatal: worst case we classify the batch anyway
  }
  return existing;
}

async function fetchScoutJson(
  pathAndQuery: string,
  opts: {
    timeoutMs: number;
    signal?: AbortSignal;
    deps?: RadarScoutDependencies;
    onResponseMeta?: (meta: { cached: boolean; creditsCharged: number }) => void;
  }
): Promise<unknown> {
  const reportMeta = (payload: unknown) => {
    if (!opts.onResponseMeta) return;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const rec = payload as Record<string, unknown>;
      const cached = rec.cached === true;
      const creditsCharged =
        typeof rec.credits_charged === 'number' && Number.isFinite(rec.credits_charged)
          ? Math.max(0, rec.credits_charged)
          : cached
            ? 0
            : 1;
      opts.onResponseMeta({ cached, creditsCharged });
    } else {
      opts.onResponseMeta({ cached: false, creditsCharged: 1 });
    }
  };

  if (opts.deps?.scrapeJsonImpl) {
    const res = await opts.deps.scrapeJsonImpl(pathAndQuery, {
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
    reportMeta(res);
    return res;
  }

  if (hasNonScIgProviderConfigured(opts.deps?.env)) {
    const bridged = await routeLegacyInstagramPath(pathAndQuery, {
      env: opts.deps?.env,
      fetchImpl: opts.deps?.fetchImpl,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
      supabase: opts.deps?.supabase,
    });
    if (bridged.handled) {
      reportMeta(bridged.payload);
      return bridged.payload;
    }
  }

  const resp = await scrapeCreatorsFetch(pathAndQuery, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    noRetryOnTimeout: true,
    skipKeyCooldownOnTimeout: true,
    env: opts.deps?.env,
    fetchImpl: opts.deps?.fetchImpl,
  });

  const text = await resp.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }

  if (!resp.ok) {
    if (resp.status === 404 && pathAndQuery.startsWith('/v1/instagram/search/profiles')) {
      return { users: [], profiles: [], data: [] };
    }
    const msg =
      json && typeof json === 'object' && 'message' in json
        ? String((json as Record<string, unknown>).message)
        : `HTTP ${resp.status}`;
    throw new Error(`ScrapeCreators API error (${resp.status}): ${msg}`);
  }
  reportMeta(json);
  return json;
}

function pickMarketRegion(regions: readonly string[], seedIdx: number): string {
  const safe = regions.length > 0 ? regions : ['US', 'GB', 'CA', 'AU'];
  return safe[Math.abs(seedIdx) % safe.length] || 'US';
}

/**
 * Evaluates view, outlier, engagement, and recency quality floors at ingestion so
 * clear flops (e.g., 122/236-view duds, 9mo-old 822-view clips, 0.4x low-engagement flops)
 * are rejected or flagged `is_low_craft = true` instead of polluting `global_reels`.
 */
export function evaluateScoutedReelQualityFloor(params: {
  views: number | null;
  outlierScore: number | null;
  engagementRate: number;
  postedAt?: string | null;
  nowMs?: number;
}): { isLowCraft: boolean; reject: boolean; reason?: string } {
  const nowMs = params.nowMs ?? Date.now();
  const postedTs = params.postedAt ? Date.parse(params.postedAt) : NaN;
  const ageHours = Number.isFinite(postedTs) ? Math.max(0, (nowMs - postedTs) / 3_600_000) : null;
  const ageDays = ageHours !== null ? ageHours / 24 : null;

  const views = typeof params.views === 'number' && Number.isFinite(params.views) ? params.views : null;
  const outlier =
    typeof params.outlierScore === 'number' && Number.isFinite(params.outlierScore)
      ? params.outlierScore
      : null;
  const engagement =
    typeof params.engagementRate === 'number' && Number.isFinite(params.engagementRate)
      ? params.engagementRate
      : 0;

  // Reject stale reels > 120d unless they are strong evergreen outliers (>= 50K views)
  if (ageDays !== null && ageDays > INGEST_MAX_AGE_DAYS && (views === null || views < INGEST_EVERGREEN_MIN_VIEWS)) {
    return { isLowCraft: true, reject: true, reason: 'stale_non_evergreen_flop' };
  }

  // Reject clear low-view flops (< 1,500 views once older than 48h, or unknown age)
  if (views !== null && views < INGEST_FLOP_MIN_VIEWS_AFTER_48H && (ageHours === null || ageHours >= 48)) {
    return { isLowCraft: true, reject: true, reason: 'low_views_flop' };
  }

  // Reject clear underperformers (< 5K views + < 0.5x outlier + < 1.5% engagement)
  if (
    views !== null &&
    views < INGEST_FLOP_LOW_OUTLIER_VIEWS &&
    outlier !== null &&
    outlier < INGEST_FLOP_LOW_OUTLIER_SCORE &&
    engagement < INGEST_FLOP_LOW_ENGAGEMENT_PCT
  ) {
    return { isLowCraft: true, reject: true, reason: 'underperforming_low_engagement_flop' };
  }

  return { isLowCraft: false, reject: false };
}

/**
 * Selects a creator's strongest recent reels for Track A ingestion instead of blindly slicing
 * the first 12 items (which often include 122-view duds and 9mo-old clips).
 */
export function selectStrongestRecentCreatorReels(
  parsedReels: ParsedScrapeCreatorsReel[],
  limit = 12,
  nowMs = Date.now()
): ParsedScrapeCreatorsReel[] {
  if (!Array.isArray(parsedReels) || parsedReels.length === 0) return [];
  const scored = parsedReels.map((r) => {
    const views = typeof r.views === 'number' && Number.isFinite(r.views) ? r.views : 0;
    const likes = Math.max(0, Number(r.likes || 0));
    const comments = Math.max(0, Number(r.comments || 0));
    const eng = computeEngagementRate(views > 0 ? views : null, likes, comments);
    const postedTs = r.postedAt ? Date.parse(r.postedAt) : NaN;
    const ageDays = Number.isFinite(postedTs)
      ? Math.max(0, (nowMs - postedTs) / (24 * 60 * 60 * 1000))
      : 14;

    const quality = evaluateScoutedReelQualityFloor({
      views: views > 0 ? views : null,
      outlierScore: null,
      engagementRate: eng ?? 0,
      postedAt: r.postedAt,
      nowMs,
    });
    const viewScore = views > 0 ? Math.log10(views + 1) * 20 : 0;
    const recencyScore = Math.max(0, 25 - Math.min(25, ageDays * 0.4));
    const engScore = eng !== null ? Math.min(15, eng * 2) : 0;
    return {
      reel: r,
      rejected: quality.reject,
      score: viewScore + recencyScore + engScore,
    };
  });

  return scored
    .filter((entry) => !entry.rejected)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.reel);
}

/**
 * Evaluates a parsed reel against the strict deterministic Language + Anti-Meme / Creator-Craft Gate,
 * quality/recency floor, and domain/topical relevance gate before persistence.
 */
export function filterAndNormalizeScoutedReel(params: {
  parsed: ParsedScrapeCreatorsReel;
  plan: DnaRadarPlan;
  clusters: string[];
  scoutChannel: RadarScoutChannel;
  formatFilter?: VideoRadarFormatFilter;
  queryTag?: string;
  creatorMedianViews?: number;
  deferNicheClassification?: boolean;
  nowIso: string;
}):
  | { accepted: true; row: RadarScoutReelRow }
  | { accepted: false; category: 'off_language' | 'meme_spam' | 'low_quality'; reason: string } {
  const { parsed, plan, clusters, scoutChannel, nowIso } = params;
  const formatFilter = normalizeVideoRadarFormat(params.formatFilter);
  const allowVisualOnly = formatFilter === 'cinematic_broll';

  const quality = evaluateReelLanguageAndQuality(
    {
      caption: parsed.caption || parsed.title || '',
      creatorHandle: parsed.creatorHandle,
      creatorName: parsed.creatorFullName,
      locationName: parsed.locationName ?? null,
      audioTitle: parsed.audioTitle ?? null,
      audioArtist: parsed.audioArtist ?? null,
      views: parsed.views,
      likes: parsed.likes,
      comments: parsed.comments,
      durationSec: parsed.durationSec ?? null,
    },
    plan.targetLanguageLabel,
    {
      requireNarrativeSubstance: !allowVisualOnly,
      allowVisualOnly,
    }
  );

  if (!quality.allowed) {
    return {
      accepted: false,
      category: quality.category || 'low_quality',
      reason: quality.reason || 'quality_gate_rejected',
    };
  }

  const shortcode = String(parsed.shortcode || '').trim();
  const handle = normalizeInstagramHandle(parsed.creatorHandle);
  if (!shortcode || !handle) {
    return { accepted: false, category: 'low_quality', reason: 'missing_identifier' };
  }

  const views = typeof parsed.views === 'number' && Number.isFinite(parsed.views) ? parsed.views : null;
  const likes = Math.max(0, Math.round(parsed.likes || 0));
  const comments = Math.max(0, Math.round(parsed.comments || 0));
  const medianBase = Math.max(10_000, params.creatorMedianViews || 25_000);
  const outlierScore =
    views !== null && views > 0 ? computeOutlierScore(views, medianBase) : null;
  const engagementRate = computeEngagementRate(views, likes, comments) ?? 0;
  const title = deriveHumanReadableReelTitle(parsed.caption || parsed.title, handle, shortcode);

  const nowMs = Date.parse(nowIso) || Date.now();
  const floorCheck = evaluateScoutedReelQualityFloor({
    views,
    outlierScore,
    engagementRate,
    postedAt: parsed.postedAt || nowIso,
    nowMs,
  });
  if (floorCheck.reject) {
    return {
      accepted: false,
      category: 'low_quality',
      reason: floorCheck.reason || 'quality_floor_rejected',
    };
  }

  const domainCandidate = {
    title,
    caption: parsed.caption || null,
    creator_handle: handle,
    niche_tags: [],
    niche_clusters: [],
  };

  // Hard shock/gross/podiatry ban across all channels
  if (isShockOrGraphicReel(domainCandidate)) {
    return {
      accepted: false,
      category: 'low_quality',
      reason: 'shock_or_graphic',
    };
  }

  // Hard off-domain mismatch rejection across all channels (catches @_nail_art_house_, @thesmartstudyhub, @sold_by_henrygalasso)
  if (isDomainMismatchForClusters(domainCandidate, clusters)) {
    return {
      accepted: false,
      category: 'low_quality',
      reason: 'off_domain_mismatch',
    };
  }

  // Gate Track B open_discovery cluster stamping on positive niche evidence (unless caller opts into batch AI classification)
  if (
    !params.deferNicheClassification &&
    scoutChannel === 'open_discovery' &&
    clusters.length > 0 &&
    !hasPositiveNicheEvidence(domainCandidate, clusters) &&
    !hasPositiveTopicalRelevanceForClusters(domainCandidate, clusters, plan)
  ) {
    return {
      accepted: false,
      category: 'low_quality',
      reason: 'off_niche_no_topical_match',
    };
  }

  const fmt = classifyReelFormatDeterministic({
    title,
    caption: parsed.caption,
    search_tags: params.queryTag ? [params.queryTag] : [],
    audio_title: parsed.audioTitle ?? null,
    audio_artist: parsed.audioArtist ?? null,
    audio_is_original: parsed.isOriginalAudio ?? null,
    duration_sec: parsed.durationSec ?? null,
  });

  const rawQueryTag = typeof params.queryTag === 'string' ? params.queryTag.trim() : '';
  const isHandleQueryTag = rawQueryTag.startsWith('@');
  const formattedSearchQueryTag = rawQueryTag
    ? isHandleQueryTag
      ? `src_handle:${rawQueryTag.slice(1).toLowerCase()}`
      : rawQueryTag.toLowerCase()
    : '';
  const searchTags = attachCachedFormatsToSearchTags(
    [
      ...(formattedSearchQueryTag ? [formattedSearchQueryTag] : []),
      ...clusters,
      `ch:${scoutChannel}`,
      `lang:${plan.targetLanguageCode}`,
    ],
    {
      primaryFormat: fmt.format,
      secondaryFormat: fmt.secondaryFormat,
    }
  );

  rememberEphemeralMediaUrls(shortcode, {
    thumbUrl: parsed.thumbSourceUrl || null,
    videoUrl: parsed.videoSourceUrl || null,
  });

  const row: RadarScoutReelRow = {
    shortcode,
    permalink: parsed.permalink || buildCanonicalReelPermalink(shortcode),
    creator_handle: handle,
    title,
    caption: parsed.caption || null,
    thumb_r2_url: null,
    thumb_proxy_url: `/api/reels/${encodeURIComponent(shortcode)}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views,
    likes,
    comments,
    outlier_score: outlierScore,
    outlier_basis: params.creatorMedianViews ? 'creator' : 'niche',
    source_type: scoutChannel === 'creator_match' ? 'channel_sync' : 'niche_trend',
    engagement_rate: engagementRate,
    posted_at: parsed.postedAt || nowIso,
    last_stats_refresh_at: nowIso,
    niche_tags: clusters,
    niche_clusters: clusters,
    trend_keywords: rawQueryTag && !isHandleQueryTag ? [rawQueryTag] : clusters,
    search_tags: searchTags,
    video_format: fmt.format as VideoRadarStoredFormat,
    video_format_secondary: fmt.secondaryFormat ?? null,
    format_source: fmt.source,
    format_confidence: fmt.confidence,
    ...(parsed.audioId ? { audio_id: parsed.audioId } : {}),
    ...(parsed.audioTitle ? { audio_title: parsed.audioTitle } : {}),
    ...(parsed.audioArtist ? { audio_artist: parsed.audioArtist } : {}),
    ...(typeof parsed.isOriginalAudio === 'boolean'
      ? { audio_is_original: parsed.isOriginalAudio }
      : {}),
    ...(typeof parsed.durationSec === 'number' ? { duration_sec: parsed.durationSec } : {}),
    language: plan.targetLanguageCode,
    scout_channel: scoutChannel,
    is_low_craft: floorCheck.isLowCraft,
    serve_count: 0,
    last_served_at: null,
    updated_at: nowIso,
  };

  return { accepted: true, row };
}

export async function upsertScoutedCreators(
  supabase: SupabaseClient | null,
  creators: Array<{
    handle: string;
    creatorPk?: string | null;
    fullName?: string | null;
    followersCount?: number;
    medianViews?: number;
    nicheClusters: string[];
    archetypes: string[];
    language: string;
    pulledReelsNow?: boolean;
  }>,
  nowIso: string
): Promise<void> {
  if (!supabase || creators.length === 0) return;

  const deduped = new Map<string, (typeof creators)[number]>();
  for (const c of creators) {
    const h = normalizeInstagramHandle(c.handle);
    if (!h) continue;
    const prev = deduped.get(h);
    if (!prev) {
      deduped.set(h, { ...c, handle: h });
    } else {
      deduped.set(h, {
        ...prev,
        creatorPk: c.creatorPk || prev.creatorPk,
        fullName: c.fullName || prev.fullName,
        followersCount: Math.max(prev.followersCount || 0, c.followersCount || 0),
        medianViews: Math.max(prev.medianViews || 0, c.medianViews || 0),
        nicheClusters: Array.from(new Set([...prev.nicheClusters, ...c.nicheClusters])),
        archetypes: Array.from(new Set([...prev.archetypes, ...c.archetypes])),
        pulledReelsNow: Boolean(prev.pulledReelsNow || c.pulledReelsNow),
      });
    }
  }

  const handles = Array.from(deduped.keys());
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
    (existingRaw as GlobalCreatorRow[]).map((row) => [row.handle, row])
  );

  let payload: Array<Record<string, unknown>> = Array.from(deduped.values()).map((c) => {
    const existing = existingMap.get(c.handle);
    const merged = mergeCreatorRow(
      existing,
      {
        handle: c.handle,
        full_name: c.fullName || null,
        followers_count: Math.max(0, Math.round(c.followersCount || 0)),
        median_views: Math.max(0, Math.round(c.medianViews || 0)),
        ...(c.creatorPk && isNumericPkString(c.creatorPk) ? { creator_pk: c.creatorPk } : {}),
        niche_tags: c.nicheClusters,
        niche_clusters: c.nicheClusters,
        dna_archetypes: c.archetypes,
        language: c.language,
        ...(c.pulledReelsNow ? { last_reels_pulled_at: nowIso, last_synced_at: nowIso } : {}),
        updated_at: nowIso,
      },
      { nowIso }
    );
    const clean: Record<string, unknown> = {
      ...(merged as unknown as Record<string, unknown>),
      creator_quality_score: 0.8,
    };
    delete clean.creator_pk; // Stored inside niche_tags (`ig_pk:<digits>`)
    delete clean.is_tracked;
    return clean;
  });

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { error } = await supabase
      .from('global_creators')
      .upsert(payload, { onConflict: 'handle' });
    if (!error) return;
    const { stripped, removedAny } = stripUnknownColumns(
      payload,
      String(error.message || ''),
      OPTIONAL_V2_CREATOR_COLUMNS
    );
    if (!removedAny) {
      console.warn('[RadarScoutWorker] global_creators upsert warning:', error.message);
      return;
    }
    payload = stripped;
  }
}

async function markCreatorsPulledInDb(
  supabase: SupabaseClient | null,
  handles: Iterable<string>,
  nowIso: string
): Promise<void> {
  if (!supabase) return;
  const cleanHandles = Array.from(
    new Set(
      Array.from(handles)
        .map((h) => normalizeInstagramHandle(h))
        .filter(Boolean)
    )
  ).slice(0, 20);
  if (cleanHandles.length === 0) return;

  try {
    const query = supabase.from('global_creators');
    if (typeof (query as unknown as { update?: unknown }).update === 'function') {
      const upd = (
        query as unknown as {
          update: (vals: Record<string, unknown>) => {
            in: (col: string, vals: string[]) => Promise<{ error: { message?: string } | null }>;
          };
        }
      ).update({
        last_reels_pulled_at: nowIso,
        last_synced_at: nowIso,
        updated_at: nowIso,
      });
      if (upd && typeof upd.in === 'function') {
        const { error } = await upd.in('handle', cleanHandles);
        if (error && String(error.message || '').toLowerCase().includes('last_reels_pulled_at')) {
          await (
            supabase.from('global_creators') as unknown as {
              update: (vals: Record<string, unknown>) => {
                in: (col: string, vals: string[]) => Promise<unknown>;
              };
            }
          )
            .update({ last_synced_at: nowIso, updated_at: nowIso })
            .in('handle', cleanHandles);
        }
      }
    }
  } catch {
    // Non-fatal cooldown persistence
  }
}

export async function bulkUpsertScoutedReels(
  supabase: SupabaseClient | null,
  reels: RadarScoutReelRow[]
): Promise<void> {
  if (!supabase || reels.length === 0) return;

  const byCode = new Map<string, RadarScoutReelRow>();
  for (const r of reels) {
    const code = String(r.shortcode || '').trim();
    if (code && !byCode.has(code)) byCode.set(code, r);
  }

  const codes = Array.from(byCode.keys());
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
  const existingMap = new Map<string, GlobalReelRow>(
    (existingRaw as GlobalReelRow[]).map((row) => [row.shortcode, row])
  );

  let payload: Array<Record<string, unknown>> = Array.from(byCode.values()).map((r) => {
    const nowIso = r.updated_at || new Date().toISOString();
    const merged = mergeReelRow(
      existingMap.get(r.shortcode.trim()),
      {
        shortcode: r.shortcode,
        permalink: r.permalink,
        creator_handle: r.creator_handle,
        title: r.title,
        caption: r.caption,
        thumb_r2_url: r.thumb_r2_url,
        video_r2_url: r.video_r2_url,
        video_cached: Boolean(r.video_cached),
        media_unavailable: false,
        views: r.views,
        likes: r.likes,
        comments: r.comments,
        outlier_score: r.outlier_score,
        outlier_basis: r.outlier_basis || 'niche',
        source_type: r.source_type || 'niche_trend',
        engagement_rate: r.engagement_rate,
        posted_at: r.posted_at,
        last_stats_refresh_at: r.last_stats_refresh_at,
        niche_tags: r.niche_tags || r.niche_clusters || [],
        niche_clusters: r.niche_clusters || r.niche_tags || [],
        trend_keywords: r.trend_keywords || [],
        search_tags: r.search_tags || [],
        video_format: r.video_format || 'unclassified',
        video_format_secondary: r.video_format_secondary || null,
        format_source: r.format_source || 'heuristic',
        format_confidence: typeof r.format_confidence === 'number' ? r.format_confidence : 0.2,
        ...(r.verified_niche !== undefined ? { verified_niche: r.verified_niche } : {}),
        ...(typeof r.niche_confidence === 'number' ? { niche_confidence: r.niche_confidence } : {}),
        is_shock_or_graphic: Boolean(r.is_shock_or_graphic),
        ...(typeof r.duration_sec === 'number' ? { duration_sec: r.duration_sec } : {}),
        ...(r.audio_id ? { audio_id: r.audio_id } : {}),
        ...(r.audio_title ? { audio_title: r.audio_title } : {}),
        ...(r.audio_artist ? { audio_artist: r.audio_artist } : {}),
        ...(typeof r.audio_is_original === 'boolean'
          ? { audio_is_original: r.audio_is_original }
          : {}),
        language: r.language || 'en',
        scout_channel: r.scout_channel || 'open_discovery',
        is_low_craft: Boolean(r.is_low_craft),
        updated_at: nowIso,
      },
      { nowIso }
    );
    return sanitizeGlobalReelRowForDb(merged as unknown as Record<string, unknown>);
  });

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { error } = await supabase
      .from('global_reels')
      .upsert(payload, { onConflict: 'shortcode' });
    if (!error) return;

    const errMsg = String(error.message || '');
    const lower = errMsg.toLowerCase();
    if (lower.includes('null value in column') && lower.includes('views')) {
      payload = payload.map((row) => (row.views === null ? { ...row, views: 0 } : row));
      continue;
    }
    const { stripped, removedAny } = stripUnknownColumns(
      payload,
      errMsg,
      OPTIONAL_V2_REEL_COLUMNS
    );
    if (!removedAny) {
      console.warn('[RadarScoutWorker] global_reels upsert warning:', errMsg);
      return;
    }
    payload = stripped;
  }
}

/**
 * Path 4 Snowballing: fetches similar creators via Herascrape (`getSimilarCreators`) for
 * a verified niche creator and persists public, on-niche, target-language accounts + numeric
 * `pk` (`ig_pk:<digits>`) into `global_creators` so future scouting cycles pull them for free.
 */
export async function persistSimilarCreatorsFromHerascrape(params: {
  seedHandleOrPk: string;
  targetClusters: string[];
  targetLanguageLabel?: string;
  targetLanguageCode?: string;
  archetypes?: string[];
  supabase?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  getSimilarCreatorsImpl?: (
    userIdOrUsername: string,
    opts?: IgProviderCallOptions
  ) => Promise<NormalizedIgPage<NormalizedIgSearchUser>>;
  nowIso?: string;
}): Promise<{ discoveredCount: number; persistedHandles: string[] }> {
  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient(params.env);
  if (!supabase) return { discoveredCount: 0, persistedHandles: [] };
  if (!params.getSimilarCreatorsImpl && !heraScrapeAdapter.isConfigured(params.env)) {
    return { discoveredCount: 0, persistedHandles: [] };
  }

  const seed = String(params.seedHandleOrPk || '').trim();
  if (!seed) return { discoveredCount: 0, persistedHandles: [] };

  const callOpts: IgProviderCallOptions = {
    env: params.env,
    fetchImpl: params.fetchImpl,
    signal: params.signal,
    ...createSupabaseCreatorPkHooks(supabase),
  };

  let page: NormalizedIgPage<NormalizedIgSearchUser>;
  try {
    page = params.getSimilarCreatorsImpl
      ? await params.getSimilarCreatorsImpl(seed, callOpts)
      : await igGetSimilarCreators(seed, callOpts);
  } catch {
    return { discoveredCount: 0, persistedHandles: [] };
  }

  const targetLanguageLabel = params.targetLanguageLabel || 'English';
  const targetLanguageCode = params.targetLanguageCode || 'en';
  const nowIso = params.nowIso || new Date().toISOString();
  const toPersist: Array<{
    handle: string;
    creatorPk?: string | null;
    fullName?: string | null;
    followersCount?: number;
    nicheClusters: string[];
    archetypes: string[];
    language: string;
    pulledReelsNow?: boolean;
  }> = [];

  for (const user of page.items || []) {
    if (user.isPrivate) continue;
    const handle = normalizeInstagramHandle(user.username);
    if (!handle) continue;
    const fullName = user.fullName?.trim() || null;
    const quality = evaluateReelLanguageAndQuality(
      {
        caption: fullName || handle,
        creatorHandle: handle,
        creatorName: fullName,
      },
      targetLanguageLabel,
      { requireNarrativeSubstance: false }
    );
    if (!quality.allowed) continue;
    if (
      params.targetClusters.length > 0 &&
      isDomainMismatchForClusters(
        {
          title: fullName,
          caption: fullName,
          creator_handle: handle,
        },
        params.targetClusters
      )
    ) {
      continue;
    }

    const cleanPk = isNumericPkString(user.userId) ? user.userId : null;
    if (cleanPk) {
      seedHeraScrapeUserIdCache(handle, cleanPk);
    }
    toPersist.push({
      handle,
      creatorPk: cleanPk,
      fullName,
      followersCount: user.followersCount || 0,
      nicheClusters: params.targetClusters,
      archetypes: params.archetypes || [],
      language: targetLanguageCode,
      pulledReelsNow: false,
    });
    if (toPersist.length >= 12) break;
  }

  if (toPersist.length > 0) {
    await upsertScoutedCreators(supabase, toPersist, nowIso);
  }

  return {
    discoveredCount: page.items?.length ?? 0,
    persistedHandles: toPersist.map((c) => c.handle),
  };
}

/**
 * Creator-Graph Snowballing selector:
 * 1. First queries `global_reels` for proven high-craft, high-outlier creators in the target niche
 *    (`is_low_craft = false`, `is_shock_or_graphic = false`, matching `niche_clusters`), skipping handles
 *    already crawled within `CREATOR_SNOWBALL_CRAWL_TTL_MS` (24h).
 * 2. Falls back / tops up with the stalest matching rows from `global_creators` (`ORDER BY last_reels_pulled_at ASC NULLS FIRST`).
 */
export const CREATOR_SNOWBALL_LIKED_COOLDOWN_MS = 12 * 60 * 60_000; // 12h cooldown for liked-handle snowballing

function wasLikedCreatorRecentlyCrawled(handle: string, nowMs = Date.now()): boolean {
  const norm = normalizeInstagramHandle(handle);
  if (!norm) return true;
  const lastAt = touchBoundedMapEntry(crawledCreatorAtMap, norm);
  return typeof lastAt === 'number' && nowMs - lastAt < CREATOR_SNOWBALL_LIKED_COOLDOWN_MS;
}

export async function selectSnowballCreators(
  supabase: SupabaseClient | null,
  clusters: string[],
  languageCode: string,
  limit = 3,
  nowMs = Date.now(),
  options?: {
    tasteProfile?: RadarTasteProfile | null;
    creatorPersona?: CreatorOnCameraPersona | string | null;
    tunedEnabled?: boolean;
    trackedHandles?: string[];
  }
): Promise<Array<{ handle: string; median_views: number }>> {
  if (clusters.length === 0 || limit <= 0) return [];

  const picked: Array<{ handle: string; median_views: number }> = [];
  const seenHandles = new Set<string>();
  const tunedEnabled =
    typeof options?.tunedEnabled === 'boolean'
      ? options.tunedEnabled
      : options?.tasteProfile?.memoryEnabled !== false;
  const normalizedPersona = normalizeCreatorOnCameraPersona(options?.creatorPersona);
  const suppressedCreators = new Set(
    (
      options?.tasteProfile?.suppressed?.creator ||
      options?.tasteProfile?.tasteVector?.suppressed?.creator ||
      []
    )
      .map((h) => normalizeInstagramHandle(h))
      .filter(Boolean)
  );
  const normalizedTrackedHandles = Array.from(
    new Set(
      (options?.trackedHandles || [])
        .map((h) => normalizeInstagramHandle(h))
        .filter((h) => h && !suppressedCreators.has(h))
    )
  );

  const addIfEligible = (
    rawHandle: string | undefined,
    medianViews?: number,
    useLikedCooldown = false
  ): boolean => {
    const handle = normalizeInstagramHandle(rawHandle || '');
    if (!handle || seenHandles.has(handle) || suppressedCreators.has(handle)) return false;
    const recentlyCrawled = useLikedCooldown
      ? wasLikedCreatorRecentlyCrawled(handle, nowMs)
      : wasCreatorRecentlyCrawled(handle, nowMs);
    if (recentlyCrawled) return false;
    if (isDomainMismatchForClusters({ creator_handle: handle }, clusters)) return false;
    seenHandles.add(handle);
    picked.push({
      handle,
      median_views: Number.isFinite(Number(medianViews)) ? Math.max(0, Number(medianViews)) : 0,
    });
    return true;
  };

  // Phase 0 (65% Feed Memory track): Prioritize user-pinned creators then liked creator handles (strictly excluding suppressed creators & checking DB 12h cooldown)
  if (tunedEnabled && options?.tasteProfile) {
    const pinnedHandles =
      options.tasteProfile.pinned?.creator ||
      options.tasteProfile.tasteVector?.pinned?.creator ||
      [];
    const likedHandles = Object.entries(options.tasteProfile.tasteVector?.creators || {})
      .filter(([, weight]) => typeof weight === 'number' && weight > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([handle]) => handle);
    const prioritizedHandles = Array.from(
      new Set(
        [...pinnedHandles, ...likedHandles]
          .map((h) => normalizeInstagramHandle(h))
          .filter((h) => h && !suppressedCreators.has(h))
      )
    );
    const likedDbPulledAt = new Map<string, number>();
    if (supabase && prioritizedHandles.length > 0) {
      try {
        const gcBase = supabase
          .from('global_creators')
          .select('handle, last_reels_pulled_at, last_synced_at');
        if (typeof (gcBase as unknown as { in?: unknown }).in === 'function') {
          const { data: gcRows, error: gcErr } = await (
            gcBase as unknown as {
              in: (col: string, vals: string[]) => Promise<{
                data: Array<{
                  handle?: string;
                  last_reels_pulled_at?: string | null;
                  last_synced_at?: string | null;
                }> | null;
                error: unknown;
              }>;
            }
          ).in('handle', prioritizedHandles);
          if (!gcErr && Array.isArray(gcRows)) {
            for (const gc of gcRows) {
              const h = normalizeInstagramHandle(gc.handle || '');
              if (!h) continue;
              const ts = Date.parse(gc.last_reels_pulled_at || gc.last_synced_at || '');
              if (Number.isFinite(ts)) likedDbPulledAt.set(h, ts);
            }
          }
        }
      } catch {
        // Non-fatal: continue with RAM cooldown map
      }
    }
    const likedCap = Math.min(2, Math.max(1, Math.floor(limit * 0.5)));
    for (const handle of prioritizedHandles) {
      if (picked.length >= likedCap) break;
      const dbLast = likedDbPulledAt.get(handle);
      if (typeof dbLast === 'number' && nowMs - dbLast < CREATOR_SNOWBALL_LIKED_COOLDOWN_MS) {
        continue;
      }
      addIfEligible(handle, 0, true);
    }
  }

  // Phase 1a (Tracked Creators): Prioritize stale (>12h or never-pulled) user_tracked_channels handles
  if (normalizedTrackedHandles.length > 0 && picked.length < limit) {
    const trackedPullMeta = new Map<string, { lastPulledMs: number; medianViews: number }>();
    if (supabase) {
      try {
        const gcBase = supabase
          .from('global_creators')
          .select('handle, median_views, last_reels_pulled_at, last_synced_at');
        if (typeof (gcBase as unknown as { in?: unknown }).in === 'function') {
          const { data: gcRows, error: gcErr } = await (
            gcBase as unknown as {
              in: (col: string, vals: string[]) => Promise<{
                data: Array<{
                  handle?: string;
                  median_views?: number;
                  last_reels_pulled_at?: string | null;
                  last_synced_at?: string | null;
                }> | null;
                error: unknown;
              }>;
            }
          ).in('handle', normalizedTrackedHandles);
          if (!gcErr && Array.isArray(gcRows)) {
            for (const gc of gcRows) {
              const h = normalizeInstagramHandle(gc.handle || '');
              if (!h) continue;
              const pulledTs = gc.last_reels_pulled_at ? Date.parse(gc.last_reels_pulled_at) : NaN;
              const syncedTs = gc.last_synced_at ? Date.parse(gc.last_synced_at) : NaN;
              const latestTs =
                Number.isFinite(pulledTs) && Number.isFinite(syncedTs)
                  ? Math.max(pulledTs, syncedTs)
                  : Number.isFinite(pulledTs)
                    ? pulledTs
                    : Number.isFinite(syncedTs)
                      ? syncedTs
                      : 0;
              trackedPullMeta.set(h, {
                lastPulledMs: latestTs,
                medianViews: Number.isFinite(Number(gc.median_views))
                  ? Math.max(0, Number(gc.median_views))
                  : 0,
              });
            }
          }
        }
      } catch {
        // Non-fatal: continue with RAM cooldown map
      }
    }

    const staleTracked = normalizedTrackedHandles
      .filter((h) => {
        if (wasLikedCreatorRecentlyCrawled(h, nowMs)) return false;
        const lastPulledMs = trackedPullMeta.get(h)?.lastPulledMs ?? 0;
        return !(lastPulledMs > 0 && nowMs - lastPulledMs < CREATOR_SNOWBALL_LIKED_COOLDOWN_MS);
      })
      .sort((a, b) => {
        const aTs = trackedPullMeta.get(a)?.lastPulledMs ?? 0;
        const bTs = trackedPullMeta.get(b)?.lastPulledMs ?? 0;
        return aTs - bTs; // never-pulled (0) first, then stalest
      });
    const trackedCap = Math.min(limit, Math.max(1, Math.ceil(limit * 0.5)));
    for (const handle of staleTracked) {
      if (picked.length >= trackedCap) break;
      addIfEligible(handle, trackedPullMeta.get(handle)?.medianViews ?? 0, true);
    }
  }

  if (!supabase || picked.length >= limit) {
    return picked.slice(0, limit);
  }

  // Phase 1: Snowball from proven high-outlier / high-view creators already verified in global_reels
  // When tuned + persona is active, boost creators tagged with matching presenter:<persona> while preserving broad outlier slots.
  try {
    let q = supabase
      .from('global_reels')
      .select('creator_handle, views, outlier_score, search_tags')
      .overlaps('niche_clusters', clusters);
    if (typeof (q as unknown as { not?: unknown }).not === 'function') {
      q = (q as unknown as { not: (col: string, op: string, val: unknown) => typeof q }).not(
        'is_low_craft',
        'is',
        true
      );
      q = (q as unknown as { not: (col: string, op: string, val: unknown) => typeof q }).not(
        'is_shock_or_graphic',
        'is',
        true
      );
    }
    if (typeof (q as unknown as { eq?: unknown }).eq === 'function' && languageCode && languageCode !== 'auto') {
      q = (q as unknown as { eq: (col: string, val: unknown) => typeof q }).eq(
        'language',
        languageCode
      );
    }
    const { data, error } = await q
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .limit(Math.max(12, limit * 8));
    if (!error && Array.isArray(data) && data.length > 0) {
      const scoreByHandle = new Map<string, { score: number; views: number; personaMatch: boolean }>();
      const wantedTag =
        tunedEnabled && normalizedPersona !== 'any' ? `presenter:${normalizedPersona}` : '';
      for (const r of data as Array<{
        creator_handle?: string;
        views?: number;
        outlier_score?: number;
        search_tags?: string[] | null;
      }>) {
        const handle = normalizeInstagramHandle(r.creator_handle || '');
        if (!handle || wasCreatorRecentlyCrawled(handle, nowMs)) continue;
        const views = Number(r.views || 0);
        const outlier = Number(r.outlier_score || 1);
        const tags = Array.isArray(r.search_tags) ? r.search_tags : [];
        const personaMatch = Boolean(
          wantedTag && tags.some((t) => String(t || '').trim().toLowerCase() === wantedTag)
        );
        const prev = scoreByHandle.get(handle);
        const candidateScore =
          Math.max(1, outlier) * 10 + Math.log10(Math.max(1, views)) + (personaMatch ? 14 : 0);
        if (!prev || candidateScore > prev.score) {
          scoreByHandle.set(handle, { score: candidateScore, views, personaMatch });
        }
      }
      // Enforce 12h DB `last_reels_pulled_at` cooldown across restarts & prefer un-crawled/stale handles
      const candidateHandles = Array.from(scoreByHandle.keys());
      const pulledAtByHandle = new Map<string, number>();
      if (candidateHandles.length > 0) {
        try {
          const gcBase = supabase
            .from('global_creators')
            .select('handle, last_reels_pulled_at, last_synced_at');
          if (typeof (gcBase as unknown as { in?: unknown }).in === 'function') {
            const { data: gcRows, error: gcErr } = await (
              gcBase as unknown as {
                in: (col: string, vals: string[]) => Promise<{
                  data: Array<{
                    handle?: string;
                    last_reels_pulled_at?: string | null;
                    last_synced_at?: string | null;
                  }> | null;
                  error: unknown;
                }>;
              }
            ).in('handle', candidateHandles);
            if (!gcErr && Array.isArray(gcRows)) {
              for (const gc of gcRows) {
                const h = normalizeInstagramHandle(gc.handle || '');
                if (!h) continue;
                const ts = Date.parse(gc.last_reels_pulled_at || gc.last_synced_at || '');
                if (Number.isFinite(ts)) {
                  pulledAtByHandle.set(h, ts);
                }
              }
            }
          }
        } catch {
          // Non-fatal: continue with RAM cooldown map only
        }
      }

      const rankedHandles = Array.from(scoreByHandle.entries())
        .filter(([handle]) => {
          const lastPulledMs = pulledAtByHandle.get(handle);
          return !(
            typeof lastPulledMs === 'number' &&
            nowMs - lastPulledMs < CREATOR_REFRESH_COOLDOWN_MS
          );
        })
        .sort((a, b) => {
          const aPulled = pulledAtByHandle.get(a[0]) ?? 0;
          const bPulled = pulledAtByHandle.get(b[0]) ?? 0;
          // Prefer un-crawled (0) handles first, then stalest handles, then highest outlier score
          if (aPulled === 0 && bPulled !== 0) return -1;
          if (bPulled === 0 && aPulled !== 0) return 1;
          if (aPulled !== bPulled && Math.abs(aPulled - bPulled) > 60 * 60_000) {
            return aPulled - bPulled;
          }
          return b[1].score - a[1].score;
        })
        .map(([handle, meta]) => ({ handle, medianViews: Math.round(meta.views * 0.45) }));
      for (const item of rankedHandles) {
        if (picked.length >= limit) break;
        addIfEligible(item.handle, item.medianViews);
      }
    }
  } catch {
    // Non-fatal: fall through to global_creators
  }

  if (picked.length >= limit) {
    return picked.slice(0, limit);
  }

  // Phase 2: Stalest DNA-matched creators from global_creators (strictly respecting 12h creator refresh cooldown)
  try {
    const { data, error } = await supabase
      .from('global_creators')
      .select('handle, median_views, last_reels_pulled_at')
      .overlaps('niche_clusters', clusters)
      .eq('language', languageCode)
      .order('last_reels_pulled_at', { ascending: true, nullsFirst: true })
      .limit(Math.max(limit * 3, 6));
    if (!error && Array.isArray(data) && data.length > 0) {
      for (const r of data as Array<{
        handle?: string;
        median_views?: number;
        last_reels_pulled_at?: string | null;
      }>) {
        if (picked.length >= limit) break;
        const pulledMs = r.last_reels_pulled_at ? Date.parse(r.last_reels_pulled_at) : NaN;
        if (Number.isFinite(pulledMs) && nowMs - pulledMs < CREATOR_REFRESH_COOLDOWN_MS) {
          continue;
        }
        addIfEligible(r.handle, r.median_views);
      }
    }
  } catch {
    // Fall through to legacy niche_tags fallback
  }

  if (picked.length >= limit) {
    return picked.slice(0, limit);
  }

  try {
    const { data, error } = await supabase
      .from('global_creators')
      .select('handle, median_views, last_synced_at')
      .overlaps('niche_tags', clusters)
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .limit(Math.max(limit * 3, 6));
    if (!error && Array.isArray(data)) {
      for (const r of data as Array<{
        handle?: string;
        median_views?: number;
        last_synced_at?: string | null;
      }>) {
        if (picked.length >= limit) break;
        const syncedMs = r.last_synced_at ? Date.parse(r.last_synced_at) : NaN;
        if (Number.isFinite(syncedMs) && nowMs - syncedMs < CREATOR_REFRESH_COOLDOWN_MS) {
          continue;
        }
        addIfEligible(r.handle, r.median_views);
      }
    }
  } catch {
    // ignore
  }
  return picked.slice(0, limit);
}

function extractHandlesFromProfileSearch(
  payload: unknown,
  targetClusters?: string[],
  targetLanguageLabel = 'English'
): Array<{
  handle: string;
  userId: string | null;
  fullName: string | null;
  bio: string;
  followersCount: number;
}> {
  if (!payload || typeof payload !== 'object') return [];
  const rec = payload as Record<string, unknown>;
  const rawList = (
    Array.isArray(rec.users)
      ? rec.users
      : Array.isArray(rec.profiles)
        ? rec.profiles
        : Array.isArray(rec.data)
          ? rec.data
          : []
  ) as Array<Record<string, unknown>>;

  const out: Array<{
    handle: string;
    userId: string | null;
    fullName: string | null;
    bio: string;
    followersCount: number;
  }> = [];
  for (const item of rawList) {
    const u = (item?.user && typeof item.user === 'object' ? item.user : item) as Record<
      string,
      unknown
    >;
    const handle = normalizeInstagramHandle(
      String(u.username || u.handle || '')
    );
    if (!handle) continue;
    const rawUserId = toCleanIdString(u.pk ?? u.id ?? u.user_id);
    const userId = isNumericPkString(rawUserId) ? rawUserId : null;
    const fullName = typeof u.full_name === 'string' ? u.full_name.trim() : null;
    const bio = typeof u.biography === 'string' ? u.biography.trim() : '';
    const quality = evaluateReelLanguageAndQuality(
      {
        caption: `${fullName || ''} ${bio}`.trim(),
        creatorHandle: handle,
        creatorName: fullName,
        creatorBio: bio,
      },
      targetLanguageLabel,
      { requireNarrativeSubstance: false }
    );
    if (!quality.allowed) continue;
    if (
      targetClusters &&
      targetClusters.length > 0 &&
      isDomainMismatchForClusters(
        {
          title: fullName,
          caption: bio,
          creator_handle: handle,
        },
        targetClusters
      )
    ) {
      continue;
    }

    const followers = Number(u.follower_count ?? u.followers_count ?? 0);
    if (userId) {
      seedHeraScrapeUserIdCache(handle, userId);
    }
    out.push({
      handle,
      userId,
      fullName,
      bio,
      followersCount: Number.isFinite(followers) ? followers : 0,
    });
    if (out.length >= 10) break;
  }
  return out;
}

async function runTasksWithBoundedConcurrency(
  taskFns: Array<() => Promise<void>>,
  concurrency = SCOUT_BOUNDED_CONCURRENCY
): Promise<void> {
  if (taskFns.length === 0) return;
  const maxWorkers = Math.max(1, Math.min(concurrency, taskFns.length));
  let cursor = 0;
  const workers = Array.from({ length: maxWorkers }, async () => {
    while (cursor < taskFns.length) {
      const idx = cursor;
      cursor += 1;
      try {
        await taskFns[idx]();
      } catch {
        // Task-level errors are already handled by handleCallError
      }
    }
  });
  await Promise.allSettled(workers);
}

/**
 * Executes a single hybrid scout cycle splitting ScrapeCreators calls across:
 * - Track A (`creator_match`, ~40–45% supply): rotates stalest DNA-matched creators or discovers new ones
 * - Track B (`open_discovery`, ~55–60% supply): randomized multi-angle DNA keyword + natural caption searches
 * - Track C (`adjacent_craft`): runs when `scope === 'adjacent_craft'`
 *
 * Strictly enforces ScrapeCreators safety (`page` 1..11, never combining `date_posted` with `start_date`/`end_date`,
 * `cache_max_age` on routine background scouts, omitted on explicit `freshPull`, clean abort on key exhaustion).
 */
export async function executeHybridRadarScout(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
  freshPull?: boolean;
  manualTrigger?: boolean;
  explicitPull?: boolean;
  autoReplenish?: boolean;
  lowPool?: boolean;
  mode: 'cold_wave' | 'background_refill';
  requestedPage?: number;
  maxApiCalls?: number;
  source?: string;
  tasteProfile?: RadarTasteProfile | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  tunedEnabled?: boolean;
  trackedHandles?: string[];
  deps?: RadarScoutDependencies;
}): Promise<RadarScoutResult> {
  const guardKey = buildNicheLanguageGuardKey(params.plan);
  const isExplicitBypass = Boolean(params.explicitPull || params.manualTrigger || params.freshPull);
  const isScrollAutoReplenish = Boolean(params.autoReplenish) && !isExplicitBypass;
  const telemetrySource =
    params.source ||
    (isExplicitBypass
      ? 'explicit_pull'
      : isScrollAutoReplenish
        ? 'auto_replenish'
        : params.mode === 'cold_wave'
          ? 'cold_start'
          : 'background_refill');
  const nowStartMs = Date.now();

  // Single-flight lock keyed by `${nicheKey}:${language}` with hard 90s TTL
  const existingFlight = inFlightNicheScouts.get(guardKey);
  if (existingFlight && nowStartMs - existingFlight.createdAt < SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS) {
    logScrapeCreatorsBudgetTelemetry({
      source: `${telemetrySource}:joined_inflight`,
      guardKey,
      callsUsed: 0,
      newReelsInserted: 0,
      dedupedSkipped: 1,
      cooldownBlocked: false,
    });
    return existingFlight.promise;
  }
  if (existingFlight) {
    inFlightNicheScouts.delete(guardKey);
  }

  // 15-minute niche cooldown blocks automatic background refills & repeated auto cold starts;
  // explicit "Pull Fresh Videos" bypasses cooldown, and active paid scroll replenishment
  // (`autoReplenish: true`) uses a bounded 2-minute anti-burst spacing plus daily auto-scout budget caps.
  const budgetStatus = isExplicitBypass
    ? null
    : getDailyAutoScoutBudgetStatus(params.plan, nowStartMs, params.deps?.env);
  const blockedByCooldown = isExplicitBypass
    ? false
    : Boolean(budgetStatus?.exhausted) ||
      (isScrollAutoReplenish
        ? isNicheAutoReplenishOnCooldown(params.plan, nowStartMs)
        : isNicheAutoScoutOnCooldown(params.plan, nowStartMs));
  if (blockedByCooldown) {
    logScrapeCreatorsBudgetTelemetry({
      source: budgetStatus?.exhausted ? `${telemetrySource}:daily_budget_cap` : telemetrySource,
      guardKey,
      callsUsed: 0,
      newReelsInserted: 0,
      dedupedSkipped: 0,
      cooldownBlocked: true,
    });
    return {
      savedReels: [],
      creatorMatchSavedCount: 0,
      openDiscoverySavedCount: 0,
      adjacentCraftSavedCount: 0,
      filteredOffLanguageCount: 0,
      filteredMemeSpamCount: 0,
      apiCallsMade: 0,
      queriesUsed: [],
      keysExhausted: false,
      rateLimited: false,
      dedupedSkipped: 0,
      cooldownBlocked: true,
    };
  }

  if (isScrollAutoReplenish) {
    recordNicheAutoReplenishTimestamp(params.plan, nowStartMs);
  } else if (!isExplicitBypass) {
    recordNicheAutoScoutTimestamp(params.plan, nowStartMs);
  }

  let runPromise!: Promise<RadarScoutResult>;
  runPromise = executeHybridRadarScoutInner({
    ...params,
    guardKey,
    telemetrySource,
    maxApiCalls:
      typeof params.maxApiCalls === 'number' && params.maxApiCalls > 0
        ? Math.floor(params.maxApiCalls)
        : params.mode === 'cold_wave'
          ? DEFAULT_MAX_SCOUT_API_CALLS_COLD
          : DEFAULT_MAX_SCOUT_API_CALLS_BG,
  }).finally(() => {
    const current = inFlightNicheScouts.get(guardKey);
    if (!current || current.promise === runPromise) {
      inFlightNicheScouts.delete(guardKey);
    }
  });

  setBoundedMapEntry(
    inFlightNicheScouts,
    guardKey,
    { promise: runPromise, createdAt: nowStartMs },
    SCOUT_MAP_MAX_ENTRIES
  );

  return runPromise;
}

async function executeHybridRadarScoutInner(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
  freshPull?: boolean;
  manualTrigger?: boolean;
  explicitPull?: boolean;
  autoReplenish?: boolean;
  lowPool?: boolean;
  mode: 'cold_wave' | 'background_refill';
  requestedPage?: number;
  maxApiCalls: number;
  guardKey: string;
  telemetrySource: string;
  tasteProfile?: RadarTasteProfile | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  tunedEnabled?: boolean;
  trackedHandles?: string[];
  deps?: RadarScoutDependencies;
}): Promise<RadarScoutResult> {
  const {
    plan,
    scope,
    freshPull = false,
    manualTrigger = false,
    autoReplenish = false,
    lowPool = false,
    mode,
    deps,
    tasteProfile,
    maxApiCalls,
    guardKey,
    telemetrySource,
  } = params;
  const effectivePersona = normalizeCreatorOnCameraPersona(
    params.creatorPersona ?? plan.creatorPersona
  );
  const tunedEnabled =
    typeof params.tunedEnabled === 'boolean'
      ? params.tunedEnabled
      : tasteProfile?.memoryEnabled !== false;
  const formatFilter = normalizeVideoRadarFormat(params.formatFilter);
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(deps?.env);
  const nowIso = new Date().toISOString();
  const timeoutMs = manualTrigger
    ? COLD_WAVE_MANUAL_TIMEOUT_MS
    : mode === 'cold_wave'
      ? COLD_WAVE_TIMEOUT_MS
      : BACKGROUND_CALL_TIMEOUT_MS;
  const perCallTimeoutMs = Math.min(timeoutMs, SCOUT_PER_CALL_TIMEOUT_MS);
  const isExplicitBypass = Boolean(params.explicitPull || manualTrigger || freshPull);
  const bypassCache = isExplicitBypass;

  const targetClusters = deriveFallbackClustersFromPlan(plan, scope);

  const controller = new AbortController();
  const globalDeadline = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, timeoutMs);

  let apiCallsMade = 0;
  let cacheHitsFree = 0;
  let creditsCharged = 0;
  let dedupedSkipped = 0;
  let filteredOffLanguageCount = 0;
  let filteredMemeSpamCount = 0;
  let keysExhausted = false;
  let rateLimited = false;
  let lastError: string | undefined;
  const queriesUsed: string[] = [];
  const executedQueryKeysInWave = new Set<string>();
  const executedHandlesInWave = new Set<string>();

  const onResponseMeta = (meta: { cached: boolean; creditsCharged: number }) => {
    if (meta.cached || meta.creditsCharged === 0) {
      cacheHitsFree += 1;
    }
    creditsCharged += meta.creditsCharged;
  };

  const claimApiCallBudget = (): boolean => {
    if (apiCallsMade >= maxApiCalls) {
      dedupedSkipped += 1;
      return false;
    }
    if (!isExplicitBypass) {
      const budget = getDailyAutoScoutBudgetStatus(plan, Date.now(), deps?.env);
      if (budget.exhausted) {
        dedupedSkipped += 1;
        return false;
      }
      recordDailyAutoScoutCall(guardKey, Date.now());
    }
    apiCallsMade += 1;
    return true;
  };

  const creatorMatchRows: RadarScoutReelRow[] = [];
  const openDiscoveryRows: RadarScoutReelRow[] = [];
  const adjacentCraftRows: RadarScoutReelRow[] = [];
  const seenCodesInRun = new Set<string>();

  const candidateCreatorMeta = new Map<
    string,
    {
      handle: string;
      creatorPk?: string | null;
      fullName?: string | null;
      followersCount?: number;
      medianViews?: number;
      pulledReelsNow?: boolean;
    }
  >();

  const recordParsedReels = (
    parsedList: ParsedScrapeCreatorsReel[],
    channel: RadarScoutChannel,
    queryTag?: string,
    creatorMedianViews?: number
  ): RadarScoutReelRow[] => {
    const targetArr =
      channel === 'creator_match'
        ? creatorMatchRows
        : channel === 'adjacent_craft'
          ? adjacentCraftRows
          : openDiscoveryRows;
    const acceptedForCall: RadarScoutReelRow[] = [];

    for (const parsed of parsedList) {
      const code = String(parsed.shortcode || '').trim();
      if (!code) continue;
      if (parsed.creatorUserId && isNumericPkString(parsed.creatorUserId)) {
        const cleanH = normalizeInstagramHandle(parsed.creatorHandle);
        if (cleanH) {
          seedHeraScrapeUserIdCache(cleanH, parsed.creatorUserId);
          const prevMeta = candidateCreatorMeta.get(cleanH);
          candidateCreatorMeta.set(cleanH, {
            handle: cleanH,
            fullName: prevMeta?.fullName ?? parsed.creatorFullName ?? null,
            followersCount: prevMeta?.followersCount,
            medianViews: prevMeta?.medianViews,
            pulledReelsNow: prevMeta?.pulledReelsNow,
            creatorPk: parsed.creatorUserId,
          });
        }
      }
      if (seenCodesInRun.has(code)) {
        dedupedSkipped += 1;
        continue;
      }
      const evaluated = filterAndNormalizeScoutedReel({
        parsed,
        plan,
        clusters: targetClusters,
        scoutChannel: channel,
        formatFilter,
        queryTag,
        creatorMedianViews,
        // Defer topical niche gate to the single-call batch Vertex AI classifier below
        // so off-niche reels get saved under their REAL verified_niche instead of being lost or mis-stamped
        deferNicheClassification: true,
        nowIso,
      });
      if (!evaluated.accepted) {
        if (evaluated.category === 'off_language') filteredOffLanguageCount += 1;
        else if (evaluated.category === 'meme_spam') filteredMemeSpamCount += 1;
        continue;
      }
      seenCodesInRun.add(code);
      targetArr.push(evaluated.row);
      acceptedForCall.push(evaluated.row);
    }
    return acceptedForCall;
  };

  const buildSearchPath = (rawQuery: string, regionIdx: number): { path: string; cleanQuery: string } => {
    const unambiguous = enforceUnambiguousCraftSearchQuery(rawQuery, targetClusters, regionIdx);
    const safeQuery = buildSafeRadarSearchQuery(unambiguous, formatFilter);
    const pageKey = `${scope}:${plan.targetLanguageCode}:${safeQuery.toLowerCase()}`;
    const page = nextQueryPage(pageKey, params.requestedPage, true);
    const region = pickMarketRegion(plan.marketRegions, regionIdx + page);
    const qs = new URLSearchParams();
    qs.set('query', safeQuery);
    qs.set('page', String(page));
    qs.set('region', region);
    qs.set('trim', 'true');
    // Routine automatic scouts ALWAYS use cache_max_age=48h; only explicit user pulls omit it.
    // NEVER combine date_posted with start_date/end_date.
    if (!bypassCache) {
      qs.set('cache_max_age', ROUTINE_SCOUT_CACHE_MAX_AGE);
    }
    return {
      path: `/v2/instagram/reels/search?${qs.toString()}`,
      cleanQuery: safeQuery,
    };
  };

  const handleCallError = (err: unknown) => {
    if (
      err instanceof AllScrapeCreatorsKeysExhaustedError ||
      err instanceof AllIgProvidersExhaustedError ||
      (err instanceof IgProviderError && err.code === 'CREDIT_EXHAUSTED')
    ) {
      keysExhausted = true;
      lastError = err.message;
      try {
        controller.abort();
      } catch {
        // ignore
      }
      return;
    }
    if (err instanceof AllScrapeCreatorsKeysRateLimitedError) {
      rateLimited = true;
      lastError = err.message;
      try {
        controller.abort();
      } catch {
        // ignore
      }
      return;
    }
    if (err instanceof ScrapeCreatorsNotConfiguredError) {
      lastError = err.message;
      return;
    }
    const msg = err instanceof Error ? err.message : String(err || 'Scout request failed');
    if (msg.includes('429')) {
      rateLimited = true;
    }
    lastError = msg;
  };

  try {
    if (scope === 'adjacent_craft') {
      // Track C: Adjacent high-craft creative storytelling searches (1 query in cold_wave, 2 in background)
      const adjCount = mode === 'cold_wave' ? 1 : 2;
      const adjRotationKey = `adjacent_craft:${plan.targetLanguageCode}:${[...targetClusters].sort().join(',')}`;
      const rotationOffset = advanceNicheQueryRotationCursor(
        adjRotationKey,
        plan.adjacentCraftQueries.length,
        adjCount
      );
      const selectedAdj = Array.from({ length: adjCount }, (_, i) => {
        const idx = (rotationOffset + i) % Math.max(1, plan.adjacentCraftQueries.length);
        return plan.adjacentCraftQueries[idx] || 'visual essay breakdown';
      });

      await Promise.allSettled(
        selectedAdj.map(async (q, idx) => {
          if (controller.signal.aborted || keysExhausted || rateLimited) return;
          const { path, cleanQuery } = buildSearchPath(q, idx);
          const qKey = cleanQuery.toLowerCase();
          if (executedQueryKeysInWave.has(qKey)) {
            dedupedSkipped += 1;
            return;
          }
          executedQueryKeysInWave.add(qKey);
          if (!claimApiCallBudget()) return;
          queriesUsed.push(cleanQuery);
          try {
            const payload = await fetchScoutJson(path, {
              timeoutMs: perCallTimeoutMs,
              signal: controller.signal,
              deps,
              onResponseMeta,
            });
            const parsed = parseScrapeCreatorsPopularSearchPayload(payload);
            recordParsedReels(parsed.reels, 'adjacent_craft', q);
          } catch (err) {
            handleCallError(err);
          }
        })
      );
    } else {
      // MY NICHE: CREATOR-FIRST VERIFICATION LOOP + TARGETED MULTI-PILLAR CRAFT QUERIES
      // Bounded concurrency (4-6 requests), `trim=true`, >= 30s ScrapeCreators timeout.
      const targetNichePillars =
        Array.isArray(plan.nichePillars) && plan.nichePillars.length > 0
          ? plan.nichePillars
          : splitMultiPillarNiches([
              plan.primaryNiche,
              ...(plan.dnaSignals?.secondaryNiches || []),
            ]);

      const isExplicitDiscoveryWave = Boolean(params.explicitPull || manualTrigger || freshPull);
      const snowballLimit = isExplicitDiscoveryWave ? 1 : 2;
      const snowballCreators = await selectSnowballCreators(
        supabase,
        targetClusters,
        plan.targetLanguageCode,
        snowballLimit,
        Date.now(),
        {
          tasteProfile,
          creatorPersona: effectivePersona,
          tunedEnabled,
          trackedHandles: params.trackedHandles,
        }
      );

      const suppressedTerms = [
        ...(tasteProfile?.suppressed?.keyword || tasteProfile?.tasteVector?.suppressed?.keyword || []),
        ...(tasteProfile?.suppressed?.niche || tasteProfile?.tasteVector?.suppressed?.niche || []),
      ]
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 2);

      const containsSuppressedTerm = (queryText: string): boolean => {
        if (suppressedTerms.length === 0) return false;
        const lowered = queryText.toLowerCase();
        return suppressedTerms.some((term) => {
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return new RegExp(`(?:^|\\b)${escaped}(?:\\b|$)`, 'i').test(lowered);
        });
      };

      const pinnedNiches =
        tasteProfile?.pinned?.niche || tasteProfile?.tasteVector?.pinned?.niche || [];
      const pinnedKeywords =
        tasteProfile?.pinned?.keyword || tasteProfile?.tasteVector?.pinned?.keyword || [];
      const hasPinnedTopics = pinnedNiches.length > 0 || pinnedKeywords.length > 0;
      const positiveSignals = tasteProfile
        ? typeof tasteProfile.positiveSignalCount === 'number'
          ? tasteProfile.positiveSignalCount
          : tasteProfile.signalCount
        : 0;
      const hasTunedScoutingSignals =
        tunedEnabled && (effectivePersona !== 'any' || positiveSignals > 0 || hasPinnedTopics);
      const openQueryCount = isExplicitDiscoveryWave ? 3 : 2;
      const rotationKey = `${scope}:${plan.targetLanguageCode}:${[...targetClusters].sort().join(',')}`;
      const rotationOffset =
        (advanceNicheQueryRotationCursor(rotationKey, plan.openDiscoveryQueries.length, openQueryCount) +
          (params.requestedPage ? params.requestedPage - 1 : 0)) %
        Math.max(1, plan.openDiscoveryQueries.length);

      // 65/35 live wave query split:
      // - When Feed Memory / Persona signals exist: up to 2 queries for Feed Memory + Persona & 1 pure Broad Niche Discovery query
      // - Strictly excludes any term in user's `suppressed.keyword` / `suppressed.niche`
      const selectedOpenQueries: string[] = [];
      const pushIfClean = (rawQ: string | undefined) => {
        const cleaned = String(rawQ || '').replace(/\s+/g, ' ').trim();
        if (!cleaned || selectedOpenQueries.includes(cleaned)) return;
        if (containsSuppressedTerm(cleaned)) return;
        selectedOpenQueries.push(cleaned);
      };

      const cleanBroadPool = plan.openDiscoveryQueries.filter((q) => !containsSuppressedTerm(q));
      const effectiveBroadPool =
        cleanBroadPool.length > 0 ? cleanBroadPool : plan.openDiscoveryQueries;
      const broadSeed =
        effectiveBroadPool[rotationOffset % Math.max(1, effectiveBroadPool.length)] ||
        `${plan.primaryNiche} tips`;

      if (hasTunedScoutingSignals) {
        // Slot 1 (Feed Memory — Persona): persona-authentic query when persona !== 'any'
        if (
          effectivePersona !== 'any' &&
          Array.isArray(plan.tunedPersonaQueries) &&
          plan.tunedPersonaQueries.length > 0
        ) {
          const personaQ =
            plan.tunedPersonaQueries[rotationOffset % plan.tunedPersonaQueries.length];
          pushIfClean(personaQ);
        }

        // Slot 2 (Feed Memory — Pinned or verified cluster/format): never inject noisy unverified bigrams or suppressed terms
        if (tasteProfile && (positiveSignals > 0 || hasPinnedTopics)) {
          const NOISY_UPSTREAM_HINT_TOKENS = new Set([
            'didnt', 'didn', 'dont', 'don', 'wont', 'won', 'isnt', 'isn', 'arent', 'aren',
            'wasnt', 'wasn', 'cant', 'couldnt', 'wouldnt', 'shouldnt', 'havent', 'hasnt',
            'welcome', 'episode', 'part', 'step', 'steps', 'chapter', 'series', 'watch',
            'comment', 'link', 'bio', 'follow', 'share', 'save', 'reel', 'reels', 'video',
            'videos', 'know', 'could', 'thing', 'things', 'actually', 'really',
          ]);
          const isCleanUpstreamHint = (rawHint: string): boolean => {
            const h = String(rawHint || '').trim().toLowerCase();
            if (!h || h.length < 3 || h.startsWith('@') || /^(src_handle|presenter|lang|rel|fmt|fmt2|spam|ch|q|src):/.test(h)) {
              return false;
            }
            const words = h.split(/\s+/).filter(Boolean);
            if (words.length === 0 || words.length > 3) return false;
            return words.every(
              (w) => w.length >= 3 && /^[a-z0-9-]+$/.test(w) && !NOISY_UPSTREAM_HINT_TOKENS.has(w)
            );
          };
          const baseTerm = plan.nicheClusters[0]?.replace(/-/g, ' ') || plan.primaryNiche;
          const baseTermNorm = baseTerm.trim().toLowerCase().replace(/[-_\s]+/g, ' ');
          const candidateHints = [
            ...pinnedKeywords,
            ...pinnedNiches,
            ...(tasteProfile.summary.topClusters || []).filter(isCleanUpstreamHint),
            ...(tasteProfile.summary.topFormats || []).map((f) => f.replace(/_/g, ' ')).filter(isCleanUpstreamHint),
          ];
          const isRedundantWithBase = (hint: string): boolean => {
            const hintNorm = hint.trim().toLowerCase().replace(/[-_\s]+/g, ' ');
            return Boolean(baseTermNorm && hintNorm === baseTermNorm);
          };
          const chosenHint =
            candidateHints.find(
              (hint) =>
                hint &&
                isCleanUpstreamHint(hint) &&
                !containsSuppressedTerm(hint) &&
                !isRedundantWithBase(hint)
            ) ||
            candidateHints.find(
              (hint) => hint && isCleanUpstreamHint(hint) && !containsSuppressedTerm(hint)
            );
          if (chosenHint) {
            const cleanHint = chosenHint.trim().replace(/[-_]+/g, ' ');
            const rawTasteQuery =
              baseTerm &&
              !containsSuppressedTerm(baseTerm) &&
              !cleanHint.toLowerCase().includes(baseTermNorm) &&
              !baseTermNorm.includes(cleanHint.toLowerCase())
                ? `${baseTerm} ${cleanHint}`
                : cleanHint;
            pushIfClean(rawTasteQuery);
          }
        }

        // Ensure at least 1 pure Broad Discovery Outlier query (~35% wave share) ignoring persona & taste
        pushIfClean(broadSeed);

        // Fill remaining slots from broad openDiscoveryQueries if needed
        for (
          let i = 1;
          selectedOpenQueries.length < openQueryCount && i <= effectiveBroadPool.length;
          i += 1
        ) {
          const nextBroad =
            effectiveBroadPool[(rotationOffset + i) % Math.max(1, effectiveBroadPool.length)];
          pushIfClean(nextBroad);
        }
      } else {
        for (let i = 0; i < openQueryCount; i += 1) {
          const idx = (rotationOffset + i) % Math.max(1, effectiveBroadPool.length);
          pushIfClean(effectiveBroadPool[idx] || `${plan.primaryNiche} tips`);
        }
      }

      if (selectedOpenQueries.length === 0) {
        selectedOpenQueries.push(`${plan.primaryNiche} tips`);
      }

      const trackATaskFns: Array<() => Promise<void>> = [];
      const trackBTaskFns: Array<() => Promise<void>> = [];

      // Track A — Creator-First Discovery & Verified Creator Pulls (bounded concurrency, trim=true)
      if (snowballCreators.length > 0) {
        for (const creator of snowballCreators) {
          trackATaskFns.push(async () => {
            if (controller.signal.aborted || keysExhausted || rateLimited) return;
            const normHandle = normalizeInstagramHandle(creator.handle);
            if (!normHandle || executedHandlesInWave.has(normHandle) || wasCreatorRecentlyCrawled(normHandle)) {
              dedupedSkipped += 1;
              return;
            }
            if (isDomainMismatchForClusters({ creator_handle: normHandle }, targetClusters)) {
              return;
            }
            executedHandlesInWave.add(normHandle);
            if (!claimApiCallBudget()) return;
            markCreatorCrawled(normHandle);
            const qs = new URLSearchParams();
            qs.set('handle', normHandle);
            qs.set('trim', 'true');
            if (!bypassCache) qs.set('cache_max_age', ROUTINE_SCOUT_CACHE_MAX_AGE);
            queriesUsed.push(`@${normHandle}`);
            try {
              const payload = await fetchScoutJson(`/v1/instagram/user/reels?${qs.toString()}`, {
                timeoutMs: perCallTimeoutMs,
                signal: controller.signal,
                deps,
                onResponseMeta,
              });
              const parsedReels = parseScrapeCreatorsUserReelsPayload(payload, normHandle);
              const median =
                creator.median_views > 0
                  ? creator.median_views
                  : computeMedianViews(
                      parsedReels
                        .map((r) => r.views)
                        .filter((v): v is number => typeof v === 'number' && v > 0)
                    );
              const strongestReels = selectStrongestRecentCreatorReels(
                parsedReels,
                CREATOR_SNOWBALL_REELS_PER_HANDLE
              );
              const acceptedReels = recordParsedReels(
                strongestReels,
                'creator_match',
                `@${normHandle}`,
                median
              );
              if (acceptedReels.length > 0) {
                const prevMeta = candidateCreatorMeta.get(normHandle);
                candidateCreatorMeta.set(normHandle, {
                  handle: normHandle,
                  creatorPk: prevMeta?.creatorPk ?? null,
                  fullName: prevMeta?.fullName ?? null,
                  followersCount: prevMeta?.followersCount,
                  medianViews: median,
                  pulledReelsNow: true,
                });
              }
            } catch (err) {
              handleCallError(err);
            }
          });
        }
      } else {
        // Creator-First cold start: discover candidate creators via profile search, verify their bio/handle/language/personaFit
        // through the triage gate BEFORE pulling recent reels with `trim=true` to compute real creator-median outliers!
        const creatorSeed =
          plan.creatorDiscoveryQueries[rotationOffset % Math.max(1, plan.creatorDiscoveryQueries.length)] ||
          plan.primaryNiche;
        trackATaskFns.push(async () => {
          if (controller.signal.aborted || keysExhausted || rateLimited) return;
          if (!claimApiCallBudget()) return;
          const qs = new URLSearchParams();
          qs.set('query', creatorSeed);
          if (!bypassCache) qs.set('cache_max_age', PROFILE_SEARCH_CACHE_MAX_AGE);
          queriesUsed.push(`creator:${creatorSeed}`);
          try {
            const profilePayload = await fetchScoutJson(
              `/v1/instagram/search/profiles?${qs.toString()}`,
              { timeoutMs: perCallTimeoutMs, signal: controller.signal, deps, onResponseMeta }
            );
            const discovered = extractHandlesFromProfileSearch(
              profilePayload,
              targetClusters,
              plan.targetLanguageLabel
            );
            if (discovered.length > 0) {
              const verificationResults = await verifyCandidateCreatorsBatch(discovered, {
                targetNichePillars,
                targetLanguage: plan.targetLanguageCode,
                creatorPersona: tunedEnabled ? effectivePersona : 'any',
                modelCaller: deps?.triageDeps?.modelCaller,
                deterministicOnly:
                  deps?.triageDeps?.deterministicOnly ?? Boolean(deps?.scrapeJsonImpl && !deps?.triageDeps?.modelCaller),
              });
              const verdictByHandle = new Map(
                verificationResults.map((v) => [v.handle, v] as const)
              );
              const admittedLeads = discovered.filter(
                (d) => verdictByHandle.get(d.handle)?.admitted
              );
              // Prioritize personaFit === 'match' (2 slots) + preserve at least 1 broad/neutral creator (1 slot)
              const personaFitRank = (handle: string): number => {
                const fit = verdictByHandle.get(handle)?.personaFit;
                if (fit === 'match') return 0;
                if (fit === 'neutral') return 1;
                return 2;
              };
              const sortedAdmitted = [...admittedLeads].sort(
                (a, b) => personaFitRank(a.handle) - personaFitRank(b.handle)
              );
              const matchedLeads = sortedAdmitted.filter(
                (d) => verdictByHandle.get(d.handle)?.personaFit === 'match'
              );
              const broadLeads = sortedAdmitted.filter(
                (d) => verdictByHandle.get(d.handle)?.personaFit !== 'match'
              );
              const verifiedLeads =
                tunedEnabled && effectivePersona !== 'any' && matchedLeads.length > 0
                  ? [...matchedLeads.slice(0, 1), ...broadLeads.slice(0, 1)].slice(0, 2)
                  : sortedAdmitted.slice(0, 2);
              const leadsToPull = verifiedLeads.length > 0 ? verifiedLeads : discovered.slice(0, 1);

              await runTasksWithBoundedConcurrency(
                leadsToPull.map((lead) => async () => {
                  if (controller.signal.aborted || keysExhausted || rateLimited) return;
                  const normLead = normalizeInstagramHandle(lead.handle);
                  if (!normLead || executedHandlesInWave.has(normLead)) {
                    dedupedSkipped += 1;
                    return;
                  }
                  executedHandlesInWave.add(normLead);
                  if (!claimApiCallBudget()) return;
                  markCreatorCrawled(normLead);
                  const reelQs = new URLSearchParams({ handle: normLead, trim: 'true' });
                  if (!bypassCache) reelQs.set('cache_max_age', ROUTINE_SCOUT_CACHE_MAX_AGE);
                  const reelPayload = await fetchScoutJson(
                    `/v1/instagram/user/reels?${reelQs.toString()}`,
                    { timeoutMs: perCallTimeoutMs, signal: controller.signal, deps, onResponseMeta }
                  );
                  const parsedReels = parseScrapeCreatorsUserReelsPayload(reelPayload, lead.handle);
                  const median = computeMedianViews(
                    parsedReels
                      .map((r) => r.views)
                      .filter((v): v is number => typeof v === 'number' && v > 0)
                  );
                  const strongestReels = selectStrongestRecentCreatorReels(
                    parsedReels,
                    CREATOR_SNOWBALL_REELS_PER_HANDLE
                  );
                  const acceptedReels = recordParsedReels(
                    strongestReels,
                    'creator_match',
                    `@${lead.handle}`,
                    median
                  );
                  if (acceptedReels.length > 0) {
                    const normLeadMeta = normalizeInstagramHandle(lead.handle);
                    const prevMeta = candidateCreatorMeta.get(normLeadMeta);
                    candidateCreatorMeta.set(normLeadMeta, {
                      handle: lead.handle,
                      creatorPk: lead.userId || prevMeta?.creatorPk || null,
                      fullName: lead.fullName || prevMeta?.fullName,
                      followersCount: lead.followersCount,
                      medianViews: median,
                      pulledReelsNow: true,
                    });
                  }
                }),
                3
              );
            }
          } catch (err) {
            handleCallError(err);
          }
        });
      }

      // Track B — Focused 2-3 Word Craft Discovery Scouting (bounded concurrency)
      for (let i = 0; i < selectedOpenQueries.length; i += 1) {
        const q = selectedOpenQueries[i];
        trackBTaskFns.push(async () => {
          if (controller.signal.aborted || keysExhausted || rateLimited) return;
          const { path, cleanQuery } = buildSearchPath(q, i);
          const qKey = cleanQuery.toLowerCase();
          if (executedQueryKeysInWave.has(qKey)) {
            dedupedSkipped += 1;
            return;
          }
          executedQueryKeysInWave.add(qKey);
          if (!claimApiCallBudget()) return;
          queriesUsed.push(cleanQuery);
          try {
            const payload = await fetchScoutJson(path, {
              timeoutMs: perCallTimeoutMs,
              signal: controller.signal,
              deps,
              onResponseMeta,
            });
            const parsed = parseScrapeCreatorsPopularSearchPayload(payload);
            recordParsedReels(parsed.reels, 'open_discovery', q);
          } catch (err) {
            handleCallError(err);
          }
        });
      }

      if (!isExplicitDiscoveryWave && snowballCreators.length === 0 && trackATaskFns.length > 0) {
        // Reserve Track A creator-first discovery (/search/profiles -> verified /user/reels)
        // before Track B runs so lean 3-call cold waves never starve median-calibrated creator pulls.
        await runTasksWithBoundedConcurrency(trackATaskFns, SCOUT_BOUNDED_CONCURRENCY);
        if (trackBTaskFns.length > 0 && !controller.signal.aborted && !keysExhausted && !rateLimited) {
          await runTasksWithBoundedConcurrency(trackBTaskFns, SCOUT_BOUNDED_CONCURRENCY);
        }
      } else {
        const taskFns = isExplicitDiscoveryWave
          ? [...trackBTaskFns, ...trackATaskFns]
          : [...trackATaskFns, ...trackBTaskFns];
        await runTasksWithBoundedConcurrency(taskFns, SCOUT_BOUNDED_CONCURRENCY);
      }
    }

    // =========================================================================
    // UNIVERSAL GEMINI-3.1-FLASH-LITE BATCH TRIAGE + NICHE/SHOCK VERIFICATION
    // =========================================================================
    const rawCandidateRows = [...creatorMatchRows, ...openDiscoveryRows, ...adjacentCraftRows];
    const verifiedTargetRows: RadarScoutReelRow[] = [];
    const allRowsToPersist: RadarScoutReelRow[] = [];
    let verifiedCreatorMatchCount = 0;
    let verifiedOpenDiscoveryCount = 0;
    let verifiedAdjacentCraftCount = 0;

    // Pre-AI DB shortcode deduplication: never burn triage/classifier slots on shortcodes already stored in global_reels
    const existingCodes = await queryExistingGlobalReelShortcodes(
      supabase,
      rawCandidateRows.map((r) => r.shortcode)
    );
    const netNewCandidateRows =
      existingCodes.size > 0
        ? rawCandidateRows.filter((r) => !existingCodes.has(r.shortcode))
        : rawCandidateRows;

    if (netNewCandidateRows.length > 0) {
      const targetNichePillars =
        scope === 'adjacent_craft'
          ? []
          : Array.isArray(plan.nichePillars) && plan.nichePillars.length > 0
            ? plan.nichePillars
            : splitMultiPillarNiches([
                plan.primaryNiche,
                ...(plan.dnaSignals?.secondaryNiches || []),
              ]);

      const useDeterministicTriageOnly =
        deps?.triageDeps?.deterministicOnly ??
        Boolean(deps?.scrapeJsonImpl && !deps?.triageDeps?.modelCaller);

      const [triageRes, classifiedList] = await Promise.all([
        triageReelsBatch(
          netNewCandidateRows.map((row) => ({
            shortcode: row.shortcode,
            username: row.creator_handle,
            creatorFullName: candidateCreatorMeta.get(normalizeInstagramHandle(row.creator_handle))?.fullName ?? null,
            caption: row.caption,
            title: row.title,
            transcriptSnippet: row.transcript,
            views: row.views,
            likes: row.likes,
            comments: row.comments,
            search_tags: row.search_tags,
            niche_tags: row.niche_tags,
            trend_keywords: row.trend_keywords,
            video_format: row.video_format,
            format_source: row.format_source,
            audio_title: row.audio_title,
            audio_artist: row.audio_artist,
            audio_is_original: row.audio_is_original,
            duration_sec: row.duration_sec,
          })),
          {
            targetNichePillars,
            targetLanguage: plan.targetLanguageCode,
            modelCaller: deps?.triageDeps?.modelCaller,
            deterministicOnly: useDeterministicTriageOnly,
            forceRetriage: deps?.triageDeps?.forceRetriage,
          }
        ),
        classifyReelsNicheBatch(netNewCandidateRows, {
          ...deps?.nicheClassifierDeps,
          supabase,
          persistToDb: false,
          targetClusters,
        }),
      ]);

      const classifiedByCode = new Map(classifiedList.map((c) => [c.shortcode, c]));
      const hasCanonicalTarget = mapClustersToCanonicalNiches(targetClusters).length > 0;
      const verifiedCreatorHandles = new Set<string>();

      for (const row of netNewCandidateRows) {
        const cls = classifiedByCode.get(row.shortcode);
        const triageDecision = triageRes.decisions.get(row.shortcode);
        const stampedTriageRow: RadarScoutReelRow = triageDecision
          ? applyTriageDecisionToReel(row, triageDecision)
          : row;

        if (triageDecision && !triageDecision.admitted) {
          if (triageDecision.rejectReason === 'language_mismatch') {
            filteredOffLanguageCount += 1;
          } else if (triageDecision.rejectReason === 'spam_or_bait') {
            filteredMemeSpamCount += 1;
          }
        }

        const isShock = Boolean(cls?.is_shock_or_graphic) || isShockOrGraphicReel(stampedTriageRow);
        const isLowCraft =
          Boolean(cls?.is_low_craft) ||
          Boolean(stampedTriageRow.is_low_craft) ||
          Boolean(triageDecision?.isSpamOrBait);
        const verifiedNiche = isShock ? 'medical_shock' : cls?.verified_niche ?? 'other';
        const confidence = cls?.confidence ?? 0;

        const passesTriageGate = triageDecision ? triageDecision.admitted : true;
        const passesNicheCheck = hasCanonicalTarget
          ? confidence >= NICHE_VERIFIED_MIN_CONFIDENCE &&
            doesVerifiedNicheMatchClusters(verifiedNiche, targetClusters, scope)
          : hasPositiveNicheEvidence(stampedTriageRow, targetClusters) ||
            (triageDecision ? triageDecision.admitted && triageDecision.relevanceScore >= 65 : false);

        const matchesTarget =
          passesTriageGate &&
          !isShock &&
          !isLowCraft &&
          !isDomainMismatchForClusters(stampedTriageRow, targetClusters) &&
          (deps?.nicheClassifierDeps ? passesNicheCheck : passesNicheCheck || (triageDecision?.source === 'ai_flash_lite' && triageDecision.admitted));

        if (matchesTarget) {
          const stampedRow: RadarScoutReelRow = {
            ...stampedTriageRow,
            verified_niche: verifiedNiche,
            niche_confidence: Math.max(
              confidence,
              triageDecision ? Math.round((triageDecision.relevanceScore / 100) * 100) / 100 : 0
            ),
            is_shock_or_graphic: false,
            is_low_craft: false,
            niche_clusters: targetClusters,
            niche_tags: targetClusters,
          };
          verifiedTargetRows.push(stampedRow);
          allRowsToPersist.push(stampedRow);

          if (row.scout_channel === 'creator_match') verifiedCreatorMatchCount += 1;
          else if (row.scout_channel === 'adjacent_craft') verifiedAdjacentCraftCount += 1;
          else verifiedOpenDiscoveryCount += 1;

          const h = normalizeInstagramHandle(row.creator_handle);
          if (h) verifiedCreatorHandles.add(h);
        } else {
          // Off-niche, spam, wrong-language, low-craft, OR shock reel:
          // persist triage tags (`lang:`, `rel:`, `spam:true`) under its REAL non-target cluster
          // (NEVER user's targetClusters!) and NEVER add the creator to global_creators under targetClusters.
          const realClusters = isShock
            ? ['medical-shock']
            : cls && cls.fits_clusters.length > 0
              ? cls.fits_clusters
              : mapCanonicalNicheToDefaultClusters(verifiedNiche);
          allRowsToPersist.push({
            ...stampedTriageRow,
            verified_niche: verifiedNiche,
            niche_confidence: confidence,
            is_shock_or_graphic: isShock,
            is_low_craft: isLowCraft,
            niche_clusters: realClusters,
            niche_tags: realClusters,
          });
        }
      }

      await bulkUpsertScoutedReels(supabase, allRowsToPersist);

      // ONLY stamp verified target-niche creators into `global_creators` under `targetClusters`
      if (verifiedCreatorHandles.size > 0 && scope === 'my_niche') {
        const verifiedList = Array.from(verifiedCreatorHandles).slice(0, 12);
        const creatorsToUpsert = verifiedList.map((handle) => {
          const meta = candidateCreatorMeta.get(handle);
          return {
            handle,
            creatorPk: meta?.creatorPk ?? null,
            fullName: meta?.fullName ?? null,
            followersCount: meta?.followersCount,
            medianViews: meta?.medianViews,
            nicheClusters: targetClusters,
            archetypes: plan.archetypes,
            language: plan.targetLanguageCode,
            pulledReelsNow: Boolean(meta?.pulledReelsNow || executedHandlesInWave.has(handle)),
          };
        });
        await upsertScoutedCreators(supabase, creatorsToUpsert, nowIso).catch(() => undefined);

        // Path 4 Snowballing: opportunistically expand creator graph via Herascrape getSimilarCreators (max 1 seed/wave)
        if (
          !controller.signal.aborted &&
          !keysExhausted &&
          !rateLimited &&
          heraScrapeAdapter.isConfigured(deps?.env) &&
          !deps?.scrapeJsonImpl
        ) {
          const seedHandle =
            verifiedList.find((h) => candidateCreatorMeta.get(h)?.creatorPk) || verifiedList[0];
          const seedPk = candidateCreatorMeta.get(seedHandle)?.creatorPk;
          if (seedHandle) {
            void persistSimilarCreatorsFromHerascrape({
              seedHandleOrPk: seedPk || seedHandle,
              targetClusters,
              targetLanguageLabel: plan.targetLanguageLabel,
              targetLanguageCode: plan.targetLanguageCode,
              archetypes: plan.archetypes,
              supabase,
              env: deps?.env,
              fetchImpl: deps?.fetchImpl,
              signal: controller.signal,
              nowIso,
            }).catch(() => undefined);
          }
        }
      }

      if (verifiedTargetRows.length > 0) {
        if (!deps?.skipR2Mirror) {
          enqueueRadarThumbnailsForR2Mirror(
            verifiedTargetRows.map((r) => ({
              shortcode: r.shortcode,
              thumb_r2_url: r.thumb_r2_url,
              thumb_source_url: r.thumb_source_url || getEphemeralMediaUrls(r.shortcode).thumbUrl,
            })),
            {
              supabase,
              concurrency: RADAR_THUMB_MIRROR_CONCURRENCY,
            }
          );
          // Full MP4 mirroring remains strictly on-demand (Play / Breakdown / Adapt).
        }
        // Tier B: strictly asynchronous Vertex AI Vision classification (NEVER blocks feed reads)
        if (!deps?.skipVisionClassification) {
          triggerBackgroundFormatClassification(verifiedTargetRows, {
            ...deps?.visionDeps,
            supabase,
            fetchImpl: deps?.visionDeps?.fetchImpl ?? deps?.fetchImpl,
          });
        }
      }
    }

    // ALWAYS persist last_reels_pulled_at for ALL pulled handles — even when 0 net-new reels
    // arrived — so the DB cooldown holds across restarts and prevents duplicate snowball loops.
    if (executedHandlesInWave.size > 0) {
      await markCreatorsPulledInDb(supabase, executedHandlesInWave, nowIso).catch(() => undefined);
    }

    // Bounded background backfill for older heuristic/unclassified rows on routine background cycles
    if (mode === 'background_refill' && !deps?.skipVisionClassification) {
      triggerBackgroundFormatBackfill({
        ...deps?.visionDeps,
        supabase,
        fetchImpl: deps?.visionDeps?.fetchImpl ?? deps?.fetchImpl,
      });
    }

    logScrapeCreatorsBudgetTelemetry({
      source: telemetrySource,
      guardKey,
      callsUsed: apiCallsMade,
      cacheHitsFree,
      creditsCharged,
      newReelsInserted: verifiedTargetRows.length,
      dedupedSkipped,
      cooldownBlocked: false,
    });

    return {
      savedReels: verifiedTargetRows,
      creatorMatchSavedCount: verifiedCreatorMatchCount,
      openDiscoverySavedCount: verifiedOpenDiscoveryCount,
      adjacentCraftSavedCount: verifiedAdjacentCraftCount,
      filteredOffLanguageCount,
      filteredMemeSpamCount,
      apiCallsMade,
      cacheHitsFree,
      creditsCharged,
      queriesUsed,
      keysExhausted,
      rateLimited,
      dedupedSkipped,
      cooldownBlocked: false,
      ...(lastError ? { error: lastError } : {}),
    };
  } finally {
    clearTimeout(globalDeadline);
  }
}

export interface TriggerBackgroundScoutResponse {
  triggered: boolean;
  inFlight?: boolean;
  onCooldown?: boolean;
  promise: Promise<RadarScoutResult> | null;
}

export function buildRadarClusterScoutKey(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
}): string {
  const clusters = deriveFallbackClustersFromPlan(params.plan, params.scope);
  return `${params.scope}:${params.plan.targetLanguageCode}:${[...clusters].sort().join(',')}:${normalizeVideoRadarFormat(params.formatFilter)}`;
}

/**
 * If a background scout for this exact cluster/scope/language/format is ALREADY in flight,
 * awaits its completion up to `maxWaitMs` so an empty warm-DB feed request receives freshly
 * scouted reels immediately with ZERO duplicate ScrapeCreators calls.
 */
export async function awaitInFlightRadarScoutForCluster(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
  maxWaitMs?: number;
}): Promise<{ waited: boolean; completed: boolean; result: RadarScoutResult | null }> {
  const clusterKey = buildRadarClusterScoutKey(params);
  const now = Date.now();
  const existing = inFlightClusterScouts.get(clusterKey);
  if (!existing || now - existing.createdAt >= CLUSTER_SCOUT_LOCK_TTL_MS) {
    return { waited: false, completed: false, result: null };
  }

  const maxWaitMs = Math.max(500, Math.min(10_000, params.maxWaitMs ?? 4_500));
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const raced = await Promise.race([
      existing.promise.then((res) => ({ completed: true as const, result: res })),
      new Promise<{ completed: false; result: null }>((resolve) => {
        timer = setTimeout(() => resolve({ completed: false, result: null }), maxWaitMs);
      }),
    ]);
    return { waited: true, completed: raced.completed, result: raced.result };
  } catch {
    return { waited: true, completed: false, result: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fires a non-blocking per-cluster single-flight background scout with dynamic cooldown protection
 * (3 minutes when pool is healthy; shortened to 45 seconds when effective unseen unique-creator pool < 12)
 * so concurrent users in the same shared niche cluster NEVER duplicate ScrapeCreators spend.
 */
export function triggerBackgroundRadarScout(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
  forceBypassCooldown?: boolean;
  lowPool?: boolean;
  unseenRemaining?: number;
  tasteProfile?: RadarTasteProfile | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  tunedEnabled?: boolean;
  trackedHandles?: string[];
  deps?: RadarScoutDependencies;
}): TriggerBackgroundScoutResponse {
  const clusterKey = buildRadarClusterScoutKey({
    plan: params.plan,
    scope: params.scope,
    formatFilter: params.formatFilter,
  });

  const guardKey = buildNicheLanguageGuardKey(params.plan);
  const now = Date.now();
  const existing = inFlightClusterScouts.get(clusterKey) ?? inFlightNicheScouts.get(guardKey);
  if (existing && now - existing.createdAt < CLUSTER_SCOUT_LOCK_TTL_MS) {
    return { triggered: true, inFlight: true, onCooldown: false, promise: existing.promise };
  }
  if (inFlightClusterScouts.has(clusterKey)) {
    inFlightClusterScouts.delete(clusterKey);
  }

  const effectiveCooldownMs = BACKGROUND_REFILL_COOLDOWN_MS;
  const lastAt = Math.max(
    lastClusterScoutAt.get(clusterKey) ?? 0,
    lastNicheAutoScoutAt.get(guardKey) ?? 0
  );
  if (
    !params.forceBypassCooldown &&
    (getDailyAutoScoutBudgetStatus(params.plan, now, params.deps?.env).exhausted ||
      (lastAt > 0 && now - lastAt < effectiveCooldownMs))
  ) {
    logScrapeCreatorsBudgetTelemetry({
      source: 'background_refill',
      guardKey,
      callsUsed: 0,
      newReelsInserted: 0,
      dedupedSkipped: 0,
      cooldownBlocked: true,
    });
    return { triggered: false, inFlight: false, onCooldown: true, promise: null };
  }

  setBoundedMapEntry(lastClusterScoutAt, clusterKey, now, SCOUT_MAP_MAX_ENTRIES);

  let runPromise!: Promise<RadarScoutResult>;
  runPromise = runWithCostAccumulator(() =>
    executeHybridRadarScout({
      plan: params.plan,
      scope: params.scope,
      formatFilter: params.formatFilter,
      freshPull: Boolean(params.forceBypassCooldown),
      explicitPull: Boolean(params.forceBypassCooldown),
      lowPool: Boolean(params.lowPool),
      mode: 'background_refill',
      source: 'background_refill',
      tasteProfile: params.tasteProfile,
      creatorPersona: params.creatorPersona,
      tunedEnabled: params.tunedEnabled,
      trackedHandles: params.trackedHandles,
      deps: params.deps,
    })
  )
    .then(({ result, accumulator }) => {
      if (accumulator.geminiCallCount > 0 || accumulator.scrapecreatorsCalls > 0) {
        recordZeroCreditTelemetry(
          {
            userId: 'system',
            actionKey: 'radar_background_refill',
            modelId: accumulator.primaryModelId,
            inputTokens: accumulator.inputTokens,
            outputTokens: accumulator.outputTokens,
            cachedTokens: accumulator.cachedTokens,
            scrapecreatorsCalls: Math.max(accumulator.scrapecreatorsCalls, result.apiCallsMade || 0),
            estimatedUsdCost: accumulator.estimatedUsdCost,
            metadata: {
              scope: params.scope,
              nicheKey: params.plan.nicheKey,
              savedReels: result.savedReels.length,
            },
          },
          () => getCreditStore()
        );
      }
      return result;
    })
    .catch((err): RadarScoutResult => ({
      savedReels: [],
      creatorMatchSavedCount: 0,
      openDiscoverySavedCount: 0,
      adjacentCraftSavedCount: 0,
      filteredOffLanguageCount: 0,
      filteredMemeSpamCount: 0,
      apiCallsMade: 0,
      queriesUsed: [],
      keysExhausted:
        err instanceof AllScrapeCreatorsKeysExhaustedError ||
        err instanceof AllIgProvidersExhaustedError,
      rateLimited: err instanceof AllScrapeCreatorsKeysRateLimitedError,
      error: err instanceof Error ? err.message : String(err),
    }))
    .finally(() => {
      const current = inFlightClusterScouts.get(clusterKey);
      if (!current || current.promise === runPromise) {
        inFlightClusterScouts.delete(clusterKey);
      }
    });

  setBoundedMapEntry(
    inFlightClusterScouts,
    clusterKey,
    { promise: runPromise, createdAt: now },
    SCOUT_MAP_MAX_ENTRIES
  );
  return { triggered: true, inFlight: true, onCooldown: false, promise: runPromise };
}
