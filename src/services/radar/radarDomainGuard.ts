import type { DnaRadarPlan } from './dnaRadarPlanner.ts';

export interface DomainGuardReelLike {
  title?: string | null;
  caption?: string | null;
  creator_handle?: string | null;
  niche_tags?: string[] | null;
  niche_clusters?: string[] | null;
}

/**
 * Normalizes punctuation separators (`_`, `.`, `-`, `#`, `/`) into spaces so word-boundary (`\b`)
 * regexes reliably match handles like `@_nail_art_house_` and `@sold_by_henrygalasso`.
 */
export function normalizeDomainMatchText(raw: string | null | undefined): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[@#_.\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FITNESS_CLUSTER_RE =
  /\b(fitness|gym|workout|strength|bodybuilding|weightlifting|powerlifting|hypertrophy|calisthenics|crossfit|athletic|personal\s+trainer|running|cardio|fat\s+loss|muscle)\b/i;

const BEAUTY_NAIL_CLUSTER_RE =
  /\b(beauty|nail|nails|manicure|pedicure|salon|makeup|skincare|hair|lash|brow|cosmetic|esthetician|crochet|knitting)\b/i;

const REAL_ESTATE_CLUSTER_RE =
  /\b(real\s+estate|realtor|realty|mortgage|property|housing|broker|home\s+buying|architecture|interior\s+design|investing)\b/i;

const STUDY_EXAM_CLUSTER_RE =
  /\b(study|student|exam|sat|act|mcat|lsat|gmat|college|university|school|homework|academic|tutoring|math|science|medicine|med\s+school|law\s+school)\b/i;

const PUBLISHING_GIFT_CLUSTER_RE =
  /\b(book|books|author|publishing|novel|fiction|reading|literature|writing|poetry|gift|gifting)\b/i;

const CRYPTO_FOREX_CLUSTER_RE =
  /\b(crypto|bitcoin|ethereum|web3|defi|forex|day\s+trading|options\s+trading|stock\s+trading|futures\s+trading|prop\s+firm)\b/i;

const DROPSHIP_ECOM_CLUSTER_RE =
  /\b(dropship|dropshipping|amazon\s+fba|tiktok\s+shop|shopify|ecommerce|e\s+commerce|print\s+on\s+demand)\b/i;

const OFF_DOMAIN_BEAUTY_NAIL_RE =
  /(?:\b(?:nail\s*art|nail\s*tech|nails?|manicure|pedicure|acrylics?|biab|gel\s*x|gel\s+polish|builder\s+gel|cuticle|press\s*on\s+nails?|nail\s+prep|nail\s+lifting|gel\s+lifting|acrylic\s+lifting|lash\s+lift|brow\s+lift|nail\s+house|nail\s+studio|nail\s+salon|lash\s*tech|eyelash|lash\s+extensions?|brow\s+lamination|microblading|balayage|hair\s+salon|hairstylist|wigs?|lip\s+gloss|eyeshadow|foundation\s+shade|makeup\s+tutorial|sephora|skincare\s+routine|esthetician|facial\s+massage|crochet|knitting)\b|nailart|nailtech|nailhouse|nailsalon|lashtech|lashstudio)/i;

const HARD_BEAUTY_LIFT_HOMONYM_RE =
  /\b(?:nail\s+lifting|gel\s+lifting|acrylic\s+lifting|cuticle\s+prep|lash\s+lift|brow\s+lift|biab\s+nails?|gel\s*x\s+nails?)\b/i;

const OFF_DOMAIN_REAL_ESTATE_RE =
  /(?:\b(?:sold\s+by|real\s*estate\s+agent|realtor|realty|mortgage\s+broker|mortgage\s+rates?|home\s+listing|open\s+house|escrow|closing\s+costs?|mls\s+listing|homes?\s+for\s+sale|house\s+for\s+sale|luxury\s+listings?|real\s+estate\s+broker|sales\s+broker|listing\s+agent|buyer\s+agent|first\s+time\s+home\s*buyer)\b|soldby|realtor|realtygroup|homelistings)/i;

const OFF_DOMAIN_STUDY_HUB_RE =
  /(?:\b(?:study\s*hub|smart\s*study|study\s+tips|study\s+notes|study\s+with\s+me|exam\s+prep|studygram|study\s+hacks?|flashcards|pomodoro\s+study|homework\s+help|gcse|a\s+level\s+exams?|ap\s+exam|mcat\s+prep|sat\s+prep|neet\s+prep|jee\s+prep|cbse|revision\s+notes|finals\s+week|college\s+exams?)\b|studyhub|smartstudy|studygram|examprep|studynotes)/i;

const OFF_DOMAIN_PUBLISHING_PROMO_RE =
  /(?:\b(?:amazon\s*publishing|book\s+publishing|booktok|bookstagram|new\s+release\s+book|paperback\s+giveaway|kindle\s+unlimited|gift\s+guide\s+promo|sponsored\s+gift|giveaway\s+promo|win\s+a\s+free\s+copy|pre\s*order\s+my\s+book|gift\s+box\s+promo)\b|amazonpublishing|bookpublishing|booktok|bookstagram)/i;

const OFF_DOMAIN_CRYPTO_FOREX_RE =
  /(?:\b(?:forex\s+signals?|trading\s+signals?|vip\s+signals?|funded\s+account\s+challenge|prop\s+firm\s+payout|ict\s+concepts|smc\s+trading|xauusd|nas100|us30|memecoin|altcoin\s+pump|crypto\s+airdrop|100x\s+gem|telegram\s+signals?)\b|forexsignals|cryptosignals|fxsignals|vipforex)/i;

const OFF_DOMAIN_DROPSHIP_CASHCOW_RE =
  /(?:\b(?:tiktok\s+shop\s+affiliate\s+hack|dropshipping\s+winner|winning\s+product\s+alert|faceless\s+cashcow|aliexpress\s+winner|print\s+on\s+demand\s+autopilot|copy\s+paste\s+dropship)\b|dropshipwinner|cashcowchannel)/i;

const STRONG_FITNESS_ANCHOR_RE =
  /\b(gym|workout|barbell|dumbbell|deadlift|squat|bench\s*press|hypertrophy|glutes|hamstrings|quads|biceps|triceps|calisthenics|cardio|marathon|treadmill|protein|macros|creatine|personal\s+trainer|physique|bodybuilding|powerlifting|crossfit|kettlebell|pull\s*ups?|push\s*ups?|pilates|yoga|mobility|fitness\s+coach|weightlifting)\b/i;

const STRONG_CREATOR_FILMMAKING_ANCHOR_RE =
  /\b(filmmaking|filmmaker|cinematography|camera\s+setup|color\s+grading|b\s*roll|davinci\s+resolve|premiere\s+pro|sony\s+fx3|lighting\s+setup|retention\s+hook|scriptwriting|content\s+strategy|video\s+editing)\b/i;

interface OffDomainRule {
  id: string;
  clusterAllowsRe: RegExp;
  offDomainRe: RegExp;
}

const OFF_DOMAIN_RULES: readonly OffDomainRule[] = [
  {
    id: 'beauty_nail',
    clusterAllowsRe: BEAUTY_NAIL_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_BEAUTY_NAIL_RE,
  },
  {
    id: 'real_estate',
    clusterAllowsRe: REAL_ESTATE_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_REAL_ESTATE_RE,
  },
  {
    id: 'study_exam',
    clusterAllowsRe: STUDY_EXAM_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_STUDY_HUB_RE,
  },
  {
    id: 'publishing_gift',
    clusterAllowsRe: PUBLISHING_GIFT_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_PUBLISHING_PROMO_RE,
  },
  {
    id: 'crypto_forex',
    clusterAllowsRe: CRYPTO_FOREX_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_CRYPTO_FOREX_RE,
  },
  {
    id: 'dropship_cashcow',
    clusterAllowsRe: DROPSHIP_ECOM_CLUSTER_RE,
    offDomainRe: OFF_DOMAIN_DROPSHIP_CASHCOW_RE,
  },
];

/**
 * Rejects off-domain pollutants (beauty/nail art, real estate/brokers, study hubs/exam prep,
 * book publishing/gift promos) whenever the user's `targetClusters` do NOT belong to those domains.
 * Normalizes `_`, `.`, and `-` to spaces so handles like `@_nail_art_house_`,
 * `@sold_by_henrygalasso`, and `@thesmartstudyhub` are reliably caught.
 */
export function isDomainMismatchForClusters(
  row: DomainGuardReelLike,
  targetClusters?: string[] | null
): boolean {
  if (!Array.isArray(targetClusters) || targetClusters.length === 0) return false;
  const normalizedClusters = normalizeDomainMatchText(targetClusters.join(' '));
  if (!normalizedClusters) return false;

  const rawHandle = String(row.creator_handle || '').trim();
  const normalizedHandle = normalizeDomainMatchText(rawHandle);
  const rawCompactHandle = rawHandle.toLowerCase().replace(/^@+/, '');

  const normalizedHaystack = [
    normalizeDomainMatchText(row.title),
    normalizeDomainMatchText(row.caption),
    normalizedHandle,
    rawCompactHandle,
    ...(Array.isArray(row.niche_tags) ? row.niche_tags.map(normalizeDomainMatchText) : []),
    ...(Array.isArray(row.niche_clusters) ? row.niche_clusters.map(normalizeDomainMatchText) : []),
  ]
    .filter(Boolean)
    .join(' ');

  if (!normalizedHaystack) return false;

  const isFitnessTarget = FITNESS_CLUSTER_RE.test(normalizedClusters);
  const hasStrongFitnessAnchor = isFitnessTarget && STRONG_FITNESS_ANCHOR_RE.test(normalizedHaystack);
  const hasStrongCreatorAnchor =
    !isFitnessTarget &&
    /\b(film|cinema|creator|video|story|camera|edit)\b/i.test(normalizedClusters) &&
    STRONG_CREATOR_FILMMAKING_ANCHOR_RE.test(normalizedHaystack);

  for (const rule of OFF_DOMAIN_RULES) {
    if (rule.clusterAllowsRe.test(normalizedClusters)) continue;

    // Handle-level match is a hard signal (even if caption has generic words)
    const handleMatched =
      (normalizedHandle && rule.offDomainRe.test(normalizedHandle)) ||
      (rawCompactHandle && rule.offDomainRe.test(rawCompactHandle));
    if (handleMatched) {
      return true;
    }

    // Explicit beauty/nail homonyms ("gel lifting", "lash lift", "acrylic lifting") must never sneak into fitness
    if (rule.id === 'beauty_nail' && HARD_BEAUTY_LIFT_HOMONYM_RE.test(normalizedHaystack)) {
      return true;
    }

    if (rule.offDomainRe.test(normalizedHaystack)) {
      if (hasStrongFitnessAnchor || hasStrongCreatorAnchor) {
        continue;
      }
      return true;
    }
  }

  return false;
}

const CLUSTER_TOPICAL_SYNONYMS: Record<string, readonly string[]> = {
  'solo-filmmaking': [
    'film', 'filmmaker', 'filmmaking', 'camera', 'lens', 'light', 'lighting', 'edit', 'editing',
    'color', 'grade', 'grading', 'shoot', 'shot', 'shots', 'scene', 'sony', 'fx3', 'frame',
    'broll', 'video', 'director', 'audio', 'mic', 'studio', 'cinema', 'cinematic', 'rig', 'lut',
    'davinci', 'premiere', 'gimbal', 'tripod', 'aperture', 'shutter', 'exposure', 'framing',
  ],
  'cinematic-storytelling': [
    'story', 'stories', 'storytelling', 'narrative', 'cinematic', 'script', 'scene', 'arc',
    'retention', 'hook', 'pacing', 'visual', 'film', 'director', 'documentary', 'cinema', 'edit',
    'viewers', 'tension', 'ending', 'shot', 'framing',
  ],
  'creator-education': [
    'creator', 'creators', 'content', 'hook', 'hooks', 'retention', 'script', 'scripting',
    'youtube', 'instagram', 'reel', 'reels', 'growth', 'brand', 'audience', 'viral', 'strategy',
    'storytelling', 'video', 'views', 'algorithm', 'filming', 'editing', 'camera', 'lighting',
    'posting', 'niche', 'personal', 'coaching', 'monetize', 'followers',
  ],
  'founder-storytelling': [
    'founder', 'startup', 'entrepreneur', 'business', 'agency', 'saas', 'client', 'clients',
    'revenue', 'pricing', 'launch', 'brand', 'product', 'bootstrapped', 'indie', 'freelance',
    'marketing', 'sales', 'offer', 'customers', 'company', 'scale', 'growth',
  ],
  'design-architecture': [
    'design', 'designer', 'branding', 'brand', 'logo', 'typography', 'ui', 'ux', 'graphic',
    'architecture', 'architect', 'interior', 'space', 'studio', 'packaging', 'layout', 'visual',
    'aesthetic', 'minimalist', 'industrial', 'product',
  ],
  'fitness-performance': [
    'fitness', 'gym', 'workout', 'workouts', 'training', 'train', 'lift', 'lifting', 'lifts',
    'muscle', 'strength', 'hypertrophy', 'protein', 'macros', 'cardio', 'running', 'runner',
    'marathon', 'athlete', 'physique', 'exercise', 'barbell', 'dumbbell', 'squat', 'deadlift',
    'bench', 'glutes', 'abs', 'biceps', 'triceps', 'calisthenics', 'mobility', 'nutrition',
    'fat', 'lean', 'bulk', 'cut', 'creatine', 'coach', 'biomechanics', 'reps', 'sets',
  ],
  'tech-ai-building': [
    'software', 'code', 'coding', 'developer', 'engineer', 'engineering', 'tech', 'ai',
    'automation', 'app', 'workflow', 'tool', 'tools', 'gadget', 'hardware', 'desk', 'setup',
    'product', 'startup', 'programming', 'claude', 'gemini', 'llm', 'api', 'build', 'shipping',
  ],
  'deep-craft-productivity': [
    'focus', 'discipline', 'habit', 'habits', 'routine', 'system', 'systems', 'productivity',
    'deep', 'work', 'mindset', 'consistency', 'morning', 'craft', 'creative', 'process',
    'schedule', 'time', 'burnout', 'clarity',
  ],
  'visual-essays': [
    'essay', 'visual', 'breakdown', 'analysis', 'story', 'design', 'film', 'cinema', 'craft',
    'culture', 'art', 'creative', 'perspective', 'explained', 'why', 'details',
  ],
  'mini-documentary': [
    'documentary', 'minidoc', 'doc', 'story', 'profile', 'behind', 'scenes', 'journey',
    'process', 'interview', 'origin', 'craft', 'artisan', 'founder', 'maker',
  ],
  'sound-music-craft': [
    'sound', 'audio', 'music', 'mix', 'mixing', 'mastering', 'sfx', 'foley', 'beat', 'synth',
    'producer', 'production', 'studio', 'mic', 'microphone', 'vocal', 'score', 'acoustic',
  ],
  'culinary-craft': [
    'recipe', 'cook', 'cooking', 'chef', 'kitchen', 'food', 'coffee', 'espresso', 'bake',
    'baking', 'dish', 'flavor', 'plating', 'ingredient', 'ingredients', 'restaurant', 'meal',
  ],
  'travel-visual-storytelling': [
    'travel', 'trip', 'city', 'explore', 'destination', 'flight', 'mountain', 'ocean', 'street',
    'adventure', 'itinerary', 'cinematic', 'vlog', 'nomad', 'hotel', 'culture',
  ],
};

const TOPICAL_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'about', 'into', 'how',
  'why', 'what', 'when', 'where', 'best', 'more', 'most', 'tips', 'guide', 'daily', 'craft',
  'my', 'our', 'all', 'new', 'top', 'real', 'good', 'life', 'style', 'way', 'time', 'make',
]);

const CLUSTER_SYNONYM_ALIASES: Record<string, string> = {
  filmmaking: 'solo-filmmaking',
  storytelling: 'cinematic-storytelling',
  creator: 'creator-education',
  business: 'founder-storytelling',
  founder: 'founder-storytelling',
  design: 'design-architecture',
  fitness: 'fitness-performance',
  tech: 'tech-ai-building',
  ai: 'tech-ai-building',
  productivity: 'deep-craft-productivity',
  documentary: 'mini-documentary',
  sound: 'sound-music-craft',
  music: 'sound-music-craft',
  culinary: 'culinary-craft',
  food: 'culinary-craft',
  travel: 'travel-visual-storytelling',
};

function collectTopicalTerms(
  targetClusters: string[],
  plan?: Pick<DnaRadarPlan, 'primaryNiche' | 'dnaSignals'> | null
): Set<string> {
  const terms = new Set<string>();

  for (const rawCluster of targetClusters) {
    const slug = String(rawCluster || '').trim().toLowerCase();
    if (!slug) continue;
    const mappedSlug = CLUSTER_SYNONYM_ALIASES[slug] || slug;
    const synonyms = CLUSTER_TOPICAL_SYNONYMS[mappedSlug];
    if (synonyms) {
      for (const s of synonyms) terms.add(s);
    }
    const normalized = normalizeDomainMatchText(slug);
    for (const token of normalized.split(' ')) {
      if (token.length >= 3 && !TOPICAL_STOP_WORDS.has(token)) {
        terms.add(token);
        const tokenAlias = CLUSTER_SYNONYM_ALIASES[token];
        if (tokenAlias && CLUSTER_TOPICAL_SYNONYMS[tokenAlias]) {
          for (const s of CLUSTER_TOPICAL_SYNONYMS[tokenAlias]) terms.add(s);
        }
      }
    }
  }

  if (plan?.primaryNiche) {
    for (const token of normalizeDomainMatchText(plan.primaryNiche).split(' ')) {
      if (token.length >= 3 && !TOPICAL_STOP_WORDS.has(token)) {
        terms.add(token);
      }
    }
  }
  const signalTerms = [
    ...(Array.isArray(plan?.dnaSignals?.primaryNicheTokens) ? plan.dnaSignals.primaryNicheTokens : []),
    ...(Array.isArray(plan?.dnaSignals?.interestTags) ? plan.dnaSignals.interestTags : []),
    ...(Array.isArray(plan?.dnaSignals?.contentPillars) ? plan.dnaSignals.contentPillars : []),
    ...(Array.isArray(plan?.dnaSignals?.subNiches) ? plan.dnaSignals.subNiches : []),
  ];
  for (const kw of signalTerms.slice(0, 24)) {
    for (const token of normalizeDomainMatchText(kw).split(' ')) {
      if (token.length >= 3 && !TOPICAL_STOP_WORDS.has(token)) {
        terms.add(token);
      }
    }
  }

  return terms;
}

/**
 * Verifies that a Track B discovery reel is genuinely relevant to `targetClusters`:
 * 1. MUST pass `isDomainMismatchForClusters` (hard rejection of off-domain pollutants).
 * 2. MUST show positive topical overlap (caption, title, hashtags, or handle) with the target
 *    cluster taxonomy or user Creator DNA terms before being stamped with `targetClusters`.
 */
export function hasPositiveTopicalRelevanceForClusters(
  row: DomainGuardReelLike,
  targetClusters: string[],
  plan?: Pick<DnaRadarPlan, 'primaryNiche' | 'dnaSignals'> | null
): boolean {
  if (!Array.isArray(targetClusters) || targetClusters.length === 0) return false;
  if (isDomainMismatchForClusters(row, targetClusters)) return false;

  const topicalTerms = collectTopicalTerms(targetClusters, plan);
  if (topicalTerms.size === 0) return true;

  const haystack = [
    normalizeDomainMatchText(row.title),
    normalizeDomainMatchText(row.caption),
    normalizeDomainMatchText(row.creator_handle),
  ]
    .filter(Boolean)
    .join(' ');

  if (!haystack) return false;

  const words = haystack.split(' ');
  for (const word of words) {
    if (word.length < 3) continue;
    if (topicalTerms.has(word)) return true;
    // Match plural/gerund stem variants (e.g. "filmmakers", "workouts", "lifting")
    for (const term of topicalTerms) {
      if (term.length >= 5 && (word.startsWith(term) || term.startsWith(word) && word.length >= 5)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Guarantees `targetClusters` is NEVER empty by falling back to the user's Creator DNA plan
 * clusters / primary niche slug rather than scanning `global_reels` unfiltered across all niches.
 */
export function deriveFallbackClustersFromPlan(
  plan: Pick<DnaRadarPlan, 'nicheClusters' | 'adjacentClusters' | 'primaryNiche' | 'nicheKey'>,
  scope: 'my_niche' | 'adjacent_craft'
): string[] {
  const primary = scope === 'adjacent_craft' ? plan.adjacentClusters : plan.nicheClusters;
  const cleanedPrimary = (primary || [])
    .map((c) => String(c || '').trim().toLowerCase())
    .filter(Boolean);
  if (cleanedPrimary.length > 0) return cleanedPrimary;

  const secondary = scope === 'adjacent_craft' ? plan.nicheClusters : plan.adjacentClusters;
  const cleanedSecondary = (secondary || [])
    .map((c) => String(c || '').trim().toLowerCase())
    .filter(Boolean);
  if (cleanedSecondary.length > 0) return cleanedSecondary;

  const derivedSlug = String(plan.nicheKey || plan.primaryNiche || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (derivedSlug) return [derivedSlug];

  return ['creator-education'];
}
