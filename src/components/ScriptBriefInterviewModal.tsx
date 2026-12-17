import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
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
  type BriefModalTabId,
  buildBriefCreatorDnaPayload,
  buildDefaultBriefQuestions,
  computeBriefTabStatus,
  deriveHookSelectionMode,
  isCustomBriefOptionValue,
  resolveInitialBriefState,
  sliceProgressiveOptions,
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

const DEFAULT_DELIVERY_PRESETS = [
  'Talking Head + B-Roll',
  'Voiceover + B-Roll',
  'POV / Walk & Talk',
  'Raw 1-Take to Camera',
];

const DEFAULT_GOAL_PRESETS = [
  'Attract / Reach',
  'Nurture / Build Trust',
  'Position / Show Expertise',
  'Spark Discussion',
];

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

function preventEnterSubmit(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
  }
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

  const [activeTab, setActiveTab] = useState<BriefModalTabId>('idea');
  const [showDnaPopover, setShowDnaPopover] = useState(false);
  const [expandedSparkGroups, setExpandedSparkGroups] = useState<Record<string, boolean>>({});
  const [expandedWhyIds, setExpandedWhyIds] = useState<Record<string, boolean>>({});
  const [showCustomShootInput, setShowCustomShootInput] = useState(false);
  const [showCustomGoalInput, setShowCustomGoalInput] = useState(false);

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
      setShowDnaPopover(false);
      setActiveTab('idea');
      setExpandedSparkGroups({});
      setExpandedWhyIds({});
      setShowCustomShootInput(false);
      setShowCustomGoalInput(false);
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
    setShowDnaPopover(false);
    setActiveTab('idea');
    setExpandedSparkGroups({});
    setExpandedWhyIds({});
    setShowCustomShootInput(false);
    setShowCustomGoalInput(false);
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

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) {
        e.stopPropagation();
        if (hookBankOpen) {
          setHookBankOpen(false);
        } else if (showDnaPopover) {
          setShowDnaPopover(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, hookBankOpen, showDnaPopover, onClose]);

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

  const questionsById = useMemo(() => {
    const map = new Map<string, BriefInterviewQuestion>();
    for (const q of questions) {
      map.set(q.id, q);
    }
    return map;
  }, [questions]);

  const subjectQuestion = questionsById.get('subject');
  const videoGoalQuestion = questionsById.get('video_goal');
  const shootStyleQuestion = questionsById.get('shoot_style');
  const hookAngleQuestion = questionsById.get('hook_angle');
  const personalProofQuestion = questionsById.get('personal_proof');
  const extraBaseQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          q.id !== 'subject' &&
          q.id !== 'video_goal' &&
          q.id !== 'shoot_style' &&
          q.id !== 'hook_angle' &&
          q.id !== 'personal_proof'
      ),
    [questions]
  );

  const tabStatus = useMemo(
    () =>
      computeBriefTabStatus({
        answers,
        dynamicQuestions,
        dynamicAnswers,
      }),
    [answers, dynamicQuestions, dynamicAnswers]
  );

  const shootPresets = useMemo(
    () =>
      shootStyleQuestion?.quickOptions?.length
        ? shootStyleQuestion.quickOptions
        : DEFAULT_DELIVERY_PRESETS,
    [shootStyleQuestion]
  );
  const goalPresets = useMemo(
    () =>
      videoGoalQuestion?.quickOptions?.length
        ? videoGoalQuestion.quickOptions
        : DEFAULT_GOAL_PRESETS,
    [videoGoalQuestion]
  );

  const shootAnswer = String(answers.shoot_style || '');
  const goalAnswer = String(answers.video_goal || '');
  const isCustomShootVisible =
    showCustomShootInput || isCustomBriefOptionValue(shootAnswer, shootPresets);
  const isCustomGoalVisible =
    showCustomGoalInput || isCustomBriefOptionValue(goalAnswer, goalPresets);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating && !hookBankOpen) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, hookBankOpen, onClose]);

  if (!isOpen) return null;

  const generateProgressLabel =
    generateStageIndex === 0
      ? 'Mapping Creator DNA onto beat structure...'
      : 'Writing spoken lines, visual grammar & cut cues...';

  const beatCount =
    referenceBlueprint?.beatSkeleton?.length || referenceBlueprint?.beatRhythm?.length || 0;

  const handleTabStepNext = () => {
    if (activeTab === 'idea') setActiveTab('hook_proof');
    else if (activeTab === 'hook_proof') setActiveTab('beat_details');
  };

  const handleTabStepBack = () => {
    if (activeTab === 'beat_details') setActiveTab('hook_proof');
    else if (activeTab === 'hook_proof') setActiveTab('idea');
  };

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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06090C]/85 backdrop-blur-sm sm:p-6"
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
            className="relative w-full max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[88vh] flex flex-col bg-[#0B1014] border border-[#1E2C35] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden text-[#F1F5F6]"
          >
            {/* Slim Single-Row Header */}
            <header className="px-4 sm:px-5 py-3 border-b border-[#18242C] flex items-center justify-between gap-2.5 shrink-0 bg-[#090D11]">
              <h2
                id="script-brief-modal-title"
                className="font-display text-base sm:text-lg font-bold text-[#F1F5F6] truncate min-w-0"
              >
                {mode === 'adapt_reference' ? 'Adapt This Format' : 'Build Script Brief'}
              </h2>

              <div className="flex items-center gap-2 shrink-0">
                {dnaSnapshot && (
                  <button
                    type="button"
                    data-testid="brief-dna-snapshot-pill"
                    aria-expanded={showDnaPopover}
                    onClick={() => setShowDnaPopover((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      showDnaPopover
                        ? 'bg-[#122B33] border-[#2BB3C0] text-[#E6FAFC]'
                        : 'bg-[#0E1B21] border-[#2BB3C0]/35 text-[#7DE3ED] hover:border-[#2BB3C0]/70'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                    <span>DNA Active</span>
                    {showDnaPopover ? (
                      <ChevronUp className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3 h-3" aria-hidden="true" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Close"
                  data-testid="script-brief-close-btn"
                  disabled={isGenerating}
                  onClick={onClose}
                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[#1E2C35] bg-[#0F171D] text-[#8CA0AB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Expandable DNA Snapshot Drawer (Full DNA Context On Demand) */}
            {dnaSnapshot && showDnaPopover && (
              <div
                data-testid="brief-dna-popover"
                className="px-4 sm:px-5 py-3 border-b border-[#18242C] bg-[#0D161C] text-xs space-y-2 shrink-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#7DE3ED]">
                    {dnaSnapshot.primaryNiche}
                    {Array.isArray(dnaSnapshot.secondaryNiches) &&
                    dnaSnapshot.secondaryNiches.length > 0
                      ? ` · ${dnaSnapshot.secondaryNiches.join(', ')}`
                      : ''}
                  </div>
                  <div className="font-mono text-[11px] text-[#8CA0AB]">
                    {dnaSnapshot.language} · {dnaSnapshot.activeRulesCount} rules
                    {typeof dnaSnapshot.tabooWordsCount === 'number' &&
                    dnaSnapshot.tabooWordsCount > 0
                      ? ` · ${dnaSnapshot.tabooWordsCount} taboo`
                      : ''}
                  </div>
                </div>
                {dnaSnapshot.voiceSummary && (
                  <p className="text-[11px] text-[#C6D4DB] leading-snug">
                    <span className="text-[#7D939E]">Voice: </span>
                    {dnaSnapshot.voiceSummary}
                  </p>
                )}
                {dnaSnapshot.gearSummary && (
                  <p className="text-[11px] text-[#A8BAC4] leading-snug">
                    <span className="text-[#7D939E]">Setup: </span>
                    {dnaSnapshot.gearSummary}
                  </p>
                )}
              </div>
            )}

            {/* 3-Tab Progress Bar */}
            <nav
              aria-label="Brief steps"
              className="grid grid-cols-3 border-b border-[#18242C] bg-[#090D11] shrink-0"
            >
              <button
                type="button"
                data-testid="brief-tab-idea"
                onClick={() => setActiveTab('idea')}
                className={`relative flex items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'idea'
                    ? 'text-[#F1F5F6] bg-[#0E151B]'
                    : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
                }`}
              >
                {tabStatus.ideaReady ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399] shrink-0" aria-hidden="true" />
                ) : (
                  <span className="font-mono text-[11px] text-[#F28C28]">1.</span>
                )}
                <span>{tabStatus.ideaReady ? '1. Idea' : 'Idea'}</span>
                {activeTab === 'idea' && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#F28C28]"
                  />
                )}
              </button>

              <button
                type="button"
                data-testid="brief-tab-hook_proof"
                onClick={() => setActiveTab('hook_proof')}
                className={`relative flex items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border-x border-[#141F26] ${
                  activeTab === 'hook_proof'
                    ? 'text-[#F1F5F6] bg-[#0E151B]'
                    : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
                }`}
              >
                <span>2. Hook &amp; Proof</span>
                {tabStatus.hookProofFilledCount > 0 ? (
                  <span className="font-mono text-[10px] text-[#7DE3ED]">
                    ({tabStatus.hookProofFilledCount}/2)
                  </span>
                ) : (
                  <span className="hidden sm:inline text-[10px] text-[#5B707B]">Optional</span>
                )}
                {activeTab === 'hook_proof' && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#F28C28]"
                  />
                )}
              </button>

              <button
                type="button"
                data-testid="brief-tab-beat_details"
                onClick={() => setActiveTab('beat_details')}
                className={`relative flex items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'beat_details'
                    ? 'text-[#F1F5F6] bg-[#0E151B]'
                    : 'text-[#8CA0AB] hover:text-[#D5DFE4]'
                }`}
              >
                <span>3. Beat Details</span>
                {tabStatus.beatDetailsTotal > 0 ? (
                  <span className="font-mono text-[10px] text-[#F2B872]">
                    {tabStatus.beatDetailsFilledCount > 0
                      ? `(${tabStatus.beatDetailsFilledCount}/${tabStatus.beatDetailsTotal})`
                      : `(${tabStatus.beatDetailsTotal})`}
                  </span>
                ) : (
                  <span className="hidden sm:inline text-[10px] text-[#5B707B]">Optional</span>
                )}
                {activeTab === 'beat_details' && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#F28C28]"
                  />
                )}
              </button>
            </nav>

            {/* Scrollable Tab Body */}
            <form
              id="script-brief-form"
              onSubmit={handleGenerate}
              className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-5"
            >
              {/* Inline Error Notice for Sparks Fetch */}
              {questionsError && (
                <div
                  role="status"
                  data-testid="brief-questions-fallback-notice"
                  className="rounded-lg border border-[#F28C28]/40 bg-[#1B150C] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#FDE68A]"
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
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#F28C28]/50 bg-[#2A1E0E] hover:bg-[#3A2912] text-[11px] font-semibold text-[#FEF3C7] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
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

              {/* ==================== TAB 1: IDEA ==================== */}
              {activeTab === 'idea' && (
                <div className="space-y-5" data-testid="brief-tabpanel-idea">
                  {/* Collapsible Reference Blueprint Strip */}
                  {mode === 'adapt_reference' && (
                    <section
                      aria-label="Reference Reel structural blueprint"
                      data-testid="brief-reference-blueprint-strip"
                      className="rounded-lg border border-[#1B2831] bg-[#0E1419]"
                    >
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 text-xs text-[#A8BAC4] truncate">
                          {refHandleClean && (
                            <span className="font-semibold text-[#F1F5F6]">@{refHandleClean}</span>
                          )}
                          {refMetricsLabel && (
                            <span className="font-mono tabular-nums text-[11px] text-[#9AB0BC]">
                              {refHandleClean ? ' · ' : ''}
                              {refMetricsLabel}
                            </span>
                          )}
                          {beatCount > 0 && (
                            <span className="font-mono tabular-nums text-[11px] text-[#7D939E]">
                              {refHandleClean || refMetricsLabel ? ' · ' : ''}
                              {beatCount} beats
                            </span>
                          )}
                          {!referenceBlueprint && isLoadingQuestions && (
                            <span className="ml-2 text-[11px] text-[#7DE3ED]">
                              Extracting blueprint...
                            </span>
                          )}
                        </div>

                        {referenceBlueprint ? (
                          <button
                            type="button"
                            data-testid="brief-toggle-blueprint-inspector"
                            aria-expanded={showBlueprintInspector}
                            onClick={() => setShowBlueprintInspector((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#22323C] bg-[#0B1116] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#C6D4DB] hover:text-[#F1F5F6] transition-colors cursor-pointer shrink-0"
                          >
                            <Layers className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                            <span>Blueprint</span>
                            {showBlueprintInspector ? (
                              <ChevronUp className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#2BB3C0] shrink-0">
                            Structure only
                          </span>
                        )}
                      </div>

                      {referenceBlueprint && showBlueprintInspector && (
                        <div
                          data-testid="brief-blueprint-inspector-panel"
                          className="px-3.5 pb-3.5 pt-3 border-t border-[#1A2630] space-y-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span
                              data-testid="brief-analysis-depth-badge"
                              className="font-medium text-[#7DE3ED]"
                            >
                              {formatAnalysisDepthBadge(referenceBlueprint.analysisDepth)}
                            </span>
                            <span className="text-[#2BB3C0]">Structure only — your voice</span>
                          </div>

                          {referenceBlueprint.whyItWorked && (
                            <p className="text-xs text-[#C6D4DB] leading-relaxed">
                              {referenceBlueprint.whyItWorked}
                            </p>
                          )}

                          {referenceBlueprint.beatRhythm.length > 0 && (
                            <div className="text-[11px] text-[#E2EBEE] leading-relaxed">
                              {referenceBlueprint.beatRhythm.map((beat, idx) => (
                                <React.Fragment key={`${beat}-${idx}`}>
                                  <span className="font-medium">{beat}</span>
                                  {idx < referenceBlueprint.beatRhythm.length - 1 && (
                                    <span className="mx-1.5 text-[#5B707B]" aria-hidden="true">
                                      →
                                    </span>
                                  )}
                                </React.Fragment>
                              ))}
                            </div>
                          )}

                          <div className="pt-2.5 border-t border-[#18232C] grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                            <div className="space-y-1">
                              <div className="font-mono uppercase tracking-wider text-[10px] text-[#F28C28]">
                                Opening Hook Mechanic
                              </div>
                              <p className="font-semibold text-[#F1F5F6]">
                                {referenceBlueprint.hook?.mechanicType ||
                                  referenceBlueprint.hookMechanic}
                              </p>
                              {referenceBlueprint.hook?.firstThreeSecondsAction && (
                                <p className="text-[#A8BAC4] leading-snug">
                                  {referenceBlueprint.hook.firstThreeSecondsAction}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1">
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
                          </div>

                          {Array.isArray(referenceBlueprint.beatSkeleton) &&
                            referenceBlueprint.beatSkeleton.length > 0 && (
                              <div className="pt-2.5 border-t border-[#18232C] space-y-1.5 text-[11px]">
                                <div className="font-mono uppercase tracking-wider text-[10px] text-[#7DE3ED]">
                                  Ordered Beat Skeleton ({referenceBlueprint.beatSkeleton.length}{' '}
                                  Beats)
                                </div>
                                <div className="divide-y divide-[#152028]">
                                  {referenceBlueprint.beatSkeleton.map((b) => (
                                    <div
                                      key={`skeleton-${b.index}-${b.label}`}
                                      className="flex items-baseline justify-between gap-3 py-1"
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
                            <div className="pt-2 border-t border-[#18232C] text-[11px]">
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
                          )}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Story Concept (Required) */}
                  {isLoadingQuestions ? (
                    <div
                      data-testid="brief-questions-skeleton"
                      className="space-y-3 py-1"
                      aria-busy="true"
                    >
                      <div className="flex items-center gap-2 text-xs text-[#7DE3ED]">
                        <Loader2
                          className="w-4 h-4 animate-spin text-[#2BB3C0]"
                          aria-hidden="true"
                        />
                        <span>Tailoring Idea Sparks to your Creator DNA...</span>
                      </div>
                      {[1, 2, 3].map((row) => (
                        <div
                          key={row}
                          className="h-10 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                        />
                      ))}
                    </div>
                  ) : (
                    subjectQuestion && (() => {
                      const currentSubject = String(answers.subject || '');
                      const progressive = sliceProgressiveOptions(
                        subjectQuestion.quickOptions,
                        Boolean(expandedSparkGroups.subject),
                        currentSubject,
                        3
                      );
                      return (
                        <section
                          data-testid="brief-question-subject"
                          className="space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="brief-input-subject"
                              className="text-sm font-semibold text-[#F1F5F6] inline-flex items-center gap-1.5"
                            >
                              <span>Story Concept</span>
                              <span className="text-[11px] font-medium text-[#F28C28]">
                                · Required
                              </span>
                            </label>

                            <button
                              type="button"
                              data-testid="brief-refresh-sparks-btn"
                              disabled={
                                isLoadingQuestions || isRefreshingQuestions || isGenerating
                              }
                              onClick={() =>
                                void fetchBriefQuestions({
                                  isRefresh: true,
                                  refreshSparksOnly: true,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#22323C] bg-[#0E161C] hover:border-[#2BB3C0]/60 text-[11px] font-medium text-[#7DE3ED] hover:text-[#E6FAFC] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  isRefreshingQuestions ? 'animate-spin' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>
                                {isRefreshingQuestions ? 'Refreshing...' : 'Refresh Sparks'}
                              </span>
                            </button>
                          </div>

                          <p className="text-xs text-[#9EB1BC] leading-relaxed">
                            {subjectQuestion.prompt}
                          </p>

                          {progressive.visibleOptions.length > 0 && (
                            <div className="space-y-1.5">
                              {progressive.visibleOptions.map((chip) => {
                                const selected = currentSubject.trim() === chip.trim();
                                return (
                                  <button
                                    key={chip}
                                    type="button"
                                    disabled={isGenerating}
                                    onClick={() => handleSelectChip(subjectQuestion, chip)}
                                    aria-pressed={selected}
                                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                      selected
                                        ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                        : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                    }`}
                                  >
                                    <span className="leading-snug">{chip}</span>
                                    {selected && (
                                      <Check
                                        className="w-3.5 h-3.5 text-[#F28C28] shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                );
                              })}

                              {subjectQuestion.quickOptions.length > 3 && (
                                <button
                                  type="button"
                                  data-testid="brief-sparks-toggle-subject"
                                  onClick={() =>
                                    setExpandedSparkGroups((prev) => ({
                                      ...prev,
                                      subject: !progressive.isExpanded,
                                    }))
                                  }
                                  className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                                >
                                  {progressive.isExpanded
                                    ? 'Show fewer ideas'
                                    : `+ Show ${progressive.hiddenCount} more ${progressive.hiddenCount === 1 ? 'idea' : 'ideas'}`}
                                </button>
                              )}
                            </div>
                          )}

                          <input
                            id="brief-input-subject"
                            type="text"
                            aria-required="true"
                            disabled={isGenerating}
                            value={currentSubject}
                            onKeyDown={preventEnterSubmit}
                            onChange={(e) => handleTextAnswerChange('subject', e.target.value)}
                            placeholder="Or type your own idea..."
                            className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                          />
                        </section>
                      );
                    })()
                  )}

                  {/* Quick Setup Strip */}
                  <section
                    aria-label="Quick setup options"
                    className="pt-4 border-t border-[#1A2630] space-y-4"
                  >
                    {/* Target Length */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
                          <Clock className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                          <span>Target Length</span>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#8CA0AB]">
                          ~{Math.round(targetDurationSec * 2.4)} words
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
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
                              className={`py-2 rounded-lg font-mono tabular-nums text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                active
                                  ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-bold'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {sec}s
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Delivery Format */}
                    <div
                      data-testid="brief-question-shoot_style"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          Delivery Format
                        </span>
                        <button
                          type="button"
                          data-testid="brief-custom-shoot-toggle"
                          disabled={isGenerating}
                          onClick={() => setShowCustomShootInput((prev) => !prev)}
                          className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] cursor-pointer"
                        >
                          {isCustomShootVisible ? 'Hide custom' : '+ Custom'}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {shootPresets.map((preset) => {
                          const selected =
                            shootAnswer.trim() === preset.trim() ||
                            (!shootAnswer.trim() && shootStyle === preset);
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() => {
                                if (shootStyleQuestion) {
                                  handleSelectChip(shootStyleQuestion, preset);
                                } else {
                                  handleTextAnswerChange(
                                    'shoot_style',
                                    selected ? '' : preset
                                  );
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#F28C28] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{preset}</span>
                            </button>
                          );
                        })}
                      </div>

                      {isCustomShootVisible && (
                        <input
                          id="brief-input-shoot_style"
                          type="text"
                          disabled={isGenerating}
                          value={shootAnswer}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) =>
                            handleTextAnswerChange('shoot_style', e.target.value)
                          }
                          placeholder="Type a custom delivery format..."
                          className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                        />
                      )}
                    </div>

                    {/* Video Goal */}
                    <div
                      data-testid="brief-question-video_goal"
                      className="pt-3.5 border-t border-[#152028] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F1F5F6]">Video Goal</span>
                        <button
                          type="button"
                          data-testid="brief-custom-goal-toggle"
                          disabled={isGenerating}
                          onClick={() => setShowCustomGoalInput((prev) => !prev)}
                          className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] cursor-pointer"
                        >
                          {isCustomGoalVisible ? 'Hide custom' : '+ Custom'}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {goalPresets.map((preset) => {
                          const selected = goalAnswer.trim() === preset.trim();
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isGenerating}
                              aria-pressed={selected}
                              onClick={() => {
                                if (videoGoalQuestion) {
                                  handleSelectChip(videoGoalQuestion, preset);
                                } else {
                                  handleTextAnswerChange(
                                    'video_goal',
                                    selected ? '' : preset
                                  );
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                  : 'bg-[#0E151B] border-[#1D2A33] text-[#B8C7CF] hover:border-[#324654] hover:text-[#F1F5F6]'
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="w-3 h-3 text-[#F28C28] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{preset}</span>
                            </button>
                          );
                        })}
                      </div>

                      {isCustomGoalVisible && (
                        <input
                          id="brief-input-video_goal"
                          type="text"
                          disabled={isGenerating}
                          value={goalAnswer}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) =>
                            handleTextAnswerChange('video_goal', e.target.value)
                          }
                          placeholder="Type a custom video goal..."
                          className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                        />
                      )}
                    </div>
                  </section>
                </div>
              )}

              {/* ==================== TAB 2: HOOK & PROOF ==================== */}
              {activeTab === 'hook_proof' && (
                <div className="space-y-5" data-testid="brief-tabpanel-hook_proof">
                  <p className="text-xs text-[#8CA0AB]">
                    Optional — pick a hook angle or visual proof, or let AI match your Creator DNA.
                  </p>

                  {/* Opening Hook Angle */}
                  {hookAngleQuestion && (() => {
                    const currentHook = String(answers.hook_angle || '');
                    const progressive = sliceProgressiveOptions(
                      hookAngleQuestion.quickOptions,
                      Boolean(expandedSparkGroups.hook_angle),
                      currentHook,
                      3
                    );
                    return (
                      <section
                        data-testid="brief-question-hook_angle"
                        className="space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="brief-input-hook_angle"
                            className="text-sm font-semibold text-[#F1F5F6]"
                          >
                            {hookAngleQuestion.label}
                          </label>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {effectiveHookMode === 'hook_bank' && (
                              <span
                                data-testid="brief-hook-bank-active-badge"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#10272E] border border-[#2BB3C0]/45 text-[10px] font-semibold text-[#7DE3ED]"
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
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#2BB3C0]/55 bg-[#0E2329] hover:bg-[#13313A] text-[11px] font-semibold text-[#8CE9F2] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Bookmark className="w-3 h-3" aria-hidden="true" />
                              <span>Open Hook Bank</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-[#9EB1BC] leading-relaxed">
                          {hookAngleQuestion.prompt}
                        </p>

                        {mode === 'adapt_reference' &&
                          effectiveHookMode === 'reference_default' && (
                            <div
                              data-testid="brief-reference-hook-default-indicator"
                              className="flex items-center gap-1.5 text-[11px] text-[#8CC5CE]"
                            >
                              <Sparkles
                                className="w-3 h-3 text-[#2BB3C0] shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                Using reference video&apos;s opening hook structure
                                {referenceBlueprint?.hook?.mechanicType
                                  ? ` (${referenceBlueprint.hook.mechanicType})`
                                  : ''}
                              </span>
                            </div>
                          )}

                        {progressive.visibleOptions.length > 0 && (
                          <div className="space-y-1.5">
                            {progressive.visibleOptions.map((chip) => {
                              const selected = currentHook.trim() === chip.trim();
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => handleSelectChip(hookAngleQuestion, chip)}
                                  aria-pressed={selected}
                                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                    selected
                                      ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                      : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                  }`}
                                >
                                  <span className="leading-snug">{chip}</span>
                                  {selected && (
                                    <Check
                                      className="w-3.5 h-3.5 text-[#F28C28] shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}

                            {hookAngleQuestion.quickOptions.length > 3 && (
                              <button
                                type="button"
                                data-testid="brief-sparks-toggle-hook_angle"
                                onClick={() =>
                                  setExpandedSparkGroups((prev) => ({
                                    ...prev,
                                    hook_angle: !progressive.isExpanded,
                                  }))
                                }
                                className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                              >
                                {progressive.isExpanded
                                  ? 'Show fewer ideas'
                                  : `+ Show ${progressive.hiddenCount} more ${progressive.hiddenCount === 1 ? 'idea' : 'ideas'}`}
                              </button>
                            )}
                          </div>
                        )}

                        <input
                          id="brief-input-hook_angle"
                          type="text"
                          disabled={isGenerating}
                          value={currentHook}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) => handleTextAnswerChange('hook_angle', e.target.value)}
                          placeholder={
                            hookAngleQuestion.placeholder ||
                            'Or type your own opening hook...'
                          }
                          className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                        />
                      </section>
                    );
                  })()}

                  {/* Visual Proof & Backstory */}
                  {personalProofQuestion && (() => {
                    const currentProof = String(answers.personal_proof || '');
                    const progressive = sliceProgressiveOptions(
                      personalProofQuestion.quickOptions,
                      Boolean(expandedSparkGroups.personal_proof),
                      currentProof,
                      3
                    );
                    return (
                      <section
                        data-testid="brief-question-personal_proof"
                        className="pt-4 border-t border-[#1A2630] space-y-2.5"
                      >
                        <label
                          htmlFor="brief-input-personal_proof"
                          className="block text-sm font-semibold text-[#F1F5F6]"
                        >
                          {personalProofQuestion.label}
                        </label>

                        <p className="text-xs text-[#9EB1BC] leading-relaxed">
                          {personalProofQuestion.prompt}
                        </p>

                        {progressive.visibleOptions.length > 0 && (
                          <div className="space-y-1.5">
                            {progressive.visibleOptions.map((chip) => {
                              const selected = currentProof.trim() === chip.trim();
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() =>
                                    handleSelectChip(personalProofQuestion, chip)
                                  }
                                  aria-pressed={selected}
                                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                    selected
                                      ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                      : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                  }`}
                                >
                                  <span className="leading-snug">{chip}</span>
                                  {selected && (
                                    <Check
                                      className="w-3.5 h-3.5 text-[#F28C28] shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}

                            {personalProofQuestion.quickOptions.length > 3 && (
                              <button
                                type="button"
                                data-testid="brief-sparks-toggle-personal_proof"
                                onClick={() =>
                                  setExpandedSparkGroups((prev) => ({
                                    ...prev,
                                    personal_proof: !progressive.isExpanded,
                                  }))
                                }
                                className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                              >
                                {progressive.isExpanded
                                  ? 'Show fewer ideas'
                                  : `+ Show ${progressive.hiddenCount} more ${progressive.hiddenCount === 1 ? 'idea' : 'ideas'}`}
                              </button>
                            )}
                          </div>
                        )}

                        <input
                          id="brief-input-personal_proof"
                          type="text"
                          disabled={isGenerating}
                          value={currentProof}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) =>
                            handleTextAnswerChange('personal_proof', e.target.value)
                          }
                          placeholder={
                            personalProofQuestion.placeholder ||
                            'Optional — share a real test, metric, or example...'
                          }
                          className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                        />
                      </section>
                    );
                  })()}

                  {/* Any extra non-standard base questions returned by backend */}
                  {extraBaseQuestions.map((question) => {
                    const currentValue = String(answers[question.id] || '');
                    const progressive = sliceProgressiveOptions(
                      question.quickOptions,
                      Boolean(expandedSparkGroups[question.id]),
                      currentValue,
                      3
                    );
                    const inputId = `brief-input-${question.id}`;
                    return (
                      <section
                        key={question.id}
                        data-testid={`brief-question-${question.id}`}
                        className="pt-4 border-t border-[#1A2630] space-y-2.5"
                      >
                        <label
                          htmlFor={inputId}
                          className="block text-sm font-semibold text-[#F1F5F6]"
                        >
                          {question.label}
                        </label>
                        <p className="text-xs text-[#9EB1BC] leading-relaxed">
                          {question.prompt}
                        </p>
                        {progressive.visibleOptions.length > 0 && (
                          <div className="space-y-1.5">
                            {progressive.visibleOptions.map((chip) => {
                              const selected = currentValue.trim() === chip.trim();
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => handleSelectChip(question, chip)}
                                  aria-pressed={selected}
                                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                    selected
                                      ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                      : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                  }`}
                                >
                                  <span className="leading-snug">{chip}</span>
                                  {selected && (
                                    <Check
                                      className="w-3.5 h-3.5 text-[#F28C28] shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}
                            {question.quickOptions.length > 3 && (
                              <button
                                type="button"
                                data-testid={`brief-sparks-toggle-${question.id}`}
                                onClick={() =>
                                  setExpandedSparkGroups((prev) => ({
                                    ...prev,
                                    [question.id]: !progressive.isExpanded,
                                  }))
                                }
                                className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                              >
                                {progressive.isExpanded
                                  ? 'Show fewer ideas'
                                  : `+ Show ${progressive.hiddenCount} more ${progressive.hiddenCount === 1 ? 'idea' : 'ideas'}`}
                              </button>
                            )}
                          </div>
                        )}
                        <input
                          id={inputId}
                          type="text"
                          disabled={isGenerating}
                          value={currentValue}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) => handleTextAnswerChange(question.id, e.target.value)}
                          placeholder={question.placeholder || 'Type your own answer...'}
                          className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                        />
                      </section>
                    );
                  })}
                </div>
              )}

              {/* ==================== TAB 3: BEAT DETAILS ==================== */}
              {activeTab === 'beat_details' && (
                <div className="space-y-4" data-testid="brief-tabpanel-beat_details">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#FDE68A]">
                      Additional Context Needed for This Script Structure
                    </span>
                    <span className="text-[11px] text-[#8CA0AB]">
                      Optional — AI auto-fills if skipped
                    </span>
                  </div>

                  {isLoadingQuestions ? (
                    <div className="space-y-3 py-1" aria-busy="true">
                      <div className="flex items-center gap-2 text-xs text-[#7DE3ED]">
                        <Loader2
                          className="w-4 h-4 animate-spin text-[#2BB3C0]"
                          aria-hidden="true"
                        />
                        <span>Checking beats for missing creator details...</span>
                      </div>
                      {[1, 2].map((row) => (
                        <div
                          key={row}
                          className="h-20 rounded-lg bg-[#111920] border border-[#18242C] animate-pulse"
                        />
                      ))}
                    </div>
                  ) : dynamicQuestions.length === 0 ? (
                    <div
                      data-testid="brief-dynamic-questions-empty"
                      className="rounded-lg border border-[#1B2831] bg-[#0E1419] p-4 text-xs text-[#A8BAC4] leading-relaxed"
                    >
                      No extra beat-specific inputs are needed for this script structure. You can
                      generate your script anytime or fine-tune your Idea and Hook first.
                    </div>
                  ) : (
                    <section
                      aria-label="Additional context needed for this script structure"
                      data-testid="brief-dynamic-questions-section"
                      className="divide-y divide-[#1A2630]"
                    >
                      {dynamicQuestions.map((dq, index) => {
                        const val = String(dynamicAnswers[dq.id] || '');
                        const dynInputId = `brief-dynamic-input-${dq.id}`;
                        const whyExpanded = Boolean(expandedWhyIds[dq.id]);
                        const progressive = sliceProgressiveOptions(
                          dq.quickOptions,
                          Boolean(expandedSparkGroups[`dyn:${dq.id}`]),
                          val,
                          3
                        );

                        return (
                          <div
                            key={dq.id}
                            data-testid={`brief-dynamic-question-${dq.id}`}
                            className={`${index === 0 ? 'pb-4' : 'py-4'} space-y-2.5`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-mono text-[10px] uppercase tracking-wider text-[#F28C28]">
                                  Beat {dq.targetBeatIndex}: {dq.targetBeatLabel}
                                </span>
                                <label
                                  htmlFor={dynInputId}
                                  className="text-sm font-semibold text-[#F1F5F6]"
                                >
                                  {dq.label}
                                </label>
                              </div>

                              {dq.whyNeeded && (
                                <button
                                  type="button"
                                  data-testid={`brief-dynamic-why-toggle-${dq.id}`}
                                  aria-expanded={whyExpanded}
                                  onClick={() =>
                                    setExpandedWhyIds((prev) => ({
                                      ...prev,
                                      [dq.id]: !prev[dq.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-[#9AB0BC] hover:text-[#FDE68A] transition-colors cursor-pointer shrink-0"
                                >
                                  <Info className="w-3 h-3 text-[#F28C28]" aria-hidden="true" />
                                  <span>Why this matters</span>
                                  {whyExpanded ? (
                                    <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                            </div>

                            {dq.whyNeeded && whyExpanded && (
                              <p
                                data-testid={`brief-dynamic-why-${dq.id}`}
                                className="text-[11px] text-[#F2B872] leading-snug bg-[#17120A] border-l-2 border-[#F28C28] pl-2.5 py-1"
                              >
                                {dq.whyNeeded}
                              </p>
                            )}

                            <p className="text-xs text-[#C6D4DB] leading-relaxed">
                              {dq.question}
                            </p>

                            {progressive.visibleOptions.length > 0 && (
                              <div className="space-y-1.5">
                                {progressive.visibleOptions.map((chip) => {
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
                                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer disabled:opacity-50 text-left ${
                                        selected
                                          ? 'bg-[#1D160D] border-[#F28C28] text-[#FEF3C7] font-medium'
                                          : 'bg-[#0E151B] border-[#1D2A33] text-[#C6D4DB] hover:border-[#324654] hover:text-[#F1F5F6]'
                                      }`}
                                    >
                                      <span className="leading-snug">{chip}</span>
                                      {selected && (
                                        <Check
                                          className="w-3.5 h-3.5 text-[#F28C28] shrink-0"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>
                                  );
                                })}

                                {dq.quickOptions.length > 3 && (
                                  <button
                                    type="button"
                                    data-testid={`brief-sparks-toggle-dyn-${dq.id}`}
                                    onClick={() =>
                                      setExpandedSparkGroups((prev) => ({
                                        ...prev,
                                        [`dyn:${dq.id}`]: !progressive.isExpanded,
                                      }))
                                    }
                                    className="text-[11px] font-medium text-[#7DE3ED] hover:text-[#B5F3FA] pt-0.5 cursor-pointer"
                                  >
                                    {progressive.isExpanded
                                      ? 'Show fewer ideas'
                                      : `+ Show ${progressive.hiddenCount} more ${progressive.hiddenCount === 1 ? 'idea' : 'ideas'}`}
                                  </button>
                                )}
                              </div>
                            )}

                            <input
                              id={dynInputId}
                              type="text"
                              disabled={isGenerating}
                              value={val}
                              onKeyDown={preventEnterSubmit}
                              onChange={(e) =>
                                handleDynamicAnswerChange(dq.id, e.target.value)
                              }
                              placeholder={
                                dq.placeholder || 'Optional — type your own detail...'
                              }
                              className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#22313B] rounded-lg focus:outline-none focus:border-[#F28C28] disabled:opacity-60"
                            />
                          </div>
                        );
                      })}
                    </section>
                  )}
                </div>
              )}
            </form>

            {/* Always-Visible Generation Error or Active Generation Progress Strip */}
            {(generateError || isGenerating) && (
              <div className="px-4 sm:px-5 py-2 border-t border-[#18242C] bg-[#0A0F14] shrink-0">
                {generateError ? (
                  <div
                    role="alert"
                    data-testid="script-brief-generate-error"
                    className="rounded-lg border border-[#EF4444]/45 bg-[#231013] px-3 py-2 flex items-start gap-2 text-xs text-[#FCA5A5]"
                  >
                    <AlertCircle
                      className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F87171]"
                      aria-hidden="true"
                    />
                    <span>{generateError}</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 text-xs text-[#7DE3ED]">
                    <Loader2
                      className="w-3.5 h-3.5 animate-spin text-[#2BB3C0] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">{generateProgressLabel}</span>
                  </div>
                )}
              </div>
            )}

            {/* Slim Single-Row Sticky Footer */}
            <footer className="px-4 sm:px-5 py-3 border-t border-[#18242C] bg-[#090D11] flex items-center justify-between gap-2 shrink-0">
              {activeTab === 'idea' ? (
                <button
                  type="button"
                  data-testid="script-brief-cancel-btn"
                  disabled={isGenerating}
                  onClick={onClose}
                  className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[#22323C] bg-[#10181E] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="script-brief-back-btn"
                  disabled={isGenerating}
                  onClick={handleTabStepBack}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-[#22323C] bg-[#10181E] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>
              )}

              <div className="flex items-center gap-2 shrink-0">
                {activeTab !== 'beat_details' && (
                  <button
                    type="button"
                    data-testid="script-brief-next-btn"
                    disabled={isGenerating}
                    onClick={handleTabStepNext}
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] rounded-lg border border-[#22323C] bg-[#0F171D] text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    <span>Next</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="submit"
                  form="script-brief-form"
                  data-testid="script-brief-generate-btn"
                  disabled={!canGenerate}
                  title={
                    !subjectValue
                      ? 'Pick or type a Story Concept in Tab 1 to unlock generation'
                      : undefined
                  }
                  className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 min-h-[40px] rounded-lg bg-[#F28C28] hover:bg-[#FF9E3D] text-[#070B0E] text-xs font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Generating...</span>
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
