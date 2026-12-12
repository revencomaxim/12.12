import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIGHTDATA_DATASET_POST,
  BRIGHTDATA_DATASET_PROFILE,
  BRIGHTDATA_DATASET_REEL,
  DEFAULT_IG_METRICS_CACHE_TTL_MS,
  applyEnrichmentResultPreservingValidViews,
  computeNextRefreshIso,
  extractInstagramShortcode,
  extractViewsFromMediaObject,
  isAllowedInstagramHost,
  isInstagramMetricCacheFresh,
  mergeIngestedVideoRecord,
  parseBrightDataInstagramPostItem,
  parseBrightDataInstagramProfileItem,
  parseBrightDataResponseItems,
  parseEnrichedInstagramViews,
  resolveAccurateInstagramPostTimestamp,
  resolveBrightDataInstagramTarget,
  shortcodeToInstagramMediaId,
  shortcodeToInstagramTakenAt,
  type InstagramEnrichedVideoRecord,
} from './instagramEnrichmentPipeline';
import {
  createDefaultInstagramPulseState,
  mergeCachedEnrichedMetrics,
  mergeDailyPulseResult,
  type InstagramDailySnapshot,
  type InstagramPulseAnalysis,
} from './instagramPulseUtils';

test('extractInstagramShortcode parses /reel/, /reels/, /p/, and bare shortcodes cleanly', () => {
  assert.deepEqual(
    extractInstagramShortcode('https://www.instagram.com/reel/DgmcXF4OAJC/?igsh=abc'),
    {
      kind: 'reel',
      shortcode: 'DgmcXF4OAJC',
      canonicalUrl: 'https://www.instagram.com/reel/DgmcXF4OAJC/',
    }
  );
  assert.deepEqual(
    extractInstagramShortcode('https://www.instagram.com/reels/DgcAWKtopTl/'),
    {
      kind: 'reel',
      shortcode: 'DgcAWKtopTl',
      canonicalUrl: 'https://www.instagram.com/reel/DgcAWKtopTl/',
    }
  );
  assert.equal(
    extractInstagramShortcode('https://instagram.com/revenco.film/reel/DgcAWKtopTl/')?.shortcode,
    'DgcAWKtopTl'
  );
  assert.deepEqual(
    extractInstagramShortcode('https://www.instagram.com/p/DgcR3rKCESV/'),
    {
      kind: 'p',
      shortcode: 'DgcR3rKCESV',
      canonicalUrl: 'https://www.instagram.com/p/DgcR3rKCESV/',
    }
  );
  assert.equal(extractInstagramShortcode('DgZYCi-oFwn')?.shortcode, 'DgZYCi-oFwn');
  assert.equal(extractInstagramShortcode('https://www.instagram.com/revenco.film/reels/'), null);
});

test('resolveBrightDataInstagramTarget maps Reels, Posts, and Profiles to exact Bright Data Dataset IDs and blocks SSRF hosts', () => {
  assert.equal(isAllowedInstagramHost('www.instagram.com'), true);
  assert.equal(isAllowedInstagramHost('evil-instagram.com'), false);
  assert.equal(
    resolveBrightDataInstagramTarget('https://evil-instagram.com/reel/DgmcXF4OAJC/'),
    null
  );

  assert.deepEqual(
    resolveBrightDataInstagramTarget('https://www.instagram.com/revenco.film/reel/DgmcXF4OAJC/?utm_source=ig'),
    {
      kind: 'reel',
      datasetId: BRIGHTDATA_DATASET_REEL,
      canonicalUrl: 'https://www.instagram.com/reel/DgmcXF4OAJC/',
      shortcode: 'DgmcXF4OAJC',
    }
  );
  assert.equal(BRIGHTDATA_DATASET_REEL, 'gd_lyclm20il4r5helnj');

  assert.deepEqual(
    resolveBrightDataInstagramTarget('https://www.instagram.com/p/DgcR3rKCESV/'),
    {
      kind: 'p',
      datasetId: BRIGHTDATA_DATASET_POST,
      canonicalUrl: 'https://www.instagram.com/p/DgcR3rKCESV/',
      shortcode: 'DgcR3rKCESV',
    }
  );
  assert.equal(BRIGHTDATA_DATASET_POST, 'gd_lk5ns7kz21pck8jpis');

  assert.deepEqual(
    resolveBrightDataInstagramTarget('https://www.instagram.com/revenco.film/reels/'),
    {
      kind: 'profile',
      datasetId: BRIGHTDATA_DATASET_PROFILE,
      canonicalUrl: 'https://www.instagram.com/revenco.film/',
      username: 'revenco.film',
    }
  );
  assert.deepEqual(resolveBrightDataInstagramTarget('@revenco.film'), {
    kind: 'profile',
    datasetId: BRIGHTDATA_DATASET_PROFILE,
    canonicalUrl: 'https://www.instagram.com/revenco.film/',
    username: 'revenco.film',
  });
  assert.equal(BRIGHTDATA_DATASET_PROFILE, 'gd_l1vikfch901nx3by4');
});

test('shortcodeToInstagramMediaId decodes Instagram shortcodes to exact 64-bit PKs', () => {
  assert.equal(shortcodeToInstagramMediaId('DgmcXF4OAJC'), '4046046047401148994');
  assert.equal(shortcodeToInstagramMediaId(''), null);
});

test('extractViewsFromMediaObject and parseEnrichedInstagramViews enforce exact fallback chain: video_play_count -> views -> play_count -> video_view_count -> null', () => {
  // 1. Primary: video_play_count
  assert.equal(
    extractViewsFromMediaObject({
      is_video: true,
      video_play_count: 2185,
      views: 2150,
      play_count: 2100,
      video_view_count: 1900,
    }),
    2185
  );

  // 2. Second: views
  assert.equal(
    extractViewsFromMediaObject({
      is_video: true,
      video_play_count: null,
      views: 4820,
      play_count: 3420,
      video_view_count: 2900,
    }),
    4820
  );

  // 3. Third: play_count
  assert.equal(
    extractViewsFromMediaObject({
      is_video: true,
      video_play_count: null,
      views: 0,
      play_count: 3420,
      video_view_count: 2900,
    }),
    3420
  );

  // 4. Fourth: video_view_count
  assert.equal(
    extractViewsFromMediaObject({
      is_video: true,
      video_play_count: 0,
      views: null,
      play_count: null,
      video_view_count: 1450,
    }),
    1450
  );

  // 5. Fallback to null when none present or zero (never returns 0; ignores legacy view_count)
  assert.equal(
    parseEnrichedInstagramViews({
      video_play_count: 0,
      views: null,
      play_count: null,
      video_view_count: null,
      view_count: 980,
    }),
    null
  );

  // 6. Carousel / Sidecar / Photo posts MUST return null
  assert.equal(
    parseEnrichedInstagramViews({
      content_type: 'carousel',
      is_video: false,
      views: 900,
    }),
    null
  );
});

test('parseBrightDataResponseItems, parseBrightDataInstagramPostItem, and parseBrightDataInstagramProfileItem map all Bright Data fields cleanly', () => {
  const ndjson = [
    JSON.stringify({
      url: 'https://www.instagram.com/reel/DgmcXF4OAJC/',
      shortcode: 'DgmcXF4OAJC',
      user_posted: 'revenco.film',
      description: 'Why I always film myself filming #cinematography',
      video_play_count: 12450,
      likes: 184,
      num_comments: 19,
      video_url: 'https://scontent.cdninstagram.com/v/t16/reel.mp4',
      thumbnail: 'https://scontent.cdninstagram.com/v/t51/thumb.jpg',
      date_posted: '2026-12-05T14:30:00.000Z',
      length: 34,
    }),
    JSON.stringify({
      url: 'https://www.instagram.com/reel/FAILED123/',
      error: 'Post is private',
      error_code: 'dead_page',
    }),
  ].join('\n');

  const rawItems = parseBrightDataResponseItems(ndjson);
  assert.equal(rawItems.length, 2);

  const parsedPost = parseBrightDataInstagramPostItem(rawItems[0]);
  assert.ok(parsedPost);
  assert.equal(parsedPost.shortcode, 'DgmcXF4OAJC');
  assert.equal(parsedPost.views, 12450);
  assert.equal(parsedPost.likeCount, 184);
  assert.equal(parsedPost.commentCount, 19);
  assert.equal(parsedPost.username, 'revenco.film');
  assert.equal(parsedPost.videoUrl, 'https://scontent.cdninstagram.com/v/t16/reel.mp4');
  assert.equal(parsedPost.thumbnailUrl, 'https://scontent.cdninstagram.com/v/t51/thumb.jpg');
  assert.equal(parsedPost.durationSec, 34);
  assert.match(parsedPost.caption, /Why I always film myself filming/);
  assert.ok(parsedPost.takenAt && parsedPost.takenAt > 1700000000);

  // Bright Data error item must return null instead of zeroed stats
  assert.equal(parseBrightDataInstagramPostItem(rawItems[1]), null);

  const parsedProfile = parseBrightDataInstagramProfileItem({
    account: 'revenco.film',
    full_name: 'Revenco Film',
    followers: 1750,
    posts_count: 91,
    profile_image_link: 'https://scontent.cdninstagram.com/avatar.jpg',
    posts: [
      {
        url: 'https://www.instagram.com/reel/DgcAWKtopTl/',
        shortcode: 'DgcAWKtopTl',
        views: 2185,
        likes: 64,
        comments_count: 7,
        caption: 'Day 23/30: S-Log3 dynamic range',
        thumbnail: 'https://scontent.cdninstagram.com/cover.jpg',
        video_url: 'https://scontent.cdninstagram.com/reel2.mp4',
        datetime: '2026-12-05T10:00:00.000Z',
      },
    ],
  });
  assert.ok(parsedProfile);
  assert.equal(parsedProfile.username, 'revenco.film');
  assert.equal(parsedProfile.followersCount, 1750);
  assert.equal(parsedProfile.recentPosts.length, 1);
  assert.equal(parsedProfile.recentPosts[0].views, 2185);
  assert.equal(parsedProfile.recentPosts[0].likeCount, 64);
});

test('24-hour Bright Data cooldown and non-overwrite protection preserve valid views if a later refresh fails', () => {
  assert.equal(DEFAULT_IG_METRICS_CACHE_TTL_MS, 24 * 60 * 60 * 1000);

  const fetchedMs = Date.parse('2026-12-06T00:00:00.000Z');
  const fetchedAt = new Date(fetchedMs).toISOString();
  const nextRefreshAt = computeNextRefreshIso(fetchedMs, DEFAULT_IG_METRICS_CACHE_TTL_MS);

  const existing: InstagramEnrichedVideoRecord = {
    shortcode: 'DgcAWKtopTl',
    kind: 'reel',
    username: 'revenco.film',
    url: 'https://www.instagram.com/reel/DgcAWKtopTl/',
    mediaId: null,
    isVideo: true,
    title: 'Day 23/30 S-Log3',
    caption: 'Day 23/30 S-Log3',
    likeCount: 24,
    commentCount: 2,
    durationLabel: '0:29',
    takenAt: 1764900000,
    publishedLabel: 'Dec 5',
    thumbnailUrl: '',
    videoUrl: '',
    views: 2185,
    viewSource: 'brightdata_api',
    views_updated_at: fetchedAt,
    viewsFetchedAt: fetchedAt,
    lastBrightDataAttemptAt: fetchedAt,
    nextRefreshAt,
    enrichmentStatus: 'enriched',
    ingestedAt: fetchedAt,
    updatedAt: fetchedAt,
  };

  // Fresh after 23 hours, stale after 25 hours
  assert.equal(
    isInstagramMetricCacheFresh(existing, Date.parse('2026-12-06T23:00:00.000Z')),
    true
  );
  assert.equal(
    isInstagramMetricCacheFresh(existing, Date.parse('2026-12-07T01:00:00.000Z')),
    false
  );

  // Credit protection: even if Bright Data returned `views: null`, `lastBrightDataAttemptAt` blocks re-scraping for 24h!
  const attemptedNull: InstagramEnrichedVideoRecord = {
    ...existing,
    views: null,
    viewSource: null,
    enrichmentStatus: 'unavailable',
  };
  assert.equal(
    isInstagramMetricCacheFresh(attemptedNull, Date.parse('2026-12-06T00:05:00.000Z')),
    true
  );
  // Explicit Sync button (`allowRetryIfViewsNull: true`): blocks rapid <60s double-clicks, allows retry after 60s when views are still null,
  // while continuing to protect already-valid (>0) views for the full 24h window.
  assert.equal(
    isInstagramMetricCacheFresh(attemptedNull, Date.parse('2026-12-06T00:00:30.000Z'), DEFAULT_IG_METRICS_CACHE_TTL_MS, {
      allowRetryIfViewsNull: true,
    }),
    true
  );
  assert.equal(
    isInstagramMetricCacheFresh(attemptedNull, Date.parse('2026-12-06T00:02:00.000Z'), DEFAULT_IG_METRICS_CACHE_TTL_MS, {
      allowRetryIfViewsNull: true,
    }),
    false
  );
  assert.equal(
    isInstagramMetricCacheFresh(existing, Date.parse('2026-12-06T05:00:00.000Z'), DEFAULT_IG_METRICS_CACHE_TTL_MS, {
      allowRetryIfViewsNull: true,
    }),
    true
  );

  // Pre-Bright-Data records without `lastBrightDataAttemptAt` and without views remain eligible for first Bright Data sync
  const legacyPreBrightData: InstagramEnrichedVideoRecord = {
    ...existing,
    views: null,
    viewSource: null,
    views_updated_at: null,
    viewsFetchedAt: null,
    lastBrightDataAttemptAt: null,
    nextRefreshAt: null,
    enrichmentStatus: 'unavailable',
  };
  assert.equal(
    isInstagramMetricCacheFresh(legacyPreBrightData, Date.parse('2026-12-06T00:05:00.000Z')),
    false
  );

  // Re-ingesting the same shortcode keeps existing cached views & timestamps
  const merged = mergeIngestedVideoRecord(
    {
      shortcode: 'DgcAWKtopTl',
      url: 'https://www.instagram.com/reel/DgcAWKtopTl/',
      username: 'revenco.film',
      title: 'Day 23/30 S-Log3',
    },
    existing
  );
  assert.ok(merged);
  assert.equal(merged.views, 2185);
  assert.equal(merged.views_updated_at, fetchedAt);

  // CRITICAL: If a later refresh fails (returns null or 0), NEVER overwrite valid cached views!
  const afterFailedRefresh = applyEnrichmentResultPreservingValidViews(
    existing,
    { views: null },
    Date.parse('2026-12-07T02:00:00.000Z')
  );
  assert.equal(afterFailedRefresh.views, 2185);
  assert.equal(afterFailedRefresh.viewSource, 'brightdata_api');
  assert.equal(afterFailedRefresh.enrichmentStatus, 'enriched');

  // When a later refresh succeeds with updated views, update views & views_updated_at
  const afterSuccessRefresh = applyEnrichmentResultPreservingValidViews(
    existing,
    { views: 2490 },
    Date.parse('2026-12-07T02:05:00.000Z')
  );
  assert.equal(afterSuccessRefresh.views, 2490);
  assert.equal(afterSuccessRefresh.viewSource, 'brightdata_api');
  assert.equal(afterSuccessRefresh.views_updated_at, '2026-12-07T02:05:00.000Z');
});

test('mergeCachedEnrichedMetrics hydrates Pulse state from Bright Data API records while omitting null views', () => {
  const base = createDefaultInstagramPulseState('https://www.instagram.com/revenco.film/');
  const snap: InstagramDailySnapshot = {
    dateKey: '2026-12-06',
    syncedAt: '2026-12-06T01:00:00.000Z',
    username: 'revenco.film',
    fullName: 'Revenco Film',
    profileUrl: 'https://www.instagram.com/revenco.film/',
    profilePicUrl: '',
    followersCount: 1500,
    postsCount: 30,
    totalViews: null,
    totalLikes: 45,
    totalComments: 3,
    avgEngagementRate: 0,
    followersDelta: 0,
    totalViewsDelta: 0,
    totalLikesDelta: 0,
    recentPosts: [
      {
        shortcode: 'DgcAWKtopTl',
        url: 'https://www.instagram.com/reel/DgcAWKtopTl/',
        isVideo: true,
        title: 'Day 23/30 S-Log3',
        caption: 'Day 23/30 S-Log3',
        viewCount: null,
        viewSource: 'unavailable',
        likeCount: 24,
        commentCount: 2,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: '0:29',
        takenAt: 1764900000,
        publishedLabel: 'Dec 5',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'DgcR3rKCESV',
        url: 'https://www.instagram.com/p/DgcR3rKCESV/',
        isVideo: false,
        title: 'Photo Carousel',
        caption: 'Photo Carousel',
        viewCount: null,
        viewSource: 'unavailable',
        likeCount: 21,
        commentCount: 1,
        viewDelta: 0,
        likeDelta: 0,
        commentDelta: 0,
        durationLabel: 'Photo',
        takenAt: 1764890000,
        publishedLabel: 'Dec 4',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };
  const analysis: InstagramPulseAnalysis = {
    executiveSummary: 'Summary',
    weeklyPatterns: [],
    reminders: [],
    boardSuggestions: [],
  };

  const synced = mergeDailyPulseResult(base, snap, analysis);
  assert.equal(synced.latestSnapshot?.totalViews, null);

  const hydrated = mergeCachedEnrichedMetrics(synced, {
    DgcAWKtopTl: {
      shortcode: 'DgcAWKtopTl',
      views: 2185,
      viewSource: 'brightdata_api',
      views_updated_at: '2026-12-06T01:02:00.000Z',
      viewsFetchedAt: '2026-12-06T01:02:00.000Z',
      enrichmentStatus: 'enriched',
    },
    DgcR3rKCESV: {
      shortcode: 'DgcR3rKCESV',
      views: null,
      viewSource: null,
      views_updated_at: '2026-12-06T01:02:00.000Z',
      viewsFetchedAt: '2026-12-06T01:02:00.000Z',
      enrichmentStatus: 'unavailable',
    },
  });

  assert.equal(hydrated.latestSnapshot?.recentPosts[0].viewCount, 2185);
  assert.equal(hydrated.latestSnapshot?.recentPosts[0].viewSource, 'brightdata_api');
  // Carousel/photo remains strictly null (never coerced to 0)
  assert.equal(hydrated.latestSnapshot?.recentPosts[1].viewCount, null);
  assert.equal(hydrated.latestSnapshot?.totalViews, 2185);

  // Subsequent failed refresh returning null MUST NOT overwrite existing 2185 views
  const afterFailedPoll = mergeCachedEnrichedMetrics(hydrated, {
    DgcAWKtopTl: {
      shortcode: 'DgcAWKtopTl',
      views: null,
      viewSource: null,
      views_updated_at: '2026-12-07T02:00:00.000Z',
      viewsFetchedAt: '2026-12-07T02:00:00.000Z',
      enrichmentStatus: 'unavailable',
    },
  });
  assert.equal(afterFailedPoll.latestSnapshot?.recentPosts[0].viewCount, 2185);

  // Stale pending clearance: when server confirms pendingCount === 0, pending spinners must resolve cleanly
  const withPending: typeof synced = {
    ...synced,
    latestSnapshot: {
      ...synced.latestSnapshot!,
      recentPosts: synced.latestSnapshot!.recentPosts.map((p, idx) =>
        idx === 0 ? { ...p, enrichmentStatus: 'pending', viewCount: null } : p
      ),
    },
  };
  const clearedEmpty = mergeCachedEnrichedMetrics(withPending, {}, { clearStalePending: true });
  assert.equal(clearedEmpty.latestSnapshot?.recentPosts[0].enrichmentStatus, 'unavailable');
  assert.equal(clearedEmpty.latestSnapshot?.recentPosts[0].viewCount, null);
});

test('shortcodeToInstagramTakenAt and Bright Data timestamp extraction heal crawl-date Dec 6 poisoning on older Reels', () => {
  const refNowMs = Date.UTC(2026, 11, 7, 12, 0, 0);
  const tsLatest = shortcodeToInstagramTakenAt('Dgndn7MugQJ', refNowMs);
  const tsDec2 = shortcodeToInstagramTakenAt('DgcR3rKCESV', refNowMs);
  const tsNov30 = shortcodeToInstagramTakenAt('DgW3-dcJyxw', refNowMs);
  const tsNov24 = shortcodeToInstagramTakenAt('DgHyTINIGOc', refNowMs);

  assert.ok(tsLatest && tsDec2 && tsNov30 && tsNov24);
  assert.ok(tsLatest > tsDec2);
  assert.ok(tsDec2 > tsNov30);
  assert.ok(tsNov30 > tsNov24);
  assert.equal(new Date(tsNov24 * 1000).getUTCMonth(), 10); // November
  assert.equal(new Date(tsNov24 * 1000).getUTCDate(), 24);
  assert.equal(new Date(tsDec2 * 1000).getUTCMonth(), 11); // December
  assert.equal(new Date(tsDec2 * 1000).getUTCDate(), 2);
  assert.equal(shortcodeToInstagramTakenAt('BAD', refNowMs), null);

  // Bright Data crawl timestamp on Dec 6 must NOT override an older Reel's real posting date
  const parsedPoisoned = parseBrightDataInstagramPostItem({
    url: 'https://www.instagram.com/reel/DgHyTINIGOc/',
    shortcode: 'DgHyTINIGOc',
    timestamp: '2026-12-06T19:00:00.000Z',
    video_play_count: 1450,
    likes: 34,
  });
  assert.ok(parsedPoisoned);
  assert.ok(
    parsedPoisoned.takenAt && Math.abs(parsedPoisoned.takenAt - tsNov24) <= 60,
    `Expected Nov 24 timestamp (~${tsNov24}), got ${parsedPoisoned.takenAt}`
  );

  // Direct resolveAccurateInstagramPostTimestamp heals poisoned Dec 6 cache entry
  const healed = resolveAccurateInstagramPostTimestamp(
    'DgW3-dcJyxw',
    Math.floor(Date.UTC(2026, 11, 6, 19, 0, 0) / 1000),
    'Dec 6, 2026',
    refNowMs
  );
  assert.equal(healed.takenAt, tsNov30);
  assert.match(healed.publishedLabel, /Nov 30, 2026/);
});


