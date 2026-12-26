import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ObsidianSelect } from './ObsidianSelect';
import { aiFetch } from '../utils/aiClientUtils';
import { formatHandle } from '../utils/handleUtils';
import { stripMarkdownPlainText } from '../utils/markdownDisplay';
import {
  Loader2,
  ArrowRight,
  RotateCcw,
  Plus,
  Mic,
  AlertCircle,
  X,
  RefreshCw,
  BookMarked,
  Flame,
  MapPin,
  Wrench,
  Layers,
  Swords,
  Sparkles,
  Smartphone,
  ChevronDown,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BrainstormIdea,
  BrainstormSession,
  IdeaNote,
  InterviewQuestion,
  SceneLocation,
  ScriptBlueprint,
  StyleDNA,
} from '../types/script';
import {
  buildScaledBeatTimings,
  getWordBudgetForSeconds,
  VIDEO_LENGTH_PRESETS,
} from '../utils/scriptUtils';
import {
  CachedStarterSparks,
  LOCAL_SPARK_BANK_SIZE,
  advanceLocalSparksCache,
  advanceVaultSparksCache,
  buildVaultSparksPool,
  formatNextSparkRefresh,
  getInitialLocalSparks,
  isSparksCacheStale,
  sanitizeSparksList,
} from '../utils/sparkUtils';
import { DictationStatus, mergeTranscriptText } from '../utils/dictationUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { BrainstormToolTab } from '../utils/brainstormToolkitUtils';
import { BrainstormToolkitPanel } from './BrainstormToolkitPanel';
import {
  CreatorProfile,
  getNicheStarterSparks,
  isFilmmakingNiche,
} from '../utils/onboardingUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { buildProfileStorageKey } from '../utils/scopedStorage';
import type { VideoTaxonomyUiState } from '../constants/videoTaxonomy';
import {
  VideoTaxonomySelectorBar,
  toTaxonomyRequestPayload,
} from './VideoTaxonomySelectorBar';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface BrainstormViewProps {
  userId?: string;
  activeProfileId?: string;
  creatorProfile?: CreatorProfile | null;
  activeStyle: StyleDNA;
  styleProfiles: StyleDNA[];
  onSelectStyle: (id: string) => void;
  savedScripts?: ScriptBlueprint[];
  referenceScripts: ScriptBlueprint[];
  ideaNotes?: IdeaNote[];
  sceneLocations?: SceneLocation[];
  session: BrainstormSession;
  onUpdateSession: (session: BrainstormSession) => void;
  pastSessions: BrainstormSession[];
  onLoadPastSession: (session: BrainstormSession) => void;
  onResetSession: () => void;
  onDraftScriptFromIdea: (idea: BrainstormIdea, session: BrainstormSession) => Promise<void>;
  onSaveNote?: (payload: {
    title: string;
    content: string;
    category: IdeaNote['category'];
    priority?: IdeaNote['priority'];
  }) => void;
  onOpenScenesTab?: () => void;
  draftingIdeaId: string | null;
  ultraEcoMode?: boolean;
  performanceContext?: string;
  performanceWinsCount?: number;
  seriesModeEnabled?: boolean;
  requestedToolTab?: { tool: BrainstormToolTab; id: number } | null;
  onOpenVisualStudio?: (seed: import('./visual-studio/types').VisualStudioSeedPayload) => void;
}

function resolveSparksStorageKey(userId?: string, activeProfileId?: string): string {
  return buildProfileStorageKey(userId || 'local', activeProfileId || 'default', 'starter_sparks');
}

function loadCachedSparks(userId?: string, activeProfileId?: string): CachedStarterSparks {
  const storageKey = resolveSparksStorageKey(userId, activeProfileId);
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedStarterSparks>;
      if (Array.isArray(parsed.sparks) && parsed.sparks.length > 0 && typeof parsed.generatedAt === 'string' && parsed.generatedAt) {
        return {
          sparks: sanitizeSparksList(parsed.sparks),
          generatedAt: parsed.generatedAt,
          source:
            parsed.source === 'gemini'
              ? 'gemini'
              : parsed.source === 'vault'
                ? 'vault'
                : 'local',
          localCursor: typeof parsed.localCursor === 'number' ? parsed.localCursor : undefined,
          vaultCursor: typeof parsed.vaultCursor === 'number' ? parsed.vaultCursor : undefined,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const initial = getInitialLocalSparks();
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(initial));
  } catch {
    // ignore storage errors
  }
  return initial;
}

export const BrainstormView: React.FC<BrainstormViewProps> = ({
  userId = 'local',
  activeProfileId = 'default',
  creatorProfile = null,
  activeStyle,
  styleProfiles,
  onSelectStyle,
  savedScripts = [],
  referenceScripts,
  ideaNotes = [],
  sceneLocations = [],
  session,
  onUpdateSession,
  pastSessions,
  onLoadPastSession,
  onResetSession,
  onDraftScriptFromIdea,
  onSaveNote,
  onOpenScenesTab,
  draftingIdeaId,
  ultraEcoMode = true,
  performanceContext = '',
  performanceWinsCount = 0,
  seriesModeEnabled = false,
  requestedToolTab = null,
  onOpenVisualStudio,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [activeTool, setActiveTool] = useState<BrainstormToolTab>('interview');
  const [showWorkflowIndex, setShowWorkflowIndex] = useState(false);
  const [showSessionOptions, setShowSessionOptions] = useState(false);

  useEffect(() => {
    if (requestedToolTab?.tool) {
      setActiveTool(requestedToolTab.tool);
    }
  }, [requestedToolTab]);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isLoadingIdeas, setIsLoadingIdeas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<{
    idea: BrainstormIdea;
    message: string;
  } | null>(null);

  // Explicit state-based dictation status for Stage 1 (raw idea) & Stage 2 (interview answers)
  const [ideaDictationStatus, setIdeaDictationStatus] = useState<DictationStatus>('idle');
  const [ideaDictationError, setIdeaDictationError] = useState<string | null>(null);
  const [questionDictationState, setQuestionDictationState] = useState<
    Record<string, { status: DictationStatus; error: string | null }>
  >({});

  // Always read latest session when async transcription finishes (prevents stale-closure overwrites)
  const latestSessionRef = useRef(session);
  latestSessionRef.current = session;

  // Section refs & post-commit scroll request for smooth automatic step-to-step scrolling (Step 1 -> 2 -> 3)
  const stage2SectionRef = useRef<HTMLElement | null>(null);
  const stage3SectionRef = useRef<HTMLElement | null>(null);
  const stage2CtaRef = useRef<HTMLDivElement | null>(null);
  const [pendingScroll, setPendingScroll] = useState<{
    target: 'stage2' | 'stage2-more' | 'stage3';
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingScroll || typeof window === 'undefined') return;
    const el =
      pendingScroll.target === 'stage2'
        ? stage2SectionRef.current
        : pendingScroll.target === 'stage2-more'
          ? stage2CtaRef.current ?? stage2SectionRef.current
          : stage3SectionRef.current;

    if (!el) return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const block: ScrollLogicalPosition = pendingScroll.target === 'stage2-more' ? 'end' : 'start';

    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        el.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block,
        });
        setPendingScroll(null);
      });
    });

    return () => {
      window.cancelAnimationFrame(outerRaf);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
    };
  }, [pendingScroll, session.questions.length, session.ideas.length]);

  // Calibrated niche starter sparks (never leak filmmaking defaults into non-filmmaking niches,
  // and always surface proven viral hooks & multi-niche blends first)
  const useNicheSparks = Boolean(
    creatorProfile &&
      (!isFilmmakingNiche(
        creatorProfile.niche,
        creatorProfile.selectedNichePresetIds?.length
          ? creatorProfile.selectedNichePresetIds
          : creatorProfile.nichePresetId
            ? [creatorProfile.nichePresetId]
            : undefined
      ) ||
        (creatorProfile.selectedNichePresetIds?.length ?? 0) > 1 ||
        Boolean(creatorProfile.viralVideoInsights?.provenHooks?.length))
  );
  const calibratedNicheSparks = useMemo(
    () => getNicheStarterSparks(creatorProfile),
    [creatorProfile]
  );

  const [sparksCache, setSparksCache] = useState<CachedStarterSparks>(() => {
    if (
      creatorProfile &&
      (!isFilmmakingNiche(
        creatorProfile.niche,
        creatorProfile.selectedNichePresetIds?.length
          ? creatorProfile.selectedNichePresetIds
          : creatorProfile.nichePresetId
            ? [creatorProfile.nichePresetId]
            : undefined
      ) ||
        (creatorProfile.selectedNichePresetIds?.length ?? 0) > 1 ||
        Boolean(creatorProfile.viralVideoInsights?.provenHooks?.length))
    ) {
      return {
        sparks: getNicheStarterSparks(creatorProfile).slice(0, 4),
        generatedAt: new Date().toISOString(),
        source: 'local',
        localCursor: 0,
      };
    }
    return loadCachedSparks(userId, activeProfileId);
  });

  useEffect(() => {
    setError(null);
    setDraftError(null);
    if (useNicheSparks && calibratedNicheSparks.length > 0) {
      setSparksCache({
        sparks: calibratedNicheSparks.slice(0, 4),
        generatedAt: new Date().toISOString(),
        source: 'local',
        localCursor: 0,
      });
    } else {
      setSparksCache(loadCachedSparks(userId, activeProfileId));
    }
  }, [userId, activeProfileId, useNicheSparks, calibratedNicheSparks]);

  const [isRefreshingSparks, setIsRefreshingSparks] = useState(false);
  const [sparksError, setSparksError] = useState<string | null>(null);
  const [sparksClockMs, setSparksClockMs] = useState<number>(() => Date.now());
  const sparksRefreshingRef = useRef(false);
  const sparksCacheRef = useRef(sparksCache);
  sparksCacheRef.current = sparksCache;
  const activeStyleRef = useRef(activeStyle);
  activeStyleRef.current = activeStyle;

  const targetSeconds = session.targetDurationSeconds || activeStyle.targetDurationSeconds || 50;
  const taxonomyState: VideoTaxonomyUiState = useMemo(
    () => ({
      videoFormat: (session.videoFormat as VideoTaxonomyUiState['videoFormat']) || 'auto',
      editingStyle: (session.editingStyle as VideoTaxonomyUiState['editingStyle']) || 'auto',
      contentArchetype:
        (session.contentArchetype as VideoTaxonomyUiState['contentArchetype']) || 'auto',
    }),
    [session.videoFormat, session.editingStyle, session.contentArchetype]
  );
  const taxonomyPayload = useMemo(() => toTaxonomyRequestPayload(taxonomyState), [taxonomyState]);
  const [wordMin, wordMax] = useMemo(() => getWordBudgetForSeconds(targetSeconds), [targetSeconds]);
  const scaledBeats = useMemo(() => buildScaledBeatTimings(targetSeconds), [targetSeconds]);

  const handleDraftIdeaClick = useCallback(
    async (idea: BrainstormIdea) => {
      setError(null);
      setDraftError(null);
      try {
        await onDraftScriptFromIdea(idea, latestSessionRef.current);
      } catch (err) {
        const message =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Failed to draft full script from this pitch.';
        setDraftError({ idea, message });
      }
    },
    [onDraftScriptFromIdea]
  );

  const vaultSparksPool = useMemo(
    () => buildVaultSparksPool(referenceScripts, ideaNotes),
    [referenceScripts, ideaNotes]
  );

  const rotateLocalSparks = useCallback(
    (nowMs: number = Date.now()) => {
      if (useNicheSparks && calibratedNicheSparks.length > 0) {
        const poolLen = calibratedNicheSparks.length;
        const nextCursor = ((sparksCacheRef.current.localCursor ?? 0) + 4) % poolLen;
        const picked: string[] = [];
        for (let i = 0; i < Math.min(4, poolLen); i++) {
          picked.push(calibratedNicheSparks[(nextCursor + i) % poolLen]);
        }
        setSparksCache({
          sparks: picked,
          generatedAt: new Date(nowMs).toISOString(),
          source: 'local',
          localCursor: nextCursor,
        });
        setSparksClockMs(nowMs);
        setSparksError(null);
        return;
      }
      const nextCache = advanceLocalSparksCache(sparksCacheRef.current.localCursor, nowMs);
      setSparksCache(nextCache);
      setSparksClockMs(nowMs);
      setSparksError(null);
      try {
        window.localStorage.setItem(resolveSparksStorageKey(userId, activeProfileId), JSON.stringify(nextCache));
      } catch {
        // ignore storage quota
      }
    },
    [userId, activeProfileId, useNicheSparks, calibratedNicheSparks]
  );

  // Zero-token instant refresh pulled directly from your Reference Vault, auto-vaulted Bangers & Idea Notes
  const handleRefreshSparksFromVault = useCallback(() => {
    if (useNicheSparks) {
      rotateLocalSparks(Date.now());
      return;
    }
    const nowMs = Date.now();
    const nextCache = advanceVaultSparksCache(
      sparksCacheRef.current.vaultCursor,
      vaultSparksPool,
      nowMs,
      sparksCacheRef.current.localCursor
    );
    setSparksCache(nextCache);
    setSparksClockMs(nowMs);
    setSparksError(null);
    try {
      window.localStorage.setItem(resolveSparksStorageKey(userId, activeProfileId), JSON.stringify(nextCache));
    } catch {
      // ignore storage quota
    }
  }, [userId, activeProfileId, useNicheSparks, rotateLocalSparks, vaultSparksPool]);

  // Manual Refresh ONLY -> calls Gemini for 4 brand-new AI sparks
  const handleRefreshSparksWithGemini = useCallback(async () => {
    if (sparksRefreshingRef.current) return;
    sparksRefreshingRef.current = true;
    setIsRefreshingSparks(true);
    setSparksError(null);
    try {
      const currentSession = latestSessionRef.current;
      const currentTaxonomy = toTaxonomyRequestPayload({
        videoFormat: (currentSession.videoFormat as VideoTaxonomyUiState['videoFormat']) || 'auto',
        editingStyle:
          (currentSession.editingStyle as VideoTaxonomyUiState['editingStyle']) || 'auto',
        contentArchetype:
          (currentSession.contentArchetype as VideoTaxonomyUiState['contentArchetype']) || 'auto',
      });
      const res = await aiFetch('/api/brainstorm/sparks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: currentSession.niche,
          targetDurationSeconds:
            currentSession.targetDurationSeconds || activeStyleRef.current.targetDurationSeconds || 40,
          styleDNA: activeStyleRef.current,
          previousSparks: sparksCacheRef.current.sparks,
          forceRefresh: true,
          ecoMode: ultraEcoMode,
          ...currentTaxonomy,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate fresh sparks.');
      }
      const nextCache: CachedStarterSparks = {
        sparks: sanitizeSparksList(data.sparks, sparksCacheRef.current.sparks),
        generatedAt:
          typeof data.generatedAt === 'string' && data.generatedAt
            ? data.generatedAt
            : new Date().toISOString(),
        source: 'gemini',
        localCursor: sparksCacheRef.current.localCursor,
      };
      setSparksCache(nextCache);
      setSparksClockMs(Date.now());
      try {
        window.localStorage.setItem(resolveSparksStorageKey(userId, activeProfileId), JSON.stringify(nextCache));
      } catch {
        // ignore storage quota
      }
    } catch (err) {
      setSparksError(
        err instanceof Error ? err.message : 'Unable to refresh sparks right now. Try again in a moment.'
      );
    } finally {
      sparksRefreshingRef.current = false;
      setIsRefreshingSparks(false);
    }
  }, [userId, activeProfileId, ultraEcoMode]);

  // Auto-rotate every 4 hours 100% locally from the 1,000-spark bank (0 API tokens!)
  useEffect(() => {
    const checkAndAutoRotateLocal = () => {
      const now = Date.now();
      setSparksClockMs(now);
      if (isSparksCacheStale(sparksCacheRef.current.generatedAt, now)) {
        rotateLocalSparks(now);
      }
    };

    checkAndAutoRotateLocal();
    const interval = window.setInterval(checkAndAutoRotateLocal, 60_000);
    window.addEventListener('focus', checkAndAutoRotateLocal);
    document.addEventListener('visibilitychange', checkAndAutoRotateLocal);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', checkAndAutoRotateLocal);
      document.removeEventListener('visibilitychange', checkAndAutoRotateLocal);
    };
  }, [rotateLocalSparks]);

  const handleGenerateQuestions = async (appendFollowUps = false) => {
    setError(null);
    if (!session.rawThought.trim()) {
      setError('Write a rough thought, frustration, or technique first so the AI knows what to interview you on.');
      return;
    }

    setIsLoadingQuestions(true);
    try {
      const res = await aiFetch('/api/brainstorm/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawThought: session.rawThought,
          niche: session.niche,
          targetDurationSeconds: targetSeconds,
          styleDNA: activeStyle,
          previousQA: appendFollowUps ? session.questions : undefined,
          performanceContext: performanceContext || undefined,
          ecoMode: ultraEcoMode,
          ...taxonomyPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate interview questions.');
      }

      const incoming: InterviewQuestion[] = (data.questions || []).map(
        (q: Omit<InterviewQuestion, 'answer'>, i: number) => ({
          ...q,
          id: `${Date.now()}-${i}-${q.id || i}`,
          answer: '',
        })
      );

      onUpdateSession({
        ...session,
        questions: appendFollowUps ? [...session.questions, ...incoming] : incoming,
        ideas: appendFollowUps ? session.ideas : [],
        updatedAt: new Date().toISOString(),
      });

      // Automatically guide the user down to Step 2 (or to the newly appended deeper questions)
      if (appendFollowUps && incoming.length > 0) {
        setPendingScroll({ target: 'stage2-more', nonce: Date.now() });
      } else if (incoming.length > 0) {
        setPendingScroll({ target: 'stage2', nonce: Date.now() });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate questions right now.');
    } finally {
      setIsLoadingQuestions(false);
    }
  };

  const handleAnswerChange = (id: string, answer: string) => {
    const current = latestSessionRef.current;
    onUpdateSession({
      ...current,
      questions: current.questions.map((q) => (q.id === id ? { ...q, answer } : q)),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAppendIdeaTranscript = (spoken: string) => {
    const current = latestSessionRef.current;
    onUpdateSession({
      ...current,
      rawThought: mergeTranscriptText(current.rawThought, spoken),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAppendAnswerTranscript = (questionId: string, spoken: string) => {
    const current = latestSessionRef.current;
    onUpdateSession({
      ...current,
      questions: current.questions.map((q) =>
        q.id === questionId ? { ...q, answer: mergeTranscriptText(q.answer, spoken) } : q
      ),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleGenerateIdeas = async () => {
    setError(null);
    if (!session.rawThought.trim()) {
      setError('Enter your raw thought before generating ideas.');
      return;
    }
    setIsLoadingIdeas(true);
    try {
      const res = await aiFetch('/api/brainstorm/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawThought: session.rawThought,
          niche: session.niche,
          targetDurationSeconds: targetSeconds,
          styleDNA: activeStyle,
          questionsAndAnswers: session.questions,
          performanceContext: performanceContext || undefined,
          seriesModeEnabled,
          ecoMode: ultraEcoMode,
          ...taxonomyPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to synthesize episode ideas.');
      }

      const ideas: BrainstormIdea[] = (data.ideas || []).map(
        (idea: BrainstormIdea, idx: number) => ({
          ...idea,
          id: idea.id || `idea-${Date.now()}-${idx}`,
        })
      );

      onUpdateSession({
        ...session,
        ideas,
        updatedAt: new Date().toISOString(),
      });

      // Automatically scroll down to Step 3 pitches once Step 2 synthesis finishes
      if (ideas.length > 0) {
        setPendingScroll({ target: 'stage3', nonce: Date.now() });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate original ideas.');
    } finally {
      setIsLoadingIdeas(false);
    }
  };

  const answeredCount = session.questions.filter((q) => q.answer.trim().length > 0).length;

  const activeHandleLabel = formatHandle(
    creatorProfile?.instagramHandle,
    'Creator Studio'
  );
  const activeNicheLabel = (creatorProfile?.niche || session.niche || '').trim() || 'Your Niche';
  const dynamicPlaceholder =
    calibratedNicheSparks[0]
      ? `Example: ${calibratedNicheSparks[0]}`
      : 'Example: Most people in our niche overcomplicate step one—here is the 3-step breakdown that actually drives repeatable results...';

  const completedStepsCount =
    (session.rawThought.trim() ? 1 : 0) +
    (session.questions.length > 0 && answeredCount > 0 ? 1 : 0) +
    (session.ideas.length > 0 ? 1 : 0);

  return (
    <div
      data-tour="brainstorm-studio"
      className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-3 sm:py-5 space-y-4 sm:space-y-5 overflow-x-hidden"
    >
      {/* Compact Single-Row Header (keeps workspace cleanly above the fold on desktop & 390x844 mobile) */}
      <section
        data-testid="brainstorm-compact-header"
        className="border-b border-[#191a1f] pb-3 sm:pb-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h1 className="font-display text-lg sm:text-2xl font-bold text-[#f7f8f8] leading-tight truncate">
              {t('workspace:brainstorm.turnRawIdeasIntoHigh')}
            </h1>
            <p
              className="text-[11px] font-mono text-[#8a8f98] truncate"
              title={`${activeHandleLabel} · ${activeNicheLabel}`}
            >
              {activeHandleLabel} · {activeNicheLabel}{' '}{t('workspace:brainstorm.target')}{targetSeconds}s (~{wordMin}–{wordMax}{' '}{t('workspace:brainstorm.words')}
              {performanceWinsCount > 0 && (
                <span className="text-[#22c55e]">
                  {' '}{t('workspace:brainstorm.learningFrom')}{' '}{t('workspace:plurals.results', { count: performanceWinsCount })}
                </span>
              )}
            </p>
          </div>

          {/* Toggleable 3-Step Workflow Index (Interview workflow only) */}
          {activeTool === 'interview' && (
            <button
              type="button"
              data-testid="brainstorm-workflow-toggle"
              aria-expanded={showWorkflowIndex}
              onClick={() => setShowWorkflowIndex((prev) => !prev)}
              className="shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] text-xs font-medium text-[#d0d6e0] cursor-pointer transition-colors"
            >
              <span className="hidden sm:inline">{t('workspace:brainstorm.workflowProgression')}</span>
              <span className="font-mono text-[11px] tabular-nums text-[#38bdf8]">
                {completedStepsCount}/3
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#8a8f98] transition-transform ${
                  showWorkflowIndex ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {activeTool === 'interview' && showWorkflowIndex && (
          <aside
            data-testid="brainstorm-workflow-drawer"
            className="bg-[#111215] border border-[#191a1f] rounded-xl p-3 sm:p-4"
          >
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4 text-xs">
              <li className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-[#f7f8f8] truncate">{t('workspace:brainstorm.k01RawThoughtContext')}</span>
                <span className="font-mono text-[11px] tabular-nums text-[#38bdf8] shrink-0">
                  {session.rawThought.trim() ? t('workspace:adminSfxImporter.ready') : t('workspace:auto.step1')}
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate ${
                    session.questions.length > 0 ? 'font-medium text-[#f7f8f8]' : 'text-[#8a8f98]'
                  }`}
                >{t('workspace:brainstorm.k02AiPersonalizationInterview')}</span>
                <span className="font-mono text-[11px] tabular-nums text-[#8a8f98] shrink-0">
                  {session.questions.length > 0
                    ? `${answeredCount}/${session.questions.length}`
                    : t('workspace:auto.pending')}
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate ${
                    session.ideas.length > 0 ? 'font-medium text-[#f7f8f8]' : 'text-[#8a8f98]'
                  }`}
                >{t('workspace:brainstorm.k03OriginalEpisodePitches')}</span>
                <span className="font-mono text-[11px] tabular-nums text-[#8a8f98] shrink-0">
                  {session.ideas.length > 0 ? `${session.ideas.length}` : t('workspace:auto.pending')}
                </span>
              </li>
            </ol>
          </aside>
        )}
      </section>

      {/* Compact Single-Row Brainstorm Studio Tool Switcher */}
      <nav
        aria-label={t('workspace:brainstorm.brainstormTools')}
        data-testid="brainstorm-tool-switcher"
        className="flex items-center gap-1 overflow-x-auto max-w-full pb-1 border-b border-[#191a1f]"
      >
        {(
          [
            { id: 'interview', label: t('workspace:brainstorm.tabs.interview'), icon: Sparkles },
            { id: 'banger-remix', label: t('workspace:brainstorm.tabs.bangerRemix'), icon: Flame },
            { id: 'story-location', label: t('workspace:brainstorm.tabs.storyLocation'), icon: MapPin },
            { id: 'flop-rescue', label: t('workspace:brainstorm.tabs.flopRescue'), icon: Wrench },
            { id: 'note-cluster', label: t('workspace:brainstorm.tabs.voiceClusterer'), icon: Layers },
            { id: 'hook-battle', label: t('workspace:brainstorm.tabs.hookBattle'), icon: Swords },
            { id: 'ig-stories', label: t('workspace:brainstorm.tabs.igStories'), icon: Smartphone },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`brainstorm-tab-${tab.id}`}
              aria-pressed={isActive}
              onClick={() => setActiveTool(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'text-[#f7f8f8] border-[#8b5cf6] bg-[#111215]'
                  : 'text-[#8a8f98] border-transparent hover:text-[#f7f8f8] hover:bg-[#111215]/60'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-[#8b5cf6]' : 'text-[#8a8f98]'
                }`}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {activeTool !== 'interview' ? (
        <BrainstormToolkitPanel
          activeTool={activeTool}
          activeStyle={activeStyle}
          savedScripts={savedScripts}
          referenceScripts={referenceScripts}
          ideaNotes={ideaNotes}
          sceneLocations={sceneLocations}
          currentRawThought={session.rawThought}
          performanceContext={performanceContext}
          ultraEcoMode={ultraEcoMode}
          draftingIdeaId={draftingIdeaId}
          taxonomySelection={taxonomyPayload}
          onDraftIdea={(idea) => onDraftScriptFromIdea(idea, session)}
          onLoadIntoInterview={(nextRawThought, nextTargetSeconds) => {
            onUpdateSession({
              ...session,
              rawThought: nextRawThought,
              targetDurationSeconds: nextTargetSeconds || session.targetDurationSeconds,
              updatedAt: new Date().toISOString(),
            });
            setActiveTool('interview');
          }}
          onSaveNote={onSaveNote}
          onOpenScenesTab={onOpenScenesTab}
          onOpenVisualStudio={onOpenVisualStudio}
        />
      ) : (
        <>
          {/* Stage 1: Raw Thought & Subject Focus */}
          <section aria-labelledby="stage-1-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <div className="lg:col-span-8 bg-[#111215] border border-[#191a1f] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="stage-1-heading" className="font-display text-lg sm:text-xl font-bold text-[#f7f8f8]">{t('workspace:brainstorm.k01WhatAreYouThinking')}</h2>
            {(session.rawThought || session.questions.length > 0) && (
              <button
                type="button"
                onClick={onResetSession}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer transition-colors shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />{t('workspace:brainstorm.startFresh')}</button>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label htmlFor="raw-thought-input" className="block text-xs font-semibold text-[#A2B3BC]">{t('workspace:brainstorm.yourRawIdeaHotTake')}</label>
              <VoiceDictationButton
                compact
                hideInlineError
                label={t('workspace:auto.dictateIdea')}
                onTranscript={handleAppendIdeaTranscript}
                onStatusChange={(nextStatus, detail) => {
                  setIdeaDictationStatus(nextStatus);
                  setIdeaDictationError(nextStatus === 'error' ? detail || null : null);
                }}
              />
            </div>

            {(ideaDictationStatus === 'listening' || ideaDictationStatus === 'transcribing') && (
              <div
                role="status"
                aria-live="polite"
                className={`mb-2.5 px-3 py-2 rounded-md border text-xs flex items-center gap-2 ${
                  ideaDictationStatus === 'listening'
                    ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
                    : 'bg-[#2BB3C0]/10 border-[#2BB3C0]/35 text-[#7DE3ED]'
                }`}
              >
                {ideaDictationStatus === 'listening' ? (
                  <>
                    <Mic className="w-3.5 h-3.5 shrink-0 animate-pulse text-[#F87171]" />
                    <span>
                      <strong className="font-semibold">{t('workspace:brainstorm.listening')}</strong>{t('workspace:brainstorm.speakYourRawIdeaNaturally')}</span>
                  </>
                ) : (
                  <>
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#2BB3C0]" />
                    <span>
                      <strong className="font-semibold">{t('workspace:brainstorm.transcribing')}</strong>{t('workspace:brainstorm.convertingYourVoiceNoteInto')}</span>
                  </>
                )}
              </div>
            )}

            {ideaDictationError && (
              <div
                role="alert"
                className="mb-2.5 px-3 py-2.5 rounded-md border border-[#EF4444]/35 bg-[#EF4444]/10 text-xs text-[#FCA5A5] flex items-start justify-between gap-2 leading-relaxed"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
                  <span>{ideaDictationError}</span>
                </div>
                <button
                  type="button"
                  aria-label={t('workspace:brainstorm.dismissDictationError')}
                  onClick={() => {
                    setIdeaDictationError(null);
                    setIdeaDictationStatus('idle');
                  }}
                  className="text-[#FCA5A5]/80 hover:text-[#FCA5A5] cursor-pointer shrink-0 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <AutoResizeTextarea
              id="raw-thought-input"
              rows={4}
              minHeight={112}
              maxHeight={420}
              value={session.rawThought}
              onChange={(e) =>
                onUpdateSession({
                  ...session,
                  rawThought: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              placeholder={dynamicPlaceholder}
              className={`w-full px-3.5 py-3 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border rounded-md leading-relaxed focus:outline-none transition-colors ${
                ideaDictationStatus === 'listening'
                  ? 'border-[#EF4444]/60'
                  : ideaDictationStatus === 'transcribing'
                    ? 'border-[#2BB3C0]/70'
                    : 'border-[#24353F] focus:border-[#2BB3C0]'
              }`}
            />
          </div>

          {/* Starter Sparks (Calibrated to creator's niche · Gemini on manual Refresh) */}
          <div className="space-y-2.5" data-testid="starter-sparks-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <p className="text-xs font-medium text-[#7D939E]">{t('workspace:brainstorm.orStartFromA')}{' '}{activeNicheLabel}{' '}{t('workspace:brainstorm.spark')}</p>
                <span
                  data-testid="sparks-source-status"
                  className="text-[11px] font-mono tabular-nums text-[#5B707B]"
                >
                  {isRefreshingSparks
                    ? t('workspace:auto.generating4FreshAiIdeas')
                    : useNicheSparks && sparksCache.source !== 'gemini'
                      ? t('workspace:auto.calibratedFor', { v1: activeNicheLabel })
                      : `${
                          sparksCache.source === 'gemini'
                            ? 'AI refreshed'
                            : sparksCache.source === 'vault'
                              ? `Vault sparks (${vaultSparksPool.length})`
                              : `Free local bank (${LOCAL_SPARK_BANK_SIZE.toLocaleString()})`
                        } · ${formatNextSparkRefresh(sparksCache.generatedAt, sparksClockMs)}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="refresh-sparks-vault-btn"
                  onClick={handleRefreshSparksFromVault}
                  disabled={isRefreshingSparks}
                  aria-label={t('workspace:brainstorm.refreshStarterSparkIdeasFrom')}
                  title={t('workspace:brainstorm.pull4FreshSparksDirectly')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#34D399] hover:text-[#6EE7B7] bg-[#0B221B]/70 hover:bg-[#0F2D24] border border-[#34D399]/40 hover:border-[#34D399]/75 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <BookMarked className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('workspace:brainstorm.refreshFromVault')}</span>
                </button>
                <button
                  type="button"
                  data-testid="refresh-sparks-ai-btn"
                  onClick={() => void handleRefreshSparksWithGemini()}
                  disabled={isRefreshingSparks}
                  aria-label={t('workspace:brainstorm.refreshStarterSparkIdeasWith')}
                  title={t('workspace:brainstorm.generate4BrandNewSpark')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#16232B] border border-[#24353F] hover:border-[#2BB3C0]/60 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-[#2BB3C0] ${isRefreshingSparks ? 'animate-spin' : ''}`}
                  />
                  <span>{isRefreshingSparks ? 'Refreshing...' : t('workspace:auto.refreshAi')}</span>
                </button>
              </div>
            </div>

            {sparksError && (
              <p role="alert" className="text-xs text-[#FCA5A5]">
                {sparksError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {sparksCache.sparks.map((spark, i) => (
                <button
                  key={`${i}-${spark.slice(0, 24)}`}
                  type="button"
                  disabled={isRefreshingSparks}
                  onClick={() =>
                    onUpdateSession({
                      ...session,
                      rawThought: spark,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="text-left text-xs text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] hover:bg-[#16232B] border border-[#1E2E37] hover:border-[#2BB3C0]/50 rounded-md px-3.5 py-2.5 transition-colors cursor-pointer leading-snug disabled:opacity-60"
                >
                  {spark}
                </button>
              ))}
            </div>
          </div>

          {/* Secondary Session Controls (collapsed into a single-row toggle bar to keep Stage 1 crisp above the fold) */}
          <div className="pt-3 border-t border-[#191a1f] space-y-3">
            <button
              type="button"
              data-testid="brainstorm-options-toggle"
              aria-expanded={showSessionOptions}
              onClick={() => setShowSessionOptions((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#08090a] hover:bg-[#191a1f]/70 border border-[#191a1f] text-xs cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
                <span className="font-semibold text-[#f7f8f8] shrink-0">
                  {t('workspace:brainstorm.sessionOptions')}
                </span>
                <span className="font-mono text-[11px] text-[#8a8f98] truncate">
                  ~{targetSeconds}s · {activeStyle.name}
                </span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#8a8f98] shrink-0 transition-transform ${
                  showSessionOptions ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {showSessionOptions && (
              <div data-testid="brainstorm-options-panel" className="space-y-4 pt-1">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                    <span className="text-xs font-semibold text-[#d0d6e0]">{t('workspace:brainstorm.targetVideoLength')}</span>
                    <span className="text-xs font-mono tabular-nums text-[#38bdf8]">
                      ~{targetSeconds}s · {wordMin}–{wordMax}{t('workspace:brainstorm.spokenWords')}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {VIDEO_LENGTH_PRESETS.map((sec) => {
                      const isActive = targetSeconds === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() =>
                            onUpdateSession({
                              ...session,
                              targetDurationSeconds: sec,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                              : 'bg-[#08090a] text-[#d0d6e0] border-[#191a1f] hover:border-white/[0.22]'
                          }`}
                        >
                          {sec}s
                        </button>
                      );
                    })}
                    <div className="inline-flex items-center gap-1.5 ml-1">
                      <label htmlFor="brainstorm-custom-length" className="text-xs text-[#8a8f98]">{t('workspace:brainstorm.custom')}</label>
                      <input
                        id="brainstorm-custom-length"
                        type="number"
                        min={15}
                        max={180}
                        value={targetSeconds}
                        onChange={(e) =>
                          onUpdateSession({
                            ...session,
                            targetDurationSeconds: Math.max(
                              15,
                              Math.min(180, Number(e.target.value) || 40)
                            ),
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-[#f7f8f8] bg-[#08090a] border border-[#191a1f] rounded-md focus:outline-none focus:border-[#38bdf8]"
                      />
                      <span className="text-xs text-[#8a8f98]">{t('workspace:brainstorm.sec')}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="niche-input" className="block text-xs font-semibold text-[#d0d6e0] mb-1.5">{t('workspace:brainstorm.nicheSubjectFocus')}</label>
                  <input
                    id="niche-input"
                    type="text"
                    value={session.niche}
                    onChange={(e) =>
                      onUpdateSession({
                        ...session,
                        niche: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder={t('workspace:brainstorm.yourNicheEGFitness')}
                    className="w-full px-3 py-2 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] bg-[#08090a] border border-[#191a1f] rounded-md focus:outline-none focus:border-[#38bdf8] transition-colors"
                  />
                </div>

                {styleProfiles.length > 0 && (
                  <div>
                    <label htmlFor="style-select" className="block text-xs font-semibold text-[#d0d6e0] mb-1.5">{t('workspace:brainstorm.scriptStyleBlueprint')}</label>
                    <div className="w-full sm:w-80">
                      <ObsidianSelect
                        id="style-select"
                        ariaLabel={t('workspace:ariaLabels.scriptStyleBlueprint')}
                        data-testid="brainstorm-style-select"
                        value={activeStyle.id}
                        onChange={(nextVal) => onSelectStyle(nextVal)}
                        options={styleProfiles.map((p) => ({
                          value: p.id,
                          label: p.name,
                        }))}
                      />
                    </div>
                  </div>
                )}

                {/* Format / Editing Style / Content Archetype Selector Row */}
                <VideoTaxonomySelectorBar
                  testIdPrefix="brainstorm-taxonomy"
                  value={taxonomyState}
                  onChange={(next) =>
                    onUpdateSession({
                      ...session,
                      videoFormat: next.videoFormat,
                      editingStyle: next.editingStyle,
                      contentArchetype: next.contentArchetype,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                />
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 text-sm text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-md"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <p className="text-xs text-[#7D939E]">{t('workspace:brainstorm.aiWillAsk4Targeted')}</p>
            <button
              type="button"
              onClick={() => handleGenerateQuestions(false)}
              disabled={isLoadingQuestions}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {isLoadingQuestions ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />{t('workspace:brainstorm.preparingInterview')}</>
              ) : (
                <>
                  {session.questions.length > 0
                    ? t('workspace:auto.regenerateInterviewQuestions')
                    : t('workspace:auto.startAiPersonalizationInterview')}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Rail: Style DNA Summary & Recent Brainstorms */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 space-y-3">
            <h3 className="font-display text-lg font-bold text-[#F1F5F6]">{t('workspace:brainstorm.activeBlueprintStructure')}{targetSeconds}s)
            </h3>
            <p className="text-xs text-[#A2B3BC] leading-relaxed">{activeStyle.hookPattern}</p>
            <div className="divide-y divide-[#1A2830] border-t border-[#1A2830] pt-2">
              {scaledBeats.map((beat, idx) => (
                <div key={idx} className="py-2 flex items-baseline justify-between gap-3 text-xs">
                  <span className="font-medium text-[#E2EBEE]">{beat.section}</span>
                  <span className="font-mono tabular-nums text-[#2BB3C0] shrink-0">
                    {beat.timeSegment}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {pastSessions.length > 0 && (
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 space-y-3">
              <h3 className="font-display text-lg font-bold text-[#F1F5F6]">{t('workspace:brainstorm.recentBrainstorms')}</h3>
              <div className="divide-y divide-[#1A2830]">
                {pastSessions.slice(0, 5).map((past) => (
                  <button
                    key={past.id}
                    type="button"
                    onClick={() => onLoadPastSession(past)}
                    className="w-full text-left py-2.5 hover:bg-[#111B21] px-2 -mx-2 rounded transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-medium text-[#E2EBEE] line-clamp-2">
                      {stripMarkdownPlainText(past.rawThought) || past.rawThought}
                    </div>
                    <div className="mt-1 text-xs font-mono tabular-nums text-[#7D939E]">
                      {past.questions.length}{' '}{t('workspace:brainstorm.qs')}{' '}{t('workspace:plurals.pitches', { count: past.ideas.length })}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </section>

      {/* Stage 2: Director's Personalization Interview */}
      {session.questions.length > 0 && (
        <section
          ref={stage2SectionRef}
          aria-labelledby="stage-2-heading"
          className="scroll-mt-24 bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 sm:p-8 space-y-6 animate-view-enter"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
            <div>
              <p className="text-xs font-mono tabular-nums text-[#2BB3C0]">
                {answeredCount}{' '}{t('workspace:brainstorm.of')}{' '}{session.questions.length}{' '}{t('workspace:brainstorm.answered')}</p>
              <h2 id="stage-2-heading" className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">{t('workspace:brainstorm.k02AnswerToMakeThese')}</h2>
            </div>

            <button
              type="button"
              onClick={() => handleGenerateQuestions(true)}
              disabled={isLoadingQuestions}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#263842] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />{t('workspace:brainstorm.ask4DeeperQuestions')}</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {session.questions.map((q, index) => {
              const qDictation = questionDictationState[q.id];
              const qStatus = qDictation?.status ?? 'idle';
              const qError = qDictation?.error ?? null;
              return (
                <div key={q.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-mono tabular-nums text-[#2BB3C0]">
                      {String(index + 1).padStart(2, '0')} · {q.category}
                    </div>
                    <VoiceDictationButton
                      compact
                      hideInlineError
                      label={t('workspace:auto.voice')}
                      onTranscript={(spoken) => handleAppendAnswerTranscript(q.id, spoken)}
                      onStatusChange={(nextStatus, detail) =>
                        setQuestionDictationState((prev) => ({
                          ...prev,
                          [q.id]: {
                            status: nextStatus,
                            error: nextStatus === 'error' ? detail || null : null,
                          },
                        }))
                      }
                    />
                  </div>
                  <label
                    htmlFor={`interview-q-${q.id}`}
                    className="block text-sm font-semibold text-[#F1F5F6] leading-snug"
                  >
                    {q.question}
                  </label>
                  <p className="text-xs text-[#7D939E] leading-relaxed">{q.whyItMatters}</p>
                  {(qStatus === 'listening' || qStatus === 'transcribing') && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`px-2.5 py-1.5 rounded border text-xs flex items-center gap-1.5 ${
                        qStatus === 'listening'
                          ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
                          : 'bg-[#2BB3C0]/10 border-[#2BB3C0]/35 text-[#7DE3ED]'
                      }`}
                    >
                      {qStatus === 'listening' ? (
                        <>
                          <Mic className="w-3 h-3 shrink-0 animate-pulse text-[#F87171]" />
                          <span>{t('workspace:brainstorm.listeningClickStopWhenFinished')}</span>
                        </>
                      ) : (
                        <>
                          <Loader2 className="w-3 h-3 shrink-0 animate-spin text-[#2BB3C0]" />
                          <span>{t('workspace:brainstorm.transcribingYourAnswer')}</span>
                        </>
                      )}
                    </div>
                  )}
                  {qError && (
                    <div
                      role="alert"
                      className="px-2.5 py-2 rounded border border-[#EF4444]/35 bg-[#EF4444]/10 text-xs text-[#FCA5A5] flex items-start justify-between gap-2 leading-snug"
                    >
                      <span>{qError}</span>
                      <button
                        type="button"
                        aria-label={t('workspace:brainstorm.dismissAnswerDictationError')}
                        onClick={() =>
                          setQuestionDictationState((prev) => ({
                            ...prev,
                            [q.id]: { status: 'idle', error: null },
                          }))
                        }
                        className="text-[#FCA5A5]/80 hover:text-[#FCA5A5] cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <textarea
                    id={`interview-q-${q.id}`}
                    rows={3}
                    value={q.answer}
                    onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                    placeholder={q.placeholder}
                    className={`w-full px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border rounded-md leading-relaxed focus:outline-none transition-colors ${
                      qStatus === 'listening'
                        ? 'border-[#EF4444]/60'
                        : qStatus === 'transcribing'
                          ? 'border-[#2BB3C0]/70'
                          : 'border-[#24353F] focus:border-[#2BB3C0]'
                    }`}
                  />
                </div>
              );
            })}
          </div>

          <div
            ref={stage2CtaRef}
            className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#1A2830]"
          >
            <p className="text-xs text-[#7D939E]">{t('workspace:brainstorm.skipAnyQuestionYouWant')}</p>
            <button
              type="button"
              onClick={handleGenerateIdeas}
              disabled={isLoadingIdeas}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {isLoadingIdeas ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />{t('workspace:brainstorm.synthesizingOriginalPitches')}</>
              ) : (
                <>{t('workspace:brainstorm.synthesize3OriginalEpisodePitches')}<ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Stage 3: Synthesized Original Episode Pitches */}
      {session.ideas.length > 0 && (
        <section
          ref={stage3SectionRef}
          aria-labelledby="stage-3-heading"
          className="scroll-mt-24 space-y-5 animate-view-enter"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 id="stage-3-heading" className="font-display text-3xl font-bold text-[#F1F5F6]">{t('workspace:brainstorm.k03YourPersonalizedEpisodePitches')}</h2>
            </div>
          </div>

          {draftError && (
            <div
              role="alert"
              data-testid="draft-script-error-toast"
              className="rounded-lg border border-[#EF4444]/40 bg-[#1A0D10] px-4 py-3.5 text-sm text-[#FCA5A5] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" aria-hidden="true" />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold text-[#FECACA] leading-snug">{t('workspace:brainstorm.couldnAposTGenerateA')}{draftError.idea.title}{t('workspace:brainstorm.rdquo')}</p>
                  <p className="text-xs text-[#FCA5A5]/90 leading-relaxed break-words">
                    {draftError.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="draft-script-retry-btn"
                  disabled={draftingIdeaId !== null}
                  onClick={() => void handleDraftIdeaClick(draftError.idea)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${draftingIdeaId === draftError.idea.id ? 'animate-spin' : ''}`} />{t('workspace:brainstorm.retry')}</button>
                <button
                  type="button"
                  aria-label={t('workspace:brainstorm.dismissScriptDraftError')}
                  onClick={() => setDraftError(null)}
                  className="p-1 text-[#FCA5A5]/75 hover:text-[#FECACA] rounded cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {session.ideas.map((idea, idx) => {
              const isDrafting = draftingIdeaId === idea.id;
              return (
                <article
                  key={idea.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-4">
                    <div>
                      <div className="text-xs font-mono tabular-nums text-[#2BB3C0]">{t('workspace:brainstorm.pitch')}{' '}{String(idx + 1).padStart(2, '0')} · {idea.targetLength}
                      </div>
                      <h3 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6] leading-tight">
                        {idea.title}
                      </h3>
                      <p className="text-sm text-[#A2B3BC] mt-1">{idea.subtitle}</p>
                    </div>

                    <dl className="space-y-3 text-sm border-t border-[#1A2830] pt-4">
                      <div>
                        <dt className="text-xs font-semibold text-[#7D939E]">{t('workspace:brainstorm.openingHookAngle')}</dt>
                        <dd className="mt-0.5 text-[#E2EBEE] leading-relaxed">{idea.contrarianAngle}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[#7D939E]">{t('workspace:brainstorm.visualProofConcept')}</dt>
                        <dd className="mt-0.5 text-[#E2EBEE] leading-relaxed">{idea.visualHookConcept}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[#7D939E]">{t('workspace:brainstorm.coreInsightTwist')}</dt>
                        <dd className="mt-0.5 text-[#E2EBEE] leading-relaxed">{idea.secretSauceTwist}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[#7D939E]">{t('workspace:brainstorm.whyItAposSOriginal')}</dt>
                        <dd className="mt-0.5 text-[#A2B3BC] leading-relaxed">{idea.whyOriginal}</dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold text-[#7D939E]">{t('workspace:brainstorm.nextEpisodeBridge')}</dt>
                        <dd className="mt-0.5 text-[#8CA0AB] leading-relaxed">{idea.nextDayBridge}</dd>
                      </div>
                    </dl>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDraftIdeaClick(idea)}
                    disabled={draftingIdeaId !== null}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isDrafting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />{t('workspace:brainstorm.writingFullBlueprint')}</>
                    ) : (
                      <>{t('workspace:brainstorm.draftFullScript')}<ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
};
