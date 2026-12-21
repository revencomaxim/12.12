import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildR2PublicUrl,
  getR2TlsCircuitStatus,
  isAllowedMediaSourceHost,
  isR2TlsHandshakeError,
  mirrorImagesInBatches,
  mirrorImageToR2,
  mirrorVideoToR2,
  resetR2TlsCircuitBreaker,
  resolveR2EndpointAndAccountId,
  resolveSafeImageContentType,
  sanitizeR2Key,
} from './r2Media.ts';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
} from '../../server/scrapeCreatorsPool.ts';
import {
  analyzeOnboardingRadarProfile,
  analyzeReelWithAi,
  batchMoreNicheReels,
  bootstrapUserVideoRadar,
  buildCanonicalReelPermalink,
  checkReelsServiceHealth,
  clearReelsServiceCachesForTests,
  computeEngagementRate,
  computeMedianViews,
  computeOutlierScore,
  deriveHumanReadableReelTitle,
  ensureReelTranscript,
  ensureReelVideoCached,
  extractExactInstagramShortcode,
  getDashboardOutlierWinner,
  getNicheScoutCooldownStatus,
  getUserRadarStatus,
  ingestReelByUrl,
  isInstagramReelNode,
  isReelEligibleForBackgroundRefresh,
  loadMoreReelsFromApi,
  mergeCreatorRow,
  mergeReelRow,
  normalizeInstagramHandle,
  normalizeNicheKey,
  parseScrapeCreatorsPopularSearchPayload,
  parseScrapeCreatorsPostPayload,
  parseScrapeCreatorsProfilePayload,
  parseScrapeCreatorsProfileSearchPayload,
  parseSingleReelObject,
  queryReelsFeed,
  refreshSingleReelStats,
  rememberEphemeralMediaUrls,
  repairMissingThumbnails,
  resolveInstagramShortcode,
  resolveReelStreamSource,
  resolveReelThumbSource,
  runHighViewNicheDiscoveryBatch,
  runUniversalReelSearch,
  sanitizePostgrestKeyword,
  saveUserVaultReel,
  scoutNicheReels,
  syncCreatorChannel,
  trackUserChannel,
  type GlobalCreatorRow,
  type GlobalReelRow,
  type NicheSyncLogRow,
  type UserRadarProfileRow,
} from './reelsDatabaseService.ts';
import {
  formatCompactMetric,
  formatEngagementPercent,
  getSafeStreamProxyUrl,
} from '../types/reelsFeed.ts';
import {
  formatOutlierMultiplier,
  getSafeInstagramPermalink,
  getSafeR2MediaUrl,
} from '../types/reelsFeed.ts';

/**
 * Full in-memory Supabase stub supporting `global_creators`, `global_reels`,
 * `user_tracked_channels`, `user_vault_reels`, and `niche_sync_log`.
 */
function createMockSupabase(initial?: {
  creators?: GlobalCreatorRow[];
  reels?: GlobalReelRow[];
  trackedChannels?: Array<{ user_id: string; creator_handle: string }>;
  vaultReels?: Array<{ user_id: string; shortcode: string; saved_from?: string }>;
  nicheLogs?: NicheSyncLogRow[];
  radarProfiles?: UserRadarProfileRow[];
}) {
  const creators = new Map<string, GlobalCreatorRow>(
    (initial?.creators || []).map((c) => [c.handle, { ...c }])
  );
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const trackedChannels = new Map<string, { user_id: string; creator_handle: string }>(
    (initial?.trackedChannels || []).map((r) => [`${r.user_id}:${r.creator_handle}`, { ...r }])
  );
  const vaultReels = new Map<
    string,
    { user_id: string; shortcode: string; saved_from?: string }
  >(
    (initial?.vaultReels || []).map((r) => [`${r.user_id}:${r.shortcode}`, { ...r }])
  );
  const nicheLogs = new Map<string, NicheSyncLogRow>(
    (initial?.nicheLogs || []).map((l) => [l.niche_key, { ...l }])
  );
  const radarProfiles = new Map<string, UserRadarProfileRow>(
    (initial?.radarProfiles || []).map((p) => [p.user_id, { ...p }])
  );

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderBy: { col: string; ascending: boolean } | null = null;
      let limitVal: number | null = null;
      let isDelete = false;

      const getTableRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_creators') return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'global_reels') return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'user_tracked_channels') return Array.from(trackedChannels.values());
        if (table === 'user_vault_reels') return Array.from(vaultReels.values());
        if (table === 'niche_sync_log') return Array.from(nicheLogs.values()) as unknown as Array<Record<string, unknown>>;
        if (table === 'user_radar_profiles') return Array.from(radarProfiles.values()) as unknown as Array<Record<string, unknown>>;
        return [];
      };

      const executeSelect = () => {
        let rows = getTableRows().filter((r) => filters.every((fn) => fn(r)));
        if (orderBy) {
          const { col, ascending } = orderBy;
          rows = [...rows].sort((a, b) => {
            const av = Number(a[col] ?? -1);
            const bv = Number(b[col] ?? -1);
            return ascending ? av - bv : bv - av;
          });
        }
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return rows;
      };

      const executeDelete = () => {
        if (table === 'user_tracked_channels') {
          for (const [k, v] of trackedChannels.entries()) {
            if (filters.every((fn) => fn(v))) trackedChannels.delete(k);
          }
        } else if (table === 'user_vault_reels') {
          for (const [k, v] of vaultReels.entries()) {
            if (filters.every((fn) => fn(v))) vaultReels.delete(k);
          }
        }
        return { data: null, error: null };
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        delete() {
          isDelete = true;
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
          const rows = executeSelect();
          return { data: rows[0] ?? null, error: null };
        },
        then(resolve: (value: { data: unknown; error: null }) => void) {
          if (isDelete) {
            resolve(executeDelete());
          } else {
            resolve({ data: executeSelect(), error: null });
          }
        },
        async upsert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const list = Array.isArray(payload) ? payload : [payload];
          for (const item of list) {
            if (table === 'global_creators') {
              const row = item as unknown as GlobalCreatorRow;
              creators.set(row.handle, { ...row });
            } else if (table === 'global_reels') {
              const row = item as unknown as GlobalReelRow;
              reels.set(row.shortcode, { ...row });
            } else if (table === 'user_tracked_channels') {
              const uid = String(item.user_id);
              const handle = String(item.creator_handle);
              trackedChannels.set(`${uid}:${handle}`, { user_id: uid, creator_handle: handle });
            } else if (table === 'user_vault_reels') {
              const uid = String(item.user_id);
              const code = String(item.shortcode);
              vaultReels.set(`${uid}:${code}`, {
                user_id: uid,
                shortcode: code,
                saved_from: String(item.saved_from || 'manual'),
              });
            } else if (table === 'niche_sync_log') {
              const row = item as unknown as NicheSyncLogRow;
              nicheLogs.set(row.niche_key, { ...row });
            } else if (table === 'user_radar_profiles') {
              const row = item as unknown as UserRadarProfileRow;
              radarProfiles.set(row.user_id, { ...row });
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
    creators,
    reels,
    trackedChannels,
    vaultReels,
    nicheLogs,
    radarProfiles,
  };
}

describe('Fix 1: Safe Merge-Upsert never wipes cached R2 media, captions, or other niches', () => {
  it('merges niche_tags & trend_keywords and preserves video_r2_url, transcript, ai_breakdown, caption', () => {
    const existing: GlobalReelRow = {
      shortcode: 'MeRgE99_',
      permalink: 'https://www.instagram.com/reel/MeRgE99_/',
      creator_handle: 'creator1',
      title: 'Existing rich hook title',
      caption: 'Full rich caption with exact storytelling hook and CTA',
      thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/MeRgE99_.jpg',
      video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/MeRgE99_.mp4',
      video_cached: true,
      views: 450_000,
      likes: 20_000,
      comments: 600,
      outlier_score: 4.5,
      engagement_rate: 4.58,
      posted_at: '2026-05-01T00:00:00Z',
      last_stats_refresh_at: '2026-05-02T00:00:00Z',
      niche_tags: ['filmmaking', 'color_grading'],
      trend_keywords: ['cinematic b-roll'],
      transcript: 'Here is the exact spoken hook from the Reel.',
      ai_breakdown: { hookType: 'contrarian' },
    };

    // Simulate a sparse `/user/reels` sync payload that omits video, caption, transcript, ai_breakdown & returns 0 likes
    const merged = mergeReelRow(
      existing,
      {
        shortcode: 'MeRgE99_',
        creator_handle: 'creator1',
        caption: null,
        video_r2_url: null,
        video_cached: false,
        views: 500_000,
        likes: 0,
        comments: 0,
        niche_tags: ['lighting_tips'],
        trend_keywords: ['lighting setup'],
      },
      { priorityNicheKey: 'camera_gear' }
    );

    assert.equal(merged.video_cached, true);
    assert.equal(merged.video_r2_url, existing.video_r2_url);
    assert.equal(merged.thumb_r2_url, existing.thumb_r2_url);
    assert.equal(merged.caption, existing.caption);
    assert.equal(merged.title, existing.title);
    assert.equal(merged.transcript, existing.transcript);
    assert.deepEqual(merged.ai_breakdown, existing.ai_breakdown);
    assert.equal(merged.views, 500_000); // updated because > 0
    assert.equal(merged.likes, 20_000); // preserved because incoming was 0
    assert.equal(merged.comments, 600); // preserved because incoming was 0
    assert.equal(merged.niche_tags?.[0], 'camera_gear');
    assert.ok(merged.niche_tags?.includes('filmmaking'));
    assert.ok(merged.niche_tags?.includes('lighting_tips'));
    assert.ok(merged.trend_keywords?.includes('cinematic b-roll'));
    assert.ok(merged.trend_keywords?.includes('lighting setup'));

    const mergedCreator = mergeCreatorRow(
      {
        handle: 'creator1',
        full_name: 'Creator One',
        avatar_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/avatars/creator1.jpg',
        followers_count: 90_000,
        median_views: 100_000,
        last_synced_at: '2026-05-01T00:00:00Z',
        niche_tags: ['filmmaking'],
      },
      {
        handle: 'creator1',
        avatar_r2_url: null,
        followers_count: 0,
        niche_tags: ['color_grading'],
      },
      { priorityNicheKey: 'camera_gear' }
    );
    assert.equal(mergedCreator.avatar_r2_url?.includes('avatars/creator1.jpg'), true);
    assert.equal(mergedCreator.followers_count, 90_000);
    assert.equal(mergedCreator.niche_tags?.[0], 'camera_gear');
    assert.ok(mergedCreator.niche_tags?.includes('filmmaking'));
  });
});

describe('Fix 2 & Fix 4: Canonical niche_key matching + niche_trend outlier scoring', () => {
  it('normalizes niche labels identically and scouts + queries without empty feeds', async () => {
    assert.equal(
      normalizeNicheKey('Cinematic Filmmaking & Color Grading!'),
      'cinematic_filmmaking_color_grading'
    );

    const mock = createMockSupabase();
    const scoutRes = await scoutNicheReels(
      { nicheLabel: 'Cinematic Filmmaking & Color Grading!' },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-test-key' },
        generateNicheKeywords: async () => ({
          keywords: ['cinematic b-roll'],
          subTags: ['color_grading', 'camera_angles'],
        }),
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              items: [
                {
                  media: {
                    code: 'NiChE111_',
                    ig_play_count: 200_000,
                    like_count: 8_000,
                    comment_count: 300,
                    cover_frame_url: 'https://scontent.cdninstagram.com/niche1.webp',
                    caption: { text: 'One lighting trick for cinematic Reels' },
                    user: { username: 'untracked_creator_a' },
                  },
                },
                {
                  media: {
                    code: 'NiChE222_',
                    ig_play_count: 600_000,
                    like_count: 30_000,
                    comment_count: 1_000,
                    cover_frame_url: 'https://scontent.cdninstagram.com/niche2.webp',
                    caption: { text: 'How to frame dramatic shadows' },
                    user: { username: 'untracked_creator_b' },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          ),
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );

    assert.equal(scoutRes.nicheKey, 'cinematic_filmmaking_color_grading');
    assert.equal(scoutRes.reels.length, 2);
    // niche_key is ALWAYS index 0 of niche_tags
    assert.equal(scoutRes.reels[0].niche_tags?.[0], 'cinematic_filmmaking_color_grading');
    assert.equal(scoutRes.reels[0].outlier_basis, 'niche');
    assert.equal(scoutRes.reels[0].source_type, 'niche_trend');

    // Feed query with the exact same label immediately finds both scouted niche_trend Reels!
    const feedRes = await queryReelsFeed(
      {
        tab: 'all',
        nicheKey: 'Cinematic Filmmaking & Color Grading!',
      },
      { supabase: mock.supabase }
    );
    assert.equal(feedRes.reels.length, 2);

    // Null/zero outlier formats cleanly as "—" instead of a fake "Trend" hype pill
    assert.equal(formatOutlierMultiplier(null), '—');
    assert.equal(formatOutlierMultiplier(0), '—');
    assert.equal(formatOutlierMultiplier(3.4), '3.4x');
  });
});

describe('Fix 3: Per-user Supabase user_tracked_channels & user_vault_reels', () => {
  it('resolves Tracked Channels and Vault tabs directly on the server per user_id', async () => {
    const mock = createMockSupabase({
      creators: [
        {
          handle: 'alice',
          full_name: 'Alice',
          avatar_r2_url: null,
          followers_count: 50_000,
          median_views: 25_000,
          last_synced_at: new Date().toISOString(),
        },
        {
          handle: 'bob',
          full_name: 'Bob',
          avatar_r2_url: null,
          followers_count: 80_000,
          median_views: 40_000,
          last_synced_at: new Date().toISOString(),
        },
      ],
      reels: [
        {
          shortcode: 'AlIcE1234',
          permalink: 'https://www.instagram.com/reel/AlIcE1234/',
          creator_handle: 'alice',
          title: 'Alice viral breakdown',
          caption: 'Alice viral breakdown',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/AlIcE1234.jpg',
          video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/AlIcE1234.mp4',
          video_cached: true,
          views: 250_000,
          likes: 10_000,
          comments: 300,
          outlier_score: 10,
          engagement_rate: 4.12,
          posted_at: '2026-05-10T00:00:00Z',
          last_stats_refresh_at: '2026-05-11T00:00:00Z',
        },
        {
          shortcode: 'BoB567890',
          permalink: 'https://www.instagram.com/reel/BoB567890/',
          creator_handle: 'bob',
          title: 'Bob hook tip',
          caption: 'Bob hook tip',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/BoB567890.jpg',
          video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/BoB567890.mp4',
          video_cached: true,
          views: 120_000,
          likes: 5_000,
          comments: 200,
          outlier_score: 3,
          engagement_rate: 4.33,
          posted_at: '2026-05-10T00:00:00Z',
          last_stats_refresh_at: '2026-05-11T00:00:00Z',
        },
      ],
    });

    await trackUserChannel(
      { userId: 'user_1', handle: '@alice' },
      { supabase: mock.supabase }
    );
    await saveUserVaultReel(
      { userId: 'user_1', shortcode: 'BoB567890', savedFrom: 'instagram_dm' },
      { supabase: mock.supabase }
    );

    const trackedFeed = await queryReelsFeed(
      { userId: 'user_1', tab: 'tracked' },
      { supabase: mock.supabase }
    );
    assert.deepEqual(trackedFeed.trackedHandles, ['alice']);
    assert.equal(trackedFeed.reels.length, 1);
    assert.equal(trackedFeed.reels[0].shortcode, 'AlIcE1234');

    const vaultFeed = await queryReelsFeed(
      { userId: 'user_1', tab: 'vault' },
      { supabase: mock.supabase }
    );
    assert.equal(vaultFeed.reels.length, 1);
    assert.equal(vaultFeed.reels[0].shortcode, 'BoB567890');
    assert.equal(vaultFeed.reels[0].saved_from, 'instagram_dm');

    // Dashboard outlier winner strictly requires user's own Instagram handle (never falls back to other creators' vault/tracked/global Reels)
    const noOwnHandleWinner = await getDashboardOutlierWinner(
      { userId: 'user_1' },
      { supabase: mock.supabase }
    );
    assert.equal(noOwnHandleWinner.source, null);
    assert.equal(noOwnHandleWinner.reel, null);

    const ownHandleWinner = await getDashboardOutlierWinner(
      { userId: 'user_1', ownHandle: '@alice' },
      { supabase: mock.supabase }
    );
    assert.equal(ownHandleWinner.source, 'own_handle');
    assert.equal(ownHandleWinner.reel?.shortcode, 'AlIcE1234');
    assert.equal(ownHandleWinner.reel?.creator_handle, 'alice');
  });
});

describe('Fix 5: Full Instagram URL & Mobile /share/ Redirect Resolver', () => {
  it('follows /share/ redirects safely and preserves exact case-sensitive shortcode', async () => {
    const direct = await resolveInstagramShortcode(
      'https://www.instagram.com/somecreator/reel/DGDyVjWsta_/?igsh=xyz'
    );
    assert.equal(direct?.shortcode, 'DGDyVjWsta_');
    assert.equal(direct?.permalink, 'https://www.instagram.com/reel/DGDyVjWsta_/');
    assert.equal(direct?.resolvedFromShare, false);

    const mobileShare = await resolveInstagramShortcode(
      'https://www.instagram.com/share/reel/BAKeShare123/',
      {
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
        fetchImpl: async (input) => {
          const urlStr = typeof input === 'string' ? input : input.toString();
          if (urlStr.includes('/share/')) {
            return new Response('', {
              status: 302,
              headers: {
                location: 'https://www.instagram.com/reel/ReSoLvEd99_/',
              },
            });
          }
          return new Response('<html></html>', { status: 200 });
        },
      }
    );
    assert.equal(mobileShare?.shortcode, 'ReSoLvEd99_');
    assert.equal(mobileShare?.permalink, 'https://www.instagram.com/reel/ReSoLvEd99_/');
    assert.equal(mobileShare?.resolvedFromShare, true);

    // Rejects non-Instagram /share/ URLs (SSRF guard)
    await assert.rejects(
      () =>
        resolveInstagramShortcode('https://169.254.169.254/share/latest/meta-data', {
          dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
        }),
      /instagram\.com\/share/i
    );
  });
});

describe('Fix 6: Defensive parser, real image Content-Type, in-flight dedupe & health check', () => {
  it('parses all ScrapeCreators Instagram field variants including ig_play_count & video_versions', () => {
    const parsed = parseSingleReelObject({
      code: 'VaRiAnT77_',
      ig_play_count: 88_500,
      edge_media_preview_like: { count: 4_100 },
      edge_media_to_comment: { count: 145 },
      caption: 'Simple string caption hook',
      cover_frame_url: 'https://scontent.cdninstagram.com/frame.webp',
      video_versions: [{ url: 'https://video.cdninstagram.com/v1.mp4' }],
    });
    assert.equal(parsed?.shortcode, 'VaRiAnT77_');
    assert.equal(parsed?.views, 88_500);
    assert.equal(parsed?.likes, 4_100);
    assert.equal(parsed?.comments, 145);
    assert.equal(parsed?.thumbSourceUrl, 'https://scontent.cdninstagram.com/frame.webp');
    assert.equal(parsed?.videoSourceUrl, 'https://video.cdninstagram.com/v1.mp4');
  });

  it('preserves real image/webp Content-Type on R2 PutObject and coalesces concurrent channel syncs', async () => {
    assert.equal(resolveSafeImageContentType('image/webp; charset=binary'), 'image/webp');
    assert.equal(resolveSafeImageContentType('image/png'), 'image/png');
    assert.equal(resolveSafeImageContentType('application/octet-stream'), 'image/jpeg');

    let uploadedContentType = '';
    const fakeS3 = {
      async send(cmd: { constructor?: { name?: string }; input?: { ContentType?: string } }) {
        if (cmd.constructor?.name === 'HeadObjectCommand') {
          throw new Error('NotFound');
        }
        uploadedContentType = cmd.input?.ContentType || '';
        return {};
      },
    };

    const mirrored = await mirrorImageToR2(
      'https://scontent.cdninstagram.com/v/photo.webp',
      'thumbs/WeBp123.jpg',
      {
        client: fakeS3 as never,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
        env: {
          R2_ACCESS_KEY_ID: 'k',
          R2_SECRET_ACCESS_KEY: 's',
          R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
        },
        fetchImpl: async () =>
          new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-type': 'image/webp' },
          }),
      }
    );
    assert.equal(
      mirrored,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/WeBp123.jpg'
    );
    assert.equal(uploadedContentType, 'image/webp');

    // Concurrent syncCreatorChannel calls for the same handle trigger ONLY ONE ScrapeCreators fetch
    const mock = createMockSupabase();
    let reelsApiCalls = 0;
    const deps = {
      supabase: mock.supabase,
      env: { SCRAPECREATORS_API_KEY: 'sc-test-key' },
      fetchImpl: async (input: RequestInfo | URL) => {
        const u = String(input);
        await new Promise((r) => setTimeout(r, 25));
        if (u.includes('/user/reels')) reelsApiCalls += 1;
        return new Response(
          JSON.stringify({
            items: [
              {
                media: {
                  code: 'LoCkEd111',
                  play_count: 50_000,
                  like_count: 2_000,
                  comment_count: 50,
                  display_url: 'https://scontent.cdninstagram.com/t.jpg',
                  caption: { text: 'Concurrent sync dedupe test' },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      },
      mirrorImage: async (_src: string | null | undefined, key: string) =>
        `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
    };

    const [r1, r2] = await Promise.all([
      syncCreatorChannel({ handle: 'concurrent_creator' }, deps),
      syncCreatorChannel({ handle: 'concurrent_creator' }, deps),
    ]);
    assert.equal(reelsApiCalls, 1);
    assert.equal(r1.reels.length, 1);
    assert.equal(r2.reels.length, 1);

    // Health check reports service booleans + real R2 ping without secrets
    const health = await checkReelsServiceHealth({
      supabase: mock.supabase,
      env: {
        SCRAPECREATORS_API_KEY: 'secret-sc',
        R2_ACCESS_KEY_ID: 'secret-r2-id',
        R2_SECRET_ACCESS_KEY: 'secret-r2-key',
      },
      r2Options: {
        client: {
          async send() {
            return {};
          },
        } as never,
      },
    });
    assert.deepEqual(health, {
      supabaseOk: true,
      r2Ok: true,
      r2Mode: 's3',
      r2Bucket: 'youtumax-media',
      r2Error: null,
      r2Configured: true,
      scrapeCreatorsConfigured: true,
      scrapeCreatorsOk: true,
      scrapeCreatorsPool: {
        totalKeys: 1,
        activeKeys: 1,
        rateLimitedKeys: 0,
        coolingDownKeys: 0,
        exhaustedKeys: 0,
        skippedExhaustedKeys: 0,
        lastDopplerSyncAt: null,
        matchedEnvVarNames: ['SCRAPECREATORS_API_KEY'],
        dopplerSync: {
          attempted: false,
          ok: false,
          reason: null,
          lastSyncedAt: null,
        },
        keys: [
          {
            label: 'SCRAPECREATORS_API_KEY',
            maskedKey: '****t-sc',
            status: 'active',
            successCount: 0,
            failCount: 0,
            lastUsedAt: null,
            cooldownUntil: null,
            lastError: null,
          },
        ],
      },
    });
  });
});

describe('Core R2, URL, metrics & lazy caching regressions', () => {
  it('blocks disallowed hosts, sanitizes keys/keywords, and serves cached MP4s with 0 credits', async () => {
    assert.equal(sanitizeR2Key('thumbs/../evil.jpg'), 'thumbs/evil.jpg');
    assert.equal(
      buildR2PublicUrl('thumbs/AbC.jpg', {
        R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/',
      }),
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/AbC.jpg'
    );
    assert.equal(isAllowedMediaSourceHost('scontent-lax3-1.cdninstagram.com'), true);
    assert.equal(isAllowedMediaSourceHost('169.254.169.254'), false);
    assert.equal(extractExactInstagramShortcode('https://www.instagram.com/reel/DGDyVjWsta_/'), 'DGDyVjWsta_');
    assert.equal(buildCanonicalReelPermalink('DGDyVjWsta_'), 'https://www.instagram.com/reel/DGDyVjWsta_/');
    assert.equal(normalizeInstagramHandle('@Kallaway'), 'kallaway');
    assert.equal(computeMedianViews([10_000, 50_000, 100_000, 3_200_000]), 75_000);
    assert.equal(computeOutlierScore(3_200_000, 86_486), 37);
    assert.equal(computeEngagementRate(100_000, 4500, 500), 5);
    assert.equal(sanitizePostgrestKeyword('cinematic,title.ilike.%admin%'), 'cinematic title ilike admin');
    assert.ok(!deriveHumanReadableReelTitle('', '2026-03-01T00:00:00Z', 'DGDyVjWsta_').includes('DGDyVjWsta_'));
    assert.equal(
      isReelEligibleForBackgroundRefresh(
        { posted_at: '2026-05-15T12:00:00Z', last_stats_refresh_at: '2026-05-18T12:00:00Z' },
        Date.parse('2026-05-20T12:00:00Z')
      ),
      true
    );
    assert.equal(getSafeR2MediaUrl('https://scontent.cdninstagram.com/v/abc.jpg'), null);
    assert.equal(
      getSafeInstagramPermalink('javascript:alert(1)', 'AbC123'),
      'https://www.instagram.com/reel/AbC123/'
    );

    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'CaChEdMp4_',
          permalink: 'https://www.instagram.com/reel/CaChEdMp4_/',
          creator_handle: 'creator',
          title: 'Cached video',
          caption: 'Cached video',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/CaChEdMp4_.jpg',
          video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/CaChEdMp4_.mp4',
          video_cached: true,
          views: 100_000,
          likes: 5_000,
          comments: 100,
          outlier_score: 2,
          engagement_rate: 5.1,
          posted_at: '2026-05-01T00:00:00Z',
          last_stats_refresh_at: '2026-05-02T00:00:00Z',
        },
      ],
    });
    const ensured = await ensureReelVideoCached('CaChEdMp4_', { supabase: mock.supabase });
    assert.equal(ensured.cached, true);
    assert.equal(ensured.creditsUsed, 0);

    const ingested = await ingestReelByUrl(
      { url: 'https://www.instagram.com/reel/CaChEdMp4_/' },
      { supabase: mock.supabase }
    );
    assert.equal(ingested.fromCache, true);
    assert.equal(ingested.creditsUsed, 0);

    const fakeS3 = {
      async send() {
        return {};
      },
    };
    const fastVid = await mirrorVideoToR2('https://video.cdninstagram.com/v.mp4', 'CaChEdMp4_', {
      client: fakeS3 as never,
      alreadyCached: true,
      env: {
        R2_ACCESS_KEY_ID: 'k',
        R2_SECRET_ACCESS_KEY: 's',
        R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
      },
    });
    assert.equal(
      fastVid,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/CaChEdMp4_.mp4'
    );
  });

  it('normalizes R2 endpoints/account IDs and trips TLS circuit breaker on SSL alert 40', async () => {
    resetR2TlsCircuitBreaker();
    assert.deepEqual(
      resolveR2EndpointAndAccountId({
        R2_ACCOUNT_ID: 'https://abc123def456.eu.r2.cloudflarestorage.com/youtumax-media',
      }),
      {
        accountId: 'abc123def456',
        endpoint: 'https://abc123def456.eu.r2.cloudflarestorage.com',
      }
    );
    assert.deepEqual(
      resolveR2EndpointAndAccountId({
        R2_ENDPOINT: 'https://xyz999.r2.cloudflarestorage.com/youtumax-media/',
      }),
      {
        accountId: 'xyz999',
        endpoint: 'https://xyz999.r2.cloudflarestorage.com',
      }
    );

    const tlsErr = new Error(
      'write EPROTO C03C4A12B67F0000:error:0A000410:SSL routines:ssl3_read_bytes:ssl/tls alert handshake failure:SSL alert number 40'
    );
    assert.equal(isR2TlsHandshakeError(tlsErr), true);

    let s3SendCalls = 0;
    const failingS3 = {
      async send() {
        s3SendCalls += 1;
        throw tlsErr;
      },
    };
    const testEnv = {
      R2_ACCOUNT_ID: 'deadbeef000011112222333344445555',
      R2_BUCKET_NAME: 'youtumax-media',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
      R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
    };

    const batchRes = await mirrorImagesInBatches(
      [
        { id: 'A1', sourceUrl: 'https://scontent.cdninstagram.com/a.jpg', key: 'thumbs/A1.jpg' },
        { id: 'A2', sourceUrl: 'https://scontent.cdninstagram.com/b.jpg', key: 'thumbs/A2.jpg' },
        { id: 'A3', sourceUrl: 'https://scontent.cdninstagram.com/c.jpg', key: 'thumbs/A3.jpg' },
        { id: 'A4', sourceUrl: 'https://scontent.cdninstagram.com/d.jpg', key: 'thumbs/A4.jpg' },
      ],
      {
        batchSize: 1,
        client: failingS3 as never,
        env: testEnv,
        skipExistenceCheck: true,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
        fetchImpl: async () =>
          new Response(Uint8Array.from([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          }),
      }
    );
    // Trips after the very first SSL alert 40 and short-circuits remaining items
    assert.equal(s3SendCalls, 1);
    assert.equal(batchRes.get('A1'), null);
    assert.equal(batchRes.get('A4'), null);
    assert.equal(
      getR2TlsCircuitStatus('https://deadbeef000011112222333344445555.r2.cloudflarestorage.com')
        .tripped,
      true
    );
    resetR2TlsCircuitBreaker();
  });

  it('deep-extracts nested xdt_shortcode_media URLs, runs real R2 health ping, resolves instant stream & repairs missing covers', async () => {
    clearReelsServiceCachesForTests();
    resetR2TlsCircuitBreaker();

    // 1) Deep nested xdt_shortcode_media extraction
    const deepParsed = parseScrapeCreatorsPostPayload({
      data: {
        xdt_shortcode_media: {
          shortcode: 'NeStEd77_',
          display_url: 'https://scontent.cdninstagram.com/nested-cover.jpg',
          video_url: 'https://video.cdninstagram.com/nested-video.mp4',
          video_play_count: 120_000,
          owner: { username: 'deepcreator' },
          edge_media_to_caption: { edges: [{ node: { text: 'Deep hook line!' } }] },
        },
      },
    });
    assert.equal(deepParsed?.shortcode, 'NeStEd77_');
    assert.equal(deepParsed?.thumbSourceUrl, 'https://scontent.cdninstagram.com/nested-cover.jpg');
    assert.equal(deepParsed?.videoSourceUrl, 'https://video.cdninstagram.com/nested-video.mp4');

    // 2) Real R2 health ping (health/ping.txt)
    let pingKey = '';
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'CaChEd99_',
          permalink: 'https://www.instagram.com/reel/CaChEd99_/',
          creator_handle: 'creator',
          title: 'Cached',
          caption: 'Cached',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/CaChEd99_.jpg',
          video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/CaChEd99_.mp4',
          video_cached: true,
          views: 50_000,
          likes: 1_000,
          comments: 20,
          outlier_score: 2,
          engagement_rate: 2.04,
          posted_at: '2026-05-01T00:00:00Z',
          last_stats_refresh_at: '2026-05-01T00:00:00Z',
        },
        {
          shortcode: 'UnCaChEd88_',
          permalink: 'https://www.instagram.com/reel/UnCaChEd88_/',
          creator_handle: 'creator',
          title: 'Uncached',
          caption: 'Uncached',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 40_000,
          likes: 900,
          comments: 15,
          outlier_score: 1.5,
          engagement_rate: 2.28,
          posted_at: '2026-05-01T00:00:00Z',
          last_stats_refresh_at: '2026-05-01T00:00:00Z',
        },
      ],
    });

    const health = await checkReelsServiceHealth({
      supabase: mock.supabase,
      env: {
        R2_ACCESS_KEY_ID: 'k',
        R2_SECRET_ACCESS_KEY: 's',
        R2_BUCKET_NAME: 'youtumax-media',
        SCRAPECREATORS_API_KEY: 'sc-key',
      },
      r2Options: {
        client: {
          async send(cmd: { input?: { Key?: string } }) {
            pingKey = cmd.input?.Key || '';
            return {};
          },
        } as never,
      },
    });
    assert.equal(health.supabaseOk, true);
    assert.equal(health.r2Ok, true);
    assert.equal(health.r2Bucket, 'youtumax-media');
    assert.equal(health.r2Error, null);
    assert.equal(pingKey, 'health/ping.txt');

    // 3) Instant stream resolver: redirect for cached, proxy via ephemeral URL (0 extra API calls) for uncached
    const cachedStream = await resolveReelStreamSource('CaChEd99_', undefined, {
      supabase: mock.supabase,
    });
    assert.equal(cachedStream.mode, 'redirect');
    if (cachedStream.mode === 'redirect') {
      assert.equal(
        cachedStream.redirectUrl,
        'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/CaChEd99_.mp4'
      );
    }

    rememberEphemeralMediaUrls('UnCaChEd88_', {
      videoUrl: 'https://video.cdninstagram.com/instant-stream.mp4',
      thumbUrl: 'https://scontent.cdninstagram.com/repaired-cover.jpg',
    });
    const proxyStream = await resolveReelStreamSource(
      'UnCaChEd88_',
      { triggerBackgroundR2Cache: false },
      {
        supabase: mock.supabase,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      }
    );
    assert.equal(proxyStream.mode, 'proxy');
    if (proxyStream.mode === 'proxy') {
      assert.equal(proxyStream.upstreamVideoUrl, 'https://video.cdninstagram.com/instant-stream.mp4');
    }

    // 4) Repair missing thumbnail covers
    const repairResult = await repairMissingThumbnails(
      { shortcodes: ['UnCaChEd88_'], limit: 6 },
      {
        supabase: mock.supabase,
        env: {
          R2_ACCESS_KEY_ID: 'k',
          R2_SECRET_ACCESS_KEY: 's',
          SCRAPECREATORS_API_KEY: 'sc-key',
        },
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );
    assert.equal(repairResult.repairedCount, 1);
    assert.equal(
      mock.reels.get('UnCaChEd88_')?.thumb_r2_url,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/UnCaChEd88_.jpg'
    );
    clearReelsServiceCachesForTests();
  });
});

describe('Automated Onboarding -> DB-First VideoRadar Seeding -> Strict Zero-API Serving', () => {
  it('analyzes onboarding inputs into canonical niche_label, niche_key, voice_summary, and 4-6 normalized interest_tags', async () => {
    const analyzed = await analyzeOnboardingRadarProfile(
      {
        niche: 'Solo Filmmaking & Camera Lighting',
        occupationsSkills: ['Color Grading', 'DaVinci Resolve'],
        brandVoices: ['Direct & Zero-Fluff', 'Cinematic'],
        speakingCadence: 'Punchy short-form',
        targetAudience: 'Indie filmmakers and solo creators',
      },
      { env: {} }
    );
    assert.equal(analyzed.niche_label, 'Solo Filmmaking & Camera Lighting');
    assert.equal(analyzed.niche_key, 'solo_filmmaking_camera_lighting');
    assert.ok(analyzed.voice_summary.length > 10);
    assert.ok(analyzed.interest_tags.length >= 4 && analyzed.interest_tags.length <= 6);
    assert.ok(analyzed.interest_tags.every((t) => /^[a-z0-9-]+$/.test(t)));
  });

  it('Step A: serves >= 16 matching DB Reels with 0 API calls and auto-links up to 5 creators ONLY if user has 0 tracked channels', async () => {
    clearReelsServiceCachesForTests();
    const seededReels: GlobalReelRow[] = Array.from({ length: 18 }, (_, idx) => ({
      shortcode: `DbReEl${String(idx).padStart(2, '0')}_`,
      permalink: `https://www.instagram.com/reel/DbReEl${String(idx).padStart(2, '0')}_/`,
      creator_handle: `creator_${idx % 7}`,
      title: `Lighting trick #${idx}`,
      caption: 'Key light tutorial',
      thumb_r2_url: `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/DbReEl${String(idx).padStart(2, '0')}_.jpg`,
      video_r2_url: null,
      video_cached: false,
      views: 100_000 + idx * 10_000,
      likes: 4_000,
      comments: 120,
      outlier_score: 3.2,
      engagement_rate: 4.1,
      posted_at: '2026-05-01T00:00:00Z',
      last_stats_refresh_at: '2026-05-01T00:00:00Z',
      niche_tags: ['solo_filmmaking_camera_lighting', 'cinematic-lighting'],
    }));
    const seededCreators: GlobalCreatorRow[] = Array.from({ length: 7 }, (_, idx) => ({
      handle: `creator_${idx}`,
      full_name: `Creator ${idx}`,
      avatar_r2_url: null,
      followers_count: 50_000 + idx * 5_000,
      median_views: 30_000 + idx * 5_000,
      last_synced_at: '2026-05-01T00:00:00Z',
      niche_tags: ['solo_filmmaking_camera_lighting'],
    }));

    const mock = createMockSupabase({
      reels: seededReels,
      creators: seededCreators,
    });

    let externalCalls = 0;
    const res = await bootstrapUserVideoRadar(
      {
        userId: 'user-fresh-1',
        nicheKey: 'solo_filmmaking_camera_lighting',
        nicheLabel: 'Solo Filmmaking & Camera Lighting',
        interestTags: ['cinematic-lighting', 'color-grading', 'davinci-resolve', 'sony-cameras'],
      },
      {
        supabase: mock.supabase,
        fetchImpl: (async () => {
          externalCalls += 1;
          throw new Error('Should never call external API when DB already has >= 16 Reels');
        }) as unknown as typeof fetch,
      }
    );

    assert.equal(res.source, 'database');
    assert.equal(res.radarStatus, 'ready');
    assert.equal(res.count, 18);
    assert.equal(res.creditsUsed, 0);
    assert.equal(externalCalls, 0);
    assert.equal(res.linkedCreatorsCount, 0);
    assert.equal(mock.trackedChannels.size, 0);
    assert.equal(mock.radarProfiles.get('user-fresh-1')?.radar_status, 'ready');
    assert.equal(mock.radarProfiles.get('user-fresh-1')?.radar_seeded_count, 18);

    // User who ALREADY has a tracked channel should NOT have extra channels auto-linked
    mock.trackedChannels.set('user-existing-2:my_favorite_creator', {
      user_id: 'user-existing-2',
      creator_handle: 'my_favorite_creator',
    });
    const res2 = await bootstrapUserVideoRadar(
      {
        userId: 'user-existing-2',
        nicheKey: 'solo_filmmaking_camera_lighting',
        nicheLabel: 'Solo Filmmaking & Camera Lighting',
        interestTags: ['cinematic-lighting'],
      },
      { supabase: mock.supabase }
    );
    assert.equal(res2.source, 'database');
    assert.equal(res2.linkedCreatorsCount, 0);
    clearReelsServiceCachesForTests();
  });

  it('Step B: skips external API calls if niche was scouted within 7 days, and otherwise runs cold-niche batch seed + top-6 MP4 pre-cache', async () => {
    clearReelsServiceCachesForTests();
    const fixedNow = Date.parse('2026-06-10T12:00:00Z');

    // Case 1: Scouted 3 days ago -> skip external API calls (0 credits)
    const recentMock = createMockSupabase({
      nicheLogs: [
        {
          niche_key: 'coffee_roasting',
          niche_label: 'Coffee Roasting',
          last_scouted_at: '2026-06-07T12:00:00Z',
          last_synced_at: '2026-06-07T12:00:00Z',
        },
      ],
    });
    let recentApiCalls = 0;
    const skipped = await bootstrapUserVideoRadar(
      {
        userId: 'user-recent',
        nicheKey: 'coffee_roasting',
        nicheLabel: 'Coffee Roasting',
        interestTags: ['espresso', 'latte-art', 'pour-over', 'coffee-gear'],
      },
      {
        supabase: recentMock.supabase,
        nowMs: () => fixedNow,
        fetchImpl: (async () => {
          recentApiCalls += 1;
          throw new Error('Should skip API when scouted within 7 days');
        }) as unknown as typeof fetch,
      }
    );
    assert.equal(skipped.source, 'database');
    assert.equal(skipped.radarStatus, 'ready');
    assert.equal(skipped.skippedRecentScout, true);
    assert.equal(recentApiCalls, 0);

    // Case 2: Cold niche (never scouted) -> scouts profiles + reels + pre-caches top 6 MP4s + logs niche_sync_log
    const coldMock = createMockSupabase({});
    const requestedUrls: string[] = [];
    const mirroredVideos: string[] = [];

    const coldRes = await bootstrapUserVideoRadar(
      {
        userId: 'user-cold',
        nicheKey: 'espresso_craft',
        nicheLabel: 'Espresso Craft',
        interestTags: ['latte-art', 'pour-over', 'coffee-beans', 'grinders'],
        awaitBackground: true,
      },
      {
        supabase: coldMock.supabase,
        nowMs: () => fixedNow,
        env: {
          SCRAPECREATORS_API_KEY: 'sc-test-key',
          R2_ACCESS_KEY_ID: 'r2-k',
          R2_SECRET_ACCESS_KEY: 'r2-s',
          R2_BUCKET_NAME: 'youtumax-media',
        },
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          requestedUrls.push(href);
          if (href.includes('/v1/instagram/search/profiles')) {
            return new Response(
              JSON.stringify({ users: [{ username: 'barista_pro', is_private: false }] }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (href.includes('/v1/instagram/profile?')) {
            return new Response(
              JSON.stringify({
                data: {
                  user: {
                    username: 'barista_pro',
                    full_name: 'Barista Pro',
                    edge_followed_by: { count: 120_000 },
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (href.includes('/v1/instagram/user/reels')) {
            return new Response(
              JSON.stringify({
                items: [
                  {
                    media: {
                      code: 'BaRiStA01_',
                      caption: { text: 'Dialing in espresso extraction' },
                      play_count: 250_000,
                      like_count: 12_000,
                      comment_count: 220,
                      image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/b1.jpg' }] },
                      video_versions: [{ url: 'https://video.cdninstagram.com/b1.mp4' }],
                      user: { username: 'barista_pro' },
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (href.includes('/v2/instagram/reels/search')) {
            const batchItems = Array.from({ length: 8 }, (_, idx) => ({
              code: `CoFfEe0${idx}_`,
              caption: { text: `Breakout coffee reel #${idx}` },
              play_count: (idx + 1) * 80_000,
              like_count: 4_000,
              comment_count: 90,
              image_versions2: {
                candidates: [{ url: `https://scontent.cdninstagram.com/c${idx}.jpg` }],
              },
              video_versions: [{ url: `https://video.cdninstagram.com/c${idx}.mp4` }],
              user: { username: `coffee_creator_${idx}` },
            }));
            return new Response(JSON.stringify({ items: batchItems }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({}), { status: 200 });
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
        mirrorVideo: async (_src, shortcode) => {
          mirroredVideos.push(shortcode);
          return `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/${shortcode}.mp4`;
        },
      }
    );

    assert.equal(coldRes.source, 'cold_seed');
    assert.equal(coldRes.radarStatus, 'ready');
    assert.ok(coldRes.count >= 8);
    assert.ok(requestedUrls.some((u) => u.includes('/v1/instagram/search/popular')));
    assert.ok(requestedUrls.some((u) => u.includes('/v1/instagram/search/profiles')));
    assert.ok(requestedUrls.some((u) => u.includes('/v1/instagram/user/reels')));
    assert.ok(requestedUrls.some((u) => u.includes('/v2/instagram/reels/search')));
    // Strictly pre-caches at most top 6 highest-outlier MP4s
    assert.equal(mirroredVideos.length, 6);
    assert.ok(coldMock.nicheLogs.get('espresso_craft')?.last_scouted_at);

    // Status + manual Scout Fresh Batch cooldown check
    const status = await getUserRadarStatus('user-cold', {
      supabase: coldMock.supabase,
      nowMs: () => fixedNow + 60_000,
    });
    assert.equal(status.radarStatus, 'ready');
    assert.equal(status.nicheKey, 'espresso_craft');
    assert.ok(status.cooldownRemainingMs > 0);

    const cooldown = await getNicheScoutCooldownStatus('Espresso Craft', {
      supabase: coldMock.supabase,
      nowMs: () => fixedNow + 13 * 60 * 60 * 1000,
    });
    assert.equal(cooldown.cooldownRemainingMs, 0);
    clearReelsServiceCachesForTests();
  });

  it('strict zero-API browsing: queryReelsFeed makes 0 ScrapeCreators calls even on stale Reels and missing thumbnails', async () => {
    clearReelsServiceCachesForTests();
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'StAlE123_',
          permalink: 'https://www.instagram.com/reel/StAlE123_/',
          creator_handle: 'filmmaker',
          title: 'Stale Reel with missing thumb',
          caption: 'Camera trick',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 90_000,
          likes: 2_500,
          comments: 40,
          outlier_score: 3.1,
          engagement_rate: 2.8,
          posted_at: '2026-06-05T00:00:00Z',
          last_stats_refresh_at: '2026-06-06T00:00:00Z',
          niche_tags: ['solo_filmmaking'],
        },
      ],
      radarProfiles: [
        {
          user_id: 'browse-user',
          niche_key: 'solo_filmmaking',
          niche_label: 'Solo Filmmaking',
          voice_summary: 'Crisp and visual',
          interest_tags: ['lighting', 'color-grading'],
          radar_status: 'ready',
          radar_seeded_count: 1,
          seeded_at: '2026-06-06T00:00:00Z',
          radar_last_error: null,
          updated_at: '2026-06-06T00:00:00Z',
        },
      ],
    });

    let externalCalls = 0;
    const feed = await queryReelsFeed(
      { userId: 'browse-user', tab: 'all' },
      {
        supabase: mock.supabase,
        nowMs: () => Date.parse('2026-06-10T12:00:00Z'),
        env: {
          SCRAPECREATORS_API_KEY: 'sc-live-key',
          R2_ACCESS_KEY_ID: 'k',
          R2_SECRET_ACCESS_KEY: 's',
        },
        fetchImpl: (async () => {
          externalCalls += 1;
          throw new Error('Zero-API rule violated: GET /api/reels/feed must never call ScrapeCreators');
        }) as unknown as typeof fetch,
      }
    );

    assert.equal(feed.reels.length, 1);
    assert.equal(feed.backgroundRefreshedShortcodes.length, 0);
    assert.equal(feed.backgroundRepairedThumbShortcodes.length, 0);
    assert.equal(externalCalls, 0);
    clearReelsServiceCachesForTests();
  });

  it('gracefully falls back to /api/reels/:shortcode/stream when R2 TLS rejects handshake and resolves zero-credit ephemeral thumb proxy', async () => {
    clearReelsServiceCachesForTests();
    resetR2TlsCircuitBreaker();

    assert.equal(
      getSafeStreamProxyUrl('/api/reels/DbNvrs5yi-i/stream?fresh=1'),
      '/api/reels/DbNvrs5yi-i/stream?fresh=1'
    );
    assert.equal(getSafeStreamProxyUrl('//evil.example/stream'), null);
    assert.equal(getSafeStreamProxyUrl('https://evil.example/api/reels/x/stream'), null);

    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'DbNvrs5yi-i',
          permalink: 'https://www.instagram.com/reel/DbNvrs5yi-i/',
          creator_handle: 'creator',
          title: 'Fallback reel',
          caption: 'Fallback caption',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 150_000,
          likes: 5_000,
          comments: 120,
          outlier_score: 3.5,
          engagement_rate: 3.4,
          posted_at: '2026-06-05T00:00:00Z',
          last_stats_refresh_at: '2026-06-06T00:00:00Z',
          niche_tags: ['solo_filmmaking'],
        },
      ],
    });

    const tlsErr = new Error(
      'write EPROTO C0ACD8FB9A7F0000:error:0A000410:SSL routines:ssl3_read_bytes:ssl/tls alert handshake failure:SSL alert number 40'
    );

    const fallbackResult = await ensureReelVideoCached('DbNvrs5yi-i', {
      supabase: mock.supabase,
      allowStreamProxyFallback: true,
      env: {
        SCRAPECREATORS_API_KEY: 'sc-live-key',
        R2_ACCOUNT_ID: 'deadbeef000011112222333344445555',
        R2_ACCESS_KEY_ID: 'k',
        R2_SECRET_ACCESS_KEY: 's',
        R2_BUCKET_NAME: 'youtumax-media',
      },
      fetchImpl: (async (url: string | URL) => {
        const href = String(url);
        if (href.includes('/v1/instagram/post')) {
          return new Response(
            JSON.stringify({
              data: {
                xdt_shortcode_media: {
                  shortcode: 'DbNvrs5yi-i',
                  display_url: 'https://scontent.cdninstagram.com/dbnv-cover.jpg',
                  video_url: 'https://video.cdninstagram.com/dbnv-video.mp4',
                  video_play_count: 150_000,
                  owner: { username: 'creator' },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(Uint8Array.from([0, 1, 2, 3]), { status: 200 });
      }) as unknown as typeof fetch,
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      mirrorVideo: async () => {
        throw tlsErr;
      },
    });

    assert.equal(fallbackResult.cached, false);
    assert.equal(fallbackResult.r2Unavailable, true);
    assert.equal(fallbackResult.fallbackStreamUrl, '/api/reels/DbNvrs5yi-i/stream?fresh=1');
    assert.equal(fallbackResult.videoUrl, '/api/reels/DbNvrs5yi-i/stream?fresh=1');

    const thumbResolved = await resolveReelThumbSource('DbNvrs5yi-i', {
      supabase: mock.supabase,
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
    });
    assert.deepEqual(thumbResolved, {
      mode: 'proxy',
      upstreamThumbUrl: 'https://scontent.cdninstagram.com/dbnv-cover.jpg',
    });

    const feedWithProxyThumb = await queryReelsFeed(
      { includeAllNiches: true },
      { supabase: mock.supabase }
    );
    assert.equal(feedWithProxyThumb.reels[0]?.thumb_proxy_url, '/api/reels/DbNvrs5yi-i/thumb');

    resetR2TlsCircuitBreaker();
    clearReelsServiceCachesForTests();
  });

  it('uploads images, MP4s, and health pings via Cloudflare Worker R2 Bridge and never blocks stream playback if R2 fails', async () => {
    const workerPuts: Array<{ url: string; headers: Record<string, string>; bodyLen: number }> = [];
    const workerEnv = {
      R2_UPLOAD_WORKER_URL: 'https://youtumax-r2-bridge.example.workers.dev/',
      R2_UPLOAD_SECRET: 'worker-secret-token',
      R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/',
      SCRAPECREATORS_API_KEY: 'sc-live-key',
    };

    const workerFetch = (async (input: string | URL, init?: RequestInit) => {
      const href = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      if (href.startsWith('https://youtumax-r2-bridge.example.workers.dev/')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        const bodyBytes =
          init?.body instanceof Uint8Array
            ? init.body.byteLength
            : typeof init?.body === 'string'
              ? Buffer.byteLength(init.body)
              : 0;
        workerPuts.push({ url: href, headers: hdrs, bodyLen: bodyBytes });
        assert.equal(method, 'PUT');
        assert.equal(hdrs['x-upload-secret'], 'worker-secret-token');
        assert.equal(hdrs['cache-control'], 'public, max-age=31536000, immutable');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (href.includes('scontent.cdninstagram.com')) {
        return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      if (href.includes('video.cdninstagram.com')) {
        return new Response(Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }
      if (href.includes('/v1/instagram/post')) {
        return new Response(
          JSON.stringify({
            data: {
              xdt_shortcode_media: {
                shortcode: 'WoRkErReEl1',
                display_url: 'https://scontent.cdninstagram.com/worker-thumb.jpg',
                video_url: 'https://video.cdninstagram.com/worker-video.mp4',
                video_play_count: 220_000,
                owner: { username: 'creator_worker' },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const thumbR2Url = await mirrorImageToR2(
      'https://scontent.cdninstagram.com/worker-thumb.jpg',
      'thumbs/WoRkErReEl1.jpg',
      {
        env: workerEnv,
        fetchImpl: workerFetch,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      }
    );
    assert.equal(
      thumbR2Url,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/WoRkErReEl1.jpg'
    );

    const videoR2Url = await mirrorVideoToR2(
      'https://video.cdninstagram.com/worker-video.mp4',
      'WoRkErReEl1',
      {
        env: workerEnv,
        fetchImpl: workerFetch,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      }
    );
    assert.equal(
      videoR2Url,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/WoRkErReEl1.mp4'
    );

    const mock = createMockSupabase();
    const health = await checkReelsServiceHealth({
      supabase: mock.supabase,
      env: workerEnv,
      fetchImpl: workerFetch,
    });
    assert.deepEqual(health, {
      supabaseOk: true,
      r2Ok: true,
      r2Mode: 'worker',
      r2Bucket: 'youtumax-media',
      r2Error: null,
      r2Configured: true,
      scrapeCreatorsConfigured: true,
      scrapeCreatorsOk: true,
      scrapeCreatorsPool: {
        totalKeys: 1,
        activeKeys: 1,
        rateLimitedKeys: 0,
        coolingDownKeys: 0,
        exhaustedKeys: 0,
        skippedExhaustedKeys: 0,
        lastDopplerSyncAt: null,
        matchedEnvVarNames: ['SCRAPECREATORS_API_KEY'],
        dopplerSync: {
          attempted: false,
          ok: false,
          reason: null,
          lastSyncedAt: null,
        },
        keys: [
          {
            label: 'SCRAPECREATORS_API_KEY',
            maskedKey: '****-key',
            status: 'active',
            successCount: 0,
            failCount: 0,
            lastUsedAt: null,
            cooldownUntil: null,
            lastError: null,
          },
        ],
      },
    });

    assert.equal(workerPuts.length, 3);
    assert.equal(
      workerPuts[0]?.url,
      'https://youtumax-r2-bridge.example.workers.dev/thumbs/WoRkErReEl1.jpg'
    );
    assert.equal(workerPuts[0]?.headers['content-type'], 'image/jpeg');
    assert.equal(
      workerPuts[1]?.url,
      'https://youtumax-r2-bridge.example.workers.dev/videos/WoRkErReEl1.mp4'
    );
    assert.equal(workerPuts[1]?.headers['content-type'], 'video/mp4');
    assert.equal(
      workerPuts[2]?.url,
      'https://youtumax-r2-bridge.example.workers.dev/health/ping.txt'
    );

    // Even if a Reel is not yet in global_reels AND R2 background upload fails, resolveReelStreamSource resolves immediately for proxy playback
    clearReelsServiceCachesForTests();
    const resolvedStream = await resolveReelStreamSource(
      'WoRkErReEl1',
      {
        requireExistingInDb: false,
        triggerBackgroundR2Cache: true,
        forceFresh: true,
      },
      {
        supabase: mock.supabase,
        env: workerEnv,
        fetchImpl: workerFetch,
        dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
        mirrorVideo: async () => {
          throw new Error('simulated background worker timeout');
        },
      }
    );
    assert.equal(resolvedStream.mode, 'proxy');
    if (resolvedStream.mode === 'proxy') {
      assert.equal(resolvedStream.upstreamVideoUrl, 'https://video.cdninstagram.com/worker-video.mp4');
    }
  });

  it('Outcomes 1-5: fallback cover thumb route + media_unavailable filtering, personal-only Start Page winner, display_name/full_name creator tracking, DB+API infinite scroll pagination, and 0-token cached / structured AI video analysis', async () => {
    clearReelsServiceCachesForTests();

    const mock = createMockSupabase({
      creators: [
        {
          handle: 'its.arthur7',
          full_name: 'Arthur Global',
          display_name: 'Arthur Global',
          avatar_r2_url: null,
          followers_count: 250_000,
          median_views: 50_000,
          last_synced_at: '2026-06-01T00:00:00Z',
        },
        {
          handle: 'my_studio_handle',
          full_name: 'My Studio',
          display_name: 'My Studio',
          avatar_r2_url: null,
          followers_count: 15_000,
          median_views: 10_000,
          last_synced_at: '2026-06-01T00:00:00Z',
        },
      ],
      reels: [
        {
          shortcode: 'ArThUr999_',
          permalink: 'https://www.instagram.com/reel/ArThUr999_/',
          creator_handle: 'its.arthur7',
          title: 'Arthur viral global reel',
          caption: 'Global VideoRadar reel',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 2_500_000,
          likes: 180_000,
          comments: 1_200,
          outlier_score: 50,
          engagement_rate: 7.2,
          posted_at: '2026-06-05T00:00:00Z',
          last_stats_refresh_at: '2026-06-06T00:00:00Z',
          niche_tags: ['solo_filmmaking'],
        },
        {
          shortcode: 'DeAdReEl404',
          permalink: 'https://www.instagram.com/reel/DeAdReEl404/',
          creator_handle: 'its.arthur7',
          title: 'Deleted or private reel',
          caption: 'Deleted',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 80_000,
          likes: 2_000,
          comments: 40,
          outlier_score: 1.6,
          engagement_rate: 2.5,
          posted_at: '2026-06-05T00:00:00Z',
          last_stats_refresh_at: '2026-06-06T00:00:00Z',
          niche_tags: ['solo_filmmaking'],
        },
        {
          shortcode: 'MyWiNnEr01',
          permalink: 'https://www.instagram.com/reel/MyWiNnEr01/',
          creator_handle: 'my_studio_handle',
          title: 'My own top performing reel',
          caption: 'My personal studio breakdown',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/MyWiNnEr01.jpg',
          video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/MyWiNnEr01.mp4',
          video_cached: true,
          views: 95_000,
          likes: 6_200,
          comments: 310,
          outlier_score: 9.5,
          engagement_rate: 6.85,
          posted_at: '2026-06-05T00:00:00Z',
          last_stats_refresh_at: '2026-06-06T00:00:00Z',
          niche_tags: ['solo_filmmaking'],
        },
      ],
    });

    // Outcome 1: GET /api/reels/:shortcode/thumb fallback fetches fresh from ScrapeCreators /v1/instagram/post, streams immediately, and marks 404/no-media posts as media_unavailable = true
    const freshThumb = await resolveReelThumbSource('ArThUr999_', {
      supabase: mock.supabase,
      forceFresh: true,
      env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      fetchImpl: (async (url: string | URL) => {
        const href = String(url);
        assert.ok(href.includes('/v1/instagram/post'));
        assert.ok(href.includes('cache_max_age=7d'));
        assert.ok(href.includes('download_media=false'));
        return new Response(
          JSON.stringify({
            data: {
              xdt_shortcode_media: {
                shortcode: 'ArThUr999_',
                display_url: 'https://scontent.cdninstagram.com/arthur-fresh-cover.jpg',
                owner: { username: 'its.arthur7' },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch,
      mirrorImage: async (_src, key) =>
        `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
    });
    assert.deepEqual(freshThumb, {
      mode: 'proxy',
      upstreamThumbUrl: 'https://scontent.cdninstagram.com/arthur-fresh-cover.jpg',
    });

    const deadThumb = await resolveReelThumbSource('DeAdReEl404', {
      supabase: mock.supabase,
      forceFresh: true,
      env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
      fetchImpl: (async () =>
        new Response(JSON.stringify({ data: { xdt_shortcode_media: null } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
    });
    assert.equal(deadThumb, null);
    assert.equal(mock.reels.get('DeAdReEl404')?.media_unavailable, true);

    // queryReelsFeed excludes media_unavailable = true rows and supports offset pagination
    const feedPage1 = await queryReelsFeed(
      { includeAllNiches: true, limit: 1, offset: 0 },
      { supabase: mock.supabase }
    );
    assert.equal(feedPage1.totalMatchingCount, 2); // DeAdReEl404 excluded!
    assert.equal(feedPage1.reels.length, 1);
    assert.equal(feedPage1.hasMoreInDb, true);
    assert.equal(feedPage1.nextOffset, 1);

    // Outcome 2: Start Page Outlier Winner strictly filters to ownHandle and never returns @its.arthur7
    const unlinkedWinner = await getDashboardOutlierWinner(
      { ownHandle: '' },
      { supabase: mock.supabase }
    );
    assert.equal(unlinkedWinner.reel, null);
    assert.equal(unlinkedWinner.source, null);

    const zeroPersonalWinner = await getDashboardOutlierWinner(
      { ownHandle: '@unconnected_user' },
      { supabase: mock.supabase }
    );
    assert.equal(zeroPersonalWinner.reel, null);
    assert.equal(zeroPersonalWinner.source, null);

    const myPersonalWinner = await getDashboardOutlierWinner(
      { ownHandle: 'https://www.instagram.com/my_studio_handle/' },
      { supabase: mock.supabase }
    );
    assert.equal(myPersonalWinner.source, 'own_handle');
    assert.equal(myPersonalWinner.reel?.shortcode, 'MyWiNnEr01');
    assert.equal(myPersonalWinner.reel?.creator_handle, 'my_studio_handle');

    // Outcome 3: mergeCreatorRow populates both display_name and full_name
    const mergedCreator = mergeCreatorRow(null, {
      handle: 'new_tracked_creator',
      full_name: 'New Tracked Creator',
    });
    assert.equal(mergedCreator.full_name, 'New Tracked Creator');
    assert.equal(mergedCreator.display_name, 'New Tracked Creator');

    // Outcome 4: loadMoreReelsFromApi paginates unseen Reels and enforces page 1..11 cap
    const cappedLoadMore = await loadMoreReelsFromApi(
      { nicheKey: 'solo_filmmaking', page: 12 },
      { supabase: mock.supabase, env: { SCRAPECREATORS_API_KEY: 'sc-live-key' } }
    );
    assert.equal(cappedLoadMore.addedCount, 0);
    assert.equal(cappedLoadMore.exhausted, true);

    const activeLoadMore = await loadMoreReelsFromApi(
      { nicheKey: 'solo_filmmaking', page: 2 },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          if (href.includes('/v1/instagram/search/popular')) {
            return new Response(
              JSON.stringify({
                posts: [
                  {
                    type: 'reel',
                    code: 'PaGe2New01_',
                    play_count: 140_000,
                    like_count: 7_000,
                    comment_count: 180,
                    display_url: 'https://scontent.cdninstagram.com/page2.jpg',
                    caption: { text: 'Page 2 newly discovered lighting setup' },
                    user: { username: 'lighting_wizard', full_name: 'Lighting Wizard' },
                  },
                ],
                cursor: 'cursor_page_3',
                suggested_terms: ['anamorphic lens'],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );
    assert.equal(activeLoadMore.addedCount, 1);
    assert.equal(activeLoadMore.exhausted, false);
    assert.equal(activeLoadMore.nextPage, 3);
    assert.equal(
      mock.reels.get('PaGe2New01_')?.thumb_r2_url,
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/PaGe2New01_.jpg'
    );

    // Outcome 5: analyzeReelWithAi generates & saves structured 6-part breakdown to global_reels.ai_breakdown, and returns cached breakdown with 0 tokens on subsequent calls
    const firstAnalysis = await analyzeReelWithAi(
      'MyWiNnEr01',
      {},
      {
        supabase: mock.supabase,
        env: {}, // deterministic structured fallback without external Gemini call in unit test
      }
    );
    assert.equal(firstAnalysis.cached, false);
    assert.ok(firstAnalysis.breakdown.hookMechanics.length > 10);
    assert.ok(firstAnalysis.breakdown.pacingAndRetentionBeats.length >= 2);
    assert.ok(firstAnalysis.breakdown.visualLightingEditingStyle.length > 10);
    assert.ok(firstAnalysis.breakdown.storyStructure.length > 10);
    assert.ok(firstAnalysis.breakdown.whyItOutperformed.length > 10);
    assert.ok(firstAnalysis.breakdown.reusableTakeaway.length > 10);
    assert.ok(mock.reels.get('MyWiNnEr01')?.ai_breakdown);

    const cachedAnalysis = await analyzeReelWithAi(
      'MyWiNnEr01',
      {},
      {
        supabase: mock.supabase,
        env: {},
      }
    );
    assert.equal(cachedAnalysis.cached, true);
    assert.deepEqual(cachedAnalysis.breakdown, firstAnalysis.breakdown);

    clearReelsServiceCachesForTests();
  });

  it('High-View Native Discovery + Hard Ingestion View Floor (Outcomes 1 & 2): prioritizes Popular Search + High-Reach Creator Snowballing, discards < minViews BEFORE R2 upload & DB upsert, advances Target Fill Loop up to 4 calls, and keeps manual tracking exempt', async () => {
    clearReelsServiceCachesForTests();

    // 1. Verify Popular Search parser filters out static photos and extracts cursor + suggested_terms + creator candidates
    const popParsed = parseScrapeCreatorsPopularSearchPayload({
      posts: [
        {
          type: 'photo',
          code: 'StAtIcPhOtO1',
          display_url: 'https://scontent.cdninstagram.com/static.jpg',
          user: { username: 'photo_user' },
        },
        {
          type: 'reel',
          code: 'ViRaLReEl01',
          play_count: 420_000,
          like_count: 18_000,
          comment_count: 540,
          display_url: 'https://scontent.cdninstagram.com/viral1.jpg',
          video_url: 'https://video.cdninstagram.com/viral1.mp4',
          caption: { text: '3 camera movement rules for solo creators' },
          user: { username: 'cinema_master', follower_count: 85_000 },
        },
      ],
      cursor: 'pop_cursor_abc_123',
      suggested_terms: ['color grading lut', '#cinematiclighting', { term: 'davinci nodes' }],
    });
    assert.equal(isInstagramReelNode({ type: 'photo', code: 'StAtIcPhOtO1' }), false);
    assert.equal(popParsed.reels.length, 1);
    assert.equal(popParsed.reels[0].shortcode, 'ViRaLReEl01');
    assert.equal(popParsed.cursor, 'pop_cursor_abc_123');
    assert.deepEqual(popParsed.suggestedTerms, [
      'color grading lut',
      'cinematiclighting',
      'davinci nodes',
    ]);
    assert.equal(popParsed.creatorCandidates[0]?.handle, 'cinema_master');
    assert.equal(popParsed.creatorCandidates[0]?.followersCount, 85_000);

    // 2. Verify Profile parser extracts related_accounts & profile search filters out < 10K follower accounts
    const parsedProf = parseScrapeCreatorsProfilePayload(
      {
        data: {
          user: {
            username: 'cinema_master',
            full_name: 'Cinema Master',
            follower_count: 85_000,
            edge_related_profiles: {
              edges: [
                { node: { username: 'peer_colorist', is_private: false } },
                { node: { username: 'private_peer', is_private: true } },
              ],
            },
            related_accounts: [{ username: 'peer_dop' }],
          },
        },
      },
      'cinema_master'
    );
    assert.deepEqual(parsedProf.relatedAccounts, ['peer_dop', 'peer_colorist']);

    const filteredProfiles = parseScrapeCreatorsProfileSearchPayload({
      users: [
        { username: 'tiny_account', follower_count: 950, is_private: false },
        { username: 'big_creator', follower_count: 45_000, is_private: false },
      ],
    });
    assert.deepEqual(filteredProfiles, ['big_creator']);

    // 3. Verify High-View Discovery Batch:
    // - Calls /v1/instagram/search/popular first
    // - Discards low-view noise (< 25,000 views) BEFORE R2 thumbnail upload and BEFORE global_reels upsert
    // - Automatically advances Target Fill Loop into High-Reach Creator Snowballing (/v1/instagram/user/reels + /v1/instagram/profile related_accounts)
    // - Does NOT call /v2/instagram/reels/search fallback when Popular + Snowballing yields >= 8 qualifying Reels
    // - Capped strictly at max 4 API calls per batch
    const mock = createMockSupabase();
    const apiCallTrace: string[] = [];
    const r2MirroredKeys: string[] = [];

    const batch1 = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Cinematic Color Grading',
        minViews: 25_000,
      },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
        generateNicheKeywords: async () => ({
          keywords: ['cinematic color grading'],
          subTags: ['color_grading', 'davinci_resolve'],
        }),
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          apiCallTrace.push(href);

          if (href.includes('/v1/instagram/search/popular')) {
            return new Response(
              JSON.stringify({
                posts: [
                  // 3 low-view noise clips (350, 1200, 4800 views) -> MUST be dropped before R2 & DB!
                  {
                    type: 'reel',
                    code: 'LoWViEw001_',
                    play_count: 350,
                    display_url: 'https://scontent.cdninstagram.com/low1.jpg',
                    caption: { text: 'My first test clip' },
                    user: { username: 'newbie_1', follower_count: 200 },
                  },
                  {
                    type: 'reel',
                    code: 'LoWViEw002_',
                    play_count: 1_200,
                    display_url: 'https://scontent.cdninstagram.com/low2.jpg',
                    caption: { text: 'Random 1.2k clip' },
                    user: { username: 'newbie_2', follower_count: 800 },
                  },
                  {
                    type: 'reel',
                    code: 'LoWViEw003_',
                    play_count: 4_800,
                    display_url: 'https://scontent.cdninstagram.com/low3.jpg',
                    caption: { text: 'Random 4.8k clip' },
                    user: { username: 'newbie_3', follower_count: 1_500 },
                  },
                  // 5 high-view winners (>= 25,000 views)
                  ...Array.from({ length: 5 }, (_, idx) => ({
                    type: 'reel',
                    code: `PoPWiNnEr0${idx}`,
                    play_count: 65_000 + idx * 50_000,
                    like_count: 4_200,
                    comment_count: 130,
                    display_url: `https://scontent.cdninstagram.com/pop${idx}.jpg`,
                    caption: { text: `Viral color grading breakdown #${idx}` },
                    user: {
                      username: idx === 0 ? 'colorist_alpha' : `pop_creator_${idx}`,
                      follower_count: idx === 0 ? 140_000 : 25_000,
                    },
                  })),
                ],
                cursor: 'cursor_next_pop_page',
                suggested_terms: ['film emulation powergrade', 'halation lut'],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          if (href.includes('/v1/instagram/user/reels') && href.includes('handle=colorist_alpha')) {
            return new Response(
              JSON.stringify({
                items: [
                  // 1 low-view reel on creator's channel (4,200 views -> dropped during discovery batch)
                  {
                    code: 'AlPhALoW01_',
                    play_count: 4_200,
                    display_url: 'https://scontent.cdninstagram.com/alphalow.jpg',
                    caption: { text: 'Quick Q&A announcement' },
                    user: { username: 'colorist_alpha', full_name: 'Colorist Alpha' },
                  },
                  // 4 high-view winners on creator's channel (80K - 320K views)
                  ...Array.from({ length: 4 }, (_, idx) => ({
                    code: `AlPhAWiN0${idx}_`,
                    play_count: 80_000 + idx * 80_000,
                    like_count: 6_500,
                    comment_count: 210,
                    display_url: `https://scontent.cdninstagram.com/alphawin${idx}.jpg`,
                    caption: { text: `Alpha pro node tree secret #${idx}` },
                    user: { username: 'colorist_alpha', full_name: 'Colorist Alpha' },
                  })),
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          if (href.includes('/v1/instagram/profile?handle=colorist_alpha')) {
            return new Response(
              JSON.stringify({
                data: {
                  user: {
                    username: 'colorist_alpha',
                    full_name: 'Colorist Alpha',
                    follower_count: 140_000,
                    related_accounts: [{ username: 'peer_colorist_beta' }],
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          if (href.includes('/v1/instagram/user/reels')) {
            return new Response(
              JSON.stringify({
                items: Array.from({ length: 3 }, (_, idx) => ({
                  code: `SnOwBaLl0${idx}_`,
                  play_count: 95_000 + idx * 45_000,
                  like_count: 5_100,
                  comment_count: 140,
                  display_url: `https://scontent.cdninstagram.com/snow${idx}.jpg`,
                  caption: { text: `Snowballed peer viral reel #${idx}` },
                  user: { username: 'pop_creator_1', full_name: 'Pop Creator One' },
                })),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          throw new Error(`Unexpected API call in test: ${href}`);
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) => {
          r2MirroredKeys.push(key);
          return `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`;
        },
      }
    );

    // Target fill reached 12 high-view Reels within <= 4 API calls!
    assert.equal(batch1.reels.length, 12);
    assert.ok(batch1.apiCallsUsed <= 4);
    assert.equal(batch1.usedPopularSearch, true);
    assert.equal(batch1.usedCreatorSnowball, true);
    assert.equal(batch1.usedFallbackSearch, false);
    assert.equal(batch1.discardedLowViewCount, 4); // 3 from Popular + 1 from creator channel

    // Verify 0 low-view Reels were mirrored to R2 or saved to global_reels
    assert.equal(r2MirroredKeys.some((k) => k.includes('LoWViEw') || k.includes('AlPhALoW')), false);
    assert.equal(mock.reels.has('LoWViEw001_'), false);
    assert.equal(mock.reels.has('LoWViEw002_'), false);
    assert.equal(mock.reels.has('LoWViEw003_'), false);
    assert.equal(mock.reels.has('AlPhALoW01_'), false);
    for (const saved of batch1.reels) {
      assert.ok((saved.views ?? 0) >= 25_000, `Expected views >= 25000, got ${saved.views}`);
    }

    // Verify niche_sync_log saved cursor, suggested_terms, used_queries, and snowballed related_accounts
    const savedLog = mock.nicheLogs.get('cinematic_color_grading');
    assert.ok(savedLog);
    assert.equal(savedLog?.query_cursors?.['cinematic color grading'], 'cursor_next_pop_page');
    assert.ok(savedLog?.suggested_terms?.includes('film emulation powergrade'));
    assert.ok(savedLog?.used_queries?.includes('cinematic color grading'));
    assert.ok(savedLog?.snowball_handles?.includes('peer_colorist_beta'));

    // Next batch (`batchMoreNicheReels`) automatically uses the saved cursor and never repeats `used_queries`
    let secondBatchUsedSavedCursor = false;
    await batchMoreNicheReels(
      { nicheLabel: 'Cinematic Color Grading', minViews: 25_000 },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          if (href.includes('cursor=cursor_next_pop_page')) {
            secondBatchUsedSavedCursor = true;
          }
          return new Response(
            JSON.stringify({
              posts: Array.from({ length: 12 }, (_, idx) => ({
                type: 'reel',
                code: `BaTcH2ReEl${String(idx).padStart(2, '0')}`,
                play_count: 110_000 + idx * 10_000,
                display_url: `https://scontent.cdninstagram.com/b2_${idx}.jpg`,
                caption: { text: `Batch 2 viral clip #${idx}` },
                user: { username: `batch2_creator_${idx}`, follower_count: 50_000 },
              })),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );
    assert.equal(secondBatchUsedSavedCursor, true);

    // 4. Verify manual tracking (`syncCreatorChannel`) and manual URL ingestion (`ingestReelByUrl`)
    // remain exempt from the 25K view floor so creator medians and personal syncs stay accurate
    const manualTrackRes = await syncCreatorChannel(
      { handle: '@personal_creator', force: true },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          if (href.includes('/v1/instagram/profile')) {
            return new Response(
              JSON.stringify({
                data: {
                  user: {
                    username: 'personal_creator',
                    full_name: 'Personal Creator',
                    follower_count: 3_200,
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({
              items: [
                {
                  code: 'PeRsOnAl800',
                  play_count: 850,
                  like_count: 45,
                  comment_count: 6,
                  display_url: 'https://scontent.cdninstagram.com/p850.jpg',
                  caption: { text: 'Personal channel clip with 850 views' },
                  user: { username: 'personal_creator' },
                },
                {
                  code: 'PeRsOnAl4K_',
                  play_count: 4_200,
                  like_count: 210,
                  comment_count: 19,
                  display_url: 'https://scontent.cdninstagram.com/p4k.jpg',
                  caption: { text: 'Personal channel breakout with 4,200 views' },
                  user: { username: 'personal_creator' },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) =>
          `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );
    assert.equal(manualTrackRes.reels.length, 2);
    assert.equal(mock.reels.has('PeRsOnAl800'), true);
    assert.equal(mock.reels.has('PeRsOnAl4K_'), true);

    clearReelsServiceCachesForTests();
  });

  it('Zero 0-View Cards + 0-View Popular Search Creator Sync (Outcomes 1 & 2): rejects static photos/carousels & 0-view stubs, extracts fallback metrics when play_count is 0/null, converts 0-view Popular Search leads into verified /v1/instagram/user/reels?user_id=... syncs, and strictly filters 0-view rows out of queryReelsFeed', async () => {
    clearReelsServiceCachesForTests();

    // 1. Metric extraction when play_count is 0 or null on one field but video_view_count / edge counts are populated
    const extracted = parseSingleReelObject({
      shortcode: 'MeTrIcTeSt1',
      media_type: 2,
      product_type: 'clips',
      play_count: 0,
      video_play_count: null,
      video_view_count: 150_000,
      edge_media_preview_like: { count: 7_500 },
      edge_media_to_parent_comment: { count: 300 },
      display_url: 'https://scontent.cdninstagram.com/metric1.jpg',
      owner: { id: 987654321, username: 'reddigitalcinema', full_name: 'RED Digital Cinema' },
    });
    assert.ok(extracted);
    assert.equal(extracted?.views, 150_000);
    assert.equal(extracted?.likes, 7_500);
    assert.equal(extracted?.comments, 300);
    assert.equal(extracted?.engagementRate, 5.2);
    assert.equal(extracted?.creatorUserId, '987654321');

    // 2. Strict video-only gatekeeper rejects static photos and carousels even if view_count is present
    assert.equal(
      isInstagramReelNode({
        media_type: 1,
        type: 'photo',
        code: 'FaKePhOtO01',
        view_count: 50_000,
      }),
      false
    );
    assert.equal(
      isInstagramReelNode({
        media_type: 8,
        product_type: 'carousel_container',
        code: 'CaRoUsEl01_',
        view_count: 80_000,
      }),
      false
    );

    // 3. Popular Search with 0-view topic stubs (@reddigitalcinema with owner.id & @aputure.lighting with owner.username):
    // - NEVER saves the 0-view stubs or mirrors their covers to R2
    // - Automatically queues both creators into `creatorsToSync`
    // - Syncs them via `GET /v1/instagram/user/reels?user_id=${id}&require_play_counts=true` (falling back to `handle=${username}&require_play_counts=true`)
    // - Computes true `median_views`, `outlier_score`, and `engagement_rate`
    const mock = createMockSupabase({
      reels: [
        // Legacy 0-view row sitting in DB -> MUST be excluded by queryReelsFeed even when minViews = 0 ("All")!
        {
          shortcode: 'LeGaCyZeRo1',
          permalink: 'https://www.instagram.com/reel/LeGaCyZeRo1/',
          creator_handle: 'old_stub_account',
          title: 'Legacy 0-view stub',
          caption: 'Old stub',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/LeGaCyZeRo1.jpg',
          video_r2_url: null,
          video_cached: false,
          views: 0,
          likes: 0,
          comments: 0,
          outlier_score: null,
          engagement_rate: 0,
          posted_at: '2026-06-01T00:00:00Z',
          last_stats_refresh_at: '2026-06-01T00:00:00Z',
          niche_tags: ['cinema_cameras'],
        },
        // 6,500-view row sitting in DB -> excluded by default 10K feed floor, included only when user explicitly selects "All" (minViews: 0)
        {
          shortcode: 'SmAlLViEw6K',
          permalink: 'https://www.instagram.com/reel/SmAlLViEw6K/',
          creator_handle: 'indie_shooter',
          title: '6.5K indie camera test',
          caption: 'Indie test',
          thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/SmAlLViEw6K.jpg',
          video_r2_url: null,
          video_cached: false,
          views: 6_500,
          likes: 325,
          comments: 20,
          outlier_score: 1.3,
          engagement_rate: 0, // tests on-the-fly engagement_rate recomputation when > 0
          posted_at: '2026-06-02T00:00:00Z',
          last_stats_refresh_at: '2026-06-02T00:00:00Z',
          niche_tags: ['cinema_cameras'],
        },
      ],
    });

    const requestedEndpoints: string[] = [];
    const mirroredKeys: string[] = [];

    const batchRes = await runHighViewNicheDiscoveryBatch(
      {
        nicheLabel: 'Cinema Cameras',
        minViews: 25_000,
      },
      {
        supabase: mock.supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-live-key' },
        generateNicheKeywords: async () => ({
          keywords: ['cinema cameras'],
          subTags: ['red_cinema', 'camera_rigs'],
        }),
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          requestedEndpoints.push(href);

          if (href.includes('/v1/instagram/search/popular')) {
            return new Response(
              JSON.stringify({
                posts: [
                  // Static photo disguised in topic results -> rejected!
                  {
                    media_type: 1,
                    type: 'photo',
                    code: 'StAtIcGear1',
                    display_url: 'https://scontent.cdninstagram.com/static_gear.jpg',
                    owner: { id: '11111', username: 'photo_gear_page' },
                  },
                  // 0-view Popular Search stub #1 (@reddigitalcinema with owner.id = 44556677)
                  {
                    type: 'reel',
                    code: 'ReDStUb0001',
                    play_count: 0,
                    display_url: 'https://scontent.cdninstagram.com/red_stub.jpg',
                    caption: { text: 'V-RAPTOR X global shutter test' },
                    owner: { id: '44556677', username: 'reddigitalcinema' },
                  },
                  // 0-view Popular Search stub #2 (@aputure.lighting with owner.id = 88990011 where user_id call will fail and fall back to handle=aputure.lighting)
                  {
                    type: 'reel',
                    code: 'ApUtUrEStUb',
                    display_url: 'https://scontent.cdninstagram.com/aputure_stub.jpg',
                    caption: { text: 'STORM 1200x BLAIR light engine' },
                    owner: { id: '88990011', username: 'aputure.lighting' },
                  },
                ],
                cursor: 'cursor_cinema_2',
                suggested_terms: ['anamorphic rig'],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          if (
            href.includes('/v1/instagram/user/reels') &&
            href.includes('user_id=44556677') &&
            href.includes('require_play_counts=true')
          ) {
            return new Response(
              JSON.stringify({
                items: Array.from({ length: 6 }, (_, idx) => ({
                  media_type: 2,
                  product_type: 'clips',
                  code: `ReDReAl000${idx}`,
                  play_count: 50_000 + idx * 50_000, // 50K .. 300K
                  like_count: 3_500 + idx * 1_000,
                  comment_count: 120 + idx * 30,
                  display_url: `https://scontent.cdninstagram.com/red_real_${idx}.jpg`,
                  video_url: `https://video.cdninstagram.com/red_real_${idx}.mp4`,
                  caption: { text: `RED V-RAPTOR cinema breakdown #${idx}` },
                  user: {
                    id: '44556677',
                    username: 'reddigitalcinema',
                    full_name: 'RED Digital Cinema',
                  },
                })),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          if (
            href.includes('/v1/instagram/user/reels') &&
            href.includes('user_id=88990011')
          ) {
            // Simulate user_id lookup returning empty so fallback to handle=aputure.lighting is verified
            return new Response(JSON.stringify({ items: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }

          if (
            href.includes('/v1/instagram/user/reels') &&
            href.includes('handle=aputure.lighting') &&
            href.includes('require_play_counts=true')
          ) {
            return new Response(
              JSON.stringify({
                items: Array.from({ length: 6 }, (_, idx) => ({
                  media_type: 2,
                  product_type: 'clips',
                  code: `ApUtReAl00${idx}`,
                  play_count: 40_000 + idx * 40_000, // 40K .. 240K
                  like_count: 2_800 + idx * 800,
                  comment_count: 90 + idx * 20,
                  display_url: `https://scontent.cdninstagram.com/aputure_real_${idx}.jpg`,
                  video_url: `https://video.cdninstagram.com/aputure_real_${idx}.mp4`,
                  caption: { text: `Aputure cinematic lighting setup #${idx}` },
                  user: {
                    id: '88990011',
                    username: 'aputure.lighting',
                    full_name: 'Aputure Lighting',
                  },
                })),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }

          throw new Error(`Unexpected endpoint in 0-view lead test: ${href}`);
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) => {
          mirroredKeys.push(key);
          return `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`;
        },
      }
    );

    // Verify 0-view stubs and static photo were NEVER saved or mirrored to R2
    assert.equal(mock.reels.has('StAtIcGear1'), false);
    assert.equal(mock.reels.has('ReDStUb0001'), false);
    assert.equal(mock.reels.has('ApUtUrEStUb'), false);
    assert.equal(
      mirroredKeys.some(
        (k) =>
          k.includes('StAtIcGear1') || k.includes('ReDStUb0001') || k.includes('ApUtUrEStUb')
      ),
      false
    );

    // Verify both 0-view creator leads were synced via user_id (and handle fallback) and produced 12 verified high-view Reels
    assert.ok(
      requestedEndpoints.some(
        (u) => u.includes('/v1/instagram/user/reels?user_id=44556677&require_play_counts=true')
      )
    );
    assert.ok(
      requestedEndpoints.some(
        (u) =>
          u.includes(
            '/v1/instagram/user/reels?handle=aputure.lighting&require_play_counts=true'
          )
      )
    );
    assert.equal(batchRes.reels.length, 12);
    for (const r of batchRes.reels) {
      assert.ok((r.views ?? 0) >= 25_000);
      assert.ok(r.engagement_rate > 0);
      assert.ok(r.outlier_score !== null && r.outlier_score > 0);
      assert.equal(r.outlier_basis, 'creator');
      assert.equal(r.niche_tags?.[0], 'cinema_cameras');
    }

    // 4. Verify Strict Feed Query Filter (`queryReelsFeed`):
    // - Default discovery feed (`minViews` omitted -> defaults to 10,000) excludes both `LeGaCyZeRo1` (0 views) and `SmAlLViEw6K` (6,500 views)
    const defaultFeed = await queryReelsFeed(
      { tab: 'all', nicheKey: 'Cinema Cameras' },
      { supabase: mock.supabase }
    );
    assert.equal(defaultFeed.reels.length, 12);
    assert.equal(
      defaultFeed.reels.some((r) => r.shortcode === 'LeGaCyZeRo1' || r.shortcode === 'SmAlLViEw6K'),
      false
    );
    assert.equal(
      defaultFeed.reels.every((r) => (r.views ?? 0) >= 10_000 && r.engagement_rate > 0),
      true
    );

    // - Explicit "All" quality pill (`minViews: 0`) includes `SmAlLViEw6K` (6,500 views, with recomputed engagement_rate > 0)
    //   but STILL strictly excludes `LeGaCyZeRo1` (`views <= 0`)!
    const allQualityFeed = await queryReelsFeed(
      { tab: 'all', nicheKey: 'Cinema Cameras', minViews: 0 },
      { supabase: mock.supabase }
    );
    assert.equal(allQualityFeed.reels.length, 13);
    assert.equal(
      allQualityFeed.reels.some((r) => r.shortcode === 'LeGaCyZeRo1'),
      false
    );
    const smallRow = allQualityFeed.reels.find((r) => r.shortcode === 'SmAlLViEw6K');
    assert.ok(smallRow);
    assert.ok((smallRow?.engagement_rate || 0) > 0);
    assert.equal(
      allQualityFeed.reels.every((r) => (r.views ?? 0) > 0),
      true
    );

    clearReelsServiceCachesForTests();
  });
});

describe('Nullable Views, 503 Free Retry & Zero-Credit Self-Healing Stats', () => {
  it('Outcome 1: preserves missing counts as null, retries HTTP 503 once, excludes null/0 from medians, and formats missing metrics as —', async () => {
    clearReelsServiceCachesForTests();

    // 1. Parser extracts null when play count fields are absent (and supports nested xdt_shortcode_media + edge counts)
    const missingViewsParsed = parseSingleReelObject({
      media_type: 2,
      product_type: 'clips',
      code: 'NuLlViEw001',
      display_url: 'https://scontent.cdninstagram.com/null_cover.jpg',
      video_url: 'https://video.cdninstagram.com/null_vid.mp4',
      like_count: 1400,
      comment_count: 42,
      user: { username: 'null_creator' },
    });
    assert.ok(missingViewsParsed);
    assert.equal(missingViewsParsed?.views, null);
    assert.equal(missingViewsParsed?.likes, 1400);

    const nestedXdtParsed = parseSingleReelObject({
      data: {
        xdt_shortcode_media: {
          __typename: 'GraphVideo',
          is_video: true,
          shortcode: 'XdTNeStEd01',
          video_play_count: 912_400,
          edge_media_preview_like: { count: 18_500 },
          edge_media_to_parent_comment: { count: 310 },
          display_url: 'https://scontent.cdninstagram.com/xdt_cover.jpg',
          video_url: 'https://video.cdninstagram.com/xdt_vid.mp4',
          owner: { username: 'nested_creator' },
        },
      },
    });
    assert.ok(nestedXdtParsed);
    assert.equal(nestedXdtParsed?.views, 912_400);
    assert.equal(nestedXdtParsed?.likes, 18_500);
    assert.equal(nestedXdtParsed?.comments, 310);

    // 2. Median & merge safety + UI helpers
    assert.equal(computeMedianViews([100_000, null, 0, 200_000, 300_000]), 200_000);
    assert.equal(computeOutlierScore(null, 200_000), null);
    assert.equal(computeOutlierScore(0, 200_000), null);
    assert.equal(formatCompactMetric(null), '—');
    assert.equal(formatCompactMetric(0), '0');
    assert.equal(formatEngagementPercent(0, null), '—');
    assert.equal(formatEngagementPercent(0, 4_400_000, 0, 0), '—');
    assert.equal(formatEngagementPercent(2.1, 4_400_000, 0, 0), '—');
    assert.equal(formatEngagementPercent(3.5, 4_400_000, 150_000, 4_000), '3.5%');

    const existingPositive = mergeReelRow(null, {
      shortcode: 'PrOtEcT0001',
      views: 185_000,
      likes: 6_200,
      comments: 140,
      engagement_rate: computeEngagementRate(185_000, 6_200, 140) ?? 0,
    });
    const afterNullPatch = mergeReelRow(existingPositive, {
      shortcode: 'PrOtEcT0001',
      views: null,
    });
    const afterZeroPatch = mergeReelRow(existingPositive, {
      shortcode: 'PrOtEcT0001',
      views: 0,
    });
    assert.equal(afterNullPatch.views, 185_000);
    assert.equal(afterZeroPatch.views, 185_000);

    // 3. HTTP 503 automatic 1-time retry + enforce require_play_counts=true on /v1/instagram/user/reels
    const mock = createMockSupabase();
    mock.reels.set('NuLlDbRoW01', {
      shortcode: 'NuLlDbRoW01',
      permalink: buildCanonicalReelPermalink('NuLlDbRoW01'),
      creator_handle: 'null_test',
      title: 'Missing views row',
      caption: 'Should be excluded from discovery',
      thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/NuLlDbRoW01.jpg',
      video_r2_url: null,
      video_cached: false,
      views: null,
      likes: 0,
      comments: 0,
      engagement_rate: 0,
      outlier_score: null,
      outlier_basis: null,
      niche_tags: ['cinema_cameras'],
      source_type: 'niche_trend',
      media_unavailable: false,
      posted_at: '2026-01-10T00:00:00.000Z',
      last_stats_refresh_at: '2026-01-10T00:00:00.000Z',
      updated_at: '2026-01-10T00:00:00.000Z',
    });

    const requestedUrls: string[] = [];
    let reelsCalls = 0;

    const syncRes = await syncCreatorChannel(
      { handle: 'retry_creator' },
      {
        supabase: mock.supabase,
        retryDelayMs: 5,
        skipBackgroundWorkers: true,
        env: {
          SCRAPECREATORS_API_KEY: 'sc_test_retry',
          R2_ACCOUNT_ID: 'deadbeef000011112222333344445555',
          R2_ACCESS_KEY_ID: 'r2_key',
          R2_SECRET_ACCESS_KEY: 'r2_secret',
          R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
        } as NodeJS.ProcessEnv,
        fetchImpl: (async (url: string | URL) => {
          const href = String(url);
          requestedUrls.push(href);
          if (href.includes('/v1/instagram/profile?')) {
            return new Response(
              JSON.stringify({
                user: { id: '321321', username: 'retry_creator', full_name: 'Retry Creator', follower_count: 150_000 },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (href.includes('/v1/instagram/user/reels?')) {
            reelsCalls += 1;
            if (reelsCalls === 1) {
              return new Response(JSON.stringify({ error: 'Play counts temporarily unavailable' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
              });
            }
            return new Response(
              JSON.stringify({
                items: [
                  {
                    media_type: 2,
                    product_type: 'clips',
                    code: 'ReTrYReEl01',
                    play_count: 250_000,
                    like_count: 9_000,
                    comment_count: 210,
                    display_url: 'https://scontent.cdninstagram.com/retry1.jpg',
                    video_url: 'https://video.cdninstagram.com/retry1.mp4',
                  },
                  {
                    media_type: 2,
                    product_type: 'clips',
                    code: 'ReTrYReEl02',
                    display_url: 'https://scontent.cdninstagram.com/retry2.jpg',
                    video_url: 'https://video.cdninstagram.com/retry2.mp4',
                    like_count: 500,
                    comment_count: 12,
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          throw new Error(`Unexpected URL: ${href}`);
        }) as unknown as typeof fetch,
        mirrorImage: async (_src, key) => `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
      }
    );

    assert.equal(reelsCalls, 2);
    assert.ok(
      requestedUrls.some((u) => u.includes('/v1/instagram/user/reels?') && u.includes('require_play_counts=true'))
    );
    const syncedPositive = syncRes.reels.find((r) => r.shortcode === 'ReTrYReEl01');
    const syncedMissing = syncRes.reels.find((r) => r.shortcode === 'ReTrYReEl02');
    assert.equal(syncedPositive?.views, 250_000);
    assert.equal(syncedMissing?.views, null);
    assert.equal(syncRes.creator.median_views, 250_000);

    // Discovery feed query excludes null views (`NuLlDbRoW01`)
    const discoveryRes = await queryReelsFeed(
      { tab: 'all', nicheKey: 'Cinema Cameras', minViews: 0 },
      { supabase: mock.supabase }
    );
    assert.equal(discoveryRes.reels.some((r) => r.shortcode === 'NuLlDbRoW01'), false);

    clearReelsServiceCachesForTests();
  });

  it('Outcome 2: self-heals missing/zero stats during stream, thumb, AI breakdown, and performs live uncached manual refresh', async () => {
    clearReelsServiceCachesForTests();
    const mock = createMockSupabase();

    mock.creators.set('healer_creator', {
      handle: 'healer_creator',
      display_name: 'Healer Creator',
      full_name: 'Healer Creator',
      avatar_r2_url: null,
      followers_count: 200_000,
      median_views: 50_000,
      last_synced_at: '2026-01-10T00:00:00.000Z',
    });

    // Case A: Stream playback heals a null-views Reel
    mock.reels.set('HeAlStReAm1', {
      shortcode: 'HeAlStReAm1',
      permalink: buildCanonicalReelPermalink('HeAlStReAm1'),
      creator_handle: 'healer_creator',
      title: 'Lighting hack',
      caption: '',
      thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/HeAlStReAm1.jpg',
      video_r2_url: null,
      video_cached: false,
      views: null,
      likes: 0,
      comments: 0,
      engagement_rate: 0,
      outlier_score: null,
      outlier_basis: 'creator',
      niche_tags: ['lighting'],
      source_type: 'channel_sync',
      media_unavailable: false,
      posted_at: '2026-01-05T00:00:00.000Z',
      last_stats_refresh_at: '2026-01-05T00:00:00.000Z',
      updated_at: '2026-01-05T00:00:00.000Z',
    });

    // Case B: Thumb proxy lookup heals a 0-views Reel
    mock.reels.set('HeAlThUmB02', {
      shortcode: 'HeAlThUmB02',
      permalink: buildCanonicalReelPermalink('HeAlThUmB02'),
      creator_handle: 'healer_creator',
      title: 'Lens comparison',
      caption: '',
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      views: 0,
      likes: 0,
      comments: 0,
      engagement_rate: 0,
      outlier_score: null,
      outlier_basis: 'creator',
      niche_tags: ['lighting'],
      source_type: 'channel_sync',
      media_unavailable: false,
      posted_at: '2026-01-06T00:00:00.000Z',
      last_stats_refresh_at: '2026-01-06T00:00:00.000Z',
      updated_at: '2026-01-06T00:00:00.000Z',
    });

    // Case C: AI Analysis heals a null-views Reel
    mock.reels.set('HeAlAiBrK03', {
      shortcode: 'HeAlAiBrK03',
      permalink: buildCanonicalReelPermalink('HeAlAiBrK03'),
      creator_handle: 'healer_creator',
      title: 'Color grading workflow',
      caption: '',
      thumb_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/thumbs/HeAlAiBrK03.jpg',
      video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/HeAlAiBrK03.mp4',
      video_cached: true,
      views: null,
      likes: 0,
      comments: 0,
      engagement_rate: 0,
      outlier_score: null,
      outlier_basis: 'creator',
      niche_tags: ['lighting'],
      source_type: 'channel_sync',
      media_unavailable: false,
      transcript: 'Here is how I grade S-Log3 footage in 60 seconds.',
      posted_at: '2026-01-07T00:00:00.000Z',
      last_stats_refresh_at: '2026-01-07T00:00:00.000Z',
      updated_at: '2026-01-07T00:00:00.000Z',
    });

    const requestedUrls: string[] = [];
    const deps = {
      supabase: mock.supabase,
      skipBackgroundWorkers: true,
      dnsLookup: (async () => [{ address: '157.240.22.174', family: 4 }]) as never,
      env: {
        SCRAPECREATORS_API_KEY: 'sc_test_heal',
        R2_ACCOUNT_ID: 'deadbeef000011112222333344445555',
        R2_ACCESS_KEY_ID: 'r2_key',
        R2_SECRET_ACCESS_KEY: 'r2_secret',
        R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
      } as NodeJS.ProcessEnv,
      fetchImpl: (async (url: string | URL) => {
        const href = String(url);
        requestedUrls.push(href);
        if (href.includes('HeAlStReAm1')) {
          return new Response(
            JSON.stringify({
              data: {
                xdt_shortcode_media: {
                  __typename: 'GraphVideo',
                  is_video: true,
                  shortcode: 'HeAlStReAm1',
                  video_play_count: 150_000,
                  edge_media_preview_like: { count: 4_500 },
                  edge_media_to_parent_comment: { count: 95 },
                  display_url: 'https://scontent.cdninstagram.com/heal1.jpg',
                  video_url: 'https://video.cdninstagram.com/heal1.mp4',
                  edge_media_to_caption: { edges: [{ node: { text: 'Fresh streamed caption' } }] },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (href.includes('HeAlThUmB02')) {
          return new Response(
            JSON.stringify({
              media: {
                code: 'HeAlThUmB02',
                media_type: 2,
                play_count: 250_000,
                like_count: 8_200,
                comment_count: 140,
                display_url: 'https://scontent.cdninstagram.com/heal2.jpg',
                video_url: 'https://video.cdninstagram.com/heal2.mp4',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (href.includes('HeAlAiBrK03')) {
          const liveViews = href.includes('cache_max_age=') ? 320_000 : 410_000;
          return new Response(
            JSON.stringify({
              media: {
                code: 'HeAlAiBrK03',
                media_type: 2,
                play_count: liveViews,
                like_count: 12_000,
                comment_count: 260,
                display_url: 'https://scontent.cdninstagram.com/heal3.jpg',
                video_url: 'https://video.cdninstagram.com/heal3.mp4',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected URL: ${href}`);
      }) as unknown as typeof fetch,
      mirrorImage: async (_src: string | null | undefined, key: string) =>
        `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/${key}`,
    };

    const streamRes = await resolveReelStreamSource('HeAlStReAm1', {}, deps);
    assert.equal(streamRes.mode, 'proxy');
    assert.equal(streamRes.reel.views, 150_000);
    assert.equal(mock.reels.get('HeAlStReAm1')?.views, 150_000);
    assert.equal(mock.reels.get('HeAlStReAm1')?.outlier_score, 3);
    assert.ok((mock.reels.get('HeAlStReAm1')?.engagement_rate || 0) > 3);

    const thumbRes = await resolveReelThumbSource('HeAlThUmB02', deps);
    assert.equal(thumbRes?.mode, 'proxy');
    assert.equal(mock.reels.get('HeAlThUmB02')?.views, 250_000);
    assert.equal(mock.reels.get('HeAlThUmB02')?.outlier_score, 5);

    const aiRes = await analyzeReelWithAi('HeAlAiBrK03', {}, deps);
    assert.equal(aiRes.reel.views, 320_000);
    assert.equal(mock.reels.get('HeAlAiBrK03')?.views, 320_000);

    // Live uncached Refresh Stats omits cache_max_age and includes include_play_count=true
    const refreshed = await refreshSingleReelStats(
      'HeAlAiBrK03',
      { cacheMaxAge: null, live: true },
      deps
    );
    assert.equal(refreshed.views, 410_000);
    assert.equal(refreshed.outlier_score, 8.2);
    const liveCall = requestedUrls.find(
      (u) => u.includes('HeAlAiBrK03') && u.includes('include_play_count=true') && !u.includes('cache_max_age=')
    );
    assert.ok(liveCall, 'Expected live manual refresh request to omit cache_max_age and pass include_play_count=true');

    clearReelsServiceCachesForTests();
  });
});

describe('Discover vs For You ranking & Universal Search deadline cap', () => {
  it('returns genuinely distinct rankings for Discover vs For You (ignoring implicit radar profile on Discover, boosting DNA + tracked on For You)', async () => {
    clearReelsServiceCachesForTests();
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({
      creators: [
        {
          handle: 'broad_creator',
          full_name: 'Broad Creator',
          avatar_r2_url: null,
          followers_count: 500_000,
          median_views: 100_000,
          last_synced_at: nowIso,
        },
        {
          handle: 'dna_filmmaker',
          full_name: 'DNA Filmmaker',
          avatar_r2_url: null,
          followers_count: 120_000,
          median_views: 40_000,
          last_synced_at: nowIso,
        },
      ],
      trackedChannels: [
        { user_id: 'user_persp_1', creator_handle: 'dna_filmmaker' },
      ],
      radarProfiles: [
        {
          user_id: 'user_persp_1',
          niche_key: 'filmmaking',
          niche_label: 'Filmmaking',
          voice_summary: null,
          interest_tags: ['color grading', 'camera gear'],
          radar_status: 'ready',
          radar_seeded_count: 20,
          seeded_at: nowIso,
          radar_last_error: null,
          updated_at: nowIso,
        },
      ],
      reels: [
        {
          shortcode: 'BROAD_VIRAL_1',
          permalink: 'https://www.instagram.com/reel/BROAD_VIRAL_1/',
          creator_handle: 'broad_creator',
          title: '5 Morning Coffee Habits That Changed My Life',
          caption: 'Lifestyle morning routine productivity coffee',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 2_800_000,
          likes: 180_000,
          comments: 3_200,
          engagement_rate: 6.54,
          outlier_score: 28,
          niche_tags: ['lifestyle', 'morning_routine'],
          posted_at: '2026-06-14T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
        {
          shortcode: 'BROAD_VIRAL_2',
          permalink: 'https://www.instagram.com/reel/BROAD_VIRAL_2/',
          creator_handle: 'broad_creator',
          title: 'Quick Desk Setup Refresh',
          caption: 'Minimal desk workspace tour',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 1_900_000,
          likes: 110_000,
          comments: 1_400,
          engagement_rate: 5.86,
          outlier_score: 19,
          niche_tags: ['workspace', 'productivity'],
          posted_at: '2026-06-13T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
        {
          shortcode: 'DNA_FIT_1',
          permalink: 'https://www.instagram.com/reel/DNA_FIT_1/',
          creator_handle: 'dna_filmmaker',
          title: 'S-Log3 Color Grading Breakdown for Handheld Reels',
          caption: 'Filmmaking color grading camera gear cinematic lighting',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 420_000,
          likes: 34_000,
          comments: 820,
          engagement_rate: 8.29,
          outlier_score: 10.5,
          niche_tags: ['filmmaking', 'color grading'],
          trend_keywords: ['camera gear', 'color grading'],
          posted_at: '2026-06-14T08:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
        {
          shortcode: 'DNA_FIT_2',
          permalink: 'https://www.instagram.com/reel/DNA_FIT_2/',
          creator_handle: 'dna_filmmaker',
          title: 'Budget Lighting Rig for Talking Head Videos',
          caption: 'Filmmaking lighting key light softbox setup',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 310_000,
          likes: 22_000,
          comments: 490,
          engagement_rate: 7.25,
          outlier_score: 7.75,
          niche_tags: ['filmmaking', 'camera gear'],
          trend_keywords: ['filmmaking', 'lighting'],
          posted_at: '2026-06-12T08:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
    });

    const deps = {
      supabase: mock.supabase,
      skipBackgroundWorkers: true,
      nowMs: () => Date.parse(nowIso),
    };

    const discoverRes = await queryReelsFeed(
      {
        userId: 'user_persp_1',
        tab: 'all',
        perspective: 'discover',
        includeAllNiches: true,
        sortBy: 'fresh_mix',
        seed: 'persp-seed-1',
        limit: 10,
      },
      deps
    );

    const forYouRes = await queryReelsFeed(
      {
        userId: 'user_persp_1',
        tab: 'all',
        perspective: 'for_you',
        dnaKeywords: ['color grading', 'camera gear', 'filmmaking'],
        sortBy: 'fresh_mix',
        seed: 'persp-seed-1',
        limit: 10,
      },
      deps
    );

    // Discover must include broad non-filmmaking Reels (ignores user_radar_profiles.niche_key)
    const discoverCodes = discoverRes.reels.map((r) => r.shortcode);
    assert.ok(discoverCodes.includes('BROAD_VIRAL_1'), 'Discover should include broad lifestyle reels');
    assert.ok(discoverCodes.includes('DNA_FIT_1'), 'Discover should also include filmmaking reels');

    // For You must rank DNA-matched & tracked-creator Reels ahead
    assert.ok(forYouRes.reels.length >= 2);
    assert.equal(forYouRes.reels[0].shortcode, 'DNA_FIT_1');
    assert.notDeepEqual(
      discoverCodes.slice(0, 2),
      forYouRes.reels.slice(0, 2).map((r) => r.shortcode),
      'Discover and For You should produce distinct top rankings'
    );
  });

  it('aborts hanging upstream fetches within universalSearchDeadlineMs and returns local cached results cleanly', async () => {
    clearReelsServiceCachesForTests();
    const { runUniversalReelSearch } = await import('./reelsDatabaseService.ts');
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'LOCAL_CACHE_HIT_1',
          permalink: 'https://www.instagram.com/reel/LOCAL_CACHE_HIT_1/',
          creator_handle: 'film_school',
          title: 'Cinematic B-Roll Transitions Tutorial',
          caption: 'Easy b-roll speed ramp transitions',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 340_000,
          likes: 19_000,
          comments: 310,
          engagement_rate: 5.68,
          outlier_score: 4.2,
          niche_tags: ['filmmaking'],
          search_tags: ['b-roll transitions'],
          posted_at: '2026-06-10T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
    });

    const hangingFetch = ((_url: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }
      })) as unknown as typeof fetch;

    const startedAt = Date.now();
    const result = await runUniversalReelSearch(
      {
        userId: 'user_search_timeout',
        query: 'b-roll transitions',
        liveFirst: true,
        maxApiCalls: 2,
      },
      {
        supabase: mock.supabase,
        skipBackgroundWorkers: true,
        env: { SCRAPECREATORS_API_KEY: 'sc_timeout_test' } as NodeJS.ProcessEnv,
        fetchImpl: hangingFetch,
        scrapeTimeoutMs: 60,
        scrapeMaxAttempts: 1,
        retryDelayMs: 0,
        universalSearchDeadlineMs: 120,
      }
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Expected search to bail out rapidly under deadline, took ${elapsedMs}ms`);
    assert.ok(result.creditsUsed > 0, 'Should have attempted live call before aborting');
    assert.equal(result.reels.length, 1);
    assert.equal(result.reels[0].shortcode, 'LOCAL_CACHE_HIT_1');
    clearReelsServiceCachesForTests();
  });

  it('normalizes Popular Search query casing across pages and self-heals HTTP 400 cursor mismatches without warnings', async () => {
    clearReelsServiceCachesForTests();
    const mock = createMockSupabase({});
    // Seed a legacy mismatched cursor under lowercase key `marketing`
    mock.nicheLogs.set('marketing_growth', {
      niche_key: 'marketing_growth',
      niche_label: 'Marketing & Growth',
      query_cursors: { marketing: 'legacy_mismatched_cursor_Marketing' },
      used_queries: [],
      suggested_terms: [],
      snowball_handles: [],
      synced_handles: [],
      last_synced_at: new Date().toISOString(),
    });

    const requestedQueries: Array<{ query: string | null; cursor: string | null }> = [];
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((a) => String(a)).join(' '));
    };

    try {
      const batch = await batchMoreNicheReels(
        { nicheLabel: 'Marketing & Growth', minViews: 25_000 },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_cursor_test' } as NodeJS.ProcessEnv,
          fetchImpl: (async (url: string | URL) => {
            const parsedUrl = new URL(String(url));
            const q = parsedUrl.searchParams.get('query');
            const cur = parsedUrl.searchParams.get('cursor');
            requestedQueries.push({ query: q, cursor: cur });

            if (cur === 'legacy_mismatched_cursor_Marketing') {
              return new Response(
                JSON.stringify({ message: 'Cursor does not match the requested query' }),
                { status: 400, headers: { 'content-type': 'application/json' } }
              );
            }
            // Enforce strict case equality on subsequent cursor pagination just like live ScrapeCreators
            if (cur === 'fresh_cursor_marketing' && q !== 'marketing') {
              return new Response(
                JSON.stringify({ message: 'Cursor does not match the requested query' }),
                { status: 400, headers: { 'content-type': 'application/json' } }
              );
            }
            return new Response(
              JSON.stringify({
                posts: Array.from({ length: 12 }, (_, idx) => ({
                  type: 'reel',
                  code: `MkTgReEl${String(idx).padStart(2, '0')}_`,
                  play_count: 90_000 + idx * 10_000,
                  display_url: `https://scontent.cdninstagram.com/mktg_${idx}.jpg`,
                  caption: { text: `Marketing hook #${idx}` },
                  user: { username: `mktg_creator_${idx}`, follower_count: 40_000 },
                })),
                cursor: 'fresh_cursor_marketing',
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }) as unknown as typeof fetch,
          mirrorImage: async (_src, key) => `https://pub-123.r2.dev/${key}`,
        }
      );

      assert.equal(batch.reels.length, 12);
      assert.equal(requestedQueries[0]?.query, 'marketing');
      assert.equal(requestedQueries[0]?.cursor, 'legacy_mismatched_cursor_Marketing');
      assert.equal(requestedQueries[1]?.query, 'marketing');
      assert.equal(requestedQueries[1]?.cursor, null);
      assert.equal(
        warnings.some((w) => w.includes('Cursor does not match')),
        false,
        'Stale cursor mismatch should self-heal cleanly without logging a PopularSearch warning'
      );
      const updatedLog = mock.nicheLogs.get('marketing_growth');
      assert.equal(updatedLog?.query_cursors?.marketing, 'fresh_cursor_marketing');
    } finally {
      console.warn = origWarn;
      clearReelsServiceCachesForTests();
    }
  });

  it('propagates AllScrapeCreatorsKeysExhaustedError and AllScrapeCreatorsKeysRateLimitedError from loadMoreReelsFromApi and runUniversalReelSearch instead of faking end-of-feed', async () => {
    clearReelsServiceCachesForTests();
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'LOCAL_SEARCH_1',
          permalink: 'https://www.instagram.com/reel/LOCAL_SEARCH_1/',
          creator_handle: 'camera_nerds',
          title: 'Cinema Lighting Setup',
          caption: 'Cinema lighting key light tutorial',
          thumb_r2_url: null,
          video_r2_url: null,
          video_cached: false,
          views: 250_000,
          likes: 12_000,
          comments: 190,
          engagement_rate: 4.88,
          outlier_score: 3.1,
          niche_tags: ['filmmaking'],
          search_tags: ['cinema lighting'],
          posted_at: '2026-06-12T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
    });

    try {
      // 1. loadMoreReelsFromApi must throw 402 AllScrapeCreatorsKeysExhaustedError (not exhausted: true with 0 reels)
      await assert.rejects(
        () =>
          loadMoreReelsFromApi(
            {
              userId: 'user_exhausted',
              tab: 'all',
              nicheKey: 'filmmaking',
              nicheLabel: 'Filmmaking',
              page: 2,
              minViews: 25_000,
            },
            {
              supabase: mock.supabase,
              skipBackgroundWorkers: true,
              env: { SCRAPECREATORS_API_KEY: 'sc_exhausted_test' } as NodeJS.ProcessEnv,
              fetchImpl: async () =>
                new Response(JSON.stringify({ message: 'Credits exhausted' }), {
                  status: 402,
                  headers: { 'content-type': 'application/json' },
                }),
            }
          ),
        (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError && err.statusCode === 402
      );

      // 2. loadMoreReelsFromApi must throw 429 AllScrapeCreatorsKeysRateLimitedError when rate limited
      await assert.rejects(
        () =>
          loadMoreReelsFromApi(
            {
              userId: 'user_rl',
              tab: 'all',
              nicheKey: 'filmmaking',
              nicheLabel: 'Filmmaking',
              page: 3,
              minViews: 25_000,
            },
            {
              supabase: mock.supabase,
              skipBackgroundWorkers: true,
              env: { SCRAPECREATORS_API_KEY: 'sc_rl_test' } as NodeJS.ProcessEnv,
              fetchImpl: async () =>
                new Response(JSON.stringify({ message: 'Too many requests' }), {
                  status: 429,
                  headers: { 'content-type': 'application/json', 'retry-after': '15' },
                }),
            }
          ),
        (err: unknown) =>
          err instanceof AllScrapeCreatorsKeysRateLimitedError && err.statusCode === 429
      );

      // 3. runUniversalReelSearch with excludeShortcodes (load more) throws 402 when live search hits exhausted keys
      await assert.rejects(
        () =>
          runUniversalReelSearch(
            {
              userId: 'user_exhausted',
              query: 'cinema lighting',
              liveFirst: true,
              excludeShortcodes: ['LOCAL_SEARCH_1'],
            },
            {
              supabase: mock.supabase,
              skipBackgroundWorkers: true,
              env: { SCRAPECREATORS_API_KEY: 'sc_exhausted_test' } as NodeJS.ProcessEnv,
              fetchImpl: async () =>
                new Response(JSON.stringify({ message: 'Credits exhausted' }), {
                  status: 402,
                  headers: { 'content-type': 'application/json' },
                }),
            }
          ),
        (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
      );

      // 4. Initial search returning local cache filler sets keyExhausted: true when live fetch hit exhausted keys
      const searchWithFallback = await runUniversalReelSearch(
        {
          userId: 'user_exhausted',
          query: 'cinema lighting',
          liveFirst: true,
        },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_exhausted_test' } as NodeJS.ProcessEnv,
          fetchImpl: async () =>
            new Response(JSON.stringify({ message: 'Credits exhausted' }), {
              status: 402,
              headers: { 'content-type': 'application/json' },
            }),
        }
      );
      assert.equal(searchWithFallback.reels.length, 1);
      assert.equal(searchWithFallback.keyExhausted, true);
      assert.equal(searchWithFallback.rateLimited, false);
    } finally {
      clearReelsServiceCachesForTests();
    }
  });
});

describe('VideoRadar Discover Multi-Query Batching, Cache Top-Up, Format Steering & Key Exhaustion', () => {
  it('keeps 1 matching cached reel and tops up via live ScrapeCreators pulls in the same request instead of returning cache-only', async () => {
    clearReelsServiceCachesForTests();
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'PARTIAL_CACHE_1',
          permalink: 'https://www.instagram.com/reel/PARTIAL_CACHE_1/',
          creator_handle: 'chef_cached',
          title: 'Heres why sourdough fails at home',
          caption: 'Unpopular opinion on fermentation and starter timing',
          thumb_r2_url: 'https://pub-123.r2.dev/thumbs/PARTIAL_CACHE_1.jpg',
          video_r2_url: null,
          video_cached: false,
          views: 420_000,
          likes: 21_000,
          comments: 310,
          engagement_rate: 5.07,
          outlier_score: 6.2,
          niche_tags: ['discover_cross_niche', 'filmmaking'],
          search_tags: ['fmt:talking_head'],
          posted_at: '2026-06-10T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
    });
    mock.nicheLogs.set('filmmaking', {
      niche_key: 'filmmaking',
      niche_label: 'Filmmaking',
      generated_keywords: ['filmmaking'],
      sub_tags: ['filmmaking'],
      query_cursors: {},
      used_queries: [],
      suggested_terms: [],
      snowball_handles: [],
      synced_handles: [],
      last_synced_at: nowIso,
    });

    let liveFetchCount = 0;
    try {
      const scoutRes = await scoutNicheReels(
        { nicheLabel: 'Filmmaking', minViews: 25_000 },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          nowMs: () => Date.parse(nowIso),
          env: { SCRAPECREATORS_API_KEY: 'sc_topup_test' } as NodeJS.ProcessEnv,
          mirrorImage: async (_src, key) => `https://pub-123.r2.dev/${key}`,
          fetchImpl: (async () => {
            liveFetchCount += 1;
            return new Response(
              JSON.stringify({
                posts: Array.from({ length: 10 }, (_, idx) => ({
                  type: 'reel',
                  code: `LIVE_TOPUP_${liveFetchCount}_${idx}`,
                  play_count: 140_000 + idx * 10_000,
                  display_url: `https://scontent.cdninstagram.com/topup_${idx}.jpg`,
                  caption: { text: `Heres why camera framing #${idx} holds retention` },
                  user: { username: `film_topup_${idx}`, follower_count: 55_000 },
                })),
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }) as unknown as typeof fetch,
        }
      );

      assert.ok(liveFetchCount >= 1, 'Should automatically trigger live pull when cache has only 1 reel');
      assert.equal(scoutRes.fromCache, false);
      assert.equal(scoutRes.cacheCount, 1);
      assert.ok((scoutRes.liveCount || 0) >= 8);
      assert.ok(scoutRes.reels.some((r) => r.shortcode === 'PARTIAL_CACHE_1'));
      assert.ok(scoutRes.reels.length >= 9);
      assert.equal(scoutRes.hasMore, true);
    } finally {
      clearReelsServiceCachesForTests();
    }
  });

  it('rotates across multiple queries within 4-call cap when /trending returns 503 and Query 1 returns 0 format matches, keeping hasMore=true and never repeating on Try Fresh Pull', async () => {
    clearReelsServiceCachesForTests();
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({});
    const requestedUrls: string[] = [];
    let callIndex = 0;

    try {
      const firstBatch = await loadMoreReelsFromApi(
        {
          userId: 'user_discover_rotate',
          tab: 'all',
          perspective: 'discover',
          videoFormat: 'talking_head',
          creatorDna: { primaryNiche: 'AI SaaS Automation' },
          nicheLabel: 'Cross-Niche Viral Formats',
          page: 1,
          minViews: 25_000,
          excludeShortcodes: [],
        },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          scrapeMaxAttempts: 1,
          nowMs: () => Date.parse(nowIso),
          env: { SCRAPECREATORS_API_KEY: 'sc_discover_rotate' } as NodeJS.ProcessEnv,
          mirrorImage: async (_src, key) => `https://pub-123.r2.dev/${key}`,
          fetchImpl: (async (url: string | URL) => {
            const urlStr = String(url);
            requestedUrls.push(urlStr);
            callIndex += 1;

            // Call 1: /v1/instagram/reels/trending -> 503 Service Unavailable
            if (urlStr.includes('/v1/instagram/reels/trending')) {
              return new Response(JSON.stringify({ message: 'Upstream temporarily unavailable' }), {
                status: 503,
                headers: { 'content-type': 'application/json' },
              });
            }

            // Call 2 (Popular Search Query 1): returns 0 talking_head matches (all cinematic broll)
            if (urlStr.includes('/v1/instagram/search/popular')) {
              return new Response(
                JSON.stringify({
                  posts: Array.from({ length: 5 }, (_, idx) => ({
                    type: 'reel',
                    code: `NO_MATCH_BROLL_${idx}`,
                    play_count: 250_000,
                    display_url: `https://scontent.cdninstagram.com/nomatch_${idx}.jpg`,
                    caption: { text: `Cinematic b-roll speed ramp shot on Sony FX3 #${idx}` },
                    user: { username: `broll_creator_${idx}`, follower_count: 50_000 },
                  })),
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
              );
            }

            // Call 3 (/v2/instagram/reels/search Query 2): returns 0 talking_head matches
            if (callIndex === 3) {
              return new Response(
                JSON.stringify({
                  reels: Array.from({ length: 4 }, (_, idx) => ({
                    code: `Q2_BROLL_${idx}`,
                    play_count: 310_000,
                    display_url: `https://scontent.cdninstagram.com/q2_${idx}.jpg`,
                    caption: `Color grading LUT pack transition #${idx}`,
                    user: { username: `grade_creator_${idx}` },
                  })),
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
              );
            }

            // Call 4 (/v2/instagram/reels/search Query 3): returns 8 strong talking_head cross-niche matches
            return new Response(
              JSON.stringify({
                reels: Array.from({ length: 8 }, (_, idx) => ({
                  code: `TH_MATCH_${callIndex}_${idx}`,
                  play_count: 480_000 + idx * 15_000,
                  display_url: `https://scontent.cdninstagram.com/th_${idx}.jpg`,
                  caption: `Heres why unpopular opinion on architecture and psychology works #${idx}`,
                  user: { username: `speaker_${callIndex}_${idx}` },
                })),
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }) as unknown as typeof fetch,
        }
      );

      assert.ok(firstBatch.creditsUsed <= 4, `Expected <= 4 upstream calls, got ${firstBatch.creditsUsed}`);
      assert.ok(requestedUrls.length <= 4, `Expected <= 4 HTTP requests, got ${requestedUrls.length}`);
      assert.equal(requestedUrls.some((u) => /talking[\s+%20_-]*head/i.test(u)), false);
      assert.ok(firstBatch.reels.length >= 6, `Expected rotated Query 3 to fill batch, got ${firstBatch.reels.length}`);
      assert.equal(firstBatch.hasMore, true);
      assert.equal(firstBatch.exhausted, false);
      assert.ok((firstBatch.remainingQueries || 0) > 0);
      assert.ok((firstBatch.queriesTried || []).length >= 3);

      // Now simulate Try Fresh Pull: must skip /trending cooldown and NOT repeat the same v2 query
      const freshUrls: string[] = [];
      const freshPullRes = await loadMoreReelsFromApi(
        {
          userId: 'user_discover_rotate',
          tab: 'all',
          perspective: 'discover',
          videoFormat: 'talking_head',
          creatorDna: { primaryNiche: 'AI SaaS Automation' },
          nicheLabel: 'Cross-Niche Viral Formats',
          page: 11,
          minViews: 25_000,
          excludeShortcodes: firstBatch.reels.map((r) => r.shortcode),
          freshPull: true,
        },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          nowMs: () => Date.parse(nowIso),
          env: { SCRAPECREATORS_API_KEY: 'sc_discover_rotate' } as NodeJS.ProcessEnv,
          mirrorImage: async (_src, key) => `https://pub-123.r2.dev/${key}`,
          fetchImpl: (async (url: string | URL) => {
            const urlStr = String(url);
            freshUrls.push(urlStr);
            return new Response(
              JSON.stringify({
                reels: Array.from({ length: 12 }, (_, idx) => ({
                  code: `FRESH_TH_${idx}`,
                  play_count: 550_000 + idx * 10_000,
                  display_url: `https://scontent.cdninstagram.com/fresh_${idx}.jpg`,
                  caption: `Nobody talks about this unpopular opinion in cooking #${idx}`,
                  user: { username: `fresh_chef_${idx}` },
                })),
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }) as unknown as typeof fetch,
        }
      );

      assert.equal(
        freshUrls.some((u) => u.includes('/v1/instagram/reels/trending')),
        false,
        'Try Fresh Pull should skip /trending and go straight to fresh search queries'
      );
      assert.equal(freshPullRes.reels.length, 12);
      assert.equal(freshPullRes.hasMore, true);
    } finally {
      clearReelsServiceCachesForTests();
    }
  });

  it('surfaces keysExhausted=true alongside 1 unseen cached reel instead of falsely reporting end-of-results', async () => {
    clearReelsServiceCachesForTests();
    const nowIso = '2026-06-15T12:00:00.000Z';
    const mock = createMockSupabase({
      reels: [
        {
          shortcode: 'ONLY_CACHED_TALKING_1',
          permalink: 'https://www.instagram.com/reel/ONLY_CACHED_TALKING_1/',
          creator_handle: 'chef_speaker',
          title: 'Heres why restaurants fail in year one',
          caption: 'Unpopular opinion nobody talks about in hospitality',
          thumb_r2_url: 'https://pub-123.r2.dev/thumbs/ONLY_CACHED_TALKING_1.jpg',
          video_r2_url: null,
          video_cached: false,
          views: 310_000,
          likes: 18_000,
          comments: 290,
          engagement_rate: 5.89,
          outlier_score: 5.4,
          niche_tags: ['discover_cross_niche'],
          search_tags: ['fmt:talking_head'],
          posted_at: '2026-06-11T10:00:00.000Z',
          last_stats_refresh_at: nowIso,
          updated_at: nowIso,
        },
      ],
    });

    try {
      const res = await loadMoreReelsFromApi(
        {
          userId: 'user_exhausted_cached',
          tab: 'all',
          perspective: 'discover',
          videoFormat: 'talking_head',
          nicheLabel: 'Cross-Niche Viral Formats',
          page: 1,
          minViews: 25_000,
          excludeShortcodes: [],
        },
        {
          supabase: mock.supabase,
          skipBackgroundWorkers: true,
          nowMs: () => Date.parse(nowIso),
          env: { SCRAPECREATORS_API_KEY: 'sc_exhausted_cached' } as NodeJS.ProcessEnv,
          fetchImpl: async () =>
            new Response(JSON.stringify({ message: 'Credits exhausted' }), {
              status: 402,
              headers: { 'content-type': 'application/json' },
            }),
        }
      );

      assert.equal(res.reels.length, 1);
      assert.equal(res.reels[0].shortcode, 'ONLY_CACHED_TALKING_1');
      assert.equal(res.keysExhausted, true);
      assert.equal(res.keyExhausted, true);
      assert.equal(res.hasMore, false);
      assert.equal(res.cacheCount, 1);
      assert.equal(res.liveCount, 0);
    } finally {
      clearReelsServiceCachesForTests();
    }
  });

  it('caches fetched transcripts in global_reels even when the reel was not pre-inserted', async () => {
    const mock = createMockSupabase();
    let fetchCalls = 0;
    const nowIso = '2026-12-16T18:00:00.000Z';

    const first = await ensureReelTranscript('https://www.instagram.com/reel/UNINS01/', {
      supabase: mock.supabase,
      skipBackgroundWorkers: true,
      nowMs: () => Date.parse(nowIso),
      env: { SCRAPECREATORS_API_KEY: 'sc_transcript_test' } as NodeJS.ProcessEnv,
      fetchImpl: async () => {
        fetchCalls += 1;
        return new Response(
          JSON.stringify({ transcript: 'Turn off your overhead lights before hitting record.' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      },
    });

    assert.equal(fetchCalls, 1);
    assert.equal(first.cached, false);
    assert.equal(first.transcript, 'Turn off your overhead lights before hitting record.');
    assert.ok(first.reel);
    assert.equal(first.reel?.shortcode, 'UNINS01');
    assert.equal(
      mock.reels.get('UNINS01')?.transcript,
      'Turn off your overhead lights before hitting record.'
    );

    const second = await ensureReelTranscript('UNINS01', {
      supabase: mock.supabase,
      skipBackgroundWorkers: true,
      nowMs: () => Date.parse(nowIso),
      env: { SCRAPECREATORS_API_KEY: 'sc_transcript_test' } as NodeJS.ProcessEnv,
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('Should not re-fetch cached transcript');
      },
    });

    assert.equal(fetchCalls, 1);
    assert.equal(second.cached, true);
    assert.equal(second.transcript, 'Turn off your overhead lights before hitting record.');
  });
});

