import React, { useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Video,
  Wand2,
} from 'lucide-react';
import type {
  ProductionFormat,
  ScriptBlueprint,
  TimelineBeat,
} from '../types/script';
import type { ScriptPaceReport } from '../utils/scriptUtils';
import {
  BEAT_QUICK_REWRITE_PRESETS,
  beatContainsSpeakerRole,
  compileTeleprompterBlocks,
  computeBeatWordCount,
  extractScriptSpeakerRoles,
  extractUniqueDialogueSpeakers,
  formatDualRoleScriptCopyText,
  formatFullSpokenCopyText,
  formatHybridStoryboardCopyText,
  formatShotListCopyText,
  formatStoryboardVoCopyText,
  getDualRoleScriptBadgeLabel,
  getHybridStoryboardBadgeLabel,
  getShotListBadgeLabel,
  parseDialogueSpeakerLines,
  resolveStudioCanvasMode,
  STORYBOARD_FRAME_CREDIT_COST,
  type DesktopScriptCanvasMode,
  type StoryboardFrameErrorState,
  type StoryboardFrameStylePreset,
} from '../utils/scriptStudioUtils';
import {
  segmentTextWithRhythmHighlights,
  type InjectedRhythmPhrase,
} from '../utils/scriptRhythmUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { VoiceDictationButton } from './VoiceDictationButton';
import { StoryboardFrameSlot } from './StoryboardFrameSlot';
import {
  formatDurationClock,
  parseSpokenDeliveryTokens,
} from '../utils/filmingTeleprompterModel';
import {
  buildTeleprompterCueLines,
  formatBeatForReadability,
  isDenseUnformattedBeat,
  splitIntoSpokenSentences,
} from '../utils/scriptLineFormatter';

interface ScriptStudioDesktopCanvasProps {
  script: ScriptBlueprint;
  canvasMode: DesktopScriptCanvasMode;
  activeFormat: ProductionFormat;
  focusedBeatId: string | null;
  paceReport: ScriptPaceReport | null;
  rewritingBeatId: string | null;
  rewriteInstruction: string;
  isRewriting: boolean;
  rewriteError: string | null;
  rhythmReviewReport: {
    scriptId: string;
    byBeatId: Record<string, InjectedRhythmPhrase[]>;
    isFlashActive: boolean;
  } | null;
  cameraGear?: string;
  scriptTargetSeconds: number;
  showRehearsal: boolean;
  timerRunning: boolean;
  elapsedSeconds: string;
  onToggleRehearsal: () => void;
  onToggleTimerRunning: () => void;
  onResetTimer: () => void;
  onBeatFieldChange: (beatId: string, field: keyof TimelineBeat, value: string) => void;
  onAddBeat: () => void;
  onRemoveBeat: (beatId: string) => void;
  onTriggerQuickRewrite: (beatId: string, instruction: string) => void;
  onOpenCustomRewrite: (beatId: string) => void;
  onChangeRewriteInstruction: (val: string) => void;
  onApplyRewriteBeat: (beatId: string) => void;
  onCancelRewriteBeat: () => void;
  onFocusBeatIndex?: (index: number) => void;
  onOpenVideoEditor?: () => void;
  onStartFilmingMode?: () => void;
  storyboardFrameCreditCost?: number;
  generatingFrameBeatIds?: Record<string, boolean>;
  frameErrorByBeatId?: Record<string, StoryboardFrameErrorState | undefined>;
  frameStyleByBeatId?: Record<string, StoryboardFrameStylePreset | undefined>;
  onChangeFrameStylePreset?: (beatId: string, preset: StoryboardFrameStylePreset) => void;
  onGenerateStoryboardFrame?: (beatId: string, preset: StoryboardFrameStylePreset) => void;
  onRemoveStoryboardFrame?: (beatId: string) => void;
  onOpenStoryboardLightbox?: (beatId: string) => void;
}

function countFilledProductionCues(beat: TimelineBeat): number {
  let count = 0;
  if ((beat.visualCue || beat.cameraAndFraming || '').trim()) count += 1;
  if ((beat.deliveryNote || '').trim()) count += 1;
  if ((beat.audioOrCutCue || '').trim()) count += 1;
  if ((beat.onScreenText || '').trim()) count += 1;
  return count;
}

const SPEAKER_COLOR_PALETTE: ReadonlyArray<{
  tagText: string;
  tagBg: string;
  tagBorder: string;
}> = [
  {
    tagText: 'text-[#7dd3fc]',
    tagBg: 'bg-[#38bdf8]/14',
    tagBorder: 'border-[#38bdf8]/40',
  },
  {
    tagText: 'text-[#7DE3ED]',
    tagBg: 'bg-[#2BB3C0]/14',
    tagBorder: 'border-[#2BB3C0]/40',
  },
  {
    tagText: 'text-[#6EE7B7]',
    tagBg: 'bg-emerald-500/14',
    tagBorder: 'border-emerald-400/40',
  },
  {
    tagText: 'text-[#C4B5FD]',
    tagBg: 'bg-violet-400/14',
    tagBorder: 'border-violet-400/40',
  },
];

function getSpeakerPaletteStyle(speaker: string, orderedSpeakers: readonly string[]) {
  const idx = orderedSpeakers.indexOf(speaker);
  return SPEAKER_COLOR_PALETTE[(idx >= 0 ? idx : 0) % SPEAKER_COLOR_PALETTE.length];
}

function stripLeadingBeatNumberPrefix(section: string): string {
  return (section || '').replace(/^\s*\d{1,2}\s*[—–\-:.]\s*/, '').trim() || section;
}

export const ScriptStudioDesktopCanvas: React.FC<ScriptStudioDesktopCanvasProps> = ({
  script,
  canvasMode,
  activeFormat,
  focusedBeatId,
  paceReport,
  rewritingBeatId,
  rewriteInstruction,
  isRewriting,
  rewriteError,
  rhythmReviewReport,
  cameraGear,
  scriptTargetSeconds,
  showRehearsal,
  timerRunning,
  elapsedSeconds,
  onToggleRehearsal,
  onToggleTimerRunning,
  onResetTimer,
  onBeatFieldChange,
  onAddBeat,
  onRemoveBeat,
  onTriggerQuickRewrite,
  onOpenCustomRewrite,
  onChangeRewriteInstruction,
  onApplyRewriteBeat,
  onCancelRewriteBeat,
  onFocusBeatIndex,
  onOpenVideoEditor,
  onStartFilmingMode,
  storyboardFrameCreditCost = STORYBOARD_FRAME_CREDIT_COST,
  generatingFrameBeatIds,
  frameErrorByBeatId,
  frameStyleByBeatId,
  onChangeFrameStylePreset,
  onGenerateStoryboardFrame,
  onRemoveStoryboardFrame,
  onOpenStoryboardLightbox,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [openRewriteMenuBeatId, setOpenRewriteMenuBeatId] = useState<string | null>(null);
  const [copiedFullSpoken, setCopiedFullSpoken] = useState(false);
  const [copiedShotList, setCopiedShotList] = useState(false);
  const [copiedStoryboard, setCopiedStoryboard] = useState(false);
  const [copiedDualRole, setCopiedDualRole] = useState(false);
  const [expandedCuesByBeatId, setExpandedCuesByBeatId] = useState<Record<string, boolean>>({});
  const [expandedVoiceoverByBeatId, setExpandedVoiceoverByBeatId] = useState<Record<string, boolean>>({});
  const [editingBeatIds, setEditingBeatIds] = useState<Record<string, boolean>>({});
  const [activeTeleprompterLineIdx, setActiveTeleprompterLineIdx] = useState<number>(0);
  const [filmedShotById, setFilmedShotById] = useState<Record<string, boolean>>({});
  const [activeDialogueRoleFilter, setActiveDialogueRoleFilter] = useState<string>('all');
  const [shotListViewMode, setShotListViewMode] = useState<'cards' | 'table'>(() => {
    try {
      const saved = window.localStorage.getItem('ytm_shot_list_view_mode_v1');
      return saved === 'table' ? 'table' : 'cards';
    } catch {
      return 'cards';
    }
  });

  React.useEffect(() => {
    setActiveDialogueRoleFilter('all');
    setEditingBeatIds({});
    setActiveTeleprompterLineIdx(0);
  }, [script.id]);

  const teleprompterCueLines = React.useMemo(
    () => buildTeleprompterCueLines(script.timeline),
    [script.timeline]
  );

  React.useEffect(() => {
    if (canvasMode !== 'teleprompter' || teleprompterCueLines.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        setActiveTeleprompterLineIdx((prev) =>
          Math.min(teleprompterCueLines.length - 1, prev + 1)
        );
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        setActiveTeleprompterLineIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canvasMode, teleprompterCueLines.length]);

  const changeShotListViewMode = (nextMode: 'cards' | 'table') => {
    setShotListViewMode(nextMode);
    try {
      window.localStorage.setItem('ytm_shot_list_view_mode_v1', nextMode);
    } catch {
      // ignore storage restrictions
    }
  };

  const resetFilmedForCurrentScript = () => {
    setFilmedShotById((prev) => {
      const next = { ...prev };
      for (const b of script.timeline) {
        delete next[b.id];
      }
      return next;
    });
  };

  const studioCanvasMode = resolveStudioCanvasMode(script);
  const isShotList = studioCanvasMode === 'shot_list';
  const isHybridStoryboard = studioCanvasMode === 'hybrid_storyboard';
  const isDualRoleScript = studioCanvasMode === 'dual_role_script';
  const beatPaceById = new Map((paceReport?.beats || []).map((b) => [b.beatId, b]));

  const addButtonLabel =
    isShotList || activeFormat === 'cinematic_visual'
      ? t('studio:desktopCanvas.addButtons.shot')
      : isHybridStoryboard
        ? t('studio:desktopCanvas.addButtons.storyboardBeat')
        : isDualRoleScript
          ? t('studio:desktopCanvas.addButtons.dialogueBeat')
          : activeFormat === 'custom_plan'
            ? t('studio:desktopCanvas.addButtons.block')
            : t('studio:desktopCanvas.addButtons.beat');

  const handleCopyFullSpoken = async () => {
    const text = formatFullSpokenCopyText(script.timeline, script.full_spoken_script);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFullSpoken(true);
      window.setTimeout(() => setCopiedFullSpoken(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyShotList = async () => {
    const text = formatShotListCopyText(script);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShotList(true);
      window.setTimeout(() => setCopiedShotList(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyDualRoleScript = async () => {
    const text = formatDualRoleScriptCopyText(script);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDualRole(true);
      window.setTimeout(() => setCopiedDualRole(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyHybridStoryboard = async () => {
    const text = formatHybridStoryboardCopyText(script);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStoryboard(true);
      window.setTimeout(() => setCopiedStoryboard(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyStoryboardVo = async () => {
    const text = formatStoryboardVoCopyText(script);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFullSpoken(true);
      window.setTimeout(() => setCopiedFullSpoken(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const toggleBeatCues = (beatId: string) => {
    setExpandedCuesByBeatId((prev) => ({ ...prev, [beatId]: !prev[beatId] }));
  };

  const toggleFilmedShot = (beatId: string) => {
    setFilmedShotById((prev) => ({ ...prev, [beatId]: !prev[beatId] }));
  };

  const renderQuickRewriteControl = (beat: TimelineBeat) => {
    const isMenuOpen = openRewriteMenuBeatId === beat.id;
    const isThisRewriting = isRewriting && rewritingBeatId === beat.id;

    return (
      <div className="relative">
        <button
          type="button"
          data-testid={`beat-quick-rewrite-btn-${beat.id}`}
          disabled={isThisRewriting}
          onClick={() =>
            setOpenRewriteMenuBeatId((curr) => (curr === beat.id ? null : beat.id))
          }
          className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-2.5 md:px-2 py-2 md:py-1 text-xs md:text-[11px] font-medium text-[#A2B3BC] hover:text-[#F1F5F6] hover:bg-white/[0.06] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          {isThisRewriting ? (
            <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-[#38bdf8]" aria-hidden="true" />
          ) : (
            <Wand2 className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#38bdf8]" aria-hidden="true" />
          )}
          <span>{isThisRewriting ? 'Rewriting...' : t('studio:playbook.ruleSource.quick_rewrite')}</span>
          {!isThisRewriting && (
            <span className="font-mono text-[10px] text-[#7D939E] tabular-nums">1 cr</span>
          )}
        </button>

        {isMenuOpen && (
          <div
            role="menu"
            aria-label={t('studio:auto.quickRewriteOptionsFor', { v1: beat.section })}
            className="absolute right-0 mt-1.5 z-30 w-48 max-w-[calc(100vw-2rem)] rounded-lg border border-white/[0.12] bg-[#0D1418] shadow-2xl p-1 space-y-0.5"
          >
            {BEAT_QUICK_REWRITE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                data-testid={`beat-rewrite-preset-${preset.id}-${beat.id}`}
                onClick={() => {
                  setOpenRewriteMenuBeatId(null);
                  if (preset.id === 'custom') {
                    onOpenCustomRewrite(beat.id);
                  } else {
                    onTriggerQuickRewrite(beat.id, preset.instruction);
                  }
                }}
                className="w-full min-h-[44px] md:min-h-0 text-left px-3 md:px-2.5 py-2 md:py-1.5 text-xs text-[#E2EBEE] hover:bg-white/[0.07] rounded-md transition-colors cursor-pointer flex items-center justify-between"
              >
                <span>{t(`studio:quickRewrite.${preset.id}`)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderInlineCustomRewriteDrawer = (beat: TimelineBeat) => {
    if (rewritingBeatId !== beat.id) return null;
    return (
      <div className="mt-3 pt-3 border-t border-white/[0.06] space-y-2">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <input
            type="text"
            value={rewriteInstruction}
            onChange={(e) => onChangeRewriteInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isRewriting) {
                e.preventDefault();
                onApplyRewriteBeat(beat.id);
              }
            }}
            placeholder={t('studio:auto.customRewriteFor', { v1: beat.section, v2: cameraGear ? ` (using ${cameraGear})` : '' })}
            className="flex-1 min-w-[180px] px-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#64748B] bg-[#090F13] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#2BB3C0]"
          />
          <button
            type="button"
            onClick={() => onApplyRewriteBeat(beat.id)}
            disabled={isRewriting}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isRewriting ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{isRewriting ? 'Rewriting...' : t('studio:auto.apply')}</span>
            {!isRewriting && (
              <span className="font-mono text-[10px] opacity-75 tabular-nums">1 cr</span>
            )}
          </button>
          <button
            type="button"
            onClick={onCancelRewriteBeat}
            className="min-h-[44px] md:min-h-0 px-2.5 py-1.5 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
          >
            {t('studio:desktopCanvas.cancel')}
          </button>
        </div>
        {rewriteError && (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {rewriteError}
          </p>
        )}
      </div>
    );
  };

  // =========================================================================
  // SHOT LIST CANVAS (cinematic_broll / cinematic_shot_list / cinematic_visual / text_over_broll)
  // Reuses the exact 3 single-row Studio tabs (Write | Shoot | Teleprompter)
  // while leaving talking_head scripts 100% untouched below.
  // =========================================================================
  if (isShotList) {
    const totalShots = script.timeline.length;
    const filmedCount = script.timeline.filter((b) => Boolean(filmedShotById[b.id])).length;

    // Tab 3 (Teleprompter): If Short Voiceover has spoken lines, fall through to the
    // standard Teleprompter below. Otherwise render an On-Set Shot Sequence Run-Through!
    if (canvasMode === 'teleprompter') {
      const blocks = compileTeleprompterBlocks(script.timeline, script.full_spoken_script);
      if (blocks.length === 0) {
        return (
          <div
            data-testid="desktop-canvas-shot-list-runthrough"
            className="rounded-xl border border-white/[0.08] bg-[#090F13] p-4 sm:p-6 xl:p-8 space-y-5 sm:space-y-6 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#F1F5F6]">
                    {t('studio:desktopCanvas.cueSheet')}
                  </h2>
                  <span className="font-mono text-[10.5px] text-[#7DE3ED] tabular-nums">
                    {t('studio:plurals.shotDurationClock', {
                      count: totalShots,
                      duration: formatDurationClock(scriptTargetSeconds),
                    })}
                  </span>
                </div>
                <p className="text-xs text-[#7D939E]">
                  {t('studio:desktopCanvas.onSetRunThroughSequenceWith')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  data-testid="shot-list-rehearsal-toggle-btn"
                  onClick={onToggleRehearsal}
                  className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    showRehearsal
                      ? 'bg-[#38bdf8]/16 text-[#7dd3fc] border-[#38bdf8]/45'
                      : 'bg-[#0D1418] text-[#C6D4DB] border-white/[0.1] hover:border-white/[0.2]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{showRehearsal ? t('studio:auto.hideTimer') : t('studio:auto.rehearsalTimer')}</span>
                </button>
                <button
                  type="button"
                  data-testid="shot-list-copy-btn"
                  onClick={() => void handleCopyShotList()}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:border-[#2BB3C0]/55 border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedShotList ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copiedShotList')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copyShotList')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {showRehearsal && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#0D1418] border border-white/[0.08] px-4 py-3">
                <div className="font-mono text-lg font-medium tabular-nums text-[#F1F5F6]">
                  {elapsedSeconds}s{' '}
                  <span className="text-xs text-[#7D939E]">/ ~{scriptTargetSeconds}{t('studio:desktopCanvas.sTarget')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleTimerRunning}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-2 md:py-1.5 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                  >
                    {timerRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{timerRunning ? t('studio:filmingMode.pause') : t('studio:auto.startRunThrough')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetTimer}
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 text-xs text-[#C6D4DB] border border-white/[0.1] hover:bg-white/[0.05] rounded-md cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t('studio:desktopCanvas.reset')}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-4">
              {script.timeline.map((beat, idx) => {
                const framing = (beat.cameraAndFraming || beat.visualCue || '').trim();
                const action = (beat.actionAndLighting || '').trim();
                const audio = (beat.audioOrCutCue || '').trim();
                const onScreen = (beat.onScreenText || '').trim();
                return (
                  <div
                    key={beat.id}
                    data-testid={`shot-runthrough-row-${idx}`}
                    className="rounded-xl border border-white/[0.08] bg-[#0D1418]/80 p-4 sm:p-5 space-y-2.5 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#2BB3C0]/15 border border-[#2BB3C0]/35 font-mono text-xs font-bold text-[#7DE3ED] tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <h3 className="text-sm sm:text-base font-semibold text-[#F4F6F8] truncate">
                          {beat.section || t('studio:auto.shot2', { v1: String(idx + 1).padStart(2, '0') })}
                        </h3>
                      </div>
                      {beat.timeSegment && (
                        <span className="font-mono text-xs tabular-nums px-2 py-0.5 rounded bg-[#090F13] border border-white/[0.1] text-[#7dd3fc] whitespace-nowrap">
                          {beat.timeSegment}
                        </span>
                      )}
                    </div>

                    <div className="flex items-start gap-3 min-w-0">
                      <StoryboardFrameSlot
                        beat={beat}
                        beatIndex={idx}
                        variant="reference"
                        referenceSize="compact"
                        referenceContext="cuesheet"
                        onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        {framing && (
                          <p className="text-base sm:text-lg leading-snug text-[#F4F6F8] font-medium">
                            {framing}
                          </p>
                        )}
                        {action && (
                          <p className="text-sm leading-relaxed text-[#CBD5E1]">
                            {action}
                          </p>
                        )}
                      </div>
                    </div>

                    {(audio || onScreen) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/[0.06] text-xs">
                        {audio && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#090F13] border border-[#2BB3C0]/25 font-mono text-[#7DE3ED]">
                            <span className="text-[10px] uppercase tracking-wider text-[#64748B]">{t('studio:desktopCanvas.cutSfx')}</span>
                            <span>{audio}</span>
                          </span>
                        )}
                        {onScreen && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#090F13] border border-[#38bdf8]/25 font-mono text-[#7dd3fc]">
                            <span className="text-[10px] uppercase tracking-wider text-[#64748B]">{t('studio:desktopCanvas.text')}</span>
                            <span>{onScreen}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {onOpenVideoEditor && (
              <div className="pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#8CA0AB]">
                  {t('studio:desktopCanvas.doneShootingDropYourClipsInto')}
                </span>
                <button
                  type="button"
                  data-testid="shot-list-open-video-editor-btn"
                  onClick={onOpenVideoEditor}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 py-2 md:py-1.5 rounded-lg bg-[#38bdf8]/14 hover:bg-[#38bdf8]/22 border border-[#38bdf8]/45 text-xs font-semibold text-[#7dd3fc] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.doneFilmingOpenInVideoEditor')}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        );
      }
    }

    // Tab 2 (Shoot): Field Production Checklist with per-shot filmed checkboxes
    if (canvasMode === 'two_column') {
      return (
        <div data-testid="desktop-canvas-shot-list-shoot" className="space-y-3 min-w-0">
          <div className="rounded-lg bg-[#090F13] border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#7DE3ED] font-semibold">
                  {t('studio:desktopCanvas.onSetChecklist')}
                </span>
                <span aria-hidden="true" className="text-[#2C404C]">·</span>
                <span data-testid="shot-list-filmed-progress" className="font-mono text-xs tabular-nums text-[#CBD5E1]">
                  {t('studio:plurals.shotFilmedProgress', {
                    filmed: filmedCount,
                    count: totalShots,
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {filmedCount > 0 && (
                  <button
                    type="button"
                    data-testid="shot-list-reset-filmed-btn"
                    onClick={resetFilmedForCurrentScript}
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#9EB1BC] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-white/[0.25] rounded-md transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.resetFilmed')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="shot-list-shoot-copy-btn"
                  onClick={() => void handleCopyShotList()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer"
                >
                  {copiedShotList ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copyShotList')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <div
              className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden"
              role="progressbar"
              aria-valuenow={filmedCount}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, totalShots)}
              aria-label={t('studio:desktopCanvas.shotsFilmedProgress')}
            >
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${totalShots > 0 ? Math.round((filmedCount / totalShots) * 100) : 0}%` }}
              />
            </div>
          </div>

          <div
            data-testid="shot-list-shoot-desktop-header"
            className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 rounded-lg bg-[#090F13] border border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]"
          >
            <div className="col-span-6 text-[#2BB3C0]">{t('studio:desktopCanvas.framingMovementActionLighting')}</div>
            <div className="col-span-6 text-[#8b5cf6]">{t('studio:desktopCanvas.cutSfxOnScreenDirectorGear')}</div>
          </div>

          {script.timeline.map((beat, idx) => {
            const isFilmed = Boolean(filmedShotById[beat.id]);
            const isFocused = focusedBeatId === beat.id;
            const framingVal = beat.cameraAndFraming || beat.visualCue || '';
            const voVal = (beat.spokenScript || beat.voiceover || '').trim();
            return (
              <article
                key={beat.id}
                data-beat-id={beat.id}
                data-beat-index={idx + 1}
                data-testid={`shot-list-shoot-row-${idx}`}
                onFocus={() => onFocusBeatIndex?.(idx)}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors min-w-0 ${
                  isFilmed
                    ? 'bg-[#091513] border-emerald-500/35'
                    : isFocused
                      ? 'bg-[#090F13] border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                      : 'bg-[#090F13] border-white/[0.08] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06] min-w-0">
                  <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isFilmed}
                      aria-label={t('studio:auto.markShotAsFilmed', { v1: idx + 1 })}
                      data-testid={`shot-filmed-checkbox-${idx}`}
                      onClick={() => toggleFilmedShot(beat.id)}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md border transition-colors cursor-pointer shrink-0 ${
                        isFilmed
                          ? 'bg-emerald-500 border-emerald-400 text-[#04120E]'
                          : 'bg-[#0D1418] border-white/[0.16] text-transparent hover:border-[#2BB3C0]/60'
                      }`}
                    >
                      <Check className="w-4 h-4 md:w-3.5 md:h-3.5" strokeWidth={3} aria-hidden="true" />
                    </button>
                    <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-[#2BB3C0]/12 border border-[#2BB3C0]/30 font-mono text-[11px] tabular-nums text-[#7DE3ED] font-semibold shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        isFilmed ? 'line-through text-[#6EE7B7]/80' : 'text-[#F1F5F6]'
                      }`}
                    >
                      {beat.section || t('studio:auto.shot2', { v1: String(idx + 1).padStart(2, '0') })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {beat.timeSegment && (
                      <span className="font-mono text-xs md:text-[11px] tabular-nums px-2 py-1 md:py-0.5 rounded bg-[#0D1418] border border-white/[0.1] text-[#7dd3fc] whitespace-nowrap">
                        {beat.timeSegment}
                      </span>
                    )}
                    {isFilmed && (
                      <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                        {t('studio:desktopCanvas.filmed')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start min-w-0">
                  <div className="md:col-span-6 flex items-start gap-3 min-w-0">
                    <StoryboardFrameSlot
                      beat={beat}
                      beatIndex={idx}
                      variant="reference"
                      referenceSize="medium"
                      referenceContext="onset"
                      onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                    />
                    <div className="flex-1 space-y-2.5 min-w-0">
                      <div className="space-y-1">
                        <label
                          htmlFor={`shot-shoot-framing-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                        >
                          {t('studio:desktopCanvas.framingMovement')}
                        </label>
                        <AutoResizeTextarea
                          id={`shot-shoot-framing-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.framingAndMovementFor', { v1: beat.section })}
                          value={framingVal}
                          placeholder={t('studio:desktopCanvas.shotSizeLensFocalFeelCamera')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                          className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#F4F6F8] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`shot-shoot-action-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#94A3B8]"
                        >
                          {t('studio:desktopCanvas.actionLighting')}
                        </label>
                        <AutoResizeTextarea
                          id={`shot-shoot-action-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.actionAndLightingFor', { v1: beat.section })}
                          value={beat.actionAndLighting || ''}
                          placeholder={t('studio:desktopCanvas.subjectMovementPracticalLightsColorMood')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                          className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#CBD5E1] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-6 space-y-2.5 min-w-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`shot-shoot-audio-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                        >
                          {t('studio:desktopCanvas.cutSfxMusic')}
                        </label>
                        <AutoResizeTextarea
                          id={`shot-shoot-audio-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.cutOrSfxCueFor', { v1: beat.section })}
                          value={beat.audioOrCutCue || ''}
                          placeholder={t('studio:desktopCanvas.beatDropWhipPanAmbientSfx')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs leading-relaxed font-mono text-[#7DE3ED] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/60"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`shot-shoot-text-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                        >
                          {t('studio:desktopCanvas.onScreenText')}
                        </label>
                        <AutoResizeTextarea
                          id={`shot-shoot-text-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                          value={beat.onScreenText || ''}
                          placeholder={t('studio:desktopCanvas.optionalMinimalCaption')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs leading-relaxed font-mono text-[#7dd3fc] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]/60"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`shot-shoot-note-${beat.id}`}
                        className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                      >
                        {t('studio:desktopCanvas.directorGearNote')}
                      </label>
                      <AutoResizeTextarea
                        id={`shot-shoot-note-${beat.id}`}
                        rows={2}
                        aria-label={t('studio:auto.directorOrGearNoteFor', { v1: beat.section })}
                        value={beat.notesOrDeliverable || ''}
                        placeholder={t('studio:desktopCanvas.fpsShutterSpeedNdFilterColor')}
                        onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                        className="w-full px-3 py-2 text-base md:text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#34D399]/60"
                      />
                    </div>
                    {voVal.length > 0 && (
                      <div className="space-y-1">
                        <label
                          htmlFor={`shot-shoot-vo-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]"
                        >
                          {t('studio:desktopCanvas.voiceoverLine')}
                        </label>
                        <AutoResizeTextarea
                          id={`shot-shoot-vo-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.voiceoverFor', { v1: beat.section })}
                          value={voVal}
                          onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                          className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#F4F6F8] bg-[#0D1418] border border-[#7dd3fc]/30 rounded-lg focus:outline-none focus:border-[#38bdf8]/70"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          <div className="pt-1">
            <button
              type="button"
              data-testid="desktop-add-beat-btn"
              onClick={onAddBeat}
              className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>
      );
    }

    // Tab 1 (Write): Director Shot Cards — visual framing & action front-and-center
    if (canvasMode === 'spoken') {
      return (
        <div data-testid="desktop-canvas-shot-list-write" className="space-y-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#090F13] border border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                data-testid="shot-list-canvas-badge"
                className="font-mono text-[11px] uppercase tracking-wider text-[#7DE3ED] font-semibold"
              >
                {getShotListBadgeLabel(script)}
              </span>
              <span aria-hidden="true" className="text-[#2C404C]">·</span>
              <span className="font-mono text-xs tabular-nums text-[#CBD5E1]">
                {t('studio:plurals.shotDuration', {
                  count: totalShots,
                  seconds: scriptTargetSeconds,
                })}
              </span>
              {cameraGear && (
                <>
                  <span aria-hidden="true" className="text-[#2C404C] hidden sm:inline">·</span>
                  <span className="text-[11px] text-[#8CA0AB] hidden sm:inline truncate max-w-[260px]">
                    {cameraGear}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {/* Desktop-only Cards | Shot Table toggle */}
              <div
                role="group"
                aria-label={t('studio:desktopCanvas.shotListViewMode')}
                data-testid="shot-list-view-toggle"
                className="hidden md:inline-flex items-center rounded-md bg-[#0D1418] border border-white/[0.1] p-0.5 gap-0.5"
              >
                <button
                  type="button"
                  data-testid="shot-list-view-cards-btn"
                  aria-pressed={shotListViewMode === 'cards'}
                  onClick={() => changeShotListViewMode('cards')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer transition-colors ${
                    shotListViewMode === 'cards'
                      ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                      : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.cards')}</span>
                </button>
                <button
                  type="button"
                  data-testid="shot-list-view-table-btn"
                  aria-pressed={shotListViewMode === 'table'}
                  onClick={() => changeShotListViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer transition-colors ${
                    shotListViewMode === 'table'
                      ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                      : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  <Table2 className="w-3 h-3" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.shotTable')}</span>
                </button>
              </div>
              <button
                type="button"
                data-testid="shot-list-write-copy-btn"
                onClick={() => void handleCopyShotList()}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer"
              >
                {copiedShotList ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copiedShotList')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copyShotList')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Desktop High-Density Director's Shot Table (hidden on mobile < md) */}
          {shotListViewMode === 'table' && (
            <div
              data-testid="shot-list-desktop-table"
              className="hidden md:block rounded-xl border border-white/[0.1] bg-[#090F13] overflow-hidden"
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-[#0D1418] border-b border-white/[0.08] font-mono text-[10px] uppercase tracking-[0.1em] text-[#8CA0AB]">
                      <th className="py-2.5 px-2 w-10 text-center">#</th>
                      <th className="py-2.5 px-1.5 w-[76px] text-center text-[#7DE3ED]">{t('studio:desktopCanvas.frame')}</th>
                      <th className="py-2.5 px-2 w-[108px] min-w-[108px]">{t('studio:desktopCanvas.time')}</th>
                      <th className="py-2.5 px-2.5 min-w-[196px] text-[#7DE3ED]">{t('studio:desktopCanvas.shotFraming')}</th>
                      <th className="py-2.5 px-2.5 min-w-[176px]">{t('studio:desktopCanvas.actionLighting')}</th>
                      <th className="py-2.5 px-2.5 min-w-[140px] text-[#7DE3ED]">{t('studio:desktopCanvas.cutSfx2')}</th>
                      <th className="py-2.5 px-2.5 min-w-[128px] text-[#7dd3fc]">{t('studio:desktopCanvas.onScreenText')}</th>
                      <th className="py-2.5 px-2.5 min-w-[128px] text-[#6EE7B7]">{t('studio:desktopCanvas.notes')}</th>
                      <th className="py-2.5 px-2 w-10" aria-label={t('studio:desktopCanvas.rowActions')} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {script.timeline.map((beat, idx) => (
                      <tr
                        key={beat.id}
                        data-testid={`shot-table-row-${idx}`}
                        className="align-top hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-2.5 px-2 text-center">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded bg-[#2BB3C0]/12 border border-[#2BB3C0]/30 font-mono text-[11px] font-semibold text-[#7DE3ED] tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </td>
                        <td className="py-2 px-1.5 w-[76px] text-center align-top">
                          <StoryboardFrameSlot
                            beat={beat}
                            beatIndex={idx}
                            variant="table"
                            creditCost={storyboardFrameCreditCost}
                            isGenerating={Boolean(generatingFrameBeatIds?.[beat.id])}
                            error={frameErrorByBeatId?.[beat.id] ?? null}
                            stylePreset={frameStyleByBeatId?.[beat.id] ?? 'photoreal_frame'}
                            onGenerate={(preset) => onGenerateStoryboardFrame?.(beat.id, preset)}
                            onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                          />
                        </td>
                        <td className="py-2 px-2 w-[108px] min-w-[108px]">
                          <input
                            type="text"
                            aria-label={t('studio:auto.timeForShot', { v1: idx + 1 })}
                            value={beat.timeSegment}
                            onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                            className="w-[96px] px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-[#38bdf8]/70 font-mono text-[11px] tabular-nums text-[#7dd3fc] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2.5 space-y-1">
                          <input
                            type="text"
                            aria-label={t('studio:auto.titleForShot', { v1: idx + 1 })}
                            value={beat.section}
                            onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                            className="w-full px-1.5 py-0.5 bg-transparent border-b border-transparent focus:border-[#2BB3C0] text-xs font-semibold text-[#F1F5F6] focus:outline-none"
                          />
                          <AutoResizeTextarea
                            rows={2}
                            aria-label={t('studio:auto.framingForShot', { v1: idx + 1 })}
                            value={beat.cameraAndFraming || beat.visualCue || ''}
                            placeholder={t('studio:desktopCanvas.shotSizeLensMove')}
                            onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                            className="w-full px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-[#2BB3C0]/70 text-xs leading-snug text-[#E2EBEE] placeholder:text-[#4B606B] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <AutoResizeTextarea
                            rows={3}
                            aria-label={t('studio:auto.actionAndLightingForShot', { v1: idx + 1 })}
                            value={beat.actionAndLighting || ''}
                            placeholder={t('studio:desktopCanvas.blockingLight')}
                            onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                            className="w-full px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-[#2BB3C0]/70 text-xs leading-snug text-[#CBD5E1] placeholder:text-[#4B606B] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <AutoResizeTextarea
                            rows={3}
                            aria-label={t('studio:auto.cutOrSfxForShot', { v1: idx + 1 })}
                            value={beat.audioOrCutCue || ''}
                            placeholder={t('studio:desktopCanvas.beatSfx')}
                            onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                            className="w-full px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-[#2BB3C0]/60 font-mono text-[11px] leading-snug text-[#7DE3ED] placeholder:text-[#4B606B] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <AutoResizeTextarea
                            rows={3}
                            aria-label={t('studio:auto.onScreenTextForShot', { v1: idx + 1 })}
                            value={beat.onScreenText || ''}
                            placeholder={t('studio:desktopCanvas.optionalText')}
                            onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                            className="w-full px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-[#38bdf8]/60 font-mono text-[11px] leading-snug text-[#7dd3fc] placeholder:text-[#4B606B] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <AutoResizeTextarea
                            rows={3}
                            aria-label={t('studio:auto.notesForShot', { v1: idx + 1 })}
                            value={beat.notesOrDeliverable || ''}
                            placeholder={t('studio:desktopCanvas.fpsNdGear')}
                            onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                            className="w-full px-1.5 py-1 rounded bg-[#0D1418] border border-white/[0.07] focus:border-emerald-400/60 text-[11px] leading-snug text-[#A7F3D0] placeholder:text-[#4B606B] focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2 text-center">
                          {script.timeline.length > 1 && (
                            <button
                              type="button"
                              aria-label={t('studio:auto.remove', { v1: beat.section })}
                              onClick={() => onRemoveBeat(beat.id)}
                              className="inline-flex items-center justify-center p-1.5 text-[#6D828D] hover:text-[#F87171] hover:bg-[#231013] rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-3 py-2.5 border-t border-white/[0.08] bg-[#0D1418]/60 flex items-center justify-between gap-3">
                <button
                  type="button"
                  data-testid="shot-table-add-shot-btn"
                  onClick={onAddBeat}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#7DE3ED] hover:text-white bg-[#2BB3C0]/12 hover:bg-[#2BB3C0]/22 border border-[#2BB3C0]/40 rounded-lg cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.addShot')}</span>
                </button>
                <span className="font-mono text-[10px] text-[#6D828D] whitespace-nowrap">
                  {t('studio:desktopCanvas.scrollTableHorizontallyForCutText')}
                </span>
              </div>
            </div>
          )}

          {/* Vertical Shot Cards (Always shown on mobile < md, shown on desktop when Cards mode is selected) */}
          <div className={shotListViewMode === 'table' ? 'space-y-3.5 md:hidden' : 'space-y-3.5'}>
          {script.timeline.map((beat, idx) => {
            const isFocused = focusedBeatId === beat.id;
            const framingVal = beat.cameraAndFraming || beat.visualCue || '';
            const voVal = beat.spokenScript || beat.voiceover || '';
            const showVoiceover = voVal.trim().length > 0 || Boolean(expandedVoiceoverByBeatId[beat.id]);

            return (
              <article
                key={beat.id}
                data-beat-id={beat.id}
                data-beat-index={idx + 1}
                data-testid={`shot-list-card-${idx}`}
                onFocus={() => onFocusBeatIndex?.(idx)}
                className={`rounded-xl border bg-[#090F13] p-3.5 sm:p-5 space-y-3 transition-colors min-w-0 ${
                  isFocused
                    ? 'border-[#2BB3C0] ring-1 ring-[#2BB3C0]/40'
                    : 'border-white/[0.08] hover:border-white/[0.14]'
                }`}
              >
                {/* Shot Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 pb-2.5 border-b border-white/[0.06] min-w-0">
                  <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#2BB3C0]/12 border border-[#2BB3C0]/35 font-mono text-[11px] tabular-nums text-[#7DE3ED] font-semibold shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <input
                      type="text"
                      size={1}
                      data-testid={`shot-section-input-${idx}`}
                      aria-label={t('studio:auto.shotTitle', { v1: idx + 1 })}
                      value={beat.section}
                      onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                      className="w-full min-w-0 flex-1 text-base md:text-xs font-semibold uppercase tracking-[0.06em] text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.15] focus:border-[#2BB3C0] focus:outline-none truncate"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 max-w-full">
                    <span className="inline-flex items-center px-2 py-1 md:py-0.5 rounded-md bg-[#0D1418] border border-white/[0.08] shrink-0">
                      <input
                        type="text"
                        data-testid={`shot-timecode-input-${idx}`}
                        aria-label={t('studio:auto.cutTimingFor', { v1: beat.section })}
                        value={beat.timeSegment}
                        onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                        className="min-w-[128px] w-[132px] md:min-w-[104px] md:w-[108px] font-mono text-base md:text-[11px] tabular-nums whitespace-nowrap text-[#7dd3fc] bg-transparent focus:text-[#7dd3fc] focus:outline-none"
                      />
                    </span>
                    {renderQuickRewriteControl(beat)}
                    {script.timeline.length > 1 && (
                      <button
                        type="button"
                        aria-label={t('studio:auto.remove', { v1: beat.section })}
                        onClick={() => onRemoveBeat(beat.id)}
                        className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] hover:bg-[#231013] rounded-md cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Primary Visual Fields: Framing & Movement + Action & Lighting */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                  <div className="rounded-lg bg-[#0D1418]/80 border border-white/[0.07] focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`shot-framing-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      {t('studio:desktopCanvas.framingMovement')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-framing-${beat.id}`}
                      rows={2}
                      data-testid={`shot-framing-textarea-${idx}`}
                      aria-label={t('studio:auto.framingAndMovementFor', { v1: beat.section })}
                      value={framingVal}
                      placeholder={t('studio:desktopCanvas.wideLowAngleGimbalPushIn')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13.5px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/80 border border-white/[0.07] focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`shot-action-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#A2B3BC]"
                    >
                      {t('studio:desktopCanvas.actionLighting')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-action-${beat.id}`}
                      rows={2}
                      data-testid={`shot-action-textarea-${idx}`}
                      aria-label={t('studio:auto.actionAndLightingFor', { v1: beat.section })}
                      value={beat.actionAndLighting || ''}
                      placeholder={t('studio:desktopCanvas.subjectActionInFrameGoldenHour')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13.5px] leading-relaxed text-[#E2EBEE] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional 1-Click 9:16 Reference Frame Slot (Explicit User Trigger Only) */}
                <StoryboardFrameSlot
                  beat={beat}
                  beatIndex={idx}
                  variant="editor"
                  creditCost={storyboardFrameCreditCost}
                  isGenerating={Boolean(generatingFrameBeatIds?.[beat.id])}
                  error={frameErrorByBeatId?.[beat.id] ?? null}
                  stylePreset={frameStyleByBeatId?.[beat.id] ?? 'photoreal_frame'}
                  onChangeStylePreset={(preset) => onChangeFrameStylePreset?.(beat.id, preset)}
                  onGenerate={(preset) => onGenerateStoryboardFrame?.(beat.id, preset)}
                  onRemove={() => onRemoveStoryboardFrame?.(beat.id)}
                  onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                />

                {/* Production & Edit Row: Cut / SFX / Music · On-Screen Text · Director / Edit Note */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                  <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`shot-cut-sfx-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                    >
                      {t('studio:desktopCanvas.cutSfxMusic')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-cut-sfx-${beat.id}`}
                      rows={2}
                      data-testid={`shot-audio-textarea-${idx}`}
                      aria-label={t('studio:auto.cutOrSfxCueFor', { v1: beat.section })}
                      value={beat.audioOrCutCue || ''}
                      placeholder={t('studio:desktopCanvas.hardCutOnSnareAmbientWind')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                      className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7DE3ED] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#38bdf8]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`shot-onscreen-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                    >
                      {t('studio:desktopCanvas.onScreenText')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-onscreen-${beat.id}`}
                      rows={2}
                      data-testid={`shot-onscreen-textarea-${idx}`}
                      aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                      value={beat.onScreenText || ''}
                      placeholder={t('studio:desktopCanvas.leaveEmptyForPureVisual')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                      className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7dd3fc] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#34D399]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`shot-director-note-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                    >
                      {t('studio:desktopCanvas.directorEditNote')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-director-note-${beat.id}`}
                      rows={2}
                      data-testid={`shot-note-textarea-${idx}`}
                      aria-label={t('studio:auto.directorOrEditNoteFor', { v1: beat.section })}
                      value={beat.notesOrDeliverable || ''}
                      placeholder={t('studio:desktopCanvas.n60fpsSlowMoRackFocusGrade')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                      className="w-full bg-transparent text-base md:text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>
                </div>

                {renderInlineCustomRewriteDrawer(beat)}

                {/* Optional Voiceover — auto-expanded ONLY when populated (Short VO mode), collapsed otherwise */}
                <div className="pt-0.5">
                  {showVoiceover ? (
                    <div className="rounded-lg bg-[#0D1418]/75 border border-[#38bdf8]/25 focus-within:border-[#38bdf8]/60 px-3 py-2 space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`shot-vo-${beat.id}`}
                          className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]"
                        >
                          {t('studio:desktopCanvas.voiceoverOptional')}
                        </label>
                        {voVal.trim().length === 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedVoiceoverByBeatId((prev) => ({
                                ...prev,
                                [beat.id]: false,
                              }))
                            }
                            className="text-[11px] text-[#7D939E] hover:text-[#CBD5E1] cursor-pointer"
                          >
                            {t('studio:desktopCanvas.hide')}
                          </button>
                        )}
                      </div>
                      <AutoResizeTextarea
                        id={`shot-vo-${beat.id}`}
                        rows={2}
                        data-testid={`shot-vo-textarea-${idx}`}
                        aria-label={t('studio:auto.optionalVoiceoverFor', { v1: beat.section })}
                        value={voVal}
                        placeholder={t('studio:desktopCanvas.sparsePoeticOrGroundedVoiceoverLine')}
                        onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                        className="w-full bg-transparent text-base md:text-sm leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid={`shot-add-vo-btn-${idx}`}
                      onClick={() =>
                        setExpandedVoiceoverByBeatId((prev) => ({ ...prev, [beat.id]: true }))
                      }
                      className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[26px] px-2 py-1 text-[11px] font-medium text-[#7D939E] hover:text-[#CBD5E1] rounded-md hover:bg-white/[0.04] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.addOptionalVoiceover')}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          <div className="pt-1">
            <button
              type="button"
              data-testid="desktop-add-beat-btn"
              onClick={onAddBeat}
              className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
          </div>
        </div>
      );
    }
  }

  // =========================================================================
  // HYBRID STORYBOARD CANVAS (voiceover_broll, narrated before_after, candid_vo pov_day_in_life)
  // Reuses the exact 3 single-row Studio tabs (Write | Shoot | Teleprompter)
  // with side-by-side Voiceover + B-Roll Framing/Action always visible on Write,
  // B-Roll shoot checklist on Shoot, and VO Teleprompter + subtle B-Roll tags on Teleprompter.
  // =========================================================================
  if (isHybridStoryboard) {
    const totalBeats = script.timeline.length;
    const totalVoWords = script.timeline.reduce((sum, b) => sum + computeBeatWordCount(b), 0);
    const filmedCount = script.timeline.filter((b) => Boolean(filmedShotById[b.id])).length;

    // Tab 3 (Teleprompter): Clean VO read with subtle [B-ROLL] beat tags right above each spoken block
    if (canvasMode === 'teleprompter') {
      return (
        <div
          data-testid="desktop-canvas-hybrid-storyboard-teleprompter"
          className="rounded-xl border border-white/[0.08] bg-[#090F13] p-4 sm:p-6 xl:p-8 space-y-5 sm:space-y-6 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F6]">
                  {t('studio:desktopCanvas.voBooth')}
                </h2>
                <span className="font-mono text-[10.5px] text-[#C4B5FD] tabular-nums">
                  {totalVoWords}w · ~{formatDurationClock(scriptTargetSeconds)}
                </span>
              </div>
              <p className="text-xs text-[#7D939E]">
                {t('studio:desktopCanvas.audioFirstVoiceoverRecordingViewWith')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {onStartFilmingMode && (
                <button
                  type="button"
                  data-testid="hybrid-teleprompter-launch-filming-btn"
                  onClick={onStartFilmingMode}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Video className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.launchFilmingMode')}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="hybrid-rehearsal-toggle-btn"
                onClick={onToggleRehearsal}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  showRehearsal
                    ? 'bg-[#38bdf8]/16 text-[#7dd3fc] border-[#38bdf8]/45'
                    : 'bg-[#0D1418] text-[#C6D4DB] border-white/[0.1] hover:border-white/[0.2]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{showRehearsal ? t('studio:auto.hideTimer') : t('studio:auto.rehearsalTimer')}</span>
              </button>
              <button
                type="button"
                data-testid="hybrid-copy-vo-btn"
                onClick={() => void handleCopyStoryboardVo()}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:border-[#2BB3C0]/55 border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedFullSpoken ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copiedVo')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copyVoScript')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {showRehearsal && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#0D1418] border border-white/[0.08] px-4 py-3">
              <div className="font-mono text-lg font-medium tabular-nums text-[#F1F5F6]">
                {elapsedSeconds}s{' '}
                <span className="text-xs text-[#7D939E]">/ ~{scriptTargetSeconds}{t('studio:desktopCanvas.sTarget')}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleTimerRunning}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-2 md:py-1.5 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                >
                  {timerRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{timerRunning ? t('studio:filmingMode.pause') : t('studio:auto.startRehearsal')}</span>
                </button>
                <button
                  type="button"
                  onClick={onResetTimer}
                  className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 text-xs text-[#C6D4DB] border border-white/[0.1] hover:bg-white/[0.05] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('studio:desktopCanvas.reset')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-6 max-w-3xl">
            {script.timeline.map((beat, idx) => {
              const spoken = (beat.spokenScript || beat.voiceover || '').trim();
              const brollSummary = (beat.cameraAndFraming || beat.visualCue || '').trim();
              if (!spoken) return null;
              return (
                <div
                  key={beat.id}
                  data-testid={`hybrid-teleprompter-block-${idx}`}
                  className="space-y-2 pb-5 border-b border-white/[0.06] last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="text-[#7dd3fc] uppercase tracking-wider font-semibold">
                      {String(idx + 1).padStart(2, '0')} · {(beat.section || `Beat ${idx + 1}`).replace(/^\d+\s*[·.:-]\s*/, '')}
                    </span>
                    {beat.timeSegment && (
                      <span className="text-[#64748B] tabular-nums">{beat.timeSegment}</span>
                    )}
                    {brollSummary && (
                      <span
                        data-testid={`hybrid-teleprompter-broll-tag-${idx}`}
                        className="inline-flex items-center px-2 py-0.5 rounded bg-[#0D1B21] border border-[#2BB3C0]/25 text-[#7DE3ED] max-w-full whitespace-normal leading-snug"
                      >
                        {t('studio:desktopCanvas.bRoll')}{' '}{brollSummary}]
                      </span>
                    )}
                  </div>
                  <p className="text-lg sm:text-xl leading-relaxed text-[#F4F6F8] font-normal">
                    {parseSpokenDeliveryTokens(spoken).map((tok, sIdx) =>
                      tok.kind === 'cue' ? (
                        <span
                          key={sIdx}
                          className="inline-flex items-center align-middle mx-1 px-1.5 py-0.5 rounded bg-[#38bdf8]/16 border border-[#38bdf8]/40 font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#7dd3fc]"
                        >
                          {tok.value}
                        </span>
                      ) : tok.kind === 'emphasis' ? (
                        <strong key={sIdx} className="font-bold text-[#7dd3fc]">
                          {tok.value}
                        </strong>
                      ) : (
                        <React.Fragment key={sIdx}>{tok.value}</React.Fragment>
                      )
                    )}
                  </p>
                  {beat.deliveryNote && (
                    <p className="text-xs text-[#8CA0AB] italic">
                      {t('studio:desktopCanvas.vocalCue')}{' '}{beat.deliveryNote}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {onOpenVideoEditor && (
            <div className="pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#8CA0AB]">
                {t('studio:desktopCanvas.finishedRecordingVoBRollSync')}
              </span>
              <button
                type="button"
                data-testid="hybrid-open-video-editor-btn"
                onClick={onOpenVideoEditor}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 py-2 md:py-1.5 rounded-lg bg-[#38bdf8]/14 hover:bg-[#38bdf8]/22 border border-[#38bdf8]/45 text-xs font-semibold text-[#7dd3fc] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Scissors className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.doneFilmingOpenInVideoEditor')}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      );
    }

    // Tab 2 (Shoot): B-Roll Field Checklist with filmed checkboxes + concise VO sync cue
    if (canvasMode === 'two_column') {
      return (
        <div data-testid="desktop-canvas-hybrid-storyboard-shoot" className="space-y-3 min-w-0">
          <div className="rounded-lg bg-[#090F13] border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#C4B5FD] font-semibold">
                  {t('studio:desktopCanvas.bRollShootChecklist')}
                </span>
                <span aria-hidden="true" className="text-[#2C404C]">·</span>
                <span
                  data-testid="hybrid-filmed-progress"
                  className="font-mono text-xs tabular-nums text-[#CBD5E1]"
                >
                  {t('studio:plurals.beatFilmedProgress', {
                    filmed: filmedCount,
                    count: totalBeats,
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {filmedCount > 0 && (
                  <button
                    type="button"
                    data-testid="hybrid-reset-filmed-btn"
                    onClick={resetFilmedForCurrentScript}
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#9EB1BC] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-white/[0.25] rounded-md transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.resetFilmed')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="hybrid-shoot-copy-btn"
                  onClick={() => void handleCopyHybridStoryboard()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer"
                >
                  {copiedStoryboard ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copyStoryboard')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <div
              className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden"
              role="progressbar"
              aria-valuenow={filmedCount}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, totalBeats)}
              aria-label={t('studio:desktopCanvas.storyboardScenesFilmedProgress')}
            >
              <div
                className="h-full bg-violet-400 transition-all duration-300"
                style={{ width: `${totalBeats > 0 ? Math.round((filmedCount / totalBeats) * 100) : 0}%` }}
              />
            </div>
          </div>

          <div
            data-testid="hybrid-shoot-desktop-header"
            className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 rounded-lg bg-[#090F13] border border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]"
          >
            <div className="col-span-6 text-[#2BB3C0]">{t('studio:desktopCanvas.bRollFramingMovementActionLighting')}</div>
            <div className="col-span-6 text-[#8b5cf6]">{t('studio:desktopCanvas.voSyncCueAmbientSfxDirector')}</div>
          </div>

          {script.timeline.map((beat, idx) => {
            const isFilmed = Boolean(filmedShotById[beat.id]);
            const isFocused = focusedBeatId === beat.id;
            const framingVal = beat.cameraAndFraming || beat.visualCue || '';
            const voVal = (beat.spokenScript || beat.voiceover || '').trim();
            return (
              <article
                key={beat.id}
                data-beat-id={beat.id}
                data-beat-index={idx + 1}
                data-testid={`hybrid-shoot-row-${idx}`}
                onFocus={() => onFocusBeatIndex?.(idx)}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors min-w-0 ${
                  isFilmed
                    ? 'bg-[#091513] border-emerald-500/35'
                    : isFocused
                      ? 'bg-[#090F13] border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                      : 'bg-[#090F13] border-white/[0.08] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06] min-w-0">
                  <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isFilmed}
                      aria-label={t('studio:auto.markBeatBRollAs', { v1: idx + 1 })}
                      data-testid={`hybrid-filmed-checkbox-${idx}`}
                      onClick={() => toggleFilmedShot(beat.id)}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md border transition-colors cursor-pointer shrink-0 ${
                        isFilmed
                          ? 'bg-emerald-500 border-emerald-400 text-[#04120E]'
                          : 'bg-[#0D1418] border-white/[0.16] text-transparent hover:border-[#2BB3C0]/60'
                      }`}
                    >
                      <Check className="w-4 h-4 md:w-3.5 md:h-3.5" strokeWidth={3} aria-hidden="true" />
                    </button>
                    <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-[#2BB3C0]/12 border border-[#2BB3C0]/30 font-mono text-[11px] tabular-nums text-[#7DE3ED] font-semibold shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        isFilmed ? 'line-through text-[#6EE7B7]/80' : 'text-[#F1F5F6]'
                      }`}
                    >
                      {(beat.section || `Beat ${String(idx + 1).padStart(2, '0')}`).replace(/^\d+\s*[·.:—–-]\s*/, '')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {beat.timeSegment && (
                      <span className="font-mono text-xs md:text-[11px] tabular-nums px-2 py-1 md:py-0.5 rounded bg-[#0D1418] border border-white/[0.1] text-[#7dd3fc] whitespace-nowrap">
                        {beat.timeSegment}
                      </span>
                    )}
                    {isFilmed && (
                      <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                        {t('studio:desktopCanvas.filmed')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start min-w-0">
                  <div className="md:col-span-6 flex items-start gap-3 min-w-0">
                    <StoryboardFrameSlot
                      beat={beat}
                      beatIndex={idx}
                      variant="reference"
                      referenceSize="medium"
                      referenceContext="shoot"
                      onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                    />
                    <div className="flex-1 space-y-2.5 min-w-0">
                      <div className="space-y-1">
                        <label
                          htmlFor={`hybrid-shoot-framing-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                        >
                          {t('studio:desktopCanvas.bRollFramingMovement')}
                        </label>
                        <AutoResizeTextarea
                          id={`hybrid-shoot-framing-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.bRollFramingFor', { v1: beat.section })}
                          value={framingVal}
                          placeholder={t('studio:desktopCanvas.shotSizeLensFeelCameraMovement')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                          className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#F4F6F8] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`hybrid-shoot-action-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#94A3B8]"
                        >
                          {t('studio:desktopCanvas.actionLighting')}
                        </label>
                        <AutoResizeTextarea
                          id={`hybrid-shoot-action-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.actionAndLightingFor', { v1: beat.section })}
                          value={beat.actionAndLighting || ''}
                          placeholder={t('studio:desktopCanvas.physicalActionUnfoldingPracticalNaturalLig')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                          className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#CBD5E1] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-6 space-y-2.5 min-w-0">
                    <div className="rounded-lg bg-[#0D1418]/90 border border-[#38bdf8]/25 px-3 py-2 space-y-1">
                      <span className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]">
                        {t('studio:desktopCanvas.voiceoverSyncCue')}
                      </span>
                      <p className="text-sm md:text-[13px] leading-snug text-[#F4F6F8]">
                        {voVal || t('studio:auto.noVoiceoverOnThisBeat')}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`hybrid-shoot-audio-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                        >
                          {t('studio:desktopCanvas.cutAmbientSfx')}
                        </label>
                        <AutoResizeTextarea
                          id={`hybrid-shoot-audio-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.ambientSfxCueFor', { v1: beat.section })}
                          value={beat.audioOrCutCue || ''}
                          placeholder={t('studio:desktopCanvas.roomToneFoleyJCut')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs leading-relaxed font-mono text-[#7DE3ED] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/60"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`hybrid-shoot-note-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                        >
                          {t('studio:desktopCanvas.directorGearNote')}
                        </label>
                        <AutoResizeTextarea
                          id={`hybrid-shoot-note-${beat.id}`}
                          rows={2}
                          aria-label={t('studio:auto.directorNoteFor', { v1: beat.section })}
                          value={beat.notesOrDeliverable || ''}
                          placeholder={t('studio:desktopCanvas.fpsLensMicOrContinuityTip')}
                          onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#34D399]/60"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          <div className="pt-1">
            <button
              type="button"
              data-testid="desktop-add-beat-btn"
              onClick={onAddBeat}
              className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>
      );
    }

    // Tab 1 (Write): Split Voiceover Script (left) + B-Roll Framing & Action (right, always visible!)
    return (
      <div data-testid="desktop-canvas-hybrid-storyboard-write" className="space-y-3.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#090F13] border border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              data-testid="hybrid-storyboard-canvas-badge"
              className="font-mono text-[11px] uppercase tracking-wider text-[#7dd3fc] font-semibold"
            >
              {getHybridStoryboardBadgeLabel(script)}
            </span>
            <span aria-hidden="true" className="text-[#2C404C]">·</span>
            <span className="font-mono text-xs tabular-nums text-[#CBD5E1]">
              {t('studio:plurals.beatsWordsDuration', {
                count: totalBeats,
                words: totalVoWords,
                seconds: scriptTargetSeconds,
              })}
            </span>
            {cameraGear && (
              <>
                <span aria-hidden="true" className="text-[#2C404C] hidden sm:inline">·</span>
                <span className="text-[11px] text-[#8CA0AB] hidden sm:inline truncate max-w-[260px]">
                  {cameraGear}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            data-testid="hybrid-storyboard-copy-btn"
            onClick={() => void handleCopyHybridStoryboard()}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer"
          >
            {copiedStoryboard ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.copiedStoryboard')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.copyStoryboard')}</span>
              </>
            )}
          </button>
        </div>

        {script.timeline.map((beat, idx) => {
          const isFocused = focusedBeatId === beat.id;
          const framingVal = beat.cameraAndFraming || beat.visualCue || '';
          const voVal = beat.spokenScript || beat.voiceover || '';
          const beatWords = computeBeatWordCount(beat);

          return (
            <article
              key={beat.id}
              data-beat-id={beat.id}
              data-beat-index={idx + 1}
              data-testid={`hybrid-storyboard-card-${idx}`}
              onFocus={() => onFocusBeatIndex?.(idx)}
              className={`rounded-xl border bg-[#090F13] p-3.5 sm:p-5 space-y-3 transition-colors min-w-0 ${
                isFocused
                  ? 'border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                  : 'border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
              {/* Beat Header Row */}
              <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 pb-2.5 border-b border-white/[0.06] min-w-0">
                <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/35 font-mono text-[11px] tabular-nums text-[#7dd3fc] font-semibold shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    size={1}
                    data-testid={`hybrid-section-input-${idx}`}
                    aria-label={t('studio:auto.storyboardBeatTitle', { v1: idx + 1 })}
                    value={(beat.section || '').replace(/^\d+\s*[·.:—–-]\s*/, '')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                    className="w-full min-w-0 flex-1 text-base md:text-xs font-semibold uppercase tracking-[0.06em] text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.15] focus:border-[#38bdf8] focus:outline-none truncate"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 max-w-full">
                  <span className="inline-flex items-center px-2 py-1 md:py-0.5 rounded-md bg-[#0D1418] border border-white/[0.08] shrink-0">
                    <input
                      type="text"
                      data-testid={`hybrid-timecode-input-${idx}`}
                      aria-label={t('studio:auto.timingFor', { v1: beat.section })}
                      value={beat.timeSegment}
                      onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                      className="min-w-[118px] w-[124px] md:min-w-[96px] md:w-[100px] font-mono text-base md:text-[11px] tabular-nums whitespace-nowrap text-[#7dd3fc] bg-transparent focus:text-[#7dd3fc] focus:outline-none"
                    />
                  </span>
                  <span className="font-mono text-[11px] text-[#7D939E] tabular-nums whitespace-nowrap">
                    {beatWords}w
                  </span>
                  {renderQuickRewriteControl(beat)}
                  {script.timeline.length > 1 && (
                    <button
                      type="button"
                      aria-label={t('studio:auto.remove', { v1: beat.section })}
                      onClick={() => onRemoveBeat(beat.id)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] hover:bg-[#231013] rounded-md cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Split Primary Row: Voiceover Script (Left) + B-Roll Framing & Action (Right, ALWAYS visible) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
                <div className="lg:col-span-6 rounded-lg bg-[#0D1418]/85 border border-[#38bdf8]/25 focus-within:border-[#38bdf8]/70 px-3.5 py-2.5 space-y-2 transition-colors min-w-0 flex flex-col">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`hybrid-vo-${beat.id}`}
                      className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]"
                    >
                      {t('studio:desktopCanvas.voiceoverScript')}
                    </label>
                    <VoiceDictationButton
                      compact
                      subtle
                      label={t('studio:dictation.defaultLabel')}
                      className="[&>button]:min-h-[44px] [&>button]:min-w-[44px] md:[&>button]:min-h-0 md:[&>button]:min-w-0"
                      onTranscript={(spoken) => {
                        const trimmed = spoken.trim();
                        if (!trimmed) return;
                        const current = (beat.spokenScript || beat.voiceover || '').trim();
                        onBeatFieldChange(
                          beat.id,
                          'spokenScript',
                          current ? `${current} ${trimmed}` : trimmed
                        );
                      }}
                    />
                  </div>
                  <AutoResizeTextarea
                    id={`hybrid-vo-${beat.id}`}
                    rows={3}
                    data-testid={`hybrid-vo-textarea-${idx}`}
                    aria-label={t('studio:auto.voiceoverScriptFor', { v1: beat.section })}
                    value={voVal}
                    placeholder={t('studio:desktopCanvas.offCameraVoiceoverReflectionOrNarration')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                    className="w-full flex-1 bg-transparent text-base md:text-[14.5px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none"
                  />
                  {beat.deliveryNote && (
                    <div className="pt-1.5 border-t border-white/[0.06]">
                      <input
                        type="text"
                        aria-label={t('studio:auto.vocalCadenceFor', { v1: beat.section })}
                        value={beat.deliveryNote}
                        onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                        placeholder={t('studio:desktopCanvas.vocalCadenceCue')}
                        className="w-full bg-transparent text-base md:text-[11.5px] italic text-[#9EB1BC] placeholder:text-[#4B606B] focus:text-[#E2EBEE] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="lg:col-span-6 space-y-2.5 min-w-0">
                  <div className="rounded-lg bg-[#0D1418]/80 border border-[#2BB3C0]/25 focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`hybrid-framing-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      {t('studio:desktopCanvas.bRollFramingMovement')}
                    </label>
                    <AutoResizeTextarea
                      id={`hybrid-framing-${beat.id}`}
                      rows={2}
                      data-testid={`hybrid-framing-textarea-${idx}`}
                      aria-label={t('studio:auto.bRollFramingAndMovement', { v1: beat.section })}
                      value={framingVal}
                      placeholder={t('studio:desktopCanvas.closeUpHandsDetailSlowHandheld')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/80 border border-white/[0.08] focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`hybrid-action-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#A2B3BC]"
                    >
                      {t('studio:desktopCanvas.actionLighting')}
                    </label>
                    <AutoResizeTextarea
                      id={`hybrid-action-${beat.id}`}
                      rows={2}
                      data-testid={`hybrid-action-textarea-${idx}`}
                      aria-label={t('studio:auto.actionAndLightingFor', { v1: beat.section })}
                      value={beat.actionAndLighting || ''}
                      placeholder={t('studio:desktopCanvas.physicalProcessUnfoldingInFramePractical')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13px] leading-relaxed text-[#E2EBEE] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  {/* Optional 1-Click 9:16 Reference Frame Slot (Explicit User Trigger Only) */}
                  <StoryboardFrameSlot
                    beat={beat}
                    beatIndex={idx}
                    variant="editor"
                    creditCost={storyboardFrameCreditCost}
                    isGenerating={Boolean(generatingFrameBeatIds?.[beat.id])}
                    error={frameErrorByBeatId?.[beat.id] ?? null}
                    stylePreset={frameStyleByBeatId?.[beat.id] ?? 'photoreal_frame'}
                    onChangeStylePreset={(preset) => onChangeFrameStylePreset?.(beat.id, preset)}
                    onGenerate={(preset) => onGenerateStoryboardFrame?.(beat.id, preset)}
                    onRemove={() => onRemoveStoryboardFrame?.(beat.id)}
                    onOpenLightbox={() => onOpenStoryboardLightbox?.(beat.id)}
                  />
                </div>
              </div>

              {/* Compact Production Strip: Cut / Ambient SFX · On-Screen Text · Director / Edit Note */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`hybrid-audio-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                  >
                    {t('studio:desktopCanvas.cutAmbientSfx')}
                  </label>
                  <AutoResizeTextarea
                    id={`hybrid-audio-${beat.id}`}
                    rows={2}
                    data-testid={`hybrid-audio-textarea-${idx}`}
                    aria-label={t('studio:auto.cutOrAmbientSfxFor', { v1: beat.section })}
                    value={beat.audioOrCutCue || ''}
                    placeholder={t('studio:desktopCanvas.kettleHum18dbUnderVoJ')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7DE3ED] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>

                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#38bdf8]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`hybrid-onscreen-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                  >
                    {t('studio:desktopCanvas.onScreenText')}
                  </label>
                  <AutoResizeTextarea
                    id={`hybrid-onscreen-${beat.id}`}
                    rows={2}
                    data-testid={`hybrid-onscreen-textarea-${idx}`}
                    aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                    value={beat.onScreenText || ''}
                    placeholder={t('studio:desktopCanvas.minimal25WordAnchor')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7dd3fc] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>

                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#34D399]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`hybrid-note-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                  >
                    {t('studio:desktopCanvas.directorEditNote')}
                  </label>
                  <AutoResizeTextarea
                    id={`hybrid-note-${beat.id}`}
                    rows={2}
                    data-testid={`hybrid-note-textarea-${idx}`}
                    aria-label={t('studio:auto.directorOrEditNoteFor', { v1: beat.section })}
                    value={beat.notesOrDeliverable || ''}
                    placeholder={t('studio:desktopCanvas.voMicDistance60fpsBRoll')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>
              </div>

              {renderInlineCustomRewriteDrawer(beat)}
            </article>
          );
        })}

        <div className="pt-1">
          <button
            type="button"
            data-testid="desktop-add-beat-btn"
            onClick={onAddBeat}
            className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#38bdf8]/60 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // DUAL-ROLE DIALOGUE SCRIPT CANVAS (Sprint C4: street_interview, multi-role skit_character)
  // Reuses existing Write | Shoot | Teleprompter tabs cleanly:
  // - Write: side-by-side Dialogue Script (with detected speaker tags) + Camera/Eyeline & Role Setup
  // - Shoot: on-set filming checklist with emerald filmed checkbox + solo batching cues
  // - Teleprompter: clean read with bold color-differentiated speaker tags (HOST:, GUEST:, CLIENT:, EDITOR:)
  // =========================================================================
  if (isDualRoleScript) {
    const totalBeats = script.timeline.length;
    const totalDialogueWords = script.timeline.reduce((sum, b) => sum + computeBeatWordCount(b), 0);
    const filmedCount = script.timeline.filter((b) => Boolean(filmedShotById[b.id])).length;
    const uniqueSpeakers = extractUniqueDialogueSpeakers(script.timeline);
    const batchSpeakerRoles = extractScriptSpeakerRoles(script);
    const isInterviewFormat = script.creativeBrief?.adaptFormatId === 'street_interview';
    const badgeLabel = getDualRoleScriptBadgeLabel(script);
    const cameraFieldLabel = isInterviewFormat
      ? 'Mic & Camera Framing'
      : 'Camera / Eyeline & Role Setup';
    const actionFieldLabel = isInterviewFormat
      ? 'Guest Action & Street Light'
      : 'Wardrobe / Prop Cue & Action';
    const tipFieldLabel = isInterviewFormat
      ? 'Interviewer / Probe Tip'
      : 'Solo / Acting Tip';

    // Tab 3 (Teleprompter): Dialogue Teleprompter with bold color-differentiated speaker tags
    if (canvasMode === 'teleprompter') {
      return (
        <div
          data-testid="desktop-canvas-dual-role-teleprompter"
          className="rounded-xl border border-white/[0.08] bg-[#090F13] p-4 sm:p-6 xl:p-8 space-y-5 sm:space-y-6 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F6]">
                  {t('studio:desktopCanvas.cueCards')}
                </h2>
                <span className="font-mono text-[10.5px] text-[#6EE7B7] tabular-nums">
                  {totalDialogueWords}w · ~{formatDurationClock(scriptTargetSeconds)}
                </span>
                {uniqueSpeakers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {uniqueSpeakers.map((spk) => {
                      const palette = getSpeakerPaletteStyle(spk, uniqueSpeakers);
                      return (
                        <span
                          key={spk}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase tracking-wider border ${palette.tagBg} ${palette.tagBorder} ${palette.tagText}`}
                        >
                          {spk}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              <p className="text-xs text-[#7D939E]">
                {t('studio:desktopCanvas.colorSeparatedSpeakerTurnsSoEvery')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {onStartFilmingMode && (
                <button
                  type="button"
                  data-testid="dual-role-teleprompter-launch-filming-btn"
                  onClick={onStartFilmingMode}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Video className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.launchFilmingMode')}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="dual-role-rehearsal-toggle-btn"
                onClick={onToggleRehearsal}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  showRehearsal
                    ? 'bg-[#38bdf8]/16 text-[#7dd3fc] border-[#38bdf8]/45'
                    : 'bg-[#0D1418] text-[#C6D4DB] border-white/[0.1] hover:border-white/[0.2]'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{showRehearsal ? t('studio:auto.hideTimer') : t('studio:auto.rehearsalTimer')}</span>
              </button>
              <button
                type="button"
                data-testid="dual-role-copy-dialogue-btn"
                onClick={() => void handleCopyDualRoleScript()}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:border-[#2BB3C0]/55 border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedDualRole ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copiedScript')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.copyDialogue')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {showRehearsal && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#0D1418] border border-white/[0.08]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-lg sm:text-xl font-bold tabular-nums text-[#F1F5F6]">
                  {elapsedSeconds}s
                </span>
                <span className="text-xs text-[#7D939E]">
                  {t('studio:desktopCanvas.target')}{scriptTargetSeconds}{t('studio:desktopCanvas.sDialoguePace')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleTimerRunning}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E] transition-colors cursor-pointer"
                >
                  {timerRunning ? (
                    <>
                      <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.stop')}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.start')}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onResetTimer}
                  aria-label={t('studio:desktopCanvas.resetRehearsalTimer')}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#10181D] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div className="space-y-5 max-w-3xl">
            {script.timeline.map((beat, idx) => {
              const rawDialogue = (beat.spokenScript || beat.voiceover || '').trim();
              const turns = parseDialogueSpeakerLines(rawDialogue);
              const framingCue = (beat.cameraAndFraming || beat.visualCue || '').trim();
              const cutCue = (beat.audioOrCutCue || '').trim();
              return (
                <div
                  key={beat.id}
                  data-testid={`dual-role-teleprompter-beat-${idx}`}
                  className="space-y-2 pb-4 border-b border-white/[0.05] last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span className="text-[#7dd3fc] font-semibold tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-[#8CA0AB] uppercase tracking-wider">
                      {stripLeadingBeatNumberPrefix(beat.section)}
                    </span>
                    {beat.timeSegment && (
                      <span className="text-[#5B707B] tabular-nums">{beat.timeSegment}</span>
                    )}
                    {framingCue && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#2BB3C0]/10 border border-[#2BB3C0]/25 text-[10px] text-[#7DE3ED] max-w-full whitespace-normal break-words leading-snug">
                        {framingCue}
                      </span>
                    )}
                  </div>

                  {turns.length > 0 ? (
                    <div className="space-y-2.5">
                      {turns.map((turn, tIdx) => {
                        const palette = turn.speaker
                          ? getSpeakerPaletteStyle(turn.speaker, uniqueSpeakers)
                          : null;
                        return (
                          <p
                            key={`${beat.id}-turn-${tIdx}`}
                            className="text-lg sm:text-[21px] leading-[1.6] text-[#F4F6F8] font-normal tracking-[-0.005em]"
                          >
                            {turn.speaker && palette && (
                              <span
                                data-testid="teleprompter-speaker-tag"
                                className={`inline-flex items-center align-baseline mr-2 px-2 py-0.5 rounded-md border font-mono text-xs sm:text-[13px] font-bold uppercase tracking-wider ${palette.tagBg} ${palette.tagBorder} ${palette.tagText}`}
                              >
                                {turn.speaker}:
                              </span>
                            )}
                            {parseSpokenDeliveryTokens(turn.text).map((tok, tokIdx) =>
                              tok.kind === 'cue' ? (
                                <span
                                  key={tokIdx}
                                  className="inline-block align-baseline mx-1 px-1.5 py-0.5 rounded text-xs font-mono uppercase tracking-wider bg-[#38bdf8]/15 text-[#7dd3fc] border border-[#38bdf8]/30"
                                >
                                  {tok.value}
                                </span>
                              ) : tok.kind === 'emphasis' ? (
                                <strong key={tokIdx} className="font-semibold text-white">
                                  {tok.value}
                                </strong>
                              ) : (
                                <React.Fragment key={tokIdx}>{tok.value}</React.Fragment>
                              )
                            )}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm italic text-[#6D828D]">
                      {t('studio:desktopCanvas.visualSilentReactionBeat')}
                    </p>
                  )}

                  {cutCue && (
                    <p className="text-[11px] font-mono text-[#7D939E]">
                      {t('studio:desktopCanvas.cue')}{' '}{cutCue}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {onOpenVideoEditor && (
            <div className="pt-3 border-t border-white/[0.06] flex justify-end">
              <button
                type="button"
                data-testid="dual-role-open-video-editor-btn"
                onClick={onOpenVideoEditor}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#38C4D1] rounded-lg transition-colors cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.editClipsInVideoEditor')}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      );
    }

    // Tab 2 (Shoot): On-set filming & solo batch-shoot role filter with filmed checkboxes
    if (canvasMode === 'two_column') {
      const normalizedRoleFilter =
        activeDialogueRoleFilter !== 'all' &&
        batchSpeakerRoles.includes(activeDialogueRoleFilter)
          ? activeDialogueRoleFilter
          : 'all';
      const visibleBeats =
        normalizedRoleFilter === 'all'
          ? script.timeline
          : script.timeline.filter((b) => beatContainsSpeakerRole(b, normalizedRoleFilter));

      return (
        <div data-testid="desktop-canvas-dual-role-shoot" className="space-y-3 min-w-0">
          <div className="rounded-lg bg-[#090F13] border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 text-xs min-w-0 truncate">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#6EE7B7] font-semibold truncate">
                  {badgeLabel}
                </span>
                <span aria-hidden="true" className="text-[#2C404C] shrink-0">·</span>
                <span
                  data-testid="dual-role-filmed-counter"
                  className="font-mono text-xs tabular-nums text-[#E2EBEE] whitespace-nowrap shrink-0"
                >
                  {filmedCount}/{totalBeats}{' '}{t('studio:desktopCanvas.filmed2')}
                </span>
                <span aria-hidden="true" className="text-[#2C404C] shrink-0">·</span>
                <span className="font-mono text-xs tabular-nums text-[#9EB1BC] whitespace-nowrap shrink-0">
                  ~{scriptTargetSeconds}s
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {filmedCount > 0 && (
                  <button
                    type="button"
                    data-testid="dual-role-reset-filmed-btn"
                    onClick={resetFilmedForCurrentScript}
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#9EB1BC] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-white/[0.25] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:desktopCanvas.reset')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="dual-role-shoot-copy-btn"
                  onClick={() => void handleCopyDualRoleScript()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedDualRole ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('studio:desktopCanvas.copySheet')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <div
              className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden"
              role="progressbar"
              aria-valuenow={filmedCount}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, totalBeats)}
              aria-label={t('studio:desktopCanvas.dialogueBeatsFilmedProgress')}
            >
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${totalBeats > 0 ? Math.round((filmedCount / totalBeats) * 100) : 0}%` }}
              />
            </div>

            {batchSpeakerRoles.length >= 2 && (
              <div
                role="group"
                aria-label={t('studio:desktopCanvas.batchShootSpeakerRoleFilter')}
                data-testid="dual-role-batch-filter-bar"
                className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.06]"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#7D939E] mr-1">
                  {t('studio:desktopCanvas.batchShoot')}
                </span>
                <button
                  type="button"
                  data-testid="dual-role-filter-all"
                  aria-pressed={normalizedRoleFilter === 'all'}
                  onClick={() => setActiveDialogueRoleFilter('all')}
                  className={`inline-flex items-center min-h-[44px] md:min-h-[28px] px-3 md:px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    normalizedRoleFilter === 'all'
                      ? 'bg-[#E2EBEE] text-[#070B0E] border-[#E2EBEE]'
                      : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6]'
                  }`}
                >
                  {t('studio:desktopCanvas.allBeats')}{totalBeats})
                </button>
                {batchSpeakerRoles.map((role) => {
                  const roleCount = script.timeline.filter((b) =>
                    beatContainsSpeakerRole(b, role)
                  ).length;
                  const isActive = normalizedRoleFilter === role;
                  const palette = getSpeakerPaletteStyle(role, uniqueSpeakers);
                  return (
                    <button
                      key={role}
                      type="button"
                      data-testid={`dual-role-filter-${role.toLowerCase().replace(/\s+/g, '-')}`}
                      aria-pressed={isActive}
                      onClick={() => setActiveDialogueRoleFilter(role)}
                      className={`inline-flex items-center min-h-[44px] md:min-h-[28px] px-3 md:px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? `${palette.tagBg} ${palette.tagBorder} ${palette.tagText} ring-1 ring-current/40`
                          : 'bg-[#0D1418] text-[#9EB1BC] border-white/[0.1] hover:text-[#F1F5F6]'
                      }`}
                    >
                      {role}{' '}{t('studio:desktopCanvas.only')}{roleCount})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            data-testid="dual-role-shoot-desktop-header"
            className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 rounded-lg bg-[#090F13] border border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]"
          >
            <div className="col-span-6 text-[#2BB3C0]">{cameraFieldLabel}{' '}{t('studio:desktopCanvas.action')}</div>
            <div className="col-span-6 text-[#7dd3fc]">{t('studio:desktopCanvas.dialogueCueTiming')}{' '}{tipFieldLabel}</div>
          </div>

          {visibleBeats.map((beat) => {
            const idx = script.timeline.findIndex((b) => b.id === beat.id);
            const isFilmed = Boolean(filmedShotById[beat.id]);
            const isFocused = focusedBeatId === beat.id;
            const framingVal = beat.cameraAndFraming || beat.visualCue || '';
            const dialogueVal = beat.spokenScript || beat.voiceover || '';
            const turns = parseDialogueSpeakerLines(dialogueVal);
            return (
              <article
                key={beat.id}
                data-beat-id={beat.id}
                data-beat-index={idx + 1}
                data-testid={`dual-role-shoot-row-${idx}`}
                onFocus={() => onFocusBeatIndex?.(idx)}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors min-w-0 ${
                  isFilmed
                    ? 'bg-[#091513] border-emerald-500/35'
                    : isFocused
                      ? 'bg-[#090F13] border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                      : 'bg-[#090F13] border-white/[0.08] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06] min-w-0">
                  <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isFilmed}
                      aria-label={t('studio:auto.markBeatAsFilmed', { v1: idx + 1 })}
                      data-testid={`dual-role-filmed-checkbox-${idx}`}
                      onClick={() => toggleFilmedShot(beat.id)}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] rounded-md border transition-colors cursor-pointer shrink-0 ${
                        isFilmed
                          ? 'bg-emerald-500 border-emerald-400 text-[#04120E]'
                          : 'bg-[#0D1418] border-white/[0.16] text-transparent hover:border-[#2BB3C0]/60'
                      }`}
                    >
                      <Check className="w-4 h-4 md:w-3.5 md:h-3.5" strokeWidth={3} aria-hidden="true" />
                    </button>
                    <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-[#2BB3C0]/12 border border-[#2BB3C0]/30 font-mono text-[11px] tabular-nums text-[#7DE3ED] font-semibold shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        isFilmed ? 'line-through text-[#6EE7B7]/80' : 'text-[#F1F5F6]'
                      }`}
                    >
                      {stripLeadingBeatNumberPrefix(beat.section)}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[#7dd3fc] shrink-0">
                    {beat.timeSegment}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 min-w-0">
                  <div className="md:col-span-6 space-y-2.5 min-w-0">
                    <div className="space-y-1">
                      <label
                        htmlFor={`dual-shoot-framing-${beat.id}`}
                        className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                      >
                        {cameraFieldLabel}
                      </label>
                      <AutoResizeTextarea
                        id={`dual-shoot-framing-${beat.id}`}
                        rows={2}
                        value={framingVal}
                        onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                        className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#F4F6F8] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={`dual-shoot-action-${beat.id}`}
                        className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#A2B3BC]"
                      >
                        {actionFieldLabel}
                      </label>
                      <AutoResizeTextarea
                        id={`dual-shoot-action-${beat.id}`}
                        rows={2}
                        value={beat.actionAndLighting || ''}
                        onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                        className="w-full px-3 py-2 text-base md:text-[13px] leading-relaxed text-[#E2EBEE] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-6 space-y-2.5 min-w-0">
                    <div className="rounded-lg bg-[#0D1418] border border-white/[0.08] px-3 py-2 space-y-1.5">
                      <span className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]">
                        {normalizedRoleFilter === 'all' ? t('studio:auto.dialogueCue') : t('studio:auto.lines', { v1: normalizedRoleFilter })}
                      </span>
                      {turns.length > 0 ? (
                        <div className="space-y-1">
                          {turns.map((turn, tIdx) => {
                            const palette = turn.speaker
                              ? getSpeakerPaletteStyle(turn.speaker, uniqueSpeakers)
                              : null;
                            const isOtherRole =
                              normalizedRoleFilter !== 'all' &&
                              turn.speaker?.toUpperCase() !== normalizedRoleFilter.toUpperCase();
                            return (
                              <p
                                key={`${beat.id}-shoot-turn-${tIdx}`}
                                className={`text-xs leading-relaxed transition-opacity ${
                                  isOtherRole ? 'opacity-40 text-[#9EB1BC]' : 'text-[#F4F6F8] font-medium'
                                }`}
                              >
                                {turn.speaker && palette && (
                                  <span className={`font-mono font-bold mr-1.5 ${palette.tagText}`}>
                                    {turn.speaker}:
                                  </span>
                                )}
                                {turn.text}
                              </p>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs italic text-[#6D828D]">{t('studio:desktopCanvas.noSpokenDialogue')}</p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`dual-shoot-audio-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                        >
                          {t('studio:desktopCanvas.cutTimingSfx')}
                        </label>
                        <AutoResizeTextarea
                          id={`dual-shoot-audio-${beat.id}`}
                          rows={2}
                          value={beat.audioOrCutCue || ''}
                          onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs font-mono leading-relaxed text-[#7DE3ED] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/60"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor={`dual-shoot-note-${beat.id}`}
                          className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                        >
                          {tipFieldLabel}
                        </label>
                        <AutoResizeTextarea
                          id={`dual-shoot-note-${beat.id}`}
                          rows={2}
                          value={beat.notesOrDeliverable || ''}
                          onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                          className="w-full px-2.5 py-2 text-base md:text-xs leading-relaxed text-[#A7F3D0] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#34D399]/60"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          <div className="pt-1">
            <button
              type="button"
              data-testid="desktop-add-beat-btn"
              onClick={onAddBeat}
              className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>
      );
    }

    // Tab 1 (Write): Side-by-side Dialogue Script + Camera/Eyeline & Role Setup
    return (
      <div data-testid="desktop-canvas-dual-role-write" className="space-y-3.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#090F13] border border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <span
              data-testid="dual-role-canvas-badge"
              className="font-mono text-[11px] uppercase tracking-wider text-[#99F6E4] font-semibold"
            >
              {badgeLabel}
            </span>
            <span aria-hidden="true" className="text-[#2C404C]">·</span>
            <span className="font-mono text-xs tabular-nums text-[#CBD5E1]">
              {t('studio:plurals.beatsWordsDuration', {
                count: totalBeats,
                words: totalDialogueWords,
                seconds: scriptTargetSeconds,
              })}
            </span>
            {uniqueSpeakers.length > 0 && (
              <>
                <span aria-hidden="true" className="text-[#2C404C] hidden sm:inline">·</span>
                <div className="hidden sm:flex items-center gap-1.5">
                  {uniqueSpeakers.map((spk) => {
                    const palette = getSpeakerPaletteStyle(spk, uniqueSpeakers);
                    return (
                      <span
                        key={spk}
                        data-testid="dual-role-speaker-legend-chip"
                        className={`inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase tracking-wider border ${palette.tagBg} ${palette.tagBorder} ${palette.tagText}`}
                      >
                        {spk}
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            data-testid="dual-role-write-copy-btn"
            onClick={() => void handleCopyDualRoleScript()}
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 md:py-1 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F5F6] bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 rounded-md transition-colors cursor-pointer"
          >
            {copiedDualRole ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.copiedScript')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.copyDialogueSheet')}</span>
              </>
            )}
          </button>
        </div>

        {script.timeline.map((beat, idx) => {
          const isFocused = focusedBeatId === beat.id;
          const dialogueVal = beat.spokenScript || beat.voiceover || '';
          const framingVal = beat.cameraAndFraming || beat.visualCue || '';
          const beatWords = computeBeatWordCount(beat);
          const beatSpeakers = Array.from(
            new Set(
              parseDialogueSpeakerLines(dialogueVal)
                .map((t) => t.speaker)
                .filter((s): s is string => Boolean(s))
            )
          );

          return (
            <article
              key={beat.id}
              data-beat-id={beat.id}
              data-beat-index={idx + 1}
              data-testid={`dual-role-beat-card-${idx}`}
              onFocus={() => onFocusBeatIndex?.(idx)}
              className={`rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors min-w-0 ${
                isFocused
                  ? 'bg-[#090F13] border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                  : 'bg-[#090F13] border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
              {/* Beat Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06] min-w-0">
                <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                  <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-[#2BB3C0]/14 border border-[#2BB3C0]/35 font-mono text-[11px] tabular-nums text-[#99F6E4] font-semibold shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    aria-label={t('studio:auto.beatTitle', { v1: idx + 1 })}
                    value={stripLeadingBeatNumberPrefix(beat.section)}
                    onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                    className="flex-1 min-w-0 bg-transparent text-base md:text-xs font-semibold tracking-wide text-[#F1F5F6] focus:outline-none border-b border-transparent focus:border-[#2BB3C0]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 max-w-full sm:shrink-0">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#0D1418] border border-white/[0.08]">
                    <input
                      type="text"
                      aria-label={t('studio:auto.timeRangeFor', { v1: beat.section })}
                      value={beat.timeSegment}
                      onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                      className="min-w-[100px] w-[108px] md:min-w-[96px] md:w-[100px] font-mono text-base md:text-[11px] tabular-nums whitespace-nowrap text-[#7dd3fc] bg-transparent focus:text-[#7dd3fc] focus:outline-none"
                    />
                  </span>
                  <span className="font-mono text-[11px] text-[#7D939E] tabular-nums whitespace-nowrap">
                    {beatWords}w
                  </span>
                  {renderQuickRewriteControl(beat)}
                  {script.timeline.length > 1 && (
                    <button
                      type="button"
                      aria-label={t('studio:auto.remove', { v1: beat.section })}
                      onClick={() => onRemoveBeat(beat.id)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] hover:bg-[#231013] rounded-md cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Primary Split Row: Dialogue Script (Left) + Camera / Eyeline & Role Setup (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
                <div className="lg:col-span-6 rounded-lg bg-[#0D1418]/85 border border-[#38bdf8]/25 focus-within:border-[#38bdf8]/70 px-3.5 py-2.5 space-y-2 transition-colors min-w-0 flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label
                        htmlFor={`dual-dialogue-${beat.id}`}
                        className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#7dd3fc]"
                      >
                        {t('studio:desktopCanvas.dialogueScript')}
                      </label>
                      {beatSpeakers.map((spk) => {
                        const palette = getSpeakerPaletteStyle(spk, uniqueSpeakers);
                        return (
                          <span
                            key={`${beat.id}-badge-${spk}`}
                            data-testid="dual-role-beat-speaker-tag"
                            className={`inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold uppercase tracking-wider border ${palette.tagBg} ${palette.tagBorder} ${palette.tagText}`}
                          >
                            {spk}
                          </span>
                        );
                      })}
                    </div>
                    <VoiceDictationButton
                      compact
                      subtle
                      label={t('studio:dictation.defaultLabel')}
                      className="[&>button]:min-h-[44px] [&>button]:min-w-[44px] md:[&>button]:min-h-0 md:[&>button]:min-w-0"
                      onTranscript={(spoken) => {
                        const trimmed = spoken.trim();
                        if (!trimmed) return;
                        const current = (beat.spokenScript || beat.voiceover || '').trim();
                        onBeatFieldChange(
                          beat.id,
                          'spokenScript',
                          current ? `${current}\n${trimmed}` : trimmed
                        );
                      }}
                    />
                  </div>
                  <AutoResizeTextarea
                    id={`dual-dialogue-${beat.id}`}
                    rows={3}
                    data-testid={`dual-role-dialogue-textarea-${idx}`}
                    aria-label={t('studio:auto.dialogueScriptFor', { v1: beat.section })}
                    value={dialogueVal}
                    placeholder={
                      isInterviewFormat
                        ? t('studio:auto.hostBoldQuestionGuestHonest')
                        : t('studio:auto.clientCanWeTweakOne')
                    }
                    onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                    className="w-full flex-1 bg-transparent text-base md:text-[14px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none whitespace-pre-wrap"
                  />
                  {beat.deliveryNote && (
                    <div className="pt-1.5 border-t border-white/[0.06]">
                      <input
                        type="text"
                        aria-label={t('studio:auto.performanceCadenceFor', { v1: beat.section })}
                        value={beat.deliveryNote}
                        onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                        placeholder={t('studio:desktopCanvas.deliveryActingCadence')}
                        className="w-full bg-transparent text-base md:text-[11.5px] italic text-[#9EB1BC] placeholder:text-[#4B606B] focus:text-[#E2EBEE] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="lg:col-span-6 space-y-2.5 min-w-0">
                  <div className="rounded-lg bg-[#0D1418]/80 border border-[#2BB3C0]/25 focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`dual-framing-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      {cameraFieldLabel}
                    </label>
                    <AutoResizeTextarea
                      id={`dual-framing-${beat.id}`}
                      rows={2}
                      data-testid={`dual-role-framing-textarea-${idx}`}
                      aria-label={`${cameraFieldLabel} for ${beat.section}`}
                      value={framingVal}
                      placeholder={
                        isInterviewFormat
                          ? t('studio:auto.handheldStreetTwoShotTight')
                          : t('studio:auto.lockedTripodRoleALooking')
                      }
                      onChange={(e) => onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/80 border border-white/[0.08] focus-within:border-[#2BB3C0]/70 px-3 py-2.5 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`dual-action-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#A2B3BC]"
                    >
                      {actionFieldLabel}
                    </label>
                    <AutoResizeTextarea
                      id={`dual-action-${beat.id}`}
                      rows={2}
                      data-testid={`dual-role-action-textarea-${idx}`}
                      aria-label={`${actionFieldLabel} for ${beat.section}`}
                      value={beat.actionAndLighting || ''}
                      placeholder={
                        isInterviewFormat
                          ? t('studio:auto.guestPausesMidLaughWarm')
                          : t('studio:auto.hoodieOnForEditorSunglasses')
                      }
                      onChange={(e) => onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)}
                      className="w-full bg-transparent text-base md:text-[13px] leading-relaxed text-[#E2EBEE] placeholder:text-[#4B606B] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Compact Production Strip: Cut / Timing / SFX · On-Screen Text · Interviewer / Acting Tip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`dual-audio-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7DE3ED]"
                  >
                    {t('studio:desktopCanvas.cutTimingSfx')}
                  </label>
                  <AutoResizeTextarea
                    id={`dual-audio-${beat.id}`}
                    rows={2}
                    data-testid={`dual-role-audio-textarea-${idx}`}
                    aria-label={t('studio:auto.cutOrTimingCueFor', { v1: beat.section })}
                    value={beat.audioOrCutCue || ''}
                    placeholder={t('studio:desktopCanvas.n05sDeadpanPauseHardSnap')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7DE3ED] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>

                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#38bdf8]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`dual-onscreen-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                  >
                    {t('studio:desktopCanvas.onScreenText')}
                  </label>
                  <AutoResizeTextarea
                    id={`dual-onscreen-${beat.id}`}
                    rows={2}
                    data-testid={`dual-role-onscreen-textarea-${idx}`}
                    aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                    value={beat.onScreenText || ''}
                    placeholder={t('studio:desktopCanvas.shortBoldHookOrSceneLabel')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs font-mono leading-relaxed text-[#7dd3fc] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>

                <div className="rounded-lg bg-[#0D1418]/55 border border-white/[0.06] focus-within:border-[#34D399]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                  <label
                    htmlFor={`dual-note-${beat.id}`}
                    className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                  >
                    {tipFieldLabel}
                  </label>
                  <AutoResizeTextarea
                    id={`dual-note-${beat.id}`}
                    rows={2}
                    data-testid={`dual-role-note-textarea-${idx}`}
                    aria-label={`${tipFieldLabel} for ${beat.section}`}
                    value={beat.notesOrDeliverable || ''}
                    placeholder={
                      isInterviewFormat
                        ? t('studio:auto.holdMic2sLongerTo')
                        : t('studio:auto.batchFilmAllRoleA')
                    }
                    onChange={(e) => onBeatFieldChange(beat.id, 'notesOrDeliverable', e.target.value)}
                    className="w-full bg-transparent text-base md:text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#4B606B] focus:outline-none"
                  />
                </div>
              </div>

              {renderInlineCustomRewriteDrawer(beat)}
            </article>
          );
        })}

        <div className="pt-1">
          <button
            type="button"
            data-testid="desktop-add-beat-btn"
            onClick={onAddBeat}
            className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        </div>
      </div>
    );
  }

  // Mode 3: Clean Read / Teleprompter (Sentence-by-Sentence Breath Lines + Eyeline Focus Band)
  if (canvasMode === 'teleprompter') {
    const blocks = compileTeleprompterBlocks(script.timeline, script.full_spoken_script);
    const cueLines = teleprompterCueLines;
    const safeActiveIdx =
      cueLines.length > 0 ? Math.max(0, Math.min(activeTeleprompterLineIdx, cueLines.length - 1)) : 0;

    return (
      <div
        data-testid="desktop-canvas-teleprompter"
        className="rounded-xl border border-white/[0.09] bg-[#111215] p-4 sm:p-6 xl:p-8 space-y-5 sm:space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.09]">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#f7f8f8]">
                {t('studio:desktopCanvas.cleanReadTeleprompter')}
              </h2>
              <span className="font-mono text-[10.5px] text-[#38bdf8] tabular-nums">
                {t('studio:plurals.beatsLinesDuration', {
                  beats: blocks.length,
                  lines: cueLines.length,
                  duration: formatDurationClock(scriptTargetSeconds),
                })}
              </span>
            </div>
            <p className="text-xs text-[#8a8f98]">
              {t('studio:desktopCanvas.breathPacedSingleSentenceLinesWith')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {onStartFilmingMode && (
              <button
                type="button"
                data-testid="teleprompter-launch-filming-btn"
                onClick={onStartFilmingMode}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Video className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.launchFilmingMode')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="teleprompter-rehearsal-toggle-btn"
              onClick={onToggleRehearsal}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                showRehearsal
                  ? 'bg-[#38bdf8]/12 text-[#38bdf8] border-[#38bdf8]/40'
                  : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.1] hover:border-white/[0.22]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{showRehearsal ? t('studio:auto.hideTimer') : t('studio:auto.rehearsalTimer')}</span>
            </button>
            <button
              type="button"
              data-testid="teleprompter-copy-full-btn"
              onClick={() => void handleCopyFullSpoken()}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 text-xs font-medium text-[#f7f8f8] bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedFullSpoken ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.copiedFullScript')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('studio:desktopCanvas.copySpoken')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Eyeline Focus Stepper Bar */}
        {cueLines.length > 0 && (
          <div
            data-testid="teleprompter-eyeline-focus-band"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#08090a] border border-white/[0.09] px-3.5 py-2.5"
          >
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="inline-block w-2 h-2 rounded-full bg-[#38bdf8] shrink-0" aria-hidden="true" />
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#38bdf8] shrink-0">
                {t('studio:desktopCanvas.eyelineFocus')}
              </span>
              <span className="font-mono text-[11px] text-[#8a8f98] tabular-nums truncate">
                {t('studio:desktopCanvas.line')}{' '}{safeActiveIdx + 1} / {cueLines.length} · ~{cueLines[safeActiveIdx]?.estSeconds}s
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="teleprompter-prev-line-btn"
                disabled={safeActiveIdx <= 0}
                onClick={() => setActiveTeleprompterLineIdx((prev) => Math.max(0, prev - 1))}
                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[32px] px-3 rounded-lg border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:desktopCanvas.prevLine')}</span>
              </button>
              <button
                type="button"
                data-testid="teleprompter-next-line-btn"
                disabled={safeActiveIdx >= cueLines.length - 1}
                onClick={() =>
                  setActiveTeleprompterLineIdx((prev) => Math.min(cueLines.length - 1, prev + 1))
                }
                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[32px] px-3 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <span>{t('studio:desktopCanvas.nextLine')}</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {showRehearsal && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#08090a] border border-white/[0.09] px-4 py-3">
            <div className="font-mono text-lg font-medium tabular-nums text-[#f7f8f8]">
              {elapsedSeconds}s{' '}
              <span className="text-xs text-[#8a8f98]">/ ~{scriptTargetSeconds}{t('studio:desktopCanvas.sTarget')}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleTimerRunning}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg cursor-pointer"
              >
                {timerRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{timerRunning ? t('studio:filmingMode.pause') : t('studio:auto.startRead')}</span>
              </button>
              <button
                type="button"
                onClick={onResetTimer}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[32px] px-3 text-xs text-[#d0d6e0] border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t('studio:desktopCanvas.reset')}</span>
              </button>
            </div>
          </div>
        )}

        {cueLines.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#8a8f98]">
            {t('studio:desktopCanvas.noSpokenLinesDraftedYetSwitch')}
          </p>
        ) : (
          <div data-testid="teleprompter-cue-list" className="space-y-4 max-w-2xl">
            {cueLines.map((cue, idx) => {
              const isNewBeat = idx === 0 || cueLines[idx - 1].beatIndex !== cue.beatIndex;
              const isActive = idx === safeActiveIdx;
              const isAdjacent = Math.abs(idx - safeActiveIdx) === 1;
              const tokens = parseSpokenDeliveryTokens(cue.text);

              return (
                <div key={cue.id} className={isNewBeat && idx > 0 ? 'pt-4 border-t border-white/[0.08]' : ''}>
                  {isNewBeat && (
                    <div className="mb-2.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#8a8f98] tabular-nums">
                      <span className="text-[#38bdf8] font-semibold">
                        {String(cue.beatIndex + 1).padStart(2, '0')} · {cue.beatLabel}
                      </span>
                      {cue.timeSegment && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">{cue.timeSegment}</span>
                        </>
                      )}
                      {cue.deliveryNote && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#22c55e]">{cue.deliveryNote}</span>
                        </>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid={`teleprompter-cue-line-${idx}`}
                    data-active={isActive ? 'true' : 'false'}
                    onClick={() => setActiveTeleprompterLineIdx(idx)}
                    className={`w-full text-left rounded-xl px-4 py-3 border-l-2 transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#38bdf8] bg-[#191a1f] text-[#f7f8f8] opacity-100'
                        : isAdjacent
                          ? 'border-white/[0.12] bg-transparent text-[#d0d6e0] opacity-65 hover:opacity-95'
                          : 'border-white/[0.07] bg-transparent text-[#d0d6e0] opacity-40 hover:opacity-85'
                    }`}
                  >
                    <p className="text-lg sm:text-xl leading-[1.75] font-normal tracking-[-0.005em]">
                      {tokens.map((tok, tIdx) =>
                        tok.kind === 'cue' ? (
                          <span
                            key={tIdx}
                            className="inline-flex items-center align-middle mx-1 px-1.5 py-0.5 rounded bg-[#38bdf8]/12 border border-[#38bdf8]/35 font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#38bdf8]"
                          >
                            {tok.value}
                          </span>
                        ) : tok.kind === 'emphasis' ? (
                          <strong key={tIdx} className="text-[#38bdf8] font-semibold">
                            {tok.value}
                          </strong>
                        ) : (
                          <React.Fragment key={tIdx}>{tok.value}</React.Fragment>
                        )
                      )}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {onOpenVideoEditor && (
          <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[#8a8f98]">
              {t('studio:desktopCanvas.doneFilmingCutDeadAirAdd')}
            </span>
            <button
              type="button"
              data-testid="teleprompter-open-video-editor-btn"
              onClick={onOpenVideoEditor}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 py-2 md:py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.24] border border-white/[0.12] text-xs font-semibold text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
              <span>{t('studio:desktopCanvas.doneFilmingOpenInVideoEditor')}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  }

  // Mode 2: Shoot Sheet (Full production cue card on mobile < md, 2-col table on md+)
  if (canvasMode === 'two_column') {
    return (
      <div data-testid="desktop-canvas-two-column" className="space-y-3 min-w-0">
        <div
          data-testid="shot-sheet-desktop-header"
          className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 rounded-lg bg-[#090F13] border border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]"
        >
          <div className="col-span-6 text-[#38bdf8]">{t('studio:desktopCanvas.spokenLineVerbatim')}</div>
          <div className="col-span-6 text-[#2BB3C0]">{t('studio:desktopCanvas.shotVisualDeliverySfxOnScreen')}</div>
        </div>

        {script.timeline.map((beat, idx) => {
          const spokenVal = beat.spokenScript || beat.voiceover || '';
          const visualVal = beat.visualCue || beat.cameraAndFraming || '';
          const isFocused = focusedBeatId === beat.id;
          return (
            <article
              key={beat.id}
              data-beat-id={beat.id}
              data-beat-index={idx + 1}
              data-testid={`desktop-shoot-row-${idx}`}
              onFocus={() => onFocusBeatIndex?.(idx)}
              className={`rounded-xl border bg-[#090F13] p-3.5 sm:p-4 space-y-3 transition-colors min-w-0 ${
                isFocused
                  ? 'border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                  : 'border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06] min-w-0">
                <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                  <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-white/[0.05] border border-white/[0.08] font-mono text-[11px] tabular-nums text-[#38bdf8] font-semibold shrink-0">
                    <span className="md:hidden mr-0.5 text-[#8CA0AB]">#</span>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    size={1}
                    aria-label={t('studio:auto.beatLabel', { v1: idx + 1 })}
                    value={beat.section}
                    onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                    className="w-full min-w-0 flex-1 text-xs font-semibold uppercase tracking-wider text-[#38bdf8] bg-transparent border-b border-transparent hover:border-white/[0.12] focus:border-[#38bdf8] focus:outline-none truncate"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-full">
                  <input
                    type="text"
                    data-testid={`shoot-timecode-input-${idx}`}
                    aria-label={t('studio:auto.timecodeFor', { v1: beat.section })}
                    value={beat.timeSegment}
                    onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                    className="font-mono text-xs md:text-[11px] tabular-nums whitespace-nowrap text-[#CBD5E1] bg-[#0D1418] border border-white/[0.1] rounded-md px-2.5 py-1.5 md:py-0.5 min-w-[148px] w-[152px] md:min-w-[116px] md:w-[118px] focus:outline-none focus:border-[#2BB3C0]"
                  />
                  {renderQuickRewriteControl(beat)}
                  {script.timeline.length > 1 && (
                    <button
                      type="button"
                      aria-label={t('studio:auto.remove', { v1: beat.section })}
                      onClick={() => onRemoveBeat(beat.id)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] rounded-md cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start min-w-0">
                <div className="md:col-span-6 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`shot-spoken-${beat.id}`}
                      className="md:hidden block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                    >
                      {t('studio:desktopCanvas.spokenScript')}
                    </label>
                  </div>
                  <AutoResizeTextarea
                    id={`shot-spoken-${beat.id}`}
                    rows={3}
                    aria-label={t('studio:auto.spokenLineFor', { v1: beat.section })}
                    value={spokenVal}
                    placeholder={t('studio:desktopCanvas.exactSpokenDialogue')}
                    onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                    className="w-full px-3 py-2 text-[14px] leading-relaxed text-[#F4F6F8] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]/70"
                  />
                </div>
                <div className="md:col-span-6 space-y-2.5 min-w-0">
                  <div className="space-y-1">
                    <label
                      htmlFor={`shot-visual-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      {t('studio:desktopCanvas.visualShot')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-visual-${beat.id}`}
                      rows={2}
                      data-testid={`shoot-visual-textarea-${idx}`}
                      aria-label={t('studio:auto.visualShotFor', { v1: beat.section })}
                      value={visualVal}
                      placeholder={t('studio:desktopCanvas.cameraFramingBRollShotOr')}
                      onChange={(e) => onBeatFieldChange(beat.id, 'visualCue', e.target.value)}
                      className="w-full px-3 py-2 text-[13px] leading-relaxed text-[#CBD5E1] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`shot-delivery-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/90"
                    >
                      {t('studio:desktopCanvas.delivery')}
                    </label>
                    <AutoResizeTextarea
                      id={`shot-delivery-${beat.id}`}
                      rows={2}
                      data-testid={`shoot-delivery-textarea-${idx}`}
                      aria-label={t('studio:auto.deliveryNoteFor', { v1: beat.section })}
                      value={beat.deliveryNote || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                      placeholder={t('studio:desktopCanvas.tonePacePauseOrEnergyCue')}
                      className="w-full px-3 py-2 text-[13px] leading-relaxed text-[#A7F3D0] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#34D399]/60"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1 min-w-0">
                      <label
                        htmlFor={`shot-sfx-${beat.id}`}
                        className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                      >
                        {t('studio:desktopCanvas.sfxCut')}
                      </label>
                      <AutoResizeTextarea
                        id={`shot-sfx-${beat.id}`}
                        rows={2}
                        data-testid={`shoot-sfx-textarea-${idx}`}
                        aria-label={t('studio:auto.sfxOrCutCueFor', { v1: beat.section })}
                        value={beat.audioOrCutCue || ''}
                        onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                        placeholder={t('studio:desktopCanvas.whooshRiserOrHardCut')}
                        className="w-full px-2.5 py-2 text-xs leading-relaxed font-mono text-[#7DE3ED] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/60"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <label
                        htmlFor={`shot-onscreen-${beat.id}`}
                        className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                      >
                        {t('studio:desktopCanvas.onScreen')}
                      </label>
                      <AutoResizeTextarea
                        id={`shot-onscreen-${beat.id}`}
                        rows={2}
                        data-testid={`shoot-onscreen-textarea-${idx}`}
                        aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                        value={beat.onScreenText || ''}
                        onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                        placeholder={t('studio:desktopCanvas.onScreenTextOverlay')}
                        className="w-full px-2.5 py-2 text-xs leading-relaxed font-mono text-[#7dd3fc] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]/60"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {renderInlineCustomRewriteDrawer(beat)}
            </article>
          );
        })}

        <div className="pt-1">
          <button
            type="button"
            data-testid="desktop-add-beat-btn"
            onClick={onAddBeat}
            className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{addButtonLabel}</span>
          </button>
        </div>
      </div>
    );
  }

  // Mode 1 (Default): Write — Clean Distraction-Free Spoken Script (+ collapsible per-beat Production cues)
  return (
    <div data-testid="desktop-canvas-spoken" className="space-y-3.5 min-w-0">
      {script.timeline.map((beat, idx) => {
        const spokenVal = beat.spokenScript || beat.voiceover || '';
        const beatWords = computeBeatWordCount(beat);
        const beatPace = beatPaceById.get(beat.id);
        const paceCategory = beatPace?.paceCategory ?? 'empty';
        const paceBadgeLabel =
          paceCategory === 'slow'
            ? t('studio:auto.slow')
            : paceCategory === 'on_pace'
              ? t('studio:auto.onPace')
              : paceCategory === 'fast'
                ? t('studio:auto.fast')
                : '';
        const isFocused = focusedBeatId === beat.id;
        const cuesExpanded = Boolean(expandedCuesByBeatId[beat.id]);
        const filledCuesCount = countFilledProductionCues(beat);
        const spokenSentenceLines = splitIntoSpokenSentences(spokenVal);
        const canSplitDenseParagraph = isDenseUnformattedBeat(spokenVal);
        const isEditingText = Boolean(editingBeatIds[beat.id]) || !spokenVal.trim();
        const injectedForBeat =
          rhythmReviewReport?.scriptId === script.id
            ? rhythmReviewReport.byBeatId[beat.id] || []
            : [];

        return (
          <article
            key={beat.id}
            data-beat-id={beat.id}
            data-beat-index={idx + 1}
            data-testid={`desktop-beat-card-${idx}`}
            onFocus={() => onFocusBeatIndex?.(idx)}
            className={`rounded-xl border bg-[#111215] p-3.5 sm:p-5 space-y-3 transition-colors min-w-0 ${
              isFocused
                ? 'border-[#38bdf8]/70'
                : 'border-white/[0.09] hover:border-white/[0.16]'
            }`}
          >
            {/* Crisp Beat Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 pb-2.5 border-b border-white/[0.07] min-w-0">
              <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#191a1f] border border-white/[0.09] font-mono text-[11px] tabular-nums text-[#38bdf8] font-semibold shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <input
                  type="text"
                  size={1}
                  data-testid={`desktop-beat-section-input-${idx}`}
                  aria-label={t('studio:auto.beatSectionName', { v1: idx + 1 })}
                  value={beat.section}
                  onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                  className="w-full min-w-0 flex-1 text-base md:text-xs font-semibold uppercase tracking-[0.07em] text-[#f7f8f8] bg-transparent border-b border-transparent hover:border-white/[0.16] focus:border-[#38bdf8] focus:outline-none truncate"
                />
              </div>

              <div className="flex flex-wrap items-center justify-start sm:justify-end gap-1.5 min-w-0 max-w-full">
                <span
                  data-testid={`desktop-beat-duration-pill-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2 py-1 md:py-0.5 rounded-md bg-[#191a1f] border border-white/[0.09] shrink-0"
                >
                  <input
                    type="text"
                    data-testid={`write-timecode-input-${idx}`}
                    aria-label={t('studio:auto.timeSegmentFor', { v1: beat.section })}
                    value={beat.timeSegment}
                    onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                    className="min-w-[136px] w-[144px] md:min-w-[106px] md:w-[108px] font-mono text-base md:text-[11px] tabular-nums whitespace-nowrap text-[#d0d6e0] bg-transparent focus:text-[#f7f8f8] focus:outline-none"
                  />
                  <span aria-hidden="true" className="text-[#8a8f98] text-[11px]">
                    ·
                  </span>
                  <span
                    data-testid={`desktop-beat-pace-badge-${idx}`}
                    data-pace-category={paceCategory}
                    className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                      paceCategory === 'fast'
                        ? 'text-[#38bdf8]'
                        : paceCategory === 'on_pace'
                          ? 'text-[#d0d6e0]'
                          : 'text-[#8a8f98]'
                    }`}
                  >
                    {beatWords}w{beatPace ? ` · ~${beatPace.estimatedSeconds}s` : ''}
                    {paceBadgeLabel ? ` ${paceBadgeLabel}` : ''}
                  </span>
                </span>
                {spokenVal.trim() && (
                  <button
                    type="button"
                    data-testid={`beat-edit-mode-btn-${idx}`}
                    onClick={() => {
                      if (!isEditingText && canSplitDenseParagraph) {
                        onBeatFieldChange(
                          beat.id,
                          'spokenScript',
                          formatBeatForReadability(spokenVal)
                        );
                      }
                      setEditingBeatIds((prev) => ({ ...prev, [beat.id]: !isEditingText }));
                    }}
                    className={`inline-flex items-center gap-1 min-h-[44px] md:min-h-[28px] px-2.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isEditingText
                        ? 'bg-[#38bdf8]/12 border-[#38bdf8]/40 text-[#38bdf8]'
                        : 'bg-[#191a1f] border-white/[0.1] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.2]'
                    }`}
                  >
                    <span>{isEditingText ? t('studio:filmingMode.done') : t('studio:auto.editText')}</span>
                  </button>
                )}
                {canSplitDenseParagraph && (
                  <button
                    type="button"
                    data-testid={`beat-split-sentences-btn-${idx}`}
                    onClick={() =>
                      onBeatFieldChange(
                        beat.id,
                        'spokenScript',
                        formatBeatForReadability(spokenVal, { force: true })
                      )
                    }
                    className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[28px] px-2.5 rounded-md border border-[#38bdf8]/35 bg-[#38bdf8]/10 hover:bg-[#38bdf8]/18 text-[11px] font-medium text-[#38bdf8] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{t('studio:desktopCanvas.splitBySentence')}</span>
                  </button>
                )}
                {renderQuickRewriteControl(beat)}
                <VoiceDictationButton
                  iconOnly
                  subtle
                  label={t('studio:auto.dictateSpokenLinesFor', { v1: beat.section })}
                  onTranscript={(spoken) => {
                    const next = spokenVal.trim() ? `${spokenVal.trim()}\n\n${spoken}` : spoken;
                    onBeatFieldChange(beat.id, 'spokenScript', next);
                  }}
                />
                {script.timeline.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('studio:auto.removeBeat', { v1: beat.section })}
                    onClick={() => onRemoveBeat(beat.id)}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#8a8f98] hover:text-[#fb7185] hover:bg-[#fb7185]/12 rounded-md cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Spoken Script Front-and-Center: Breath-Paced Sentence-by-Sentence View OR Seamless Direct Edit */}
            <div className="space-y-2">
              {!isEditingText ? (
                <div
                  data-testid={`desktop-beat-sentence-list-${idx}`}
                  className="space-y-2.5 rounded-lg bg-[#08090a] border border-white/[0.08] p-3.5 sm:p-4"
                >
                  {spokenSentenceLines.map((sentence, sIdx) => (
                    <button
                      key={`${beat.id}-s-${sIdx}`}
                      type="button"
                      data-testid={`desktop-beat-sentence-line-${idx}-${sIdx}`}
                      onClick={() => {
                        if (canSplitDenseParagraph) {
                          onBeatFieldChange(
                            beat.id,
                            'spokenScript',
                            formatBeatForReadability(spokenVal)
                          );
                        }
                        setEditingBeatIds((prev) => ({ ...prev, [beat.id]: true }));
                      }}
                      className="w-full text-left border-l-2 border-white/[0.12] hover:border-[#38bdf8] pl-3.5 py-1 text-[15px] leading-[1.75] text-[#f7f8f8] hover:bg-white/[0.02] rounded-r-md transition-colors cursor-text"
                    >
                      {sentence}
                    </button>
                  ))}
                </div>
              ) : (
                <AutoResizeTextarea
                  id={`desktop-spoken-beat-${beat.id}`}
                  rows={Math.max(3, Math.min(12, spokenSentenceLines.length * 2))}
                  data-testid={`desktop-beat-spoken-${idx}`}
                  aria-label={t('studio:auto.spokenScriptFor', { v1: beat.section })}
                  value={spokenVal}
                  placeholder={t('studio:desktopCanvas.writeYourVerbatimSpokenLinesHere')}
                  onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                  className={`w-full px-3.5 py-3 text-base md:text-[15px] leading-[1.75] text-[#f7f8f8] placeholder:text-[#8a8f98]/70 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] focus:outline-none rounded-lg transition-colors ${
                    injectedForBeat.length > 0 && rhythmReviewReport?.isFlashActive
                      ? 'border-[#38bdf8]'
                      : ''
                  }`}
                />
              )}

              {injectedForBeat.length > 0 && (
                <div className="mt-2 rounded-lg px-3 py-2 border border-[#38bdf8]/30 bg-[#12161A] text-xs leading-relaxed text-[#D7E2E7]">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8] mb-1">
                    {t('studio:desktopCanvas.addedRhythm')}
                  </div>
                  <p>
                    {segmentTextWithRhythmHighlights(spokenVal, injectedForBeat).map((seg, sIdx) =>
                      seg.highlighted ? (
                        <mark
                          key={sIdx}
                          className="bg-[#38bdf8]/25 text-[#7dd3fc] px-1 py-0.5 rounded border-b border-[#38bdf8] font-semibold"
                        >
                          {seg.text}
                        </mark>
                      ) : (
                        <React.Fragment key={sIdx}>{seg.text}</React.Fragment>
                      )
                    )}
                  </p>
                </div>
              )}
            </div>

            {renderInlineCustomRewriteDrawer(beat)}

            {/* Progressive Disclosure: + Production cues (collapsed by default in Write mode) */}
            <div className="pt-1">
              <button
                type="button"
                data-testid={`beat-toggle-cues-btn-${idx}`}
                aria-expanded={cuesExpanded}
                onClick={() => toggleBeatCues(beat.id)}
                className="inline-flex items-center gap-1.5 min-h-[36px] md:min-h-[26px] px-2 py-1 text-[11px] font-medium text-[#7D939E] hover:text-[#CBD5E1] rounded-md hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                {cuesExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#8CA0AB]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8CA0AB]" aria-hidden="true" />
                )}
                <span>
                  {cuesExpanded
                    ? t('studio:auto.hideProductionCues')
                    : filledCuesCount > 0
                      ? t('studio:auto.productionCues', { v1: filledCuesCount })
                      : t('studio:auto.productionCues2')}
                </span>
              </button>

              {cuesExpanded && (
                <div
                  data-testid={`desktop-beat-director-grid-${idx}`}
                  className="mt-2 pt-2.5 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
                >
                  <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`desktop-visual-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7D939E]"
                    >
                      {t('studio:desktopCanvas.visualShot')}
                    </label>
                    <AutoResizeTextarea
                      id={`desktop-visual-${beat.id}`}
                      rows={2}
                      aria-label={t('studio:auto.visualCueFor', { v1: beat.section })}
                      value={beat.visualCue || beat.cameraAndFraming || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'visualCue', e.target.value)}
                      placeholder={t('studio:desktopCanvas.cameraFramingOrBRollCue')}
                      className="w-full bg-transparent text-xs leading-relaxed text-[#D7E2E7] placeholder:text-[#4B606B] focus:text-[#F1F5F6] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#34D399]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`desktop-delivery-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/80"
                    >
                      {t('studio:desktopCanvas.delivery')}
                    </label>
                    <AutoResizeTextarea
                      id={`desktop-delivery-${beat.id}`}
                      rows={2}
                      aria-label={t('studio:auto.deliveryNoteFor', { v1: beat.section })}
                      value={beat.deliveryNote || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                      placeholder={t('studio:desktopCanvas.tonePauseOrEnergyCue')}
                      className="w-full bg-transparent text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#4B606B] focus:text-[#34D399] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`desktop-sfx-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      {t('studio:desktopCanvas.sfxCut')}
                    </label>
                    <AutoResizeTextarea
                      id={`desktop-sfx-${beat.id}`}
                      rows={2}
                      aria-label={t('studio:auto.sfxOrCutCueFor', { v1: beat.section })}
                      value={beat.audioOrCutCue || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                      placeholder={t('studio:desktopCanvas.whooshRiserOrHardCut')}
                      className="w-full bg-transparent text-xs leading-relaxed text-[#7DE3ED] placeholder:text-[#4B606B] focus:text-[#9CEEF5] focus:outline-none"
                    />
                  </div>

                  <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#38bdf8]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                    <label
                      htmlFor={`desktop-onscreen-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]"
                    >
                      {t('studio:desktopCanvas.onScreen')}
                    </label>
                    <AutoResizeTextarea
                      id={`desktop-onscreen-${beat.id}`}
                      rows={2}
                      aria-label={t('studio:auto.onScreenTextFor', { v1: beat.section })}
                      value={beat.onScreenText || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                      placeholder={t('studio:desktopCanvas.optionalTextOverlay')}
                      className="w-full bg-transparent text-xs font-mono leading-relaxed text-[#7dd3fc] placeholder:text-[#4B606B] focus:text-[#38bdf8] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </article>
        );
      })}

      <div className="pt-1">
        <button
          type="button"
          data-testid="desktop-add-beat-btn"
          onClick={onAddBeat}
          className="w-full min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] hover:bg-[#0D1418] border border-dashed border-white/[0.14] hover:border-[#2BB3C0]/60 rounded-xl transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
          <span>{addButtonLabel}</span>
        </button>
      </div>
    </div>
  );
};
