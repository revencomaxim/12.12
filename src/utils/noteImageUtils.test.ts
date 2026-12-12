import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSaveQuickNote,
  deriveNoteTitle,
  getNoteImages,
  sanitizeIdeaNoteForStorage,
  sanitizeNoteImages,
  sanitizeNoteImageUrl,
} from './notesUtils.ts';
import {
  computeScaledImageDimensions,
  resolveImageFileMimeType,
} from './noteImageUtils.ts';
import { detectImageMimeFromMagicBytes } from '../routes/notesUploadRoutes.ts';
import type { IdeaNote } from '../types/script.ts';

test('canSaveQuickNote allows image-only, text-only, and title-only drafts while blocking empty or uploading drafts', () => {
  assert.equal(canSaveQuickNote({ content: '', title: '', uploadedImageCount: 0 }), false);
  assert.equal(canSaveQuickNote({ content: '   ', title: '   ', uploadedImageCount: 0 }), false);
  assert.equal(canSaveQuickNote({ content: '', title: '', uploadedImageCount: 1 }), true);
  assert.equal(
    canSaveQuickNote({ content: '', title: '', uploadedImageCount: 1, isUploading: true }),
    false
  );
  assert.equal(canSaveQuickNote({ content: 'Lighting tip', title: '', uploadedImageCount: 0 }), true);
  assert.equal(canSaveQuickNote({ content: '', title: 'Desk setup', uploadedImageCount: 0 }), true);
});

test('deriveNoteTitle generates an editable Photo Note label for image-only notes while preserving text-only behavior', () => {
  const fixedDate = new Date(2026, 11, 12, 10, 30, 0); // Dec 12, 2026
  assert.equal(
    deriveNoteTitle('', '', { hasImages: true, now: fixedDate }),
    'Photo Note · Dec 12'
  );
  assert.equal(
    deriveNoteTitle('', 'Custom Shot Ref', { hasImages: true, now: fixedDate }),
    'Custom Shot Ref'
  );
  assert.equal(
    deriveNoteTitle('Key light at 45 degrees', '', { hasImages: true, now: fixedDate }),
    'Key light at 45 degrees'
  );
  assert.equal(deriveNoteTitle('', ''), 'Untitled Idea');
});

test('sanitizeNoteImages and sanitizeIdeaNoteForStorage preserve R2 URLs and strip base64 data:image strings', () => {
  const r2Url = 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/notes/u1/1700000000-abc.webp';
  const r2Url2 = 'https://pub-676aa5ef53ae46baa4b9af1c96236e13.r2.dev/notes/u1/1700000001-def.jpg';
  const rawBase64 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

  assert.equal(sanitizeNoteImageUrl(rawBase64), undefined);
  assert.equal(sanitizeNoteImageUrl('blob:https://example.com/1234'), undefined);
  assert.equal(sanitizeNoteImageUrl(r2Url), r2Url);

  const sanitized = sanitizeNoteImages(
    [
      { url: rawBase64, width: 1200, height: 800, mimeType: 'image/jpeg' },
      { url: r2Url, width: 1600, height: 1200, mimeType: 'image/webp', createdAt: '2026-12-12T00:00:00Z' },
      { url: r2Url, width: 1600, height: 1200 }, // duplicate
      { url: r2Url2, width: 800, height: 600, mimeType: 'image/jpeg' },
    ],
    rawBase64
  );

  assert.equal(sanitized.imageUrl, r2Url);
  assert.equal(sanitized.images?.length, 2);
  assert.equal(sanitized.images?.[0].url, r2Url);
  assert.equal(sanitized.images?.[0].width, 1600);
  assert.equal(sanitized.images?.[1].url, r2Url2);

  const noteWithBase64: IdeaNote = {
    id: 'note-1',
    title: 'Photo Note · Dec 12',
    content: '',
    category: 'b-roll',
    status: 'inbox',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    imageUrl: rawBase64,
    images: [{ url: rawBase64 }, { url: r2Url, width: 1080, height: 1350 }],
    createdAt: '2026-12-12T00:00:00Z',
    updatedAt: '2026-12-12T00:00:00Z',
  };

  const cleanNote = sanitizeIdeaNoteForStorage(noteWithBase64);
  assert.equal(cleanNote.imageUrl, r2Url);
  assert.equal(cleanNote.images?.length, 1);
  assert.equal(cleanNote.images?.[0].url, r2Url);
  assert.equal(getNoteImages(cleanNote).length, 1);
});

test('computeScaledImageDimensions and resolveImageFileMimeType enforce max edge and safe MIME detection', () => {
  const scaled = computeScaledImageDimensions(3200, 2400, 1600);
  assert.deepEqual(scaled, { width: 1600, height: 1200, resized: true });

  const unchanged = computeScaledImageDimensions(1200, 900, 1600);
  assert.deepEqual(unchanged, { width: 1200, height: 900, resized: false });

  assert.equal(resolveImageFileMimeType({ type: 'image/jpg', name: 'shot.jpg' }), 'image/jpeg');
  assert.equal(resolveImageFileMimeType({ type: '', name: 'IMG_4201.HEIC' }), 'image/heic');
  assert.equal(resolveImageFileMimeType({ type: 'application/pdf', name: 'doc.pdf' }), null);
});

test('detectImageMimeFromMagicBytes verifies real image headers and rejects non-images', () => {
  const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webpHeader = Buffer.from('RIFF\x24\x00\x00\x00WEBP', 'binary');
  const htmlPayload = Buffer.from('<html><body>not an image</body></html>', 'utf8');

  assert.equal(detectImageMimeFromMagicBytes(jpegHeader), 'image/jpeg');
  assert.equal(detectImageMimeFromMagicBytes(pngHeader), 'image/png');
  assert.equal(detectImageMimeFromMagicBytes(webpHeader), 'image/webp');
  assert.equal(detectImageMimeFromMagicBytes(htmlPayload), null);
});
