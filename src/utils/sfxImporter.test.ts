import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import JSZip from 'jszip';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AUTO_BOOTSTRAP_PACK_ORDER,
  buildSfxZipBuffer,
  cleanSfxTitle,
  createAdminSfxRouter,
  createSfxImportJob,
  createSfxRouter,
  CURATED_CC0_SFX_PACKS,
  encodePcm16MonoWav,
  encodePcm16Wav,
  extractSfxCuesFromText,
  generateStarterWavBuffer,
  getSfxImportJob,
  getSfxStorageReadiness,
  hasValidAudioMagicBytes,
  inferSfxCategory,
  ingestSingleAudioEntry,
  inspectAndPrepareAudioBuffer,
  inspectAudioBuffer,
  invalidateSfxCatalogCache,
  isValidSfxAudioPath,
  matchesZipPathPrefix,
  matchSfxForCues,
  maybeAutoBootstrapSfxVault,
  normalizeGitHubOrZipUrlCandidates,
  normalizeSfxPublicAudioUrl,
  parseWavDurationMs,
  readSfxAudioObject,
  resetSfxImportJobsForTests,
  resolveSfxAudioMimeType,
  runZipImportJob,
  sanitizeSfxErrorMessage,
  sanitizeSfxZipPackFileName,
  seedStarterSfxPack,
  SFX_CATEGORIES,
  SFX_CONSECUTIVE_FAIL_FAST_LIMIT,
  SFX_MATCH_MAX_CUES,
  SFX_MATCH_MAX_EXPLICIT_CUES,
  SFX_MATCH_MAX_TEXT_CHARS,
  SFX_UPLOAD_CONCURRENCY,
  SFX_ZIP_MAX_FILES,
  SfxZipValidationError,
  STARTER_SFX_SPECS,
  startImportAllMissingPacks,
  testSfxConnections,
  uploadSfxBufferToR2,
  upsertSfxCatalogRow,
  validateSfxImportUrl,
} from '../../server/sfxService.ts';
import { setSupabaseTokenVerifierForTests } from '../lib/supabaseAdmin.ts';

function buildToneSamples(length: number, amplitude = 0.75, sampleRate = 44100, freq = 440): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate) * amplitude;
  }
  return out;
}

// Minimal valid ZIP builder (store method = 0, no compression) for pure Node tests
function buildStoredZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function createInMemorySfxSupabaseMock() {
  const rows: Array<Record<string, unknown>> = [];
  let seq = 1;

  const client = {
    from(table: string) {
      assert.equal(table, 'sfx_library');
      let filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let action: 'select' | 'insert' | 'update' = 'select';
      let payload: Record<string, unknown> | null = null;
      let maxRows = 5000;

      const execute = (singleMode: 'none' | 'maybe' | 'single') => {
        if (action === 'insert' && payload) {
          const inserted = {
            id: `sfx_${seq++}`,
            created_at: new Date().toISOString(),
            ...payload,
          };
          rows.push(inserted);
          return { data: singleMode === 'none' ? [inserted] : inserted, error: null };
        }
        const matched = rows.filter((r) => filters.every((fn) => fn(r)));
        if (action === 'update' && payload) {
          for (const m of matched) {
            Object.assign(m, payload);
          }
          const first = matched[0] ?? null;
          return { data: singleMode === 'none' ? matched : first, error: null };
        }
        const sliced = matched.slice(0, maxRows);
        if (singleMode === 'maybe') {
          return { data: sliced[0] ?? null, error: null };
        }
        if (singleMode === 'single') {
          return sliced[0]
            ? { data: sliced[0], error: null }
            : { data: null, error: { message: 'Row not found' } };
        }
        return { data: sliced, count: matched.length, error: null };
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        insert(p: Record<string, unknown>) {
          action = 'insert';
          payload = p;
          return builder;
        },
        update(p: Record<string, unknown>) {
          action = 'update';
          payload = p;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          const allowed = new Set(vals);
          filters.push((r) => allowed.has(r[col]));
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          maxRows = n;
          return builder;
        },
        range(from: number, to: number) {
          maxRows = to - from + 1;
          return builder;
        },
        maybeSingle: async () => execute('maybe'),
        single: async () => execute('single'),
        then: (resolve: (v: unknown) => void) => resolve(execute('none')),
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  return { client, rows };
}

test('SFX metadata helpers infer all categories, clean titles, reject macOS junk, and parse WAV duration', () => {
  assert.equal(SFX_CATEGORIES.length, 10);
  assert.equal(CURATED_CC0_SFX_PACKS.length, 5);

  assert.equal(inferSfxCategory('packs/whooshes/fast_air_whoosh.wav', 'fast_air_whoosh.wav'), 'whooshes');
  assert.equal(inferSfxCategory('hits/sub_drop_slam.mp3', 'sub_drop_slam.mp3'), 'impacts');
  assert.equal(inferSfxCategory('fx/tension_riser_01.wav', 'tension_riser_01.wav'), 'risers');
  assert.equal(inferSfxCategory('ui/pop_click.ogg', 'pop_click.ogg'), 'ui_clicks');
  assert.equal(inferSfxCategory('foley/camera_shutter.wav', 'camera_shutter.wav'), 'foley');
  assert.equal(inferSfxCategory('analog/tape_glitch.wav', 'tape_glitch.wav'), 'glitches');
  assert.equal(inferSfxCategory('beds/soft_rain_room.wav', 'soft_rain_room.wav'), 'ambience');
  assert.equal(inferSfxCategory('trailer/cinematic_swell.wav', 'cinematic_swell.wav'), 'cinematic');
  assert.equal(inferSfxCategory('chimes/bright_bell.wav', 'bright_bell.wav'), 'accents');
  assert.equal(inferSfxCategory('cuts/scratch_transition.wav', 'scratch_transition.wav'), 'transitions');
  assert.equal(inferSfxCategory('misc/unknown.wav', 'unknown.wav', 'impacts'), 'impacts');

  assert.equal(cleanSfxTitle('fast_whip-whoosh_01.wav'), 'Fast Whip Whoosh 01');
  assert.equal(isValidSfxAudioPath('pack/whoosh.wav'), true);
  assert.equal(isValidSfxAudioPath('__MACOSX/pack/._whoosh.wav'), false);
  assert.equal(isValidSfxAudioPath('pack/.hidden.mp3'), false);
  assert.equal(isValidSfxAudioPath('pack/README.md'), false);

  assert.equal(matchesZipPathPrefix('jinglescript-main/samples/sfx/door_open.wav', 'samples/sfx'), true);
  assert.equal(matchesZipPathPrefix('jinglescript-main/docs/readme.wav', 'samples/sfx'), false);

  const halfSecWav = encodePcm16MonoWav(new Float32Array(22050), 44100);
  assert.equal(parseWavDurationMs(halfSecWav), 500);
});

test('SSRF URL validator allows public HTTPS URLs, normalizes GitHub repos, and blocks private/HTTP URLs', async () => {
  assert.deepEqual(normalizeGitHubOrZipUrlCandidates('https://github.com/wyzowl/sfx-kit'), [
    'https://github.com/wyzowl/sfx-kit/archive/refs/heads/main.zip',
    'https://github.com/wyzowl/sfx-kit/archive/refs/heads/master.zip',
  ]);

  const publicLookup = async () => [{ address: '140.82.121.4', family: 4 }];
  const okRes = await validateSfxImportUrl('https://github.com/wyzowl/sfx-kit', { dnsLookup: publicLookup });
  assert.equal(okRes.valid, true);

  // Reject non-HTTPS
  const httpRes = await validateSfxImportUrl('http://github.com/wyzowl/sfx-kit', { dnsLookup: publicLookup });
  assert.equal(httpRes.valid, false);

  // Reject localhost & cloud metadata & RFC1918 IPs
  for (const blocked of [
    'https://localhost/pack.zip',
    'https://127.0.0.1/pack.zip',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/pack.zip',
    'https://192.168.1.10/pack.zip',
    'https://[::1]/pack.zip',
  ]) {
    const res = await validateSfxImportUrl(blocked, { dnsLookup: publicLookup });
    assert.equal(res.valid, false, `Expected ${blocked} to be blocked`);
  }

  // Reject domain that resolves via DNS to private IP
  const rebindRes = await validateSfxImportUrl('https://evil.example/pack.zip', {
    dnsLookup: async () => [{ address: '10.20.30.40', family: 4 }],
  });
  assert.equal(rebindRes.valid, false);
});

test('ingestSingleAudioEntry skips duplicates on safe resume without re-uploading to R2', async () => {
  const mockDb = createInMemorySfxSupabaseMock();
  let r2UploadCalls = 0;
  const mockUpload = async (p: { r2Key: string }) => {
    r2UploadCalls += 1;
    return {
      ok: true,
      r2Key: p.r2Key,
      publicUrl: `https://pub.example.r2.dev/${p.r2Key}`,
      mode: 'worker' as const,
      error: null,
    };
  };

  const wavBuf = encodePcm16MonoWav(buildToneSamples(4410), 44100);

  const first = await ingestSingleAudioEntry({
    buffer: wavBuf,
    relativePath: 'whooshes/fast_whoosh.wav',
    fileName: 'fast_whoosh.wav',
    sourceSlug: 'test-pack',
    sourceName: 'Test Pack',
    licenseType: 'cc0',
    supabaseClient: mockDb.client,
    uploadToR2Fn: mockUpload,
  });
  assert.equal(first.status, 'uploaded');
  assert.equal(r2UploadCalls, 1);
  assert.equal(mockDb.rows.length, 1);
  assert.equal(mockDb.rows[0].public_url, `https://pub.example.r2.dev/${first.r2Key}`);
  assert.equal(mockDb.rows[0].file_format, 'wav');
  assert.equal('audio_url' in mockDb.rows[0], false);
  assert.equal('file_ext' in mockDb.rows[0], false);
  assert.equal('mime_type' in mockDb.rows[0], false);
  assert.equal('search_tsv' in mockDb.rows[0], false);

  // Second run without overwrite skips cleanly
  const second = await ingestSingleAudioEntry({
    buffer: wavBuf,
    relativePath: 'whooshes/fast_whoosh.wav',
    fileName: 'fast_whoosh.wav',
    sourceSlug: 'test-pack',
    sourceName: 'Test Pack',
    licenseType: 'cc0',
    supabaseClient: mockDb.client,
    uploadToR2Fn: mockUpload,
  });
  assert.equal(second.status, 'skipped');
  assert.equal(second.reason, 'duplicate_exists');
  assert.equal(r2UploadCalls, 1);
  assert.equal(mockDb.rows.length, 1);
});

test('runZipImportJob extracts via streaming yauzl, applies pathPrefix, and ALWAYS deletes temp ZIP in finally', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const mockUpload = async (p: { r2Key: string }) => ({
    ok: true,
    r2Key: p.r2Key,
    publicUrl: `https://pub.example.r2.dev/${p.r2Key}`,
    mode: 'worker' as const,
    error: null,
  });

  const wavA = encodePcm16MonoWav(buildToneSamples(4410), 44100);
  const wavB = encodePcm16MonoWav(buildToneSamples(8820), 44100);

  const zipBuffer = buildStoredZipBuffer([
    { name: 'repo-main/samples/sfx/door_creak.wav', data: wavA },
    { name: 'repo-main/samples/sfx/ui_click.wav', data: wavB },
    { name: 'repo-main/other_folder/ignored_boom.wav', data: wavA },
    { name: '__MACOSX/repo-main/samples/sfx/._door_creak.wav', data: wavA },
    { name: 'repo-main/samples/sfx/README.txt', data: Buffer.from('cc0') },
  ]);

  const tempZipPath = path.join(os.tmpdir(), `test-sfx-pack-${Date.now()}.zip`);
  await fs.promises.writeFile(tempZipPath, zipBuffer);

  const job = createSfxImportJob({
    label: 'Test Foley ZIP',
    sourceName: 'receptron/jinglescript',
    licenseType: 'cc0',
  });

  const done = await runZipImportJob({
    jobId: job.id,
    zipPath: tempZipPath,
    sourceSlug: 'jinglescript-foley',
    sourceName: 'receptron/jinglescript',
    licenseType: 'cc0',
    pathPrefix: 'samples/sfx',
    supabaseClient: mockDb.client,
    uploadToR2Fn: mockUpload,
  });

  assert.equal(done.status, 'completed');
  assert.equal(done.totalFiles, 2);
  assert.equal(done.processedFiles, 2);
  assert.equal(done.uploadedCount, 2);
  assert.equal(done.failedCount, 0);
  assert.equal(mockDb.rows.length, 2);

  // Confirm temp ZIP was deleted in finally block
  assert.equal(fs.existsSync(tempZipPath), false);
});

test('seedStarterSfxPack uploads all 24 starter WAVs and skips all 24 on re-run', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const mockUpload = async (p: { r2Key: string }) => ({
    ok: true,
    r2Key: p.r2Key,
    publicUrl: `https://pub.example.r2.dev/${p.r2Key}`,
    mode: 'worker' as const,
    error: null,
  });

  const waitForDone = async (jobId: string) => {
    for (let i = 0; i < 100; i++) {
      const j = getSfxImportJob(jobId);
      if (j && (j.status === 'completed' || j.status === 'failed')) return j;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error('Starter seed job timed out');
  };

  const job1 = seedStarterSfxPack({ supabaseClient: mockDb.client, uploadToR2Fn: mockUpload });
  const done1 = await waitForDone(job1.id);
  assert.equal(done1.status, 'completed');
  assert.equal(done1.uploadedCount, 24);
  assert.equal(done1.skippedCount, 0);
  assert.equal(mockDb.rows.length, 24);

  const job2 = seedStarterSfxPack({ supabaseClient: mockDb.client, uploadToR2Fn: mockUpload });
  const done2 = await waitForDone(job2.id);
  assert.equal(done2.status, 'completed');
  assert.equal(done2.uploadedCount, 0);
  assert.equal(done2.skippedCount, 24);
  assert.equal(mockDb.rows.length, 24);
});

test('admin SFX routes enforce strict verified JWT admin checks (401/403/200), SSRF 400, and 409 single-active lock', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const app = express();
  app.use(express.json());
  app.use(
    '/api/admin/sfx',
    createAdminSfxRouter({
      supabaseClient: mockDb.client,
      dnsLookup: async () => [{ address: '140.82.121.4', family: 4 }],
    })
  );

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'admin-jwt') {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === 'user-jwt') {
      return {
        uid: 'uid-user',
        id: 'uid-user',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated -> 401
    const unauth = await fetch(`${baseUrl}/api/admin/sfx/presets`);
    assert.equal(unauth.status, 401);

    // 2. Non-admin -> 403
    const nonAdmin = await fetch(`${baseUrl}/api/admin/sfx/presets`, {
      headers: { Authorization: 'Bearer user-jwt' },
    });
    assert.equal(nonAdmin.status, 403);

    // 3. Verified admin -> 200 with all 5 curated presets
    const adminRes = await fetch(`${baseUrl}/api/admin/sfx/presets`, {
      headers: { Authorization: 'Bearer admin-jwt' },
    });
    assert.equal(adminRes.status, 200);
    const presetsBody = (await adminRes.json()) as { presets: unknown[] };
    assert.equal(presetsBody.presets.length, 5);

    // 4. SSRF blocked URL -> 400 immediately
    const ssrfRes = await fetch(`${baseUrl}/api/admin/sfx/import-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-jwt',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: 'https://169.254.169.254/latest/meta-data/',
        sourceName: 'Metadata Probe',
      }),
    });
    assert.equal(ssrfRes.status, 400);

    // 5. Active job lock -> HTTP 409 with active jobId
    const activeJob = createSfxImportJob({
      label: 'In-Progress Pack',
      sourceName: 'wyzowl/sfx-kit',
      licenseType: 'cc0',
      initialStatus: 'uploading',
    });
    const conflictRes = await fetch(`${baseUrl}/api/admin/sfx/import-preset`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer admin-jwt',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ presetId: 'wyzowl-sfx-kit' }),
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = (await conflictRes.json()) as { jobId: string };
    assert.equal(conflictBody.jobId, activeJob.id);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    resetSfxImportJobsForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('getSfxStorageReadiness reports missing env var NAMES only and never leaks secret values', async () => {
  const secretProbe = 'TOP_SECRET_R2_TOKEN_DO_NOT_LEAK_999';
  const missingRes = await getSfxStorageReadiness({
    env: {
      R2_UPLOAD_SECRET: secretProbe,
    } as unknown as NodeJS.ProcessEnv,
    supabaseClient: null,
    skipDbPing: true,
  });

  assert.equal(missingRes.ready, false);
  assert.ok(missingRes.missing.includes('SUPABASE_URL'));
  assert.ok(missingRes.missing.includes('SUPABASE_SECRET_KEY'));
  assert.ok(missingRes.missing.some((k) => k.includes('R2_')));
  assert.equal(JSON.stringify(missingRes).includes(secretProbe), false);

  const mockDb = createInMemorySfxSupabaseMock();
  const readyRes = await getSfxStorageReadiness({
    env: {
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
      R2_UPLOAD_SECRET: secretProbe,
      R2_PUBLIC_URL: 'https://pub.example.r2.dev',
    } as unknown as NodeJS.ProcessEnv,
    supabaseClient: mockDb.client,
  });
  assert.equal(readyRes.ready, true);
  assert.deepEqual(readyRes.missing, []);
});

test('startImportAllMissingPacks runs smallest-first, skips imported packs, isolates per-pack errors, and enforces active lock', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();

  // Pre-seed one already-imported pack so it must be skipped cleanly
  mockDb.rows.push({
    id: 'existing_1',
    source_name: 'code4fukui/sound-cc0',
    is_active: true,
    category: 'ui_clicks',
  });

  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  const executedOrder: string[] = [];

  const startRes = await startImportAllMissingPacks({
    includeStarter: true,
    triggeredBy: 'admin_manual',
    env: readyEnv,
    supabaseClient: mockDb.client,
    runPackOverrideFn: async (pack) => {
      executedOrder.push(pack.id);
      // Inject a fault in the middle pack to verify fault isolation
      if (pack.id === 'kenney-interface-sounds') {
        throw new Error('Simulated GitHub 503 upstream failure');
      }
      await new Promise((r) => setTimeout(r, 10));
    },
  });

  assert.equal(startRes.ok, true);
  assert.ok(startRes.jobId);
  assert.deepEqual(startRes.queuedPacks, [
    'youtumax-starter',
    ...AUTO_BOOTSTRAP_PACK_ORDER.filter((id) => id !== 'code4fukui-sound-cc0'),
  ]);

  // While running, a concurrent trigger must return the active jobId without starting a second batch
  const concurrent = await startImportAllMissingPacks({
    includeStarter: true,
    triggeredBy: 'admin_manual',
    env: readyEnv,
    supabaseClient: mockDb.client,
  });
  assert.equal(concurrent.ok, true);
  assert.equal(concurrent.alreadyActive, true);
  assert.equal(concurrent.jobId, startRes.jobId);

  // Wait for batch completion
  let finalJob = getSfxImportJob(startRes.jobId!);
  for (let i = 0; i < 100 && finalJob && finalJob.status !== 'completed' && finalJob.status !== 'failed'; i++) {
    await new Promise((r) => setTimeout(r, 15));
    finalJob = getSfxImportJob(startRes.jobId!);
  }

  assert.ok(finalJob);
  assert.equal(finalJob!.status, 'completed');
  assert.deepEqual(executedOrder, [
    'youtumax-starter',
    'kenney-interface-sounds',
    'jinglescript-foley',
    'wyzowl-sfx-kit',
    'soundza-soundkit',
  ]);
  assert.ok(finalJob!.batch);
  assert.equal(finalJob!.batch!.totalPacks, 5);
  assert.deepEqual(finalJob!.batch!.completedPacks, [
    'YouTuMax 24-Sound Starter Pack',
    'Everyday Foley (Doors, Footsteps, Page Turns, Applause)',
    'Video Editor Essentials (Whooshes, Hits, Risers, UI)',
    'Transitions, Hits, Risers & UI Clicks',
  ]);
  assert.equal(finalJob!.batch!.failedPacks.length, 1);
  assert.equal(
    finalJob!.batch!.failedPacks[0].label,
    'Kenney Interface & UI Sounds (Clicks, Pops, Ticks)'
  );
  assert.ok(finalJob!.batch!.failedPacks[0].error.includes('Simulated GitHub 503'));
  resetSfxImportJobsForTests();
});

test('maybeAutoBootstrapSfxVault skips on missing config or non-empty DB, and runs at most once when empty', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();

  // 1. Missing env -> skips safely without throwing
  const noConfig = await maybeAutoBootstrapSfxVault({
    env: {} as NodeJS.ProcessEnv,
    supabaseClient: null,
  });
  assert.equal(noConfig.triggered, false);
  assert.equal(noConfig.reason, 'storage_not_ready');

  // 2. Non-empty DB -> skips cleanly
  resetSfxImportJobsForTests();
  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  mockDb.rows.push({ id: 'sfx_1', source_name: 'YouTuMax Starter Pack', is_active: true });
  const populated = await maybeAutoBootstrapSfxVault({
    env: readyEnv,
    supabaseClient: mockDb.client,
  });
  assert.equal(populated.triggered, false);
  assert.equal(populated.reason, 'already_populated');

  // 3. Empty DB + ready env -> triggers once; second call is a no-op
  resetSfxImportJobsForTests();
  mockDb.rows.length = 0;
  const started = await maybeAutoBootstrapSfxVault({
    env: readyEnv,
    supabaseClient: mockDb.client,
    runPackOverrideFn: async () => {
      await new Promise((r) => setTimeout(r, 5));
    },
  });
  assert.equal(started.triggered, true);
  assert.equal(started.reason, 'started');
  assert.ok(started.jobId);

  const secondBootCall = await maybeAutoBootstrapSfxVault({
    env: readyEnv,
    supabaseClient: mockDb.client,
  });
  assert.equal(secondBootCall.triggered, false);
  assert.equal(secondBootCall.reason, 'already_attempted');

  // Drain background task cleanly before test ends
  for (let i = 0; i < 60; i++) {
    const j = getSfxImportJob(started.jobId!);
    if (j && (j.status === 'completed' || j.status === 'failed')) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  resetSfxImportJobsForTests();
});

test('POST /api/admin/sfx/import-all enforces admin auth and GET /api/sfx gates missingConfigKeys to admins only', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  const incompleteEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
  } as unknown as NodeJS.ProcessEnv;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/sfx-incomplete',
    createSfxRouter({
      supabaseClient: mockDb.client,
      env: incompleteEnv,
      enableLazyBootstrap: false,
    })
  );
  app.use(
    '/api/sfx-ready',
    createSfxRouter({
      supabaseClient: mockDb.client,
      env: readyEnv,
      enableLazyBootstrap: false,
    })
  );
  app.use(
    '/api/admin/sfx',
    createAdminSfxRouter({
      supabaseClient: mockDb.client,
      env: readyEnv,
      runPackOverrideFn: async () => {
        await new Promise((r) => setTimeout(r, 25));
      },
    })
  );

  const adminJwt = 'hdr.admin.sig';
  const userJwt = 'hdr.user.sig';

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === adminJwt) {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === userJwt) {
      return {
        uid: 'uid-user',
        id: 'uid-user',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated GET /api/sfx -> 401; non-admin verified user never receives missingConfigKeys
    const unauthCatalog = await fetch(`${baseUrl}/api/sfx-incomplete`);
    assert.equal(unauthCatalog.status, 401);

    const userIncomplete = await fetch(`${baseUrl}/api/sfx-incomplete`, {
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(userIncomplete.status, 200);
    const userBody = (await userIncomplete.json()) as Record<string, unknown>;
    assert.equal(userBody.storageReady, false);
    assert.equal('missingConfigKeys' in userBody, false);

    // 2. Verified admin GET /api/sfx DOES receive missingConfigKeys (names only)
    const adminIncomplete = await fetch(`${baseUrl}/api/sfx-incomplete`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(adminIncomplete.status, 200);
    const adminBody = (await adminIncomplete.json()) as {
      storageReady: boolean;
      missingConfigKeys?: string[];
    };
    assert.equal(adminBody.storageReady, false);
    assert.ok(Array.isArray(adminBody.missingConfigKeys) && adminBody.missingConfigKeys.length > 0);

    // 3. POST /api/admin/sfx/import-all enforces 401 and 403
    const unauthImportAll = await fetch(`${baseUrl}/api/admin/sfx/import-all`, { method: 'POST' });
    assert.equal(unauthImportAll.status, 401);

    const userImportAll = await fetch(`${baseUrl}/api/admin/sfx/import-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(userImportAll.status, 403);

    // 4. Verified admin POST /api/admin/sfx/import-all -> 202 and GET /api/sfx exposes active bootstrapStatus
    const adminImportAll = await fetch(`${baseUrl}/api/admin/sfx/import-all`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ includeStarter: true }),
    });
    assert.equal(adminImportAll.status, 202);
    const importAllBody = (await adminImportAll.json()) as { jobId: string; queuedPacks: string[] };
    assert.ok(importAllBody.jobId);
    assert.equal(importAllBody.queuedPacks.length, 6);

    // Regular (non-admin) user NEVER sees bootstrapStatus or error diagnostics
    const userLiveCatalog = await fetch(`${baseUrl}/api/sfx-ready`, {
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(userLiveCatalog.status, 200);
    const userLiveBody = (await userLiveCatalog.json()) as Record<string, unknown>;
    assert.equal(userLiveBody.storageReady, true);
    assert.equal('bootstrapStatus' in userLiveBody, false);

    // Verified admin DOES see live bootstrapStatus
    const adminLiveCatalog = await fetch(`${baseUrl}/api/sfx-ready`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(adminLiveCatalog.status, 200);
    const liveBody = (await adminLiveCatalog.json()) as {
      storageReady: boolean;
      bootstrapStatus: { active: boolean; jobId: string; batch?: { totalPacks: number } } | null;
    };
    assert.equal(liveBody.storageReady, true);
    assert.ok(liveBody.bootstrapStatus?.active);
    assert.equal(liveBody.bootstrapStatus?.jobId, importAllBody.jobId);
    assert.equal(liveBody.bootstrapStatus?.batch?.totalPacks, 6);

    // Wait for background task to drain
    for (let i = 0; i < 80; i++) {
      const j = getSfxImportJob(importAllBody.jobId);
      if (j && (j.status === 'completed' || j.status === 'failed')) break;
      await new Promise((r) => setTimeout(r, 15));
    }
  } finally {
    setSupabaseTokenVerifierForTests(null);
    resetSfxImportJobsForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('fail-fast circuit breaker halts batch after 3 consecutive failures at 0 uploaded and never downloads remaining packs', async () => {
  resetSfxImportJobsForTests();
  assert.equal(SFX_CONSECUTIVE_FAIL_FAST_LIMIT, 3);
  const mockDb = createInMemorySfxSupabaseMock();
  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  let zipFetchCalls = 0;
  let r2Attempts = 0;

  const startRes = await startImportAllMissingPacks({
    includeStarter: true,
    triggeredBy: 'auto_bootstrap',
    env: readyEnv,
    supabaseClient: mockDb.client,
    uploadToR2Fn: async (p) => {
      r2Attempts += 1;
      return {
        ok: false,
        r2Key: p.r2Key,
        publicUrl: null,
        mode: 'worker' as const,
        error: 'R2 Worker returned HTTP 403: Forbidden prefix sfx/',
      };
    },
    fetchImpl: (async () => {
      zipFetchCalls += 1;
      throw new Error('Should not have downloaded remaining packs after fail-fast');
    }) as unknown as typeof fetch,
  });

  assert.equal(startRes.ok, true);
  assert.ok(startRes.jobId);

  let finalJob = getSfxImportJob(startRes.jobId!);
  for (let i = 0; i < 100 && finalJob && finalJob.status !== 'completed' && finalJob.status !== 'failed'; i++) {
    await new Promise((r) => setTimeout(r, 15));
    finalJob = getSfxImportJob(startRes.jobId!);
  }

  assert.ok(finalJob);
  assert.equal(finalJob!.status, 'failed');
  assert.equal(finalJob!.uploadedCount, 0);
  assert.ok(finalJob!.failedCount >= SFX_CONSECUTIVE_FAIL_FAST_LIMIT);
  assert.ok(r2Attempts < 24, `Expected fail-fast well before 24 starter files, saw ${r2Attempts}`);
  assert.equal(zipFetchCalls, 0, 'Batch must stop immediately without downloading remaining packs');
  assert.ok(finalJob!.lastError?.startsWith('[R2]'), `Expected [R2] prefix, saw ${finalJob!.lastError}`);
  assert.ok(finalJob!.error?.includes('HTTP 403'));
  assert.ok(Array.isArray(finalJob!.sampleErrors) && finalJob!.sampleErrors.length >= 1);
  resetSfxImportJobsForTests();
});

test('runZipImportJob never marks job completed when 0 uploaded, 0 skipped, and failedCount > 0 (even below fail-fast limit)', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const wavBuf = encodePcm16MonoWav(buildToneSamples(4410), 44100);
  const zipBuffer = buildStoredZipBuffer([
    { name: 'pack/sound_one.wav', data: wavBuf },
    { name: 'pack/sound_two.wav', data: wavBuf },
  ]);

  const tempZipPath = path.join(os.tmpdir(), `test-sfx-zero-fail-${Date.now()}.zip`);
  await fs.promises.writeFile(tempZipPath, zipBuffer);

  const job = createSfxImportJob({
    label: 'Two-File Failure ZIP',
    sourceName: 'broken-pack',
    licenseType: 'cc0',
  });

  const done = await runZipImportJob({
    jobId: job.id,
    zipPath: tempZipPath,
    sourceSlug: 'broken-pack',
    sourceName: 'broken-pack',
    licenseType: 'cc0',
    supabaseClient: mockDb.client,
    uploadToR2Fn: async (p) => ({
      ok: false,
      r2Key: p.r2Key,
      publicUrl: null,
      mode: 's3' as const,
      error: 'SignatureDoesNotMatch',
    }),
  });

  assert.equal(done.status, 'failed');
  assert.equal(done.uploadedCount, 0);
  assert.equal(done.skippedCount, 0);
  assert.equal(done.failedCount, 2);
  assert.ok(done.error?.startsWith('[R2]'));
  assert.ok(done.sampleErrors.length >= 1);
  assert.equal(fs.existsSync(tempZipPath), false);
  resetSfxImportJobsForTests();
});

test('sanitizeSfxErrorMessage strips secrets and seedStarterSfxPack runs at concurrency 5', async () => {
  resetSfxImportJobsForTests();
  const sanitized = sanitizeSfxErrorMessage(
    'Failed with Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig x-upload-secret=myTopSecret123 sb_secret_abcd123456789'
  );
  assert.equal(sanitized.includes('myTopSecret123'), false);
  assert.equal(sanitized.includes('sb_secret_abcd123456789'), false);
  assert.equal(sanitized.includes('eyJhbGciOiJIUzI1NiJ9'), false);

  const mockDb = createInMemorySfxSupabaseMock();
  let inFlight = 0;
  let peakInFlight = 0;
  const mockUpload = async (p: { r2Key: string }) => {
    inFlight += 1;
    if (inFlight > peakInFlight) peakInFlight = inFlight;
    await new Promise((r) => setTimeout(r, 15));
    inFlight -= 1;
    return {
      ok: true,
      r2Key: p.r2Key,
      publicUrl: `https://pub.example.r2.dev/${p.r2Key}`,
      mode: 'worker' as const,
      error: null,
    };
  };

  const job = seedStarterSfxPack({ supabaseClient: mockDb.client, uploadToR2Fn: mockUpload });
  let done = getSfxImportJob(job.id);
  for (let i = 0; i < 120 && done && done.status !== 'completed' && done.status !== 'failed'; i++) {
    await new Promise((r) => setTimeout(r, 15));
    done = getSfxImportJob(job.id);
  }
  assert.equal(done?.status, 'completed');
  assert.equal(done?.uploadedCount, 24);
  assert.ok(peakInFlight >= 2 && peakInFlight <= SFX_UPLOAD_CONCURRENCY, `Expected 2..5 concurrent uploads, saw ${peakInFlight}`);
  resetSfxImportJobsForTests();
});

test('upsertSfxCatalogRow writes canonical public_url/file_format columns and recovers from PGRST204 missing optional column', async () => {
  const insertedPayloads: Array<Record<string, unknown>> = [];
  const schemaDriftClient = {
    from() {
      let mode: 'select' | 'insert' = 'select';
      let currentPayload: Record<string, unknown> | null = null;
      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        insert(p: Record<string, unknown>) {
          mode = 'insert';
          currentPayload = p;
          return builder;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => {
          if (mode === 'insert' && currentPayload) {
            if ('file_format' in currentPayload) {
              return {
                data: null,
                error: {
                  code: 'PGRST204',
                  message: "Could not find the 'file_format' column of 'sfx_library' in the schema cache",
                },
              };
            }
            insertedPayloads.push(currentPayload);
            return { data: { id: 'sfx_ok_1', ...currentPayload }, error: null };
          }
          return { data: null, error: null };
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const res = await upsertSfxCatalogRow(
    {
      slug: 'whoosh-123456',
      title: 'Whoosh',
      category: 'whooshes',
      tags: ['whoosh'],
      r2_key: 'sfx/starter/whooshes/whoosh-123456.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/whooshes/whoosh-123456.wav',
      file_format: 'wav',
      file_size_bytes: 1200,
      duration_ms: 400,
      source_name: 'YouTuMax Starter Pack',
      license_type: 'original',
    },
    schemaDriftClient
  );

  assert.equal(res.ok, true);
  assert.equal(insertedPayloads.length, 1);
  assert.equal(insertedPayloads[0].public_url, 'https://pub.example.r2.dev/sfx/starter/whooshes/whoosh-123456.wav');
  assert.equal('file_format' in insertedPayloads[0], false);
  assert.equal('audio_url' in insertedPayloads[0], false);
  assert.equal('file_ext' in insertedPayloads[0], false);
  assert.equal('mime_type' in insertedPayloads[0], false);
  assert.equal('search_tsv' in insertedPayloads[0], false);
});

test('POST /api/admin/sfx/test-connection enforces 401/403/200 and reports R2 & Supabase status without leaking secrets', async () => {
  const mockDb = createInMemorySfxSupabaseMock();
  mockDb.rows.push({
    id: 'sfx_existing_1',
    slug: 'pop-1',
    title: 'Pop',
    category: 'ui_clicks',
    public_url: 'https://pub.example.r2.dev/sfx/test/ui_clicks/pop-1.wav',
    file_format: 'wav',
    is_active: true,
  });

  const secretToken = 'SUPER_SECRET_WORKER_TOKEN_NEVER_LEAK';
  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_demo_never_leak',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: secretToken,
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/admin/sfx',
    createAdminSfxRouter({
      supabaseClient: mockDb.client,
      env: readyEnv,
      uploadToR2Fn: async (p) => ({
        ok: true,
        r2Key: p.r2Key,
        publicUrl: `https://pub.example.r2.dev/${p.r2Key}`,
        mode: 'worker',
        error: null,
      }),
    })
  );

  const adminJwt = 'hdr.admin.sig';
  const userJwt = 'hdr.user.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === adminJwt) {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === userJwt) {
      return {
        uid: 'uid-user',
        id: 'uid-user',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unauth = await fetch(`${baseUrl}/api/admin/sfx/test-connection`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    const nonAdmin = await fetch(`${baseUrl}/api/admin/sfx/test-connection`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(nonAdmin.status, 403);

    const adminRes = await fetch(`${baseUrl}/api/admin/sfx/test-connection`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(adminRes.status, 200);
    const bodyText = await adminRes.text();
    assert.equal(bodyText.includes(secretToken), false);
    assert.equal(bodyText.includes('sb_secret_demo_never_leak'), false);

    const body = JSON.parse(bodyText) as {
      ok: boolean;
      r2: { ok: boolean; bucketConfigured: boolean; publicUrlConfigured: boolean };
      supabase: { ok: boolean; tableExists: boolean; rowCount: number };
    };
    assert.equal(body.ok, true);
    assert.equal(body.r2.ok, true);
    assert.equal(body.r2.bucketConfigured, true);
    assert.equal(body.r2.publicUrlConfigured, true);
    assert.equal(body.supabase.ok, true);
    assert.equal(body.supabase.tableExists, true);
    assert.equal(body.supabase.rowCount, 1);

    // Direct testSfxConnections failure path sanitizes secrets and tags [R2]
    const failProbe = await testSfxConnections({
      env: readyEnv,
      supabaseClient: mockDb.client,
      uploadToR2Fn: async (p) => ({
        ok: false,
        r2Key: p.r2Key,
        publicUrl: null,
        mode: 'worker',
        error: `Worker 401 x-upload-secret=${secretToken}`,
      }),
    });
    assert.equal(failProbe.ok, false);
    assert.equal(failProbe.r2.ok, false);
    assert.ok(failProbe.r2.error?.startsWith('[R2]'));
    assert.equal(failProbe.r2.error?.includes(secretToken), false);
    assert.equal(failProbe.supabase.ok, true);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('SFX URL normalization, strict audio MIME resolution, and R2 upload Content-Type guard work cleanly', async () => {
  assert.deepEqual(resolveSfxAudioMimeType('wav', 'sfx/a/whoosh.wav'), { ext: 'wav', mimeType: 'audio/wav' });
  assert.deepEqual(resolveSfxAudioMimeType('mp3', 'sfx/a/hit.mp3'), { ext: 'mp3', mimeType: 'audio/mpeg' });
  assert.deepEqual(resolveSfxAudioMimeType('ogg', 'sfx/a/pop.ogg'), { ext: 'ogg', mimeType: 'audio/ogg' });
  assert.deepEqual(resolveSfxAudioMimeType(null, 'sfx/a/click.mp3'), { ext: 'mp3', mimeType: 'audio/mpeg' });

  // Collapses double slashes and upgrades http -> https
  assert.equal(
    normalizeSfxPublicAudioUrl({
      public_url: 'http://pub.example.r2.dev//sfx//wyzowl//whoosh.wav',
    }),
    'https://pub.example.r2.dev/sfx/wyzowl/whoosh.wav'
  );
  // Reconstructs from r2_key when public_url and audio_url are missing
  assert.equal(
    normalizeSfxPublicAudioUrl(
      { r2_key: 'sfx/wyzowl/whooshes/fast.mp3' },
      { R2_PUBLIC_BASE_URL: 'https://pub.example.r2.dev/' } as unknown as NodeJS.ProcessEnv
    ),
    'https://pub.example.r2.dev/sfx/wyzowl/whooshes/fast.mp3'
  );

  // uploadSfxBufferToR2 refuses application/octet-stream for audio keys and enforces exact audio MIME
  let capturedContentType = '';
  const putRes = await uploadSfxBufferToR2({
    r2Key: 'sfx/test/whooshes/air_sweep.mp3',
    buffer: Buffer.from('ID3mock'),
    contentType: 'application/octet-stream',
    env: {
      R2_UPLOAD_WORKER_URL: 'https://worker.example.workers.dev',
      R2_UPLOAD_SECRET: 'secret-val',
      R2_PUBLIC_BASE_URL: 'https://pub.example.r2.dev',
    } as unknown as NodeJS.ProcessEnv,
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers || {}) as Record<string, string>;
      capturedContentType = hdrs['content-type'] || '';
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch,
  });
  assert.equal(putRes.ok, true);
  assert.equal(capturedContentType, 'audio/mpeg');
});

test('GET /api/sfx normalizes audioUrl/audio_url and GET /api/sfx/:id/preview streams audio with strict headers, Range support, and 0 download_count bump', async () => {
  const mockDb = createInMemorySfxSupabaseMock();
  const sampleWav = encodePcm16MonoWav(new Float32Array(2205), 44100);
  mockDb.rows.push({
    id: 'sfx_preview_1',
    slug: 'fast-whoosh-abc123',
    title: 'Fast Whoosh',
    category: 'whooshes',
    tags: ['whoosh'],
    r2_key: 'sfx/wyzowl/whooshes/fast-whoosh-abc123.wav',
    public_url: 'http://pub.example.r2.dev//sfx//wyzowl//whooshes/fast-whoosh-abc123.wav',
    file_format: 'wav',
    file_size_bytes: sampleWav.byteLength,
    duration_ms: 50,
    license_type: 'cc0',
    source_name: 'wyzowl/sfx-kit',
    download_count: 7,
    is_active: true,
  });

  const app = express();
  app.use(
    '/api/sfx',
    createSfxRouter({
      supabaseClient: mockDb.client,
      enableLazyBootstrap: false,
      readSfxObjectFn: async () => ({
        ok: true,
        buffer: sampleWav,
        source: 'r2_s3',
      }),
    })
  );

  const userJwt = 'hdr.user.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === userJwt) {
      return {
        uid: 'uid-user',
        id: 'uid-user',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /api/sfx returns normalized https:// audioUrl + audio_url + public_url without double slashes
    const listRes = await fetch(`${baseUrl}/api/sfx`, {
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      items: Array<{ audio_url: string; audioUrl: string; public_url: string; mime_type: string }>;
    };
    assert.equal(listBody.items.length, 1);
    assert.equal(
      listBody.items[0].audio_url,
      'https://pub.example.r2.dev/sfx/wyzowl/whooshes/fast-whoosh-abc123.wav'
    );
    assert.equal(listBody.items[0].audioUrl, listBody.items[0].audio_url);
    assert.equal(listBody.items[0].public_url, listBody.items[0].audio_url);
    assert.equal(listBody.items[0].mime_type, 'audio/wav');

    // 2. Unauthenticated GET /api/sfx/:id/preview -> 401
    const unauthPreview = await fetch(`${baseUrl}/api/sfx/sfx_preview_1/preview`);
    assert.equal(unauthPreview.status, 401);

    // 3. Authenticated GET /api/sfx/:id/preview -> 200 with strict audio headers + exact bytes
    const previewRes = await fetch(`${baseUrl}/api/sfx/sfx_preview_1/preview`, {
      headers: { Authorization: `Bearer ${userJwt}` },
    });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get('content-type'), 'audio/wav');
    assert.equal(previewRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(previewRes.headers.get('cache-control'), 'private, max-age=3600');
    assert.ok(previewRes.headers.get('content-disposition')?.startsWith('inline;'));
    assert.equal(Number(previewRes.headers.get('content-length')), sampleWav.byteLength);
    const bytes = Buffer.from(await previewRes.arrayBuffer());
    assert.equal(bytes.equals(sampleWav), true);

    // 4. Range request -> 206 Partial Content
    const rangeRes = await fetch(`${baseUrl}/api/sfx/sfx_preview_1/preview`, {
      headers: { Authorization: `Bearer ${userJwt}`, Range: 'bytes=0-43' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), `bytes 0-43/${sampleWav.byteLength}`);
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 44);

    // 5. Preview MUST NOT increment download_count
    assert.equal(mockDb.rows[0].download_count, 7);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// Helper: builds a 24-bit signed PCM stereo WAV with a leading JUNK metadata chunk before "data"
function build24BitWavWithJunkChunk(params: {
  sampleRate: number;
  channels: number;
  durationSec: number;
  amplitude: number;
}): Buffer {
  const { sampleRate, channels, durationSec, amplitude } = params;
  const frameCount = Math.round(sampleRate * durationSec);
  const bytesPerSample = 3;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frameCount * blockAlign;

  const junkPayload = Buffer.from('STUDIO_METADATA_PADDING_CHUNK_01', 'ascii'); // 32 bytes
  const fmtChunk = Buffer.alloc(24);
  fmtChunk.write('fmt ', 0, 4, 'ascii');
  fmtChunk.writeUInt32LE(16, 4);
  fmtChunk.writeUInt16LE(1, 8); // PCM
  fmtChunk.writeUInt16LE(channels, 10);
  fmtChunk.writeUInt32LE(sampleRate, 12);
  fmtChunk.writeUInt32LE(byteRate, 16);
  fmtChunk.writeUInt16LE(blockAlign, 20);
  fmtChunk.writeUInt16LE(24, 22);

  const junkChunk = Buffer.alloc(8 + junkPayload.length);
  junkChunk.write('JUNK', 0, 4, 'ascii');
  junkChunk.writeUInt32LE(junkPayload.length, 4);
  junkPayload.copy(junkChunk, 8);

  const dataHeader = Buffer.alloc(8);
  dataHeader.write('data', 0, 4, 'ascii');
  dataHeader.writeUInt32LE(dataSize, 4);

  const pcmData = Buffer.alloc(dataSize);
  let pos = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    const val = Math.sin((2 * Math.PI * 440 * frame) / sampleRate) * amplitude;
    const int24 = Math.max(-8388608, Math.min(8388607, Math.round(val * 8388607)));
    for (let ch = 0; ch < channels; ch++) {
      pcmData[pos] = int24 & 0xff;
      pcmData[pos + 1] = (int24 >> 8) & 0xff;
      pcmData[pos + 2] = (int24 >> 16) & 0xff;
      pos += 3;
    }
  }

  const body = Buffer.concat([fmtChunk, junkChunk, dataHeader, pcmData]);
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WAVE', 8, 4, 'ascii');
  return Buffer.concat([riff, body]);
}

// Helper: builds a 32-bit IEEE Float or WAVE_FORMAT_EXTENSIBLE (0xFFFE) WAV buffer
function buildFloatOrExtensibleWav(mode: 'float32' | 'extensible24'): Buffer {
  const sampleRate = 44100;
  const channels = 1;
  const frameCount = 4410; // 100ms
  const amplitude = 0.65;

  if (mode === 'float32') {
    const dataSize = frameCount * 4;
    const buf = Buffer.alloc(44 + dataSize);
    buf.write('RIFF', 0, 4, 'ascii');
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write('WAVE', 8, 4, 'ascii');
    buf.write('fmt ', 12, 4, 'ascii');
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(3, 20); // IEEE Float
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * 4, 28);
    buf.writeUInt16LE(4, 32);
    buf.writeUInt16LE(32, 34);
    buf.write('data', 36, 4, 'ascii');
    buf.writeUInt32LE(dataSize, 40);
    for (let i = 0; i < frameCount; i++) {
      buf.writeFloatLE(Math.sin((2 * Math.PI * 520 * i) / sampleRate) * amplitude, 44 + i * 4);
    }
    return buf;
  }

  // WAVE_FORMAT_EXTENSIBLE (0xFFFE) wrapping 24-bit PCM (fmt chunk = 40 bytes)
  const dataSize = frameCount * 3;
  const fmtChunk = Buffer.alloc(48);
  fmtChunk.write('fmt ', 0, 4, 'ascii');
  fmtChunk.writeUInt32LE(40, 4);
  fmtChunk.writeUInt16LE(0xfffe, 8);
  fmtChunk.writeUInt16LE(channels, 10);
  fmtChunk.writeUInt32LE(sampleRate, 12);
  fmtChunk.writeUInt32LE(sampleRate * 3, 16);
  fmtChunk.writeUInt16LE(3, 20);
  fmtChunk.writeUInt16LE(24, 22);
  fmtChunk.writeUInt16LE(22, 24); // cbSize
  fmtChunk.writeUInt16LE(24, 26); // validBitsPerSample
  fmtChunk.writeUInt32LE(4, 28); // dwChannelMask (mono)
  fmtChunk.writeUInt16LE(1, 32); // SubFormat = PCM (0x0001)

  const dataHeader = Buffer.alloc(8);
  dataHeader.write('data', 0, 4, 'ascii');
  dataHeader.writeUInt32LE(dataSize, 4);

  const pcmData = Buffer.alloc(dataSize);
  for (let i = 0; i < frameCount; i++) {
    const val = Math.sin((2 * Math.PI * 330 * i) / sampleRate) * amplitude;
    const int24 = Math.round(val * 8388607);
    pcmData[i * 3] = int24 & 0xff;
    pcmData[i * 3 + 1] = (int24 >> 8) & 0xff;
    pcmData[i * 3 + 2] = (int24 >> 16) & 0xff;
  }

  const body = Buffer.concat([fmtChunk, dataHeader, pcmData]);
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WAVE', 8, 4, 'ascii');
  return Buffer.concat([riff, body]);
}

test('inspectAndPrepareAudioBuffer converts 24-bit stereo WAV with JUNK chunk to clean normalized 16-bit PCM WAV', () => {
  const wav24 = build24BitWavWithJunkChunk({
    sampleRate: 48000,
    channels: 2,
    durationSec: 0.25,
    amplitude: 0.22, // quiet (<0.5) so it should peak-normalize to ~0.89 (-1 dBFS)
  });

  const before = inspectAudioBuffer(wav24, 'wav');
  assert.equal(before.validHeader, true);
  assert.equal(before.bitsPerSample, 24);
  assert.equal(before.sampleRate, 48000);
  assert.equal(before.channels, 2);
  assert.equal(before.hasExtraChunks, true);
  assert.equal(before.durationMs, 250);
  assert.ok((before.peakAmplitude ?? 0) > 0.2 && (before.peakAmplitude ?? 0) < 0.25);

  const prepared = inspectAndPrepareAudioBuffer(wav24, 'wav');
  assert.equal(prepared.ok, true);
  assert.equal(prepared.converted, true);
  assert.equal(prepared.normalized, true);
  assert.equal(prepared.durationMs, 250);

  // Re-inspect converted buffer to verify clean 44-byte header 16-bit PCM WAV
  const after = inspectAudioBuffer(prepared.buffer, 'wav');
  assert.equal(after.verdict, 'HEALTHY');
  assert.equal(after.validHeader, true);
  assert.equal(after.audioFormatCode, 1);
  assert.equal(after.bitsPerSample, 16);
  assert.equal(after.sampleRate, 48000);
  assert.equal(after.channels, 2);
  assert.equal(after.dataOffset, 44);
  assert.equal(after.hasExtraChunks, false);
  assert.equal(after.durationMs, 250);
  assert.ok(
    (after.peakAmplitude ?? 0) >= 0.85 && (after.peakAmplitude ?? 0) <= 0.92,
    `Expected normalized peak ~0.89, saw ${after.peakAmplitude}`
  );
});

test('inspectAndPrepareAudioBuffer converts 32-bit IEEE Float and WAVE_FORMAT_EXTENSIBLE (0xFFFE) WAVs to clean 16-bit PCM', () => {
  for (const mode of ['float32', 'extensible24'] as const) {
    const src = buildFloatOrExtensibleWav(mode);
    const prepared = inspectAndPrepareAudioBuffer(src, 'wav');
    assert.equal(prepared.ok, true, `Expected ${mode} to convert cleanly`);
    assert.equal(prepared.converted, true);
    const after = inspectAudioBuffer(prepared.buffer, 'wav');
    assert.equal(after.verdict, 'HEALTHY');
    assert.equal(after.audioFormatCode, 1);
    assert.equal(after.bitsPerSample, 16);
    assert.equal(after.dataOffset, 44);
    assert.equal(after.durationMs, 100);
    assert.ok((after.peakAmplitude ?? 0) > 0.6);
  }
});

test('inspectAndPrepareAudioBuffer & ingestSingleAudioEntry reject silent WAV, corrupt non-RIFF, Git-LFS pointer, and invalid MP3', async () => {
  // 1. All-zero silent WAV
  const silentWav = encodePcm16MonoWav(new Float32Array(8820), 44100);
  const silentRes = inspectAndPrepareAudioBuffer(silentWav, 'wav');
  assert.equal(silentRes.ok, false);
  assert.equal(silentRes.reason, 'corrupt_or_silent_wav');
  assert.equal(silentRes.inspection.verdict, 'CORRUPTED / SILENT');

  // 2. Non-RIFF corrupted buffer
  const corruptBuf = Buffer.from('NOT_A_WAV_HEADER_RANDOM_GARBAGE_BYTES_0123456789'.repeat(4), 'utf8');
  const corruptRes = inspectAndPrepareAudioBuffer(corruptBuf, 'wav');
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.reason, 'corrupt_or_silent_wav');

  // 3. Git-LFS pointer disguised as .wav
  const gitLfsWav = Buffer.from(
    'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n',
    'utf8'
  );
  const lfsRes = inspectAndPrepareAudioBuffer(gitLfsWav, 'wav');
  assert.equal(lfsRes.ok, false);
  assert.equal(lfsRes.reason, 'corrupt_or_silent_wav');

  // 4. Too-small or non-MP3 text disguised as .mp3
  const fakeMp3 = Buffer.from('<!DOCTYPE html><html>404 Not Found</html>'.repeat(20), 'utf8');
  assert.equal(inspectAndPrepareAudioBuffer(fakeMp3, 'mp3').ok, false);
  const tinyMp3 = Buffer.concat([Buffer.from('ID3', 'ascii'), Buffer.alloc(100)]);
  assert.equal(inspectAndPrepareAudioBuffer(tinyMp3, 'mp3').ok, false);

  // Valid MP3 (>512 bytes with ID3 header) passes
  const validMp3 = Buffer.concat([Buffer.from('ID3', 'ascii'), Buffer.alloc(1024, 0xaa)]);
  assert.equal(inspectAndPrepareAudioBuffer(validMp3, 'mp3').ok, true);

  // ingestSingleAudioEntry skips silent WAV without calling R2 upload
  const mockDb = createInMemorySfxSupabaseMock();
  let uploadCalls = 0;
  const ingRes = await ingestSingleAudioEntry({
    buffer: silentWav,
    relativePath: 'whooshes/dead_silent.wav',
    fileName: 'dead_silent.wav',
    sourceSlug: 'bad-pack',
    sourceName: 'Bad Pack',
    licenseType: 'cc0',
    supabaseClient: mockDb.client,
    uploadToR2Fn: async (p) => {
      uploadCalls += 1;
      return { ok: true, r2Key: p.r2Key, publicUrl: `https://pub.example.r2.dev/${p.r2Key}`, mode: 'worker', error: null };
    },
  });
  assert.equal(ingRes.status, 'skipped');
  assert.equal(ingRes.reason, 'corrupt_or_silent_wav');
  assert.equal(uploadCalls, 0);
  assert.equal(mockDb.rows.length, 0);
});

test('all 24 Starter Pack sounds from generateStarterWavBuffer have valid RIFF/WAVE headers and peakAmplitude > 0.1', () => {
  assert.equal(STARTER_SFX_SPECS.length, 24);
  for (let i = 0; i < STARTER_SFX_SPECS.length; i++) {
    const spec = STARTER_SFX_SPECS[i];
    const wavBuf = generateStarterWavBuffer(spec, i);
    const inspection = inspectAudioBuffer(wavBuf, 'wav');
    assert.equal(inspection.validHeader, true, `${spec.fileName} must have valid RIFF/WAVE header`);
    assert.equal(inspection.audioFormatCode, 1, `${spec.fileName} must be PCM`);
    assert.equal(inspection.bitsPerSample, 16, `${spec.fileName} must be 16-bit`);
    assert.equal(inspection.verdict, 'HEALTHY', `${spec.fileName} must be HEALTHY`);
    assert.ok(
      (inspection.peakAmplitude ?? 0) > 0.1,
      `${spec.fileName} peakAmplitude should be > 0.1, saw ${inspection.peakAmplitude}`
    );
  }
});

test('readSfxAudioObject prefers public_url over PUT-only Worker GET and rejects text/JSON masquerading as WAV', async () => {
  const realWav = encodePcm16Wav(buildToneSamples(4410, 0.7), 44100, 1);
  assert.equal(hasValidAudioMagicBytes(realWav, 'wav'), true);
  assert.equal(hasValidAudioMagicBytes(Buffer.from('{"ok":true}'), 'wav'), false);

  const calls: string[] = [];
  const res = await readSfxAudioObject({
    r2Key: 'sfx/wyzowl-sfx-kit/whooshes/hit.wav',
    publicUrl: 'https://pub.example.r2.dev/sfx/wyzowl-sfx-kit/whooshes/hit.wav',
    expectedExt: 'wav',
    env: {
      R2_UPLOAD_WORKER_URL: 'https://worker.example.workers.dev',
      R2_UPLOAD_SECRET: 'secret-tok',
      R2_PUBLIC_URL: 'https://pub.example.r2.dev',
    } as unknown as NodeJS.ProcessEnv,
    dnsLookup: async () => [{ address: '104.21.1.1', family: 4 }],
    fetchImpl: (async (url: RequestInfo | URL) => {
      const s = String(url);
      calls.push(s);
      if (s.includes('worker.example.workers.dev')) {
        // Simulate a PUT-only Worker returning 200 JSON on GET
        return new Response('{"ok":true,"status":"worker alive"}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(new Uint8Array(realWav), {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    }) as unknown as typeof fetch,
  });

  assert.equal(res.ok, true);
  assert.equal(res.source, 'public_url');
  assert.equal(res.buffer?.equals(realWav), true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('pub.example.r2.dev'));

  // If ONLY a PUT-only Worker is reachable and returns JSON 200, readSfxAudioObject MUST reject it!
  const workerOnlyFail = await readSfxAudioObject({
    r2Key: 'sfx/test/hit.wav',
    publicUrl: null,
    expectedExt: 'wav',
    env: {
      R2_UPLOAD_WORKER_URL: 'https://worker.example.workers.dev',
      R2_UPLOAD_SECRET: 'secret-tok',
    } as unknown as NodeJS.ProcessEnv,
    fetchImpl: (async () =>
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch,
  });
  assert.equal(workerOnlyFail.ok, false);
  assert.equal(workerOnlyFail.buffer, null);
});

test('GET /api/admin/sfx/inspect-sample enforces admin auth & reports HEALTHY vs CORRUPTED/SILENT, and POST /import-all supports overwrite:true', async () => {
  resetSfxImportJobsForTests();
  const mockDb = createInMemorySfxSupabaseMock();
  const healthyWav = encodePcm16MonoWav(buildToneSamples(4410, 0.8), 44100);
  const silentWav = encodePcm16MonoWav(new Float32Array(4410), 44100);

  // Seed all 6 source packs as already imported so we can verify overwrite:true re-queues all 6!
  const allSources = [
    'YouTuMax Starter Pack',
    ...CURATED_CC0_SFX_PACKS.map((p) => p.sourceName),
  ];
  mockDb.rows.push(
    {
      id: 'sfx_healthy_1',
      title: 'Healthy Whoosh',
      r2_key: 'sfx/wyzowl/whooshes/healthy.wav',
      public_url: 'https://pub.example.r2.dev/sfx/wyzowl/whooshes/healthy.wav',
      file_format: 'wav',
      source_name: allSources[0],
      is_active: true,
    },
    {
      id: 'sfx_silent_2',
      title: 'Silent Corrupted Hit',
      r2_key: 'sfx/wyzowl/impacts/silent.wav',
      public_url: 'https://pub.example.r2.dev/sfx/wyzowl/impacts/silent.wav',
      file_format: 'wav',
      source_name: allSources[1],
      is_active: true,
    },
    ...allSources.slice(2).map((src, idx) => ({
      id: `sfx_seed_${idx + 3}`,
      title: `Seed ${idx + 3}`,
      r2_key: `sfx/seed/accents/seed_${idx + 3}.wav`,
      public_url: `https://pub.example.r2.dev/sfx/seed/accents/seed_${idx + 3}.wav`,
      file_format: 'wav',
      source_name: src,
      is_active: true,
    }))
  );

  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_demo',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  const executedPackIds: string[] = [];
  const app = express();
  app.use(express.json());
  app.use(
    '/api/admin/sfx',
    createAdminSfxRouter({
      supabaseClient: mockDb.client,
      env: readyEnv,
      readSfxObjectFn: async (p) => {
        if (p.r2Key?.includes('silent.wav')) {
          return { ok: true, buffer: silentWav, source: 'public_url' };
        }
        return { ok: true, buffer: healthyWav, source: 'public_url' };
      },
      runPackOverrideFn: async (pack) => {
        executedPackIds.push(pack.id);
      },
    })
  );

  const adminJwt = 'hdr.admin.sig';
  const userJwt = 'hdr.user.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === adminJwt) {
      return {
        uid: 'uid-admin',
        id: 'uid-admin',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === userJwt) {
      return {
        uid: 'uid-user',
        id: 'uid-user',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Auth guard on /inspect-sample
    assert.equal((await fetch(`${baseUrl}/api/admin/sfx/inspect-sample`)).status, 401);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/sfx/inspect-sample`, {
          headers: { Authorization: `Bearer ${userJwt}` },
        })
      ).status,
      403
    );

    // 2. Admin /inspect-sample inspects up to 3 active rows and reports HEALTHY vs CORRUPTED / SILENT
    const inspectRes = await fetch(`${baseUrl}/api/admin/sfx/inspect-sample`, {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(inspectRes.status, 200);
    const inspectBody = (await inspectRes.json()) as {
      ok: boolean;
      allHealthy: boolean;
      samples: Array<{ id: string; verdict: string; peakAmplitude: number | null; bytesInR2: number }>;
    };
    assert.equal(inspectBody.ok, true);
    assert.equal(inspectBody.allHealthy, false);
    assert.equal(inspectBody.samples.length, 3);
    const healthySample = inspectBody.samples.find((s) => s.id === 'sfx_healthy_1');
    const silentSample = inspectBody.samples.find((s) => s.id === 'sfx_silent_2');
    assert.equal(healthySample?.verdict, 'HEALTHY');
    assert.ok((healthySample?.peakAmplitude ?? 0) > 0.7);
    assert.equal(healthySample?.bytesInR2, healthyWav.byteLength);
    assert.equal(silentSample?.verdict, 'CORRUPTED / SILENT');
    assert.equal(silentSample?.peakAmplitude, 0);

    // 3. POST /import-all WITHOUT overwrite -> alreadyComplete: true
    const noOverwriteRes = await fetch(`${baseUrl}/api/admin/sfx/import-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ includeStarter: true, overwrite: false }),
    });
    assert.equal(noOverwriteRes.status, 200);
    const noOverwriteBody = (await noOverwriteRes.json()) as { alreadyComplete?: boolean; queuedPacks: string[] };
    assert.equal(noOverwriteBody.alreadyComplete, true);
    assert.equal(noOverwriteBody.queuedPacks.length, 0);

    // 4. POST /import-all WITH overwrite: true -> re-queues ALL 6 packs!
    const overwriteRes = await fetch(`${baseUrl}/api/admin/sfx/import-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ includeStarter: true, overwrite: true }),
    });
    assert.equal(overwriteRes.status, 202);
    const overwriteBody = (await overwriteRes.json()) as { jobId: string; queuedPacks: string[] };
    assert.equal(overwriteBody.queuedPacks.length, 1 + CURATED_CC0_SFX_PACKS.length);
    for (let i = 0; i < 60; i++) {
      const j = getSfxImportJob(overwriteBody.jobId);
      if (j && (j.status === 'completed' || j.status === 'failed')) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(executedPackIds.length, 1 + CURATED_CC0_SFX_PACKS.length);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    resetSfxImportJobsForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Set 6D extractSfxCuesFromText parses explicit cues, ignores stage directions, falls back to editing keywords, and caps at 12', () => {
  const extracted = extractSfxCuesFromText({
    cues: ['[fast whoosh]', 'Camera Shutter', 'FAST WHOOSH'],
    text: `
      [pause] [lean in] [smile] [cut to b-roll]
      (SFX: tension riser)
      SFX: sub drop impact
      Sound: tape stop
      Audio: soft vinyl crackle
      Then drop a [text pop] on screen.
    `,
  });

  assert.ok(extracted.some((c) => c.toLowerCase() === 'fast whoosh'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'camera shutter'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'tension riser'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'sub drop impact'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'tape stop'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'soft vinyl crackle'));
  assert.ok(extracted.some((c) => c.toLowerCase() === 'text pop'));

  // Must ignore non-SFX stage directions
  assert.equal(extracted.some((c) => c.toLowerCase() === 'pause'), false);
  assert.equal(extracted.some((c) => c.toLowerCase() === 'lean in'), false);
  assert.equal(extracted.some((c) => c.toLowerCase() === 'smile'), false);
  assert.equal(extracted.some((c) => c.toLowerCase() === 'cut to b-roll'), false);

  // Deduplication check (case-insensitive)
  const whooshCount = extracted.filter((c) => c.toLowerCase() === 'fast whoosh').length;
  assert.equal(whooshCount, 1);

  // Fallback to high-signal editing keywords when < 3 explicit cues are present
  const fallbackCues = extractSfxCuesFromText({
    text: 'Do a quick whip pan into the B-roll, hit a bass drop on the reveal, then add a typing keyboard overlay.',
  });
  assert.ok(fallbackCues.length >= 2);
  assert.ok(fallbackCues.some((c) => c.toLowerCase().includes('whip pan')));
  assert.ok(fallbackCues.some((c) => c.toLowerCase().includes('bass drop')));

  // Cap at SFX_MATCH_MAX_CUES (12)
  const manyCues = Array.from({ length: 20 }, (_, i) => `whoosh cue ${i + 1}`);
  const capped = extractSfxCuesFromText({ cues: manyCues });
  assert.equal(capped.length, SFX_MATCH_MAX_CUES);
});

test('Set 6D matchSfxForCues ranks exact > synonym category > token overlap and prefers distinct sounds across cues', async () => {
  invalidateSfxCatalogCache();
  const mockDb = createInMemorySfxSupabaseMock();
  mockDb.rows.push(
    {
      id: 'sfx_whoosh_1',
      slug: 'fast-air-whoosh',
      title: 'Fast Air Whoosh',
      category: 'whooshes',
      tags: ['whoosh', 'fast', 'air', 'sweep'],
      duration_ms: 480,
      file_format: 'wav',
      r2_key: 'sfx/starter/whooshes/fast-air-whoosh.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/whooshes/fast-air-whoosh.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    },
    {
      id: 'sfx_whoosh_2',
      slug: 'whip-pan-swoosh',
      title: 'Whip Pan Swoosh',
      category: 'whooshes',
      tags: ['whip', 'pan', 'whoosh', 'transition'],
      duration_ms: 350,
      file_format: 'wav',
      r2_key: 'sfx/starter/whooshes/whip-pan-swoosh.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/whooshes/whip-pan-swoosh.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    },
    {
      id: 'sfx_shutter_1',
      slug: 'dslr-camera-shutter',
      title: 'DSLR Camera Shutter',
      category: 'foley',
      tags: ['camera', 'shutter', 'photo', 'snap'],
      duration_ms: 210,
      file_format: 'wav',
      r2_key: 'sfx/starter/foley/dslr-camera-shutter.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/foley/dslr-camera-shutter.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    },
    {
      id: 'sfx_impact_1',
      slug: 'cinematic-sub-drop',
      title: 'Cinematic Sub Drop',
      category: 'impacts',
      tags: ['sub', 'drop', 'bass', 'hit'],
      duration_ms: 920,
      file_format: 'wav',
      r2_key: 'sfx/starter/impacts/cinematic-sub-drop.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/impacts/cinematic-sub-drop.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    }
  );

  const result = await matchSfxForCues(['fast air whoosh', 'whip pan', 'camera shutter', 'bass drop'], 2, {
    supabaseClient: mockDb.client,
  });

  assert.equal(result.cuesDetected.length, 4);
  assert.equal(result.matches.length, 4);
  assert.equal(result.matches[0].items[0]?.id, 'sfx_whoosh_1');
  // Diversity + exact match: whip pan picks the second whoosh instead of repeating sfx_whoosh_1
  assert.equal(result.matches[1].items[0]?.id, 'sfx_whoosh_2');
  assert.equal(result.matches[2].items[0]?.id, 'sfx_shutter_1');
  assert.equal(result.matches[3].items[0]?.id, 'sfx_impact_1');

  const recommendedIds = result.recommendedPack.map((i) => i.id);
  assert.deepEqual(recommendedIds, [
    'sfx_whoosh_1',
    'sfx_whoosh_2',
    'sfx_shutter_1',
    'sfx_impact_1',
  ]);
  invalidateSfxCatalogCache();
});

test('Set 6D buildSfxZipBuffer enforces caps, sanitizes filenames, and outputs readable ZIP with exact audio bytes + LICENSE-CC0.txt', async () => {
  assert.equal(
    sanitizeSfxZipPackFileName('My Crazy Reel!! / #1'),
    'my-crazy-reel-1-sfx-pack.zip'
  );
  assert.equal(sanitizeSfxZipPackFileName('   '), 'youtumax-sfx-pack.zip');

  const wavA = encodePcm16MonoWav(buildToneSamples(4410, 0.7, 44100, 440), 44100);
  const wavB = encodePcm16MonoWav(buildToneSamples(4410, 0.6, 44100, 660), 44100);

  const mockDb = createInMemorySfxSupabaseMock();
  mockDb.rows.push(
    {
      id: 'sfx_zip_1',
      slug: 'fast-whoosh',
      title: 'Fast Whoosh',
      category: 'whooshes',
      tags: ['whoosh'],
      duration_ms: 100,
      file_format: 'wav',
      r2_key: 'sfx/starter/whooshes/fast-whoosh.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/whooshes/fast-whoosh.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    },
    {
      id: 'sfx_zip_2',
      slug: 'camera-shutter',
      title: 'Camera Shutter',
      category: 'foley',
      tags: ['shutter'],
      duration_ms: 100,
      file_format: 'wav',
      r2_key: 'sfx/starter/foley/camera-shutter.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/foley/camera-shutter.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    }
  );

  // 1. Empty array -> 400 validation error
  await assert.rejects(
    () => buildSfxZipBuffer([], 'Empty Pack', { supabaseClient: mockDb.client }),
    (err: unknown) => err instanceof SfxZipValidationError && err.statusCode === 400
  );

  // 2. Over 30 files -> 400 validation error
  const tooManyIds = Array.from({ length: SFX_ZIP_MAX_FILES + 1 }, (_, i) => `sfx_${i}`);
  await assert.rejects(
    () => buildSfxZipBuffer(tooManyIds, 'Too Many', { supabaseClient: mockDb.client }),
    (err: unknown) => err instanceof SfxZipValidationError && err.statusCode === 400
  );

  // 3. Over uncompressed byte cap -> 400 validation error
  await assert.rejects(
    () =>
      buildSfxZipBuffer(['sfx_zip_1', 'sfx_zip_2'], 'Oversized', {
        supabaseClient: mockDb.client,
        maxUncompressedBytes: 1000,
        readSfxObjectFn: async (p) => ({
          ok: true,
          buffer: p.r2Key?.includes('whoosh') ? wavA : wavB,
          source: 'public_url',
        }),
      }),
    (err: unknown) => err instanceof SfxZipValidationError && err.statusCode === 400
  );

  // 4. Valid ZIP output verified with JSZip.loadAsync
  const bundled = await buildSfxZipBuffer(['sfx_zip_1', 'sfx_zip_2'], 'Morning Hook Reel!', {
    supabaseClient: mockDb.client,
    readSfxObjectFn: async (p) => ({
      ok: true,
      buffer: p.r2Key?.includes('whoosh') ? wavA : wavB,
      source: 'public_url',
    }),
  });

  assert.equal(bundled.fileName, 'morning-hook-reel-sfx-pack.zip');
  assert.equal(bundled.fileCount, 2);
  assert.ok(bundled.buffer.byteLength > 100);

  const loadedZip = await JSZip.loadAsync(bundled.buffer);
  const entryNames = Object.keys(loadedZip.files).sort();
  assert.deepEqual(entryNames, [
    'LICENSE-CC0.txt',
    'foley__camera-shutter.wav',
    'whooshes__fast-whoosh.wav',
  ]);

  const extractedWhoosh = Buffer.from(
    await loadedZip.files['whooshes__fast-whoosh.wav'].async('uint8array')
  );
  const extractedShutter = Buffer.from(
    await loadedZip.files['foley__camera-shutter.wav'].async('uint8array')
  );
  const licenseText = await loadedZip.files['LICENSE-CC0.txt'].async('string');

  assert.equal(extractedWhoosh.equals(wavA), true);
  assert.equal(extractedShutter.equals(wavB), true);
  assert.ok(licenseText.includes('CC0 1.0 Public Domain'));
  assert.ok(licenseText.includes('whooshes__fast-whoosh.wav'));
  assert.ok(licenseText.includes('foley__camera-shutter.wav'));
});

test('Set 6D Express routes POST /api/sfx/match and POST /api/sfx/bundle-zip enforce auth, bounds, and binary ZIP streaming', async () => {
  invalidateSfxCatalogCache();
  const mockDb = createInMemorySfxSupabaseMock();
  const whooshWav = encodePcm16MonoWav(buildToneSamples(4410, 0.72, 44100, 520), 44100);
  const riserWav = encodePcm16MonoWav(buildToneSamples(4410, 0.65, 44100, 330), 44100);

  mockDb.rows.push(
    {
      id: 'sfx_route_1',
      slug: 'airy-whoosh',
      title: 'Airy Whoosh',
      category: 'whooshes',
      tags: ['whoosh', 'transition'],
      duration_ms: 100,
      file_format: 'wav',
      r2_key: 'sfx/starter/whooshes/airy-whoosh.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/whooshes/airy-whoosh.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    },
    {
      id: 'sfx_route_2',
      slug: 'tension-riser',
      title: 'Tension Riser',
      category: 'risers',
      tags: ['riser', 'tension', 'swell'],
      duration_ms: 100,
      file_format: 'wav',
      r2_key: 'sfx/starter/risers/tension-riser.wav',
      public_url: 'https://pub.example.r2.dev/sfx/starter/risers/tension-riser.wav',
      license_type: 'cc0',
      source_name: 'starter',
      is_active: true,
    }
  );

  const readyEnv = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_demo',
    R2_UPLOAD_WORKER_URL: 'https://r2-worker.example.workers.dev',
    R2_UPLOAD_SECRET: 'worker-secret',
    R2_PUBLIC_URL: 'https://pub.example.r2.dev',
  } as unknown as NodeJS.ProcessEnv;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/sfx',
    createSfxRouter({
      supabaseClient: mockDb.client,
      env: readyEnv,
      readSfxObjectFn: async (p) => ({
        ok: true,
        buffer: p.r2Key?.includes('riser') ? riserWav : whooshWav,
        source: 'public_url',
      }),
    })
  );

  const userJwt = 'hdr.creator.sig';
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === userJwt) {
      return {
        uid: 'uid-creator',
        id: 'uid-creator',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated requests blocked with 401
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sfx/match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: '[whoosh]' }),
        })
      ).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sfx/bundle-zip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sfxIds: ['sfx_route_1'] }),
        })
      ).status,
      401
    );

    // 2. Oversized text / cues rejected with 400
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sfx/match`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${userJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'a'.repeat(SFX_MATCH_MAX_TEXT_CHARS + 1) }),
        })
      ).status,
      400
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sfx/match`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${userJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cues: Array.from({ length: SFX_MATCH_MAX_EXPLICIT_CUES + 1 }, (_, i) => `cue ${i}`),
          }),
        })
      ).status,
      400
    );

    // 3. Valid POST /api/sfx/match returns matched sounds
    const matchRes = await fetch(`${baseUrl}/api/sfx/match`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Open with a [whoosh] then build with (SFX: tension riser).',
        title: 'Creator Script',
      }),
    });
    assert.equal(matchRes.status, 200);
    const matchBody = (await matchRes.json()) as {
      cuesDetected: string[];
      matches: Array<{ cue: string; items: Array<{ id: string }> }>;
      recommendedPack: Array<{ id: string }>;
    };
    assert.equal(matchBody.cuesDetected.length, 2);
    assert.deepEqual(
      matchBody.recommendedPack.map((i) => i.id),
      ['sfx_route_1', 'sfx_route_2']
    );

    // 4. Invalid POST /api/sfx/bundle-zip (empty sfxIds) -> 400
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sfx/bundle-zip`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${userJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ sfxIds: [] }),
        })
      ).status,
      400
    );

    // 5. Valid POST /api/sfx/bundle-zip returns raw binary ZIP with exact bytes
    const zipRes = await fetch(`${baseUrl}/api/sfx/bundle-zip`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sfxIds: ['sfx_route_1', 'sfx_route_2'],
        packName: 'Creator Script',
      }),
    });
    assert.equal(zipRes.status, 200);
    assert.equal(zipRes.headers.get('content-type'), 'application/zip');
    assert.equal(
      zipRes.headers.get('content-disposition'),
      'attachment; filename="creator-script-sfx-pack.zip"'
    );

    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    const parsedZip = await JSZip.loadAsync(zipBytes);
    const extractedWhoosh = Buffer.from(
      await parsedZip.files['whooshes__airy-whoosh.wav'].async('uint8array')
    );
    const extractedRiser = Buffer.from(
      await parsedZip.files['risers__tension-riser.wav'].async('uint8array')
    );
    assert.equal(extractedWhoosh.equals(whooshWav), true);
    assert.equal(extractedRiser.equals(riserWav), true);
    assert.ok(parsedZip.files['LICENSE-CC0.txt']);
  } finally {
    setSupabaseTokenVerifierForTests(null);
    invalidateSfxCatalogCache();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

