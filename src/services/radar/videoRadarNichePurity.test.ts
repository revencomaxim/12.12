import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyStrictRadarFilters,
  buildDnaRadarPlan,
  classifyReelsNicheBatch,
  clearDnaRadarPlanCacheForTests,
  clearNicheClassifierStateForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  enforceUnambiguousCraftSearchQuery,
  evaluateReelNicheEligibility,
  executeHybridRadarScout,
  hasPositiveNicheEvidence,
  isShockOrGraphicReel,
  serveVideoRadarV2Feed,
  type NicheBatchModelInvokeArgs,
  type RadarScoutReelRow,
} from './index.ts';
import { TIER_2_CREATIVE_MODEL } from '../aiRouter.ts';

function makeReel(overrides: Partial<RadarScoutReelRow> & { shortcode: string }): RadarScoutReelRow {
  const { shortcode, ...rest } = overrides;
  return {
    shortcode,
    permalink: rest.permalink ?? `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: rest.creator_handle ?? 'indie_filmmaker',
    title: rest.title ?? 'How I light cinematic interviews with one key light',
    caption:
      rest.caption ??
      'How I light cinematic interviews with one key light and Sony FX3 #filmmaking #cinematography',
    views: rest.views ?? 120_000,
    likes: rest.likes ?? 6_200,
    comments: rest.comments ?? 180,
    engagement_rate: rest.engagement_rate ?? 5.3,
    outlier_score: rest.outlier_score ?? 4.2,
    duration_sec: rest.duration_sec ?? 34,
    posted_at: rest.posted_at ?? new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    last_stats_refresh_at: rest.last_stats_refresh_at ?? new Date().toISOString(),
    thumb_r2_url: rest.thumb_r2_url ?? 'https://cdn.example.com/thumb.jpg',
    video_r2_url: rest.video_r2_url ?? 'https://cdn.example.com/video.mp4',
    video_cached: rest.video_cached ?? false,
    source_type: rest.source_type ?? 'niche_trend',
    niche_tags: rest.niche_tags ?? ['cinematic-filmmaking'],
    niche_clusters: rest.niche_clusters ?? ['cinematic-filmmaking'],
    search_tags: rest.search_tags ?? ['ch:open_discovery'],
    scout_channel: rest.scout_channel ?? 'open_discovery',
    language: rest.language ?? 'en',
    is_low_craft: rest.is_low_craft ?? false,
    media_unavailable: rest.media_unavailable ?? false,
    video_format: rest.video_format ?? 'talking_head',
    format_source: rest.format_source ?? 'ai_vision',
    format_confidence: rest.format_confidence ?? 0.9,
    verified_niche: rest.verified_niche !== undefined ? rest.verified_niche : null,
    niche_confidence: rest.niche_confidence !== undefined ? rest.niche_confidence : null,
    is_shock_or_graphic:
      rest.is_shock_or_graphic !== undefined ? rest.is_shock_or_graphic : false,
    ...rest,
  };
}

interface MockCreatorRow {
  handle: string;
  niche_clusters: string[];
  niche_tags: string[];
  updated_at?: string;
}

function createNichePurityMockSupabase(
  initialReels: RadarScoutReelRow[],
  initialCreators: MockCreatorRow[] = []
) {
  const reels = initialReels.map((r) => ({ ...r }));
  const creators = initialCreators.map((c) => ({ ...c }));
  const reelUpdates: Array<{ shortcode: string; payload: Record<string, unknown> }> = [];
  const reelUpserts: Array<Record<string, unknown>> = [];
  const creatorUpserts: Array<Record<string, unknown>> = [];
  const creatorUpdates: Array<{ handle: string; payload: Record<string, unknown> }> = [];

  const mock = {
    from(table: string) {
      if (table === 'global_reels') {
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        let limitVal = 350;
        let updatePayload: Record<string, unknown> | null = null;

        const runSelect = () => {
          const matched = reels
            .filter((r) => filters.every((fn) => fn(r as unknown as Record<string, unknown>)))
            .slice(0, limitVal);
          return { data: matched, error: null };
        };

        const runUpdate = () => {
          if (updatePayload) {
            for (const r of reels) {
              if (filters.every((fn) => fn(r as unknown as Record<string, unknown>))) {
                Object.assign(r, updatePayload);
                reelUpdates.push({ shortcode: r.shortcode, payload: { ...updatePayload } });
              }
            }
          }
          return { data: [], error: null };
        };

        const builder: Record<string, unknown> = {
          select: () => builder,
          update: (payload: Record<string, unknown>) => {
            updatePayload = payload;
            return builder;
          },
          upsert: (rows: Array<Record<string, unknown>> | Record<string, unknown>) => {
            const arr = Array.isArray(rows) ? rows : [rows];
            for (const row of arr) {
              reelUpserts.push({ ...row });
              const idx = reels.findIndex((r) => r.shortcode === row.shortcode);
              if (idx >= 0) {
                Object.assign(reels[idx], row);
              } else {
                reels.push(row as unknown as RadarScoutReelRow);
              }
            }
            return Promise.resolve({ data: arr, error: null });
          },
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            if (updatePayload) return Promise.resolve(runUpdate());
            return builder;
          },
          neq: (col: string, val: unknown) => {
            filters.push((r) => r[col] !== val);
            return builder;
          },
          is: (col: string, val: unknown) => {
            filters.push((r) => (val === null ? r[col] == null : r[col] === val));
            return builder;
          },
          gte: (col: string, val: unknown) => {
            filters.push((r) => {
              const v = r[col];
              if (typeof v === 'number' && typeof val === 'number') return v >= val;
              if (typeof v === 'string' && typeof val === 'string') return v >= val;
              return false;
            });
            return builder;
          },
          overlaps: (col: string, vals: string[]) => {
            const want = new Set(vals.map((v) => v.toLowerCase()));
            filters.push((r) => {
              const arr = r[col];
              if (!Array.isArray(arr)) return false;
              return arr.some((item) => want.has(String(item).toLowerCase()));
            });
            return builder;
          },
          or: () => builder,
          order: () => builder,
          limit: (n: number) => {
            limitVal = n;
            return Promise.resolve(runSelect());
          },
          maybeSingle: () => {
            const res = runSelect();
            return Promise.resolve({ data: res.data[0] ?? null, error: null });
          },
        };
        return builder;
      }

      if (table === 'global_creators') {
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        let updatePayload: Record<string, unknown> | null = null;

        const runSelect = () => {
          const matched = creators.filter((c) =>
            filters.every((fn) => fn(c as unknown as Record<string, unknown>))
          );
          return { data: matched, error: null };
        };

        const runUpdate = () => {
          if (updatePayload) {
            for (const c of creators) {
              if (filters.every((fn) => fn(c as unknown as Record<string, unknown>))) {
                Object.assign(c, updatePayload);
                creatorUpdates.push({ handle: c.handle, payload: { ...updatePayload } });
              }
            }
          }
          return { data: [], error: null };
        };

        const builder: Record<string, unknown> = {
          select: () => builder,
          update: (payload: Record<string, unknown>) => {
            updatePayload = payload;
            return builder;
          },
          upsert: (rows: Array<Record<string, unknown>> | Record<string, unknown>) => {
            const arr = Array.isArray(rows) ? rows : [rows];
            for (const row of arr) {
              creatorUpserts.push({ ...row });
              const handle = String(row.handle || '').toLowerCase();
              const idx = creators.findIndex((c) => c.handle === handle);
              if (idx >= 0) {
                Object.assign(creators[idx], row);
              } else if (handle) {
                creators.push({
                  handle,
                  niche_clusters: Array.isArray(row.niche_clusters)
                    ? (row.niche_clusters as string[])
                    : [],
                  niche_tags: Array.isArray(row.niche_tags) ? (row.niche_tags as string[]) : [],
                });
              }
            }
            return Promise.resolve({ data: arr, error: null });
          },
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            if (updatePayload) return Promise.resolve(runUpdate());
            return builder;
          },
          overlaps: (col: string, vals: string[]) => {
            const want = new Set(vals.map((v) => v.toLowerCase()));
            filters.push((r) => {
              const arr = r[col];
              if (!Array.isArray(arr)) return false;
              return arr.some((item) => want.has(String(item).toLowerCase()));
            });
            return builder;
          },
          order: () => builder,
          limit: () => Promise.resolve(runSelect()),
          maybeSingle: () => {
            const res = runSelect();
            return Promise.resolve({ data: res.data[0] ?? null, error: null });
          },
        };
        return builder;
      }

      // Default no-op table (user_seen_videos, radar_taste_feedback, etc.)
      const noopBuilder: Record<string, unknown> = {
        select: () => noopBuilder,
        eq: () => noopBuilder,
        neq: () => noopBuilder,
        in: () => noopBuilder,
        gte: () => noopBuilder,
        overlaps: () => noopBuilder,
        or: () => noopBuilder,
        order: () => noopBuilder,
        limit: () => Promise.resolve({ data: [], error: null }),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        upsert: () => Promise.resolve({ data: [], error: null }),
        insert: () => Promise.resolve({ data: [], error: null }),
        update: () => noopBuilder,
      };
      return noopBuilder;
    },
  };

  return {
    supabase: mock as unknown as SupabaseClient,
    reels,
    creators,
    reelUpdates,
    reelUpserts,
    creatorUpserts,
    creatorUpdates,
  };
}

test('Positive gate blocks all 5 live production offenders + private jet ad on Cinematic Filmmaking -> My Niche (even with stale niche_clusters)', () => {
  const targetClusters = ['cinematic-filmmaking'];

  const offenders: Array<{ name: string; reel: RadarScoutReelRow; expectShock?: boolean }> = [
    {
      name: 'Podiatrist toenail shock-bait video',
      expectShock: true,
      reel: makeReel({
        shortcode: 'OFFEND_PODIATRY',
        creator_handle: 'foot_clinic_doc',
        title: "Patient's Hilarious Reason for a Podiatrist Visit",
        caption: "Patient's Hilarious Reason for a Podiatrist Visit #podiatrist #toenail #feet",
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
    {
      name: '@blakelyjdesigns bathroom renovation',
      reel: makeReel({
        shortcode: 'OFFEND_BATHROOM',
        creator_handle: 'blakelyjdesigns',
        title: 'You can spend $30,000 on a bathroom renovation and still miss this detail',
        caption:
          'You can spend $30,000 on a bathroom renovation and still get the tile layout wrong #interiordesign #bathroomremodel',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
    {
      name: '@georgiancollege seasonal greeting',
      reel: makeReel({
        shortcode: 'OFFEND_COLLEGE',
        creator_handle: 'georgiancollege',
        title: "Season's Greetings from Georgian College",
        caption: 'At this time of year, care, connection, and community matter most. Happy holidays!',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
    {
      name: 'Tattoo video with generic "project" caption',
      reel: makeReel({
        shortcode: 'OFFEND_TATTOO',
        creator_handle: 'ink_master_studio',
        title: 'So much fun doing this project so far!',
        caption: 'So much fun doing this project so far! Full sleeve tattoo session #tattoo',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
    {
      name: 'Canadian creator mom of 2 lifestyle reel',
      reel: makeReel({
        shortcode: 'OFFEND_MOM',
        creator_handle: 'canadian_mom_ugc',
        title: '$100k+ Canadian creator mom of 2',
        caption: '$100k+ Canadian creator mom of 2 sharing how I balance brand deals and toddlers',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
    {
      name: '@gulfstreamaero private jet promo',
      reel: makeReel({
        shortcode: 'OFFEND_JET',
        creator_handle: 'gulfstreamaero',
        title: 'Inside the Gulfstream G700 cabin',
        caption: 'Bold performance at 45,000 ft aboard our flagship private jet #aviation',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    },
  ];

  for (const { name, reel, expectShock } of offenders) {
    if (expectShock) {
      assert.equal(isShockOrGraphicReel(reel), true, `${name} must trigger hard shock filter`);
    }
    assert.equal(
      hasPositiveNicheEvidence(reel, targetClusters),
      false,
      `${name} must fail hasPositiveNicheEvidence for cinematic-filmmaking`
    );
    assert.equal(
      evaluateReelNicheEligibility(reel, targetClusters, 'my_niche').eligible,
      false,
      `${name} must be rejected on My Niche`
    );
    assert.equal(
      evaluateReelNicheEligibility(reel, targetClusters, 'adjacent_craft').eligible,
      false,
      `${name} must also be rejected on Adjacent Craft`
    );
  }

  // Passing through applyStrictRadarFilters yields 0 offenders
  const filtered = applyStrictRadarFilters(
    offenders.map((o) => o.reel),
    {
      targetClusters,
      scope: 'my_niche',
      minViews: 0,
      formatFilter: 'all',
    }
  );
  assert.equal(filtered.length, 0, 'Zero live offenders may survive applyStrictRadarFilters');
});

test('Positive gate accepts authentic filmmaking reels (cinematography, color grading, Sony ZV-E1 lighting, DaVinci Resolve, b-roll)', () => {
  const targetClusters = ['cinematic-filmmaking'];

  const legitReels: RadarScoutReelRow[] = [
    makeReel({
      shortcode: 'FILM_LIGHTING',
      creator_handle: 'gaffer_sam',
      title: 'One key light setup that transforms flat interviews',
      caption: 'Using an Aputure softbox and negative fill for dramatic cinematography #filmmaking',
    }),
    makeReel({
      shortcode: 'FILM_COLOR',
      creator_handle: 'resolve_colorist',
      title: 'DaVinci Resolve film emulation node tree',
      caption: 'How I color grade S-Log3 footage in DaVinci Resolve for a 35mm film look',
    }),
    makeReel({
      shortcode: 'FILM_CAMERA',
      creator_handle: 'solo_dp',
      title: 'Sony ZV-E1 low light handheld test',
      caption: 'Testing 24fps shutter speed and ND filters on my Sony ZV-E1 camera rig',
    }),
    makeReel({
      shortcode: 'FILM_BROLL',
      creator_handle: 'broll_craft',
      title: '3 B-roll match cuts you can shoot solo',
      caption: 'Simple camera movement and speed ramp b-roll transitions for videography',
    }),
  ];

  for (const reel of legitReels) {
    assert.equal(
      hasPositiveNicheEvidence(reel, targetClusters),
      true,
      `${reel.shortcode} should pass positive filmmaking evidence`
    );
    assert.equal(
      evaluateReelNicheEligibility(reel, targetClusters, 'my_niche').eligible,
      true,
      `${reel.shortcode} should be eligible on My Niche`
    );
  }

  const filtered = applyStrictRadarFilters(legitReels, {
    targetClusters,
    scope: 'my_niche',
    minViews: 0,
    formatFilter: 'all',
  });
  assert.equal(filtered.length, legitReels.length);

  // Also verify verified_niche overrides stale niche_clusters cleanly
  const staleVerifiedOffNiche = makeReel({
    shortcode: 'STALE_VERIFIED_OFF',
    creator_handle: 'blakelyjdesigns',
    title: 'Modern tile work',
    caption: 'Custom shower tile details',
    niche_clusters: ['cinematic-filmmaking'],
    verified_niche: 'interior_home',
    niche_confidence: 0.94,
  });
  assert.equal(
    evaluateReelNicheEligibility(staleVerifiedOffNiche, targetClusters, 'my_niche').eligible,
    false
  );

  const verifiedFilmmaking = makeReel({
    shortcode: 'VERIFIED_FILM',
    creator_handle: 'lens_craft',
    title: 'Before & after scene breakdown',
    caption: 'Watch the shadow contrast shift in this shot',
    niche_clusters: ['cinematic-filmmaking'],
    verified_niche: 'filmmaking',
    niche_confidence: 0.91,
  });
  assert.equal(
    evaluateReelNicheEligibility(verifiedFilmmaking, targetClusters, 'my_niche').eligible,
    true
  );
});

test('classifyReelsNicheBatch invokes Vertex AI gemini-3.8-flash (thinkingLevel: low) once, updates global_reels, cleans global_creators, and falls back deterministically on timeout', async () => {
  clearNicheClassifierStateForTests();

  const db = createNichePurityMockSupabase(
    [
      makeReel({
        shortcode: 'BATCH_FILM',
        creator_handle: 'cinema_alex',
        title: 'Color grading S-Log3 in DaVinci Resolve',
        caption: 'My 4-node color grading workflow #davinciresolve #filmmaking',
        niche_clusters: ['cinematic-filmmaking'],
      }),
      makeReel({
        shortcode: 'BATCH_BATH',
        creator_handle: 'blakelyjdesigns',
        title: 'You can spend $30,000 on a bathroom renovation',
        caption: 'Bathroom remodel tips for marble tile #interiordesign',
        niche_clusters: ['cinematic-filmmaking'],
      }),
      makeReel({
        shortcode: 'BATCH_POD',
        creator_handle: 'dr_foot_care',
        title: "Patient's Hilarious Reason for a Podiatrist Visit",
        caption: 'Ingrown toenail removal at the podiatrist clinic',
        niche_clusters: ['cinematic-filmmaking'],
      }),
    ],
    [
      {
        handle: 'blakelyjdesigns',
        niche_clusters: ['cinematic-filmmaking', 'solo-filmmaking'],
        niche_tags: ['cinematic-filmmaking'],
      },
      {
        handle: 'dr_foot_care',
        niche_clusters: ['cinematic-filmmaking'],
        niche_tags: ['cinematic-filmmaking'],
      },
    ]
  );

  const calls: NicheBatchModelInvokeArgs[] = [];
  const results = await classifyReelsNicheBatch(db.reels, {
    supabase: db.supabase,
    persistToDb: true,
    targetClusters: ['cinematic-filmmaking'],
    modelImpl: async (args) => {
      calls.push(args);
      return JSON.stringify({
        items: [
          {
            shortcode: 'BATCH_FILM',
            verified_niche: 'filmmaking',
            confidence: 0.95,
            is_shock_or_graphic: false,
            fits_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
          },
          {
            shortcode: 'BATCH_BATH',
            verified_niche: 'interior_home',
            confidence: 0.96,
            is_shock_or_graphic: false,
            fits_clusters: ['interior-home'],
          },
        ],
      });
    },
  });

  // Exactly ONE batch Vertex AI call using gemini-3.8-flash + thinkingLevel: 'low'
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'vertex_ai');
  assert.equal(calls[0].model, TIER_2_CREATIVE_MODEL);
  assert.equal(calls[0].thinkingLevel, 'low');

  const byCode = new Map(results.map((r) => [r.shortcode, r]));
  assert.equal(byCode.get('BATCH_FILM')?.verified_niche, 'filmmaking');
  assert.equal(byCode.get('BATCH_FILM')?.is_shock_or_graphic, false);
  assert.equal(byCode.get('BATCH_BATH')?.verified_niche, 'interior_home');
  assert.equal(byCode.get('BATCH_POD')?.verified_niche, 'medical_shock');
  assert.equal(byCode.get('BATCH_POD')?.is_shock_or_graphic, true);

  // global_reels updated & stale filmmaking clusters overwritten on off-niche/shock rows
  const updatedBath = db.reels.find((r) => r.shortcode === 'BATCH_BATH');
  assert.equal(updatedBath?.verified_niche, 'interior_home');
  assert.deepEqual(updatedBath?.niche_clusters, ['interior-home']);

  const updatedPod = db.reels.find((r) => r.shortcode === 'BATCH_POD');
  assert.equal(updatedPod?.is_shock_or_graphic, true);
  assert.deepEqual(updatedPod?.niche_clusters, ['medical-shock']);

  // global_creators cleaned: @blakelyjdesigns & @dr_foot_care stripped of filmmaking clusters
  const blakelyCreator = db.creators.find((c) => c.handle === 'blakelyjdesigns');
  assert.deepEqual(blakelyCreator?.niche_clusters, ['interior-home']);
  const podCreator = db.creators.find((c) => c.handle === 'dr_foot_care');
  assert.deepEqual(podCreator?.niche_clusters, ['medical-shock']);

  // Timeout fallback test: AbortController aborts after 500ms and deterministic fallback succeeds cleanly
  const timeoutResults = await classifyReelsNicheBatch(
    [
      makeReel({
        shortcode: 'TIMEOUT_FILM',
        creator_handle: 'dp_mike',
        title: 'Anamorphic lens cinematography test',
        caption: 'Filming 24fps camera movement with 35mm prime lens #cinematography',
      }),
      makeReel({
        shortcode: 'TIMEOUT_BATH',
        creator_handle: 'blakelyjdesigns',
        title: 'Bathroom renovation cost breakdown',
        caption: 'You can spend $30,000 on a bathroom renovation #interiordesign',
      }),
    ],
    {
      supabase: null,
      persistToDb: false,
      timeoutMs: 500,
      modelImpl: async ({ signal }) => {
        return await new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted due to timeout')), {
            once: true,
          });
        });
      },
    }
  );

  const timeoutMap = new Map(timeoutResults.map((r) => [r.shortcode, r]));
  assert.equal(timeoutMap.get('TIMEOUT_FILM')?.verified_niche, 'filmmaking');
  assert.equal(timeoutMap.get('TIMEOUT_FILM')?.source, 'deterministic_fallback');
  assert.equal(timeoutMap.get('TIMEOUT_BATH')?.verified_niche, 'interior_home');
  assert.equal(timeoutMap.get('TIMEOUT_BATH')?.source, 'deterministic_fallback');
});

test('Query hygiene rejects vague single-word queries and Track B refuses to stamp foreign handles into global_creators or targetClusters', async () => {
  clearDnaRadarPlanCacheForTests();
  clearRadarScoutStateForTests();
  clearNicheClassifierStateForTests();

  // 1. Vague single-word queries are automatically rewritten into concrete craft queries
  const vagueInputs = ['cinematic', 'project', 'story', 'viral', 'lifting'];
  for (const vague of vagueInputs) {
    const rewritten = enforceUnambiguousCraftSearchQuery(vague, ['solo-filmmaking']);
    assert.notEqual(
      rewritten.toLowerCase(),
      vague,
      `Vague query "${vague}" must be rewritten to a concrete craft query`
    );
    assert.ok(rewritten.split(/\s+/).length >= 2 || /cinematography|filmmaker|videography/.test(rewritten));
  }

  // 2. Plan generated for Cinematic Filmmaking never emits vague queries
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Cinematic Filmmaking',
    targetAudience: 'solo filmmakers',
    dnaKeywords: ['cinematic', 'project', 'story', 'color grading'],
    targetLanguage: 'English',
  });
  const allPlanQueries = [
    ...plan.openDiscoveryQueries,
    ...plan.creatorDiscoveryQueries,
    ...plan.adjacentCraftQueries,
  ];
  assert.ok(allPlanQueries.length > 0, 'Plan must generate concrete craft queries');
  for (const q of allPlanQueries) {
    const lower = q.trim().toLowerCase();
    assert.ok(
      !['cinematic', 'project', 'story', 'viral', 'lifting'].includes(lower),
      `Discovery query "${q}" must not be vague`
    );
  }

  // 3. Track B runs classifyReelsNicheBatch BEFORE stamping niche_clusters or upserting global_creators
  const db = createNichePurityMockSupabase([]);
  const nowSec = Math.floor(Date.now() / 1000) - 86_400 * 2;
  const fakeSearchItems = [
    {
      code: 'SCOUT_LEGIT_FILM',
      media_type: 2,
      product_type: 'clips',
      is_video: true,
      caption: 'How I color grade S-Log3 footage in DaVinci Resolve for cinematic b-roll #filmmaking',
      play_count: 140_000,
      like_count: 8_200,
      comment_count: 210,
      taken_at: nowSec,
      video_duration: 28,
      display_url: 'https://cdn.example.com/film.jpg',
      video_url: 'https://cdn.example.com/film.mp4',
      user: { username: 'colorist_dana', pk: 'u_film' },
    },
    {
      code: 'SCOUT_OFF_BATH',
      media_type: 2,
      product_type: 'clips',
      is_video: true,
      caption:
        'You can spend $30,000 on a bathroom renovation and still miss this lighting detail #cinematography',
      play_count: 250_000,
      like_count: 11_000,
      comment_count: 340,
      taken_at: nowSec,
      video_duration: 32,
      display_url: 'https://cdn.example.com/bath.jpg',
      video_url: 'https://cdn.example.com/bath.mp4',
      user: { username: 'blakelyjdesigns', pk: 'u_bath' },
    },
    {
      code: 'SCOUT_OFF_COLLEGE',
      media_type: 2,
      product_type: 'clips',
      is_video: true,
      caption:
        'At this time of year, care and connection on our campus video project #filmmaking',
      play_count: 95_000,
      like_count: 4_100,
      comment_count: 90,
      taken_at: nowSec,
      video_duration: 24,
      display_url: 'https://cdn.example.com/college.jpg',
      video_url: 'https://cdn.example.com/college.mp4',
      user: { username: 'georgiancollege', pk: 'u_college' },
    },
    {
      code: 'SCOUT_OFF_PODIATRY',
      media_type: 2,
      product_type: 'clips',
      is_video: true,
      caption: "Patient's Hilarious Reason for a Podiatrist Visit #toenail #filmmaking",
      play_count: 380_000,
      like_count: 15_000,
      comment_count: 600,
      taken_at: nowSec,
      video_duration: 22,
      display_url: 'https://cdn.example.com/pod.jpg',
      video_url: 'https://cdn.example.com/pod.mp4',
      user: { username: 'dr_toenail_doc', pk: 'u_pod' },
    },
  ];

  const scoutResult = await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    formatFilter: 'all',
    mode: 'cold_wave',
    deps: {
      supabase: db.supabase,
      skipR2Mirror: true,
      skipVisionClassification: true,
      scrapeJsonImpl: async () => ({ reels: fakeSearchItems }),
      nicheClassifierDeps: {
        modelImpl: async () =>
          JSON.stringify({
            items: [
              {
                shortcode: 'SCOUT_LEGIT_FILM',
                verified_niche: 'filmmaking',
                confidence: 0.96,
                is_shock_or_graphic: false,
                fits_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
              },
              {
                shortcode: 'SCOUT_OFF_BATH',
                verified_niche: 'interior_home',
                confidence: 0.95,
                is_shock_or_graphic: false,
                fits_clusters: ['interior-home'],
              },
              {
                shortcode: 'SCOUT_OFF_COLLEGE',
                verified_niche: 'entertainment_lifestyle',
                confidence: 0.92,
                is_shock_or_graphic: false,
                fits_clusters: ['entertainment-lifestyle'],
              },
            ],
          }),
      },
    },
  });

  // Only the authentic filmmaking reel is returned in savedReels for the user's targetClusters
  assert.deepEqual(
    scoutResult.savedReels.map((r) => r.shortcode),
    ['SCOUT_LEGIT_FILM']
  );
  assert.equal(scoutResult.savedReels[0].verified_niche, 'filmmaking');
  assert.equal(scoutResult.savedReels[0].is_shock_or_graphic, false);

  // Only @colorist_dana is upserted into global_creators under filmmaking clusters; foreign handles are NEVER stamped!
  const upsertedCreatorHandles = db.creatorUpserts.map((c) => String(c.handle));
  assert.ok(upsertedCreatorHandles.includes('colorist_dana'));
  assert.ok(!upsertedCreatorHandles.includes('blakelyjdesigns'));
  assert.ok(!upsertedCreatorHandles.includes('georgiancollege'));
  assert.ok(!upsertedCreatorHandles.includes('dr_toenail_doc'));

  // Any off-niche rows persisted to global_reels carry their REAL verified_niche, NEVER targetClusters
  for (const row of db.reels) {
    if (row.shortcode !== 'SCOUT_LEGIT_FILM') {
      assert.ok(
        !(row.niche_clusters || []).includes('solo-filmmaking'),
        `Off-niche reel ${row.shortcode} must NOT be stamped with solo-filmmaking`
      );
    }
  }
});

test('serveVideoRadarV2Feed has ZERO unfiltered global fallback leak when My Niche has 0 matching verified rows and triggers non-blocking background niche backfill', async () => {
  clearDnaRadarPlanCacheForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarFeedRankerCachesForTests();
  clearNicheClassifierStateForTests();

  // Seed DB ONLY with mis-stamped legacy unverified off-niche rows carrying `solo-filmmaking`
  const poisonedRows: RadarScoutReelRow[] = [
    makeReel({
      shortcode: 'POISON_1',
      creator_handle: 'foot_doc',
      title: "Patient's Hilarious Reason for a Podiatrist Visit",
      caption: 'Ingrown toenail removal at the podiatrist office',
      niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
      views: 900_000,
      outlier_score: 12.5,
      verified_niche: null,
    }),
    makeReel({
      shortcode: 'POISON_2',
      creator_handle: 'blakelyjdesigns',
      title: 'You can spend $30,000 on a bathroom renovation',
      caption: 'Bathroom remodel tile mistake everyone makes',
      niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
      views: 650_000,
      outlier_score: 9.1,
      verified_niche: null,
    }),
    makeReel({
      shortcode: 'POISON_3',
      creator_handle: 'georgiancollege',
      title: "Season's Greetings",
      caption: 'At this time of year, care, connection, and community matter most.',
      niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
      views: 420_000,
      outlier_score: 6.4,
      verified_niche: null,
    }),
    makeReel({
      shortcode: 'POISON_4',
      creator_handle: 'ink_artist',
      title: 'So much fun doing this project so far!',
      caption: 'So much fun doing this project so far! #tattoo',
      niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
      views: 310_000,
      outlier_score: 5.2,
      verified_niche: null,
    }),
    makeReel({
      shortcode: 'POISON_5',
      creator_handle: 'canadian_mom_creator',
      title: '$100k+ Canadian creator mom of 2',
      caption: '$100k+ Canadian creator mom of 2 sharing daily life',
      niche_clusters: ['solo-filmmaking', 'cinematic-storytelling'],
      views: 280_000,
      outlier_score: 4.8,
      verified_niche: null,
    }),
  ];

  const db = createNichePurityMockSupabase(poisonedRows);
  const backfillCalls: Array<{ count: number; shortcodes: string[] }> = [];

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'user_niche_purity_test',
      profileId: 'prof_film',
      scope: 'my_niche',
      formatFilter: 'all',
      primaryNiche: 'Cinematic Filmmaking',
      targetAudience: 'solo filmmakers',
      targetLanguage: 'English',
      batchSize: 10,
    },
    {
      supabase: db.supabase,
      skipR2Mirror: true,
      skipFormatBackfill: true,
      runColdScoutImpl: async () => ({
        savedReels: [],
        creatorMatchSavedCount: 0,
        openDiscoverySavedCount: 0,
        adjacentCraftSavedCount: 0,
        apiCallsMade: 0,
        queriesUsed: [],
        filteredOffLanguageCount: 0,
        filteredMemeSpamCount: 0,
        keysExhausted: false,
        rateLimited: false,
      }),
      triggerBackgroundScoutImpl: () => ({
        triggered: false,
        inFlight: false,
        onCooldown: false,
        promise: null,
      }),
      triggerNicheBackfillImpl: (backfillDeps) => {
        const list = backfillDeps?.priorityReels || [];
        backfillCalls.push({
          count: list.length,
          shortcodes: list.map((r) => r.shortcode),
        });
        return { triggered: true, promise: Promise.resolve([]) };
      },
    }
  );

  // Zero poisoned/off-niche rows leaked!
  assert.equal(
    result.reels.length,
    0,
    'serveVideoRadarV2Feed must return 0 reels rather than leaking mis-stamped off-niche or global outlier rows'
  );

  // Non-blocking background niche verification backfill was triggered with the legacy unverified rows
  assert.equal(backfillCalls.length, 1, 'Background niche backfill must fire once on unverified pool');
  assert.equal(backfillCalls[0].count, 5);
  assert.ok(backfillCalls[0].shortcodes.includes('POISON_2'));
});
