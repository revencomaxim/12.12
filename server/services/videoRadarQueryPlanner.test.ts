import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDEO_RADAR_FORMATS,
  attachCachedFormatsToSearchTags,
  classifyReelVideoFormat,
  extractCachedFormatsFromTags,
  normalizeVideoRadarFormat,
  reelMatchesVideoFormat,
  type VideoRadarFormatId,
} from '../../src/utils/videoRadarFormats.ts';
import {
  CROSS_NICHE_DISCOVER_BANK,
  SCRAPECREATORS_SEARCH_MAX_PAGE,
  buildDiscoverQueryPlan,
  buildForYouQueryMatrix,
  composeDiscoverFeedOrder,
  extractFullCreatorDnaSignals,
  isReelInCreatorPrimaryDna,
  pickNextMatrixQueryAndPage,
} from './videoRadarQueryPlanner.ts';

test('VideoRadar Format Filter exposes all 11 required formats with modifiers and deterministic classification', () => {
  assert.equal(VIDEO_RADAR_FORMATS.length, 11);
  const expectedIds: VideoRadarFormatId[] = [
    'talking_head',
    'cinematic_broll',
    'voiceover_broll',
    'storytelling_minidoc',
    'tutorial_breakdown',
    'pov_day_in_life',
    'split_screen_comparison',
    'street_interview',
    'listicle_tips',
    'skit_character',
    'before_after',
  ];
  assert.deepEqual(
    VIDEO_RADAR_FORMATS.map((f) => f.id),
    expectedIds
  );

  for (const fmt of VIDEO_RADAR_FORMATS) {
    assert.ok(fmt.queryModifiers.length >= 3, `${fmt.id} should have >= 3 query modifiers`);
    assert.equal(normalizeVideoRadarFormat(fmt.id), fmt.id);
  }
  assert.equal(normalizeVideoRadarFormat('all'), 'all');
  assert.equal(normalizeVideoRadarFormat('unknown_garbage'), 'all');

  // Verify accurate classification across sample reels
  assert.equal(
    classifyReelVideoFormat({
      title: 'Before and after color grade transformation in DaVinci',
      caption: 'Raw vs edited footage reveal — wait for the final result!',
    }).primaryFormat,
    'before_after'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: 'Asking strangers in NYC how much rent they pay',
      caption: 'Street interview with locals about their salary and lifestyle',
    }).primaryFormat,
    'street_interview'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: 'POV: You are a solo filmmaker editing at 2am',
      caption: 'A realistic day in my life as a creative director',
    }).primaryFormat,
    'pov_day_in_life'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: '5 mistakes killing your retention in the first 3 seconds',
      caption: 'Stop doing these 5 mistakes on Instagram Reels',
    }).primaryFormat,
    'listicle_tips'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: 'How Pixar went from bankruptcy to a $7B empire',
      caption: 'Mini documentary case study on their storytelling arc',
    }).primaryFormat,
    'storytelling_minidoc'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: 'When your client asks for one tiny revision skit',
      caption: 'Relatable agency roleplay comedy reel',
    }).primaryFormat,
    'skit_character'
  );
  assert.equal(
    classifyReelVideoFormat({
      title: 'Unpopular opinion: Here is why your hooks fail',
      caption: 'Direct to camera talking head hot take on retention psychology',
    }).primaryFormat,
    'talking_head'
  );

  // Verify zero-SQL cached format persistence via search_tags
  const tagged = attachCachedFormatsToSearchTags(['filmmaking', 'fmt:talking_head'], {
    primaryFormat: 'storytelling_minidoc',
    secondaryFormat: 'voiceover_broll',
  });
  assert.deepEqual(extractCachedFormatsFromTags(tagged), {
    primaryFormat: 'storytelling_minidoc',
    secondaryFormat: 'voiceover_broll',
  });
  assert.equal(
    classifyReelVideoFormat({ title: 'Anything', search_tags: tagged }).confidence,
    'cached'
  );
  assert.equal(
    reelMatchesVideoFormat({ title: 'Anything', search_tags: tagged }, 'storytelling_minidoc'),
    true
  );
  assert.equal(
    reelMatchesVideoFormat({ title: 'Anything', search_tags: tagged }, 'voiceover_broll'),
    false
  );
  assert.equal(
    reelMatchesVideoFormat({ title: 'Anything', search_tags: tagged }, 'voiceover_broll', {
      allowSecondary: true,
    }),
    true
  );
});

test('For You Full Creator DNA Expansion generates >= 8 diverse multi-angle queries and respects 1..11 page cap', () => {
  const dna = extractFullCreatorDnaSignals({
    primaryNiche: 'Cinematic Filmmaking',
    secondaryNiches: ['Visual Storytelling', 'Solo Creator Business'],
    subNiches: ['Color Grading', 'Commercial Directing'],
    occupationsSkills: ['Filmmaker', 'Video Editor', 'Creative Director'],
    businessModels: ['Freelance Production', 'Digital Products'],
    coreOffers: ['LUT Pack & Editing Course'],
    brandVoices: ['Direct', 'Cinematic', 'Contrarian'],
    visualVibe: 'Moody high contrast tungsten lighting',
    gearFormat: 'Sony FX3 + 35mm prime',
    targetAudience: 'ambitious solo videographers',
    primaryGrowthObjective: 'attract high-ticket clients',
    interestTags: ['davinci-resolve', 'camera-lighting', 'hooks'],
    contentPillars: ['Lighting Breakdowns', 'Client Pricing Stories'],
  });

  const matrixRes = buildForYouQueryMatrix({
    dna,
    selectedFormat: 'all',
    usedQueries: ['cinematic filming'],
    seed: 'test-session-1',
  });

  assert.ok(
    matrixRes.queries.length >= 10,
    `Expected >= 10 varied DNA queries, got ${matrixRes.queries.length}`
  );
  assert.ok(
    matrixRes.dnaDimensionsUsed.length >= 6,
    `Expected >= 6 Creator DNA dimensions used, got ${matrixRes.dnaDimensionsUsed.join(', ')}`
  );

  // Ensure queries are NOT monotone B-roll clones — must include non-broll natural caption angles
  const joined = matrixRes.queries.join(' | ').toLowerCase();
  assert.ok(/how it started|heres why|workflow|breakdown|mistakes|day in my life|unpopular opinion/.test(joined));

  // Verify format steering injects natural caption-based modifiers (never literal meta-labels)
  const formatSteered = buildForYouQueryMatrix({
    dna,
    selectedFormat: 'street_interview',
    seed: 'test-session-1',
  });
  assert.equal(formatSteered.formatModifiersApplied, true);
  assert.ok(
    formatSteered.queries
      .slice(0, 6)
      .some((q) => /asking strangers|what do you do|asking locals|honest advice|strangers answer/i.test(q)),
    `Expected natural street_interview caption modifiers in lead queries: ${formatSteered.queries.slice(0, 6).join(', ')}`
  );

  // Verify ScrapeCreators hard page cap (strictly 1..11) and automatic query rotation on duplicates
  const cursors: Record<string, string> = {};
  const used = new Set<string>();
  const firstPick = pickNextMatrixQueryAndPage({
    matrix: matrixRes.queries,
    queryCursors: cursors,
    usedQueries: used,
    requestedPage: 25, // Over-limit page should NEVER escape 1..11
  });
  assert.ok(firstPick.page >= 1 && firstPick.page <= SCRAPECREATORS_SEARCH_MAX_PAGE);

  // Mark first query as used & high duplicate ratio -> rotates to next unused query!
  cursors[firstPick.v2PageKey] = '2';
  used.add(firstPick.query.toLowerCase());
  const secondPick = pickNextMatrixQueryAndPage({
    matrix: matrixRes.queries,
    queryCursors: cursors,
    usedQueries: used,
    lastDuplicateRatio: 0.85,
  });
  assert.notEqual(secondPick.query.toLowerCase(), firstPick.query.toLowerCase());
  assert.equal(secondPick.page, 1);
  assert.equal(secondPick.rotatedToFreshQuery, true);

  // Even when every query is at page 11, pickNextMatrixQueryAndPage NEVER emits page >= 12
  for (const q of matrixRes.queries) {
    cursors[`v2_page:${q.toLowerCase()}`] = '11';
    used.add(q.toLowerCase());
  }
  const cappedPick = pickNextMatrixQueryAndPage({
    matrix: matrixRes.queries,
    queryCursors: cursors,
    usedQueries: used,
    requestedPage: 99,
  });
  assert.ok(cappedPick.page >= 1 && cappedPick.page <= 11);
});

test('Discover Query Plan & Feed Composer decouple from Creator DNA (~90% outside DNA / ~10% adjacent)', () => {
  assert.ok(CROSS_NICHE_DISCOVER_BANK.length >= 13);

  const filmmakerDna = extractFullCreatorDnaSignals({
    primaryNiche: 'Cinematic Filmmaking',
    secondaryNiches: ['Mini Documentary', 'Sound Design'],
    occupationsSkills: ['Filmmaker', 'Video Editor'],
  });

  const discoverPlan = buildDiscoverQueryPlan({
    dna: filmmakerDna,
    selectedFormat: 'all',
    seed: 'discover-seed-42',
  });

  assert.ok(discoverPlan.queries.length >= 10);
  // Overlapping clusters (mini_docs, music_sound) should be filtered out of the 90% cross-niche pool
  assert.ok(discoverPlan.excludedClusterIds.includes('mini_docs'));
  assert.ok(discoverPlan.excludedClusterIds.includes('music_sound'));
  assert.ok(discoverPlan.includedClusterIds.includes('psychology'));
  assert.ok(discoverPlan.includedClusterIds.includes('cooking'));
  assert.ok(discoverPlan.includedClusterIds.includes('architecture'));

  // Build a mixed pool of 20 cross-niche reels + 15 filmmaker DNA reels and verify Discover enforces ~90% outside DNA
  const pool = [
    ...Array.from({ length: 20 }, (_, i) => ({
      shortcode: `CROSS_${i}`,
      creator_handle: `cross_creator_${i}`,
      title:
        i % 3 === 0
          ? `Psychology trick explained #${i}`
          : i % 3 === 1
            ? `Michelin chef 5 minute recipe #${i}`
            : `Tiny Japanese apartment architecture tour #${i}`,
      caption: 'Cross niche viral outlier reel',
      niche_key: i % 2 === 0 ? 'psychology' : 'cooking',
      views: 450_000 + i * 25_000,
      outlier_score: 6.5 + (i % 5),
      engagement_rate: 8.2,
    })),
    ...Array.from({ length: 15 }, (_, i) => ({
      shortcode: `DNA_${i}`,
      creator_handle: `film_creator_${i}`,
      title: `Cinematic filmmaking Sony FX3 lighting setup #${i}`,
      caption: 'Cinematic filmmaking b-roll color grading tutorial',
      niche_key: 'cinematic_filmmaking',
      views: 900_000,
      outlier_score: 12.0,
      engagement_rate: 9.0,
    })),
  ];

  assert.equal(isReelInCreatorPrimaryDna(pool[0], filmmakerDna), false);
  assert.equal(isReelInCreatorPrimaryDna(pool[20], filmmakerDna), true);

  const composed = composeDiscoverFeedOrder({
    reels: pool,
    dna: filmmakerDna,
    seed: 'discover-seed-42',
  });

  const total = composed.ordered.length;
  const outsideRatio = composed.outsideDnaCount / total;
  assert.ok(
    outsideRatio >= 0.85 && outsideRatio <= 0.96,
    `Expected ~90% outside-DNA ratio in Discover, got ${(outsideRatio * 100).toFixed(1)}% (${composed.outsideDnaCount}/${total})`
  );
  assert.ok(composed.adjacentDnaCount >= 1 && composed.adjacentDnaCount <= 3);
});

test('Format query modifiers avoid literal meta-labels and Discover Non-DNA ignores generic words using whole-word boundaries', () => {
  const bannedMetaLabels = [
    'talking head',
    'voiceover',
    'cinematic broll',
    'visual montage',
    'aesthetic reel',
    'visual essay',
    'street interview',
    'skit',
    'comedy reel',
    'roleplay',
    'mini documentary',
    'public question',
    'podcast clip',
  ];

  const creatorDna = extractFullCreatorDnaSignals({
    primaryNiche: 'AI Storytelling Tips',
    secondaryNiches: ['Video Content Hooks'],
  });

  for (const fmt of VIDEO_RADAR_FORMATS) {
    for (const mod of fmt.queryModifiers) {
      const lower = mod.toLowerCase();
      for (const banned of bannedMetaLabels) {
        assert.equal(
          lower.includes(banned),
          false,
          `Format ${fmt.id} modifier "${mod}" should not include literal meta-label "${banned}"`
        );
      }
    }

    const discoverPlan = buildDiscoverQueryPlan({
      dna: creatorDna,
      selectedFormat: fmt.id,
      seed: `meta-check-${fmt.id}`,
    });
    for (const q of discoverPlan.queries) {
      const lowerQ = q.toLowerCase();
      for (const banned of bannedMetaLabels) {
        assert.equal(
          lowerQ.includes(banned),
          false,
          `Discover query "${q}" for ${fmt.id} should not emit literal meta-label "${banned}"`
        );
      }
    }
  }

  // Cross-niche reels containing generic words ("story", "video", "content", "ai", "tips", "hooks")
  // or substrings ("daily", "brain") must NEVER be dropped as inside Creator DNA.
  const crossNicheGenericWordsReel = {
    shortcode: 'GENERIC_CROSS_1',
    title: 'My daily brain science story and morning tips',
    caption: 'How Michelin chefs plate pasta — viral video content hooks and ai tools mentioned',
    creator_handle: 'chef_daily',
    views: 520_000,
    niche_key: 'cooking',
  };
  assert.equal(isReelInCreatorPrimaryDna(crossNicheGenericWordsReel, creatorDna), false);

  // Specific niche match with whole-word boundaries DOES detect inside-DNA reels accurately
  const realEstateDna = extractFullCreatorDnaSignals({
    primaryNiche: 'Luxury Real Estate',
  });
  assert.equal(
    isReelInCreatorPrimaryDna(
      {
        shortcode: 'RE_1',
        title: 'Luxury real estate penthouse tour in Miami',
        caption: 'Multi-million dollar luxury real estate breakdown',
      },
      realEstateDna
    ),
    true
  );
  assert.equal(
    isReelInCreatorPrimaryDna(
      {
        shortcode: 'COOK_2',
        title: 'Surrealist cake art and homemade sourdough',
        caption: 'Really delicious breakfast story with video tips',
      },
      realEstateDna
    ),
    false
  );
});
