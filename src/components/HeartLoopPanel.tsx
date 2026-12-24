import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { subscribeEcosystemEvent } from '../utils/ecosystemBus';
import { invalidateProactiveNudgeClientCache } from '../utils/proactiveNudgesClient';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface HeartLoopRuleView {
  id: string;
  sourceKind: 'winning_pattern' | 'flop_guardrail' | 'voice_habit';
  ruleText: string;
  antiPattern?: string;
  confidence: number;
  evidenceCount?: number;
  pinned?: boolean;
  updatedAt?: string;
  storageTarget: 'episodic' | 'playbook';
}

interface HeartLoopCounts {
  totalActiveRules: number;
  winningPatterns: number;
  flopGuardrails: number;
  voiceHabits: number;
  goldenExemplars: number;
}

type RuleFilterTab = 'all' | 'winning_pattern' | 'flop_guardrail' | 'voice_habit';

export interface HeartLoopPanelProps {
  userId?: string | null;
  profileId?: string | null;
  igPulseHandle?: string | null;
  isSyncingIgPulse?: boolean;
  onSyncIgPulseNow?: () => void;
  autoSyncedScriptsCount?: number;
  lastAutoSyncSummary?: string | null;
}

const FILTER_TABS: Array<{ id: RuleFilterTab; labelKey: string; fallback: string }> = [
  { id: 'all', labelKey: 'workspace:heartLoop.filterAll', fallback: 'All Rules' },
  { id: 'winning_pattern', labelKey: 'workspace:heartLoop.filterWinning', fallback: 'Winning Patterns' },
  { id: 'flop_guardrail', labelKey: 'workspace:heartLoop.filterFlop', fallback: 'Flop Guardrails' },
  { id: 'voice_habit', labelKey: 'workspace:heartLoop.filterVoice', fallback: 'Voice Habits' },
];

function formatKindMeta(kind: HeartLoopRuleView['sourceKind']): {
  label: string;
  toneClass: string;
} {
  switch (kind) {
    case 'winning_pattern':
      return {
        label: translateFromActiveLanguage('workspace:heartLoop.kindWinning', undefined, 'Winning Pattern'),
        toneClass: 'text-emerald-300',
      };
    case 'flop_guardrail':
      return {
        label: translateFromActiveLanguage('workspace:heartLoop.kindFlop', undefined, 'Flop Guardrail'),
        toneClass: 'text-rose-300',
      };
    default:
      return {
        label: translateFromActiveLanguage('workspace:heartLoop.kindVoice', undefined, 'Voice Habit'),
        toneClass: 'text-[#38bdf8]',
      };
  }
}

export const HeartLoopPanel: React.FC<HeartLoopPanelProps> = ({
  userId,
  profileId,
  igPulseHandle,
  isSyncingIgPulse = false,
  onSyncIgPulseNow,
  autoSyncedScriptsCount = 0,
  lastAutoSyncSummary = null,
}) => {
  useRequireNamespace('workspace');
  const { t: tWs } = useLanguage();
  const [rules, setRules] = useState<HeartLoopRuleView[]>([]);
  const [counts, setCounts] = useState<HeartLoopCounts>({
    totalActiveRules: 0,
    winningPatterns: 0,
    flopGuardrails: 0,
    voiceHabits: 0,
    goldenExemplars: 0,
  });
  const [activeFilter, setActiveFilter] = useState<RuleFilterTab>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const safeProfileId = (profileId || '').trim() || 'profile-primary';

  const loadRules = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await aiFetch(
        `/api/heart/rules?profileId=${encodeURIComponent(safeProfileId)}`
      );
      if (!res.ok) {
        if (res.status === 401) {
          setRules([]);
          setCounts({
            totalActiveRules: 0,
            winningPatterns: 0,
            flopGuardrails: 0,
            voiceHabits: 0,
            goldenExemplars: 0,
          });
          return;
        }
        throw new Error('Could not refresh learned Brain rules.');
      }
      const data = (await res.json()) as {
        rules?: HeartLoopRuleView[];
        counts?: HeartLoopCounts;
      };
      const nextRules = Array.isArray(data.rules) ? data.rules : [];
      setRules(nextRules);
      setCounts(
        data.counts ?? {
          totalActiveRules: nextRules.length,
          winningPatterns: nextRules.filter((r) => r.sourceKind === 'winning_pattern').length,
          flopGuardrails: nextRules.filter((r) => r.sourceKind === 'flop_guardrail').length,
          voiceHabits: nextRules.filter((r) => r.sourceKind === 'voice_habit').length,
          goldenExemplars: 0,
        }
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load learned rules.');
    } finally {
      setIsLoading(false);
    }
  }, [safeProfileId]);

  useEffect(() => {
    void loadRules();
  }, [loadRules, userId]);

  useEffect(() => {
    const unsubScripts = subscribeEcosystemEvent('scripts:updated', () => {
      void loadRules();
    });
    const unsubChannels = subscribeEcosystemEvent('channels:updated', () => {
      void loadRules();
    });
    return () => {
      unsubScripts();
      unsubChannels();
    };
  }, [loadRules]);

  const filteredRules = useMemo(() => {
    if (activeFilter === 'all') return rules;
    return rules.filter((r) => r.sourceKind === activeFilter);
  }, [rules, activeFilter]);

  const handleDismissRule = async (rule: HeartLoopRuleView) => {
    if (dismissingId) return;
    setDismissingId(rule.id);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        profileId: safeProfileId,
        storageTarget: rule.storageTarget,
      });
      const res = await aiFetch(
        `/api/heart/rules/${encodeURIComponent(rule.id)}?${qs.toString()}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        throw new Error('Could not remove that rule right now.');
      }
      setRules((prev) => prev.filter((item) => item.id !== rule.id));
      setCounts((prev) => ({
        ...prev,
        totalActiveRules: Math.max(0, prev.totalActiveRules - 1),
        winningPatterns:
          rule.sourceKind === 'winning_pattern'
            ? Math.max(0, prev.winningPatterns - 1)
            : prev.winningPatterns,
        flopGuardrails:
          rule.sourceKind === 'flop_guardrail'
            ? Math.max(0, prev.flopGuardrails - 1)
            : prev.flopGuardrails,
        voiceHabits:
          rule.sourceKind === 'voice_habit'
            ? Math.max(0, prev.voiceHabits - 1)
            : prev.voiceHabits,
      }));
      invalidateProactiveNudgeClientCache(userId, safeProfileId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove rule.');
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <section
      aria-label={tWs('workspace:heartLoop.learnedStylePlaybook')}
      data-testid="heart-loop-panel"
      className="rounded-2xl border border-white/[0.08] bg-[#11151B] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#94A3B8] tabular-nums">
            <span className="uppercase tracking-[0.09em] text-[#a78bfa] font-medium">{tWs('workspace:heartLoop.learnedStylePlaybook')}</span>
            <span className="hidden sm:inline text-white/25" aria-hidden="true">
              ·
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{counts.totalActiveRules}{' '}{tWs('workspace:heartLoop.activePatterns')}</span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span>{counts.goldenExemplars}{' '}{tWs('workspace:heartLoop.topExamples')}</span>
              {autoSyncedScriptsCount > 0 && (
                <>
                  <span className="text-white/25" aria-hidden="true">
                    ·
                  </span>
                  <span>{autoSyncedScriptsCount}{' '}{tWs('workspace:heartLoop.syncedReels')}</span>
                </>
              )}
            </div>
          </div>
          <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">{tWs('workspace:heartLoop.patternsGuidingYourStudio')}</h2>
          <p className="text-xs text-[#94A3B8] leading-relaxed max-w-2xl">{tWs('workspace:heartLoop.verifiedPostPublishResultsInstagram')}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {igPulseHandle && onSyncIgPulseNow && (
            <button
              type="button"
              data-testid="heart-loop-sync-ig-btn"
              disabled={isSyncingIgPulse}
              onClick={onSyncIgPulseNow}
              className="min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] disabled:opacity-60 text-xs font-semibold text-[#08090a] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingIgPulse ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isSyncingIgPulse ? tWs('workspace:auto.syncing') : tWs('workspace:auto.syncIgResults')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="heart-loop-refresh-btn"
            disabled={isLoading}
            onClick={() => void loadRules()}
            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] hover:border-white/[0.2] hover:bg-white/[0.06] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{tWs('workspace:heartLoop.refresh')}</span>
          </button>
        </div>
      </div>

      {lastAutoSyncSummary && (
        <p
          data-testid="heart-loop-sync-summary"
          className="text-xs text-emerald-300 border-t border-white/[0.07] pt-3"
        >
          {lastAutoSyncSummary}
        </p>
      )}

      {/* Segmented Filter Control */}
      <div
        role="tablist"
        aria-label={tWs('workspace:heartLoop.filterActiveBrainRules')}
        className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#0B0E13] border border-white/[0.07]"
      >
        {FILTER_TABS.map((tab) => {
          const isActive = activeFilter === tab.id;
          const tabCount =
            tab.id === 'all'
              ? counts.totalActiveRules
              : tab.id === 'winning_pattern'
                ? counts.winningPatterns
                : tab.id === 'flop_guardrail'
                  ? counts.flopGuardrails
                  : counts.voiceHabits;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`heart-loop-tab-${tab.id}`}
              onClick={() => setActiveFilter(tab.id)}
              className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums text-center ${
                isActive
                  ? 'bg-white/[0.1] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {tWs(tab.labelKey)} ({tabCount})
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <p className="text-xs text-rose-300" role="alert">
          {errorMsg}
        </p>
      )}

      {/* Rules List / Loading / Empty State */}
      {isLoading ? (
        <div className="space-y-2 py-2" aria-busy="true">
          <div className="h-11 rounded-lg bg-white/[0.04] animate-pulse" />
          <div className="h-11 rounded-lg bg-white/[0.04] animate-pulse" />
        </div>
      ) : filteredRules.length === 0 ? (
        <div
          data-testid="heart-loop-empty"
          className="border-t border-white/[0.07] pt-4 pb-1 text-xs text-[#94A3B8] leading-relaxed"
        >
          {activeFilter === 'all'
            ? tWs('workspace:auto.noLearnedPatternsYetLog')
            : tWs('workspace:auto.noRecordedForThisProfile', {
                v1: tWs(FILTER_TABS.find((tab) => tab.id === activeFilter)?.labelKey || 'workspace:heartLoop.filterAll').toLowerCase(),
              })}
        </div>
      ) : (
        <ul
          data-testid="heart-loop-rules-list"
          className="divide-y divide-white/[0.07] border-t border-white/[0.07]"
        >
          {filteredRules.map((rule) => {
            const meta = formatKindMeta(rule.sourceKind);
            const confidencePct = Math.round(Math.max(0, Math.min(1, rule.confidence)) * 100);
            return (
              <li
                key={rule.id}
                data-testid={`heart-loop-rule-${rule.id}`}
                className="py-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    <span className={meta.toneClass}>{meta.label}</span>
                    <span className="text-white/25" aria-hidden="true">
                      ·
                    </span>
                    <span>{confidencePct}{tWs('workspace:heartLoop.strength')}</span>
                    {rule.pinned && (
                      <>
                        <span className="text-white/25" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#38bdf8]">{tWs('workspace:heartLoop.pinned')}</span>
                      </>
                    )}
                    {typeof rule.evidenceCount === 'number' && rule.evidenceCount > 1 && (
                      <>
                        <span className="text-white/25" aria-hidden="true">
                          ·
                        </span>
                        <span>{tWs('workspace:heartLoop.confirmed')}{' '}{rule.evidenceCount}×</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs sm:text-[13px] text-[#F8FAFC] leading-snug">
                    {rule.ruleText}
                  </p>
                  {rule.antiPattern && (
                    <p className="text-[11px] text-[#94A3B8] leading-snug">{tWs('workspace:heartLoop.avoid')}{rule.antiPattern}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={tWs('workspace:auto.removeRule', { v1: rule.ruleText.slice(0, 50) })}
                  data-testid={`heart-loop-dismiss-${rule.id}`}
                  disabled={dismissingId === rule.id}
                  onClick={() => void handleDismissRule(rule)}
                  className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] hover:border-rose-400/50 text-[#94A3B8] hover:text-rose-300 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
