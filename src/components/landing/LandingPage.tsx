import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type { AuthModalPlan, EmailRegisterOutcome } from './AuthModal';
import { FeatureSplitCarousel } from './FeatureSplitCarousel';
import {
  PUBLIC_FREE_STARTER_CREDITS,
  getPublicPlanDisplayPrice,
  type PublicBillingCycle,
  type PublicPlanTier,
} from '../../utils/publicPricingCatalog';
import {
  LANDING_HERO_HEADLINE,
  buildSubscriptionLookupKey,
  clearPendingCheckoutPlan,
  formatPendingPlanContinueBadge,
  getCompactPricingCards,
  isPaidPublicTier,
  normalizePublicTierKey,
  savePendingCheckoutPlan,
  type PaidPublicPlanTier,
} from '../../utils/landingMinimalModel';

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
  onResetPassword?: (email: string) => Promise<void>;
  onEnterGuestMode?: () => Promise<void> | void;
  onAuthSuccess?: () => void;
  onEnterWorkspace?: () => void;
  onStartPaidCheckout?: (tier: PaidPublicPlanTier, billingCycle: BillingCycle) => Promise<void>;
  onNavigatePath?: (path: string) => void;
}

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
  const res = await fetch('/api/billing/checkout', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Requested-With': 'fetch',
    },
    body: JSON.stringify({ kind: 'subscription', lookupKey }),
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
  onResetPassword,
  onEnterGuestMode,
  onAuthSuccess,
  onEnterWorkspace,
  onStartPaidCheckout,
  onNavigatePath,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    initialSelectedPlan?.billingCycle ?? 'yearly'
  );
  const [checkoutBusyTier, setCheckoutBusyTier] = useState<PublicPlanTier | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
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

  const pricingCards = useMemo(() => getCompactPricingCards(billingCycle), [billingCycle]);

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

      // Free tier: instant workspace entry (authenticated) or instant Auth modal (anonymous)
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

      // Paid tier (Starter / Pro / Studio):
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

      // 2-click checkout if anonymous: store pending plan & open streamlined AuthModal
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
      data-testid="landing-page-root"
      className="min-h-[100dvh] lg:h-[100dvh] lg:max-h-[100dvh] bg-[#090B0E] text-zinc-100 antialiased selection:bg-[#F59E0B]/30 selection:text-white overflow-x-clip flex flex-col justify-between"
    >
      {/* Minimal Top Bar (h-14 = 56px) */}
      <header
        data-testid="landing-topbar"
        className="h-14 shrink-0 border-b border-white/[0.07] bg-[#090B0E]/95"
      >
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="#top"
            className="inline-flex min-h-[44px] items-center gap-2 text-white whitespace-nowrap shrink-0"
            aria-label="YouTuMax home"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#F59E0B] text-[#090B0E] font-extrabold text-xs tracking-tight">
              YM
            </span>
            <span className="text-[15px] font-bold tracking-tight text-white">YouTuMax</span>
          </a>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="topbar-login-btn"
              onClick={handleOpenLogin}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3.5 text-sm font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Open Studio' : 'Log in'}
            </button>

            <button
              type="button"
              data-testid="topbar-start-free-btn"
              onClick={() => void handleSelectPlan('free')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#F59E0B] px-4 text-sm font-bold text-[#090B0E] hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Start Free
            </button>
          </div>
        </div>
      </header>

      {/* Main Single-Screen Body */}
      <main
        id="top"
        className="flex-1 flex flex-col justify-center lg:justify-evenly py-4 sm:py-5 lg:py-2"
      >
        {/* Ultra-Short Hero Copy (7 words total <= 10 words max) */}
        <div className="mx-auto w-full max-w-[920px] px-4 sm:px-6 text-center">
          <h1
            data-testid="landing-hero-headline"
            style={{ textWrap: 'balance' }}
            className="text-[30px] leading-[1.08] sm:text-[40px] lg:text-[44px] lg:leading-[1.06] font-extrabold tracking-[-0.03em] text-white"
          >
            {LANDING_HERO_HEADLINE}
          </h1>
        </div>

        {/* Endless 3-Split Rotating Feature Showcase */}
        <div className="mt-3 sm:mt-4 lg:mt-1 w-full">
          <FeatureSplitCarousel />
        </div>

        {/* Mobile First-Screen Primary Action (keeps Headline + 3-Split + Primary CTA in 390x844) */}
        <div className="mt-3 px-4 sm:hidden">
          <button
            type="button"
            data-testid="mobile-hero-cta"
            onClick={() => void handleSelectPlan('free')}
            className="w-full min-h-[48px] rounded-xl bg-[#F59E0B] px-5 text-sm font-bold text-[#090B0E] hover:bg-[#D97706] transition-colors cursor-pointer"
          >
            Start Free
          </button>
        </div>

        {/* Compact Pricing & 1–2 Click Purchase Strip */}
        <section
          id="pricing"
          aria-label="Subscription plans"
          data-testid="landing-pricing-section"
          className="mt-5 sm:mt-4 lg:mt-0 mx-auto w-full max-w-[1160px] px-4 sm:px-6"
        >
          {/* Billing Interval Switch */}
          <div className="mb-2.5 lg:mb-2 flex items-center justify-center">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-grid grid-cols-2 rounded-lg border border-white/[0.08] bg-[#11151B] p-1"
            >
              <button
                type="button"
                data-testid="billing-toggle-monthly"
                aria-pressed={billingCycle === 'monthly'}
                onClick={() => setBillingCycle('monthly')}
                className={`min-h-[44px] lg:min-h-[36px] rounded-md px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[#1A2029] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                data-testid="billing-toggle-yearly"
                aria-pressed={billingCycle === 'yearly'}
                onClick={() => setBillingCycle('yearly')}
                className={`min-h-[44px] lg:min-h-[36px] rounded-md px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  billingCycle === 'yearly'
                    ? 'bg-[#F59E0B] text-[#090B0E]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Yearly · Save 20%
              </button>
            </div>
          </div>

          {checkoutError && (
            <div
              role="alert"
              data-testid="landing-checkout-error"
              className="mb-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-center text-xs text-amber-200"
            >
              {checkoutError}
            </div>
          )}

          {/* 4-Tier Live EUR Pricing Row (100% from publicPricingCatalog.ts) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 lg:gap-3">
            {pricingCards.map((card) => {
              const isBusy = checkoutBusyTier === card.tier;
              return (
                <div
                  key={card.tier}
                  data-testid={`pricing-card-${card.tier}`}
                  className={`rounded-xl border p-3.5 lg:p-3.5 flex flex-col justify-between transition-colors ${
                    card.featured
                      ? 'border-[#F59E0B]/60 bg-[#151921]'
                      : 'border-white/[0.08] bg-[#10141B] hover:border-white/[0.15]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-bold tracking-tight text-white">{card.name}</h2>
                      {card.featured ? (
                        <span className="font-mono text-[10px] font-semibold text-[#F59E0B] whitespace-nowrap">
                          Recommended
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-zinc-500 whitespace-nowrap">
                          {card.billingSubline}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-baseline gap-1">
                      <span
                        data-testid={`pricing-price-${card.tier}`}
                        className="text-2xl lg:text-[26px] font-extrabold tracking-tight text-white tabular-nums"
                      >
                        {card.primaryPrice}
                      </span>
                      <span className="text-xs font-medium text-zinc-400">
                        {card.periodSuffix}
                      </span>
                      {card.featured && (
                        <span className="ml-auto font-mono text-[10px] text-zinc-400 whitespace-nowrap">
                          {card.billingSubline}
                        </span>
                      )}
                    </div>

                    <p className="mt-1.5 text-xs text-zinc-400 truncate">{card.allowanceLine}</p>
                  </div>

                  <button
                    type="button"
                    data-testid={`pricing-cta-${card.tier}`}
                    disabled={checkoutBusyTier !== null}
                    onClick={() => void handleSelectPlan(card.tier)}
                    className={`mt-3 w-full min-h-[44px] rounded-lg px-3.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      card.featured
                        ? 'bg-[#F59E0B] text-[#090B0E] hover:bg-[#D97706]'
                        : 'border border-white/[0.12] bg-[#0B0E13] text-white hover:border-[#F59E0B]/50 hover:bg-[#161B23]'
                    }`}
                  >
                    {isBusy ? 'Opening checkout…' : card.ctaLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Unobtrusive 1-Line Legal Footer */}
      <footer
        data-testid="landing-footer"
        className="shrink-0 border-t border-white/[0.06] bg-[#090B0E]"
      >
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6 py-1 lg:h-11 lg:py-0 text-[11px] text-zinc-500">
          <span className="whitespace-nowrap">© {new Date().getFullYear()} YouTuMax</span>
          <nav aria-label="Legal" className="flex items-center gap-1 sm:gap-4">
            <a
              href="/privacy"
              onClick={(e) => handlePublicLinkClick(e, '/privacy')}
              className="inline-flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-0 items-center justify-center px-1 hover:text-zinc-200 transition-colors whitespace-nowrap"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => handlePublicLinkClick(e, '/terms')}
              className="inline-flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-0 items-center justify-center px-1 hover:text-zinc-200 transition-colors whitespace-nowrap"
            >
              Terms
            </a>
            <a
              href="/impressum"
              onClick={(e) => handlePublicLinkClick(e, '/impressum')}
              className="inline-flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-0 items-center justify-center px-1 hover:text-zinc-200 transition-colors whitespace-nowrap"
            >
              Impressum
            </a>
          </nav>
        </div>
      </footer>

      {/* Lazy AuthModal (only downloaded when user clicks Log in / Start Free / Get Plan) */}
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
