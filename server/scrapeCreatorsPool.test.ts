import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AllScrapeCreatorsKeysExhaustedError,
  discoverKeysFromEnv,
  EXHAUSTED_DOPPLER_THROTTLE_MS,
  maskScrapeCreatorsKey,
  SCRAPECREATORS_CREDIT_BALANCE_PATH,
  ScrapeCreatorsKeyPool,
  ScrapeCreatorsNotConfiguredError,
  SYNC_INTERVAL_MS,
} from './scrapeCreatorsPool.ts';
import { normalizeSystemHealthSnapshot } from '../src/utils/systemHealthUtils.ts';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  });
}

describe('ScrapeCreatorsKeyPool — Zero-Code Discovery & Masking', () => {
  it('discovers, orders, deduplicates, and masks single/numbered/named/list ScrapeCreators env keys', () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_live_primary_1111',
      SCRAPECREATORS_API_KEY_1: 'sc_live_alpha_2222',
      SCRAPECREATORS_API_KEY_2: 'sc_live_beta_3333',
      SCRAPECREATORS_API_KEY_BACKUP: 'sc_live_backup_4444',
      SCRAPECREATORS_API_KEYS:
        'sc_live_alpha_2222, sc_live_list_5555;sc_live_list_6666\nsc_live_list_7777\nYOUR_API_KEY',
      SCRAPECREATORS_API_KEY_EMPTY: '   ',
      SCRAPECREATORS_API_KEY_PLACEHOLDER: 'REPLACE_ME',
      GEMINI_API_KEY: 'gm_secret_should_never_be_picked',
      UNRELATED_KEY: 'unrelated_9999',
    };

    const keys = discoverKeysFromEnv(env);
    assert.equal(keys.length, 7);
    assert.deepEqual(
      keys.map((k) => [k.label, k.maskedKey]),
      [
        ['SCRAPECREATORS_API_KEY', '****1111'],
        ['SCRAPECREATORS_API_KEY_1', '****2222'],
        ['SCRAPECREATORS_API_KEY_2', '****3333'],
        ['SCRAPECREATORS_API_KEY_BACKUP', '****4444'],
        ['SCRAPECREATORS_API_KEYS_2', '****5555'],
        ['SCRAPECREATORS_API_KEYS_3', '****6666'],
        ['SCRAPECREATORS_API_KEYS_4', '****7777'],
      ]
    );
    assert.equal(maskScrapeCreatorsKey('abc'), '****');
    assert.equal(maskScrapeCreatorsKey('sc_secret_8f2a'), '****8f2a');
  });

  it('never leaks raw keys or DOPPLER_TOKEN in getSummary() or error details', async () => {
    const rawKey1 = 'sc_super_secret_raw_key_9a8b';
    const rawKey2 = 'sc_another_secret_key_7c6d';
    const dopplerToken = 'dp.st.prd.secretTokenValue123456';

    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: rawKey1,
      SCRAPECREATORS_API_KEY_2: rawKey2,
      DOPPLER_TOKEN: dopplerToken,
    });

    const mockFetch: typeof fetch = async (_input, init) => {
      const apiKey = new Headers(init?.headers).get('x-api-key');
      if (apiKey === rawKey1) {
        return jsonResponse(
          { error: `Invalid key ${rawKey1} with token ${dopplerToken}` },
          401
        );
      }
      return jsonResponse({ ok: true, items: [] }, 200);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=test', {
      fetchImpl: mockFetch,
    });
    assert.equal(res.status, 200);

    const summaryJson = JSON.stringify(pool.getSummary());
    assert.ok(!summaryJson.includes(rawKey1), 'Raw key 1 must NEVER appear in pool summary');
    assert.ok(!summaryJson.includes(rawKey2), 'Raw key 2 must NEVER appear in pool summary');
    assert.ok(!summaryJson.includes(dopplerToken), 'DOPPLER_TOKEN must NEVER appear in pool summary');
    assert.ok(summaryJson.includes('****9a8b'));
    assert.ok(summaryJson.includes('****7c6d'));
  });
});

describe('ScrapeCreatorsKeyPool — Round-Robin Rotation & Automatic Failover', () => {
  it('rotates round-robin across healthy keys via x-api-key header', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_key_one_0001',
      SCRAPECREATORS_API_KEY_2: 'sc_key_two_0002',
      SCRAPECREATORS_API_KEY_3: 'sc_key_three_0003',
    });

    const seenKeys: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      seenKeys.push(new Headers(init?.headers).get('x-api-key') || '');
      return jsonResponse({ data: [] }, 200);
    };

    for (let i = 0; i < 6; i++) {
      const resp = await pool.fetch('/v1/instagram/user/reels?handle=creator', {
        fetchImpl: mockFetch,
      });
      assert.equal(resp.status, 200);
    }

    assert.deepEqual(seenKeys, [
      'sc_key_one_0001',
      'sc_key_two_0002',
      'sc_key_three_0003',
      'sc_key_one_0001',
      'sc_key_two_0002',
      'sc_key_three_0003',
    ]);
    const summary = pool.getSummary();
    assert.equal(summary.activeKeys, 3);
    assert.equal(summary.exhaustedKeys, 0);
    assert.deepEqual(
      summary.keys.map((k) => k.successCount),
      [2, 2, 2]
    );
  });

  it('fails over immediately on 402/403/401 and credit-exhausted JSON payloads while ignoring normal IG caption words', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_exhausted_402_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_exhausted_200_2222',
      SCRAPECREATORS_API_KEY_3: 'sc_healthy_3333',
    });

    const seenKeys: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const key = new Headers(init?.headers).get('x-api-key') || '';
      seenKeys.push(key);
      if (key === 'sc_exhausted_402_1111') {
        return jsonResponse({ message: 'Payment required: out of credits' }, 402);
      }
      if (key === 'sc_exhausted_200_2222') {
        return jsonResponse({ success: false, message: 'Monthly credit limit exceeded' }, 200);
      }
      // Healthy key returns a normal Reel whose caption mentions "credit" & "expired"
      return jsonResponse(
        {
          items: [
            {
              code: 'AbCd1234',
              caption: 'Photo credit to @director — my expired coffee story!',
            },
          ],
        },
        200
      );
    };

    const resp = await pool.fetch('/v1/instagram/user/reels?handle=kreatize_', {
      fetchImpl: mockFetch,
    });
    assert.equal(resp.status, 200);
    const payload = (await resp.json()) as { items: Array<{ code: string }> };
    assert.equal(payload.items[0]?.code, 'AbCd1234');

    assert.deepEqual(seenKeys, [
      'sc_exhausted_402_1111',
      'sc_exhausted_200_2222',
      'sc_healthy_3333',
    ]);
    const summary = pool.getSummary();
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.exhaustedKeys, 2);
    assert.equal(summary.keys[0]?.status, 'exhausted');
    assert.equal(summary.keys[1]?.status, 'exhausted');
    assert.equal(summary.keys[2]?.status, 'active');
  });

  it('cools down 429 rate-limited key with Retry-After, fails over immediately, and auto-recovers after cooldown', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_rl_key_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_ok_key_2222',
    });

    let now = 1_700_000_000_000;
    let key1Calls = 0;
    const mockFetch: typeof fetch = async (_input, init) => {
      const key = new Headers(init?.headers).get('x-api-key');
      if (key === 'sc_rl_key_1111') {
        key1Calls += 1;
        if (key1Calls === 1) {
          return jsonResponse({ message: 'Too many requests' }, 429, { 'retry-after': '30' });
        }
        return jsonResponse({ ok: true, from: 'key1-recovered' }, 200);
      }
      return jsonResponse({ ok: true, from: 'key2' }, 200);
    };

    const res1 = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/abc', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    assert.equal(res1.status, 200);
    assert.equal(((await res1.json()) as { from: string }).from, 'key2');

    let summary = pool.getSummary(undefined, now);
    assert.equal(summary.rateLimitedKeys, 1);
    assert.equal(summary.activeKeys, 1);

    // Advance past 30s Retry-After cooldown -> key 1 automatically becomes active again
    now += 31_000;
    summary = pool.getSummary(undefined, now);
    assert.equal(summary.rateLimitedKeys, 0);
    assert.equal(summary.activeKeys, 2);

    const res2 = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/def', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    assert.equal(res2.status, 200);
    assert.equal(((await res2.json()) as { from: string }).from, 'key1-recovered');
  });

  it('does NOT mark keys exhausted on 5xx and retries at most once on another active key', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_5xx_key_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_5xx_key_2222',
      SCRAPECREATORS_API_KEY_3: 'sc_5xx_key_3333',
    });

    const attempted: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const key = new Headers(init?.headers).get('x-api-key') || '';
      attempted.push(key);
      return jsonResponse({ message: 'Upstream 503 unavailable' }, 503);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=test', {
      fetchImpl: mockFetch,
    });
    assert.equal(res.status, 503);
    // Initial attempt + max 1 alternate-key retry = 2 total requests (not all 3!)
    assert.equal(attempted.length, 2);
    const summary = pool.getSummary();
    assert.equal(summary.exhaustedKeys, 0);
    assert.equal(summary.activeKeys, 3);
  });

  it('returns real 404 and non-key 400 immediately without marking key dead or wasting a second key', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_clean_key_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_clean_key_2222',
    });

    let callCount = 0;
    const mockFetch404: typeof fetch = async () => {
      callCount += 1;
      return jsonResponse({ message: 'Reel not found' }, 404);
    };

    const res404 = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/missing', {
      fetchImpl: mockFetch404,
    });
    assert.equal(res404.status, 404);
    assert.equal(callCount, 1);

    let callCount400 = 0;
    const mockFetch400: typeof fetch = async () => {
      callCount400 += 1;
      return jsonResponse({ message: 'Invalid handle parameter' }, 400);
    };

    const res400 = await pool.fetch('/v1/instagram/user/reels?handle=!!!', {
      fetchImpl: mockFetch400,
    });
    assert.equal(res400.status, 400);
    assert.equal(callCount400, 1);

    const summary = pool.getSummary();
    assert.equal(summary.activeKeys, 2);
    assert.equal(summary.exhaustedKeys, 0);
  });

  it('NEVER marks healthy keys exhausted when 400/5xx JSON includes normal credits_remaining fields', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_healthy_799_TAr1',
    });

    // Exact real-world ScrapeCreators 400 payload that previously triggered false exhaustion
    const res400 = await pool.fetch('/v1/instagram/reels/search?query=test&cursor=bad', {
      fetchImpl: async () =>
        jsonResponse(
          {
            success: false,
            credits_remaining: 799,
            credits_charged: 0,
            error: 'bad_request',
            errorStatus: 400,
            message: 'Cursor does not match the requested query',
          },
          400
        ),
    });
    assert.equal(res400.status, 400);
    assert.equal(pool.getSummary().activeKeys, 1);
    assert.equal(pool.getSummary().exhaustedKeys, 0);

    // 500 with credits_remaining > 0 must also keep key active
    const res500 = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/abc', {
      fetchImpl: async () =>
        jsonResponse(
          {
            success: false,
            credits_remaining: 799,
            credits_charged: 0,
            error: 'internal_error',
            message: 'Temporary Instagram timeout',
          },
          500
        ),
    });
    assert.equal(res500.status, 500);
    assert.equal(pool.getSummary().activeKeys, 1);
    assert.equal(pool.getSummary().exhaustedKeys, 0);

    // Next normal request on the exact same key succeeds immediately!
    const resOk = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/jun_yuh', {
      fetchImpl: async () => jsonResponse({ data: { xdt_shortcode_media: { video_url: 'https://scontent.cdninstagram.com/v/ok.mp4' } } }, 200),
    });
    assert.equal(resOk.status, 200);
    assert.equal(pool.getSummary().activeKeys, 1);
    assert.equal(pool.getSummary().exhaustedKeys, 0);
  });

  it('throws ScrapeCreatorsNotConfiguredError when no keys are configured', async () => {
    const pool = new ScrapeCreatorsKeyPool({});
    await assert.rejects(
      () => pool.fetch('/v1/instagram/user/reels?handle=test'),
      (err: unknown) => err instanceof ScrapeCreatorsNotConfiguredError
    );
  });
});

describe('ScrapeCreatorsKeyPool — Live Doppler Auto-Detection & Exhaustion Failover', () => {
  it('auto-fetches a newly added Doppler key when all existing keys become exhausted and NEVER touches GEMINI_API_KEY', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_old_dead_1111',
      DOPPLER_TOKEN: 'dp.st.dev.fakeToken123456',
      GEMINI_API_KEY: 'gm_original_untouched_key',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let dopplerCalls = 0;
    let now = 1_700_000_000_000;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        dopplerCalls += 1;
        return jsonResponse(
          {
            SCRAPECREATORS_API_KEY_1: 'sc_old_dead_1111',
            SCRAPECREATORS_API_KEY_2: 'sc_fresh_doppler_9999',
            GEMINI_API_KEY: 'gm_doppler_must_not_overwrite',
          },
          200
        );
      }

      const apiKey = new Headers(init?.headers).get('x-api-key');
      if (apiKey === 'sc_old_dead_1111') {
        return jsonResponse({ message: 'Credits exhausted' }, 402);
      }
      if (apiKey === 'sc_fresh_doppler_9999') {
        return jsonResponse({ items: [{ code: 'FreshFromDoppler' }] }, 200);
      }
      return jsonResponse({ message: 'Unexpected key' }, 500);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=kreatize_', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: Array<{ code: string }> };
    assert.equal(body.items[0]?.code, 'FreshFromDoppler');
    assert.equal(dopplerCalls, 1);

    // GEMINI_API_KEY must remain 100% untouched!
    assert.equal(env.GEMINI_API_KEY, 'gm_original_untouched_key');

    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.totalKeys, 2);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.exhaustedKeys, 1);
    assert.ok(summary.lastDopplerSyncAt);
  });

  it('throws AllScrapeCreatorsKeysExhaustedError when 0 healthy keys remain and throttles Doppler checks to once per 60s', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_dead_a_1111',
      DOPPLER_TOKEN: 'dp.st.dev.fakeToken999',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let dopplerCalls = 0;
    let now = 1_700_000_000_000;

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        dopplerCalls += 1;
        return jsonResponse({ SCRAPECREATORS_API_KEY_1: 'sc_dead_a_1111' }, 200);
      }
      return jsonResponse({ message: 'Insufficient credits' }, 402);
    };

    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: mockFetch,
          nowMs: () => now,
        }),
      (err: unknown) =>
        err instanceof AllScrapeCreatorsKeysExhaustedError &&
        err.code === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED'
    );
    assert.equal(dopplerCalls, 1);

    // Second request 10s later must NOT hammer Doppler again
    now += 10_000;
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: mockFetch,
          nowMs: () => now,
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    assert.equal(dopplerCalls, 1);

    // After throttle window (> 60s), another check IS allowed
    now += EXHAUSTED_DOPPLER_THROTTLE_MS + 1_000;
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: mockFetch,
          nowMs: () => now,
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    assert.equal(dopplerCalls, 2);
  });

  it('prunes deleted keys and resets exhausted keys on manual Sync Keys', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_keep_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_remove_2222',
      DOPPLER_TOKEN: 'dp.st.dev.syncToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);

    // Exhaust key 1
    await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/x', {
      fetchImpl: async (_input, init) => {
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_keep_1111') return jsonResponse({ message: 'Out of credits' }, 402);
        return jsonResponse({ ok: true }, 200);
      },
    });
    assert.equal(pool.getSummary().exhaustedKeys, 1);

    // Manual Sync Keys removes KEY_2, adds KEY_3, and resets KEY_1
    const syncRes = await pool.syncFromDoppler({
      force: true,
      resetExhausted: true,
      fetchImpl: async () =>
        jsonResponse(
          {
            SCRAPECREATORS_API_KEY_1: 'sc_keep_1111',
            SCRAPECREATORS_API_KEY_3: 'sc_brand_new_3333',
          },
          200
        ),
    });

    assert.equal(syncRes.syncedFromDoppler, true);
    assert.equal(syncRes.addedCount, 1);
    assert.equal(syncRes.prunedCount, 1);
    assert.equal(syncRes.resetCount, 1);
    assert.equal(syncRes.summary.totalKeys, 2);
    assert.equal(syncRes.summary.activeKeys, 2);
    assert.equal(syncRes.summary.exhaustedKeys, 0);
    assert.deepEqual(
      syncRes.summary.keys.map((k) => [k.label, k.maskedKey, k.status]),
      [
        ['SCRAPECREATORS_API_KEY_1', '****1111', 'active'],
        ['SCRAPECREATORS_API_KEY_3', '****3333', 'active'],
      ]
    );
  });

  it('loads multiple Doppler keys on boot (totalKeys > 1), refreshes lazily after 15m TTL, and falls back to env on error', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_boot_only_1111',
      DOPPLER_TOKEN: 'dp.st.dev.bootToken1234',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let now = 1_700_000_000_000;
    let dopplerStage = 1;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        if (dopplerStage === 1) {
          return jsonResponse(
            {
              SCRAPECREATORS_API_KEY: 'sc_boot_only_1111',
              SCRAPECREATORS_API_KEY_2: 'sc_boot_two_2222',
              SCRAPECREATORS_API_KEY_FREE_3: 'sc_boot_free_3333',
              SCRAPECREATORS_API_KEYS: 'sc_boot_list_4444',
            },
            200
          );
        }
        if (dopplerStage === 2) {
          return jsonResponse({ error: 'Doppler temporarily down' }, 503);
        }
        return jsonResponse(
          {
            SCRAPECREATORS_API_KEY: 'sc_boot_only_1111',
            SCRAPECREATORS_API_KEY_2: 'sc_boot_two_2222',
            SCRAPECREATORS_API_KEY_FREE_3: 'sc_boot_free_3333',
            SCRAPECREATORS_API_KEYS: 'sc_boot_list_4444, sc_boot_five_5555',
          },
          200
        );
      }

      if (url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH)) {
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_boot_list_4444') {
          return jsonResponse({ success: true, creditCount: 0 }, 200);
        }
        return jsonResponse({ success: true, creditCount: 250 }, 200);
      }

      return jsonResponse({ items: [] }, 200);
    };

    const summaryBoot = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryBoot.totalKeys, 4);
    assert.equal(summaryBoot.activeKeys, 3);
    assert.equal(summaryBoot.exhaustedKeys, 1);

    // 5 minutes later (< 15m TTL): no redundant Doppler call
    now += 5 * 60 * 1000;
    dopplerStage = 2;
    const summaryCached = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryCached.totalKeys, 4);

    // Past 15m TTL while Doppler temporarily errors: falls back cleanly to process.env keys
    now += SYNC_INTERVAL_MS;
    const summaryFallback = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryFallback.totalKeys, 4);
    assert.equal(summaryFallback.activeKeys, 3);

    // Next TTL window succeeds and picks up Key 5
    now += SYNC_INTERVAL_MS + 1_000;
    dopplerStage = 3;
    const summaryRefreshed = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryRefreshed.totalKeys, 5);
    assert.equal(summaryRefreshed.activeKeys, 4);
  });

  it('shares ONE single-flight Doppler sync across concurrent 402 failures without stampeding', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_conc_dead_1111',
      DOPPLER_TOKEN: 'dp.st.dev.concToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let dopplerCalls = 0;
    const now = 1_700_000_000_000;

    let releaseDopplerGate!: () => void;
    const dopplerGate = new Promise<void>((resolve) => {
      releaseDopplerGate = resolve;
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        dopplerCalls += 1;
        await dopplerGate;
        return jsonResponse(
          {
            SCRAPECREATORS_API_KEY_1: 'sc_conc_dead_1111',
            SCRAPECREATORS_API_KEY_3: 'sc_conc_fresh_3333',
          },
          200
        );
      }

      const apiKey = new Headers(init?.headers).get('x-api-key');
      if (url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH)) {
        if (apiKey === 'sc_conc_dead_1111') return jsonResponse({ creditCount: 0 }, 200);
        return jsonResponse({ creditCount: 500 }, 200);
      }

      if (apiKey === 'sc_conc_dead_1111') {
        return jsonResponse({ message: 'Payment required: out of credits' }, 402);
      }
      if (apiKey === 'sc_conc_fresh_3333') {
        return jsonResponse({ items: [{ code: 'SharedSuccess' }] }, 200);
      }
      return jsonResponse({ message: 'Unexpected key' }, 500);
    };

    const reqA = pool.fetch('/v1/instagram/user/reels?handle=alpha', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    const reqB = pool.fetch('/v1/instagram/user/reels?handle=beta', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    const reqC = pool.fetch('/v1/instagram/user/reels?handle=gamma', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });

    // Allow all 3 concurrent calls to fail 402 on Key 1 and queue behind the single-flight Doppler sync
    await new Promise((r) => setTimeout(r, 25));
    releaseDopplerGate();

    const [resA, resB, resC] = await Promise.all([reqA, reqB, reqC]);
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);
    assert.equal(resC.status, 200);
    assert.equal(dopplerCalls, 1, 'Concurrent 402 failures must share exactly ONE Doppler sync call');

    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.totalKeys, 2);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.exhaustedKeys, 1);
    assert.ok(summary.keys[0]?.exhaustedAt);
  });

  it('keeps keys with 0 remaining credits marked exhausted across Doppler syncs and Sync Keys resets', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_funded_key_2222',
      DOPPLER_TOKEN: 'dp.st.dev.creditGuardToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        return jsonResponse(
          {
            SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
            SCRAPECREATORS_API_KEY_2: 'sc_funded_key_2222',
          },
          200
        );
      }
      const key = new Headers(init?.headers).get('x-api-key');
      if (url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH)) {
        if (key === 'sc_zero_credit_1111') {
          return jsonResponse({ success: true, creditCount: 0, message: '0 credits remaining' }, 200);
        }
        return jsonResponse({ success: true, creditCount: 412, message: '412 credits remaining' }, 200);
      }
      return jsonResponse({ ok: true }, 200);
    };

    const syncRes = await pool.syncFromDoppler({
      force: true,
      resetExhausted: true,
      fetchImpl: mockFetch,
    });

    assert.equal(syncRes.syncedFromDoppler, true);
    assert.equal(syncRes.resetCount, 0);
    assert.equal(syncRes.summary.totalKeys, 2);
    assert.equal(syncRes.summary.activeKeys, 1);
    assert.equal(syncRes.summary.exhaustedKeys, 1);
    assert.equal(syncRes.summary.keys[0]?.status, 'exhausted');
    assert.equal(syncRes.summary.keys[1]?.status, 'active');
  });
});

describe('SystemHealthUtils — ScrapeCreators Pool Normalization', () => {
  it('marks scrapeCreatorsOk false when all keys in scrapeCreatorsPool are exhausted', () => {
    const snapshot = normalizeSystemHealthSnapshot({
      supabaseOk: true,
      r2Ok: true,
      scrapeCreatorsConfigured: true,
      scrapeCreatorsPool: {
        totalKeys: 2,
        activeKeys: 0,
        rateLimitedKeys: 0,
        exhaustedKeys: 2,
        lastDopplerSyncAt: '2026-12-12T23:00:00.000Z',
        keys: [
          {
            label: 'SCRAPECREATORS_API_KEY_1',
            maskedKey: '****1111',
            status: 'exhausted',
            successCount: 5,
            failCount: 1,
            lastUsedAt: '2026-12-12T22:50:00.000Z',
            cooldownUntil: '2026-12-13T04:50:00.000Z',
            lastError: 'HTTP 402',
          },
        ],
      },
    });

    assert.equal(snapshot.scrapeCreatorsOk, false);
    assert.equal(snapshot.ok, false);
    assert.equal(snapshot.scrapeCreatorsPool?.totalKeys, 2);
    assert.equal(snapshot.scrapeCreatorsPool?.exhaustedKeys, 2);
    assert.equal(snapshot.scrapeCreatorsPool?.keys[0]?.maskedKey, '****1111');
  });
});
