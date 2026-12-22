import React, { useEffect, useRef, useState } from 'react';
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

const GOOGLE_PROVIDER_DISABLED_FALLBACK_MESSAGE =
  'Google sign-in is not enabled yet — please sign in with Email & Password below.';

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
  onResetPassword: (email: string) => Promise<void>;
  onEnterGuestMode?: () => Promise<void> | void;
  onAuthSuccess?: () => void;
}

function formatPlanTierLabel(tier: string): string {
  const clean = tier.trim().toLowerCase();
  if (!clean || clean === 'free') return 'Free';
  if (clean === 'creator') return 'Starter';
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
  onResetPassword,
  onAuthSuccess,
}) => {
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingGoogleProvider, setIsCheckingGoogleProvider] = useState(false);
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
  const resolvedStandaloneUrl =
    standaloneSignInUrl ||
    (typeof window !== 'undefined'
      ? buildStandaloneGoogleSignInUrl(window.location.href, false)
      : '?ytm_google_auth=signin');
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
    setIsCheckingGoogleProvider(true);
    try {
      const supabaseMod = await import('../../lib/supabaseClient');
      const enabled = await supabaseMod.checkSupabaseGoogleProviderEnabled();
      if (!enabled) {
        setLocalError(
          supabaseMod.GOOGLE_PROVIDER_DISABLED_MESSAGE || GOOGLE_PROVIDER_DISABLED_FALLBACK_MESSAGE
        );
        return;
      }
    } finally {
      setIsCheckingGoogleProvider(false);
    }
    await trigger();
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
    if (!open || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      if (mode === 'signup' && !showReset) {
        nameInputRef.current?.focus({ preventScroll: true });
      } else {
        emailInputRef.current?.focus({ preventScroll: true });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, mode, showReset]);

  useEffect(() => {
    if (!open) {
      setShowReset(false);
      setLocalError(null);
      setLocalErrorIsRateLimit(false);
      setResetNotice(null);
      setSignupNotice(null);
      setTurnstileToken('');
      setIsSubmitting(false);
    }
  }, [open]);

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
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (showReset) {
      setIsSubmitting(true);
      try {
        await onResetPassword(trimmedEmail);
        setResetNotice(`Password reset link sent to ${trimmedEmail}. Check your inbox.`);
      } catch (err) {
        const rateLimited = isAuthRateLimitError(err);
        setLocalErrorIsRateLimit(rateLimited);
        if (rateLimited) setRateLimitCooldownSec(45);
        setLocalError(formatSupabaseAuthErrorMessage(err, 'email'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setLocalError('Enter your name so we can personalize your studio.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'signup') {
        const guardRes = await fetch('/api/auth/signup-guard', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'fetch',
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
              : 'Unable to verify this email for signup. Please use a permanent personal or work email.'
          );
          return;
        }

        const result = await onEmailRegister(fullName.trim(), trimmedEmail, password);
        if (result?.needsEmailConfirmation) {
          setSignupNotice(
            result.message ||
              `Account created! Check ${trimmedEmail} for your confirmation link, then sign in.`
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
    }
  };

  const normalizedSelectedTier = selectedPlan?.tier?.trim().toLowerCase() || 'free';
  const hasPaidSelection = Boolean(selectedPlan && normalizedSelectedTier !== 'free');

  const modalContent = (
    <div
      data-testid="ytm-auth-modal-backdrop"
      className="fixed inset-0 z-[100] isolate flex items-center justify-center overflow-y-auto bg-[#05070B]/92 p-4 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ytm-auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="animate-tour-card relative z-[101] my-auto w-full max-w-[430px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111419] p-5 shadow-[0_28px_80px_-16px_rgba(0,0,0,0.96)] sm:p-7">
        {/* Subtle top Tungsten Amber hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-500/75 to-transparent"
        />

        {/* Compact header row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#0B0D10]">
              <svg
                className="h-3.5 w-3.5 text-amber-500"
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
                <circle cx="12" cy="12" r="2.2" fill="#F59E0B" stroke="none" />
              </svg>
            </div>
            <span className="text-sm font-semibold tracking-tight text-[#F8FAFC]">YouTuMax</span>
          </div>

          <button
            type="button"
            data-testid="auth-modal-close-btn"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#94A3B8] transition hover:bg-white/[0.06] hover:text-[#F8FAFC]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Title */}
        <div className="mt-2">
          <h2
            id="ytm-auth-modal-title"
            className="text-xl font-semibold tracking-tight text-[#F8FAFC]"
          >
            {showReset
              ? 'Reset your password'
              : mode === 'signin'
                ? 'Welcome back'
                : `Start free with ${PUBLIC_FREE_STARTER_CREDITS} credits`}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            {showReset
              ? 'Enter your email to receive a password reset link.'
              : mode === 'signin'
                ? 'Sign in to open your YouTuMax production studio.'
                : 'No credit card required · 30 starter credits never expire · Unlimited local Video Editor included free'}
          </p>
        </div>

        {/* Selected Plan Context Banner (strictly honest EUR / 2-click Stripe checkout handoff) */}
        {!showReset && hasPaidSelection && selectedPlan && (
          <div
            data-testid="auth-modal-plan-banner"
            className="mt-4 rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-200"
          >
            <div className="font-semibold text-amber-300">
              {selectedPlan.continueBadge ||
                `Continue to ${formatPlanTierLabel(selectedPlan.tier)} — ${selectedPlan.priceLabel}`}
            </div>
            <div className="mt-0.5 text-[11px] text-[#CBD5E1]">
              {selectedPlan.billingCycle === 'yearly' ? 'Billed yearly' : 'Billed monthly'} ·
              launches Stripe EUR checkout right after sign-in.
            </div>
          </div>
        )}

        {/* Segmented Sign In / Sign Up Toggle */}
        {!showReset && (
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-5 grid grid-cols-2 rounded-lg border border-white/[0.08] bg-[#0B0D10] p-1"
          >
            <button
              type="button"
              role="tab"
              data-testid="auth-modal-tab-signin"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`min-h-[44px] cursor-pointer rounded-md text-xs font-semibold transition ${
                mode === 'signin'
                  ? 'bg-amber-500 text-[#0B0D10] shadow-sm'
                  : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              data-testid="auth-modal-tab-signup"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`min-h-[44px] cursor-pointer rounded-md text-xs font-semibold transition ${
                mode === 'signup'
                  ? 'bg-amber-500 text-[#0B0D10] shadow-sm'
                  : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
              }`}
            >
              Sign Up
            </button>
          </div>
        )}

        {/* Guest Session Expiry Notice if applicable */}
        {guestNotice && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200"
          >
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{guestNotice}</span>
          </div>
        )}

        {/* Google Sign-In Provider */}
        {!showReset && (
          <div className="mt-5">
            <GoogleSignInButton
              fullWidth
              disabled={busy}
              onClick={() => {
                void handleGoogleAuthClick(onGoogleSignIn);
              }}
              label={
                isSigningIn || isCheckingGoogleProvider
                  ? 'Connecting Google...'
                  : mode === 'signup'
                    ? 'Continue with Google'
                    : 'Sign in with Google'
              }
            />

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/10" />
              <span className="shrink-0 whitespace-nowrap text-center font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-400">
                OR EMAIL
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>
          </div>
        )}

        {/* Email & Password Form */}
        <form
          onSubmit={handleSubmit}
          className={showReset ? 'mt-5 space-y-3.5' : 'space-y-3.5'}
          noValidate
        >
          {mode === 'signup' && !showReset && (
            <div>
              <label htmlFor="ytm-auth-name" className="block text-xs font-medium text-[#A1A1AA]">
                Full Name
              </label>
              <input
                ref={nameInputRef}
                id="ytm-auth-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Morgan"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#0B0D10] px-3.5 py-2.5 text-base text-[#F8FAFC] placeholder-[#52525B] transition focus:border-amber-500/75 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>
          )}

          <div>
            <label htmlFor="ytm-auth-email" className="block text-xs font-medium text-[#A1A1AA]">
              Email Address
            </label>
            <input
              ref={emailInputRef}
              id="ytm-auth-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#0B0D10] px-3.5 py-2.5 text-base text-[#F8FAFC] placeholder-[#52525B] transition focus:border-amber-500/75 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
          </div>

          {!showReset && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ytm-auth-password"
                  className="block text-xs font-medium text-[#A1A1AA]"
                >
                  Password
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
                    className="inline-flex min-h-[44px] cursor-pointer items-center px-1 text-xs font-medium text-amber-400 transition hover:text-amber-300"
                  >
                    Forgot password?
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
                  placeholder={mode === 'signup' ? 'At least 6 characters' : '••••••••'}
                  className="min-h-[44px] w-full rounded-lg border border-white/[0.1] bg-[#0B0D10] py-2.5 pr-12 pl-3.5 text-base text-[#F8FAFC] placeholder-[#52525B] transition focus:border-amber-500/75 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
                <button
                  type="button"
                  data-testid="auth-modal-toggle-password"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-0 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#94A3B8] transition hover:text-[#F8FAFC]"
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
              className="flex min-h-[65px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#0B0D10] p-2"
            >
              <div ref={turnstileContainerRef} />
            </div>
          )}

          {/* Inline Error Banner */}
          {displayError && (
            <div
              role="alert"
              data-testid="auth-modal-error"
              className="space-y-2 rounded-xl border border-amber-500/30 bg-[#1A1310]/90 p-3 text-xs leading-relaxed text-amber-200"
            >
              <p>{displayError}</p>
              {showRateLimitSignInHint && (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-cyan-300 underline hover:text-cyan-200"
                >
                  Already have an account? Switch to Sign In
                </button>
              )}
              {authError && !localError && showNewTabFallback && (
                <a
                  href={resolvedStandaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
                >
                  <span>Open Google Sign-In in New Tab</span>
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
                  className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-amber-400 underline hover:text-amber-300 disabled:opacity-50"
                >
                  Sign in in this tab (no popup)
                </button>
              )}
            </div>
          )}

          {/* Password Reset or Sign-Up Confirmation Notice */}
          {(resetNotice || signupNotice) && (
            <div
              role="status"
              data-testid="auth-modal-confirmation-notice"
              className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-200"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                  aria-hidden="true"
                />
                <span>{resetNotice || signupNotice}</span>
              </div>
              {signupNotice && mode === 'signup' && (
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex min-h-[44px] cursor-pointer items-center pl-6 font-semibold text-emerald-300 underline hover:text-emerald-200"
                >
                  Confirmed your email? Switch to Sign In
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            data-testid="auth-modal-submit-btn"
            disabled={submitDisabled}
            className="mt-1 inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-amber-500 py-3 text-sm font-semibold text-[#0B0D10] shadow-[0_0_20px_-4px_rgba(245,158,11,0.55)] transition hover:bg-amber-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  {showReset
                    ? 'Sending Reset Link...'
                    : mode === 'signup'
                      ? 'Creating Account...'
                      : 'Signing In...'}
                </span>
              </>
            ) : rateLimitCooldownSec > 0 && (mode === 'signup' || showReset) ? (
              <>
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Try again in {rateLimitCooldownSec}s</span>
              </>
            ) : (
              <span>
                {showReset
                  ? 'Send Reset Link'
                  : hasPaidSelection && selectedPlan
                    ? `Continue to ${formatPlanTierLabel(selectedPlan.tier)}`
                    : mode === 'signup'
                      ? `Create Free Account (${PUBLIC_FREE_STARTER_CREDITS} cr)`
                      : 'Sign In'}
              </span>
            )}
          </button>

          {mode === 'signup' && !showReset && (
            <p
              data-testid="auth-modal-legal-consent"
              className="text-center text-xs leading-relaxed text-[#94A3B8]"
            >
              By creating an account, you agree to our{' '}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#E2E8F0] underline underline-offset-4 transition hover:text-amber-400"
              >
                Terms of Service
              </a>{' '}
              and{' '}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] sm:min-h-0 items-center font-medium text-[#E2E8F0] underline underline-offset-4 transition hover:text-amber-400"
              >
                Privacy Policy
              </a>
              .
            </p>
          )}

          {showReset && (
            <button
              type="button"
              onClick={() => {
                setShowReset(false);
                setLocalError(null);
                setResetNotice(null);
              }}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center text-center text-xs font-medium text-[#A1A1AA] transition hover:text-[#F8FAFC]"
            >
              Back to Sign In
            </button>
          )}
        </form>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
};
