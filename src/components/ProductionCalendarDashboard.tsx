import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  Minus,
  Plus,
  Settings,
  Target,
} from 'lucide-react';
import type { ProductionSettings, ScriptBlueprint } from '../types/script';
import {
  calculateCalendarVolumeSummary,
  formatDurationCompact,
} from '../utils/calendarVolumeUtils';
import {
  computeVideoGoalProgress,
  DEFAULT_PRODUCTION_SETTINGS,
  getScriptStage,
  getStageMeta,
  type WeeklyConsistencyStats,
} from '../utils/workflowUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatNumber } from '../i18n/formatters';

interface ProductionCalendarDashboardProps {
  scripts: ScriptBlueprint[];
  activeScriptId: string;
  onSelectScript: (id: string) => void;
  defaultTargetSeconds?: number;
  consistencyStats?: WeeklyConsistencyStats;
  productionSettings?: ProductionSettings;
  onUpdateProductionSettings?: (next: ProductionSettings) => void;
  onOpenSettings?: () => void;
  /** When true (default), renders a sleek 1-line status pill above the fold that expands on click */
  defaultCollapsed?: boolean;
}

export const ProductionCalendarDashboard: React.FC<ProductionCalendarDashboardProps> = ({
  scripts,
  activeScriptId,
  onSelectScript,
  defaultTargetSeconds = 40,
  consistencyStats,
  productionSettings = DEFAULT_PRODUCTION_SETTINGS,
  onUpdateProductionSettings,
  onOpenSettings,
  defaultCollapsed = true,
}) => {
  useRequireNamespace('explore');
  const { t, language } = useLanguage();
  const [isExpanded, setIsExpanded] = useState(!defaultCollapsed);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const summary = useMemo(
    () =>
      calculateCalendarVolumeSummary(scripts, {
        calendarDays: productionSettings.videoGoalTarget || 30,
        defaultSecondsPerDay: defaultTargetSeconds,
      }),
    [scripts, productionSettings.videoGoalTarget, defaultTargetSeconds]
  );

  const goalProgress = useMemo(
    () => computeVideoGoalProgress(productionSettings, scripts),
    [productionSettings, scripts]
  );

  const updateSettingsField = <K extends keyof ProductionSettings>(
    key: K,
    value: ProductionSettings[K]
  ) => {
    onUpdateProductionSettings?.({ ...productionSettings, [key]: value });
  };

  const streakWeeks = consistencyStats?.weekStreak ?? 0;

  if (!isExpanded) {
    return (
      <section
        aria-label={t('explore:productionCalendar.videoProductionGoalAndRuntimeTracker')}
        data-testid="calendar-volume-dashboard"
        data-collapsed="true"
        className="min-w-0"
      >
        <button
          type="button"
          data-testid="production-tracker-pill-toggle"
          aria-expanded={false}
          onClick={() => setIsExpanded(true)}
          className="w-full flex items-center justify-between gap-2 min-h-[44px] md:min-h-[36px] px-3.5 py-2 rounded-xl bg-[#111215] hover:bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] transition-colors cursor-pointer text-left min-w-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            <Target className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
            <span className="font-mono text-xs tabular-nums text-[#d0d6e0] truncate">{t('explore:productionCalendar.goal')}{' '}{productionSettings.videosDone}/{productionSettings.videoGoalTarget}
              <span className="text-[#8a8f98]/50 mx-1.5">·</span>
              {t('explore:productionCalendar.scriptsCount', { count: summary.activeScriptCount })}
              <span className="text-[#8a8f98]/50 mx-1.5">·</span>
              <span className="text-[#22c55e]">{streakWeeks}{' '}{t('explore:productionCalendar.wStreak')}</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8a8f98] shrink-0 whitespace-nowrap">
            <span className="hidden sm:inline">{t('explore:productionCalendar.tracker')}</span>
            <ChevronDown className="w-4 h-4 text-[#8a8f98]" aria-hidden="true" />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label={t('explore:productionCalendar.videoProductionGoalAndRuntimeTracker')}
      data-testid="calendar-volume-dashboard"
      data-collapsed="false"
      className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#191a1f] border border-white/[0.09] flex items-center justify-center shrink-0">
            <Target className="w-4 h-4 text-[#f7f8f8]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
              {productionSettings.seriesModeEnabled
                ? t('explore:auto.seriesModeOnDaySeries', { v1: productionSettings.seriesTotal })
                : t('explore:auto.videoProductionTracker')}
            </div>
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-tight text-[#f7f8f8] leading-snug">{t('explore:productionCalendar.manualVideoGoalScriptRuntime')}{' '}</h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-[#8a8f98]">
            {goalProgress.statusLabel} · {goalProgress.percent}{t('explore:productionCalendar.ofGoal')}{' '}</span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={t('explore:productionCalendar.openStudioSettings')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#d0d6e0] bg-[#191a1f] hover:text-[#f7f8f8] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-[#8a8f98]" aria-hidden="true" />
              <span>{t('explore:productionCalendar.settings')}</span>
            </button>
          )}
          {summary.breakdown.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBreakdown((prev) => !prev)}
              aria-expanded={showBreakdown}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#d0d6e0] bg-[#191a1f] hover:text-[#f7f8f8] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors cursor-pointer"
            >
              <span>{t('explore:productionCalendar.breakdown')}</span>
              {showBreakdown ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="production-tracker-pill-toggle"
            aria-expanded={true}
            aria-label={t('explore:productionCalendar.collapseProductionTracker')}
            onClick={() => setIsExpanded(false)}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-lg transition-colors cursor-pointer"
          >
            <span>{t('explore:productionCalendar.collapse')}</span>
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 4-Column Tabular Telemetry Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 pt-3 border-t border-white/[0.08]">
        {/* Card 1: Manual Videos Done / Goal */}
        <div
          data-testid="video-goal-card"
          className="bg-[#08090a] border border-white/[0.09] rounded-lg px-3.5 py-3 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('explore:productionCalendar.videosDoneGoal')}{' '}</span>
            {onUpdateProductionSettings && (
              <div className="inline-flex items-center gap-1.5 md:gap-1">
                <button
                  type="button"
                  data-testid="calendar-videos-decrement-btn"
                  aria-label={t('explore:productionCalendar.decreaseVideosDoneCount')}
                  onClick={() =>
                    updateSettingsField('videosDone', Math.max(0, productionSettings.videosDone - 1))
                  }
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-2 md:p-1 text-[#d0d6e0] hover:text-[#f7f8f8] bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] rounded-lg md:rounded cursor-pointer"
                >
                  <Minus className="w-4 h-4 md:w-3 md:h-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="calendar-videos-increment-btn"
                  aria-label={t('explore:productionCalendar.increaseVideosDoneCount')}
                  onClick={() =>
                    updateSettingsField(
                      'videosDone',
                      Math.min(9999, productionSettings.videosDone + 1)
                    )
                  }
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-2 md:p-1 text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg md:rounded cursor-pointer"
                >
                  <Plus className="w-4 h-4 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {onUpdateProductionSettings ? (
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <label htmlFor="tracker-videos-done" className="sr-only">{t('explore:productionCalendar.videosCompletedManually')}{' '}</label>
              <input
                id="tracker-videos-done"
                type="number"
                min={0}
                max={9999}
                inputMode="numeric"
                value={productionSettings.videosDone}
                onChange={(e) =>
                  updateSettingsField(
                    'videosDone',
                    Math.max(0, Math.min(9999, Number(e.target.value) || 0))
                  )
                }
                className="w-16 px-2 py-0.5 text-lg font-semibold text-[#f7f8f8] bg-[#191a1f] border border-white/[0.12] focus:border-[#7c3aed] rounded focus:outline-none"
              />
              <span className="text-sm text-[#8a8f98]">/</span>
              <label htmlFor="tracker-video-goal" className="sr-only">{t('explore:productionCalendar.targetVideoGoal')}{' '}</label>
              <input
                id="tracker-video-goal"
                type="number"
                min={1}
                max={9999}
                inputMode="numeric"
                value={productionSettings.videoGoalTarget}
                onChange={(e) =>
                  updateSettingsField(
                    'videoGoalTarget',
                    Math.max(1, Math.min(9999, Number(e.target.value) || 1))
                  )
                }
                className="w-16 px-2 py-0.5 text-lg font-semibold text-[#f7f8f8] bg-[#191a1f] border border-white/[0.12] focus:border-[#7c3aed] rounded focus:outline-none"
              />
            </div>
          ) : (
            <div className="font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#f7f8f8]">
              {goalProgress.done}{' '}
              <span className="text-sm font-normal text-[#8a8f98]">/ {goalProgress.goal}</span>
            </div>
          )}

          <div className="text-[11px] font-mono tabular-nums text-[#8a8f98]">
            {goalProgress.remaining === 0
              ? t('explore:auto.targetReached')
              : t('explore:auto.leftToMake', { v1: goalProgress.remaining })}
            {goalProgress.postedInAppCount > 0 ? t('explore:auto.postedHere', { v1: goalProgress.postedInAppCount }) : ''}
          </div>
        </div>

        {/* Card 2: Saved Scripts */}
        <div className="bg-[#08090a] border border-white/[0.09] rounded-lg px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('explore:productionCalendar.scriptsInStudio')}{' '}</div>
          <div
            data-testid="calendar-active-count"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#f7f8f8]"
          >
            {t('explore:productionCalendar.draftsCount', { count: summary.activeScriptCount })}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8a8f98]">{t('explore:productionCalendar.totalRuntime')}{formatDurationCompact(summary.totalEstimatedSeconds)}
          </div>
        </div>

        {/* Card 3: Avg Script Runtime */}
        <div className="bg-[#08090a] border border-white/[0.09] rounded-lg px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('explore:productionCalendar.avgScriptRuntime')}{' '}</div>
          <div
            data-testid="calendar-total-duration"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#f7f8f8]"
          >
            {formatDurationCompact(summary.averageScriptSeconds)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8a8f98]">{t('explore:productionCalendar.targetAvg')}{summary.averageTargetSeconds}{t('explore:productionCalendar.sScript')}{' '}</div>
        </div>

        {/* Card 4: Total Spoken Copy */}
        <div className="bg-[#08090a] border border-white/[0.09] rounded-lg px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('explore:productionCalendar.totalSpokenCopy')}{' '}</div>
          <div
            data-testid="calendar-total-words"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#f7f8f8]"
          >
            {formatNumber(summary.totalSpokenWords, language)}
            <span className="text-sm font-normal text-[#8a8f98]">{' '}{t('explore:productionCalendar.words')}</span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8a8f98]">
            {summary.onTargetCount}{' '}{t('explore:productionCalendar.onPace')}{' '}{summary.shortCount + summary.longCount}{' '}{t('explore:productionCalendar.toTune')}{' '}</div>
        </div>
      </div>

      {/* Video Goal Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[#d0d6e0]">
            <Target className="w-3.5 h-3.5 text-[#22c55e]" aria-hidden="true" />{t('explore:productionCalendar.videoGoalProgress')}{' '}{goalProgress.done} / {goalProgress.goal} ({goalProgress.percent}%)
          </span>
          <span className="text-[#8a8f98]">
            {goalProgress.remaining > 0
              ? t('explore:productionCalendar.videosRemaining', { count: goalProgress.remaining })
              : t('explore:productionCalendar.videoGoalCompleted')}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={t('explore:productionCalendar.manualVideoGoalCompletionProgress')}
          aria-valuenow={goalProgress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full bg-[#08090a] border border-white/[0.09] rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-[#22c55e] transition-all duration-300"
            style={{ width: `${Math.max(goalProgress.done > 0 ? 3 : 0, goalProgress.percent)}%` }}
          />
        </div>
        {consistencyStats && (
          <div
            data-testid="calendar-weekly-streak"
            className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#8a8f98]"
          >
            <span className="inline-flex items-center gap-1.5 text-[#d0d6e0]">
              <Flame
                className={`w-3.5 h-3.5 ${
                  consistencyStats.weekStreak > 0 ? 'text-[#22c55e]' : 'text-[#8a8f98]'
                }`}
                aria-hidden="true"
              />{t('explore:productionCalendar.weeklyConsistencyStreak')}{' '}
              <strong className="text-[#22c55e]">
                {t('explore:productionCalendar.weeksCount', { count: consistencyStats.weekStreak })}
              </strong>
            </span>
            <span>
              {t('explore:productionCalendar.sprintsThisWeekCount', { count: consistencyStats.sprintsThisWeek })}{' '}
              · {consistencyStats.postedScriptsCount}{' '}{t('explore:productionCalendar.posted')}{' '}
              · {t('explore:productionCalendar.bangersLoggedCount', { count: consistencyStats.bangerCount })}
            </span>
          </div>
        )}
      </div>

      {/* Optional Per-Script Duration Breakdown */}
      {showBreakdown && summary.breakdown.length > 0 && (
        <div className="pt-3 border-t border-[#1A2830] space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">{t('explore:productionCalendar.scriptsByEstimatedRuntimeClickTo')}{' '}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
            {summary.breakdown.map((item) => {
              const matchedScript = scripts.find((s) => s.id === item.id);
              const stageLabel = matchedScript
                ? getStageMeta(getScriptStage(matchedScript)).shortLabel
                : 'Script';
              const isCurrent = item.id === activeScriptId;
              const pacingColor =
                item.pacingStatus === 'on-target'
                  ? 'text-[#34D399]'
                  : item.pacingStatus === 'long'
                    ? 'text-[#F87171]'
                    : 'text-[#7dd3fc]';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectScript(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#121E25] border-[#2BB3C0]'
                      : 'bg-[#090F13] border-[#1A2830] hover:border-[#2C404C]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono tabular-nums text-[#2BB3C0]">
                      {productionSettings.seriesModeEnabled ? t('explore:auto.day', { v1: item.dayNumber }) : ''}
                      {stageLabel}
                    </div>
                    <div className="text-xs font-medium text-[#E2EBEE] truncate">
                      {item.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className={`text-xs font-semibold ${pacingColor}`}>
                      ~{formatDurationCompact(item.estimatedSeconds)}
                    </div>
                    <div className="text-[10px] text-[#6D828D]">
                      {item.spokenWords}w / ~{item.targetSeconds}s
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
