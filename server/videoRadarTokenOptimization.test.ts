import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appendUpstreamNegativeExclusions } from './services/videoRadarQueryPlanner.ts';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  executeHybridRadarScout,
  extractReelTasteFeatures,
  filterAndNormalizeScoutedReel,
  selectSnowballCreators,
  serveVideoRadarV2Feed,
} from '../src/services/radar/index.ts';

function makeMockDb(opts: {
  reels?: Array<Record<string, unknown>>;
  creators?: Array<Record<string, unknown>>;
  onCreatorUpdate?: (payload: Record<string, unknown>, handles: string[]) => void;
}) {
  const reels = opts.reels || [];
  const creators = opts.creators || [];

  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 350;
    const execute = () => {
      const source = table === 'global_reels' ? reels : table === 'global_creators' ? creators : [];
      return {
        data: source.filter((r) => filters.every((fn) => fn(r))).slice(0, rowLimit),
        error: null,
      };
    };

    const chain: Record<string, any> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      gte: () => chain,
      not: () => chain,
      or: () => chain,
      in: (col: string, vals: unknown[]) => {
        const set = new Set(vals.map((v) => String(v || '').toLowerCase()));
        filters.push((r) => set.has(String(r[col] || '').toLowerCase()));
        return chain;
      },
      overlaps: (col: string, vals: string[]) => {
        const set = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) =>
          Array.isArray(r[col]) && (r[col] as unknown[]).some((item) => set.has(String(item).toLowerCase()))
        );
        return chain;
      },
      order: () => chain,
      range: async () => execute(),
      limit: async (n: number) => {
        rowLimit = n;
        return execute();
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data[0] ?? null, error: null };
      },
      upsert: async () => ({ data: null, error: null }),
      update: (payload: Record<string, unknown>) => ({
        in: async (_col: string, handles: string[]) => {
          opts.onCreatorUpdate?.(payload, handles);
          return { data: null, error: null };
        },
      }),
      then: (
        onFulfilled?: (val: { data: unknown; error: null }) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => Promise.resolve(execute()).then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    from: (table: string) => makeChain(table),
  } as unknown as SupabaseClient;
}

test('1. selectSnowballCreators enforces DB last_reels_pulled_at cooldown in Phase 0 and Phase 1', async () => {
  clearRadarScoutStateForTests();
  const now = Date.now();
  const sixHoursAgo = new Date(now - 6 * 60 * 60_000).toISOString();
  const threeDaysAgo = new Date(now - 72 * 60 * 60_000).toISOString();

  const db = makeMockDb({
    reels: [
      {
        shortcode: 'R1',
        creator_handle: 'jesil_ok',
        views: 250_000,
        outlier_score: 5.2,
        niche_clusters: ['filmmaking'],
        language: 'en',
        is_low_craft: false,
        is_shock_or_graphic: false,
      },
      {
        shortcode: 'R2',
        creator_handle: 'fresh_filmmaker',
        views: 190_000,
        outlier_score: 4.1,
        niche_clusters: ['filmmaking'],
        language: 'en',
        is_low_craft: false,
        is_shock_or_graphic: false,
      },
    ],
    creators: [
      { handle: 'jesil_ok', median_views: 50_000, niche_clusters: ['filmmaking'], language: 'en', last_reels_pulled_at: sixHoursAgo },
      { handle: 'liked_fresh_pulled', median_views: 40_000, niche_clusters: ['filmmaking'], language: 'en', last_reels_pulled_at: sixHoursAgo },
      { handle: 'fresh_filmmaker', median_views: 45_000, niche_clusters: ['filmmaking'], language: 'en', last_reels_pulled_at: threeDaysAgo },
    ],
  });

  const picked = await selectSnowballCreators(db, ['filmmaking'], 'en', 5, now, {
    tunedEnabled: true,
    tasteProfile: {
      userId: 'u1',
      profileId: 'p1',
      memoryEnabled: true,
      signalCount: 2,
      positiveSignalCount: 2,
      negativeSignalCount: 0,
      moreLikeThisCount: 2,
      lessLikeThisCount: 0,
      tasteVector: {
        formats: {},
        clusters: {},
        keywords: {},
        durations: {},
        creators: { liked_fresh_pulled: 0.9 },
        summary: { topFormats: [], topAngles: [], topClusters: [] },
      },
      summary: { topFormats: [], topAngles: [], topClusters: [] },
      suppressed: { niche: [], keyword: [], format: [], creator: [] },
      pinned: { niche: [], keyword: [], creator: ['liked_fresh_pulled'] },
      likedVideoIds: [],
      dislikedVideoIds: [],
      lastResetAt: null,
      updatedAt: null,
    },
  });

  const handles = picked.map((p) => p.handle);
  assert.ok(!handles.includes('jesil_ok'), 'Phase 1 must skip creator pulled < 12h ago in DB');
  assert.ok(!handles.includes('liked_fresh_pulled'), 'Phase 0 must skip liked/pinned creator pulled < 12h ago in DB');
  assert.ok(handles.includes('fresh_filmmaker'), 'Stale creator (>48h ago) must remain eligible');
});

test('2. videoRadarQueryPlanner emits zero Google -word negative operators', () => {
  const clean = appendUpstreamNegativeExclusions('cinematic lighting tips');
  assert.equal(clean, 'cinematic lighting tips');
  for (const op of ['-meme', '-memes', '-funny', '-prank', '-comedy', '-bollywood', '-cricket', '-status', '-whatsapp']) {
    assert.ok(!clean.includes(op), `Unexpected operator ${op} in "${clean}"`);
  }
  const stripped = appendUpstreamNegativeExclusions('street interview -meme -bollywood -cricket');
  assert.equal(stripped, 'street interview');
});

test('3. Manual freshPull: true NEVER triggers a chained background scout', async () => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();

  const db = makeMockDb({
    reels: Array.from({ length: 8 }, (_, idx) => ({
      shortcode: `FP_${idx}`,
      permalink: `https://www.instagram.com/reel/FP_${idx}/`,
      creator_handle: `fp_creator_${idx}`,
      title: `Lighting tip ${idx}`,
      caption: `Clean key light breakdown ${idx}`,
      thumb_r2_url: `https://cdn.example.com/fp_${idx}.webp`,
      views: 60_000 + idx * 1000,
      likes: 2_500,
      comments: 90,
      outlier_score: 2.5,
      niche_clusters: ['filmmaking'],
      niche_tags: ['filmmaking'],
      search_tags: ['ch:open_discovery', 'lang:en', 'fmt:talking_head'],
      video_format: 'talking_head',
      language: 'en',
      is_low_craft: false,
      is_shock_or_graphic: false,
    })),
  });

  let bgCalled = false;
  let coldCalled = false;
  const res = await serveVideoRadarV2Feed(
    {
      userId: 'u-fresh',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      freshPull: true,
      allowLiveScout: true,
      batchSize: 12,
    },
    {
      supabase: db,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => {
        coldCalled = true;
        return {
          savedReels: [],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 0,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          apiCallsMade: 1,
          cacheHitsFree: 0,
          creditsCharged: 1,
          queriesUsed: ['filmmaking'],
          keysExhausted: false,
          rateLimited: false,
        };
      },
      triggerBackgroundScoutImpl: () => {
        bgCalled = true;
        return { triggered: true, inFlight: true, onCooldown: false, promise: null };
      },
    }
  );

  assert.equal(coldCalled, true);
  assert.equal(bgCalled, false, 'Manual freshPull must NEVER spawn a chained background scout');
  assert.equal(res.scoutingInProgress, false);
});

test('4. Contraction/stopword tokenizer & @handle guard prevent junk upstream keywords', () => {
  const features = extractReelTasteFeatures({
    title: "Welcome to episode 3 — didn't know lighting could look like this!",
    caption: "Don't miss part 2! Watch @jesil_ok's comment link in bio for cinematic grading workflow.",
    creator_handle: 'jesil_ok',
    niche_clusters: ['@jesil_ok', 'cinematic-grading'],
    search_tags: ['@other_handle', 'src_handle:jesil_ok', 'ch:creator_match'],
    trend_keywords: ['@leak_handle', 'color grading'],
  });

  const joined = [...features.clusters, ...features.keywords].join(' | ').toLowerCase();
  for (const banned of ['didn', 'didnt', 'dont', 'welcome', 'episode', 'part', 'watch', 'comment', 'link', 'bio', '@jesil_ok', '@other_handle', '@leak_handle']) {
    assert.ok(!joined.includes(banned), `Found junk token "${banned}" in extracted features: ${joined}`);
  }

  const plan = buildDnaRadarPlan({ primaryNiche: 'Filmmaking', targetLanguage: 'English' });
  const normalized = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'HND_1',
      permalink: 'https://www.instagram.com/reel/HND_1/',
      creatorHandle: 'jesil_ok',
      creatorFullName: 'Jesil',
      creatorAvatarUrl: '',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      engagementRate: 4.8,
      title: 'Lighting setup',
      caption: 'Practical cinematography lighting breakdown for solo filmmakers on location tonight.',
      views: 90_000,
      likes: 4_200,
      comments: 120,
      postedAt: new Date(Date.now() - 86_400_000).toISOString(),
    },
    plan,
    clusters: ['filmmaking'],
    scoutChannel: 'creator_match',
    queryTag: '@jesil_ok',
    nowIso: new Date().toISOString(),
  });
  assert.equal(normalized.accepted, true);
  if (normalized.accepted) {
    assert.ok(!normalized.row.search_tags?.includes('@jesil_ok'));
    assert.ok(!normalized.row.trend_keywords?.includes('@jesil_ok'));
    assert.ok(normalized.row.search_tags?.includes('src_handle:jesil_ok'));
  }
});

test('5. executeHybridRadarScout tracks cacheHitsFree/creditsCharged and persists last_reels_pulled_at even on 0 net-new reels', async () => {
  clearRadarScoutStateForTests();
  const updatedHandles: string[] = [];
  const db = makeMockDb({
    creators: [
      {
        handle: 'stale_zero_new',
        median_views: 50_000,
        niche_clusters: ['filmmaking'],
        language: 'en',
        last_reels_pulled_at: new Date(Date.now() - 72 * 60 * 60_000).toISOString(),
      },
    ],
    onCreatorUpdate: (payload, handles) => {
      if (typeof payload.last_reels_pulled_at === 'string') {
        updatedHandles.push(...handles);
      }
    },
  });

  const plan = buildDnaRadarPlan({ primaryNiche: 'Filmmaking', targetLanguage: 'English' });
  const res = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'background_refill',
    maxApiCalls: 2,
    deps: {
      supabase: db,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async (p: string) => {
        if (p.includes('/v1/instagram/user/reels')) {
          return { cached: true, credits_charged: 0, reels: [] };
        }
        return { cached: false, credits_charged: 1, reels: [] };
      },
    },
  });

  assert.equal(res.apiCallsMade, 2);
  assert.equal(res.cacheHitsFree, 1);
  assert.equal(res.creditsCharged, 1);
  assert.ok(updatedHandles.includes('stale_zero_new'), 'Must persist last_reels_pulled_at even when 0 reels were returned');
});

test('6. Codebase ScrapeCreators URL audit: never sends download_media=true; profile/reels/search use trim=true & cache_max_age', () => {
  const files = [
    'src/services/radar/radarScoutWorker.ts',
    'src/services/reelsDatabaseService.ts',
    'src/services/audioLibraryService.ts',
    'server/channelPulseSyncService.ts',
    'server/reelMediaResolver.ts',
  ];
  for (const rel of files) {
    const rawSrc = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const codeOnly = rawSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.equal(
      /download_media\s*=\s*true/i.test(codeOnly),
      false,
      `${rel} must NEVER pass download_media=true (10-credit trap)`
    );
  }
  const reelsDbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/reelsDatabaseService.ts'), 'utf8');
  assert.ok(
    reelsDbSrc.includes('/v1/instagram/profile?handle=${encodeURIComponent(handle)}&trim=true&cache_max_age=7d')
  );
  assert.ok(
    reelsDbSrc.includes('/v1/instagram/user/reels?handle=${encodeURIComponent(handle)}&require_play_counts=true&trim=true&cache_max_age=1d')
  );
});
