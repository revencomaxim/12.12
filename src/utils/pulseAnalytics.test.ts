import test from 'node:test';
import assert from 'node:assert/strict';
import type { InstagramPulsePost } from './instagramPulseUtils.ts';
import {
  buildConsolidatedNextMoves,
  buildPulseReelGlobalItem,
  computePulseSignals,
  dedupePulseReels,
  extractCanonicalShortcode,
  parseDurationSeconds,
  sortAndFilterPulseReels,
} from './pulseAnalytics.ts';

function makePost(overrides: Partial<InstagramPulsePost> = {}): InstagramPulsePost {
  return {
    shortcode: 'ABC123xyz',
    url: 'https://www.instagram.com/reel/ABC123xyz/',
    isVideo: true,
    title: 'Day 1/30 Shooting cinematic coffee B-roll on FX3',
    caption: 'Day 1/30 Shooting cinematic coffee B-roll on FX3 with natural window light.',
    viewCount: 5000,
    viewSource: 'brightdata_api',
    enrichmentStatus: 'enriched',
    likeCount: 240,
    commentCount: 18,
    viewDelta: 0,
    likeDelta: 0,
    commentDelta: 0,
    durationLabel: '0:28',
    takenAt: 1_765_000_000,
    timestamp: '2026-12-06T12:00:00.000Z',
    publishedLabel: 'Dec 6',
    isPastWeek: true,
    thumbnailUrl: 'https://scontent-lax3-1.cdninstagram.com/v/t51.2885-15/thumb.jpg',
    videoUrl: '',
    ...overrides,
  };
}

test('extractCanonicalShortcode and parseDurationSeconds handle standard formats', () => {
  assert.equal(
    extractCanonicalShortcode({
      shortcode: 'fallback',
      url: 'https://www.instagram.com/reel/DAbC_123xY/?igsh=1',
    }),
    'DAbC_123xY'
  );
  assert.equal(
    extractCanonicalShortcode({
      shortcode: 'fallback',
      url: '',
      permalink: 'https://instagram.com/p/Zz99_abc/',
    }),
    'Zz99_abc'
  );
  assert.equal(parseDurationSeconds('0:28'), 28);
  assert.equal(parseDurationSeconds('1:05'), 65);
  assert.equal(parseDurationSeconds('42s'), 42);
  assert.equal(parseDurationSeconds(''), null);
});

test('dedupePulseReels merges shortcode, mediaId, and same-day fuzzy title duplicates keeping richest metadata', () => {
  const dupShortcodeLow = makePost({
    shortcode: 'abc123xyz',
    url: 'https://www.instagram.com/reel/abc123xyz/',
    viewCount: 1200,
    likeCount: 100,
  });
  const dupShortcodeHigh = makePost({
    shortcode: 'ABC123xyz',
    url: 'https://www.instagram.com/reel/ABC123xyz/',
    viewCount: 4800,
    viewSource: 'user_verified',
    linkedScriptId: 'script-42',
    videoUrl: 'https://pub-r2.example.dev/reels/ABC123xyz.mp4',
    likeCount: 280,
  });

  const fuzzyA = makePost({
    id: 'm-10',
    shortcode: 'DAY23_A',
    url: 'https://www.instagram.com/reel/DAY23_A/',
    title: 'Day 23/30 Color grading dark room reels in DaVinci',
    viewCount: 3100,
    takenAt: 1_764_800_000,
    timestamp: '2026-12-04T10:00:00.000Z',
    durationLabel: '0:31',
  });
  const fuzzyB = makePost({
    id: 'm-11',
    shortcode: 'DAY23_B',
    url: 'https://www.instagram.com/reel/DAY23_B/',
    title: 'Day 23/30: Color grading dark room reels in DaVinci!',
    viewCount: 3250,
    takenAt: 1_764_800_120,
    timestamp: '2026-12-04T14:00:00.000Z',
    durationLabel: '0:32',
    customTitle: 'Day 23/30 DaVinci Grade',
  });

  const distinct = makePost({
    shortcode: 'UNIQUE99',
    url: 'https://www.instagram.com/reel/UNIQUE99/',
    title: 'Lighting setup breakdown for solo creators',
    viewCount: 1900,
    takenAt: 1_764_500_000,
    timestamp: '2026-12-01T10:00:00.000Z',
  });

  const deduped = dedupePulseReels([dupShortcodeLow, dupShortcodeHigh, fuzzyA, fuzzyB, distinct]);
  assert.equal(deduped.length, 3);

  const mergedFirst = deduped.find((r) => r.shortcode.toLowerCase() === 'abc123xyz');
  assert.ok(mergedFirst);
  assert.equal(mergedFirst.viewCount, 4800);
  assert.equal(mergedFirst.viewSource, 'user_verified');
  assert.equal(mergedFirst.linkedScriptId, 'script-42');
  assert.equal(mergedFirst.videoUrl, 'https://pub-r2.example.dev/reels/ABC123xyz.mp4');

  const mergedFuzzy = deduped.find((r) => r.shortcode === 'DAY23_A' || r.shortcode === 'DAY23_B');
  assert.ok(mergedFuzzy);
  assert.equal(mergedFuzzy.viewCount, 3250);
  assert.equal(mergedFuzzy.customTitle, 'Day 23/30 DaVinci Grade');
});

test('computePulseSignals calculates medianViews, outlier ratios, winner, and all 4 deterministic signals', () => {
  const posts: InstagramPulsePost[] = [
    makePost({
      shortcode: 'R1',
      url: 'https://www.instagram.com/reel/R1/',
      title: 'How I light moody studio talking heads with 1 key light',
      caption: 'How I light moody studio talking heads with 1 key light',
      viewCount: 11000,
      likeCount: 620,
      commentCount: 54,
      durationLabel: '0:32',
      takenAt: 1_765_400_000,
      timestamp: '2026-12-10T10:00:00.000Z',
    }),
    makePost({
      shortcode: 'R2',
      url: 'https://www.instagram.com/reel/R2/',
      title: 'Why your S-Log3 footage looks muddy in DaVinci',
      caption: 'Why your S-Log3 footage looks muddy in DaVinci',
      viewCount: 7000,
      likeCount: 410,
      commentCount: 48,
      durationLabel: '0:26',
      takenAt: 1_765_200_000,
      timestamp: '2026-12-08T10:00:00.000Z',
    }),
    makePost({
      shortcode: 'R3',
      url: 'https://www.instagram.com/reel/R3/',
      title: 'Reel Dg812a',
      caption: '',
      viewCount: 4000,
      likeCount: 150,
      commentCount: 6,
      durationLabel: '0:15',
      takenAt: 1_764_900_000,
      timestamp: '2026-12-05T10:00:00.000Z',
    }),
    makePost({
      shortcode: 'R4',
      url: 'https://www.instagram.com/reel/R4/',
      title: 'Full studio desk tour and cable routing breakdown',
      caption: 'Full studio desk tour and cable routing breakdown',
      viewCount: 5000,
      likeCount: 180,
      commentCount: 12,
      durationLabel: '0:58',
      takenAt: 1_764_600_000,
      timestamp: '2026-12-02T10:00:00.000Z',
    }),
  ];

  const analytics = computePulseSignals(posts, 12000);
  // Sorted views: [4000, 5000, 7000, 11000] -> median = (5000 + 7000) / 2 = 6000
  assert.equal(analytics.medianViews, 6000);
  assert.equal(analytics.totalViews, 27000);
  assert.equal(analytics.winnerReel?.shortcode, 'R1');
  assert.equal(analytics.winnerOutlierRatio, 1.83);
  assert.equal(analytics.outlierRatioByShortcode['R3'], 0.67);

  // Duration sweet spot should pick 20-45s
  assert.equal(analytics.signals.durationSweetSpot.winningBucket, '20–45s');
  // Caption clarity should favor structured hooks over 'Reel Dg812a'
  assert.ok(analytics.signals.captionClarity.headline.includes('Clear hooks'));
  // Discussion driver should identify R2 or R1 (R2 has 48*3+410 / 7000 = 0.079 vs R1 54*3+620 / 11000 = 0.071)
  assert.equal(analytics.signals.discussionDriver.reelShortcode, 'R2');
  // Momentum: newer half avg (11000+7000)/2 = 9000 vs older half avg (4000+5000)/2 = 4500 -> +100% Trending Up
  assert.equal(analytics.signals.momentumCadence.trend, 'up');

  // Sort & Winners Only filter
  const winners = sortAndFilterPulseReels(posts, analytics.outlierRatioByShortcode, 'outlier', true);
  assert.deepEqual(
    winners.map((p) => p.shortcode),
    ['R1']
  );
  const byViews = sortAndFilterPulseReels(posts, analytics.outlierRatioByShortcode, 'views', false);
  assert.deepEqual(
    byViews.map((p) => p.shortcode),
    ['R1', 'R2', 'R4', 'R3']
  );
});

test('computePulseSignals safely omits median and outlier multipliers when fewer than 3 posts have views', () => {
  const sparse = [
    makePost({ shortcode: 'S1', url: 'https://www.instagram.com/reel/S1/', viewCount: 2500 }),
    makePost({ shortcode: 'S2', url: 'https://www.instagram.com/reel/S2/', viewCount: 1800 }),
  ];
  const analytics = computePulseSignals(sparse, 5000);
  assert.equal(analytics.medianViews, null);
  assert.equal(analytics.outlierRatioByShortcode['S1'], null);
  assert.equal(analytics.winnerReel?.shortcode, 'S1');
});

test('buildPulseReelGlobalItem proxies Instagram CDN thumbnails cleanly and buildConsolidatedNextMoves interleaves actions', () => {
  const post = makePost({
    shortcode: 'PROXY1',
    url: 'https://www.instagram.com/reel/PROXY1/',
    thumbnailUrl: 'https://scontent-lax3-1.cdninstagram.com/v/t51.2885-15/cover.jpg',
  });
  const globalReel = buildPulseReelGlobalItem(post, '@studio_test', 2.1);
  assert.equal(globalReel.creator_handle, 'studio_test');
  assert.equal(globalReel.outlier_score, 2.1);
  assert.ok(globalReel.thumb_proxy_url?.startsWith('/api/media/image-proxy?url='));

  const moves = buildConsolidatedNextMoves(
    {
      executiveSummary: 'Summary',
      weeklyPatterns: [],
      boardSuggestions: [
        { id: 'b1', title: 'Concept 1', targetGroup: 'Hooks', hook: 'H1', content: 'C1', whyItWorks: 'W1', highlights: [] },
        { id: 'b2', title: 'Concept 2', targetGroup: 'Ideas', hook: 'H2', content: 'C2', whyItWorks: 'W2', highlights: [] },
      ],
      reminders: [
        { id: 'r1', dateKey: '2026-12-14', title: 'Film B-roll', notes: 'Shoot 3 angles', category: 'film', priority: 'important' },
      ],
    },
    new Set(['r1']),
    new Set()
  );
  assert.equal(moves.length, 3);
  assert.deepEqual(
    moves.map((m) => m.kind),
    ['board', 'schedule', 'board']
  );
  assert.equal(moves[1].done, true);
});
