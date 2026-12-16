import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  aiFetch,
  getActiveAuthToken,
  getActiveCreatorAIContext,
  getActiveCreatorMemory,
  getActiveVoiceDna,
} from '../utils/aiClientUtils';
import { OverlayPortal } from './OverlayPortal';
import { BriefHookBankPickerModal } from './BriefHookBankPickerModal';
import type {
  BriefDnaSnapshot,
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionsResponse,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  HookSelectionMode,
  ReferenceAnalysisDepth,
  ScriptBriefMode,
  SelectedHookBankItem,
} from '../types/scriptBrief';
import {
  BRIEF_DURATION_OPTIONS,
  BRIEF_QUESTIONS_TIMEOUT_MS,
  buildBriefCreatorDnaPayload,
  buildDefaultBriefQuestions,
  deriveHookSelectionMode,
  resolveInitialBriefState,
  snapBriefDurationSec,
  toggleChipAnswerValue,
} from '../utils/scriptBriefModalUtils';
import {
  buildAvoidRecentAngles,
  recordShownSparkAngles,
} from '../utils/sparkHistoryUtils';

export interface ScriptBriefInterviewModalProps {
  isOpen: boolean;
  mode: ScriptBriefMode;
  profileId: string;
  userId?: string;
  creatorDna?: Record<string, unknown> | null;
  referenceReel?: BriefReferenceReelInput | null;
  initialBrief?: {
    answers?: Record<string, string | string[]>;
    targetDurationSec?: BriefDurationSec;
    shootStyle?: string;
    referenceBlueprint?: BriefReferenceBlueprint | null;
    hookSelectionMode?: HookSelectionMode;
    selectedHookBankItem?: SelectedHookBankItem | null;
    additionalQuestions?: BriefDynamicQuestion[];
    dynamicQuestions?: BriefDynamicQuestion[];
    dynamicAnswers?: Record<string, string>;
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

function formatAnalysisDepthBadge(depth?: ReferenceAnalysisDepth | string): string {
  if (depth === 'full_multimodal' || depth === 'full_dissection') {
    return 'Full Multimodal Analysis';
  }
  if (depth === 'transcript_only') {
    return 'Transcript Analysis';
  }
  return 'Caption & Metrics';
}

function collectSparkOptionsFromQuestions(questions: BriefInterviewQuestion[]): string[] {
  const collected: string[] = [];
  for (const q of questions) {
    if (q.id === 'subject' || q.id === 'hook_angle') {
      for (const opt of q.quickOptions || []) {
        if (opt && opt.trim()) collected.push(opt.trim());
      }
    }
  }
  return collected;
}

export const ScriptBriefInterviewModal: React.FC<ScriptBriefInterviewModalProps> = ({
  isOpen,
  mode,
  profileId,
  userId = 'local-user',
  creatorDna = null,
  referenceReel = null,
  initialBrief = null,
  onClose,
  onScriptGenerated,
}) => {
  const [questions, setQuestions] = useState<BriefInterviewQuestion[]>(() =>
    buildDefaultBriefQuestions(mode, referenceReel)
  );
  const [dynamicQuestions, setDynamicQuestions] = useState<BriefDynamicQuestion[]>(
    () =>
      (initialBrief?.additionalQuestions ?? initialBrief?.dynamicQuestions)?.slice(0, 3) ?? []
  );
  const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, string>>(
    () => initialBrief?.dynamicAnswers ?? {}
  );
  const [referenceBlueprint, setReferenceBlueprint] = useState<BriefReferenceBlueprint | null>(
    initialBrief?.referenceBlueprint ?? null
  );
  const [showBlueprintInspector, setShowBlueprintInspector] = useState(false);

  const [dnaSnapshot, setDnaSnapshot] = useState<BriefDnaSnapshot | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hookSelectionMode, setHookSelectionMode] =
    useState<HookSelectionMode>('reference_default');
  const [selectedHookBankItem, setSelectedHookBankItem] =
    useState<SelectedHookBankItem | null>(null);
  const [hookBankOpen, setHookBankOpen] = useState(false);

  const [targetDurationSec, setTargetDurationSec] = useState<BriefDurationSec>(35);
  const [shootStyle, setShootStyle] = useState<string>('Talking Head + B-Roll');

  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isRefreshingQuestions, setIsRefreshingQuestions] = useState(false);
  const [questionsError, setQuestionsError] = useState<{
    message: string;
    wasRefresh: boolean;
  } | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateStageIndex, setGenerateStageIndex] = useState<0 | 1>(0);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const questionsAbortRef = useRef<AbortController | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const durationTouchedRef = useRef(false);
  const activeSessionKeyRef = useRef('');
  const latestOpenParamsRef = useRef({ referenceReel, initialBrief, creatorDna });
  latestOpenParamsRef.current = { referenceReel, initialBrief, creatorDna };
  const latestQuestionsRef = useRef(questions);
  latestQuestionsRef.current = questions;
  const latestBlueprintRef = useRef(referenceBlueprint);
  latestBlueprintRef.current = referenceBlueprint;

  const referenceKey =
    referenceReel?.shortcode || referenceReel?.id || referenceReel?.url || '';
  const initialBriefAnswersKey = useMemo(
    () => JSON.stringify(initialBrief?.answers || null),
    [initialBrief?.answers]
  );

  const resolveLiveCreatorDnaPayload = useCallback(() => {
    return buildBriefCreatorDnaPayload({
      propCreatorDna: latestOpenParamsRef.current.creatorDna,
      aiContext: getActiveCreatorAIContext() as Record<string, unknown> | null,
      voiceDna: getActiveVoiceDna() as Record<string, unknown> | null,
      creatorMemory: getActiveCreatorMemory() as Record<string, unknown> | null,
    });
  }, []);

  const fetchBriefQuestions = useCallback(
    async (opts: { isRefresh?: boolean; refreshSparksOnly?: boolean; seedIdeaOverride?: string } = {}) => {
      const isRefresh = Boolean(opts.isRefresh);
      const refreshSparksOnly = Boolean(opts.refreshSparksOnly);
      if (questionsAbortRef.current) {
        questionsAbortRef.current.abort();
      }
      const controller = new AbortController();
      questionsAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, BRIEF_QUESTIONS_TIMEOUT_MS);

      if (isRefresh) {
        setIsRefreshingQuestions(true);
      } else {
        setIsLoadingQuestions(true);
      }
      setQuestionsError(null);

      const { referenceReel: activeRefReel, initialBrief: activeInitBrief } =
        latestOpenParamsRef.current;

      // Record currently shown sparks before refreshing so the next batch never repeats them
      const currentlyShownSparks = collectSparkOptionsFromQuestions(latestQuestionsRef.current);
      if (isRefresh && currentlyShownSparks.length > 0) {
        recordShownSparkAngles(profileId, currentlyShownSparks);
      }
      const avoidRecentAngles = buildAvoidRecentAngles(
        profileId,
        isRefresh ? currentlyShownSparks : []
      );

      try {
        const token = await getActiveAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const initialIdea =
          typeof opts.seedIdeaOverride === 'string' && opts.seedIdeaOverride.trim()
            ? opts.seedIdeaOverride.trim().slice(0, 300)
            : typeof answers.subject === 'string' && answers.subject.trim()
              ? answers.subject.trim().slice(0, 300)
              : undefined;

        const liveCreatorDna = resolveLiveCreatorDnaPayload();

        const res = await aiFetch('/api/scripts/brief-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            profileId: profileId || 'default',
            mode,
            referenceReel: mode === 'adapt_reference' ? activeRefReel : null,
            ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
            ...(initialIdea ? { initialIdea } : {}),
            ...(avoidRecentAngles.length > 0 ? { avoidRecentAngles } : {}),
            ...(refreshSparksOnly && latestBlueprintRef.current
              ? {
                  existingBlueprint: latestBlueprintRef.current,
                  refreshSparksOnly: true,
                }
              : {}),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<BriefQuestionsResponse> & {
          error?: string;
        };

        if (controller.signal.aborted && !didTimeout) return;

        if (!res.ok || !Array.isArray(payload.questions) || payload.questions.length === 0) {
          throw new Error(
            payload.error || `Brief API returned HTTP ${res.status}.`
          );
        }

        setQuestions(payload.questions);
        recordShownSparkAngles(profileId, collectSparkOptionsFromQuestions(payload.questions));

        if (!refreshSparksOnly) {
          const extraQs = Array.isArray(payload.additionalQuestions)
            ? payload.additionalQuestions
            : Array.isArray(payload.dynamicQuestions)
              ? payload.dynamicQuestions
              : [];
          setDynamicQuestions(extraQs.slice(0, 3));
        }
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
        if (didTimeout) {
          if (!isRefresh) {
            setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
          }
          setQuestionsError({
            message: `Request timed out after ${Math.round(BRIEF_QUESTIONS_TIMEOUT_MS / 1000)}s.`,
            wasRefresh: isRefresh,
          });
          return;
        }
        if (controller.signal.aborted) {
          return;
        }
        if (!isRefresh) {
          setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
        }
        const shortReason =
          err instanceof Error && err.message.trim()
            ? err.message.trim().slice(0, 180)
            : 'Could not load Creator DNA sparks right now.';
        setQuestionsError({
          message: shortReason,
          wasRefresh: isRefresh,
        });
      } finally {
        window.clearTimeout(timeoutId);
        if (questionsAbortRef.current === controller) {
          questionsAbortRef.current = null;
        }
        setIsLoadingQuestions(false);
        setIsRefreshingQuestions(false);
      }
    },
    [mode, profileId, answers.subject, resolveLiveCreatorDnaPayload]
  );

  const latestFetchQuestionsRef = useRef(fetchBriefQuestions);
  latestFetchQuestionsRef.current = fetchBriefQuestions;

  // Reset state & fetch tailored questions + deep blueprint whenever modal opens or target Reel/mode switches
  useEffect(() => {
    if (!isOpen) {
      questionsAbortRef.current?.abort();
      generateAbortRef.current?.abort();
      activeSessionKeyRef.current = '';
      setIsLoadingQuestions(false);
      setIsRefreshingQuestions(false);
      setIsGenerating(false);
      setGenerateError(null);
      setQuestionsError(null);
      setHookBankOpen(false);
      setShowBlueprintInspector(false);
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
    setHookSelectionMode(initialState.hookSelectionMode);
    setSelectedHookBankItem(initialState.selectedHookBankItem);
    setDynamicQuestions(initialState.dynamicQuestions);
    setDynamicAnswers(initialState.dynamicAnswers);
    setShowBlueprintInspector(false);
    setHookBankOpen(false);
    setDnaSnapshot(null);
    setQuestions(buildDefaultBriefQuestions(mode, activeRefReel));
    setQuestionsError(null);
    setGenerateError(null);
    setIsGenerating(false);
    setGenerateStageIndex(0);

    const seedIdea =
      typeof initialState.answers.subject === 'string' && initialState.answers.subject.trim()
        ? initialState.answers.subject.trim().slice(0, 300)
        : undefined;

    void latestFetchQuestionsRef.current({
      isRefresh: false,
      refreshSparksOnly: false,
      seedIdeaOverride: seedIdea,
    });

    return () => {
      questionsAbortRef.current?.abort();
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

  // Escape closes Hook Bank picker first, otherwise closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) {
        e.stopPropagation();
        if (hookBankOpen) {
          setHookBankOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, hookBankOpen, onClose]);

  const subjectValue = String(answers.subject || '').trim();
  const canGenerate = subjectValue.length > 0 && !isGenerating;

  const effectiveHookMode = useMemo(
    () =>
      deriveHookSelectionMode({
        hookAngleText: answers.hook_angle || '',
        explicitMode: hookSelectionMode,
        selectedHookBankItem,
      }),
    [answers.hook_angle, hookSelectionMode, selectedHookBankItem]
  );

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
    if (question.id === 'hook_angle') {
      setSelectedHookBankItem(null);
      setHookSelectionMode(nextVal.trim() ? 'custom' : 'reference_default');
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
    if (questionId === 'hook_angle') {
      setSelectedHookBankItem(null);
      setHookSelectionMode(value.trim() ? 'custom' : 'reference_default');
    }
  };

  const handleSelectFromHookBank = (item: SelectedHookBankItem) => {
    setSelectedHookBankItem(item);
    setHookSelectionMode('hook_bank');
    setAnswers((prev) => ({
      ...prev,
      hook_angle: item.text,
    }));
  };

  const handleResetToReferenceHook = () => {
    setSelectedHookBankItem(null);
    setHookSelectionMode('reference_default');
    setAnswers((prev) => ({
      ...prev,
      hook_angle: '',
    }));
  };

  const handleDynamicAnswerChange = (questionId: string, value: string) => {
    setDynamicAnswers((prev) => ({
      ...prev,
      [questionId]: value,
    }));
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

      const cleanDynamicAnswers: Record<string, string> = {};
      for (const [k, v] of Object.entries(dynamicAnswers)) {
        const trimmed = String(v || '').trim();
        if (trimmed) cleanDynamicAnswers[k] = trimmed;
      }

      const liveCreatorDna = resolveLiveCreatorDnaPayload();

      const res = await aiFetch('/api/scripts/generate-from-brief', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          profileId: profileId || 'default',
          mode,
          referenceReel: mode === 'adapt_reference' ? referenceReel : null,
          referenceBlueprint: mode === 'adapt_reference' ? referenceBlueprint : null,
          ...(Object.keys(liveCreatorDna).length > 0 ? { creatorDna: liveCreatorDna } : {}),
          answers: cleanAnswers,
          hookSelectionMode: effectiveHookMode,
          selectedHookBankItem:
            effectiveHookMode === 'hook_bank' ? selectedHookBankItem : null,
          additionalQuestions: dynamicQuestions.slice(0, 3),
          dynamicQuestions: dynamicQuestions.slice(0, 3),
          dynamicAnswers: cleanDynamicAnswers,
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
      ? 'Mapping Creator DNA onto reference beat structure...'
      : 'Writing beat-by-beat spoken lines, visual grammar & cut cues...';

  return (
    <>
      <OverlayPortal
        tier="MODAL_DIALOG"
        overlayId="script-brief-interview-modal"
        onForceClose={() => {
          if (!isGenerating && !hookBankOpen) onClose();
        }}
        lockScroll
      >
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090C]/85 backdrop-blur-sm p-3 sm:p-6"
          onClick={() => {
            if (!isGenerating && !hookBankOpen) onClose();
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
              {/* Reference Blueprint Strip (Adapt Mode Only — Compact Summary + Optional Collapsible Inspector) */}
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
                      {referenceBlueprint && (
                        <span
                          data-testid="brief-analysis-depth-badge"
                          className="px-2 py-0.5 rounded-full bg-[#10242A] border border-[#2BB3C0]/30 text-[10px] font-medium text-[#7DE3ED]"
                        >
                          {formatAnalysisDepthBadge(referenceBlueprint.analysisDepth)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-[#2BB3C0]">
                        Structure only — your voice
                      </span>
                      {referenceBlueprint && (
                        <button
                          type="button"
                          data-testid="brief-toggle-blueprint-inspector"
                          aria-expanded={showBlueprintInspector}
                          onClick={() => setShowBlueprintInspector((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#22323C] bg-[#0B1217] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer"
                        >
                          <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                          <span>Reference Blueprint</span>
                          {showBlueprintInspector ? (
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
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

                      {/* Collapsible Structured Reference Blueprint Inspector (Clean Human-Readable View, Never Raw JSON) */}
                      {showBlueprintInspector && (
                        <div
                          data-testid="brief-blueprint-inspector-panel"
                          className="mt-2 pt-3 border-t border-[#1D2B34] grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]"
                        >
                          <div className="rounded-md bg-[#0A1014] border border-[#1B2831] p-2.5 space-y-1">
                            <div className="font-mono uppercase tracking-wider text-[10px] text-[#F28C28]">
                              Opening Hook Mechanic
                            </div>
                            <p className="font-semibold text-[#F1F5F6]">
                              {referenceBlueprint.hook?.mechanicType || referenceBlueprint.hookMechanic}
                            </p>
                            {referenceBlueprint.hook?.firstThreeSecondsAction && (
                              <p className="text-[#A8BAC4] leading-snug">
                                {referenceBlueprint.hook.firstThreeSecondsAction}
                              </p>
                            )}
                          </div>

                          <div className="rounded-md bg-[#0A1014] border border-[#1B2831] p-2.5 space-y-1">
                            <div className="font-mono uppercase tracking-wider text-[10px] text-[#2BB3C0]">
                              Visual Grammar &amp; Pacing
                            </div>
                            <p className="text-[#C6D4DB] leading-snug">
                              {referenceBlueprint.visualGrammar?.cutRhythm ||
                                referenceBlueprint.storytellingAndRetention?.pacingRhythm}
                            </p>
                            {referenceBlueprint.visualGrammar?.framingAndBalance && (
                              <p className="text-[#8CA0AB] leading-snug">
                                {referenceBlueprint.visualGrammar.framingAndBalance}
                              </p>
                            )}
                          </div>

                          {Array.isArray(referenceBlueprint.beatSkeleton) &&
                            referenceBlueprint.beatSkeleton.length > 0 && (
                              <div className="sm:col-span-2 rounded-md bg-[#0A1014] border border-[#1B2831] p-2.5 space-y-1.5">
                                <div className="font-mono uppercase tracking-wider text-[10px] text-[#7DE3ED]">
                                  Ordered Beat Skeleton ({referenceBlueprint.beatSkeleton.length} Beats)
                                </div>
                                <div className="space-y-1">
                                  {referenceBlueprint.beatSkeleton.map((b) => (
                                    <div
                                      key={`skeleton-${b.index}-${b.label}`}
                                      className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] py-0.5 border-b border-[#141F26] last:border-b-0"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-mono text-[#7D939E] mr-1.5">
                                          {b.index}.
                                        </span>
                                        <span className="font-semibold text-[#E6F1F5]">
                                          {b.label}
                                        </span>
                                        <span className="text-[#9AB0BC] ml-1.5">
                                          — {b.purpose}
                                        </span>
                                      </div>
                                      <span className="font-mono tabular-nums text-[10px] text-[#7DE3ED] shrink-0">
                                        {Math.round((b.durationRatio || 0) * 100)}%
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                          {referenceBlueprint.cta?.type && (
                            <div className="sm:col-span-2 rounded-md bg-[#0A1014] border border-[#1B2831] p-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-mono uppercase tracking-wider text-[10px] text-[#F28C28] mr-2">
                                  CTA Pattern:
                                </span>
                                <span className="text-[#E2EBEE] font-medium">
                                  {referenceBlueprint.cta.type}
                                </span>
                                {referenceBlueprint.cta.wordingPattern && (
                                  <span className="text-[#9AB0BC] ml-1.5">
                                    · {referenceBlueprint.cta.wordingPattern}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-[#8CA0AB]">
                      {isLoadingQuestions
                        ? 'Extracting full beat skeleton, hook mechanics, and visual grammar...'
                        : 'Structure reference ready — answer the questions below to write this in your niche and voice.'}
                    </p>
                  )}
                </section>
              )}

              {/* Inline Error Notice with actual short reason + one-click Retry */}
              {questionsError && (
                <div
                  role="status"
                  data-testid="brief-questions-fallback-notice"
                  className="rounded-lg border border-[#F28C28]/40 bg-[#1B150C] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs text-[#FDE68A]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-3.5 h-3.5 text-[#F28C28] shrink-0" aria-hidden="true" />
                    <span className="break-words">{questionsError.message}</span>
                  </div>
                  <button
                    type="button"
                    data-testid="brief-questions-retry-btn"
                    disabled={isLoadingQuestions || isRefreshingQuestions || isGenerating}
                    onClick={() =>
                      void fetchBriefQuestions({
                        isRefresh: questionsError.wasRefresh,
                        refreshSparksOnly: questionsError.wasRefresh && Boolean(referenceBlueprint),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#F28C28]/50 bg-[#2A1E0E] hover:bg-[#3A2912] text-[11px] font-semibold text-[#FEF3C7] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${
                        isLoadingQuestions || isRefreshingQuestions ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {/* Questions Section Header (single Refresh Sparks button lives inside Q1 below) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#A2B3BC]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span>Answer briefly — Idea Sparks adapt to your Creator DNA without repeating</span>
                </div>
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
                      Reading your Creator DNA &amp; extracting deep reference blueprint...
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
                    const isHookAngle = question.id === 'hook_angle';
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
                            className="text-xs font-semibold text-[#F1F5F6] inline-flex items-center gap-1.5"
                          >
                            <span>{question.label}</span>
                            {question.required && (
                              <span className="text-[11px] font-medium text-[#F28C28]">
                                · Required
                              </span>
                            )}
                          </label>

                          {/* Q1: Single unified Refresh Sparks trigger */}
                          {isSubject && (
                            <button
                              type="button"
                              data-testid="brief-refresh-sparks-btn"
                              disabled={isLoadingQuestions || isRefreshingQuestions || isGenerating}
                              onClick={() =>
                                void fetchBriefQuestions({
                                  isRefresh: true,
                                  refreshSparksOnly: true,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#22323C] bg-[#0A1116] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${isRefreshingQuestions ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                              />
                              <span>
                                {isRefreshingQuestions ? 'Refreshing Sparks...' : 'Refresh Sparks'}
                              </span>
                            </button>
                          )}

                          {/* Q4: Inline Open Hook Bank trigger + Mode Badge + Reset */}
                          {isHookAngle && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {effectiveHookMode === 'hook_bank' && (
                                <span
                                  data-testid="brief-hook-bank-active-badge"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2BB3C0]/15 border border-[#2BB3C0]/45 text-[10px] font-semibold text-[#7DE3ED]"
                                >
                                  <Bookmark className="w-2.5 h-2.5" aria-hidden="true" />
                                  Hook Bank
                                </span>
                              )}

                              {effectiveHookMode !== 'reference_default' &&
                                mode === 'adapt_reference' && (
                                  <button
                                    type="button"
                                    data-testid="brief-reset-reference-hook-btn"
                                    disabled={isGenerating}
                                    onClick={handleResetToReferenceHook}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#22323C] bg-[#0B1217] hover:border-[#F28C28]/60 text-[11px] text-[#B8C7CF] hover:text-[#FDE68A] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                    <span>Reset to Reference Hook</span>
                                  </button>
                                )}

                              <button
                                type="button"
                                data-testid="brief-open-hook-bank-btn"
                                disabled={isGenerating}
                                onClick={() => setHookBankOpen(true)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2BB3C0]/50 bg-[#0E2329] hover:bg-[#13313A] text-[11px] font-semibold text-[#8CE9F2] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Bookmark className="w-3 h-3" aria-hidden="true" />
                                <span>Open Hook Bank</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <p className="text-xs text-[#C6D4DB] leading-relaxed">
                          {question.prompt}
                        </p>

                        {/* Q4 Reference Hook Fallback Indicator */}
                        {isHookAngle &&
                          mode === 'adapt_reference' &&
                          effectiveHookMode === 'reference_default' && (
                            <div
                              data-testid="brief-reference-hook-default-indicator"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0A181D] border border-[#2BB3C0]/25 text-[11px] text-[#8CC5CE]"
                            >
                              <Sparkles className="w-3 h-3 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                              <span>
                                Using reference video&apos;s opening hook structure
                                {referenceBlueprint?.hook?.mechanicType
                                  ? ` (${referenceBlueprint.hook.mechanicType})`
                                  : ''}
                              </span>
                            </div>
                          )}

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

                  {/* Adaptive Missing-Context Dynamic Questions (0–3 — rendered ONLY when structure needs extra creator slots) */}
                  {dynamicQuestions.length > 0 && (
                    <section
                      aria-label="Additional context needed for this script structure"
                      data-testid="brief-dynamic-questions-section"
                      className="space-y-3 pt-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#FDE68A]">
                          <Layers className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                          <span>Additional Context Needed for This Script Structure</span>
                        </div>
                        <span className="text-[11px] text-[#7D939E]">
                          Optional — leave blank to let AI adapt cleanly
                        </span>
                      </div>

                      {dynamicQuestions.map((dq) => {
                        const val = String(dynamicAnswers[dq.id] || '');
                        const dynInputId = `brief-dynamic-input-${dq.id}`;
                        return (
                          <div
                            key={dq.id}
                            data-testid={`brief-dynamic-question-${dq.id}`}
                            className="rounded-lg border border-[#2C2417] bg-[#12120E] p-4 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor={dynInputId}
                                className="text-xs font-semibold text-[#F1F5F6]"
                              >
                                {dq.label}
                              </label>
                              <span className="px-2 py-0.5 rounded-full bg-[#1E1910] border border-[#F28C28]/35 text-[10px] font-mono text-[#FDE68A]">
                                Beat {dq.targetBeatIndex}: {dq.targetBeatLabel}
                              </span>
                            </div>

                            <p
                              data-testid={`brief-dynamic-why-${dq.id}`}
                              className="text-[11px] text-[#F2B872] leading-snug"
                            >
                              Why this matters: {dq.whyNeeded}
                            </p>

                            <p className="text-xs text-[#D5DFE4] leading-relaxed">
                              {dq.question}
                            </p>

                            {dq.quickOptions.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {dq.quickOptions.map((chip) => {
                                  const selected = val.trim() === chip.trim();
                                  return (
                                    <button
                                      key={chip}
                                      type="button"
                                      disabled={isGenerating}
                                      onClick={() =>
                                        handleDynamicAnswerChange(
                                          dq.id,
                                          selected ? '' : chip
                                        )
                                      }
                                      aria-pressed={selected}
                                      className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                        selected
                                          ? 'bg-[#2A2010] border-[#F28C28] text-[#FEF3C7] font-semibold'
                                          : 'bg-[#090E12] border-[#263038] text-[#B8C7CF] hover:border-[#F28C28]/55 hover:text-[#F1F5F6]'
                                      }`}
                                    >
                                      {chip}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            <input
                              id={dynInputId}
                              type="text"
                              disabled={isGenerating}
                              value={val}
                              onChange={(e) =>
                                handleDynamicAnswerChange(dq.id, e.target.value)
                              }
                              placeholder={
                                dq.placeholder ||
                                'Optional — skip if you prefer AI to adapt this beat cleanly'
                              }
                              className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#263038] rounded-md focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                            />
                          </div>
                        );
                      })}
                    </section>
                  )}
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
                  <span>Enter or pick an Idea Spark above to unlock generation.</span>
                ) : (
                  <span>Your Creator DNA, reference beat structure, and voice rules are ready.</span>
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

      {/* In-Place Smart Hook Bank Picker Modal (analyzes live Q1–Q4 + Reference + DNA; preserves all answers) */}
      <BriefHookBankPickerModal
        isOpen={hookBankOpen}
        userId={userId}
        profileId={profileId}
        mode={mode}
        selectedHookId={selectedHookBankItem?.id ?? null}
        hookSelectionMode={effectiveHookMode}
        briefContext={{
          subject: answers.subject || '',
          videoGoal: answers.video_goal || '',
          personalProof: answers.personal_proof || '',
          currentHookDraft: answers.hook_angle || '',
          shootStyle: answers.shoot_style || shootStyle,
        }}
        referenceReel={mode === 'adapt_reference' ? referenceReel : null}
        referenceBlueprint={mode === 'adapt_reference' ? referenceBlueprint : null}
        creatorDna={resolveLiveCreatorDnaPayload()}
        onClose={() => setHookBankOpen(false)}
        onSelectHook={handleSelectFromHookBank}
        onUseReferenceHook={mode === 'adapt_reference' ? handleResetToReferenceHook : undefined}
      />
    </>
  );
};
