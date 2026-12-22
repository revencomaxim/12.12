import assert from 'node:assert/strict';
import http from 'node:http';
import test, { afterEach, beforeEach } from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AUTO_REFILL_NICHE_COOLDOWN_MS,
  buildDnaRadarPlan,
  buildNicheLanguageGuardKey,
  capSqlExcludeShortcodes,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  executeHybridRadarScout,
  getNicheScoutGuardStatus,
  isNicheAutoScoutOnCooldown,
  MAX_SQL_EXCLUDE_SHORTCODES,
  SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS,
  selectSnowballCreators,
  serveVideoRadarV2Feed,
  triggerBackgroundRadarScout,
  type RadarScoutReelRow,
  type VideoRadarV2FeedParams,
} from '../src/services/radar/index.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
} from '../src/lib/supabaseAdmin.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import {
  InMemoryCreditStore,
  setCreditStoreForTests,
} from './creditsService.ts';

function makeReelRow(idx: number, handle?: string): RadarScoutReelRow {
  const code = `FW_REEL_${idx}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: handle || `fw_creator_${idx}`,
    title: `Solo filmmaking lighting breakdown #${idx}`,
    caption: `Practical one-light setup for crisp talking head videos #${idx}`,
    thumb_r2_url: `https://cdn.example.com/thumbs/${code}.webp`,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 95_000 + idx * 1_500,
    likes: 4_800 + idx * 50,
    comments: 160 + idx,
    outlier_score: 3.6,
    outlier_basis: 'creator',
    source_type: 'niche_trend',
    engagement_rate: 5.2,
    posted_at: new Date(Date.now() - idx * 3_600_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
    trend_keywords: ['filmmaking'],
    search_tags: ['ch:open_discovery', 'lang:en', 'fmt:talking_head'],
    video_format: 'talking_head',
    video_format_secondary: null,
    language: 'en',
    scout_channel: 'open_discovery',
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
  };
}

function createFirewallMockSupabase(
  initialReels: RadarScoutReelRow[],
  creators: Array<Record<string, unknown>> = []
) {
  const notCalls: Array<{ col: string; op: string; val: unknown }> = [];
  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 350;

    const execute = () => {
      if (table === 'global_reels') {
        const matched = initialReels
          .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'global_creators') {
        const matched = creators
          .filter((r) => filters.every((fn) => fn(r)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      return { data: [], error: null };
    };

    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      gte: () => chain,
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) => {
          const arr = r[col];
          if (!Array.isArray(arr)) return false;
          return arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return chain;
      },
      not: (col: string, op: string, val: unknown) => {
        notCalls.push({ col, op, val });
        return chain;
      },
      in: () => chain,
      or: () => chain,
      order: () => chain,
      range: () => chain,
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(execute());
      },
      maybeSingle: () => {
        const res = execute();
        return Promise.resolve({
          data: Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null,
          error: null,
        });
      },
      upsert: () => Promise.resolve({ error: null }),
      then: (
        onFulfilled?: (val: { data: unknown; error: null }) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => Promise.resolve(execute()).then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    client: {
      from: (table: string) => makeChain(table),
    } as unknown as SupabaseClient,
    notCalls,
  };
}

function makeFakeJwt(uid: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: uid, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearSupabaseTokenCacheForTests();
  setSupabaseTokenVerifierForTests(null);
  setCreditStoreForTests(null);
});

afterEach(() => {
  setSupabaseTokenVerifierForTests(null);
  setCreditStoreForTests(null);
  clearSupabaseTokenCacheForTests();
});

test('1. Token Firewall Defaults: allowLiveScout=false fires 0 ScrapeCreators calls even on low/empty pool; Free tier gets 200 cache cleanly (no 403 loops)', async () => {
  // Low pool (10 reels, below 35 watermark) -> passive HTTP feed & load-more MUST make 0 live scrape calls
  const pool = Array.from({ length: 10 }, (_, i) => makeReelRow(i + 1));
  const db = createFirewallMockSupabase(pool);
  const creditStore = new InMemoryCreditStore();
  setCreditStoreForTests(creditStore);

  const freeJwt = makeFakeJwt('user-free-fw');
  const proJwt = makeFakeJwt('user-pro-fw');
  await creditStore.applySubscriptionState({
    userId: 'user-pro-fw',
    planTier: 'pro',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 500,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date(Date.now() + 30 * 24 * 60 * 60_000),
  });

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === freeJwt) {
      return { uid: 'user-free-fw', id: 'user-free-fw', email: 'free@example.com', email_verified: true, is_anonymous: false };
    }
    if (token === proJwt) {
      return { uid: 'user-pro-fw', id: 'user-pro-fw', email: 'pro@example.com', email_verified: true, is_anonymous: false };
    }
    return null;
  });

  const observedCalls: Array<{
    allowLiveScout?: boolean;
    allowColdStartScout?: boolean;
    explicitPull?: boolean;
  }> = [];

  const app = express();
  app.use(express.json());
  app.use(
    createReelsFeedRouter({
      getSupabaseClient: () => db.client,
      creditStore,
      serveVideoRadarV2FeedImpl: async (params: VideoRadarV2FeedParams) => {
        observedCalls.push({
          allowLiveScout: params.allowLiveScout,
          allowColdStartScout: params.allowColdStartScout,
          explicitPull: params.explicitPull,
        });
        return serveVideoRadarV2Feed(params, {
          supabase: db.client,
          skipR2Mirror: true,
          runColdScoutImpl: async () => {
            throw new Error('FIREWALL BREACH: cold scout must not run on passive/cached request');
          },
          triggerBackgroundScoutImpl: () => {
            throw new Error('FIREWALL BREACH: background scout must not run when allowLiveScout=false');
          },
        });
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Passive POST /api/reels/feed for Pro user (10 cached reels >= 6) -> allowLiveScout defaults false, 0 scrapes
    const proFeed = await fetch(`${baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proJwt}` },
      body: JSON.stringify({ primaryNiche: 'Filmmaking & Storytelling', targetLanguage: 'English' }),
    });
    assert.equal(proFeed.status, 200);
    assert.equal(observedCalls[0].allowLiveScout, false);

    // Passive POST /api/reels/load-more for Pro user -> allowLiveScout defaults false, allowColdStartScout=false
    const proMore = await fetch(`${baseUrl}/api/reels/load-more`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proJwt}` },
      body: JSON.stringify({ primaryNiche: 'Filmmaking & Storytelling', targetLanguage: 'English', page: 2 }),
    });
    assert.equal(proMore.status, 200);
    assert.equal(observedCalls[1].allowLiveScout, false);
    assert.equal(observedCalls[1].allowColdStartScout, false);

    // Free user passive POST /api/reels/feed -> HTTP 200 (NEVER 403 loop!), allowLiveScout=false, allowColdStartScout=false
    const freeFeed = await fetch(`${baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${freeJwt}` },
      body: JSON.stringify({ primaryNiche: 'Filmmaking & Storytelling', targetLanguage: 'English' }),
    });
    assert.equal(freeFeed.status, 200);
    assert.equal(observedCalls[2].allowLiveScout, false);
    assert.equal(observedCalls[2].allowColdStartScout, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('2. Single-Flight Lock (90s TTL + try/finally release), 15-Minute Cooldown, and Explicit Pull Bypass', async () => {
  assert.equal(SCOUT_SINGLE_FLIGHT_LOCK_TTL_MS, 90_000);
  assert.equal(AUTO_REFILL_NICHE_COOLDOWN_MS, 15 * 60_000);

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  const db = createFirewallMockSupabase([]);

  let scrapeCalls = 0;
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });

  // Start Wave 1 (cold_start) and concurrent Wave 2 for same nicheKey:language -> Wave 2 joins Wave 1!
  const wave1Promise = executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async (pathAndQuery: string) => {
        scrapeCalls += 1;
        // Verify trim=true is enforced on search & user/reels calls
        if (pathAndQuery.includes('/v2/instagram/reels/search') || pathAndQuery.includes('/v1/instagram/user/reels')) {
          assert.ok(pathAndQuery.includes('trim=true'), `Expected trim=true on ${pathAndQuery}`);
        }
        await gate;
        return { reels: [], items: [], profiles: [] };
      },
    },
  });

  // While Wave 1 is in flight, guard reports locked
  const statusDuring = getNicheScoutGuardStatus(plan);
  assert.equal(statusDuring.inFlight, true);
  assert.equal(statusDuring.guardKey, buildNicheLanguageGuardKey(plan));

  const wave2Promise = executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      scrapeJsonImpl: async () => {
        throw new Error('Concurrent wave should join in-flight promise instead of calling ScrapeCreators again');
      },
    },
  });

  releaseGate();
  const [res1, res2] = await Promise.all([wave1Promise, wave2Promise]);
  assert.equal(res1.apiCallsMade, res2.apiCallsMade);
  assert.ok(scrapeCalls > 0);

  // Lock MUST be released after completion in try/finally
  assert.equal(getNicheScoutGuardStatus(plan).inFlight, false);
  assert.equal(isNicheAutoScoutOnCooldown(plan), true);

  // Second automatic cold_wave or background_refill within 15 minutes MUST be cooldown-blocked (0 calls)
  const callsBeforeCooldownCheck = scrapeCalls;
  const blockedAuto = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      scrapeJsonImpl: async () => {
        scrapeCalls += 1;
        return { reels: [] };
      },
    },
  });
  assert.equal(blockedAuto.cooldownBlocked, true);
  assert.equal(blockedAuto.apiCallsMade, 0);
  assert.equal(scrapeCalls, callsBeforeCooldownCheck);

  const bgBlocked = triggerBackgroundRadarScout({
    plan,
    scope: 'my_niche',
    deps: { supabase: db.client, skipR2Mirror: true },
  });
  assert.equal(bgBlocked.triggered, false);
  assert.equal(bgBlocked.onCooldown, true);

  // Explicit "Pull Fresh Videos" (`explicitPull: true`) cleanly bypasses the 15-minute cooldown
  const explicitRes = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    explicitPull: true,
    maxApiCalls: 2,
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async (pathAndQuery: string) => {
        scrapeCalls += 1;
        if (pathAndQuery.includes('/v2/instagram/reels/search')) {
          assert.ok(pathAndQuery.includes('trim=true'));
        }
        return { reels: [], items: [], profiles: [] };
      },
    },
  });
  assert.equal(explicitRes.cooldownBlocked, false);
  assert.ok(explicitRes.apiCallsMade > 0 && explicitRes.apiCallsMade <= 2, `Expected strict maxApiCalls <= 2, got ${explicitRes.apiCallsMade}`);
});

test('3. Single-Flight Lock Always Releases on Error & 48h Creator Refresh Cooldown Skips Fresh Creators', async () => {
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Beauty & Skincare',
    targetLanguage: 'English',
  });
  const now = Date.now();
  const recentIso = new Date(now - 24 * 60 * 60_000).toISOString(); // 24h ago (< 48h cooldown)
  const staleIso = new Date(now - 50 * 60 * 60_000).toISOString(); // 50h ago (> 48h cooldown)

  const db = createFirewallMockSupabase([], [
    {
      handle: 'recently_refreshed_creator',
      median_views: 90_000,
      niche_clusters: ['beauty-skincare'],
      niche_tags: ['beauty-skincare'],
      language: 'en',
      last_reels_pulled_at: recentIso,
      last_synced_at: recentIso,
    },
    {
      handle: 'stale_ready_creator',
      median_views: 110_000,
      niche_clusters: ['beauty-skincare'],
      niche_tags: ['beauty-skincare'],
      language: 'en',
      last_reels_pulled_at: staleIso,
      last_synced_at: staleIso,
    },
  ]);

  const picked = await selectSnowballCreators(db.client, ['beauty-skincare'], 'en', 5, now);
  const handles = picked.map((p) => p.handle);
  assert.ok(!handles.includes('recently_refreshed_creator'), 'Creator refreshed <48h ago must be skipped');
  assert.ok(handles.includes('stale_ready_creator'), 'Stale creator (>48h ago) should be eligible');

  // Lock release verification even if scrapeJsonImpl throws unexpectedly
  await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    explicitPull: true,
    deps: {
      supabase: db.client,
      skipR2Mirror: true,
      scrapeJsonImpl: async () => {
        throw new Error('Simulated upstream transport explosion');
      },
    },
  });
  assert.equal(getNicheScoutGuardStatus(plan).inFlight, false, 'Single-flight lock MUST release in finally');
});

test('4. PostgREST Crash Guard: 600+ excludeIds never pass into .not(shortcode, in, ...) and capSqlExcludeShortcodes caps <= 80', async () => {
  const hugeList = Array.from({ length: 650 }, (_, i) => `EXCLUDE_${i}`);
  const capped = capSqlExcludeShortcodes(hugeList);
  assert.equal(capped.length, MAX_SQL_EXCLUDE_SHORTCODES);
  assert.equal(MAX_SQL_EXCLUDE_SHORTCODES, 80);

  // Feed request with 650 excludeIds filters in Node memory and NEVER emits `.not('shortcode', 'in', ...)`
  const pool = [
    ...Array.from({ length: 15 }, (_, i) => makeReelRow(i + 1)),
  ];
  // Put first 5 reel shortcodes inside the 650-item excludeIds list
  const excludeIdsWithHits = [
    ...hugeList,
    ...pool.slice(0, 5).map((r) => r.shortcode),
  ];
  const db = createFirewallMockSupabase(pool);

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-postgrest-guard',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 10,
      excludeIds: excludeIdsWithHits,
      allowLiveScout: false,
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
    }
  );

  // Verify zero `.not('shortcode', ...)` PostgREST calls were emitted
  const shortcodeNotCalls = db.notCalls.filter((c) => c.col === 'shortcode');
  assert.equal(
    shortcodeNotCalls.length,
    0,
    'Must NEVER pass large excludeShortcodes list into PostgREST .not(shortcode, in, ...)'
  );

  // Verify the 5 excluded shortcodes were filtered cleanly in Node memory
  const returnedCodes = new Set(res.reels.map((r) => r.shortcode));
  for (let i = 0; i < 5; i += 1) {
    assert.ok(!returnedCodes.has(pool[i].shortcode), `Excluded reel ${pool[i].shortcode} leaked`);
  }
  assert.equal(res.reels.length, 10);
});
