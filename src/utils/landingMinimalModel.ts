import {
  PUBLIC_PLANS,
  PUBLIC_PLAN_ORDER,
  getPublicPlanDisplayPrice,
  type PublicBillingCycle,
  type PublicPlanTier,
} from './publicPricingCatalog.ts';
import {
  PENDING_CHECKOUT_V1_STORAGE_KEY,
  billingCycleToInterval,
  clearPendingCheckoutPlanStorage,
  intervalToBillingCycle,
  peekPendingCheckoutPlan,
  savePendingCheckoutPlanV1,
} from './landingCheckoutHandoff.ts';

export type PaidPublicPlanTier = Exclude<PublicPlanTier, 'free'>;

export interface LandingFeatureItem {
  id: 'videoradar' | 'ask_ai_brief' | 'script_studio' | 'visual_studio' | 'channel_pulse';
  pillLabel: string;
  title: string;
  caption: string;
  metricLabel: string;
}

export const LANDING_HERO_EYEBROW = 'Built for IG Reels, TikTok & Shorts · Updated daily';
export const LANDING_HERO_HEADLINE = 'Stop guessing what goes viral on Reels.';
export const LANDING_HERO_SUBHEADLINE =
  'Spot breakout Reels, remix the hook, and script in your real voice.';
export const LANDING_HERO_PRIMARY_CTA = 'Find Viral Reels Free →';
export const LANDING_HERO_MICROCOPY =
  'No credit card · 7 days of Creator Pro preview (30 credits) · Cancel paid plans in 2 clicks';

export const LANDING_FEATURES: readonly LandingFeatureItem[] = Object.freeze([
  {
    id: 'videoradar',
    pillLabel: '1. Radar',
    title: 'VideoRadar',
    caption: 'Spot breakout Reels early',
    metricLabel: '18.4× avg',
  },
  {
    id: 'ask_ai_brief',
    pillLabel: '2. Ask AI',
    title: 'Ask AI',
    caption: 'Steal winning hooks fast',
    metricLabel: '3s Hook',
  },
  {
    id: 'script_studio',
    pillLabel: '3. Script',
    title: 'Script Studio',
    caption: 'Scripts in your voice',
    metricLabel: '96% Voice Match',
  },
  {
    id: 'visual_studio',
    pillLabel: '4. Shots',
    title: 'Visual Studio',
    caption: '9:16 shot frames ready',
    metricLabel: '9:16 Storyboard',
  },
  {
    id: 'channel_pulse',
    pillLabel: '5. Pulse',
    title: 'Channel Pulse',
    caption: 'Track what actually grows',
    metricLabel: '+340% Top Hook',
  },
]);

export const FEATURE_ROTATION_INTERVAL_MS = 6500;
export const PENDING_CHECKOUT_STORAGE_KEY = PENDING_CHECKOUT_V1_STORAGE_KEY;
export const SELECTED_PLAN_STORAGE_KEY = 'youtumax_selected_plan';

export interface PendingCheckoutPlan {
  tier: PaidPublicPlanTier;
  billingCycle: PublicBillingCycle;
  createdAt: number;
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function normalizeFeatureIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return ((index % total) + total) % total;
}

export function stepFeatureIndex(current: number, delta: number, total: number): number {
  return normalizeFeatureIndex(current + delta, total);
}

export function getVisibleFeatureSlots(
  activeIndex: number,
  total: number
): { prevIndex: number; activeIndex: number; nextIndex: number } {
  const safeActive = normalizeFeatureIndex(activeIndex, total);
  return {
    prevIndex: stepFeatureIndex(safeActive, -1, total),
    activeIndex: safeActive,
    nextIndex: stepFeatureIndex(safeActive, 1, total),
  };
}

/**
 * Returns shortest signed circular offset from activeIndex to itemIndex.
 * For 5 items this always yields -2, -1 (Left), 0 (Center), +1 (Right), or +2.
 */
export function getCircularSlotOffset(
  itemIndex: number,
  activeIndex: number,
  total: number
): number {
  if (total <= 0) return 0;
  let diff = normalizeFeatureIndex(itemIndex - activeIndex, total);
  if (diff > total / 2) {
    diff -= total;
  }
  return diff;
}

export function isPaidPublicTier(tier: string): tier is PaidPublicPlanTier {
  return tier === 'starter' || tier === 'pro' || tier === 'studio';
}

export function normalizePublicTierKey(tier: string): PublicPlanTier {
  const clean = tier.trim().toLowerCase();
  if (clean === 'creator' || clean === 'starter') return 'starter';
  if (clean === 'pro') return 'pro';
  if (clean === 'studio') return 'studio';
  return 'free';
}

export function buildSubscriptionLookupKey(
  tier: PaidPublicPlanTier,
  billingCycle: PublicBillingCycle
): `${PaidPublicPlanTier}_${PublicBillingCycle}` {
  return `${tier}_${billingCycle}`;
}

export function getCompactPlanAllowance(tier: PublicPlanTier): string {
  const plan = PUBLIC_PLANS[tier];
  if (tier === 'free') {
    return `${plan.starterLifetimeCredits} starter credits · Free editor`;
  }
  if (tier === 'starter') {
    return `${plan.monthlyCredits} credits/mo (${plan.outputTranslation.replace('/mo', '')})`;
  }
  if (tier === 'pro') {
    return `${plan.monthlyCredits} credits/mo (${plan.outputTranslation.replace('/mo', '')})`;
  }
  return `${plan.monthlyCredits.toLocaleString('en-US')} credits/mo (${plan.outputTranslation.replace('/mo', '')})`;
}

export function getPlanActionLabel(tier: PublicPlanTier): string {
  if (tier === 'free') return 'Start Free';
  return `Start ${PUBLIC_PLANS[tier].name} →`;
}

export function formatPendingPlanContinueBadge(
  tier: string,
  billingCycle: PublicBillingCycle
): string {
  const normalized = normalizePublicTierKey(tier);
  const plan = PUBLIC_PLANS[normalized];
  const display = getPublicPlanDisplayPrice(normalized, billingCycle);
  if (normalized === 'free') {
    return `Start Free — ${display.primaryPrice}`;
  }
  const suffix = billingCycle === 'yearly' ? 'billed yearly' : 'billed monthly';
  return `${plan.name} — ${display.primaryPrice}${display.periodSuffix} ${suffix}`;
}

export interface CompactPricingCardModel {
  tier: PublicPlanTier;
  name: string;
  featured: boolean;
  primaryPrice: string;
  periodSuffix: string;
  billingSubline: string;
  allowanceLine: string;
  ctaLabel: string;
}

export function getCompactPricingCards(billingCycle: PublicBillingCycle): CompactPricingCardModel[] {
  return PUBLIC_PLAN_ORDER.map((tier) => {
    const plan = PUBLIC_PLANS[tier];
    const display = getPublicPlanDisplayPrice(tier, billingCycle);
    return {
      tier,
      name: plan.name,
      featured: Boolean(plan.featured),
      primaryPrice: display.primaryPrice,
      periodSuffix: display.periodSuffix,
      billingSubline:
        tier === 'free'
          ? 'no card required'
          : billingCycle === 'yearly'
            ? display.billingSubline
            : 'billed monthly',
      allowanceLine: getCompactPlanAllowance(tier),
      ctaLabel: getPlanActionLabel(tier),
    };
  });
}

export function savePendingCheckoutPlan(
  tier: PublicPlanTier,
  billingCycle: PublicBillingCycle,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const customStore = storage !== undefined ? storage : undefined;
  try {
    if (isPaidPublicTier(tier)) {
      savePendingCheckoutPlanV1(
        { planId: tier, interval: billingCycleToInterval(billingCycle) },
        customStore !== undefined
          ? { localStorage: customStore, sessionStorage: customStore }
          : undefined
      );
    } else {
      const targetSession =
        customStore !== undefined
          ? customStore
          : typeof window !== 'undefined'
            ? window.sessionStorage
            : null;
      targetSession?.setItem(SELECTED_PLAN_STORAGE_KEY, JSON.stringify({ tier, billingCycle }));
      clearPendingCheckoutPlanStorage(
        customStore !== undefined
          ? { localStorage: customStore, sessionStorage: customStore }
          : undefined
      );
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function readPendingCheckoutPlan(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  maxAgeMs = 30 * 60 * 1000
): PendingCheckoutPlan | null {
  const customStore = storage !== undefined ? storage : undefined;
  const pending = peekPendingCheckoutPlan({
    ...(customStore !== undefined
      ? { localStorage: customStore, sessionStorage: customStore }
      : {}),
    maxAgeMs,
  });
  if (!pending) return null;
  return {
    tier: pending.planId,
    billingCycle: intervalToBillingCycle(pending.interval),
    createdAt: pending.createdAt,
  };
}

export function clearPendingCheckoutPlan(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const customStore = storage !== undefined ? storage : undefined;
  clearPendingCheckoutPlanStorage(
    customStore !== undefined
      ? { localStorage: customStore, sessionStorage: customStore }
      : undefined
  );
}
