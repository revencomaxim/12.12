export interface PrefetchReelRef {
  shortcode: string;
  permalink?: string | null;
}

export interface LoadedFeedBatch {
  batchIndex: number;
  batchStartIndex: number;
  firstShortcode: string;
  shortcodes: string[];
  count: number;
}

export interface PrefetchFetchRequest {
  viewKey: string;
  targetBatchIndex: number;
  page: number;
  excludeIds: string[];
  signal: AbortSignal;
  freshPull?: boolean;
  manualTrigger?: boolean;
  triggerSource?: 'prefetch' | 'scroll' | 'manual';
}

export interface PrefetchFetchResult<T extends PrefetchReelRef = PrefetchReelRef> {
  reels: T[];
  hasMore: boolean;
  scoutingInProgress?: boolean;
  keysExhausted?: boolean;
  debouncedDuplicate?: boolean;
  allowLiveReplenish?: boolean;
  nextPage?: number | null;
  filterEmptyReason?: string | null;
  warning?: string;
  /** Number of unique net-new shortcodes accepted by the controller for this response */
  addedCount?: number;
}

export interface PrefetchControllerSnapshot {
  activeViewKey: string;
  batches: LoadedFeedBatch[];
  inFlightTargetBatchIndex: number | null;
  isPrefetching: boolean;
  hasMore: boolean;
  keysExhausted: boolean;
  totalLoadedCount: number;
}

export interface VideoRadarPrefetchCallbacks<T extends PrefetchReelRef = PrefetchReelRef> {
  fetchNextBatch: (req: PrefetchFetchRequest) => Promise<PrefetchFetchResult<T>>;
  onBatchReady: (payload: {
    viewKey: string;
    batch: LoadedFeedBatch;
    newReels: T[];
    result: PrefetchFetchResult<T>;
  }) => void;
  onStateChange?: (snapshot: PrefetchControllerSnapshot) => void;
  onError?: (err: unknown, context: { viewKey: string; targetBatchIndex: number }) => void;
  getExtraExcludeIds?: () => string[];
}

/**
 * Sliding-window "Batch-Ahead" prefetch controller for VideoRadar (`For You` & `Discover`).
 *
 * Contract:
 * - Batch 0 renders -> immediately prefetches Batch 1 in the background.
 * - User scrolls onto Video #1 of Batch K -> silently prefetches Batch K + 1.
 * - Strictly enforces `maxPrefetchAhead = 1` (never fetches Batch K + 2 while still on Batch K).
 * - Single in-flight lock per `(tab, perspective, formatFilter)` view; scrolling up/down over
 *   Video #1 of Batch K or dual triggers (batch-start observer + bottom sentinel) never fire
 *   duplicate requests.
 * - Fast scrollers catching up to the end attach to the ALREADY running prefetch promise.
 * - Switching tab/perspective/format, clicking Try Fresh Pull, or unmounting immediately aborts
 *   the active `AbortController` and discards any late responses.
 * - Automatically stops when `keysExhausted === true` or `hasMore === false`.
 */
export class VideoRadarPrefetchController<T extends PrefetchReelRef = PrefetchReelRef> {
  public readonly maxPrefetchAhead = 1;

  private activeViewKey = '';
  private generation = 0;
  private batches: LoadedFeedBatch[] = [];
  private loadedShortcodes = new Set<string>();
  private triggeredBatchStarts = new Set<number>();
  private hasMore = false;
  private keysExhausted = false;
  private cacheExhaustedWaitingScroll = false;
  private nextPage = 2;
  private inFlight: {
    targetBatchIndex: number;
    controller: AbortController;
    promise: Promise<PrefetchFetchResult<T> | null>;
    generation: number;
  } | null = null;

  private readonly callbacks: VideoRadarPrefetchCallbacks<T>;

  constructor(callbacks: VideoRadarPrefetchCallbacks<T>) {
    this.callbacks = callbacks;
  }

  public getSnapshot(): PrefetchControllerSnapshot {
    let totalLoadedCount = 0;
    for (const b of this.batches) {
      totalLoadedCount += b.count;
    }
    return {
      activeViewKey: this.activeViewKey,
      batches: this.batches.map((b) => ({ ...b, shortcodes: [...b.shortcodes] })),
      inFlightTargetBatchIndex: this.inFlight ? this.inFlight.targetBatchIndex : null,
      isPrefetching: this.inFlight !== null,
      hasMore: this.hasMore,
      keysExhausted: this.keysExhausted,
      totalLoadedCount,
    };
  }

  private emitState(): void {
    this.callbacks.onStateChange?.(this.getSnapshot());
  }

  /**
   * Aborts any in-flight prefetch and resets sliding-window state for a new view key
   * (e.g., switching For You <-> Discover, changing format filter, Try Fresh Pull, or unmount).
   */
  public abortAndReset(
    nextViewKey = '',
    opts?: { hasMore?: boolean; keysExhausted?: boolean; nextPage?: number }
  ): void {
    this.generation += 1;
    if (this.inFlight) {
      try {
        this.inFlight.controller.abort();
      } catch {
        // Ignore abort errors on already-settled controllers
      }
      this.inFlight = null;
    }
    this.activeViewKey = nextViewKey;
    this.batches = [];
    this.loadedShortcodes.clear();
    this.triggeredBatchStarts.clear();
    this.hasMore = Boolean(opts?.hasMore);
    this.keysExhausted = Boolean(opts?.keysExhausted);
    this.cacheExhaustedWaitingScroll = false;
    this.nextPage =
      typeof opts?.nextPage === 'number' && Number.isFinite(opts.nextPage) && opts.nextPage >= 1
        ? Math.min(11, Math.round(opts.nextPage))
        : 2;
    this.emitState();
  }

  public dispose(): void {
    this.abortAndReset('');
  }

  /**
   * Restores previously cached tab batches when switching back to a tab (e.g., Discover -> For You -> Discover)
   * without triggering duplicate Batch 1 fetches if Batch 1 is already cached.
   */
  public restoreCachedBatches(
    viewKey: string,
    reels: readonly T[],
    cachedBatches: readonly LoadedFeedBatch[],
    opts: {
      hasMore: boolean;
      keysExhausted?: boolean;
      nextPage?: number | null;
    }
  ): void {
    const resolvedNextPage =
      typeof opts.nextPage === 'number' && Number.isFinite(opts.nextPage) && opts.nextPage >= 1
        ? Math.min(11, Math.round(opts.nextPage))
        : 2;

    this.abortAndReset(viewKey, {
      hasMore: opts.hasMore && !opts.keysExhausted,
      keysExhausted: Boolean(opts.keysExhausted),
      nextPage: resolvedNextPage,
    });

    for (const r of reels) {
      const code = String(r.shortcode || '').trim();
      if (code) this.loadedShortcodes.add(code);
    }

    if (cachedBatches.length > 0) {
      this.batches = cachedBatches.map((b) => ({
        ...b,
        shortcodes: [...b.shortcodes],
      }));
      // Mark all already-followed batch starts as triggered so Batch K+1 is not re-requested
      for (let i = 0; i < this.batches.length - 1; i++) {
        this.triggeredBatchStarts.add(this.batches[i].batchIndex);
      }
    } else if (this.loadedShortcodes.size > 0) {
      const codes = Array.from(this.loadedShortcodes);
      this.batches = [
        {
          batchIndex: 0,
          batchStartIndex: 0,
          firstShortcode: codes[0],
          shortcodes: codes,
          count: codes.length,
        },
      ];
    }
    this.emitState();
  }

  /**
   * Registers Batch 0 after initial feed load and immediately starts silent background
   * prefetching of Batch 1 (zero wait before user reaches the bottom of Batch 0).
   */
  public registerInitialBatch(
    viewKey: string,
    reels: readonly T[],
    opts: {
      hasMore: boolean;
      keysExhausted?: boolean;
      nextPage?: number | null;
      autoPrefetchBatch1?: boolean;
    }
  ): Promise<PrefetchFetchResult<T> | null> {
    const resolvedNextPage =
      typeof opts.nextPage === 'number' && Number.isFinite(opts.nextPage) && opts.nextPage >= 1
        ? Math.min(11, Math.round(opts.nextPage))
        : 2;

    this.abortAndReset(viewKey, {
      hasMore: opts.hasMore && !opts.keysExhausted,
      keysExhausted: Boolean(opts.keysExhausted),
      nextPage: resolvedNextPage,
    });

    const uniqueCodes: string[] = [];
    for (const r of reels) {
      const code = String(r.shortcode || '').trim();
      if (!code || this.loadedShortcodes.has(code)) continue;
      this.loadedShortcodes.add(code);
      uniqueCodes.push(code);
    }

    if (uniqueCodes.length > 0) {
      this.batches.push({
        batchIndex: 0,
        batchStartIndex: 0,
        firstShortcode: uniqueCodes[0],
        shortcodes: uniqueCodes,
        count: uniqueCodes.length,
      });
    }
    this.emitState();

    const shouldPrefetch = opts.autoPrefetchBatch1 !== false;
    if (shouldPrefetch && uniqueCodes.length > 0 && this.hasMore && !this.keysExhausted) {
      return this.onBatchFirstCardVisible(0);
    }
    return Promise.resolve(null);
  }

  /**
   * Called when Video #1 of `batchIndex` enters the viewport (via IntersectionObserver
   * or sliding-window scroll position).
   * Silently prefetches Batch `batchIndex + 1` subject to `maxPrefetchAhead = 1` and single-flight lock.
   */
  public onBatchFirstCardVisible(batchIndex: number): Promise<PrefetchFetchResult<T> | null> {
    if (!this.activeViewKey || this.batches.length === 0) {
      return Promise.resolve(null);
    }
    if (!this.hasMore || this.keysExhausted || this.cacheExhaustedWaitingScroll) {
      return Promise.resolve(null);
    }
    if (!Number.isInteger(batchIndex) || batchIndex < 0) {
      return Promise.resolve(null);
    }

    const latestLoadedBatchIndex = this.batches[this.batches.length - 1].batchIndex;
    const targetBatchIndex = batchIndex + 1;

    // Target batch already loaded -> nothing to prefetch
    if (targetBatchIndex <= latestLoadedBatchIndex) {
      return Promise.resolve(null);
    }

    // Strict maxPrefetchAhead = 1: never fetch K + 2 ahead
    if (targetBatchIndex > latestLoadedBatchIndex + this.maxPrefetchAhead) {
      return Promise.resolve(null);
    }

    // Already triggered for this batch start (scrolling up & down over Video #1 of Batch K)
    if (this.triggeredBatchStarts.has(batchIndex)) {
      if (this.inFlight && this.inFlight.targetBatchIndex === targetBatchIndex) {
        return this.inFlight.promise;
      }
      return Promise.resolve(null);
    }

    // Single in-flight lock per view
    if (this.inFlight) {
      return this.inFlight.promise;
    }

    this.triggeredBatchStarts.add(batchIndex);
    return this.startPrefetch(targetBatchIndex, {
      freshPull: false,
      manualTrigger: false,
      triggerSource: 'prefetch',
    });
  }

  /**
   * Unified single-flight catch-up & manual fresh-pull entry point:
   * - Normal scroll/bottom sentinel (`freshPull` false/omitted): if Batch K + 1 is ALREADY
   *   in flight, attaches cleanly to the existing promise with ZERO duplicate HTTP calls.
   * - Manual Try Fresh Pull (`freshPull: true`): aborts any stuck in-flight request while
   *   preserving loaded batches, resets `keysExhausted`/`hasMore`, and fires one single-flight
   *   fresh pull for the next batch.
   */
  public attachOrLoadNext(opts?: {
    freshPull?: boolean;
    manualTrigger?: boolean;
    pageOverride?: number;
  }): Promise<PrefetchFetchResult<T> | null> {
    if (!opts?.freshPull && !opts?.manualTrigger) {
      if (this.inFlight && this.inFlight.generation === this.generation) {
        return this.inFlight.promise;
      }
      if (!this.activeViewKey || this.batches.length === 0 || !this.hasMore || this.keysExhausted) {
        return Promise.resolve(null);
      }
      this.cacheExhaustedWaitingScroll = false;
      const latestLoadedBatchIndex = this.batches[this.batches.length - 1].batchIndex;
      return this.startPrefetch(latestLoadedBatchIndex + 1, {
        freshPull: false,
        manualTrigger: false,
        triggerSource: 'scroll',
      });
    }

    // Manual trigger or freshPull: if an identical manual request is already in-flight, attach;
    // otherwise abort any stale background prefetch and fire one single-flight request.
    if (!this.activeViewKey) {
      return Promise.resolve(null);
    }
    this.generation += 1;
    if (this.inFlight) {
      try {
        this.inFlight.controller.abort();
      } catch {
        // ignore abort error
      }
      this.inFlight = null;
    }
    this.keysExhausted = false;
    this.hasMore = true;
    this.cacheExhaustedWaitingScroll = false;
    if (
      typeof opts.pageOverride === 'number' &&
      Number.isFinite(opts.pageOverride) &&
      opts.pageOverride >= 1
    ) {
      this.nextPage = Math.min(11, Math.round(opts.pageOverride));
    }
    const latestLoadedBatchIndex =
      this.batches.length > 0 ? this.batches[this.batches.length - 1].batchIndex : -1;
    return this.startPrefetch(latestLoadedBatchIndex + 1, {
      freshPull: Boolean(opts.freshPull),
      manualTrigger: Boolean(opts.manualTrigger),
      triggerSource: 'manual',
    });
  }

  /**
   * Looks up the `batchIndex` for a card's `shortcode` if it is Video #1 of a loaded batch.
   */
  public getBatchIndexForFirstShortcode(shortcode: string): number | null {
    const clean = String(shortcode || '').trim();
    if (!clean) return null;
    for (const batch of this.batches) {
      if (batch.firstShortcode === clean) return batch.batchIndex;
    }
    return null;
  }

  private collectMergedExcludeIds(): string[] {
    const merged = new Set<string>(this.loadedShortcodes);
    const extras = this.callbacks.getExtraExcludeIds?.() || [];
    for (const raw of extras) {
      const clean = String(raw || '').trim();
      if (clean) merged.add(clean);
    }
    return Array.from(merged);
  }

  private startPrefetch(
    targetBatchIndex: number,
    opts?: { freshPull?: boolean; manualTrigger?: boolean; triggerSource?: 'prefetch' | 'scroll' | 'manual' }
  ): Promise<PrefetchFetchResult<T> | null> {
    const viewKey = this.activeViewKey;
    const gen = this.generation;
    const controller = new AbortController();
    const excludeIds = this.collectMergedExcludeIds();
    const requestPage = this.nextPage;
    const triggerSource = opts?.triggerSource ?? (opts?.freshPull || opts?.manualTrigger ? 'manual' : 'prefetch');

    const promise = (async (): Promise<PrefetchFetchResult<T> | null> => {
      try {
        const result = await this.callbacks.fetchNextBatch({
          viewKey,
          targetBatchIndex,
          page: requestPage,
          excludeIds,
          signal: controller.signal,
          freshPull: Boolean(opts?.freshPull),
          manualTrigger: Boolean(opts?.manualTrigger),
          triggerSource,
        });

        // Discard late response if aborted or view changed
        if (controller.signal.aborted || gen !== this.generation || viewKey !== this.activeViewKey) {
          return null;
        }

        const uniqueNewReels: T[] = [];
        const newShortcodes: string[] = [];
        for (const r of result.reels || []) {
          const code = String(r.shortcode || '').trim();
          if (!code || this.loadedShortcodes.has(code)) continue;
          this.loadedShortcodes.add(code);
          uniqueNewReels.push(r);
          newShortcodes.push(code);
        }

        const nextKeysExhausted = Boolean(result.keysExhausted);
        const allowReplenishOnScroll =
          triggerSource === 'prefetch' &&
          uniqueNewReels.length === 0 &&
          !nextKeysExhausted &&
          Boolean(result.allowLiveReplenish);
        this.keysExhausted = nextKeysExhausted;
        this.cacheExhaustedWaitingScroll = allowReplenishOnScroll;
        this.hasMore = !nextKeysExhausted && (Boolean(result.hasMore) || allowReplenishOnScroll);
        if (
          typeof result.nextPage === 'number' &&
          Number.isFinite(result.nextPage) &&
          result.nextPage >= 1
        ) {
          this.nextPage = Math.min(11, Math.round(result.nextPage));
        } else {
          this.nextPage = requestPage >= 11 ? 1 : requestPage + 1;
        }

        const enrichedResult: PrefetchFetchResult<T> = {
          ...result,
          hasMore: this.hasMore,
          allowLiveReplenish: allowReplenishOnScroll,
          addedCount: uniqueNewReels.length,
        };

        if (uniqueNewReels.length > 0) {
          this.cacheExhaustedWaitingScroll = false;
          let batchStartIndex = 0;
          for (const b of this.batches) {
            batchStartIndex += b.count;
          }
          const newBatch: LoadedFeedBatch = {
            batchIndex: targetBatchIndex,
            batchStartIndex,
            firstShortcode: newShortcodes[0],
            shortcodes: newShortcodes,
            count: uniqueNewReels.length,
          };
          this.batches.push(newBatch);
          this.callbacks.onBatchReady({
            viewKey,
            batch: newBatch,
            newReels: uniqueNewReels,
            result: enrichedResult,
          });
        } else if (result.scoutingInProgress && this.hasMore) {
          // Background scout is still populating fresh reels: release this batch trigger so
          // scrolling or the scouting recheck can cleanly load this batch once it lands.
          this.triggeredBatchStarts.delete(targetBatchIndex - 1);
        } else if (!this.hasMore) {
          // No more results available -> stop prefetching cleanly
          this.hasMore = false;
        }

        return enrichedResult;
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        if (isAbort || gen !== this.generation || viewKey !== this.activeViewKey) {
          return null;
        }
        // If error signals exhausted credits, stop further auto-prefetching
        const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
        if (errMsg.includes('credit') || errMsg.includes('exhausted') || errMsg.includes('402')) {
          this.keysExhausted = true;
          this.hasMore = false;
        }
        this.callbacks.onError?.(err, { viewKey, targetBatchIndex });
        return null;
      } finally {
        if (this.inFlight && this.inFlight.generation === gen) {
          this.inFlight = null;
          this.emitState();
        }
      }
    })();

    this.inFlight = {
      targetBatchIndex,
      controller,
      promise,
      generation: gen,
    };
    this.emitState();
    return promise;
  }
}
