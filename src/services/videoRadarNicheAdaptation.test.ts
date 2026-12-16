import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  bootstrapUserVideoRadar,
  buildForYouFeedCacheKey,
  clearReelsServiceCachesForTests,
  computeRadarNicheSignature,
  getForYouFeedCacheStatsForTests,
  getUserRadarStatus,
  invalidateForYouFeedCache,
  queryReelsFeed,
  upsertUserRadarProfile,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type NicheSyncLogRow,
  type UserRadarProfileRow,
} from './reelsDatabaseService.ts';

function makeReel(overrides: Partial<GlobalReelRow> & { shortcode: string }): GlobalReelRow {
  const { shortcode, ...rest } = overrides;
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: 'creator',
    title: 'Sample Reel',
    caption: 'Sample caption',
    views: 120_000,
    likes: 5_000,
    comments: 200,
    outlier_score: 3.5,
    engagement_rate: 4.3,
    thumb_r2_url: `https://r2.example.com/${shortcode}.jpg`,
    video_r2_url: `https://r2.example.com/${shortcode}.mp4`,
    video_cached: true,
    niche_tags: [],
    search_tags: [],
    trend_keywords: [],
    transcript: 'High value tactical breakdown',
    posted_at: '2026-12-01T12:00:00.000Z',
    last_stats_refresh_at: '2026-12-10T12:00:00.000Z',
    ...rest,
  };
}

function createAdaptationMockSupabase(initial?: {
  reels?: GlobalReelRow[];
  creators?: GlobalCreatorRow[];
  nicheLogs?: NicheSyncLogRow[];
  radarProfiles?: UserRadarProfileRow[];
}) {
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const creators = new Map<string, GlobalCreatorRow>(
    (initial?.creators || []).map((c) => [c.handle, { ...c }])
  );
  const nicheLogs = new Map<string, NicheSyncLogRow>(
    (initial?.nicheLogs || []).map((l) => [l.niche_key, { ...l }])
  );
  // Intentionally key user_radar_profiles ONLY by user_id to simulate legacy single-row-per-user DB tables
  const radarProfiles = new Map<string, UserRadarProfileRow>(
    (initial?.radarProfiles || []).map((p) => [p.user_id, { ...p }])
  );

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;

      const getRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_reels')
          return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'global_creators')
          return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'niche_sync_log')
          return Array.from(nicheLogs.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'user_radar_profiles')
          return Array.from(radarProfiles.values()) as unknown as Array<Record<string, unknown>>;
        return [];
      };

      const executeSelect = () => {
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows = [...rows].sort((a, b) => {
            const av = a[col];
            const bv = b[col];
            if (av === bv) return 0;
            if (av === null || av === undefined) return 1;
            if (bv === null || bv === undefined) return -1;
            if (typeof av === 'number' && typeof bv === 'number') {
              return ascending ? av - bv : bv - av;
            }
            return ascending
              ? String(av).localeCompare(String(bv))
              : String(bv).localeCompare(String(av));
          });
        }
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return { data: rows, error: null };
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return builder;
        },
        gt(col: string, val: number) {
          filters.push((r) => typeof r[col] === 'number' && (r[col] as number) > val);
          return builder;
        },
        gte(col: string, val: number | string) {
          filters.push((r) => (r[col] as number | string) >= val);
          return builder;
        },
        lte(col: string, val: number | string) {
          filters.push((r) => (r[col] as number | string) <= val);
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          }
          return builder;
        },
        overlaps(col: string, vals: string[]) {
          const target = new Set(vals.map((v) => v.toLowerCase()));
          filters.push((r) => {
            const arr = Array.isArray(r[col]) ? (r[col] as string[]) : [];
            return arr.some((item) => target.has(String(item).toLowerCase()));
          });
          return builder;
        },
        or() {
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderBy = { col, ascending: opts?.ascending !== false };
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        async maybeSingle() {
          const res = executeSelect();
          return { data: res.data[0] || null, error: null };
        },
        async upsert(rowsInput: Record<string, unknown> | Record<string, unknown>[]) {
          const arr = Array.isArray(rowsInput) ? rowsInput : [rowsInput];
          for (const row of arr) {
            if (table === 'user_radar_profiles') {
              const typed = row as unknown as UserRadarProfileRow;
              radarProfiles.set(typed.user_id, { ...typed });
            } else if (table === 'niche_sync_log') {
              const typed = row as unknown as NicheSyncLogRow;
              nicheLogs.set(typed.niche_key, { ...typed });
            }
          }
          return { data: arr, error: null };
        },
        then(resolve: (val: { data: Record<string, unknown>[]; error: null }) => void) {
          resolve(executeSelect());
        },
      };

      return builder;
    },
  };

  return client as unknown as SupabaseClient;
}

describe('VideoRadar nicheSignature & real-time profile/niche adaptation', () => {
  beforeEach(() => {
    clearReelsServiceCachesForTests();
  });

  it('computes deterministic nicheSignature & distinct cache keys across niche, pillars, audience, language, and profileId', () => {
    const sigBase = computeRadarNicheSignature({
      primaryNiche: 'Fitness Coaching',
      secondaryNiches: ['Nutrition', 'Strength'],
      targetAudience: 'Busy Founders',
      language: 'English',
    });
    const sigReordered = computeRadarNicheSignature({
      primaryNiche: '  fitness   coaching ',
      secondaryNiches: ['strength', 'nutrition'],
      targetAudience: 'Busy Founders',
      language: 'English',
    });
    assert.equal(sigBase, sigReordered);

    const sigDiffNiche = computeRadarNicheSignature({
      primaryNiche: 'SaaS Marketing',
      secondaryNiches: ['Nutrition', 'Strength'],
      targetAudience: 'Busy Founders',
      language: 'English',
    });
    const sigDiffPillar = computeRadarNicheSignature({
      primaryNiche: 'Fitness Coaching',
      secondaryNiches: ['Mobility'],
      targetAudience: 'Busy Founders',
      language: 'English',
    });
    const sigDiffAudience = computeRadarNicheSignature({
      primaryNiche: 'Fitness Coaching',
      secondaryNiches: ['Nutrition', 'Strength'],
      targetAudience: 'Postpartum Moms',
      language: 'English',
    });
    const sigDiffLang = computeRadarNicheSignature({
      primaryNiche: 'Fitness Coaching',
      secondaryNiches: ['Nutrition', 'Strength'],
      targetAudience: 'Busy Founders',
      language: 'Spanish',
    });

    assert.notEqual(sigBase, sigDiffNiche);
    assert.notEqual(sigBase, sigDiffPillar);
    assert.notEqual(sigBase, sigDiffAudience);
    assert.notEqual(sigBase, sigDiffLang);

    const keyProfileA = buildForYouFeedCacheKey({
      userId: 'user-1',
      profileId: 'profile-a',
      nicheSignature: sigBase,
      tab: 'all',
      perspective: 'for_you',
      limit: 16,
      offset: 0,
    });
    const keyProfileB = buildForYouFeedCacheKey({
      userId: 'user-1',
      profileId: 'profile-b',
      nicheSignature: sigBase,
      tab: 'all',
      perspective: 'for_you',
      limit: 16,
      offset: 0,
    });
    const keyProfileANewNiche = buildForYouFeedCacheKey({
      userId: 'user-1',
      profileId: 'profile-a',
      nicheSignature: sigDiffNiche,
      tab: 'all',
      perspective: 'for_you',
      limit: 16,
      offset: 0,
    });

    assert.notEqual(keyProfileA, keyProfileB);
    assert.notEqual(keyProfileA, keyProfileANewNiche);
  });

  it('invalidates stale For You cache on niche change for the same profile and NEVER leaks old-niche reels even when < 6 matching reels exist', async () => {
    const fitnessReels: GlobalReelRow[] = Array.from({ length: 8 }, (_, idx) =>
      makeReel({
        shortcode: `FIT_${idx + 1}`,
        title: `Fat Loss Workout Mistake #${idx + 1}`,
        caption: `Workout routine and gym nutrition tip #${idx + 1}`,
        niche_tags: ['fitness_coaching', 'fitness coaching'],
        outlier_score: 5 - idx * 0.2,
      })
    );
    const saasReels: GlobalReelRow[] = [
      makeReel({
        shortcode: 'SAAS_1',
        title: 'B2B SaaS Onboarding Tear-Down',
        caption: 'How to double trial-to-paid SaaS retention',
        niche_tags: ['saas_growth', 'saas growth'],
        outlier_score: 7.2,
      }),
      makeReel({
        shortcode: 'SAAS_2',
        title: 'SaaS Pricing Page Fix',
        caption: 'B2B SaaS ARR growth hook structure',
        niche_tags: ['saas_growth', 'saas growth'],
        outlier_score: 6.4,
      }),
    ];

    const supabase = createAdaptationMockSupabase({
      reels: [...fitnessReels, ...saasReels],
    });
    const deps = {
      supabase,
      env: {},
      skipBackgroundWorkers: true,
    };

    const sigFitness = computeRadarNicheSignature({
      primaryNiche: 'Fitness Coaching',
      secondaryNiches: [],
      targetAudience: 'Busy professionals',
      language: 'English',
    });

    // Populate Fitness cache for profile-1
    const firstFitness = await queryReelsFeed(
      {
        userId: 'user-1',
        profileId: 'profile-1',
        perspective: 'for_you',
        primaryNiche: 'Fitness Coaching',
        nicheKey: 'fitness_coaching',
        nicheSignature: sigFitness,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );
    assert.equal(firstFitness.reels.length, 8);
    assert.equal(firstFitness.cacheHit, false);
    assert.ok(firstFitness.reels.every((r) => r.shortcode.startsWith('FIT_')));

    const secondFitness = await queryReelsFeed(
      {
        userId: 'user-1',
        profileId: 'profile-1',
        perspective: 'for_you',
        primaryNiche: 'Fitness Coaching',
        nicheKey: 'fitness_coaching',
        nicheSignature: sigFitness,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );
    assert.equal(secondFitness.cacheHit, true);

    // Same user & profile changes Creator DNA niche to SaaS Growth (only 2 matching reels in DB)
    const sigSaas = computeRadarNicheSignature({
      primaryNiche: 'SaaS Growth',
      secondaryNiches: [],
      targetAudience: 'B2B founders',
      language: 'English',
    });

    const afterEdit = await queryReelsFeed(
      {
        userId: 'user-1',
        profileId: 'profile-1',
        perspective: 'for_you',
        primaryNiche: 'SaaS Growth',
        nicheKey: 'saas_growth',
        nicheSignature: sigSaas,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );

    assert.equal(afterEdit.cacheHit, false);
    assert.equal(afterEdit.nicheSignature, sigSaas);
    // Strict isolation: NEVER pads the 2 SaaS reels back up to 6 with FIT_* reels
    assert.deepEqual(
      afterEdit.reels.map((r) => r.shortcode),
      ['SAAS_1', 'SAAS_2']
    );
    assert.equal(getForYouFeedCacheStatsForTests().size, 1);

    // Ensure mismatched old Fitness radar_profile row does not bleed into SaaS status check
    await upsertUserRadarProfile(
      {
        user_id: 'user-1',
        profile_id: 'profile-1',
        niche_key: 'fitness_coaching',
        niche_label: 'Fitness Coaching',
        niche_signature: sigFitness,
        radar_status: 'ready',
      },
      deps
    );
    const saasStatus = await getUserRadarStatus('user-1', deps, {
      profileId: 'profile-1',
      nicheKey: 'saas_growth',
      nicheSignature: sigSaas,
    });
    assert.equal(saasStatus.nicheKey, null);
    assert.equal(saasStatus.nicheLabel, null);
  });

  it('strictly isolates Profile A and Profile B on the same userId with zero cross-profile feed or status leakage', async () => {
    const supabase = createAdaptationMockSupabase({
      reels: [
        makeReel({
          shortcode: 'REAL_ESTATE_1',
          title: 'Real Estate Cashflow Breakdown',
          caption: 'Duplex investing in 2026',
          niche_tags: ['real_estate_investing'],
          outlier_score: 5.5,
        }),
        makeReel({
          shortcode: 'COFFEE_1',
          title: 'Espresso Dial-In Guide',
          caption: 'Specialty coffee extraction ratios',
          niche_tags: ['specialty_coffee'],
          outlier_score: 6.1,
        }),
      ],
    });
    const deps = {
      supabase,
      env: {},
      skipBackgroundWorkers: true,
    };

    const sigA = computeRadarNicheSignature({
      primaryNiche: 'Real Estate Investing',
      language: 'English',
    });
    const sigB = computeRadarNicheSignature({
      primaryNiche: 'Specialty Coffee',
      language: 'English',
    });

    await upsertUserRadarProfile(
      {
        user_id: 'shared-user',
        profile_id: 'profile-real-estate',
        niche_key: 'real_estate_investing',
        niche_label: 'Real Estate Investing',
        niche_signature: sigA,
        radar_status: 'ready',
        radar_seeded_count: 1,
      },
      deps
    );
    await upsertUserRadarProfile(
      {
        user_id: 'shared-user',
        profile_id: 'profile-coffee',
        niche_key: 'specialty_coffee',
        niche_label: 'Specialty Coffee',
        niche_signature: sigB,
        radar_status: 'ready',
        radar_seeded_count: 1,
      },
      deps
    );

    const feedA = await queryReelsFeed(
      {
        userId: 'shared-user',
        profileId: 'profile-real-estate',
        perspective: 'for_you',
        primaryNiche: 'Real Estate Investing',
        nicheKey: 'real_estate_investing',
        nicheSignature: sigA,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );
    const feedB = await queryReelsFeed(
      {
        userId: 'shared-user',
        profileId: 'profile-coffee',
        perspective: 'for_you',
        primaryNiche: 'Specialty Coffee',
        nicheKey: 'specialty_coffee',
        nicheSignature: sigB,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );

    assert.deepEqual(
      feedA.reels.map((r) => r.shortcode),
      ['REAL_ESTATE_1']
    );
    assert.deepEqual(
      feedB.reels.map((r) => r.shortcode),
      ['COFFEE_1']
    );

    // Status for Profile A must NOT return Profile B even though mock DB shares one user_id row
    const statusA = await getUserRadarStatus('shared-user', deps, {
      profileId: 'profile-real-estate',
      nicheKey: 'real_estate_investing',
      nicheSignature: sigA,
    });
    const statusB = await getUserRadarStatus('shared-user', deps, {
      profileId: 'profile-coffee',
      nicheKey: 'specialty_coffee',
      nicheSignature: sigB,
    });
    assert.equal(statusA.nicheLabel, 'Real Estate Investing');
    assert.equal(statusB.nicheLabel, 'Specialty Coffee');

    // Invalidating Profile A leaves Profile B's cached entry intact
    const removed = invalidateForYouFeedCache({
      userId: 'shared-user',
      profileId: 'profile-real-estate',
    });
    assert.equal(removed, 1);
    const feedBAgain = await queryReelsFeed(
      {
        userId: 'shared-user',
        profileId: 'profile-coffee',
        perspective: 'for_you',
        primaryNiche: 'Specialty Coffee',
        nicheKey: 'specialty_coffee',
        nicheSignature: sigB,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );
    assert.equal(feedBAgain.cacheHit, true);
  });

  it('surfaces secondary niche pillar matches and respects targetLanguage filtering after bootstrap', async () => {
    const supabase = createAdaptationMockSupabase({
      reels: [
        makeReel({
          shortcode: 'PILLAR_EDIT_EN',
          title: 'Retention Editing Pacing Trick',
          caption: 'Clean J-cut and sound design workflow in Premiere',
          niche_tags: ['video_editing'],
          outlier_score: 5.2,
        }),
        makeReel({
          shortcode: 'PILLAR_EDIT_ES',
          title: 'Cómo editar Reels virales hoy',
          caption: 'Guía para que todos puedan hacer mejor edición cuando tienes esta cámara porque siempre funciona',
          transcript: 'Hola amigos hoy vamos a ver cómo editar para que todos puedan hacer mejor contenido cuando tienes que grabar',
          niche_tags: ['video_editing'],
          outlier_score: 9.8,
        }),
      ],
      nicheLogs: [
        {
          niche_key: 'filmmaking',
          niche_label: 'Filmmaking',
          last_synced_at: '2026-12-15T10:00:00.000Z',
          last_scouted_at: '2026-12-15T10:00:00.000Z',
        },
      ],
    });
    const deps = {
      supabase,
      env: {},
      nowMs: () => Date.parse('2026-12-15T12:00:00.000Z'),
      skipBackgroundWorkers: true,
    };

    const sig = computeRadarNicheSignature({
      primaryNiche: 'Filmmaking',
      secondaryNiches: ['Video Editing'],
      language: 'English',
    });

    await bootstrapUserVideoRadar(
      {
        userId: 'user-2',
        profileId: 'profile-film',
        nicheKey: 'filmmaking',
        nicheLabel: 'Filmmaking',
        nicheSignature: sig,
        secondaryNiches: ['Video Editing'],
        targetLanguage: 'English',
      },
      deps
    );

    const res = await queryReelsFeed(
      {
        userId: 'user-2',
        profileId: 'profile-film',
        perspective: 'for_you',
        primaryNiche: 'Filmmaking',
        secondaryNiches: ['Video Editing'],
        nicheKey: 'filmmaking',
        nicheSignature: sig,
        targetLanguage: 'English',
        limit: 16,
        offset: 0,
      },
      deps
    );

    assert.deepEqual(
      res.reels.map((r) => r.shortcode),
      ['PILLAR_EDIT_EN']
    );
  });
});
