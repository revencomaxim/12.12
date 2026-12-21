/**
 * Single-Source Public EUR Pricing & Offer Catalog for Landing Page & AuthModal.
 *
 * Strictly mirrors `server/planCatalog.ts` (EUR currency, exact cent amounts, credit allowances,
 * Brain V2 tool-step caps, Top-Up packs, and metered tool weights). Validated 1-to-1 by
 * `src/utils/publicPricingCatalog.test.ts` so public marketing copy can never drift from Stripe billing.
 */

export type PublicPlanTier = 'free' | 'starter' | 'pro' | 'studio';
export type PublicBillingCycle = 'monthly' | 'yearly';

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
  monthlyCredits: number;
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
    monthlyCredits: 0,
    starterLifetimeCredits: PUBLIC_FREE_STARTER_CREDITS,
    brainMaxToolSteps: 1,
    ctaLabel: 'Start Free (30 Credits)',
    highlights: [
      '30 one-time starter credits (never expire)',
      'Cached VideoRadar outlier feed',
      'Express Adapt across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'Brain V2 up to 1 tool step / turn',
    ],
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    tagline: 'For solo creators posting weekly — live scouting, scripts, and shot lists.',
    currency: 'eur',
    monthlyPriceCents: 999,
    yearlyPriceCents: 9600,
    yearlyEffectiveMonthlyCents: 800,
    monthlyCredits: 180,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 4,
    ctaLabel: 'Start with Starter',
    highlights: [
      '180 monthly credits (refreshed every month)',
      'Live fresh VideoRadar niche scouting',
      'Express Adapt across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'Brain V2 up to 4 tool steps / turn',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    tagline: 'For growing creators publishing consistently across every format.',
    currency: 'eur',
    featured: true,
    badge: 'Most Creators Pick Pro',
    monthlyPriceCents: 1999,
    yearlyPriceCents: 21588,
    yearlyEffectiveMonthlyCents: 1799,
    monthlyCredits: 450,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 6,
    ctaLabel: 'Start with Pro',
    highlights: [
      '450 monthly credits (refreshed every month)',
      'Full AI Agent Board, Carousels & Creator DNA',
      '2K Pro Visual Studio frames & 9:16 storyboards',
      'Unlimited 0 cr Local Video Editor',
      'Brain V2 up to 6 tool steps / turn',
    ],
  },
  studio: {
    tier: 'studio',
    name: 'Studio',
    tagline: 'For daily creators & high-volume multi-brand video production.',
    currency: 'eur',
    monthlyPriceCents: 4999,
    yearlyPriceCents: 47988,
    yearlyEffectiveMonthlyCents: 3999,
    monthlyCredits: 1300,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: 8,
    ctaLabel: 'Start with Studio',
    highlights: [
      '1,300 monthly credits (refreshed every month)',
      'Multi-brand Creator DNA profiles',
      'Priority generation across all 11 video formats',
      'Unlimited 0 cr Local Video Editor',
      'Brain V2 up to 8 tool steps / turn',
    ],
  },
});

export const PUBLIC_PLAN_ORDER: readonly PublicPlanTier[] = ['free', 'starter', 'pro', 'studio'];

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
} {
  const plan = PUBLIC_PLANS[tier];
  if (tier === 'free') {
    return {
      primaryPrice: '€0',
      periodSuffix: 'forever',
      billingSubline: '30 starter credits · no card required',
    };
  }
  if (billingCycle === 'yearly') {
    const monthlyEquiv = formatEurCents(plan.yearlyEffectiveMonthlyCents);
    const yearlyTotal = formatEurCents(plan.yearlyPriceCents, { trimWholeEuros: true });
    return {
      primaryPrice: monthlyEquiv,
      periodSuffix: '/mo',
      billingSubline: `billed ${yearlyTotal}/yr`,
    };
  }
  return {
    primaryPrice: formatEurCents(plan.monthlyPriceCents),
    periodSuffix: '/mo',
    billingSubline: 'billed monthly · cancel anytime',
  };
}
