import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIAGE_MODEL,
  TRIAGE_MIN_RELEVANCE_SCORE,
  splitMultiPillarNiches,
  triageReelsBatch,
  verifyCandidateCreatorsBatch,
  applyTriageDecisionToReel,
  extractTriageMetadataFromTags,
  passesReadPathTriageFilter,
  type TriageReelInput,
} from './videoRadarTriageService.ts';
import {
  buildDnaRadarPlan,
} from '../src/services/radar/dnaRadarPlanner.ts';
import {
  SCOUT_PER_CALL_TIMEOUT_MS,
  SCOUT_BOUNDED_CONCURRENCY,
  enforceUnambiguousCraftSearchQuery,
  executeHybridRadarScout,
  type RadarScoutReelRow,
} from '../src/services/radar/radarScoutWorker.ts';
import {
  applyStrictRadarFilters,
  computeRadarOutlierBoost,
  interleaveCreatorsWindow,
  rankAndComposeHybridBatch,
} from '../src/services/radar/radarFeedRanker.ts';
import {
  OUTLIER_BADGE_MIN_MULTIPLIER,
  TREND_BADGE_MIN_MULTIPLIER,
  getVideoRadarOutlierBadgeState,
} from '../src/types/reelsFeed.ts';
import {
  resetScrapeCreatorsPoolForTests,
  scrapeCreatorsFetch,
  syncScrapeCreatorsKeysFromDoppler,
} from './scrapeCreatorsPool.ts';
import {
  resolveReelStreamSource,
  clearReelsServiceCachesForTests,
} from '../src/services/reelsDatabaseService.ts';

function makeScoutRow(
  overrides: Partial<RadarScoutReelRow> & { shortcode: string; creator_handle: string }
): RadarScoutReelRow {
  const nowIso = new Date().toISOString();
  return {
    permalink: `https://www.instagram.com/reel/${overrides.shortcode}/`,
    title: 'Craft breakdown',
    caption: 'Craft breakdown caption',
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: false,
    views: 50_000,
    likes: 2_500,
    comments: 100,
    outlier_score: 2.5,
    engagement_rate: 5.2,
    posted_at: nowIso,
    last_stats_refresh_at: nowIso,
    niche_clusters: ['solo-filmmaking'],
    language: 'en',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. MULTI-PILLAR NICHE SPLITTING & CRAFT QUERY GENERATION (4 NICHES)
// ---------------------------------------------------------------------------

test('splitMultiPillarNiches cleanly splits +, |, /, ,, & without truncating any pillar', () => {
  assert.deepEqual(
    splitMultiPillarNiches(['Filmmaking + Fitness', 'Cooking | Meal Prep']),
    ['Filmmaking', 'Fitness', 'Cooking', 'Meal Prep']
  );
  assert.deepEqual(
    splitMultiPillarNiches('B2B SaaS, Sales & GTM / Outbound'),
    ['B2B SaaS', 'Sales', 'GTM', 'Outbound']
  );
});

test('dnaRadarPlanner generates 2-3 word craft queries across Filmmaking, Fitness, Cooking, and B2B SaaS with ZERO bare 1-word ambiguous tags', () => {
  const BARE_FORBIDDEN = new Set([
    'blackmagic',
    'viral',
    'reels',
    'camera',
    'fitness',
    'settings',
    'seo',
    'cooking',
    'saas',
    'filmmaking',
  ]);

  const cases = [
    {
      name: 'Filmmaking + Fitness',
      primaryNiche: 'Solo Filmmaking + Hybrid Fitness',
      secondaryNiches: ['Color Grading', 'Strength Training'],
    },
    {
      name: 'Fitness',
      primaryNiche: 'Strength & Mobility Training',
      secondaryNiches: ['Hypertrophy Coaching'],
    },
    {
      name: 'Cooking',
      primaryNiche: 'High Protein Meal Prep & Cast Iron Cooking',
      secondaryNiches: ['Chef Knife Skills'],
    },
    {
      name: 'B2B SaaS',
      primaryNiche: 'B2B SaaS Founders & Outbound Sales',
      secondaryNiches: ['Product-Led Growth'],
    },
  ];

  for (const tc of cases) {
    const plan = buildDnaRadarPlan({
      primaryNiche: tc.primaryNiche,
      secondaryNiches: tc.secondaryNiches,
      targetLanguage: 'English',
    });

    assert.ok(plan.nichePillars.length >= 2, `${tc.name}: expected multiple split pillars`);
    assert.ok(plan.openDiscoveryQueries.length >= 4, `${tc.name}: expected discovery queries`);

    for (const q of plan.openDiscoveryQueries) {
      const words = q.trim().split(/\s+/).filter(Boolean);
      assert.ok(
        words.length >= 2,
        `${tc.name}: bare 1-word query forbidden, got "${q}"`
      );
      assert.equal(
        BARE_FORBIDDEN.has(q.trim().toLowerCase()),
        false,
        `${tc.name}: forbidden bare tag "${q}"`
      );
    }
  }

  for (const bare of ['blackmagic', 'viral', 'reels', 'camera', 'fitness', 'settings', 'seo']) {
    const sanitized = enforceUnambiguousCraftSearchQuery(bare, ['solo-filmmaking']);
    assert.ok(
      sanitized.split(/\s+/).filter(Boolean).length >= 2,
      `enforceUnambiguousCraftSearchQuery("${bare}") must yield >=2 words, got "${sanitized}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 2. UNIVERSAL FLASH-LITE TRIAGE GATE ACROSS ALL 4 NICHES + $0 REPEAT CACHE
// ---------------------------------------------------------------------------

test('triageReelsBatch uses gemini-3.1-flash-lite, rejects Hinglish/non-Latin/occult/IG-SEO spam, admits genuine craft reels across 4 niches, and skips repeat AI calls ($0)', async () => {
  assert.equal(TRIAGE_MODEL, 'gemini-3.1-flash-lite');
  assert.equal(TRIAGE_MIN_RELEVANCE_SCORE, 65);

  let modelCalls = 0;
  const filmmakingCandidates: TriageReelInput[] = [
    {
      shortcode: 'FILM_GOOD_1',
      username: 'cinema_dp_studio',
      creatorBio: 'Commercial DP & DaVinci Resolve colorist shooting Sony FX3 & BMPCC 6K',
      title: '3-Point Key Light Setup for Solo Filmmakers',
      caption: 'How I light a talking-head interview with one Aputure key light and negative fill on Sony FX3.',
      views: 68_000,
      likes: 4_100,
      comments: 140,
    },
    {
      shortcode: 'FILM_HINGLISH_1',
      username: 'mumbai_reels_guru_in',
      creatorBio: 'Mumbai video creator | DM for collab',
      title: 'Wait for results',
      caption: 'Wait for results 🔥 #viral #reels',
      views: 920_000,
      likes: 34_000,
      comments: 800,
    },
    {
      shortcode: 'FILM_DEVANAGARI_1',
      username: 'hindi_cinema_tips',
      caption: 'कैमरा सेटिंग्स से वीडियो वायरल करें भाई #cinematography',
      views: 410_000,
      likes: 19_000,
      comments: 420,
    },
    {
      shortcode: 'FILM_OCCULT_1',
      username: 'astrologer_pandit_sharma',
      caption: 'Black magic removal specialist and evil eye protection spell. DM for love back solution.',
      views: 2_300_000,
      likes: 90_000,
      comments: 1_200,
    },
    {
      shortcode: 'FILM_IGSEO_1',
      username: 'ig_growth_coach_99',
      caption: 'Views stuck at 200? Turn on this secret Instagram setting to beat the algorithm and 10x your reach! Comment LINK.',
      views: 1_500_000,
      likes: 61_000,
      comments: 3_400,
    },
  ];

  const filmResult = await triageReelsBatch(filmmakingCandidates, {
    targetNichePillars: ['Solo Filmmaking', 'Cinematography'],
    targetLanguage: 'English',
    modelCaller: async (payload) => {
      assert.equal(payload.model, 'gemini-3.1-flash-lite');
      modelCalls += 1;
      return [
        {
          shortcode: 'FILM_GOOD_1',
          relevanceScore: 93,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'tutorial_breakdown',
        },
        // Even if an upstream model mistakenly rated spam/Hinglish high, deterministic safety overrides must catch them!
        {
          shortcode: 'FILM_HINGLISH_1',
          relevanceScore: 80,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'cinematic_broll',
        },
        {
          shortcode: 'FILM_DEVANAGARI_1',
          relevanceScore: 85,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'tutorial_breakdown',
        },
        {
          shortcode: 'FILM_OCCULT_1',
          relevanceScore: 90,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'talking_head',
        },
        {
          shortcode: 'FILM_IGSEO_1',
          relevanceScore: 88,
          detectedLanguage: 'en',
          isSpamOrBait: false,
          canonicalFormat: 'talking_head',
        },
      ];
    },
  });

  assert.equal(modelCalls, 1, 'Expected single batched Flash-Lite call');
  assert.equal(filmResult.decisions.get('FILM_GOOD_1')?.admitted, true);
  assert.equal(filmResult.decisions.get('FILM_HINGLISH_1')?.admitted, false);
  assert.equal(filmResult.decisions.get('FILM_DEVANAGARI_1')?.admitted, false);
  assert.equal(filmResult.decisions.get('FILM_OCCULT_1')?.admitted, false);
  assert.equal(filmResult.decisions.get('FILM_IGSEO_1')?.admitted, false);

  // Stamp tags and verify repeat triage costs $0 (0 model calls)
  const stampedRow = applyTriageDecisionToReel(
    { search_tags: ['ch:open_discovery'], video_format: null as string | null },
    filmResult.decisions.get('FILM_GOOD_1')!
  );
  const parsed = extractTriageMetadataFromTags(stampedRow.search_tags);
  assert.equal(parsed.isTriaged, true);
  assert.equal(parsed.detectedLanguage, 'en');
  assert.equal(parsed.relevanceScore, 93);
  assert.notEqual(parsed.isSpamOrBait, true);

  const repeatRes = await triageReelsBatch(
    [{ ...filmmakingCandidates[0], search_tags: stampedRow.search_tags }],
    {
      targetNichePillars: ['Solo Filmmaking'],
      targetLanguage: 'English',
      modelCaller: async () => {
        modelCalls += 1;
        return [];
      },
    }
  );
  assert.equal(repeatRes.modelCallsMade, 0, 'Repeat triage on already-stamped reel must cost $0');
  assert.equal(repeatRes.cachedTagHits, 1);

  // Fitness, Cooking, and B2B SaaS multi-niche verification
  const multiNicheChecks: Array<{
    niche: string[];
    good: TriageReelInput;
    offTopic: TriageReelInput;
    igSeoSpam: TriageReelInput;
  }> = [
    {
      niche: ['Strength Training', 'Mobility'],
      good: {
        shortcode: 'FIT_GOOD',
        username: 'barbell_hypertrophy_lab',
        caption: 'Fix your squat depth and ankle mobility with 2 progressive overload cues before heavy barbell sets.',
        views: 84_000,
        likes: 5_200,
        comments: 190,
      },
      offTopic: {
        shortcode: 'FIT_OFF',
        username: 'sourdough_bakery_nyc',
        caption: 'Crispy golden croissant lamination technique with cultured French butter in our morning bakery.',
        views: 420_000,
        likes: 22_000,
        comments: 510,
      },
      igSeoSpam: {
        shortcode: 'FIT_SPAM',
        username: 'viral_reach_secrets',
        caption: 'Instagram SEO hack to explode your reach in 2026! Comment FREE and I will DM you the guide.',
        views: 900_000,
        likes: 41_000,
        comments: 2_800,
      },
    },
    {
      niche: ['High Protein Cooking', 'Chef Recipes'],
      good: {
        shortcode: 'COOK_GOOD',
        username: 'cast_iron_kitchen_lab',
        caption: 'How to sear crispy-skin garlic butter salmon in a cast iron skillet for 45g protein dinner prep.',
        views: 112_000,
        likes: 7_400,
        comments: 280,
      },
      offTopic: {
        shortcode: 'COOK_OFF',
        username: 'enterprise_gtm_playbook',
        caption: 'Cold outbound discovery call framework that took our B2B SaaS startup from $1M to $5M ARR.',
        views: 95_000,
        likes: 3_100,
        comments: 115,
      },
      igSeoSpam: {
        shortcode: 'COOK_SPAM',
        username: 'ig_algorithm_hacks',
        caption: 'Stuck at 200 views? Beat the algorithm with this secret Instagram setting for viral reels.',
        views: 640_000,
        likes: 28_000,
        comments: 1_900,
      },
    },
    {
      niche: ['B2B SaaS', 'Outbound Sales'],
      good: {
        shortcode: 'SAAS_GOOD',
        username: 'founder_gtm_notes',
        caption: 'How our bootstrapped B2B SaaS cut churn by 30% by redesigning enterprise onboarding and pricing.',
        views: 54_000,
        likes: 2_900,
        comments: 165,
      },
      offTopic: {
        shortcode: 'SAAS_OFF',
        username: 'glute_workout_daily',
        caption: 'Best Romanian deadlift and hip thrust form check for lower body hypertrophy at the gym.',
        views: 780_000,
        likes: 44_000,
        comments: 620,
      },
      igSeoSpam: {
        shortcode: 'SAAS_SPAM',
        username: 'grow_ig_fast',
        caption: 'Grow on Instagram fast! Turn on this setting for more reach and followers fast. Save now!',
        views: 1_200_000,
        likes: 51_000,
        comments: 4_100,
      },
    },
  ];

  for (const check of multiNicheChecks) {
    const res = await triageReelsBatch([check.good, check.offTopic, check.igSeoSpam], {
      targetNichePillars: check.niche,
      targetLanguage: 'English',
      deterministicOnly: true,
    });
    assert.equal(
      res.decisions.get(check.good.shortcode)?.admitted,
      true,
      `${check.niche.join('/')}: expected genuine craft reel to be admitted`
    );
    assert.equal(
      res.decisions.get(check.offTopic.shortcode)?.admitted,
      false,
      `${check.niche.join('/')}: expected off-topic reel to be rejected`
    );
    assert.equal(
      res.decisions.get(check.igSeoSpam.shortcode)?.admitted,
      false,
      `${check.niche.join('/')}: expected IG-SEO bait to be rejected for non-SMM niche`
    );
  }

  // SMM niche SHOULD still allow legitimate Instagram growth discussion
  const smmRes = await triageReelsBatch(
    [
      {
        shortcode: 'SMM_OK',
        username: 'social_media_strategist',
        caption: 'Practical Instagram SEO breakdown for content marketing agencies building client retention.',
        views: 75_000,
        likes: 3_400,
        comments: 120,
      },
    ],
    {
      targetNichePillars: ['Social Media Marketing', 'Instagram Growth'],
      targetLanguage: 'English',
      deterministicOnly: true,
    }
  );
  assert.equal(smmRes.decisions.get('SMM_OK')?.isSpamOrBait, false);
  assert.equal(smmRes.decisions.get('SMM_OK')?.admitted, true);
});

// ---------------------------------------------------------------------------
// 3. CREATOR-FIRST BIO VERIFICATION & SCOUT TIMEOUT / TRIM=TRUE INVARIANTS
// ---------------------------------------------------------------------------

test('verifyCandidateCreatorsBatch rejects Hinglish/regional-bait/off-niche profiles before pulling reels', async () => {
  const decisions = await verifyCandidateCreatorsBatch(
    [
      {
        handle: 'dp_alex_cinema',
        fullName: 'Alex Carter | Cinematographer',
        bio: 'Solo filmmaker & DP. Sony FX3 lighting breakdowns and DaVinci Resolve color grading.',
        followersCount: 85_000,
      },
      {
        handle: 'delhi_viral_reels_king',
        fullName: 'Rahul Sharma Mumbai',
        bio: 'Bhai follow karo! Wait for results. DM for paid collab & WhatsApp to order.',
        followersCount: 410_000,
      },
      {
        handle: 'astrology_blackmagic_guru',
        fullName: 'Pandit Ji Black Magic Specialist',
        bio: 'Vashikaran & black magic removal specialist. Call now +919876543210.',
        followersCount: 220_000,
      },
    ],
    {
      targetNichePillars: ['Solo Filmmaking', 'Color Grading'],
      targetLanguage: 'English',
      deterministicOnly: true,
    }
  );

  const byHandle = new Map(decisions.map((d) => [d.handle, d]));
  assert.equal(byHandle.get('dp_alex_cinema')?.admitted, true);
  assert.equal(byHandle.get('delhi_viral_reels_king')?.admitted, false);
  assert.equal(byHandle.get('astrology_blackmagic_guru')?.admitted, false);
});

test('radarScoutWorker enforces >=30s timeout, bounded concurrency <=5, and trim=true on /user/reels', async () => {
  assert.ok(SCOUT_PER_CALL_TIMEOUT_MS >= 30_000, `Expected timeout >= 30s, got ${SCOUT_PER_CALL_TIMEOUT_MS}`);
  assert.ok(SCOUT_BOUNDED_CONCURRENCY <= 5 && SCOUT_BOUNDED_CONCURRENCY >= 1);

  const seenPaths: string[] = [];
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Solo Filmmaking',
    secondaryNiches: ['Color Grading'],
    targetLanguage: 'English',
  });

  await executeHybridRadarScout({
    plan,
    scope: 'my_niche',
    formatFilter: 'all',
    mode: 'cold_wave',
    deps: {
      supabase: null,
      skipR2Mirror: true,
      skipVisionClassification: true,
      triageDeps: { deterministicOnly: true },
      scrapeJsonImpl: async (pathAndQuery) => {
        seenPaths.push(pathAndQuery);
        if (pathAndQuery.includes('/v1/instagram/search/profiles')) {
          return {
            users: [
              {
                username: 'solo_dp_craft',
                full_name: 'Sam Rivera | Cinematographer',
                biography: 'Solo filmmaker & DP shooting Sony FX3 lighting setups and DaVinci Resolve color grading.',
                follower_count: 72_000,
              },
              {
                username: 'mumbai_viral_guru_in',
                full_name: 'Rahul Viral Mumbai',
                biography: 'Bhai follow karo! Wait for results. DM for paid collab.',
                follower_count: 350_000,
              },
            ],
          };
        }
        if (pathAndQuery.includes('/v1/instagram/user/reels')) {
          return {
            items: [
              {
                code: 'SCOUT_CLEAN_1',
                user: { username: 'solo_dp_craft' },
                caption: { text: 'Sony FX3 key light setup and color grading workflow for solo filmmakers.' },
                play_count: 85_000,
                like_count: 5_400,
                comment_count: 180,
                taken_at: Math.floor(Date.now() / 1000) - 86_400,
                image_versions2: { candidates: [{ url: 'https://cdn.example.com/thumb.jpg' }] },
              },
            ],
          };
        }
        return { items: [], reels: [], users: [] };
      },
    },
  });

  const userReelsCalls = seenPaths.filter((p) => p.includes('/v1/instagram/user/reels'));
  assert.ok(userReelsCalls.length > 0, 'Expected at least one /v1/instagram/user/reels call');
  for (const callPath of userReelsCalls) {
    assert.ok(
      callPath.includes('trim=true'),
      `Every /v1/instagram/user/reels call must include trim=true, got: ${callPath}`
    );
    assert.ok(
      !callPath.includes('mumbai_viral_guru_in'),
      `Unverified Hinglish creator must be rejected before pulling reels: ${callPath}`
    );
  }
});

// ---------------------------------------------------------------------------
// 4. SCRAPECREATORS POOL RESILIENCE & R2-BACKED PLAYBACK SHORT-CIRCUIT
// ---------------------------------------------------------------------------

test('ScrapeCreators pool NEVER auto-deletes keys from Doppler on 401/402 or default sync, and retries transient 503 with backoff', async () => {
  resetScrapeCreatorsPoolForTests();
  let dopplerDeleteCalls = 0;
  let upstreamAttempts = 0;

  const env: Record<string, string> = {
    SCRAPECREATORS_API_KEY: 'sc-key-one-valid',
    SCRAPECREATORS_API_KEY_2: 'sc-key-two-valid',
    DOPPLER_SERVICE_TOKEN: 'dp.st.test-token',
  };

  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    const urlStr = String(url);
    if (urlStr.includes('api.doppler.com')) {
      if ((init?.method || 'GET').toUpperCase() === 'DELETE') {
        dopplerDeleteCalls += 1;
      }
      return new Response(
        JSON.stringify({
          SCRAPECREATORS_API_KEY: 'sc-key-one-valid',
          SCRAPECREATORS_API_KEY_2: 'sc-key-two-valid',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    const key = new Headers(init?.headers).get('x-api-key');
    upstreamAttempts += 1;
    // Key 1 returns 402 credits exhausted -> must mark exhausted in memory ONLY (0 Doppler DELETEs)
    if (key === 'sc-key-one-valid') {
      return new Response(JSON.stringify({ message: 'Out of credits' }), {
        status: 402,
        headers: { 'content-type': 'application/json' },
      });
    }
    // Key 2 returns transient 503 once, then 200 OK on retry!
    if (key === 'sc-key-two-valid' && upstreamAttempts === 2) {
      return new Response(JSON.stringify({ message: 'Upstream temporarily unavailable' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true, items: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  await syncScrapeCreatorsKeysFromDoppler({
    env,
    fetchImpl: mockFetch,
    force: true,
    verifyCredits: false,
  });
  assert.equal(dopplerDeleteCalls, 0);

  const res = await scrapeCreatorsFetch('/v1/instagram/user/reels?handle=test&trim=true', {
    env,
    fetchImpl: mockFetch,
    timeoutMs: 5_000,
  });
  assert.equal(res.status, 200);
  assert.equal(dopplerDeleteCalls, 0, 'Runtime 402/503 MUST NEVER delete secrets from Doppler');
  assert.ok(upstreamAttempts >= 3, 'Expected key 1 (402) -> key 2 (503) -> retry (200)');
});

test('R2-backed playback short-circuits directly to video_r2_url with 0 ScrapeCreators calls even when all SC keys are exhausted', async () => {
  clearReelsServiceCachesForTests();
  resetScrapeCreatorsPoolForTests();

  const mockR2Url = 'https://pub-demo123.r2.dev/reels/R2_READY_CODE.mp4';
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              shortcode: 'R2_READY_CODE',
              creator_handle: 'cinema_creator',
              video_r2_url: mockR2Url,
              video_cached: false, // Even if video_cached is stale/false, valid video_r2_url MUST short-circuit!
              media_unavailable: false,
            },
            error: null,
          }),
        }),
      }),
    }),
  } as any;

  let scrapeFetchCalled = false;
  const result = await resolveReelStreamSource(
    'R2_READY_CODE',
    { forceFresh: true },
    {
      supabase: mockSupabase,
      env: {}, // Zero ScrapeCreators keys configured
      fetchImpl: (async () => {
        scrapeFetchCalled = true;
        throw new Error('Should never fetch upstream when valid R2 URL exists');
      }) as unknown as typeof fetch,
    }
  );

  assert.equal(result.mode, 'redirect');
  if (result.mode === 'redirect') {
    assert.equal(result.redirectUrl, mockR2Url);
  }
  assert.equal(scrapeFetchCalled, false);
});

// ---------------------------------------------------------------------------
// 5. READ-PATH CLEANUP, RELEVANCE-FIRST RANKING, 4-CARD INTERLEAVING & HONEST BADGES
// ---------------------------------------------------------------------------

test('Read-path cache cleanup immediately hides poisoned Hinglish, occult, IG-SEO, and spam:true/rel:<65 cached rows', () => {
  const cachedRows: RadarScoutReelRow[] = [
    makeScoutRow({
      shortcode: 'CLEAN_FILM',
      creator_handle: 'cinema_craft_dp',
      title: 'Lighting a solo documentary interview with one softbox',
      caption: 'Key light placement and DaVinci Resolve color grading tips for solo filmmakers.',
      views: 55_000,
      likes: 3_900,
      comments: 140,
      engagement_rate: 7.3,
      outlier_score: 5.4,
      verified_niche: 'filmmaking',
      niche_confidence: 0.95,
      search_tags: ['lang:en', 'rel:92'],
    }),
    makeScoutRow({
      shortcode: 'POISON_HINGLISH',
      creator_handle: 'mumbai_reels_boy_in',
      title: 'Wait for results',
      caption: 'Wait for results 🔥 #viral',
      views: 1_200_000,
      likes: 45_000,
      comments: 900,
      engagement_rate: 3.8,
      outlier_score: 4.1,
      verified_niche: 'filmmaking',
    }),
    makeScoutRow({
      shortcode: 'POISON_TAGGED_SPAM',
      creator_handle: 'reach_guru_x',
      title: 'Normal title',
      caption: 'Normal caption',
      views: 800_000,
      likes: 12_000,
      comments: 400,
      engagement_rate: 1.5,
      outlier_score: 2.8,
      verified_niche: 'filmmaking',
      search_tags: ['spam:true', 'rel:12'],
    }),
    makeScoutRow({
      shortcode: 'POISON_LOW_REL',
      creator_handle: 'random_vlogger',
      title: 'My Sunday brunch',
      caption: 'Grabbed coffee and walked around town today.',
      views: 300_000,
      likes: 8_000,
      comments: 120,
      engagement_rate: 2.7,
      outlier_score: 2.2,
      verified_niche: 'filmmaking',
      search_tags: ['lang:en', 'rel:32'],
    }),
  ];

  const filtered = applyStrictRadarFilters(cachedRows, {
    targetClusters: ['filmmaking'],
    targetNichePillars: ['Solo Filmmaking'],
    scope: 'my_niche',
    languageCode: 'en',
    targetLanguageLabel: 'English',
  });

  assert.deepEqual(
    filtered.map((r) => r.shortcode),
    ['CLEAN_FILM']
  );

  const igSeoReadCheck = passesReadPathTriageFilter(
    {
      shortcode: 'CACHED_IG_SEO',
      username: 'ig_reach_coach',
      caption: 'Views stuck at 200? Beat the algorithm with this secret Instagram setting!',
      views: 900_000,
    },
    {
      targetNichePillars: ['Strength Training'],
      targetLanguage: 'en',
    }
  );
  assert.equal(igSeoReadCheck.allowed, false);
});

test('Relevance-first composite ranking ensures 50K 6x high-relevance outlier outranks both 58M off-topic and 1.7M missing-ENG reels', () => {
  assert.equal(computeRadarOutlierBoost(0.4, 1_000_000), -24);
  assert.equal(computeRadarOutlierBoost(0.85, 1_000_000), 0);
  assert.ok(computeRadarOutlierBoost(6.0, 50_000) > computeRadarOutlierBoost(null, 58_000_000) * 3);

  const candidates: RadarScoutReelRow[] = [
    makeScoutRow({
      shortcode: 'VANITY_58M_OFFTOPIC',
      creator_handle: 'mega_clip_account',
      title: 'Crazy stunt clip',
      caption: 'Unbelievable viral clip everyone is talking about.',
      views: 58_000_000,
      likes: 1_200_000,
      comments: 20_000,
      engagement_rate: 2.1,
      outlier_score: null,
      search_tags: ['lang:en', 'rel:40'],
      scout_channel: 'open_discovery',
    }),
    makeScoutRow({
      shortcode: 'MISSING_ENG_1_7M',
      creator_handle: 'big_silent_page',
      title: 'Camera movement montage',
      caption: 'Cinematic gimbal movement shot on Sony FX3.',
      views: 1_700_000,
      likes: 0,
      comments: 0,
      engagement_rate: 0,
      outlier_score: null,
      search_tags: ['lang:en', 'rel:75'],
      scout_channel: 'open_discovery',
    }),
    makeScoutRow({
      shortcode: 'GEM_50K_6X_OUTLIER',
      creator_handle: 'indie_dp_lighting',
      title: 'One-light cinematic interview breakdown',
      caption: 'How to shape soft key light with negative fill on a budget solo shoot.',
      views: 50_000,
      likes: 2_600,
      comments: 115,
      engagement_rate: 5.4,
      outlier_score: 6.0,
      search_tags: ['lang:en', 'rel:94'],
      scout_channel: 'open_discovery',
    }),
  ];

  const ranked = rankAndComposeHybridBatch({
    candidates,
    targetClusters: ['solo-filmmaking'],
    scope: 'my_niche',
    formatFilter: 'all',
    batchSize: 6,
    sortBy: 'fresh_mix',
    sessionSeed: 'deterministic-test',
  });

  assert.equal(
    ranked.selected[0]?.shortcode,
    'GEM_50K_6X_OUTLIER',
    `Expected 50K 6x high-relevance outlier to rank #1, got: ${ranked.selected.map((r) => r.shortcode).join(', ')}`
  );
  assert.equal(
    ranked.selected[ranked.selected.length - 1]?.shortcode,
    'VANITY_58M_OFFTOPIC',
    'Low-relevance 58M reel must rank last'
  );
});

test('interleaveCreatorsWindow guarantees max 1 card per creator per 4-card window when other creators exist', () => {
  const stacked = [
    { shortcode: 'A1', creator_handle: 'creator_a' },
    { shortcode: 'A2', creator_handle: 'creator_a' },
    { shortcode: 'A3', creator_handle: 'creator_a' },
    { shortcode: 'B1', creator_handle: 'creator_b' },
    { shortcode: 'C1', creator_handle: 'creator_c' },
    { shortcode: 'D1', creator_handle: 'creator_d' },
    { shortcode: 'E1', creator_handle: 'creator_e' },
  ];

  const interleaved = interleaveCreatorsWindow(stacked, 4);
  assert.equal(interleaved.length, stacked.length);

  const firstFourHandles = new Set(interleaved.slice(0, 4).map((x) => x.creator_handle));
  assert.equal(firstFourHandles.size, 4);

  for (let i = 0; i <= interleaved.length - 5; i += 1) {
    const win = interleaved.slice(i, i + 4).map((x) => x.creator_handle);
    assert.equal(new Set(win).size, 4, `Duplicate handle in window [${i}..${i + 3}]: ${win.join(', ')}`);
  }
});

test('Honest VideoRadar badges: >=2.0x OUTLIER, 1.2x-1.99x with valid ENG -> TREND, <1.2x or missing ENG -> clean no-hype (no TREND pill)', () => {
  assert.equal(OUTLIER_BADGE_MIN_MULTIPLIER, 2.0);
  assert.equal(TREND_BADGE_MIN_MULTIPLIER, 1.2);

  const out2 = getVideoRadarOutlierBadgeState(2.0, { engagementRate: 4.1, likes: 500 });
  assert.equal(out2.isOutlier, true);
  assert.equal(out2.showBadge, true);
  assert.equal(out2.label, '2.0x OUTLIER');

  const out6 = getVideoRadarOutlierBadgeState(6.3, { engagementRate: 5.0, likes: 1200 });
  assert.equal(out6.isOutlier, true);
  assert.equal(out6.label, '6.3x OUTLIER');

  const trend15 = getVideoRadarOutlierBadgeState(1.5, { engagementRate: 3.2, likes: 400 });
  assert.equal(trend15.isOutlier, false);
  assert.equal(trend15.isTrend, true);
  assert.equal(trend15.showBadge, true);
  assert.equal(trend15.label, 'TREND');

  const missingEng = getVideoRadarOutlierBadgeState(1.5, {
    engagementRate: null,
    likes: 0,
    comments: 0,
  });
  assert.equal(missingEng.showBadge, false);
  assert.equal(missingEng.label, '');

  for (const lowScore of [0.2, 0.4, 0.6, 1.0, 1.1, null, undefined]) {
    const state = getVideoRadarOutlierBadgeState(lowScore, {
      engagementRate: 4.0,
      likes: 1000,
    });
    assert.equal(state.isOutlier, false, `score=${String(lowScore)} must not be OUTLIER`);
    assert.equal(state.isTrend, false, `score=${String(lowScore)} must not be TREND`);
    assert.equal(state.showBadge, false, `score=${String(lowScore)} must hide badge pill`);
    assert.equal(state.label, '', `score=${String(lowScore)} must have empty label`);
  }
});
