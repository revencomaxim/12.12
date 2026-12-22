import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { InMemoryCreditStore } from './creditsService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import { serveVideoRadarV2Feed } from '../src/services/radar/radarFeedRanker.ts';

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

const FREE_JWT = 'hdr.vr_free_gate_jwt.sig';
const STARTER_JWT = 'hdr.vr_starter_gate_jwt.sig';
const PRO_JWT = 'hdr.vr_pro_gate_jwt.sig';
const STUDIO_JWT = 'hdr.vr_studio_gate_jwt.sig';
const OWNER_JWT = 'hdr.vr_owner_gate_jwt.sig';

const EXPECTED_LOCKED_MESSAGE =
  'Your Free account includes a 12-video starter batch. Upgrade to Starter (€9.99/mo) for unlimited VideoRadar batches and fresh niche pulls.';

function makeMockReel(index: number, overrides: Record<string, unknown> = {}) {
  return {
    shortcode: `REEL_${String(index).padStart(2, '0')}`,
    permalink: `https://www.instagram.com/reel/REEL_${String(index).padStart(2, '0')}/`,
    creator_handle: `creator_${index}`,
    title: `High-Retention Storytelling Breakdown #${index}`,
    caption: `How to structure your opening 3 seconds for watch time #${index}`,
    thumb_r2_url: `https://cdn.example.com/thumb_${index}.webp`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 55_000 + index * 2_000,
    likes: 2_800 + index * 100,
    comments: 140 + index * 5,
    outlier_score: 3.2 + (index % 5) * 0.4,
    outlier_basis: 'creator_median',
    source_type: 'niche_search',
    engagement_rate: 5.4,
    posted_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
    niche_tags: ['storytelling', 'filmmaking'],
    niche_clusters: ['storytelling', 'filmmaking'],
    trend_keywords: ['hooks', 'editing'],
    search_tags: ['rel:85', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    format_source: 'ai_vision',
    format_confidence: 0.92,
    verified_niche: 'filmmaking_content',
    niche_confidence: 0.9,
    is_shock_or_graphic: false,
    is_low_craft: false,
    language: 'en',
    scout_channel: 'open_discovery',
    serve_count: 0,
    last_served_at: null,
    ...overrides,
  };
}

function setupMockJwtVerifier() {
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === FREE_JWT) {
      return {
        uid: 'gate_user_free',
        id: 'gate_user_free',
        email: 'free-gate@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === STARTER_JWT) {
      return {
        uid: 'gate_user_starter',
        id: 'gate_user_starter',
        email: 'starter-gate@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === PRO_JWT) {
      return {
        uid: 'gate_user_pro',
        id: 'gate_user_pro',
        email: 'pro-gate@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === STUDIO_JWT) {
      return {
        uid: 'gate_user_studio',
        id: 'gate_user_studio',
        email: 'studio-gate@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === OWNER_JWT) {
      return {
        uid: 'gate_user_owner',
        id: 'gate_user_owner',
        email: 'owner-gate@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });
}

test('Free-tier VideoRadar server gate caps feed at <= 12 cached reels and permanently returns 403 PLAN_UPGRADE_REQUIRED on load-more / batch-more retries while preserving paid and owner access', async () => {
  const prevOwners = process.env.OWNER_UNLIMITED_EMAILS;
  process.env.OWNER_UNLIMITED_EMAILS = 'owner-gate@youtumax.com';
  setupMockJwtVerifier();

  const store = new InMemoryCreditStore();
  await store.applySubscriptionState({
    userId: 'gate_user_starter',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });
  await store.applySubscriptionState({
    userId: 'gate_user_pro',
    planTier: 'pro',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 550,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });
  await store.applySubscriptionState({
    userId: 'gate_user_studio',
    planTier: 'studio',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 1400,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  const capturedFeedCalls: Array<Record<string, unknown>> = [];
  let scrapeCreatorsCalls = 0;

  const router = createReelsFeedRouter({
    creditStore: store,
    serveVideoRadarV2FeedImpl: async (params) => {
      capturedFeedCalls.push(params as unknown as Record<string, unknown>);
      if (params.allowLiveScout) {
        scrapeCreatorsCalls += 1;
      }
      const twentyReels = Array.from({ length: 20 }, (_, i) => makeMockReel(i + 1));
      const count = params.starterBatchCap
        ? Math.min(params.starterBatchCap, twentyReels.length)
        : Math.min(params.batchSize ?? 12, twentyReels.length);
      return {
        reels: twentyReels.slice(0, count) as any,
        total: params.starterBatchCap ? count : twentyReels.length,
        hasMore: params.starterBatchCap ? false : true,
        ...(params.starterBatchCap
          ? { starterBatchCap: params.starterBatchCap, liveScoutLocked: true }
          : {}),
        scoutingInProgress: false,
        nextPage: params.starterBatchCap ? 1 : (params.page ?? 1) + 1,
        unseenRemaining: params.starterBatchCap ? 0 : 8,
        feedTierBreakdown: {
          tier1Unseen: count,
          tier2Adjacent: 0,
          tier3Recycled: 0,
        },
        coldStartSeeding: false,
        keysExhausted: false,
        rateLimited: false,
        plan: {
          dnaSignature: 'sig',
          primaryNiche: 'Storytelling',
          nicheClusters: ['storytelling'],
          adjacentClusters: [],
          targetLanguage: 'English',
        },
        taste: {
          active: false,
          signalCount: 0,
          positiveSignalCount: 0,
          memoryEnabled: true,
          tunedEnabled: true,
          tunedMode: 'broad_100',
          personaTarget: 'any',
          personaMatchedCount: 0,
          tasteGuidedCount: 0,
          explorationCount: count,
          topFormats: [],
          topAngles: [],
          topClusters: [],
        },
        likedVideoIds: [],
        timings: {
          dbMs: 5,
          rankMs: 2,
          coldScoutMs: 0,
          totalMs: 7,
          cacheMs: 5,
          searchMs: 0,
          filterMs: 2,
          enrichMs: 0,
          scrapeMs: 0,
          classifyMs: 0,
          mode: params.allowLiveScout ? 'live_parallel' : 'cache_instant',
          wavesRun: 0,
          parallelCalls: 0,
        },
        composition: {
          totalReturned: count,
          creatorMatchCount: 0,
          openDiscoveryCount: count,
          adjacentCraftCount: 0,
          uniqueCreatorsCount: count,
          remainingUnseenBuffer: params.starterBatchCap ? 0 : 8,
          backgroundScoutTriggered: false,
          scoutingInProgress: false,
          scope: 'my_niche',
          activeFormat: 'all',
          nicheClusters: ['storytelling'],
          freshLiveNewCount: params.allowLiveScout ? count : 0,
          dbRecycledCount: params.allowLiveScout ? 0 : count,
          dbRatioPercent: params.allowLiveScout ? 0 : 100,
          excludedSeenCount: 0,
          excludedAlreadyInDbCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          firstSlotSource: params.allowLiveScout ? 'live_new' : 'db_fallback',
          queriesUsed: [],
          feedTierBreakdown: {
            tier1Unseen: count,
            tier2Adjacent: 0,
            tier3Recycled: 0,
          },
        },
      };
    },
  });

  const app = express();
  app.use(express.json());
  app.use(router);

  const srv = await startTestServer(app);
  try {
    // 1. Free POST /api/reels/feed with malicious flags MUST clamp to <= 12, page=1, 0 live calls
    const feedRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'my_niche',
        limit: 50,
        batchSize: 50,
        offset: 12,
        page: 5,
        allowLiveScout: true,
        freshPull: true,
        forceFresh: true,
        manualTrigger: true,
        explicitPull: true,
      }),
    });
    assert.equal(feedRes.status, 200);
    assert.equal(feedRes.headers.get('x-credits-deducted'), '0');
    assert.equal(feedRes.headers.get('x-plan-tier'), 'free');
    const feedBody = await feedRes.json();
    assert.ok(feedBody.reels.length <= 12, 'Free starter batch must be <= 12 reels');
    assert.equal(feedBody.hasMore, false);
    assert.equal(feedBody.liveScoutLocked, true);
    assert.equal(feedBody.starterBatchCap, 12);
    assert.equal(feedBody.scoutingInProgress, false);
    assert.equal(capturedFeedCalls[0].allowLiveScout, false);
    assert.equal(capturedFeedCalls[0].allowColdStartScout, false);
    assert.equal(capturedFeedCalls[0].page, 1);
    assert.equal(capturedFeedCalls[0].batchSize, 12);
    assert.equal(capturedFeedCalls[0].starterBatchCap, 12);
    assert.equal(capturedFeedCalls[0].allowGeneralEnglishFallback, true);
    assert.equal(scrapeCreatorsCalls, 0);

    // 2. Free POST /api/reels/load-more ALWAYS returns 403 PLAN_UPGRADE_REQUIRED (even on 10 retries!)
    const callsBeforeBlocked = capturedFeedCalls.length;
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const res = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tab: 'all',
          scope: 'my_niche',
          page: attempt + 1,
          allowLiveScout: attempt % 2 === 0,
          freshPull: attempt % 3 === 0,
        }),
      });
      assert.equal(res.status, 403, `load-more attempt ${attempt} must be 403`);
      assert.deepEqual(await res.json(), {
        error: 'PLAN_UPGRADE_REQUIRED',
        code: 'PLAN_UPGRADE_REQUIRED',
        requiredPlan: 'starter',
        feature: 'videoradar_fresh_pulls',
        message: EXPECTED_LOCKED_MESSAGE,
      });
    }

    // 3. Free POST /api/reels/batch-more ALWAYS returns 403 PLAN_UPGRADE_REQUIRED (even on 10 retries!)
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const res = await fetch(`${srv.baseUrl}/api/reels/batch-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'my_niche', freshPull: true, manualTrigger: true }),
      });
      assert.equal(res.status, 403, `batch-more attempt ${attempt} must be 403`);
      assert.deepEqual(await res.json(), {
        error: 'PLAN_UPGRADE_REQUIRED',
        code: 'PLAN_UPGRADE_REQUIRED',
        requiredPlan: 'starter',
        feature: 'videoradar_fresh_pulls',
        message: EXPECTED_LOCKED_MESSAGE,
      });
    }

    // Blocked routes must NEVER invoke feed ranker or ScrapeCreators
    assert.equal(capturedFeedCalls.length, callsBeforeBlocked);
    assert.equal(scrapeCreatorsCalls, 0);

    // 4. Paid tiers (starter, pro, studio) & Owner still paginate and trigger live fresh pulls normally
    for (const [label, jwt] of [
      ['starter', STARTER_JWT],
      ['pro', PRO_JWT],
      ['studio', STUDIO_JWT],
      ['owner', OWNER_JWT],
    ] as const) {
      const lmRes = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tab: 'all', scope: 'my_niche', page: 2, batchSize: 12 }),
      });
      assert.equal(lmRes.status, 200, `${label} must paginate via load-more`);
      const lmBody = await lmRes.json();
      assert.equal(lmBody.hasMore, true, `${label} load-more must keep hasMore=true`);
      assert.equal(lmBody.liveScoutLocked, undefined, `${label} must not be locked`);

      const bmRes = await fetch(`${srv.baseUrl}/api/reels/batch-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'my_niche', batchSize: 12, freshPull: true }),
      });
      assert.equal(bmRes.status, 200, `${label} must run live fresh pulls via batch-more`);
    }
    assert.equal(scrapeCreatorsCalls, 4, 'Starter, Pro, Studio, and Owner batch-more calls must proceed');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    if (prevOwners === undefined) delete process.env.OWNER_UNLIMITED_EMAILS;
    else process.env.OWNER_UNLIMITED_EMAILS = prevOwners;
    await srv.close();
  }
});

test('serveVideoRadarV2Feed starterBatchCap tops up sparse Free niches from cached English global_reels with 0 cold-scout calls', async () => {
  let coldScoutCalls = 0;
  let bgScoutCalls = 0;
  const generalEnglishRows = Array.from({ length: 14 }, (_, i) =>
    makeMockReel(100 + i, {
      niche_tags: ['productivity'],
      niche_clusters: ['productivity'],
      verified_niche: 'business_growth',
    })
  );

  // Minimal Supabase mock returning 0 rows for niche-specific queries, and 14 English cached rows for fallback query
  const makeQuery = (isFallback: boolean) => {
    const q: Record<string, any> = {
      select: () => q,
      overlaps: () => makeQuery(false),
      in: () => makeQuery(false),
      or: () => q,
      not: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      range: async () => ({ data: [], error: null }),
      limit: async () => ({ data: isFallback ? generalEnglishRows : [], error: null }),
      upsert: async () => ({ data: null, error: null }),
    };
    return q;
  };
  const mockSupabase = {
    from: (table: string) => {
      if (table === 'global_reels') return makeQuery(true);
      return makeQuery(false);
    },
  } as any;

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'free_sparse_niche_user',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Rare Underwater Pottery',
      batchSize: 12,
      page: 4,
      allowLiveScout: true,
      allowColdStartScout: true,
      freshPull: true,
      starterBatchCap: 12,
      allowGeneralEnglishFallback: true,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      runColdScoutImpl: async () => {
        coldScoutCalls += 1;
        throw new Error('ScrapeCreators MUST NEVER be called for Free starter batch');
      },
      triggerBackgroundScoutImpl: () => {
        bgScoutCalls += 1;
        return { triggered: false, inFlight: false, onCooldown: false } as any;
      },
    }
  );

  assert.equal(coldScoutCalls, 0);
  assert.equal(bgScoutCalls, 0);
  assert.equal(result.hasMore, false);
  assert.equal(result.scoutingInProgress, false);
  assert.equal(result.starterBatchCap, 12);
  assert.equal(result.liveScoutLocked, true);
  assert.equal(result.reels.length, 12);
});
