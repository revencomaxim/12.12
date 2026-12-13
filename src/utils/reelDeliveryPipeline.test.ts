import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearReelsServiceCachesForTests,
  extractBestMp4VideoUrl,
  parseSingleReelObject,
  ReelStreamUnavailableError,
  resolveReelStreamSource,
  STREAM_SCRAPECREATORS_TIMEOUT_MS,
  STREAM_UPSTREAM_HEADERS_TIMEOUT_MS,
} from '../services/reelsDatabaseService';
import {
  clearR2VideoMirrorCachesForTests,
  enqueueReelVideoMirrorToR2,
  MAX_CONCURRENT_R2_VIDEO_MIRRORS,
  MAX_MIRROR_VIDEO_BYTES,
} from '../../server/r2VideoMirror';
import {
  buildCleanUpstreamVideoHeaders,
  buildScrapeCreatorsPostPath,
  buildScrapeCreatorsUserReelsFallbackPath,
  extractCanonicalInstagramShortcode,
  extractVideoUrlFromDashManifest,
  formatScNoVideoUrlDiagnosticLine,
  isInstagramCdnUrlExpired,
  isPolarisSyntheticId,
  isValidDirectR2VideoUrl,
  isValidUpstreamVideoResponse,
  NEGATIVE_STREAM_CACHE_TTL_MS,
  parseInstagramCdnExpiryMs,
  resolveCanonicalShortcodeFromRecord,
  STREAM_CACHED_IG_PROBE_TIMEOUT_MS,
  unescapeInstagramMediaUrl,
} from '../../server/reelMediaResolver';
import { mergeDeduplicatedReels } from './videoRadarStateUtils';
import {
  appendCacheBusterToProxyUrl,
  classifyMountedVideoPlaybackError,
  computeRemainingColdDeadlineMs,
  formatReelPlaybackErrorMessage,
  getFastReelPlaybackUrl,
  PHOTO_ONLY_UNAVAILABLE_MESSAGE,
  REEL_COLD_LOAD_DEADLINE_MS,
  resolveFreshRecoveryDetailed,
  resolveFreshRecoveryVideoUrl,
  shouldAttemptSilentFreshRecovery,
} from '../hooks/useReelVideoPlayback';
import { resolveReelPlaybackUrl } from './mediaProxy';
import {
  clearClientVideoPrewarmerForTests,
  getActivePrewarmShortcodeForTests,
  getCachedResolvedReelPlayback,
  isDesktopFinePointerDevice,
  releasePrewarmForReel,
  rememberResolvedReelPlayback,
  resolveReelPlaybackDetailed,
  resolveReelPlaybackEndpoint,
} from './videoPrewarmer';

test('extractBestMp4VideoUrl handles all IG/ScrapeCreators JSON shapes and prefers H.264 MP4', () => {
  assert.equal(
    extractBestMp4VideoUrl({ videoUrl: 'https://scontent.cdninstagram.com/v/direct-camel.mp4' }),
    'https://scontent.cdninstagram.com/v/direct-camel.mp4'
  );

  assert.equal(
    extractBestMp4VideoUrl({
      data: {
        xdt_shortcode_media: {
          video_url: 'https://scontent.cdninstagram.com/v/xdt.mp4',
        },
      },
    }),
    'https://scontent.cdninstagram.com/v/xdt.mp4'
  );

  assert.equal(
    extractBestMp4VideoUrl({
      data: {
        shortcode_media: {
          video_url: 'https://scontent.cdninstagram.com/v/shortcode.mp4',
        },
      },
    }),
    'https://scontent.cdninstagram.com/v/shortcode.mp4'
  );

  // Prefers H.264 MP4 over VP9 / DASH in items[0].video_versions
  assert.equal(
    extractBestMp4VideoUrl({
      items: [
        {
          video_versions: [
            { url: 'https://scontent.cdninstagram.com/v/stream.mpd', codec: 'vp9', width: 1080 },
            { url: 'https://scontent.cdninstagram.com/v/best-h264.mp4', codec: 'avc1.64001f', type: 101, width: 720 },
          ],
        },
      ],
    }),
    'https://scontent.cdninstagram.com/v/best-h264.mp4'
  );

  // Nested reel wrapper
  assert.equal(
    extractBestMp4VideoUrl({
      reel: { video_url: 'https://scontent.cdninstagram.com/v/reel-nested.mp4' },
    }),
    'https://scontent.cdninstagram.com/v/reel-nested.mp4'
  );

  // Video slide inside edge_sidecar_to_children (skipping leading static image slide)
  assert.equal(
    extractBestMp4VideoUrl({
      data: {
        shortcode_media: {
          edge_sidecar_to_children: {
            edges: [
              { node: { is_video: false, display_url: 'https://scontent.cdninstagram.com/v/photo.jpg' } },
              { node: { is_video: true, video_url: 'https://scontent.cdninstagram.com/v/slide-video.mp4' } },
            ],
          },
        },
      },
    }),
    'https://scontent.cdninstagram.com/v/slide-video.mp4'
  );

  // Video slide inside carousel_media
  assert.equal(
    extractBestMp4VideoUrl({
      carousel_media: [
        { media_type: 1, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/v/img.jpg' }] } },
        { media_type: 2, video_versions: [{ url: 'https://scontent.cdninstagram.com/v/carousel-clip.mp4', type: 102 }] },
      ],
    }),
    'https://scontent.cdninstagram.com/v/carousel-clip.mp4'
  );
});

test('resolveReelStreamSource uses separate connect timeouts, falls back from /reel/ to /p/, and bypasses negative cache on forceFresh', async () => {
  clearReelsServiceCachesForTests();
  assert.equal(STREAM_CACHED_IG_PROBE_TIMEOUT_MS, 1_500);
  assert.equal(STREAM_SCRAPECREATORS_TIMEOUT_MS, 10_000);
  assert.equal(STREAM_UPSTREAM_HEADERS_TIMEOUT_MS, 6_000);

  const mockSupabase = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return { data: null, error: null };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof resolveReelStreamSource>[2]>['supabase'];

  const requestedUrls: string[] = [];
  const mockFetch = (async (rawUrl: string | URL) => {
    const urlStr = String(rawUrl);
    requestedUrls.push(urlStr);
    if (urlStr.includes(encodeURIComponent('https://www.instagram.com/reel/PoStFaLlBk1/'))) {
      // Simulate `/reel/` returning empty metadata while `/p/` has the video
      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (urlStr.includes(encodeURIComponent('https://www.instagram.com/p/PoStFaLlBk1/'))) {
      return new Response(
        JSON.stringify({
          data: {
            shortcode_media: {
              shortcode: 'PoStFaLlBk1',
              video_url: 'https://scontent.cdninstagram.com/v/fallback-post.mp4',
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ data: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const mockDns = async () => [{ address: '157.240.22.174', family: 4 }];

  const resolved = await resolveReelStreamSource(
    'PoStFaLlBk1',
    {},
    {
      supabase: mockSupabase,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_test' } as NodeJS.ProcessEnv,
      fetchImpl: mockFetch,
      dnsLookup: mockDns,
    }
  );

  assert.equal(resolved.mode, 'proxy');
  assert.equal(resolved.upstreamVideoUrl, 'https://scontent.cdninstagram.com/v/fallback-post.mp4');
  assert.equal(requestedUrls.length, 2, 'Expected /reel/ attempt followed by /p/ fallback');

  // Negative cache test: 410 is cached, then bypassed cleanly on forceFresh=true
  let deadCalls = 0;
  const deadFetch = (async () => {
    deadCalls += 1;
    if (deadCalls <= 2) {
      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        data: {
          xdt_shortcode_media: {
            shortcode: 'NeGcAcHe123',
            video_url: 'https://scontent.cdninstagram.com/v/recovered.mp4',
          },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  await assert.rejects(
    async () =>
      resolveReelStreamSource(
        'NeGcAcHe123',
        {},
        {
          supabase: mockSupabase,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_test' } as NodeJS.ProcessEnv,
          fetchImpl: deadFetch,
          dnsLookup: mockDns,
        }
      ),
    (err: unknown) => err instanceof ReelStreamUnavailableError && err.statusCode === 410
  );
  const callsAfterFirstFail = deadCalls;

  // Second non-fresh call hits negative cache (0 new ScrapeCreators fetches)
  await assert.rejects(
    async () =>
      resolveReelStreamSource(
        'NeGcAcHe123',
        {},
        {
          supabase: mockSupabase,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_test' } as NodeJS.ProcessEnv,
          fetchImpl: deadFetch,
          dnsLookup: mockDns,
        }
      ),
    (err: unknown) => err instanceof ReelStreamUnavailableError && err.statusCode === 410
  );
  assert.equal(deadCalls, callsAfterFirstFail);

  // forceFresh bypasses negative cache and recovers
  const recovered = await resolveReelStreamSource(
    'NeGcAcHe123',
    { forceFresh: true },
    {
      supabase: mockSupabase,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_test' } as NodeJS.ProcessEnv,
      fetchImpl: deadFetch,
      dnsLookup: mockDns,
    }
  );
  assert.equal(recovered.mode, 'proxy');
  assert.equal(recovered.upstreamVideoUrl, 'https://scontent.cdninstagram.com/v/recovered.mp4');
  clearReelsServiceCachesForTests();
});

test('enqueueReelVideoMirrorToR2 enforces max 3 concurrency, dedupes shortcodes, and skips >25MB or non-video', async () => {
  clearR2VideoMirrorCachesForTests();
  assert.equal(MAX_CONCURRENT_R2_VIDEO_MIRRORS, 3);
  assert.equal(MAX_MIRROR_VIDEO_BYTES, 25 * 1024 * 1024);

  const testEnv = {
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.com',
    R2_UPLOAD_SECRET: 'test-secret',
    R2_PUBLIC_BASE_URL: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev',
  } as NodeJS.ProcessEnv;
  const mockDns = async () => [{ address: '157.240.22.174', family: 4 }];

  let activeDownloads = 0;
  let peakDownloads = 0;
  const mirroredCodes: string[] = [];

  const mockFetch = (async (rawUrl: string | URL) => {
    const urlStr = String(rawUrl);
    if (urlStr.includes('html-page')) {
      return new Response('<html>not a video</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    if (urlStr.includes('too-big')) {
      return new Response(new Uint8Array(16), {
        status: 200,
        headers: {
          'content-type': 'video/mp4',
          'content-length': String(MAX_MIRROR_VIDEO_BYTES + 1024),
        },
      });
    }
    activeDownloads += 1;
    peakDownloads = Math.max(peakDownloads, activeDownloads);
    await new Promise((r) => setTimeout(r, 25));
    activeDownloads -= 1;
    // Minimal MP4 ftyp header bytes
    const mp4Bytes = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    return new Response(mp4Bytes, {
      status: 200,
      headers: {
        'content-type': 'video/mp4',
        'content-length': String(mp4Bytes.byteLength),
      },
    });
  }) as unknown as typeof fetch;

  const mockUpload = async (params: { shortcode: string }) =>
    `https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/${params.shortcode}.mp4`;

  // Skip non-video & >25MB
  const skippedHtml = await enqueueReelVideoMirrorToR2('SkipHtml1', {
    sourceUrl: 'https://scontent.cdninstagram.com/v/html-page.mp4',
    env: testEnv,
    fetchImpl: mockFetch,
    dnsLookup: mockDns,
    uploadBufferFn: mockUpload,
  });
  assert.equal(skippedHtml, null);

  const skippedBig = await enqueueReelVideoMirrorToR2('SkipBig01', {
    sourceUrl: 'https://scontent.cdninstagram.com/v/too-big.mp4',
    env: testEnv,
    fetchImpl: mockFetch,
    dnsLookup: mockDns,
    uploadBufferFn: mockUpload,
  });
  assert.equal(skippedBig, null);

  // Queue 6 items + duplicate of item 1 -> peak concurrency must stay <= 3
  const codes = ['MirrCode1', 'MirrCode2', 'MirrCode3', 'MirrCode4', 'MirrCode5', 'MirrCode6'];
  const dupPromise = enqueueReelVideoMirrorToR2('MirrCode1', {
    sourceUrl: 'https://scontent.cdninstagram.com/v/MirrCode1.mp4',
    env: testEnv,
    fetchImpl: mockFetch,
    dnsLookup: mockDns,
    uploadBufferFn: mockUpload,
    onMirrored: (sc) => {
      mirroredCodes.push(sc);
    },
  });
  const allPromises = codes.map((sc) =>
    enqueueReelVideoMirrorToR2(sc, {
      sourceUrl: `https://scontent.cdninstagram.com/v/${sc}.mp4`,
      env: testEnv,
      fetchImpl: mockFetch,
      dnsLookup: mockDns,
      uploadBufferFn: mockUpload,
      onMirrored: (code) => {
        mirroredCodes.push(code);
      },
    })
  );

  const results = await Promise.all([dupPromise, ...allPromises]);
  assert.equal(results[0], results[1], 'Duplicate shortcode enqueue must share same in-flight promise');
  assert.ok(peakDownloads <= MAX_CONCURRENT_R2_VIDEO_MIRRORS, `Peak concurrency ${peakDownloads} exceeded 3`);
  assert.equal(mirroredCodes.length, 6, 'Each unique shortcode should mirror and invoke onMirrored once');
  clearR2VideoMirrorCachesForTests();
});

test('client videoPrewarmer & resolveReelPlaybackUrl prefer direct R2 edge URLs, dedupe /resolve, and stay disabled on mobile/non-desktop', async () => {
  clearClientVideoPrewarmerForTests();
  assert.equal(isDesktopFinePointerDevice(), false);

  // Before resolve, non-R2 reel falls back to /api/reels/:shortcode/stream
  assert.equal(
    resolveReelPlaybackUrl({ shortcode: 'NoR2Yet01', video_r2_url: null, video_cached: false }),
    '/api/reels/NoR2Yet01/stream'
  );

  // Direct R2 on reel object -> zero proxy hop
  const directR2 = 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/HasR2Now1.mp4';
  assert.equal(
    resolveReelPlaybackUrl({ shortcode: 'HasR2Now1', video_r2_url: directR2, video_cached: true }),
    directR2
  );

  // Deduped /resolve call upgrades client cache so resolveReelPlaybackUrl immediately uses direct R2!
  let resolveFetchCalls = 0;
  const mockResolveFetch = (async () => {
    resolveFetchCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return new Response(
      JSON.stringify({
        playableUrl: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/WarmMe001.mp4',
        isR2: true,
        shortcode: 'WarmMe001',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const [r1, r2] = await Promise.all([
    resolveReelPlaybackEndpoint('WarmMe001', { fetchImpl: mockResolveFetch }),
    resolveReelPlaybackEndpoint('WarmMe001', { fetchImpl: mockResolveFetch }),
  ]);
  assert.equal(resolveFetchCalls, 1, 'Parallel hover/click resolve calls must deduplicate');
  assert.equal(r1?.isR2, true);
  assert.equal(r2?.playableUrl, r1?.playableUrl);
  assert.equal(
    resolveReelPlaybackUrl({ shortcode: 'WarmMe001', video_r2_url: null }),
    'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/WarmMe001.mp4'
  );

  // Explicit fresh=true bypasses client cache cleanly
  assert.equal(
    resolveReelPlaybackUrl({ shortcode: 'WarmMe001', video_r2_url: null }, { fresh: true }),
    '/api/reels/WarmMe001/stream?fresh=1'
  );

  rememberResolvedReelPlayback('TempCache1', {
    playableUrl: '/api/reels/TempCache1/stream',
    isR2: false,
  });
  assert.equal(getCachedResolvedReelPlayback('TempCache1')?.isR2, false);
  releasePrewarmForReel('TempCache1');
  assert.equal(getActivePrewarmShortcodeForTests(), null);
  clearClientVideoPrewarmerForTests();
});

test('server/reelMediaResolver detects expired Instagram oe= hex timestamps & >2h age and never uses cache_max_age=7d', () => {
  const nowSec = 1_760_000_000;
  const nowMs = nowSec * 1000;
  const expiredHex = (nowSec - 600).toString(16).toUpperCase();
  const futureHex = (nowSec + 3600).toString(16).toUpperCase();

  const expiredUrl = `https://scontent-lax3-1.cdninstagram.com/v/t50/clip.mp4?efg=abc&oe=${expiredHex}`;
  const validUrl = `https://scontent-lax3-1.cdninstagram.com/v/t50/clip.mp4?efg=abc&oe=${futureHex}`;

  assert.equal(parseInstagramCdnExpiryMs(expiredUrl), (nowSec - 600) * 1000);
  assert.equal(isInstagramCdnUrlExpired(expiredUrl, { nowMs }), true);
  assert.equal(isInstagramCdnUrlExpired(validUrl, { nowMs }), false);

  // Even without expired oe=, a cached IG URL older than 2 hours is skipped immediately
  assert.equal(
    isInstagramCdnUrlExpired('https://scontent.cdninstagram.com/v/no-oe.mp4', {
      cachedAtMs: nowMs - 2 * 60 * 60 * 1000 - 1_000,
      nowMs,
    }),
    true
  );

  const normalPath = buildScrapeCreatorsPostPath('https://www.instagram.com/reel/AbCd1234/');
  const freshPath = buildScrapeCreatorsPostPath('https://www.instagram.com/reel/AbCd1234/', {
    forceFresh: true,
  });
  assert.ok(!normalPath.includes('cache_max_age=7d'), 'Must never request 7d stale IG MP4 URLs');
  assert.ok(!normalPath.includes('cache_max_age=1h'), 'Must never send unsupported cache_max_age=1h (HTTP 400)');
  assert.ok(!normalPath.includes('cache_max_age='), 'Live playback resolution must omit cache_max_age');
  assert.ok(!freshPath.includes('cache_max_age='), 'forceFresh must omit cache_max_age completely');
});

test('first-click silent recovery resolves /api/reels/:id/resolve?fresh=1 without 3500ms cutoff and falls back to /stream?fresh=1', async () => {
  clearClientVideoPrewarmerForTests();
  assert.equal(REEL_COLD_LOAD_DEADLINE_MS, 14_000);
  assert.equal(computeRemainingColdDeadlineMs(1_000, 6_000), 9_000);

  // Allows silent Attempt-1 recovery regardless of elapsed time, blocks duplicate loops
  assert.equal(
    shouldAttemptSilentFreshRecovery({
      alreadyRetriedFresh: false,
      isRecovering: false,
      shortcode: 'FirstClick1',
    }),
    true
  );
  assert.equal(
    shouldAttemptSilentFreshRecovery({
      alreadyRetriedFresh: true,
      isRecovering: false,
      shortcode: 'FirstClick1',
    }),
    false
  );

  // Case 1: /resolve?fresh=1 returns a fresh RAM-warmed /stream?v=... URL
  rememberResolvedReelPlayback('FirstClick1', {
    playableUrl: 'https://pub-stale.r2.dev/videos/FirstClick1.mp4',
    isR2: true,
  });
  const seenUrls: string[] = [];
  const recoveredUrl = await resolveFreshRecoveryVideoUrl('FirstClick1', {
    nowMs: 123456,
    fetchImpl: (async (input: string | URL) => {
      seenUrls.push(String(input));
      return new Response(
        JSON.stringify({
          playableUrl: '/api/reels/FirstClick1/stream?v=999',
          isR2: false,
          shortcode: 'FirstClick1',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch,
  });
  assert.deepEqual(seenUrls, ['/api/reels/FirstClick1/resolve?fresh=1']);
  assert.equal(recoveredUrl, '/api/reels/FirstClick1/stream?v=999&t=123456');

  // Case 2: if /resolve?fresh=1 fails with 502, backward-compat helper falls back to /stream?fresh=1&t=...
  const fallbackUrl = await resolveFreshRecoveryVideoUrl('FirstClick2', {
    nowMs: 777888,
    fetchImpl: (async () => new Response('Unavailable', { status: 502 })) as unknown as typeof fetch,
  });
  assert.equal(fallbackUrl, '/api/reels/FirstClick2/stream?fresh=1&t=777888');

  // Case 3: resolveFreshRecoveryDetailed surfaces structured reason codes (e.g. NOT_A_VIDEO_POST) directly
  const photoOutcome = await resolveFreshRecoveryDetailed('PhotoPost01', {
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          error: 'This Instagram post is a photo or carousel with no video track.',
          code: 'STREAM_UNAVAILABLE',
          reason: 'NOT_A_VIDEO_POST',
        }),
        {
          status: 422,
          headers: { 'content-type': 'application/json', 'x-stream-reason': 'NOT_A_VIDEO_POST' },
        }
      )) as unknown as typeof fetch,
  });
  assert.deepEqual(photoOutcome, { ok: false, reason: 'NOT_A_VIDEO_POST', status: 422 });
  assert.equal(
    formatReelPlaybackErrorMessage(photoOutcome.reason, 'Video stream unavailable'),
    PHOTO_ONLY_UNAVAILABLE_MESSAGE
  );
  clearClientVideoPrewarmerForTests();
});

test('root-cause audit: UUID/numeric ID lookup, HTML entity unescaping, NOT_A_VIDEO_POST, clean headers, and <=30s negative cache', async () => {
  clearReelsServiceCachesForTests();

  // 1. Negative cache TTL must be strictly <= 30s
  assert.ok(NEGATIVE_STREAM_CACHE_TTL_MS <= 30_000, 'Negative stream cache TTL must be <= 30s');

  // 2. Canonical Instagram shortcode extraction rejects UUIDs & long numeric PKs, handles ig_ prefix & permalinks
  const uuid = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(extractCanonicalInstagramShortcode(uuid), null);
  assert.equal(extractCanonicalInstagramShortcode('3512345678901234567'), null);
  assert.equal(extractCanonicalInstagramShortcode('ig_DgwczmFxfj9'), 'DgwczmFxfj9');
  assert.equal(
    extractCanonicalInstagramShortcode('https://www.instagram.com/reels/DfkllV9PYn2/?igsh=abc'),
    'DfkllV9PYn2'
  );
  assert.equal(
    resolveCanonicalShortcodeFromRecord(
      {
        id: uuid,
        shortcode: null,
        permalink: 'https://www.instagram.com/reel/JunYuhReel1/',
      },
      uuid
    ),
    'JunYuhReel1'
  );

  // 3. HTML entity & unicode escape unescaping prevents 403 HMAC corruption on IG CDN URLs
  assert.equal(
    unescapeInstagramMediaUrl(
      'https://scontent.cdninstagram.com/v/clip.mp4?efg=abc&amp;oh=00_sig\\u0026oe=6789ABCD'
    ),
    'https://scontent.cdninstagram.com/v/clip.mp4?efg=abc&oh=00_sig&oe=6789ABCD'
  );
  assert.equal(
    extractBestMp4VideoUrl({
      clips_metadata: {
        video_url: 'https://scontent.cdninstagram.com/v/clip.mp4?efg=1&amp;oh=sig',
      },
    }),
    'https://scontent.cdninstagram.com/v/clip.mp4?efg=1&oh=sig'
  );

  // 4. Clean upstream headers NEVER send Referer/Origin/Cookie and validate strict video content-type
  const upstreamHeaders = buildCleanUpstreamVideoHeaders('bytes=0-1023');
  assert.equal(upstreamHeaders.Referer, undefined);
  assert.equal(upstreamHeaders.Origin, undefined);
  assert.equal(upstreamHeaders.Cookie, undefined);
  assert.equal(upstreamHeaders.Accept, '*/*');
  assert.equal(upstreamHeaders.Range, 'bytes=0-1023');
  assert.ok(upstreamHeaders['User-Agent'].includes('Chrome/130.0.0.0'));

  assert.equal(
    isValidUpstreamVideoResponse(new Response('', { status: 206, headers: { 'content-type': 'video/mp4' } })),
    true
  );
  assert.equal(
    isValidUpstreamVideoResponse(
      new Response('', { status: 200, headers: { 'content-type': 'application/octet-stream' } })
    ),
    true
  );
  assert.equal(
    isValidUpstreamVideoResponse(
      new Response('<html>err</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
    ),
    false
  );
  assert.equal(
    isValidUpstreamVideoResponse(
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    ),
    false
  );
  assert.equal(
    isValidUpstreamVideoResponse({ ok: true, status: 200, headers: { get: () => '' } }),
    false
  );
  assert.equal(isValidDirectR2VideoUrl('https://pub-123.r2.dev/videos/abc.mp4'), true);
  assert.equal(isValidDirectR2VideoUrl('http://pub-123.r2.dev/videos/abc.mp4'), false);
  assert.equal(isValidDirectR2VideoUrl('https://scontent.cdninstagram.com/v/abc.mp4'), false);

  // 5. DB lookup by UUID resolves canonical shortcode from permalink (NEVER fetches /reel/<UUID>/)
  const mockDbWithUuid = {
    from() {
      const filters: Record<string, string> = {};
      return {
        select() {
          return this;
        },
        eq(col: string, val: string) {
          filters[col] = val;
          return this;
        },
        async maybeSingle() {
          if (filters.id === uuid) {
            return {
              data: {
                id: uuid,
                shortcode: null,
                permalink: 'https://www.instagram.com/reel/JunYuhReel1/',
                video_url: null,
                video_r2_url: null,
                video_cached: false,
                updated_at: null,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof resolveReelStreamSource>[2]>['supabase'];

  const scRequestedUrls: string[] = [];
  const resolvedFromUuid = await resolveReelStreamSource(
    uuid,
    {},
    {
      supabase: mockDbWithUuid,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_test_uuid' } as NodeJS.ProcessEnv,
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      fetchImpl: (async (rawUrl: string | URL) => {
        scRequestedUrls.push(String(rawUrl));
        return new Response(
          JSON.stringify({
            data: {
              xdt_shortcode_media: {
                video_url: 'https://scontent.cdninstagram.com/v/junyuh.mp4?a=1&amp;oh=sig',
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(resolvedFromUuid.mode, 'proxy');
  assert.equal(resolvedFromUuid.reel.shortcode, 'JunYuhReel1');
  assert.equal(resolvedFromUuid.upstreamVideoUrl, 'https://scontent.cdninstagram.com/v/junyuh.mp4?a=1&oh=sig');
  assert.ok(
    scRequestedUrls.every((u) => !u.includes(uuid) && u.includes('JunYuhReel1')),
    'Must resolve canonical shortcode from DB row and NEVER query ScrapeCreators with a UUID'
  );

  // 6. Photo-only carousel classifies cleanly as NOT_A_VIDEO_POST (HTTP 422) on first attempt
  const emptyDb = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return { data: null, error: null };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof resolveReelStreamSource>[2]>['supabase'];

  await assert.rejects(
    async () =>
      resolveReelStreamSource(
        'PhotoSlide1',
        {},
        {
          supabase: emptyDb,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_test_photo' } as NodeJS.ProcessEnv,
          dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({
                data: {
                  xdt_shortcode_media: {
                    __typename: 'GraphSidecar',
                    is_video: false,
                    display_url: 'https://scontent.cdninstagram.com/v/slide1.jpg',
                    edge_sidecar_to_children: {
                      edges: [
                        { node: { is_video: false, display_url: 'https://scontent.cdninstagram.com/v/slide1.jpg' } },
                        { node: { is_video: false, display_url: 'https://scontent.cdninstagram.com/v/slide2.jpg' } },
                      ],
                    },
                  },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )) as unknown as typeof fetch,
        }
      ),
    (err: unknown) =>
      err instanceof ReelStreamUnavailableError &&
      err.statusCode === 422 &&
      err.reason === 'NOT_A_VIDEO_POST'
  );

  // 7. Unknown UUID not in DB fails cleanly as DB_REEL_NOT_FOUND without calling ScrapeCreators
  let unexpectedFetchCalls = 0;
  await assert.rejects(
    async () =>
      resolveReelStreamSource(
        '11111111-2222-3333-4444-555555555555',
        {},
        {
          supabase: emptyDb,
          skipBackgroundWorkers: true,
          env: { SCRAPECREATORS_API_KEY: 'sc_test_missing' } as NodeJS.ProcessEnv,
          fetchImpl: (async () => {
            unexpectedFetchCalls += 1;
            return new Response('{}', { status: 200 });
          }) as unknown as typeof fetch,
        }
      ),
    (err: unknown) =>
      err instanceof ReelStreamUnavailableError &&
      err.statusCode === 404 &&
      err.reason === 'DB_REEL_NOT_FOUND'
  );
  assert.equal(unexpectedFetchCalls, 0);

  // 8. Client Fast Path vs Cold Path + error classification helpers
  clearClientVideoPrewarmerForTests();
  assert.equal(
    getFastReelPlaybackUrl({ shortcode: 'ColdReel01', video_r2_url: null, video_cached: false }),
    ''
  );
  assert.equal(
    getFastReelPlaybackUrl({
      shortcode: 'FastReel01',
      video_r2_url: 'https://pub-123.r2.dev/videos/FastReel01.mp4',
      video_cached: true,
    }),
    'https://pub-123.r2.dev/videos/FastReel01.mp4'
  );
  assert.equal(
    appendCacheBusterToProxyUrl('/api/reels/ColdReel01/stream?v=5', 999),
    '/api/reels/ColdReel01/stream?v=5&t=999'
  );
  assert.equal(
    appendCacheBusterToProxyUrl('https://pub-123.r2.dev/videos/FastReel01.mp4', 999),
    'https://pub-123.r2.dev/videos/FastReel01.mp4'
  );
  assert.equal(
    classifyMountedVideoPlaybackError({
      videoSrc: 'https://pub-123.r2.dev/videos/FastReel01.mp4',
      mediaErrorCode: 4,
    }),
    'R2_OBJECT_MISSING'
  );
  assert.equal(
    classifyMountedVideoPlaybackError({
      videoSrc: '/api/reels/ColdReel01/stream?v=5',
      mediaErrorCode: 3,
    }),
    'BROWSER_DECODE_ERROR'
  );

  const detailedFail = await resolveReelPlaybackDetailed('ExhaustedKey01', {
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          error: 'ScrapeCreators API keys are currently exhausted.',
          code: 'STREAM_UNAVAILABLE',
          reason: 'SC_KEYS_EXHAUSTED',
        }),
        { status: 503, headers: { 'content-type': 'application/json', 'x-stream-reason': 'SC_KEYS_EXHAUSTED' } }
      )) as unknown as typeof fetch,
  });
  assert.equal(detailedFail.ok, false);
  if (!detailedFail.ok) {
    assert.equal(detailedFail.reason, 'SC_KEYS_EXHAUSTED');
  }

  clearClientVideoPrewarmerForTests();
  clearReelsServiceCachesForTests();
});

test('SC_NO_VIDEO_URL fix: rejects POLARIS_ IDs, uses include_play_count=false, parses post.video_url & DASH BaseURL, runs Creator Reels Fallback B + sibling warm, and upgrades R2 on pagination merge', async () => {
  clearReelsServiceCachesForTests();

  // 1. POLARIS_ synthetic IDs are strictly rejected and fall through to real media.code / permalink
  assert.equal(isPolarisSyntheticId('POLARIS_3598271645123'), true);
  assert.equal(extractCanonicalInstagramShortcode('POLARIS_3598271645123'), null);
  const parsedWithPolaris = parseSingleReelObject({
    shortcode: 'POLARIS_3598271645123',
    media: {
      code: 'RealCode99A',
      media_type: 2,
      product_type: 'clips',
      play_count: 145000,
      video_versions: [
        { url: 'https://scontent.cdninstagram.com/v/real-code.mp4?a=1&amp;oh=sig', width: 720 },
      ],
      image_versions2: {
        candidates: [{ url: 'https://scontent.cdninstagram.com/v/thumb.jpg' }],
      },
      user: { username: 'creator_handle' },
    },
  });
  assert.ok(parsedWithPolaris, 'Expected valid parsed reel when POLARIS_ is in outer shortcode');
  assert.equal(parsedWithPolaris?.shortcode, 'RealCode99A');
  assert.equal(
    parsedWithPolaris?.videoSourceUrl,
    'https://scontent.cdninstagram.com/v/real-code.mp4?a=1&oh=sig'
  );

  // 2. ScrapeCreators post URL uses include_play_count=false and NEVER trim=true or cache_max_age
  const postPath = buildScrapeCreatorsPostPath('https://www.instagram.com/reel/RealCode99A/');
  assert.ok(postPath.includes('include_play_count=false'), `Expected include_play_count=false, got ${postPath}`);
  assert.ok(!postPath.includes('trim='), 'Must not send trim=true');
  assert.ok(!postPath.includes('cache_max_age='), 'Must not send cache_max_age');
  assert.equal(
    buildScrapeCreatorsUserReelsFallbackPath('@DevinJatho'),
    '/v1/instagram/user/reels?handle=devinjatho'
  );

  // 3. Extract post.video_url and <BaseURL> from video_dash_manifest XML (preferring video/* over audio/*)
  assert.equal(
    extractBestMp4VideoUrl({
      post: { video_url: 'https://scontent.cdninstagram.com/v/post-nested.mp4?x=1&amp;y=2' },
    }),
    'https://scontent.cdninstagram.com/v/post-nested.mp4?x=1&y=2'
  );
  const sampleDashXml = `<?xml version="1.0"?>
    <MPD>
      <Period>
        <AdaptationSet mimeType="audio/mp4">
          <Representation><BaseURL>https://scontent.cdninstagram.com/v/audio-only.m4a?a=1&amp;oh=aud</BaseURL></Representation>
        </AdaptationSet>
        <AdaptationSet mimeType="video/mp4">
          <Representation><BaseURL>https://scontent.cdninstagram.com/v/dash-video.mp4?a=1&amp;oh=vid</BaseURL></Representation>
        </AdaptationSet>
      </Period>
    </MPD>`;
  assert.equal(
    extractVideoUrlFromDashManifest(sampleDashXml),
    'https://scontent.cdninstagram.com/v/dash-video.mp4?a=1&oh=vid'
  );
  assert.equal(
    extractBestMp4VideoUrl({ video_dash_manifest: sampleDashXml }),
    'https://scontent.cdninstagram.com/v/dash-video.mp4?a=1&oh=vid'
  );

  // 4. Concise SC_NO_VIDEO_URL diagnostic formatter
  const diag = formatScNoVideoUrlDiagnosticLine({
    shortcode: 'PageTwo001',
    handle: 'devinjatho',
    payload: { success: true, data: { xdt_shortcode_media: null } },
  });
  assert.ok(diag.includes('[ReelMedia] SC_NO_VIDEO_URL shortcode=PageTwo001 handle=devinjatho scSuccess=true'));
  assert.ok(diag.includes('topKeys=success,data'));
  assert.ok(diag.includes('dataKeys=xdt_shortcode_media'));

  // 5. Fallback B: when /reel/ and /p/ both return xdt_shortcode_media: null, fetch /v1/instagram/user/reels?handle=...
  //    resolve target shortcode AND opportunistically warm sibling reel in RAM!
  const mockSupabaseWithHandle = {
    from() {
      const filters: Record<string, string> = {};
      return {
        select() {
          return this;
        },
        eq(col: string, val: string) {
          filters[col] = val;
          return this;
        },
        async maybeSingle() {
          if (filters.shortcode === 'PageTwo001') {
            return {
              data: {
                id: 'uuid-page2-1',
                shortcode: 'PageTwo001',
                creator_handle: 'devinjatho',
                permalink: 'https://www.instagram.com/reel/PageTwo001/',
                video_r2_url: null,
                video_cached: false,
                updated_at: null,
              },
              error: null,
            };
          }
          if (filters.shortcode === 'Sibling002') {
            return {
              data: {
                id: 'uuid-page2-2',
                shortcode: 'Sibling002',
                creator_handle: 'devinjatho',
                permalink: 'https://www.instagram.com/reel/Sibling002/',
                video_r2_url: null,
                video_cached: false,
                updated_at: null,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof resolveReelStreamSource>[2]>['supabase'];

  const fallbackCalls: string[] = [];
  const fallbackFetch = (async (rawUrl: string | URL) => {
    const urlStr = String(rawUrl);
    fallbackCalls.push(urlStr);
    if (urlStr.includes('/v1/instagram/post')) {
      return new Response(
        JSON.stringify({ success: true, data: { xdt_shortcode_media: null } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (urlStr.includes('/v1/instagram/user/reels?handle=devinjatho')) {
      return new Response(
        JSON.stringify({
          success: true,
          items: [
            {
              media: {
                code: 'PageTwo001',
                video_versions: [
                  { url: 'https://scontent.cdninstagram.com/v/page2-recovered.mp4?a=1&amp;oh=p2', width: 720 },
                ],
              },
            },
            {
              media: {
                code: 'Sibling002',
                video_versions: [
                  { url: 'https://scontent.cdninstagram.com/v/sibling-warmed.mp4?a=1&amp;oh=s2', width: 720 },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const mockDns = async () => [{ address: '157.240.22.174', family: 4 }];
  const recoveredViaFallbackB = await resolveReelStreamSource(
    'PageTwo001',
    {},
    {
      supabase: mockSupabaseWithHandle,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_test_fb_b' } as NodeJS.ProcessEnv,
      fetchImpl: fallbackFetch,
      dnsLookup: mockDns,
    }
  );
  assert.equal(recoveredViaFallbackB.mode, 'proxy');
  assert.equal(
    recoveredViaFallbackB.upstreamVideoUrl,
    'https://scontent.cdninstagram.com/v/page2-recovered.mp4?a=1&oh=p2'
  );
  assert.equal(fallbackCalls.length, 3, 'Expected /reel/ -> /p/ -> /v1/instagram/user/reels?handle=devinjatho');
  assert.ok(fallbackCalls[2].includes('/v1/instagram/user/reels?handle=devinjatho'));

  // Sibling reel from same creator response should now resolve directly from RAM (0 extra ScrapeCreators calls!)
  const siblingResolved = await resolveReelStreamSource(
    'Sibling002',
    {},
    {
      supabase: mockSupabaseWithHandle,
      skipBackgroundWorkers: true,
      env: { SCRAPECREATORS_API_KEY: 'sc_test_fb_b' } as NodeJS.ProcessEnv,
      fetchImpl: fallbackFetch,
      dnsLookup: mockDns,
    }
  );
  assert.equal(siblingResolved.mode, 'proxy');
  assert.equal(
    siblingResolved.upstreamVideoUrl,
    'https://scontent.cdninstagram.com/v/sibling-warmed.mp4?a=1&oh=s2'
  );
  assert.equal(fallbackCalls.length, 3, 'Warmed sibling reel must hit RAM cache with 0 extra ScrapeCreators calls');

  // 6. mergeDeduplicatedReels upgrades R2 fields on duplicate shortcodes instead of dropping them
  const merged = mergeDeduplicatedReels(
    [
      { shortcode: 'PageTwo001', video_r2_url: null, video_cached: false, thumb_r2_url: null },
      { shortcode: 'PageTwo002', video_r2_url: null, video_cached: false, thumb_r2_url: null },
    ],
    [
      {
        shortcode: 'PageTwo001',
        video_r2_url: 'https://pub-123.r2.dev/videos/PageTwo001.mp4',
        video_cached: true,
        thumb_r2_url: 'https://pub-123.r2.dev/thumbs/PageTwo001.jpg',
      },
      { shortcode: 'PageTwo003', video_r2_url: null, video_cached: false, thumb_r2_url: null },
    ]
  );
  assert.equal(merged.length, 3);
  assert.equal(merged[0].video_r2_url, 'https://pub-123.r2.dev/videos/PageTwo001.mp4');
  assert.equal(merged[0].video_cached, true);
  assert.equal(merged[0].thumb_r2_url, 'https://pub-123.r2.dev/thumbs/PageTwo001.jpg');
  assert.equal(merged[2].shortcode, 'PageTwo003');

  clearReelsServiceCachesForTests();
});



