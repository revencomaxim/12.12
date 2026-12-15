import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { aiFetch, getActiveAuthToken } from '../utils/aiClientUtils';
import { OverlayPortal } from './OverlayPortal';
import type {
  BriefDnaSnapshot,
  BriefDurationSec,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  ScriptBriefMode,
} from '../types/scriptBrief';
import {
  BRIEF_DURATION_OPTIONS,
  buildDefaultBriefQuestions,
  resolveInitialBriefState,
  snapBriefDurationSec,
  toggleChipAnswerValue,
} from '../utils/scriptBriefModalUtils';

export interface ScriptBriefInterviewModalProps {
  isOpen: boolean;
  mode: ScriptBriefMode;
  profileId: string;
  referenceReel?: BriefReferenceReelInput | null;
  initialBrief?: {
    answers?: Record<string, string | string[]>;
    targetDurationSec?: BriefDurationSec;
    shootStyle?: string;
    referenceBlueprint?: BriefReferenceBlueprint | null;
  } | null;
  onClose: () => void;
  onScriptGenerated: (script: unknown) => void;
}

function formatViewsLabel(views?: number, outlierMultiplier?: number): string {
  const parts: string[] = [];
  if (typeof views === 'number' && Number.isFinite(views) && views > 0) {
    if (views >= 1_000_000) {
      parts.push(`${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`);
    } else if (views >= 1_000) {
      parts.push(`${Math.round(views / 1_000)}K views`);
    } else {
      parts.push(`${views.toLocaleString()} views`);
    }
  }
  if (
    typeof outlierMultiplier === 'number' &&
    Number.isFinite(outlierMultiplier) &&
    outlierMultiplier > 1
  ) {
    parts.push(`${outlierMultiplier.toFixed(1).replace(/\.0$/, '')}x outlier`);
  }
  return parts.join(' · ');
}

export const ScriptBriefInterviewModal: React.FC<ScriptBriefInterviewModalProps> = ({
  isOpen,
  mode,
  profileId,
  referenceReel = null,
  initialBrief = null,
  onClose,
  onScriptGenerated,
}) => {
  const [questions, setQuestions] = useState<BriefInterviewQuestion[]>(() =>
    buildDefaultBriefQuestions(mode, referenceReel)
  );
  const [referenceBlueprint, setReferenceBlueprint] = useState<BriefReferenceBlueprint | null>(
    initialBrief?.referenceBlueprint ?? null
  );
  const [dnaSnapshot, setDnaSnapshot] = useState<BriefDnaSnapshot | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [targetDurationSec, setTargetDurationSec] = useState<BriefDurationSec>(35);
  const [shootStyle, setShootStyle] = useState<string>('Talking Head + B-Roll');

  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isRefreshingQuestions, setIsRefreshingQuestions] = useState(false);
  const [questionsNotice, setQuestionsNotice] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateStageIndex, setGenerateStageIndex] = useState<0 | 1>(0);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const questionsAbortRef = useRef<AbortController | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const durationTouchedRef = useRef(false);
  const activeSessionKeyRef = useRef('');
  const latestOpenParamsRef = useRef({ referenceReel, initialBrief });
  latestOpenParamsRef.current = { referenceReel, initialBrief };

  const referenceKey =
    referenceReel?.shortcode || referenceReel?.id || referenceReel?.url || '';
  const initialBriefAnswersKey = useMemo(
    () => JSON.stringify(initialBrief?.answers || null),
    [initialBrief?.answers]
  );

  const fetchBriefQuestions = useCallback(
    async (opts: { isRefresh?: boolean } = {}) => {
      const isRefresh = Boolean(opts.isRefresh);
      if (questionsAbortRef.current) {
        questionsAbortRef.current.abort();
      }
      const controller = new AbortController();
      questionsAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 25_000);

      if (isRefresh) {
        setIsRefreshingQuestions(true);
      } else {
        setIsLoadingQuestions(true);
      }
      setQuestionsNotice(null);

      const { referenceReel: activeRefReel, initialBrief: activeInitBrief } =
        latestOpenParamsRef.current;

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const initialIdea =
          typeof answers.subject === 'string' && answers.subject.trim()
            ? answers.subject.trim().slice(0, 300)
            : undefined;

        const res = await aiFetch('/api/scripts/brief-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            profileId: profileId || 'default',
            mode,
            referenceReel: mode === 'adapt_reference' ? activeRefReel : null,
            ...(initialIdea ? { initialIdea } : {}),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BriefQuestionsResponse> & {
          error?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !Array.isArray(payload.questions) || payload.questions.length === 0) {
          throw new Error(
            payload.error || 'Could not customize brief questions right now.'
          );
        }

        setQuestions(payload.questions);
        if (payload.dnaSnapshot) {
          setDnaSnapshot(payload.dnaSnapshot);
        }
        if (mode === 'adapt_reference' && payload.referenceBlueprint) {
          setReferenceBlueprint(payload.referenceBlueprint);
          if (!activeInitBrief?.targetDurationSec && !durationTouchedRef.current) {
            setTargetDurationSec(
              snapBriefDurationSec(payload.referenceBlueprint.recommendedDurationSec)
            );
          }
        } else if (mode === 'from_scratch') {
          setReferenceBlueprint(null);
        }
      } catch (err) {
        if (controller.signal.aborted && err instanceof DOMException && err.name === 'AbortError') {
          if (isRefresh) {
            setQuestionsNotice(
              'Angle refresh timed out — showing current structured questions.'
            );
          } else {
            setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
            setQuestionsNotice(
              'Brief customization timed out — using structured Creator DNA prompts so you can continue.'
            );
          }
          return;
        }
        setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
        setQuestionsNotice(
          'Live angle suggestions were unavailable — using structured brief questions so you can continue.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (questionsAbortRef.current === controller) {
          questionsAbortRef.current = null;
        }
        setIsLoadingQuestions(false);
        setIsRefreshingQuestions(false);
      }
    },
    [mode, profileId, answers.subject]
  );

  // Reset state & fetch tailored questions whenever modal opens or target Reel/mode switches
  useEffect(() => {
    if (!isOpen) {
      questionsAbortRef.current?.abort();
      generateAbortRef.current?.abort();
      activeSessionKeyRef.current = '';
      setIsLoadingQuestions(false);
      setIsRefreshingQuestions(false);
      setIsGenerating(false);
      setGenerateError(null);
      return;
    }

    const sessionKey = `${mode}::${profileId}::${referenceKey}::${initialBriefAnswersKey}`;
    if (activeSessionKeyRef.current === sessionKey) {
      return;
    }
    activeSessionKeyRef.current = sessionKey;
    durationTouchedRef.current = false;

    const { referenceReel: activeRefReel, initialBrief: activeInitBrief } =
      latestOpenParamsRef.current;

    const initialState = resolveInitialBriefState({
      mode,
      referenceReel: activeRefReel,
      initialBrief: activeInitBrief,
    });
    setAnswers(initialState.answers);
    setTargetDurationSec(initialState.targetDurationSec);
    setShootStyle(initialState.shootStyle);
    setReferenceBlueprint(initialState.referenceBlueprint);
    setDnaSnapshot(null);
    setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
    setQuestionsNotice(null);
    setGenerateError(null);
    setIsGenerating(false);
    setGenerateStageIndex(0);

    // Fetch live DNA-tailored questions on open
    const controller = new AbortController();
    questionsAbortRef.current?.abort();
    questionsAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 25_000);
    setIsLoadingQuestions(true);

    void (async () => {
      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }
        const seedIdea =
          typeof initialState.answers.subject === 'string' && initialState.answers.subject.trim()
            ? initialState.answers.subject.trim().slice(0, 300)
            : undefined;

        const res = await aiFetch('/api/scripts/brief-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            profileId: profileId || 'default',
            mode,
            referenceReel: mode === 'adapt_reference' ? activeRefReel : null,
            ...(seedIdea ? { initialIdea: seedIdea } : {}),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BriefQuestionsResponse> & {
          error?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !Array.isArray(payload.questions) || payload.questions.length === 0) {
          throw new Error(
            payload.error || 'Could not load custom brief questions.'
          );
        }

        setQuestions(payload.questions);
        if (payload.dnaSnapshot) {
          setDnaSnapshot(payload.dnaSnapshot);
        }
        if (mode === 'adapt_reference' && payload.referenceBlueprint) {
          setReferenceBlueprint(payload.referenceBlueprint);
          if (!activeInitBrief?.targetDurationSec && !durationTouchedRef.current) {
            setTargetDurationSec(
              snapBriefDurationSec(payload.referenceBlueprint.recommendedDurationSec)
            );
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
          setQuestionsNotice(
            'Live angle suggestions were unavailable — using structured brief questions so you can continue.'
          );
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (questionsAbortRef.current === controller) {
          questionsAbortRef.current = null;
        }
        setIsLoadingQuestions(false);
      }
    })();

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isOpen, mode, profileId, referenceKey, initialBriefAnswersKey]);

  // Multi-stage generation feedback timer
  useEffect(() => {
    if (!isGenerating) {
      setGenerateStageIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setGenerateStageIndex(1);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [isGenerating]);

  // Escape closes the modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, onClose]);

  const subjectValue = String(answers.subject || '').trim();
  const canGenerate = subjectValue.length > 0 && !isGenerating;

  const handleSelectChip = (question: BriefInterviewQuestion, chip: string) => {
    const current = String(answers[question.id] || '');
    const nextVal = toggleChipAnswerValue(current, chip, question.selectionMode);
    setAnswers((prev) => ({
      ...prev,
      [question.id]: nextVal,
    }));
    if (question.id === 'shoot_style') {
      setShootStyle(nextVal || 'Talking Head + B-Roll');
    }
  };

  const handleTextAnswerChange = (questionId: string, value: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: value,
    }));
    if (questionId === 'shoot_style') {
      setShootStyle(value || 'Talking Head + B-Roll');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGenerate) return;

    setGenerateError(null);
    setIsGenerating(true);
    setGenerateStageIndex(0);

    const controller = new AbortController();
    generateAbortRef.current = controller;

    try {
      const token = await getActiveAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const cleanAnswers: Record<string, string> = {};
      for (const [k, v] of Object.entries(answers)) {
        const trimmed = String(v || '').trim();
        if (trimmed) cleanAnswers[k] = trimmed;
      }
      if (!cleanAnswers.shoot_style && shootStyle) {
        cleanAnswers.shoot_style = shootStyle;
      }

      const res = await aiFetch('/api/scripts/generate-from-brief', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          profileId: profileId || 'default',
          mode,
          referenceReel: mode === 'adapt_reference' ? referenceReel : null,
          referenceBlueprint: mode === 'adapt_reference' ? referenceBlueprint : null,
          answers: cleanAnswers,
          targetDurationSec,
          shootStyle: cleanAnswers.shoot_style || shootStyle,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        script?: unknown;
        error?: string;
        violations?: string[];
      };

      if (!res.ok || !data?.script) {
        const detail =
          Array.isArray(data?.violations) && data.violations.length > 0
            ? `${data.error || 'Generation failed validation.'} (${data.violations[0]})`
            : data?.error || 'Could not generate your script right now. Please try again.';
        throw new Error(detail);
      }

      onScriptGenerated(data.script);
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setGenerateError(
        err instanceof Error
          ? err.message
          : 'Script generation failed. Your brief answers are preserved—please try again.'
      );
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      setIsGenerating(false);
    }
  };

  const refHandleClean = useMemo(
    () => String(referenceReel?.creatorHandle || '').replace(/^@+/, '').trim(),
    [referenceReel?.creatorHandle]
  );

  const refMetricsLabel = useMemo(
    () => formatViewsLabel(referenceReel?.views, referenceReel?.outlierMultiplier),
    [referenceReel?.views, referenceReel?.outlierMultiplier]
  );

  if (!isOpen) return null;

  const generateProgressLabel =
    generateStageIndex === 0
      ? 'Applying your Creator DNA...'
      : 'Writing beat-by-beat spoken script & shot cues...';

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="script-brief-interview-modal"
      onForceClose={() => {
        if (!isGenerating) onClose();
      }}
      lockScroll
    >
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090C]/85 backdrop-blur-sm p-3 sm:p-6"
        onClick={() => {
          if (!isGenerating) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="script-brief-modal-title"
          data-testid="script-brief-interview-modal"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#0B1014] border border-[#1E2C35] rounded-xl shadow-2xl overflow-hidden text-[#F1F5F6]"
        >
          {/* Header */}
          <header className="px-5 py-4 border-b border-[#18242C] flex items-start justify-between gap-4 shrink-0 bg-[#090D11]">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#8CA0AB]">
                <span className="font-mono uppercase tracking-wider text-[#F28C28]">
                  {mode === 'adapt_reference' ? 'Adapt Structure' : 'Guided Script Brief'}
                </span>
                {dnaSnapshot && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      data-testid="brief-dna-snapshot-pill"
                      className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#112329] border border-[#2BB3C0]/30 text-[11px] font-medium text-[#7DE3ED]"
                    >
                      Creator DNA Active: {dnaSnapshot.primaryNiche} · {dnaSnapshot.language}
                    </span>
                  </>
                )}
              </div>
              <h2
                id="script-brief-modal-title"
                className="font-display text-lg sm:text-xl font-bold text-[#F1F5F6]"
              >
                {mode === 'adapt_reference'
                  ? 'Adapt This Format Into Your Voice'
                  : 'Build an Original DNA-Adapted Script'}
              </h2>
            </div>

            <button
              type="button"
              aria-label="Close creative brief modal"
              data-testid="script-brief-close-btn"
              disabled={isGenerating}
              onClick={onClose}
              className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-[#1E2C35] bg-[#0F171D] text-[#8CA0AB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          {/* Body */}
          <form
            id="script-brief-form"
            onSubmit={handleGenerate}
            className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5"
          >
            {/* Reference Blueprint Strip (Adapt Mode Only) */}
            {mode === 'adapt_reference' && (
              <section
                aria-label="Reference Reel structural blueprint"
                data-testid="brief-reference-blueprint-strip"
                className="rounded-lg border border-[#1E2C35] bg-[#0F161B] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {refHandleClean && (
                      <span className="font-semibold text-[#F1F5F6]">@{refHandleClean}</span>
                    )}
                    {refMetricsLabel && (
                      <span className="px-2 py-0.5 rounded-full bg-[#152028] border border-[#243540] font-mono tabular-nums text-[11px] text-[#C6D4DB]">
                        {refMetricsLabel}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-[#2BB3C0]">
                    Borrowing structure only — your topic &amp; voice
                  </span>
                </div>

                {referenceBlueprint ? (
                  <>
                    <p className="text-xs text-[#C6D4DB] leading-relaxed">
                      {referenceBlueprint.whyItWorked}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {referenceBlueprint.beatRhythm.map((beat, idx) => (
                        <React.Fragment key={`${beat}-${idx}`}>
                          <span className="px-2 py-0.5 rounded-full bg-[#141F26] border border-[#23323C] text-[11px] text-[#E2EBEE]">
                            {beat}
                          </span>
                          {idx < referenceBlueprint.beatRhythm.length - 1 && (
                            <span className="text-[11px] text-[#5B707B]" aria-hidden="true">
                              →
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[#8CA0AB]">
                    {isLoadingQuestions
                      ? 'Extracting pacing structure and hook mechanics...'
                      : 'Structure reference ready — answer the questions below to write this in your niche and voice.'}
                  </p>
                )}
              </section>
            )}

            {/* Inline Question Notice (graceful fallback when needed) */}
            {questionsNotice && (
              <div
                role="status"
                data-testid="brief-questions-fallback-notice"
                className="rounded-lg border border-[#F28C28]/35 bg-[#1B150C] px-3.5 py-2.5 text-xs text-[#FDE68A]"
              >
                {questionsNotice}
              </div>
            )}

            {/* Questions Section Header + Refresh Angle Ideas */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#A2B3BC]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>Answer briefly — quick-pick chips adapt to your Creator DNA</span>
              </div>

              <button
                type="button"
                data-testid="brief-refresh-angles-btn"
                disabled={isLoadingQuestions || isRefreshingQuestions || isGenerating}
                onClick={() => void fetchBriefQuestions({ isRefresh: true })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#22323C] bg-[#10181E] hover:border-[#2BB3C0]/60 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#2BB3C0] ${
                    isRefreshingQuestions ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {isRefreshingQuestions ? 'Refreshing Ideas...' : 'Refresh Angle Ideas'}
                </span>
              </button>
            </div>

            {/* Loading Skeleton vs Interactive Questions Stack */}
            {isLoadingQuestions ? (
              <div
                data-testid="brief-questions-skeleton"
                className="space-y-4 py-2"
                aria-busy="true"
              >
                <div className="flex items-center gap-2.5 text-xs text-[#7DE3ED]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                  <span>
                    Reading your Creator DNA &amp; decoding this video&apos;s structure...
                  </span>
                </div>
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="rounded-lg border border-[#18242C] bg-[#0F161B] p-4 space-y-2.5 animate-pulse"
                  >
                    <div className="h-3 w-32 rounded bg-[#1A2832]" />
                    <div className="h-4 w-3/4 rounded bg-[#16222B]" />
                    <div className="flex gap-2">
                      <div className="h-7 w-28 rounded-full bg-[#18242C]" />
                      <div className="h-7 w-36 rounded-full bg-[#18242C]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {questions.map((question) => {
                  const currentValue = String(answers[question.id] || '');
                  const isSubject = question.id === 'subject';
                  const inputId = `brief-input-${question.id}`;

                  return (
                    <div
                      key={question.id}
                      data-testid={`brief-question-${question.id}`}
                      className="rounded-lg border border-[#18242C] bg-[#0F161B] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={inputId}
                          className="text-xs font-semibold text-[#F1F5F6]"
                        >
                          {question.label}
                          {question.required && (
                            <span className="ml-1.5 text-[11px] font-medium text-[#F28C28]">
                              · Required
                            </span>
                          )}
                        </label>
                      </div>

                      <p className="text-xs text-[#C6D4DB] leading-relaxed">
                        {question.prompt}
                      </p>

                      {question.quickOptions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {question.quickOptions.map((chip) => {
                            const selected = currentValue.trim() === chip.trim();
                            return (
                              <button
                                key={chip}
                                type="button"
                                disabled={isGenerating}
                                onClick={() => handleSelectChip(question, chip)}
                                aria-pressed={selected}
                                className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                  selected
                                    ? 'bg-[#12323A] border-[#2BB3C0] text-[#E6FAFC] font-semibold'
                                    : 'bg-[#090E12] border-[#22323C] text-[#B8C7CF] hover:border-[#2BB3C0]/55 hover:text-[#F1F5F6]'
                                }`}
                              >
                                {chip}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {question.selectionMode === 'text_with_chips' ? (
                        isSubject ? (
                          <textarea
                            id={inputId}
                            rows={2}
                            required
                            disabled={isGenerating}
                            value={currentValue}
                            onChange={(e) =>
                              handleTextAnswerChange(question.id, e.target.value)
                            }
                            placeholder={
                              question.placeholder ||
                              'Describe your specific topic, point of view, or lesson...'
                            }
                            className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-md focus:outline-none focus:border-[#2BB3C0] disabled:opacity-60"
                          />
                        ) : (
                          <input
                            id={inputId}
                            type="text"
                            disabled={isGenerating}
                            value={currentValue}
                            onChange={(e) =>
                              handleTextAnswerChange(question.id, e.target.value)
                            }
                            placeholder={
                              question.placeholder || 'Pick an angle above or type your own...'
                            }
                            className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-md focus:outline-none focus:border-[#2BB3C0] disabled:opacity-60"
                          />
                        )
                      ) : (
                        <input
                          id={inputId}
                          type="text"
                          disabled={isGenerating}
                          value={currentValue}
                          onChange={(e) =>
                            handleTextAnswerChange(question.id, e.target.value)
                          }
                          placeholder={
                            question.placeholder || 'Or type a custom preference...'
                          }
                          className="w-full px-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#1E2B34] rounded-md focus:outline-none focus:border-[#2BB3C0] disabled:opacity-60"
                        />
                      )}

                      {question.helperText && (
                        <p className="text-[11px] text-[#7D939E]">{question.helperText}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Target Length Pills */}
            <section
              aria-label="Target video duration"
              className="rounded-lg border border-[#18242C] bg-[#0F161B] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                  <Clock className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                  <span>Target Length</span>
                </div>
                <span className="font-mono tabular-nums text-xs text-[#8CA0AB]">
                  ~{Math.round(targetDurationSec * 2.4)} spoken words paced at 2.4 wps
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {BRIEF_DURATION_OPTIONS.map((sec) => {
                  const active = targetDurationSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      data-testid={`brief-duration-${sec}s`}
                      disabled={isGenerating}
                      aria-pressed={active}
                      onClick={() => {
                        durationTouchedRef.current = true;
                        setTargetDurationSec(sec);
                      }}
                      className={`px-3.5 py-1.5 rounded-full font-mono tabular-nums text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#F28C28] border-[#F28C28] text-[#070B0E] font-bold'
                          : 'bg-[#090E12] border-[#22323C] text-[#C6D4DB] hover:border-[#F28C28]/60 hover:text-[#F1F5F6]'
                      }`}
                    >
                      {sec}s
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Inline Red Error Banner (preserves user answers on failure) */}
            {generateError && (
              <div
                role="alert"
                data-testid="script-brief-generate-error"
                className="rounded-lg border border-[#EF4444]/45 bg-[#231013] px-4 py-3 flex items-start gap-2.5 text-xs text-[#FCA5A5]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" aria-hidden="true" />
                <span>{generateError}</span>
              </div>
            )}
          </form>

          {/* Footer */}
          <footer className="px-5 py-3.5 border-t border-[#18242C] bg-[#090D11] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-[#8CA0AB] min-w-0">
              {isGenerating ? (
                <span className="inline-flex items-center gap-2 text-[#7DE3ED]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                  <span>{generateProgressLabel}</span>
                </span>
              ) : !subjectValue ? (
                <span>Enter or pick a subject above to unlock generation.</span>
              ) : (
                <span>Your Creator DNA, voice, and taboo rules will be applied automatically.</span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="script-brief-cancel-btn"
                disabled={isGenerating}
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-[#22323C] bg-[#10181E] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                Cancel
              </button>

              <button
                type="submit"
                form="script-brief-form"
                data-testid="script-brief-generate-btn"
                disabled={!canGenerate}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#FF9E3D] text-[#070B0E] text-xs font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Generating Script...</span>
                  </>
                ) : (
                  <>
                    <span>Generate My Script</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </footer>
        </div>
      </div>
    </OverlayPortal>
  );
};
