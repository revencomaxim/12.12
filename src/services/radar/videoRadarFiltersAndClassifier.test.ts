import assert from 'node:assert/strict';
import http from 'node:http';
import test, { afterEach, beforeEach } from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyStrictRadarFilters,
  buildUserFeedLockKey,
  classifyReelFormatDeterministic,
  classifyReelsFormatWithVision,
  clearDnaRadarPlanCacheForTests,
  clearFormatClassifierStateForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  rankAndComposeHybridBatch,
  serveVideoRadarV2Feed,
  type RadarScoutReelRow,
} from './index.ts';
import {
  normalizeStoredVideoFormat,
  normalizeVideoRadarFormat,
  type VideoRadarFormatSource,
  type VideoRadarStoredFormat,
} from '../../utils/videoRadarFormats.ts';
import { createReelsFeedRouter } from '../../routes/reelsFeedRoutes.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
} from '../../lib/supabaseAdmin.ts';

function makeReel(overrides: Partial<RadarScoutReelRow> & { shortcode: string }): RadarScoutReelRow {
  return {
    permalink: `https://www.instagram.com/reel/${overrides.shortcode}/`,
    creator_handle: `creator_${overrides.shortcode.toLowerCase()}`,
    title: `Reel ${overrides.shortcode}`,
    caption: 'High-craft filmmaking framing breakdown for creators.',
    thumb_r2_url: 'https://media.example.com/thumb.jpg',
    thumb_proxy_url: `/api/reels/${overrides.shortcode}/thumb`,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 50_000,
    likes: 2_500,
    comments: 80,
    outlier_score: 3.2,
    outlier_basis: 'creator',
    source_type: 'niche_trend',
    engagement_rate: 5.1,
    posted_at: new Date().toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['solo-filmmaking', 'cinematic-storytelling'],
    niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
    trend_keywords: ['filmmaking'],
    search_tags: ['ch:open_discovery', 'lang:en'],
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

function createMockSupabase(initialReels: RadarScoutReelRow[]) {
  const reels = initialReels.map((r) => ({ ...r }));
  const seen = new Set<string>();
  const updates: Array<{ shortcode: string; payload: Record<string, unknown> }> = [];

  const makeChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let rowLimit = 200;
    let updatePayload: Record<string, unknown> | null = null;

    const runSelect = () => {
      if (table === 'global_reels') {
        const matched = reels
          .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      if (table === 'user_seen_videos') {
        const matched = Array.from(seen)
          .map((k) => {
            const [user_id, video_id] = k.split('::');
            return { user_id, video_id, seen_at: new Date().toISOString() };
          })
          .filter((r) => filters.every((fn) => fn(r)))
          .slice(0, rowLimit);
        return { data: matched, error: null };
      }
      return { data: [], error: null };
    };

    const runUpdate = () => {
      if (table === 'global_reels' && updatePayload) {
        for (const r of reels) {
          if (filters.every((fn) => fn(r as unknown as Record<string, unknown>))) {
            Object.assign(r, updatePayload);
            updates.push({ shortcode: r.shortcode, payload: { ...updatePayload } });
          }
        }
      }
      return { data: [], error: null };
    };

    const chain = {
      select: () => chain,
      update: (payload: Record<string, unknown>) => {
        updatePayload = payload;
        return chain;
      },
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push((r) => {
          const v = r[col];
          if (typeof v === 'number' && typeof val === 'number') return v >= val;
          if (typeof v === 'string' && typeof val === 'string') return v >= val;
          return false;
        });
        return chain;
      },
      overlaps: (col: string, vals: string[]) => {
        const want = new Set(vals.map((v) => v.toLowerCase()));
        filters.push((r) => {
          const arr = r[col];
          if (!Array.isArray(arr)) return false;
          return arr.some((item) => want.has(String(item).toLowerCase()));
        });
        return chain;
      },
      or: () => chain,
      order: () => chain,
      limit: (n: number) => {
        rowLimit = n;
        return Promise.resolve(runSelect());
      },
      maybeSingle: () => {
        rowLimit = 1;
        const res = runSelect();
        return Promise.resolve({
          data: Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null,
          error: null,
        });
      },
      upsert: (rowsOrRow: Array<Record<string, unknown>> | Record<string, unknown>) => {
        const rows = Array.isArray(rowsOrRow) ? rowsOrRow : [rowsOrRow];
        if (table === 'user_seen_videos') {
          for (const row of rows) {
            seen.add(`${row.user_id}::${row.video_id}`);
          }
        }
        return Promise.resolve({ error: null });
      },
      then: (
        onFulfilled?: (val: { data: unknown; error: null }) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => Promise.resolve(updatePayload ? runUpdate() : runSelect()).then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    client: { from: (t: string) => makeChain(t) } as unknown as SupabaseClient,
    reels,
    updates,
  };
}

beforeEach(() => {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
  clearFormatClassifierStateForTests();
  clearSupabaseTokenCacheForTests();
  setSupabaseTokenVerifierForTests(null);
});

afterEach(() => {
  setSupabaseTokenVerifierForTests(null);
  clearSupabaseTokenCacheForTests();
});

test('1. Strict minViews=25000 returns ONLY >= 25K reels (zero padding, blocks low-view cold-scout leaks)', async () => {
  // 20 low-view reels (900 - 5,000 views + null/0) + 3 high-view reels (28K - 90K)
  const pool: RadarScoutReelRow[] = [
    ...Array.from({ length: 18 }, (_, i) =>
      makeReel({
        shortcode: `LOW_${i}`,
        views: 900 + i * 220,
      })
    ),
    makeReel({ shortcode: 'LOW_ZERO', views: 0 }),
    makeReel({ shortcode: 'LOW_NULL', views: null }),
    makeReel({ shortcode: 'HIGH_1', views: 28_000 }),
    makeReel({ shortcode: 'HIGH_2', views: 54_000 }),
    makeReel({ shortcode: 'HIGH_3', views: 90_000 }),
  ];

  const db = createMockSupabase(pool);
  let bgTriggered = 0;

  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-strict-views',
      profileId: 'p1',
      scope: 'my_niche',
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      minViews: 25_000,
      batchSize: 10,
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
      awaitSeenWrite: true,
      // Simulate cold scout returning low-view reels (1,200 views) — MUST NEVER leak into returned batch!
      runColdScoutImpl: async () => ({
        savedReels: Array.from({ length: 8 }, (_, i) =>
          makeReel({ shortcode: `COLD_LOW_${i}`, views: 1_200 + i * 50 })
        ),
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 8,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 2,
        queriesUsed: ['filmmaking'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => {
        bgTriggered += 1;
        return { triggered: true, promise: null };
      },
    }
  );

  assert.equal(res.reels.length, 3, `Expected exactly 3 qualifying reels >= 25K, got ${res.reels.length}`);
  for (const r of res.reels) {
    assert.ok(typeof r.views === 'number' && r.views >= 25_000, `Leaked low-view reel ${r.shortcode} (${r.views})`);
  }
  assert.equal(bgTriggered, 1, 'Expected background scout triggered for sparse filtered pool');
});

test('2. Canonical format normalization + strict videoFormat filtering (no label/slug bugs, no secondary/low-confidence leaks, ai_vision prioritized)', async () => {
  // Verify EVERY display label & slug normalizes cleanly (fixes "Cinematic B-Roll" -> "cinematic_b-roll" bug!)
  assert.equal(normalizeVideoRadarFormat('Talking Head'), 'talking_head');
  assert.equal(normalizeVideoRadarFormat('talking_head'), 'talking_head');
  assert.equal(normalizeVideoRadarFormat('Cinematic B-Roll'), 'cinematic_broll');
  assert.equal(normalizeVideoRadarFormat('Cinematic B-Roll / Visual Montage'), 'cinematic_broll');
  assert.equal(normalizeVideoRadarFormat('Voiceover + B-Roll'), 'voiceover_broll');
  assert.equal(normalizeVideoRadarFormat('POV / Day-in-Life'), 'pov_day_in_life');
  assert.equal(normalizeVideoRadarFormat('Before & After'), 'before_after');
  assert.equal(normalizeVideoRadarFormat('Tutorial / Breakdown'), 'tutorial_breakdown');
  assert.equal(normalizeVideoRadarFormat('Storytelling'), 'storytelling_minidoc');
  assert.equal(normalizeVideoRadarFormat('Split-Screen / Vs'), 'split_screen_comparison');
  assert.equal(normalizeVideoRadarFormat('Listicle / Tips'), 'listicle_tips');
  assert.equal(normalizeVideoRadarFormat('Skit / Character'), 'skit_character');
  assert.equal(normalizeStoredVideoFormat('unclassified'), 'unclassified');

  const pool: RadarScoutReelRow[] = [
    // 2 AI-vision verified talking_head reels (lower views so we prove ai_vision still ranks first!)
    makeReel({
      shortcode: 'TH_AI_1',
      video_format: 'talking_head',
      format_source: 'ai_vision',
      format_confidence: 0.95,
      views: 30_000,
    }),
    makeReel({
      shortcode: 'TH_AI_2',
      video_format: 'talking_head',
      format_source: 'ai_vision',
      format_confidence: 0.91,
      views: 35_000,
    }),
    // 1 high-confidence heuristic talking_head reel (much higher views, should appear AFTER ai_vision rows)
    makeReel({
      shortcode: 'TH_HEUR_HIGH',
      video_format: 'talking_head',
      format_source: 'heuristic',
      format_confidence: 0.72,
      views: 500_000,
      outlier_score: 12.0,
    }),
    // 1 low-confidence heuristic talking_head reel (0.40 < 0.55 -> MUST be excluded!)
    makeReel({
      shortcode: 'TH_HEUR_LOW',
      video_format: 'talking_head',
      format_source: 'heuristic',
      format_confidence: 0.4,
      views: 250_000,
    }),
    // 1 cinematic_broll reel that has talking_head as secondaryFormat -> MUST be excluded!
    makeReel({
      shortcode: 'BROLL_WITH_SECONDARY_TH',
      video_format: 'cinematic_broll',
      video_format_secondary: 'talking_head',
      format_source: 'ai_vision',
      format_confidence: 0.94,
      views: 120_000,
    }),
    // 1 unclassified reel -> MUST be excluded!
    makeReel({
      shortcode: 'UNCLASSIFIED_1',
      video_format: 'unclassified',
      format_source: 'heuristic',
      format_confidence: 0.2,
      views: 150_000,
    }),
  ];

  const db = createMockSupabase(pool);
  const res = await serveVideoRadarV2Feed(
    {
      userId: 'user-strict-format',
      profileId: 'p1',
      scope: 'my_niche',
      formatFilter: 'Talking Head', // Display label input!
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
      batchSize: 10,
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
      awaitSeenWrite: true,
      // Cold scout returns off-format reels -> MUST NOT pad Talking Head results!
      runColdScoutImpl: async () => ({
        savedReels: [
          makeReel({
            shortcode: 'COLD_BROLL',
            video_format: 'cinematic_broll',
            format_source: 'heuristic',
            format_confidence: 0.8,
            views: 90_000,
          }),
        ],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 1,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 1,
        queriesUsed: ['filmmaking talking head'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: true, promise: null }),
    }
  );

  assert.equal(res.reels.length, 3, `Expected exactly 3 strict Talking Head reels, got ${res.reels.length}`);
  assert.deepEqual(
    res.reels.map((r) => r.shortcode).slice(0, 2).sort(),
    ['TH_AI_1', 'TH_AI_2'],
    'Expected ai_vision verified reels to appear ahead of heuristic reels'
  );
  assert.equal(res.reels[2].shortcode, 'TH_HEUR_HIGH');
  assert.ok(!res.reels.some((r) => r.shortcode === 'TH_HEUR_LOW'), 'Low-confidence heuristic reel leaked');
  assert.ok(!res.reels.some((r) => r.shortcode === 'BROLL_WITH_SECONDARY_TH'), 'Secondary-format reel leaked');
  assert.ok(!res.reels.some((r) => r.shortcode === 'COLD_BROLL'), 'Cold-scout off-format reel leaked');

  // Honest empty state when 0 reels match
  const emptyRes = await serveVideoRadarV2Feed(
    {
      userId: 'user-empty-filter',
      profileId: 'p1',
      scope: 'my_niche',
      formatFilter: 'Street Interview',
      minViews: 100_000,
      primaryNiche: 'Filmmaking',
      targetLanguage: 'English',
    },
    {
      supabase: db.client,
      skipR2Mirror: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        apiCallsMade: 1,
        queriesUsed: ['filmmaking street interview'],
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({ triggered: true, promise: null }),
    }
  );
  assert.equal(emptyRes.reels.length, 0);
  assert.ok(
    emptyRes.filterEmptyReason &&
      emptyRes.filterEmptyReason.includes('Street Interview') &&
      emptyRes.filterEmptyReason.includes('100K+'),
    `Expected honest filterEmptyReason mentioning Street Interview & 100K+, got: ${emptyRes.filterEmptyReason}`
  );
});

test('3. Tier A Deterministic Classifier: B-roll + first-person caption + music & BTS lighting setup are NEVER mislabeled Talking Head; ambiguous defaults to unclassified', () => {
  // Case A: B-roll with first-person caption ("I realised...") + licensed music track
  const recipeMusicBroll = classifyReelFormatDeterministic({
    title: 'I realised most of the recipes always have this hidden texture',
    caption: 'I realised most of the recipes always have one secret step. Watch till the end #aesthetic',
    audio_title: 'Midnight Rain Lo-Fi Remix',
    audio_artist: 'LoFi Beats',
    audio_is_original: false,
    duration_sec: 14,
  });
  assert.notEqual(
    recipeMusicBroll.format,
    'talking_head',
    `Pure B-roll with first-person caption + music must NEVER be talking_head (got ${recipeMusicBroll.format})`
  );

  // Case B: Behind-the-scenes lighting setup clip
  const btsLighting = classifyReelFormatDeterministic({
    title: 'Behind the scenes lighting setup on set',
    caption: 'BTS lighting setup for our moody commercial shoot on Sony FX3 #bts #filmmaking',
    audio_title: 'Dark Synthwave Instrumental',
    audio_is_original: false,
    duration_sec: 18,
  });
  assert.equal(btsLighting.format, 'cinematic_broll');
  assert.notEqual(btsLighting.format, 'talking_head');

  // Case C: Ambiguous reel with generic caption -> MUST return unclassified (NOT talking_head!)
  const ambiguous = classifyReelFormatDeterministic({
    title: 'Weekend thoughts and mindset',
    caption: 'My honest advice on building momentum this week.',
    audio_is_original: null,
  });
  assert.equal(
    ambiguous.format,
    'unclassified',
    `Expected ambiguous clip to default to unclassified, got ${ambiguous.format}`
  );

  // Case D: Real direct-to-camera talking head with original audio + spoken transcript
  const realTalkingHead = classifyReelFormatDeterministic({
    title: 'Direct-to-camera breakdown of creator retention',
    caption: 'Talking head breakdown on why your first 3 seconds lose viewers.',
    transcript:
      'If your retention drops in the first three seconds, stop opening with a slow logo animation and start straight with the core tension.',
    audio_is_original: true,
    duration_sec: 38,
  });
  assert.equal(realTalkingHead.format, 'talking_head');
  assert.ok(realTalkingHead.confidence >= 0.62);
});

test('4. Tier B Async Vertex AI Vision Classifier: routes via Vertex gemini-3.8-flash, validates JSON, applies music B-roll guardrail, updates Supabase, respects timeout, and NEVER blocks feed reads', async () => {
  const brollRow = makeReel({
    shortcode: 'VIS_BROLL_1',
    video_format: 'unclassified',
    format_source: 'heuristic',
    format_confidence: 0.2,
    caption: 'I realised this espresso pour hits different at 6am',
    audio_title: 'Chill Piano Remix',
    audio_is_original: false,
  });
  const talkingRow = makeReel({
    shortcode: 'VIS_TALK_2',
    video_format: 'unclassified',
    format_source: 'heuristic',
    format_confidence: 0.2,
    caption: 'Stop making this studio mic mistake',
    audio_is_original: true,
  });

  const db = createMockSupabase([brollRow, talkingRow]);
  const invokedModels: Array<{ model: string; provider: string; hasImage: boolean }> = [];

  // Mock fetch returning tiny valid PNG bytes
  const fakePng = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const mockFetch = (async () =>
    new Response(fakePng, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    })) as unknown as typeof fetch;

  const results = await classifyReelsFormatWithVision([brollRow, talkingRow], {
    supabase: db.client,
    fetchImpl: mockFetch,
    concurrency: 2,
    timeoutMs: 5_000,
    visionModelImpl: async (args) => {
      invokedModels.push({
        model: args.model,
        provider: args.provider,
        hasImage: Boolean(args.imageBase64),
      });
      if (args.prompt.includes('espresso pour')) {
        // Test safety guardrail: even if model erroneously returned talking_head with is_music_broll=true & has_visible_speaker=false,
        // parser MUST override to cinematic_broll!
        return JSON.stringify({
          format: 'talking_head',
          confidence: 0.91,
          has_visible_speaker: false,
          is_music_broll: true,
        });
      }
      return JSON.stringify({
        format: 'talking_head',
        confidence: 0.94,
        has_visible_speaker: true,
        is_music_broll: false,
      });
    },
  });

  assert.equal(results.length, 2);
  assert.ok(
    invokedModels.every((m) => m.model === 'gemini-3.8-flash' && m.provider === 'vertex_ai' && m.hasImage),
    'Expected every Vision call to route strictly to Vertex AI gemini-3.8-flash with inline image bytes'
  );

  const brollRes = results.find((r) => r.shortcode === 'VIS_BROLL_1');
  const talkRes = results.find((r) => r.shortcode === 'VIS_TALK_2');
  assert.equal(brollRes?.format, 'cinematic_broll');
  assert.equal(brollRes?.source, 'ai_vision');
  assert.equal(brollRes?.persisted, true);
  assert.equal(talkRes?.format, 'talking_head');
  assert.equal(talkRes?.persisted, true);

  // Confirm DB rows were upgraded to ai_vision
  const updatedBroll = db.reels.find((r) => r.shortcode === 'VIS_BROLL_1');
  assert.equal(updatedBroll?.video_format, 'cinematic_broll');
  assert.equal(updatedBroll?.format_source, 'ai_vision');
  assert.equal(updatedBroll?.format_confidence, 0.91);
});

test('5. Explicit Sort Orders (Top Views, Highest Outlier, Newest) strictly sort descending while honoring minViews, format, and max 1 reel per creator', () => {
  const now = Date.now();
  const candidates: RadarScoutReelRow[] = [
    makeReel({
      shortcode: 'S1',
      creator_handle: 'creator_a',
      views: 40_000,
      outlier_score: 9.5,
      posted_at: new Date(now - 5 * 86400_000).toISOString(),
    }),
    makeReel({
      shortcode: 'S2',
      creator_handle: 'creator_b',
      views: 350_000,
      outlier_score: 2.1,
      posted_at: new Date(now - 10 * 86400_000).toISOString(),
    }),
    // Duplicate handle creator_b with lower views -> MUST be deduped to max 1 per creator!
    makeReel({
      shortcode: 'S2_DUP',
      creator_handle: 'creator_b',
      views: 310_000,
      outlier_score: 1.9,
      posted_at: new Date(now - 1 * 86400_000).toISOString(),
    }),
    makeReel({
      shortcode: 'S3',
      creator_handle: 'creator_c',
      views: 120_000,
      outlier_score: 5.4,
      posted_at: new Date(now - 1 * 3600_000).toISOString(),
    }),
    makeReel({
      shortcode: 'S4_LOW',
      creator_handle: 'creator_d',
      views: 1_500,
      outlier_score: 15.0,
      posted_at: new Date(now - 1000).toISOString(),
    }),
  ];

  const strict = applyStrictRadarFilters(candidates, { minViews: 25_000, formatFilter: 'talking_head' });
  assert.ok(!strict.some((r) => r.shortcode === 'S4_LOW'));

  const byViews = rankAndComposeHybridBatch({
    candidates: strict,
    targetClusters: ['solo-filmmaking'],
    scope: 'my_niche',
    formatFilter: 'talking_head',
    batchSize: 10,
    sortBy: 'views',
  });
  assert.deepEqual(
    byViews.selected.map((r) => r.shortcode),
    ['S2', 'S3', 'S1'],
    'Expected Top Views to sort strictly descending with max 1 reel per creator'
  );

  const byOutlier = rankAndComposeHybridBatch({
    candidates: strict,
    targetClusters: ['solo-filmmaking'],
    scope: 'my_niche',
    formatFilter: 'talking_head',
    batchSize: 10,
    sortBy: 'outlier_score',
  });
  assert.deepEqual(
    byOutlier.selected.map((r) => r.shortcode),
    ['S1', 'S3', 'S2'],
    'Expected Highest Outlier to sort strictly descending'
  );

  const byNewest = rankAndComposeHybridBatch({
    candidates: strict,
    targetClusters: ['solo-filmmaking'],
    scope: 'my_niche',
    formatFilter: 'talking_head',
    batchSize: 10,
    sortBy: 'posted_at',
  });
  assert.deepEqual(
    byNewest.selected.map((r) => r.shortcode),
    ['S3', 'S2_DUP', 'S1'],
    'Expected Newest to sort strictly descending by posted_at with max 1 reel per creator'
  );

  // Lock key MUST isolate different minViews and sortBy values
  const k1 = buildUserFeedLockKey({
    userId: 'u1',
    profileId: 'p1',
    scope: 'my_niche',
    formatFilter: 'talking_head',
    minViews: 25_000,
    sortBy: 'views',
  });
  const k2 = buildUserFeedLockKey({
    userId: 'u1',
    profileId: 'p1',
    scope: 'my_niche',
    formatFilter: 'talking_head',
    minViews: 100_000,
    sortBy: 'views',
  });
  const k3 = buildUserFeedLockKey({
    userId: 'u1',
    profileId: 'p1',
    scope: 'my_niche',
    formatFilter: 'talking_head',
    minViews: 25_000,
    sortBy: 'posted_at',
  });
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
});

test('6. End-to-End HTTP POST /api/reels/feed & /api/reels/load-more enforce minViews + label-normalized format with fast response', async () => {
  const pool: RadarScoutReelRow[] = [
    ...Array.from({ length: 12 }, (_, i) =>
      makeReel({
        shortcode: `CB_HIGH_${i}`,
        creator_handle: `cinema_creator_${i}`,
        views: 45_000 + i * 5_000,
        video_format: 'cinematic_broll',
        format_source: 'ai_vision',
        format_confidence: 0.93,
        niche_clusters: ['filmmaking', 'solo-filmmaking', 'cinematic-storytelling'],
      })
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      makeReel({
        shortcode: `CB_LOW_${i}`,
        creator_handle: `low_creator_${i}`,
        views: 1_100 + i * 100,
        video_format: 'cinematic_broll',
        format_source: 'ai_vision',
        format_confidence: 0.9,
        niche_clusters: ['filmmaking', 'solo-filmmaking', 'cinematic-storytelling'],
      })
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      makeReel({
        shortcode: `TH_HIGH_${i}`,
        creator_handle: `talk_creator_${i}`,
        views: 120_000 + i * 1_000,
        video_format: 'talking_head',
        format_source: 'ai_vision',
        format_confidence: 0.95,
        niche_clusters: ['filmmaking', 'solo-filmmaking', 'cinematic-storytelling'],
      })
    ),
  ];

  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'filter-http-user', exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  const fakeJwt = `${header}.${payload}.sig`;
  setSupabaseTokenVerifierForTests(async (token) =>
    token === fakeJwt
      ? {
          uid: 'filter-http-user',
          id: 'filter-http-user',
          email: 'filter-http@example.com',
          email_verified: true,
          is_anonymous: false,
        }
      : null
  );

  const db = createMockSupabase(pool);
  const app = express();
  app.use(express.json());
  app.use(createReelsFeedRouter({ getSupabaseClient: () => db.client }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const startMs = performance.now();
    const feedRes = await fetch(`${baseUrl}/api/reels/feed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({
        scope: 'my_niche',
        format: 'Cinematic B-Roll', // Display label!
        minViews: 25_000,
        sort: 'views',
        primaryNiche: 'Filmmaking',
        language: 'English',
        batchSize: 6,
      }),
    });
    const elapsedMs = performance.now() - startMs;
    assert.equal(feedRes.status, 200);
    assert.ok(elapsedMs < 400, `Expected warm feed read <400ms, took ${elapsedMs.toFixed(1)}ms`);

    const feedBody = (await feedRes.json()) as {
      reels: Array<{ shortcode: string; views: number; video_format: VideoRadarStoredFormat; format_source?: VideoRadarFormatSource }>;
    };
    assert.equal(feedBody.reels.length, 6);
    for (let i = 0; i < feedBody.reels.length; i += 1) {
      const r = feedBody.reels[i];
      assert.equal(r.video_format, 'cinematic_broll');
      assert.ok(r.views >= 25_000);
      if (i > 0) {
        assert.ok(feedBody.reels[i - 1].views >= r.views, 'Expected descending views sort');
      }
    }

    // Load more with exact same filters excludes already seen and returns remaining 6 qualifying reels
    const loadMoreRes = await fetch(`${baseUrl}/api/reels/load-more`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeJwt}`,
      },
      body: JSON.stringify({
        tab: 'all',
        scope: 'my_niche',
        format: 'Cinematic B-Roll',
        minViews: 25_000,
        sort: 'views',
        primaryNiche: 'Filmmaking',
        language: 'English',
        page: 2,
        batchSize: 6,
        excludeIds: feedBody.reels.map((r) => r.shortcode),
      }),
    });
    assert.equal(loadMoreRes.status, 200);
    const moreBody = (await loadMoreRes.json()) as {
      reels: Array<{ shortcode: string; views: number; video_format: VideoRadarStoredFormat }>;
    };
    assert.equal(moreBody.reels.length, 6);
    const page1Set = new Set(feedBody.reels.map((r) => r.shortcode));
    for (const r of moreBody.reels) {
      assert.equal(r.video_format, 'cinematic_broll');
      assert.ok(r.views >= 25_000);
      assert.ok(!page1Set.has(r.shortcode), `Duplicate reel ${r.shortcode} on load-more`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});

test('7. FormatClassifier handles AbortError silently with per-shortcode cooldown and isolates thumbnail failures from Vision signal', async () => {
  const row = makeReel({
    shortcode: 'DcU1QA-zfh7',
    video_format: 'unclassified',
    format_source: 'heuristic',
    format_confidence: 0.2,
    thumb_r2_url: 'https://media.example.com/slow-thumb.jpg',
  });
  const db = createMockSupabase([row]);

  const warnMessages: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnMessages.push(args.map(String).join(' '));
  };

  let invocations = 0;
  let signalWasAbortedOnStart: boolean | null = null;
  try {
    const failFetch = (async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch;

    const first = await classifyReelsFormatWithVision([row], {
      supabase: db.client,
      fetchImpl: failFetch,
      timeoutMs: 2_000,
      visionModelImpl: async (args) => {
        invocations += 1;
        signalWasAbortedOnStart = args.signal.aborted;
        const abortErr = new Error('This operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      },
    });

    assert.equal(first.length, 0);
    assert.equal(invocations, 1);
    assert.equal(signalWasAbortedOnStart, false, 'Thumbnail failure must not abort Vision model signal');
    assert.equal(
      warnMessages.filter((m) => m.includes('FormatClassifier')).length,
      0,
      `Expected zero noisy FormatClassifier warnings on transient AbortError, got: ${warnMessages.join('; ')}`
    );

    // Immediate retry should be skipped by per-shortcode cooldown
    const second = await classifyReelsFormatWithVision([row], {
      supabase: db.client,
      fetchImpl: failFetch,
      timeoutMs: 2_000,
      visionModelImpl: async () => {
        invocations += 1;
        return JSON.stringify({
          format: 'talking_head',
          confidence: 0.9,
          has_visible_speaker: true,
          is_music_broll: false,
        });
      },
    });
    assert.equal(second.length, 0);
    assert.equal(invocations, 1, 'Expected timed-out shortcode to cool down and skip immediate retry');
  } finally {
    console.warn = origWarn;
  }
});

