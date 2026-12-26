import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  X,
} from 'lucide-react';
import { GoogleSignInButton } from '../GoogleSignInButton';
import {
  buildStandaloneGoogleSignInUrl,
  formatSupabaseAuthErrorMessage,
  isAuthRateLimitError,
  isRunningInsideIframe,
} from '../../lib/googleAuthUtils';
import { PUBLIC_FREE_STARTER_CREDITS } from '../../utils/publicPricingCatalog';
import { detectInAppBrowser } from '../../utils/inAppBrowser';
import {
  appendPlanToStandaloneAuthUrl,
  billingCycleToInterval,
  normalizeCheckoutPlanId,
} from '../../utils/landingCheckoutHandoff';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageSwitcher } from '../LanguageSwitcher';

export interface AuthModalPlan {
  tier: string;
  billingCycle: 'monthly' | 'yearly';
  priceLabel: string;
  trialLabel?: string | null;
  continueBadge?: string | null;
}

export interface EmailRegisterOutcome {
  needsEmailConfirmation?: boolean;
  message?: string;
}

export interface AuthModalProps {
  open: boolean;
  mode: 'signin' | 'signup';
  selectedPlan?: AuthModalPlan | null;
  isSigningIn: boolean;
  authError: string | null;
  inIframePopupBlocked?: boolean;
  standaloneSignInUrl?: string;
  guestNotice?: string | null;
  onModeChange: (mode: 'signin' | 'signup') => void;
  onClose: () => void;
  onClearError?: () => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignInRedirect: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailRegister: (
    name: string,
    email: string,
    password: string
  ) => Promise<EmailRegisterOutcome | void>;
  onSendEmailOtp?: (email: string) => Promise<void>;
  onVerifyEmailOtp?: (email: string, token: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onEnterGuestMode?: () => Promise<void> | void;
  onAuthSuccess?: () => void;
}

function formatPlanTierLabel(
  tier: string,
  t: (key: string, vars?: Record<string, string | number>) => string
): string {
  const clean = tier.trim().toLowerCase();
  if (!clean || clean === 'free') return t('public.landing.pricing.plans.free.name');
  if (clean === 'creator' || clean === 'starter') return t('public.landing.pricing.plans.starter.name');
  if (clean === 'pro') return t('public.landing.pricing.plans.pro.name');
  if (clean === 'studio') return t('public.landing.pricing.plans.studio.name');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  mode,
  selectedPlan = null,
  isSigningIn,
  authError,
  inIframePopupBlocked = false,
  standaloneSignInUrl,
  guestNotice = null,
  onModeChange,
  onClose,
  onClearError,
  onGoogleSignIn,
  onGoogleSignInRedirect,
  onEmailSignIn,
  onEmailRegister,
  onSendEmailOtp,
  onVerifyEmailOtp,
  onResetPassword,
  onAuthSuccess,
}) => {
  const { language, t } = useLanguage();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);

  const inAppBrowser = useMemo(() => detectInAppBrowser(), []);

  const [authMethod, setAuthMethod] = useState<'otp' | 'password'>(() =>
    inAppBrowser.isInApp ? 'otp' : 'password'
  );
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpResendCooldownSec, setOtpResendCooldownSec] = useState(0);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingGoogleProvider, setIsCheckingGoogleProvider] = useState(false);
  const [activeAuthMethod, setActiveAuthMethod] = useState<'password' | 'google' | 'otp' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localErrorIsRateLimit, setLocalErrorIsRateLimit] = useState(false);
  const [rateLimitCooldownSec, setRateLimitCooldownSec] = useState(0);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [signupNotice, setSignupNotice] = useState<string | null>(null);
  const turnstileSiteKey = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  const inIframe = isRunningInsideIframe();
  const baseStandaloneUrl =
    standaloneSignInUrl ||
    (typeof window !== 'undefined'
      ? buildStandaloneGoogleSignInUrl(window.location.href, false)
      : '?ytm_google_auth=signin');
  const selectedPaidPlanId = selectedPlan ? normalizeCheckoutPlanId(selectedPlan.tier) : null;
  const resolvedStandaloneUrl = selectedPaidPlanId
    ? appendPlanToStandaloneAuthUrl(baseStandaloneUrl, {
        planId: selectedPaidPlanId,
        interval: billingCycleToInterval(selectedPlan?.billingCycle ?? 'yearly'),
      })
    : baseStandaloneUrl;
  const showNewTabFallback = Boolean(inIframePopupBlocked);
  const showInlineRedirectFallback = Boolean(
    !inIframePopupBlocked &&
      !inIframe &&
      authError &&
      !localError &&
      /this tab|blocked the sign-in window/i.test(authError)
  );
  const busy = isSigningIn || isSubmitting || isCheckingGoogleProvider;
  const submitDisabled =
    busy ||
    (mode === 'signup' && rateLimitCooldownSec > 0) ||
    (showReset && rateLimitCooldownSec > 0);

  const displayError = localError || authError;
  const showRateLimitSignInHint =
    mode === 'signup' &&
    !showReset &&
    (localErrorIsRateLimit ||
      (displayError ? /too many|rate limit|confirmation emails/i.test(displayError) : false));

  useEffect(() => {
    if (rateLimitCooldownSec <= 0 || typeof window === 'undefined') return;
    const timer = window.setInterval(() => {
      setRateLimitCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rateLimitCooldownSec]);

  const handleGoogleAuthClick = async (trigger: () => Promise<void>) => {
    setLocalError(null);
    onClearError?.();
    setActiveAuthMethod('google');
    setIsCheckingGoogleProvider(true);
    try {
      const supabaseMod = await import('../../lib/supabaseClient');
      const enabled = await supabaseMod.checkSupabaseGoogleProviderEnabled();
      if (!enabled) {
        setLocalError(
          supabaseMod.GOOGLE_PROVIDER_DISABLED_MESSAGE || t('public.auth.googleDisabledFallback')
        );
        setActiveAuthMethod(null);
        return;
      }
      setIsCheckingGoogleProvider(false);
      await trigger();
    } finally {
      setIsCheckingGoogleProvider(false);
      setActiveAuthMethod(null);
    }
  };

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (otpResendCooldownSec <= 0 || typeof window === 'undefined') return;
    const timer = window.setInterval(() => {
      setOtpResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpResendCooldownSec]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      if (authMethod === 'otp' && !showReset) {
        if (otpStep === 'code') {
          otpInputRef.current?.focus({ preventScroll: true });
        } else {
          emailInputRef.current?.focus({ preventScroll: true });
        }
      } else if (mode === 'signup' && !showReset) {
        nameInputRef.current?.focus({ preventScroll: true });
      } else {
        emailInputRef.current?.focus({ preventScroll: true });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, mode, showReset, authMethod, otpStep]);

  useEffect(() => {
    if (!open) {
      setShowReset(false);
      setAuthMethod(inAppBrowser.isInApp ? 'otp' : 'password');
      setOtpStep('email');
      setOtpCode('');
      setOtpSentTo(null);
      setLocalError(null);
      setLocalErrorIsRateLimit(false);
      setResetNotice(null);
      setSignupNotice(null);
      setTurnstileToken('');
      setIsSubmitting(false);
      setActiveAuthMethod(null);
    }
  }, [open, inAppBrowser.isInApp]);

  // Optional Cloudflare Turnstile widget (ONLY loaded/rendered when VITE_TURNSTILE_SITE_KEY is configured)
  useEffect(() => {
    if (!open || mode !== 'signup' || showReset || !turnstileSiteKey) {
      return;
    }
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    type TurnstileApi = {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: 'dark' | 'light' | 'auto';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      remove?: (id: string) => void;
    };

    const win = window as unknown as { turnstile?: TurnstileApi };
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileContainerRef.current || !win.turnstile) return;
      if (turnstileWidgetIdRef.current && win.turnstile.remove) {
        try {
          win.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore cleanup error
        }
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = win.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'dark',
        callback: (token: string) => {
          if (!cancelled) setTurnstileToken(token);
        },
        'expired-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
        'error-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
      });
    };

    if (win.turnstile) {
      mountWidget();
    } else {
      const scriptId = 'ytm-cf-turnstile-script';
      let script = document.getElementById(scriptId) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', mountWidget);
      return () => {
        cancelled = true;
        script?.removeEventListener('load', mountWidget);
        if (turnstileWidgetIdRef.current && win.turnstile?.remove) {
          try {
            win.turnstile.remove(turnstileWidgetIdRef.current);
          } catch {
            // ignore
          }
          turnstileWidgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      if (turnstileWidgetIdRef.current && win.turnstile?.remove) {
        try {
          win.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [open, mode, showReset, turnstileSiteKey]);

  if (!open) return null;

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setShowReset(false);
    setLocalError(null);
    setLocalErrorIsRateLimit(false);
    setResetNotice(null);
    setSignupNotice(null);
    onClearError?.();
    onModeChange(nextMode);
  };

  const switchAuthMethod = (nextMethod: 'otp' | 'password') => {
    setShowReset(false);
    setAuthMethod(nextMethod);
    setLocalError(null);
    setLocalErrorIsRateLimit(false);
    setResetNotice(null);
    setSignupNotice(null);
    onClearError?.();
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || otpResendCooldownSec > 0) return;
    setLocalError(null);
    setLocalErrorIsRateLimit(false);
    setResetNotice(null);
    setSignupNotice(null);
    onClearError?.();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError(t('public.auth.validation.validEmail'));
      return;
    }

    setActiveAuthMethod('otp');
    setIsSubmitting(true);
    try {
      if (onSendEmailOtp) {
        await onSendEmailOtp(trimmedEmail);
      } else {
        const { sendEmailOtpCode } = await import('../../lib/googleAuth');
        await sendEmailOtpCode(trimmedEmail);
      }
      setOtpSentTo(trimmedEmail);
      setOtpStep('code');
      setOtpCode('');
      setOtpResendCooldownSec(30);
      setSignupNotice(t('public.auth.notices.otpSent', { email: trimmedEmail }));
    } catch (err) {
      const rateLimited = isAuthRateLimitError(err);
      setLocalErrorIsRateLimit(rateLimited);
      if (rateLimited) setRateLimitCooldownSec(45);
      setLocalError(formatSupabaseAuthErrorMessage(err, 'email'));
    } finally {
      setIsSubmitting(false);
      setActiveAuthMethod(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setLocalError(null);
    setLocalErrorIsRateLimit(false);
    onClearError?.();

    const targetEmail = (otpSentTo || email).trim();
    const digits = otpCode.replace(/\D/g, '').slice(0, 6);
    if (!targetEmail || !targetEmail.includes('@')) {
      setLocalError(t('public.auth.validation.validEmail'));
      setOtpStep('email');
      return;
    }
    if (digits.length !== 6) {
      setLocalError(t('public.auth.validation.otpDigits'));
      return;
    }

    setActiveAuthMethod('otp');
    setIsSubmitting(true);
    try {
      if (onVerifyEmailOtp) {
        await onVerifyEmailOtp(targetEmail, digits);
      } else {
        const { verifyEmailOtpCode } = await import('../../lib/googleAuth');
        await verifyEmailOtpCode(targetEmail, digits);
      }
      onAuthSuccess?.();
      onClose();
    } catch (err) {
      setLocalError(formatSupabaseAuthErrorMessage(err, 'email'));
    } finally {
      setIsSubmitting(false);
      setActiveAuthMethod(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitDisabled) return;
    setLocalError(null);
    setLocalErrorIsRateLimit(false);
    setResetNotice(null);
    setSignupNotice(null);
    onClearError?.();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError(t('public.auth.validation.validEmail'));
      return;
    }

    if (showReset) {
      setActiveAuthMethod('password');
      setIsSubmitting(true);
      try {
        await onResetPassword(trimmedEmail);
        setResetNotice(t('public.auth.notices.resetSent', { email: trimmedEmail }));
      } catch (err) {
        const rateLimited = isAuthRateLimitError(err);
        setLocalErrorIsRateLimit(rateLimited);
        if (rateLimited) setRateLimitCooldownSec(45);
        setLocalError(formatSupabaseAuthErrorMessage(err, 'email'));
      } finally {
        setIsSubmitting(false);
        setActiveAuthMethod(null);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError(t('public.auth.validation.passwordMin'));
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setLocalError(t('public.auth.validation.enterName'));
      return;
    }

    setActiveAuthMethod('password');
    setIsSubmitting(true);
    try {
      if (mode === 'signup') {
        const guardRes = await fetch('/api/auth/signup-guard', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'fetch',
            'X-UI-Language': language,
          },
          body: JSON.stringify({
            email: trimmedEmail,
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        });
        const guardJson = (await guardRes.json().catch(() => ({}))) as {
          allowed?: boolean;
          code?: string;
          error?: string;
        };
        if (!guardRes.ok || guardJson.allowed === false) {
          if (guardRes.status === 429) {
            setLocalErrorIsRateLimit(true);
            setRateLimitCooldownSec(45);
          }
          setLocalError(
            typeof guardJson.error === 'string' && guardJson.error.trim()
              ? guardJson.error.trim()
              : t('public.auth.validation.permanentEmail')
          );
          return;
        }

        const result = await onEmailRegister(fullName.trim(), trimmedEmail, password);
        if (result?.needsEmailConfirmation) {
          setSignupNotice(
            result.message ||
              t('public.auth.notices.accountCreated', { email: trimmedEmail })
          );
          return;
        }
      } else {
        await onEmailSignIn(trimmedEmail, password);
      }
      onAuthSuccess?.();
      onClose();
    } catch (err) {
      const rateLimited = isAuthRateLimitError(err);
      setLocalErrorIsRateLimit(rateLimited);
      if (rateLimited) setRateLimitCooldownSec(45);
      setLocalError(formatSupabaseAuthErrorMessage(err, 'email'));
    } finally {
      setIsSubmitting(false);
      setActiveAuthMethod(null);
    }
  };

  const normalizedSelectedTier = selectedPlan?.tier?.trim().toLowerCase() || 'free';
  const hasPaidSelection = Boolean(selectedPlan && normalizedSelectedTier !== 'free');

  const modalContent = (
    <div
      data-testid="ytm-auth-modal-backdrop"
      className="fixed inset-0 z-[100] isolate flex items-center justify-center overflow-y-auto bg-[#08090a]/88 p-4 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ytm-auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="animate-tour-card relative z-[101] my-auto w-full max-w-[430px] overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111215] p-5 shadow-[0_28px_80px_-16px_rgba(0,0,0,0.92)] sm:p-7">
        {/* Subtle top localized accent hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#7c3aed]/45 to-transparent"
        />

        {/* Compact header row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#191a1f]">
              <svg
                className="h-3.5 w-3.5 text-[#f7f8f8]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 8V5a1 1 0 0 1 1-1h3" />
                <path d="M20 8V5a1 1 0 0 0-1-1h-3" />
                <path d="M4 16v3a1 1 0 0 0 1 1h3" />
                <path d="M20 16v3a1 1 0 0 1-1 1h-3" />
                <circle cx="12" cy="12" r="2.2" fill="#7c3aed" stroke="none" />
              </svg>
            </div>
            <span className="text-sm font-semibold tracking-tight text-[#f7f8f8]">YouTuMax</span>
          </div>

          <div className="flex items-center gap-1.5">
            <LanguageSwitcher
              variant="compact"
              align="right"
              testId="auth-modal-language-switcher"
            />
            <button
              type="button"
              data-testid="auth-modal-close-btn"
              onClick={onClose}
              aria-label={t('public.auth.closeModalAria')}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8a8f98] transition hover:bg-[#191a1f] hover:text-[#f7f8f8]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Title */}
        <div className="mt-2">
          <h2
            id="ytm-auth-modal-title"
            className="text-xl font-semibold tracking-[-0.02em] text-[#f7f8f8]"
          >
            {showReset
              ? t('public.auth.resetTitle')
              : mode === 'signin'
                ? t('public.auth.welcomeBack')
                : t('public.auth.startFreeTitle', { credits: PUBLIC_FREE_STARTER_CREDITS })}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#8a8f98]">
            {showReset
              ? t('public.auth.resetSubtitle')
              : mode === 'signin'
                ? t('public.auth.signInSubtitle')
                : t('public.auth.signUpSubtitle', { credits: PUBLIC_FREE_STARTER_CREDITS })}
          </p>
        </div>

        {/* Selected Plan Context Banner (strictly honest EUR / 2-click Stripe checkout handoff) */}
        {!showReset && hasPaidSelection && selectedPlan && (
          <div
            data-testid="auth-modal-plan-banner"
            className="mt-4 rounded-xl border border-[#7c3aed]/40 bg-[#7c3aed]/[0.1] px-3.5 py-2.5 text-xs text-[#d0d6e0]"
          >
            <div className="font-semibold text-[#f7f8f8]">
              {selectedPlan.continueBadge ||
                t('public.auth.continueToPlan', {
                  plan: formatPlanTierLabel(selectedPlan.tier, t),
                  price: selectedPlan.priceLabel,
                })}
            </div>
            <div className="mt-0.5 text-[11px] text-[#d0d6e0]">
              {selectedPlan.billingCycle === 'yearly'
                ? t('public.auth.billedYearlyCheckout')
                : t('public.auth.billedMonthlyCheckout')}
            </div>
          </div>
        )}

        {/* Segmented Sign In / Sign Up Toggle (shown for Password mode; OTP handles both new & returning accounts in 1 flow) */}
        {!showReset && authMethod === 'password' && (
          <div
            role="tablist"
            aria-label={t('public.auth.authModeAria')}
            className="mt-5 grid grid-cols-2 rounded-lg border border-white/[0.09] bg-[#08090a] p-1"
          >
            <button
              type="button"
              role="tab"
              data-testid="auth-modal-tab-signin"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`min-h-[44px] cursor-pointer rounded-md text-xs font-semibold transition ${
                mode === 'signin'
                  ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8]'
                  : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              {t('public.auth.signIn')}
            </button>
            <button
              type="button"
              role="tab"
              data-testid="auth-modal-tab-signup"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`min-h-[44px] cursor-pointer rounded-md text-xs font-semibold transition ${
                mode === 'signup'
                  ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8]'
                  : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              {t('public.auth.signUp')}
            </button>
          </div>
        )}

        {/* Guest Session Expiry Notice if applicable */}
        {guestNotice && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-white/[0.12] bg-[#191a1f] p-3 text-xs leading-relaxed text-[#d0d6e0]"
          >
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8a8f98]" aria-hidden="true" />
            <span>{guestNotice}</span>
          </div>
        )}

        {/* Native Browsers: Continue with Google at top + Email Code / Password toggle */}
        {!showReset && !inAppBrowser.isInApp && (
          <div className="mt-5">
            <GoogleSignInButton
              fullWidth
              disabled={busy}
              onClick={() => {
                void handleGoogleAuthClick(onGoogleSignIn);
              }}
              label={
                activeAuthMethod === 'google' ||
                isCheckingGoogleProvider ||
                (isSigningIn && activeAuthMethod === null && !isSubmitting)
                  ? t('public.auth.connectingGoogle')
                  : mode === 'signup'
                    ? t('public.auth.continueGoogle')
                    : t('public.auth.signInGoogle')
              }
            />

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/[0.09]" />
              <span className="shrink-0 whitespace-nowrap text-center font-mono text-[11px] uppercase tracking-[0.18em] text-[#8a8f98]">
                {t('public.auth.orEmail')}
              </span>
              <div className="h-px flex-1 bg-white/[0.09]" />
            </div>

            <div
              role="group"
              aria-label={t('public.auth.emailMethodAria')}
              className="mb-4 grid grid-cols-2 rounded-lg border border-white/[0.09] bg-[#08090a] p-1"
            >
              <button
                type="button"
                data-testid="auth-method-otp"
                aria-pressed={authMethod === 'otp'}
                onClick={() => switchAuthMethod('otp')}
                className={`min-h-[44px] cursor-pointer rounded-md px-2 text-xs font-semibold transition ${
                  authMethod === 'otp'
                    ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8]'
                    : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {t('public.auth.emailCodeTab')}
              </button>
              <button
                type="button"
                data-testid="auth-method-password"
                aria-pressed={authMethod === 'password'}
                onClick={() => switchAuthMethod('password')}
                className={`min-h-[44px] cursor-pointer rounded-md px-2 text-xs font-semibold transition ${
                  authMethod === 'password'
                    ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8]'
                    : 'border border-transparent text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {t('public.auth.emailPasswordTab')}
              </button>
            </div>
          </div>
        )}

        {/* 6-Digit Email OTP Flow (default lead flow in Instagram/TikTok/Facebook WebViews, selectable on native browsers) */}
        {!showReset && authMethod === 'otp' ? (
          <div data-testid="auth-modal-otp-section" className={inAppBrowser.isInApp ? 'mt-5 space-y-3.5' : 'space-y-3.5'}>
            {otpStep === 'email' ? (
              <form onSubmit={handleSendOtp} className="space-y-3.5" noValidate>
                <div>
                  <label htmlFor="ytm-auth-otp-email" className="block text-xs font-medium text-[#d0d6e0]">
                    {t('public.auth.emailCodeLabel')}
                  </label>
                  <input
                    ref={emailInputRef}
                    id="ytm-auth-otp-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t('public.auth.emailPlaceholder')}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
                  />
                </div>

                {displayError && (
                  <div
                    role="alert"
                    data-testid="auth-modal-error"
                    className="rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/[0.08] p-3 text-xs leading-relaxed text-[#fecaca]"
                  >
                    <p>{displayError}</p>
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="auth-modal-send-otp-btn"
                  disabled={busy || otpResendCooldownSec > 0}
                  className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#ffffff] py-3 text-sm font-semibold text-[#08090a] transition hover:bg-[#e7e9ee] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>{t('public.auth.sendingCode')}</span>
                    </>
                  ) : otpResendCooldownSec > 0 ? (
                    <span>{t('public.auth.resendIn', { seconds: otpResendCooldownSec })}</span>
                  ) : (
                    <span>{t('public.auth.sendCode')}</span>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5" noValidate>
                <div className="rounded-lg border border-white/[0.09] bg-[#191a1f] px-3 py-2 text-xs text-[#d0d6e0]">
                  {t('public.auth.enterCodeSentTo')}{' '}
                  <strong className="text-[#f7f8f8]">{otpSentTo || email}</strong>
                </div>

                <div>
                  <label htmlFor="ytm-auth-otp-code" className="block text-xs font-medium text-[#d0d6e0]">
                    {t('public.auth.verificationCodeLabel')}
                  </label>
                  <input
                    ref={otpInputRef}
                    id="ytm-auth-otp-code"
                    data-testid="auth-modal-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.12] bg-[#191a1f] px-3.5 py-2.5 text-center font-mono text-base tracking-[0.28em] text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
                  />
                </div>

                {displayError && (
                  <div
                    role="alert"
                    data-testid="auth-modal-error"
                    className="rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/[0.08] p-3 text-xs leading-relaxed text-[#fecaca]"
                  >
                    <p>{displayError}</p>
                  </div>
                )}

                {signupNotice && (
                  <div
                    role="status"
                    data-testid="auth-modal-confirmation-notice"
                    className="flex items-start gap-2 rounded-xl border border-[#22c55e]/35 bg-[#22c55e]/10 p-3 text-xs leading-relaxed text-[#bbf7d0]"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22c55e]" aria-hidden="true" />
                    <span>{signupNotice}</span>
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="auth-modal-verify-otp-btn"
                  disabled={busy || otpCode.length !== 6}
                  className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#ffffff] py-3 text-sm font-semibold text-[#08090a] transition hover:bg-[#e7e9ee] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>{t('public.auth.verifyingCode')}</span>
                    </>
                  ) : (
                    <span>{t('public.auth.verifyContinue')}</span>
                  )}
                </button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="auth-modal-otp-resend-btn"
                    disabled={busy || otpResendCooldownSec > 0}
                    onClick={() => void handleSendOtp()}
                    className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] disabled:opacity-50"
                  >
                    {otpResendCooldownSec > 0
                      ? t('public.auth.resendIn', { seconds: otpResendCooldownSec })
                      : t('public.auth.resendCode')}
                  </button>
                  <button
                    type="button"
                    data-testid="auth-modal-otp-change-email-btn"
                    disabled={busy}
                    onClick={() => {
                      setOtpStep('email');
                      setOtpCode('');
                      setLocalError(null);
                      setSignupNotice(null);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8]"
                  >
                    {t('public.auth.changeEmail')}
                  </button>
                </div>
              </form>
            )}

            {inAppBrowser.isInApp && (
              <div className="space-y-2 border-t border-white/[0.09] pt-3 text-center">
                <p
                  data-testid="auth-modal-inapp-google-hint"
                  className="text-xs leading-relaxed text-[#8a8f98]"
                >
                  {t('public.auth.inAppGoogleHint')}
                </p>
                <button
                  type="button"
                  data-testid="auth-modal-toggle-password-mode"
                  onClick={() => switchAuthMethod('password')}
                  className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#191a1f] px-3 text-xs font-medium text-[#d0d6e0] transition hover:border-white/[0.18] hover:text-[#f7f8f8]"
                >
                  {t('public.auth.usePasswordInstead')}
                </button>
              </div>
            )}

            <p
              data-testid="auth-modal-legal-consent"
              className="text-center text-xs leading-relaxed text-[#8a8f98]"
            >
              {t('public.auth.consentPrefix')}{' '}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#d0d6e0] underline underline-offset-4 transition hover:text-[#f7f8f8]"
              >
                {t('public.auth.termsLink')}
              </a>{' '}
              {t('public.auth.consentAnd')}{' '}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#d0d6e0] underline underline-offset-4 transition hover:text-[#f7f8f8]"
              >
                {t('public.auth.privacyLink')}
              </a>
              .
            </p>
          </div>
        ) : (
        /* Email & Password Form */
        <form
          onSubmit={handleSubmit}
          className={showReset ? 'mt-5 space-y-3.5' : 'space-y-3.5'}
          noValidate
        >
          {mode === 'signup' && !showReset && (
            <div>
              <label htmlFor="ytm-auth-name" className="block text-xs font-medium text-[#d0d6e0]">
                {t('public.auth.fullNameLabel')}
              </label>
              <input
                ref={nameInputRef}
                id="ytm-auth-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('public.auth.namePlaceholder')}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
              />
            </div>
          )}

          <div>
            <label htmlFor="ytm-auth-email" className="block text-xs font-medium text-[#d0d6e0]">
              {t('public.auth.emailLabel')}
            </label>
            <input
              ref={emailInputRef}
              id="ytm-auth-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('public.auth.emailPlaceholder')}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
            />
          </div>

          {!showReset && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ytm-auth-password"
                  className="block text-xs font-medium text-[#d0d6e0]"
                >
                  {t('public.auth.passwordLabel')}
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowReset(true);
                      setLocalError(null);
                      setResetNotice(null);
                      onClearError?.();
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center px-1 text-xs font-medium text-[#d0d6e0] transition hover:text-[#f7f8f8]"
                  >
                    {t('public.auth.forgotPassword')}
                  </button>
                )}
              </div>

              <div className="relative mt-1">
                <input
                  id="ytm-auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? t('public.auth.passwordMinPlaceholder') : '••••••••'}
                  className="min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#191a1f] py-2.5 pr-12 pl-3.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
                />
                <button
                  type="button"
                  data-testid="auth-modal-toggle-password"
                  aria-label={showPassword ? t('public.auth.hidePasswordAria') : t('public.auth.showPasswordAria')}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-0 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#8a8f98] transition hover:text-[#f7f8f8]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode === 'signup' && !showReset && turnstileSiteKey && (
            <div
              data-testid="auth-modal-turnstile-wrap"
              className="flex min-h-[65px] items-center justify-center rounded-lg border border-white/[0.09] bg-[#08090a] p-2"
            >
              <div ref={turnstileContainerRef} />
            </div>
          )}

          {/* Inline Error Banner */}
          {displayError && (
            <div
              role="alert"
              data-testid="auth-modal-error"
              className="space-y-2 rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/[0.08] p-3 text-xs leading-relaxed text-[#fecaca]"
            >
              <p>{displayError}</p>
              {showRateLimitSignInHint && (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-[#f7f8f8] underline hover:text-[#d0d6e0]"
                >
                  {t('public.auth.alreadyAccountSwitch')}
                </button>
              )}
              {authError && !localError && showNewTabFallback && (
                <a
                  href={resolvedStandaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.14] bg-[#191a1f] px-3 py-2 text-xs font-semibold text-[#f7f8f8] transition hover:border-white/[0.24]"
                >
                  <span>{t('public.auth.openGoogleNewTab')}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
              {showInlineRedirectFallback && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void handleGoogleAuthClick(onGoogleSignInRedirect);
                  }}
                  className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-[#f7f8f8] underline hover:text-[#d0d6e0] disabled:opacity-50"
                >
                  {t('public.auth.signInThisTab')}
                </button>
              )}
            </div>
          )}

          {/* Password Reset or Sign-Up Confirmation Notice */}
          {(resetNotice || signupNotice) && (
            <div
              role="status"
              data-testid="auth-modal-confirmation-notice"
              className="space-y-2 rounded-xl border border-[#22c55e]/35 bg-[#22c55e]/10 p-3 text-xs leading-relaxed text-[#bbf7d0]"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#22c55e]"
                  aria-hidden="true"
                />
                <span>{resetNotice || signupNotice}</span>
              </div>
              {signupNotice && mode === 'signup' && (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex min-h-[44px] cursor-pointer items-center pl-6 font-semibold text-[#bbf7d0] underline hover:text-white"
                >
                  {t('public.auth.confirmedSwitch')}
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            data-testid="auth-modal-submit-btn"
            disabled={submitDisabled}
            className="mt-1 inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#ffffff] py-3 text-sm font-semibold text-[#08090a] transition hover:bg-[#e7e9ee] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  {showReset
                    ? t('public.auth.sendingReset')
                    : mode === 'signup'
                      ? t('public.auth.creatingAccount')
                      : t('public.auth.signingIn')}
                </span>
              </>
            ) : rateLimitCooldownSec > 0 && (mode === 'signup' || showReset) ? (
              <>
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>{t('public.auth.tryAgainIn', { seconds: rateLimitCooldownSec })}</span>
              </>
            ) : (
              <span>
                {showReset
                  ? t('public.auth.sendReset')
                  : hasPaidSelection && selectedPlan
                    ? t('public.auth.continuePlanBtn', { plan: formatPlanTierLabel(selectedPlan.tier, t) })
                    : mode === 'signup'
                      ? t('public.auth.createFreeBtn', { credits: PUBLIC_FREE_STARTER_CREDITS })
                      : t('public.auth.signIn')}
              </span>
            )}
          </button>

          {mode === 'signup' && !showReset && (
            <p
              data-testid="auth-modal-legal-consent"
              className="text-center text-xs leading-relaxed text-[#8a8f98]"
            >
              {t('public.auth.consentCreatePrefix')}{' '}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#d0d6e0] underline underline-offset-4 transition hover:text-[#f7f8f8]"
              >
                {t('public.auth.termsLink')}
              </a>{' '}
              {t('public.auth.consentAnd')}{' '}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#d0d6e0] underline underline-offset-4 transition hover:text-[#f7f8f8]"
              >
                {t('public.auth.privacyLink')}
              </a>
              .
            </p>
          )}

          {inAppBrowser.isInApp && !showReset && (
            <button
              type="button"
              data-testid="auth-modal-toggle-password-mode"
              onClick={() => switchAuthMethod('otp')}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center text-center text-xs font-medium text-[#d0d6e0] transition hover:text-[#f7f8f8]"
            >
              {t('public.auth.useOtpInstead')}
            </button>
          )}

          {showReset && (
            <button
              type="button"
              onClick={() => {
                setShowReset(false);
                setLocalError(null);
                setResetNotice(null);
              }}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center text-center text-xs font-medium text-[#8a8f98] transition hover:text-[#f7f8f8]"
            >
              {t('public.auth.backToSignIn')}
            </button>
          )}
        </form>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
};
