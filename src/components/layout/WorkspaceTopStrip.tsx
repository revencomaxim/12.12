import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, PlayCircle, Sparkles, X } from 'lucide-react';
import {
  getFirstVideoCompletedCount,
  isFirstVideoChecklistDone,
  type FirstVideoChecklistState,
} from '../../utils/firstVideoChecklist';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

export interface WorkspaceResumeTarget {
  id: string;
  kind: 'script' | 'carousel';
  title: string;
  stageLabel: string;
}

export interface WorkspaceTopStripProps {
  checklist: FirstVideoChecklistState;
  resumeTarget: WorkspaceResumeTarget | null;
  onDismissChecklist: () => void;
  onTriggerStepDna: () => void;
  onTriggerStepPinReel: () => void;
  onTriggerStepDraftScript: () => void;
  onResumeTarget: (target: WorkspaceResumeTarget) => void;
  onStartTour?: () => void;
  onLaunchExpressReelToScript?: () => void;
}

/**
 * Responsive top strip rendered exclusively at the top of 01 Discover.
 * Strict mutual exclusion:
 *  - Shows the one-time "First Video" 3-step momentum strip until completed or dismissed.
 *  - Otherwise shows a single quiet 1-line "Continue: [Title] ->" strip for returning users.
 */
export const WorkspaceTopStrip: React.FC<WorkspaceTopStripProps> = ({
  checklist,
  resumeTarget,
  onDismissChecklist,
  onTriggerStepDna,
  onTriggerStepPinReel,
  onTriggerStepDraftScript,
  onResumeTarget,
  onStartTour,
  onLaunchExpressReelToScript,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const showChecklist = !isFirstVideoChecklistDone(checklist);

  if (showChecklist) {
    const completedCount = getFirstVideoCompletedCount(checklist);
    const progressPct = Math.round((completedCount / 3) * 100);

    const handleTriggerAndCollapse = (fn: () => void) => {
      setExpanded(false);
      fn();
    };

    const steps = [
      {
        id: 'dna',
        number: 1,
        title: checklist.dnaMapped
          ? t('nav.topStrip.dnaMappedTitle')
          : t('nav.topStrip.dnaMapTitle'),
        description: t('nav.topStrip.dnaDesc'),
        actionLabel: checklist.dnaMapped
          ? t('nav.topStrip.dnaReviewAction')
          : t('nav.topStrip.dnaMapAction'),
        completed: checklist.dnaMapped,
        isCurrent: !checklist.dnaMapped,
        testId: 'checklist-guide-step-dna',
        onClick: () => handleTriggerAndCollapse(onTriggerStepDna),
      },
      {
        id: 'pin',
        number: 2,
        title: checklist.pinnedReel
          ? t('nav.topStrip.pinDoneTitle')
          : t('nav.topStrip.pinTodoTitle'),
        description: t('nav.topStrip.pinDesc'),
        actionLabel: checklist.pinnedReel
          ? t('nav.topStrip.pinBrowseAction')
          : t('nav.topStrip.pinAction'),
        completed: checklist.pinnedReel,
        isCurrent: checklist.dnaMapped && !checklist.pinnedReel,
        testId: 'checklist-guide-step-pin',
        onClick: () => handleTriggerAndCollapse(onTriggerStepPinReel),
      },
      {
        id: 'draft',
        number: 3,
        title: checklist.draftedScript
          ? t('nav.topStrip.draftDoneTitle')
          : t('nav.topStrip.draftTodoTitle'),
        description: t('nav.topStrip.draftDesc'),
        actionLabel: checklist.draftedScript
          ? t('nav.topStrip.draftOpenAction')
          : t('nav.topStrip.draftAction'),
        completed: checklist.draftedScript,
        isCurrent: checklist.dnaMapped && checklist.pinnedReel && !checklist.draftedScript,
        testId: 'checklist-guide-step-draft',
        onClick: () => handleTriggerAndCollapse(onTriggerStepDraftScript),
      },
    ];

    const nextStep: {
      number: number;
      label: string;
      actionLabel: string;
      onClick: () => void;
    } = onLaunchExpressReelToScript && !checklist.draftedScript
      ? {
          number: 2,
          label: t('nav.topStrip.expressLabel'),
          actionLabel: t('nav.topStrip.expressMobileAction'),
          onClick: () => handleTriggerAndCollapse(onLaunchExpressReelToScript),
        }
      : !checklist.dnaMapped
        ? {
            number: 1,
            label: t('nav.topStrip.dnaMapTitle'),
            actionLabel: t('nav.topStrip.dnaNextAction'),
            onClick: () => handleTriggerAndCollapse(onTriggerStepDna),
          }
        : !checklist.pinnedReel
          ? {
              number: 2,
              label: t('nav.topStrip.pinTodoTitle'),
              actionLabel: t('nav.topStrip.pinNextAction'),
              onClick: () => handleTriggerAndCollapse(onTriggerStepPinReel),
            }
          : {
              number: 3,
              label: t('nav.topStrip.draftTodoTitle'),
              actionLabel: t('nav.topStrip.draftNextAction'),
              onClick: () => handleTriggerAndCollapse(onTriggerStepDraftScript),
            };

    const expandedGuidePanel = (
      <div
        data-testid="first-video-expanded-guide"
        className="border-t border-white/[0.06] pt-2.5 mt-1 grid grid-cols-1 md:grid-cols-3 gap-2"
      >
        {steps.map((step) => (
          <button
            key={step.id}
            type="button"
            data-testid={step.testId}
            onClick={step.onClick}
            className={`w-full text-left flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 transition-colors cursor-pointer ${
              step.completed
                ? 'bg-emerald-500/[0.07] border-emerald-500/25 hover:border-emerald-500/45'
                : step.isCurrent
                  ? 'bg-sky-500/[0.1] border-sky-500/40 hover:bg-sky-500/[0.16]'
                  : 'bg-[#0B0D10] border-white/[0.07] hover:border-white/[0.16]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                  step.completed
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : step.isCurrent
                      ? 'bg-[#38bdf8] text-[#0B0D10]'
                      : 'bg-white/[0.06] text-[#A1A1AA] border border-white/[0.1]'
                }`}
              >
                {step.completed ? <Check className="w-3 h-3" /> : step.number}
              </span>
              <div className="min-w-0">
                <div
                  className={`text-xs font-semibold line-clamp-2 ${
                    step.completed
                      ? 'text-emerald-200'
                      : step.isCurrent
                        ? 'text-[#F8FAFC]'
                        : 'text-[#D4D4D8]'
                  }`}
                >
                  {step.title}
                </div>
                <p className="text-[11px] leading-snug text-[#8D99A6] line-clamp-2 mt-0.5">
                  {step.description}
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                step.completed
                  ? 'text-emerald-300 bg-emerald-500/10'
                  : step.isCurrent
                    ? 'text-[#0B0D10] bg-[#38bdf8]'
                    : 'text-[#A1A1AA] bg-white/[0.05]'
              }`}
            >
              <span>{step.actionLabel}</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </button>
        ))}
      </div>
    );

    return (
      <div
        data-testid="first-video-momentum-strip"
        className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2 md:pt-3"
      >
        <div className="rounded-xl border border-white/[0.08] bg-[#111419] px-2.5 py-1.5 md:px-4 md:py-2.5 flex flex-col gap-1">
          {/* DESKTOP: Responsive horizontal row with safe chevron clearance */}
          <div className="hidden md:flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-sky-400 shrink-0 cursor-pointer hover:text-sky-300 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('nav.topStrip.firstVideoLabel')}</span>
                <span className="text-[#71717A] tabular-nums">({completedCount}/3)</span>
              </button>

              <span className="hidden xl:block h-4 w-px bg-white/[0.08] shrink-0" aria-hidden="true" />

              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {/* Step 1 */}
                <button
                  type="button"
                  onClick={() => handleTriggerAndCollapse(onTriggerStepDna)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    checklist.dnaMapped
                      ? 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/25'
                      : 'text-[#F8FAFC] bg-sky-500/12 border border-sky-500/35 font-medium'
                  }`}
                >
                  {checklist.dnaMapped ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <span className="font-mono text-[11px] text-sky-400">1.</span>
                  )}
                  <span>{t('nav.topStrip.dnaMappedTitle')}</span>
                </button>

                {/* Step 2 */}
                <button
                  type="button"
                  data-testid="checklist-step-pin-reel"
                  onClick={() => handleTriggerAndCollapse(onTriggerStepPinReel)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    checklist.pinnedReel
                      ? 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/25'
                      : checklist.dnaMapped
                        ? 'text-sky-300 bg-sky-500/12 border border-sky-500/40 font-semibold hover:bg-sky-500/20'
                        : 'text-[#A1A1AA] border border-white/[0.06] hover:text-[#F8FAFC]'
                  }`}
                >
                  {checklist.pinnedReel ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <span className="font-mono text-[11px]">2.</span>
                  )}
                  <span>{t('nav.topStrip.pinShortLabel')}</span>
                </button>

                {/* Step 3 */}
                <button
                  type="button"
                  data-testid="checklist-step-draft-script"
                  onClick={() => handleTriggerAndCollapse(onTriggerStepDraftScript)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    checklist.draftedScript
                      ? 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/25'
                      : checklist.pinnedReel
                        ? 'text-sky-300 bg-sky-500/12 border border-sky-500/40 font-semibold hover:bg-sky-500/20'
                        : 'text-[#A1A1AA] border border-white/[0.06] hover:text-[#F8FAFC]'
                  }`}
                >
                  {checklist.draftedScript ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <span className="font-mono text-[11px]">3.</span>
                  )}
                  <span>{t('nav.topStrip.draftTodoTitle')}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onLaunchExpressReelToScript && (
                <button
                  type="button"
                  data-testid="desktop-first-video-express-btn"
                  onClick={() => handleTriggerAndCollapse(onLaunchExpressReelToScript)}
                  className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md bg-[#ffffff] hover:bg-[#e5e7eb] text-[11px] font-semibold text-[#08090a] whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{t('nav.topStrip.expressDesktopAction')}</span>
                </button>
              )}
              {onStartTour && (
                <button
                  type="button"
                  data-testid="desktop-first-video-tour-btn"
                  onClick={onStartTour}
                  className="hidden lg:inline-flex items-center gap-1 px-2.5 h-7 rounded-md border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.16] hover:text-[#f7f8f8] text-[11px] font-medium text-[#d0d6e0] whitespace-nowrap cursor-pointer transition-colors"
                >
                  <span>{t('nav.topStrip.tourShort')}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="desktop-expand-first-video-strip-btn"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={
                  expanded
                    ? t('nav.topStrip.collapseGuideAria')
                    : t('nav.topStrip.expandGuideAria')
                }
                title={
                  expanded
                    ? t('nav.topStrip.collapseGuideTitle')
                    : t('nav.topStrip.expandGuideTitle')
                }
                className="flex items-center justify-center w-7 h-7 rounded-md text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer transition-colors"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    expanded ? 'rotate-180 text-sky-400' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                data-testid="dismiss-first-video-strip-btn"
                onClick={onDismissChecklist}
                aria-label={t('nav.topStrip.dismissChecklistAria')}
                title={t('nav.topStrip.dismissChecklistTitle')}
                className="flex items-center justify-center w-7 h-7 rounded-md text-[#71717A] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* MOBILE (< 768px): FIRST VIDEO mono label + progress + next-step CTA + expand chevron + dismiss */}
          <div className="flex md:hidden items-center justify-between gap-1.5 min-w-0">
            <button
              type="button"
              data-testid="mobile-first-video-header-toggle"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex items-center gap-1.5 min-w-0 cursor-pointer text-left"
            >
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-sky-400 whitespace-nowrap shrink-0">
                {t('nav.topStrip.firstVideoLabel')}
              </span>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-[#E4E4E7] shrink-0">
                {completedCount}/3
              </span>
              <div className="hidden min-[400px]:block h-1.5 w-10 rounded-full bg-white/[0.08] overflow-hidden shrink-0">
                <div
                  className="h-full rounded-full bg-[#38bdf8] transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0 min-w-0">
              <button
                type="button"
                data-testid="mobile-first-video-next-step-btn"
                onClick={nextStep.onClick}
                className="inline-flex items-center gap-1 min-h-[32px] px-2 rounded-lg bg-sky-500/15 border border-sky-500/35 text-[11px] font-semibold text-sky-300 whitespace-nowrap cursor-pointer"
              >
                <span>{nextStep.actionLabel}</span>
                <ArrowRight className="w-3 h-3 shrink-0" />
              </button>

              <button
                type="button"
                data-testid="mobile-expand-first-video-strip-btn"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={
                  expanded
                    ? t('nav.topStrip.collapseChecklistAria')
                    : t('nav.topStrip.expandChecklistAria')
                }
                className="flex items-center justify-center min-w-[32px] min-h-[32px] rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#D4D4D8] hover:text-sky-300 cursor-pointer shrink-0 transition-colors"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    expanded ? 'rotate-180 text-sky-400' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                data-testid="mobile-dismiss-first-video-strip-btn"
                onClick={onDismissChecklist}
                aria-label={t('nav.topStrip.dismissChecklistTitle')}
                className="flex items-center justify-center min-w-[30px] min-h-[32px] rounded-lg text-[#71717A] hover:text-[#F8FAFC] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {expanded && expandedGuidePanel}
        </div>
      </div>
    );
  }

  // Returning-user minimal 1-line resume strip (never stacked with First Video strip)
  if (!resumeTarget) return null;

  return (
    <div
      data-testid="returning-user-resume-strip"
      className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2 md:pt-3"
    >
      <button
        type="button"
        data-testid="resume-strip-action-btn"
        onClick={() => onResumeTarget(resumeTarget)}
        className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111419] hover:border-sky-500/40 px-3 py-1.5 md:px-3.5 md:py-2 text-left cursor-pointer transition-colors group min-w-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <PlayCircle className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs text-[#A1A1AA] shrink-0">{t('nav.topStrip.continueLabel')}</span>
          <span className="text-xs font-medium text-[#F8FAFC] truncate">
            {resumeTarget.title}
          </span>
          <span className="hidden sm:inline-flex font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-[#A1A1AA] shrink-0">
            {resumeTarget.stageLabel}
          </span>
        </div>

        <ArrowRight className="w-3.5 h-3.5 text-[#71717A] group-hover:text-sky-400 shrink-0 transition-colors" />
      </button>
    </div>
  );
};
