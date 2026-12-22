/**
 * ShortVidAPI Instagram adapter (PRIMARY for profile, userReels, post).
 *
 * Verified against live OpenAPI schema (`https://api.shortvidapi.com/openapi.json`):
 *   - Base URL: `https://api.shortvidapi.com`
 *   - Auth header: `x-api-key: <SHORTVID_API_KEY>`
 *   - Envelope: `{ code: 0, status: 'ok', msg: 'success', data: ... }`
 *   - Endpoints:
 *     - `GET /v1/instagram/profile?username={username}`
 *     - `GET /v1/instagram/reels?username={username}&count={1..50}&cursor={cursor}`
 *     - `GET /v1/instagram/post?shortcode={shortcode}` (or `?url={url}` when only a URL is given)
 *
 * Explicit unsupported capabilities (`searchUsers`, `hashtagTop`, `similarCreators`,
 * `trendingAudio`, `audioReels`) are routed directly to Herascrape by the router.
 */

import {
  IgProviderError,
  asRecord,
  buildCombinedAbortSignal,
  computeSafeNormalizedEngagementRate,
  discoverProviderApiKeys,
  extractAudioFieldsFromMedia,
  extractCaptionString,
  extractIgShortcode,
  extractNormalizedPlayCount,
  isTimeoutOrNetworkError,
  normalizeIgHandle,
  pickFirstString,
  redactTextForLogs,
  toCleanIdString,
  toNullableCount,
  toSafeCount,
  toSafeIsoTimestamp,
  type IgProviderAdapter,
  type IgProviderCallOptions,
  type IgProviderCapabilities,
  type NormalizedIgPage,
  type NormalizedIgProfile,
  type NormalizedIgReel,
} from './types.ts';

export const SHORTVID_BASE_URL = 'https://api.shortvidapi.com';
export const SHORTVID_TIMEOUT_MS = 30_000;
export const SHORTVID_ENV_KEY_NAME = 'SHORTVID_API_KEY';

export const SHORTVID_CAPABILITIES: Readonly<IgProviderCapabilities> = {
  profile: true,
  userReels: true,
  userPosts: false,
  post: true,
  searchUsers: false,
  hashtagTop: false,
  similarCreators: false,
  trendingAudio: false,
  audioReels: false,
};

const CREDIT_EXHAUSTED_MESSAGE_RE =
  /insufficient\s+(credit|balance|funds|quota)|out\s+of\s+credits?|credit[s]?\s+exhausted|balance\s+(is\s+)?(zero|empty|low|insufficient)|payment\s+required|no\s+credits?|quota\s+exceeded|invalid\s+(api\s*)?key/i;

const PRIVATE_OR_NOT_FOUND_MESSAGE_RE =
  /not\s+found|private\s+(account|profile|user)|does\s+not\s+exist|account\s+is\s+private|user\s+not\s+found|post\s+not\s+found|media\s+not\s+found/i;

export function classifyShortVidApiError(
  status: number,
  bodyPayload: unknown,
  rawText: string,
  keys: readonly string[]
): IgProviderError {
  const rec = asRecord(bodyPayload);
  const errorCode = pickFirstString(rec?.error_code, rec?.errorCode, rec?.code);
  const rawDetail = pickFirstString(rec?.detail, rec?.message, rec?.msg, rec?.error, rawText);
  const detail = redactTextForLogs(rawDetail, keys).slice(0, 280);
  const combined = `${errorCode} ${detail}`;

  if (status === 402) {
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 402,
      errorCode: errorCode || 'payment_required',
      detail,
      message: `ShortVidAPI credits exhausted (HTTP 402)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 401) {
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 401,
      errorCode: errorCode || 'unauthorized',
      detail,
      message: `ShortVidAPI auth/credit rejected (HTTP 401)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 403) {
    if (CREDIT_EXHAUSTED_MESSAGE_RE.test(combined)) {
      return new IgProviderError({
        provider: 'shortvidapi',
        code: 'CREDIT_EXHAUSTED',
        statusCode: 403,
        errorCode: errorCode || 'credit_exhausted',
        detail,
        message: `ShortVidAPI quota/credits exhausted (HTTP 403)${detail ? `: ${detail}` : ''}`,
      });
    }
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 403,
      errorCode: errorCode || 'private_or_forbidden',
      detail,
      message: `ShortVidAPI account or post is private/restricted (HTTP 403)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 404) {
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 404,
      errorCode: errorCode || 'not_found',
      detail,
      message: `ShortVidAPI resource not found (HTTP 404)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 429) {
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'RATE_LIMITED',
      statusCode: 429,
      errorCode: errorCode || 'rate_limited',
      detail,
      message: `ShortVidAPI rate limited (HTTP 429)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 400 && PRIVATE_OR_NOT_FOUND_MESSAGE_RE.test(combined)) {
    return new IgProviderError({
      provider: 'shortvidapi',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 404,
      errorCode: errorCode || 'not_found',
      detail,
      message: `ShortVidAPI resource unavailable${detail ? `: ${detail}` : ''}`,
    });
  }

  return new IgProviderError({
    provider: 'shortvidapi',
    code: 'UPSTREAM_UNAVAILABLE',
    statusCode: status >= 500 ? status : 502,
    errorCode: errorCode || `http_${status}`,
    detail,
    message: `ShortVidAPI upstream error (HTTP ${status})${detail ? `: ${detail}` : ''}`,
  });
}

function unwrapShortVidData(payload: unknown): Record<string, unknown> {
  const root = asRecord(payload) ?? {};
  return asRecord(root.data) ?? root;
}

export function normalizeShortVidProfile(
  payload: unknown,
  fallbackUsername: string
): NormalizedIgProfile {
  const data = unwrapShortVidData(payload);
  const user = asRecord(data.user) ?? data;
  const edgeFollowers = asRecord(user.edge_followed_by);
  const edgeFollowing = asRecord(user.edge_follow);
  const edgeMedia = asRecord(user.edge_owner_to_timeline_media);

  const username =
    normalizeIgHandle(pickFirstString(user.username, user.handle, fallbackUsername)) ||
    normalizeIgHandle(fallbackUsername);
  const isPrivate = Boolean(user.is_private ?? user.isPrivate);

  return {
    username,
    userId: toCleanIdString(user.id ?? user.pk ?? user.user_id ?? user.userId),
    fullName: pickFirstString(user.full_name, user.fullName, user.name, username),
    bio: pickFirstString(user.biography, user.bio),
    followersCount: toSafeCount(
      user.follower_count ?? user.followers_count ?? user.followersCount ?? edgeFollowers?.count
    ),
    followingCount: toSafeCount(
      user.following_count ?? user.followingCount ?? edgeFollowing?.count
    ),
    mediaCount: toSafeCount(
      user.media_count ?? user.mediaCount ?? user.posts_count ?? user.postsCount ?? edgeMedia?.count
    ),
    avatarUrl: pickFirstString(
      user.profile_pic_url_hd,
      user.profilePicUrlHd,
      user.profile_pic_url,
      user.profilePicUrl,
      user.avatar_url,
      user.avatarUrl
    ),
    isPrivate,
    isVerified: Boolean(user.is_verified ?? user.isVerified),
    provider: 'shortvidapi',
  };
}

export function normalizeShortVidReel(
  rawItem: unknown,
  fallbackUsername = '',
  fallbackShortcode = ''
): NormalizedIgReel | null {
  const item = asRecord(rawItem);
  if (!item) return null;
  const media = asRecord(item.media) ?? asRecord(item.node) ?? item;
  const owner = asRecord(media.owner) ?? asRecord(media.user) ?? asRecord(item.owner) ?? {};
  const metrics = asRecord(media.metrics) ?? asRecord(item.metrics) ?? null;

  const shortcode =
    extractIgShortcode(pickFirstString(media.shortcode, media.code, item.shortcode, item.code)) ||
    extractIgShortcode(
      pickFirstString(media.reel_url, media.reelUrl, media.url, media.permalink, item.url)
    ) ||
    extractIgShortcode(fallbackShortcode);

  if (!shortcode) return null;

  const views = extractNormalizedPlayCount(media, item, metrics);
  const likes = toSafeCount(
    media.like_count ?? media.likeCount ?? media.likes ?? metrics?.like_count ?? metrics?.likes
  );
  const comments = toSafeCount(
    media.comment_count ??
      media.commentCount ??
      media.comments ??
      metrics?.comment_count ??
      metrics?.comments
  );
  const engagementRate = computeSafeNormalizedEngagementRate(views, likes, comments);

  const rawDuration = Number(
    media.video_duration ??
      media.videoDuration ??
      media.duration_sec ??
      media.durationSec ??
      media.duration ??
      Number.NaN
  );
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
  const audio = extractAudioFieldsFromMedia(media);

  const username =
    normalizeIgHandle(
      pickFirstString(owner.username, owner.handle, media.username, item.username, fallbackUsername)
    ) || normalizeIgHandle(fallbackUsername);

  const videoVersions = Array.isArray(media.video_versions) ? media.video_versions : [];
  const firstVideoVersion = asRecord(videoVersions[0]);
  const videoUrl = pickFirstString(
    media.video_url,
    media.videoUrl,
    firstVideoVersion?.url,
    item.video_url,
    item.videoUrl
  );

  const thumbnailUrl = pickFirstString(
    media.thumbnail_url,
    media.thumbnailUrl,
    media.display_url,
    media.displayUrl,
    media.cover_url,
    media.coverUrl,
    item.thumbnail_url,
    item.thumbnailUrl
  );

  const productType =
    pickFirstString(
      media.product_type,
      media.productType,
      media.type,
      item.product_type,
      item.type
    ) || null;

  return {
    shortcode,
    id: toCleanIdString(media.id ?? media.pk ?? item.id ?? shortcode),
    username,
    userId: toCleanIdString(owner.id ?? owner.pk ?? media.user_id ?? media.userId ?? item.user_id),
    caption: extractCaptionString(media, item),
    postedAt: toSafeIsoTimestamp(
      media.taken_at ??
        media.takenAt ??
        media.taken_at_timestamp ??
        media.created_at ??
        media.createdAt ??
        item.taken_at ??
        item.created_at
    ),
    durationSec,
    views,
    likes,
    comments,
    engagementRate,
    thumbnailUrl,
    videoUrl,
    audioId: audio.audioId,
    audioTitle: audio.audioTitle,
    audioArtist: audio.audioArtist,
    isOriginalAudio: audio.isOriginalAudio,
    productType,
    provider: 'shortvidapi',
  };
}

async function requestShortVidJson(
  pathAndQuery: string,
  opts?: IgProviderCallOptions
): Promise<unknown> {
  const keys = discoverProviderApiKeys(SHORTVID_ENV_KEY_NAME, opts?.env);
  if (keys.length === 0) {
    throw new IgProviderError({
      provider: 'shortvidapi',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 503,
      errorCode: 'unconfigured',
      message: 'ShortVidAPI API key is not configured.',
    });
  }

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs =
    typeof opts?.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? Math.max(200, Math.round(opts.timeoutMs))
      : SHORTVID_TIMEOUT_MS;
  const url = `${SHORTVID_BASE_URL}${pathAndQuery}`;

  let lastError: IgProviderError | null = null;

  for (let i = 0; i < keys.length; i += 1) {
    const apiKey = keys[i];
    const { signal, cleanup } = buildCombinedAbortSignal(timeoutMs, opts?.signal);
    try {
      const resp = await fetchImpl(url, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
        signal,
      });

      const rawText = await resp.text();
      let payload: unknown = null;
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = null;
        }
      }

      if (!resp.ok) {
        const classified = classifyShortVidApiError(resp.status, payload, rawText, keys);
        lastError = classified;
        if (classified.code === 'CREDIT_EXHAUSTED' && i < keys.length - 1) {
          continue;
        }
        throw classified;
      }

      const rootRec = asRecord(payload);
      if (rootRec && typeof rootRec.status === 'string' && rootRec.status.toLowerCase() === 'error') {
        throw classifyShortVidApiError(
          toNullableCount(rootRec.http_status ?? rootRec.statusCode) ?? 502,
          payload,
          rawText,
          keys
        );
      }

      return payload;
    } catch (err) {
      if (err instanceof IgProviderError) {
        lastError = err;
        if (err.code === 'CREDIT_EXHAUSTED' && i < keys.length - 1) {
          continue;
        }
        throw err;
      }
      const isNet = isTimeoutOrNetworkError(err);
      const safeMsg = redactTextForLogs(
        err instanceof Error ? err.message : String(err || 'Request failed'),
        keys
      );
      throw new IgProviderError({
        provider: 'shortvidapi',
        code: 'UPSTREAM_UNAVAILABLE',
        statusCode: isNet ? 504 : 502,
        errorCode: isNet ? 'timeout_or_network' : 'fetch_error',
        detail: safeMsg,
        message: `ShortVidAPI ${isNet ? 'timeout/network error' : 'request failed'}: ${safeMsg}`,
        cause: err,
      });
    } finally {
      cleanup();
    }
  }

  throw (
    lastError ??
    new IgProviderError({
      provider: 'shortvidapi',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 402,
      message: 'All ShortVidAPI keys exhausted.',
    })
  );
}

export const shortVidApiAdapter: IgProviderAdapter = {
  name: 'shortvidapi',
  supports: SHORTVID_CAPABILITIES,

  isConfigured(env?: Record<string, string | undefined>): boolean {
    return discoverProviderApiKeys(SHORTVID_ENV_KEY_NAME, env).length > 0;
  },

  async getProfile(username: string, opts?: IgProviderCallOptions): Promise<NormalizedIgProfile> {
    const clean = normalizeIgHandle(username);
    if (!clean) {
      throw new IgProviderError({
        provider: 'shortvidapi',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram username "${username}".`,
      });
    }
    const payload = await requestShortVidJson(
      `/v1/instagram/profile?username=${encodeURIComponent(clean)}`,
      opts
    );
    return normalizeShortVidProfile(payload, clean);
  },

  async getUserReels(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    const clean = normalizeIgHandle(usernameOrId) || toCleanIdString(usernameOrId);
    if (!clean) {
      throw new IgProviderError({
        provider: 'shortvidapi',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram username or user_id "${usernameOrId}".`,
      });
    }
    const params = new URLSearchParams({ username: clean });
    if (typeof opts?.count === 'number' && Number.isFinite(opts.count) && opts.count > 0) {
      params.set('count', String(Math.min(50, Math.max(1, Math.round(opts.count)))));
    }
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) {
      params.set('cursor', effectiveCursor);
    }

    const payload = await requestShortVidJson(`/v1/instagram/reels?${params.toString()}`, opts);
    const data = unwrapShortVidData(payload);
    const rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.reels)
        ? data.reels
        : [];
    const items = rawItems
      .map((item) => normalizeShortVidReel(item, clean))
      .filter((r): r is NormalizedIgReel => r !== null);

    const nextCursor =
      pickFirstString(data.cursor, data.next_cursor, data.nextCursor, data.next_max_id) || null;
    const hasMore =
      typeof data.hasMore === 'boolean'
        ? data.hasMore
        : typeof data.has_more === 'boolean'
          ? data.has_more
          : Boolean(nextCursor);

    return {
      items,
      nextCursor,
      hasMore,
      provider: 'shortvidapi',
    };
  },

  async getPost(shortcodeOrUrl: string, opts?: IgProviderCallOptions): Promise<NormalizedIgReel> {
    const raw = String(shortcodeOrUrl || '').trim();
    const shortcode = extractIgShortcode(raw);
    const params = new URLSearchParams();
    if (shortcode) {
      params.set('shortcode', shortcode);
    } else if (/^https?:\/\//i.test(raw)) {
      params.set('url', raw);
    } else if (/^\d+$/.test(raw)) {
      params.set('shortcode', raw);
    } else {
      throw new IgProviderError({
        provider: 'shortvidapi',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram post shortcode or URL "${raw}".`,
      });
    }

    const payload = await requestShortVidJson(`/v1/instagram/post?${params.toString()}`, opts);
    const data = unwrapShortVidData(payload);
    const normalized = normalizeShortVidReel(data, '', shortcode);
    if (!normalized) {
      throw new IgProviderError({
        provider: 'shortvidapi',
        code: 'NOT_FOUND_OR_PRIVATE',
        statusCode: 404,
        message: `ShortVidAPI did not return post data for "${shortcode || raw}".`,
      });
    }
    return normalized;
  },
};
