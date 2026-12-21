/**
 * Single Source of Truth for YouTuMax EUR Billing Catalog, Stripe Price Env Mapping,
 * Tool Credit Weights, and Brain V2 Tier Step Caps.
 *
 * SECURITY: Never trust prices, lookup amounts, or credit grants sent by client requests.
 * Always resolve Stripe Price IDs and credit quantities strictly through this module.
 */

export type PlanTier = 'free' | 'starter' | 'pro' | 'studio';
export type PaidPlanTier = Exclude<PlanTier, 'free'>;
export type BillingInterval = 'none' | 'monthly' | 'yearly';
export type PaidBillingInterval = Exclude<BillingInterval, 'none'>;
export type SubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled';

export type SubscriptionLookupKey =
  | 'starter_monthly'
  | 'starter_yearly'
  | 'pro_monthly'
  | 'pro_yearly'
  | 'studio_monthly'
  | 'studio_yearly';

export type TopupLookupKey = 'topup_250' | 'topup_600';

export type BillingLookupKey = SubscriptionLookupKey | TopupLookupKey;

export type CreditActionKey =
  | 'voice_transcribe'
  | 'script_quick_rewrite'
  | 'rough_cut_ai'
  | 'reel_deep_analyze'
  | 'radar_manual_pull'
  | 'brain_turn'
  | 'script_generate'
  | 'visual_image_1k'
  | 'storyboard_frame'
  | 'visual_image_2k';

export const FREE_STARTER_LIFETIME_CREDITS = 30;

export const TOOL_CREDIT_WEIGHTS: Readonly<Record<CreditActionKey, number>> = Object.freeze({
  voice_transcribe: 1,
  script_quick_rewrite: 1,
  rough_cut_ai: 2,
  reel_deep_analyze: 2,
  radar_manual_pull: 3,
  brain_turn: 3,
  script_generate: 5,
  visual_image_1k: 5,
  storyboard_frame: 5,
  visual_image_2k: 15,
});

export const BRAIN_MAX_TOOL_STEPS_BY_TIER: Readonly<Record<PlanTier, number>> = Object.freeze({
  free: 1,
  starter: 4,
  pro: 6,
  studio: 8,
});

export interface SubscriptionPlanSpec {
  tier: PlanTier;
  name: string;
  tagline: string;
  currency: 'eur';
  monthlyCredits: number;
  starterLifetimeCredits: number;
  brainMaxToolSteps: number;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  yearlyEffectiveMonthlyCents: number;
  monthlyLookupKey: SubscriptionLookupKey | null;
  yearlyLookupKey: SubscriptionLookupKey | null;
  monthlyEnvKey: string | null;
  yearlyEnvKey: string | null;
  highlights: readonly string[];
}

export interface TopupPackSpec {
  lookupKey: TopupLookupKey;
  name: string;
  credits: number;
  currency: 'eur';
  unitAmountCents: number;
  envKey: string;
}

export const PLAN_CATALOG: Readonly<Record<PlanTier, SubscriptionPlanSpec>> = Object.freeze({
  free: {
    tier: 'free',
    name: 'Free',
    tagline: 'Try YouTuMax with 30 one-time starter credits — no card required.',
    currency: 'eur',
    monthlyCredits: 0,
    starterLifetimeCredits: FREE_STARTER_LIFETIME_CREDITS,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.free,
    monthlyPriceCents: 0,
    yearlyPriceCents: 0,
    yearlyEffectiveMonthlyCents: 0,
    monthlyLookupKey: null,
    yearlyLookupKey: null,
    monthlyEnvKey: null,
    yearlyEnvKey: null,
    highlights: [
      '30 one-time starter credits (never expire)',
      'Brain V2 up to 1 tool step per turn',
      'Upgrade or buy credit packs anytime',
    ],
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    tagline: 'For solo creators posting weekly — VideoRadar, Vault, Script Studio & Pipeline.',
    currency: 'eur',
    monthlyCredits: 180,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.starter,
    monthlyPriceCents: 999,
    yearlyPriceCents: 9600,
    yearlyEffectiveMonthlyCents: 800,
    monthlyLookupKey: 'starter_monthly',
    yearlyLookupKey: 'starter_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_STARTER_MONTHLY',
    yearlyEnvKey: 'STRIPE_PRICE_STARTER_YEARLY',
    highlights: [
      '180 monthly credits (refreshed every month)',
      'Brain V2 up to 4 tool steps per turn',
      'VideoRadar, Vault, Script Studio & Pipeline',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    tagline: 'For growing creators publishing consistently — AI Agent Board, Carousels & Creator DNA.',
    currency: 'eur',
    monthlyCredits: 450,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.pro,
    monthlyPriceCents: 1999,
    yearlyPriceCents: 21588,
    yearlyEffectiveMonthlyCents: 1799,
    monthlyLookupKey: 'pro_monthly',
    yearlyLookupKey: 'pro_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_PRO_MONTHLY',
    yearlyEnvKey: 'STRIPE_PRICE_PRO_YEARLY',
    highlights: [
      '450 monthly credits (refreshed every month)',
      'Brain V2 up to 6 tool steps per turn',
      'AI Agent Board, Carousels & Creator DNA',
    ],
  },
  studio: {
    tier: 'studio',
    name: 'Studio',
    tagline: 'For daily creators & high-volume production — multi-brand studio & priority AI.',
    currency: 'eur',
    monthlyCredits: 1300,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.studio,
    monthlyPriceCents: 4999,
    yearlyPriceCents: 47988,
    yearlyEffectiveMonthlyCents: 3999,
    monthlyLookupKey: 'studio_monthly',
    yearlyLookupKey: 'studio_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_STUDIO_MONTHLY',
    yearlyEnvKey: 'STRIPE_PRICE_STUDIO_YEARLY',
    highlights: [
      '1,300 monthly credits (refreshed every month)',
      'Brain V2 up to 8 tool steps per turn',
      'Multi-brand studio & priority generation capacity',
    ],
  },
});

export const TOPUP_PACK_CATALOG: Readonly<Record<TopupLookupKey, TopupPackSpec>> = Object.freeze({
  topup_250: {
    lookupKey: 'topup_250',
    name: '+250 Credits Pack',
    credits: 250,
    currency: 'eur',
    unitAmountCents: 699,
    envKey: 'STRIPE_PRICE_TOPUP_250',
  },
  topup_600: {
    lookupKey: 'topup_600',
    name: '+600 Credits Pack',
    credits: 600,
    currency: 'eur',
    unitAmountCents: 1499,
    envKey: 'STRIPE_PRICE_TOPUP_600',
  },
});

export interface ResolvedSubscriptionSku {
  kind: 'subscription';
  lookupKey: SubscriptionLookupKey;
  planTier: PaidPlanTier;
  billingInterval: PaidBillingInterval;
  monthlyCredits: number;
  currency: 'eur';
  unitAmountCents: number;
  envKey: string;
  stripePriceId: string;
}

export interface ResolvedTopupSku {
  kind: 'topup';
  lookupKey: TopupLookupKey;
  credits: number;
  currency: 'eur';
  unitAmountCents: number;
  envKey: string;
  stripePriceId: string;
}

export type ResolvedBillingSku = ResolvedSubscriptionSku | ResolvedTopupSku;

interface SubscriptionLookupMeta {
  lookupKey: SubscriptionLookupKey;
  planTier: PaidPlanTier;
  billingInterval: PaidBillingInterval;
  monthlyCredits: number;
  unitAmountCents: number;
  envKey: string;
}

const SUBSCRIPTION_LOOKUP_MAP: Readonly<Record<SubscriptionLookupKey, SubscriptionLookupMeta>> =
  Object.freeze({
    starter_monthly: {
      lookupKey: 'starter_monthly',
      planTier: 'starter',
      billingInterval: 'monthly',
      monthlyCredits: PLAN_CATALOG.starter.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.starter.monthlyPriceCents,
      envKey: 'STRIPE_PRICE_STARTER_MONTHLY',
    },
    starter_yearly: {
      lookupKey: 'starter_yearly',
      planTier: 'starter',
      billingInterval: 'yearly',
      monthlyCredits: PLAN_CATALOG.starter.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.starter.yearlyPriceCents,
      envKey: 'STRIPE_PRICE_STARTER_YEARLY',
    },
    pro_monthly: {
      lookupKey: 'pro_monthly',
      planTier: 'pro',
      billingInterval: 'monthly',
      monthlyCredits: PLAN_CATALOG.pro.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.pro.monthlyPriceCents,
      envKey: 'STRIPE_PRICE_PRO_MONTHLY',
    },
    pro_yearly: {
      lookupKey: 'pro_yearly',
      planTier: 'pro',
      billingInterval: 'yearly',
      monthlyCredits: PLAN_CATALOG.pro.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.pro.yearlyPriceCents,
      envKey: 'STRIPE_PRICE_PRO_YEARLY',
    },
    studio_monthly: {
      lookupKey: 'studio_monthly',
      planTier: 'studio',
      billingInterval: 'monthly',
      monthlyCredits: PLAN_CATALOG.studio.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.studio.monthlyPriceCents,
      envKey: 'STRIPE_PRICE_STUDIO_MONTHLY',
    },
    studio_yearly: {
      lookupKey: 'studio_yearly',
      planTier: 'studio',
      billingInterval: 'yearly',
      monthlyCredits: PLAN_CATALOG.studio.monthlyCredits,
      unitAmountCents: PLAN_CATALOG.studio.yearlyPriceCents,
      envKey: 'STRIPE_PRICE_STUDIO_YEARLY',
    },
  });

function cleanEnvPriceId(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('price_')) return '';
  return trimmed;
}

export function isPlanTier(value: unknown): value is PlanTier {
  return value === 'free' || value === 'starter' || value === 'pro' || value === 'studio';
}

export function isPaidPlanTier(value: unknown): value is PaidPlanTier {
  return value === 'starter' || value === 'pro' || value === 'studio';
}

export function isSubscriptionLookupKey(value: unknown): value is SubscriptionLookupKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SUBSCRIPTION_LOOKUP_MAP, value);
}

export function isTopupLookupKey(value: unknown): value is TopupLookupKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TOPUP_PACK_CATALOG, value);
}

export function getCreditWeightForAction(actionKey: CreditActionKey): number {
  return TOOL_CREDIT_WEIGHTS[actionKey];
}

export function getBrainMaxToolSteps(planTier: PlanTier): number {
  return BRAIN_MAX_TOOL_STEPS_BY_TIER[planTier] ?? BRAIN_MAX_TOOL_STEPS_BY_TIER.free;
}

export function getMonthlyCreditCapForTier(planTier: PlanTier): number {
  return PLAN_CATALOG[planTier]?.monthlyCredits ?? 0;
}

/**
 * Resolves a subscription lookupKey strictly against server Doppler env vars.
 * Returns null if the lookupKey is invalid or its STRIPE_PRICE_* env var is missing.
 */
export function resolveSubscriptionSku(
  lookupKey: string,
  env: Record<string, string | undefined> = process.env
): ResolvedSubscriptionSku | null {
  if (!isSubscriptionLookupKey(lookupKey)) return null;
  const meta = SUBSCRIPTION_LOOKUP_MAP[lookupKey];
  const stripePriceId = cleanEnvPriceId(env[meta.envKey]);
  if (!stripePriceId) return null;
  return {
    kind: 'subscription',
    lookupKey: meta.lookupKey,
    planTier: meta.planTier,
    billingInterval: meta.billingInterval,
    monthlyCredits: meta.monthlyCredits,
    currency: 'eur',
    unitAmountCents: meta.unitAmountCents,
    envKey: meta.envKey,
    stripePriceId,
  };
}

/**
 * Resolves a one-time top-up lookupKey strictly against server Doppler env vars.
 * Returns null if the lookupKey is invalid or its STRIPE_PRICE_TOPUP_* env var is missing.
 */
export function resolveTopupSku(
  lookupKey: string,
  env: Record<string, string | undefined> = process.env
): ResolvedTopupSku | null {
  if (!isTopupLookupKey(lookupKey)) return null;
  const spec = TOPUP_PACK_CATALOG[lookupKey];
  const stripePriceId = cleanEnvPriceId(env[spec.envKey]);
  if (!stripePriceId) return null;
  return {
    kind: 'topup',
    lookupKey: spec.lookupKey,
    credits: spec.credits,
    currency: 'eur',
    unitAmountCents: spec.unitAmountCents,
    envKey: spec.envKey,
    stripePriceId,
  };
}

/**
 * Resolves a Stripe Price ID (or Stripe lookup_key / product metadata fallback)
 * back to our canonical PlanTier + BillingInterval + monthlyCredits cap.
 */
export function resolveSubscriptionPlanFromStripe(
  params: {
    priceId?: string | null;
    lookupKey?: string | null;
    productPlanTier?: string | null;
    recurringInterval?: string | null;
  },
  env: Record<string, string | undefined> = process.env
): {
  planTier: PaidPlanTier;
  billingInterval: PaidBillingInterval;
  monthlyCredits: number;
  lookupKey: SubscriptionLookupKey;
} | null {
  const cleanPriceId = typeof params.priceId === 'string' ? params.priceId.trim() : '';
  if (cleanPriceId) {
    for (const meta of Object.values(SUBSCRIPTION_LOOKUP_MAP)) {
      if (cleanEnvPriceId(env[meta.envKey]) === cleanPriceId) {
        return {
          planTier: meta.planTier,
          billingInterval: meta.billingInterval,
          monthlyCredits: meta.monthlyCredits,
          lookupKey: meta.lookupKey,
        };
      }
    }
  }

  const cleanLookup = typeof params.lookupKey === 'string' ? params.lookupKey.trim() : '';
  if (isSubscriptionLookupKey(cleanLookup)) {
    const meta = SUBSCRIPTION_LOOKUP_MAP[cleanLookup];
    return {
      planTier: meta.planTier,
      billingInterval: meta.billingInterval,
      monthlyCredits: meta.monthlyCredits,
      lookupKey: meta.lookupKey,
    };
  }

  const tierRaw = typeof params.productPlanTier === 'string' ? params.productPlanTier.trim().toLowerCase() : '';
  if (isPaidPlanTier(tierRaw)) {
    const intervalRaw =
      typeof params.recurringInterval === 'string' ? params.recurringInterval.trim().toLowerCase() : '';
    const billingInterval: PaidBillingInterval =
      intervalRaw === 'year' || intervalRaw === 'yearly' ? 'yearly' : 'monthly';
    const lookupKey = `${tierRaw}_${billingInterval}` as SubscriptionLookupKey;
    return {
      planTier: tierRaw,
      billingInterval,
      monthlyCredits: PLAN_CATALOG[tierRaw].monthlyCredits,
      lookupKey,
    };
  }

  return null;
}

/**
 * Resolves a one-time top-up grant strictly from server catalog using lookupKey or Stripe Price ID.
 */
export function resolveTopupPackFromStripe(
  params: {
    lookupKey?: string | null;
    priceId?: string | null;
  },
  env: Record<string, string | undefined> = process.env
): TopupPackSpec | null {
  const cleanLookup = typeof params.lookupKey === 'string' ? params.lookupKey.trim() : '';
  if (isTopupLookupKey(cleanLookup)) {
    return TOPUP_PACK_CATALOG[cleanLookup];
  }

  const cleanPriceId = typeof params.priceId === 'string' ? params.priceId.trim() : '';
  if (cleanPriceId) {
    for (const spec of Object.values(TOPUP_PACK_CATALOG)) {
      if (cleanEnvPriceId(env[spec.envKey]) === cleanPriceId) {
        return spec;
      }
    }
  }

  return null;
}

export interface PublicPlanCatalogItem {
  tier: PlanTier;
  name: string;
  tagline: string;
  currency: 'eur';
  monthlyCredits: number;
  starterLifetimeCredits: number;
  brainMaxToolSteps: number;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  yearlyEffectiveMonthlyCents: number;
  monthlyLookupKey: SubscriptionLookupKey | null;
  yearlyLookupKey: SubscriptionLookupKey | null;
  monthlyConfigured: boolean;
  yearlyConfigured: boolean;
  highlights: readonly string[];
}

export interface PublicTopupCatalogItem {
  lookupKey: TopupLookupKey;
  name: string;
  credits: number;
  currency: 'eur';
  unitAmountCents: number;
  configured: boolean;
}

export interface PublicBillingCatalog {
  currency: 'eur';
  plans: PublicPlanCatalogItem[];
  topups: PublicTopupCatalogItem[];
  toolCreditWeights: Readonly<Record<CreditActionKey, number>>;
}

export function getPublicBillingCatalog(
  env: Record<string, string | undefined> = process.env
): PublicBillingCatalog {
  const orderedTiers: PlanTier[] = ['free', 'starter', 'pro', 'studio'];
  const plans: PublicPlanCatalogItem[] = orderedTiers.map((tier) => {
    const spec = PLAN_CATALOG[tier];
    return {
      tier: spec.tier,
      name: spec.name,
      tagline: spec.tagline,
      currency: spec.currency,
      monthlyCredits: spec.monthlyCredits,
      starterLifetimeCredits: spec.starterLifetimeCredits,
      brainMaxToolSteps: spec.brainMaxToolSteps,
      monthlyPriceCents: spec.monthlyPriceCents,
      yearlyPriceCents: spec.yearlyPriceCents,
      yearlyEffectiveMonthlyCents: spec.yearlyEffectiveMonthlyCents,
      monthlyLookupKey: spec.monthlyLookupKey,
      yearlyLookupKey: spec.yearlyLookupKey,
      monthlyConfigured: spec.monthlyEnvKey ? Boolean(cleanEnvPriceId(env[spec.monthlyEnvKey])) : true,
      yearlyConfigured: spec.yearlyEnvKey ? Boolean(cleanEnvPriceId(env[spec.yearlyEnvKey])) : true,
      highlights: spec.highlights,
    };
  });

  const topups: PublicTopupCatalogItem[] = (['topup_250', 'topup_600'] as TopupLookupKey[]).map(
    (key) => {
      const spec = TOPUP_PACK_CATALOG[key];
      return {
        lookupKey: spec.lookupKey,
        name: spec.name,
        credits: spec.credits,
        currency: spec.currency,
        unitAmountCents: spec.unitAmountCents,
        configured: Boolean(cleanEnvPriceId(env[spec.envKey])),
      };
    }
  );

  return {
    currency: 'eur',
    plans,
    topups,
    toolCreditWeights: TOOL_CREDIT_WEIGHTS,
  };
}
