import assert from 'node:assert/strict';
import test from 'node:test';

import { rankAndComposeHybridBatch } from '../src/services/radar/radarFeedRanker.ts';
import { selectSnowballCreators } from '../src/services/radar/radarScoutWorker.ts';
import { trackUserChannel } from '../src/services/reelsDatabaseService.ts';
import { passesReadPathTriageFilter } from './videoRadarTriageService.ts';

function makeFakeSupabase(seed: {
  creators?: Array<Record<string, unknown>>;
  reels?: Array<Record<string, unknown>>;
}) {
  const upserts: Array<{ table: string; payload: unknown }> = [];
  const creators = seed.creators || [];
  const reels = seed.reels || [];

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const rows = table === 'global_creators' ? creators : table === 'global_reels' ? reels : [];
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? '').toLowerCase() === String(val ?? '').toLowerCase());
          return chain;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals.map((v) => String(v ?? '').toLowerCase()));
          filters.push((r) => set.has(String(r[col] ?? '').toLowerCase()));
          return chain;
        },
        gte() {
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return Promise.resolve({
            data: rows.filter((r) => filters.every((fn) => fn(r))),
            error: null,
          });
        },
        maybeSingle() {
          return Promise.resolve({
            data: rows.filter((r) => filters.every((fn) => fn(r)))[0] ?? null,
            error: null,
          });
        },
        upsert(payload: unknown) {
          upserts.push({ table, payload });
          return Promise.resolve({ data: payload, error: null });
        },
        then(resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown) {
          return Promise.resolve(
            resolve({ data: rows.filter((r) => filters.every((fn) => fn(r))), error: null })
          );
        },
      };
      return chain;
    },
  };

  return { client: client as any, upserts };
}

test('Free-tier track-channel saves handle to user_tracked_channels with 0 ScrapeCreators calls, and V2 ranker + snowballing honor tracked creators and 12h cooldown', async () => {
  let scCalls = 0;
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { client, upserts } = makeFakeSupabase({
    creators: [
      {
        handle: 'stale_fav',
        full_name: 'Stale Fav',
        avatar_r2_url: null,
        followers_count: 25000,
        median_views: 9000,
        last_synced_at: null,
        last_reels_pulled_at: twoDaysAgo,
      },
      {
        handle: 'fresh_fav',
        full_name: 'Fresh Fav',
        avatar_r2_url: null,
        followers_count: 25000,
        median_views: 9000,
        last_synced_at: null,
        last_reels_pulled_at: twoHoursAgo,
      },
    ],
    reels: [],
  });

  const trackResult = await trackUserChannel(
    { userId: 'free-user-1', handle: '@stale_fav', force: true, allowLiveSync: false },
    {
      supabase: client,
      env: { SCRAPECREATORS_API_KEY: 'unused-key' },
      fetchImpl: async () => {
        scCalls += 1;
        throw new Error('ScrapeCreators must not be called for Free tier + Track');
      },
    }
  );
  assert.equal(scCalls, 0);
  assert.equal(trackResult.creditsUsed, 0);
  assert.equal(trackResult.liveSyncSkipped, true);
  assert.equal(upserts[0]?.table, 'user_tracked_channels');

  const snowball = await selectSnowballCreators(client, ['filmmaking'], 'en', 3, Date.now(), {
    trackedHandles: ['stale_fav', 'fresh_fav'],
  });
  assert.deepEqual(
    snowball.map((s) => s.handle),
    ['stale_fav']
  );

  const nowIso = new Date().toISOString();
  const makeRow = (sc: string, handle: string, outlier: number) => ({
    shortcode: sc,
    permalink: `https://instagram.com/reel/${sc}/`,
    creator_handle: handle,
    title: 'Lighting setup for talking head reels',
    caption: 'How to dial in soft lighting for filmmaking reels',
    thumb_r2_url: 'https://cdn.example.com/t.jpg',
    video_r2_url: 'https://cdn.example.com/v.mp4',
    video_cached: true,
    views: 42000,
    likes: 1100,
    comments: 30,
    outlier_score: outlier,
    posted_at: nowIso,
    duration_seconds: 25,
    video_format: 'talking_head',
    niche_cluster: 'filmmaking',
    search_tags: ['rel:86', 'lang:en', 'spam:false'],
  });

  const ranked = rankAndComposeHybridBatch({
    candidates: [
      makeRow('S1', 'stale_fav', 1.4),
      makeRow('S2', 'stale_fav', 1.9),
      makeRow('O1', 'other_a', 1.4),
      makeRow('O2', 'other_b', 1.4),
    ] as any[],
    targetClusters: ['filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 3,
    sortBy: 'fresh_mix',
    trackedCreatorHandles: ['stale_fav'],
    tunedEnabled: true,
  });

  assert.equal(ranked.selected[0].creator_handle, 'stale_fav');
  assert.equal(ranked.selected.filter((r) => r.creator_handle === 'stale_fav').length, 1);
});

test('Generalized comment-bait regex catches "Comment CINEMA and I\'ll send you a free guide" without false positives', () => {
  const bait = passesReadPathTriageFilter(
    {
      shortcode: 'CB1',
      username: 'cine_growth',
      caption: "Comment CINEMA and I'll send you a free guide",
    },
    { targetLanguage: 'en' }
  );
  assert.equal(bait.allowed, false);
  assert.equal(bait.rejectReason, 'spam_or_bait');

  const quotedBait = passesReadPathTriageFilter(
    {
      shortcode: 'CB2',
      username: 'cine_growth',
      caption: 'Comment "light" for the full diagram right now',
    },
    { targetLanguage: 'en' }
  );
  assert.equal(quotedBait.allowed, false);

  const normalDiscussion = passesReadPathTriageFilter(
    {
      shortcode: 'OK1',
      username: 'real_dp',
      caption: 'Shot this with a single window and negative fill. Comment your favorite lens focal length below.',
    },
    { targetLanguage: 'en' }
  );
  assert.equal(normalDiscussion.allowed, true);
});

test('< 0.7x underperformers rank below >= 1.5x reels in fresh_mix and broken undated zero-like rows are filtered from top views sort', () => {
  const nowIso = new Date().toISOString();
  const base = {
    permalink: 'https://instagram.com/reel/X/',
    title: 'Key light ratio breakdown for interviews',
    caption: 'Simple lighting setup breakdown for crisp interview contrast',
    thumb_r2_url: 'https://cdn.example.com/t.jpg',
    video_r2_url: 'https://cdn.example.com/v.mp4',
    video_cached: true,
    duration_seconds: 26,
    video_format: 'talking_head',
    niche_cluster: 'filmmaking',
    search_tags: ['rel:85', 'lang:en', 'spam:false'],
  };

  const freshMix = rankAndComposeHybridBatch({
    candidates: [
      {
        ...base,
        shortcode: 'UNDER',
        creator_handle: 'creator_under',
        views: 50000,
        likes: 1000,
        comments: 20,
        outlier_score: 0.45,
        posted_at: nowIso,
      },
      {
        ...base,
        shortcode: 'OUTLIER',
        creator_handle: 'creator_out',
        views: 50000,
        likes: 1000,
        comments: 20,
        outlier_score: 1.9,
        posted_at: nowIso,
      },
    ] as any[],
    targetClusters: ['filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 2,
    sortBy: 'fresh_mix',
  });
  assert.deepEqual(
    freshMix.selected.map((r) => r.shortcode),
    ['OUTLIER', 'UNDER']
  );

  const viewsSorted = rankAndComposeHybridBatch({
    candidates: [
      {
        ...base,
        shortcode: 'BROKEN_STUB',
        creator_handle: 'broken_creator',
        views: 999999,
        likes: 0,
        comments: 0,
        outlier_score: null,
        posted_at: null,
      },
      {
        ...base,
        shortcode: 'HEALTHY_TOP',
        creator_handle: 'healthy_creator',
        views: 120000,
        likes: 3400,
        comments: 80,
        outlier_score: 2.1,
        posted_at: nowIso,
      },
    ] as any[],
    targetClusters: ['filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 2,
    sortBy: 'views',
  });
  assert.deepEqual(
    viewsSorted.selected.map((r) => r.shortcode),
    ['HEALTHY_TOP']
  );
});
