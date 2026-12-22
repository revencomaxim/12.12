import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateReelLanguageAndQuality,
  isGermanTargetLanguage,
} from '../reelLanguageQualityFilter.ts';
import {
  appendUpstreamNegativeExclusions,
  CORE_ENGLISH_CREATOR_REGIONS,
  CORE_GERMAN_CREATOR_REGIONS,
  CROSS_NICHE_DISCOVER_BANK,
  getTargetMarketRegionsForLanguage,
} from './videoRadarQueryPlanner.ts';
import {
  clearReelsServiceCachesForTests,
  fetchFreshFirstVideoRadarFeed,
  runHighViewNicheDiscoveryBatch,
  type GlobalReelRow,
} from '../../src/services/reelsDatabaseService.ts';
import { VideoRadarPrefetchController } from '../../src/utils/videoRadarPrefetchController.ts';

function createRelevanceMockSupabase(seedReels: GlobalReelRow[] = []) {
  const reelsMap = new Map<string, Record<string, unknown>>();
  for (const r of seedReels) {
    reelsMap.set(r.shortcode, { ...r });
  }
  const nicheLogs = new Map<string, Record<string, unknown>>();
  let maxFullRowLimitRequestedOnGlobalReels = 0;

  const supabase = {
    from(table: string) {
      const state = {
        eq: [] as Array<[string, unknown]>,
        limitVal: null as number | null,
        selectedCols: '*',
      };
      const execute = () => {
        if (table === 'global_reels') {
          if (state.selectedCols.includes('*') && state.limitVal !== null) {
            maxFullRowLimitRequestedOnGlobalReels = Math.max(
              maxFullRowLimitRequestedOnGlobalReels,
              state.limitVal
            );
          }
          const rows = Array.from(reelsMap.values());
          return Promise.resolve({
            data: state.limitVal !== null ? rows.slice(0, state.limitVal) : rows,
            error: null,
          });
        }
        if (table === 'niche_sync_log') {
          const nk = state.eq.find(([c]) => c === 'niche_key')?.[1];
          const row = typeof nk === 'string' ? nicheLogs.get(nk) || null : null;
          return Promise.resolve({ data: row ? [row] : [], error: null });
        }
        return Promise.resolve({ data: [], error: null });
      };
      const builder: Record<string, unknown> = {
        select(cols?: string) {
          state.selectedCols = typeof cols === 'string' ? cols : '*';
          return builder;
        },
        eq(col: string, val: unknown) {
          state.eq.push([col, val]);
          return builder;
        },
        in() {
          return builder;
        },
        not() {
          return builder;
        },
        gt() {
          return builder;
        },
        gte() {
          return builder;
        },
        lte() {
          return builder;
        },
        or() {
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          state.limitVal = n;
          return builder;
        },
        maybeSingle() {
          return execute().then((res) => ({
            data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
            error: res.error,
          }));
        },
        upsert(rows: Record<string, unknown> | Record<string, unknown>[]) {
          const list = Array.isArray(rows) ? rows : [rows];
          if (table === 'global_reels') {
            for (const row of list) {
              if (typeof row.shortcode === 'string') {
                reelsMap.set(row.shortcode, { ...reelsMap.get(row.shortcode), ...row });
              }
            }
          } else if (table === 'niche_sync_log') {
            for (const row of list) {
              if (typeof row.niche_key === 'string') {
                nicheLogs.set(row.niche_key, { ...nicheLogs.get(row.niche_key), ...row });
              }
            }
          }
          return Promise.resolve({ data: list, error: null });
        },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  return {
    supabase,
    nicheLogs,
    getMaxGlobalReelsLimit: () => maxFullRowLimitRequestedOnGlobalReels,
  };
}

function makeRawSearchReel(overrides: {
  code: string;
  caption: string;
  username?: string;
  fullName?: string;
  views?: number | null;
  likes?: number;
}) {
  return {
    code: overrides.code,
    media_type: 2,
    product_type: 'clips',
    play_count: overrides.views === undefined ? 185_000 : overrides.views,
    like_count: overrides.likes ?? 9_400,
    comment_count: 240,
    taken_at: Math.floor(Date.now() / 1000) - 3600,
    video_url: `https://cdn.example.com/${overrides.code}.mp4`,
    display_url: `https://cdn.example.com/${overrides.code}.jpg`,
    caption: { text: overrides.caption },
    user: {
      username: overrides.username || 'studio_craft_creator',
      full_name: overrides.fullName || 'Alex Mercer',
    },
  };
}

describe('VideoRadar Language, Anti-Meme, Query Hygiene, Latency & Prefetching', () => {
  it('1. Language, Market & Anti-Meme Filter rejects off-language, Hinglish, meme/prank/engagement-bait, and empty captions while allowing English & German creator reels', () => {
    // Non-Latin scripts rejected
    const devanagari = evaluateReelLanguageAndQuality(
      {
        caption: 'आज हम नए कैमरा लेंस का रिव्यू करेंगे दोस्तों #filmmaking',
        creatorHandle: 'desicreator',
        views: 250_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(devanagari.allowed, false);
    assert.equal(devanagari.category, 'off_language');

    const tamil = evaluateReelLanguageAndQuality(
      {
        caption: 'இன்று புதிய வீடியோ எடிட்டிங் டிப்ஸ் பார்க்கலாம்',
        creatorHandle: 'chennai_edits',
        views: 180_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(tamil.allowed, false);
    assert.equal(tamil.category, 'off_language');

    // Romanized Hinglish + regional Indian hashtags rejected
    const hinglish = evaluateReelLanguageAndQuality(
      {
        caption: 'Bhai kya scene hai ye dekho yaar aaj ka editing tutorial mast hai',
        creatorHandle: 'studio_vibes',
        views: 310_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(hinglish.allowed, false);
    assert.equal(hinglish.category, 'off_language');

    const regionalTags = evaluateReelLanguageAndQuality(
      {
        caption: 'Big match energy tonight in the stadium #cricketreels #bollywood #indianreels',
        creatorHandle: 'mumbai_daily',
        views: 500_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(regionalTags.allowed, false);
    assert.equal(regionalTags.category, 'off_language');

    // Meme, prank, repost, engagement-bait rejected
    const meme = evaluateReelLanguageAndQuality(
      {
        caption: 'POV when your boss walks in #funnymemes #relatablememes #shitpost',
        creatorHandle: 'daily_memes_repost',
        views: 920_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(meme.allowed, false);
    assert.equal(meme.category, 'meme_spam');

    const engagementBait = evaluateReelLanguageAndQuality(
      {
        caption: 'Comment "LINK" and I will DM you the secret template right now!',
        creatorHandle: 'growth_hacks',
        views: 410_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(engagementBait.allowed, false);
    assert.equal(engagementBait.category, 'meme_spam');

    // Empty & hashtag-only captions rejected when narrative substance required, allowed in visual-only cinematic_broll
    const emptyCaption = evaluateReelLanguageAndQuality(
      {
        caption: '#reels #viral #fyp #explore',
        creatorHandle: 'random_clipper',
        views: 150_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(emptyCaption.allowed, false);
    assert.equal(emptyCaption.category, 'meme_spam');

    const visualOnlyBroll = evaluateReelLanguageAndQuality(
      {
        caption: '#cinematography #broll',
        creatorHandle: 'colorist_raw',
        views: 150_000,
      },
      'English',
      { requireNarrativeSubstance: false, allowVisualOnly: true }
    );
    assert.equal(visualOnlyBroll.allowed, true);

    // Genuine English creator reel passes
    const englishCreator = evaluateReelLanguageAndQuality(
      {
        caption: 'How I lit this founder interview using a single 300W key light and negative fill in a tiny hotel room.',
        creatorHandle: 'jake_cinematography',
        views: 210_000,
      },
      'English',
      { requireNarrativeSubstance: true }
    );
    assert.equal(englishCreator.allowed, true);

    // Genuine German creator reel passes when DNA language is German, while Hinglish/memes still rejected
    assert.equal(isGermanTargetLanguage('Deutsch'), true);
    const germanCreator = evaluateReelLanguageAndQuality(
      {
        caption: 'So baust du eine starke Story-Struktur für dein nächstes Kurzvideo und verdoppelst deine Watchtime.',
        creatorHandle: 'lukas_filmmaking',
        views: 145_000,
      },
      'German',
      { requireNarrativeSubstance: true }
    );
    assert.equal(germanCreator.allowed, true);

    const germanRejectsMeme = evaluateReelLanguageAndQuality(
      {
        caption: 'Unglaublicher Streich im Büro #prankvideo #memesdaily',
        creatorHandle: 'funny_pranks_de',
        views: 400_000,
      },
      'German',
      { requireNarrativeSubstance: true }
    );
    assert.equal(germanRejectsMeme.allowed, false);
    assert.equal(germanRejectsMeme.category, 'meme_spam');
  });

  it('2. Upstream Query Hygiene: no /trending, no comedy_skits, strict target regions, negative exclusions, and opaque string cursor preservation', async () => {
    assert.equal(
      CROSS_NICHE_DISCOVER_BANK.some((c) => c.id === 'comedy_skits'),
      false,
      'Discover bank must not include comedy_skits meme/prank cluster'
    );
    assert.deepEqual([...getTargetMarketRegionsForLanguage('English')], [...CORE_ENGLISH_CREATOR_REGIONS]);
    assert.deepEqual([...getTargetMarketRegionsForLanguage('German')], [...CORE_GERMAN_CREATOR_REGIONS]);

    const excludedDefault = appendUpstreamNegativeExclusions('cinematic storytelling breakdown');
    assert.equal(excludedDefault, 'cinematic storytelling breakdown');
    assert.ok(!excludedDefault.includes('-meme'));
    assert.ok(!excludedDefault.includes('-prank'));
    assert.ok(!excludedDefault.includes('-comedy'));
    assert.ok(!excludedDefault.includes('-bollywood'));
    assert.ok(!excludedDefault.includes('-cricket'));

    const strippedOperators = appendUpstreamNegativeExclusions(
      'founder skit dialogue -meme -bollywood -whatsapp',
      { selectedFormat: 'skit_character' }
    );
    assert.equal(strippedOperators, 'founder skit dialogue');

    // Run live Discover batch with German DNA and verify URLs + opaque cursor handling
    clearReelsServiceCachesForTests();
    const mock = createRelevanceMockSupabase();
    const requestedUrls: string[] = [];

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      const parsedUrl = new URL(url);
      const q = parsedUrl.searchParams.get('query') || '';
      const region = parsedUrl.searchParams.get('region') || '';
      assert.ok(
        (CORE_GERMAN_CREATOR_REGIONS as readonly string[]).includes(region),
        `Expected German target region in DE/AT/CH, got "${region}" for ${url}`
      );
      assert.ok(
        !/(?:^|\s)-(?:meme|memes|funny|prank|comedy|bollywood|cricket|status|whatsapp)\b/i.test(q),
        `Unexpected Google negative operator in IG query: "${q}"`
      );

      return new Response(
        JSON.stringify({
          next_cursor: 'opaque_cursor_token_xyz_987',
          items: [
            makeRawSearchReel({
              code: `DE_CLEAN_${requestedUrls.length}_1`,
              caption: 'So strukturierst du deine Kurzvideos mit starkem Storytelling und klarem Schnitt.',
              username: 'studio_berlin',
            }),
            makeRawSearchReel({
              code: `DE_CLEAN_${requestedUrls.length}_2`,
              caption: 'Drei Kamera-Tricks für bessere Produktvideos im eigenen Atelier.',
              username: 'atelier_munich',
            }),
            makeRawSearchReel({
              code: `DE_CLEAN_${requestedUrls.length}_3`,
              caption: 'Warum gutes Sounddesign deine Zuschauer doppelt so lange hält.',
              username: 'audio_vienna',
            }),
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const res = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Filmmaking',
        nicheKey: 'discover_cross_niche',
        perspective: 'discover',
        minViews: 25_000,
        targetLanguage: 'German',
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'test_key_hygiene' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    assert.equal(
      requestedUrls.some((u) => u.includes('/v1/instagram/reels/trending')),
      false,
      'Discover must NEVER call global /v1/instagram/reels/trending'
    );
    assert.equal(
      requestedUrls.every((u) => u.includes('/v2/instagram/reels/search')),
      true,
      'All parallel Wave 1 calls must use region-locked /v2/instagram/reels/search'
    );
    assert.equal(res.timings?.wavesRun, 1, 'Wave 2 must be skipped once Wave 1 yields >= 7 clean reels');

    // Verify opaque cursor was stored cleanly (never parsed as integer)
    const savedLog = mock.nicheLogs.get('discover_cross_niche') as {
      query_cursors?: Record<string, string>;
    };
    const storedOpaqueCursors = Object.entries(savedLog?.query_cursors || {}).filter(([k]) =>
      k.startsWith('v2_cursor:')
    );
    assert.ok(storedOpaqueCursors.length > 0, 'Expected opaque string cursor to be preserved in query_cursors');
    assert.equal(storedOpaqueCursors[0][1], 'opaque_cursor_token_xyz_987');
  });

  it('3. Batch-Ahead Prefetch State Machine enforces Batch 0->1, Batch K->K+1, maxPrefetchAhead=1, single-flight lock, fast-scroller catch-up, AbortController cancellation, and keysExhausted stop', async () => {
    interface DeferredFetch {
      req: { viewKey: string; targetBatchIndex: number; page: number; excludeIds: string[]; signal: AbortSignal };
      resolve: (v: { reels: Array<{ shortcode: string }>; hasMore: boolean; keysExhausted?: boolean; nextPage?: number | null }) => void;
    }

    const calls: DeferredFetch[] = [];
    const appendedBatches: Array<{ batchIndex: number; shortcodes: string[] }> = [];

    const ctrl = new VideoRadarPrefetchController<{ shortcode: string }>({
      fetchNextBatch: (req) =>
        new Promise((resolve) => {
          calls.push({ req, resolve });
        }),
      onBatchReady: ({ batch, newReels }) => {
        appendedBatches.push({
          batchIndex: batch.batchIndex,
          shortcodes: newReels.map((r) => r.shortcode),
        });
      },
    });

    const batch0Reels = Array.from({ length: 12 }, (_, i) => ({ shortcode: `B0_${i + 1}` }));

    // 1. Register Batch 0 -> IMMEDIATELY starts prefetch for Batch 1 (and NOT Batch 2)
    const p1 = ctrl.registerInitialBatch('for_you|all', batch0Reels, {
      hasMore: true,
      keysExhausted: false,
      nextPage: 2,
    });
    assert.equal(calls.length, 1, 'Registering Batch 0 must immediately trigger exactly 1 prefetch for Batch 1');
    assert.equal(calls[0].req.targetBatchIndex, 1);
    assert.ok(calls[0].req.excludeIds.includes('B0_1'));
    assert.ok(calls[0].req.excludeIds.includes('B0_12'));

    // 2. Fast scroller calling attachOrLoadNext() while Batch 1 is in flight -> attaches to SAME promise, 0 extra calls!
    const attached = ctrl.attachOrLoadNext();
    assert.equal(calls.length, 1, 'attachOrLoadNext while Batch 1 is in flight must NOT fire a duplicate request');

    // Resolve Batch 1
    const batch1Reels = Array.from({ length: 12 }, (_, i) => ({ shortcode: `B1_${i + 1}` }));
    calls[0].resolve({ reels: batch1Reels, hasMore: true, nextPage: 3 });
    await Promise.all([p1, attached]);

    assert.equal(appendedBatches.length, 1);
    assert.equal(appendedBatches[0].batchIndex, 1);
    assert.equal(calls.length, 1, 'Batch 2 must NOT auto-prefetch while user is still on Batch 0 (maxPrefetchAhead=1)');

    // 3. User scrolls onto Video #1 of Batch 1 -> triggers Batch 2 with Batch 0 + Batch 1 IDs in excludeIds
    const p2a = ctrl.onBatchFirstCardVisible(1);
    assert.equal(calls.length, 2, 'Reaching Video #1 of Batch 1 must silently prefetch Batch 2');
    assert.equal(calls[1].req.targetBatchIndex, 2);
    assert.ok(calls[1].req.excludeIds.includes('B0_1'));
    assert.ok(calls[1].req.excludeIds.includes('B1_12'));

    // 4. Scrolling up/down over Video #1 of Batch 1 does NOT duplicate request
    const p2b = ctrl.onBatchFirstCardVisible(1);
    assert.equal(calls.length, 2, 'Scrolling up/down over Video #1 of Batch 1 must not trigger duplicate request');
    assert.equal(p2a, p2b);

    // 5. Tab/Format switch immediately aborts in-flight Batch 2 and discards late response
    const batch2Signal = calls[1].req.signal;
    assert.equal(batch2Signal.aborted, false);
    ctrl.abortAndReset('discover|cinematic_broll');
    assert.equal(batch2Signal.aborted, true, 'Switching view must immediately abort in-flight prefetch AbortSignal');

    // Late resolution of aborted Batch 2 must be discarded cleanly
    calls[1].resolve({
      reels: [{ shortcode: 'STALE_LATE_REEL' }],
      hasMore: true,
      nextPage: 4,
    });
    await p2a;
    assert.equal(
      appendedBatches.some((b) => b.shortcodes.includes('STALE_LATE_REEL')),
      false,
      'Late response from aborted view must be discarded cleanly'
    );

    // 6. Auto-stop when keysExhausted === true
    const pExhaust = ctrl.registerInitialBatch('discover|all', [{ shortcode: 'D0_1' }], {
      hasMore: true,
      keysExhausted: false,
      nextPage: 2,
    });
    assert.equal(calls.length, 3);
    calls[2].resolve({ reels: [], hasMore: false, keysExhausted: true, nextPage: null });
    await pExhaust;

    await ctrl.onBatchFirstCardVisible(0);
    await ctrl.attachOrLoadNext();
    assert.equal(calls.length, 3, 'Prefetch controller must stop cleanly once keysExhausted === true');
  });

  it('4. Latency Guard & Stage Timings: zero blocking /post, /profile, transcript, or Vertex AI calls; DB slice capped <= 80 rows; full timings & off-language/meme counts emitted', async () => {
    clearReelsServiceCachesForTests();
    const seedDbReels: GlobalReelRow[] = [
      {
        shortcode: 'DB_CLEAN_1',
        permalink: 'https://www.instagram.com/reel/DB_CLEAN_1/',
        creator_handle: 'studio_design_lab',
        title: 'Industrial design prototyping process from foam model to CNC aluminum',
        caption: 'How we turned a rough desk sketch into a machined aluminum camera cage in 48 hours.',
        thumb_r2_url: 'https://pub-test.r2.dev/thumbs/DB_CLEAN_1.jpg',
        video_r2_url: null,
        video_cached: false,
        views: 190_000,
        likes: 11_000,
        comments: 190,
        outlier_score: 4.1,
        engagement_rate: 5.9,
        posted_at: new Date(Date.now() - 86_400_000).toISOString(),
        last_stats_refresh_at: new Date().toISOString(),
        niche_tags: ['product_design'],
      },
      {
        shortcode: 'DB_MEME_SPAM',
        permalink: 'https://www.instagram.com/reel/DB_MEME_SPAM/',
        creator_handle: 'daily_memes_hub',
        title: 'Hilarious office prank gone wrong #funnymemes',
        caption: 'Tag a friend who does this every Monday! #funnymemes #prankvideo #repost',
        thumb_r2_url: 'https://pub-test.r2.dev/thumbs/DB_MEME_SPAM.jpg',
        video_r2_url: null,
        video_cached: false,
        views: 420_000,
        likes: 22_000,
        comments: 320,
        outlier_score: 6.0,
        engagement_rate: 5.3,
        posted_at: new Date(Date.now() - 86_400_000).toISOString(),
        last_stats_refresh_at: new Date().toISOString(),
        niche_tags: ['product_design'],
      },
      {
        shortcode: 'DB_HINDI_OFFLANG',
        permalink: 'https://www.instagram.com/reel/DB_HINDI_OFFLANG/',
        creator_handle: 'mumbai_reels_hub',
        title: 'भाई क्या गजब का वीडियो बनाया है #indianreels',
        caption: 'भाई क्या गजब का वीडियो बनाया है यार #bollywood #indianreels',
        thumb_r2_url: 'https://pub-test.r2.dev/thumbs/DB_HINDI_OFFLANG.jpg',
        video_r2_url: null,
        video_cached: false,
        views: 610_000,
        likes: 34_000,
        comments: 450,
        outlier_score: 8.2,
        engagement_rate: 5.6,
        posted_at: new Date(Date.now() - 86_400_000).toISOString(),
        last_stats_refresh_at: new Date().toISOString(),
        niche_tags: ['product_design'],
      },
    ];

    const mock = createRelevanceMockSupabase(seedDbReels);
    const urlsCalled: string[] = [];

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      urlsCalled.push(url);
      const idx = urlsCalled.length;
      return new Response(
        JSON.stringify({
          items: [
            makeRawSearchReel({
              code: `LIVE_CLEAN_${idx}_A`,
              caption: 'Breaking down the pacing and framing choices behind our three-act brand documentary.',
              username: 'arch_film_lab',
            }),
            makeRawSearchReel({
              code: `LIVE_CLEAN_${idx}_B`,
              caption: 'Why we cut the first four seconds of every client hook and doubled average view duration.',
              username: 'edit_bay_craft',
            }),
            makeRawSearchReel({
              code: `LIVE_CLEAN_${idx}_C`,
              caption: 'Inside a Tokyo woodshop building acoustic speakers without a single nail or screw.',
              username: 'craft_atelier',
              views: null, // Verify missing views from /v2 search passes cleanly without blocking /post enrichment
              likes: 12_500,
            }),
            makeRawSearchReel({
              code: `LIVE_MEME_${idx}`,
              caption: 'Wait for the end 😂 #funnymemes #prank #shitpost',
              username: 'viral_memes_page',
            }),
            makeRawSearchReel({
              code: `LIVE_HINGLISH_${idx}`,
              caption: 'Bhai kya mast video hai yaar dekho sab log #indianreels #bollywood',
              username: 'delhi_creator',
            }),
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const result = await fetchFreshFirstVideoRadarFeed(
      {
        userId: 'user_latency_guard',
        perspective: 'discover',
        nicheKey: 'filmmaking',
        nicheLabel: 'Filmmaking',
        minViews: 25_000,
        targetLanguage: 'English',
      },
      {
        supabase: mock.supabase,
        fetchImpl: fakeFetch,
        env: { SCRAPECREATORS_API_KEY: 'test_key_latency_guard' },
        mirrorImage: async (_u, key) => `https://pub-test.r2.dev/${key}`,
      }
    );

    // Zero blocking per-reel /post, /profile, /transcript, or /trending calls
    assert.equal(
      urlsCalled.some(
        (u) =>
          u.includes('/v1/instagram/post') ||
          u.includes('/v1/instagram/profile') ||
          u.includes('/media/transcript') ||
          u.includes('/reels/trending')
      ),
      false,
      `Found forbidden slow/blocking endpoint in feed hot path: ${urlsCalled.join(', ')}`
    );

    // Off-language and meme spam completely excluded from BOTH live & DB
    const returnedCodes = new Set(result.reels.map((r) => r.shortcode));
    assert.equal(returnedCodes.has('DB_MEME_SPAM'), false);
    assert.equal(returnedCodes.has('DB_HINDI_OFFLANG'), false);
    assert.equal(
      Array.from(returnedCodes).some((c) => c.startsWith('LIVE_MEME_') || c.startsWith('LIVE_HINGLISH_')),
      false
    );
    assert.ok(returnedCodes.has('LIVE_CLEAN_1_C'), 'Missing-view high-engagement v2 reel should pass without blocking /post enrichment');

    // Diagnostics & stage timings present and valid
    assert.ok((result.composition.filteredOffLanguageCount ?? 0) >= 4);
    assert.ok((result.composition.filteredMemeSpamCount ?? 0) >= 4);
    assert.equal(result.timings.wavesRun, 1);
    assert.equal(result.timings.enrichMs, 0);
    assert.ok(typeof result.timings.searchMs === 'number' && result.timings.searchMs >= 0);
    assert.ok(typeof result.timings.filterMs === 'number' && result.timings.filterMs < 50);
    assert.ok(typeof result.timings.dbMs === 'number');
    assert.ok(typeof result.timings.totalMs === 'number');
    assert.ok(
      mock.getMaxGlobalReelsLimit() <= 80,
      `Expected DB slice scan capped <= 80 rows (not 400), got ${mock.getMaxGlobalReelsLimit()}`
    );
  });
});
