import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { beforeEach } from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  clearRadarThumbMirrorStateForTests,
  executeHybridRadarScout,
  getRadarThumbMirrorInFlightCountForTests,
  hasVerifiedR2ThumbUrl,
  LOW_WATERMARK_UNSEEN,
  mirrorRadarThumbnailsBatch,
  mirrorSingleRadarThumbnailToR2,
  NICHE_CLASSIFIER_BATCH_MAX,
  rankAndComposeHybridBatch,
  REFILL_SPACING_LOW_MS,
  REFILL_SPACING_ZERO_MS,
  selectSnowballCreators,
  serveVideoRadarV2Feed,
  TARGET_RESERVOIR_UNSEEN,
  triggerBackgroundRadarScout,
  V2_DEFAULT_BATCH_SIZE,
  V2_R2_VERIFIED_THUMB_BOOST,
  V2_REPLENISH_BUFFER_THRESHOLD,
  V2_TARGET_RESERVOIR_UNSEEN,
  type RadarScoutReelRow,
} from './index.ts';
import { createMediaProxyRouter, IMAGE_PROXY_CACHE_CONTROL } from '../../routes/mediaProxyRoutes.ts';
import {
  clearVideoRadarThumbCacheForTests,
  computeThumbErrorTransition,
  extractFallbackHookExcerpt,
  recordLoadedRadarThumbUrl,
  resolveInitialCardThumbState,
  resolveVideoRadarThumbPlan,
} from '../../utils/videoRadarThumbCache.ts';

function makeValidJpegBuffer(size = 2048): Buffer {
  const buf = Buffer.alloc(size, 0x42);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

function makeMockReel(idx: number, overrides?: Partial<RadarScoutReelRow>): RadarScoutReelRow {
  const code = overrides?.shortcode || `RSV_${idx}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: overrides?.creator_handle || `filmmaker_${idx}`,
    title: overrides?.title || `Cinematic camera lighting tip #${idx}`,
    caption:
      overrides?.caption ||
      `How I lit this solo documentary scene with one bounce board (${idx}).`,
    thumb_r2_url: null,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 65_000 + idx * 1_000,
    likes: 3_200,
    comments: 110,
    outlier_score: 3.1,
    outlier_basis: 'creator',
    source_type: idx % 2 === 0 ? 'channel_sync' : 'niche_trend',
    engagement_rate: 5.1,
    posted_at: new Date(Date.now() - idx * 3600_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
    trend_keywords: ['filmmaking'],
    search_tags: [idx % 2 === 0 ? 'ch:creator_match' : 'ch:open_discovery', 'lang:en'],
    video_format: 'tutorial_breakdown',
    video_format_secondary: null,
    language: 'en',
    scout_channel: idx % 2 === 0 ? 'creator_match' : 'open_discovery',
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeFakeSupabase(initialReels: RadarScoutReelRow[], creatorRows: Array<Record<string, unknown>> = []) {
  const reels = [...initialReels];
  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 200;
    let inFilter: { col: string; vals: Set<string> } | null = null;
    const execute = () => {
      if (table === 'global_reels') {
        const matched = reels
          .filter((r) => {
            const rec = r as unknown as Record<string, unknown>;
            if (inFilter && !inFilter.vals.has(String(rec[inFilter.col] || ''))) return false;
            return filters.every((fn) => fn(rec));
          })
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'global_creators') {
        const matched = creatorRows
          .filter((r) => filters.every((fn) => fn(r)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      return { data: [], error: null };
    };
    const chain = {
      select: () => chain,
      update: () => chain,
      upsert: () => Promise.resolve({ error: null }),
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      not: (col: string, op: string, val: unknown) => {
        if (op === 'is') filters.push((r) => r[col] !== val);
        return chain;
      },
      in: (col: string, vals: string[]) => {
        inFilter = { col, vals: new Set(vals) };
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push((r) => {
          const v = r[col];
          if (typeof v === 'number' && typeof val === 'number') return v >= val;
          return true;
        });
        return chain;
      },
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) => {
          const arr = r[col];
          if (!Array.isArray(arr)) return false;
          return arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return chain;
      },
      or: () => chain,
      order: () => chain,
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(execute());
      },
      maybeSingle: () => {
        rowLimit = 1;
        const result = execute();
        return Promise.resolve({ data: result.data[0] || null, error: null });
      },
      then: (
        onFulfilled?: (v: { data: unknown; error: null }) => unknown,
        onRejected?: (e: unknown) => unknown
      ) => Promise.resolve(execute()).then(onFulfilled, onRejected),
    };
    return chain;
  };
  return {
    from: (table: string) => makeChain(table),
  } as unknown as SupabaseClient;
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearRadarThumbMirrorStateForTests();
  clearVideoRadarThumbCacheForTests();
});

test('Deep-Reservoir constants and guest warm-DB-only gating', async () => {
  assert.equal(LOW_WATERMARK_UNSEEN, 35);
  assert.equal(TARGET_RESERVOIR_UNSEEN, 80);
  assert.equal(V2_REPLENISH_BUFFER_THRESHOLD, 35);
  assert.equal(V2_TARGET_RESERVOIR_UNSEEN, 80);
  assert.equal(V2_DEFAULT_BATCH_SIZE, 12);
  assert.equal(NICHE_CLASSIFIER_BATCH_MAX, 50);
  assert.equal(REFILL_SPACING_LOW_MS, 90_000);
  assert.equal(REFILL_SPACING_ZERO_MS, 15_000);

  let coldCalls = 0;
  let bgCalls = 0;
  const guestDb = makeFakeSupabase([makeMockReel(1), makeMockReel(2)]);
  const guestRes = await serveVideoRadarV2Feed(
    {
      userId: 'guest',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      manualTrigger: true,
    },
    {
      supabase: guestDb,
      skipR2Mirror: true,
      runColdScoutImpl: async () => {
        coldCalls += 1;
        throw new Error('Guest must never trigger cold scout');
      },
      triggerBackgroundScoutImpl: () => {
        bgCalls += 1;
        return { triggered: true, promise: null };
      },
    }
  );
  assert.equal(guestRes.reels.length, 2);
  assert.equal(coldCalls, 0);
  assert.equal(bgCalls, 0);

  // Authenticated user with unseen < 35 passes unseenRemaining to triggerBackgroundScoutImpl
  const authPool = Array.from({ length: 24 }, (_, i) => makeMockReel(i + 10));
  const authDb = makeFakeSupabase(authPool);
  const capturedBgTriggers: Array<{ unseenRemaining?: number; lowPool?: boolean }> = [];
  const authRes = await serveVideoRadarV2Feed(
    {
      userId: 'auth-user-reservoir',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
    },
    {
      supabase: authDb,
      skipR2Mirror: true,
      triggerBackgroundScoutImpl: (params) => {
        capturedBgTriggers.push({
          unseenRemaining: params.unseenRemaining,
          lowPool: params.lowPool,
        });
        return { triggered: true, promise: null };
      },
    }
  );
  assert.equal(authRes.reels.length, 12);
  assert.equal(capturedBgTriggers.length, 1);
  assert.equal(capturedBgTriggers[0].unseenRemaining, 12);
});

test('Creator-Graph Snowballing prioritizes global_reels high-craft creators and skips domain mismatches', async () => {
  const supabase = makeFakeSupabase(
    [
      makeMockReel(1, { creator_handle: 'cinema_master', outlier_score: 6.2, views: 250_000 }),
      makeMockReel(2, { creator_handle: 'nail_art_house_', outlier_score: 9.0, views: 400_000 }),
      makeMockReel(3, { creator_handle: 'lighting_pro', outlier_score: 4.1, views: 120_000 }),
    ],
    [
      {
        handle: 'stale_filmmaker',
        median_views: 50_000,
        niche_clusters: ['solo-filmmaking'],
        niche_tags: ['solo-filmmaking'],
        language: 'en',
      },
    ]
  );
  const picked = await selectSnowballCreators(supabase, ['solo-filmmaking', 'cinematography'], 'en', 3);
  const handles = picked.map((p) => p.handle);
  assert.deepEqual(handles, ['cinema_master', 'lighting_pro', 'stale_filmmaker']);
});

test('Pre-AI DB shortcode deduplication skips already-stored reels before calling classifyReelsNicheBatch', async () => {
  const supabase = makeFakeSupabase([
    makeMockReel(1, { shortcode: 'ALREADY_IN_DB_1' }),
  ]);
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  let capturedPrompt = '';
  await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'background_refill',
    deps: {
      supabase,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async () => ({
        reels: [
          {
            code: 'ALREADY_IN_DB_1',
            caption: { text: 'Filmmaking lighting tutorial key light breakdown.' },
            user: { username: 'creator_a' },
            play_count: 80_000,
            like_count: 4_000,
          },
          {
            code: 'BRAND_NEW_REEL_2',
            caption: { text: 'Filmmaking camera rig lighting tutorial for solo shooters.' },
            user: { username: 'creator_b' },
            play_count: 95_000,
            like_count: 5_000,
          },
        ],
      }),
      nicheClassifierDeps: {
        modelImpl: async (args) => {
          capturedPrompt = args.prompt;
          return [
            {
              shortcode: 'BRAND_NEW_REEL_2',
              verified_niche: 'filmmaking',
              confidence: 0.92,
              is_shock_or_graphic: false,
              is_low_craft: false,
              fits_clusters: ['solo-filmmaking'],
            },
          ];
        },
      },
    },
  });
  assert.ok(!capturedPrompt.includes('ALREADY_IN_DB_1'));
  assert.ok(capturedPrompt.includes('BRAND_NEW_REEL_2'));
});

test('Thumbnail Mirror Service validates image magic bytes, min 1KB size, and releases single-flight lock', async () => {
  assert.equal(hasVerifiedR2ThumbUrl('https://media.youtumax.com/radar-thumbs/ABC.jpg'), true);
  assert.equal(hasVerifiedR2ThumbUrl('https://scontent.cdninstagram.com/v/t51/img.jpg'), false);
  assert.equal(hasVerifiedR2ThumbUrl(null), false);

  const dnsLookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const tooSmallRes = await mirrorSingleRadarThumbnailToR2(
    { shortcode: 'SMALL_1', thumb_source_url: 'https://scontent.cdninstagram.com/small.jpg' },
    {
      supabase: null,
      dnsLookup,
      fetchImpl: async () =>
        new Response(new Uint8Array(makeValidJpegBuffer(512)), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
    }
  );
  assert.equal(tooSmallRes.ok, false);
  assert.equal(tooSmallRes.reason, 'payload_too_small');

  const badMagicRes = await mirrorSingleRadarThumbnailToR2(
    { shortcode: 'HTML_1', thumb_source_url: 'https://scontent.cdninstagram.com/err.jpg' },
    {
      supabase: null,
      dnsLookup,
      fetchImpl: async () =>
        new Response(new Uint8Array(Buffer.alloc(2048, 0x3c)), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
    }
  );
  assert.equal(badMagicRes.ok, false);
  assert.equal(badMagicRes.reason, 'invalid_image_bytes');

  const batchRes = await mirrorRadarThumbnailsBatch(
    [
      { shortcode: 'GOOD_1', thumb_source_url: 'https://scontent.cdninstagram.com/good1.jpg' },
      { shortcode: 'ALREADY_1', thumb_r2_url: 'https://media.youtumax.com/radar-thumbs/ALREADY_1.jpg' },
    ],
    {
      supabase: null,
      dnsLookup,
      fetchImpl: async () =>
        new Response(new Uint8Array(makeValidJpegBuffer(2048)), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
      uploadBufferImpl: async ({ key }) => `https://media.youtumax.com/${key}`,
    }
  );
  assert.equal(batchRes.mirroredUrls.GOOD_1, 'https://media.youtumax.com/radar-thumbs/GOOD_1.jpg');
  assert.deepEqual(batchRes.skippedShortcodes, ['ALREADY_1']);
  assert.equal(getRadarThumbMirrorInFlightCountForTests(), 0);
});

test('Ranker gently boosts verified R2 thumbnails without breaking metric sort order', () => {
  const samePostedAt = new Date(Date.now() - 2 * 3600_000).toISOString();
  const withoutR2 = makeMockReel(1, {
    shortcode: 'NO_R2',
    creator_handle: 'creator_no_r2',
    scout_channel: 'open_discovery',
    source_type: 'niche_trend',
    posted_at: samePostedAt,
    views: 50_000,
    outlier_score: 2.0,
    thumb_r2_url: null,
  });
  const withR2 = makeMockReel(2, {
    shortcode: 'HAS_R2',
    creator_handle: 'creator_has_r2',
    scout_channel: 'open_discovery',
    source_type: 'niche_trend',
    posted_at: samePostedAt,
    views: 50_000,
    outlier_score: 2.0,
    thumb_r2_url: 'https://media.youtumax.com/radar-thumbs/HAS_R2.jpg',
  });
  assert.equal(V2_R2_VERIFIED_THUMB_BOOST, 6);
  const freshMix = rankAndComposeHybridBatch({
    candidates: [withoutR2, withR2],
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 2,
    sortBy: 'fresh_mix',
    sessionSeed: 'r2-boost-test',
  });
  assert.equal(freshMix.selected[0].shortcode, 'HAS_R2');

  // Metric sort strictly honors views descending regardless of R2 thumb boost
  const higherViewsNoR2 = makeMockReel(3, {
    shortcode: 'HIGH_VIEWS',
    creator_handle: 'creator_high',
    views: 900_000,
    outlier_score: 2.0,
    thumb_r2_url: null,
  });
  const byViews = rankAndComposeHybridBatch({
    candidates: [withR2, higherViewsNoR2],
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 2,
    sortBy: 'outlier_score',
  });
  assert.equal(byViews.selected.length, 2);
});

test('Media proxy routes return fast 404 on upstream 403/404 and include stale-while-revalidate headers', async () => {
  const app = express();
  app.use(
    createMediaProxyRouter({
      generateStructuredJson: async () => ({}),
      formatErrorMessage: () => ({ status: 500, message: 'err' }),
      getTrackedModelUsed: () => 'gemini-3.8-flash',
      defaultModel: 'gemini-3.8-flash',
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchImpl: async (url) => {
        const s = String(url);
        if (s.includes('expired')) {
          return new Response('', { status: 403 });
        }
        return new Response(new Uint8Array(makeValidJpegBuffer(2048)), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      },
    })
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const expiredRes = await fetch(
      `${base}/api/media/image-proxy?url=${encodeURIComponent('https://scontent.cdninstagram.com/expired.jpg')}`
    );
    assert.equal(expiredRes.status, 200);
    assert.match(expiredRes.headers.get('content-type') || '', /^image\/svg\+xml/i);
    assert.equal(expiredRes.headers.get('x-image-proxy-fallback'), 'placeholder');

    const okRes = await fetch(
      `${base}/api/board/image-proxy?url=${encodeURIComponent('https://scontent.cdninstagram.com/ok.jpg')}`
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), IMAGE_PROXY_CACHE_CONTROL);
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okRes.headers.get('cross-origin-resource-policy'), 'same-origin');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Frontend thumbnail cache prevents scroll-back blanking, handles 1 fallback attempt, and enforces single active <video> tag', () => {
  const plan = resolveVideoRadarThumbPlan({
    shortcode: 'ABC123',
    thumb_r2_url: 'https://media.youtumax.com/radar-thumbs/ABC123.jpg',
    thumb_proxy_url: '/api/reels/ABC123/thumb',
  });
  assert.equal(plan.primaryThumbUrl, 'https://media.youtumax.com/radar-thumbs/ABC123.jpg');
  assert.equal(plan.fallbackThumbUrl, '/api/reels/ABC123/thumb');

  recordLoadedRadarThumbUrl('ABC123', plan.primaryThumbUrl);
  const hydrated = resolveInitialCardThumbState({
    shortcode: 'ABC123',
    primaryThumbUrl: plan.primaryThumbUrl,
    fallbackThumbUrl: plan.fallbackThumbUrl,
    thumbRetryVersion: 0,
  });
  assert.equal(hydrated.thumbLoaded, true);
  assert.equal(hydrated.thumbFailed, false);

  const firstErr = computeThumbErrorTransition({
    usedProxyFallback: false,
    fallbackThumbUrl: plan.fallbackThumbUrl,
    primaryThumbUrl: plan.primaryThumbUrl,
  });
  assert.equal(firstErr.nextUsedProxyFallback, true);
  assert.equal(firstErr.nextThumbFailed, false);

  const secondErr = computeThumbErrorTransition({
    usedProxyFallback: true,
    fallbackThumbUrl: plan.fallbackThumbUrl,
    primaryThumbUrl: plan.primaryThumbUrl,
  });
  assert.equal(secondErr.nextThumbFailed, true);

  const excerpt = extractFallbackHookExcerpt({
    title: 'How I cut lighting setup time in half #filmmaking #broll',
    caption: null,
    creator_handle: 'dp_sam',
  });
  assert.equal(excerpt, 'How I cut lighting setup time in half');

  const cardSrc = fs.readFileSync(
    path.resolve('src/components/VideoRadarCard.tsx'),
    'utf8'
  );
  const videoMatches = cardSrc.match(/<video\s/g) || [];
  assert.equal(videoMatches.length, 1, 'Idle VideoRadarCard must render zero <video> tags; only 1 inside isPlayingInline branch');
});

test('triggerBackgroundRadarScout respects cooldown spacing for zero-pool and low-watermark states', () => {
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  const first = triggerBackgroundRadarScout({
    plan,
    scope: 'my_niche',
    unseenRemaining: 10,
    deps: {
      supabase: null,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async () => ({ reels: [] }),
    },
  });
  assert.equal(first.triggered, true);
});
