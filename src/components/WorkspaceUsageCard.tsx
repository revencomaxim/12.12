import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Clock, ShieldCheck, Sparkles } from 'lucide-react';
import {
  computeWorkspaceUsageSnapshot,
  DAILY_USAGE_STORAGE_KEY,
  formatGuestRemainingDuration,
  readDailyWorkspaceAiRuns,
} from '../utils/workspaceUsageMeter';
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

  const snapshot = computeWorkspaceUsageSnapshot({
    isGuest: isGuestSession,
    aiRunsToday,
    scriptsCount,
    guestRemainingMs,
  });

  const remainingLabel = isGuestSession
    ? formatGuestRemainingDuration(guestRemainingMs)
    : null;

  if (variant === 'compact') {
    return (
      <div
        data-testid="workspace-usage-card-compact"
        className="rounded-xl bg-[#0B0D10]/85 border border-white/[0.07] p-2.5 mb-2 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#E2E8F0] truncate">
            {snapshot.tierLabel}
          </span>
          {remainingLabel ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-[#38bdf8] shrink-0">
              <Clock className="w-3 h-3" aria-hidden="true" />
              {remainingLabel}{t('workspace:usageCard.left')}</span>
          ) : isGuestSession ? (
            <span className="text-[10px] font-mono text-[#38bdf8] shrink-0">{t('workspace:usageCard.local')}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400 shrink-0">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />{t('workspace:usageCard.synced')}</span>
          )}
        </div>

        {/* Hairline usage meters */}
        <div className="space-y-1.5">
          {snapshot.metrics.map((metric) => (
            <div key={metric.id}>
              <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-1">
                <span className="truncate">{metric.label}</span>
                <span className="font-mono tabular-nums text-[#E2E8F0] shrink-0 ml-2">
                  {metric.used}/{metric.limit}
                </span>
              </div>
              <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    metric.nearLimit
                      ? 'bg-[#38bdf8]'
                      : metric.id === 'ai_runs'
                        ? 'bg-[#38bdf8]/80'
                        : 'bg-white/40'
                  }`}
                  style={{ width: `${metric.percent}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {snapshot.shouldPromptAccountUpgrade && onUpgradeOrSignIn ? (
          <button
            type="button"
            data-testid="usage-compact-upgrade-btn"
            onClick={onUpgradeOrSignIn}
            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-[11px] font-semibold transition-colors cursor-pointer"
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
      className="rounded-3xl bg-[#10141A]/95 md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-white/[0.08] p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#64748B]">{t('workspace:usageCard.planAmpUsage')}</div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-base font-semibold text-[#F8FAFC]">{snapshot.tierLabel}</h3>
            {remainingLabel && (
              <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#38bdf8]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {remainingLabel}{t('workspace:usageCard.left')}</span>
            )}
          </div>
          <p className="text-xs text-[#94A3B8] max-w-xl">
            {isGuestSession
              ? snapshot.upgradeSubtext
              : 'Your Creator DNA, saved scripts, and daily AI workspace allowance stay synced automatically.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {snapshot.shouldPromptAccountUpgrade && onUpgradeOrSignIn && (
            <button
              type="button"
              data-testid="usage-full-upgrade-btn"
              onClick={onUpgradeOrSignIn}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('workspace:usageCard.keepWorkspaceFree')}</span>
            </button>
          )}
          {onOpenPlanDetails && (
            <button
              type="button"
              onClick={onOpenPlanDetails}
              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl border border-white/[0.1] bg-white/[0.03] hover:border-white/25 text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
            >
              <span>{t('workspace:usageCard.usageDetails')}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {snapshot.metrics.map((metric) => (
          <div
            key={metric.id}
            className="rounded-2xl bg-[#07090D] border border-white/[0.07] p-3.5 space-y-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-[#94A3B8]">{metric.label}</span>
              <span className="text-sm font-mono font-semibold tabular-nums text-[#F8FAFC]">
                {metric.used}{' '}
                <span className="text-xs font-normal text-[#64748B]">/ {metric.limit}</span>
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  metric.nearLimit
                    ? 'bg-[#38bdf8]'
                    : metric.id === 'ai_runs'
                      ? 'bg-sky-400/80'
                      : 'bg-white/45'
                }`}
                style={{ width: `${metric.percent}%` }}
              />
            </div>
            <p className="text-[11px] text-[#64748B]">
              {metric.id === 'ai_runs'
                ? 'Resets daily · covers scripts, Voice DNA passes, and AI Agent runs.'
                : isGuestSession
                  ? 'Free account unlocks up to 250 synced scripts across desktop & mobile.'
                  : 'Synced across your Studio, Pipeline, and On-Set Filming Mode.'}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};
