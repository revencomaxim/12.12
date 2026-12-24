import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  BookmarkPlus,
  CalendarPlus,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { CarouselDeck } from '../utils/carouselUtils';
import type { IdeaNote, ScriptBlueprint, StyleDNA } from '../types/script';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import type { CreatorNervousSystemContext } from '../utils/creatorNervousSystem';
import { stripMarkdownPlainText } from '../utils/markdownDisplay';
import {
  STORY_CTA_MODES,
  STORY_FRAME_COUNTS,
  STORY_SEQUENCE_GOALS,
  STORY_TONE_PACING,
  STORY_VISUAL_MIXES,
  type StoryCtaModeId,
  type StoryFrameCount,
  type StorySequenceGoalId,
  type StoryTonePacingId,
  type StoryVisualMixId,
} from '../constants/storyStudio';
import {
  buildQuickStoryCalendarTaskPayload,
  buildQuickStoryNotePayload,
  buildQuickStorySources,
  buildQuickStoryToolkitRequest,
  buildSingleFrameRegenerateRequest,
  formatAllQuickStoryFramesClipboard,
  formatSingleQuickStoryFrameClipboard,
  normalizeQuickStorySequence,
  normalizeSingleStoryFrame,
  QUICK_IG_STORY_ANGLES,
  QUICK_IG_STORY_PURPOSES,
  resolveDefaultQuickStorySourceId,
  type NormalizedQuickStoryFrame,
  type NormalizedQuickStorySequence,
  type QuickIgStoryFrameCount,
  type QuickIgStoryTab,
  type QuickStoryDmInboxInput,
} from '../utils/quickIgStoriesUtils';
import type { PersistedQuickStorySequence } from '../utils/agentWorkspaceSnapshot';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import { StoryStudioFrameCard } from './StoryStudioFrameCard';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface QuickIgStoriesModalProps {
  open: boolean;
  onClose: () => void;
  onOpenInBrainstorm: () => void;
  creatorDna: CreatorNervousSystemContext;
  primaryNiche?: string;
  secondaryNiches?: string[];
  activeStyle?: StyleDNA | null;
  ultraEcoMode?: boolean;
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  ideaNotes: IdeaNote[];
  userId?: string;
  activeSection: string;
  studioSubTab?: string;
  studioScriptsMode?: string;
  activeScriptId?: string;
  activeCarouselDeckId?: string;
  onSaveToNotes: (payload: {
    title: string;
    content: string;
    category: IdeaNote['category'];
    priority: IdeaNote['priority'];
    remindAt: null;
    hashtags: string[];
  }) => void;
  onScheduleToday: (payload: {
    dateKey: string;
    title: string;
    notes: string;
    category: 'post';
    priority: 'normal';
  }) => void;
  savedStories?: PersistedQuickStorySequence[];
  initialSelectedStoryId?: string | null;
  onSaveGeneratedStory?: (story: PersistedQuickStorySequence) => void;
}

function mapGoalToLegacyAngleId(goal: StorySequenceGoalId): string {
  switch (goal) {
    case 'behind_the_scenes':
      return 'behind-the-scenes';
    case 'poll_to_dm':
    case 'daily_engagement':
      return 'poll-engagement';
    case 'mini_tutorial':
      return 'hot-take-myth';
    case 'social_proof':
      return 'proof-milestone';
    case 'soft_sell':
    case 'launch_countdown':
      return 'soft-cta-offer';
  }
}

export const QuickIgStoriesModal: React.FC<QuickIgStoriesModalProps> = ({
  open,
  onClose,
  onOpenInBrainstorm,
  creatorDna,
  primaryNiche,
  secondaryNiches = [],
  activeStyle = null,
  ultraEcoMode = true,
  scripts,
  carouselDecks,
  ideaNotes,
  userId,
  activeSection,
  studioSubTab,
  studioScriptsMode,
  activeScriptId,
  activeCarouselDeckId,
  onSaveToNotes,
  onScheduleToday,
  savedStories = [],
  initialSelectedStoryId = null,
  onSaveGeneratedStory,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const [activeTab, setActiveTab] = useState<QuickIgStoryTab>('daily');
  const [frameCount, setFrameCount] = useState<QuickIgStoryFrameCount>(5);
  const [selectedGoal, setSelectedGoal] = useState<StorySequenceGoalId>('daily_engagement');
  const [selectedVisualMix, setSelectedVisualMix] = useState<StoryVisualMixId>('mixed');
  const [selectedTone, setSelectedTone] = useState<StoryTonePacingId>('casual_raw');
  const [selectedCtaMode, setSelectedCtaMode] = useState<StoryCtaModeId>('reply_story');
  const [ctaKeywordOrLabel, setCtaKeywordOrLabel] = useState('');
  const [selectedPillarNiche, setSelectedPillarNiche] = useState<string>('auto');
  const [includeStickers, setIncludeStickers] = useState<boolean>(true);

  // Mobile-preserved legacy controls state
  const [selectedAngleId, setSelectedAngleId] = useState<string>(QUICK_IG_STORY_ANGLES[0].id);
  const [dailyUpdateInput, setDailyUpdateInput] = useState('');
  const [selectedPurposeId, setSelectedPurposeId] = useState<string>(
    QUICK_IG_STORY_PURPOSES[0].id
  );
  const [dmInboxItems, setDmInboxItems] = useState<QuickStoryDmInboxInput[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [pastedText, setPastedText] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [regeneratingFrameIndex, setRegeneratingFrameIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sequence, setSequence] = useState<NormalizedQuickStorySequence | null>(null);

  const [copiedFrameNum, setCopiedFrameNum] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [savedToNotesFeedback, setSavedToNotesFeedback] = useState(false);
  const [scheduledTodayFeedback, setScheduledTodayFeedback] = useState(false);

  const dailyInputRef = useRef<HTMLInputElement | null>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resolvedPrimaryNiche = (primaryNiche || creatorDna.niche || '').trim();
  const activeProfilePillars = useMemo(() => {
    const cleanSecondaries = Array.isArray(secondaryNiches)
      ? secondaryNiches.map((n) => String(n || '').trim()).filter(Boolean)
      : [];
    if (cleanSecondaries.length === 0) return [];
    const list: string[] = [];
    if (resolvedPrimaryNiche) list.push(resolvedPrimaryNiche);
    for (const sec of cleanSecondaries) {
      if (!list.some((x) => x.toLowerCase() === sec.toLowerCase())) {
        list.push(sec);
      }
    }
    return list;
  }, [resolvedPrimaryNiche, secondaryNiches]);

  // Reset selected pillar if profile switches and previously chosen pillar no longer exists
  useEffect(() => {
    if (
      selectedPillarNiche !== 'auto' &&
      !activeProfilePillars.some((p) => p.toLowerCase() === selectedPillarNiche.toLowerCase())
    ) {
      setSelectedPillarNiche('auto');
    }
  }, [activeProfilePillars, selectedPillarNiche]);

  const sources = useMemo(
    () =>
      buildQuickStorySources({
        scripts,
        carouselDecks,
        ideaNotes,
        dmInboxItems,
      }),
    [scripts, carouselDecks, ideaNotes, dmInboxItems]
  );

  const selectOptions = useMemo<ObsidianSelectOption[]>(() => {
    const groupsOrder = ['Scripts', 'Carousels', 'Notes', 'DM Inbox Reels', 'Custom Input'];
    const sorted = [...sources].sort(
      (a, b) => groupsOrder.indexOf(a.groupLabel) - groupsOrder.indexOf(b.groupLabel)
    );
    return sorted.map((src) => ({
      value: src.id,
      label: src.kind === 'paste' ? 'Paste Text' : src.title,
      group: src.groupLabel,
      subtitle: src.subtitle,
    }));
  }, [sources]);

  const goalSelectOptions = useMemo<ObsidianSelectOption[]>(
    () =>
      STORY_SEQUENCE_GOALS.map((g) => ({
        value: g.id,
        label: g.label,
        subtitle: g.description,
      })),
    []
  );

  const toneSelectOptions = useMemo<ObsidianSelectOption[]>(
    () =>
      STORY_TONE_PACING.map((t) => ({
        value: t.id,
        label: t.label,
        subtitle: t.description,
      })),
    []
  );

  const ctaSelectOptions = useMemo<ObsidianSelectOption[]>(
    () =>
      STORY_CTA_MODES.map((c) => ({
        value: c.id,
        label: c.label,
        subtitle: c.description,
      })),
    []
  );

  const pillarSelectOptions = useMemo<ObsidianSelectOption[]>(
    () => [
      { value: 'auto', label: 'Auto (Active Profile Brain)', subtitle: 'Primary + cross-niche' },
      ...activeProfilePillars.map((pillar, idx) => ({
        value: pillar,
        label: pillar,
        subtitle: idx === 0 && resolvedPrimaryNiche ? 'Primary Niche' : 'Secondary Pillar',
      })),
    ],
    [activeProfilePillars, resolvedPrimaryNiche]
  );

  const selectedSource = useMemo(
    () => sources.find((s) => s.id === selectedSourceId) || sources[0] || null,
    [sources, selectedSourceId]
  );

  // Lazy-load ready DM Inbox Reels whenever the modal opens so Repurpose mode can use them
  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    const controller = new AbortController();
    aiFetch('/api/instagram/dm-inbox?filter=ready', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: QuickStoryDmInboxInput[] } | null) => {
        if (!cancelled && Array.isArray(data?.items)) {
          setDmInboxItems(data.items);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, userId]);

  const hydrateSavedStory = useCallback((item: PersistedQuickStorySequence) => {
    setSequence({
      id: item.id,
      title: item.title,
      vibe: item.vibe || 'Saved Story Sequence',
      frames: Array.isArray(item.frames)
        ? item.frames.map((f, idx) => normalizeSingleStoryFrame(f, idx))
        : [],
      ...(item.goal ? { goal: item.goal } : {}),
      ...(item.frameCount ? { frameCount: item.frameCount } : {}),
      ...(item.visualMix ? { visualMix: item.visualMix } : {}),
      ...(item.tone ? { tone: item.tone } : {}),
      ...(item.ctaMode ? { ctaMode: item.ctaMode } : {}),
      ...(item.ctaKeywordOrLabel ? { ctaKeywordOrLabel: item.ctaKeywordOrLabel } : {}),
      ...(item.pillarNiche ? { pillarNiche: item.pillarNiche } : {}),
      ...(item.postingCadenceNote ? { postingCadenceNote: item.postingCadenceNote } : {}),
    });
  }, []);

  // Reset contextual source pick when opened
  useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setCopiedFrameNum(null);
    setCopiedAll(false);
    setSavedToNotesFeedback(false);
    setScheduledTodayFeedback(false);
    setRegeneratingFrameIndex(null);

    const defaultId = resolveDefaultQuickStorySourceId({
      sources,
      activeSection,
      studioSubTab,
      studioScriptsMode,
      activeScriptId,
      activeCarouselDeckId,
    });
    setSelectedSourceId(defaultId);

    if (savedStories.length > 0 && initialSelectedStoryId) {
      const targetSaved =
        savedStories.find((s) => s.id === initialSelectedStoryId) || savedStories[0];
      if (targetSaved) {
        hydrateSavedStory(targetSaved);
      }
    }
  }, [
    open,
    activeSection,
    studioSubTab,
    studioScriptsMode,
    activeScriptId,
    activeCarouselDeckId,
    sources,
    savedStories,
    initialSelectedStoryId,
    hydrateSavedStory,
  ]);

  // Escape closes the modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const persistSequence = useCallback(
    (nextSeq: NormalizedQuickStorySequence) => {
      onSaveGeneratedStory?.({
        ...nextSeq,
        createdAt: new Date().toISOString(),
        source: 'quick-ig-stories',
      });
    },
    [onSaveGeneratedStory]
  );

  const runGeneration = useCallback(
    async (variationNonce?: number) => {
      setErrorMessage(null);
      if (
        activeTab === 'repurpose' &&
        (!selectedSource || (selectedSource.kind === 'paste' && !pastedText.trim()))
      ) {
        setErrorMessage('Pick a workspace item or paste content to turn into Stories.');
        if (selectedSource?.kind === 'paste') {
          pasteTextareaRef.current?.focus();
        }
        return;
      }

      setIsGenerating(true);
      setRegeneratingFrameIndex(null);
      setSavedToNotesFeedback(false);
      setScheduledTodayFeedback(false);

      try {
        const body = buildQuickStoryToolkitRequest({
          tab: activeTab,
          frameCount,
          angleId: mapGoalToLegacyAngleId(selectedGoal) || selectedAngleId,
          dailyUpdateInput,
          purposeId: selectedPurposeId,
          selectedSource,
          pastedText,
          creatorDna,
          secondaryNiches,
          styleDNA: activeStyle || undefined,
          ecoMode: ultraEcoMode,
          variationNonce,
          goal: selectedGoal,
          visualMix: selectedVisualMix,
          tone: selectedTone,
          ctaMode: selectedCtaMode,
          ctaKeywordOrLabel:
            selectedCtaMode === 'dm_keyword' || selectedCtaMode === 'link_sticker'
              ? ctaKeywordOrLabel
              : '',
          pillarNiche: selectedPillarNiche,
          includeStickers,
        });

        const res = await aiFetch('/api/brainstorm/toolkit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            profileId: getActiveRoutingProfileId() || undefined,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          sequences?: unknown;
          frames?: unknown;
          error?: string;
        } | null;

        if (!res.ok || !data) {
          throw new Error(data?.error || 'Could not generate Instagram Stories right now.');
        }

        const normalized = normalizeQuickStorySequence(
          Array.isArray(data.sequences) && data.sequences.length > 0 ? data.sequences : data,
          frameCount
        );
        if (!normalized) {
          throw new Error('No Story frames were returned. Try adjusting your settings and regenerate.');
        }

        const enrichedSeq: NormalizedQuickStorySequence = {
          ...normalized,
          goal: normalized.goal || selectedGoal,
          frameCount: normalized.frameCount || frameCount,
          visualMix: normalized.visualMix || selectedVisualMix,
          tone: normalized.tone || selectedTone,
          ctaMode: normalized.ctaMode || selectedCtaMode,
          ...(ctaKeywordOrLabel.trim() ? { ctaKeywordOrLabel: ctaKeywordOrLabel.trim() } : {}),
          ...(selectedPillarNiche !== 'auto' ? { pillarNiche: selectedPillarNiche } : {}),
        };
        setSequence(enrichedSeq);
        persistSequence(enrichedSeq);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to generate Story sequence right now.'
        );
      } finally {
        setIsGenerating(false);
      }
    },
    [
      activeTab,
      frameCount,
      selectedGoal,
      selectedAngleId,
      dailyUpdateInput,
      selectedPurposeId,
      selectedSource,
      pastedText,
      creatorDna,
      secondaryNiches,
      activeStyle,
      ultraEcoMode,
      selectedVisualMix,
      selectedTone,
      selectedCtaMode,
      ctaKeywordOrLabel,
      selectedPillarNiche,
      includeStickers,
      persistSequence,
    ]
  );

  const handleRegenerateSingleFrame = useCallback(
    async (frameIndex: number, frameInstruction: string) => {
      if (!sequence) return;
      setErrorMessage(null);
      setRegeneratingFrameIndex(frameIndex);

      try {
        const reqBody = buildSingleFrameRegenerateRequest({
          frameIndex,
          existingFrames: sequence.frames,
          sequenceConfig: {
            goal: sequence.goal || selectedGoal,
            frameCount:
              sequence.frames.length === 3 ||
              sequence.frames.length === 5 ||
              sequence.frames.length === 7
                ? (sequence.frames.length as StoryFrameCount)
                : frameCount,
            visualMix: sequence.visualMix || selectedVisualMix,
            tone: sequence.tone || selectedTone,
            ctaMode: sequence.ctaMode || selectedCtaMode,
            ctaKeywordOrLabel: sequence.ctaKeywordOrLabel || ctaKeywordOrLabel,
            pillarNiche: sequence.pillarNiche || selectedPillarNiche,
            includeStickers,
            topic: dailyUpdateInput.trim() || sequence.title,
          },
          frameInstruction,
          creatorDna,
          secondaryNiches,
          styleDNA: activeStyle || undefined,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
        });

        const res = await aiFetch('/api/ai/ig-stories/regenerate-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reqBody),
        });
        const data = (await res.json().catch(() => null)) as {
          frame?: unknown;
          error?: string;
        } | null;

        if (!res.ok || !data?.frame) {
          throw new Error(data?.error || 'Could not regenerate this frame right now.');
        }

        const updatedFrame = normalizeSingleStoryFrame(data.frame, frameIndex);
        setSequence((prev) => {
          if (!prev) return prev;
          const nextFrames = prev.frames.map((existing, idx) =>
            idx === frameIndex ? { ...updatedFrame, frameNumber: frameIndex + 1 } : existing
          );
          const nextSeq = { ...prev, frames: nextFrames };
          persistSequence(nextSeq);
          return nextSeq;
        });
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to regenerate that frame right now.'
        );
      } finally {
        setRegeneratingFrameIndex((cur) => (cur === frameIndex ? null : cur));
      }
    },
    [
      sequence,
      selectedGoal,
      frameCount,
      selectedVisualMix,
      selectedTone,
      selectedCtaMode,
      ctaKeywordOrLabel,
      selectedPillarNiche,
      includeStickers,
      dailyUpdateInput,
      creatorDna,
      secondaryNiches,
      activeStyle,
      ultraEcoMode,
      persistSequence,
    ]
  );

  const handleUpdateSingleFrame = useCallback(
    (frameIndex: number, patch: Partial<NormalizedQuickStoryFrame>) => {
      setSequence((prev) => {
        if (!prev) return prev;
        const nextFrames = prev.frames.map((f, idx) =>
          idx === frameIndex ? { ...f, ...patch } : f
        );
        const nextSeq = { ...prev, frames: nextFrames };
        persistSequence(nextSeq);
        return nextSeq;
      });
    },
    [persistSequence]
  );

  const handleCopyFrame = (frameIndex: number) => {
    if (!sequence) return;
    const frame = sequence.frames[frameIndex];
    if (!frame) return;
    navigator.clipboard?.writeText(formatSingleQuickStoryFrameClipboard(frame)).catch(() => {});
    setCopiedFrameNum(frame.frameNumber);
    window.setTimeout(() => {
      setCopiedFrameNum((cur) => (cur === frame.frameNumber ? null : cur));
    }, 1800);
  };

  const handleCopyAll = () => {
    if (!sequence) return;
    navigator.clipboard?.writeText(formatAllQuickStoryFramesClipboard(sequence)).catch(() => {});
    setCopiedAll(true);
    window.setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleSaveNotes = () => {
    if (!sequence) return;
    const goalLabel =
      STORY_SEQUENCE_GOALS.find((g) => g.id === (sequence.goal || selectedGoal))?.shortLabel ||
      'Story Studio';
    const purposeLabel =
      QUICK_IG_STORY_PURPOSES.find((p) => p.id === selectedPurposeId)?.label || 'Repurposed Story';
    const sourceLabel =
      activeTab === 'daily'
        ? `Story Studio · ${goalLabel}`
        : `Repurposed to IG Stories · ${purposeLabel}`;

    onSaveToNotes(buildQuickStoryNotePayload(sequence, sourceLabel));
    setSavedToNotesFeedback(true);
    window.setTimeout(() => setSavedToNotesFeedback(false), 2600);
  };

  const handleScheduleTodayClick = () => {
    if (!sequence) return;
    onScheduleToday(buildQuickStoryCalendarTaskPayload(sequence, new Date()));
    setScheduledTodayFeedback(true);
    window.setTimeout(() => setScheduledTodayFeedback(false), 2600);
  };

  if (!open || typeof document === 'undefined') return null;

  const activeAngleMeta =
    QUICK_IG_STORY_ANGLES.find((a) => a.id === selectedAngleId) || QUICK_IG_STORY_ANGLES[0];
  const savedCtas = Array.isArray(creatorDna.savedCtas) ? creatorDna.savedCtas : [];
  const needsCtaDetailInput =
    selectedCtaMode === 'dm_keyword' || selectedCtaMode === 'link_sticker';
  const activeGoalMeta =
    STORY_SEQUENCE_GOALS.find((g) => g.id === selectedGoal) || STORY_SEQUENCE_GOALS[0];

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={onClose}
      data-testid="quick-ig-stories-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-ig-stories-title"
        data-testid="quick-ig-stories-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl md:max-w-3xl max-h-[90vh] flex flex-col overflow-hidden rounded-3xl bg-[#0D1016]/95 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_72px_rgba(0,0,0,0.75)] text-[#F8FAFC]"
      >
        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-white/[0.08] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#8b5cf6]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="quick-ig-stories-title"
                    className="text-base font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
                  >
                    <span className="md:hidden">{tVis('visual:quickIgStories.quickIgStories')}</span>
                    <span className="hidden md:inline">{tVis('visual:quickIgStories.storyStudio')}</span>
                  </h2>
                  {creatorDna.brandName && (
                    <span
                      title={creatorDna.brandName}
                      className="text-xs text-[#94A3B8] truncate max-w-[170px]"
                    >
                      · {creatorDna.brandName}
                    </span>
                  )}
                  {creatorDna.contentOutputLanguage && (
                    <span
                      data-testid="quick-ig-stories-language-badge"
                      className="shrink-0 whitespace-nowrap text-xs text-[#94A3B8]"
                    >
                      · {creatorDna.contentOutputLanguage}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="quick-ig-stories-open-brainstorm"
                onClick={() => {
                  onClose();
                  onOpenInBrainstorm();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#A1A1AA] hover:text-[#38bdf8] hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{tVis('visual:quickIgStories.openInBrainstorm')}</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="quick-ig-stories-close"
                onClick={onClose}
                aria-label={tVis('visual:quickIgStories.closeStoryStudio')}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Centered 2-Tab Mode Toggle */}
          <div className="flex justify-center">
            <div
              role="tablist"
              aria-label={tVis('visual:quickIgStories.storyStudioModes')}
              className="inline-flex items-center gap-1 p-1 rounded-full bg-[#111419]/90 border border-white/[0.08] max-w-full"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'daily'}
                data-testid="quick-ig-stories-tab-daily"
                onClick={() => {
                  if (activeTab !== 'daily') {
                    setActiveTab('daily');
                    setSequence(null);
                    setErrorMessage(null);
                    setCopiedFrameNum(null);
                    setCopiedAll(false);
                    setSavedToNotesFeedback(false);
                    setScheduledTodayFeedback(false);
                  }
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  activeTab === 'daily'
                    ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold shadow-sm'
                    : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.05]'
                }`}
              >{tVis('visual:quickIgStories.dailyStorySparks')}</button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'repurpose'}
                data-testid="quick-ig-stories-tab-repurpose"
                onClick={() => {
                  if (activeTab !== 'repurpose') {
                    setActiveTab('repurpose');
                    setSequence(null);
                    setErrorMessage(null);
                    setCopiedFrameNum(null);
                    setCopiedAll(false);
                    setSavedToNotesFeedback(false);
                    setScheduledTodayFeedback(false);
                  }
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  activeTab === 'repurpose'
                    ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold shadow-sm'
                    : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.05]'
                }`}
              >{tVis('visual:quickIgStories.repurposeToStories')}</button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'daily' ? (
            <div className="space-y-3.5" data-testid="quick-ig-stories-daily-panel">
              {/* Topic / Spark Input */}
              <div>
                <label
                  htmlFor="quick-ig-daily-input"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >{tVis('visual:quickIgStories.storyTopicOrTodayApos')}</label>
                <input
                  id="quick-ig-daily-input"
                  ref={dailyInputRef}
                  data-testid="quick-ig-daily-input"
                  type="text"
                  value={dailyUpdateInput}
                  onChange={(e) => setDailyUpdateInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isGenerating) {
                      e.preventDefault();
                      void runGeneration();
                    }
                  }}
                  placeholder={tVis('visual:quickIgStories.whatAreYouSharingToday')}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#111419]/90 border border-white/[0.09] focus:border-[#38bdf8]/60 text-sm text-[#F8FAFC] placeholder:text-[#64748B] outline-none transition-colors"
                />
              </div>

              {/* Mobile (< 768px) Preserved Compact Angle Picker */}
              <div className="md:hidden space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">{tVis('visual:quickIgStories.pickAStoryAngle')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_IG_STORY_ANGLES.map((angle) => {
                    const active = selectedAngleId === angle.id;
                    return (
                      <button
                        key={angle.id}
                        type="button"
                        data-testid={`quick-ig-angle-${angle.id}`}
                        aria-pressed={active}
                        onClick={() => setSelectedAngleId(angle.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-500/15 border-[#38bdf8]/60 text-[#7dd3fc]'
                            : 'bg-[#111419]/80 border-white/[0.08] text-[#CBD5E1]'
                        }`}
                      >
                        {tVis(`visual:quickIgStories.angles.${angle.id}`)}
                      </button>
                    );
                  })}
                </div>
                {activeAngleMeta.usesSavedCta && savedCtas.length > 0 && (
                  <p className="text-[11px] text-[#38bdf8]/90">{tVis('visual:quickIgStories.pullingFromYourCreatorDna')}{savedCtas[0]}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3.5" data-testid="quick-ig-stories-repurpose-panel">
              <div>
                <label
                  htmlFor="quick-ig-source-select"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >{tVis('visual:quickIgStories.pickContentToRepurpose')}</label>
                <ObsidianSelect
                  id="quick-ig-source-select"
                  data-testid="quick-ig-source-select"
                  ariaLabel={tVis('visual:ariaLabels.pickContentToRepurpose')}
                  value={selectedSource?.id || 'paste'}
                  onChange={(val) => {
                    setSelectedSourceId(val);
                    setErrorMessage(null);
                  }}
                  options={selectOptions}
                  placeholder={tVis('visual:quickIgStories.selectScriptCarouselNoteOr')}
                />
              </div>

              {selectedSource?.kind === 'paste' ? (
                <div>
                  <label
                    htmlFor="quick-ig-paste-input"
                    className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                  >{tVis('visual:quickIgStories.pasteScriptNoteOrRough')}</label>
                  <textarea
                    id="quick-ig-paste-input"
                    ref={pasteTextareaRef}
                    data-testid="quick-ig-paste-input"
                    rows={3}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder={tVis('visual:quickIgStories.pasteAnyScriptExcerptTranscript')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#111419]/90 border border-white/[0.09] focus:border-[#38bdf8]/60 text-sm text-[#F8FAFC] placeholder:text-[#64748B] outline-none resize-y transition-colors"
                  />
                </div>
              ) : selectedSource ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#111419]/70 border border-white/[0.07] text-xs text-[#94A3B8]">
                  <span className="font-medium text-[#22D3EE] mr-2">
                    {selectedSource.groupLabel}
                  </span>
                  <span className="line-clamp-2 text-[#CBD5E1]">
                    {selectedSource.content
                      .split(/\r?\n+/)
                      .map((line) => stripMarkdownPlainText(line))
                      .filter(Boolean)
                      .join(' · ')
                      .slice(0, 220)}
                  </span>
                </div>
              ) : null}

              {/* Mobile (< 768px) Preserved Purpose Selector */}
              <div className="md:hidden">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-2">{tVis('visual:quickIgStories.storyPurpose')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_IG_STORY_PURPOSES.map((purpose) => {
                    const active = selectedPurposeId === purpose.id;
                    return (
                      <button
                        key={purpose.id}
                        type="button"
                        data-testid={`quick-ig-purpose-${purpose.id}`}
                        aria-pressed={active}
                        onClick={() => setSelectedPurposeId(purpose.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-500/15 border-[#38bdf8]/60 text-[#7dd3fc]'
                            : 'bg-[#111419]/80 border-white/[0.08] text-[#CBD5E1]'
                        }`}
                      >
                        {tVis(`visual:quickIgStories.purposes.${purpose.id}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Desktop-Only Story Studio Filter Bar (hidden on < 768px mobile) */}
          <div
            data-testid="story-studio-desktop-filters"
            className="hidden md:block rounded-2xl bg-[#111419]/75 border border-white/[0.08] p-4 space-y-3.5"
          >
            {/* Row 1: Sequence Goal + Frame Count (3 / 5 / 7) */}
            <div className="grid grid-cols-12 gap-3 items-start">
              <div className="col-span-7">
                <label
                  htmlFor="story-studio-goal-select"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >{tVis('visual:quickIgStories.sequenceGoal')}</label>
                <ObsidianSelect
                  id="story-studio-goal-select"
                  data-testid="story-studio-goal-select"
                  ariaLabel={tVis('visual:ariaLabels.sequenceGoal')}
                  value={selectedGoal}
                  onChange={(val) => {
                    const nextGoal = val as StorySequenceGoalId;
                    setSelectedGoal(nextGoal);
                    setSelectedAngleId(mapGoalToLegacyAngleId(nextGoal));
                    if (nextGoal === 'poll_to_dm') setSelectedCtaMode('dm_keyword');
                  }}
                  options={goalSelectOptions}
                />
                <p className="mt-1 text-[11px] text-[#94A3B8] truncate">
                  {activeGoalMeta.description}
                </p>
              </div>

              <div className="col-span-5">
                <div className="text-xs font-medium text-[#CBD5E1] mb-1.5">{tVis('visual:quickIgStories.frames')}</div>
                <div
                  role="group"
                  aria-label={tVis('visual:quickIgStories.storyFrameCount')}
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0B0D10]/90 border border-white/[0.08]"
                >
                  {STORY_FRAME_COUNTS.map((opt) => {
                    const active = frameCount === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`quick-ig-frames-${opt.value}`}
                        aria-pressed={active}
                        onClick={() => setFrameCount(opt.value)}
                        className={`h-8 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                          active
                            ? 'bg-sky-500/20 text-[#7dd3fc] border border-[#38bdf8]/50'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                        }`}
                      >
                        {opt.value}{tVis('visual:quickIgStories.frames')}</button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 2: Visual Mix Segmented Control */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-[#CBD5E1]">{tVis('visual:quickIgStories.visualMix')}</span>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="story-studio-include-stickers"
                    checked={includeStickers}
                    onChange={(e) => setIncludeStickers(e.target.checked)}
                    className="accent-[#38bdf8] rounded cursor-pointer"
                  />
                  <span>{tVis('visual:quickIgStories.nativeIgStickers13')}</span>
                </label>
              </div>
              <div
                role="group"
                aria-label={tVis('visual:quickIgStories.visualMix2')}
                className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0D10]/90 border border-white/[0.08]"
              >
                {STORY_VISUAL_MIXES.map((mix) => {
                  const active = selectedVisualMix === mix.id;
                  return (
                    <button
                      key={mix.id}
                      type="button"
                      data-testid={`story-visual-mix-${mix.id}`}
                      aria-pressed={active}
                      title={mix.description}
                      onClick={() => setSelectedVisualMix(mix.id)}
                      className={`h-8 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                        active
                          ? 'bg-sky-500/20 text-[#7dd3fc] border border-[#38bdf8]/50'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                      }`}
                    >
                      {mix.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 3: Tone + CTA Mode + Optional Niche Pillar Focus (Set 2) */}
            <div
              className={`grid gap-3 ${
                activeProfilePillars.length > 1 ? 'grid-cols-3' : 'grid-cols-2'
              }`}
            >
              <div>
                <label
                  htmlFor="story-studio-tone-select"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >{tVis('visual:quickIgStories.toneAmpPacing')}</label>
                <ObsidianSelect
                  id="story-studio-tone-select"
                  data-testid="story-studio-tone-select"
                  ariaLabel={tVis('visual:ariaLabels.toneAndPacing')}
                  value={selectedTone}
                  onChange={(val) => setSelectedTone(val as StoryTonePacingId)}
                  options={toneSelectOptions}
                />
              </div>

              <div>
                <label
                  htmlFor="story-studio-cta-select"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                >{tVis('visual:quickIgStories.ctaMode')}</label>
                <ObsidianSelect
                  id="story-studio-cta-select"
                  data-testid="story-studio-cta-select"
                  ariaLabel={tVis('visual:ariaLabels.ctaMode')}
                  value={selectedCtaMode}
                  onChange={(val) => setSelectedCtaMode(val as StoryCtaModeId)}
                  options={ctaSelectOptions}
                />
              </div>

              {activeProfilePillars.length > 1 && (
                <div>
                  <label
                    htmlFor="story-studio-pillar-select"
                    className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                  >{tVis('visual:quickIgStories.nichePillar')}</label>
                  <ObsidianSelect
                    id="story-studio-pillar-select"
                    data-testid="story-studio-pillar-select"
                    ariaLabel={tVis('visual:ariaLabels.nichePillar')}
                    value={selectedPillarNiche}
                    onChange={(val) => setSelectedPillarNiche(val)}
                    options={pillarSelectOptions}
                  />
                </div>
              )}
            </div>

            {/* Conditional CTA Keyword or Link Sticker Label input */}
            {needsCtaDetailInput && (
              <div className="pt-0.5">
                <label
                  htmlFor="story-studio-cta-detail"
                  className="block text-xs font-medium text-[#CBD5E1] mb-1"
                >
                  {selectedCtaMode === 'dm_keyword'
                    ? tVis('visual:auto.dmTriggerKeywordOptional')
                    : tVis('visual:auto.linkStickerLabelOptional')}
                </label>
                <input
                  id="story-studio-cta-detail"
                  data-testid="story-studio-cta-detail"
                  type="text"
                  maxLength={80}
                  value={ctaKeywordOrLabel}
                  onChange={(e) => setCtaKeywordOrLabel(e.target.value)}
                  placeholder={
                    selectedCtaMode === 'dm_keyword'
                      ? tVis('visual:auto.eGPlanGuideLight')
                      : tVis('visual:auto.eGGrabTheFree')
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[#0B0D10]/90 border border-white/[0.1] focus:border-[#38bdf8]/60 text-xs text-[#F8FAFC] placeholder:text-[#64748B] outline-none"
                />
                {savedCtas.length > 0 && (
                  <p className="mt-1 text-[11px] text-[#94A3B8] truncate">{tVis('visual:quickIgStories.savedCreatorDnaCta')}{savedCtas[0]}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Primary Action Row (Mobile frame toggle + Generate button) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {/* Mobile-only 3/5 frame toggle (preserves < 768px layout) */}
            <div
              role="group"
              aria-label={tVis('visual:quickIgStories.mobileStoryFrameCount')}
              className="md:hidden inline-flex items-center gap-1 p-1 rounded-xl bg-[#111419]/90 border border-white/[0.08]"
            >
              {([3, 5] as const).map((count) => {
                const active = frameCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFrameCount(count)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 text-[#7dd3fc] border border-[#38bdf8]/50'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                    }`}
                  >
                    {count}{tVis('visual:quickIgStories.frames')}</button>
                );
              })}
            </div>

            <div className="hidden md:block text-xs text-[#94A3B8]">{tVis('visual:quickIgStories.poweredByCreatorBrainGear')}</div>

            <button
              type="button"
              data-testid={
                activeTab === 'daily' ? 'quick-ig-generate-btn' : 'quick-ig-repurpose-btn'
              }
              disabled={isGenerating}
              onClick={() => void runGeneration()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {isGenerating
                  ? activeTab === 'daily'
                    ? tVis('visual:auto.buildingStoryArc')
                    : tVis('visual:auto.repurposingToStories')
                  : activeTab === 'daily'
                    ? tVis('visual:auto.generateFrameStoryArc', { v1: frameCount })
                    : tVis('visual:auto.repurposeIntoFrames', { v1: frameCount })}
              </span>
            </button>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          {/* Saved Story Drafts */}
          {savedStories.length > 0 && (
            <div
              className="pt-2 border-t border-white/[0.08] space-y-2"
              data-testid="quick-ig-saved-stories-bar"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#94A3B8]">{tVis('visual:quickIgStories.savedStoryDrafts')}{savedStories.length})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {savedStories.slice(0, 8).map((item) => {
                  const isActive = sequence?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        hydrateSavedStory(item);
                        setErrorMessage(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer max-w-[240px] truncate ${
                        isActive
                          ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200'
                          : 'bg-[#111419]/80 border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {item.title} ({item.frames.length}f)
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Structured Frame-by-Frame Story Output */}
          {sequence && (
            <div
              className="pt-3 border-t border-white/[0.08] space-y-3"
              data-testid="quick-ig-stories-results"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-sm font-semibold text-[#F8FAFC] truncate">
                    {sequence.title}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
                    <span>{sequence.vibe}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{sequence.frames.length}{' '}{tVis('visual:quickIgStories.frames2')}</span>
                    {sequence.pillarNiche && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#7dd3fc]">{sequence.pillarNiche}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {sequence.postingCadenceNote && (
                <div
                  data-testid="story-posting-cadence-note"
                  className="rounded-xl bg-[#111419]/70 border border-white/[0.08] px-3.5 py-2 text-xs text-[#CBD5E1]"
                >
                  <span className="font-medium text-[#94A3B8] mr-1.5">{tVis('visual:quickIgStories.postingCadence')}</span>
                  <span>{sequence.postingCadenceNote}</span>
                </div>
              )}

              <ol className="space-y-3">
                {sequence.frames.map((frame, index) => (
                  <StoryStudioFrameCard
                    key={`${sequence.id}-${frame.frameNumber}-${index}`}
                    frame={frame}
                    frameIndex={index}
                    totalFrames={sequence.frames.length}
                    isCopied={copiedFrameNum === frame.frameNumber}
                    isRegenerating={regeneratingFrameIndex === index}
                    onCopy={() => handleCopyFrame(index)}
                    onUpdateFrame={(patch) => handleUpdateSingleFrame(index, patch)}
                    onRegenerateFrame={(instruction) =>
                      handleRegenerateSingleFrame(index, instruction)
                    }
                  />
                ))}
              </ol>
            </div>
          )}
        </div>

        {/* Bottom Action Row */}
        {sequence && (
          <div className="shrink-0 px-5 py-3.5 border-t border-white/[0.08] bg-[#0B0D10]/85 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="quick-ig-copy-all"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors whitespace-nowrap"
              >
                {copiedAll ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{tVis('visual:quickIgStories.copiedAllFrames')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{tVis('visual:quickIgStories.copyAllFrames')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="quick-ig-save-notes"
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors whitespace-nowrap"
              >
                {savedToNotesFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{tVis('visual:quickIgStories.savedToNotes')}</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#22D3EE]" />
                    <span>{tVis('visual:quickIgStories.saveToNotes')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="quick-ig-schedule-today"
                onClick={handleScheduleTodayClick}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors whitespace-nowrap"
              >
                {scheduledTodayFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{tVis('visual:quickIgStories.scheduledToday')}</span>
                  </>
                ) : (
                  <>
                    <CalendarPlus className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>{tVis('visual:quickIgStories.scheduleToday')}</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              data-testid="quick-ig-regenerate"
              disabled={isGenerating || regeneratingFrameIndex !== null}
              onClick={() => void runGeneration(Date.now())}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-[#38bdf8]/40 text-xs font-semibold text-[#7dd3fc] cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{tVis('visual:quickIgStories.regenerateAll')}</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
