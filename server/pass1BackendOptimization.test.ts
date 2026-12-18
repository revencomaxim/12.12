import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearReelsServiceCachesForTests,
  fetchFreshFirstVideoRadarFeed,
  loadMoreReelsFromApi,
  runHighViewNicheDiscoveryBatch,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import { createReelsFeedRouter } from '../src/routes/reelsFeedRoutes.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
  verifySupabaseToken,
} from '../src/lib/supabaseAdmin.ts';
import { resolveUserAIContext } from '../src/db/userProfilesRepo.ts';
import {
  AllScrapeCreatorsKeysRateLimitedError,
  resetScrapeCreatorsPoolForTests,
} from './scrapeCreatorsPool.ts';
import {
  MAX_HOOK_BANK_AI_PROMPT_CANDIDATES,
  rankHookBankForBrief,
} from './hookBankRankService.ts';
import {
  executeRoutedGenerateContent,
  getAiProviderDefaultFromEnv,
} from '../src/services/aiRouter.ts';
import { setBoundedMapEntry } from '../src/utils/boundedMap.ts';
import type { CompactHookBankCandidate } from '../src/types/scriptBrief.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeReel(overrides: Partial<GlobalReelRow> & { shortcode: string }): GlobalReelRow {
  return {
    permalink: `https://www.instagram.com/reel/${overrides.shortcode}/`,
    creator_handle: overrides.creator_handle || 'creator_film',
    title:
      overrides.title ||
      'How to light cinematic talking-head videos with one softbox in a tiny studio',
    caption:
      overrides.caption ||
      'Step-by-step filmmaking breakdown showing key light angle, camera exposure, and color contrast for creators.',
    views: overrides.views ?? 180_000,
    likes: overrides.likes ?? 9_500,
    comments: overrides.comments ?? 320,
    engagement_rate: overrides.engagement_rate ?? 5.4,
    outlier_score: overrides.outlier_score ?? 4.2,
    outlier_basis: 'creator_median',
    source_type: 'niche_trend',
    posted_at: overrides.posted_at ?? '2026-12-01T12:00:00.000Z',
    niche_tags: overrides.niche_tags ?? ['cinematic_filmmaking'],
    trend_keywords: overrides.trend_keywords ?? ['cinematic filmmaking'],
    search_tags: overrides.search_tags ?? ['cinematic filmmaking'],
    thumb_r2_url: overrides.thumb_r2_url ?? 'https://cdn.example.r2.dev/thumb.jpg',
    video_r2_url: null,
    transcript: null,
    ai_breakdown: null,
    viral_pattern_mechanics: null,
    vault_saved: false,
    saved_from: null,
    media_unavailable: false,
    updated_at: '2026-12-01T12:00:00.000Z',
    ...overrides,
  } as GlobalReelRow;
}

function makeMockScrapeItem(code: string, title: string, views = 220_000) {
  return {
    code,
    shortcode: code,
    url: `https://www.instagram.com/reel/${code}/`,
    play_count: views,
    view_count: views,
    like_count: Math.round(views * 0.06),
    comment_count: 140,
    taken_at: Math.floor(Date.now() / 1000) - 86_400,
    caption: {
      text: `${title} — complete step-by-step creator workflow breakdown for filmmakers and editors.`,
    },
    user: {
      username: `filmmaker_${code.toLowerCase()}`,
      full_name: 'Alex Studio',
      follower_count: 45_000,
    },
    video_url: `https://video.example.com/${code}.mp4`,
    thumbnail_url: `https://img.example.com/${code}.jpg`,
  };
}

interface RecordedDbQuery {
  table: string;
  selectCols: string;
  limitVal: number | null;
  inFilters: Array<{ col: string; values: unknown[] }>;
  eqFilters: Array<{ col: string; value: unknown }>;
}

function createTrackingMockSupabase(initialReels: GlobalReelRow[] = []) {
  const reelsStore = new Map<string, GlobalReelRow>();
  for (const r of initialReels) {
    reelsStore.set(r.shortcode, { ...r });
  }
  const recordedQueries: RecordedDbQuery[] = [];
  const radarProfilesRead: Array<{ userId: string; filters: Array<{ col: string; value: unknown }> }> = [];

  const createQueryBuilder = (table: string) => {
    const queryRec: RecordedDbQuery = {
      table,
      selectCols: '*',
      limitVal: null,
      inFilters: [],
      eqFilters: [],
    };
    let isUpsert = false;
    let upsertRows: any[] = [];

    const execute = async () => {
      if (isUpsert) {
        if (table === 'global_reels') {
          for (const row of upsertRows) {
            if (row?.shortcode) {
              reelsStore.set(String(row.shortcode), {
                ...(reelsStore.get(String(row.shortcode)) || {}),
                ...row,
              });
            }
          }
          return { data: upsertRows, error: null };
        }
        return { data: upsertRows, error: null };
      }

      recordedQueries.push(queryRec);

      if (table === 'global_reels') {
        let rows = Array.from(reelsStore.values());
        for (const f of queryRec.inFilters) {
          if (f.col === 'shortcode') {
            const set = new Set(f.values.map(String));
            rows = rows.filter((r) => set.has(r.shortcode));
          }
        }
        for (const f of queryRec.eqFilters) {
          if (f.col === 'shortcode') {
            rows = rows.filter((r) => r.shortcode === String(f.value));
          }
        }
        if (typeof queryRec.limitVal === 'number') {
          rows = rows.slice(0, queryRec.limitVal);
        }
        return { data: rows, error: null };
      }

      if (table === 'user_radar_profiles') {
        const uidFilter = queryRec.eqFilters.find((f) => f.col === 'user_id');
        radarProfilesRead.push({
          userId: String(uidFilter?.value || ''),
          filters: [...queryRec.eqFilters],
        });
        return { data: null, error: null };
      }

      return { data: [], error: null };
    };

    const builder: any = {
      select(cols = '*') {
        queryRec.selectCols = String(cols);
        return builder;
      },
      eq(col: string, value: unknown) {
        queryRec.eqFilters.push({ col, value });
        return builder;
      },
      in(col: string, values: unknown[]) {
        queryRec.inFilters.push({ col, values: Array.isArray(values) ? values : [] });
        return builder;
      },
      not() {
        return builder;
      },
      gt() {
        return builder;
      },
      gte() {
        return builder;
      },
      lte() {
        return builder;
      },
      or() {
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        queryRec.limitVal = n;
        return builder;
      },
      maybeSingle() {
        return execute().then((res) => ({
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: res.error,
        }));
      },
      upsert(rows: any) {
        isUpsert = true;
        upsertRows = Array.isArray(rows) ? rows : [rows];
        return builder;
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  };

  return {
    supabase: {
      from(table: string) {
        return createQueryBuilder(table);
      },
    } as unknown as SupabaseClient,
    recordedQueries,
    radarProfilesRead,
    reelsStore,
  };
}

function makeJwtWithExp(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.signature`;
}

function makeMockBrainContext(): CreatorBrainContext {
  return {
    dna: {
      primaryNiche: 'Filmmaking & Video Editing',
      secondaryNiches: ['YouTube Growth'],
      subNiches: ['Lighting', 'Color Grading'],
      targetAudience: 'Solo creators',
      toneOfVoice: 'Direct, tactical, cinematic',
      brandVoices: ['Tactical'],
      coreOffers: 'Filmmaking Masterclass',
      tabooWords: ['synergy'],
      gearFormat: 'Sony A7IV',
      visualVibe: 'Moody studio',
      storytellingStyle: 'Hook -> Proof -> Breakdown',
      audienceTriggers: ['lighting mistakes'],
      creatorMemoryRules: ['Open with visual proof'],
      dislikedFormats: [],
      dislikedStyles: [],
      avoidTerms: [],
      avoidList: [],
    },
    memoryBlock: '',
    promptBlock: 'Filmmaking & Video Editing',
  } as unknown as CreatorBrainContext;
}

test('1. Concurrent users calling loadMoreReelsFromApi simultaneously get isolated lockKeys and separate results', async () => {
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();

  const mockDb = createTrackingMockSupabase([]);
  let liveFetchCount = 0;

  const fetchImpl: typeof fetch = async () => {
    liveFetchCount += 1;
    const callIdx = liveFetchCount;
    await new Promise((r) => setTimeout(r, 40));
    return new Response(
      JSON.stringify({
        reels: [
          makeMockScrapeItem(
            `USER_ISOLATED_${callIdx}_A`,
            `How to light cinematic studio scenes part ${callIdx}`
          ),
          makeMockScrapeItem(
            `USER_ISOLATED_${callIdx}_B`,
            `Camera lens breakdown for solo creators episode ${callIdx}`
          ),
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  const [resA, resB] = await Promise.all([
    loadMoreReelsFromApi(
      {
        userId: 'user_alpha_lock',
        profileId: 'profile_1',
        perspective: 'for_you',
        nicheKey: 'cinematic_filmmaking',
        nicheLabel: 'Cinematic Filmmaking',
        page: 2,
        minViews: 25_000,
        excludeShortcodes: ['ALREADY_SEEN_BY_A'],
        targetLanguage: 'en',
      },
      {
        supabase: mockDb.supabase,
        env: { SCRAPECREATORS_API_KEY: 'test_sc_key_lock' },
        fetchImpl,
        skipBackgroundWorkers: true,
      }
    ),
    loadMoreReelsFromApi(
      {
        userId: 'user_beta_lock',
        profileId: 'profile_1',
        perspective: 'for_you',
        nicheKey: 'cinematic_filmmaking',
        nicheLabel: 'Cinematic Filmmaking',
        page: 2,
        minViews: 25_000,
        excludeShortcodes: ['ALREADY_SEEN_BY_B'],
        targetLanguage: 'en',
      },
      {
        supabase: mockDb.supabase,
        env: { SCRAPECREATORS_API_KEY: 'test_sc_key_lock' },
        fetchImpl,
        skipBackgroundWorkers: true,
      }
    ),
  ]);

  assert.ok(
    liveFetchCount >= 2,
    `Concurrent distinct users must NOT share inFlightLoadMore lock; expected >=2 upstream calls, got ${liveFetchCount}`
  );
  assert.notEqual(
    resA,
    resB,
    'Concurrent distinct users must receive isolated response objects'
  );
});

test('2. ScrapeCreators sync-keys & check-keys routes enforce requireVerifiedAdmin (403 for non-admin & guest)', async () => {
  const prevAdminEmails = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = 'boss@youtumax.com';

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'valid_regular_user_token_1234567890') {
      return {
        uid: 'regular-user-1',
        id: 'regular-user-1',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Unauthenticated / guest request -> 401/403 (must be rejected)
    const unauthSync = await fetch(`${baseUrl}/api/system/scrapecreators/sync-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.ok(
      unauthSync.status === 401 || unauthSync.status === 403,
      `Expected 401/403 for unauthenticated sync-keys, got ${unauthSync.status}`
    );

    const unauthCheck = await fetch(`${baseUrl}/api/system/scrapecreators/check-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.ok(
      unauthCheck.status === 401 || unauthCheck.status === 403,
      `Expected 401/403 for unauthenticated check-keys, got ${unauthCheck.status}`
    );

    const unauthPrune = await fetch(`${baseUrl}/api/system/scrapecreators/prune-dead-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.ok(
      unauthPrune.status === 401 || unauthPrune.status === 403,
      `Expected 401/403 for unauthenticated prune-dead-keys, got ${unauthPrune.status}`
    );

    // Non-admin verified user -> MUST be 403 Forbidden
    const nonAdminSync = await fetch(`${baseUrl}/api/system/scrapecreators/sync-keys`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer valid_regular_user_token_1234567890',
      },
      body: JSON.stringify({}),
    });
    assert.equal(nonAdminSync.status, 403, 'Non-admin user must receive 403 on /sync-keys');

    const nonAdminCheck = await fetch(`${baseUrl}/api/system/scrapecreators/check-keys`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer valid_regular_user_token_1234567890',
      },
      body: JSON.stringify({}),
    });
    assert.equal(nonAdminCheck.status, 403, 'Non-admin user must receive 403 on /check-keys');

    const nonAdminPrune = await fetch(`${baseUrl}/api/system/scrapecreators/prune-dead-keys`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer valid_regular_user_token_1234567890',
      },
      body: JSON.stringify({}),
    });
    assert.equal(nonAdminPrune.status, 403, 'Non-admin user must receive 403 on /prune-dead-keys');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setSupabaseTokenVerifierForTests(null);
    if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prevAdminEmails;
  }
});

test('3. Simulated ScrapeCreators 429 falls back cleanly to unseen DB reels (and throws only when DB is empty)', async () => {
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();

  const unseenDbReels = Array.from({ length: 6 }, (_, i) =>
    makeReel({
      shortcode: `DB_429_FALLBACK_${i + 1}`,
      title: `Cinematic color grading breakdown #${i + 1}`,
      views: 150_000 + i * 10_000,
      niche_tags: ['cinematic_filmmaking'],
    })
  );
  const mockDb = createTrackingMockSupabase(unseenDbReels);
  const rateLimitedFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '30' },
    });

  const fallbackRes = await fetchFreshFirstVideoRadarFeed(
    {
      userId: 'user_429_fallback',
      perspective: 'for_you',
      nicheKey: 'cinematic_filmmaking',
      nicheLabel: 'Cinematic Filmmaking',
      creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
      minViews: 25_000,
      page: 1,
      batchSize: 6,
      excludeIds: [],
    },
    {
      supabase: mockDb.supabase,
      env: { SCRAPECREATORS_API_KEY: 'key_rate_limited_429' },
      fetchImpl: rateLimitedFetch,
      skipBackgroundWorkers: true,
    }
  );

  assert.equal(fallbackRes.rateLimited, true, 'rateLimited flag should be true on 429');
  assert.ok(fallbackRes.keyError, 'keyError warning message should be populated on 429');
  assert.equal(fallbackRes.composition.firstSlotSource, 'db_fallback');
  assert.equal(fallbackRes.reels.length, 6, 'Should serve unseen DB fallback reels instead of blank feed');

  // Now verify 429 with EMPTY DB throws AllScrapeCreatorsKeysRateLimitedError
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();
  const emptyDb = createTrackingMockSupabase([]);
  await assert.rejects(
    () =>
      fetchFreshFirstVideoRadarFeed(
        {
          userId: 'user_429_empty_db',
          perspective: 'for_you',
          nicheKey: 'cinematic_filmmaking',
          nicheLabel: 'Cinematic Filmmaking',
          minViews: 25_000,
          page: 1,
          batchSize: 6,
          excludeIds: [],
        },
        {
          supabase: emptyDb.supabase,
          env: { SCRAPECREATORS_API_KEY: 'key_rate_limited_429_empty' },
          fetchImpl: rateLimitedFetch,
          skipBackgroundWorkers: true,
        }
      ),
    (err: unknown) => err instanceof AllScrapeCreatorsKeysRateLimitedError
  );
});

test('4. loadMoreReelsFromApi forwards profileId, primaryNiche, secondaryNiches, dnaKeywords, and nicheSignature', async () => {
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();

  const mockDb = createTrackingMockSupabase([
    makeReel({
      shortcode: 'DNA_FWD_DB_1',
      title: 'Specialty espresso dialing guide for home baristas',
      caption: 'Dialing espresso extraction ratio and grinder calibration for specialty coffee creators.',
      niche_tags: ['specialty_coffee'],
      trend_keywords: ['espresso', 'barista workflow'],
    }),
  ]);

  const res = await loadMoreReelsFromApi(
    {
      userId: 'user_dna_fwd',
      profileId: 'coffee_profile_2',
      perspective: 'for_you',
      primaryNiche: 'Specialty Coffee',
      secondaryNiches: ['Home Barista'],
      targetAudience: 'Home espresso enthusiasts',
      dnaKeywords: ['espresso', 'barista workflow'],
      nicheSignature: 'sig_coffee_v2',
      page: 2,
      minViews: 25_000,
      targetLanguage: 'en',
    },
    {
      supabase: mockDb.supabase,
      env: { SCRAPECREATORS_API_KEY: 'key_dna_fwd' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            reels: [
              makeMockScrapeItem(
                'DNA_FWD_LIVE_1',
                'Specialty coffee espresso dialing tips for home baristas'
              ),
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        ),
      skipBackgroundWorkers: true,
    }
  );

  assert.ok(res.reels.length >= 1, 'Forwarded DNA load-more should return matching reels');
  // Verify Phase A passed profileId and queryReelsFeed did NOT duplicate user_radar_profiles lookup
  assert.equal(
    mockDb.radarProfilesRead.length,
    1,
    `Expected single user_radar_profiles read (preloaded from Phase A into queryReelsFeed), got ${mockDb.radarProfilesRead.length}`
  );
});

test('5. verifySupabaseToken caches verified tokens (clamped to JWT exp) & resolveUserAIContext skips re-verification', async () => {
  clearSupabaseTokenCacheForTests();
  let verifyCalls = 0;

  setSupabaseTokenVerifierForTests(async () => {
    verifyCalls += 1;
    return {
      uid: 'cached-uid-123',
      id: 'cached-uid-123',
      email: 'creator@youtumax.com',
      email_verified: true,
      is_anonymous: false,
    };
  });

  try {
    const validJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 600);
    const first = await verifySupabaseToken(validJwt);
    const second = await verifySupabaseToken(validJwt);
    assert.equal(first.uid, 'cached-uid-123');
    assert.equal(second.uid, 'cached-uid-123');
    assert.equal(verifyCalls, 1, 'Second verifySupabaseToken call within TTL must hit in-memory SHA-256 cache');

    // Now test resolveUserAIContext with already-verified req.verifiedActor: must NOT invoke verifySupabaseToken again
    const uncachedJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 600) + '_different';
    const fakeReq: any = {
      verifiedActor: {
        kind: 'supabase',
        id: 'pre-verified-uid',
        uid: 'pre-verified-uid',
        isAdmin: false,
      },
      header(name: string) {
        if (name.toLowerCase() === 'authorization') return `Bearer ${uncachedJwt}`;
        return undefined;
      },
      body: {},
    };
    const resolved = await resolveUserAIContext(fakeReq);
    assert.equal(resolved.userUid, 'pre-verified-uid');
    assert.equal(
      verifyCalls,
      1,
      'resolveUserAIContext must reuse req.verifiedActor instead of calling verifySupabaseToken again'
    );

    // Guest actor must also skip verifySupabaseToken completely
    const guestReq: any = {
      verifiedActor: {
        kind: 'guest',
        id: 'guest_abc',
        isAdmin: false,
      },
      header(name: string) {
        if (name.toLowerCase() === 'authorization') return `Bearer ${uncachedJwt}`;
        return undefined;
      },
      body: {},
    };
    await resolveUserAIContext(guestReq);
    assert.equal(verifyCalls, 1, 'Guest requests must never invoke verifySupabaseToken');
  } finally {
    setSupabaseTokenVerifierForTests(null);
    clearSupabaseTokenCacheForTests();
  }
});

test('6. Live discovery dedupe uses targeted .in("shortcode", ...) with ZERO 400-row global_reels pre-scan', async () => {
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();

  const existingInDb = makeReel({
    shortcode: 'ALREADY_IN_DB_CODE',
    niche_tags: ['cinematic_filmmaking'],
  });
  const mockDb = createTrackingMockSupabase([existingInDb]);

  const batch = await runHighViewNicheDiscoveryBatch(
    {
      nicheLabel: 'Cinematic Filmmaking',
      nicheKey: 'cinematic_filmmaking',
      perspective: 'for_you',
      minViews: 25_000,
      excludeAllExistingDbShortcodes: true,
      requireUnseenForNiche: true,
      targetLanguage: 'en',
      userId: 'user_dedupe_check',
    },
    {
      supabase: mockDb.supabase,
      env: { SCRAPECREATORS_API_KEY: 'key_dedupe_check' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            reels: [
              makeMockScrapeItem('ALREADY_IN_DB_CODE', 'Old lighting breakdown already in DB'),
              makeMockScrapeItem('BRAND_NEW_LIVE_CODE', 'Fresh cinematic lens guide for creators'),
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        ),
      skipBackgroundWorkers: true,
    }
  );

  // Confirm ZERO 400-row scans on global_reels
  const fullScans = mockDb.recordedQueries.filter(
    (q) => q.table === 'global_reels' && q.limitVal === 400 && q.inFilters.length === 0
  );
  assert.equal(
    fullScans.length,
    0,
    'runHighViewNicheDiscoveryBatch must NOT perform a 400-row full scan of global_reels'
  );

  // Confirm targeted `.in('shortcode', ...)` was executed instead
  const targetedLookups = mockDb.recordedQueries.filter(
    (q) => q.table === 'global_reels' && q.inFilters.some((f) => f.col === 'shortcode')
  );
  assert.ok(targetedLookups.length >= 1, 'Must deduplicate via targeted .in("shortcode", ...) query');
  assert.equal(batch.excludedAlreadyInDbCount, 1);
  assert.deepEqual(
    batch.reels.map((r) => r.shortcode),
    ['BRAND_NEW_LIVE_CODE']
  );
});

test('7. Hook Bank ranking pre-filters 260 hooks to <= 50 for AI prompt, uses reasoningOverride: "low", and surfaces fallback warning on error', async () => {
  const hooks260: CompactHookBankCandidate[] = Array.from({ length: 260 }, (_, idx) => ({
    id: `hk-${String(idx + 1).padStart(3, '0')}`,
    text:
      idx % 10 === 0
        ? `Stop making this lighting mistake in talking-head videos (#${idx + 1})`
        : `General creator framework opener #${idx + 1}`,
    category: idx % 2 === 0 ? 'Mistake Callout' : 'Blueprint',
    psychologyTag: idx % 3 === 0 ? 'Contrarian' : 'Curiosity',
    isCustom: idx === 0,
  }));

  let capturedPrompt = '';
  let capturedReasoning = '';

  const okRes = await rankHookBankForBrief(
    {
      subject: 'Why over-exposing key lights ruins talking-head skin tones',
      videoGoal: 'Attract / Reach',
      personalProof: 'Side-by-side lighting test on Sony A7IV',
      hooks: hooks260,
      maxResults: 6,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async ({ prompt, reasoningOverride }) => {
        capturedPrompt = prompt;
        capturedReasoning = reasoningOverride;
        return {
          matches: [
            {
              hookId: 'hk-001',
              reason: 'Directly hooks lighting mistakes with concrete talking-head skin tone relevance.',
              fitScore: 97,
            },
          ],
        };
      },
    }
  );

  assert.equal(okRes.ok, true);
  assert.equal(okRes.usedFallback, false);
  assert.equal(okRes.evaluatedCount, 260);
  assert.equal(capturedReasoning, 'low');
  assert.ok(
    (okRes.promptCandidateCount ?? 0) <= MAX_HOOK_BANK_AI_PROMPT_CANDIDATES,
    `Expected promptCandidateCount <= ${MAX_HOOK_BANK_AI_PROMPT_CANDIDATES}, got ${okRes.promptCandidateCount}`
  );
  const promptLines = capturedPrompt.match(/^\[hk-\d+\]/gm) || [];
  assert.ok(
    promptLines.length > 0 && promptLines.length <= 50,
    `Expected <= 50 hook lines in Vertex prompt, got ${promptLines.length}`
  );

  // Verify AI error surfaces explicit warning + fallbackReason
  const errRes = await rankHookBankForBrief(
    {
      subject: 'Lighting breakdown',
      hooks: hooks260,
      maxResults: 5,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async () => {
        throw new Error('Vertex AI timed out after 20s');
      },
    }
  );
  assert.equal(errRes.usedFallback, true);
  assert.ok(errRes.warning && errRes.warning.includes('Vertex AI timed out'));
  assert.equal(errRes.fallbackReason, 'Vertex AI timed out after 20s');
});

test('8. Vertex AI default precedence, AbortController timeout on executeRoutedGenerateContent, and bounded map eviction', async () => {
  // Vertex AI wins by default when Vertex env is ready, even if GEMINI_API_KEY is also set
  const defaultProvider = getAiProviderDefaultFromEnv({
    GEMINI_API_KEY: 'AIza_dummy_studio_key',
    GOOGLE_CLOUD_PROJECT: 'youtumax-prod-project',
    GOOGLE_VERTEX_CREDENTIALS_JSON: JSON.stringify({
      type: 'service_account',
      project_id: 'youtumax-prod-project',
      client_email: 'sa@youtumax-prod-project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
    }),
  });
  assert.equal(defaultProvider, 'vertex_ai');

  // AbortController signal is passed into requestParams.config.abortSignal and aborts on timeout
  let observedSignal: AbortSignal | undefined;
  await assert.rejects(
    () =>
      executeRoutedGenerateContent({
        task: 'questions',
        provider: 'ai_studio',
        byokApiKey: 'AIza_test_key_timeout',
        timeoutMs: 1_000,
        backoffDelayMs: 0,
        params: { contents: 'hello' },
        invokeModelFn: async ({ requestParams }) => {
          observedSignal = requestParams.config?.abortSignal;
          return await new Promise((_resolve, reject) => {
            observedSignal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        },
      }),
    /timed out/i
  );
  assert.ok(observedSignal instanceof AbortSignal, 'Expected AbortSignal passed to SDK config');
  assert.equal(observedSignal?.aborted, true, 'AbortSignal must be aborted when timeout fires');

  // Bounded map eviction cap
  const m = new Map<string, number>();
  for (let i = 0; i < 15; i += 1) {
    setBoundedMapEntry(m, `k${i}`, i, 10);
  }
  assert.equal(m.size, 10);
  assert.equal(m.has('k0'), false);
  assert.equal(m.has('k14'), true);
});
