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
  seenAtById: Map<string, number>;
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

function addToBoundedMemoryBucket(
  userId: string,
  normalizedIds: string[],
  seenAtOverrides?: Map<string, number>
): void {
  if (!userId || normalizedIds.length === 0) return;
  const existing = touchBoundedMapEntry(seenMemoryByUser, userId);
  const now = Date.now();
  const bucket: UserSeenMemoryBucket = existing || {
    ids: new Set<string>(),
    seenAtById: new Map<string, number>(),
    updatedAt: now,
  };

  for (let i = 0; i < normalizedIds.length; i += 1) {
    const id = normalizedIds[i];
    if (bucket.ids.has(id)) {
      bucket.ids.delete(id);
    }
    bucket.ids.add(id);
    const overrideTs = seenAtOverrides?.get(id);
    const existingTs = bucket.seenAtById.get(id);
    if (typeof overrideTs === 'number' && Number.isFinite(overrideTs)) {
      bucket.seenAtById.set(id, overrideTs);
    } else if (existingTs === undefined) {
      bucket.seenAtById.set(id, now + i);
    }
  }

  // Enforce strict per-user ID cap (evict oldest entries first)
  while (bucket.ids.size > SEEN_MEMORY_MAX_IDS_PER_USER) {
    const oldest = bucket.ids.values().next().value;
    if (oldest === undefined) break;
    bucket.ids.delete(oldest);
    bucket.seenAtById.delete(oldest);
  }
  bucket.updatedAt = now;

  setBoundedMapEntry(seenMemoryByUser, userId, bucket, SEEN_MEMORY_MAX_USERS);
}

function parseSeenAtMs(raw: unknown, fallbackMs: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallbackMs;
}

/**
 * Loads historical soft-seen video IDs paired with their `seen_at` epoch ms from
 * `public.user_seen_videos` + per-user memory bucket (WITHOUT mixing in client
 * `sessionShownShortcodes` or explicit `less_like_this` hides).
 *
 * Used by the 3-tier endless cache waterfall:
 * - Tier 1 & Tier 2 prefer unseen reels (NOT in this map).
 * - Tier 3 soft-recycles reels in this map ordered oldest-seen first (`seenAtMs ASC`).
 */
export async function loadUserSoftSeenMap(params: {
  userId?: string | null;
  supabase?: SupabaseClient | null;
}): Promise<Map<string, number>> {
  const userId = String(params.userId || '').trim();
  const softSeenMap = new Map<string, number>();

  if (userId) {
    const mem = touchBoundedMapEntry(seenMemoryByUser, userId);
    if (mem) {
      let idx = 0;
      for (const id of mem.ids) {
        const ts = mem.seenAtById.get(id) ?? mem.updatedAt - (mem.ids.size - idx) * 1000;
        softSeenMap.set(id, ts);
        idx += 1;
      }
    }
  }

  if (
    params.supabase &&
    userId &&
    userId !== 'guest' &&
    userId !== 'local-user' &&
    !/^guest[:_-]/i.test(userId)
  ) {
    try {
      const { data, error } = await params.supabase
        .from('user_seen_videos')
        .select('video_id,seen_at')
        .eq('user_id', userId)
        .order('seen_at', { ascending: false })
        .limit(SEEN_DB_QUERY_LIMIT);

      if (error) {
        if (isMissingSeenTableError(error)) {
          if (!warnedMissingSeenTable) {
            warnedMissingSeenTable = true;
            console.warn(
              '[RadarSeenService] public.user_seen_videos not found — using bounded memory fallback.'
            );
          }
        } else {
          console.warn('[RadarSeenService] Failed reading user_seen_videos:', error.message);
        }
      } else if (Array.isArray(data)) {
        const dbIds: string[] = [];
        const dbTimestamps = new Map<string, number>();
        const baseNow = Date.now();
        // Rows arrive ordered `seen_at DESC`, so later rows are older when `seen_at` is absent in mocks.
        for (let idx = 0; idx < data.length; idx += 1) {
          const row = data[idx] as { video_id?: unknown; seen_at?: unknown };
          const norm = normalizeRadarVideoId(row.video_id);
          if (!norm) continue;
          const ts = parseSeenAtMs(row.seen_at, baseNow - (idx + 1) * 1000);
          const existing = softSeenMap.get(norm);
          if (existing === undefined || ts > existing) {
            softSeenMap.set(norm, ts);
          }
          dbIds.push(norm);
          dbTimestamps.set(norm, ts);
        }
        if (dbIds.length > 0) {
          addToBoundedMemoryBucket(userId, dbIds, dbTimestamps);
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

  return softSeenMap;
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
  const merged = new Set<string>();

  if (params.clientExcludeIds) {
    for (const id of normalizeRadarVideoIdList(params.clientExcludeIds)) {
      merged.add(id);
    }
  }

  const softSeenMap = await loadUserSoftSeenMap({
    userId: params.userId,
    supabase: params.supabase,
  });
  for (const id of softSeenMap.keys()) {
    merged.add(id);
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
