import React, { useEffect, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  BarChart3,
  Brain,
  Check,
  ExternalLink,
  Flame,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  ThumbsDown,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  PerformanceOutcome,
  ScriptBlueprint,
  ScriptLearningInsight,
  ScriptPerformanceLog,
} from '../types/script';
import { formatCompactMetric, hasVerifiedPerformanceMetrics } from '../utils/workflowUtils';
import { aiFetch } from '../utils/aiClientUtils';

export interface LearnedBrainRuleReceipt {
  id: string;
  kind: 'winning_pattern' | 'flop_guardrail';
  ruleText: string;
  evidenceSummary?: string;
  factKey?: string;
  updatedAt?: string;
}

interface PerformanceLogCardProps {
  script: ScriptBlueprint;
  activeProfileId?: string;
  onSavePerformanceLog: (log: ScriptPerformanceLog) => void;
  existingLearning?: ScriptLearningInsight | null;
  onAnalyzeWithAI?: (log: ScriptPerformanceLog) => Promise<void>;
  isAnalyzingWithAI?: boolean;
  analyzeError?: string | null;
  compactInspector?: boolean;
}

function buildScriptPlainTextSummary(script: ScriptBlueprint): string {
  const parts: string[] = [];
  if (script.full_spoken_script?.trim()) {
    parts.push(script.full_spoken_script.trim());
  }
  for (const beat of script.timeline || []) {
    const line = beat.spokenScript || beat.voiceover || beat.visualCue || beat.onScreenText || '';
    if (line.trim()) parts.push(line.trim());
  }
  return parts.join('\n').slice(0, 5000);
}

export const PerformanceLogCard: React.FC<PerformanceLogCardProps> = ({
  script,
  activeProfileId = 'default',
  onSavePerformanceLog,
  existingLearning = null,
  onAnalyzeWithAI,
  isAnalyzingWithAI = false,
  analyzeError = null,
  compactInspector = false,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const existing = script.performanceLog;
  const existingHasMetrics = hasVerifiedPerformanceMetrics(existing);
  const [outcome, setOutcome] = useState<PerformanceOutcome>(
    existingHasMetrics && existing?.outcome ? existing.outcome : 'untested'
  );
  const [reelUrlInput, setReelUrlInput] = useState<string>(existing?.publishedReelUrl ?? '');
  const [viewsInput, setViewsInput] = useState<string>(
    existingHasMetrics && typeof existing?.views === 'number' ? String(existing.views) : ''
  );
  const [likesInput, setLikesInput] = useState<string>(
    existingHasMetrics && typeof existing?.likes === 'number' ? String(existing.likes) : ''
  );
  const [commentsInput, setCommentsInput] = useState<string>(
    existingHasMetrics && typeof existing?.comments === 'number' ? String(existing.comments) : ''
  );
  const [savesInput, setSavesInput] = useState<string>(
    existingHasMetrics && typeof existing?.saves === 'number' ? String(existing.saves) : ''
  );
  const [followersInput, setFollowersInput] = useState<string>(
    existingHasMetrics && typeof existing?.followersGained === 'number'
      ? String(existing.followersGained)
      : ''
  );
  const [lesson, setLesson] = useState<string>(existing?.lesson ?? '');
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [isFetchingLive, setIsFetchingLive] = useState(false);
  const [fetchStatus, setFetchStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [learnedBrainRules, setLearnedBrainRules] = useState<LearnedBrainRuleReceipt[]>([]);
  const [isDistillingBrainRules, setIsDistillingBrainRules] = useState(false);
  const [removingRuleId, setRemovingRuleId] = useState<string | null>(null);

  const loadLearnedBrainRules = React.useCallback(async () => {
    try {
      const resp = await aiFetch(
        `/api/copilot/memories?profileId=${encodeURIComponent(activeProfileId || 'default')}`,
        { method: 'GET' }
      );
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        memories?: Array<{
          id: string;
          category?: string;
          fact_key?: string;
          fact_text?: string;
          updated_at?: string;
        }>;
      };
      if (!data?.ok || !Array.isArray(data.memories)) return;
      const perfPrefix = `perf:${script.id}:`;
      const filtered = data.memories
        .filter((m) => m.category === 'winning_pattern' || m.category === 'flop_guardrail')
        .sort((a, b) => {
          const aMatch = String(a.fact_key || '').startsWith(perfPrefix) ? 1 : 0;
          const bMatch = String(b.fact_key || '').startsWith(perfPrefix) ? 1 : 0;
          return bMatch - aMatch;
        })
        .slice(0, 6)
        .map((m) => ({
          id: String(m.id),
          kind: (m.category === 'flop_guardrail' ? 'flop_guardrail' : 'winning_pattern') as
            | 'winning_pattern'
            | 'flop_guardrail',
          ruleText: String(m.fact_text || '').trim(),
          factKey: String(m.fact_key || ''),
          updatedAt: m.updated_at,
        }))
        .filter((r) => Boolean(r.id && r.ruleText));
      setLearnedBrainRules(filtered);
    } catch {
      // ignore read failure silently
    }
  }, [activeProfileId, script.id]);

  useEffect(() => {
    void loadLearnedBrainRules();
  }, [loadLearnedBrainRules]);

  useEffect(() => {
    const log = script.performanceLog;
    const hasMetrics = hasVerifiedPerformanceMetrics(log);
    setOutcome(hasMetrics && log?.outcome ? log.outcome : 'untested');
    setReelUrlInput(log?.publishedReelUrl ?? '');
    setViewsInput(hasMetrics && typeof log?.views === 'number' ? String(log.views) : '');
    setLikesInput(hasMetrics && typeof log?.likes === 'number' ? String(log.likes) : '');
    setCommentsInput(hasMetrics && typeof log?.comments === 'number' ? String(log.comments) : '');
    setSavesInput(hasMetrics && typeof log?.saves === 'number' ? String(log.saves) : '');
    setFollowersInput(
      hasMetrics && typeof log?.followersGained === 'number' ? String(log.followersGained) : ''
    );
    setLesson(log?.lesson ?? '');
    setSavedFeedback(false);
    setFetchStatus(null);
  }, [script.id, script.performanceLog?.loggedAt]);

  const parseMetricField = (raw: string): number | undefined => {
    const cleaned = raw.trim();
    if (!cleaned) return undefined;
    const parsed = Math.max(0, Math.round(Number(cleaned)));
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const currentDraftMetrics = {
    views: parseMetricField(viewsInput),
    likes: parseMetricField(likesInput),
    comments: parseMetricField(commentsInput),
    saves: parseMetricField(savesInput),
    followersGained: parseMetricField(followersInput),
  };
  const draftHasVerifiedMetrics = hasVerifiedPerformanceMetrics(currentDraftMetrics);

  const buildCurrentLog = (overrides?: Partial<ScriptPerformanceLog>): ScriptPerformanceLog => {
    const views = overrides?.views ?? currentDraftMetrics.views;
    const likes = overrides?.likes ?? currentDraftMetrics.likes;
    const comments = overrides?.comments ?? currentDraftMetrics.comments;
    const saves = overrides?.saves ?? currentDraftMetrics.saves;
    const followersGained = overrides?.followersGained ?? currentDraftMetrics.followersGained;
    const publishedReelUrl = (overrides?.publishedReelUrl ?? reelUrlInput).trim() || undefined;

    const draftMetrics = {
      ...(typeof views === 'number' && Number.isFinite(views) ? { views } : {}),
      ...(typeof likes === 'number' && Number.isFinite(likes) ? { likes } : {}),
      ...(typeof comments === 'number' && Number.isFinite(comments) ? { comments } : {}),
      ...(typeof saves === 'number' && Number.isFinite(saves) ? { saves } : {}),
      ...(typeof followersGained === 'number' && Number.isFinite(followersGained)
        ? { followersGained }
        : {}),
    };

    const chosenOutcome = overrides?.outcome ?? outcome;
    const safeOutcome: PerformanceOutcome =
      (chosenOutcome === 'banger' || chosenOutcome === 'solid') &&
      !hasVerifiedPerformanceMetrics(draftMetrics)
        ? 'untested'
        : chosenOutcome;

    return {
      ...draftMetrics,
      ...(publishedReelUrl ? { publishedReelUrl } : {}),
      ...(overrides?.metricsFetchedAt
        ? { metricsFetchedAt: overrides.metricsFetchedAt }
        : existing?.metricsFetchedAt
          ? { metricsFetchedAt: existing.metricsFetchedAt }
          : {}),
      metricsSource: overrides?.metricsSource ?? existing?.metricsSource ?? 'manual',
      outcome: safeOutcome,
      lesson: lesson.trim().slice(0, 400),
      loggedAt: new Date().toISOString(),
    };
  };

  const handleFetchLiveResults = async () => {
    const cleanedUrl = reelUrlInput.trim();
    if (!cleanedUrl) {
      setFetchStatus({
        kind: 'error',
        text: 'Paste your published Instagram Reel URL first (e.g. https://www.instagram.com/reel/...).',
      });
      return;
    }

    setIsFetchingLive(true);
    setFetchStatus(null);
    try {
      const resp = await aiFetch('/api/instagram/videos/fetch-single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanedUrl }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        url?: string;
        views?: number | null;
        likes?: number | null;
        comments?: number | null;
        viewsUpdatedAt?: string;
        fromCache?: boolean;
        message?: string;
        error?: string;
      };

      if (!resp.ok) {
        throw new Error(data.error || 'Could not fetch live Reel results.');
      }

      const nextViews = typeof data.views === 'number' && data.views > 0 ? data.views : undefined;
      const nextLikes = typeof data.likes === 'number' && data.likes > 0 ? data.likes : undefined;
      const nextComments =
        typeof data.comments === 'number' && data.comments > 0 ? data.comments : undefined;

      if (nextViews !== undefined) setViewsInput(String(nextViews));
      if (nextLikes !== undefined) setLikesInput(String(nextLikes));
      if (nextComments !== undefined) setCommentsInput(String(nextComments));

      const fetchedHasMetrics = hasVerifiedPerformanceMetrics({
        views: nextViews ?? currentDraftMetrics.views,
        likes: nextLikes ?? currentDraftMetrics.likes,
        comments: nextComments ?? currentDraftMetrics.comments,
        saves: currentDraftMetrics.saves,
        followersGained: currentDraftMetrics.followersGained,
      });

      const autoOutcome: PerformanceOutcome = fetchedHasMetrics
        ? outcome === 'untested'
          ? (nextViews ?? 0) >= 10000
            ? 'banger'
            : 'solid'
          : outcome
        : 'untested';
      setOutcome(autoOutcome);

      const updatedLog = buildCurrentLog({
        views: nextViews ?? currentDraftMetrics.views,
        likes: nextLikes ?? currentDraftMetrics.likes,
        comments: nextComments ?? currentDraftMetrics.comments,
        publishedReelUrl: data.url || cleanedUrl,
        metricsFetchedAt: data.viewsUpdatedAt || new Date().toISOString(),
        metricsSource: fetchedHasMetrics ? 'brightdata' : 'manual',
        outcome: autoOutcome,
      });
      onSavePerformanceLog(updatedLog);

      setFetchStatus({
        kind: fetchedHasMetrics ? 'success' : 'error',
        text:
          data.message ||
          (fetchedHasMetrics
            ? 'Live Reel metrics attached — Learning Lab is now unlocked for this script.'
            : 'No public metrics returned yet. You can still enter your views/likes/saves manually.'),
      });
    } catch (err) {
      setFetchStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch live Reel results.',
      });
    } finally {
      setIsFetchingLive(false);
    }
  };

  const triggerBrainRuleDistillation = async (log: ScriptPerformanceLog) => {
    if (log.outcome === 'untested') return;
    if (!hasVerifiedPerformanceMetrics(log) && !(log.outcome === 'flop' && log.lesson?.trim())) {
      return;
    }
    setIsDistillingBrainRules(true);
    try {
      const resp = await aiFetch('/api/scripts/performance-learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: activeProfileId || 'default',
          scriptId: script.id,
          scriptTitle: script.title || 'Untitled Script',
          scriptText: buildScriptPlainTextSummary(script),
          hookText: script.timeline[0]?.spokenScript || script.timeline[0]?.onScreenText || undefined,
          outcome: log.outcome,
          views: log.views,
          likes: log.likes,
          comments: log.comments,
          saves: log.saves,
          followersGained: log.followersGained,
          creatorLesson: log.lesson || undefined,
        }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        skipped?: boolean;
        learnedRules?: LearnedBrainRuleReceipt[];
      };
      if (Array.isArray(data.learnedRules) && data.learnedRules.length > 0) {
        setLearnedBrainRules((prev) => {
          const seen = new Set(data.learnedRules!.map((r) => r.id));
          return [...data.learnedRules!, ...prev.filter((r) => !seen.has(r.id))].slice(0, 6);
        });
      }
    } catch {
      // silent non-blocking distillation
    } finally {
      setIsDistillingBrainRules(false);
    }
  };

  const handleRemoveBrainRule = async (ruleId: string) => {
    if (!ruleId || removingRuleId === ruleId) return;
    setRemovingRuleId(ruleId);
    try {
      const resp = await aiFetch(
        `/api/copilot/memories/${encodeURIComponent(ruleId)}?profileId=${encodeURIComponent(activeProfileId || 'default')}`,
        { method: 'DELETE' }
      );
      if (resp.ok) {
        setLearnedBrainRules((prev) => prev.filter((r) => r.id !== ruleId));
      }
    } catch {
      // ignore error
    } finally {
      setRemovingRuleId((curr) => (curr === ruleId ? null : curr));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const savedLog = buildCurrentLog();
    onSavePerformanceLog(savedLog);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2600);
    void triggerBrainRuleDistillation(savedLog);
  };

  const handleDeepAnalyze = async () => {
    if (!onAnalyzeWithAI || isAnalyzingWithAI || !draftHasVerifiedMetrics) return;
    const log = buildCurrentLog();
    onSavePerformanceLog(log);
    await onAnalyzeWithAI(log);
    await loadLearnedBrainRules();
  };

  return (
    <section
      id="script-performance-log"
      aria-label={t('studio:performanceLog.postPublishPerformanceLog')}
      data-testid="performance-log-card"
      className={compactInspector ? 'space-y-3' : 'pt-4 border-t border-[#1A2830] space-y-3'}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-start gap-1.5 text-[11px] font-mono uppercase tracking-[0.11em] text-[#2BB3C0] leading-snug">
            <BarChart3 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {compactInspector
                ? t('studio:auto.publishedReelResults')
                : t('studio:auto.k4PublishedReelResultsCloses')}
            </span>
          </div>
          <p className="text-xs text-[#8CA0AB] mt-1 leading-relaxed">
            {t('studio:performanceLog.pasteYourPublishedInstagramReelUrl')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {existing?.outcome === 'banger' && existingHasMetrics && (
            <span
              data-testid="performance-vaulted-banger-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono text-[#34D399] bg-[#0B221B] border border-[#34D399]/50 rounded"
            >
              <Flame className="w-3 h-3" aria-hidden="true" />
              {t('studio:performanceLog.autoVaultedBanger')}
            </span>
          )}
          {existingLearning && (
            <span
              data-testid="performance-ai-analyzed-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono text-[#34D399] bg-[#0B221B] border border-[#34D399]/40 rounded"
            >
              <Brain className="w-3 h-3" aria-hidden="true" />
              {t('studio:performanceLog.inAiLearningDb')}{existingLearning.reusableRulesForAI.length}{' '}{t('studio:performanceLog.rules')}
            </span>
          )}
          {existing && (
            <div data-testid="performance-logged-summary" className="text-xs font-mono tabular-nums text-[#A2B3BC]">
              {t('studio:performanceLog.status')}{' '}
              <span
                className={
                  existing.outcome === 'banger'
                    ? 'text-[#34D399] font-semibold'
                    : existing.outcome === 'flop'
                      ? 'text-[#FCA5A5] font-semibold'
                      : existing.outcome === 'solid'
                        ? 'text-[#38bdf8] font-semibold'
                        : 'text-[#7DE3ED] font-semibold'
                }
              >
                {existing.outcome.toUpperCase()}
              </span>
              {existing.views ? ` · ${formatCompactMetric(existing.views)} views` : ''}
              {existing.likes ? ` · ${formatCompactMetric(existing.likes)} likes` : ''}
              {existing.comments ? ` · ${formatCompactMetric(existing.comments)} comments` : ''}
              {existing.saves ? ` · ${formatCompactMetric(existing.saves)} saves` : ''}
              {existing.followersGained ? (
                <span className="text-[#34D399] font-semibold">
                  {' '}
                  · +{formatCompactMetric(existing.followersGained)}{' '}{t('studio:performanceLog.followers')}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className={`bg-[#090F13] border border-white/[0.08] rounded-xl ${
          compactInspector ? 'p-3.5 space-y-4' : 'p-4 space-y-4'
        }`}
      >
        {/* Link Published Instagram Reel URL + Fetch Live Results (zero right-edge clipping) */}
        <div className="p-3 rounded-lg bg-[#0D151B] border border-white/[0.08] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="perf-reel-url"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E2EBEE]"
            >
              <Link2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
              <span>{t('studio:performanceLog.publishedReelUrl')}</span>
            </label>
            {existing?.publishedReelUrl && (
              <a
                href={existing.publishedReelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2BB3C0] hover:underline shrink-0"
              >
                {t('studio:performanceLog.openReel')}{' '}<ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
          <div
            className={
              compactInspector
                ? 'flex flex-col gap-2'
                : 'flex flex-col md:flex-row gap-2'
            }
          >
            <input
              id="perf-reel-url"
              data-testid="perf-reel-url-input"
              type="url"
              value={reelUrlInput}
              onChange={(e) => {
                setReelUrlInput(e.target.value);
                if (fetchStatus) setFetchStatus(null);
              }}
              placeholder="https://www.instagram.com/reel/SHORTCODE/"
              className="w-full min-w-0 flex-1 px-3 py-2 text-xs font-mono text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#080D11] border border-[#24353F] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
            />
            <button
              type="button"
              data-testid="perf-fetch-live-results-btn"
              disabled={isFetchingLive}
              onClick={() => void handleFetchLiveResults()}
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                compactInspector ? 'w-full' : ''
              }`}
            >
              {isFetchingLive ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>{t('studio:performanceLog.fetchingLiveResults')}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('studio:performanceLog.fetchLiveResults')}</span>
                </>
              )}
            </button>
          </div>
          {fetchStatus && (
            <p
              data-testid="perf-fetch-live-status"
              role={fetchStatus.kind === 'error' ? 'alert' : 'status'}
              className={`text-[11px] leading-snug ${
                fetchStatus.kind === 'success' ? 'text-[#34D399]' : 'text-[#FCA5A5]'
              }`}
            >
              {fetchStatus.text}
            </p>
          )}
        </div>

        {/* Outcome Selector — Clean full-width 4-column segmented row (zero overlap) */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-[#A2B3BC]">{t('studio:performanceLog.howDidItPerform')}</span>
          <div
            className="grid grid-cols-4 gap-1.5"
            role="group"
            aria-label={t('studio:performanceLog.postOutcomeRating')}
            data-testid="perf-outcome-group"
          >
            <button
              type="button"
              onClick={() => setOutcome('untested')}
              aria-pressed={outcome === 'untested'}
              className={`inline-flex items-center justify-center gap-1 min-w-0 py-2 px-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                outcome === 'untested'
                  ? 'bg-[#10242D] text-[#7DE3ED] border-[#2BB3C0]'
                  : 'bg-[#0D1418] text-[#8CA0AB] border-white/[0.1] hover:text-[#F1F5F6]'
              }`}
            >
              {t('studio:performanceLog.untested')}
            </button>
            <button
              type="button"
              disabled={!draftHasVerifiedMetrics}
              title={
                draftHasVerifiedMetrics
                  ? t('studio:auto.markAsBanger')
                  : t('studio:auto.enterOrFetchRealNumeric')
              }
              onClick={() => setOutcome('banger')}
              aria-pressed={outcome === 'banger'}
              className={`inline-flex items-center justify-center gap-1 min-w-0 py-2 px-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${
                outcome === 'banger'
                  ? 'bg-[#0B221B] text-[#34D399] border-[#34D399]'
                  : 'bg-[#0D1418] text-[#8CA0AB] border-white/[0.1] hover:text-[#F1F5F6]'
              }`}
            >
              <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{t('studio:performanceLog.banger')}</span>
            </button>
            <button
              type="button"
              disabled={!draftHasVerifiedMetrics}
              title={
                draftHasVerifiedMetrics
                  ? t('studio:auto.markAsSolid')
                  : t('studio:auto.enterOrFetchRealNumeric')
              }
              onClick={() => setOutcome('solid')}
              aria-pressed={outcome === 'solid'}
              className={`inline-flex items-center justify-center gap-1 min-w-0 py-2 px-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${
                outcome === 'solid'
                  ? 'bg-[#1D170E] text-[#38bdf8] border-[#38bdf8]'
                  : 'bg-[#0D1418] text-[#8CA0AB] border-white/[0.1] hover:text-[#F1F5F6]'
              }`}
            >
              <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{t('studio:performanceLog.solid')}</span>
            </button>
            <button
              type="button"
              onClick={() => setOutcome('flop')}
              aria-pressed={outcome === 'flop'}
              className={`inline-flex items-center justify-center gap-1 min-w-0 py-2 px-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                outcome === 'flop'
                  ? 'bg-[#261215] text-[#FCA5A5] border-[#EF4444]/70'
                  : 'bg-[#0D1418] text-[#8CA0AB] border-white/[0.1] hover:text-[#F1F5F6]'
              }`}
            >
              <ThumbsDown className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{t('studio:performanceLog.flop')}</span>
            </button>
          </div>
        </div>

        {/* Numeric Metrics Grid — Clean 2/3-column grid with top-aligned labels */}
        <div
          data-testid="perf-metrics-grid"
          className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
        >
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="perf-views"
              className="block text-[10px] font-mono uppercase tracking-[0.08em] text-[#8CA0AB]"
            >
              {t('studio:performanceLog.views')}
            </label>
            <input
              id="perf-views"
              data-testid="perf-views-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={viewsInput}
              onChange={(e) => setViewsInput(e.target.value)}
              placeholder="12500"
              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="perf-likes"
              className="block text-[10px] font-mono uppercase tracking-[0.08em] text-[#8CA0AB]"
            >
              {t('studio:performanceLog.likes')}
            </label>
            <input
              id="perf-likes"
              data-testid="perf-likes-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={likesInput}
              onChange={(e) => setLikesInput(e.target.value)}
              placeholder="840"
              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="perf-comments"
              className="block text-[10px] font-mono uppercase tracking-[0.08em] text-[#8CA0AB]"
            >
              {t('studio:performanceLog.comments')}
            </label>
            <input
              id="perf-comments"
              data-testid="perf-comments-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={commentsInput}
              onChange={(e) => setCommentsInput(e.target.value)}
              placeholder="42"
              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="perf-saves"
              className="block text-[10px] font-mono uppercase tracking-[0.08em] text-[#8CA0AB]"
            >
              {t('studio:performanceLog.saves')}
            </label>
            <input
              id="perf-saves"
              type="number"
              min={0}
              inputMode="numeric"
              value={savesInput}
              onChange={(e) => setSavesInput(e.target.value)}
              placeholder="320"
              className="w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="space-y-1 min-w-0 col-span-2 sm:col-span-2">
            <label
              htmlFor="perf-followers"
              className={`block text-[10px] font-mono uppercase tracking-[0.08em] ${
                outcome === 'banger' ? 'text-[#34D399]' : 'text-[#8CA0AB]'
              }`}
            >
              {t('studio:performanceLog.followers2')}
            </label>
            <input
              id="perf-followers"
              data-testid="perf-followers-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={followersInput}
              onChange={(e) => setFollowersInput(e.target.value)}
              placeholder="145"
              className={`w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border rounded-lg focus:outline-none ${
                outcome === 'banger'
                  ? 'border-[#34D399]/60 focus:border-[#34D399]'
                  : 'border-white/[0.1] focus:border-[#2BB3C0]'
              }`}
            />
          </div>
        </div>

        {!draftHasVerifiedMetrics && (
          <p className="text-[11px] leading-relaxed text-[#8CA0AB]">
            {t('studio:performanceLog.unpublishedDraftsStay')}{' '}<strong className="text-[#7DE3ED]">{t('studio:performanceLog.untested')}</strong>{' '}{t('studio:performanceLog.andCannotWriteWinningRulesTo')}
          </p>
        )}

        {outcome === 'banger' && draftHasVerifiedMetrics && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[#0B221B]/70 border border-[#34D399]/30 text-xs leading-relaxed text-[#A7F3D0]">
            <Flame className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t('studio:performanceLog.savingAs')}{' '}<strong className="text-[#34D399]">{t('studio:performanceLog.banger')}</strong>{' '}{t('studio:performanceLog.automaticallyVaultsThisScriptAndRanks')}{' '}
              <strong className="text-[#F1F5F6]">{t('studio:performanceLog.followersGained')}</strong>{t('studio:performanceLog.feedingVerifiedWinsBackIntoAi')}
            </span>
          </div>
        )}

        {/* 1-Line Lesson (Top label + Full-width multi-line textarea) */}
        <div className="flex flex-col gap-1.5 w-full">
          <label htmlFor="perf-lesson" className="block text-xs font-medium text-[#A2B3BC]">
            {t('studio:performanceLog.n1LineLessonWhatHookedViewers')}
          </label>
          <textarea
            id="perf-lesson"
            data-testid="perf-lesson-textarea"
            rows={3}
            maxLength={400}
            value={lesson}
            onChange={(e) => setLesson(e.target.value)}
            placeholder={t('studio:performanceLog.eGShowingTheFinishedProof')}
            className="w-full px-3 py-2 text-xs leading-relaxed text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-white/[0.1] rounded-lg focus:outline-none focus:border-[#2BB3C0] resize-y"
          />
        </div>

        {/* Clean 2-Button Footer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#F1F5F6] bg-[#15242C] hover:bg-[#1E333E] border border-[#2BB3C0]/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {savedFeedback ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                <span>{t('studio:performanceLog.savedLog')}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>{t('studio:performanceLog.saveLog')}</span>
              </>
            )}
          </button>

          {onAnalyzeWithAI && (
            <button
              type="button"
              data-testid="performance-ai-analyze-btn"
              disabled={isAnalyzingWithAI || !draftHasVerifiedMetrics}
              title={
                draftHasVerifiedMetrics
                  ? t('studio:auto.analyzeVerifiedMetricsAndSave')
                  : t('studio:auto.fetchLiveReelResultsOr')
              }
              onClick={() => void handleDeepAnalyze()}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isAnalyzingWithAI ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>{t('studio:performanceLog.aiAnalyzing')}</span>
                </>
              ) : (
                <>
                  <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('studio:performanceLog.aiAnalyzeTeachDb')}</span>
                </>
              )}
            </button>
          )}
        </div>

        {analyzeError && (
          <div
            role="alert"
            className="text-xs text-[#FCA5A5] bg-[#261215] border border-[#EF4444]/40 rounded-md px-3 py-2"
          >
            {analyzeError}
          </div>
        )}

        {(learnedBrainRules.length > 0 || isDistillingBrainRules) && (
          <div
            data-testid="performance-learned-brain-rules"
            className="pt-2.5 border-t border-[#18252C] space-y-2 min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:performanceLog.learnedByBrain')}</span>
              </span>
              {isDistillingBrainRules && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#8CA0AB]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{t('studio:performanceLog.distilling')}</span>
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              {learnedBrainRules.map((rule) => {
                const isFlop = rule.kind === 'flop_guardrail';
                return (
                  <div
                    key={rule.id}
                    data-testid={`learned-brain-rule-row-${rule.id}`}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-[#0D1418] border border-white/[0.08] min-w-0"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-mono uppercase tracking-wider ${
                          isFlop
                            ? 'bg-red-500/15 text-[#FCA5A5] border border-red-500/30'
                            : 'bg-[#0B221B] text-[#34D399] border border-[#34D399]/30'
                        }`}
                      >
                        {isFlop ? t('studio:playbook.ruleSource.flop_guardrail') : t('studio:auto.winningPattern')}
                      </span>
                      <p className="text-xs text-[#E2EBEE] leading-snug break-words">
                        {rule.ruleText}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid={`remove-brain-rule-${rule.id}`}
                      aria-label={t('studio:auto.removeLearnedRule', { v1: rule.ruleText })}
                      disabled={removingRuleId === rule.id}
                      onClick={() => void handleRemoveBrainRule(rule.id)}
                      className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-2.5 py-1 rounded-md border border-white/[0.1] bg-[#121C22] hover:border-red-400/50 hover:text-[#FCA5A5] text-[10.5px] font-medium text-[#8CA0AB] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{removingRuleId === rule.id ? 'Removing...' : t('studio:auto.removeRule')}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {existingLearning && (
          <div className="pt-2.5 border-t border-[#18252C] space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
              {t('studio:performanceLog.latestAiLearningStoredForThis')}
            </div>
            <p className="text-xs text-[#D6E1E7] leading-relaxed">{existingLearning.verdictSummary}</p>
            {existingLearning.reusableRulesForAI.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {existingLearning.reusableRulesForAI.slice(0, 3).map((rule, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] text-[#A2B3BC] bg-[#0D1418] border border-[#1E2E37] rounded px-2 py-1"
                  >
                    {idx + 1}. {rule}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </form>
    </section>
  );
};
