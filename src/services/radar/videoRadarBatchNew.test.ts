import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { afterEach, beforeEach } from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  expandTargetClustersForQuery,
  normalizeLanguageCode,
  serveVideoRadarV2Feed,
  type RadarScoutReelRow,
} from './index.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
} from '../../lib/supabaseAdmin.ts';
import { createReelsFeedRouter } from '../../routes/reelsFeedRoutes.ts';
import {
  buildBatchEnterDelayMap,
  computeBatchEnterDelayMs,
  RADAR_CARD_ENTER_STAGGER_MAX_MS,
  RADAR_CARD_ENTER_STAGGER_STEP_MS,
  resolveBatchEmptyReason,
} from '../../utils/videoRadarStateUtils.ts';

function makeFilmmakingReel(
  overrides: Partial<RadarScoutReelRow> & { shortcode: string }
): RadarScoutReelRow {
  const { shortcode, ...rest } = overrides;
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: `cinema_creator_${shortcode}`,
    title: 'Single-light filmmaking lighting breakdown',
    caption:
      'How we lit this documentary interview scene on Sony FX3 with crisp color grading #filmmaking #cinematography',
    thumb_r2_url: 'https://cdn.example.com/thumb.jpg',
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 68_000,
    likes: 3_400,
    comments: 120,
    outlier_score: 2.9,
    outlier_basis: 'niche',
    source_type: 'niche_trend',
    engagement_rate: 5.2,
    posted_at: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['filmmaking'],
    niche_clusters: ['filmmaking'],
    trend_keywords: ['filmmaking'],
    search_tags: ['filmmaking'],
    video_format: 'tutorial_breakdown',
    format_source: 'ai_vision',
    format_confidence: 0.92,
    language: 'en',
    scout_channel: 'open_discovery',
    serve_count: 0,
    last_served_at: null,
    is_low_craft: false,
    is_shock_or_graphic: false,
    verified_niche: 'filmmaking',
    niche_confidence: 0.91,
    ...rest,
  };
}

/**
 * PostgREST-faithful in-memory Supabase mock covering `.not()`, `.in()`, `.overlaps()`,
 * `.or()`, `.eq()`, `.gte()`, and `user_seen_videos` so SQL filter bugs can't hide behind mocks.
 */
function createStrictPostgrestMock(initialReels: RadarScoutReelRow[]) {
  const reels: Array<Record<string, unknown>> = initialReels.map((r) => ({
    ...(r as unknown as Record<string, unknown>),
  }));
  const seenRows = new Set<string>();

  const evalOrCondition = (row: Record<string, unknown>, cond: string): boolean => {
    const parts = cond.split(',');
    return parts.some((part) => {
      const mIs = part.match(/^([a-z0-9_]+)\.is\.(null|true|false)$/i);
      if (mIs) {
        const [, col, rawVal] = mIs;
        const val = row[col];
        if (rawVal.toLowerCase() === 'null') return val === null || val === undefined;
        return val === (rawVal.toLowerCase() === 'true');
      }
      const mEq = part.match(/^([a-z0-9_]+)\.eq\.(.+)$/i);
      if (mEq) {
        const [, col, rawVal] = mEq;
        const val = row[col];
        if (rawVal === 'false') return val === false;
        if (rawVal === 'true') return val === true;
        return String(val ?? '').toLowerCase() === rawVal.toLowerCase();
      }
      return true;
    });
  };

  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 350;

    const exec = () => {
      if (table === 'global_reels') {
        return {
          data: reels.filter((r) => filters.every((fn) => fn(r))).slice(0, rowLimit),
          error: null,
        };
      }
      if (table === 'user_seen_videos') {
        const rows = Array.from(seenRows).map((key) => {
          const [user_id, video_id] = key.split('::');
          return { user_id, video_id, seen_at: new Date().toISOString() };
        });
        return {
          data: rows.filter((r) => filters.every((fn) => fn(r))).slice(0, rowLimit),
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      not: (col: string, op: string, val: unknown) => {
        if (op === 'is') {
          filters.push((r) => r[col] !== val);
        } else if (op === 'eq') {
          filters.push((r) => r[col] !== val);
        }
        return chain;
      },
      in: (col: string, vals: unknown[]) => {
        const want = new Set(vals);
        filters.push((r) => want.has(r[col]));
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
      gte: (col: string, val: unknown) => {
        filters.push((r) => {
          const v = r[col];
          if (typeof v === 'number' && typeof val === 'number') return v >= val;
          if (typeof v === 'string' && typeof val === 'string') return v >= val;
          return false;
        });
        return chain;
      },
      or: (cond: string) => {
        filters.push((r) => evalOrCondition(r, cond));
        return chain;
      },
      order: () => chain,
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(exec());
      },
      maybeSingle: () => {
        rowLimit = 1;
        const out = exec();
        return Promise.resolve({
          data: out.data.length > 0 ? out.data[0] : null,
          error: null,
        });
      },
      upsert: (rowsOrRow: Array<Record<string, unknown>> | Record<string, unknown>) => {
        const arr = Array.isArray(rowsOrRow) ? rowsOrRow : [rowsOrRow];
        if (table === 'user_seen_videos') {
          for (const row of arr) {
            seenRows.add(`${String(row.user_id)}::${String(row.video_id)}`);
          }
        } else if (table === 'global_reels') {
          for (const row of arr) {
            const idx = reels.findIndex((r) => r.shortcode === row.shortcode);
            if (idx >= 0) Object.assign(reels[idx], row);
            else reels.push({ ...row });
          }
        }
        return Promise.resolve({ error: null });
      },
      then: (
        onFulfilled?: (val: { data: unknown[]; error: null }) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => Promise.resolve(exec()).then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    client: { from: (table: string) => makeChain(table) } as unknown as SupabaseClient,
    reels,
    seenRows,
  };
}

function createFakeJwt(sub = 'batch-test-user'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `${header}.${payload}.fakesig`;
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearSupabaseTokenCacheForTests();
  setSupabaseTokenVerifierForTests(null);
});

afterEach(() => {
  setSupabaseTokenVerifierForTests(null);
  clearSupabaseTokenCacheForTests();
});

test('1. Language normalization handles Auto, English · Auto, and blank safely without corrupting to "au"', () => {
  assert.deepEqual(normalizeLanguageCode('Auto'), { code: 'auto', label: 'Auto' });
  assert.deepEqual(normalizeLanguageCode('auto'), { code: 'auto', label: 'Auto' });
  assert.deepEqual(normalizeLanguageCode('English · Auto'), { code: 'en', label: 'English' });
  assert.deepEqual(normalizeLanguageCode('English (Auto)'), { code: 'en', label: 'English' });
  assert.deepEqual(normalizeLanguageCode('German · Auto'), { code: 'de', label: 'German' });
  assert.deepEqual(normalizeLanguageCode(''), { code: 'en', label: 'English' });
  assert.deepEqual(normalizeLanguageCode(null), { code: 'en', label: 'English' });
});

test('2. Compound DNA "Cinematic Filmmaking + Visual Storytelling" + "English · Auto" recovers nullable unbackfilled filmmaking rows while blocking off-niche/shock/off-language noise', async () => {
  const expanded = expandTargetClustersForQuery(
    ['cinematic-filmmaking', 'visual-storytelling'],
    'my_niche'
  );
  assert.ok(expanded.includes('filmmaking'));
  assert.ok(expanded.includes('solo-filmmaking'));
  assert.ok(expanded.includes('color-grading'));

  const db = createStrictPostgrestMock([
    // Valid row with legacy single cluster & nullable language/flags
    makeFilmmakingReel({
      shortcode: 'FILM_NULL_1',
      creator_handle: 'lens_craft_1',
      language: null,
      is_low_craft: null as unknown as boolean,
      is_shock_or_graphic: null as unknown as boolean,
      niche_clusters: ['filmmaking'],
      niche_tags: ['filmmaking'],
    }),
    // Valid row mismatched on niche_clusters slug but verified_niche = 'filmmaking'
    makeFilmmakingReel({
      shortcode: 'FILM_VERIFIED_2',
      creator_handle: 'lens_craft_2',
      niche_clusters: ['anomalous-legacy-tag'],
      niche_tags: ['anomalous-legacy-tag'],
      verified_niche: 'filmmaking',
    }),
    // Off-niche noise that MUST remain blocked
    makeFilmmakingReel({
      shortcode: 'NOISE_JET',
      creator_handle: 'gulfstreamaero',
      title: 'Private jet cabin delivery tour',
      caption: 'Inside the Gulfstream G700 aviation hangar showcase #aviation',
      niche_clusters: ['filmmaking'],
      verified_niche: 'other',
    }),
    makeFilmmakingReel({
      shortcode: 'NOISE_COLLEGE',
      creator_handle: 'georgiancollege',
      title: 'Campus orientation open house',
      caption: 'Apply now for Fall campus diploma admissions!',
      niche_clusters: ['filmmaking'],
      verified_niche: 'other',
    }),
    makeFilmmakingReel({
      shortcode: 'NOISE_NAIL',
      creator_handle: 'drnailnipper',
      title: 'Ingrown nail clinic removal',
      caption: 'Podiatry surgery closeup clip',
      niche_clusters: ['filmmaking'],
      is_shock_or_graphic: true,
      verified_niche: 'medical_shock',
    }),
    makeFilmmakingReel({
      shortcode: 'NOISE_CAKE',
      creator_handle: 'blakelyjdesigns',
      title: 'Buttercream wedding cake decorating',
      caption: 'Floral piping fondant cake tutorial',
      niche_clusters: ['filmmaking'],
      verified_niche: 'cooking_food',
    }),
    makeFilmmakingReel({
      shortcode: 'NOISE_HINDI',
      creator_handle: 'hindi_cinema_test',
      title: 'फिल्म एडिटिंग टिप्स',
      caption: 'आज की सबसे बड़ी फिल्म एडिटिंग टिप्स और कैमरा ट्रिक्स',
      language: null,
      niche_clusters: ['filmmaking'],
    }),
  ]);

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'user-compound-niche',
      profileId: 'p-cinema',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking + Visual Storytelling',
      targetLanguage: 'English · Auto',
      batchSize: 10,
      minViews: 0,
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );

  const codes = new Set(result.reels.map((r) => r.shortcode));
  assert.ok(codes.has('FILM_NULL_1'), 'Expected nullable unbackfilled filmmaking reel to load');
  assert.ok(!codes.has('NOISE_JET'), 'Must block @gulfstreamaero aviation noise');
  assert.ok(!codes.has('NOISE_COLLEGE'), 'Must block @georgiancollege campus promo');
  assert.ok(!codes.has('NOISE_NAIL'), 'Must block @drnailnipper graphic nail video');
  assert.ok(!codes.has('NOISE_CAKE'), 'Must block @blakelyjdesigns cake video');
  assert.ok(!codes.has('NOISE_HINDI'), 'Must block non-English Devanagari reel');

  // Verify sibling clusters (e.g. solo-filmmaking, color-grading) match compound DNA "Cinematic Filmmaking + Visual Storytelling" in a single DB query
  const dbSiblingCluster = createStrictPostgrestMock([
    makeFilmmakingReel({
      shortcode: 'SIBLING_CLUSTER_1',
      creator_handle: 'verified_director_1',
      niche_clusters: ['color-grading'],
      niche_tags: ['color-grading'],
      verified_niche: 'filmmaking',
    }),
  ]);

  const fallbackRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-verified-fallback',
      profileId: 'p-cinema',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking + Visual Storytelling',
      targetLanguage: 'English · Auto',
      batchSize: 10,
      minViews: 0,
    },
    {
      supabase: dbSiblingCluster.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );
  assert.deepEqual(
    fallbackRes.reels.map((r) => r.shortcode),
    ['SIBLING_CLUSTER_1']
  );
});

test('3. Manual Batch New with forceFresh triggers bounded cold scout, re-queries DB once, and distinguishes filters_too_strict vs scout_exhausted', async () => {
  // 3a: Cold scout inserts rows into DB asynchronously -> single DB re-query picks them up!
  const dbInsertedByScout = createStrictPostgrestMock([]);
  let coldCalls = 0;

  const recoveredRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-force-fresh',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking + Visual Storytelling',
      targetLanguage: 'English · Auto',
      manualTrigger: true,
      forceFresh: true,
      bypassSearchCooldown: true,
      batchSize: 10,
      minViews: 0,
    },
    {
      supabase: dbInsertedByScout.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => {
        coldCalls += 1;
        // Simulate scout persisting directly to DB
        dbInsertedByScout.reels.push(
          makeFilmmakingReel({
            shortcode: 'SCOUT_REQ_1',
            creator_handle: 'fresh_dp_1',
            niche_clusters: ['cinematic-filmmaking'],
          }) as unknown as Record<string, unknown>
        );
        return {
          savedReels: [],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 1,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          apiCallsMade: 2,
          queriesUsed: ['cinematic filmmaking'],
          keysExhausted: false,
          rateLimited: false,
        };
      },
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );
  assert.equal(coldCalls, 1);
  assert.deepEqual(
    recoveredRes.reels.map((r) => r.shortcode),
    ['SCOUT_REQ_1']
  );
  assert.equal(recoveredRes.emptyReason ?? null, null);

  // 3b: Empty with minViews=500000 -> filters_too_strict
  const emptyDb = createStrictPostgrestMock([]);
  const strictEmptyRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-empty-strict',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      manualTrigger: true,
      forceFresh: true,
      minViews: 500_000,
    },
    {
      supabase: emptyDb.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 1,
        queriesUsed: ['filmmaking'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );
  assert.equal(strictEmptyRes.reels.length, 0);
  assert.equal(strictEmptyRes.hasMore, false);
  assert.equal(strictEmptyRes.emptyReason, 'filters_too_strict');

  // 3c: Empty with no filters -> scout_exhausted
  const broadEmptyRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-empty-broad',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      manualTrigger: true,
      forceFresh: true,
      minViews: 0,
    },
    {
      supabase: emptyDb.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 1,
        queriesUsed: ['filmmaking'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );
  assert.equal(broadEmptyRes.reels.length, 0);
  assert.equal(broadEmptyRes.hasMore, false);
  assert.equal(broadEmptyRes.emptyReason, 'scout_exhausted');
});

test('4. Progressive excludeHandles relaxation (30 -> 12 -> 5 -> 0) recovers unseen reels from recently shown creators instead of returning empty', async () => {
  const db = createStrictPostgrestMock([
    makeFilmmakingReel({
      shortcode: 'RECENT_CREATOR_REEL_1',
      creator_handle: 'busy_director',
      niche_clusters: ['filmmaking'],
    }),
  ]);

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-relax-handles',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      excludeHandles: ['busy_director', 'other_a', 'other_b', 'other_c', 'other_d', 'other_e'],
      minViews: 0,
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: false, promise: null }),
    }
  );

  assert.deepEqual(
    res.reels.map((r) => r.shortcode),
    ['RECENT_CREATOR_REEL_1']
  );
});

test('5. HTTP POST /api/reels/batch-more respects unfiltered minViews=0 (no hidden 25K floor) and deferSeenTracking=true', async () => {
  const jwt = createFakeJwt('verified-batch-user');
  setSupabaseTokenVerifierForTests(async (token) =>
    token === jwt
      ? {
          uid: 'verified-batch-user',
          id: 'verified-batch-user',
          email: 'creator@example.com',
          email_verified: true,
          is_anonymous: false,
        }
      : null
  );

  const db = createStrictPostgrestMock([
    makeFilmmakingReel({
      shortcode: 'MID_VIEW_FILM_8500',
      creator_handle: 'indie_dp_8500',
      views: 8_500,
      likes: 620,
      outlier_score: 2.4,
      niche_clusters: ['cinematic-filmmaking'],
      niche_tags: ['cinematic-filmmaking'],
    }),
  ]);

  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter({ getSupabaseClient: () => db.client }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const res = await fetch(`${baseUrl}/api/reels/batch-more`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt}`,
      },
      body: JSON.stringify({
        scope: 'my_niche',
        primaryNiche: 'Cinematic Filmmaking + Visual Storytelling',
        language: 'English · Auto',
        minViews: 0,
        manualTrigger: false,
        forceFresh: false,
        freshPull: false,
        deferSeenTracking: true,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      reels: Array<{ shortcode: string; views: number }>;
      timings?: Record<string, unknown>;
    };
    assert.ok(Array.isArray(body.reels));
    assert.equal(body.reels.length, 1);
    assert.equal(body.reels[0].shortcode, 'MID_VIEW_FILM_8500');
    assert.equal(body.reels[0].views, 8_500);
    assert.equal(
      db.seenRows.size,
      0,
      'deferSeenTracking=true must NOT pre-mark batched cards as seen before viewport dwell'
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('6. Smooth Card Entrance Animation & Empty Reason Helpers (stagger cap, reduced-motion, VideoRadarCard wiring)', () => {
  assert.equal(computeBatchEnterDelayMs(0), 0);
  assert.equal(computeBatchEnterDelayMs(-2), 0);
  assert.equal(computeBatchEnterDelayMs(1), RADAR_CARD_ENTER_STAGGER_STEP_MS);
  assert.equal(computeBatchEnterDelayMs(20), RADAR_CARD_ENTER_STAGGER_MAX_MS);

  const delayMap = buildBatchEnterDelayMap(['A1', 'B2', 'A1', 'C3']);
  assert.deepEqual(delayMap, {
    A1: 0,
    B2: RADAR_CARD_ENTER_STAGGER_STEP_MS,
    C3: RADAR_CARD_ENTER_STAGGER_STEP_MS * 2,
  });

  assert.equal(resolveBatchEmptyReason({ emptyReason: 'filters_too_strict' }, false), 'filters_too_strict');
  assert.equal(resolveBatchEmptyReason({ keysExhausted: true }, false), 'upstream_error');
  assert.equal(resolveBatchEmptyReason({}, true), 'filters_too_strict');
  assert.equal(resolveBatchEmptyReason({}, false), 'scout_exhausted');

  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /@keyframes ytmRadarCardEnter/);
  assert.match(css, /\.ytm-radar-card-enter\s*\{/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*\.ytm-radar-card-enter[\s\S]*animation:\s*none/);

  const cardPath = path.resolve(process.cwd(), 'src/components/VideoRadarCard.tsx');
  const cardSrc = fs.readFileSync(cardPath, 'utf8');
  assert.match(cardSrc, /animateEntrance\?:\s*boolean/);
  assert.match(cardSrc, /enterDelayMs\?:\s*number/);
  assert.match(cardSrc, /--ytm-radar-enter-delay/);
  assert.match(cardSrc, /ytm-radar-card-enter/);
  assert.match(cardSrc, /data-entering/);
});
