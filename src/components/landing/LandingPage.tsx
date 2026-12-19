import React, { useCallback, useEffect, useRef, useState } from 'react';
import { VideoRadarShowcase } from './VideoRadarShowcase';
import { CreatorDnaHelix } from './CreatorDnaHelix';
import { AuthModal, type AuthModalPlan, type EmailRegisterOutcome } from './AuthModal';

export type PricingTierKey = 'creator' | 'pro' | 'studio';
export type BillingCycle = 'monthly' | 'yearly';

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
}

interface PlanDefinition {
  key: PricingTierKey;
  name: string;
  tagline: string;
  originalMonthlyPrice: string;
  monthlyPrice: string;
  yearlyPrice: string;
  popular?: boolean;
  limits: string[];
}

const PLANS: Record<PricingTierKey, PlanDefinition> = {
  creator: {
    key: 'creator',
    name: 'Creator',
    tagline: 'For solo creators posting weekly',
    originalMonthlyPrice: '$14.29',
    monthlyPrice: '$9.99',
    yearlyPrice: '$7',
    limits: [
      '30 Video Analyses / mo',
      '25 AI Scripts & Carousels / mo',
      '150 AI Agent Messages / mo',
      '15 Tracked Channels',
      '1 Creator DNA Profile',
    ],
  },
  pro: {
    key: 'pro',
    name: 'Pro',
    tagline: 'For growing creators publishing consistently',
    originalMonthlyPrice: '$28.59',
    monthlyPrice: '$19.99',
    yearlyPrice: '$16.99',
    popular: true,
    limits: [
      '120 Video Analyses / mo',
      '100 AI Scripts & Carousels / mo',
      '600 AI Agent Messages / mo',
      '50 Tracked Channels',
      '3 Creator DNA Profiles',
    ],
  },
  studio: {
    key: 'studio',
    name: 'Studio',
    tagline: 'For daily creators & high-volume production',
    originalMonthlyPrice: '$71.49',
    monthlyPrice: '$49.99',
    yearlyPrice: '$39.99',
    limits: [
      '400 Video Analyses / mo',
      '350 AI Scripts & Carousels / mo',
      '2,000 AI Agent Messages / mo',
      '150 Tracked Channels',
      '10 Creator DNA Profiles',
    ],
  },
};

const PLAN_ORDER: PricingTierKey[] = ['creator', 'pro', 'studio'];

interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqEntry[] = [
  {
    id: 'creator-dna-vs-generic',
    question: 'What is Creator DNA, and how is it different from generic AI?',
    answer:
      'Creator DNA maps your natural voice, pacing, perspective, and signature vibe. Instead of generating generic templates, YouTuMax adapts proven short-form formats directly to your creative identity so every script sounds unmistakably like you.',
  },
  {
    id: 'full-feature-access',
    question: 'Do I really get every Pro Studio tool on every plan?',
    answer:
      'Yes. Creator, Pro, and Studio include full access to VideoRadar, Creator DNA, Connected AI Agent, Script Studio & Carousels, Local Video Editor with auto-cut & captions, 7-Day Weekly Autopilot Planner, Strategy Board, Sounds Library, and Tracked Channels. We never gate core tools behind higher tiers.',
  },
  {
    id: 'plan-differences',
    question: 'What is the difference between Creator, Pro, and Studio?',
    answer:
      'Every plan unlocks the complete YouTuMax Pro Studio workspace and starts with a 7-day free trial. The only difference is your monthly usage allowance—such as video analyses, AI scripts, AI Agent messages, tracked channels, and Creator DNA profiles.',
  },
  {
    id: 'cancellation-upgrades',
    question: 'Can I upgrade, downgrade, or cancel anytime?',
    answer:
      'Yes. You can switch tiers, adjust billing cycles, or cancel your subscription directly from your account settings at any time with zero lock-in.',
  },
  {
    id: 'who-it-is-for',
    question: 'Who is YouTuMax built for?',
    answer:
      'YouTuMax is built for solo creators, filmmakers, educators, and personal brands who are tired of juggling scattered tools and want one calm workspace to turn inspiration into a 7-day posting plan, shoot-ready scripts, and polished cuts.',
  },
];

const SCRIPT_BEATS = [
  { step: '01 HOOK', time: '0:00 – 0:03', barWidth: 'w-4/5' },
  { step: '02 STORY ARC', time: '0:03 – 0:38', barWidth: 'w-11/12' },
  { step: '03 PAYOFF', time: '0:38 – 0:45', barWidth: 'w-3/5' },
] as const;

function buildPlanModalPayload(tier: PricingTierKey, cycle: BillingCycle): AuthModalPlan {
  const plan = PLANS[tier];
  const price = cycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  return {
    tier,
    billingCycle: cycle,
    priceLabel: `${price}/mo`,
    trialLabel: '7-day free trial included',
  };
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
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('yearly');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>(FAQ_ITEMS[0].id);
  const [activeScriptBeatIdx, setActiveScriptBeatIdx] = useState(0);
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

  // Smooth scroll-reveal via IntersectionObserver (unobserve once visible, respect reduced motion)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const elements = Array.from(root.querySelectorAll<HTMLElement>('.ytm-reveal'));
    if (elements.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      elements.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Script Studio beat highlight loop
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveScriptBeatIdx((prev) => (prev + 1) % SCRIPT_BEATS.length);
    }, 2200);

    return () => window.clearInterval(timer);
  }, []);

  // Keep modal open if an external redirect sign-in error or guest expiration notice arrives
  useEffect(() => {
    if (!isAuthenticated && (authError || guestNotice)) {
      setAuthModalState((prev) => (prev.open ? prev : { ...prev, open: true }));
    }
  }, [isAuthenticated, authError, guestNotice]);

  // Close mobile nav drawer on Escape key and lock background body scroll while open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleCardMouseMove = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
  }, []);

  const handleOpenLogin = useCallback(() => {
    if (isAuthenticated && onEnterWorkspace) {
      onEnterWorkspace();
      return;
    }
    onClearAuthError?.();
    setAuthModalState({
      open: true,
      mode: 'signin',
      selectedPlan: null,
    });
  }, [isAuthenticated, onClearAuthError, onEnterWorkspace]);

  const handleSelectPlan = useCallback(
    (tier: PricingTierKey) => {
      const payload: SelectedPlanPayload = {
        tier,
        billingCycle,
      };
      try {
        window.sessionStorage.setItem('youtumax_selected_plan', JSON.stringify(payload));
      } catch {
        // ignore storage availability errors
      }
      if (isAuthenticated && onEnterWorkspace) {
        onEnterWorkspace();
        return;
      }
      onClearAuthError?.();
      setAuthModalState({
        open: true,
        mode: 'signup',
        selectedPlan: buildPlanModalPayload(tier, billingCycle),
      });
    },
    [billingCycle, isAuthenticated, onClearAuthError, onEnterWorkspace]
  );

  return (
    <div
      ref={rootRef}
      className="min-h-[100dvh] bg-[#0B0D10] text-[#F8FAFC] font-sans antialiased selection:bg-amber-500/25 selection:text-white"
    >
      {/* =========================================================
          1. TOP STICKY NAVIGATION
          ========================================================= */}
      <header
        className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#0B0D10]/95 backdrop-blur-md"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] sm:pl-[max(1.5rem,env(safe-area-inset-left,0px))] sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))] lg:pl-[max(2rem,env(safe-area-inset-left,0px))] lg:pr-[max(2rem,env(safe-area-inset-right,0px))]">
          {/* Logo Mark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              if (typeof window !== 'undefined') {
                if (window.location.hash) {
                  window.history.replaceState(
                    null,
                    '',
                    `${window.location.pathname}${window.location.search}`
                  );
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className="group flex min-h-[44px] shrink-0 items-center gap-2.5 focus:outline-none"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#111419] transition group-hover:border-amber-500/50 group-hover:shadow-[0_0_16px_-4px_rgba(245,158,11,0.5)]">
              <svg
                className="h-4 w-4 text-amber-500"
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
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-[#F8FAFC]">
              YouTuMax
            </span>
          </a>

          {/* Primary Nav */}
          <nav className="hidden items-center gap-7 text-sm text-[#A1A1AA] md:flex" aria-label="Primary">
            <a href="#features" className="transition hover:text-[#F8FAFC]">
              Features
            </a>
            <a href="#why-youtumax" className="transition hover:text-[#F8FAFC]">
              Why YouTuMax
            </a>
            <a href="#pricing" className="transition hover:text-[#F8FAFC]">
              Pricing
            </a>
            <a href="#faq" className="transition hover:text-[#F8FAFC]">
              FAQ
            </a>
          </nav>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {isAuthenticated && onEnterWorkspace ? (
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="hidden cursor-pointer whitespace-nowrap px-2.5 py-1.5 text-sm font-medium text-amber-400 transition hover:text-amber-300 sm:inline-block"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenLogin}
                className="hidden cursor-pointer whitespace-nowrap px-2.5 py-1.5 text-sm font-medium text-[#A1A1AA] transition hover:text-[#F8FAFC] sm:inline-block"
              >
                Log In
              </button>
            )}
            <button
              type="button"
              data-testid="landing-header-trial-cta"
              onClick={() => handleSelectPlan('pro')}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D10] shadow-[0_0_20px_-4px_rgba(245,158,11,0.55)] transition hover:bg-amber-400 active:scale-[0.98] sm:min-h-[38px]"
            >
              Start Free Trial
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close Menu' : 'Toggle Menu'}
              aria-expanded={mobileMenuOpen}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#111419] p-2 text-[#A1A1AA] transition hover:text-[#F8FAFC] md:hidden"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                {mobileMenuOpen ? (
                  <path d="M6 6l12 12M18 6L6 18" />
                ) : (
                  <path d="M4 7h16M4 12h16M4 17h16" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Safe-Area Mobile Drawer (outside header backdrop-blur so fixed positioning never clips) */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation menu"
          className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#0B0D10]/98 backdrop-blur-xl md:hidden"
        >
          <div>
            <div
              className="flex items-center justify-between border-b border-white/[0.08] pb-3"
              style={{
                paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
                paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
                paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
              }}
            >
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex min-h-[44px] shrink-0 items-center gap-2.5 focus:outline-none"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#111419]">
                  <svg
                    className="h-4 w-4 text-amber-500"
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
                <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-[#F8FAFC]">
                  YouTuMax
                </span>
              </a>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close Menu"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#111419] p-2 text-[#F8FAFC] transition hover:border-amber-500/40"
              >
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <nav
              aria-label="Mobile navigation"
              className="flex flex-col space-y-1 py-4 text-base text-[#D4D4D8]"
              style={{
                paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
                paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
              }}
            >
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-2 transition hover:bg-white/[0.04] hover:text-[#F8FAFC]"
              >
                Features
              </a>
              <a
                href="#why-youtumax"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-2 transition hover:bg-white/[0.04] hover:text-[#F8FAFC]"
              >
                Why YouTuMax
              </a>
              <a
                href="#pricing"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-2 transition hover:bg-white/[0.04] hover:text-[#F8FAFC]"
              >
                Pricing
              </a>
              <a
                href="#faq"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-2 transition hover:bg-white/[0.04] hover:text-[#F8FAFC]"
              >
                FAQ
              </a>
            </nav>
          </div>

          <div
            className="flex flex-col gap-3 border-t border-white/[0.08] pt-4"
            style={{
              paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
              paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
              paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
            }}
          >
            {isAuthenticated && onEnterWorkspace ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterWorkspace();
                }}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/12 px-4 text-sm font-semibold text-amber-400"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleOpenLogin();
                }}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-[#111419] px-4 text-sm font-medium text-[#F8FAFC]"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleSelectPlan('pro');
              }}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg bg-amber-500 px-4 text-sm font-semibold text-[#0B0D10] shadow-[0_0_20px_-4px_rgba(245,158,11,0.55)]"
            >
              Start 7-Day Free Trial
            </button>
          </div>
        </div>
      )}

      <main>
        {/* =========================================================
            2. HIGH-CONVERTING HERO WITH DIRECT FREE TRIAL SIGN-UP CTA
            ========================================================= */}
        <section className="relative overflow-hidden pt-16 pb-20 sm:pt-24 sm:pb-28">
          <div className="ytm-hero-tungsten pointer-events-none absolute inset-0 z-0" />
          <div className="ytm-landing-grid pointer-events-none absolute inset-0 z-0" />

          <div className="ytm-reveal is-visible relative z-10 mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
            <p className="mb-5 text-xs font-medium tracking-[0.14em] text-amber-400">
              Pro Creator Studio · 7-Day Free Trial Included
            </p>

            <h1 className="mx-auto max-w-3xl text-balance text-4xl font-semibold leading-[1.07] tracking-[-0.035em] text-[#F8FAFC] sm:text-5xl lg:text-6xl">
              Stop guessing what to film. Create content that sounds like you.
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#A1A1AA] sm:text-lg">
              Build a personalized 7-day posting plan in 60 seconds, discover breakout videos, draft voice-locked scripts, and cut finished reels in one workspace.
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
              <button
                type="button"
                data-testid="landing-hero-trial-cta"
                onClick={() => handleSelectPlan('pro')}
                className="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-lg bg-amber-500 px-7 py-3 text-sm font-semibold text-[#0B0D10] shadow-[0_0_28px_-6px_rgba(245,158,11,0.65)] transition hover:bg-amber-400 active:scale-[0.98] sm:w-auto"
              >
                Start 7-Day Free Trial
              </button>
              <a
                href="#features"
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg border border-white/[0.12] bg-[#111419]/90 px-6 py-3 text-sm font-medium text-[#F8FAFC] backdrop-blur-md transition hover:border-amber-500/40 hover:bg-[#171B22] sm:w-auto"
              >
                See What&apos;s Included
              </a>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-[#94A3B8]">
              <span>Personalized 7-day posting plan on signup</span>
              <span aria-hidden="true">·</span>
              <span>Full Pro Studio unlocked</span>
              <span aria-hidden="true">·</span>
              <span>Cancel anytime</span>
              {!isAuthenticated && onEnterGuestMode && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    data-testid="landing-hero-guest-preview-btn"
                    onClick={() => void onEnterGuestMode()}
                    className="cursor-pointer font-medium text-amber-400 underline underline-offset-4 transition hover:text-amber-300"
                  >
                    Try 30-min live sandbox
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* =========================================================
            3. ASYMMETRIC PLATFORM SUITE BENTO GRID (#features)
            ========================================================= */}
        <section id="features" className="scroll-mt-24 sm:scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="ytm-reveal max-w-2xl">
              <div className="font-mono text-[11px] font-medium tracking-[0.14em] text-amber-500">
                PRO CREATOR SUITE
              </div>
              <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-[#F8FAFC] sm:text-4xl">
                Every pro creator tool. One calm studio.
              </h2>
              <p className="mt-3 text-base text-[#A1A1AA]">
                Every engine connects together—so planning your week, spotting winning angles, writing scripts, and cutting your final reel happens in minutes.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-12 gap-6">
              {/* CARD 1 (12 COLS): VIDEORADAR */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 rounded-2xl p-6 sm:p-8"
              >
                <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                  <div className="max-w-2xl">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                        <svg
                          className="h-5 w-5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="9" />
                          <circle cx="12" cy="12" r="4" />
                          <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
                        </svg>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.12em] text-emerald-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                        LIVE ENGINE
                      </span>
                    </div>

                    <h3 className="mt-4 text-2xl font-semibold tracking-tight text-[#F8FAFC]">
                      VideoRadar
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA] sm:text-base">
                      Watch breakout short-form content surface in real time—filtered by niche, storytelling style, and outlier performance.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      OUTLIER DETECTION
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      STORYTELLING &amp; NICHES
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      LIVE SIGNAL
                    </span>
                  </div>
                </div>

                <VideoRadarShowcase />
              </article>

              {/* CARD 2 (7 COLS): CREATOR DNA */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 flex flex-col justify-between rounded-2xl p-6 sm:p-8 lg:col-span-7"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      aria-hidden="true"
                    >
                      <path d="M12 2v20M5 7c3.5 2 10.5 2 14 0M5 17c3.5-2 10.5-2 14 0" />
                      <circle cx="12" cy="12" r="2.5" />
                    </svg>
                  </div>

                  <h3 className="mt-4 text-xl font-semibold tracking-tight text-[#F8FAFC]">
                    Creator DNA
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
                    Your creative fingerprint—the unique mix of your voice, pacing, worldview, and visual taste that makes people recognize your videos instantly.
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      YOUR VOICE
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      YOUR PACING
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      YOUR WORLDVIEW
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      ZERO IMITATION
                    </span>
                  </div>
                </div>

                <CreatorDnaHelix />
              </article>

              {/* CARD 3 (5 COLS): CONNECTED AI AGENT */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 flex flex-col justify-between rounded-2xl p-6 sm:p-8 lg:col-span-5"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      aria-hidden="true"
                    >
                      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
                      <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
                    </svg>
                  </div>

                  <h3 className="mt-4 text-xl font-semibold tracking-tight text-[#F8FAFC]">
                    Connected AI Agent
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
                    Reference any winning Reel, saved note, or pillar—and brainstorm original angles tailored directly to your Creator DNA.
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      CONTEXT-AWARE
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      INSTANT IDEATION
                    </span>
                  </div>
                </div>

                <div
                  className="mt-6 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-4"
                  aria-hidden="true"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[10px] font-semibold text-amber-300">
                      @Saved Reel
                    </span>
                    <span className="rounded-lg border border-white/[0.15] bg-white/[0.05] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-[#F8FAFC]">
                      Creator DNA
                    </span>
                  </div>

                  <svg className="mx-auto my-1 h-16 w-full" viewBox="0 0 260 64" fill="none">
                    <path
                      d="M55 4 C55 34, 130 22, 130 58"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M205 4 C205 34, 130 22, 130 58"
                      stroke="rgba(255,255,255,0.1)"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M55 4 C55 34, 130 22, 130 58"
                      stroke="#F59E0B"
                      strokeWidth="1.8"
                      className="ytm-flow-dash"
                    />
                    <path
                      d="M205 4 C205 34, 130 22, 130 58"
                      stroke="#FBBF24"
                      strokeWidth="1.8"
                      className="ytm-flow-dash"
                    />
                  </svg>

                  <div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-amber-500/50 bg-amber-500/15 px-3.5 py-1 font-mono text-[10px] font-semibold text-amber-300 shadow-[0_0_20px_-4px_rgba(245,158,11,0.6)]">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-400" />
                    <span>AI AGENT CORE</span>
                  </div>

                  <div className="mx-auto my-2 h-4 w-px bg-gradient-to-b from-amber-500/70 to-emerald-500/70" />

                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-center">
                    <div className="font-mono text-[9.5px] font-semibold tracking-[0.08em] text-emerald-400">
                      ORIGINAL ANGLE GENERATED
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-[#F8FAFC]">
                      Built for Your Voice
                    </div>
                  </div>
                </div>
              </article>

              {/* CARD 4 (4 COLS): SCRIPT STUDIO & CAROUSELS */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 flex flex-col justify-between rounded-2xl p-6 md:col-span-6 lg:col-span-4"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      aria-hidden="true"
                    >
                      <path d="M5 6h14M5 12h10M5 18h12" />
                    </svg>
                  </div>

                  <h3 className="mt-4 text-lg font-semibold tracking-tight text-[#F8FAFC]">
                    Script Studio &amp; Carousels
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
                    Turn raw inspiration into structured, shoot-ready scripts and high-retention carousels in minutes.
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      HOOK-TO-CTA
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      SHOOT-READY
                    </span>
                  </div>
                </div>

                <div
                  className="mt-6 space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-3.5"
                  aria-hidden="true"
                >
                  {SCRIPT_BEATS.map((beat, idx) => {
                    const isActive = idx === activeScriptBeatIdx;
                    return (
                      <div
                        key={beat.step}
                        className={`rounded-lg border px-3 py-2 transition-all duration-300 ${
                          isActive
                            ? 'border-amber-500/50 bg-amber-500/[0.08] shadow-[0_0_20px_-8px_rgba(245,158,11,0.4)]'
                            : 'border-white/[0.07] bg-[#090A0D]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[9.5px]">
                          <span className="font-semibold text-amber-400">{beat.step}</span>
                          <span className="text-[#71717A]">{beat.time}</span>
                        </div>
                        <div
                          className={`mt-1.5 h-1.5 ${beat.barWidth} rounded-full ${
                            isActive ? 'bg-white/25' : 'bg-white/15'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </article>

              {/* CARD 5 (4 COLS): SOUNDS LIBRARY */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 flex flex-col justify-between rounded-2xl p-6 md:col-span-6 lg:col-span-4"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      aria-hidden="true"
                    >
                      <path d="M4 14v-4M8 17V7M12 20V4M16 15V9M20 13v-2" />
                    </svg>
                  </div>

                  <h3 className="mt-4 text-lg font-semibold tracking-tight text-[#F8FAFC]">
                    Sounds Library
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
                    Surface rising audio tied to high-performing content before the trend peaks in your feed.
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      RISING AUDIO
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      EARLY SIGNAL
                    </span>
                  </div>
                </div>

                <div
                  className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-4"
                  aria-hidden="true"
                >
                  <div className="flex h-16 items-end gap-1.5">
                    <span className="ytm-eq-bar h-7 w-1.5 rounded-full bg-amber-500/70 [animation-delay:0ms]" />
                    <span className="ytm-eq-bar h-12 w-1.5 rounded-full bg-amber-400 [animation-delay:150ms]" />
                    <span className="ytm-eq-bar h-9 w-1.5 rounded-full bg-amber-500/80 [animation-delay:300ms]" />
                    <span className="ytm-eq-bar h-14 w-1.5 rounded-full bg-amber-300 [animation-delay:450ms]" />
                    <span className="ytm-eq-bar h-10 w-1.5 rounded-full bg-amber-500 [animation-delay:600ms]" />
                    <span className="ytm-eq-bar h-16 w-1.5 rounded-full bg-amber-400 [animation-delay:200ms]" />
                    <span className="ytm-eq-bar h-8 w-1.5 rounded-full bg-amber-500/75 [animation-delay:500ms]" />
                    <span className="ytm-eq-bar h-12 w-1.5 rounded-full bg-amber-400 [animation-delay:350ms]" />
                  </div>
                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-right">
                    <div className="font-mono text-xs font-semibold text-emerald-400">+340%</div>
                    <div className="font-mono text-[9px] tracking-[0.1em] text-[#A1A1AA]">
                      VELOCITY
                    </div>
                  </div>
                </div>
              </article>

              {/* CARD 6 (4 COLS): TRACKED CHANNELS, VAULT & QUICK NOTES */}
              <article
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card col-span-12 flex flex-col justify-between rounded-2xl p-6 md:col-span-12 lg:col-span-4"
              >
                <div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                    <svg
                      className="h-5 w-5"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      aria-hidden="true"
                    >
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <path d="M3 10h18M9 10v10" />
                    </svg>
                  </div>

                  <h3 className="mt-4 text-lg font-semibold tracking-tight text-[#F8FAFC]">
                    Tracked Channels, Vault &amp; Quick Notes
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
                    Capture fleeting ideas, organize reference blueprints, and monitor niche benchmarks in one calm workspace.
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      ZERO SCATTER
                    </span>
                    <span className="ytm-cap-pill">
                      <span className="ytm-cap-dot" />
                      ONE WORKSPACE
                    </span>
                  </div>
                </div>

                <div
                  className="mt-6 space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-3.5"
                  aria-hidden="true"
                >
                  <div className="ytm-vault-float flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#111419] px-3 py-2 text-xs text-[#F8FAFC] [animation-delay:0ms]">
                    <span>Quick Note Captured</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  </div>
                  <div className="ytm-vault-float flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 [animation-delay:700ms]">
                    <span>Channel Benchmark</span>
                    <span className="font-mono text-[9.5px] text-amber-400">SYNCED</span>
                  </div>
                  <div className="ytm-vault-float flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#111419] px-3 py-2 text-xs text-[#F8FAFC] [animation-delay:1400ms]">
                    <span>Saved Blueprint</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* =========================================================
            4. WHY YOUTUMAX (#why-youtumax)
            ========================================================= */}
        <section id="why-youtumax" className="scroll-mt-24 sm:scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="ytm-reveal max-w-2xl">
              <div className="font-mono text-[11px] font-medium tracking-[0.14em] text-amber-500">
                WHY YOUTUMAX
              </div>
              <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-[#F8FAFC] sm:text-4xl">
                Built for clarity, not chaos.
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Old Way */}
              <div
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card rounded-2xl p-7"
              >
                <div className="font-mono text-[11px] font-medium tracking-[0.12em] text-[#71717A]">
                  SCATTERED TOOLS + GENERIC AI
                </div>
                <h3 className="mt-2 text-xl font-semibold text-[#D4D4D8]">
                  Disconnected &amp; Generic
                </h3>
                <ul className="mt-6 space-y-3.5 text-sm text-[#A1A1AA]">
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-[#71717A]">✕</span>
                    <span>Five separate subscriptions and tabs just to plan one video.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-[#71717A]">✕</span>
                    <span>Copycat AI scripts that strip away your natural voice.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-[#71717A]">✕</span>
                    <span>Saved Reels, audio links, and notes lost across random folders.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-[#71717A]">✕</span>
                    <span>Best features locked behind expensive enterprise tiers.</span>
                  </li>
                </ul>
              </div>

              {/* YouTuMax Way */}
              <div
                onMouseMove={handleCardMouseMove}
                className="ytm-reveal ytm-spotlight-card ytm-spotlight-card-featured rounded-2xl p-7"
              >
                <div className="font-mono text-[11px] font-medium tracking-[0.12em] text-amber-400">
                  YOUTUMAX
                </div>
                <h3 className="mt-2 text-xl font-semibold text-[#F8FAFC]">
                  Unified &amp; Unmistakably Yours
                </h3>
                <ul className="mt-6 space-y-3.5 text-sm text-[#F8FAFC]">
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-amber-400">✓</span>
                    <span>One connected workspace linking live discovery, notes, audio, and scripts.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-amber-400">✓</span>
                    <span>Voice-locked output shaped around your Creator DNA—never generic templates.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-amber-400">✓</span>
                    <span>Pin any breakout Reel straight into your AI Agent in one click.</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-amber-400">✓</span>
                    <span>Zero feature gating—every Pro Studio tool, Video Editor &amp; 7-Day Planner included on every plan.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================
            5. USAGE-BASED PRICING (#pricing)
            ========================================================= */}
        <section id="pricing" className="scroll-mt-24 sm:scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-28">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="ytm-reveal mx-auto max-w-2xl text-center">
              <div className="font-mono text-[11px] font-medium tracking-[0.14em] text-amber-500">
                PRICING
              </div>
              <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-[#F8FAFC] sm:text-4xl">
                Every Pro Studio tool included. Choose your pace.
              </h2>
              <p className="mt-3 text-base text-[#A1A1AA]">
                Start with a 7-day free trial. Every tier unlocks VideoRadar, Script Studio, Video Editor, and 7-Day Planner—only monthly volume scales.
              </p>

              {/* Monthly / Yearly Toggle */}
              <div className="mt-8 inline-flex items-center rounded-full border border-white/[0.1] bg-[#111419] p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`cursor-pointer rounded-full px-5 py-2 transition ${
                    billingCycle === 'monthly'
                      ? 'bg-[#1D222B] text-[#F8FAFC] shadow-sm'
                      : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('yearly')}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-5 py-2 transition ${
                    billingCycle === 'yearly'
                      ? 'bg-[#1D222B] text-[#F8FAFC] shadow-sm'
                      : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                  }`}
                >
                  <span>Yearly</span>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-amber-400">
                    BEST VALUE
                  </span>
                </button>
              </div>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {PLAN_ORDER.map((key) => {
                const plan = PLANS[key];
                const activePrice =
                  billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;

                return (
                  <div
                    key={plan.key}
                    onMouseMove={handleCardMouseMove}
                    className={`ytm-reveal ytm-spotlight-card flex flex-col justify-between rounded-2xl p-7 ${
                      plan.popular
                        ? 'ytm-spotlight-card-featured border-t-2 border-t-amber-500'
                        : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-semibold text-[#F8FAFC]">{plan.name}</h3>
                        {plan.popular && (
                          <span className="rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.1em] text-amber-400">
                            MOST POPULAR
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-[#A1A1AA]">{plan.tagline}</p>

                      <div className="mt-6 flex items-baseline gap-2.5">
                        <span className="font-mono text-base text-[#71717A] line-through">
                          {plan.originalMonthlyPrice}
                        </span>
                        <span className="text-4xl font-semibold tracking-tight text-[#F8FAFC]">
                          {activePrice}
                        </span>
                        <span className="font-mono text-xs text-[#71717A]">/mo</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-[#71717A]">
                        {billingCycle === 'yearly' ? 'billed yearly' : 'billed monthly'}
                      </div>

                      <div className="mt-6 text-xs font-medium text-emerald-400">
                        7-day free trial · All Pro Studio tools included
                      </div>

                      <ul
                        className={`mt-6 space-y-3 border-t border-white/[0.08] pt-6 text-sm ${
                          plan.popular ? 'text-[#F8FAFC]' : 'text-[#D4D4D8]'
                        }`}
                      >
                        {plan.limits.map((limit) => (
                          <li key={limit} className="flex items-center gap-2.5">
                            <span className={plan.popular ? 'text-amber-400' : 'text-amber-500'}>
                              ✓
                            </span>
                            <span>{limit}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectPlan(plan.key)}
                      className={
                        plan.popular
                          ? 'mt-8 min-h-[44px] w-full cursor-pointer rounded-lg bg-amber-500 py-3 text-sm font-semibold text-[#0B0D10] shadow-[0_0_24px_-6px_rgba(245,158,11,0.65)] transition hover:bg-amber-400 active:scale-[0.98]'
                          : 'mt-8 min-h-[44px] w-full cursor-pointer rounded-lg border border-white/[0.14] bg-[#0B0D10] py-3 text-sm font-medium text-[#F8FAFC] transition hover:border-amber-500/50 hover:bg-[#161A22] active:scale-[0.98]'
                      }
                    >
                      Start 7-Day Free Trial
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* =========================================================
            6. FAQ ACCORDION (#faq)
            ========================================================= */}
        <section id="faq" className="scroll-mt-24 sm:scroll-mt-16 border-t border-white/[0.08] py-20 sm:py-24">
          <div className="ytm-reveal mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <div className="font-mono text-[11px] font-medium tracking-[0.14em] text-amber-500">
                FAQ
              </div>
              <h2 className="mt-2.5 text-3xl font-semibold tracking-[-0.03em] text-[#F8FAFC]">
                Common questions
              </h2>
            </div>

            <div className="mt-10 divide-y divide-white/[0.08] border-y border-white/[0.08]">
              {FAQ_ITEMS.map((item) => {
                const isOpen = openFaqId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`ytm-faq-item ${isOpen ? 'is-open' : ''}`}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left focus:outline-none"
                    >
                      <span className="text-sm font-medium text-[#F8FAFC] sm:text-base">
                        {item.question}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-base ${
                          isOpen ? 'text-amber-500' : 'text-[#71717A]'
                        }`}
                      >
                        {isOpen ? '−' : '+'}
                      </span>
                    </button>
                    <div className="ytm-faq-body">
                      <div className="overflow-hidden">
                        <p className="pb-5 text-sm leading-relaxed text-[#A1A1AA]">
                          {item.answer}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* =========================================================
            FINAL CTA BANNER
            ========================================================= */}
        <section className="border-t border-white/[0.08] py-16 sm:py-20">
          <div className="ytm-reveal mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
            <div
              onMouseMove={handleCardMouseMove}
              className="ytm-spotlight-card flex flex-col items-center justify-between gap-6 rounded-2xl px-6 py-10 text-center sm:flex-row sm:px-10 sm:text-left"
            >
              <div>
                <h2 className="text-2xl font-semibold tracking-[-0.025em] text-[#F8FAFC]">
                  Ready to build your 7-day posting plan?
                </h2>
                <p className="mt-1 text-sm text-[#A1A1AA]">
                  Start your 7-day free trial and unlock the full Pro Creator Studio immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPlan('pro')}
                className="min-h-[44px] shrink-0 cursor-pointer rounded-lg bg-amber-500 px-6 py-3 text-sm font-semibold text-[#0B0D10] shadow-[0_0_24px_-6px_rgba(245,158,11,0.65)] transition hover:bg-amber-400 active:scale-[0.98]"
              >
                Start 7-Day Free Trial
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* =========================================================
          MINIMAL FOOTER
          ========================================================= */}
      <footer className="border-t border-white/[0.08] py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <svg
              className="h-4 w-4 text-amber-500"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 8V5a1 1 0 0 1 1-1h3M20 8V5a1 1 0 0 0-1-1h-3M4 16v3a1 1 0 0 0 1 1h3M20 16v3a1 1 0 0 1-1 1h-3" />
              <circle cx="12" cy="12" r="2.2" fill="#F59E0B" stroke="none" />
            </svg>
            <span className="text-sm font-semibold text-[#F8FAFC]">YouTuMax</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-[#A1A1AA]">
            <a href="#features" className="transition hover:text-[#F8FAFC]">
              Features
            </a>
            <a href="#why-youtumax" className="transition hover:text-[#F8FAFC]">
              Why YouTuMax
            </a>
            <a href="#pricing" className="transition hover:text-[#F8FAFC]">
              Pricing
            </a>
            <a href="#faq" className="transition hover:text-[#F8FAFC]">
              FAQ
            </a>
            {isAuthenticated && onEnterWorkspace ? (
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="cursor-pointer text-amber-400 transition hover:text-amber-300"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenLogin}
                className="cursor-pointer transition hover:text-[#F8FAFC]"
              >
                Log In
              </button>
            )}
          </div>

          <div className="font-mono text-xs text-[#71717A]">© 2026 YouTuMax</div>
        </div>
      </footer>

      {/* =========================================================
          7. IN-PAGE DARK-ROOM AUTH MODAL
          ========================================================= */}
      {!isAuthenticated && (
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
          onClose={() => {
            onClearAuthError?.();
            setAuthModalState((prev) => ({ ...prev, open: false }));
          }}
          onClearError={onClearAuthError}
          onGoogleSignIn={async () => {
            await onGoogleSignIn?.();
          }}
          onGoogleSignInRedirect={async () => {
            await onGoogleSignInRedirect?.();
          }}
          onEmailSignIn={async (email, password) => {
            await onEmailSignIn?.(email, password);
          }}
          onEmailRegister={async (name, email, password) => {
            return await onEmailRegister?.(name, email, password);
          }}
          onResetPassword={async (email) => {
            await onResetPassword?.(email);
          }}
          onEnterGuestMode={
            onEnterGuestMode
              ? async () => {
                  setAuthModalState((prev) => ({ ...prev, open: false }));
                  await onEnterGuestMode();
                }
              : undefined
          }
          onAuthSuccess={() => {
            setAuthModalState((prev) => ({ ...prev, open: false }));
            onAuthSuccess?.();
          }}
        />
      )}
    </div>
  );
};
