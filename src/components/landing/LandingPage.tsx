import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthModalPlan, EmailRegisterOutcome } from './AuthModal';
import { FeatureSplitCarousel } from './FeatureSplitCarousel';
import { detectInAppBrowser } from '../../utils/inAppBrowser';
import {
  PUBLIC_FREE_STARTER_CREDITS,
  PUBLIC_PAID_PLAN_ORDER,
  PUBLIC_PLANS,
  formatEurCents,
  getPublicPlanDisplayPrice,
  type PaidPublicPlanTier,
  type PublicBillingCycle,
  type PublicPlanTier,
} from '../../utils/publicPricingCatalog';
import {
  LANDING_HERO_EYEBROW,
  LANDING_HERO_HEADLINE,
  LANDING_HERO_MICROCOPY,
  LANDING_HERO_PRIMARY_CTA,
  LANDING_HERO_SUBHEADLINE,
  buildSubscriptionLookupKey,
  clearPendingCheckoutPlan,
  formatPendingPlanContinueBadge,
  isPaidPublicTier,
  normalizePublicTierKey,
  savePendingCheckoutPlan,
} from '../../utils/landingMinimalModel';
import {
  billingCycleToInterval,
  captureLandingAttribution,
  readStoredLandingAttribution,
} from '../../utils/landingCheckoutHandoff';

const AuthModal = lazy(() =>
  import('./AuthModal').then((m) => ({ default: m.AuthModal }))
);

export type PricingTierKey = PublicPlanTier | 'creator';
export type BillingCycle = PublicBillingCycle;

export interface SelectedPlanPayload {
  tier: PricingTierKey;
  billingCycle: BillingCycle;
}

export interface LandingPageProps {
  isAuthenticated?: boolean;
  isSigningIn?: boolean;
  authError?: string | null;
  inIframePopupBlocked?: boolean;
  standaloneSignInUrl?: string;
  guestNotice?: string | null;
  initialAuthOpen?: boolean;
  initialAuthMode?: 'signin' | 'signup';
  initialSelectedPlan?: SelectedPlanPayload | null;
  onClearAuthError?: () => void;
  onGoogleSignIn?: () => Promise<void>;
  onGoogleSignInRedirect?: () => Promise<void>;
  onEmailSignIn?: (email: string, password: string) => Promise<void>;
  onEmailRegister?: (
    name: string,
    email: string,
    password: string
  ) => Promise<EmailRegisterOutcome | void>;
  onSendEmailOtp?: (email: string) => Promise<void>;
  onVerifyEmailOtp?: (email: string, token: string) => Promise<void>;
  onResetPassword?: (email: string) => Promise<void>;
  onEnterGuestMode?: () => Promise<void> | void;
  onAuthSuccess?: () => void;
  onEnterWorkspace?: () => void;
  onStartPaidCheckout?: (tier: PaidPublicPlanTier, billingCycle: BillingCycle) => Promise<void>;
  onNavigatePath?: (path: string) => void;
}

interface PaidCardCopy {
  audience: string;
  leadIn?: string;
  included: readonly string[];
  excluded?: readonly string[];
}

const PAID_CARD_COPY: Readonly<Record<PaidPublicPlanTier, PaidCardCopy>> = Object.freeze({
  starter: {
    audience: 'For weekly solo creators',
    included: [
      'VideoRadar outlier feed',
      'Ask AI hook remixer',
      'Script Studio',
      '1 tracked channel',
    ],
    excluded: ['Voice Match (Brain V2)', 'Visual Studio 9:16 Storyboards'],
  },
  pro: {
    audience: 'For growing creators publishing weekly',
    leadIn: 'Everything in Starter, plus:',
    included: [
      'Voice-Matched Scripts (Brain V2)',
      'Visual Studio 9:16 Storyboards',
      'Channel Pulse (5 channels)',
    ],
  },
  studio: {
    audience: 'For creator teams & agencies',
    leadIn: 'Everything in Pro, plus:',
    included: [
      'Unlimited voice profiles',
      '20 tracked channels',
      'Priority generation',
      'EU B2B VAT invoice',
    ],
  },
});

function buildPlanModalPayload(tier: PricingTierKey, cycle: BillingCycle): AuthModalPlan {
  const normalized = normalizePublicTierKey(tier);
  const display = getPublicPlanDisplayPrice(normalized, cycle);
  return {
    tier: normalized,
    billingCycle: cycle,
    priceLabel:
      normalized === 'free' ? '€0 forever' : `${display.primaryPrice}${display.periodSuffix}`,
    trialLabel: `${PUBLIC_FREE_STARTER_CREDITS} free starter credits included`,
    continueBadge: formatPendingPlanContinueBadge(normalized, cycle),
  };
}

async function fallbackDirectCheckout(
  tier: PaidPublicPlanTier,
  billingCycle: BillingCycle
): Promise<void> {
  const { getSupabaseAccessToken } = await import('../../lib/supabaseClient');
  const token = await getSupabaseAccessToken();
  const lookupKey = buildSubscriptionLookupKey(tier, billingCycle);
  const interval = billingCycleToInterval(billingCycle);
  const attribution = readStoredLandingAttribution();
  const res = await fetch('/api/billing/checkout', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Requested-With': 'fetch',
    },
    body: JSON.stringify({
      kind: 'subscription',
      planId: tier,
      interval,
      lookupKey,
      ...attribution,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Could not start Stripe Checkout session.');
  }
  window.location.assign(data.url);
}

export const LandingPage: React.FC<LandingPageProps> = ({
  isAuthenticated = false,
  isSigningIn = false,
  authError = null,
  inIframePopupBlocked = false,
  standaloneSignInUrl,
  guestNotice = null,
  initialAuthOpen = false,
  initialAuthMode,
  initialSelectedPlan = null,
  onClearAuthError,
  onGoogleSignIn,
  onGoogleSignInRedirect,
  onEmailSignIn,
  onEmailRegister,
  onSendEmailOtp,
  onVerifyEmailOtp,
  onResetPassword,
  onEnterGuestMode,
  onAuthSuccess,
  onEnterWorkspace,
  onStartPaidCheckout,
  onNavigatePath,
}) => {
  const inAppBrowser = useMemo(() => detectInAppBrowser(), []);
  const [escapeStripDismissed, setEscapeStripDismissed] = useState(false);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    initialSelectedPlan?.billingCycle ?? 'yearly'
  );
  const [checkoutBusyTier, setCheckoutBusyTier] = useState<PublicPlanTier | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [showMobileStickyCta, setShowMobileStickyCta] = useState(false);
  const heroCtaRef = useRef<HTMLDivElement | null>(null);

  const [authModalState, setAuthModalState] = useState<{
    open: boolean;
    mode: 'signin' | 'signup';
    selectedPlan: AuthModalPlan | null;
  }>(() => ({
    open: !isAuthenticated && Boolean(initialAuthOpen || authError || guestNotice),
    mode: initialAuthMode ?? (initialSelectedPlan ? 'signup' : 'signin'),
    selectedPlan: initialSelectedPlan
      ? buildPlanModalPayload(initialSelectedPlan.tier, initialSelectedPlan.billingCycle)
      : null,
  }));

  // Capture first-touch UTM & in-app browser attribution once on landing mount
  useEffect(() => {
    captureLandingAttribution();
  }, []);

  // Show mobile sticky thumb-zone CTA bar smoothly when the hero CTA leaves the viewport
  useEffect(() => {
    const el = heroCtaRef.current;
    if (!el || typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setShowMobileStickyCta(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      },
      { threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep modal open if an external redirect sign-in error or guest expiration notice arrives
  useEffect(() => {
    if (!isAuthenticated && (authError || guestNotice)) {
      setAuthModalState((prev) => (prev.open ? prev : { ...prev, open: true }));
    }
  }, [isAuthenticated, authError, guestNotice]);

  const handlePublicLinkClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
      if (!onNavigatePath) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      onNavigatePath(path);
    },
    [onNavigatePath]
  );

  const handleCancelSubscriptionClick = useCallback(
    async (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (isAuthenticated) {
        try {
          const { getSupabaseAccessToken } = await import('../../lib/supabaseClient');
          const token = await getSupabaseAccessToken();
          if (token) {
            const res = await fetch('/api/billing/portal', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'X-Requested-With': 'fetch',
              },
            });
            const data = (await res.json().catch(() => ({}))) as { url?: string };
            if (res.ok && data.url) {
              window.location.assign(data.url);
              return;
            }
          }
        } catch {
          // Fall through cleanly to /withdraw?mode=cancel
        }
      }
      if (onNavigatePath) {
        onNavigatePath('/withdraw?mode=cancel');
      } else if (typeof window !== 'undefined') {
        window.location.assign('/withdraw?mode=cancel');
      }
    },
    [isAuthenticated, onNavigatePath]
  );

  const handleOpenLogin = useCallback(() => {
    setCheckoutError(null);
    if (isAuthenticated && onEnterWorkspace) {
      onEnterWorkspace();
      return;
    }
    clearPendingCheckoutPlan();
    onClearAuthError?.();
    setAuthModalState({
      open: true,
      mode: 'signin',
      selectedPlan: null,
    });
  }, [isAuthenticated, onClearAuthError, onEnterWorkspace]);

  const handleSelectPlan = useCallback(
    async (tier: PricingTierKey) => {
      const normalized = normalizePublicTierKey(tier);
      setCheckoutError(null);

      // Free tier: instant workspace entry (authenticated) or signup AuthModal (anonymous)
      if (!isPaidPublicTier(normalized)) {
        savePendingCheckoutPlan('free', billingCycle);
        if (isAuthenticated && onEnterWorkspace) {
          onEnterWorkspace();
          return;
        }
        onClearAuthError?.();
        setAuthModalState({
          open: true,
          mode: 'signup',
          selectedPlan: buildPlanModalPayload('free', billingCycle),
        });
        return;
      }

      // Paid tier (Starter / Creator Pro / Studio):
      // 1-click checkout if already authenticated
      if (isAuthenticated) {
        setCheckoutBusyTier(normalized);
        try {
          if (onStartPaidCheckout) {
            await onStartPaidCheckout(normalized, billingCycle);
          } else {
            await fallbackDirectCheckout(normalized, billingCycle);
          }
        } catch (err) {
          setCheckoutError(
            err instanceof Error ? err.message : 'Unable to start Stripe Checkout.'
          );
        } finally {
          setCheckoutBusyTier(null);
        }
        return;
      }

      // 2-click checkout if anonymous: persist to localStorage['youtumax_pending_checkout_v1'] & open AuthModal
      savePendingCheckoutPlan(normalized, billingCycle);
      onClearAuthError?.();
      setAuthModalState({
        open: true,
        mode: 'signup',
        selectedPlan: buildPlanModalPayload(normalized, billingCycle),
      });
    },
    [billingCycle, isAuthenticated, onClearAuthError, onEnterWorkspace, onStartPaidCheckout]
  );

  const handleCloseAuth = useCallback(() => {
    onClearAuthError?.();
    setAuthModalState((prev) => ({ ...prev, open: false }));
  }, [onClearAuthError]);

  return (
    <div
      id="top"
      data-testid="landing-page-root"
      className="min-h-[100dvh] bg-[#08090a] text-[#f7f8f8] antialiased selection:bg-[#7c3aed]/35 selection:text-[#f7f8f8] overflow-x-clip flex flex-col"
    >
      {/* 1. Minimal Sticky Top Bar (h-14, z-40 < AuthModal z-100) */}
      <header
        data-testid="landing-topbar"
        className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#08090a]/85 backdrop-blur-md pt-safe-notch"
      >
        {/* Conditional In-App Browser Escape Strip (Instagram / TikTok / Facebook WebViews ONLY) */}
        {inAppBrowser.isInApp && inAppBrowser.appName && !escapeStripDismissed && (
          <div
            data-testid="inapp-escape-strip"
            role="region"
            aria-label="In-app browser notice"
            className="border-b border-white/[0.09] bg-[#191a1f] text-[#d0d6e0]"
          >
            <div className="mx-auto flex min-h-[44px] max-w-[1160px] items-center justify-between gap-2 px-3 sm:px-6 text-[11.5px] sm:text-xs leading-snug">
              <span className="py-1.5">
                In <strong className="text-[#f7f8f8]">{inAppBrowser.appName}</strong>? Tap{' '}
                <span className="font-mono text-[#f7f8f8]">⋯</span> → Open in browser for Apple Pay
                &amp; Google Sign-In
              </span>
              <button
                type="button"
                data-testid="inapp-escape-dismiss-btn"
                aria-label="Dismiss in-app browser banner"
                onClick={() => setEscapeStripDismissed(true)}
                className="ytm-no-active-scale inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>
        )}
        <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-6">
          <a
            href="#top"
            className="inline-flex min-h-[44px] items-center gap-2 text-[#f7f8f8] whitespace-nowrap shrink-0"
            aria-label="YouTuMax home"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8] font-bold text-xs tracking-tight">
              YM
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[#f7f8f8]">
              YouTuMax
            </span>
          </a>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
            <a
              href="#features"
              className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-sm text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Features
            </a>
            <a
              href="#pricing"
              className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-sm text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isAuthenticated && (
              <button
                type="button"
                data-testid="topbar-login-btn"
                onClick={handleOpenLogin}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3.5 text-sm font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Log in
              </button>
            )}

            <button
              type="button"
              data-testid="topbar-start-free-btn"
              onClick={() => void handleSelectPlan('free')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#ffffff] px-4 text-sm font-semibold text-[#08090a] hover:bg-[#e7e9ee] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Open Workspace' : 'Start Free'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        {/* 2. Pain-First Hero (compact above-the-fold geometry) */}
        <section
          aria-label="Hero"
          className="relative mx-auto w-full max-w-[820px] px-4 sm:px-6 pt-5 pb-3 md:pt-7 md:pb-4 text-center"
        >
          <p className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#111215] px-3 py-1 text-[11.5px] font-medium text-[#8a8f98]">
            {LANDING_HERO_EYEBROW}
          </p>

          <h1
            data-testid="landing-hero-headline"
            style={{ textWrap: 'balance' }}
            className="mt-3 text-[32px] leading-[1.08] sm:text-[44px] lg:text-[50px] lg:leading-[1.05] font-bold tracking-[-0.035em] text-[#f7f8f8]"
          >
            {LANDING_HERO_HEADLINE}
          </h1>

          <p
            style={{ textWrap: 'balance' }}
            className="mx-auto mt-2.5 max-w-[560px] text-[15px] sm:text-[17px] leading-relaxed text-[#d0d6e0]"
          >
            {LANDING_HERO_SUBHEADLINE}
          </p>

          <div ref={heroCtaRef} className="mt-4 flex flex-col items-center">
            <button
              type="button"
              data-testid="hero-primary-cta"
              onClick={() => void handleSelectPlan('free')}
              className="w-full sm:w-auto min-h-[52px] inline-flex items-center justify-center rounded-full bg-[#ffffff] px-7 text-[15px] font-semibold text-[#08090a] hover:bg-[#e7e9ee] transition-colors whitespace-nowrap cursor-pointer"
            >
              {isAuthenticated ? 'Open Workspace →' : LANDING_HERO_PRIMARY_CTA}
            </button>

            <p className="mt-2.5 text-[12px] sm:text-[13px] text-[#8a8f98]">
              {LANDING_HERO_MICROCOPY}
            </p>
          </div>
        </section>

        {/* 3. 5-Pill Interactive 3-Split Showcase */}
        <div className="mt-1 md:mt-2 w-full">
          <FeatureSplitCarousel />
        </div>

        {/* 4. Inline 3-Tier Yearly-Default EUR Pricing (Zero hardcoded numbers — 100% publicPricingCatalog.ts) */}
        <section
          id="pricing"
          aria-label="Subscription plans"
          data-testid="landing-pricing-section"
          className="mx-auto mt-10 sm:mt-14 w-full max-w-[1080px] px-4 sm:px-6 pb-12 scroll-mt-16"
        >
          <div className="text-center">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#f7f8f8]">
              Simple EUR pricing
            </h2>
            <p className="mt-1.5 text-sm text-[#8a8f98]">
              Start free or pick a plan. Cancel anytime in 2 clicks.
            </p>
          </div>

          {/* Yearly-Default Billing Toggle (>=44px tap targets) */}
          <div className="mt-5 flex items-center justify-center">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-grid grid-cols-2 rounded-full border border-white/[0.09] bg-[#111215] p-1"
            >
              <button
                type="button"
                data-testid="billing-toggle-yearly"
                aria-pressed={billingCycle === 'yearly'}
                onClick={() => setBillingCycle('yearly')}
                className={`ytm-no-active-scale min-h-[44px] rounded-full px-4 sm:px-5 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  billingCycle === 'yearly'
                    ? 'bg-[#191a1f] text-[#f7f8f8] border border-white/[0.14]'
                    : 'text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                Yearly · 2 Months Free
              </button>
              <button
                type="button"
                data-testid="billing-toggle-monthly"
                aria-pressed={billingCycle === 'monthly'}
                onClick={() => setBillingCycle('monthly')}
                className={`ytm-no-active-scale min-h-[44px] rounded-full px-4 sm:px-5 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[#191a1f] text-[#f7f8f8] border border-white/[0.14]'
                    : 'text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          {checkoutError && (
            <div
              role="alert"
              data-testid="landing-checkout-error"
              className="mx-auto mt-4 max-w-[680px] rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-center text-xs text-rose-200"
            >
              {checkoutError}
            </div>
          )}

          {/* 3 Paid Cards Only — Creator Pro renders FIRST on mobile (< md) */}
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {PUBLIC_PAID_PLAN_ORDER.map((tier) => {
              const plan = PUBLIC_PLANS[tier];
              const copy = PAID_CARD_COPY[tier];
              const isPro = tier === 'pro';
              const isBusy = checkoutBusyTier === tier;
              const monthlyPriceStr = formatEurCents(plan.monthlyPriceCents, {
                trimWholeEuros: true,
              });
              const yearlyMonthlyStr = formatEurCents(plan.yearlyEffectiveMonthlyCents, {
                trimWholeEuros: true,
              });
              const yearlyTotalStr = formatEurCents(plan.yearlyPriceCents, {
                trimWholeEuros: true,
              });
              const activePriceStr =
                billingCycle === 'yearly' ? yearlyMonthlyStr : monthlyPriceStr;

              return (
                <article
                  key={tier}
                  data-testid={`pricing-card-${tier}`}
                  style={
                    isPro
                      ? {
                          backgroundImage:
                            'radial-gradient(85% 45% at 50% 0%, rgba(124, 58, 237, 0.2) 0%, rgba(17, 18, 21, 0) 100%)',
                        }
                      : undefined
                  }
                  className={`relative rounded-2xl border p-5 sm:p-6 flex flex-col justify-between transition-colors ${
                    isPro
                      ? 'order-first md:order-none border-[#7c3aed] bg-[#111215]'
                      : 'border-white/[0.09] bg-[#111215] hover:border-white/[0.16]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-[#f7f8f8]">
                        {plan.name}
                      </h3>
                      {isPro && (
                        <span className="inline-flex items-center rounded-full border border-[#7c3aed]/50 bg-[#7c3aed]/20 px-2.5 py-0.5 text-[11px] font-medium text-[#e9d5ff] whitespace-nowrap">
                          Recommended
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-xs text-[#8a8f98]">{copy.audience}</p>

                    {/* Price Row */}
                    <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        data-testid={`pricing-price-${tier}`}
                        className="text-4xl font-bold tracking-tight text-[#f7f8f8] tabular-nums"
                      >
                        {activePriceStr}
                      </span>
                      <span className="text-sm text-[#8a8f98]">/mo</span>
                      {billingCycle === 'yearly' && (
                        <>
                          <span className="text-sm text-[#8a8f98] line-through tabular-nums">
                            {monthlyPriceStr}
                          </span>
                          <span className="ml-auto inline-flex items-center rounded-md bg-[#22c55e]/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#22c55e] tabular-nums whitespace-nowrap">
                            Save €{plan.yearlySavingsEur}/yr
                          </span>
                        </>
                      )}
                    </div>

                    <p className="mt-1.5 text-[11.5px] leading-snug text-[#8a8f98]">
                      {billingCycle === 'yearly'
                        ? `Billed ${yearlyTotalStr}/yr · VAT incl. · Auto-renews · Cancel anytime`
                        : 'Billed monthly · VAT incl. · Auto-renews · Cancel anytime'}
                    </p>

                    {/* Credit Allowance Box */}
                    <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#191a1f] px-3 py-2 text-xs font-medium text-[#f7f8f8] tabular-nums">
                      {plan.monthlyCredits} credits/mo{' '}
                      <span className="text-[#8a8f98]">
                        ({plan.outputTranslation.replace('/mo', '')})
                      </span>
                    </div>

                    {/* Feature List */}
                    <div className="mt-4 space-y-2 text-[13px]">
                      {copy.leadIn && (
                        <p className="text-xs font-medium text-[#8a8f98]">{copy.leadIn}</p>
                      )}
                      <ul className="space-y-2">
                        {copy.included.map((item) => (
                          <li key={item} className="flex items-start gap-2 text-[#d0d6e0]">
                            <span
                              aria-hidden="true"
                              className="mt-0.5 text-[#22c55e] text-xs font-bold shrink-0"
                            >
                              ✓
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                        {copy.excluded?.map((item) => (
                          <li key={item} className="flex items-start gap-2 text-[#8a8f98]">
                            <span aria-hidden="true" className="mt-0.5 shrink-0">
                              —
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`pricing-cta-${tier}`}
                    disabled={checkoutBusyTier !== null}
                    onClick={() => void handleSelectPlan(tier)}
                    className={`mt-6 w-full min-h-[48px] rounded-full px-4 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      isPro
                        ? 'bg-[#ffffff] text-[#08090a] hover:bg-[#e7e9ee]'
                        : 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8] hover:border-white/[0.24] hover:bg-[#22232a]'
                    }`}
                  >
                    {isBusy ? 'Opening Stripe checkout…' : `Start ${plan.name} →`}
                  </button>
                </article>
              );
            })}
          </div>

          {/* 1-Line Credit Translation + 1-Line Free Entry */}
          <div className="mt-6 text-center space-y-2">
            <p className="text-xs sm:text-[13px] text-[#8a8f98]">
              1 credit = 1 full script · 2 credits = 9:16 storyboard · Top-up credits never expire
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-[#8a8f98]">
              <span>Not ready to commit?</span>
              <button
                type="button"
                data-testid="pricing-free-entry-btn"
                onClick={() => void handleSelectPlan('free')}
                className="inline-flex min-h-[44px] items-center font-medium text-[#f7f8f8] underline decoration-white/30 underline-offset-4 hover:decoration-white transition-colors cursor-pointer"
              >
                Start free with {PUBLIC_FREE_STARTER_CREDITS} starter credits — no card needed
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Compact Trust & Legal Footer */}
      <footer
        data-testid="landing-footer"
        className="border-t border-white/[0.08] bg-[#08090a] pb-20 md:pb-0"
      >
        <div className="mx-auto flex max-w-[1160px] flex-col md:flex-row items-center justify-between gap-3 px-4 sm:px-6 py-5 text-xs text-[#8a8f98]">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
            <span className="text-[#d0d6e0] font-medium">Stripe · Apple Pay · Link · PayPal</span>
            <span aria-hidden="true">·</span>
            <span>Cancel in 2 clicks</span>
          </div>

          <nav aria-label="Legal and contact" className="flex flex-wrap items-center justify-center gap-1 sm:gap-3">
            <a
              href="/impressum"
              onClick={(e) => handlePublicLinkClick(e, '/impressum')}
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Impressum
            </a>
            <a
              href="/privacy"
              onClick={(e) => handlePublicLinkClick(e, '/privacy')}
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => handlePublicLinkClick(e, '/terms')}
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Terms
            </a>
            <a
              href="/withdraw"
              data-testid="footer-withdraw-link"
              onClick={(e) => handlePublicLinkClick(e, '/withdraw')}
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Withdraw from contract
            </a>
            <a
              href="/withdraw?mode=cancel"
              data-testid="footer-cancel-subscription-link"
              onClick={(e) => void handleCancelSubscriptionClick(e)}
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Cancel subscription
            </a>
            <a
              href="mailto:support@youtumax.com"
              className="inline-flex min-h-[44px] items-center px-2 hover:text-[#f7f8f8] transition-colors whitespace-nowrap"
            >
              Contact
            </a>
          </nav>
        </div>
      </footer>

      {/* Mobile Sticky Thumb-Zone CTA Bar (< md only, z-40 strictly below AuthModal z-100) */}
      <div
        data-testid="mobile-sticky-cta-bar"
        aria-hidden={!showMobileStickyCta}
        className={`fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-white/[0.10] bg-[#08090a]/90 backdrop-blur-md px-4 py-2.5 pb-safe transition-all duration-200 ${
          showMobileStickyCta
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          tabIndex={showMobileStickyCta ? 0 : -1}
          data-testid="mobile-sticky-cta-btn"
          onClick={() => void handleSelectPlan('free')}
          className="ytm-no-active-scale w-full min-h-[48px] inline-flex items-center justify-center rounded-full bg-[#ffffff] px-5 text-sm font-semibold text-[#08090a] hover:bg-[#e7e9ee] transition-colors cursor-pointer"
        >
          {isAuthenticated ? 'Open Workspace →' : LANDING_HERO_PRIMARY_CTA}
        </button>
      </div>

      {/* Lazy AuthModal (portals at z-[100]/z-[101] above z-40 sticky bars) */}
      {authModalState.open && (
        <Suspense fallback={null}>
          <AuthModal
            open={authModalState.open}
            mode={authModalState.mode}
            selectedPlan={authModalState.selectedPlan}
            isSigningIn={isSigningIn}
            authError={authError}
            inIframePopupBlocked={inIframePopupBlocked}
            standaloneSignInUrl={standaloneSignInUrl}
            guestNotice={guestNotice}
            onModeChange={(nextMode) =>
              setAuthModalState((prev) => ({ ...prev, mode: nextMode }))
            }
            onClose={handleCloseAuth}
            onClearError={onClearAuthError}
            onGoogleSignIn={onGoogleSignIn ?? (async () => {})}
            onGoogleSignInRedirect={onGoogleSignInRedirect ?? (async () => {})}
            onEmailSignIn={onEmailSignIn ?? (async () => {})}
            onEmailRegister={onEmailRegister ?? (async () => {})}
            onSendEmailOtp={onSendEmailOtp}
            onVerifyEmailOtp={onVerifyEmailOtp}
            onResetPassword={onResetPassword ?? (async () => {})}
            onEnterGuestMode={onEnterGuestMode}
            onAuthSuccess={onAuthSuccess}
          />
        </Suspense>
      )}
    </div>
  );
};

export default LandingPage;
