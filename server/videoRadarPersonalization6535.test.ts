import test from 'node:test';
import assert from 'node:assert/strict';

import {
  recordRadarFeedback,
  getRadarTasteProfile,
  createEmptyTasteProfile,
  CREATOR_AXIS_POOL_A_BOOST_SHARE,
  computeTasteAffinityScore,
  type RadarTasteProfile,
} from '../src/services/radar/radarTasteService.ts';
import {
  attachTriageTagsToSearchTags,
  extractPresenterPersonaFromTags,
  triageReelsBatch,
  verifyCandidateCreatorsBatch,
} from './videoRadarTriageService.ts';
import { buildDnaRadarPlan } from '../src/services/radar/dnaRadarPlanner.ts';
import {
  normalizeCanonicalNiche,
  getAllowedAdjacentCanonicalNiches,
} from '../src/services/radar/nicheClassifier.ts';
import { rankAndComposeHybridBatch } from '../src/services/radar/radarFeedRanker.ts';
import {
  enforceUnambiguousCraftSearchQuery,
  selectSnowballCreators,
  executeHybridRadarScout,
  CREATOR_SNOWBALL_LIKED_COOLDOWN_MS,
  type RadarScoutReelRow,
} from '../src/services/radar/radarScoutWorker.ts';
import { computeRadarNicheSignature } from '../src/utils/videoRadarNicheUtils.ts';

function createCanonicalSupabaseMock() {
  const feedbackRows: Array<Record<string, unknown>> = [];
  const tasteRows: Array<Record<string, unknown>> = [];
  const globalReels: Array<Record<string, unknown>> = [];
  const seenWrites: Array<{ table: string; op: string; payload: Record<string, unknown> }> = [];

  const getStore = (table: string) => {
    if (table === 'user_radar_feedback') return feedbackRows;
    if (table === 'user_radar_taste') return tasteRows;
    if (table === 'global_reels') return globalReels;
    return [];
  };

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let limitCount: number | null = null;
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return chain;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((row) => set.has(row[col]));
          return chain;
        },
        order() {
          return chain;
        },
        limit(n: number) {
          limitCount = n;
          return chain;
        },
        upsert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const items = Array.isArray(payload) ? payload : [payload];
          const store = getStore(table);
          for (const item of items) {
            seenWrites.push({ table, op: 'upsert', payload: { ...item } });
            if (table === 'user_radar_feedback') {
              const idx = store.findIndex(
                (r) =>
                  r.user_id === item.user_id &&
                  r.profile_id === item.profile_id &&
                  r.shortcode === item.shortcode
              );
              if (idx >= 0) store[idx] = { ...store[idx], ...item };
              else store.push({ ...item });
            } else if (table === 'user_radar_taste') {
              const idx = store.findIndex(
                (r) => r.user_id === item.user_id && r.profile_id === item.profile_id
              );
              if (idx >= 0) store[idx] = { ...store[idx], ...item };
              else store.push({ ...item });
            }
          }
          return Promise.resolve({ data: items, error: null });
        },
        delete() {
          const deleteFilters: Array<(row: Record<string, unknown>) => boolean> = [];
          const delChain: Record<string, unknown> = {
            eq(col: string, val: unknown) {
              deleteFilters.push((row) => row[col] === val);
              return delChain;
            },
            then(resolve: (value: unknown) => unknown) {
              const store = getStore(table);
              for (let i = store.length - 1; i >= 0; i -= 1) {
                if (deleteFilters.every((fn) => fn(store[i]))) {
                  store.splice(i, 1);
                }
              }
              return Promise.resolve({ data: null, error: null }).then(resolve);
            },
          };
          return delChain;
        },
        maybeSingle() {
          const rows = getStore(table).filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        },
        then(resolve: (value: unknown) => unknown) {
          let rows = getStore(table).filter((r) => filters.every((fn) => fn(r)));
          if (typeof limitCount === 'number') rows = rows.slice(0, limitCount);
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  return { client, feedbackRows, tasteRows, seenWrites };
}

function makeScoutReel(overrides: Partial<RadarScoutReelRow> & { shortcode: string }): RadarScoutReelRow {
  const { shortcode, ...rest } = overrides;
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: `creator_${shortcode}`,
    title: 'Morning self-care routine reset',
    caption: 'My everyday glowing skin morning routine and lifestyle tips',
    thumb_r2_url: 'https://cdn.example.com/thumb.jpg',
    video_r2_url: null,
    video_cached: false,
    views: 180_000,
    likes: 14_000,
    comments: 320,
    engagement_rate: 0.08,
    outlier_score: 4.5,
    video_format: 'talking_head',
    duration_sec: 28,
    niche_tags: ['lifestyle'],
    niche_clusters: ['lifestyle-personal-care'],
    search_tags: ['rel:core', 'spam:clean', 'presenter:unknown'],
    trend_keywords: ['morning routine'],
    posted_at: new Date(Date.now() - 2 * 24 * 3600_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    ...rest,
  };
}

test('1. Canonical schema persistence writes shortcode/features_json/taste_vector_json, strips internal tags, and separates positive vs negative signal counts', async () => {
  const mock = createCanonicalSupabaseMock();
  const supabase = mock.client as unknown as Parameters<typeof recordRadarFeedback>[0]['supabase'];

  const posRes = await recordRadarFeedback({
    userId: 'u_canon_1',
    profileId: 'prof_lifestyle',
    videoId: 'SC_POS_01',
    signal: 'more_like_this',
    reelMetadata: {
      shortcode: 'SC_POS_01',
      title: 'My glow-up morning routine',
      caption: 'Simple skincare routine for busy mornings',
      creator_handle: 'anna_glows',
      video_format: 'talking_head',
      duration_sec: 32,
      niche_clusters: ['lifestyle-personal-care'],
      search_tags: ['presenter:female', 'rel:core', 'spam:clean', 'morning-routine'],
    },
    supabase,
  });

  assert.equal(posRes.positiveSignalCount, 1);
  assert.equal(posRes.negativeSignalCount, 0);
  assert.equal(posRes.signalCount, 1);

  const fbWrite = mock.seenWrites.find((w) => w.table === 'user_radar_feedback');
  assert.ok(fbWrite, 'should upsert user_radar_feedback');
  assert.equal(fbWrite.payload.shortcode, 'sc_pos_01');
  assert.equal('video_id' in fbWrite.payload, false, 'must NOT write legacy video_id column');
  assert.equal('features' in fbWrite.payload, false, 'must NOT write legacy features column');
  assert.ok(fbWrite.payload.features_json && typeof fbWrite.payload.features_json === 'object');

  const featuresJson = fbWrite.payload.features_json as Record<string, unknown>;
  assert.equal(featuresJson.presenterPersona, 'female');
  const clusters = (featuresJson.clusters as string[]) || [];
  assert.ok(
    clusters.every((c) => !c.startsWith('presenter:') && !c.startsWith('rel:') && !c.startsWith('spam:')),
    `internal prefixes must be stripped from clusters, got: ${JSON.stringify(clusters)}`
  );

  const tasteWrite = mock.seenWrites.find((w) => w.table === 'user_radar_taste');
  assert.ok(tasteWrite, 'should upsert user_radar_taste');
  assert.equal('taste_vector' in tasteWrite.payload, false, 'must NOT write legacy taste_vector');
  assert.equal('last_reset_at' in tasteWrite.payload, false, 'must NOT write legacy last_reset_at');
  assert.ok(tasteWrite.payload.taste_vector_json && typeof tasteWrite.payload.taste_vector_json === 'object');

  // Record a negative Hide signal and ensure positiveSignalCount stays 1 while negativeSignalCount becomes 1
  const negRes = await recordRadarFeedback({
    userId: 'u_canon_1',
    profileId: 'prof_lifestyle',
    videoId: 'SC_NEG_01',
    signal: 'less_like_this',
    reelMetadata: {
      shortcode: 'SC_NEG_01',
      creator_handle: 'noisy_promo',
      video_format: 'listicle_tips',
      search_tags: ['presenter:male', 'rel:core'],
    },
    supabase,
  });

  assert.equal(negRes.positiveSignalCount, 1);
  assert.equal(negRes.negativeSignalCount, 1);
  assert.equal(negRes.signalCount, 2);

  // Removing the positive like leaves positiveSignalCount at 0 (so UI never shows "Tuned (1)" from a sole Hide)
  const remRes = await recordRadarFeedback({
    userId: 'u_canon_1',
    profileId: 'prof_lifestyle',
    videoId: 'SC_POS_01',
    signal: 'remove',
    supabase,
  });
  assert.equal(remRes.positiveSignalCount, 0);
  assert.equal(remRes.negativeSignalCount, 1);

  const hydrated = await getRadarTasteProfile({
    userId: 'u_canon_1',
    profileId: 'prof_lifestyle',
    supabase,
  });
  assert.equal(hydrated.positiveSignalCount, 0);
  assert.equal(hydrated.negativeSignalCount, 1);
});

test('2. Zero-cost presenter:* triage tagging and creator personaFit verification work cleanly', async () => {
  const tagged = attachTriageTagsToSearchTags(['morning-routine'], {
    relevanceScore: 92,
    detectedLanguage: 'en',
    isSpamOrBait: false,
    canonicalFormat: 'talking_head',
    presenterPersona: 'female',
  });
  assert.ok(tagged.includes('presenter:female'));
  assert.equal(extractPresenterPersonaFromTags(tagged), 'female');

  let modelCallCount = 0;
  const triageRes = await triageReelsBatch(
    [
      {
        shortcode: 'TR_COUPLE_1',
        username: 'alexandmaya',
        title: 'Date night Q&A with my husband',
        caption: 'We tried this couple challenge after 5 years together',
        views: 250_000,
      },
    ],
    {
      targetNichePillars: ['Couple & Relationships'],
      targetLanguage: 'en',
      modelCaller: async () => {
        modelCallCount += 1;
        return [
          {
            shortcode: 'TR_COUPLE_1',
            relevanceScore: 94,
            detectedLanguage: 'en',
            isSpamOrBait: false,
            canonicalFormat: 'talking_head',
            presenterPersona: 'couple',
            reason: 'Authentic couple storytelling reel',
          },
        ];
      },
    }
  );
  assert.equal(modelCallCount, 1, 'must piggyback presenterPersona in the single existing triage call');
  assert.equal(triageRes.decisions.get('TR_COUPLE_1')?.presenterPersona, 'couple');

  const creatorDecisions = await verifyCandidateCreatorsBatch(
    [
      {
        handle: 'elena_lifestyle',
        bio: 'Daily skincare & calm morning routines',
        sampleCaption: 'My glass skin routine',
      },
      {
        handle: 'marcus_gear',
        bio: 'Mens fitness and cold plunge routines',
        sampleCaption: 'Bro split workout',
      },
    ],
    {
      targetNichePillars: ['Lifestyle & Personal Care'],
      targetLanguage: 'en',
      creatorPersona: 'female',
      modelCaller: async () => [
        {
          shortcode: 'creator:elena_lifestyle',
          relevanceScore: 92,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'talking_head',
          presenterPersona: 'female',
          reason: 'Female lifestyle creator',
        },
        {
          shortcode: 'creator:marcus_gear',
          relevanceScore: 86,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'talking_head',
          presenterPersona: 'male',
          reason: 'Male wellness creator',
        },
      ],
    }
  );
  const elena = creatorDecisions.find((d) => d.handle === 'elena_lifestyle');
  const marcus = creatorDecisions.find((d) => d.handle === 'marcus_gear');
  assert.equal(elena?.personaFit, 'match');
  assert.equal(marcus?.personaFit, 'mismatch');
});

test('3. Universal non-filmmaking niche taxonomy avoids workflow breakdown, B2B SaaS hijack, and filmmaking fallback', () => {
  const plan = buildDnaRadarPlan({
    creatorDna: {
      primaryNiche: 'Lifestyle & Personal Care',
      secondaryNiches: ['Couple & Relationships', 'Social Selling'],
      contentPillars: ['daily routines', 'skincare glow', 'network marketing tips'],
      targetAudience: 'Women aged 25-40 building side income while balancing family life',
      creatorPersona: 'female',
    },
  });

  assert.ok(
    plan.nicheClusters.some((c) =>
      [
        'lifestyle-personal-care',
        'couple-relationships',
        'social-selling-network-marketing',
        'beauty-skincare',
      ].includes(c)
    ),
    `Expected universal lifestyle/couple/social-selling clusters, got: ${JSON.stringify(plan.nicheClusters)}`
  );
  const allQueries = [
    ...plan.openDiscoveryQueries,
    ...(plan.tunedPersonaQueries || []),
    ...plan.adjacentCraftQueries,
  ];
  for (const q of allQueries) {
    assert.equal(
      /workflow breakdown|setup breakdown|cinematography lighting/i.test(q),
      false,
      `Query "${q}" leaked filmmaking/workflow jargon into lifestyle niche!`
    );
  }
  assert.ok(
    (plan.tunedPersonaQueries || []).length >= 1,
    'should emit persona-aware queries when creatorPersona is set'
  );

  const canonical = normalizeCanonicalNiche('Lifestyle, personal care, and network marketing');
  assert.equal(canonical, 'entertainment_lifestyle');
  assert.notEqual(canonical, 'business_marketing');

  const adjacent = getAllowedAdjacentCanonicalNiches(['entertainment_lifestyle']);
  assert.ok(adjacent.includes('beauty_skincare'));
  assert.equal(adjacent.includes('filmmaking'), false);

  const fallbackQuery = enforceUnambiguousCraftSearchQuery('daily routine', [
    'lifestyle-personal-care',
  ]);
  assert.equal(
    /cinematography|lighting breakdown/i.test(fallbackQuery),
    false,
    `Fallback query "${fallbackQuery}" must NEVER default to filmmaking`
  );

  const sigAny = computeRadarNicheSignature({
    primaryNiche: 'Lifestyle & Personal Care',
    creatorPersona: 'any',
  });
  const sigFemale = computeRadarNicheSignature({
    primaryNiche: 'Lifestyle & Personal Care',
    creatorPersona: 'female',
  });
  assert.notEqual(sigAny, sigFemale);
});

test('4. Two-Pool 65/35 ranker enforces [T,T,B] slot blend when ON, pure 100% Broad when OFF, and graceful sparse fallback', () => {
  const taste: RadarTasteProfile = {
    ...createEmptyTasteProfile('u_rank', 'p_1'),
    signalCount: 4,
    positiveSignalCount: 4,
    negativeSignalCount: 0,
    tasteVector: {
      formats: { talking_head: 2.5 },
      clusters: { 'lifestyle-personal-care': 2.5 },
      keywords: { storytelling: 2.0 },
      durations: { '15_35s': 1.5 },
      creators: { anna_glows: 2.2 },
      personas: { female: 2.5 },
      summary: {
        topFormats: ['talking_head'],
        topAngles: ['storytelling'],
        topClusters: ['lifestyle-personal-care'],
      },
    },
    likedVideoIds: ['LIKED_1', 'LIKED_2'],
  };

  // Pool A boost share should allow up to 25% creator boost while default remains 15%
  const defaultAff = computeTasteAffinityScore(
    makeScoutReel({
      shortcode: 'AFF_1',
      creator_handle: 'anna_glows',
      video_format: 'listicle_tips',
      niche_clusters: [],
    }),
    taste
  );
  const poolAAff = computeTasteAffinityScore(
    makeScoutReel({
      shortcode: 'AFF_1',
      creator_handle: 'anna_glows',
      video_format: 'listicle_tips',
      niche_clusters: [],
    }),
    taste,
    28,
    { creatorBoostShare: CREATOR_AXIS_POOL_A_BOOST_SHARE }
  );
  assert.ok(poolAAff.creatorComponent > defaultAff.creatorComponent);

  const candidates: RadarScoutReelRow[] = [
    ...Array.from({ length: 8 }, (_, idx) =>
      makeScoutReel({
        shortcode: `FEM_${idx + 1}`,
        creator_handle: idx === 0 ? 'anna_glows' : `female_creator_${idx + 1}`,
        outlier_score: 4.5 + idx * 0.2,
        views: 200_000 + idx * 20_000,
        video_format: 'talking_head',
        search_tags: ['rel:core', 'spam:clean', 'presenter:female'],
      })
    ),
    ...Array.from({ length: 6 }, (_, idx) =>
      makeScoutReel({
        shortcode: `MALE_OUTLIER_${idx + 1}`,
        creator_handle: `male_outlier_${idx + 1}`,
        outlier_score: 18.0 + idx * 2.0,
        views: 1_500_000 + idx * 100_000,
        video_format: 'cinematic_broll',
        search_tags: ['rel:core', 'spam:clean', 'presenter:male'],
      })
    ),
  ];

  const dnaPlan = buildDnaRadarPlan({
    creatorDna: { primaryNiche: 'Lifestyle & Personal Care', creatorPersona: 'female' },
  });

  const tunedBatch = rankAndComposeHybridBatch({
    candidates,
    targetClusters: dnaPlan.nicheClusters,
    scope: 'my_niche',
    formatFilter: 'all',
    sortBy: 'fresh_mix',
    batchSize: 12,
    tasteProfile: taste,
    creatorPersona: 'female',
    tunedEnabled: true,
    sessionSeed: 'seed_6535',
  });

  assert.equal(tunedBatch.tunedMode, 'blended_65_35');
  assert.equal(tunedBatch.selected.length, 12);
  assert.equal(tunedBatch.tasteGuidedCount, 8, '12-card [T,T,B] pattern yields 8 Tuned slots (66.7%)');
  assert.equal(tunedBatch.explorationCount, 4, '12-card [T,T,B] pattern yields 4 Broad slots (33.3%)');
  assert.ok(tunedBatch.personaMatchedCount >= 6, 'Pool A slots strongly favor female persona');

  // Broad slots (indices 2, 5, 8, 11) preserve breakout non-female outliers!
  const broadSlotReels = [2, 5, 8, 11].map((i) => tunedBatch.selected[i]);
  const maleOutliersInBroad = broadSlotReels.filter((r) =>
    r.shortcode.startsWith('MALE_OUTLIER_')
  ).length;
  assert.ok(
    maleOutliersInBroad >= 3,
    `Broad Discovery slots must preserve breakout non-female outliers, got ${maleOutliersInBroad}`
  );

  // When Tuned is OFF -> 100% Broad Discovery, zero persona/taste skew
  const broadBatch = rankAndComposeHybridBatch({
    candidates,
    targetClusters: dnaPlan.nicheClusters,
    scope: 'my_niche',
    formatFilter: 'all',
    sortBy: 'fresh_mix',
    batchSize: 12,
    tasteProfile: taste,
    creatorPersona: 'female',
    tunedEnabled: false,
    sessionSeed: 'seed_6535',
  });
  assert.equal(broadBatch.tunedMode, 'broad_100');
  assert.equal(broadBatch.tasteGuidedCount, 0);
  assert.equal(broadBatch.explorationCount, 12);
  assert.ok(
    broadBatch.selected[0].shortcode.startsWith('MALE_OUTLIER_'),
    'In Broad 100% mode, highest raw outlier wins slot 0 with zero persona penalty'
  );

  // Sparse-pool fallback: only opposite-persona reels exist -> never returns empty
  const sparseOnlyMale = candidates.filter((r) => r.shortcode.startsWith('MALE_OUTLIER_'));
  const sparseBatch = rankAndComposeHybridBatch({
    candidates: sparseOnlyMale,
    targetClusters: dnaPlan.nicheClusters,
    scope: 'my_niche',
    formatFilter: 'all',
    sortBy: 'fresh_mix',
    batchSize: 6,
    tasteProfile: taste,
    creatorPersona: 'female',
    tunedEnabled: true,
  });
  assert.equal(
    sparseBatch.selected.length,
    6,
    'Sparse opposite-persona pool must still fill batch cleanly'
  );
});

test('5. Live scouting splits 65/35 queries without duplicate -meme and snowballs liked creators with 12h cooldown', async () => {
  const taste: RadarTasteProfile = {
    ...createEmptyTasteProfile('u_scout', 'p_scout'),
    signalCount: 3,
    positiveSignalCount: 3,
    negativeSignalCount: 0,
    tasteVector: {
      formats: { talking_head: 1.8 },
      clusters: { 'lifestyle-personal-care': 2.0 },
      keywords: { storytelling: 1.5 },
      durations: {},
      creators: { liked_star_glow: 2.5 },
      personas: { female: 2.0 },
      summary: {
        topFormats: ['talking_head'],
        topAngles: ['storytelling'],
        topClusters: ['lifestyle-personal-care'],
      },
    },
    summary: {
      topFormats: ['talking_head'],
      topAngles: ['storytelling'],
      topClusters: ['lifestyle-personal-care'],
    },
  };

  const baseNow = Date.now();
  // First snowball call picks liked_star_glow
  const pickedFirst = await selectSnowballCreators(
    null,
    ['lifestyle-personal-care'],
    'en',
    3,
    baseNow,
    {
      tasteProfile: taste,
      creatorPersona: 'female',
      tunedEnabled: true,
    }
  );
  assert.ok(
    pickedFirst.some((c) => c.handle === 'liked_star_glow'),
    'Phase 0 must prioritize positively liked creator handle'
  );
  assert.equal(CREATOR_SNOWBALL_LIKED_COOLDOWN_MS, 12 * 60 * 60_000);

  const ranPaths: string[] = [];
  const plan = buildDnaRadarPlan({
    creatorDna: {
      primaryNiche: 'Lifestyle & Personal Care',
      secondaryNiches: ['Skincare Routine'],
      creatorPersona: 'female',
    },
  });

  const scoutResult = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    mode: 'cold_wave',
    tasteProfile: taste,
    creatorPersona: 'female',
    tunedEnabled: true,
    deps: {
      supabase: null,
      skipR2Mirror: true,
      skipVisionClassification: true,
      triageDeps: { deterministicOnly: true },
      scrapeJsonImpl: async (pathAndQuery) => {
        ranPaths.push(pathAndQuery);
        return {
          items: [
            {
              code: `LV_${ranPaths.length}`,
              pk: `pk_${ranPaths.length}`,
              play_count: 350_000,
              like_count: 24_000,
              comment_count: 420,
              taken_at: Math.floor(Date.now() / 1000) - 3600 * 12,
              video_duration: 28,
              caption: { text: 'My simple morning skincare & lifestyle routine for glowing skin' },
              user: {
                username: `lifestyle_creator_${ranPaths.length}`,
                full_name: 'Elena Skincare',
              },
              image_versions2: { candidates: [{ url: 'https://cdn.example.com/t.jpg' }] },
            },
          ],
        };
      },
    },
  });

  const searchPaths = ranPaths.filter((p) => p.includes('/search'));
  assert.ok(
    searchPaths.length >= 2,
    `Expected both Tuned and Broad search waves, ran paths: ${JSON.stringify(ranPaths)}`
  );
  for (const rawPath of searchPaths) {
    const decoded = decodeURIComponent(rawPath);
    const memeMatches = decoded.match(/-meme(?=\s|\+|&|$)/gi) || [];
    assert.ok(
      memeMatches.length <= 1,
      `Search path "${decoded}" has duplicate -meme exclusion suffixes!`
    );
  }
  assert.ok(scoutResult.apiCallsMade >= 2);
});
