import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInlineWatchdogRemainingMs,
  INLINE_STALL_WATCHDOG_MS,
  shouldAllowInlineFreshRetry,
} from '../components/VideoRadarCard';
import { checkSupabaseGoogleProviderEnabled } from '../lib/supabaseClient';
import {
  clearReelsServiceCachesForTests,
  ReelStreamUnavailableError,
  resolveReelStreamSource,
  runUniversalReelSearch,
  STREAM_UPSTREAM_TIMEOUT_MS,
} from '../services/reelsDatabaseService';

test('P1 #1: inline video watchdog computes non-resetting 14s remaining time and allows silent Attempt-1 fresh recovery at any elapsed time', () => {
  const startedAt = 10_000;
  assert.equal(INLINE_STALL_WATCHDOG_MS, 14_000);
  assert.equal(computeInlineWatchdogRemainingMs(startedAt, startedAt + 2_000), 12_000);
  assert.equal(computeInlineWatchdogRemainingMs(startedAt, startedAt + INLINE_STALL_WATCHDOG_MS + 500), 0);

  // First error at 1.2s -> allows ONE silent fresh recovery
  assert.equal(
    shouldAllowInlineFreshRetry({
      alreadyRetriedFresh: false,
      isUsingFreshFallback: false,
      currentUrl: '/api/reels/ABC123/stream',
      freshUrl: '/api/reels/ABC123/stream?fresh=1',
      startedAtMs: startedAt,
      nowMs: startedAt + 1_200,
    }),
    true
  );

  // First error at 5.0s -> STILL allows silent fresh recovery (no premature 3500ms cutoff!)
  assert.equal(
    shouldAllowInlineFreshRetry({
      alreadyRetriedFresh: false,
      isUsingFreshFallback: false,
      currentUrl: '/api/reels/ABC123/stream',
      freshUrl: '/api/reels/ABC123/stream?fresh=1',
      startedAtMs: startedAt,
      nowMs: startedAt + 5_000,
    }),
    true
  );

  // Already retried once -> never loops
  assert.equal(
    shouldAllowInlineFreshRetry({
      alreadyRetriedFresh: true,
      isUsingFreshFallback: false,
      currentUrl: '/api/reels/ABC123/stream',
      freshUrl: '/api/reels/ABC123/stream?fresh=1',
      startedAtMs: startedAt,
      nowMs: startedAt + 500,
    }),
    false
  );
});

test('P1 #1: resolveReelStreamSource throws structured 410 STREAM_UNAVAILABLE when Instagram returns no MP4 URL', async () => {
  clearReelsServiceCachesForTests();
  assert.equal(STREAM_UPSTREAM_TIMEOUT_MS, 10_000);

  const mockSupabase = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return { data: null, error: null };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof resolveReelStreamSource>[2]>['supabase'];

  const mockFetch = (async () =>
    new Response(JSON.stringify({ data: { xdt_shortcode_media: { shortcode: 'ExPiReD1234' } } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;

  await assert.rejects(
    async () =>
      resolveReelStreamSource(
        'ExPiReD1234',
        { timeoutMs: 2_000 },
        {
          supabase: mockSupabase,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_test_key' } as NodeJS.ProcessEnv,
          fetchImpl: mockFetch,
        }
      ),
    (err: unknown) => {
      assert.ok(err instanceof ReelStreamUnavailableError);
      assert.equal(err.statusCode, 410);
      assert.equal(err.code, 'STREAM_UNAVAILABLE');
      return true;
    }
  );
  clearReelsServiceCachesForTests();
});

test('P1 #2: runUniversalReelSearch local mode filters @porsche/devinjatho accurately with exact total_matching parity and live fallthrough on 0 local handle matches', async () => {
  clearReelsServiceCachesForTests();
  const nowIso = '2026-06-15T12:00:00.000Z';
  const rows = [
    {
      shortcode: 'POR1',
      permalink: 'https://www.instagram.com/reel/POR1/',
      creator_handle: 'porsche',
      title: '911 GT3 RS Track Lap',
      caption: 'Flat six symphony #porsche #motorsport',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 520_000,
      likes: 40_000,
      comments: 500,
      engagement_rate: 7.7,
      outlier_score: 3.1,
      niche_tags: ['automotive'],
      search_tags: [],
      posted_at: '2026-06-10T10:00:00.000Z',
      last_stats_refresh_at: nowIso,
      updated_at: nowIso,
    },
    {
      shortcode: 'POR2',
      permalink: 'https://www.instagram.com/reel/POR2/',
      creator_handle: 'porsche_club',
      title: 'Classic Air-Cooled Meet',
      caption: 'Morning drive with @porsche fans',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 190_000,
      likes: 12_000,
      comments: 140,
      engagement_rate: 6.3,
      outlier_score: 2.0,
      niche_tags: ['automotive'],
      search_tags: [],
      posted_at: '2026-06-11T10:00:00.000Z',
      last_stats_refresh_at: nowIso,
      updated_at: nowIso,
    },
    {
      shortcode: 'UNREL1',
      permalink: 'https://www.instagram.com/reel/UNREL1/',
      creator_handle: 'cooking_daily',
      title: '30 Second Pasta Sauce',
      caption: 'Fresh basil and garlic #pasta',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 890_000,
      likes: 70_000,
      comments: 900,
      engagement_rate: 7.9,
      outlier_score: 4.5,
      niche_tags: ['cooking'],
      search_tags: [],
      posted_at: '2026-06-12T10:00:00.000Z',
      last_stats_refresh_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const mockSupabase = {
    from(table: string) {
      const data = table === 'global_reels' ? rows : [];
      const chain = {
        select() {
          return chain;
        },
        not() {
          return chain;
        },
        gte() {
          return chain;
        },
        eq() {
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return Promise.resolve({ data, error: null });
        },
        upsert() {
          return Promise.resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  } as unknown as NonNullable<Parameters<typeof runUniversalReelSearch>[1]>['supabase'];

  const localRes = await runUniversalReelSearch(
    {
      query: '  @porsche  ',
      localOnly: true,
      live: false,
      limit: 20,
    },
    {
      supabase: mockSupabase,
      skipBackgroundWorkers: true,
      env: {} as NodeJS.ProcessEnv,
    }
  );

  assert.equal(localRes.mode, 'local');
  assert.equal(localRes.reels.length, 2);
  assert.equal(localRes.total_matching, 2);
  assert.equal(localRes.reels[0].shortcode, 'POR1');
  assert.ok(localRes.reels.every((r) => r.shortcode !== 'UNREL1'));

  // Handle with 0 local matches + ScrapeCreators key present + not previewOnly -> falls through to live lookup
  let liveRequestedUrl = '';
  const liveMockFetch = (async (url: string | URL) => {
    liveRequestedUrl = String(url);
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const fallthroughRes = await runUniversalReelSearch(
    {
      query: 'devinjatho',
      localOnly: true,
      live: false,
      limit: 20,
    },
    {
      supabase: mockSupabase,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_live_test' } as NodeJS.ProcessEnv,
      fetchImpl: liveMockFetch,
      scrapeTimeoutMs: 500,
      universalSearchDeadlineMs: 1_000,
    }
  );

  assert.ok(fallthroughRes.creditsUsed >= 1, 'Expected 0-match creator handle to fall through to live ScrapeCreators lookup');
  assert.match(liveRequestedUrl, /devinjatho/i);
  assert.equal(fallthroughRes.reels.length, 0);
  clearReelsServiceCachesForTests();
});

test('P1 #4: checkSupabaseGoogleProviderEnabled detects disabled Google provider without throwing', async () => {
  const cfg = {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon-key-123',
  };

  let sentApiKey = '';
  const disabledEnabled = await checkSupabaseGoogleProviderEnabled({
    config: cfg,
    fetchImpl: (async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      sentApiKey = headers?.apikey || '';
      return new Response(JSON.stringify({ external: { email: true, google: false } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch,
  });
  assert.equal(sentApiKey, 'anon-key-123');
  assert.equal(disabledEnabled, false);

  const enabled = await checkSupabaseGoogleProviderEnabled({
    config: cfg,
    fetchImpl: (async () =>
      new Response(JSON.stringify({ external: { email: true, google: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch,
  });
  assert.equal(enabled, true);

  // Network error fails open so Google OAuth isn't broken by a transient settings check failure
  const failedProbe = await checkSupabaseGoogleProviderEnabled({
    config: cfg,
    fetchImpl: (async () => {
      throw new Error('network down');
    }) as typeof fetch,
  });
  assert.equal(failedProbe, true);
});
