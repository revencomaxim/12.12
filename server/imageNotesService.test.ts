import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  buildImageNoteR2Key,
  createImageNoteService,
  createImageNotesRouter,
  deleteImageNoteService,
  getImageNoteBinaryService,
  listImageNotesService,
  normalizeImageNoteTags,
  normalizeTargetType,
  updateImageNoteService,
  validateImageBuffer,
  type ImageNoteInsertRecord,
  type ImageNotesRepository,
  type UserImageNoteRow,
} from './imageNotesService.ts';
import { isAiApiEndpoint } from '../src/utils/aiClientUtils.ts';

function makeValidJpegBuffer(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
  ]);
}

function makeValidPngBuffer(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
}

function makeValidWebpBuffer(): Buffer {
  return Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 ', 'ascii'),
  ]);
}

function createInMemoryRepo(): {
  repo: ImageNotesRepository;
  rows: Map<string, UserImageNoteRow>;
  insertedPayloads: ImageNoteInsertRecord[];
} {
  const rows = new Map<string, UserImageNoteRow>();
  const insertedPayloads: ImageNoteInsertRecord[] = [];
  let seq = 1;

  const repo: ImageNotesRepository = {
    async listByUserAndProfile({ userId, profileId, targetType, targetId }) {
      return Array.from(rows.values())
        .filter((r) => {
          if (r.user_id !== userId || r.profile_id !== profileId) return false;
          if (targetType && r.target_type !== targetType) return false;
          if (targetId && r.target_id !== targetId) return false;
          return true;
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async findById(id) {
      return rows.get(id) ?? null;
    },
    async insert(payload) {
      insertedPayloads.push(payload);
      const now = new Date().toISOString();
      const row: UserImageNoteRow = {
        id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
        ...payload,
        created_at: now,
        updated_at: now,
      };
      rows.set(row.id, row);
      return row;
    },
    async updateByIdAndUser({ id, userId, patch }) {
      const existing = rows.get(id);
      if (!existing || existing.user_id !== userId) return null;
      const updated: UserImageNoteRow = {
        ...existing,
        ...patch,
      };
      rows.set(id, updated);
      return updated;
    },
    async deleteByIdAndUser({ id, userId }) {
      const existing = rows.get(id);
      if (!existing || existing.user_id !== userId) return false;
      rows.delete(id);
      return true;
    },
  };

  return { repo, rows, insertedPayloads };
}

test('validateImageBuffer accepts genuine JPEG, PNG, and WebP headers and rejects spoofed text/HTML/SVG/oversized buffers', () => {
  const jpg = validateImageBuffer(makeValidJpegBuffer());
  assert.equal(jpg.ok, true);
  if (jpg.ok) {
    assert.equal(jpg.mimeType, 'image/jpeg');
    assert.equal(jpg.ext, 'jpg');
  }

  const png = validateImageBuffer(makeValidPngBuffer());
  assert.equal(png.ok, true);
  if (png.ok) {
    assert.equal(png.mimeType, 'image/png');
    assert.equal(png.ext, 'png');
  }

  const webp = validateImageBuffer(makeValidWebpBuffer());
  assert.equal(webp.ok, true);
  if (webp.ok) {
    assert.equal(webp.mimeType, 'image/webp');
    assert.equal(webp.ext, 'webp');
  }

  const htmlSpoof = validateImageBuffer(Buffer.from('<html><script>alert(1)</script></html>'));
  assert.equal(htmlSpoof.ok, false);

  const svgSpoof = validateImageBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
  assert.equal(svgSpoof.ok, false);

  const textSpoof = validateImageBuffer(Buffer.from('not really a jpeg file at all'));
  assert.equal(textSpoof.ok, false);

  const empty = validateImageBuffer(Buffer.alloc(0));
  assert.equal(empty.ok, false);

  const oversized = validateImageBuffer(Buffer.alloc(64), 32);
  assert.equal(oversized.ok, false);
});

test('target_type validation, tag normalization, and R2 key sanitization block traversal', () => {
  assert.equal(normalizeTargetType('standalone'), 'standalone');
  assert.equal(normalizeTargetType('SCRIPT'), 'script');
  assert.equal(normalizeTargetType('storyboard'), 'storyboard');
  assert.equal(normalizeTargetType('idea'), 'idea');
  assert.equal(normalizeTargetType('admin_secret'), null);
  assert.equal(normalizeTargetType(''), null);

  const tagsFromCsv = normalizeImageNoteTags(
    '#Lighting, b-roll, lighting, hook,  moody , a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p'
  );
  assert.equal(tagsFromCsv.length, 15);
  assert.equal(tagsFromCsv[0], 'Lighting');
  assert.equal(tagsFromCsv[1], 'b-roll');
  assert.equal(tagsFromCsv[2], 'hook');

  const tagsFromJson = normalizeImageNoteTags('["framing", "lighting", "FRAMING"]');
  assert.deepEqual(tagsFromJson, ['framing', 'lighting']);

  const safeKey = buildImageNoteR2Key({
    userId: '../../etc/passwd',
    profileId: 'profile/../../secret',
    ext: 'png',
    uuid: 'abc-123',
  });
  assert.ok(safeKey.startsWith('image-notes/'));
  assert.ok(!safeKey.includes('..'));
  assert.ok(safeKey.endsWith('/abc-123.png'));
});

test('create, list, update, binary fetch, and delete enforce strict (userId, profileId) scoping, exact DB schema columns, and 403 cross-user protection', async () => {
  const { repo, insertedPayloads } = createInMemoryRepo();
  const r2Store = new Map<string, Buffer>();
  const deletedKeys: string[] = [];

  const deps = {
    repo,
    generateUuidFn: () => '11111111-2222-4333-8444-555555555555',
    uploadR2Fn: async ({ r2Key, buffer }: { r2Key: string; buffer: Buffer }) => {
      r2Store.set(r2Key, Buffer.from(buffer));
      return {
        ok: true as const,
        r2Key,
        imageUrl: `https://pub.example.r2.dev/${r2Key}`,
      };
    },
    fetchR2Fn: async ({ r2Key }: { r2Key: string }) => {
      const buf = r2Store.get(r2Key);
      if (!buf) return { ok: false as const, error: 'missing' };
      return { ok: true as const, buffer: buf };
    },
    deleteR2Fn: async ({ r2Key }: { r2Key: string }) => {
      deletedKeys.push(r2Key);
      r2Store.delete(r2Key);
      return true;
    },
  };

  // Create note for user-A, profile-1 attached to script-9
  const created = await createImageNoteService(
    'user-A',
    {
      fileBuffer: makeValidPngBuffer(),
      profileId: 'profile-1',
      noteText: 'Key light at 45 degrees with negative fill on camera right',
      targetType: 'script',
      targetId: 'script-9',
      targetLabel: '3 Lighting Tricks',
      tags: '["lighting", "framing"]',
    },
    deps
  );

  assert.equal(created.status, 201);
  assert.equal(created.body.ok, true);
  assert.equal(insertedPayloads.length, 1);

  // Verify exact public.user_image_notes column names
  const exactColumns = Object.keys(insertedPayloads[0]).sort();
  assert.deepEqual(exactColumns, [
    'file_size_bytes',
    'image_r2_key',
    'image_url',
    'mime_type',
    'note_text',
    'profile_id',
    'tags',
    'target_id',
    'target_label',
    'target_type',
    'user_id',
  ]);
  assert.equal(insertedPayloads[0].user_id, 'user-A');
  assert.equal(insertedPayloads[0].profile_id, 'profile-1');
  assert.equal(insertedPayloads[0].mime_type, 'image/png');
  assert.equal(insertedPayloads[0].target_type, 'script');
  assert.equal(insertedPayloads[0].target_id, 'script-9');
  assert.equal(insertedPayloads[0].target_label, '3 Lighting Tricks');

  const noteId = created.body.note.id;

  // List requires profileId
  const missingProfile = await listImageNotesService('user-A', {}, deps);
  assert.equal(missingProfile.status, 400);

  // Strict profile scoping: profile-1 sees it, profile-2 does not, user-B does not
  const listA1 = await listImageNotesService('user-A', { profileId: 'profile-1' }, deps);
  assert.equal(listA1.status, 200);
  if (listA1.status === 200) assert.equal(listA1.body.notes.length, 1);

  const listA2 = await listImageNotesService('user-A', { profileId: 'profile-2' }, deps);
  assert.equal(listA2.status, 200);
  if (listA2.status === 200) assert.equal(listA2.body.notes.length, 0);

  const listB1 = await listImageNotesService('user-B', { profileId: 'profile-1' }, deps);
  assert.equal(listB1.status, 200);
  if (listB1.status === 200) assert.equal(listB1.body.notes.length, 0);

  // Cross-user ownership enforcement -> 403 Forbidden
  const patchCrossUser = await updateImageNoteService('user-B', noteId, { noteText: 'Hacked' }, deps);
  assert.equal(patchCrossUser.status, 403);

  const deleteCrossUser = await deleteImageNoteService('user-B', noteId, deps);
  assert.equal(deleteCrossUser.status, 403);

  const imgCrossUser = await getImageNoteBinaryService('user-B', noteId, deps);
  assert.equal(imgCrossUser.status, 403);

  // Owner can stream raw binary bytes untouched
  const imgOwner = await getImageNoteBinaryService('user-A', noteId, deps);
  assert.equal(imgOwner.status, 200);
  if (imgOwner.status === 200) {
    assert.equal(imgOwner.mimeType, 'image/png');
    assert.deepEqual(imgOwner.buffer, makeValidPngBuffer());
  }

  // Owner can reassign note to storyboard and update text/tags
  const patched = await updateImageNoteService(
    'user-A',
    noteId,
    {
      noteText: 'Updated lighting framing note',
      targetType: 'storyboard',
      targetId: 'board-42',
      targetLabel: 'Studio Lighting Board',
      tags: ['lighting', 'storyboard'],
    },
    deps
  );
  assert.equal(patched.status, 200);
  if (patched.status === 200) {
    assert.equal(patched.body.note.target_type, 'storyboard');
    assert.equal(patched.body.note.target_id, 'board-42');
    assert.equal(patched.body.note.target_label, 'Studio Lighting Board');
    assert.equal(patched.body.note.note_text, 'Updated lighting framing note');
  }

  // Owner deletes note -> removes DB row and calls R2 delete
  const deleted = await deleteImageNoteService('user-A', noteId, deps);
  assert.equal(deleted.status, 200);
  assert.equal(deletedKeys.length, 1);

  const afterDelete = await getImageNoteBinaryService('user-A', noteId, deps);
  assert.equal(afterDelete.status, 404);
});

test('Express router blocks unauthenticated requests on all /api/image-notes endpoints and aiClientUtils exempts /api/image-notes from AI debouncing', async () => {
  assert.equal(isAiApiEndpoint('/api/image-notes', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/image-notes/123', 'POST'), false);

  const app = express();
  app.use(express.json());
  app.use('/api/image-notes', createImageNotesRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const rGet = await fetch(`${baseUrl}/api/image-notes?profileId=default`);
    assert.equal(rGet.status, 401);

    const rPost = await fetch(`${baseUrl}/api/image-notes`, { method: 'POST' });
    assert.equal(rPost.status, 401);

    const rPatch = await fetch(`${baseUrl}/api/image-notes/123`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noteText: 'hi' }),
    });
    assert.equal(rPatch.status, 401);

    const rDelete = await fetch(`${baseUrl}/api/image-notes/123`, { method: 'DELETE' });
    assert.equal(rDelete.status, 401);

    const rImg = await fetch(`${baseUrl}/api/image-notes/123/image`);
    assert.equal(rImg.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
