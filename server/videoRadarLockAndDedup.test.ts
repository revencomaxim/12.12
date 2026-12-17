import test from 'node:test';
import assert from 'node:assert/strict';
import { isAiApiEndpoint } from '../src/utils/aiClientUtils.ts';
import {
  extractRecentCreatorHandles,
  mergeDeduplicatedReelsWithCreatorWindow,
} from '../src/utils/videoRadarStateUtils.ts';
import {
  clearRadarFeedRankerCachesForTests,
  getActiveRadarFreshLockCountForTests,
  rankAndComposeHybridBatch,
  serveVideoRadarV2Feed,
} from '../src/services/radar/radarFeedRanker.ts';
import type { RadarScoutReelRow } from '../src/services/radar/radarScoutWorker.ts';

function makeReelRow(
  idx: number,
  handle: string,
  views = 120_000,
  channel: 'creator_match' | 'open_discovery' = 'open_discovery'
): RadarScoutReelRow {
  return {
    shortcode: `SC${idx}`,
    creator_handle: handle,
    title: `Filmmaking Breakdown ${idx}`,
    caption: `Sample filmmaking breakdown ${idx}`,
    views,
    likes: Math.round(views * 0.06),
    comments: 140,
    engagement_rate: 6.1,
    outlier_score: 2.5,
    duration_sec: 28,
    posted_at: new Date(Date.now() - idx * 3_600_000).toISOString(),
    niche_tags: ['filmmaking'],
    search_tags: ['filmmaking', 'fmt:b_roll'],
    niche_clusters: ['filmmaking'],
    language: 'en',
    scout_channel: channel,
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    video_r2_url: null,
    thumb_r2_url: null,
    video_cached: false,
    last_stats_refresh_at: new Date().toISOString(),
    permalink: `https://www.instagram.com/reel/SC${idx}/`,
  };
}

test('VideoRadar pagination endpoints bypass client AI debouncer (never emit DEBOUNCED_DUPLICATE)', () => {
  assert.equal(isAiApiEndpoint('/api/reels/feed', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/reels/load-more', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/reels/seen', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/reels/feed?page=2', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/visual-studio/art-direct', 'POST'), true);
});

test('rankAndComposeHybridBatch strictly excludes rolling recent creator handles in both fresh_mix and metric sorts', () => {
  const pool: RadarScoutReelRow[] = [
    makeReelRow(1, 'artartluther', 950_000, 'open_discovery'),
    makeReelRow(2, 'artartluther', 850_000, 'creator_match'),
    makeReelRow(3, 'amazonpublishing', 780_000, 'open_discovery'),
    makeReelRow(4, 'creator_alpha', 400_000, 'open_discovery'),
    makeReelRow(5, 'creator_beta', 350_000, 'creator_match'),
    makeReelRow(6, 'creator_gamma', 300_000, 'open_discovery'),
    makeReelRow(7, 'creator_delta', 250_000, 'open_discovery'),
    makeReelRow(8, 'creator_alpha', 240_000, 'open_discovery'),
  ];

  // 1. Fresh mix with excludeCreatorHandles
  const freshResult = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    sortBy: 'fresh_mix',
    batchSize: 6,
    excludeCreatorHandles: ['artartluther', '@amazonpublishing'],
  });

  const freshHandles = freshResult.selected.map((r) => String(r.creator_handle).toLowerCase());
  assert.equal(freshHandles.includes('artartluther'), false);
  assert.equal(freshHandles.includes('amazonpublishing'), false);
  assert.equal(new Set(freshHandles).size, freshHandles.length, 'no duplicate creators in single batch');

  // 2. Metric sort (views) ALSO strictly excludes rolling recent creator handles and deduplicates creators
  const viewsResult = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    sortBy: 'views',
    batchSize: 6,
    excludeCreatorHandles: ['artartluther', 'amazonpublishing'],
  });

  const viewsHandles = viewsResult.selected.map((r) => String(r.creator_handle).toLowerCase());
  assert.equal(viewsHandles.includes('artartluther'), false);
  assert.equal(viewsHandles.includes('amazonpublishing'), false);
  assert.equal(new Set(viewsHandles).size, viewsHandles.length, 'no duplicate creators in metric sort');
});

test('mergeDeduplicatedReelsWithCreatorWindow blocks adjacent duplicate creators across pagination merges', () => {
  const makeClientReel = (shortcode: string, handle: string) => ({
    shortcode,
    creator_handle: handle,
  });

  const existing = [
    makeClientReel('A1', 'artartluther'),
    makeClientReel('A2', 'amazonpublishing'),
    makeClientReel('A3', 'studio_one'),
  ];
  const recentHandles = extractRecentCreatorHandles(existing, 15);
  assert.deepEqual(recentHandles, ['studio_one', 'amazonpublishing', 'artartluther']);

  const incoming = [
    makeClientReel('B1', 'artartluther'), // duplicate creator in rolling window -> skipped
    makeClientReel('B2', 'fresh_creator_1'),
    makeClientReel('B3', 'fresh_creator_1'), // duplicate inside incoming batch -> skipped
    makeClientReel('B4', 'fresh_creator_2'),
  ];

  const merged = mergeDeduplicatedReelsWithCreatorWindow(existing, incoming, 15);
  assert.deepEqual(
    merged.map((r) => r.shortcode),
    ['A1', 'A2', 'A3', 'B2', 'B4']
  );
});

test('serveVideoRadarV2Feed warm DB reads bypass single-flight lock and freshPull locks always release in finally', async () => {
  clearRadarFeedRankerCachesForTests();
  const rows = [
    makeReelRow(10, 'creator_1', 210_000, 'open_discovery'),
    makeReelRow(11, 'creator_2', 190_000, 'open_discovery'),
    makeReelRow(12, 'creator_3', 180_000, 'creator_match'),
    makeReelRow(13, 'creator_4', 170_000, 'open_discovery'),
    makeReelRow(14, 'creator_5', 160_000, 'open_discovery'),
    makeReelRow(15, 'creator_6', 150_000, 'open_discovery'),
  ];

  const makeChain = (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      or: () => chain,
      overlaps: () => chain,
      gte: () => chain,
      in: () => chain,
      order: () => chain,
      upsert: async () => ({ data: null, error: null }),
      update: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
      limit: async () => ({
        data: table === 'global_reels' ? rows : [],
        error: null,
      }),
    };
    return chain;
  };
  const mockSupabase = { from: (table: string) => makeChain(table) } as any;

  const warmDeps = {
    supabase: mockSupabase,
    skipR2Mirror: true,
    triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
  };

  // Fire 3 concurrent warm reads — must NOT throw or lock-collide
  const results = await Promise.all([
    serveVideoRadarV2Feed(
      {
        userId: 'user-test-1',
        profileId: 'prof-1',
        creatorDna: { niche: 'filmmaking' },
        freshPull: false,
        batchSize: 4,
        excludeHandles: ['creator_1'],
      },
      warmDeps
    ),
    serveVideoRadarV2Feed(
      {
        userId: 'user-test-1',
        profileId: 'prof-1',
        creatorDna: { niche: 'filmmaking' },
        freshPull: false,
        batchSize: 4,
        excludeHandles: ['creator_1'],
      },
      warmDeps
    ),
    serveVideoRadarV2Feed(
      {
        userId: 'user-test-1',
        profileId: 'prof-1',
        creatorDna: { niche: 'filmmaking' },
        freshPull: false,
        batchSize: 4,
        excludeHandles: ['creator_1'],
      },
      warmDeps
    ),
  ]);

  assert.equal(results.length, 3);
  for (const res of results) {
    assert.ok(res.reels.length > 0);
    assert.equal(
      res.reels.some((r) => r.creator_handle === 'creator_1'),
      false,
      'excludeHandles respected by serveVideoRadarV2Feed'
    );
  }
  assert.equal(getActiveRadarFreshLockCountForTests(), 0);

  // Verify freshPull lock releases cleanly even when scout rejects
  await assert.rejects(
    serveVideoRadarV2Feed(
      {
        userId: 'user-test-err',
        profileId: 'prof-1',
        creatorDna: { niche: 'filmmaking' },
        freshPull: true,
        batchSize: 4,
      },
      {
        supabase: mockSupabase,
        skipR2Mirror: true,
        runColdScoutImpl: async () => {
          throw new Error('simulated upstream failure');
        },
      }
    ),
    /simulated upstream failure/
  );
  assert.equal(
    getActiveRadarFreshLockCountForTests(),
    0,
    'freshPull lock MUST always clean up in finally block'
  );
});
