import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractFullCreatorDnaSignals,
  getTargetMarketRegionsForLanguage,
  appendUpstreamNegativeExclusions,
  type CreatorDnaRadarInput,
  type NormalizedCreatorDnaSignals,
} from '../../../server/services/videoRadarQueryPlanner.ts';
import {
  VIDEO_RADAR_FORMAT_BY_ID,
  normalizeVideoRadarFormat,
  type VideoRadarFormatFilter,
} from '../../utils/videoRadarFormats.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';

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
  nicheKey: string;
  nicheClusters: string[];
  adjacentClusters: string[];
  archetypes: string[];
  targetLanguageCode: string;
  targetLanguageLabel: string;
  marketRegions: string[];
  /** Natural spoken/caption-style multi-angle open-discovery queries (never literal meta-labels) */
  openDiscoveryQueries: string[];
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
      'behind the lens breakdown',
      'one light studio setup',
      'how i shot this scene',
      'solo shoot workflow',
      'color grading raw footage',
      'pacing tricks editors use',
    ],
    creatorQueries: ['solo filmmaker', 'cinematographer', 'colorist', 'commercial director'],
    adjacentIds: ['cinematic-storytelling', 'visual-essays', 'design-architecture', 'mini-documentary'],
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
      'how great stories hook',
      'why this scene works',
      'story structure breakdown',
      'turning moments into stories',
      'visual storytelling process',
      'what makes viewers stay',
    ],
    creatorQueries: ['storyteller', 'short film creator', 'visual storyteller', 'film director'],
    adjacentIds: ['visual-essays', 'mini-documentary', 'founder-storytelling', 'sound-music-craft'],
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
      'why most hooks lose viewers',
      'content system breakdown',
      'how i script in ten minutes',
      'personal brand lessons',
      'growing without chasing trends',
      'mistakes killing your retention',
    ],
    creatorQueries: ['content strategist', 'creator educator', 'video strategist', 'personal brand coach'],
    adjacentIds: ['founder-storytelling', 'visual-essays', 'deep-craft-productivity', 'design-architecture'],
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
      'how we built this from scratch',
      'solo founder honest lessons',
      'client pitch that actually worked',
      'why our first launch failed',
      'behind a small studio business',
      'pricing lesson i learned late',
    ],
    creatorQueries: ['startup founder', 'creative agency founder', 'indie maker', 'business storyteller'],
    adjacentIds: ['visual-essays', 'design-architecture', 'mini-documentary', 'deep-craft-productivity'],
  },
  {
    id: 'design-architecture',
    label: 'Design, Branding & Architecture',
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
      'why this design feels timeless',
      'brand redesign breakdown',
      'clever space transformation',
      'details you never noticed',
      'packaging craft process',
      'modern studio tour breakdown',
    ],
    creatorQueries: ['brand designer', 'industrial designer', 'architect', 'creative director'],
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
      'training mistake holding you back',
      'biomechanics form breakdown',
      'what ninety days of running taught me',
      'simple nutrition habit explained',
      'athlete discipline routine',
      'how to fix this lift',
    ],
    creatorQueries: ['strength coach', 'running coach', 'hybrid athlete', 'sports scientist'],
    adjacentIds: ['deep-craft-productivity', 'mini-documentary', 'visual-essays', 'founder-storytelling'],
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
      'how this engineering trick works',
      'building an app in a weekend',
      'desk workflow upgrade',
      'workflow that saves hours',
      'underrated tool breakdown',
      'why clean architecture matters',
    ],
    creatorQueries: ['software engineer', 'indie developer', 'tech storyteller', 'product builder'],
    adjacentIds: ['founder-storytelling', 'design-architecture', 'visual-essays', 'deep-craft-productivity'],
  },
  {
    id: 'culinary-craft',
    label: 'Culinary Craft & Recipe Storytelling',
    triggers: ['cook', 'chef', 'recipe', 'culinary', 'baking', 'coffee', 'barista', 'restaurant', 'food'],
    discoveryQueries: [
      'chef technique that changes flavor',
      'why restaurant sauces taste better',
      'behind the kitchen prep',
      'simple weeknight craft recipe',
      'coffee dialing process explained',
      'making this from scratch',
    ],
    creatorQueries: ['chef', 'food filmmaker', 'recipe developer', 'specialty coffee'],
    adjacentIds: ['cinematic-storytelling', 'mini-documentary', 'design-architecture', 'visual-essays'],
  },
  {
    id: 'finance-career',
    label: 'Personal Finance & Career Strategy',
    triggers: ['finance', 'investing', 'wealth', 'money', 'real estate', 'economics', 'career', 'negotiation'],
    discoveryQueries: [
      'money habit nobody teaches',
      'economics behind everyday choices',
      'negotiation framework explained',
      'financial mistake in your twenties',
      'how compounding actually feels',
      'career pivot storytime',
    ],
    creatorQueries: ['finance educator', 'economics storyteller', 'career strategist'],
    adjacentIds: ['founder-storytelling', 'visual-essays', 'deep-craft-productivity', 'mini-documentary'],
  },
  {
    id: 'travel-outdoor',
    label: 'Travel, Adventure & Documentary Vlogs',
    triggers: ['travel', 'adventure', 'hiking', 'outdoor', 'expedition', 'nomad', 'vanlife', 'nature'],
    discoveryQueries: [
      'what solo travel actually feels like',
      'hidden town storytime',
      'packing light for thirty days',
      'lesson from getting lost abroad',
      'quiet morning in the mountains',
      'filming alone on the road',
    ],
    creatorQueries: ['travel filmmaker', 'adventure storyteller', 'outdoor photographer'],
    adjacentIds: ['cinematic-storytelling', 'mini-documentary', 'solo-filmmaking', 'visual-essays'],
  },
  {
    id: 'visual-essays',
    label: 'Visual Essays & Culture Breakdowns',
    triggers: ['visual essay', 'editorial', 'culture', 'psychology', 'writing', 'journalism', 'analysis'],
    discoveryQueries: [
      'hidden detail nobody noticed',
      'psychology behind great hooks',
      'why this brand won culture',
      'visual essay breakdown',
      'how attention actually works',
      'creative obsession story',
    ],
    creatorQueries: ['visual essayist', 'culture analyst', 'creative writer'],
    adjacentIds: ['mini-documentary', 'design-architecture', 'cinematic-storytelling', 'founder-storytelling'],
  },
  {
    id: 'mini-documentary',
    label: 'Mini-Documentaries & Craft Profiles',
    triggers: ['documentary', 'mini doc', 'craftsman', 'maker', 'artisan', 'history', 'profile'],
    discoveryQueries: [
      'how it started true story',
      'inside a master craftsman workshop',
      'untold origin story explained',
      'sixty second mini documentary',
      'how this craft survived decades',
      'people obsessed with their craft',
    ],
    creatorQueries: ['documentary filmmaker', 'mini doc creator', 'journalist'],
    adjacentIds: ['visual-essays', 'cinematic-storytelling', 'design-architecture', 'sound-music-craft'],
  },
  {
    id: 'deep-craft-productivity',
    label: 'Deep Work, Systems & Creative Habits',
    triggers: ['productivity', 'habits', 'focus', 'deep work', 'mindset', 'systems', 'routine', 'discipline'],
    discoveryQueries: [
      'deep work routine that sticks',
      'how i reset my creative week',
      'focus system for solo creators',
      'habit that changed my output',
      'why perfectionism slows you down',
      'building consistency quietly',
    ],
    creatorQueries: ['productivity creator', 'systems thinker', 'creative coach'],
    adjacentIds: ['founder-storytelling', 'visual-essays', 'creator-education', 'design-architecture'],
  },
  {
    id: 'sound-music-craft',
    label: 'Music Production & Sound Design Craft',
    triggers: ['music', 'sound design', 'audio', 'producer', 'songwriting', 'mixing', 'guitar', 'piano'],
    discoveryQueries: [
      'sound design trick editors love',
      'how this track came together',
      'layering foley for tension',
      'studio breakdown from scratch',
      'why audio makes video feel cinematic',
      'melody idea to finished song',
    ],
    creatorQueries: ['sound designer', 'music producer', 'audio engineer'],
    adjacentIds: ['cinematic-storytelling', 'solo-filmmaking', 'mini-documentary', 'visual-essays'],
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
  const norm = String(raw || '')
    .trim()
    .toLowerCase();
  if (!norm || norm === 'en' || norm === 'eng' || norm.startsWith('en-') || norm.startsWith('en_') || norm.startsWith('english')) {
    return { code: 'en', label: 'English' };
  }
  if (norm === 'de' || norm === 'deu' || norm === 'ger' || norm.startsWith('de-') || norm.startsWith('de_') || norm.includes('german') || norm.includes('deutsch')) {
    return { code: 'de', label: 'German' };
  }
  if (norm === 'es' || norm.startsWith('es-') || norm.includes('spanish') || norm.includes('espanol')) {
    return { code: 'es', label: 'Spanish' };
  }
  if (norm === 'fr' || norm.startsWith('fr-') || norm.includes('french') || norm.includes('francais')) {
    return { code: 'fr', label: 'French' };
  }
  if (norm === 'pt' || norm.startsWith('pt-') || norm.includes('portuguese')) {
    return { code: 'pt', label: 'Portuguese' };
  }
  if (norm === 'it' || norm.startsWith('it-') || norm.includes('italian')) {
    return { code: 'it', label: 'Italian' };
  }
  const cleanCode = norm.replace(/[^a-z]/g, '').slice(0, 2) || 'en';
  const cleanLabel = String(raw || 'English').trim().slice(0, 32) || 'English';
  return { code: cleanCode, label: cleanLabel };
}

function slugifyCluster(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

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

  const dnaSignals = extractFullCreatorDnaSignals(mergedInput);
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
  const primarySlug = slugifyCluster(dnaSignals.primaryNiche);
  if (
    primarySlug &&
    primarySlug !== 'creator-storytelling' &&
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

  // Build natural multi-angle Open Discovery queries (NEVER literal meta-labels like "talking head")
  const primaryAnchor = dnaSignals.primaryNiche.split(/\s+/).slice(0, 2).join(' ').trim();
  const openSeedPool: string[] = [];

  if (formatFilter !== 'all') {
    const fmtMeta = VIDEO_RADAR_FORMAT_BY_ID[formatFilter];
    const anchors = dedupeStrings(
      [
        primaryAnchor,
        dnaSignals.secondaryNiches[0] || '',
        dnaSignals.occupationsSkills[0] || '',
        dnaSignals.interestTags[0] || '',
      ],
      4
    );
    for (let i = 0; i < fmtMeta.queryModifiers.length; i += 1) {
      const mod = fmtMeta.queryModifiers[i];
      const anchor = anchors[i % Math.max(1, anchors.length)] || primaryAnchor;
      const combined = sanitizeNaturalQuery(`${anchor} ${mod}`);
      if (combined.length >= 4) openSeedPool.push(combined);
      const cleanMod = sanitizeNaturalQuery(mod);
      if (cleanMod.length >= 4) openSeedPool.push(cleanMod);
    }
  }

  for (const spec of matchedSpecs) {
    for (const q of spec.discoveryQueries) {
      openSeedPool.push(sanitizeNaturalQuery(q));
    }
  }

  // Combine DNA attributes + natural spoken/caption hooks
  const naturalAngles = [
    'how i actually',
    'nobody talks about',
    'behind the scenes',
    'mistakes to avoid',
    'workflow breakdown',
    'what i learned',
    'how it started',
  ];
  if (primaryAnchor) {
    for (const angle of naturalAngles) {
      openSeedPool.push(sanitizeNaturalQuery(`${primaryAnchor} ${angle}`));
    }
  }
  for (const sec of dnaSignals.secondaryNiches.slice(0, 3)) {
    openSeedPool.push(sanitizeNaturalQuery(`${sec} breakdown`));
    openSeedPool.push(sanitizeNaturalQuery(`${sec} process`));
  }
  for (const pillar of dnaSignals.contentPillars.slice(0, 3)) {
    openSeedPool.push(sanitizeNaturalQuery(`${pillar} explained`));
  }
  for (const skill of dnaSignals.occupationsSkills.slice(0, 2)) {
    openSeedPool.push(sanitizeNaturalQuery(`${skill} workflow`));
  }
  for (const tag of dnaSignals.interestTags.slice(0, 3)) {
    openSeedPool.push(sanitizeNaturalQuery(`${tag} breakdown`));
  }

  const openDiscoveryQueries = dedupeStrings(
    openSeedPool.filter((q) => q.length >= 4),
    16
  );

  // Build Track A Creator Discovery queries
  const creatorSeedPool: string[] = [];
  for (const spec of matchedSpecs) {
    for (const q of spec.creatorQueries) {
      creatorSeedPool.push(sanitizeNaturalQuery(q));
    }
  }
  if (primaryAnchor) creatorSeedPool.push(sanitizeNaturalQuery(primaryAnchor));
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
    nicheKey: primarySlug.replace(/-/g, '_') || 'creator_storytelling',
    nicheClusters: finalNicheClusters,
    adjacentClusters,
    archetypes,
    targetLanguageCode,
    targetLanguageLabel,
    marketRegions,
    openDiscoveryQueries,
    creatorDiscoveryQueries,
    adjacentCraftQueries,
    dnaSignals,
    builtAt: Date.now(),
  };
}

/**
 * Formats an upstream ScrapeCreators search query with anti-meme `-exclude` operators.
 */
export function buildSafeRadarSearchQuery(
  rawSeed: string,
  formatFilter: VideoRadarFormatFilter = 'all'
): string {
  return appendUpstreamNegativeExclusions(sanitizeNaturalQuery(rawSeed), {
    selectedFormat: formatFilter,
  });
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
