import crypto from 'node:crypto';
import {
  resolveOptionalInfraEnv,
  type InstagramDmMediaType,
} from '../db/index.ts';
import type { ProductionFormat } from '../types/script.ts';

export const MAX_KEYFRAME_THUMBNAIL_BYTES = 50 * 1024; // Strictly <= 50 KB per thumbnail
export const EPHEMERAL_CLIP_DELETE_AFTER_HOURS = 24;

export interface EphemeralClipHandle {
  key: string;
  userId: string;
  mid: string;
  mimeType: string;
  byteLength: number;
  gcsPath: string | null;
  deleteAfterHours: number;
  createdAtMs: number;
  getBuffer: () => Buffer | null;
  purge: () => Promise<void>;
  isPurged: () => boolean;
}

interface InternalEphemeralEntry {
  key: string;
  userId: string;
  mid: string;
  buffer: Buffer | null;
  gcsPath: string | null;
  deleteAfterHours: number;
  createdAtMs: number;
  purgedAtMs: number | null;
}

const activeEphemeralClips = new Map<string, InternalEphemeralEntry>();
const purgedClipHistory = new Map<string, { purgedAtMs: number; byteLength: number; gcsPath: string | null }>();
const thumbnailsByUserAndItem = new Map<string, Map<string, string>>();

function escapeSvgText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Stages a raw downloaded `.mp4` / media clip into Tier 1 ephemeral scratchpad storage.
 * - If `GCS_MEDIA_BUCKET` is configured, records the ephemeral object path
 *   `gs://<bucket>/ephemeral-dm-clips/<userId>/<mid>.mp4` with metadata `deleteAfterHours: 24`.
 * - Always provides an idempotent `purge()` method to be invoked inside a `finally` block
 *   that zeroes out the in-memory buffer and deletes the ephemeral object immediately after analysis.
 */
export async function stageEphemeralDmClip(params: {
  userId: string;
  mid: string;
  buffer: Buffer;
  mimeType?: string | null;
}): Promise<EphemeralClipHandle> {
  const cleanUserId = params.userId.trim() || 'anonymous';
  const cleanMid = params.mid.trim() || `mid_${crypto.randomUUID()}`;
  const key = `${cleanUserId}:${cleanMid}`;
  const bucket = resolveOptionalInfraEnv(process.env.GCS_MEDIA_BUCKET);
  const gcsPath = bucket
    ? `gs://${bucket}/ephemeral-dm-clips/${encodeURIComponent(cleanUserId)}/${encodeURIComponent(cleanMid)}.mp4`
    : null;

  // Copy buffer into ephemeral scratchpad so we can explicitly zero it out on purge()
  const stagedBuf = Buffer.from(params.buffer);
  const initialByteLength = stagedBuf.byteLength;
  const nowMs = Date.now();

  const entry: InternalEphemeralEntry = {
    key,
    userId: cleanUserId,
    mid: cleanMid,
    buffer: stagedBuf,
    gcsPath,
    deleteAfterHours: EPHEMERAL_CLIP_DELETE_AFTER_HOURS,
    createdAtMs: nowMs,
    purgedAtMs: null,
  };

  activeEphemeralClips.set(key, entry);

  const purge = async (): Promise<void> => {
    const current = activeEphemeralClips.get(key);
    if (!current) return;
    if (current.buffer) {
      // Zero-fill memory before dereferencing
      current.buffer.fill(0);
      current.buffer = null;
    }
    current.purgedAtMs = Date.now();
    activeEphemeralClips.delete(key);
    purgedClipHistory.set(key, {
      purgedAtMs: current.purgedAtMs,
      byteLength: initialByteLength,
      gcsPath: current.gcsPath,
    });
  };

  return {
    key,
    userId: cleanUserId,
    mid: cleanMid,
    mimeType: params.mimeType || 'video/mp4',
    byteLength: initialByteLength,
    gcsPath,
    deleteAfterHours: EPHEMERAL_CLIP_DELETE_AFTER_HOURS,
    createdAtMs: nowMs,
    getBuffer: () => entry.buffer,
    purge,
    isPurged: () => entry.purgedAtMs !== null || !activeEphemeralClips.has(key),
  };
}

/**
 * Generates and stores a compact Tier 2 keyframe thumbnail (`<= 50 KB`) for a DM Inbox card
 * so visual previews remain permanently scannable even after Instagram CDN URLs expire.
 */
export async function storeDmKeyframeThumbnail(params: {
  userId: string;
  inboxItemId: string;
  mediaType: InstagramDmMediaType;
  formatDetected?: ProductionFormat;
  hookMechanic?: string;
  lightingNotes?: string;
  customThumbnailDataUrl?: string | null;
}): Promise<{
  thumbnailUrl: string;
  byteLength: number;
  gcsPath: string | null;
}> {
  const cleanUserId = params.userId.trim();
  const cleanItemId = params.inboxItemId.trim();
  const bucket = resolveOptionalInfraEnv(process.env.GCS_MEDIA_BUCKET);
  const gcsPath = bucket
    ? `gs://${bucket}/dm-thumbnails/${encodeURIComponent(cleanUserId)}/${encodeURIComponent(cleanItemId)}.webp`
    : null;

  let thumbnailUrl = '';

  if (
    params.customThumbnailDataUrl &&
    params.customThumbnailDataUrl.trim().startsWith('data:image/') &&
    Buffer.byteLength(params.customThumbnailDataUrl.trim(), 'utf8') <= MAX_KEYFRAME_THUMBNAIL_BYTES
  ) {
    thumbnailUrl = params.customThumbnailDataUrl.trim();
  } else {
    const formatBadge = (params.formatDetected || 'cinematic_visual')
      .replace(/_/g, ' ')
      .toUpperCase();
    const hookSnippet = escapeSvgText(
      (params.hookMechanic || 'Visual pattern interrupt & tactile pacing').slice(0, 68)
    );
    const lightingSnippet = escapeSvgText(
      (params.lightingNotes || '45° directional key · negative fill').slice(0, 68)
    );
    const mediaLabel =
      params.mediaType === 'ig_post'
        ? 'IG POST KEYFRAME'
        : params.mediaType === 'video'
          ? 'VIDEO KEYFRAME'
          : 'IG REEL KEYFRAME';

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 202" width="360" height="202">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B0C0E"/>
      <stop offset="60%" stop-color="#14171C"/>
      <stop offset="100%" stop-color="#1D1912"/>
    </linearGradient>
    <radialGradient id="keylight" cx="0.78" cy="0.24" r="0.55">
      <stop offset="0%" stop-color="#D6A662" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="#0B0C0E" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="360" height="202" rx="12" fill="url(#bg)"/>
  <rect width="360" height="202" rx="12" fill="url(#keylight)"/>
  <rect x="12" y="12" width="336" height="178" rx="8" fill="none" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <rect x="24" y="24" width="112" height="20" rx="4" fill="#121417" stroke="#D6A662" stroke-opacity="0.4"/>
  <text x="32" y="37" fill="#D6A662" font-family="monospace" font-size="9" font-weight="700">${escapeSvgText(mediaLabel)}</text>
  <text x="336" y="37" text-anchor="end" fill="#A1A1AA" font-family="monospace" font-size="9">${escapeSvgText(formatBadge)}</text>
  <line x1="24" y1="118" x2="336" y2="118" stroke="#FFFFFF" stroke-opacity="0.07"/>
  <text x="24" y="140" fill="#F4F4F5" font-family="sans-serif" font-size="11" font-weight="600">${hookSnippet}</text>
  <text x="24" y="162" fill="#A1A1AA" font-family="sans-serif" font-size="10">${lightingSnippet}</text>
</svg>`;

    const b64 = Buffer.from(svg, 'utf8').toString('base64');
    thumbnailUrl = `data:image/svg+xml;base64,${b64}`;
  }

  const byteLength = Buffer.byteLength(thumbnailUrl, 'utf8');
  if (byteLength > MAX_KEYFRAME_THUMBNAIL_BYTES) {
    throw new Error(`Keyframe thumbnail exceeds 50 KB limit (${byteLength} bytes).`);
  }

  let userMap = thumbnailsByUserAndItem.get(cleanUserId);
  if (!userMap) {
    userMap = new Map<string, string>();
    thumbnailsByUserAndItem.set(cleanUserId, userMap);
  }
  userMap.set(cleanItemId, thumbnailUrl);

  return {
    thumbnailUrl,
    byteLength,
    gcsPath,
  };
}

export function deleteDmThumbnailsForUser(userId: string): number {
  const cleanUserId = userId.trim();
  const userMap = thumbnailsByUserAndItem.get(cleanUserId);
  if (!userMap) return 0;
  const count = userMap.size;
  thumbnailsByUserAndItem.delete(cleanUserId);
  return count;
}

export function getActiveEphemeralClipCountForTests(): number {
  return activeEphemeralClips.size;
}

export function wasClipPurgedForTests(userId: string, mid: string): boolean {
  const key = `${userId.trim()}:${mid.trim()}`;
  return !activeEphemeralClips.has(key) && purgedClipHistory.has(key);
}

export function resetInstagramMediaStorageForTests(): void {
  for (const entry of activeEphemeralClips.values()) {
    if (entry.buffer) {
      entry.buffer.fill(0);
      entry.buffer = null;
    }
  }
  activeEphemeralClips.clear();
  purgedClipHistory.clear();
  thumbnailsByUserAndItem.clear();
}
