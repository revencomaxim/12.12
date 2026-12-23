import React, { useEffect, useRef } from 'react';
import { Compass, HelpCircle, Lightbulb, Play, Sparkles, X } from 'lucide-react';
import { MobileSheet } from './MobileSheet';
import { getContextualPageTooltipGuide } from '../../utils/newcomerGuideModel';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

export interface WorkspaceTooltipGuidePopoverProps {
  open: boolean;
  onClose: () => void;
  surfaceKey: string;
  tourCompleted: boolean;
  toolHintsEnabled: boolean;
  onToggleToolHints: (next: boolean) => void;
  onStartTour?: () => void;
  mobileLayout?: boolean;
}

const GuideContentBody: React.FC<{
  surfaceKey: string;
  tourCompleted: boolean;
  toolHintsEnabled: boolean;
  onToggleToolHints: (next: boolean) => void;
  onStartTour?: () => void;
  onClose: () => void;
  mobileLayout?: boolean;
}> = ({
  surfaceKey,
  tourCompleted,
  toolHintsEnabled,
  onToggleToolHints,
  onStartTour,
  onClose,
  mobileLayout = false,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const guide = getContextualPageTooltipGuide(surfaceKey, t);

  return (
    <div className="space-y-3.5 text-left">
      {/* Page Summary */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#38bdf8]">
            <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('guide.howPageWorks')}</span>
          </div>
          {!mobileLayout && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('guide.closePageGuide')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#8D99A6] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <h3 className="text-[14px] font-semibold text-[#F8FAFC] leading-snug">{guide.title}</h3>
        <p className="text-[12px] text-[#94A3B8] leading-relaxed">{guide.summary}</p>
      </div>

      {/* 3 Instant Action Tips */}
      <div className="space-y-2">
        {guide.quickTips.map((tip, index) => (
          <div
            key={`${guide.surfaceKey}-tip-${index}`}
            className="flex items-start gap-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2.5"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#38bdf8]/12 border border-[#38bdf8]/30 font-mono text-[10px] font-bold text-[#38bdf8] tabular-nums">
              {index + 1}
            </span>
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-[#F8FAFC] leading-snug">
                {tip.label}
              </div>
              <p className="text-[11.5px] text-[#94A3B8] leading-snug mt-0.5">{tip.detail}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Pro Tip */}
      <div className="flex items-start gap-2 rounded-xl bg-[#191a1f] border border-white/[0.09] px-3 py-2">
        <Lightbulb className="w-3.5 h-3.5 text-[#a78bfa] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-[11.5px] text-[#d0d6e0] leading-snug">{guide.proTip}</p>
      </div>

      {/* Primary Guided Tour CTA */}
      {onStartTour && (
        <button
          type="button"
          data-testid="guide-start-tour-btn"
          onClick={() => {
            onClose();
            onStartTour();
          }}
          className={`w-full inline-flex items-center justify-center gap-2 ${
            mobileLayout ? 'min-h-[44px]' : 'h-10'
          } px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer`}
        >
          <Play className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
          <span>{tourCompleted ? t('guide.replayTour') : t('guide.startTour')}</span>
        </button>
      )}

      {/* Tool Hover Hints Switch */}
      <div className="pt-2 border-t border-white/[0.08]">
        <button
          type="button"
          role="switch"
          aria-checked={toolHintsEnabled}
          data-testid="guide-tool-hints-toggle"
          onClick={() => onToggleToolHints(!toolHintsEnabled)}
          className={`w-full flex items-center justify-between gap-3 text-left cursor-pointer ${
            mobileLayout ? 'min-h-[44px]' : 'py-1'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#f7f8f8]">{t('guide.quickToolHints')}</div>
            <div className="text-[11px] text-[#8a8f98]">
              {t('guide.quickToolHintsDesc')}
            </div>
          </div>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              toolHintsEnabled ? 'bg-[#22c55e]' : 'bg-[#2a2c34]'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#08090a] transition-transform ${
                toolHintsEnabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
              }`}
            />
          </span>
        </button>
      </div>
    </div>
  );
};

export const WorkspaceTooltipGuidePopover: React.FC<WorkspaceTooltipGuidePopoverProps> = ({
  open,
  onClose,
  surfaceKey,
  tourCompleted,
  toolHintsEnabled,
  onToggleToolHints,
  onStartTour,
  mobileLayout = false,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useRequireNamespace('workspace');
  const { t } = useLanguage();

  useEffect(() => {
    if (!open || mobileLayout) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mobileLayout, onClose]);

  if (mobileLayout) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        overlayId="mobile-page-guide-sheet"
        testId="mobile-page-guide-sheet"
        ariaLabel={t('guide.pageGuideAria')}
        title={t('guide.pageGuideTitle')}
        subtitle={t('guide.pageGuideSubtitle')}
        heightMode="auto"
      >
        <div className="px-4 py-3 pb-5">
          <GuideContentBody
            surfaceKey={surfaceKey}
            tourCompleted={tourCompleted}
            toolHintsEnabled={toolHintsEnabled}
            onToggleToolHints={onToggleToolHints}
            onStartTour={onStartTour}
            onClose={onClose}
            mobileLayout
          />
        </div>
      </MobileSheet>
    );
  }

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t('guide.pageGuideAria')}
      data-testid="desktop-page-guide-popover"
      className="absolute top-[calc(100%+10px)] right-0 z-[75] w-[340px] max-w-[calc(100vw-32px)] rounded-2xl bg-[#111419]/98 backdrop-blur-2xl border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.78)] p-4"
    >
      <GuideContentBody
        surfaceKey={surfaceKey}
        tourCompleted={tourCompleted}
        toolHintsEnabled={toolHintsEnabled}
        onToggleToolHints={onToggleToolHints}
        onStartTour={onStartTour}
        onClose={onClose}
      />
    </div>
  );
};

export interface ToolHintWrapperProps {
  enabled: boolean;
  label: string;
  hint: string;
  align?: 'center' | 'right';
  children: React.ReactNode;
}

/**
 * Lightweight, accessible desktop hover/focus tooltip wrapper for core workspace buttons.
 * Completely silent when tool hints are turned off or on touch devices.
 */
export const ToolHintWrapper: React.FC<ToolHintWrapperProps> = ({
  enabled,
  label,
  hint,
  align = 'center',
  children,
}) => {
  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <div className="relative group/toolhint inline-flex">
      {children}
      <div
        role="tooltip"
        className={`pointer-events-none hidden md:block opacity-0 translate-y-1 group-hover/toolhint:opacity-100 group-hover/toolhint:translate-y-0 group-focus-within/toolhint:opacity-100 group-focus-within/toolhint:translate-y-0 transition-all duration-150 ease-out motion-reduce:transition-none absolute top-[calc(100%+10px)] z-[60] w-52 rounded-xl bg-[#0D1015]/96 backdrop-blur-md border border-white/[0.14] px-3 py-2 text-left shadow-[0_14px_34px_rgba(0,0,0,0.68)] ${
          align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'
        }`}
      >
        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#f7f8f8]">
          <Sparkles className="w-3 h-3 text-[#a78bfa] shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </div>
        <p className="text-[11px] text-[#94A3B8] leading-snug mt-0.5">{hint}</p>
      </div>
    </div>
  );
};

export { HelpCircle };
