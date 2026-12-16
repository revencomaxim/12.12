import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { setSupabaseTokenVerifierForTests } from '../lib/supabaseAdmin.ts';
import {
  _setSupabaseStudioClientForTests,
  type SupabaseStudioClientLike,
} from '../db/supabaseStudioStore.ts';
import { createStudioSyncRouter } from './studioSyncRoutes.ts';

function createInMemorySupabaseStorage(): {
  client: SupabaseStudioClientLike;
  createdBuckets: Array<{ id: string; public?: boolean }>;
  objects: Map<string, string>;
} {
  const buckets = new Set<string>();
  const createdBuckets: Array<{ id: string; public?: boolean }> = [];
  const objects = new Map<string, string>();

  const client: SupabaseStudioClientLike = {
    storage: {
      async getBucket(id: string) {
        if (buckets.has(id)) {
          return { data: { id, name: id, public: false }, error: null };
        }
        return { data: null, error: { message: 'Bucket not found', statusCode: 404 } };
      },
      async createBucket(id: string, options?: { public?: boolean; fileSizeLimit?: number | string }) {
        if (buckets.has(id)) {
          return { data: null, error: { message: 'Bucket already exists', statusCode: 409 } };
        }
        buckets.add(id);
        createdBuckets.push({ id, public: options?.public });
        return { data: { name: id }, error: null };
      },
      from(bucketId: string) {
        return {
          async download(objectPath: string) {
            const key = `${bucketId}/${objectPath}`;
            const raw = objects.get(key);
            if (raw === undefined) {
              return { data: null, error: { message: 'Object not found', statusCode: 404 } };
            }
            return {
              data: {
                async text() {
                  return raw;
                },
              },
              error: null,
            };
          },
          async upload(objectPath: string, fileBody: Buffer | string | Uint8Array) {
            if (!buckets.has(bucketId)) {
              return { data: null, error: { message: 'Bucket not found', statusCode: 404 } };
            }
            const key = `${bucketId}/${objectPath}`;
            const text =
              typeof fileBody === 'string'
                ? fileBody
                : Buffer.from(fileBody).toString('utf8');
            objects.set(key, text);
            return { data: { path: objectPath }, error: null };
          },
          async remove(paths: string[]) {
            for (const p of paths) {
              objects.delete(`${bucketId}/${p}`);
            }
            return { data: paths, error: null };
          },
        };
      },
    },
  };

  return { client, createdBuckets, objects };
}

async function startTestServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/studio-sync', createStudioSyncRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral test port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('studioSyncRoutes uses Supabase private storage fallback when SQL_* is unset and enforces strict per-UID isolation without any Cloud SQL errors', async () => {
  const prevSqlHost = process.env.SQL_HOST;
  const prevSqlUser = process.env.SQL_USER;
  const prevSqlPassword = process.env.SQL_PASSWORD;
  const prevSqlDb = process.env.SQL_DB_NAME;

  delete process.env.SQL_HOST;
  delete process.env.SQL_USER;
  delete process.env.SQL_PASSWORD;
  delete process.env.SQL_DB_NAME;

  const mem = createInMemorySupabaseStorage();
  _setSupabaseStudioClientForTests(mem.client);
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'tok_user_a') {
      return {
        uid: 'user-alpha-111',
        id: 'user-alpha-111',
        email: 'alpha@example.com',
        email_verified: true,
        name: 'Alpha Creator',
        is_anonymous: false,
      };
    }
    if (token === 'tok_user_b') {
      return {
        uid: 'user-beta-222',
        id: 'user-beta-222',
        email: 'beta@example.com',
        email_verified: true,
        name: 'Beta Creator',
        is_anonymous: false,
      };
    }
    return null;
  });

  const srv = await startTestServer();
  try {
    // 1. Unauthenticated requests return 401 and never leak "Cloud SQL"
    const unauthRes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`);
    assert.equal(unauthRes.status, 401);
    const unauthText = await unauthRes.text();
    assert.ok(!/cloud sql/i.test(unauthText));

    // 2. Initial bootstrap for User A returns backend: 'supabase' & provisions private 'studio-sync' bucket
    const bootARes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`, {
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    assert.equal(bootARes.status, 200);
    const bootA = (await bootARes.json()) as {
      ok: boolean;
      backend: string;
      collections: Record<string, Array<Record<string, unknown>>>;
      settings: Record<string, unknown> | null;
      userProfile: Record<string, unknown> | null;
      carouselPhotos: Array<Record<string, unknown>>;
    };
    assert.equal(bootA.ok, true);
    assert.equal(bootA.backend, 'supabase');
    assert.deepEqual(mem.createdBuckets, [{ id: 'studio-sync', public: false }]);

    // 3. User A saves script, settings, profile, batch note, and media
    const putScriptRes = await fetch(`${srv.baseUrl}/api/studio-sync/records/scripts/sc_1`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok_user_a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payload: {
          title: 'Alpha Hook Script',
          updatedAt: '2026-12-16T00:00:00.000Z',
        },
      }),
    });
    assert.equal(putScriptRes.status, 200);

    const putSettingsRes = await fetch(`${srv.baseUrl}/api/studio-sync/settings`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok_user_a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payload: {
          uiLanguage: 'en',
          activeBrandProfileId: 'bp_alpha',
          updatedAt: '2026-12-16T00:01:00.000Z',
        },
      }),
    });
    assert.equal(putSettingsRes.status, 200);

    const putProfileRes = await fetch(`${srv.baseUrl}/api/studio-sync/profile`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok_user_a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        profile: {
          instagramHandle: '@alpha_studio',
          niche: 'Filmmaking',
          brandVoiceStyle: {
            targetAudience: 'Indie filmmakers',
          },
        },
      }),
    });
    assert.equal(putProfileRes.status, 200);

    const batchRes = await fetch(`${srv.baseUrl}/api/studio-sync/batch-upsert`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_user_a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        records: [
          {
            collection: 'notes',
            recordId: 'note_1',
            payload: { title: 'Test Note', remindAt: '2026-12-17T10:00:00.000Z' },
          },
        ],
      }),
    });
    assert.equal(batchRes.status, 200);
    const batchBody = (await batchRes.json()) as { ok: boolean; savedCount: number };
    assert.equal(batchBody.savedCount, 1);

    const putMediaRes = await fetch(`${srv.baseUrl}/api/studio-sync/media/photo_alpha_1`, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer tok_user_a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'carousel_photo',
        fileName: 'frame.webp',
        mimeType: 'image/webp',
        width: 1080,
        height: 1350,
        dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      }),
    });
    assert.equal(putMediaRes.status, 200);

    // 4. Reload bootstrap as User A -> all saved data persists
    const reloadARes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`, {
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    assert.equal(reloadARes.status, 200);
    const reloadA = (await reloadARes.json()) as typeof bootA;
    assert.equal(reloadA.collections.scripts.length, 1);
    assert.equal(reloadA.collections.scripts[0]?.title, 'Alpha Hook Script');
    assert.equal(reloadA.collections.notes.length, 1);
    assert.equal(reloadA.settings?.activeBrandProfileId, 'bp_alpha');
    assert.equal(reloadA.userProfile?.niche, 'Filmmaking');
    assert.equal(reloadA.userProfile?.instagramHandle, '@alpha_studio');
    assert.equal(reloadA.carouselPhotos.length, 1);
    assert.equal(reloadA.carouselPhotos[0]?.photoId, 'photo_alpha_1');

    // 5. User B bootstrap MUST be completely isolated (0 records from User A)
    const bootBRes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`, {
      headers: { Authorization: 'Bearer tok_user_b' },
    });
    assert.equal(bootBRes.status, 200);
    const bootB = (await bootBRes.json()) as typeof bootA;
    assert.equal(bootB.backend, 'supabase');
    assert.equal(bootB.collections.scripts.length, 0);
    assert.equal(bootB.collections.notes.length, 0);
    assert.equal(bootB.settings, null);
    assert.equal(bootB.userProfile, null);
    assert.equal(bootB.carouselPhotos.length, 0);

    // 6. User B deleting User A's record ID cannot delete User A's script
    const crossDelRes = await fetch(`${srv.baseUrl}/api/studio-sync/records/scripts/sc_1`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok_user_b' },
    });
    assert.equal(crossDelRes.status, 200);

    const verifyARes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`, {
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    const verifyA = (await verifyARes.json()) as typeof bootA;
    assert.equal(verifyA.collections.scripts.length, 1);

    // 7. User A deleting User A's script & media removes them cleanly
    await fetch(`${srv.baseUrl}/api/studio-sync/records/scripts/sc_1`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    await fetch(`${srv.baseUrl}/api/studio-sync/media/photo_alpha_1`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    const afterDelARes = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`, {
      headers: { Authorization: 'Bearer tok_user_a' },
    });
    const afterDelA = (await afterDelARes.json()) as typeof bootA;
    assert.equal(afterDelA.collections.scripts.length, 0);
    assert.equal(afterDelA.carouselPhotos.length, 0);
  } finally {
    await srv.close();
    setSupabaseTokenVerifierForTests(null);
    _setSupabaseStudioClientForTests(null);
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
    if (prevSqlUser !== undefined) process.env.SQL_USER = prevSqlUser;
    if (prevSqlPassword !== undefined) process.env.SQL_PASSWORD = prevSqlPassword;
    if (prevSqlDb !== undefined) process.env.SQL_DB_NAME = prevSqlDb;
  }
});

test('studioSyncRoutes returns 503 with neutral cloud sync message (zero "Cloud SQL" wording) when unconfigured', async () => {
  const prevSqlHost = process.env.SQL_HOST;
  const prevSbUrl = process.env.SUPABASE_URL;
  const prevSbSec = process.env.SUPABASE_SECRET_KEY;
  const prevSbSrv = process.env.SUPABASE_SERVICE_ROLE_KEY;

  delete process.env.SQL_HOST;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  _setSupabaseStudioClientForTests(null);

  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/studio-sync/bootstrap`);
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error?: string };
    assert.ok(body.error);
    assert.ok(!/cloud sql/i.test(body.error), `Unexpected Cloud SQL wording: ${body.error}`);
  } finally {
    await srv.close();
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
    if (prevSbUrl !== undefined) process.env.SUPABASE_URL = prevSbUrl;
    if (prevSbSec !== undefined) process.env.SUPABASE_SECRET_KEY = prevSbSec;
    if (prevSbSrv !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSbSrv;
  }
});
