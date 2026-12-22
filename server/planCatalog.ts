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
export const REVERSE_TRIAL_DURATION_DAYS = 7;
export const REVERSE_TRIAL_DURATION_MS = REVERSE_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000;

export interface ResolveEffectivePlanEntitlementInput {
  storedPlanTier: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  stripeCustomerId?: string | null;
  accountCreatedAt?: string | Date | number | null;
  isOwner?: boolean;
  now?: Date | number;
}

export interface EffectivePlanEntitlement {
  storedPlanTier: PlanTier;
  effectivePlanTier: PlanTier;
  isReverseTrial: boolean;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
}

function parseTimestampMs(raw: string | Date | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

/**
 * Zero-migration deterministic plan entitlement resolver:
 * - Owners -> effective `'studio'`
 * - Active / trialing paid subscribers -> their stored paid tier
 * - Brand-new free accounts (`storedPlanTier === 'free'`, no `stripeCustomerId`) within 7 days of
 *   `accountCreatedAt` -> effective `'pro'` (`isReverseTrial: true`), still capped strictly by their
 *   existing 30 one-time starter credits (zero extra credit minting, zero card, zero auto-charge)
 * - Day 8+ or former canceled subscribers (`stripeCustomerId` present) or missing `accountCreatedAt`
 *   -> fail closed to `'free'` (`isReverseTrial: false`).
 */
export function resolveEffectivePlanEntitlement(
  input: ResolveEffectivePlanEntitlementInput
): EffectivePlanEntitlement {
  const storedPlanTier = input.storedPlanTier;

  if (input.isOwner) {
    return {
      storedPlanTier,
      effectivePlanTier: 'studio',
      isReverseTrial: false,
      trialEndsAt: null,
      trialDaysRemaining: 0,
    };
  }

  if (
    storedPlanTier !== 'free' &&
    (input.subscriptionStatus === 'active' || input.subscriptionStatus === 'trialing')
  ) {
    return {
      storedPlanTier,
      effectivePlanTier: storedPlanTier,
      isReverseTrial: false,
      trialEndsAt: null,
      trialDaysRemaining: 0,
    };
  }

  const hasStripeCustomer =
    typeof input.stripeCustomerId === 'string' && input.stripeCustomerId.trim().length > 0;
  const createdMs = parseTimestampMs(input.accountCreatedAt);
  const nowMs =
    typeof input.now === 'number'
      ? input.now
      : input.now instanceof Date
        ? input.now.getTime()
        : Date.now();

  if (storedPlanTier === 'free' && !hasStripeCustomer && createdMs !== null) {
    const trialEndsAtMs = createdMs + REVERSE_TRIAL_DURATION_MS;
    if (nowMs < trialEndsAtMs) {
      const remainingMs = Math.max(1, trialEndsAtMs - nowMs);
      const trialDaysRemaining = Math.min(
        REVERSE_TRIAL_DURATION_DAYS,
        Math.max(1, Math.ceil(remainingMs / 86_400_000))
      );
      return {
        storedPlanTier: 'free',
        effectivePlanTier: 'pro',
        isReverseTrial: true,
        trialEndsAt: new Date(trialEndsAtMs).toISOString(),
        trialDaysRemaining,
      };
    }
  }

  return {
    storedPlanTier,
    effectivePlanTier: 'free',
    isReverseTrial: false,
    trialEndsAt: null,
    trialDaysRemaining: 0,
  };
}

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
  yearlySavingsCents: number;
  outputTranslation: string;
  rolloverLabel: string | null;
  monthlyLookupKey: SubscriptionLookupKey | null;
  yearlyLookupKey: SubscriptionLookupKey | null;
  monthlyEnvKey: string | null;
  legacyMonthlyEnvKey: string | null;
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
    yearlySavingsCents: 0,
    outputTranslation: 'Up to 6 full Reels free',
    rolloverLabel: null,
    monthlyLookupKey: null,
    yearlyLookupKey: null,
    monthlyEnvKey: null,
    legacyMonthlyEnvKey: null,
    yearlyEnvKey: null,
    highlights: [
      '30 one-time starter credits (never expire)',
      'AI Coach up to 1 tool step per turn',
      'Upgrade or buy credit packs anytime',
    ],
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    tagline: 'For solo creators posting weekly — VideoRadar, Vault, Script Studio & Pipeline.',
    currency: 'eur',
    monthlyCredits: 50,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.starter,
    monthlyPriceCents: 1900,
    yearlyPriceCents: 18000,
    yearlyEffectiveMonthlyCents: 1500,
    yearlySavingsCents: 4800,
    outputTranslation: '~15 full Reels/mo',
    rolloverLabel: 'Monthly credits refresh every 30 days · Top-up credits never expire',
    monthlyLookupKey: 'starter_monthly',
    yearlyLookupKey: 'starter_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_STARTER_MONTHLY',
    legacyMonthlyEnvKey: 'STRIPE_PRICE_STARTER',
    yearlyEnvKey: 'STRIPE_PRICE_STARTER_YEARLY',
    highlights: [
      '50 monthly credits (~15 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'AI Coach up to 4 tool steps per turn',
      'Explore, Drafts, Script & Shot List',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Creator Pro',
    tagline: 'For growing creators publishing consistently — AI Agent Board, Carousels & Creator DNA.',
    currency: 'eur',
    monthlyCredits: 180,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.pro,
    monthlyPriceCents: 3900,
    yearlyPriceCents: 38400,
    yearlyEffectiveMonthlyCents: 3200,
    yearlySavingsCents: 8400,
    outputTranslation: '~50 full Reels/mo',
    rolloverLabel: 'Monthly credits refresh every 30 days · Top-up credits never expire',
    monthlyLookupKey: 'pro_monthly',
    yearlyLookupKey: 'pro_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_PRO_MONTHLY',
    legacyMonthlyEnvKey: 'STRIPE_PRICE_PRO',
    yearlyEnvKey: 'STRIPE_PRICE_PRO_YEARLY',
    highlights: [
      '180 monthly credits (~50 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'AI Coach up to 6 tool steps per turn',
      'Strategy Board, Carousels & Your Style',
    ],
  },
  studio: {
    tier: 'studio',
    name: 'Studio',
    tagline: 'For daily creators & high-volume production — multi-brand studio & priority AI.',
    currency: 'eur',
    monthlyCredits: 600,
    starterLifetimeCredits: 0,
    brainMaxToolSteps: BRAIN_MAX_TOOL_STEPS_BY_TIER.studio,
    monthlyPriceCents: 8900,
    yearlyPriceCents: 88800,
    yearlyEffectiveMonthlyCents: 7400,
    yearlySavingsCents: 18000,
    outputTranslation: '~160 full Reels/mo',
    rolloverLabel: 'Monthly credits refresh every 30 days · Top-up credits never expire',
    monthlyLookupKey: 'studio_monthly',
    yearlyLookupKey: 'studio_yearly',
    monthlyEnvKey: 'STRIPE_PRICE_STUDIO_MONTHLY',
    legacyMonthlyEnvKey: 'STRIPE_PRICE_STUDIO',
    yearlyEnvKey: 'STRIPE_PRICE_STUDIO_YEARLY',
    highlights: [
      '600 monthly credits (~160 full Reels/mo)',
      'Monthly credits refresh every 30 days · Top-up credits never expire',
      'AI Coach up to 8 tool steps per turn',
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
  legacyMonthlyEnvKey?: string;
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
      legacyMonthlyEnvKey: 'STRIPE_PRICE_STARTER',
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
      legacyMonthlyEnvKey: 'STRIPE_PRICE_PRO',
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
      legacyMonthlyEnvKey: 'STRIPE_PRICE_STUDIO',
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

export function normalizeCheckoutInterval(raw: unknown): PaidBillingInterval | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (clean === 'month' || clean === 'monthly') return 'monthly';
  if (clean === 'year' || clean === 'yearly') return 'yearly';
  return null;
}

export function resolveSubscriptionLookupKeyFromInput(params: {
  lookupKey?: unknown;
  planId?: unknown;
  tier?: unknown;
  interval?: unknown;
  billingInterval?: unknown;
}): SubscriptionLookupKey | null {
  const rawLookup = typeof params.lookupKey === 'string' ? params.lookupKey.trim() : '';
  if (rawLookup) {
    return isSubscriptionLookupKey(rawLookup) ? rawLookup : null;
  }

  const rawTier =
    typeof params.planId === 'string'
      ? params.planId.trim().toLowerCase()
      : typeof params.tier === 'string'
        ? params.tier.trim().toLowerCase()
        : '';
  if (!isPaidPlanTier(rawTier)) return null;

  const normalizedInterval = normalizeCheckoutInterval(params.interval ?? params.billingInterval);
  if (!normalizedInterval) return null;

  const derived = `${rawTier}_${normalizedInterval}`;
  return isSubscriptionLookupKey(derived) ? derived : null;
}

/**
 * Resolves a subscription lookupKey strictly against server Doppler env vars.
 * Falls back gracefully to legacy monthly env vars (`STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO`,
 * `STRIPE_PRICE_STUDIO`) ONLY when a monthly interval is requested and the `_MONTHLY` var is unset.
 * Returns null if the lookupKey is invalid or its Stripe Price ID env var is missing.
 */
export function resolveSubscriptionSku(
  lookupKey: string,
  env: Record<string, string | undefined> = process.env
): ResolvedSubscriptionSku | null {
  if (!isSubscriptionLookupKey(lookupKey)) return null;
  const meta = SUBSCRIPTION_LOOKUP_MAP[lookupKey];
  let resolvedEnvKey = meta.envKey;
  let stripePriceId = cleanEnvPriceId(env[meta.envKey]);

  if (!stripePriceId && meta.billingInterval === 'monthly' && meta.legacyMonthlyEnvKey) {
    const legacyPriceId = cleanEnvPriceId(env[meta.legacyMonthlyEnvKey]);
    if (legacyPriceId) {
      stripePriceId = legacyPriceId;
      resolvedEnvKey = meta.legacyMonthlyEnvKey;
    }
  }

  if (!stripePriceId) return null;
  return {
    kind: 'subscription',
    lookupKey: meta.lookupKey,
    planTier: meta.planTier,
    billingInterval: meta.billingInterval,
    monthlyCredits: meta.monthlyCredits,
    currency: 'eur',
    unitAmountCents: meta.unitAmountCents,
    envKey: resolvedEnvKey,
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
      const primaryId = cleanEnvPriceId(env[meta.envKey]);
      const legacyId = meta.legacyMonthlyEnvKey
        ? cleanEnvPriceId(env[meta.legacyMonthlyEnvKey])
        : '';
      if ((primaryId && primaryId === cleanPriceId) || (legacyId && legacyId === cleanPriceId)) {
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
  yearlySavingsCents: number;
  outputTranslation: string;
  rolloverLabel: string | null;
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
      yearlySavingsCents: spec.yearlySavingsCents,
      outputTranslation: spec.outputTranslation,
      rolloverLabel: spec.rolloverLabel,
      monthlyLookupKey: spec.monthlyLookupKey,
      yearlyLookupKey: spec.yearlyLookupKey,
      monthlyConfigured: spec.monthlyEnvKey
        ? Boolean(
            cleanEnvPriceId(env[spec.monthlyEnvKey]) ||
              (spec.legacyMonthlyEnvKey ? cleanEnvPriceId(env[spec.legacyMonthlyEnvKey]) : '')
          )
        : true,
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
