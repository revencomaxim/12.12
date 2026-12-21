import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Clock,
} from 'lucide-react';
import heroCinemaImage from '../assets/images/revenco_cinema_hero_1795604356647.jpg';
import { GoogleSignInButton } from './GoogleSignInButton';
import { useLanguage } from '../i18n/LanguageContext';
import type { EmailRegisterOutcome } from './landing/AuthModal';

import { buildStandaloneGoogleSignInUrl, isRunningInsideIframe } from '../lib/googleAuthUtils';

interface AuthLandingViewProps {
  isSigningIn: boolean;
  isStartingGuest?: boolean;
  authError: string | null;
  inIframePopupBlocked?: boolean;
  standaloneSignInUrl?: string;
  guestNotice?: string | null;
  selectedPlan?: { tier: string; billingCycle: string } | null;
  onBackToLanding?: () => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignInRedirect: () => Promise<void>;
  onGuestSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailRegister: (
    name: string,
    email: string,
    password: string
  ) => Promise<EmailRegisterOutcome | void>;
  onResetPassword: (email: string) => Promise<void>;
}

export const AuthLandingView: React.FC<AuthLandingViewProps> = ({
  isSigningIn,
  isStartingGuest = false,
  authError,
  inIframePopupBlocked = false,
  standaloneSignInUrl,
  guestNotice = null,
  selectedPlan = null,
  onBackToLanding,
  onGoogleSignIn,
  onGoogleSignInRedirect,
  onGuestSignIn,
  onEmailSignIn,
  onEmailRegister,
  onResetPassword,
}) => {
  const { language, setLanguage } = useLanguage();
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showReset, setShowReset] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [signupNotice, setSignupNotice] = useState<string | null>(null);

  const inIframe = isRunningInsideIframe();
  const resolvedStandaloneUrl =
    standaloneSignInUrl ||
    (typeof window !== 'undefined'
      ? buildStandaloneGoogleSignInUrl(window.location.href, false)
      : '?ytm_google_auth=signin');
  const showNewTabFallback = inIframePopupBlocked || inIframe;
  const busy = isSigningIn || isSubmitting || isStartingGuest;

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setShowReset(false);
    setLocalError(null);
    setResetNotice(null);
    setSignupNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetNotice(null);
    setSignupNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Enter a valid email address.');
      return;
    }

    if (showReset) {
      setIsSubmitting(true);
      try {
        await onResetPassword(trimmedEmail);
        setResetNotice(`Password reset link sent to ${trimmedEmail}. Check your inbox.`);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Unable to send reset email.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register') {
      if (!fullName.trim()) {
        setLocalError('Enter your name so we can personalize your studio.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === 'register') {
        const result = await onEmailRegister(fullName.trim(), trimmedEmail, password);
        if (result?.needsEmailConfirmation) {
          setSignupNotice(
            result.message ||
              `Account created! Check ${trimmedEmail} for your confirmation link, then log in.`
          );
        }
      } else {
        await onEmailSignIn(trimmedEmail, password);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] grid grid-cols-1 lg:grid-cols-12">
      {/* Left / Top: Cinematic YouTuMax Brand Canvas */}
      <section className="relative lg:col-span-6 xl:col-span-7 flex flex-col justify-between min-h-[280px] sm:min-h-[340px] lg:min-h-[100dvh] bg-[#090F13] overflow-hidden border-b lg:border-b-0 lg:border-r border-[#1A2830]">
        <img
          src={heroCinemaImage}
          alt="Creator studio desk with warm tungsten accent lighting"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#070B0E] via-[#070B0E]/60 to-[#070B0E]/35"
        />
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 bg-gradient-to-r from-[#070B0E]/20 via-transparent to-[#070B0E]/75"
        />

        {/* Top Wordmark + EN/RO Switcher */}
        <header className="relative z-10 px-6 sm:px-10 pt-6 sm:pt-8 pt-safe flex items-center justify-between gap-3">
          <div className="font-display text-2xl sm:text-3xl font-bold tracking-[0.03em] text-[#F1F5F6]">
            YouTu<span className="text-[#F28C28]">Max</span>
          </div>
          <div className="flex items-center gap-2.5">
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center bg-[#090F13]/90 border border-[#24353F] rounded-md p-0.5 text-[11px] font-mono"
            >
              <button
                type="button"
                data-testid="auth-lang-en"
                onClick={() => setLanguage('en')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  language === 'en' ? 'bg-[#F28C28] text-[#070B0E] font-bold' : 'text-[#A2B3BC] hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                data-testid="auth-lang-ro"
                onClick={() => setLanguage('ro')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  language === 'ro' ? 'bg-[#F28C28] text-[#070B0E] font-bold' : 'text-[#A2B3BC] hover:text-white'
                }`}
              >
                RO
              </button>
            </div>
            <span className="hidden sm:inline text-xs font-mono text-[#D7E2E7]">
              AI Instagram Growth OS
            </span>
          </div>
        </header>

        {/* Bottom Editorial Statement */}
        <div className="relative z-10 px-6 sm:px-10 pb-8 sm:pb-12 pt-16 lg:pt-0 max-w-xl space-y-3 sm:space-y-4">
          <p className="text-xs font-mono text-[#2BB3C0]">
            Any Niche · Strategy · Viral Hooks · Script Retention · Live Pulse
          </p>
          <h1 className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold text-[#F1F5F6] leading-[1.02] [text-wrap:balance]">
            Build a repeatable Instagram growth engine.
          </h1>
          <p className="text-sm sm:text-base text-[#C6D4DB] leading-relaxed">
            Calibrate your niche, voice, and bottleneck once—then run strategy boards, brainstorms, retention scripts, carousels, and live Instagram diagnostics synced across every device.
          </p>
        </div>
      </section>

      {/* Right / Bottom: Login & Registration Panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 sm:px-10 py-8 sm:py-12 pb-safe bg-[#070B0E]">
        <div className="w-full max-w-md mx-auto space-y-6">
          {onBackToLanding && (
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 text-xs font-mono text-[#8CA0AB] hover:text-[#F1F5F6] transition-colors cursor-pointer"
            >
              <span>←</span>
              <span>Back to YouTuMax</span>
            </button>
          )}

          {selectedPlan && (
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F28C28]/40 bg-[#F28C28]/10 px-3 py-1 font-mono text-[11px] font-semibold text-[#FBBF24]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
              <span>
                Selected plan: {selectedPlan.tier.charAt(0).toUpperCase() + selectedPlan.tier.slice(1)} ·{' '}
                {selectedPlan.billingCycle === 'yearly' ? 'Yearly' : 'Monthly'}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-tight">
              Sign in or create your account
            </h2>
            <p className="text-sm text-[#8CA0AB] leading-relaxed">
              Continue with Google to calibrate your workspace in 60 seconds. Your strategy boards, scripts, and AI profile sync automatically across iPhone, iPad, and desktop.
            </p>
          </div>

          {/* Primary 1-Tap Google Sign-In & Registration */}
          <div className="p-5 bg-[#0D1418] border border-[#1C2A32] rounded-xl space-y-3.5">
            <GoogleSignInButton
              fullWidth
              disabled={busy}
              onClick={() => {
                setLocalError(null);
                void onGoogleSignIn();
              }}
              label={isSigningIn ? 'Connecting Google...' : 'Continue with Google'}
            />

            <p className="text-xs text-[#7D939E] text-center leading-relaxed">
              Works for both new registration and returning login · Instant cloud sync enabled
            </p>

            {guestNotice && (
              <div
                role="status"
                data-testid="guest-session-notice"
                className="p-3 text-xs text-[#FDE3C2] bg-[#1C140A] border border-[#F28C28]/45 rounded-md flex items-start gap-2 leading-relaxed"
              >
                <Clock className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{guestNotice}</span>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                data-testid="google-auth-error-alert"
                className="p-3 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-md leading-relaxed space-y-2.5"
              >
                <p>{authError}</p>
                {showNewTabFallback ? (
                  <a
                    href={resolvedStandaloneUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="google-signin-new-tab-link"
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#4AD1DF] rounded-md transition-colors"
                  >
                    <span>Open Google Sign-In in New Tab (No Popup Needed)</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    data-testid="google-signin-same-tab-btn"
                    onClick={() => {
                      setLocalError(null);
                      void onGoogleSignInRedirect();
                    }}
                    className="block font-semibold text-[#2BB3C0] hover:text-[#4AD1DF] underline cursor-pointer disabled:opacity-50"
                  >
                    Sign in in this tab (no popup)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 30-Minute Temporary Guest Test Mode */}
          <div className="p-4 bg-[#0B1115] border border-[#1C2A32] rounded-xl space-y-2.5">
            <button
              type="button"
              data-testid="guest-login-btn"
              disabled={busy}
              onClick={() => {
                setLocalError(null);
                void onGuestSignIn();
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-between gap-2 px-4 py-2.5 text-sm font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#16232B] border border-[#24353F] hover:border-[#2BB3C0] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-2">
                {isStartingGuest ? (
                  <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Clock className="w-4 h-4 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isStartingGuest ? 'Starting 30-min guest preview...' : 'Continue as Guest (30-Min Test)'}
                </span>
              </span>
              <ArrowRight className="w-4 h-4 text-[#7D939E] shrink-0" aria-hidden="true" />
            </button>
            <p className="text-[11px] text-[#7D939E] leading-relaxed">
              Test the studio in a temporary 30-minute sandbox with no account required. Guest edits stay isolated and expire automatically after 30 minutes.
            </p>
          </div>

          {/* Optional Collapsible Email & Password Section */}
          <div className="border-t border-[#1A2830] pt-4">
            <button
              type="button"
              aria-expanded={showEmailAuth}
              onClick={() => {
                setShowEmailAuth((prev) => !prev);
                setLocalError(null);
                setResetNotice(null);
              }}
              className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2 text-xs font-medium text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#0B1115] border border-[#1C2A32] hover:border-[#2A3D48] rounded-lg transition-colors cursor-pointer"
            >
              <span>Use email &amp; password instead</span>
              {showEmailAuth ? (
                <ChevronUp className="w-4 h-4 text-[#7D939E]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#7D939E]" />
              )}
            </button>

            {showEmailAuth && (
              <div className="mt-4 space-y-4 p-4 bg-[#0B1115] border border-[#1C2A32] rounded-xl">
                {/* Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Email access mode"
                  className="grid grid-cols-2 p-1 bg-[#070B0E] border border-[#1C2A32] rounded-lg"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`min-h-[40px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-[#F28C28] text-[#070B0E]'
                        : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                    }`}
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`min-h-[40px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'register'
                        ? 'bg-[#F28C28] text-[#070B0E]'
                        : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                    }`}
                  >
                    Register
                  </button>
                </div>

                {/* Email & Password Form */}
                <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                  {mode === 'register' && !showReset && (
                    <div>
                      <label
                        htmlFor="auth-full-name"
                        className="block text-xs font-semibold text-[#A2B3BC] mb-1.5"
                      >
                        Your Name
                      </label>
                      <input
                        id="auth-full-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Morgan"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-semibold text-[#A2B3BC] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@brand.com"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>

                  {!showReset && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="auth-password"
                          className="block text-xs font-semibold text-[#A2B3BC]"
                        >
                          Password
                        </label>
                        {mode === 'login' && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowReset(true);
                              setLocalError(null);
                              setResetNotice(null);
                            }}
                            className="text-xs text-[#2BB3C0] hover:text-[#4AD1DF] cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            mode === 'register' ? 'At least 6 characters' : 'Enter your password'
                          }
                          className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-[#7D939E] hover:text-[#F1F5F6] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {mode === 'register' && !showReset && (
                    <div>
                      <label
                        htmlFor="auth-confirm-password"
                        className="block text-xs font-semibold text-[#A2B3BC] mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                  )}

                  {localError && (
                    <div
                      role="alert"
                      className="p-3.5 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-md leading-relaxed"
                    >
                      <p>{localError}</p>
                    </div>
                  )}

                  {(resetNotice || signupNotice) && (
                    <div
                      role="status"
                      className="p-3.5 text-xs text-[#6EE7B7] bg-[#10B981]/10 border border-[#10B981]/30 rounded-md flex items-start gap-2 leading-relaxed"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{resetNotice || signupNotice}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {showReset
                          ? 'Sending Reset Link...'
                          : mode === 'register'
                            ? 'Creating Account...'
                            : 'Signing In...'}
                      </>
                    ) : (
                      <>
                        {showReset
                          ? 'Send Password Reset Email'
                          : mode === 'register'
                            ? 'Create Account with Email'
                            : 'Log In with Email'}
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  {showReset && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowReset(false);
                        setLocalError(null);
                        setResetNotice(null);
                      }}
                      className="w-full min-h-[38px] text-xs font-medium text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                    >
                      Back to Log In
                    </button>
                  )}
                </form>
              </div>
            )}
          </div>

          <p className="text-xs text-[#6D828D] text-center leading-relaxed pt-1">
            Encrypted sign-in and live Cloud Sync keep your scripts, boards, and preferences synced across your signed-in devices.
          </p>
        </div>
      </main>
    </div>
  );
};
