import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PUBLIC_IG_PLAYS_NOTE,
  computeAverageViews,
  computeMedianViews,
  computeSafeAggregateEngagementRate,
  computeSafeEngagementRate,
  extractRealInstagramViewCount,
  formatChannelPulseErrorMessage,
  mergeChannelPulseMediaSources,
  sanitizeInstagramHandleInput,
} from '../src/utils/channelPulseViewMath.ts';
import { buildPulseReelGlobalItem } from '../src/utils/pulseAnalytics.ts';
import {
  CHANNEL_PULSE_CACHE_MAX_AGE,
  CHANNEL_PULSE_LOCAL_CACHE_TTL_MS,
  CHANNEL_PULSE_LOCK_TTL_MS,
  CHANNEL_PULSE_SC_TIMEOUT_MS,
  ChannelPulseSyncError,
  __clearChannelPulseCacheForTests,
  __getActiveChannelPulseLockCountForTests,
  buildChannelPulseScPaths,
  fetchChannelPulseFast,
  persistChannelPulseToVault,
  type ChannelPulseProfileResult,
} from './channelPulseSyncService.ts';
import {
  clearHeraScrapeUserIdCacheForTests,
  HERASCRAPE_IG_BASE_URL,
  resetProviderCircuitBreakers,
  SHORTVID_BASE_URL,
} from './services/igProviders/index.ts';

test('sanitizeInstagramHandleInput strips URLs, @, whitespace and rejects invalid/reserved handles', () => {
  assert.deepEqual(sanitizeInstagramHandleInput('  @Creator_Studio.99  '), {
    ok: true,
    handle: 'creator_studio.99',
  });
  assert.deepEqual(
    sanitizeInstagramHandleInput('https://www.instagram.com/FilmmakerMax/reels/?igsh=abc'),
    { ok: true, handle: 'filmmakermax' }
  );
  assert.equal(sanitizeInstagramHandleInput('').ok, false);
  assert.equal(sanitizeInstagramHandleInput('https://www.instagram.com/reel/AbCd1234/').ok, false);
  assert.equal(sanitizeInstagramHandleInput('https://www.instagram.com/p/AbCd1234/').ok, false);
  assert.equal(sanitizeInstagramHandleInput('bad handle!').ok, false);
  assert.equal(sanitizeInstagramHandleInput('.leadingdot').ok, false);
  assert.equal(sanitizeInstagramHandleInput('trailingdot.').ok, false);
  assert.equal(sanitizeInstagramHandleInput('double..dot').ok, false);
});

test('extractRealInstagramViewCount inspects nested play_count fields and never overwrites with lower video_view_count or 0', () => {
  // Primary play_count wins over smaller video_view_count
  assert.equal(
    extractRealInstagramViewCount({
      play_count: 148_500,
      video_view_count: 42_100,
      view_count: 10_000,
    }),
    148_500
  );

  // Highest primary play count wins across nested media / clips_metadata / statistics
  assert.equal(
    extractRealInstagramViewCount({
      media: {
        play_count: 0,
        ig_play_count: 95_200,
        clips_metadata: {
          video_play_count: 102_400,
        },
        statistics: {
          view_count: 88_000,
        },
      },
    }),
    102_400
  );

  // CamelCase + fb_play_count + nested node
  assert.equal(
    extractRealInstagramViewCount({
      node: {
        playCount: 12_000,
        videoPlayCount: 25_600,
        fb_play_count: 18_000,
      },
    }),
    25_600
  );

  // Falls back to secondary view_count / video_view_count ONLY when play counts are absent or 0
  assert.equal(
    extractRealInstagramViewCount({
      play_count: 0,
      video_play_count: 0,
      video_view_count: 7_350,
    }),
    7_350
  );
  assert.equal(
    extractRealInstagramViewCount({
      statistics: { viewCount: '19,420' },
    }),
    19_420
  );

  // Pure static photo/carousel with no play counts returns null
  assert.equal(
    extractRealInstagramViewCount({
      __typename: 'GraphImage',
      is_video: false,
      media_type: 1,
      view_count: 500,
    }),
    null
  );

  // Missing / 0 returns null
  assert.equal(extractRealInstagramViewCount({ play_count: 0, views: 0 }), null);
  assert.equal(extractRealInstagramViewCount(null), null);
});

test('mergeChannelPulseMediaSources merges profile + user/posts + user/reels keeping highest play_count, richest caption, and all reels', () => {
  const merged = mergeChannelPulseMediaSources({
    username: 'maxstudio',
    profileItems: [
      {
        node: {
          shortcode: 'ReelAlpha1',
          id: '1111111111',
          is_video: true,
          edge_media_to_caption: { edges: [{ node: { text: 'Short cap' } }] },
          video_view_count: 8_200, // lower than reels play_count!
          edge_liked_by: { count: 400 },
          edge_media_to_comment: { count: 25 },
          taken_at_timestamp: 1_760_000_000,
          display_url: 'https://cdn.example.com/alpha.jpg',
        },
      },
    ],
    postsItems: [
      {
        shortcode: 'ReelAlpha1',
        pk: '1111111111',
        is_video: true,
        caption: 'Full rich caption from posts endpoint with story context and CTA #creator',
        like_count: 450,
        comment_count: 32,
        play_count: 0, // must NOT wipe out real play_count!
        taken_at: 1_760_000_000,
        thumbnail_url: 'https://cdn.example.com/alpha-hd.jpg',
      },
      {
        shortcode: 'PhotoPost2',
        is_video: false,
        media_type: 1,
        caption: 'Static carousel breakdown',
        like_count: 180,
        comment_count: 12,
        taken_at: 1_759_900_000,
      },
    ],
    reelsItems: [
      {
        media: {
          code: 'ReelAlpha1',
          pk: '1111111111',
          play_count: 54_800,
          video_view_count: 19_000,
          like_count: 440,
          comment_count: 30,
          video_duration: 28,
          taken_at: 1_760_000_000,
        },
      },
      {
        // Pinned / recent reel ONLY returned by user/reels (must NOT be dropped!)
        media: {
          code: 'PinnedReel3',
          pk: '3333333333',
          ig_play_count: 210_000,
          like_count: 8_400,
          comment_count: 410,
          caption: 'Pinned viral reel',
          video_duration: 42,
          taken_at: 1_759_800_000,
        },
      },
    ],
  });

  assert.equal(merged.length, 3);
  const alpha = merged.find((p) => p.shortcode === 'ReelAlpha1');
  assert.ok(alpha);
  assert.equal(alpha.viewCount, 54_800, 'Must keep highest real play_count from user/reels');
  assert.equal(alpha.viewSource, 'scrapecreators_api');
  assert.ok(alpha.caption.includes('Full rich caption from posts endpoint'));
  assert.equal(alpha.likeCount, 450);
  assert.equal(alpha.commentCount, 32);
  assert.deepEqual(alpha.sourceHits.sort(), ['posts', 'profile', 'reels']);

  const pinned = merged.find((p) => p.shortcode === 'PinnedReel3');
  assert.ok(pinned, 'Must keep pinned/recent reels absent from profile top 12');
  assert.equal(pinned.viewCount, 210_000);

  const photo = merged.find((p) => p.shortcode === 'PhotoPost2');
  assert.ok(photo);
  assert.equal(photo.isVideo, false);
  assert.equal(photo.viewCount, null);
});

test('computeSafeEngagementRate & aggregate math guard against double-*100 and anomalous likes>views ratios', () => {
  // Normal video post: (500 + 50) / 10000 * 100 = 5.5%
  assert.deepEqual(
    computeSafeEngagementRate({
      likes: 500,
      comments: 50,
      views: 10_000,
      followersCount: 50_000,
      isVideo: true,
    }),
    { rate: 5.5, basis: 'views', anomalous: false }
  );

  // Static photo falls back to followersCount: (100 + 20) / 4000 * 100 = 3%
  assert.deepEqual(
    computeSafeEngagementRate({
      likes: 100,
      comments: 20,
      views: null,
      followersCount: 4_000,
      isVideo: false,
    }),
    { rate: 3, basis: 'followers', anomalous: false }
  );

  // Anomalous likes > views (e.g. stale view count) -> cleanly flagged, never 189.0%
  assert.deepEqual(
    computeSafeEngagementRate({
      likes: 900,
      comments: 45,
      views: 500,
      followersCount: 10_000,
      isVideo: true,
    }),
    { rate: null, basis: 'views', anomalous: true }
  );

  // Aggregate excludes anomalous post while accurately computing valid posts
  const agg = computeSafeAggregateEngagementRate(
    [
      { likeCount: 900, commentCount: 45, viewCount: 500, isVideo: true }, // anomalous
      { likeCount: 400, commentCount: 100, viewCount: 10_000, isVideo: true }, // 5%
    ],
    20_000
  );
  assert.deepEqual(agg, { rate: 5, basis: 'views', anomalous: false });

  // All view posts anomalous -> rate null, anomalous true
  assert.deepEqual(
    computeSafeAggregateEngagementRate(
      [{ likeCount: 1_500, commentCount: 50, viewCount: 800, isVideo: true }],
      20_000
    ),
    { rate: null, basis: 'views', anomalous: true }
  );

  // Average & median view helpers
  assert.equal(computeAverageViews([10_000, 20_000, 30_000, null, 0]), 20_000);
  assert.equal(computeMedianViews([10_000, 90_000, 20_000]), 20_000);
  assert.equal(computeMedianViews([10_000, 20_000]), null);
  assert.ok(PUBLIC_IG_PLAYS_NOTE.includes('excludes cross-posted Facebook views'));
});

test('buildChannelPulseScPaths sets trim=true on profile/reels/posts, cache_max_age=1d when non-forced, and never sends download_media', () => {
  const cached = buildChannelPulseScPaths('maxstudio', { forceRefresh: false });
  assert.equal(CHANNEL_PULSE_CACHE_MAX_AGE, '1d');
  assert.ok(cached.profilePath.includes('/v1/instagram/profile?handle=maxstudio&trim=true'));
  assert.ok(cached.profilePath.includes('cache_max_age=1d'));
  assert.ok(cached.reelsPath.includes('/v1/instagram/user/reels?handle=maxstudio&require_play_counts=true&trim=true'));
  assert.ok(cached.reelsPath.includes('cache_max_age=1d'));
  assert.ok(cached.postsPath.includes('/v2/instagram/user/posts?handle=maxstudio&trim=true'));
  assert.ok(cached.postsPath.includes('cache_max_age=1d'));
  assert.ok(!cached.profilePath.includes('download_media'));
  assert.ok(!cached.reelsPath.includes('download_media'));
  assert.ok(!cached.postsPath.includes('download_media'));

  const live = buildChannelPulseScPaths('maxstudio', { forceRefresh: true });
  assert.ok(live.postsPath.includes('&trim=true'));
  assert.ok(!live.profilePath.includes('cache_max_age='));
  assert.ok(!live.reelsPath.includes('cache_max_age='));
  assert.ok(!live.postsPath.includes('cache_max_age='));
  assert.equal(CHANNEL_PULSE_SC_TIMEOUT_MS, 30_000);
  assert.equal(CHANNEL_PULSE_LOCK_TTL_MS, 60_000);
  assert.equal(CHANNEL_PULSE_LOCAL_CACHE_TTL_MS, 6 * 60 * 60 * 1000);
});

test('fetchChannelPulseFast tolerates partial upstream failure (posts 503) and retries transient 503 ONCE', async () => {
  const calls: string[] = [];
  const timeoutValues: number[] = [];

  const result = await fetchChannelPulseFast(
    '@MaxStudio',
    { forceRefresh: false },
    {
      retryDelayMs: 0,
      disableInFlightLock: true,
      fetchScPath: async (path, timeoutMs) => {
        calls.push(path);
        timeoutValues.push(timeoutMs);

        if (path.includes('/v1/instagram/profile')) {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  username: 'maxstudio',
                  full_name: 'Max Studio',
                  edge_followed_by: { count: 42_000 },
                  edge_owner_to_timeline_media: { count: 120, edges: [] },
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (path.includes('/v1/instagram/user/reels')) {
          const reelsAttempts = calls.filter((c) => c.includes('/v1/instagram/user/reels')).length;
          if (reelsAttempts === 1) {
            // First attempt hits transient 503 -> must retry ONCE and succeed!
            return new Response('Service Unavailable', { status: 503 });
          }
          return new Response(
            JSON.stringify({
              items: [
                {
                  media: {
                    code: 'RetryReel01',
                    play_count: 88_400,
                    like_count: 3_100,
                    comment_count: 95,
                    caption: 'Recovered after 503 retry',
                    taken_at: 1_760_000_000,
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        // user/posts fails persistently with 503 -> must still succeed partially!
        return new Response('Upstream down', { status: 503 });
      },
    }
  );

  assert.equal(result.username, 'maxstudio');
  assert.equal(result.followersCount, 42_000);
  assert.equal(result.recentPosts.length, 1);
  assert.equal(result.recentPosts[0].viewCount, 88_400);
  assert.equal(
    calls.filter((c) => c.includes('/v1/instagram/user/reels')).length,
    2,
    'Transient 503 must retry exactly ONCE'
  );
  assert.equal(
    calls.filter((c) => c.includes('/v2/instagram/user/posts')).length,
    2,
    'Persistent 503 must stop after 1 retry (2 total attempts)'
  );
  assert.ok(timeoutValues.every((t) => t === 30_000));
  assert.ok(result.partialWarnings.length === 1);
  assert.deepEqual(result.sourcesSucceeded.sort(), ['profile', 'reels']);
});

test('fetchChannelPulseFast NEVER retries 404 or 402 and throws distinct error codes', async () => {
  // 404 -> PROFILE_PRIVATE_OR_NOT_FOUND, 1 attempt per endpoint
  const calls404: string[] = [];
  await assert.rejects(
    () =>
      fetchChannelPulseFast(
        'ghost_account',
        {},
        {
          retryDelayMs: 0,
          disableInFlightLock: true,
          fetchScPath: async (path) => {
            calls404.push(path);
            return new Response('Not found', { status: 404 });
          },
        }
      ),
    (err: unknown) =>
      err instanceof ChannelPulseSyncError &&
      err.code === 'PROFILE_PRIVATE_OR_NOT_FOUND' &&
      err.statusCode === 404
  );
  assert.equal(calls404.length, 3, '404 must NEVER trigger retries');

  // 402 -> SC_KEYS_EXHAUSTED, 1 attempt per endpoint
  const calls402: string[] = [];
  await assert.rejects(
    () =>
      fetchChannelPulseFast(
        'some_creator',
        {},
        {
          retryDelayMs: 0,
          disableInFlightLock: true,
          fetchScPath: async (path) => {
            calls402.push(path);
            return new Response('Payment required', { status: 402 });
          },
        }
      ),
    (err: unknown) =>
      err instanceof ChannelPulseSyncError &&
      err.code === 'SC_KEYS_EXHAUSTED' &&
      err.statusCode === 503
  );
  assert.equal(calls402.length, 3, '402 must NEVER trigger retries');

  // Distinct user-facing error copy includes refund notice and snapshot preservation
  const msg404 = formatChannelPulseErrorMessage('PROFILE_PRIVATE_OR_NOT_FOUND', null, {
    refunded: true,
    hasPreviousSnapshot: true,
  });
  assert.ok(msg404.includes('private or could not be found'));
  assert.ok(msg404.includes('No credits were charged.'));
  assert.ok(msg404.includes('previous synced stats'));
});

test('fetchChannelPulseFast deduplicates concurrent in-flight syncs for the same handle and cleans up lock', async () => {
  let profileHits = 0;
  const runFetch = () =>
    fetchChannelPulseFast(
      'dedupe_user',
      { forceRefresh: false },
      {
        retryDelayMs: 0,
        fetchScPath: async (path) => {
          await new Promise((r) => setTimeout(r, 25));
          if (path.includes('/v1/instagram/profile')) {
            profileHits += 1;
            return new Response(
              JSON.stringify({
                data: { user: { username: 'dedupe_user', edge_followed_by: { count: 1000 } } },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      }
    );

  const [a, b] = await Promise.all([runFetch(), runFetch()]);
  assert.equal(profileHits, 1, 'Concurrent identical sync clicks must share 1 in-flight request');
  assert.equal(a.username, 'dedupe_user');
  assert.equal(b.username, 'dedupe_user');
  assert.equal(__getActiveChannelPulseLockCountForTests(), 0, 'In-flight lock must clear in finally');
});

test('Sprint CP-SYNC: 6h local cache returns 0 ScrapeCreators calls, forceRefresh bypasses cache, and posts+reels merge preserves full caption + play_count 88500', async () => {
  __clearChannelPulseCacheForTests();
  let scCalls = 0;
  let now = 1_760_000_000_000;

  const mockFetch = async (path: string) => {
    scCalls += 1;
    assert.ok(path.includes('trim=true'), `Every SC path must include trim=true: ${path}`);
    assert.ok(!path.includes('download_media'), `Must never send download_media: ${path}`);

    if (path.includes('/v1/instagram/profile')) {
      return new Response(
        JSON.stringify({
          data: { user: { username: 'cp_sync_demo', edge_followed_by: { count: 25_000 } } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (path.includes('/v2/instagram/user/posts')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              shortcode: 'MergeCode88',
              pk: '9988776655',
              is_video: true,
              video_view_count: 12_000,
              caption: 'Full storytelling caption from posts endpoint #growth',
              like_count: 900,
              comment_count: 45,
              taken_at: 1_760_000_000,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        items: [
          {
            media: {
              code: 'MergeCode88',
              pk: '9988776655',
              play_count: 88_500,
              caption: '',
              like_count: 850,
              comment_count: 40,
              taken_at: 1_760_000_000,
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  // Use isolated in-memory cache map so test never writes to live Postgres
  const memCache = new Map<string, { data: ChannelPulseProfileResult; cachedAt: number }>();
  const readCache = async (b: string, h: string) => {
    const entry = memCache.get(`${b}:${h}`);
    if (entry && now - entry.cachedAt < CHANNEL_PULSE_LOCAL_CACHE_TTL_MS) {
      return { ...entry.data, cacheHit: true };
    }
    return null;
  };
  const writeCache = async (b: string, h: string, data: ChannelPulseProfileResult) => {
    memCache.set(`${b}:${h}`, { data, cachedAt: now });
  };

  // 1. Cold fetch hits ScrapeCreators (3 parallel calls) and populates 6h cache
  const first = await fetchChannelPulseFast(
    'cp_sync_demo',
    { forceRefresh: false },
    {
      cacheBucketUid: 'user_cp_test',
      nowMs: () => now,
      retryDelayMs: 0,
      readCache,
      writeCache,
      fetchScPath: mockFetch,
    }
  );
  assert.equal(scCalls, 3);
  assert.equal(first.cacheHit, false);
  assert.equal(first.recentPosts.length, 1);
  assert.equal(first.recentPosts[0].viewCount, 88_500);
  assert.ok(first.recentPosts[0].caption.includes('Full storytelling caption from posts endpoint'));

  // 2. Non-forced sync within 6h uses local cache -> 0 ScrapeCreators calls
  now += 2 * 60 * 60 * 1000;
  const cached = await fetchChannelPulseFast(
    'cp_sync_demo',
    { forceRefresh: false },
    {
      cacheBucketUid: 'user_cp_test',
      nowMs: () => now,
      retryDelayMs: 0,
      readCache,
      writeCache,
      fetchScPath: mockFetch,
    }
  );
  assert.equal(scCalls, 3, 'Fresh 6h cache hit must make 0 ScrapeCreators calls');
  assert.equal(cached.cacheHit, true);
  assert.equal(cached.recentPosts[0].viewCount, 88_500);

  // 3. Explicit Force Refresh bypasses local cache AND omits cache_max_age
  let sawCacheMaxAgeOnForce = false;
  await fetchChannelPulseFast(
    'cp_sync_demo',
    { forceRefresh: true },
    {
      cacheBucketUid: 'user_cp_test',
      nowMs: () => now,
      retryDelayMs: 0,
      readCache,
      writeCache,
      fetchScPath: async (path) => {
        if (path.includes('cache_max_age=')) sawCacheMaxAgeOnForce = true;
        return mockFetch(path);
      },
    }
  );
  assert.equal(scCalls, 6);
  assert.equal(sawCacheMaxAgeOnForce, false, 'forceRefresh must omit cache_max_age');
  __clearChannelPulseCacheForTests();
});

test('Sprint CP-SYNC: partial upstream timeout (user/posts aborts) completes cleanly and NEVER retries timeouts', async () => {
  const seenPaths: string[] = [];
  const result = await fetchChannelPulseFast(
    'timeout_partial_user',
    { forceRefresh: false },
    {
      retryDelayMs: 0,
      disableInFlightLock: true,
      fetchScPath: async (path) => {
        seenPaths.push(path);
        if (path.includes('/v2/instagram/user/posts')) {
          const err = new Error('The operation was aborted due to timeout');
          err.name = 'AbortError';
          throw err;
        }
        if (path.includes('/v1/instagram/profile')) {
          return new Response(
            JSON.stringify({
              data: { user: { username: 'timeout_partial_user', edge_followed_by: { count: 14_000 } } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            items: [
              {
                media: {
                  code: 'LiveReel885',
                  play_count: 88_500,
                  like_count: 2_100,
                  comment_count: 80,
                  taken_at: 1_760_000_000,
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      },
    }
  );

  assert.equal(result.username, 'timeout_partial_user');
  assert.equal(result.recentPosts[0].viewCount, 88_500);
  assert.deepEqual(result.sourcesSucceeded.sort(), ['profile', 'reels']);
  assert.equal(
    seenPaths.filter((p) => p.includes('/v2/instagram/user/posts')).length,
    1,
    'Timeouts/aborts must NEVER retry (prevents 60s stalls & wasted credits)'
  );
  assert.equal(result.partialWarnings.length, 1);
});

test('Sprint CP-SYNC: 60s TTL allows a stale in-flight lock to be replaced cleanly', async () => {
  let now = 1_760_000_000_000;
  let releaseFirst!: () => void;
  let firstCallStarted!: () => void;
  const firstStartedPromise = new Promise<void>((r) => {
    firstCallStarted = r;
  });
  let profileCalls = 0;

  const makeResp = () =>
    new Response(
      JSON.stringify({ data: { user: { username: 'ttl_lock_user', edge_followed_by: { count: 500 } } } }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  const p1 = fetchChannelPulseFast(
    'ttl_lock_user',
    { forceRefresh: true },
    {
      nowMs: () => now,
      retryDelayMs: 0,
      fetchScPath: async (path) => {
        if (path.includes('/v1/instagram/profile')) {
          profileCalls += 1;
          firstCallStarted();
          await new Promise<void>((r) => {
            releaseFirst = r;
          });
          return makeResp();
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      },
    }
  );
  await firstStartedPromise;

  // Advance clock past 60s TTL -> new sync replaces stale lock rather than hanging on it
  now += CHANNEL_PULSE_LOCK_TTL_MS + 1_000;
  const p2 = fetchChannelPulseFast(
    'ttl_lock_user',
    { forceRefresh: true },
    {
      nowMs: () => now,
      retryDelayMs: 0,
      fetchScPath: async (path) => {
        if (path.includes('/v1/instagram/profile')) {
          profileCalls += 1;
          return makeResp();
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      },
    }
  );

  await p2;
  releaseFirst();
  await p1;
  assert.equal(profileCalls, 2);
  assert.equal(__getActiveChannelPulseLockCountForTests(), 0);
});

function cpJsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createCpMockVaultSupabase(seed?: {
  reels?: Array<Record<string, unknown>>;
  creators?: Array<Record<string, unknown>>;
}) {
  const reels = new Map<string, Record<string, unknown>>();
  const creators = new Map<string, Record<string, unknown>>();
  for (const r of seed?.reels || []) {
    if (typeof r.shortcode === 'string') reels.set(r.shortcode, { ...r });
  }
  for (const c of seed?.creators || []) {
    if (typeof c.handle === 'string') creators.set(c.handle, { ...c });
  }
  const getStore = (table: string) =>
    table === 'global_reels' ? reels : table === 'global_creators' ? creators : null;

  const client = {
    from(table: string) {
      const store = getStore(table);
      const pk = table === 'global_reels' ? 'shortcode' : 'handle';
      return {
        select() {
          const filters: Array<(row: Record<string, unknown>) => boolean> = [];
          const run = () =>
            (store ? Array.from(store.values()) : []).filter((row) =>
              filters.every((fn) => fn(row))
            );
          const api = {
            eq(col: string, val: unknown) {
              filters.push((row) => row[col] === val);
              return api;
            },
            in(col: string, vals: unknown[]) {
              const s = new Set(vals);
              filters.push((row) => s.has(row[col]));
              return api;
            },
            then(
              resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => unknown
            ) {
              return Promise.resolve({ data: run().map((r) => ({ ...r })), error: null }).then(
                resolve
              );
            },
          };
          return api;
        },
        upsert(payload: Array<Record<string, unknown>> | Record<string, unknown>) {
          const rows = Array.isArray(payload) ? payload : [payload];
          const saved: Array<Record<string, unknown>> = [];
          for (const row of rows) {
            const key = String(row[pk] || '');
            if (!key || !store) continue;
            const merged = { ...(store.get(key) || {}), ...row };
            store.set(key, merged);
            saved.push({ ...merged });
          }
          return {
            select() {
              return Promise.resolve({ data: saved, error: null });
            },
            then(resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => unknown) {
              return Promise.resolve({ data: saved, error: null }).then(resolve);
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, reels, creators };
}

test('Sprint CP-SYNC router: ShortVidAPI 402 fails over to Herascrape, merges posts captions with reels play_count, and persists non-destructively to global_reels', async () => {
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  const env = {
    SHORTVID_API_KEY: 'sv_test_cp_01',
    HERASCRAPE_API_KEY: 'hs_test_cp_02',
  };
  let postsCalls = 0;

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
      return cpJsonRes({
        code: 0,
        status: 'ok',
        data: {
          id: '777888',
          username: 'router_cp_creator',
          full_name: 'Router CP Creator',
          follower_count: 180_000,
        },
      });
    }
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
      return cpJsonRes({ error: 'quota exhausted' }, 402);
    }
    if (url === `${HERASCRAPE_IG_BASE_URL}/users/username/router_cp_creator`) {
      return cpJsonRes({
        status: 'success',
        data: { user: { pk: '777888', username: 'router_cp_creator', full_name: 'Router CP Creator' } },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/777888/reels`)) {
      return cpJsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'CpMerge01',
              play_count: 88_500,
              like_count: 3_200,
              comment_count: 140,
              taken_at: 1_760_100_000,
              video_duration: 19,
              product_type: 'clips',
              thumbnail_url: 'https://cdn.example.com/fresh_thumb.jpg',
              user: { pk: '777888', username: 'router_cp_creator' },
            },
          ],
        },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/777888/posts`)) {
      postsCalls += 1;
      return cpJsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'CpMerge01',
              video_view_count: 12_000,
              like_count: 3_150,
              comment_count: 138,
              taken_at: 1_760_100_000,
              caption: { text: 'How we turned 19-second hooks into 88K real plays' },
              user: { pk: '777888', username: 'router_cp_creator' },
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected router test URL: ${url}`);
  };

  const db = createCpMockVaultSupabase({
    reels: [
      {
        shortcode: 'CpMerge01',
        creator_handle: 'router_cp_creator',
        views: 95_000, // higher existing play_count MUST be preserved
        thumb_r2_url: 'https://cdn.youtumax.com/thumbs/CpMerge01.jpg', // existing R2 thumb MUST be preserved
      },
    ],
  });

  const res = await fetchChannelPulseFast(
    '@router_cp_creator',
    { forceRefresh: true },
    {
      env,
      fetchImpl,
      supabase: db.client,
      skipR2Mirror: true,
      awaitVaultPersist: true,
      disableInFlightLock: true,
    }
  );

  assert.equal(postsCalls, 1, 'getUserPosts should enrich missing captions');
  assert.equal(res.recentPosts.length, 1);
  assert.equal(res.recentPosts[0].shortcode, 'CpMerge01');
  assert.equal(res.recentPosts[0].viewCount, 88_500, 'play_count must beat lower video_view_count');
  assert.equal(
    res.recentPosts[0].caption,
    'How we turned 19-second hooks into 88K real plays'
  );

  const stored = db.reels.get('CpMerge01');
  assert.ok(stored, 'global_reels row must exist');
  assert.equal(stored.views, 95_000, 'non-destructive upsert must preserve higher existing views');
  assert.equal(
    stored.thumb_r2_url,
    'https://cdn.youtumax.com/thumbs/CpMerge01.jpg',
    'non-destructive upsert must preserve existing R2 thumbnail'
  );
  assert.equal(
    stored.caption,
    'How we turned 19-second hooks into 88K real plays',
    'non-destructive upsert must persist enriched caption'
  );

  // Confirm direct persistChannelPulseToVault also inserts new reels cleanly
  const extraDb = createCpMockVaultSupabase();
  const saved = await persistChannelPulseToVault({
    result: res,
    numericCreatorPk: '777888',
    supabase: extraDb.client,
    skipR2Mirror: true,
  });
  assert.equal(saved.creatorSaved, true);
  assert.equal(saved.reelsSavedCount, 1);
  assert.equal(extraDb.reels.get('CpMerge01')?.views, 88_500);

  resetProviderCircuitBreakers();
});

test('Sprint CP-SYNC router: skips getUserPosts when all reels already have captions', async () => {
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  let postsCalls = 0;
  const res = await fetchChannelPulseFast(
    'complete_caption_creator',
    { forceRefresh: true },
    {
      env: { SHORTVID_API_KEY: 'sv_full_01', HERASCRAPE_API_KEY: 'hs_full_02' },
      disableInFlightLock: true,
      skipVaultPersist: true,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
          return cpJsonRes({
            code: 0,
            data: { id: '555111', username: 'complete_caption_creator', follower_count: 10_000 },
          });
        }
        if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
          return cpJsonRes({
            code: 0,
            data: {
              items: [
                {
                  code: 'HasCap01',
                  play_count: 42_000,
                  like_count: 1_200,
                  comment_count: 40,
                  caption: { text: 'Already complete caption from reels endpoint' },
                  taken_at: 1_760_000_000,
                },
              ],
            },
          });
        }
        if (url.includes('/posts')) {
          postsCalls += 1;
          return cpJsonRes({ status: 'success', data: { items: [] } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    }
  );

  assert.equal(postsCalls, 0, 'Must NOT call getUserPosts when captions are already present');
  assert.equal(res.recentPosts[0].viewCount, 42_000);
  resetProviderCircuitBreakers();
});

test('Sprint CP-SYNC router: partial getUserPosts timeout succeeds; 404 reports NOT_FOUND; all-402 throws ALL_IG_PROVIDERS_EXHAUSTED', async () => {
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  const env = { SHORTVID_API_KEY: 'sv_err_01', HERASCRAPE_API_KEY: 'hs_err_02' };

  // 1) Partial timeout on getUserPosts while profile + reels succeed -> completes cleanly
  const partialRes = await fetchChannelPulseFast(
    'partial_posts_timeout',
    { forceRefresh: true },
    {
      env,
      disableInFlightLock: true,
      skipVaultPersist: true,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
          return cpJsonRes({
            code: 0,
            data: { id: '333444', username: 'partial_posts_timeout', follower_count: 5_000 },
          });
        }
        if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
          return cpJsonRes({
            code: 0,
            data: { items: [{ code: 'ReelsOk1', play_count: 31_400, taken_at: 1_760_000_000 }] },
          });
        }
        if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/333444/posts`)) {
          const err = new Error('The operation was aborted due to timeout');
          err.name = 'AbortError';
          throw err;
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    }
  );
  assert.equal(partialRes.recentPosts[0].viewCount, 31_400);
  assert.deepEqual(partialRes.sourcesSucceeded.sort(), ['profile', 'reels']);
  assert.equal(partialRes.partialWarnings.length, 1);

  // 2) 404 private/missing account reports PROFILE_PRIVATE_OR_NOT_FOUND (not timeout)
  resetProviderCircuitBreakers();
  await assert.rejects(
    () =>
      fetchChannelPulseFast(
        'missing_router_user',
        { forceRefresh: true },
        {
          env,
          disableInFlightLock: true,
          skipVaultPersist: true,
          fetchImpl: async () => cpJsonRes({ error: 'not found' }, 404),
        }
      ),
    (err: unknown) =>
      err instanceof ChannelPulseSyncError &&
      err.code === 'PROFILE_PRIVATE_OR_NOT_FOUND' &&
      err.statusCode === 404
  );

  // 3) 402 across all configured providers throws ALL_IG_PROVIDERS_EXHAUSTED (503)
  resetProviderCircuitBreakers();
  await assert.rejects(
    () =>
      fetchChannelPulseFast(
        'exhausted_router_user',
        { forceRefresh: true },
        {
          env,
          disableInFlightLock: true,
          skipVaultPersist: true,
          fetchImpl: async () => cpJsonRes({ error: 'out of credits' }, 402),
        }
      ),
    (err: unknown) =>
      err instanceof ChannelPulseSyncError &&
      err.code === 'ALL_IG_PROVIDERS_EXHAUSTED' &&
      err.statusCode === 503
  );

  assert.match(
    formatChannelPulseErrorMessage('ALL_IG_PROVIDERS_EXHAUSTED', null, { refunded: true }),
    /quota is temporarily exhausted.*No credits were charged/i
  );

  resetProviderCircuitBreakers();
});

test('Sprint CP-SYNC: buildPulseReelGlobalItem clamps/suppresses anomalous >100% engagement', () => {
  const anomalous = buildPulseReelGlobalItem(
    {
      shortcode: 'AnomReel1',
      url: 'https://www.instagram.com/reel/AnomReel1/',
      isVideo: true,
      title: 'Anomalous Likes',
      caption: 'likes > views',
      viewCount: 1_000,
      likeCount: 1_890,
      commentCount: 50,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      isPastWeek: true,
      durationLabel: '0:20',
      takenAt: 1_760_000_000,
      publishedLabel: '1d ago',
      thumbnailUrl: '',
      videoUrl: '',
    },
    'anom_creator',
    1.2
  );
  assert.equal(anomalous.engagement_rate, 0, 'likes + comments > views must never exceed 100%');

  const valid = buildPulseReelGlobalItem(
    {
      shortcode: 'ValidReel1',
      url: 'https://www.instagram.com/reel/ValidReel1/',
      isVideo: true,
      title: 'Healthy Engagement',
      caption: 'valid',
      viewCount: 100_000,
      likeCount: 4_200,
      commentCount: 300,
      viewDelta: 0,
      likeDelta: 0,
      commentDelta: 0,
      isPastWeek: true,
      durationLabel: '0:25',
      takenAt: 1_760_000_000,
      publishedLabel: '1d ago',
      thumbnailUrl: '',
      videoUrl: '',
    },
    'valid_creator',
    2.1
  );
  assert.equal(valid.engagement_rate, 4.5);
});
