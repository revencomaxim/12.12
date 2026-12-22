import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { InMemoryCreditStore } from './creditsService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import { serveVideoRadarV2Feed } from '../src/services/radar/radarFeedRanker.ts';
import { selectSnowballCreators } from '../src/services/radar/radarScoutWorker.ts';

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

const FREE_JWT = 'hdr.vr_paywall_free.sig';
const STARTER_JWT = 'hdr.vr_paywall_starter.sig';
const OWNER_JWT = 'hdr.vr_paywall_owner.sig';

function setupMockJwtVerifier() {
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === FREE_JWT) {
      return {
        uid: 'paywall_free_user',
        id: 'paywall_free_user',
        email: 'free-paywall@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === STARTER_JWT) {
      return {
        uid: 'paywall_starter_user',
        id: 'paywall_starter_user',
        email: 'starter-paywall@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === OWNER_JWT) {
      return {
        uid: 'paywall_owner_user',
        id: 'paywall_owner_user',
        email: 'owner-paywall@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });
}

function makeMockReel(index: number, overrides: Record<string, unknown> = {}) {
  const code = `VRGATE_${String(index).padStart(3, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: `creator_${index}`,
    title: `Retention Storytelling Framework #${index}`,
    caption: `3-second hook breakdown for viral storytelling #${index}`,
    thumb_r2_url: `https://media.youtumax.com/thumbs/${code}.jpg`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 80_000 + index * 1_500,
    likes: 4_200 + index * 80,
    comments: 190 + index * 5,
    outlier_score: 3.4 + (index % 4) * 0.25,
    outlier_basis: 'creator',
    source_type: 'niche_search',
    engagement_rate: 5.5,
    posted_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
    niche_tags: ['storytelling', 'filmmaking'],
    niche_clusters: ['storytelling', 'filmmaking'],
    trend_keywords: ['hooks', 'editing'],
    search_tags: ['rel:88', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    format_source: 'ai_vision',
    format_confidence: 0.94,
    verified_niche: 'filmmaking_content',
    niche_confidence: 0.92,
    is_shock_or_graphic: false,
    is_low_craft: false,
    language: 'en',
    scout_channel: 'open_discovery',
    serve_count: 0,
    last_served_at: null,
    ...overrides,
  };
}

interface MockTrackStore {
  trackedRows: Array<{ user_id: string; creator_handle: string }>;
  creators: Map<string, Record<string, unknown>>;
  reels: Array<Record<string, unknown>>;
}

function createInMemorySupabaseMock(store: MockTrackStore) {
  const applyFilters = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: 'eq' | 'in' | 'overlaps'; col: string; val: unknown }>
  ) =>
    rows.filter((row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val;
        if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
        if (f.op === 'overlaps') {
          const arr = Array.isArray(row[f.col]) ? (row[f.col] as unknown[]) : [];
          return Array.isArray(f.val) && f.val.some((v) => arr.includes(v));
        }
        return true;
      })
    );

  return {
    from: (table: string) => {
      const filters: Array<{ op: 'eq' | 'in' | 'overlaps'; col: string; val: unknown }> = [];
      let limitVal: number | null = null;
      let rangeSlice: [number, number] | null = null;

      const getSourceRows = (): Array<Record<string, unknown>> => {
        if (table === 'user_tracked_channels') return [...store.trackedRows];
        if (table === 'global_creators') return Array.from(store.creators.values());
        if (table === 'global_reels') return [...store.reels];
        return [];
      };

      const executeSelect = () => {
        let rows = applyFilters(getSourceRows(), filters);
        if (rangeSlice) {
          rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1);
        }
        if (typeof limitVal === 'number') {
          rows = rows.slice(0, limitVal);
        }
        return rows;
      };

      const builder: Record<string, any> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push({ op: 'eq', col, val });
          return builder;
        },
        in: (col: string, val: unknown[]) => {
          filters.push({ op: 'in', col, val });
          return builder;
        },
        overlaps: (col: string, val: unknown[]) => {
          filters.push({ op: 'overlaps', col, val });
          return builder;
        },
        not: () => builder,
        or: () => builder,
        gte: () => builder,
        lte: () => builder,
        order: () => builder,
        limit: (n: number) => {
          limitVal = n;
          return builder;
        },
        range: (from: number, to: number) => {
          rangeSlice = [from, to];
          return builder;
        },
        maybeSingle: async () => {
          const rows = executeSelect();
          return { data: rows[0] ?? null, error: null };
        },
        upsert: async (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const items = Array.isArray(payload) ? payload : [payload];
          if (table === 'user_tracked_channels') {
            for (const item of items) {
              const uid = String(item.user_id || '');
              const handle = String(item.creator_handle || '');
              const exists = store.trackedRows.some(
                (r) => r.user_id === uid && r.creator_handle === handle
              );
              if (!exists) store.trackedRows.push({ user_id: uid, creator_handle: handle });
            }
          } else if (table === 'global_creators') {
            for (const item of items) {
              const h = String(item.handle || '');
              if (!h) continue;
              const prev = store.creators.get(h) || {};
              store.creators.set(h, { ...prev, ...item });
            }
          } else if (table === 'global_reels') {
            for (const item of items) {
              const sc = String(item.shortcode || '');
              if (!sc) continue;
              const idx = store.reels.findIndex((r) => r.shortcode === sc);
              if (idx >= 0) store.reels[idx] = { ...store.reels[idx], ...item };
              else store.reels.push({ ...item });
            }
          }
          return { data: items, error: null };
        },
        delete: () => ({
          eq: () => ({
            eq: async () => ({ data: null, error: null }),
          }),
        }),
        then: (
          resolve: (value: { data: Array<Record<string, unknown>>; error: null }) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve({ data: executeSelect(), error: null }).then(resolve, reject),
      };
      return builder;
    },
  } as any;
}

test('Scenario 1 & 2: Free user tampered POST /api/reels/feed returns <=12 cached reels with starterBatchLocked & 0 provider calls, and 5x retries on load-more/batch-more always return 403 PLAN_UPGRADE_REQUIRED', async () => {
  const prevOwners = process.env.OWNER_UNLIMITED_EMAILS;
  process.env.OWNER_UNLIMITED_EMAILS = 'owner-paywall@youtumax.com';
  setupMockJwtVerifier();

  const creditStore = new InMemoryCreditStore();
  let providerCalls = 0;
  let rankerCalls = 0;
  const mockReels = Array.from({ length: 24 }, (_, i) => makeMockReel(i + 1));

  const mockStore: MockTrackStore = {
    trackedRows: [],
    creators: new Map(),
    reels: mockReels,
  };
  const mockSupabase = createInMemorySupabaseMock(mockStore);

  const router = createReelsFeedRouter({
    creditStore,
    getSupabaseClient: () => mockSupabase,
    serveVideoRadarV2FeedImpl: async (params) => {
      rankerCalls += 1;
      if (params.allowLiveScout || params.allowColdStartScout || params.freshPull || params.explicitPull) {
        providerCalls += 1;
      }
      return serveVideoRadarV2Feed(params, {
        supabase: mockSupabase,
        skipFormatBackfill: true,
        skipNicheBackfill: true,
        skipR2Mirror: true,
        runColdScoutImpl: async () => {
          providerCalls += 1;
          throw new Error('Provider must never be invoked for Free tier');
        },
        triggerBackgroundScoutImpl: () => {
          providerCalls += 1;
          return { triggered: false, inFlight: false, onCooldown: false } as any;
        },
      });
    },
  });

  const app = express();
  app.use(express.json());
  app.use(router);
  const srv = await startTestServer(app);

  try {
    // 1. Tampered POST /api/reels/feed payload from Free user
    const tamperedFeedRes = await fetch(`${srv.baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'my_niche',
        primaryNiche: 'Storytelling',
        allowLiveScout: true,
        freshPull: true,
        forceFresh: true,
        explicitPull: true,
        limit: 50,
        batchSize: 50,
        offset: 24,
        page: 5,
      }),
    });
    assert.equal(tamperedFeedRes.status, 200);
    assert.equal(tamperedFeedRes.headers.get('x-credits-deducted'), '0');
    assert.equal(tamperedFeedRes.headers.get('x-plan-tier'), 'free');
    const feedBody = await tamperedFeedRes.json();
    assert.ok(Array.isArray(feedBody.reels));
    assert.equal(feedBody.reels.length, 12, 'Free starter batch must return <= 12 cached reels');
    assert.equal(feedBody.hasMore, false);
    assert.equal(feedBody.liveScoutLocked, true);
    assert.equal(feedBody.starterBatchLocked, true);
    assert.equal(feedBody.planTier, 'free');
    assert.equal(providerCalls, 0);

    // 2. Free user retrying POST /api/reels/load-more & POST /api/reels/batch-more 5x in a row
    const rankerCallsBeforeRetries = rankerCalls;
    for (let i = 1; i <= 5; i += 1) {
      const lmRes = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'my_niche', page: i + 1, allowLiveScout: true, freshPull: true }),
      });
      assert.equal(lmRes.status, 403, `load-more retry #${i} must return 403`);
      const lmBody = await lmRes.json();
      assert.equal(lmBody.error, 'PLAN_UPGRADE_REQUIRED');
      assert.equal(lmBody.code, 'PLAN_UPGRADE_REQUIRED');
      assert.equal(lmBody.requiredPlan, 'starter');

      const bmRes = await fetch(`${srv.baseUrl}/api/reels/batch-more`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'my_niche', freshPull: true, manualTrigger: true }),
      });
      assert.equal(bmRes.status, 403, `batch-more retry #${i} must return 403`);
      const bmBody = await bmRes.json();
      assert.equal(bmBody.error, 'PLAN_UPGRADE_REQUIRED');
      assert.equal(bmBody.code, 'PLAN_UPGRADE_REQUIRED');
      assert.equal(bmBody.requiredPlan, 'starter');
    }

    assert.equal(rankerCalls, rankerCallsBeforeRetries, 'Blocked retries must never reach ranker');
    assert.equal(providerCalls, 0, 'Blocked retries must fire 0 provider calls');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    if (prevOwners === undefined) delete process.env.OWNER_UNLIMITED_EMAILS;
    else process.env.OWNER_UNLIMITED_EMAILS = prevOwners;
    await srv.close();
  }
});

test('Scenario 3: Paid & Owner users retain full multi-page endless 3-tier cache scrolling with 0 passive provider calls', async () => {
  const prevOwners = process.env.OWNER_UNLIMITED_EMAILS;
  process.env.OWNER_UNLIMITED_EMAILS = 'owner-paywall@youtumax.com';
  setupMockJwtVerifier();

  const creditStore = new InMemoryCreditStore();
  await creditStore.applySubscriptionState({
    userId: 'paywall_starter_user',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  let providerCalls = 0;
  const mockReels = Array.from({ length: 30 }, (_, i) => makeMockReel(i + 1));
  const mockSupabase = createInMemorySupabaseMock({
    trackedRows: [],
    creators: new Map(),
    reels: mockReels,
  });

  const router = createReelsFeedRouter({
    creditStore,
    getSupabaseClient: () => mockSupabase,
    serveVideoRadarV2FeedImpl: async (params) =>
      serveVideoRadarV2Feed(params, {
        supabase: mockSupabase,
        skipFormatBackfill: true,
        skipNicheBackfill: true,
        skipR2Mirror: true,
        runColdScoutImpl: async () => {
          providerCalls += 1;
          throw new Error('Passive scroll must not call live providers');
        },
        triggerBackgroundScoutImpl: () => {
          return { triggered: false, inFlight: false, onCooldown: false } as any;
        },
      }),
  });

  const app = express();
  app.use(express.json());
  app.use(router);
  const srv = await startTestServer(app);

  try {
    for (const [label, jwt] of [
      ['starter', STARTER_JWT],
      ['owner', OWNER_JWT],
    ] as const) {
      const shown: string[] = [];
      // Page 1 via POST /api/reels/feed
      const p1Res = await fetch(`${srv.baseUrl}/api/reels/feed`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'my_niche',
          primaryNiche: 'Storytelling',
          page: 1,
          batchSize: 12,
        }),
      });
      assert.equal(p1Res.status, 200, `${label} page 1 must succeed`);
      const p1 = await p1Res.json();
      assert.equal(p1.reels.length, 12);
      assert.equal(p1.hasMore, true, `${label} must keep hasMore=true`);
      assert.equal(p1.starterBatchLocked, undefined, `${label} must not be starter-locked`);
      shown.push(...p1.reels.map((r: any) => r.shortcode));

      // Page 2 & Page 3 via POST /api/reels/load-more (endless 3-tier waterfall)
      for (const page of [2, 3]) {
        const nextRes = await fetch(`${srv.baseUrl}/api/reels/load-more`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tab: 'all',
            scope: 'my_niche',
            primaryNiche: 'Storytelling',
            page,
            batchSize: 12,
            sessionShownShortcodes: shown,
          }),
        });
        assert.equal(nextRes.status, 200, `${label} load-more page ${page} must succeed`);
        const nextBody = await nextRes.json();
        assert.ok(nextBody.reels.length > 0, `${label} page ${page} must deliver more cached reels`);
        shown.push(...nextBody.reels.map((r: any) => r.shortcode));
      }
      assert.ok(shown.length >= 24, `${label} must scroll seamlessly past 12 reels`);
    }
    assert.equal(providerCalls, 0, 'Passive endless cache scrolling must stay at $0 API spend');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    if (prevOwners === undefined) delete process.env.OWNER_UNLIMITED_EMAILS;
    else process.env.OWNER_UNLIMITED_EMAILS = prevOwners;
    await srv.close();
  }
});

test('Scenario 4: + Track enforces Free 0-provider gate, Paid 12h DB cooldown + single-flight lock via ShortVidAPI router, V2 ranker boost (max-1-per-creator), and Phase 1 snowball priority', async () => {
  const prevOwners = process.env.OWNER_UNLIMITED_EMAILS;
  process.env.OWNER_UNLIMITED_EMAILS = 'owner-paywall@youtumax.com';
  setupMockJwtVerifier();

  const creditStore = new InMemoryCreditStore();
  await creditStore.applySubscriptionState({
    userId: 'paywall_starter_user',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 180,
    resetMonthlyCredits: true,
    nextCreditResetAt: new Date('2027-01-15T00:00:00Z'),
  });

  const nowMs = Date.UTC(2026, 11, 22, 12, 0, 0);
  const store: MockTrackStore = {
    trackedRows: [],
    creators: new Map(),
    reels: [
      makeMockReel(901, {
        shortcode: 'CACHED_TRACKED_1',
        creator_handle: 'free_creator_demo',
        views: 120_000,
      }),
    ],
  };
  const mockSupabase = createInMemorySupabaseMock(store);

  const providerCalls: string[] = [];
  const mockFetchImpl: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    providerCalls.push(url);
    // Simulate short latency so concurrent requests collide on the single-flight per-handle lock
    await new Promise((r) => setTimeout(r, 30));
    if (url.includes('/v1/instagram/profile') || url.includes('/profile')) {
      return new Response(
        JSON.stringify({
          data: {
            username: 'paid_creator_demo',
            full_name: 'Paid Creator Demo',
            follower_count: 150_000,
            profile_pic_url: 'https://cdn.example.com/avatar.jpg',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/v1/instagram/user/reels') || url.includes('/reels')) {
      return new Response(
        JSON.stringify({
          data: {
            items: [
              {
                code: 'LIVE_SHORTVID_01',
                play_count: 245_000,
                like_count: 14_200,
                comment_count: 420,
                caption: { text: 'Live pulled storytelling hook from ShortVidAPI' },
                taken_at: Math.floor(nowMs / 1000) - 86400,
                user: { username: 'paid_creator_demo', full_name: 'Paid Creator Demo' },
                image_versions2: { candidates: [{ url: 'https://cdn.example.com/t1.jpg' }] },
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const router = createReelsFeedRouter({
    creditStore,
    getSupabaseClient: () => mockSupabase,
    reelsServiceDeps: {
      supabase: mockSupabase,
      nowMs: () => nowMs,
      fetchImpl: mockFetchImpl,
      mirrorImage: async () => 'https://media.youtumax.com/thumbs/mock.jpg',
      env: {
        SHORTVID_API_KEY: 'test_shortvid_key_only',
      },
    },
  });

  const app = express();
  app.use(express.json());
  app.use(router);
  const srv = await startTestServer(app);

  try {
    // 4A. Free user + Track persists bookmark into user_tracked_channels with 0 provider calls
    const freeTrackRes = await fetch(`${srv.baseUrl}/api/reels/track-channel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${FREE_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: '@free_creator_demo' }),
    });
    assert.equal(freeTrackRes.status, 200);
    const freeTrackBody = await freeTrackRes.json();
    assert.equal(freeTrackBody.fromCache, true);
    assert.equal(freeTrackBody.creditsUsed, 0);
    assert.equal(freeTrackBody.liveSyncSkipped, true);
    assert.equal(freeTrackBody.reason, 'free_tier_cached_only');
    assert.equal(freeTrackBody.reels.length, 1);
    assert.equal(providerCalls.length, 0, 'Free + Track must fire 0 upstream provider calls');
    assert.ok(
      store.trackedRows.some(
        (r) => r.user_id === 'paywall_free_user' && r.creator_handle === 'free_creator_demo'
      ),
      'Free + Track must still persist handle into user_tracked_channels'
    );

    // 4B. Paid user concurrent + Track deduplicates via single-flight per-handle lock and routes via ShortVidAPI
    const [paidA, paidB, paidC] = await Promise.all([
      fetch(`${srv.baseUrl}/api/reels/track-channel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: '@paid_creator_demo' }),
      }),
      fetch(`${srv.baseUrl}/api/reels/track-channel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: '@paid_creator_demo' }),
      }),
      fetch(`${srv.baseUrl}/api/reels/track-channel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: '@paid_creator_demo' }),
      }),
    ]);
    assert.equal(paidA.status, 200);
    assert.equal(paidB.status, 200);
    assert.equal(paidC.status, 200);
    assert.ok(
      providerCalls.some((u) => u.includes('api.shortvidapi.com')),
      'Paid + Track must route through ShortVidAPI provider router'
    );
    const callsAfterFirstSync = providerCalls.length;
    assert.ok(
      callsAfterFirstSync <= 2,
      `Single-flight lock must deduplicate 3 concurrent pulls (got ${callsAfterFirstSync} calls)`
    );
    const savedCreator = store.creators.get('paid_creator_demo');
    assert.ok(savedCreator?.last_reels_pulled_at, 'Paid sync must persist last_reels_pulled_at');

    // 4C. Paid user immediate second + Track hits 12h DB cooldown (0 additional provider calls)
    const cooldownRes = await fetch(`${srv.baseUrl}/api/reels/track-channel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${STARTER_JWT}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: '@paid_creator_demo' }),
    });
    assert.equal(cooldownRes.status, 200);
    const cooldownBody = await cooldownRes.json();
    assert.equal(cooldownBody.fromCache, true);
    assert.equal(cooldownBody.creditsUsed, 0);
    assert.equal(
      providerCalls.length,
      callsAfterFirstSync,
      '12h DB cooldown must prevent repeat provider calls'
    );

    // 4D. V2 Ranker boosts tracked creators while preserving max-1-card-per-creator per batch
    const rankStore: MockTrackStore = {
      trackedRows: [{ user_id: 'rank_user', creator_handle: 'favorite_tracked_creator' }],
      creators: new Map(),
      reels: [
        // 3 reels from the same tracked creator (must be capped to max 1 in batch!)
        makeMockReel(1, {
          shortcode: 'TRACKED_A',
          creator_handle: 'favorite_tracked_creator',
          outlier_score: 3.0,
          views: 70_000,
        }),
        makeMockReel(2, {
          shortcode: 'TRACKED_B',
          creator_handle: 'favorite_tracked_creator',
          outlier_score: 2.9,
          views: 68_000,
        }),
        makeMockReel(3, {
          shortcode: 'TRACKED_C',
          creator_handle: 'favorite_tracked_creator',
          outlier_score: 2.8,
          views: 66_000,
        }),
        // 12 non-tracked creators with slightly higher baseline stats
        ...Array.from({ length: 12 }, (_, idx) =>
          makeMockReel(10 + idx, {
            shortcode: `OTHER_${idx + 1}`,
            creator_handle: `other_creator_${idx + 1}`,
            outlier_score: 3.1,
            views: 72_000,
          })
        ),
      ],
    };
    const rankSupabase = createInMemorySupabaseMock(rankStore);
    const rankedFeed = await serveVideoRadarV2Feed(
      {
        userId: 'rank_user',
        profileId: 'default',
        scope: 'my_niche',
        primaryNiche: 'Storytelling',
        batchSize: 12,
        page: 1,
        allowLiveScout: false,
        allowColdStartScout: false,
      },
      {
        supabase: rankSupabase,
        skipFormatBackfill: true,
        skipNicheBackfill: true,
        skipR2Mirror: true,
        triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: false } as any),
      }
    );
    const trackedInBatch = rankedFeed.reels.filter(
      (r) => r.creator_handle === 'favorite_tracked_creator'
    );
    assert.equal(
      trackedInBatch.length,
      1,
      'Tracked creator must appear in batch AND preserve max-1-card-per-creator diversity'
    );
    const trackedPosition = rankedFeed.reels.findIndex(
      (r) => r.creator_handle === 'favorite_tracked_creator'
    );
    assert.ok(
      trackedPosition >= 0 && trackedPosition < 4,
      `Tracked creator should receive positive affinity boost near top (got slot ${trackedPosition})`
    );

    // 4E. selectSnowballCreators Phase 1 prioritizes stale (>12h) tracked handles and skips fresh (<12h) ones
    const snowballStore: MockTrackStore = {
      trackedRows: [],
      creators: new Map([
        [
          'fresh_tracked_creator',
          {
            handle: 'fresh_tracked_creator',
            median_views: 150_000,
            last_reels_pulled_at: new Date(nowMs - 2 * 60 * 60 * 1000).toISOString(), // 2h ago (fresh!)
          },
        ],
        [
          'stale_tracked_creator',
          {
            handle: 'stale_tracked_creator',
            median_views: 180_000,
            last_reels_pulled_at: new Date(nowMs - 24 * 60 * 60 * 1000).toISOString(), // 24h ago (stale!)
          },
        ],
      ]),
      reels: [],
    };
    const snowballSupabase = createInMemorySupabaseMock(snowballStore);
    const picked = await selectSnowballCreators(
      snowballSupabase,
      ['storytelling'],
      'en',
      3,
      nowMs,
      {
        trackedHandles: ['fresh_tracked_creator', 'stale_tracked_creator'],
      }
    );
    assert.deepEqual(
      picked.map((p) => p.handle),
      ['stale_tracked_creator'],
      'selectSnowballCreators Phase 1 must pick stale (>12h) tracked creator and skip fresh (<12h) tracked creator'
    );
  } finally {
    setSupabaseTokenVerifierForTests(null);
    if (prevOwners === undefined) delete process.env.OWNER_UNLIMITED_EMAILS;
    else process.env.OWNER_UNLIMITED_EMAILS = prevOwners;
    await srv.close();
  }
});
