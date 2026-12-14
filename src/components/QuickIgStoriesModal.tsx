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
  buildQuickStoryCalendarTaskPayload,
  buildQuickStoryNotePayload,
  buildQuickStorySources,
  buildQuickStoryToolkitRequest,
  formatAllQuickStoryFramesClipboard,
  formatSingleQuickStoryFrameClipboard,
  normalizeQuickStorySequence,
  QUICK_IG_STORY_ANGLES,
  QUICK_IG_STORY_PURPOSES,
  resolveDefaultQuickStorySourceId,
  type NormalizedQuickStorySequence,
  type QuickIgStoryFrameCount,
  type QuickIgStoryTab,
  type QuickStoryDmInboxInput,
} from '../utils/quickIgStoriesUtils';
import type { PersistedQuickStorySequence } from '../utils/agentWorkspaceSnapshot';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';

export interface QuickIgStoriesModalProps {
  open: boolean;
  onClose: () => void;
  onOpenInBrainstorm: () => void;
  creatorDna: CreatorNervousSystemContext;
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

export const QuickIgStoriesModal: React.FC<QuickIgStoriesModalProps> = ({
  open,
  onClose,
  onOpenInBrainstorm,
  creatorDna,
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
  const [activeTab, setActiveTab] = useState<QuickIgStoryTab>('daily');
  const [frameCount, setFrameCount] = useState<QuickIgStoryFrameCount>(3);
  const [selectedAngleId, setSelectedAngleId] = useState<string>(QUICK_IG_STORY_ANGLES[0].id);
  const [dailyUpdateInput, setDailyUpdateInput] = useState('');
  const [selectedPurposeId, setSelectedPurposeId] = useState<string>(
    QUICK_IG_STORY_PURPOSES[0].id
  );
  const [dmInboxItems, setDmInboxItems] = useState<QuickStoryDmInboxInput[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [pastedText, setPastedText] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sequence, setSequence] = useState<NormalizedQuickStorySequence | null>(null);

  const [copiedFrameNum, setCopiedFrameNum] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [savedToNotesFeedback, setSavedToNotesFeedback] = useState(false);
  const [scheduledTodayFeedback, setScheduledTodayFeedback] = useState(false);

  const dailyInputRef = useRef<HTMLInputElement | null>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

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
      subtitle: src.kind === 'paste' ? src.subtitle : src.subtitle,
    }));
  }, [sources]);

  const selectedSource = useMemo(
    () => sources.find((s) => s.id === selectedSourceId) || sources[0] || null,
    [sources, selectedSourceId]
  );

  // Lazy-load ready DM Inbox Reels whenever the modal opens so Mode 2 can repurpose them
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
        // Non-fatal: Scripts, Carousels, Notes, and Paste Text remain available
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, userId]);

  // Reset contextual source pick when opened
  useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setCopiedFrameNum(null);
    setCopiedAll(false);
    setSavedToNotesFeedback(false);
    setScheduledTodayFeedback(false);

    const defaultId = resolveDefaultQuickStorySourceId({
      sources,
      activeSection,
      studioSubTab,
      studioScriptsMode,
      activeScriptId,
      activeCarouselDeckId,
    });
    setSelectedSourceId(defaultId);

    if (savedStories.length > 0) {
      const targetSaved = initialSelectedStoryId
        ? savedStories.find((s) => s.id === initialSelectedStoryId) || savedStories[0]
        : null;
      if (targetSaved) {
        setSequence({
          id: targetSaved.id,
          title: targetSaved.title,
          vibe: targetSaved.vibe || 'Saved Story Sequence',
          frames: targetSaved.frames,
        });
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
      setSavedToNotesFeedback(false);
      setScheduledTodayFeedback(false);

      try {
        const body = buildQuickStoryToolkitRequest({
          tab: activeTab,
          frameCount,
          angleId: selectedAngleId,
          dailyUpdateInput,
          purposeId: selectedPurposeId,
          selectedSource,
          pastedText,
          creatorDna,
          styleDNA: activeStyle || undefined,
          ecoMode: ultraEcoMode,
          variationNonce,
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
          error?: string;
        } | null;

        if (!res.ok || !data) {
          throw new Error(data?.error || 'Could not generate Instagram Stories right now.');
        }

        const normalized = normalizeQuickStorySequence(data.sequences, frameCount);
        if (!normalized) {
          throw new Error('No Story frames were returned. Try adjusting your angle and regenerate.');
        }
        setSequence(normalized);
        onSaveGeneratedStory?.({
          id: normalized.id,
          title: normalized.title,
          vibe: normalized.vibe,
          frames: normalized.frames,
          createdAt: new Date().toISOString(),
          source: 'quick-ig-stories',
        });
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
      selectedAngleId,
      dailyUpdateInput,
      selectedPurposeId,
      selectedSource,
      pastedText,
      creatorDna,
      activeStyle,
      ultraEcoMode,
    ]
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
    const angleLabel =
      QUICK_IG_STORY_ANGLES.find((a) => a.id === selectedAngleId)?.label || 'Daily Story';
    const purposeLabel =
      QUICK_IG_STORY_PURPOSES.find((p) => p.id === selectedPurposeId)?.label || 'Repurposed Story';
    const sourceLabel =
      activeTab === 'daily'
        ? `Daily Story Sparks · ${angleLabel}`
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
        className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-3xl bg-[#0D1016]/94 backdrop-blur-2xl border border-white/[0.09] shadow-[0_24px_72px_rgba(0,0,0,0.75)] text-[#F8FAFC]"
      >
        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-white/[0.08] flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="quick-ig-stories-title"
                    className="text-base font-semibold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
                  >
                    Quick IG Stories
                  </h2>
                  {creatorDna.brandName && (
                    <span
                      title={creatorDna.brandName}
                      className="text-[11px] font-mono text-[#94A3B8] truncate max-w-[170px]"
                    >
                      {creatorDna.brandName}
                    </span>
                  )}
                  {creatorDna.contentOutputLanguage && (
                    <span
                      data-testid="quick-ig-stories-language-badge"
                      className="shrink-0 whitespace-nowrap min-w-fit px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[11px] font-mono text-[#E2E8F0]"
                    >
                      {creatorDna.contentOutputLanguage}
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#A1A1AA] hover:text-[#F59E0B] hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open in Brainstorm</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="quick-ig-stories-close"
                onClick={onClose}
                aria-label="Close Quick IG Stories"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Centered 2-Tab Pill Toggle */}
          <div className="flex justify-center">
            <div
              role="tablist"
              aria-label="Quick IG Stories modes"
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
                    ? 'bg-[#F59E0B] text-[#0B0D10] font-semibold shadow-sm'
                    : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.05]'
                }`}
              >
                Daily Story Sparks
              </button>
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
                    ? 'bg-[#F59E0B] text-[#0B0D10] font-semibold shadow-sm'
                    : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.05]'
                }`}
              >
                Repurpose to Stories
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'daily' ? (
            <div className="space-y-3.5" data-testid="quick-ig-stories-daily-panel">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-2">
                  Pick a Story Angle
                </div>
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
                            ? 'bg-amber-500/15 border-[#F59E0B]/60 text-[#FDE68A] shadow-[0_0_14px_rgba(245,158,11,0.16)]'
                            : 'bg-[#111419]/80 border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {angle.label}
                      </button>
                    );
                  })}
                </div>
                {activeAngleMeta.usesSavedCta && savedCtas.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-[#F59E0B]/90">
                    Pulling from your Creator DNA CTA: {savedCtas[0]}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="quick-ig-daily-input"
                  className="block text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1.5"
                >
                  Today&apos;s Spark (Optional)
                </label>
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
                  placeholder="What's happening today? (optional — leave blank for instant ideas)"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#111419]/90 border border-white/[0.09] focus:border-[#F59E0B]/60 text-sm text-[#F8FAFC] placeholder:text-[#64748B] outline-none transition-colors"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div
                  role="group"
                  aria-label="Story frame count"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#111419]/90 border border-white/[0.08]"
                >
                  {([3, 5] as const).map((count) => {
                    const active = frameCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        data-testid={`quick-ig-frames-${count}`}
                        aria-pressed={active}
                        onClick={() => setFrameCount(count)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-500/20 text-[#FDE68A] border border-[#F59E0B]/50'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                        }`}
                      >
                        {count} Frames
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="quick-ig-generate-btn"
                  disabled={isGenerating}
                  onClick={() => void runGeneration()}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold shadow-[0_8px_24px_rgba(245,158,11,0.25)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isGenerating ? 'Generating Story Frames...' : 'Generate Story Sequence'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5" data-testid="quick-ig-stories-repurpose-panel">
              <div>
                <label
                  htmlFor="quick-ig-source-select"
                  className="block text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1.5"
                >
                  Pick Content to Repurpose
                </label>
                <ObsidianSelect
                  id="quick-ig-source-select"
                  data-testid="quick-ig-source-select"
                  ariaLabel="Pick Content to Repurpose"
                  value={selectedSource?.id || 'paste'}
                  onChange={(val) => {
                    setSelectedSourceId(val);
                    setErrorMessage(null);
                  }}
                  options={selectOptions}
                  placeholder="Select script, carousel, note, or paste text..."
                />
              </div>

              {selectedSource?.kind === 'paste' ? (
                <div>
                  <label
                    htmlFor="quick-ig-paste-input"
                    className="block text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1.5"
                  >
                    Paste Script, Note, or Rough Draft
                  </label>
                  <textarea
                    id="quick-ig-paste-input"
                    ref={pasteTextareaRef}
                    data-testid="quick-ig-paste-input"
                    rows={3}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Paste any script excerpt, transcript, or raw idea to turn into tap-through Stories..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#111419]/90 border border-white/[0.09] focus:border-[#F59E0B]/60 text-sm text-[#F8FAFC] placeholder:text-[#64748B] outline-none resize-y transition-colors"
                  />
                </div>
              ) : selectedSource ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#111419]/70 border border-white/[0.07] text-xs text-[#94A3B8]">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#22D3EE] mr-2">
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

              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8] mb-2">
                  Story Purpose
                </div>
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
                            ? 'bg-amber-500/15 border-[#F59E0B]/60 text-[#FDE68A] shadow-[0_0_14px_rgba(245,158,11,0.16)]'
                            : 'bg-[#111419]/80 border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {purpose.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div
                  role="group"
                  aria-label="Story frame count"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#111419]/90 border border-white/[0.08]"
                >
                  {([3, 5] as const).map((count) => {
                    const active = frameCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        data-testid={`quick-ig-frames-${count}`}
                        aria-pressed={active}
                        onClick={() => setFrameCount(count)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-500/20 text-[#FDE68A] border border-[#F59E0B]/50'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC] border border-transparent'
                        }`}
                      >
                        {count} Frames
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="quick-ig-repurpose-btn"
                  disabled={isGenerating}
                  onClick={() => void runGeneration()}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold shadow-[0_8px_24px_rgba(245,158,11,0.25)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isGenerating ? 'Repurposing to Stories...' : 'Repurpose Into Stories'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          )}

          {savedStories.length > 0 && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2" data-testid="quick-ig-saved-stories-bar">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  Saved Story Drafts ({savedStories.length})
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
                        setSequence({
                          id: item.id,
                          title: item.title,
                          vibe: item.vibe || 'Saved Story Sequence',
                          frames: item.frames,
                        });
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
            <div className="pt-2 border-t border-white/[0.08] space-y-3" data-testid="quick-ig-stories-results">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[#F8FAFC] truncate">
                    {sequence.title}
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#111419] border border-white/[0.08] font-mono text-[11px] text-[#22D3EE]">
                  {sequence.vibe}
                </span>
              </div>

              <ol className="space-y-2.5">
                {sequence.frames.map((frame, index) => {
                  const frameNumStr = String(frame.frameNumber).padStart(2, '0');
                  const isCopied = copiedFrameNum === frame.frameNumber;
                  return (
                    <li
                      key={`${sequence.id}-${frame.frameNumber}-${index}`}
                      data-testid={`quick-ig-frame-${frame.frameNumber}`}
                      className="rounded-2xl bg-[#111419]/85 border border-white/[0.08] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-[#F59E0B] tabular-nums">
                            Frame {frameNumStr}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-[11px] font-medium text-[#FDE68A] truncate">
                            {frame.frameRole}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyFrame(index)}
                          aria-label={`Copy Frame ${frameNumStr}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-[#CBD5E1] cursor-pointer transition-colors shrink-0"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      {frame.visualCue && (
                        <div className="text-xs text-[#94A3B8]">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#64748B] mr-1.5">
                            Shot Cue:
                          </span>
                          <span>{frame.visualCue}</span>
                        </div>
                      )}

                      <p className="text-sm text-[#F8FAFC] leading-relaxed font-medium">
                        {frame.onScreenText}
                      </p>

                      {frame.interactiveSticker && (
                        <div className="pt-1 flex items-center gap-1.5 text-xs font-mono text-[#22D3EE]">
                          <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25">
                            Sticker: {frame.interactiveSticker}
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>

        {/* Bottom Action Row */}
        {sequence && (
          <div className="shrink-0 px-5 py-3.5 border-t border-white/[0.08] bg-[#0B0D10]/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="quick-ig-copy-all"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
              >
                {copiedAll ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied All Frames</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#F59E0B]" />
                    <span>Copy All Frames</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="quick-ig-save-notes"
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
              >
                {savedToNotesFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Saved to Notes</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#22D3EE]" />
                    <span>Save to Notes</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="quick-ig-schedule-today"
                onClick={handleScheduleTodayClick}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#111419] hover:bg-[#191E26] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
              >
                {scheduledTodayFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Scheduled Today</span>
                  </>
                ) : (
                  <>
                    <CalendarPlus className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>Schedule Today</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              data-testid="quick-ig-regenerate"
              disabled={isGenerating}
              onClick={() => void runGeneration(Date.now())}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-[#F59E0B]/40 text-xs font-semibold text-[#FDE68A] cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>Regenerate</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
