import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  alignSupabaseEnvAliases,
  buildDopplerDownloadUrl,
  deleteDopplerSecret,
  isAllowedScrapeCreatorsVarName,
  loadDopplerSecrets,
  parseAndApplyDotEnvFile,
  refreshDopplerSecrets,
  updateDopplerSecret,
} from './loadDoppler.ts';

test('loadDopplerSecrets returns skipped when DOPPLER_TOKEN is absent', async () => {
  const env: Record<string, string | undefined> = {};
  let called = false;
  const res = await loadDopplerSecrets({
    env,
    dotEnvPath: null,
    silent: true,
    fetchFn: (async () => {
      called = true;
      throw new Error('should not fetch');
    }) as typeof fetch,
  });

  assert.deepEqual(res, { status: 'skipped', loadedCount: 0 });
  assert.equal(called, false);
});

test('loadDopplerSecrets hydrates missing keys from Doppler, skips metadata, preserves overrides, and aligns Supabase aliases', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doppler-test-'));
  const dotEnvFile = path.join(tmpDir, '.env');
  fs.writeFileSync(
    dotEnvFile,
    'DOPPLER_TOKEN=fake_local_token_123\nGEMINI_API_KEY="from_dotenv_should_not_override"\n',
    'utf8'
  );

  try {
    const env: Record<string, string | undefined> = {
      GEMINI_API_KEY: 'explicit_ai_studio_override',
    };

    let capturedAuthHeader = '';
    let capturedUrl = '';
    const res = await loadDopplerSecrets({
      env,
      dotEnvPath: dotEnvFile,
      silent: true,
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        const headers = new Headers(init?.headers);
        capturedAuthHeader = headers.get('Authorization') || '';
        return new Response(
          JSON.stringify({
            DOPPLER_PROJECT: 'youtumax',
            DOPPLER_ENVIRONMENT: 'dev',
            DOPPLER_CONFIG: 'dev',
            GEMINI_API_KEY: 'doppler_gemini_should_not_override',
            SCRAPECREATORS_API_KEY: 'sc_live_test_key',
            SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_from_doppler',
            SUPABASE_PUBLISHABLE_KEY: 'sb_pub_from_doppler',
            R2_UPLOAD_WORKER_URL: 'https://worker.example.com',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.equal(
      capturedUrl,
      'https://api.doppler.com/v3/configs/config/secrets/download?format=json'
    );
    assert.equal(capturedAuthHeader, 'Bearer fake_local_token_123');
    assert.deepEqual(res, { status: 'loaded', loadedCount: 4 });
    assert.equal(env.GEMINI_API_KEY, 'explicit_ai_studio_override');
    assert.equal(env.DOPPLER_PROJECT, undefined);
    assert.equal(env.DOPPLER_ENVIRONMENT, undefined);
    assert.equal(env.DOPPLER_CONFIG, undefined);
    assert.equal(env.SCRAPECREATORS_API_KEY, 'sc_live_test_key');
    assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, 'sb_secret_from_doppler');
    assert.equal(env.SUPABASE_SECRET_KEY, 'sb_secret_from_doppler');
    assert.equal(env.SUPABASE_PUBLISHABLE_KEY, 'sb_pub_from_doppler');
    assert.equal(env.SUPABASE_ANON_KEY, 'sb_pub_from_doppler');
    assert.equal(env.R2_UPLOAD_WORKER_URL, 'https://worker.example.com');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alignSupabaseEnvAliases aligns both directions cleanly', () => {
  const envA: Record<string, string | undefined> = {
    SUPABASE_SECRET_KEY: 'sec_1',
    SUPABASE_ANON_KEY: 'anon_1',
  };
  alignSupabaseEnvAliases(envA);
  assert.equal(envA.SUPABASE_SERVICE_ROLE_KEY, 'sec_1');
  assert.equal(envA.SUPABASE_PUBLISHABLE_KEY, 'anon_1');
});

test('loadDopplerSecrets handles HTTP failure and network errors safely without crashing', async () => {
  const env1: Record<string, string | undefined> = {
    DOPPLER_TOKEN: 'fake_token_err',
  };
  const resHttp = await loadDopplerSecrets({
    env: env1,
    dotEnvPath: null,
    silent: true,
    fetchFn: (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch,
  });
  assert.deepEqual(resHttp, { status: 'error', loadedCount: 0 });

  const env2: Record<string, string | undefined> = {
    DOPPLER_TOKEN: 'fake_token_timeout',
  };
  const resNet = await loadDopplerSecrets({
    env: env2,
    dotEnvPath: null,
    silent: true,
    fetchFn: (async () => {
      throw new Error('Request timed out');
    }) as typeof fetch,
  });
  assert.deepEqual(resNet, { status: 'error', loadedCount: 0 });
});

test('parseAndApplyDotEnvFile fills only missing keys and preserves quotes cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dotenv-parse-'));
  const dotEnvFile = path.join(tmpDir, '.env');
  fs.writeFileSync(
    dotEnvFile,
    '# comment\nEXISTING=new_val\nNEW_VAR="hello"\nSINGLE_VAR=\'world\'\n',
    'utf8'
  );
  try {
    const env: Record<string, string | undefined> = { EXISTING: 'keep_me' };
    const count = parseAndApplyDotEnvFile(dotEnvFile, env);
    assert.equal(count, 2);
    assert.equal(env.EXISTING, 'keep_me');
    assert.equal(env.NEW_VAR, 'hello');
    assert.equal(env.SINGLE_VAR, 'world');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('testR2WriteHealth retries with Doppler secret on HTTP 401 and self-heals runtime env', async () => {
  const { testR2WriteHealth } = await import('../src/services/r2Media.ts');
  const prevUrl = process.env.R2_UPLOAD_WORKER_URL;
  const prevSecret = process.env.R2_UPLOAD_SECRET;
  const prevToken = process.env.DOPPLER_TOKEN;

  try {
    process.env.DOPPLER_TOKEN = 'fake_r2_recovery_token';
    process.env.R2_UPLOAD_WORKER_URL = 'https://worker.example.com';
    process.env.R2_UPLOAD_SECRET = 'stale_container_secret';

    await loadDopplerSecrets({
      dotEnvPath: null,
      silent: true,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            R2_UPLOAD_WORKER_URL: 'https://worker.example.com',
            R2_UPLOAD_SECRET: 'fresh_doppler_secret',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });

    // Boot preserves existing process.env override without clobbering
    assert.equal(process.env.R2_UPLOAD_SECRET, 'stale_container_secret');

    const sentSecrets: string[] = [];
    const health = await testR2WriteHealth({
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        const secret = headers.get('x-upload-secret') || '';
        sentSecrets.push(secret);
        if (secret === 'fresh_doppler_secret') {
          return new Response('ok', { status: 200 });
        }
        return new Response('Unauthorized', { status: 401 });
      }) as typeof fetch,
    });

    assert.equal(health.r2Ok, true);
    assert.deepEqual(sentSecrets, ['stale_container_secret', 'fresh_doppler_secret']);
    assert.equal(process.env.R2_UPLOAD_SECRET, 'fresh_doppler_secret');
  } finally {
    if (prevUrl === undefined) delete process.env.R2_UPLOAD_WORKER_URL;
    else process.env.R2_UPLOAD_WORKER_URL = prevUrl;
    if (prevSecret === undefined) delete process.env.R2_UPLOAD_SECRET;
    else process.env.R2_UPLOAD_SECRET = prevSecret;
    if (prevToken === undefined) delete process.env.DOPPLER_TOKEN;
    else process.env.DOPPLER_TOKEN = prevToken;
  }
});

test('loadDopplerSecrets replaces MY_GEMINI_API_KEY placeholder with real Doppler secret', async () => {
  const env: Record<string, string | undefined> = {
    DOPPLER_TOKEN: 'fake_placeholder_test_token',
    GEMINI_API_KEY: 'MY_GEMINI_API_KEY',
  };
  const res = await loadDopplerSecrets({
    env,
    dotEnvPath: null,
    silent: true,
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          GEMINI_API_KEY: 'AIzaSyRealKeyFromDoppler123456',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
  });

  assert.deepEqual(res, { status: 'loaded', loadedCount: 1 });
  assert.equal(env.GEMINI_API_KEY, 'AIzaSyRealKeyFromDoppler123456');
});

test('buildDopplerDownloadUrl omits project/config unless both DOPPLER_PROJECT and DOPPLER_CONFIG are non-empty', () => {
  assert.equal(
    buildDopplerDownloadUrl({}),
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json'
  );
  assert.equal(
    buildDopplerDownloadUrl({ DOPPLER_PROJECT: 'youtumax' }),
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json'
  );
  assert.equal(
    buildDopplerDownloadUrl({ DOPPLER_CONFIG: 'prd' }),
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json'
  );
  assert.equal(
    buildDopplerDownloadUrl({ DOPPLER_PROJECT: 'youtumax', DOPPLER_CONFIG: 'prd' }),
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json&project=youtumax&config=prd'
  );
});

test('loadDopplerSecrets strips outer quotes and replaces VALUE / ${{...}} placeholders cleanly', async () => {
  const env: Record<string, string | undefined> = {
    DOPPLER_TOKEN: 'fake_placeholder_variants_token',
    SCRAPECREATORS_API_KEY_1: 'VALUE',
    SCRAPECREATORS_API_KEY_2: 'VALUE or ${{REF}}',
    SCRAPECREATORS_API_KEY_3: '${SCRAPE_REF}',
    SCRAPECREATORS_API_KEY_4: '${{SCRAPE_REF_2}}',
  };

  const res = await loadDopplerSecrets({
    env,
    dotEnvPath: null,
    silent: true,
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          SCRAPECREATORS_API_KEY_1: '"sc_unquoted_1111"',
          SCRAPECREATORS_API_KEY_2: "'sc_unquoted_2222'",
          SCRAPECREATORS_API_KEY_3: 'VALUE',
          SCRAPECREATORS_API_KEY_4: 'sc_real_4444',
          SCRAPECREATORS_API_KEY_5: 'REPLACE_ME',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
  });

  assert.deepEqual(res, { status: 'loaded', loadedCount: 3 });
  assert.equal(env.SCRAPECREATORS_API_KEY_1, 'sc_unquoted_1111');
  assert.equal(env.SCRAPECREATORS_API_KEY_2, 'sc_unquoted_2222');
  assert.equal(env.SCRAPECREATORS_API_KEY_3, '${SCRAPE_REF}');
  assert.equal(env.SCRAPECREATORS_API_KEY_4, 'sc_real_4444');
  assert.equal(env.SCRAPECREATORS_API_KEY_5, undefined);
});

test('dp.st.* Service Token calls /v3/configs/config/secrets/download WITHOUT project/config even if DOPPLER_PROJECT/CONFIG are set', async () => {
  const env: Record<string, string | undefined> = {
    DOPPLER_TOKEN: '  "dp.st.prd.serviceTokenAbc123"  ',
    DOPPLER_PROJECT: '"youtumax"',
    DOPPLER_CONFIG: ' prd ',
  };

  let capturedUrl = '';
  let capturedAuth = '';
  const res = await refreshDopplerSecrets({
    env,
    silent: true,
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedAuth = new Headers(init?.headers).get('Authorization') || '';
      return new Response(
        JSON.stringify({
          SCRAPECREATORS_API_KEY: 'sc_key_one_1111',
          SCRAPECREATORS_API_KEY_2: 'sc_key_two_2222',
          SCRAPECREATORS_API_KEYS: 'sc_key_three_3333,sc_key_four_4444',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
  });

  assert.equal(
    capturedUrl,
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json'
  );
  assert.equal(capturedAuth, 'Bearer dp.st.prd.serviceTokenAbc123');
  assert.equal(res.status, 'loaded');
  assert.equal(res.secrets.SCRAPECREATORS_API_KEY, 'sc_key_one_1111');
  assert.equal(res.secrets.SCRAPECREATORS_API_KEY_2, 'sc_key_two_2222');
  assert.equal(res.secrets.SCRAPECREATORS_API_KEYS, 'sc_key_three_3333,sc_key_four_4444');
});

test('dp.sa.* / dp.pt.* / dp.ct.* tokens pass project & config when configured and return actionable error when missing', async () => {
  let fetchedWhenMissing = false;
  const missingRes = await refreshDopplerSecrets({
    env: {
      DOPPLER_TOKEN: 'dp.sa.serviceAccountToken123',
      DOPPLER_PROJECT: 'youtumax',
    },
    silent: true,
    fetchFn: (async () => {
      fetchedWhenMissing = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });

  assert.equal(fetchedWhenMissing, false);
  assert.equal(missingRes.status, 'error');
  assert.equal(
    missingRes.error,
    'Personal/Service Account Doppler token requires DOPPLER_PROJECT and DOPPLER_CONFIG (or use a dp.st.* Service Token)'
  );

  let capturedUrl = '';
  const configuredRes = await refreshDopplerSecrets({
    env: {
      DOPPLER_API_TOKEN: "'dp.pt.personalToken999'",
      DOPPLER_PROJECT: '"youtumax"',
      DOPPLER_CONFIG: '"prd"',
    },
    silent: true,
    fetchFn: (async (url: string | URL | Request) => {
      capturedUrl = String(url);
      return new Response(JSON.stringify({ SCRAPECREATORS_API_KEY: 'sc_pt_1111' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.equal(
    capturedUrl,
    'https://api.doppler.com/v3/configs/config/secrets/download?format=json&project=youtumax&config=prd'
  );
  assert.equal(configuredRes.status, 'loaded');
  assert.equal(configuredRes.secrets.SCRAPECREATORS_API_KEY, 'sc_pt_1111');
});

test('non-2xx Doppler responses extract data.messages cleanly without leaking token values', async () => {
  const secretToken = 'dp.st.prd.neverLeakThisToken999';
  const res = await refreshDopplerSecrets({
    env: { DOPPLER_TOKEN: secretToken },
    silent: true,
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          messages: [
            `Missing required parameter: project for token ${secretToken}`,
            'Invalid config scope',
          ],
          success: false,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
  });

  assert.equal(res.status, 'error');
  assert.ok(res.error?.startsWith('Doppler HTTP 400:'));
  assert.ok(res.error?.includes('Missing required parameter: project'));
  assert.ok(res.error?.includes('Invalid config scope'));
  assert.ok(!res.error?.includes(secretToken), 'Doppler token must NEVER leak in error message');
});

test('isAllowedScrapeCreatorsVarName enforces strict allowlist for Doppler secret mutations', () => {
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEY'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEY_1'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEY_NEW'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEY_MAX'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEY_EMAIL1'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATOR_API_KEY_2'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_TOKEN_2'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPE_API_KEY_2'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SC_API_KEY_2'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_KEYS'), true);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPE_CREATORS_KEY_3'), true);

  assert.equal(isAllowedScrapeCreatorsVarName('SUPABASE_SERVICE_ROLE_KEY'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('DOPPLER_TOKEN'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('GEMINI_API_KEY'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_API_URL'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_KEY_HEADER'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_KEY_TIMEOUT_MS'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_MAX_RETRIES'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('SCRAPECREATORS_RATE_LIMIT'), false);
  assert.equal(isAllowedScrapeCreatorsVarName('VITE_SCRAPECREATORS_API_KEY'), false);
});

test('deleteDopplerSecret & updateDopplerSecret honor allowlist, token scopes, 404 idempotency, and 403 read-only tokens', async () => {
  let called = false;
  const blockedDelete = await deleteDopplerSecret({
    name: 'SUPABASE_SERVICE_ROLE_KEY',
    env: { DOPPLER_TOKEN: 'dp.st.prd.token123' },
    silent: true,
    fetchFn: (async () => {
      called = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(blockedDelete.ok, false);
  assert.equal(blockedDelete.blocked, true);
  assert.equal(called, false);

  // dp.st.* omits project/config; 404 is treated as cleanly deleted
  let capturedDeleteUrl = '';
  const notFoundRes = await deleteDopplerSecret({
    name: 'SCRAPECREATORS_API_KEY_9',
    env: {
      DOPPLER_TOKEN: 'dp.st.prd.serviceToken123',
      DOPPLER_PROJECT: 'youtumax',
      DOPPLER_CONFIG: 'prd',
    },
    silent: true,
    fetchFn: (async (url: string | URL | Request) => {
      capturedDeleteUrl = String(url);
      return new Response(JSON.stringify({ messages: ['Not found'] }), { status: 404 });
    }) as typeof fetch,
  });
  assert.equal(
    capturedDeleteUrl,
    'https://api.doppler.com/v3/configs/config/secret?name=SCRAPECREATORS_API_KEY_9'
  );
  assert.equal(notFoundRes.ok, true);
  assert.equal(notFoundRes.deleted, true);
  assert.equal(notFoundRes.alreadyMissing, true);

  // dp.sa.* includes project & config in POST update payload and handles 403 readOnly cleanly
  let capturedUpdateBody: Record<string, unknown> = {};
  const roRes = await updateDopplerSecret({
    name: 'SCRAPECREATORS_API_KEYS',
    value: 'good_key_2',
    env: {
      DOPPLER_TOKEN: 'dp.sa.serviceAccount123',
      DOPPLER_PROJECT: 'youtumax',
      DOPPLER_CONFIG: 'prd',
    },
    silent: true,
    fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedUpdateBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ messages: ['Forbidden: read-only'] }), { status: 403 });
    }) as typeof fetch,
  });
  assert.deepEqual(capturedUpdateBody, {
    secrets: { SCRAPECREATORS_API_KEYS: 'good_key_2' },
    project: 'youtumax',
    config: 'prd',
  });
  assert.equal(roRes.ok, false);
  assert.equal(roRes.readOnly, true);
  assert.equal(roRes.status, 403);
});

