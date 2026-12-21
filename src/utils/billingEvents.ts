export type BillingPlanTier = 'free' | 'starter' | 'pro' | 'studio';
export type BillingInterval = 'none' | 'monthly' | 'yearly';
export type BillingSubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled';

export const BILLING_EVENT_NAME = 'youtumax:billing-event';

export interface InsufficientCreditsEventPayload {
  type: 'insufficient_credits';
  actionKey: string;
  requiredCredits: number;
  remainingCredits: number;
  planTier: BillingPlanTier;
  nextResetAt: string | null;
}

export interface PlanUpgradeRequiredEventPayload {
  type: 'plan_upgrade_required';
  feature: string;
  requiredPlan: 'starter' | 'pro' | 'studio';
  message: string;
}

export interface HeadersCreditSyncEventPayload {
  type: 'headers_sync';
  remainingCredits?: number;
  deductedCredits?: number;
  refunded?: boolean;
  planTier?: BillingPlanTier;
}

export interface EmailVerificationRequiredEventPayload {
  type: 'email_verification_required';
  message: string;
}

export type BillingClientEvent =
  | HeadersCreditSyncEventPayload
  | InsufficientCreditsEventPayload
  | PlanUpgradeRequiredEventPayload
  | EmailVerificationRequiredEventPayload;

export type UpgradeModalTrigger =
  | InsufficientCreditsEventPayload
  | PlanUpgradeRequiredEventPayload
  | { type: 'manual'; defaultTab?: 'upgrade' | 'topup' };

type BillingEventListener = (event: BillingClientEvent) => void;

const listeners = new Set<BillingEventListener>();

function normalizePlanTier(raw: unknown): BillingPlanTier | undefined {
  if (raw === 'free' || raw === 'starter' || raw === 'pro' || raw === 'studio') {
    return raw;
  }
  return undefined;
}

function parseNonNegIntHeader(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

export function emitBillingEvent(event: BillingClientEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // isolate subscriber errors
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent<BillingClientEvent>(BILLING_EVENT_NAME, { detail: event }));
    } catch {
      // ignore restricted environments
    }
  }
}

export function subscribeBillingEvents(listener: BillingEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Non-invasively reads `X-Credits-Remaining`, `X-Credits-Deducted`, and `X-Plan-Tier` headers
 * for 0ms credit pill sync, and clones/parses HTTP 402 `INSUFFICIENT_CREDITS` or
 * HTTP 403 `PLAN_UPGRADE_REQUIRED` payloads to trigger the global Upgrade/Top-Up sheet
 * without consuming the original Response body.
 */
export async function syncCreditsFromResponse(res: Response): Promise<void> {
  if (!res || !res.headers) return;

  const remainingCredits = parseNonNegIntHeader(res.headers.get('X-Credits-Remaining'));
  const deductedCredits = parseNonNegIntHeader(res.headers.get('X-Credits-Deducted'));
  const refundedHeader = res.headers.get('X-Credits-Refunded');
  const refunded = refundedHeader ? refundedHeader.trim().toLowerCase() === 'true' : undefined;
  const planTier = normalizePlanTier(res.headers.get('X-Plan-Tier'));

  if (
    remainingCredits !== undefined ||
    deductedCredits !== undefined ||
    refunded === true ||
    planTier !== undefined
  ) {
    emitBillingEvent({
      type: 'headers_sync',
      ...(remainingCredits !== undefined ? { remainingCredits } : {}),
      ...(deductedCredits !== undefined ? { deductedCredits } : {}),
      ...(refunded === true ? { refunded: true } : {}),
      ...(planTier !== undefined ? { planTier } : {}),
    });
  }

  if (res.status === 402) {
    try {
      const parsed = (await res.clone().json()) as Record<string, unknown>;
      if (parsed && parsed.code === 'INSUFFICIENT_CREDITS') {
        emitBillingEvent({
          type: 'insufficient_credits',
          actionKey: typeof parsed.actionKey === 'string' ? parsed.actionKey : 'ai_action',
          requiredCredits: Math.max(0, Number(parsed.requiredCredits) || 0),
          remainingCredits: Math.max(0, Number(parsed.remainingCredits) || 0),
          planTier: normalizePlanTier(parsed.planTier) ?? 'free',
          nextResetAt: typeof parsed.nextResetAt === 'string' ? parsed.nextResetAt : null,
        });
      }
    } catch {
      // non-JSON 402 body; ignore cleanly
    }
    return;
  }

  if (res.status === 403) {
    try {
      const parsed = (await res.clone().json()) as Record<string, unknown>;
      if (
        parsed &&
        (parsed.code === 'EMAIL_VERIFICATION_REQUIRED' ||
          parsed.error === 'EMAIL_VERIFICATION_REQUIRED')
      ) {
        emitBillingEvent({
          type: 'email_verification_required',
          message:
            typeof parsed.message === 'string' && parsed.message.trim()
              ? parsed.message.trim()
              : 'Verify your email address to unlock your 30 free starter credits.',
        });
        return;
      }
      if (parsed && parsed.code === 'PLAN_UPGRADE_REQUIRED') {
        const reqPlan =
          parsed.requiredPlan === 'pro' || parsed.requiredPlan === 'studio'
            ? parsed.requiredPlan
            : 'starter';
        emitBillingEvent({
          type: 'plan_upgrade_required',
          feature: typeof parsed.feature === 'string' ? parsed.feature : 'paid_feature',
          requiredPlan: reqPlan,
          message:
            typeof parsed.message === 'string' && parsed.message.trim()
              ? parsed.message.trim()
              : 'Upgrade to Starter to unlock this feature.',
        });
      }
    } catch {
      // non-JSON 403 body; ignore cleanly
    }
  }
}

/**
 * Determines which tab (`upgrade` vs `topup`) should open by default in `UpgradeOrTopUpSheet`:
 * - Active paid subscriber hitting 402 -> default to `topup` (instant credits without changing plan)
 * - Free user or any 403 `PLAN_UPGRADE_REQUIRED` feature gate -> default to `upgrade`
 */
export function resolveUpgradeSheetDefaultTab(
  trigger: UpgradeModalTrigger | null,
  currentPlanTier: BillingPlanTier,
  subscriptionStatus: BillingSubscriptionStatus = 'none'
): 'upgrade' | 'topup' {
  if (!trigger) return currentPlanTier === 'free' ? 'upgrade' : 'topup';
  if (trigger.type === 'manual' && trigger.defaultTab) {
    return trigger.defaultTab;
  }
  if (trigger.type === 'plan_upgrade_required') {
    return 'upgrade';
  }
  if (trigger.type === 'insufficient_credits') {
    const effectiveTier = trigger.planTier || currentPlanTier;
    const isPaidActive =
      effectiveTier !== 'free' &&
      (subscriptionStatus === 'active' || subscriptionStatus === 'trialing' || subscriptionStatus === 'none');
    return isPaidActive ? 'topup' : 'upgrade';
  }
  return currentPlanTier === 'free' ? 'upgrade' : 'topup';
}

export function getRecommendedNextTier(currentPlanTier: BillingPlanTier): 'starter' | 'pro' | 'studio' {
  switch (currentPlanTier) {
    case 'free':
      return 'starter';
    case 'starter':
      return 'pro';
    case 'pro':
    case 'studio':
      return 'studio';
  }
}

export function formatActionDisplayLabel(actionKey: string): string {
  const map: Record<string, string> = {
    voice_transcribe: 'Voice-to-Text',
    script_quick_rewrite: 'Quick Rewrite',
    rough_cut_ai: 'Rough Cut AI',
    reel_deep_analyze: 'Reel Deep Analysis',
    radar_manual_pull: 'Fresh VideoRadar Wave',
    brain_turn: 'Brain V2 AI Turn',
    script_generate: 'Full Script Generation',
    visual_image_1k: 'Visual Studio Image (1K)',
    storyboard_frame: 'Storyboard Reference Frame',
    visual_image_2k: 'Visual Studio Pro Image (2K)',
  };
  return map[actionKey] || actionKey.replace(/_/g, ' ');
}

export interface SafeAdminMarginDisplay {
  mrrLabel: string;
  apiCostEurLabel: string;
  apiCostUsdLabel: string;
  stripeFeesLabel: string;
  grossMarginLabel: string;
  grossMarginTone: 'emerald' | 'amber' | 'rose' | 'neutral';
  hasRevenue: boolean;
  isEmptySpend: boolean;
}

export function formatAdminMarginDisplay(input: {
  estimatedActiveMrrEur?: number;
  totalEstimatedApiCostEur?: number;
  totalEstimatedApiCostUsd?: number;
  estimatedStripeFeesEur?: number;
  liveGrossMarginPct?: number;
}): SafeAdminMarginDisplay {
  const mrr = Number.isFinite(input.estimatedActiveMrrEur) ? Math.max(0, input.estimatedActiveMrrEur!) : 0;
  const apiEur = Number.isFinite(input.totalEstimatedApiCostEur)
    ? Math.max(0, input.totalEstimatedApiCostEur!)
    : 0;
  const apiUsd = Number.isFinite(input.totalEstimatedApiCostUsd)
    ? Math.max(0, input.totalEstimatedApiCostUsd!)
    : 0;
  const stripeEur = Number.isFinite(input.estimatedStripeFeesEur)
    ? Math.max(0, input.estimatedStripeFeesEur!)
    : 0;
  const hasRevenue = mrr > 0;
  const rawMargin = Number.isFinite(input.liveGrossMarginPct) ? input.liveGrossMarginPct! : 0;

  let grossMarginTone: SafeAdminMarginDisplay['grossMarginTone'] = 'neutral';
  if (hasRevenue) {
    if (rawMargin >= 40) grossMarginTone = 'emerald';
    else if (rawMargin >= 30) grossMarginTone = 'amber';
    else grossMarginTone = 'rose';
  }

  return {
    mrrLabel: `€${mrr.toFixed(2)}`,
    apiCostEurLabel: `€${apiEur.toFixed(2)}`,
    apiCostUsdLabel: `$${apiUsd.toFixed(4)}`,
    stripeFeesLabel: `€${stripeEur.toFixed(2)}`,
    grossMarginLabel: hasRevenue ? `${rawMargin.toFixed(1)}%` : '—',
    grossMarginTone,
    hasRevenue,
    isEmptySpend: apiUsd === 0 && mrr === 0,
  };
}
