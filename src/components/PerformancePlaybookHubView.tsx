import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bookmark,
  CheckCircle2,
  FileText,
  Flame,
  Plus,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { ScriptBlueprint, ScriptPerformanceLog } from '../types/script';
import { getScriptStage } from '../utils/workflowUtils';
import {
  computePerformancePlaybookAnalytics,
  formatCompactMetric,
} from '../utils/performancePlaybookModel';
import { PostPublishCheckinModal } from './PostPublishCheckinModal';
import { HeartLoopPanel } from './HeartLoopPanel';

export interface PerformancePlaybookHubViewProps {
  scripts: ScriptBlueprint[];
  userId?: string | null;
  activeProfileId?: string;
  igPulseHandle?: string | null;
  isSyncingIgPulse?: boolean;
  onSyncIgPulseNow?: () => void;
  lastAutoSyncSummary?: string | null;
  onSaveScriptPerformanceLog: (script: ScriptBlueprint, log: ScriptPerformanceLog) => void;
  onOpenScript: (scriptId: string) => void;
  onOpenQuickCreateScript?: () => void;
  onDraftNextScriptFromWinner?: (params: {
    hookPattern: string;
    topicHint: string;
    winningRule: string;
  }) => void;
}

function formatStagePill(stage: string): { label: string; className: string } {
  switch (stage) {
    case 'posted':
      return {
        label: 'Posted',
        className: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
      };
    case 'edited':
      return {
        label: 'Edited',
        className: 'bg-[#2BB3C0]/15 border-[#2BB3C0]/35 text-[#7DE3ED]',
      };
    case 'shot':
      return {
        label: 'Filmed',
        className: 'bg-amber-500/15 border-[#E89D3C]/40 text-[#F5B153]',
      };
    default:
      return {
        label: 'Scripted',
        className: 'bg-white/[0.06] border-white/[0.1] text-[#94A3B8]',
      };
  }
}

export const PerformancePlaybookHubView: React.FC<PerformancePlaybookHubViewProps> = ({
  scripts,
  userId,
  activeProfileId,
  igPulseHandle,
  isSyncingIgPulse,
  onSyncIgPulseNow,
  lastAutoSyncSummary,
  onSaveScriptPerformanceLog,
  onOpenScript,
  onOpenQuickCreateScript,
  onDraftNextScriptFromWinner,
}) => {
  const [checkinScript, setCheckinScript] = useState<ScriptBlueprint | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const activeScripts = useMemo(() => scripts.filter((s) => !s.archived), [scripts]);
  const autoSyncedScriptsCount = useMemo(
    () =>
      activeScripts.filter(
        (s) =>
          s.performanceLog?.metricsSource === 'instagram_auto_sync' ||
          Boolean(s.performanceLog?.autoSyncedAt)
      ).length,
    [activeScripts]
  );
  const analytics = useMemo(
    () => computePerformancePlaybookAnalytics(activeScripts),
    [activeScripts]
  );

  const maxHookAvgViews = useMemo(
    () => Math.max(1, ...analytics.hookLeaderboard.map((h) => h.avgViews)),
    [analytics.hookLeaderboard]
  );
  const maxFormatAvgViews = useMemo(
    () => Math.max(1, ...analytics.formatLeaderboard.map((f) => f.avgViews)),
    [analytics.formatLeaderboard]
  );

  const handleOpenLogResult = () => {
    if (analytics.pendingCheckinScripts.length === 1 && activeScripts.length === 1) {
      setCheckinScript(analytics.pendingCheckinScripts[0]);
      setPickerOpen(false);
      return;
    }
    if (activeScripts.length === 1) {
      setCheckinScript(activeScripts[0]);
      setPickerOpen(false);
      return;
    }
    setPickerOpen((prev) => !prev);
  };

  return (
    <section
      data-testid="performance-playbook-hub"
      className="max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-3 pb-24 sm:pb-12 space-y-5 overflow-x-hidden"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 rounded-2xl bg-[#11151B] border border-white/[0.08] p-4 sm:p-5">
        <div className="min-w-0 space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.09em] text-[#E89D3C]">
            <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Post-Publish Feedback Loop</span>
          </div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Results &amp; Winning Hooks
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8] max-w-2xl leading-relaxed">
            Log real performance in 10 seconds to rank which hooks and video formats drive views,
            saves, and followers — and automatically sharpen your AI Playbook.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onDraftNextScriptFromWinner && (
            <button
              type="button"
              data-testid="performance-draft-next-script-btn"
              onClick={() => {
                const topHook = analytics.hookLeaderboard[0];
                const topBreakout = analytics.topBreakouts[0];
                const topSignal = analytics.synthesizedTakeaways[0];
                onDraftNextScriptFromWinner({
                  hookPattern: topHook?.pattern || topBreakout?.hookPattern || 'Proven Breakout Hook',
                  topicHint: topBreakout?.script.title
                    ? `Follow-up sequel to "${topBreakout.script.title}" using ${topHook?.pattern || 'winning hook'}`
                    : `New high-retention reel using ${topHook?.pattern || 'our top winning hook'}`,
                  winningRule:
                    topSignal ||
                    topBreakout?.log.lesson ||
                    'Double down on the highest-performing Beat 1 opener and tight pacing.',
                });
              }}
              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-[#E89D3C]/15 border border-[#E89D3C]/40 text-[#F8C27A] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E89D3C]" aria-hidden="true" />
              <span>Draft Next Script from Winners</span>
            </button>
          )}
          {activeScripts.length > 0 ? (
            <button
              type="button"
              data-testid="results-log-new-btn"
              onClick={handleOpenLogResult}
              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Log Video Result</span>
            </button>
          ) : (
            onOpenQuickCreateScript && (
              <button
                type="button"
                data-testid="results-empty-create-btn"
                onClick={onOpenQuickCreateScript}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create First Script (60s)</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Inline Script Picker Drawer when clicking Log Video Result with multiple scripts */}
      {pickerOpen && activeScripts.length > 0 && (
        <div
          data-testid="results-script-picker"
          className="rounded-2xl bg-[#10151C] border border-[#E89D3C]/35 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                Pick a script to log post-publish results
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Posted and filmed scripts appear first, or update any previously logged video.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label="Close picker"
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {activeScripts.slice(0, 9).map((script) => {
              const stage = formatStagePill(getScriptStage(script));
              const hasLog = Boolean(
                script.performanceLog &&
                  script.performanceLog.outcome &&
                  script.performanceLog.outcome !== 'untested'
              );
              return (
                <button
                  key={script.id}
                  type="button"
                  onClick={() => {
                    setCheckinScript(script);
                    setPickerOpen(false);
                  }}
                  className="p-3 rounded-xl bg-[#0B0E11] border border-white/[0.08] hover:border-[#E89D3C]/45 text-left transition-colors cursor-pointer space-y-1.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono ${stage.className}`}
                    >
                      {stage.label}
                    </span>
                    {hasLog && (
                      <span className="text-[10px] font-mono text-[#E89D3C]">Update Result</span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-[#F8FAFC] truncate">
                    {script.title || 'Untitled Script'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4-Card KPI Strip */}
      <div
        data-testid="results-kpi-strip"
        className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
      >
        <div className="rounded-2xl bg-[#11151B] border border-white/[0.08] p-3.5 sm:p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
            <span>Logged Videos</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#E89D3C]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {analytics.loggedCount}
          </div>
          <p className="text-[11px] text-[#64748B]">
            {analytics.pendingCheckinScripts.length} awaiting check-in
          </p>
        </div>

        <div className="rounded-2xl bg-[#11151B] border border-white/[0.08] p-3.5 sm:p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
            <span>Breakout Rate</span>
            <Flame className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-300">
            {analytics.loggedCount > 0 ? `${analytics.breakoutRatePct}%` : '—'}
          </div>
          <p className="text-[11px] text-[#64748B]">
            {analytics.breakoutCount} breakout · {analytics.solidCount} solid · {analytics.flopCount}{' '}
            flop
          </p>
        </div>

        <div className="rounded-2xl bg-[#11151B] border border-white/[0.08] p-3.5 sm:p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
            <span>Avg Views / Post</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#E89D3C]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {analytics.avgViews > 0 ? formatCompactMetric(analytics.avgViews) : '—'}
          </div>
          <p className="text-[11px] text-[#64748B]">
            {analytics.totalViews > 0
              ? `${formatCompactMetric(analytics.totalViews)} total logged views`
              : 'Add view counts to benchmark'}
          </p>
        </div>

        <div className="rounded-2xl bg-[#11151B] border border-white/[0.08] p-3.5 sm:p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
            <span>Growth &amp; Saves</span>
            <Users className="w-3.5 h-3.5 text-[#7DE3ED]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {analytics.totalFollowers > 0 ? `+${formatCompactMetric(analytics.totalFollowers)}` : '—'}
          </div>
          <p className="text-[11px] text-[#64748B]">
            {formatCompactMetric(analytics.totalSaves)} saves ·{' '}
            {formatCompactMetric(analytics.totalShares)} shares
          </p>
        </div>
      </div>

      {/* Phase 2 Auto-Learning Heart Loop: Live Active Brain Rules & IG Auto-Sync */}
      <HeartLoopPanel
        userId={userId}
        profileId={activeProfileId}
        igPulseHandle={igPulseHandle}
        isSyncingIgPulse={isSyncingIgPulse}
        onSyncIgPulseNow={onSyncIgPulseNow}
        autoSyncedScriptsCount={autoSyncedScriptsCount}
        lastAutoSyncSummary={lastAutoSyncSummary}
      />

      {/* Pending 10-Second Check-In Queue */}
      {analytics.pendingCheckinScripts.length > 0 && (
        <div
          data-testid="results-pending-queue"
          className="rounded-2xl bg-[#11151B] border border-[#E89D3C]/25 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                Ready for 10-Second Result Check-In
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Log how these videos performed so your Winning Hooks leaderboard updates live.
              </p>
            </div>
            <span className="text-[11px] font-mono text-[#F5B153] px-2 py-0.5 rounded bg-[#E89D3C]/15 border border-[#E89D3C]/30">
              {analytics.pendingCheckinScripts.length} pending
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {analytics.pendingCheckinScripts.slice(0, 6).map((script) => {
              const stage = formatStagePill(getScriptStage(script));
              return (
                <div
                  key={script.id}
                  className="rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3 flex flex-col justify-between gap-2.5 min-w-0"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono ${stage.className}`}
                      >
                        {stage.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenScript(script.id)}
                        className="text-[11px] text-[#94A3B8] hover:text-white cursor-pointer"
                      >
                        Open Script
                      </button>
                    </div>
                    <h3 className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                      {script.title || 'Untitled Script'}
                    </h3>
                  </div>

                  <button
                    type="button"
                    data-testid={`results-checkin-btn-${script.id}`}
                    onClick={() => setCheckinScript(script)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-lg bg-[#E89D3C]/15 hover:bg-[#E89D3C]/25 border border-[#E89D3C]/40 text-[#F5B153] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Log 10s Result</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Analytics Content vs Empty Onboarding */}
      {analytics.loggedCount === 0 ? (
        <div
          data-testid="results-empty-state"
          className="rounded-2xl border border-dashed border-white/[0.12] bg-[#11151B]/70 p-6 sm:p-8 text-center space-y-3"
        >
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-[#E89D3C]/15 border border-[#E89D3C]/35 text-[#E89D3C] mx-auto">
            <Trophy className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC]">
            Unlock your Winning Hooks &amp; Format Leaderboard
          </h2>
          <p className="text-xs sm:text-sm text-[#94A3B8] max-w-lg mx-auto leading-relaxed">
            {activeScripts.length > 0
              ? 'Log your first post-publish result above to see which hook styles and video formats outperform your baseline — and train your AI Playbook automatically.'
              : 'Create your first script, film & publish it, then log a 10-second check-in here to see exactly which hooks and formats drive views.'}
          </p>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            {activeScripts.length > 0 ? (
              <button
                type="button"
                onClick={handleOpenLogResult}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Log First Video Result</span>
              </button>
            ) : (
              onOpenQuickCreateScript && (
                <button
                  type="button"
                  onClick={onOpenQuickCreateScript}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>60s Reel → Script</span>
                </button>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Active Playbook Signals Banner */}
          {analytics.synthesizedTakeaways.length > 0 && (
            <div
              data-testid="results-playbook-takeaways"
              className="rounded-2xl bg-gradient-to-r from-[#171B22] via-[#14181F] to-[#1A1610] border border-[#E89D3C]/35 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.08em] text-[#F5B153]">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Active AI Playbook Signals</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {analytics.synthesizedTakeaways.map((signal, idx) => (
                  <div
                    key={`signal-${idx}`}
                    className="rounded-xl bg-[#0B0E11]/80 border border-white/[0.08] px-3 py-2.5 text-xs text-[#E2E8F0] leading-relaxed"
                  >
                    {signal}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Side-by-Side Leaderboards: Winning Hook Styles + Winning Formats */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Winning Hook Styles */}
            <div
              data-testid="results-hook-leaderboard"
              className="lg:col-span-7 rounded-2xl bg-[#11151B] border border-white/[0.08] p-4 sm:p-5 space-y-3.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
                    Winning Hook Styles
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    Ranked by average views &amp; breakout consistency from Beat 1 openers.
                  </p>
                </div>
                <Trophy className="w-4 h-4 text-[#E89D3C] shrink-0" aria-hidden="true" />
              </div>

              <div className="space-y-3">
                {analytics.hookLeaderboard.map((entry, idx) => {
                  const barPct =
                    entry.avgViews > 0
                      ? Math.max(10, Math.round((entry.avgViews / maxHookAvgViews) * 100))
                      : Math.max(12, entry.breakoutRatePct);
                  return (
                    <div
                      key={entry.pattern}
                      className="rounded-xl bg-[#0B0E11] border border-white/[0.07] p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#E89D3C]/15 border border-[#E89D3C]/35 text-[11px] font-mono font-semibold text-[#F5B153] shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                            {entry.pattern}
                          </span>
                          <span className="text-[11px] font-mono text-[#64748B]">
                            ({entry.count} {entry.count === 1 ? 'post' : 'posts'})
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                          {entry.avgViews > 0 && (
                            <span className="text-[#F8FAFC] font-semibold">
                              {formatCompactMetric(entry.avgViews)} avg
                            </span>
                          )}
                          {entry.liftVsBaselinePct !== 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] ${
                                entry.liftVsBaselinePct > 0
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {entry.liftVsBaselinePct > 0 ? '+' : ''}
                              {entry.liftVsBaselinePct}% vs avg
                            </span>
                          )}
                          <span className="text-emerald-300">{entry.breakoutRatePct}% hit</span>
                        </div>
                      </div>

                      <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className={`h-full rounded-full ${
                            idx === 0 ? 'bg-[#E89D3C]' : 'bg-[#2BB3C0]/80'
                          }`}
                        />
                      </div>

                      {entry.topHookExample && (
                        <p className="text-[11px] text-[#94A3B8] line-clamp-1">
                          Top opener: &ldquo;{entry.topHookExample}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Winning Video Formats */}
            <div
              data-testid="results-format-leaderboard"
              className="lg:col-span-5 rounded-2xl bg-[#11151B] border border-white/[0.08] p-4 sm:p-5 space-y-3.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
                    Winning Formats
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    Which filming styles convert reach into followers.
                  </p>
                </div>
                <BarChart3 className="w-4 h-4 text-[#7DE3ED] shrink-0" aria-hidden="true" />
              </div>

              <div className="space-y-3">
                {analytics.formatLeaderboard.map((entry, idx) => {
                  const barPct =
                    entry.avgViews > 0
                      ? Math.max(12, Math.round((entry.avgViews / maxFormatAvgViews) * 100))
                      : Math.max(14, entry.breakoutRatePct);
                  return (
                    <div
                      key={entry.formatLabel}
                      className="rounded-xl bg-[#0B0E11] border border-white/[0.07] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                          {entry.formatLabel}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-[#E89D3C] shrink-0">
                          {entry.avgViews > 0
                            ? `${formatCompactMetric(entry.avgViews)} avg`
                            : `${entry.breakoutRatePct}% hit`}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className={`h-full rounded-full ${
                            idx === 0 ? 'bg-emerald-400' : 'bg-[#E89D3C]/80'
                          }`}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B]">
                        <span>
                          {entry.count} {entry.count === 1 ? 'video' : 'videos'} ·{' '}
                          {entry.breakoutRatePct}% breakout
                        </span>
                        <span>+{formatCompactMetric(entry.totalFollowers)} followers</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Breakouts to Repeat vs Flop Guardrails */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              data-testid="results-breakouts-list"
              className="rounded-2xl bg-[#11151B] border border-emerald-500/20 p-4 sm:p-5 space-y-3 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <Flame className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
                    Breakouts to Repeat
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-emerald-300">
                  {analytics.topBreakouts.length}{' '}
                  {analytics.topBreakouts.length === 1 ? 'winner' : 'winners'}
                </span>
              </div>

              {analytics.topBreakouts.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4">
                  Log a Breakout video to lock in its hook blueprint and pacing rules here.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.topBreakouts.map((item) => (
                    <div
                      key={item.script.id}
                      className="rounded-xl bg-[#0B0E11] border border-white/[0.07] p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300">
                              {item.hookPattern}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] font-mono text-[#94A3B8]">
                              {item.formatLabel}
                            </span>
                          </div>
                          <h3 className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                            {item.script.title}
                          </h3>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          {item.views > 0 && (
                            <div className="text-xs font-semibold text-emerald-300">
                              {formatCompactMetric(item.views)} views
                            </div>
                          )}
                          {item.saves > 0 && (
                            <div className="inline-flex items-center gap-1 text-[10.5px] text-[#94A3B8]">
                              <Bookmark className="w-2.5 h-2.5 text-[#E89D3C]" aria-hidden="true" />
                              {formatCompactMetric(item.saves)}
                            </div>
                          )}
                        </div>
                      </div>
                      {item.log.lesson && (
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">
                          &ldquo;{item.log.lesson}&rdquo;
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1 border-t border-white/[0.05]">
                        <button
                          type="button"
                          onClick={() => setCheckinScript(item.script)}
                          className="text-[11px] text-[#94A3B8] hover:text-white cursor-pointer"
                        >
                          Edit Result
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenScript(item.script.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E89D3C] hover:text-[#F5B153] cursor-pointer"
                        >
                          <span>Inspect Script</span>
                          <ArrowRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              data-testid="results-guardrails-list"
              className="rounded-2xl bg-[#11151B] border border-rose-500/20 p-4 sm:p-5 space-y-3 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-rose-400" aria-hidden="true" />
                  <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
                    Flop Guardrails to Avoid
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-rose-300">
                  {analytics.recentGuardrails.length}{' '}
                  {analytics.recentGuardrails.length === 1 ? 'guardrail' : 'guardrails'}
                </span>
              </div>

              {analytics.recentGuardrails.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4">
                  No underperforming posts logged yet. When a video drops off early, log it here so
                  the AI avoids repeating that mistake.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.recentGuardrails.map((item) => (
                    <div
                      key={item.script.id}
                      className="rounded-xl bg-[#0B0E11] border border-white/[0.07] p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-400/30 text-[10px] font-mono text-rose-300">
                              {item.hookPattern}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] font-mono text-[#94A3B8]">
                              {item.formatLabel}
                            </span>
                          </div>
                          <h3 className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
                            {item.script.title}
                          </h3>
                        </div>
                        {item.views > 0 && (
                          <span className="text-xs font-mono tabular-nums text-rose-300 shrink-0">
                            {formatCompactMetric(item.views)} views
                          </span>
                        )}
                      </div>
                      {item.log.lesson && (
                        <p className="text-xs text-rose-200/90 leading-relaxed">
                          Avoid: {item.log.lesson}
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1 border-t border-white/[0.05]">
                        <button
                          type="button"
                          onClick={() => setCheckinScript(item.script)}
                          className="text-[11px] text-[#94A3B8] hover:text-white cursor-pointer"
                        >
                          Edit Result
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenScript(item.script.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
                        >
                          <FileText className="w-3 h-3" aria-hidden="true" />
                          <span>Rewrite Hook</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Embedded 10-Second Post-Publish Check-In Modal */}
      <PostPublishCheckinModal
        script={checkinScript}
        profileId={activeProfileId}
        onClose={() => setCheckinScript(null)}
        onSaved={(savedScript, log) => {
          onSaveScriptPerformanceLog(savedScript, log);
        }}
      />
    </section>
  );
};
