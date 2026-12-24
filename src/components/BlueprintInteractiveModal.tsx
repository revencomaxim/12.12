import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Layers,
  ListChecks,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Video,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { MobileSheet } from './layout/MobileSheet';
import { OverlayPortal } from './OverlayPortal';
import { LAYER_CLASS } from '../utils/layerScale';
import type {
  BlueprintBeatRoleColor,
  ProvenScriptBlueprint,
} from '../data/provenScriptBlueprints';
import type {
  BlueprintDnaPreviewResponse,
  BlueprintReferenceClipExample,
} from '../types/scriptBrief';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface BlueprintInteractiveModalProps {
  blueprint: ProvenScriptBlueprint | null;
  profileId?: string;
  creatorDna?: Record<string, unknown> | null;
  onClose: () => void;
  onAdaptBlueprint: (
    blueprint: ProvenScriptBlueprint,
    dnaPreview: BlueprintDnaPreviewResponse | null
  ) => void;
}

const BEAT_COLOR_CLASSES: Record<
  BlueprintBeatRoleColor,
  { segment: string; segmentActive: string; text: string; ring: string }
> = {
  amber: {
    segment: 'bg-[#38bdf8]/45 hover:bg-[#38bdf8]/70 text-[#7dd3fc]',
    segmentActive: 'bg-[#38bdf8] text-[#0B0E11] font-semibold',
    text: 'text-[#38bdf8]',
    ring: 'border-[#38bdf8]/60',
  },
  sky: {
    segment: 'bg-[#38BDF8]/35 hover:bg-[#38BDF8]/60 text-[#E0F2FE]',
    segmentActive: 'bg-[#38BDF8] text-[#0B0E11] font-semibold',
    text: 'text-[#38BDF8]',
    ring: 'border-[#38BDF8]/60',
  },
  emerald: {
    segment: 'bg-[#34D399]/35 hover:bg-[#34D399]/60 text-[#D1FAE5]',
    segmentActive: 'bg-[#34D399] text-[#0B0E11] font-semibold',
    text: 'text-[#34D399]',
    ring: 'border-[#34D399]/60',
  },
  rose: {
    segment: 'bg-[#FB7185]/35 hover:bg-[#FB7185]/60 text-[#FFE4E6]',
    segmentActive: 'bg-[#FB7185] text-[#0B0E11] font-semibold',
    text: 'text-[#FB7185]',
    ring: 'border-[#FB7185]/60',
  },
  violet: {
    segment: 'bg-[#A78BFA]/35 hover:bg-[#A78BFA]/60 text-[#EDE9FE]',
    segmentActive: 'bg-[#A78BFA] text-[#0B0E11] font-semibold',
    text: 'text-[#A78BFA]',
    ring: 'border-[#A78BFA]/60',
  },
};

function formatCompactViews(views: number): string {
  if (!views || !Number.isFinite(views)) return '';
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M views`;
  if (views >= 1_000) return `${Math.round(views / 1_000)}K views`;
  return `${views} views`;
}

export const BlueprintInteractiveModal: React.FC<BlueprintInteractiveModalProps> = ({
  blueprint,
  profileId = 'default',
  creatorDna,
  onClose,
  onAdaptBlueprint,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobileViewport(event.matches);
    setIsMobileViewport(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);
  const [selectedBeatIdx, setSelectedBeatIdx] = useState(0);
  const [inspectorMode, setInspectorMode] = useState<'scrubber' | 'overview'>('scrubber');
  const [previewMode, setPreviewMode] = useState<'original' | 'dna'>('original');
  const [dnaPreview, setDnaPreview] = useState<BlueprintDnaPreviewResponse | null>(null);
  const [isLoadingDnaPreview, setIsLoadingDnaPreview] = useState(false);
  const [dnaPreviewError, setDnaPreviewError] = useState<string | null>(null);

  const [exampleClips, setExampleClips] = useState<BlueprintReferenceClipExample[]>([]);
  const [isLoadingClips, setIsLoadingClips] = useState(false);
  const [activeClipShortcode, setActiveClipShortcode] = useState<string | null>(null);

  const dnaAbortRef = useRef<AbortController | null>(null);
  const clipsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!blueprint) return;
    setSelectedBeatIdx(0);
    setInspectorMode('scrubber');
    setPreviewMode('original');
    setDnaPreview(null);
    setDnaPreviewError(null);
    setIsLoadingDnaPreview(false);
    setExampleClips([]);
    setActiveClipShortcode(null);

    clipsAbortRef.current?.abort();
    const clipsAbort = new AbortController();
    clipsAbortRef.current = clipsAbort;
    setIsLoadingClips(true);

    const niche =
      typeof creatorDna?.primaryNiche === 'string' ? creatorDna.primaryNiche.trim() : '';
    const qs = new URLSearchParams({
      blueprintId: blueprint.id,
      ...(niche ? { niche } : {}),
    });

    void aiFetch(`/api/reels/blueprint-example?${qs.toString()}`, {
      method: 'GET',
      signal: clipsAbort.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          clips?: BlueprintReferenceClipExample[];
        } | null;
        if (!clipsAbort.signal.aborted && Array.isArray(data?.clips)) {
          setExampleClips(data.clips.slice(0, 2));
        }
      })
      .catch(() => {
        // Silent graceful fallback to Pacing Reference Guide
      })
      .finally(() => {
        if (!clipsAbort.signal.aborted) {
          setIsLoadingClips(false);
        }
      });

    return () => {
      dnaAbortRef.current?.abort();
      clipsAbort.abort();
    };
  }, [blueprint?.id]);

  // Desktop Keyboard Arrow Navigation (Left / Right) & Escape
  useEffect(() => {
    if (!blueprint) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSelectedBeatIdx((prev) => Math.min(blueprint.beats.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSelectedBeatIdx((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [blueprint, onClose]);

  const activeBeat = useMemo(() => {
    if (!blueprint) return null;
    return blueprint.beats[selectedBeatIdx] || blueprint.beats[0] || null;
  }, [blueprint, selectedBeatIdx]);

  const handleToggleDnaPreview = async (nextMode: 'original' | 'dna') => {
    if (!blueprint) return;
    if (nextMode === 'original') {
      setPreviewMode('original');
      return;
    }
    setPreviewMode('dna');
    if (dnaPreview && dnaPreview.blueprintId === blueprint.id) {
      return;
    }
    if (isLoadingDnaPreview) return;

    dnaAbortRef.current?.abort();
    const controller = new AbortController();
    dnaAbortRef.current = controller;
    setIsLoadingDnaPreview(true);
    setDnaPreviewError(null);

    try {
      const res = await aiFetch('/api/scripts/blueprint-dna-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          blueprintId: blueprint.id,
          profileId: profileId || 'default',
          ...(creatorDna && Object.keys(creatorDna).length > 0 ? { creatorDna } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as BlueprintDnaPreviewResponse | null;
      if (!controller.signal.aborted && res.ok && data?.ok && Array.isArray(data.adaptedBeats)) {
        setDnaPreview(data);
      } else if (!controller.signal.aborted) {
        setDnaPreviewError('Could not load DNA preview right now—showing structural example.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setDnaPreviewError('Could not load DNA preview right now—showing structural example.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingDnaPreview(false);
      }
    }
  };

  if (!blueprint || !activeBeat) return null;

  const activeDnaBeat =
    previewMode === 'dna' && dnaPreview
      ? dnaPreview.adaptedBeats.find((b) => b.index === activeBeat.index) ||
        dnaPreview.adaptedBeats[selectedBeatIdx] ||
        null
      : null;

  const displayedSpoken = activeDnaBeat?.spokenLine || activeBeat.spokenExample;
  const displayedVisual = activeDnaBeat?.visualShot || activeBeat.visualShot;
  const beatPalette = BEAT_COLOR_CLASSES[activeBeat.roleColor] || BEAT_COLOR_CLASSES.amber;

  const modalBody = (
    <div
      data-testid="blueprint-interactive-content"
      className="flex flex-col min-w-0 max-w-full space-y-4"
    >
      {/* Top Toolbar: Scrubber vs Full Overview + Original vs My DNA Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-white/[0.08]">
        {/* View Mode Switch */}
        <div
          role="group"
          aria-label={t('visual:blueprintModal.blueprintViewLayout')}
          className="inline-flex rounded-lg bg-[#0B0E11] border border-white/[0.08] p-1 gap-1 self-start w-full sm:w-auto"
        >
          <button
            type="button"
            data-testid="blueprint-mode-scrubber"
            aria-pressed={inspectorMode === 'scrubber'}
            onClick={() => setInspectorMode('scrubber')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              inspectorMode === 'scrubber'
                ? 'bg-[#1C2430] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('visual:blueprintModal.scrubber')}</span>
          </button>
          <button
            type="button"
            data-testid="blueprint-mode-overview"
            aria-pressed={inspectorMode === 'overview'}
            onClick={() => setInspectorMode('overview')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              inspectorMode === 'overview'
                ? 'bg-[#1C2430] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('visual:blueprintModal.fullOverview')}</span>
          </button>
        </div>

        {/* Live Example vs My DNA Toggle */}
        <div
          role="group"
          aria-label={t('visual:blueprintModal.scriptPreviewSource')}
          className="inline-flex rounded-lg bg-[#0B0E11] border border-white/[0.08] p-1 gap-1 w-full sm:w-auto"
        >
          <button
            type="button"
            data-testid="blueprint-preview-original-btn"
            aria-pressed={previewMode === 'original'}
            onClick={() => void handleToggleDnaPreview('original')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              previewMode === 'original'
                ? 'bg-[#1C2430] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <span>{t('visual:blueprintModal.originalExample')}</span>
          </button>
          <button
            type="button"
            data-testid="blueprint-preview-dna-btn"
            aria-pressed={previewMode === 'dna'}
            onClick={() => void handleToggleDnaPreview('dna')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              previewMode === 'dna'
                ? 'bg-[#38bdf8] text-[#0B0E11]'
                : 'text-[#7dd3fc] hover:bg-[#191a1f]'
            }`}
          >
            {isLoadingDnaPreview ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{dnaPreview ? t('visual:auto.yourDnaPreview') : t('visual:auto.previewInMyDna')}</span>
          </button>
        </div>
      </div>

      {/* DNA Adaptation Callout Banner (when My DNA Preview active) */}
      {previewMode === 'dna' && (isLoadingDnaPreview || dnaPreview || dnaPreviewError) && (
        <div
          data-testid="blueprint-dna-preview-banner"
          className="rounded-xl bg-[#191a1f] border border-[#38bdf8]/35 px-3.5 py-2.5 text-xs space-y-1"
        >
          {isLoadingDnaPreview ? (
            <div className="flex items-center gap-2 text-[#7dd3fc]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8]" aria-hidden="true" />
              <span>{t('visual:blueprintModal.translatingBeatsIntoYourCreator')}</span>
            </div>
          ) : dnaPreview ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#7dd3fc]">{t('visual:blueprintModal.dnaTopicConcept')}{dnaPreview.topicExample}
                </span>
                {dnaPreview.cached && (
                  <span className="font-mono text-[10px] text-[#94A3B8]">{t('visual:blueprintModal.instantDnaCache')}</span>
                )}
              </div>
              <p className="text-[#CBD5E1] leading-snug">{dnaPreview.whyItFitsYourDna}</p>
            </>
          ) : dnaPreviewError ? (
            <p className="text-[#FCA5A5]">{dnaPreviewError}</p>
          ) : null}
        </div>
      )}

      {/* Interactive Proportional Beat Timeline Scrubber */}
      <div className="rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">{t('visual:blueprintModal.proportionalTimelineScrubber')}{blueprint.idealLengthLabel}{t('visual:blueprintModal.target')}</div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="blueprint-beat-prev-btn"
              disabled={selectedBeatIdx <= 0}
              onClick={() => setSelectedBeatIdx((prev) => Math.max(0, prev - 1))}
              aria-label={t('visual:blueprintModal.previousBeat')}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[30px] md:min-w-[30px] rounded-md bg-[#141A22] border border-white/[0.08] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="font-mono text-xs tabular-nums text-[#E2E8F0] px-1">
              {selectedBeatIdx + 1} / {blueprint.beats.length}
            </span>
            <button
              type="button"
              data-testid="blueprint-beat-next-btn"
              disabled={selectedBeatIdx >= blueprint.beats.length - 1}
              onClick={() =>
                setSelectedBeatIdx((prev) => Math.min(blueprint.beats.length - 1, prev + 1))
              }
              aria-label={t('visual:blueprintModal.nextBeat')}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[30px] md:min-w-[30px] rounded-md bg-[#141A22] border border-white/[0.08] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Clickable / Tappable Proportional Nodes */}
        <div
          className="flex items-stretch gap-1.5 w-full"
          role="tablist"
          aria-label={t('visual:blueprintModal.blueprintBeatTimelineNodes')}
        >
          {blueprint.beats.map((beat, idx) => {
            const palette = BEAT_COLOR_CLASSES[beat.roleColor] || BEAT_COLOR_CLASSES.amber;
            const isSelected = idx === selectedBeatIdx;
            return (
              <button
                key={beat.index}
                type="button"
                role="tab"
                data-testid={`blueprint-scrubber-node-${beat.index}`}
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedBeatIdx(idx);
                  if (inspectorMode === 'overview') {
                    setInspectorMode('scrubber');
                  }
                }}
                style={{ width: `${beat.durationPct}%` }}
                className={`min-h-[44px] rounded-lg px-2 py-1.5 text-left transition-all cursor-pointer flex flex-col justify-between overflow-hidden ${
                  isSelected ? `${palette.segmentActive} ring-2 ring-white/80` : palette.segment
                }`}
              >
                <span className="font-mono text-[10px] leading-none truncate">
                  B{beat.index} · {beat.timeRange}
                </span>
                <span className="text-[11px] font-medium leading-tight truncate hidden sm:block">
                  {beat.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Inspector Body: Scrubber vs Full Overview */}
      {inspectorMode === 'scrubber' ? (
        <div data-testid="blueprint-scrubber-detail" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`font-mono text-xs font-semibold ${beatPalette.text}`}>{t('visual:blueprintModal.beat')}{activeBeat.index}{' '}{t('visual:blueprintModal.of')}{' '}{blueprint.beats.length}
              </span>
              <span className="text-[#64748B]" aria-hidden="true">
                ·
              </span>
              <h4 className="font-display text-base sm:text-lg font-bold text-[#F8FAFC] truncate">
                {activeBeat.label}
              </h4>
            </div>
            <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
              {activeBeat.timeRange} ({activeBeat.durationPct}{t('visual:blueprintModal.runtime')}</span>
          </div>

          {/* 4 Focused Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* 1. Spoken Script Line */}
            <div
              data-testid="blueprint-card-spoken"
              className={`rounded-xl bg-[#10141A] border ${beatPalette.ring} p-3.5 space-y-1.5`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
                  {previewMode === 'dna' && activeDnaBeat
                    ? t('visual:auto.spokenScriptYourDna')
                    : t('visual:auto.spokenScriptLine')}
                </span>
              </div>
              <p className="text-sm text-[#F8FAFC] leading-relaxed font-medium">{t('visual:blueprintModal.ldquo')}{displayedSpoken}{t('visual:blueprintModal.rdquo')}</p>
            </div>

            {/* 2. Visual / Camera Direction */}
            <div
              data-testid="blueprint-card-visual"
              className="rounded-xl bg-[#10141A] border border-white/[0.08] p-3.5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#38BDF8]">
                <Video className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('visual:blueprintModal.visualCameraDirection')}</span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#CBD5E1] leading-relaxed">
                {displayedVisual}
              </p>
            </div>

            {/* 3. SFX / Cut Cue */}
            <div
              data-testid="blueprint-card-sfx"
              className="rounded-xl bg-[#10141A] border border-white/[0.08] p-3.5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#A78BFA]">
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('visual:blueprintModal.sfxCutCue')}</span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#CBD5E1] leading-relaxed">
                {activeBeat.sfxCutCue}
              </p>
            </div>

            {/* 4. Why Viewers Don't Swipe */}
            <div
              data-testid="blueprint-card-psychology"
              className="rounded-xl bg-[#10141A] border border-white/[0.08] p-3.5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#34D399]">
                <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('visual:blueprintModal.whyViewersDonAposT')}</span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#CBD5E1] leading-relaxed">
                {activeBeat.retentionPsychology}
              </p>
            </div>
          </div>
        </div>
      ) : (
        /* Full Overview Sequential Arc */
        <div data-testid="blueprint-full-overview-list" className="space-y-2.5">
          {blueprint.beats.map((beat, idx) => {
            const palette = BEAT_COLOR_CLASSES[beat.roleColor] || BEAT_COLOR_CLASSES.amber;
            const adapted =
              previewMode === 'dna' && dnaPreview
                ? dnaPreview.adaptedBeats.find((b) => b.index === beat.index) ||
                  dnaPreview.adaptedBeats[idx]
                : null;
            return (
              <div
                key={beat.index}
                className="rounded-xl bg-[#10141A] border border-white/[0.08] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBeatIdx(idx);
                      setInspectorMode('scrubber');
                    }}
                    className="inline-flex items-center gap-2 text-left cursor-pointer hover:underline"
                  >
                    <span className={`font-mono text-xs font-semibold ${palette.text}`}>{t('visual:blueprintModal.beat')}{beat.index} · {beat.timeRange}
                    </span>
                    <span className="text-sm font-bold text-[#F8FAFC]">{beat.label}</span>
                  </button>
                  <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    {beat.durationPct}%
                  </span>
                </div>
                <p className="text-xs sm:text-[13px] text-[#F1F5F9] leading-relaxed">{t('visual:blueprintModal.ldquo')}{adapted?.spokenLine || beat.spokenExample}{t('visual:blueprintModal.rdquo')}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px] text-[#94A3B8]">
                  <div>
                    <span className="text-[#38BDF8] font-medium">{t('visual:blueprintModal.shot')}{' '}</span>
                    {adapted?.visualShot || beat.visualShot}
                  </div>
                  <div>
                    <span className="text-[#34D399] font-medium">{t('visual:blueprintModal.whyItHolds')}{' '}</span>
                    {beat.retentionPsychology}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Watch Real Reference Clip Strip (or graceful Pacing Reference Guide) */}
      <div
        data-testid="blueprint-reference-clip-section"
        className="rounded-xl bg-[#0B0E11] border border-white/[0.08] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
            <Film className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>{t('visual:blueprintModal.watchRealReferenceClip')}</span>
          </div>
          <span className="text-[11px] font-mono text-[#64748B]">
            {isLoadingClips
              ? t('visual:auto.checkingSafePool')
              : exampleClips.length > 0
                ? t('visual:auto.verifiedExample', { v1: exampleClips.length, v2: exampleClips.length > 1 ? 's' : '' })
                : t('visual:auto.pacingReferenceGuide')}
          </span>
        </div>

        {isLoadingClips ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-24 rounded-lg bg-[#12171F] border border-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : exampleClips.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {exampleClips.map((clip) => {
              const isPlaying = activeClipShortcode === clip.shortcode;
              return (
                <div
                  key={clip.shortcode}
                  data-testid={`blueprint-example-clip-${clip.shortcode}`}
                  className="rounded-lg bg-[#10141A] border border-white/[0.08] overflow-hidden flex flex-col"
                >
                  {isPlaying ? (
                    <div className="relative bg-black aspect-[9/14] max-h-64 w-full">
                      <video
                        src={clip.videoUrl}
                        poster={clip.thumbUrl}
                        controls
                        autoPlay
                        playsInline
                        className="w-full h-full object-contain bg-black"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveClipShortcode(null)}
                        aria-label={t('visual:blueprintModal.closeInlineClipPreview')}
                        className="absolute top-2 right-2 min-w-[36px] min-h-[36px] rounded-full bg-black/75 text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveClipShortcode(clip.shortcode)}
                      className="flex items-center gap-3 p-2.5 text-left hover:bg-[#161D26] transition-colors cursor-pointer min-h-[84px]"
                    >
                      <div className="relative w-14 h-20 rounded-md overflow-hidden bg-[#18202B] shrink-0">
                        <img
                          src={clip.thumbUrl}
                          alt={t('visual:auto.referenceReel', { v1: clip.handle })}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-white" aria-hidden="true" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                          <span className="truncate">@{clip.handle}</span>
                          {clip.outlierScore ? (
                            <span className="font-mono text-[11px] text-[#38bdf8]">
                              {clip.outlierScore}x
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-[#94A3B8] line-clamp-2 leading-snug">
                          {clip.captionSnippet || clip.title}
                        </p>
                        <div className="text-[10.5px] font-mono text-[#64748B]">
                          {formatCompactViews(clip.views)}
                          {clip.durationSec ? ` · ${clip.durationSec}s` : ''}
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* Graceful Pacing Reference Guide Fallback */
          <div
            data-testid="blueprint-pacing-reference-guide"
            className="rounded-lg bg-[#10141A] border border-white/[0.06] p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#E2E8F0]">
                {blueprint.retentionHookMechanic}
              </span>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                {blueprint.idealFormat} · {blueprint.idealLengthLabel}
              </span>
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">{blueprint.whyItWorks}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#CBD5E1]">
              {blueprint.beats.map((b) => (
                <span key={b.index}>
                  {b.index}. {b.label} ({b.durationPct}%)
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sticky 1-Tap Adapt Footer */}
      <div className="sticky bottom-0 -mx-1 px-1 pt-3 pb-1 bg-gradient-to-t from-[#0D1117] via-[#0D1117]/95 to-transparent flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 border-t border-white/[0.06]">
        <div className="text-[11px] text-[#94A3B8] hidden sm:block">{t('visual:blueprintModal.hydratesLengthFormatAngleAmp')}{blueprint.beats.length}{t('visual:blueprintModal.beatPromptsAutomatically')}</div>
        <button
          type="button"
          data-testid="adapt-blueprint-studio-btn"
          onClick={() => onAdaptBlueprint(blueprint, dnaPreview)}
          className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] transition-colors cursor-pointer shrink-0"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>{t('visual:blueprintModal.adaptThisBlueprintInStudio')}</span>
        </button>
      </div>
    </div>
  );

  if (isMobileViewport) {
    return (
      <MobileSheet
        open={Boolean(blueprint)}
        onClose={onClose}
        overlayId="blueprint-interactive-mobile-sheet"
        testId="blueprint-interactive-mobile-sheet"
        title={blueprint.name}
        subtitle={`${blueprint.goalCategory} · ${blueprint.idealFormat} · ${blueprint.idealLengthLabel}`}
        heightMode="tall"
      >
        {modalBody}
      </MobileSheet>
    );
  }

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="blueprint-interactive-dialog"
      onForceClose={onClose}
      lockScroll
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="blueprint-interactive-dialog-title"
        data-testid="blueprint-interactive-dialog"
        onClick={onClose}
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center p-4 bg-[#070A0E]/82 backdrop-blur-xs`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0D1117] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        >
          {/* Desktop Dialog Header */}
          <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.08] bg-[#10141A] shrink-0">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#38bdf8]">
                <span>#{String(blueprint.order).padStart(2, '0')}{' '}{t('visual:blueprintModal.provenArchitecture')}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#CBD5E1]">{blueprint.goalCategory}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#94A3B8]">
                  <Film className="w-3 h-3" aria-hidden="true" />
                  {blueprint.idealFormat}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#94A3B8]">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  {blueprint.idealLengthLabel}
                </span>
              </div>
              <h2
                id="blueprint-interactive-dialog-title"
                className="font-display text-xl font-bold text-[#F8FAFC] truncate"
              >
                {blueprint.name}
              </h2>
              <p className="text-xs text-[#94A3B8]">{blueprint.shortSubtitle}</p>
            </div>

            <button
              type="button"
              data-testid="close-blueprint-interactive-btn"
              onClick={onClose}
              aria-label={t('visual:blueprintModal.closeBlueprintInteractiveLab')}
              className="w-9 h-9 rounded-lg bg-[#161D26] hover:bg-[#1E2936] border border-white/[0.08] text-[#94A3B8] hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Interactive Content */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">{modalBody}</div>
        </div>
      </div>
    </OverlayPortal>
  );
};
