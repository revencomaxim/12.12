import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  ScrapeCreatorsNotConfiguredError,
  scrapeCreatorsFetch,
} from '../../../server/scrapeCreatorsPool.ts';
import {
  evaluateReelLanguageAndQuality,
} from '../../../server/reelLanguageQualityFilter.ts';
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
  enqueueReelsForBackgroundR2Mirror,
  getSupabaseAdminClient,
  normalizeInstagramHandle,
  parseScrapeCreatorsPopularSearchPayload,
  parseScrapeCreatorsUserReelsPayload,
  rememberEphemeralMediaUrls,
  type GlobalReelRow,
  type ParsedScrapeCreatorsReel,
} from '../reelsDatabaseService.ts';
import {
  buildSafeRadarSearchQuery,
  type DnaRadarPlan,
  type VideoRadarScope,
} from './dnaRadarPlanner.ts';
import type { RadarTasteProfile } from './radarTasteService.ts';

export type RadarScoutChannel = 'creator_match' | 'open_discovery' | 'adjacent_craft';

export interface RadarScoutReelRow extends GlobalReelRow {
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
  queriesUsed: string[];
  keysExhausted: boolean;
  rateLimited: boolean;
  error?: string;
}

const CLUSTER_SCOUT_COOLDOWN_MS = 3 * 60_000; // 3 minutes per cluster/scope/lang
const CLUSTER_SCOUT_LOCK_TTL_MS = 60_000;
const SCOUT_MAP_MAX_ENTRIES = 500;
const COLD_WAVE_TIMEOUT_MS = 9_000;
const BACKGROUND_CALL_TIMEOUT_MS = 14_000;

interface InFlightClusterScoutEntry {
  promise: Promise<RadarScoutResult>;
  createdAt: number;
}

const inFlightClusterScouts = new Map<string, InFlightClusterScoutEntry>();
const lastClusterScoutAt = new Map<string, number>();
const queryPageCursorMap = new Map<string, number>();

export function clearRadarScoutStateForTests(): void {
  inFlightClusterScouts.clear();
  lastClusterScoutAt.clear();
  queryPageCursorMap.clear();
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

const OPTIONAL_V2_REEL_COLUMNS = [
  'niche_clusters',
  'language',
  'scout_channel',
  'video_format',
  'video_format_secondary',
  'format_source',
  'format_confidence',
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

function nextQueryPage(queryKey: string, requestedPage?: number): number {
  if (typeof requestedPage === 'number' && Number.isFinite(requestedPage) && requestedPage >= 1) {
    const clamped = clampSearchPage(requestedPage);
    setBoundedMapEntry(queryPageCursorMap, queryKey, clamped, SCOUT_MAP_MAX_ENTRIES);
    return clamped;
  }
  const prev = touchBoundedMapEntry(queryPageCursorMap, queryKey) ?? 0;
  const next = prev >= SCRAPECREATORS_SEARCH_MAX_PAGE ? 1 : prev + 1;
  setBoundedMapEntry(queryPageCursorMap, queryKey, next, SCOUT_MAP_MAX_ENTRIES);
  return next;
}

async function fetchScoutJson(
  pathAndQuery: string,
  opts: {
    timeoutMs: number;
    signal?: AbortSignal;
    deps?: RadarScoutDependencies;
  }
): Promise<unknown> {
  if (opts.deps?.scrapeJsonImpl) {
    return opts.deps.scrapeJsonImpl(pathAndQuery, {
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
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
  return json;
}

function pickMarketRegion(regions: readonly string[], seedIdx: number): string {
  const safe = regions.length > 0 ? regions : ['US', 'GB', 'CA', 'AU'];
  return safe[Math.abs(seedIdx) % safe.length] || 'US';
}

/**
 * Evaluates a parsed reel against the strict deterministic Language + Anti-Meme / Creator-Craft Gate
 * (<5ms per batch) and tags `video_format` before persistence.
 */
export function filterAndNormalizeScoutedReel(params: {
  parsed: ParsedScrapeCreatorsReel;
  plan: DnaRadarPlan;
  clusters: string[];
  scoutChannel: RadarScoutChannel;
  formatFilter?: VideoRadarFormatFilter;
  queryTag?: string;
  creatorMedianViews?: number;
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
      views: parsed.views,
      likes: parsed.likes,
      comments: parsed.comments,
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
  const engagementRate = computeEngagementRate(views, likes, comments);
  const title = deriveHumanReadableReelTitle(parsed.caption || parsed.title, handle, shortcode);

  const fmt = classifyReelFormatDeterministic({
    title,
    caption: parsed.caption,
    search_tags: params.queryTag ? [params.queryTag] : [],
    audio_title: parsed.audioTitle ?? null,
    audio_artist: parsed.audioArtist ?? null,
    audio_is_original: parsed.isOriginalAudio ?? null,
    duration_sec: parsed.durationSec ?? null,
  });

  const searchTags = attachCachedFormatsToSearchTags(
    [
      ...(params.queryTag ? [params.queryTag.toLowerCase()] : []),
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
    trend_keywords: params.queryTag ? [params.queryTag] : clusters,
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
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: nowIso,
  };

  return { accepted: true, row };
}

async function upsertScoutedCreators(
  supabase: SupabaseClient | null,
  creators: Array<{
    handle: string;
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
    if (!deduped.has(h)) deduped.set(h, { ...c, handle: h });
  }

  let payload: Array<Record<string, unknown>> = Array.from(deduped.values()).map((c) => ({
    handle: c.handle,
    full_name: c.fullName || null,
    followers_count: Math.max(0, Math.round(c.followersCount || 0)),
    median_views: Math.max(0, Math.round(c.medianViews || 0)),
    niche_tags: c.nicheClusters,
    niche_clusters: c.nicheClusters,
    dna_archetypes: c.archetypes,
    language: c.language,
    creator_quality_score: 0.8,
    ...(c.pulledReelsNow ? { last_reels_pulled_at: nowIso, last_synced_at: nowIso } : {}),
    updated_at: nowIso,
  }));

  for (let attempt = 0; attempt < 5; attempt += 1) {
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

async function bulkUpsertScoutedReels(
  supabase: SupabaseClient | null,
  reels: RadarScoutReelRow[]
): Promise<void> {
  if (!supabase || reels.length === 0) return;

  const byCode = new Map<string, RadarScoutReelRow>();
  for (const r of reels) {
    const code = String(r.shortcode || '').trim();
    if (code && !byCode.has(code)) byCode.set(code, r);
  }

  let payload: Array<Record<string, unknown>> = Array.from(byCode.values()).map((r) => {
    const rec: Record<string, unknown> = {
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
      ...(typeof r.duration_sec === 'number' ? { duration_sec: r.duration_sec } : {}),
      ...(r.audio_id ? { audio_id: r.audio_id } : {}),
      ...(r.audio_title ? { audio_title: r.audio_title } : {}),
      ...(r.audio_artist ? { audio_artist: r.audio_artist } : {}),
      ...(typeof r.audio_is_original === 'boolean'
        ? { audio_is_original: r.audio_is_original }
        : {}),
      language: r.language || 'en',
      scout_channel: r.scout_channel || 'open_discovery',
      is_low_craft: false,
      updated_at: r.updated_at || new Date().toISOString(),
    };
    return rec;
  });

  for (let attempt = 0; attempt < 6; attempt += 1) {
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
 * Selects the stalest DNA-matched creators from `global_creators` (`ORDER BY last_reels_pulled_at ASC NULLS FIRST`)
 * so Track A rotates broadly and never hammers the same few handles.
 */
async function selectStaleMatchingCreators(
  supabase: SupabaseClient | null,
  clusters: string[],
  languageCode: string,
  limit = 2
): Promise<Array<{ handle: string; median_views: number }>> {
  if (!supabase || clusters.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from('global_creators')
      .select('handle, median_views, last_reels_pulled_at')
      .overlaps('niche_clusters', clusters)
      .eq('language', languageCode)
      .order('last_reels_pulled_at', { ascending: true, nullsFirst: true })
      .limit(limit);
    if (!error && Array.isArray(data) && data.length > 0) {
      return (data as Array<{ handle?: string; median_views?: number }>)
        .map((r) => ({
          handle: normalizeInstagramHandle(r.handle || ''),
          median_views: Number(r.median_views || 0),
        }))
        .filter((r) => Boolean(r.handle));
    }
  } catch {
    // Fall through to legacy niche_tags fallback
  }

  try {
    const { data, error } = await supabase
      .from('global_creators')
      .select('handle, median_views, last_synced_at')
      .overlaps('niche_tags', clusters)
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .limit(limit);
    if (!error && Array.isArray(data)) {
      return (data as Array<{ handle?: string; median_views?: number }>)
        .map((r) => ({
          handle: normalizeInstagramHandle(r.handle || ''),
          median_views: Number(r.median_views || 0),
        }))
        .filter((r) => Boolean(r.handle));
    }
  } catch {
    // ignore
  }
  return [];
}

function extractHandlesFromProfileSearch(payload: unknown): Array<{
  handle: string;
  fullName: string | null;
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

  const out: Array<{ handle: string; fullName: string | null; followersCount: number }> = [];
  for (const item of rawList) {
    const u = (item?.user && typeof item.user === 'object' ? item.user : item) as Record<
      string,
      unknown
    >;
    const handle = normalizeInstagramHandle(
      String(u.username || u.handle || '')
    );
    if (!handle) continue;
    const fullName = typeof u.full_name === 'string' ? u.full_name.trim() : null;
    const bio = typeof u.biography === 'string' ? u.biography : '';
    const quality = evaluateReelLanguageAndQuality(
      {
        caption: `${fullName || ''} ${bio}`.trim(),
        creatorHandle: handle,
        creatorName: fullName,
        creatorBio: bio,
      },
      'English',
      { requireNarrativeSubstance: false }
    );
    if (!quality.allowed) continue;

    const followers = Number(u.follower_count ?? u.followers_count ?? 0);
    out.push({
      handle,
      fullName,
      followersCount: Number.isFinite(followers) ? followers : 0,
    });
    if (out.length >= 6) break;
  }
  return out;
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
  mode: 'cold_wave' | 'background_refill';
  requestedPage?: number;
  tasteProfile?: RadarTasteProfile | null;
  deps?: RadarScoutDependencies;
}): Promise<RadarScoutResult> {
  const { plan, scope, freshPull = false, mode, deps, tasteProfile } = params;
  const formatFilter = normalizeVideoRadarFormat(params.formatFilter);
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient(deps?.env);
  const nowIso = new Date().toISOString();
  const timeoutMs = mode === 'cold_wave' ? COLD_WAVE_TIMEOUT_MS : BACKGROUND_CALL_TIMEOUT_MS;

  const targetClusters =
    scope === 'adjacent_craft' ? plan.adjacentClusters : plan.nicheClusters;

  const controller = new AbortController();
  const globalDeadline = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, timeoutMs);

  let apiCallsMade = 0;
  let filteredOffLanguageCount = 0;
  let filteredMemeSpamCount = 0;
  let keysExhausted = false;
  let rateLimited = false;
  let lastError: string | undefined;
  const queriesUsed: string[] = [];

  const creatorMatchRows: RadarScoutReelRow[] = [];
  const openDiscoveryRows: RadarScoutReelRow[] = [];
  const adjacentCraftRows: RadarScoutReelRow[] = [];
  const seenCodesInRun = new Set<string>();

  const recordParsedReels = (
    parsedList: ParsedScrapeCreatorsReel[],
    channel: RadarScoutChannel,
    queryTag?: string,
    creatorMedianViews?: number
  ) => {
    const targetArr =
      channel === 'creator_match'
        ? creatorMatchRows
        : channel === 'adjacent_craft'
          ? adjacentCraftRows
          : openDiscoveryRows;

    for (const parsed of parsedList) {
      const code = String(parsed.shortcode || '').trim();
      if (!code || seenCodesInRun.has(code)) continue;
      const evaluated = filterAndNormalizeScoutedReel({
        parsed,
        plan,
        clusters: targetClusters,
        scoutChannel: channel,
        formatFilter,
        queryTag,
        creatorMedianViews,
        nowIso,
      });
      if (!evaluated.accepted) {
        if (evaluated.category === 'off_language') filteredOffLanguageCount += 1;
        else if (evaluated.category === 'meme_spam') filteredMemeSpamCount += 1;
        continue;
      }
      seenCodesInRun.add(code);
      targetArr.push(evaluated.row);
    }
  };

  const buildSearchPath = (rawQuery: string, regionIdx: number): { path: string; cleanQuery: string } => {
    const safeQuery = buildSafeRadarSearchQuery(rawQuery, formatFilter);
    const pageKey = `${scope}:${plan.targetLanguageCode}:${safeQuery.toLowerCase()}`;
    const page = nextQueryPage(pageKey, params.requestedPage);
    const region = pickMarketRegion(plan.marketRegions, regionIdx + page);
    const qs = new URLSearchParams();
    qs.set('query', safeQuery);
    qs.set('page', String(page));
    qs.set('region', region);
    // Routine background scouts use cache_max_age to save ScrapeCreators credits; omit on explicit freshPull.
    // NEVER combine date_posted with start_date/end_date.
    if (!freshPull) {
      qs.set('cache_max_age', '12h');
    }
    return {
      path: `/v2/instagram/reels/search?${qs.toString()}`,
      cleanQuery: safeQuery,
    };
  };

  const handleCallError = (err: unknown) => {
    if (err instanceof AllScrapeCreatorsKeysExhaustedError) {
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
      // Track C: Adjacent high-craft creative storytelling searches (2 parallel queries in cold_wave, 3 in background)
      const adjCount = mode === 'cold_wave' ? 2 : 3;
      const rotationOffset = Math.floor(Date.now() / 60_000) % Math.max(1, plan.adjacentCraftQueries.length);
      const selectedAdj = Array.from({ length: adjCount }, (_, i) => {
        const idx = (rotationOffset + i) % Math.max(1, plan.adjacentCraftQueries.length);
        return plan.adjacentCraftQueries[idx] || 'visual essay breakdown';
      });

      await Promise.all(
        selectedAdj.map(async (q, idx) => {
          if (controller.signal.aborted || keysExhausted || rateLimited) return;
          const { path, cleanQuery } = buildSearchPath(q, idx);
          queriesUsed.push(cleanQuery);
          try {
            apiCallsMade += 1;
            const payload = await fetchScoutJson(path, {
              timeoutMs,
              signal: controller.signal,
              deps,
            });
            const parsed = parseScrapeCreatorsPopularSearchPayload(payload);
            recordParsedReels(parsed.reels, 'adjacent_craft', q);
          } catch (err) {
            handleCallError(err);
          }
        })
      );
    } else {
      // MY NICHE: STRICT HYBRID SOURCING
      // Wave 1 (cold_wave): 1 Track A (creator_match) + 2 Track B (open_discovery) in parallel
      // Background refill: up to 2 Track A + 3 Track B in parallel
      const staleCreators = await selectStaleMatchingCreators(
        supabase,
        targetClusters,
        plan.targetLanguageCode,
        mode === 'cold_wave' ? 1 : 2
      );

      const openQueryCount = mode === 'cold_wave' ? 2 : 3;
      const rotationOffset =
        (Math.floor(Date.now() / 30_000) + (params.requestedPage || 0)) %
        Math.max(1, plan.openDiscoveryQueries.length);
      const selectedOpenQueries = Array.from({ length: openQueryCount }, (_, i) => {
        const idx = (rotationOffset + i) % Math.max(1, plan.openDiscoveryQueries.length);
        return plan.openDiscoveryQueries[idx] || `${plan.primaryNiche} breakdown`;
      });

      // Dedicate AT MOST 1 open_discovery query in this cycle to Creator DNA + top learned angle/format
      if (tasteProfile && tasteProfile.signalCount > 0 && selectedOpenQueries.length > 0) {
        const learnedAngle = tasteProfile.summary.topAngles[0] || '';
        const learnedFormat = tasteProfile.summary.topFormats[0]
          ? tasteProfile.summary.topFormats[0].replace(/_/g, ' ')
          : '';
        const tasteHint = learnedAngle || learnedFormat;
        if (tasteHint) {
          const baseTerm = plan.nicheClusters[0]?.replace(/-/g, ' ') || plan.primaryNiche;
          const combinedQuery = buildSafeRadarSearchQuery(`${baseTerm} ${tasteHint}`);
          if (combinedQuery) {
            selectedOpenQueries[selectedOpenQueries.length - 1] = combinedQuery;
          }
        }
      }

      const tasks: Array<Promise<void>> = [];

      // Track A — DNA-Matched Creator Scouting (~40–45% supply)
      if (staleCreators.length > 0) {
        for (const creator of staleCreators) {
          tasks.push(
            (async () => {
              if (controller.signal.aborted || keysExhausted || rateLimited) return;
              const qs = new URLSearchParams();
              qs.set('handle', creator.handle);
              if (!freshPull) qs.set('cache_max_age', '12h');
              queriesUsed.push(`@${creator.handle}`);
              try {
                apiCallsMade += 1;
                const payload = await fetchScoutJson(`/v1/instagram/user/reels?${qs.toString()}`, {
                  timeoutMs,
                  signal: controller.signal,
                  deps,
                });
                const parsedReels = parseScrapeCreatorsUserReelsPayload(payload, creator.handle);
                const median =
                  creator.median_views > 0
                    ? creator.median_views
                    : computeMedianViews(
                        parsedReels
                          .map((r) => r.views)
                          .filter((v): v is number => typeof v === 'number' && v > 0)
                      );
                recordParsedReels(parsedReels.slice(0, 12), 'creator_match', `@${creator.handle}`, median);
                await upsertScoutedCreators(
                  supabase,
                  [
                    {
                      handle: creator.handle,
                      medianViews: median,
                      nicheClusters: targetClusters,
                      archetypes: plan.archetypes,
                      language: plan.targetLanguageCode,
                      pulledReelsNow: true,
                    },
                  ],
                  nowIso
                );
              } catch (err) {
                handleCallError(err);
              }
            })()
          );
        }
      } else {
        // Discover matching creators first, save to global_creators, and pull top creator's reels
        const creatorSeed =
          plan.creatorDiscoveryQueries[rotationOffset % Math.max(1, plan.creatorDiscoveryQueries.length)] ||
          plan.primaryNiche;
        tasks.push(
          (async () => {
            if (controller.signal.aborted || keysExhausted || rateLimited) return;
            const qs = new URLSearchParams();
            qs.set('query', creatorSeed);
            if (!freshPull) qs.set('cache_max_age', '24h');
            queriesUsed.push(`creator:${creatorSeed}`);
            try {
              apiCallsMade += 1;
              const profilePayload = await fetchScoutJson(
                `/v1/instagram/search/profiles?${qs.toString()}`,
                { timeoutMs, signal: controller.signal, deps }
              );
              const discovered = extractHandlesFromProfileSearch(profilePayload);
              if (discovered.length > 0) {
                await upsertScoutedCreators(
                  supabase,
                  discovered.map((c) => ({
                    handle: c.handle,
                    fullName: c.fullName,
                    followersCount: c.followersCount,
                    nicheClusters: targetClusters,
                    archetypes: plan.archetypes,
                    language: plan.targetLanguageCode,
                  })),
                  nowIso
                );
                const lead = discovered[0];
                if (!controller.signal.aborted && !keysExhausted && !rateLimited) {
                  const reelQs = new URLSearchParams({ handle: lead.handle });
                  if (!freshPull) reelQs.set('cache_max_age', '12h');
                  apiCallsMade += 1;
                  const reelPayload = await fetchScoutJson(
                    `/v1/instagram/user/reels?${reelQs.toString()}`,
                    { timeoutMs, signal: controller.signal, deps }
                  );
                  const parsedReels = parseScrapeCreatorsUserReelsPayload(reelPayload, lead.handle);
                  const median = computeMedianViews(
                    parsedReels
                      .map((r) => r.views)
                      .filter((v): v is number => typeof v === 'number' && v > 0)
                  );
                  recordParsedReels(parsedReels.slice(0, 12), 'creator_match', `@${lead.handle}`, median);
                  await upsertScoutedCreators(
                    supabase,
                    [
                      {
                        handle: lead.handle,
                        fullName: lead.fullName,
                        followersCount: lead.followersCount,
                        medianViews: median,
                        nicheClusters: targetClusters,
                        archetypes: plan.archetypes,
                        language: plan.targetLanguageCode,
                        pulledReelsNow: true,
                      },
                    ],
                    nowIso
                  );
                }
              }
            } catch (err) {
              handleCallError(err);
            }
          })()
        );
      }

      // Track B — Open DNA Discovery Scouting (~55–60% supply from new / untracked creators)
      for (let i = 0; i < selectedOpenQueries.length; i += 1) {
        const q = selectedOpenQueries[i];
        tasks.push(
          (async () => {
            if (controller.signal.aborted || keysExhausted || rateLimited) return;
            const { path, cleanQuery } = buildSearchPath(q, i);
            queriesUsed.push(cleanQuery);
            try {
              apiCallsMade += 1;
              const payload = await fetchScoutJson(path, {
                timeoutMs,
                signal: controller.signal,
                deps,
              });
              const parsed = parseScrapeCreatorsPopularSearchPayload(payload);
              recordParsedReels(parsed.reels, 'open_discovery', q);

              // Also harvest newly spotted creators passively into global_creators (0 extra API calls)
              if (parsed.reels.length > 0) {
                const discoveredHandles = Array.from(
                  new Set(
                    parsed.reels
                      .map((r) => normalizeInstagramHandle(r.creatorHandle))
                      .filter(Boolean)
                  )
                ).slice(0, 8);
                void upsertScoutedCreators(
                  supabase,
                  discoveredHandles.map((handle) => ({
                    handle,
                    nicheClusters: targetClusters,
                    archetypes: plan.archetypes,
                    language: plan.targetLanguageCode,
                  })),
                  nowIso
                ).catch(() => undefined);
              }
            } catch (err) {
              handleCallError(err);
            }
          })()
        );
      }

      await Promise.all(tasks);
    }

    const allSaved = [...openDiscoveryRows, ...creatorMatchRows, ...adjacentCraftRows];
    if (allSaved.length > 0) {
      await bulkUpsertScoutedReels(supabase, allSaved);
      if (!deps?.skipR2Mirror) {
        enqueueReelsForBackgroundR2Mirror(allSaved, {
          maxItems: Math.min(24, allSaved.length),
          resolveIfMissing: false,
        });
      }
      // Tier B: strictly asynchronous Vertex AI Vision classification (NEVER blocks feed reads)
      if (!deps?.skipVisionClassification) {
        triggerBackgroundFormatClassification(allSaved, {
          ...deps?.visionDeps,
          supabase,
          fetchImpl: deps?.visionDeps?.fetchImpl ?? deps?.fetchImpl,
        });
      }
    }

    // Bounded background backfill for older heuristic/unclassified rows on routine background cycles
    if (mode === 'background_refill' && !deps?.skipVisionClassification) {
      triggerBackgroundFormatBackfill({
        ...deps?.visionDeps,
        supabase,
        fetchImpl: deps?.visionDeps?.fetchImpl ?? deps?.fetchImpl,
      });
    }

    return {
      savedReels: allSaved,
      creatorMatchSavedCount: creatorMatchRows.length,
      openDiscoverySavedCount: openDiscoveryRows.length,
      adjacentCraftSavedCount: adjacentCraftRows.length,
      filteredOffLanguageCount,
      filteredMemeSpamCount,
      apiCallsMade,
      queriesUsed,
      keysExhausted,
      rateLimited,
      ...(lastError ? { error: lastError } : {}),
    };
  } finally {
    clearTimeout(globalDeadline);
  }
}

/**
 * Fires a non-blocking per-cluster single-flight background scout with cooldown protection
 * so concurrent users in the same shared niche cluster NEVER duplicate ScrapeCreators spend.
 *
 * Returns `true` if a new background scout was triggered (or joined), `false` if skipped by cooldown.
 */
export function triggerBackgroundRadarScout(params: {
  plan: DnaRadarPlan;
  scope: VideoRadarScope;
  formatFilter?: VideoRadarFormatFilter;
  forceBypassCooldown?: boolean;
  tasteProfile?: RadarTasteProfile | null;
  deps?: RadarScoutDependencies;
}): { triggered: boolean; promise: Promise<RadarScoutResult> | null } {
  const clusters =
    params.scope === 'adjacent_craft' ? params.plan.adjacentClusters : params.plan.nicheClusters;
  const clusterKey = `${params.scope}:${params.plan.targetLanguageCode}:${[...clusters].sort().join(',')}:${normalizeVideoRadarFormat(params.formatFilter)}`;

  const now = Date.now();
  const existing = inFlightClusterScouts.get(clusterKey);
  if (existing && now - existing.createdAt < CLUSTER_SCOUT_LOCK_TTL_MS) {
    return { triggered: true, promise: existing.promise };
  }
  if (existing) {
    inFlightClusterScouts.delete(clusterKey);
  }

  const lastAt = lastClusterScoutAt.get(clusterKey) ?? 0;
  if (!params.forceBypassCooldown && now - lastAt < CLUSTER_SCOUT_COOLDOWN_MS) {
    return { triggered: false, promise: null };
  }

  setBoundedMapEntry(lastClusterScoutAt, clusterKey, now, SCOUT_MAP_MAX_ENTRIES);

  const runPromise = executeHybridRadarScout({
    plan: params.plan,
    scope: params.scope,
    formatFilter: params.formatFilter,
    freshPull: false,
    mode: 'background_refill',
    tasteProfile: params.tasteProfile,
    deps: params.deps,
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
      keysExhausted: err instanceof AllScrapeCreatorsKeysExhaustedError,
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
  return { triggered: true, promise: runPromise };
}
