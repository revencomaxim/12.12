/**
 * Herascrape Instagram adapter (SECONDARY / AUTO-FAILOVER + PRIMARY for discovery & audio).
 *
 * Verified against live OpenAPI schema (`https://api.herascrape.com/openapi.json`):
 *   - Instagram Base URL: `https://api.herascrape.com/instagram`
 *   - Utility Base URL:   `https://api.herascrape.com` (for `/system/balance`, `/system/health`)
 *   - Auth header:        `x-api-key: <HERASCRAPE_API_KEY>`
 *   - Envelope:           `{ status: 'success', data: ... }` / `{ status, error_code, detail }`
 *
 * CRITICAL GUARDRAILS:
 *   - Numeric `pk` / `user_id` (max 14 digits, ALWAYS string) is cached in an in-memory LRU map
 *     plus optional Supabase `global_creators` hook (zero new SQL migrations!) so repeat pulls
 *     cost 0 handle->id lookup calls.
 *   - NEVER calls deprecated `/hashtags/{tag}/recent`, `/hashtags/{tag}/reels`, or `/search/reels`
 *     (which return 410 Gone). Uses `/hashtags/{cleanTag}/top` and filters `product_type === 'clips'`.
 *   - `/search/users` and `/search/top` supply valid UUID `search_session_id` + `serp_session_id`
 *     query params required by Herascrape's OpenAPI contract.
 */

import { randomUUID } from 'node:crypto';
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
  isNumericPkString,
  isTimeoutOrNetworkError,
  normalizeIgHandle,
  pickFirstString,
  redactTextForLogs,
  stripHashtagPrefix,
  toCleanIdString,
  toNullableCount,
  toSafeCount,
  toSafeIsoTimestamp,
  type IgProviderAdapter,
  type IgProviderCallOptions,
  type IgProviderCapabilities,
  type NormalizedIgAudio,
  type NormalizedIgBalance,
  type NormalizedIgPage,
  type NormalizedIgProfile,
  type NormalizedIgReel,
  type NormalizedIgSearchUser,
} from './types.ts';

export const HERASCRAPE_IG_BASE_URL = 'https://api.herascrape.com/instagram';
export const HERASCRAPE_UTILITY_BASE_URL = 'https://api.herascrape.com';
export const HERASCRAPE_TIMEOUT_MS = 30_000;
export const HERASCRAPE_ENV_KEY_NAME = 'HERASCRAPE_API_KEY';

export const HERASCRAPE_CAPABILITIES: Readonly<IgProviderCapabilities> = {
  profile: true,
  userReels: true,
  userPosts: true,
  post: true,
  searchUsers: true,
  hashtagTop: true,
  similarCreators: true,
  trendingAudio: true,
  audioReels: true,
};

const USER_ID_LRU_MAX_ENTRIES = 5_000;
const userIdByUsernameCache = new Map<string, string>();

function setCachedUserId(username: string, pk: string): void {
  const cleanUser = normalizeIgHandle(username);
  const cleanPk = toCleanIdString(pk);
  if (!cleanUser || !isNumericPkString(cleanPk)) return;
  if (userIdByUsernameCache.has(cleanUser)) {
    userIdByUsernameCache.delete(cleanUser);
  }
  userIdByUsernameCache.set(cleanUser, cleanPk);
  while (userIdByUsernameCache.size > USER_ID_LRU_MAX_ENTRIES) {
    const oldest = userIdByUsernameCache.keys().next().value;
    if (oldest === undefined) break;
    userIdByUsernameCache.delete(oldest);
  }
}

export function getCachedHeraScrapeUserId(username: string): string | null {
  const cleanUser = normalizeIgHandle(username);
  if (!cleanUser) return null;
  const hit = userIdByUsernameCache.get(cleanUser);
  if (!hit) return null;
  // Touch LRU entry
  userIdByUsernameCache.delete(cleanUser);
  userIdByUsernameCache.set(cleanUser, hit);
  return hit;
}

export function seedHeraScrapeUserIdCache(username: string, userId: string): void {
  setCachedUserId(username, userId);
}

export function getHeraScrapeUserIdCacheSize(): number {
  return userIdByUsernameCache.size;
}

export function clearHeraScrapeUserIdCacheForTests(): void {
  userIdByUsernameCache.clear();
}

export function classifyHeraScrapeError(
  status: number,
  bodyPayload: unknown,
  rawText: string,
  keys: readonly string[]
): IgProviderError {
  const rec = asRecord(bodyPayload);
  const errorCode = pickFirstString(rec?.error_code, rec?.errorCode, rec?.code).toLowerCase();
  const rawDetail = pickFirstString(rec?.detail, rec?.message, rec?.error, rawText);
  const detail = redactTextForLogs(rawDetail, keys).slice(0, 280);

  if (status === 402 || errorCode === 'insufficient_balance') {
    return new IgProviderError({
      provider: 'herascrape',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 402,
      errorCode: errorCode || 'insufficient_balance',
      detail,
      message: `Herascrape balance exhausted (HTTP ${status})${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 401) {
    return new IgProviderError({
      provider: 'herascrape',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 401,
      errorCode: errorCode || 'invalid_api_key',
      detail,
      message: `Herascrape invalid API key (HTTP 401)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 404 || errorCode === 'not_found') {
    return new IgProviderError({
      provider: 'herascrape',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 404,
      errorCode: errorCode || 'not_found',
      detail,
      message: `Herascrape resource not found (HTTP 404)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 403) {
    if (/insufficient|balance|credit|quota/i.test(`${errorCode} ${detail}`)) {
      return new IgProviderError({
        provider: 'herascrape',
        code: 'CREDIT_EXHAUSTED',
        statusCode: 403,
        errorCode: errorCode || 'insufficient_balance',
        detail,
        message: `Herascrape balance/quota rejected (HTTP 403)${detail ? `: ${detail}` : ''}`,
      });
    }
    return new IgProviderError({
      provider: 'herascrape',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 403,
      errorCode: errorCode || 'private_account',
      detail,
      message: `Herascrape account or media is private (HTTP 403)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 429) {
    return new IgProviderError({
      provider: 'herascrape',
      code: 'RATE_LIMITED',
      statusCode: 429,
      errorCode: errorCode || 'rate_limited',
      detail,
      message: `Herascrape rate limited (HTTP 429)${detail ? `: ${detail}` : ''}`,
    });
  }

  if (status === 410) {
    return new IgProviderError({
      provider: 'herascrape',
      code: 'UNSUPPORTED_CAPABILITY',
      statusCode: 410,
      errorCode: errorCode || 'gone',
      detail,
      message: `Herascrape endpoint deprecated (HTTP 410)${detail ? `: ${detail}` : ''}`,
    });
  }

  return new IgProviderError({
    provider: 'herascrape',
    code: 'UPSTREAM_UNAVAILABLE',
    statusCode: status >= 500 ? status : 502,
    errorCode: errorCode || `http_${status}`,
    detail,
    message: `Herascrape upstream error (HTTP ${status})${detail ? `: ${detail}` : ''}`,
  });
}

function unwrapHeraData(payload: unknown): Record<string, unknown> {
  const root = asRecord(payload) ?? {};
  return asRecord(root.data) ?? root;
}

function extractHeraUserId(user: Record<string, unknown> | null): string {
  if (!user) return '';
  const candidate = toCleanIdString(user.pk ?? user.pk_id ?? user.id ?? user.user_id);
  return isNumericPkString(candidate) ? candidate : candidate;
}

function extractHeraNextCursor(data: Record<string, unknown>, root?: Record<string, unknown> | null): string | null {
  const cursor = pickFirstString(
    data.next_cursor,
    data.nextCursor,
    data.cursor,
    data.end_cursor,
    data.next_max_id,
    root?.next_cursor,
    root?.cursor
  );
  return cursor || null;
}

function extractHeraHasMore(data: Record<string, unknown>, nextCursor: string | null): boolean {
  if (typeof data.has_more === 'boolean') return data.has_more;
  if (typeof data.more_available === 'boolean') return data.more_available;
  if (typeof data.hasMore === 'boolean') return data.hasMore;
  return Boolean(nextCursor);
}

export function normalizeHeraProfile(
  payload: unknown,
  fallbackUsername = ''
): NormalizedIgProfile {
  const data = unwrapHeraData(payload);
  const user = asRecord(data.user) ?? data;
  const username =
    normalizeIgHandle(pickFirstString(user.username, user.handle, fallbackUsername)) ||
    normalizeIgHandle(fallbackUsername);
  const userId = extractHeraUserId(user);
  if (username && isNumericPkString(userId)) {
    setCachedUserId(username, userId);
  }

  return {
    username,
    userId,
    fullName: pickFirstString(user.full_name, user.fullName, user.name, username),
    bio: pickFirstString(user.biography, user.bio),
    followersCount: toSafeCount(user.follower_count ?? user.followers_count ?? user.followersCount),
    followingCount: toSafeCount(user.following_count ?? user.followingCount),
    mediaCount: toSafeCount(user.media_count ?? user.mediaCount ?? user.posts_count),
    avatarUrl: pickFirstString(
      user.hd_profile_pic_url_info && asRecord(user.hd_profile_pic_url_info)?.url,
      user.profile_pic_url_hd,
      user.profile_pic_url,
      user.avatar_url
    ),
    isPrivate: Boolean(user.is_private ?? user.isPrivate),
    isVerified: Boolean(user.is_verified ?? user.isVerified),
    provider: 'herascrape',
  };
}

export function normalizeHeraSearchUser(rawUser: unknown): NormalizedIgSearchUser | null {
  const rec = asRecord(rawUser);
  if (!rec) return null;
  const user = asRecord(rec.user) ?? rec;
  const username = normalizeIgHandle(pickFirstString(user.username, user.handle));
  if (!username) return null;
  const userId = extractHeraUserId(user);
  if (isNumericPkString(userId)) {
    setCachedUserId(username, userId);
  }
  return {
    username,
    userId,
    fullName: pickFirstString(user.full_name, user.fullName, user.name, username),
    followersCount: toSafeCount(user.follower_count ?? user.followers_count ?? user.followersCount),
    avatarUrl: pickFirstString(user.profile_pic_url_hd, user.profile_pic_url, user.avatar_url),
    isPrivate: Boolean(user.is_private ?? user.isPrivate),
    isVerified: Boolean(user.is_verified ?? user.isVerified),
    provider: 'herascrape',
  };
}

function extractHeraThumbnailUrl(media: Record<string, unknown>): string {
  const imageVersions = asRecord(media.image_versions2);
  const candidates = Array.isArray(imageVersions?.candidates) ? imageVersions.candidates : [];
  const firstCandidate = asRecord(candidates[0]);
  return pickFirstString(
    media.thumbnail_url,
    media.display_url,
    firstCandidate?.url,
    media.cover_url
  );
}

function extractHeraVideoUrl(media: Record<string, unknown>): string {
  const videoVersions = Array.isArray(media.video_versions) ? media.video_versions : [];
  const firstVideo = asRecord(videoVersions[0]);
  return pickFirstString(media.video_url, firstVideo?.url);
}

export function normalizeHeraReel(
  rawItem: unknown,
  fallbackUsername = '',
  fallbackShortcode = ''
): NormalizedIgReel | null {
  const item = asRecord(rawItem);
  if (!item) return null;
  const media = asRecord(item.media) ?? asRecord(item.node) ?? item;
  const owner = asRecord(media.user) ?? asRecord(media.owner) ?? asRecord(item.user) ?? {};
  const metrics = asRecord(media.metrics) ?? null;

  const shortcode =
    extractIgShortcode(pickFirstString(media.code, media.shortcode, item.code, item.shortcode)) ||
    extractIgShortcode(pickFirstString(media.permalink, media.url, item.permalink, item.url)) ||
    extractIgShortcode(fallbackShortcode);
  if (!shortcode) return null;

  const username =
    normalizeIgHandle(
      pickFirstString(owner.username, owner.handle, media.username, fallbackUsername)
    ) || normalizeIgHandle(fallbackUsername);
  const userId = extractHeraUserId(owner) || toCleanIdString(media.user_id ?? media.owner_id);
  if (username && isNumericPkString(userId)) {
    setCachedUserId(username, userId);
  }

  const views = extractNormalizedPlayCount(media, item, metrics);
  const likes = toSafeCount(
    media.like_count ?? media.likes ?? media.likeCount ?? metrics?.like_count
  );
  const comments = toSafeCount(
    media.comment_count ?? media.comments ?? media.commentCount ?? metrics?.comment_count
  );
  const engagementRate = computeSafeNormalizedEngagementRate(views, likes, comments);

  const rawDuration = Number(
    media.video_duration ?? media.duration_sec ?? media.duration ?? Number.NaN
  );
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
  const audio = extractAudioFieldsFromMedia(media);

  const productType =
    pickFirstString(media.product_type, media.productType, item.product_type) || null;

  return {
    shortcode,
    id: toCleanIdString(media.pk ?? media.id ?? item.pk ?? item.id ?? shortcode),
    username,
    userId,
    caption: extractCaptionString(media, item),
    postedAt: toSafeIsoTimestamp(
      media.taken_at ?? media.taken_at_timestamp ?? media.created_at ?? item.taken_at
    ),
    durationSec,
    views,
    likes,
    comments,
    engagementRate,
    thumbnailUrl: extractHeraThumbnailUrl(media),
    videoUrl: extractHeraVideoUrl(media),
    audioId: audio.audioId,
    audioTitle: audio.audioTitle,
    audioArtist: audio.audioArtist,
    isOriginalAudio: audio.isOriginalAudio,
    productType,
    provider: 'herascrape',
  };
}

export function normalizeHeraAudioItem(rawItem: unknown, defaultTrending = false): NormalizedIgAudio | null {
  const rec = asRecord(rawItem);
  if (!rec) return null;

  // Handle nested `music_info` / `original_sound_info` envelopes
  const extracted = extractAudioFieldsFromMedia(rec);
  if (extracted.audioId) {
    const usageCount =
      toNullableCount(
        rec.usage_count ??
          rec.formatted_clips_media_count ??
          asRecord(asRecord(rec.clips_metadata)?.music_info)?.formatted_clips_media_count
      ) ?? null;
    return {
      audioId: extracted.audioId,
      title: extracted.audioTitle || 'Untitled Track',
      artist: extracted.audioArtist || 'Unknown Artist',
      durationSec: extracted.audioDurationSec,
      usageCount,
      isTrending: typeof rec.is_trending === 'boolean' ? rec.is_trending : defaultTrending,
      coverUrl: extracted.audioCoverUrl,
      provider: 'herascrape',
    };
  }

  // Handle Herascrape trending audio flat items (`track` / `metadata` / direct fields)
  const track = asRecord(rec.track) ?? asRecord(rec.music_asset_info) ?? rec;
  const meta = asRecord(rec.metadata) ?? asRecord(rec.music_consumption_info) ?? {};
  const audioId = toCleanIdString(
    track.audio_asset_id ?? track.audio_cluster_id ?? track.id ?? rec.audio_id ?? rec.id
  );
  if (!audioId) return null;

  const durationMs = toNullableCount(track.duration_in_ms ?? rec.duration_in_ms);
  const directDurationSec = Number(track.duration_sec ?? rec.duration_sec ?? Number.NaN);
  const durationSec =
    durationMs && durationMs > 0
      ? Number((durationMs / 1000).toFixed(2))
      : Number.isFinite(directDurationSec) && directDurationSec > 0
        ? directDurationSec
        : null;

  const usageCount = toNullableCount(
    meta.formatted_clips_media_count ??
      track.usage_count ??
      rec.usage_count ??
      rec.media_count ??
      meta.media_count
  );

  const igArtist = asRecord(track.ig_artist) ?? asRecord(rec.ig_artist);
  return {
    audioId,
    title:
      pickFirstString(track.title, track.original_audio_title, rec.title) || 'Untitled Track',
    artist:
      pickFirstString(
        track.display_artist,
        track.artist_name,
        igArtist?.username,
        igArtist?.full_name,
        rec.artist
      ) || 'Unknown Artist',
    durationSec,
    usageCount,
    isTrending:
      typeof meta.is_trending_in_clips === 'boolean'
        ? meta.is_trending_in_clips
        : typeof rec.is_trending === 'boolean'
          ? rec.is_trending
          : defaultTrending,
    coverUrl: pickFirstString(
      track.cover_artwork_thumbnail_uri,
      track.cover_artwork_uri,
      igArtist?.profile_pic_url,
      rec.cover_url
    ),
    provider: 'herascrape',
  };
}

/**
 * Joins Herascrape's split `GET /users/{user_id}/posts` response (`profile_grid_items` + `posts`
 * lookup map) into normalized items while also supporting `flat=true` (`items`) responses.
 */
export function normalizeHeraPostsPayload(
  payload: unknown,
  fallbackUsername = ''
): NormalizedIgPage<NormalizedIgReel> {
  const root = asRecord(payload) ?? {};
  const data = unwrapHeraData(payload);
  const nextCursor = extractHeraNextCursor(data, root);
  const hasMore = extractHeraHasMore(data, nextCursor);

  const rawItems: unknown[] = [];

  if (Array.isArray(data.items) && data.items.length > 0) {
    rawItems.push(...data.items);
  } else if (Array.isArray(data.profile_grid_items) && data.posts && typeof data.posts === 'object') {
    const postsMap = asRecord(data.posts) ?? {};
    const postsArr = Array.isArray(data.posts) ? data.posts : null;
    const byId = new Map<string, Record<string, unknown>>();
    if (postsArr) {
      for (const p of postsArr) {
        const rec = asRecord(p);
        if (!rec) continue;
        const pk = toCleanIdString(rec.pk ?? rec.id);
        const code = pickFirstString(rec.code, rec.shortcode);
        if (pk) byId.set(pk, rec);
        if (code) byId.set(code, rec);
      }
    }
    for (const gridRaw of data.profile_grid_items) {
      const gridItem = asRecord(gridRaw);
      if (!gridItem) continue;
      const gridId = toCleanIdString(
        gridItem.media_id ?? gridItem.id ?? gridItem.pk ?? gridItem.post_id
      );
      const gridCode = pickFirstString(gridItem.code, gridItem.shortcode);
      const joined =
        (postsArr
          ? byId.get(gridId) || byId.get(gridCode)
          : asRecord(postsMap[gridId]) || asRecord(postsMap[gridCode])) || null;
      if (joined) {
        rawItems.push({ ...gridItem, ...joined });
      } else {
        rawItems.push(gridItem);
      }
    }
  } else if (Array.isArray(data.posts)) {
    rawItems.push(...data.posts);
  } else if (data.posts && typeof data.posts === 'object') {
    rawItems.push(...Object.values(asRecord(data.posts) ?? {}));
  }

  const items = rawItems
    .map((entry) => normalizeHeraReel(entry, fallbackUsername))
    .filter((r): r is NormalizedIgReel => r !== null);

  return {
    items,
    nextCursor,
    hasMore,
    provider: 'herascrape',
  };
}

/**
 * Extracts raw media items from Herascrape's `GET /hashtags/{name}/top` payload
 * (supports `items`, `sections` layout units, and `medias`).
 */
function extractHashtagTopRawItems(data: Record<string, unknown>): unknown[] {
  if (Array.isArray(data.items) && data.items.length > 0) return data.items;
  if (Array.isArray(data.medias) && data.medias.length > 0) return data.medias;
  if (Array.isArray(data.sections)) {
    const out: unknown[] = [];
    for (const secRaw of data.sections) {
      const sec = asRecord(secRaw);
      const layout = asRecord(sec?.layout_content);
      if (!layout) continue;
      const medias = Array.isArray(layout.medias) ? layout.medias : [];
      for (const m of medias) out.push(m);
      const oneByTwo = asRecord(layout.one_by_two_item);
      const clips = asRecord(oneByTwo?.clips);
      if (Array.isArray(clips?.items)) {
        for (const c of clips.items) out.push(c);
      }
      const fillItems = Array.isArray(layout.fill_items) ? layout.fill_items : [];
      for (const f of fillItems) out.push(f);
    }
    return out;
  }
  return [];
}

async function requestHeraJson(
  pathAndQuery: string,
  opts?: IgProviderCallOptions & { useUtilityBase?: boolean }
): Promise<unknown> {
  const keys = discoverProviderApiKeys(HERASCRAPE_ENV_KEY_NAME, opts?.env);
  if (keys.length === 0) {
    throw new IgProviderError({
      provider: 'herascrape',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 503,
      errorCode: 'unconfigured',
      message: 'Herascrape API key is not configured.',
    });
  }

  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs =
    typeof opts?.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? Math.max(200, Math.round(opts.timeoutMs))
      : HERASCRAPE_TIMEOUT_MS;
  const baseUrl = opts?.useUtilityBase ? HERASCRAPE_UTILITY_BASE_URL : HERASCRAPE_IG_BASE_URL;
  const url = `${baseUrl}${pathAndQuery}`;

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
        const classified = classifyHeraScrapeError(resp.status, payload, rawText, keys);
        lastError = classified;
        if (classified.code === 'CREDIT_EXHAUSTED' && i < keys.length - 1) {
          continue;
        }
        throw classified;
      }

      const rootRec = asRecord(payload);
      if (
        rootRec &&
        typeof rootRec.status === 'string' &&
        rootRec.status.toLowerCase() !== 'success' &&
        rootRec.status.toLowerCase() !== 'ok'
      ) {
        const errCode = pickFirstString(rootRec.error_code, rootRec.errorCode).toLowerCase();
        const mappedStatus =
          errCode === 'insufficient_balance'
            ? 402
            : errCode === 'not_found'
              ? 404
              : errCode === 'billing_unavailable' || errCode === 'upstream_error'
                ? 503
                : 502;
        throw classifyHeraScrapeError(mappedStatus, payload, rawText, keys);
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
        provider: 'herascrape',
        code: 'UPSTREAM_UNAVAILABLE',
        statusCode: isNet ? 504 : 502,
        errorCode: isNet ? 'timeout_or_network' : 'fetch_error',
        detail: safeMsg,
        message: `Herascrape ${isNet ? 'timeout/network error' : 'request failed'}: ${safeMsg}`,
        cause: err,
      });
    } finally {
      cleanup();
    }
  }

  throw (
    lastError ??
    new IgProviderError({
      provider: 'herascrape',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 402,
      message: 'All Herascrape keys exhausted.',
    })
  );
}

/**
 * Resolves an Instagram username to its numeric `pk` (max 14 digits, string).
 * Checks:
 *   1. Direct numeric string input (0 calls)
 *   2. In-memory LRU map (0 calls)
 *   3. Optional `opts.lookupCreatorUserId` hook (e.g. Supabase `global_creators`, 0 API credits)
 *   4. Only on cache miss: calls `GET /users/username/{username}` and caches `pk` back immediately!
 */
export async function resolveHeraScrapeUserId(
  usernameOrId: string,
  opts?: IgProviderCallOptions
): Promise<string> {
  const raw = String(usernameOrId || '').trim();
  if (isNumericPkString(raw)) {
    return raw;
  }
  const cleanUser = normalizeIgHandle(raw);
  if (!cleanUser) {
    throw new IgProviderError({
      provider: 'herascrape',
      code: 'INVALID_INPUT',
      statusCode: 400,
      message: `Invalid Instagram username or user_id "${raw}".`,
    });
  }

  const cached = getCachedHeraScrapeUserId(cleanUser);
  if (cached) return cached;

  if (opts?.lookupCreatorUserId) {
    try {
      const dbPk = await opts.lookupCreatorUserId(cleanUser);
      if (dbPk && isNumericPkString(dbPk)) {
        setCachedUserId(cleanUser, dbPk);
        return dbPk;
      }
    } catch {
      // Non-fatal: fall through to live username lookup
    }
  }

  const profile = await heraScrapeAdapter.getProfile(cleanUser, opts);
  if (!profile.userId || !isNumericPkString(profile.userId)) {
    throw new IgProviderError({
      provider: 'herascrape',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: 404,
      message: `Could not resolve numeric user_id (pk) for @${cleanUser}.`,
    });
  }

  setCachedUserId(cleanUser, profile.userId);
  if (opts?.persistCreatorUserId) {
    await opts.persistCreatorUserId(cleanUser, profile.userId).catch(() => undefined);
  }
  return profile.userId;
}

export async function getHeraScrapeUserPosts(
  usernameOrId: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
): Promise<NormalizedIgPage<NormalizedIgReel>> {
  const userId = await resolveHeraScrapeUserId(usernameOrId, opts);
  const params = new URLSearchParams();
  const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
  if (effectiveCursor) params.set('cursor', effectiveCursor);
  const qs = params.toString();
  const payload = await requestHeraJson(
    `/users/${encodeURIComponent(userId)}/posts${qs ? `?${qs}` : ''}`,
    opts
  );
  const fallbackHandle = isNumericPkString(usernameOrId) ? '' : normalizeIgHandle(usernameOrId);
  return normalizeHeraPostsPayload(payload, fallbackHandle);
}

export async function searchHeraScrapeTop(
  query: string,
  cursor?: string | null,
  opts?: IgProviderCallOptions
): Promise<unknown> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw new IgProviderError({
      provider: 'herascrape',
      code: 'INVALID_INPUT',
      statusCode: 400,
      message: 'Search query must not be empty.',
    });
  }
  const params = new URLSearchParams({
    search_session_id: randomUUID(),
    serp_session_id: randomUUID(),
    query: cleanQuery,
  });
  const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
  if (effectiveCursor) params.set('cursor', effectiveCursor);
  return await requestHeraJson(`/search/top?${params.toString()}`, opts);
}

export async function resolveHeraScrapeMedia(
  input: { pk?: string; code?: string },
  opts?: IgProviderCallOptions
): Promise<unknown> {
  const params = new URLSearchParams();
  if (input.code) params.set('code', input.code.trim());
  else if (input.pk) params.set('pk', input.pk.trim());
  else {
    throw new IgProviderError({
      provider: 'herascrape',
      code: 'INVALID_INPUT',
      statusCode: 400,
      message: 'Provide either pk or code to resolve media.',
    });
  }
  return await requestHeraJson(`/resolve/media?${params.toString()}`, opts);
}

export const heraScrapeAdapter: IgProviderAdapter = {
  name: 'herascrape',
  supports: HERASCRAPE_CAPABILITIES,

  isConfigured(env?: Record<string, string | undefined>): boolean {
    return discoverProviderApiKeys(HERASCRAPE_ENV_KEY_NAME, env).length > 0;
  },

  async getProfile(username: string, opts?: IgProviderCallOptions): Promise<NormalizedIgProfile> {
    const clean = normalizeIgHandle(username);
    if (!clean) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram username "${username}".`,
      });
    }
    const payload = await requestHeraJson(`/users/username/${encodeURIComponent(clean)}`, opts);
    const profile = normalizeHeraProfile(payload, clean);
    if (profile.username && isNumericPkString(profile.userId) && opts?.persistCreatorUserId) {
      await opts.persistCreatorUserId(profile.username, profile.userId).catch(() => undefined);
    }
    return profile;
  },

  async getUserReels(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    const userId = await resolveHeraScrapeUserId(usernameOrId, opts);
    const params = new URLSearchParams();
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('cursor', effectiveCursor);
    if (opts?.sortByViews) params.set('sort_by_views', 'true');
    const qs = params.toString();

    const payload = await requestHeraJson(
      `/users/${encodeURIComponent(userId)}/reels${qs ? `?${qs}` : ''}`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.reels)
        ? data.reels
        : [];
    const fallbackHandle = isNumericPkString(usernameOrId) ? '' : normalizeIgHandle(usernameOrId);
    const items = rawItems
      .map((item) => normalizeHeraReel(item, fallbackHandle))
      .filter((r): r is NormalizedIgReel => r !== null);
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async getUserPosts(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    return getHeraScrapeUserPosts(usernameOrId, cursor, opts);
  },

  async getPost(shortcodeOrId: string, opts?: IgProviderCallOptions): Promise<NormalizedIgReel> {
    const raw = String(shortcodeOrId || '').trim();
    const postId = extractIgShortcode(raw) || (raw.match(/^\d+(?:_\d+)?$/) ? raw : '');
    if (!postId) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram post identifier "${raw}".`,
      });
    }
    const payload = await requestHeraJson(`/posts/${encodeURIComponent(postId)}`, opts);
    const data = unwrapHeraData(payload);
    const candidate = Array.isArray(data.items) && data.items[0] ? data.items[0] : data;
    const normalized = normalizeHeraReel(candidate, '', extractIgShortcode(raw));
    if (!normalized) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'NOT_FOUND_OR_PRIVATE',
        statusCode: 404,
        message: `Herascrape did not return post data for "${postId}".`,
      });
    }
    return normalized;
  },

  async searchUsers(
    query: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>> {
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: 'Search query must not be empty.',
      });
    }
    const params = new URLSearchParams({
      search_session_id: randomUUID(),
      serp_session_id: randomUUID(),
      query: cleanQuery,
    });
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('cursor', effectiveCursor);

    const payload = await requestHeraJson(`/search/users?${params.toString()}`, opts);
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawUsers = Array.isArray(data.users)
      ? data.users
      : Array.isArray(data.items)
        ? data.items
        : [];
    const items = rawUsers
      .map((u) => normalizeHeraSearchUser(u))
      .filter((u): u is NormalizedIgSearchUser => u !== null);
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async searchHashtagTop(
    tag: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    const cleanTag = stripHashtagPrefix(tag);
    if (!cleanTag) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid hashtag "${tag}".`,
      });
    }
    const params = new URLSearchParams();
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('cursor', effectiveCursor);
    const qs = params.toString();

    // STRICTLY call /hashtags/{cleanTag}/top — NEVER deprecated /recent or /reels (410 Gone).
    const payload = await requestHeraJson(
      `/hashtags/${encodeURIComponent(cleanTag)}/top${qs ? `?${qs}` : ''}`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawItems = extractHashtagTopRawItems(data);
    const clipsOnly = opts?.clipsOnly !== false;
    const items = rawItems
      .map((entry) => normalizeHeraReel(entry))
      .filter((r): r is NormalizedIgReel => {
        if (!r) return false;
        if (!clipsOnly) return true;
        // When product_type is provided, strictly keep Reels ('clips')
        return !r.productType || r.productType.toLowerCase() === 'clips';
      });
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async getSimilarCreators(
    userIdOrUsername: string,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>> {
    const userId = await resolveHeraScrapeUserId(userIdOrUsername, opts);
    const params = new URLSearchParams();
    if (opts?.expand) params.set('expand', 'true');
    const qs = params.toString();

    const payload = await requestHeraJson(
      `/users/${encodeURIComponent(userId)}/similar${qs ? `?${qs}` : ''}`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawUsers = Array.isArray(data.users)
      ? data.users
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.suggestions)
          ? data.suggestions
          : [];
    const items = rawUsers
      .map((u) => normalizeHeraSearchUser(u))
      .filter((u): u is NormalizedIgSearchUser => u !== null);
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async getTrendingAudio(
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgAudio>> {
    const params = new URLSearchParams();
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('cursor', effectiveCursor);
    const qs = params.toString();

    const payload = await requestHeraJson(`/audio/trending${qs ? `?${qs}` : ''}`, opts);
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.tracks)
        ? data.tracks
        : Array.isArray(data.audio)
          ? data.audio
          : [];
    const items = rawItems
      .map((item) => normalizeHeraAudioItem(item, true))
      .filter((a): a is NormalizedIgAudio => a !== null);
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async getAudioReels(
    audioId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    const cleanId = toCleanIdString(audioId);
    if (!cleanId) {
      throw new IgProviderError({
        provider: 'herascrape',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid audio_id "${audioId}".`,
      });
    }
    const params = new URLSearchParams();
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('cursor', effectiveCursor);
    const qs = params.toString();

    const payload = await requestHeraJson(
      `/audio/${encodeURIComponent(cleanId)}/medias${qs ? `?${qs}` : ''}`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.medias)
        ? data.medias
        : [];
    const items = rawItems
      .map((item) => normalizeHeraReel(item))
      .filter((r): r is NormalizedIgReel => r !== null);
    const nextCursor = extractHeraNextCursor(data, root);

    return {
      items,
      nextCursor,
      hasMore: extractHeraHasMore(data, nextCursor),
      provider: 'herascrape',
    };
  },

  async getBalance(opts?: IgProviderCallOptions): Promise<NormalizedIgBalance> {
    const payload = await requestHeraJson('/system/balance', {
      ...opts,
      useUtilityBase: true,
      timeoutMs: opts?.timeoutMs ?? 10_000,
    });
    const root = asRecord(payload) ?? {};
    const data = unwrapHeraData(payload);
    const rawBalance =
      data.balance_usd ?? data.balanceUsd ?? data.balance ?? root.balance_usd ?? root.balance;
    const num = Number(rawBalance);
    return {
      provider: 'herascrape',
      balanceUsd: Number.isFinite(num) ? Number(num.toFixed(4)) : null,
      rawStatus: pickFirstString(root.status) || undefined,
    };
  },
};
