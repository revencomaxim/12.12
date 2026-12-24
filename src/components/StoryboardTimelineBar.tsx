import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Plus, RotateCcw, Square, Trash2 } from 'lucide-react';
import type { ProductionBoard, TimelineCuePoint, TimelineCueType } from '../types/script';
import { findActiveAtSecond, formatSecondsCompact } from '../utils/storyboardUtils';
import { StoryboardFrameVisual } from './StoryboardFrameVisual';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StoryboardTimelineBarProps {
  board: ProductionBoard;
  currentSecond: number;
  onSeekSecond: (sec: number) => void;
  onChangeCues: (nextCues: TimelineCuePoint[]) => void;
  onSelectFrame?: (frameId: string) => void;
}

const CUE_TYPE_OPTIONS: Array<{ id: TimelineCueType; label: string; color: string }> = [
  { id: 'shot', label: 'Shot', color: '#38bdf8' },
  { id: 'text', label: 'Text', color: '#2BB3C0' },
  { id: 'broll', label: 'B-Roll', color: '#34D399' },
  { id: 'lighting', label: 'Lighting', color: '#7dd3fc' },
  { id: 'audio', label: 'Audio/SFX', color: '#A78BFA' },
];

export const StoryboardTimelineBar: React.FC<StoryboardTimelineBarProps> = ({
  board,
  currentSecond,
  onSeekSecond,
  onChangeCues,
  onSelectFrame,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(
    () => board.timelineCues[0]?.id ?? null
  );

  const totalSec = Math.max(10, board.totalDurationSeconds || 40);

  // Clean 20fps playback timer (no heavy rAF setState churn)
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      onSeekSecond(currentSecond + 0.2 >= totalSec ? 0 : Math.round((currentSecond + 0.2) * 10) / 10);
    }, 200);
    return () => window.clearInterval(id);
  }, [isPlaying, currentSecond, totalSec, onSeekSecond]);

  const { activeFrame, activeCues } = useMemo(
    () => findActiveAtSecond(board, currentSecond),
    [board, currentSecond]
  );

  const selectedCue = useMemo(
    () => board.timelineCues.find((c) => c.id === selectedCueId) ?? null,
    [board.timelineCues, selectedCueId]
  );

  const rulerTicks = useMemo(() => {
    const step = totalSec <= 25 ? 2 : totalSec <= 60 ? 5 : 10;
    const ticks: number[] = [];
    for (let s = 0; s <= totalSec; s += step) {
      ticks.push(s);
    }
    return ticks;
  }, [totalSec]);

  const handleRulerPointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = rulerRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekSecond(Math.round(ratio * totalSec * 10) / 10);
  };

  const handleAddCueAtPlayhead = () => {
    const startSec = Math.round(currentSecond * 10) / 10;
    const endSec = Math.min(totalSec, Math.round((startSec + 3) * 10) / 10);
    const newCue: TimelineCuePoint = {
      id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      startSec,
      endSec: Math.max(startSec + 0.5, endSec),
      title: `Cue @ ${formatSecondsCompact(startSec)}`,
      actionNote: 'Define exact shot, transition, or action cue here',
      onScreenText: '',
      cueType: 'text',
      color: '#2BB3C0',
      ...(activeFrame ? { frameId: activeFrame.id } : {}),
    };
    const next = [...board.timelineCues, newCue].sort((a, b) => a.startSec - b.startSec);
    onChangeCues(next);
    setSelectedCueId(newCue.id);
  };

  const handleUpdateCue = (cueId: string, patch: Partial<TimelineCuePoint>) => {
    const next = board.timelineCues
      .map((c) => (c.id === cueId ? { ...c, ...patch } : c))
      .sort((a, b) => a.startSec - b.startSec);
    onChangeCues(next);
  };

  const playheadPercent = Math.max(0, Math.min(100, (currentSecond / totalSec) * 100));

  return (
    <section
      aria-label={t('visual:storyboardTimeline.secondBySecondTimelineScrubber')}
      data-testid="storyboard-timeline-bar"
      className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 space-y-4"
    >
      {/* Top Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Square className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardTimeline.pause')}</>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardTimeline.playPreview')}</>
            )}
          </button>
          <button
            type="button"
            aria-label={t('visual:storyboardTimeline.resetTimelinePlayheadToZero')}
            onClick={() => {
              setIsPlaying(false);
              onSeekSecond(0);
            }}
            className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <div className="font-mono text-sm font-semibold tabular-nums text-[#F1F5F6]">
            {formatSecondsCompact(currentSecond)}{' '}
            <span className="text-xs text-[#6D828D]">/ {formatSecondsCompact(totalSec)}</span>
          </div>
          {activeFrame && (
            <span className="hidden sm:inline text-xs font-mono text-[#2BB3C0]">{t('visual:storyboardTimeline.beat')}{activeFrame.beatIndex + 1}: {activeFrame.section} ({activeFrame.shotType})
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="add-timeline-cue-btn"
          onClick={handleAddCueAtPlayhead}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/50 rounded cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardTimeline.addReferencePoint')}{formatSecondsCompact(currentSecond)}
        </button>
      </div>

      {/* Main Split: Live Monitor Preview + Horizontal Multi-Track Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Live Playhead Mini-Monitor */}
        <div className="lg:col-span-3 flex items-start gap-3 bg-[#090F13] border border-[#1E2E37] rounded-lg p-2.5">
          {activeFrame && (
            <div className="w-20 shrink-0">
              <StoryboardFrameVisual
                frame={activeFrame}
                lightingNodes={board.lightingNodes}
                showSafeZones={false}
                compact
                thumbnail
              />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:storyboardTimeline.live')}{formatSecondsCompact(currentSecond)}
            </div>
            <div className="text-xs font-semibold text-[#F1F5F6] line-clamp-2">
              {activeFrame?.section || t('visual:auto.noBeatAtPlayhead')}
            </div>
            <div className="text-[11px] text-[#8CA0AB] line-clamp-3">
              {activeCues[0]?.actionNote || activeFrame?.visualCue || t('visual:auto.scrubRulerToInspectCues')}
            </div>
            {(activeCues[0]?.onScreenText || activeFrame?.onScreenText) && (
              <div className="text-[10px] font-mono text-[#38bdf8] truncate">{t('visual:storyboardTimeline.txt')}{activeCues[0]?.onScreenText || activeFrame?.onScreenText}
              </div>
            )}
          </div>
        </div>

        {/* Scrubber Ruler + Tracks */}
        <div className="lg:col-span-9 space-y-2.5">
          <div
            ref={rulerRef}
            onClick={handleRulerPointer}
            className="relative bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 cursor-pointer select-none overflow-hidden"
          >
            {/* Timecode Tick Labels */}
            <div className="relative h-5 border-b border-[#1A2830] mb-2">
              {rulerTicks.map((tick, idx) => (
                <span
                  key={tick}
                  style={{ left: `${(tick / totalSec) * 100}%` }}
                  className={`absolute text-[10px] font-mono tabular-nums text-[#6D828D] ${
                    idx === 0
                      ? 'translate-x-0'
                      : idx === rulerTicks.length - 1
                        ? '-translate-x-full'
                        : '-translate-x-1/2'
                  }`}
                >
                  {formatSecondsCompact(tick)}
                </span>
              ))}
            </div>

            {/* Track 1: 6 Storyboard Beats */}
            <div className="relative h-7 mb-2">
              {board.frames.map((frame) => {
                const leftPct = Math.max(0, (frame.startSec / totalSec) * 100);
                const widthPct = Math.max(4, ((frame.endSec - frame.startSec) / totalSec) * 100);
                const isCurrent = activeFrame?.id === frame.id;
                return (
                  <button
                    key={frame.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeekSecond(frame.startSec);
                      onSelectFrame?.(frame.id);
                    }}
                    style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                    className={`absolute top-0 h-7 px-1.5 rounded-xs border text-left truncate text-[10px] font-mono transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#172C34] border-[#2BB3C0] text-[#F1F5F6] font-semibold'
                        : 'bg-[#0D1418] border-[#24353F] text-[#8CA0AB] hover:border-[#2BB3C0]'
                    }`}
                  >
                    #{frame.beatIndex + 1} {frame.section}
                  </button>
                );
              })}
            </div>

            {/* Track 2: Reference Point Cues */}
            <div className="relative h-8">
              {board.timelineCues.map((cue) => {
                const leftPct = Math.max(0, (cue.startSec / totalSec) * 100);
                const widthPct = Math.max(5, ((cue.endSec - cue.startSec) / totalSec) * 100);
                const isSel = selectedCueId === cue.id;
                return (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCueId(cue.id);
                      onSeekSecond(cue.startSec);
                    }}
                    style={{
                      left: `${leftPct}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                      borderLeftColor: cue.color || '#38bdf8',
                    }}
                    className={`absolute top-0 h-8 px-1.5 rounded-xs border border-l-2 text-left truncate text-[10px] transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-[#221810] border-[#38bdf8] text-[#F1F5F6] font-semibold'
                        : 'bg-[#0B1217] border-[#1E2E37] text-[#C6D4DB] hover:border-[#38bdf8]/70'
                    }`}
                  >
                    <span className="font-mono uppercase text-[9px] text-[#38bdf8] mr-1">
                      {cue.cueType}
                    </span>
                    {cue.title}
                  </button>
                );
              })}
            </div>

            {/* Vertical Tungsten Playhead Needle */}
            <div
              aria-hidden="true"
              style={{ left: `${playheadPercent}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-[#38bdf8] pointer-events-none"
            >
              <span className="block w-2.5 h-2.5 -ml-[4px] bg-[#38bdf8] rotate-45" />
            </div>
          </div>

          {/* Inline Cue Point Editor */}
          {selectedCue && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 items-end">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono text-[#7D939E] mb-1">{t('visual:storyboardTimeline.startS')}</label>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={totalSec}
                  value={selectedCue.startSec}
                  onChange={(e) =>
                    handleUpdateCue(selectedCue.id, {
                      startSec: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono text-[#7D939E] mb-1">{t('visual:storyboardTimeline.endS')}</label>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={totalSec}
                  value={selectedCue.endSec}
                  onChange={(e) =>
                    handleUpdateCue(selectedCue.id, {
                      endSec: Math.max(selectedCue.startSec + 0.5, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono text-[#7D939E] mb-1">{t('visual:storyboardTimeline.type')}</label>
                <ObsidianSelect
                  ariaLabel={t('visual:ariaLabels.cueType')}
                  size="sm"
                  value={selectedCue.cueType}
                  onChange={(nextVal) => {
                    const nextType = nextVal as TimelineCueType;
                    const meta = CUE_TYPE_OPTIONS.find((o) => o.id === nextType);
                    handleUpdateCue(selectedCue.id, {
                      cueType: nextType,
                      color: meta?.color || '#2BB3C0',
                    });
                  }}
                  options={CUE_TYPE_OPTIONS.map((o) => ({
                    value: o.id,
                    label: o.label,
                  }))}
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[10px] font-mono text-[#7D939E] mb-1">{t('visual:storyboardTimeline.actionReferenceCue')}</label>
                <input
                  type="text"
                  value={selectedCue.actionNote}
                  onChange={(e) => handleUpdateCue(selectedCue.id, { actionNote: e.target.value })}
                  className="w-full px-2 py-1 text-xs text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-mono text-[#7D939E] mb-1">{t('visual:storyboardTimeline.onScreenText')}</label>
                <input
                  type="text"
                  value={selectedCue.onScreenText}
                  onChange={(e) => handleUpdateCue(selectedCue.id, { onScreenText: e.target.value })}
                  placeholder={t('visual:storyboardTimeline.overlayText')}
                  className="w-full px-2 py-1 text-xs font-mono text-[#38bdf8] bg-[#0D1418] border border-[#24353F] rounded"
                />
              </div>
              <div className="sm:col-span-1 flex justify-end">
                <button
                  type="button"
                  aria-label={t('visual:storyboardTimeline.deleteSelectedReferencePoint')}
                  onClick={() => {
                    const next = board.timelineCues.filter((c) => c.id !== selectedCue.id);
                    onChangeCues(next);
                    setSelectedCueId(next[0]?.id ?? null);
                  }}
                  className="p-1.5 text-[#7D939E] hover:text-[#F87171] bg-[#0D1418] border border-[#24353F] rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
