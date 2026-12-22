/**
 * ScrapeCreators optional TERTIARY fallback adapter.
 *
 * Only invoked by `instagramProviderRouter` when:
 *   1. Both ShortVidAPI and Herascrape are unavailable/exhausted, AND
 *   2. Legacy `SCRAPECREATORS_API_KEY*` env keys exist.
 *
 * Wraps the existing `scrapeCreatorsFetch` key pool so multi-key rotation and Doppler
 * semantics remain 100% intact.
 */

import {
  AllScrapeCreatorsKeysExhaustedError,
  AllScrapeCreatorsKeysRateLimitedError,
  ScrapeCreatorsNotConfiguredError,
  hasAnyScrapeCreatorsKey,
  scrapeCreatorsFetch,
} from '../../scrapeCreatorsPool.ts';
import {
  IgProviderError,
  asRecord,
  computeSafeNormalizedEngagementRate,
  extractAudioFieldsFromMedia,
  extractCaptionString,
  extractIgShortcode,
  extractNormalizedPlayCount,
  isTimeoutOrNetworkError,
  normalizeIgHandle,
  pickFirstString,
  toCleanIdString,
  toSafeCount,
  toSafeIsoTimestamp,
  type IgProviderAdapter,
  type IgProviderCallOptions,
  type IgProviderCapabilities,
  type NormalizedIgPage,
  type NormalizedIgProfile,
  type NormalizedIgReel,
  type NormalizedIgSearchUser,
} from './types.ts';

export const SCRAPECREATORS_FALLBACK_CAPABILITIES: Readonly<IgProviderCapabilities> = {
  profile: true,
  userReels: true,
  userPosts: false,
  post: true,
  searchUsers: true,
  hashtagTop: false,
  similarCreators: false,
  trendingAudio: false,
  audioReels: false,
};

function mapScrapeCreatorsError(err: unknown, status?: number, detail?: string): IgProviderError {
  if (err instanceof IgProviderError) return err;
  if (err instanceof AllScrapeCreatorsKeysExhaustedError) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 402,
      errorCode: err.code,
      message: err.message,
      cause: err,
    });
  }
  if (err instanceof AllScrapeCreatorsKeysRateLimitedError) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'RATE_LIMITED',
      statusCode: 429,
      errorCode: err.code,
      message: err.message,
      cause: err,
    });
  }
  if (err instanceof ScrapeCreatorsNotConfiguredError) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'CREDIT_EXHAUSTED',
      statusCode: 503,
      errorCode: 'unconfigured',
      message: err.message,
      cause: err,
    });
  }
  if (status === 402 || status === 401) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'CREDIT_EXHAUSTED',
      statusCode: status,
      detail,
      message: `ScrapeCreators credits/auth exhausted (HTTP ${status}).`,
    });
  }
  if (status === 404 || status === 403) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'NOT_FOUND_OR_PRIVATE',
      statusCode: status,
      detail,
      message: `ScrapeCreators resource unavailable or private (HTTP ${status}).`,
    });
  }
  if (status === 429) {
    return new IgProviderError({
      provider: 'scrapecreators',
      code: 'RATE_LIMITED',
      statusCode: 429,
      detail,
      message: 'ScrapeCreators rate limited (HTTP 429).',
    });
  }
  const isNet = isTimeoutOrNetworkError(err);
  return new IgProviderError({
    provider: 'scrapecreators',
    code: 'UPSTREAM_UNAVAILABLE',
    statusCode: isNet ? 504 : status && status >= 500 ? status : 502,
    detail,
    message: err instanceof Error ? err.message : `ScrapeCreators upstream error (HTTP ${status ?? 502}).`,
    cause: err,
  });
}

function normalizeScReel(rawItem: unknown, fallbackHandle = '', fallbackCode = ''): NormalizedIgReel | null {
  const item = asRecord(rawItem);
  if (!item) return null;
  const media = asRecord(item.media) ?? asRecord(item.node) ?? item;
  const owner = asRecord(media.owner) ?? asRecord(media.user) ?? asRecord(item.owner) ?? {};
  const shortcode =
    extractIgShortcode(pickFirstString(media.shortcode, media.code, item.shortcode, item.code)) ||
    extractIgShortcode(pickFirstString(media.permalink, media.url, item.permalink, item.url)) ||
    extractIgShortcode(fallbackCode);
  if (!shortcode) return null;

  const views = extractNormalizedPlayCount(media, item);
  const likes = toSafeCount(media.like_count ?? media.likes ?? item.like_count);
  const comments = toSafeCount(media.comment_count ?? media.comments ?? item.comment_count);
  const audio = extractAudioFieldsFromMedia(media);
  const rawDuration = Number(media.video_duration ?? item.video_duration ?? Number.NaN);
  const videoVersions = Array.isArray(media.video_versions) ? media.video_versions : [];

  return {
    shortcode,
    id: toCleanIdString(media.id ?? media.pk ?? item.id ?? shortcode),
    username:
      normalizeIgHandle(pickFirstString(owner.username, media.username, fallbackHandle)) ||
      normalizeIgHandle(fallbackHandle),
    userId: toCleanIdString(owner.id ?? owner.pk ?? media.user_id),
    caption: extractCaptionString(media, item),
    postedAt: toSafeIsoTimestamp(media.taken_at_timestamp ?? media.taken_at ?? item.taken_at),
    durationSec: Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null,
    views,
    likes,
    comments,
    engagementRate: computeSafeNormalizedEngagementRate(views, likes, comments),
    thumbnailUrl: pickFirstString(media.thumbnail_url, media.display_url, item.thumbnail_url),
    videoUrl: pickFirstString(media.video_url, asRecord(videoVersions[0])?.url, item.video_url),
    audioId: audio.audioId,
    audioTitle: audio.audioTitle,
    audioArtist: audio.audioArtist,
    isOriginalAudio: audio.isOriginalAudio,
    productType: pickFirstString(media.product_type, item.product_type) || null,
    provider: 'scrapecreators',
  };
}

async function fetchScJson(pathAndQuery: string, opts?: IgProviderCallOptions): Promise<unknown> {
  try {
    const resp = await scrapeCreatorsFetch(pathAndQuery, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeoutMs: opts?.timeoutMs ?? 30_000,
      signal: opts?.signal,
      env: opts?.env,
      fetchImpl: opts?.fetchImpl,
      noRetryOnTimeout: true,
    });
    const text = await resp.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!resp.ok) {
      const detail = pickFirstString(asRecord(payload)?.message, asRecord(payload)?.error);
      throw mapScrapeCreatorsError(null, resp.status, detail);
    }
    return payload;
  } catch (err) {
    throw mapScrapeCreatorsError(err);
  }
}

export const scrapeCreatorsAdapter: IgProviderAdapter = {
  name: 'scrapecreators',
  supports: SCRAPECREATORS_FALLBACK_CAPABILITIES,

  isConfigured(env?: Record<string, string | undefined>): boolean {
    return hasAnyScrapeCreatorsKey(env);
  },

  async getProfile(username: string, opts?: IgProviderCallOptions): Promise<NormalizedIgProfile> {
    const clean = normalizeIgHandle(username);
    if (!clean) {
      throw new IgProviderError({
        provider: 'scrapecreators',
        code: 'INVALID_INPUT',
        statusCode: 400,
        message: `Invalid Instagram username "${username}".`,
      });
    }
    const payload = await fetchScJson(
      `/v1/instagram/profile?handle=${encodeURIComponent(clean)}&trim=true`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = asRecord(root.data) ?? root;
    const user = asRecord(data.user) ?? data;
    return {
      username: normalizeIgHandle(pickFirstString(user.username, clean)) || clean,
      userId: toCleanIdString(user.id ?? user.pk),
      fullName: pickFirstString(user.full_name, clean),
      bio: pickFirstString(user.biography, user.bio),
      followersCount: toSafeCount(
        asRecord(user.edge_followed_by)?.count ?? user.follower_count ?? user.followers_count
      ),
      followingCount: toSafeCount(asRecord(user.edge_follow)?.count ?? user.following_count),
      mediaCount: toSafeCount(asRecord(user.edge_owner_to_timeline_media)?.count ?? user.media_count),
      avatarUrl: pickFirstString(user.profile_pic_url_hd, user.profile_pic_url),
      isPrivate: Boolean(user.is_private),
      isVerified: Boolean(user.is_verified),
      provider: 'scrapecreators',
    };
  },

  async getUserReels(
    usernameOrId: string,
    cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgReel>> {
    const clean = normalizeIgHandle(usernameOrId) || toCleanIdString(usernameOrId);
    const params = new URLSearchParams();
    if (/^\d+$/.test(clean)) params.set('user_id', clean);
    else params.set('handle', clean);
    params.set('require_play_counts', 'true');
    params.set('trim', 'true');
    const effectiveCursor = (cursor ?? opts?.cursor ?? '').trim();
    if (effectiveCursor) params.set('max_id', effectiveCursor);

    const payload = await fetchScJson(`/v1/instagram/user/reels?${params.toString()}`, opts);
    const root = asRecord(payload) ?? {};
    const data = asRecord(root.data) ?? root;
    const rawItems = Array.isArray(data.items)
      ? data.items
      : Array.isArray(root.items)
        ? root.items
        : [];
    const items = rawItems
      .map((item) => normalizeScReel(item, clean))
      .filter((r): r is NormalizedIgReel => r !== null);
    const pagingInfo = asRecord(data.paging_info) ?? asRecord(root.paging_info);
    const nextCursor =
      pickFirstString(pagingInfo?.max_id, data.next_max_id, root.next_max_id, root.cursor) || null;
    const hasMore =
      typeof pagingInfo?.more_available === 'boolean'
        ? pagingInfo.more_available
        : Boolean(nextCursor);
    return { items, nextCursor, hasMore, provider: 'scrapecreators' };
  },

  async getPost(shortcodeOrUrl: string, opts?: IgProviderCallOptions): Promise<NormalizedIgReel> {
    const shortcode = extractIgShortcode(shortcodeOrUrl);
    const permalink = shortcode
      ? `https://www.instagram.com/reel/${shortcode}/`
      : String(shortcodeOrUrl || '').trim();
    const payload = await fetchScJson(
      `/v1/instagram/post?url=${encodeURIComponent(permalink)}&include_play_count=true&download_media=false`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = asRecord(root.data) ?? root;
    const candidate = Array.isArray(data.items) && data.items[0] ? data.items[0] : data;
    const normalized = normalizeScReel(candidate, '', shortcode);
    if (!normalized) {
      throw new IgProviderError({
        provider: 'scrapecreators',
        code: 'NOT_FOUND_OR_PRIVATE',
        statusCode: 404,
        message: `ScrapeCreators did not return post data for "${shortcode || permalink}".`,
      });
    }
    return normalized;
  },

  async searchUsers(
    query: string,
    _cursor?: string | null,
    opts?: IgProviderCallOptions
  ): Promise<NormalizedIgPage<NormalizedIgSearchUser>> {
    const cleanQuery = String(query || '').trim();
    const payload = await fetchScJson(
      `/v1/instagram/search/profiles?query=${encodeURIComponent(cleanQuery)}`,
      opts
    );
    const root = asRecord(payload) ?? {};
    const data = asRecord(root.data) ?? root;
    const rawUsers = Array.isArray(data.users)
      ? data.users
      : Array.isArray(root.users)
        ? root.users
        : Array.isArray(data.profiles)
          ? data.profiles
          : [];
    const items: NormalizedIgSearchUser[] = [];
    for (const u of rawUsers) {
      const rec = asRecord(u);
      const user = asRecord(rec?.user) ?? rec;
      const username = normalizeIgHandle(pickFirstString(user?.username, user?.handle));
      if (!username) continue;
      items.push({
        username,
        userId: toCleanIdString(user?.pk ?? user?.id),
        fullName: pickFirstString(user?.full_name, username),
        followersCount: toSafeCount(user?.follower_count ?? user?.followers_count),
        avatarUrl: pickFirstString(user?.profile_pic_url_hd, user?.profile_pic_url),
        isPrivate: Boolean(user?.is_private),
        isVerified: Boolean(user?.is_verified),
        provider: 'scrapecreators',
      });
    }
    return { items, nextCursor: null, hasMore: false, provider: 'scrapecreators' };
  },
};
