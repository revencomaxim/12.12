import type { AudioLibrarySortMode, GlobalAudioTrackRow } from './audioLibraryUtils.ts';
import { computeViralImpactScore } from './audioLibraryUtils.ts';

export const RECENT_SEEN_SOUNDS_STORAGE_KEY = 'ytm_recent_seen_sounds_v1';
export const MAX_RECENT_SEEN_SOUNDS = 30;

/**
 * Generates a fresh per-session rotation seed so revisiting or reloading
 * Discover -> Sounds rotates fresh trending tracks to the top while keeping
 * within-session pagination deterministic.
 */
export function createSoundsSessionSeed(nowMs = Date.now()): string {
  const rand = Math.floor(Math.random() * 1_000_000_000)
    .toString(36)
    .padStart(6, '0');
  return `snd-${nowMs.toString(36)}-${rand}`;
}

export function loadRecentSeenSoundIds(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEEN_SOUNDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, MAX_RECENT_SEEN_SOUNDS);
  } catch {
    return [];
  }
}

export function recordRecentSeenSoundIds(newIds: readonly string[]): string[] {
  const cleaned = newIds
    .map((id) => String(id || '').trim())
    .filter(Boolean);
  if (cleaned.length === 0) {
    return loadRecentSeenSoundIds();
  }
  const existing = loadRecentSeenSoundIds();
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const id of [...cleaned, ...existing]) {
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
    if (merged.length >= MAX_RECENT_SEEN_SOUNDS) break;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(RECENT_SEEN_SOUNDS_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore quota / private mode storage errors
    }
  }
  return merged;
}

/**
 * Fast deterministic FNV-1a hash normalized into [0, 1).
 */
function deterministicUnitHash(seed: string, id: string): number {
  const input = `${seed}::${id}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

/**
 * Age/staleness decay factor so older cached tracks naturally rotate downward
 * over time instead of squatting at slot #1 forever.
 */
export function computeSoundStalenessDecay(
  track: Pick<GlobalAudioTrackRow, 'updated_at' | 'last_refreshed_at' | 'created_at'>,
  nowMs = Date.now()
): number {
  const rawTs = track.last_refreshed_at || track.updated_at || track.created_at || '';
  const ts = rawTs ? Date.parse(rawTs) : NaN;
  if (!Number.isFinite(ts)) return 0.85;
  const ageDays = Math.max(0, (nowMs - ts) / 86_400_000);
  if (ageDays <= 7) return 1.0;
  if (ageDays <= 30) return 0.88 - ((ageDays - 7) / 23) * 0.12;
  if (ageDays <= 90) return 0.74 - ((ageDays - 30) / 60) * 0.16;
  return 0.52;
}

export interface RankAndRotateDefaultSoundsOptions {
  sessionSeed?: string | null;
  recentSeenIds?: readonly string[] | ReadonlySet<string> | null;
  sort?: AudioLibrarySortMode | string | null;
  query?: string | null;
  nowMs?: number;
}

/**
 * Applies age/staleness decay + deterministic `sessionSeed` band rotation +
 * soft-demotion of `recentSeenIds` on default Sounds browse (empty query).
 *
 * - Explicit search queries (`query.trim().length > 0`) or `saved` view skip rotation
 *   so exact search matches and saved-order stay strictly preserved.
 * - Never drops tracks (soft-demotion only), so small pools are never emptied.
 * - Deterministic for a given `(sessionSeed, recentSeenIds)` so pagination stays stable.
 */
export function rankAndRotateDefaultSounds<T extends GlobalAudioTrackRow>(
  tracks: readonly T[],
  options: RankAndRotateDefaultSoundsOptions = {}
): T[] {
  const list = [...tracks];
  if (list.length <= 1) return list;

  const trimmedQuery = String(options.query || '').trim();
  const sortMode = String(options.sort || 'trending').trim().toLowerCase();

  // Preserve strict relevance for explicit search queries and strict recency for saved sounds
  if (trimmedQuery.length > 0 || sortMode === 'saved') {
    return list;
  }

  const seed = String(options.sessionSeed || '').trim();
  const nowMs = typeof options.nowMs === 'number' && Number.isFinite(options.nowMs)
    ? options.nowMs
    : Date.now();

  const seenSet: ReadonlySet<string> =
    options.recentSeenIds instanceof Set
      ? options.recentSeenIds
      : new Set(
          Array.isArray(options.recentSeenIds)
            ? options.recentSeenIds.map((id) => String(id || '').trim()).filter(Boolean)
            : []
        );

  const scored = list.map((track, idx) => {
    const trendingBonus = track.is_trending ? 1.18 : 1.0;
    const rawGlobal = Math.max(0, Number(track.global_usage_count || 0));
    const rawImpact = Math.max(0, computeViralImpactScore(track));
    // Log-compressed quality score so one mega-track cannot permanently pin #1 across every reload
    const qualityBase =
      10 +
      Math.log10(1 + rawGlobal) * 4.5 +
      Math.log10(1 + rawImpact) * 3.5;

    const decay = computeSoundStalenessDecay(track, nowMs);
    const seenMultiplier = seenSet.has(track.audio_id) ? 0.56 : 1.0;

    // Deterministic band-rotation jitter from sessionSeed (wide enough to rotate peer trending tracks cleanly)
    const hashUnit = seed ? deterministicUnitHash(seed, track.audio_id) : 0.5;
    const rotationMultiplier = seed ? 0.68 + hashUnit * 0.64 : 1.0;

    // Slight recency boost when sort === 'newest'
    const newestBoost =
      sortMode === 'newest'
        ? 0.9 + decay * 0.35
        : 1.0;

    const finalScore =
      qualityBase *
      trendingBonus *
      decay *
      seenMultiplier *
      rotationMultiplier *
      newestBoost;

    return { track, finalScore, idx };
  });

  scored.sort((a, b) => {
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    return a.idx - b.idx;
  });

  return scored.map((entry) => entry.track);
}
