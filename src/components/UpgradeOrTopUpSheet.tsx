import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Coins,
  ExternalLink,
  Loader2,
  Lock,
  Sparkles,
  X,
} from 'lucide-react';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { getSupabaseAccessToken } from '../lib/supabaseClient';
import {
  formatActionDisplayLabel,
  getRecommendedNextTier,
  resolveUpgradeSheetDefaultTab,
} from '../utils/billingEvents';
import {
  PUBLIC_PAID_PLAN_ORDER,
  PUBLIC_PLANS,
  PUBLIC_ROLLOVER_LABEL,
  PUBLIC_TOPUP_PACKS,
  formatEurCents,
  getPublicPlanDisplayPrice,
  type PaidPublicPlanTier,
} from '../utils/publicPricingCatalog';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface UpgradeOrTopUpSheetProps {
  isSignedIn: boolean;
  onSignIn: () => void;
}

const PAID_TIERS = PUBLIC_PAID_PLAN_ORDER.map((tier) => PUBLIC_PLANS[tier]);

const TOPUP_PACKS = PUBLIC_TOPUP_PACKS.map((pack) => ({
  lookupKey: pack.lookupKey,
  credits: pack.credits,
  priceEur: formatEurCents(pack.unitAmountCents),
  badge: pack.lookupKey === 'topup_600' ? 'Best value · Never expires' : 'Never expires',
  description:
    pack.lookupKey === 'topup_600'
      ? 'High-volume production pack — drained only after monthly credits.'
      : 'Great for extra scripts, deep Reel analyses & 1K visuals.',
}));

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isMobile;
}

function formatResetDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const UpgradeOrTopUpSheet: React.FC<UpgradeOrTopUpSheetProps> = ({
  isSignedIn,
  onSignIn,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const wallet = useBillingWallet();
  const isMobile = useIsMobileViewport();
  const [activeTab, setActiveTab] = useState<'upgrade' | 'topup'>('upgrade');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('yearly');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    if (!wallet.upgradeModalOpen) {
      setBusyKey(null);
      setCheckoutError(null);
      return;
    }
    setActiveTab(
      resolveUpgradeSheetDefaultTab(
        wallet.upgradeModalTrigger,
        wallet.planTier,
        wallet.subscriptionStatus
      )
    );
  }, [
    wallet.upgradeModalOpen,
    wallet.upgradeModalTrigger,
    wallet.planTier,
    wallet.subscriptionStatus,
  ]);

  useEffect(() => {
    if (!wallet.upgradeModalOpen || isMobile) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        wallet.closeUpgradeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [wallet.upgradeModalOpen, isMobile, wallet]);

  const startCheckout = useCallback(
    async (
      kind: 'subscription' | 'topup',
      lookupKey: string,
      subscriptionMeta?: { planId: PaidPublicPlanTier; interval: 'month' | 'year' }
    ) => {
      if (!isSignedIn) {
        wallet.closeUpgradeModal();
        onSignIn();
        return;
      }
      setBusyKey(`${kind}:${lookupKey}`);
      setCheckoutError(null);
      try {
        const token = await getSupabaseAccessToken();
        if (!token) {
          wallet.closeUpgradeModal();
          onSignIn();
          return;
        }
        const res = await fetch('/api/billing/checkout', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'fetch',
          },
          body: JSON.stringify({
            kind,
            lookupKey,
            ...(subscriptionMeta
              ? { planId: subscriptionMeta.planId, interval: subscriptionMeta.interval }
              : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          throw new Error(data.error || 'Could not launch Stripe Checkout.');
        }
        window.location.assign(data.url);
      } catch (err) {
        setCheckoutError(err instanceof Error ? err.message : 'Unable to start checkout.');
        setBusyKey(null);
      }
    },
    [isSignedIn, onSignIn, wallet]
  );

  const openPortal = useCallback(async () => {
    if (!isSignedIn) return;
    setBusyKey('portal');
    setCheckoutError(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) return;
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'fetch',
        },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not open Stripe Billing Portal.');
      }
      window.location.assign(data.url);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to open Billing Portal.');
      setBusyKey(null);
    }
  }, [isSignedIn]);

  if (!wallet.upgradeModalOpen) return null;

  const trigger = wallet.upgradeModalTrigger;
  const recommendedTier = getRecommendedNextTier(wallet.planTier);
  const resetDateText = formatResetDate(
    trigger?.type === 'insufficient_credits'
      ? trigger.nextResetAt ?? wallet.nextCreditResetAt
      : wallet.nextCreditResetAt
  );

  const requiredPlanDisplay =
    trigger?.type === 'plan_upgrade_required'
      ? PUBLIC_PLANS[trigger.requiredPlan]?.name ?? String(trigger.requiredPlan)
      : '';

  const headerTitle =
    trigger?.type === 'insufficient_credits'
      ? 'Not enough credits for this action'
      : trigger?.type === 'plan_upgrade_required'
        ? `Unlock this feature with ${requiredPlanDisplay}`
        : 'Upgrade or Top Up Credits';

  const headerSubtitle =
    trigger?.type === 'insufficient_credits'
      ? `${formatActionDisplayLabel(trigger.actionKey)} · Pick an instant credit pack or upgrade your monthly allowance.`
      : trigger?.type === 'plan_upgrade_required'
        ? trigger.message
        : 'Unlimited local Video Editor & cached VideoRadar included on every plan.';

  const bodyContent = (
    <div className="space-y-4 overflow-x-hidden">
      {/* Context Pill */}
      {trigger?.type === 'insufficient_credits' && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#7c3aed]/35 bg-[#7c3aed]/10 px-3.5 py-2.5 text-xs text-[#f7f8f8]">
          <span className="font-mono font-semibold tabular-nums">{t('workspace:upgradeSheet.needs')}{trigger.requiredCredits}{' '}{t('workspace:upgradeSheet.crYouHave')}{' '}{trigger.remainingCredits}{t('workspace:upgradeSheet.crLeft')}</span>
          {resetDateText && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#d0d6e0] ml-auto">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              <span>{t('workspace:upgradeSheet.resets')}{' '}{resetDateText}</span>
            </span>
          )}
        </div>
      )}

      {trigger?.type === 'plan_upgrade_required' && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#7c3aed]/35 bg-[#7c3aed]/10 px-3.5 py-2.5 text-xs text-[#f7f8f8]">
          <Lock className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" />
          <span>{trigger.message}</span>
        </div>
      )}

      {checkoutError && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#ef4444]/40 bg-[#ef4444]/12 px-3.5 py-2.5 text-xs text-[#fecaca]">
          <AlertTriangle className="w-4 h-4 text-[#ef4444] shrink-0" />
          <span className="min-w-0 break-words">{checkoutError}</span>
        </div>
      )}

      {/* Tab Switcher: Upgrade Plan vs Instant Top-Up */}
      <div
        role="tablist"
        aria-label={t('workspace:upgradeSheet.billingOptions')}
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/[0.09] bg-[#08090a] p-1"
      >
        <button
          type="button"
          role="tab"
          data-testid="upgrade-sheet-tab-upgrade"
          aria-selected={activeTab === 'upgrade'}
          onClick={() => setActiveTab('upgrade')}
          className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'upgrade'
              ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
              : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t('workspace:upgradeSheet.upgradePlan')}</span>
        </button>
        <button
          type="button"
          role="tab"
          data-testid="upgrade-sheet-tab-topup"
          aria-selected={activeTab === 'topup'}
          onClick={() => setActiveTab('topup')}
          className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'topup'
              ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
              : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
          }`}
        >
          <Coins className="w-3.5 h-3.5" />
          <span>{t('workspace:upgradeSheet.instantTopUp')}</span>
        </button>
      </div>

      {activeTab === 'upgrade' ? (
        <div className="space-y-3">
          {/* Monthly / Yearly Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#8a8f98]">{t('workspace:upgradeSheet.unlimitedLocalVideoEditorAmp')}</span>
            <div className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#08090a] p-0.5">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                    : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >{t('workspace:upgradeSheet.monthly')}</button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                  billingCycle === 'yearly'
                    ? 'bg-[#191a1f] border border-white/[0.16] text-[#f7f8f8]'
                    : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                <span>{t('workspace:upgradeSheet.yearly')}</span>
                <span className="text-[10px] font-mono text-[#22c55e]">{t('workspace:upgradeSheet.k2MonthsFree')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {PAID_TIERS.map((plan) => {
              const isYearly = billingCycle === 'yearly';
              const tier = plan.tier as PaidPublicPlanTier;
              const lookupKey = (isYearly ? plan.yearlyLookupKey : plan.monthlyLookupKey) || `${tier}_${billingCycle}`;
              const display = getPublicPlanDisplayPrice(tier, billingCycle);
              const isRecommended = tier === 'pro' || tier === recommendedTier;
              const isProCenterStage = tier === 'pro';
              const isCurrent =
                wallet.planTier === tier &&
                wallet.hasActiveSubscription &&
                wallet.billingInterval === billingCycle;
              const isBusy = busyKey === `subscription:${lookupKey}`;

              return (
                <div
                  key={tier}
                  className={`relative overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 bg-[#111215] min-w-0 ${
                    isProCenterStage ? 'border-[#7c3aed]/60' : 'border-white/[0.09]'
                  }`}
                >
                  {isProCenterStage && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.18)_0%,transparent_72%)]"
                    />
                  )}
                  <div className="relative space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-sm font-semibold text-[#f7f8f8]">{plan.name}</span>
                      {isProCenterStage && (
                        <span className="font-mono text-[9.5px] uppercase tracking-[0.08em] px-2 py-0.5 rounded-full bg-[#7c3aed]/18 border border-[#7c3aed]/45 text-[#e9d5ff]">{t('workspace:upgradeSheet.recommended')}</span>
                      )}
                    </div>
                    <div>
                      <div className="font-mono text-xl font-semibold text-[#f7f8f8] tabular-nums">
                        {display.primaryPrice}
                        <span className="text-xs font-normal text-[#8a8f98]">{display.periodSuffix}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] font-mono text-[#8a8f98]">
                        <span>{isYearly ? t('workspace:auto.billedYr', { v1: plan.yearlyTotalEur }) : t('workspace:auto.billedMonthly')}</span>
                        {isYearly && (
                          <span className="rounded-full bg-[#22c55e]/12 border border-[#22c55e]/35 px-1.5 py-0.5 text-[10px] font-semibold text-[#22c55e]">{t('workspace:upgradeSheet.save')}{plan.yearlySavingsEur}/yr
                          </span>
                        )}
                      </div>
                    </div>
                    <ul className="space-y-1 text-[11.5px] text-[#d0d6e0] pt-1.5 border-t border-white/[0.08]">
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        <span>
                          {plan.monthlyCredits.toLocaleString()}{' '}{t('workspace:upgradeSheet.crMo')}{plan.outputTranslation})
                        </span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        <span>{plan.rolloverLabel || PUBLIC_ROLLOVER_LABEL}</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                        <span>{t('workspace:upgradeSheet.brainV2UpTo')}{' '}{plan.brainMaxToolSteps}{' '}{t('workspace:upgradeSheet.stepsLiveVideoradar')}</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    data-testid={`upgrade-sheet-cta-${tier}`}
                    disabled={busyKey !== null || isCurrent}
                    onClick={() =>
                      void startCheckout('subscription', lookupKey, {
                        planId: tier,
                        interval: isYearly ? 'year' : 'month',
                      })
                    }
                    className={`relative w-full min-h-[44px] px-3 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${
                      isCurrent
                        ? 'border border-[#22c55e]/35 bg-[#22c55e]/12 text-[#22c55e] cursor-default'
                        : isProCenterStage || isRecommended
                          ? 'bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a]'
                          : 'border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.28] text-[#f7f8f8]'
                    }`}
                  >
                    {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {isCurrent
                        ? t('workspace:auto.currentPlan')
                        : !isSignedIn
                          ? t('workspace:auto.signIn', { v1: plan.name })
                          : t('workspace:auto.choose', { v1: plan.name })}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {TOPUP_PACKS.map((pack) => {
            const isBusy = busyKey === `topup:${pack.lookupKey}`;
            const isBest = pack.lookupKey === 'topup_600';
            return (
              <div
                key={pack.lookupKey}
                className={`relative overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 bg-[#111215] min-w-0 ${
                  isBest ? 'border-[#7c3aed]/60' : 'border-white/[0.09]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-lg font-semibold text-[#f7f8f8] tabular-nums">
                      +{pack.credits}{t('workspace:upgradeSheet.credits')}</span>
                    <span className="font-mono text-base font-semibold text-[#22c55e] tabular-nums">
                      {pack.priceEur}
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-[#22c55e]">
                    {isBest
                      ? t('workspace:upgradeSheet.bestValueNeverExpires')
                      : t('workspace:upgradeSheet.neverExpires')}
                  </div>
                  <p className="text-xs text-[#8a8f98] leading-relaxed">
                    {isBest
                      ? t('workspace:upgradeSheet.topup600Desc')
                      : t('workspace:upgradeSheet.topup250Desc')}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`upgrade-sheet-cta-${pack.lookupKey}`}
                  disabled={busyKey !== null}
                  onClick={() => void startCheckout('topup', pack.lookupKey)}
                  className={`w-full min-h-[44px] px-4 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${
                    isBest
                      ? 'bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a]'
                      : 'border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.28] text-[#f7f8f8]'
                  }`}
                >
                  {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {!isSignedIn ? t('workspace:auto.signInToBuyPack') : t('workspace:auto.buyCredits', { v1: pack.credits, v2: pack.priceEur })}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Existing Subscriber Manage Subscription Portal Link */}
      {isSignedIn && wallet.hasStripeCustomer && (
        <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#8a8f98]">{t('workspace:upgradeSheet.alreadySubscribedViewInvoicesOr')}</span>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => void openPortal()}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-full text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer shrink-0"
          >
            {busyKey === 'portal' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ExternalLink className="w-3.5 h-3.5" />
            )}
            <span>{t('workspace:upgradeSheet.manageSubscription')}</span>
          </button>
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <MobileSheet
        open={wallet.upgradeModalOpen}
        onClose={wallet.closeUpgradeModal}
        title={headerTitle}
        subtitle={headerSubtitle}
        heightMode="tall"
        overlayId="billing-upgrade-topup-sheet"
        tier="MODAL_DIALOG"
        testId="upgrade-topup-sheet"
      >
        {bodyContent}
      </MobileSheet>
    );
  }

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="billing-upgrade-topup-modal"
      onForceClose={wallet.closeUpgradeModal}
    >
      <div
        data-testid="upgrade-topup-modal"
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center p-4 bg-[#08090a]/82 backdrop-blur-sm`}
        onClick={(ev) => {
          if (ev.target === ev.currentTarget) wallet.closeUpgradeModal();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={headerTitle}
          className="w-full max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-3xl border border-white/[0.1] bg-[#111215] p-6 shadow-[0_32px_90px_rgba(0,0,0,0.75)] space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#8a8f98]">{t('workspace:upgradeSheet.youtumaxCreditsEur')}</div>
              <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#f7f8f8] mt-0.5">{headerTitle}</h2>
              <p className="text-xs text-[#8a8f98] mt-1">{headerSubtitle}</p>
            </div>
            <button
              type="button"
              data-testid="upgrade-topup-close-btn"
              onClick={wallet.closeUpgradeModal}
              aria-label={t('workspace:upgradeSheet.closeUpgradeModal')}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {bodyContent}
        </div>
      </div>
    </OverlayPortal>
  );
};
