import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GlobalReelItem } from '../../types/reelsFeed';
import {
  appendRadarSessionQueueItems,
  buildRadarQueueKey,
  clearRadarSessionQueueForTests,
  flushPendingRadarMarkSeen,
  getPendingRadarMarkSeenCount,
  getRadarQueueExcludeIds,
  getRadarSessionQueueSnapshotForTests,
  getRadarUnseenRemainingCount,
  markRadarShortcodeViewed,
  RADAR_SESSION_QUEUE_BG_COOLDOWN_MS,
  RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS,
  resetRadarSessionQueueKey,
  resumeRadarSessionQueue,
  setActiveRadarQueueContext,
  setRadarSessionQueueItems,
  shouldTriggerMidQueuePrefetch,
  warmRadarQueueInBackground,
} from './radarSessionQueue';
import {
  clearRadarFeedRankerCachesForTests,
  serveVideoRadarV2Feed,
} from './radarFeedRanker';
import { clearRadarSeenMemoryForTests } from './radarSeenService';
import type { RadarScoutReelRow } from './radarScoutWorker';
import { createReelsFeedRouter } from '../../routes/reelsFeedRoutes';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
} from '../../lib/supabaseAdmin';

function makeReel(index: number, overrides?: Partial<GlobalReelItem>): GlobalReelItem {
  const code = `REEL_${String(index).padStart(3, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: `creator_${index}`,
    title: `Filmmaking breakdown #${index}`,
    caption: `Cinematic camera rig breakdown #${index} #filmmaking`,
    views: 50_000 + index * 1000,
    likes: 3_000,
    comments: 120,
    engagement_rate: 6.2,
    outlier_score: 2.4,
    posted_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    last_stats_refresh_at: null,
    video_r2_url: null,
    video_cached: false,
    thumb_r2_url: `https://cdn.example.com/thumbs/${code}.jpg`,
    video_format: 'talking_head',
    format_source: 'ai_vision',
    niche_tags: ['filmmaking'],
    ...overrides,
  } as GlobalReelItem;
}

function makeScoutRow(index: number, overrides?: Partial<RadarScoutReelRow>): RadarScoutReelRow {
  const code = `DB_REEL_${String(index).padStart(3, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: `filmmaker_${index}`,
    title: `Cinematic lens guide ${index}`,
    caption: `Cinematic lighting and camera setup ${index} #filmmaking`,
    views: 45_000 + index * 500,
    likes: 2_500,
    comments: 95,
    engagement_rate: 5.8,
    outlier_score: 2.1,
    posted_at: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    last_stats_refresh_at: null,
    video_r2_url: null,
    video_cached: false,
    thumb_r2_url: `https://cdn.example.com/r2/${code}.jpg`,
    video_format: 'talking_head',
    format_source: 'ai_vision',
    niche_clusters: ['cinematic_filmmaking'],
    niche_tags: ['cinematic_filmmaking'],
    verified_niche: 'cinematic_filmmaking',
    niche_confidence: 0.94,
    is_shock_or_graphic: false,
    is_low_craft: false,
    language: 'en',
    media_unavailable: false,
    scout_channel: index % 2 === 0 ? 'open_discovery' : 'creator_match',
    ...overrides,
  } as RadarScoutReelRow;
}

function createMockRadarSupabase(
  globalReels: RadarScoutReelRow[],
  initialSeen: Array<{ user_id: string; video_id: string }> = []
) {
  const seenWrites: Array<{ user_id: string; video_id: string }> = [];
  const seenStore = [...initialSeen];

  const makeQueryChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      neq: (col: string, val: unknown) => {
        filters.push((r) => r[col] !== val);
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push((r) => Number(r[col] ?? 0) >= Number(val));
        return chain;
      },
      overlaps: () => chain,
      or: () => chain,
      order: () => chain,
      limit: async (n: number) => {
        if (table === 'global_reels') {
          const matched = globalReels
            .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
            .slice(0, n);
          return { data: matched, error: null };
        }
        if (table === 'user_seen_videos') {
          const matched = seenStore
            .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
            .slice(0, n);
          return { data: matched, error: null };
        }
        return { data: [], error: null };
      },
      maybeSingle: async () => ({ data: null, error: null }),
      upsert: async (rows: Array<{ user_id: string; video_id: string }>) => {
        if (table === 'user_seen_videos') {
          for (const row of rows) {
            seenWrites.push(row);
            seenStore.push(row);
          }
        }
        return { data: rows, error: null };
      },
      update: () => chain,
      in: async () => ({ data: [], error: null }),
    };
    return chain;
  };

  const client = {
    from: (table: string) => makeQueryChain(table),
  } as unknown as SupabaseClient;

  return { client, seenWrites, seenStore };
}

test('Session Queue Smart Resume: view 6 of 20 -> leave -> return serves remaining 14 unseen immediately with 0 duplicates', () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({
    userId: 'user-1',
    profileId: 'prof-1',
    scope: 'my_niche',
    minViews: 0,
    videoFormat: 'all',
    sortOrder: 'fresh_mix',
    searchQuery: '',
  });

  const initial20 = Array.from({ length: 20 }, (_, idx) => makeReel(idx + 1));
  setRadarSessionQueueItems(key, initial20, { hasMore: true, nextPage: 3 });
  assert.equal(getRadarUnseenRemainingCount(key), 20);

  // User views first 6 cards (viewport dwell >=55% for 1200ms or explicit interaction)
  for (let i = 1; i <= 6; i += 1) {
    markRadarShortcodeViewed(key, `REEL_${String(i).padStart(3, '0')}`);
  }
  assert.equal(getRadarUnseenRemainingCount(key), 14);
  assert.equal(getPendingRadarMarkSeenCount(key), 6);

  // User switches to Studio and comes back -> Smart Resume evicts the 6 viewed and serves remaining 14 in 0ms
  const resumed = resumeRadarSessionQueue(key);
  assert.ok(resumed);
  assert.equal(resumed.evictedCount, 6);
  assert.equal(resumed.remainingItems.length, 14);
  assert.equal(resumed.remainingItems[0].shortcode, 'REEL_007');
  assert.equal(resumed.remainingItems[13].shortcode, 'REEL_020');
  assert.equal(
    resumed.remainingItems.some((r) => ['REEL_001', 'REEL_002', 'REEL_003', 'REEL_004', 'REEL_005', 'REEL_006'].includes(r.shortcode)),
    false
  );
});

test('Mid-queue 50% prefetch triggers cleanly at <= 10 unseen remaining with excludeIds covering both seen and queued unseen', () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({
    userId: 'user-2',
    profileId: 'prof-1',
    scope: 'my_niche',
    minViews: 0,
    videoFormat: 'all',
    sortOrder: 'fresh_mix',
    searchQuery: '',
  });

  const initial20 = Array.from({ length: 20 }, (_, idx) => makeReel(idx + 1));
  setRadarSessionQueueItems(key, initial20, { hasMore: true, nextPage: 3 });

  // After 9 viewed (11 unseen remaining) -> not yet triggered
  for (let i = 1; i <= 9; i += 1) {
    markRadarShortcodeViewed(key, `REEL_${String(i).padStart(3, '0')}`);
  }
  assert.equal(getRadarUnseenRemainingCount(key), 11);
  assert.equal(shouldTriggerMidQueuePrefetch(key, false), false);

  // 10th viewed (10 unseen remaining) -> triggers mid-queue prefetch when not already in flight
  markRadarShortcodeViewed(key, 'REEL_010');
  assert.equal(getRadarUnseenRemainingCount(key), 10);
  assert.equal(shouldTriggerMidQueuePrefetch(key, false), true);
  assert.equal(shouldTriggerMidQueuePrefetch(key, true), false);

  // Exclude IDs include ALL 10 viewed + ALL 10 queued unseen -> 0 duplicates possible
  const excludeIds = getRadarQueueExcludeIds(key);
  assert.equal(excludeIds.length, 20);
  assert.equal(new Set(excludeIds).size, 20);
  assert.ok(excludeIds.includes('REEL_001'));
  assert.ok(excludeIds.includes('REEL_020'));

  // Appending overlapping incoming batch deduplicates cleanly
  const { addedCount } = appendRadarSessionQueueItems(
    key,
    [makeReel(10), makeReel(15), makeReel(21), makeReel(22)],
    { hasMore: true, nextPage: 4 }
  );
  assert.equal(addedCount, 2);
  assert.equal(getRadarUnseenRemainingCount(key), 12);
});

test('Explicit fresh reset flushes pendingMarkSeen with keepalive and clears queueKey', async () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({
    userId: 'user-3',
    profileId: 'prof-reset',
    scope: 'my_niche',
    minViews: 0,
    videoFormat: 'all',
    sortOrder: 'fresh_mix',
    searchQuery: '',
  });

  setRadarSessionQueueItems(key, [makeReel(1), makeReel(2), makeReel(3)], {
    hasMore: true,
    nextPage: 2,
  });
  markRadarShortcodeViewed(key, 'REEL_001');
  markRadarShortcodeViewed(key, 'REEL_002');

  const capturedCalls: Array<{ url: string; body: Record<string, unknown>; keepalive?: boolean }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedCalls.push({
      url: String(input),
      body: JSON.parse(String(init?.body || '{}')),
      keepalive: init?.keepalive,
    });
    return new Response(JSON.stringify({ ok: true, markedCount: 2 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const res = await resetRadarSessionQueueKey(key, {
    profileId: 'prof-reset',
    fetchImpl: mockFetch,
  });
  assert.equal(res.flushedCount, 2);
  assert.equal(capturedCalls.length, 1);
  assert.equal(capturedCalls[0].url, '/api/reels/mark-seen');
  assert.equal(capturedCalls[0].keepalive, true);
  assert.deepEqual(capturedCalls[0].body.shortcodes, ['REEL_001', 'REEL_002']);
  assert.equal(getRadarSessionQueueSnapshotForTests(key), null);
});

test('Background warmer enforces visibility, session, <16 threshold, single-flight lock, 3-minute cooldown, and max 4 thumb pre-warms', async () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({
    userId: 'user-4',
    profileId: 'prof-bg',
    scope: 'my_niche',
    minViews: 0,
    videoFormat: 'all',
    sortOrder: 'fresh_mix',
    searchQuery: '',
  });
  setActiveRadarQueueContext({
    queueKey: key,
    userId: 'user-4',
    profileId: 'prof-bg',
    payload: { scope: 'my_niche', format: 'all', batchSize: 10 },
  });

  // 1) Guardrail: tab hidden -> skipped
  const hiddenRes = await warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'hidden',
    nowMs: 1_000_000,
  });
  assert.equal(hiddenRes.status, 'skipped');
  assert.equal(hiddenRes.reason, 'tab_hidden');

  // 2) Guardrail: no active session -> skipped
  const noSessionRes = await warmRadarQueueInBackground({
    hasActiveSession: false,
    visibilityState: 'visible',
    nowMs: 1_000_000,
  });
  assert.equal(noSessionRes.status, 'skipped');
  assert.equal(noSessionRes.reason, 'no_session');

  // 3) Guardrail: queue already has >= 16 unseen -> skipped
  setRadarSessionQueueItems(
    key,
    Array.from({ length: 16 }, (_, i) => makeReel(i + 1)),
    { hasMore: true, nextPage: 3, nowMs: 1_000_000 }
  );
  const sufficientRes = await warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'visible',
    nowMs: 1_000_000,
  });
  assert.equal(sufficientRes.status, 'skipped');
  assert.equal(sufficientRes.reason, 'queue_sufficient');

  // View 8 cards -> now only 8 unseen (< 16) -> warmer should run!
  for (let i = 1; i <= 8; i += 1) {
    markRadarShortcodeViewed(key, `REEL_${String(i).padStart(3, '0')}`, 1_000_000);
  }

  let resolveSlowFetch!: (r: Response) => void;
  const fetchBodies: Array<Record<string, unknown>> = [];
  const slowFetch = ((_url: RequestInfo | URL, init?: RequestInit) => {
    fetchBodies.push(JSON.parse(String(init?.body || '{}')));
    return new Promise<Response>((resolve) => {
      resolveSlowFetch = resolve;
    });
  }) as typeof fetch;

  const prewarmedImageSrcs: string[] = [];
  const createImageImpl = () => ({
    set src(val: string) {
      prewarmedImageSrcs.push(val);
    },
    get src() {
      return '';
    },
  });

  // 4) Single-flight lock test: start call A, immediately fire call B while A is in-flight
  const callA = warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'visible',
    nowMs: 1_000_000,
    fetchImpl: slowFetch,
    createImageImpl,
  });
  const callB = await warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'visible',
    nowMs: 1_000_001,
    fetchImpl: slowFetch,
    createImageImpl,
  });
  assert.equal(callB.status, 'skipped');
  assert.equal(callB.reason, 'in_flight');

  const incomingBatch = Array.from({ length: 10 }, (_, i) => makeReel(100 + i));
  resolveSlowFetch(
    new Response(
      JSON.stringify({ reels: incomingBatch, hasMore: true, nextPage: 4 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  );
  const resA = await callA;
  assert.equal(resA.status, 'warmed');
  assert.equal(resA.addedCount, 10);
  assert.equal(fetchBodies.length, 1);
  assert.equal(fetchBodies[0].deferSeenTracking, true);
  assert.equal(fetchBodies[0].backgroundPrefetch, true);
  assert.equal(resA.prewarmedThumbs.length, RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS);
  assert.equal(prewarmedImageSrcs.length, 4);

  // 5) 3-minute cooldown test: even if unseen drops below 16, call inside 3 min is skipped
  for (let i = 9; i <= 16; i += 1) {
    markRadarShortcodeViewed(key, `REEL_${String(i).padStart(3, '0')}`, 1_060_000);
  }
  const cooldownRes = await warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'visible',
    nowMs: 1_000_000 + RADAR_SESSION_QUEUE_BG_COOLDOWN_MS - 10_000,
    fetchImpl: slowFetch,
  });
  assert.equal(cooldownRes.status, 'skipped');
  assert.equal(cooldownRes.reason, 'cooldown');

  // After 3 minutes have elapsed, background warmer runs again cleanly
  const fastFetch = (async () =>
    new Response(
      JSON.stringify({ reels: [makeReel(201), makeReel(202)], hasMore: true, nextPage: 5 }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;
  const afterCooldownRes = await warmRadarQueueInBackground({
    hasActiveSession: true,
    visibilityState: 'visible',
    nowMs: 1_000_000 + RADAR_SESSION_QUEUE_BG_COOLDOWN_MS + 1_000,
    fetchImpl: fastFetch,
    createImageImpl,
  });
  assert.equal(afterCooldownRes.status, 'warmed');
  assert.equal(afterCooldownRes.addedCount, 2);
});

test('serveVideoRadarV2Feed respects deferSeenTracking=true (skips user_seen_videos write) and backgroundPrefetch=true (skips cold scrape)', async () => {
  clearRadarFeedRankerCachesForTests();
  clearRadarSeenMemoryForTests();

  const rows = Array.from({ length: 12 }, (_, idx) => makeScoutRow(idx + 1));
  const { client, seenWrites } = createMockRadarSupabase(rows, [
    { user_id: 'user-defer', video_id: 'DB_REEL_001' },
  ]);

  let coldScoutCalls = 0;
  const result = await serveVideoRadarV2Feed(
    {
      userId: 'user-defer',
      profileId: 'prof-1',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking',
      formatFilter: 'all',
      batchSize: 10,
      excludeIds: ['DB_REEL_002'],
      deferSeenTracking: true,
      backgroundPrefetch: true,
    },
    {
      supabase: client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      awaitSeenWrite: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        return {
          savedReels: [],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 0,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          filteredLowCraftCount: 0,
          queriesUsed: [],
          parallelCalls: 0,
          apiCallsMade: 0,
          keysExhausted: false,
          rateLimited: false,
          durationMs: 0,
        };
      },
      triggerBackgroundScoutImpl: () => ({ triggered: false, reason: 'test', promise: null }),
    }
  );

  // Returned unseen reels strictly exclude DB seen (DB_REEL_001) and client excludeIds (DB_REEL_002)
  assert.equal(result.reels.length, 10);
  assert.equal(
    result.reels.some((r) => r.shortcode === 'DB_REEL_001' || r.shortcode === 'DB_REEL_002'),
    false
  );
  // CRITICAL: deferSeenTracking=true MUST skip user_seen_videos inserts during fetch!
  assert.equal(seenWrites.length, 0);
  // CRITICAL: backgroundPrefetch=true MUST skip synchronous cold-wave scraping!
  assert.equal(coldScoutCalls, 0);
});

test('POST /api/reels/mark-seen persists ONLY explicitly viewed shortcodes for authenticated user and caps at 50', async () => {
  clearRadarSeenMemoryForTests();
  clearSupabaseTokenCacheForTests();
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const fakePayload = Buffer.from(
    JSON.stringify({ sub: 'verified-user-99', exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  const fakeJwt = `${fakeHeader}.${fakePayload}.sig`;

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === fakeJwt) {
      return {
        uid: 'verified-user-99',
        id: 'verified-user-99',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const { client, seenWrites } = createMockRadarSupabase([]);
  const app = express();
  app.use(express.json());
  app.use(
    createReelsFeedRouter({
      getSupabaseClient: () => client,
    })
  );

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/reels/mark-seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shortcodes: ['SC_001'] }),
    });
    assert.equal(unauthRes.status, 401);

    // Empty payload with verified JWT -> 400
    const badRes = await fetch(`${baseUrl}/api/reels/mark-seen`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({ shortcodes: [] }),
    });
    assert.equal(badRes.status, 400);

    // 65 shortcodes with duplicates -> deduped & capped at 50, saved for verified-user-99
    const oversized = [
      'SC_001',
      'SC_001',
      ...Array.from({ length: 63 }, (_, i) => `SC_${String(i + 2).padStart(3, '0')}`),
    ];
    const okRes = await fetch(`${baseUrl}/api/reels/mark-seen`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({ shortcodes: oversized, profileId: 'prof-1' }),
    });
    assert.equal(okRes.status, 200);
    const payload = (await okRes.json()) as { ok: boolean; markedCount: number };
    assert.equal(payload.ok, true);
    assert.equal(payload.markedCount, 50);
    assert.equal(seenWrites.length, 50);
    assert.ok(seenWrites.every((w) => w.user_id === 'verified-user-99'));
  } finally {
    setSupabaseTokenVerifierForTests(null);
    clearSupabaseTokenCacheForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('flushPendingRadarMarkSeen restores pending shortcodes on transient network error', async () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({ userId: 'u-err', profileId: 'p1' });
  setRadarSessionQueueItems(key, [makeReel(1), makeReel(2)]);
  markRadarShortcodeViewed(key, 'REEL_001');

  const failingFetch = (async () => new Response('fail', { status: 503 })) as typeof fetch;
  const failResult = await flushPendingRadarMarkSeen(key, { fetchImpl: failingFetch });
  assert.equal(failResult.ok, false);
  assert.equal(failResult.flushedCount, 0);
  // Still queued for retry on next 4s tick or tab-leave!
  assert.equal(getPendingRadarMarkSeenCount(key), 1);
});

test('resumeRadarSessionQueue evicts cross-filter/cross-session extraViewedIds case-insensitively', () => {
  clearRadarSessionQueueForTests();
  const key = buildRadarQueueKey({
    userId: 'user-cross-seen',
    profileId: 'prof-1',
    scope: 'my_niche',
    minViews: 100_000,
    videoFormat: 'talking_head',
    sortOrder: 'fresh_mix',
    searchQuery: '',
  });

  const items = [
    makeReel(1, { shortcode: 'AbCdEf_001' }),
    makeReel(2, { shortcode: 'XyZwVu_002' }),
    makeReel(3, { shortcode: 'MnOpQr_003' }),
  ];
  setRadarSessionQueueItems(key, items, { hasMore: true, nextPage: 2 });

  // Lowercase IDs from client seen history (readClientSeenVideoIds) evict mixed-case cached shortcodes
  const firstResume = resumeRadarSessionQueue(key, Date.now(), ['abcdef_001', 'xyzwvu_002']);
  assert.ok(firstResume);
  assert.equal(firstResume.evictedCount, 2);
  assert.deepEqual(
    firstResume.remainingItems.map((r) => r.shortcode),
    ['MnOpQr_003']
  );

  // When the final remaining card is also seen elsewhere, remainingItems becomes [] and evictedCount is 1
  const secondResume = resumeRadarSessionQueue(key, Date.now(), ['mnopqr_003']);
  assert.ok(secondResume);
  assert.equal(secondResume.evictedCount, 1);
  assert.equal(secondResume.remainingItems.length, 0);
});

