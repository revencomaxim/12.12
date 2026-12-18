import type { SupabaseClient } from '@supabase/supabase-js';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import {
  toCanonicalVideoIdKey,
  normalizeExcludeVideoIds,
  VIDEO_RADAR_SEEN_MAX_IDS,
} from '../../utils/videoRadarSeenHistory.ts';

const SEEN_MEMORY_MAX_USERS = 2_000;
const SEEN_MEMORY_MAX_IDS_PER_USER = 1_500;
const SEEN_DB_QUERY_LIMIT = 2_500;

interface UserSeenMemoryBucket {
  ids: Set<string>;
  updatedAt: number;
}

/**
 * Bounded per-user in-memory fallback (used ONLY for immediate consistency and transient DB
 * write failures; never grows unbounded).
 */
const seenMemoryByUser = new Map<string, UserSeenMemoryBucket>();
let warnedMissingSeenTable = false;

export function clearRadarSeenMemoryForTests(): void {
  seenMemoryByUser.clear();
  warnedMissingSeenTable = false;
}

export function getRadarSeenMemoryStatsForTests(): { users: number; maxUsers: number } {
  return { users: seenMemoryByUser.size, maxUsers: SEEN_MEMORY_MAX_USERS };
}

/**
 * Normalizes any reel identifier (shortcode, numeric/string id, or full Instagram permalink)
 * to a canonical lowercase video ID so the same reel never leaks back under different formats.
 */
export function normalizeRadarVideoId(raw: unknown): string | null {
  const canonical = toCanonicalVideoIdKey(raw);
  return canonical || null;
}

export function normalizeRadarVideoIdList(
  ids: Iterable<unknown>,
  maxCount = VIDEO_RADAR_SEEN_MAX_IDS
): string[] {
  const rawList = Array.from(ids);
  return normalizeExcludeVideoIds(rawList, maxCount).map((id) => id.toLowerCase());
}

function isMissingSeenTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code || '').trim();
  const msg = String(rec.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('user_seen_videos') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function addToBoundedMemoryBucket(userId: string, normalizedIds: string[]): void {
  if (!userId || normalizedIds.length === 0) return;
  const existing = touchBoundedMapEntry(seenMemoryByUser, userId);
  const bucket: UserSeenMemoryBucket = existing || {
    ids: new Set<string>(),
    updatedAt: Date.now(),
  };

  for (const id of normalizedIds) {
    if (bucket.ids.has(id)) {
      bucket.ids.delete(id);
    }
    bucket.ids.add(id);
  }

  // Enforce strict per-user ID cap (evict oldest entries first)
  while (bucket.ids.size > SEEN_MEMORY_MAX_IDS_PER_USER) {
    const oldest = bucket.ids.values().next().value;
    if (oldest === undefined) break;
    bucket.ids.delete(oldest);
  }
  bucket.updatedAt = Date.now();

  setBoundedMapEntry(seenMemoryByUser, userId, bucket, SEEN_MEMORY_MAX_USERS);
}

/**
 * Loads the complete seen video ID set for a user exclusively from `public.user_seen_videos`
 * (single source of truth — zero `user_reel_impressions` queries in the feed hot path),
 * merged with client-provided `excludeIds` and bounded per-user memory fallback.
 */
export async function loadUserSeenVideoIds(params: {
  userId?: string | null;
  clientExcludeIds?: Iterable<unknown>;
  supabase?: SupabaseClient | null;
}): Promise<Set<string>> {
  const userId = String(params.userId || '').trim();
  const merged = new Set<string>();

  if (params.clientExcludeIds) {
    for (const id of normalizeRadarVideoIdList(params.clientExcludeIds)) {
      merged.add(id);
    }
  }

  if (userId) {
    const mem = touchBoundedMapEntry(seenMemoryByUser, userId);
    if (mem) {
      for (const id of mem.ids) {
        merged.add(id);
      }
    }
  }

  if (params.supabase && userId && userId !== 'guest' && userId !== 'local-user' && !/^guest[:_-]/i.test(userId)) {
    try {
      const { data, error } = await params.supabase
        .from('user_seen_videos')
        .select('video_id')
        .eq('user_id', userId)
        .order('seen_at', { ascending: false })
        .limit(SEEN_DB_QUERY_LIMIT);

      if (error) {
        if (isMissingSeenTableError(error)) {
          if (!warnedMissingSeenTable) {
            warnedMissingSeenTable = true;
            console.warn(
              '[RadarSeenService] public.user_seen_videos not found — using bounded memory + client excludeIds fallback.'
            );
          }
        } else {
          console.warn('[RadarSeenService] Failed reading user_seen_videos:', error.message);
        }
      } else if (Array.isArray(data)) {
        const dbIds: string[] = [];
        for (const row of data as Array<{ video_id?: unknown }>) {
          const norm = normalizeRadarVideoId(row.video_id);
          if (norm) {
            merged.add(norm);
            dbIds.push(norm);
          }
        }
        if (dbIds.length > 0) {
          addToBoundedMemoryBucket(userId, dbIds);
        }
      }
    } catch (err) {
      if (!isMissingSeenTableError(err)) {
        console.warn(
          '[RadarSeenService] Unexpected error reading user_seen_videos:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  return merged;
}

/**
 * Records delivered or viewed reel IDs into `public.user_seen_videos` (`user_id`, `video_id`, `seen_at`)
 * and updates the bounded per-user memory fallback immediately.
 */
export async function recordUserSeenVideoIds(params: {
  userId?: string | null;
  videoIds: Iterable<unknown>;
  supabase?: SupabaseClient | null;
  awaitDb?: boolean;
}): Promise<{ recordedCount: number; persistedToDb: boolean }> {
  const userId = String(params.userId || '').trim();
  const normalized = normalizeRadarVideoIdList(params.videoIds, 200);
  if (!userId || normalized.length === 0) {
    return { recordedCount: 0, persistedToDb: false };
  }

  addToBoundedMemoryBucket(userId, normalized);

  if (!params.supabase || userId === 'guest' || userId === 'local-user' || /^guest[:_-]/i.test(userId)) {
    return { recordedCount: normalized.length, persistedToDb: false };
  }

  const nowIso = new Date().toISOString();
  const rows = normalized.map((video_id) => ({
    user_id: userId,
    video_id,
    seen_at: nowIso,
  }));

  const dbWrite = (async (): Promise<boolean> => {
    try {
      const { error } = await params.supabase!
        .from('user_seen_videos')
        .upsert(rows, { onConflict: 'user_id,video_id' });
      if (error) {
        if (isMissingSeenTableError(error)) {
          if (!warnedMissingSeenTable) {
            warnedMissingSeenTable = true;
            console.warn(
              '[RadarSeenService] public.user_seen_videos not found during upsert — kept in bounded memory fallback.'
            );
          }
        } else {
          console.warn('[RadarSeenService] user_seen_videos upsert warning:', error.message);
        }
        return false;
      }
      return true;
    } catch (err) {
      if (!isMissingSeenTableError(err)) {
        console.warn(
          '[RadarSeenService] user_seen_videos upsert error:',
          err instanceof Error ? err.message : String(err)
        );
      }
      return false;
    }
  })();

  if (params.awaitDb) {
    const persistedToDb = await dbWrite;
    return { recordedCount: normalized.length, persistedToDb };
  }

  void dbWrite.catch(() => undefined);
  return { recordedCount: normalized.length, persistedToDb: true };
}
