import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { lazyWithRetry } from './utils/chunkLoadRecovery';
import { useLanguage } from './i18n/LanguageContext';
import { getActiveUiLanguage } from './i18n/activeUiLanguageStore';
import {
  PUBLIC_GUEST_SESSION_HINT_KEY,
  readBrowserGuestSessionHint,
  readBrowserSupabaseSessionHint,
  resolveInitialPublicRoute,
  resolveLegalPath,
  type PublicEntryRoute,
} from './utils/publicRouteResolver';
import type { SelectedPlanPayload } from './components/landing/LandingPage';
import type { EmailRegisterOutcome } from './components/landing/AuthModal';
import type { PublicBillingCycle, PublicPlanTier } from './utils/publicPricingCatalog';
import {
  billingCycleToInterval,
  intervalToBillingCycle,
  isPaidCheckoutPlanId,
  savePendingCheckoutPlanV1,
} from './utils/landingCheckoutHandoff';

const App = lazyWithRetry(() => import('./App'));
const LandingPage = lazyWithRetry(() =>
  import('./components/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const ImpressumPage = lazyWithRetry(() =>
  import('./components/legal/ImpressumPage').then((m) => ({ default: m.ImpressumPage }))
);
const PrivacyPolicyPage = lazyWithRetry(() =>
  import('./components/legal/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsOfServicePage = lazyWithRetry(() =>
  import('./components/legal/TermsOfServicePage').then((m) => ({ default: m.TermsOfServicePage }))
);
const WithdrawalPage = lazyWithRetry(() =>
  import('./components/legal/WithdrawalPage').then((m) => ({ default: m.WithdrawalPage }))
);

function parseInitialPlanFromUrl(): SelectedPlanPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawTier = (params.get('plan') || '').toLowerCase();
    const rawInterval =
      params.get('interval') || params.get('billing_cycle') || params.get('cycle') || 'year';
    const billingCycle: PublicBillingCycle = intervalToBillingCycle(rawInterval);
    if (
      rawTier === 'free' ||
      rawTier === 'starter' ||
      rawTier === 'creator' ||
      rawTier === 'pro' ||
      rawTier === 'studio'
    ) {
      const normalized: PublicPlanTier = rawTier === 'creator' ? 'starter' : rawTier;
      return { tier: normalized, billingCycle };
    }
  } catch {
    // ignore malformed URL params
  }
  return null;
}

function parseInitialAuthOpenFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('auth') === '1' || params.has('plan');
  } catch {
    return false;
  }
}

function computeCurrentBrowserRoute(): PublicEntryRoute {
  if (typeof window === 'undefined') return 'landing';
  return resolveInitialPublicRoute({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    hasSupabaseSession: readBrowserSupabaseSessionHint(),
    hasGuestHint: readBrowserGuestSessionHint(),
  });
}

const PublicSurfaceFallback: React.FC = () => (
  <div className="min-h-[100dvh] bg-[#08090a]" aria-hidden="true" />
);

const StudioAppBootFallback: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="min-h-[100dvh] bg-[#08090a] text-[#f7f8f8] flex flex-col items-center justify-center gap-4 px-6">
      <div className="font-display text-3xl font-bold tracking-[0.03em]">
        YouTu<span className="text-[#38bdf8]">Max</span>
      </div>
      <div className="inline-flex items-center gap-2 font-mono text-xs text-[#8a8f98]">
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#38bdf8] border-t-transparent"
          aria-hidden="true"
        />
        <span>{t('public.router.openingStudio')}</span>
      </div>
    </div>
  );
};

export const PublicAppRouter: React.FC = () => {
  const { t, language } = useLanguage();
  const [route, setRoute] = useState<PublicEntryRoute>(() => computeCurrentBrowserRoute());
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [inIframePopupBlocked, setInIframePopupBlocked] = useState(false);
  const [standaloneSignInUrl, setStandaloneSignInUrl] = useState<string | undefined>(undefined);
  const [initialPlan] = useState<SelectedPlanPayload | null>(() => parseInitialPlanFromUrl());
  const [initialAuthOpen] = useState<boolean>(() => parseInitialAuthOpenFromUrl());

  useEffect(() => {
    if (!initialPlan) return;
    if (isPaidCheckoutPlanId(initialPlan.tier)) {
      savePendingCheckoutPlanV1({
        planId: initialPlan.tier,
        interval: billingCycleToInterval(initialPlan.billingCycle),
      });
    }
  }, [initialPlan]);

  const navigatePublicPath = useCallback((nextPath: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.pushState({}, '', nextPath);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      window.location.assign(nextPath);
      return;
    }

    const legal = resolveLegalPath(nextPath);
    if (legal) {
      setRoute(legal);
      return;
    }
    setRoute(computeCurrentBrowserRoute());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setRoute(computeCurrentBrowserRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Update document title cleanly when viewing public/legal routes or switching language
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (route === 'impressum') {
      document.title = t('public.router.titles.impressum');
    } else if (route === 'privacy') {
      document.title = t('public.router.titles.privacy');
    } else if (route === 'terms') {
      document.title = t('public.router.titles.terms');
    } else if (route === 'withdraw') {
      document.title = t('public.router.titles.withdraw');
    } else if (route === 'landing') {
      document.title = t('public.router.titles.landing');
    }
  }, [route, language, t]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setInIframePopupBlocked(false);
    setStandaloneSignInUrl(undefined);
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    setInIframePopupBlocked(false);
    setIsSigningIn(true);
    try {
      const auth = await import('./lib/googleAuth');
      const outcome = await auth.googleSignIn({ requireDocsScope: false });
      if (outcome.status === 'signed_in' && outcome.user) {
        setRoute('app');
      }
    } catch (err) {
      const auth = await import('./lib/googleAuth');
      if (err instanceof auth.GoogleAuthFlowError && err.inIframe) {
        setInIframePopupBlocked(true);
        setStandaloneSignInUrl(
          err.authUrl || auth.buildStandaloneGoogleSignInUrl(window.location.href, false)
        );
      }
      setAuthError(err instanceof Error ? err.message : t('public.router.errors.googleStart'));
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  const handleGoogleSignInRedirect = useCallback(async () => {
    setAuthError(null);
    setInIframePopupBlocked(false);
    setIsSigningIn(true);
    try {
      const auth = await import('./lib/googleAuth');
      await auth.googleSignInWithRedirect({ requireDocsScope: false });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('public.router.errors.googleRedirect'));
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  const handleEmailSignIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { signInWithEmail } = await import('./lib/googleAuth');
      const user = await signInWithEmail(email, password);
      if (user) {
        setRoute('app');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('public.router.errors.signIn');
      setAuthError(message);
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  const handleEmailRegister = useCallback(
    async (name: string, email: string, password: string): Promise<EmailRegisterOutcome> => {
      setAuthError(null);
      setIsSigningIn(true);
      try {
        const { registerWithEmail } = await import('./lib/googleAuth');
        const outcome = await registerWithEmail(name, email, password);
        if (outcome.user && !outcome.needsEmailConfirmation) {
          setRoute('app');
        }
        return {
          needsEmailConfirmation: outcome.needsEmailConfirmation,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : t('public.router.errors.register');
        setAuthError(message);
        throw err;
      } finally {
        setIsSigningIn(false);
      }
    },
    [t]
  );

  const handleSendEmailOtp = useCallback(async (email: string) => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { sendEmailOtpCode } = await import('./lib/googleAuth');
      await sendEmailOtpCode(email);
    } catch (err) {
      const message = err instanceof Error ? err.message : t('public.router.errors.otpSend');
      setAuthError(message);
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  const handleVerifyEmailOtp = useCallback(async (email: string, token: string) => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { verifyEmailOtpCode } = await import('./lib/googleAuth');
      const user = await verifyEmailOtpCode(email, token);
      if (user) {
        setRoute('app');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('public.router.errors.otpVerify');
      setAuthError(message);
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  const handleResetPassword = useCallback(async (email: string) => {
    setAuthError(null);
    const { resetPassword } = await import('./lib/googleAuth');
    await resetPassword(email);
  }, []);

  const handleEnterGuestMode = useCallback(async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
          'X-UI-Language': getActiveUiLanguage(),
        },
        body: '{}',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        expiresAtMs?: number;
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || typeof data.expiresAtMs !== 'number') {
        const localized = data.code ? t(`errors.${data.code}`) : '';
        throw new Error(
          (localized && localized !== `errors.${data.code}` ? localized : data.error) ||
            t('public.router.errors.guestStart')
        );
      }
      try {
        window.sessionStorage.setItem(PUBLIC_GUEST_SESSION_HINT_KEY, '1');
      } catch {
        // ignore storage errors
      }
      setRoute('app');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : t('public.router.errors.guestSandbox')
      );
    } finally {
      setIsSigningIn(false);
    }
  }, [t]);

  if (route === 'impressum') {
    return (
      <Suspense fallback={<PublicSurfaceFallback />}>
        <ImpressumPage onNavigate={navigatePublicPath} />
      </Suspense>
    );
  }

  if (route === 'privacy') {
    return (
      <Suspense fallback={<PublicSurfaceFallback />}>
        <PrivacyPolicyPage onNavigate={navigatePublicPath} />
      </Suspense>
    );
  }

  if (route === 'terms') {
    return (
      <Suspense fallback={<PublicSurfaceFallback />}>
        <TermsOfServicePage onNavigate={navigatePublicPath} />
      </Suspense>
    );
  }

  if (route === 'withdraw') {
    return (
      <Suspense fallback={<PublicSurfaceFallback />}>
        <WithdrawalPage onNavigate={navigatePublicPath} />
      </Suspense>
    );
  }

  if (route === 'app') {
    return (
      <Suspense fallback={<StudioAppBootFallback />}>
        <App />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<PublicSurfaceFallback />}>
      <LandingPage
        isSigningIn={isSigningIn}
        authError={authError}
        inIframePopupBlocked={inIframePopupBlocked}
        standaloneSignInUrl={standaloneSignInUrl}
        initialAuthOpen={initialAuthOpen}
        initialSelectedPlan={initialPlan}
        onClearAuthError={clearAuthError}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignInRedirect={handleGoogleSignInRedirect}
        onEmailSignIn={handleEmailSignIn}
        onEmailRegister={handleEmailRegister}
        onSendEmailOtp={handleSendEmailOtp}
        onVerifyEmailOtp={handleVerifyEmailOtp}
        onResetPassword={handleResetPassword}
        onEnterGuestMode={handleEnterGuestMode}
        onAuthSuccess={() => setRoute('app')}
        onNavigatePath={navigatePublicPath}
      />
    </Suspense>
  );
};
