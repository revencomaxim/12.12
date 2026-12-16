import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AllScrapeCreatorsKeysExhaustedError,
  ScrapeCreatorsKeyPool,
} from '../scrapeCreatorsPool.ts';
import {
  CACHE_INSTANT_MIN_REELS,
  BACKGROUND_PREWARM_THRESHOLD,
  clearReelsServiceCachesForTests,
  loadMoreReelsFromApi,
  runHighViewNicheDiscoveryBatch,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type NicheSyncLogRow,
  type UserRadarProfileRow,
} from '../../src/services/reelsDatabaseService.ts';

function createLatencyMockSupabase(initial?: {
  reels?: GlobalReelRow[];
  nicheLogs?: NicheSyncLogRow[];
  radarProfiles?: UserRadarProfileRow[];
}) {
  const creators = new Map<string, GlobalCreatorRow>();
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const nicheLogs = new Map<string, NicheSyncLogRow>(
    (initial?.nicheLogs || []).map((l) => [l.niche_key, { ...l }])
  );
  const radarProfiles = new Map<string, UserRadarProfileRow>(
    (initial?.radarProfiles || []).map((p) => [p.user_id, { ...p }])
  );
  const upsertBatchSizes: number[] = [];

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;

      const getRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_creators') return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'global_reels') return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'niche_sync_log') return Array.from(nicheLogs.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'user_radar_profiles') return Array.from(radarProfiles.values()) as unknown as Array<Record<string, unknown>>;
        return [];
      };

      const executeSelect = () => {
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows = [...rows].sort((a, b) => {
            const av = Number(a[col] ?? -1);
            const bv = Number(b[col] ?? -1);
            return ascending ? av - bv : bv - av;
          });
        }
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return rows;
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        gt(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? -Infinity) > Number(val));
          return builder;
        },
        gte(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? -Infinity) >= Number(val));
          return builder;
        },
        lte(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? Infinity) <= Number(val));
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          } else if (op === 'eq') {
            filters.push((r) => r[col] !== val);
          }
          return builder;
        },
        or() {
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderBy = { col, ascending: opts?.ascending !== false };
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        async maybeSingle() {
          return { data: executeSelect()[0] ?? null, error: null };
        },
        then(resolve: (value: { data: unknown; error: null }) => void) {
          resolve({ data: executeSelect(), error: null });
        },
        async upsert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const list = Array.isArray(payload) ? payload : [payload];
          if (table === 'global_reels') {
            upsertBatchSizes.push(list.length);
          }
          for (const item of list) {
            if (table === 'global_creators') {
              const row = item as unknown as GlobalCreatorRow;
              creators.set(row.handle, { ...row });
            } else if (table === 'global_reels') {
              const row = item as unknown as GlobalReelRow;
              reels.set(row.shortcode, { ...row });
            } else if (table === 'niche_sync_log') {
              const row = item as unknown as NicheSyncLogRow;
              nicheLogs.set(row.niche_key, { ...row });
            }
          }
          return { data: list, error: null };
        },
      };
      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    reels,
    nicheLogs,
    upsertBatchSizes,
  };
}

function makeFakeSearchReelsPayload(prefix: string, count: number, captionTopic = 'filmmaking tips') {
  return {
    reels: Array.from({ length: count }, (_, idx) => {
      const code = `${prefix}${String(idx + 1).padStart(4, '0')}`;
      return {
        code,
        media_type: 2,
        product_type: 'clips',
        video_play_count: 140_000 + idx * 25_000,
        like_count: 8_500 + idx * 400,
        comment_count: 320 + idx * 15,
        taken_at: Math.floor(Date.now() / 1000) - (idx + 1) * 86_400,
        caption: {
          text: `Here is how I broke down ${captionTopic} step by step #${idx + 1} for creators who want real results.`,
        },
        display_url: `https://scontent.cdninstagram.com/v/${code}.jpg`,
        image_versions2: {
          candidates: [{ url: `https://scontent.cdninstagram.com/v/${code}.jpg` }],
        },
        video_url: `https://scontent.cdninstagram.com/v/${code}.mp4`,
        user: {
          username: `${prefix.toLowerCase()}_creator_${idx + 1}`,
          full_name: `Creator ${prefix} ${idx + 1}`,
          pk: String(900_000 + idx),
        },
      };
    }),
  };
}

function makeSeededReel(shortcode: string, idx: number): GlobalReelRow {
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: `seed_creator_${idx}`,
    title: `3 studio lighting secrets for sharp talking head videos #${idx}`,
    caption: `Here are 3 studio lighting secrets for sharp talking head videos #${idx} using one softbox.`,
    thumb_r2_url: `https://pub-test.r2.dev/thumbs/${shortcode}.jpg`,
    video_r2_url: null,
    video_cached: false,
    views: 180_000 + idx * 15_000,
    likes: 9_200 + idx * 300,
    comments: 280 + idx * 10,
    outlier_score: 3.4,
    engagement_rate: 5.2,
    posted_at: new Date(Date.now() - (idx + 1) * 86_400_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['filmmaking', 'discover_cross_niche'],
    trend_keywords: ['lighting tips'],
    transcript: null,
    ai_breakdown: null,
  };
}

describe('VideoRadar Latency Optimization & Parallel Wave Engine', () => {
  it('1. Parallel Wave 1 executes 3 queries concurrently (<450ms vs >=600ms sequential) and toggles cache_max_age=7d vs freshPull', async () => {
    clearReelsServiceCachesForTests();
    const mock = createLatencyMockSupabase();
    const seenUrlsNormal: string[] = [];
    let callCounter = 0;

    const fakeFetchNormal: typeof fetch = async (input) => {
      const url = String(input);
      seenUrlsNormal.push(url);
      const myIdx = ++callCounter;
      await new Promise((resolve) => setTimeout(resolve, 200));
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload(`PW${myIdx}`, 6, 'cinematic camera lighting setup')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const startMs = performance.now();
    const batchNormal = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'filmmaking',
        perspective: 'for_you',
        minViews: 25_000,
        maxApiCalls: 5,
        freshPull: false,
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetchNormal,
        env: { SCRAPECREATORS_API_KEY: 'test_key_parallel' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );
    const elapsedMs = performance.now() - startMs;

    assert.ok(
      elapsedMs < 450,
      `Expected 3 parallel 200ms queries to complete in <450ms (vs >=600ms sequential), got ${Math.round(elapsedMs)}ms`
    );
    assert.ok(batchNormal.timings, 'Expected timings object on batchNormal');
    assert.equal(batchNormal.timings.wavesRun, 1);
    assert.equal(batchNormal.timings.parallelCalls, 3);
    assert.equal(batchNormal.timings.mode, 'live_parallel');
    assert.ok(batchNormal.timings.classifyMs < 40, `Expected deterministic classifyMs < 40ms (cold JIT), got ${batchNormal.timings.classifyMs}ms`);
    assert.ok(batchNormal.reels.length >= 10, `Expected >= 10 reels returned, got ${batchNormal.reels.length}`);
    assert.ok(
      seenUrlsNormal.length === 3 && seenUrlsNormal.every((u) => u.includes('cache_max_age=7d')),
      `Expected all non-forced ScrapeCreators URLs to include cache_max_age=7d, got: ${seenUrlsNormal.join(', ')}`
    );
    assert.ok(
      mock.upsertBatchSizes.some((size) => size >= 10),
      `Expected bulk Supabase upsert (>= 10 rows in one batch), got batch sizes: ${mock.upsertBatchSizes.join(',')}`
    );

    // Now test freshPull: true omits cache_max_age
    clearReelsServiceCachesForTests();
    const seenUrlsFresh: string[] = [];
    let freshCounter = 0;
    const fakeFetchFresh: typeof fetch = async (input) => {
      const url = String(input);
      seenUrlsFresh.push(url);
      const myIdx = ++freshCounter;
      await new Promise((resolve) => setTimeout(resolve, 40));
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload(`FR${myIdx}`, 6, 'fresh filmmaking reels')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const batchFresh = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'filmmaking',
        perspective: 'for_you',
        minViews: 25_000,
        maxApiCalls: 5,
        freshPull: true,
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetchFresh,
        env: { SCRAPECREATORS_API_KEY: 'test_key_fresh' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.ok(seenUrlsFresh.length >= 3);
    assert.ok(
      seenUrlsFresh.every((u) => !u.includes('cache_max_age=')),
      `Expected freshPull: true to OMIT cache_max_age, got: ${seenUrlsFresh.join(', ')}`
    );
    assert.ok(batchFresh.reels.length >= 10);
  });

  it('2. Hung ScrapeCreators query aborts at timeout without cascading to key 2 while sibling Wave 1 queries succeed', async () => {
    clearReelsServiceCachesForTests();
    const mock = createLatencyMockSupabase();
    const attemptsByQuery = new Map<string, number>();
    let firstQueryKey: string | null = null;

    const fakeFetchWithHang: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const q = url.searchParams.get('query') || url.pathname;
      attemptsByQuery.set(q, (attemptsByQuery.get(q) || 0) + 1);
      if (!firstQueryKey) firstQueryKey = q;

      // Hang ONLY the first query until AbortSignal fires
      if (q === firstQueryKey) {
        return await new Promise<Response>((_resolve, reject) => {
          const onAbort = () => {
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
          };
          if (init?.signal?.aborted) {
            onAbort();
            return;
          }
          init?.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 35));
      const idx = attemptsByQuery.size;
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload(`OK${idx}`, 6, 'color grading workflow')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const startMs = performance.now();
    const batch = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'filmmaking',
        perspective: 'for_you',
        minViews: 25_000,
        maxApiCalls: 5,
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetchWithHang,
        env: {
          SCRAPECREATORS_API_KEY: 'key_primary_fast',
          SCRAPECREATORS_API_KEY_2: 'key_backup_unused_on_timeout',
        },
        scrapeTimeoutMs: 220,
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );
    const elapsedMs = performance.now() - startMs;

    assert.ok(firstQueryKey, 'Expected first query to be recorded');
    assert.equal(
      attemptsByQuery.get(firstQueryKey!),
      1,
      `Hung query must NOT cascade sequentially to backup key on timeout (got ${attemptsByQuery.get(firstQueryKey!)} attempts)`
    );
    assert.ok(
      elapsedMs < 400,
      `Expected hung query + fast siblings to finish near 1x timeout (<400ms), got ${Math.round(elapsedMs)}ms`
    );
    assert.ok(
      batch.reels.length >= 10,
      `Expected sibling Wave 1 queries to deliver >= 10 reels despite hung query, got ${batch.reels.length}`
    );
  });

  it('3. Zero blocking AI or transcript calls on cold niche pull + <20ms deterministic format classification', async () => {
    clearReelsServiceCachesForTests();
    const mock = createLatencyMockSupabase(); // empty niche_sync_log!
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'fake_key_must_never_be_called';
    const calledUrls: string[] = [];

    try {
      let seq = 0;
      const fakeFetch: typeof fetch = async (input) => {
        const url = String(input);
        calledUrls.push(url);
        assert.ok(!url.includes('/transcript'), `Transcript endpoint must never be called in feed hot path: ${url}`);
        assert.ok(
          !url.includes('generativelanguage.googleapis.com') && !url.includes('aiplatform.googleapis.com'),
          `AI endpoint must never be called in feed hot path: ${url}`
        );
        const n = ++seq;
        return new Response(
          JSON.stringify(makeFakeSearchReelsPayload(`NA${n}`, 5, 'how to film cinematic b-roll tutorial')),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      };

      const batch = await runHighViewNicheDiscoveryBatch(
        {
          nicheLabel: 'Cold Unseen Niche Architecture',
          nicheKey: 'cold_unseen_niche_architecture',
          perspective: 'for_you',
          minViews: 25_000,
          maxApiCalls: 5,
        },
        {
          supabase: mock.supabase,
          fetchImpl: fakeFetch,
          env: { SCRAPECREATORS_API_KEY: 'test_key_no_ai' },
          mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
        }
      );

      assert.ok(batch.reels.length >= 10);
      assert.ok(batch.timings, 'Expected timings on cold niche batch');
      assert.ok(batch.timings.classifyMs < 20, `Expected classifyMs < 20ms, got ${batch.timings.classifyMs}ms`);
      assert.ok(calledUrls.every((u) => u.includes('api.scrapecreators.com')));
      assert.ok(batch.reels.every((r) => typeof r.video_format === 'string' && r.video_format.length > 0));
    } finally {
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
    }
  });

  it('4. Warm cache serves immediately (<100ms, mode="cache_instant", 0 scrapeMs) and triggers debounced background pre-warm when remaining < 12', async () => {
    clearReelsServiceCachesForTests();
    const seededReels = Array.from({ length: 8 }, (_, idx) =>
      makeSeededReel(`CACH${String(idx + 1).padStart(4, '0')}`, idx + 1)
    );
    assert.ok(seededReels.length >= CACHE_INSTANT_MIN_REELS);
    assert.ok(seededReels.length - 8 < BACKGROUND_PREWARM_THRESHOLD);

    const mock = createLatencyMockSupabase({ reels: seededReels });
    let liveScrapeCalls = 0;
    const prewarmKeys: string[] = [];

    const fakeFetch: typeof fetch = async () => {
      liveScrapeCalls++;
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload('BG', 6, 'background prewarm filmmaking')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const startMs = performance.now();
    const res1 = await loadMoreReelsFromApi(
      {
        userId: 'user_cache_fast',
        tab: 'all',
        perspective: 'for_you',
        nicheKey: 'filmmaking',
        nicheLabel: 'Filmmaking',
        minViews: 25_000,
        excludeShortcodes: ['ALREADY_SEEN_1'],
        freshPull: false,
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'test_key_cache_first' },
        allowBackgroundPrewarmInTests: true,
        backgroundPrewarmDebounceMs: 60_000,
        onBackgroundPrewarmScheduled: (k) => prewarmKeys.push(k),
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );
    const elapsedMs = performance.now() - startMs;

    assert.ok(elapsedMs < 100, `Expected instant cache response <100ms, got ${Math.round(elapsedMs)}ms`);
    assert.equal(res1.reels.length, 8);
    assert.equal(res1.creditsUsed, 0);
    assert.equal(res1.timings?.mode, 'cache_instant');
    assert.equal(res1.timings?.scrapeMs, 0);
    assert.equal(res1.timings?.wavesRun, 0);
    assert.equal(prewarmKeys.length, 1, 'Expected exactly 1 background pre-warm scheduled when remaining buffer < 12');

    // Second rapid request within debounce window should NOT trigger a duplicate background pre-warm
    const res2 = await loadMoreReelsFromApi(
      {
        userId: 'user_cache_fast',
        tab: 'all',
        perspective: 'for_you',
        nicheKey: 'filmmaking',
        nicheLabel: 'Filmmaking',
        minViews: 25_000,
        excludeShortcodes: ['ALREADY_SEEN_1'],
        freshPull: false,
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'test_key_cache_first' },
        allowBackgroundPrewarmInTests: true,
        backgroundPrewarmDebounceMs: 60_000,
        onBackgroundPrewarmScheduled: (k) => prewarmKeys.push(k),
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.equal(res2.timings?.mode, 'cache_instant');
    assert.equal(prewarmKeys.length, 1, 'Expected debounce to suppress duplicate background pre-warm');

    // Wait briefly so the single background pre-warm settles cleanly before test exit
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(liveScrapeCalls >= 1, 'Expected the debounced background pre-warm to execute asynchronously');
  });

  it('5. Wave 2 runs when Wave 1 under-fills within budget, and is skipped when Wave 1 exceeds waveBudgetMs', async () => {
    clearReelsServiceCachesForTests();
    const mockA = createLatencyMockSupabase();
    let callsA = 0;

    // Each query returns only 2 reels -> Wave 1 (3 queries) yields 6 < targetFill 10 -> triggers Wave 2 (2 queries)
    const fetchUnderfill: typeof fetch = async () => {
      const n = ++callsA;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload(`W2A${n}`, 2, 'filmmaking tips')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const resWithWave2 = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'filmmaking',
        perspective: 'for_you',
        minViews: 25_000,
        maxApiCalls: 5,
      },
      {
        supabase: mockA.supabase,
        fetchImpl: fetchUnderfill,
        env: { SCRAPECREATORS_API_KEY: 'test_key_wave2' },
        waveBudgetMs: 5_000,
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.ok(resWithWave2.timings, 'Expected timings on resWithWave2');
    assert.equal(resWithWave2.timings.wavesRun, 2, 'Expected Wave 2 to run when Wave 1 under-filled within budget');
    assert.equal(resWithWave2.timings.parallelCalls, 4, 'Expected Wave 1 (3) + Wave 2 (1) to stay within the 4-call batch cap');
    assert.equal(resWithWave2.reels.length, 8);

    // Now simulate Wave 1 exceeding waveBudgetMs -> Wave 2 MUST be skipped
    clearReelsServiceCachesForTests();
    const mockB = createLatencyMockSupabase();
    let callsB = 0;
    const fetchOverBudget: typeof fetch = async () => {
      const n = ++callsB;
      await new Promise((resolve) => setTimeout(resolve, 120));
      return new Response(
        JSON.stringify(makeFakeSearchReelsPayload(`W2B${n}`, 2, 'filmmaking tips')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const resSkippedWave2 = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'filmmaking',
        perspective: 'for_you',
        minViews: 25_000,
        maxApiCalls: 5,
      },
      {
        supabase: mockB.supabase,
        fetchImpl: fetchOverBudget,
        env: { SCRAPECREATORS_API_KEY: 'test_key_wave2_budget' },
        waveBudgetMs: 60, // Wave 1 takes 120ms > 60ms budget
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.ok(resSkippedWave2.timings, 'Expected timings on resSkippedWave2');
    assert.equal(resSkippedWave2.timings.wavesRun, 1, 'Expected Wave 2 to be skipped once Wave 1 exceeds waveBudgetMs');
    assert.equal(resSkippedWave2.timings.parallelCalls, 3);
    assert.equal(resSkippedWave2.reels.length, 6);
  });

  it('6. Preserves keysExhausted on 402 rotation AND prepareForFreshPull does not stall on Doppler when active keys exist', async () => {
    // 6a: prepareForFreshPull non-blocking when active key exists
    const fastPool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY: 'active_key_ready',
      DOPPLER_TOKEN: 'dp.st.fake',
    });

    const slowDopplerFetch: typeof fetch = async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return new Response(
        JSON.stringify({ SCRAPECREATORS_API_KEY: 'active_key_ready' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const startPrep = performance.now();
    await fastPool.prepareForFreshPull({ fetchImpl: slowDopplerFetch });
    const prepMs = performance.now() - startPrep;
    assert.ok(
      prepMs < 40,
      `Expected prepareForFreshPull with active keys to return immediately without waiting on 350ms Doppler sync, got ${Math.round(prepMs)}ms`
    );

    // 6b: All-402 keys still rotate and throw AllScrapeCreatorsKeysExhaustedError
    clearReelsServiceCachesForTests();
    const mock = createLatencyMockSupabase();
    const usedKeys: string[] = [];

    await assert.rejects(
      () =>
        loadMoreReelsFromApi(
          {
            userId: 'user_exhausted',
            tab: 'all',
            perspective: 'for_you',
            nicheKey: 'filmmaking',
            nicheLabel: 'Filmmaking',
            minViews: 25_000,
            freshPull: true,
          },
          {
            supabase: mock.supabase,
            env: {
              SCRAPECREATORS_API_KEY: 'key_402_a',
              SCRAPECREATORS_API_KEY_2: 'key_402_b',
            },
            fetchImpl: async (_input, init) => {
              const headers = new Headers(init?.headers);
              usedKeys.push(headers.get('x-api-key') || '');
              return new Response(JSON.stringify({ message: 'Out of credits' }), {
                status: 402,
                headers: { 'content-type': 'application/json' },
              });
            },
          }
        ),
      AllScrapeCreatorsKeysExhaustedError
    );

    assert.ok(usedKeys.includes('key_402_a'), 'Expected primary key to be tried');
    assert.ok(usedKeys.includes('key_402_b'), 'Expected backup key to be rotated to on 402');

    // Let background Doppler fetch from 6a settle before exit
    await new Promise((resolve) => setTimeout(resolve, 380));
  });
});
