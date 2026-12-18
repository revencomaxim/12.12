export interface OnboardingQuickStartPreset {
  id: string;
  label: string;
  primaryNiche: string;
  secondaryNiches: string[];
  brandSummary: string;
  targetAudience: string;
  voiceAndTone: string;
  businessModelAndOffer: string;
  tabooWords: string[];
}

export const ONBOARDING_QUICK_START_PRESETS: readonly OnboardingQuickStartPreset[] = [
  {
    id: 'fitness',
    label: 'Fitness & Nutrition',
    primaryNiche: 'Fitness & Strength',
    secondaryNiches: ['Nutrition & Habits'],
    brandSummary: 'Practical strength and nutrition creator sharing actionable daily training tips',
    targetAudience: 'Busy people looking for sustainable workouts and simple nutrition habits',
    voiceAndTone: 'Direct, encouraging, zero-fluff, evidence-backed',
    businessModelAndOffer: 'Coaching, workout programs, and personal brand growth',
    tabooWords: ['game-changer', 'unlock', 'secret hack'],
  },
  {
    id: 'business',
    label: 'Business & Marketing',
    primaryNiche: 'Business & Marketing',
    secondaryNiches: ['Founder Storytelling'],
    brandSummary: 'Founder and operator sharing clear breakdowns on growth, offers, and strategy',
    targetAudience: 'Founders, freelancers, and small business owners scaling online',
    voiceAndTone: 'Sharp, specific, proof-driven, conversational',
    businessModelAndOffer: 'Services, products, or consulting',
    tabooWords: ['crush it', 'hustle', '10x overnight'],
  },
  {
    id: 'tech-ai',
    label: 'AI & Tech',
    primaryNiche: 'AI & Tech',
    secondaryNiches: ['Productivity Workflows'],
    brandSummary: 'Builder breaking down practical AI tools, software, and modern workflows',
    targetAudience: 'Creators, builders, and professionals saving hours with practical tech',
    voiceAndTone: 'Clear, curious, demo-first, jargon-free',
    businessModelAndOffer: 'Digital products, SaaS, or sponsorships',
    tabooWords: ['mind-blowing', 'game-changer', 'revolutionize'],
  },
  {
    id: 'cooking',
    label: 'Cooking & Food',
    primaryNiche: 'Cooking & Recipes',
    secondaryNiches: ['Kitchen Craft'],
    brandSummary: 'Home chef sharing fast, flavor-packed recipes and visual cooking breakdowns',
    targetAudience: 'Everyday home cooks looking for repeatable meals with big flavor',
    voiceAndTone: 'Warm, sensory, concise, punchy',
    businessModelAndOffer: 'Recipe guides, brand partnerships, and audience growth',
    tabooWords: ['delve', 'elevate your palate'],
  },
  {
    id: 'beauty',
    label: 'Beauty & Skincare',
    primaryNiche: 'Beauty & Skincare',
    secondaryNiches: ['Daily Routines'],
    brandSummary: 'Creator sharing honest product tests, routines, and visual tutorials',
    targetAudience: 'Viewers looking for trustworthy routines and real-world results',
    voiceAndTone: 'Honest, relatable, clear, aesthetic',
    businessModelAndOffer: 'Brand deals, affiliate recommendations, or own product line',
    tabooWords: ['holy grail', 'obsessed literally'],
  },
  {
    id: 'travel',
    label: 'Travel & Lifestyle',
    primaryNiche: 'Travel & Lifestyle',
    secondaryNiches: ['Visual Storytelling'],
    brandSummary: 'Storyteller capturing memorable places, honest guides, and daily lifestyle routines',
    targetAudience: 'Explorers and modern creators looking for authentic itineraries and inspiration',
    voiceAndTone: 'Grounded, vivid, personal, unhurried',
    businessModelAndOffer: 'Brand collaborations, guides, and audience building',
    tabooWords: ['hidden gem alert', 'wanderlust'],
  },
  {
    id: 'finance',
    label: 'Personal Finance',
    primaryNiche: 'Personal Finance',
    secondaryNiches: ['Career & Investing'],
    brandSummary: 'Educator simplifying money decisions, saving systems, and career growth',
    targetAudience: 'Young professionals building financial clarity without hype',
    voiceAndTone: 'Calm, trustworthy, numbers-first, plain-English',
    businessModelAndOffer: 'Education, newsletter, or financial coaching',
    tabooWords: ['get rich quick', 'guaranteed'],
  },
  {
    id: 'filmmaking',
    label: 'Filmmaking & Video',
    primaryNiche: 'Filmmaking & Video',
    secondaryNiches: ['Visual Storytelling'],
    brandSummary: 'Creator breaking down camera craft, lighting, and high-retention editing',
    targetAudience: 'Creators and videographers leveling up visual storytelling',
    voiceAndTone: 'Craft-focused, concise, practical, visual-first',
    businessModelAndOffer: 'Courses, creative services, or brand partnerships',
    tabooWords: ['cinematic masterpiece', 'game-changer'],
  },
];

export function findOnboardingQuickStartPreset(
  presetId: string | null | undefined
): OnboardingQuickStartPreset | null {
  if (!presetId) return null;
  return ONBOARDING_QUICK_START_PRESETS.find((p) => p.id === presetId) ?? null;
}

export function buildQuickStartDnaPayload(
  preset: OnboardingQuickStartPreset,
  language = 'English'
) {
  return {
    primaryNiche: preset.primaryNiche,
    secondaryNiches: [...preset.secondaryNiches],
    nicheAllocationMode: 'weighted' as const,
    brandSummary: preset.brandSummary,
    businessModelAndOffer: preset.businessModelAndOffer,
    targetAudience: preset.targetAudience,
    contentOutputLanguage: language.trim() || 'English',
    voiceAndTone: preset.voiceAndTone,
    gearFormat: '',
    tabooWords: [...preset.tabooWords],
    extraNotes: '',
    instagramHandle: '',
    detectedFormats: [],
    topWinnerHighlights: [],
  };
}
