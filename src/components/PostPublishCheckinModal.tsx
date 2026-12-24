import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  Bookmark,
  Check,
  Flame,
  Loader2,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { PerformanceOutcome, ScriptBlueprint, ScriptPerformanceLog } from '../types/script';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';
import { aiFetch } from '../utils/aiClientUtils';
import { emitEcosystemEvent } from '../utils/ecosystemBus';
import {
  classifyScriptHookPattern,
  extractPrimaryHookText,
  getScriptFormatLabel,
  QUICK_CHECKIN_LESSON_CHIPS,
} from '../utils/performancePlaybookModel';

export interface PostPublishCheckinModalProps {
  script: ScriptBlueprint | null;
  profileId?: string;
  onClose: () => void;
  onSaved: (script: ScriptBlueprint, log: ScriptPerformanceLog, takeaway: string) => void;
}

const OUTCOME_OPTIONS: ReadonlyArray<{
  id: Exclude<PerformanceOutcome, 'untested'>;
  label: string;
  hint: string;
  icon: typeof Flame;
  activeClass: string;
}> = [
  {
    id: 'banger',
    label: 'Breakout',
    hint: 'Beat your usual views or saves',
    icon: Flame,
    activeClass: 'bg-emerald-500/15 border-emerald-400 text-emerald-200',
  },
  {
    id: 'solid',
    label: 'Solid',
    hint: 'Hit normal baseline reach',
    icon: TrendingUp,
    activeClass: 'bg-sky-500/15 border-[#38bdf8] text-[#7dd3fc]',
  },
  {
    id: 'flop',
    label: 'Underperformed',
    hint: 'Hook or pacing dropped early',
    icon: TrendingDown,
    activeClass: 'bg-rose-500/15 border-rose-400 text-rose-200',
  },
];

function parseOptionalMetric(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[,_\s]+/g, '');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

export const PostPublishCheckinModal: React.FC<PostPublishCheckinModalProps> = ({
  script,
  profileId,
  onClose,
  onSaved,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const existing = script?.performanceLog;
  const initialOutcome: Exclude<PerformanceOutcome, 'untested'> =
    existing?.outcome === 'banger' || existing?.outcome === 'solid' || existing?.outcome === 'flop'
      ? existing.outcome
      : 'solid';

  const [outcome, setOutcome] = useState<Exclude<PerformanceOutcome, 'untested'>>(initialOutcome);
  const [viewsInput, setViewsInput] = useState(
    typeof existing?.views === 'number' && existing.views > 0 ? String(existing.views) : ''
  );
  const [followersInput, setFollowersInput] = useState(
    typeof existing?.followersGained === 'number' && existing.followersGained > 0
      ? String(existing.followersGained)
      : ''
  );
  const [savesInput, setSavesInput] = useState(
    typeof existing?.saves === 'number' && existing.saves > 0 ? String(existing.saves) : ''
  );
  const [sharesInput, setSharesInput] = useState(
    typeof existing?.shares === 'number' && existing.shares > 0 ? String(existing.shares) : ''
  );
  const [lesson, setLesson] = useState(existing?.lesson || '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [learnedTakeaway, setLearnedTakeaway] = useState<string | null>(null);
  const [savedLocallyOnly, setSavedLocallyOnly] = useState(false);

  const hookContext = useMemo(() => {
    if (!script) return null;
    return {
      hookText: extractPrimaryHookText(script),
      hookPattern: classifyScriptHookPattern(script),
      formatLabel: getScriptFormatLabel(script),
    };
  }, [script]);

  useEffect(() => {
    if (!script) return;
    const prev = script.performanceLog;
    setOutcome(
      prev?.outcome === 'banger' || prev?.outcome === 'solid' || prev?.outcome === 'flop'
        ? prev.outcome
        : 'solid'
    );
    setViewsInput(typeof prev?.views === 'number' && prev.views > 0 ? String(prev.views) : '');
    setFollowersInput(
      typeof prev?.followersGained === 'number' && prev.followersGained > 0
        ? String(prev.followersGained)
        : ''
    );
    setSavesInput(typeof prev?.saves === 'number' && prev.saves > 0 ? String(prev.saves) : '');
    setSharesInput(typeof prev?.shares === 'number' && prev.shares > 0 ? String(prev.shares) : '');
    setLesson(prev?.lesson || '');
    setErrorMessage(null);
    setLearnedTakeaway(null);
    setSavedLocallyOnly(false);
  }, [script?.id]);

  useEffect(() => {
    if (!script) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [script, onClose]);

  if (!script) return null;

  const quickChips = QUICK_CHECKIN_LESSON_CHIPS[outcome];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setErrorMessage(null);
    setSavedLocallyOnly(false);

    const parsedViews = parseOptionalMetric(viewsInput);
    const parsedFollowers = parseOptionalMetric(followersInput);
    const parsedSaves = parseOptionalMetric(savesInput);
    const parsedShares = parseOptionalMetric(sharesInput);

    const hookText = hookContext?.hookText || script.title;
    const scriptText = (script.timeline || [])
      .map((b) => b.spokenScript || b.voiceover || b.onScreenText || b.visualCue)
      .filter(Boolean)
      .join('\n');

    const fallbackLog: ScriptPerformanceLog = {
      outcome,
      ...(parsedViews !== undefined ? { views: parsedViews } : {}),
      ...(parsedFollowers !== undefined ? { followersGained: parsedFollowers } : {}),
      ...(parsedSaves !== undefined ? { saves: parsedSaves } : {}),
      ...(parsedShares !== undefined ? { shares: parsedShares } : {}),
      lesson: lesson.trim(),
      metricsSource: 'manual',
      loggedAt: new Date().toISOString(),
    };

    try {
      const res = await aiFetch('/api/scripts/performance-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptId: script.id,
          scriptTitle: script.title,
          hookText,
          scriptText,
          beats: script.timeline || [],
          format: script.productionFormat || script.format,
          idealLength: script.targetLength,
          structureArchetype: script.structureArchetype,
          appliedRuleIds: script.appliedRuleIds || [],
          profileId: profileId || 'profile-primary',
          outcome,
          views: parsedViews,
          followersGained: parsedFollowers,
          saves: parsedSaves,
          shares: parsedShares,
          lesson: lesson.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        performanceLog?: ScriptPerformanceLog;
        voiceDnaTakeaway?: string;
        goldenExemplarPromoted?: boolean;
        error?: string;
      };

      if (res.status === 401) {
        const localTakeaway =
          lesson.trim() ||
          `Logged ${hookContext?.hookPattern || 'hook'} result locally. Sign in anytime to sync rules into cloud Voice DNA.`;
        setSavedLocallyOnly(true);
        setLearnedTakeaway(localTakeaway);
        onSaved(script, fallbackLog, localTakeaway);
        emitEcosystemEvent('scripts:updated', {
          source: 'post-publish-checkin',
          scriptId: script.id,
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Could not log results right now.');
      }

      const savedLog: ScriptPerformanceLog = {
        ...fallbackLog,
        ...(data.performanceLog || {}),
        ...(parsedSaves !== undefined ? { saves: parsedSaves } : {}),
        ...(parsedShares !== undefined ? { shares: parsedShares } : {}),
      };
      const baseTakeaway =
        data.voiceDnaTakeaway ||
        'Saved to your performance history and synced to Creator Voice DNA.';
      const takeaway = data.goldenExemplarPromoted
        ? `${baseTakeaway} Promoted to your Golden Exemplar library.`
        : baseTakeaway;

      setLearnedTakeaway(takeaway);
      onSaved(script, savedLog, takeaway);
      emitEcosystemEvent('scripts:updated', {
        source: 'post-publish-checkin',
        scriptId: script.id,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save check-in.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <OverlayPortal overlayId="post-publish-checkin-modal">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('studio:postPublish.postPublish10SecondCheckIn')}
        data-testid="post-publish-checkin-modal"
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#10141A] border border-white/[0.12] shadow-2xl overflow-hidden">
          <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] shrink-0">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.08em] text-[#38bdf8]">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:postPublish.n10SecondPostPublishCheckIn')}</span>
              </div>
              <h2 className="text-base font-semibold text-[#F8FAFC] truncate mt-0.5">
                {script.title || t('studio:common.untitledScript')}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('studio:postPublish.close')}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] -mr-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4"
          >
            {/* Opening Hook + Format Context */}
            {hookContext && (
              <div
                data-testid="checkin-hook-context"
                className="rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3 space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#7dd3fc]">
                    {hookContext.hookPattern}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.09] text-[#CBD5E1]">
                    {hookContext.formatLabel}
                  </span>
                </div>
                {hookContext.hookText && (
                  <p className="text-xs text-[#CBD5E1] leading-snug line-clamp-2">
                    <span className="text-[#64748B] font-mono uppercase text-[10px] mr-1.5">
                      {t('studio:postPublish.beat1')}
                    </span>
                    {t('studio:postPublish.ldquo')}{hookContext.hookText}{t('studio:postPublish.rdquo')}
                  </p>
                )}
              </div>
            )}

            {/* 1. One-tap Outcome */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#CBD5E1]">
                {t('studio:postPublish.howDidThisVideoPerform')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {OUTCOME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = outcome === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`checkin-outcome-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => setOutcome(opt.id)}
                      className={`min-h-[56px] p-2.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col gap-1 ${
                        active
                          ? opt.activeClass
                          : 'bg-[#0B0E11] border-white/[0.08] text-[#A1A1AA] hover:border-white/[0.2] hover:text-white'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t(`studio:postPublish.outcomes.${opt.id}.label`)}</span>
                      </div>
                      <span className="text-[10.5px] leading-snug opacity-80 line-clamp-2">
                        {t(`studio:postPublish.outcomes.${opt.id}.hint`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Quick 2x2 Metrics Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="space-y-1">
                <label htmlFor="checkin-views" className="block text-xs font-medium text-[#CBD5E1]">
                  {t('studio:postPublish.views')}{' '}<span className="text-[#64748B]">{t('studio:postPublish.optional')}</span>
                </label>
                <input
                  id="checkin-views"
                  data-testid="checkin-views-input"
                  type="text"
                  inputMode="numeric"
                  value={viewsInput}
                  onChange={(e) => setViewsInput(e.target.value)}
                  placeholder={t('studio:postPublish.eG42000')}
                  className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#38bdf8] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="checkin-followers"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  {t('studio:postPublish.newFollowers')}{' '}<span className="text-[#64748B]">{t('studio:postPublish.optional')}</span>
                </label>
                <input
                  id="checkin-followers"
                  data-testid="checkin-followers-input"
                  type="text"
                  inputMode="numeric"
                  value={followersInput}
                  onChange={(e) => setFollowersInput(e.target.value)}
                  placeholder={t('studio:postPublish.eG180')}
                  className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#38bdf8] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="checkin-saves"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#CBD5E1]"
                >
                  <Bookmark className="w-3 h-3 text-[#38bdf8]" aria-hidden="true" />
                  <span>{t('studio:postPublish.saves')}</span>
                </label>
                <input
                  id="checkin-saves"
                  data-testid="checkin-saves-input"
                  type="text"
                  inputMode="numeric"
                  value={savesInput}
                  onChange={(e) => setSavesInput(e.target.value)}
                  placeholder={t('studio:postPublish.eG920')}
                  className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#38bdf8] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="checkin-shares"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#CBD5E1]"
                >
                  <Share2 className="w-3 h-3 text-[#7DE3ED]" aria-hidden="true" />
                  <span>{t('studio:postPublish.shares')}</span>
                </label>
                <input
                  id="checkin-shares"
                  data-testid="checkin-shares-input"
                  type="text"
                  inputMode="numeric"
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  placeholder={t('studio:postPublish.eG240')}
                  className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#38bdf8] px-3 text-sm font-mono tabular-nums text-white placeholder-[#52606D] outline-none"
                />
              </div>
            </div>

            {/* 3. One-Line Lesson + Outcome-Specific 1-Tap Quick Chips */}
            <div className="space-y-2">
              <label htmlFor="checkin-lesson" className="block text-xs font-medium text-[#CBD5E1]">
                {t('studio:postPublish.whatWorkedOrFellFlat')}{' '}<span className="text-[#64748B]">{t('studio:postPublish.trainsAiPlaybook')}</span>
              </label>
              <input
                id="checkin-lesson"
                data-testid="checkin-lesson-input"
                type="text"
                value={lesson}
                onChange={(e) => setLesson(e.target.value)}
                placeholder={t('studio:postPublish.eGDirect2SecondContrarian')}
                className="w-full min-h-[42px] rounded-xl bg-[#0B0E11] border border-white/[0.1] focus:border-[#38bdf8] px-3 text-sm text-white placeholder-[#52606D] outline-none"
              />
              <div
                data-testid="checkin-quick-lesson-chips"
                className="flex flex-wrap gap-1.5 pt-0.5"
              >
                {quickChips.map((chip) => {
                  const selected = lesson.trim() === chip;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setLesson(chip)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] leading-snug text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8]/50 text-[#7dd3fc]'
                          : 'bg-[#0B0E11] border-white/[0.08] text-[#94A3B8] hover:text-white hover:border-white/[0.2]'
                      }`}
                    >
                      + {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {errorMessage}
              </div>
            )}

            {learnedTakeaway && (
              <div
                data-testid="checkin-learned-banner"
                className={`rounded-xl px-3.5 py-2.5 space-y-1 border ${
                  savedLocallyOnly
                    ? 'bg-sky-500/10 border-[#38bdf8]/35'
                    : 'bg-emerald-500/10 border-emerald-500/30'
                }`}
              >
                <div
                  className={`inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider ${
                    savedLocallyOnly ? 'text-[#7dd3fc]' : 'text-emerald-300'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {savedLocallyOnly
                      ? t('studio:auto.savedLocallySignInTo')
                      : t('studio:auto.voiceDnaPlaybookUpdated')}
                  </span>
                </div>
                <p className="text-xs text-[#E2E8F0] leading-relaxed">{learnedTakeaway}</p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-white/[0.1] text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-white/[0.05] cursor-pointer"
              >
                {learnedTakeaway ? t('studio:filmingMode.done') : t('studio:briefInterview.cancel')}
              </button>
              {!learnedTakeaway && (
                <button
                  type="submit"
                  data-testid="checkin-submit-btn"
                  disabled={isSaving}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? t('studio:auto.trainingPlaybook') : t('studio:auto.saveResultTrainPlaybook')}</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </OverlayPortal>
  );
};
