import crypto from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { getDopplerSecret } from './loadDoppler.ts';
import {
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import {
  buildR2PublicUrl,
  buildR2WorkerUploadUrl,
  formatR2ErrorDetails,
  getR2Config,
  getR2S3Client,
  getR2TlsCircuitStatus,
  sanitizeR2Key,
} from '../src/services/r2Media.ts';
import { isSafePublicUrl, safeFetchPublicUrl } from '../src/utils/ssrfGuard.ts';
import {
  IMAGE_NOTE_TARGET_TYPES,
  MAX_IMAGE_NOTE_BYTES,
  MAX_IMAGE_NOTE_TAGS,
  MAX_IMAGE_NOTE_TEXT_LENGTH,
  type AllowedImageNoteMimeType,
  type ImageNoteTargetType,
  type UserImageNoteRow,
} from '../src/types/imageNotes.ts';

export {
  IMAGE_NOTE_TARGET_TYPES,
  MAX_IMAGE_NOTE_BYTES,
  MAX_IMAGE_NOTE_TAGS,
  MAX_IMAGE_NOTE_TEXT_LENGTH,
  type AllowedImageNoteMimeType,
  type ImageNoteTargetType,
  type UserImageNoteRow,
};

const VALID_TARGET_TYPE_SET = new Set<string>(IMAGE_NOTE_TARGET_TYPES);
const PRIVATE_IMAGE_CACHE_CONTROL = 'private, max-age=31536000';
const IMAGE_NOTES_TABLE = 'user_image_notes';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ValidatedImageResult {
  ok: true;
  mimeType: AllowedImageNoteMimeType;
  ext: 'jpg' | 'png' | 'webp';
  sizeBytes: number;
}

export interface InvalidImageResult {
  ok: false;
  error: string;
}

/**
 * Validates raw uploaded image bytes strictly by magic bytes (ignores spoofed extensions/headers).
 * Accepts JPEG, PNG, and WebP up to 10 MB.
 */
export function validateImageBuffer(
  buffer: Buffer | Uint8Array | null | undefined,
  maxBytes = MAX_IMAGE_NOTE_BYTES
): ValidatedImageResult | InvalidImageResult {
  if (!buffer || buffer.byteLength === 0) {
    return { ok: false, error: 'Image file is empty.' };
  }
  if (buffer.byteLength > maxBytes) {
    return {
      ok: false,
      error: `Image exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.byteLength < 12) {
    return { ok: false, error: 'Invalid image file: header is too short.' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return {
      ok: true,
      mimeType: 'image/jpeg',
      ext: 'jpg',
      sizeBytes: buf.byteLength,
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return {
      ok: true,
      mimeType: 'image/png',
      ext: 'png',
      sizeBytes: buf.byteLength,
    };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {
      ok: true,
      mimeType: 'image/webp',
      ext: 'webp',
      sizeBytes: buf.byteLength,
    };
  }

  return {
    ok: false,
    error: 'Unsupported or invalid image format. Please upload a valid JPEG, PNG, or WebP image.',
  };
}

export function sanitizeImageNotePathSegment(raw: string, fallback = 'default'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function buildImageNoteR2Key(params: {
  userId: string;
  profileId: string;
  ext: 'jpg' | 'png' | 'webp';
  uuid?: string;
}): string {
  const safeUserId = sanitizeImageNotePathSegment(params.userId, 'user');
  const safeProfileId = sanitizeImageNotePathSegment(params.profileId, 'default');
  const safeUuid = sanitizeImageNotePathSegment(
    params.uuid || crypto.randomUUID(),
    crypto.randomUUID()
  );
  return sanitizeR2Key(`image-notes/${safeUserId}/${safeProfileId}/${safeUuid}.${params.ext}`);
}

export function normalizeTargetType(raw: unknown): ImageNoteTargetType | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!VALID_TARGET_TYPE_SET.has(cleaned)) return null;
  return cleaned as ImageNoteTargetType;
}

export function normalizeNoteText(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  const text = String(raw);
  if (text.length > MAX_IMAGE_NOTE_TEXT_LENGTH) {
    return {
      ok: false,
      error: `Note text cannot exceed ${MAX_IMAGE_NOTE_TEXT_LENGTH} characters.`,
    };
  }
  return { ok: true, value: text.trim() };
}

export function normalizeImageNoteTags(raw: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((item) => String(item ?? ''));
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          list = parsed.map((item) => String(item ?? ''));
        } else {
          list = trimmed.split(',');
        }
      } catch {
        list = trimmed.split(',');
      }
    } else {
      list = trimmed.split(',');
    }
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawTag of list) {
    const clean = rawTag
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, ' ')
      .slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_IMAGE_NOTE_TAGS) break;
  }
  return out;
}

export function normalizeOptionalTargetField(raw: unknown, maxLen = 200): string | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).trim().slice(0, maxLen);
  return cleaned ? cleaned : null;
}

function sanitizeServiceError(raw: unknown): string {
  const text = raw instanceof Error ? raw.message : String(raw || 'Unknown error');
  return text
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [redacted]')
    .replace(
      /(x-upload-secret|apikey|api_key|authorization|secret|token|password)\s*[:=]\s*[^\s,;'"&]+/gi,
      '$1=[redacted]'
    )
    .replace(/\b(sb_secret|sbp|eyJ)[A-Za-z0-9._\-+/=]{8,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

// Dedicated server-side service_role Supabase client isolated from user JWTs (same pattern as server/sfxService.ts)
let cachedImageNotesSupabase: SupabaseClient | null = null;
let cachedImageNotesSupabaseSig = '';

export function getImageNotesSupabaseAdminClient(
  env: NodeJS.ProcessEnv = process.env
): SupabaseClient | null {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();
  if (!url || !serviceKey) return null;

  const sig = `${url}:${serviceKey.length}`;
  if (cachedImageNotesSupabase && cachedImageNotesSupabaseSig === sig) {
    return cachedImageNotesSupabase;
  }

  cachedImageNotesSupabaseSig = sig;
  cachedImageNotesSupabase = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  });
  return cachedImageNotesSupabase;
}

/**
 * Uploads raw image Buffer to Cloudflare R2 (reusing proven R2 Worker + S3Client config from src/services/r2Media.ts).
 */
export async function uploadImageNoteBufferToR2(params: {
  r2Key: string;
  buffer: Buffer;
  mimeType: AllowedImageNoteMimeType;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; r2Key: string; imageUrl: string } | { ok: false; error: string }> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(params.r2Key);
  const imageUrl = buildR2PublicUrl(safeKey, env);

  // 1. Primary: Direct R2 S3 PutObjectCommand if configured and TLS healthy
  let lastError = 'Cloudflare R2 storage is not configured on this server.';
  if (cfg.s3Configured && !getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
    const s3Client = getR2S3Client(env);
    if (s3Client) {
      try {
        await s3Client.send(
          new PutObjectCommand({
            Bucket: cfg.bucketName,
            Key: safeKey,
            Body: params.buffer,
            ContentType: params.mimeType,
            CacheControl: PRIVATE_IMAGE_CACHE_CONTROL,
          })
        );
        return { ok: true, r2Key: safeKey, imageUrl };
      } catch (err) {
        lastError = sanitizeServiceError(formatR2ErrorDetails(err, cfg.bucketName).formatted);
      }
    }
  }

  // 2. Fallback / Worker bridge: Cloudflare Worker R2 Bridge
  if (cfg.workerConfigured) {
    const fetchFn = params.fetchImpl ?? fetch;
    const sendPut = async (baseUrl: string, secret: string) => {
      const targetUrl = buildR2WorkerUploadUrl(baseUrl, safeKey);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const resp = await fetchFn(targetUrl, {
          method: 'PUT',
          headers: {
            'x-upload-secret': secret,
            'content-type': params.mimeType,
            'cache-control': PRIVATE_IMAGE_CACHE_CONTROL,
          },
          body: new Uint8Array(params.buffer),
          signal: controller.signal,
        });
        if (resp.ok) {
          return { ok: true as const, status: resp.status, error: null };
        }
        const errText = (await resp.text().catch(() => '')).trim().slice(0, 180);
        return {
          ok: false as const,
          status: resp.status,
          error: `R2 Worker returned HTTP ${resp.status}${errText ? `: ${errText}` : ''}`,
        };
      } catch (err) {
        return {
          ok: false as const,
          status: 0,
          error: sanitizeServiceError(err),
        };
      } finally {
        clearTimeout(timer);
      }
    };

    let attempt = await sendPut(cfg.uploadWorkerUrl, cfg.uploadSecret);
    if (!attempt.ok && attempt.status === 401 && env === process.env) {
      const dopplerSecret = (getDopplerSecret('R2_UPLOAD_SECRET') || '').trim();
      const dopplerUrl = (getDopplerSecret('R2_UPLOAD_WORKER_URL') || '').trim().replace(/\/+$/, '');
      if (
        (dopplerSecret && dopplerSecret !== cfg.uploadSecret) ||
        (dopplerUrl && dopplerUrl !== cfg.uploadWorkerUrl)
      ) {
        attempt = await sendPut(
          dopplerUrl || cfg.uploadWorkerUrl,
          dopplerSecret || cfg.uploadSecret
        );
        if (attempt.ok) {
          if (dopplerSecret) process.env.R2_UPLOAD_SECRET = dopplerSecret;
          if (dopplerUrl) process.env.R2_UPLOAD_WORKER_URL = dopplerUrl;
        }
      }
    }

    if (attempt.ok) {
      return { ok: true, r2Key: safeKey, imageUrl };
    }
    lastError = attempt.error || lastError;
  }

  return { ok: false, error: lastError };
}

/**
 * Reads raw binary bytes from R2 via GetObjectCommand (`transformToByteArray()` -> `Buffer.from(...)`,
 * never string-decoded), with SSRF-safe public URL fallback when worker-only R2 mode is active.
 */
export async function fetchImageNoteBufferFromR2(params: {
  r2Key: string;
  imageUrl?: string | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  const safeKey = sanitizeR2Key(params.r2Key);
  let lastError = 'Could not read image from storage.';

  // 1. Primary: Direct server-side R2 S3 GetObjectCommand
  if (cfg.s3Configured && !getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
    const s3Client = getR2S3Client(env);
    if (s3Client) {
      try {
        const res = await s3Client.send(
          new GetObjectCommand({
            Bucket: cfg.bucketName,
            Key: safeKey,
          })
        );
        if (res.Body) {
          const bytes = await res.Body.transformToByteArray();
          if (bytes.byteLength > 0 && bytes.byteLength <= MAX_IMAGE_NOTE_BYTES) {
            return { ok: true, buffer: Buffer.from(bytes) };
          }
          lastError = bytes.byteLength === 0 ? 'Stored image is empty.' : 'Stored image exceeds size limit.';
        }
      } catch (err) {
        lastError = sanitizeServiceError(formatR2ErrorDetails(err, cfg.bucketName).formatted);
      }
    }
  }

  // 2. Fallback: SSRF-safe HTTPS read of R2 public URL
  const candidateUrl = String(params.imageUrl || '').trim() || buildR2PublicUrl(safeKey, env);
  if (candidateUrl) {
    try {
      const safeUrl = await isSafePublicUrl(candidateUrl, { allowedProtocols: ['https:'] });
      if (safeUrl) {
        const { response } = await safeFetchPublicUrl(safeUrl.toString(), {
          allowedProtocols: ['https:'],
          timeoutMs: 15_000,
          fetchImpl: params.fetchImpl,
        });
        if (response.ok) {
          const arr = new Uint8Array(await response.arrayBuffer());
          if (arr.byteLength > 0 && arr.byteLength <= MAX_IMAGE_NOTE_BYTES) {
            const buf = Buffer.from(arr);
            if (validateImageBuffer(buf).ok) {
              return { ok: true, buffer: buf };
            }
          }
        }
      }
    } catch (err) {
      lastError = sanitizeServiceError(err);
    }
  }

  return { ok: false, error: lastError };
}

/**
 * Best-effort R2 DeleteObjectCommand when an image note is deleted.
 */
export async function deleteImageNoteFromR2(params: {
  r2Key: string;
  env?: NodeJS.ProcessEnv;
}): Promise<boolean> {
  const env = params.env ?? process.env;
  const cfg = getR2Config(env);
  if (!cfg.s3Configured || getR2TlsCircuitStatus(cfg.endpoint, env).tripped) {
    return false;
  }
  const s3Client = getR2S3Client(env);
  if (!s3Client) return false;
  try {
    const safeKey = sanitizeR2Key(params.r2Key);
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucketName,
        Key: safeKey,
      })
    );
    return true;
  } catch (err) {
    console.warn('[imageNotes] Best-effort R2 delete warning:', sanitizeServiceError(err));
    return false;
  }
}

export interface ImageNoteInsertRecord {
  user_id: string;
  profile_id: string;
  image_r2_key: string;
  image_url: string;
  mime_type: AllowedImageNoteMimeType;
  file_size_bytes: number;
  note_text: string;
  target_type: ImageNoteTargetType;
  target_id: string | null;
  target_label: string | null;
  tags: string[];
}

export interface ImageNoteUpdateRecord {
  note_text?: string;
  target_type?: ImageNoteTargetType;
  target_id?: string | null;
  target_label?: string | null;
  tags?: string[];
  updated_at: string;
}

export interface ImageNotesRepository {
  listByUserAndProfile(params: {
    userId: string;
    profileId: string;
    targetType?: ImageNoteTargetType;
    targetId?: string;
  }): Promise<UserImageNoteRow[]>;
  findById(id: string): Promise<UserImageNoteRow | null>;
  insert(row: ImageNoteInsertRecord): Promise<UserImageNoteRow>;
  updateByIdAndUser(params: {
    id: string;
    userId: string;
    patch: ImageNoteUpdateRecord;
  }): Promise<UserImageNoteRow | null>;
  deleteByIdAndUser(params: { id: string; userId: string }): Promise<boolean>;
}

export interface ImageNotesDeps {
  repo?: ImageNotesRepository;
  uploadR2Fn?: typeof uploadImageNoteBufferToR2;
  fetchR2Fn?: typeof fetchImageNoteBufferFromR2;
  deleteR2Fn?: typeof deleteImageNoteFromR2;
  generateUuidFn?: () => string;
}

function createSupabaseImageNotesRepository(client: SupabaseClient): ImageNotesRepository {
  return {
    async listByUserAndProfile({ userId, profileId, targetType, targetId }) {
      let query = client
        .from(IMAGE_NOTES_TABLE)
        .select(
          'id, user_id, profile_id, image_r2_key, image_url, mime_type, file_size_bytes, note_text, target_type, target_id, target_label, tags, created_at, updated_at'
        )
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .order('created_at', { ascending: false });

      if (targetType) {
        query = query.eq('target_type', targetType);
      }
      if (targetId) {
        query = query.eq('target_id', targetId);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(sanitizeServiceError(error.message));
      }
      return (data || []) as UserImageNoteRow[];
    },

    async findById(id: string) {
      const { data, error } = await client
        .from(IMAGE_NOTES_TABLE)
        .select(
          'id, user_id, profile_id, image_r2_key, image_url, mime_type, file_size_bytes, note_text, target_type, target_id, target_label, tags, created_at, updated_at'
        )
        .eq('id', id)
        .maybeSingle();

      if (error) {
        throw new Error(sanitizeServiceError(error.message));
      }
      return (data as UserImageNoteRow | null) ?? null;
    },

    async insert(row: ImageNoteInsertRecord) {
      const { data, error } = await client
        .from(IMAGE_NOTES_TABLE)
        .insert(row)
        .select(
          'id, user_id, profile_id, image_r2_key, image_url, mime_type, file_size_bytes, note_text, target_type, target_id, target_label, tags, created_at, updated_at'
        )
        .single();

      if (error || !data) {
        throw new Error(sanitizeServiceError(error?.message || 'Failed to save image note.'));
      }
      return data as UserImageNoteRow;
    },

    async updateByIdAndUser({ id, userId, patch }) {
      const { data, error } = await client
        .from(IMAGE_NOTES_TABLE)
        .update(patch)
        .eq('id', id)
        .eq('user_id', userId)
        .select(
          'id, user_id, profile_id, image_r2_key, image_url, mime_type, file_size_bytes, note_text, target_type, target_id, target_label, tags, created_at, updated_at'
        )
        .maybeSingle();

      if (error) {
        throw new Error(sanitizeServiceError(error.message));
      }
      return (data as UserImageNoteRow | null) ?? null;
    },

    async deleteByIdAndUser({ id, userId }) {
      const { error, count } = await client
        .from(IMAGE_NOTES_TABLE)
        .delete({ count: 'exact' })
        .eq('id', id)
        .eq('user_id', userId);

      if (error) {
        throw new Error(sanitizeServiceError(error.message));
      }
      return (count ?? 0) > 0;
    },
  };
}

function resolveRepo(deps: ImageNotesDeps): ImageNotesRepository | null {
  if (deps.repo) return deps.repo;
  const client = getImageNotesSupabaseAdminClient();
  if (!client) return null;
  return createSupabaseImageNotesRepository(client);
}

export async function listImageNotesService(
  verifiedUserId: string,
  query: { profileId?: unknown; targetType?: unknown; targetId?: unknown },
  deps: ImageNotesDeps = {}
): Promise<
  | { status: 200; body: { ok: true; notes: UserImageNoteRow[] } }
  | { status: 400 | 401 | 503; body: { ok: false; error: string } }
> {
  const userId = String(verifiedUserId || '').trim();
  if (!userId) {
    return { status: 401, body: { ok: false, error: 'Unauthorized: Sign in required.' } };
  }

  const profileId = String(query.profileId || '').trim().slice(0, 120);
  if (!profileId) {
    return { status: 400, body: { ok: false, error: 'profileId query parameter is required.' } };
  }

  let targetType: ImageNoteTargetType | undefined;
  if (query.targetType !== undefined && String(query.targetType).trim() !== '') {
    const parsedType = normalizeTargetType(query.targetType);
    if (!parsedType) {
      return {
        status: 400,
        body: {
          ok: false,
          error: 'Invalid targetType. Must be one of: standalone, script, storyboard, idea.',
        },
      };
    }
    targetType = parsedType;
  }

  const targetId = normalizeOptionalTargetField(query.targetId, 160) ?? undefined;
  const repo = resolveRepo(deps);
  if (!repo) {
    return {
      status: 503,
      body: { ok: false, error: 'Image Notes database is not configured on this server.' },
    };
  }

  const notes = await repo.listByUserAndProfile({
    userId,
    profileId,
    targetType,
    targetId,
  });
  return { status: 200, body: { ok: true, notes } };
}

export async function createImageNoteService(
  verifiedUserId: string,
  params: {
    fileBuffer: Buffer | null | undefined;
    profileId?: unknown;
    noteText?: unknown;
    targetType?: unknown;
    targetId?: unknown;
    targetLabel?: unknown;
    tags?: unknown;
  },
  deps: ImageNotesDeps = {}
): Promise<
  | { status: 201; body: { ok: true; note: UserImageNoteRow } }
  | { status: 400 | 401 | 502 | 503; body: { ok: false; error: string } }
> {
  const userId = String(verifiedUserId || '').trim();
  if (!userId) {
    return { status: 401, body: { ok: false, error: 'Unauthorized: Sign in required.' } };
  }

  const profileId = String(params.profileId || '').trim().slice(0, 120);
  if (!profileId) {
    return { status: 400, body: { ok: false, error: 'profileId is required.' } };
  }

  const targetType = normalizeTargetType(params.targetType ?? 'standalone');
  if (!targetType) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'Invalid targetType. Must be one of: standalone, script, storyboard, idea.',
      },
    };
  }

  const noteResult = normalizeNoteText(params.noteText);
  if (!noteResult.ok) {
    return { status: 400, body: { ok: false, error: noteResult.error } };
  }

  const validatedImg = validateImageBuffer(params.fileBuffer);
  if (!validatedImg.ok) {
    return { status: 400, body: { ok: false, error: validatedImg.error } };
  }

  const repo = resolveRepo(deps);
  if (!repo) {
    return {
      status: 503,
      body: { ok: false, error: 'Image Notes database is not configured on this server.' },
    };
  }

  const targetId =
    targetType === 'script' || targetType === 'storyboard'
      ? normalizeOptionalTargetField(params.targetId, 160)
      : null;
  const targetLabel =
    targetType === 'script' || targetType === 'storyboard'
      ? normalizeOptionalTargetField(params.targetLabel, 240)
      : null;
  const tags = normalizeImageNoteTags(params.tags);

  const uuid = deps.generateUuidFn ? deps.generateUuidFn() : crypto.randomUUID();
  const r2Key = buildImageNoteR2Key({
    userId,
    profileId,
    ext: validatedImg.ext,
    uuid,
  });

  const uploadFn = deps.uploadR2Fn ?? uploadImageNoteBufferToR2;
  const uploadRes = await uploadFn({
    r2Key,
    buffer: Buffer.isBuffer(params.fileBuffer)
      ? params.fileBuffer
      : Buffer.from(params.fileBuffer!),
    mimeType: validatedImg.mimeType,
  });

  if (!uploadRes.ok) {
    return {
      status: 502,
      body: { ok: false, error: `Failed to store image: ${uploadRes.error}` },
    };
  }

  try {
    const note = await repo.insert({
      user_id: userId,
      profile_id: profileId,
      image_r2_key: uploadRes.r2Key,
      image_url: uploadRes.imageUrl,
      mime_type: validatedImg.mimeType,
      file_size_bytes: validatedImg.sizeBytes,
      note_text: noteResult.value,
      target_type: targetType,
      target_id: targetId,
      target_label: targetLabel,
      tags,
    });
    return { status: 201, body: { ok: true, note } };
  } catch (err) {
    const deleteFn = deps.deleteR2Fn ?? deleteImageNoteFromR2;
    void deleteFn({ r2Key: uploadRes.r2Key });
    return {
      status: 502,
      body: { ok: false, error: sanitizeServiceError(err) },
    };
  }
}

export async function updateImageNoteService(
  verifiedUserId: string,
  noteId: string,
  body: Record<string, unknown>,
  deps: ImageNotesDeps = {}
): Promise<
  | { status: 200; body: { ok: true; note: UserImageNoteRow } }
  | { status: 400 | 401 | 403 | 404 | 503; body: { ok: false; error: string } }
> {
  const userId = String(verifiedUserId || '').trim();
  if (!userId) {
    return { status: 401, body: { ok: false, error: 'Unauthorized: Sign in required.' } };
  }

  const cleanId = String(noteId || '').trim();
  if (!cleanId) {
    return { status: 400, body: { ok: false, error: 'Image note id is required.' } };
  }

  const repo = resolveRepo(deps);
  if (!repo) {
    return {
      status: 503,
      body: { ok: false, error: 'Image Notes database is not configured on this server.' },
    };
  }

  const existing = await repo.findById(cleanId);
  if (!existing) {
    return { status: 404, body: { ok: false, error: 'Image note not found.' } };
  }
  if (existing.user_id !== userId) {
    return { status: 403, body: { ok: false, error: 'Forbidden: You do not own this image note.' } };
  }

  const patch: ImageNoteUpdateRecord = {
    updated_at: new Date().toISOString(),
  };

  if (body.noteText !== undefined) {
    const noteRes = normalizeNoteText(body.noteText);
    if (!noteRes.ok) {
      return { status: 400, body: { ok: false, error: noteRes.error } };
    }
    patch.note_text = noteRes.value;
  }

  let effectiveTargetType = existing.target_type;
  if (body.targetType !== undefined) {
    const parsedType = normalizeTargetType(body.targetType);
    if (!parsedType) {
      return {
        status: 400,
        body: {
          ok: false,
          error: 'Invalid targetType. Must be one of: standalone, script, storyboard, idea.',
        },
      };
    }
    patch.target_type = parsedType;
    effectiveTargetType = parsedType;
  }

  if (effectiveTargetType === 'standalone' || effectiveTargetType === 'idea') {
    if (body.targetType !== undefined || body.targetId !== undefined || body.targetLabel !== undefined) {
      patch.target_id = null;
      patch.target_label = null;
    }
  } else {
    if (body.targetId !== undefined) {
      patch.target_id = normalizeOptionalTargetField(body.targetId, 160);
    }
    if (body.targetLabel !== undefined) {
      patch.target_label = normalizeOptionalTargetField(body.targetLabel, 240);
    }
  }

  if (body.tags !== undefined) {
    patch.tags = normalizeImageNoteTags(body.tags);
  }

  const updated = await repo.updateByIdAndUser({
    id: cleanId,
    userId,
    patch,
  });
  if (!updated) {
    return { status: 404, body: { ok: false, error: 'Image note not found.' } };
  }

  return { status: 200, body: { ok: true, note: updated } };
}

export async function deleteImageNoteService(
  verifiedUserId: string,
  noteId: string,
  deps: ImageNotesDeps = {}
): Promise<
  | { status: 200; body: { ok: true } }
  | { status: 400 | 401 | 403 | 404 | 503; body: { ok: false; error: string } }
> {
  const userId = String(verifiedUserId || '').trim();
  if (!userId) {
    return { status: 401, body: { ok: false, error: 'Unauthorized: Sign in required.' } };
  }

  const cleanId = String(noteId || '').trim();
  if (!cleanId) {
    return { status: 400, body: { ok: false, error: 'Image note id is required.' } };
  }

  const repo = resolveRepo(deps);
  if (!repo) {
    return {
      status: 503,
      body: { ok: false, error: 'Image Notes database is not configured on this server.' },
    };
  }

  const existing = await repo.findById(cleanId);
  if (!existing) {
    return { status: 404, body: { ok: false, error: 'Image note not found.' } };
  }
  if (existing.user_id !== userId) {
    return { status: 403, body: { ok: false, error: 'Forbidden: You do not own this image note.' } };
  }

  const deleted = await repo.deleteByIdAndUser({ id: cleanId, userId });
  if (!deleted) {
    return { status: 404, body: { ok: false, error: 'Image note not found.' } };
  }

  const deleteR2Fn = deps.deleteR2Fn ?? deleteImageNoteFromR2;
  await deleteR2Fn({ r2Key: existing.image_r2_key });

  return { status: 200, body: { ok: true } };
}

export async function getImageNoteBinaryService(
  verifiedUserId: string,
  noteId: string,
  deps: ImageNotesDeps = {}
): Promise<
  | { status: 200; buffer: Buffer; mimeType: AllowedImageNoteMimeType }
  | { status: 400 | 401 | 403 | 404 | 502 | 503; error: string }
> {
  const userId = String(verifiedUserId || '').trim();
  if (!userId) {
    return { status: 401, error: 'Unauthorized: Sign in required.' };
  }

  const cleanId = String(noteId || '').trim();
  if (!cleanId) {
    return { status: 400, error: 'Image note id is required.' };
  }

  const repo = resolveRepo(deps);
  if (!repo) {
    return { status: 503, error: 'Image Notes database is not configured on this server.' };
  }

  const existing = await repo.findById(cleanId);
  if (!existing) {
    return { status: 404, error: 'Image note not found.' };
  }
  if (existing.user_id !== userId) {
    return { status: 403, error: 'Forbidden: You do not own this image note.' };
  }

  const fetchR2Fn = deps.fetchR2Fn ?? fetchImageNoteBufferFromR2;
  const fetched = await fetchR2Fn({
    r2Key: existing.image_r2_key,
    imageUrl: existing.image_url,
  });

  if (!fetched.ok) {
    return { status: 502, error: fetched.error };
  }

  const validMime: AllowedImageNoteMimeType =
    existing.mime_type === 'image/png' || existing.mime_type === 'image/webp'
      ? existing.mime_type
      : 'image/jpeg';

  return { status: 200, buffer: fetched.buffer, mimeType: validMime };
}

function extractVerifiedUserId(req: AuthRequest): string {
  return String(req.verifiedActor?.id || req.verifiedActor?.uid || req.user?.uid || '').trim();
}

export function createImageNotesRouter(deps: ImageNotesDeps = {}) {
  const router = express.Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_IMAGE_NOTE_BYTES,
      files: 1,
    },
  });

  const handleMulterUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single('image')(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            ok: false,
            error: 'Image exceeds the 10 MB maximum file size limit.',
          });
        }
        return res.status(400).json({ ok: false, error: sanitizeServiceError(err.message) });
      }
      return res.status(400).json({ ok: false, error: sanitizeServiceError(err) });
    });
  };

  // 1. GET /api/image-notes?profileId=...&targetType=...&targetId=...
  router.get('/', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const userId = extractVerifiedUserId(req);
      const outcome = await listImageNotesService(
        userId,
        {
          profileId: req.query.profileId,
          targetType: req.query.targetType,
          targetId: req.query.targetId,
        },
        deps
      );
      return res.status(outcome.status).json(outcome.body);
    } catch (err) {
      console.error('[imageNotes] GET / error:', sanitizeServiceError(err));
      return res.status(500).json({ ok: false, error: 'Failed to load image notes.' });
    }
  });

  // 2. POST /api/image-notes (multipart/form-data)
  router.post(
    '/',
    requireVerifiedUserOrGuest,
    handleMulterUpload,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = extractVerifiedUserId(req);
        const body = (req.body || {}) as Record<string, unknown>;
        const outcome = await createImageNoteService(
          userId,
          {
            fileBuffer: req.file?.buffer,
            profileId: body.profileId,
            noteText: body.noteText,
            targetType: body.targetType,
            targetId: body.targetId,
            targetLabel: body.targetLabel,
            tags: body.tags,
          },
          deps
        );
        return res.status(outcome.status).json(outcome.body);
      } catch (err) {
        console.error('[imageNotes] POST / error:', sanitizeServiceError(err));
        return res.status(500).json({ ok: false, error: 'Failed to save image note.' });
      }
    }
  );

  // 3. PATCH /api/image-notes/:id
  router.patch('/:id', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const userId = extractVerifiedUserId(req);
      const id = String(req.params.id || '').trim();
      if (!deps.repo && !UUID_REGEX.test(id)) {
        return res.status(400).json({ ok: false, error: 'Invalid image note id format.' });
      }
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const outcome = await updateImageNoteService(userId, id, body, deps);
      return res.status(outcome.status).json(outcome.body);
    } catch (err) {
      console.error('[imageNotes] PATCH /:id error:', sanitizeServiceError(err));
      return res.status(500).json({ ok: false, error: 'Failed to update image note.' });
    }
  });

  // 4. DELETE /api/image-notes/:id
  router.delete('/:id', requireVerifiedUserOrGuest, async (req: AuthRequest, res: Response) => {
    try {
      const userId = extractVerifiedUserId(req);
      const id = String(req.params.id || '').trim();
      if (!deps.repo && !UUID_REGEX.test(id)) {
        return res.status(400).json({ ok: false, error: 'Invalid image note id format.' });
      }
      const outcome = await deleteImageNoteService(userId, id, deps);
      return res.status(outcome.status).json(outcome.body);
    } catch (err) {
      console.error('[imageNotes] DELETE /:id error:', sanitizeServiceError(err));
      return res.status(500).json({ ok: false, error: 'Failed to delete image note.' });
    }
  });

  // 5. GET /api/image-notes/:id/image
  router.get(
    '/:id/image',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      try {
        const userId = extractVerifiedUserId(req);
        const id = String(req.params.id || '').trim();
        if (!deps.repo && !UUID_REGEX.test(id)) {
          return res.status(400).json({ ok: false, error: 'Invalid image note id format.' });
        }
        const outcome = await getImageNoteBinaryService(userId, id, deps);
        if (outcome.status !== 200) {
          return res.status(outcome.status).json({ ok: false, error: outcome.error });
        }
        res.status(200);
        res.setHeader('Content-Type', outcome.mimeType);
        res.setHeader('Content-Length', String(outcome.buffer.byteLength));
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.end(outcome.buffer);
      } catch (err) {
        console.error('[imageNotes] GET /:id/image error:', sanitizeServiceError(err));
        return res.status(500).json({ ok: false, error: 'Failed to stream image.' });
      }
    }
  );

  return router;
}
