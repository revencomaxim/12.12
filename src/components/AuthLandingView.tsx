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
import { LanguageSwitcher } from './LanguageSwitcher';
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
  const { t } = useLanguage();
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showReset, setShowReset] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeAuthMethod, setActiveAuthMethod] = useState<'password' | 'google' | null>(null);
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
        setLocalError(err instanceof Error ? err.message : t('public.auth.validation.resetFailed'));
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

    if (mode === 'register') {
      if (!fullName.trim()) {
        setLocalError(t('public.auth.validation.enterName'));
        return;
      }
      if (password !== confirmPassword) {
        setLocalError(t('public.auth.validation.passwordsMismatch'));
        return;
      }
    }

    setActiveAuthMethod('password');
    setIsSubmitting(true);
    try {
      if (mode === 'register') {
        const result = await onEmailRegister(fullName.trim(), trimmedEmail, password);
        if (result?.needsEmailConfirmation) {
          setSignupNotice(
            result.message ||
              t('public.auth.notices.accountCreated', { email: trimmedEmail })
          );
        }
      } else {
        await onEmailSignIn(trimmedEmail, password);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('public.auth.validation.authFailed'));
    } finally {
      setIsSubmitting(false);
      setActiveAuthMethod(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] grid grid-cols-1 lg:grid-cols-12">
      {/* Left / Top: Cinematic YouTuMax Brand Canvas */}
      <section className="relative lg:col-span-6 xl:col-span-7 flex flex-col justify-between min-h-[280px] sm:min-h-[340px] lg:min-h-[100dvh] bg-[#090F13] overflow-hidden border-b lg:border-b-0 lg:border-r border-[#1A2830]">
        <img
          src={heroCinemaImage}
          alt={t('public.auth.landingView.heroAlt')}
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#08090a] via-[#08090a]/60 to-[#08090a]/35"
        />
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 bg-gradient-to-r from-[#08090a]/20 via-transparent to-[#08090a]/75"
        />

        {/* Top Wordmark + 8-Language Switcher */}
        <header className="relative z-10 px-6 sm:px-10 pt-6 sm:pt-8 pt-safe flex items-center justify-between gap-3">
          <div className="font-display text-2xl sm:text-3xl font-bold tracking-[0.03em] text-[#F1F5F6]">
            YouTu<span className="text-[#38bdf8]">Max</span>
          </div>
          <div className="flex items-center gap-2.5">
            <LanguageSwitcher variant="compact" align="right" />
            <span className="hidden sm:inline text-xs font-mono text-[#D7E2E7]">
              {t('public.auth.landingView.osBadge')}
            </span>
          </div>
        </header>

        {/* Bottom Editorial Statement */}
        <div className="relative z-10 px-6 sm:px-10 pb-8 sm:pb-12 pt-16 lg:pt-0 max-w-xl space-y-3 sm:space-y-4">
          <p className="text-xs font-mono text-[#38bdf8]">
            {t('public.auth.landingView.eyebrow')}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold text-[#F1F5F6] leading-[1.02] [text-wrap:balance]">
            {t('public.auth.landingView.headline')}
          </h1>
          <p className="text-sm sm:text-base text-[#C6D4DB] leading-relaxed">
            {t('public.auth.landingView.subheadline')}
          </p>
        </div>
      </section>

      {/* Right / Bottom: Login & Registration Panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 sm:px-10 py-8 sm:py-12 pb-safe bg-[#08090a]">
        <div className="w-full max-w-md mx-auto space-y-6">
          {onBackToLanding && (
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-mono text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <span aria-hidden="true">←</span>
              <span>{t('public.auth.landingView.backToBrand')}</span>
            </button>
          )}

          {selectedPlan && (
            <div className="inline-flex items-center gap-2 rounded-full border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-3 py-1 font-mono text-[11px] font-semibold text-[#7dd3fc]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />
              <span>
                {t('public.auth.landingView.selectedPlan', {
                  tier: selectedPlan.tier.charAt(0).toUpperCase() + selectedPlan.tier.slice(1),
                  cycle:
                    selectedPlan.billingCycle === 'yearly'
                      ? t('public.auth.landingView.yearly')
                      : t('public.auth.landingView.monthly'),
                })}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#f7f8f8] leading-tight">
              {t('public.auth.landingView.panelTitle')}
            </h2>
            <p className="text-sm text-[#8a8f98] leading-relaxed">
              {t('public.auth.landingView.panelSubtitle')}
            </p>
          </div>

          {/* Primary 1-Tap Google Sign-In & Registration */}
          <div className="p-5 bg-[#111215] border border-white/[0.09] rounded-xl space-y-3.5">
            <GoogleSignInButton
              fullWidth
              disabled={busy}
              onClick={() => {
                setLocalError(null);
                setActiveAuthMethod('google');
                void onGoogleSignIn().finally(() => setActiveAuthMethod(null));
              }}
              label={
                activeAuthMethod === 'google' ||
                (isSigningIn && activeAuthMethod === null && !isSubmitting && !isStartingGuest)
                  ? t('public.auth.connectingGoogle')
                  : t('public.auth.continueGoogle')
              }
            />

            <p className="text-xs text-[#8a8f98] text-center leading-relaxed">
              {t('public.auth.landingView.googleCaption')}
            </p>

            {guestNotice && (
              <div
                role="status"
                data-testid="guest-session-notice"
                className="p-3 text-xs text-[#7dd3fc] bg-[#191a1f] border border-[#38bdf8]/45 rounded-md flex items-start gap-2 leading-relaxed"
              >
                <Clock className="w-4 h-4 text-[#38bdf8] shrink-0 mt-0.5" aria-hidden="true" />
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
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e7e9ee] rounded-md transition-colors"
                  >
                    <span>{t('public.auth.openGoogleNewTabNoPopup')}</span>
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
                    className="block font-semibold text-[#38bdf8] hover:text-[#7dd3fc] underline cursor-pointer disabled:opacity-50"
                  >
                    {t('public.auth.signInThisTab')}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 30-Minute Temporary Guest Test Mode */}
          <div className="p-4 bg-[#111215] border border-white/[0.09] rounded-xl space-y-2.5">
            <button
              type="button"
              data-testid="guest-login-btn"
              disabled={busy}
              onClick={() => {
                setLocalError(null);
                void onGuestSignIn();
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-between gap-2 px-4 py-2.5 text-sm font-semibold text-[#f7f8f8] bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-2">
                {isStartingGuest ? (
                  <Loader2 className="w-4 h-4 text-[#38bdf8] animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Clock className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isStartingGuest
                    ? t('public.auth.landingView.startingGuest')
                    : t('public.auth.landingView.continueGuest')}
                </span>
              </span>
              <ArrowRight className="w-4 h-4 text-[#8a8f98] shrink-0" aria-hidden="true" />
            </button>
            <p className="text-[11px] text-[#8a8f98] leading-relaxed">
              {t('public.auth.landingView.guestDesc')}
            </p>
          </div>

          {/* Optional Collapsible Email & Password Section */}
          <div className="border-t border-white/[0.09] pt-4">
            <button
              type="button"
              aria-expanded={showEmailAuth}
              onClick={() => {
                setShowEmailAuth((prev) => !prev);
                setLocalError(null);
                setResetNotice(null);
              }}
              className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2 text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] bg-[#111215] border border-white/[0.09] hover:border-white/[0.18] rounded-lg transition-colors cursor-pointer"
            >
              <span>{t('public.auth.landingView.useEmailPassword')}</span>
              {showEmailAuth ? (
                <ChevronUp className="w-4 h-4 text-[#8a8f98]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8a8f98]" />
              )}
            </button>

            {showEmailAuth && (
              <div className="mt-4 space-y-4 p-4 bg-[#111215] border border-white/[0.09] rounded-xl">
                {/* Mode Switcher */}
                <div
                  role="tablist"
                  aria-label={t('public.auth.landingView.emailAccessAria')}
                  className="grid grid-cols-2 p-1 bg-[#08090a] border border-white/[0.09] rounded-lg"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    onClick={() => switchMode('login')}
                    className={`min-h-[44px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-[#ffffff] text-[#08090a]'
                        : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                    }`}
                  >
                    {t('public.auth.landingView.logIn')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    onClick={() => switchMode('register')}
                    className={`min-h-[44px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      mode === 'register'
                        ? 'bg-[#ffffff] text-[#08090a]'
                        : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                    }`}
                  >
                    {t('public.auth.landingView.register')}
                  </button>
                </div>

                {/* Email & Password Form */}
                <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                  {mode === 'register' && !showReset && (
                    <div>
                      <label
                        htmlFor="auth-full-name"
                        className="block text-xs font-semibold text-[#d0d6e0] mb-1.5"
                      >
                        {t('public.auth.landingView.yourName')}
                      </label>
                      <input
                        id="auth-full-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={t('public.auth.namePlaceholder')}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/60 bg-[#191a1f] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#38bdf8]"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-semibold text-[#d0d6e0] mb-1.5"
                    >
                      {t('public.auth.emailLabel')}
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('public.auth.landingView.brandEmailPlaceholder')}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/60 bg-[#191a1f] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#38bdf8]"
                    />
                  </div>

                  {!showReset && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="auth-password"
                          className="block text-xs font-semibold text-[#d0d6e0]"
                        >
                          {t('public.auth.passwordLabel')}
                        </label>
                        {mode === 'login' && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowReset(true);
                              setLocalError(null);
                              setResetNotice(null);
                            }}
                            className="text-xs text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer"
                          >
                            {t('public.auth.forgotPassword')}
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
                            mode === 'register'
                              ? t('public.auth.passwordMinPlaceholder')
                              : t('public.auth.passwordEnterPlaceholder')
                          }
                          className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/60 bg-[#191a1f] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#38bdf8]"
                        />
                        <button
                          type="button"
                          aria-label={
                            showPassword
                              ? t('public.auth.hidePasswordAria')
                              : t('public.auth.showPasswordAria')
                          }
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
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
                        className="block text-xs font-semibold text-[#d0d6e0] mb-1.5"
                      >
                        {t('public.auth.confirmPasswordLabel')}
                      </label>
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t('public.auth.confirmPasswordPlaceholder')}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98]/60 bg-[#191a1f] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#38bdf8]"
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
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e7e9ee] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {showReset
                          ? t('public.auth.sendingReset')
                          : mode === 'register'
                            ? t('public.auth.creatingAccount')
                            : t('public.auth.signingIn')}
                      </>
                    ) : (
                      <>
                        {showReset
                          ? t('public.auth.sendResetEmail')
                          : mode === 'register'
                            ? t('public.auth.landingView.createEmailAccount')
                            : t('public.auth.landingView.logInEmail')}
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
                      className="w-full min-h-[44px] text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      {t('public.auth.landingView.backToLogIn')}
                    </button>
                  )}
                </form>
              </div>
            )}
          </div>

          <p className="text-xs text-[#8a8f98] text-center leading-relaxed pt-1">
            {t('public.auth.landingView.cloudSyncFooter')}
          </p>
        </div>
      </main>
    </div>
  );
};
