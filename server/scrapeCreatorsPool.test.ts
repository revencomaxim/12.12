import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  DEFAULT_SCRAPECREATORS_TIMEOUT_MS,
  discoverKeysFromEnv,
  DOPPLER_READ_ONLY_WARNING,
  EXHAUSTED_COOLDOWN_MS,
  EXHAUSTED_DOPPLER_THROTTLE_MS,
  getMatchedScrapeCreatorsEnvVarNames,
  isPermanentDeadKeyResponse,
  maskScrapeCreatorsKey,
  pruneDeadKeyFromDoppler,
  SCRAPECREATORS_CREDIT_BALANCE_PATH,
  ScrapeCreatorsKeyPool,
  ScrapeCreatorsNotConfiguredError,
  SYNC_INTERVAL_MS,
} from './scrapeCreatorsPool.ts';
import { hashScrapeCreatorsKey } from './scrapeCreatorsKeyMemory.ts';
import { normalizeSystemHealthSnapshot } from '../src/utils/systemHealthUtils.ts';
import { classifyScrapeCreatorsLookupFailure } from './reelMediaResolver.ts';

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
    await pool.waitForPendingPrunes();
    const summary = pool.getSummary();
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.prunedDeadKeysCount, 2);
    assert.equal(summary.keys[0]?.status, 'active');
    assert.equal(summary.keys[0]?.maskedKey, '****3333');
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

  it('does NOT mark keys exhausted on 5xx, cools down failing keys temporarily, and fails over across all healthy keys in the same request', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_5xx_key_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_5xx_key_2222',
      SCRAPECREATORS_API_KEY_3: 'sc_5xx_key_3333',
    });

    let now = 1_700_000_000_000;
    const attempted: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const key = new Headers(init?.headers).get('x-api-key') || '';
      attempted.push(key);
      return jsonResponse({ message: 'Upstream 503 unavailable' }, 503);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=test', {
      fetchImpl: mockFetch,
      nowMs: () => now,
    });
    assert.equal(res.status, 503);
    // Attempts all 3 healthy keys before surfacing 503
    assert.deepEqual(attempted, ['sc_5xx_key_1111', 'sc_5xx_key_2222', 'sc_5xx_key_3333']);
    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.exhaustedKeys, 0);
    assert.equal(summary.skippedExhaustedKeys, 0);
    assert.equal(summary.coolingDownKeys, 3);
    assert.equal(summary.activeKeys, 0);

    // After 60s transient cooldown elapses, all 3 keys automatically recover to active
    now += 61_000;
    const recovered = pool.getSummary(undefined, now);
    assert.equal(recovered.activeKeys, 3);
    assert.equal(recovered.coolingDownKeys, 0);
    assert.equal(recovered.exhaustedKeys, 0);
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

    // 500 with credits_remaining > 0 must NEVER mark key exhausted (short cooldown only, then auto-recovers)
    let now = 1_700_000_000_000;
    const res500 = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/abc', {
      nowMs: () => now,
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
    assert.equal(pool.getSummary(undefined, now).exhaustedKeys, 0);
    assert.equal(pool.getSummary(undefined, now).coolingDownKeys, 1);

    // After transient cooldown elapses, the next normal request on the exact same key succeeds!
    now += 61_000;
    const resOk = await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/jun_yuh', {
      nowMs: () => now,
      fetchImpl: async () => jsonResponse({ data: { xdt_shortcode_media: { video_url: 'https://scontent.cdninstagram.com/v/ok.mp4' } } }, 200),
    });
    assert.equal(resOk.status, 200);
    assert.equal(pool.getSummary(undefined, now).activeKeys, 1);
    assert.equal(pool.getSummary(undefined, now).exhaustedKeys, 0);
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
    let dopplerDownloadCalls = 0;
    let dopplerDeleteCalls = 0;
    let now = 1_700_000_000_000;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        if ((init?.method || 'GET').toUpperCase() === 'DELETE') {
          dopplerDeleteCalls += 1;
          return jsonResponse({ success: true }, 200);
        }
        dopplerDownloadCalls += 1;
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
    await pool.waitForPendingPrunes();
    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: Array<{ code: string }> };
    assert.equal(body.items[0]?.code, 'FreshFromDoppler');
    assert.equal(dopplerDownloadCalls, 1);
    assert.equal(dopplerDeleteCalls, 1);

    // GEMINI_API_KEY must remain 100% untouched!
    assert.equal(env.GEMINI_API_KEY, 'gm_original_untouched_key');

    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.prunedDeadKeysCount, 1);
    assert.equal(summary.recentlyPrunedKeys[0]?.dopplerDeleted, true);
    assert.ok(summary.lastDopplerSyncAt);
  });

  it('throws AllScrapeCreatorsKeysExhaustedError when 0 healthy keys remain and throttles Doppler checks to once per 45s', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_dead_a_1111',
      DOPPLER_TOKEN: 'dp.st.dev.fakeToken999',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let dopplerDownloadCalls = 0;
    let now = 1_700_000_000_000;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        if ((init?.method || 'GET').toUpperCase() === 'DELETE') {
          return jsonResponse({ success: true }, 200);
        }
        dopplerDownloadCalls += 1;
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
    await pool.waitForPendingPrunes();
    assert.equal(dopplerDownloadCalls, 1);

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
    assert.equal(dopplerDownloadCalls, 1);

    // After 45s throttle window, another check IS allowed
    now += EXHAUSTED_DOPPLER_THROTTLE_MS + 1_000;
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: mockFetch,
          nowMs: () => now,
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    assert.equal(dopplerDownloadCalls, 2);
  });

  it('prunes deleted keys and reloads topped-up keys on manual Sync Keys', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_keep_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_remove_2222',
      DOPPLER_TOKEN: 'dp.st.dev.syncToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);

    // Exhaust key 1 -> evicted from memory and pruned in Doppler
    await pool.fetch('/v1/instagram/post?url=https://instagram.com/reel/x', {
      fetchImpl: async (input, init) => {
        if (String(input).startsWith('https://api.doppler.com/')) {
          return jsonResponse({ success: true }, 200);
        }
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_keep_1111') return jsonResponse({ message: 'Out of credits' }, 402);
        return jsonResponse({ ok: true }, 200);
      },
    });
    await pool.waitForPendingPrunes();
    assert.equal(pool.getSummary().prunedDeadKeysCount, 1);
    assert.equal(pool.getSummary().activeKeys, 1);

    // Manual Sync Keys removes KEY_2, adds KEY_3, and reloads topped-up KEY_1 from Doppler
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
    assert.equal(syncRes.addedCount, 2);
    assert.equal(syncRes.prunedCount, 1);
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

  it('loads multiple Doppler keys on boot (totalKeys > 1), refreshes lazily after 5m TTL, and falls back to env on error', async () => {
    assert.equal(SYNC_INTERVAL_MS, 5 * 60 * 1000);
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
    assert.equal(summaryBoot.totalKeys, 3);
    assert.equal(summaryBoot.activeKeys, 3);
    assert.equal(summaryBoot.verifiedWorkingKeys, 3);
    assert.equal(summaryBoot.exhaustedKeys, 0);
    assert.equal(summaryBoot.prunedDeadKeysCount, 1);

    // 2 minutes later (< 5m TTL): no redundant Doppler call
    now += 2 * 60 * 1000;
    dopplerStage = 2;
    const summaryCached = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryCached.totalKeys, 3);

    // Past 5m TTL while Doppler temporarily errors: falls back cleanly to process.env keys
    now += SYNC_INTERVAL_MS;
    const summaryFallback = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryFallback.totalKeys, 3);
    assert.equal(summaryFallback.activeKeys, 3);

    // Next TTL window succeeds and picks up Key 5 while dead Key 4 stays permanently tombstoned
    now += SYNC_INTERVAL_MS + 1_000;
    dopplerStage = 3;
    const summaryRefreshed = await pool.ensureSynced({ fetchImpl: mockFetch, nowMs: now });
    assert.equal(summaryRefreshed.totalKeys, 4);
    assert.equal(summaryRefreshed.activeKeys, 4);
  });

  it('shares ONE single-flight Doppler sync across concurrent 402 failures without stampeding', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_conc_dead_1111',
      DOPPLER_TOKEN: 'dp.st.dev.concToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let dopplerDownloadCalls = 0;
    let dopplerDeleteCalls = 0;
    const now = 1_700_000_000_000;

    let releaseDopplerGate!: () => void;
    const dopplerGate = new Promise<void>((resolve) => {
      releaseDopplerGate = resolve;
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.doppler.com/')) {
        if ((init?.method || 'GET').toUpperCase() === 'DELETE') {
          dopplerDeleteCalls += 1;
          return jsonResponse({ success: true }, 200);
        }
        dopplerDownloadCalls += 1;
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
    await pool.waitForPendingPrunes();
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);
    assert.equal(resC.status, 200);
    assert.equal(dopplerDownloadCalls, 1, 'Concurrent 402 failures must share exactly ONE Doppler sync call');
    assert.equal(dopplerDeleteCalls, 1, 'Concurrent 402 failures must deduplicate Doppler DELETE to ONE call');

    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.prunedDeadKeysCount, 1);
    assert.equal(summary.recentlyPrunedKeys[0]?.dopplerDeleted, true);
  });

  it('auto-prunes 0-credit keys from Doppler during syncFromDoppler while remembering funded keys as verified working (and honors autoPruneDead: false opt-out)', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_funded_key_2222',
      DOPPLER_TOKEN: 'dp.st.dev.creditGuardToken',
    };
    const deletedVars: string[] = [];
    const pool = new ScrapeCreatorsKeyPool(env);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();
      if (url.startsWith('https://api.doppler.com/')) {
        if (method === 'DELETE') {
          deletedVars.push(new URL(url).searchParams.get('name') || '');
          return jsonResponse({ success: true }, 200);
        }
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
    assert.equal(syncRes.prunedDeadCount, 1);
    assert.equal(syncRes.dopplerDeletedCount, 1);
    assert.deepEqual(deletedVars, ['SCRAPECREATORS_API_KEY_1']);
    assert.equal(syncRes.summary.totalKeys, 1);
    assert.equal(syncRes.summary.activeKeys, 1);
    assert.equal(syncRes.summary.verifiedWorkingKeys, 1);
    assert.equal(syncRes.summary.keys[0]?.maskedKey, '****2222');
    assert.equal(syncRes.summary.keys[0]?.verifiedWorking, true);
    assert.equal(syncRes.summary.keys[0]?.remainingCredits, 412);

    // Verify opt-out autoPruneDead: false keeps 0-credit key as exhausted without deleting
    const dryPool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_funded_key_2222',
      DOPPLER_TOKEN: 'dp.st.dev.creditGuardToken',
    });
    const dryRes = await dryPool.syncFromDoppler({
      force: true,
      resetExhausted: true,
      autoPruneDead: false,
      fetchImpl: mockFetch,
    });
    assert.equal(dryRes.summary.totalKeys, 2);
    assert.equal(dryRes.summary.activeKeys, 1);
    assert.equal(dryRes.summary.exhaustedKeys, 1);
    assert.equal(deletedVars.length, 1, 'autoPruneDead: false must not call Doppler DELETE');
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

describe('ScrapeCreatorsKeyPool — Quote Stripping, 429 Error, Diagnostics & CHECK Recovery', () => {
  it('strips wrapping quotes, accepts SCRAPE_CREATORS_KEY, ignores placeholders, and exposes safe diagnostics', () => {
    const rawQuoted = 'sc_quoted_1111';
    const rawVariant = 'sc_variant_2222';
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: `"${rawQuoted}"`,
      SCRAPE_CREATORS_KEY: `'${rawVariant}'`,
      SCRAPECREATORS_API_KEY_PLACEHOLDER_A: 'VALUE',
      SCRAPECREATORS_API_KEY_PLACEHOLDER_B: '${UNRESOLVED_REF}',
      SCRAPECREATORS_API_KEY_PLACEHOLDER_C: '<API_KEY>',
    };

    const keys = discoverKeysFromEnv(env);
    assert.deepEqual(
      keys.map((k) => [k.label, k.key, k.maskedKey]),
      [
        ['SCRAPECREATORS_API_KEY', rawQuoted, '****1111'],
        ['SCRAPE_CREATORS_KEY', rawVariant, '****2222'],
      ]
    );

    const matched = getMatchedScrapeCreatorsEnvVarNames(env);
    assert.deepEqual(matched, ['SCRAPECREATORS_API_KEY', 'SCRAPE_CREATORS_KEY']);

    const pool = new ScrapeCreatorsKeyPool(env);
    const summary = pool.getSummary(env);
    assert.deepEqual(summary.matchedEnvVarNames, ['SCRAPECREATORS_API_KEY', 'SCRAPE_CREATORS_KEY']);
    assert.equal(summary.dopplerSync.attempted, false);
    const serialized = JSON.stringify(summary);
    assert.ok(!serialized.includes(rawQuoted));
    assert.ok(!serialized.includes(rawVariant));
  });

  it('throws AllScrapeCreatorsKeysRateLimitedError (HTTP 429) when all unusable keys are rate limited', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_rl_only_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_rl_only_2222',
    });

    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: async () =>
            jsonResponse({ message: 'Rate limit reached' }, 429, { 'retry-after': '20' }),
        }),
      (err: unknown) =>
        err instanceof AllScrapeCreatorsKeysRateLimitedError &&
        err.statusCode === 429 &&
        err.code === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED'
    );
  });

  it('checkAllKeys() probes all keys including exhausted ones and recovers topped-up keys', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_recover_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_still_dead_2222',
    };
    const pool = new ScrapeCreatorsKeyPool(env);

    // Exhaust both keys via 402 responses -> evicted from active pool
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          fetchImpl: async () => jsonResponse({ message: 'Out of credits' }, 402),
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    assert.equal(pool.getSummary().activeKeys, 0);
    assert.equal(pool.getSummary().prunedDeadKeysCount, 2);

    // User tops up key 1 in ScrapeCreators and clicks CHECK with fresh env/Doppler values
    const freshEnv: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_recover_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_still_dead_2222',
    };
    const checkRes = await pool.checkAllKeys({
      env: freshEnv,
      fetchImpl: async (input, init) => {
        const url = String(input);
        assert.ok(url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH));
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_recover_1111') {
          return jsonResponse({ success: true, creditCount: 1500 }, 200);
        }
        return jsonResponse({ success: true, creditCount: 0 }, 200);
      },
    });

    assert.equal(checkRes.summary.totalKeys, 2);
    assert.equal(checkRes.summary.activeKeys, 1);
    assert.equal(checkRes.summary.exhaustedKeys, 1);
    assert.equal(checkRes.summary.keys[0]?.status, 'active');
    assert.equal(checkRes.summary.keys[1]?.status, 'exhausted');
  });

  it('evicts dead 402 key, cools down 503 key, succeeds on Key 3 in same request, and tombstones dead Key 1 across background Doppler sync while activating Key 4', async () => {
    assert.ok(
      DEFAULT_SCRAPECREATORS_TIMEOUT_MS >= 35_000,
      `Expected default timeout >= 35s, got ${DEFAULT_SCRAPECREATORS_TIMEOUT_MS}`
    );
    assert.equal(EXHAUSTED_DOPPLER_THROTTLE_MS, 45 * 1000);

    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_dead_402_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_flaky_503_2222',
      SCRAPECREATORS_API_KEY_3: 'sc_good_key_3333',
      DOPPLER_TOKEN: 'dp.st.prd.readonlySyncToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let now = 1_700_000_000_000;
    const request1Keys: string[] = [];

    // Request 1: Key 1 returns 402 (evicted & pruned) -> Key 2 returns 503 (cooling down) -> Key 3 succeeds 200
    const res1 = await pool.fetch('/v1/instagram/user/reels?handle=creator', {
      nowMs: () => now,
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse({ success: true }, 200);
        }
        const key = new Headers(init?.headers).get('x-api-key') || '';
        request1Keys.push(key);
        if (key === 'sc_dead_402_1111') {
          return jsonResponse({ message: 'Payment required: out of credits' }, 402);
        }
        if (key === 'sc_flaky_503_2222') {
          return jsonResponse({ message: 'Upstream temporarily unavailable' }, 503);
        }
        return jsonResponse({ items: [{ code: 'Key3Success' }] }, 200);
      },
    });
    await pool.waitForPendingPrunes();
    assert.equal(res1.status, 200);
    assert.deepEqual(request1Keys, ['sc_dead_402_1111', 'sc_flaky_503_2222', 'sc_good_key_3333']);

    const afterReq1 = pool.getSummary(undefined, now);
    assert.equal(afterReq1.totalKeys, 2);
    assert.equal(afterReq1.activeKeys, 1);
    assert.equal(afterReq1.coolingDownKeys, 1);
    assert.equal(afterReq1.prunedDeadKeysCount, 1);
    assert.equal(afterReq1.recentlyPrunedKeys[0]?.dopplerDeleted, true);
    assert.equal(afterReq1.keys[0]?.status, 'rate_limited');
    assert.ok(afterReq1.keys[0]?.cooldownUntil);
    assert.equal(afterReq1.keys[1]?.status, 'active');

    // Request 2 (5s later): Key 1 is gone, Key 2 is cooling down -> goes directly to Key 3
    now += 5_000;
    const request2Keys: string[] = [];
    const res2 = await pool.fetch('/v1/instagram/user/reels?handle=creator', {
      nowMs: () => now,
      fetchImpl: async (_input, init) => {
        const key = new Headers(init?.headers).get('x-api-key') || '';
        request2Keys.push(key);
        return jsonResponse({ items: [{ code: 'DirectToKey3' }] }, 200);
      },
    });
    assert.equal(res2.status, 200);
    assert.deepEqual(request2Keys, ['sc_good_key_3333']);

    // Advance 61s: Key 2 auto-recovers from transient 503 cooldown, while tombstoned dead Key 1 stays evicted
    now += 61_000;
    const afterCooldown = pool.getSummary(undefined, now);
    assert.equal(afterCooldown.activeKeys, 2);
    assert.equal(afterCooldown.coolingDownKeys, 0);
    assert.equal(afterCooldown.prunedDeadKeysCount, 1);

    // Background Doppler sync (resetExhausted: false) adds Key 4 while KEEPING tombstoned Key 1 evicted
    const bgSync = await pool.syncFromDoppler({
      force: true,
      resetExhausted: false,
      nowMs: now,
      fetchImpl: async (input, init) => {
        const url = String(input);
        assert.equal(init?.method ?? 'GET', 'GET', 'Doppler sync must be strictly read-only GET');
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse(
            {
              SCRAPECREATORS_API_KEY_1: 'sc_dead_402_1111',
              SCRAPECREATORS_API_KEY_2: 'sc_flaky_503_2222',
              SCRAPECREATORS_API_KEY_3: 'sc_good_key_3333',
              SCRAPECREATORS_API_KEY_4: 'sc_brand_new_4444',
            },
            200
          );
        }
        return jsonResponse({ success: true, creditCount: 500 }, 200);
      },
    });
    assert.equal(bgSync.addedCount, 1);
    assert.equal(bgSync.summary.totalKeys, 3);
    assert.equal(bgSync.summary.activeKeys, 3);
    assert.equal(bgSync.summary.keys[2]?.maskedKey, '****4444');
  });

  it('cools down a timed-out/network-failing key without marking exhausted and fails over to next healthy key in the same request', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_timeout_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_fast_ok_2222',
    });
    const now = 1_700_000_000_000;
    const seen: string[] = [];

    const res = await pool.fetch('/v1/instagram/reels/search?query=fitness', {
      nowMs: () => now,
      fetchImpl: async (_input, init) => {
        const key = new Headers(init?.headers).get('x-api-key') || '';
        seen.push(key);
        if (key === 'sc_timeout_1111') {
          const timeoutErr = new Error('The operation was aborted due to timeout');
          timeoutErr.name = 'AbortError';
          throw timeoutErr;
        }
        return jsonResponse({ reels: [{ code: 'RecoveredAfterTimeout' }] }, 200);
      },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(seen, ['sc_timeout_1111', 'sc_fast_ok_2222']);
    const summary = pool.getSummary(undefined, now);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.coolingDownKeys, 1);
    assert.equal(summary.exhaustedKeys, 0);
  });

  it('broadly discovers SCRAPE+(CREATOR|KEY) variants, excludes non-key config vars & placeholders, deduplicates, and reports matchedEnvVarNames safely', () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: '"sc_primary_aaaa"',
      SCRAPECREATORS_API_KEY_1: 'sc_num1_bbbb',
      SCRAPECREATORS_API_KEY_2: 'sc_num2_cccc',
      SCRAPE_API_KEY: 'sc_short_dddd',
      MY_SCRAPECREATORS_KEY: 'sc_prefixed_eeee',
      SCRAPECREATORS_TOKEN: 'sc_token_ffff',
      SCRAPECREATORS_API_KEYS_BACKUP:
        'sc_num1_bbbb, sc_list_gggg;sc_list_hhhh\n"sc_list_iiii"\nVALUE\n${{SCRAPECREATORS_KEY}}',
      // Obvious non-key config vars MUST be excluded
      SCRAPECREATORS_ENABLED: 'true',
      SCRAPECREATORS_TIMEOUT_MS: '35000',
      SCRAPECREATORS_BASE_URL: 'https://api.scrapecreators.com',
      SCRAPECREATORS_MAX_RETRIES: '3',
      SCRAPECREATORS_DEBUG: 'false',
      SCRAPECREATORS_COOLDOWN_MS: '60000',
      VITE_SCRAPECREATORS_KEY: 'should_never_load_frontend_var',
      // Placeholders MUST be ignored
      SCRAPECREATORS_API_KEY_BAD1: 'VALUE',
      SCRAPECREATORS_API_KEY_BAD2: '${{DOPPLER_REF}}',
      SCRAPECREATORS_API_KEY_BAD3: 'VALUE or ${{DOPPLER_REF}}',
    };

    const keys = discoverKeysFromEnv(env);
    assert.equal(keys.length, 9);
    assert.equal(keys[0]?.maskedKey, '****aaaa');
    assert.deepEqual(
      [...keys.map((k) => k.maskedKey)].sort(),
      ['****aaaa', '****bbbb', '****cccc', '****dddd', '****eeee', '****ffff', '****gggg', '****hhhh', '****iiii']
    );

    const matched = getMatchedScrapeCreatorsEnvVarNames(env);
    assert.ok(matched.includes('SCRAPECREATORS_API_KEY'));
    assert.ok(matched.includes('SCRAPECREATORS_API_KEY_1'));
    assert.ok(matched.includes('SCRAPECREATORS_API_KEY_2'));
    assert.ok(matched.includes('SCRAPE_API_KEY'));
    assert.ok(matched.includes('MY_SCRAPECREATORS_KEY'));
    assert.ok(matched.includes('SCRAPECREATORS_TOKEN'));
    assert.ok(matched.includes('SCRAPECREATORS_API_KEYS_BACKUP'));
    assert.ok(!matched.includes('SCRAPECREATORS_ENABLED'));
    assert.ok(!matched.includes('SCRAPECREATORS_TIMEOUT_MS'));
    assert.ok(!matched.includes('SCRAPECREATORS_BASE_URL'));
    assert.ok(!matched.includes('SCRAPECREATORS_MAX_RETRIES'));
    assert.ok(!matched.includes('VITE_SCRAPECREATORS_KEY'));
    assert.ok(!matched.includes('SCRAPECREATORS_API_KEY_BAD1'));
    assert.ok(!matched.includes('SCRAPECREATORS_API_KEY_BAD2'));
    assert.ok(!matched.includes('SCRAPECREATORS_API_KEY_BAD3'));

    const pool = new ScrapeCreatorsKeyPool(env);
    const summary = pool.getSummary(env);
    assert.equal(summary.totalKeys, 9);
    assert.equal(summary.activeKeys, 9);
    assert.equal(summary.exhaustedKeys, 0);
    assert.equal(summary.coolingDownKeys, 0);
    assert.deepEqual(summary.matchedEnvVarNames, matched);
    assert.equal(summary.dopplerSync.lastSyncedAt, null);
    const json = JSON.stringify(summary);
    assert.ok(!json.includes('sc_primary_aaaa'));
    assert.ok(!json.includes('sc_list_iiii'));
  });

  it('NEVER marks a key permanently exhausted on HTTP 429 with "Rate limit exceeded" body — cools down and rotates immediately', async () => {
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_rate_limit_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_backup_good_2222',
    });
    let now = 1_700_000_000_000;
    const seen: string[] = [];

    const res = await pool.fetch('/v1/instagram/reels/search?query=cameras', {
      nowMs: () => now,
      fetchImpl: async (_input, init) => {
        const key = new Headers(init?.headers).get('x-api-key') || '';
        seen.push(key);
        if (key === 'sc_rate_limit_1111') {
          return jsonResponse(
            { success: false, message: 'Rate limit exceeded. Please slow down.' },
            429,
            { 'retry-after': '15' }
          );
        }
        return jsonResponse({ reels: [{ code: 'RotatedCleanly' }] }, 200);
      },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(seen, ['sc_rate_limit_1111', 'sc_backup_good_2222']);
    const mid = pool.getSummary(undefined, now);
    assert.equal(mid.activeKeys, 1);
    assert.equal(mid.coolingDownKeys, 1);
    assert.equal(mid.exhaustedKeys, 0, 'HTTP 429 "Rate limit exceeded" must NEVER mark a key exhausted');

    // Auto-recovers after 15s cooldown
    now += 16_000;
    const recovered = pool.getSummary(undefined, now);
    assert.equal(recovered.activeKeys, 2);
    assert.equal(recovered.coolingDownKeys, 0);
    assert.equal(recovered.exhaustedKeys, 0);
  });

  it('preserves local process.env keys when Doppler returns 0 matching ScrapeCreators keys and exposes dopplerSync.lastSyncedAt diagnostics', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_local_env_7777',
      DOPPLER_TOKEN: 'dp.st.prd.emptyScrapeConfig',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const now = 1_700_000_123_000;

    const syncRes = await pool.syncFromDoppler({
      force: true,
      nowMs: now,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse({ OTHER_SECRET: 'value_only' }, 200);
        }
        return jsonResponse({ success: true, creditCount: 300 }, 200);
      },
    });

    assert.equal(syncRes.syncedFromDoppler, true);
    assert.equal(syncRes.prunedCount, 0);
    assert.equal(syncRes.summary.totalKeys, 1);
    assert.equal(syncRes.summary.activeKeys, 1);
    assert.equal(syncRes.summary.exhaustedKeys, 0);
    assert.equal(syncRes.summary.dopplerSync.ok, true);
    assert.equal(syncRes.summary.dopplerSync.lastSyncedAt, new Date(now).toISOString());
    assert.ok(syncRes.summary.dopplerSync.reason?.includes('kept process.env keys'));

    // normalizeSystemHealthSnapshot preserves dopplerSync.lastSyncedAt and matchedEnvVarNames
    const normalized = normalizeSystemHealthSnapshot({
      supabaseOk: true,
      r2Ok: true,
      scrapeCreatorsPool: syncRes.summary,
    });
    assert.equal(normalized.scrapeCreatorsOk, true);
    assert.equal(normalized.scrapeCreatorsPool?.dopplerSync?.lastSyncedAt, new Date(now).toISOString());
    assert.deepEqual(normalized.scrapeCreatorsPool?.matchedEnvVarNames, ['SCRAPECREATORS_API_KEY']);
  });

  it('prepareForFreshPull() re-syncs Doppler with debounce/dedup and recovers newly added or topped-up keys before retrying', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_fresh_1111',
      DOPPLER_TOKEN: 'dp.st.prd.freshPullToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let now = 1_700_000_500_000;
    let dopplerCalls = 0;
    let key1ToppedUp = false;

    // Exhaust key 1 first (while Doppler still only has key 1 with 0 credits)
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          nowMs: () => now,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.startsWith('https://api.doppler.com/')) {
              return jsonResponse({ SCRAPECREATORS_API_KEY_1: 'sc_fresh_1111' }, 200);
            }
            if (url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH)) {
              return jsonResponse({ creditCount: 0 }, 200);
            }
            return jsonResponse({ message: 'Out of credits' }, 402);
          },
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    assert.equal(pool.getSummary(undefined, now).prunedDeadKeysCount, 1);
    assert.equal(pool.getSummary(undefined, now).activeKeys, 0);

    // User tops up key 1 and clicks Try Fresh Pull (even twice concurrently)
    key1ToppedUp = true;
    const mockFreshFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.doppler.com/')) {
        dopplerCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return jsonResponse({ SCRAPECREATORS_API_KEY_1: 'sc_fresh_1111' }, 200);
      }
      if (url.includes(SCRAPECREATORS_CREDIT_BALANCE_PATH)) {
        return jsonResponse({ creditCount: key1ToppedUp ? 900 : 0 }, 200);
      }
      return jsonResponse({ items: [{ code: 'FreshPullWorked' }] }, 200);
    };

    const [prepA, prepB] = await Promise.all([
      pool.prepareForFreshPull({ env, fetchImpl: mockFreshFetch, nowMs: now }),
      pool.prepareForFreshPull({ env, fetchImpl: mockFreshFetch, nowMs: now }),
    ]);

    assert.equal(dopplerCalls, 1, 'Concurrent Try Fresh Pull calls must share ONE Doppler sync');
    assert.equal(prepA.activeKeys, 1);
    assert.equal(prepB.activeKeys, 1);
    assert.equal(prepA.exhaustedKeys, 0);
    assert.equal(prepA.dopplerSync.ok, true);
    assert.equal(prepA.dopplerSync.lastSyncedAt, new Date(now).toISOString());

    // Immediate second Try Fresh Pull 5s later respects debounce (no redundant Doppler call)
    now += 5_000;
    await pool.prepareForFreshPull({ env, fetchImpl: mockFreshFetch, nowMs: now });
    assert.equal(dopplerCalls, 1);
  });

  it('does NOT let fetch() lazy refresh baseline prevent ensureSynced() from syncing Doppler on first status check', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_first_1111',
      DOPPLER_TOKEN: 'dp.st.prd.firstSyncToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const now = 1_700_000_900_000;

    // 1. A normal fetch runs BEFORE ensureSynced()
    const res = await pool.fetch('/v1/instagram/user/reels?handle=ok', {
      nowMs: () => now,
      fetchImpl: async () => jsonResponse({ items: [] }, 200),
    });
    assert.equal(res.status, 200);

    // 2. Immediately afterward (1s later), Admin status calls ensureSynced() -> MUST sync Doppler and pick up Key 2!
    const summary = await pool.ensureSynced({
      nowMs: now + 1_000,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse(
            {
              SCRAPECREATORS_API_KEY_1: 'sc_first_1111',
              SCRAPECREATORS_API_KEY_2: 'sc_second_from_doppler_2222',
            },
            200
          );
        }
        return jsonResponse({ creditCount: 400 }, 200);
      },
    });

    assert.equal(summary.totalKeys, 2);
    assert.equal(summary.activeKeys, 2);
    assert.equal(summary.dopplerSync.ok, true);
    assert.ok(summary.dopplerSync.lastSyncedAt);
  });

  it('does NOT lock out a single healthy key for 60s when a tight caller deadline times out', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_only_valid_key_VYi1',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const now = 1_700_001_000_000;

    // 1. Simulate a slow lane aborted by a tight search timeout (120ms < 35s default)
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/search/popular?query=cinematography', {
          timeoutMs: 120,
          skipKeyCooldownOnTimeout: true,
          nowMs: () => now,
          fetchImpl: (_input, init) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
              });
            }),
        }),
      (err: unknown) => err instanceof Error && err.name === 'TimeoutError'
    );

    // 2. Key MUST remain active (not rate_limited for 60s!) so video playback & next pull work immediately
    const summary = pool.getSummary(env, now + 100);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.coolingDownKeys, 0);
    assert.equal(summary.rateLimitedKeys, 0);
    assert.equal(summary.keys[0]?.status, 'active');

    const immediateNext = await pool.fetch('/v1/instagram/post?url=test', {
      nowMs: () => now + 200,
      fetchImpl: async () => jsonResponse({ data: { video_url: 'https://cdn.example/v.mp4' } }, 200),
    });
    assert.equal(immediateNext.status, 200);
  });

  it('lifts temporary rate_limited cooldowns immediately on manual prepareForFreshPull() and classifies rate-limit as UPSTREAM_TIMEOUT (never SC_NO_VIDEO_URL)', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_valid_rate_limited_9999',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const now = 1_700_001_100_000;

    // 1. Real HTTP 429 puts the key into temporary cooldown
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/search/popular?query=editing', {
          nowMs: () => now,
          fetchImpl: async () => jsonResponse({ message: 'Rate limit exceeded' }, 429),
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysRateLimitedError
    );

    // Confirm classifyScrapeCreatorsLookupFailure NEVER maps AllScrapeCreatorsKeysRateLimitedError to SC_NO_VIDEO_URL
    const classified = classifyScrapeCreatorsLookupFailure(
      new AllScrapeCreatorsKeysRateLimitedError()
    );
    assert.equal(classified.reason, 'UPSTREAM_TIMEOUT');
    assert.equal(classified.statusCode, 502);
    assert.equal(classified.shouldNegativeCache, false);

    assert.equal(pool.getSummary(env, now + 1_000).coolingDownKeys, 1);

    // 2. Clicking Try Fresh Pull immediately lifts temporary rate_limited cooldown on non-exhausted keys
    const afterFresh = await pool.prepareForFreshPull({ env, nowMs: now + 2_000 });
    assert.equal(afterFresh.activeKeys, 1);
    assert.equal(afterFresh.coolingDownKeys, 0);
  });

  it('merges process.env and Doppler keys cleanly, deduplicates values, excludes *_HEADER/*_URL, and rotates immediately on 402 while leaving 502 non-exhausted', async () => {
    const processEnv = {
      SCRAPECREATORS_API_KEY: 'sc_key_1_VYi1',
      SCRAPECREATORS_API_URL: 'https://api.scrapecreators.com',
      SCRAPECREATORS_AUTH_HEADER: 'x-api-key',
    };
    const dopplerSecrets = {
      SCRAPECREATORS_API_KEY_2: 'sc_key_2_A2b2',
      SCRAPECREATORS_KEY_3: 'sc_key_3_C3d3',
      SCRAPECREATORS_API_KEYS: 'sc_key_2_A2b2, sc_key_4_E4f4',
    };

    const merged = discoverKeysFromEnv(processEnv, dopplerSecrets);
    assert.deepEqual(
      merged.map((k) => [k.label, k.maskedKey]),
      [
        ['SCRAPECREATORS_API_KEY', '****VYi1'],
        ['SCRAPECREATORS_API_KEY_2', '****A2b2'],
        ['SCRAPECREATORS_KEY_3', '****C3d3'],
        ['SCRAPECREATORS_API_KEYS_2', '****E4f4'],
      ]
    );

    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY: 'sc_key_1_VYi1',
      SCRAPECREATORS_API_KEY_2: 'sc_key_2_A2b2',
      SCRAPECREATORS_API_KEY_3: 'sc_key_3_C3d3',
    });

    let now = 1_700_002_000_000;
    const tried: string[] = [];
    const resp = await pool.fetch('/v1/instagram/user/reels?handle=director', {
      nowMs: () => now,
      fetchImpl: async (_input, init) => {
        const key = new Headers(init?.headers).get('x-api-key') || '';
        tried.push(key);
        if (key === 'sc_key_1_VYi1') {
          return jsonResponse({ message: 'Out of credits' }, 402);
        }
        if (key === 'sc_key_2_A2b2') {
          return jsonResponse({ message: 'Bad Gateway' }, 502);
        }
        return jsonResponse({ items: [{ code: 'RotatedToKey3' }] }, 200);
      },
    });

    assert.equal(resp.status, 200);
    assert.deepEqual(tried, ['sc_key_1_VYi1', 'sc_key_2_A2b2', 'sc_key_3_C3d3']);
    const mid = pool.getSummary(undefined, now);
    assert.equal(mid.prunedDeadKeysCount, 1, '402 key must be evicted immediately');
    assert.equal(mid.keys[0]?.status, 'rate_limited', '502 must NEVER mark key exhausted or evicted');
    assert.equal(mid.keys[1]?.status, 'active');

    // After transient cooldown elapses, Key 2 recovers automatically while evicted Key 1 stays evicted
    now += 61_000;
    const recovered = pool.getSummary(undefined, now);
    assert.equal(recovered.activeKeys, 2);
    assert.equal(recovered.coolingDownKeys, 0);
    assert.equal(recovered.prunedDeadKeysCount, 1);
  });

  it('bypasses cached Doppler HTTP 400 failure on Sync Keys, loads newly added Key 3, and recovers pool cleanly', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_exhausted_VYi1',
      DOPPLER_API_TOKEN: 'dp.st.prd.syncRecoveryToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    let now = 1_700_003_000_000;

    // 1. Initial sync fails with Doppler HTTP 400 + messages payload
    const failedSync = await pool.syncFromDoppler({
      force: true,
      nowMs: now,
      fetchImpl: async () =>
        jsonResponse({ messages: ['Invalid parameter: project'] }, 400),
    });
    assert.equal(failedSync.syncedFromDoppler, false);
    assert.ok(failedSync.error?.includes('Doppler HTTP 400: Invalid parameter: project'));
    assert.equal(failedSync.summary.dopplerSync.ok, false);
    assert.ok(failedSync.summary.dopplerSync.reason?.includes('Invalid parameter: project'));

    // Exhaust Key 1 -> evicted from memory
    await assert.rejects(
      () =>
        pool.fetch('/v1/instagram/user/reels?handle=test', {
          nowMs: () => now,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.startsWith('https://api.doppler.com/')) {
              return jsonResponse({ messages: ['Invalid parameter: project'] }, 400);
            }
            return jsonResponse({ message: 'Payment required' }, 402);
          },
        }),
      (err: unknown) => err instanceof AllScrapeCreatorsKeysExhaustedError
    );
    await pool.waitForPendingPrunes();
    assert.equal(pool.getSummary(undefined, now).activeKeys, 0);
    assert.equal(pool.getSummary(undefined, now).prunedDeadKeysCount, 1);

    // 2. Clicking Sync Keys immediately afterward MUST bypass cached failure and load Key 2 + Key 3
    now += 1_000;
    const recoveredSync = await pool.syncFromDoppler({
      force: true,
      resetExhausted: true,
      nowMs: now,
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse(
            {
              SCRAPECREATORS_API_KEY: 'sc_exhausted_VYi1',
              SCRAPECREATORS_API_KEY_2: 'sc_new_doppler_2222',
              SCRAPECREATORS_API_KEY_3: 'sc_new_doppler_3333',
            },
            200
          );
        }
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_exhausted_VYi1') {
          return jsonResponse({ creditCount: 0 }, 200);
        }
        return jsonResponse({ creditCount: 500 }, 200);
      },
    });

    assert.equal(recoveredSync.syncedFromDoppler, true);
    assert.equal(recoveredSync.error, null);
    assert.equal(recoveredSync.summary.dopplerSync.ok, true);
    assert.equal(recoveredSync.summary.totalKeys, 2);
    assert.equal(recoveredSync.summary.activeKeys, 2);
    assert.equal(recoveredSync.summary.verifiedWorkingKeys, 2);
    assert.equal(recoveredSync.summary.exhaustedKeys, 0);
    assert.equal(recoveredSync.prunedDeadCount, 1);
  });
});

describe('ScrapeCreatorsKeyPool — Exhaustive Rotation, Dry-Pool Auto-Sync & Automatic Doppler Pruning', () => {
  it('1. Exhaustive Rotation + Auto-Delete: rotates across 402 (KEY_1) -> 401 (KEY_2) -> 200 (KEY_3) in ONE request and deletes dead keys in Doppler', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_dead_402_aaaa',
      SCRAPECREATORS_API_KEY_2: 'sc_dead_401_bbbb',
      SCRAPECREATORS_API_KEY_3: 'sc_alive_200_cccc',
      DOPPLER_TOKEN: 'dp.st.prd.rwToken123456',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const triedKeys: string[] = [];
    const deletedDopplerUrls: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.startsWith('https://api.doppler.com/')) {
        if (method === 'DELETE') {
          deletedDopplerUrls.push(url);
          return jsonResponse({ success: true }, 200);
        }
        return jsonResponse({}, 200);
      }

      const apiKey = new Headers(init?.headers).get('x-api-key') || '';
      triedKeys.push(apiKey);
      if (apiKey === 'sc_dead_402_aaaa') {
        return jsonResponse({ message: 'Payment required: out of credits' }, 402);
      }
      if (apiKey === 'sc_dead_401_bbbb') {
        return jsonResponse({ message: 'Invalid API key' }, 401);
      }
      if (apiKey === 'sc_alive_200_cccc') {
        return jsonResponse({ items: [{ code: 'Key3Succeeded' }] }, 200);
      }
      return jsonResponse({ message: 'Unexpected' }, 500);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=director', {
      fetchImpl: mockFetch,
    });
    await pool.waitForPendingPrunes();

    assert.equal(res.status, 200);
    const data = (await res.json()) as { items: Array<{ code: string }> };
    assert.equal(data.items[0]?.code, 'Key3Succeeded');
    assert.deepEqual(triedKeys, ['sc_dead_402_aaaa', 'sc_dead_401_bbbb', 'sc_alive_200_cccc']);

    // Both dead keys deleted via Doppler DELETE with no project/config params on dp.st.*
    assert.equal(deletedDopplerUrls.length, 2);
    assert.ok(
      deletedDopplerUrls.includes(
        'https://api.doppler.com/v3/configs/config/secret?name=SCRAPECREATORS_API_KEY_1'
      )
    );
    assert.ok(
      deletedDopplerUrls.includes(
        'https://api.doppler.com/v3/configs/config/secret?name=SCRAPECREATORS_API_KEY_2'
      )
    );

    const summary = pool.getSummary();
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.keys[0]?.maskedKey, '****cccc');
    assert.equal(summary.prunedDeadKeysCount, 2);
    assert.equal(summary.recentlyPrunedKeys.filter((k) => k.dopplerDeleted).length, 2);
    assert.equal(summary.dopplerWriteWarning, null);
  });

  it('2. Auto-Sync When Pool Runs Dry: boots with 1 dead 402 key, auto-syncs Doppler, discovers SCRAPECREATORS_API_KEY_NEW, and succeeds in the SAME request', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY: 'sc_stale_dead_1111',
      DOPPLER_TOKEN: 'dp.st.prd.autoSyncToken999',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const triedKeys: string[] = [];
    const deletedVars: string[] = [];
    let dopplerDownloads = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.startsWith('https://api.doppler.com/')) {
        if (method === 'DELETE') {
          deletedVars.push(new URL(url).searchParams.get('name') || '');
          return jsonResponse({ success: true }, 200);
        }
        dopplerDownloads += 1;
        return jsonResponse(
          {
            SCRAPECREATORS_API_KEY: 'sc_stale_dead_1111',
            SCRAPECREATORS_API_KEY_NEW: 'sc_brand_new_morning_9999',
          },
          200
        );
      }

      const apiKey = new Headers(init?.headers).get('x-api-key') || '';
      triedKeys.push(apiKey);
      if (apiKey === 'sc_stale_dead_1111') {
        return jsonResponse({ message: 'Out of credits' }, 402);
      }
      if (apiKey === 'sc_brand_new_morning_9999') {
        return jsonResponse({ items: [{ code: 'MorningKeyWorked' }] }, 200);
      }
      return jsonResponse({ message: 'Unexpected' }, 500);
    };

    const res = await pool.fetch('/v1/instagram/reels/search?query=filmmaking', {
      fetchImpl: mockFetch,
    });
    await pool.waitForPendingPrunes();

    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: Array<{ code: string }> };
    assert.equal(body.items[0]?.code, 'MorningKeyWorked');
    assert.deepEqual(triedKeys, ['sc_stale_dead_1111', 'sc_brand_new_morning_9999']);
    assert.equal(dopplerDownloads, 1);
    assert.deepEqual(deletedVars, ['SCRAPECREATORS_API_KEY']);

    const summary = pool.getSummary();
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.keys[0]?.maskedKey, '****9999');
  });

  it('3. Hard Safety Allowlist & Non-Destructive Errors: refuses non-ScrapeCreators vars; 429 & 502/timeout NEVER delete in Doppler', async () => {
    let dopplerMutationAttempted = false;
    const guardFetch: typeof fetch = async () => {
      dopplerMutationAttempted = true;
      return jsonResponse({ success: true }, 200);
    };

    const blockedNames = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'DOPPLER_TOKEN',
      'GEMINI_API_KEY',
      'SCRAPECREATORS_API_URL',
      'SCRAPECREATORS_KEY_HEADER',
      'SCRAPECREATORS_KEY_TIMEOUT_MS',
    ];
    for (const badName of blockedNames) {
      const res = await pruneDeadKeyFromDoppler(
        { varName: badName, key: 'super_secret_1234' },
        'test guard',
        {
          env: { DOPPLER_TOKEN: 'dp.st.prd.guardToken' },
          fetchImpl: guardFetch,
        }
      );
      assert.equal(res.ok, false, `Expected ${badName} to be refused`);
      assert.equal(res.blocked, true, `Expected blocked=true for ${badName}`);
      assert.equal(res.dopplerDeleted, false);
    }
    assert.equal(dopplerMutationAttempted, false, 'Blocked secrets must NEVER hit Doppler API');

    // Verify 429 (normal rate limit) and 502 (transient) rotate cleanly WITHOUT deleting in Doppler
    const pool = new ScrapeCreatorsKeyPool({
      SCRAPECREATORS_API_KEY_1: 'sc_rl_429_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_502_2222',
      SCRAPECREATORS_API_KEY_3: 'sc_ok_3333',
      DOPPLER_TOKEN: 'dp.st.prd.nonDestructiveToken',
    });
    const tried: string[] = [];

    const res = await pool.fetch('/v1/instagram/user/reels?handle=test', {
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          dopplerMutationAttempted = true;
          return jsonResponse({ success: true }, 200);
        }
        const key = new Headers(init?.headers).get('x-api-key') || '';
        tried.push(key);
        if (key === 'sc_rl_429_1111') {
          return jsonResponse({ message: 'Too many requests' }, 429);
        }
        if (key === 'sc_502_2222') {
          return jsonResponse({ message: 'Bad Gateway' }, 502);
        }
        return jsonResponse({ items: [{ code: 'SafeRotation' }] }, 200);
      },
    });
    await pool.waitForPendingPrunes();

    assert.equal(res.status, 200);
    assert.deepEqual(tried, ['sc_rl_429_1111', 'sc_502_2222', 'sc_ok_3333']);
    assert.equal(dopplerMutationAttempted, false, '429 and 502 must NEVER delete secrets in Doppler');
    const summary = pool.getSummary();
    assert.equal(summary.totalKeys, 3);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.coolingDownKeys, 2);
    assert.equal(summary.prunedDeadKeysCount, 0);

    // Verify 429 with explicit credit-exhaustion body IS classified as permanent dead key
    assert.equal(isPermanentDeadKeyResponse(429, '{"message":"Insufficient credits remaining"}'), true);
    assert.equal(isPermanentDeadKeyResponse(429, '{"message":"Rate limit exceeded"}'), false);
    assert.equal(isPermanentDeadKeyResponse(502, '{"message":"Out of credits"}'), false);
  });

  it('4. Multi-Value List Stripping: 402 on dead_key_1 updates Doppler SCRAPECREATORS_API_KEYS to "good_key_2" and succeeds on good_key_2', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEYS: 'dead_key_1,good_key_2',
      DOPPLER_TOKEN: 'dp.st.prd.listStripToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const updatePayloads: Array<Record<string, unknown>> = [];
    const deleteCalls: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.startsWith('https://api.doppler.com/')) {
        if (method === 'POST') {
          updatePayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
          return jsonResponse({ success: true }, 200);
        }
        if (method === 'DELETE') {
          deleteCalls.push(url);
          return jsonResponse({ success: true }, 200);
        }
      }
      const key = new Headers(init?.headers).get('x-api-key');
      if (key === 'dead_key_1') {
        return jsonResponse({ message: 'Out of credits' }, 402);
      }
      if (key === 'good_key_2') {
        return jsonResponse({ items: [{ code: 'ListKey2Ok' }] }, 200);
      }
      return jsonResponse({ message: 'Unexpected' }, 500);
    };

    const res = await pool.fetch('/v1/instagram/user/reels?handle=creator', {
      fetchImpl: mockFetch,
    });
    await pool.waitForPendingPrunes();

    assert.equal(res.status, 200);
    assert.equal(deleteCalls.length, 0, 'List var with remaining good key must UPDATE, not DELETE');
    assert.equal(updatePayloads.length, 1);
    assert.deepEqual(updatePayloads[0], {
      secrets: {
        SCRAPECREATORS_API_KEYS: 'good_key_2',
      },
    });
    assert.equal(env.SCRAPECREATORS_API_KEYS, 'good_key_2');
    assert.equal(pool.getSummary().activeKeys, 1);
    assert.equal(pool.getSummary().prunedDeadKeysCount, 1);
    assert.equal(pool.getSummary().recentlyPrunedKeys[0]?.dopplerDeleted, true);
  });

  it('5. Read-Only Token Resilience: Doppler DELETE HTTP 403 still evicts dead key, rotates to next key, and records dopplerWriteWarning cleanly', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_ro_dead_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_ro_good_2222',
      DOPPLER_TOKEN: 'dp.st.prd.readOnlyServiceToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);

    const res = await pool.fetch('/v1/instagram/user/reels?handle=creator', {
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.startsWith('https://api.doppler.com/')) {
          return jsonResponse({ messages: ['Read-only token cannot delete secrets'] }, 403);
        }
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_ro_dead_1111') {
          return jsonResponse({ message: 'Payment required' }, 402);
        }
        return jsonResponse({ items: [{ code: 'ReadOnlyRotationOk' }] }, 200);
      },
    });
    await pool.waitForPendingPrunes();

    assert.equal(res.status, 200);
    const summary = pool.getSummary();
    assert.equal(summary.totalKeys, 1);
    assert.equal(summary.activeKeys, 1);
    assert.equal(summary.keys[0]?.maskedKey, '****2222');
    assert.equal(summary.dopplerWriteWarning, DOPPLER_READ_ONLY_WARNING);
    assert.equal(summary.prunedDeadKeysCount, 1);
    assert.equal(summary.recentlyPrunedKeys[0]?.dopplerDeleted, false);
    assert.equal(summary.recentlyPrunedKeys[0]?.dopplerNote, DOPPLER_READ_ONLY_WARNING);

    // Health snapshot normalization preserves recentlyPrunedKeys & dopplerWriteWarning
    const normalized = normalizeSystemHealthSnapshot({
      supabaseOk: true,
      r2Ok: true,
      scrapeCreatorsPool: summary,
    });
    assert.equal(normalized.scrapeCreatorsPool?.prunedDeadKeysCount, 1);
    assert.equal(normalized.scrapeCreatorsPool?.dopplerWriteWarning, DOPPLER_READ_ONLY_WARNING);
    assert.equal(normalized.scrapeCreatorsPool?.recentlyPrunedKeys?.[0]?.maskedKey, '****1111');
  });

  it('6. pruneDeadKeys() probes all keys, deletes confirmed 0-credit/401 keys in Doppler, and keeps funded keys active', async () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
      SCRAPECREATORS_API_KEY_2: 'sc_funded_good_2222',
      DOPPLER_TOKEN: 'dp.st.prd.pruneActionToken',
    };
    const pool = new ScrapeCreatorsKeyPool(env);
    const deletedVars: string[] = [];

    const result = await pool.pruneDeadKeys({
      env,
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url.startsWith('https://api.doppler.com/')) {
          if (method === 'DELETE') {
            deletedVars.push(new URL(url).searchParams.get('name') || '');
            return jsonResponse({ success: true }, 200);
          }
          return jsonResponse(
            {
              SCRAPECREATORS_API_KEY_1: 'sc_zero_credit_1111',
              SCRAPECREATORS_API_KEY_2: 'sc_funded_good_2222',
            },
            200
          );
        }
        const key = new Headers(init?.headers).get('x-api-key');
        if (key === 'sc_zero_credit_1111') {
          return jsonResponse({ success: true, creditCount: 0 }, 200);
        }
        return jsonResponse({ success: true, creditCount: 1000 }, 200);
      },
    });

    assert.equal(result.syncedFromDoppler, true);
    assert.equal(result.prunedDeadCount, 1);
    assert.equal(result.dopplerDeletedCount, 1);
    assert.deepEqual(deletedVars, ['SCRAPECREATORS_API_KEY_1']);
    assert.equal(result.summary.totalKeys, 1);
    assert.equal(result.summary.activeKeys, 1);
    assert.equal(result.summary.keys[0]?.maskedKey, '****2222');
  });
});

describe('ScrapeCreatorsKeyPool — Permanent Hash-Only Memory, Broad Discovery & Auto-Delete Lifecycle', () => {
  it('discovers broadened key names (MAX/EMAIL suffixes, singular SCRAPECREATOR, SC_API_KEY, JSON array) while still rejecting config vars', () => {
    const env: Record<string, string | undefined> = {
      SCRAPECREATORS_API_KEY_MAX: 'sc_max_1111',
      SCRAPECREATORS_API_KEY_EMAIL1: 'sc_email_2222',
      SCRAPECREATOR_API_KEY_2: 'sc_singular_3333',
      SC_API_KEY_1: 'sc_short_alias_4444',
      SCRAPECREATORS_API_KEYS: '["sc_json_5555", "sc_json_6666"]',
      // Config vars MUST remain excluded
      SCRAPECREATORS_MAX_RETRIES: '5',
      SCRAPECREATORS_RATE_LIMIT: '100',
      SCRAPECREATORS_API_URL: 'https://api.scrapecreators.com',
      SCRAPECREATORS_KEY_HEADER: 'x-api-key',
      SCRAPECREATORS_KEY_TIMEOUT_MS: '35000',
    };

    const keys = discoverKeysFromEnv(env);
    assert.deepEqual(
      keys.map((k) => k.maskedKey).sort(),
      ['****1111', '****2222', '****3333', '****4444', '****5555', '****6666']
    );
  });

  it('permanently remembers working keys & dead keys across server restarts via SHA-256 hashes (zero raw secrets on disk) and deletes dead keys from Doppler', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-key-memory-'));
    const memoryFilePath = path.join(tmpDir, 'key-memory.json');

    const rawDeadKey = 'sc_dead_old_secret_1111';
    const rawWorkingA = 'sc_working_funded_2222';
    const rawWorkingB = 'sc_working_funded_3333';
    const rawUnverified = 'sc_brand_new_unverified_4444';

    try {
      // === BOOT 1: Sync from Doppler with 1 dead key + 2 funded working keys ===
      const deletedInDoppler: string[] = [];
      const envBoot1: Record<string, string | undefined> = {
        SCRAPECREATORS_API_KEY: rawDeadKey,
        SCRAPECREATORS_API_KEY_2: rawWorkingA,
        SCRAPECREATORS_API_KEY_3: rawWorkingB,
        DOPPLER_TOKEN: 'dp.st.prd.persistTestToken',
      };
      const pool1 = new ScrapeCreatorsKeyPool(envBoot1, { memoryFilePath });

      const bootSync = await pool1.syncFromDoppler({
        force: true,
        verifyCredits: true,
        autoPruneDead: true,
        fetchImpl: async (input, init) => {
          const url = String(input);
          const method = (init?.method || 'GET').toUpperCase();
          if (url.startsWith('https://api.doppler.com/')) {
            if (method === 'DELETE') {
              deletedInDoppler.push(new URL(url).searchParams.get('name') || '');
              return jsonResponse({ success: true }, 200);
            }
            return jsonResponse(
              {
                DOPPLER_PROJECT: 'youtumax',
                DOPPLER_CONFIG: 'prd',
                SCRAPECREATORS_API_KEY: rawDeadKey,
                SCRAPECREATORS_API_KEY_2: rawWorkingA,
                SCRAPECREATORS_API_KEY_3: rawWorkingB,
              },
              200
            );
          }
          const key = new Headers(init?.headers).get('x-api-key');
          if (key === rawDeadKey) {
            return jsonResponse({ success: true, creditCount: 0 }, 200);
          }
          if (key === rawWorkingA) {
            return jsonResponse({ success: true, creditCount: 2500 }, 200);
          }
          return jsonResponse({ success: true, creditCount: 4000 }, 200);
        },
      });

      assert.equal(bootSync.prunedDeadCount, 1);
      assert.equal(bootSync.dopplerDeletedCount, 1);
      assert.deepEqual(deletedInDoppler, ['SCRAPECREATORS_API_KEY']);
      assert.equal(bootSync.summary.activeKeys, 2);
      assert.equal(bootSync.summary.verifiedWorkingKeys, 2);
      assert.equal(bootSync.summary.dopplerSync.project, 'youtumax');
      assert.equal(bootSync.summary.dopplerSync.config, 'prd');

      // Rotate across both working keys cleanly
      const rotatedKeys: string[] = [];
      for (let i = 0; i < 4; i++) {
        const res = await pool1.fetch('/v1/instagram/reels/search?query=film', {
          fetchImpl: async (_input, init) => {
            rotatedKeys.push(new Headers(init?.headers).get('x-api-key') || '');
            return jsonResponse({ items: [{ code: `r${i}` }] }, 200);
          },
        });
        assert.equal(res.status, 200);
      }
      assert.deepEqual(rotatedKeys, [rawWorkingA, rawWorkingB, rawWorkingA, rawWorkingB]);

      // Verify persisted memory file contains ZERO raw secrets (only SHA-256 hashes + masked tails)
      const persistedRawText = fs.readFileSync(memoryFilePath, 'utf8');
      assert.ok(!persistedRawText.includes(rawDeadKey), 'Dead raw key MUST NOT exist on disk');
      assert.ok(!persistedRawText.includes(rawWorkingA), 'Working raw key A MUST NOT exist on disk');
      assert.ok(!persistedRawText.includes(rawWorkingB), 'Working raw key B MUST NOT exist on disk');
      assert.ok(persistedRawText.includes(hashScrapeCreatorsKey(rawWorkingA)));
      assert.ok(persistedRawText.includes(hashScrapeCreatorsKey(rawWorkingB)));
      assert.ok(persistedRawText.includes(hashScrapeCreatorsKey(rawDeadKey)));

      // === BOOT 2 (Simulated Server Restart): Stale env still contains dead key + unverified key ahead of working keys ===
      const envBoot2: Record<string, string | undefined> = {
        SCRAPECREATORS_API_KEY: rawDeadKey, // stale dead key MUST stay permanently tombstoned!
        SCRAPECREATORS_API_KEY_1: rawUnverified, // unverified key
        SCRAPECREATORS_API_KEY_2: rawWorkingA, // remembered working
        SCRAPECREATORS_API_KEY_3: rawWorkingB, // remembered working
        DOPPLER_TOKEN: 'dp.st.prd.persistTestToken',
      };
      const pool2 = new ScrapeCreatorsKeyPool(envBoot2, { memoryFilePath });

      const boot2Summary = pool2.getSummary();
      assert.equal(boot2Summary.totalKeys, 3, 'Dead key must remain permanently skipped across restart');
      assert.equal(boot2Summary.verifiedWorkingKeys, 2);
      // Remembered working keys must be prioritized FIRST ahead of unverified keys
      assert.deepEqual(
        boot2Summary.keys.map((k) => [k.maskedKey, k.verifiedWorking, k.remainingCredits]),
        [
          ['****2222', true, 2500],
          ['****3333', true, 4000],
          ['****4444', false, null],
        ]
      );

      // Now working key A suddenly hits 402 mid-flight -> evicted, permanently flipped to dead, deleted from Doppler,
      // and request seamlessly succeeds on working key B!
      const boot2Deleted: string[] = [];
      const failoverRes = await pool2.fetch('/v1/instagram/user/reels?handle=director', {
        fetchImpl: async (input, init) => {
          const url = String(input);
          if (url.startsWith('https://api.doppler.com/') && (init?.method || 'GET').toUpperCase() === 'DELETE') {
            boot2Deleted.push(new URL(url).searchParams.get('name') || '');
            return jsonResponse({ success: true }, 200);
          }
          const key = new Headers(init?.headers).get('x-api-key');
          if (key === rawWorkingA) {
            return jsonResponse({ message: 'Out of credits' }, 402);
          }
          return jsonResponse({ items: [{ code: 'KeyBSavedIt' }] }, 200);
        },
      });
      await pool2.waitForPendingPrunes();
      assert.equal(failoverRes.status, 200);
      assert.deepEqual(boot2Deleted, ['SCRAPECREATORS_API_KEY_2']);

      // === BOOT 3: Verify key A stays permanently dead across another restart even if env still had it ===
      const pool3 = new ScrapeCreatorsKeyPool(
        {
          SCRAPECREATORS_API_KEY_2: rawWorkingA,
          SCRAPECREATORS_API_KEY_3: rawWorkingB,
        },
        { memoryFilePath }
      );
      const boot3Summary = pool3.getSummary();
      assert.equal(boot3Summary.totalKeys, 1);
      assert.equal(boot3Summary.keys[0]?.maskedKey, '****3333');
      assert.equal(boot3Summary.keys[0]?.verifiedWorking, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});





