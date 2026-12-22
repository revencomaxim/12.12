import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDnaRadarPlan,
  clearDnaRadarPlanCacheForTests,
  clearRadarFeedRankerCachesForTests,
  clearRadarScoutStateForTests,
  clearRadarSeenMemoryForTests,
  clearRadarTasteCachesForTests,
  filterAndNormalizeScoutedReel,
  queryIndexedRadarCandidates,
  sanitizeReelForClient,
  serveVideoRadarV2Feed,
  V2_DB_FETCH_LIMIT,
  type RadarScoutReelRow,
} from '../src/services/radar/index.ts';
import {
  DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS,
  mergeReelRow,
  resolveEffectiveOutlierScore,
} from '../src/services/reelsDatabaseService.ts';
import { persistChannelPulseToVault } from './channelPulseSyncService.ts';
import {
  createInitialAutoScrollGuardState,
  resolveAfterLoadMoreOutcome,
} from '../src/utils/videoRadarScrollGuard.ts';

function resetRadarState(): void {
  clearDnaRadarPlanCacheForTests();
  clearRadarFeedRankerCachesForTests();
  clearRadarScoutStateForTests();
  clearRadarSeenMemoryForTests();
  clearRadarTasteCachesForTests();
}

function makeTalkingHeadRow(index: number, overrides: Partial<RadarScoutReelRow> = {}): RadarScoutReelRow {
  return {
    shortcode: `TH_${String(index).padStart(4, '0')}`,
    permalink: `https://www.instagram.com/reel/TH_${String(index).padStart(4, '0')}/`,
    creator_handle: `creator_th_${index}`,
    title: `Camera Talking Head Breakdown #${index}`,
    caption: `Here is how I talk directly to camera about content creation strategy #${index}`,
    thumb_r2_url: `https://cdn.example.com/th_${index}.webp`,
    thumb_source_url: null,
    video_r2_url: null,
    video_cached: false,
    media_unavailable: false,
    views: 48_100 + index * 1_000,
    likes: 2_600 + index * 50,
    comments: 110 + index * 3,
    outlier_score: 2.1,
    outlier_basis: 'creator',
    source_type: 'channel_sync',
    engagement_rate: 5.6,
    posted_at: new Date(Date.now() - ((index % 14) + 1) * 86_400_000).toISOString(),
    niche_tags: ['filmmaking', 'storytelling', 'editing'],
    niche_clusters: ['filmmaking', 'storytelling', 'editing'],
    trend_keywords: ['hooks', 'storytelling', 'editing', 'filmmaking'],
    search_tags: ['rel:88', 'presenter:any', 'ch:open_discovery'],
    video_format: 'talking_head',
    video_format_secondary: null,
    format_source: 'ai_vision',
    format_confidence: 0.94,
    verified_niche: 'filmmaking',
    niche_confidence: 0.92,
    language: 'en',
    is_low_craft: false,
    is_shock_or_graphic: false,
    last_stats_refresh_at: new Date().toISOString(),
    vault_saved: false,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

test('1. queryIndexedRadarCandidates pushes video_format, views, posted_at, minOutlier, minEngagement into SQL BEFORE limit/range', async () => {
  resetRadarState();
  const callLog: Array<{ method: string; args: unknown[] }> = [];
  const sampleRows = [makeTalkingHeadRow(1), makeTalkingHeadRow(2)];

  const makeRecorderQuery = () => {
    const q: Record<string, unknown> = {
      select: (...args: unknown[]) => {
        callLog.push({ method: 'select', args });
        return q;
      },
      overlaps: (...args: unknown[]) => {
        callLog.push({ method: 'overlaps', args });
        return q;
      },
      in: (...args: unknown[]) => {
        callLog.push({ method: 'in', args });
        return q;
      },
      or: (...args: unknown[]) => {
        callLog.push({ method: 'or', args });
        return q;
      },
      not: (...args: unknown[]) => {
        callLog.push({ method: 'not', args });
        return q;
      },
      eq: (...args: unknown[]) => {
        callLog.push({ method: 'eq', args });
        return q;
      },
      gte: (...args: unknown[]) => {
        callLog.push({ method: 'gte', args });
        return q;
      },
      order: (...args: unknown[]) => {
        callLog.push({ method: 'order', args });
        return q;
      },
      limit: async (...args: unknown[]) => {
        callLog.push({ method: 'limit', args });
        return { data: sampleRows, error: null };
      },
      range: async (...args: unknown[]) => {
        callLog.push({ method: 'range', args });
        return { data: sampleRows, error: null };
      },
    };
    return q;
  };

  const mockSupabase = {
    from: () => makeRecorderQuery(),
  } as unknown as SupabaseClient;

  const res = await queryIndexedRadarCandidates({
    supabase: mockSupabase,
    targetClusters: ['filmmaking', 'storytelling'],
    scope: 'my_niche',
    languageCode: 'en',
    targetLanguageLabel: 'English',
    formatFilter: 'talking_head',
    minViews: 25_000,
    minOutlier: 1.5,
    minEngagement: 3.0,
    postedWithinDays: 30,
    limit: 350,
    offset: 0,
  });

  assert.equal(res.sourceAttempt, 'niche_clusters');
  assert.equal(res.candidates.length, 2);

  const limitIdx = callLog.findIndex((c) => c.method === 'limit');
  const eqFormatIdx = callLog.findIndex(
    (c) => c.method === 'eq' && c.args[0] === 'video_format' && c.args[1] === 'talking_head'
  );
  const gteViewsIdx = callLog.findIndex(
    (c) => c.method === 'gte' && c.args[0] === 'views' && c.args[1] === 25_000
  );
  const gteOutlierIdx = callLog.findIndex(
    (c) => c.method === 'gte' && c.args[0] === 'outlier_score' && c.args[1] === 1.5
  );
  const gteEngIdx = callLog.findIndex(
    (c) => c.method === 'gte' && c.args[0] === 'engagement_rate' && c.args[1] === 3.0
  );
  const gtePostedIdx = callLog.findIndex(
    (c) => c.method === 'gte' && c.args[0] === 'posted_at'
  );

  assert.ok(limitIdx > 0, 'limit() must be called');
  assert.ok(eqFormatIdx >= 0 && eqFormatIdx < limitIdx, 'eq(video_format) must execute BEFORE limit()');
  assert.ok(gteViewsIdx >= 0 && gteViewsIdx < limitIdx, 'gte(views, 25000) must execute BEFORE limit()');
  assert.ok(gteOutlierIdx >= 0 && gteOutlierIdx < limitIdx, 'gte(outlier_score, 1.5) must execute BEFORE limit()');
  assert.ok(gteEngIdx >= 0 && gteEngIdx < limitIdx, 'gte(engagement_rate, 3.0) must execute BEFORE limit()');
  assert.ok(gtePostedIdx >= 0 && gtePostedIdx < limitIdx, 'gte(posted_at) must execute BEFORE limit()');
});

test('2. Multi-slice fill advances from Slice 0 (only 4 unseen) into Slice 1 to deliver full 12-reel filtered batch', async () => {
  resetRadarState();

  // Slice 0 returns 350 rows: first 346 already seen by user, last 4 unseen.
  const slice0Rows = Array.from({ length: V2_DB_FETCH_LIMIT }, (_, i) => makeTalkingHeadRow(i + 1));
  const seenIds = slice0Rows.slice(0, V2_DB_FETCH_LIMIT - 4).map((r) => r.shortcode);
  // Slice 1 (offset 350) returns 14 additional unseen talking_head >= 25K rows.
  const slice1Rows = Array.from({ length: 14 }, (_, i) => makeTalkingHeadRow(1000 + i));
  const requestedRanges: Array<[number, number]> = [];

  const makeQuery = () => {
    const q: Record<string, unknown> = {
      select: () => q,
      overlaps: () => q,
      in: () => q,
      or: () => q,
      not: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      limit: async () => ({ data: slice0Rows, error: null }),
      range: async (from: number, to: number) => {
        requestedRanges.push([from, to]);
        if (from === V2_DB_FETCH_LIMIT) {
          return { data: slice1Rows, error: null };
        }
        return { data: [], error: null };
      },
      upsert: async () => ({ data: null, error: null }),
    };
    return q;
  };

  const mockSupabase = {
    from: (table: string) => {
      if (table === 'global_reels') return makeQuery();
      return {
        select: () => ({
          eq: () => ({
            order: () => ({ limit: async () => ({ data: [], error: null }) }),
            limit: async () => ({ data: [], error: null }),
          }),
          limit: async () => ({ data: [], error: null }),
        }),
        upsert: async () => ({ data: null, error: null }),
      };
    },
  } as unknown as SupabaseClient;

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_multislice',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking & Storytelling',
      formatFilter: 'talking_head',
      minViews: 25_000,
      batchSize: 12,
      page: 1,
      excludeIds: seenIds,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
    }
  );

  assert.ok(
    requestedRanges.some(([from]) => from === V2_DB_FETCH_LIMIT),
    'Ranker must automatically scan Slice 1 (offset 350) when Slice 0 yields only 4 unseen reels'
  );
  assert.equal(result.reels.length, 12, 'Must fill full 12-reel batch across Slice 0 + Slice 1');
  assert.equal(result.hasMore, true, 'Must return hasMore=true while 6 unseen reels remain in buffer');
  assert.ok(result.unseenRemaining >= 6, `Expected >= 6 unseen remaining, got ${result.unseenRemaining}`);
  for (const reel of result.reels) {
    assert.equal(reel.video_format, 'talking_head');
    assert.ok((reel.views || 0) >= 25_000);
  }
});

test('3. Filtered DB exhausted at 4 matching reels returns honest hasMore=false (no infinite-scroll deadlock)', async () => {
  resetRadarState();

  const fourMatchingRows = Array.from({ length: 4 }, (_, i) => makeTalkingHeadRow(2000 + i));

  const makeQuery = () => {
    let isVerifiedNicheQuery = false;
    const q: Record<string, unknown> = {
      select: () => q,
      overlaps: () => q,
      in: (col: string) => {
        if (col === 'verified_niche') isVerifiedNicheQuery = true;
        return q;
      },
      or: () => q,
      not: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      limit: async () => ({
        data: isVerifiedNicheQuery ? [] : fourMatchingRows,
        error: null,
      }),
      range: async () => ({ data: [], error: null }),
      upsert: async () => ({ data: null, error: null }),
    };
    return q;
  };

  const mockSupabase = {
    from: (table: string) => {
      if (table === 'global_reels') return makeQuery();
      return {
        select: () => ({
          eq: () => ({
            order: () => ({ limit: async () => ({ data: [], error: null }) }),
            limit: async () => ({ data: [], error: null }),
          }),
          limit: async () => ({ data: [], error: null }),
        }),
        upsert: async () => ({ data: null, error: null }),
      };
    },
  } as unknown as SupabaseClient;

  const result = await serveVideoRadarV2Feed(
    {
      userId: 'paid_user_exhausted_filter',
      profileId: 'default',
      scope: 'my_niche',
      primaryNiche: 'Cinematic Filmmaking & Storytelling',
      formatFilter: 'talking_head',
      minViews: 25_000,
      batchSize: 12,
      page: 1,
      allowLiveScout: false,
      allowColdStartScout: false,
    },
    {
      supabase: mockSupabase,
      skipFormatBackfill: true,
      skipNicheBackfill: true,
      skipR2Mirror: true,
    }
  );

  assert.equal(result.reels.length, 4);
  assert.equal(result.unseenRemaining, 0);
  assert.equal(result.scoutingInProgress, false);
  assert.equal(
    result.hasMore,
    false,
    'Exhausted strict-filtered DB pool (4 reels, 0 remaining, no live scout) MUST honestly return hasMore=false'
  );

  // Confirm scroll guard transitions cleanly to paused + Pull Fresh available
  const outcome = resolveAfterLoadMoreOutcome({
    prev: createInitialAutoScrollGuardState(),
    netNewAddedCount: 4,
    scoutingInProgress: false,
    hasMore: result.hasMore,
    manualTrigger: false,
  });
  assert.equal(outcome.next.autoScrollPaused, true);
  assert.equal(outcome.next.showPullFreshButton, true);
  assert.ok(outcome.next.caughtUpMessage && outcome.next.caughtUpMessage.length > 0);
});

test('4. Freshly ingested ShortVidAPI/Herascrape reel (48.1K views, no creator history) gets non-null numeric outlier_score across ingest, merge, Channel Pulse, and read paths', async () => {
  resetRadarState();
  const expectedBaselineScore = Number((48_100 / DEFAULT_OUTLIER_NICHE_BASELINE_VIEWS).toFixed(1));
  assert.equal(expectedBaselineScore, 1.9);

  // 4a. Helper directly
  assert.equal(resolveEffectiveOutlierScore(48_100, null), 1.9);
  assert.equal(resolveEffectiveOutlierScore(48_100, 0), 1.9);
  assert.equal(resolveEffectiveOutlierScore(48_100, 3.4), 3.4);
  assert.equal(resolveEffectiveOutlierScore(0, null), null);

  // 4b. radarScoutWorker normalization (ShortVidAPI/Herascrape payload without prior creator median)
  const plan = buildDnaRadarPlan({
    primaryNiche: 'Content Creation & Storytelling',
    targetLanguage: 'English',
  });
  const nowIso = new Date().toISOString();
  const normalized = filterAndNormalizeScoutedReel({
    parsed: {
      shortcode: 'FRESH_SV_48K',
      permalink: 'https://www.instagram.com/reel/FRESH_SV_48K/',
      creatorHandle: 'brand_new_creator',
      creatorFullName: 'Brand New Creator',
      creatorAvatarUrl: '',
      title: 'Talking head hook breakdown for short-form retention',
      caption: 'Talking head hook breakdown for short-form retention and storytelling',
      thumbSourceUrl: 'https://cdn.example.com/fresh_sv.jpg',
      videoSourceUrl: 'https://cdn.example.com/fresh_sv.mp4',
      views: 48_100,
      likes: 2_400,
      comments: 95,
      engagementRate: 5.19,
      postedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      audioId: null,
      audioTitle: null,
      audioArtist: null,
      isOriginalAudio: true,
      durationSec: 34,
    },
    plan,
    clusters: ['content_creation', 'storytelling'],
    scoutChannel: 'open_discovery',
    creatorMedianViews: 0,
    nowIso,
  });
  assert.equal(normalized.accepted, true, 'Valid 48.1K English reel must pass scout normalization');
  if (normalized.accepted) {
    assert.equal(normalized.row.outlier_score, 1.9);
  }

  // 4c. mergeReelRow protects positive outlier and fills missing outlier when views > 0
  const mergedNew = mergeReelRow(null, {
    shortcode: 'FRESH_SV_48K',
    creator_handle: 'brand_new_creator',
    views: 48_100,
    likes: 2_400,
    comments: 95,
    outlier_score: null,
  });
  assert.equal(mergedNew.outlier_score, 1.9);

  const mergedExistingPreserved = mergeReelRow(
    { ...mergedNew, outlier_score: 4.2 },
    { shortcode: 'FRESH_SV_48K', views: 50_000, outlier_score: null }
  );
  assert.equal(
    mergedExistingPreserved.outlier_score,
    4.2,
    'mergeReelRow must never overwrite an existing positive outlier_score with null'
  );

  // 4d. Read-time sanitizeReelForClient fills legacy null outlier_score rows
  const sanitized = sanitizeReelForClient(
    makeTalkingHeadRow(99, { views: 48_100, outlier_score: null, outlier_basis: null })
  );
  assert.equal(sanitized.outlier_score, 1.9);
  assert.equal(sanitized.outlier_basis, 'niche');

  // 4e. Channel Pulse vault persistence for brand-new creator with single 48.1K reel & no prior median
  let savedOutlierScores: Array<number | null | undefined> = [];
  const mockPulseSupabase = {
    from: (table: string) => {
      if (table === 'global_reels') {
        const q: Record<string, unknown> = {
          select: () => q,
          in: async () => ({ data: [], error: null }),
          upsert: async (rows: Array<{ outlier_score?: number | null }>) => {
            savedOutlierScores = rows.map((r) => r.outlier_score);
            return { data: rows, error: null };
          },
        };
        return q;
      }
      const q: Record<string, unknown> = {
        select: () => q,
        in: async () => ({ data: [], error: null }),
        upsert: async (rows: unknown) => ({ data: rows, error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;

  await persistChannelPulseToVault({
    supabase: mockPulseSupabase,
    skipR2Mirror: true,
    result: {
      username: 'brand_new_creator',
      fullName: 'Brand New Creator',
      profileUrl: 'https://www.instagram.com/brand_new_creator/',
      followersCount: 15_000,
      postsCount: 12,
      rawProfilePicUrl: '',
      isPrivate: false,
      fetchedAt: nowIso,
      partialWarnings: [],
      sourcesSucceeded: ['profile', 'reels'],
      recentPosts: [
        {
          shortcode: 'CP_NEW_48K',
          url: 'https://www.instagram.com/reel/CP_NEW_48K/',
          title: 'Fresh 48.1K Reel',
          caption: 'Fresh 48.1K talking head reel',
          isVideo: true,
          viewCount: 48_100,
          viewSource: 'scrapecreators_api',
          likeCount: 2_300,
          commentCount: 84,
          durationLabel: '0:34',
          takenAt: Math.floor((Date.now() - 86_400_000) / 1000),
          publishedLabel: '1d ago',
          rawThumbnailUrl: '',
          rawVideoUrl: '',
          sourceHits: ['reels'],
        },
      ],
    },
  });

  assert.equal(savedOutlierScores.length, 1);
  assert.ok(
    typeof savedOutlierScores[0] === 'number' && savedOutlierScores[0] > 0,
    `Expected numeric outlier_score > 0 for Channel Pulse reel, got ${savedOutlierScores[0]}`
  );
});
