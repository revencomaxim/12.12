import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, Coins, Infinity as InfinityIcon, PlusCircle, Sparkles, Zap } from 'lucide-react';
import { useBillingWallet } from '../contexts/BillingWalletContext';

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
  const showTrialOrFreePill = !isOwner && wallet.planTier === 'free';
  const trialPillLabel = wallet.isReverseTrial
    ? `Pro Preview · ${Math.max(1, wallet.trialDaysRemaining)}d left`
    : 'Free Preview · Upgrade';

  const toneClasses = isOwner
    ? 'bg-[#0F1720]/85 border-cyan-400/40 text-cyan-200 hover:border-cyan-300/70'
    : isZero
      ? 'bg-rose-500/12 border-rose-500/50 text-rose-200 hover:border-rose-400/80'
      : isLow
        ? 'bg-amber-500/12 border-amber-400/45 text-amber-200 hover:border-amber-300/75'
        : 'bg-[#111419]/80 border-white/[0.12] text-[#E2E8F0] hover:border-amber-400/45';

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
              ? 'border-[#7c3aed]/50 bg-[#7c3aed]/15 text-[#e9d5ff] hover:border-[#7c3aed]/80'
              : 'border-white/[0.14] bg-[#111419]/85 text-[#d0d6e0] hover:border-amber-400/50 hover:text-white'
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
            ? 'Unlimited Owner credits — open Plan and Usage'
            : `${wallet.totalCredits} credits remaining — open credit balance`
        }
        aria-expanded={!compact ? popoverOpen : undefined}
        aria-haspopup={!compact ? 'dialog' : undefined}
        className={`inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 font-mono font-semibold tabular-nums transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
          compact
            ? 'min-h-[44px] min-w-[44px] px-1.5 min-[430px]:px-2 rounded-xl border text-[11px]'
            : 'youtumax-float-pill h-10 px-3 rounded-full backdrop-blur-xl border text-xs shadow-[0_8px_24px_rgba(0,0,0,0.4)]'
        } ${toneClasses}`}
      >
        {isOwner ? (
          <>
            <InfinityIcon className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
            <span className={compact ? 'hidden min-[430px]:inline' : ''}>Owner</span>
          </>
        ) : (
          <>
            <span
              className={
                isZero ? 'text-rose-300' : isLow ? 'text-amber-300' : 'text-amber-400'
              }
              aria-hidden="true"
            >
              ✦
            </span>
            <span>{wallet.totalCredits.toLocaleString()}</span>
            <span className={compact ? 'hidden min-[430px]:inline opacity-75 text-[10px]' : 'opacity-75 text-[10px]'}>
              cr
            </span>
          </>
        )}
      </button>

      {!compact && popoverOpen && (
        <div
          role="dialog"
          aria-label="Credit Wallet Summary"
          data-testid="header-credit-popover"
          className="absolute right-0 mt-2 w-72 rounded-2xl border border-white/[0.12] bg-[#0D1117]/96 backdrop-blur-xl p-4 shadow-[0_24px_60px_rgba(0,0,0,0.65)] z-50 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-amber-400">
              {isOwner
                ? 'Unlimited Owner'
                : wallet.isReverseTrial
                  ? `Pro Preview · ${Math.max(1, wallet.trialDaysRemaining)}d left`
                  : `YouTuMax ${wallet.planTier}`}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#F8FAFC]">
              {isOwner ? '∞ cr' : `${wallet.totalCredits.toLocaleString()} cr`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5">
              <div className="flex items-center gap-1 text-[#94A3B8]">
                <Zap className="w-3 h-3 text-amber-400" />
                <span>Monthly</span>
              </div>
              <div className="font-mono text-sm font-semibold text-[#F8FAFC] mt-0.5 tabular-nums">
                {isOwner ? '∞' : `${wallet.monthlyCredits}/${wallet.monthlyCreditCap}`}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5">
              <div className="flex items-center gap-1 text-[#94A3B8]">
                <Coins className="w-3 h-3 text-cyan-400" />
                <span>Top-Up</span>
              </div>
              <div className="font-mono text-sm font-semibold text-[#F8FAFC] mt-0.5 tabular-nums">
                {wallet.topupCredits.toLocaleString()} cr
              </div>
            </div>
          </div>

          {wallet.nextCreditResetAt && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <CalendarClock className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
              <span>Next monthly reset: {formatShortReset(wallet.nextCreditResetAt)}</span>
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
              className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-full bg-amber-500 hover:bg-amber-400 text-[#090B0E] text-xs font-semibold cursor-pointer transition-colors"
            >
              {wallet.planTier === 'free' ? (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Upgrade</span>
                </>
              ) : (
                <>
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Top Up</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                onOpenPlanUsage();
              }}
              className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-full border border-white/[0.12] bg-white/[0.04] hover:border-white/[0.25] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
            >
              Plan &amp; Usage
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
