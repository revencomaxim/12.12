import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthUser as User } from '../types/auth';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Cloud,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  NotebookPen,
  PlusCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { getSupabaseAccessToken } from '../lib/supabaseClient';
import { AdminBillingTelemetryCard } from './AdminBillingTelemetryCard';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import type { SelectedPlanPayload } from './landing/LandingPage';
import {
  PUBLIC_PLAN_ORDER,
  PUBLIC_PLANS,
  PUBLIC_ROLLOVER_LABEL,
  PUBLIC_TOPUP_PACKS,
  formatEurCents,
} from '../utils/publicPricingCatalog';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface WorkspacePlanUsageViewProps {
  user: User | null;
  isGuestSession: boolean;
  isSigningIn: boolean;
  selectedPlan: SelectedPlanPayload | null;
  scriptsCount: number;
  carouselsCount: number;
  notesCount: number;
  boardsCount: number;
  blueprintsCount: number;
  cloudSynced: boolean;
  pendingCloudSyncCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onExitGuest: () => void;
  onOpenSettings: () => void;
  onDownloadBackup: () => void;
  onOpenSystemStatus?: () => void;
  canViewSystemStatus?: boolean;
}

type PlanTierKey = 'free' | 'starter' | 'pro' | 'studio';
type PaidPlanTierKey = Exclude<PlanTierKey, 'free'>;
type BillingCycleToggle = 'monthly' | 'yearly';

interface LiveBillingWallet {
  userId: string;
  planTier: PlanTierKey;
  effectivePlanTier?: PlanTierKey;
  isReverseTrial?: boolean;
  trialEndsAt?: string | null;
  trialDaysRemaining?: number;
  billingInterval: 'none' | 'monthly' | 'yearly';
  subscriptionStatus: 'none' | 'active' | 'trialing' | 'past_due' | 'canceled';
  monthlyCredits: number;
  monthlyCreditCap: number;
  topupCredits: number;
  totalCredits: number;
  currentPeriodEnd: string | null;
  nextCreditResetAt: string | null;
  isUnlimitedOwner: boolean;
  brainMaxToolSteps: number;
  hasStripeCustomer: boolean;
  hasActiveSubscription: boolean;
  updatedAt: string;
}

interface BillingLedgerItem {
  id: string;
  actionKey: string;
  status: 'reserved' | 'settled' | 'refunded' | 'grant';
  creditsDelta: number;
  monthlyDelta: number;
  topupDelta: number;
  createdAt: string;
}

interface PublicPlanItem {
  tier: PlanTierKey;
  name: string;
  tagline: string;
  currency: 'eur';
  monthlyCredits: number;
  starterLifetimeCredits: number;
  brainMaxToolSteps: number;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  yearlyEffectiveMonthlyCents: number;
  yearlySavingsCents?: number;
  outputTranslation?: string;
  rolloverLabel?: string | null;
  monthlyLookupKey: string | null;
  yearlyLookupKey: string | null;
  monthlyConfigured: boolean;
  yearlyConfigured: boolean;
  highlights: string[];
}

interface PublicTopupItem {
  lookupKey: 'topup_250' | 'topup_600';
  name: string;
  credits: number;
  currency: 'eur';
  unitAmountCents: number;
  configured: boolean;
}

interface BillingStatusResponse {
  wallet: LiveBillingWallet;
  recentLedger: BillingLedgerItem[];
  catalog: {
    currency: 'eur';
    plans: PublicPlanItem[];
    topups: PublicTopupItem[];
  };
  stripeConfigured: boolean;
  automaticTaxEnabled: boolean;
}

const FALLBACK_EUR_PLANS: PublicPlanItem[] = PUBLIC_PLAN_ORDER.map((tier) => {
  const spec = PUBLIC_PLANS[tier];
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
    yearlySavingsCents: spec.yearlySavingsEur * 100,
    outputTranslation: spec.outputTranslation,
    rolloverLabel: spec.rolloverLabel,
    monthlyLookupKey: spec.monthlyLookupKey,
    yearlyLookupKey: spec.yearlyLookupKey,
    monthlyConfigured: true,
    yearlyConfigured: true,
    highlights: [...spec.highlights],
  };
});

const FALLBACK_EUR_TOPUPS: PublicTopupItem[] = PUBLIC_TOPUP_PACKS.map((pack) => ({
  lookupKey: pack.lookupKey,
  name: `${pack.label} Pack`,
  credits: pack.credits,
  currency: pack.currency,
  unitAmountCents: pack.unitAmountCents,
  configured: true,
}));

function formatEurFromCents(cents: number, stripWholeZero = false): string {
  return formatEurCents(cents, { trimWholeEuros: stripWholeZero });
}

function formatResetDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function mapLegacyTierToPlanTier(tier: SelectedPlanPayload['tier'] | undefined): PlanTierKey {
  if (tier === 'pro') return 'pro';
  if (tier === 'studio') return 'studio';
  if (tier === 'starter' || tier === 'creator') return 'starter';
  return 'free';
}

function formatStatusBadge(
  status: LiveBillingWallet['subscriptionStatus'],
  isOwner: boolean,
  t: (key: string) => string
): {
  label: string;
  className: string;
} {
  if (isOwner) {
    return {
      label: t('workspace:planUsage.statusUnlimitedOwner'),
      className: 'border-[#22c55e]/35 bg-[#22c55e]/12 text-[#22c55e]',
    };
  }
  switch (status) {
    case 'active':
      return {
        label: t('workspace:planUsage.statusActive'),
        className: 'border-[#22c55e]/35 bg-[#22c55e]/12 text-[#22c55e]',
      };
    case 'trialing':
      return {
        label: t('workspace:planUsage.statusTrialing'),
        className: 'border-[#7c3aed]/40 bg-[#7c3aed]/15 text-[#e9d5ff]',
      };
    case 'past_due':
      return {
        label: t('workspace:planUsage.statusPastDue'),
        className: 'border-[#ef4444]/40 bg-[#ef4444]/15 text-[#fecaca]',
      };
    case 'canceled':
      return {
        label: t('workspace:planUsage.statusCanceled'),
        className: 'border-white/[0.14] bg-[#191a1f] text-[#d0d6e0]',
      };
    default:
      return {
        label: t('workspace:planUsage.statusFreePlan'),
        className: 'border-white/[0.14] bg-[#191a1f] text-[#d0d6e0]',
      };
  }
}

export const WorkspacePlanUsageView: React.FC<WorkspacePlanUsageViewProps> = ({
  user,
  isGuestSession,
  isSigningIn,
  selectedPlan,
  scriptsCount,
  carouselsCount,
  notesCount,
  boardsCount,
  blueprintsCount,
  cloudSynced,
  pendingCloudSyncCount,
  onSignIn,
  onSignOut,
  onExitGuest,
  onOpenSettings,
  onDownloadBackup,
  onOpenSystemStatus,
  canViewSystemStatus = false,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const globalWallet = useBillingWallet();
  const [billingCycle, setBillingCycle] = useState<BillingCycleToggle>(
    selectedPlan?.billingCycle === 'monthly' ? 'monthly' : 'yearly'
  );
  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [isLoadingBilling, setIsLoadingBilling] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [pendingActionKey, setPendingActionKey] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'canceled' | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const state = params.get('billing');
    if (state === 'success' || state === 'canceled') {
      setCheckoutBanner(state);
    }
  }, []);

  const loadBillingStatus = useCallback(async () => {
    if (!user) {
      setBillingStatus(null);
      setBillingError(null);
      return;
    }

    setIsLoadingBilling(true);
    setBillingError(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setBillingStatus(null);
        return;
      }

      const res = await fetch('/api/billing/status', {
        method: 'GET',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'fetch',
        },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string' ? errBody.error : `Billing status failed (${res.status})`
        );
      }

      const data = (await res.json()) as BillingStatusResponse;
      setBillingStatus(data);
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : 'Unable to load live billing status.');
    } finally {
      setIsLoadingBilling(false);
    }
  }, [user]);

  useEffect(() => {
    void loadBillingStatus();
  }, [loadBillingStatus]);

  const handleStartCheckout = useCallback(
    async (
      kind: 'subscription' | 'topup',
      lookupKey: string,
      subscriptionMeta?: { planId: PaidPlanTierKey; interval: 'month' | 'year' }
    ) => {
      if (!user) {
        onSignIn();
        return;
      }
      setPendingActionKey(`${kind}:${lookupKey}`);
      setBillingError(null);
      try {
        const token = await getSupabaseAccessToken();
        if (!token) {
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
          throw new Error(data.error || 'Could not start Stripe Checkout session.');
        }
        window.location.assign(data.url);
      } catch (err) {
        setBillingError(err instanceof Error ? err.message : 'Unable to launch checkout.');
        setPendingActionKey(null);
      }
    },
    [onSignIn, user]
  );

  const handleOpenBillingPortal = useCallback(async () => {
    if (!user) {
      onSignIn();
      return;
    }
    setPendingActionKey('portal');
    setBillingError(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        onSignIn();
        return;
      }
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
      setBillingError(err instanceof Error ? err.message : 'Unable to open billing portal.');
      setPendingActionKey(null);
    }
  }, [onSignIn, user]);

  const plans = billingStatus?.catalog?.plans?.length
    ? billingStatus.catalog.plans
    : FALLBACK_EUR_PLANS;
  const topups = billingStatus?.catalog?.topups?.length
    ? billingStatus.catalog.topups
    : FALLBACK_EUR_TOPUPS;

  const paidPlans = useMemo(
    () => plans.filter((p): p is PublicPlanItem & { tier: PaidPlanTierKey } => p.tier !== 'free'),
    [plans]
  );

  const wallet = billingStatus?.wallet ?? null;
  const currentTier: PlanTierKey = wallet?.planTier ?? mapLegacyTierToPlanTier(selectedPlan?.tier);
  const currentPlanSpec = plans.find((p) => p.tier === currentTier) ?? FALLBACK_EUR_PLANS[0];

  const monthlyCredits = wallet?.monthlyCredits ?? 0;
  const monthlyCreditCap = wallet?.monthlyCreditCap ?? currentPlanSpec.monthlyCredits;
  const topupCredits = wallet?.topupCredits ?? 30;
  const totalCredits = wallet?.totalCredits ?? monthlyCredits + topupCredits;
  const isReverseTrial = Boolean(wallet?.isReverseTrial ?? globalWallet.isReverseTrial);
  const trialDaysRemaining = wallet?.trialDaysRemaining ?? globalWallet.trialDaysRemaining;
  const monthlyProgressPct =
    monthlyCreditCap > 0
      ? Math.max(0, Math.min(100, Math.round((monthlyCredits / monthlyCreditCap) * 100)))
      : 0;

  const statusBadge = formatStatusBadge(
    wallet?.subscriptionStatus ?? 'none',
    Boolean(wallet?.isUnlimitedOwner),
    t
  );

  const activePriceSummary = useMemo(() => {
    const perMo = t('workspace:planUsage.perMonth');
    const perYr = t('workspace:planUsage.perYear');
    if (currentPlanSpec.tier === 'free') return `€0${perMo}`;
    if (wallet?.billingInterval === 'yearly') {
      return t('workspace:planUsage.yearlyPriceSummary', {
        monthly: `${formatEurFromCents(currentPlanSpec.yearlyEffectiveMonthlyCents)}${perMo}`,
        yearly: `${formatEurFromCents(currentPlanSpec.yearlyPriceCents, true)}${perYr}`,
      });
    }
    return `${formatEurFromCents(currentPlanSpec.monthlyPriceCents)}${perMo}`;
  }, [currentPlanSpec, wallet?.billingInterval, t]);

  const usageStats = [
    { label: t('workspace:planUsage.statScripts'), value: scriptsCount, icon: FileText },
    { label: t('workspace:planUsage.statCarousels'), value: carouselsCount, icon: Layers },
    { label: t('workspace:planUsage.statQuickNotes'), value: notesCount, icon: NotebookPen },
    { label: t('workspace:planUsage.statAiBoards'), value: boardsCount, icon: Sparkles },
  ];

  return (
    <div
      data-testid="workspace-plan-usage-view"
      className="relative max-w-5xl w-full mx-auto overflow-x-clip px-4 sm:px-6 md:pl-36 md:pr-6 xl:px-36 py-6 md:py-8 space-y-6 bg-[#08090a] text-[#f7f8f8]"
    >
      {/* Restrained localized top accent halo */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.08)_0%,transparent_70%)] -z-10" />

      {/* Post-Checkout Return Banner */}
      {checkoutBanner === 'success' && (
        <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3 text-xs sm:text-sm text-emerald-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="truncate">{t('workspace:planUsage.paymentConfirmedYourYoutumaxCredits')}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setCheckoutBanner(null);
              void loadBillingStatus();
            }}
            className="min-h-[44px] px-3 rounded-full border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-medium text-emerald-100 shrink-0 cursor-pointer"
          >{t('workspace:planUsage.refresh')}</button>
        </div>
      )}

      {checkoutBanner === 'canceled' && (
        <div className="rounded-2xl border border-sky-400/35 bg-sky-500/10 px-4 py-3 text-xs sm:text-sm text-sky-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-sky-300 shrink-0" />
            <span className="truncate">{t('workspace:planUsage.checkoutWasCanceledNoCharges')}</span>
          </div>
          <button
            type="button"
            onClick={() => setCheckoutBanner(null)}
            className="min-h-[44px] px-3 rounded-full border border-sky-400/30 bg-sky-500/15 text-xs font-medium text-sky-100 shrink-0 cursor-pointer"
          >{t('workspace:planUsage.dismiss')}</button>
        </div>
      )}

      {billingError && (
        <div className="rounded-2xl border border-red-400/35 bg-red-500/12 px-4 py-3 text-xs sm:text-sm text-red-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-300 shrink-0" />
            <span className="break-words min-w-0">{billingError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBillingError(null)}
            className="min-h-[44px] px-3 rounded-full border border-red-400/30 bg-red-500/15 text-xs font-medium text-red-100 shrink-0 cursor-pointer"
          >{t('workspace:planUsage.close')}</button>
        </div>
      )}

      {/* Header */}
      <header className="rounded-3xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98] mb-1">{t('workspace:planUsage.creatorDnaBillingAmpCredits')}</div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#f7f8f8]">{t('workspace:planUsage.planAmpUsage')}</h1>
          <p className="text-xs sm:text-sm text-[#8a8f98] mt-1">{t('workspace:planUsage.liveCreditWalletEurSubscriptions')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {user && (
            <button
              type="button"
              onClick={() => {
                void loadBillingStatus();
                void globalWallet.refreshWallet();
              }}
              disabled={isLoadingBilling}
              aria-label={t('workspace:planUsage.refreshCreditWallet')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-4 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#d0d6e0] ${isLoadingBilling ? 'animate-spin' : ''}`}
              />
              <span>{t('workspace:planUsage.refresh')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-[#d0d6e0]" />
            <span>{t('workspace:planUsage.studioSettings')}</span>
          </button>
          <button
            type="button"
            onClick={onDownloadBackup}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#8a8f98]" />
            <span>{t('workspace:planUsage.backupJson')}</span>
          </button>
        </div>
      </header>

      {/* Live Credit Wallet + Account Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section
          data-testid="live-credit-wallet-card"
          className="min-w-0 rounded-3xl border border-white/[0.09] bg-[#111215] p-5 md:p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-[#8a8f98]">
                <CreditCard className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('workspace:planUsage.activeTierAmpWallet')}</span>
              <span
                className={`font-mono text-[11px] px-3 py-1 rounded-full border ${statusBadge.className}`}
              >
                {statusBadge.label}
              </span>
            </div>

            {!wallet?.isUnlimitedOwner && currentTier === 'free' && (
              <div className="flex items-center">
                <button
                  type="button"
                  data-testid="plan-usage-trial-pill"
                  onClick={() =>
                    globalWallet.openUpgradeModal({ type: 'manual', defaultTab: 'upgrade' })
                  }
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                    isReverseTrial
                      ? 'border-[#7c3aed]/50 bg-[#7c3aed]/15 text-[#e9d5ff] hover:border-[#7c3aed]/80'
                      : 'border-white/[0.14] bg-[#191a1f] text-[#d0d6e0] hover:border-white/[0.26] hover:text-[#f7f8f8]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isReverseTrial
                      ? t('workspace:auto.proPreviewDLeft', { v1: Math.max(1, trialDaysRemaining) })
                      : t('workspace:auto.freePreviewUpgrade')}
                  </span>
                </button>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-[#f7f8f8]">
                  YouTuMax {currentPlanSpec.name}
                </h2>
                <span className="font-mono text-xs text-[#d0d6e0] tabular-nums">
                  {activePriceSummary}
                </span>
              </div>
              <p className="text-xs text-[#8a8f98] mt-1 leading-relaxed">
                {t(`workspace:planCatalog.${currentPlanSpec.tier}.tagline`)}
              </p>
            </div>

            {/* Separate Monthly Credits vs. Top-Up Credits */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-3.5 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('workspace:planUsage.monthlyCredits')}</span>
                </div>
                <div className="text-xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
                  {wallet?.isUnlimitedOwner ? (
                    <span className="inline-flex items-center gap-1.5 text-[#22c55e]">
                      <InfinityIcon className="w-5 h-5" />{t('workspace:planUsage.unlimited')}</span>
                  ) : (
                    <>
                      {monthlyCredits.toLocaleString()}
                      <span className="text-xs font-normal text-[#8a8f98]">
                        {' '}
                        / {monthlyCreditCap.toLocaleString()}
                      </span>
                    </>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#22c55e] transition-all"
                    style={{ width: `${wallet?.isUnlimitedOwner ? 100 : monthlyProgressPct}%` }}
                  />
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
                  <CalendarClock className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                  <span className="truncate">
                    {t('workspace:planUsage.nextReset')}{' '}{formatResetDate(wallet?.nextCreditResetAt ?? null)}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-3.5 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
                  <span className="inline-flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5 text-[#22c55e]" />{t('workspace:planUsage.topUpCredits')}</span>
                </div>
                <div className="text-xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
                  {topupCredits.toLocaleString()}
                  <span className="text-xs font-normal text-[#8a8f98]">{' '}{t('workspace:planUsage.cr')}</span>
                </div>
                <div className="text-[11px] text-[#22c55e]">{t('workspace:planUsage.neverExpireDrainedOnlyAfter')}</div>
                <div className="text-[11px] font-mono tabular-nums text-[#8a8f98]">
                  {t('workspace:planUsage.totalAvailable')}{' '}{totalCredits.toLocaleString()}{' '}{t('workspace:planUsage.cr')}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#8a8f98]">
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Sparkles className="w-3.5 h-3.5 text-[#7c3aed]" />
                {t('workspace:planUsage.brainV2Cap')}{' '}{wallet?.brainMaxToolSteps ?? currentPlanSpec.brainMaxToolSteps}{' '}{t('workspace:planUsage.toolStepsTurn')}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <ShieldCheck className="w-3.5 h-3.5 text-[#22c55e]" />
                {blueprintsCount}{' '}{t('workspace:planUsage.referenceBlueprintsUnlocked')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {user && wallet?.hasStripeCustomer && (
              <button
                type="button"
                data-testid="manage-subscription-btn"
                disabled={pendingActionKey !== null}
                onClick={() => void handleOpenBillingPortal()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#ffffff] hover:bg-[#e7e9ee] text-xs font-semibold text-[#08090a] cursor-pointer disabled:opacity-50 transition-colors"
              >
                {pendingActionKey === 'portal' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                <span>{t('workspace:planUsage.manageSubscription')}</span>
              </button>
            )}

            {canViewSystemStatus && onOpenSystemStatus && (
              <button
                type="button"
                onClick={onOpenSystemStatus}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors"
              >{t('workspace:planUsage.viewSystemStatusAdmin')}</button>
            )}
          </div>
        </section>

        <section className="min-w-0 rounded-3xl border border-white/[0.09] bg-[#111215] p-5 md:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-[#8a8f98]">
                <Cloud className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('workspace:planUsage.accountAmpSync')}</span>
              <span
                className={`font-mono text-[11px] px-3 py-1 rounded-full border ${
                  cloudSynced
                    ? 'border-[#22c55e]/35 bg-[#22c55e]/12 text-[#22c55e]'
                    : 'border-white/[0.1] bg-[#191a1f] text-[#8a8f98]'
                }`}
              >
                {cloudSynced
                  ? pendingCloudSyncCount > 0
                    ? t('workspace:auto.syncingQueued', { v1: pendingCloudSyncCount })
                    : t('workspace:nav.shell.cloudSynced')
                  : t('workspace:auto.localSession')}
              </span>
            </div>

            <div>
              <h2 className="text-base font-semibold text-[#f7f8f8] truncate">
                {user?.displayName ||
                  user?.email ||
                  (isGuestSession
                    ? t('workspace:auto.guestSession')
                    : t('workspace:auto.localCreator'))}
              </h2>
              <p className="text-xs text-[#8a8f98] mt-0.5 break-words">
                {user?.email ||
                  (isGuestSession
                    ? t('workspace:planUsage.signInToSyncBody')
                    : t('workspace:planUsage.workspaceSavedLocally'))}
              </p>
            </div>

            {/* Credit Top-Up Packs (One-time EUR) */}
            <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.1em] text-[#8a8f98]">{t('workspace:planUsage.instantCreditTopUpsNever')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {topups.map((pack) => {
                  const actionId = `topup:${pack.lookupKey}`;
                  const isBusy = pendingActionKey === actionId;
                  return (
                    <button
                      key={pack.lookupKey}
                      type="button"
                      data-testid={`buy-${pack.lookupKey}`}
                      disabled={pendingActionKey !== null || !pack.configured}
                      onClick={() => void handleStartCheckout('topup', pack.lookupKey)}
                      className="min-h-[44px] px-3.5 py-2.5 rounded-2xl border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.24] text-left flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#f7f8f8] flex items-center gap-1.5 whitespace-nowrap">
                          <PlusCircle className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                          <span>+{pack.credits}{' '}{t('workspace:planUsage.cr')}</span>
                        </div>
                        <div className="text-[11px] text-[#8a8f98]">{t('workspace:planUsage.oneTimePack')}</div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#f7f8f8] tabular-nums shrink-0 flex items-center gap-1">
                        {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {formatEurFromCents(pack.unitAmountCents)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.08]">
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-[#ef4444]/35 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-xs font-semibold text-[#fecaca] cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('workspace:planUsage.signOut')}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={onSignIn}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#ffffff] hover:bg-[#e7e9ee] text-xs font-semibold text-[#08090a] cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isSigningIn ? t('workspace:auto.signingIn') : t('workspace:nav.shell.signInToSync')}</span>
                </button>
                {isGuestSession && (
                  <button
                    type="button"
                    onClick={onExitGuest}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('workspace:planUsage.exitGuest')}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* EUR Subscription Plans Grid */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98]">{t('workspace:planUsage.creatorPlansEur')}</div>
            <h2 className="text-base sm:text-lg font-semibold tracking-[-0.02em] text-[#f7f8f8]">{t('workspace:planUsage.upgradeYourMonthlyCreditAllowance')}</h2>
          </div>

          <div
            role="group"
            aria-label={t('workspace:planUsage.billingIntervalToggle')}
            className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#111215] p-1 self-start sm:self-auto"
          >
            <button
              type="button"
              data-testid="billing-toggle-monthly"
              onClick={() => setBillingCycle('monthly')}
              className={`min-h-[44px] px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-[#ffffff] text-[#08090a]'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >{t('workspace:planUsage.monthly')}</button>
            <button
              type="button"
              data-testid="billing-toggle-yearly"
              onClick={() => setBillingCycle('yearly')}
              className={`min-h-[44px] px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                billingCycle === 'yearly'
                  ? 'bg-[#ffffff] text-[#08090a]'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <span>{t('workspace:planUsage.yearly2MonthsFree')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {paidPlans.map((plan) => {
            const isYearly = billingCycle === 'yearly';
            const paidTier = plan.tier as PaidPlanTierKey;
            const lookupKey = isYearly ? plan.yearlyLookupKey : plan.monthlyLookupKey;
            const isConfigured = isYearly ? plan.yearlyConfigured : plan.monthlyConfigured;
            const displayMonthlyCents = isYearly
              ? plan.yearlyEffectiveMonthlyCents
              : plan.monthlyPriceCents;
            const savingsCents =
              plan.yearlySavingsCents ?? PUBLIC_PLANS[paidTier].yearlySavingsEur * 100;
            const planOutputTranslation =
              plan.outputTranslation ?? PUBLIC_PLANS[paidTier].outputTranslation;
            const planRolloverLabel = plan.rolloverLabel ?? PUBLIC_ROLLOVER_LABEL;
            const isCurrentTier =
              wallet?.planTier === plan.tier &&
              (wallet.subscriptionStatus === 'active' || wallet.subscriptionStatus === 'trialing') &&
              wallet.billingInterval === billingCycle;
            const isPopular = plan.tier === 'pro';
            const actionId = `subscription:${lookupKey || plan.tier}`;
            const isBusy = pendingActionKey === actionId;

            return (
              <div
                key={plan.tier}
                data-testid={`plan-card-${plan.tier}`}
                className={`relative overflow-hidden min-w-0 rounded-3xl border p-5 flex flex-col justify-between gap-4 bg-[#111215] ${
                  isPopular ? 'border-[#7c3aed]/60' : 'border-white/[0.09]'
                }`}
              >
                {isPopular && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.18)_0%,transparent_72%)]"
                  />
                )}
                <div className="relative space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#f7f8f8]">
                      YouTuMax {plan.name}
                    </h3>
                    {isPopular && (
                      <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-2.5 py-1 rounded-full border border-[#7c3aed]/45 bg-[#7c3aed]/18 text-[#e9d5ff]">{t('workspace:planUsage.recommended')}</span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
                        {formatEurFromCents(displayMonthlyCents, true)}
                      </span>
                      <span className="text-xs text-[#8a8f98]">{t('workspace:planUsage.perMonth')}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#8a8f98] mt-1">
                      <span>
                        {isYearly
                          ? t('workspace:auto.billedYr2', { v1: formatEurFromCents(plan.yearlyPriceCents, true) })
                          : t('workspace:auto.billedMonthlyCrMo', { v1: plan.monthlyCredits.toLocaleString(), v2: planOutputTranslation })}
                      </span>
                      {isYearly && (
                        <span className="rounded-full bg-[#22c55e]/12 border border-[#22c55e]/35 px-2 py-0.5 text-[10px] font-semibold text-[#22c55e]">{t('workspace:planUsage.save')}{formatEurFromCents(savingsCents, true)}/yr
                        </span>
                      )}
                    </div>
                    {isYearly && (
                      <div className="text-[11px] font-mono text-[#d0d6e0] mt-1">
                        {plan.monthlyCredits.toLocaleString()}{' '}{t('workspace:planUsage.crMo')}{planOutputTranslation}) ·{' '}
                        {planRolloverLabel}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-[#8a8f98] leading-relaxed">
                    {t(`workspace:planCatalog.${plan.tier}.tagline`)}
                  </p>

                  <ul className="space-y-1.5 pt-2 border-t border-white/[0.08] text-xs text-[#d0d6e0]">
                    {plan.highlights.map((item, idx) => (
                      <li key={item} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22c55e] shrink-0 mt-0.5" />
                        <span>{t(`workspace:planCatalog.${plan.tier}.h${idx}`)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  data-testid={`subscribe-${plan.tier}`}
                  disabled={
                    pendingActionKey !== null ||
                    isCurrentTier ||
                    !lookupKey ||
                    !isConfigured
                  }
                  onClick={() => {
                    if (lookupKey) {
                      void handleStartCheckout('subscription', lookupKey, {
                        planId: paidTier,
                        interval: isYearly ? 'year' : 'month',
                      });
                    }
                  }}
                  className={`relative w-full min-h-[44px] px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                    isCurrentTier
                      ? 'border border-[#22c55e]/35 bg-[#22c55e]/12 text-[#22c55e] cursor-default'
                      : isPopular
                        ? 'bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a]'
                        : 'border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.28] text-[#f7f8f8]'
                  }`}
                >
                  {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {isCurrentTier
                      ? t('workspace:auto.currentActivePlan')
                      : !user
                        ? t('workspace:auto.signInToChoose', { v1: plan.name })
                        : t('workspace:auto.choose', { v1: plan.name })}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Credit Ledger Activity (when authenticated and non-empty) */}
      {user && billingStatus?.recentLedger && billingStatus.recentLedger.length > 0 && (
        <section className="space-y-3">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98] px-1">{t('workspace:planUsage.recentCreditActivity')}</div>
          <div className="rounded-3xl border border-white/[0.09] bg-[#111215] divide-y divide-white/[0.08] overflow-hidden">
            {billingStatus.recentLedger.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[#f7f8f8] truncate">{item.actionKey}</div>
                  <div className="text-[11px] text-[#8a8f98]">
                    {item.status} · {formatResetDate(item.createdAt)}
                  </div>
                </div>
                <span
                  className={`font-mono font-semibold tabular-nums shrink-0 ${
                    item.creditsDelta >= 0 ? 'text-[#22c55e]' : 'text-[#d0d6e0]'
                  }`}
                >
                  {item.creditsDelta >= 0 ? `+${item.creditsDelta}` : item.creditsDelta}{t('workspace:planUsage.cr')}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Owner-Only Live Margin & API Cost Telemetry (hidden unless isUnlimitedOwner === true) */}
      <AdminBillingTelemetryCard />

      {/* Real Workspace Inventory Counts */}
      <section className="space-y-3">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98] px-1">{t('workspace:planUsage.workspaceInventory')}</div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {usageStats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="min-w-0 rounded-3xl border border-white/[0.09] bg-[#111215] p-4 sm:p-5 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#8a8f98] truncate">{stat.label}</span>
                  <Icon className="w-4 h-4 text-[#d0d6e0] shrink-0" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
                  {stat.value}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
