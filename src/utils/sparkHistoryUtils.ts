/**
 * Rolling anti-repetition history for Studio Creative Brief Idea Sparks & Hook Angles.
 * Stores the last N shown angles per profile in localStorage (with safe in-memory fallback)
 * so repeated opens or "Refresh Sparks" clicks never recycle stale premises.
 */

export const MAX_SPARK_HISTORY = 35;
const SPARK_HISTORY_STORAGE_PREFIX = 'youtumax_brief_spark_history_v1::';

const memoryFallbackMap = new Map<string, string>();

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return {
    getItem: (k) => memoryFallbackMap.get(k) ?? null,
    setItem: (k, v) => {
      memoryFallbackMap.set(k, v);
    },
  };
}

export function getSparkHistoryStorageKey(profileId?: string): string {
  const clean = String(profileId || 'default').trim() || 'default';
  return `${SPARK_HISTORY_STORAGE_PREFIX}${clean}`;
}

export function normalizeAngleKey(angle: string): string {
  return String(angle || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeSparkAngle(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/**
 * Merges newly shown angles into an existing rolling list, deduplicating case-insensitively
 * (keeping newest occurrences at the front) and trimming cleanly to `maxItems`.
 */
export function mergeRollingSparkHistory(
  existing: readonly string[],
  newlyShown: readonly string[],
  maxItems: number = MAX_SPARK_HISTORY
): string[] {
  const cap = Math.max(1, Math.min(100, Math.floor(maxItems || MAX_SPARK_HISTORY)));
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: unknown) => {
    const clean = sanitizeSparkAngle(raw);
    if (!clean || clean.length < 4) return;
    const key = normalizeAngleKey(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const item of newlyShown) pushUnique(item);
  for (const item of existing) pushUnique(item);

  return result.slice(0, cap);
}

export function loadRecentSparkAngles(
  profileId?: string,
  storage?: StorageLike
): string[] {
  const store = storage ?? getDefaultStorage();
  try {
    const raw = store.getItem(getSparkHistoryStorageKey(profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return mergeRollingSparkHistory([], parsed, MAX_SPARK_HISTORY);
  } catch {
    return [];
  }
}

export function recordShownSparkAngles(
  profileId: string | undefined,
  angles: readonly string[],
  storage?: StorageLike,
  maxItems: number = MAX_SPARK_HISTORY
): string[] {
  const store = storage ?? getDefaultStorage();
  const existing = loadRecentSparkAngles(profileId, store);
  const merged = mergeRollingSparkHistory(existing, angles, maxItems);
  try {
    store.setItem(getSparkHistoryStorageKey(profileId), JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  return merged;
}

/**
 * Builds the compact `avoidRecentAngles` array sent to `POST /api/scripts/brief-questions`
 * by combining persisted profile history + any extra currently visible sparks in the modal.
 */
export function buildAvoidRecentAngles(
  profileId?: string,
  extraAngles: readonly string[] = [],
  storage?: StorageLike,
  maxItems: number = MAX_SPARK_HISTORY
): string[] {
  const persisted = loadRecentSparkAngles(profileId, storage);
  return mergeRollingSparkHistory(persisted, extraAngles, maxItems);
}
