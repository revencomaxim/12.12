import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  serveVideoRadarV2Feed,
  triggerBackgroundRadarScout,
  V2_DB_FETCH_LIMIT,
  type RadarScoutReelRow,
} from './index.ts';
import {
  clearRadarSessionQueueForTests,
  getRadarQueueExcludeIds,
  getRadarQueueViewedIds,
  markRadarShortcodeViewed,
  setRadarSessionQueueItems,
} from './radarSessionQueue.ts';
import { VideoRadarPrefetchController } from '../../utils/videoRadarPrefetchController.ts';
import type { GlobalReelItem } from '../../types/reelsFeed.ts';

function makeReel(idx: number, overrides?: Partial<RadarScoutReelRow>): RadarScoutReelRow {
  const code = overrides?.shortcode || `DEEP_${String(idx).padStart(4, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: overrides?.creator_handle || `filmmaker_deep_${idx}`,
    title: overrides?.title || `Cinematic camera lighting breakdown #${idx}`,
    caption:
      overrides?.caption ||
      `Solo filmmaking lighting breakdown and storytelling framing tip #${idx}.`,
    thumb_r2_url: `https://media.youtumax.com/radar-thumbs/${code}.jpg`,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 55_000 + idx * 100,
    likes: 3_100,
    comments: 95,
    outlier_score: 2.6,
    outlier_basis: 'niche',
    source_type: idx % 2 === 0 ? 'channel_sync' : 'niche_trend',
    engagement_rate: 5.5,
    posted_at: new Date(Date.now() - (idx + 1) * 3_600_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
    verified_niche: 'filmmaking',
    niche_confidence: 0.94,
    trend_keywords: ['filmmaking'],
    search_tags: ['solo-filmmaking', 'lang:en'],
    video_format: idx % 2 === 0 ? 'tutorial_breakdown' : 'talking_head',
    video_format_secondary: null,
    format_source: 'ai_vision',
    format_confidence: 0.91,
    language: 'en',
    scout_channel: idx % 2 === 0 ? 'creator_match' : 'open_discovery',
    is_low_craft: false,
    is_shock_or_graphic: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function createRangeAwareMockSupabase(
  initialReels: RadarScoutReelRow[],
  opts?: { failMissingColumnOnce?: boolean }
) {
  let rows = [...initialReels];
  let failedMissingCol = false;
  const queryLog: Array<{
    columns: string;
    range: [number, number] | null;
    limit: number | null;
  }> = [];

  const mock = {
    from(table: string) {
      if (table === 'global_reels') {
        let selectedCols = '*';
        let rangeBounds: [number, number] | null = null;
        let limitVal: number | null = null;

        const execute = async () => {
          queryLog.push({ columns: selectedCols, range: rangeBounds, limit: limitVal });
          if (opts?.failMissingColumnOnce && !failedMissingCol && selectedCols !== '*') {
            failedMissingCol = true;
            return {
              data: null,
              error: { message: 'column global_reels.duration_sec does not exist' },
            };
          }
          let out = [...rows];
          if (rangeBounds) {
            out = out.slice(rangeBounds[0], rangeBounds[1] + 1);
          } else if (limitVal !== null) {
            out = out.slice(0, limitVal);
          }
          return { data: out, error: null };
        };

        const builder: Record<string, unknown> = {
          select(cols: string) {
            selectedCols = cols;
            return builder;
          },
          overlaps() {
            return builder;
          },
          in() {
            return builder;
          },
          eq() {
            return builder;
          },
          not() {
            return builder;
          },
          gte() {
            return builder;
          },
          or() {
            return builder;
          },
          order() {
            return builder;
          },
          limit(n: number) {
            limitVal = n;
            return execute();
          },
          range(from: number, to: number) {
            rangeBounds = [from, to];
            return execute();
          },
          upsert() {
            return Promise.resolve({ data: [], error: null });
          },
          then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
            return execute().then(resolve, reject);
          },
        };
        return builder;
      }

      const noop: Record<string, unknown> = {
        select: () => noop,
        eq: () => noop,
        order: () => noop,
        limit: () => Promise.resolve({ data: [], error: null }),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        upsert: () => Promise.resolve({ data: null, error: null }),
      };
      return noop;
    },
  };

  return {
    supabase: mock as unknown as SupabaseClient,
    queryLog,
    setRows(next: RadarScoutReelRow[]) {
      rows = [...next];
    },
  };
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearRadarSessionQueueForTests();
});

test('1. Deep multi-slice DB scan surfaces unseen reels beyond row 350 using lean column projection', async () => {
  // 420 valid reels in DB: user has ALREADY seen the newest 350 rows (0..349),
  // while rows 350..419 are unseen verified filmmaking reels.
  const allRows = Array.from({ length: 420 }, (_, i) => makeReel(i));
  const seenIds = allRows.slice(0, V2_DB_FETCH_LIMIT).map((r) => r.shortcode);

  const mock = createRangeAwareMockSupabase(allRows);
  let coldScoutCalls = 0;

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'power-creator-1',
      profileId: 'default',
      primaryNiche: 'Cinematic Filmmaking & Visual Storytelling',
      targetLanguage: 'English',
      scope: 'my_niche',
      batchSize: 12,
      excludeIds: seenIds,
    },
    {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        throw new Error('Should NOT run cold scout when deeper DB slice has 70 unseen reels');
      },
      triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: true, promise: null }),
    }
  );

  // Must find a full 12-card batch from Slice 1 (rows 350..699) with 0 cold-scout calls
  assert.equal(coldScoutCalls, 0);
  assert.equal(result.reels.length, 12);

  // Zero seen shortcodes from rows 0..349 may ever leak back
  const seenSet = new Set(seenIds);
  for (const r of result.reels) {
    assert.ok(!seenSet.has(r.shortcode), `Seen reel ${r.shortcode} must never be returned`);
  }

  // Verify Slice 0 used lean column projection (no giant transcript/ai_breakdown blobs) AND Slice 1 used .range(350, 699)
  assert.ok(mock.queryLog.length >= 2, 'Expected Slice 0 + Slice 1 range scan');
  assert.ok(!mock.queryLog[0].columns.includes('transcript'));
  assert.ok(!mock.queryLog[0].columns.includes('ai_breakdown'));
  assert.deepEqual(mock.queryLog[1].range, [V2_DB_FETCH_LIMIT, V2_DB_FETCH_LIMIT * 2 - 1]);
});

test('2. Lean projection automatically falls back to * when an older schema lacks an optional column', async () => {
  const rows = Array.from({ length: 16 }, (_, i) => makeReel(i));
  const mock = createRangeAwareMockSupabase(rows, { failMissingColumnOnce: true });

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'schema-compat-user',
      profileId: 'default',
      primaryNiche: 'Cinematic Filmmaking & Visual Storytelling',
      targetLanguage: 'English',
      scope: 'my_niche',
      batchSize: 12,
    },
    {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: true, promise: null }),
    }
  );

  assert.equal(result.reels.length, 12);
  assert.equal(mock.queryLog.length, 2);
  assert.notEqual(mock.queryLog[0].columns, '*');
  assert.equal(mock.queryLog[1].columns, '*');
});

test('3. Empty warm DB piggybacks on already-in-flight background scout with zero duplicate ScrapeCreators calls', async () => {
  const mock = createRangeAwareMockSupabase([]);
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Cinematic Filmmaking & Visual Storytelling',
    targetLanguage: 'English',
  });

  let scrapeCalls = 0;
  // Kick off background scout first (simulating a scout already running before user scrolls to bottom)
  const bg = triggerBackgroundRadarScout({
    plan,
    scope: 'my_niche',
    unseenRemaining: 0,
    deps: {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async (pathAndQuery: string) => {
        scrapeCalls += 1;
        await new Promise((r) => setTimeout(r, 40));
        if (pathAndQuery.includes('/search/profiles')) {
          return { users: [] };
        }
        return {
          reels: Array.from({ length: 8 }, (_, idx) => ({
            code: `PIGGY_${idx + 1}`,
            user: { username: `cinema_dp_${idx + 1}` },
            caption: {
              text: `Cinematic filmmaking camera lighting breakdown for solo filmmakers #${idx + 1}`,
            },
            play_count: 85_000 + idx * 5_000,
            like_count: 4_200,
            comment_count: 140,
            taken_at: Math.floor((Date.now() - 2 * 86_400_000) / 1000),
          })),
        };
      },
      nicheClassifierDeps: {
        modelImpl: async () =>
          Array.from({ length: 8 }, (_, idx) => ({
            shortcode: `PIGGY_${idx + 1}`,
            verified_niche: 'filmmaking' as const,
            confidence: 0.94,
            is_shock_or_graphic: false,
            is_low_craft: false,
            fits_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
          })),
      },
    },
  });
  assert.equal(bg.triggered, true);
  assert.equal(bg.inFlight, true);

  // Now simulate a concurrent user feed/load-more hitting empty warm DB while bg is still running
  const res = await serveVideoRadarV2Feed(
    {
      userId: 'piggyback-creator',
      profileId: 'default',
      primaryNiche: 'Cinematic Filmmaking & Visual Storytelling',
      targetLanguage: 'English',
      scope: 'my_niche',
      batchSize: 6,
      backgroundPrefetch: true, // Even background prefetch gets piggybacked reels instead of returning 0!
    },
    {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
    }
  );

  await bg.promise;

  assert.ok(res.reels.length >= 6, `Expected >= 6 reels from in-flight scout piggyback, got ${res.reels.length}`);
  assert.ok(res.reels.every((r) => r.shortcode.startsWith('PIGGY_')));
  assert.ok(scrapeCalls > 0, 'Background scout performed the scrape');
});

test('4. getRadarQueueViewedIds excludes only viewed reels so Page-1 refreshes never hide unseen queued reels', () => {
  const key = 'user-1:default:my_niche:all:en:default';
  const items = ['UNSEEN_A', 'VIEWED_B', 'UNSEEN_C'].map(
    (code) =>
      ({
        shortcode: code,
        permalink: `https://www.instagram.com/reel/${code}/`,
        creator_handle: `creator_${code}`,
        title: code,
        caption: code,
        thumb_r2_url: null,
        video_r2_url: null,
        video_cached: false,
        views: 50_000,
        likes: 2_000,
        comments: 50,
        outlier_score: 2.0,
        engagement_rate: 4.5,
        posted_at: new Date().toISOString(),
        last_stats_refresh_at: new Date().toISOString(),
      }) as GlobalReelItem
  );

  setRadarSessionQueueItems(key, items, { hasMore: true, nextPage: 2 });
  markRadarShortcodeViewed(key, 'VIEWED_B');

  // getRadarQueueExcludeIds (for load-more append) excludes ALL queued items + viewed items
  const appendExcludes = getRadarQueueExcludeIds(key);
  assert.equal(appendExcludes.length, 3);

  // getRadarQueueViewedIds (for Page-1 replace) excludes ONLY truly viewed items!
  const page1Excludes = getRadarQueueViewedIds(key);
  assert.deepEqual(page1Excludes, ['VIEWED_B']);
});

test('5. VideoRadarPrefetchController releases batch trigger when scoutingInProgress returns 0 so continuous scroll retries cleanly', async () => {
  let attempt = 0;
  const readyBatches: string[][] = [];
  const ctrl = new VideoRadarPrefetchController({
    fetchNextBatch: async () => {
      attempt += 1;
      if (attempt === 1) {
        return {
          reels: [],
          hasMore: true,
          scoutingInProgress: true,
          nextPage: 2,
        };
      }
      return {
        reels: [{ shortcode: 'FRESH_NEXT_1' }, { shortcode: 'FRESH_NEXT_2' }],
        hasMore: true,
        scoutingInProgress: false,
        nextPage: 3,
      };
    },
    onBatchReady: ({ newReels }) => {
      readyBatches.push(newReels.map((r) => r.shortcode));
    },
  });

  // Initial batch triggers Batch 1 prefetch -> attempt 1 returns 0 with scoutingInProgress=true
  await ctrl.registerInitialBatch('view-continuous', [{ shortcode: 'INIT_1' }], {
    hasMore: true,
    autoPrefetchBatch1: true,
  });
  assert.equal(attempt, 1);
  assert.equal(readyBatches.length, 0);

  // Because scoutingInProgress=true released the lock on batchIndex 0, re-triggering succeeds immediately!
  const retryRes = await ctrl.onBatchFirstCardVisible(0);
  assert.equal(attempt, 2);
  assert.equal(retryRes?.addedCount, 2);
  assert.deepEqual(readyBatches, [['FRESH_NEXT_1', 'FRESH_NEXT_2']]);
});

test('6. Prefixed guest:<uuid> sessions strictly remain warm-DB-only with zero live ScrapeCreators burn', async () => {
  const mock = createRangeAwareMockSupabase([]);
  let coldCalls = 0;
  let bgCalls = 0;

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'guest:9c3b2f5a-test',
      profileId: 'default',
      primaryNiche: 'Cinematic Filmmaking',
      targetLanguage: 'English',
      scope: 'my_niche',
      manualTrigger: true,
    },
    {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => {
        coldCalls += 1;
        throw new Error('Guest session must NEVER trigger cold scout');
      },
      triggerBackgroundScoutImpl: () => {
        bgCalls += 1;
        return { triggered: true, inFlight: true, onCooldown: false, promise: null };
      },
    }
  );

  assert.equal(coldCalls, 0);
  assert.equal(bgCalls, 0);
  assert.equal(res.reels.length, 0);
});

