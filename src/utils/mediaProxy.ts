/**
 * Client-side helper to route cross-origin Instagram / Meta CDN image URLs
 * (`*.cdninstagram.com`, `*.fbcdn.net`, `scontent*`) through our same-origin
 * Express proxy (`/api/media/image-proxy`) so browser `<img>` tags never fail
 * with `net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`.
 */

import { getCachedResolvedReelPlayback } from './videoPrewarmer.ts';

const INSTAGRAM_CDN_HOST_PATTERN =
  /(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$|scontent/i;

export function isInstagramCdnImageUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return INSTAGRAM_CDN_HOST_PATTERN.test(parsed.hostname.toLowerCase());
  } catch {
    return /cdninstagram\.com|fbcdn\.net|scontent/i.test(trimmed);
  }
}

export function getProxiedImageUrl(url?: string | null): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  // Keep relative same-origin API paths, blobs, and safe inline raster images untouched
  if (
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('blob:') ||
    /^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return undefined;
  }

  const host = parsed.hostname.toLowerCase();
  if (INSTAGRAM_CDN_HOST_PATTERN.test(host)) {
    const normalizedHttpsUrl =
      parsed.protocol === 'http:' ? `https://${trimmed.slice('http://'.length)}` : trimmed;
    return `/api/media/image-proxy?url=${encodeURIComponent(normalizedHttpsUrl)}`;
  }

  // Only pass through non-Instagram external URLs that use HTTPS (e.g. Cloudflare R2, iTunes mzstatic)
  if (parsed.protocol !== 'https:') {
    return undefined;
  }
  return trimmed;
}

export interface ReelPlaybackSourceInput {
  id?: string | null;
  shortcode?: string | null;
  video_r2_url?: string | null;
  r2VideoUrl?: string | null;
  video_cached?: boolean | null;
}

function getSafeDirectPermanentVideoUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (INSTAGRAM_CDN_HOST_PATTERN.test(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function getSafeSameOriginReelStreamPath(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/api/reels/')) return null;
  if (trimmed.startsWith('//') || trimmed.includes('\\')) return null;
  if (!/^\/api\/reels\/[A-Za-z0-9_%-]+\/stream(\?[A-Za-z0-9_=&%-]*)?$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Shared Reel video playback URL resolver used by BOTH `ReelNativePlayerModal` (Video Details)
 * and `VideoRadarCard` inline feed playback:
 * 1. Explicit safe fallback stream override (if provided).
 * 2. Permanent Cloudflare R2 MP4 URL when available (and not explicitly marked uncached / fresh bypass).
 * 3. Same-origin `/api/reels/:idOrShortcode/stream` proxy endpoint.
 * NEVER returns raw ephemeral `cdninstagram.com` / `fbcdn.net` / `scontent*` URLs.
 */
export function resolveReelPlaybackUrl(
  reel: ReelPlaybackSourceInput | null | undefined,
  opts?: { fresh?: boolean; fallbackStreamUrl?: string | null; retryNonce?: number }
): string {
  if (!reel) return '';

  const safeOverride =
    getSafeSameOriginReelStreamPath(opts?.fallbackStreamUrl) ||
    getSafeDirectPermanentVideoUrl(opts?.fallbackStreamUrl);
  if (safeOverride) {
    return safeOverride;
  }

  const identifier = String(reel.shortcode || reel.id || '').trim();

  const rawR2Candidate = reel.video_r2_url ?? reel.r2VideoUrl ?? null;
  if (!opts?.fresh && reel.video_cached !== false) {
    const safeR2Url = getSafeDirectPermanentVideoUrl(rawR2Candidate);
    if (safeR2Url) {
      return safeR2Url;
    }
    if (identifier) {
      const clientResolved = getCachedResolvedReelPlayback(identifier);
      if (clientResolved?.isR2) {
        const safeCachedR2 = getSafeDirectPermanentVideoUrl(clientResolved.playableUrl);
        if (safeCachedR2) {
          return safeCachedR2;
        }
      }
    }
  }

  if (!identifier) return '';

  const params = new URLSearchParams();
  if (opts?.fresh) params.set('fresh', '1');
  if (opts?.retryNonce && opts.retryNonce > 0) params.set('r', String(opts.retryNonce));
  const queryStr = params.toString();
  return `/api/reels/${encodeURIComponent(identifier)}/stream${queryStr ? `?${queryStr}` : ''}`;
}

export function resolveReelFreshStreamUrl(
  reel: ReelPlaybackSourceInput | null | undefined,
  retryNonce = 0
): string {
  return resolveReelPlaybackUrl(reel, { fresh: true, retryNonce });
}

