import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, Coins, Infinity as InfinityIcon, PlusCircle, Sparkles, Zap } from 'lucide-react';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface HeaderCreditPillProps {
  /** Compact mode for the Mobile OS top bar (`< md`) */
  compact?: boolean;
  /** Navigates directly to Creator DNA -> Plan & Usage */
  onOpenPlanUsage: () => void;
}

function formatShortReset(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const HeaderCreditPill: React.FC<HeaderCreditPillProps> = ({
  compact = false,
  onOpenPlanUsage,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const wallet = useBillingWallet();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPopoverOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [popoverOpen]);

  const isOwner = wallet.isUnlimitedOwner;
  const isZero = !isOwner && wallet.totalCredits <= 0;
  const isLow = !isOwner && !isZero && wallet.totalCredits <= 15;
  const showTrialOrFreePill = wallet.billingStatusLoaded && !isOwner && wallet.planTier === 'free';
  const trialPillLabel = wallet.isReverseTrial
    ? t('workspace:auto.proPreviewDaysLeft', { v1: Math.max(1, wallet.trialDaysRemaining) })
    : t('workspace:auto.freePreviewUpgrade');

  if (!wallet.billingStatusLoaded) {
    return (
      <div
        data-testid="header-credit-pill-skeleton"
        aria-hidden="true"
        className={`inline-flex items-center rounded-full border border-white/[0.08] bg-[#111215]/90 shrink-0 ${
          compact ? 'min-h-[44px] w-14 rounded-xl' : 'h-9 xl:h-10 w-20'
        }`}
      />
    );
  }

  const toneClasses = isOwner
    ? 'bg-[#111215]/90 border-[#22c55e]/40 text-[#f7f8f8] hover:border-[#22c55e]/70'
    : isZero
      ? 'bg-[#ef4444]/12 border-[#ef4444]/45 text-[#fecaca] hover:border-[#ef4444]/75'
      : isLow
        ? 'bg-[#191a1f] border-[#7c3aed]/45 text-[#f7f8f8] hover:border-[#7c3aed]/75'
        : 'bg-[#111215]/90 border-white/[0.09] text-[#f7f8f8] hover:border-white/[0.16]';

  const handleClick = () => {
    if (compact) {
      onOpenPlanUsage();
      return;
    }
    setPopoverOpen((open) => !open);
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5 shrink-0">
      {!compact && showTrialOrFreePill && (
        <button
          type="button"
          data-testid="header-trial-status-pill"
          onClick={() => wallet.openUpgradeModal({ type: 'manual', defaultTab: 'upgrade' })}
          className={`youtumax-float-pill hidden sm:inline-flex items-center justify-center min-h-[40px] px-3 rounded-full backdrop-blur-xl border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            wallet.isReverseTrial
              ? 'border-[#7c3aed]/50 bg-[#191a1f] text-[#f7f8f8] hover:border-[#7c3aed]/80'
              : 'border-white/[0.12] bg-[#191a1f] text-[#d0d6e0] hover:border-white/[0.22] hover:text-[#f7f8f8]'
          }`}
        >
          {trialPillLabel}
        </button>
      )}

      <button
        type="button"
        data-testid={compact ? 'mobile-header-credit-pill' : 'desktop-header-credit-pill'}
        onClick={handleClick}
        aria-label={
          isOwner
            ? t('workspace:auto.unlimitedOwnerCreditsOpenPlan')
            : t('workspace:auto.creditsRemainingOpenCreditBalance', { v1: wallet.totalCredits })
        }
        aria-expanded={!compact ? popoverOpen : undefined}
        aria-haspopup={!compact ? 'dialog' : undefined}
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 font-mono font-semibold tabular-nums transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70 ${
          compact
            ? 'min-h-[44px] min-w-[44px] px-1.5 min-[430px]:px-2 rounded-xl border text-[11px]'
            : 'youtumax-float-pill h-9 xl:h-10 px-2.5 xl:px-3 rounded-full backdrop-blur-xl border text-xs'
        } ${toneClasses}`}
      >
        {isOwner ? (
          <>
            <InfinityIcon className="w-3.5 h-3.5 text-[#22c55e] shrink-0" aria-hidden="true" />
            <span className={compact ? 'hidden min-[430px]:inline' : ''}>{t('workspace:creditPill.owner')}</span>
          </>
        ) : (
          <>
            <span
              className={
                isZero ? 'text-[#ef4444]' : isLow ? 'text-[#a78bfa]' : 'text-[#22c55e]'
              }
              aria-hidden="true"
            >
              ✦
            </span>
            <span>{wallet.totalCredits.toLocaleString()}</span>
            <span className={compact ? 'hidden min-[430px]:inline text-[#8a8f98] text-[10px]' : 'text-[#8a8f98] text-[10px]'}>{t('workspace:creditPill.cr')}</span>
          </>
        )}
      </button>

      {!compact && popoverOpen && (
        <div
          role="dialog"
          aria-label={t('workspace:creditPill.creditWalletSummary')}
          data-testid="header-credit-popover"
          className="absolute right-0 mt-2 w-72 rounded-2xl border border-white/[0.12] bg-[#111215]/98 backdrop-blur-xl p-4 shadow-[0_24px_60px_rgba(0,0,0,0.65)] z-50 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#8a8f98]">
              {isOwner
                ? t('workspace:auto.unlimitedOwner')
                : wallet.isReverseTrial
                  ? t('workspace:auto.proPreviewDLeft', { v1: Math.max(1, wallet.trialDaysRemaining) })
                  : `YouTuMax ${wallet.planTier}`}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#f7f8f8]">
              {isOwner ? '∞ cr' : `${wallet.totalCredits.toLocaleString()} cr`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-white/[0.09] bg-[#191a1f] p-2.5">
              <div className="flex items-center gap-1 text-[#8a8f98]">
                <Zap className="w-3 h-3 text-[#d0d6e0]" />
                <span>{t('workspace:creditPill.monthly')}</span>
              </div>
              <div className="font-mono text-sm font-semibold text-[#f7f8f8] mt-0.5 tabular-nums">
                {isOwner ? '∞' : `${wallet.monthlyCredits}/${wallet.monthlyCreditCap}`}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.09] bg-[#191a1f] p-2.5">
              <div className="flex items-center gap-1 text-[#8a8f98]">
                <Coins className="w-3 h-3 text-[#22c55e]" />
                <span>{t('workspace:creditPill.topUp')}</span>
              </div>
              <div className="font-mono text-sm font-semibold text-[#f7f8f8] mt-0.5 tabular-nums">
                {wallet.topupCredits.toLocaleString()}{t('workspace:creditPill.cr')}</div>
            </div>
          </div>

          {wallet.nextCreditResetAt && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#8a8f98]">
              <CalendarClock className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
              <span>{t('workspace:creditPill.nextMonthlyReset')}{' '}{formatShortReset(wallet.nextCreditResetAt)}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                wallet.openUpgradeModal({
                  type: 'manual',
                  defaultTab: wallet.planTier === 'free' ? 'upgrade' : 'topup',
                });
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-full bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors"
            >
              {wallet.planTier === 'free' ? (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('workspace:creditPill.upgrade')}</span>
                </>
              ) : (
                <>
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>{t('workspace:creditPill.topUp2')}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                onOpenPlanUsage();
              }}
              className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-full border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors"
            >{t('workspace:creditPill.planAmpUsage')}</button>
          </div>
        </div>
      )}
    </div>
  );
};
