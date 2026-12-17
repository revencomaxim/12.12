import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  COLD_WAVE_MANUAL_TIMEOUT_MS,
  enqueueThumbnailsForBackgroundR2Mirror,
  sanitizeReelForClient,
  serveVideoRadarV2Feed,
  THUMB_R2_MIRROR_CONCURRENCY,
  V2_CAUGHT_UP_MESSAGE,
  V2_EXCLUDE_HANDLES_RELAX_STEPS,
  type RadarScoutReelRow,
} from './index.ts';
import {
  canObserverTriggerLoadMore,
  createInitialAutoScrollGuardState,
  MAX_SCOUTING_RECHECKS,
  mergeIncomingBatchWithRelaxFallback,
  OBSERVER_LOAD_MORE_COOLDOWN_MS,
  resolveAfterLoadMoreOutcome,
  SCOUTING_RECHECK_DELAYS_MS,
} from '../../utils/videoRadarScrollGuard.ts';
import { VideoRadarPrefetchController } from '../../utils/videoRadarPrefetchController.ts';
import {
  clearThumbRouteCachesForTests,
  createReelsFeedRouter,
  THUMB_CACHE_CONTROL_REDIRECT,
  THUMB_CACHE_CONTROL_STREAM,
  THUMB_UPSTREAM_TIMEOUT_MS,
} from '../../routes/reelsFeedRoutes.ts';

function resetAll(): void {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearThumbRouteCachesForTests();
}

function makeFitnessRow(overrides: Partial<RadarScoutReelRow> = {}): RadarScoutReelRow {
  const code = overrides.shortcode || `FIT_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: overrides.creator_handle || 'fit_coach_1',
    title: overrides.title || '3 mobility drills to fix tight hips before squats',
    caption:
      overrides.caption ||
      'Save these 3 mobility drills before leg day to improve squat depth and strength training recovery.',
    thumb_r2_url: overrides.thumb_r2_url ?? null,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: overrides.views ?? 48_000,
    likes: overrides.likes ?? 2_400,
    comments: overrides.comments ?? 95,
    outlier_score: overrides.outlier_score ?? 2.4,
    outlier_basis: 'niche',
    source_type: 'niche_trend',
    engagement_rate: 5.2,
    posted_at: overrides.posted_at ?? new Date(Date.now() - 4 * 86_400_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['fitness'],
    niche_clusters: ['fitness'],
    trend_keywords: ['mobility drills'],
    search_tags: ['fitness', 'ch:open_discovery', 'lang:en'],
    video_format: 'talking_head',
    video_format_secondary: null,
    format_source: 'ai_vision',
    format_confidence: 0.92,
    language: 'en',
    scout_channel: 'open_discovery',
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function createMutableMockSupabase(initialReels: RadarScoutReelRow[]) {
  let rows = [...initialReels];
  let globalReelsSelectCount = 0;
  const thumbUpdates: Array<{ shortcode: string; thumb_r2_url: string }> = [];

  const createQueryBuilder = (table: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    q.select = () => {
      if (table === 'global_reels') globalReelsSelectCount += 1;
      return q;
    };
    q.overlaps = chain;
    q.eq = (col: string, val: unknown) => {
      q._eqCol = col;
      q._eqVal = val;
      return q;
    };
    q.neq = chain;
    q.gte = chain;
    q.gt = chain;
    q.lt = chain;
    q.in = chain;
    q.or = chain;
    q.ilike = chain;
    q.not = chain;
    q.order = chain;
    q.limit = chain;
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    q.upsert = () => Promise.resolve({ data: null, error: null });
    q.update = (payload: Record<string, unknown>) => ({
      eq: (col: string, val: unknown) => {
        if (table === 'global_reels' && col === 'shortcode' && typeof payload.thumb_r2_url === 'string') {
          thumbUpdates.push({ shortcode: String(val), thumb_r2_url: payload.thumb_r2_url });
          rows = rows.map((r) =>
            r.shortcode === String(val) ? { ...r, thumb_r2_url: payload.thumb_r2_url as string } : r
          );
        }
        return Promise.resolve({ data: null, error: null });
      },
    });
    q.then = (resolve: (value: { data: unknown; error: null }) => void) => {
      if (table === 'global_reels') {
        resolve({ data: [...rows], error: null });
        return;
      }
      resolve({ data: [], error: null });
    };
    return q;
  };

  return {
    supabase: {
      from: (table: string) => createQueryBuilder(table),
    } as unknown as SupabaseClient,
    setRows: (next: RadarScoutReelRow[]) => {
      rows = [...next];
    },
    getGlobalReelsSelectCount: () => globalReelsSelectCount,
    thumbUpdates,
  };
}

// ============================================================================
// 1. ZERO GLITCH LOOP: AUTO-SCROLL PAUSE, 800ms COOLDOWN & <= 2 SCOUT RECHECKS
// ============================================================================

test('1a. Zero-new-reel response immediately pauses auto-scroll, caps spaced scouting checks at 2 (3.5s, 7s), and settles to Pull Fresh Videos', () => {
  let state = createInitialAutoScrollGuardState();

  assert.equal(OBSERVER_LOAD_MORE_COOLDOWN_MS, 800);
  assert.deepEqual([...SCOUTING_RECHECK_DELAYS_MS], [3500, 7000]);
  assert.equal(MAX_SCOUTING_RECHECKS, 2);

  // Observer can fire initially
  assert.equal(
    canObserverTriggerLoadMore({
      state,
      isLoadingInitial: false,
      isLoadingMore: false,
      hasMoreForMode: true,
      nowMs: 1_000,
    }),
    true
  );

  // Enforce >= 800ms cooldown between observer triggers
  state = { ...state, lastObserverTriggerAt: 1_000 };
  assert.equal(
    canObserverTriggerLoadMore({
      state,
      isLoadingInitial: false,
      isLoadingMore: false,
      hasMoreForMode: true,
      nowMs: 1_500,
    }),
    false,
    'Observer must not re-fire within 800ms cooldown'
  );
  assert.equal(
    canObserverTriggerLoadMore({
      state,
      isLoadingInitial: false,
      isLoadingMore: false,
      hasMoreForMode: true,
      nowMs: 1_850,
    }),
    true,
    'Observer may fire once 800ms cooldown elapsed'
  );

  // First 0-new-reel response with scoutingInProgress=true -> pauses auto-scroll, schedules check #1 at 3500ms
  const r1 = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 0,
    scoutingInProgress: true,
    hasMore: true,
    manualTrigger: false,
  });
  state = r1.next;
  assert.equal(state.autoScrollPaused, true);
  assert.equal(state.isScoutingMore, true);
  assert.equal(state.showPullFreshButton, false);
  assert.equal(r1.scheduleRecheckAfterMs, 3_500);
  assert.equal(
    canObserverTriggerLoadMore({
      state,
      isLoadingInitial: false,
      isLoadingMore: false,
      hasMoreForMode: true,
      nowMs: 10_000,
    }),
    false,
    'Observer MUST stay paused while scouting/autoScrollPaused is active'
  );

  // Check #1 still yields 0 with scoutingInProgress=true -> schedules check #2 at 7000ms
  const r2 = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 0,
    scoutingInProgress: true,
    hasMore: true,
    manualTrigger: false,
  });
  state = r2.next;
  assert.equal(state.autoScrollPaused, true);
  assert.equal(state.isScoutingMore, true);
  assert.equal(r2.scheduleRecheckAfterMs, 7_000);

  // Check #2 still yields 0 -> stops polling cleanly (null delay) and surfaces clickable "Pull Fresh Videos"
  const r3 = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 0,
    scoutingInProgress: true,
    hasMore: true,
    manualTrigger: false,
  });
  state = r3.next;
  assert.equal(r3.scheduleRecheckAfterMs, null, 'Must never exceed 2 spaced automatic checks');
  assert.equal(state.autoScrollPaused, true);
  assert.equal(state.isScoutingMore, false);
  assert.equal(state.showPullFreshButton, true);

  // Once fresh reels arrive (>0), auto-scroll resumes cleanly
  const r4 = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 8,
    scoutingInProgress: false,
    hasMore: true,
    manualTrigger: true,
  });
  assert.equal(r4.scheduleRecheckAfterMs, null);
  assert.equal(r4.next.autoScrollPaused, false);
  assert.equal(r4.next.isScoutingMore, false);
  assert.equal(r4.next.showPullFreshButton, false);
  assert.equal(r4.next.consecutiveEmptyLoadMore, 0);
});

test('1b. mergeIncomingBatchWithRelaxFallback never drops relaxed-creator unseen shortcodes to 0 client-side', () => {
  const existing = [
    { shortcode: 'A1', creator_handle: 'coach_a' },
    { shortcode: 'B1', creator_handle: 'coach_b' },
  ];
  // Server relaxed excludeHandles to 0 and returned unseen reels from coach_a and coach_b
  const incoming = [
    { shortcode: 'A2', creator_handle: 'coach_a' },
    { shortcode: 'B2', creator_handle: 'coach_b' },
    { shortcode: 'A1', creator_handle: 'coach_a' }, // duplicate shortcode must still be stripped
  ];
  const { merged, addedCount } = mergeIncomingBatchWithRelaxFallback(existing, incoming, 15);
  assert.equal(addedCount, 2);
  assert.deepEqual(
    merged.map((r) => r.shortcode),
    ['A1', 'B1', 'A2', 'B2']
  );
});

test('1c. VideoRadarPrefetchController forwards manualTrigger and scoutingInProgress cleanly', async () => {
  const receivedCalls: Array<{ manualTrigger?: boolean; freshPull?: boolean }> = [];
  const ctrl = new VideoRadarPrefetchController({
    fetchNextBatch: async (req) => {
      receivedCalls.push({ manualTrigger: req.manualTrigger, freshPull: req.freshPull });
      if (req.manualTrigger) {
        return {
          reels: [{ shortcode: 'MANUAL_1' }],
          hasMore: true,
          scoutingInProgress: false,
          nextPage: 3,
        };
      }
      return {
        reels: [],
        hasMore: true,
        scoutingInProgress: true,
        nextPage: 2,
      };
    },
    onBatchReady: () => undefined,
  });

  await ctrl.registerInitialBatch('view-1', [{ shortcode: 'INIT_1' }], {
    hasMore: true,
    autoPrefetchBatch1: false,
  });

  const autoRes = await ctrl.attachOrLoadNext({ freshPull: false, manualTrigger: false });
  assert.equal(autoRes?.addedCount, 0);
  assert.equal(autoRes?.scoutingInProgress, true);

  const manualRes = await ctrl.attachOrLoadNext({ freshPull: false, manualTrigger: true });
  assert.equal(manualRes?.addedCount, 1);
  assert.equal(receivedCalls[1]?.manualTrigger, true);
  assert.equal(receivedCalls[1]?.freshPull, false);
});

// ============================================================================
// 2. MANUAL LOAD MORE: BOUNDED 8s SCOUT + DB RE-QUERY + 30->12->5->0 RELAXATION
// ============================================================================

test('2a. Progressive excludeHandles relaxation steps all the way down 30 -> 12 -> 5 -> 0 when 0 candidates remain at 5 handles', async () => {
  resetAll();
  assert.deepEqual([...V2_EXCLUDE_HANDLES_RELAX_STEPS], [30, 12, 5, 0]);

  // Only 3 unseen reels exist, all from creators in the user's top-5 recent handles (coach_1..coach_3)
  const dbRows: RadarScoutReelRow[] = [
    makeFitnessRow({ shortcode: 'UNSEEN_C1_A', creator_handle: 'coach_1', views: 70_000 }),
    makeFitnessRow({ shortcode: 'UNSEEN_C1_B', creator_handle: 'coach_1', views: 50_000 }), // 2nd from coach_1 -> max 1 per batch!
    makeFitnessRow({ shortcode: 'UNSEEN_C2_A', creator_handle: 'coach_2', views: 60_000 }),
    makeFitnessRow({ shortcode: 'SEEN_C3_A', creator_handle: 'coach_3', views: 90_000 }), // seen -> NEVER returned!
  ];
  const { supabase } = createMutableMockSupabase(dbRows);

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-relax-zero',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 10,
      excludeIds: ['SEEN_C3_A'],
      excludeHandles: ['coach_1', 'coach_2', 'coach_3', 'coach_4', 'coach_5'],
      scope: 'my_niche',
      formatFilter: 'talking_head', // strict format prevents cold wave so we isolate pure DB relaxation
    },
    {
      supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: true, promise: null }),
    }
  );

  // Relaxed down to 0 excluded handles -> returned 2 unique-creator unseen reels (not 0!)
  assert.equal(res.reels.length, 2);
  assert.ok(!res.reels.some((r) => r.shortcode === 'SEEN_C3_A'), 'Seen shortcode must NEVER repeat');
  const uniqueCreators = new Set(res.reels.map((r) => r.creator_handle));
  assert.equal(uniqueCreators.size, 2, 'Still enforces max 1 reel per creator inside returned batch');
});

test('2b. manualTrigger with empty warm DB awaits bounded 12s single-flight fresh scout, re-queries DB ONCE, and coalesces concurrent clicks', async () => {
  resetAll();
  assert.equal(COLD_WAVE_MANUAL_TIMEOUT_MS, 12_000);

  const mock = createMutableMockSupabase([]);
  let scoutCalls = 0;
  let capturedManualArg: boolean | undefined;
  let capturedFreshArg: boolean | undefined;

  const runColdScoutImpl = async (args: { manualTrigger?: boolean; freshPull?: boolean }) => {
    scoutCalls += 1;
    capturedManualArg = args.manualTrigger;
    capturedFreshArg = args.freshPull;
    // Simulate scout persisting a newly verified reel into Supabase before returning
    const freshlyStored = makeFitnessRow({
      shortcode: 'FRESH_MANUAL_1',
      creator_handle: 'new_fit_creator',
      thumb_r2_url: 'https://cdn.example.com/thumbs/FRESH_MANUAL_1.jpg',
    });
    mock.setRows([freshlyStored]);
    await new Promise((r) => setTimeout(r, 25));
    return {
      savedReels: [freshlyStored],
      creatorMatchSavedCount: 0,
      openDiscoverySavedCount: 1,
      adjacentCraftSavedCount: 0,
      filteredOffLanguageCount: 0,
      filteredMemeSpamCount: 0,
      apiCallsMade: 1,
      queriesUsed: ['mobility drills'],
      keysExhausted: false,
      rateLimited: false,
    };
  };

  // Fire 2 concurrent manual clicks -> must coalesce onto ONE single-flight scout (no 409, no double spend)
  const [res1, res2] = await Promise.all([
    serveVideoRadarV2Feed(
      {
        userId: 'user-manual-1',
        profileId: 'default',
        primaryNiche: 'Fitness & Strength',
        formatFilter: 'talking_head',
        manualTrigger: true,
      },
      {
        supabase: mock.supabase,
        skipR2Mirror: true,
        skipFormatBackfill: true,
        runColdScoutImpl: runColdScoutImpl as never,
        triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: false, promise: null }),
      }
    ),
    serveVideoRadarV2Feed(
      {
        userId: 'user-manual-1',
        profileId: 'default',
        primaryNiche: 'Fitness & Strength',
        formatFilter: 'talking_head',
        manualTrigger: true,
      },
      {
        supabase: mock.supabase,
        skipR2Mirror: true,
        skipFormatBackfill: true,
        runColdScoutImpl: runColdScoutImpl as never,
        triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: false, promise: null }),
      }
    ),
  ]);

  assert.equal(scoutCalls, 1, 'Concurrent manual clicks must coalesce into 1 single-flight scout');
  assert.equal(capturedManualArg, true);
  assert.equal(capturedFreshArg, true);
  assert.equal(mock.getGlobalReelsSelectCount(), 2, 'Must query DB initially + re-query ONCE after manual scout');
  assert.equal(res1.reels.length, 1);
  assert.equal(res1.reels[0].shortcode, 'FRESH_MANUAL_1');
  assert.equal(res2.reels[0].shortcode, 'FRESH_MANUAL_1');
});

test('2c. manualTrigger fresh scout producing 0 verified reels returns honest hasMore=false with caught-up message', async () => {
  resetAll();
  const mock = createMutableMockSupabase([]);

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-manual-empty',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      formatFilter: 'talking_head',
      manualTrigger: true,
    },
    {
      supabase: mock.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 2,
        queriesUsed: ['mobility drills'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: true, inFlight: true, onCooldown: false, promise: null }),
    }
  );

  assert.equal(res.reels.length, 0);
  assert.equal(res.hasMore, false);
  assert.equal(res.scoutingInProgress, false);
  assert.equal(res.filterEmptyReason, V2_CAUGHT_UP_MESSAGE);
});

// ============================================================================
// 3. FAST CACHED THUMBNAILS: DIRECT R2, BACKGROUND MIRROR, SINGLE-FLIGHT /thumb
// ============================================================================

test('3a. sanitizeReelForClient preserves direct thumb_r2_url and enqueueThumbnailsForBackgroundR2Mirror mirrors missing thumbs with concurrency <= 4', async () => {
  resetAll();
  assert.equal(THUMB_R2_MIRROR_CONCURRENCY, 4);

  const withR2 = sanitizeReelForClient(
    makeFitnessRow({
      shortcode: 'R2THUMB1',
      thumb_r2_url: 'https://media.youtumax.com/thumbs/R2THUMB1.jpg',
    })
  );
  assert.equal(withR2.thumb_r2_url, 'https://media.youtumax.com/thumbs/R2THUMB1.jpg');
  assert.equal(withR2.thumb_proxy_url, '/api/reels/R2THUMB1/thumb');

  const rowsToMirror: RadarScoutReelRow[] = Array.from({ length: 6 }, (_, i) =>
    makeFitnessRow({
      shortcode: `MIRROR_${i + 1}`,
      thumb_r2_url: i === 0 ? 'https://media.youtumax.com/thumbs/MIRROR_1.jpg' : null,
      thumb_source_url: `https://scontent.cdninstagram.com/v/t51/img_${i + 1}.jpg`,
    })
  );
  const mock = createMutableMockSupabase(rowsToMirror);

  let activeNow = 0;
  let maxObservedConcurrency = 0;

  const enqueued = enqueueThumbnailsForBackgroundR2Mirror(rowsToMirror, {
    supabase: mock.supabase,
    concurrency: 4,
    mirrorImageImpl: async (_src, key) => {
      activeNow += 1;
      maxObservedConcurrency = Math.max(maxObservedConcurrency, activeNow);
      await new Promise((r) => setTimeout(r, 15));
      activeNow -= 1;
      return `https://media.youtumax.com/${key}`;
    },
  });

  // Row 0 already has thumb_r2_url -> skipped; remaining 5 enqueued
  assert.equal(enqueued.length, 5);
  assert.ok(!enqueued.includes('MIRROR_1'));

  // Wait for background fire-and-forget workers to finish
  await new Promise((r) => setTimeout(r, 120));

  assert.ok(maxObservedConcurrency <= 4, `Observed concurrency ${maxObservedConcurrency} exceeded 4`);
  assert.equal(mock.thumbUpdates.length, 5, 'All 5 mirrored thumbnails must persist thumb_r2_url to global_reels');
});

test('3b. GET /api/reels/:shortcode/thumb serves 302 cached R2 redirect, single-flights concurrent upstream fetches (6s timeout), and returns ETag/304 + strong Cache-Control', async () => {
  resetAll();
  assert.equal(THUMB_UPSTREAM_TIMEOUT_MS, 6_000);

  let resolveCalls = 0;
  let upstreamFetchCalls = 0;
  let observedTimeoutMs = 0;

  // Minimal valid JPEG header + >256 bytes payload
  const fakeJpeg = Buffer.alloc(512, 0x42);
  fakeJpeg[0] = 0xff;
  fakeJpeg[1] = 0xd8;
  fakeJpeg[2] = 0xff;

  const app = express();
  app.use(
    createReelsFeedRouter({
      resolveThumbSourceImpl: async (shortcode) => {
        resolveCalls += 1;
        if (shortcode === 'R2CACHED111') {
          return { mode: 'redirect', redirectUrl: 'https://media.youtumax.com/thumbs/R2CACHED111.jpg' };
        }
        return { mode: 'proxy', upstreamThumbUrl: 'https://scontent.cdninstagram.com/v/cover.jpg' };
      },
      fetchThumbUpstreamImpl: async (_url, timeoutMs) => {
        upstreamFetchCalls += 1;
        observedTimeoutMs = timeoutMs;
        await new Promise((r) => setTimeout(r, 35));
        return {
          response: new Response(fakeJpeg, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          }),
        };
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1) R2 redirect hit -> 302 with public max-age=3600, and 2nd hit served straight from memory cache
    const redir1 = await fetch(`${baseUrl}/api/reels/R2CACHED111/thumb`, { redirect: 'manual' });
    assert.equal(redir1.status, 302);
    assert.equal(redir1.headers.get('location'), 'https://media.youtumax.com/thumbs/R2CACHED111.jpg');
    assert.equal(redir1.headers.get('cache-control'), THUMB_CACHE_CONTROL_REDIRECT);
    const resolveAfterFirst = resolveCalls;

    const redir2 = await fetch(`${baseUrl}/api/reels/R2CACHED111/thumb`, { redirect: 'manual' });
    assert.equal(redir2.status, 302);
    assert.equal(resolveCalls, resolveAfterFirst, '2nd R2 hit must serve from in-memory cache with 0 DB calls');

    // 2) 4 concurrent requests for the same uncached shortcode coalesce into ONE upstream fetch!
    const concurrentResponses = await Promise.all([
      fetch(`${baseUrl}/api/reels/PROXYCODE22/thumb`),
      fetch(`${baseUrl}/api/reels/PROXYCODE22/thumb`),
      fetch(`${baseUrl}/api/reels/PROXYCODE22/thumb`),
      fetch(`${baseUrl}/api/reels/PROXYCODE22/thumb`),
    ]);

    assert.equal(upstreamFetchCalls, 1, 'Concurrent /thumb requests must single-flight to 1 upstream fetch');
    assert.equal(observedTimeoutMs, 6_000, 'Upstream thumbnail fetch must enforce strict 6s timeout');

    const etag = concurrentResponses[0].headers.get('etag');
    assert.ok(etag && etag.startsWith('W/"PROXYCODE22-'), 'Must return strong/weak ETag header');
    for (const r of concurrentResponses) {
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('cache-control'), THUMB_CACHE_CONTROL_STREAM);
      assert.equal(r.headers.get('etag'), etag);
      const buf = Buffer.from(await r.arrayBuffer());
      assert.equal(buf.byteLength, 512);
    }

    // 3) Conditional request with If-None-Match returns 304 Not Modified
    const notMod = await fetch(`${baseUrl}/api/reels/PROXYCODE22/thumb`, {
      headers: { 'If-None-Match': etag! },
    });
    assert.equal(notMod.status, 304);
    assert.equal(notMod.headers.get('etag'), etag);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('3c. VideoRadarCard renders idle <img> without <video>, prioritizes first 6 cards, falls back once from R2 to /thumb, and fades smoothly', () => {
  const cardSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/VideoRadarCard.tsx'),
    'utf8'
  );
  const feedViewSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ReelsResearchFeedView.tsx'),
    'utf8'
  );

  // First 6 cards above the fold use eager + high priority
  assert.ok(cardSource.includes('cardIndex < 6'), 'Must prioritize first 6 cards above the fold');
  assert.ok(cardSource.includes("loading={isPriorityCard ? 'eager' : 'lazy'}"));
  assert.ok(cardSource.includes("fetchPriority={isPriorityCard ? 'high' : 'auto'}"));
  assert.ok(cardSource.includes('decoding="async"'));
  // Smooth fade-in on load
  assert.ok(cardSource.includes("thumbLoaded ? 'opacity-100' : 'opacity-0'"));
  // Single automatic fallback from direct R2 URL to /api/reels/:shortcode/thumb
  assert.ok(cardSource.includes('setUsedProxyFallback(true)'));
  // Idle card mounts <video> strictly inside isPlayingInline branch, with zero hover/mount prewarming
  assert.ok(!cardSource.includes('scheduleDesktopHoverPrewarm'), 'Must not trigger hover <video> prewarm');
  assert.ok(!feedViewSource.includes('warmTopVisibleR2Reels('), 'Must not trigger eager idle <video> prewarm on initial grid load');
});
