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
        aria-label="Video production goal and runtime tracker"
        data-testid="calendar-volume-dashboard"
        data-collapsed="true"
        className="min-w-0"
      >
        <button
          type="button"
          data-testid="production-tracker-pill-toggle"
          aria-expanded={false}
          onClick={() => setIsExpanded(true)}
          className="w-full flex items-center justify-between gap-2 min-h-[44px] md:min-h-[36px] px-3.5 py-2 rounded-xl bg-[#0D1418] hover:bg-[#111B21] border border-white/[0.08] hover:border-[#E89D3C]/40 transition-colors cursor-pointer text-left min-w-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            <Target className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" aria-hidden="true" />
            <span className="font-mono text-xs tabular-nums text-[#E2EBEE] truncate">
              Goal: {productionSettings.videosDone}/{productionSettings.videoGoalTarget}
              <span className="text-[#4B606B] mx-1.5">·</span>
              {summary.activeScriptCount} {summary.activeScriptCount === 1 ? 'script' : 'scripts'}
              <span className="text-[#4B606B] mx-1.5">·</span>
              <span className="text-[#F28C28]">{streakWeeks}w streak</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8CA0AB] shrink-0 whitespace-nowrap">
            <span className="hidden sm:inline">Tracker</span>
            <ChevronDown className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Video production goal and runtime tracker"
      data-testid="calendar-volume-dashboard"
      data-collapsed="false"
      className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-md bg-[#111B21] border border-[#24353F] flex items-center justify-center shrink-0">
            <Target className="w-4 h-4 text-[#F28C28]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
              {productionSettings.seriesModeEnabled
                ? `Series Mode ON (${productionSettings.seriesTotal}-Day Series)`
                : 'Video Production Tracker'}
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#F1F5F6] leading-snug">
              Manual Video Goal &amp; Script Runtime
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-[#8CA0AB]">
            {goalProgress.statusLabel} · {goalProgress.percent}% of goal
          </span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open studio settings"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>Settings</span>
            </button>
          )}
          {summary.breakdown.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBreakdown((prev) => !prev)}
              aria-expanded={showBreakdown}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md transition-colors cursor-pointer"
            >
              <span>Breakdown</span>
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
            aria-label="Collapse production tracker"
            onClick={() => setIsExpanded(false)}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 text-xs font-medium text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md transition-colors cursor-pointer"
          >
            <span>Collapse</span>
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 4-Column Tabular Telemetry Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 pt-3 border-t border-[#1A2830]">
        {/* Card 1: Manual Videos Done / Goal */}
        <div
          data-testid="video-goal-card"
          className="bg-[#090F13] border border-[#1A2830] rounded-md px-3.5 py-3 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">
              Videos Done / Goal
            </span>
            {onUpdateProductionSettings && (
              <div className="inline-flex items-center gap-1.5 md:gap-1">
                <button
                  type="button"
                  data-testid="calendar-videos-decrement-btn"
                  aria-label="Decrease videos done count"
                  onClick={() =>
                    updateSettingsField('videosDone', Math.max(0, productionSettings.videosDone - 1))
                  }
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-2 md:p-1 text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] rounded-lg md:rounded cursor-pointer"
                >
                  <Minus className="w-4 h-4 md:w-3 md:h-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="calendar-videos-increment-btn"
                  aria-label="Increase videos done count"
                  onClick={() =>
                    updateSettingsField(
                      'videosDone',
                      Math.min(9999, productionSettings.videosDone + 1)
                    )
                  }
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-2 md:p-1 text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg md:rounded cursor-pointer"
                >
                  <Plus className="w-4 h-4 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {onUpdateProductionSettings ? (
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <label htmlFor="tracker-videos-done" className="sr-only">
                Videos completed manually
              </label>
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
                className="w-16 px-2 py-0.5 text-lg font-semibold text-[#F28C28] bg-[#0D1418] border border-[#24353F] focus:border-[#2BB3C0] rounded focus:outline-none"
              />
              <span className="text-sm text-[#6D828D]">/</span>
              <label htmlFor="tracker-video-goal" className="sr-only">
                Target video goal
              </label>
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
                className="w-16 px-2 py-0.5 text-lg font-semibold text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] focus:border-[#2BB3C0] rounded focus:outline-none"
              />
            </div>
          ) : (
            <div className="font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#F28C28]">
              {goalProgress.done}{' '}
              <span className="text-sm font-normal text-[#6D828D]">/ {goalProgress.goal}</span>
            </div>
          )}

          <div className="text-[11px] font-mono tabular-nums text-[#8CA0AB]">
            {goalProgress.remaining === 0
              ? 'Target reached'
              : `${goalProgress.remaining} left to make`}
            {goalProgress.postedInAppCount > 0 ? ` · ${goalProgress.postedInAppCount} posted here` : ''}
          </div>
        </div>

        {/* Card 2: Saved Scripts */}
        <div className="bg-[#090F13] border border-[#1A2830] rounded-md px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">
            Scripts in Studio
          </div>
          <div
            data-testid="calendar-active-count"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#F1F5F6]"
          >
            {summary.activeScriptCount}
            <span className="text-sm font-normal text-[#6D828D]">
              {' '}
              {summary.activeScriptCount === 1 ? 'draft' : 'drafts'}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8CA0AB]">
            Total runtime ~{formatDurationCompact(summary.totalEstimatedSeconds)}
          </div>
        </div>

        {/* Card 3: Avg Script Runtime */}
        <div className="bg-[#090F13] border border-[#1A2830] rounded-md px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">
            Avg. Script Runtime
          </div>
          <div
            data-testid="calendar-total-duration"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#2BB3C0]"
          >
            {formatDurationCompact(summary.averageScriptSeconds)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8CA0AB]">
            Target avg ~{summary.averageTargetSeconds}s / script
          </div>
        </div>

        {/* Card 4: Total Spoken Copy */}
        <div className="bg-[#090F13] border border-[#1A2830] rounded-md px-3.5 py-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">
            Total Spoken Copy
          </div>
          <div
            data-testid="calendar-total-words"
            className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#F1F5F6]"
          >
            {summary.totalSpokenWords.toLocaleString()}
            <span className="text-sm font-normal text-[#6D828D]"> words</span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#8CA0AB]">
            {summary.onTargetCount} on-pace · {summary.shortCount + summary.longCount} to tune
          </div>
        </div>
      </div>

      {/* Video Goal Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[#A2B3BC]">
            <Target className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            Video Goal Progress: {goalProgress.done} / {goalProgress.goal} ({goalProgress.percent}%)
          </span>
          <span className="text-[#7D939E]">
            {goalProgress.remaining > 0
              ? `${goalProgress.remaining} ${goalProgress.remaining === 1 ? 'video' : 'videos'} remaining`
              : 'Video goal completed'}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Manual video goal completion progress"
          aria-valuenow={goalProgress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full bg-[#070B0E] border border-[#1C2A32] rounded-sm overflow-hidden"
        >
          <div
            className="h-full bg-gradient-to-r from-[#F28C28] to-[#2BB3C0] transition-all duration-300"
            style={{ width: `${Math.max(goalProgress.done > 0 ? 3 : 0, goalProgress.percent)}%` }}
          />
        </div>
        {consistencyStats && (
          <div
            data-testid="calendar-weekly-streak"
            className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#8CA0AB]"
          >
            <span className="inline-flex items-center gap-1.5 text-[#E2EBEE]">
              <Flame
                className={`w-3.5 h-3.5 ${
                  consistencyStats.weekStreak > 0 ? 'text-[#F28C28]' : 'text-[#5B707B]'
                }`}
                aria-hidden="true"
              />
              Weekly Consistency Streak:{' '}
              <strong className="text-[#F28C28]">
                {consistencyStats.weekStreak}{' '}
                {consistencyStats.weekStreak === 1 ? 'week' : 'weeks'}
              </strong>
            </span>
            <span>
              {consistencyStats.sprintsThisWeek}{' '}
              {consistencyStats.sprintsThisWeek === 1 ? 'focus sprint' : 'focus sprints'} this week ·{' '}
              {consistencyStats.postedScriptsCount} posted ·{' '}
              {consistencyStats.bangerCount}{' '}
              {consistencyStats.bangerCount === 1 ? 'banger logged' : 'bangers logged'}
            </span>
          </div>
        )}
      </div>

      {/* Optional Per-Script Duration Breakdown */}
      {showBreakdown && summary.breakdown.length > 0 && (
        <div className="pt-3 border-t border-[#1A2830] space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">
            Scripts by Estimated Runtime (Click to Open)
          </div>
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
                    : 'text-[#FBBF24]';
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
                      {productionSettings.seriesModeEnabled ? `Day ${item.dayNumber} · ` : ''}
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
