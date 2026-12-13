import {
  buildR2PublicUrl,
  getR2Config,
  getR2TlsCircuitStatus,
  isAllowedMediaSourceHost,
  sanitizeR2Key,
  uploadVideoBufferToR2,
} from '../src/services/r2Media.ts';
import {
  isSafePublicUrl,
  readResponseBufferWithLimit,
  safeFetchPublicUrl,
  type DnsLookupFn,
} from '../src/utils/ssrfGuard.ts';
import {
  buildCleanUpstreamVideoHeaders,
  unescapeInstagramMediaUrl,
} from './reelMediaResolver.ts';

export const MAX_MIRROR_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB cap for background R2 mirroring
export const MAX_CONCURRENT_R2_VIDEO_MIRRORS = 3;
export const R2_MIRROR_HEADER_TIMEOUT_MS = 12_000;

const R2_HEAD_POSITIVE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const R2_HEAD_NEGATIVE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const R2_HEAD_TIMEOUT_MS = 1_500;
const R2_HEAD_MAX_ENTRIES = 1_000;

interface R2HeadCacheEntry {
  exists: boolean;
  url: string;
  expiresAt: number;
}

const r2PublicHeadCache = new Map<string, R2HeadCacheEntry>();

export function markPublicR2VideoKnownPresent(
  shortcode: string,
  r2Url?: string,
  nowMs = Date.now(),
  env: NodeJS.ProcessEnv = process.env
): void {
  const cleanCode = String(shortcode || '').trim();
  if (!cleanCode) return;
  const resolvedUrl =
    (typeof r2Url === 'string' && r2Url.trim()) ||
    buildR2PublicUrl(sanitizeR2Key(`videos/${cleanCode}.mp4`), env);
  r2PublicHeadCache.set(cleanCode, {
    exists: true,
    url: resolvedUrl,
    expiresAt: nowMs + R2_HEAD_POSITIVE_TTL_MS,
  });
  if (r2PublicHeadCache.size > R2_HEAD_MAX_ENTRIES) {
    const oldest = r2PublicHeadCache.keys().next().value;
    if (oldest) r2PublicHeadCache.delete(oldest);
  }
}

export function clearR2VideoMirrorCachesForTests(): void {
  r2PublicHeadCache.clear();
  mirrorQueue.length = 0;
  queuedOrActiveShortcodes.clear();
  recentlyMirroredUrls.clear();
  activeMirrorWorkers = 0;
}

/**
 * Fast cached HEAD check against the public Cloudflare R2 edge URL (`videos/${shortcode}.mp4`).
 * Lets `/stream` and `/resolve` short-circuit straight to R2 even if Supabase hasn't persisted
 * `video_r2_url` yet.
 */
export async function checkPublicR2VideoExists(
  shortcode: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    bypassCache?: boolean;
  }
): Promise<string | null> {
  const cleanCode = String(shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(cleanCode)) return null;

  const env = options?.env ?? process.env;
  const cfg = getR2Config(env);
  if (!cfg.publicBaseUrl) return null;

  const nowMs = options?.nowMs ?? Date.now();
  if (!options?.bypassCache) {
    const cached = r2PublicHeadCache.get(cleanCode);
    if (cached && cached.expiresAt > nowMs) {
      return cached.exists ? cached.url : null;
    }
  }

  const publicUrl = buildR2PublicUrl(sanitizeR2Key(`videos/${cleanCode}.mp4`), env);
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), R2_HEAD_TIMEOUT_MS);

  try {
    const resp = await fetchFn(publicUrl, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const contentLen = Number(resp.headers.get('content-length') || '0');
    const exists =
      resp.ok &&
      (!ct || ct.startsWith('video/') || ct.includes('octet-stream')) &&
      (!Number.isFinite(contentLen) || contentLen === 0 || contentLen > 1024);

    r2PublicHeadCache.set(cleanCode, {
      exists,
      url: publicUrl,
      expiresAt: nowMs + (exists ? R2_HEAD_POSITIVE_TTL_MS : R2_HEAD_NEGATIVE_TTL_MS),
    });
    return exists ? publicUrl : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function isValidMp4ContentOrMagic(contentType: string, buffer: Buffer): boolean {
  const normalizedCt = (contentType || '').split(';')[0].trim().toLowerCase();
  if (normalizedCt.startsWith('video/')) {
    return true;
  }
  if (
    normalizedCt &&
    normalizedCt !== 'application/octet-stream' &&
    normalizedCt !== 'binary/octet-stream'
  ) {
    return false;
  }
  // ISO Base Media / MP4 files carry an `ftyp` box header at byte offset 4
  if (buffer.byteLength >= 12) {
    const boxType = buffer.subarray(4, 8).toString('ascii');
    if (boxType === 'ftyp' || boxType === 'moov' || boxType === 'mdat') {
      return true;
    }
  }
  return false;
}

export interface EnqueueReelMirrorOptions {
  sourceUrl?: string | null;
  resolveSourceUrl?: () => Promise<string | null>;
  onMirrored?: (shortcode: string, r2Url: string) => Promise<void> | void;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  uploadBufferFn?: typeof uploadVideoBufferToR2;
  maxBytes?: number;
  forceOverwrite?: boolean;
}

interface MirrorTask {
  shortcode: string;
  options: EnqueueReelMirrorOptions;
  resolve: (r2Url: string | null) => void;
}

const mirrorQueue: MirrorTask[] = [];
const queuedOrActiveShortcodes = new Map<string, Promise<string | null>>();
const recentlyMirroredUrls = new Map<string, { url: string; expiresAt: number }>();
let activeMirrorWorkers = 0;

export function getR2VideoMirrorQueueStats(): {
  active: number;
  queued: number;
  inFlightCount: number;
} {
  return {
    active: activeMirrorWorkers,
    queued: mirrorQueue.length,
    inFlightCount: queuedOrActiveShortcodes.size,
  };
}

async function executeMirrorTask(
  shortcode: string,
  options: EnqueueReelMirrorOptions
): Promise<string | null> {
  const env = options.env ?? process.env;
  const r2Cfg = getR2Config(env);
  if (
    !r2Cfg.configured ||
    (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)
  ) {
    return null;
  }

  let candidateUrl = unescapeInstagramMediaUrl(options.sourceUrl || '');
  if (!candidateUrl && options.resolveSourceUrl) {
    try {
      candidateUrl = unescapeInstagramMediaUrl((await options.resolveSourceUrl()) || '');
    } catch {
      return null;
    }
  }
  if (!candidateUrl) return null;

  // Already an R2 URL -> mark present and notify callback
  if (candidateUrl.startsWith(`${r2Cfg.publicBaseUrl}/`)) {
    markPublicR2VideoKnownPresent(shortcode, candidateUrl, Date.now(), env);
    await options.onMirrored?.(shortcode, candidateUrl);
    return candidateUrl;
  }

  const safeUrl = await isSafePublicUrl(candidateUrl, {
    dnsLookup: options.dnsLookup,
    allowedHostCheck: isAllowedMediaSourceHost,
  });
  if (!safeUrl) {
    return null;
  }

  const maxBytes = options.maxBytes ?? MAX_MIRROR_VIDEO_BYTES;

  try {
    const { response } = await safeFetchPublicUrl(candidateUrl, {
      method: 'GET',
      headers: buildCleanUpstreamVideoHeaders(),
      maxRedirects: 5,
      timeoutMs: R2_MIRROR_HEADER_TIMEOUT_MS,
      fetchImpl: options.fetchImpl,
      dnsLookup: options.dnsLookup,
      allowedHostCheck: isAllowedMediaSourceHost,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const contentType = (response.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    // Reject obvious non-video responses before downloading body bytes
    if (
      contentType &&
      !contentType.startsWith('video/') &&
      contentType !== 'application/octet-stream' &&
      contentType !== 'binary/octet-stream'
    ) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const declaredLength = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const buffer = await readResponseBufferWithLimit(response, maxBytes);
    if (!buffer || buffer.byteLength === 0) {
      return null;
    }
    if (!isValidMp4ContentOrMagic(contentType, buffer)) {
      return null;
    }

    const uploadFn = options.uploadBufferFn ?? uploadVideoBufferToR2;
    const uploadedUrl = await uploadFn({
      buffer,
      shortcode,
      env,
      fetchImpl: options.fetchImpl,
    });
    if (!uploadedUrl) return null;

    markPublicR2VideoKnownPresent(shortcode, uploadedUrl, Date.now(), env);
    recentlyMirroredUrls.set(shortcode, {
      url: uploadedUrl,
      expiresAt: Date.now() + R2_HEAD_POSITIVE_TTL_MS,
    });

    if (options.onMirrored) {
      try {
        await options.onMirrored(shortcode, uploadedUrl);
      } catch {
        // Non-fatal: R2 object is already safely stored
      }
    }
    return uploadedUrl;
  } catch {
    return null;
  }
}

function pumpMirrorQueue(): void {
  while (activeMirrorWorkers < MAX_CONCURRENT_R2_VIDEO_MIRRORS && mirrorQueue.length > 0) {
    const task = mirrorQueue.shift();
    if (!task) break;
    activeMirrorWorkers += 1;

    const run = executeMirrorTask(task.shortcode, task.options);
    const finalize = (result: string | null) => {
      activeMirrorWorkers = Math.max(0, activeMirrorWorkers - 1);
      task.resolve(result);
      pumpMirrorQueue();
    };
    run.then(
      (url) => finalize(url),
      () => finalize(null)
    );
  }
}

/**
 * Non-blocking, concurrency-limited (max 3) background R2 video mirror queue.
 * - Deduplicates by `shortcode` while queued or in-flight.
 * - Skips files > 25 MB or non-video responses.
 * - Uploads to `videos/${shortcode}.mp4` with `ContentType: "video/mp4"` and immutable caching.
 * - Persists `video_r2_url` via `options.onMirrored` once complete.
 * - Never rejects (safe for fire-and-forget usage across routes).
 */
export function enqueueReelVideoMirrorToR2(
  shortcode: string,
  options: EnqueueReelMirrorOptions
): Promise<string | null> {
  const cleanCode = String(shortcode || '').trim();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(cleanCode)) {
    return Promise.resolve(null);
  }

  if (options.forceOverwrite) {
    recentlyMirroredUrls.delete(cleanCode);
    r2PublicHeadCache.delete(cleanCode);
  } else {
    const cachedRecent = recentlyMirroredUrls.get(cleanCode);
    if (cachedRecent && cachedRecent.expiresAt > Date.now()) {
      return Promise.resolve(cachedRecent.url);
    }
  }

  const existing = queuedOrActiveShortcodes.get(cleanCode);
  if (existing) {
    return existing;
  }

  const env = options.env ?? process.env;
  const r2Cfg = getR2Config(env);
  if (
    !r2Cfg.configured ||
    (!r2Cfg.workerConfigured && getR2TlsCircuitStatus(r2Cfg.endpoint, env).tripped)
  ) {
    return Promise.resolve(null);
  }

  let resolveOuter!: (r2Url: string | null) => void;
  const promise = new Promise<string | null>((resolve) => {
    resolveOuter = resolve;
  });

  queuedOrActiveShortcodes.set(cleanCode, promise);
  const cleanupMap = () => {
    if (queuedOrActiveShortcodes.get(cleanCode) === promise) {
      queuedOrActiveShortcodes.delete(cleanCode);
    }
  };
  promise.then(cleanupMap, cleanupMap);

  mirrorQueue.push({
    shortcode: cleanCode,
    options,
    resolve: resolveOuter,
  });
  pumpMirrorQueue();

  return promise;
}
