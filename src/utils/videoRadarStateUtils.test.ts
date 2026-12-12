import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAutoTriggerSearchLoadMore,
  createInitialRadarControllerState,
  filterReelsBySearchInput,
  formatSearchSourceBannerText,
  matchesVideoRadarSearchQuery,
  mergeDeduplicatedReels,
  normalizeRadarSortOption,
  reduceExitSearchState,
  reduceFilterChangeState,
  reduceSearchSubmitState,
  reduceTabChangeState,
  shouldRenderVideoRadarSkeletons,
  sortSearchReels,
  toSearchApiSortParam,
} from './videoRadarStateUtils.ts';

describe('videoRadarStateUtils', () => {
  it('preserves active search mode and query when changing sort or minViews filters', () => {
    const initial = createInitialRadarControllerState('all');
    const searched = reduceSearchSubmitState(initial, 'cinematic', 'topic');
    assert.equal(searched.activeMode, 'search');
    assert.equal(searched.activeQuery, 'cinematic');
    assert.equal(searched.searchScope, 'topic');

    // Simulate paginated scroll before filter change
    const scrolled = { ...searched, offset: 32, livePage: 3, consecutiveEmptyLiveCount: 1 };

    // Change Sort -> Top Views ('views')
    const afterSort = reduceFilterChangeState(scrolled, { sortBy: 'views' });
    assert.equal(afterSort.activeMode, 'search');
    assert.equal(afterSort.activeQuery, 'cinematic');
    assert.equal(afterSort.searchScope, 'topic');
    assert.equal(afterSort.sortBy, 'views');
    assert.equal(afterSort.offset, 0);
    assert.equal(afterSort.livePage, 1);
    assert.equal(afterSort.consecutiveEmptyLiveCount, 0);

    // Change View Floor -> 100K+
    const afterMinViews = reduceFilterChangeState(afterSort, { minViews: '100000' });
    assert.equal(afterMinViews.activeMode, 'search');
    assert.equal(afterMinViews.activeQuery, 'cinematic');
    assert.equal(afterMinViews.sortBy, 'views');
    assert.equal(afterMinViews.minViews, '100000');
    assert.equal(afterMinViews.offset, 0);

    // Explicit Back to Fresh Mix exits search cleanly
    const exited = reduceExitSearchState(afterMinViews);
    assert.equal(exited.activeMode, 'feed');
    assert.equal(exited.activeQuery, null);
    assert.equal(exited.sortBy, 'views');
  });

  it('exits search when switching to Tracked Channels or My Vault tabs', () => {
    const searched = reduceSearchSubmitState(
      createInitialRadarControllerState('all'),
      'gimbal',
      'auto'
    );
    const onVault = reduceTabChangeState(searched, 'vault');
    assert.equal(onVault.activeMode, 'feed');
    assert.equal(onVault.activeQuery, null);
    assert.equal(onVault.activeTab, 'vault');
    assert.equal(onVault.canFetchMoreLive, false);
  });

  it('normalizes sort params consistently between UI and API', () => {
    assert.equal(normalizeRadarSortOption('top_views'), 'views');
    assert.equal(normalizeRadarSortOption('highest_outlier'), 'outlier_score');
    assert.equal(normalizeRadarSortOption('newest'), 'posted_at');
    assert.equal(normalizeRadarSortOption('fresh_mix'), 'fresh_mix');

    assert.equal(toSearchApiSortParam('views'), 'top_views');
    assert.equal(toSearchApiSortParam('outlier_score'), 'highest_outlier');
    assert.equal(toSearchApiSortParam('posted_at'), 'newest');
    assert.equal(toSearchApiSortParam('fresh_mix'), 'fresh_mix');
  });

  it('sorts search reels by views, outlier, newest, and fresh_mix with boosted NEW shortcodes', () => {
    const sample = [
      { shortcode: 'A', views: 50_000, outlier_score: 2.1, posted_at: '2026-10-01T00:00:00Z' },
      { shortcode: 'B', views: 320_000, outlier_score: 1.4, posted_at: '2026-11-01T00:00:00Z' },
      { shortcode: 'C', views: 120_000, outlier_score: 6.5, posted_at: '2026-12-01T00:00:00Z' },
    ];

    assert.deepEqual(
      sortSearchReels({ reels: sample, sort: 'top_views' }).map((r) => r.shortcode),
      ['B', 'C', 'A']
    );
    assert.deepEqual(
      sortSearchReels({ reels: sample, sort: 'highest_outlier' }).map((r) => r.shortcode),
      ['C', 'A', 'B']
    );
    assert.deepEqual(
      sortSearchReels({ reels: sample, sort: 'newest' }).map((r) => r.shortcode),
      ['C', 'B', 'A']
    );

    const boostedFresh = sortSearchReels({
      reels: sample,
      sort: 'fresh_mix',
      seed: 'seed-123',
      boostShortcodes: new Set(['A']),
    });
    assert.equal(boostedFresh[0]?.shortcode, 'A');
  });

  it('deduplicates appended reels and formats local/live search banners', () => {
    const merged = mergeDeduplicatedReels(
      [{ shortcode: 'R1' }, { shortcode: 'R2' }],
      [{ shortcode: 'R2' }, { shortcode: 'R3' }, { shortcode: 'R4' }]
    );
    assert.deepEqual(
      merged.map((r) => r.shortcode),
      ['R1', 'R2', 'R3', 'R4']
    );

    assert.equal(
      formatSearchSourceBannerText({
        source: 'local_cache',
        shownCount: 16,
        totalMatching: 42,
        query: 'cinematic',
        newlyAddedCount: 0,
        livePageShown: 1,
      }),
      'LOCAL LIBRARY · Showing 16 of 42 cached for "cinematic"'
    );

    assert.equal(
      formatSearchSourceBannerText({
        source: 'live_instagram',
        shownCount: 20,
        totalMatching: 20,
        query: 'gimbal',
        newlyAddedCount: 18,
        livePageShown: 2,
        liveCount: 18,
        localCount: 2,
        lane: 'popular',
      }),
      'LIVE INSTAGRAM · 18 new live + 2 library cached · Lane: Popular'
    );
  });

  it('never renders skeletons when reels are loaded, even if initial loading flag is true', () => {
    assert.equal(shouldRenderVideoRadarSkeletons(true, 0), true);
    assert.equal(shouldRenderVideoRadarSkeletons(false, 0), false);
    assert.equal(shouldRenderVideoRadarSkeletons(true, 10), false);
    assert.equal(shouldRenderVideoRadarSkeletons(false, 10), false);
  });

  it('allows endless IntersectionObserver live pulls in Search mode unless exhausted or paused after empty batch', () => {
    assert.equal(
      canAutoTriggerSearchLoadMore({
        activeMode: 'search',
        hasMoreLocal: false,
        canFetchMoreLive: true,
        hasMoreSearch: true,
      }),
      true
    );
    assert.equal(
      canAutoTriggerSearchLoadMore({
        activeMode: 'search',
        hasMoreLocal: false,
        canFetchMoreLive: true,
        hasMoreSearch: true,
        pausedAfterEmpty: true,
      }),
      false
    );
    assert.equal(
      canAutoTriggerSearchLoadMore({
        activeMode: 'search',
        hasMoreLocal: false,
        canFetchMoreLive: false,
        hasMoreSearch: false,
      }),
      false
    );
    assert.equal(
      canAutoTriggerSearchLoadMore({
        activeMode: 'feed',
        hasMoreLocal: false,
        canFetchMoreLive: true,
      }),
      true
    );
  });

  it('filters loaded reels immediately for @creator and topic queries while keeping active server search results intact', () => {
    const reels = [
      {
        shortcode: 'R1',
        creator_handle: 'revenco.film',
        title: 'Lighting setup with practical bulbs',
        caption: 'Warm light setup',
      },
      {
        shortcode: 'R2',
        creator_handle: 'fitness.daily',
        title: 'Push day hypertrophy',
        caption: 'Workout split',
      },
    ];

    assert.equal(matchesVideoRadarSearchQuery(reels[0], '@revenco'), true);
    assert.equal(matchesVideoRadarSearchQuery(reels[1], '@revenco'), false);

    // Live typing in feed mode filters visible cards right away
    const typedFiltered = filterReelsBySearchInput({
      reels,
      inputQuery: '@revenco',
      activeMode: 'feed',
      activeSearchQuery: null,
    });
    assert.deepEqual(
      typedFiltered.map((r) => r.shortcode),
      ['R1']
    );

    // Submitted server search results for the exact activeQuery are preserved even if tokens are semantic
    const serverPreserved = filterReelsBySearchInput({
      reels,
      inputQuery: 'cinematic pacing',
      activeMode: 'search',
      activeSearchQuery: 'cinematic pacing',
    });
    assert.deepEqual(
      serverPreserved.map((r) => r.shortcode),
      ['R1', 'R2']
    );
  });
});
