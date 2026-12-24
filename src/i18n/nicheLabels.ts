/**
 * Canonical Niche & Onboarding Taxonomy Mapper (isomorphic: browser + Node 22 ESM).
 *
 * Preserves canonical IDs/slugs and canonical English DB labels across language switches
 * so database records & VideoRadar queries never fragment, while returning native-script
 * localized display names across all 8 launch languages (en, de, ro, es, fr, it, pt, ru).
 * Arbitrary custom niches (including Russian Cyrillic) pass through untouched.
 */

import { translateFromActiveLanguage } from './activeUiLanguageStore.ts';

export type TranslatorFn = (key: string) => string;

export const CANONICAL_NICHE_PRESET_IDS = [
  'fitness',
  'marketing',
  'mathematics',
  'biology',
  'saas',
  'education',
  'filmmaking',
  'custom',
] as const;

export type CanonicalNichePresetId = (typeof CANONICAL_NICHE_PRESET_IDS)[number];

export const CANONICAL_QUICK_START_NICHE_IDS = [
  'fitness',
  'business',
  'tech-ai',
  'cooking',
  'beauty',
  'travel',
  'finance',
  'filmmaking',
] as const;

export type CanonicalQuickStartNicheId = (typeof CANONICAL_QUICK_START_NICHE_IDS)[number];

export interface CanonicalQuickNicheChip {
  id: CanonicalQuickStartNicheId;
  canonicalValue: string;
}

export const CANONICAL_QUICK_NICHE_CHIPS: readonly CanonicalQuickNicheChip[] = [
  { id: 'fitness', canonicalValue: 'Fitness & Nutrition' },
  { id: 'business', canonicalValue: 'Business & Marketing' },
  { id: 'tech-ai', canonicalValue: 'AI & Tech' },
  { id: 'cooking', canonicalValue: 'Cooking & Recipes' },
  { id: 'beauty', canonicalValue: 'Beauty & Skincare' },
  { id: 'travel', canonicalValue: 'Travel & Lifestyle' },
  { id: 'finance', canonicalValue: 'Personal Finance' },
  { id: 'filmmaking', canonicalValue: 'Filmmaking & Video' },
];

export const CANONICAL_CONTENT_LANGUAGES: readonly { id: string; canonicalValue: string }[] = [
  { id: 'english', canonicalValue: 'English' },
  { id: 'german', canonicalValue: 'German' },
  { id: 'romanian', canonicalValue: 'Romanian' },
  { id: 'spanish', canonicalValue: 'Spanish' },
  { id: 'french', canonicalValue: 'French' },
  { id: 'italian', canonicalValue: 'Italian' },
  { id: 'portuguese', canonicalValue: 'Portuguese' },
  { id: 'russian', canonicalValue: 'Russian' },
  { id: 'hindi', canonicalValue: 'Hindi' },
  { id: 'arabic', canonicalValue: 'Arabic' },
  { id: 'japanese', canonicalValue: 'Japanese' },
  { id: 'korean', canonicalValue: 'Korean' },
];

const CANONICAL_ALIAS_TO_KEY: Readonly<Record<string, string>> = {
  // NICHE_PRESETS canonical IDs & English labels
  fitness: 'niches.presets.fitness.label',
  'fitness & performance': 'niches.presets.fitness.label',
  'fitness & strength': 'niches.quickStart.fitness.primaryNiche',
  'fitness & nutrition': 'niches.quickStart.fitness.label',
  marketing: 'niches.presets.marketing.label',
  'marketing & growth': 'niches.presets.marketing.label',
  business: 'niches.quickStart.business.label',
  'business & marketing': 'niches.quickStart.business.label',
  mathematics: 'niches.presets.mathematics.label',
  'mathematics & stem': 'niches.presets.mathematics.label',
  biology: 'niches.presets.biology.label',
  'biology & science': 'niches.presets.biology.label',
  saas: 'niches.presets.saas.label',
  'saas & business': 'niches.presets.saas.label',
  education: 'niches.presets.education.label',
  'education & learning': 'niches.presets.education.label',
  filmmaking: 'niches.presets.filmmaking.label',
  'filmmaking & video': 'niches.quickStart.filmmaking.label',
  'filmmaking & visual storytelling': 'niches.presets.filmmaking.label',
  'tech-ai': 'niches.quickStart.tech-ai.label',
  'ai & tech': 'niches.quickStart.tech-ai.label',
  cooking: 'niches.quickStart.cooking.label',
  'cooking & food': 'niches.quickStart.cooking.label',
  'cooking & recipes': 'niches.quickStart.cooking.primaryNiche',
  beauty: 'niches.quickStart.beauty.label',
  'beauty & skincare': 'niches.quickStart.beauty.label',
  travel: 'niches.quickStart.travel.label',
  'travel & lifestyle': 'niches.quickStart.travel.label',
  finance: 'niches.quickStart.finance.label',
  'personal finance': 'niches.quickStart.finance.label',
  'cinematic filmmaking': 'niches.pillars.cinematic_filmmaking',
  'visual storytelling': 'niches.pillars.visual_storytelling',
  'travel videography': 'niches.pillars.travel_videography',
  'short-form filmmaking': 'niches.pillars.short_form_filmmaking',
  'camera gear & lighting': 'niches.pillars.camera_gear_lighting',
  'color grading': 'niches.pillars.color_grading',
  'solo filmmaking': 'niches.pillars.solo_filmmaking',
  'content strategy': 'niches.pillars.content_strategy',
  'personal branding': 'niches.pillars.personal_branding',
  'ai & automation': 'niches.pillars.ai_automation',
  'strength & hypertrophy': 'niches.pillars.strength_hypertrophy',
  'nutrition & recipes': 'niches.pillars.nutrition_recipes',
  'skincare & beauty': 'niches.pillars.skincare_beauty',
  'mindset & discipline': 'niches.pillars.mindset_discipline',
  'productivity & systems': 'niches.pillars.productivity_systems',
  entrepreneurship: 'niches.pillars.entrepreneurship',
  'investing & finance': 'niches.pillars.investing_finance',
  photography: 'niches.pillars.photography',
  videography: 'niches.pillars.videography',
  storytelling: 'niches.pillars.storytelling',
  'creator growth': 'niches.pillars.creator_growth',
  'creator strategy & content systems': 'niches.pillars.creator_strategy_systems',
  'founder growth & build in public': 'niches.pillars.founder_growth_public',
  'tech, tools & product workflows': 'niches.pillars.tech_tools_workflows',
  custom: 'niches.presets.custom.label',
};

const CANONICAL_ALIAS_TO_ID: Readonly<Record<string, string>> = {
  fitness: 'fitness',
  'fitness & performance': 'fitness',
  'fitness & strength': 'fitness',
  'fitness & nutrition': 'fitness',
  marketing: 'marketing',
  'marketing & growth': 'marketing',
  business: 'business',
  'business & marketing': 'business',
  mathematics: 'mathematics',
  'mathematics & stem': 'mathematics',
  biology: 'biology',
  'biology & science': 'biology',
  saas: 'saas',
  'saas & business': 'saas',
  education: 'education',
  'education & learning': 'education',
  filmmaking: 'filmmaking',
  'filmmaking & video': 'filmmaking',
  'filmmaking & visual storytelling': 'filmmaking',
  'tech-ai': 'tech-ai',
  'ai & tech': 'tech-ai',
  cooking: 'cooking',
  'cooking & food': 'cooking',
  'cooking & recipes': 'cooking',
  beauty: 'beauty',
  'beauty & skincare': 'beauty',
  travel: 'travel',
  'travel & lifestyle': 'travel',
  finance: 'finance',
  'personal finance': 'finance',
  custom: 'custom',
};

function translateOrFallback(t: TranslatorFn, key: string, fallback: string): string {
  const translated = t(key);
  return translated && translated !== key ? translated : fallback;
}

/**
 * Resolves a canonical niche ID from a preset ID or canonical English niche label.
 * Returns `null` for arbitrary custom niches (including Russian Cyrillic or German custom entries).
 */
export function resolveCanonicalNicheId(input: string): string | null {
  const clean = String(input || '').trim().toLowerCase();
  if (!clean) return null;
  return CANONICAL_ALIAS_TO_ID[clean] ?? null;
}

const MULTI_NICHE_SEPARATOR_RE = /(\s*(?:\+|·|\||,|;|\/)\s*)/;

function translateSingleNicheWithFn(segment: string, t: TranslatorFn): string {
  const trimmed = segment.trim();
  if (!trimmed) return '';
  const key = CANONICAL_ALIAS_TO_KEY[trimmed.toLowerCase()];
  if (!key) return trimmed;
  return translateOrFallback(t, key, trimmed);
}

function translateSingleNicheActive(segment: string): string {
  const trimmed = segment.trim();
  if (!trimmed) return '';
  const key = CANONICAL_ALIAS_TO_KEY[trimmed.toLowerCase()];
  if (!key) return trimmed;
  return translateFromActiveLanguage(`common:${key}`, undefined, trimmed);
}

/**
 * Returns the localized display label for a known canonical niche ID, English preset name,
 * or multi-pillar joined string (e.g. "Cinematic Filmmaking + Visual Storytelling + Travel Videography"),
 * while passing arbitrary custom niches (including Cyrillic) through untouched.
 */
export function getLocalizedNicheLabel(canonicalOrCustom: string, t: TranslatorFn): string {
  const trimmed = String(canonicalOrCustom || '').trim();
  if (!trimmed) return '';
  const exactKey = CANONICAL_ALIAS_TO_KEY[trimmed.toLowerCase()];
  if (exactKey) {
    return translateOrFallback(t, exactKey, trimmed);
  }
  if (MULTI_NICHE_SEPARATOR_RE.test(trimmed)) {
    const parts = trimmed.split(MULTI_NICHE_SEPARATOR_RE);
    let anyTranslated = false;
    const mapped = parts.map((part, idx) => {
      if (idx % 2 === 1) return part; // preserve original separator spacing
      const localized = translateSingleNicheWithFn(part, t);
      if (localized !== part.trim()) anyTranslated = true;
      return localized;
    });
    if (anyTranslated) return mapped.join('');
  }
  return trimmed;
}

/**
 * Pure-TS isomorphic helper that translates known canonical niche/pillar presets
 * (including multi-pillar joined strings like "Cinematic Filmmaking + Visual Storytelling")
 * via the active browser UI language while returning canonical English in Node tests
 * and passing arbitrary custom user niches verbatim.
 */
export function translateNicheFromActiveLanguage(canonicalOrCustom: string): string {
  const trimmed = String(canonicalOrCustom || '').trim();
  if (!trimmed) return '';
  const exactKey = CANONICAL_ALIAS_TO_KEY[trimmed.toLowerCase()];
  if (exactKey) {
    return translateFromActiveLanguage(`common:${exactKey}`, undefined, trimmed);
  }
  if (MULTI_NICHE_SEPARATOR_RE.test(trimmed)) {
    const parts = trimmed.split(MULTI_NICHE_SEPARATOR_RE);
    let anyTranslated = false;
    const mapped = parts.map((part, idx) => {
      if (idx % 2 === 1) return part; // preserve original separator spacing
      const localized = translateSingleNicheActive(part);
      if (localized !== part.trim()) anyTranslated = true;
      return localized;
    });
    if (anyTranslated) return mapped.join('');
  }
  return trimmed;
}

export function getLocalizedNichePreset(
  id: string,
  t: TranslatorFn,
  fallback: { label: string; shortLabel: string; description: string }
): { label: string; shortLabel: string; description: string } {
  return {
    label: translateOrFallback(t, `niches.presets.${id}.label`, fallback.label),
    shortLabel: translateOrFallback(t, `niches.presets.${id}.shortLabel`, fallback.shortLabel),
    description: translateOrFallback(t, `niches.presets.${id}.description`, fallback.description),
  };
}

export function getLocalizedQuickStartPresetLabel(
  id: string,
  t: TranslatorFn,
  fallbackLabel: string
): string {
  return translateOrFallback(t, `niches.quickStart.${id}.label`, fallbackLabel);
}

export function getLocalizedFormatLabel(
  formatId: string,
  t: TranslatorFn,
  fallback?: string
): string {
  const clean = String(formatId || '').trim();
  if (!clean) return fallback ?? '';
  return translateOrFallback(t, `niches.formats.${clean}.label`, fallback ?? clean);
}

export function getLocalizedFormatDescription(
  formatId: string,
  t: TranslatorFn,
  fallback: string
): string {
  return translateOrFallback(t, `niches.formats.${formatId}.shortDesc`, fallback);
}

export function getLocalizedBusinessType(
  id: string,
  t: TranslatorFn,
  fallback: { label: string; description: string }
): { label: string; description: string } {
  return {
    label: translateOrFallback(t, `niches.businessTypes.${id}.label`, fallback.label),
    description: translateOrFallback(
      t,
      `niches.businessTypes.${id}.description`,
      fallback.description
    ),
  };
}

export function getLocalizedGrowthObjective(
  id: string,
  t: TranslatorFn,
  fallback: { label: string; shortLabel: string; description: string }
): { label: string; shortLabel: string; description: string } {
  return {
    label: translateOrFallback(t, `niches.growthObjectives.${id}.label`, fallback.label),
    shortLabel: translateOrFallback(
      t,
      `niches.growthObjectives.${id}.shortLabel`,
      fallback.shortLabel
    ),
    description: translateOrFallback(
      t,
      `niches.growthObjectives.${id}.description`,
      fallback.description
    ),
  };
}

export function getLocalizedBottleneck(
  id: string,
  t: TranslatorFn,
  fallback: { label: string; shortLabel: string; description: string }
): { label: string; shortLabel: string; description: string } {
  return {
    label: translateOrFallback(t, `niches.bottlenecks.${id}.label`, fallback.label),
    shortLabel: translateOrFallback(
      t,
      `niches.bottlenecks.${id}.shortLabel`,
      fallback.shortLabel
    ),
    description: translateOrFallback(
      t,
      `niches.bottlenecks.${id}.description`,
      fallback.description
    ),
  };
}

export function getLocalizedSpeakingCadence(
  id: string,
  t: TranslatorFn,
  fallback: { label: string; description: string }
): { label: string; description: string } {
  return {
    label: translateOrFallback(t, `niches.speakingCadence.${id}.label`, fallback.label),
    description: translateOrFallback(
      t,
      `niches.speakingCadence.${id}.description`,
      fallback.description
    ),
  };
}

const TONE_KEY_BY_CANONICAL: Readonly<Record<string, string>> = {
  'Direct & Zero-Fluff': 'direct_zero_fluff',
  'Contrarian & Sharp': 'contrarian_sharp',
  'Warm & Story-Driven': 'warm_story_driven',
  'Analytical & Data-Backed': 'analytical_data_backed',
  'High-Energy & Punchy': 'high_energy_punchy',
  'Calm & Authoritative': 'calm_authoritative',
  'Witty & Conversational': 'witty_conversational',
  'Visual & Demonstrative': 'visual_demonstrative',
};

export function getLocalizedToneLabel(canonical: string, t: TranslatorFn): string {
  const key = TONE_KEY_BY_CANONICAL[canonical];
  return key ? translateOrFallback(t, `niches.tones.${key}`, canonical) : canonical;
}

const OCCUPATION_KEY_BY_CANONICAL: Readonly<Record<string, string>> = {
  'Coach / Mentor': 'coach_mentor',
  'Educator / Teacher': 'educator_teacher',
  'Copywriter / Strategist': 'copywriter_strategist',
  'Researcher / Scientist': 'researcher_scientist',
  'Founder / Operator': 'founder_operator',
  'Marketer / Media Buyer': 'marketer_media_buyer',
  'Designer / Creative': 'designer_creative',
  'Software Engineer / Builder': 'software_engineer',
  'Filmmaker / Video Editor': 'filmmaker_editor',
  'Clinician / Health Practitioner': 'clinician_health',
  'Consultant / Advisor': 'consultant_advisor',
  'Storyteller / Host': 'storyteller_host',
};

export function getLocalizedOccupationLabel(canonical: string, t: TranslatorFn): string {
  const key = OCCUPATION_KEY_BY_CANONICAL[canonical];
  return key ? translateOrFallback(t, `niches.occupations.${key}`, canonical) : canonical;
}

const MILESTONE_KEY_BY_CANONICAL: Readonly<Record<string, string>> = {
  '0 → 10K Followers (6 mo)': 'm_0_10k',
  '10K → 50K Followers (6 mo)': 'm_10k_50k',
  '50K → 100K Followers (6–12 mo)': 'm_50k_100k',
  '100K → 500K+ Authority (12 mo)': 'm_100k_500k',
  'Revenue & Inbound Leads First': 'm_revenue_first',
};

export function getLocalizedMilestoneLabel(canonical: string, t: TranslatorFn): string {
  const key = MILESTONE_KEY_BY_CANONICAL[canonical];
  return key ? translateOrFallback(t, `niches.milestones.${key}`, canonical) : canonical;
}

const CADENCE_KEY_BY_CANONICAL: Readonly<Record<string, string>> = {
  '2–3 posts / week': 'c_2_3',
  '3–4 posts / week': 'c_3_4',
  '5 posts / week': 'c_5',
  'Daily (7 posts / week)': 'c_7',
};

export function getLocalizedWeeklyCadenceLabel(canonical: string, t: TranslatorFn): string {
  const key = CADENCE_KEY_BY_CANONICAL[canonical];
  return key ? translateOrFallback(t, `niches.cadences.${key}`, canonical) : canonical;
}

export function getLocalizedContentLanguageLabel(
  canonicalLanguage: string,
  t: TranslatorFn
): string {
  const clean = String(canonicalLanguage || '').trim().toLowerCase();
  if (!clean) return '';
  return translateOrFallback(t, `niches.contentLanguages.${clean}`, canonicalLanguage);
}
