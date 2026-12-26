import type { GlobalReelItem, ReelsFeedSortOption, ReelsFeedTabOption } from '../types/reelsFeed.ts';
import { buildFreshMixOrder, type ReelImpressionRecord } from './freshMixUtils.ts';
import {
  formatLaneDisplayLabel,
  type UniversalSearchLane,
  type UniversalSearchScope,
} from './universalSearchUtils.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export type VideoRadarMode = 'feed' | 'search';
export type VideoRadarSearchSortParam = 'fresh_mix' | 'top_views' | 'highest_outlier' | 'newest';

export function normalizeRadarSortOption(raw: unknown): ReelsFeedSortOption {
  const val = String(raw || '').trim().toLowerCase();
  if (!val || val === 'fresh_mix') return 'fresh_mix';
  if (val === 'views' || val === 'top_views') return 'views';
  if (val === 'outlier_score' || val === 'highest_outlier') return 'outlier_score';
  if (val === 'posted_at' || val === 'newest') return 'posted_at';
  if (val === 'engagement_rate' || val === 'engagement') return 'engagement_rate';
  return 'fresh_mix';
}

export function toSearchApiSortParam(sort: ReelsFeedSortOption): VideoRadarSearchSortParam {
  if (sort === 'views') return 'top_views';
  if (sort === 'outlier_score' || sort === 'engagement_rate') return 'highest_outlier';
  if (sort === 'posted_at') return 'newest';
  return 'fresh_mix';
}

export function parseNumericMinViews(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
  }
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 0;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
}

function getReelTimestampMs(reel: { posted_at?: string | null; updated_at?: string | null }): number {
  const posted = reel.posted_at ? Date.parse(reel.posted_at) : Number.NaN;
  if (Number.isFinite(posted)) return posted;
  const updated = reel.updated_at ? Date.parse(reel.updated_at) : Number.NaN;
  return Number.isFinite(updated) ? updated : 0;
}

/**
 * Deterministic sorting used by Universal Search across all 4 sort modes.
 * On `fresh_mix`, uses `buildFreshMixOrder(seed)` and boosts `boostShortcodes`
 * (e.g. newly discovered live Instagram reels on page 1) to the front without duplicates.
 */
export function sortSearchReels<
  T extends {
    shortcode: string;
    views?: number | null;
    outlier_score?: number | null;
    engagement_rate?: number | null;
    posted_at?: string | null;
    updated_at?: string | null;
  },
>(params: {
  reels: readonly T[];
  sort: unknown;
  seed?: string;
  impressionsByShortcode?: ReadonlyMap<string, Pick<ReelImpressionRecord, 'interaction' | 'last_seen_at'>>;
  nowMs?: number;
  boostShortcodes?: ReadonlySet<string>;
}): T[] {
  const sortMode = normalizeRadarSortOption(params.sort);
  const input = [...params.reels];

  if (sortMode === 'views') {
    return input.sort((a, b) => {
      const av = typeof a.views === 'number' && Number.isFinite(a.views) ? a.views : -1;
      const bv = typeof b.views === 'number' && Number.isFinite(b.views) ? b.views : -1;
      if (bv !== av) return bv - av;
      return a.shortcode.localeCompare(b.shortcode);
    });
  }

  if (sortMode === 'outlier_score') {
    return input.sort((a, b) => {
      const ao =
        typeof a.outlier_score === 'number' && Number.isFinite(a.outlier_score) ? a.outlier_score : -1;
      const bo =
        typeof b.outlier_score === 'number' && Number.isFinite(b.outlier_score) ? b.outlier_score : -1;
      if (bo !== ao) return bo - ao;
      const av = typeof a.views === 'number' && Number.isFinite(a.views) ? a.views : -1;
      const bv = typeof b.views === 'number' && Number.isFinite(b.views) ? b.views : -1;
      if (bv !== av) return bv - av;
      return a.shortcode.localeCompare(b.shortcode);
    });
  }

  if (sortMode === 'posted_at') {
    return input.sort((a, b) => {
      const diff = getReelTimestampMs(b) - getReelTimestampMs(a);
      if (diff !== 0) return diff;
      const av = typeof a.views === 'number' && Number.isFinite(a.views) ? a.views : -1;
      const bv = typeof b.views === 'number' && Number.isFinite(b.views) ? b.views : -1;
      return bv - av;
    });
  }

  if (sortMode === 'engagement_rate') {
    return input.sort((a, b) => {
      const ae =
        typeof a.engagement_rate === 'number' && Number.isFinite(a.engagement_rate)
          ? a.engagement_rate
          : -1;
      const be =
        typeof b.engagement_rate === 'number' && Number.isFinite(b.engagement_rate)
          ? b.engagement_rate
          : -1;
      if (be !== ae) return be - ae;
      return (b.views || 0) - (a.views || 0);
    });
  }

  // fresh_mix
  const impressions =
    params.impressionsByShortcode ?? new Map<string, Pick<ReelImpressionRecord, 'interaction' | 'last_seen_at'>>();
  const mixed = buildFreshMixOrder({
    reels: input,
    impressionsByShortcode: impressions,
    seed: params.seed || 'default-session',
    nowMs: params.nowMs,
  }).orderedReels;

  if (!params.boostShortcodes || params.boostShortcodes.size === 0) {
    return mixed;
  }

  const boosted: T[] = [];
  const rest: T[] = [];
  for (const r of mixed) {
    if (params.boostShortcodes.has(r.shortcode)) {
      boosted.push(r);
    } else {
      rest.push(r);
    }
  }
  return [...boosted, ...rest];
}

/**
 * Deduplicates incoming reels against `existing` by `shortcode`, preserving `existing` order
 * while upgrading existing entries in-place whenever an incoming card carries newly mirrored
 * `video_r2_url` / `video_cached` / `thumb_r2_url` media fields (never losing R2 URLs on merges).
 */
export function mergeDeduplicatedReels<T extends Pick<GlobalReelItem, 'shortcode'>>(
  existing: readonly T[],
  incoming: readonly T[]
): T[] {
  const indexByCode = new Map<string, number>();
  const next = existing.map((item, idx) => {
    if (item?.shortcode) indexByCode.set(item.shortcode, idx);
    return item;
  });

  let mutated = false;
  for (const item of incoming) {
    if (!item?.shortcode) continue;
    const existingIdx = indexByCode.get(item.shortcode);
    if (existingIdx !== undefined) {
      const prevRec = next[existingIdx] as unknown as Partial<GlobalReelItem>;
      const incRec = item as unknown as Partial<GlobalReelItem>;
      const upgradedVideoR2 = incRec.video_r2_url || prevRec.video_r2_url || null;
      const upgradedThumbR2 = incRec.thumb_r2_url || prevRec.thumb_r2_url || null;
      const upgradedCached = Boolean(
        (incRec.video_cached && incRec.video_r2_url) ||
          (prevRec.video_cached && prevRec.video_r2_url) ||
          upgradedVideoR2
      );
      if (
        upgradedVideoR2 !== (prevRec.video_r2_url ?? null) ||
        upgradedThumbR2 !== (prevRec.thumb_r2_url ?? null) ||
        upgradedCached !== Boolean(prevRec.video_cached)
      ) {
        next[existingIdx] = {
          ...next[existingIdx],
          ...(upgradedVideoR2 ? { video_r2_url: upgradedVideoR2 } : {}),
          ...(upgradedThumbR2 ? { thumb_r2_url: upgradedThumbR2 } : {}),
          ...(upgradedCached ? { video_cached: true } : {}),
        };
        mutated = true;
      }
      continue;
    }
    indexByCode.set(item.shortcode, next.length);
    next.push(item);
    mutated = true;
  }

  return mutated ? next : [...existing];
}

function normalizeCreatorHandleKey(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

/**
 * Extracts normalized lowercase `@creator_handle` values from the most recently rendered
 * `windowSize` cards so pagination requests (`POST /api/reels/load-more`) never repeat
 * the same creator in adjacent grid rows.
 */
export function extractRecentCreatorHandles<
  T extends Partial<Pick<GlobalReelItem, 'creator_handle'>>,
>(reels: readonly T[], windowSize = 15): string[] {
  if (!Array.isArray(reels) || reels.length === 0 || windowSize <= 0) return [];
  const slice = reels.slice(-windowSize);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = slice.length - 1; i >= 0; i -= 1) {
    const handle = normalizeCreatorHandleKey(slice[i]?.creator_handle);
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    out.push(handle);
  }
  return out;
}

/**
 * Deduplicates incoming reels against `existing` by BOTH `shortcode` (upgrading R2 media
 * fields in-place) AND a rolling recent `@creator_handle` window so the same creator
 * never appears twice in adjacent rows of the VideoRadar grid.
 */
export function mergeDeduplicatedReelsWithCreatorWindow<
  T extends Pick<GlobalReelItem, 'shortcode'> & Partial<Pick<GlobalReelItem, 'creator_handle'>>,
>(existing: readonly T[], incoming: readonly T[], creatorWindow = 15): T[] {
  const base = mergeDeduplicatedReels(existing, []);
  if (incoming.length === 0) return base;

  const indexByCode = new Map<string, number>();
  for (let i = 0; i < base.length; i += 1) {
    if (base[i]?.shortcode) indexByCode.set(base[i].shortcode, i);
  }

  const next = [...base];
  const recentHandles = new Set<string>(extractRecentCreatorHandles(next, creatorWindow));
  let mutated = false;

  for (const item of incoming) {
    if (!item?.shortcode) continue;
    const existingIdx = indexByCode.get(item.shortcode);
    if (existingIdx !== undefined) {
      const upgraded = mergeDeduplicatedReels([next[existingIdx]], [item])[0];
      if (upgraded !== next[existingIdx]) {
        next[existingIdx] = upgraded;
        mutated = true;
      }
      continue;
    }

    const handle = normalizeCreatorHandleKey(item.creator_handle);
    if (creatorWindow > 0 && handle && recentHandles.has(handle)) {
      continue;
    }

    indexByCode.set(item.shortcode, next.length);
    next.push(item);
    mutated = true;

    if (creatorWindow > 0) {
      recentHandles.clear();
      for (const h of extractRecentCreatorHandles(next, creatorWindow)) {
        recentHandles.add(h);
      }
    }
  }

  return mutated ? next : base;
}

export interface VideoRadarControllerSnapshot {
  activeMode: VideoRadarMode;
  activeTab: ReelsFeedTabOption;
  activeQuery: string | null;
  searchScope: UniversalSearchScope;
  sortBy: ReelsFeedSortOption;
  minViews: string;
  offset: number;
  livePage: number;
  consecutiveEmptyLiveCount: number;
  hasMoreLocal: boolean;
  canFetchMoreLive: boolean;
}

export function createInitialRadarControllerState(
  initialTab: ReelsFeedTabOption = 'all'
): VideoRadarControllerSnapshot {
  return {
    activeMode: 'feed',
    activeTab: initialTab,
    activeQuery: null,
    searchScope: 'auto',
    sortBy: 'fresh_mix',
    minViews: '25000',
    offset: 0,
    livePage: 1,
    consecutiveEmptyLiveCount: 0,
    hasMoreLocal: false,
    canFetchMoreLive: initialTab !== 'vault',
  };
}

/**
 * Entering a search switches `activeMode` to `'search'`, resets pagination offsets cleanly,
 * and preserves the user's current `sortBy` and `minViews` filter selections!
 */
export function reduceSearchSubmitState(
  prev: VideoRadarControllerSnapshot,
  query: string,
  scope: UniversalSearchScope
): VideoRadarControllerSnapshot {
  const cleaned = query.trim();
  if (!cleaned) return prev;
  return {
    ...prev,
    activeMode: 'search',
    activeTab: 'all',
    activeQuery: cleaned,
    searchScope: scope,
    offset: 0,
    livePage: 1,
    consecutiveEmptyLiveCount: 0,
    hasMoreLocal: false,
    canFetchMoreLive: true,
  };
}

/**
 * CRITICAL BUGFIX (#1): Changing Sort or View Floor (`minViews`) NEVER clears `activeMode` or `activeQuery`.
 * It resets pagination offset to 0 so results re-query/re-sort cleanly for the current mode.
 */
export function reduceFilterChangeState(
  prev: VideoRadarControllerSnapshot,
  updates: { sortBy?: ReelsFeedSortOption; minViews?: string }
): VideoRadarControllerSnapshot {
  return {
    ...prev,
    ...(updates.sortBy !== undefined ? { sortBy: updates.sortBy } : {}),
    ...(updates.minViews !== undefined ? { minViews: updates.minViews } : {}),
    offset: 0,
    livePage: prev.activeMode === 'search' ? 1 : 2,
    consecutiveEmptyLiveCount: 0,
  };
}

export function reduceExitSearchState(
  prev: VideoRadarControllerSnapshot
): VideoRadarControllerSnapshot {
  return {
    ...prev,
    activeMode: 'feed',
    activeQuery: null,
    offset: 0,
    livePage: 2,
    consecutiveEmptyLiveCount: 0,
    hasMoreLocal: false,
    canFetchMoreLive: prev.activeTab !== 'vault',
  };
}

export function reduceTabChangeState(
  prev: VideoRadarControllerSnapshot,
  nextTab: ReelsFeedTabOption
): VideoRadarControllerSnapshot {
  return {
    ...prev,
    activeTab: nextTab,
    activeMode: 'feed',
    activeQuery: null,
    offset: 0,
    livePage: 2,
    consecutiveEmptyLiveCount: 0,
    hasMoreLocal: false,
    canFetchMoreLive: nextTab !== 'vault',
  };
}

export function formatSearchSourceBannerText(params: {
  source: 'local_cache' | 'live_instagram';
  shownCount: number;
  totalMatching: number;
  query: string;
  newlyAddedCount: number;
  livePageShown: number;
  liveCount?: number;
  localCount?: number;
  lane?: UniversalSearchLane | string | null;
}): string {
  const rawLaneKey = String(params.lane || '').trim().toLowerCase();
  const localizedLaneName = params.lane
    ? translateFromActiveLanguage(
        `explore:searchBanner.lanes.${rawLaneKey}`,
        undefined,
        formatLaneDisplayLabel(params.lane)
      )
    : '';
  const laneLabel = localizedLaneName
    ? translateFromActiveLanguage(
        'explore:searchBanner.laneSuffix',
        { lane: localizedLaneName },
        ` · Lane: ${localizedLaneName}`
      )
    : '';
  if (params.source === 'live_instagram') {
    const liveN =
      typeof params.liveCount === 'number'
        ? Math.max(0, params.liveCount)
        : Math.max(0, params.newlyAddedCount);
    const localN = typeof params.localCount === 'number' ? Math.max(0, params.localCount) : 0;
    const localSuffix =
      localN > 0
        ? translateFromActiveLanguage(
            'explore:searchBanner.libraryCachedSuffix',
            { localN },
            ` + ${localN} library cached`
          )
        : '';
    const pageNum = Math.max(1, params.livePageShown);
    const tail =
      laneLabel ||
      translateFromActiveLanguage(
        'explore:searchBanner.pageSuffix',
        { page: pageNum },
        ` (Page ${pageNum})`
      );
    return translateFromActiveLanguage(
      'explore:searchBanner.liveInstagram',
      { liveN, localSuffix, tail },
      `LIVE INSTAGRAM · ${liveN} new live${localSuffix}${tail}`
    );
  }
  return translateFromActiveLanguage(
    'explore:searchBanner.localLibrary',
    {
      shown: params.shownCount,
      total: params.totalMatching,
      query: params.query,
      lane: laneLabel,
    },
    `LOCAL LIBRARY · Showing ${params.shownCount} of ${params.totalMatching} cached for "${params.query}"${laneLabel}`
  );
}

/**
 * Skeleton cards must ONLY render while the initial load is in-flight AND zero reels are loaded.
 * Whenever `reelsCount > 0`, loaded video cards must remain visible.
 */
export function shouldRenderVideoRadarSkeletons(
  isLoadingInitial: boolean,
  reelsCount: number
): boolean {
  return Boolean(isLoadingInitial) && reelsCount === 0;
}

/**
 * Allows endless IntersectionObserver live pagination in Search mode whenever `hasMore` is true
 * and auto-trigger isn't paused due to consecutive empty filtered batches.
 */
export function canAutoTriggerSearchLoadMore(params: {
  activeMode: VideoRadarMode;
  hasMoreLocal: boolean;
  canFetchMoreLive: boolean;
  hasMoreSearch?: boolean;
  pausedAfterEmpty?: boolean;
}): boolean {
  if (params.activeMode === 'search') {
    if (params.pausedAfterEmpty) return false;
    return params.hasMoreSearch ?? (params.hasMoreLocal || params.canFetchMoreLive);
  }
  return Boolean(params.hasMoreLocal || params.canFetchMoreLive);
}

export function matchesVideoRadarSearchQuery(
  reel: Pick<
    GlobalReelItem,
    | 'shortcode'
    | 'creator_handle'
    | 'title'
    | 'caption'
    | 'transcript'
    | 'niche_tags'
    | 'trend_keywords'
    | 'search_tags'
    | 'ai_breakdown'
  >,
  rawQuery: string
): boolean {
  const normalized = String(rawQuery || '').trim().toLowerCase();
  if (!normalized) return true;

  const tokens = normalized
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const parts: string[] = [
    reel.creator_handle || '',
    reel.creator_handle ? `@${reel.creator_handle.replace(/^@+/, '')}` : '',
    reel.title || '',
    reel.caption || '',
    reel.transcript || '',
    reel.shortcode || '',
    ...(Array.isArray(reel.niche_tags) ? reel.niche_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
  ];
  if (reel.ai_breakdown) {
    if (typeof reel.ai_breakdown === 'string') {
      parts.push(reel.ai_breakdown);
    } else if (typeof reel.ai_breakdown === 'object') {
      parts.push(JSON.stringify(reel.ai_breakdown));
    }
  }

  const haystack = parts.join(' ').toLowerCase();
  return tokens.every((token) => {
    const clean = token.startsWith('@') ? token.slice(1) : token;
    if (!clean) return true;
    return haystack.includes(token) || haystack.includes(clean);
  });
}

export function filterReelsBySearchInput<
  T extends Pick<
    GlobalReelItem,
    | 'shortcode'
    | 'creator_handle'
    | 'title'
    | 'caption'
    | 'transcript'
    | 'niche_tags'
    | 'trend_keywords'
    | 'search_tags'
    | 'ai_breakdown'
  >,
>(params: {
  reels: readonly T[];
  inputQuery: string;
  activeMode: VideoRadarMode;
  activeSearchQuery: string | null;
}): T[] {
  const trimmed = params.inputQuery.trim();
  if (!trimmed) {
    return [...params.reels];
  }
  // If we're displaying server search results for this exact query, keep all returned cards intact
  if (
    params.activeMode === 'search' &&
    params.activeSearchQuery &&
    trimmed.toLowerCase() === params.activeSearchQuery.trim().toLowerCase()
  ) {
    return [...params.reels];
  }
  return params.reels.filter((reel) => matchesVideoRadarSearchQuery(reel, trimmed));
}

export const INLINE_PLAY_AUTOPAUSE_GRACE_MS = 450;

/**
 * Determines whether an inline-playing VideoRadar card has scrolled out of view and
 * should cleanly auto-pause, while strictly guarding instant first-click playback
 * (ignoring callbacks within 450ms of Play click or collapsed 0-height rects).
 */
export function shouldAutoPausePlayingCard(params: {
  elapsedSincePlayMs: number;
  rectHeight: number;
  isIntersecting: boolean;
  intersectionRatio?: number;
  threshold?: number;
}): boolean {
  const graceMs = INLINE_PLAY_AUTOPAUSE_GRACE_MS;
  if (!Number.isFinite(params.elapsedSincePlayMs) || params.elapsedSincePlayMs < graceMs) {
    return false;
  }
  if (!Number.isFinite(params.rectHeight) || params.rectHeight <= 0) {
    return false;
  }
  const threshold = params.threshold ?? 0.15;
  if (!params.isIntersecting) return true;
  if (
    typeof params.intersectionRatio === 'number' &&
    Number.isFinite(params.intersectionRatio) &&
    params.intersectionRatio < threshold
  ) {
    return true;
  }
  return false;
}

export function getVideoRadarGridClass(isAiDrawerOpen = false): string {
  return isAiDrawerOpen
    ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 min-[1360px]:grid-cols-3! gap-4 md:gap-5 justify-items-center md:justify-items-stretch'
    : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 min-[1360px]:grid-cols-4! gap-4 md:gap-5 justify-items-center md:justify-items-stretch';
}

export function getCompactAdaptLabel(adaptButtonLabel: string): string {
  const trimmed = String(adaptButtonLabel || '').trim();
  if (!trimmed) return 'Adapt';
  if (/^build\b/i.test(trimmed)) return 'Build';
  if (/^adapt\b/i.test(trimmed)) return 'Adapt';
  return trimmed;
}

export type VideoRadarEmptyReason =
  | 'filters_too_strict'
  | 'scout_exhausted'
  | 'upstream_error';

export const RADAR_CARD_ENTER_STAGGER_STEP_MS = 38;
export const RADAR_CARD_ENTER_STAGGER_MAX_MS = 304;

/**
 * Computes hardware-accelerated CSS entrance delay (capped at ~304ms)
 * for newly batched VideoRadar cards so batches cascade smoothly without lag.
 */
export function computeBatchEnterDelayMs(
  batchOrderIndex: number,
  stepMs = RADAR_CARD_ENTER_STAGGER_STEP_MS,
  maxDelayMs = RADAR_CARD_ENTER_STAGGER_MAX_MS
): number {
  if (!Number.isFinite(batchOrderIndex) || batchOrderIndex <= 0) return 0;
  return Math.min(maxDelayMs, Math.floor(batchOrderIndex) * Math.max(0, stepMs));
}

export function buildBatchEnterDelayMap(
  shortcodes: readonly string[]
): Record<string, number> {
  const next: Record<string, number> = {};
  let index = 0;
  for (const raw of shortcodes) {
    const code = String(raw || '').trim();
    if (!code || code in next) continue;
    next[code] = computeBatchEnterDelayMs(index);
    index += 1;
  }
  return next;
}

export function resolveBatchEmptyReason(
  payload: Record<string, unknown> | null | undefined,
  hasActiveFilters: boolean
): VideoRadarEmptyReason {
  if (payload) {
    const explicit = payload.emptyReason ?? (payload.composition as Record<string, unknown> | undefined)?.emptyReason;
    if (
      explicit === 'filters_too_strict' ||
      explicit === 'scout_exhausted' ||
      explicit === 'upstream_error'
    ) {
      return explicit;
    }
    if (payload.keysExhausted || payload.keyExhausted || payload.rateLimited) {
      return 'upstream_error';
    }
  }
  return hasActiveFilters ? 'filters_too_strict' : 'scout_exhausted';
}
