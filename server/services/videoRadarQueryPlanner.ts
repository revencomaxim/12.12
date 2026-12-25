import {
  VIDEO_RADAR_FORMAT_BY_ID,
  classifyReelVideoFormat,
  normalizeVideoRadarFormat,
  type ClassifiableReelLike,
  type VideoRadarFormatFilter,
  type VideoRadarFormatId,
} from '../../src/utils/videoRadarFormats.ts';

export const SCRAPECREATORS_SEARCH_MAX_PAGE = 11;

export const CORE_ENGLISH_CREATOR_REGIONS = ['US', 'GB', 'CA', 'AU'] as const;
export const CORE_GERMAN_CREATOR_REGIONS = ['DE', 'AT', 'CH'] as const;
export const CORE_ROMANIAN_CREATOR_REGIONS = ['RO', 'MD'] as const;
export const CORE_SPANISH_CREATOR_REGIONS = ['ES', 'MX', 'AR', 'CO'] as const;
export const CORE_FRENCH_CREATOR_REGIONS = ['FR', 'BE', 'CH', 'CA'] as const;
export const CORE_ITALIAN_CREATOR_REGIONS = ['IT', 'CH'] as const;
export const CORE_PORTUGUESE_CREATOR_REGIONS = ['BR', 'PT'] as const;
export const CORE_RUSSIAN_CREATOR_REGIONS = ['RU', 'KZ', 'BY'] as const;

/**
 * Resolves target creator-market regions from the user's Creator DNA or UI language.
 * Defaults to core English-language creator markets (`US`, `GB`, `CA`, `AU`).
 */
export function getTargetMarketRegionsForLanguage(
  targetLanguage?: string | null
): readonly string[] {
  const norm = String(targetLanguage || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (
    norm === 'de' ||
    norm === 'deu' ||
    norm === 'ger' ||
    norm === 'german' ||
    norm === 'deutsch' ||
    norm.startsWith('de-') ||
    norm.startsWith('de_')
  ) {
    return CORE_GERMAN_CREATOR_REGIONS;
  }
  if (
    norm === 'ro' ||
    norm === 'ron' ||
    norm === 'rum' ||
    norm.includes('romanian') ||
    norm.includes('romana') ||
    norm.startsWith('ro-') ||
    norm.startsWith('ro_')
  ) {
    return CORE_ROMANIAN_CREATOR_REGIONS;
  }
  if (
    norm === 'es' ||
    norm === 'spa' ||
    norm.includes('spanish') ||
    norm.includes('espanol') ||
    norm.startsWith('es-') ||
    norm.startsWith('es_')
  ) {
    return CORE_SPANISH_CREATOR_REGIONS;
  }
  if (
    norm === 'fr' ||
    norm === 'fra' ||
    norm === 'fre' ||
    norm.includes('french') ||
    norm.includes('francais') ||
    norm.startsWith('fr-') ||
    norm.startsWith('fr_')
  ) {
    return CORE_FRENCH_CREATOR_REGIONS;
  }
  if (
    norm === 'it' ||
    norm === 'ita' ||
    norm.includes('italian') ||
    norm.includes('italiano') ||
    norm.startsWith('it-') ||
    norm.startsWith('it_')
  ) {
    return CORE_ITALIAN_CREATOR_REGIONS;
  }
  if (
    norm === 'pt' ||
    norm === 'por' ||
    norm.includes('portuguese') ||
    norm.includes('portugues') ||
    norm.startsWith('pt-') ||
    norm.startsWith('pt_')
  ) {
    return CORE_PORTUGUESE_CREATOR_REGIONS;
  }
  if (
    norm === 'ru' ||
    norm === 'rus' ||
    norm.includes('russian') ||
    norm.includes('русск') ||
    norm.startsWith('ru-') ||
    norm.startsWith('ru_')
  ) {
    return CORE_RUSSIAN_CREATOR_REGIONS;
  }
  return CORE_ENGLISH_CREATOR_REGIONS;
}

/**
 * Normalizes upstream Instagram Reels search queries cleanly.
 * Note: Google negative operators (`-meme`, `-bollywood`, etc.) are rejected by Instagram search
 * and waste ScrapeCreators credits with 0 usable results. Spam/off-topic filtering runs post-fetch.
 */
export function appendUpstreamNegativeExclusions(
  rawQuery: string,
  _opts?: { selectedFormat?: VideoRadarFormatFilter }
): string {
  const cleaned = String(rawQuery || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\s+-(?:meme|memes|funny|prank|comedy|bollywood|cricket|status|whatsapp)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CreatorDnaRadarInput {
  primaryNiche?: string | null;
  secondaryNiches?: string[] | null;
  subNiches?: string[] | null;
  occupationsSkills?: string[] | null;
  businessModels?: string[] | null;
  coreOffers?: string[] | null;
  brandVoices?: string[] | null;
  toneOfVoice?: string | null;
  visualVibe?: string | null;
  gearFormat?: string | null;
  creatorPersona?: 'any' | 'female' | 'male' | 'couple' | 'faceless' | string | null;
  targetAudience?: string | null;
  primaryGrowthObjective?: string | null;
  interestTags?: string[] | null;
  contentPillars?: string[] | null;
  positioningStatement?: string | null;
}

export interface NormalizedCreatorDnaSignals {
  primaryNiche: string;
  secondaryNiches: string[];
  subNiches: string[];
  occupationsSkills: string[];
  businessModels: string[];
  coreOffers: string[];
  brandVoices: string[];
  filmingStyle: string[];
  creatorPersona?: 'any' | 'female' | 'male' | 'couple' | 'faceless';
  targetAudience: string;
  growthObjective: string;
  interestTags: string[];
  contentPillars: string[];
  primaryNicheTokens: string[];
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'into',
  'about',
  'more',
  'over',
  'want',
  'help',
  'who',
  'are',
  'how',
  'you',
  'our',
  'they',
  'their',
  'content',
  'creator',
  'creators',
  'video',
  'videos',
  'reel',
  'reels',
  'instagram',
  'social',
  'media',
  'story',
  'stories',
  'storytime',
  'storytelling',
  'ai',
  'tips',
  'tricks',
  'hook',
  'hooks',
  'viral',
  'guide',
  'day',
  'life',
  'work',
  'make',
  'making',
  'build',
  'building',
  'short',
  'shorts',
  'post',
  'posts',
  'learn',
  'thing',
  'things',
  'best',
  'good',
  'great',
  'ways',
  'step',
  'steps',
  'people',
  'time',
  'real',
  'true',
  'creative',
  'online',
  'digital',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeWord(text: string, phrase: string): boolean {
  const cleaned = String(phrase || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;
  const escaped = escapeRegex(cleaned).replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(String(text || ''));
}

function cleanPhrase(raw: unknown, maxWords = 4): string {
  const cleaned = String(raw || '')
    .replace(/[_/|+&,:;—–-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').filter(Boolean);
  return words.slice(0, maxWords).join(' ');
}

function cleanStringList(raw: unknown, maxItems = 10, maxWords = 4): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const val = cleanPhrase(item, maxWords);
    const key = val.toLowerCase();
    if (val.length >= 2 && !seen.has(key)) {
      seen.add(key);
      out.push(val);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function tokenizeMeaningful(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function splitDelimitedTerms(raw: unknown, maxItems = 6): string[] {
  if (typeof raw !== 'string') return [];
  return cleanStringList(
    raw
      .split(/[,;&|/•\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2),
    maxItems,
    3
  );
}

/**
 * Extracts and normalizes ALL real Creator DNA fields (from `CreatorProfile`, `aiContext`,
 * `user_radar_profiles`, or request payload hints) so VideoRadar "For You" never collapses
 * into a single narrow keyword.
 */
export function extractFullCreatorDnaSignals(
  input: CreatorDnaRadarInput | Record<string, unknown> | null | undefined
): NormalizedCreatorDnaSignals {
  const rec = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const aiCtx =
    rec.aiContext && typeof rec.aiContext === 'object'
      ? (rec.aiContext as Record<string, unknown>)
      : {};

  const primaryNiche =
    cleanPhrase(
      rec.primaryNiche || rec.niche || rec.nicheLabel || aiCtx.nicheLabel || '',
      4
    ) || 'Creator Storytelling';

  const secondaryNiches = cleanStringList(
    [
      ...(Array.isArray(rec.secondaryNiches) ? rec.secondaryNiches : []),
      ...(Array.isArray(rec.niches) ? rec.niches : []),
      ...(Array.isArray(aiCtx.selectedNiches) ? aiCtx.selectedNiches : []),
    ],
    8,
    3
  ).filter((item) => item.toLowerCase() !== primaryNiche.toLowerCase());

  const subNiches = cleanStringList(
    [
      ...(Array.isArray(rec.subNiches) ? rec.subNiches : []),
      ...(Array.isArray(rec.customNiches) ? rec.customNiches : []),
      ...(Array.isArray(aiCtx.customNiches) ? aiCtx.customNiches : []),
    ],
    8,
    3
  );

  const occupationsSkills = cleanStringList(
    [
      ...(Array.isArray(rec.occupationsSkills) ? rec.occupationsSkills : []),
      ...(Array.isArray(aiCtx.occupationsSkills) ? aiCtx.occupationsSkills : []),
    ],
    8,
    3
  );

  const businessModels = cleanStringList(
    [
      ...(Array.isArray(rec.businessModels) ? rec.businessModels : []),
      ...(typeof rec.businessType === 'string' ? [rec.businessType] : []),
      ...(Array.isArray(aiCtx.businessModels) ? aiCtx.businessModels : []),
    ],
    6,
    3
  );

  const coreOffers = cleanStringList(
    [
      ...(Array.isArray(rec.coreOffers) ? rec.coreOffers : []),
      ...(typeof rec.coreOffer === 'string' ? splitDelimitedTerms(rec.coreOffer, 3) : []),
      ...(typeof aiCtx.coreOffer === 'string' ? splitDelimitedTerms(aiCtx.coreOffer, 3) : []),
    ],
    5,
    3
  );

  const brandVoices = cleanStringList(
    [
      ...(Array.isArray(rec.brandVoices) ? rec.brandVoices : []),
      ...(typeof rec.toneOfVoice === 'string' ? splitDelimitedTerms(rec.toneOfVoice, 3) : []),
      ...(typeof rec.brandVoiceStyle === 'string' ? splitDelimitedTerms(rec.brandVoiceStyle, 3) : []),
      ...(Array.isArray(aiCtx.brandVoices) ? aiCtx.brandVoices : []),
    ],
    6,
    3
  );

  const filmingStyle = cleanStringList(
    [
      ...(typeof rec.visualVibe === 'string' ? splitDelimitedTerms(rec.visualVibe, 4) : []),
      ...(typeof rec.gearFormat === 'string' ? splitDelimitedTerms(rec.gearFormat, 4) : []),
      ...(typeof aiCtx.visualFramingGuidance === 'string'
        ? splitDelimitedTerms(aiCtx.visualFramingGuidance, 3)
        : []),
    ],
    6,
    3
  );

  const targetAudience = cleanPhrase(rec.targetAudience || aiCtx.targetAudience || '', 4);
  const growthObjective = cleanPhrase(
    rec.primaryGrowthObjective || aiCtx.primaryGrowthObjective || '',
    4
  );

  const interestTags = cleanStringList(
    [
      ...(Array.isArray(rec.interestTags) ? rec.interestTags : []),
      ...(Array.isArray(rec.interest_tags) ? rec.interest_tags : []),
    ],
    10,
    3
  );

  const contentPillars = cleanStringList(
    [
      ...(Array.isArray(rec.contentPillars) ? rec.contentPillars : []),
      ...(Array.isArray(aiCtx.contentPillars) ? aiCtx.contentPillars : []),
    ],
    8,
    3
  );

  const primaryNicheTokens = Array.from(
    new Set([
      ...tokenizeMeaningful(primaryNiche),
      ...secondaryNiches.slice(0, 2).flatMap((n) => tokenizeMeaningful(n)),
    ])
  );

  return {
    primaryNiche,
    secondaryNiches,
    subNiches,
    occupationsSkills,
    businessModels,
    coreOffers,
    brandVoices,
    filmingStyle,
    targetAudience,
    growthObjective,
    interestTags,
    contentPillars,
    primaryNicheTokens,
  };
}

function deterministicHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rotateArray<T>(items: T[], offset: number): T[] {
  if (items.length <= 1) return [...items];
  const n = ((offset % items.length) + items.length) % items.length;
  return [...items.slice(n), ...items.slice(0, n)];
}

/**
 * Ensures search query strings stay concise (2–4 words) for optimal Instagram Reels search recall.
 */
function toConciseQuery(raw: string): string {
  const cleaned = cleanPhrase(raw, 4);
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length > 4) return words.slice(0, 4).join(' ');
  return cleaned;
}

export interface ForYouQueryMatrixResult {
  queries: string[];
  formatModifiersApplied: boolean;
  dnaDimensionsUsed: string[];
}

/**
 * Builds a rotating Multi-Angle Query Matrix (10–18 varied 2–4 word search queries)
 * drawing from ALL Creator DNA fields and intentionally mixing format angles
 * (talking head, storytelling, tutorials, workflow, behind-the-scenes, hooks, business)
 * so "For You" never collapses into monotone single-style B-roll.
 */
export function buildForYouQueryMatrix(params: {
  dna: NormalizedCreatorDnaSignals;
  selectedFormat?: VideoRadarFormatFilter;
  usedQueries?: Iterable<string>;
  seed?: string;
}): ForYouQueryMatrixResult {
  const { dna } = params;
  const selectedFormat = normalizeVideoRadarFormat(params.selectedFormat);
  const usedSet = new Set(
    Array.from(params.usedQueries || [])
      .map((q) => String(q || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const primaryCore = dna.primaryNiche.split(' ').slice(0, 2).join(' ') || dna.primaryNiche;
  const candidates: string[] = [];
  const dnaDimensionsUsed = new Set<string>(['primaryNiche']);

  const pushQuery = (q: string) => {
    const concise = toConciseQuery(q);
    if (concise.length < 3) return;
    if (!candidates.some((c) => c.toLowerCase() === concise.toLowerCase())) {
      candidates.push(concise);
    }
  };

  // Format-steered lead queries when a specific Video Format Filter is active
  if (selectedFormat !== 'all') {
    const fmtMeta = VIDEO_RADAR_FORMAT_BY_ID[selectedFormat];
    const anchors = [
      primaryCore,
      dna.secondaryNiches[0] || '',
      dna.occupationsSkills[0] || '',
      dna.interestTags[0] || '',
      dna.subNiches[0] || '',
    ].filter(Boolean);

    for (let i = 0; i < fmtMeta.queryModifiers.length; i += 1) {
      const mod = fmtMeta.queryModifiers[i];
      const anchor = anchors[i % anchors.length] || primaryCore;
      pushQuery(`${anchor} ${mod}`);
      pushQuery(mod);
    }
    // Also add broader format-native hooks paired with DNA voice/occupation
    for (const mod of fmtMeta.queryModifiers.slice(0, 3)) {
      pushQuery(`${primaryCore} ${mod}`);
    }
  }

  // 1. Primary niche across diverse natural caption angles (anti-monotone B-roll diversity!)
  const diverseFormatAngles = [
    'how it started',
    'heres why',
    'workflow breakdown',
    'behind the scenes',
    'mistakes to avoid',
    'day in my life',
    'unpopular opinion',
    'creative process',
  ];
  pushQuery(dna.primaryNiche);
  for (const angle of diverseFormatAngles) {
    pushQuery(`${primaryCore} ${angle}`);
  }

  // 2. Secondary niches & sub-niches
  for (const sec of dna.secondaryNiches.slice(0, 4)) {
    dnaDimensionsUsed.add('secondaryNiches');
    pushQuery(`${sec} storytelling`);
    pushQuery(`${sec} breakdown`);
  }
  for (const sub of dna.subNiches.slice(0, 4)) {
    dnaDimensionsUsed.add('subNiches');
    pushQuery(`${sub} tips`);
  }

  // 3. Occupations / skills / archetypes
  for (const role of dna.occupationsSkills.slice(0, 4)) {
    dnaDimensionsUsed.add('occupationsSkills');
    pushQuery(`${role} day in life`);
    pushQuery(`${role} workflow`);
  }

  // 4. Business models & core offers
  for (const biz of dna.businessModels.slice(0, 3)) {
    dnaDimensionsUsed.add('businessModels');
    pushQuery(`${primaryCore} ${biz}`);
    pushQuery(`${biz} client hooks`);
  }
  for (const offer of dna.coreOffers.slice(0, 2)) {
    dnaDimensionsUsed.add('coreOffers');
    pushQuery(`${offer} strategy`);
  }

  // 5. Brand voices / tone
  for (const voice of dna.brandVoices.slice(0, 3)) {
    dnaDimensionsUsed.add('brandVoices');
    pushQuery(`${voice} ${primaryCore}`);
    pushQuery(`${voice} storytelling`);
  }

  // 6. Filming style / gear
  for (const gear of dna.filmingStyle.slice(0, 3)) {
    dnaDimensionsUsed.add('filmingStyle');
    pushQuery(`${gear} setup`);
    pushQuery(`${gear} breakdown`);
  }

  // 7. Target audience & growth objective
  if (dna.targetAudience) {
    dnaDimensionsUsed.add('targetAudience');
    pushQuery(`${primaryCore} for ${dna.targetAudience}`);
  }
  if (dna.growthObjective) {
    dnaDimensionsUsed.add('growthObjective');
    pushQuery(`${primaryCore} ${dna.growthObjective}`);
  }

  // 8. Interest tags & content pillars
  for (const tag of dna.interestTags.slice(0, 5)) {
    dnaDimensionsUsed.add('interestTags');
    pushQuery(`${tag} tutorial`);
  }
  for (const pillar of dna.contentPillars.slice(0, 4)) {
    dnaDimensionsUsed.add('contentPillars');
    pushQuery(`${pillar} reel`);
  }

  // Deterministic rotation so repeated refreshes explore fresh angles while prioritizing unused queries
  const seedNum = deterministicHash(`${params.seed || dna.primaryNiche}:${selectedFormat}`);
  const rotated =
    selectedFormat !== 'all'
      ? [...candidates.slice(0, 5), ...rotateArray(candidates.slice(5), seedNum)]
      : rotateArray(candidates, seedNum);

  const unusedFirst = [
    ...rotated.filter((q) => !usedSet.has(q.toLowerCase())),
    ...rotated.filter((q) => usedSet.has(q.toLowerCase())),
  ];

  return {
    queries: unusedFirst.slice(0, 18),
    formatModifiersApplied: selectedFormat !== 'all',
    dnaDimensionsUsed: Array.from(dnaDimensionsUsed),
  };
}

/**
 * Clamps ScrapeCreators `/v2/instagram/reels/search` page strictly to `1..11`
 * and rotates to the next unused matrix query when a query has gone deep enough
 * or starts returning mostly duplicate reels.
 */
export function pickNextMatrixQueryAndPage(params: {
  matrix: string[];
  queryCursors?: Record<string, string> | null;
  usedQueries?: Iterable<string>;
  requestedPage?: number;
  maxPagesPerQuery?: number;
  lastDuplicateRatio?: number;
}): { query: string; page: number; rotatedToFreshQuery: boolean; v2PageKey: string } {
  const cursors = params.queryCursors || {};
  const usedSet = new Set(
    Array.from(params.usedQueries || [])
      .map((q) => String(q || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const maxPagesPerQuery = Math.max(
    1,
    Math.min(SCRAPECREATORS_SEARCH_MAX_PAGE, params.maxPagesPerQuery ?? 3)
  );
  const dupRatio = Number(params.lastDuplicateRatio || 0);
  const forceRotate = dupRatio >= 0.65;

  const list = params.matrix.length > 0 ? params.matrix : ['viral storytelling'];

  // 1. Prefer an unused query that hasn't hit its useful depth
  for (const candidate of list) {
    const lower = candidate.toLowerCase();
    const v2Key = `v2_page:${lower}`;
    const storedPage = Number.parseInt(String(cursors[v2Key] || '0'), 10);
    const hasProgress = Number.isFinite(storedPage) && storedPage > 0;
    if (!usedSet.has(lower) && !hasProgress) {
      return {
        query: candidate,
        page: 1,
        rotatedToFreshQuery: true,
        v2PageKey: v2Key,
      };
    }
  }

  // 2. Otherwise advance any matrix query still below maxPagesPerQuery and <= 11 (unless forceRotate)
  if (!forceRotate) {
    for (const candidate of list) {
      const lower = candidate.toLowerCase();
      const v2Key = `v2_page:${lower}`;
      const storedPage = Number.parseInt(String(cursors[v2Key] || '0'), 10);
      const nextPage = Number.isFinite(storedPage) && storedPage > 0 ? storedPage + 1 : 1;
      if (nextPage <= maxPagesPerQuery && nextPage <= SCRAPECREATORS_SEARCH_MAX_PAGE) {
        return {
          query: candidate,
          page: nextPage,
          rotatedToFreshQuery: nextPage === 1,
          v2PageKey: v2Key,
        };
      }
    }
  }

  // 3. Fallback: pick the least-paginated query in the matrix still <= 11
  let bestCandidate = list[0];
  let bestNextPage = SCRAPECREATORS_SEARCH_MAX_PAGE + 1;
  for (const candidate of list) {
    const v2Key = `v2_page:${candidate.toLowerCase()}`;
    const storedPage = Number.parseInt(String(cursors[v2Key] || '0'), 10);
    const nextPage = Number.isFinite(storedPage) && storedPage > 0 ? storedPage + 1 : 1;
    if (nextPage < bestNextPage) {
      bestNextPage = nextPage;
      bestCandidate = candidate;
    }
  }

  const clampedPage = Math.max(
    1,
    Math.min(
      SCRAPECREATORS_SEARCH_MAX_PAGE,
      bestNextPage <= SCRAPECREATORS_SEARCH_MAX_PAGE
        ? bestNextPage
        : Math.max(1, Math.min(SCRAPECREATORS_SEARCH_MAX_PAGE, Math.round(params.requestedPage || 1)))
    )
  );

  return {
    query: bestCandidate,
    page: clampedPage,
    rotatedToFreshQuery: clampedPage === 1,
    v2PageKey: `v2_page:${bestCandidate.toLowerCase()}`,
  };
}

export interface DiscoverIndustryCluster {
  id: string;
  label: string;
  overlapKeywords: readonly string[];
  queries: readonly string[];
}

/**
 * 14 diverse cross-niche viral format hunting clusters for the Discover feed.
 * Intentionally decoupled from any single creator niche so users discover
 * breakout hooks, pacing, and formats from outside their own bubble.
 */
export const CROSS_NICHE_DISCOVER_BANK: readonly DiscoverIndustryCluster[] = [
  {
    id: 'psychology',
    label: 'Psychology & Human Behavior',
    overlapKeywords: ['psychology', 'therapy', 'mental', 'mindset', 'behavior', 'neuroscience'],
    queries: ['psychology trick explained', 'human behavior fact', 'body language breakdown', 'cognitive bias story'],
  },
  {
    id: 'entrepreneurship',
    label: 'Entrepreneurship & Startups',
    overlapKeywords: ['entrepreneur', 'startup', 'saas', 'founder', 'ecommerce', 'agency', 'business'],
    queries: ['founder storytime', 'business case study', 'how they built', 'startup lesson explained'],
  },
  {
    id: 'design',
    label: 'Product & Graphic Design',
    overlapKeywords: ['design', 'ui', 'ux', 'branding', 'typography', 'graphic', 'logo'],
    queries: ['logo redesign breakdown', 'clever product design', 'packaging design genius', 'brand makeover'],
  },
  {
    id: 'architecture',
    label: 'Architecture & Interior Spaces',
    overlapKeywords: ['architecture', 'interior', 'real estate', 'home', 'building', 'apartment'],
    queries: ['tiny apartment tour', 'brilliant architecture explained', 'room makeover before after', 'japanese architecture detail'],
  },
  {
    id: 'cooking',
    label: 'Cooking & Culinary Craft',
    overlapKeywords: ['cooking', 'chef', 'recipe', 'food', 'baking', 'culinary', 'restaurant'],
    queries: ['chef secret technique', '5 minute recipe', 'street food story', 'michelin chef explains'],
  },
  {
    id: 'tech_gadgets',
    label: 'Tech & Everyday Engineering',
    overlapKeywords: ['tech', 'gadget', 'coding', 'software', 'ai', 'engineering', 'hardware', 'developer'],
    queries: ['underrated tech gadget', 'how it works engineering', 'desk setup transformation', 'clever invention explained'],
  },
  {
    id: 'fitness_sports',
    label: 'Fitness & Sports Science',
    overlapKeywords: ['fitness', 'gym', 'workout', 'running', 'sports', 'athlete', 'training', 'bodybuilding'],
    queries: ['athlete mindset story', 'workout myth debunked', 'running transformation', 'sports science breakdown'],
  },
  {
    id: 'personal_finance',
    label: 'Personal Finance & Economics',
    overlapKeywords: ['finance', 'investing', 'money', 'wealth', 'crypto', 'stocks', 'real estate', 'economics'],
    queries: ['money habit explained', 'economics behind everyday', 'rich vs broke mindset', 'negotiation psychology'],
  },
  {
    id: 'visual_essays',
    label: 'Visual Essays & Brand Storytelling',
    overlapKeywords: ['essay', 'editorial', 'brand story', 'narrative', 'journalism', 'writing'],
    queries: ['brand story breakdown', 'why this design works', 'hidden detail explained', 'how great stories hook'],
  },
  {
    id: 'productivity',
    label: 'Personal Craft & Deep Mastery',
    overlapKeywords: ['productivity', 'notion', 'habits', 'focus', 'study', 'time management', 'mastery'],
    queries: ['deep work routine', 'focus habit science', 'creative studio reset', 'mastery habit explained'],
  },
  {
    id: 'travel_adventure',
    label: 'Travel & Adventure Storytelling',
    overlapKeywords: ['travel', 'adventure', 'expedition', 'outdoor', 'hiking', 'backpacking'],
    queries: ['solo travel story', 'hidden place story', 'adventure journey diary', 'unexpected travel lesson'],
  },
  {
    id: 'founder_essays',
    label: 'Founder Essays & Creative Entrepreneurship',
    overlapKeywords: ['bootstrapped', 'indie', 'solo business', 'consulting', 'freelance', 'creator economy'],
    queries: ['solo founder lessons', 'how I built this', 'creative business story', 'pricing mistake founders make'],
  },
  {
    id: 'mini_docs',
    label: 'Mini-Documentaries & Culture',
    overlapKeywords: ['documentary', 'journalism', 'culture', 'world', 'craftsman'],
    queries: ['how it started story', 'craftsman process story', 'hidden world explained', 'how its made craft'],
  },
  {
    id: 'science_history',
    label: 'Science, Space & History',
    overlapKeywords: ['science', 'history', 'physics', 'space', 'biology', 'nature', 'astronomy'],
    queries: ['wild history story', 'physics trick explained', 'space fact mindblowing', 'ancient engineering mystery'],
  },
  {
    id: 'music_sound',
    label: 'Music Production & Sound Craft',
    overlapKeywords: ['music', 'songwriting', 'producer', 'guitar', 'piano', 'audio', 'sound design'],
    queries: ['song breakdown genius', 'how hit song made', 'sound design transformation', 'studio session breakdown'],
  },
] as const;

export const ADJACENT_CREATIVE_OUTLIER_QUERIES: readonly string[] = [
  'heres why storytelling works',
  'creative direction process',
  'viral editing pacing',
  'how its shot breakdown',
  'before and after creative',
];

function clusterOverlapsDna(
  cluster: DiscoverIndustryCluster,
  dna: NormalizedCreatorDnaSignals
): boolean {
  const dnaText = [
    dna.primaryNiche,
    ...dna.secondaryNiches,
    ...dna.subNiches,
    ...dna.occupationsSkills,
  ]
    .join(' ')
    .toLowerCase();

  for (const kw of cluster.overlapKeywords) {
    const cleanKw = kw.toLowerCase();
    if (STOP_WORDS.has(cleanKw)) continue;
    if (containsWholeWord(dnaText, cleanKw)) {
      return true;
    }
  }
  for (const tok of dna.primaryNicheTokens) {
    if (tok.length < 4 || STOP_WORDS.has(tok)) continue;
    if (
      containsWholeWord(cluster.id.replace(/_/g, ' '), tok) ||
      containsWholeWord(cluster.label, tok) ||
      cluster.overlapKeywords.some((k) => {
        const cleanK = k.toLowerCase();
        return !STOP_WORDS.has(cleanK) && (containsWholeWord(cleanK, tok) || cleanK === tok);
      })
    ) {
      return true;
    }
  }
  return false;
}

export interface DiscoverQueryPlanResult {
  queries: string[];
  crossNicheQueries: string[];
  adjacentQueries: string[];
  excludedClusterIds: string[];
  includedClusterIds: string[];
}

/**
 * Generates a cross-niche Discover query plan targeting ~90% outside the user's Creator DNA
 * and ~10% loosely adjacent creative/storytelling outliers, optionally steered by the active Format Filter.
 */
export function buildDiscoverQueryPlan(params: {
  dna: NormalizedCreatorDnaSignals;
  selectedFormat?: VideoRadarFormatFilter;
  usedQueries?: Iterable<string>;
  seed?: string;
}): DiscoverQueryPlanResult {
  const { dna } = params;
  const selectedFormat = normalizeVideoRadarFormat(params.selectedFormat);
  const usedSet = new Set(
    Array.from(params.usedQueries || [])
      .map((q) => String(q || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const excludedClusterIds: string[] = [];
  const includedClusters: DiscoverIndustryCluster[] = [];

  for (const cluster of CROSS_NICHE_DISCOVER_BANK) {
    if (clusterOverlapsDna(cluster, dna)) {
      excludedClusterIds.push(cluster.id);
    } else {
      includedClusters.push(cluster);
    }
  }

  // Guarantee a broad cross-niche pool even if a creator listed many niches
  const effectiveClusters =
    includedClusters.length >= 6 ? includedClusters : [...CROSS_NICHE_DISCOVER_BANK];

  const seedNum = deterministicHash(`${params.seed || 'discover'}:${dna.primaryNiche}:${selectedFormat}`);
  const rotatedClusters = rotateArray(effectiveClusters, seedNum);

  const fmtModifiers =
    selectedFormat !== 'all' ? VIDEO_RADAR_FORMAT_BY_ID[selectedFormat].queryModifiers : [];

  const crossNicheQueries: string[] = [];
  for (let i = 0; i < rotatedClusters.length; i += 1) {
    const cluster = rotatedClusters[i];
    const baseQuery = cluster.queries[(seedNum + i) % cluster.queries.length];
    if (selectedFormat !== 'all' && fmtModifiers.length > 0) {
      const mod = fmtModifiers[i % fmtModifiers.length];
      // Alternate pure natural caption format queries (high recall) with 1-word niche + caption phrase
      if (i % 3 === 0) {
        crossNicheQueries.push(toConciseQuery(mod));
      } else {
        const singleWordAnchor =
          (cluster.overlapKeywords.find((kw) => !kw.includes(' ') && !STOP_WORDS.has(kw.toLowerCase())) ||
            cluster.label.split(' ')[0] ||
            '').trim();
        crossNicheQueries.push(
          toConciseQuery(singleWordAnchor ? `${singleWordAnchor} ${mod}` : mod)
        );
      }
    } else {
      crossNicheQueries.push(toConciseQuery(baseQuery));
    }
  }

  const adjacentQueries = rotateArray([...ADJACENT_CREATIVE_OUTLIER_QUERIES], seedNum)
    .slice(0, 2)
    .map((q) =>
      selectedFormat !== 'all' && fmtModifiers.length > 0
        ? toConciseQuery(fmtModifiers[1] || fmtModifiers[0])
        : toConciseQuery(q)
    );

  // Interleave ~90% cross-niche (9 slots) + ~10% adjacent (1 slot)
  const orderedCross = [
    ...crossNicheQueries.filter((q) => !usedSet.has(q.toLowerCase())),
    ...crossNicheQueries.filter((q) => usedSet.has(q.toLowerCase())),
  ];

  const interleaved: string[] = [];
  let adjIdx = 0;
  for (let i = 0; i < orderedCross.length; i += 1) {
    interleaved.push(orderedCross[i]);
    if ((i + 1) % 9 === 0 && adjIdx < adjacentQueries.length) {
      interleaved.push(adjacentQueries[adjIdx]);
      adjIdx += 1;
    }
  }
  if (interleaved.length < 10 && adjacentQueries[0]) {
    interleaved.push(adjacentQueries[0]);
  }

  const uniqueQueries = Array.from(new Set(interleaved.filter(Boolean)));

  return {
    queries: uniqueQueries,
    crossNicheQueries: orderedCross,
    adjacentQueries,
    excludedClusterIds,
    includedClusterIds: rotatedClusters.map((c) => c.id),
  };
}

export interface DiscoverRankableReel extends ClassifiableReelLike {
  shortcode: string;
  id?: string | null;
  permalink?: string | null;
  creator_handle?: string | null;
  niche_tags?: string[] | null;
  views?: number | null;
  outlier_score?: number | null;
  engagement_rate?: number | null;
}

const DOMAIN_DNA_CLUSTERS: ReadonlyArray<{
  dnaTriggers: readonly string[];
  reelIndicators: readonly string[];
}> = [
  {
    dnaTriggers: [
      'cinematic',
      'filmmaking',
      'filmmaker',
      'cinematography',
      'videography',
      'videographer',
      'b-roll',
      'broll',
      'color grading',
      'camera',
    ],
    reelIndicators: [
      'cinematic b-roll',
      'cinematic broll',
      'b-roll',
      'broll',
      'filmmaking',
      'filmmaker',
      'cinematography',
      'videography',
      'videographer',
      'color grading',
      'color grade',
      'davinci resolve',
      'sony fx3',
      'camera movement',
      'camera gear',
      'lighting setup',
      'anamorphic',
      'gimbal',
      'cinematic',
    ],
  },
];

/**
 * Detects whether a reel belongs to the user's primary Creator DNA niche so Discover can
 * enforce ~90% outside-DNA / ~10% adjacent composition (including old DB reels).
 */
export function isReelInCreatorPrimaryDna(
  reel: DiscoverRankableReel,
  dna: NormalizedCreatorDnaSignals
): boolean {
  const primarySlug = dna.primaryNiche.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const primarySpecificTokens = dna.primaryNicheTokens.filter(
    (tok) => tok.length >= 4 && !STOP_WORDS.has(tok)
  );
  const reelNiche = String(reel.niche_key || '').trim().toLowerCase();
  const reelNicheTags = Array.isArray(reel.niche_tags)
    ? reel.niche_tags.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    : [];

  if (
    primarySlug &&
    primarySlug !== 'creator_storytelling' &&
    primarySpecificTokens.length > 0
  ) {
    const primarySpaced = primarySlug.replace(/_/g, ' ');
    if (
      reelNiche &&
      (reelNiche === primarySlug ||
        containsWholeWord(reelNiche.replace(/_/g, ' '), primarySpaced))
    ) {
      return true;
    }
    for (const tag of reelNicheTags) {
      if (tag === 'discover_cross_niche') continue;
      if (tag === primarySlug || containsWholeWord(tag.replace(/_/g, ' '), primarySpaced)) {
        return true;
      }
      if (
        primarySpecificTokens.some(
          (tok) => tag === tok || containsWholeWord(tag.replace(/_/g, ' '), tok)
        )
      ) {
        return true;
      }
    }
  }

  const haystack = [
    reel.title || '',
    reel.caption || '',
    ...reelNicheTags.filter((t) => t !== 'discover_cross_niche').map((t) => t.replace(/_/g, ' ')),
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
  ].join(' ');

  if (primarySpecificTokens.length === 0) return false;

  // Domain-cluster guard: if Creator DNA belongs to a specific craft domain (e.g., Cinematic Filmmaking),
  // catch single-phrase craft reels like "Cinematic B-Roll" or "Filmmaking lighting" reliably.
  const dnaText = [dna.primaryNiche, ...dna.secondaryNiches, ...dna.subNiches].join(' ');
  for (const cluster of DOMAIN_DNA_CLUSTERS) {
    const dnaMatchesCluster = cluster.dnaTriggers.some((trig) =>
      containsWholeWord(dnaText, trig)
    );
    if (dnaMatchesCluster) {
      const reelHitsCluster = cluster.reelIndicators.some((ind) =>
        containsWholeWord(haystack, ind)
      );
      if (reelHitsCluster) {
        return true;
      }
    }
  }

  let tokenHits = 0;
  for (const tok of primarySpecificTokens) {
    if (containsWholeWord(haystack, tok)) {
      tokenHits += 1;
    }
  }
  // Require at least 2 niche-specific DNA token hits (or 1 exact full-phrase match) using whole-word boundaries
  if (
    dna.primaryNiche.length >= 5 &&
    primarySpecificTokens.length >= 1 &&
    containsWholeWord(haystack, dna.primaryNiche)
  ) {
    return true;
  }
  return tokenHits >= 2;
}

/**
 * Composes the Discover feed with ~90% cross-niche viral outliers (outside Creator DNA)
 * and ~10% serendipitous adjacent outliers, prioritizing outlier performance, varied formats,
 * creator diversity, and unseen reels.
 */
export function composeDiscoverFeedOrder<T extends DiscoverRankableReel>(params: {
  reels: T[];
  dna: NormalizedCreatorDnaSignals;
  selectedFormat?: VideoRadarFormatFilter;
  seenShortcodes?: Set<string>;
  excludeCanonicalIds?: Set<string>;
  strictNoAdjacentDna?: boolean;
  seed?: string;
}): {
  ordered: T[];
  outsideDnaCount: number;
  adjacentDnaCount: number;
  excludedSeenCount: number;
} {
  const { reels, dna } = params;
  const seen = params.seenShortcodes || new Set<string>();
  const hardExclude = params.excludeCanonicalIds || new Set<string>();
  const seed = params.seed || 'discover';

  const scoreReel = (reel: T): number => {
    const outlier = Number(reel.outlier_score || 0);
    const views = Number(reel.views || 0);
    const eng = Number(reel.engagement_rate || 0);
    const outlierScore = outlier > 0 ? Math.min(80, Math.log10(outlier + 1) * 45) : 0;
    const viewScore = views > 0 ? Math.min(40, Math.log10(views + 1) * 5.5) : 0;
    const engScore = Math.min(18, eng * 1.4);
    const unseenBonus = seen.has(reel.shortcode) ? -25 : 22;
    const jitter = (deterministicHash(`${seed}:${reel.shortcode}`) % 100) / 15;
    return outlierScore + viewScore + engScore + unseenBonus + jitter;
  };

  const outsideDna: T[] = [];
  const insideDna: T[] = [];
  let excludedSeenCount = 0;

  for (const reel of reels) {
    const codeKey = String(reel.shortcode || '').trim().toLowerCase();
    const idKey = String(reel.id || '').trim().toLowerCase();
    if (
      hardExclude.size > 0 &&
      ((codeKey && hardExclude.has(codeKey)) || (idKey && hardExclude.has(idKey)))
    ) {
      excludedSeenCount += 1;
      continue;
    }
    if (isReelInCreatorPrimaryDna(reel, dna)) {
      insideDna.push(reel);
    } else {
      outsideDna.push(reel);
    }
  }

  outsideDna.sort((a, b) => scoreReel(b) - scoreReel(a));
  insideDna.sort((a, b) => scoreReel(b) - scoreReel(a));

  // Enforce ~90% outside-DNA / ~10% adjacent cap when sufficient cross-niche reels exist
  const maxAdjacentAllowed = params.strictNoAdjacentDna
    ? 0
    : outsideDna.length >= 9
      ? Math.max(1, Math.round(outsideDna.length / 9))
      : outsideDna.length > 0
        ? Math.max(1, Math.ceil(outsideDna.length * 0.25))
        : insideDna.length;

  const selectedAdjacent = insideDna.slice(0, maxAdjacentAllowed);

  // Interleave with format diversity and creator diversity (9 outside-DNA per 1 adjacent)
  const ordered: T[] = [];
  const remainingOutside = [...outsideDna];
  const remainingAdjacent = [...selectedAdjacent];
  let lastFormat: VideoRadarFormatId | null = null;
  let lastCreator = '';

  const pickBestDiverse = (pool: T[]): T | null => {
    if (pool.length === 0) return null;
    // Search top 8 candidates for one that differs in format and creator from the previous card
    const windowSize = Math.min(8, pool.length);
    for (let i = 0; i < windowSize; i += 1) {
      const cand = pool[i];
      const rawFmt = classifyReelVideoFormat(cand).primaryFormat;
      const fmt: VideoRadarFormatId | null = rawFmt === 'unclassified' ? null : rawFmt;
      const creator = String(cand.creator_handle || '').toLowerCase();
      if ((fmt === null || fmt !== lastFormat) && (!creator || creator !== lastCreator)) {
        pool.splice(i, 1);
        lastFormat = fmt;
        lastCreator = creator;
        return cand;
      }
    }
    const picked = pool.shift()!;
    const pickedFmt = classifyReelVideoFormat(picked).primaryFormat;
    lastFormat = pickedFmt === 'unclassified' ? null : pickedFmt;
    lastCreator = String(picked.creator_handle || '').toLowerCase();
    return picked;
  };

  let outsideCount = 0;
  let adjacentCount = 0;
  while (remainingOutside.length > 0 || remainingAdjacent.length > 0) {
    // Emit up to 9 outside-DNA reels
    for (let slot = 0; slot < 9 && remainingOutside.length > 0; slot += 1) {
      const picked = pickBestDiverse(remainingOutside);
      if (picked) {
        ordered.push(picked);
        outsideCount += 1;
      }
    }
    // Emit 1 adjacent outlier reel
    if (remainingAdjacent.length > 0) {
      const pickedAdj = pickBestDiverse(remainingAdjacent);
      if (pickedAdj) {
        ordered.push(pickedAdj);
        adjacentCount += 1;
      }
    }
  }

  return {
    ordered,
    outsideDnaCount: outsideCount,
    adjacentDnaCount: adjacentCount,
    excludedSeenCount,
  };
}

