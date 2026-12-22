import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildFeedMemoryView,
  clearRadarTasteCachesForTests,
  extractReelTasteFeatures,
  getRadarTasteProfile,
  recordRadarFeedback,
  updateRadarFeedMemoryItem,
} from '../src/services/radar/radarTasteService.ts';
import {
  buildDnaRadarPlan,
  buildSafeRadarSearchQuery,
  clearDnaRadarPlanCacheForTests,
} from '../src/services/radar/dnaRadarPlanner.ts';
import {
  clearRadarScoutStateForTests,
  filterAndNormalizeScoutedReel,
  selectSnowballCreators,
  type RadarScoutReelRow,
} from '../src/services/radar/radarScoutWorker.ts';
import {
  rankAndComposeHybridBatch,
  serveVideoRadarV2Feed,
} from '../src/services/radar/radarFeedRanker.ts';
import { computeEngagementRate } from '../src/services/reelsDatabaseService.ts';
import { formatEngagementPercent } from '../src/types/reelsFeed.ts';

function makeProdSlimMockSupabase(opts: {
  globalReels?: Array<object>;
  globalCreators?: Array<object>;
  failFeedbackSelect?: boolean;
}) {
  const feedbackRows: Array<Record<string, unknown>> = [];
  const tasteRows: Array<Record<string, unknown>> = [];
  const seenRows: Array<Record<string, unknown>> = [];
  const globalReels = (opts.globalReels || []) as Array<Record<string, unknown>>;
  const globalCreators = (opts.globalCreators || []) as Array<Record<string, unknown>>;

  const allowedFeedbackCols = new Set([
    'user_id',
    'profile_id',
    'video_id',
    'signal',
    'video_format',
    'creator_handle',
    'created_at',
    'updated_at',
  ]);
  const allowedTasteCols = new Set([
    'user_id',
    'profile_id',
    'signal_count',
    'taste_vector',
    'updated_at',
  ]);

  const checkColumns = (table: string, cols: string[]): { code: string; message: string } | null => {
    const allowed =
      table === 'user_radar_feedback'
        ? allowedFeedbackCols
        : table === 'user_radar_taste'
          ? allowedTasteCols
          : null;
    if (!allowed) return null;
    for (const c of cols) {
      const clean = c.trim();
      if (!clean || clean === '*') continue;
      if (!allowed.has(clean)) {
        return {
          code: '42703',
          message: `column ${table}.${clean} does not exist`,
        };
      }
    }
    return null;
  };

  const applyFilters = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: string; col: string; val: unknown }>
  ) => {
    return rows.filter((row) => {
      for (const f of filters) {
        if (f.op === 'eq') {
          if (row[f.col] !== f.val) return false;
        } else if (f.op === 'in') {
          const vals = Array.isArray(f.val) ? f.val : [];
          if (!vals.includes(row[f.col])) return false;
        } else if (f.op === 'overlaps') {
          const target = Array.isArray(f.val) ? f.val : [];
          const rowArr = Array.isArray(row[f.col]) ? (row[f.col] as unknown[]) : [];
          if (!target.some((v) => rowArr.includes(v))) return false;
        } else if (f.op === 'gte') {
          if (Number(row[f.col] ?? 0) < Number(f.val)) return false;
        } else if (f.op === 'not_is') {
          if (row[f.col] === f.val) return false;
        }
      }
      return true;
    });
  };

  const client = {
    from(table: string) {
      const store =
        table === 'user_radar_feedback'
          ? feedbackRows
          : table === 'user_radar_taste'
            ? tasteRows
            : table === 'global_reels'
              ? globalReels
              : table === 'global_creators'
                ? globalCreators
                : seenRows;

      return {
        select(selectStr = '*') {
          const cols = selectStr.split(',').map((s) => s.trim());
          const filters: Array<{ op: string; col: string; val: unknown }> = [];
          let orderCol: string | null = null;
          let orderAsc = true;
          let limitCount: number | null = null;
          let rangeFrom: number | null = null;
          let rangeTo: number | null = null;

          const runSelect = () => {
            if (table === 'user_radar_feedback' && opts.failFeedbackSelect) {
              return { data: null, error: { code: '42703', message: 'column user_radar_feedback.missing does not exist' } };
            }
            const colErr = checkColumns(table, cols);
            if (colErr) return { data: null, error: colErr };
            let out = applyFilters(store, filters);
            if (orderCol) {
              const oc = orderCol;
              out = [...out].sort((a, b) => {
                const av = a[oc];
                const bv = b[oc];
                if (typeof av === 'number' && typeof bv === 'number') {
                  return orderAsc ? av - bv : bv - av;
                }
                return orderAsc
                  ? String(av ?? '').localeCompare(String(bv ?? ''))
                  : String(bv ?? '').localeCompare(String(av ?? ''));
              });
            }
            if (rangeFrom !== null && rangeTo !== null) {
              out = out.slice(rangeFrom, rangeTo + 1);
            } else if (limitCount !== null) {
              out = out.slice(0, limitCount);
            }
            return { data: out, error: null };
          };

          const chain = {
            eq(col: string, val: unknown) {
              filters.push({ op: 'eq', col, val });
              return chain;
            },
            in(col: string, val: unknown[]) {
              filters.push({ op: 'in', col, val });
              return chain;
            },
            overlaps(col: string, val: unknown[]) {
              filters.push({ op: 'overlaps', col, val });
              return chain;
            },
            or() {
              return chain;
            },
            not(col: string, op: string, val: unknown) {
              if (op === 'is') filters.push({ op: 'not_is', col, val });
              return chain;
            },
            gte(col: string, val: unknown) {
              filters.push({ op: 'gte', col, val });
              return chain;
            },
            order(col: string, optsOrder?: { ascending?: boolean }) {
              orderCol = col;
              orderAsc = optsOrder?.ascending !== false;
              return chain;
            },
            limit(n: number) {
              limitCount = n;
              return Promise.resolve(runSelect());
            },
            range(from: number, to: number) {
              rangeFrom = from;
              rangeTo = to;
              return Promise.resolve(runSelect());
            },
            maybeSingle() {
              const res = runSelect();
              if (res.error) return Promise.resolve({ data: null, error: res.error });
              return Promise.resolve({
                data: Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null,
                error: null,
              });
            },
            then<TResult1 = unknown, TResult2 = never>(
              onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
            ) {
              return Promise.resolve(runSelect()).then(onfulfilled, onrejected);
            },
          };
          return chain;
        },

        upsert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const items = Array.isArray(payload) ? payload : [payload];
          for (const item of items) {
            const colErr = checkColumns(table, Object.keys(item));
            if (colErr) return Promise.resolve({ data: null, error: colErr });
          }
          for (const item of items) {
            const idx = store.findIndex((existing) => {
              if (table === 'user_radar_feedback') {
                return (
                  existing.user_id === item.user_id &&
                  existing.profile_id === item.profile_id &&
                  existing.video_id === item.video_id
                );
              }
              if (table === 'user_radar_taste') {
                return existing.user_id === item.user_id && existing.profile_id === item.profile_id;
              }
              return existing.shortcode === item.shortcode;
            });
            if (idx >= 0) store[idx] = { ...store[idx], ...item };
            else store.push({ ...item });
          }
          return Promise.resolve({ data: items, error: null });
        },

        update(vals: Record<string, unknown>) {
          return {
            in(col: string, targets: unknown[]) {
              for (const row of store) {
                if (targets.includes(row[col])) {
                  Object.assign(row, vals);
                }
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
        },

        delete() {
          const filters: Array<{ col: string; val: unknown }> = [];
          const delChain = {
            eq(col: string, val: unknown) {
              filters.push({ col, val });
              return delChain;
            },
            then<TResult1 = unknown, TResult2 = never>(
              onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
            ) {
              for (let i = store.length - 1; i >= 0; i -= 1) {
                if (filters.every((f) => store[i][f.col] === f.val)) {
                  store.splice(i, 1);
                }
              }
              return Promise.resolve({ data: null, error: null }).then(onfulfilled, onrejected);
            },
          };
          return delChain;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, feedbackRows, tasteRows };
}

function makeReel(idx: number, overrides: Partial<RadarScoutReelRow> = {}): RadarScoutReelRow {
  const code = `VRP0_${String(idx).padStart(3, '0')}`;
  return {
    shortcode: code,
    permalink: `https://www.instagram.com/reel/${code}/`,
    creator_handle: `creator_${idx}`,
    title: `Color grading workflow breakdown ${idx}`,
    caption: `Practical lighting setup and color grading breakdown for solo filmmakers #filmmaking`,
    thumb_r2_url: `https://cdn.example.com/${code}.webp`,
    video_r2_url: null,
    video_cached: false,
    views: 50_000 + idx * 1_000,
    likes: 2_500 + idx * 50,
    comments: 120,
    outlier_score: 3.2,
    outlier_basis: 'creator',
    source_type: 'niche_trend',
    engagement_rate: 5.2,
    posted_at: new Date(Date.now() - idx * 3600_000).toISOString(),
    last_stats_refresh_at: null,
    niche_tags: ['solo-filmmaking'],
    niche_clusters: ['solo-filmmaking'],
    verified_niche: 'filmmaking',
    niche_confidence: 0.9,
    is_shock_or_graphic: false,
    is_low_craft: false,
    language: 'en',
    scout_channel: 'open_discovery',
    video_format: 'talking_head',
    format_source: 'ai_vision',
    search_tags: ['solo-filmmaking', 'ch:open_discovery', 'lang:en'],
    ...overrides,
  };
}

test('1. Prod slim schema persistence (42703-free) survives cache wipe and fbRes failure', async () => {
  clearRadarTasteCachesForTests();
  const reelRow = makeReel(1, {
    shortcode: 'SLIM_REEL_1',
    creator_handle: 'alex_cinema',
    title: 'Lighting setup for night scenes',
    caption: 'Cinematic tungsten key lighting breakdown for solo filmmakers',
  });
  const mock = makeProdSlimMockSupabase({ globalReels: [reelRow] });

  const recorded = await recordRadarFeedback({
    userId: 'user-prod-slim-1',
    profileId: 'main',
    videoId: 'SLIM_REEL_1',
    signal: 'more_like_this',
    reelMetadata: reelRow,
    supabase: mock.client,
  });

  assert.equal(recorded.ok, true);
  assert.equal(mock.feedbackRows.length, 1);
  assert.equal(mock.feedbackRows[0].video_id, 'slim_reel_1');
  assert.equal(mock.tasteRows.length, 1);
  assert.ok(mock.tasteRows[0].taste_vector, 'taste_vector should be persisted on prod slim schema');

  await updateRadarFeedMemoryItem({
    userId: 'user-prod-slim-1',
    profileId: 'main',
    action: 'add',
    category: 'keyword',
    value: 'anamorphic lens',
    supabase: mock.client,
  });

  // Simulate full server restart (clear RAM caches)
  clearRadarTasteCachesForTests();
  const reloaded = await getRadarTasteProfile({
    userId: 'user-prod-slim-1',
    profileId: 'main',
    supabase: mock.client,
  });
  assert.equal(reloaded.memoryEnabled, true);
  assert.ok(reloaded.positiveSignalCount >= 1);
  assert.ok(reloaded.pinned.keyword.includes('anamorphic lens'));
  assert.ok(reloaded.tasteVector.creators['alex_cinema'] > 0);

  // Even if user_radar_feedback query fails, getRadarTasteProfile must NOT discard user_radar_taste
  clearRadarTasteCachesForTests();
  const failingFbMock = makeProdSlimMockSupabase({
    globalReels: [reelRow],
    failFeedbackSelect: true,
  });
  failingFbMock.tasteRows.push({ ...mock.tasteRows[0] });

  const recovered = await getRadarTasteProfile({
    userId: 'user-prod-slim-1',
    profileId: 'main',
    supabase: failingFbMock.client,
  });
  assert.ok(recovered.pinned.keyword.includes('anamorphic lens'));
  assert.ok(recovered.positiveSignalCount >= 1);
});

test('2. Tokenizer hygiene, src_handle:, @handle/compound cluster splitting, and read-time purge', () => {
  const feats = extractReelTasteFeatures({
    shortcode: 'TOK_1',
    creator_handle: '@filmmaker_jay',
    title: "Welcome to episode 3! Why I didn't use CapCut step by step",
    caption: "Don't forget to watch part 2 and comment below! Really could help your color grading.",
    niche_clusters: [
      '@filmmaker_jay',
      'filmmaker_jay',
      'src_handle:filmmaker_jay',
      'Filmmaking + Color Grading / Lighting & Sound Design Workflow',
    ],
    search_tags: ['src_handle:filmmaker_jay', 'presenter:male', 'lang:en'],
  });

  for (const bad of ['didn', 'episode didn', 'didn capcut', 'welcome', 'episode', 'step', 'watch', 'comment']) {
    assert.ok(
      !feats.keywords.includes(bad),
      `Expected noisy token "${bad}" excluded, got ${JSON.stringify(feats.keywords)}`
    );
  }
  assert.ok(feats.clusters.every((c) => !c.startsWith('@') && !c.startsWith('src_handle:')));
  assert.ok(feats.clusters.every((c) => !c.includes('filmmaker jay') && !c.includes('filmmaker_jay')));
  assert.ok(feats.clusters.every((c) => c.split(/\s+/).length <= 3));

  const view = buildFeedMemoryView({
    userId: 'u1',
    profileId: 'p1',
    memoryEnabled: true,
    signalCount: 2,
    positiveSignalCount: 2,
    negativeSignalCount: 0,
    moreLikeThisCount: 2,
    lessLikeThisCount: 0,
    suppressed: { niche: [], keyword: [], format: [], creator: [] },
    pinned: { niche: [], keyword: [], creator: [] },
    summary: { topFormats: [], topAngles: [], topClusters: [] },
    likedVideoIds: [],
    dislikedVideoIds: [],
    lastResetAt: null,
    updatedAt: null,
    tasteVector: {
      formats: { talking_head: 0.7 },
      clusters: {
        '@alex_creator': 0.8,
        alex_creator: 0.8,
        'cinematic filmmaking': 0.9,
      },
      keywords: {
        didn: 0.9,
        'episode didn': 0.8,
        'didn capcut': 0.7,
        'color grading': 0.9,
      },
      durations: {},
      creators: { alex_creator: 0.15 },
      summary: { topFormats: [], topAngles: [], topClusters: [] },
    },
  });

  assert.deepEqual(
    view.keywords.map((k) => k.key),
    ['color grading']
  );
  assert.deepEqual(
    view.niches.map((n) => n.key),
    ['cinematic filmmaking']
  );
});

test('3. Fresh Pull yield guards: clean IG queries, src_handle: prefix, 12h DB cooldown, no chained bg scout', async () => {
  clearRadarScoutStateForTests();
  clearDnaRadarPlanCacheForTests();

  const cleanQuery = buildSafeRadarSearchQuery('cinematic lighting tips');
  for (const op of ['-meme', '-memes', '-funny', '-prank', '-comedy', '-bollywood', '-cricket', '-status', '-whatsapp']) {
    assert.ok(!cleanQuery.includes(op), `Unexpected Google operator ${op} in "${cleanQuery}"`);
  }

  const plan = buildDnaRadarPlan({
    primaryNiche: 'Filmmaking & Storytelling',
    targetLanguage: 'English',
  });
  const norm = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'SRC_TAG_1',
      permalink: 'https://www.instagram.com/reel/SRC_TAG_1/',
      creatorHandle: 'some_creator',
      creatorFullName: 'Some Creator',
      creatorAvatarUrl: '',
      title: 'Night lighting setup',
      caption: 'Practical cinematography lighting breakdown for solo filmmakers on location tonight.',
      views: 80_000,
      likes: 4_000,
      comments: 200,
      engagementRate: 5.25,
      postedAt: new Date().toISOString(),
      thumbSourceUrl: '',
      videoSourceUrl: '',
      durationSec: 32,
    },
    plan,
    clusters: ['solo-filmmaking'],
    scoutChannel: 'creator_match',
    queryTag: '@some_creator',
    deferNicheClassification: true,
    nowIso: new Date().toISOString(),
  });
  assert.equal(norm.accepted, true);
  if (norm.accepted) {
    assert.ok(norm.row.search_tags?.includes('src_handle:some_creator'));
    assert.ok(!norm.row.search_tags?.includes('@some_creator'));
    assert.ok(!norm.row.trend_keywords?.includes('@some_creator'));
  }

  // 12h DB last_reels_pulled_at cooldown in Phase 1 snowballing
  const nowMs = Date.now();
  const recentIso = new Date(nowMs - 2 * 3600_000).toISOString();
  const staleIso = new Date(nowMs - 50 * 3600_000).toISOString();
  const cooldownMock = makeProdSlimMockSupabase({
    globalReels: [
      makeReel(1, { creator_handle: 'fresh_pulled', outlier_score: 9.0 }),
      makeReel(2, { creator_handle: 'stale_handle', outlier_score: 4.0 }),
      makeReel(3, { creator_handle: 'never_pulled', outlier_score: 3.0 }),
    ],
    globalCreators: [
      { handle: 'fresh_pulled', last_reels_pulled_at: recentIso, language: 'en' },
      { handle: 'stale_handle', last_reels_pulled_at: staleIso, language: 'en' },
    ],
  });
  const picked = await selectSnowballCreators(
    cooldownMock.client,
    ['solo-filmmaking'],
    'en',
    2,
    nowMs
  );
  assert.deepEqual(
    picked.map((p) => p.handle),
    ['never_pulled', 'stale_handle']
  );

  // Manual Fresh Pull must NOT immediately chain a second background SC wave
  let bgTriggered = 0;
  const feedMock = makeProdSlimMockSupabase({
    globalReels: [makeReel(10)],
  });
  const manualRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-manual-1',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      manualTrigger: true,
      freshPull: true,
      batchSize: 6,
    },
    {
      supabase: feedMock.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [makeReel(11), makeReel(12)],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 2,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 2,
        queriesUsed: ['cinematography tips'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => {
        bgTriggered += 1;
        return { triggered: true, promise: null };
      },
    }
  );
  assert.equal(bgTriggered, 0);
  assert.equal(manualRes.composition.backgroundScoutTriggered, false);
});

test('4. Engagement rate guards reject >100% & impossible counts and demote corrupt rows in sort', () => {
  assert.equal(computeEngagementRate(100, 189, 0), null);
  assert.equal(computeEngagementRate(0, 50, 5), null);
  assert.equal(computeEngagementRate(100_000, 4_500, 500), 5);

  assert.equal(formatEngagementPercent(189.4, 100, 189, 0), '—');
  assert.equal(formatEngagementPercent(427.6), '—');
  assert.equal(formatEngagementPercent(4.2, 100_000, 4_000, 200), '4.2%');

  const ranked = rankAndComposeHybridBatch({
    candidates: [
      makeReel(1, { shortcode: 'CORRUPT_189', engagement_rate: 189.0, views: 1_000, likes: 1_890, comments: 0 }),
      makeReel(2, { shortcode: 'CORRUPT_427', engagement_rate: 427.6, views: 1_000, likes: 4_200, comments: 76 }),
      makeReel(3, { shortcode: 'VALID_54', engagement_rate: 5.4, views: 50_000, likes: 2_500, comments: 200 }),
    ],
    targetClusters: ['solo-filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 3,
    sortBy: 'engagement_rate',
  });
  assert.equal(ranked.selected[0]?.shortcode, 'VALID_54');
});

test('5. Reach ceiling relaxation fills batchSize and Custom Niche broadens to adjacent craft safely', async () => {
  clearDnaRadarPlanCacheForTests();
  const pool = Array.from({ length: 15 }, (_, i) =>
    makeReel(i + 1, { creator_handle: `excl_creator_${i + 1}` })
  );
  const mock = makeProdSlimMockSupabase({ globalReels: pool });

  const excludeHandles = pool.map((r) => r.creator_handle);
  const relaxedRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-relax-1',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      batchSize: 12,
      excludeHandles,
      allowLiveScout: false,
    },
    {
      supabase: mock.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
    }
  );
  assert.equal(relaxedRes.reels.length, 12, 'Must relax excludeHandles to fill all 12 unseen reels');
  const uniqueHandles = new Set(relaxedRes.reels.map((r) => r.creator_handle));
  assert.equal(uniqueHandles.size, 12, 'Must keep max 1 reel per creator inside batch');

  // Custom Niche must NOT emit dead-end custom-niche slug and must broaden to cached adjacent_craft safely
  const customPlan = buildDnaRadarPlan({ primaryNiche: 'Custom Niche', targetLanguage: 'English' });
  assert.ok(!customPlan.nicheClusters.includes('custom-niche'));

  const adjMock = makeProdSlimMockSupabase({
    globalReels: [
      makeReel(101, {
        niche_clusters: ['visual-essays'],
        niche_tags: ['visual-essays'],
        verified_niche: 'filmmaking',
        views: 120_000,
        is_shock_or_graphic: false,
      }),
      makeReel(102, {
        niche_clusters: ['visual-essays'],
        niche_tags: ['visual-essays'],
        verified_niche: 'filmmaking',
        views: 150_000,
        is_shock_or_graphic: true, // MUST remain excluded
      }),
      makeReel(103, {
        niche_clusters: ['visual-essays'],
        niche_tags: ['visual-essays'],
        verified_niche: 'filmmaking',
        views: 500, // MUST remain excluded by minViews
        is_shock_or_graphic: false,
      }),
    ],
  });
  const customRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-custom-1',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Custom Niche',
      targetLanguage: 'English',
      minViews: 10_000,
      batchSize: 6,
      allowLiveScout: false,
    },
    {
      supabase: adjMock.client,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
    }
  );
  assert.equal(customRes.reels.length, 1);
  assert.equal(customRes.reels[0].shortcode, 'VRP0_101');
});
