import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreatorMemoryCacheSignature,
  createEmptyCreatorMemoryStore,
  type CreatorMemoryStore,
} from './creatorMemoryUtils.ts';
import { generateEdl } from './nleExportUtils.ts';
import { computeDownscaledDimensions } from './videoCompressionUtils.ts';
import { clampKeyframeSec } from './visualBlueprintUtils.ts';
import {
  isAllowedImageCdnHost,
  isAllowedVideoCdnHost,
  MAX_PROXIED_VIDEO_BYTES,
  createMediaProxyRouter,
} from '../routes/mediaProxyRoutes.ts';

describe('Wave 3 P2-4: buildCreatorMemoryCacheSignature collision resistance', () => {
  const makeStore = (patterns: string[], version = 1): CreatorMemoryStore => ({
    ...createEmptyCreatorMemoryStore(),
    version,
    provenPatterns: patterns.map((text, idx) => ({
      id: `p-${idx}`,
      text,
      category: 'provenPatterns',
      addedAt: '2026-01-01T00:00:00.000Z',
    })),
  });

  it('produces distinct signatures for same-length, same-version rules', () => {
    const storeA = makeStore(['Open every reel with a close-up shot']);
    const storeB = makeStore(['Open every reel with a wide-tip shot']);
    assert.equal(storeA.provenPatterns[0].text.length, storeB.provenPatterns[0].text.length);
    const sigA = buildCreatorMemoryCacheSignature(storeA);
    const sigB = buildCreatorMemoryCacheSignature(storeB);
    assert.notEqual(sigA, sigB);
    assert.match(sigA, /^cm:v1:1:[0-9a-f]{16}$/);
    assert.match(sigB, /^cm:v1:1:[0-9a-f]{16}$/);
  });

  it('is deterministic and order-independent across rule permutations', () => {
    const store1 = makeStore(['Always use handheld macro B-roll', 'Cut intro under 1.5s']);
    const store2 = makeStore(['Cut intro under 1.5s', 'Always use handheld macro B-roll']);
    assert.equal(
      buildCreatorMemoryCacheSignature(store1),
      buildCreatorMemoryCacheSignature(store2)
    );
  });

  it('returns cm:empty when memory is null or empty', () => {
    assert.equal(buildCreatorMemoryCacheSignature(null), 'cm:empty');
    assert.equal(buildCreatorMemoryCacheSignature(createEmptyCreatorMemoryStore()), 'cm:empty');
  });
});

describe('Wave 3 P2-5: legacy branding sweep', () => {
  it('defaults CMX 3600 EDL header to YOUTUMAX_STUDIO instead of CUTLINE_STUDIO', () => {
    const edl = generateEdl({
      title: '',
      fps: 24,
      totalDurationSec: 12,
      markers: [
        {
          id: 'm1',
          startSec: 0,
          durationSec: 2,
          name: 'Hook',
          note: 'Macro opener',
          color: 'cyan',
        },
      ],
    });
    assert.match(edl, /^TITLE: YOUTUMAX_STUDIO/m);
    assert.doesNotMatch(edl, /CUTLINE_STUDIO/);
  });
});

describe('Wave 3 P2-6: modular mediaProxyRoutes & shared compression helpers', () => {
  it('enforces strict CDN host allowlists for image and video proxies', () => {
    assert.equal(isAllowedImageCdnHost('scontent-lax3-1.cdninstagram.com'), true);
    assert.equal(isAllowedImageCdnHost('i.ytimg.com'), true);
    assert.equal(isAllowedImageCdnHost('127.0.0.1'), false);
    assert.equal(isAllowedImageCdnHost('metadata.google.internal'), false);
    assert.equal(isAllowedImageCdnHost('evil.cdninstagram.com.attacker.io'), false);

    assert.equal(isAllowedVideoCdnHost('video-lax3-1.cdninstagram.com'), true);
    assert.equal(isAllowedVideoCdnHost('scontent.xx.fbcdn.net'), true);
    assert.equal(isAllowedVideoCdnHost('i.ytimg.com'), false);
    assert.equal(isAllowedVideoCdnHost('169.254.169.254'), false);
    assert.equal(MAX_PROXIED_VIDEO_BYTES, 80 * 1024 * 1024);
  });

  it('creates an Express router with scrape-url, image-proxy, and video-proxy routes', () => {
    const router = createMediaProxyRouter({
      generateStructuredJson: async () => ({}),
      formatErrorMessage: () => ({ status: 500, message: 'err' }),
      getTrackedModelUsed: (_v, fallback) => fallback || 'gemini-4-neon',
      defaultModel: 'gemini-4-neon',
    });
    assert.ok(router);
    const stack = (router as unknown as { stack?: Array<{ route?: { path?: string } }> }).stack || [];
    const paths = stack.map((layer) => layer.route?.path).filter(Boolean);
    assert.ok(paths.includes('/api/agent/scrape-url'));
    assert.ok(paths.includes('/api/board/image-proxy'));
    assert.ok(paths.includes('/api/board/video-proxy'));
  });

  it('shared computeDownscaledDimensions preserves even pixel dimensions for codecs', () => {
    const res = computeDownscaledDimensions(1080, 1920, 480);
    assert.equal(res.downscaled, true);
    assert.equal(res.height, 480);
    assert.equal(res.width % 2, 0);
    assert.equal(res.height % 2, 0);
  });

  it('clampKeyframeSec keeps extracted timestamps safely inside scene and video bounds', () => {
    assert.equal(clampKeyframeSec(0.5, 0, 3, 12), 0.5);
    assert.ok(clampKeyframeSec(25, 0, 30, 10) <= 9.95);
  });
});
