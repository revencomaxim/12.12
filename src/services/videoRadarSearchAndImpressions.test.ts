import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearReelsServiceCachesForTests,
  loadMoreReelsFromApi,
  previewCreatorReels,
  queryReelsFeed,
  recordReelImpressions,
  runUniversalReelSearch,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type NicheSyncLogRow,
} from './reelsDatabaseService.ts';
import { executeBrainToolCall } from './agentBrainTools.ts';
import type { ReelImpressionRecord } from '../utils/freshMixUtils.ts';

function createVideoRadarMockSupabase(initial?: {
  reels?: GlobalReelRow[];
  creators?: GlobalCreatorRow[];
  impressions?: ReelImpressionRecord[];
  nicheLogs?: NicheSyncLogRow[];
}) {
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const creators = new Map<string, GlobalCreatorRow>(
    (initial?.creators || []).map((c) => [c.handle, { ...c }])
  );
  const impressions = new Map<string, ReelImpressionRecord>(
    (initial?.impressions || []).map((i) => [`${i.user_id}:${i.shortcode}`, { ...i }])
  );
  const nicheLogs = new Map<string, NicheSyncLogRow>(
    (initial?.nicheLogs || []).map((l) => [l.niche_key, { ...l }])
  );

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;

      const getRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_reels') return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'global_creators') return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'user_reel_impressions') return Array.from(impressions.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'niche_sync_log') return Array.from(nicheLogs.values()) as unknown as Array<Record<string, unknown>>;
        return [];
      };

      const executeSelect = () => {
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows = [...rows].sort((a, b) => {
            const av = a[col];
            const bv = b[col];
            if (av === bv) return 0;
            if (av === null || av === undefined) return 1;
            if (bv === null || bv === undefined) return -1;
            if (typeof av === 'number' && typeof bv === 'number') {
              return ascending ? av - bv : bv - av;
            }
            return ascending
              ? String(av).localeCompare(String(bv))
              : String(bv).localeCompare(String(av));
          });
        }
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return { data: rows, error: null };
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
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return builder;
        },
        gt(col: string, val: number) {
          filters.push((r) => typeof r[col] === 'number' && (r[col] as number) > val);
          return builder;
        },
        gte(col: string, val: number | string) {
          filters.push((r) => (r[col] as number | string) >= val);
          return builder;
        },
        lte(col: string, val: number | string) {
          filters.push((r) => (r[col] as number | string) <= val);
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          }
          return builder;
        },
        overlaps(col: string, vals: string[]) {
          const target = new Set(vals.map((v) => v.toLowerCase()));
          filters.push((r) => {
            const arr = Array.isArray(r[col]) ? (r[col] as string[]) : [];
            return arr.some((item) => target.has(String(item).toLowerCase()));
          });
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
          const res = executeSelect();
          return { data: res.data[0] || null, error: null };
        },
        then(onFulfilled: (value: { data: unknown[]; error: null }) => unknown) {
          return Promise.resolve(executeSelect()).then(onFulfilled);
        },
        async upsert(rowsInput: Record<string, unknown> | Record<string, unknown>[]) {
          const arr = Array.isArray(rowsInput) ? rowsInput : [rowsInput];
          for (const row of arr) {
            if (table === 'global_reels') {
              const r = row as unknown as GlobalReelRow;
              reels.set(r.shortcode, { ...reels.get(r.shortcode), ...r });
            } else if (table === 'global_creators') {
              const c = row as unknown as GlobalCreatorRow;
              creators.set(c.handle, { ...creators.get(c.handle), ...c });
            } else if (table === 'user_reel_impressions') {
              const imp = row as unknown as ReelImpressionRecord;
              impressions.set(`${imp.user_id}:${imp.shortcode}`, { ...imp });
            } else if (table === 'niche_sync_log') {
              const log = row as unknown as NicheSyncLogRow;
              nicheLogs.set(log.niche_key, { ...log });
            }
          }
          return { data: arr, error: null };
        },
      };

      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    reels,
    creators,
    impressions,
  };
}

function makeReel(shortcode: string, opts?: Partial<GlobalReelRow>): GlobalReelRow {
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: opts?.creator_handle || 'creator_one',
    title: opts?.title || `Reel ${shortcode}`,
    caption: opts?.caption ?? `Caption for ${shortcode}`,
    thumb_r2_url: opts?.thumb_r2_url ?? `https://cdn.example.com/thumbs/${shortcode}.jpg`,
    video_r2_url: opts?.video_r2_url ?? null,
    video_cached: false,
    media_unavailable: false,
    views: opts?.views ?? 120_000,
    likes: 4200,
    comments: 190,
    outlier_score: opts?.outlier_score ?? 4.5,
    outlier_basis: 'niche',
    source_type: 'niche_trend',
    engagement_rate: 3.6,
    posted_at: opts?.posted_at ?? '2026-12-01T12:00:00.000Z',
    last_stats_refresh_at: '2026-12-10T00:00:00.000Z',
    niche_tags: opts?.niche_tags ?? ['filmmaking'],
    trend_keywords: opts?.trend_keywords ?? ['filmmaking'],
    search_tags: opts?.search_tags ?? [],
    updated_at: '2026-12-10T00:00:00.000Z',
  };
}

describe('VideoRadar Impressions, Fresh Mix, Universal Search & Brain Tool #6', () => {
  it('recordReelImpressions increments seen_count and never downgrades skipped/saved to viewed', async () => {
    clearReelsServiceCachesForTests();
    const { supabase, impressions } = createVideoRadarMockSupabase();

    await recordReelImpressions(
      {
        userId: 'u-1',
        items: [
          { shortcode: 'R_SAVED', interaction: 'saved' },
          { shortcode: 'R_SKIP', interaction: 'skipped' },
        ],
      },
      { supabase, nowMs: () => 1_700_000_000_000 }
    );

    await recordReelImpressions(
      {
        userId: 'u-1',
        items: [
          { shortcode: 'R_SAVED', interaction: 'viewed' },
          { shortcode: 'R_SKIP', interaction: 'played' },
        ],
      },
      { supabase, nowMs: () => 1_700_000_060_000 }
    );

    const savedRec = impressions.get('u-1:R_SAVED');
    const skipRec = impressions.get('u-1:R_SKIP');
    assert.equal(savedRec?.seen_count, 2);
    assert.equal(savedRec?.interaction, 'saved');
    assert.equal(skipRec?.seen_count, 2);
    assert.equal(skipRec?.interaction, 'skipped');
  });

  it('queryReelsFeed with fresh_mix excludes skipped Reels, rotates unseen first, and caps unseen rotation', async () => {
    clearReelsServiceCachesForTests();
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const { supabase } = createVideoRadarMockSupabase({
      reels: [
        makeReel('R_SKIPPED', { views: 900_000, outlier_score: 12 }),
        makeReel('R_SEEN_RECENT', { views: 800_000, outlier_score: 10 }),
        makeReel('R_UNSEEN_1', { views: 200_000, outlier_score: 5 }),
        makeReel('R_UNSEEN_2', { views: 150_000, outlier_score: 3 }),
      ],
      impressions: [
        {
          user_id: 'u-mix',
          shortcode: 'R_SKIPPED',
          seen_count: 1,
          last_seen_at: new Date(nowMs - 1000).toISOString(),
          interaction: 'skipped',
        },
        {
          user_id: 'u-mix',
          shortcode: 'R_SEEN_RECENT',
          seen_count: 1,
          last_seen_at: new Date(nowMs - 3600_000).toISOString(),
          interaction: 'viewed',
        },
      ],
    });

    let scCalls = 0;
    const feed = await queryReelsFeed(
      {
        userId: 'u-mix',
        sortBy: 'fresh_mix',
        seed: 'sess-xyz',
        nicheKey: 'filmmaking',
        allowBackgroundUnseenRotation: true,
      },
      {
        supabase,
        nowMs: () => nowMs,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async (url: string) => {
          assert.ok(url.includes('scrapecreators'));
          scCalls += 1;
          return new Response(JSON.stringify({ reels: [], items: [] }), { status: 200 });
        }) as typeof fetch,
      }
    );

    // Wait briefly for non-blocking background unseen rotation promise to settle
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(feed.unseen_remaining, 2);
    assert.ok(!feed.reels.some((r) => r.shortcode === 'R_SKIPPED'));
    // Unseen Reels appear before recently seen R_SEEN_RECENT
    assert.equal(feed.reels[feed.reels.length - 1]?.shortcode, 'R_SEEN_RECENT');
    assert.ok(scCalls <= 3);
  });

  it('runUniversalReelSearch serves local Supabase matches with 0 API calls and never contaminates Brand DNA niche_tags', async () => {
    clearReelsServiceCachesForTests();
    const { supabase, reels } = createVideoRadarMockSupabase({
      reels: [
        makeReel('LOCAL_COFFEE_1', {
          title: 'Espresso Dial-In Guide',
          caption: 'Specialty coffee extraction tips',
          niche_tags: ['filmmaking'],
          search_tags: ['coffee'],
        }),
      ],
    });

    const localResult = await runUniversalReelSearch(
      {
        userId: 'u-search',
        query: 'espresso coffee',
        live: false,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          throw new Error('ScrapeCreators should not be called on live: false');
        }) as unknown as typeof fetch,
      }
    );

    assert.equal(localResult.mode, 'local');
    assert.equal(localResult.source, 'local_cache');
    assert.equal(localResult.resolved_scope, 'topic');
    assert.equal(localResult.cached_count, 1);
    assert.equal(localResult.creditsUsed, 0);
    assert.equal(localResult.reels.length, 1);
    assert.equal(localResult.reels[0]?.shortcode, 'LOCAL_COFFEE_1');

    // Now test live search for a brand/topic -> <= 2 ScrapeCreators calls, cache_max_age=7d, search_tags ONLY
    const fetchedUrls: string[] = [];
    const liveResult = await runUniversalReelSearch(
      {
        userId: 'u-search',
        query: 'A24 cinematography',
        live: true,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          fetchedUrls.push(url);
          return new Response(
            JSON.stringify({
              reels: [
                {
                  code: 'A24_NEW_1',
                  play_count: 145_000,
                  like_count: 8900,
                  comment_count: 210,
                  caption: { text: 'Anamorphic A24 lighting breakdown' },
                  user: { username: 'lenscraft' },
                  image_versions2: { candidates: [{ url: 'https://cdn.example.com/raw.jpg' }] },
                },
              ],
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      }
    );

    assert.equal(liveResult.mode, 'live');
    assert.equal(liveResult.source, 'live_instagram');
    assert.equal(liveResult.resolved_scope, 'topic');
    assert.ok(liveResult.creditsUsed <= 3);
    assert.ok(fetchedUrls.length <= 3);
    assert.ok(fetchedUrls.every((u) => u.includes('cache_max_age=7d')));

    const inserted = reels.get('A24_NEW_1');
    assert.ok(inserted);
    assert.deepEqual(inserted?.search_tags, ['a24 cinematography']);
    assert.deepEqual(inserted?.niche_tags ?? [], []);

    // Creator live search starts in creator_snowball, looks up search/profiles + creator reels
    const creatorUrls: string[] = [];
    const creatorLiveResult = await runUniversalReelSearch(
      {
        userId: 'u-search',
        query: '@porsche',
        scope: 'creator',
        live: true,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          creatorUrls.push(url);
          if (url.includes('/v1/instagram/search/profiles')) {
            return new Response(
              JSON.stringify({
                users: [
                  {
                    pk: '99123',
                    username: 'porsche',
                    full_name: 'Porsche',
                    follower_count: 42_000_000,
                    profile_pic_url: 'https://cdn.example.com/p.jpg',
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.equal(creatorLiveResult.resolved_scope, 'creator');
    assert.ok(creatorUrls.length >= 1 && creatorUrls.length <= 3);
    assert.ok(creatorUrls[0].includes('/v1/instagram/search/profiles'));
    assert.ok(creatorUrls.some((u) => u.includes('/v1/instagram/user/reels?handle=porsche')));
    assert.equal(creatorLiveResult.creators[0]?.handle, 'porsche');
    assert.equal(creatorLiveResult.creators[0]?.followers, 42_000_000);
    assert.equal(creatorLiveResult.creators[0]?.user_id, '99123');

    // Auto-live fallback when < 8 local matches and localOnly=false
    let autoLiveCalls = 0;
    const autoLiveResult = await runUniversalReelSearch(
      {
        userId: 'u-search',
        query: '@brand_unknown_xyz',
        scope: 'creator',
        liveFirst: true,
        localOnly: false,
        autoLiveIfUnder8: true,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          autoLiveCalls += 1;
          if (url.includes('/v1/instagram/search/profiles')) {
            return new Response(
              JSON.stringify({
                users: [
                  {
                    pk: '777',
                    username: 'brand_unknown_xyz',
                    full_name: 'Brand XYZ',
                    follower_count: 150_000,
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              items: [
                {
                  media: {
                    code: 'BRAND_XYZ_1',
                    play_count: 88_000,
                    like_count: 3200,
                    comment_count: 90,
                    caption: { text: 'Brand XYZ reel' },
                    user: { username: 'brand_unknown_xyz' },
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      }
    );
    assert.ok(autoLiveCalls >= 1 && autoLiveCalls <= 3);
    assert.equal(autoLiveResult.source, 'live_instagram');
    assert.equal(autoLiveResult.creators[0]?.handle, 'brand_unknown_xyz');

    // localOnly: true never calls ScrapeCreators even if autoLiveIfUnder8 is true
    const previewOnlyResult = await runUniversalReelSearch(
      {
        userId: 'u-search',
        query: '@never_fetch_live',
        scope: 'creator',
        live: false,
        localOnly: true,
        autoLiveIfUnder8: true,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          throw new Error('localOnly must never call ScrapeCreators');
        }) as unknown as typeof fetch,
      }
    );
    assert.equal(previewOnlyResult.creditsUsed, 0);
    assert.equal(previewOnlyResult.source, 'local_cache');
  });

  it('previewCreatorReels respects 24h cooldown / >= 6 cached Reels (0 credits), otherwise 1 call with cache_max_age=7d', async () => {
    clearReelsServiceCachesForTests();
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const cachedSet = Array.from({ length: 6 }, (_, i) =>
      makeReel(`CACHED_CR_${i}`, { creator_handle: 'peter_mckinnon' })
    );
    const { supabase } = createVideoRadarMockSupabase({
      reels: [
        ...cachedSet,
        makeReel('COOLDOWN_CR_1', { creator_handle: 'recent_creator' }),
      ],
      creators: [
        {
          handle: 'recent_creator',
          display_name: 'Recent Creator',
          full_name: 'Recent Creator',
          avatar_r2_url: null,
          followers_count: 50000,
          median_views: 50000,
          last_synced_at: new Date(nowMs - 2 * 60 * 60 * 1000).toISOString(),
        },
      ],
    });

    const cachedPreview = await previewCreatorReels(
      { handle: '@peter_mckinnon' },
      {
        supabase,
        nowMs: () => nowMs,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          throw new Error('Should not hit live API when >= 6 Reels cached');
        }) as unknown as typeof fetch,
      }
    );
    assert.equal(cachedPreview.fromCache, true);
    assert.equal(cachedPreview.creditsUsed, 0);
    assert.equal(cachedPreview.reels.length, 6);

    const cooldownPreview = await previewCreatorReels(
      { handle: '@recent_creator' },
      {
        supabase,
        nowMs: () => nowMs,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          throw new Error('Should respect 24h cooldown');
        }) as unknown as typeof fetch,
      }
    );
    assert.equal(cooldownPreview.fromCache, true);
    assert.equal(cooldownPreview.creditsUsed, 0);
    assert.equal(cooldownPreview.reels.length, 1);

    const calledUrls: string[] = [];
    const livePreview = await previewCreatorReels(
      { handle: 'new_creator_x' },
      {
        supabase,
        nowMs: () => nowMs,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          calledUrls.push(url);
          return new Response(
            JSON.stringify({
              items: [
                {
                  code: 'LIVE_CR_1',
                  play_count: 95_000,
                  like_count: 3400,
                  comment_count: 85,
                  caption: { text: 'Studio BTS' },
                  user: { username: 'new_creator_x' },
                },
              ],
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      }
    );

    assert.equal(livePreview.fromCache, false);
    assert.equal(livePreview.creditsUsed, 1);
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('cache_max_age=7d'));
    assert.ok(calledUrls[0].includes('require_play_counts=true'));
  });

  it('Brain tool search_videoradar returns compact Reel chips and triggers live only when local matches < 4', async () => {
    let liveCalled = 0;
    const fourCached = await executeBrainToolCall(
      'search_videoradar',
      { query: 'anamorphic lens', scope: 'topic', limit: 6 },
      {
        userId: 'u-brain',
        deps: {
          searchVideoRadar: async ({ query }) => ({
            reels: [1, 2, 3, 4].map((n) => ({
              shortcode: `BM_${n}`,
              creator_handle: 'dp_pro',
              views: 90_000 * n,
              outlier_score: 3.5,
              title: `${query} #${n}`,
              thumb_r2_url: `https://cdn.example.com/thumbs/BM_${n}.jpg`,
            })),
            liveFetched: false,
            cachedCount: 4,
            creditsUsed: 0,
          }),
        },
      }
    );

    assert.equal(fourCached.toolResponse.ok, true);
    assert.equal(fourCached.toolResponse.cached, true);
    assert.equal(fourCached.receipt?.toolName, 'search_videoradar');
    assert.equal(fourCached.receipt?.targetView, 'radar');
    assert.equal(fourCached.receipt?.foundReels?.length, 4);

    // Also test real runUniversalReelSearch path through Brain gate: >= 4 local matches => 0 ScrapeCreators calls
    clearReelsServiceCachesForTests();
    const { supabase } = createVideoRadarMockSupabase({
      reels: [1, 2, 3, 4].map((n) =>
        makeReel(`BRAIN_CACHE_${n}`, {
          title: `Documentary lighting ${n}`,
          niche_tags: ['documentary'],
        })
      ),
    });
    const brainRes = await runUniversalReelSearch(
      {
        userId: 'u-brain',
        query: 'documentary lighting',
        live: true,
        onlyCallLiveIfLocalCountUnder: 4,
        maxApiCalls: 1,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          liveCalled += 1;
          return new Response(JSON.stringify({ reels: [] }), { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.equal(liveCalled, 0);
    assert.equal(brainRes.liveFetched, false);
    assert.equal(brainRes.creditsUsed, 0);
  });

  it('runUniversalReelSearch supports sort, minViews, local offset pagination, live_page >= 2, and newly_added_shortcodes', async () => {
    clearReelsServiceCachesForTests();
    const { supabase } = createVideoRadarMockSupabase({
      reels: [
        makeReel('GIMBAL_LOW', { views: 35_000, outlier_score: 2.0, search_tags: ['gimbal'], posted_at: '2026-10-01T00:00:00.000Z' }),
        makeReel('GIMBAL_MID', { views: 150_000, outlier_score: 8.5, search_tags: ['gimbal'], posted_at: '2026-11-10T00:00:00.000Z' }),
        makeReel('GIMBAL_TOP', { views: 540_000, outlier_score: 4.1, search_tags: ['gimbal'], posted_at: '2026-12-05T00:00:00.000Z' }),
      ],
    });

    // Stage A local pagination with top_views + minViews=100K (0 credits)
    const page1 = await runUniversalReelSearch(
      {
        userId: 'u-page',
        query: 'gimbal',
        sort: 'top_views',
        minViews: 100_000,
        offset: 0,
        limit: 1,
        forceLive: false,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        fetchImpl: (async () => {
          throw new Error('Must not call ScrapeCreators when forceLive is false');
        }) as unknown as typeof fetch,
      }
    );

    assert.equal(page1.source, 'local_cache');
    assert.equal(page1.total_matching, 2);
    assert.equal(page1.has_more_local, true);
    assert.equal(page1.can_fetch_more_live, true);
    assert.equal(page1.reels.length, 1);
    assert.equal(page1.reels[0]?.shortcode, 'GIMBAL_TOP');

    const page2 = await runUniversalReelSearch(
      {
        userId: 'u-page',
        query: 'gimbal',
        sort: 'top_views',
        minViews: 100_000,
        offset: 1,
        limit: 1,
        forceLive: false,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
      }
    );
    assert.equal(page2.reels[0]?.shortcode, 'GIMBAL_MID');
    assert.equal(page2.has_more_local, false);

    // highest_outlier re-orders without losing query
    const byOutlier = await runUniversalReelSearch(
      {
        userId: 'u-page',
        query: 'gimbal',
        sort: 'highest_outlier',
        minViews: 0,
        offset: 0,
        limit: 5,
        forceLive: false,
      },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv }
    );
    assert.deepEqual(
      byOutlier.reels.map((r) => r.shortcode),
      ['GIMBAL_MID', 'GIMBAL_TOP', 'GIMBAL_LOW']
    );

    // Stage B live_page >= 2 calls /v2/instagram/reels/search?query=gimbal&page=2&cache_max_age=7d
    const stageBUrls: string[] = [];
    const stageBLive = await runUniversalReelSearch(
      {
        userId: 'u-page',
        query: 'gimbal',
        sort: 'top_views',
        minViews: 100_000,
        offset: 2,
        limit: 16,
        forceLive: true,
        livePage: 2,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          stageBUrls.push(url);
          return new Response(
            JSON.stringify({
              reels: [
                {
                  code: 'GIMBAL_MID', // already exists in DB
                  play_count: 150_000,
                  like_count: 4200,
                  comment_count: 190,
                  caption: { text: 'Duplicate from page 1' },
                  user: { username: 'creator_one' },
                },
                {
                  code: 'GIMBAL_LIVE_P2', // genuinely new
                  play_count: 890_000,
                  like_count: 35_000,
                  comment_count: 840,
                  caption: { text: 'New gimbal transition technique' },
                  user: { username: 'rig_master' },
                },
              ],
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      }
    );

    assert.ok(stageBUrls.length >= 1 && stageBUrls.length <= 3);
    assert.ok(stageBUrls[0].includes('/v2/instagram/reels/search?'));
    assert.ok(stageBUrls[0].includes('page=2'));
    assert.ok(stageBUrls.every((u) => u.includes('cache_max_age=7d')));
    assert.equal(stageBLive.source, 'live_instagram');
    assert.equal(stageBLive.has_more, true);
    assert.equal(stageBLive.can_fetch_more_live, true);
    assert.ok(stageBLive.newly_added_shortcodes.includes('GIMBAL_LIVE_P2'));
    assert.equal(stageBLive.reels[0]?.shortcode, 'GIMBAL_LIVE_P2');
  });

  it('queryReelsFeed exposes total_matching/has_more_local and loadMoreReelsFromApi advances v2 fallback pages', async () => {
    clearReelsServiceCachesForTests();
    const { supabase } = createVideoRadarMockSupabase({
      reels: [
        makeReel('FEED_1', { views: 300_000, niche_tags: ['lighting'] }),
        makeReel('FEED_2', { views: 200_000, niche_tags: ['lighting'] }),
      ],
      nicheLogs: [
        {
          niche_key: 'lighting',
          niche_label: 'Lighting',
          generated_keywords: ['cinematic lighting'],
          sub_tags: ['lighting'],
          used_queries: ['cinematic lighting'],
          suggested_terms: [],
          query_cursors: {},
          snowball_handles: [],
          synced_handles: [],
        },
      ],
    });

    const feedRes = await queryReelsFeed(
      { userId: 'u-feed', nicheKey: 'lighting', sortBy: 'views', limit: 1, offset: 0 },
      { supabase }
    );
    assert.equal(feedRes.total_matching, 2);
    assert.equal(feedRes.offset, 0);
    assert.equal(feedRes.has_more_local, true);

    const calledUrls: string[] = [];
    const moreP2 = await loadMoreReelsFromApi(
      { userId: 'u-feed', nicheKey: 'lighting', nicheLabel: 'Lighting', page: 2, minViews: 25_000 },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          calledUrls.push(String(url));
          if (String(url).includes('/v2/instagram/reels/search')) {
            return new Response(
              JSON.stringify({
                reels: [
                  {
                    code: 'LIGHT_V2_P2',
                    play_count: 180_000,
                    like_count: 6000,
                    comment_count: 120,
                    caption: { text: 'Cinematic lighting breakdown p2' },
                    user: { username: 'gaffer_pro' },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ items: [], users: [] }), { status: 200 });
        }) as typeof fetch,
      }
    );

    assert.equal(moreP2.newly_added_count, 1);
    assert.equal(moreP2.exhausted, false);
    assert.ok(calledUrls.some((u) => u.includes('/v2/instagram/reels/search') && u.includes('page=2')));

    const moreP3 = await loadMoreReelsFromApi(
      { userId: 'u-feed', nicheKey: 'lighting', nicheLabel: 'Lighting', page: 3, minViews: 25_000 },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        mirrorImage: async (_src, key) => `https://cdn.example.com/${key}`,
        fetchImpl: (async (url: string) => {
          calledUrls.push(String(url));
          if (String(url).includes('/v2/instagram/reels/search')) {
            return new Response(
              JSON.stringify({
                reels: [
                  {
                    code: 'LIGHT_V2_P3',
                    play_count: 210_000,
                    like_count: 7000,
                    comment_count: 150,
                    caption: { text: 'Cinematic lighting breakdown p3' },
                    user: { username: 'gaffer_pro' },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ items: [], users: [] }), { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.equal(moreP3.newly_added_count, 1);
    assert.ok(calledUrls.some((u) => u.includes('/v2/instagram/reels/search') && u.includes('page=3')));
  });

  it('Live-First search runs live Instagram even with >= 6 cached DB matches, blends 80-90% live / 10-20% local, and excludes seen shortcodes', async () => {
    clearReelsServiceCachesForTests();
    const cachedReels = Array.from({ length: 8 }, (_, idx) =>
      makeReel(`GIMBAL_DB_${idx + 1}`, {
        title: `Gimbal setup ${idx + 1}`,
        search_tags: ['gimbal'],
        views: 100_000 + idx * 1000,
      })
    );
    const { supabase } = createVideoRadarMockSupabase({ reels: cachedReels });

    const calledUrls: string[] = [];
    const res = await runUniversalReelSearch(
      {
        userId: 'u-live-first',
        query: 'gimbal',
        sort: 'top_views',
        limit: 20,
        liveFirst: true,
        excludeShortcodes: ['GIMBAL_DB_1'],
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv,
        // Simulate slow R2 mirror to prove response is completely non-blocking
        mirrorImage: async (_src, key) => {
          await new Promise((r) => setTimeout(r, 300));
          return `https://cdn.example.com/${key}`;
        },
        fetchImpl: (async (url: string) => {
          calledUrls.push(String(url));
          return new Response(
            JSON.stringify({
              cursor: 'pop_cur_2',
              suggested_terms: ['gimbal stabilizer'],
              posts: Array.from({ length: 16 }, (_, idx) => ({
                type: 'reel',
                code: `GIMBAL_LIVE_${idx + 1}`,
                play_count: 250_000 + idx * 5000,
                like_count: 9000,
                comment_count: 200,
                caption: { text: `Live gimbal reel ${idx + 1}` },
                user: { username: `gimbal_creator_${idx + 1}` },
                image_versions2: { candidates: [{ url: `https://ig.example.com/${idx}.jpg` }] },
              })),
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      }
    );

    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('/v1/instagram/search/popular?'));
    assert.ok(calledUrls[0].includes('cache_max_age=7d'));
    assert.equal(res.source, 'live_instagram');
    assert.equal(res.live_count, 16);
    assert.equal(res.local_count, 4);
    assert.equal(res.reels.length, 20);
    assert.ok(!res.reels.some((r) => r.shortcode === 'GIMBAL_DB_1'));
    assert.equal(res.lane_state.lane, 'popular');
    assert.equal(res.lane_state.popular_cursor, 'pop_cur_2');
    assert.equal(res.has_more, true);
  });

  it('4-Lane Waterfall progresses popular -> reels_search -> hashtag -> creator_snowball (unwrapping item.media) -> suggested_terms -> exhausted', async () => {
    clearReelsServiceCachesForTests();
    const { supabase } = createVideoRadarMockSupabase();
    const calledUrls: string[] = [];

    const mockFetch = (async (url: string) => {
      calledUrls.push(String(url));
      if (url.includes('/v1/instagram/search/popular?query=gimbal&') && !url.includes('cursor=')) {
        return new Response(JSON.stringify({ posts: [], suggested_terms: ['gimbal bts'] }), { status: 200 });
      }
      if (url.includes('/v2/instagram/reels/search?query=gimbal&')) {
        return new Response(JSON.stringify({ reels: [] }), { status: 200 });
      }
      if (url.includes('/v1/instagram/search/hashtag?hashtag=gimbal&')) {
        return new Response(
          JSON.stringify({
            posts: [
              {
                type: 'reel',
                code: 'HASH_REEL_1',
                play_count: 190_000,
                like_count: 5000,
                caption: { text: '#gimbal' },
                user: { username: 'hash_dp' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/instagram/search/profiles?query=gimbal')) {
        return new Response(
          JSON.stringify({
            users: [{ pk: '55', username: 'rig_specialist', full_name: 'Rig Specialist', follower_count: 90_000 }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/instagram/user/reels?handle=')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                media: {
                  code: 'SNOWBALL_UNWRAP_1',
                  play_count: null, // Nullable views test!
                  like_count: 1400,
                  caption: { text: 'Nested media object unwrap' },
                  user: { username: 'rig_specialist' },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/instagram/search/popular?query=gimbal%20bts')) {
        return new Response(
          JSON.stringify({
            posts: [
              {
                type: 'reel',
                code: 'SUGGESTED_BTS_1',
                play_count: 420_000,
                like_count: 12_000,
                caption: { text: 'Gimbal BTS shoot' },
                user: { username: 'bts_cam' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ reels: [], posts: [], items: [] }), { status: 200 });
    }) as typeof fetch;

    // Request 1: popular (empty -> reels_search) -> reels_search (empty -> hashtag) -> hashtag (1 reel)
    const batch1 = await runUniversalReelSearch(
      { userId: 'u-wf', query: 'gimbal', liveFirst: true, maxApiCalls: 3 },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv, fetchImpl: mockFetch }
    );
    assert.ok(calledUrls.some((u) => u.includes('/v1/instagram/search/popular')));
    assert.ok(calledUrls.some((u) => u.includes('/v2/instagram/reels/search')));
    assert.ok(calledUrls.some((u) => u.includes('/v1/instagram/search/hashtag') && u.includes('media_type=reels')));
    assert.ok(batch1.reels.some((r) => r.shortcode === 'HASH_REEL_1'));
    assert.equal(batch1.has_more, true);

    // Request 2 continuing from hashtag -> creator_snowball -> unwraps item.media (nullable views kept!)
    const batch2 = await runUniversalReelSearch(
      {
        userId: 'u-wf',
        query: 'gimbal',
        liveFirst: true,
        minViews: 0,
        maxApiCalls: 3,
        excludeShortcodes: ['HASH_REEL_1'],
        laneState: batch1.lane_state,
      },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv, fetchImpl: mockFetch }
    );
    assert.ok(calledUrls.some((u) => u.includes('/v1/instagram/search/profiles')));
    assert.ok(calledUrls.some((u) => u.includes('/v1/instagram/user/reels?handle=')));
    const unwrapped = batch2.reels.find((r) => r.shortcode === 'SNOWBALL_UNWRAP_1');
    assert.ok(unwrapped, 'Should unwrap item.media and preserve nullable views');
    assert.equal(unwrapped?.views, null);

    // Request 3 advances into suggested_terms ("gimbal bts")
    const batch3 = await runUniversalReelSearch(
      {
        userId: 'u-wf',
        query: 'gimbal',
        liveFirst: true,
        maxApiCalls: 3,
        excludeShortcodes: ['HASH_REEL_1', 'SNOWBALL_UNWRAP_1'],
        laneState: {
          ...batch2.lane_state,
          lane: 'suggested_terms',
          suggested_terms: ['gimbal bts'],
          suggested_index: 0,
        },
      },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv, fetchImpl: mockFetch }
    );
    assert.ok(batch3.reels.some((r) => r.shortcode === 'SUGGESTED_BTS_1'));
    assert.ok(batch3.lane_state.suggested_terms?.includes('gimbal cinematic'));

    // Request 4 once all fallback suggested_terms are exhausted sets has_more=false
    const exhaustedBatch = await runUniversalReelSearch(
      {
        userId: 'u-wf',
        query: 'gimbal',
        liveFirst: true,
        maxApiCalls: 3,
        excludeShortcodes: ['HASH_REEL_1', 'SNOWBALL_UNWRAP_1', 'SUGGESTED_BTS_1'],
        laneState: {
          ...batch3.lane_state,
          lane: 'suggested_terms',
          suggested_index: batch3.lane_state.suggested_terms?.length ?? 5,
        },
      },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'test-sc-key' } as NodeJS.ProcessEnv, fetchImpl: mockFetch }
    );
    assert.equal(exhaustedBatch.has_more, false);
  });
});


