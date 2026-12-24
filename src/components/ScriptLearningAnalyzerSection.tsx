import React, { useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatShortDate } from '../i18n/formatters';
import {
  Brain,
  CheckCircle2,
  Flame,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Sparkles,
  ThumbsDown,
  Trash2,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type {
  PerformanceOutcome,
  ScriptBlueprint,
  ScriptLearningInsight,
} from '../types/script';
import {
  formatCompactMetric,
  hasVerifiedPerformanceMetrics,
  rankLearningsByFollowerGrowth,
} from '../utils/workflowUtils';
import { computePersonalViralFormula } from '../utils/viralFormulaUtils';
import { ObsidianSelect } from './ObsidianSelect';

export interface AnalyzeScriptPerformanceInput {
  sourceScriptId?: string;
  title: string;
  scriptText: string;
  outcome: PerformanceOutcome;
  views?: number;
  likes?: number;
  saves?: number;
  shares?: number;
  followersGained?: number;
  retentionRatePercent?: number;
  creatorNotes?: string;
  isHypothesisCheck?: boolean;
  forceRefresh?: boolean;
}

interface ScriptLearningAnalyzerSectionProps {
  scripts: ScriptBlueprint[];
  learnings: ScriptLearningInsight[];
  isAnalyzing: boolean;
  error: string | null;
  ultraEcoMode: boolean;
  onAnalyzeScript: (input: AnalyzeScriptPerformanceInput) => Promise<void>;
  onToggleLearningActive: (learningId: string) => void;
  onDeleteLearning: (learningId: string) => void;
}

export function serializeScriptForPerformanceAnalysis(script: ScriptBlueprint): string {
  const beats = (script.timeline || [])
    .map(
      (b, idx) =>
        `Beat ${idx + 1} [${b.timeSegment} · ${b.section}]\n` +
        `  On-Screen Text: ${b.onScreenText || '(none)'}\n` +
        `  Visual / B-Roll: ${b.visualCue || '(none)'}\n` +
        `  Spoken: ${b.spokenScript || '(none)'}`
    )
    .join('\n\n');

  return [
    `Title: ${script.title}`,
    script.subtitle ? `Subtitle: ${script.subtitle}` : '',
    script.goal ? `Goal: ${script.goal}` : '',
    script.studioSetup?.framingAndLighting
      ? `Framing & Lighting: ${script.studioSetup.framingAndLighting}`
      : '',
    script.studioSetup?.bRollNeeded ? `B-Roll Plan: ${script.studioSetup.bRollNeeded}` : '',
    beats ? `\n6-BEAT TIMELINE:\n${beats}` : '',
    script.caption ? `\nINSTAGRAM CAPTION:\n${script.caption}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseOptionalMetricInt(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export const ScriptLearningAnalyzerSection: React.FC<ScriptLearningAnalyzerSectionProps> = ({
  scripts,
  learnings,
  isAnalyzing,
  error,
  ultraEcoMode,
  onAnalyzeScript,
  onToggleLearningActive,
  onDeleteLearning,
}) => {
  useRequireNamespace('studio');
  const { t, language } = useLanguage();
  const initialScript = scripts[0] || null;
  const initialHasMetrics = hasVerifiedPerformanceMetrics(initialScript?.performanceLog);

  const [inputMode, setInputMode] = useState<'saved' | 'paste'>(
    scripts.length > 0 ? 'saved' : 'paste'
  );
  const [selectedScriptId, setSelectedScriptId] = useState<string>(initialScript?.id || '');
  const [customTitle, setCustomTitle] = useState('');
  const [pastedScript, setPastedScript] = useState('');
  const [outcome, setOutcome] = useState<PerformanceOutcome>(
    initialHasMetrics && initialScript?.performanceLog?.outcome
      ? initialScript.performanceLog.outcome
      : 'untested'
  );
  const [viewsInput, setViewsInput] = useState(
    initialHasMetrics && typeof initialScript?.performanceLog?.views === 'number'
      ? String(initialScript.performanceLog.views)
      : ''
  );
  const [likesInput, setLikesInput] = useState(
    initialHasMetrics && typeof initialScript?.performanceLog?.likes === 'number'
      ? String(initialScript.performanceLog.likes)
      : ''
  );
  const [savesInput, setSavesInput] = useState(
    initialHasMetrics && typeof initialScript?.performanceLog?.saves === 'number'
      ? String(initialScript.performanceLog.saves)
      : ''
  );
  const [sharesInput, setSharesInput] = useState(
    initialHasMetrics && typeof initialScript?.performanceLog?.shares === 'number'
      ? String(initialScript.performanceLog.shares)
      : ''
  );
  const [followersInput, setFollowersInput] = useState(
    initialHasMetrics && typeof initialScript?.performanceLog?.followersGained === 'number'
      ? String(initialScript.performanceLog.followersGained)
      : ''
  );
  const [retentionInput, setRetentionInput] = useState('');
  const [creatorNotes, setCreatorNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedScript = useMemo(
    () => scripts.find((s) => s.id === selectedScriptId) || scripts[0] || null,
    [scripts, selectedScriptId]
  );

  const parsedMetrics = useMemo(
    () => ({
      views: parseOptionalMetricInt(viewsInput),
      likes: parseOptionalMetricInt(likesInput),
      saves: parseOptionalMetricInt(savesInput),
      shares: parseOptionalMetricInt(sharesInput),
      followersGained: parseOptionalMetricInt(followersInput),
      retentionRatePercent: parseOptionalMetricInt(retentionInput),
    }),
    [viewsInput, likesInput, savesInput, sharesInput, followersInput, retentionInput]
  );

  const hasNumericMetrics = useMemo(
    () => hasVerifiedPerformanceMetrics(parsedMetrics),
    [parsedMetrics]
  );

  const effectiveOutcome: PerformanceOutcome = hasNumericMetrics ? outcome : 'untested';
  const isHypothesisMode = !hasNumericMetrics || effectiveOutcome === 'untested';

  const rankedLearnings = useMemo(
    () => rankLearningsByFollowerGrowth(learnings),
    [learnings]
  );

  const topFollowerLearningId = useMemo(() => {
    const firstWithFollowers = rankedLearnings.find(
      (l) =>
        l.outcome === 'banger' &&
        hasVerifiedPerformanceMetrics(l) &&
        typeof l.followersGained === 'number' &&
        l.followersGained > 0
    );
    return firstWithFollowers?.id ?? null;
  }, [rankedLearnings]);

  const activeLearningsCount = useMemo(
    () =>
      learnings.filter(
        (l) =>
          l.activeForAI !== false &&
          l.outcome !== 'untested' &&
          (l.outcome === 'flop' || hasVerifiedPerformanceMetrics(l))
      ).length,
    [learnings]
  );

  const viralFormula = useMemo(
    () => computePersonalViralFormula(scripts, learnings),
    [scripts, learnings]
  );

  const handleSelectSavedScript = (id: string) => {
    setSelectedScriptId(id);
    setLocalError(null);
    const found = scripts.find((s) => s.id === id);
    const log = found?.performanceLog;
    if (log && hasVerifiedPerformanceMetrics(log)) {
      setOutcome(log.outcome || 'untested');
      setViewsInput(typeof log.views === 'number' && log.views > 0 ? String(log.views) : '');
      setLikesInput(typeof log.likes === 'number' && log.likes > 0 ? String(log.likes) : '');
      setSavesInput(typeof log.saves === 'number' && log.saves > 0 ? String(log.saves) : '');
      setSharesInput(typeof log.shares === 'number' && log.shares > 0 ? String(log.shares) : '');
      setFollowersInput(
        typeof log.followersGained === 'number' && log.followersGained > 0
          ? String(log.followersGained)
          : ''
      );
      setCreatorNotes(log.lesson || '');
    } else {
      setOutcome('untested');
      setViewsInput('');
      setLikesInput('');
      setSavesInput('');
      setSharesInput('');
      setFollowersInput('');
      setRetentionInput('');
      setCreatorNotes('');
    }
  };

  const handleSelectOutcome = (nextOutcome: PerformanceOutcome) => {
    setLocalError(null);
    if (nextOutcome !== 'untested' && !hasNumericMetrics) {
      setLocalError(
        'Enter at least one real post-publish metric > 0 (Views, Likes, Saves, Shares, or Followers Gained) before classifying as Banger, Solid, or Flop.'
      );
      return;
    }
    setOutcome(nextOutcome);
  };

  const runAnalyze = async (forceRefresh = false) => {
    setLocalError(null);

    let title = '';
    let scriptText = '';
    let sourceScriptId: string | undefined;

    if (inputMode === 'saved') {
      if (!selectedScript) {
        setLocalError('Select a saved script or switch to "Paste Any Script".');
        return;
      }
      sourceScriptId = selectedScript.id;
      title = selectedScript.title || 'Saved Script';
      scriptText = serializeScriptForPerformanceAnalysis(selectedScript);
    } else {
      title = customTitle.trim() || 'Pasted Reel Script';
      scriptText = pastedScript.trim();
      if (scriptText.length < 30) {
        setLocalError('Paste at least a few lines of the script (30+ characters) to analyze.');
        return;
      }
    }

    if ((outcome === 'banger' || outcome === 'solid') && !hasNumericMetrics) {
      setLocalError(
        'Cannot classify as a Winner/Banger or save to active AI Memory without actual numeric performance metrics (> 0).'
      );
      return;
    }

    await onAnalyzeScript({
      sourceScriptId,
      title,
      scriptText,
      outcome: effectiveOutcome,
      views: parsedMetrics.views,
      likes: parsedMetrics.likes,
      saves: parsedMetrics.saves,
      shares: parsedMetrics.shares,
      followersGained: parsedMetrics.followersGained,
      retentionRatePercent: parsedMetrics.retentionRatePercent,
      creatorNotes: creatorNotes.trim() || undefined,
      isHypothesisCheck: isHypothesisMode,
      forceRefresh,
    });

    if (inputMode === 'paste') {
      setCustomTitle('');
      setPastedScript('');
    }
    setCreatorNotes('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAnalyze(false);
  };

  const displayError = localError || error;

  return (
    <div data-testid="script-learning-lab" className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">
            <Brain className="w-4 h-4" aria-hidden="true" />
            {t('studio:learningAnalyzer.aiScriptPerformanceAnalyzerSelfLearning')}
          </div>
          <h2 className="text-lg font-bold text-[#F1F5F6] tracking-tight">
            {t('studio:learningAnalyzer.feedWinnersFlopsIntoYourAi')}
          </h2>
        </div>

        <div className="flex items-center gap-3 shrink-0 bg-[#0D1418] border border-[#24353F] rounded-md px-4 py-3">
          <div>
            <div className="text-[11px] font-mono uppercase text-[#7C919C]">{t('studio:learningAnalyzer.activeAiMemory')}</div>
            <div className="text-lg font-mono font-bold tabular-nums text-[#34D399]">
              {activeLearningsCount}{' '}
              <span className="text-xs font-normal text-[#8CA0AB]">
                / {learnings.length}{' '}{t('studio:learningAnalyzer.analyzed')}
              </span>
            </div>
          </div>
          <div className="h-8 w-px bg-[#1E2E37]" />
          <div className="text-[11px] font-mono text-[#A2B3BC]">
            <div>{t('studio:learningAnalyzer.n6BeatBlueprint')}</div>
            <div className="text-[#2BB3C0]">{t('studio:learningAnalyzer.structureLocked')}</div>
          </div>
        </div>
      </div>

      {/* Personal Viral Formula Closed-Loop Lift Card */}
      {viralFormula.analyzedPostsCount > 0 && (
        <section
          data-testid="viral-formula-card"
          className="bg-[#0B1318] border border-[#2BB3C0]/40 rounded-lg p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#34D399]" aria-hidden="true" />
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#34D399]">
                {t('studio:learningAnalyzer.personalViralFormula')}{' '}{viralFormula.analyzedPostsCount}{' '}{t('studio:learningAnalyzer.reels')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[#C6D4DB]">
              {viralFormula.avgViews > 0 && (
                <span>{formatCompactMetric(viralFormula.avgViews)}{' '}{t('studio:learningAnalyzer.avgViews')}</span>
              )}
              {viralFormula.avgSaveRatePct > 0 && (
                <span className="text-[#2BB3C0]">{viralFormula.avgSaveRatePct}{t('studio:learningAnalyzer.saveRate')}</span>
              )}
              {viralFormula.avgRetentionPct > 0 && (
                <span>{viralFormula.avgRetentionPct}{t('studio:learningAnalyzer.ret')}</span>
              )}
              {viralFormula.totalFollowersGained > 0 && (
                <span className="text-[#34D399] font-semibold">
                  +{formatCompactMetric(viralFormula.totalFollowersGained)}{' '}{t('studio:learningAnalyzer.followers')}
                </span>
              )}
            </div>
          </div>

          <p className="text-sm font-semibold text-[#F1F5F6]">{viralFormula.headlineFormula}</p>

          {viralFormula.topInsights.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {viralFormula.topInsights.map((insight, idx) => (
                <div
                  key={`${insight.label}-${idx}`}
                  className="bg-[#090F13] border border-[#1E2E37] rounded-md p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#F1F5F6] truncate">
                      {insight.label}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#070B0E] bg-[#34D399] rounded shrink-0">
                      {insight.liftMultiplier.toFixed(1)}×
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[#2BB3C0]">{insight.metricLabel}</div>
                </div>
              ))}
            </div>
          )}

          {viralFormula.avoidPatterns.length > 0 && (
            <div className="text-[11px] text-[#FCA5A5] bg-[#1D1114] border border-[#EF4444]/30 rounded px-3 py-2">
              <span className="font-mono uppercase mr-2">{t('studio:learningAnalyzer.avoid')}</span>
              {viralFormula.avoidPatterns.join(' · ')}
            </div>
          )}
        </section>
      )}

      {/* Analyzer Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex bg-[#090F13] border border-[#24353F] rounded-md p-0.5">
            <button
              type="button"
              data-testid="learning-mode-saved"
              onClick={() => setInputMode('saved')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                inputMode === 'saved'
                  ? 'bg-[#18262E] text-[#F1F5F6]'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              {t('studio:learningAnalyzer.pickFromMyScripts')}{scripts.length})
            </button>
            <button
              type="button"
              data-testid="learning-mode-paste"
              onClick={() => setInputMode('paste')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                inputMode === 'paste'
                  ? 'bg-[#18262E] text-[#F1F5F6]'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              {t('studio:learningAnalyzer.pasteAnyWinningFloppedScript')}
            </button>
          </div>

          <span className="text-[11px] font-mono text-[#7C919C]">
            {t('studio:learningAnalyzer.youtumaxLearningEngine')}
          </span>
        </div>

        {inputMode === 'saved' ? (
          <div className="space-y-2">
            <label htmlFor="learning-script-select" className="block text-xs font-medium text-[#A2B3BC]">
              {t('studio:learningAnalyzer.selectScriptBlueprintToDissect')}
            </label>
            {scripts.length > 0 ? (
              <ObsidianSelect
                id="learning-script-select"
                size="sm"
                ariaLabel="Select Script Blueprint to Dissect"
                value={selectedScript?.id || ''}
                onChange={handleSelectSavedScript}
                options={scripts.map((s) => ({
                  value: s.id,
                  label: `${s.title || 'Untitled Script'}${
                    s.performanceLog
                      ? ` · [${s.performanceLog.outcome.toUpperCase()}${
                          s.performanceLog.followersGained
                            ? ` · +${formatCompactMetric(s.performanceLog.followersGained)} followers`
                            : ''
                        }]`
                      : ''
                  }`,
                }))}
              />
            ) : (
              <p className="text-xs text-[#8CA0AB] bg-[#090F13] border border-[#1E2E37] rounded-md p-3">
                {t('studio:learningAnalyzer.noSavedScriptsYetSwitchTo')}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="learning-paste-title" className="block text-xs font-medium text-[#A2B3BC]">
                {t('studio:learningAnalyzer.scriptTitleVideoTopic')}
              </label>
              <input
                id="learning-paste-title"
                type="text"
                maxLength={180}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={t('studio:learningAnalyzer.eGWhy90OfBeginners')}
                className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="learning-paste-body" className="block text-xs font-medium text-[#A2B3BC]">
                {t('studio:learningAnalyzer.pasteFullScriptHookVisualCues')}
              </label>
              <textarea
                id="learning-paste-body"
                rows={5}
                value={pastedScript}
                onChange={(e) => setPastedScript(e.target.value)}
                placeholder={t('studio:learningAnalyzer.pasteTheSpokenLinesOnScreen')}
                className="w-full px-3 py-2.5 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0] leading-relaxed"
              />
            </div>
          </div>
        )}

        {/* Outcome + Real Metrics */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-medium text-[#A2B3BC]">{t('studio:learningAnalyzer.performanceOutcome')}</span>
                {!hasNumericMetrics && (
                  <span className="text-[10px] font-mono text-[#2BB3C0]">
                    {t('studio:learningAnalyzer.enterMetrics0ToUnlockBanger')}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  data-testid="learning-outcome-untested"
                  onClick={() => handleSelectOutcome('untested')}
                  aria-pressed={effectiveOutcome === 'untested'}
                  className={`inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    effectiveOutcome === 'untested'
                      ? 'bg-[#10242D] text-[#7DE3ED] border-[#2BB3C0]'
                      : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6]'
                  }`}
                >
                  {t('studio:learningAnalyzer.untestedUnpublished')}
                </button>
                <button
                  type="button"
                  data-testid="learning-outcome-banger"
                  onClick={() => handleSelectOutcome('banger')}
                  aria-pressed={effectiveOutcome === 'banger'}
                  aria-disabled={!hasNumericMetrics}
                  title={
                    hasNumericMetrics
                      ? 'Classify as a proven Banger'
                      : 'Requires actual numeric performance inputs (views, likes, saves, shares, or followers > 0)'
                  }
                  className={`inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-semibold rounded-md border transition-colors ${
                    !hasNumericMetrics
                      ? 'bg-[#090F13]/60 text-[#526570] border-[#1A262E] opacity-60 cursor-not-allowed'
                      : effectiveOutcome === 'banger'
                        ? 'bg-[#0B221B] text-[#34D399] border-[#34D399] cursor-pointer'
                        : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6] cursor-pointer'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('studio:learningAnalyzer.banger')}
                </button>
                <button
                  type="button"
                  data-testid="learning-outcome-solid"
                  onClick={() => handleSelectOutcome('solid')}
                  aria-pressed={effectiveOutcome === 'solid'}
                  aria-disabled={!hasNumericMetrics}
                  title={
                    hasNumericMetrics
                      ? 'Classify as a Solid performer'
                      : 'Requires actual numeric performance inputs (views, likes, saves, shares, or followers > 0)'
                  }
                  className={`inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-semibold rounded-md border transition-colors ${
                    !hasNumericMetrics
                      ? 'bg-[#090F13]/60 text-[#526570] border-[#1A262E] opacity-60 cursor-not-allowed'
                      : effectiveOutcome === 'solid'
                        ? 'bg-[#1D170E] text-[#38bdf8] border-[#38bdf8] cursor-pointer'
                        : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6] cursor-pointer'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('studio:learningAnalyzer.solid')}
                </button>
                <button
                  type="button"
                  data-testid="learning-outcome-flop"
                  onClick={() => handleSelectOutcome('flop')}
                  aria-pressed={effectiveOutcome === 'flop'}
                  aria-disabled={!hasNumericMetrics}
                  title={
                    hasNumericMetrics
                      ? 'Classify as a Flop'
                      : 'Requires actual numeric performance inputs (views, likes, saves, shares, or followers > 0)'
                  }
                  className={`inline-flex items-center justify-center gap-1 py-2 px-2 text-xs font-semibold rounded-md border transition-colors ${
                    !hasNumericMetrics
                      ? 'bg-[#090F13]/60 text-[#526570] border-[#1A262E] opacity-60 cursor-not-allowed'
                      : effectiveOutcome === 'flop'
                        ? 'bg-[#261215] text-[#FCA5A5] border-[#EF4444]/70 cursor-pointer'
                        : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6] cursor-pointer'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('studio:learningAnalyzer.flop')}
                </button>
              </div>
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label
                htmlFor="learning-followers"
                className={`block text-xs font-medium ${
                  effectiveOutcome === 'banger' ? 'text-[#34D399]' : 'text-[#A2B3BC]'
                }`}
              >
                {t('studio:learningAnalyzer.followers1')}
              </label>
              <input
                id="learning-followers"
                data-testid="learning-followers-input"
                type="number"
                min={0}
                inputMode="numeric"
                value={followersInput}
                onChange={(e) => setFollowersInput(e.target.value)}
                placeholder={t('studio:learningAnalyzer.eG1850')}
                className={`w-full px-2.5 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border rounded-md focus:outline-none ${
                  effectiveOutcome === 'banger'
                    ? 'border-[#34D399]/60 focus:border-[#34D399]'
                    : 'border-[#24353F] focus:border-[#2BB3C0]'
                }`}
              />
            </div>

            <div className="md:col-span-5 grid grid-cols-5 gap-2">
              <div className="space-y-1.5">
                <label htmlFor="learning-views" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('studio:learningAnalyzer.views')}
                </label>
                <input
                  id="learning-views"
                  data-testid="learning-views-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={viewsInput}
                  onChange={(e) => setViewsInput(e.target.value)}
                  placeholder="85K"
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="learning-likes" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('studio:learningAnalyzer.likes')}
                </label>
                <input
                  id="learning-likes"
                  data-testid="learning-likes-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={likesInput}
                  onChange={(e) => setLikesInput(e.target.value)}
                  placeholder="4.2K"
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="learning-saves" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('studio:learningAnalyzer.saves')}
                </label>
                <input
                  id="learning-saves"
                  data-testid="learning-saves-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={savesInput}
                  onChange={(e) => setSavesInput(e.target.value)}
                  placeholder="3.4K"
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="learning-shares" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('studio:learningAnalyzer.shares')}
                </label>
                <input
                  id="learning-shares"
                  data-testid="learning-shares-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  placeholder="1.2K"
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="learning-retention" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('studio:learningAnalyzer.ret2')}
                </label>
                <input
                  id="learning-retention"
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  value={retentionInput}
                  onChange={(e) => setRetentionInput(e.target.value)}
                  placeholder="74"
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>
          </div>

          {isHypothesisMode && (
            <div
              data-testid="learning-hypothesis-guard-banner"
              className="rounded-md border border-[#2BB3C0]/40 bg-[#0A1820] px-3 py-2 text-xs text-[#9CF2FA] flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                <strong>{t('studio:learningAnalyzer.untestedUnpublishedDraft')}</strong>{' '}{t('studio:learningAnalyzer.performanceMetricsAreBlankSoWinning')}{' '}
                <strong>{t('studio:learningAnalyzer.prePublishHypothesisCheck')}</strong>{' '}{t('studio:learningAnalyzer.toCritiqueHookPacingBeforeFilming')}
              </span>
            </div>
          )}
        </div>

        {/* Creator Observations + CTA */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="learning-notes" className="block text-xs font-medium text-[#A2B3BC]">
              {t('studio:learningAnalyzer.optionalNotesWhatHappenedInComments')}
            </label>
            <input
              id="learning-notes"
              type="text"
              maxLength={600}
              value={creatorNotes}
              onChange={(e) => setCreatorNotes(e.target.value)}
              placeholder={t('studio:learningAnalyzer.eGViewersRewatchedTheOpening')}
              className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={isAnalyzing}
              data-testid="learning-analyze-submit"
              className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                isHypothesisMode
                  ? 'text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6]'
                  : 'text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8]'
              }`}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {isHypothesisMode ? 'Running Pre-Publish Check...' : 'Analyzing & Training AI...'}
                </>
              ) : isHypothesisMode ? (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  {t('studio:learningAnalyzer.prePublishHypothesisCheck')}
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  {t('studio:learningAnalyzer.analyzeScriptSaveToAiMemory')}
                </>
              )}
            </button>
            {learnings.length > 0 && (
              <button
                type="button"
                data-testid="learning-rerun-fresh-btn"
                disabled={isAnalyzing}
                title={t('studio:learningAnalyzer.reRunFreshAnalysisBypassCached')}
                aria-label={t('studio:learningAnalyzer.reRunFreshScriptAnalysis')}
                onClick={() => void runAnalyze(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#D7E2E7] hover:text-white bg-[#090F13] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>{t('studio:learningAnalyzer.reRunFresh')}</span>
              </button>
            )}
          </div>
        </div>

        {displayError && (
          <div
            role="alert"
            className="text-xs text-[#FCA5A5] bg-[#261215] border border-[#EF4444]/40 rounded-md px-3 py-2"
          >
            {displayError}
          </div>
        )}
      </form>

      {/* AI Learning Memory Bank */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#F1F5F6] tracking-tight">
            {t('studio:learningAnalyzer.aiLearningMemoryBank')}{learnings.length})
          </h3>
          <span className="text-[11px] font-mono text-[#7C919C]">
            {t('studio:learningAnalyzer.activeVerifiedLearningsAutomaticallyGuideB')}
          </span>
        </div>

        {learnings.length === 0 ? (
          <div className="bg-[#090F13] border border-dashed border-[#24353F] rounded-lg p-8 text-center space-y-2">
            <Brain className="w-7 h-7 text-[#2BB3C0]/60 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-[#D6E1E7]">{t('studio:learningAnalyzer.noAnalyzedScriptsInAiMemory')}</p>
            <p className="text-xs text-[#7C919C] max-w-md mx-auto">
              {t('studio:learningAnalyzer.runAPrePublishHypothesisCheck')}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {rankedLearnings.map((item) => {
              const isUntestedItem =
                item.outcome === 'untested' ||
                ((item.outcome === 'banger' || item.outcome === 'solid') &&
                  !hasVerifiedPerformanceMetrics(item));
              const isActive = !isUntestedItem && item.activeForAI !== false;
              const isTopFollowerDriver = !isUntestedItem && item.id === topFollowerLearningId;
              const outcomeTone = isUntestedItem
                ? 'text-[#7DE3ED] border-[#2BB3C0]/40 bg-[#10242D]'
                : item.outcome === 'banger'
                  ? 'text-[#34D399] border-[#34D399]/40 bg-[#0B221B]'
                  : item.outcome === 'flop'
                    ? 'text-[#FCA5A5] border-[#EF4444]/40 bg-[#261215]'
                    : 'text-[#38bdf8] border-[#38bdf8]/40 bg-[#1D170E]';

              return (
                <article
                  key={item.id}
                  data-testid={`learning-card-${item.id}`}
                  className={`bg-[#0D1418] border rounded-lg p-5 space-y-4 transition-opacity ${
                    isActive
                      ? isTopFollowerDriver
                        ? 'border-[#34D399]/55'
                        : 'border-[#1E2E37]'
                      : 'border-[#1A242B] opacity-75'
                  }`}
                >
                  {/* Top Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider border rounded ${outcomeTone}`}
                        >
                          {isUntestedItem ? 'PRE-PUBLISH HYPOTHESIS (UNTESTED)' : item.outcome}
                        </span>
                        {isTopFollowerDriver && (
                          <span className="px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-[#070B0E] bg-[#34D399] rounded">
                            {t('studio:learningAnalyzer.n1FollowerDriver')}
                          </span>
                        )}
                        <h4 className="text-sm font-bold text-[#F1F5F6]">{item.title}</h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[#8CA0AB]">
                        {item.followersGained ? (
                          <span className="text-[#34D399] font-semibold">
                            +{formatCompactMetric(item.followersGained)}{' '}{t('studio:learningAnalyzer.followers')}
                          </span>
                        ) : null}
                        {item.views ? <span>{formatCompactMetric(item.views)}{' '}{t('studio:learningAnalyzer.views2')}</span> : null}
                        {item.likes ? <span>{formatCompactMetric(item.likes)}{' '}{t('studio:learningAnalyzer.likes2')}</span> : null}
                        {item.saves ? <span>{formatCompactMetric(item.saves)}{' '}{t('studio:learningAnalyzer.saves2')}</span> : null}
                        {item.shares ? <span>{formatCompactMetric(item.shares)}{' '}{t('studio:learningAnalyzer.shares2')}</span> : null}
                        {item.retentionRatePercent ? (
                          <span>{item.retentionRatePercent}{t('studio:learningAnalyzer.retention')}</span>
                        ) : null}
                        <span className="text-[#5F7480]">
                          {t('studio:common.analyzedDate', {
                            date: formatShortDate(item.analyzedAt, language),
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isUntestedItem ? (
                        <span
                          data-testid={`learning-hypothesis-locked-${item.id}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono text-[#7DE3ED] bg-[#09151B] border border-[#2BB3C0]/30 rounded-md"
                          title={t('studio:learningAnalyzer.prePublishHypothesesAreNeverInjected')}
                        >
                          <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          {t('studio:learningAnalyzer.hypothesisOnlyNotInAiMemory')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleLearningActive(item.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#0B221B] text-[#34D399] border-[#34D399]/40 hover:bg-[#113127]'
                              : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6]'
                          }`}
                          title={
                            isActive
                              ? 'Currently feeding AI generation prompts — click to pause'
                              : 'Paused — click to re-enable in AI prompts'
                          }
                        >
                          {isActive ? (
                            <>
                              <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('studio:learningAnalyzer.activeInAi')}
                            </>
                          ) : (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('studio:learningAnalyzer.paused')}
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onDeleteLearning(item.id)}
                        aria-label={`Delete learning ${item.title}`}
                        className="p-1.5 text-[#7C919C] hover:text-[#FCA5A5] bg-[#090F13] border border-[#1E2E37] hover:border-[#EF4444]/40 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Verdict */}
                  {item.verdictSummary && (
                    <p className="text-xs text-[#D6E1E7] leading-relaxed bg-[#090F13] border-l-2 border-[#2BB3C0] px-3.5 py-2.5 rounded-r">
                      {item.verdictSummary}
                    </p>
                  )}

                  {/* What Worked vs What Didn't Work */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-[#090F13] border border-[#173029] rounded-md p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#34D399]">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {isUntestedItem ? 'Hypothesized Strengths' : 'What Worked'}
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#D6E1E7]">
                        {item.whatWorked.map((point, idx) => (
                          <li key={idx} className="flex items-start gap-2 leading-relaxed">
                            <span className="text-[#34D399] font-mono mt-0.5">+</span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="bg-[#090F13] border border-[#361D22] rounded-md p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#FCA5A5]">
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        {isUntestedItem
                          ? 'Pre-Publish Risks / Tighten Before Filming'
                          : "What Didn't Work / Tighten Next Time"}
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#D6E1E7]">
                        {item.whatDidNotWork.map((point, idx) => (
                          <li key={idx} className="flex items-start gap-2 leading-relaxed">
                            <span className="text-[#FCA5A5] font-mono mt-0.5">−</span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Extracted Mechanics */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-3 space-y-1">
                      <div className="text-[10px] font-mono uppercase text-[#38bdf8]">{t('studio:learningAnalyzer.hookFormula')}</div>
                      <p className="text-[#D6E1E7] leading-relaxed">{item.hookFormulaLearned}</p>
                    </div>
                    <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-3 space-y-1">
                      <div className="text-[10px] font-mono uppercase text-[#2BB3C0]">{t('studio:learningAnalyzer.pacingPattern')}</div>
                      <p className="text-[#D6E1E7] leading-relaxed">{item.pacingPatternLearned}</p>
                    </div>
                    <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-3 space-y-1">
                      <div className="text-[10px] font-mono uppercase text-[#34D399]">{t('studio:learningAnalyzer.saveShareTrigger')}</div>
                      <p className="text-[#D6E1E7] leading-relaxed">{item.ctaAndSaveTrigger}</p>
                    </div>
                  </div>

                  {/* Reusable Rules Injected into AI */}
                  {item.reusableRulesForAI.length > 0 && (
                    <div className="bg-[#081217] border border-[#1F3A45] rounded-md p-3.5 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                        {isUntestedItem
                          ? 'Pre-Publish Revision Checklist (Not Injected Into Winning AI Memory)'
                          : 'Rules Injected Into Future AI Scripts (6-Beat Structure Preserved)'}
                      </div>
                      <ul className="space-y-1 text-xs text-[#E6EEF2]">
                        {item.reusableRulesForAI.map((rule, idx) => (
                          <li key={idx} className="flex items-start gap-2 leading-relaxed">
                            <span className="text-[#38bdf8] font-mono font-bold">{idx + 1}.</span>
                            <span>{rule}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
