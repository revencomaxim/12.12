import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractFullCreatorDnaSignals,
  getTargetMarketRegionsForLanguage,
  type CreatorDnaRadarInput,
  type NormalizedCreatorDnaSignals,
} from '../../../server/services/videoRadarQueryPlanner.ts';
import {
  VIDEO_RADAR_FORMAT_BY_ID,
  normalizeVideoRadarFormat,
  type VideoRadarFormatFilter,
} from '../../utils/videoRadarFormats.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import { splitMultiPillarNiches } from '../../../server/videoRadarTriageService.ts';

import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
} from '../../types/creatorPersonalization.ts';

export type VideoRadarScope = 'my_niche' | 'adjacent_craft';

export function normalizeVideoRadarScope(raw: unknown): VideoRadarScope {
  const val = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (val === 'adjacent_craft' || val === 'adjacent') {
    return 'adjacent_craft';
  }
  return 'my_niche';
}

export interface DnaRadarPlan {
  dnaSignature: string;
  primaryNiche: string;
  /** Distinct niche pillars split on `+`, `|`, `/`, `,`, `&` (e.g. "Filmmaking + Fitness" -> ["Filmmaking", "Fitness"]) */
  nichePillars: string[];
  nicheKey: string;
  nicheClusters: string[];
  adjacentClusters: string[];
  archetypes: string[];
  creatorPersona: CreatorOnCameraPersona;
  targetLanguageCode: string;
  targetLanguageLabel: string;
  marketRegions: string[];
  /** Natural spoken/caption-style multi-angle open-discovery queries (never literal meta-labels or bare 1-word tags) */
  openDiscoveryQueries: string[];
  /** Subtle persona-aligned queries used ONLY in the 65% Tuned scouting track when creatorPersona !== 'any' */
  tunedPersonaQueries?: string[];
  /** Queries designed to discover high-craft DNA-matched creators */
  creatorDiscoveryQueries: string[];
  /** Adjacent high-craft creative storytelling queries (zero meme/prank/comedy-repost) */
  adjacentCraftQueries: string[];
  dnaSignals: NormalizedCreatorDnaSignals;
  builtAt: number;
}

interface CanonicalClusterSpec {
  id: string;
  label: string;
  triggers: readonly string[];
  discoveryQueries: readonly string[];
  creatorQueries: readonly string[];
  adjacentIds: readonly string[];
}

/**
 * Shared normalized niche cluster taxonomy.
 * Multiple users with overlapping Creator DNA map onto the same cluster slugs so they share
 * the background-scouted `global_reels` & `global_creators` pool while keeping completely
 * isolated `user_seen_videos` histories.
 */
export const CANONICAL_NICHE_CLUSTERS: readonly CanonicalClusterSpec[] = [
  {
    id: 'solo-filmmaking',
    label: 'Solo Filmmaking & Camera Craft',
    triggers: [
      'filmmak',
      'videograph',
      'cinematograph',
      'camera',
      'sony fx3',
      'color grad',
      'b-roll',
      'broll',
      'lighting',
      'lens',
      'editing',
      'davinci',
      'premiere',
      'solo filmmaker',
    ],
    discoveryQueries: [
      'cinematography lighting breakdown',
      'filmmaking lighting tips',
      'color grading workflow',
      'videography camera setup',
      'broll tutorial breakdown',
      'camera lighting setup',
      'davinci resolve grading',
      'filmmaker behind the scenes',
    ],
    creatorQueries: ['solo filmmaker', 'cinematographer', 'colorist', 'commercial director'],
    adjacentIds: ['cinematic-storytelling', 'visual-essays', 'sound-music-craft', 'mini-documentary'],
  },
  {
    id: 'cinematic-storytelling',
    label: 'Cinematic Storytelling & Narrative Craft',
    triggers: [
      'storytell',
      'narrative',
      'cinematic',
      'story arc',
      'script',
      'short film',
      'visual story',
      'director',
      'retention',
    ],
    discoveryQueries: [
      'filmmaking storytelling',
      'cinematography breakdown',
      'short film lighting',
      'video editing pacing',
      'camera framing tips',
      'color grading workflow',
    ],
    creatorQueries: ['short film creator', 'visual storyteller', 'film director', 'cinematographer'],
    adjacentIds: ['visual-essays', 'mini-documentary', 'sound-music-craft', 'creator-education'],
  },
  {
    id: 'creator-education',
    label: 'Creator Strategy & Content Education',
    triggers: [
      'creator',
      'content strategy',
      'personal brand',
      'youtube',
      'short form',
      'audience growth',
      'educator',
      'coach',
      'teaching',
      'mentor',
    ],
    discoveryQueries: [
      'content strategy tips',
      'youtube retention breakdown',
      'video scripting tips',
      'creator economy growth',
      'instagram reels strategy',
      'personal brand marketing',
    ],
    creatorQueries: ['content strategist', 'creator educator', 'video strategist', 'personal brand coach'],
    adjacentIds: ['founder-storytelling', 'visual-essays', 'deep-craft-productivity', 'solo-filmmaking'],
  },
  {
    id: 'founder-storytelling',
    label: 'Founder Storytelling & Indie Business',
    triggers: [
      'founder',
      'startup',
      'entrepreneur',
      'agency',
      'saas',
      'ecommerce',
      'bootstrapped',
      'indie',
      'business',
      'freelance',
      'consulting',
    ],
    discoveryQueries: [
      'startup founder lessons',
      'saas growth breakdown',
      'business marketing strategy',
      'indie founder revenue',
      'agency client acquisition',
      'ecommerce brand growth',
    ],
    creatorQueries: ['startup founder', 'creative agency founder', 'indie maker', 'business strategist'],
    adjacentIds: ['creator-education', 'tech-ai-building', 'finance-career', 'deep-craft-productivity'],
  },
  {
    id: 'design-architecture',
    label: 'Design, Branding & Visual Craft',
    triggers: [
      'design',
      'branding',
      'ui',
      'ux',
      'typography',
      'graphic',
      'architecture',
      'interior',
      'product design',
      'studio space',
    ],
    discoveryQueries: [
      'brand identity design',
      'typography graphic design',
      'ui ux product design',
      'logo design process',
      'packaging design breakdown',
      'industrial design craft',
    ],
    creatorQueries: ['brand designer', 'industrial designer', 'graphic designer', 'creative director'],
    adjacentIds: ['visual-essays', 'cinematic-storytelling', 'mini-documentary', 'founder-storytelling'],
  },
  {
    id: 'fitness-performance',
    label: 'Fitness, Training & Athletic Craft',
    triggers: [
      'fitness',
      'gym',
      'workout',
      'training',
      'running',
      'marathon',
      'athlete',
      'strength',
      'hypertrophy',
      'coaching',
      'nutrition',
    ],
    discoveryQueries: [
      'hypertrophy workout',
      'strength training form',
      'gym biomechanics',
      'squat deadlift cues',
      'running form tips',
      'bodybuilding training',
    ],
    creatorQueries: ['strength coach', 'running coach', 'hybrid athlete', 'sports scientist'],
    adjacentIds: ['culinary-craft', 'deep-craft-productivity', 'creator-education', 'mini-documentary'],
  },
  {
    id: 'tech-ai-building',
    label: 'Tech, Software & AI Craft',
    triggers: [
      'software',
      'coding',
      'developer',
      'engineer',
      'tech',
      'gadget',
      'hardware',
      'automation',
      'ai workflow',
      'product',
    ],
    discoveryQueries: [
      'software engineering tips',
      'ai workflow automation',
      'coding app tutorial',
      'developer productivity',
      'indie hacker build',
      'llm engineering',
    ],
    creatorQueries: ['software engineer', 'indie developer', 'tech storyteller', 'product builder'],
    adjacentIds: ['founder-storytelling', 'creator-education', 'solo-filmmaking', 'deep-craft-productivity'],
  },
  {
    id: 'culinary-craft',
    label: 'Culinary Craft & Recipe Storytelling',
    triggers: ['cook', 'chef', 'recipe', 'culinary', 'baking', 'coffee', 'barista', 'restaurant', 'food'],
    discoveryQueries: [
      'chef cooking technique',
      'homemade pasta recipe',
      'culinary knife skills',
      'specialty coffee espresso',
      'restaurant sauce recipe',
      'sourdough baking tips',
    ],
    creatorQueries: ['chef', 'food filmmaker', 'recipe developer', 'specialty coffee'],
    adjacentIds: ['cinematic-storytelling', 'mini-documentary', 'travel-outdoor', 'visual-essays'],
  },
  {
    id: 'finance-career',
    label: 'Personal Finance & Career Strategy',
    triggers: ['finance', 'investing', 'wealth', 'money', 'real estate', 'economics', 'career', 'negotiation'],
    discoveryQueries: [
      'personal finance investing',
      'stock market compounding',
      'career negotiation tips',
      'economics explained',
      'wealth building habits',
      'index fund strategy',
    ],
    creatorQueries: ['finance educator', 'economics storyteller', 'career strategist'],
    adjacentIds: ['founder-storytelling', 'creator-education', 'deep-craft-productivity', 'visual-essays'],
  },
  {
    id: 'travel-outdoor',
    label: 'Travel, Adventure & Documentary Vlogs',
    triggers: ['travel', 'adventure', 'hiking', 'outdoor', 'expedition', 'nomad', 'vanlife', 'nature'],
    discoveryQueries: [
      'solo travel guide',
      'travel filmmaking vlog',
      'vanlife roadtrip',
      'mountain hiking expedition',
      'travel photography tips',
      'backpacking itinerary',
    ],
    creatorQueries: ['travel filmmaker', 'adventure storyteller', 'outdoor photographer'],
    adjacentIds: ['cinematic-storytelling', 'mini-documentary', 'solo-filmmaking', 'culinary-craft'],
  },
  {
    id: 'visual-essays',
    label: 'Visual Essays & Culture Breakdowns',
    triggers: ['visual essay', 'editorial', 'culture', 'psychology', 'writing', 'journalism', 'analysis'],
    discoveryQueries: [
      'video essay breakdown',
      'film analysis storytelling',
      'visual storytelling craft',
      'editing pacing analysis',
      'cinematography breakdown',
      'documentary editing',
    ],
    creatorQueries: ['visual essayist', 'film analyst', 'documentary editor'],
    adjacentIds: ['mini-documentary', 'cinematic-storytelling', 'solo-filmmaking', 'creator-education'],
  },
  {
    id: 'mini-documentary',
    label: 'Mini-Documentaries & Craft Profiles',
    triggers: ['documentary', 'mini doc', 'craftsman', 'maker', 'artisan', 'history', 'profile'],
    discoveryQueries: [
      'mini documentary filmmaking',
      'documentary storytelling tips',
      'short film documentary',
      'cinematography documentary',
      'documentary camera setup',
      'documentary editing',
    ],
    creatorQueries: ['documentary filmmaker', 'mini doc creator', 'cinematographer'],
    adjacentIds: ['visual-essays', 'cinematic-storytelling', 'solo-filmmaking', 'sound-music-craft'],
  },
  {
    id: 'deep-craft-productivity',
    label: 'Deep Work, Systems & Creative Habits',
    triggers: ['productivity', 'habits', 'focus', 'deep work', 'mindset', 'systems', 'routine', 'discipline'],
    discoveryQueries: [
      'deep work system',
      'creator productivity workflow',
      'focus habits routine',
      'solo founder productivity',
      'creative workflow habits',
      'time blocking system',
    ],
    creatorQueries: ['productivity creator', 'systems thinker', 'creative coach'],
    adjacentIds: ['founder-storytelling', 'visual-essays', 'creator-education', 'tech-ai-building'],
  },
  {
    id: 'sound-music-craft',
    label: 'Music Production & Sound Design Craft',
    triggers: ['music', 'sound design', 'audio', 'producer', 'songwriting', 'mixing', 'guitar', 'piano'],
    discoveryQueries: [
      'sound design filmmaking',
      'foley sound design',
      'video audio mixing',
      'cinematic sound design',
      'music production studio',
      'sound effects editing',
    ],
    creatorQueries: ['sound designer', 'music producer', 'audio engineer'],
    adjacentIds: ['cinematic-storytelling', 'solo-filmmaking', 'mini-documentary', 'visual-essays'],
  },
  {
    id: 'lifestyle-personal-care',
    label: 'Lifestyle, Self-Care & Daily Routines',
    triggers: [
      'lifestyle',
      'personal care',
      'self care',
      'self-care',
      'daily routine',
      'morning routine',
      'wellness',
      'healthy habits',
      'evening routine',
      'slow living',
      'day in my life',
      'mindful living',
    ],
    discoveryQueries: [
      'morning routine realistic',
      'self care habits daily',
      'daily wellness routine',
      'personal care essentials',
      'healthy lifestyle habits',
      'realistic evening reset',
    ],
    creatorQueries: ['lifestyle creator', 'wellness routine creator', 'self care vlog'],
    adjacentIds: ['beauty-skincare', 'couple-relationships', 'fitness-performance', 'culinary-craft'],
  },
  {
    id: 'beauty-skincare',
    label: 'Beauty, Skincare & Glow Routines',
    triggers: [
      'beauty',
      'skincare',
      'skin care',
      'makeup',
      'grwm',
      'glow up',
      'haircare',
      'cosmetics',
      'esthetician',
      'dermatology',
      'clean beauty',
    ],
    discoveryQueries: [
      'skincare routine tips',
      'clean beauty essentials',
      'daily glow skincare',
      'everyday makeup routine',
      'haircare routine realistic',
      'skincare habits morning',
    ],
    creatorQueries: ['skincare creator', 'beauty routine creator', 'esthetician tips'],
    adjacentIds: ['lifestyle-personal-care', 'couple-relationships', 'creator-education'],
  },
  {
    id: 'couple-relationships',
    label: 'Couple, Relationships & Everyday Life Together',
    triggers: [
      'couple',
      'couples',
      'relationship',
      'relationships',
      'marriage',
      'husband',
      'wife',
      'partner',
      'date night',
      'love life',
      'healthy relationship',
    ],
    discoveryQueries: [
      'healthy relationship habits',
      'couple morning routine',
      'date night ideas at home',
      'relationship communication tips',
      'married life realistic',
      'couple daily vlog',
    ],
    creatorQueries: ['couple lifestyle creator', 'relationship advice creator', 'married couple vlog'],
    adjacentIds: ['lifestyle-personal-care', 'culinary-craft', 'travel-outdoor'],
  },
  {
    id: 'social-selling-network-marketing',
    label: 'Social Selling, Flexible Income & Personal Brand',
    triggers: [
      'network marketing',
      'social selling',
      'direct sales',
      'mlm',
      'work from home',
      'side income',
      'female entrepreneur',
      'mompreneur',
      'remote income',
      'personal brand lifestyle',
    ],
    discoveryQueries: [
      'social selling tips',
      'work from home routine',
      'building personal brand authentic',
      'lifestyle business day in life',
      'content ideas social selling',
      'flexible remote work lifestyle',
    ],
    creatorQueries: ['social selling mentor', 'work from home lifestyle', 'female entrepreneur vlog'],
    adjacentIds: ['lifestyle-personal-care', 'creator-education', 'beauty-skincare'],
  },
] as const;

const CLUSTER_BY_ID = new Map<string, CanonicalClusterSpec>(
  CANONICAL_NICHE_CLUSTERS.map((c) => [c.id, c])
);

const DEFAULT_ADJACENT_CRAFT_CLUSTERS = [
  'visual-essays',
  'mini-documentary',
  'design-architecture',
  'founder-storytelling',
  'cinematic-storytelling',
] as const;

const LITERAL_META_LABEL_BLOCKLIST = [
  /\btalking\s+head\b/gi,
  /\bb[\s-]?roll\s+format\b/gi,
  /\bsplit[\s-]?screen\s+format\b/gi,
  /\blisticle\s+format\b/gi,
];

const PLAN_CACHE_MAX_ENTRIES = 1_000;
const PLAN_CACHE_TTL_MS = 10 * 60_000;
const planMemoryCache = new Map<string, { plan: DnaRadarPlan; expiresAt: number }>();

export function clearDnaRadarPlanCacheForTests(): void {
  planMemoryCache.clear();
}

export function normalizeLanguageCode(raw?: string | null): { code: string; label: string } {
  const cleanedRaw = String(raw || '').trim();
  const strippedAutoSuffix = cleanedRaw
    .replace(/(?:\s*[·•|/()-]+\s*|\s+)auto(?:-filtered)?$/i, '')
    .trim();
  const norm = (strippedAutoSuffix || cleanedRaw).toLowerCase();
  if (
    !cleanedRaw ||
    cleanedRaw.toLowerCase() === 'auto' ||
    norm === 'auto' ||
    norm === 'all' ||
    norm === 'any' ||
    norm === 'default'
  ) {
    return !cleanedRaw ? { code: 'en', label: 'English' } : { code: 'auto', label: 'Auto' };
  }
  if (norm === 'en' || norm === 'eng' || norm.startsWith('en-') || norm.startsWith('en_') || norm.startsWith('english')) {
    return { code: 'en', label: 'English' };
  }
  if (norm === 'de' || norm === 'deu' || norm === 'ger' || norm.startsWith('de-') || norm.startsWith('de_') || norm.includes('german') || norm.includes('deutsch')) {
    return { code: 'de', label: 'German' };
  }
  if (norm === 'ro' || norm === 'ron' || norm === 'rum' || norm.startsWith('ro-') || norm.startsWith('ro_') || norm.includes('romanian') || norm.includes('română') || norm.includes('romana')) {
    return { code: 'ro', label: 'Romanian' };
  }
  if (norm === 'es' || norm === 'spa' || norm.startsWith('es-') || norm.startsWith('es_') || norm.includes('spanish') || norm.includes('español') || norm.includes('espanol')) {
    return { code: 'es', label: 'Spanish' };
  }
  if (norm === 'fr' || norm === 'fra' || norm === 'fre' || norm.startsWith('fr-') || norm.startsWith('fr_') || norm.includes('french') || norm.includes('français') || norm.includes('francais')) {
    return { code: 'fr', label: 'French' };
  }
  if (norm === 'pt' || norm === 'por' || norm.startsWith('pt-') || norm.startsWith('pt_') || norm.includes('portuguese') || norm.includes('português') || norm.includes('portugues')) {
    return { code: 'pt', label: 'Portuguese' };
  }
  if (norm === 'it' || norm === 'ita' || norm.startsWith('it-') || norm.startsWith('it_') || norm.includes('italian') || norm.includes('italiano')) {
    return { code: 'it', label: 'Italian' };
  }
  if (norm === 'ru' || norm === 'rus' || norm.startsWith('ru-') || norm.startsWith('ru_') || norm.includes('russian') || norm.includes('русск')) {
    return { code: 'ru', label: 'Russian' };
  }
  const cleanCode = norm.replace(/[^a-z]/g, '').slice(0, 2) || 'en';
  const cleanLabel = (strippedAutoSuffix || cleanedRaw || 'English').slice(0, 32) || 'English';
  return { code: cleanCode, label: cleanLabel };
}

function slugifyCluster(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

const BARE_AMBIGUOUS_SINGLE_WORD_SET = new Set([
  'blackmagic',
  'viral',
  'reels',
  'reel',
  'camera',
  'fitness',
  'settings',
  'seo',
  'gym',
  'food',
  'tech',
  'business',
  'travel',
  'cooking',
  'lighting',
  'editing',
  'marketing',
  'sales',
  'saas',
  'startup',
  'cinematography',
  'videography',
  'filmmaker',
  'filmmaking',
  'chef',
  'coach',
  'creator',
  'tips',
  'tutorial',
  'video',
  'content',
  'music',
  'design',
  'fashion',
  'finance',
]);

function sanitizeNaturalQuery(raw: string): string {
  let out = String(raw || '');
  for (const re of LITERAL_META_LABEL_BLOCKLIST) {
    out = out.replace(re, ' ');
  }
  out = out
    .replace(/[_/|+&,:;—–-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = out.split(' ').filter(Boolean);
  return words.slice(0, 5).join(' ');
}

function ensureMultiWordCraftQuery(raw: string, fallbackModifier = 'workflow breakdown'): string {
  const clean = sanitizeNaturalQuery(raw);
  if (!clean) return '';
  const words = clean.split(' ').filter(Boolean);
  if (words.length >= 2) return clean;
  const single = words[0].toLowerCase();
  if (single === 'blackmagic') return 'blackmagic camera grading';
  if (single === 'camera') return 'camera lighting setup';
  if (single === 'fitness' || single === 'gym') return 'strength training form';
  if (single === 'cooking' || single === 'food' || single === 'chef') return 'chef cooking technique';
  if (single === 'saas' || single === 'startup' || single === 'business') return 'b2b saas workflow';
  if (single === 'viral' || single === 'reels' || single === 'settings' || single === 'seo') return '';
  if (BARE_AMBIGUOUS_SINGLE_WORD_SET.has(single) || words.length === 1) {
    return sanitizeNaturalQuery(`${clean} ${fallbackModifier}`);
  }
  return clean;
}

function dedupeStrings(items: Iterable<string>, maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item || '').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function detectArchetypes(dna: NormalizedCreatorDnaSignals): string[] {
  const haystack = [
    dna.primaryNiche,
    ...dna.secondaryNiches,
    ...dna.subNiches,
    ...dna.occupationsSkills,
    ...dna.brandVoices,
    ...dna.filmingStyle,
    ...dna.businessModels,
  ]
    .join(' ')
    .toLowerCase();

  const archetypes: string[] = [];
  if (/(solo\s+film|filmmak|cinematograph|videograph|camera|director|color\s*grad)/.test(haystack)) {
    archetypes.push('solo-filmmaker');
  }
  if (/(storytell|narrative|mini[\s-]?doc|documentary|essay)/.test(haystack)) {
    archetypes.push('storyteller');
  }
  if (/(educat|coach|teach|tutorial|mentor|strategist|guide|explain)/.test(haystack)) {
    archetypes.push('educator');
  }
  if (/(founder|startup|agency|entrepreneur|indie|business|freelanc|consult)/.test(haystack)) {
    archetypes.push('founder-builder');
  }
  if (/(design|brand|architect|creative\s+director|aesthetic)/.test(haystack)) {
    archetypes.push('visual-designer');
  }
  if (/(athlete|fitness|coach|runner|train)/.test(haystack)) {
    archetypes.push('performance-coach');
  }
  if (archetypes.length === 0) {
    archetypes.push('storyteller', 'educator');
  }
  return dedupeStrings(archetypes, 4);
}

/**
 * Deterministic DNA -> Shared Niche Clusters + Multi-Angle Scout Plan.
 * Zero LLM calls. Multiple users in overlapping niches map to the same canonical clusters so
 * they share background-scouted `global_reels` / `global_creators` inventory.
 */
export function buildDnaRadarPlan(params: {
  creatorDna?: CreatorDnaRadarInput | Record<string, unknown> | null;
  primaryNiche?: string | null;
  secondaryNiches?: string[] | null;
  targetAudience?: string | null;
  dnaKeywords?: string[] | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  targetLanguage?: string | null;
  formatFilter?: VideoRadarFormatFilter;
}): DnaRadarPlan {
  const mergedInput: Record<string, unknown> = {
    ...(params.creatorDna && typeof params.creatorDna === 'object' ? params.creatorDna : {}),
  };
  if (params.primaryNiche && !mergedInput.primaryNiche) {
    mergedInput.primaryNiche = params.primaryNiche;
  }
  if (Array.isArray(params.secondaryNiches) && params.secondaryNiches.length > 0) {
    mergedInput.secondaryNiches = [
      ...(Array.isArray(mergedInput.secondaryNiches) ? mergedInput.secondaryNiches : []),
      ...params.secondaryNiches,
    ];
  }
  if (params.targetAudience && !mergedInput.targetAudience) {
    mergedInput.targetAudience = params.targetAudience;
  }
  if (Array.isArray(params.dnaKeywords) && params.dnaKeywords.length > 0) {
    mergedInput.interestTags = [
      ...(Array.isArray(mergedInput.interestTags) ? mergedInput.interestTags : []),
      ...params.dnaKeywords,
    ];
  }

  const creatorPersona = normalizeCreatorOnCameraPersona(
    (params as { creatorPersona?: unknown }).creatorPersona ?? mergedInput.creatorPersona
  );
  const dnaSignals: NormalizedCreatorDnaSignals = {
    ...extractFullCreatorDnaSignals(mergedInput),
    creatorPersona,
  };
  const { code: targetLanguageCode, label: targetLanguageLabel } = normalizeLanguageCode(
    params.targetLanguage
  );
  const marketRegions = [...getTargetMarketRegionsForLanguage(targetLanguageLabel)];
  const archetypes = detectArchetypes(dnaSignals);
  const formatFilter = normalizeVideoRadarFormat(params.formatFilter);

  // Score canonical clusters against full DNA text (primary niche weighted highest)
  const primaryText = dnaSignals.primaryNiche.toLowerCase();
  const fullDnaText = [
    dnaSignals.primaryNiche,
    ...dnaSignals.secondaryNiches,
    ...dnaSignals.subNiches,
    ...dnaSignals.occupationsSkills,
    ...dnaSignals.businessModels,
    ...dnaSignals.coreOffers,
    ...dnaSignals.brandVoices,
    ...dnaSignals.filmingStyle,
    dnaSignals.targetAudience,
    ...dnaSignals.interestTags,
    ...dnaSignals.contentPillars,
  ]
    .join(' ')
    .toLowerCase();

  const clusterScores: Array<{ spec: CanonicalClusterSpec; score: number }> = [];
  for (const spec of CANONICAL_NICHE_CLUSTERS) {
    let score = 0;
    for (const trig of spec.triggers) {
      if (primaryText.includes(trig)) score += 6;
      else if (fullDnaText.includes(trig)) score += 3;
    }
    if (score > 0) {
      clusterScores.push({ spec, score });
    }
  }
  clusterScores.sort((a, b) => b.score - a.score);

  const matchedSpecs = clusterScores.slice(0, 3).map((x) => x.spec);
  const nicheClusters: string[] = matchedSpecs.map((s) => s.id);

  // Also add normalized primary niche slug if distinct and specific (so custom niches never collapse)
  const GENERIC_PLACEHOLDER_SLUGS = new Set([
    'creator-storytelling',
    'custom-niche',
    'my-niche',
    'general',
    'default',
    'all',
    'any',
    'niche',
  ]);
  const primarySlug = slugifyCluster(dnaSignals.primaryNiche);
  if (
    primarySlug &&
    !GENERIC_PLACEHOLDER_SLUGS.has(primarySlug) &&
    primarySlug.length >= 3 &&
    !nicheClusters.includes(primarySlug)
  ) {
    nicheClusters.push(primarySlug);
  }
  if (nicheClusters.length === 0) {
    nicheClusters.push('cinematic-storytelling', 'creator-education');
  }
  const finalNicheClusters = dedupeStrings(nicheClusters, 4);

  // Build high-craft adjacent clusters (excluding the user's primary clusters, strictly zero meme/prank)
  const primarySet = new Set(finalNicheClusters);
  const rawAdjacent: string[] = [];
  for (const spec of matchedSpecs) {
    for (const adjId of spec.adjacentIds) {
      if (!primarySet.has(adjId)) rawAdjacent.push(adjId);
    }
  }
  for (const fallbackAdj of DEFAULT_ADJACENT_CRAFT_CLUSTERS) {
    if (!primarySet.has(fallbackAdj)) rawAdjacent.push(fallbackAdj);
  }
  const adjacentClusters = dedupeStrings(rawAdjacent, 4);

  // Split compound multi-pillar niches ("Filmmaking + Fitness", "B2B SaaS / Sales & GTM")
  // cleanly so EVERY pillar receives dedicated 2-3 word craft queries & creator discovery terms.
  const nichePillars = splitMultiPillarNiches([
    params.primaryNiche,
    dnaSignals.primaryNiche,
    ...(Array.isArray(params.secondaryNiches) ? params.secondaryNiches : []),
    ...dnaSignals.secondaryNiches,
  ]);

  // Build natural multi-angle Open Discovery queries (NEVER literal meta-labels or bare 1-word tags)
  const primaryAnchor = (nichePillars[0] || dnaSignals.primaryNiche)
    .split(/\s+/)
    .slice(0, 2)
    .join(' ')
    .trim();
  const openSeedPool: string[] = [];

  if (formatFilter !== 'all') {
    const fmtMeta = VIDEO_RADAR_FORMAT_BY_ID[formatFilter];
    const anchors = dedupeStrings(
      [
        ...nichePillars.slice(0, 3),
        primaryAnchor,
        dnaSignals.occupationsSkills[0] || '',
        dnaSignals.interestTags[0] || '',
      ],
      4
    );
    for (let i = 0; i < fmtMeta.queryModifiers.length; i += 1) {
      const mod = fmtMeta.queryModifiers[i];
      const anchor = anchors[i % Math.max(1, anchors.length)] || primaryAnchor;
      const combined = ensureMultiWordCraftQuery(`${anchor} ${mod}`);
      if (combined.length >= 4) openSeedPool.push(combined);
    }
  }

  for (const spec of matchedSpecs) {
    for (const q of spec.discoveryQueries) {
      openSeedPool.push(ensureMultiWordCraftQuery(q, 'breakdown'));
    }
  }

  // Choose niche-family-aware natural angles (NEVER append "workflow breakdown"/"setup breakdown" to lifestyle/beauty/couple/social-selling)
  const resolveNaturalAnglesForPillar = (pillarText: string): readonly string[] => {
    const lower = `${pillarText} ${finalNicheClusters.join(' ')}`.toLowerCase();
    if (/(couple|relationship|marriage|date\s*night|partner|husband|wife)/.test(lower)) {
      return ['habits', 'realistic routine', 'advice', 'day in life', 'tips'];
    }
    if (/(beauty|skincare|skin\s*care|makeup|haircare|cosmetic|esthetic)/.test(lower)) {
      return ['routine', 'essentials', 'tips', 'daily habits', 'mistakes to avoid'];
    }
    if (/(lifestyle|personal\s*care|self[\s-]*care|wellness|mindful|slow\s*living)/.test(lower)) {
      return ['daily routine', 'realistic habits', 'essentials', 'tips', 'day in life'];
    }
    if (/(network\s*marketing|social\s*selling|direct\s*sales|work\s*from\s*home|side\s*income)/.test(lower)) {
      return ['tips', 'daily routine', 'authentic storytelling', 'content ideas', 'habits'];
    }
    if (/(fitness|gym|workout|nutrition|pilates|yoga|running|strength|wellness)/.test(lower)) {
      return ['routine', 'form tips', 'mistakes', 'daily habits', 'training'];
    }
    if (/(cooking|recipe|culinary|food|baking|coffee|barista)/.test(lower)) {
      return ['recipe', 'technique', 'easy tips', 'mistakes', 'homemade'];
    }
    if (/(fashion|style|outfit|wardrobe|menswear|streetwear)/.test(lower)) {
      return ['outfit ideas', 'styling tips', 'essentials', 'lookbook', 'wardrobe'];
    }
    return ['tutorial', 'workflow breakdown', 'setup breakdown', 'behind the scenes', 'techniques'];
  };

  const isLifestyleOrPeopleNiche = finalNicheClusters.some((c) =>
    [
      'lifestyle-personal-care',
      'beauty-skincare',
      'couple-relationships',
      'social-selling-network-marketing',
    ].includes(c)
  );

  for (const pillar of nichePillars.slice(0, 4)) {
    const pillarAnchor = pillar.split(/\s+/).slice(0, 3).join(' ').trim();
    if (!pillarAnchor) continue;
    const angles = resolveNaturalAnglesForPillar(pillarAnchor);
    for (const angle of angles.slice(0, nichePillars.length > 1 ? 3 : 5)) {
      openSeedPool.push(ensureMultiWordCraftQuery(`${pillarAnchor} ${angle}`));
    }
  }
  for (const sec of dnaSignals.secondaryNiches.slice(0, 3)) {
    const secAngles = resolveNaturalAnglesForPillar(sec);
    openSeedPool.push(ensureMultiWordCraftQuery(`${sec} ${secAngles[0] || 'tips'}`));
    openSeedPool.push(ensureMultiWordCraftQuery(`${sec} ${secAngles[1] || 'routine'}`));
  }
  for (const pillar of dnaSignals.contentPillars.slice(0, 3)) {
    openSeedPool.push(
      ensureMultiWordCraftQuery(`${pillar} ${isLifestyleOrPeopleNiche ? 'tips' : 'explained'}`)
    );
  }
  for (const skill of dnaSignals.occupationsSkills.slice(0, 2)) {
    openSeedPool.push(
      ensureMultiWordCraftQuery(`${skill} ${isLifestyleOrPeopleNiche ? 'routine' : 'workflow'}`)
    );
  }
  for (const tag of dnaSignals.interestTags.slice(0, 3)) {
    openSeedPool.push(
      ensureMultiWordCraftQuery(`${tag} ${isLifestyleOrPeopleNiche ? 'tips' : 'breakdown'}`)
    );
  }

  const openDiscoveryQueries = dedupeStrings(
    openSeedPool.filter((q) => q.length >= 4 && q.split(' ').length >= 2),
    16
  );

  // Subtle persona-aligned queries ONLY for the 65% Tuned scouting track when persona !== 'any'
  const personaCueMap: Record<Exclude<CreatorOnCameraPersona, 'any'>, readonly string[]> = {
    female: ['women', 'girl', 'grwm', 'day in my life'],
    male: ['men', 'guys', 'routine'],
    couple: ['couple', 'husband wife', 'relationship'],
    faceless: ['faceless', 'aesthetic broll', 'minimal visual'],
  };
  const tunedPersonaSeedPool: string[] = [];
  if (creatorPersona !== 'any') {
    const cues = personaCueMap[creatorPersona];
    for (let i = 0; i < Math.min(3, nichePillars.length); i += 1) {
      const anchor = nichePillars[i].split(/\s+/).slice(0, 2).join(' ').trim();
      if (!anchor) continue;
      for (const cue of cues.slice(0, 2)) {
        tunedPersonaSeedPool.push(ensureMultiWordCraftQuery(`${anchor} ${cue}`));
      }
    }
  }
  const tunedPersonaQueries = dedupeStrings(
    tunedPersonaSeedPool.filter((q) => q.length >= 4 && q.split(' ').length >= 2),
    8
  );

  // Build Track A Creator Discovery queries (multi-pillar practitioner queries)
  const creatorSeedPool: string[] = [];
  for (const spec of matchedSpecs) {
    for (const q of spec.creatorQueries) {
      creatorSeedPool.push(sanitizeNaturalQuery(q));
    }
  }
  for (const pillar of nichePillars.slice(0, 4)) {
    const cleanPillar = sanitizeNaturalQuery(pillar);
    if (cleanPillar) {
      creatorSeedPool.push(
        cleanPillar.split(' ').length >= 2 ? cleanPillar : `${cleanPillar} creator`
      );
    }
  }
  for (const role of dnaSignals.occupationsSkills.slice(0, 3)) {
    creatorSeedPool.push(sanitizeNaturalQuery(role));
  }
  for (const sec of dnaSignals.secondaryNiches.slice(0, 2)) {
    creatorSeedPool.push(sanitizeNaturalQuery(sec));
  }
  const creatorDiscoveryQueries = dedupeStrings(
    creatorSeedPool.filter((q) => q.length >= 3),
    10
  );

  // Build Track C Adjacent Craft queries
  const adjacentSeedPool: string[] = [];
  for (const adjId of adjacentClusters) {
    const spec = CLUSTER_BY_ID.get(adjId);
    if (spec) {
      for (const q of spec.discoveryQueries) {
        adjacentSeedPool.push(sanitizeNaturalQuery(q));
      }
    }
  }
  const adjacentCraftQueries = dedupeStrings(
    adjacentSeedPool.filter((q) => q.length >= 4),
    12
  );

  // Deterministic DNA signature (stable across requests, changes immediately when user edits DNA/profile)
  const sigPayload = JSON.stringify({
    primary: dnaSignals.primaryNiche.toLowerCase(),
    secondary: dnaSignals.secondaryNiches.map((s) => s.toLowerCase()).sort(),
    sub: dnaSignals.subNiches.map((s) => s.toLowerCase()).sort(),
    skills: dnaSignals.occupationsSkills.map((s) => s.toLowerCase()).sort(),
    pillars: dnaSignals.contentPillars.map((s) => s.toLowerCase()).sort(),
    tags: dnaSignals.interestTags.map((s) => s.toLowerCase()).sort(),
    audience: dnaSignals.targetAudience.toLowerCase(),
    persona: creatorPersona,
    lang: targetLanguageCode,
    clusters: finalNicheClusters,
  });
  const dnaSignature = crypto
    .createHash('sha256')
    .update(sigPayload)
    .digest('hex')
    .slice(0, 20);

  return {
    dnaSignature,
    primaryNiche: dnaSignals.primaryNiche,
    nichePillars: nichePillars.length > 0 ? nichePillars : [dnaSignals.primaryNiche],
    nicheKey: primarySlug.replace(/-/g, '_') || 'creator_storytelling',
    nicheClusters: finalNicheClusters,
    adjacentClusters,
    archetypes,
    creatorPersona,
    targetLanguageCode,
    targetLanguageLabel,
    marketRegions,
    openDiscoveryQueries,
    ...(tunedPersonaQueries.length > 0 ? { tunedPersonaQueries } : {}),
    creatorDiscoveryQueries,
    adjacentCraftQueries,
    dnaSignals,
    builtAt: Date.now(),
  };
}

/**
 * Formats an upstream ScrapeCreators Instagram search query cleanly without broken Google `-word` operators.
 */
export function buildSafeRadarSearchQuery(
  rawSeed: string,
  _formatFilter: VideoRadarFormatFilter = 'all'
): string {
  return sanitizeNaturalQuery(rawSeed);
}

/**
 * Resolves and caches a user's DNA Radar Plan in memory + `user_radar_profiles`
 * keyed by `(user_id, profile_id / dna_signature)`.
 * Non-blocking persistence: DB write warnings never block feed reads.
 */
export async function resolveAndCacheDnaRadarPlan(params: {
  userId?: string | null;
  profileId?: string | null;
  creatorDna?: CreatorDnaRadarInput | Record<string, unknown> | null;
  primaryNiche?: string | null;
  secondaryNiches?: string[] | null;
  targetAudience?: string | null;
  dnaKeywords?: string[] | null;
  creatorPersona?: CreatorOnCameraPersona | string | null;
  targetLanguage?: string | null;
  formatFilter?: VideoRadarFormatFilter;
  supabase?: SupabaseClient | null;
  persistAsync?: boolean;
}): Promise<DnaRadarPlan> {
  const userId = String(params.userId || '').trim();
  const profileId = String(params.profileId || 'default').trim() || 'default';
  const plan = buildDnaRadarPlan({
    creatorDna: params.creatorDna,
    primaryNiche: params.primaryNiche,
    secondaryNiches: params.secondaryNiches,
    targetAudience: params.targetAudience,
    dnaKeywords: params.dnaKeywords,
    creatorPersona: params.creatorPersona,
    targetLanguage: params.targetLanguage,
    formatFilter: params.formatFilter,
  });

  const memKey = `${userId || 'anon'}:${profileId}:${plan.dnaSignature}:${normalizeVideoRadarFormat(params.formatFilter)}`;
  const now = Date.now();
  const cached = touchBoundedMapEntry(planMemoryCache, memKey);
  if (cached && cached.expiresAt > now) {
    return cached.plan;
  }

  setBoundedMapEntry(
    planMemoryCache,
    memKey,
    { plan, expiresAt: now + PLAN_CACHE_TTL_MS },
    PLAN_CACHE_MAX_ENTRIES,
    (entry) => entry.expiresAt <= now
  );

  // Cache plan summary into `user_radar_profiles` asynchronously (gracefully degrades if optional V2 columns absent)
  if (params.supabase && userId && userId !== 'guest' && userId !== 'local-user') {
    const persistTask = persistPlanToUserRadarProfiles(params.supabase, userId, profileId, plan);
    if (params.persistAsync === false) {
      await persistTask;
    } else {
      void persistTask.catch(() => undefined);
    }
  }

  return plan;
}

const OPTIONAL_RADAR_PROFILE_COLUMNS = [
  'profile_id',
  'niche_signature',
  'dna_signature',
  'niche_clusters',
  'adjacent_clusters',
  'target_language',
  'scout_queries',
] as const;

async function persistPlanToUserRadarProfiles(
  supabase: SupabaseClient,
  userId: string,
  profileId: string,
  plan: DnaRadarPlan
): Promise<void> {
  const nowIso = new Date().toISOString();
  let row: Record<string, unknown> = {
    user_id: userId,
    profile_id: profileId,
    niche_key: plan.nicheKey,
    niche_label: plan.primaryNiche.slice(0, 90),
    niche_signature: plan.dnaSignature,
    dna_signature: plan.dnaSignature,
    niche_clusters: plan.nicheClusters,
    adjacent_clusters: plan.adjacentClusters,
    target_language: plan.targetLanguageCode,
    scout_queries: plan.openDiscoveryQueries.slice(0, 12),
    interest_tags: plan.nicheClusters,
    updated_at: nowIso,
  };

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const onConflict = 'profile_id' in row ? 'user_id,profile_id' : 'user_id';
    const { error } = await supabase
      .from('user_radar_profiles')
      .upsert(row, { onConflict });
    if (!error) return;

    const msg = String(error.message || '').toLowerCase();
    // If composite conflict constraint doesn't exist, retry with user_id
    if (msg.includes('on conflict') || msg.includes('unique or exclusion constraint')) {
      const next = { ...row };
      delete next.profile_id;
      row = next;
      continue;
    }

    let strippedAny = false;
    const next = { ...row };
    for (const col of OPTIONAL_RADAR_PROFILE_COLUMNS) {
      if (col in next && msg.includes(col)) {
        delete next[col];
        strippedAny = true;
      }
    }
    if (!strippedAny) return;
    row = next;
  }
}
