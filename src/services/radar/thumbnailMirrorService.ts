import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isAllowedMediaSourceHost,
  isValidImageMagicBytes,
  MAX_IMAGE_BYTES,
  uploadValidatedThumbBufferToR2,
} from '../r2Media.ts';
import { readResponseBufferWithLimit, safeFetchPublicUrl, type DnsLookupFn } from '../../utils/ssrfGuard.ts';
import { getSupabaseAdminClient } from '../reelsDatabaseService.ts';

export const RADAR_THUMB_MIRROR_CONCURRENCY = 6;
export const RADAR_THUMB_FETCH_TIMEOUT_MS = 5_000;
export const RADAR_THUMB_MIN_VALID_BYTES = 1_024;
export const RADAR_THUMB_R2_PREFIX = 'radar-thumbs';
export const RADAR_THUMB_IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const INSTAGRAM_EPHEMERAL_HOST_PATTERN =
  /(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$|scontent/i;

const inFlightThumbMirrors = new Set<string>();

export interface RadarThumbMirrorCandidate {
  shortcode: string;
  thumb_r2_url?: string | null;
  thumb_source_url?: string | null;
  thumbnail_url?: string | null;
}

export interface RadarThumbMirrorDependencies {
  supabase?: SupabaseClient | null;
  concurrency?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  uploadBufferImpl?: (params: {
    key: string;
    buffer: Buffer;
    contentType: string;
    cacheControl: string;
    timeoutMs: number;
  }) => Promise<string | null>;
  mirrorImageImpl?: (sourceUrl: string, key: string) => Promise<string | null>;
}

export interface RadarThumbMirrorSingleResult {
  shortcode: string;
  ok: boolean;
  r2Url: string | null;
  reason?:
    | 'already_mirrored'
    | 'in_flight'
    | 'missing_source'
    | 'http_error'
    | 'invalid_content_type'
    | 'payload_too_small'
    | 'invalid_image_bytes'
    | 'upload_failed'
    | 'fetch_error';
}

export interface RadarThumbMirrorBatchResult {
  enqueuedShortcodes: string[];
  mirroredUrls: Record<string, string>;
  failedShortcodes: string[];
  skippedShortcodes: string[];
}

export function clearRadarThumbMirrorStateForTests(): void {
  inFlightThumbMirrors.clear();
}

export function getRadarThumbMirrorInFlightCountForTests(): number {
  return inFlightThumbMirrors.size;
}

export function hasVerifiedR2ThumbUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (INSTAGRAM_EPHEMERAL_HOST_PATTERN.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function resolveExtensionFromContentType(contentType: string): 'jpg' | 'webp' | 'png' {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/webp') return 'webp';
  if (ct === 'image/png') return 'png';
  return 'jpg';
}

export function sanitizeRadarThumbShortcode(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '');
}

export async function mirrorSingleRadarThumbnailToR2(
  candidate: RadarThumbMirrorCandidate,
  deps?: RadarThumbMirrorDependencies
): Promise<RadarThumbMirrorSingleResult> {
  const shortcode = sanitizeRadarThumbShortcode(candidate.shortcode);
  if (!shortcode) {
    return { shortcode: '', ok: false, r2Url: null, reason: 'missing_source' };
  }
  if (hasVerifiedR2ThumbUrl(candidate.thumb_r2_url)) {
    return {
      shortcode,
      ok: true,
      r2Url: String(candidate.thumb_r2_url).trim(),
      reason: 'already_mirrored',
    };
  }

  const sourceUrl = [candidate.thumb_source_url, candidate.thumbnail_url, candidate.thumb_r2_url]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .find((u) => /^https?:\/\//i.test(u) && !hasVerifiedR2ThumbUrl(u));

  if (!sourceUrl) {
    return { shortcode, ok: false, r2Url: null, reason: 'missing_source' };
  }

  if (inFlightThumbMirrors.has(shortcode)) {
    return { shortcode, ok: false, r2Url: null, reason: 'in_flight' };
  }

  inFlightThumbMirrors.add(shortcode);
  const timeoutMs = Math.max(1_000, Math.min(10_000, deps?.timeoutMs ?? RADAR_THUMB_FETCH_TIMEOUT_MS));

  try {
    let r2Url: string | null = null;

    if (deps?.mirrorImageImpl) {
      const key = `${RADAR_THUMB_R2_PREFIX}/${shortcode}.jpg`;
      r2Url = await deps.mirrorImageImpl(sourceUrl, key);
      if (!r2Url) {
        return { shortcode, ok: false, r2Url: null, reason: 'upload_failed' };
      }
    } else {
      const { response } = await safeFetchPublicUrl(sourceUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://www.instagram.com/',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        maxRedirects: 5,
        timeoutMs,
        fetchImpl: deps?.fetchImpl,
        dnsLookup: deps?.dnsLookup,
        allowedHostCheck: isAllowedMediaSourceHost,
      });

      if (!response.ok) {
        return { shortcode, ok: false, r2Url: null, reason: 'http_error' };
      }

      const contentType = (response.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('image/')) {
        return { shortcode, ok: false, r2Url: null, reason: 'invalid_content_type' };
      }

      const buffer = await readResponseBufferWithLimit(response, MAX_IMAGE_BYTES);
      if (!buffer || buffer.byteLength <= RADAR_THUMB_MIN_VALID_BYTES) {
        return { shortcode, ok: false, r2Url: null, reason: 'payload_too_small' };
      }

      if (!isValidImageMagicBytes(buffer)) {
        return { shortcode, ok: false, r2Url: null, reason: 'invalid_image_bytes' };
      }

      const ext = resolveExtensionFromContentType(contentType);
      const key = `${RADAR_THUMB_R2_PREFIX}/${shortcode}.${ext}`;

      if (deps?.uploadBufferImpl) {
        r2Url = await deps.uploadBufferImpl({
          key,
          buffer,
          contentType,
          cacheControl: RADAR_THUMB_IMMUTABLE_CACHE_CONTROL,
          timeoutMs,
        });
      } else {
        r2Url = await uploadValidatedThumbBufferToR2({
          key,
          buffer,
          contentType,
          cacheControl: RADAR_THUMB_IMMUTABLE_CACHE_CONTROL,
          timeoutMs,
          fetchImpl: deps?.fetchImpl,
        });
      }

      if (!r2Url) {
        return { shortcode, ok: false, r2Url: null, reason: 'upload_failed' };
      }
    }

    const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
    if (supabase && r2Url) {
      try {
        await supabase
          .from('global_reels')
          .update({
            thumb_r2_url: r2Url,
            updated_at: new Date().toISOString(),
          })
          .eq('shortcode', shortcode);
      } catch {
        // Non-fatal: R2 object is already safely cached
      }
    }

    return { shortcode, ok: true, r2Url };
  } catch {
    return { shortcode, ok: false, r2Url: null, reason: 'fetch_error' };
  } finally {
    inFlightThumbMirrors.delete(shortcode);
  }
}

export async function mirrorRadarThumbnailsBatch(
  candidates: RadarThumbMirrorCandidate[],
  deps?: RadarThumbMirrorDependencies
): Promise<RadarThumbMirrorBatchResult> {
  const mirroredUrls: Record<string, string> = {};
  const failedShortcodes: string[] = [];
  const skippedShortcodes: string[] = [];

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { enqueuedShortcodes: [], mirroredUrls, failedShortcodes, skippedShortcodes };
  }

  const dedupedQueue: RadarThumbMirrorCandidate[] = [];
  const seen = new Set<string>();
  for (const row of candidates) {
    const code = sanitizeRadarThumbShortcode(row.shortcode);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    if (hasVerifiedR2ThumbUrl(row.thumb_r2_url) || inFlightThumbMirrors.has(code)) {
      skippedShortcodes.push(code);
      continue;
    }
    const hasRawSource = [row.thumb_source_url, row.thumbnail_url, row.thumb_r2_url].some(
      (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()) && !hasVerifiedR2ThumbUrl(u)
    );
    if (!hasRawSource) {
      skippedShortcodes.push(code);
      continue;
    }
    dedupedQueue.push({ ...row, shortcode: code });
  }

  const enqueuedShortcodes = dedupedQueue.map((item) => item.shortcode);
  if (dedupedQueue.length === 0) {
    return { enqueuedShortcodes, mirroredUrls, failedShortcodes, skippedShortcodes };
  }

  const concurrency = Math.max(
    1,
    Math.min(RADAR_THUMB_MIRROR_CONCURRENCY, deps?.concurrency ?? RADAR_THUMB_MIRROR_CONCURRENCY)
  );
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < dedupedQueue.length) {
      const idx = cursor;
      cursor += 1;
      const item = dedupedQueue[idx];
      if (!item) break;
      const outcome = await mirrorSingleRadarThumbnailToR2(item, deps);
      if (outcome.ok && outcome.r2Url) {
        mirroredUrls[item.shortcode] = outcome.r2Url;
      } else if (outcome.reason !== 'already_mirrored' && outcome.reason !== 'in_flight') {
        failedShortcodes.push(item.shortcode);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, dedupedQueue.length) }, () => worker())
  );

  return { enqueuedShortcodes, mirroredUrls, failedShortcodes, skippedShortcodes };
}

export function enqueueRadarThumbnailsForR2Mirror(
  candidates: RadarThumbMirrorCandidate[],
  deps?: RadarThumbMirrorDependencies
): string[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const eligible: RadarThumbMirrorCandidate[] = [];
  const seen = new Set<string>();
  for (const row of candidates) {
    const code = sanitizeRadarThumbShortcode(row.shortcode);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    if (hasVerifiedR2ThumbUrl(row.thumb_r2_url) || inFlightThumbMirrors.has(code)) continue;
    const hasRawSource = [row.thumb_source_url, row.thumbnail_url, row.thumb_r2_url].some(
      (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()) && !hasVerifiedR2ThumbUrl(u)
    );
    if (!hasRawSource) continue;
    eligible.push({ ...row, shortcode: code });
  }
  if (eligible.length === 0) return [];

  void mirrorRadarThumbnailsBatch(eligible, deps).catch(() => undefined);
  return eligible.map((r) => r.shortcode);
}

export function enqueueValidatedThumbBufferForR2Persist(params: {
  shortcode: string;
  buffer: Buffer;
  contentType: string;
  supabase?: SupabaseClient | null;
  onMirrored?: (r2Url: string) => void;
}): boolean {
  const shortcode = sanitizeRadarThumbShortcode(params.shortcode);
  if (!shortcode || inFlightThumbMirrors.has(shortcode)) return false;
  if (!params.buffer || params.buffer.byteLength <= RADAR_THUMB_MIN_VALID_BYTES) return false;
  if (!params.contentType.toLowerCase().startsWith('image/')) return false;
  if (!isValidImageMagicBytes(params.buffer)) return false;

  inFlightThumbMirrors.add(shortcode);
  const ext = resolveExtensionFromContentType(params.contentType);
  const key = `${RADAR_THUMB_R2_PREFIX}/${shortcode}.${ext}`;

  void (async () => {
    try {
      const r2Url = await uploadValidatedThumbBufferToR2({
        key,
        buffer: params.buffer,
        contentType: params.contentType,
        cacheControl: RADAR_THUMB_IMMUTABLE_CACHE_CONTROL,
        timeoutMs: RADAR_THUMB_FETCH_TIMEOUT_MS,
      });
      if (!r2Url) return;
      params.onMirrored?.(r2Url);
      const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
      if (supabase) {
        await supabase
          .from('global_reels')
          .update({
            thumb_r2_url: r2Url,
            updated_at: new Date().toISOString(),
          })
          .eq('shortcode', shortcode);
      }
    } catch {
      // Non-fatal background backfill
    } finally {
      inFlightThumbMirrors.delete(shortcode);
    }
  })();

  return true;
}
