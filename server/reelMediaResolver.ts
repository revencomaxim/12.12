/**
 * Pure media-resolution, shortcode canonicalization, URL unescaping, photo-only detection,
 * Instagram CDN expiry, and diagnostic reason-code helpers shared across
 * `src/services/reelsDatabaseService.ts` and `src/routes/reelsFeedRoutes.ts`.
 */

export const STREAM_CACHED_IG_PROBE_TIMEOUT_MS = 1_500;
export const STREAM_RESOLVE_TIMEOUT_MS = 10_000;
export const STREAM_UPSTREAM_HEADERS_TIMEOUT_MS = 6_000;
export const MAX_CACHED_IG_URL_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
export const INSTAGRAM_OE_EXPIRY_SKEW_MS = 30 * 1000; // 30s safety margin
export const NEGATIVE_STREAM_CACHE_TTL_MS = 30 * 1000; // Strictly <= 30s (always bypassed on ?fresh=1)

export const CLEAN_UPSTREAM_MEDIA_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export type ReelMediaFailureReason =
  | 'DB_REEL_NOT_FOUND'
  | 'BAD_SHORTCODE'
  | 'SC_KEYS_EXHAUSTED'
  | `SC_API_ERROR_${number}`
  | 'SC_NO_VIDEO_URL'
  | 'NOT_A_VIDEO_POST'
  | `IG_CDN_ERROR_${number}`
  | 'UPSTREAM_TIMEOUT'
  | 'R2_OBJECT_MISSING'
  | 'BROWSER_DECODE_ERROR';

const INSTAGRAM_CDN_HOST_RE = /(^|\.)(cdninstagram\.com|fbcdn\.net|instagram\.com)$|scontent/i;
const UUID_V4_LIKE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURE_LONG_NUMERIC_ID_RE = /^\d{13,}$/;
const POLARIS_SYNTHETIC_ID_RE = /^polaris_/i;
const INSTAGRAM_PERMALINK_SHORTCODE_RE =
  /(?:^|\/)(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,32})(?:\/|\?|#|$)/i;

export function isUuidLike(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return UUID_V4_LIKE_RE.test(raw.trim());
}

export function isPureNumericId(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return PURE_LONG_NUMERIC_ID_RE.test(raw.trim());
}

export function isPolarisSyntheticId(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return POLARIS_SYNTHETIC_ID_RE.test(raw.trim());
}

/**
 * Extracts a true canonical case-sensitive Instagram shortcode from a Reel/Post URL,
 * synthetic `ig_<shortcode>` ID, or bare shortcode.
 * Strictly rejects UUIDs (`xxxxxxxx-xxxx-...`), `POLARIS_...` synthetic IDs,
 * pure long numeric DB/IG PKs, and `/share/` URLs.
 */
export function extractCanonicalInstagramShortcode(
  raw: string | null | undefined
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;

  if (/instagram\.com\/share\//i.test(trimmed)) {
    return null;
  }

  const urlMatch = trimmed.match(INSTAGRAM_PERMALINK_SHORTCODE_RE);
  if (urlMatch?.[1]) {
    const code = urlMatch[1].trim();
    if (!isUuidLike(code) && !isPureNumericId(code) && !isPolarisSyntheticId(code)) {
      return code;
    }
    return null;
  }

  if (isUuidLike(trimmed) || isPureNumericId(trimmed) || isPolarisSyntheticId(trimmed)) {
    return null;
  }

  // Handle synthetic feed IDs like `ig_DG5ctsHSF9a`
  if (/^ig_[A-Za-z0-9_-]{5,32}$/.test(trimmed)) {
    trimmed = trimmed.slice(3);
  }

  if (isUuidLike(trimmed) || isPureNumericId(trimmed) || isPolarisSyntheticId(trimmed)) {
    return null;
  }

  if (/^[A-Za-z0-9_-]{5,32}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export interface ReelRecordShortcodeFields {
  id?: string | null;
  shortcode?: string | null;
  permalink?: string | null;
  instagram_url?: string | null;
  reel_url?: string | null;
  url?: string | null;
}

/**
 * Resolves the canonical Instagram shortcode from a database Reel record + optional URL hint + raw identifier.
 * NEVER returns a database UUID or pure numeric PK.
 */
export function resolveCanonicalShortcodeFromRecord(
  record: ReelRecordShortcodeFields | null | undefined,
  rawIdentifier?: string | null,
  urlHint?: string | null
): string | null {
  const candidates: Array<string | null | undefined> = [
    record?.shortcode,
    record?.permalink,
    record?.instagram_url,
    record?.reel_url,
    record?.url,
    urlHint,
    rawIdentifier,
  ];
  for (const candidate of candidates) {
    const code = extractCanonicalInstagramShortcode(candidate);
    if (code) return code;
  }
  return null;
}

/**
 * Decodes HTML entities and JSON-escaped ampersands/slashes in Instagram CDN URLs
 * (`&amp;`, `&#38;`, `&#x26;`, `\u0026`, `\/`) so `oh=` HMAC signatures never break with HTTP 403.
 */
export function unescapeInstagramMediaUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let out = rawUrl.trim();
  if (!out) return '';
  // Iteratively unescape in case of double-encoding (`&amp;amp;`)
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(/\\u0026/gi, '&')
      .replace(/\\u002f/gi, '/')
      .replace(/\\\//g, '/')
      .replace(/&amp;/gi, '&')
      .replace(/&#0*38;/g, '&')
      .replace(/&#x0*26;/gi, '&');
    if (next === out) break;
    out = next;
  }
  return out.trim();
}

export function isInstagramCdnVideoUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = unescapeInstagramMediaUrl(rawUrl);
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return INSTAGRAM_CDN_HOST_RE.test(parsed.hostname.toLowerCase());
  } catch {
    return INSTAGRAM_CDN_HOST_RE.test(trimmed);
  }
}

/**
 * Confirms a stored `video_r2_url` is a valid `https://` public R2/edge URL (never an ephemeral IG CDN URL).
 */
export function isValidDirectR2VideoUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || INSTAGRAM_CDN_HOST_RE.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds clean minimal upstream headers for fetching Instagram CDN MP4 bytes from Node.
 * NEVER sends Host, Origin, Cookie, or Referer headers that can trigger CDN rejections.
 */
export function buildCleanUpstreamVideoHeaders(safeRange?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': CLEAN_UPSTREAM_MEDIA_USER_AGENT,
    Accept: '*/*',
  };
  const trimmedRange = String(safeRange || '').trim();
  if (trimmedRange && /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(trimmedRange)) {
    headers.Range = trimmedRange;
  }
  return headers;
}

/**
 * Validates that an upstream MP4 response is actual media (`video/*` or `application/octet-stream`),
 * strictly rejecting `text/html` and `application/json` error pages.
 */
export function isValidUpstreamVideoResponse(resp: {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
}): boolean {
  if (!resp.ok && resp.status !== 206) return false;
  const rawCt = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!rawCt) return false;
  if (rawCt.includes('text/html') || rawCt.includes('application/json') || rawCt.startsWith('text/')) {
    return false;
  }
  return (
    rawCt.startsWith('video/') ||
    rawCt === 'application/octet-stream' ||
    rawCt === 'binary/octet-stream'
  );
}

/**
 * Extracts Instagram / Meta CDN's hex Unix expiry timestamp from the `oe` query parameter
 * (e.g. `?oe=67A1B2C3` -> epoch milliseconds). Returns `null` if absent or invalid.
 */
export function parseInstagramCdnExpiryMs(rawUrl: string | null | undefined): number | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = unescapeInstagramMediaUrl(rawUrl);
  if (!trimmed) return null;

  let oeParam: string | null = null;
  try {
    const parsed = new URL(trimmed);
    oeParam = parsed.searchParams.get('oe');
  } catch {
    const match = trimmed.match(/[?&]oe=([0-9a-fA-F]{6,16})(?:&|$)/);
    oeParam = match?.[1] ?? null;
  }

  if (!oeParam || !/^[0-9a-fA-F]{6,16}$/.test(oeParam.trim())) {
    return null;
  }

  const seconds = Number.parseInt(oeParam.trim(), 16);
  // Sanity-check reasonable Unix seconds range (2020-01-01 to 2100-01-01)
  if (!Number.isFinite(seconds) || seconds < 1_577_836_800 || seconds > 4_102_444_800) {
    return null;
  }
  return seconds * 1000;
}

/**
 * Returns `true` when a cached non-R2 Instagram CDN MP4 URL is already expired or too old
 * to bother probing — caller should skip probing immediately and go straight to `scrapeCreatorsFetch`.
 */
export function isInstagramCdnUrlExpired(
  rawUrl: string | null | undefined,
  options?: {
    cachedAtMs?: number | null;
    nowMs?: number;
    skewBufferMs?: number;
    maxAgeMs?: number;
  }
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return true;
  const nowMs = options?.nowMs ?? Date.now();
  const skewBufferMs = options?.skewBufferMs ?? INSTAGRAM_OE_EXPIRY_SKEW_MS;
  const maxAgeMs = options?.maxAgeMs ?? MAX_CACHED_IG_URL_AGE_MS;

  const expiryMs = parseInstagramCdnExpiryMs(rawUrl);
  if (expiryMs !== null && expiryMs <= nowMs + skewBufferMs) {
    return true;
  }

  if (
    typeof options?.cachedAtMs === 'number' &&
    Number.isFinite(options.cachedAtMs) &&
    options.cachedAtMs > 0 &&
    nowMs - options.cachedAtMs >= maxAgeMs
  ) {
    return true;
  }

  return false;
}

/**
 * Extracts an `https://` MP4/video `<BaseURL>` from an Instagram `video_dash_manifest` XML string
 * when progressive `video_url` / `video_versions` fields are omitted.
 * Prefers `<AdaptationSet>` blocks tagged as `video/*` over audio-only tracks and unescapes `&amp;`.
 */
export function extractVideoUrlFromDashManifest(rawXml: unknown): string {
  if (typeof rawXml !== 'string' || !rawXml.trim()) return '';
  const xml = rawXml.trim();
  if (!xml.includes('<BaseURL')) return '';

  const pickBestBaseUrlFromBlock = (block: string): string => {
    const matches = block.matchAll(/<BaseURL[^>]*>([^<]+)<\/BaseURL>/gi);
    for (const match of matches) {
      const candidate = unescapeInstagramMediaUrl(match[1]);
      if (!/^https:\/\//i.test(candidate)) continue;
      if (/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(candidate)) continue;
      return candidate;
    }
    return '';
  };

  // Prefer video AdaptationSets first (avoid picking audio-only DASH tracks)
  const adaptationSets = xml.matchAll(/<AdaptationSet\b[^>]*>[\s\S]*?<\/AdaptationSet>/gi);
  for (const setMatch of adaptationSets) {
    const block = setMatch[0];
    const openTag = block.slice(0, block.indexOf('>') + 1).toLowerCase();
    const isVideoSet =
      openTag.includes('mimetype="video/') ||
      openTag.includes("mimetype='video/") ||
      openTag.includes('contenttype="video"') ||
      openTag.includes("contenttype='video'");
    if (isVideoSet) {
      const found = pickBestBaseUrlFromBlock(block);
      if (found) return found;
    }
  }

  // Fallback to any non-audio BaseURL in the manifest
  const allBaseUrls = xml.matchAll(/<BaseURL[^>]*>([^<]+)<\/BaseURL>/gi);
  for (const match of allBaseUrls) {
    const candidate = unescapeInstagramMediaUrl(match[1]);
    if (!/^https:\/\//i.test(candidate)) continue;
    const lower = candidate.toLowerCase();
    if (lower.includes('audio') && !lower.includes('video')) continue;
    if (/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(lower)) continue;
    return candidate;
  }

  return '';
}

/**
 * Builds the ScrapeCreators `/v1/instagram/post` query path for live video playback resolution.
 * - Uses `include_play_count=false` so resolution is fast and avoids play-count sub-query failures.
 * - NEVER passes `trim=true` (can strip media fields).
 * - NEVER passes `cache_max_age` (`7d` returns dead expired IG CDN links; `1h` fails with HTTP 400).
 */
export function buildScrapeCreatorsPostPath(
  targetIgUrl: string,
  _options?: { forceFresh?: boolean }
): string {
  const encoded = encodeURIComponent(targetIgUrl);
  return `/v1/instagram/post?url=${encoded}&include_play_count=false`;
}

/**
 * Builds Fallback B (`GET /v1/instagram/user/reels?handle=...`) when `/v1/instagram/post`
 * returns no video URL for a Reel whose `creator_handle` is known.
 */
export function buildScrapeCreatorsUserReelsFallbackPath(rawHandle: string): string {
  const cleanHandle = String(rawHandle || '').trim().replace(/^@+/, '').toLowerCase();
  if (!cleanHandle || cleanHandle === 'unknown') return '';
  return `/v1/instagram/user/reels?handle=${encodeURIComponent(cleanHandle)}`;
}

/**
 * Formats ONE concise zero-secret diagnostic line when all ScrapeCreators fallbacks return no video URL.
 */
export function formatScNoVideoUrlDiagnosticLine(params: {
  shortcode: string;
  handle?: string | null;
  payload: unknown;
}): string {
  const obj =
    params.payload && typeof params.payload === 'object' && !Array.isArray(params.payload)
      ? (params.payload as Record<string, unknown>)
      : null;
  const dataObj =
    obj?.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : null;
  const scSuccess = obj && 'success' in obj ? String(obj.success) : 'undefined';
  const topKeys = obj ? Object.keys(obj).slice(0, 16).join(',') : '';
  const dataKeys = dataObj ? Object.keys(dataObj).slice(0, 16).join(',') : '';
  const cleanHandle = String(params.handle || '').trim().replace(/^@+/, '') || 'unknown';
  return `[ReelMedia] SC_NO_VIDEO_URL shortcode=${params.shortcode} handle=${cleanHandle} scSuccess=${scSuccess} topKeys=${topKeys} dataKeys=${dataKeys}`;
}

/**
 * Detects when a ScrapeCreators post payload explicitly describes a static photo or photo-only
 * carousel post (with zero video track) so we classify it cleanly as `NOT_A_VIDEO_POST`
 * instead of retrying MP4 resolution endlessly.
 */
export function isExplicitPhotoOnlyPostPayload(
  payload: unknown,
  extractedVideoUrl?: string | null
): boolean {
  if (extractedVideoUrl && extractedVideoUrl.trim()) return false;
  if (!payload || typeof payload !== 'object') return false;

  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;

  const candidateNodes: Array<Record<string, unknown>> = [];
  for (const maybeNode of [
    data.xdt_shortcode_media,
    data.shortcode_media,
    Array.isArray(data.items) ? data.items[0] : null,
    data.media,
    root.media,
    data,
    root,
  ]) {
    if (maybeNode && typeof maybeNode === 'object' && !Array.isArray(maybeNode)) {
      candidateNodes.push(maybeNode as Record<string, unknown>);
    }
  }

  for (const node of candidateNodes) {
    const typename = String(node.__typename ?? node.type ?? '').trim().toLowerCase();
    const productType = String(node.product_type ?? '').trim().toLowerCase();
    const mediaType = Number(node.media_type ?? 0);

    // Check sidecar / carousel children: if ANY slide is explicitly a video, not photo-only
    const sidecarEdges = (
      (node.edge_sidecar_to_children as Record<string, unknown> | undefined)?.edges
    );
    if (Array.isArray(sidecarEdges) && sidecarEdges.length > 0) {
      const anyVideoSlide = sidecarEdges.some((edge) => {
        const child = (edge && typeof edge === 'object' ? (edge as Record<string, unknown>).node : null) as
          | Record<string, unknown>
          | null;
        return Boolean(child && (child.is_video === true || child.video_url || child.videoUrl));
      });
      if (!anyVideoSlide) return true;
    }

    if (Array.isArray(node.carousel_media) && node.carousel_media.length > 0) {
      const anyVideoSlide = node.carousel_media.some((slide) => {
        const s = slide as Record<string, unknown> | null;
        return Boolean(
          s &&
            (s.media_type === 2 ||
              s.is_video === true ||
              s.video_url ||
              s.videoUrl ||
              (Array.isArray(s.video_versions) && s.video_versions.length > 0))
        );
      });
      if (!anyVideoSlide) return true;
    }

    if (node.is_video === false) {
      return true;
    }
    if (mediaType === 1 || mediaType === 8) {
      return true;
    }
    if (
      typename === 'graphimage' ||
      typename === 'xdtgraphimage' ||
      typename === 'graphsidecar' ||
      typename === 'xdtgraphsidecar' ||
      typename === 'photo' ||
      typename === 'image' ||
      typename === 'carousel' ||
      productType === 'carousel_container'
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Classifies a ScrapeCreators lookup error into a structured diagnostic reason + HTTP status
 * + whether negative caching (<= 30s) is safe.
 */
export function classifyScrapeCreatorsLookupFailure(err: unknown): {
  reason: ReelMediaFailureReason;
  statusCode: 402 | 410 | 422 | 502 | 503;
  shouldNegativeCache: boolean;
  detail: string;
} {
  const errName = err instanceof Error ? err.name : '';
  const errCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const detail = err instanceof Error ? err.message : String(err || 'ScrapeCreators lookup failed.');
  const lower = detail.toLowerCase();

  if (
    errCode === 'ALL_SCRAPECREATORS_KEYS_RATE_LIMITED' ||
    errName === 'AllScrapeCreatorsKeysRateLimitedError' ||
    lower.includes('temporarily rate limited')
  ) {
    return {
      reason: 'UPSTREAM_TIMEOUT',
      statusCode: 502,
      shouldNegativeCache: false,
      detail,
    };
  }

  if (
    errCode === 'ALL_SCRAPECREATORS_KEYS_EXHAUSTED' ||
    errCode === 'SCRAPECREATORS_NOT_CONFIGURED' ||
    errName === 'AllScrapeCreatorsKeysExhaustedError' ||
    errName === 'ScrapeCreatorsNotConfiguredError' ||
    lower.includes('all scrapecreators api keys are currently exhausted') ||
    lower.includes('scrapecreators_api_key is not configured')
  ) {
    return {
      reason: 'SC_KEYS_EXHAUSTED',
      statusCode: 503,
      shouldNegativeCache: false,
      detail,
    };
  }

  if (
    errName === 'TimeoutError' ||
    errName === 'AbortError' ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('abort') ||
    lower.includes('econn') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      reason: 'UPSTREAM_TIMEOUT',
      statusCode: 502,
      shouldNegativeCache: false,
      detail,
    };
  }

  const scStatusMatch = detail.match(/ScrapeCreators API error \((\d{3})\)/i);
  if (scStatusMatch?.[1]) {
    const scStatus = Number(scStatusMatch[1]);
    if (Number.isFinite(scStatus) && scStatus >= 100 && scStatus <= 599) {
      const isGone = scStatus === 404 || scStatus === 410;
      const isRateOrServer = scStatus === 429 || scStatus >= 500;
      return {
        reason: `SC_API_ERROR_${scStatus}` as ReelMediaFailureReason,
        statusCode: isRateOrServer ? 502 : 410,
        shouldNegativeCache: isGone,
        detail,
      };
    }
  }

  return {
    reason: 'SC_NO_VIDEO_URL',
    statusCode: 410,
    shouldNegativeCache: true,
    detail,
  };
}

export function sanitizeReelMediaLogDetail(detail: string): string {
  return String(detail || '')
    .replace(/dp\.st\.[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/x-api-key['":\s=]+[A-Za-z0-9._-]+/gi, 'x-api-key=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}
