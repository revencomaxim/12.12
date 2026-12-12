import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getProxiedImageUrl, isInstagramCdnImageUrl } from './mediaProxy.ts';
import {
  createMediaProxyRouter,
  isStrictInstagramImageHost,
} from '../routes/mediaProxyRoutes.ts';
import {
  extractAuthErrorMessage,
  formatSupabaseAuthErrorMessage,
  isPopupBlockedError,
  purgeAuthStorageKeys,
} from '../lib/googleAuthUtils.ts';
import { resolveReelStreamSource } from '../services/reelsDatabaseService.ts';

describe('P1 Fixes: Same-Origin Instagram Image Proxy', () => {
  it('routes Instagram/Meta CDN image URLs through /api/media/image-proxy and keeps safe internal/R2/iTunes URLs', () => {
    const igCdn = 'https://scontent-lax3-1.cdninstagram.com/v/t51.2885-19/123.jpg?stp=dst';
    assert.equal(isInstagramCdnImageUrl(igCdn), true);
    assert.equal(
      getProxiedImageUrl(igCdn),
      `/api/media/image-proxy?url=${encodeURIComponent(igCdn)}`
    );

    const httpFbCdn = 'http://scontent.xx.fbcdn.net/v/t39/456.jpg';
    assert.equal(
      getProxiedImageUrl(httpFbCdn),
      `/api/media/image-proxy?url=${encodeURIComponent('https://scontent.xx.fbcdn.net/v/t39/456.jpg')}`
    );

    // Relative API URLs, blobs, raster data URLs, R2, and iTunes cover URLs pass through unchanged
    assert.equal(getProxiedImageUrl('/api/reels/ABC123/thumb'), '/api/reels/ABC123/thumb');
    assert.equal(getProxiedImageUrl('blob:https://example.com/123'), 'blob:https://example.com/123');
    assert.equal(
      getProxiedImageUrl('https://pub-123.r2.dev/reels/ABC/thumb.jpg'),
      'https://pub-123.r2.dev/reels/ABC/thumb.jpg'
    );
    assert.equal(
      getProxiedImageUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/cover.jpg'),
      'https://is1-ssl.mzstatic.com/image/thumb/Music/cover.jpg'
    );

    // Unsafe protocols/non-HTTPS non-IG URLs are rejected
    assert.equal(getProxiedImageUrl('javascript:alert(1)'), undefined);
    assert.equal(getProxiedImageUrl('http://example.com/cover.jpg'), undefined);
    assert.equal(getProxiedImageUrl(null), undefined);
  });

  it('enforces strict Instagram/Meta CDN host allowlist and rejects SSRF targets', async () => {
    assert.equal(isStrictInstagramImageHost('scontent-iad3-2.cdninstagram.com'), true);
    assert.equal(isStrictInstagramImageHost('scontent.xx.fbcdn.net'), true);
    assert.equal(isStrictInstagramImageHost('www.instagram.com'), true);
    assert.equal(isStrictInstagramImageHost('cdninstagram.com.attacker.io'), false);
    assert.equal(isStrictInstagramImageHost('169.254.169.254'), false);
    assert.equal(isStrictInstagramImageHost('localhost'), false);

    const app = express();
    app.use(
      createMediaProxyRouter({
        generateStructuredJson: async () => ({}),
        formatErrorMessage: () => ({ status: 500, message: 'err' }),
        getTrackedModelUsed: (_v, fallback) => fallback || 'gemini-4-neon',
        defaultModel: 'gemini-4-neon',
      })
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const missingRes = await fetch(`${baseUrl}/api/media/image-proxy`);
      assert.equal(missingRes.status, 400);

      const httpRes = await fetch(
        `${baseUrl}/api/media/image-proxy?url=${encodeURIComponent('http://scontent.cdninstagram.com/a.jpg')}`
      );
      assert.equal(httpRes.status, 400);

      const metadataRes = await fetch(
        `${baseUrl}/api/media/image-proxy?url=${encodeURIComponent('https://169.254.169.254/latest/meta-data/')}`
      );
      assert.equal(metadataRes.status, 403);

      const nonCdnRes = await fetch(
        `${baseUrl}/api/media/image-proxy?url=${encodeURIComponent('https://example.com/photo.jpg')}`
      );
      assert.equal(nonCdnRes.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('P1 Fixes: Synchronous Sign-Out & Auth Error Extraction', () => {
  it('purges Supabase auth keys synchronously while preserving unrelated workspace storage keys', () => {
    const store = new Map<string, string>([
      ['sb-abcdefghijklmnop-auth-token', '{"access_token":"jwt"}'],
      ['sb-abcdefghijklmnop-auth-token-code-verifier', 'verifier'],
      ['supabase.auth.token', 'legacy-token'],
      ['ytm_floating_dock_order_v1', '["discover","vault"]'],
      ['youtubebot_ai_board_theme', 'dark'],
    ]);
    const mockStorage = {
      get length() {
        return store.size;
      },
      key(idx: number) {
        return Array.from(store.keys())[idx] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
    };

    const removed = purgeAuthStorageKeys(mockStorage);
    assert.deepEqual(removed.sort(), [
      'sb-abcdefghijklmnop-auth-token',
      'sb-abcdefghijklmnop-auth-token-code-verifier',
      'supabase.auth.token',
    ]);
    assert.equal(store.has('sb-abcdefghijklmnop-auth-token'), false);
    assert.equal(store.has('supabase.auth.token'), false);
    assert.equal(store.get('ytm_floating_dock_order_v1'), '["discover","vault"]');
    assert.equal(store.get('youtubebot_ai_board_theme'), 'dark');
  });

  it('extracts GoTrue object errors cleanly without [object Object] or false popup classification', () => {
    const goTrueErr = {
      code: 400,
      error_code: 'validation_failed',
      msg: 'Unsupported provider: provider is not enabled',
    };
    assert.equal(extractAuthErrorMessage(goTrueErr), 'Unsupported provider: provider is not enabled');
    assert.equal(isPopupBlockedError(goTrueErr), false);
    assert.equal(
      formatSupabaseAuthErrorMessage(goTrueErr, 'google', { inIframe: true }),
      'Google OAuth provider is not enabled yet in Supabase Authentication settings.'
    );
  });
});

describe('P1 Fixes: VideoRadar Fresh Stream Bypass', () => {
  it('skips cached video_r2_url redirect when forceFresh=true and uses cached redirect by default', async () => {
    const cachedRow = {
      shortcode: 'C8xTestReel1',
      permalink: 'https://www.instagram.com/reel/C8xTestReel1/',
      creator_handle: 'creator',
      title: 'Test Reel',
      caption: null,
      views: 1000,
      likes: 100,
      comments: 10,
      posted_at: null,
      video_cached: true,
      video_r2_url: 'https://pub-test.r2.dev/reels/C8xTestReel1/video.mp4',
      thumb_cached: false,
      thumb_r2_url: null,
    };

    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: cachedRow, error: null }),
          }),
        }),
        upsert: async () => ({ error: null }),
        update: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    };

    const defaultRes = await resolveReelStreamSource(
      'C8xTestReel1',
      { forceFresh: false, triggerBackgroundR2Cache: false },
      { supabase: fakeSupabase as never }
    );
    assert.equal(defaultRes.mode, 'redirect');

    let scrapeCreatorsCalled = false;
    const freshRes = await resolveReelStreamSource(
      'C8xTestReel1',
      { forceFresh: true, triggerBackgroundR2Cache: false },
      {
        supabase: fakeSupabase as never,
        env: { SCRAPECREATORS_API_KEY: 'test-key' },
        dnsLookup: async () => [{ address: '151.101.1.69', family: 4 }],
        fetchImpl: async () => {
          scrapeCreatorsCalled = true;
          return new Response(
            JSON.stringify({
              data: {
                xdt_shortcode_media: {
                  shortcode: 'C8xTestReel1',
                  is_video: true,
                  video_url: 'https://scontent-lax3-1.cdninstagram.com/v/t50.2886-16/fresh.mp4',
                  display_url: 'https://scontent-lax3-1.cdninstagram.com/v/t51.2885-15/thumb.jpg',
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        },
      }
    );
    assert.equal(scrapeCreatorsCalled, true);
    assert.equal(freshRes.mode, 'proxy');
    if (freshRes.mode === 'proxy') {
      assert.equal(
        freshRes.upstreamVideoUrl,
        'https://scontent-lax3-1.cdninstagram.com/v/t50.2886-16/fresh.mp4'
      );
    }
  });
});
