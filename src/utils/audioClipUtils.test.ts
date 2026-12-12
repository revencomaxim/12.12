import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClipDownloadFilename,
  clampClipRange,
  computeClipWindowBoxGeometry,
  computeWaveformPeaks,
  detectPeakDropWindow,
  encodePcm16Wav,
  formatAudioSeconds,
  recordLocalClipDownload,
  resolveTrackSegmentHighlight,
  slideClipRangeWindow,
} from './audioClipUtils.ts';
import {
  buildCreatorDnaSignature,
  buildDeterministicDnaMusicQueries,
  extractCreatorDnaFromProfile,
  sanitizeDnaQueryPlans,
} from './audioDnaUtils.ts';
import {
  extractAudioFromRawReel,
  formatTrackUsageDisplay,
  parseCompactUsageCount,
  sortAudioTracks,
  type GlobalAudioTrackRow,
} from './audioLibraryUtils.ts';
import {
  appendDeduplicatedSoundTracks,
  shouldPrefetchNextSoundsBatch,
} from './soundPrefetchUtils.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
  };
}

describe('audioClipUtils & waveform/trimming helpers', () => {
  it('formats seconds and clamps clip ranges cleanly with minSpanSec', () => {
    assert.equal(formatAudioSeconds(0), '0:00');
    assert.equal(formatAudioSeconds(75), '1:15');
    assert.equal(formatAudioSeconds(-3), '0:00');

    const clamped = clampClipRange(29, 29.5, 30, 2);
    assert.equal(clamped.endSec, 30);
    assert.equal(clamped.startSec, 28);
  });

  it('slides clip window across waveform while preserving exact span and clamping cleanly', () => {
    // 10s window [5, 15] slid right by +7.5s -> [12.5, 22.5]
    const slidRight = slideClipRangeWindow(5, 15, 7.5, 30);
    assert.equal(slidRight.startSec, 12.5);
    assert.equal(slidRight.endSec, 22.5);
    assert.equal(slidRight.endSec - slidRight.startSec, 10);

    // Clamping at right track boundary preserves full 10s span
    const clampedEnd = slideClipRangeWindow(5, 15, 40, 30);
    assert.equal(clampedEnd.startSec, 20);
    assert.equal(clampedEnd.endSec, 30);

    // Clamping at left track boundary preserves full 10s span
    const clampedStart = slideClipRangeWindow(5, 15, -20, 30);
    assert.equal(clampedStart.startSec, 0);
    assert.equal(clampedStart.endSec, 10);
  });

  it('guarantees >= 36px unobstructed center drag target and non-overlapping outer handles on 3:30+ songs', () => {
    // 12s clip at middle of a 3:30 (210s) and 4:00 (240s) song on a 320px track
    for (const durationSec of [210, 240]) {
      const geo = computeClipWindowBoxGeometry({
        startSec: 90,
        endSec: 102,
        durationSec,
        trackWidthPx: 320,
      });
      assert.ok(geo.boxWidthPx >= 36, `Expected >= 36px box width for ${durationSec}s track, got ${geo.boxWidthPx}`);
      assert.ok(geo.leftHandleRightPx <= geo.boxLeftPx, 'Left resize handle must not overlap center drag box');
      assert.ok(
        geo.rightHandleLeftPx >= geo.boxLeftPx + geo.boxWidthPx,
        'Right resize handle must not overlap center drag box'
      );
      assert.ok(
        geo.centerX > geo.boxLeftPx && geo.centerX < geo.boxLeftPx + geo.boxWidthPx,
        'Center X must lie strictly inside unobstructed center drag box'
      );
    }

    // Left edge [0, 12] on 240s track clamps inside track while preserving non-overlapping handles
    const leftEdge = computeClipWindowBoxGeometry({
      startSec: 0,
      endSec: 12,
      durationSec: 240,
      trackWidthPx: 320,
    });
    assert.equal(leftEdge.boxLeftPx, 0);
    assert.ok(leftEdge.boxWidthPx >= 36);
    assert.ok(leftEdge.leftHandleRightPx <= leftEdge.boxLeftPx);
    assert.ok(leftEdge.rightHandleLeftPx >= leftEdge.boxLeftPx + leftEdge.boxWidthPx);

    // Right edge [228, 240] on 240s track clamps inside track while preserving non-overlapping handles
    const rightEdge = computeClipWindowBoxGeometry({
      startSec: 228,
      endSec: 240,
      durationSec: 240,
      trackWidthPx: 320,
    });
    assert.ok(rightEdge.boxLeftPx + rightEdge.boxWidthPx <= 320.01);
    assert.ok(rightEdge.boxWidthPx >= 36);
    assert.ok(rightEdge.leftHandleRightPx <= rightEdge.boxLeftPx);
    assert.ok(rightEdge.rightHandleLeftPx >= rightEdge.boxLeftPx + rightEdge.boxWidthPx);
  });

  it('detects the highest-energy peak drop window in PCM samples', () => {
    const sampleRate = 1000;
    const durationSec = 24;
    const samples = new Float32Array(sampleRate * durationSec);
    // Quiet intro (0-10s), loud chorus drop (10-20s), quiet outro (20-24s)
    for (let i = 0; i < samples.length; i++) {
      const sec = i / sampleRate;
      const amp = sec >= 10 && sec < 20 ? 0.9 : 0.08;
      samples[i] = Math.sin(i * 0.2) * amp;
    }

    const peak = detectPeakDropWindow(samples, sampleRate, durationSec, 8);
    assert.ok(peak.startSec >= 9 && peak.startSec <= 12, `Expected peak around 10s, got ${peak.startSec}`);
    assert.ok(peak.endSec - peak.startSec >= 6);

    const bars = computeWaveformPeaks(samples, 24);
    assert.equal(bars.length, 24);
    assert.ok(bars[14] > bars[2], 'Chorus waveform bar should be taller than quiet intro');
  });

  it('prioritizes Most Downloaded hotspot over Instagram highlight and Peak Drop', () => {
    const storage = createMemoryStorage();

    // 1) No download history, has Instagram highlight_start_ms
    const igHighlight = resolveTrackSegmentHighlight({
      audioId: 'aud_1',
      durationSec: 30,
      highlightStartMs: 11_000,
      storage,
    });
    assert.equal(igHighlight.source, 'instagram_highlight');
    assert.equal(igHighlight.startSec, 11);
    assert.match(igHighlight.label, /^Peak Drop/);

    // 2) Record local clip downloads -> switches to Most Downloaded
    recordLocalClipDownload('aud_1', 6.2, 18.1, storage);
    recordLocalClipDownload('aud_1', 6.4, 17.9, storage);
    const localHotspot = resolveTrackSegmentHighlight({
      audioId: 'aud_1',
      durationSec: 30,
      highlightStartMs: 11_000,
      storage,
    });
    assert.equal(localHotspot.source, 'most_downloaded');
    assert.equal(localHotspot.startSec, 6);
    assert.equal(localHotspot.endSec, 18);
    assert.match(localHotspot.label, /^Most Downloaded/);

    // 3) Server community hotspot takes top precedence
    const serverHotspot = resolveTrackSegmentHighlight({
      audioId: 'aud_1',
      durationSec: 30,
      highlightStartMs: 11_000,
      serverHotspot: { startSec: 14, endSec: 26, count: 9 },
      storage,
    });
    assert.equal(serverHotspot.source, 'most_downloaded');
    assert.equal(serverHotspot.startSec, 14);
    assert.equal(serverHotspot.endSec, 26);
  });

  it('encodes valid 16-bit RIFF/WAVE PCM bytes and safe clip download filenames', () => {
    const sampleRate = 8000;
    const ch0 = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const wav = encodePcm16Wav([ch0], sampleRate);

    const header = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
    const waveTag = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
    const dataTag = String.fromCharCode(wav[36], wav[37], wav[38], wav[39]);
    assert.equal(header, 'RIFF');
    assert.equal(waveTag, 'WAVE');
    assert.equal(dataTag, 'data');
    assert.equal(wav.byteLength, 44 + ch0.length * 2);

    const filename = buildClipDownloadFilename('Just Work / Man: Remix?', 11.2, 23.8);
    assert.equal(filename, 'Just_Work_Man_Remix_11s-24s.wav');
  });
});

describe('audioDnaUtils & Creator DNA music query planning', () => {
  it('extracts DNA context, produces stable signatures, and builds diverse deterministic music queries', () => {
    const dna = extractCreatorDnaFromProfile({
      niche: 'Fitness & Running',
      subNiche: 'Hybrid Athlete',
      tone: 'High-energy motivating',
      contentPillars: ['Morning Routines', 'Gym PRs'],
      editingStyle: 'Fast cuts with beat drops',
    });

    assert.equal(dna.niche, 'Fitness & Running');
    assert.equal(dna.contentPillars?.length, 2);

    const sigA = buildCreatorDnaSignature(dna);
    const sigB = buildCreatorDnaSignature({ ...dna });
    assert.equal(sigA, sigB);

    const queries = buildDeterministicDnaMusicQueries(dna);
    assert.ok(queries.length >= 5 && queries.length <= 8);
    assert.ok(queries.every((q) => q.query.length >= 2 && q.fitTag.length >= 3));

    const sanitized = sanitizeDnaQueryPlans(
      [
        { query: '  phonk gym edit  ', fitTag: 'High-energy hook · Fitness' },
        { query: 'PHONK GYM EDIT', fitTag: 'Duplicate should be removed' },
        { query: 'x', fitTag: 'Too short' },
      ],
      dna
    );
    assert.ok(sanitized.length >= 4);
    assert.equal(sanitized[0].query, 'phonk gym edit');
  });
});

describe('accurate Instagram global usage counts & Most Used sorting', () => {
  it('extracts formatted_clips_media_count and highlight_start_times_in_ms from raw Reels', () => {
    assert.equal(parseCompactUsageCount('48.2K Reels'), 48_200);
    assert.equal(parseCompactUsageCount('1.4M'), 1_400_000);
    assert.equal(parseCompactUsageCount(920), 920);

    const candidate = extractAudioFromRawReel({
      code: 'REEL_USAGE_1',
      play_count: 1_200_000,
      clips_metadata: {
        music_info: {
          music_asset_info: {
            audio_cluster_id: '99887766',
            title: 'Midnight Drive',
            display_artist: 'Synthwave Collective',
            duration_in_ms: 32000,
            progressive_download_url: 'https://scontent.cdninstagram.com/audio.m4a',
            highlight_start_times_in_ms: [11500, 22000],
          },
          music_consumption_info: {
            formatted_clips_media_count: '48.2K',
          },
        },
      },
    });

    assert.ok(candidate);
    assert.equal(candidate.global_usage_count, 48_200);
    assert.equal(candidate.global_usage_label, '48.2K IG Reels');
    assert.equal(candidate.highlight_start_ms, 11_500);
  });

  it('never displays misleading "1 uses" labels and sorts Most Used by global usage then viral impact', () => {
    const globalTrack: GlobalAudioTrackRow = {
      audio_id: 'ig_global',
      title: 'Viral Track',
      artist: 'Artist A',
      is_original: false,
      duration_ms: 30_000,
      cover_url: null,
      audio_stream_url: null,
      usage_count: 1,
      global_usage_count: 48_200,
      global_usage_label: '48.2K IG Reels',
      avg_reel_views: 900_000,
      search_tags: [],
      is_trending: true,
    };
    const localSingleTrack: GlobalAudioTrackRow = {
      audio_id: 'ig_local_1',
      title: 'Indexed Track',
      artist: 'Artist B',
      is_original: false,
      duration_ms: 28_000,
      cover_url: null,
      audio_stream_url: null,
      usage_count: 1,
      avg_reel_views: 1_500_000,
      search_tags: [],
      is_trending: false,
    };
    const localMultiTrack: GlobalAudioTrackRow = {
      audio_id: 'ig_local_2',
      title: 'Low View Multi',
      artist: 'Artist C',
      is_original: false,
      duration_ms: 25_000,
      cover_url: null,
      audio_stream_url: null,
      usage_count: 3,
      avg_reel_views: 20_000,
      search_tags: [],
      is_trending: false,
    };
    const catalogTrack: GlobalAudioTrackRow = {
      audio_id: 'itunes:12345',
      title: 'Catalog Song',
      artist: 'Artist D',
      is_original: false,
      duration_ms: 30_000,
      cover_url: null,
      audio_stream_url: null,
      usage_count: 0,
      avg_reel_views: null,
      search_tags: [],
      is_trending: false,
      source: 'catalog',
    };

    assert.equal(formatTrackUsageDisplay(globalTrack), '48.2K IG Reels');
    assert.equal(formatTrackUsageDisplay(localSingleTrack), '');
    assert.equal(formatTrackUsageDisplay(localMultiTrack), '');
    assert.ok(!formatTrackUsageDisplay(localSingleTrack).includes('tracked Reel'));
    assert.ok(!formatTrackUsageDisplay(localMultiTrack).includes('tracked Reel'));
    assert.equal(formatTrackUsageDisplay(catalogTrack), 'Catalog Preview · 0:30');

    const sorted = sortAudioTracks(
      [catalogTrack, localMultiTrack, localSingleTrack, globalTrack],
      'most_used'
    );
    assert.equal(sorted[0].audio_id, 'ig_global');
    assert.equal(sorted[1].audio_id, 'ig_local_1');
    assert.equal(sorted[2].audio_id, 'ig_local_2');
  });
});

describe('30% scroll-depth predictive prefetching & track deduplication', () => {
  it('triggers prefetch at 30% scroll progress, short lists, or fewer than 10 tracks below viewport', () => {
    // At 15% of a tall list with many tracks -> wait
    assert.equal(
      shouldPrefetchNextSoundsBatch({
        scrollTop: 450,
        scrollHeight: 4000,
        clientHeight: 900,
        totalLoadedTracks: 40,
      }),
      false
    );

    // At 31% scroll progress -> trigger immediately!
    assert.equal(
      shouldPrefetchNextSoundsBatch({
        scrollTop: 965,
        scrollHeight: 4000,
        clientHeight: 900,
        totalLoadedTracks: 40,
      }),
      true
    );

    // Short list under 1.4x viewport -> trigger initial fill
    assert.equal(
      shouldPrefetchNextSoundsBatch({
        scrollTop: 0,
        scrollHeight: 1100,
        clientHeight: 900,
        totalLoadedTracks: 8,
      }),
      true
    );
  });

  it('deduplicates incoming tracks by audio_id and normalized title+artist without reordering existing cards', () => {
    const base: GlobalAudioTrackRow[] = [
      {
        audio_id: 'ig_1',
        title: 'Midnight Drive',
        artist: 'Koda',
        is_original: false,
        duration_ms: 28_000,
        cover_url: null,
        audio_stream_url: null,
        usage_count: 5,
        avg_reel_views: 200_000,
        search_tags: [],
      },
    ];

    const incoming: GlobalAudioTrackRow[] = [
      { ...base[0] }, // duplicate audio_id
      {
        ...base[0],
        audio_id: 'itunes:999',
        title: 'midnight drive!',
        artist: 'koda',
      }, // duplicate title+artist
      {
        ...base[0],
        audio_id: 'ig_2',
        title: 'Neon Pulse',
        artist: 'Vesper',
      },
    ];

    const { nextTracks, addedCount } = appendDeduplicatedSoundTracks(base, incoming);
    assert.equal(addedCount, 1);
    assert.equal(nextTracks.length, 2);
    assert.equal(nextTracks[0].audio_id, 'ig_1');
    assert.equal(nextTracks[1].audio_id, 'ig_2');
  });
});

