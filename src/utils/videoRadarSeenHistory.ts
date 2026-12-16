/**
 * VideoRadar Anti-Repeat ID Normalization & Client Rolling Seen History (14-day TTL, up to 1,000 IDs).
 * Shared between client and server so shortcode / id / Instagram permalink variants normalize identically.
 */

export const VIDEO_RADAR_SEEN_MAX_IDS = 1_000;
export const VIDEO_RADAR_SEEN_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const SEEN_STORAGE_PREFIX = 'youtumax:videoradar:seen:v1:';

export interface SeenVideoEntry {
  /** Normalized canonical lowercase key (shortcode or id) */
  id: string;
  /** Epoch ms when the user saw/received this reel */
  ts: number;
}

const INSTAGRAM_PATH_CODE_RE =
  /(?:instagram\.com|instagr\.am)\/(?:[^/?#]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{4,64})/i;

/**
 * Extracts a clean display-safe shortcode/id from raw shortcode, id, or Instagram URL.
 */
export function normalizeVideoRadarId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const urlMatch = trimmed.match(INSTAGRAM_PATH_CODE_RE);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1].trim();
  }

  // Strip query string / hash / trailing slashes if someone passed a relative path or bare code with params
  const stripped = trimmed
    .replace(/^\/?(?:reel|reels|p|tv)\//i, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .trim();

  if (!stripped) return '';
  const safe = stripped.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return safe;
}

/**
 * Canonical case-insensitive deduplication key used for hard anti-repeat exclusion.
 * Ensures `AbCd123`, `abcd123`, and `https://www.instagram.com/reel/AbCd123/?igsh=xyz`
 * all collapse to the exact same key (`abcd123`).
 */
export function toCanonicalVideoIdKey(raw: unknown): string {
  return normalizeVideoRadarId(raw).toLowerCase();
}

/**
 * Extracts all canonical keys from a reel-like object (`shortcode`, `id`, `permalink`, `url`).
 */
export function extractCanonicalVideoIdKeys(item: {
  shortcode?: string | null;
  id?: string | null;
  permalink?: string | null;
  url?: string | null;
}): string[] {
  const keys = new Set<string>();
  const candidates = [item.shortcode, item.id, item.permalink, item.url];
  for (const cand of candidates) {
    const k = toCanonicalVideoIdKey(cand);
    if (k) keys.add(k);
  }
  return Array.from(keys);
}

/**
 * Normalizes and deduplicates an array of mixed IDs/shortcodes/URLs into canonical lowercase keys.
 */
export function normalizeExcludeVideoIds(
  rawIds: Iterable<unknown> | null | undefined,
  maxCount = VIDEO_RADAR_SEEN_MAX_IDS
): string[] {
  if (!rawIds) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawIds) {
    const key = toCanonicalVideoIdKey(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function resolveSeenHistoryStorageKey(userId?: string | null): string {
  const scope = String(userId || '').trim() || 'guest';
  return `${SEEN_STORAGE_PREFIX}${scope}`;
}

export function pruneAndMergeSeenEntries(
  existing: ReadonlyArray<SeenVideoEntry>,
  incomingRawIds: Iterable<unknown>,
  nowMs = Date.now(),
  maxIds = VIDEO_RADAR_SEEN_MAX_IDS,
  ttlMs = VIDEO_RADAR_SEEN_TTL_MS
): SeenVideoEntry[] {
  const cutoff = nowMs - ttlMs;
  const byId = new Map<string, number>();

  for (const entry of existing) {
    if (!entry || typeof entry.id !== 'string') continue;
    const key = toCanonicalVideoIdKey(entry.id);
    const ts = typeof entry.ts === 'number' && Number.isFinite(entry.ts) ? entry.ts : nowMs;
    if (!key || ts < cutoff) continue;
    const prev = byId.get(key) ?? 0;
    if (ts >= prev) byId.set(key, ts);
  }

  for (const raw of incomingRawIds) {
    const key = toCanonicalVideoIdKey(raw);
    if (!key) continue;
    byId.set(key, nowMs);
  }

  return Array.from(byId.entries())
    .map(([id, ts]) => ({ id, ts }))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, maxIds);
}

export function readClientSeenVideoIds(
  userId?: string | null,
  nowMs = Date.now(),
  maxIds = VIDEO_RADAR_SEEN_MAX_IDS
): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const key = resolveSeenHistoryStorageKey(userId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const pruned = pruneAndMergeSeenEntries(parsed as SeenVideoEntry[], [], nowMs, maxIds);
    if (pruned.length !== parsed.length) {
      window.localStorage.setItem(key, JSON.stringify(pruned));
    }
    return pruned.map((e) => e.id);
  } catch {
    return [];
  }
}

export function recordClientSeenVideoIds(
  userId: string | null | undefined,
  ids: Iterable<unknown>,
  nowMs = Date.now()
): string[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return normalizeExcludeVideoIds(ids, VIDEO_RADAR_SEEN_MAX_IDS);
  }
  try {
    const key = resolveSeenHistoryStorageKey(userId);
    let existing: SeenVideoEntry[] = [];
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed as SeenVideoEntry[];
    }
    const merged = pruneAndMergeSeenEntries(existing, ids, nowMs);
    window.localStorage.setItem(key, JSON.stringify(merged));
    return merged.map((e) => e.id);
  } catch {
    return normalizeExcludeVideoIds(ids, VIDEO_RADAR_SEEN_MAX_IDS);
  }
}
