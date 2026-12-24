import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express, { type Response } from 'express';
import {
  getTrustedClientIp,
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../middleware/auth.ts';
import { buildBrainContext } from '../../server/creatorBrain.ts';
import {
  BREAKDOWN_CREDIT_OFFSET_AMOUNT,
  PlanUpgradeRequiredError,
  getCreditStore,
  getUserWallet,
  hasRecentPaidBreakdownForReel,
  isOwnerUnlimitedEmail,
  resolveCreditActor,
  sendBillingGuardError,
  withCredits,
  type CreditStore,
} from '../../server/creditsService.ts';
import { PLAN_CATALOG } from '../../server/planCatalog.ts';
import { normalizeTargetLanguage } from '../../server/reelLanguageQualityFilter.ts';
import { getRequestUiLanguage } from '../../server/requestLanguage.ts';
import {
  resolveDefaultRadarLanguageConfig,
  type VideoRadarLanguageMode,
} from '../services/radar/radarFeedRanker.ts';
import { buildDnaEnvelope } from '../services/dnaEnvelopeService.ts';
import { getUserProfile } from '../db/userProfilesRepo.ts';
import { normalizeVideoRadarFormat } from '../utils/videoRadarFormats.ts';
import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
} from '../types/creatorPersonalization.ts';
import type { CreatorDnaRadarInput } from '../../server/services/videoRadarQueryPlanner.ts';
import {
  analyzeOnboardingRadarProfile,
  analyzeReelWithAi,
  batchMoreNicheReels,
  bootstrapUserVideoRadar,
  getCachedReelAiBreakdown,
  checkReelsServiceHealth,
  clearResolvedStreamCacheEntry,
  DEFAULT_DISCOVERY_MIN_VIEWS,
  ensureReelTranscript,
  ensureReelVideoCached,
  extractExactInstagramShortcode,
  fetchFreshFirstVideoRadarFeed,
  getDashboardOutlierWinner,
  getGlobalVaultGrowthStats,
  getNicheScoutCooldownStatus,
  getScrapeCreatorsTelemetrySnapshot,
  getSupabaseConfig,
  getUserRadarStatus,
  ingestReelByUrl,
  invalidateForYouFeedCache,
  listTrackedCreators,
  listUserTrackedHandles,
  loadMoreReelsFromApi,
  normalizeInstagramHandle,
  normalizeInterestTagsList,
  normalizeNicheKey,
  previewCreatorReels,
  purgeFilteredGlobalReels,
  queryReelsFeed,
  recordReelImpressions,
  ReelStreamUnavailableError,
  refreshSingleReelStats,
  removeUserVaultReel,
  repairMissingThumbnails,
  resolveInstagramShortcode,
  resolveReelStreamSource,
  resolveReelThumbSource,
  runUniversalReelSearch,
  saveUserVaultReel,
  scoutNicheReels,
  STREAM_SCRAPECREATORS_TIMEOUT_MS,
  STREAM_UPSTREAM_HEADERS_TIMEOUT_MS,
  syncCreatorChannel,
  toggleReelVaultSaved,
  trackUserChannel,
  untrackUserChannel,
  upsertUserRadarProfile,
  type OnboardingRadarAnalysisInput,
  type ReelsFeedQueryParams,
  type ReelsFeedSortBy,
  type ReelsFeedTab,
  type ReelsServiceDependencies,
  type UniversalSearchLaneState,
  type UniversalSearchScope,
  type VideoRadarFeedTimings,
} from '../services/reelsDatabaseService.ts';
import { getSafeR2MediaUrl, type VideoRadarFeedComposition } from '../types/reelsFeed.ts';
import {
  getProvenScriptBlueprintById,
  type ProvenScriptBlueprint,
} from '../data/provenScriptBlueprints.ts';
import type { BlueprintReferenceClipExample } from '../types/scriptBrief.ts';
import {
  buildDnaRadarPlan,
  buildFeedMemoryView,
  enqueueValidatedThumbBufferForR2Persist,
  getRadarTasteProfile,
  normalizeTasteProfileId,
  normalizeVideoRadarScope,
  recordRadarFeedback,
  recordUserSeenVideoIds,
  resetRadarTasteProfile,
  serveVideoRadarV2Feed,
  triggerBackgroundRadarScout,
  updateRadarFeedMemoryItem,
  V2_DEFAULT_BATCH_SIZE,
  type FeedMemoryCategory,
  type RadarFeedbackSignal,
  type ReelTasteMetadataInput,
  type VideoRadarScope,
} from '../services/radar/index.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../services/reelsDatabaseService.ts';
import {
  awaitInFlightVaultAnalysisForShortcode,
  cancelVaultAutoAnalysis,
  enqueueVaultAutoAnalysis,
  getVaultAnalysisStatuses,
  reanalyzeVaultReel,
} from '../../server/vaultAutoAnalysisService.ts';
import {
  normalizeExcludeVideoIds,
  VIDEO_RADAR_SEEN_MAX_IDS,
} from '../utils/videoRadarSeenHistory.ts';
import { normalizeReelInteraction } from '../utils/freshMixUtils.ts';
import { normalizeUniversalSearchScope } from '../utils/universalSearchUtils.ts';
import { getR2Config, isAllowedMediaSourceHost, MAX_IMAGE_BYTES } from '../services/r2Media.ts';
import { readResponseBufferWithLimit, safeFetchPublicUrl } from '../utils/ssrfGuard.ts';
import { getDopplerStatus, resolveDopplerToken } from '../../server/loadDoppler.ts';
import {
  buildCleanUpstreamVideoHeaders,
  classifyScrapeCreatorsLookupFailure,
  isInstagramCdnUrlExpired,
  isValidDirectR2VideoUrl,
  isValidUpstreamVideoResponse,
  sanitizeReelMediaLogDetail,
  STREAM_CACHED_IG_PROBE_TIMEOUT_MS,
  unescapeInstagramMediaUrl,
  type ReelMediaFailureReason,
} from '../../server/reelMediaResolver.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  checkAllScrapeCreatorsKeys,
  ensureScrapeCreatorsPoolSynced,
  getScrapeCreatorsPoolSummary,
  hasAnyScrapeCreatorsKey,
  prepareScrapeCreatorsPoolForFreshPull,
  pruneDeadScrapeCreatorsKeys,
  ScrapeCreatorsNotConfiguredError,
  syncScrapeCreatorsKeysFromDoppler,
} from '../../server/scrapeCreatorsPool.ts';
import {
  AllIgProvidersExhaustedError,
  getProviderHealthSnapshot,
  getProviderHealthSnapshotWithBalances,
  hasAnyIgProviderKey,
  refreshIgProviderKeysFromDoppler,
  resetProviderCircuitBreakers,
} from '../../server/services/igProviders/index.ts';

import { setBoundedMapEntry } from '../utils/boundedMap.ts';
import { handleReelDownloadRequest } from '../../server/reelDownloadService.ts';

const STREAM_RATE_WINDOW_MS = 60_000;
const STREAM_RATE_MAX_PER_IP = 120;
const STREAM_RATE_MAX_ENTRIES = 5_000;
const streamRateByIp = new Map<string, { count: number; resetAt: number }>();

export const THUMB_UPSTREAM_TIMEOUT_MS = 6_000;
export const THUMB_CACHE_CONTROL_REDIRECT = 'public, max-age=3600';
export const THUMB_CACHE_CONTROL_STREAM = 'public, max-age=86400, stale-while-revalidate=604800';
const THUMB_R2_MEM_CACHE_TTL_MS = 60 * 60_000;
const THUMB_R2_MEM_CACHE_MAX = 2_000;

type ThumbSingleFlightResult =
  | { kind: 'redirect'; url: string }
  | { kind: 'image'; buffer: Buffer; contentType: string; etag: string }
  | { kind: 'not_found' };

const resolvedThumbR2Cache = new Map<string, { url: string; expiresAt: number }>();
const inFlightThumbRequests = new Map<string, Promise<ThumbSingleFlightResult>>();

export function clearThumbRouteCachesForTests(): void {
  resolvedThumbR2Cache.clear();
  inFlightThumbRequests.clear();
}

const DOWNLOAD_RATE_WINDOW_MS = 60_000;
const DOWNLOAD_RATE_MAX_PER_ACTOR = 30;
const DOWNLOAD_RATE_MAX_ENTRIES = 5_000;
const downloadRateByActor = new Map<string, { count: number; resetAt: number }>();

function checkDownloadRateLimit(actorKey: string): boolean {
  const now = Date.now();
  const entry = downloadRateByActor.get(actorKey);
  if (!entry || entry.resetAt <= now) {
    setBoundedMapEntry(
      downloadRateByActor,
      actorKey,
      { count: 1, resetAt: now + DOWNLOAD_RATE_WINDOW_MS },
      DOWNLOAD_RATE_MAX_ENTRIES
    );
    return true;
  }
  if (entry.count >= DOWNLOAD_RATE_MAX_PER_ACTOR) {
    return false;
  }
  entry.count += 1;
  return true;
}

function finalizeVideoRadarTimings(
  serviceTimings: VideoRadarFeedTimings | undefined,
  routeStartPerf: number,
  fallbackMode: VideoRadarFeedTimings['mode'] = 'cache_instant'
): VideoRadarFeedTimings {
  const totalMs = Math.max(0, Math.round(performance.now() - routeStartPerf));
  if (!serviceTimings) {
    return {
      cacheMs: totalMs,
      searchMs: 0,
      filterMs: 0,
      enrichMs: 0,
      scrapeMs: 0,
      classifyMs: 0,
      dbMs: 0,
      totalMs,
      mode: fallbackMode,
      wavesRun: 0,
      parallelCalls: 0,
    };
  }
  const searchMs = serviceTimings.searchMs ?? serviceTimings.scrapeMs ?? 0;
  return {
    ...serviceTimings,
    searchMs,
    filterMs: serviceTimings.filterMs ?? 0,
    enrichMs: serviceTimings.enrichMs ?? 0,
    scrapeMs: serviceTimings.scrapeMs ?? searchMs,
    totalMs: Math.max(totalMs, serviceTimings.totalMs),
  };
}

function logVideoRadarFeedTiming(
  method: 'GET' | 'POST',
  routePath: string,
  timings: VideoRadarFeedTimings,
  reelCount: number,
  composition?: VideoRadarFeedComposition
): void {
  const compPart = composition
    ? ` scope=${composition.scope ?? 'my_niche'} fmt=${composition.activeFormat ?? 'all'} creatorMatch=${composition.creatorMatchCount ?? 0} openDisc=${composition.openDiscoveryCount ?? 0} uniqueCreators=${composition.uniqueCreatorsCount ?? 0} buf=${composition.remainingUnseenBuffer ?? 0} bgScout=${composition.backgroundScoutTriggered ? '1' : '0'} exclSeen=${composition.excludedSeenCount} offLang=${composition.filteredOffLanguageCount ?? 0} memeSpam=${composition.filteredMemeSpamCount ?? 0}`
    : '';
  console.log(
    `[VideoRadarV2] ${method} ${routePath} mode=${timings.mode} total=${timings.totalMs}ms db=${timings.dbMs}ms rank=${timings.rankMs ?? timings.filterMs}ms coldScout=${timings.coldScoutMs ?? timings.searchMs}ms reels=${reelCount}${compPart}`
  );
}

function resolveScopeFromBody(body: Record<string, unknown>): VideoRadarScope {
  if (typeof body.scope === 'string' && body.scope.trim()) {
    return normalizeVideoRadarScope(body.scope);
  }
  const perspectiveRaw = String(body.perspective || '').trim().toLowerCase();
  if (perspectiveRaw === 'adjacent_craft' || perspectiveRaw === 'adjacent') {
    return 'adjacent_craft';
  }
  return 'my_niche';
}

function checkStreamRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = streamRateByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    setBoundedMapEntry(
      streamRateByIp,
      ip,
      { count: 1, resetAt: now + STREAM_RATE_WINDOW_MS },
      STREAM_RATE_MAX_ENTRIES,
      (v) => v.resetAt <= now
    );
    return true;
  }
  if (entry.count >= STREAM_RATE_MAX_PER_IP) return false;
  entry.count += 1;
  return true;
}

function getAuthenticatedUserId(req: AuthRequest): string {
  return String(req.verifiedActor?.id || req.user?.uid || '').trim();
}

async function resolveRequestTargetLanguage(
  explicitRaw: unknown,
  userId: string,
  profileId?: string
): Promise<string> {
  if (typeof explicitRaw === 'string' && explicitRaw.trim()) {
    return normalizeTargetLanguage(explicitRaw.trim().slice(0, 48));
  }
  if (userId && userId !== 'guest') {
    try {
      const brain = await buildBrainContext({
        userId,
        profileId: (profileId || '').trim() || 'default',
        taskType: 'global_agent',
      });
      if (brain?.dna?.contentOutputLanguage) {
        return normalizeTargetLanguage(brain.dna.contentOutputLanguage);
      }
    } catch {
      // Fallback cleanly to default English when profile brain is unavailable
    }
  }
  return 'English';
}

function parseOptionalNumber(
  raw: unknown,
  opts?: { min?: number; max?: number }
): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const str = String(raw).trim();
  if (!str) return undefined;
  const num = Number(str);
  if (!Number.isFinite(num)) return undefined;
  if (opts?.min !== undefined && num < opts.min) return opts.min;
  if (opts?.max !== undefined && num > opts.max) return opts.max;
  return num;
}

function parseStringListParam(raw: unknown, maxItems = 8): string[] | undefined {
  if (!raw) return undefined;
  const parts = Array.isArray(raw)
    ? raw.flatMap((entry) => String(entry).split(','))
    : String(raw).split(',');
  const cleaned = Array.from(
    new Set(parts.map((p) => p.trim().slice(0, 80)).filter(Boolean))
  ).slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseChannelsParam(raw: unknown): string[] | undefined {
  if (!raw) return undefined;
  const parts = Array.isArray(raw)
    ? raw.flatMap((entry) => String(entry).split(','))
    : String(raw).split(',');
  const cleaned = Array.from(
    new Set(parts.map((p) => normalizeInstagramHandle(p)).filter(Boolean))
  ).slice(0, 50);
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseSortBy(raw: unknown): ReelsFeedSortBy {
  const val = String(raw || '').trim().toLowerCase();
  if (!val || val === 'fresh_mix') return 'fresh_mix';
  if (val === 'views' || val === 'top_views') return 'views';
  if (val === 'posted_at' || val === 'newest') return 'posted_at';
  if (val === 'engagement_rate' || val === 'engagement') return 'engagement_rate';
  if (val === 'outlier_score' || val === 'highest_outlier') return 'outlier_score';
  return 'fresh_mix';
}

function parseFeedTab(rawTab: unknown, vaultOnlyRaw: unknown): ReelsFeedTab {
  const val = String(rawTab || '').trim().toLowerCase();
  if (val === 'vault' || vaultOnlyRaw === 'true' || vaultOnlyRaw === '1') return 'vault';
  if (val === 'tracked' || val === 'tracked_channels') return 'tracked';
  return 'all';
}

function classifyReelsRouteError(err: unknown): {
  status: number;
  error: string;
  code: string;
  keyExhausted?: boolean;
  rateLimited?: boolean;
} {
  if (err instanceof AllScrapeCreatorsKeysRateLimitedError) {
    return {
      status: 429,
      error: err.message,
      code: err.code,
      keyExhausted: false,
      rateLimited: true,
    };
  }
  if (err instanceof AllIgProvidersExhaustedError) {
    return {
      status: 402,
      error: err.message,
      code: err.code,
      keyExhausted: true,
      rateLimited: false,
    };
  }
  if (err instanceof AllScrapeCreatorsKeysExhaustedError) {
    return {
      status: 402,
      error: err.message,
      code: err.code,
      keyExhausted: true,
      rateLimited: false,
    };
  }
  if (err instanceof ScrapeCreatorsNotConfiguredError) {
    return {
      status: 503,
      error: err.message,
      code: err.code,
      keyExhausted: false,
      rateLimited: false,
    };
  }
  const raw = err instanceof Error ? err.message : String(err || 'Unexpected server error.');
  const lower = raw.toLowerCase();
  if (
    lower.includes('supabase_secret_key') ||
    lower.includes('scrapecreators_api_key') ||
    lower.includes('r2_access_key_id') ||
    lower.includes('not configured')
  ) {
    return { status: 503, error: raw, code: 'REELS_BACKEND_UNCONFIGURED' };
  }
  if (
    lower.includes('invalid instagram') ||
    lower.includes('could not find a valid instagram') ||
    lower.includes('provide a valid') ||
    lower.includes('only valid https://instagram.com/share')
  ) {
    return { status: 400, error: raw, code: 'INVALID_INPUT' };
  }
  if (lower.includes('scrapecreators') && lower.includes('429')) {
    return {
      status: 429,
      error: 'ScrapeCreators rate limit reached. Please wait a moment and try again.',
      code: 'RATE_LIMITED',
      rateLimited: true,
    };
  }
  if (lower.includes('r2 mp4 upload failed') || lower.includes('could not download instagram mp4')) {
    return {
      status: 502,
      error: raw.slice(0, 320),
      code: 'R2_MEDIA_MIRROR_FAILED',
    };
  }
  return {
    status: 500,
    error: raw.slice(0, 320),
    code: 'REELS_OPERATION_FAILED',
  };
}

export function createReelsFeedRouter(routerOpts?: {
  getSupabaseClient?: () => SupabaseClient | null;
  resolveThumbSourceImpl?: typeof resolveReelThumbSource;
  fetchThumbUpstreamImpl?: (url: string, timeoutMs: number) => Promise<{ response: globalThis.Response }>;
  creditStore?: CreditStore;
  now?: () => Date;
  serveVideoRadarV2FeedImpl?: typeof serveVideoRadarV2Feed;
  scoutNicheReelsImpl?: typeof scoutNicheReels;
  analyzeReelWithAiImpl?: typeof analyzeReelWithAi;
  getCachedReelAiBreakdownImpl?: typeof getCachedReelAiBreakdown;
  triggerBackgroundRadarScoutImpl?: typeof triggerBackgroundRadarScout;
  reelsServiceDeps?: ReelsServiceDependencies;
}) {
  const router = express.Router();
  const resolveSupabase = () =>
    routerOpts?.getSupabaseClient ? routerOpts.getSupabaseClient() : getSupabaseAdminClient();
  const resolveReelsServiceDeps = (): ReelsServiceDependencies | undefined => {
    if (routerOpts?.reelsServiceDeps) {
      return routerOpts.getSupabaseClient && !routerOpts.reelsServiceDeps.supabase
        ? { ...routerOpts.reelsServiceDeps, supabase: resolveSupabase() }
        : routerOpts.reelsServiceDeps;
    }
    return routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined;
  };
  const resolveCreditStore = () => routerOpts?.creditStore ?? getCreditStore();
  const serveFeedV2 = routerOpts?.serveVideoRadarV2FeedImpl ?? serveVideoRadarV2Feed;
  const runScoutNiche = routerOpts?.scoutNicheReelsImpl ?? scoutNicheReels;
  const runAnalyzeReel = routerOpts?.analyzeReelWithAiImpl ?? analyzeReelWithAi;
  const checkCachedReelBreakdown =
    routerOpts?.getCachedReelAiBreakdownImpl ?? getCachedReelAiBreakdown;
  const runTriggerBackgroundScout =
    routerOpts?.triggerBackgroundRadarScoutImpl ?? triggerBackgroundRadarScout;

  const resolveRadarTierContext = async (req: AuthRequest) => {
    const actor = resolveCreditActor(req);
    if (!actor.userId) {
      return {
        userId: '',
        email: null as string | null,
        planTier: 'free' as const,
        storedPlanTier: 'free' as const,
        isReverseTrial: false,
        isUnlimitedOwner: false,
      };
    }
    const wallet = await getUserWallet({
      userId: actor.userId,
      email: actor.email,
      accountCreatedAt: actor.accountCreatedAt,
      now: routerOpts?.now ? routerOpts.now() : undefined,
      store: resolveCreditStore(),
    });
    const isUnlimitedOwner =
      wallet.isUnlimitedOwner || isOwnerUnlimitedEmail(actor.email);
    const effectiveTier = wallet.effectivePlanTier ?? wallet.planTier;
    return {
      userId: actor.userId,
      email: actor.email,
      planTier: effectiveTier,
      storedPlanTier: wallet.planTier,
      isReverseTrial: Boolean(wallet.isReverseTrial),
      isUnlimitedOwner,
    };
  };

  const FREE_STARTER_BATCH_CAP = 12;
  const starterMonthlyEurLabel = `€${Math.round(PLAN_CATALOG.starter.monthlyPriceCents / 100)}`;
  const FREE_TIER_VIDEORADAR_LOCKED_MESSAGE = `Your Free account includes a 12-video starter batch. Upgrade to Starter (${starterMonthlyEurLabel}/mo) for unlimited VideoRadar batches and fresh niche pulls.`;

  const sendFreeTierVideoRadarLocked = (res: Response) =>
    res.status(403).json({
      error: 'PLAN_UPGRADE_REQUIRED',
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredPlan: 'starter',
      feature: 'videoradar_fresh_pulls',
      message: FREE_TIER_VIDEORADAR_LOCKED_MESSAGE,
    });

  const assertPaidForManualRadarPull = (ctx: { planTier: string; isUnlimitedOwner: boolean }) => {
    if (ctx.planTier === 'free' && !ctx.isUnlimitedOwner) {
      throw new PlanUpgradeRequiredError({
        code: 'PLAN_UPGRADE_REQUIRED',
        feature: 'radar_manual_pull',
        requiredPlan: 'starter',
        message: 'Upgrade to Starter to pull live fresh niche waves.',
      });
    }
  };

  /**
   * GET /api/reels/health
   * Verifies Supabase connectivity, R2 configuration, and ScrapeCreators configuration in one call.
   * Never exposes secret values.
   */
  router.get(
    '/api/reels/health',
    requireVerifiedUserOrGuest,
    async (_req: AuthRequest, res: Response) => {
      try {
        await ensureScrapeCreatorsPoolSynced();
        const health = await checkReelsServiceHealth();
        const doppler = getDopplerStatus();
        return res.json({
          ...health,
          doppler: {
            status: doppler.status,
            loaded_count: doppler.loadedCount,
          },
          scrapeCreatorsTelemetry: getScrapeCreatorsTelemetrySnapshot(),
          igProviders: getProviderHealthSnapshot(),
        });
      } catch (err) {
        const r2Cfg = getR2Config();
        const doppler = getDopplerStatus();
        const pool = getScrapeCreatorsPoolSummary();
        const igSnap = getProviderHealthSnapshot();
        const igConfigured = igSnap.providers.some((p) => p.configured);
        const igHealthy = igSnap.providers.some((p) => p.configured && p.state === 'healthy');
        return res.json({
          supabaseOk: false,
          r2Ok: false,
          r2Mode: r2Cfg.mode,
          r2Bucket: r2Cfg.bucketName,
          r2Error: err instanceof Error ? err.message : 'Health check failed.',
          r2Configured: r2Cfg.configured,
          scrapeCreatorsConfigured: igConfigured || hasAnyScrapeCreatorsKey(),
          scrapeCreatorsOk:
            igHealthy ||
            (pool.totalKeys > 0 && (pool.activeKeys > 0 || pool.rateLimitedKeys > 0)),
          scrapeCreatorsPool: pool,
          igProviders: igSnap,
          doppler: {
            status: doppler.status,
            loaded_count: doppler.loadedCount,
          },
        });
      }
    }
  );

  /**
   * POST /api/system/scrapecreators/sync-keys
   * Forces an immediate read-only Doppler re-poll for ScrapeCreators keys, resets exhausted cooldowns
   * by default, and returns the strictly masked pool summary (zero raw keys).
   */
  router.post(
    '/api/system/scrapecreators/sync-keys',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const resetExhausted =
          req.body && typeof req.body === 'object' && 'resetExhausted' in req.body
            ? Boolean((req.body as Record<string, unknown>).resetExhausted)
            : true;
        const result = await syncScrapeCreatorsKeysFromDoppler({
          force: true,
          resetExhausted,
        });
        await refreshIgProviderKeysFromDoppler().catch(() => {
          resetProviderCircuitBreakers();
        });
        return res.json({
          ok: true,
          syncedFromDoppler: result.syncedFromDoppler,
          addedCount: result.addedCount,
          prunedCount: result.prunedCount,
          resetCount: result.resetCount,
          error: result.error,
          totalKeys: result.summary.totalKeys,
          activeKeys: result.summary.activeKeys,
          exhaustedKeys: result.summary.exhaustedKeys,
          coolingDownKeys: result.summary.coolingDownKeys,
          prunedDeadKeysCount: result.summary.prunedDeadKeysCount,
          recentlyPrunedKeys: result.summary.recentlyPrunedKeys,
          dopplerWriteWarning: result.summary.dopplerWriteWarning,
          matchedEnvVarNames: result.summary.matchedEnvVarNames,
          dopplerSync: result.summary.dopplerSync,
          scrapeCreatorsOk:
            result.summary.totalKeys > 0 &&
            (result.summary.activeKeys > 0 || result.summary.rateLimitedKeys > 0),
          scrapeCreatorsPool: result.summary,
          igProviders: getProviderHealthSnapshot(),
        });
      } catch (err) {
        const pool = getScrapeCreatorsPoolSummary();
        return res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to sync ScrapeCreators keys.',
          totalKeys: pool.totalKeys,
          activeKeys: pool.activeKeys,
          exhaustedKeys: pool.exhaustedKeys,
          coolingDownKeys: pool.coolingDownKeys,
          prunedDeadKeysCount: pool.prunedDeadKeysCount,
          recentlyPrunedKeys: pool.recentlyPrunedKeys,
          dopplerWriteWarning: pool.dopplerWriteWarning,
          matchedEnvVarNames: pool.matchedEnvVarNames,
          dopplerSync: pool.dopplerSync,
          scrapeCreatorsPool: pool,
        });
      }
    }
  );

  /**
   * GET /api/system/ig-providers/health
   * Admin readout for unified Instagram provider router (ShortVidAPI + Herascrape + ScrapeCreators).
   * Supports `?includeBalance=1` to include live $0 Herascrape balance lookup.
   */
  router.get(
    '/api/system/ig-providers/health',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const includeBalance = String(req.query?.includeBalance ?? '') === '1';
        const snapshot = includeBalance
          ? await getProviderHealthSnapshotWithBalances()
          : getProviderHealthSnapshot();
        return res.json({ ok: true, ...snapshot });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to inspect IG provider health.',
        });
      }
    }
  );

  /**
   * GET /api/system/vault-stats
   * Admin-only exact Supabase counts (`head: true, count: 'exact'`) for shared Vault Growth telemetry.
   */
  router.get(
    '/api/system/vault-stats',
    requireVerifiedAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const stats = await getGlobalVaultGrowthStats();
        return res.json({ ok: true, ...stats });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to load Vault growth stats.',
        });
      }
    }
  );

  /**
   * POST /api/system/scrapecreators/check-keys
   * Syncs Doppler (if configured) and probes EVERY key in the pool (including exhausted keys)
   * against ScrapeCreators' credit-balance endpoint so refilled/replaced keys recover cleanly.
   */
  router.post(
    '/api/system/scrapecreators/check-keys',
    requireVerifiedAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const result = await checkAllScrapeCreatorsKeys();
        return res.json({
          ok: true,
          syncedFromDoppler: result.syncedFromDoppler,
          addedCount: result.addedCount,
          prunedCount: result.prunedCount,
          resetCount: result.resetCount,
          error: result.error,
          totalKeys: result.summary.totalKeys,
          activeKeys: result.summary.activeKeys,
          exhaustedKeys: result.summary.exhaustedKeys,
          coolingDownKeys: result.summary.coolingDownKeys,
          prunedDeadKeysCount: result.summary.prunedDeadKeysCount,
          recentlyPrunedKeys: result.summary.recentlyPrunedKeys,
          dopplerWriteWarning: result.summary.dopplerWriteWarning,
          matchedEnvVarNames: result.summary.matchedEnvVarNames,
          dopplerSync: result.summary.dopplerSync,
          scrapeCreatorsOk:
            result.summary.totalKeys > 0 &&
            (result.summary.activeKeys > 0 || result.summary.rateLimitedKeys > 0),
          scrapeCreatorsPool: result.summary,
        });
      } catch (err) {
        const pool = getScrapeCreatorsPoolSummary();
        return res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to verify ScrapeCreators keys.',
          totalKeys: pool.totalKeys,
          activeKeys: pool.activeKeys,
          exhaustedKeys: pool.exhaustedKeys,
          coolingDownKeys: pool.coolingDownKeys,
          prunedDeadKeysCount: pool.prunedDeadKeysCount,
          recentlyPrunedKeys: pool.recentlyPrunedKeys,
          dopplerWriteWarning: pool.dopplerWriteWarning,
          matchedEnvVarNames: pool.matchedEnvVarNames,
          dopplerSync: pool.dopplerSync,
          scrapeCreatorsPool: pool,
        });
      }
    }
  );

  /**
   * POST /api/system/scrapecreators/prune-dead-keys
   * Syncs Doppler, probes every ScrapeCreators key via credit-balance, evicts any confirmed dead
   * keys (0 credits, 401/402/403) from memory, and deletes/strips ONLY allowlisted ScrapeCreators
   * key secrets in Doppler.
   */
  router.post(
    '/api/system/scrapecreators/prune-dead-keys',
    requireVerifiedAdmin,
    async (_req: AuthRequest, res: Response) => {
      try {
        const result = await pruneDeadScrapeCreatorsKeys();
        return res.json({
          ok: true,
          syncedFromDoppler: result.syncedFromDoppler,
          addedCount: result.addedCount,
          prunedCount: result.prunedCount,
          prunedDeadCount: result.prunedDeadCount ?? 0,
          dopplerDeletedCount: result.dopplerDeletedCount ?? 0,
          resetCount: result.resetCount,
          error: result.error,
          totalKeys: result.summary.totalKeys,
          activeKeys: result.summary.activeKeys,
          exhaustedKeys: result.summary.exhaustedKeys,
          coolingDownKeys: result.summary.coolingDownKeys,
          prunedDeadKeysCount: result.summary.prunedDeadKeysCount,
          recentlyPrunedKeys: result.summary.recentlyPrunedKeys,
          dopplerWriteWarning: result.summary.dopplerWriteWarning,
          matchedEnvVarNames: result.summary.matchedEnvVarNames,
          dopplerSync: result.summary.dopplerSync,
          scrapeCreatorsOk:
            result.summary.totalKeys > 0 &&
            (result.summary.activeKeys > 0 || result.summary.rateLimitedKeys > 0),
          scrapeCreatorsPool: result.summary,
        });
      } catch (err) {
        const pool = getScrapeCreatorsPoolSummary();
        return res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to prune dead ScrapeCreators keys.',
          totalKeys: pool.totalKeys,
          activeKeys: pool.activeKeys,
          exhaustedKeys: pool.exhaustedKeys,
          coolingDownKeys: pool.coolingDownKeys,
          prunedDeadKeysCount: pool.prunedDeadKeysCount,
          recentlyPrunedKeys: pool.recentlyPrunedKeys,
          dopplerWriteWarning: pool.dopplerWriteWarning,
          matchedEnvVarNames: pool.matchedEnvVarNames,
          dopplerSync: pool.dopplerSync,
          scrapeCreatorsPool: pool,
        });
      }
    }
  );

  /**
   * GET /api/reels/status (legacy alias alongside /api/reels/health)
   */
  router.get('/api/reels/status', requireVerifiedUserOrGuest, async (_req: AuthRequest, res: Response) => {
    await ensureScrapeCreatorsPoolSynced();
    const supabaseCfg = getSupabaseConfig();
    const r2Cfg = getR2Config();
    const igSnap = getProviderHealthSnapshot();
    const igConfigured = igSnap.providers.some((p) => p.configured);
    const igHealthy = igSnap.providers.some((p) => p.configured && p.state === 'healthy');
    const scrapeConfigured = igConfigured || hasAnyScrapeCreatorsKey();
    const pool = getScrapeCreatorsPoolSummary();
    const scHealthy = pool.totalKeys > 0 && (pool.activeKeys > 0 || pool.rateLimitedKeys > 0);
    return res.json({
      supabaseConfigured: supabaseCfg.configured,
      scrapeCreatorsConfigured: scrapeConfigured,
      scrapeCreatorsOk: igHealthy || scHealthy,
      totalKeys: pool.totalKeys,
      activeKeys: pool.activeKeys,
      exhaustedKeys: pool.exhaustedKeys,
      coolingDownKeys: pool.coolingDownKeys,
      prunedDeadKeysCount: pool.prunedDeadKeysCount,
      recentlyPrunedKeys: pool.recentlyPrunedKeys,
      dopplerWriteWarning: pool.dopplerWriteWarning,
      matchedEnvVarNames: pool.matchedEnvVarNames,
      dopplerSync: pool.dopplerSync,
      scrapeCreatorsPool: pool,
      igProviders: igSnap,
      r2Configured: r2Cfg.configured,
      ready:
        supabaseCfg.configured &&
        scrapeConfigured &&
        (igHealthy || pool.activeKeys > 0) &&
        r2Cfg.configured,
    });
  });

  /**
   * GET /api/reels/creators
   * Lists tracked creators in `public.global_creators`, annotated with the signed-in user's `is_tracked` flag.
   */
  router.get(
    '/api/reels/creators',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const parsedLimit = Number(req.query.limit);
        const limit = Number.isFinite(parsedLimit)
          ? Math.max(1, Math.min(100, Math.round(parsedLimit)))
          : 30;
        const parsedOffset = Number(req.query.offset);
        const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.round(parsedOffset)) : 0;
        const includeEmpty = req.query.includeEmpty === '1' || req.query.includeEmpty === 'true';
        const creators = await listTrackedCreators(userId, undefined, {
          limit,
          offset,
          includeEmpty,
        });
        return res.json({
          creators,
          limit,
          offset,
          hasMore: creators.length === limit,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/reels/outlier-winner
   * Returns the top Outlier Winner Reel from Supabase `global_reels` for the Home Dashboard banner,
   * prioritizing the user's own synced Instagram handle -> Vault -> Tracked channels -> Global top winner.
   */
  router.get(
    '/api/reels/outlier-winner',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const ownHandle =
          typeof req.query.ownHandle === 'string' ? req.query.ownHandle.slice(0, 120) : undefined;
        const result = await getDashboardOutlierWinner({ userId, ownHandle });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/reels/feed
   * Instant multi-filtered read-through query against `public.global_reels` (0 API credits).
   * Resolves `tab=tracked` and `tab=vault` directly on the server from Supabase per-user tables.
   */
  router.get('/api/reels/feed', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    const routeStartPerf = performance.now();
    try {
      const q = req.query;
      const userId = getAuthenticatedUserId(req);
      const profileId =
        typeof q.profileId === 'string' && q.profileId.trim()
          ? q.profileId.trim().slice(0, 80)
          : 'default';
      const tab = parseFeedTab(q.tab, q.vaultOnly);
      const rawNiche =
        typeof q.nicheKey === 'string'
          ? q.nicheKey
          : typeof q.niche === 'string'
            ? q.niche
            : '';
      const nicheKey = normalizeNicheKey(rawNiche) || undefined;
      const primaryNiche =
        typeof q.primaryNiche === 'string' && q.primaryNiche.trim()
          ? q.primaryNiche.trim().slice(0, 120)
          : undefined;
      const secondaryNiches = parseStringListParam(q.secondaryNiches, 6);
      const targetAudience =
        typeof q.targetAudience === 'string' && q.targetAudience.trim()
          ? q.targetAudience.trim().slice(0, 300)
          : undefined;
      const nicheSignature =
        typeof q.nicheSignature === 'string' && q.nicheSignature.trim()
          ? q.nicheSignature.trim().slice(0, 120)
          : undefined;

      const perspectiveRaw = String(q.perspective || '').trim().toLowerCase();
      const perspective =
        perspectiveRaw === 'for_you'
          ? ('for_you' as const)
          : perspectiveRaw === 'discover'
            ? ('discover' as const)
            : undefined;
      const dnaKeywords =
        typeof q.dnaKeywords === 'string'
          ? q.dnaKeywords
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 16)
          : undefined;

      const videoFormat = normalizeVideoRadarFormat(q.format ?? q.videoFormat);

      const loadCreatorDna = async (): Promise<CreatorDnaRadarInput | null> => {
        const profile = userId ? await getUserProfile(userId).catch(() => null) : null;
        if (!profile && !primaryNiche && !secondaryNiches?.length && !dnaKeywords?.length) {
          return null;
        }
        return {
          primaryNiche: primaryNiche || profile?.niche || profile?.aiContext?.nicheLabel || undefined,
          secondaryNiches: [
            ...(secondaryNiches || []),
            ...(profile?.niches || []),
            ...(profile?.aiContext?.selectedNiches || []),
          ],
          subNiches: [
            ...(profile?.customNiches || []),
            ...(profile?.aiContext?.customNiches || []),
          ],
          occupationsSkills: profile?.occupationsSkills || [],
          businessModels: [
            ...(profile?.businessModels || []),
            ...(profile?.businessType ? [profile.businessType] : []),
          ],
          coreOffers: [
            ...(profile?.brandIdentity?.coreOffers
              ? profile.brandIdentity.coreOffers.split(/[,;/\n]+/).map((s) => s.trim()).filter(Boolean)
              : []),
            ...(profile?.brandVoiceStyle?.coreOffer ? [profile.brandVoiceStyle.coreOffer] : []),
          ],
          brandVoices: [
            ...(profile?.brandVoices || []),
            ...(profile?.aiContext?.brandVoices || []),
            ...(profile?.brandVoiceStyle?.toneAttributes || []),
          ],
          toneOfVoice: profile?.brandIdentity?.toneOfVoice || undefined,
          visualVibe:
            profile?.brandIdentity?.visualVibe ||
            profile?.aiContext?.visualFramingGuidance ||
            undefined,
          targetAudience:
            targetAudience ||
            profile?.brandIdentity?.targetAudience ||
            profile?.brandVoiceStyle?.targetAudience ||
            undefined,
          primaryGrowthObjective: profile?.primaryGrowthObjective || undefined,
          interestTags: dnaKeywords || [],
          contentPillars: [
            ...(profile?.viralVideoInsights?.winningTopics || []),
            ...(profile?.aiContext?.audienceTriggers || []),
          ],
        };
      };

      const [targetLanguage, creatorDna] = await Promise.all([
        resolveRequestTargetLanguage(q.language ?? q.targetLanguage, userId, profileId),
        loadCreatorDna(),
      ]);

      const radarTierCtx = await resolveRadarTierContext(req);
      const isFreeDiscoveryRestricted =
        tab === 'all' && radarTierCtx.planTier === 'free' && !radarTierCtx.isUnlimitedOwner;
      const requestedLimit = parseOptionalNumber(q.limit, { min: 1, max: 200 });
      const requestedOffset = parseOptionalNumber(q.offset, { min: 0, max: 10_000 });

      const params: ReelsFeedQueryParams = {
        userId,
        profileId,
        nicheSignature,
        primaryNiche,
        secondaryNiches,
        targetAudience,
        bypassForYouCache:
          q.bypassForYouCache === 'true' ||
          q.bypassForYouCache === '1' ||
          q.force === '1',
        tab,
        perspective,
        videoFormat,
        creatorDna,
        nicheKey,
        dnaKeywords,
        includeAllNiches:
          q.includeAllNiches === 'true' || q.includeAllNiches === '1' || perspective === 'discover',
        channels: parseChannelsParam(q.channels),
        minOutlier: parseOptionalNumber(q.minOutlier, { min: 0, max: 10000 }),
        maxOutlier: parseOptionalNumber(q.maxOutlier, { min: 0, max: 10000 }),
        minViews:
          String(q.minViews || '')
            .trim()
            .toLowerCase() === 'all'
            ? 0
            : parseOptionalNumber(q.minViews, { min: 0, max: 10_000_000_000 }),
        maxViews: parseOptionalNumber(q.maxViews, { min: 0, max: 10_000_000_000 }),
        minEngagement: parseOptionalNumber(q.minEngagement, { min: 0, max: 100 }),
        maxEngagement: parseOptionalNumber(q.maxEngagement, { min: 0, max: 100 }),
        postedWithinDays: parseOptionalNumber(q.postedWithinDays, { min: 1, max: 3650 }),
        keyword: typeof q.keyword === 'string' ? q.keyword.slice(0, 120) : undefined,
        sortBy: parseSortBy(q.sort ?? q.sortBy),
        seed: typeof q.seed === 'string' ? q.seed.trim().slice(0, 80) : undefined,
        allowBackgroundUnseenRotation: isFreeDiscoveryRestricted ? false : true,
        vaultOnly: tab === 'vault',
        targetLanguage,
        limit: isFreeDiscoveryRestricted
          ? Math.min(requestedLimit ?? FREE_STARTER_BATCH_CAP, FREE_STARTER_BATCH_CAP)
          : requestedLimit,
        offset: isFreeDiscoveryRestricted ? 0 : requestedOffset,
      };

      const result = await queryReelsFeed(params);
      const responseReels =
        isFreeDiscoveryRestricted && Array.isArray(result.reels)
          ? result.reels.slice(0, FREE_STARTER_BATCH_CAP)
          : result.reels;
      if (isFreeDiscoveryRestricted) {
        res.setHeader('X-Credits-Deducted', '0');
        res.setHeader('X-Plan-Tier', radarTierCtx.planTier);
      }
      const timings = finalizeVideoRadarTimings(result.timings, routeStartPerf, 'cache_instant');
      logVideoRadarFeedTiming('GET', '/api/reels/feed', timings, Array.isArray(responseReels) ? responseReels.length : 0);
      return res.json({
        ...result,
        reels: responseReels,
        ...(isFreeDiscoveryRestricted
          ? {
              total: Array.isArray(responseReels) ? responseReels.length : 0,
              total_matching: Array.isArray(responseReels) ? responseReels.length : 0,
              totalMatchingCount: Array.isArray(responseReels) ? responseReels.length : 0,
              hasMore: false,
              has_more_local: false,
              hasMoreInDb: false,
              starterBatchCap: FREE_STARTER_BATCH_CAP,
              liveScoutLocked: true,
              starterBatchLocked: true,
              planTier: 'free' as const,
            }
          : {}),
        timings,
      });
    } catch (err) {
      const { status, error, code } = classifyReelsRouteError(err);
      return res.status(status).json({ error, code });
    }
  });

  /**
   * POST /api/reels/feed
   * Fresh-First Page 1 discovery feed for `For You` and `Discover`:
   * - Accepts full `excludeIds` (up to 1,000 normalized video IDs/URLs) in JSON body (never URL-truncated).
   * - Enforces hard <=20% DB cap (>=80-90% genuinely fresh brand-new live reels in Slots #1..#3).
   * - Hard-excludes seen IDs across refreshes, tabs & accounts, and enforces strict Discover Non-DNA.
   * - Returns verifiable `composition` + `timings` diagnostics.
   */
  router.post(
    '/api/reels/feed',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const routeStartPerf = performance.now();
      try {
        const userId = getAuthenticatedUserId(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const perspectiveRaw = String(body.perspective || '').trim().toLowerCase();
        const perspective: 'for_you' | 'discover' =
          perspectiveRaw === 'discover' ? 'discover' : 'for_you';
        const videoFormat = normalizeVideoRadarFormat(
          body.format ?? body.videoFormat ?? body.video_format
        );
        const rawNicheLabel =
          typeof body.nicheLabel === 'string'
            ? body.nicheLabel.trim().slice(0, 120)
            : typeof body.niche === 'string'
              ? body.niche.trim().slice(0, 120)
              : undefined;
        const primaryNiche =
          typeof body.primaryNiche === 'string' && body.primaryNiche.trim()
            ? body.primaryNiche.trim().slice(0, 120)
            : undefined;
        const nicheKey =
          normalizeNicheKey(
            typeof body.nicheKey === 'string' ? body.nicheKey : rawNicheLabel || primaryNiche || ''
          ) || undefined;
        const secondaryNiches = parseStringListParam(body.secondaryNiches, 6);
        const targetAudience =
          typeof body.targetAudience === 'string' && body.targetAudience.trim()
            ? body.targetAudience.trim().slice(0, 300)
            : undefined;
        const dnaKeywords = parseStringListParam(body.dnaKeywords, 16);
        const nicheSignature =
          typeof body.nicheSignature === 'string' && body.nicheSignature.trim()
            ? body.nicheSignature.trim().slice(0, 120)
            : undefined;
        const bodyDna =
          body.creatorDna && typeof body.creatorDna === 'object'
            ? (body.creatorDna as CreatorDnaRadarInput)
            : null;

        const reqUiLanguage = getRequestUiLanguage(req);
        const explicitLanguageModeRaw =
          typeof body.languageMode === 'string'
            ? body.languageMode
            : typeof body.language_mode === 'string'
              ? body.language_mode
              : undefined;
        const requestedLocalShare = parseOptionalNumber(
          body.localShareTarget ?? body.local_share_target,
          { min: 0.15, max: 0.6 }
        );
        const explicitLangBody = body.language ?? body.targetLanguage;
        const resolvedLangConfig = resolveDefaultRadarLanguageConfig({
          uiLanguage: reqUiLanguage,
          explicitLanguageMode: explicitLanguageModeRaw,
          explicitTargetLanguage:
            typeof explicitLangBody === 'string' && explicitLangBody.trim()
              ? explicitLangBody
              : undefined,
          localShareTarget: requestedLocalShare,
        });
        const [resolvedTargetLanguage, userProfile] = await Promise.all([
          explicitLangBody || explicitLanguageModeRaw || reqUiLanguage !== 'en'
            ? Promise.resolve(resolvedLangConfig.targetLocalLanguage)
            : resolveRequestTargetLanguage(explicitLangBody, userId, profileId),
          userId ? getUserProfile(userId).catch(() => null) : Promise.resolve(null),
        ]);
        const targetLanguage = resolvedTargetLanguage;
        const effectiveLanguageMode: VideoRadarLanguageMode = resolvedLangConfig.languageMode;
        const effectiveLocalShareTarget = resolvedLangConfig.localShareTarget;

        const creatorPersona: CreatorOnCameraPersona = normalizeCreatorOnCameraPersona(
          body.creatorPersona ??
            body.creator_persona ??
            bodyDna?.creatorPersona ??
            (userProfile as { creatorPersona?: unknown } | null)?.creatorPersona
        );
        const tunedEnabled =
          typeof body.memoryEnabled === 'boolean'
            ? body.memoryEnabled
            : typeof body.memory_enabled === 'boolean'
              ? body.memory_enabled
              : typeof body.tunedEnabled === 'boolean'
                ? body.tunedEnabled
                : typeof body.tuned_enabled === 'boolean'
                  ? body.tuned_enabled
                  : undefined;
        const explicitGearFormat =
          (typeof bodyDna?.gearFormat === 'string' && bodyDna.gearFormat.trim()) ||
          (typeof body.gearFormat === 'string' && body.gearFormat.trim()) ||
          (typeof body.gear_format === 'string' && body.gear_format.trim()) ||
          undefined;
        // Never leak root userProfile niches/offers into an explicit secondary profile request
        const hasExplicitProfileDna = Boolean(
          bodyDna &&
            (bodyDna.primaryNiche ||
              (Array.isArray(bodyDna.secondaryNiches) && bodyDna.secondaryNiches.length > 0) ||
              (Array.isArray(bodyDna.contentPillars) && bodyDna.contentPillars.length > 0))
        );
        const legacyProfile =
          !hasExplicitProfileDna && (!profileId || profileId === 'default') ? userProfile : null;

        const creatorDna: CreatorDnaRadarInput | null =
          legacyProfile || bodyDna || primaryNiche || secondaryNiches?.length || dnaKeywords?.length
            ? {
                primaryNiche:
                  bodyDna?.primaryNiche ||
                  primaryNiche ||
                  rawNicheLabel ||
                  legacyProfile?.niche ||
                  legacyProfile?.aiContext?.nicheLabel ||
                  undefined,
                secondaryNiches: [
                  ...(bodyDna?.secondaryNiches || []),
                  ...(secondaryNiches || []),
                  ...(legacyProfile?.niches || []),
                  ...(legacyProfile?.aiContext?.selectedNiches || []),
                ],
                subNiches: [
                  ...(bodyDna?.subNiches || []),
                  ...(legacyProfile?.customNiches || []),
                  ...(legacyProfile?.aiContext?.customNiches || []),
                ],
                occupationsSkills: [
                  ...(bodyDna?.occupationsSkills || []),
                  ...(legacyProfile?.occupationsSkills || []),
                ],
                businessModels: [
                  ...(bodyDna?.businessModels || []),
                  ...(legacyProfile?.businessModels || []),
                  ...(legacyProfile?.businessType ? [legacyProfile.businessType] : []),
                ],
                coreOffers: [
                  ...(bodyDna?.coreOffers || []),
                  ...(legacyProfile?.brandIdentity?.coreOffers
                    ? legacyProfile.brandIdentity.coreOffers.split(/[,;/\n]+/).map((s) => s.trim()).filter(Boolean)
                    : []),
                  ...(legacyProfile?.brandVoiceStyle?.coreOffer
                    ? [legacyProfile.brandVoiceStyle.coreOffer]
                    : []),
                ],
                brandVoices: [
                  ...(bodyDna?.brandVoices || []),
                  ...(legacyProfile?.brandVoices || []),
                  ...(legacyProfile?.aiContext?.brandVoices || []),
                  ...(legacyProfile?.brandVoiceStyle?.toneAttributes || []),
                ],
                toneOfVoice:
                  bodyDna?.toneOfVoice || legacyProfile?.brandIdentity?.toneOfVoice || undefined,
                visualVibe:
                  bodyDna?.visualVibe ||
                  legacyProfile?.brandIdentity?.visualVibe ||
                  legacyProfile?.aiContext?.visualFramingGuidance ||
                  undefined,
                gearFormat: explicitGearFormat,
                creatorPersona,
                targetAudience:
                  bodyDna?.targetAudience ||
                  targetAudience ||
                  legacyProfile?.brandIdentity?.targetAudience ||
                  legacyProfile?.brandVoiceStyle?.targetAudience ||
                  undefined,
                primaryGrowthObjective:
                  bodyDna?.primaryGrowthObjective ||
                  legacyProfile?.primaryGrowthObjective ||
                  undefined,
                interestTags: [...(bodyDna?.interestTags || []), ...(dnaKeywords || [])],
                contentPillars: [
                  ...(bodyDna?.contentPillars || []),
                  ...(legacyProfile?.viralVideoInsights?.winningTopics || []),
                  ...(legacyProfile?.aiContext?.audienceTriggers || []),
                ],
              }
            : null;

        const sessionShownShortcodes = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.sessionShownShortcodes) ? body.sessionShownShortcodes : []),
            ...(Array.isArray(body.session_shown_shortcodes) ? body.session_shown_shortcodes : []),
            ...(Array.isArray(body.excludeShortcodes) ? body.excludeShortcodes : []),
            ...(Array.isArray(body.exclude_shortcodes) ? body.exclude_shortcodes : []),
            ...(Array.isArray(body.excludeIds) ? body.excludeIds : []),
          ],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const hiddenShortcodes = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.hiddenShortcodes) ? body.hiddenShortcodes : []),
            ...(Array.isArray(body.hidden_shortcodes) ? body.hidden_shortcodes : []),
          ],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const recentLocalSeenShortcodes = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.recentLocalSeenShortcodes)
              ? body.recentLocalSeenShortcodes
              : []),
            ...(Array.isArray(body.recent_local_seen_shortcodes)
              ? body.recent_local_seen_shortcodes
              : []),
          ],
          50
        );
        const excludeIds = sessionShownShortcodes;
        const excludeHandles = parseStringListParam(
          body.excludeHandles ?? body.exclude_handles,
          30
        );

        const isFreshPull = body.freshPull === true || body.fresh_pull === true;
        const isForceFresh = body.forceFresh === true || body.force_fresh === true;
        const isManualTrigger =
          body.trigger === 'manual' ||
          body.manualTrigger === true ||
          body.manual_trigger === true;
        const isExplicitPullFlag = body.explicitPull === true || body.explicit_pull === true;
        const isExplicitManualLivePull =
          isExplicitPullFlag || isManualTrigger || isFreshPull || isForceFresh;
        const explicitAllowLiveScout =
          body.allowLiveScout === true || body.allow_live_scout === true;
        const explicitDenyLiveScout =
          body.allowLiveScout === false || body.allow_live_scout === false;
        const isBackgroundPrefetch =
          body.backgroundPrefetch === true || body.background_prefetch === true;
        const radarTierCtx = await resolveRadarTierContext(req);
        const isFreeRestricted =
          radarTierCtx.planTier === 'free' && !radarTierCtx.isUnlimitedOwner;

        if (body.trigger === 'manual' && isFreeRestricted) {
          assertPaidForManualRadarPull(radarTierCtx);
        }

        // Strict ScrapeCreators Token Firewall:
        // Free tier is locked to a single cached starter batch (max 12, page 1, offset 0, 0 live calls).
        const effectiveAllowLiveScout =
          !isFreeRestricted && (isExplicitManualLivePull || explicitAllowLiveScout);
        const effectiveAllowColdStartScout =
          !isFreeRestricted &&
          !explicitDenyLiveScout &&
          !isBackgroundPrefetch &&
          !effectiveAllowLiveScout;
        const effectiveIsExplicitManualLivePull = !isFreeRestricted && isExplicitManualLivePull;

        const isBypassCooldown =
          !isFreeRestricted &&
          (body.bypassSearchCooldown === true ||
            body.bypass_search_cooldown === true ||
            effectiveIsExplicitManualLivePull);
        if (effectiveAllowLiveScout && (isFreshPull || isForceFresh || isExplicitPullFlag)) {
          await prepareScrapeCreatorsPoolForFreshPull().catch(() => undefined);
        } else if (
          (effectiveAllowLiveScout || effectiveAllowColdStartScout) &&
          !hasAnyIgProviderKey() &&
          !hasAnyScrapeCreatorsKey() &&
          resolveDopplerToken(process.env as Record<string, string | undefined>)
        ) {
          await Promise.allSettled([
            ensureScrapeCreatorsPoolSynced(),
            refreshIgProviderKeysFromDoppler(),
          ]);
        }

        const scope = resolveScopeFromBody(body);
        const rawMinViewsParam = body.minViews ?? body.min_views;
        const minViews =
          String(rawMinViewsParam ?? '')
            .trim()
            .toLowerCase() === 'all'
            ? 0
            : parseOptionalNumber(rawMinViewsParam, { min: 0, max: 10_000_000_000 }) ?? 0;

        const requestedBatchSize =
          parseOptionalNumber(body.batchSize ?? body.limit, { min: 6, max: 24 }) ??
          V2_DEFAULT_BATCH_SIZE;
        const effectivePage = isFreeRestricted
          ? 1
          : parseOptionalNumber(body.page, { min: 1, max: 11 }) ?? 1;
        const effectiveBatchSize = isFreeRestricted
          ? Math.min(requestedBatchSize, FREE_STARTER_BATCH_CAP)
          : requestedBatchSize;

        const executeFeedCall = () =>
          serveFeedV2(
            {
              userId,
              profileId,
              scope,
              formatFilter: videoFormat,
              creatorDna,
              primaryNiche: primaryNiche || rawNicheLabel,
              secondaryNiches,
              targetAudience,
              dnaKeywords,
              minViews,
              minOutlier: parseOptionalNumber(body.minOutlier ?? body.min_outlier, {
                min: 0,
                max: 1000,
              }),
              minEngagement: parseOptionalNumber(body.minEngagement ?? body.min_engagement, {
                min: 0,
                max: 100,
              }),
              postedWithinDays: parseOptionalNumber(body.postedWithinDays, { min: 1, max: 3650 }),
              keyword: typeof body.keyword === 'string' ? body.keyword.slice(0, 120) : undefined,
              sortBy: parseSortBy(body.sort ?? body.sortBy),
              page: effectivePage,
              batchSize: effectiveBatchSize,
              excludeIds: isFreeRestricted ? [] : excludeIds,
              sessionShownShortcodes: isFreeRestricted ? [] : sessionShownShortcodes,
              recentLocalSeenShortcodes: isFreeRestricted ? [] : recentLocalSeenShortcodes,
              hiddenShortcodes: isFreeRestricted ? [] : hiddenShortcodes,
              excludeHandles: isFreeRestricted ? [] : excludeHandles,
              freshPull: effectiveAllowLiveScout ? isFreshPull : false,
              forceFresh: effectiveAllowLiveScout ? isForceFresh : false,
              bypassSearchCooldown: effectiveAllowLiveScout ? isBypassCooldown : false,
              manualTrigger: effectiveAllowLiveScout ? isManualTrigger : false,
              explicitPull: effectiveAllowLiveScout ? effectiveIsExplicitManualLivePull : false,
              allowLiveScout: effectiveAllowLiveScout,
              allowColdStartScout: effectiveAllowColdStartScout,
              isFreeTierLocked: isFreeRestricted,
              ...(isFreeRestricted
                ? {
                    starterBatchCap: FREE_STARTER_BATCH_CAP,
                    allowGeneralEnglishFallback: true,
                  }
                : {}),
              deferSeenTracking:
                body.deferSeenTracking === true || body.defer_seen_tracking === true,
              backgroundPrefetch: isBackgroundPrefetch,
              sessionSeed:
                typeof body.sessionSeed === 'string'
                  ? body.sessionSeed.trim().slice(0, 80)
                  : typeof body.seed === 'string'
                    ? body.seed.trim().slice(0, 80)
                    : undefined,
              targetLanguage,
              languageMode: effectiveLanguageMode,
              localShareTarget: effectiveLocalShareTarget,
              creatorPersona,
              tunedEnabled,
            },
            routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined
          );

        const result =
          effectiveIsExplicitManualLivePull && radarTierCtx.userId
            ? (
                await withCredits(
                  req,
                  'radar_manual_pull',
                  async () => {
                    const out = await executeFeedCall();
                    return !Array.isArray(out.reels) || out.reels.length === 0
                      ? { ...out, usedFallback: true }
                      : out;
                  },
                  {
                    res,
                    store: resolveCreditStore(),
                    metadata: { route: 'POST /api/reels/feed', trigger: 'manual', scope },
                  }
                )
              ).result
            : await (async () => {
                res.setHeader('X-Credits-Deducted', '0');
                res.setHeader('X-Plan-Tier', radarTierCtx.planTier);
                return executeFeedCall();
              })();

        const cappedReels =
          isFreeRestricted && Array.isArray(result.reels)
            ? result.reels.slice(0, FREE_STARTER_BATCH_CAP)
            : result.reels;
        const timings = finalizeVideoRadarTimings(result.timings, routeStartPerf, result.timings.mode);
        logVideoRadarFeedTiming(
          'POST',
          '/api/reels/feed',
          timings,
          Array.isArray(cappedReels) ? cappedReels.length : 0,
          result.composition
        );
        return res.json({
          ...result,
          reels: cappedReels,
          ...(isFreeRestricted
            ? {
                hasMore: false,
                scoutingInProgress: false,
                starterBatchCap: FREE_STARTER_BATCH_CAP,
                liveScoutLocked: true,
                starterBatchLocked: true,
                planTier: 'free' as const,
              }
            : {}),
          timings,
        });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code, keyExhausted, rateLimited } = classifyReelsRouteError(err);
        return res.status(status).json({
          error,
          code,
          emptyReason: 'upstream_error',
          ...(keyExhausted ? { keyExhausted: true, keysExhausted: true } : {}),
          ...(rateLimited ? { rateLimited: true } : {}),
        });
      }
    }
  );

  /**
   * POST /api/reels/seen
   * Lightweight debounced seen-video tracker wired directly to `public.user_seen_videos`.
   * Triggered by frontend IntersectionObserver when a user actually views VideoRadar cards.
   */
  router.post(
    '/api/reels/seen',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const rawIds: unknown[] = [
          ...(Array.isArray(body.videoIds) ? body.videoIds : []),
          ...(Array.isArray(body.video_ids) ? body.video_ids : []),
          ...(Array.isArray(body.shortcodes) ? body.shortcodes : []),
          ...(typeof body.videoId === 'string' ? [body.videoId] : []),
          ...(typeof body.shortcode === 'string' ? [body.shortcode] : []),
        ];
        if (rawIds.length === 0) {
          return res.status(400).json({
            error: 'Provide a videoIds or shortcodes array.',
            code: 'INVALID_SEEN_PAYLOAD',
          });
        }
        const supabase = resolveSupabase();
        const result = await recordUserSeenVideoIds({
          userId,
          videoIds: rawIds.slice(0, 200),
          supabase,
          awaitDb: false,
        });
        return res.json({ ok: true, ...result });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/mark-seen
   * Viewport-verified seen tracker used by VideoRadar's persistent Session Queue.
   * Accepts `{ shortcodes: string[], profileId?: string }`, dedupes and caps at 50 per call,
   * and persists ONLY truly viewed or interacted reels into `public.user_seen_videos`.
   */
  router.post(
    '/api/reels/mark-seen',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const rawIds: unknown[] = [
          ...(Array.isArray(body.shortcodes) ? body.shortcodes : []),
          ...(Array.isArray(body.videoIds) ? body.videoIds : []),
          ...(Array.isArray(body.video_ids) ? body.video_ids : []),
        ];
        const shortcodes = normalizeExcludeVideoIds(rawIds, 50);
        if (shortcodes.length === 0) {
          return res.status(400).json({
            error: 'Provide a non-empty shortcodes array.',
            code: 'INVALID_MARK_SEEN_PAYLOAD',
          });
        }
        const supabase = resolveSupabase();
        const result = await recordUserSeenVideoIds({
          userId,
          videoIds: shortcodes,
          supabase,
          awaitDb: true,
        });
        return res.json({
          ok: true,
          markedCount: shortcodes.length,
          recordedCount: result.recordedCount,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/feedback
   * Records deterministic 5-axis VideoRadar taste feedback (`more_like_this` | `less_like_this` | `remove`),
   * strictly keyed to verified auth `userId` and active `profileId` (zero LLM/transcript calls).
   */
  router.post(
    '/api/reels/feedback',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const videoId =
          typeof body.videoId === 'string' && body.videoId.trim()
            ? body.videoId.trim().slice(0, 180)
            : typeof body.shortcode === 'string' && body.shortcode.trim()
              ? body.shortcode.trim().slice(0, 180)
              : '';
        if (!videoId) {
          return res.status(400).json({
            error: 'Provide a valid videoId or shortcode.',
            code: 'INVALID_VIDEO_ID',
          });
        }

        const rawSignal = typeof body.signal === 'string' ? body.signal.trim().toLowerCase() : '';
        if (
          rawSignal !== 'more_like_this' &&
          rawSignal !== 'less_like_this' &&
          rawSignal !== 'adapted' &&
          rawSignal !== 'remove'
        ) {
          return res.status(400).json({
            error:
              'Invalid feedback signal. Use "more_like_this", "less_like_this", "adapted", or "remove".',
            code: 'INVALID_FEEDBACK_SIGNAL',
          });
        }

        const profileId = normalizeTasteProfileId(body.profileId);
        const rawMeta =
          body.reelMetadata && typeof body.reelMetadata === 'object' && !Array.isArray(body.reelMetadata)
            ? (body.reelMetadata as Record<string, unknown>)
            : null;
        const cleanMeta: ReelTasteMetadataInput | null = rawMeta
          ? {
              shortcode: videoId,
              title: typeof rawMeta.title === 'string' ? rawMeta.title.slice(0, 240) : undefined,
              caption: typeof rawMeta.caption === 'string' ? rawMeta.caption.slice(0, 1200) : undefined,
              creator_handle:
                typeof rawMeta.creator_handle === 'string'
                  ? rawMeta.creator_handle.slice(0, 80)
                  : typeof rawMeta.creatorHandle === 'string'
                    ? rawMeta.creatorHandle.slice(0, 80)
                    : undefined,
              video_format:
                typeof rawMeta.video_format === 'string'
                  ? rawMeta.video_format.slice(0, 64)
                  : typeof rawMeta.videoFormat === 'string'
                    ? rawMeta.videoFormat.slice(0, 64)
                    : undefined,
              niche_clusters: parseStringListParam(rawMeta.niche_clusters, 8),
              niche_tags: parseStringListParam(rawMeta.niche_tags, 8),
              search_tags: parseStringListParam(rawMeta.search_tags, 14),
              trend_keywords: parseStringListParam(rawMeta.trend_keywords, 8),
              duration_sec: parseOptionalNumber(rawMeta.duration_sec ?? rawMeta.duration, {
                min: 1,
                max: 3600,
              }),
              presenter_persona:
                typeof rawMeta.presenter_persona === 'string'
                  ? rawMeta.presenter_persona.slice(0, 32)
                  : typeof rawMeta.presenterPersona === 'string'
                    ? rawMeta.presenterPersona.slice(0, 32)
                    : undefined,
            }
          : null;

        const supabase = resolveSupabase();
        const result = await recordRadarFeedback({
          userId,
          profileId,
          videoId,
          signal: rawSignal as RadarFeedbackSignal,
          reelMetadata: cleanMeta,
          supabase,
        });
        invalidateForYouFeedCache({ userId, profileId });
        const memoryView = buildFeedMemoryView(result.profile);

        return res.json({
          ok: true,
          videoId: result.videoId,
          signal: result.signal,
          activeSignal: result.activeSignal,
          ...memoryView,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/reels/taste
   * Returns current permanent VideoRadar Feed Memory state (niches, keywords, formats, creators,
   * suppressed/pinned lists, memoryEnabled toggle, and active likedVideoIds) for `(userId, profileId)`.
   */
  router.get(
    '/api/reels/taste',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const profileId = normalizeTasteProfileId(req.query.profileId);
        const supabase = resolveSupabase();
        const profile = await getRadarTasteProfile({ userId, profileId, supabase });
        const memoryView = buildFeedMemoryView(profile);
        return res.json({
          ok: true,
          ...memoryView,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * PATCH /api/reels/taste/item
   * Granular Feed Memory editor persisted in Supabase `user_radar_taste.taste_vector_json`:
   * - `{ action: 'remove', category: 'niche' | 'keyword' | 'format' | 'creator', value: string }`
   * - `{ action: 'add', category: 'niche' | 'keyword' | 'creator', value: string }`
   * - `{ action: 'toggle_enabled', enabled: boolean }`
   */
  router.patch(
    '/api/reels/taste/item',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId = normalizeTasteProfileId(body.profileId);
        const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
        if (action !== 'remove' && action !== 'add' && action !== 'toggle_enabled') {
          return res.status(400).json({
            error: 'Invalid action. Use "remove", "add", or "toggle_enabled".',
            code: 'INVALID_FEED_MEMORY_ACTION',
          });
        }

        let category: FeedMemoryCategory | undefined;
        let value: string | undefined;
        let enabled: boolean | undefined;

        if (action === 'toggle_enabled') {
          if (typeof body.enabled !== 'boolean') {
            return res.status(400).json({
              error: 'Provide a boolean "enabled" flag.',
              code: 'INVALID_FEED_MEMORY_ENABLED',
            });
          }
          enabled = body.enabled;
        } else {
          const rawCategory =
            typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
          const allowedCategories =
            action === 'add'
              ? ['niche', 'keyword', 'creator']
              : ['niche', 'keyword', 'format', 'creator'];
          if (!allowedCategories.includes(rawCategory)) {
            return res.status(400).json({
              error: `Invalid category for ${action}. Allowed: ${allowedCategories.join(', ')}.`,
              code: 'INVALID_FEED_MEMORY_CATEGORY',
            });
          }
          category = rawCategory as FeedMemoryCategory;
          value = typeof body.value === 'string' ? body.value.trim().slice(0, 80) : '';
          if (!value || value.length < 2) {
            return res.status(400).json({
              error: 'Provide a non-empty value (at least 2 characters).',
              code: 'INVALID_FEED_MEMORY_VALUE',
            });
          }
        }

        const supabase = resolveSupabase();
        const updatedProfile = await updateRadarFeedMemoryItem({
          userId,
          profileId,
          action: action as 'remove' | 'add' | 'toggle_enabled',
          category,
          value,
          enabled,
          supabase,
        });
        invalidateForYouFeedCache({ userId, profileId });
        const memoryView = buildFeedMemoryView(updatedProfile);
        return res.json({
          ok: true,
          ...memoryView,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update Feed Memory.';
        if (message.startsWith('Invalid') || message.startsWith('Enter a valid')) {
          return res.status(400).json({ error: message, code: 'INVALID_FEED_MEMORY_ITEM' });
        }
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/taste/reset
   * Clears all learned signals, pinned items, and suppressed items for `(userId, profileId)`.
   * NEVER clears `user_seen_videos` or affects other Creator Profiles.
   */
  router.post(
    '/api/reels/taste/reset',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId = normalizeTasteProfileId(body.profileId);
        const supabase = resolveSupabase();
        const resetProfile = await resetRadarTasteProfile({ userId, profileId, supabase });
        invalidateForYouFeedCache({ userId, profileId });
        const memoryView = buildFeedMemoryView(resetProfile);
        return res.json({
          ok: true,
          ...memoryView,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/impressions
   * Records batched Reel impressions ("viewed" | "played" | "skipped" | "saved") in
   * public.user_reel_impressions using the server-side Supabase service_role client.
   */
  router.post(
    '/api/reels/impressions',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        if (!Array.isArray(body.items)) {
          return res.status(400).json({
            error: 'Provide an items array of { shortcode, interaction }.',
            code: 'INVALID_IMPRESSIONS_PAYLOAD',
          });
        }
        const sanitizedItems = body.items
          .slice(0, 100)
          .map((entry) => {
            if (!entry || typeof entry !== 'object') return null;
            const rec = entry as Record<string, unknown>;
            const shortcode = typeof rec.shortcode === 'string' ? rec.shortcode.trim() : '';
            const interaction = normalizeReelInteraction(rec.interaction);
            if (!shortcode || !interaction) return null;
            return { shortcode, interaction };
          })
          .filter((x): x is { shortcode: string; interaction: NonNullable<ReturnType<typeof normalizeReelInteraction>> } => Boolean(x));

        const result = await recordReelImpressions({ userId, items: sanitizedItems });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/universal-search
   * Live-First (80–90% Live / 10–20% DB) 4-Lane Waterfall search across any topic, brand, @creator,
   * #hashtag, or audio link. Pulls up to 3 ScrapeCreators calls per request (`cache_max_age=7d`),
   * unless `localOnly: true` (0-credit preview while typing).
   */
  router.post(
    '/api/reels/universal-search',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const query = typeof body.query === 'string' ? body.query.trim().slice(0, 240) : '';
        if (!query) {
          return res.status(400).json({
            error: 'Provide a search query (topic, @creator, #hashtag, or audio link).',
            code: 'INVALID_SEARCH_QUERY',
          });
        }
        const scope: UniversalSearchScope = normalizeUniversalSearchScope(body.scope);
        const sort = parseSortBy(body.sort ?? body.sortBy);
        const seed = typeof body.seed === 'string' ? body.seed.trim().slice(0, 80) : undefined;
        const offset = parseOptionalNumber(body.offset, { min: 0, max: 10_000 }) ?? 0;
        const modeParam =
          typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : '';
        const previewOnly = body.previewOnly === true;
        const localOnly =
          body.localOnly === true || previewOnly || modeParam === 'local';
        const explicitDisableLive =
          body.force_live === false || body.live === false || modeParam === 'local';
        const liveFirst = !localOnly && !explicitDisableLive;
        const forceLive = body.force_live === true || body.live === true || liveFirst;
        const allowAutoLive = !localOnly && !explicitDisableLive;
        const minViews = parseOptionalNumber(body.min_views ?? body.minViews, {
          min: 0,
          max: 10_000_000_000,
        });
        const limit = parseOptionalNumber(body.limit, { min: 1, max: 48 }) ?? 20;
        const livePage = parseOptionalNumber(body.live_page ?? body.cursor, { min: 1, max: 11 });
        const cursor =
          typeof body.cursor === 'number' || typeof body.cursor === 'string' ? body.cursor : undefined;
        const excludeShortcodes = Array.isArray(body.exclude_shortcodes)
          ? body.exclude_shortcodes
              .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
              .map((c) => c.trim().slice(0, 48))
              .slice(0, 500)
          : undefined;
        const laneState =
          body.lane_state && typeof body.lane_state === 'object'
            ? (body.lane_state as UniversalSearchLaneState)
            : undefined;

        const targetLanguage = await resolveRequestTargetLanguage(
          body.language ?? body.targetLanguage,
          userId
        );

        const searchTierCtx = await resolveRadarTierContext(req);
        const isFreeSearchRestricted =
          searchTierCtx.planTier === 'free' && !searchTierCtx.isUnlimitedOwner;
        const isFreshPull = body.freshPull === true || body.fresh_pull === true;
        if (isFreeSearchRestricted && isFreshPull) {
          return sendFreeTierVideoRadarLocked(res);
        }
        const effectiveLocalOnly = isFreeSearchRestricted ? true : localOnly;
        const effectiveForceLive = isFreeSearchRestricted
          ? false
          : explicitDisableLive
            ? false
            : forceLive;
        const effectiveLiveFirst = isFreeSearchRestricted ? false : liveFirst;
        const effectiveAllowAutoLive = isFreeSearchRestricted ? false : allowAutoLive;

        if (!isFreeSearchRestricted && isFreshPull) {
          await prepareScrapeCreatorsPoolForFreshPull().catch(() => undefined);
        } else if (!effectiveLocalOnly && !hasAnyIgProviderKey() && !hasAnyScrapeCreatorsKey() && process.env.DOPPLER_TOKEN) {
          await Promise.allSettled([
            ensureScrapeCreatorsPoolSynced(),
            refreshIgProviderKeysFromDoppler(),
          ]);
        }

        const result = await runUniversalReelSearch({
          userId,
          query,
          scope,
          sort,
          seed,
          offset: isFreeSearchRestricted ? 0 : offset,
          live: effectiveForceLive,
          forceLive: effectiveForceLive,
          liveFirst: effectiveLiveFirst,
          localOnly: effectiveLocalOnly,
          previewOnly,
          autoLiveIfUnder8: effectiveAllowAutoLive,
          minViews,
          livePage: isFreeSearchRestricted ? 1 : livePage,
          cursor: isFreeSearchRestricted ? undefined : cursor,
          limit: isFreeSearchRestricted ? Math.min(limit, FREE_STARTER_BATCH_CAP) : limit,
          excludeShortcodes,
          laneState,
          targetLanguage,
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code, keyExhausted, rateLimited } = classifyReelsRouteError(err);
        return res.status(status).json({
          error,
          code,
          ...(keyExhausted ? { keyExhausted: true } : {}),
          ...(rateLimited ? { rateLimited: true } : {}),
        });
      }
    }
  );

  /**
   * POST /api/reels/creator-preview
   * Preview Reels for a matched creator from Universal Search (`<= 1` API call with cache_max_age=7d, or 0 if cached).
   */
  router.post(
    '/api/reels/creator-preview',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req) || 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const handle = normalizeInstagramHandle(typeof body.handle === 'string' ? body.handle : '');
        if (!handle) {
          return res.status(400).json({
            error: 'Provide a valid Instagram creator handle.',
            code: 'INVALID_HANDLE',
          });
        }
        const limit = parseOptionalNumber(body.limit, { min: 1, max: 24 });
        const result = await previewCreatorReels({ userId, handle, limit });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/load-more
   * Predictive API expansion for infinite scroll (Outcome 4):
   * Fetches the next unseen page of Reels from ScrapeCreators (pages 1..11 for niche search,
   * or next_max_id for tracked creators), mirrors covers in parallel batches of 6 via R2 Worker Bridge,
   * safe-merge-upserts into Supabase, and returns the newly saved Reels.
   */
  router.post(
    '/api/reels/load-more',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const routeStartPerf = performance.now();
      try {
        const earlyLoadMoreTierCtx = await resolveRadarTierContext(req);
        if (
          earlyLoadMoreTierCtx.planTier === 'free' &&
          !earlyLoadMoreTierCtx.isUnlimitedOwner
        ) {
          return sendFreeTierVideoRadarLocked(res);
        }
        const userId = getAuthenticatedUserId(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const tab = parseFeedTab(body.tab, body.vaultOnly);
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const nicheLabel =
          typeof body.nicheLabel === 'string'
            ? body.nicheLabel.trim().slice(0, 120)
            : typeof body.niche === 'string'
              ? body.niche.trim().slice(0, 120)
              : undefined;
        const primaryNiche =
          typeof body.primaryNiche === 'string' && body.primaryNiche.trim()
            ? body.primaryNiche.trim().slice(0, 120)
            : undefined;
        const nicheKey =
          normalizeNicheKey(
            typeof body.nicheKey === 'string' ? body.nicheKey : nicheLabel || primaryNiche || ''
          ) || undefined;
        const secondaryNiches = parseStringListParam(body.secondaryNiches, 6);
        const targetAudience =
          typeof body.targetAudience === 'string' && body.targetAudience.trim()
            ? body.targetAudience.trim().slice(0, 300)
            : undefined;
        const dnaKeywords = parseStringListParam(body.dnaKeywords, 16);
        const nicheSignature =
          typeof body.nicheSignature === 'string' && body.nicheSignature.trim()
            ? body.nicheSignature.trim().slice(0, 120)
            : undefined;
        const channels = parseChannelsParam(body.channels);
        const page = parseOptionalNumber(body.page, { min: 1, max: 20 }) ?? 2;
        const minViews =
          parseOptionalNumber(body.minViews, { min: 0, max: 10_000_000_000 }) ??
          DEFAULT_DISCOVERY_MIN_VIEWS;

        const perspectiveRaw = String(body.perspective || '').trim().toLowerCase();
        const perspective =
          perspectiveRaw === 'discover'
            ? ('discover' as const)
            : perspectiveRaw === 'for_you'
              ? ('for_you' as const)
              : undefined;
        const videoFormat = normalizeVideoRadarFormat(
          body.format ?? body.videoFormat ?? body.video_format
        );
        const bodyDna =
          body.creatorDna && typeof body.creatorDna === 'object'
            ? (body.creatorDna as CreatorDnaRadarInput)
            : null;

        const loadMoreUiLanguage = getRequestUiLanguage(req);
        const loadMoreExplicitModeRaw =
          typeof body.languageMode === 'string'
            ? body.languageMode
            : typeof body.language_mode === 'string'
              ? body.language_mode
              : undefined;
        const loadMoreLocalShare = parseOptionalNumber(
          body.localShareTarget ?? body.local_share_target,
          { min: 0.15, max: 0.6 }
        );
        const loadMoreExplicitLangBody = body.language ?? body.targetLanguage;
        const loadMoreLangConfig = resolveDefaultRadarLanguageConfig({
          uiLanguage: loadMoreUiLanguage,
          explicitLanguageMode: loadMoreExplicitModeRaw,
          explicitTargetLanguage:
            typeof loadMoreExplicitLangBody === 'string' && loadMoreExplicitLangBody.trim()
              ? loadMoreExplicitLangBody
              : undefined,
          localShareTarget: loadMoreLocalShare,
        });
        const [resolvedLoadMoreTargetLanguage, userProfile] = await Promise.all([
          loadMoreExplicitLangBody || loadMoreExplicitModeRaw || loadMoreUiLanguage !== 'en'
            ? Promise.resolve(loadMoreLangConfig.targetLocalLanguage)
            : resolveRequestTargetLanguage(loadMoreExplicitLangBody, userId, profileId),
          userId ? getUserProfile(userId).catch(() => null) : Promise.resolve(null),
        ]);
        const targetLanguage = resolvedLoadMoreTargetLanguage;
        const loadMoreLanguageMode: VideoRadarLanguageMode = loadMoreLangConfig.languageMode;
        const loadMoreLocalShareTarget = loadMoreLangConfig.localShareTarget;
        const creatorPersona: CreatorOnCameraPersona = normalizeCreatorOnCameraPersona(
          body.creatorPersona ??
            body.creator_persona ??
            bodyDna?.creatorPersona ??
            (userProfile as { creatorPersona?: unknown } | null)?.creatorPersona
        );
        const tunedEnabled =
          typeof body.memoryEnabled === 'boolean'
            ? body.memoryEnabled
            : typeof body.memory_enabled === 'boolean'
              ? body.memory_enabled
              : typeof body.tunedEnabled === 'boolean'
                ? body.tunedEnabled
                : typeof body.tuned_enabled === 'boolean'
                  ? body.tuned_enabled
                  : undefined;
        const explicitGearFormat =
          (typeof bodyDna?.gearFormat === 'string' && bodyDna.gearFormat.trim()) ||
          (typeof body.gearFormat === 'string' && body.gearFormat.trim()) ||
          (typeof body.gear_format === 'string' && body.gear_format.trim()) ||
          undefined;
        const hasExplicitProfileDna = Boolean(
          bodyDna &&
            (bodyDna.primaryNiche ||
              (Array.isArray(bodyDna.secondaryNiches) && bodyDna.secondaryNiches.length > 0) ||
              (Array.isArray(bodyDna.contentPillars) && bodyDna.contentPillars.length > 0))
        );
        const legacyProfile =
          !hasExplicitProfileDna && (!profileId || profileId === 'default') ? userProfile : null;
        const creatorDna: CreatorDnaRadarInput | null =
          legacyProfile || bodyDna || primaryNiche || secondaryNiches?.length || dnaKeywords?.length
            ? {
                primaryNiche:
                  bodyDna?.primaryNiche ||
                  primaryNiche ||
                  nicheLabel ||
                  legacyProfile?.niche ||
                  legacyProfile?.aiContext?.nicheLabel ||
                  undefined,
                secondaryNiches: [
                  ...(bodyDna?.secondaryNiches || []),
                  ...(secondaryNiches || []),
                  ...(legacyProfile?.niches || []),
                  ...(legacyProfile?.aiContext?.selectedNiches || []),
                ],
                subNiches: [
                  ...(bodyDna?.subNiches || []),
                  ...(legacyProfile?.customNiches || []),
                  ...(legacyProfile?.aiContext?.customNiches || []),
                ],
                occupationsSkills: [
                  ...(bodyDna?.occupationsSkills || []),
                  ...(legacyProfile?.occupationsSkills || []),
                ],
                businessModels: [
                  ...(bodyDna?.businessModels || []),
                  ...(legacyProfile?.businessModels || []),
                  ...(legacyProfile?.businessType ? [legacyProfile.businessType] : []),
                ],
                coreOffers: [
                  ...(bodyDna?.coreOffers || []),
                  ...(legacyProfile?.brandIdentity?.coreOffers
                    ? legacyProfile.brandIdentity.coreOffers.split(/[,;/\n]+/).map((s) => s.trim()).filter(Boolean)
                    : []),
                  ...(legacyProfile?.brandVoiceStyle?.coreOffer
                    ? [legacyProfile.brandVoiceStyle.coreOffer]
                    : []),
                ],
                brandVoices: [
                  ...(bodyDna?.brandVoices || []),
                  ...(legacyProfile?.brandVoices || []),
                  ...(legacyProfile?.aiContext?.brandVoices || []),
                  ...(legacyProfile?.brandVoiceStyle?.toneAttributes || []),
                ],
                toneOfVoice:
                  bodyDna?.toneOfVoice ||
                  legacyProfile?.brandIdentity?.toneOfVoice ||
                  undefined,
                visualVibe:
                  bodyDna?.visualVibe ||
                  legacyProfile?.brandIdentity?.visualVibe ||
                  legacyProfile?.aiContext?.visualFramingGuidance ||
                  undefined,
                gearFormat: explicitGearFormat,
                creatorPersona,
                targetAudience:
                  bodyDna?.targetAudience ||
                  targetAudience ||
                  legacyProfile?.brandIdentity?.targetAudience ||
                  legacyProfile?.brandVoiceStyle?.targetAudience ||
                  undefined,
                primaryGrowthObjective:
                  bodyDna?.primaryGrowthObjective ||
                  legacyProfile?.primaryGrowthObjective ||
                  undefined,
                interestTags: [...(bodyDna?.interestTags || []), ...(dnaKeywords || [])],
                contentPillars: [
                  ...(bodyDna?.contentPillars || []),
                  ...(legacyProfile?.viralVideoInsights?.winningTopics || []),
                  ...(legacyProfile?.aiContext?.audienceTriggers || []),
                ],
              }
            : null;

        const sessionShownShortcodes = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.sessionShownShortcodes) ? body.sessionShownShortcodes : []),
            ...(Array.isArray(body.session_shown_shortcodes) ? body.session_shown_shortcodes : []),
            ...(Array.isArray(body.excludeShortcodes) ? body.excludeShortcodes : []),
            ...(Array.isArray(body.exclude_shortcodes) ? body.exclude_shortcodes : []),
            ...(Array.isArray(body.excludeIds) ? body.excludeIds : []),
          ],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const hiddenShortcodes = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.hiddenShortcodes) ? body.hiddenShortcodes : []),
            ...(Array.isArray(body.hidden_shortcodes) ? body.hidden_shortcodes : []),
          ],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const excludeIds = sessionShownShortcodes;
        const excludeShortcodes = excludeIds.length > 0 ? excludeIds : undefined;
        const excludeHandles = parseStringListParam(
          body.excludeHandles ?? body.exclude_handles,
          30
        );

        const isFreshPull = body.freshPull === true || body.fresh_pull === true;
        const isForceFresh = body.forceFresh === true || body.force_fresh === true;
        const isManualTrigger =
          body.trigger === 'manual' ||
          body.manualTrigger === true ||
          body.manual_trigger === true;
        const isExplicitPullFlag = body.explicitPull === true || body.explicit_pull === true;
        const isExplicitManualPull =
          isExplicitPullFlag || isManualTrigger || isFreshPull || isForceFresh;
        const explicitAllowLiveScout =
          body.allowLiveScout === true || body.allow_live_scout === true;
        const loadMoreTierCtx = await resolveRadarTierContext(req);
        const isFreeRestrictedLoadMore =
          loadMoreTierCtx.planTier === 'free' && !loadMoreTierCtx.isUnlimitedOwner;
        if (isExplicitManualPull && isFreeRestrictedLoadMore) {
          assertPaidForManualRadarPull(loadMoreTierCtx);
        }

        const isBackgroundPrefetch =
          body.backgroundPrefetch === true || body.background_prefetch === true;
        const isAutoReplenish =
          !isFreeRestrictedLoadMore &&
          !isBackgroundPrefetch &&
          (body.autoReplenish === true || body.auto_replenish === true);

        // Strict ScrapeCreators Token Firewall on /api/reels/load-more:
        // Passive scroll / background prefetch defaults to allowLiveScout = FALSE (Supabase cache only).
        // Active bottom-scroll exhaustion from paid users may pass autoReplenish=true (0 user credits)
        // which stays strictly bounded by the 15-minute niche cooldown & single-flight lock.
        const effectiveLoadMoreAllowLiveScout =
          !isFreeRestrictedLoadMore &&
          (isExplicitManualPull || explicitAllowLiveScout || isAutoReplenish);

        const isBypassCooldown =
          body.bypassSearchCooldown === true ||
          body.bypass_search_cooldown === true ||
          isExplicitManualPull;
        if (effectiveLoadMoreAllowLiveScout && (isFreshPull || isForceFresh || isExplicitPullFlag)) {
          await prepareScrapeCreatorsPoolForFreshPull().catch(() => undefined);
        } else if (
          effectiveLoadMoreAllowLiveScout &&
          !hasAnyIgProviderKey() &&
          !hasAnyScrapeCreatorsKey() &&
          process.env.DOPPLER_TOKEN
        ) {
          await Promise.allSettled([
            ensureScrapeCreatorsPoolSynced(),
            refreshIgProviderKeysFromDoppler(),
          ]);
        }

        // Route discovery VideoRadar (`tab === 'all'` without explicit channel filter) through V2 ranker
        const isDiscoveryV2 = tab === 'all' && (!channels || channels.length === 0);
        if (isDiscoveryV2) {
          const scope = resolveScopeFromBody(body);
          const rawLoadMoreMinViews = body.minViews ?? body.min_views;
          const loadMoreMinViews =
            String(rawLoadMoreMinViews ?? '')
              .trim()
              .toLowerCase() === 'all'
              ? 0
              : parseOptionalNumber(rawLoadMoreMinViews, { min: 0, max: 10_000_000_000 }) ?? 0;
          const executeLoadMoreV2 = () =>
            serveFeedV2(
              {
                userId,
                profileId,
                scope,
                formatFilter: videoFormat,
                creatorDna,
                primaryNiche: primaryNiche || nicheLabel,
                secondaryNiches,
                targetAudience,
                dnaKeywords,
                minViews: loadMoreMinViews,
                minOutlier: parseOptionalNumber(body.minOutlier ?? body.min_outlier, {
                  min: 0,
                  max: 1000,
                }),
                minEngagement: parseOptionalNumber(body.minEngagement ?? body.min_engagement, {
                  min: 0,
                  max: 100,
                }),
                postedWithinDays: parseOptionalNumber(body.postedWithinDays, { min: 1, max: 3650 }),
                keyword: typeof body.keyword === 'string' ? body.keyword.slice(0, 120) : undefined,
                sortBy: parseSortBy(body.sort ?? body.sortBy),
                page: Math.max(1, Math.min(11, page)),
                batchSize:
                  parseOptionalNumber(body.batchSize ?? body.limit, { min: 6, max: 24 }) ??
                  V2_DEFAULT_BATCH_SIZE,
                excludeIds,
                sessionShownShortcodes,
                hiddenShortcodes,
                excludeHandles,
                freshPull:
                  !isFreeRestrictedLoadMore && isExplicitManualPull ? isFreshPull : false,
                forceFresh:
                  !isFreeRestrictedLoadMore && isExplicitManualPull ? isForceFresh : false,
                bypassSearchCooldown:
                  !isFreeRestrictedLoadMore && isExplicitManualPull ? isBypassCooldown : false,
                manualTrigger:
                  !isFreeRestrictedLoadMore && isExplicitManualPull ? isManualTrigger : false,
                explicitPull:
                  !isFreeRestrictedLoadMore && isExplicitManualPull ? isExplicitManualPull : false,
                allowLiveScout: effectiveLoadMoreAllowLiveScout,
                allowColdStartScout: isAutoReplenish,
                autoReplenish: isAutoReplenish,
                isFreeTierLocked: isFreeRestrictedLoadMore,
                deferSeenTracking:
                  body.deferSeenTracking === true || body.defer_seen_tracking === true,
                backgroundPrefetch: isBackgroundPrefetch,
                sessionSeed:
                  typeof body.sessionSeed === 'string'
                    ? body.sessionSeed.trim().slice(0, 80)
                    : typeof body.seed === 'string'
                      ? body.seed.trim().slice(0, 80)
                      : undefined,
                targetLanguage,
                languageMode: loadMoreLanguageMode,
                localShareTarget: loadMoreLocalShareTarget,
                creatorPersona,
                tunedEnabled,
              },
              routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined
            );

          const v2Result =
            isExplicitManualPull && loadMoreTierCtx.userId
              ? (
                  await withCredits(
                    req,
                    'radar_manual_pull',
                    async () => {
                      const out = await executeLoadMoreV2();
                      return !Array.isArray(out.reels) || out.reels.length === 0
                        ? { ...out, usedFallback: true }
                        : out;
                    },
                    {
                      res,
                      store: resolveCreditStore(),
                      metadata: { route: 'POST /api/reels/load-more', trigger: 'manual', scope },
                    }
                  )
                ).result
              : await executeLoadMoreV2();
          const timings = finalizeVideoRadarTimings(
            v2Result.timings,
            routeStartPerf,
            v2Result.timings.mode
          );
          logVideoRadarFeedTiming(
            'POST',
            '/api/reels/load-more',
            timings,
            v2Result.reels.length,
            v2Result.composition
          );
          return res.json({
            ...v2Result,
            newlyAddedCount: v2Result.reels.length,
            timings,
          });
        }

        const result = await loadMoreReelsFromApi({
          userId,
          profileId,
          tab,
          perspective,
          videoFormat,
          creatorDna,
          primaryNiche,
          secondaryNiches,
          targetAudience,
          dnaKeywords,
          nicheSignature,
          nicheKey,
          nicheLabel,
          channels,
          page,
          minViews,
          excludeIds,
          excludeShortcodes,
          freshPull: effectiveLoadMoreAllowLiveScout ? isFreshPull : false,
          sessionSeed:
            typeof body.sessionSeed === 'string'
              ? body.sessionSeed.trim().slice(0, 80)
              : typeof body.seed === 'string'
                ? body.seed.trim().slice(0, 80)
                : undefined,
          batchSize: parseOptionalNumber(body.batchSize ?? body.limit, { min: 6, max: 24 }),
          targetLanguage,
        });
        const timings = finalizeVideoRadarTimings(result.timings, routeStartPerf, 'live_parallel');
        logVideoRadarFeedTiming(
          'POST',
          '/api/reels/load-more',
          timings,
          Array.isArray(result.reels) ? result.reels.length : 0,
          result.composition
        );
        return res.json({ ...result, timings });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code, keyExhausted, rateLimited } = classifyReelsRouteError(err);
        return res.status(status).json({
          error,
          code,
          ...(keyExhausted ? { keyExhausted: true, keysExhausted: true } : {}),
          ...(rateLimited ? { rateLimited: true } : {}),
        });
      }
    }
  );

  /**
   * POST /api/reels/batch-more
   * Explicitly batches the next wave of high-view viral Reels for the active niche using
   * Popular Search cursor pagination, harvested `suggested_terms`, and High-Reach Creator Snowballing,
   * strictly enforcing `minViews` (default 25,000) before R2 upload and Supabase upsert.
   */
  router.post(
    '/api/reels/batch-more',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const routeStartPerf = performance.now();
      try {
        const earlyBatchMoreTierCtx = await resolveRadarTierContext(req);
        if (
          earlyBatchMoreTierCtx.planTier === 'free' &&
          !earlyBatchMoreTierCtx.isUnlimitedOwner
        ) {
          return sendFreeTierVideoRadarLocked(res);
        }
        const userId = getAuthenticatedUserId(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const nicheLabel =
          typeof body.nicheLabel === 'string'
            ? body.nicheLabel.trim().slice(0, 120)
            : typeof body.niche === 'string'
              ? body.niche.trim().slice(0, 120)
              : undefined;
        const primaryNiche =
          typeof body.primaryNiche === 'string' && body.primaryNiche.trim()
            ? body.primaryNiche.trim().slice(0, 120)
            : undefined;
        const secondaryNiches = parseStringListParam(body.secondaryNiches, 6);
        const targetAudience =
          typeof body.targetAudience === 'string' && body.targetAudience.trim()
            ? body.targetAudience.trim().slice(0, 300)
            : undefined;
        const dnaKeywords = parseStringListParam(body.dnaKeywords, 16);
        const bodyDna =
          body.creatorDna && typeof body.creatorDna === 'object'
            ? (body.creatorDna as CreatorDnaRadarInput)
            : null;
        const rawBatchMinViews = body.minViews ?? body.min_views;
        const minViews =
          String(rawBatchMinViews ?? '')
            .trim()
            .toLowerCase() === 'all'
            ? 0
            : parseOptionalNumber(rawBatchMinViews, { min: 0, max: 10_000_000_000 }) ?? 0;

        const videoFormat = normalizeVideoRadarFormat(
          body.format ?? body.videoFormat ?? body.video_format
        );

        const [targetLanguage, userProfile] = await Promise.all([
          resolveRequestTargetLanguage(body.language ?? body.targetLanguage, userId, profileId),
          userId ? getUserProfile(userId).catch(() => null) : Promise.resolve(null),
        ]);
        const creatorPersona: CreatorOnCameraPersona = normalizeCreatorOnCameraPersona(
          body.creatorPersona ??
            body.creator_persona ??
            bodyDna?.creatorPersona ??
            (userProfile as { creatorPersona?: unknown } | null)?.creatorPersona
        );
        const tunedEnabled =
          typeof body.memoryEnabled === 'boolean'
            ? body.memoryEnabled
            : typeof body.memory_enabled === 'boolean'
              ? body.memory_enabled
              : typeof body.tunedEnabled === 'boolean'
                ? body.tunedEnabled
                : typeof body.tuned_enabled === 'boolean'
                  ? body.tuned_enabled
                  : undefined;
        const explicitGearFormat =
          (typeof bodyDna?.gearFormat === 'string' && bodyDna.gearFormat.trim()) ||
          (typeof body.gearFormat === 'string' && body.gearFormat.trim()) ||
          (typeof body.gear_format === 'string' && body.gear_format.trim()) ||
          undefined;
        const hasExplicitProfileDna = Boolean(
          bodyDna &&
            (bodyDna.primaryNiche ||
              (Array.isArray(bodyDna.secondaryNiches) && bodyDna.secondaryNiches.length > 0) ||
              (Array.isArray(bodyDna.contentPillars) && bodyDna.contentPillars.length > 0))
        );
        const legacyProfile =
          !hasExplicitProfileDna && (!profileId || profileId === 'default') ? userProfile : null;
        const creatorDna: CreatorDnaRadarInput | null =
          legacyProfile || bodyDna || primaryNiche || secondaryNiches?.length || dnaKeywords?.length
            ? {
                primaryNiche:
                  bodyDna?.primaryNiche ||
                  primaryNiche ||
                  nicheLabel ||
                  legacyProfile?.niche ||
                  legacyProfile?.aiContext?.nicheLabel ||
                  undefined,
                secondaryNiches: [
                  ...(bodyDna?.secondaryNiches || []),
                  ...(secondaryNiches || []),
                  ...(legacyProfile?.niches || []),
                  ...(legacyProfile?.aiContext?.selectedNiches || []),
                ],
                subNiches: [
                  ...(bodyDna?.subNiches || []),
                  ...(legacyProfile?.customNiches || []),
                  ...(legacyProfile?.aiContext?.customNiches || []),
                ],
                occupationsSkills: [
                  ...(bodyDna?.occupationsSkills || []),
                  ...(legacyProfile?.occupationsSkills || []),
                ],
                businessModels: [
                  ...(bodyDna?.businessModels || []),
                  ...(legacyProfile?.businessModels || []),
                  ...(legacyProfile?.businessType ? [legacyProfile.businessType] : []),
                ],
                coreOffers: [
                  ...(bodyDna?.coreOffers || []),
                  ...(legacyProfile?.brandIdentity?.coreOffers
                    ? legacyProfile.brandIdentity.coreOffers.split(/[,;/\n]+/).map((s) => s.trim()).filter(Boolean)
                    : []),
                  ...(legacyProfile?.brandVoiceStyle?.coreOffer
                    ? [legacyProfile.brandVoiceStyle.coreOffer]
                    : []),
                ],
                brandVoices: [
                  ...(bodyDna?.brandVoices || []),
                  ...(legacyProfile?.brandVoices || []),
                  ...(legacyProfile?.aiContext?.brandVoices || []),
                  ...(legacyProfile?.brandVoiceStyle?.toneAttributes || []),
                ],
                toneOfVoice:
                  bodyDna?.toneOfVoice || legacyProfile?.brandIdentity?.toneOfVoice || undefined,
                visualVibe:
                  bodyDna?.visualVibe ||
                  legacyProfile?.brandIdentity?.visualVibe ||
                  legacyProfile?.aiContext?.visualFramingGuidance ||
                  undefined,
                gearFormat: explicitGearFormat,
                creatorPersona,
                targetAudience:
                  bodyDna?.targetAudience ||
                  targetAudience ||
                  legacyProfile?.brandIdentity?.targetAudience ||
                  legacyProfile?.brandVoiceStyle?.targetAudience ||
                  undefined,
                primaryGrowthObjective:
                  bodyDna?.primaryGrowthObjective ||
                  legacyProfile?.primaryGrowthObjective ||
                  undefined,
                interestTags: [...(bodyDna?.interestTags || []), ...(dnaKeywords || [])],
                contentPillars: [
                  ...(bodyDna?.contentPillars || []),
                  ...(legacyProfile?.viralVideoInsights?.winningTopics || []),
                  ...(legacyProfile?.aiContext?.audienceTriggers || []),
                ],
              }
            : null;

        const excludeIds = normalizeExcludeVideoIds(
          [
            ...(Array.isArray(body.excludeIds) ? body.excludeIds : []),
            ...(Array.isArray(body.excludeShortcodes) ? body.excludeShortcodes : []),
            ...(Array.isArray(body.exclude_shortcodes) ? body.exclude_shortcodes : []),
          ],
          VIDEO_RADAR_SEEN_MAX_IDS
        );
        const excludeHandles = parseStringListParam(
          body.excludeHandles ?? body.exclude_handles,
          30
        );
        const isForceFresh = body.forceFresh !== false && body.force_fresh !== false;
        const isManualTrigger = body.manualTrigger !== false && body.manual_trigger !== false;
        const isFreshPull = body.freshPull !== false && body.fresh_pull !== false;
        const isBypassCooldown =
          body.bypassSearchCooldown !== false && body.bypass_search_cooldown !== false;

        const batchMoreTierCtx = await resolveRadarTierContext(req);
        assertPaidForManualRadarPull(batchMoreTierCtx);

        if (isFreshPull || isForceFresh) {
          await prepareScrapeCreatorsPoolForFreshPull().catch(() => undefined);
        } else if (!hasAnyIgProviderKey() && !hasAnyScrapeCreatorsKey() && process.env.DOPPLER_TOKEN) {
          await Promise.allSettled([
            ensureScrapeCreatorsPoolSynced(),
            refreshIgProviderKeysFromDoppler(),
          ]);
        }

        const scope = resolveScopeFromBody(body);
        const { result: v2Result } = await withCredits(
          req,
          'radar_manual_pull',
          async () => {
            const out = await serveFeedV2(
              {
                userId,
                profileId,
                scope,
                formatFilter: videoFormat,
                creatorDna,
                primaryNiche: primaryNiche || nicheLabel,
                secondaryNiches,
                targetAudience,
                dnaKeywords,
                minViews,
                minOutlier: parseOptionalNumber(body.minOutlier ?? body.min_outlier, {
                  min: 0,
                  max: 1000,
                }),
                minEngagement: parseOptionalNumber(body.minEngagement ?? body.min_engagement, {
                  min: 0,
                  max: 100,
                }),
                postedWithinDays: parseOptionalNumber(body.postedWithinDays, { min: 1, max: 3650 }),
                keyword: typeof body.keyword === 'string' ? body.keyword.slice(0, 120) : undefined,
                sortBy: parseSortBy(body.sort ?? body.sortBy),
                page: parseOptionalNumber(body.page, { min: 1, max: 11 }) ?? 1,
                batchSize: parseOptionalNumber(body.batchSize ?? body.limit, { min: 6, max: 24 }) ?? 12,
                excludeIds,
                excludeHandles,
                freshPull: isFreshPull,
                forceFresh: isForceFresh,
                bypassSearchCooldown: isBypassCooldown,
                manualTrigger: isManualTrigger,
                allowLiveScout: true,
                deferSeenTracking:
                  body.deferSeenTracking === true || body.defer_seen_tracking === true,
                sessionSeed:
                  typeof body.sessionSeed === 'string'
                    ? body.sessionSeed.trim().slice(0, 80)
                    : typeof body.seed === 'string'
                      ? body.seed.trim().slice(0, 80)
                      : undefined,
                targetLanguage,
                creatorPersona,
                tunedEnabled,
              },
              routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined
            );
            return !Array.isArray(out.reels) || out.reels.length === 0
              ? { ...out, usedFallback: true }
              : out;
          },
          {
            res,
            store: resolveCreditStore(),
            metadata: { route: 'POST /api/reels/batch-more', scope },
          }
        );
        const timings = finalizeVideoRadarTimings(
          v2Result.timings,
          routeStartPerf,
          v2Result.timings.mode
        );
        logVideoRadarFeedTiming(
          'POST',
          '/api/reels/batch-more',
          timings,
          v2Result.reels.length,
          v2Result.composition
        );
        return res.json({
          ...v2Result,
          newlyAddedCount: v2Result.reels.length,
          timings,
        });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code, keyExhausted, rateLimited } = classifyReelsRouteError(err);
        return res.status(status).json({
          error,
          code,
          emptyReason: 'upstream_error',
          ...(keyExhausted ? { keyExhausted: true, keysExhausted: true } : {}),
          ...(rateLimited ? { rateLimited: true } : {}),
        });
      }
    }
  );

  /**
   * POST /api/radar/analyze-profile
   * Runs ONE structured server-side Gemini analysis on onboarding inputs, persists
   * niche_label, niche_key, voice_summary, and interest_tags to `public.user_radar_profiles`
   * scoped strictly to the verified authenticated user.
   */
  router.post(
    '/api/radar/analyze-profile',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        if (!userId) {
          return res.status(401).json({
            error: 'Authentication required to analyze profile.',
            code: 'AUTH_REQUIRED',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const toStringArray = (val: unknown, max = 8): string[] =>
          Array.isArray(val)
            ? val
                .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
                .map((item) => item.trim().slice(0, 80))
                .slice(0, max)
            : [];

        const analysisInput: OnboardingRadarAnalysisInput = {
          niche: typeof body.niche === 'string' ? body.niche.trim().slice(0, 180) : undefined,
          niches: toStringArray(body.niches),
          customNiches: toStringArray(body.customNiches),
          occupationsSkills: toStringArray(body.occupationsSkills),
          businessModels: toStringArray(body.businessModels, 6),
          brandVoices: toStringArray(body.brandVoices, 6),
          speakingCadence:
            typeof body.speakingCadence === 'string'
              ? body.speakingCadence.trim().slice(0, 160)
              : undefined,
          targetAudience:
            typeof body.targetAudience === 'string'
              ? body.targetAudience.trim().slice(0, 400)
              : undefined,
          coreOffer:
            typeof body.coreOffer === 'string' ? body.coreOffer.trim().slice(0, 400) : undefined,
          primaryGrowthObjective:
            typeof body.primaryGrowthObjective === 'string'
              ? body.primaryGrowthObjective.trim().slice(0, 80)
              : undefined,
          instagramHandle:
            typeof body.instagramHandle === 'string'
              ? body.instagramHandle.trim().slice(0, 80)
              : undefined,
          voiceDnaSummary:
            typeof body.voiceDnaSummary === 'string'
              ? body.voiceDnaSummary.trim().slice(0, 400)
              : undefined,
          writingSample:
            typeof body.writingSample === 'string'
              ? body.writingSample.trim().slice(0, 600)
              : undefined,
        };

        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const nicheSignature =
          typeof body.nicheSignature === 'string' && body.nicheSignature.trim()
            ? body.nicheSignature.trim().slice(0, 120)
            : undefined;
        const uiLanguage = getRequestUiLanguage(req);
        const analyzed = await analyzeOnboardingRadarProfile({
          ...analysisInput,
          uiLanguage,
        } as typeof analysisInput & { uiLanguage: typeof uiLanguage });
        invalidateForYouFeedCache({ userId, profileId });
        await upsertUserRadarProfile({
          user_id: userId,
          profile_id: profileId,
          niche_key: analyzed.niche_key,
          niche_label: analyzed.niche_label,
          niche_signature: nicheSignature ?? null,
          voice_summary: analyzed.voice_summary,
          interest_tags: analyzed.interest_tags,
        });

        let bootstrap: Awaited<ReturnType<typeof bootstrapUserVideoRadar>> | null = null;
        if (body.triggerBootstrap === true) {
          bootstrap = await bootstrapUserVideoRadar({
            userId,
            profileId,
            nicheSignature,
            nicheKey: analyzed.niche_key,
            nicheLabel: analyzed.niche_label,
            interestTags: analyzed.interest_tags,
            voiceSummary: analyzed.voice_summary,
            awaitBackground: false,
          });
        }

        // Proactively warm the V2 shared niche cluster pool in the background on DNA analysis (paid tiers only)
        try {
          const profileTierCtx = await resolveRadarTierContext(req);
          if (profileTierCtx.planTier !== 'free' || profileTierCtx.isUnlimitedOwner) {
            const plan = buildDnaRadarPlan({
              primaryNiche: analyzed.niche_label,
              secondaryNiches: analysisInput.niches,
              dnaKeywords: analyzed.interest_tags,
              targetAudience: analysisInput.targetAudience,
            });
            runTriggerBackgroundScout({
              plan,
              scope: 'my_niche',
              formatFilter: 'all',
            });
          }
        } catch {
          // Non-fatal
        }

        return res.json({
          ...analyzed,
          ...(bootstrap ? { bootstrap } : {}),
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/radar/bootstrap
   * Smart DB-first VideoRadar seeding engine:
   * - Serves immediately from shared Supabase `global_reels` if >= 16 matching Reels exist (0 credits).
   * - Otherwise triggers ONE non-blocking background batch seed (guarded by 7-day niche_sync_log + inFlightBootstraps lock).
   */
  router.post(
    '/api/radar/bootstrap',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        if (!userId) {
          return res.status(401).json({
            error: 'Authentication required to bootstrap VideoRadar.',
            code: 'AUTH_REQUIRED',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const nicheSignature =
          typeof body.nicheSignature === 'string' && body.nicheSignature.trim()
            ? body.nicheSignature.trim().slice(0, 120)
            : undefined;
        const secondaryNiches = parseStringListParam(
          body.secondaryNiches ?? body.secondary_niches,
          6
        );
        const targetAudience =
          typeof body.targetAudience === 'string' && body.targetAudience.trim()
            ? body.targetAudience.trim().slice(0, 300)
            : undefined;
        const nicheLabel = String(body.nicheLabel || body.niche_label || body.nicheKey || body.niche_key || '').trim().slice(0, 90);
        const nicheKey = normalizeNicheKey(
          String(body.nicheKey || body.niche_key || nicheLabel || '')
        );
        if (!nicheKey) {
          return res.status(400).json({
            error: 'Provide a valid nicheKey or nicheLabel to bootstrap VideoRadar.',
            code: 'INVALID_NICHE',
          });
        }
        const interestTags = normalizeInterestTagsList(
          body.interestTags ?? body.interest_tags,
          6
        );
        const voiceSummary =
          typeof body.voiceSummary === 'string'
            ? body.voiceSummary.trim().slice(0, 400)
            : typeof body.voice_summary === 'string'
              ? body.voice_summary.trim().slice(0, 400)
              : undefined;

        const bootstrapTierCtx = await resolveRadarTierContext(req);
        const isFreeBootstrapRestricted =
          bootstrapTierCtx.planTier === 'free' && !bootstrapTierCtx.isUnlimitedOwner;
        const [dnaEnvelope, targetLanguage] = await Promise.all([
          buildDnaEnvelope(userId, { profileId }).catch(() => null),
          resolveRequestTargetLanguage(body.language ?? body.targetLanguage, userId, profileId),
        ]);
        const result = await bootstrapUserVideoRadar({
          userId,
          profileId,
          nicheSignature,
          secondaryNiches,
          targetAudience,
          nicheKey,
          nicheLabel: nicheLabel || nicheKey,
          interestTags,
          voiceSummary,
          awaitBackground: false,
          dnaEnvelopeBlock: dnaEnvelope?.promptBlock || undefined,
          targetLanguage,
          allowLiveScout: !isFreeBootstrapRestricted,
        });

        return res.status(result.source === 'seeding' ? 202 : 200).json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/radar/invalidate
   * Explicitly purges the per-(userId, profileId) VideoRadar "For You" cache after niche / DNA edits.
   */
  router.post(
    '/api/radar/invalidate',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        if (!userId) {
          return res.status(401).json({
            error: 'Authentication required to invalidate VideoRadar cache.',
            code: 'AUTH_REQUIRED',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 80)
            : 'default';
        const nicheSignature =
          typeof body.nicheSignature === 'string' && body.nicheSignature.trim()
            ? body.nicheSignature.trim().slice(0, 120)
            : undefined;
        const removed = invalidateForYouFeedCache({
          userId,
          profileId,
          clearRadarProfile: true,
        });
        return res.json({ ok: true, profileId, removed });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/radar/status
   * Returns the authenticated user's VideoRadar seeding status, niche metadata, and manual scout cooldown.
   * Always scopes to the server-verified userId (never trusts a spoofed query ?userId).
   */
  router.get(
    '/api/radar/status',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        if (!userId) {
          return res.status(401).json({
            error: 'Authentication required to check VideoRadar status.',
            code: 'AUTH_REQUIRED',
          });
        }
        const profileId =
          typeof req.query.profileId === 'string' && req.query.profileId.trim()
            ? req.query.profileId.trim().slice(0, 80)
            : 'default';
        const nicheKey =
          typeof req.query.nicheKey === 'string' && req.query.nicheKey.trim()
            ? normalizeNicheKey(req.query.nicheKey)
            : undefined;
        const nicheSignature =
          typeof req.query.nicheSignature === 'string' && req.query.nicheSignature.trim()
            ? req.query.nicheSignature.trim().slice(0, 120)
            : undefined;
        const status = await getUserRadarStatus(userId, undefined, {
          profileId,
          nicheKey,
          nicheSignature,
        });
        return res.json(status);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/scout-niche
   * Manual "Scout Fresh Batch" action: discovers trending Reels for a canonical `niche_key`,
   * strictly guarded by a 12-hour per-niche cooldown so credits cannot be spammed.
   */
  router.post(
    '/api/reels/scout-niche',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const earlyScoutTierCtx = await resolveRadarTierContext(req);
        if (
          earlyScoutTierCtx.planTier === 'free' &&
          !earlyScoutTierCtx.isUnlimitedOwner
        ) {
          return sendFreeTierVideoRadarLocked(res);
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const nicheLabel = String(body.nicheLabel || body.niche || body.nicheKey || '').trim();
        if (!normalizeNicheKey(nicheLabel)) {
          return res.status(400).json({
            error: 'Provide a niche label (e.g., "Cinematic Filmmaking").',
            code: 'INVALID_NICHE',
          });
        }

        const cooldown = await getNicheScoutCooldownStatus(nicheLabel);
        if (cooldown.cooldownRemainingMs > 0) {
          const hoursLeft = Math.max(1, Math.ceil(cooldown.cooldownRemainingMs / (60 * 60 * 1000)));
          return res.status(429).json({
            error: `Fresh batch for "${nicheLabel}" is on cooldown (${hoursLeft}h remaining). Existing library videos are already ready below.`,
            code: 'SCOUT_COOLDOWN_ACTIVE',
            cooldownRemainingMs: cooldown.cooldownRemainingMs,
            nextScoutAllowedAt: cooldown.nextScoutAllowedAt,
          });
        }

        const minViews =
          parseOptionalNumber(body.minViews, { min: 0, max: 10_000_000_000 }) ??
          DEFAULT_DISCOVERY_MIN_VIEWS;
        const userId = getAuthenticatedUserId(req);
        const targetLanguage = await resolveRequestTargetLanguage(
          body.language ?? body.targetLanguage,
          userId
        );

        const { result } = await withCredits(
          req,
          'radar_manual_pull',
          async () =>
            runScoutNiche({
              nicheLabel,
              force: false,
              minViews,
              targetLanguage,
            }),
          {
            res,
            store: resolveCreditStore(),
            metadata: { route: 'POST /api/reels/scout-niche', nicheLabel },
          }
        );
        const nextCooldown = await getNicheScoutCooldownStatus(result.nicheKey);
        return res.json({
          ...result,
          cooldownRemainingMs: nextCooldown.cooldownRemainingMs,
          nextScoutAllowedAt: nextCooldown.nextScoutAllowedAt,
        });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/track-channel
   * Persists the creator handle in `public.user_tracked_channels` and syncs their Reels via 12h cache.
   */
  router.post(
    '/api/reels/track-channel',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const handle = normalizeInstagramHandle(typeof body.handle === 'string' ? body.handle : '');
        if (!handle) {
          return res.status(400).json({
            error: 'Provide a valid Instagram handle (e.g., @kallaway).',
            code: 'INVALID_HANDLE',
          });
        }
        const tierCtx = await resolveRadarTierContext(req);
        const allowLiveSync = tierCtx.planTier !== 'free' || tierCtx.isUnlimitedOwner;
        const result = await trackUserChannel(
          {
            userId,
            handle,
            force: false,
            allowLiveSync,
          },
          resolveReelsServiceDeps()
        );
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * DELETE /api/reels/track-channel (accepts handle in body, query, or :handle path param)
   */
  const handleUntrackChannel = async (req: AuthRequest, res: Response) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawHandle =
        req.params.handle ||
        (typeof body.handle === 'string' ? body.handle : '') ||
        (typeof req.query.handle === 'string' ? req.query.handle : '');
      const handle = normalizeInstagramHandle(rawHandle);
      if (!handle) {
        return res.status(400).json({
          error: 'Provide a valid Instagram handle to untrack.',
          code: 'INVALID_HANDLE',
        });
      }
      const result = await untrackUserChannel({ userId, handle });
      return res.json(result);
    } catch (err) {
      const { status, error, code } = classifyReelsRouteError(err);
      return res.status(status).json({ error, code });
    }
  };
  router.delete('/api/reels/track-channel', requireVerifiedUserOrGuest, handleUntrackChannel);
  router.delete('/api/reels/track-channel/:handle', requireVerifiedUserOrGuest, handleUntrackChannel);

  /**
   * POST /api/tracked-channels/auto-sync
   * Silent, zero-button background intelligence refresh for tracked creators.
   * Respects a strict 24h TTL per handle + in-memory dedupe lock so page views never hammer scraping APIs.
   */
  const TRACKED_AUTO_SYNC_TTL_MS = 24 * 60 * 60 * 1000;
  const TRACKED_AUTO_SYNC_MAX_BATCH = 3;
  const trackedAutoSyncInFlight = new Set<string>();
  const trackedAutoSyncLastAttemptMs = new Map<string, number>();

  router.post(
    '/api/tracked-channels/auto-sync',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        if (!userId || userId === 'guest') {
          return res.json({
            ok: true,
            status: 'fresh',
            trackedHandles: [],
            staleQueued: [],
            syncedRecentlyCount: 0,
            lastUpdatedAt: null,
          });
        }

        const deps = resolveReelsServiceDeps();
        const trackedHandles = await listUserTrackedHandles(userId, deps);
        if (trackedHandles.length === 0) {
          return res.json({
            ok: true,
            status: 'fresh',
            trackedHandles: [],
            staleQueued: [],
            syncedRecentlyCount: 0,
            lastUpdatedAt: null,
          });
        }

        const creators = await listTrackedCreators(userId, deps, {
          limit: 100,
          offset: 0,
          includeEmpty: true,
        });
        const creatorByHandle = new Map<string, { last_synced_at?: string | null; last_reels_pulled_at?: string | null }>();
        for (const c of creators) {
          const norm = normalizeInstagramHandle(c.handle);
          if (norm) creatorByHandle.set(norm, c as { last_synced_at?: string | null; last_reels_pulled_at?: string | null });
        }

        const nowMs = Date.now();
        let newestSyncMs = 0;
        let syncedRecentlyCount = 0;
        const staleCandidates: string[] = [];

        for (const handle of trackedHandles) {
          const row = creatorByHandle.get(handle);
          const dbSyncMs = Math.max(
            row?.last_synced_at ? Date.parse(row.last_synced_at) || 0 : 0,
            row?.last_reels_pulled_at ? Date.parse(row.last_reels_pulled_at) || 0 : 0
          );
          const memAttemptMs = trackedAutoSyncLastAttemptMs.get(handle) || 0;
          const effectiveLastMs = Math.max(dbSyncMs, memAttemptMs);
          if (dbSyncMs > newestSyncMs) newestSyncMs = dbSyncMs;

          const isFresh = effectiveLastMs > 0 && nowMs - effectiveLastMs < TRACKED_AUTO_SYNC_TTL_MS;
          if (isFresh) {
            syncedRecentlyCount += 1;
          } else if (!trackedAutoSyncInFlight.has(handle)) {
            staleCandidates.push(handle);
          }
        }

        const tierCtx = await resolveRadarTierContext(req);
        const allowLiveSync = tierCtx.planTier !== 'free' || tierCtx.isUnlimitedOwner;
        if (!allowLiveSync) {
          return res.json({
            ok: true,
            status: 'fresh',
            trackedHandles,
            staleQueued: [],
            syncedRecentlyCount,
            lastUpdatedAt: newestSyncMs > 0 ? new Date(newestSyncMs).toISOString() : null,
            skippedReason: 'free_tier_cached_only',
          });
        }

        const queued = staleCandidates.slice(0, TRACKED_AUTO_SYNC_MAX_BATCH);
        if (queued.length > 0) {
          for (const handle of queued) {
            trackedAutoSyncInFlight.add(handle);
            trackedAutoSyncLastAttemptMs.set(handle, nowMs);
          }
          // Fire-and-forget background ingestion through existing ShortVidAPI -> Herascrape -> ScrapeCreators router
          void (async () => {
            for (const handle of queued) {
              try {
                await syncCreatorChannel({ handle, force: false }, deps);
              } catch (err) {
                console.warn(
                  `[TrackedAutoSync] background sync skipped for @${handle}:`,
                  err instanceof Error ? err.message : String(err)
                );
              } finally {
                trackedAutoSyncInFlight.delete(handle);
              }
            }
          })();
        }

        const anyInFlight = queued.length > 0 || trackedHandles.some((h) => trackedAutoSyncInFlight.has(h));
        return res.json({
          ok: true,
          status: anyInFlight ? 'syncing' : 'fresh',
          trackedHandles,
          staleQueued: queued,
          syncedRecentlyCount,
          lastUpdatedAt: newestSyncMs > 0 ? new Date(newestSyncMs).toISOString() : null,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/sync-channel
   * Tracks & syncs an Instagram creator handle (persists in user_tracked_channels when authenticated).
   */
  router.post(
    '/api/reels/sync-channel',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const handle = normalizeInstagramHandle(typeof body.handle === 'string' ? body.handle : '');
        if (!handle) {
          return res.status(400).json({
            error:
              'Provide a valid Instagram handle (e.g., @kallaway or https://instagram.com/kallaway).',
            code: 'INVALID_HANDLE',
          });
        }
        const tierCtx = await resolveRadarTierContext(req);
        const allowLiveSync = tierCtx.planTier !== 'free' || tierCtx.isUnlimitedOwner;
        if (!allowLiveSync && !userId) {
          return sendFreeTierVideoRadarLocked(res);
        }
        const result = userId
          ? await trackUserChannel(
              { userId, handle, force: false, allowLiveSync },
              resolveReelsServiceDeps()
            )
          : await syncCreatorChannel({ handle, force: false }, resolveReelsServiceDeps());
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/vault & DELETE /api/reels/vault
   * Per-user saved Vault Reels stored in `public.user_vault_reels`.
   * Immediately queues non-blocking 2-layer background auto-analysis on save,
   * and immediately cancels pending analysis on unsave.
   */
  router.post(
    '/api/reels/vault',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const isGuest = req.verifiedActor?.kind === 'guest' || !userId || userId === 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const shortcode = typeof body.shortcode === 'string' ? body.shortcode.trim() : undefined;
        const url = typeof body.url === 'string' ? body.url.trim() : undefined;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 120)
            : 'default';
        const creatorDna =
          body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)
            ? (body.creatorDna as Record<string, unknown>)
            : null;
        const savedFrom =
          typeof body.savedFrom === 'string' && body.savedFrom.trim()
            ? body.savedFrom.trim().slice(0, 40)
            : 'manual';
        const result = await saveUserVaultReel({ userId, shortcode, url, savedFrom });
        let analysisStatus = result.analysisStatus || 'queued';
        if (userId && result.reel?.shortcode && analysisStatus !== 'ready') {
          const queued = enqueueVaultAutoAnalysis({
            userId,
            profileId,
            shortcode: result.reel.shortcode,
            isGuest,
            creatorDna,
            uiLanguage: getRequestUiLanguage(req),
          });
          analysisStatus = queued.status;
        }
        return res.json({
          ...result,
          analysisStatus,
          reel: { ...result.reel, analysis_status: analysisStatus },
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  const handleDeleteVaultReel = async (req: AuthRequest, res: Response) => {
    try {
      const userId = getAuthenticatedUserId(req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawCode =
        req.params.shortcode ||
        (typeof body.shortcode === 'string' ? body.shortcode : '') ||
        (typeof req.query.shortcode === 'string' ? req.query.shortcode : '');
      const shortcode = extractExactInstagramShortcode(rawCode);
      if (!shortcode) {
        return res.status(400).json({
          error: 'Invalid Instagram Reel shortcode.',
          code: 'INVALID_SHORTCODE',
        });
      }
      if (userId) {
        cancelVaultAutoAnalysis({ userId, shortcode });
      }
      const result = await removeUserVaultReel({ userId, shortcode });
      return res.json(result);
    } catch (err) {
      const { status, error, code } = classifyReelsRouteError(err);
      return res.status(status).json({ error, code });
    }
  };
  router.delete('/api/reels/vault', requireVerifiedUserOrGuest, handleDeleteVaultReel);
  router.delete('/api/reels/vault/:shortcode', requireVerifiedUserOrGuest, handleDeleteVaultReel);

  /**
   * GET /api/reels/vault/analysis-status?shortcodes=a,b,c
   * Lightweight status poll endpoint strictly scoped to verified userId.
   * Also performs safe stale-job (>4 min) recovery.
   */
  router.get(
    '/api/reels/vault/analysis-status',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const isGuest = req.verifiedActor?.kind === 'guest' || !userId || userId === 'guest';
        const rawCodes =
          typeof req.query.shortcodes === 'string' ? req.query.shortcodes : '';
        const shortcodes = rawCodes
          .split(',')
          .map((s) => extractExactInstagramShortcode(s) || s.trim())
          .filter((s) => Boolean(s) && /^[A-Za-z0-9_-]{3,64}$/.test(s))
          .slice(0, 50);
        const profileId =
          typeof req.query.profileId === 'string' && req.query.profileId.trim()
            ? req.query.profileId.trim().slice(0, 120)
            : 'default';

        if (!userId || shortcodes.length === 0) {
          return res.json({ ok: true, statuses: {} });
        }

        const statuses = await getVaultAnalysisStatuses({
          userId,
          shortcodes,
          profileId,
          isGuest,
        });
        return res.json({ ok: true, statuses });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/vault/:shortcode/reanalyze
   * Retries a failed Vault analysis or refreshes Layer 2 for updated Creator DNA
   * without re-running ready Layer 1 unless explicitly requested.
   */
  router.post(
    '/api/reels/vault/:shortcode/reanalyze',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const isGuest = req.verifiedActor?.kind === 'guest' || !userId || userId === 'guest';
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 120)
            : 'default';
        const creatorDna =
          body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)
            ? (body.creatorDna as Record<string, unknown>)
            : null;
        const forceLayer1 = body.forceLayer1 === true;

        const uiLanguage = getRequestUiLanguage(req);
        const { result } = await withCredits(
          req,
          'reel_deep_analyze',
          async () =>
            reanalyzeVaultReel({
              userId,
              profileId,
              shortcode,
              isGuest,
              creatorDna,
              forceLayer1,
              uiLanguage,
            }),
          {
            res,
            store: resolveCreditStore(),
            metadata: { route: 'POST /api/reels/vault/:shortcode/reanalyze', shortcode },
          }
        );
        if (!result.ok && result.error === 'Reel not found in your Vault.') {
          return res.status(404).json({ error: result.error, code: 'VAULT_REEL_NOT_FOUND' });
        }
        return res.json(result);
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/ingest-url
   * Ingests a single Instagram Reel URL (including mobile `/share/` redirect links).
   * Mirrors BOTH thumbnail and MP4 immediately to R2, saves to Supabase `global_reels`,
   * and records it in `public.user_vault_reels` for the signed-in user.
   */
  router.post(
    '/api/reels/ingest-url',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const isGuest = req.verifiedActor?.kind === 'guest' || !userId || userId === 'guest';
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const url = typeof body.url === 'string' ? body.url.trim() : '';
        const shortcodeInput = typeof body.shortcode === 'string' ? body.shortcode.trim() : '';
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 120)
            : 'default';
        const creatorDna =
          body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)
            ? (body.creatorDna as Record<string, unknown>)
            : null;

        const resolved =
          (url ? await resolveInstagramShortcode(url) : null) ||
          (shortcodeInput ? await resolveInstagramShortcode(shortcodeInput) : null);

        if (!resolved) {
          return res.status(400).json({
            error:
              'Paste a valid Instagram Reel link (supports /reel/, /reels/, /p/, and mobile /share/ links).',
            code: 'INVALID_REEL_URL',
          });
        }
        const markVaultSaved = body.markVaultSaved !== false;
        const savedFrom =
          typeof body.savedFrom === 'string' && body.savedFrom.trim()
            ? body.savedFrom.trim().slice(0, 40)
            : 'add_url';

        // Smart Cache Guard: if this shortcode already has a completed deep analysis in DB, ingest/link for 0 cr!
        const cachedAnalysis = await checkCachedReelBreakdown(
          resolved.shortcode,
          routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined
        );

        const executeIngest = () =>
          ingestReelByUrl({
            url: resolved.permalink,
            shortcode: resolved.shortcode,
            userId,
            markVaultSaved,
            savedFrom,
          });

        const result = cachedAnalysis
          ? await (async () => {
              const tierCtx = await resolveRadarTierContext(req);
              res.setHeader('X-Credits-Deducted', '0');
              res.setHeader('X-Plan-Tier', tierCtx.planTier);
              return executeIngest();
            })()
          : (
              await withCredits(req, 'reel_deep_analyze', async () => executeIngest(), {
                res,
                store: resolveCreditStore(),
                metadata: { route: 'POST /api/reels/ingest-url', shortcode: resolved.shortcode },
              })
            ).result;

        let analysisStatus: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' = 'idle';
        if (markVaultSaved && userId && result.reel?.shortcode) {
          const queued = enqueueVaultAutoAnalysis({
            userId,
            profileId,
            shortcode: result.reel.shortcode,
            isGuest,
            creatorDna,
            uiLanguage: getRequestUiLanguage(req),
          });
          analysisStatus = queued.status;
        }
        return res.json({
          ...result,
          analysisStatus,
          reel: { ...result.reel, analysis_status: analysisStatus },
        });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/repair-thumbnails
   * Repairs missing thumbnails (`thumb_r2_url === null`) by fetching fresh post covers and mirroring to R2.
   */
  router.post(
    '/api/reels/repair-thumbnails',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const shortcodes = Array.isArray(body.shortcodes)
          ? body.shortcodes.map((s) => String(s || '').trim()).filter(Boolean)
          : undefined;
        const limit = parseOptionalNumber(body.limit, { min: 1, max: 24 });
        const result = await repairMissingThumbnails({ shortcodes, limit });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, details: error, code });
      }
    }
  );

  const sendReelMediaFailure = (
    res: Response,
    params: {
      id: string;
      shortcode?: string | null;
      status: number;
      reason: ReelMediaFailureReason;
      detail: string;
      error?: string;
    }
  ) => {
    const safeDetail = sanitizeReelMediaLogDetail(params.detail);
    const scLabel = String(params.shortcode || '').trim() || 'unknown';
    console.warn(
      `[ReelMedia] fail id=${params.id} shortcode=${scLabel} reason=${params.reason} detail=${safeDetail}`
    );
    res.setHeader('X-Stream-Reason', params.reason);
    const errorMessage = params.error || 'Stream unavailable for this Reel.';
    return res.status(params.status).json({
      ok: false,
      reason: params.reason,
      message: errorMessage,
      error: errorMessage,
      code: 'STREAM_UNAVAILABLE',
    });
  };

  /**
   * GET /api/reels/:shortcode/resolve
   * Lightweight resolve-before-mount endpoint returning fast JSON:
   * `{ playableUrl, isR2, shortcode }` using the exact same in-memory cache + R2 edge check +
   * deduped ScrapeCreators resolver + non-blocking background R2 mirror queue.
   * NEVER returns raw Instagram CDN URLs directly to the browser.
   */
  router.get('/api/reels/:shortcode/resolve', async (req: AuthRequest, res: Response) => {
    const ip = getTrustedClientIp(req);
    if (!checkStreamRateLimit(ip)) {
      return res.status(429).json({
        error: 'Too many video resolve requests. Please wait a moment.',
        code: 'RATE_LIMITED',
      });
    }

    const rawIdentifier = String(req.params.shortcode || '').trim();
    if (!rawIdentifier || rawIdentifier.length > 128 || !/^[A-Za-z0-9_-]+$/.test(rawIdentifier)) {
      return sendReelMediaFailure(res, {
        id: rawIdentifier || 'empty',
        status: 400,
        reason: 'BAD_SHORTCODE',
        detail: 'Invalid Instagram Reel shortcode or id.',
        error: 'Invalid Instagram Reel shortcode or id.',
      });
    }

    const urlHint =
      typeof req.query.url === 'string' && req.query.url.trim().length > 0
        ? req.query.url.trim().slice(0, 500)
        : undefined;
    const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';

    try {
      const resolved = await resolveReelStreamSource(rawIdentifier, {
        requireExistingInDb: false,
        triggerBackgroundR2Cache: true,
        forceFresh,
        urlHint,
        timeoutMs: STREAM_SCRAPECREATORS_TIMEOUT_MS,
      });

      const resolvedShortcode = resolved.reel.shortcode || rawIdentifier;
      if (resolved.mode === 'redirect' && isValidDirectR2VideoUrl(resolved.redirectUrl)) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.json({
          playableUrl: resolved.redirectUrl,
          isR2: true,
          shortcode: resolvedShortcode,
        });
      }

      res.setHeader('Cache-Control', 'private, max-age=60');
      const streamUrl = forceFresh
        ? `/api/reels/${encodeURIComponent(resolvedShortcode)}/stream?v=${Date.now()}`
        : `/api/reels/${encodeURIComponent(resolvedShortcode)}/stream`;
      return res.json({
        playableUrl: streamUrl,
        isR2: false,
        shortcode: resolvedShortcode,
      });
    } catch (err) {
      if (err instanceof ReelStreamUnavailableError) {
        return sendReelMediaFailure(res, {
          id: rawIdentifier,
          shortcode: err.shortcode,
          status: err.statusCode,
          reason: err.reason,
          detail: err.details,
        });
      }
      const classified = classifyScrapeCreatorsLookupFailure(err);
      const effectiveStatus = classified.statusCode === 402 ? 503 : classified.statusCode;
      return sendReelMediaFailure(res, {
        id: rawIdentifier,
        status: effectiveStatus,
        reason: classified.reason,
        detail: classified.detail,
      });
    }
  });

  /**
   * GET /api/reels/:shortcode/stream
   * Instant stream-through playback endpoint:
   * - If permanently cached in R2 -> immediate 302 redirect to confirmed `reel.video_r2_url`.
   * - If not cached yet -> resolves a fresh upstream MP4 via ScrapeCreators and streams directly
   *   with clean minimal headers (NO Referer/Origin/Cookie/Host), strict media Content-Type checks,
   *   HTTP Range support, and background R2 mirroring.
   */
  router.get('/api/reels/:shortcode/stream', async (req: AuthRequest, res: Response) => {
    const ip = getTrustedClientIp(req);
    if (!checkStreamRateLimit(ip)) {
      return res.status(429).json({
        error: 'Too many video stream requests. Please wait a moment.',
        code: 'RATE_LIMITED',
      });
    }

    const rawIdentifier = String(req.params.shortcode || '').trim();
    if (!rawIdentifier || rawIdentifier.length > 128 || !/^[A-Za-z0-9_-]+$/.test(rawIdentifier)) {
      return sendReelMediaFailure(res, {
        id: rawIdentifier || 'empty',
        status: 400,
        reason: 'BAD_SHORTCODE',
        detail: 'Invalid Instagram Reel shortcode or id.',
        error: 'Invalid Instagram Reel shortcode or id.',
      });
    }

    const urlHint =
      typeof req.query.url === 'string' && req.query.url.trim().length > 0
        ? req.query.url.trim().slice(0, 500)
        : undefined;

    let resolvedShortcode: string | null = null;

    try {
      const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';
      let resolved = await resolveReelStreamSource(rawIdentifier, {
        requireExistingInDb: false,
        triggerBackgroundR2Cache: true,
        forceFresh,
        urlHint,
        timeoutMs: STREAM_SCRAPECREATORS_TIMEOUT_MS,
      });
      resolvedShortcode = resolved.reel.shortcode || null;

      if (resolved.mode === 'redirect' && isValidDirectR2VideoUrl(resolved.redirectUrl)) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.redirect(302, resolved.redirectUrl);
      }
      if (resolved.mode === 'redirect') {
        return sendReelMediaFailure(res, {
          id: rawIdentifier,
          shortcode: resolvedShortcode,
          status: 502,
          reason: 'R2_OBJECT_MISSING',
          detail: 'Stored R2 video URL failed https validation.',
        });
      }

      const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      const safeRange = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rawRange) ? rawRange : '';
      const upstreamHeaders = buildCleanUpstreamVideoHeaders(safeRange);

      // Fast Probe Cap: if using a cached non-R2 Instagram URL, skip immediately when `oe=` is expired
      // or cap the header probe strictly at 1500ms before falling straight back to ScrapeCreators!
      let upstreamRes: globalThis.Response | null = null;
      const firstUpstreamUrl = unescapeInstagramMediaUrl(resolved.upstreamVideoUrl);
      const shouldSkipCachedProbe =
        !forceFresh &&
        resolved.fromEphemeralCache &&
        isInstagramCdnUrlExpired(firstUpstreamUrl);

      if (!shouldSkipCachedProbe) {
        const firstAttemptTimeoutMs =
          !forceFresh && resolved.fromEphemeralCache
            ? STREAM_CACHED_IG_PROBE_TIMEOUT_MS
            : STREAM_UPSTREAM_HEADERS_TIMEOUT_MS;
        try {
          ({ response: upstreamRes } = await safeFetchPublicUrl(firstUpstreamUrl, {
            method: 'GET',
            headers: upstreamHeaders,
            maxRedirects: 5,
            timeoutMs: firstAttemptTimeoutMs,
            allowedHostCheck: isAllowedMediaSourceHost,
          }));
        } catch (firstFetchErr) {
          // If a cached IG URL failed/timed out at connect time, fall through to fresh ScrapeCreators lookup once
          if (forceFresh || !resolved.fromEphemeralCache) {
            throw firstFetchErr;
          }
        }
      }

      if ((!upstreamRes || !isValidUpstreamVideoResponse(upstreamRes)) && !forceFresh) {
        if (upstreamRes) {
          try {
            await upstreamRes.body?.cancel();
          } catch {
            // ignore
          }
        }
        clearResolvedStreamCacheEntry(resolved.reel.shortcode || rawIdentifier);
        const refreshed = await resolveReelStreamSource(rawIdentifier, {
          requireExistingInDb: false,
          triggerBackgroundR2Cache: true,
          forceFresh: true,
          urlHint,
          timeoutMs: STREAM_SCRAPECREATORS_TIMEOUT_MS,
        });
        resolvedShortcode = refreshed.reel.shortcode || resolvedShortcode;
        if (refreshed.mode === 'redirect' && isValidDirectR2VideoUrl(refreshed.redirectUrl)) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
          return res.redirect(302, refreshed.redirectUrl);
        }
        if (refreshed.mode === 'redirect') {
          return sendReelMediaFailure(res, {
            id: rawIdentifier,
            shortcode: resolvedShortcode,
            status: 502,
            reason: 'R2_OBJECT_MISSING',
            detail: 'Refreshed R2 video URL failed https validation.',
          });
        }
        resolved = refreshed;
        ({ response: upstreamRes } = await safeFetchPublicUrl(
          unescapeInstagramMediaUrl(resolved.upstreamVideoUrl),
          {
            method: 'GET',
            headers: upstreamHeaders,
            maxRedirects: 5,
            timeoutMs: STREAM_UPSTREAM_HEADERS_TIMEOUT_MS,
            allowedHostCheck: isAllowedMediaSourceHost,
          }
        ));
      }

      if (!upstreamRes || !isValidUpstreamVideoResponse(upstreamRes)) {
        const upstreamStatus = upstreamRes?.status ?? 502;
        const upstreamCt = upstreamRes?.headers.get('content-type') || 'unknown';
        if (upstreamRes) {
          try {
            await upstreamRes.body?.cancel();
          } catch {
            // ignore
          }
        }
        const expiredOrGone =
          upstreamStatus === 403 || upstreamStatus === 404 || upstreamStatus === 410;
        const reason: ReelMediaFailureReason = upstreamRes
          ? (`IG_CDN_ERROR_${upstreamStatus}` as ReelMediaFailureReason)
          : 'UPSTREAM_TIMEOUT';
        return sendReelMediaFailure(res, {
          id: rawIdentifier,
          shortcode: resolvedShortcode,
          status: expiredOrGone ? 410 : 502,
          reason,
          detail: `Upstream Instagram CDN returned HTTP ${upstreamStatus} (content-type=${upstreamCt})`,
        });
      }

      if (req.aborted || res.destroyed) {
        try {
          await upstreamRes.body?.cancel();
        } catch {
          // ignore
        }
        return;
      }

      const upstreamCt = (upstreamRes.headers.get('content-type') || '').toLowerCase();
      res.status(safeRange && upstreamRes.status === 206 ? 206 : 200);
      res.setHeader(
        'Content-Type',
        upstreamCt.startsWith('video/') ? upstreamCt : 'video/mp4'
      );
      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstreamRes.headers.get('content-range');
      if (safeRange && contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader(
        'Accept-Ranges',
        upstreamRes.headers.get('accept-ranges') || 'bytes'
      );
      res.setHeader('Cache-Control', 'private, max-age=300');

      if (!upstreamRes.body) {
        return res.end();
      }

      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as NodeWebReadableStream<Uint8Array>
      );
      const cleanup = () => {
        if (!nodeStream.destroyed) {
          nodeStream.destroy();
        }
      };
      req.on('close', cleanup);
      res.on('close', () => {
        if (!res.writableFinished) cleanup();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      nodeStream.pipe(res);
      return;
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (err instanceof ReelStreamUnavailableError) {
        return sendReelMediaFailure(res, {
          id: rawIdentifier,
          shortcode: err.shortcode || resolvedShortcode,
          status: err.statusCode,
          reason: err.reason,
          detail: err.details,
        });
      }
      const classified = classifyScrapeCreatorsLookupFailure(err);
      const effectiveStatus =
        classified.statusCode === 402
          ? 503
          : classified.statusCode >= 500 &&
              (classified.reason === 'SC_NO_VIDEO_URL' ||
                classified.reason === 'NOT_A_VIDEO_POST' ||
                classified.reason === 'DB_REEL_NOT_FOUND')
            ? classified.reason === 'DB_REEL_NOT_FOUND'
              ? 404
              : 422
            : classified.statusCode >= 500
              ? 422
              : classified.statusCode;
      return sendReelMediaFailure(res, {
        id: rawIdentifier,
        shortcode: resolvedShortcode,
        status: effectiveStatus,
        reason: classified.reason,
        detail: classified.detail,
        error:
          effectiveStatus === 404
            ? 'Reel not found.'
            : 'Video stream is currently unavailable for this Reel.',
      });
    }
  });

  /**
   * GET /api/reels/:shortcode/download?mode=full|video|audio
   * Authenticated reel export endpoint supporting:
   * - mode=full: direct lossless MP4 stream (video + audio, zero FFmpeg overhead)
   * - mode=video: lossless muted MP4 (video copy, audio stripped, faststart)
   * - mode=audio: extracted MP3 (or lossless M4A fallback); returns 422 NO_AUDIO_TRACK for silent reels
   */
  router.get(
    '/api/reels/:shortcode/download',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const ip = getTrustedClientIp(req);
      const actorId = req.user?.id || req.verifiedActor?.id;
      const actorKey = actorId ? `u:${actorId}` : `ip:${ip}`;
      if (!checkDownloadRateLimit(actorKey)) {
        res.setHeader('Retry-After', '30');
        return res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Too many download requests. Please wait a moment and try again.',
        });
      }
      await handleReelDownloadRequest(req, res);
    }
  );

  /**
   * GET /api/reels/:shortcode/thumb
   * Fast cached cover endpoint with single-flight deduplication:
   * - If `thumb_r2_url` exists in memory cache or Supabase -> immediate 302 redirect with `public, max-age=3600`.
   * - Concurrent requests for the same `:shortcode` share one single-flight upstream promise (strict 6s timeout).
   * - Streams validated image bytes with `ETag`, `304` support, and
   *   `Cache-Control: public, max-age=86400, stale-while-revalidate=604800`, while mirroring to R2 in background.
   */
  router.get('/api/reels/:shortcode/thumb', async (req: AuthRequest, res: Response) => {
    const ip = getTrustedClientIp(req);
    if (!checkStreamRateLimit(ip)) {
      return res.status(429).json({ error: 'Rate limit reached.', code: 'RATE_LIMITED' });
    }
    const shortcode = extractExactInstagramShortcode(req.params.shortcode);
    if (!shortcode) {
      return res.status(400).json({ error: 'Invalid shortcode.', code: 'INVALID_SHORTCODE' });
    }

    try {
      const forceFresh = req.query.fresh === '1' || req.query.fresh === 'true';

      // Fast path: in-memory direct R2 redirect cache (0 DB / 0 network hops)
      if (!forceFresh) {
        const cachedR2 = resolvedThumbR2Cache.get(shortcode);
        if (cachedR2 && cachedR2.expiresAt > Date.now()) {
          res.setHeader('Cache-Control', THUMB_CACHE_CONTROL_REDIRECT);
          return res.redirect(302, cachedR2.url);
        }
        if (cachedR2) {
          resolvedThumbR2Cache.delete(shortcode);
        }
      }

      const resolveSource = routerOpts?.resolveThumbSourceImpl ?? resolveReelThumbSource;
      const fetchThumbUpstream = async (url: string) => {
        if (routerOpts?.fetchThumbUpstreamImpl) {
          return routerOpts.fetchThumbUpstreamImpl(url, THUMB_UPSTREAM_TIMEOUT_MS);
        }
        return safeFetchPublicUrl(url, {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: '*/*',
          },
          maxRedirects: 5,
          timeoutMs: THUMB_UPSTREAM_TIMEOUT_MS,
          allowedHostCheck: isAllowedMediaSourceHost,
        });
      };

      const singleFlightKey = `${shortcode}:${forceFresh ? 'fresh' : 'cached'}`;
      let pending = inFlightThumbRequests.get(singleFlightKey);
      if (!pending) {
        pending = (async (): Promise<ThumbSingleFlightResult> => {
          let resolved = await resolveSource(shortcode, { forceFresh });
          if (!resolved) {
            return { kind: 'not_found' };
          }
          if (resolved.mode === 'redirect') {
            setBoundedMapEntry(
              resolvedThumbR2Cache,
              shortcode,
              { url: resolved.redirectUrl, expiresAt: Date.now() + THUMB_R2_MEM_CACHE_TTL_MS },
              THUMB_R2_MEM_CACHE_MAX
            );
            return { kind: 'redirect', url: resolved.redirectUrl };
          }

          let { response: imgRes } = await fetchThumbUpstream(resolved.upstreamThumbUrl);
          if (!imgRes.ok && !forceFresh) {
            resolved = await resolveSource(shortcode, { forceFresh: true });
            if (!resolved) {
              return { kind: 'not_found' };
            }
            if (resolved.mode === 'redirect') {
              setBoundedMapEntry(
                resolvedThumbR2Cache,
                shortcode,
                { url: resolved.redirectUrl, expiresAt: Date.now() + THUMB_R2_MEM_CACHE_TTL_MS },
                THUMB_R2_MEM_CACHE_MAX
              );
              return { kind: 'redirect', url: resolved.redirectUrl };
            }
            ({ response: imgRes } = await fetchThumbUpstream(resolved.upstreamThumbUrl));
          }

          if (!imgRes.ok) {
            return { kind: 'not_found' };
          }
          const rawContentType = (imgRes.headers.get('content-type') || '').toLowerCase();
          if (rawContentType && !rawContentType.startsWith('image/')) {
            return { kind: 'not_found' };
          }
          const buf = await readResponseBufferWithLimit(imgRes, MAX_IMAGE_BYTES);
          if (!buf || buf.byteLength < 256) {
            return { kind: 'not_found' };
          }
          const hasValidImageMagic =
            (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) || // JPEG
            (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) || // PNG
            (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) || // RIFF/WEBP
            (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) || // GIF
            (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70); // AVIF/HEIC
          if (!hasValidImageMagic) {
            return { kind: 'not_found' };
          }
          const digest = createHash('sha1').update(buf).digest('hex').slice(0, 16);
          const etag = `W/"${shortcode}-${buf.byteLength}-${digest}"`;
          return {
            kind: 'image',
            buffer: buf,
            contentType: rawContentType || 'image/jpeg',
            etag,
          };
        })()
          .catch((): ThumbSingleFlightResult => ({ kind: 'not_found' }))
          .finally(() => {
            if (inFlightThumbRequests.get(singleFlightKey) === pending) {
              inFlightThumbRequests.delete(singleFlightKey);
            }
          });
        inFlightThumbRequests.set(singleFlightKey, pending);
      }

      const outcome = await pending;
      if (outcome.kind === 'not_found') {
        return res.status(404).end();
      }
      if (outcome.kind === 'redirect') {
        res.setHeader('Cache-Control', THUMB_CACHE_CONTROL_REDIRECT);
        return res.redirect(302, outcome.url);
      }

      // Opportunistically backfill verified proxied thumbnail buffers (> 1KB) to persistent R2
      if (!routerOpts?.fetchThumbUpstreamImpl && outcome.buffer.byteLength > 1_024) {
        enqueueValidatedThumbBufferForR2Persist({
          shortcode,
          buffer: outcome.buffer,
          contentType: outcome.contentType,
          onMirrored: (r2Url) => {
            setBoundedMapEntry(
              resolvedThumbR2Cache,
              shortcode,
              { url: r2Url, expiresAt: Date.now() + THUMB_R2_MEM_CACHE_TTL_MS },
              THUMB_R2_MEM_CACHE_MAX
            );
          },
        });
      }

      res.setHeader('ETag', outcome.etag);
      res.setHeader('Cache-Control', THUMB_CACHE_CONTROL_STREAM);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      if (ifNoneMatch && ifNoneMatch === outcome.etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', outcome.contentType);
      return res.send(outcome.buffer);
    } catch {
      return res.status(404).end();
    }
  });

  /**
   * POST /api/reels/:shortcode/ensure-video
   * Resolves / caches MP4 video, falling back cleanly to direct stream proxy when R2 S3 is unavailable.
   */
  router.post(
    '/api/reels/:shortcode/ensure-video',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            details: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const result = await ensureReelVideoCached(shortcode, {
          allowStreamProxyFallback: true,
        });
        return res.json(result);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err || 'Unable to cache video.');
        console.warn(`[ReelsEnsureVideo] Failed for ${req.params.shortcode}:`, detail);
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, details: detail, code });
      }
    }
  );

  /**
   * POST /api/reels/:shortcode/vault (backward-compatible per-shortcode toggle backed by user_vault_reels)
   */
  router.post(
    '/api/reels/:shortcode/vault',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = getAuthenticatedUserId(req);
        const isGuest = req.verifiedActor?.kind === 'guest' || !userId || userId === 'guest';
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const saved = body.saved !== false;
        const profileId =
          typeof body.profileId === 'string' && body.profileId.trim()
            ? body.profileId.trim().slice(0, 120)
            : 'default';
        const creatorDna =
          body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)
            ? (body.creatorDna as Record<string, unknown>)
            : null;
        if (!saved && userId) {
          cancelVaultAutoAnalysis({ userId, shortcode });
        }
        const reel = await toggleReelVaultSaved(shortcode, saved, {
          userId,
          savedFrom: 'manual',
        });
        if (!reel) {
          return res.status(404).json({
            error: 'Reel not found in database.',
            code: 'REEL_NOT_FOUND',
          });
        }
        let analysisStatus: 'idle' | 'queued' | 'analyzing' | 'ready' | 'failed' = 'idle';
        if (saved && userId) {
          const existingReady =
            reel.analysis_status === 'ready' && Boolean(reel.dna_adapt_prep_json);
          if (existingReady) {
            analysisStatus = 'ready';
          } else {
            const queued = enqueueVaultAutoAnalysis({
              userId,
              profileId,
              shortcode,
              isGuest,
              creatorDna,
              uiLanguage: getRequestUiLanguage(req),
            });
            analysisStatus = queued.status;
          }
        }
        return res.json({
          reel: { ...reel, analysis_status: analysisStatus },
          analysisStatus,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/:shortcode/refresh-stats
   * Pulls fresh live Instagram stats (`include_play_count=true`, omitting `cache_max_age` by default).
   */
  router.post(
    '/api/reels/:shortcode/refresh-stats',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const useCachedWindow = body.live === false || req.query.live === '0' || req.query.live === 'false';
        const reel = await refreshSingleReelStats(
          shortcode,
          useCachedWindow ? { cacheMaxAge: '1d', live: false } : { cacheMaxAge: null, live: true }
        );
        return res.json({ reel });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/reels/:shortcode/transcript
   */
  router.post(
    '/api/reels/:shortcode/transcript',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const result = await ensureReelTranscript(shortcode);
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        const rawMsg = err instanceof Error ? err.message : String(err || '');
        const isNotFound = status === 404 || /not found|404|does not exist/i.test(rawMsg);
        const isUnplayableOrNoSpeech =
          status === 422 ||
          /no transcript|transcript.*unavailable|not a video|private|expired|unable to extract|audio|422|410/i.test(
            rawMsg
          );
        const safeStatus = isNotFound ? 404 : isUnplayableOrNoSpeech || status >= 500 ? 422 : status;
        const reason = isNotFound
          ? 'REEL_NOT_FOUND'
          : isUnplayableOrNoSpeech
            ? 'TRANSCRIPT_UNAVAILABLE'
            : code || 'TRANSCRIPT_UNAVAILABLE';
        const message = isNotFound
          ? 'Reel not found.'
          : 'No spoken transcript could be extracted for this Reel right now.';
        return res.status(safeStatus).json({
          ok: false,
          reason,
          message,
          error: error || message,
          code: reason,
        });
      }
    }
  );

  /**
   * POST /api/reels/:shortcode/analyze
   * In-Popup AI Video Breakdown (Outcome 5):
   * - If `ai_breakdown` already exists in Supabase and `force !== true`, returns it immediately (0 AI tokens).
   * - Otherwise gathers transcript + caption + outlier metrics, generates a structured 6-part creator breakdown,
   *   saves to `global_reels.ai_breakdown`, and returns `{ breakdown, reel, cached }`.
   */
  router.post(
    '/api/reels/:shortcode/analyze',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({
            error: 'Invalid Instagram Reel shortcode.',
            code: 'INVALID_SHORTCODE',
          });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const force = body.force === true;
        const uiLanguage = getRequestUiLanguage(req);
        const userId = getAuthenticatedUserId(req);
        // Single-flight coalescing: if Vault background Layer 1 is already analyzing this shortcode,
        // wait briefly for it to persist ai_breakdown/deep_analysis_json instead of starting a duplicate Gemini call.
        if (!force) {
          if (uiLanguage === 'en') {
            await awaitInFlightVaultAnalysisForShortcode(shortcode, { timeoutMs: 12_000 }).catch(
              () => null
            );
          }
          // Smart Cache Guard: check language-isolated cache FIRST -> return cached analysis for 0 credits!
          const cachedResult = await checkCachedReelBreakdown(
            shortcode,
            {
              ...(routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : {}),
              uiLanguage,
            }
          );
          if (cachedResult) {
            const tierCtx = await resolveRadarTierContext(req);
            const actor = resolveCreditActor(req);
            let breakdownCreditEligible = false;
            if (actor.userId && !isOwnerUnlimitedEmail(actor.email)) {
              breakdownCreditEligible = await hasRecentPaidBreakdownForReel({
                userId: actor.userId,
                shortcode,
                store: resolveCreditStore(),
              }).catch(() => false);
            }
            res.setHeader('X-Credits-Deducted', '0');
            res.setHeader('X-Plan-Tier', tierCtx.planTier);
            return res.json({
              ...cachedResult,
              breakdownCreditEligible,
              effectiveAdaptCost: breakdownCreditEligible
                ? Math.max(1, 5 - BREAKDOWN_CREDIT_OFFSET_AMOUNT)
                : 5,
            });
          }
        }
        const { result, reservation } = await withCredits(
          req,
          'reel_deep_analyze',
          async () =>
            runAnalyzeReel(
              shortcode,
              {
                force,
                uiLanguage,
              },
              routerOpts?.getSupabaseClient ? { supabase: resolveSupabase() } : undefined
            ),
          {
            res,
            store: resolveCreditStore(),
            metadata: { route: 'POST /api/reels/:shortcode/analyze', shortcode, force, uiLanguage },
          }
        );
        const breakdownCreditEligible = !reservation.ownerBypass;
        return res.json({
          ...result,
          breakdownCreditEligible,
          effectiveAdaptCost: breakdownCreditEligible
            ? Math.max(1, 5 - BREAKDOWN_CREDIT_OFFSET_AMOUNT)
            : 5,
        });
      } catch (err) {
        if (sendBillingGuardError(res, err)) return;
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/reels/:shortcode/adapt-cost
   * Lightweight 0-credit check returning whether this user has already paid for a
   * deep breakdown of the reel within the offset window.
   */
  router.get(
    '/api/reels/:shortcode/adapt-cost',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const shortcode = extractExactInstagramShortcode(req.params.shortcode);
        if (!shortcode) {
          return res.status(400).json({ error: 'Invalid shortcode' });
        }
        const actor = resolveCreditActor(req);
        const breakdownCreditEligible =
          actor.userId && !isOwnerUnlimitedEmail(actor.email)
            ? await hasRecentPaidBreakdownForReel({
                userId: actor.userId,
                shortcode,
                store: resolveCreditStore(),
              }).catch(() => false)
            : false;
        const offsetAmount = breakdownCreditEligible ? BREAKDOWN_CREDIT_OFFSET_AMOUNT : 0;
        return res.json({
          shortcode,
          breakdownCreditEligible,
          breakdownCreditOffset: offsetAmount,
          originalAdaptCost: 5,
          effectiveAdaptCost: Math.max(1, 5 - offsetAmount),
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * POST /api/admin/video-radar/purge-filtered
   * Admin-only maintenance endpoint: scans existing `global_reels` against
   * `evaluateReelLanguageAndQuality` (default "English") and removes rejected rows.
   */
  router.post(
    '/api/admin/video-radar/purge-filtered',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const targetLanguage =
          typeof body.targetLanguage === 'string' && body.targetLanguage.trim()
            ? normalizeTargetLanguage(body.targetLanguage.trim().slice(0, 48))
            : 'English';
        const dryRun = body.dryRun === true;
        const maxScan = parseOptionalNumber(body.maxScan, { min: 1, max: 20_000 });
        const result = await purgeFilteredGlobalReels({
          targetLanguage,
          dryRun,
          maxScan,
        });
        return res.json(result);
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ error, code });
      }
    }
  );

  /**
   * GET /api/reels/blueprint-example
   * Lightweight lookup of up to 2 verified global_reels examples matching a Proven Blueprint format & active niche.
   * Strictly excludes `is_shock_or_graphic = true`, `is_low_craft = true`, and `media_unavailable = true`.
   */
  router.get(
    '/api/reels/blueprint-example',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const blueprintId =
          typeof req.query.blueprintId === 'string' ? req.query.blueprintId.trim().slice(0, 80) : '';
        const blueprint = getProvenScriptBlueprintById(blueprintId);
        if (!blueprint) {
          return res.status(400).json({
            ok: false,
            error: 'Invalid or unknown blueprintId.',
            code: 'INVALID_BLUEPRINT_ID',
          });
        }

        const niche =
          typeof req.query.niche === 'string' ? req.query.niche.trim().slice(0, 120) : '';
        const supabase = resolveSupabase();
        const clips = await querySafeBlueprintExampleClips({
          supabase,
          blueprint,
          niche,
          limit: 2,
        });

        return res.json({
          ok: true,
          blueprintId: blueprint.id,
          clips,
          hasClips: clips.length > 0,
        });
      } catch (err) {
        const { status, error, code } = classifyReelsRouteError(err);
        return res.status(status).json({ ok: false, error, code });
      }
    }
  );

  return router;
}

export async function querySafeBlueprintExampleClips(params: {
  supabase: SupabaseClient | null;
  blueprint: ProvenScriptBlueprint;
  niche?: string;
  limit?: number;
}): Promise<BlueprintReferenceClipExample[]> {
  const { supabase, blueprint, niche = '', limit = 2 } = params;
  if (!supabase) return [];

  const targetFormats = new Set(blueprint.matchFormats.map((f) => f.toLowerCase()));
  const nicheTokens = niche
    .toLowerCase()
    .split(/[\s,/|&+]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  interface RawExampleRow {
    shortcode?: string | null;
    creator_handle?: string | null;
    title?: string | null;
    caption?: string | null;
    views?: number | null;
    outlier_score?: number | null;
    video_format?: string | null;
    duration_sec?: number | null;
    thumb_r2_url?: string | null;
    video_r2_url?: string | null;
    permalink?: string | null;
    verified_niche?: string | null;
    niche_tags?: string[] | null;
    niche_clusters?: string[] | null;
    is_shock_or_graphic?: boolean | null;
    is_low_craft?: boolean | null;
    media_unavailable?: boolean | null;
  }

  let rows: RawExampleRow[] = [];

  try {
    let q = supabase
      .from('global_reels')
      .select(
        'shortcode,creator_handle,title,caption,views,outlier_score,video_format,duration_sec,thumb_r2_url,video_r2_url,permalink,verified_niche,niche_tags,niche_clusters,is_shock_or_graphic,is_low_craft,media_unavailable'
      );

    if (typeof (q as unknown as { not?: unknown }).not === 'function') {
      q = q.not('is_shock_or_graphic', 'is', true).not('is_low_craft', 'is', true);
    }
    if (typeof (q as unknown as { or?: unknown }).or === 'function') {
      q = q.or('media_unavailable.is.null,media_unavailable.eq.false');
    }
    if (
      blueprint.matchFormats.length > 0 &&
      typeof (q as unknown as { in?: unknown }).in === 'function'
    ) {
      q = q.in('video_format', blueprint.matchFormats);
    }

    const { data, error } = await q
      .order('outlier_score', { ascending: false, nullsFirst: false })
      .limit(24);

    if (!error && Array.isArray(data)) {
      rows = data as RawExampleRow[];
    }
  } catch {
    rows = [];
  }

  // Soft format-broad fallback inside verified non-shock/non-low-craft pool if format tag pool was sparse
  if (rows.length === 0) {
    try {
      let q2 = supabase
        .from('global_reels')
        .select(
          'shortcode,creator_handle,title,caption,views,outlier_score,video_format,duration_sec,thumb_r2_url,video_r2_url,permalink,verified_niche,niche_tags,niche_clusters,is_shock_or_graphic,is_low_craft,media_unavailable'
        );
      if (typeof (q2 as unknown as { not?: unknown }).not === 'function') {
        q2 = q2.not('is_shock_or_graphic', 'is', true).not('is_low_craft', 'is', true);
      }
      if (typeof (q2 as unknown as { or?: unknown }).or === 'function') {
        q2 = q2.or('media_unavailable.is.null,media_unavailable.eq.false');
      }
      const { data } = await q2
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(24);
      if (Array.isArray(data)) {
        rows = data as RawExampleRow[];
      }
    } catch {
      rows = [];
    }
  }

  // Hard JS safety & media availability guard (never return shock/low-craft or unplayable rows)
  const safeRows = rows.filter((row) => {
    if (!row || !row.shortcode) return false;
    if (row.is_shock_or_graphic === true) return false;
    if (row.is_low_craft === true) return false;
    if (row.media_unavailable === true) return false;
    return true;
  });

  const scored = safeRows.map((row) => {
    let score = Number(row.outlier_score || 0);
    const fmt = String(row.video_format || '').toLowerCase();
    if (fmt && targetFormats.has(fmt)) score += 20;
    if (getSafeR2MediaUrl(row.video_r2_url)) score += 8;
    if (nicheTokens.length > 0) {
      const text = [
        row.verified_niche || '',
        ...(Array.isArray(row.niche_tags) ? row.niche_tags : []),
        ...(Array.isArray(row.niche_clusters) ? row.niche_clusters : []),
        row.caption || '',
      ]
        .join(' ')
        .toLowerCase();
      const matchedTokens = nicheTokens.filter((t) => text.includes(t)).length;
      score += matchedTokens * 12;
    }
    return { row, score };
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, Math.max(1, Math.min(4, limit))).map(({ row }) => {
    const shortcode = String(row.shortcode || '').trim();
    const handle = String(row.creator_handle || '').replace(/^@+/, '').trim() || 'creator';
    const rawCaption = String(row.caption || row.title || '').replace(/\s+/g, ' ').trim();
    const thumbUrl =
      getSafeR2MediaUrl(row.thumb_r2_url) || `/api/reels/${encodeURIComponent(shortcode)}/thumb`;
    const videoUrl =
      getSafeR2MediaUrl(row.video_r2_url) || `/api/reels/${encodeURIComponent(shortcode)}/stream`;
    return {
      shortcode,
      handle,
      title: String(row.title || rawCaption.slice(0, 80) || `${blueprint.name} Example`).trim(),
      captionSnippet: rawCaption.slice(0, 140),
      views: Number(row.views || 0),
      outlierScore:
        typeof row.outlier_score === 'number' && Number.isFinite(row.outlier_score)
          ? Number(row.outlier_score.toFixed(1))
          : null,
      videoFormat: row.video_format || null,
      durationSec:
        typeof row.duration_sec === 'number' && Number.isFinite(row.duration_sec)
          ? Math.round(row.duration_sec)
          : null,
      thumbUrl,
      videoUrl,
      permalink:
        String(row.permalink || '').trim() || `https://www.instagram.com/reel/${shortcode}/`,
    };
  });
}

