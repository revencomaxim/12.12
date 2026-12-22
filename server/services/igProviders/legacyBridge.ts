/**
 * Compatibility bridge between legacy ScrapeCreators endpoint paths/payload shapes
 * and the capability-aware ShortVidAPI + Herascrape + ScrapeCreators provider router.
 *
 * Also provides:
 * - Zero-migration Supabase `global_creators` numeric `pk` cache hooks (`ig_pk:<digits>` in `niche_tags`)
 * - Legacy item converters so `parseSingleReelObject`, `extractAudioFromRawReel`,
 *   `mergeChannelPulseMediaSources`, and VideoRadar parsers consume ShortVidAPI / Herascrape
 *   results losslessly.
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AllIgProvidersExhaustedError,
  IgProviderError,
  asRecord,
  extractIgShortcode,
  isNumericPkString,
  normalizeIgHandle,
  stripHashtagPrefix,
  toCleanIdString,
  type IgProviderCallOptions,
  type NormalizedIgAudio,
  type NormalizedIgProfile,
  type NormalizedIgReel,
  type NormalizedIgSearchUser,
} from './types.ts';
import {
  getHeraScrapeUserPosts,
  heraScrapeAdapter,
  normalizeHeraReel,
  normalizeHeraSearchUser,
  searchHeraScrapeTop,
  seedHeraScrapeUserIdCache,
} from './heraScrapeAdapter.ts';
import { shortVidApiAdapter } from './shortVidApiAdapter.ts';
import { getInstagramProviderRouter } from './instagramProviderRouter.ts';
import { hasAnyScrapeCreatorsKey } from '../../scrapeCreatorsPool.ts';

const IG_PK_TAG_PREFIX = 'ig_pk:';

export function hasNonScIgProviderConfigured(
  env?: Record<string, string | undefined>
): boolean {
  return shortVidApiAdapter.isConfigured(env) || heraScrapeAdapter.isConfigured(env);
}

/**
 * Extracts cached numeric Instagram `pk` from `global_creators.niche_tags` (`ig_pk:<digits>`).
 */
export function extractCachedPkFromCreatorTags(tags: unknown): string | null {
  if (!Array.isArray(tags)) return null;
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const trimmed = tag.trim();
    if (!trimmed.startsWith(IG_PK_TAG_PREFIX)) continue;
    const candidate = trimmed.slice(IG_PK_TAG_PREFIX.length).trim();
    if (isNumericPkString(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Builds zero-migration `lookupCreatorUserId` / `persistCreatorUserId` hooks backed by
 * existing `public.global_creators.niche_tags` (`ig_pk:<digits>`).
 */
export function createSupabaseCreatorPkHooks(
  supabase: SupabaseClient | null | undefined
): Pick<IgProviderCallOptions, 'lookupCreatorUserId' | 'persistCreatorUserId'> {
  if (!supabase || typeof supabase.from !== 'function') {
    return {};
  }

  return {
    async lookupCreatorUserId(username: string): Promise<string | null> {
      const cleanHandle = normalizeIgHandle(username);
      if (!cleanHandle) return null;
      try {
        const table = supabase.from('global_creators');
        const sel = typeof table.select === 'function' ? table.select('niche_tags') : null;
        const eq = sel && typeof sel.eq === 'function' ? sel.eq('handle', cleanHandle) : null;
        if (!eq) return null;

        let row: Record<string, unknown> | null = null;
        if (typeof (eq as unknown as { maybeSingle?: unknown }).maybeSingle === 'function') {
          const res = await (
            eq as unknown as { maybeSingle: () => PromiseLike<{ data?: unknown; error?: unknown }> }
          ).maybeSingle();
          if (res.error || !res.data || typeof res.data !== 'object') return null;
          row = res.data as Record<string, unknown>;
        } else {
          const res = (await (eq as unknown as Promise<{ data?: unknown; error?: unknown }>)) || {};
          if (res.error) return null;
          if (Array.isArray(res.data) && res.data[0] && typeof res.data[0] === 'object') {
            row = res.data[0] as Record<string, unknown>;
          } else if (res.data && typeof res.data === 'object') {
            row = res.data as Record<string, unknown>;
          }
        }
        return extractCachedPkFromCreatorTags(row?.niche_tags);
      } catch {
        return null;
      }
    },

    async persistCreatorUserId(username: string, userId: string): Promise<void> {
      const cleanHandle = normalizeIgHandle(username);
      const cleanPk = toCleanIdString(userId);
      if (!cleanHandle || !isNumericPkString(cleanPk)) return;
      try {
        const table = supabase.from('global_creators');
        let existingRow: Record<string, unknown> | null = null;
        if (typeof table.select === 'function') {
          const sel = table.select('handle, niche_tags');
          const eq = typeof sel.eq === 'function' ? sel.eq('handle', cleanHandle) : null;
          if (eq && typeof (eq as unknown as { maybeSingle?: unknown }).maybeSingle === 'function') {
            const res = await (
              eq as unknown as { maybeSingle: () => PromiseLike<{ data?: unknown }> }
            ).maybeSingle();
            if (res?.data && typeof res.data === 'object') {
              existingRow = res.data as Record<string, unknown>;
            }
          }
        }

        const existingTags = Array.isArray(existingRow?.niche_tags)
          ? (existingRow.niche_tags as unknown[])
              .map((t) => String(t || '').trim())
              .filter((t) => Boolean(t) && !t.startsWith(IG_PK_TAG_PREFIX))
          : [];
        const pkTag = `${IG_PK_TAG_PREFIX}${cleanPk}`;
        const nextTags = Array.from(new Set([...existingTags, pkTag]));
        const nowIso = new Date().toISOString();

        if (existingRow && typeof table.update === 'function') {
          const upd = table.update({ niche_tags: nextTags, updated_at: nowIso });
          if (upd && typeof upd.eq === 'function') {
            await upd.eq('handle', cleanHandle);
            return;
          }
        }

        if (typeof table.upsert === 'function') {
          await table.upsert(
            { handle: cleanHandle, niche_tags: nextTags, updated_at: nowIso },
            { onConflict: 'handle' }
          );
        }
      } catch {
        // Non-fatal: in-memory LRU still preserves pk
      }
    },
  };
}

export function normalizedReelToLegacyRawItem(reel: NormalizedIgReel): Record<string, unknown> {
  const takenAtSec = reel.postedAt ? Math.floor(Date.parse(reel.postedAt) / 1000) : null;
  const safeTakenAt =
    typeof takenAtSec === 'number' && Number.isFinite(takenAtSec) && takenAtSec > 0
      ? takenAtSec
      : null;
  const cleanHandle = normalizeIgHandle(reel.username) || 'unknown';
  const isFeedPhoto = reel.productType?.toLowerCase() === 'feed' && !reel.videoUrl;

  let clipsMetadata: Record<string, unknown> | undefined;
  if (reel.audioId) {
    clipsMetadata = reel.isOriginalAudio
      ? {
          original_sound_info: {
            audio_asset_id: reel.audioId,
            original_audio_title: reel.audioTitle || 'Original audio',
            ig_artist: {
              username: reel.audioArtist || (cleanHandle !== 'unknown' ? cleanHandle : ''),
            },
          },
        }
      : {
          music_info: {
            music_asset_info: {
              audio_asset_id: reel.audioId,
              title: reel.audioTitle || 'Untitled Track',
              display_artist: reel.audioArtist || 'Unknown Artist',
            },
          },
        };
  }

  return {
    pk: reel.id || reel.shortcode,
    id: reel.id || reel.shortcode,
    code: reel.shortcode,
    shortcode: reel.shortcode,
    permalink: `https://www.instagram.com/reel/${reel.shortcode}/`,
    url: `https://www.instagram.com/reel/${reel.shortcode}/`,
    media_type: isFeedPhoto ? 1 : 2,
    product_type: reel.productType || 'clips',
    is_video: !isFeedPhoto,
    play_count: reel.views,
    video_play_count: reel.views,
    like_count: reel.likes,
    comment_count: reel.comments,
    caption: reel.caption ? { text: reel.caption } : null,
    taken_at: safeTakenAt,
    taken_at_timestamp: safeTakenAt,
    video_duration: reel.durationSec,
    thumbnail_url: reel.thumbnailUrl || null,
    display_url: reel.thumbnailUrl || null,
    video_url: reel.videoUrl || null,
    video_versions: reel.videoUrl ? [{ url: reel.videoUrl }] : [],
    user: {
      pk: reel.userId || null,
      id: reel.userId || null,
      username: cleanHandle,
    },
    owner: {
      pk: reel.userId || null,
      id: reel.userId || null,
      username: cleanHandle,
    },
    ...(clipsMetadata ? { clips_metadata: clipsMetadata } : {}),
    _ig_provider: reel.provider,
  };
}

export function normalizedProfileToLegacyPayload(
  profile: NormalizedIgProfile
): Record<string, unknown> {
  const userObj = {
    id: profile.userId || null,
    pk: profile.userId || null,
    username: profile.username,
    full_name: profile.fullName || profile.username,
    biography: profile.bio || '',
    follower_count: profile.followersCount,
    followers_count: profile.followersCount,
    following_count: profile.followingCount,
    media_count: profile.mediaCount,
    edge_followed_by: { count: profile.followersCount },
    edge_follow: { count: profile.followingCount },
    edge_owner_to_timeline_media: { count: profile.mediaCount },
    profile_pic_url: profile.avatarUrl || null,
    profile_pic_url_hd: profile.avatarUrl || null,
    is_private: profile.isPrivate,
    is_verified: profile.isVerified,
  };
  return {
    status: 'ok',
    data: { user: userObj },
    user: userObj,
    _ig_provider: profile.provider,
  };
}

export function normalizedSearchUserToLegacyItem(
  user: NormalizedIgSearchUser
): Record<string, unknown> {
  return {
    pk: user.userId || null,
    id: user.userId || null,
    username: user.username,
    full_name: user.fullName || user.username,
    follower_count: user.followersCount,
    profile_pic_url: user.avatarUrl || null,
    profile_pic_url_hd: user.avatarUrl || null,
    is_private: user.isPrivate,
    is_verified: user.isVerified,
  };
}

export function normalizedAudioToLegacyRawItem(audio: NormalizedIgAudio): Record<string, unknown> {
  const durationMs =
    typeof audio.durationSec === 'number' && Number.isFinite(audio.durationSec) && audio.durationSec > 0
      ? Math.round(audio.durationSec * 1000)
      : null;

  return {
    clips_metadata: {
      music_info: {
        music_asset_info: {
          audio_asset_id: audio.audioId,
          title: audio.title || 'Untitled Track',
          display_artist: audio.artist || 'Unknown Artist',
          duration_in_ms: durationMs,
          cover_artwork_uri: audio.coverUrl || null,
          cover_artwork_thumbnail_uri: audio.coverUrl || null,
        },
        music_consumption_info: {
          formatted_clips_media_count: audio.usageCount ?? null,
          is_trending_in_clips: audio.isTrending,
        },
      },
    },
    _ig_provider: audio.provider,
  };
}

function buildTopSearchHashtagSlug(query: string): string {
  const cleaned = stripHashtagPrefix(
    query
      .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
      .trim()
      .replace(/\s+/g, '')
  );
  return cleaned;
}

function extractHeraTopSearchPayloadItems(
  rawPayload: unknown
): { rawItems: Record<string, unknown>[]; nextCursor: string | null } {
  const root = asRecord(rawPayload) ?? {};
  const data = asRecord(root.data) ?? root;
  const rawItems: Record<string, unknown>[] = [];
  const seenCodes = new Set<string>();

  const pushReel = (reel: NormalizedIgReel | null) => {
    if (!reel || seenCodes.has(reel.shortcode)) return;
    seenCodes.add(reel.shortcode);
    rawItems.push(normalizedReelToLegacyRawItem(reel));
  };

  const candidates = [
    data.items,
    data.medias,
    data.reels,
    data.posts,
    root.items,
    root.medias,
  ];
  for (const arr of candidates) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      pushReel(normalizeHeraReel(entry));
    }
  }

  if (Array.isArray(data.sections)) {
    for (const sec of data.sections) {
      const layout = asRecord(asRecord(sec)?.layout_content);
      if (!layout) continue;
      const medias = Array.isArray(layout.medias) ? layout.medias : [];
      for (const m of medias) pushReel(normalizeHeraReel(m));
      const fillItems = Array.isArray(layout.fill_items) ? layout.fill_items : [];
      for (const f of fillItems) pushReel(normalizeHeraReel(f));
      const oneByTwo = asRecord(layout.one_by_two_item);
      const clips = asRecord(oneByTwo?.clips);
      if (Array.isArray(clips?.items)) {
        for (const c of clips.items) pushReel(normalizeHeraReel(c));
      }
    }
  }

  const usersArr = Array.isArray(data.users) ? data.users : Array.isArray(root.users) ? root.users : [];
  for (const u of usersArr) {
    const parsedUser = normalizeHeraSearchUser(u);
    if (parsedUser && isNumericPkString(parsedUser.userId)) {
      seedHeraScrapeUserIdCache(parsedUser.username, parsedUser.userId);
    }
  }

  const cursor =
    (typeof data.next_cursor === 'string' && data.next_cursor) ||
    (typeof data.cursor === 'string' && data.cursor) ||
    (typeof root.next_cursor === 'string' && root.next_cursor) ||
    null;

  return { rawItems, nextCursor: cursor };
}

/**
 * Routes a legacy ScrapeCreators relative Instagram path through `instagramProviderRouter`
 * when at least one non-ScrapeCreators provider (`SHORTVID_API_KEY` or `HERASCRAPE_API_KEY`)
 * is configured.
 *
 * Returns `{ handled: false }` ONLY when:
 * - Neither ShortVidAPI nor Herascrape is configured (allowing SC-only tests/setups), OR
 * - The path targets a non-Instagram or ScrapeCreators-only endpoint (e.g. `/v2/instagram/media/transcript`, `/v1/tiktok/*`).
 */
export async function routeLegacyInstagramPath(
  pathAndQuery: string,
  opts?: IgProviderCallOptions & {
    supabase?: SupabaseClient | null;
  }
): Promise<{ handled: boolean; payload?: unknown }> {
  const env = opts?.env;
  if (!hasNonScIgProviderConfigured(env)) {
    return { handled: false };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pathAndQuery, 'https://api.scrapecreators.com');
  } catch {
    return { handled: false };
  }

  const pathname = parsedUrl.pathname.replace(/\/+$/, '');
  const sp = parsedUrl.searchParams;
  const router = getInstagramProviderRouter();
  const pkHooks = createSupabaseCreatorPkHooks(opts?.supabase);
  const callOpts: IgProviderCallOptions = {
    ...pkHooks,
    ...opts,
  };

  try {
    if (pathname === '/v1/instagram/profile') {
      const handle = sp.get('handle') || sp.get('username') || '';
      const profile = await router.getProfile(handle, callOpts);
      return { handled: true, payload: normalizedProfileToLegacyPayload(profile) };
    }

    if (pathname === '/v1/instagram/user/reels') {
      const userOrId = sp.get('user_id') || sp.get('handle') || sp.get('username') || '';
      const cursor = sp.get('max_id') || sp.get('cursor') || null;
      const sortByViews = sp.get('sort_by_views') === 'true';
      const page = await router.getUserReels(userOrId, cursor, {
        ...callOpts,
        sortByViews,
      });
      const items = page.items.map(normalizedReelToLegacyRawItem);
      return {
        handled: true,
        payload: {
          items,
          reels: items,
          paging_info: { max_id: page.nextCursor, more_available: page.hasMore },
          next_max_id: page.nextCursor,
          next_cursor: page.nextCursor,
          has_more: page.hasMore,
          _ig_provider: page.provider,
        },
      };
    }

    if (pathname === '/v2/instagram/user/posts') {
      const userOrId = sp.get('user_id') || sp.get('handle') || sp.get('username') || '';
      const cursor = sp.get('max_id') || sp.get('cursor') || null;
      if (heraScrapeAdapter.isConfigured(env)) {
        try {
          const page = await getHeraScrapeUserPosts(userOrId, cursor, callOpts);
          const items = page.items.map(normalizedReelToLegacyRawItem);
          return {
            handled: true,
            payload: {
              items,
              posts: items,
              paging_info: { max_id: page.nextCursor, more_available: page.hasMore },
              next_cursor: page.nextCursor,
              has_more: page.hasMore,
              _ig_provider: page.provider,
            },
          };
        } catch (err) {
          if (!(err instanceof IgProviderError) || err.code !== 'CREDIT_EXHAUSTED') {
            throw err;
          }
        }
      }
      const fallbackPage = await router.getUserReels(userOrId, cursor, callOpts);
      const items = fallbackPage.items.map(normalizedReelToLegacyRawItem);
      return {
        handled: true,
        payload: {
          items,
          posts: items,
          paging_info: { max_id: fallbackPage.nextCursor, more_available: fallbackPage.hasMore },
          next_cursor: fallbackPage.nextCursor,
          has_more: fallbackPage.hasMore,
          _ig_provider: fallbackPage.provider,
        },
      };
    }

    if (pathname === '/v1/instagram/post') {
      const target = sp.get('url') || sp.get('shortcode') || sp.get('code') || sp.get('id') || '';
      const post = await router.getPost(target, callOpts);
      return { handled: true, payload: normalizedReelToLegacyRawItem(post) };
    }

    if (pathname === '/v1/instagram/search/profiles') {
      const query = sp.get('query') || sp.get('q') || '';
      const cursor = sp.get('cursor') || null;
      const page = await router.searchUsers(query, cursor, callOpts);
      const users = page.items.map(normalizedSearchUserToLegacyItem);
      return {
        handled: true,
        payload: {
          users,
          profiles: users,
          next_cursor: page.nextCursor,
          has_more: page.hasMore,
          _ig_provider: page.provider,
        },
      };
    }

    if (pathname === '/v1/instagram/search/hashtag' || pathname === '/v1/instagram/hashtag') {
      const tag = sp.get('tag') || sp.get('hashtag') || sp.get('query') || '';
      const cursor = sp.get('cursor') || sp.get('max_id') || null;
      const page = await router.searchHashtagTop(tag, cursor, {
        ...callOpts,
        clipsOnly: true,
      });
      const items = page.items.map(normalizedReelToLegacyRawItem);
      return {
        handled: true,
        payload: {
          items,
          posts: items,
          paging_info: { max_id: page.nextCursor, more_available: page.hasMore },
          next_cursor: page.nextCursor,
          has_more: page.hasMore,
          _ig_provider: page.provider,
        },
      };
    }

    if (pathname === '/v1/instagram/audio/reels') {
      const audioId = sp.get('audio_id') || sp.get('audioId') || '';
      const cursor = sp.get('cursor') || sp.get('max_id') || null;
      const page = await router.getAudioReels(audioId, cursor, callOpts);
      const items = page.items.map(normalizedReelToLegacyRawItem);
      return {
        handled: true,
        payload: {
          items,
          paging_info: { max_id: page.nextCursor, more_available: page.hasMore },
          next_cursor: page.nextCursor,
          has_more: page.hasMore,
          _ig_provider: page.provider,
        },
      };
    }

    if (pathname === '/v1/instagram/audio/trending' || pathname === '/v1/instagram/reels/trending') {
      const cursor = sp.get('cursor') || null;
      const page = await router.getTrendingAudio(cursor, callOpts);
      const items = page.items.map(normalizedAudioToLegacyRawItem);
      return {
        handled: true,
        payload: {
          items,
          next_cursor: page.nextCursor,
          has_more: page.hasMore,
          _ig_provider: page.provider,
        },
      };
    }

    if (
      pathname === '/v1/instagram/search/popular' ||
      pathname === '/v2/instagram/reels/search'
    ) {
      if (!heraScrapeAdapter.isConfigured(env)) {
        return { handled: false };
      }
      const query = (sp.get('query') || sp.get('q') || '').trim();
      const cursor = sp.get('cursor') || sp.get('max_id') || null;
      const slug = buildTopSearchHashtagSlug(query);
      if (!query && !slug) {
        return { handled: true, payload: { items: [], posts: [] } };
      }

      const explicitHashtag = query.startsWith('#') || (!query.includes(' ') && slug.length >= 2);
      if (explicitHashtag && slug) {
        const tagPage = await router.searchHashtagTop(slug, cursor, {
          ...callOpts,
          clipsOnly: true,
        });
        const items = tagPage.items.map(normalizedReelToLegacyRawItem);
        return {
          handled: true,
          payload: {
            items,
            posts: items,
            cursor: tagPage.nextCursor,
            next_cursor: tagPage.nextCursor,
            has_more: tagPage.hasMore,
            _ig_provider: tagPage.provider,
          },
        };
      }

      let topItems: Record<string, unknown>[] = [];
      let nextCursor: string | null = null;
      try {
        const topRaw = await searchHeraScrapeTop(query, cursor, callOpts);
        const extracted = extractHeraTopSearchPayloadItems(topRaw);
        topItems = extracted.rawItems;
        nextCursor = extracted.nextCursor;
      } catch (err) {
        if (err instanceof IgProviderError && err.code === 'CREDIT_EXHAUSTED') {
          throw new AllIgProvidersExhaustedError({
            operation: 'hashtagTop',
            attemptedProviders: ['herascrape'],
            errors: [{ provider: 'herascrape', code: err.code, statusCode: err.statusCode }],
          });
        }
        // Soft fallback to hashtag/top below on non-credit errors
      }

      if (topItems.length < 3 && slug.length >= 2) {
        const tagPage = await router.searchHashtagTop(slug, cursor, {
          ...callOpts,
          clipsOnly: true,
        });
        const existingCodes = new Set(
          topItems.map((it) => extractIgShortcode(String(it.shortcode || it.code || '')))
        );
        for (const reel of tagPage.items) {
          if (existingCodes.has(reel.shortcode)) continue;
          existingCodes.add(reel.shortcode);
          topItems.push(normalizedReelToLegacyRawItem(reel));
        }
        if (!nextCursor) nextCursor = tagPage.nextCursor;
      }

      return {
        handled: true,
        payload: {
          items: topItems,
          posts: topItems,
          cursor: nextCursor,
          next_cursor: nextCursor,
          has_more: Boolean(nextCursor),
          _ig_provider: 'herascrape',
        },
      };
    }

    return { handled: false };
  } catch (err) {
    if (err instanceof AllIgProvidersExhaustedError) {
      if (
        hasAnyScrapeCreatorsKey(env) &&
        !err.attemptedProviders.includes('scrapecreators') &&
        (pathname === '/v1/instagram/search/hashtag' ||
          pathname === '/v1/instagram/hashtag' ||
          pathname === '/v1/instagram/audio/reels' ||
          pathname === '/v1/instagram/audio/trending' ||
          pathname === '/v1/instagram/reels/trending' ||
          pathname === '/v1/instagram/search/popular' ||
          pathname === '/v2/instagram/reels/search')
      ) {
        return { handled: false };
      }
      throw err;
    }
    if (err instanceof IgProviderError) {
      if (err.code === 'CREDIT_EXHAUSTED') {
        if (
          hasAnyScrapeCreatorsKey(env) &&
          err.provider !== 'scrapecreators' &&
          (pathname === '/v1/instagram/search/hashtag' ||
            pathname === '/v1/instagram/hashtag' ||
            pathname === '/v1/instagram/audio/reels' ||
            pathname === '/v1/instagram/audio/trending' ||
            pathname === '/v1/instagram/reels/trending' ||
            pathname === '/v1/instagram/search/popular' ||
            pathname === '/v2/instagram/reels/search')
        ) {
          return { handled: false };
        }
        throw new AllIgProvidersExhaustedError({
          operation: 'post',
          attemptedProviders: [err.provider],
          errors: [{ provider: err.provider, code: err.code, statusCode: err.statusCode }],
          message: err.message,
        });
      }
      if (err.code === 'NOT_FOUND_OR_PRIVATE') {
        if (
          pathname === '/v1/instagram/search/profiles' ||
          pathname === '/v1/instagram/search/popular' ||
          pathname === '/v2/instagram/reels/search' ||
          pathname === '/v1/instagram/search/hashtag'
        ) {
          return { handled: true, payload: { users: [], profiles: [], items: [], posts: [] } };
        }
        throw new Error(`Instagram provider returned HTTP 404 (not found or private): ${err.message}`);
      }
      if (err.code === 'RATE_LIMITED') {
        throw new Error(`Instagram provider rate limited (429): ${err.message}`);
      }
      if (err.code === 'INVALID_INPUT') {
        throw new Error(`Invalid Instagram lookup parameter: ${err.message}`);
      }
    }
    throw err;
  }
}
