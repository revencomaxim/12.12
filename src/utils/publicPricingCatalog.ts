/**
 * Single-Source Public EUR Pricing & Offer Catalog for Landing Page & AuthModal.
 *
 * Strictly mirrors `server/planCatalog.ts` (EUR currency, exact cent amounts, credit allowances,
 * Brain V2 tool-step caps, Top-Up packs, and metered tool weights). Validated 1-to-1 by
 * `src/utils/publicPricingCatalog.test.ts` so public marketing copy can never drift from Stripe billing.
 */

export type PublicPlanTier = 'free' | 'starter' | 'pro' | 'studio';
export type PaidPublicPlanTier = Exclude<PublicPlanTier, 'free'>;
export type PublicBillingCycle = 'monthly' | 'yearly';

export const PUBLIC_ROLLOVER_LABEL = 'Monthly credits refresh every 30 days · Top-up credits never expire';
export const PUBLIC_YEARLY_PROMO_LABEL = '2+ months free';

export interface PublicPlanOffer {
  tier: PublicPlanTier;
  name: string;
  tagline: string;
  currency: 'eur';
  featured?: boolean;
  badge?: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  yearlyEffectiveMonthlyCents: number;
  monthlyPriceEur: number;
  yearlyTotalEur: number;
  yearlyMonthlyEquivalentEur: number;
  yearlySavingsEur: number;
  yearlyPromoBadge: string | null;
  monthlyCredits: number;
  outputTranslation: string;
  rolloverLabel: string | null;
  monthlyLookupKey: 'starter_monthly' | 'pro_monthly' | 'studio_monthly' | null;
  yearlyLookupKey: 'starter_yearly' | 'pro_yearly' | 'studio_yearly' | null;
  starterLifetimeCredits: number;
  brainMaxToolSteps: number;
  ctaLabel: string;
  highlights: readonly string[];
}

export interface PublicTopupOffer {
  lookupKey: 'topup_250' | 'topup_600';
  label: string;
  credits: number;
  currency: 'eur';
  unitAmountCents: number;
  description: string;
}

export interface PublicCreditReceiptItem {
  id: string;
  label: string;
  credits: number;
  creditsDisplay: string;
  note: string;
}

export const PUBLIC_FREE_STARTER_CREDITS = 30;

export const PUBLIC_TOOL_CREDIT_COSTS = Object.freeze({
  expressAdapt: 5,
  expressAdaptWithBreakdownOffset: 3,
  deepVisualBreakdown: 2,
  storyboardFrame: 5,
  radarManualPull: 3,
  brainTurn: 3,
  visualImage2k: 15,
  localVideoEditor: 0,
  teleprompterAndChecklists: 0,
  cachedRadar: 0,
});

export function formatEurCents(
  cents: number,
  options?: { trimWholeEuros?: boolean }
): string {
  if (cents <= 0) return '€0';
  const euros = cents / 100;
  if (options?.trimWholeEuros && cents % 100 === 0) {
    return `€${Math.round(euros)}`;
  }
  return `€${euros.toFixed(2)}`;
}

export const PUBLIC_PLANS: Readonly<Record<PublicPlanTier, PublicPlanOffer>> = Object.freeze({
  free: {
    tier: 'free',
    name: 'Free',
    tagline: 'Try the full studio flow with 30 starter credits — no credit card required.',
    currency: 'eur',
    monthlyPriceCents: 0,
    yearlyPriceCents: 0,
    yearlyEffectiveMonthlyCents: 0,
    monthlyPriceEur: 0,
    yearlyTotalEur: 0,
    yearlyMonthlyEquivalentEur: 0,
    yearlySavingsEur: 0,
    yearlyPromoBadge: null,
    monthlyCredits: 0,
    outputTranslation: 'Up to 6 full Reels free',
    rolloverLabel: null,
    monthlyLookupKey: null,
    yearlyLookupKey: null,
    starterLifetimeCredits: PUBLIC_FREE_STARTER_CREDITS,
    brainMaxToolSteps: 1,
    ctaLabel: 'Start Free (30 Credits)',
    highlights: [
      '30 one-time starter credits (never expire)',
      'Cached Explore outlier feed',
      'Express Adapt across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'AI Coach up to 1 tool step / turn',
    ],
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    tagline: 'For solo creators posting weekly — live scouting, scripts, and shot lists.',
    currency: 'eur',
    monthlyPriceCents: 1900,
    yearlyPriceCents: 18000,
    yearlyEffectiveMonthlyCents: 1500,
    monthlyPriceEur: 19,
    yearlyTotalEur: 180,
    yearlyMonthlyEquivalentEur: 15,
    yearlySavingsEur: 48,
    yearlyPromoBadge: PUBLIC_YEARLY_PROMO_LABEL,
    monthlyCredits: 50,
    outputTranslation: '~15 full Reels/mo',
    rolloverLabel: PUBLIC_ROLLOVER_LABEL,
    monthlyLookupKey: 'starter_monthly',
    yearlyLookupKey: 'starter_yearly',
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 4,
    ctaLabel: 'Start with Starter',
    highlights: [
      '50 monthly credits (~15 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'Live fresh Explore niche scouting',
      'Express Adapt across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'AI Coach up to 4 tool steps / turn',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Creator Pro',
    tagline: 'For growing creators publishing consistently across every format.',
    currency: 'eur',
    featured: true,
    badge: 'Recommended',
    monthlyPriceCents: 3900,
    yearlyPriceCents: 38400,
    yearlyEffectiveMonthlyCents: 3200,
    monthlyPriceEur: 39,
    yearlyTotalEur: 384,
    yearlyMonthlyEquivalentEur: 32,
    yearlySavingsEur: 84,
    yearlyPromoBadge: PUBLIC_YEARLY_PROMO_LABEL,
    monthlyCredits: 180,
    outputTranslation: '~50 full Reels/mo',
    rolloverLabel: PUBLIC_ROLLOVER_LABEL,
    monthlyLookupKey: 'pro_monthly',
    yearlyLookupKey: 'pro_yearly',
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 6,
    ctaLabel: 'Start with Creator Pro',
    highlights: [
      '180 monthly credits (~50 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'Full Strategy Board, Carousels & Your Style',
      '2K Pro Shot List frames & 9:16 storyboards',
      'Unlimited 0 cr Local Video Editor',
      'AI Coach up to 6 tool steps / turn',
    ],
  },
  studio: {
    tier: 'studio',
    name: 'Studio',
    tagline: 'For daily creators & high-volume multi-brand video production.',
    currency: 'eur',
    monthlyPriceCents: 8900,
    yearlyPriceCents: 88800,
    yearlyEffectiveMonthlyCents: 7400,
    monthlyPriceEur: 89,
    yearlyTotalEur: 888,
    yearlyMonthlyEquivalentEur: 74,
    yearlySavingsEur: 180,
    yearlyPromoBadge: PUBLIC_YEARLY_PROMO_LABEL,
    monthlyCredits: 600,
    outputTranslation: '~160 full Reels/mo',
    rolloverLabel: PUBLIC_ROLLOVER_LABEL,
    monthlyLookupKey: 'studio_monthly',
    yearlyLookupKey: 'studio_yearly',
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 8,
    ctaLabel: 'Start with Studio',
    highlights: [
      '600 monthly credits (~160 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'Multi-brand Your Style profiles',
      'Priority generation across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'AI Coach up to 8 tool steps / turn',
    ],
  },
});

export const PUBLIC_PLAN_ORDER: readonly PublicPlanTier[] = ['free', 'starter', 'pro', 'studio'];
export const PUBLIC_PAID_PLAN_ORDER: readonly PaidPublicPlanTier[] = ['starter', 'pro', 'studio'];

export function monthlyPriceEur(tier: PublicPlanTier): number {
  return PUBLIC_PLANS[tier].monthlyPriceEur;
}

export function yearlyTotalEur(tier: PublicPlanTier): number {
  return PUBLIC_PLANS[tier].yearlyTotalEur;
}

export function yearlyMonthlyEquivalentEur(tier: PublicPlanTier): number {
  return PUBLIC_PLANS[tier].yearlyMonthlyEquivalentEur;
}

export function yearlySavingsEur(tier: PublicPlanTier): number {
  return PUBLIC_PLANS[tier].yearlySavingsEur;
}

export function monthlyCredits(tier: PublicPlanTier): number {
  return PUBLIC_PLANS[tier].monthlyCredits;
}

export function outputTranslation(tier: PublicPlanTier): string {
  return PUBLIC_PLANS[tier].outputTranslation;
}

export function rolloverLabel(tier: PublicPlanTier): string {
  return PUBLIC_PLANS[tier].rolloverLabel ?? '';
}

export const PUBLIC_TOPUP_PACKS: readonly PublicTopupOffer[] = Object.freeze([
  {
    lookupKey: 'topup_250',
    label: '+250 cr',
    credits: 250,
    currency: 'eur',
    unitAmountCents: 699,
    description: 'Never expire · spent only after your monthly pool',
  },
  {
    lookupKey: 'topup_600',
    label: '+600 cr',
    credits: 600,
    currency: 'eur',
    unitAmountCents: 1499,
    description: 'Never expire · spent only after your monthly pool',
  },
]);

export const PUBLIC_CREDIT_RECEIPT: readonly PublicCreditReceiptItem[] = Object.freeze([
  {
    id: 'express_adapt',
    label: 'Express Adapt (any of 11 formats)',
    credits: PUBLIC_TOOL_CREDIT_COSTS.expressAdapt,
    creditsDisplay: `${PUBLIC_TOOL_CREDIT_COSTS.expressAdapt} cr`,
    note: `Drops to ${PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset} cr if you already ran a Deep Visual Breakdown on that Reel.`,
  },
  {
    id: 'deep_breakdown',
    label: 'Deep Visual Breakdown',
    credits: PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown,
    creditsDisplay: `${PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown} cr`,
    note: 'Frame-by-frame pacing, hooks, framing, and retention analysis.',
  },
  {
    id: 'storyboard_frame',
    label: '9:16 Storyboard Reference Frame',
    credits: PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame,
    creditsDisplay: `${PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame} cr`,
    note: 'Optional per-shot camera still or director sketch inside Shot Lists & Storyboards.',
  },
  {
    id: 'zero_credit_tools',
    label: 'Local Video Editor, Teleprompter, On-Set Checklists & Cached Radar',
    credits: 0,
    creditsDisplay: '0 cr',
    note: 'Unlimited on every plan — including Free.',
  },
]);

export interface PublicAntiAnxietyGuarantee {
  id: string;
  title: string;
  summary: string;
}

export const PUBLIC_ANTI_ANXIETY_GUARANTEES: readonly PublicAntiAnxietyGuarantee[] = Object.freeze([
  {
    id: 'credit_receipt',
    title: 'Plain-English Credit Receipt',
    summary: `Express Adapt: ${PUBLIC_TOOL_CREDIT_COSTS.expressAdapt} cr · Deep Visual Breakdown: ${PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown} cr · 9:16 Storyboard Frame: ${PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame} cr · Local Video Editor, Teleprompter, On-Set Checklists & Cached Radar: 0 cr.`,
  },
  {
    id: 'breakdown_offset',
    title: 'Zero-Double-Charge Breakdown Offset',
    summary: `Paid ${PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown} cr for a Deep Visual Breakdown? Adapting that same Reel automatically drops from ${PUBLIC_TOOL_CREDIT_COSTS.expressAdapt} cr to ${PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset} cr — you never pay twice for the same Reel.`,
  },
  {
    id: 'refund_shield',
    title: 'Automatic Refund Shield',
    summary:
      'If an AI generation or scrape run fails on our side, the exact credit bucket (monthly or top-up) is refunded instantly with a clear "No credits were charged." notice.',
  },
]);

export function getPublicPlanDisplayPrice(
  tier: PublicPlanTier,
  billingCycle: PublicBillingCycle
): {
  primaryPrice: string;
  periodSuffix: string;
  billingSubline: string;
  savingsLabel: string | null;
} {
  const plan = PUBLIC_PLANS[tier];
  if (tier === 'free') {
    return {
      primaryPrice: '€0',
      periodSuffix: 'forever',
      billingSubline: '30 starter credits · no card required',
      savingsLabel: null,
    };
  }
  if (billingCycle === 'yearly') {
    const monthlyEquiv = formatEurCents(plan.yearlyEffectiveMonthlyCents, { trimWholeEuros: true });
    const yearlyTotal = formatEurCents(plan.yearlyPriceCents, { trimWholeEuros: true });
    const savingsLabel = `Save €${plan.yearlySavingsEur}/yr`;
    return {
      primaryPrice: monthlyEquiv,
      periodSuffix: '/mo',
      billingSubline: `billed ${yearlyTotal}/yr · ${savingsLabel}`,
      savingsLabel,
    };
  }
  return {
    primaryPrice: formatEurCents(plan.monthlyPriceCents, { trimWholeEuros: true }),
    periodSuffix: '/mo',
    billingSubline: 'billed monthly · cancel anytime',
    savingsLabel: null,
  };
}
