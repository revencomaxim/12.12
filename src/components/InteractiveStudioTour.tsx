import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Compass, X } from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import type { CreatorProfile } from '../utils/onboardingUtils';
import { useLanguage } from '../i18n/LanguageContext';
import type { WorkspaceSection } from './layout/workspaceNavigation';
import {
  buildCoreToolTourSteps,
  computeResponsiveTourCardPosition,
  writeTourCompletionStatus,
  type TourRect,
} from '../utils/newcomerGuideModel';

export type TourNavigationTab = 'home' | 'aiboard' | 'brainstorm' | 'library' | 'studio';

export interface InteractiveStudioTourProps {
  open: boolean;
  creatorProfile?: CreatorProfile | null;
  activeTab: string;
  onNavigateTab: (tab: TourNavigationTab) => void;
  onNavigateSection?: (section: WorkspaceSection) => void;
  onSkipTour: () => void;
  onFinishTour: (prefillHook: string) => void;
}

const SECTION_TO_LEGACY_TAB: Record<WorkspaceSection, TourNavigationTab> = {
  discover: 'home',
  vault: 'library',
  studio: 'studio',
  'video-editor': 'studio',
  pipeline: 'home',
  dna: 'home',
  'dm-inbox': 'library',
  'video-analyzer': 'library',
  'content-studio': 'studio',
};

function findVisibleTargetRect(selectors: Array<string | undefined>): TourRect | null {
  if (typeof document === 'undefined') return null;
  for (const selector of selectors) {
    if (!selector) continue;
    const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width >= 12 && r.height >= 12 && r.bottom > 0 && r.right > 0) {
        return {
          top: Math.max(4, Math.round(r.top - 5)),
          left: Math.max(4, Math.round(r.left - 5)),
          width: Math.round(r.width + 10),
          height: Math.round(r.height + 10),
        };
      }
    }
  }
  return null;
}

function areRectsEqual(a: TourRect | null, b: TourRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

export const InteractiveStudioTour: React.FC<InteractiveStudioTourProps> = ({
  open,
  creatorProfile,
  onNavigateTab,
  onNavigateSection,
  onSkipTour,
  onFinishTour,
}) => {
  const { language, setLanguage } = useLanguage();
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TourRect | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  // Keep latest callbacks in refs so inline arrow functions from parent never re-trigger navigation effects
  const onNavigateSectionRef = useRef(onNavigateSection);
  const onNavigateTabRef = useRef(onNavigateTab);
  const lastNavigatedStepKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onNavigateSectionRef.current = onNavigateSection;
    onNavigateTabRef.current = onNavigateTab;
  }, [onNavigateSection, onNavigateTab]);

  const steps = useMemo(
    () => buildCoreToolTourSteps(language === 'ro' ? 'ro' : 'en'),
    [language]
  );
  const currentStep = steps[stepIndex] || steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  const topHookAngle =
    creatorProfile?.viralVideoInsights?.provenHooks?.[0] ||
    creatorProfile?.aiContext?.viralHookAngles?.[0]?.hookLine ||
    '';

  useEffect(() => {
    if (!open) {
      lastNavigatedStepKeyRef.current = null;
      return;
    }
    setStepIndex(0);
  }, [open]);

  // Navigate live workspace strictly once per step transition
  useEffect(() => {
    if (!open || !currentStep) return;
    const stepKey = `${currentStep.id}:${currentStep.section}`;
    if (lastNavigatedStepKeyRef.current === stepKey) return;
    lastNavigatedStepKeyRef.current = stepKey;

    if (onNavigateSectionRef.current) {
      onNavigateSectionRef.current(currentStep.section);
    } else {
      onNavigateTabRef.current(SECTION_TO_LEGACY_TAB[currentStep.section] ?? 'home');
    }
  }, [open, currentStep?.id, currentStep?.section]);

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined' || !currentStep) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    setViewport((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));

    const isMobile = width < 768;
    const orderedSelectors = isMobile
      ? [currentStep.mobileSelector, currentStep.desktopSelector, currentStep.fallbackSelector]
      : [currentStep.desktopSelector, currentStep.mobileSelector, currentStep.fallbackSelector];

    const nextRect = findVisibleTargetRect(orderedSelectors);
    setTargetRect((prev) => (areRectsEqual(prev, nextRect) ? prev : nextRect));
  }, [currentStep]);

  useLayoutEffect(() => {
    if (!open) return;
    measureTarget();
    const t1 = window.setTimeout(measureTarget, 140);
    const t2 = window.setTimeout(measureTarget, 340);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, stepIndex, measureTarget]);

  const handleSkip = useCallback(() => {
    writeTourCompletionStatus('dismissed');
    onSkipTour();
  }, [onSkipTour]);

  const handleFinish = useCallback(() => {
    writeTourCompletionStatus('completed');
    onFinishTour(topHookAngle);
  }, [onFinishTour, topHookAngle]);

  // Keyboard shortcuts: Escape closes, Left/Right arrows step cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleSkip();
      } else if (e.key === 'ArrowRight') {
        if (stepIndex < steps.length - 1) {
          setStepIndex((idx) => Math.min(steps.length - 1, idx + 1));
        } else {
          handleFinish();
        }
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((idx) => Math.max(0, idx - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stepIndex, steps.length, handleSkip, handleFinish]);

  if (!open || typeof document === 'undefined') return null;

  const estimatedCardHeight = viewport.width < 640 ? 356 : 308;
  const cardPos = computeResponsiveTourCardPosition(
    targetRect,
    viewport,
    viewport.width < 640 ? viewport.width - 24 : 380,
    estimatedCardHeight
  );

  return (
    <OverlayPortal tier="TOAST_TOOLTIP" overlayId="interactive-studio-tour" lockScroll>
      <div
        data-testid="interactive-studio-tour"
        role="dialog"
        aria-modal="true"
        aria-label={`${currentStep.label}: ${currentStep.headline}`}
        className={`fixed inset-0 w-full h-[100dvh] overflow-hidden ${LAYER_CLASS.TOAST_TOOLTIP} pointer-events-auto`}
      >
        {/* Spotlight Backdrop */}
        {targetRect ? (
          <div
            aria-hidden="true"
            data-testid="tour-spotlight-ring"
            className="fixed rounded-2xl pointer-events-none transition-all duration-200 ease-out motion-reduce:transition-none"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
              boxShadow: '0 0 0 9999px rgba(5, 8, 12, 0.72), 0 0 28px rgba(232, 157, 60, 0.28)',
              border: '2px solid rgba(232, 157, 60, 0.95)',
            }}
          />
        ) : (
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-[#05080C]/76 backdrop-blur-[2px] pointer-events-none"
          />
        )}

        {/* Click outside scrim dismisses safely */}
        <button
          type="button"
          aria-label="Close tour overlay"
          onClick={handleSkip}
          className="fixed inset-0 bg-transparent cursor-default"
        />

        {/* Responsive Tour Tooltip Card */}
        <div
          data-testid="tour-step-card"
          style={{
            top: cardPos.top,
            left: cardPos.left,
            width: cardPos.width,
          }}
          className="fixed z-20 rounded-2xl bg-[#111419]/98 backdrop-blur-2xl border border-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.82)] p-4 sm:p-5 text-left max-h-[calc(100dvh-116px)] overflow-y-auto"
        >
          {/* Card Header: Step Kicker + EN/RO + Skip */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 min-w-0">
              <Compass className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" aria-hidden="true" />
              <span
                data-testid="tour-step-indicator"
                className="font-mono text-[11px] font-semibold text-[#F5B153] whitespace-nowrap tabular-nums"
              >
                {currentStep.label} · {stepIndex + 1}/{steps.length}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="inline-flex items-center rounded-lg bg-[#0B0D10] border border-white/[0.10] p-0.5">
                {(['en', 'ro'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLanguage(code)}
                    aria-label={`Switch tour language to ${code.toUpperCase()}`}
                    className={`min-h-[26px] px-2 rounded-md font-mono text-[10px] font-semibold uppercase transition-colors cursor-pointer ${
                      language === code
                        ? 'bg-[#E89D3C] text-[#0B0D10]'
                        : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="tour-skip-btn"
                onClick={handleSkip}
                aria-label="Skip guided tour"
                className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] rounded-lg text-[#8D99A6] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Step Headline & Description */}
          <div className="mt-2.5 space-y-1.5">
            <h2 className="text-[16px] sm:text-[17px] font-semibold tracking-tight text-[#F8FAFC] leading-snug">
              {currentStep.headline}
            </h2>
            <p className="text-[12.5px] text-[#CBD5E1] leading-relaxed">
              {currentStep.description}
            </p>
          </div>

          {/* 2 Concrete Bullet Highlights */}
          <ul className="mt-3 space-y-1.5">
            {currentStep.highlights.map((tip) => (
              <li key={tip} className="flex items-start gap-2 text-[12px] text-[#94A3B8] leading-snug">
                <Check className="w-3.5 h-3.5 text-[#E89D3C] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>

          {/* Step Progress Dots */}
          <div className="mt-4 flex items-center gap-1.5" role="tablist" aria-label="Tour steps">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={idx === stepIndex}
                aria-label={`Go to step ${idx + 1}: ${s.label}`}
                onClick={() => setStepIndex(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === stepIndex
                    ? 'w-6 bg-[#E89D3C]'
                    : idx < stepIndex
                      ? 'w-2.5 bg-[#E89D3C]/50'
                      : 'w-2 bg-white/[0.16] hover:bg-white/[0.3]'
                }`}
              />
            ))}
          </div>

          {/* Footer Action Row (>= 44px touch targets on mobile) */}
          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="tour-prev-btn"
              disabled={isFirst}
              onClick={() => setStepIndex((idx) => Math.max(0, idx - 1))}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border text-xs font-medium transition-colors ${
                isFirst
                  ? 'border-white/[0.06] text-[#52525B] cursor-not-allowed'
                  : 'border-white/[0.12] bg-[#0B0D10] text-[#E4E4E7] hover:text-white hover:border-white/[0.24] cursor-pointer'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{language === 'ro' ? 'Înapoi' : 'Back'}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSkip}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer transition-colors"
              >
                {language === 'ro' ? 'Sari' : 'Skip'}
              </button>

              {isLast ? (
                <button
                  type="button"
                  data-testid="tour-finish-btn"
                  onClick={handleFinish}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F5AE52] text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{language === 'ro' ? 'Gata, să începem' : 'Got it, let’s start'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="tour-next-btn"
                  onClick={() => setStepIndex((idx) => Math.min(steps.length - 1, idx + 1))}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F5AE52] text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <span>{language === 'ro' ? 'Următorul' : 'Next'}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};

export default InteractiveStudioTour;
