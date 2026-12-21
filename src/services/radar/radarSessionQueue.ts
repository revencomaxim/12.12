import type { GlobalReelItem } from '../../types/reelsFeed';
import { aiFetch } from '../../utils/aiClientUtils';
import { toCanonicalVideoIdKey } from '../../utils/videoRadarSeenHistory';

export const RADAR_SESSION_QUEUE_STORAGE_KEY = 'youtumax:radar_session_queue:v1';
export const RADAR_SESSION_QUEUE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const RADAR_SESSION_QUEUE_MAX_ITEMS = 60;
export const RADAR_SESSION_QUEUE_MID_PREFETCH_THRESHOLD = 10;
export const RADAR_SESSION_QUEUE_BG_WARM_THRESHOLD = 16;
export const RADAR_SESSION_QUEUE_BG_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes
export const RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS = 4;
export const RADAR_MARK_SEEN_BATCH_LIMIT = 50;

export interface RadarQueueKeyParams {
  userId?: string | null;
  profileId?: string | null;
  scope?: string | null;
  minViews?: number | string | null;
  videoFormat?: string | null;
  sortOrder?: string | null;
  searchQuery?: string | null;
}

export interface RadarSessionQueueEntry {
  queueKey: string;
  items: GlobalReelItem[];
  viewedShortcodes: Set<string>;
  pendingMarkSeen: Set<string>;
  hasMore: boolean;
  nextPage: number;
  updatedAt: number;
}

export interface ActiveRadarQueueContext {
  queueKey: string;
  userId?: string | null;
  profileId?: string | null;
  payload: Record<string, unknown>;
  updatedAt: number;
}

interface SerializedRadarQueueEntry {
  queueKey: string;
  items: GlobalReelItem[];
  viewedShortcodes: string[];
  pendingMarkSeen: string[];
  hasMore: boolean;
  nextPage: number;
  updatedAt: number;
}

interface SerializedRadarQueueStore {
  version: 1;
  entries: Record<string, SerializedRadarQueueEntry>;
}

const memoryStore = new Map<string, RadarSessionQueueEntry>();
let activeQueueContext: ActiveRadarQueueContext | null = null;
let bgWarmInFlight = false;
let lastGlobalBgWarmAt = 0;
const lastBgWarmByKey = new Map<string, number>();
const prewarmedThumbUrls = new Set<string>();
let storageHydrated = false;

function normalizeShortcode(raw: unknown): string {
  return String(raw || '').trim();
}

export function buildRadarQueueKey(params: RadarQueueKeyParams): string {
  const userId = String(params.userId || 'guest').trim() || 'guest';
  const profileId = String(params.profileId || 'default').trim() || 'default';
  const scope = String(params.scope || 'my_niche').trim().toLowerCase() || 'my_niche';
  const minViewsRaw = params.minViews;
  const minViews =
    typeof minViewsRaw === 'number' && Number.isFinite(minViewsRaw) && minViewsRaw > 0
      ? String(Math.round(minViewsRaw))
      : String(minViewsRaw ?? '0').trim().toLowerCase() || '0';
  const videoFormat = String(params.videoFormat || 'all').trim().toLowerCase() || 'all';
  const sortOrder = String(params.sortOrder || 'fresh_mix').trim().toLowerCase() || 'fresh_mix';
  const searchQuery = String(params.searchQuery || '').trim().toLowerCase();
  return `${userId}:${profileId}:${scope}:${minViews}:${videoFormat}:${sortOrder}:${searchQuery}`;
}

function getSafeSessionStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isEntryFresh(updatedAt: number, nowMs = Date.now()): boolean {
  return Number.isFinite(updatedAt) && nowMs - updatedAt <= RADAR_SESSION_QUEUE_TTL_MS;
}

function hydrateFromSessionStorage(nowMs = Date.now()): void {
  if (storageHydrated) return;
  storageHydrated = true;
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(RADAR_SESSION_QUEUE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<SerializedRadarQueueStore>;
    if (!parsed || parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
      return;
    }
    for (const [key, entry] of Object.entries(parsed.entries)) {
      if (!entry || !isEntryFresh(entry.updatedAt, nowMs)) continue;
      if (!Array.isArray(entry.items)) continue;
      memoryStore.set(key, {
        queueKey: key,
        items: entry.items.slice(0, RADAR_SESSION_QUEUE_MAX_ITEMS),
        viewedShortcodes: new Set(
          Array.isArray(entry.viewedShortcodes)
            ? entry.viewedShortcodes.map(normalizeShortcode).filter(Boolean)
            : []
        ),
        pendingMarkSeen: new Set(
          Array.isArray(entry.pendingMarkSeen)
            ? entry.pendingMarkSeen.map(normalizeShortcode).filter(Boolean)
            : []
        ),
        hasMore: entry.hasMore !== false,
        nextPage:
          typeof entry.nextPage === 'number' && Number.isFinite(entry.nextPage) && entry.nextPage >= 1
            ? Math.round(entry.nextPage)
            : 2,
        updatedAt: entry.updatedAt,
      });
    }
  } catch {
    // Ignore corrupt sessionStorage payload
  }
}

function persistToSessionStorage(nowMs = Date.now()): void {
  const storage = getSafeSessionStorage();
  if (!storage) return;
  try {
    const entries: Record<string, SerializedRadarQueueEntry> = {};
    // Keep at most the 8 most recently updated queue keys in sessionStorage
    const freshEntries = Array.from(memoryStore.values())
      .filter((entry) => isEntryFresh(entry.updatedAt, nowMs))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8);
    for (const entry of freshEntries) {
      entries[entry.queueKey] = {
        queueKey: entry.queueKey,
        items: entry.items.slice(0, RADAR_SESSION_QUEUE_MAX_ITEMS),
        viewedShortcodes: Array.from(entry.viewedShortcodes).slice(-300),
        pendingMarkSeen: Array.from(entry.pendingMarkSeen).slice(-150),
        hasMore: entry.hasMore,
        nextPage: entry.nextPage,
        updatedAt: entry.updatedAt,
      };
    }
    const payload: SerializedRadarQueueStore = { version: 1, entries };
    storage.setItem(RADAR_SESSION_QUEUE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors in private/restricted browsers
  }
}

function ensureEntry(queueKey: string, nowMs = Date.now()): RadarSessionQueueEntry {
  hydrateFromSessionStorage(nowMs);
  const existing = memoryStore.get(queueKey);
  if (existing && isEntryFresh(existing.updatedAt, nowMs)) {
    return existing;
  }
  const fresh: RadarSessionQueueEntry = {
    queueKey,
    items: [],
    viewedShortcodes: new Set<string>(),
    pendingMarkSeen: new Set<string>(),
    hasMore: true,
    nextPage: 2,
    updatedAt: nowMs,
  };
  memoryStore.set(queueKey, fresh);
  return fresh;
}

export function getRadarSessionQueueEntry(
  queueKey: string,
  nowMs = Date.now()
): RadarSessionQueueEntry | null {
  hydrateFromSessionStorage(nowMs);
  const entry = memoryStore.get(queueKey);
  if (!entry) return null;
  if (!isEntryFresh(entry.updatedAt, nowMs)) {
    memoryStore.delete(queueKey);
    persistToSessionStorage(nowMs);
    return null;
  }
  return entry;
}

export function setRadarSessionQueueItems(
  queueKey: string,
  items: GlobalReelItem[],
  meta?: { hasMore?: boolean; nextPage?: number; nowMs?: number }
): RadarSessionQueueEntry {
  const nowMs = meta?.nowMs ?? Date.now();
  const entry = ensureEntry(queueKey, nowMs);
  const deduped: GlobalReelItem[] = [];
  const seenCodes = new Set<string>();
  for (const item of items) {
    const code = normalizeShortcode(item?.shortcode);
    if (!code || seenCodes.has(code) || entry.viewedShortcodes.has(code)) continue;
    seenCodes.add(code);
    deduped.push(item);
    if (deduped.length >= RADAR_SESSION_QUEUE_MAX_ITEMS) break;
  }
  entry.items = deduped;
  if (typeof meta?.hasMore === 'boolean') entry.hasMore = meta.hasMore;
  if (typeof meta?.nextPage === 'number' && Number.isFinite(meta.nextPage)) {
    entry.nextPage = Math.max(2, Math.round(meta.nextPage));
  }
  entry.updatedAt = nowMs;
  persistToSessionStorage(nowMs);
  return entry;
}

export function appendRadarSessionQueueItems(
  queueKey: string,
  incoming: GlobalReelItem[],
  meta?: { hasMore?: boolean; nextPage?: number; nowMs?: number }
): { entry: RadarSessionQueueEntry; addedCount: number; addedItems: GlobalReelItem[] } {
  const nowMs = meta?.nowMs ?? Date.now();
  const entry = ensureEntry(queueKey, nowMs);
  const existingCodes = new Set<string>(
    entry.items.map((r) => normalizeShortcode(r?.shortcode)).filter(Boolean)
  );
  const addedItems: GlobalReelItem[] = [];

  for (const item of incoming) {
    if (entry.items.length + addedItems.length >= RADAR_SESSION_QUEUE_MAX_ITEMS) break;
    const code = normalizeShortcode(item?.shortcode);
    if (!code || existingCodes.has(code) || entry.viewedShortcodes.has(code)) continue;
    existingCodes.add(code);
    addedItems.push(item);
  }

  if (addedItems.length > 0) {
    entry.items = [...entry.items, ...addedItems].slice(0, RADAR_SESSION_QUEUE_MAX_ITEMS);
  }
  if (typeof meta?.hasMore === 'boolean') entry.hasMore = meta.hasMore;
  if (typeof meta?.nextPage === 'number' && Number.isFinite(meta.nextPage)) {
    entry.nextPage = Math.max(entry.nextPage, Math.round(meta.nextPage));
  }
  entry.updatedAt = nowMs;
  persistToSessionStorage(nowMs);
  return { entry, addedCount: addedItems.length, addedItems };
}

export function getRadarUnseenRemainingCount(queueKey: string, nowMs = Date.now()): number {
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (!entry) return 0;
  let count = 0;
  for (const item of entry.items) {
    const code = normalizeShortcode(item?.shortcode);
    if (code && !entry.viewedShortcodes.has(code)) {
      count += 1;
    }
  }
  return count;
}

export function markRadarShortcodeViewed(
  queueKey: string,
  shortcode: string,
  nowMs = Date.now()
): { newlyViewed: boolean; unseenRemaining: number } {
  const code = normalizeShortcode(shortcode);
  if (!code) {
    return { newlyViewed: false, unseenRemaining: getRadarUnseenRemainingCount(queueKey, nowMs) };
  }
  const entry = ensureEntry(queueKey, nowMs);
  const alreadyViewed = entry.viewedShortcodes.has(code);
  if (!alreadyViewed) {
    entry.viewedShortcodes.add(code);
    entry.pendingMarkSeen.add(code);
    entry.updatedAt = nowMs;
    persistToSessionStorage(nowMs);
  }
  return {
    newlyViewed: !alreadyViewed,
    unseenRemaining: getRadarUnseenRemainingCount(queueKey, nowMs),
  };
}

/**
 * Smart Resume on tab return:
 * Evicts any viewed shortcodes (both queue-local and cross-filter/cross-session `extraViewedIds`)
 * from the queue so unseen preloaded videos render in 0ms with zero re-shown cards and zero wasted fetches.
 */
export function resumeRadarSessionQueue(
  queueKey: string,
  nowMs = Date.now(),
  extraViewedIds?: Iterable<unknown>
): {
  remainingItems: GlobalReelItem[];
  evictedCount: number;
  hasMore: boolean;
  nextPage: number;
  unseenRemaining: number;
} | null {
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (!entry || entry.items.length === 0) return null;

  const extraCanonicalSet = new Set<string>();
  if (extraViewedIds) {
    for (const raw of extraViewedIds) {
      const canonical = toCanonicalVideoIdKey(raw);
      if (canonical) extraCanonicalSet.add(canonical);
    }
  }

  const viewedCanonicalSet = new Set<string>();
  for (const code of entry.viewedShortcodes) {
    const canonical = toCanonicalVideoIdKey(code);
    if (canonical) viewedCanonicalSet.add(canonical);
  }

  const beforeCount = entry.items.length;
  const remainingItems = entry.items.filter((item) => {
    const code = normalizeShortcode(item?.shortcode);
    if (!code) return false;
    if (entry.viewedShortcodes.has(code)) return false;
    const canonical = toCanonicalVideoIdKey(code);
    if (canonical && (viewedCanonicalSet.has(canonical) || extraCanonicalSet.has(canonical))) {
      entry.viewedShortcodes.add(code);
      return false;
    }
    return true;
  });
  const evictedCount = Math.max(0, beforeCount - remainingItems.length);
  if (evictedCount > 0) {
    entry.items = remainingItems;
    entry.updatedAt = nowMs;
    persistToSessionStorage(nowMs);
  }
  return {
    remainingItems,
    evictedCount,
    hasMore: entry.hasMore,
    nextPage: entry.nextPage,
    unseenRemaining: remainingItems.length,
  };
}

export function getRadarQueueExcludeIds(
  queueKey: string,
  extraIds: string[] = [],
  nowMs = Date.now()
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    const code = normalizeShortcode(raw);
    if (!code || seen.has(code)) return;
    seen.add(code);
    out.push(code);
  };
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (entry) {
    for (const code of entry.viewedShortcodes) push(code);
    for (const item of entry.items) push(item?.shortcode);
  }
  for (const id of extraIds) push(id);
  return out;
}

/**
 * Returns ONLY actually viewed shortcodes for a queue key (never unseen preloaded items).
 * Used by Page-1 replacement fetches so previously queued-but-unseen reels are never hidden.
 */
export function getRadarQueueViewedIds(
  queueKey: string,
  extraIds: string[] = [],
  nowMs = Date.now()
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    const code = normalizeShortcode(raw);
    if (!code || seen.has(code)) return;
    seen.add(code);
    out.push(code);
  };
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (entry) {
    for (const code of entry.viewedShortcodes) push(code);
  }
  for (const id of extraIds) push(id);
  return out;
}

export function shouldTriggerMidQueuePrefetch(
  queueKey: string,
  inFlight: boolean,
  nowMs = Date.now()
): boolean {
  if (inFlight) return false;
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (!entry || !entry.hasMore || entry.items.length === 0) return false;
  const unseenRemaining = getRadarUnseenRemainingCount(queueKey, nowMs);
  return unseenRemaining <= RADAR_SESSION_QUEUE_MID_PREFETCH_THRESHOLD;
}

export function getPendingRadarMarkSeenCount(queueKey: string, nowMs = Date.now()): number {
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  return entry ? entry.pendingMarkSeen.size : 0;
}

export async function flushPendingRadarMarkSeen(
  queueKey: string,
  opts?: {
    profileId?: string | null;
    keepalive?: boolean;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }
): Promise<{ flushedCount: number; ok: boolean }> {
  const nowMs = opts?.nowMs ?? Date.now();
  const entry = getRadarSessionQueueEntry(queueKey, nowMs);
  if (!entry || entry.pendingMarkSeen.size === 0) {
    return { flushedCount: 0, ok: true };
  }

  const allPending = Array.from(entry.pendingMarkSeen);
  const batch = allPending.slice(0, RADAR_MARK_SEEN_BATCH_LIMIT);
  for (const code of batch) {
    entry.pendingMarkSeen.delete(code);
  }
  persistToSessionStorage(nowMs);

  const runFetch = opts?.fetchImpl ?? aiFetch;
  try {
    const response = await runFetch('/api/reels/mark-seen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shortcodes: batch,
        ...(opts?.profileId ? { profileId: opts.profileId } : {}),
      }),
      keepalive: opts?.keepalive !== false,
    });
    if (!response.ok) {
      // Restore on transient server failure so next flush retries cleanly
      for (const code of batch) {
        entry.pendingMarkSeen.add(code);
      }
      persistToSessionStorage(nowMs);
      return { flushedCount: 0, ok: false };
    }
    return { flushedCount: batch.length, ok: true };
  } catch {
    for (const code of batch) {
      entry.pendingMarkSeen.add(code);
    }
    persistToSessionStorage(nowMs);
    return { flushedCount: 0, ok: false };
  }
}

export async function resetRadarSessionQueueKey(
  queueKey: string,
  opts?: {
    profileId?: string | null;
    keepalive?: boolean;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  }
): Promise<{ flushedCount: number }> {
  const nowMs = opts?.nowMs ?? Date.now();
  const flushResult = await flushPendingRadarMarkSeen(queueKey, opts);
  memoryStore.delete(queueKey);
  lastBgWarmByKey.delete(queueKey);
  persistToSessionStorage(nowMs);
  return { flushedCount: flushResult.flushedCount };
}

export function setActiveRadarQueueContext(
  ctx: Omit<ActiveRadarQueueContext, 'updatedAt'>,
  nowMs = Date.now()
): void {
  activeQueueContext = {
    ...ctx,
    updatedAt: nowMs,
  };
}

export function getActiveRadarQueueContext(): ActiveRadarQueueContext | null {
  return activeQueueContext;
}

export function prewarmTopUnseenThumbnails(
  items: GlobalReelItem[],
  maxCount = RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS,
  createImageImpl?: () => { src: string }
): string[] {
  const warmed: string[] = [];
  const cap = Math.max(0, Math.min(RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS, maxCount));
  if (cap === 0) return warmed;
  const makeImage =
    createImageImpl ??
    (typeof Image !== 'undefined' ? () => new Image() : null);
  if (!makeImage) return warmed;

  for (const item of items) {
    if (warmed.length >= cap) break;
    const thumbUrl =
      typeof item?.thumb_r2_url === 'string' && /^https?:\/\//i.test(item.thumb_r2_url.trim())
        ? item.thumb_r2_url.trim()
        : '';
    if (!thumbUrl || prewarmedThumbUrls.has(thumbUrl)) continue;
    prewarmedThumbUrls.add(thumbUrl);
    try {
      const img = makeImage();
      img.src = thumbUrl;
      warmed.push(thumbUrl);
    } catch {
      // Non-fatal image pre-warm failure
    }
  }
  return warmed;
}

/**
 * Smart Background Pre-Batching while the user is working in other tabs (Studio, Vault, Board, Carousels).
 * Enforces all 5 guardrails:
 * 1) Visible browser tab (`visibilityState === 'visible'`)
 * 2) Active auth or guest session (`hasActiveSession === true`)
 * 3) Active queue has `< 16` unseen videos
 * 4) Strict single-flight lock (`bgWarmInFlight`)
 * 5) Minimum 3-minute cooldown (global + per `queueKey`)
 */
export async function warmRadarQueueInBackground(opts: {
  hasActiveSession: boolean;
  fetchImpl?: typeof fetch;
  visibilityState?: string;
  nowMs?: number;
  createImageImpl?: () => { src: string };
  extraExcludeIds?: string[];
}): Promise<{
  status: 'warmed' | 'skipped';
  reason?: string;
  addedCount: number;
  prewarmedThumbs: string[];
}> {
  const nowMs = opts.nowMs ?? Date.now();
  const visibility =
    opts.visibilityState ??
    (typeof document !== 'undefined' ? document.visibilityState : 'hidden');

  if (visibility !== 'visible') {
    return { status: 'skipped', reason: 'tab_hidden', addedCount: 0, prewarmedThumbs: [] };
  }
  if (!opts.hasActiveSession) {
    return { status: 'skipped', reason: 'no_session', addedCount: 0, prewarmedThumbs: [] };
  }
  if (bgWarmInFlight) {
    return { status: 'skipped', reason: 'in_flight', addedCount: 0, prewarmedThumbs: [] };
  }
  const ctx = activeQueueContext;
  if (!ctx || !ctx.queueKey) {
    return { status: 'skipped', reason: 'no_active_queue', addedCount: 0, prewarmedThumbs: [] };
  }
  const entry = getRadarSessionQueueEntry(ctx.queueKey, nowMs);
  if (entry && !entry.hasMore) {
    return { status: 'skipped', reason: 'no_more_results', addedCount: 0, prewarmedThumbs: [] };
  }

  const unseenRemaining = getRadarUnseenRemainingCount(ctx.queueKey, nowMs);
  if (unseenRemaining >= RADAR_SESSION_QUEUE_BG_WARM_THRESHOLD) {
    return { status: 'skipped', reason: 'queue_sufficient', addedCount: 0, prewarmedThumbs: [] };
  }

  const lastKeyWarm = lastBgWarmByKey.get(ctx.queueKey) || 0;
  if (
    nowMs - lastGlobalBgWarmAt < RADAR_SESSION_QUEUE_BG_COOLDOWN_MS ||
    nowMs - lastKeyWarm < RADAR_SESSION_QUEUE_BG_COOLDOWN_MS
  ) {
    return { status: 'skipped', reason: 'cooldown', addedCount: 0, prewarmedThumbs: [] };
  }

  bgWarmInFlight = true;
  lastGlobalBgWarmAt = nowMs;
  lastBgWarmByKey.set(ctx.queueKey, nowMs);

  const runFetch = opts.fetchImpl ?? aiFetch;
  try {
    const excludeIds = getRadarQueueExcludeIds(ctx.queueKey, opts.extraExcludeIds || [], nowMs);
    const requestPayload = {
      ...ctx.payload,
      page: entry?.nextPage || 2,
      excludeIds: excludeIds.slice(-300),
      freshPull: false,
      manualTrigger: false,
      allowLiveScout: false,
      deferSeenTracking: true,
      backgroundPrefetch: true,
    };
    const response = await runFetch('/api/reels/load-more', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestPayload),
    });
    if (!response.ok) {
      return { status: 'skipped', reason: 'http_error', addedCount: 0, prewarmedThumbs: [] };
    }
    const data = (await response.json()) as {
      reels?: GlobalReelItem[];
      hasMore?: boolean;
      nextPage?: number;
    };
    const incoming = Array.isArray(data?.reels) ? data.reels : [];
    const { entry: updatedEntry, addedCount } = appendRadarSessionQueueItems(
      ctx.queueKey,
      incoming,
      {
        hasMore: typeof data?.hasMore === 'boolean' ? data.hasMore : undefined,
        nextPage:
          typeof data?.nextPage === 'number' ? data.nextPage : (entry?.nextPage || 2) + 1,
        nowMs,
      }
    );

    const unseenItems = updatedEntry.items.filter((item) => {
      const code = normalizeShortcode(item?.shortcode);
      return Boolean(code) && !updatedEntry.viewedShortcodes.has(code);
    });
    const prewarmedThumbs = prewarmTopUnseenThumbnails(
      unseenItems,
      RADAR_SESSION_QUEUE_BG_PREWARM_THUMBS,
      opts.createImageImpl
    );

    return {
      status: 'warmed',
      addedCount,
      prewarmedThumbs,
    };
  } catch {
    return { status: 'skipped', reason: 'network_error', addedCount: 0, prewarmedThumbs: [] };
  } finally {
    bgWarmInFlight = false;
  }
}

export function clearRadarSessionQueueForTests(): void {
  memoryStore.clear();
  activeQueueContext = null;
  bgWarmInFlight = false;
  lastGlobalBgWarmAt = 0;
  lastBgWarmByKey.clear();
  prewarmedThumbUrls.clear();
  storageHydrated = false;
  const storage = getSafeSessionStorage();
  if (storage) {
    try {
      storage.removeItem(RADAR_SESSION_QUEUE_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export function getRadarSessionQueueSnapshotForTests(queueKey: string): {
  items: GlobalReelItem[];
  viewedShortcodes: string[];
  pendingMarkSeen: string[];
  hasMore: boolean;
  nextPage: number;
} | null {
  const entry = getRadarSessionQueueEntry(queueKey);
  if (!entry) return null;
  return {
    items: [...entry.items],
    viewedShortcodes: Array.from(entry.viewedShortcodes),
    pendingMarkSeen: Array.from(entry.pendingMarkSeen),
    hasMore: entry.hasMore,
    nextPage: entry.nextPage,
  };
}
