import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { AuthModalPlan, EmailRegisterOutcome } from './AuthModal';
import { HeroFormatPreview } from './HeroFormatPreview';
import { ChatGptVsDnaDiff } from './ChatGptVsDnaDiff';
import { CreditOutputCalculator } from './CreditOutputCalculator';
import {
  LANDING_FAQ_ITEMS,
  PRODUCTION_SHELVES_SHOWCASE,
} from '../../utils/landingProofData';
import type { StudioShelfId } from '../../utils/scriptStudioUtils';
import {
  PUBLIC_ANTI_ANXIETY_GUARANTEES,
  PUBLIC_CREDIT_RECEIPT,
  PUBLIC_FREE_STARTER_CREDITS,
  PUBLIC_PLANS,
  PUBLIC_PLAN_ORDER,
  PUBLIC_TOPUP_PACKS,
  formatEurCents,
  getPublicPlanDisplayPrice,
  type PublicBillingCycle,
  type PublicPlanTier,
} from '../../utils/publicPricingCatalog';
import { LEGAL_ENTITY } from '../../config/legalEntity';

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
  onNavigatePath?: (path: string) => void;
}

function normalizePublicTier(tier: PricingTierKey): PublicPlanTier {
  if (tier === 'creator') return 'starter';
  if (tier === 'free' || tier === 'starter' || tier === 'pro' || tier === 'studio') {
    return tier;
  }
  return 'free';
}

function buildPlanModalPayload(tier: PricingTierKey, cycle: BillingCycle): AuthModalPlan {
  const normalized = normalizePublicTier(tier);
  const display = getPublicPlanDisplayPrice(normalized, cycle);
  return {
    tier: normalized,
    billingCycle: cycle,
    priceLabel:
      normalized === 'free' ? '€0 forever' : `${display.primaryPrice}${display.periodSuffix}`,
    trialLabel: `${PUBLIC_FREE_STARTER_CREDITS} free starter credits included`,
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
  onNavigatePath,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('yearly');
  const [mobilePlanTier, setMobilePlanTier] = useState<PublicPlanTier>('pro');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeShelfId, setActiveShelfId] = useState<StudioShelfId>('shot_lists');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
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

  const handlePublicLinkClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
      if (!onNavigatePath) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      onNavigatePath(path);
    },
    [onNavigatePath]
  );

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

  const handleOpenLogin = useCallback(() => {
    setMobileMenuOpen(false);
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
      setMobileMenuOpen(false);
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

  const handleCloseAuth = useCallback(() => {
    onClearAuthError?.();
    setAuthModalState((prev) => ({ ...prev, open: false }));
  }, [onClearAuthError]);

  const activeShelf =
    PRODUCTION_SHELVES_SHOWCASE.find((item) => item.shelfId === activeShelfId) ??
    PRODUCTION_SHELVES_SHOWCASE[0];

  return (
    <div className="min-h-screen bg-[#090B0E] text-zinc-100 antialiased selection:bg-[#F59E0B]/30 selection:text-white overflow-x-clip">
      {/* [0] Minimal Sticky Header (~60px) */}
      <header className="sticky top-0 z-40 h-[60px] border-b border-white/[0.08] bg-[#090B0E]/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Brand */}
          <a
            href="#top"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-white shrink-0"
            aria-label="YouTuMax home"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#F59E0B] text-[#090B0E] font-extrabold text-xs tracking-tight">
              YM
            </span>
            <span className="text-[15px] font-extrabold tracking-tight text-white">YouTuMax</span>
          </a>

          {/* Zone 2: 3 Desktop Links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            <a
              href="#how-it-works"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              How It Works
            </a>
            <a
              href="#formats"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              11 Formats
            </a>
            <a
              href="#pricing"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap"
            >
              Pricing
            </a>
          </nav>

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenLogin}
              className="hidden sm:inline-flex min-h-[44px] items-center justify-center rounded-lg px-3.5 text-sm font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
            >
              {isAuthenticated ? 'Open Studio' : 'Log In'}
            </button>

            <button
              type="button"
              onClick={() => handleSelectPlan('free')}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#F59E0B] px-3.5 sm:px-4 text-xs sm:text-sm font-bold text-[#090B0E] hover:bg-[#D97706] transition-colors whitespace-nowrap"
            >
              <span className="sm:hidden">Start Free</span>
              <span className="hidden sm:inline">Start Free (30 cr)</span>
            </button>

            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex md:hidden h-11 w-11 items-center justify-center rounded-lg border border-white/[0.1] bg-[#11151B] text-zinc-200 hover:text-white"
            >
              {mobileMenuOpen ? (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                </svg>
              ) : (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-[#090B0E]/95 backdrop-blur-md flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div className="flex h-[60px] items-center justify-between px-4 border-b border-white/[0.08]">
            <span className="text-[15px] font-extrabold tracking-tight text-white">YouTuMax</span>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/[0.1] bg-[#11151B] text-zinc-200"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <nav className="flex flex-col p-4 gap-2">
            {[
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#formats', label: '11 Formats' },
              { href: '#pricing', label: 'Pricing' },
              { href: '#faq', label: 'FAQ' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[48px] items-center rounded-lg border border-white/[0.08] bg-[#11151B] px-4 text-base font-semibold text-zinc-100"
              >
                {item.label}
              </a>
            ))}
            <button
              type="button"
              onClick={handleOpenLogin}
              className="mt-2 flex min-h-[48px] items-center justify-center rounded-lg border border-white/[0.12] bg-[#161B23] px-4 text-sm font-semibold text-zinc-100"
            >
              {isAuthenticated ? 'Open Studio' : 'Log In'}
            </button>
            <button
              type="button"
              onClick={() => handleSelectPlan('free')}
              className="flex min-h-[48px] items-center justify-center rounded-lg bg-[#F59E0B] px-4 text-sm font-bold text-[#090B0E]"
            >
              Adapt 6 Reels Free (30 Credits)
            </button>
          </nav>
        </div>
      )}

      <main id="top">
        {/* [1] Asymmetric 2-Column Hero */}
        <section className="border-b border-white/[0.08] pt-3.5 pb-5 sm:pt-7 sm:pb-10 lg:pt-9 lg:pb-11">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-[1.03fr_0.97fr] gap-5 lg:gap-8 items-start">
              {/* Left Column: Angle A Headline & Primary CTA */}
              <div className="lg:pt-3">
                <p
                  data-testid="hero-eyebrow"
                  className="font-['Barlow_Condensed',sans-serif] text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B] whitespace-nowrap"
                >
                  SHORT-FORM PRODUCTION STUDIO · 11 FORMATS
                </p>

                <h1 className="mt-2 text-[28px] leading-[1.08] sm:text-4xl lg:text-[46px] lg:leading-[1.06] font-extrabold tracking-[-0.025em] text-white">
                  Turn any viral Reel into your next shoot — without sounding like ChatGPT.
                </h1>

                <p className="mt-2.5 sm:mt-3.5 text-[14px] sm:text-[15.5px] leading-snug sm:leading-relaxed text-zinc-400 max-w-[540px]">
                  Spot outlier Reels in VideoRadar, adapt them in 1 line across all 11 video
                  formats with your Creator DNA, and shoot from one matte studio — then cut locally
                  for 0 credits.
                </p>

                <div className="mt-4 sm:mt-5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                  <button
                    type="button"
                    data-testid="hero-primary-cta"
                    onClick={() => handleSelectPlan('free')}
                    className="inline-flex min-h-[48px] items-center justify-center rounded-lg bg-[#F59E0B] px-5 py-3 text-sm sm:text-[15px] font-bold text-[#090B0E] hover:bg-[#D97706] transition-colors"
                  >
                    Adapt 6 Reels Free (30 Credits)
                  </button>

                  <a
                    href="#how-it-works"
                    className="inline-flex min-h-[44px] items-center text-sm font-medium text-zinc-300 hover:text-white transition-colors"
                  >
                    See how 3-click Express Adapt works ↓
                  </a>
                </div>

                <p className="mt-1.5 sm:mt-3 font-mono text-[11px] text-zinc-500">
                  30 starter credits included · No credit card · Local Video Editor is 0 cr forever
                </p>
              </div>

              {/* Right Column (Desktop) / Immediately Below CTA (Mobile): Live 4-Format Deliverable Preview */}
              <div className="min-w-0">
                <HeroFormatPreview />
              </div>
            </div>
          </div>
        </section>

        {/* [2] Enemy Contrast: ChatGPT vs YouTuMax Creator DNA */}
        <section id="why-youtumax" className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="max-w-2xl mb-3 sm:mb-4">
              <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                CREATOR DNA + CRITIC GATE
              </p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white">
                Why creators drop ChatGPT after one draft.
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-zinc-400">
                Raw LLM prompts invent filler hooks and ignore how you actually film. YouTuMax
                enforces your banned words, camera gear, and real proof before anything hits your
                teleprompter or shot list.
              </p>
            </div>

            <ChatGptVsDnaDiff />
          </div>
        </section>

        {/* [3] 3-Click Multimodal Workflow */}
        <section id="how-it-works" className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="max-w-2xl mb-3 sm:mb-4">
              <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                3-CLICK WORKFLOW
              </p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white">
                Viral outlier to shoot-ready plan in 3 clicks (~25s).
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-3">
              {/* Step 01 */}
              <article className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5 sm:p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                      01 · VIDEORADAR
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">Cached 0 cr</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">
                    Spot Outliers in VideoRadar
                  </h3>
                  <p className="mt-1 text-xs sm:text-[13px] leading-snug sm:leading-relaxed text-zinc-400">
                    Filter winning Reels by format and outlier multiple. Inspect real framing and
                    pacing before writing a single word.
                  </p>
                </div>

                <div className="mt-2.5 sm:mt-4 rounded-lg border border-white/[0.07] bg-[#161B23] p-2.5 sm:p-3 font-mono text-[11px]">
                  <div className="flex items-center justify-between text-zinc-300">
                    <span>Cinematic B-Roll</span>
                    <span className="text-[#34D399]">3.8x median</span>
                  </div>
                  <div className="mt-1.5 text-zinc-100 font-sans text-xs font-semibold">
                    &ldquo;Low-key desk lighting on a €18 lamp&rdquo;
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10.5px] text-zinc-400">
                    <span>412K views · 29s</span>
                    <span className="text-[#F59E0B]">Deep Breakdown 2 cr</span>
                  </div>
                </div>
              </article>

              {/* Step 02 */}
              <article className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5 sm:p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                      02 · EXPRESS ADAPT
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">5 cr · 3 cr offset</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">
                    Express Adapt in 1 Line (5 cr)
                  </h3>
                  <p className="mt-1 text-xs sm:text-[13px] leading-snug sm:leading-relaxed text-zinc-400">
                    Type one sentence about your own angle. Opening the modal costs 0 cr; generating
                    automatically drops to 3 cr if you already ran a breakdown.
                  </p>
                </div>

                <div className="mt-2.5 sm:mt-4 rounded-lg border border-white/[0.07] bg-[#161B23] p-2.5 sm:p-3 font-mono text-[11px]">
                  <div className="text-[10.5px] text-zinc-400">Your 1-line premise</div>
                  <div className="mt-1 rounded border border-white/[0.08] bg-[#0D1015] px-2.5 py-1.5 font-sans text-xs text-zinc-100">
                    Why 90% of night reels look muddy on set
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-400">Creator DNA: Locked</span>
                    <span className="text-[#34D399]">Auto-Refund Shield</span>
                  </div>
                </div>
              </article>

              {/* Step 03 */}
              <article className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5 sm:p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                      03 · PRODUCTION STUDIO
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">4 Shelves</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">
                    Shoot Inside Production Studio
                  </h3>
                  <p className="mt-1 text-xs sm:text-[13px] leading-snug sm:leading-relaxed text-zinc-400">
                    Your deliverable routes to the exact shelf for its format — with teleprompter,
                    on-set checklists, VO booth, or batch-shoot role cards ready to film.
                  </p>
                </div>

                <div className="mt-2.5 sm:mt-4 rounded-lg border border-white/[0.07] bg-[#161B23] p-2.5 sm:p-3 font-mono text-[11px]">
                  <div className="flex items-center justify-between text-zinc-300">
                    <span>Shot List | On-Set | Cue Sheet</span>
                    <span className="text-[#34D399]">91/100</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10.5px] text-zinc-400">
                    <span>3 shots queued · 28mm + lamp</span>
                    <span className="text-[#F59E0B]">Open Editor (0 cr)</span>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* [4] All 11 Video Formats & 4 Production Shelves */}
        <section id="formats" className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3 mb-4">
              <div className="max-w-2xl">
                <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  4 PRODUCTION SHELVES · ALL 11 FORMATS
                </p>
                <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white">
                  Not every winning Reel is a talking head.
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-zinc-400">
                  Production Studio adapts its canvas tabs, shot checklists, and audio cues
                  automatically for every one of the 11 canonical short-form formats.
                </p>
              </div>

              {/* 4-Shelf Interactive Selector */}
              <div
                role="tablist"
                aria-label="Inspect 4 Production Studio shelves"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 shrink-0"
              >
                {PRODUCTION_SHELVES_SHOWCASE.map((shelf) => {
                  const active = shelf.shelfId === activeShelf.shelfId;
                  return (
                    <button
                      key={shelf.shelfId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`shelf-tab-${shelf.shelfId}`}
                      onClick={() => setActiveShelfId(shelf.shelfId)}
                      className={`min-h-[44px] rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#F59E0B] bg-[#F59E0B] text-[#090B0E]'
                          : 'border-white/[0.08] bg-[#11151B] text-zinc-300 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      {shelf.label} ({shelf.formats.length})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Shelf Spotlight Card */}
            <div
              data-testid="active-shelf-panel"
              className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5 sm:p-4 grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-4 items-start"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base sm:text-lg font-bold text-white">
                    {activeShelf.label} Shelf
                  </h3>
                  <span className="font-mono text-xs text-[#F59E0B]">
                    {activeShelf.tabs.join(' | ')}
                  </span>
                </div>
                <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-zinc-300">
                  {activeShelf.summary}
                </p>
                <p className="mt-2 font-mono text-[11.5px] text-[#34D399]">
                  Signature: {activeShelf.signatureFeature}
                </p>

                <div className="mt-3 pt-2.5 border-t border-white/[0.07]">
                  <div className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1.5">
                    FORMATS ROUTED TO THIS SHELF ({activeShelf.formats.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeShelf.formats.map((fmt) => (
                      <span
                        key={fmt.id}
                        className="rounded-md border border-white/[0.1] bg-[#161B23] px-2 py-0.5 font-mono text-[11.5px] text-zinc-200"
                      >
                        {fmt.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#161B23] p-3 sm:p-3.5">
                <div className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  {activeShelf.deliverablePreviewTitle}
                </div>
                <div className="mt-2 space-y-1.5">
                  {activeShelf.deliverableLines.map((line) => (
                    <div
                      key={line}
                      className="rounded border border-white/[0.06] bg-[#0D1015] px-2.5 py-1.5 font-mono text-[11px] leading-snug text-zinc-200"
                    >
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Compact 11-Format Roster across all 4 Shelves (Desktop & Tablet) */}
            <div className="hidden sm:grid mt-3 grid-cols-2 lg:grid-cols-4 gap-2.5">
              {PRODUCTION_SHELVES_SHOWCASE.map((shelf) => {
                const isSelected = shelf.shelfId === activeShelf.shelfId;
                return (
                  <button
                    key={shelf.shelfId}
                    type="button"
                    onClick={() => setActiveShelfId(shelf.shelfId)}
                    className={`min-h-[44px] text-left rounded-lg border p-2.5 transition-colors ${
                      isSelected
                        ? 'border-[#F59E0B]/45 bg-[#161B23]'
                        : 'border-white/[0.07] bg-[#11151B] hover:border-white/[0.15]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{shelf.label}</span>
                      <span className="font-mono text-[10.5px] text-zinc-400">
                        {shelf.formats.length} {shelf.formats.length === 1 ? 'format' : 'formats'}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[10.5px] leading-snug text-zinc-400">
                      {shelf.formats.map((f) => f.label).join(' · ')}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* [5] Included Free Forever: Local Video Editor (0 cr) */}
        <section className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-6 items-center">
              <div>
                <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#34D399]">
                  INCLUDED FREE FOREVER · 0 CREDITS
                </p>
                <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white">
                  Cut and export in the same tab — 0 credits, forever.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                  Once you finish filming your script or shot list, drop clips straight into the
                  built-in browser editor. Rendering stays local on your machine, so it never burns
                  a single credit.
                </p>

                <ul className="mt-3 sm:mt-4 space-y-1.5 sm:space-y-2 text-xs sm:text-sm text-zinc-300">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 font-mono text-[#34D399]">✓</span>
                    <span>WebCodecs local MP4 export — zero cloud queue and zero watermark.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 font-mono text-[#34D399]">✓</span>
                    <span>Word-timed animated captions, zoom keyframes, and SFX layer tracks.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 font-mono text-[#34D399]">✓</span>
                    <span>Unlimited on Free, Starter, Pro, and Studio — always 0 cr.</span>
                  </li>
                </ul>
              </div>

              {/* Clean Matte Studio Timeline Visual */}
              <div className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161B23] px-4 py-2.5 font-mono text-[11px]">
                  <span className="text-zinc-200 font-semibold">
                    night_reel_cut_v1.mp4 · 1080×1920 · 30fps
                  </span>
                  <span className="rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5 text-[#34D399]">
                    Local MP4 Export · 0 cr
                  </span>
                </div>

                <div className="p-4 space-y-2.5 font-mono text-[11px]">
                  {/* Timecode Ruler */}
                  <div className="flex items-center justify-between text-[10px] text-zinc-500 px-1">
                    <span>00:00</span>
                    <span>00:08</span>
                    <span className="text-[#F59E0B]">00:14 ▲ Zoom 112%</span>
                    <span>00:22</span>
                    <span>00:28</span>
                  </div>

                  {/* Video Track */}
                  <div className="grid grid-cols-[64px_1fr] gap-2 items-center">
                    <span className="text-[10.5px] text-zinc-400">V1 CUTS</span>
                    <div className="grid grid-cols-12 gap-1.5">
                      <div className="col-span-4 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-2 py-2 text-zinc-100 truncate">
                        Shot 01 · Desk
                      </div>
                      <div className="col-span-4 rounded border border-white/[0.12] bg-[#161B23] px-2 py-2 text-zinc-200 truncate">
                        Shot 02 · ND Ring
                      </div>
                      <div className="col-span-4 rounded border border-white/[0.12] bg-[#161B23] px-2 py-2 text-zinc-200 truncate">
                        Shot 03 · Monitor
                      </div>
                    </div>
                  </div>

                  {/* Captions Track */}
                  <div className="grid grid-cols-[64px_1fr] gap-2 items-center">
                    <span className="text-[10.5px] text-zinc-400">T1 CAPS</span>
                    <div className="grid grid-cols-12 gap-1.5">
                      <div className="col-span-5 rounded border border-white/[0.1] bg-[#0D1015] px-2 py-1.5 text-zinc-300 truncate">
                        &ldquo;Kill the ceiling bulb&rdquo;
                      </div>
                      <div className="col-span-7 rounded border border-[#F59E0B]/30 bg-[#0D1015] px-2 py-1.5 text-[#FDE68A] truncate">
                        &ldquo;Leave one 2700K desk lamp 45° off cheek&rdquo;
                      </div>
                    </div>
                  </div>

                  {/* SFX Track */}
                  <div className="grid grid-cols-[64px_1fr] gap-2 items-center">
                    <span className="text-[10.5px] text-zinc-400">A2 SFX</span>
                    <div className="grid grid-cols-12 gap-1.5">
                      <div className="col-span-3 rounded border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-1.5 text-[#34D399] truncate">
                        Lamp Click
                      </div>
                      <div className="col-span-4 col-start-5 rounded border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-1.5 text-[#34D399] truncate">
                        Sub-Bass Hit
                      </div>
                      <div className="col-span-3 col-start-10 rounded border border-white/[0.08] bg-[#0D1015] px-2 py-1.5 text-zinc-400 truncate">
                        Room Tone
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* [6] Transparent EUR Pricing & Credit Calculator */}
        <section id="pricing" className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-3.5 sm:mb-4">
              <div>
                <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  TRANSPARENT EUR PRICING
                </p>
                <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white">
                  Pay only for the AI runs you trigger.
                </h2>
              </div>

              {/* Billing Cycle Toggle */}
              <div
                role="group"
                aria-label="Billing interval"
                className="inline-grid grid-cols-2 rounded-lg border border-white/[0.1] bg-[#11151B] p-1 self-start sm:self-auto"
              >
                <button
                  type="button"
                  data-testid="billing-toggle-monthly"
                  aria-pressed={billingCycle === 'monthly'}
                  onClick={() => setBillingCycle('monthly')}
                  className={`min-h-[44px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    billingCycle === 'monthly'
                      ? 'bg-[#161B23] text-white border border-white/[0.12]'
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
                  className={`min-h-[44px] rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    billingCycle === 'yearly'
                      ? 'bg-[#F59E0B] text-[#090B0E]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Yearly (Save up to 20%)
                </button>
              </div>
            </div>

            {/* Interactive Credit-to-Output Calculator */}
            <CreditOutputCalculator onSelectRecommendedPlan={handleSelectPlan} />

            {/* Mobile-Only 4-Tier Plan Switcher (< sm) for fast one-screen EUR comparison */}
            <div
              role="tablist"
              aria-label="Select EUR pricing tier"
              className="grid grid-cols-4 gap-1.5 mb-2.5 sm:hidden"
            >
              {PUBLIC_PLAN_ORDER.map((tier) => {
                const plan = PUBLIC_PLANS[tier];
                const display = getPublicPlanDisplayPrice(tier, billingCycle);
                const active = tier === mobilePlanTier;
                return (
                  <button
                    key={tier}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`mobile-plan-tab-${tier}`}
                    onClick={() => setMobilePlanTier(tier)}
                    className={`min-h-[44px] rounded-lg border px-1.5 py-1.5 text-center transition-colors ${
                      active
                        ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-white'
                        : 'border-white/[0.08] bg-[#11151B] text-zinc-400'
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">{plan.name}</div>
                    <div className="font-mono text-[10px] text-[#F59E0B] leading-tight mt-0.5">
                      {display.primaryPrice}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 4-Tier EUR Grid (from publicPricingCatalog.ts) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {PUBLIC_PLAN_ORDER.map((tier) => {
                const plan = PUBLIC_PLANS[tier];
                const display = getPublicPlanDisplayPrice(tier, billingCycle);
                const isFeatured = Boolean(plan.featured);
                const visibleOnMobile = tier === mobilePlanTier;

                return (
                  <div
                    key={tier}
                    data-testid={`pricing-card-${tier}`}
                    className={`${
                      visibleOnMobile ? 'flex' : 'hidden sm:flex'
                    } rounded-xl border p-3.5 flex-col justify-between ${
                      isFeatured
                        ? 'border-[#F59E0B]/55 bg-[#161B23]'
                        : 'border-white/[0.08] bg-[#11151B]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold text-white">{plan.name}</h3>
                            {plan.badge && (
                              <span className="font-mono text-[10px] font-semibold text-[#F59E0B]">
                                {plan.badge}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-[10.5px] text-zinc-400 sm:hidden">
                            {display.billingSubline}
                          </p>
                        </div>

                        <div className="flex items-baseline gap-1 sm:hidden shrink-0">
                          <span className="text-2xl font-extrabold tracking-tight text-white">
                            {display.primaryPrice}
                          </span>
                          <span className="text-[11px] font-medium text-zinc-400">
                            {display.periodSuffix}
                          </span>
                        </div>
                      </div>

                      <div className="hidden sm:flex mt-2 items-baseline gap-1">
                        <span className="text-3xl font-extrabold tracking-tight text-white">
                          {display.primaryPrice}
                        </span>
                        <span className="text-xs font-medium text-zinc-400">
                          {display.periodSuffix}
                        </span>
                      </div>
                      <p className="hidden sm:block mt-0.5 font-mono text-[11px] text-zinc-400">
                        {display.billingSubline}
                      </p>

                      <p className="mt-1.5 text-[11.5px] leading-snug text-zinc-400">
                        {plan.tagline}
                      </p>

                      <ul className="mt-2.5 space-y-1 border-t border-white/[0.07] pt-2.5 text-[11.5px] text-zinc-300">
                        {plan.highlights.map((item) => (
                          <li key={item} className="flex items-start gap-1.5">
                            <span className="font-mono text-[#34D399] shrink-0">✓</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectPlan(tier)}
                      className={`mt-3 w-full min-h-[44px] rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors ${
                        isFeatured
                          ? 'bg-[#F59E0B] text-[#090B0E] hover:bg-[#D97706]'
                          : 'border border-white/[0.12] bg-[#0D1015] text-white hover:border-[#F59E0B]/50 hover:bg-[#161B23]'
                      }`}
                    >
                      {plan.ctaLabel}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Top-Ups + Plain-English Credit Receipt */}
            <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Top-Up Packs */}
              <div className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5">
                <div className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  NON-EXPIRING CREDIT TOP-UPS
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  Need extra shoots one month without upgrading? Top-up packs never expire and are
                  spent only after your monthly pool.
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {PUBLIC_TOPUP_PACKS.map((pack) => (
                    <div
                      key={pack.lookupKey}
                      className="rounded-lg border border-white/[0.08] bg-[#161B23] p-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-white">
                          {pack.label}
                        </div>
                        <div className="text-[10.5px] text-zinc-400">Never expires</div>
                      </div>
                      <span className="font-mono text-sm sm:text-base font-bold text-[#F59E0B]">
                        {formatEurCents(pack.unitAmountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Plain-English Credit Receipt */}
              <div className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3.5">
                <div className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  PLAIN-ENGLISH CREDIT RECEIPT
                </div>
                <div className="mt-2 divide-y divide-white/[0.06]">
                  {PUBLIC_CREDIT_RECEIPT.map((item) => (
                    <div
                      key={item.id}
                      className="py-1.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-100">{item.label}</div>
                        <div className="text-[11px] text-zinc-400 leading-snug">{item.note}</div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-bold ${
                          item.credits === 0 ? 'text-[#34D399]' : 'text-[#F59E0B]'
                        }`}
                      >
                        {item.creditsDisplay}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3 Anti-Anxiety Guarantees */}
            <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {PUBLIC_ANTI_ANXIETY_GUARANTEES.map((g) => (
                <div
                  key={g.id}
                  className="rounded-xl border border-white/[0.08] bg-[#11151B] p-3"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[#34D399]">✓</span>
                    <h3 className="text-xs font-bold text-white">{g.title}</h3>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-snug text-zinc-400">{g.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* [7] Lean Skeptic FAQ + Final CTA */}
        <section id="faq" className="border-b border-white/[0.08] py-5 sm:py-9">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-5 items-start">
              {/* 5 Skeptic FAQs */}
              <div>
                <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  CREATOR FAQ
                </p>
                <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-[-0.02em] text-white mb-3.5">
                  Straight answers before you sign up.
                </h2>

                <div className="space-y-2">
                  {LANDING_FAQ_ITEMS.map((item) => {
                    const isOpen = openFaqId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border bg-[#11151B] transition-colors ${
                          isOpen ? 'border-white/[0.15]' : 'border-white/[0.08]'
                        }`}
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          data-testid={`faq-trigger-${item.id}`}
                          onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                          className="w-full min-h-[48px] flex items-center justify-between gap-3 px-4 py-2.5 text-left text-sm font-semibold text-zinc-100 hover:text-white"
                        >
                          <span>{item.question}</span>
                          <span
                            aria-hidden="true"
                            className="shrink-0 font-mono text-base text-[#F59E0B]"
                          >
                            {isOpen ? '−' : '+'}
                          </span>
                        </button>
                        <div
                          className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                            isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <p className="px-4 pb-3 text-xs sm:text-[13px] leading-relaxed text-zinc-400">
                              {item.answer}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Final CTA Card */}
              <div className="rounded-xl border border-[#F59E0B]/35 bg-[#161B23] p-5 lg:mt-10">
                <p className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.14em] text-[#F59E0B]">
                  START FREE · NO CREDIT CARD
                </p>
                <h2 className="mt-1.5 text-2xl sm:text-[26px] leading-tight font-extrabold tracking-[-0.02em] text-white">
                  Your next 6 viral adaptations are on us.
                </h2>
                <p className="mt-2 text-xs sm:text-sm leading-relaxed text-zinc-300">
                  Create a free studio account, lock in your Creator DNA, and run up to 6 full
                  Express Adaptations across any of the 11 formats — with unlimited 0 cr Local
                  Video Editor exports.
                </p>

                <button
                  type="button"
                  data-testid="final-cta-button"
                  onClick={() => handleSelectPlan('free')}
                  className="mt-4 w-full min-h-[48px] rounded-lg bg-[#F59E0B] px-5 py-3 text-sm sm:text-[15px] font-bold text-[#090B0E] hover:bg-[#D97706] transition-colors"
                >
                  Adapt 6 Reels Free (30 Credits)
                </button>

                <p className="mt-2.5 font-mono text-[11px] text-zinc-400">
                  30 non-expiring starter credits · Stripe EUR billing · Automatic Refund Shield
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* [8] Sprint L1 EU-Compliant Footer */}
      <footer className="bg-[#090B0E] py-6">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-white/[0.08] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded bg-[#F59E0B] text-[#090B0E] font-extrabold text-[11px]">
                  YM
                </span>
                <span className="text-sm font-extrabold text-white">YouTuMax</span>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {LEGAL_ENTITY.brandName} · {LEGAL_ENTITY.country} ·{' '}
                <a
                  href={`mailto:${LEGAL_ENTITY.supportEmail}`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center text-zinc-400 hover:text-white underline-offset-4 hover:underline"
                >
                  {LEGAL_ENTITY.supportEmail}
                </a>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs font-medium text-zinc-400">
              <a
                href="#how-it-works"
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center hover:text-white transition-colors"
              >
                How It Works
              </a>
              <a
                href="#formats"
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center hover:text-white transition-colors"
              >
                11 Formats
              </a>
              <a
                href="#pricing"
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center justify-center hover:text-white transition-colors"
              >
                Pricing
              </a>
              <a
                href="/impressum"
                onClick={(e) => handlePublicLinkClick(e, '/impressum')}
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center hover:text-white transition-colors"
              >
                Impressum
              </a>
              <a
                href="/privacy"
                onClick={(e) => handlePublicLinkClick(e, '/privacy')}
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center hover:text-white transition-colors"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(e) => handlePublicLinkClick(e, '/terms')}
                className="inline-flex min-h-[44px] min-w-[44px] px-1 items-center hover:text-white transition-colors"
              >
                Terms of Service
              </a>
            </div>
          </div>

          <p className="mt-3 text-[11px] text-zinc-500">
            © {new Date().getFullYear()} {LEGAL_ENTITY.brandName}. All rights reserved. Transparent
            EUR billing via Stripe.
          </p>
        </div>
      </footer>

      {/* Lazy AuthModal */}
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
