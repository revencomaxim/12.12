import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Clock, Infinity as InfinityIcon, ShieldCheck, Sparkles } from 'lucide-react';
import {
  computeWorkspaceUsageSnapshot,
  DAILY_USAGE_STORAGE_KEY,
  formatGuestRemainingDuration,
  readDailyWorkspaceAiRuns,
  resolveAuthoritativeUsageCardState,
} from '../utils/workspaceUsageMeter';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface WorkspaceUsageCardProps {
  variant: 'compact' | 'full';
  isGuestSession: boolean;
  scriptsCount: number;
  guestRemainingMs?: number | null;
  onUpgradeOrSignIn?: () => void;
  onOpenPlanDetails?: () => void;
}

export const WorkspaceUsageCard: React.FC<WorkspaceUsageCardProps> = ({
  variant,
  isGuestSession,
  scriptsCount,
  guestRemainingMs = null,
  onUpgradeOrSignIn,
  onOpenPlanDetails,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const wallet = useBillingWallet();
  const [aiRunsToday, setAiRunsToday] = useState<number>(() => readDailyWorkspaceAiRuns());

  useEffect(() => {
    const syncRuns = () => setAiRunsToday(readDailyWorkspaceAiRuns());
    syncRuns();
    if (typeof window === 'undefined') return;
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === DAILY_USAGE_STORAGE_KEY) {
        syncRuns();
      }
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('youtumax:usage-updated', syncRuns);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('youtumax:usage-updated', syncRuns);
    };
  }, []);

  const guestSnapshot = computeWorkspaceUsageSnapshot({
    isGuest: isGuestSession,
    aiRunsToday,
    scriptsCount,
    guestRemainingMs,
  });

  const authState = resolveAuthoritativeUsageCardState({
    isGuest: isGuestSession,
    scriptsCount,
    aiRunsToday,
    guestRemainingMs,
    wallet: isGuestSession
      ? null
      : {
          isUnlimitedOwner: wallet.isUnlimitedOwner,
          effectivePlanTier: wallet.effectivePlanTier,
          planTier: wallet.planTier,
          monthlyCredits: wallet.monthlyCredits,
          monthlyCreditCap: wallet.monthlyCreditCap,
          topupCredits: wallet.topupCredits,
          totalCredits: wallet.totalCredits,
          loading: wallet.loading,
        },
  });

  const tierLabel =
    authState.tierLabelKey === 'activeTierPlan' && authState.tierPlanName
      ? t('workspace:usageCard.activeTierPlan', { plan: authState.tierPlanName })
      : t(`workspace:usageCard.${authState.tierLabelKey}`);

  const remainingLabel = isGuestSession
    ? formatGuestRemainingDuration(guestRemainingMs)
    : null;

  if (variant === 'compact') {
    return (
      <div
        data-testid="workspace-usage-card-compact"
        className="rounded-xl bg-[#08090a]/90 border border-white/[0.08] p-2.5 mb-2 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#f7f8f8] truncate">
            {tierLabel}
          </span>
          {remainingLabel ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-[#38bdf8] shrink-0">
              <Clock className="w-3 h-3" aria-hidden="true" />
              {remainingLabel} {t('workspace:usageCard.left')}
            </span>
          ) : isGuestSession ? (
            <span className="text-[10px] font-mono text-[#38bdf8] shrink-0">{t('workspace:usageCard.local')}</span>
          ) : authState.isUnlimitedOwner ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#22c55e] shrink-0">
              <InfinityIcon className="w-3 h-3" aria-hidden="true" />
              {t('workspace:usageCard.unlimitedBadge')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#22c55e] shrink-0">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              {t('workspace:usageCard.synced')}
            </span>
          )}
        </div>

        {/* Hairline usage meters */}
        <div className="space-y-1.5">
          {authState.metrics.map((metric) => (
            <div key={metric.id}>
              <div className="flex items-center justify-between text-[10px] text-[#8a8f98] mb-1">
                <span className="truncate">{t(`workspace:usageCard.${metric.labelKey}`)}</span>
                <span className="font-mono tabular-nums text-[#f7f8f8] shrink-0 ml-2">
                  {metric.unlimited && metric.id === 'monthly_credits'
                    ? t('workspace:usageCard.unlimitedBadge')
                    : metric.limit !== null
                      ? `${metric.used}/${metric.limit}`
                      : String(metric.used)}
                </span>
              </div>
              <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    metric.unlimited
                      ? 'bg-[#22c55e]/80'
                      : metric.nearLimit
                        ? 'bg-[#38bdf8]'
                        : metric.id === 'monthly_credits' || metric.id === 'ai_runs'
                          ? 'bg-[#ffffff]/80'
                          : 'bg-white/40'
                  }`}
                  style={{ width: `${metric.percent}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {authState.shouldPromptAccountUpgrade && onUpgradeOrSignIn ? (
          <button
            type="button"
            data-testid="usage-compact-upgrade-btn"
            onClick={onUpgradeOrSignIn}
            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>{t('workspace:usageCard.saveFreeAccount')}</span>
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <section
      data-testid="workspace-usage-card-full"
      aria-label={t('workspace:usageCard.workspacePlanAndDailyUsage')}
      className="rounded-3xl bg-[#111215] border border-white/[0.09] p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
            {t('workspace:usageCard.planAmpUsage')}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-base font-semibold text-[#f7f8f8]">{tierLabel}</h3>
            {authState.isUnlimitedOwner && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#22c55e]/35 bg-[#22c55e]/10 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-[#22c55e]">
                <InfinityIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {t('workspace:usageCard.unlimitedBadge')}
              </span>
            )}
            {remainingLabel && (
              <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#38bdf8]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {remainingLabel} {t('workspace:usageCard.left')}
              </span>
            )}
          </div>
          <p className="text-xs text-[#8a8f98] max-w-xl">
            {isGuestSession
              ? guestSnapshot.upgradeSubtext
              : authState.isUnlimitedOwner
                ? t('workspace:usageCard.unlimitedOwnerDesc')
                : t('workspace:auto.yourCreatorDnaSavedScripts')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {authState.shouldPromptAccountUpgrade && onUpgradeOrSignIn && (
            <button
              type="button"
              data-testid="usage-full-upgrade-btn"
              onClick={onUpgradeOrSignIn}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('workspace:usageCard.keepWorkspaceFree')}</span>
            </button>
          )}
          {onOpenPlanDetails && (
            <button
              type="button"
              onClick={onOpenPlanDetails}
              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.24] text-xs font-medium text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <span>{t('workspace:usageCard.manageBillingBtn')}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {authState.metrics.map((metric) => (
          <div
            key={metric.id}
            className="rounded-2xl bg-[#08090a] border border-white/[0.08] p-3.5 space-y-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-[#8a8f98]">
                {t(`workspace:usageCard.${metric.labelKey}`)}
              </span>
              <span className="text-sm font-mono font-semibold tabular-nums text-[#f7f8f8]">
                {metric.unlimited && metric.id === 'monthly_credits' ? (
                  t('workspace:usageCard.unlimitedBadge')
                ) : metric.limit !== null ? (
                  <>
                    {metric.used}{' '}
                    <span className="text-xs font-normal text-[#8a8f98]">/ {metric.limit}</span>
                  </>
                ) : (
                  metric.used
                )}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  metric.unlimited
                    ? 'bg-[#22c55e]/80'
                    : metric.nearLimit
                      ? 'bg-[#38bdf8]'
                      : metric.id === 'monthly_credits' || metric.id === 'ai_runs'
                        ? 'bg-[#ffffff]/80'
                        : 'bg-white/45'
                }`}
                style={{ width: `${metric.percent}%` }}
              />
            </div>
            <p className="text-[11px] text-[#8a8f98]">
              {metric.id === 'monthly_credits' || metric.id === 'topup_credits'
                ? authState.isUnlimitedOwner
                  ? t('workspace:usageCard.unlimitedOwnerDesc')
                  : t('workspace:planUsage.neverExpireDrainedOnlyAfter')
                : metric.id === 'ai_runs'
                  ? t('workspace:auto.resetsDailyCoversScriptsVoice')
                  : isGuestSession
                    ? t('workspace:auto.freeAccountUnlocksUpTo')
                    : t('workspace:auto.syncedAcrossYourStudioPipeline')}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};

