import type { LoadedFeedBatch } from './videoRadarPrefetchController.ts';

export type VideoRadarPerspective = 'discover' | 'for_you';

export interface VideoRadarLiveError {
  kind: 'exhausted' | 'rate_limited' | 'error';
  message: string;
}

export interface VideoRadarTabBucket<T extends { shortcode: string }> {
  perspective: VideoRadarPerspective;
  filterKey: string;
  reels: T[];
  newShortcodes: Record<string, boolean>;
  totalMatching: number;
  nextDbOffset: number;
  hasMoreLocal: boolean;
  canFetchMoreLive: boolean;
  livePage: number;
  hasLoaded: boolean;
  loadedAt: number;
  liveFetchError: VideoRadarLiveError | null;
  feedError: string | null;
  unseenRemaining: number | null;
  loadedBatches: LoadedFeedBatch[];
}

export function createEmptyTabBucket<T extends { shortcode: string }>(
  perspective: VideoRadarPerspective,
  filterKey = ''
): VideoRadarTabBucket<T> {
  return {
    perspective,
    filterKey,
    reels: [],
    newShortcodes: {},
    totalMatching: 0,
    nextDbOffset: 0,
    hasMoreLocal: false,
    canFetchMoreLive: true,
    livePage: 2,
    hasLoaded: false,
    loadedAt: 0,
    liveFetchError: null,
    feedError: null,
    unseenRemaining: null,
    loadedBatches: [],
  };
}

export interface SwitchPerspectiveResult<T extends { shortcode: string }> {
  generation: number;
  perspective: VideoRadarPerspective;
  mode: 'restored_cache' | 'needs_fetch';
  shouldFetch: boolean;
  bucket: VideoRadarTabBucket<T>;
  abortedPreviousFeed: boolean;
  abortedPreviousLoadMore: boolean;
}

/**
 * Pure, isolated per-tab state & monotonic generation coordinator for VideoRadar
 * (`discover` vs `for_you`).
 *
 * Guarantees:
 * - Switching tabs NEVER leaves the old tab's videos rendered on the new tab.
 * - Switching tabs immediately aborts any in-flight feed & load-more controllers
 *   and bumps a monotonic generation ID so stale responses from the old tab are dropped.
 * - Switching to a tab with a valid cached bucket for the active filters restores it
 *   instantly (0ms); switching to an unloaded or stale-filter tab immediately swaps to an
 *   empty bucket (`shouldFetch: true`) so skeleton cards render and a fresh fetch runs
 *   automatically without clicking "Batch New Videos".
 */
export class VideoRadarTabCoordinator<T extends { shortcode: string }> {
  private activePerspective: VideoRadarPerspective;
  private generation = 0;
  private buckets: Record<VideoRadarPerspective, VideoRadarTabBucket<T>>;
  private activeFeedAbort: AbortController | null = null;
  private activeLoadMoreAbort: AbortController | null = null;

  constructor(initialPerspective: VideoRadarPerspective = 'discover') {
    this.activePerspective = initialPerspective;
    this.buckets = {
      discover: createEmptyTabBucket<T>('discover'),
      for_you: createEmptyTabBucket<T>('for_you'),
    };
  }

  public getActivePerspective(): VideoRadarPerspective {
    return this.activePerspective;
  }

  public getGeneration(): number {
    return this.generation;
  }

  public getBucket(perspective: VideoRadarPerspective): VideoRadarTabBucket<T> {
    return this.buckets[perspective];
  }

  public isCurrent(generation: number, perspective?: VideoRadarPerspective): boolean {
    if (generation !== this.generation) return false;
    if (perspective !== undefined && perspective !== this.activePerspective) return false;
    return true;
  }

  public saveBucketSnapshot(
    perspective: VideoRadarPerspective,
    patch: Partial<Omit<VideoRadarTabBucket<T>, 'perspective'>>
  ): VideoRadarTabBucket<T> {
    const prev = this.buckets[perspective];
    const next: VideoRadarTabBucket<T> = {
      ...prev,
      ...patch,
      perspective,
    };
    this.buckets[perspective] = next;
    return next;
  }

  public beginFeedRequest(): { generation: number; controller: AbortController } {
    this.generation += 1;
    if (this.activeFeedAbort) {
      try {
        this.activeFeedAbort.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    this.activeFeedAbort = controller;
    return { generation: this.generation, controller };
  }

  public beginLoadMoreRequest(): { generation: number; controller: AbortController } {
    if (this.activeLoadMoreAbort) {
      try {
        this.activeLoadMoreAbort.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    this.activeLoadMoreAbort = controller;
    return { generation: this.generation, controller };
  }

  public abortAllRequests(): { abortedFeed: boolean; abortedLoadMore: boolean } {
    let abortedFeed = false;
    let abortedLoadMore = false;
    if (this.activeFeedAbort && !this.activeFeedAbort.signal.aborted) {
      try {
        this.activeFeedAbort.abort();
        abortedFeed = true;
      } catch {
        // ignore
      }
    }
    this.activeFeedAbort = null;

    if (this.activeLoadMoreAbort && !this.activeLoadMoreAbort.signal.aborted) {
      try {
        this.activeLoadMoreAbort.abort();
        abortedLoadMore = true;
      } catch {
        // ignore
      }
    }
    this.activeLoadMoreAbort = null;
    return { abortedFeed, abortedLoadMore };
  }

  public switchPerspective(
    nextPerspective: VideoRadarPerspective,
    nextFilterKey: string,
    opts?: { forceRefresh?: boolean; maxCacheAgeMs?: number; nowMs?: number }
  ): SwitchPerspectiveResult<T> {
    const { abortedFeed, abortedLoadMore } = this.abortAllRequests();
    this.generation += 1;
    this.activePerspective = nextPerspective;

    const existing = this.buckets[nextPerspective];
    const nowMs = opts?.nowMs ?? Date.now();
    const maxCacheAgeMs = opts?.maxCacheAgeMs ?? 5 * 60_000;
    const isFreshEnough =
      existing.loadedAt > 0 && nowMs - existing.loadedAt <= maxCacheAgeMs;

    const canRestoreCache =
      !opts?.forceRefresh &&
      existing.hasLoaded &&
      existing.reels.length > 0 &&
      existing.filterKey === nextFilterKey &&
      isFreshEnough;

    if (canRestoreCache) {
      return {
        generation: this.generation,
        perspective: nextPerspective,
        mode: 'restored_cache',
        shouldFetch: false,
        bucket: existing,
        abortedPreviousFeed: abortedFeed,
        abortedPreviousLoadMore: abortedLoadMore,
      };
    }

    const cleared = createEmptyTabBucket<T>(nextPerspective, nextFilterKey);
    this.buckets[nextPerspective] = cleared;
    return {
      generation: this.generation,
      perspective: nextPerspective,
      mode: 'needs_fetch',
      shouldFetch: true,
      bucket: cleared,
      abortedPreviousFeed: abortedFeed,
      abortedPreviousLoadMore: abortedLoadMore,
    };
  }

  /**
   * Commits an async feed response ONLY if its generation and perspective still match
   * the active tab. Stale late responses from a previous tab are strictly dropped.
   */
  public commitFeedResponse(
    generation: number,
    perspective: VideoRadarPerspective,
    filterKey: string,
    payload: Partial<Omit<VideoRadarTabBucket<T>, 'perspective' | 'filterKey'>> & {
      reels: T[];
    },
    nowMs = Date.now()
  ): boolean {
    if (!this.isCurrent(generation, perspective)) {
      return false;
    }
    this.saveBucketSnapshot(perspective, {
      ...payload,
      filterKey,
      hasLoaded: true,
      loadedAt: nowMs,
    });
    return true;
  }

  public invalidateAll(opts?: { bumpGeneration?: boolean }): void {
    this.abortAllRequests();
    if (opts?.bumpGeneration !== false) {
      this.generation += 1;
    }
    this.buckets = {
      discover: createEmptyTabBucket<T>('discover'),
      for_you: createEmptyTabBucket<T>('for_you'),
    };
  }
}

export type VideoRadarScope = 'my_niche' | 'adjacent_craft';

export interface VideoRadarScopeBucket<T extends { shortcode: string }> {
  scope: VideoRadarScope;
  filterKey: string;
  reels: T[];
  newShortcodes: Record<string, boolean>;
  totalMatching: number;
  nextDbOffset: number;
  hasMoreLocal: boolean;
  canFetchMoreLive: boolean;
  livePage: number;
  hasLoaded: boolean;
  loadedAt: number;
  liveFetchError: VideoRadarLiveError | null;
  feedError: string | null;
  unseenRemaining: number | null;
  loadedBatches: LoadedFeedBatch[];
}

export function createEmptyScopeBucket<T extends { shortcode: string }>(
  scope: VideoRadarScope,
  filterKey = ''
): VideoRadarScopeBucket<T> {
  return {
    scope,
    filterKey,
    reels: [],
    newShortcodes: {},
    totalMatching: 0,
    nextDbOffset: 0,
    hasMoreLocal: false,
    canFetchMoreLive: true,
    livePage: 2,
    hasLoaded: false,
    loadedAt: 0,
    liveFetchError: null,
    feedError: null,
    unseenRemaining: null,
    loadedBatches: [],
  };
}

export interface SwitchScopeResult<T extends { shortcode: string }> {
  generation: number;
  scope: VideoRadarScope;
  mode: 'restored_cache' | 'needs_fetch';
  shouldFetch: boolean;
  bucket: VideoRadarScopeBucket<T>;
  abortedPreviousFeed: boolean;
  abortedPreviousLoadMore: boolean;
}

/**
 * Isolated per-scope state & monotonic generation coordinator for VideoRadar V2
 * (`my_niche` vs `adjacent_craft`).
 */
export class VideoRadarScopeCoordinator<T extends { shortcode: string }> {
  private activeScope: VideoRadarScope;
  private generation = 0;
  private buckets: Record<VideoRadarScope, VideoRadarScopeBucket<T>>;
  private activeFeedAbort: AbortController | null = null;
  private activeLoadMoreAbort: AbortController | null = null;

  constructor(initialScope: VideoRadarScope = 'my_niche') {
    this.activeScope = initialScope;
    this.buckets = {
      my_niche: createEmptyScopeBucket<T>('my_niche'),
      adjacent_craft: createEmptyScopeBucket<T>('adjacent_craft'),
    };
  }

  public getActiveScope(): VideoRadarScope {
    return this.activeScope;
  }

  public getGeneration(): number {
    return this.generation;
  }

  public getBucket(scope: VideoRadarScope): VideoRadarScopeBucket<T> {
    return this.buckets[scope];
  }

  public isCurrent(generation: number, scope?: VideoRadarScope): boolean {
    if (generation !== this.generation) return false;
    if (scope !== undefined && scope !== this.activeScope) return false;
    return true;
  }

  public saveBucketSnapshot(
    scope: VideoRadarScope,
    patch: Partial<Omit<VideoRadarScopeBucket<T>, 'scope'>>
  ): VideoRadarScopeBucket<T> {
    const prev = this.buckets[scope];
    const next: VideoRadarScopeBucket<T> = {
      ...prev,
      ...patch,
      scope,
    };
    this.buckets[scope] = next;
    return next;
  }

  public beginFeedRequest(): { generation: number; controller: AbortController } {
    this.generation += 1;
    if (this.activeFeedAbort) {
      try {
        this.activeFeedAbort.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    this.activeFeedAbort = controller;
    return { generation: this.generation, controller };
  }

  public beginLoadMoreRequest(): { generation: number; controller: AbortController } {
    if (this.activeLoadMoreAbort) {
      try {
        this.activeLoadMoreAbort.abort();
      } catch {
        // ignore abort error
      }
    }
    const controller = new AbortController();
    this.activeLoadMoreAbort = controller;
    return { generation: this.generation, controller };
  }

  public abortAllRequests(): { abortedFeed: boolean; abortedLoadMore: boolean } {
    let abortedFeed = false;
    let abortedLoadMore = false;
    if (this.activeFeedAbort && !this.activeFeedAbort.signal.aborted) {
      try {
        this.activeFeedAbort.abort();
        abortedFeed = true;
      } catch {
        // ignore
      }
    }
    this.activeFeedAbort = null;

    if (this.activeLoadMoreAbort && !this.activeLoadMoreAbort.signal.aborted) {
      try {
        this.activeLoadMoreAbort.abort();
        abortedLoadMore = true;
      } catch {
        // ignore
      }
    }
    this.activeLoadMoreAbort = null;
    return { abortedFeed, abortedLoadMore };
  }

  public switchScope(
    nextScope: VideoRadarScope,
    nextFilterKey: string,
    opts?: { forceRefresh?: boolean; maxCacheAgeMs?: number; nowMs?: number }
  ): SwitchScopeResult<T> {
    const { abortedFeed, abortedLoadMore } = this.abortAllRequests();
    this.generation += 1;
    this.activeScope = nextScope;

    const existing = this.buckets[nextScope];
    const nowMs = opts?.nowMs ?? Date.now();
    const maxCacheAgeMs = opts?.maxCacheAgeMs ?? 5 * 60_000;
    const isFreshEnough =
      existing.loadedAt > 0 && nowMs - existing.loadedAt <= maxCacheAgeMs;

    const canRestoreCache =
      !opts?.forceRefresh &&
      existing.hasLoaded &&
      existing.reels.length > 0 &&
      existing.filterKey === nextFilterKey &&
      isFreshEnough;

    if (canRestoreCache) {
      return {
        generation: this.generation,
        scope: nextScope,
        mode: 'restored_cache',
        shouldFetch: false,
        bucket: existing,
        abortedPreviousFeed: abortedFeed,
        abortedPreviousLoadMore: abortedLoadMore,
      };
    }

    const cleared = createEmptyScopeBucket<T>(nextScope, nextFilterKey);
    this.buckets[nextScope] = cleared;
    return {
      generation: this.generation,
      scope: nextScope,
      mode: 'needs_fetch',
      shouldFetch: true,
      bucket: cleared,
      abortedPreviousFeed: abortedFeed,
      abortedPreviousLoadMore: abortedLoadMore,
    };
  }

  public commitFeedResponse(
    generation: number,
    scope: VideoRadarScope,
    filterKey: string,
    payload: Partial<Omit<VideoRadarScopeBucket<T>, 'scope' | 'filterKey'>> & {
      reels: T[];
    },
    nowMs = Date.now()
  ): boolean {
    if (!this.isCurrent(generation, scope)) {
      return false;
    }
    this.saveBucketSnapshot(scope, {
      ...payload,
      filterKey,
      hasLoaded: true,
      loadedAt: nowMs,
    });
    return true;
  }

  public invalidateAll(opts?: { bumpGeneration?: boolean }): void {
    this.abortAllRequests();
    if (opts?.bumpGeneration !== false) {
      this.generation += 1;
    }
    this.buckets = {
      my_niche: createEmptyScopeBucket<T>('my_niche'),
      adjacent_craft: createEmptyScopeBucket<T>('adjacent_craft'),
    };
  }
}

/**
 * Matches `getVideoRadarGridClass(isAiDrawerOpen)` responsive column counts exactly
 * so sliding-window start indices remain aligned to row boundaries (zero horizontal column shift).
 */
export function resolveVideoRadarColumnCount(
  viewportWidth: number,
  isAiDrawerOpen = false
): number {
  const width = Number.isFinite(viewportWidth) ? viewportWidth : 1280;
  if (width < 768) return 1;
  if (width < 1024) return 2;
  if (width < 1360) return isAiDrawerOpen ? 2 : 3;
  return isAiDrawerOpen ? 3 : 4;
}

export interface SlidingWindowInput {
  totalItems: number;
  scrollTop: number;
  viewportHeight: number;
  containerOffsetTop?: number;
  columnCount: number;
  rowHeightPx: number;
  overscanRowsAbove?: number;
  overscanRowsBelow?: number;
  /** Keep a small floor of mounted cards when totalItems is small to avoid thrashing */
  minInlineWindowThreshold?: number;
}

export interface SlidingWindowResult {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  activeStartRow: number;
  activeEndRow: number;
  totalRows: number;
  isVirtualized: boolean;
}

/**
 * Computes a bounded sliding DOM window for the VideoRadar card grid.
 *
 * - Keeps all prefetched reels in memory (`totalItems` can be 50–200+) while bounding
 *   mounted DOM cards to only the visible rows + overscan buffer.
 * - Aligns `startIndex` to exact multiples of `columnCount` so CSS Grid columns never shift.
 * - Emits pixel-accurate `topSpacerPx` & `bottomSpacerPx` so scroll height remains stable
 *   and scrolling up/down never jumps.
 */
export function computeSlidingCardWindow(input: SlidingWindowInput): SlidingWindowResult {
  const totalItems = Math.max(0, Math.floor(input.totalItems));
  const cols = Math.max(1, Math.floor(input.columnCount));
  const rowHeight = Math.max(240, Math.round(input.rowHeightPx));
  const totalRows = Math.ceil(totalItems / cols);

  if (totalItems === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      activeStartRow: 0,
      activeEndRow: 0,
      totalRows: 0,
      isVirtualized: false,
    };
  }

  const overscanAbove = Math.max(1, Math.floor(input.overscanRowsAbove ?? (cols === 1 ? 3 : 2)));
  const overscanBelow = Math.max(2, Math.floor(input.overscanRowsBelow ?? (cols === 1 ? 4 : 3)));
  const threshold = input.minInlineWindowThreshold ?? (cols === 1 ? 12 : cols * 6);

  if (totalItems <= threshold) {
    return {
      startIndex: 0,
      endIndex: totalItems,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      activeStartRow: 0,
      activeEndRow: Math.max(0, totalRows - 1),
      totalRows,
      isVirtualized: false,
    };
  }

  const offsetTop = Number.isFinite(input.containerOffsetTop) ? (input.containerOffsetTop as number) : 0;
  const scrollTop = Math.max(0, Number.isFinite(input.scrollTop) ? input.scrollTop : 0);
  const viewportHeight = Math.max(320, Number.isFinite(input.viewportHeight) ? input.viewportHeight : 840);

  const relativeScrollTop = Math.max(0, scrollTop - offsetTop);
  const relativeScrollBottom = Math.max(0, scrollTop + viewportHeight - offsetTop);

  const visibleFirstRow = Math.min(totalRows - 1, Math.floor(relativeScrollTop / rowHeight));
  const visibleLastRow = Math.min(totalRows - 1, Math.floor(relativeScrollBottom / rowHeight));

  const startRow = Math.max(0, visibleFirstRow - overscanAbove);
  const endRowExclusive = Math.min(totalRows, visibleLastRow + 1 + overscanBelow);

  const startIndex = startRow * cols;
  const endIndex = Math.min(totalItems, endRowExclusive * cols);
  const topSpacerPx = startRow * rowHeight;
  const bottomRows = Math.max(0, totalRows - endRowExclusive);
  const bottomSpacerPx = bottomRows * rowHeight;

  return {
    startIndex,
    endIndex,
    topSpacerPx,
    bottomSpacerPx,
    activeStartRow: visibleFirstRow,
    activeEndRow: visibleLastRow,
    totalRows,
    isVirtualized: startRow > 0 || endRowExclusive < totalRows,
  };
}
