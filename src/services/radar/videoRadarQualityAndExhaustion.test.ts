import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyStrictRadarFilters,
  buildDnaRadarPlan,
  classifyReelsFormatWithVision,
  clearDnaRadarPlanCacheForTests,
  clearFormatClassifierStateForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  CLUSTER_SCOUT_COOLDOWN_MS,
  CLUSTER_SCOUT_LOW_POOL_COOLDOWN_MS,
  computeRadarOutlierBoost,
  deriveFallbackClustersFromPlan,
  evaluateScoutedReelQualityFloor,
  executeHybridRadarScout,
  filterAndNormalizeScoutedReel,
  hasPositiveTopicalRelevanceForClusters,
  isDomainMismatchForClusters,
  normalizeDomainMatchText,
  selectStrongestRecentCreatorReels,
  serveVideoRadarV2Feed,
  triggerBackgroundFormatBackfill,
  triggerBackgroundRadarScout,
  V2_DB_FETCH_LIMIT,
  type RadarScoutReelRow,
} from './index.ts';
import {
  getVideoRadarOutlierBadgeState,
  isTrueOutlierScore,
  OUTLIER_BADGE_MIN_MULTIPLIER,
} from '../../types/reelsFeed.ts';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function makeFitnessReel(overrides: Partial<RadarScoutReelRow> & { shortcode: string }): RadarScoutReelRow {
  const { shortcode, ...rest } = overrides;
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: `fitcreator_${shortcode}`,
    title: '3 hypertrophy squat cues for bigger quads',
    caption:
      'Stop rushing your gym squat eccentric. Use these 3 hypertrophy lifting cues for strength and muscle growth.',
    thumb_r2_url: 'https://r2.youtumax.com/thumb.jpg',
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 42_000,
    likes: 2_100,
    comments: 95,
    outlier_score: 2.3,
    outlier_basis: 'niche',
    source_type: 'niche_trend',
    engagement_rate: 5.2,
    posted_at: daysAgoIso(5),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['fitness-performance'],
    trend_keywords: ['fitness-performance'],
    search_tags: ['fitness-performance'],
    video_format: 'tutorial_breakdown',
    format_source: 'ai_vision',
    format_confidence: 0.9,
    niche_clusters: ['fitness-performance'],
    language: 'en',
    scout_channel: 'open_discovery',
    serve_count: 0,
    last_served_at: null,
    is_low_craft: false,
    ...rest,
  };
}

function createMockSupabase(initialReels: RadarScoutReelRow[]) {
  const seenRows: Array<{ user_id: string; video_id: string }> = [];
  const upsertedCreators: Array<Record<string, unknown>> = [];
  const updatedReels: Array<{ shortcode: string; payload: Record<string, unknown> }> = [];
  const selectQueries: Array<{
    table: string;
    columns: string;
    orClauses: string[];
    limit: number | null;
  }> = [];

  const mock = {
    from(table: string) {
      if (table === 'global_reels') {
        let selectedColumns = '*';
        const orClauses: string[] = [];
        let limitVal: number | null = null;
        let gteViews: number | null = null;
        let overlapsClusters: string[] | null = null;
        let eqFormat: string | null = null;
        let pendingUpdate: Record<string, unknown> | null = null;
        let eqShortcode: string | null = null;

        const executeSelect = async () => {
          selectQueries.push({
            table,
            columns: selectedColumns,
            orClauses: [...orClauses],
            limit: limitVal,
          });
          let rows = [...initialReels];
          if (overlapsClusters && overlapsClusters.length > 0) {
            rows = rows.filter((r) =>
              (r.niche_clusters || []).some((c) => overlapsClusters!.includes(c))
            );
          }
          if (gteViews !== null) {
            rows = rows.filter((r) => Number(r.views || 0) >= gteViews!);
          }
          if (eqFormat) {
            rows = rows.filter((r) => r.video_format === eqFormat);
          }
          for (const clause of orClauses) {
            if (clause.includes('video_format.is.null')) {
              rows = rows.filter((r) => !r.video_format || r.video_format === 'unclassified');
            } else if (clause.includes('format_source.is.null')) {
              rows = rows.filter(
                (r) =>
                  !r.format_source ||
                  r.format_source === 'heuristic' ||
                  r.format_source === 'ai_text'
              );
            }
          }
          if (limitVal !== null) {
            rows = rows.slice(0, limitVal);
          }
          return { data: rows, error: null };
        };

        const builder: Record<string, unknown> = {
          select(cols: string) {
            selectedColumns = cols;
            return builder;
          },
          overlaps(_col: string, vals: string[]) {
            overlapsClusters = vals;
            return builder;
          },
          eq(col: string, val: unknown) {
            if (col === 'video_format') eqFormat = String(val);
            if (col === 'shortcode') eqShortcode = String(val);
            return builder;
          },
          neq() {
            return builder;
          },
          gte(col: string, val: number) {
            if (col === 'views') gteViews = val;
            return builder;
          },
          or(clause: string) {
            orClauses.push(clause);
            return builder;
          },
          order() {
            return builder;
          },
          limit(n: number) {
            limitVal = n;
            return builder;
          },
          update(payload: Record<string, unknown>) {
            pendingUpdate = payload;
            return builder;
          },
          upsert() {
            return Promise.resolve({ data: [], error: null });
          },
          then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
            if (pendingUpdate) {
              if (eqShortcode) {
                updatedReels.push({ shortcode: eqShortcode, payload: pendingUpdate });
              }
              return Promise.resolve({ data: null, error: null }).then(resolve, reject);
            }
            return executeSelect().then(resolve, reject);
          },
        };
        return builder;
      }

      if (table === 'global_creators') {
        const builder: Record<string, unknown> = {
          select() {
            return builder;
          },
          overlaps() {
            return builder;
          },
          or() {
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return Promise.resolve({ data: [], error: null });
          },
          upsert(rows: Array<Record<string, unknown>>) {
            if (Array.isArray(rows)) upsertedCreators.push(...rows);
            return Promise.resolve({ data: rows, error: null });
          },
        };
        return builder;
      }

      if (table === 'user_seen_videos') {
        const builder: Record<string, unknown> = {
          select() {
            return builder;
          },
          eq() {
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return Promise.resolve({ data: seenRows, error: null });
          },
          upsert(rows: Array<{ user_id: string; video_id: string }>) {
            seenRows.push(...rows);
            return Promise.resolve({ data: rows, error: null });
          },
        };
        return builder;
      }

      // Default no-op table (taste, plans, etc.)
      const noopBuilder: Record<string, unknown> = {
        select() {
          return noopBuilder;
        },
        eq() {
          return noopBuilder;
        },
        order() {
          return noopBuilder;
        },
        limit() {
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle() {
          return Promise.resolve({ data: null, error: null });
        },
        upsert() {
          return Promise.resolve({ data: null, error: null });
        },
      };
      return noopBuilder;
    },
  };

  return {
    supabase: mock as unknown as SupabaseClient,
    seenRows,
    upsertedCreators,
    updatedReels,
    selectQueries,
  };
}

function resetAllRadarState() {
  clearDnaRadarPlanCacheForTests();
  clearRadarSeenMemoryForTests();
  clearRadarScoutStateForTests();
  clearRadarFeedRankerCachesForTests();
  clearFormatClassifierStateForTests();
}

// ============================================================================
// 1. NO 11-VIDEO PREMATURE EXHAUSTION WALL + PROGRESSIVE excludeHandles RELAX
// ============================================================================

test('1a. Progressive excludeHandles relaxation (30 -> 12 -> 5) prevents premature exhaustion while preserving seen/creator/filter strictness', async () => {
  resetAllRadarState();

  assert.equal(V2_DB_FETCH_LIMIT, 350, 'DB fetch limit must be raised to 350');

  // 16 distinct creators with valid fitness reels (unseen), plus 14 handles excluded on top of 16
  const reels: RadarScoutReelRow[] = Array.from({ length: 16 }, (_, idx) =>
    makeFitnessReel({
      shortcode: `FIT_${idx + 1}`,
      creator_handle: `coach_${idx + 1}`,
      views: 30_000 + idx * 1_500,
      outlier_score: 2.0 + (idx % 3) * 0.4,
      scout_channel: idx % 3 === 0 ? 'creator_match' : 'open_discovery',
    })
  );

  const { supabase, selectQueries } = createMockSupabase(reels);

  // Client passes 30 recent handles: the 5 most recent (coach_1..coach_5) MUST stay excluded,
  // while older handles (coach_6..coach_16) can progressively relax so we don't hit an 11-video wall.
  const excludeHandles = [
    ...Array.from({ length: 14 }, (_, i) => `coach_${i + 1}`),
    ...Array.from({ length: 16 }, (_, i) => `other_creator_${i + 1}`),
  ];

  let bgScoutLowPoolArg: boolean | undefined;
  const result = await serveVideoRadarV2Feed(
    {
      userId: 'user-no-wall',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 10,
      excludeHandles,
      excludeIds: ['FIT_16'], // Seen video MUST NEVER be relaxed
      scope: 'my_niche',
      formatFilter: 'all',
      minViews: 0,
    },
    {
      supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      // Simulate active cooldown on background scout while API keys are still healthy
      triggerBackgroundScoutImpl: (args) => {
        bgScoutLowPoolArg = args.lowPool;
        return { triggered: false, inFlight: false, onCooldown: true, promise: null };
      },
    }
  );

  // Verify DB query used raised fetch limit (350)
  const globalReelSelect = selectQueries.find((q) => q.table === 'global_reels');
  assert.ok(globalReelSelect && globalReelSelect.limit === 350);

  // Must return a full 10-card batch instead of collapsing to 1-2 cards
  assert.equal(result.reels.length, 10, 'Progressive excludeHandles relaxation should fill the batch');

  // Strict invariants NEVER relaxed:
  // 1) Seen video FIT_16 must NOT appear
  assert.ok(!result.reels.some((r) => r.shortcode === 'FIT_16'), 'Seen reel must never be returned');
  // 2) Top 5 most recent excludeHandles (coach_1..coach_5) remain strictly excluded
  const top5Excluded = new Set(['coach_1', 'coach_2', 'coach_3', 'coach_4', 'coach_5']);
  for (const r of result.reels) {
    assert.ok(!top5Excluded.has(r.creator_handle), `Top-5 recent creator ${r.creator_handle} must stay excluded`);
  }
  // 3) Max 1 reel per creator in the batch
  const uniqueBatchCreators = new Set(result.reels.map((r) => r.creator_handle));
  assert.equal(uniqueBatchCreators.size, result.reels.length, 'Max 1 reel per creator per batch');

  // 4) hasMore remains TRUE with scoutingInProgress=true even while scout is on cooldown (!keysExhausted)
  assert.equal(result.hasMore, true, 'hasMore must stay true while replenishment is eligible/on cooldown');
  assert.equal(result.scoutingInProgress, true, 'scoutingInProgress must be true when replenishment is active/on cooldown');
  assert.equal(bgScoutLowPoolArg, true, 'lowPool flag must pass to background scout when unique creators < 12');
});

test('1b. needsColdWave uses effective post-dedup unique creators & low-pool cooldown shortens from 3m to 45s', async () => {
  resetAllRadarState();

  assert.equal(CLUSTER_SCOUT_COOLDOWN_MS, 3 * 60_000);
  assert.equal(CLUSTER_SCOUT_LOW_POOL_COOLDOWN_MS, 45_000);

  // 10 unseen reels, but all from only 2 unique creators -> effective unique creators = 2 < 6 -> MUST trigger cold wave
  const duplicateCreatorReels: RadarScoutReelRow[] = Array.from({ length: 10 }, (_, idx) =>
    makeFitnessReel({
      shortcode: `DUP_${idx + 1}`,
      creator_handle: idx % 2 === 0 ? 'solo_creator_a' : 'solo_creator_b',
    })
  );
  const { supabase } = createMockSupabase(duplicateCreatorReels);

  let coldScoutCalled = false;
  let coldScoutLowPool: boolean | undefined;

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-cold-dedup',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 10,
      scope: 'my_niche',
    },
    {
      supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      runColdScoutImpl: async (args) => {
        coldScoutCalled = true;
        coldScoutLowPool = args.lowPool;
        return {
          savedReels: [
            makeFitnessReel({ shortcode: 'COLD_1', creator_handle: 'fresh_fit_1' }),
            makeFitnessReel({ shortcode: 'COLD_2', creator_handle: 'fresh_fit_2' }),
          ],
          creatorMatchSavedCount: 0,
          openDiscoverySavedCount: 2,
          adjacentCraftSavedCount: 0,
          apiCallsMade: 1,
          queriesUsed: ['fitness training'],
          filteredOffLanguageCount: 0,
          filteredMemeSpamCount: 0,
          keysExhausted: false,
          rateLimited: false,
        };
      },
      triggerBackgroundScoutImpl: () => ({ triggered: true, inFlight: true, onCooldown: false, promise: null }),
    }
  );

  assert.equal(coldScoutCalled, true, 'Duplicate reels from 2 creators must still trigger cold wave');
  assert.equal(coldScoutLowPool, true);
  assert.equal(res.reels.length, 4); // 2 DB creators + 2 fresh cold creators (1 per creator)

  // Verify triggerBackgroundRadarScout reports onCooldown cleanly on immediate second call
  const plan = buildDnaRadarPlan({ primaryNiche: 'Fitness & Strength' });
  const firstTrigger = triggerBackgroundRadarScout({
    plan,
    scope: 'my_niche',
    lowPool: true,
    deps: {
      supabase: null,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async () => ({ reels: [], users: [] }),
    },
  });
  assert.equal(firstTrigger.triggered, true);
  await firstTrigger.promise;

  const secondTrigger = triggerBackgroundRadarScout({
    plan,
    scope: 'my_niche',
    lowPool: true,
    deps: { supabase: null },
  });
  assert.equal(secondTrigger.triggered, false);
  assert.equal(secondTrigger.onCooldown, true);
});

// ============================================================================
// 2. QUALITY, VIEW & RECENCY FLOORS + OUTLIER BOOST FIX
// ============================================================================

test('2a. Default discovery floor rejects 122-view, 236-view, 9mo 822-view flops when minViews=All while keeping fresh outliers & evergreens', () => {
  const rows: RadarScoutReelRow[] = [
    makeFitnessReel({ shortcode: 'FLOP_122', views: 122, outlier_score: 0.4, posted_at: daysAgoIso(4) }),
    makeFitnessReel({ shortcode: 'FLOP_236', views: 236, outlier_score: 0.5, posted_at: daysAgoIso(3) }),
    makeFitnessReel({ shortcode: 'STALE_822', views: 822, outlier_score: 0.5, posted_at: daysAgoIso(270) }),
    makeFitnessReel({ shortcode: 'STALE_15K', views: 15_000, outlier_score: 1.4, posted_at: daysAgoIso(180) }),
    makeFitnessReel({ shortcode: 'GOOD_4200', views: 4_200, outlier_score: 1.3, posted_at: daysAgoIso(10) }),
    makeFitnessReel({ shortcode: 'FRESH_OUTLIER', views: 900, outlier_score: 1.8, posted_at: daysAgoIso(3) }),
    makeFitnessReel({ shortcode: 'EVERGREEN_80K', views: 80_000, outlier_score: 3.1, posted_at: daysAgoIso(210) }),
  ];

  const filtered = applyStrictRadarFilters(rows, {
    minViews: 0,
    formatFilter: 'all',
    targetClusters: ['fitness-performance'],
  });
  const keptCodes = filtered.map((r) => r.shortcode);

  assert.deepEqual(keptCodes, ['GOOD_4200', 'FRESH_OUTLIER', 'EVERGREEN_80K']);
});

test('2b. Ingestion quality floor rejects low-view/underperforming flops, Track A selects strongest recent reels, and outlier < 1.0 gets 0 boost', () => {
  // Flop after 48h (< 1500 views) -> rejected
  const lowViewFlop = evaluateScoutedReelQualityFloor({
    views: 236,
    outlierScore: 0.4,
    engagementRate: 0.9,
    postedAt: daysAgoIso(5),
  });
  assert.equal(lowViewFlop.reject, true);
  assert.equal(lowViewFlop.isLowCraft, true);

  // Underperforming low-view reel (< 5000 views, outlier < 0.5, engagement < 1.5%) -> rejected
  const lowOutlierFlop = evaluateScoutedReelQualityFloor({
    views: 3_100,
    outlierScore: 0.4,
    engagementRate: 0.7,
    postedAt: daysAgoIso(12),
  });
  assert.equal(lowOutlierFlop.reject, true);
  assert.equal(lowOutlierFlop.isLowCraft, true);

  // Stale > 120d with < 50K views -> rejected
  const staleFlop = evaluateScoutedReelQualityFloor({
    views: 12_000,
    outlierScore: 1.6,
    engagementRate: 5.2,
    postedAt: daysAgoIso(200),
  });
  assert.equal(staleFlop.reject, true);

  // Strong recent reel -> accepted
  const strongReel = evaluateScoutedReelQualityFloor({
    views: 18_500,
    outlierScore: 2.1,
    engagementRate: 5.2,
    postedAt: daysAgoIso(8),
  });
  assert.equal(strongReel.reject, false);
  assert.equal(strongReel.isLowCraft, false);

  // Track A selection prefers strongest recent reels over blind first-12 chronological duds
  const creatorReels = [
    ...Array.from({ length: 12 }, (_, i) => ({
      shortcode: `DUD_${i}`,
      permalink: `https://www.instagram.com/reel/DUD_${i}/`,
      creatorHandle: 'fitcoach',
      creatorFullName: 'Fit Coach',
      creatorAvatarUrl: '',
      title: `Clip ${i}`,
      caption: 'Gym clip',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 250 + i * 20,
      likes: 8,
      comments: 1,
      engagementRate: 3.1,
      postedAt: daysAgoIso(3 + i),
    })),
    {
      shortcode: 'HIT_1',
      permalink: 'https://www.instagram.com/reel/HIT_1/',
      creatorHandle: 'fitcoach',
      creatorFullName: 'Fit Coach',
      creatorAvatarUrl: '',
      title: 'Heavy squat guide',
      caption: 'Barbell squat hypertrophy',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 85_000,
      likes: 4_800,
      comments: 210,
      engagementRate: 5.9,
      postedAt: daysAgoIso(15),
    },
    {
      shortcode: 'HIT_2',
      permalink: 'https://www.instagram.com/reel/HIT_2/',
      creatorHandle: 'fitcoach',
      creatorFullName: 'Fit Coach',
      creatorAvatarUrl: '',
      title: 'Deadlift cue',
      caption: 'Strength deadlift form',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 44_000,
      likes: 2_100,
      comments: 80,
      engagementRate: 5.0,
      postedAt: daysAgoIso(20),
    },
  ];
  const picked = selectStrongestRecentCreatorReels(creatorReels, 4);
  assert.ok(picked.some((r) => r.shortcode === 'HIT_1'));
  assert.ok(picked.some((r) => r.shortcode === 'HIT_2'));
  assert.ok(!picked.some((r) => r.shortcode.startsWith('DUD_')), 'Low-view duds must be rejected by Track A selector');

  // Underperforming outlier_score < 1.0 MUST get 0 or negative boost (never +4.68!)
  assert.equal(computeRadarOutlierBoost(0.4, 2_500), -60);
  assert.equal(computeRadarOutlierBoost(0.5, 50_000), -24);
  assert.equal(computeRadarOutlierBoost(0.99, 10_000), 0);
  assert.ok(computeRadarOutlierBoost(2.4, 45_000) > 10);
});

// ============================================================================
// 3. OFF-NICHE LEAKAGE, UNDERSCORE REGEX FIX & SNOWBALL CONTAMINATION BLOCK
// ============================================================================

test('3a. Underscore normalization & broadened domain mismatch block @_nail_art_house_, @thesmartstudyhub, @sold_by_henrygalasso', () => {
  assert.equal(normalizeDomainMatchText('@_nail_art_house_'), 'nail art house');
  assert.equal(normalizeDomainMatchText('@sold_by_henrygalasso'), 'sold by henrygalasso');

  const offNicheRows = [
    {
      creator_handle: '_nail_art_house_',
      title: 'Clean chrome gel set tutorial',
      caption: 'Fresh builder gel and manicure routine #nails',
    },
    {
      creator_handle: 'thesmartstudyhub',
      title: 'How I memorize chapters fast',
      caption: 'Active recall flashcards for finals week exam prep',
    },
    {
      creator_handle: 'sold_by_henrygalasso',
      title: 'Tour this renovated colonial',
      caption: 'Just listed! Open house this Sunday #realtor',
    },
  ];

  for (const row of offNicheRows) {
    assert.equal(
      isDomainMismatchForClusters(row, ['fitness-performance']),
      true,
      `${row.creator_handle} must be blocked for fitness-performance`
    );
    assert.equal(
      isDomainMismatchForClusters(row, ['solo-filmmaking', 'creator-education']),
      true,
      `${row.creator_handle} must be blocked for solo-filmmaking / creator-education`
    );
  }

  // Should NOT block when user's target cluster genuinely matches that domain
  assert.equal(isDomainMismatchForClusters(offNicheRows[0], ['beauty-nail-art']), false);
  assert.equal(isDomainMismatchForClusters(offNicheRows[2], ['real-estate']), false);
});

test('3b. Track B gatekeeper blocks off-niche reels from cluster stamping & global_creators snowball upsert', async () => {
  resetAllRadarState();

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Fitness & Strength',
    targetLanguage: 'English',
  });

  const nowIso = new Date().toISOString();

  // Direct Track B filter check
  const blockedNail = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'NAIL_1',
      permalink: 'https://www.instagram.com/reel/NAIL_1/',
      creatorHandle: '_nail_art_house_',
      creatorFullName: 'Nail Art House',
      creatorAvatarUrl: '',
      title: 'How to stop lifting in 3 steps',
      caption: 'Prep your cuticles so builder gel never lifts #nailart',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 65_000,
      likes: 4_000,
      comments: 120,
      engagementRate: 6.3,
      postedAt: daysAgoIso(4),
    },
    plan,
    clusters: ['fitness-performance'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(blockedNail.accepted, false);

  const blockedGenericOffTopic = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'GEN_OFF_1',
      permalink: 'https://www.instagram.com/reel/GEN_OFF_1/',
      creatorHandle: 'random_vlogger_99',
      creatorFullName: 'Random Vlogger',
      creatorAvatarUrl: '',
      title: 'Weekend pottery kiln reveal',
      caption: 'Glazing ceramic mugs in the backyard studio all Sunday afternoon.',
      thumbSourceUrl: '',
      videoSourceUrl: '',
      views: 40_000,
      likes: 2_500,
      comments: 90,
      engagementRate: 6.5,
      postedAt: daysAgoIso(3),
    },
    plan,
    clusters: ['fitness-performance'],
    scoutChannel: 'open_discovery',
    nowIso,
  });
  assert.equal(blockedGenericOffTopic.accepted, false);
  assert.equal(
    hasPositiveTopicalRelevanceForClusters(
      {
        creator_handle: 'fit_science_lab',
        title: 'Best squat depth for quad hypertrophy',
        caption: 'Strength training biomechanics breakdown for gym lifters',
      },
      ['fitness-performance'],
      plan
    ),
    true
  );

  // End-to-end Track B scout run: off-niche creators must NOT be upserted into global_creators
  const { supabase, upsertedCreators } = createMockSupabase([]);
  const scoutResult = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    deps: {
      supabase,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async (pathAndQuery: string) => {
        if (pathAndQuery.includes('/search/profiles')) {
          return { users: [] };
        }
        return {
          reels: [
            {
              code: 'OFF_NAIL_99',
              user: { username: '_nail_art_house_' },
              caption: { text: 'Builder gel lifting fix for acrylic nails #nailart' },
              play_count: 95_000,
              like_count: 4_200,
              comment_count: 130,
              taken_at: Math.floor((Date.now() - 4 * 86_400_000) / 1000),
            },
            {
              code: 'OFF_STUDY_99',
              user: { username: 'thesmartstudyhub' },
              caption: { text: 'Study notes & flashcards for finals week exam prep' },
              play_count: 85_000,
              like_count: 3_900,
              comment_count: 88,
              taken_at: Math.floor((Date.now() - 3 * 86_400_000) / 1000),
            },
            {
              code: 'OFF_REALTY_99',
              user: { username: 'sold_by_henrygalasso' },
              caption: { text: 'Luxury open house listing tour with mortgage rate breakdown' },
              play_count: 72_000,
              like_count: 2_800,
              comment_count: 64,
              taken_at: Math.floor((Date.now() - 2 * 86_400_000) / 1000),
            },
            {
              code: 'VALID_FIT_1',
              user: { username: 'coach_hypertrophy' },
              caption: { text: '3 barbell squat cues for quad hypertrophy and strength in the gym' },
              play_count: 62_000,
              like_count: 3_500,
              comment_count: 140,
              taken_at: Math.floor((Date.now() - 3 * 86_400_000) / 1000),
            },
          ],
        };
      },
    },
  });

  assert.deepEqual(
    scoutResult.savedReels.map((r) => r.shortcode),
    ['VALID_FIT_1']
  );
  const upsertedHandles = upsertedCreators.map((c) => String(c.handle || ''));
  assert.ok(!upsertedHandles.includes('_nail_art_house_'));
  assert.ok(!upsertedHandles.includes('thesmartstudyhub'));
  assert.ok(!upsertedHandles.includes('sold_by_henrygalasso'));
  assert.ok(upsertedHandles.includes('coach_hypertrophy'));

  // Empty cluster fallback derives from Creator DNA instead of returning []
  const derived = deriveFallbackClustersFromPlan(
    {
      nicheClusters: [],
      adjacentClusters: [],
      primaryNiche: 'Strength Coaching',
      nicheKey: 'strength-coaching',
    },
    'my_niche'
  );
  assert.deepEqual(derived, ['strength-coaching']);
});

// ============================================================================
// 4. FORMAT CLASSIFIER: NO DOUBLE .or(), thumb_source_url, ai_text vs ai_vision, WARM-READ BACKFILL
// ============================================================================

test('4a. triggerBackgroundFormatBackfill never chains double .or(), selects thumb_source_url, and writes ai_text when thumb is null', async () => {
  resetAllRadarState();

  const rows: RadarScoutReelRow[] = [
    makeFitnessReel({
      shortcode: 'UNCLASS_1',
      video_format: 'unclassified',
      format_source: 'heuristic',
      thumb_r2_url: null,
      thumb_source_url: 'https://cdn.example.com/missing-thumb.jpg',
    }),
    makeFitnessReel({
      shortcode: 'HEUR_1',
      video_format: 'talking_head',
      format_source: 'heuristic',
      thumb_r2_url: 'https://r2.youtumax.com/valid-thumb.jpg',
    }),
  ];

  const { supabase, selectQueries, updatedReels } = createMockSupabase(rows);

  const backfill = triggerBackgroundFormatBackfill({
    supabase,
    forceBypassCooldown: true,
    fetchImpl: async (url) => {
      if (String(url).includes('valid-thumb.jpg')) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response('Not found', { status: 404 });
    },
    visionModelImpl: async ({ imageBase64 }) => ({
      format: imageBase64 ? 'cinematic_broll' : 'tutorial_breakdown',
      confidence: 0.88,
      has_visible_speaker: false,
      is_music_broll: Boolean(imageBase64),
    }),
  });

  assert.equal(backfill.triggered, true);
  const results = await backfill.promise;
  assert.ok(results && results.length === 2);

  // Verify NO query chained double `.or(...)` and every query selected `thumb_source_url`
  const reelBackfillQueries = selectQueries.filter((q) => q.table === 'global_reels');
  assert.ok(reelBackfillQueries.length >= 2, 'Should run Pass 1 (unclassified) and Pass 2 (heuristic/ai_text)');
  for (const q of reelBackfillQueries) {
    assert.ok(q.orClauses.length <= 1, `Query must NEVER chain double .or(); got ${q.orClauses.length}`);
    assert.ok(q.columns.includes('thumb_source_url'), 'Backfill query must select thumb_source_url');
  }

  // Missing thumb -> MUST write format_source = 'ai_text' (NEVER 'ai_vision')
  const unclassUpdate = updatedReels.find((u) => u.shortcode === 'UNCLASS_1');
  assert.ok(unclassUpdate);
  assert.equal(unclassUpdate.payload.format_source, 'ai_text');

  // Valid thumb -> writes format_source = 'ai_vision'
  const heurUpdate = updatedReels.find((u) => u.shortcode === 'HEUR_1');
  assert.ok(heurUpdate);
  assert.equal(heurUpdate.payload.format_source, 'ai_vision');
  assert.equal(heurUpdate.payload.video_format, 'cinematic_broll');

  // Direct classifyReelsFormatWithVision check confirms ai_text rows remain eligible for upgrade
  const upgradeRun = await classifyReelsFormatWithVision(
    [
      {
        shortcode: 'AI_TEXT_RETRY',
        title: 'Gym montage',
        caption: 'Heavy deadlifts in moody lighting',
        video_format: 'tutorial_breakdown',
        format_source: 'ai_text',
        thumb_r2_url: 'https://r2.youtumax.com/valid-thumb.jpg',
      },
    ],
    {
      supabase,
      fetchImpl: async () =>
        new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
      visionModelImpl: async () => ({
        format: 'cinematic_broll',
        confidence: 0.91,
        has_visible_speaker: false,
        is_music_broll: true,
      }),
    }
  );
  assert.equal(upgradeRun.length, 1);
  assert.equal(upgradeRun[0].source, 'ai_vision');
});

test('4b. Warm serveVideoRadarV2Feed triggers fire-and-forget format backfill when delivered cards lack ai_vision', async () => {
  resetAllRadarState();

  const warmRows: RadarScoutReelRow[] = Array.from({ length: 8 }, (_, idx) =>
    makeFitnessReel({
      shortcode: `WARM_${idx + 1}`,
      creator_handle: `warm_creator_${idx + 1}`,
      video_format: idx === 0 ? 'unclassified' : 'tutorial_breakdown',
      format_source: idx === 0 ? 'heuristic' : 'ai_vision',
    })
  );
  const { supabase } = createMockSupabase(warmRows);

  let backfillTriggerCalls = 0;
  await serveVideoRadarV2Feed(
    {
      userId: 'user-warm-backfill',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 6,
      scope: 'my_niche',
    },
    {
      supabase,
      skipR2Mirror: true,
      triggerBackgroundScoutImpl: () => ({ triggered: false, inFlight: false, onCooldown: true, promise: null }),
      triggerFormatBackfillImpl: () => {
        backfillTriggerCalls += 1;
        return { triggered: true, promise: null };
      },
    }
  );

  assert.equal(backfillTriggerCalls, 1, 'Warm feed read must trigger fire-and-forget backfill when non-ai_vision reels are served');
});

// ============================================================================
// 5. HONEST OUTLIER & TREND BADGE THRESHOLDS (>= 2.0x OUTLIER, 1.2x-1.99x TREND, < 1.2x CLEAN)
// ============================================================================

test('5. VideoRadar outlier badge renders bright amber OUTLIER at >= 2.0x, TREND at 1.2x-1.99x, and clean no-hype below 1.2x', () => {
  assert.equal(OUTLIER_BADGE_MIN_MULTIPLIER, 2.0);

  for (const lowScore of [0.2, 0.4, 0.5, 0.6, 0.9, 1.0, 1.19, 0, null, undefined]) {
    assert.equal(isTrueOutlierScore(lowScore), false, `${String(lowScore)} must NOT be marked as true outlier`);
    const badge = getVideoRadarOutlierBadgeState(lowScore);
    assert.equal(badge.isOutlier, false);
    assert.equal(badge.isTrend, false);
    assert.equal(badge.showBadge, false);
    assert.equal(badge.label, '');
    assert.ok(!badge.pillClass.includes('bg-[#22c55e]'), `Sub-2.0x score ${String(lowScore)} must not use outlier signal pill`);
    assert.equal(badge.footerValueClass, 'text-[#8a8f98]');
  }

  for (const trendScore of [1.2, 1.5, 1.8, 1.99]) {
    assert.equal(isTrueOutlierScore(trendScore), false, `${trendScore} must NOT be marked as true outlier`);
    const badge = getVideoRadarOutlierBadgeState(trendScore, { engagementRate: 3.1, likes: 500 });
    assert.equal(badge.isOutlier, false);
    assert.equal(badge.isTrend, true);
    assert.equal(badge.showBadge, true);
    assert.equal(badge.label, 'TREND');
    assert.equal(badge.footerValueClass, 'text-[#8a8f98]');
  }

  for (const highScore of [2.0, 2.4, 5.2]) {
    assert.equal(isTrueOutlierScore(highScore), true, `${highScore} must be marked as true outlier`);
    const badge = getVideoRadarOutlierBadgeState(highScore, { engagementRate: 4.5, likes: 1000 });
    assert.equal(badge.isOutlier, true);
    assert.equal(badge.showBadge, true);
    assert.equal(badge.label, `${highScore.toFixed(1)}x OUTLIER`);
    assert.ok(badge.pillClass.includes('bg-[#22c55e]'));
    assert.equal(badge.footerValueClass, 'text-[#22c55e]');
  }
});

// ============================================================================
// 6. CACHED DB PAGINATION SURVIVES SCRAPECREATORS KEY EXHAUSTION
// ============================================================================

test('6. keysExhausted keeps hasMore=true while unseen cached DB reels remain, then stops once exhausted', async () => {
  resetAllRadarState();

  // 14 unseen reels across 2 creators (< 6 unique creators -> triggers cold scout which returns keysExhausted=true)
  const cachedReels: RadarScoutReelRow[] = Array.from({ length: 14 }, (_, idx) =>
    makeFitnessReel({
      shortcode: `EXHAUST_CACHE_${idx + 1}`,
      creator_handle: `cached_coach_${(idx % 2) + 1}`,
      views: 40_000 + idx * 1_000,
    })
  );
  // 14 reels, batchSize=6 -> remainingUnseenBuffer=8 > 0
  const { supabase } = createMockSupabase(cachedReels);
  const resWithRemaining = await serveVideoRadarV2Feed(
    {
      userId: 'user-exhaust-cache',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 6,
      scope: 'my_niche',
      formatFilter: 'all',
      minViews: 0,
      autoReplenish: true,
    },
    {
      supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        keysExhausted: true,
        rateLimited: false,
        error: 'All ScrapeCreators API keys exhausted',
      }),
    }
  );

  assert.equal(resWithRemaining.keysExhausted, true);
  assert.ok(resWithRemaining.unseenRemaining > 0, 'Expected unseen cached reels remaining');
  assert.equal(
    resWithRemaining.hasMore,
    true,
    'hasMore must stay true while cached unseen Supabase reels remain even when ScrapeCreators keys are exhausted'
  );

  // Now shrink to exactly 2 unseen reels with batchSize=6 -> remainingUnseenBuffer=0
  const { supabase: tinyDb } = createMockSupabase(cachedReels.slice(0, 2));
  const resDrained = await serveVideoRadarV2Feed(
    {
      userId: 'user-exhaust-drained',
      profileId: 'default',
      primaryNiche: 'Fitness & Strength',
      batchSize: 6,
      scope: 'my_niche',
      formatFilter: 'all',
      minViews: 0,
      autoReplenish: true,
    },
    {
      supabase: tinyDb,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        keysExhausted: true,
        rateLimited: false,
        error: 'All ScrapeCreators API keys exhausted',
      }),
    }
  );

  assert.equal(resDrained.keysExhausted, true);
  assert.equal(resDrained.unseenRemaining, 0);
  assert.equal(resDrained.hasMore, false, 'hasMore must be false once both cache and live keys are exhausted');
});

