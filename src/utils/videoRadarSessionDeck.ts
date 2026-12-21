import type { GlobalReelItem } from '../types/reelsFeed.ts';
import {
  classifyReelVideoFormat,
  normalizeVideoRadarFormat,
  type VideoRadarFormatFilter,
} from './videoRadarFormats.ts';

export const VIDEO_RADAR_DECK_STORAGE_PREFIX = 'ytm_vr_deck_v1:';
export const MAX_PERSISTED_DECK_REELS = 200;
export const MAX_SEEN_SHORTCODES = 600;
export const MAX_HIDDEN_SHORTCODES = 300;
export const NON_R2_REEL_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const DECK_CAPTION_MAX_CHARS = 240;
export const DECK_TITLE_MAX_CHARS = 140;

export interface VideoRadarDeckStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface VideoRadarDeckFilters {
  formatFilter?: VideoRadarFormatFilter | string;
  searchQuery?: string;
  language?: string;
  sortBy?: string;
  minViews?: string | number;
  postedWithinDays?: string | number;
  radarScope?: string;
  tunedEnabled?: boolean;
  creatorPersona?: string;
}

export interface DeckReelSummary {
  shortcode: string;
  username: string;
  title?: string;
  caption: string;
  permalink?: string;
  thumbnail_r2_url: string | null;
  video_r2_url: string | null;
  views: number | null;
  likes: number;
  comments_count: number;
  engagement_rate: number;
  outlier_score: number;
  video_format?: string | null;
  posted_at: string | null;
  duration_sec?: number | null;
  niche_clusters?: string[];
  search_tags?: string[];
  language?: string | null;
  savedAt: number;
}

export interface PersistedVideoRadarDeckPayload {
  v: 1;
  deckKey: string;
  savedAt: number;
  scrollTop: number;
  hasMore: boolean;
  nextPage: number;
  activeFilters: VideoRadarDeckFilters;
  loadedReels: DeckReelSummary[];
  unseenDeck: DeckReelSummary[];
  seenShortcodes: string[];
  hiddenShortcodes: string[];
}

export interface VideoRadarDeckSnapshot {
  source: 'ram' | 'localStorage';
  deckKey: string;
  savedAt: number;
  scrollTop: number;
  hasMore: boolean;
  nextPage: number;
  activeFilters: VideoRadarDeckFilters;
  loadedReels: GlobalReelItem[];
  unseenDeck: GlobalReelItem[];
  seenShortcodes: string[];
  hiddenShortcodes: string[];
}

interface RamDeckEntry {
  deckKey: string;
  savedAt: number;
  scrollTop: number;
  hasMore: boolean;
  nextPage: number;
  activeFilters: VideoRadarDeckFilters;
  loadedReels: GlobalReelItem[];
  unseenDeck: GlobalReelItem[];
  reelSavedAtByCode: Record<string, number>;
  seenShortcodes: string[];
  hiddenShortcodes: string[];
}

export interface SaveDeckSnapshotInput {
  loadedReels: GlobalReelItem[];
  unseenDeck?: GlobalReelItem[];
  seenShortcodes?: string[];
  hiddenShortcodes?: string[];
  scrollTop?: number;
  hasMore?: boolean;
  nextPage?: number;
  activeFilters?: VideoRadarDeckFilters;
  savedAt?: number;
  /** When true, appends new unseen reels to existing RAM unseenDeck instead of replacing. */
  mergeUnseen?: boolean;
}

export interface ShuffleUnseenResult {
  batch: GlobalReelItem[];
  remainingUnseenCount: number;
  totalMatchingUnseen: number;
}

const ramDeckMap = new Map<string, RamDeckEntry>();

function getDefaultStorage(): VideoRadarDeckStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const ls = (globalThis as { localStorage?: VideoRadarDeckStorageLike }).localStorage;
      if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
        return ls;
      }
    }
  } catch {
    // Private browsing or SSR without localStorage
  }
  return null;
}

export function normalizeDeckShortcode(raw: string | null | undefined): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  const code = urlMatch?.[1] || trimmed;
  return code.toLowerCase();
}

function normalizeKeySegment(value: string | null | undefined, fallback: string): string {
  const clean = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

export function buildVideoRadarDeckKey(params: {
  userId?: string | null;
  activeProfileId?: string | null;
  nicheKey?: string | null;
  language?: string | null;
}): string {
  const userPart = normalizeKeySegment(params.userId, 'anon');
  const profilePart = normalizeKeySegment(params.activeProfileId, 'default');
  const nichePart = normalizeKeySegment(params.nicheKey, 'general');
  const langPart = normalizeKeySegment(params.language, 'en');
  return `${userPart}:${profilePart}:${nichePart}:${langPart}`;
}

function toStorageKey(deckKey: string): string {
  return `${VIDEO_RADAR_DECK_STORAGE_PREFIX}${deckKey}`;
}

function appendFifoUnique(existing: string[], additions: string[], maxItems: number): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const raw of existing) {
    const code = normalizeDeckShortcode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    ordered.push(code);
  }
  for (const raw of additions) {
    const code = normalizeDeckShortcode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    ordered.push(code);
  }
  if (ordered.length <= maxItems) return ordered;
  return ordered.slice(ordered.length - maxItems);
}

function truncateText(text: string | null | undefined, maxLen: number): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function hasR2Media(item: {
  thumbnail_r2_url?: string | null;
  thumb_r2_url?: string | null;
  video_r2_url?: string | null;
}): boolean {
  const thumbR2 = String(item.thumbnail_r2_url || item.thumb_r2_url || '').trim();
  const videoR2 = String(item.video_r2_url || '').trim();
  return Boolean(thumbR2 || videoR2);
}

export function isDeckReelExpired(
  item: {
    thumbnail_r2_url?: string | null;
    thumb_r2_url?: string | null;
    video_r2_url?: string | null;
    savedAt?: number;
  },
  nowMs: number
): boolean {
  if (hasR2Media(item)) return false;
  const savedAt = typeof item.savedAt === 'number' && Number.isFinite(item.savedAt) ? item.savedAt : 0;
  if (!savedAt) return false;
  return nowMs - savedAt > NON_R2_REEL_TTL_MS;
}

/**
 * Strips heavy payload fields (`ai_breakdown`, `transcript`, `raw_payload`, `comments` arrays)
 * into a compact `DeckReelSummary` safe for mobile Safari `localStorage` quotas.
 */
export function toDeckReelSummary(reel: GlobalReelItem, savedAt: number): DeckReelSummary {
  const anyReel = reel as GlobalReelItem & {
    username?: string;
    thumbnail_r2_url?: string | null;
    comments_count?: number;
    language?: string | null;
    savedAt?: number;
  };
  const rawShortcode = String(reel.shortcode || '').trim();
  const username = String(reel.creator_handle || anyReel.username || '')
    .trim()
    .replace(/^@+/, '');
  const thumbR2 =
    typeof anyReel.thumbnail_r2_url === 'string' && anyReel.thumbnail_r2_url.trim()
      ? anyReel.thumbnail_r2_url.trim()
      : typeof reel.thumb_r2_url === 'string' && reel.thumb_r2_url.trim()
        ? reel.thumb_r2_url.trim()
        : null;
  const videoR2 =
    typeof reel.video_r2_url === 'string' && reel.video_r2_url.trim()
      ? reel.video_r2_url.trim()
      : null;
  const numericComments =
    typeof anyReel.comments_count === 'number' && Number.isFinite(anyReel.comments_count)
      ? anyReel.comments_count
      : typeof reel.comments === 'number' && Number.isFinite(reel.comments)
        ? reel.comments
        : 0;
  const searchTags = Array.isArray(reel.search_tags)
    ? reel.search_tags
        .map((t) => String(t || '').trim())
        .filter(Boolean)
        .slice(0, 12)
    : undefined;
  const nicheClusters = Array.isArray(reel.niche_clusters)
    ? reel.niche_clusters
        .map((c) => String(c || '').trim())
        .filter(Boolean)
        .slice(0, 8)
    : undefined;

  return {
    shortcode: rawShortcode,
    username,
    title: truncateText(reel.title || reel.caption || `@${username || 'creator'}`, DECK_TITLE_MAX_CHARS),
    caption: truncateText(reel.caption, DECK_CAPTION_MAX_CHARS),
    permalink:
      typeof reel.permalink === 'string' && reel.permalink.trim()
        ? reel.permalink.trim()
        : rawShortcode
          ? `https://www.instagram.com/reel/${rawShortcode}/`
          : undefined,
    thumbnail_r2_url: thumbR2,
    video_r2_url: videoR2,
    views: typeof reel.views === 'number' && Number.isFinite(reel.views) ? reel.views : null,
    likes: typeof reel.likes === 'number' && Number.isFinite(reel.likes) ? reel.likes : 0,
    comments_count: numericComments,
    engagement_rate:
      typeof reel.engagement_rate === 'number' && Number.isFinite(reel.engagement_rate)
        ? reel.engagement_rate
        : 0,
    outlier_score:
      typeof reel.outlier_score === 'number' && Number.isFinite(reel.outlier_score)
        ? reel.outlier_score
        : 1,
    video_format: reel.video_format ?? null,
    posted_at: reel.posted_at ?? null,
    duration_sec:
      typeof reel.duration_sec === 'number' && Number.isFinite(reel.duration_sec)
        ? reel.duration_sec
        : null,
    niche_clusters: nicheClusters,
    search_tags: searchTags,
    language:
      typeof anyReel.language === 'string' && anyReel.language.trim()
        ? anyReel.language.trim()
        : null,
    savedAt:
      typeof anyReel.savedAt === 'number' && Number.isFinite(anyReel.savedAt)
        ? anyReel.savedAt
        : savedAt,
  };
}

export function hydrateDeckReelSummary(summary: DeckReelSummary): GlobalReelItem {
  const code = String(summary.shortcode || '').trim();
  const handle = String(summary.username || '')
    .trim()
    .replace(/^@+/, '');
  const thumbR2 = summary.thumbnail_r2_url || null;
  const videoR2 = summary.video_r2_url || null;
  const tags = Array.isArray(summary.search_tags) ? summary.search_tags : [];
  const clusters = Array.isArray(summary.niche_clusters) ? summary.niche_clusters : [];

  return {
    shortcode: code,
    permalink: summary.permalink || `https://www.instagram.com/reel/${code}/`,
    creator_handle: handle || 'creator',
    title: summary.title || summary.caption || `@${handle || 'creator'}`,
    caption: summary.caption || '',
    thumb_r2_url: thumbR2,
    thumb_proxy_url: code ? `/api/reels/${encodeURIComponent(code)}/thumb` : '',
    video_r2_url: videoR2,
    video_cached: Boolean(videoR2),
    views: summary.views,
    likes: summary.likes,
    comments: summary.comments_count,
    outlier_score: summary.outlier_score,
    engagement_rate: summary.engagement_rate,
    posted_at: summary.posted_at,
    last_stats_refresh_at: null,
    duration_sec: summary.duration_sec ?? null,
    video_format: (summary.video_format as GlobalReelItem['video_format']) ?? null,
    niche_tags: clusters,
    niche_clusters: clusters,
    trend_keywords: [],
    search_tags: tags,
    ai_breakdown: null,
    transcript: null,
  };
}

function dedupeReelsByShortcode(reels: GlobalReelItem[], hiddenSet: Set<string>): GlobalReelItem[] {
  const out: GlobalReelItem[] = [];
  const seen = new Set<string>();
  for (const reel of reels) {
    const key = normalizeDeckShortcode(reel?.shortcode);
    if (!key || seen.has(key) || hiddenSet.has(key)) continue;
    seen.add(key);
    out.push(reel);
  }
  return out;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(String(e.message || ''))
  );
}

function persistPayloadQuotaSafe(
  storage: VideoRadarDeckStorageLike | null,
  deckKey: string,
  payload: PersistedVideoRadarDeckPayload
): boolean {
  if (!storage) return false;
  const key = toStorageKey(deckKey);

  // Enforce hard upper caps before first write attempt
  let candidate: PersistedVideoRadarDeckPayload = {
    ...payload,
    loadedReels: payload.loadedReels.slice(0, MAX_PERSISTED_DECK_REELS),
    unseenDeck: payload.unseenDeck.slice(0, MAX_PERSISTED_DECK_REELS),
    seenShortcodes: payload.seenShortcodes.slice(-MAX_SEEN_SHORTCODES),
    hiddenShortcodes: payload.hiddenShortcodes.slice(-MAX_HIDDEN_SHORTCODES),
  };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      storage.setItem(key, JSON.stringify(candidate));
      return true;
    } catch (err) {
      if (!isQuotaError(err)) {
        return false;
      }
      // Automatic half-trim retry on QuotaExceededError
      const nextLoadedLen = Math.floor(candidate.loadedReels.length / 2);
      const nextUnseenLen = Math.floor(candidate.unseenDeck.length / 2);
      const nextSeenLen = Math.max(50, Math.floor(candidate.seenShortcodes.length / 2));
      if (nextLoadedLen === 0 && nextUnseenLen === 0 && candidate.loadedReels.length === 0) {
        return false;
      }
      candidate = {
        ...candidate,
        loadedReels: candidate.loadedReels.slice(0, nextLoadedLen),
        unseenDeck: candidate.unseenDeck.slice(0, nextUnseenLen),
        seenShortcodes: candidate.seenShortcodes.slice(-nextSeenLen),
        hiddenShortcodes: candidate.hiddenShortcodes.slice(-Math.max(50, Math.floor(candidate.hiddenShortcodes.length / 2))),
      };
    }
  }
  return false;
}

function buildPersistedPayloadFromRam(entry: RamDeckEntry): PersistedVideoRadarDeckPayload {
  const mapReel = (reel: GlobalReelItem) => {
    const key = normalizeDeckShortcode(reel.shortcode);
    const ts = entry.reelSavedAtByCode[key] || entry.savedAt;
    return toDeckReelSummary(reel, ts);
  };
  return {
    v: 1,
    deckKey: entry.deckKey,
    savedAt: entry.savedAt,
    scrollTop: Math.max(0, Math.round(entry.scrollTop || 0)),
    hasMore: Boolean(entry.hasMore),
    nextPage: Number.isFinite(entry.nextPage) ? entry.nextPage : 2,
    activeFilters: { ...(entry.activeFilters || {}) },
    loadedReels: entry.loadedReels.slice(0, MAX_PERSISTED_DECK_REELS).map(mapReel),
    unseenDeck: entry.unseenDeck.slice(0, MAX_PERSISTED_DECK_REELS).map(mapReel),
    seenShortcodes: entry.seenShortcodes.slice(-MAX_SEEN_SHORTCODES),
    hiddenShortcodes: entry.hiddenShortcodes.slice(-MAX_HIDDEN_SHORTCODES),
  };
}

function normalizeLangCode(raw?: string | null): string {
  const val = String(raw || '').trim().toLowerCase();
  if (!val || val === 'auto' || val === 'all' || val === 'any') return '';
  if (val.startsWith('en')) return 'en';
  if (val.startsWith('es') || val.includes('span')) return 'es';
  if (val.startsWith('de') || val.includes('germ')) return 'de';
  if (val.startsWith('fr') || val.includes('fren')) return 'fr';
  if (val.startsWith('pt') || val.includes('port')) return 'pt';
  if (val.startsWith('it') || val.includes('ital')) return 'it';
  if (val.startsWith('ru') || val.includes('russ')) return 'ru';
  if (val.startsWith('ro') || val.includes('roman')) return 'ro';
  return val.slice(0, 2);
}

function extractReelLanguageCode(reel: GlobalReelItem): string {
  const anyReel = reel as GlobalReelItem & { language?: string | null };
  if (anyReel.language) {
    return normalizeLangCode(anyReel.language);
  }
  const tags = Array.isArray(reel.search_tags) ? reel.search_tags : [];
  for (const tag of tags) {
    const clean = String(tag || '').trim().toLowerCase();
    if (clean.startsWith('lang:')) {
      return normalizeLangCode(clean.slice(5));
    }
  }
  return '';
}

export function doesReelMatchDeckFilters(
  reel: GlobalReelItem,
  filters?: VideoRadarDeckFilters
): boolean {
  if (!filters) return true;

  // Format filter
  const normalizedFmt = normalizeVideoRadarFormat(filters.formatFilter);
  if (normalizedFmt !== 'all') {
    const reelFmt = reel.video_format
      ? normalizeVideoRadarFormat(reel.video_format)
      : normalizeVideoRadarFormat(
          classifyReelVideoFormat({
            title: reel.title,
            caption: reel.caption,
            duration_sec: reel.duration_sec,
            search_tags: reel.search_tags,
          }).primaryFormat
        );
    if (reelFmt !== normalizedFmt) {
      return false;
    }
  }

  // Search query filter
  const query = String(filters.searchQuery || '').trim().toLowerCase();
  if (query) {
    const handle = String(reel.creator_handle || '').toLowerCase();
    const title = String(reel.title || '').toLowerCase();
    const caption = String(reel.caption || '').toLowerCase();
    const clusters = Array.isArray(reel.niche_clusters)
      ? reel.niche_clusters.join(' ').toLowerCase()
      : '';
    const tags = Array.isArray(reel.search_tags) ? reel.search_tags.join(' ').toLowerCase() : '';
    const haystack = `${handle} ${title} ${caption} ${clusters} ${tags}`;
    const terms = query.replace(/^@+/, '').split(/\s+/).filter(Boolean);
    for (const term of terms) {
      if (!haystack.includes(term)) return false;
    }
  }

  // Language filter (only enforce when reel carries an explicit language tag)
  const wantedLang = normalizeLangCode(filters.language);
  if (wantedLang) {
    const reelLang = extractReelLanguageCode(reel);
    if (reelLang && reelLang !== wantedLang) {
      return false;
    }
  }

  // Optional minViews filter
  const minViewsNum =
    typeof filters.minViews === 'number'
      ? filters.minViews
      : typeof filters.minViews === 'string' && filters.minViews.trim() !== ''
        ? Number(filters.minViews)
        : 0;
  if (Number.isFinite(minViewsNum) && minViewsNum > 0) {
    const views = typeof reel.views === 'number' && Number.isFinite(reel.views) ? reel.views : 0;
    if (views < minViewsNum) return false;
  }

  return true;
}

export function saveDeckSnapshot(
  deckKey: string,
  input: SaveDeckSnapshotInput,
  opts?: { storage?: VideoRadarDeckStorageLike | null; nowMs?: number }
): VideoRadarDeckSnapshot {
  const nowMs = opts?.nowMs ?? input.savedAt ?? Date.now();
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  const existing = ramDeckMap.get(deckKey);

  const hiddenShortcodes = appendFifoUnique(
    existing?.hiddenShortcodes || [],
    input.hiddenShortcodes || [],
    MAX_HIDDEN_SHORTCODES
  );
  const hiddenSet = new Set(hiddenShortcodes);

  const seenShortcodes = appendFifoUnique(
    existing?.seenShortcodes || [],
    input.seenShortcodes || [],
    MAX_SEEN_SHORTCODES
  );
  const seenSet = new Set(seenShortcodes);

  const loadedReels = dedupeReelsByShortcode(input.loadedReels || [], hiddenSet);

  const reelSavedAtByCode: Record<string, number> = {
    ...(existing?.reelSavedAtByCode || {}),
  };
  for (const r of loadedReels) {
    const key = normalizeDeckShortcode(r.shortcode);
    if (key && !reelSavedAtByCode[key]) {
      reelSavedAtByCode[key] = nowMs;
    }
  }

  // Compute unseenDeck: every reel in loadedReels + explicit unseenDeck (and optionally prior unseenDeck)
  // that is NOT in seenShortcodes and NOT hidden.
  const rawUnseenSource: GlobalReelItem[] = [
    ...(input.unseenDeck || []),
    ...loadedReels,
    ...(input.mergeUnseen && existing ? existing.unseenDeck : []),
  ];
  for (const r of rawUnseenSource) {
    const key = normalizeDeckShortcode(r.shortcode);
    if (key && !reelSavedAtByCode[key]) {
      reelSavedAtByCode[key] = nowMs;
    }
  }

  const unseenDeck = dedupeReelsByShortcode(rawUnseenSource, hiddenSet)
    .filter((r) => !seenSet.has(normalizeDeckShortcode(r.shortcode)))
    .slice(0, MAX_PERSISTED_DECK_REELS);

  const entry: RamDeckEntry = {
    deckKey,
    savedAt: nowMs,
    scrollTop:
      typeof input.scrollTop === 'number' && Number.isFinite(input.scrollTop)
        ? Math.max(0, Math.round(input.scrollTop))
        : existing?.scrollTop ?? 0,
    hasMore: input.hasMore ?? existing?.hasMore ?? true,
    nextPage: input.nextPage ?? existing?.nextPage ?? 2,
    activeFilters: input.activeFilters
      ? { ...input.activeFilters }
      : existing?.activeFilters
        ? { ...existing.activeFilters }
        : {},
    loadedReels,
    unseenDeck,
    reelSavedAtByCode,
    seenShortcodes,
    hiddenShortcodes,
  };

  ramDeckMap.set(deckKey, entry);
  persistPayloadQuotaSafe(storage, deckKey, buildPersistedPayloadFromRam(entry));

  return {
    source: 'ram',
    deckKey: entry.deckKey,
    savedAt: entry.savedAt,
    scrollTop: entry.scrollTop,
    hasMore: entry.hasMore,
    nextPage: entry.nextPage,
    activeFilters: { ...entry.activeFilters },
    loadedReels: [...entry.loadedReels],
    unseenDeck: [...entry.unseenDeck],
    seenShortcodes: [...entry.seenShortcodes],
    hiddenShortcodes: [...entry.hiddenShortcodes],
  };
}

export function updateDeckScrollTop(
  deckKey: string,
  scrollTop: number,
  opts?: { storage?: VideoRadarDeckStorageLike | null; persistToStorage?: boolean }
): void {
  const safeTop = Math.max(0, Math.round(Number.isFinite(scrollTop) ? scrollTop : 0));
  const entry = ramDeckMap.get(deckKey);
  if (!entry) return;
  entry.scrollTop = safeTop;
  if (opts?.persistToStorage !== false) {
    const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
    persistPayloadQuotaSafe(storage, deckKey, buildPersistedPayloadFromRam(entry));
  }
}

export function loadDeckSnapshot(
  deckKey: string,
  opts?: {
    storage?: VideoRadarDeckStorageLike | null;
    nowMs?: number;
    preferStorage?: boolean;
  }
): VideoRadarDeckSnapshot | null {
  const nowMs = opts?.nowMs ?? Date.now();

  if (!opts?.preferStorage) {
    const ram = ramDeckMap.get(deckKey);
    if (ram) {
      const hiddenSet = new Set(ram.hiddenShortcodes);
      const seenSet = new Set(ram.seenShortcodes);
      const validLoaded = ram.loadedReels.filter((r) => {
        const key = normalizeDeckShortcode(r.shortcode);
        if (!key || hiddenSet.has(key)) return false;
        return !isDeckReelExpired(
          {
            thumb_r2_url: r.thumb_r2_url,
            video_r2_url: r.video_r2_url,
            savedAt: ram.reelSavedAtByCode[key] || ram.savedAt,
          },
          nowMs
        );
      });
      const validUnseen = ram.unseenDeck.filter((r) => {
        const key = normalizeDeckShortcode(r.shortcode);
        if (!key || hiddenSet.has(key) || seenSet.has(key)) return false;
        return !isDeckReelExpired(
          {
            thumb_r2_url: r.thumb_r2_url,
            video_r2_url: r.video_r2_url,
            savedAt: ram.reelSavedAtByCode[key] || ram.savedAt,
          },
          nowMs
        );
      });

      return {
        source: 'ram',
        deckKey: ram.deckKey,
        savedAt: ram.savedAt,
        scrollTop: ram.scrollTop,
        hasMore: ram.hasMore,
        nextPage: ram.nextPage,
        activeFilters: { ...ram.activeFilters },
        loadedReels: validLoaded,
        unseenDeck: validUnseen,
        seenShortcodes: [...ram.seenShortcodes],
        hiddenShortcodes: [...ram.hiddenShortcodes],
      };
    }
  }

  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(toStorageKey(deckKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedVideoRadarDeckPayload>;
    if (!parsed || parsed.v !== 1) return null;

    const hiddenShortcodes = appendFifoUnique(
      [],
      Array.isArray(parsed.hiddenShortcodes) ? parsed.hiddenShortcodes : [],
      MAX_HIDDEN_SHORTCODES
    );
    const hiddenSet = new Set(hiddenShortcodes);

    const seenShortcodes = appendFifoUnique(
      [],
      Array.isArray(parsed.seenShortcodes) ? parsed.seenShortcodes : [],
      MAX_SEEN_SHORTCODES
    );
    const seenSet = new Set(seenShortcodes);

    const rawLoaded = Array.isArray(parsed.loadedReels) ? parsed.loadedReels : [];
    const rawUnseen = Array.isArray(parsed.unseenDeck) ? parsed.unseenDeck : [];

    const filterValidSummaries = (list: DeckReelSummary[], excludeSeen: boolean): DeckReelSummary[] => {
      const out: DeckReelSummary[] = [];
      const seenKeys = new Set<string>();
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const key = normalizeDeckShortcode(item.shortcode);
        if (!key || seenKeys.has(key) || hiddenSet.has(key)) continue;
        if (excludeSeen && seenSet.has(key)) continue;
        if (isDeckReelExpired(item, nowMs)) continue;
        seenKeys.add(key);
        out.push(item);
      }
      return out;
    };

    const validLoadedSummaries = filterValidSummaries(rawLoaded, false);
    const validUnseenSummaries = filterValidSummaries(
      [...rawUnseen, ...validLoadedSummaries],
      true
    );

    const hydratedLoaded = validLoadedSummaries.map(hydrateDeckReelSummary);
    const hydratedUnseen = validUnseenSummaries.map(hydrateDeckReelSummary);

    const reelSavedAtByCode: Record<string, number> = {};
    for (const s of [...validLoadedSummaries, ...validUnseenSummaries]) {
      const key = normalizeDeckShortcode(s.shortcode);
      if (key) {
        reelSavedAtByCode[key] =
          typeof s.savedAt === 'number' && Number.isFinite(s.savedAt)
            ? s.savedAt
            : Number(parsed.savedAt) || nowMs;
      }
    }

    // Hydrate RAM cache from storage only if RAM didn't exist (or preferStorage wasn't used)
    if (!opts?.preferStorage) {
      ramDeckMap.set(deckKey, {
        deckKey,
        savedAt: Number(parsed.savedAt) || nowMs,
        scrollTop: Math.max(0, Math.round(Number(parsed.scrollTop) || 0)),
        hasMore: typeof parsed.hasMore === 'boolean' ? parsed.hasMore : true,
        nextPage: typeof parsed.nextPage === 'number' ? parsed.nextPage : 2,
        activeFilters: parsed.activeFilters ? { ...parsed.activeFilters } : {},
        loadedReels: hydratedLoaded,
        unseenDeck: hydratedUnseen,
        reelSavedAtByCode,
        seenShortcodes,
        hiddenShortcodes,
      });
    }

    return {
      source: 'localStorage',
      deckKey,
      savedAt: Number(parsed.savedAt) || nowMs,
      scrollTop: Math.max(0, Math.round(Number(parsed.scrollTop) || 0)),
      hasMore: typeof parsed.hasMore === 'boolean' ? parsed.hasMore : true,
      nextPage: typeof parsed.nextPage === 'number' ? parsed.nextPage : 2,
      activeFilters: parsed.activeFilters ? { ...parsed.activeFilters } : {},
      loadedReels: hydratedLoaded,
      unseenDeck: hydratedUnseen,
      seenShortcodes,
      hiddenShortcodes,
    };
  } catch {
    return null;
  }
}

export function markReelSeen(
  deckKey: string,
  shortcode: string,
  opts?: { storage?: VideoRadarDeckStorageLike | null; nowMs?: number }
): { seenCount: number; remainingUnseenCount: number } {
  const code = normalizeDeckShortcode(shortcode);
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  if (!code) {
    const snap = ramDeckMap.get(deckKey);
    return {
      seenCount: snap?.seenShortcodes.length ?? 0,
      remainingUnseenCount: snap?.unseenDeck.length ?? 0,
    };
  }

  let entry = ramDeckMap.get(deckKey);
  if (!entry) {
    // Load from storage if RAM isn't warmed yet
    loadDeckSnapshot(deckKey, { storage, nowMs: opts?.nowMs });
    entry = ramDeckMap.get(deckKey);
  }
  if (!entry) {
    const nowMs = opts?.nowMs ?? Date.now();
    entry = {
      deckKey,
      savedAt: nowMs,
      scrollTop: 0,
      hasMore: true,
      nextPage: 2,
      activeFilters: {},
      loadedReels: [],
      unseenDeck: [],
      reelSavedAtByCode: {},
      seenShortcodes: [code],
      hiddenShortcodes: [],
    };
    ramDeckMap.set(deckKey, entry);
  } else {
    entry.seenShortcodes = appendFifoUnique(entry.seenShortcodes, [code], MAX_SEEN_SHORTCODES);
    entry.unseenDeck = entry.unseenDeck.filter(
      (r) => normalizeDeckShortcode(r.shortcode) !== code
    );
  }

  persistPayloadQuotaSafe(storage, deckKey, buildPersistedPayloadFromRam(entry));
  return {
    seenCount: entry.seenShortcodes.length,
    remainingUnseenCount: entry.unseenDeck.length,
  };
}

/**
 * Purges a hidden/skipped reel from BOTH `loadedReels` and `unseenDeck` so switching tabs
 * or reloading the page never resurrects it.
 */
export function removeReelFromDeck(
  deckKey: string,
  shortcode: string,
  opts?: { storage?: VideoRadarDeckStorageLike | null; nowMs?: number }
): { loadedCount: number; unseenCount: number } {
  const code = normalizeDeckShortcode(shortcode);
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  if (!code) {
    const snap = ramDeckMap.get(deckKey);
    return {
      loadedCount: snap?.loadedReels.length ?? 0,
      unseenCount: snap?.unseenDeck.length ?? 0,
    };
  }

  let entry = ramDeckMap.get(deckKey);
  if (!entry) {
    loadDeckSnapshot(deckKey, { storage, nowMs: opts?.nowMs });
    entry = ramDeckMap.get(deckKey);
  }
  if (!entry) {
    const nowMs = opts?.nowMs ?? Date.now();
    entry = {
      deckKey,
      savedAt: nowMs,
      scrollTop: 0,
      hasMore: true,
      nextPage: 2,
      activeFilters: {},
      loadedReels: [],
      unseenDeck: [],
      reelSavedAtByCode: {},
      seenShortcodes: [code],
      hiddenShortcodes: [code],
    };
    ramDeckMap.set(deckKey, entry);
  } else {
    entry.hiddenShortcodes = appendFifoUnique(
      entry.hiddenShortcodes,
      [code],
      MAX_HIDDEN_SHORTCODES
    );
    entry.seenShortcodes = appendFifoUnique(entry.seenShortcodes, [code], MAX_SEEN_SHORTCODES);
    entry.loadedReels = entry.loadedReels.filter(
      (r) => normalizeDeckShortcode(r.shortcode) !== code
    );
    entry.unseenDeck = entry.unseenDeck.filter(
      (r) => normalizeDeckShortcode(r.shortcode) !== code
    );
  }

  persistPayloadQuotaSafe(storage, deckKey, buildPersistedPayloadFromRam(entry));
  return {
    loadedCount: entry.loadedReels.length,
    unseenCount: entry.unseenDeck.length,
  };
}

function getCreatorKey(reel: GlobalReelItem): string {
  return String(reel.creator_handle || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
}

function fisherYatesShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Picks up to `batchSize` unseen reels matching `activeFilters`, avoiding back-to-back
 * identical creator handles whenever alternative creators exist in the pool.
 */
function pickWithCreatorDiversity(
  shuffledPool: GlobalReelItem[],
  batchSize: number
): GlobalReelItem[] {
  const remaining = [...shuffledPool];
  const batch: GlobalReelItem[] = [];
  let lastCreator = '';

  while (batch.length < batchSize && remaining.length > 0) {
    let pickIdx = remaining.findIndex((item) => {
      const creator = getCreatorKey(item);
      return !lastCreator || !creator || creator !== lastCreator;
    });
    if (pickIdx < 0) {
      pickIdx = 0;
    }
    const [chosen] = remaining.splice(pickIdx, 1);
    batch.push(chosen);
    lastCreator = getCreatorKey(chosen);
  }

  return batch;
}

export function countMatchingUnseenInDeck(
  deckKey: string,
  activeFilters?: VideoRadarDeckFilters,
  opts?: {
    storage?: VideoRadarDeckStorageLike | null;
    nowMs?: number;
    excludeShortcodes?: string[];
  }
): number {
  const snap = loadDeckSnapshot(deckKey, {
    storage: opts?.storage,
    nowMs: opts?.nowMs,
  });
  if (!snap) return 0;

  const excludeSet = new Set<string>([
    ...snap.seenShortcodes.map(normalizeDeckShortcode),
    ...snap.hiddenShortcodes.map(normalizeDeckShortcode),
    ...(opts?.excludeShortcodes || []).map(normalizeDeckShortcode),
  ]);

  let count = 0;
  for (const reel of snap.unseenDeck) {
    const code = normalizeDeckShortcode(reel.shortcode);
    if (!code || excludeSet.has(code)) continue;
    if (!doesReelMatchDeckFilters(reel, activeFilters)) continue;
    count += 1;
  }
  return count;
}

export function shuffleUnseenDeck(
  deckKey: string,
  activeFilters?: VideoRadarDeckFilters,
  batchSize = 12,
  opts?: {
    storage?: VideoRadarDeckStorageLike | null;
    nowMs?: number;
    rng?: () => number;
    excludeShortcodes?: string[];
  }
): ShuffleUnseenResult {
  const snap = loadDeckSnapshot(deckKey, {
    storage: opts?.storage,
    nowMs: opts?.nowMs,
  });
  if (!snap) {
    return { batch: [], remainingUnseenCount: 0, totalMatchingUnseen: 0 };
  }

  const excludeSet = new Set<string>([
    ...snap.seenShortcodes.map(normalizeDeckShortcode),
    ...snap.hiddenShortcodes.map(normalizeDeckShortcode),
    ...(opts?.excludeShortcodes || []).map(normalizeDeckShortcode),
  ]);

  const matchingUnseen = snap.unseenDeck.filter((reel) => {
    const code = normalizeDeckShortcode(reel.shortcode);
    if (!code || excludeSet.has(code)) return false;
    return doesReelMatchDeckFilters(reel, activeFilters);
  });

  if (matchingUnseen.length === 0) {
    return { batch: [], remainingUnseenCount: 0, totalMatchingUnseen: 0 };
  }

  const rng = opts?.rng ?? Math.random;
  const shuffled = fisherYatesShuffle(matchingUnseen, rng);
  const safeBatchSize = Math.max(1, Math.min(batchSize, shuffled.length));
  const batch = pickWithCreatorDiversity(shuffled, safeBatchSize);
  const remainingUnseenCount = Math.max(0, matchingUnseen.length - batch.length);

  return {
    batch,
    remainingUnseenCount,
    totalMatchingUnseen: matchingUnseen.length,
  };
}

export function clearDeckSnapshot(
  deckKey: string,
  opts?: { storage?: VideoRadarDeckStorageLike | null }
): void {
  ramDeckMap.delete(deckKey);
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  try {
    storage?.removeItem(toStorageKey(deckKey));
  } catch {
    // ignore
  }
}

export function clearVideoRadarRamForTests(): void {
  ramDeckMap.clear();
}

export function clearVideoRadarSessionDeckForTests(
  storage?: VideoRadarDeckStorageLike | null
): void {
  const keys = Array.from(ramDeckMap.keys());
  ramDeckMap.clear();
  const targetStorage = storage !== undefined ? storage : getDefaultStorage();
  if (!targetStorage) return;
  for (const k of keys) {
    try {
      targetStorage.removeItem(toStorageKey(k));
    } catch {
      // ignore
    }
  }
}
