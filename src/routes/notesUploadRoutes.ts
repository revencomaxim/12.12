import crypto from 'node:crypto';
import express, { type Response } from 'express';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import {
  MAX_IMAGE_BYTES,
  resolveSafeImageContentType,
  uploadImageBufferToR2,
} from '../services/r2Media.ts';

export interface NotesUploadRouterDependencies {
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  uploadImage?: typeof uploadImageBufferToR2;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

/**
 * Inspects leading magic bytes so spoofed non-image uploads are rejected before hitting R2.
 */
export function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  // ISO BMFF (AVIF / HEIC / HEIF): ....ftyp
  if (
    buf.length >= 12 &&
    buf[4] === 0x66 &&
    buf[5] === 0x74 &&
    buf[6] === 0x79 &&
    buf[7] === 0x70
  ) {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'hevx' ||
      brand === 'mif1' ||
      brand === 'msf1'
    ) {
      return 'image/heic';
    }
  }
  return null;
}

function getSafeActorSegment(req: AuthRequest): string {
  const raw = String(req.verifiedActor?.id || req.user?.uid || 'guest').trim();
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return cleaned || 'guest';
}

export function createNotesUploadRouter(deps: NotesUploadRouterDependencies = {}) {
  const router = express.Router();
  const auth = deps.authMiddleware ?? requireVerifiedUserOrGuest;
  const uploadFn = deps.uploadImage ?? uploadImageBufferToR2;

  router.post(
    '/api/notes/upload-image',
    auth,
    express.raw({
      type: [
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/avif',
        'image/heic',
        'image/heif',
        'application/octet-stream',
      ],
      limit: '16mb',
    }),
    async (req: AuthRequest, res: Response) => {
      try {
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.byteLength === 0) {
          return res.status(400).json({ error: 'Empty image payload received.' });
        }
        if (body.byteLength > MAX_IMAGE_BYTES) {
          return res.status(413).json({
            error: 'Image exceeds the 15 MB upload limit. Please try a smaller photo.',
          });
        }

        const sniffedMime = detectImageMimeFromMagicBytes(body);
        const rawHeader = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const resolvedMime = sniffedMime || (rawHeader.startsWith('image/') ? rawHeader : null);

        if (!resolvedMime) {
          return res.status(400).json({
            error: 'Unsupported file format. Please upload a JPG, PNG, WebP, or screenshot image.',
          });
        }

        const safeMime = resolveSafeImageContentType(resolvedMime);
        const ext = MIME_TO_EXT[safeMime] || 'jpg';
        const actorSegment = getSafeActorSegment(req);
        const rand = crypto.randomBytes(6).toString('hex');
        const key = `notes/${actorSegment}/${Date.now()}-${rand}.${ext}`;

        const url = await uploadFn({
          buffer: body,
          key,
          contentType: safeMime,
        });

        return res.status(201).json({
          ok: true,
          url,
          key,
          mimeType: safeMime,
          bytes: body.byteLength,
        });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Could not upload Quick Note image right now.';
        console.warn('[NotesUpload] Failed to upload Quick Note image:', message);
        return res.status(502).json({ error: message });
      }
    }
  );

  return router;
}
