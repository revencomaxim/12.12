import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBulkVerifiedViews,
  applyManualVerifiedViews,
  buildBoardNodeFromInstagramSuggestion,
  computeCompressionRatioStats,
  computePulseWindowMetrics,
  createDefaultInstagramPulseState,
  filterPulsePostsByTimeline,
  formatPulseWindowDateRange,
  isBrokenLegacyFakeInstagramItem,
  matchImportedViewEntriesToPosts,
  mergeCachedEnrichedMetrics,
  mergeDailyPulseResult,
  normalizePulseTimelineWindow,
  parseImportedViewsPayload,
  parseVerifiedViewsInput,
  shouldRunDailyInstagramPulse,
  type InstagramDailySnapshot,
  type InstagramPulseAnalysis,
} from './instagramPulseUtils';
import {
  appendGuidedStepToBoard,
  createDedicatedBoardFromVaultItem,
  createDefaultGuidedBoard,
  getNextGuidedBoardStep,
  instantiateBoardFromTemplate,
  spawnReadyPostNodeFromChat,
} from './aiBoardUtils';
import { BOARD_TEMPLATES, createDefaultOtterCrewBrand, createStarterVaultItems } from '../data/aiBoardTemplates';
import {
  computeSafeMetricDelta,
  extractInstagramMediaViewCount,
  extractInstagramShortcodeMedia,
  parseInstagramEmbedContextJson,
} from './instagramEmbedParser';

test('isBrokenLegacyFakeInstagramItem filters fake YouTube-wrapped Instagram items but preserves real Instagram Reels', () => {
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/reel/j2G2QvYdZG0/',
      thumbnailUrl: 'https://i.ytimg.com/vi/j2G2QvYdZG0/hqdefault.jpg',
    }),
    true
  );
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/reel/j2G2QvYdZG0/',
      previewVideoUrl: 'https://www.youtube.com/shorts/j2G2QvYdZG0',
    }),
    true
  );
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/reel/DC51wcbsUxI/',
      thumbnailUrl: '/api/board/social-thumb?url=https%3A%2F%2Fcdninstagram.com%2Fimg.jpg',
    }),
    false
  );
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/revenco.film/reel/DRx8kL2tQ9P/',
    }),
    false
  );
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'youtube',
      sourceUrl: 'https://www.youtube.com/shorts/j2G2QvYdZG0',
    }),
    false
  );
  // Rejects bare IG profile URLs and vertexaisearch grounding redirect URLs
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/nathaniel.drew/',
    }),
    true
  );
  assert.equal(
    isBrokenLegacyFakeInstagramItem({
      platform: 'instagram',
      sourceUrl: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ123',
    }),
    true
  );
});

test('Daily Instagram Pulse once-per-day scheduler and snapshot merging deduplicate same-day syncs', () => {
  const initial = createDefaultInstagramPulseState('https://www.instagram.com/revenco.film/');
  assert.equal(shouldRunDailyInstagramPulse(initial, '2026-12-04'), true);
  assert.equal(shouldRunDailyInstagramPulse({ ...initial, autoSyncDaily: false }, '2026-12-04'), false);

  const snapshot: InstagramDailySnapshot = {
    dateKey: '2026-12-04',
    syncedAt: '2026-12-04T10:00:00.000Z',
    username: 'revenco.film',
    fullName: 'Revenco Film',
    profileUrl: 'https://www.instagram.com/revenco.film/',
    profilePicUrl: '',
    followersCount: 18400,
    postsCount: 94,
    totalViews: 142500,
    totalLikes: 9200,
    totalComments: 410,
    avgEngagementRate: 6.7,
    followersDelta: 120,
    totalViewsDelta: 8400,
    totalLikesDelta: 510,
    recentPosts: [
      {
        shortcode: 'REEL_VERIFIED_1',
        url: 'https://www.instagram.com/reel/REEL_VERIFIED_1/',
        isVideo: true,
        title: 'Lighting Breakdown',
        caption: 'Lighting Breakdown',
        viewCount: 142500,
        viewSource: 'apify_residential_proxy',
        likeCount: 9200,
        commentCount: 410,
        viewDelta: 8400,
        likeDelta: 510,
        commentDelta: 20,
        durationLabel: '0:24',
        takenAt: 1764800000,
        publishedLabel: 'Dec 4',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };
  const analysis: InstagramPulseAnalysis = {
    executiveSummary: 'Cinematic breakdowns lead retention.',
    weeklyPatterns: ['Lighting comparisons get 2.4x saves'],
    reminders: [
      {
        id: 'rem-1',
        dateKey: '2026-12-05',
        title: 'Film split-screen lighting hook',
        notes: 'Shoot 20s before/after',
        category: 'film',
        priority: 'important',
      },
    ],
    boardSuggestions: [
      {
        id: 'sug-1',
        title: 'One-Light Gym Color Grade',
        targetGroup: 'Inspiration',
        hook: 'Stop blaming your lens for flat footage.',
        content: 'Show raw log vs graded 1-lamp frame in 0-2s.',
        whyItWorks: 'Immediate visual proof',
        highlights: ['0-2s visual proof', 'Save CTA'],
      },
    ],
  };

  const mergedOnce = mergeDailyPulseResult(initial, snapshot, analysis);
  assert.equal(shouldRunDailyInstagramPulse(mergedOnce, '2026-12-04'), false);
  assert.equal(shouldRunDailyInstagramPulse(mergedOnce, '2026-12-05'), true);
  assert.equal(mergedOnce.history.length, 1);

  const mergedTwiceSameDay = mergeDailyPulseResult(
    mergedOnce,
    {
      ...snapshot,
      totalViews: 150000,
      recentPosts: [{ ...snapshot.recentPosts[0], viewCount: 150000 }],
    },
    analysis
  );
  assert.equal(mergedTwiceSameDay.history.length, 1);
  assert.equal(mergedTwiceSameDay.latestSnapshot?.totalViews, 150000);

  const node = buildBoardNodeFromInstagramSuggestion(analysis.boardSuggestions[0], 0, { x: 60, y: 120 });
  assert.equal(node.platform, 'instagram');
  assert.equal(node.accentColor, '#F28C28');
  assert.ok(node.content.includes('Stop blaming your lens'));
});

test('computeCompressionRatioStats formats heavy video compression savings cleanly', () => {
  const stats = computeCompressionRatioStats(50 * 1024 * 1024, 3.5 * 1024 * 1024);
  assert.equal(stats.savedPercent, 93);
  assert.match(stats.badgeText, /50\.0 MB → 3\.5 MB \(93% smaller\)/);
});

test('Guided new board starts clean with Inspiration + My Business and progresses step-by-step + AI custom suggestion + /done Ready Post', () => {
  const brand = createDefaultOtterCrewBrand();
  const board = createDefaultGuidedBoard({ brand, boardCount: 1 });

  assert.equal(board.groups.length, 2);
  assert.match(board.groups[0].title, /Inspiration/i);
  assert.match(board.groups[1].title, /My Business/i);
  assert.equal(board.edges.length, 2);
  assert.ok(board.nodes.some((n) => n.kind === 'chat'));

  // Step 3 -> Voice & Tone
  const next3 = getNextGuidedBoardStep(board);
  assert.ok(next3);
  assert.equal(next3.stepKey, 'voice');
  const step3Res = appendGuidedStepToBoard({ board, brand });
  assert.equal(step3Res.board.groups.length, 3);
  assert.equal(step3Res.board.edges.length, 3);

  // Step 4 -> Creators
  const next4 = getNextGuidedBoardStep(step3Res.board);
  assert.equal(next4?.stepKey, 'creators');
  const step4Res = appendGuidedStepToBoard({ board: step3Res.board, brand });
  assert.equal(step4Res.board.groups.length, 4);

  // Step 5 -> New Video Ideas
  const next5 = getNextGuidedBoardStep(step4Res.board);
  assert.equal(next5?.stepKey, 'ideas');

  // Custom AI Suggest Next Step appends tailored group + cards + edge
  const customRes = appendGuidedStepToBoard({
    board: step4Res.board,
    brand,
    customSuggestion: {
      stepKey: 'custom',
      stepNumber: 5,
      groupTitle: 'Step 5 · Client Objection Proof',
      groupSubtitle: 'Counter the #1 budget objection visually',
      icon: '🎯',
      accentColor: '#10B981',
      rationale: 'Your inspiration focuses on commercial shoot breakdowns.',
      starterCards: [
        { title: 'Before/After Lighting Breakdown', content: 'Side-by-side raw vs graded shot.' },
        { title: '15-Second ROI Proof', content: 'Show client booking lift.' },
      ],
    },
  });
  assert.equal(customRes.board.groups.length, 5);
  assert.ok(customRes.board.nodes.some((n) => n.title === 'Before/After Lighting Breakdown'));

  // /done spawns wired Ready Post card
  const readyRes = spawnReadyPostNodeFromChat({
    board: customRes.board,
    assistantText: '# 3-Second Gym Lighting Hook\n\nFull polished script body ready for Content Studio.',
  });
  const readyNode = readyRes.board.nodes.find((n) => n.id === readyRes.nodeId);
  assert.ok(readyNode);
  assert.equal(readyNode.kind, 'content-project');
  assert.equal(readyNode.contentProjectData?.status, 'ready');
  assert.ok(readyRes.board.edges.some((e) => e.targetId === readyRes.nodeId));
});

test('Template boards generate genuinely distinct category-tailored structures and Vault creates dedicated non-overlapping boards', () => {
  const brand = createDefaultOtterCrewBrand();
  const carouselTpl = BOARD_TEMPLATES.find((t) => t.category === 'Carousels') || BOARD_TEMPLATES[0];
  const ytTpl = BOARD_TEMPLATES.find((t) => t.category === 'YouTube') || BOARD_TEMPLATES[1];
  const adTpl = BOARD_TEMPLATES.find((t) => t.category === 'Ads & Hooks' || t.category === 'Sales') || BOARD_TEMPLATES[2];

  const b1 = instantiateBoardFromTemplate({ template: carouselTpl, brandId: brand.id });
  const b2 = instantiateBoardFromTemplate({ template: ytTpl, brandId: brand.id });
  const b3 = instantiateBoardFromTemplate({ template: adTpl, brandId: brand.id });

  const g1 = b1.groups.map((g) => g.title).join('|');
  const g2 = b2.groups.map((g) => g.title).join('|');
  const g3 = b3.groups.map((g) => g.title).join('|');
  assert.notEqual(g1, g2);
  assert.notEqual(g2, g3);
  assert.ok(!b1.nodes.some((n) => n.title === 'Your Raw Angle & Proof'));

  const vaultItem = createStarterVaultItems()[0];
  const dedicated = createDedicatedBoardFromVaultItem({
    item: vaultItem,
    brand,
    folderId: 'folder-test',
  });
  assert.equal(dedicated.title, vaultItem.title.slice(0, 80));
  assert.equal(dedicated.folderId, 'folder-test');
  assert.ok(dedicated.nodes.some((n) => n.title === vaultItem.title));
  assert.equal(dedicated.groups.length, 2);
});

test('parseInstagramEmbedContextJson preserves sibling gql_data on Reel embeds and context fields on Profile embeds', () => {
  const reelPayload = {
    context: { type: 'GraphVideo', shortcode: 'DgZYCi-oFwn', copyright_blocked: false },
    gql_data: {
      shortcode_media: {
        __typename: 'GraphVideo',
        shortcode: 'DgZYCi-oFwn',
        is_video: true,
        video_duration: 39.936,
        video_view_count: 891,
        edge_liked_by: { count: 65 },
        video_url: 'https://scontent-lhr6-1.cdninstagram.com/o1/v/t16/test.mp4',
      },
    },
  };
  const reelHtml = `<script>{"contextJSON":${JSON.stringify(JSON.stringify(reelPayload))}}</script>`;
  const parsedReel = parseInstagramEmbedContextJson(reelHtml);
  assert.ok(parsedReel);
  assert.equal(parsedReel.shortcode, 'DgZYCi-oFwn');
  const sm = extractInstagramShortcodeMedia(parsedReel);
  assert.ok(sm);
  // Legacy 3-second video_view_count is NOT real Reels Views and must return 0
  assert.equal(extractInstagramMediaViewCount(sm, reelHtml), 0);

  // True Instagram play_count / video_play_count IS extracted accurately
  assert.equal(
    extractInstagramMediaViewCount({ ...sm, video_play_count: 4320 }, reelHtml),
    4320
  );

  const profilePayload = {
    context: {
      username: 'revenco.film',
      full_name: 'MR Filmmaker',
      followers_count: 167,
      posts_count: 30,
      graphql_media: [{ shortcode_media: { shortcode: 'DgZYCi-oFwn', is_video: true } }],
    },
  };
  const profileHtml = `<script>{"contextJSON":${JSON.stringify(JSON.stringify(profilePayload))}}</script>`;
  const parsedProfile = parseInstagramEmbedContextJson(profileHtml);
  assert.ok(parsedProfile);
  assert.equal(parsedProfile.username, 'revenco.film');
  assert.equal(parsedProfile.followers_count, 167);
  assert.equal(parsedProfile.graphql_media.length, 1);
});

test('extractInstagramMediaViewCount, computeSafeMetricDelta, and verified view safety work reliably', () => {
  assert.equal(
    extractInstagramMediaViewCount({ video_view_count: 891, video_play_count: 1420 }),
    1420
  );
  assert.equal(extractInstagramMediaViewCount({ ig_play_count: '3,450' }), 3450);
  assert.equal(extractInstagramMediaViewCount({ is_video: false }), 0);
  // Must ignore legacy 3-second video_view_count, cross-posted Facebook plays (fb_play_count), and unrelated Reels
  assert.equal(extractInstagramMediaViewCount({ is_video: true, video_view_count: 97 }), 0);
  assert.equal(extractInstagramMediaViewCount({ is_video: true, fb_play_count: 99999 }), 0);
  const multiReelHtml = `{"shortcode":"TARGET_REEL","is_video":true,"like_count":12}${'x'.repeat(2500)}{"shortcode":"OTHER_VIRAL_REEL","video_play_count":987654}`;
  assert.equal(
    extractInstagramMediaViewCount({ shortcode: 'TARGET_REEL', is_video: true }, multiReelHtml),
    0
  );

  // Upgrading from 0-view baseline should not produce a fake +2196 delta
  assert.equal(computeSafeMetricDelta(2196, 0, true), 0);
  assert.equal(computeSafeMetricDelta(2350, 2196, true), 154);
  assert.equal(computeSafeMetricDelta(180, 167, false), 13);

  // Same-day sync should not loop infinitely when Instagram hides public play counts
  assert.equal(
    shouldRunDailyInstagramPulse(
      {
        autoSyncDaily: true,
        lastSyncedDateKey: '2026-12-04',
        latestSnapshot: {
          totalViews: 0,
          recentPosts: [],
        },
      },
      '2026-12-04'
    ),
    false
  );
});

test('parseVerifiedViewsInput and applyManualVerifiedViews store exact Insights views and preserve them across syncs', () => {
  assert.equal(parseVerifiedViewsInput('4,820'), 4820);
  assert.equal(parseVerifiedViewsInput('12.5k'), 12500);
  assert.equal(parseVerifiedViewsInput('1.2M'), 1200000);
  assert.equal(parseVerifiedViewsInput(''), null);
  assert.equal(parseVerifiedViewsInput('abc'), null);

  const initial = createDefaultInstagramPulseState('https://www.instagram.com/demo.creator/');
  const baseSnap: InstagramDailySnapshot = {
    dateKey: '2026-12-05',
    syncedAt: '2026-12-05T10:00:00.000Z',
    username: 'demo.creator',
    fullName: 'Demo Creator',
    profileUrl: 'https://www.instagram.com/demo.creator/',
    profilePicUrl: '',
    followersCount: 1200,
    postsCount: 25,
    totalViews: null,
    totalLikes: 180,
    totalComments: 24,
    avgEngagementRate: 0,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    recentPosts: [
      {
        shortcode: 'REEL_A',
        url: 'https://www.instagram.com/reel/REEL_A/',
        isVideo: true,
        title: 'Reel A',
        caption: 'Reel A',
        viewCount: null,
        viewSource: 'unavailable',
        likeCount: 120,
        commentCount: 14,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:22',
        takenAt: 1764900000,
        publishedLabel: 'Dec 5',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'REEL_B',
        url: 'https://www.instagram.com/reel/REEL_B/',
        isVideo: true,
        title: 'Reel B',
        caption: 'Reel B',
        viewCount: null,
        viewSource: 'unavailable',
        likeCount: 60,
        commentCount: 10,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:19',
        takenAt: 1764850000,
        publishedLabel: 'Dec 4',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };
  const dummyAnalysis: InstagramPulseAnalysis = {
    executiveSummary: 'Summary',
    weeklyPatterns: [],
    reminders: [],
    boardSuggestions: [],
  };

  const synced = mergeDailyPulseResult(initial, baseSnap, dummyAnalysis);
  assert.equal(synced.latestSnapshot?.totalViews, null);

  const verified = applyManualVerifiedViews(synced, 'REEL_A', 5400);
  assert.equal(verified.manualVerifiedViews?.REEL_A, 5400);
  assert.equal(verified.latestSnapshot?.totalViews, 5400);
  assert.equal(verified.latestSnapshot?.recentPosts[0].viewSource, 'user_verified');

  // Re-syncing from Instagram where public plays are still 0 preserves user-verified views
  const resynced = mergeDailyPulseResult(verified, baseSnap, dummyAnalysis);
  assert.equal(resynced.latestSnapshot?.totalViews, 5400);
  assert.equal(resynced.latestSnapshot?.recentPosts[0].viewCount, 5400);
  assert.equal(resynced.latestSnapshot?.recentPosts[0].viewSource, 'user_verified');
});

test('mergeDailyPulseResult preserves apify_residential_proxy views alongside manual overrides and translates full UI strings into Romanian', async () => {
  const { translateUiTextToRomanian } = await import('../i18n/domTranslator');

  const initial = createDefaultInstagramPulseState('https://www.instagram.com/demo.creator/');
  const officialSnap: InstagramDailySnapshot = {
    dateKey: '2026-12-05',
    syncedAt: '2026-12-05T11:00:00.000Z',
    username: 'demo.creator',
    fullName: 'Demo Creator',
    profileUrl: 'https://www.instagram.com/demo.creator/',
    profilePicUrl: '',
    followersCount: 2500,
    postsCount: 40,
    totalViews: 19400,
    totalLikes: 620,
    totalComments: 48,
    avgEngagementRate: 3.44,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    recentPosts: [
      {
        shortcode: 'IG_OFFICIAL_1',
        url: 'https://www.instagram.com/reel/IG_OFFICIAL_1/',
        isVideo: true,
        title: 'Apify Enriched Reel',
        caption: 'Apify Enriched Reel',
        viewCount: 19400,
        viewSource: 'apify_residential_proxy',
        likeCount: 620,
        commentCount: 48,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:28',
        takenAt: 1764910000,
        publishedLabel: 'Dec 5',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };
  const dummyAnalysis: InstagramPulseAnalysis = {
    executiveSummary: 'Summary',
    weeklyPatterns: [],
    reminders: [],
    boardSuggestions: [],
  };

  const merged = mergeDailyPulseResult(initial, officialSnap, dummyAnalysis);
  assert.equal(merged.latestSnapshot?.totalViews, 19400);
  assert.equal(merged.latestSnapshot?.recentPosts[0].viewSource, 'apify_residential_proxy');

  // Romanian translator checks (exact, curly apostrophe normalization, patterns, skips)
  assert.equal(translateUiTextToRomanian('Sign in or create your account'), 'Conectează-te sau creează un cont');
  assert.equal(translateUiTextToRomanian('Why It’s Original to You'), 'De Ce Este Original Pentru Tine');
  assert.equal(translateUiTextToRomanian('Boards (14)'), 'Table (14)');
  assert.equal(translateUiTextToRomanian('14/250 words'), '14/250 cuvinte');
  assert.equal(translateUiTextToRomanian('@revenco.film'), null);
  assert.equal(translateUiTextToRomanian('https://www.instagram.com/reel/abc/'), null);
  assert.equal(translateUiTextToRomanian('Import Real Views'), 'Importă Vizionări Reale');
  assert.equal(translateUiTextToRomanian('100K+ Views'), '100K+ Vizionări');
  assert.equal(translateUiTextToRomanian('Sort: Most Views'), 'Sortare: Cele Mai Multe Vizionări');
  assert.equal(translateUiTextToRomanian('Dictate'), 'Dictează');
  assert.equal(translateUiTextToRomanian('+ Music / File'), '+ Muzică / Fișier');
  assert.equal(translateUiTextToRomanian('Refresh Ideas'), 'Reîmprospătează Ideile');
  assert.equal(translateUiTextToRomanian('Slash Prompts (12)'), 'Prompturi Rapide (12)');
  assert.equal(translateUiTextToRomanian('Open IG /reels/ Page'), 'Deschide Pagina IG /reels/');
  assert.equal(translateUiTextToRomanian('AI Suggest Next'), 'Sugestie AI Pas Următor');
  assert.equal(translateUiTextToRomanian('2 Steps'), '2 Pași');

  // Zero-secret bulk Reel views parser & /reels/ grid coverText + gridIndex applier
  const imported = parseImportedViewsPayload(
    'https://instagram.com/reel/REEL_A/ 24.5K views\nREEL_B 8,400 plays',
    [{ shortcode: 'REEL_A', title: 'Reel A' }, { shortcode: 'REEL_B', title: 'Reel B' }]
  );
  assert.equal(imported.REEL_A, 24500);
  assert.equal(imported.REEL_B, 8400);

  const gridMatched = matchImportedViewEntriesToPosts(
    [
      { coverText: 'Unlock all your S-Log3 dynamic range', gridIndex: 4, viewCount: 2185 },
      { coverText: 'Your camera meter is lying', gridIndex: 1, viewCount: 519 },
    ],
    [
      { shortcode: 'SLOG3_SC', title: 'Day 23 of 30 · Unlock all your S-Log3 footage', caption: 'Unlock S-Log3 dynamic range fast', likeCount: 84, isVideo: true },
      { shortcode: 'METER_SC', title: 'Camera Meter Guide', caption: 'Why your meter lies on bright highlights', likeCount: 42, isVideo: true },
    ]
  );
  assert.equal(gridMatched.SLOG3_SC, 2185);
  assert.equal(gridMatched.METER_SC, 519);

  const headlinePaste = parseImportedViewsPayload(
    'Unlock all your S-Log3 dynamic range 2,185',
    [{ shortcode: 'SLOG3_SC', title: 'Day 23 of 30 · Unlock all your S-Log3 footage', caption: 'Dynamic range workflow' }]
  );
  assert.equal(headlinePaste.SLOG3_SC, 2185);

  const nonOAuthSnap: InstagramDailySnapshot = {
    ...officialSnap,
    totalViews: null,
    recentPosts: [
      { ...officialSnap.recentPosts[0], shortcode: 'REEL_A', viewCount: null, viewSource: 'unavailable' },
      { ...officialSnap.recentPosts[0], shortcode: 'REEL_B', viewCount: null, viewSource: 'unavailable' },
    ],
  };
  const baseState = mergeDailyPulseResult(initial, nonOAuthSnap, dummyAnalysis);
  const bulkUpdated = applyBulkVerifiedViews(baseState, imported);
  assert.equal(bulkUpdated.latestSnapshot?.totalViews, 32900);
});

test('parseImportedViewsPayload handles Day 23 S-Log3 colon/dash formats and sequential /reels/ view lists skipping photo posts', () => {
  const posts = [
    {
      shortcode: 'DgcR3rKCESV',
      title: 'Behind the scenes photo carousel',
      caption: 'Static frame from set',
      isVideo: false,
    },
    {
      shortcode: 'DgcAWKtopTl',
      title: 'Day 23/30: How to push Cyan Shadows without ruining skin tones',
      caption: 'Cyan Shadows color grading workflow',
      isVideo: true,
    },
    {
      shortcode: 'DgZYCi-oFwn',
      title: 'Day 22/30: Unlock all your S-Log3 dynamic range',
      caption: 'Unlock all your S-Log3 footage and dynamic range in DaVinci',
      isVideo: true,
    },
  ];

  // Colon-delimited natural user paste matching hyphenated S-Log3
  const colonMatch = parseImportedViewsPayload(
    'Day 23 out of 30, unlock all your S-Log3 footage, dynamic range: 2,185',
    posts
  );
  assert.equal(colonMatch['DgZYCi-oFwn'], 2185);

  // Pure sequential /reels/ grid numbers skip photo posts and map to Reels in order
  const seqMatch = parseImportedViewsPayload('519\n2,185', posts);
  assert.equal(seqMatch['DgcR3rKCESV'], undefined);
  assert.equal(seqMatch['DgcAWKtopTl'], 519);
  assert.equal(seqMatch['DgZYCi-oFwn'], 2185);
});

test('filterPulsePostsByTimeline, computePulseWindowMetrics, mergeCachedEnrichedMetrics extraProfilePosts, and new RO labels', async () => {
  const { translateUiTextToRomanian } = await import('../i18n/domTranslator');

  assert.equal(translateUiTextToRomanian('Sync Now'), 'Sincronizează Acum');
  assert.equal(translateUiTextToRomanian('Import Real Views Manually'), 'Importă Vizionări Reale Manual');
  assert.equal(translateUiTextToRomanian('Under 1K Views'), 'Sub 1K Vizionări');
  assert.equal(translateUiTextToRomanian('Sort: Least Views'), 'Sortare: Cele Mai Puține Vizionări');
  assert.equal(translateUiTextToRomanian('Last 7 Days'), 'Ultimele 7 Zile');
  assert.equal(translateUiTextToRomanian('Last 30 Days'), 'Ultimele 30 Zile');
  assert.equal(translateUiTextToRomanian('Last 5 Videos'), 'Ultimele 5 Video-uri');

  assert.equal(normalizePulseTimelineWindow('unknown'), '30d');
  assert.equal(normalizePulseTimelineWindow('last25'), 'last25');

  const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);
  const makePost = (idx: number, daysAgo: number, views: number | null) => ({
    shortcode: `SC_${idx}`,
    url: `https://www.instagram.com/reel/SC_${idx}/`,
    isVideo: true,
    title: `Reel ${idx}`,
    caption: `Reel ${idx}`,
    viewCount: views,
    viewSource: views ? ('brightdata_api' as const) : ('unavailable' as const),
    likeCount: 10 + idx,
    commentCount: 2,
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:25',
    takenAt: nowSec - daysAgo * 86400,
    publishedLabel: `D-${daysAgo}`,
    isPastWeek: daysAgo <= 7,
    thumbnailUrl: '',
    videoUrl: '',
  });

  const allPosts = [
    makePost(1, 1, 1200),
    makePost(2, 3, 2400),
    makePost(3, 5, 3600),
    makePost(4, 10, 800),
    makePost(5, 14, 900),
    makePost(6, 20, 1500),
    makePost(7, 25, 2000),
    makePost(8, 35, 5000),
    makePost(9, 40, null),
  ];

  const snap: InstagramDailySnapshot = {
    dateKey: '2026-12-10',
    syncedAt: new Date(nowMs).toISOString(),
    username: 'revenco.film',
    fullName: 'Revenco',
    profileUrl: 'https://www.instagram.com/revenco.film/',
    profilePicUrl: '',
    followersCount: 180,
    postsCount: 92,
    totalViews: 17400,
    totalLikes: 135,
    totalComments: 18,
    avgEngagementRate: 4.5,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    recentPosts: allPosts,
  };

  assert.equal(filterPulsePostsByTimeline(allPosts, '7d', nowMs).length, 3);
  assert.equal(filterPulsePostsByTimeline(allPosts, '30d', nowMs).length, 7);
  assert.equal(filterPulsePostsByTimeline(allPosts, 'last5', nowMs).length, 5);
  assert.equal(filterPulsePostsByTimeline(allPosts, 'last10', nowMs).length, 9);
  assert.equal(filterPulsePostsByTimeline(allPosts, 'all', nowMs).length, 9);

  const m7d = computePulseWindowMetrics(snap, '7d', nowMs);
  assert.equal(m7d.filteredPosts.length, 3);
  assert.equal(m7d.totalViews, 7200);
  assert.equal(m7d.verifiedReelsCount, 3);
  assert.equal(m7d.totalLikes, 11 + 12 + 13);

  const mLast5 = computePulseWindowMetrics(snap, 'last5', nowMs);
  assert.equal(mLast5.filteredPosts.length, 5);
  assert.equal(mLast5.totalViews, 8900);

  const baseState = createDefaultInstagramPulseState('https://www.instagram.com/revenco.film/');
  const dummyAnalysis: InstagramPulseAnalysis = {
    executiveSummary: 'Summary',
    weeklyPatterns: [],
    reminders: [],
    boardSuggestions: [],
  };
  const initialSynced = mergeDailyPulseResult(
    baseState,
    { ...snap, recentPosts: allPosts.slice(0, 6) },
    dummyAnalysis
  );
  const expandedState = mergeCachedEnrichedMetrics(initialSynced, {}, {
    clearStalePending: true,
    extraProfilePosts: allPosts.slice(6),
  });
  assert.equal(expandedState.latestSnapshot?.recentPosts.length, 9);
});

test('mergeDailyPulseResult heals poisoned Dec 6 dates, recomputes isPastWeek, sorts newest-first, and scopes 7d accurately', () => {
  const refNowMs = Date.UTC(2026, 11, 6, 20, 0, 0); // Dec 6, 2026
  const poisonedCrawlSec = Math.floor(Date.UTC(2026, 11, 6, 18, 30, 0) / 1000);
  const initial = createDefaultInstagramPulseState('https://www.instagram.com/revenco.film/');
  const dummyAnalysis: InstagramPulseAnalysis = {
    executiveSummary: 'Summary',
    weeklyPatterns: [],
    reminders: [],
    boardSuggestions: [],
    analyzedTimelineWindow: '30d',
  };

  // Deliberately unsorted with poisoned Dec 6 crawl date on older Nov 24 & Nov 30 Reels
  const poisonedSnap: InstagramDailySnapshot = {
    dateKey: '2026-12-06',
    syncedAt: '2026-12-06T18:30:00.000Z',
    username: 'revenco.film',
    fullName: 'Revenco Film',
    profileUrl: 'https://www.instagram.com/revenco.film/',
    profilePicUrl: '',
    followersCount: 175,
    postsCount: 92,
    totalViews: 5000,
    totalLikes: 85,
    totalComments: 4,
    avgEngagementRate: 3.1,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: -24,
    syncedTimelineWindow: '30d',
    recentPosts: [
      {
        shortcode: 'DgHyTINIGOc', // True date: Nov 24, 2026
        url: 'https://www.instagram.com/reel/DgHyTINIGOc/',
        isVideo: true,
        title: 'Day 16/30',
        caption: 'Day 16/30',
        viewCount: 1200,
        viewSource: 'brightdata_api',
        likeCount: 18,
        commentCount: 1,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:25',
        takenAt: poisonedCrawlSec,
        publishedLabel: 'Dec 6, 2026',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'DgcR3rKCESV', // True date: Dec 2, 2026
        url: 'https://www.instagram.com/p/DgcR3rKCESV/',
        isVideo: false,
        title: 'Photo Carousel',
        caption: 'Photo Carousel',
        viewCount: null,
        viewSource: 'unavailable',
        likeCount: 15,
        commentCount: 0,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: 'Photo',
        takenAt: Math.floor(Date.UTC(2026, 11, 2, 9, 54, 0) / 1000),
        publishedLabel: 'Dec 2, 2026',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'DgmcXF4OAJC', // True date: Dec 6, 2026
        url: 'https://www.instagram.com/reel/DgmcXF4OAJC/',
        isVideo: true,
        title: 'Why I film myself filming',
        caption: 'Why I film myself filming',
        viewCount: 2200,
        viewSource: 'brightdata_api',
        likeCount: 32,
        commentCount: 2,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:32',
        takenAt: Math.floor(Date.UTC(2026, 11, 6, 8, 38, 0) / 1000),
        publishedLabel: 'Dec 6, 2026',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'DgW3-dcJyxw', // True date: Nov 30, 2026
        url: 'https://www.instagram.com/reel/DgW3-dcJyxw/',
        isVideo: true,
        title: 'Day 20/30',
        caption: 'Day 20/30',
        viewCount: 1600,
        viewSource: 'brightdata_api',
        likeCount: 20,
        commentCount: 1,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:28',
        takenAt: poisonedCrawlSec,
        publishedLabel: 'Dec 6, 2026',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };

  const healedState = mergeDailyPulseResult(initial, poisonedSnap, dummyAnalysis);
  const healedPosts = healedState.latestSnapshot?.recentPosts || [];

  // Sorted strictly newest-first: Dec 6 -> Dec 2 -> Nov 30 -> Nov 24
  assert.deepEqual(
    healedPosts.map((p) => p.shortcode),
    ['DgmcXF4OAJC', 'DgcR3rKCESV', 'DgW3-dcJyxw', 'DgHyTINIGOc']
  );

  // Older posts no longer falsely claim Dec 6, 2026 or 7D
  const nov24 = healedPosts.find((p) => p.shortcode === 'DgHyTINIGOc')!;
  const nov30 = healedPosts.find((p) => p.shortcode === 'DgW3-dcJyxw')!;
  assert.match(nov24.publishedLabel, /Nov 24, 2026/);
  assert.match(nov30.publishedLabel, /Nov 30, 2026/);

  // Filtering 7d excludes Nov 24 (12d old) while keeping Nov 30 (6.5d old on Dec 6)
  const sevenDayDec6 = filterPulsePostsByTimeline(healedPosts, '7d', refNowMs);
  assert.deepEqual(
    sevenDayDec6.map((p) => p.shortcode),
    ['DgmcXF4OAJC', 'DgcR3rKCESV', 'DgW3-dcJyxw']
  );
  // By Dec 7 noon UTC, Nov 30 07:31 UTC is >7 days old and is also excluded
  const sevenDayDec7 = filterPulsePostsByTimeline(
    healedPosts,
    '7d',
    Date.UTC(2026, 11, 7, 12, 0, 0)
  );
  assert.deepEqual(
    sevenDayDec7.map((p) => p.shortcode),
    ['DgmcXF4OAJC', 'DgcR3rKCESV']
  );
  assert.equal(formatPulseWindowDateRange(healedPosts), 'Nov 24 – Dec 6, 2026');
  assert.equal(formatPulseWindowDateRange(sevenDayDec7), 'Dec 2 – Dec 6, 2026');
});

