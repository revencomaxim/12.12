import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  resolveReelFreshStreamUrl,
  resolveReelPlaybackUrl,
} from '../utils/mediaProxy.ts';
import { splitIntoMasonryColumns } from '../hooks/useIsDesktop.ts';
import {
  cleanAudioTitleForFallbackSearch,
  clearAudioLibraryRuntimeCachesForTests,
  extractAudioTrackFromRelativePath,
  isValidPlayableAudioContentType,
  resolvePlayableAudioSource,
} from './audioLibraryService.ts';
import type { GlobalAudioTrackRow } from '../utils/audioLibraryUtils.ts';

function createMinimalAudioSupabase(rows: GlobalAudioTrackRow[]) {
  const map = new Map<string, GlobalAudioTrackRow>(rows.map((r) => [r.audio_id, { ...r }]));
  const updates: Array<{ audio_id: string; patch: Record<string, unknown> }> = [];
  const client = {
    from(table: string) {
      let targetId = '';
      let pendingPatch: Record<string, unknown> | null = null;
      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        eq(_col: string, val: string) {
          targetId = val;
          return builder;
        },
        update(patch: Record<string, unknown>) {
          pendingPatch = patch;
          return builder;
        },
        async maybeSingle() {
          if (table !== 'global_audio_tracks') return { data: null, error: null };
          return { data: map.get(targetId) ?? null, error: null };
        },
        then(resolve: (val: unknown) => unknown) {
          if (table === 'global_audio_tracks' && pendingPatch && targetId) {
            updates.push({ audio_id: targetId, patch: pendingPatch });
            const existing = map.get(targetId);
            if (existing) {
              map.set(targetId, { ...existing, ...(pendingPatch as Partial<GlobalAudioTrackRow>) });
            }
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return builder;
    },
  };
  return {
    supabase: client as unknown as SupabaseClient,
    map,
    updates,
  };
}

describe('VideoRadar shared playback URL resolver', () => {
  it('prefers permanent R2 MP4 URL when cached, never returns raw Instagram CDN URLs, and falls back to same-origin stream', () => {
    assert.equal(
      resolveReelPlaybackUrl({
        shortcode: 'DOY2QnbkeW6',
        video_cached: true,
        video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/DOY2QnbkeW6.mp4',
      }),
      'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/DOY2QnbkeW6.mp4'
    );

    // Uncached reel skips unverified video_r2_url and uses same-origin stream
    assert.equal(
      resolveReelPlaybackUrl({
        shortcode: 'DG5ctsHSF9a',
        video_cached: false,
        video_r2_url: 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/videos/DG5ctsHSF9a.mp4',
      }),
      '/api/reels/DG5ctsHSF9a/stream'
    );

    // Raw cdninstagram / fbcdn / scontent URLs are NEVER returned directly
    assert.equal(
      resolveReelPlaybackUrl({
        shortcode: 'ABC12345678',
        video_cached: true,
        video_r2_url: 'https://scontent-iad6-1.cdninstagram.com/v/t50.2886-16/video.mp4',
      }),
      '/api/reels/ABC12345678/stream'
    );

    assert.equal(
      resolveReelFreshStreamUrl({ shortcode: 'ABC12345678', video_cached: true }, 2),
      '/api/reels/ABC12345678/stream?fresh=1&r=2'
    );
  });
});

describe('Sounds Library unified audio fallback resolver', () => {
  it('extracts trackId and hints cleanly from relative /api/audio/:id/stream URLs', () => {
    const parsed = extractAudioTrackFromRelativePath(
      '/api/audio/209425229675897/stream?title=Boot+Scootin&artist=Brooks+%26+Dunn'
    );
    assert.equal(parsed.isRelativeAudioPath, true);
    assert.equal(parsed.trackId, '209425229675897');
    assert.equal(parsed.titleHint, 'Boot Scootin');
    assert.equal(parsed.artistHint, 'Brooks & Dunn');
  });

  it('rejects HTML/JSON/plain content types and accepts audio/*, video/mp4, octet-stream', () => {
    assert.equal(isValidPlayableAudioContentType('audio/mp4'), true);
    assert.equal(isValidPlayableAudioContentType('audio/x-m4a; charset=binary'), true);
    assert.equal(isValidPlayableAudioContentType('video/mp4'), true);
    assert.equal(isValidPlayableAudioContentType('application/octet-stream'), true);
    assert.equal(isValidPlayableAudioContentType('text/html; charset=utf-8'), false);
    assert.equal(isValidPlayableAudioContentType('application/json'), false);
    assert.equal(isValidPlayableAudioContentType(''), false);
  });

  it('cleans featured credits and remaster suffixes for secondary iTunes fallback', () => {
    assert.equal(
      cleanAudioTitleForFallbackSearch('Down Like Rain (feat. Kiki Muñoz) [Live] - Remastered 2024'),
      'Down Like Rain'
    );
  });

  it('recovers automatically via iTunes Search API when Instagram audio URL returns 403 or HTML, retries cleaned title, caches 30m, and persists preview URL', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const { supabase, updates } = createMinimalAudioSupabase([
      {
        audio_id: 'track_expired_1',
        title: 'Down Like Rain (feat. Kiki Muñoz) - Remastered',
        artist: 'Neko Fuzz',
        audio_stream_url: 'https://scontent-iad6-1.cdninstagram.com/expired.mp4',
        r2_audio_url: null,
        is_original: false,
        cover_url: null,
        duration_ms: 30_000,
        usage_count: 10,
        avg_reel_views: 50_000,
        sample_reel_shortcode: null,
        is_trending: true,
        search_tags: [],
        last_refreshed_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const itunesTerms: string[] = [];
    const itunesFetchImpl = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const term = url.searchParams.get('term') || '';
      itunesTerms.push(term);
      // Primary term returns 0 results; cleaned-title retry returns match
      if (itunesTerms.length === 1) {
        return new Response(JSON.stringify({ resultCount: 0, results: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              trackId: 999001,
              trackName: 'Down Like Rain',
              artistName: 'Neko Fuzz',
              previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/test-preview.m4a',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    const safeFetchImpl = (async (url: string) => {
      if (url.includes('cdninstagram.com')) {
        return {
          finalUrl: new URL(url),
          response: new Response('<html>Forbidden</html>', {
            status: 403,
            headers: { 'content-type': 'text/html' },
          }),
        };
      }
      return {
        finalUrl: new URL(url),
        response: new Response(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), {
          status: 200,
          headers: { 'content-type': 'audio/x-m4a', 'content-length': '8' },
        }),
      };
    }) as typeof import('../utils/ssrfGuard.ts').safeFetchPublicUrl;

    // First call passes a relative `/api/audio/:id/stream` path (must NOT fail new URL())
    const first = await resolvePlayableAudioSource(
      { url: '/api/audio/track_expired_1/stream' },
      {
        supabase,
        safeFetchImpl,
        itunesFetchImpl,
        skipBackgroundWorkers: true,
        nowMs: () => 1_700_000_000_000,
      }
    );

    assert.ok(first);
    assert.equal(first.sourceKind, 'itunes_fallback');
    assert.equal(
      first.sourceUrl,
      'https://audio-ssl.itunes.apple.com/itunes-assets/test-preview.m4a'
    );
    assert.equal(itunesTerms.length, 2);
    assert.equal(itunesTerms[1], 'Down Like Rain');
    assert.equal(updates.length, 1);
    assert.equal(
      updates[0].patch.audio_stream_url,
      'https://audio-ssl.itunes.apple.com/itunes-assets/test-preview.m4a'
    );

    // Second call within 30 minutes hits in-memory iTunes cache (no extra iTunes HTTP call)
    const second = await resolvePlayableAudioSource(
      {
        title: 'Down Like Rain (feat. Kiki Muñoz) - Remastered',
        artist: 'Neko Fuzz',
      },
      {
        supabase,
        safeFetchImpl,
        itunesFetchImpl,
        nowMs: () => 1_700_000_000_000 + 10 * 60 * 1000,
      }
    );
    assert.ok(second);
    assert.equal(second.sourceKind, 'itunes_fallback');
    assert.equal(itunesTerms.length, 2);
  });
});

describe('Sounds Library desktop 2-column masonry partitioning', () => {
  it('splits items into even-indexed left column and odd-indexed right column with zero duplicates', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const { left, right } = splitIntoMasonryColumns(items);
    assert.deepEqual(left, ['a', 'c', 'e']);
    assert.deepEqual(right, ['b', 'd']);
    assert.equal(left.length + right.length, items.length);
  });
});
