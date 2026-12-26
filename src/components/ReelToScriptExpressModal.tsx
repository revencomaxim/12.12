import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  ArrowRight,
  Check,
  Clock,
  Flame,
  Loader2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';
import { aiFetch } from '../utils/aiClientUtils';
import type { GlobalReelItem } from '../types/reelsFeed';
import type { BriefDurationSec, BriefReferenceReelInput } from '../types/scriptBrief';
import { mapGlobalReelToBriefInput } from '../utils/scriptBriefModalUtils';
import {
  buildAdaptedViralHookCandidates,
  buildExpressGenerateBriefPayload,
  buildInstantPreviewScriptFromReel,
  buildStarterViralReelsForNiche,
  deriveDefaultSubjectTwist,
  extractSourceReelViralHook,
  type ExpressCreatorDnaInput,
  type ExpressHookAngleId,
  type ExpressShootStyleId,
} from '../utils/reelToScriptExpressModel';

export interface ReelToScriptExpressModalProps {
  isOpen: boolean;
  /** Live reel tapped from Discover, Saved Reels, or Tracked Channels (null = 60s Quick-Win Starter mode) */
  sourceReel: GlobalReelItem | null;
  profileId: string;
  creatorDna: ExpressCreatorDnaInput;
  /** Whether the user has an active authenticated or 30-min guest API session */
  hasActiveApiSession: boolean;
  /** Live performance playbook signals / winning hook rules feeding into the next script */
  winningPerformanceHints?: string[];
  /** Optional pre-seeded topic or winner hook angle when launched from Performance Playbook */
  initialTopicHint?: string;
  onClose: () => void;
  onScriptGenerated: (
    rawScript: unknown,
    sourceReel: GlobalReelItem | null,
    options?: { openInVideoEditor?: boolean }
  ) => void;
  onCustomizeFullBrief: (reel: GlobalReelItem | null) => void;
}

const DURATION_OPTIONS: BriefDurationSec[] = [20, 35, 45, 60];

const SHOOT_STYLE_OPTIONS: Array<{ id: ExpressShootStyleId; label: string }> = [
  { id: 'talking_head', label: 'Talking Head' },
  { id: 'voiceover_broll', label: 'Voiceover + B-Roll' },
  { id: 'hybrid', label: 'Hybrid' },
];

const GENERATION_STEPS = [
  'Extracting viral hook & retention arc',
  'Adapting angle to your Creator DNA',
  'Writing shoot-ready beats & 3 viral hooks',
];

export const ReelToScriptExpressModal: React.FC<ReelToScriptExpressModalProps> = ({
  isOpen,
  sourceReel,
  profileId,
  creatorDna,
  hasActiveApiSession,
  winningPerformanceHints = [],
  initialTopicHint = '',
  onClose,
  onScriptGenerated,
  onCustomizeFullBrief,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const starterPresets = useMemo(
    () => buildStarterViralReelsForNiche(creatorDna.primaryNiche || creatorDna.brandName),
    [creatorDna.primaryNiche, creatorDna.brandName]
  );

  const [selectedStarterId, setSelectedStarterId] = useState<string>(
    () => starterPresets[0]?.id || 'starter-pattern-interrupt'
  );

  const activeReel: GlobalReelItem = useMemo(() => {
    if (sourceReel) return sourceReel;
    return starterPresets.find((p) => p.id === selectedStarterId)?.reel || starterPresets[0].reel;
  }, [sourceReel, starterPresets, selectedStarterId]);

  const referenceBriefInput: BriefReferenceReelInput = useMemo(
    () => mapGlobalReelToBriefInput(activeReel),
    [activeReel]
  );

  const sourceSummary = useMemo(
    () => extractSourceReelViralHook(referenceBriefInput),
    [referenceBriefInput]
  );

  const [subjectTwist, setSubjectTwist] = useState<string>('');
  const [selectedAngleId, setSelectedAngleId] = useState<ExpressHookAngleId>('curiosity');
  const [targetDurationSec, setTargetDurationSec] = useState<BriefDurationSec>(35);
  const [shootStyle, setShootStyle] = useState<ExpressShootStyleId>('talking_head');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genStepIndex, setGenStepIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync clean smart defaults whenever modal opens or selected reel changes
  useEffect(() => {
    if (!isOpen) return;
    const defaultTwist = deriveDefaultSubjectTwist(referenceBriefInput, creatorDna);
    setSubjectTwist(initialTopicHint.trim() || defaultTwist);
    setSelectedAngleId('curiosity');
    setErrorMsg(null);
    setIsGenerating(false);
    setGenStepIndex(0);

    const cat = String(activeReel.vault_category || '').toLowerCase();
    if (cat.includes('voiceover') || cat.includes('b-roll')) {
      setShootStyle('voiceover_broll');
    } else if (cat.includes('hybrid')) {
      setShootStyle('hybrid');
    } else {
      setShootStyle('talking_head');
    }

    const dur = activeReel.duration_sec;
    if (typeof dur === 'number' && Number.isFinite(dur)) {
      if (dur <= 25) setTargetDurationSec(20);
      else if (dur <= 40) setTargetDurationSec(35);
      else if (dur <= 52) setTargetDurationSec(45);
      else setTargetDurationSec(60);
    } else {
      setTargetDurationSec(35);
    }
  }, [isOpen, activeReel.shortcode, creatorDna.primaryNiche, initialTopicHint]);

  // Keyboard Escape close
  useEffect(() => {
    if (!isOpen || isGenerating) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isGenerating, onClose]);

  const hookCandidates = useMemo(
    () => buildAdaptedViralHookCandidates(referenceBriefInput, creatorDna, subjectTwist),
    [referenceBriefInput, creatorDna, subjectTwist]
  );

  const selectedHook =
    hookCandidates.find((h) => h.angleId === selectedAngleId) || hookCandidates[0];

  const handleBuildInstantDraft = (openInVideoEditor = false) => {
    const previewScript = buildInstantPreviewScriptFromReel({
      reel: referenceBriefInput,
      creatorDna,
      subjectTwist,
      selectedHook,
      allHooks: hookCandidates,
      targetDurationSec,
      shootStyle,
    });
    onScriptGenerated(previewScript, activeReel, { openInVideoEditor });
    onClose();
  };

  const handleAutoGenerate = async (openInVideoEditor = false) => {
    if (isGenerating) return;
    setErrorMsg(null);

    // If visitor is in unauthenticated preview mode without an API session, build an instant shoot-ready starter script immediately
    if (!hasActiveApiSession) {
      handleBuildInstantDraft(openInVideoEditor);
      return;
    }

    setIsGenerating(true);
    setGenStepIndex(0);
    const t1 = window.setTimeout(() => setGenStepIndex(1), 1600);
    const t2 = window.setTimeout(() => setGenStepIndex(2), 4200);

    try {
      const topPerfSignal = winningPerformanceHints[0]
        ? ` | Apply proven channel winning rule: ${winningPerformanceHints[0]}`
        : '';
      const payload = buildExpressGenerateBriefPayload({
        profileId,
        reel: referenceBriefInput,
        creatorDna,
        subjectTwist: `${subjectTwist}${topPerfSignal}`.trim(),
        selectedHook,
        targetDurationSec,
        shootStyle,
      });

      const resp = await aiFetch('/api/scripts/generate-from-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        script?: Record<string, unknown>;
        error?: string;
      };

      if (!resp.ok || !data.script) {
        if (resp.status === 401) {
          handleBuildInstantDraft(openInVideoEditor);
          return;
        }
        throw new Error(data.error || 'Could not generate script right now. Please try again.');
      }

      // Ensure the generated script preserves our 3 swappable viral hooks if the AI didn't return textHooks
      const enrichedScript: Record<string, unknown> = {
        ...data.script,
        textHooks:
          Array.isArray(data.script.textHooks) && data.script.textHooks.length > 0
            ? data.script.textHooks
            : hookCandidates.map((h) => ({
                id: h.id,
                style: h.style,
                label: h.angleLabel,
                text: h.spokenHook,
              })),
      };

      onScriptGenerated(enrichedScript, activeReel, { openInVideoEditor });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Script generation hit a snag. Try again or open an instant draft.'
      );
    } finally {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setIsGenerating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="reel-to-script-express-modal" lockScroll>
      <div
        data-testid="reel-to-script-express-backdrop"
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080C]/82 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4`}
        onClick={(e) => {
          if (e.target === e.currentTarget && !isGenerating) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="express-reel-script-title"
          data-testid="reel-to-script-express-modal"
          className="w-[calc(100vw-16px)] sm:w-[640px] max-w-full max-h-[92dvh] min-w-0 flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#111215] border border-white/[0.12] shadow-[0_28px_80px_rgba(0,0,0,0.85)] overflow-hidden"
        >
          {/* Sticky Header */}
          <div className="flex items-start justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4 border-b border-white/[0.08] bg-[#08090a] shrink-0 min-w-0">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#d0d6e0]">
                <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{sourceReel ? t('studio:auto.k1ClickReelScript') : t('studio:auto.k60SecondFirstScriptWin')}</span>
              </div>
              <h2
                id="express-reel-script-title"
                className="text-[16px] sm:text-[18px] font-semibold text-[#f7f8f8] tracking-tight mt-0.5 leading-snug"
              >
                {t('studio:expressModal.turnThisViralStructureIntoYour')}
              </h2>
            </div>

            <button
              type="button"
              data-testid="express-modal-close-btn"
              disabled={isGenerating}
              onClick={onClose}
              aria-label={t('studio:expressModal.closeReelToScriptExpress')}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-xl text-[#8D99A6] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0 disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
            {/* Live Performance Playbook Signal Active Banner */}
            {winningPerformanceHints.length > 0 && (
              <div
                data-testid="express-performance-feedback-banner"
                className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3.5 py-2.5 text-xs text-emerald-100"
              >
                <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-emerald-400">
                    {t('studio:expressModal.livePerformanceLoopActiveAutoApplied')}
                  </div>
                  <p className="mt-0.5 text-[12px] text-[#E2E8F0] leading-snug">
                    {winningPerformanceHints[0]}
                  </p>
                </div>
              </div>
            )}

            {/* Starter Reel Picker (shown only when launched from First Video 60s Quick-Win without a specific reel) */}
            {!sourceReel && (
              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-[0.07em] text-[#94A3B8]">
                  {t('studio:expressModal.n1PickAProvenViralStructure')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {starterPresets.map((preset) => {
                    const active = preset.id === selectedStarterId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`express-starter-preset-${preset.id}`}
                        onClick={() => setSelectedStarterId(preset.id)}
                        className={`text-left rounded-xl border p-2.5 transition-all cursor-pointer min-h-[44px] ${
                          active
                            ? 'bg-[#38bdf8]/12 border-[#38bdf8]/65 text-[#F8FAFC]'
                            : 'bg-[#0B0D10] border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="text-[10px] font-mono text-[#7dd3fc] truncate">
                          {preset.badge}
                        </div>
                        <div className="text-[12px] font-semibold mt-0.5 line-clamp-2 leading-snug">
                          {preset.reel.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Source Reel Viral Hook Summary Card */}
            <div
              data-testid="express-source-reel-card"
              className="rounded-xl border border-white/[0.09] bg-[#0B0D10] p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] text-[11px] font-semibold text-[#F8FAFC]">
                    @{sourceSummary.creatorHandle}
                  </span>
                  <span className="text-[11px] text-[#94A3B8] font-mono">
                    {sourceSummary.viewsLabel}
                  </span>
                  {sourceSummary.outlierLabel && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#7dd3fc]">
                      <Flame className="w-3 h-3" aria-hidden="true" />
                      {sourceSummary.outlierLabel}
                    </span>
                  )}
                </div>
                <span className="text-[10.5px] font-mono text-[#8D99A6]">
                  {sourceSummary.detectedFormat}
                </span>
              </div>

              <div className="text-[12.5px] text-[#E2E8F0] leading-snug">
                <span className="text-[#8D99A6] font-medium">{t('studio:expressModal.originalHook')}{' '}</span>
                {t('studio:expressModal.ldquo')}{sourceSummary.originalHook}{t('studio:expressModal.rdquo')}
              </div>

              <p className="text-[11.5px] text-[#94A3B8] leading-snug">
                <span className="text-[#38bdf8] font-medium">{t('studio:expressModal.whyItHeldViewers')}{' '}</span>
                {sourceSummary.whyItWorked}
              </p>
            </div>

            {/* 3 Instant Viral Hook Adaptation Angles */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.07em] text-[#94A3B8]">
                  {sourceReel ? t('studio:auto.k1PickYourOpeningViral') : t('studio:auto.k2PickYourOpeningViral')}
                </span>
                <span className="text-[11px] text-[#8D99A6]">{t('studio:expressModal.swappableAnytimeInStudio')}</span>
              </div>

              <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label={t('studio:expressModal.viralHookAngles')}>
                {hookCandidates.map((candidate) => {
                  const isSelected = candidate.angleId === selectedAngleId;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={`express-hook-option-${candidate.angleId}`}
                      onClick={() => setSelectedAngleId(candidate.angleId)}
                      className={`w-full text-left rounded-xl border p-3 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#38bdf8]/12 border-[#38bdf8]/70 ring-1 ring-[#38bdf8]/30'
                          : 'bg-[#0B0D10] border-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[11px] font-mono font-semibold uppercase tracking-[0.06em] ${
                            isSelected ? 'text-[#7dd3fc]' : 'text-[#94A3B8]'
                          }`}
                        >
                          {candidate.angleLabel}
                        </span>
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                            isSelected
                              ? 'bg-[#38bdf8] border-[#38bdf8] text-[#0B0D10]'
                              : 'border-white/[0.22]'
                          }`}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                      </div>
                      <p className="text-[13px] font-medium text-[#F8FAFC] mt-1 leading-snug">
                        {t('studio:expressModal.ldquo')}{candidate.spokenHook}{t('studio:expressModal.rdquo')}
                      </p>
                      <p className="text-[11px] text-[#8D99A6] mt-1 leading-snug">
                        {candidate.whyItWorks}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional 1-Line Topic Twist (Pre-filled so 0 typing is required) */}
            <div className="space-y-1.5">
              <label
                htmlFor="express-topic-twist"
                className="block text-[11px] font-mono uppercase tracking-[0.07em] text-[#94A3B8]"
              >
                {t('studio:expressModal.yourTopicTwist')}{' '}<span className="text-[#64748B] normal-case">{t('studio:expressModal.autoFilledEditIfYouWant')}</span>
              </label>
              <input
                id="express-topic-twist"
                data-testid="express-topic-twist-input"
                type="text"
                value={subjectTwist}
                onChange={(e) => setSubjectTwist(e.target.value)}
                placeholder={t('studio:expressModal.whatSpecificTipOrLessonAre')}
                className="w-full min-h-[44px] rounded-xl bg-[#0B0D10] border border-white/[0.12] focus:border-[#38bdf8]/70 focus:outline-none px-3.5 text-[13px] text-[#F8FAFC] placeholder:text-[#64748B]"
              />
            </div>

            {/* Compact Format + Length Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.07em] text-[#94A3B8]">
                  <Video className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:expressModal.shootFormat')}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SHOOT_STYLE_OPTIONS.map((opt) => {
                    const active = shootStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setShootStyle(opt.id)}
                        className={`min-h-[36px] px-2.5 rounded-lg border text-[11.5px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/65 text-[#7dd3fc]'
                            : 'bg-[#0B0D10] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {t(`studio:expressModal.shootStyles.${opt.id}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.07em] text-[#94A3B8]">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:expressModal.length')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {DURATION_OPTIONS.map((sec) => {
                    const active = targetDurationSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setTargetDurationSec(sec)}
                        className={`flex-1 min-h-[36px] rounded-lg border font-mono text-[11.5px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/65 text-[#7dd3fc]'
                            : 'bg-[#0B0D10] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live AI Generation Progress */}
            {isGenerating && (
              <div
                data-testid="express-generation-progress"
                className="rounded-xl border border-[#38bdf8]/35 bg-[#38bdf8]/[0.07] p-3.5 space-y-2"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#7dd3fc]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{t('studio:expressModal.autoGeneratingYourReadyToFilm')}</span>
                </div>
                <div className="space-y-1">
                  {GENERATION_STEPS.map((step, idx) => (
                    <div
                      key={step}
                      className={`flex items-center gap-2 text-[11.5px] ${
                        idx <= genStepIndex ? 'text-[#F8FAFC]' : 'text-[#64748B]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          idx < genStepIndex
                            ? 'bg-emerald-400'
                            : idx === genStepIndex
                              ? 'bg-[#38bdf8]'
                              : 'bg-white/20'
                        }`}
                      />
                      <span>{t(`studio:expressModal.genSteps.step${idx + 1}`)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Clear Error Recovery with Instant Starter Draft Option */}
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 space-y-2"
              >
                <p className="text-xs text-red-200">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => handleBuildInstantDraft(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7dd3fc] hover:underline cursor-pointer"
                >
                  <span>{t('studio:expressModal.openEditableStarterDraftInStudio')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Sticky Footer Actions */}
          <div className="px-4 py-3.5 sm:px-5 border-t border-white/[0.08] bg-[#0D1015] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="express-customize-brief-btn"
              disabled={isGenerating}
              onClick={() => {
                onClose();
                onCustomizeFullBrief(activeReel);
              }}
              className="inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-white/[0.10] bg-[#0B0D10] hover:border-white/[0.22] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#8D99A6]" aria-hidden="true" />
              <span>{t('studio:expressModal.fullBrief')}</span>
            </button>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                data-testid="express-generate-open-editor-btn"
                disabled={isGenerating}
                onClick={() => void handleAutoGenerate(true)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/12 hover:bg-[#38bdf8]/20 text-[#7dd3fc] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Scissors className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:expressModal.scriptVideoEditor')}</span>
              </button>

              <button
                type="button"
                data-testid="express-generate-script-btn"
                disabled={isGenerating}
                onClick={() => void handleAutoGenerate(false)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#0B0D10] text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{t('studio:expressModal.buildingScript')}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {hasActiveApiSession ? t('studio:auto.generateScript') : t('studio:auto.createScriptNow')}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};

export default ReelToScriptExpressModal;
