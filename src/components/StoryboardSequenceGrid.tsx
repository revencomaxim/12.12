import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clapperboard,
  Compass,
  Copy,
  Eye,
  Film,
  Layers,
  LayoutTemplate,
  ListChecks,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CameraMovementKind,
  LightingFixtureNode,
  ShotSizeCode,
  SplitScreenMode,
  StoryboardFrame,
} from '../types/script';
import { formatSecondsCompact } from '../utils/storyboardUtils';
import {
  STORYBOARD_QUICK_TEMPLATES,
  duplicateStoryboardFrame,
  reflowStoryboardBeatTimings,
  type StoryboardReadinessSummary,
  type StoryboardTemplateId,
} from '../utils/visualPrepTemplates';
import { StoryboardFrameVisual } from './StoryboardFrameVisual';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StoryboardSequenceGridProps {
  frames: StoryboardFrame[];
  lightingNodes: LightingFixtureNode[];
  totalDurationSeconds: number;
  readiness?: StoryboardReadinessSummary;
  onChangeFrames: (nextFrames: StoryboardFrame[]) => void;
  onPinFrameToCanvas: (frame: StoryboardFrame) => void;
  onLoadAllBeatsToCanvas: () => void;
  onApplyTemplate?: (templateId: StoryboardTemplateId) => void;
  onCopyShotList?: () => void;
  onOpenSceneDirector?: () => void;
}

const SHOT_SIZES: ShotSizeCode[] = ['ECU', 'CU', 'MCU', 'MS', 'WS', 'OTS', 'POV', 'TOP_DOWN'];
const CAMERA_MOVES: CameraMovementKind[] = [
  'Static',
  'Push-In',
  'Slide',
  'Handheld',
  'Whip-Pan',
  'Orbit',
];
const SPLIT_MODES: Array<{ value: SplitScreenMode; label: string }> = [
  { value: 'none', label: 'Single Frame' },
  { value: 'raw-vs-graded', label: 'Split: Raw / Graded' },
  { value: 'before-after', label: 'Split: Before / After' },
  { value: 'top-bottom', label: 'Split: Top / Bottom' },
];

export const StoryboardSequenceGrid: React.FC<StoryboardSequenceGridProps> = ({
  frames,
  lightingNodes,
  totalDurationSeconds,
  readiness,
  onChangeFrames,
  onPinFrameToCanvas,
  onLoadAllBeatsToCanvas,
  onApplyTemplate,
  onCopyShotList,
  onOpenSceneDirector,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [showTemplateBar, setShowTemplateBar] = useState(false);
  const [copiedList, setCopiedList] = useState(false);

  const computedTotalDuration = frames.reduce(
    (max, f) => Math.max(max, Number(f.endSec) || 0),
    0
  ) || totalDurationSeconds;

  const updateFrame = (frameId: string, patch: Partial<StoryboardFrame>) => {
    onChangeFrames(
      frames.map((frame) => {
        if (frame.id !== frameId) return frame;
        const merged = { ...frame, ...patch };
        if (patch.startSec !== undefined || patch.endSec !== undefined) {
          const s = Math.max(0, Number(merged.startSec) || 0);
          const e = Math.max(s + 0.5, Number(merged.endSec) || s + 3);
          merged.startSec = s;
          merged.endSec = e;
          merged.timeSegment = `${formatSecondsCompact(s)} – ${formatSecondsCompact(e)}`;
        }
        return merged;
      })
    );
  };

  const handleAddBeat = () => {
    const last = frames[frames.length - 1];
    const nextStart = last ? last.endSec : 0;
    const nextEnd = Math.min(Math.max(totalDurationSeconds, nextStart + 5), nextStart + 5);
    const nextBeat: StoryboardFrame = {
      id: `frame-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      beatIndex: frames.length,
      timeSegment: `${formatSecondsCompact(nextStart)} – ${formatSecondsCompact(nextEnd)}`,
      startSec: nextStart,
      endSec: nextEnd,
      section: `Beat ${frames.length + 1}`,
      shotType: 'MCU',
      cameraMove: 'Static',
      splitScreenMode: 'none',
      splitLeftLabel: 'BEFORE',
      splitRightLabel: 'AFTER',
      visualCue: 'Subject framing and visual action',
      onScreenText: '',
      spokenScript: '',
      lightingNote: 'Match key exposure',
      bRollNote: '',
      framingMood: last?.framingMood || 'teal-amber',
    };
    onChangeFrames([...frames, nextBeat]);
  };

  const handleDuplicateBeat = (frameId: string) => {
    onChangeFrames(duplicateStoryboardFrame(frames, frameId));
  };

  const handleReflowTimings = () => {
    if (frames.length === 0) return;
    onChangeFrames(reflowStoryboardBeatTimings(frames));
  };

  const handleMoveBeat = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= frames.length) return;
    const copy = [...frames];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    onChangeFrames(
      copy.map((f, i) => ({
        ...f,
        beatIndex: i,
      }))
    );
  };

  const handleDeleteBeat = (frameId: string) => {
    const filtered = frames
      .filter((f) => f.id !== frameId)
      .map((f, i) => ({
        ...f,
        beatIndex: i,
      }));
    onChangeFrames(filtered);
  };

  const handleTriggerCopyList = () => {
    if (!onCopyShotList) return;
    onCopyShotList();
    setCopiedList(true);
    window.setTimeout(() => setCopiedList(false), 2000);
  };

  const readinessPercent = readiness?.score ?? 0;
  const readinessLabel = readiness?.statusLabel ?? 'Draft';

  return (
    <div
      data-testid="storyboard-sequence-grid"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#070B0E]"
    >
      {/* Sequence Action & Shoot Readiness Bar */}
      <div className="shrink-0 flex flex-col gap-2 px-3 sm:px-6 py-2.5 bg-[#0A1116] border-b border-[#1A2830]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#2BB3C0] whitespace-nowrap">
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">{frames.length}{' '}{t('visual:storyboardGrid.beats')}</span>
              <span className="text-[#2D404B]">·</span>
              <span className="tabular-nums text-[#8CA0AB]">{computedTotalDuration}{t('visual:storyboardGrid.sTotal')}</span>
            </div>

            {readiness && (
              <div
                data-testid="storyboard-readiness-meter"
                className="inline-flex items-center gap-2 px-2 py-1 rounded bg-[#070B0E] border border-[#1E2E37]"
              >
                <div className="w-14 h-1.5 rounded-full bg-[#17232B] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      readinessPercent >= 85
                        ? 'bg-[#34D399]'
                        : readinessPercent >= 55
                          ? 'bg-[#38bdf8]'
                          : 'bg-[#2BB3C0]'
                    }`}
                    style={{ width: `${readinessPercent}%` }}
                  />
                </div>
                <span className="font-mono text-[10px] text-[#E2EBEE] tabular-nums whitespace-nowrap">
                  {readinessPercent}% · {readinessLabel}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowSafeZones((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
                showSafeZones
                  ? 'bg-[#10242A] text-[#2BB3C0] border-[#2BB3C0]/50'
                  : 'bg-[#0D1418] text-[#8CA0AB] border-[#24353F] hover:text-[#E2EBEE]'
              }`}
            >
              <Eye className="w-3 h-3" aria-hidden="true" />{t('visual:storyboardGrid.k916SafeZones')}</button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            {onApplyTemplate && (
              <button
                type="button"
                data-testid="shots-toggle-templates-btn"
                onClick={() => setShowTemplateBar((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap transition-colors ${
                  showTemplateBar
                    ? 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/60'
                    : 'text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border-[#24353F] hover:border-[#38bdf8]/60'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />{t('visual:storyboardGrid.templates')}</button>
            )}

            {frames.length > 1 && (
              <button
                type="button"
                data-testid="shots-reflow-timings-btn"
                onClick={handleReflowTimings}
                title={t('visual:storyboardGrid.snapAllBeatTimingsSequentially')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
              >
                <ListChecks className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span className="hidden sm:inline">{t('visual:storyboardGrid.autoTime')}</span>
              </button>
            )}

            {onCopyShotList && frames.length > 0 && (
              <button
                type="button"
                data-testid="shots-copy-list-btn"
                onClick={handleTriggerCopyList}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
              >
                {copiedList ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{copiedList ? t('visual:carouselStudio.copied') : t('visual:sceneDirectorDock.copyList')}</span>
              </button>
            )}

            {onOpenSceneDirector && (
              <button
                type="button"
                onClick={onOpenSceneDirector}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />{t('visual:storyboardGrid.k3dMap')}</button>
            )}

            <button
              type="button"
              data-testid="shots-add-beat-btn"
              onClick={handleAddBeat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />{t('visual:storyboardGrid.addBeat')}</button>

            <button
              type="button"
              data-testid="shots-load-to-canvas-btn"
              disabled={frames.length === 0}
              onClick={onLoadAllBeatsToCanvas}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardGrid.syncCanvas')}</button>
          </div>
        </div>

        {/* One-Tap Starter Templates Strip */}
        {showTemplateBar && onApplyTemplate && (
          <div
            data-testid="storyboard-templates-strip"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[#16232B]"
          >
            {STORYBOARD_QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                data-testid={`apply-storyboard-template-${tpl.id}`}
                onClick={() => {
                  onApplyTemplate(tpl.id);
                  setShowTemplateBar(false);
                }}
                className="text-left p-2.5 rounded-lg bg-[#070B0E] border border-[#1E2E37] hover:border-[#38bdf8]/70 hover:bg-[#10181F] transition-colors cursor-pointer space-y-1 min-w-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F1F5F6] truncate">
                    {tpl.label}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: tpl.accentHex }}
                    aria-hidden="true"
                  />
                </div>
                <div className="font-mono text-[10px] text-[#38bdf8]">{tpl.durationLabel}</div>
                <p className="text-[11px] text-[#8CA0AB] line-clamp-2">{tpl.bestFor}</p>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable 9:16 Shot Sequence Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6">
        {frames.length === 0 ? (
          <div className="max-w-2xl mx-auto my-6 sm:my-10 p-5 sm:p-6 bg-[#0B1217] border border-[#1E2E37] rounded-xl space-y-4">
            <div className="text-center space-y-1.5">
              <Clapperboard className="w-8 h-8 text-[#38bdf8] mx-auto" aria-hidden="true" />
              <p className="text-base font-semibold text-[#F1F5F6]">{t('visual:storyboardGrid.startFromABattleTested')}</p>
              <p className="text-xs text-[#8CA0AB]">{t('visual:storyboardGrid.populate916FramingCamera')}</p>
            </div>
            {onApplyTemplate && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {STORYBOARD_QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    data-testid={`empty-apply-template-${tpl.id}`}
                    onClick={() => onApplyTemplate(tpl.id)}
                    className="text-left p-3.5 rounded-lg bg-[#070B0E] border border-[#24353F] hover:border-[#38bdf8] hover:bg-[#111921] transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F1F5F6]">{tpl.label}</span>
                      <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                    </div>
                    <div className="font-mono text-[10px] text-[#2BB3C0]">{tpl.durationLabel}</div>
                    <p className="text-[11px] text-[#8CA0AB]">{tpl.bestFor}</p>
                  </button>
                ))}
              </div>
            )}
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={handleAddBeat}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#E2EBEE] bg-[#0D1418] hover:bg-[#142029] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardGrid.addBlankBeatInstead')}</button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 min-[1800px]:grid-cols-3 gap-4 max-w-[1720px] mx-auto">
            {frames.map((frame, idx) => (
              <article
                key={frame.id}
                data-testid={`shot-sequence-card-${idx}`}
                className="flex flex-col sm:flex-row gap-3.5 p-3.5 bg-[#0B1217] border border-[#1E2E37] hover:border-[#2BB3C0]/55 rounded-lg transition-colors min-w-0 overflow-hidden"
              >
                {/* Live 9:16 Framing Preview */}
                <div className="w-[132px] sm:w-[144px] mx-auto sm:mx-0 shrink-0 flex flex-col gap-2">
                  <StoryboardFrameVisual
                    frame={frame}
                    lightingNodes={lightingNodes}
                    showSafeZones={showSafeZones}
                    compact
                  />
                  <button
                    type="button"
                    onClick={() => onPinFrameToCanvas(frame)}
                    className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-[#2BB3C0] bg-[#0D1920] hover:bg-[#13242E] border border-[#2BB3C0]/40 rounded cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />{t('visual:storyboardGrid.pinToCanvas')}</button>
                </div>

                {/* Editable Beat Direction & Framing Controls */}
                <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-mono text-xs font-bold text-[#38bdf8] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        aria-label={t('visual:auto.beatSectionTitle', { v1: idx + 1 })}
                        value={frame.section}
                        onChange={(e) => updateFrame(frame.id, { section: e.target.value })}
                        className="min-w-0 flex-1 text-base sm:text-sm font-semibold text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none truncate"
                      />
                    </div>

                    <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={t('visual:auto.moveBeatUp', { v1: idx + 1 })}
                        disabled={idx === 0}
                        onClick={() => handleMoveBeat(idx, -1)}
                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 rounded text-[#7D939E] hover:text-[#F1F5F6] hover:bg-[#132028] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('visual:auto.moveBeatDown', { v1: idx + 1 })}
                        disabled={idx === frames.length - 1}
                        onClick={() => handleMoveBeat(idx, 1)}
                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 rounded text-[#7D939E] hover:text-[#F1F5F6] hover:bg-[#132028] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`shot-duplicate-btn-${idx}`}
                        aria-label={t('visual:auto.duplicateBeat', { v1: idx + 1 })}
                        title={t('visual:storyboardGrid.duplicateBeatAutoReflowTiming')}
                        onClick={() => handleDuplicateBeat(frame.id)}
                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 rounded text-[#7D939E] hover:text-[#2BB3C0] hover:bg-[#132028] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('visual:auto.deleteBeat', { v1: idx + 1 })}
                        onClick={() => handleDeleteBeat(frame.id)}
                        className="min-w-[30px] min-h-[30px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 rounded text-[#7D939E] hover:text-[#F87171] hover:bg-[#1F1215] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Timing + Shot Size + Camera Move (clean 2x2 on mobile/tablet/1440px desktop; 4-col on 2xl+) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 2xl:grid-cols-4 gap-2">
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 whitespace-nowrap">{t('visual:storyboardGrid.startS')}</label>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        step={0.5}
                        value={frame.startSec}
                        onChange={(e) =>
                          updateFrame(frame.id, { startSec: Number(e.target.value) || 0 })
                        }
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs font-mono tabular-nums text-[#2BB3C0] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 whitespace-nowrap">{t('visual:storyboardGrid.endS')}</label>
                      <input
                        type="number"
                        min={0.5}
                        max={600}
                        step={0.5}
                        value={frame.endSec}
                        onChange={(e) =>
                          updateFrame(frame.id, { endSec: Number(e.target.value) || 1 })
                        }
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs font-mono tabular-nums text-[#2BB3C0] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 whitespace-nowrap">{t('visual:storyboardGrid.shot')}</label>
                      <ObsidianSelect
                        ariaLabel={`Beat ${idx + 1} shot size`}
                        size="sm"
                        value={frame.shotType}
                        onChange={(nextVal) =>
                          updateFrame(frame.id, { shotType: nextVal as ShotSizeCode })
                        }
                        options={SHOT_SIZES.map((s) => ({ value: s, label: s }))}
                        className="font-mono"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 whitespace-nowrap">{t('visual:storyboardGrid.move')}</label>
                      <ObsidianSelect
                        ariaLabel={`Beat ${idx + 1} camera move`}
                        size="sm"
                        value={frame.cameraMove}
                        onChange={(nextVal) =>
                          updateFrame(frame.id, {
                            cameraMove: nextVal as CameraMovementKind,
                          })
                        }
                        options={CAMERA_MOVES.map((m) => ({ value: m, label: m }))}
                      />
                    </div>
                  </div>

                  {/* Split Screen & Full-Width On-Screen Hook */}
                  <div className="space-y-1.5">
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">{t('visual:storyboardGrid.frameLayout')}</label>
                      <ObsidianSelect
                        ariaLabel={`Beat ${idx + 1} split layout`}
                        size="sm"
                        value={frame.splitScreenMode}
                        onChange={(nextVal) =>
                          updateFrame(frame.id, {
                            splitScreenMode: nextVal as SplitScreenMode,
                          })
                        }
                        options={SPLIT_MODES.map((opt) => ({
                          value: opt.value,
                          label: opt.label,
                        }))}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">{t('visual:storyboardGrid.onScreenTitle')}</label>
                      <input
                        type="text"
                        value={frame.onScreenText}
                        onChange={(e) => updateFrame(frame.id, { onScreenText: e.target.value })}
                        placeholder={t('visual:storyboardGrid.hookCaptionOverlay')}
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#4F636E] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">{t('visual:storyboardGrid.visualCueAmpAction')}</label>
                    <textarea
                      rows={2}
                      value={frame.visualCue}
                      onChange={(e) => updateFrame(frame.id, { visualCue: e.target.value })}
                      className="w-full px-2 py-1.5 text-base sm:text-xs leading-relaxed text-[#D7E2E7] bg-[#070B0E] border border-[#24353F] rounded resize-none focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">{t('visual:storyboardGrid.spokenLine')}</label>
                    <textarea
                      rows={2}
                      value={frame.spokenScript}
                      onChange={(e) => updateFrame(frame.id, { spokenScript: e.target.value })}
                      placeholder={t('visual:storyboardGrid.spokenBeatDialogue')}
                      className="w-full px-2 py-1.5 text-base sm:text-xs leading-relaxed text-[#A2B3BC] placeholder:text-[#4F636E] bg-[#070B0E] border border-[#24353F] rounded resize-none focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
