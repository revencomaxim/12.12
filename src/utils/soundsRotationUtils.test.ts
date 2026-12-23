import test from 'node:test';
import assert from 'node:assert/strict';
import { formatVideoFormatBadgeLabel } from './videoRadarFormats.ts';
import {
  computeSoundStalenessDecay,
  rankAndRotateDefaultSounds,
} from './soundsRotationUtils.ts';
import {
  DEFAULT_SOUNDS_BG_REFRESH_TTL_MS,
  maybeTriggerBackgroundTrendingAudioRefresh,
  resetBackgroundTrendingAudioRefreshForTests,
} from '../services/audioLibraryService.ts';
import type { GlobalAudioTrackRow } from './audioLibraryUtils.ts';

function makeTrack(
  id: string,
  overrides: Partial<GlobalAudioTrackRow> = {}
): GlobalAudioTrackRow {
  return {
    audio_id: id,
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    is_original: false,
    duration_ms: 30_000,
    cover_url: null,
    audio_stream_url: null,
    usage_count: 10,
    global_usage_count: 50_000,
    avg_reel_views: 180_000,
    search_tags: ['trending'],
    is_trending: true,
    updated_at: new Date('2026-12-20T00:00:00Z').toISOString(),
    ...overrides,
  };
}

test('formatVideoFormatBadgeLabel maps canonical enums cleanly and hides unclassified/empty', () => {
  assert.equal(formatVideoFormatBadgeLabel('talking_head'), 'Talking Head');
  assert.equal(formatVideoFormatBadgeLabel('cinematic_broll'), 'Cinematic B-Roll');
  assert.equal(formatVideoFormatBadgeLabel('listicle_tips'), 'Listicle / Tips');
  assert.equal(formatVideoFormatBadgeLabel('tutorial_breakdown'), 'Tutorial / Breakdown');
  assert.equal(formatVideoFormatBadgeLabel('voiceover_broll'), 'Voiceover + B-Roll');
  assert.equal(formatVideoFormatBadgeLabel('pov_day_in_life'), 'POV / Day-in-Life');
  assert.equal(formatVideoFormatBadgeLabel('unclassified'), null);
  assert.equal(formatVideoFormatBadgeLabel('UNCLASSIFIED'), null);
  assert.equal(formatVideoFormatBadgeLabel('unknown'), null);
  assert.equal(formatVideoFormatBadgeLabel(''), null);
  assert.equal(formatVideoFormatBadgeLabel(null), null);
  assert.equal(formatVideoFormatBadgeLabel(undefined), null);
});

test('rankAndRotateDefaultSounds rotates across different sessionSeeds while staying deterministic for the same seed', () => {
  const nowMs = Date.parse('2026-12-23T12:00:00Z');
  const pool = Array.from({ length: 12 }, (_, i) =>
    makeTrack(`aud_${i + 1}`, {
      global_usage_count: 45_000 + i * 1_500,
      avg_reel_views: 150_000 + i * 5_000,
    })
  );

  const runA1 = rankAndRotateDefaultSounds(pool, { sessionSeed: 'seed-alpha-1', nowMs });
  const runA2 = rankAndRotateDefaultSounds(pool, { sessionSeed: 'seed-alpha-1', nowMs });
  const runB = rankAndRotateDefaultSounds(pool, { sessionSeed: 'seed-beta-2', nowMs });

  // Deterministic for identical seed
  assert.deepEqual(
    runA1.map((t) => t.audio_id),
    runA2.map((t) => t.audio_id)
  );

  // Genuine rotation across different session seeds
  assert.notDeepEqual(
    runA1.slice(0, 6).map((t) => t.audio_id),
    runB.slice(0, 6).map((t) => t.audio_id)
  );
});

test('rankAndRotateDefaultSounds soft-demotes recentSeenIds without ever emptying small pools', () => {
  const nowMs = Date.parse('2026-12-23T12:00:00Z');
  const smallPool = [
    makeTrack('aud_seen_1', { global_usage_count: 80_000 }),
    makeTrack('aud_seen_2', { global_usage_count: 75_000 }),
    makeTrack('aud_fresh_3', { global_usage_count: 60_000 }),
    makeTrack('aud_fresh_4', { global_usage_count: 58_000 }),
  ];

  const ranked = rankAndRotateDefaultSounds(smallPool, {
    sessionSeed: 'seed-soft-demote',
    recentSeenIds: ['aud_seen_1', 'aud_seen_2'],
    nowMs,
  });

  // Never empties or drops tracks
  assert.equal(ranked.length, 4);
  // Fresh unseen tracks surface ahead of recently seen tracks
  assert.ok(
    ['aud_fresh_3', 'aud_fresh_4'].includes(ranked[0].audio_id),
    `Expected an unseen track at #1, got ${ranked[0].audio_id}`
  );
  assert.ok(
    ['aud_fresh_3', 'aud_fresh_4'].includes(ranked[1].audio_id),
    `Expected an unseen track at #2, got ${ranked[1].audio_id}`
  );
});

test('rankAndRotateDefaultSounds preserves strict order on explicit search queries and saved sort', () => {
  const nowMs = Date.parse('2026-12-23T12:00:00Z');
  const searchPool = [
    makeTrack('exact_match_1', { title: 'Midnight Phonk', global_usage_count: 10_000 }),
    makeTrack('partial_match_2', { title: 'Phonk Drift', global_usage_count: 900_000 }),
    makeTrack('partial_match_3', { title: 'Chill Phonk', global_usage_count: 800_000 }),
  ];

  const searchResult = rankAndRotateDefaultSounds(searchPool, {
    sessionSeed: 'seed-search-test',
    recentSeenIds: ['exact_match_1'],
    query: 'Midnight Phonk',
    nowMs,
  });
  assert.deepEqual(
    searchResult.map((t) => t.audio_id),
    ['exact_match_1', 'partial_match_2', 'partial_match_3']
  );

  const savedResult = rankAndRotateDefaultSounds(searchPool, {
    sessionSeed: 'seed-saved-test',
    sort: 'saved',
    nowMs,
  });
  assert.deepEqual(
    savedResult.map((t) => t.audio_id),
    ['exact_match_1', 'partial_match_2', 'partial_match_3']
  );
});

test('computeSoundStalenessDecay decays stale 6-month tracks below fresh tracks', () => {
  const nowMs = Date.parse('2026-12-23T12:00:00Z');
  const freshDecay = computeSoundStalenessDecay(
    { updated_at: '2026-12-22T00:00:00Z' },
    nowMs
  );
  const oldDecay = computeSoundStalenessDecay(
    { updated_at: '2026-06-01T00:00:00Z' },
    nowMs
  );
  assert.equal(freshDecay, 1.0);
  assert.ok(oldDecay < 0.6, `Expected oldDecay < 0.6, got ${oldDecay}`);
});

test('maybeTriggerBackgroundTrendingAudioRefresh enforces TTL cooldown and in-flight lock with 0 duplicate scrapes', async () => {
  resetBackgroundTrendingAudioRefreshForTests();
  let fetchCalls = 0;
  let upsertedCount = 0;
  let releaseFetch!: () => void;

  const t0 = Date.parse('2026-12-23T12:00:00Z');

  // 1. First call triggers background refresh
  const first = maybeTriggerBackgroundTrendingAudioRefresh({
    nowMs: t0,
    hasProviderKey: () => true,
    fetchTrendingAudio: async () => {
      fetchCalls += 1;
      await new Promise<void>((resolve) => {
        releaseFetch = resolve;
      });
      return {
        items: [
          {
            audioId: 'hera_trend_1',
            title: 'Sunset Synth',
            artist: 'Neon Lab',
            durationSec: 28,
            coverUrl: '',
            provider: 'herascrape',
            isTrending: true,
            isOriginalAudio: false,
            usageCount: 42_000,
          },
        ],
      };
    },
    upsertTracks: async (rawItems) => {
      upsertedCount += rawItems.length;
      return rawItems.length;
    },
  });

  assert.equal(first.triggered, true);
  assert.equal(first.reason, 'started');

  // 2. Concurrent call while in-flight is deduplicated cleanly
  const concurrent = maybeTriggerBackgroundTrendingAudioRefresh({
    nowMs: t0 + 1_000,
    hasProviderKey: () => true,
    fetchTrendingAudio: async () => {
      fetchCalls += 1;
      return { items: [] };
    },
  });
  assert.equal(concurrent.triggered, false);
  assert.equal(concurrent.reason, 'in_flight');

  // Resolve in-flight refresh
  releaseFetch();
  const outcome = await first.promise;
  assert.equal(outcome?.reason, 'refreshed');
  assert.equal(outcome?.ingestedCount, 1);
  assert.equal(fetchCalls, 1);
  assert.equal(upsertedCount, 1);

  // 3. Call within 8h TTL cooldown is blocked
  const withinCooldown = maybeTriggerBackgroundTrendingAudioRefresh({
    nowMs: t0 + 60 * 60 * 1000, // +1h < 8h TTL
    hasProviderKey: () => true,
    fetchTrendingAudio: async () => {
      fetchCalls += 1;
      return { items: [] };
    },
  });
  assert.equal(withinCooldown.triggered, false);
  assert.equal(withinCooldown.reason, 'cooldown');
  assert.equal(fetchCalls, 1);

  // 4. Call after 8h TTL expires triggers cleanly again
  const afterTtl = maybeTriggerBackgroundTrendingAudioRefresh({
    nowMs: t0 + DEFAULT_SOUNDS_BG_REFRESH_TTL_MS + 1_000,
    hasProviderKey: () => true,
    fetchTrendingAudio: async () => {
      fetchCalls += 1;
      return { items: [] };
    },
    upsertTracks: async () => 0,
  });
  assert.equal(afterTtl.triggered, true);
  assert.equal(afterTtl.reason, 'started');
  await afterTtl.promise;
  assert.equal(fetchCalls, 2);

  resetBackgroundTrendingAudioRefreshForTests();
});
