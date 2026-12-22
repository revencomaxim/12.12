import {
  PUBLIC_PLANS,
  PUBLIC_PLAN_ORDER,
  getPublicPlanDisplayPrice,
  type PublicBillingCycle,
  type PublicPlanTier,
} from './publicPricingCatalog.ts';

export type PaidPublicPlanTier = Exclude<PublicPlanTier, 'free'>;

export interface LandingFeatureItem {
  id: 'videoradar' | 'ask_ai_brief' | 'script_studio' | 'visual_studio' | 'channel_pulse';
  title: string;
  caption: string;
  metricLabel: string;
}

export const LANDING_HERO_HEADLINE = 'Find viral Reels. Script yours in seconds.';

export const LANDING_FEATURES: readonly LandingFeatureItem[] = Object.freeze([
  {
    id: 'videoradar',
    title: 'VideoRadar',
    caption: 'Spot viral outliers fast',
    metricLabel: '4.8x Outlier',
  },
  {
    id: 'ask_ai_brief',
    title: 'Ask AI Brief',
    caption: 'Shape raw hooks fast',
    metricLabel: 'Hook Patch',
  },
  {
    id: 'script_studio',
    title: 'Script Studio',
    caption: 'Write in your voice',
    metricLabel: 'Voice DNA',
  },
  {
    id: 'visual_studio',
    title: 'Visual Studio',
    caption: 'Generate 9:16 shot frames',
    metricLabel: '9:16 Frame',
  },
  {
    id: 'channel_pulse',
    title: 'Channel Pulse',
    caption: 'Track real Reel views',
    metricLabel: '+38% 7d',
  },
]);

export const FEATURE_ROTATION_INTERVAL_MS = 3500;
export const PENDING_CHECKOUT_STORAGE_KEY = 'youtumax_pending_checkout_plan';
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
    return `${plan.monthlyCredits} cr/mo · Live VideoRadar`;
  }
  if (tier === 'pro') {
    return `${plan.monthlyCredits} cr/mo · Full AI Studio`;
  }
  return `${plan.monthlyCredits.toLocaleString('en-US')} cr/mo · Multi-brand`;
}

export function getPlanActionLabel(tier: PublicPlanTier): string {
  if (tier === 'free') return 'Start Free';
  return `Get ${PUBLIC_PLANS[tier].name}`;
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
  return `Continue to ${plan.name} — ${display.primaryPrice}${display.periodSuffix}`;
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
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined =
    typeof window !== 'undefined' ? window.sessionStorage : null
): void {
  if (!storage) return;
  try {
    storage.setItem(SELECTED_PLAN_STORAGE_KEY, JSON.stringify({ tier, billingCycle }));
    if (isPaidPublicTier(tier)) {
      const payload: PendingCheckoutPlan = {
        tier,
        billingCycle,
        createdAt: Date.now(),
      };
      storage.setItem(PENDING_CHECKOUT_STORAGE_KEY, JSON.stringify(payload));
    } else {
      storage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function readPendingCheckoutPlan(
  storage: Pick<Storage, 'getItem'> | null | undefined =
    typeof window !== 'undefined' ? window.sessionStorage : null,
  maxAgeMs = 30 * 60 * 1000
): PendingCheckoutPlan | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_CHECKOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCheckoutPlan>;
    if (!parsed || typeof parsed.tier !== 'string' || !isPaidPublicTier(parsed.tier)) {
      return null;
    }
    const billingCycle: PublicBillingCycle =
      parsed.billingCycle === 'monthly' ? 'monthly' : 'yearly';
    const createdAt = typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now();
    if (maxAgeMs > 0 && Date.now() - createdAt > maxAgeMs) {
      return null;
    }
    return {
      tier: parsed.tier,
      billingCycle,
      createdAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingCheckoutPlan(
  storage: Pick<Storage, 'removeItem'> | null | undefined =
    typeof window !== 'undefined' ? window.sessionStorage : null
): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
