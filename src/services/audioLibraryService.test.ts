import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractAudioFromRawReel,
  isGenericOriginalAudio,
  mapItunesSongToAudioTrack,
  mergeAudioTrackRow,
  normalizeAndDedupeSounds,
  parseInstagramAudioOrReelInput,
  sanitizeAudioDownloadFilename,
  type GlobalAudioTrackRow,
} from '../utils/audioLibraryUtils.ts';
import {
  clearReelsServiceCachesForTests,
  runUniversalReelSearch,
  syncCreatorChannel,
  type GlobalCreatorRow,
  type GlobalReelRow,
} from './reelsDatabaseService.ts';
import {
  clearAudioLibraryRuntimeCachesForTests,
  getAudioTrackReels,
  pullAudioLibrary,
  pullCreatorDnaAudioMix,
  queryAudioLibrary,
  recordServerClipDownloadStat,
  resolveAudioStreamSource,
  toggleUserSavedAudio,
} from './audioLibraryService.ts';

interface SavedAudioRecord {
  user_id: string;
  audio_id: string;
  created_at: string;
}

function createAudioLibraryMockSupabase(initial?: {
  tracks?: GlobalAudioTrackRow[];
  saved?: SavedAudioRecord[];
  reels?: GlobalReelRow[];
  creators?: GlobalCreatorRow[];
}) {
  const tracks = new Map<string, GlobalAudioTrackRow>(
    (initial?.tracks || []).map((t) => [t.audio_id, { ...t }])
  );
  const saved = new Map<string, SavedAudioRecord>(
    (initial?.saved || []).map((s) => [`${s.user_id}:${s.audio_id}`, { ...s }])
  );
  const reels = new Map<string, GlobalReelRow>(
    (initial?.reels || []).map((r) => [r.shortcode, { ...r }])
  );
  const creators = new Map<string, GlobalCreatorRow>(
    (initial?.creators || []).map((c) => [c.handle, { ...c }])
  );

  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const orderBys: Array<{ col: string; ascending: boolean }> = [];
      let limitVal: number | null = null;
      let countMode: 'exact' | null = null;
      let headOnly = false;
      let pendingUpdate: Record<string, unknown> | null = null;
      let pendingDelete = false;

      const getRows = (): Array<Record<string, unknown>> => {
        if (table === 'global_audio_tracks') {
          return Array.from(tracks.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'user_saved_audio') {
          return Array.from(saved.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'global_reels') {
          return Array.from(reels.values()) as unknown as Array<Record<string, unknown>>;
        }
        if (table === 'global_creators') {
          return Array.from(creators.values()) as unknown as Array<Record<string, unknown>>;
        }
        return [];
      };

      const executeOp = () => {
        const matched = getRows().filter((r) => filters.every((fn) => fn(r)));

        if (pendingDelete) {
          if (table === 'user_saved_audio') {
            for (const row of matched) {
              saved.delete(`${String(row.user_id)}:${String(row.audio_id)}`);
            }
          }
          return { data: [], error: null, count: matched.length };
        }

        if (pendingUpdate) {
          if (table === 'global_audio_tracks') {
            for (const row of matched) {
              const id = String(row.audio_id);
              const existing = tracks.get(id);
              if (existing) {
                tracks.set(id, { ...existing, ...(pendingUpdate as Partial<GlobalAudioTrackRow>) });
              }
            }
          }
          return { data: matched, error: null, count: matched.length };
        }

        let rows = [...matched];
        if (orderBys.length > 0) {
          rows.sort((a, b) => {
            for (const { col, ascending } of orderBys) {
              const av = a[col];
              const bv = b[col];
              if (av === bv) continue;
              if (av === null || av === undefined) return 1;
              if (bv === null || bv === undefined) return -1;
              if (typeof av === 'boolean' && typeof bv === 'boolean') {
                return ascending ? Number(av) - Number(bv) : Number(bv) - Number(av);
              }
              if (typeof av === 'number' && typeof bv === 'number') {
                return ascending ? av - bv : bv - av;
              }
              const cmp = String(av).localeCompare(String(bv));
              if (cmp !== 0) return ascending ? cmp : -cmp;
            }
            return 0;
          });
        }
        const total = rows.length;
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return {
          data: headOnly ? [] : rows,
          error: null,
          ...(countMode ? { count: total } : {}),
        };
      };

      const builder: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: 'exact'; head?: boolean }) {
          if (opts?.count === 'exact') countMode = 'exact';
          if (opts?.head) headOnly = true;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return builder;
        },
        gt(col: string, val: number) {
          filters.push((r) => typeof r[col] === 'number' && (r[col] as number) > val);
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          }
          return builder;
        },
        or() {
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderBys.push({ col, ascending: opts?.ascending !== false });
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        update(patch: Record<string, unknown>) {
          pendingUpdate = patch;
          return builder;
        },
        delete() {
          pendingDelete = true;
          return builder;
        },
        async maybeSingle() {
          const res = executeOp();
          return { data: res.data[0] || null, error: null };
        },
        then(onFulfilled: (value: unknown) => unknown) {
          return Promise.resolve(executeOp()).then(onFulfilled);
        },
        async upsert(rowsInput: Record<string, unknown> | Record<string, unknown>[]) {
          const arr = Array.isArray(rowsInput) ? rowsInput : [rowsInput];
          if (table === 'global_audio_tracks') {
            for (const row of arr) {
              const id = String(row.audio_id || '');
              if (id) {
                const prev = tracks.get(id);
                tracks.set(id, { ...(prev || {}), ...row } as GlobalAudioTrackRow);
              }
            }
          } else if (table === 'user_saved_audio') {
            for (const row of arr) {
              const uid = String(row.user_id || '');
              const aid = String(row.audio_id || '');
              if (uid && aid) {
                saved.set(`${uid}:${aid}`, {
                  user_id: uid,
                  audio_id: aid,
                  created_at: String(row.created_at || new Date().toISOString()),
                });
              }
            }
          } else if (table === 'global_reels') {
            for (const row of arr) {
              const code = String(row.shortcode || '');
              if (code) {
                const prev = reels.get(code);
                reels.set(code, { ...(prev || {}), ...row } as GlobalReelRow);
              }
            }
          } else if (table === 'global_creators') {
            for (const row of arr) {
              const h = String(row.handle || '');
              if (h) {
                const prev = creators.get(h);
                creators.set(h, { ...(prev || {}), ...row } as GlobalCreatorRow);
              }
            }
          }
          return { data: arr, error: null };
        },
      };
      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    tracks,
    saved,
    reels,
    creators,
  };
}

function makeMockAudioTrack(overrides: Partial<GlobalAudioTrackRow> & { audio_id: string }): GlobalAudioTrackRow {
  return {
    title: 'Sample Track',
    artist: 'Sample Artist',
    is_original: false,
    duration_ms: 15000,
    cover_url: 'https://scontent.cdninstagram.com/cover.jpg',
    audio_stream_url: 'https://scontent.cdninstagram.com/audio.m4a',
    r2_audio_url: null,
    sample_reel_shortcode: 'REEL001',
    usage_count: 1,
    avg_reel_views: 50_000,
    search_tags: [],
    is_trending: false,
    last_refreshed_at: '2026-12-10T00:00:00.000Z',
    updated_at: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('Instagram Music & Audio Library utilities', () => {
  it('extracts licensed track metadata from clips_metadata.music_info.music_asset_info', () => {
    const candidate = extractAudioFromRawReel({
      shortcode: 'LIC1234',
      play_count: 240_000,
      clips_metadata: {
        music_info: {
          music_asset_info: {
            audio_asset_id: '9988776655',
            title: 'Midnight Frame',
            display_artist: 'Koda',
            duration_in_ms: 28500,
            cover_artwork_thumbnail_uri: 'https://scontent.cdninstagram.com/t.jpg',
            fast_start_progressive_download_url: 'https://scontent.cdninstagram.com/fast.m4a',
            progressive_download_url: 'https://scontent.cdninstagram.com/slow.m4a',
          },
        },
      },
    });
    assert.ok(candidate);
    assert.equal(candidate.audio_id, '9988776655');
    assert.equal(candidate.title, 'Midnight Frame');
    assert.equal(candidate.artist, 'Koda');
    assert.equal(candidate.is_original, false);
    assert.equal(candidate.duration_ms, 28500);
    assert.equal(candidate.audio_stream_url, 'https://scontent.cdninstagram.com/fast.m4a');
    assert.equal(candidate.sample_reel_shortcode, 'LIC1234');
    assert.equal(candidate.reel_views, 240_000);
  });

  it('extracts original sound metadata from clips_metadata.original_sound_info', () => {
    const candidate = extractAudioFromRawReel({
      code: 'ORIG999',
      video_play_count: 120_000,
      clips_metadata: {
        original_sound_info: {
          audio_id: '44556677',
          original_audio_title: '',
          duration_in_ms: 14000,
          progressive_download_url: 'https://scontent.cdninstagram.com/orig.m4a',
          ig_artist: {
            username: 'revenco.film',
            profile_pic_url: 'https://scontent.cdninstagram.com/avatar.jpg',
          },
        },
      },
    });
    assert.ok(candidate);
    assert.equal(candidate.audio_id, '44556677');
    assert.equal(candidate.title, 'Original Audio');
    assert.equal(candidate.artist, '@revenco.film');
    assert.equal(candidate.is_original, true);
    assert.equal(candidate.audio_stream_url, 'https://scontent.cdninstagram.com/orig.m4a');
  });

  it('returns null safely when clips_metadata is null or missing valid audio_id', () => {
    assert.equal(extractAudioFromRawReel({ shortcode: 'NO_META', clips_metadata: null }), null);
    assert.equal(
      extractAudioFromRawReel({
        shortcode: 'NO_ID',
        clips_metadata: { music_info: { music_asset_info: { title: 'Missing ID' } } },
      }),
      null
    );
  });

  it('mergeAudioTrackRow increments usage, excludes null views from rolling avg, preserves r2_audio_url, and dedupes search_tags', () => {
    const existing = makeMockAudioTrack({
      audio_id: '111222',
      usage_count: 2,
      avg_reel_views: 100_000,
      search_tags: ['lofi'],
      r2_audio_url: 'https://pub-example.r2.dev/audio/111222.m4a',
      sample_reel_shortcode: 'FIRST_CODE',
    });

    const merged = mergeAudioTrackRow(
      existing,
      {
        audio_id: '111222',
        title: 'Warm Tape',
        artist: 'Koda',
        is_original: false,
        duration_ms: 20_000,
        cover_url: null,
        audio_stream_url: 'https://scontent.cdninstagram.com/new.m4a',
        sample_reel_shortcode: 'SECOND_CODE',
        reel_views: 250_000,
      },
      {
        extraTags: ['LoFi', 'Cinematic'],
        markTrending: true,
        nowIso: '2026-12-11T00:00:00.000Z',
        incrementUsageBy: 2,
        viewSamples: [250_000, null, 0],
      }
    );

    assert.equal(merged.usage_count, 4);
    // prevAvg(100_000) * prevCount(2) + validNew(250_000) / (2 + 1) = 150_000
    assert.equal(merged.avg_reel_views, 150_000);
    assert.deepEqual(merged.search_tags, ['lofi', 'cinematic']);
    assert.equal(merged.r2_audio_url, 'https://pub-example.r2.dev/audio/111222.m4a');
    assert.equal(merged.audio_stream_url, 'https://scontent.cdninstagram.com/new.m4a');
    assert.equal(merged.last_refreshed_at, '2026-12-11T00:00:00.000Z');
    assert.equal(merged.sample_reel_shortcode, 'FIRST_CODE');
    assert.equal(merged.is_trending, true);
  });

  it('parses Instagram Audio & Reel URLs and sanitizes download filenames', () => {
    assert.deepEqual(
      parseInstagramAudioOrReelInput('https://www.instagram.com/reels/audio/781234901234/'),
      { kind: 'audio', audioId: '781234901234' }
    );
    assert.deepEqual(
      parseInstagramAudioOrReelInput('https://www.instagram.com/reel/AbCd1234_x/'),
      {
        kind: 'reel',
        shortcode: 'AbCd1234_x',
        canonicalUrl: 'https://www.instagram.com/reel/AbCd1234_x/',
      }
    );
    const fname = sanitizeAudioDownloadFilename('../bad\r\n"artist"', 'Track/Title:One?');
    assert.ok(!fname.asciiFilename.includes('\r'));
    assert.ok(!fname.asciiFilename.includes('/'));
    assert.ok(fname.asciiFilename.endsWith('.m4a'));
  });
});

describe('Passive audio harvesting & Audio Library endpoints', () => {
  it('passively harvests audio tracks in syncCreatorChannel without breaking Reels missing clips_metadata', async () => {
    clearReelsServiceCachesForTests();
    const { supabase, tracks, reels } = createAudioLibraryMockSupabase();

    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              shortcode: 'HAS_AUDIO_1',
              play_count: 95_000,
              like_count: 4200,
              comment_count: 140,
              video_url: 'https://scontent.cdninstagram.com/v1.mp4',
              display_url: 'https://scontent.cdninstagram.com/t1.jpg',
              clips_metadata: {
                music_info: {
                  music_asset_info: {
                    audio_asset_id: '555001',
                    title: 'Studio Glow',
                    display_artist: 'Vesper',
                    duration_in_ms: 18000,
                    fast_start_progressive_download_url: 'https://scontent.cdninstagram.com/a1.m4a',
                  },
                },
              },
            },
            {
              shortcode: 'NO_CLIPS_META_2',
              play_count: 72_000,
              like_count: 2100,
              comment_count: 60,
              video_url: 'https://scontent.cdninstagram.com/v2.mp4',
              display_url: 'https://scontent.cdninstagram.com/t2.jpg',
              clips_metadata: null,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await syncCreatorChannel(
      { handle: 'revenco', force: true },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
      }
    );

    assert.equal(result.reels.length, 2);
    assert.equal(reels.get('HAS_AUDIO_1')?.audio_id, '555001');
    assert.equal(reels.get('NO_CLIPS_META_2')?.audio_id ?? null, null);
    assert.equal(tracks.size, 1);
    assert.equal(tracks.get('555001')?.title, 'Studio Glow');
    assert.deepEqual(tracks.get('555001')?.search_tags, ['@revenco']);
  });

  it('passively harvests audio tracks inside runUniversalReelSearch (0 extra credits)', async () => {
    clearReelsServiceCachesForTests();
    const { supabase, tracks } = createAudioLibraryMockSupabase();

    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          posts: [
            {
              shortcode: 'SEARCH_AUDIO_1',
              play_count: 180_000,
              like_count: 9000,
              comment_count: 210,
              is_video: true,
              video_url: 'https://scontent.cdninstagram.com/v3.mp4',
              owner: { username: 'creator_one', follower_count: 50_000 },
              clips_metadata: {
                original_sound_info: {
                  audio_id: '777888',
                  original_audio_title: 'Cinematic Whoosh',
                  progressive_download_url: 'https://scontent.cdninstagram.com/orig2.m4a',
                  ig_artist: { username: 'creator_one' },
                },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const searchRes = await runUniversalReelSearch(
      { userId: 'user-1', query: 'sound design', live: true },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'test-sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
      }
    );

    assert.equal(searchRes.reels.length, 1);
    assert.ok(tracks.has('777888'));
    assert.ok(tracks.get('777888')?.search_tags.includes('sound design'));
  });

  it('pullAudioLibrary supports trending with graceful 503 handling and parallel /v2/instagram/reels/search + iTunes search', async () => {
    const preCached: GlobalAudioTrackRow[] = Array.from({ length: 6 }, (_, i) =>
      makeMockAudioTrack({
        audio_id: `cached_${i}`,
        title: `Jazz Loop ${i}`,
        artist: `Artist ${i}`,
        search_tags: ['jazz'],
        usage_count: 10 - i,
      })
    );
    const { supabase, tracks } = createAudioLibraryMockSupabase({ tracks: preCached });

    const calledUrls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('/v1/instagram/reels/trending')) {
        return new Response(JSON.stringify({ message: 'No play counts' }), { status: 503 });
      }
      if (url.includes('/v2/instagram/reels/search')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                shortcode: 'SYN2',
                play_count: 65_000,
                video_url: 'https://scontent.cdninstagram.com/syn2.mp4',
                clips_metadata: {
                  music_info: {
                    music_asset_info: {
                      audio_asset_id: 'syn_track_2',
                      title: 'Analog Pulse',
                      display_artist: 'Tape',
                      progressive_download_url: 'https://scontent.cdninstagram.com/syn2.m4a',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('itunes.apple.com/search')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackId: 901234,
                trackName: 'Analog Pulse',
                artistName: 'Tape',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/cover/100x100bb.jpg',
                previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview1.m4a',
                trackTimeMillis: 192000,
              },
              {
                trackId: 901235,
                trackName: 'Synthwave Nights',
                artistName: 'Arcade Drive',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/cover2/100x100bb.jpg',
                previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview2.m4a',
                trackTimeMillis: 210000,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    // 1) Cache-first hit (>= 6 clean unique tracks -> 0 API calls)
    const cacheHit = await pullAudioLibrary(
      { userId: 'u1', query: 'jazz', mode: 'search' },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'sc-key' }, fetchImpl, retryDelayMs: 0 }
    );
    assert.equal(cacheHit.fromCache, true);
    assert.equal(cacheHit.creditsUsed, 0);
    assert.equal(cacheHit.tracks.length, 6);
    assert.equal(calledUrls.length, 0);

    // 2) Live parallel search: /v2/instagram/reels/search (1 SC credit, NEVER /search/popular) + iTunes (0 SC credits)
    const liveSearch = await pullAudioLibrary(
      { userId: 'u1', query: 'synthwave', mode: 'search' },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
      }
    );
    assert.equal(liveSearch.fromCache, false);
    assert.equal(liveSearch.creditsUsed, 1);
    assert.ok(!calledUrls.some((u) => u.includes('/v1/instagram/search/popular')));
    assert.ok(calledUrls.some((u) => u.includes('/v2/instagram/reels/search') && u.includes('cache_max_age=7d')));
    assert.ok(calledUrls.some((u) => u.includes('itunes.apple.com/search')));
    // Instagram match 'Analog Pulse' by 'Tape' merges with iTunes duplicate and borrows artwork
    const mergedAnalog = liveSearch.tracks.find((t) => t.title === 'Analog Pulse');
    assert.ok(mergedAnalog);
    assert.equal(mergedAnalog.audio_id, 'syn_track_2');
    assert.ok(mergedAnalog.cover_url?.includes('300x300bb.jpg'));
    // Unique iTunes catalog match also returned
    assert.ok(liveSearch.tracks.some((t) => t.audio_id === 'itunes:901235'));
    assert.ok(tracks.has('syn_track_2'));

    // 3) Trending 503 graceful handling (does not throw, shows cached non-original tracks)
    const trendingRes = await pullAudioLibrary(
      { userId: 'u1', mode: 'trending' },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'sc-key' }, fetchImpl, retryDelayMs: 0 }
    );
    assert.equal(trendingRes.creditsUsed, 0);
    assert.ok(trendingRes.warning);
    assert.ok(trendingRes.tracks.length >= 6);
  });

  it('queryAudioLibrary, toggleUserSavedAudio, getAudioTrackReels, and resolveAudioStreamSource work end-to-end', async () => {
    const initialTracks = [
      makeMockAudioTrack({
        audio_id: 'tr_r2',
        title: 'R2 Track',
        artist: 'Creator A',
        r2_audio_url: 'https://pub-example.r2.dev/audio/tr_r2.m4a',
        usage_count: 15,
        is_trending: true,
      }),
      makeMockAudioTrack({
        audio_id: 'tr_exp',
        title: 'Expired Track',
        artist: 'Creator B',
        audio_stream_url: null,
        r2_audio_url: null,
        sample_reel_shortcode: 'EXP_REEL_1',
        usage_count: 3,
      }),
    ];

    const { supabase, tracks } = createAudioLibraryMockSupabase({ tracks: initialTracks });

    // Save toggle
    const save1 = await toggleUserSavedAudio({ userId: 'u1', audioId: 'tr_r2' }, { supabase });
    assert.equal(save1.saved, true);

    const savedQuery = await queryAudioLibrary(
      { userId: 'u1', sort: 'saved', q: 'creator a' },
      { supabase }
    );
    assert.equal(savedQuery.tracks.length, 1);
    assert.equal(savedQuery.tracks[0].is_saved, true);

    const save2 = await toggleUserSavedAudio({ userId: 'u1', audioId: 'tr_r2' }, { supabase });
    assert.equal(save2.saved, false);

    // Self-healing stream resolution: R2 first, then 1-time refresh via sample_reel_shortcode
    const r2Source = await resolveAudioStreamSource('tr_r2', {}, { supabase });
    assert.ok(r2Source);
    assert.equal(r2Source.mode, 'r2');

    let refreshHits = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/instagram/post')) {
        refreshHits += 1;
        return new Response(
          JSON.stringify({
            shortcode: 'EXP_REEL_1',
            clips_metadata: {
              music_info: {
                music_asset_info: {
                  audio_asset_id: 'tr_exp',
                  title: 'Expired Track',
                  display_artist: 'Creator B',
                  fast_start_progressive_download_url: 'https://scontent.cdninstagram.com/refreshed.m4a',
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/instagram/audio/reels')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                shortcode: 'AUD_REEL_1',
                play_count: 90_000,
                video_url: 'https://scontent.cdninstagram.com/v_aud.mp4',
                clips_metadata: {
                  music_info: {
                    music_asset_info: {
                      audio_asset_id: 'tr_exp',
                      title: 'Expired Track',
                      display_artist: 'Creator B',
                      fast_start_progressive_download_url: 'https://scontent.cdninstagram.com/refreshed.m4a',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    }) as typeof fetch;

    const healed = await resolveAudioStreamSource(
      'tr_exp',
      { forceRefresh: true },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'sc-key' }, fetchImpl }
    );
    assert.ok(healed);
    assert.equal(refreshHits, 1);
    assert.equal(healed.refreshed, true);
    assert.equal(healed.streamUrl, 'https://scontent.cdninstagram.com/refreshed.m4a');
    assert.equal(
      tracks.get('tr_exp')?.audio_stream_url,
      'https://scontent.cdninstagram.com/refreshed.m4a'
    );

    // getAudioTrackReels fetches live when < 4 cached reels exist
    const reelsResult = await getAudioTrackReels(
      { userId: 'u1', audioId: 'tr_exp' },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
      }
    );
    assert.equal(reelsResult.fromCache, false);
    assert.equal(reelsResult.creditsUsed, 1);
    assert.equal(reelsResult.reels.length, 1);
    assert.equal(reelsResult.reels[0].shortcode, 'AUD_REEL_1');
  });

  it('normalizeAndDedupeSounds filters generic Original audio spam and collapses same-creator duplicates', () => {
    assert.equal(
      isGenericOriginalAudio({ title: 'Original audio', artist: '@essens__md', is_original: true }),
      true
    );
    assert.equal(
      isGenericOriginalAudio({ title: 'Sonido original', artist: '@creator_es', is_original: true }),
      true
    );
    assert.equal(
      isGenericOriginalAudio({ title: 'Оригинальный звук', artist: '@creator_ru', is_original: true }),
      true
    );
    assert.equal(
      isGenericOriginalAudio({ title: '', artist: '@silent_creator', is_original: true }),
      true
    );
    assert.equal(
      isGenericOriginalAudio({ title: 'Just Work Man', artist: 'Artist X', is_original: false }),
      false
    );

    const sevenSpamCards: GlobalAudioTrackRow[] = Array.from({ length: 7 }, (_, i) =>
      makeMockAudioTrack({
        audio_id: `essens_orig_${i}`,
        title: i % 2 === 0 ? 'Original audio' : 'Original sound',
        artist: '@essens__md',
        is_original: true,
        usage_count: 1,
        avg_reel_views: 10_000 * (i + 1),
      })
    );

    const input: GlobalAudioTrackRow[] = [
      ...sevenSpamCards,
      makeMockAudioTrack({
        audio_id: 'viral_orig_multi',
        title: 'Original audio',
        artist: '@sound_designer',
        is_original: true,
        usage_count: 32,
        unique_creators: 12,
      }),
      makeMockAudioTrack({
        audio_id: 'song_ig_1',
        title: 'Just Work Man',
        artist: 'Creator Beats',
        is_original: false,
        usage_count: 14,
        avg_reel_views: 120_000,
        cover_url: null,
      }),
      mapItunesSongToAudioTrack({
        trackId: 555111,
        trackName: 'Just Work Man',
        artistName: 'Creator Beats',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
        previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
        trackTimeMillis: 145_000,
      })!,
    ];

    // Default (Music Only): hides all 7 @essens__md original voiceovers, keeps viral multi-creator trend & deduped song
    const musicOnly = normalizeAndDedupeSounds(input, { includeOriginalAudio: false });
    assert.equal(musicOnly.length, 2);
    assert.ok(!musicOnly.some((t) => t.artist === '@essens__md'));
    assert.ok(musicOnly.some((t) => t.audio_id === 'viral_orig_multi'));
    const mergedSong = musicOnly.find((t) => t.title === 'Just Work Man');
    assert.ok(mergedSong);
    assert.equal(mergedSong.audio_id, 'song_ig_1');
    assert.equal(mergedSong.usage_count, 14);
    assert.ok(mergedSong.cover_url?.includes('300x300bb.jpg'));

    // With Original Audio enabled: collapses all 7 @essens__md cards into ONE grouped entry with 7 uses
    const withOrig = normalizeAndDedupeSounds(input, { includeOriginalAudio: true });
    const essensCards = withOrig.filter((t) => t.artist === '@essens__md');
    assert.equal(essensCards.length, 1);
    assert.equal(essensCards[0].usage_count, 7);
    assert.equal(essensCards[0].avg_reel_views, 40_000);
  });

  it('searching a specific song ("just work man") recovers cleanly via iTunes when ScrapeCreators returns 404', async () => {
    const { supabase } = createAudioLibraryMockSupabase();

    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.scrapecreators.com')) {
        return new Response(
          JSON.stringify({ message: 'Instagram does not have a popular page for that query' }),
          { status: 404 }
        );
      }
      if (url.includes('itunes.apple.com/search')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                trackId: 777001,
                trackName: 'Just Work Man',
                artistName: 'Edit Anthem',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/jwm/100x100bb.jpg',
                previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/jwm.m4a',
                trackTimeMillis: 162_000,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    }) as typeof fetch;

    const searchRes = await pullAudioLibrary(
      { userId: 'u1', query: 'just work man', mode: 'search' },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'sc-key' }, fetchImpl, retryDelayMs: 0 }
    );

    assert.equal(searchRes.creditsUsed, 0);
    assert.equal(searchRes.tracks.length, 1);
    assert.equal(searchRes.tracks[0].audio_id, 'itunes:777001');
    assert.equal(searchRes.tracks[0].title, 'Just Work Man');
    assert.equal(searchRes.tracks[0].source, 'catalog');
    assert.equal(
      searchRes.tracks[0].audio_stream_url,
      'https://audio-ssl.itunes.apple.com/itunes-assets/jwm.m4a'
    );

    // Stream source resolves directly for iTunes catalog track without hitting ScrapeCreators
    const resolved = await resolveAudioStreamSource('itunes:777001', {}, { supabase, fetchImpl });
    assert.ok(resolved);
    assert.equal(resolved.streamUrl, 'https://audio-ssl.itunes.apple.com/itunes-assets/jwm.m4a');
  });

  it('Pull Trending filters out generic Original audio spam from /v1/instagram/reels/trending', async () => {
    const { supabase } = createAudioLibraryMockSupabase();

    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/instagram/reels/trending')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                shortcode: 'TR_SPAM_1',
                play_count: 80_000,
                video_url: 'https://scontent.cdninstagram.com/s1.mp4',
                clips_metadata: {
                  original_sound_info: {
                    audio_id: 'spam_orig_1',
                    original_audio_title: 'Original audio',
                    progressive_download_url: 'https://scontent.cdninstagram.com/s1.m4a',
                    ig_artist: { username: 'essens__md' },
                  },
                },
              },
              {
                shortcode: 'TR_SONG_1',
                play_count: 350_000,
                video_url: 'https://scontent.cdninstagram.com/m1.mp4',
                clips_metadata: {
                  music_info: {
                    music_asset_info: {
                      audio_asset_id: 'real_trend_song_1',
                      title: 'Golden Hour Phonk',
                      display_artist: 'Nova',
                      fast_start_progressive_download_url: 'https://scontent.cdninstagram.com/m1.m4a',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    const trending = await pullAudioLibrary(
      { userId: 'u1', mode: 'trending' },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
      }
    );

    assert.equal(trending.tracks.length, 1);
    assert.equal(trending.tracks[0].audio_id, 'real_trend_song_1');
    assert.equal(trending.tracks[0].title, 'Golden Hour Phonk');
    assert.equal(trending.tracks[0].is_trending, true);
  });

  it('Newest sort gracefully falls back when updated_at column does not exist in global_audio_tracks', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const seededTracks: GlobalAudioTrackRow[] = [
      {
        audio_id: 'aud_old',
        title: 'Older Track',
        artist: 'Artist Old',
        is_original: false,
        duration_ms: null,
        cover_url: null,
        audio_stream_url: null,
        avg_reel_views: null,
        usage_count: 5,
        search_tags: [],
        is_trending: false,
        created_at: '2026-01-01T00:00:00.000Z',
      },
      {
        audio_id: 'aud_new',
        title: 'Fresh Track',
        artist: 'Artist New',
        is_original: false,
        duration_ms: null,
        cover_url: null,
        audio_stream_url: null,
        avg_reel_views: null,
        usage_count: 2,
        search_tags: [],
        is_trending: false,
        created_at: '2026-06-15T00:00:00.000Z',
      },
    ];

    // Custom mock Supabase that throws Supabase's exact column error whenever `.order('updated_at', ...)` is used
    const fakeSupabase = {
      from(table: string) {
        let usedUpdatedAtOrder = false;
        let isHeadCount = false;
        const builder: Record<string, unknown> = {
          select(_cols?: string, opts?: { head?: boolean }) {
            if (opts?.head) isHeadCount = true;
            return builder;
          },
          eq() {
            return builder;
          },
          in() {
            return builder;
          },
          or() {
            return builder;
          },
          order(col: string) {
            if (col === 'updated_at') usedUpdatedAtOrder = true;
            return builder;
          },
          limit() {
            return builder;
          },
          then(resolve: (val: unknown) => void) {
            if (table === 'user_saved_audio') {
              resolve({ data: [], error: null });
              return;
            }
            if (isHeadCount) {
              resolve({ count: seededTracks.length, data: null, error: null });
              return;
            }
            if (usedUpdatedAtOrder) {
              resolve({
                data: null,
                error: { message: 'column global_audio_tracks.updated_at does not exist' },
              });
              return;
            }
            resolve({ data: seededTracks, error: null });
          },
        };
        return builder;
      },
    } as unknown as SupabaseClient;

    const res = await queryAudioLibrary(
      { userId: 'u1', sort: 'newest', limit: 1, offset: 0 },
      { supabase: fakeSupabase }
    );
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].audio_id, 'aud_new');
    assert.equal(res.has_more, true);
    assert.equal(res.total_cached, 2);
  });

  it('pullCreatorDnaAudioMix resolves AI queries with bounded credits, tags DNA fit, caches per user+DNA, and supports clip hotspots', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const { supabase } = createAudioLibraryMockSupabase();
    let scCalls = 0;

    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/instagram/reels/search')) {
        scCalls += 1;
        return new Response(
          JSON.stringify({
            items: [
              {
                shortcode: `DNA_REEL_${scCalls}`,
                play_count: 420_000,
                video_url: 'https://scontent.cdninstagram.com/dna.mp4',
                clips_metadata: {
                  music_info: {
                    music_asset_info: {
                      audio_cluster_id: `dna_ig_${scCalls}`,
                      title: `Focus Beat ${scCalls}`,
                      display_artist: 'Studio Producer',
                      duration_in_ms: 28_000,
                      progressive_download_url: `https://scontent.cdninstagram.com/dna_${scCalls}.m4a`,
                      highlight_start_times_in_ms: [9000],
                    },
                    music_consumption_info: {
                      formatted_clips_media_count: '22.4K',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('itunes.apple.com/search')) {
        const parsed = new URL(url);
        const term = parsed.searchParams.get('term') || 'mix';
        return new Response(
          JSON.stringify({
            results: [
              {
                trackId: Math.abs(term.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) + 1000,
                trackName: `Catalog ${term}`,
                artistName: 'DNA Artist',
                previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/dna-preview.m4a',
                trackTimeMillis: 30_000,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    const first = await pullCreatorDnaAudioMix(
      {
        userId: 'creator_1',
        dna: { niche: 'AI & SaaS', tone: 'Direct & Tactical', contentPillars: ['Workflows'] },
        page: 1,
        limit: 2,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
        generateDnaQueries: async () => [
          { query: 'minimal tech lofi', fitTag: 'Voiceover bed · AI & SaaS' },
          { query: 'clean synth bass', fitTag: 'Hook drop · AI & SaaS' },
          { query: 'ambient focus instrumental', fitTag: 'B-roll montage · AI & SaaS' },
        ],
      }
    );

    assert.equal(first.fromCache, false);
    assert.ok(first.creditsUsed <= 2);
    assert.equal(first.tracks.length, 2);
    assert.ok(first.tracks.every((t) => Boolean(t.dna_fit_reason)));
    assert.equal(first.has_more, true);

    // Record a clip hotspot and confirm cached page 2 uses 0 credits & hydrates hotspot
    const targetId = first.tracks[0].audio_id;
    const hotspot = recordServerClipDownloadStat(targetId, 11.1, 23.4);
    assert.ok(hotspot && hotspot.count === 1);

    const cachedRepeat = await pullCreatorDnaAudioMix(
      {
        userId: 'creator_1',
        dna: { niche: 'AI & SaaS', tone: 'Direct & Tactical', contentPillars: ['Workflows'] },
        page: 1,
        limit: 2,
      },
      { supabase, env: { SCRAPECREATORS_API_KEY: 'sc-key' }, fetchImpl }
    );
    assert.equal(cachedRepeat.fromCache, true);
    assert.equal(cachedRepeat.creditsUsed, 0);
    assert.equal(cachedRepeat.tracks[0].most_downloaded_segment?.count, 1);
  });

  it('reuses cached DNA query plan across Page 2+ without waiting on Gemini again and paginates live trending batches', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const { supabase } = createAudioLibraryMockSupabase();
    let aiQueryCalls = 0;

    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/instagram/reels/search')) {
        const parsed = new URL(url);
        const query = parsed.searchParams.get('query') || 'mix';
        const page = parsed.searchParams.get('page') || '1';
        return new Response(
          JSON.stringify({
            items: [
              {
                shortcode: `SC_${query.slice(0, 4)}_${page}`,
                play_count: 150_000,
                video_url: 'https://scontent.cdninstagram.com/v.mp4',
                clips_metadata: {
                  music_info: {
                    music_asset_info: {
                      audio_cluster_id: `aud_${query.replace(/\s+/g, '_')}_${page}`,
                      title: `Track ${query} p${page}`,
                      display_artist: 'Producer X',
                      progressive_download_url: 'https://scontent.cdninstagram.com/a.m4a',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('itunes.apple.com/search')) {
        const parsed = new URL(url);
        const term = parsed.searchParams.get('term') || 'mix';
        const hash = Math.abs(term.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));
        return new Response(
          JSON.stringify({
            results: [
              {
                trackId: hash % 9_000_000,
                trackName: `Catalog ${term}`,
                artistName: 'Studio Artist',
                previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
                trackTimeMillis: 30_000,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    const generateDnaQueries = async () => {
      aiQueryCalls += 1;
      return [
        { query: 'minimal tech lofi', fitTag: 'Voiceover bed · Tech' },
        { query: 'clean synth bass', fitTag: 'Hook drop · Tech' },
        { query: 'deep focus beat', fitTag: 'B-roll · Tech' },
        { query: 'ambient edit pulse', fitTag: 'Montage · Tech' },
      ];
    };

    const page1 = await pullCreatorDnaAudioMix(
      {
        userId: 'fast_creator',
        dna: { niche: 'Tech Reviews', tone: 'Crisp' },
        page: 1,
        limit: 10,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
        generateDnaQueries,
      }
    );
    assert.equal(aiQueryCalls, 1);

    // Forced Page 2 live batch reuses cached DNA query plan (aiQueryCalls stays 1!)
    const page2 = await pullCreatorDnaAudioMix(
      {
        userId: 'fast_creator',
        dna: { niche: 'Tech Reviews', tone: 'Crisp' },
        page: 2,
        limit: 10,
        force: true,
        excludeIds: page1.tracks.map((t) => t.audio_id),
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
        generateDnaQueries,
      }
    );
    assert.equal(aiQueryCalls, 1);
    assert.ok(page2.tracks.length > 0);
    const page1Ids = new Set(page1.tracks.map((t) => t.audio_id));
    assert.ok(page2.tracks.every((t) => !page1Ids.has(t.audio_id)));

    // Paginated trending page 2 rotates seeds & filters excludeIds
    const trendingPage2 = await pullAudioLibrary(
      {
        userId: 'fast_creator',
        mode: 'trending',
        page: 2,
        excludeIds: ['aud_already_seen'],
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-key' },
        fetchImpl,
        mirrorImage: async () => null,
        retryDelayMs: 0,
      }
    );
    assert.ok(trendingPage2.tracks.length > 0);
    assert.ok(!trendingPage2.tracks.some((t) => t.audio_id === 'aud_already_seen'));
  });

  it('falls back cleanly to deterministic DNA queries and cached tracks when AI and upstream fetches exceed strict timeouts', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const { supabase } = createAudioLibraryMockSupabase({
      tracks: [
        {
          audio_id: 'aud_cached_fallback_1',
          title: 'Warm Lofi Focus',
          artist: 'Analog Tape',
          is_original: false,
          duration_ms: 28_000,
          cover_url: null,
          audio_stream_url: 'https://audio-ssl.itunes.apple.com/cached_fallback.m4a',
          usage_count: 14,
          global_usage_count: 25_000,
          global_usage_label: '25K IG Reels',
          avg_reel_views: 310_000,
          search_tags: ['fitness', 'dna_mix'],
          is_trending: true,
        },
      ],
    });

    const hangingFetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }
      })) as unknown as typeof fetch;

    const hangingAi = async () =>
      new Promise<Array<{ query: string; fitTag: string }>>(() => {
        // intentionally never resolves
      });

    const startedAt = Date.now();
    const res = await pullCreatorDnaAudioMix(
      {
        userId: 'timeout_creator',
        dna: { niche: 'Fitness', tone: 'Motivational' },
        page: 1,
        limit: 10,
      },
      {
        supabase,
        env: { SCRAPECREATORS_API_KEY: 'sc-timeout-key' },
        fetchImpl: hangingFetch,
        mirrorImage: async () => null,
        retryDelayMs: 0,
        generateDnaQueries: hangingAi,
        dnaAiTimeoutMs: 40,
        soundUpstreamTimeoutMs: 60,
      }
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Expected DNA mix to respect short timeouts, took ${elapsedMs}ms`);
    assert.ok(res.queries.length >= 4, 'Should fall back to deterministic DNA music queries when AI stalls');
    assert.ok(
      res.tracks.some((t) => t.audio_id === 'aud_cached_fallback_1'),
      'Should still return cached/catalog tracks when upstream fetches time out'
    );
  });

  it('toggleUserSavedAudio and Saved lookup succeed when user_saved_audio lacks created_at column and honor explicit saved flag', async () => {
    clearAudioLibraryRuntimeCachesForTests();
    const savedRows = new Map<string, { user_id: string; audio_id: string }>();
    const trackMap = new Map<string, GlobalAudioTrackRow>([
      [
        'tr_schema_test',
        makeMockAudioTrack({
          audio_id: 'tr_schema_test',
          title: 'Schema Safe Track',
          artist: 'Audio Studio',
          usage_count: 9,
        }),
      ],
    ]);

    const schemaStrictSupabase = {
      from(table: string) {
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        let selectedCols = '*';
        let isDelete = false;
        const builder: Record<string, unknown> = {
          select(cols = '*') {
            selectedCols = cols;
            return builder;
          },
          eq(col: string, val: unknown) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          in(col: string, vals: unknown[]) {
            const set = new Set(vals);
            filters.push((r) => set.has(r[col]));
            return builder;
          },
          order(col: string) {
            if (table === 'user_saved_audio' && col === 'created_at') {
              // Simulate missing created_at on order trigger later
              selectedCols = `${selectedCols},__missing_created_at_order__`;
            }
            return builder;
          },
          limit() {
            return builder;
          },
          delete() {
            isDelete = true;
            return builder;
          },
          async upsert(rowsInput: Record<string, unknown> | Record<string, unknown>[]) {
            const arr = Array.isArray(rowsInput) ? rowsInput : [rowsInput];
            for (const row of arr) {
              if ('created_at' in row && table === 'user_saved_audio') {
                return {
                  data: null,
                  error: { message: 'Could not find the created_at column of user_saved_audio in schema cache' },
                };
              }
              if (table === 'user_saved_audio') {
                const key = `${String(row.user_id)}:${String(row.audio_id)}`;
                savedRows.set(key, {
                  user_id: String(row.user_id),
                  audio_id: String(row.audio_id),
                });
              }
            }
            return { data: arr, error: null };
          },
          async maybeSingle() {
            const rows =
              table === 'global_audio_tracks'
                ? Array.from(trackMap.values()).filter((r) =>
                    filters.every((fn) => fn(r as unknown as Record<string, unknown>))
                  )
                : [];
            return { data: rows[0] || null, error: null };
          },
          then(resolve: (val: unknown) => void) {
            if (table === 'user_saved_audio') {
              if (
                selectedCols.includes('created_at') ||
                selectedCols.includes('__missing_created_at_order__')
              ) {
                resolve({
                  data: null,
                  error: { message: 'column user_saved_audio.created_at does not exist' },
                });
                return;
              }
              const matched = Array.from(savedRows.values()).filter((r) =>
                filters.every((fn) => fn(r as unknown as Record<string, unknown>))
              );
              if (isDelete) {
                for (const row of matched) {
                  savedRows.delete(`${row.user_id}:${row.audio_id}`);
                }
                resolve({ data: [], error: null });
                return;
              }
              resolve({ data: matched, error: null });
              return;
            }
            if (table === 'global_audio_tracks') {
              const matched = Array.from(trackMap.values()).filter((r) =>
                filters.every((fn) => fn(r as unknown as Record<string, unknown>))
              );
              resolve({ data: matched, error: null });
              return;
            }
            resolve({ data: [], error: null });
          },
        };
        return builder;
      },
    } as unknown as SupabaseClient;

    // Explicit save: true works even without created_at column
    const firstSave = await toggleUserSavedAudio(
      { userId: 'u_schema', audioId: 'tr_schema_test', saved: true },
      { supabase: schemaStrictSupabase }
    );
    assert.equal(firstSave.saved, true);
    assert.equal(firstSave.track?.is_saved, true);

    // Repeating explicit saved: true stays saved (idempotent)
    const repeatSave = await toggleUserSavedAudio(
      { userId: 'u_schema', audioId: 'tr_schema_test', saved: true },
      { supabase: schemaStrictSupabase }
    );
    assert.equal(repeatSave.saved, true);

    // Query saved tab succeeds without user_saved_audio.created_at
    const savedList = await queryAudioLibrary(
      { userId: 'u_schema', sort: 'saved' },
      { supabase: schemaStrictSupabase }
    );
    assert.equal(savedList.tracks.length, 1);
    assert.equal(savedList.tracks[0].audio_id, 'tr_schema_test');
    assert.equal(savedList.tracks[0].is_saved, true);

    // Explicit saved: false removes it cleanly
    const unsave = await toggleUserSavedAudio(
      { userId: 'u_schema', audioId: 'tr_schema_test', saved: false },
      { supabase: schemaStrictSupabase }
    );
    assert.equal(unsave.saved, false);

    const savedListAfter = await queryAudioLibrary(
      { userId: 'u_schema', sort: 'saved' },
      { supabase: schemaStrictSupabase }
    );
    assert.equal(savedListAfter.tracks.length, 0);
  });
});



