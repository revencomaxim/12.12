import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  computeRadarRecencyScore,
  rankAndComposeHybridBatch,
  serveVideoRadarV2Feed,
  sortTier3SoftSeenCandidates,
  type RadarScoutReelRow,
} from './index.ts';
import {
  canObserverTriggerLoadMore,
  createInitialAutoScrollGuardState,
  EMPTY_BATCH_SOFT_RETRY_DELAY_MS,
  MAX_CONSECUTIVE_ZERO_NEW_BATCHES,
  resolveAfterLoadMoreOutcome,
} from '../../utils/videoRadarScrollGuard.ts';

function makeReel(
  idx: number,
  overrides: Partial<RadarScoutReelRow> = {}
): RadarScoutReelRow {
  const code = overrides.shortcode || `FRESH_REEL_${String(idx).padStart(2, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: overrides.creator_handle || `creator_fresh_${idx}`,
    title: `Filmmaking storytelling breakdown #${idx}`,
    caption: `Practical talking head filmmaking storytelling breakdown #${idx}`,
    thumb_r2_url: `https://cdn.example.com/thumbs/${code}.webp`,
    thumb_proxy_url: `/api/reels/${code}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 95_000 + idx * 1_200,
    likes: 4_800 + idx * 90,
    comments: 140 + idx,
    outlier_score: 4.5,
    outlier_basis: 'creator',
    source_type: 'niche_trend',
    engagement_rate: 5.4,
    posted_at: new Date(Date.now() - (idx % 12 + 1) * 24 * 60 * 60 * 1000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
    trend_keywords: ['filmmaking', 'storytelling'],
    search_tags: ['ch:open_discovery', 'lang:en', 'fmt:talking_head', 'rel:88'],
    video_format: 'talking_head',
    video_format_secondary: null,
    format_source: 'ai_vision',
    format_confidence: 0.92,
    language: 'en',
    scout_channel: 'open_discovery',
    is_low_craft: false,
    serve_count: 0,
    last_served_at: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function createMockSupabase(initialReels: RadarScoutReelRow[], seenCodes: Array<{ video_id: string; seen_at: string }> = []) {
  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 350;

    const execute = () => {
      if (table === 'global_reels') {
        const matched = initialReels
          .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'user_seen_videos') {
        return { data: seenCodes, error: null };
      }
      return { data: [], error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      gte: () => chain,
      not: () => chain,
      in: () => chain,
      or: (clause: string) => {
        if (clause.includes('video_format.eq.') && clause.includes('video_format_secondary.eq.')) {
          const match = clause.match(/video_format\.eq\.([^,]+)/);
          const fmt = match?.[1];
          if (fmt) {
            filters.push((r) => r.video_format === fmt || r.video_format_secondary === fmt);
          }
        }
        return chain;
      },
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) => {
          const arr = r[col];
          return Array.isArray(arr) && arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return chain;
      },
      order: () => chain,
      range: () => Promise.resolve(execute()),
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(execute());
      },
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      upsert: () => Promise.resolve({ error: null }),
    };
    return chain;
  };

  return {
    from: (table: string) => makeChain(table),
  } as unknown as SupabaseClient;
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
});

test('1. Staleness decay penalizes >90d–730d reels and unpins 2-year-old 1120x outliers behind fresh niche outliers', () => {
  assert.equal(computeRadarRecencyScore(0), 22);
  assert.equal(computeRadarRecencyScore(30), 12);
  assert.equal(computeRadarRecencyScore(90), 0);
  assert.equal(computeRadarRecencyScore(180), -10);
  assert.equal(computeRadarRecencyScore(365), -22);
  assert.equal(computeRadarRecencyScore(730), -36);
  assert.equal(computeRadarRecencyScore(1000), -36);

  const nowMs = Date.now();
  const ancientMegaOutlier = makeReel(1, {
    shortcode: 'ANCIENT_1120X',
    creator_handle: 'ancient_creator',
    outlier_score: 1120.0,
    views: 4_500_000,
    posted_at: new Date(nowMs - 730 * 24 * 60 * 60 * 1000).toISOString(),
  });
  const freshNicheOutliers = Array.from({ length: 8 }, (_, idx) =>
    makeReel(idx + 2, {
      shortcode: `FRESH_OUTLIER_${idx + 1}`,
      creator_handle: `fresh_creator_${idx + 1}`,
      outlier_score: 6.5,
      views: 160_000 + idx * 10_000,
      posted_at: new Date(nowMs - (idx + 2) * 24 * 60 * 60 * 1000).toISOString(),
    })
  );

  for (const seed of ['reload_a', 'reload_b', 'reload_c', 'reload_d']) {
    const ranked = rankAndComposeHybridBatch({
      candidates: [ancientMegaOutlier, ...freshNicheOutliers],
      targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
      scope: 'my_niche',
      formatFilter: 'all',
      batchSize: 9,
      sortBy: 'fresh_mix',
      sessionSeed: seed,
      nowMs,
    });
    const ancientIdx = ranked.selected.findIndex((r) => r.shortcode === 'ANCIENT_1120X');
    assert.ok(
      ancientIdx >= 3,
      `Expected 2-year-old 1120x outlier to be unpinned from top 3 on seed=${seed}, got index ${ancientIdx}`
    );
  }
});

test('2. Different sessionSeed values rotate Page 1 in fresh_mix AND Tier-3 soft-seen while same seed stays deterministic + soft-demotes recentLocalSeenShortcodes', async () => {
  const nowMs = Date.now();
  const pool = Array.from({ length: 24 }, (_, idx) =>
    makeReel(idx + 1, {
      shortcode: `ROT_${String(idx + 1).padStart(2, '0')}`,
      creator_handle: `rot_creator_${idx + 1}`,
      outlier_score: 5.0,
      views: 120_000,
      posted_at: new Date(nowMs - 5 * 24 * 60 * 60 * 1000).toISOString(),
    })
  );

  // 2a. fresh_mix rotation across different seeds + determinism for same seed
  const runA1 = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    sessionSeed: 'session_alpha_1',
    nowMs,
  });
  const runA2 = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    sessionSeed: 'session_alpha_1',
    nowMs,
  });
  const runB = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    sessionSeed: 'session_beta_2',
    nowMs,
  });

  const codesA1 = runA1.selected.map((r) => r.shortcode);
  const codesA2 = runA2.selected.map((r) => r.shortcode);
  const codesB = runB.selected.map((r) => r.shortcode);
  assert.deepEqual(codesA1, codesA2, 'Same sessionSeed must produce deterministic ordering');
  assert.notDeepEqual(codesA1.slice(0, 6), codesB.slice(0, 6), 'Different sessionSeed must rotate top slots');

  // 2b. recentLocalSeenShortcodes soft-demotes just-seen cards without hard-excluding small pools
  const top3FromA = codesA1.slice(0, 3);
  const demotedRun = rankAndComposeHybridBatch({
    candidates: pool,
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    sessionSeed: 'session_alpha_1',
    recentLocalSeenShortcodes: top3FromA,
    nowMs,
  });
  assert.ok(
    !top3FromA.includes(demotedRun.selected[0].shortcode),
    'Top-ranked card should rotate away when marked in recentLocalSeenShortcodes'
  );

  // Small pool (3 items all in recentLocalSeenShortcodes) still returns all 3 (never hard-excluded!)
  const tinyPool = pool.slice(0, 3);
  const tinyDemoted = rankAndComposeHybridBatch({
    candidates: tinyPool,
    targetClusters: ['solo-filmmaking', 'cinematic-storytelling'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    sessionSeed: 'session_tiny',
    recentLocalSeenShortcodes: tinyPool.map((r) => r.shortcode),
    nowMs,
  });
  assert.equal(tinyDemoted.selected.length, 3, 'recentLocalSeenShortcodes must soft-demote, never hard-exclude');

  // 2c. Tier-3 soft-seen fallback (`sortTier3SoftSeenCandidates`) rotates across seeds within same 24h bucket
  const seenAt = nowMs - 48 * 60 * 60 * 1000;
  const tier3Entries = pool.map((row) => ({ row, seenAtMs: seenAt }));
  const tier3SeedA = sortTier3SoftSeenCandidates(tier3Entries, {
    sessionSeed: 'tier3_seed_alpha',
    nowMs,
  }).map((e) => e.row.shortcode);
  const tier3SeedARepeat = sortTier3SoftSeenCandidates(tier3Entries, {
    sessionSeed: 'tier3_seed_alpha',
    nowMs,
  }).map((e) => e.row.shortcode);
  const tier3SeedB = sortTier3SoftSeenCandidates(tier3Entries, {
    sessionSeed: 'tier3_seed_beta',
    nowMs,
  }).map((e) => e.row.shortcode);

  assert.deepEqual(tier3SeedA, tier3SeedARepeat, 'Tier-3 sort must stay deterministic for identical seed');
  assert.notDeepEqual(
    tier3SeedA.slice(0, 6),
    tier3SeedB.slice(0, 6),
    'Tier-3 soft-seen fallback must rotate top cards on different sessionSeed'
  );
});

test('3. videoRadarScrollGuard tolerates 1 empty batch, never pauses on DEBOUNCED_DUPLICATE or scoutingInProgress, and resets on >=1 added', () => {
  assert.equal(MAX_CONSECUTIVE_ZERO_NEW_BATCHES, 2);
  let state = createInitialAutoScrollGuardState();

  // DEBOUNCED_DUPLICATE must never pause or increment empty count
  const dup = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 0,
    scoutingInProgress: false,
    hasMore: true,
    debouncedDuplicate: true,
  });
  assert.equal(dup.next.autoScrollPaused, false);
  assert.equal(dup.next.consecutiveZeroNewBatches, 0);

  // 1st empty batch (non-scouting, hasMore=true) must NOT freeze auto-scroll
  const empty1 = resolveAfterLoadMoreOutcome({
    prev: dup.next,
    netNewAddedCount: 0,
    scoutingInProgress: false,
    hasMore: true,
    manualTrigger: false,
  });
  state = empty1.next;
  assert.equal(state.consecutiveZeroNewBatches, 1);
  assert.equal(state.autoScrollPaused, false, 'Single 0-net-new batch must not permanently pause auto-scroll');
  assert.equal(empty1.scheduleRecheckAfterMs, EMPTY_BATCH_SOFT_RETRY_DELAY_MS);
  assert.equal(
    canObserverTriggerLoadMore({
      state,
      isLoadingInitial: false,
      isLoadingMore: false,
      hasMoreForMode: true,
      nowMs: 5_000,
    }),
    true
  );

  // Adding >= 1 reel resets consecutiveZeroNewBatches back to 0
  const recovered = resolveAfterLoadMoreOutcome({
    prev: state,
    netNewAddedCount: 4,
    scoutingInProgress: false,
    hasMore: true,
    manualTrigger: false,
  });
  assert.equal(recovered.next.consecutiveZeroNewBatches, 0);
  assert.equal(recovered.next.autoScrollPaused, false);

  // 2 consecutive empty batches (non-scouting) cleanly pause auto-scroll and offer Pull Fresh
  const e1 = resolveAfterLoadMoreOutcome({
    prev: recovered.next,
    netNewAddedCount: 0,
    scoutingInProgress: false,
    hasMore: true,
    manualTrigger: false,
  });
  const e2 = resolveAfterLoadMoreOutcome({
    prev: e1.next,
    netNewAddedCount: 0,
    scoutingInProgress: false,
    hasMore: true,
    manualTrigger: false,
  });
  assert.equal(e2.next.consecutiveZeroNewBatches, 2);
  assert.equal(e2.next.autoScrollPaused, true);
  assert.equal(e2.next.showPullFreshButton, true);

  // scoutingInProgress=true never sets autoScrollPaused=true while spaced rechecks remain
  const scouting1 = resolveAfterLoadMoreOutcome({
    prev: createInitialAutoScrollGuardState(),
    netNewAddedCount: 0,
    scoutingInProgress: true,
    hasMore: true,
    manualTrigger: false,
  });
  assert.equal(scouting1.next.autoScrollPaused, false);
  assert.equal(scouting1.next.isScoutingMore, true);
  assert.equal(scouting1.scheduleRecheckAfterMs, 3_500);
});

test('4. Background replenishment fires for paid/owner accounts when unseen < 18 even with formatFilter=talking_head, and stays strictly blocked for Free tier', async () => {
  const thinPool = Array.from({ length: 14 }, (_, idx) =>
    makeReel(idx + 1, {
      shortcode: `BG_TH_${idx + 1}`,
      creator_handle: `bg_creator_${idx + 1}`,
      video_format: 'talking_head',
    })
  );
  const db = createMockSupabase(thinPool);

  let paidBgCalls = 0;
  let capturedFormatFilter: string | undefined;
  const paidRes = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_bg',
      profileId: 'default',
      scope: 'my_niche',
      formatFilter: 'talking_head',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 12,
      allowLiveScout: false,
      isFreeTierLocked: false,
    },
    {
      supabase: db,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      triggerBackgroundScoutImpl: (args) => {
        paidBgCalls += 1;
        capturedFormatFilter = args.formatFilter;
        return { triggered: true, inFlight: true, onCooldown: false, guardKey: 'bg-test', promise: null };
      },
    }
  );
  assert.equal(paidBgCalls, 1, 'Paid account with <18 remaining unseen must trigger non-blocking background refill even with formatFilter active');
  assert.equal(capturedFormatFilter, 'talking_head');
  assert.equal(paidRes.scoutingInProgress, true);
  assert.equal(paidRes.hasMore, true);

  // Free tier (starterBatchCap=12 / isFreeTierLocked=true) MUST NEVER trigger background refill
  let freeBgCalls = 0;
  const freeRes = await serveVideoRadarV2Feed(
    {
      userId: 'free_user_bg',
      profileId: 'default',
      scope: 'my_niche',
      formatFilter: 'talking_head',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 12,
      allowLiveScout: false,
      starterBatchCap: 12,
      isFreeTierLocked: true,
    },
    {
      supabase: db,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      triggerBackgroundScoutImpl: () => {
        freeBgCalls += 1;
        return { triggered: true, inFlight: true, onCooldown: false, guardKey: 'free-breach', promise: null };
      },
    }
  );
  assert.equal(freeBgCalls, 0, 'Free tier MUST NEVER trigger background replenishment');
  assert.equal(freeRes.hasMore, false);
  assert.equal(freeRes.scoutingInProgress, false);
});

test('5. Secondary format matches (video_format_secondary: talking_head) expand thin pools and rank strictly below primary matches', async () => {
  const pool: RadarScoutReelRow[] = [
    makeReel(1, {
      shortcode: 'PRIMARY_TH_1',
      creator_handle: 'primary_th_creator_1',
      video_format: 'talking_head',
      video_format_secondary: null,
      outlier_score: 3.0,
      views: 80_000,
    }),
    makeReel(2, {
      shortcode: 'PRIMARY_TH_2',
      creator_handle: 'primary_th_creator_2',
      video_format: 'talking_head',
      video_format_secondary: null,
      outlier_score: 2.5,
      views: 65_000,
    }),
    makeReel(3, {
      shortcode: 'SECONDARY_TH_1',
      creator_handle: 'secondary_th_creator_1',
      video_format: 'cinematic_broll',
      video_format_secondary: 'talking_head',
      outlier_score: 12.0,
      views: 450_000,
    }),
    makeReel(4, {
      shortcode: 'OFF_FORMAT_BROLL',
      creator_handle: 'off_format_creator',
      video_format: 'cinematic_broll',
      video_format_secondary: null,
      outlier_score: 15.0,
      views: 600_000,
    }),
  ];
  const db = createMockSupabase(pool);

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'secondary_fmt_user',
      profileId: 'default',
      scope: 'my_niche',
      formatFilter: 'talking_head',
      primaryNiche: 'Filmmaking & Storytelling',
      targetLanguage: 'English',
      batchSize: 10,
      allowLiveScout: false,
      isFreeTierLocked: false,
    },
    {
      supabase: db,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
      triggerBackgroundScoutImpl: () => ({
        triggered: false,
        inFlight: false,
        onCooldown: true,
        guardKey: 'sec-fmt',
        promise: null,
      }),
    }
  );

  const returnedCodes = res.reels.map((r) => r.shortcode);
  assert.equal(returnedCodes.length, 3, 'Should include both primary talking_head reels plus secondary talking_head fallback');
  assert.ok(!returnedCodes.includes('OFF_FORMAT_BROLL'), 'Pure off-format reel must remain excluded');
  assert.ok(returnedCodes.includes('SECONDARY_TH_1'), 'Secondary talking_head match should expand thin pool');
  assert.equal(
    returnedCodes[2],
    'SECONDARY_TH_1',
    `Secondary format match must rank strictly below primary matches, got order: ${returnedCodes.join(', ')}`
  );
});
