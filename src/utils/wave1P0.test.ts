import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlockedIpAddress,
  isSafePublicUrl,
  readResponseBufferWithLimit,
  safeFetchPublicUrl,
} from './ssrfGuard.ts';
import {
  applyThumbnailsToAiBoard,
  applyThumbnailsToVideoAnalysis,
  buildSceneThumbnailId,
  selectThumbnailIdsForLruEviction,
  stripAiBoardBlueprintThumbnailsForStorage,
  stripVideoAnalysisThumbnailsForStorage,
} from './blueprintThumbnailDb.ts';
import {
  CLIENT_VIDEO_COMPRESSION_PLAYBACK_RATE,
  CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES,
  CLIENT_VIDEO_COMPRESSION_TARGET_BYTES,
  computeTargetVideoBitrateBps,
} from './videoCompressionUtils.ts';
import {
  LIVE_API_MODEL,
  MAX_VERTEX_INLINE_BASE64_BYTES,
  MAX_VERTEX_INLINE_MEDIA_BYTES,
  createLiveSessionClient,
  estimateBase64ByteLength,
  validateVertexInlineMediaBytes,
} from '../services/aiRouter.ts';
import {
  MAX_IG_MEMORY_STORE_ENTRIES,
  clearInstagramMemoryStoreForTests,
  getInstagramMemoryStoreSizeForTests,
  setInstagramMemoryStoreEntryForTests,
} from '../routes/instagramEnrichmentRoutes.ts';
import {
  PROVIDER_CONFIG_REFRESH_TTL_MS,
  refreshServerAiProviderIfStale,
  resetProviderSyncClockForTests,
} from '../services/aiProviderConfig.ts';
import { sanitizeAiBoardForCloud } from './aiBoardUtils.ts';
import type { AiBoard } from '../types/aiBoard.ts';
import type { VideoAnalysisResult } from '../types/script.ts';

describe('Wave 1 P0-3: SSRF Guard & Safe Public Fetch', () => {
  it('blocks loopback, RFC1918, cloud metadata, CGNAT, and private IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.9',
      '192.168.1.50',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:169.254.169.254',
      '::ffff:127.0.0.1',
    ];
    for (const ip of blocked) {
      assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} to be blocked`);
    }

    const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
    for (const ip of allowed) {
      assert.equal(isBlockedIpAddress(ip), false, `Expected ${ip} to be allowed`);
    }
  });

  it('rejects localhost, metadata.google.internal, credentialed URLs, and non-HTTP schemes', async () => {
    const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
    const badUrls = [
      'http://169.254.169.254/computeMetadata/v1/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://localhost:3000/api/health',
      'https://user:pass@example.com/secret',
      'file:///etc/passwd',
      'ftp://example.com/file.txt',
    ];
    for (const url of badUrls) {
      const check = await isSafePublicUrl(url, { dnsLookup: publicDns });
      assert.equal(check, null, `Expected ${url} to be rejected`);
    }

    const good = await isSafePublicUrl('https://example.com/article', { dnsLookup: publicDns });
    assert.ok(good instanceof URL);
    assert.equal(good.hostname, 'example.com');
  });

  it('blocks redirect hops targeting internal metadata/loopback IPs and enforces byte caps', async () => {
    const dnsLookup = async (host: string) => {
      if (host === 'public.example.com') return [{ address: '93.184.216.34', family: 4 }];
      return [{ address: '169.254.169.254', family: 4 }];
    };

    const mockRedirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/computeMetadata/v1/' },
      });

    await assert.rejects(
      () =>
        safeFetchPublicUrl('https://public.example.com/start', {
          dnsLookup,
          fetchImpl: mockRedirectFetch,
        }),
      /blocked|private|metadata|redirect/i
    );

    const oversized = new Response(new Uint8Array(2048));
    await assert.rejects(
      () => readResponseBufferWithLimit(oversized, 1024),
      /size limit|exceeded|too large/i
    );
  });
});

describe('Wave 1 P0-5, P0-6 & P0-7: Vertex Inline Limits, Live API Client & 1.0x Compression', () => {
  it('enforces 14 MB binary and 19.2 MB encoded base64 ceiling for Vertex inlineData', () => {
    assert.equal(MAX_VERTEX_INLINE_MEDIA_BYTES, 14 * 1024 * 1024);
    assert.ok(MAX_VERTEX_INLINE_BASE64_BYTES <= Math.floor(19.2 * 1024 * 1024));

    const okCheck = validateVertexInlineMediaBytes(12 * 1024 * 1024, 'video file');
    assert.equal(okCheck.valid, true);

    const tooBigBinary = validateVertexInlineMediaBytes(15 * 1024 * 1024, 'video file');
    assert.equal(tooBigBinary.valid, false);
    assert.match(tooBigBinary.error || '', /14 MB|20 MB|exceeds/i);

    const tooBigBase64 = validateVertexInlineMediaBytes(
      10 * 1024 * 1024,
      'video file',
      MAX_VERTEX_INLINE_BASE64_BYTES + 1024
    );
    assert.equal(tooBigBase64.valid, false);
    assert.match(tooBigBase64.error || '', /20 MB|exceeds/i);
    assert.equal(estimateBase64ByteLength(3), 4);
  });

  it('routes Live API sessions through aiRouter with gemini-4-live and v1beta', () => {
    assert.equal(LIVE_API_MODEL, 'gemini-4-live');
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-live-api-key-12345';
    try {
      const result = createLiveSessionClient();
      assert.equal(result.model, 'gemini-4-live');
      assert.equal(result.provider, 'ai_studio');
      assert.ok(result.client);
    } finally {
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('locks client-side video compression to 1.0x real-time playback and <= 12 MB threshold', () => {
    assert.equal(CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES, 12 * 1024 * 1024);
    assert.equal(CLIENT_VIDEO_COMPRESSION_PLAYBACK_RATE, 1.0);
    assert.ok(CLIENT_VIDEO_COMPRESSION_TARGET_BYTES < 12 * 1024 * 1024);

    const bitrateShort = computeTargetVideoBitrateBps(15);
    const bitrateLong = computeTargetVideoBitrateBps(180);
    assert.ok(bitrateShort >= 350_000 && bitrateShort <= 2_200_000);
    assert.ok(bitrateLong >= 350_000 && bitrateLong < bitrateShort);
  });
});

describe('Wave 1 P0-8: IndexedDB Blueprint Thumbnail Offloading & LRU Eviction', () => {
  it('strips inline base64 scene frames from VideoAnalysisResult & AiBoard and rehydrates them losslessly', () => {
    const fakeJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const analysis = {
      id: 'analysis-123',
      fileName: 'hook.mp4',
      analyzedAt: new Date().toISOString(),
      summary: 'Test',
      estimatedDuration: '15s',
      overallScoreWhyItWorked: 'Fast hook',
      hookDeconstruction: {
        visualHook: '',
        spokenHook: '',
        onScreenTextStyle: '',
        audioAndSfxHook: '',
      },
      pacingAndEditing: {
        averageCutCadence: '',
        bRollRatio: '',
        cameraAndLighting: '',
        soundDesignAndMusic: '',
        retentionTriggers: [],
      },
      shotByShot: [],
      brandAdaptationChecklist: [],
      adaptedIdeas: [],
      scenes: [
        {
          sceneNumber: 1,
          startSec: 0,
          endSec: 1.5,
          durationSec: 1.5,
          keyframeSec: 0.7,
          shotSize: 'Close-Up',
          cameraAngle: 'Eye-Level',
          lensAndDepth: '35mm',
          cameraMovement: 'Handheld',
          lightingAndFraming: 'Key light',
          actionAndSubject: 'Creator looks at lens',
          onScreenText: 'Stop scrolling',
          cutAndAudioTrigger: 'Whoosh',
          soloCreatorTip: 'Tripod',
          setupGroup: 'A-Roll',
          thumbnailDataUrl: fakeJpeg,
        },
      ],
    } as unknown as VideoAnalysisResult;

    const { stripped, extracted } = stripVideoAnalysisThumbnailsForStorage(analysis);
    assert.equal(extracted.length, 1);
    assert.equal(stripped.scenes?.[0].thumbnailDataUrl, undefined);
    assert.equal(
      stripped.scenes?.[0].thumbnailId,
      buildSceneThumbnailId('analysis-123', 1, 'thumb')
    );

    const hydrated = applyThumbnailsToVideoAnalysis(
      stripped,
      new Map(extracted.map((e) => [e.id, e.dataUrl]))
    );
    assert.equal(hydrated.scenes?.[0].thumbnailDataUrl, fakeJpeg);

    const board = {
      id: 'board-1',
      title: 'Test Board',
      description: '',
      brandId: 'brand-1',
      nodes: [
        {
          id: 'node-bp-1',
          kind: 'visual-blueprint',
          title: 'Blueprint',
          content: '',
          x: 0,
          y: 0,
          width: 320,
          height: 240,
          createdAt: new Date().toISOString(),
          visualBlueprintData: {
            sourceAnalysisId: 'analysis-123',
            videoTitle: 'hook.mp4',
            importedAtIso: new Date().toISOString(),
            blueprintSummary: {
              totalScenes: 1,
              estimatedDurationSec: 15,
              averageCutLengthSec: 1.5,
              hookCutsFirst3Sec: 2,
              pacingStyle: 'Fast',
              colorAndMoodOverview: 'Warm',
              audioStrategy: 'Beat drop',
            },
            scenes: analysis.scenes!,
          },
        },
      ],
      groups: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as AiBoard;

    const { stripped: strippedBoard, extracted: boardExtracted } =
      stripAiBoardBlueprintThumbnailsForStorage(board);
    assert.equal(boardExtracted.length, 1);
    assert.equal(strippedBoard.nodes[0].visualBlueprintData?.scenes[0].thumbnailDataUrl, undefined);

    const cloudSanitized = sanitizeAiBoardForCloud(board);
    assert.equal(
      cloudSanitized.nodes[0].visualBlueprintData?.scenes[0].thumbnailDataUrl,
      undefined
    );
    assert.ok(cloudSanitized.nodes[0].visualBlueprintData?.scenes[0].thumbnailId);

    const rehydratedBoard = applyThumbnailsToAiBoard(
      strippedBoard,
      new Map(boardExtracted.map((e) => [e.id, e.dataUrl]))
    );
    assert.equal(rehydratedBoard.nodes[0].visualBlueprintData?.scenes[0].thumbnailDataUrl, fakeJpeg);
  });

  it('evicts oldest blueprints first when LRU count or byte caps are exceeded', () => {
    const records = [
      { id: 'bp1:s1', blueprintId: 'bp1', byteSize: 400, updatedAt: 100 },
      { id: 'bp2:s1', blueprintId: 'bp2', byteSize: 400, updatedAt: 200 },
      { id: 'bp3:s1', blueprintId: 'bp3', byteSize: 400, updatedAt: 300 },
    ];
    const toDelete = selectThumbnailIdsForLruEviction(records, 2, 10_000);
    assert.deepEqual(toDelete, ['bp1:s1']);

    const byteEvict = selectThumbnailIdsForLruEviction(records, 10, 700);
    assert.deepEqual(byteEvict, ['bp1:s1', 'bp2:s1']);
  });
});

describe('Wave 1 P0-9: Bounded Instagram Cache & Provider TTL Refresh', () => {
  it('caps Instagram in-memory fallback store at 500 LRU entries', () => {
    clearInstagramMemoryStoreForTests();
    for (let i = 0; i < MAX_IG_MEMORY_STORE_ENTRIES + 45; i++) {
      setInstagramMemoryStoreEntryForTests(`bucket::code${i}`, {
        shortcode: `code${i}`,
        url: `https://www.instagram.com/reel/code${i}/`,
        views: i,
        source: 'brightdata_api',
      } as never);
    }
    assert.equal(getInstagramMemoryStoreSizeForTests(), MAX_IG_MEMORY_STORE_ENTRIES);
    clearInstagramMemoryStoreForTests();
  });

  it('respects 30s TTL refresh window for server AI provider config', async () => {
    assert.equal(PROVIDER_CONFIG_REFRESH_TTL_MS, 30_000);
    resetProviderSyncClockForTests();
    const first = await refreshServerAiProviderIfStale(100_000);
    const second = await refreshServerAiProviderIfStale(110_000);
    assert.equal(first, second);
  });
});
