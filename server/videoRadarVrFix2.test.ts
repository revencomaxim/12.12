import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyStrictRadarFilters,
  computeRadarOutlierBoost,
  rankAndComposeHybridBatch,
} from '../src/services/radar/radarFeedRanker.ts';
import { selectSnowballCreators } from '../src/services/radar/radarScoutWorker.ts';
import { trackUserChannel, syncCreatorChannel } from '../src/services/reelsDatabaseService.ts';
import {
  inferDeterministicPresenterPersona,
  passesReadPathTriageFilter,
} from './videoRadarTriageService.ts';

function makeFakeSupabase(seed: {
  creators?: Array<Record<string, unknown>>;
  reels?: Array<Record<string, unknown>>;
}) {
  const upserts: Array<{ table: string; payload: unknown }> = [];
  const creators = seed.creators || [];
  const reels = seed.reels || [];

  const client = {
    from(table: string) {
      let filters: Array<(row: Record<string, unknown>) => boolean> = [];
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
          const matched = rows.filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: matched, error: null });
        },
        maybeSingle() {
          const matched = rows.filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: matched[0] ?? null, error: null });
        },
        upsert(payload: unknown) {
          upserts.push({ table, payload });
          return Promise.resolve({ data: payload, error: null });
        },
        then(resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown) {
          const matched = rows.filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve(resolve({ data: matched, error: null }));
        },
      };
      return chain;
    },
  };

  return { client: client as any, upserts };
}

test('trackUserChannel saves bookmark on Free tier with 0 ScrapeCreators calls', async () => {
  let fetchCalls = 0;
  const { client, upserts } = makeFakeSupabase({
    creators: [
      {
        handle: 'cached_creator',
        full_name: 'Cached Creator',
        avatar_r2_url: null,
        followers_count: 50000,
        median_views: 15000,
        last_synced_at: new Date().toISOString(),
      },
    ],
    reels: [
      {
        shortcode: 'CACHE123',
        creator_handle: 'cached_creator',
        title: 'Cached Reel',
        views: 45000,
      },
    ],
  });

  const result = await trackUserChannel(
    { userId: 'u-free', handle: '@cached_creator', force: true, allowLiveSync: false },
    {
      supabase: client,
      env: { SCRAPECREATORS_API_KEY: 'test-key-never-called' },
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('Should not call ScrapeCreators when allowLiveSync is false');
      },
    }
  );

  assert.equal(fetchCalls, 0);
  assert.equal(result.creditsUsed, 0);
  assert.equal(result.fromCache, true);
  assert.equal(result.liveSyncSkipped, true);
  assert.equal(result.reason, 'free_tier_cached_only');
  assert.equal(result.creator.is_tracked, true);
  assert.equal(result.reels.length, 1);
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].table, 'user_tracked_channels');
});

test('syncCreatorChannel honors 12h last_reels_pulled_at cooldown even with null last_synced_at', async () => {
  let fetchCalls = 0;
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { client } = makeFakeSupabase({
    creators: [
      {
        handle: 'pulled_recently',
        full_name: 'Recently Pulled',
        avatar_r2_url: null,
        followers_count: 10000,
        median_views: 5000,
        last_synced_at: null,
        last_reels_pulled_at: twoHoursAgo,
      },
    ],
    reels: [
      {
        shortcode: 'RECENT1',
        creator_handle: 'pulled_recently',
        title: 'Recent Reel',
        views: 25000,
      },
    ],
  });

  const res = await syncCreatorChannel(
    { handle: 'pulled_recently', force: false },
    {
      supabase: client,
      env: { SCRAPECREATORS_API_KEY: 'test-key-never-called' },
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('Should respect last_reels_pulled_at 12h cooldown');
      },
    }
  );

  assert.equal(fetchCalls, 0);
  assert.equal(res.fromCache, true);
  assert.equal(res.creditsUsed, 0);
});

test('computeRadarOutlierBoost demotes < 0.7x underperformers and preserves neutral 0.7x-0.99x band', () => {
  assert.equal(computeRadarOutlierBoost(0.4, 50000), -24);
  assert.equal(computeRadarOutlierBoost(0.69, 50000), -24);
  assert.equal(computeRadarOutlierBoost(0.7, 50000), 0);
  assert.equal(computeRadarOutlierBoost(0.95, 50000), 0);
  assert.ok(computeRadarOutlierBoost(1.5, 50000) > 0);
  assert.ok(computeRadarOutlierBoost(3.0, 50000) > computeRadarOutlierBoost(1.5, 50000));
});

test('applyStrictRadarFilters drops discovery reels missing posted_at with 0 likes', () => {
  const baseReel = {
    permalink: 'https://instagram.com/reel/X/',
    creator_handle: 'creator_a',
    title: 'Lighting setup for talking head reels',
    caption: 'Simple three point lighting setup for talking head videos',
    thumb_r2_url: 'https://cdn.example.com/t.jpg',
    video_r2_url: 'https://cdn.example.com/v.mp4',
    video_cached: true,
    views: 50000,
    comments: 0,
    outlier_score: 2.0,
    duration_seconds: 30,
    video_format: 'talking_head',
    search_tags: ['rel:85', 'lang:en', 'spam:false'],
  };

  const kept = applyStrictRadarFilters(
    [
      { ...baseReel, shortcode: 'NO_DATE_NO_LIKES', posted_at: null, likes: 0 },
      { ...baseReel, shortcode: 'NO_DATE_HAS_LIKES', posted_at: null, likes: 240 },
      { ...baseReel, shortcode: 'HAS_DATE_NO_LIKES', posted_at: new Date().toISOString(), likes: 0 },
    ] as any[],
    {
      minViews: 10000,
      formatFilter: 'all',
      enforceDiscoveryQualityFloor: true,
    }
  );

  assert.deepEqual(
    kept.map((r) => r.shortcode),
    ['NO_DATE_HAS_LIKES', 'HAS_DATE_NO_LIKES']
  );
});

test('rankAndComposeHybridBatch boosts tracked creators in Pool A while keeping max 1 card per creator', () => {
  const nowIso = new Date().toISOString();
  const makeCandidate = (sc: string, handle: string, outlier: number) => ({
    shortcode: sc,
    permalink: `https://instagram.com/reel/${sc}/`,
    creator_handle: handle,
    title: 'Video editing storytelling pacing tip',
    caption: 'How to fix retention in the first three seconds of editing',
    thumb_r2_url: 'https://cdn.example.com/t.jpg',
    video_r2_url: 'https://cdn.example.com/v.mp4',
    video_cached: true,
    views: 45000,
    likes: 1200,
    comments: 40,
    outlier_score: outlier,
    posted_at: nowIso,
    duration_seconds: 28,
    video_format: 'talking_head',
    niche_cluster: 'video_editing',
    search_tags: ['rel:88', 'lang:en', 'spam:false'],
  });

  const result = rankAndComposeHybridBatch({
    candidates: [
      makeCandidate('TRK1', 'fav_creator', 1.4),
      makeCandidate('TRK2', 'fav_creator', 1.8),
      makeCandidate('GEN1', 'other_1', 1.4),
      makeCandidate('GEN2', 'other_2', 1.4),
    ] as any[],
    targetClusters: ['video_editing'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 3,
    sortBy: 'fresh_mix',
    trackedCreatorHandles: ['fav_creator'],
    tunedEnabled: true,
  });

  assert.equal(result.tunedMode, 'blended_65_35');
  const handles = result.selected.map((r) => r.creator_handle);
  assert.equal(handles.filter((h) => h === 'fav_creator').length, 1);
  assert.equal(handles[0], 'fav_creator');
});

test('selectSnowballCreators Phase 1a prioritizes stale/never-pulled tracked handles and skips fresh/suppressed', async () => {
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { client } = makeFakeSupabase({
    creators: [
      { handle: 'stale_tracked', last_reels_pulled_at: twoDaysAgo, median_views: 12000 },
      { handle: 'fresh_tracked', last_reels_pulled_at: twoHoursAgo, median_views: 25000 },
    ],
  });

  const picked = await selectSnowballCreators(client, ['filmmaking'], 'en', 4, Date.now(), {
    trackedHandles: ['fresh_tracked', 'stale_tracked', 'never_pulled', 'blocked_creator'],
    tasteProfile: {
      memoryEnabled: true,
      suppressed: { creator: ['blocked_creator'] },
    } as any,
  });

  const handles = picked.map((p) => p.handle);
  assert.ok(handles.includes('never_pulled'));
  assert.ok(handles.includes('stale_tracked'));
  assert.ok(!handles.includes('fresh_tracked'));
  assert.ok(!handles.includes('blocked_creator'));
  assert.equal(handles[0], 'never_pulled');
});

test('generalized Comment <WORD> bait regex blocks DM-bait without blocking normal discussion prompts', () => {
  const bait1 = passesReadPathTriageFilter(
    {
      shortcode: 'BAIT1',
      username: 'growth_guru',
      caption: 'Comment "PROMPT" and I will DM you the entire system right away',
    },
    { targetLanguage: 'en' }
  );
  assert.equal(bait1.allowed, false);
  assert.equal(bait1.rejectReason, 'spam_or_bait');

  const bait2 = passesReadPathTriageFilter(
    {
      shortcode: 'BAIT2',
      username: 'growth_guru',
      caption: 'Comment BLUEPRINT for the link to my free framework',
    },
    { targetLanguage: 'en' }
  );
  assert.equal(bait2.allowed, false);
  assert.equal(bait2.rejectReason, 'spam_or_bait');

  const editorial = passesReadPathTriageFilter(
    {
      shortcode: 'EDIT1',
      username: 'cine_creator',
      caption: 'Here is how I lit this interview with one key light. Comment your favorite camera angle below.',
    },
    { targetLanguage: 'en' }
  );
  assert.equal(editorial.allowed, true);
});

test('inferDeterministicPresenterPersona extracts deterministic persona tags', () => {
  assert.equal(
    inferDeterministicPresenterPersona(
      { shortcode: 'P1', username: 'duo_life', caption: 'Husband and wife morning coffee routine' },
      'talking_head'
    ),
    'couple'
  );
  assert.equal(
    inferDeterministicPresenterPersona(
      { shortcode: 'P2', username: 'broll_brand', caption: 'Faceless stock footage storytelling tips' },
      'voiceover_broll'
    ),
    'faceless'
  );
  assert.equal(
    inferDeterministicPresenterPersona(
      { shortcode: 'P3', username: 'ana_creates', creatorBio: 'she/her filmmaker' },
      'talking_head'
    ),
    'female'
  );
});
