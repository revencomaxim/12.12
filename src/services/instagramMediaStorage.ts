import crypto from 'node:crypto';
import {
  resolveOptionalInfraEnv,
  type InstagramDmMediaType,
} from '../db/index.ts';
import type { ProductionFormat } from '../types/script.ts';
import type { DnsLookupFn } from '../utils/ssrfGuard.ts';
import { mirrorImageToR2 } from './r2Media.ts';
import {
  buildScrapeCreatorsPostPath,
  extractCanonicalInstagramShortcode,
  unescapeInstagramMediaUrl,
} from '../../server/reelMediaResolver.ts';
import {
  hasAnyScrapeCreatorsKey,
  scrapeCreatorsFetch,
} from '../../server/scrapeCreatorsPool.ts';
import {
  hasAnyIgProviderKey,
  hasNonScIgProviderConfigured,
  igGetPost,
  IgProviderError,
} from '../../server/services/igProviders/index.ts';

export const MAX_KEYFRAME_THUMBNAIL_BYTES = 50 * 1024; // Strictly <= 50 KB for inline data URLs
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
const purgedClipHistory = new Map<
  string,
  { purgedAtMs: number; byteLength: number; gcsPath: string | null }
>();
const thumbnailsByUserAndItem = new Map<string, Map<string, string>>();

function isUsableHttpImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const cleaned = unescapeInstagramMediaUrl(raw).trim();
  if (!cleaned) return false;
  return cleaned.startsWith('https://') || cleaned.startsWith('http://');
}

/**
 * Extracts the best real Instagram Reel / Post cover thumbnail URL from a ScrapeCreators response.
 */
export function extractReelCoverUrlFromPayload(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;

  const root = raw as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : null) as Record<
    string,
    unknown
  > | null;
  const itemsArr = Array.isArray(root.items)
    ? root.items
    : Array.isArray(data?.items)
      ? (data.items as unknown[])
      : [];

  const candidates: Array<Record<string, unknown>> = [];
  const pushIfObj = (val: unknown) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      candidates.push(val as Record<string, unknown>);
    }
  };

  pushIfObj(data?.xdt_shortcode_media);
  pushIfObj(data?.shortcode_media);
  pushIfObj(data?.item);
  pushIfObj(data?.media);
  pushIfObj(data?.post);
  pushIfObj(data);
  pushIfObj(root.xdt_shortcode_media);
  pushIfObj(root.shortcode_media);
  pushIfObj(root.item);
  pushIfObj(root.media);
  pushIfObj(root.post);
  pushIfObj(itemsArr[0]);
  pushIfObj(root);

  const directFields = [
    'display_url',
    'thumbnail_src',
    'thumbnail_url',
    'cover_frame_url',
    'image_url',
    'cover_url',
    'thumbnail',
    'og_image',
  ] as const;

  for (const obj of candidates) {
    for (const field of directFields) {
      const val = obj[field];
      if (isUsableHttpImageUrl(val)) {
        return unescapeInstagramMediaUrl(val);
      }
    }

    const imageVersions = obj.image_versions2 as { candidates?: Array<{ url?: unknown }> } | undefined;
    if (Array.isArray(imageVersions?.candidates)) {
      for (const c of imageVersions.candidates) {
        if (isUsableHttpImageUrl(c?.url)) {
          return unescapeInstagramMediaUrl(c.url);
        }
      }
    }

    const displayResources = obj.display_resources as Array<{ src?: unknown }> | undefined;
    if (Array.isArray(displayResources) && displayResources.length > 0) {
      const best = displayResources[displayResources.length - 1];
      if (isUsableHttpImageUrl(best?.src)) {
        return unescapeInstagramMediaUrl(best.src);
      }
    }

    const carousel = obj.carousel_media as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(carousel) && carousel.length > 0) {
      const firstSlide = carousel[0];
      const slideVersions = firstSlide?.image_versions2 as
        | { candidates?: Array<{ url?: unknown }> }
        | undefined;
      if (Array.isArray(slideVersions?.candidates)) {
        for (const c of slideVersions.candidates) {
          if (isUsableHttpImageUrl(c?.url)) {
            return unescapeInstagramMediaUrl(c.url);
          }
        }
      }
      if (isUsableHttpImageUrl(firstSlide?.display_url)) {
        return unescapeInstagramMediaUrl(firstSlide.display_url);
      }
    }
  }

  return null;
}

async function resolveCanonicalInstagramReelUrl(
  sourceUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ shortcode: string | null; canonicalUrl: string }> {
  const trimmed = sourceUrl.trim();
  const directShortcode = extractCanonicalInstagramShortcode(trimmed);
  if (directShortcode) {
    return {
      shortcode: directShortcode,
      canonicalUrl: `https://www.instagram.com/reel/${directShortcode}/`,
    };
  }

  // Handle Instagram `/share/reel/...` or `/share/p/...` redirect URLs safely
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') &&
      parsed.pathname.includes('/share/')
    ) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetchImpl(trimmed, {
          method: 'HEAD',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
        }).catch(() => null);
        const finalUrl = resp?.url || '';
        const redirectedCode = extractCanonicalInstagramShortcode(finalUrl);
        if (redirectedCode) {
          return {
            shortcode: redirectedCode,
            canonicalUrl: `https://www.instagram.com/reel/${redirectedCode}/`,
          };
        }
      } finally {
        clearTimeout(timeout);
      }
    }
  } catch {
    // non-URL or network failure — fall through
  }

  return { shortcode: null, canonicalUrl: trimmed };
}

/**
 * Resolves the real Instagram Reel / Post cover thumbnail via ScrapeCreators and mirrors it
 * permanently to Cloudflare R2 (`dm-thumbs/<safeKey>.jpg`).
 *
 * Returns `null` if the Reel is unavailable, private, deleted, or cannot be resolved.
 * Never generates a fake text-card SVG placeholder.
 */
export async function resolveAndMirrorDmReelThumbnail(params: {
  sourceUrl?: string | null;
  inboxItemId: string;
  mid?: string | null;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}): Promise<string | null> {
  const cleanSource = typeof params.sourceUrl === 'string' ? params.sourceUrl.trim() : '';
  if (!cleanSource || (!cleanSource.startsWith('https://') && !cleanSource.startsWith('http://'))) {
    return null;
  }

  if (!hasAnyIgProviderKey() && !hasAnyScrapeCreatorsKey()) {
    return null;
  }

  const fetchImpl = params.fetchImpl ?? fetch;

  try {
    const { shortcode, canonicalUrl } = await resolveCanonicalInstagramReelUrl(
      cleanSource,
      fetchImpl
    );

    let coverUrl: string | null = null;
    if (hasNonScIgProviderConfigured()) {
      try {
        const post = await igGetPost(canonicalUrl, { fetchImpl, timeoutMs: 12000 });
        coverUrl = post.thumbnailUrl ? unescapeInstagramMediaUrl(post.thumbnailUrl) : null;
      } catch (providerErr) {
        if (providerErr instanceof IgProviderError && providerErr.code === 'NOT_FOUND_OR_PRIVATE') {
          return null;
        }
        throw providerErr;
      }
    } else {
      const scPath = buildScrapeCreatorsPostPath(canonicalUrl);
      const scRes = await scrapeCreatorsFetch(scPath, {
        fetchImpl,
        timeoutMs: 12000,
      });

      if (!scRes.ok) {
        return null;
      }

      const payload = await scRes.json().catch(() => null);
      coverUrl = extractReelCoverUrlFromPayload(payload);
    }

    if (!coverUrl) {
      return null;
    }

    const safeIdentifier = (shortcode || params.inboxItemId || params.mid || 'reel')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    const r2Key = `dm-thumbs/${safeIdentifier || 'reel'}.jpg`;

    const mirroredUrl = await mirrorImageToR2(coverUrl, r2Key, {
      fetchImpl,
      dnsLookup: params.dnsLookup,
    });

    if (mirroredUrl) {
      return mirroredUrl;
    }

    // If R2 is unconfigured in local dev, fall back to the real resolved cover URL
    // (the client proxies external IG URLs via `/api/media-proxy` and handles errors cleanly).
    return coverUrl;
  } catch (err) {
    console.warn(
      '[InstagramMediaStorage] Failed to resolve real Reel cover thumbnail:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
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
 * Resolves and persists a real visual Reel cover thumbnail mirrored to Cloudflare R2.
 * Never generates a fake `IG REEL KEYFRAME` SVG card — returns `thumbnailUrl: null`
 * when no real cover image is available so the UI renders a clean film placeholder.
 */
export async function storeDmKeyframeThumbnail(params: {
  userId: string;
  inboxItemId: string;
  mediaType: InstagramDmMediaType;
  sourceUrl?: string | null;
  mid?: string | null;
  isSimulated?: boolean;
  formatDetected?: ProductionFormat;
  hookMechanic?: string;
  lightingNotes?: string;
  customThumbnailDataUrl?: string | null;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}): Promise<{
  thumbnailUrl: string | null;
  byteLength: number;
  gcsPath: string | null;
}> {
  const cleanUserId = params.userId.trim();
  const cleanItemId = params.inboxItemId.trim();
  const bucket = resolveOptionalInfraEnv(process.env.GCS_MEDIA_BUCKET);
  const gcsPath = bucket
    ? `gs://${bucket}/dm-thumbnails/${encodeURIComponent(cleanUserId)}/${encodeURIComponent(cleanItemId)}.webp`
    : null;

  let thumbnailUrl: string | null = null;

  const customRaw = params.customThumbnailDataUrl?.trim() || '';
  if (customRaw && !customRaw.startsWith('data:image/svg+xml')) {
    if (customRaw.startsWith('https://') || customRaw.startsWith('http://')) {
      thumbnailUrl = customRaw;
    } else if (
      customRaw.startsWith('data:image/') &&
      Buffer.byteLength(customRaw, 'utf8') <= MAX_KEYFRAME_THUMBNAIL_BYTES
    ) {
      thumbnailUrl = customRaw;
    }
  } else if (params.sourceUrl && !params.isSimulated) {
    thumbnailUrl = await resolveAndMirrorDmReelThumbnail({
      sourceUrl: params.sourceUrl,
      inboxItemId: cleanItemId,
      mid: params.mid,
      fetchImpl: params.fetchImpl,
      dnsLookup: params.dnsLookup,
    });
  }

  const byteLength = thumbnailUrl ? Buffer.byteLength(thumbnailUrl, 'utf8') : 0;

  if (thumbnailUrl) {
    let userMap = thumbnailsByUserAndItem.get(cleanUserId);
    if (!userMap) {
      userMap = new Map<string, string>();
      thumbnailsByUserAndItem.set(cleanUserId, userMap);
    }
    userMap.set(cleanItemId, thumbnailUrl);
  }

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
