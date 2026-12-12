export type UniversalSearchScope = 'auto' | 'topic' | 'creator' | 'hashtag' | 'audio';
export type DetectedSearchIntent = 'topic' | 'creator' | 'hashtag' | 'audio';

export interface ParsedUniversalSearchIntent {
  intent: DetectedSearchIntent;
  scopeUsed: UniversalSearchScope;
  rawQuery: string;
  normalizedQuery: string;
  handle?: string;
  hashtag?: string;
  audioId?: string;
}

export interface UniversalSearchCreatorMatch {
  handle: string;
  full_name: string | null;
  user_id?: string | null;
  avatar_url: string | null;
  followers_count: number;
  followers?: number;
  median_views?: number;
  is_verified?: boolean;
  is_tracked?: boolean;
}

export function normalizeUniversalSearchScope(raw: unknown): UniversalSearchScope {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'topic' || val === 'topics' || val === 'brand' || val === 'brands') return 'topic';
  if (val === 'creator' || val === 'creators' || val === 'profile' || val === 'profiles') return 'creator';
  if (val === 'hashtag' || val === 'hashtags') return 'hashtag';
  if (val === 'audio' || val === 'sound') return 'audio';
  return 'auto';
}

export function clampScrapeCreatorsPageOrCursor(
  val: number | string | null | undefined,
  fallback = 1
): number {
  const parsed = typeof val === 'number' ? val : Number.parseInt(String(val || ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return Math.min(11, Math.max(1, fallback));
  return Math.min(11, Math.max(1, Math.trunc(parsed)));
}

const RESERVED_IG_PROFILE_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'share',
  'stories',
  'explore',
  'audio',
  'accounts',
  'direct',
  'tv',
]);

export function extractInstagramAudioId(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/^\d{8,25}$/.test(trimmed)) return trimmed;
  const pathMatch = trimmed.match(/instagram\.com\/(?:reels\/)?audio\/(\d{6,25})/i);
  if (pathMatch?.[1]) return pathMatch[1];
  const genericAudioMatch = trimmed.match(/\baudio\/(\d{6,25})/i);
  if (genericAudioMatch?.[1]) return genericAudioMatch[1];
  return null;
}

function extractCreatorHandleFromQuery(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('instagram.com/')) {
    try {
      const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalizedUrl);
      const parts = parsed.pathname
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0 && !RESERVED_IG_PROFILE_SEGMENTS.has(parts[0].toLowerCase())) {
        return parts[0].replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 60);
      }
    } catch {
      // Fallback below
    }
  }
  return trimmed
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 60);
}

export function normalizeHashtagTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .toLowerCase()
    .slice(0, 64);
}

/**
 * Classifies Universal Search queries without altering Brand DNA.
 * Supports explicit scopes (`topic`, `creator`, `hashtag`, `audio`) or `auto` detection:
 * - Audio link (`/audio/<id>`) or 8-25 digit audio ID -> `audio`
 * - `#hashtag` -> `hashtag`
 * - `@creator` or instagram.com/<handle> profile URL -> `creator`
 * - Free-text topic/brand/niche -> `topic`
 */
export function detectUniversalSearchIntent(
  rawQuery: string,
  scope: UniversalSearchScope = 'auto'
): ParsedUniversalSearchIntent {
  const trimmed = String(rawQuery || '').trim().slice(0, 240);
  const scopeUsed = normalizeUniversalSearchScope(scope);

  if (scopeUsed === 'audio') {
    const audioId = extractInstagramAudioId(trimmed) || '';
    return {
      intent: 'audio',
      scopeUsed,
      rawQuery: trimmed,
      normalizedQuery: audioId || trimmed,
      ...(audioId ? { audioId } : {}),
    };
  }

  if (scopeUsed === 'hashtag') {
    const hashtag = normalizeHashtagTerm(trimmed);
    return {
      intent: 'hashtag',
      scopeUsed,
      rawQuery: trimmed,
      normalizedQuery: hashtag || trimmed.replace(/^#+/, '').toLowerCase(),
      ...(hashtag ? { hashtag } : {}),
    };
  }

  if (scopeUsed === 'creator') {
    const handle = extractCreatorHandleFromQuery(trimmed);
    return {
      intent: 'creator',
      scopeUsed,
      rawQuery: trimmed,
      normalizedQuery: handle || trimmed.replace(/^@+/, '').toLowerCase(),
      ...(handle ? { handle } : {}),
    };
  }

  if (scopeUsed === 'topic') {
    return {
      intent: 'topic',
      scopeUsed,
      rawQuery: trimmed,
      normalizedQuery: trimmed,
    };
  }

  // scope === 'auto'
  const detectedAudioId = extractInstagramAudioId(trimmed);
  if (detectedAudioId) {
    return {
      intent: 'audio',
      scopeUsed,
      rawQuery: trimmed,
      normalizedQuery: detectedAudioId,
      audioId: detectedAudioId,
    };
  }

  if (trimmed.startsWith('#')) {
    const hashtag = normalizeHashtagTerm(trimmed);
    if (hashtag) {
      return {
        intent: 'hashtag',
        scopeUsed,
        rawQuery: trimmed,
        normalizedQuery: hashtag,
        hashtag,
      };
    }
  }

  if (trimmed.startsWith('@') || /instagram\.com\/[a-zA-Z0-9._]+/i.test(trimmed)) {
    const handle = extractCreatorHandleFromQuery(trimmed);
    if (handle) {
      return {
        intent: 'creator',
        scopeUsed,
        rawQuery: trimmed,
        normalizedQuery: handle,
        handle,
      };
    }
  }

  return {
    intent: 'topic',
    scopeUsed,
    rawQuery: trimmed,
    normalizedQuery: trimmed,
  };
}

/**
 * Safely merges a search query label into `search_tags` WITHOUT ever touching `niche_key` or `niche_tags`.
 */
export function mergeSearchTags(
  existing: ReadonlyArray<string> | null | undefined,
  incomingTag: string
): string[] {
  const cleanIncoming = String(incomingTag || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 64);
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (val: string) => {
    const clean = String(val || '').trim().toLowerCase().slice(0, 64);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  if (Array.isArray(existing)) {
    for (const item of existing) add(item);
  }
  if (cleanIncoming) add(cleanIncoming);
  return out.slice(0, 30);
}

export type UniversalSearchLane =
  | 'popular'
  | 'reels_search'
  | 'hashtag'
  | 'creator_snowball'
  | 'suggested_terms';

export interface UniversalSearchLaneState {
  lane: UniversalSearchLane;
  popular_cursor?: string | null;
  reels_page?: number;
  hashtag_page?: number;
  suggested_terms?: string[];
  suggested_index?: number;
  creator_queue?: string[];
  creator_index?: number;
  creator_cursor?: string | null;
  profiles_fetched?: boolean;
}

const VALID_LANES = new Set<UniversalSearchLane>([
  'popular',
  'reels_search',
  'hashtag',
  'creator_snowball',
  'suggested_terms',
]);

export function createInitialUniversalLaneState(
  intent: DetectedSearchIntent = 'topic',
  livePage?: number
): UniversalSearchLaneState {
  if (typeof livePage === 'number' && Number.isFinite(livePage) && livePage >= 2) {
    return {
      lane: 'reels_search',
      popular_cursor: null,
      reels_page: Math.min(11, Math.max(1, Math.trunc(livePage))),
      hashtag_page: 1,
      suggested_terms: [],
      suggested_index: 0,
      creator_queue: [],
      creator_index: 0,
      creator_cursor: null,
      profiles_fetched: false,
    };
  }
  const startLane: UniversalSearchLane =
    intent === 'hashtag'
      ? 'hashtag'
      : intent === 'creator'
        ? 'creator_snowball'
        : 'popular';
  return {
    lane: startLane,
    popular_cursor: null,
    reels_page: 1,
    hashtag_page: 1,
    suggested_terms: [],
    suggested_index: 0,
    creator_queue: [],
    creator_index: 0,
    creator_cursor: null,
    profiles_fetched: false,
  };
}

export function normalizeUniversalLaneState(
  raw: unknown,
  intent: DetectedSearchIntent = 'topic',
  livePage?: number
): UniversalSearchLaneState {
  const defaults = createInitialUniversalLaneState(intent, livePage);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const rawLane = typeof obj.lane === 'string' ? obj.lane.trim() : '';
  const lane: UniversalSearchLane = VALID_LANES.has(rawLane as UniversalSearchLane)
    ? (rawLane as UniversalSearchLane)
    : defaults.lane;

  const sanitizeStrings = (arr: unknown, max: number): string[] => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      if (typeof item !== 'string') continue;
      const cleaned = item.trim().slice(0, 100);
      const lower = cleaned.toLowerCase();
      if (!cleaned || seen.has(lower)) continue;
      seen.add(lower);
      out.push(cleaned);
      if (out.length >= max) break;
    }
    return out;
  };

  const toSafeInt = (val: unknown, fallback: number, min: number, max: number): number => {
    const parsed = typeof val === 'number' ? val : Number.parseInt(String(val ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(parsed)));
  };

  return {
    lane,
    popular_cursor:
      typeof obj.popular_cursor === 'string' && obj.popular_cursor.trim()
        ? obj.popular_cursor.trim().slice(0, 500)
        : null,
    reels_page: toSafeInt(obj.reels_page, defaults.reels_page ?? 1, 1, 12),
    hashtag_page: toSafeInt(obj.hashtag_page, defaults.hashtag_page ?? 1, 1, 12),
    suggested_terms: sanitizeStrings(obj.suggested_terms, 32),
    suggested_index: toSafeInt(obj.suggested_index, 0, 0, 64),
    creator_queue: sanitizeStrings(obj.creator_queue, 40).map((h) =>
      h.replace(/^@+/, '').toLowerCase()
    ),
    creator_index: toSafeInt(obj.creator_index, 0, 0, 64),
    creator_cursor:
      typeof obj.creator_cursor === 'string' && obj.creator_cursor.trim()
        ? obj.creator_cursor.trim().slice(0, 500)
        : null,
    profiles_fetched: obj.profiles_fetched === true,
  };
}

export function buildFallbackSuggestedTerms(
  cleanQuery: string,
  existingTerms: ReadonlyArray<string> = []
): string[] {
  const base = cleanQuery.trim().replace(/^[@#]+/, '');
  const baseLower = base.toLowerCase();
  const fallbacks = base
    ? [`${base} cinematic`, `${base} tutorial`, `${base} setup`, `${base} tips`]
    : [];

  const seen = new Set<string>();
  if (baseLower) seen.add(baseLower);

  const out: string[] = [];
  for (const term of [...existingTerms, ...fallbacks]) {
    const cleaned = String(term || '').trim();
    const lower = cleaned.toLowerCase();
    if (!cleaned || cleaned.length < 2 || seen.has(lower)) continue;
    seen.add(lower);
    out.push(cleaned);
    if (out.length >= 24) break;
  }
  return out;
}

export function formatLaneDisplayLabel(lane?: UniversalSearchLane | string | null): string {
  switch (lane) {
    case 'popular':
      return 'Popular';
    case 'reels_search':
      return 'Reels Search';
    case 'hashtag':
      return 'Hashtag';
    case 'creator_snowball':
      return 'Creator Snowball';
    case 'suggested_terms':
      return 'Suggested Terms';
    default:
      return 'Popular';
  }
}

