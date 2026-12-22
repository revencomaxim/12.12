import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeIncomingBatchWithRelaxFallback } from '../src/utils/videoRadarScrollGuard.ts';
import {
  countMatchingUnseenInDeck,
  saveDeckSnapshot,
  shuffleUnseenDeck,
  type VideoRadarDeckStorageLike,
} from '../src/utils/videoRadarSessionDeck.ts';
import { VideoRadarPrefetchController } from '../src/utils/videoRadarPrefetchController.ts';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  executeHybridRadarScout,
  serveVideoRadarV2Feed,
} from '../src/services/radar/index.ts';
import type { GlobalReelItem } from '../src/types/reelsFeed.ts';

function createMemoryStorage(): VideoRadarDeckStorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

function makeMockReelRow(index: number, overrides: Record<string, unknown> = {}) {
  return {
    shortcode: `EOR_${String(index).padStart(2, '0')}`,
    permalink: `https://www.instagram.com/reel/EOR_${String(index).padStart(2, '0')}/`,
    creator_handle: `creator_${index}`,
    title: `Storytelling Editing Tip #${index}`,
    caption: `Practical breakdown for stronger retention #${index}`,
    thumb_r2_url: `https://cdn.example.com/eor_${index}.webp`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 60_000 + index * 1_500,
    likes: 3_100 + index * 90,
    comments: 120 + index * 4,
    outlier_score: 2.8,
    outlier_basis: 'creator_median',
    source_type: 'niche_search',
    engagement_rate: 5.2,
    posted_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
    niche_tags: ['storytelling', 'editing'],
    niche_clusters: ['storytelling', 'editing'],
    trend_keywords: ['hooks', 'editing'],
    search_tags: ['rel:85', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    video_format_confidence: 0.9,
    verified_niche: 'content_creation',
    language: 'en',
    is_low_craft: false,
    is_shock_or_graphic: false,
    ...overrides,
  };
}

test('mergeIncomingBatchWithRelaxFallback keeps all 12 unique shortcodes instead of dropping 5 creator-colliding reels', () => {
  const incoming = [
    { shortcode: 'R01', creator_handle: 'c1' },
    { shortcode: 'R02', creator_handle: 'c2' },
    { shortcode: 'R03', creator_handle: 'c3' },
    { shortcode: 'R04', creator_handle: 'c4' },
    { shortcode: 'R05', creator_handle: 'c5' },
    { shortcode: 'R06', creator_handle: 'c6' },
    { shortcode: 'R07', creator_handle: 'c7' },
    // 5 more unseen reels from creators already present in R01..R07
    { shortcode: 'R08', creator_handle: 'c1' },
    { shortcode: 'R09', creator_handle: 'c2' },
    { shortcode: 'R10', creator_handle: 'c3' },
    { shortcode: 'R11', creator_handle: 'c4' },
    { shortcode: 'R12', creator_handle: 'c7' },
    // Duplicate shortcode must still be stripped
    { shortcode: 'R03', creator_handle: 'c3' },
  ];

  const { merged, addedCount } = mergeIncomingBatchWithRelaxFallback([], incoming, 15);
  assert.equal(addedCount, 12);
  assert.equal(merged.length, 12);
  assert.deepEqual(
    merged.slice(0, 7).map((r) => r.shortcode),
    ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07'],
    'Creator-diverse items must appear first'
  );
  // Avoid back-to-back identical creators when transitioning into the remaining 5
  for (let i = 1; i < merged.length; i += 1) {
    assert.notEqual(
      merged[i].creator_handle,
      merged[i - 1].creator_handle,
      `Adjacent creators collided at index ${i}: ${merged[i].creator_handle}`
    );
  }
});

test('serveVideoRadarV2Feed reports honest hasMore=true while eligible vault reels remain and hasMore=false only when all matching reels are rendered', async () => {
  const eighteenRows = Array.from({ length: 18 }, (_, i) => makeMockReelRow(i + 1));

  const makeQuery = () => {
    const q: Record<string, any> = {
      select: () => q,
      overlaps: () => q,
      in: () => q,
      or: () => q,
      not: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      range: async () => ({ data: eighteenRows, error: null }),
      limit: async () => ({ data: eighteenRows, error: null }),
      upsert: async () => ({ data: null, error: null }),
    };
    return q;
  };
  const mockSupabase = {
    from: (table: string) => {
      if (table === 'global_reels') return makeQuery();
      return {
        select: () => makeQuery(),
        upsert: async () => ({ data: null, error: null }),
      };
    },
  } as any;

  const page1 = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_eor',
      profileId: 'default',
      scope: 'discover',
      primaryNiche: 'Storytelling & Editing',
      batchSize: 12,
      page: 1,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
    }
  );

  assert.equal(page1.reels.length, 12);
  assert.equal(page1.scoutingInProgress, false);
  assert.equal(
    page1.hasMore,
    true,
    'Paid passive cache-only read must return hasMore=true while 6 eligible vault reels remain'
  );

  const page2 = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_eor',
      profileId: 'default',
      scope: 'discover',
      primaryNiche: 'Storytelling & Editing',
      batchSize: 12,
      page: 2,
      sessionShownShortcodes: page1.reels.map((r) => r.shortcode),
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
    }
  );

  assert.equal(page2.reels.length, 6);
  assert.equal(
    page2.hasMore,
    false,
    'Once all 18/18 matching vault reels are rendered in session, hasMore must honestly report false'
  );
});

test('countMatchingUnseenInDeck and shuffleUnseenDeck accurately distinguish unshown unseen reels', () => {
  const storage = createMemoryStorage();
  const deckKey = 'deck:eor:test';
  const all12 = Array.from({ length: 12 }, (_, i) =>
    makeMockReelRow(i + 1) as unknown as GlobalReelItem
  );
  const visible7 = all12.slice(0, 7);

  saveDeckSnapshot(
    deckKey,
    {
      loadedReels: visible7,
      unseenDeck: all12,
      mergeUnseen: true,
      scrollTop: 420,
      hasMore: true,
      nextPage: 2,
    },
    { storage }
  );

  const totalUnseen = countMatchingUnseenInDeck(deckKey, undefined, { storage });
  const unshownUnseen = countMatchingUnseenInDeck(deckKey, undefined, {
    storage,
    excludeShortcodes: visible7.map((r) => r.shortcode),
  });
  assert.equal(totalUnseen, 12);
  assert.equal(unshownUnseen, 5);

  const drained = shuffleUnseenDeck(deckKey, undefined, 12, {
    storage,
    excludeShortcodes: visible7.map((r) => r.shortcode),
  });
  assert.equal(drained.batch.length, 5);
  assert.equal(drained.remainingUnseenCount, 0);
  const visibleSet = new Set(visible7.map((r) => r.shortcode));
  for (const r of drained.batch) {
    assert.equal(visibleSet.has(r.shortcode), false);
  }
});

test('VideoRadarPrefetchController pauses empty cache-only prefetch while keeping scroll replenish armed', async () => {
  const triggerSources: Array<string | undefined> = [];
  const loadedBatches: string[][] = [];

  const ctrl = new VideoRadarPrefetchController({
    fetchNextBatch: async (req) => {
      triggerSources.push(req.triggerSource);
      if (req.triggerSource === 'prefetch') {
        return {
          reels: [],
          hasMore: false,
          allowLiveReplenish: true,
          scoutingInProgress: false,
          keysExhausted: false,
          nextPage: 2,
        };
      }
      return {
        reels: [{ shortcode: 'REPLENISHED_1' }, { shortcode: 'REPLENISHED_2' }],
        hasMore: true,
        scoutingInProgress: false,
        keysExhausted: false,
        nextPage: 3,
      };
    },
    onBatchReady: ({ newReels }) => {
      loadedBatches.push(newReels.map((r) => r.shortcode));
    },
  });

  await ctrl.registerInitialBatch('v-replenish', [{ shortcode: 'INIT_A' }], {
    hasMore: true,
    autoPrefetchBatch1: true,
  });

  assert.deepEqual(triggerSources, ['prefetch']);
  assert.equal(ctrl.getSnapshot().hasMore, true, 'Empty prefetch with allowLiveReplenish must keep scroll armed');

  // Repeated background visible trigger while paused must not loop
  await ctrl.onBatchFirstCardVisible(0);
  assert.deepEqual(triggerSources, ['prefetch']);

  // Active bottom scroll cleanly invokes triggerSource="scroll" and loads Batch 1
  const scrollResult = await ctrl.attachOrLoadNext({ freshPull: false, manualTrigger: false });
  assert.equal(scrollResult?.addedCount, 2);
  assert.deepEqual(triggerSources, ['prefetch', 'scroll']);
  assert.deepEqual(loadedBatches, [['REPLENISHED_1', 'REPLENISHED_2']]);
});

test('executeHybridRadarScout strictly advances search page cursors across repeated pulls even with requestedPage=1', async () => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Cinematic Filmmaking',
    targetLanguage: 'English',
  });
  const queryPagesSeen = new Map<string, number[]>();

  const makeMockSupabase = () => {
    const q: Record<string, any> = {
      select: () => q,
      eq: () => q,
      in: () => q,
      gte: () => q,
      order: () => q,
      limit: async () => ({ data: [], error: null }),
      upsert: async () => ({ data: null, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
    };
    return { from: () => q } as any;
  };

  const runPull = async (idx: number) =>
    executeHybridRadarScout({
      plan,
      scope: 'my_niche',
      freshPull: true,
      manualTrigger: true,
      explicitPull: true,
      mode: 'cold_wave',
      source: 'explicit_pull',
      requestedPage: 1,
      deps: {
        supabase: makeMockSupabase(),
        skipR2Mirror: true,
        skipVisionClassification: true,
        scrapeJsonImpl: async (pathAndQuery: string) => {
          const url = new URL(`https://example.com${pathAndQuery}`);
          const q = url.searchParams.get('query') || url.searchParams.get('handle') || 'unknown';
          const page = Number(url.searchParams.get('page') || '0');
          if (pathAndQuery.includes('/reels/search') && page > 0) {
            const list = queryPagesSeen.get(q) || [];
            list.push(page);
            queryPagesSeen.set(q, list);
          }
          return {
            reels: [
              {
                code: `ADV_${idx}_${page}_${q.replace(/\s+/g, '_')}`,
                user: { username: `adv_creator_${idx}_${page}` },
                caption: { text: `Cinematic filmmaking lighting setup tip #${idx}-${page}` },
                play_count: 65_000,
                like_count: 3_200,
                comment_count: 110,
                taken_at: Math.floor((Date.now() - 86_400_000) / 1000),
              },
            ],
          };
        },
        nicheClassifierDeps: {
          modelImpl: async () => [],
        },
      },
    });

  await runPull(1);
  // Simulate repeating pulls cycling back over the same query pool
  for (let i = 2; i <= 6; i += 1) {
    await runPull(i);
  }

  let sawStrictAdvance = false;
  for (const pages of queryPagesSeen.values()) {
    if (pages.length >= 2) {
      for (let i = 1; i < pages.length; i += 1) {
        if (pages[i] > pages[i - 1]) {
          sawStrictAdvance = true;
        }
      }
    }
  }
  assert.equal(sawStrictAdvance, true, 'Repeated pulls must advance query page cursors instead of pinning to page 1');
});
