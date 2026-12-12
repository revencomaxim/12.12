export type AllowedCreatorPlatform = 'youtube' | 'instagram' | 'tiktok' | 'linkedin';
export type CreatorPlatformFilter = 'all' | AllowedCreatorPlatform;

export interface DiscoveredCreatorRecord {
  id: string;
  handle: string;
  displayName: string;
  platform: AllowedCreatorPlatform;
  niche: string;
  followersLabel: string;
  medianViewsLabel: string;
  topPostTitle: string;
  topPostViews: string;
  outlierMultiplier: string;
  hookFormula: string;
  sourceUrl: string;
}

export interface CreatorSearchIntent {
  rawQuery: string;
  isHandleOrCreatorLookup: boolean;
  normalizedHandle: string;
  tokens: string[];
}

const TOPIC_KEYWORDS = new Set([
  'hook',
  'hooks',
  'reel',
  'reels',
  'video',
  'videos',
  'script',
  'scripts',
  'viral',
  'outlier',
  'outliers',
  'lighting',
  'camera',
  'lens',
  'filmmaking',
  'cinematography',
  'editing',
  'color',
  'grading',
  'fitness',
  'gym',
  'workout',
  'marketing',
  'growth',
  'strategy',
  'business',
  'content',
  'creator',
  'creators',
  'tips',
  'tutorial',
  'guide',
  'ideas',
  'how',
  'best',
  'top',
  'storytelling',
  'podcast',
  'ai',
  'saas',
  'coaching',
  'travel',
  'fashion',
  'cooking',
  'recipe',
  'recipes',
  'finance',
  'investing',
  'real',
  'estate',
  'photography',
  'design',
  'music',
  'tech',
  'coding',
  'shorts',
  'tiktok',
  'instagram',
  'youtube',
  'linkedin',
]);

/**
 * Strictly classifies a URL into one of the ONLY 4 allowed social platforms:
 * YouTube, Instagram, TikTok, or LinkedIn.
 * Any other domain (blogs, news, Reddit, Facebook, Twitter/X, Pinterest, redirectors, etc.) returns null.
 */
export function classifyAllowedPlatformFromUrl(rawUrl: string | undefined | null): AllowedCreatorPlatform | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, '');

    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
      return 'youtube';
    }
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
      return 'instagram';
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      return 'tiktok';
    }
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
      return 'linkedin';
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes a verified social platform URL for deduplication while preserving essential path/video IDs.
 */
export function normalizeSocialUrlForDedup(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    if (host === 'youtube.com' && path === '/watch') {
      const vid = u.searchParams.get('v') || '';
      return `youtube.com/watch?v=${vid}`;
    }
    if (host === 'youtu.be') {
      const vid = path.replace(/^\//, '');
      return `youtube.com/watch?v=${vid}`;
    }
    return `${host}${path}`;
  } catch {
    return (rawUrl || '').trim().toLowerCase();
  }
}

/**
 * Determines whether the user's query is searching for a specific creator handle/name
 * (e.g. "hfxdrifter", "@hfxdrifter", "Matt Burton") vs. a general niche/topic.
 */
export function detectCreatorSearchIntent(rawQuery: string): CreatorSearchIntent {
  const trimmed = (rawQuery || '').trim();
  const withoutAt = trimmed.replace(/^@+/, '').trim();
  const tokens = withoutAt
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9._-]/g, ''))
    .filter(Boolean);

  if (!withoutAt || tokens.length === 0) {
    return { rawQuery: trimmed, isHandleOrCreatorLookup: false, normalizedHandle: '', tokens: [] };
  }

  // Explicit @handle is always a creator lookup
  if (trimmed.startsWith('@')) {
    return {
      rawQuery: trimmed,
      isHandleOrCreatorLookup: true,
      normalizedHandle: tokens[0] || '',
      tokens,
    };
  }

  // Single token with no spaces: creator handle unless it's a generic topic keyword
  if (tokens.length === 1) {
    const token = tokens[0];
    const isGenericTopic = TOPIC_KEYWORDS.has(token);
    return {
      rawQuery: trimmed,
      isHandleOrCreatorLookup: !isGenericTopic && token.length >= 2,
      normalizedHandle: !isGenericTopic ? token : '',
      tokens,
    };
  }

  // 2-word query with zero topic keywords (e.g. "Matt Burton", "Ali Abdaal") -> creator name lookup
  if (tokens.length === 2 && !tokens.some((t) => TOPIC_KEYWORDS.has(t))) {
    return {
      rawQuery: trimmed,
      isHandleOrCreatorLookup: true,
      normalizedHandle: tokens.join(''),
      tokens,
    };
  }

  return {
    rawQuery: trimmed,
    isHandleOrCreatorLookup: false,
    normalizedHandle: '',
    tokens,
  };
}

/**
 * Builds a strict site-restricted Google Search query limited to YouTube, Instagram, TikTok, or LinkedIn.
 */
export function buildPlatformSiteSearchQuery(
  rawQuery: string,
  platform: CreatorPlatformFilter
): string {
  const clean = (rawQuery || '').trim().replace(/^@+/, '');

  if (platform === 'instagram') {
    return `site:instagram.com ${clean}`;
  }
  if (platform === 'youtube') {
    return `site:youtube.com ${clean}`;
  }
  if (platform === 'tiktok') {
    return `site:tiktok.com ${clean}`;
  }
  if (platform === 'linkedin') {
    return `site:linkedin.com ${clean}`;
  }

  return `(site:youtube.com OR site:instagram.com OR site:tiktok.com OR site:linkedin.com) ${clean}`;
}

export function parseNumericViewsLabel(label: string): number {
  const s = String(label || '').toUpperCase().replace(/,/g, '');
  const m = s.match(/([\d.]+)\s*([KMB])?/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return 0;
  if (m[2] === 'B') return n * 1_000_000_000;
  if (m[2] === 'M') return n * 1_000_000;
  if (m[2] === 'K') return n * 1_000;
  return n;
}

/**
 * Scores how directly a result belongs to the searched creator handle/name.
 * 100 = exact handle/URL path match, 75 = displayName match, 20 = mentioned in title only, 0 = unrelated.
 */
export function scoreCreatorIdentityMatch(
  item: Pick<DiscoveredCreatorRecord, 'handle' | 'displayName' | 'topPostTitle' | 'sourceUrl'>,
  intent: CreatorSearchIntent
): number {
  if (!intent.isHandleOrCreatorLookup) return 50;

  const targetHandle = intent.normalizedHandle.toLowerCase();
  const targetHandleCompact = targetHandle.replace(/[._-]/g, '');
  const itemHandle = (item.handle || '').toLowerCase().replace(/^@+/, '').trim();
  const itemHandleCompact = itemHandle.replace(/[._-]/g, '');
  const displayNameLower = (item.displayName || '').toLowerCase().trim();
  const displayNameCompact = displayNameLower.replace(/[^a-z0-9]/g, '');
  const urlLower = (item.sourceUrl || '').toLowerCase();
  const titleLower = (item.topPostTitle || '').toLowerCase();

  // Exact handle match
  if (
    targetHandle &&
    (itemHandle === targetHandle ||
      itemHandleCompact === targetHandleCompact ||
      urlLower.includes(`/${targetHandle}`) ||
      urlLower.includes(`/@${targetHandle}`))
  ) {
    return 100;
  }

  // Exact or multi-token displayName match (e.g. "Matt Burton")
  if (
    intent.tokens.length >= 2 &&
    intent.tokens.every((t) => displayNameLower.includes(t) || urlLower.includes(t))
  ) {
    return 90;
  }

  // Handle/displayName substring match
  if (
    targetHandleCompact.length >= 3 &&
    (itemHandleCompact.includes(targetHandleCompact) || displayNameCompact.includes(targetHandleCompact))
  ) {
    return 75;
  }

  // Only mentioned in someone else's video title (e.g. Adobe Photoshop featuring @hfxdrifter)
  if (
    (targetHandle && titleLower.includes(targetHandle)) ||
    (intent.tokens.length >= 1 && intent.tokens.every((t) => titleLower.includes(t)))
  ) {
    return 20;
  }

  return 0;
}

/**
 * Strictly validates, platform-tags from real URLs, deduplicates, filters by platform & creator identity,
 * and sorts creator discovery results.
 */
export function filterAndRankDiscoveredCreators(params: {
  rawItems: Array<Partial<DiscoveredCreatorRecord> & { sourceUrl?: string }>;
  query: string;
  requestedPlatform: CreatorPlatformFilter;
  minViewsThreshold?: number;
  sortBy?: string;
}): DiscoveredCreatorRecord[] {
  const { rawItems, query, requestedPlatform, minViewsThreshold = 0, sortBy } = params;
  const intent = detectCreatorSearchIntent(query);
  const seenUrls = new Set<string>();
  const validated: Array<{ item: DiscoveredCreatorRecord; matchScore: number }> = [];

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    const verifiedPlatform = classifyAllowedPlatformFromUrl(raw.sourceUrl);
    // HARD RULE: Only YouTube, Instagram, TikTok, and LinkedIn URLs are ever allowed!
    if (!verifiedPlatform || !raw.sourceUrl) continue;

    // HARD RULE: If user picked a specific platform tab (e.g. Instagram), ONLY return that platform!
    if (requestedPlatform !== 'all' && verifiedPlatform !== requestedPlatform) continue;

    const dedupKey = normalizeSocialUrlForDedup(raw.sourceUrl);
    if (seenUrls.has(dedupKey)) continue;
    seenUrls.add(dedupKey);

    const normalizedHandle = (() => {
      const h = String(raw.handle || '').trim();
      if (h) return h.startsWith('@') ? h : `@${h}`;
      return `@${verifiedPlatform}creator`;
    })();

    const platformDisplayLabel =
      verifiedPlatform === 'youtube'
        ? 'YouTube'
        : verifiedPlatform === 'instagram'
          ? 'Instagram'
          : verifiedPlatform === 'tiktok'
            ? 'TikTok'
            : 'LinkedIn';
    const rawTitle = String(raw.topPostTitle || '').trim();
    const resolvedDisplayName = String(raw.displayName || normalizedHandle.replace(/^@/, '')).trim() || 'Creator';
    const cleanTitle =
      !rawTitle || rawTitle.toLowerCase() === 'unverified'
        ? `${resolvedDisplayName} · Official ${platformDisplayLabel} Profile`
        : rawTitle;
    const rawHook = String(raw.hookFormula || '').trim();
    const cleanHook =
      !rawHook || rawHook.toLowerCase() === 'unverified'
        ? `Verified ${platformDisplayLabel} creator profile (${normalizedHandle}).`
        : rawHook;

    const item: DiscoveredCreatorRecord = {
      id: String(raw.id || `disc-${verifiedPlatform}-${i}`),
      handle: normalizedHandle,
      displayName: resolvedDisplayName,
      platform: verifiedPlatform,
      niche: String(raw.niche || query || platformDisplayLabel).trim(),
      followersLabel: String(raw.followersLabel || 'Unverified').trim() || 'Unverified',
      medianViewsLabel: String(raw.medianViewsLabel || 'Unverified').trim() || 'Unverified',
      topPostTitle: cleanTitle,
      topPostViews: String(raw.topPostViews || 'Unverified').trim() || 'Unverified',
      outlierMultiplier: String(raw.outlierMultiplier || 'Verified Link').trim() || 'Verified Link',
      hookFormula: cleanHook,
      sourceUrl: raw.sourceUrl.trim(),
    };

    if (minViewsThreshold > 0 && parseNumericViewsLabel(item.topPostViews) < minViewsThreshold) {
      continue;
    }

    const matchScore = scoreCreatorIdentityMatch(item, intent);
    validated.push({ item, matchScore });
  }

  let filtered = validated;
  if (intent.isHandleOrCreatorLookup) {
    // Strictly prefer actual matches for the searched creator (drop unrelated creators like Ryker Titus)
    const directAuthorMatches = validated.filter((v) => v.matchScore >= 75);
    if (directAuthorMatches.length > 0) {
      filtered = directAuthorMatches;
    } else {
      // Only keep results that at least mention the searched creator; NEVER return unrelated people
      filtered = validated.filter((v) => v.matchScore >= 20);
    }
  }

  filtered.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (sortBy === 'outliers') {
      const aOut = parseFloat(a.item.outlierMultiplier) || 0;
      const bOut = parseFloat(b.item.outlierMultiplier) || 0;
      if (bOut !== aOut) return bOut - aOut;
    }
    return parseNumericViewsLabel(b.item.topPostViews) - parseNumericViewsLabel(a.item.topPostViews);
  });

  return filtered.map((v) => v.item);
}
