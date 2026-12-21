import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildFeedMemoryView,
  buildTasteProfileFromFeedbackRows,
  clearRadarTasteCachesForTests,
  computeTasteAffinityScore,
  getRadarTasteProfile,
  hasActiveFeedMemory,
  recordRadarFeedback,
  resetRadarTasteProfile,
  updateRadarFeedMemoryItem,
} from '../src/services/radar/radarTasteService.ts';
import { rankAndComposeHybridBatch } from '../src/services/radar/radarFeedRanker.ts';
import {
  clearRadarScoutStateForTests,
  executeHybridRadarScout,
  selectSnowballCreators,
  type RadarScoutReelRow,
} from '../src/services/radar/radarScoutWorker.ts';
import { buildDnaRadarPlan } from '../src/services/radar/dnaRadarPlanner.ts';

/**
 * Strict mock Supabase client enforcing canonical `0001_youtumax_core_schema.sql` columns ONLY:
 * - `user_radar_feedback(user_id, profile_id, shortcode, signal, features_json, created_at, updated_at)`
 * - `user_radar_taste(user_id, profile_id, signal_count, taste_vector_json, updated_at)`
 * Fails with Postgres `42703` if any legacy column (`video_id`, `features`, `taste_vector`, `last_reset_at`) is queried.
 */
function createStrictCanonicalSupabaseMock() {
  const feedbackRows: Array<Record<string, unknown>> = [];
  const tasteRows = new Map<string, Record<string, unknown>>();

  const assertCanonicalColumns = (table: string, cols: string[]) => {
    const allowedFeedback = new Set([
      'user_id',
      'profile_id',
      'shortcode',
      'signal',
      'features_json',
      'created_at',
      'updated_at',
    ]);
    const allowedTaste = new Set([
      'user_id',
      'profile_id',
      'signal_count',
      'taste_vector_json',
      'updated_at',
    ]);
    const allowed = table === 'user_radar_feedback' ? allowedFeedback : allowedTaste;
    for (const c of cols) {
      if (!allowed.has(c)) {
        return { code: '42703', message: `column "${c}" of relation "${table}" does not exist` };
      }
    }
    return null;
  };

  const client = {
    from(table: string) {
      if (table !== 'user_radar_feedback' && table !== 'user_radar_taste') {
        const emptyBuilder = {
          select: () => emptyBuilder,
          eq: () => emptyBuilder,
          overlaps: () => emptyBuilder,
          not: () => emptyBuilder,
          order: () => emptyBuilder,
          limit: () => Promise.resolve({ data: [], error: null }),
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          upsert: () => Promise.resolve({ data: null, error: null }),
        };
        return emptyBuilder;
      }

      return {
        select(selectStr: string) {
          const cols = selectStr
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const colErr = assertCanonicalColumns(table, cols);
          const filters: Array<{ col: string; val: unknown }> = [];
          const chain = {
            eq(col: string, val: unknown) {
              filters.push({ col, val });
              return chain;
            },
            order() {
              return chain;
            },
            limit(n: number) {
              if (colErr) return Promise.resolve({ data: null, error: colErr });
              if (table === 'user_radar_feedback') {
                const matched = feedbackRows
                  .filter((r) => filters.every((f) => r[f.col] === f.val))
                  .slice(0, n);
                return Promise.resolve({ data: matched.map((r) => ({ ...r })), error: null });
              }
              return Promise.resolve({ data: [], error: null });
            },
            maybeSingle() {
              if (colErr) return Promise.resolve({ data: null, error: colErr });
              if (table === 'user_radar_taste') {
                const uid = filters.find((f) => f.col === 'user_id')?.val;
                const pid = filters.find((f) => f.col === 'profile_id')?.val;
                const row = tasteRows.get(`${uid}:${pid}`) || null;
                return Promise.resolve({ data: row ? { ...row } : null, error: null });
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
          return chain;
        },
        upsert(payload: Record<string, unknown>) {
          const colErr = assertCanonicalColumns(table, Object.keys(payload));
          if (colErr) return Promise.resolve({ data: null, error: colErr });
          if (table === 'user_radar_feedback') {
            const idx = feedbackRows.findIndex(
              (r) =>
                r.user_id === payload.user_id &&
                r.profile_id === payload.profile_id &&
                r.shortcode === payload.shortcode
            );
            const copy = JSON.parse(JSON.stringify(payload));
            if (idx >= 0) feedbackRows[idx] = copy;
            else feedbackRows.unshift(copy);
          } else {
            tasteRows.set(
              `${payload.user_id}:${payload.profile_id}`,
              JSON.parse(JSON.stringify(payload))
            );
          }
          return Promise.resolve({ data: payload, error: null });
        },
        delete() {
          const filters: Array<{ col: string; val: unknown }> = [];
          const runDelete = () => {
            if (table === 'user_radar_feedback') {
              for (let i = feedbackRows.length - 1; i >= 0; i -= 1) {
                if (filters.every((f) => feedbackRows[i][f.col] === f.val)) {
                  feedbackRows.splice(i, 1);
                }
              }
            }
            return Promise.resolve({ data: null, error: null });
          };
          const chain = {
            eq(col: string, val: unknown) {
              filters.push({ col, val });
              return chain;
            },
            then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
              runDelete().then(onFulfilled, onRejected),
          };
          return chain;
        },
      };
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    feedbackRows,
    tasteRows,
  };
}

function makeCandidateReel(overrides: Partial<RadarScoutReelRow> & { shortcode: string }): RadarScoutReelRow {
  return {
    permalink: overrides.permalink || `https://www.instagram.com/reel/${overrides.shortcode}/`,
    creator_handle: overrides.creator_handle || `creator_${overrides.shortcode}`,
    title: overrides.title || 'Clean beauty morning skincare routine',
    caption: overrides.caption || 'Daily glow routine and natural skincare tips',
    views: overrides.views ?? 120_000,
    likes: overrides.likes ?? 6_500,
    comments: overrides.comments ?? 180,
    engagement_rate: overrides.engagement_rate ?? 5.6,
    outlier_score: overrides.outlier_score ?? 3.2,
    duration_sec: overrides.duration_sec ?? 34,
    posted_at: overrides.posted_at ?? new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    video_format: overrides.video_format ?? 'talking_head',
    format_source: 'ai_vision',
    niche_clusters: overrides.niche_clusters ?? ['beauty-skincare'],
    niche_tags: overrides.niche_tags ?? ['beauty-skincare'],
    search_tags: overrides.search_tags ?? ['src:open_discovery', 'lang:en', 'rel:88', 'presenter:female'],
    trend_keywords: overrides.trend_keywords ?? ['skincare', 'morning routine'],
    language: 'en',
    niche_confidence: 0.9,
    is_low_craft: false,
    is_shock_or_graphic: false,
    thumb_r2_url: 'https://cdn.example.com/thumb.webp',
    video_r2_url: null,
    video_cached: false,
    last_stats_refresh_at: null,
    ...overrides,
  };
}

test('1. Cross-restart persistence via canonical 0001_youtumax_core_schema columns (shortcode, features_json, taste_vector_json)', async () => {
  clearRadarTasteCachesForTests();
  const { supabase, feedbackRows, tasteRows } = createStrictCanonicalSupabaseMock();
  const userId = 'user-persist-1';
  const profileId = 'profile-beauty';

  await recordRadarFeedback({
    userId,
    profileId,
    videoId: 'REEL_GLOW_1',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'Minimalist morning skincare routine for sensitive skin',
      caption: 'Natural hydrating serum and barrier repair routine',
      creator_handle: 'glowwithmaya',
      video_format: 'talking_head',
      duration_sec: 32,
      niche_clusters: ['beauty-skincare', 'personal-care'],
      search_tags: ['presenter:female', 'lang:en', 'rel:92'],
    },
    supabase,
  });

  await recordRadarFeedback({
    userId,
    profileId,
    videoId: 'REEL_ADAPT_2',
    signal: 'adapted',
    reelMetadata: {
      title: 'Daily wellness ritual and glass skin prep',
      caption: 'Simple three step night routine',
      creator_handle: 'skinritualist',
      video_format: 'broll_voiceover',
      duration_sec: 28,
      niche_clusters: ['beauty-skincare'],
    },
    supabase,
  });

  assert.equal(feedbackRows.length, 2);
  assert.equal(tasteRows.size, 1);

  // Simulate full server restart / fresh browser login by wiping all in-memory caches
  clearRadarTasteCachesForTests();

  const reloaded = await getRadarTasteProfile({ userId, profileId, supabase });
  const view = buildFeedMemoryView(reloaded, 'female');

  assert.equal(reloaded.memoryEnabled, true);
  assert.equal(reloaded.positiveSignalCount, 2);
  assert.deepEqual(reloaded.likedVideoIds, ['reel_glow_1']);
  assert.ok(view.niches.some((n) => n.key === 'beauty-skincare'));
  assert.ok(view.keywords.some((k) => k.key.includes('skincare') || k.key.includes('morning')));
  assert.ok(view.formats.some((f) => f.key === 'talking_head' && f.label === 'Talking Head'));
  assert.ok(view.creators.some((c) => c.handle === 'glowwithmaya'));
  // Ensure internal prefixes never leak into visible Feed Memory
  assert.ok(view.niches.every((n) => !n.key.includes(':')));
  assert.ok(view.keywords.every((k) => !k.key.includes(':')));
});

test('2. Permanent retention: 120-day-old More like this signal does NOT decay toward zero', () => {
  const nowMs = Date.now();
  const age120DaysIso = new Date(nowMs - 120 * 24 * 60 * 60 * 1000).toISOString();

  const profile = buildTasteProfileFromFeedbackRows({
    userId: 'user-perm-1',
    profileId: 'default',
    nowMs,
    rows: [
      {
        user_id: 'user-perm-1',
        profile_id: 'default',
        video_id: 'old_reel_1',
        shortcode: 'old_reel_1',
        signal: 'more_like_this',
        features_json: {
          videoFormat: 'talking_head',
          clusters: ['beauty-skincare'],
          keywords: ['glass skin', 'morning routine'],
          durationBucket: 'mid',
          creatorHandle: 'mayaglow',
        },
        created_at: age120DaysIso,
        updated_at: age120DaysIso,
      },
    ],
  });

  // Under old 14-day half-life, 120 days would decay by 0.5^(120/14) ~= 0.0026 (essentially wiped out).
  // Under permanent retention, tanh(1.0 / 2.0) ~= 0.4621!
  assert.ok(
    (profile.tasteVector.formats.talking_head || 0) >= 0.45,
    `Expected permanent format weight >= 0.45 after 120 days, got ${profile.tasteVector.formats.talking_head}`
  );
  assert.ok(
    (profile.tasteVector.clusters['beauty-skincare'] || 0) >= 0.45,
    'Expected permanent niche cluster weight >= 0.45 after 120 days'
  );

  const affinity = computeTasteAffinityScore(
    {
      title: 'Glass skin morning routine breakdown',
      video_format: 'talking_head',
      niche_clusters: ['beauty-skincare'],
      duration_sec: 35,
      creator_handle: 'freshothercreator',
    },
    profile
  );
  assert.ok(
    affinity.totalBoost >= 10,
    `Expected strong permanent affinity boost >= 10 after 120 days, got ${affinity.totalBoost}`
  );
});

test('3. Granular remove persists across restart, prevents resurrection, and excludes suppressed items from live scouting', async () => {
  clearRadarTasteCachesForTests();
  clearRadarScoutStateForTests();
  const { supabase } = createStrictCanonicalSupabaseMock();
  const userId = 'user-remove-1';
  const profileId = 'profile-edit';

  await recordRadarFeedback({
    userId,
    profileId,
    videoId: 'REEL_A',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'Studio lighting setup and natural skincare glow',
      caption: 'Soft lighting tips and clean skincare routine',
      creator_handle: 'removedcreator',
      video_format: 'talking_head',
      niche_clusters: ['beauty-skincare', 'studio-lighting'],
    },
    supabase,
  });

  // Remove keyword "lighting" and creator "@removedcreator"
  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'remove',
    category: 'keyword',
    value: 'lighting',
    supabase,
  });
  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'remove',
    category: 'creator',
    value: '@removedcreator',
    supabase,
  });

  // Simulate restart / reload
  clearRadarTasteCachesForTests();
  const afterReload = await getRadarTasteProfile({ userId, profileId, supabase });
  const viewAfterReload = buildFeedMemoryView(afterReload);
  assert.ok(afterReload.suppressed.keyword.includes('lighting'));
  assert.ok(afterReload.suppressed.creator.includes('removedcreator'));
  assert.ok(!viewAfterReload.keywords.some((k) => k.key === 'lighting'));
  assert.ok(!viewAfterReload.creators.some((c) => c.handle === 'removedcreator'));

  // Anti-resurrection: another More like this with the same keyword & creator must NEVER resurrect them
  await recordRadarFeedback({
    userId,
    profileId,
    videoId: 'REEL_B',
    signal: 'more_like_this',
    reelMetadata: {
      title: 'Best lighting hacks for skincare videos',
      caption: 'lighting tutorial for home creators',
      creator_handle: 'removedcreator',
      video_format: 'talking_head',
      niche_clusters: ['beauty-skincare'],
    },
    supabase,
  });

  const afterSecondLike = await getRadarTasteProfile({ userId, profileId, supabase });
  const viewAfterSecondLike = buildFeedMemoryView(afterSecondLike);
  assert.ok(!viewAfterSecondLike.keywords.some((k) => k.key === 'lighting'));
  assert.ok(!viewAfterSecondLike.creators.some((c) => c.handle === 'removedcreator'));
  assert.equal(afterSecondLike.tasteVector.keywords.lighting, undefined);
  assert.equal(afterSecondLike.tasteVector.creators.removedcreator, undefined);

  // Live scouting exclusion: suppressed creator never snowballed, suppressed keyword never queried
  const snowballed = await selectSnowballCreators(null, ['beauty-skincare'], 'en', 4, Date.now(), {
    tasteProfile: afterSecondLike,
    tunedEnabled: true,
  });
  assert.ok(!snowballed.some((c) => c.handle === 'removedcreator'));

  const fetchedPaths: string[] = [];
  const plan = buildDnaRadarPlan({
    primaryNiche: 'beauty skincare',
    secondaryNiches: ['natural glow'],
    targetLanguage: 'English',
    creatorPersona: 'female',
  });
  await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    maxApiCalls: 3,
    source: 'test',
    tasteProfile: afterSecondLike,
    creatorPersona: 'female',
    tunedEnabled: true,
    deps: {
      supabase: null,
      skipR2Mirror: true,
      skipVisionClassification: true,
      triageDeps: { deterministicOnly: true },
      scrapeJsonImpl: async (reqPath: string) => {
        fetchedPaths.push(reqPath);
        return { items: [] };
      },
    },
  });

  assert.ok(fetchedPaths.length >= 1, 'Expected live scout queries to run');
  for (const p of fetchedPaths) {
    assert.ok(
      !decodeURIComponent(p).toLowerCase().includes('lighting'),
      `Suppressed keyword "lighting" must never appear in live scout path: ${p}`
    );
    assert.ok(
      !decodeURIComponent(p).toLowerCase().includes('removedcreator'),
      `Suppressed creator must never appear in live scout path: ${p}`
    );
  }
});

test('4. Granular add (pinned) works at 0 likes, survives restart, boosts ranking, and feeds live scouting', async () => {
  clearRadarTasteCachesForTests();
  clearRadarScoutStateForTests();
  const { supabase } = createStrictCanonicalSupabaseMock();
  const userId = 'user-pin-1';
  const profileId = 'profile-pin';

  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'add',
    category: 'keyword',
    value: 'glass skin',
    supabase,
  });
  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'add',
    category: 'creator',
    value: '@pinnedbeauty',
    supabase,
  });

  clearRadarTasteCachesForTests();
  const reloaded = await getRadarTasteProfile({ userId, profileId, supabase });
  const view = buildFeedMemoryView(reloaded);

  assert.equal(hasActiveFeedMemory(reloaded), true);
  assert.ok(view.keywords.some((k) => k.key === 'glass skin' && k.source === 'pinned'));
  assert.ok(view.creators.some((c) => c.handle === 'pinnedbeauty' && c.source === 'pinned'));

  const pinnedBoost = computeTasteAffinityScore(
    {
      title: 'How I got glass skin in 7 days',
      caption: 'Hydration barrier routine',
      creator_handle: 'otherbeautycreator',
      niche_clusters: ['beauty-skincare'],
    },
    reloaded
  );
  assert.ok(pinnedBoost.totalBoost > 0, `Expected pinned keyword boost > 0, got ${pinnedBoost.totalBoost}`);

  const snowballed = await selectSnowballCreators(null, ['beauty-skincare'], 'en', 3, Date.now(), {
    tasteProfile: reloaded,
    tunedEnabled: true,
  });
  assert.ok(snowballed.some((c) => c.handle === 'pinnedbeauty'));
});

test('5. Master ON/OFF toggle persists across restart and controls 65/35 [8 matched / 4 broad] vs 100% broad mode', async () => {
  clearRadarTasteCachesForTests();
  const { supabase } = createStrictCanonicalSupabaseMock();
  const userId = 'user-toggle-1';
  const profileId = 'default';

  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'add',
    category: 'keyword',
    value: 'skincare routine',
    supabase,
  });
  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'toggle_enabled',
    enabled: false,
    supabase,
  });

  clearRadarTasteCachesForTests();
  const disabledProfile = await getRadarTasteProfile({ userId, profileId, supabase });
  assert.equal(disabledProfile.memoryEnabled, false);
  assert.equal(hasActiveFeedMemory(disabledProfile), false);

  const candidates: RadarScoutReelRow[] = Array.from({ length: 16 }, (_, idx) =>
    makeCandidateReel({
      shortcode: `REEL_${idx + 1}`,
      creator_handle: `creator_${idx + 1}`,
      title: idx < 10 ? 'Morning skincare routine for glowing skin' : 'Minimalist room organization ideas',
      search_tags: [
        'src:open_discovery',
        'lang:en',
        'rel:88',
        idx < 10 ? 'presenter:female' : 'presenter:male',
      ],
      outlier_score: idx < 10 ? 3.5 : 4.2,
    })
  );

  // When persisted memoryEnabled === false and caller omits explicit override -> 100% Broad Discovery
  const broadBatch = rankAndComposeHybridBatch({
    candidates,
    targetClusters: ['beauty-skincare'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    tasteProfile: disabledProfile,
    creatorPersona: 'female',
  });
  assert.equal(broadBatch.tunedMode, 'broad_100');
  assert.equal(broadBatch.selected.length, 12);

  // Re-enable Feed Memory -> persists across restart and activates 65/35 (8 matched / 4 broad)
  await updateRadarFeedMemoryItem({
    userId,
    profileId,
    action: 'toggle_enabled',
    enabled: true,
    supabase,
  });
  clearRadarTasteCachesForTests();
  const enabledProfile = await getRadarTasteProfile({ userId, profileId, supabase });
  assert.equal(enabledProfile.memoryEnabled, true);

  const blendedBatch = rankAndComposeHybridBatch({
    candidates,
    targetClusters: ['beauty-skincare'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 12,
    sortBy: 'fresh_mix',
    tasteProfile: enabledProfile,
    creatorPersona: 'female',
  });
  assert.equal(blendedBatch.tunedMode, 'blended_65_35');
  assert.equal(blendedBatch.selected.length, 12);
  assert.equal(blendedBatch.tasteGuidedCount, 8);
  assert.equal(blendedBatch.explorationCount, 4);

  // Reset clears all signals, pinned, and suppressed cleanly
  const reset = await resetRadarTasteProfile({ userId, profileId, supabase });
  assert.equal(reset.signalCount, 0);
  assert.equal(reset.pinned.keyword.length, 0);
  assert.equal(reset.suppressed.keyword.length, 0);
});

test('6. VideoRadar UI replaces old "Tuned (" / "Tuned ·" pill labels with "Feed Memory"', () => {
  const feedViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ReelsResearchFeedView.tsx'),
    'utf8'
  );
  const filtersSheetSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/VideoRadarFiltersSheet.tsx'),
    'utf8'
  );

  assert.ok(
    feedViewSrc.includes('data-testid="videoradar-feed-memory-btn"'),
    'Expected Feed Memory toolbar button in ReelsResearchFeedView.tsx'
  );
  assert.ok(
    feedViewSrc.includes('Feed Memory'),
    'Expected Feed Memory label in ReelsResearchFeedView.tsx'
  );
  assert.ok(
    !/Tuned\s*\(/.test(feedViewSrc) && !/Tuned\s*·/.test(feedViewSrc),
    'Old "Tuned (" or "Tuned ·" pill text must not remain in ReelsResearchFeedView.tsx'
  );
  assert.ok(
    !/Tuned\s*\(/.test(filtersSheetSrc) && !/Tuned\s*·/.test(filtersSheetSrc),
    'Old "Tuned (" or "Tuned ·" pill text must not remain in VideoRadarFiltersSheet.tsx'
  );
});
