import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  computeRadarOutlierBoost,
  serveVideoRadarV2Feed,
  type RadarScoutReelRow,
} from '../src/services/radar/index.ts';
import { InMemoryCreditStore } from './creditsService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';

function resetAllRadarState(): void {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
}

function makeFilmReel(index: number, overrides: Partial<RadarScoutReelRow> = {}): RadarScoutReelRow {
  const code = overrides.shortcode || `EW_${String(index).padStart(2, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: `film_creator_${index}`,
    title: `Cinematic Filmmaking Lighting Breakdown #${index}`,
    caption: `Practical filmmaking lighting and camera framing breakdown for creators #${index}`,
    thumb_r2_url: `https://cdn.example.com/${code}.webp`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 55_000 + index * 1_200,
    likes: 2_900 + index * 60,
    comments: 110 + index * 3,
    outlier_score: 2.4,
    outlier_basis: 'creator',
    source_type: 'niche_trend',
    engagement_rate: 5.4,
    posted_at: new Date(Date.now() - ((index % 20) + 1) * 86_400_000).toISOString(),
    niche_tags: ['cinematic-filmmaking', 'filmmaking', 'cinematography'],
    niche_clusters: ['cinematic-filmmaking', 'solo-filmmaking'],
    trend_keywords: ['filmmaking', 'lighting', 'camera'],
    search_tags: ['rel:90', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    video_format_secondary: null,
    format_source: 'ai_vision',
    format_confidence: 0.94,
    verified_niche: 'filmmaking',
    niche_confidence: 0.92,
    language: 'en',
    is_low_craft: false,
    is_shock_or_graphic: false,
    last_stats_refresh_at: new Date().toISOString(),
    vault_saved: false,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

interface MockDbOptions {
  reels: RadarScoutReelRow[];
  seenRows?: Array<{ user_id: string; video_id: string; seen_at: string }>;
  feedbackRows?: Array<{
    user_id: string;
    profile_id: string;
    video_id: string;
    signal: string;
    reel_metadata?: Record<string, unknown>;
    created_at?: string;
  }>;
}

function createWaterfallMockSupabase(opts: MockDbOptions): SupabaseClient {
  const seenRows = [...(opts.seenRows || [])];
  const feedbackRows = [...(opts.feedbackRows || [])];

  const makeChain = (table: string) => {
    let filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = false;

    const applyQuery = (rows: Array<Record<string, unknown>>) => {
      let out = rows.filter((r) => filters.every((fn) => fn(r)));
      if (orderCol) {
        const col = orderCol;
        out = [...out].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;
          const cmp =
            typeof av === 'number' && typeof bv === 'number'
              ? av - bv
              : String(av).localeCompare(String(bv));
          return orderAsc ? cmp : -cmp;
        });
      }
      return out;
    };

    const resolveRows = (sliceStart = 0, sliceEnd?: number) => {
      if (table === 'global_reels') {
        const matched = applyQuery(opts.reels as unknown as Array<Record<string, unknown>>);
        return {
          data: sliceEnd !== undefined ? matched.slice(sliceStart, sliceEnd) : matched.slice(sliceStart),
          error: null,
        };
      }
      if (table === 'user_seen_videos') {
        const matched = applyQuery(seenRows as unknown as Array<Record<string, unknown>>);
        return {
          data: sliceEnd !== undefined ? matched.slice(sliceStart, sliceEnd) : matched.slice(sliceStart),
          error: null,
        };
      }
      if (table === 'user_radar_feedback') {
        const matched = applyQuery(feedbackRows as unknown as Array<Record<string, unknown>>);
        return {
          data: sliceEnd !== undefined ? matched.slice(sliceStart, sliceEnd) : matched.slice(sliceStart),
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const q: Record<string, unknown> = {
      select: () => q,
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => String(v).toLowerCase()));
        filters.push((row) => {
          const arr = Array.isArray(row[col]) ? (row[col] as string[]) : [];
          return arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return q;
      },
      in: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => String(v).toLowerCase()));
        filters.push((row) => want.has(String(row[col] ?? '').toLowerCase()));
        return q;
      },
      eq: (col: string, val: unknown) => {
        filters.push((row) => row[col] === val);
        return q;
      },
      gte: (col: string, val: unknown) => {
        filters.push((row) => {
          const rv = row[col];
          if (typeof val === 'number') return Number(rv ?? 0) >= val;
          return String(rv ?? '') >= String(val ?? '');
        });
        return q;
      },
      not: (col: string, op: string, val: unknown) => {
        if (op === 'is' && val === true) {
          filters.push((row) => row[col] !== true);
        }
        return q;
      },
      or: () => q,
      order: (col: string, orderOpts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = Boolean(orderOpts?.ascending);
        return q;
      },
      limit: async (n: number) => resolveRows(0, n),
      range: async (from: number, to: number) => resolveRows(from, to + 1),
      maybeSingle: async () => {
        const res = resolveRows(0, 1);
        return { data: res.data[0] ?? null, error: null };
      },
      upsert: async () => ({ data: null, error: null }),
      update: () => ({ eq: async () => ({ data: null, error: null }) }),
    };
    return q;
  };

  return {
    from: (table: string) => makeChain(table),
  } as unknown as SupabaseClient;
}

test('1. 100%-seen account receives 3 full 12-card pages (36 unique reels) via Tier 3 soft-recycled vault with 0 duplicates, 0 hidden reels, and 0 live scrape calls', async () => {
  resetAllRadarState();

  const userId = 'owner_100pct_seen';
  const baseTs = Date.parse('2026-01-01T00:00:00.000Z');
  const nicheReels = Array.from({ length: 40 }, (_, i) =>
    makeFilmReel(i + 1, {
      outlier_score: 2.0 + ((i % 5) * 0.3),
    })
  );
  const hiddenReels = [
    makeFilmReel(91, { shortcode: 'EW_HIDDEN_1', outlier_score: 8.5 }),
    makeFilmReel(92, { shortcode: 'EW_HIDDEN_2', outlier_score: 7.9 }),
  ];

  // Mark 100% of all 42 reels as already seen in `user_seen_videos` (EW_01 oldest -> EW_40 newest)
  const seenRows = [...nicheReels, ...hiddenReels].map((r, idx) => ({
    user_id: userId,
    video_id: r.shortcode.toLowerCase(),
    seen_at: new Date(baseTs + idx * 60_000).toISOString(),
  }));

  // Explicitly hide EW_HIDDEN_1 & EW_HIDDEN_2 via `less_like_this`
  const feedbackRows = hiddenReels.map((r) => ({
    user_id: userId,
    profile_id: 'default',
    video_id: r.shortcode,
    signal: 'less_like_this',
    reel_metadata: { title: r.title, creator_handle: r.creator_handle },
    created_at: new Date(baseTs + 999_999).toISOString(),
  }));

  const supabase = createWaterfallMockSupabase({
    reels: [...nicheReels, ...hiddenReels],
    seenRows,
    feedbackRows,
  });

  let liveColdCalls = 0;
  let liveBgCalls = 0;
  const deps = {
    supabase,
    skipFormatBackfill: true,
    skipNicheBackfill: true,
    skipR2Mirror: true,
    runColdScoutImpl: async () => {
      liveColdCalls += 1;
      throw new Error('Passive endless scroll MUST NOT trigger cold live scrape');
    },
    triggerBackgroundScoutImpl: () => {
      liveBgCalls += 1;
      return { triggered: false, inFlight: false, onCooldown: false, guardKey: 'noop', promise: null };
    },
  };

  const sessionShown: string[] = [];
  const allSeenCodesInSession = new Set<string>();

  for (let page = 1; page <= 3; page += 1) {
    const res = await serveVideoRadarV2Feed(
      {
        userId,
        profileId: 'default',
        scope: 'my_niche',
        primaryNiche: 'Cinematic Filmmaking',
        targetLanguage: 'English',
        batchSize: 12,
        page,
        sessionShownShortcodes: [...sessionShown],
        deferSeenTracking: true,
        allowLiveScout: false,
        allowColdStartScout: false,
      },
      deps
    );

    assert.equal(res.reels.length, 12, `Page ${page} must deliver a full 12-card batch`);
    assert.equal(res.hasMore, true, `Page ${page} must report hasMore=true while vault reels remain`);
    assert.equal(res.feedTierBreakdown.tier1Unseen, 0);
    assert.equal(res.feedTierBreakdown.tier3Recycled, 12);

    for (const r of res.reels) {
      assert.equal(
        allSeenCodesInSession.has(r.shortcode),
        false,
        `Duplicate shortcode ${r.shortcode} leaked on Page ${page}`
      );
      assert.notEqual(r.shortcode, 'EW_HIDDEN_1', 'Explicitly hidden reel must NEVER resurface');
      assert.notEqual(r.shortcode, 'EW_HIDDEN_2', 'Explicitly hidden reel must NEVER resurface');
      allSeenCodesInSession.add(r.shortcode);
      sessionShown.push(r.shortcode);
    }
  }

  assert.equal(allSeenCodesInSession.size, 36, 'Pages 1-3 must deliver 36 unique cards');
  // Oldest-seen reels (EW_01..EW_12) must recycle on Page 1 ahead of newest-seen reels (EW_37..EW_40)
  assert.ok(sessionShown.slice(0, 12).includes('EW_01'), 'Oldest-seen reel EW_01 must appear in Page 1');
  assert.ok(!sessionShown.slice(0, 12).includes('EW_40'), 'Newest-seen reel EW_40 must wait for later pages');

  // Page 4 delivers the remaining 4 reels and honestly marks hasMore=false once 40/40 are rendered
  const page4 = await serveVideoRadarV2Feed(
    {
      userId,
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking',
      targetLanguage: 'English',
      batchSize: 12,
      page: 4,
      sessionShownShortcodes: [...sessionShown],
      deferSeenTracking: true,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    deps
  );
  assert.equal(page4.reels.length, 4, 'Page 4 must deliver final 4 remaining vault reels');
  assert.equal(page4.hasMore, false, 'Once 40/40 eligible vault reels are rendered, hasMore=false');
  assert.equal(liveColdCalls, 0, 'Zero cold live scrapes allowed during passive scroll');
  assert.equal(liveBgCalls, 0, 'Zero background live scrapes allowed during passive scroll');
});

test('2. Strict Tier 1 > Tier 2 > Tier 3 priority and <0.5x underperformers never crowd out >=1.5x reels', async () => {
  resetAllRadarState();

  // Direct ranking boost assertion: <0.5x receives steep negative penalty vs >=1.5x
  assert.ok(
    computeRadarOutlierBoost(0.3, 50_000) <= -60,
    'Outlier < 0.5x must receive strong negative penalty'
  );
  assert.ok(
    computeRadarOutlierBoost(1.6, 50_000) > 0,
    'Outlier >= 1.5x must receive positive boost'
  );

  const userId = 'owner_tier_priority';
  const baseTs = Date.parse('2026-01-01T00:00:00.000Z');

  const tier1Rows = Array.from({ length: 4 }, (_, i) =>
    makeFilmReel(i + 1, {
      shortcode: `T1_UNSEEN_${i + 1}`,
      creator_handle: `t1_creator_${i + 1}`,
      outlier_score: 2.2,
    })
  );

  const tier2Rows = Array.from({ length: 4 }, (_, i) =>
    makeFilmReel(20 + i, {
      shortcode: `T2_ADJ_${i + 1}`,
      creator_handle: `t2_creator_${i + 1}`,
      title: `Audience Retention & Creator Packaging Breakdown #${i + 1}`,
      caption: `How top creators structure retention hooks and channel growth strategy #${i + 1}`,
      niche_tags: ['creator-education', 'creator-growth'],
      niche_clusters: ['creator-education'],
      trend_keywords: ['creator growth', 'retention hooks', 'packaging'],
      verified_niche: 'creator_growth',
      outlier_score: 2.5,
    })
  );

  const tier3GoodRows = Array.from({ length: 4 }, (_, i) =>
    makeFilmReel(40 + i, {
      shortcode: `T3_GOOD_${i + 1}`,
      creator_handle: `t3_good_creator_${i + 1}`,
      outlier_score: 1.8 + i * 0.2,
    })
  );

  // Even with OLDER seen_at timestamps, <0.5x junk reels MUST rank behind >=1.5x reels
  const tier3JunkRows = Array.from({ length: 3 }, (_, i) =>
    makeFilmReel(60 + i, {
      shortcode: `T3_JUNK_${i + 1}`,
      creator_handle: `t3_junk_creator_${i + 1}`,
      outlier_score: 0.3,
    })
  );

  const seenRows = [
    ...tier3JunkRows.map((r, i) => ({
      user_id: userId,
      video_id: r.shortcode.toLowerCase(),
      seen_at: new Date(baseTs + i * 1_000).toISOString(), // oldest timestamps
    })),
    ...tier3GoodRows.map((r, i) => ({
      user_id: userId,
      video_id: r.shortcode.toLowerCase(),
      seen_at: new Date(baseTs + 100_000 + i * 1_000).toISOString(), // newer timestamps
    })),
  ];

  const supabase = createWaterfallMockSupabase({
    reels: [...tier1Rows, ...tier2Rows, ...tier3GoodRows, ...tier3JunkRows],
    seenRows,
  });

  const res = await serveVideoRadarV2Feed(
    {
      userId,
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking',
      targetLanguage: 'English',
      batchSize: 12,
      page: 1,
      deferSeenTracking: true,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
    }
  );

  assert.equal(res.reels.length, 12);
  assert.deepEqual(res.feedTierBreakdown, {
    tier1Unseen: 4,
    tier2Adjacent: 4,
    tier3Recycled: 4,
  });

  const codes = res.reels.map((r) => r.shortcode);
  assert.ok(
    codes.slice(0, 4).every((c) => c.startsWith('T1_UNSEEN_')),
    `Slots 0..3 must be Tier 1 unseen, got: ${codes.slice(0, 4).join(', ')}`
  );
  assert.ok(
    codes.slice(4, 8).every((c) => c.startsWith('T2_ADJ_')),
    `Slots 4..7 must be Tier 2 adjacent unseen, got: ${codes.slice(4, 8).join(', ')}`
  );
  assert.ok(
    codes.slice(8, 12).every((c) => c.startsWith('T3_GOOD_')),
    `Slots 8..11 must be >=1.5x Tier 3 recycled (zero <0.5x junk), got: ${codes.slice(8, 12).join(', ')}`
  );
  assert.equal(
    codes.some((c) => c.startsWith('T3_JUNK_')),
    false,
    '<0.5x underperformers must NEVER crowd out >=1.5x reels'
  );
});

test('3. Free-tier remains strictly capped at 12 starter reels and receives 403 PLAN_UPGRADE_REQUIRED on /api/reels/load-more', async () => {
  resetAllRadarState();

  const fortyReels = Array.from({ length: 40 }, (_, i) => makeFilmReel(i + 1));
  const supabase = createWaterfallMockSupabase({ reels: fortyReels });

  let liveScrapeCalls = 0;
  const freeFeed = await serveVideoRadarV2Feed(
    {
      userId: 'free_user_lock_test',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking',
      targetLanguage: 'English',
      batchSize: 12,
      page: 1,
      starterBatchCap: 12,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      runColdScoutImpl: async () => {
        liveScrapeCalls += 1;
        throw new Error('Free tier must NEVER trigger live scrape');
      },
    }
  );

  assert.equal(freeFeed.reels.length, 12);
  assert.equal(freeFeed.hasMore, false);
  assert.equal(freeFeed.starterBatchCap, 12);
  assert.equal(freeFeed.liveScoutLocked, true);
  assert.equal(liveScrapeCalls, 0);

  // HTTP route guard verification: POST /api/reels/load-more -> 403 PLAN_UPGRADE_REQUIRED for Free user
  const creditStore = new InMemoryCreditStore();
  const freeJwt = 'hdr.endless_waterfall_free_jwt.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === freeJwt) {
      return {
        uid: 'free_user_lock_test',
        id: 'free_user_lock_test',
        email: 'free-tester@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const app = express();
  app.use(express.json());
  app.use(
    createReelsFeedRouter({
      getSupabaseClient: () => supabase,
      creditStore,
    })
  );

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/reels/load-more`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freeJwt}`,
      },
      body: JSON.stringify({
        tab: 'all',
        scope: 'my_niche',
        page: 2,
        batchSize: 12,
        sessionShownShortcodes: freeFeed.reels.map((r) => r.shortcode),
      }),
    });
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(res.status, 403, 'Free user POST /api/reels/load-more must return HTTP 403');
    assert.equal(body.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(body.requiredPlan, 'starter');
    assert.equal(liveScrapeCalls, 0);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    server.close();
  }
});
