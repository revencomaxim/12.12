import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VideoRadarTabCoordinator,
  computeSlidingCardWindow,
  resolveVideoRadarColumnCount,
} from './videoRadarFeedState.ts';
import {
  VideoRadarPrefetchController,
  type PrefetchFetchRequest,
  type PrefetchFetchResult,
} from './videoRadarPrefetchController.ts';
import { shouldRenderVideoRadarSkeletons } from './videoRadarStateUtils.ts';

interface MockReel {
  shortcode: string;
  label: string;
}

function makeReels(prefix: string, count: number, startIdx = 0): MockReel[] {
  return Array.from({ length: count }, (_, i) => ({
    shortcode: `${prefix}_${startIdx + i}`,
    label: `${prefix} #${startIdx + i}`,
  }));
}

describe('VideoRadarTabCoordinator — Discover <-> For You tab-switch isolation', () => {
  it('immediately clears old Discover reels, aborts in-flight requests, shows skeletons, and auto-triggers For You fetch', () => {
    const coord = new VideoRadarTabCoordinator<MockReel>('discover');
    const filterKey = 'all|all|trending';

    // Load Discover batch 0
    const discoverReq = coord.beginFeedRequest();
    const discoverReels = makeReels('disc', 12);
    const committedDiscover = coord.commitFeedResponse(
      discoverReq.generation,
      'discover',
      filterKey,
      { reels: discoverReels, totalMatching: 48, hasMoreLocal: true, canFetchMoreLive: true },
      10_000
    );
    assert.equal(committedDiscover, true);

    // Start an in-flight Discover loadMore + a background Discover feed refresh
    const staleFeedReq = coord.beginFeedRequest();
    const staleLoadMoreReq = coord.beginLoadMoreRequest();
    assert.equal(staleFeedReq.controller.signal.aborted, false);
    assert.equal(staleLoadMoreReq.controller.signal.aborted, false);

    // Switch Discover -> For You (For You has never loaded)
    const switched = coord.switchPerspective('for_you', filterKey, { nowMs: 12_000 });

    assert.equal(switched.perspective, 'for_you');
    assert.equal(switched.mode, 'needs_fetch');
    assert.equal(switched.shouldFetch, true);
    assert.deepEqual(switched.bucket.reels, []);
    assert.equal(switched.abortedPreviousFeed, true);
    assert.equal(switched.abortedPreviousLoadMore, true);
    assert.equal(staleFeedReq.controller.signal.aborted, true);
    assert.equal(staleLoadMoreReq.controller.signal.aborted, true);

    // Skeletons render immediately because switched bucket reels are cleared to []
    assert.equal(shouldRenderVideoRadarSkeletons(true, switched.bucket.reels.length), true);

    // Late Discover response arriving after tab switch MUST be dropped
    const lateCommit = coord.commitFeedResponse(
      staleFeedReq.generation,
      'discover',
      filterKey,
      { reels: makeReels('stale_disc', 12) },
      12_500
    );
    assert.equal(lateCommit, false);
    assert.deepEqual(coord.getBucket('for_you').reels, []);
    assert.equal(coord.getBucket('discover').reels[0].shortcode, 'disc_0');
  });

  it('restores isolated Discover cache on Discover -> For You -> Discover and invalidates on filter change', () => {
    const coord = new VideoRadarTabCoordinator<MockReel>('discover');
    const filterA = 'all|all|trending';
    const filterB = 'hook|all|trending';

    // Populate Discover
    const dReq = coord.beginFeedRequest();
    coord.commitFeedResponse(
      dReq.generation,
      'discover',
      filterA,
      { reels: makeReels('disc', 12), totalMatching: 36, canFetchMoreLive: true },
      100_000
    );

    // Switch to For You -> needs fresh fetch
    const toForYou = coord.switchPerspective('for_you', filterA, { nowMs: 101_000 });
    assert.equal(toForYou.mode, 'needs_fetch');
    assert.equal(toForYou.shouldFetch, true);

    // Populate For You
    const fyReq = coord.beginFeedRequest();
    const fyCommitted = coord.commitFeedResponse(
      fyReq.generation,
      'for_you',
      filterA,
      { reels: makeReels('fy', 12), totalMatching: 24, canFetchMoreLive: true },
      102_000
    );
    assert.equal(fyCommitted, true);

    // Switch back For You -> Discover with same filter -> restores cached Discover reels instantaneously
    const backToDiscover = coord.switchPerspective('discover', filterA, { nowMs: 103_000 });
    assert.equal(backToDiscover.mode, 'restored_cache');
    assert.equal(backToDiscover.shouldFetch, false);
    assert.equal(backToDiscover.bucket.reels.length, 12);
    assert.equal(backToDiscover.bucket.reels[0].shortcode, 'disc_0');

    // Switch back to For You with a DIFFERENT filter -> invalidates stale For You cache and triggers fetch
    const toForYouNewFilter = coord.switchPerspective('for_you', filterB, { nowMs: 104_000 });
    assert.equal(toForYouNewFilter.mode, 'needs_fetch');
    assert.equal(toForYouNewFilter.shouldFetch, true);
    assert.deepEqual(toForYouNewFilter.bucket.reels, []);
  });
});

describe('VideoRadarPrefetchController — single-flight dedupe, freshPull & cache restore', () => {
  it('deduplicates dual scroll + bottom-sentinel triggers into ONE HTTP call and enforces maxPrefetchAhead = 1', async () => {
    const calls: PrefetchFetchRequest[] = [];
    let resolveBatch1!: (res: PrefetchFetchResult<MockReel>) => void;

    const ctrl = new VideoRadarPrefetchController<MockReel>({
      fetchNextBatch: (req) => {
        calls.push(req);
        return new Promise((resolve) => {
          resolveBatch1 = resolve;
        });
      },
      onBatchReady: () => {},
    });

    // Register Batch 0 -> auto-starts Batch 1 prefetch
    const p1 = ctrl.registerInitialBatch('discover:all', makeReels('b0', 12), {
      hasMore: true,
      nextPage: 2,
      autoPrefetchBatch1: true,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].targetBatchIndex, 1);

    // Dual triggers while Batch 1 is in-flight:
    // 1) Scrolling over Batch 0 start again
    const p2 = ctrl.onBatchFirstCardVisible(0);
    // 2) Bottom sentinel catch-up
    const p3 = ctrl.attachOrLoadNext();
    // 3) Attempting to jump ahead to Batch 2 while Batch 1 isn't even loaded (maxPrefetchAhead = 1)
    const p4 = ctrl.onBatchFirstCardVisible(1);

    assert.equal(calls.length, 1, 'must NOT fire duplicate HTTP calls');
    assert.strictEqual(p2, p1, 're-triggering Batch 0 must return the same in-flight promise');
    assert.strictEqual(p3, p1, 'attachOrLoadNext must attach to the exact same in-flight promise');
    assert.equal(await p4, null, 'maxPrefetchAhead = 1 must block Batch 2 before Batch 1 loads');

    resolveBatch1({ reels: makeReels('b1', 12), hasMore: true, nextPage: 3 });
    await p1;

    const snap = ctrl.getSnapshot();
    assert.equal(snap.batches.length, 2);
    assert.equal(snap.isPrefetching, false);
    assert.equal(snap.totalLoadedCount, 24);
  });

  it('aborts in-flight prefetch on freshPull and restores cached batches without duplicate Batch 1 fetches', async () => {
    const calls: PrefetchFetchRequest[] = [];
    const resolvers: Array<(res: PrefetchFetchResult<MockReel>) => void> = [];

    const ctrl = new VideoRadarPrefetchController<MockReel>({
      fetchNextBatch: (req) => {
        calls.push(req);
        return new Promise((resolve) => {
          resolvers.push(resolve);
        });
      },
      onBatchReady: () => {},
    });

    const initialPrefetch = ctrl.registerInitialBatch('for_you:all', makeReels('fy0', 12), {
      hasMore: true,
      nextPage: 2,
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].signal.aborted, false);

    // User clicks Try Fresh Pull while Batch 1 is still in flight
    const freshPromise = ctrl.attachOrLoadNext({ freshPull: true, pageOverride: 4 });
    assert.equal(calls[0].signal.aborted, true, 'freshPull must abort previous in-flight request');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].freshPull, true);
    assert.equal(calls[1].page, 4);

    // Resolve stale aborted call first -> must be ignored
    resolvers[0]({ reels: makeReels('stale', 12), hasMore: true, nextPage: 3 });
    assert.equal(await initialPrefetch, null);

    // Resolve freshPull call -> accepted
    resolvers[1]({ reels: makeReels('fresh', 12), hasMore: true, nextPage: 5 });
    await freshPromise;

    const savedSnapshot = ctrl.getSnapshot();
    assert.equal(savedSnapshot.batches.length, 2);
    assert.equal(savedSnapshot.totalLoadedCount, 24);

    // Simulate switching away and restoring cached batches on return
    ctrl.abortAndReset('discover:all');
    ctrl.restoreCachedBatches(
      'for_you:all',
      [...makeReels('fy0', 12), ...makeReels('fresh', 12)],
      savedSnapshot.batches,
      { hasMore: true, nextPage: 5 }
    );

    // Batch 0 -> Batch 1 was already loaded, so observing Batch 0 again must NOT re-fetch Batch 1
    const dup = await ctrl.onBatchFirstCardVisible(0);
    assert.equal(dup, null);
    assert.equal(calls.length, 2);
  });
});

describe('computeSlidingCardWindow & resolveVideoRadarColumnCount — bounded DOM virtualization', () => {
  it('matches responsive VideoRadar grid breakpoints', () => {
    assert.equal(resolveVideoRadarColumnCount(390, false), 1);
    assert.equal(resolveVideoRadarColumnCount(768, false), 2);
    assert.equal(resolveVideoRadarColumnCount(1180, false), 3);
    assert.equal(resolveVideoRadarColumnCount(1180, true), 2);
    assert.equal(resolveVideoRadarColumnCount(1440, false), 4);
    assert.equal(resolveVideoRadarColumnCount(1440, true), 3);
  });

  it('bounds mounted DOM cards and preserves exact pixel scroll height across 72 reels', () => {
    const totalItems = 72;
    const rowHeightPx = 620;

    // Mobile (1 column): 72 rows
    for (const scrollTop of [0, 12_400, 44_000]) {
      const win = computeSlidingCardWindow({
        totalItems,
        scrollTop,
        viewportHeight: 844,
        containerOffsetTop: 120,
        columnCount: 1,
        rowHeightPx,
      });
      const mountedCount = win.endIndex - win.startIndex;
      assert.ok(mountedCount > 0 && mountedCount <= 12, `mobile mountedCount=${mountedCount} should stay <= 12`);
      assert.equal(win.isVirtualized, true);
      const renderedRows = Math.ceil(mountedCount / 1);
      assert.equal(
        win.topSpacerPx + renderedRows * rowHeightPx + win.bottomSpacerPx,
        win.totalRows * rowHeightPx
      );
    }

    // Desktop (4 columns): 18 rows
    for (const scrollTop of [0, 5_000, 10_500]) {
      const win = computeSlidingCardWindow({
        totalItems,
        scrollTop,
        viewportHeight: 900,
        containerOffsetTop: 140,
        columnCount: 4,
        rowHeightPx,
      });
      const mountedCount = win.endIndex - win.startIndex;
      assert.equal(win.startIndex % 4, 0, 'startIndex must align to columnCount');
      assert.ok(mountedCount > 0 && mountedCount <= 32, `desktop mountedCount=${mountedCount} should stay <= 32`);
      const renderedRows = Math.ceil(mountedCount / 4);
      assert.equal(
        win.topSpacerPx + renderedRows * rowHeightPx + win.bottomSpacerPx,
        win.totalRows * rowHeightPx
      );
    }
  });

  it('enforces mobile-only mandatory scroll-snap with overflow-x-clip and disables scroll-anchoring in WorkspaceShell and VideoRadar', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const shellSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/WorkspaceShell.tsx'),
      'utf8'
    );
    const radarSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ReelsResearchFeedView.tsx'),
      'utf8'
    );
    const cardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/VideoRadarCard.tsx'),
      'utf8'
    );
    assert.ok(
      shellSrc.includes('[overflow-anchor:none]'),
      'WorkspaceShell scroll container must disable browser scroll anchoring'
    );
    assert.ok(
      shellSrc.includes('overflow-x-clip') && !shellSrc.includes('overflow-x-hidden'),
      'WorkspaceShell scroll container must use overflow-x-clip instead of overflow-x-hidden for iOS Safari snap propagation'
    );
    assert.ok(
      shellSrc.includes('max-md:snap-y max-md:snap-mandatory md:snap-none'),
      'WorkspaceShell must apply mandatory y scroll-snap on mobile (< md) and none on desktop (>= md)'
    );
    assert.ok(
      cardSrc.includes('max-md:snap-center max-md:snap-always md:snap-none'),
      'VideoRadarCard must apply snap-center and snap-always on mobile (< md) and none on desktop (>= md)'
    );
    assert.ok(
      radarSrc.includes('[overflow-anchor:none]'),
      'ReelsResearchFeedView virtualized grid & spacers must disable browser scroll anchoring'
    );
  });
});
