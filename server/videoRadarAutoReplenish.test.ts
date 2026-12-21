import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  executeHybridRadarScout,
  recordNicheAutoScoutTimestamp,
  serveVideoRadarV2Feed,
} from '../src/services/radar/index.ts';

function makeMockReelRow(index: number, prefix = 'AR') {
  return {
    shortcode: `${prefix}_${String(index).padStart(2, '0')}`,
    permalink: `https://www.instagram.com/reel/${prefix}_${String(index).padStart(2, '0')}/`,
    creator_handle: `creator_${prefix.toLowerCase()}_${index}`,
    title: `Filmmaking Lighting Tip #${index}`,
    caption: `Clean key light breakdown #${index}`,
    thumb_r2_url: `https://cdn.example.com/${prefix}_${index}.webp`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 75_000 + index * 1_000,
    likes: 3_500 + index * 80,
    comments: 120 + index,
    outlier_score: 2.9,
    outlier_basis: 'creator_median',
    source_type: 'niche_search',
    engagement_rate: 4.8,
    posted_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
    niche_tags: ['filmmaking', 'lighting'],
    niche_clusters: ['filmmaking', 'lighting'],
    trend_keywords: ['lighting', 'camera'],
    search_tags: ['rel:85', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    video_format_confidence: 0.9,
    verified_niche: 'content_creation',
    language: 'en',
    is_low_craft: false,
    is_shock_or_graphic: false,
  };
}

test('paid scroll autoReplenish bypasses 15m passive cooldown to replenish unseen reels while background prefetch stays blocked', async () => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Lighting',
    targetLanguage: 'English',
  });
  const cooldownKey = `${plan.nicheKey}:${plan.targetLanguageCode || 'en'}`;
  recordNicheAutoScoutTimestamp(plan);

  const insertedRows: Array<Record<string, unknown>> = [];
  let scrapeCallCount = 0;

  const makeMockSupabase = () => {
    const q: Record<string, any> = {
      select: () => q,
      overlaps: () => q,
      in: () => q,
      or: () => q,
      not: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      range: async () => ({ data: [...insertedRows], error: null }),
      limit: async () => ({ data: [...insertedRows], error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      upsert: async (rows: any) => {
        const list = Array.isArray(rows) ? rows : [rows];
        for (const r of list) {
          if (r?.shortcode && !insertedRows.some((x) => x.shortcode === r.shortcode)) {
            insertedRows.push({
              ...makeMockReelRow(insertedRows.length + 1, 'REPL'),
              ...r,
              is_low_craft: false,
              is_shock_or_graphic: false,
            });
          }
        }
        return { data: null, error: null };
      },
    };
    return {
      from: (table: string) => {
        if (table === 'global_reels') return q;
        return {
          ...q,
          range: async () => ({ data: [], error: null }),
          limit: async () => ({ data: [], error: null }),
          upsert: async () => ({ data: null, error: null }),
        };
      },
    } as any;
  };

  const mockSupabase = makeMockSupabase();

  // 1. Background prefetch with 15m passive cooldown active must NOT hit ScrapeCreators
  const prefetchRes = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_ar',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Lighting',
      targetLanguage: 'English',
      batchSize: 12,
      page: 2,
      allowLiveScout: false,
      backgroundPrefetch: true,
      autoReplenish: false,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      runColdScoutImpl: async () => {
        scrapeCallCount += 1;
        return {
          reelsInserted: 0,
          callsUsed: 0,
          apiCallsMade: 0,
          savedReels: [],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 0,
          adjacentCraftSavedCount: 0,
          filteredOffLanguageCount: 0,
          filteredLowCraftCount: 0,
          filteredShockCount: 0,
          filteredMemeSpamCount: 0,
          queriesUsed: [],
          keysExhausted: false,
          rateLimited: false,
          cooldownBlocked: true,
        };
      },
      triggerBackgroundScoutImpl: () => ({
        triggered: false,
        inFlight: false,
        onCooldown: true,
        guardKey: cooldownKey,
        promise: null,
      }),
    }
  );
  assert.equal(prefetchRes.reels.length, 0);
  assert.equal(scrapeCallCount, 0, 'Passive background prefetch must respect 15m cooldown');

  // 2. Active paid scroll autoReplenish=true MUST trigger bounded scout even inside 15m passive cooldown
  // (HTTP /api/reels/load-more promotes paid non-prefetch autoReplenish=true -> allowLiveScout: true)
  const replenishRes = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_ar',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking & Lighting',
      targetLanguage: 'English',
      batchSize: 12,
      page: 2,
      allowLiveScout: true,
      backgroundPrefetch: false,
      autoReplenish: true,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      runColdScoutImpl: async (opts) => {
        scrapeCallCount += 1;
        return executeHybridRadarScout({
          ...opts,
          deps: {
            supabase: mockSupabase,
            skipR2Mirror: true,
            skipVisionClassification: true,
            scrapeJsonImpl: async (pathAndQuery: string) => {
              const url = new URL(`https://example.com${pathAndQuery}`);
              const page = Number(url.searchParams.get('page') || '1');
              const tag = (url.searchParams.get('query') || 'item').slice(0, 6).replace(/\W+/g, '_');
              return {
                reels: Array.from({ length: 4 }, (_, idx) => ({
                  code: `REPL_P${page}_${tag}_${idx}_${scrapeCallCount}`,
                  user: { username: `creator_rep_${page}_${tag}_${idx}` },
                  display_url: `https://cdn.example.com/repl_${page}_${tag}_${idx}.jpg`,
                  caption: { text: `Filmmaking lighting key setup breakdown #${idx}` },
                  play_count: 85_000 + idx * 2000,
                  like_count: 4_100 + idx * 100,
                  comment_count: 140 + idx,
                  taken_at: Math.floor((Date.now() - 86_400_000) / 1000),
                })),
              };
            },
            nicheClassifierDeps: {
              modelImpl: async () => [],
            },
          },
        });
      },
      triggerBackgroundScoutImpl: () => ({
        triggered: false,
        inFlight: false,
        onCooldown: true,
        guardKey: cooldownKey,
        promise: null,
      }),
    }
  );

  assert.equal(scrapeCallCount, 1, 'Paid scroll autoReplenish must trigger bounded live replenishment wave');
  assert.ok(replenishRes.reels.length > 0, 'Replenished wave must return fresh unseen reels');
  assert.equal(replenishRes.hasMore, true, 'Successful autoReplenish batch must keep hasMore=true');
});

test('VideoRadar layout contracts enforce zero footer dead-end retry buttons, sticky mobile header reveal, and no snap-mandatory', () => {
  const feedSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ReelsResearchFeedView.tsx'),
    'utf8'
  );
  const shellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/layout/WorkspaceShell.tsx'),
    'utf8'
  );
  const revealHookSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/hooks/useScrollRevealHeader.ts'),
    'utf8'
  );

  assert.equal(
    feedSrc.includes('videoradar-footer-load-unseen-btn'),
    false,
    'Normal discovery footer must not render manual Load More Unseen stop button'
  );
  assert.equal(
    feedSrc.includes('videoradar-pull-fresh-footer'),
    false,
    'Normal discovery footer must not render manual Pull Fresh Videos dead-end bar'
  );
  assert.ok(
    feedSrc.includes('appendUnshownFromDeck(12)'),
    'Scrolling discovery loadMore must automatically drain local unseen deck items'
  );

  assert.equal(
    shellSrc.includes('disabled: isVideoRadarVisible'),
    false,
    'Mobile top header scroll-up reveal must remain active on VideoRadar'
  );
  assert.equal(
    shellSrc.includes('snap-mandatory'),
    false,
    'WorkspaceShell must never use snap-mandatory'
  );
  assert.ok(
    shellSrc.includes("fullViewportContent ? 'absolute top-0 inset-x-0' : 'sticky top-0'"),
    'Mobile reveal header must remain sticky top-0 on VideoRadar so scroll-up reveals it anywhere on the feed'
  );
  assert.ok(
    revealHookSrc.includes("primary.getAttribute('data-snap-assisting') === 'true'"),
    'useScrollRevealHeader must ignore micro center-snap assist deltas'
  );
});
