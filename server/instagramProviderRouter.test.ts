import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AllIgProvidersExhaustedError,
  DEGRADED_CIRCUIT_COOLDOWN_MS,
  EXHAUSTED_CIRCUIT_COOLDOWN_MS,
  HERASCRAPE_IG_BASE_URL,
  HERASCRAPE_UTILITY_BASE_URL,
  IgProviderError,
  SHORTVID_BASE_URL,
  clearHeraScrapeUserIdCacheForTests,
  computeSafeNormalizedEngagementRate,
  createInstagramProviderRouter,
  createSupabaseCreatorPkHooks,
  discoverProviderApiKeys,
  extractCachedPkFromCreatorTags,
  extractNormalizedPlayCount,
  getHeraScrapeUserPosts,
  getInstagramProviderRouter,
  hasNonScIgProviderConfigured,
  heraScrapeAdapter,
  normalizeHeraAudioItem,
  normalizeHeraReel,
  normalizeShortVidReel,
  parseIgProviderPriority,
  resetProviderCircuitBreakers,
  routeLegacyInstagramPath,
  shortVidApiAdapter,
  type IgProviderAdapter,
} from './services/igProviders/index.ts';
import { fetchChannelPulseFast } from './channelPulseSyncService.ts';
import { isScrapeCreatorsEnvKeyName } from './scrapeCreatorsPool.ts';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('getUserReels hits shortvidapi first, trips breaker on HTTP 402, and returns normalized herascrape reels on the SAME request', async () => {
  clearHeraScrapeUserIdCacheForTests();
  let now = 1_700_000_000_000;
  const warnings: string[] = [];
  const calledUrls: string[] = [];

  const env = {
    SHORTVID_API_KEY: 'sv_test_secret_1111',
    HERASCRAPE_API_KEY: 'hs_test_secret_2222',
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calledUrls.push(url);

    if (url.startsWith(SHORTVID_BASE_URL)) {
      assert.equal(headers.get('x-api-key'), 'sv_test_secret_1111');
      return jsonRes({ status: 'error', error: 'insufficient credits' }, 402);
    }

    if (url === `${HERASCRAPE_IG_BASE_URL}/users/username/nike`) {
      assert.equal(headers.get('x-api-key'), 'hs_test_secret_2222');
      return jsonRes({
        status: 'success',
        data: {
          user: {
            pk: '13460080',
            username: 'nike',
            full_name: 'Nike',
            follower_count: 300_000_000,
          },
        },
      });
    }

    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/13460080/reels`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'DfpU4xcsnw8',
              pk: '4028843203975347260',
              play_count: 4_068_447,
              video_view_count: 1_200_000,
              like_count: 72_251,
              comment_count: 349,
              caption: { text: 'Just do it.' },
              taken_at: 1_700_000_000,
              video_duration: 18.5,
              product_type: 'clips',
              user: { pk: '13460080', username: 'nike' },
              thumbnail_url: 'https://cdn.example.com/thumb.jpg',
              video_url: 'https://cdn.example.com/video.mp4',
            },
          ],
          next_cursor: 'cur_page_2',
          has_more: true,
        },
      });
    }

    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const router = createInstagramProviderRouter({
    nowMs: () => now,
    retryDelayMs: 0,
    logWarn: (msg) => warnings.push(msg),
  });

  // First call: tries ShortVidAPI -> 402 -> trips breaker -> seamlessly returns Herascrape data!
  const first = await router.getUserReels('nike', null, { env, fetchImpl });
  assert.equal(first.provider, 'herascrape');
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].shortcode, 'DfpU4xcsnw8');
  assert.equal(first.items[0].views, 4_068_447);
  assert.equal(first.items[0].userId, '13460080');
  assert.equal(first.nextCursor, 'cur_page_2');
  assert.equal(first.hasMore, true);
  assert.equal(first.items[0].engagementRate, 1.78);

  // One clear warning logged with ZERO raw API keys leaked
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /shortvidapi exhausted \(HTTP 402\).*herascrape/i);
  assert.ok(!warnings[0].includes('sv_test_secret_1111'));
  assert.ok(!warnings[0].includes('hs_test_secret_2222'));

  // Health snapshot shows shortvidapi exhausted with 30m cooldown
  const snap1 = router.getHealthSnapshot({ env });
  const sv1 = snap1.providers.find((p) => p.name === 'shortvidapi')!;
  assert.equal(sv1.state, 'exhausted');
  assert.equal(sv1.failoverCount, 1);
  assert.equal(sv1.cooldownEndsAt, new Date(now + EXHAUSTED_CIRCUIT_COOLDOWN_MS).toISOString());

  // Second call: MUST skip tripped ShortVidAPI (0 calls) AND reuse cached pk for nike (0 lookup calls!)
  calledUrls.length = 0;
  const second = await router.getUserReels('nike', 'cur_page_2', { env, fetchImpl });
  assert.equal(second.provider, 'herascrape');
  assert.equal(calledUrls.filter((u) => u.startsWith(SHORTVID_BASE_URL)).length, 0);
  assert.equal(
    calledUrls.filter((u) => u.includes('/users/username/nike')).length,
    0,
    '2nd getUserReels("nike") must reuse cached numeric pk without calling /users/username/nike'
  );
  assert.equal(calledUrls.length, 1);
  assert.match(calledUrls[0], /\/users\/13460080\/reels\?cursor=cur_page_2$/);

  // Manual reset restores ShortVidAPI immediately
  router.resetCircuitBreakers();
  const snapAfterReset = router.getHealthSnapshot({ env });
  assert.equal(snapAfterReset.providers.find((p) => p.name === 'shortvidapi')?.state, 'healthy');

  // Calling again after reset hits ShortVidAPI again
  calledUrls.length = 0;
  await router.getUserReels('nike', null, { env, fetchImpl });
  assert.equal(calledUrls.filter((u) => u.startsWith(SHORTVID_BASE_URL)).length, 1);

  // Advance clock past 30m cooldown to verify automatic recovery too
  now += EXHAUSTED_CIRCUIT_COOLDOWN_MS + 1;
  calledUrls.length = 0;
  await router.getUserReels('nike', null, { env, fetchImpl });
  assert.equal(calledUrls.filter((u) => u.startsWith(SHORTVID_BASE_URL)).length, 1);
});

test('both shortvidapi and herascrape 402 fails over to scrapecreators if configured, otherwise throws ALL_IG_PROVIDERS_EXHAUSTED', async () => {
  clearHeraScrapeUserIdCacheForTests();
  const envWithSc = {
    SHORTVID_API_KEY: 'sv_dead_1111',
    HERASCRAPE_API_KEY: 'hs_dead_2222',
    SCRAPECREATORS_API_KEY: 'sc_backup_3333',
  };

  let scCalls = 0;
  const mockScAdapter: IgProviderAdapter = {
    name: 'scrapecreators',
    supports: {
      profile: true,
      userReels: true,
      userPosts: false,
      post: true,
      searchUsers: true,
      hashtagTop: false,
      similarCreators: false,
      trendingAudio: false,
      audioReels: false,
    },
    isConfigured: (e) => Boolean(e?.SCRAPECREATORS_API_KEY),
    async getProfile(u) {
      throw new Error(`unused ${u}`);
    },
    async getUserReels(u) {
      scCalls += 1;
      return {
        items: [
          {
            shortcode: 'SC_BACKUP_1',
            id: '999',
            username: u,
            userId: '123',
            caption: 'Backup reel',
            postedAt: null,
            durationSec: 12,
            views: 50_000,
            likes: 2_500,
            comments: 100,
            engagementRate: 5.2,
            thumbnailUrl: '',
            videoUrl: '',
            audioId: null,
            audioTitle: null,
            audioArtist: null,
            isOriginalAudio: null,
            productType: 'clips',
            provider: 'scrapecreators',
          },
        ],
        nextCursor: null,
        hasMore: false,
        provider: 'scrapecreators',
      };
    },
    async getPost() {
      throw new Error('unused');
    },
  };

  const fetchBoth402: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(SHORTVID_BASE_URL)) {
      return jsonRes({ error: 'out of credits' }, 402);
    }
    return jsonRes(
      { status: 'error', error_code: 'insufficient_balance', detail: 'Balance is $0.00' },
      402
    );
  };

  const routerWithSc = createInstagramProviderRouter({
    adapters: { scrapecreators: mockScAdapter },
    retryDelayMs: 0,
    logWarn: () => undefined,
  });

  const fallbackRes = await routerWithSc.getUserReels('nike', null, {
    env: envWithSc,
    fetchImpl: fetchBoth402,
  });
  assert.equal(fallbackRes.provider, 'scrapecreators');
  assert.equal(scCalls, 1);

  // Without ScrapeCreators keys -> throws typed AllIgProvidersExhaustedError (HTTP 402)
  const envNoSc = {
    SHORTVID_API_KEY: 'sv_dead_1111',
    HERASCRAPE_API_KEY: 'hs_dead_2222',
  };
  const routerNoSc = createInstagramProviderRouter({
    retryDelayMs: 0,
    logWarn: () => undefined,
  });

  await assert.rejects(
    () => routerNoSc.getUserReels('nike', null, { env: envNoSc, fetchImpl: fetchBoth402 }),
    (err: unknown) => {
      assert.ok(err instanceof AllIgProvidersExhaustedError);
      assert.equal(err.code, 'ALL_IG_PROVIDERS_EXHAUSTED');
      assert.equal(err.statusCode, 402);
      assert.deepEqual(err.attemptedProviders, ['shortvidapi', 'herascrape']);
      return true;
    }
  );
});

test('NOT_FOUND_OR_PRIVATE (404 / private) does NOT trip shortvidapi circuit breaker and does NOT call herascrape', async () => {
  const calledUrls: string[] = [];
  const env = {
    SHORTVID_API_KEY: 'sv_ok_1111',
    HERASCRAPE_API_KEY: 'hs_ok_2222',
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.startsWith(SHORTVID_BASE_URL)) {
      return jsonRes({ status: 'error', message: 'Account is private or not found' }, 404);
    }
    throw new Error('Herascrape must NOT be called for 404/private account!');
  };

  const router = createInstagramProviderRouter({
    retryDelayMs: 0,
    logWarn: () => undefined,
  });

  await assert.rejects(
    () => router.getProfile('private_user_xyz', { env, fetchImpl }),
    (err: unknown) => {
      assert.ok(err instanceof IgProviderError);
      assert.equal(err.code, 'NOT_FOUND_OR_PRIVATE');
      assert.equal(err.provider, 'shortvidapi');
      return true;
    }
  );

  assert.equal(calledUrls.length, 1);
  assert.ok(calledUrls[0].startsWith(SHORTVID_BASE_URL));
  const snap = router.getHealthSnapshot({ env });
  const sv = snap.providers.find((p) => p.name === 'shortvidapi')!;
  assert.equal(sv.state, 'healthy');
  assert.equal(sv.failoverCount, 0);
});

test('hashtagTop, searchUsers, similarCreators, and trendingAudio route directly to herascrape with 0 shortvidapi calls', async () => {
  clearHeraScrapeUserIdCacheForTests();
  const calledUrls: string[] = [];
  const env = {
    SHORTVID_API_KEY: 'sv_primary_1111',
    HERASCRAPE_API_KEY: 'hs_discovery_2222',
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);

    if (url.startsWith(SHORTVID_BASE_URL)) {
      throw new Error(`Unsupported capability should NEVER hit ShortVidAPI: ${url}`);
    }
    if (url.includes('/hashtags/fitness/top')) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'CLIP_ONLY_1',
              product_type: 'clips',
              play_count: 100_000,
              like_count: 5_000,
              comment_count: 100,
              user: { pk: '101', username: 'fitcoach' },
            },
            {
              code: 'PHOTO_FEED_2',
              product_type: 'feed',
              like_count: 500,
              user: { pk: '102', username: 'photoacc' },
            },
          ],
          next_cursor: 'tag_cur_2',
        },
      });
    }
    if (url.includes('/search/users')) {
      assert.match(url, /search_session_id=[0-9a-f-]{36}/i);
      assert.match(url, /serp_session_id=[0-9a-f-]{36}/i);
      return jsonRes({
        status: 'success',
        data: {
          users: [{ pk: '42', username: 'runningclub', full_name: 'Running Club', is_verified: true }],
        },
      });
    }
    if (url.includes('/users/42/similar')) {
      return jsonRes({
        status: 'success',
        data: {
          users: [{ pk: '88', username: 'marathoner', full_name: 'Marathoner' }],
        },
      });
    }
    if (url.includes('/audio/trending')) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              clips_metadata: {
                music_info: {
                  music_asset_info: {
                    audio_asset_id: '777888',
                    title: 'Midnight Sprint',
                    display_artist: 'BeatLab',
                    duration_in_ms: 28_000,
                  },
                  music_consumption_info: {
                    formatted_clips_media_count: 54_000,
                    is_trending_in_clips: true,
                  },
                },
              },
            },
            {
              clips_metadata: {
                original_sound_info: {
                  audio_asset_id: '999111',
                  original_audio_title: 'Original Runner Sound',
                  duration_in_ms: 15_000,
                  ig_artist: { username: 'runner_pro' },
                },
              },
            },
          ],
        },
      });
    }
    if (url === `${HERASCRAPE_UTILITY_BASE_URL}/system/balance`) {
      return jsonRes({ status: 'success', data: { balance_usd: 12.345 } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const router = createInstagramProviderRouter({ retryDelayMs: 0, logWarn: () => undefined });

  const tagRes = await router.searchHashtagTop('#Fitness', null, { env, fetchImpl });
  assert.equal(tagRes.provider, 'herascrape');
  assert.equal(tagRes.items.length, 1, 'must filter out non-clips feed posts by default');
  assert.equal(tagRes.items[0].shortcode, 'CLIP_ONLY_1');
  assert.ok(calledUrls.some((u) => u.includes('/hashtags/fitness/top')));
  assert.ok(!calledUrls.some((u) => u.includes('/recent') || u.includes('/hashtags/fitness/reels')));

  const searchRes = await router.searchUsers('running', null, { env, fetchImpl });
  assert.equal(searchRes.provider, 'herascrape');
  assert.equal(searchRes.items[0].username, 'runningclub');

  // 'runningclub' pk=42 is now cached from searchUsers!
  const similarRes = await router.getSimilarCreators('runningclub', { env, fetchImpl });
  assert.equal(similarRes.provider, 'herascrape');
  assert.equal(similarRes.items[0].username, 'marathoner');

  const audioRes = await router.getTrendingAudio(null, { env, fetchImpl });
  assert.equal(audioRes.provider, 'herascrape');
  assert.equal(audioRes.items.length, 2);
  assert.equal(audioRes.items[0].audioId, '777888');
  assert.equal(audioRes.items[0].title, 'Midnight Sprint');
  assert.equal(audioRes.items[1].audioId, '999111');
  assert.equal(audioRes.items[1].artist, 'runner_pro');

  // Zero ShortVidAPI calls across all discovery/audio operations
  assert.equal(calledUrls.filter((u) => u.startsWith(SHORTVID_BASE_URL)).length, 0);

  // Free utility balance endpoint uses root host (NOT /instagram)
  const bal = await heraScrapeAdapter.getBalance!({ env, fetchImpl });
  assert.equal(bal.balanceUsd, 12.345);
});

test('view normalization picks play_count over video_view_count and guards >100% engagement', () => {
  assert.equal(
    extractNormalizedPlayCount({
      video_view_count: 100,
      view_count: 200,
      play_count: 50_000,
    }),
    50_000
  );
  assert.equal(
    extractNormalizedPlayCount({
      video_view_count: 100,
      playCount: 75_000,
    }),
    75_000
  );

  assert.equal(computeSafeNormalizedEngagementRate(0, 10, 5), null);
  assert.equal(computeSafeNormalizedEngagementRate(null, 10, 5), null);
  assert.equal(computeSafeNormalizedEngagementRate(100, 90, 20), null); // 110% -> null!
  assert.equal(computeSafeNormalizedEngagementRate(1000, 50, 10), 6);

  const svReel = normalizeShortVidReel({
    shortcode: 'SvCode123',
    playCount: 1000,
    video_view_count: 100,
    likeCount: 800,
    commentCount: 300,
    owner: { username: 'creator', id: '555' },
  });
  assert.ok(svReel);
  assert.equal(svReel.views, 1000);
  assert.equal(svReel.engagementRate, null); // 1100 > 1000

  const hsReel = normalizeHeraReel({
    code: 'HsCode456',
    play_count: 20_000,
    video_view_count: 5_000,
    like_count: 900,
    comment_count: 100,
    user: { username: 'creator', pk: '555' },
  });
  assert.ok(hsReel);
  assert.equal(hsReel.views, 20_000);
  assert.equal(hsReel.engagementRate, 5);

  const audio = normalizeHeraAudioItem({
    clips_metadata: {
      original_sound_info: {
        audio_asset_id: '555000',
        original_audio_title: 'Voiceover',
        duration_in_ms: 9_500,
        ig_artist: { username: 'host' },
      },
    },
  });
  assert.ok(audio);
  assert.equal(audio.durationSec, 9.5);
});

test('herascrape getUserPosts joins split profile_grid_items + posts map cleanly', async () => {
  clearHeraScrapeUserIdCacheForTests();
  const env = { HERASCRAPE_API_KEY: 'hs_posts_1234' };
  const fetchImpl: typeof fetch = async () =>
    jsonRes({
      status: 'success',
      data: {
        profile_grid_items: [{ media_id: '111' }, { media_id: '222' }],
        posts: {
          '111': {
            pk: '111',
            code: 'POST_ONE',
            play_count: 12_000,
            like_count: 300,
            comment_count: 20,
            user: { pk: '99999', username: 'brand' },
          },
          '222': {
            pk: '222',
            code: 'POST_TWO',
            play_count: 45_000,
            like_count: 900,
            comment_count: 50,
            user: { pk: '99999', username: 'brand' },
          },
        },
        next_cursor: 'grid_cur_2',
      },
    });

  const page = await getHeraScrapeUserPosts('99999', null, { env, fetchImpl });
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].shortcode, 'POST_ONE');
  assert.equal(page.items[1].views, 45_000);
  assert.equal(page.nextCursor, 'grid_cur_2');
});

test('transient upstream failures trip 2-minute degraded cooldown after >= 3 consecutive failures', async () => {
  let now = 1_800_000_000_000;
  const env = { SHORTVID_API_KEY: 'sv_flaky_1111' };
  let calls = 0;

  const router = createInstagramProviderRouter({
    nowMs: () => now,
    retryDelayMs: 0,
    logWarn: () => undefined,
  });

  const fetch503: typeof fetch = async () => {
    calls += 1;
    return jsonRes({ message: 'upstream busy' }, 503);
  };

  // Single call retries once (2 attempts -> 1 consecutive failure recorded)
  await assert.rejects(() => router.getProfile('nike', { env, fetchImpl: fetch503 }));
  assert.equal(router.getHealthSnapshot({ env }).providers[0].state, 'healthy');

  // 2nd call -> 2 consecutive failures
  await assert.rejects(() => router.getProfile('nike', { env, fetchImpl: fetch503 }));
  assert.equal(router.getHealthSnapshot({ env }).providers[0].state, 'healthy');

  // 3rd call -> 3 consecutive failures -> trips 2m degraded cooldown!
  await assert.rejects(() => router.getProfile('nike', { env, fetchImpl: fetch503 }));
  const degradedSnap = router.getHealthSnapshot({ env }).providers[0];
  assert.equal(degradedSnap.state, 'degraded');
  assert.equal(
    degradedSnap.cooldownEndsAt,
    new Date(now + DEGRADED_CIRCUIT_COOLDOWN_MS).toISOString()
  );

  const callsBeforeCooldown = calls;
  await assert.rejects(
    () => router.getProfile('nike', { env, fetchImpl: fetch503 }),
    (err: unknown) => err instanceof AllIgProvidersExhaustedError
  );
  assert.equal(calls, callsBeforeCooldown, 'degraded provider must be skipped during 2m cooldown');
});

test('discoverProviderApiKeys and parseIgProviderPriority handle multi-key and custom priority cleanly', () => {
  const keys = discoverProviderApiKeys('SHORTVID_API_KEY', {
    SHORTVID_API_KEY: 'sv_one',
    SHORTVID_API_KEY_2: '"sv_two"',
    SHORTVID_API_KEYS: 'sv_two, sv_three',
    SHORTVID_API_KEY_3: 'YOUR_API_KEY',
  });
  assert.deepEqual(keys, ['sv_one', 'sv_two', 'sv_three']);
  assert.deepEqual(parseIgProviderPriority('herascrape, shortvidapi, unknown'), [
    'herascrape',
    'shortvidapi',
  ]);
  assert.equal(shortVidApiAdapter.supports.hashtagTop, false);
  assert.equal(heraScrapeAdapter.supports.hashtagTop, true);
  assert.equal(isScrapeCreatorsEnvKeyName('HERASCRAPE_API_KEY'), false);
  assert.equal(isScrapeCreatorsEnvKeyName('HERASCRAPE_API_KEY_2'), false);
  assert.equal(isScrapeCreatorsEnvKeyName('SHORTVID_API_KEY'), false);
  assert.equal(isScrapeCreatorsEnvKeyName('SCRAPECREATORS_API_KEY'), true);
});

test('createSupabaseCreatorPkHooks reads & writes ig_pk:<digits> in global_creators.niche_tags without removing existing tags', async () => {
  clearHeraScrapeUserIdCacheForTests();
  const rows = new Map<string, { handle: string; niche_tags: string[] }>([
    ['cachedcreator', { handle: 'cachedcreator', niche_tags: ['fitness', 'ig_pk:777888999'] }],
    ['miss_creator', { handle: 'miss_creator', niche_tags: ['cinema', 'storytelling'] }],
  ]);

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'global_creators');
      return {
        select() {
          return {
            eq(_col: string, val: string) {
              return {
                async maybeSingle() {
                  return { data: rows.get(val) ?? null, error: null };
                },
              };
            },
          };
        },
        update(patch: { niche_tags: string[] }) {
          return {
            async eq(_col: string, val: string) {
              const prev = rows.get(val);
              if (prev) {
                rows.set(val, { handle: val, niche_tags: patch.niche_tags });
              }
              return { error: null };
            },
          };
        },
      };
    },
  };

  assert.equal(extractCachedPkFromCreatorTags(['fitness', 'ig_pk:777888999']), '777888999');
  assert.equal(extractCachedPkFromCreatorTags(['ig_pk:notdigits']), null);

  const hooks = createSupabaseCreatorPkHooks(mockSupabase as unknown as Parameters<typeof createSupabaseCreatorPkHooks>[0]);
  assert.equal(await hooks.lookupCreatorUserId!('@cachedcreator'), '777888999');
  assert.equal(await hooks.lookupCreatorUserId!('miss_creator'), null);

  await hooks.persistCreatorUserId!('miss_creator', '555444333');
  assert.deepEqual(rows.get('miss_creator')?.niche_tags, ['cinema', 'storytelling', 'ig_pk:555444333']);
  assert.equal(await hooks.lookupCreatorUserId!('miss_creator'), '555444333');
});

test('routeLegacyInstagramPath bridges legacy endpoints to ShortVidAPI + Herascrape and respects SC-only & tertiary fallback guards', async () => {
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  // SC-only env does NOT intercept legacy calls
  assert.equal(hasNonScIgProviderConfigured({ SCRAPECREATORS_API_KEY: 'sc_only' }), false);
  const scOnlyRes = await routeLegacyInstagramPath('/v1/instagram/user/reels?handle=nike', {
    env: { SCRAPECREATORS_API_KEY: 'sc_only' },
  });
  assert.equal(scOnlyRes.handled, false);

  const env = {
    SHORTVID_API_KEY: 'sv_bridge_1111',
    HERASCRAPE_API_KEY: 'hs_bridge_2222',
  };
  assert.equal(hasNonScIgProviderConfigured(env), true);

  const calledUrls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
      // Simulate 402 credit exhaustion on ShortVidAPI -> instant Herascrape failover!
      return jsonRes({ error: 'out of credits' }, 402);
    }
    if (url === `${HERASCRAPE_IG_BASE_URL}/users/username/nike`) {
      return jsonRes({
        status: 'success',
        data: { user: { pk: '13460080', username: 'nike', full_name: 'Nike' } },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/13460080/reels`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'BRIDGE_REEL_1',
              play_count: 120_000,
              video_view_count: 25_000,
              like_count: 6_000,
              comment_count: 150,
              product_type: 'clips',
              user: { pk: '13460080', username: 'nike' },
            },
          ],
          next_cursor: 'hs_cur_2',
        },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/audio/trending`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              clips_metadata: {
                music_info: {
                  music_asset_info: { audio_asset_id: '555111', title: 'Pulse Beat', display_artist: 'Koda' },
                  music_consumption_info: { is_trending_in_clips: true },
                },
              },
            },
          ],
        },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/hashtags/fitness/top`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'TAG_REEL_1',
              play_count: 85_000,
              like_count: 3_000,
              comment_count: 80,
              product_type: 'clips',
              user: { pk: '999', username: 'coach_a' },
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected legacy bridge URL: ${url}`);
  };

  const reelsBridged = await routeLegacyInstagramPath('/v1/instagram/user/reels?handle=nike', {
    env,
    fetchImpl,
  });
  assert.equal(reelsBridged.handled, true);
  if (reelsBridged.handled) {
    const p = reelsBridged.payload as { items: Array<Record<string, unknown>>; next_max_id: string };
    assert.equal(p.items.length, 1);
    assert.equal(p.items[0].code, 'BRIDGE_REEL_1');
    assert.equal(p.items[0].play_count, 120_000);
    assert.equal(p.next_max_id, 'hs_cur_2');
  }

  const trendingBridged = await routeLegacyInstagramPath('/v1/instagram/reels/trending', {
    env,
    fetchImpl,
  });
  assert.equal(trendingBridged.handled, true);
  if (trendingBridged.handled) {
    const p = trendingBridged.payload as { items: Array<{ clips_metadata: { music_info: { music_asset_info: { title: string } } } }> };
    assert.equal(p.items[0].clips_metadata.music_info.music_asset_info.title, 'Pulse Beat');
  }

  const hashtagBridged = await routeLegacyInstagramPath('/v1/instagram/search/hashtag?hashtag=fitness', {
    env,
    fetchImpl,
  });
  assert.equal(hashtagBridged.handled, true);
  if (hashtagBridged.handled) {
    const p = hashtagBridged.payload as { items: Array<Record<string, unknown>> };
    assert.equal(p.items[0].code, 'TAG_REEL_1');
  }

  // Tertiary ScrapeCreators fallback guard: when Herascrape returns 402 on hashtag search AND SC key exists,
  // routeLegacyInstagramPath yields { handled: false } so caller falls back to legacy ScrapeCreators.
  resetProviderCircuitBreakers();
  const hs402Fetch: typeof fetch = async () =>
    jsonRes({ status: 'error', error_code: 'insufficient_balance', detail: '$0' }, 402);
  const tertiaryYield = await routeLegacyInstagramPath('/v1/instagram/search/hashtag?hashtag=fitness', {
    env: { HERASCRAPE_API_KEY: 'hs_empty', SCRAPECREATORS_API_KEY: 'sc_tertiary' },
    fetchImpl: hs402Fetch,
  });
  assert.equal(tertiaryYield.handled, false);

  // Without SC fallback key, 402 propagates typed AllIgProvidersExhaustedError
  resetProviderCircuitBreakers();
  await assert.rejects(
    () =>
      routeLegacyInstagramPath('/v1/instagram/search/hashtag?hashtag=fitness', {
        env: { HERASCRAPE_API_KEY: 'hs_empty' },
        fetchImpl: hs402Fetch,
      }),
    (err: unknown) => err instanceof AllIgProvidersExhaustedError
  );
  // Restore global singleton state cleanly after test
  resetProviderCircuitBreakers();
  void getInstagramProviderRouter();
});

test('fetchChannelPulseFast routes through ShortVidAPI primary and auto-fails over to Herascrape on 402', async () => {
  clearHeraScrapeUserIdCacheForTests();
  resetProviderCircuitBreakers();

  const env = {
    SHORTVID_API_KEY: 'sv_cp_1111',
    HERASCRAPE_API_KEY: 'hs_cp_2222',
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/profile`)) {
      return jsonRes({
        code: 0,
        status: 'ok',
        data: {
          username: 'pulse_creator',
          id: '424242',
          full_name: 'Pulse Creator',
          follower_count: 250_000,
        },
      });
    }
    if (url.startsWith(`${SHORTVID_BASE_URL}/v1/instagram/reels`)) {
      // Simulate ShortVidAPI running out of credits right on reels fetch -> Herascrape failover!
      return jsonRes({ error: 'out of credits' }, 402);
    }
    if (url === `${HERASCRAPE_IG_BASE_URL}/users/username/pulse_creator`) {
      return jsonRes({
        status: 'success',
        data: { user: { pk: '424242', username: 'pulse_creator', full_name: 'Pulse Creator' } },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/424242/reels`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'CP_REEL_1',
              play_count: 90_000,
              like_count: 4_500,
              comment_count: 200,
              taken_at: 1_700_000_000,
              video_duration: 21,
              product_type: 'clips',
              user: { pk: '424242', username: 'pulse_creator' },
              thumbnail_url: 'https://cdn.example.com/cp_thumb.jpg',
            },
          ],
        },
      });
    }
    if (url.startsWith(`${HERASCRAPE_IG_BASE_URL}/users/424242/posts`)) {
      return jsonRes({
        status: 'success',
        data: {
          items: [
            {
              code: 'CP_REEL_1',
              video_view_count: 14_200,
              like_count: 4_500,
              comment_count: 200,
              taken_at: 1_700_000_000,
              caption: { text: 'Enriched full caption from posts endpoint' },
              user: { pk: '424242', username: 'pulse_creator' },
              thumbnail_url: 'https://cdn.example.com/cp_thumb.jpg',
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected Channel Pulse fetch URL: ${url}`);
  };

  const res = await fetchChannelPulseFast(
    '@pulse_creator',
    { forceRefresh: true },
    { env, fetchImpl, disableInFlightLock: true, skipVaultPersist: true }
  );
  assert.equal(res.username, 'pulse_creator');
  assert.equal(res.followersCount, 250_000);
  assert.equal(res.recentPosts.length, 1);
  assert.equal(res.recentPosts[0].shortcode, 'CP_REEL_1');
  assert.equal(res.recentPosts[0].viewCount, 90_000);
  assert.equal(res.recentPosts[0].caption, 'Enriched full caption from posts endpoint');

  resetProviderCircuitBreakers();
});

