/**
 * Client-side helper to route cross-origin Instagram / Meta CDN image URLs
 * (`*.cdninstagram.com`, `*.fbcdn.net`, `scontent*`) through our same-origin
 * Express proxy (`/api/media/image-proxy`) so browser `<img>` tags never fail
 * with `net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`.
 */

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
