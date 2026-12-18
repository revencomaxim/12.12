import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearReelsServiceCachesForTests,
  fetchFreshFirstVideoRadarFeed,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type NicheSyncLogRow,
  type UserRadarProfileRow,
} from '../../src/services/reelsDatabaseService.ts';
import {
  normalizeExcludeVideoIds,
  pruneAndMergeSeenEntries,
  toCanonicalVideoIdKey,
  VIDEO_RADAR_SEEN_MAX_IDS,
  VIDEO_RADAR_SEEN_TTL_MS,
} from '../../src/utils/videoRadarSeenHistory.ts';
import { getVideoRadarGridClass } from '../../src/utils/videoRadarStateUtils.ts';
import {
  extractFullCreatorDnaSignals,
  isReelInCreatorPrimaryDna,
} from './videoRadarQueryPlanner.ts';

function createFreshFirstMockSupabase(initial?: {
  reels?: GlobalReelRow[];
  nicheLogs?: NicheSyncLogRow[];
  radarProfiles?: UserRadarProfileRow[];
  missingSeenTable?: boolean;
}) {
  const creators = new Map<string, GlobalCreatorRow>();
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const nicheLogs = new Map<string, NicheSyncLogRow>(
    (initial?.nicheLogs || []).map((l) => [l.niche_key, { ...l }])
  );
  const radarProfiles = new Map<string, UserRadarProfileRow>(
    (initial?.radarProfiles || []).map((p) => [p.user_id, { ...p }])
  );
  const seenVideos = new Map<string, { user_id: string; video_id: string; seen_at: string }>();

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;

      const getRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_creators') {
          return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'global_reels') {
          return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'niche_sync_log') {
          return Array.from(nicheLogs.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'user_radar_profiles') {
          return Array.from(radarProfiles.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'user_seen_videos') {
          return Array.from(seenVideos.values()) as unknown as Array<Record<string, unknown>>;
        }
        return [];
      };

      const executeSelect = () => {
        if (table === 'user_seen_videos' && initial?.missingSeenTable) {
          return {
            data: null,
            error: { code: '42P01', message: 'relation "public.user_seen_videos" does not exist' },
          };
        }
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows = [...rows].sort((a, b) => {
            const av = a[col];
            const bv = b[col];
            if (typeof av === 'string' && typeof bv === 'string') {
              return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
            }
            return ascending ? Number(av ?? -1) - Number(bv ?? -1) : Number(bv ?? -1) - Number(av ?? -1);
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
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        gt(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? -Infinity) > Number(val));
          return builder;
        },
        gte(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? -Infinity) >= Number(val));
          return builder;
        },
        lte(col: string, val: unknown) {
          filters.push((r) => Number(r[col] ?? Infinity) <= Number(val));
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          } else if (op === 'eq') {
            filters.push((r) => r[col] !== val);
          }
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
          return {
            data: Array.isArray(res.data) ? (res.data[0] ?? null) : null,
            error: res.error,
          };
        },
        then(resolve: (value: { data: unknown; error: unknown }) => void) {
          resolve(executeSelect());
        },
        async upsert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          if (table === 'user_seen_videos' && initial?.missingSeenTable) {
            return {
              data: null,
              error: { code: '42P01', message: 'relation "public.user_seen_videos" does not exist' },
            };
          }
          const list = Array.isArray(payload) ? payload : [payload];
          for (const item of list) {
            if (table === 'global_creators') {
              const row = item as unknown as GlobalCreatorRow;
              creators.set(row.handle, { ...row });
            } else if (table === 'global_reels') {
              const row = item as unknown as GlobalReelRow;
              reels.set(row.shortcode, { ...row });
            } else if (table === 'niche_sync_log') {
              const row = item as unknown as NicheSyncLogRow;
              nicheLogs.set(row.niche_key, { ...row });
            } else if (table === 'user_seen_videos') {
              const row = item as { user_id: string; video_id: string; seen_at: string };
              seenVideos.set(`${row.user_id}:${row.video_id}`, { ...row });
            }
          }
          return { data: list, error: null };
        },
      };
      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    reels,
    seenVideos,
  };
}

function makeCachedDbReel(
  shortcode: string,
  idx: number,
  overrides: Partial<GlobalReelRow> = {}
): GlobalReelRow {
  return {
    shortcode,
    permalink: `https://www.instagram.com/reel/${shortcode}/`,
    creator_handle: `db_creator_${idx}`,
    title: `3 studio lighting secrets for crisp creator videos #${idx}`,
    caption: `Here are 3 studio lighting secrets for crisp creator videos #${idx} using one softbox.`,
    thumb_r2_url: `https://pub-test.r2.dev/thumbs/${shortcode}.jpg`,
    video_r2_url: null,
    video_cached: false,
    views: 195_000 + idx * 5_000,
    likes: 9_400 + idx * 120,
    comments: 290 + idx * 5,
    outlier_score: 4.1,
    engagement_rate: 5.1,
    posted_at: new Date(Date.now() - (45 + idx) * 86_400_000).toISOString(),
    last_stats_refresh_at: new Date().toISOString(),
    niche_tags: ['cinematic_filmmaking', 'filmmaking'],
    trend_keywords: ['lighting tips'],
    transcript: null,
    ai_breakdown: null,
    ...overrides,
  };
}

function makeLivePayload(prefix: string, count: number, topic: string, startIdx = 1) {
  return {
    reels: Array.from({ length: count }, (_, i) => {
      const idx = startIdx + i;
      const code = `${prefix}${String(idx).padStart(4, '0')}`;
      return {
        code,
        media_type: 2,
        product_type: 'clips',
        video_play_count: 260_000 + idx * 18_000,
        like_count: 14_000 + idx * 350,
        comment_count: 420 + idx * 12,
        taken_at: Math.floor(Date.now() / 1000) - (i + 1) * 3_600,
        caption: {
          text: `Fresh breakdown on ${topic} step by step #${idx} with clear visual proof.`,
        },
        display_url: `https://scontent.cdninstagram.com/v/${code}.jpg`,
        image_versions2: {
          candidates: [{ url: `https://scontent.cdninstagram.com/v/${code}.jpg` }],
        },
        video_url: `https://scontent.cdninstagram.com/v/${code}.mp4`,
        user: {
          username: `${prefix.toLowerCase()}_creator_${idx}`,
          full_name: `Creator ${prefix} ${idx}`,
          pk: String(700_000 + idx),
        },
      };
    }),
  };
}

describe('VideoRadar Centered Uncropped Card Layout + Fresh-First Page 1 & Anti-Repeat', () => {
  it('1. Layout verification: height-first centered card with uncropped object-contain thumbnail & inline video + compact shrink-0 footer', () => {
    const cardPath = path.resolve(process.cwd(), 'src/components/VideoRadarCard.tsx');
    const cardSource = fs.readFileSync(cardPath, 'utf8');

    // Height-first flex column card shell bounded inside mobile viewport above bottom nav
    assert.match(cardSource, /VIDEO_RADAR_CARD_SHELL_CLASS\s*=/);
    assert.match(cardSource, /h-\[min\(calc\(100dvh-10(?:\.5)?rem\),7[46]0px\)\]/);
    assert.match(cardSource, /max-w-\[440px\]/);
    assert.match(cardSource, /mx-auto/);
    assert.match(cardSource, /flex flex-col/);
    assert.match(cardSource, /md:h-\[660px\] lg:h-\[640px\]/);

    // Media stage flexes cleanly and renders full uncropped media (object-contain) with blurred backdrop
    assert.match(cardSource, /VIDEO_RADAR_MEDIA_STAGE_CLASS\s*=\s*['"][^'"]*flex-1 min-h-0/);
    assert.match(cardSource, /VIDEO_RADAR_MEDIA_OBJECT_CLASS\s*=\s*['"][^'"]*object-contain/);
    assert.match(cardSource, /radial-gradient\(ellipse_at_center|blur-2xl scale-110 opacity-25/);
    assert.match(cardSource, /<video[\s\S]*?object-contain/);

    // Compact non-shrinking footer keeps title, stats & action buttons visible directly beneath video
    assert.match(cardSource, /VIDEO_RADAR_FOOTER_CLASS\s*=\s*['"][^'"]*shrink-0/);

    // Old cropping classes removed from media stage
    assert.equal(cardSource.includes('aspect-[4/5] max-h-[50dvh]'), false);

    // Responsive grid centers single-column mobile and keeps desktop breakpoints intact
    const closedGrid = getVideoRadarGridClass(false);
    assert.match(closedGrid, /grid-cols-1 md:grid-cols-2 lg:grid-cols-3 min-\[1360px\]:grid-cols-4/);
    assert.match(closedGrid, /justify-items-center/);
  });

  it('2. Page-1 Fresh-First with 100 cached DB reels: returns >=80% fresh live reels, dbRatioPercent <= 20, firstSlotSource="live_new" in Slots #1..#3', async () => {
    clearReelsServiceCachesForTests();
    const cached100 = Array.from({ length: 100 }, (_, i) =>
      makeCachedDbReel(`OLDDB${String(i + 1).padStart(4, '0')}`, i + 1)
    );
    const cachedCodes = new Set(cached100.map((r) => r.shortcode));
    const mock = createFreshFirstMockSupabase({ reels: cached100 });

    let callSeq = 0;
    const fakeFetch: typeof fetch = async () => {
      const n = ++callSeq;
      // Include 1 reel already in DB alongside 5 genuinely brand-new live reels to verify excludedAlreadyInDbCount
      const fresh = makeLivePayload(`LIVEA${n}`, 5, 'cinematic lighting workflow');
      const overlapDbItem = {
        ...fresh.reels[0],
        code: 'OLDDB0001',
      };
      return new Response(
        JSON.stringify({ reels: [overlapDbItem, ...fresh.reels] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const res = await fetchFreshFirstVideoRadarFeed(
      {
        userId: 'user_fresh_page1',
        perspective: 'for_you',
        nicheKey: 'cinematic_filmmaking',
        nicheLabel: 'Cinematic Filmmaking',
        creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
        minViews: 25_000,
        page: 1,
        batchSize: 12,
        excludeIds: [],
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'key_fresh_page1' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.equal(res.reels.length, 12, `Expected 12 reels on Page 1, got ${res.reels.length}`);
    assert.equal(res.has_more_local, false, 'Page 1 discovery feed must NOT trigger Stage A old-DB pagination');
    assert.ok(res.composition, 'Expected composition diagnostics on Page 1 response');
    assert.equal(res.composition.firstSlotSource, 'live_new');
    assert.ok(
      res.composition.dbRatioPercent <= 20,
      `Expected dbRatioPercent <= 20 on Page 1, got ${res.composition.dbRatioPercent}% (${res.composition.dbRecycledCount}/${res.composition.totalReturned})`
    );
    assert.ok(
      res.composition.freshLiveNewCount >= 10,
      `Expected >= 10 brand-new live reels (>=80%), got ${res.composition.freshLiveNewCount}`
    );
    assert.ok(
      res.composition.excludedAlreadyInDbCount >= 1,
      `Expected live reel overlapping DB (OLDDB0001) to be excluded and counted, got ${res.composition.excludedAlreadyInDbCount}`
    );

    // Slots #1, #2, #3 MUST be genuinely brand-new live reels (NOT from the 100 old cached DB reels)
    for (let i = 0; i < 3; i += 1) {
      assert.equal(
        cachedCodes.has(res.reels[i].shortcode),
        false,
        `Slot #${i + 1} (${res.reels[i].shortcode}) must be a brand-new live reel, not cached DB`
      );
    }
  });

  it('3. Hard anti-repeat across 3 back-to-back Page-1 refreshes: 0 duplicates (ID/URL normalized) + distinct (query, page 1..11, region) combos + missing-table graceful fallback', async () => {
    clearReelsServiceCachesForTests();
    const cached40 = Array.from({ length: 40 }, (_, i) =>
      makeCachedDbReel(`CACHED${String(i + 1).padStart(4, '0')}`, i + 1)
    );
    // Simulate missing public.user_seen_videos table -> must degrade cleanly without error
    const mock = createFreshFirstMockSupabase({ reels: cached40, missingSeenTable: true });

    const requestedUrls: string[] = [];
    const seenV2CombosPerRefresh: string[][] = [];
    let currentRefreshIdx = 0;
    let callCounter = 0;

    const fakeFetch: typeof fetch = async (input) => {
      const urlStr = String(input);
      requestedUrls.push(urlStr);
      const parsed = new URL(urlStr);

      // Verify we NEVER mix date_posted with start_date/end_date
      assert.equal(
        parsed.searchParams.has('date_posted') &&
          (parsed.searchParams.has('start_date') || parsed.searchParams.has('end_date')),
        false,
        `Must never mix date_posted with start_date/end_date: ${urlStr}`
      );

      if (parsed.pathname.includes('/v2/instagram/reels/search')) {
        const pageNum = Number(parsed.searchParams.get('page') || '0');
        assert.ok(pageNum >= 1 && pageNum <= 11, `Expected valid page 1..11, got ${pageNum}`);
        const q = parsed.searchParams.get('query') || '';
        const region = parsed.searchParams.get('region') || '';
        seenV2CombosPerRefresh[currentRefreshIdx].push(`${q.toLowerCase()}#p${pageNum}#r${region}`);
      }

      const n = ++callCounter;
      // Intentionally echo 2 already-delivered IDs on refreshes 2 & 3 to verify hard anti-repeat strips them
      const freshBatch = makeLivePayload(`R${currentRefreshIdx + 1}C${n}`, 6, 'color grading tips');
      if (currentRefreshIdx > 0 && allDeliveredShortcodes.length >= 2) {
        freshBatch.reels.unshift(
          { ...freshBatch.reels[0], code: allDeliveredShortcodes[0] },
          { ...freshBatch.reels[1], code: allDeliveredShortcodes[1] }
        );
      }
      return new Response(JSON.stringify(freshBatch), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const allDeliveredShortcodes: string[] = [];
    let clientRollingExcludeIds: string[] = [];

    for (let refresh = 0; refresh < 3; refresh += 1) {
      currentRefreshIdx = refresh;
      seenV2CombosPerRefresh.push([]);

      // Mix raw shortcodes AND full Instagram Reel URLs in excludeIds to verify canonical ID normalization
      const mixedExcludePayload = clientRollingExcludeIds.map((code, idx) =>
        idx % 3 === 0 ? `https://www.instagram.com/reel/${code}/?utm_source=ig_web` : code.toLowerCase()
      );

      const res = await fetchFreshFirstVideoRadarFeed(
        {
          userId: 'user_antirepeat_3x',
          perspective: 'for_you',
          nicheKey: 'cinematic_filmmaking',
          nicheLabel: 'Cinematic Filmmaking',
          creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
          minViews: 25_000,
          page: 1,
          batchSize: 10,
          excludeIds: mixedExcludePayload,
          sessionSeed: `refresh-seed-${refresh + 1}`,
        },
        {
          supabase: mock.supabase,
          fetchImpl: fakeFetch,
          env: { SCRAPECREATORS_API_KEY: 'key_antirepeat' },
          mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
        }
      );

      assert.ok(res.reels.length >= 8, `Refresh #${refresh + 1}: expected >= 8 fresh reels, got ${res.reels.length}`);
      assert.ok(res.composition.dbRatioPercent <= 20, `Refresh #${refresh + 1}: dbRatioPercent must be <= 20`);
      assert.equal(res.composition.firstSlotSource, 'live_new');

      for (const r of res.reels) {
        allDeliveredShortcodes.push(r.shortcode);
      }
      clientRollingExcludeIds = normalizeExcludeVideoIds(
        [...clientRollingExcludeIds, ...res.reels.map((r) => r.shortcode)],
        VIDEO_RADAR_SEEN_MAX_IDS
      );
    }

    // ZERO duplicates across all 3 back-to-back refreshes!
    const uniqueCanonical = new Set(allDeliveredShortcodes.map((c) => toCanonicalVideoIdKey(c)));
    assert.equal(
      uniqueCanonical.size,
      allDeliveredShortcodes.length,
      `Expected 0 duplicates across 3 back-to-back refreshes, got ${allDeliveredShortcodes.length - uniqueCanonical.size} duplicates`
    );

    // Verify v2 (query, page, region) combos are distinct across refreshes (never stuck repeating page=1)
    const allV2Combos = seenV2CombosPerRefresh.flat();
    assert.ok(allV2Combos.length >= 6, `Expected >= 6 v2 combos across 3 refreshes, got ${allV2Combos.length}`);
    assert.equal(
      new Set(allV2Combos).size,
      allV2Combos.length,
      `Expected distinct randomized (query, page, region) combos across 3 refreshes, got repeats: ${allV2Combos.join(', ')}`
    );

    // Also verify rolling client history utility enforces 1,000 ID cap & 14-day TTL
    const now = Date.now();
    const expiredEntry = { id: 'EXPIRED_1', ts: now - VIDEO_RADAR_SEEN_TTL_MS - 10_000 };
    const manyIds = Array.from({ length: 1_200 }, (_, i) => `ID_${i}`);
    const mergedEntries = pruneAndMergeSeenEntries([expiredEntry], manyIds, now);
    assert.equal(mergedEntries.length, VIDEO_RADAR_SEEN_MAX_IDS);
    assert.equal(mergedEntries.some((e) => e.id === 'EXPIRED_1'), false);
  });

  it('4. Discover Non-DNA enforcement on DB slice: strictly excludes old "Cinematic B-Roll" / filmmaking DB reels when Creator DNA is Cinematic Filmmaking', async () => {
    clearReelsServiceCachesForTests();
    const dna = extractFullCreatorDnaSignals({ primaryNiche: 'Cinematic Filmmaking' });

    const oldCinematicBrollDbReels: GlobalReelRow[] = Array.from({ length: 8 }, (_, i) =>
      makeCachedDbReel(`BROLLDB${i + 1}`, i + 1, {
        title: `Cinematic B-Roll shot in 60 seconds #${i + 1}`,
        caption: `Quick handheld cinematic b-roll transitions for your next edit #${i + 1}`,
        niche_tags: ['filmmaking', 'discover_cross_niche'],
        posted_at: new Date(Date.now() - 62 * 86_400_000).toISOString(),
      })
    );
    const crossNicheDbReels: GlobalReelRow[] = Array.from({ length: 4 }, (_, i) =>
      makeCachedDbReel(`CHEFDB${i + 1}`, 20 + i, {
        title: `Michelin chef 3-minute crispy sourdough trick #${i + 1}`,
        caption: `Restaurant kitchen cooking technique anyone can try at home #${i + 1}`,
        niche_tags: ['cooking', 'discover_cross_niche'],
      })
    );

    // Direct unit check on isReelInCreatorPrimaryDna
    assert.equal(isReelInCreatorPrimaryDna(oldCinematicBrollDbReels[0], dna), true);
    assert.equal(isReelInCreatorPrimaryDna(crossNicheDbReels[0], dna), false);

    const mock = createFreshFirstMockSupabase({
      reels: [...oldCinematicBrollDbReels, ...crossNicheDbReels],
    });

    let callNum = 0;
    const fakeFetch: typeof fetch = async () => {
      const n = ++callNum;
      return new Response(
        JSON.stringify(makeLivePayload(`DISC${n}`, 5, 'Japanese woodcraft architecture and sourdough cooking')),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const res = await fetchFreshFirstVideoRadarFeed(
      {
        userId: 'user_discover_nondna',
        perspective: 'discover',
        nicheLabel: 'Cross-Niche Viral Formats',
        creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
        minViews: 25_000,
        page: 1,
        batchSize: 12,
        excludeIds: [],
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'key_discover_nondna' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.ok(res.reels.length >= 10);
    assert.ok(res.composition.dbRatioPercent <= 20);
    assert.equal(res.composition.firstSlotSource, 'live_new');

    const leakedBrollDb = res.reels.filter((r) => r.shortcode.startsWith('BROLLDB'));
    assert.equal(
      leakedBrollDb.length,
      0,
      `Expected 0 old "Cinematic B-Roll" DB reels to leak into Discover, got: ${leakedBrollDb.map((r) => r.shortcode).join(', ')}`
    );
  });

  it('5. Graceful DB fallback allowed ONLY when all ScrapeCreators keys are exhausted (keysExhausted=true, firstSlotSource="db_fallback")', async () => {
    clearReelsServiceCachesForTests();
    const unseenCached = Array.from({ length: 12 }, (_, i) =>
      makeCachedDbReel(`FALLBACK${String(i + 1).padStart(3, '0')}`, i + 1)
    );
    const mock = createFreshFirstMockSupabase({ reels: unseenCached });

    const resExhausted = await fetchFreshFirstVideoRadarFeed(
      {
        userId: 'user_all_keys_exhausted',
        perspective: 'for_you',
        nicheKey: 'cinematic_filmmaking',
        nicheLabel: 'Cinematic Filmmaking',
        creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
        minViews: 25_000,
        page: 1,
        batchSize: 10,
        excludeIds: [],
      },
      {
        supabase: mock.supabase,
        env: {
          SCRAPECREATORS_API_KEY: 'exhausted_key_1',
          SCRAPECREATORS_API_KEY_2: 'exhausted_key_2',
        },
        fetchImpl: async () =>
          new Response(JSON.stringify({ message: 'Out of credits' }), {
            status: 402,
            headers: { 'content-type': 'application/json' },
          }),
      }
    );

    assert.equal(resExhausted.keysExhausted, true);
    assert.equal(resExhausted.composition.firstSlotSource, 'db_fallback');
    assert.equal(resExhausted.composition.dbRatioPercent, 100);
    assert.equal(resExhausted.reels.length, 10);
    assert.equal(resExhausted.hasMore, false);

    // When keys are ACTIVE (200 OK) yet live returns 0 matching reels, NEVER exceed 20% DB cap
    clearReelsServiceCachesForTests();
    const mockActiveEmpty = createFreshFirstMockSupabase({ reels: unseenCached });
    const resActiveEmpty = await fetchFreshFirstVideoRadarFeed(
      {
        userId: 'user_active_zero_live',
        perspective: 'for_you',
        nicheKey: 'cinematic_filmmaking',
        nicheLabel: 'Cinematic Filmmaking',
        creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
        minViews: 25_000,
        page: 1,
        batchSize: 10,
        excludeIds: [],
      },
      {
        supabase: mockActiveEmpty.supabase,
        env: { SCRAPECREATORS_API_KEY: 'active_key_empty' },
        fetchImpl: async () =>
          new Response(JSON.stringify({ reels: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      }
    );

    assert.equal(resActiveEmpty.keysExhausted, false);
    assert.ok(
      resActiveEmpty.composition.dbRatioPercent <= 20,
      `Active keys with 0 live results must never dump >20% old DB backlog, got ${resActiveEmpty.composition.dbRatioPercent}%`
    );
    assert.equal(resActiveEmpty.reels.length, 0);
  });
});
