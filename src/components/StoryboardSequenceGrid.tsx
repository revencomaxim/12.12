import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Compass,
  Eye,
  Film,
  Layers,
  Plus,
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
import { StoryboardFrameVisual } from './StoryboardFrameVisual';

interface StoryboardSequenceGridProps {
  frames: StoryboardFrame[];
  lightingNodes: LightingFixtureNode[];
  totalDurationSeconds: number;
  onChangeFrames: (nextFrames: StoryboardFrame[]) => void;
  onPinFrameToCanvas: (frame: StoryboardFrame) => void;
  onLoadAllBeatsToCanvas: () => void;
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
  onChangeFrames,
  onPinFrameToCanvas,
  onLoadAllBeatsToCanvas,
  onOpenSceneDirector,
}) => {
  const [showSafeZones, setShowSafeZones] = useState(true);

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

  return (
    <div
      data-testid="storyboard-sequence-grid"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#070B0E]"
    >
      {/* Sequence Action Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2.5 bg-[#0A1116] border-b border-[#1A2830]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#2BB3C0] whitespace-nowrap">
            <Film className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">{frames.length} beats</span>
            <span className="text-[#2D404B]">·</span>
            <span className="tabular-nums text-[#8CA0AB]">{totalDurationSeconds}s total</span>
          </div>

          <button
            type="button"
            onClick={() => setShowSafeZones((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
              showSafeZones
                ? 'bg-[#10242A] text-[#2BB3C0] border-[#2BB3C0]/50'
                : 'bg-[#0D1418] text-[#8CA0AB] border-[#24353F] hover:text-[#E2EBEE]'
            }`}
          >
            <Eye className="w-3 h-3" aria-hidden="true" />
            9:16 Safe Zones
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenSceneDirector && (
            <button
              type="button"
              onClick={onOpenSceneDirector}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              3D Scene Map
            </button>
          )}

          <button
            type="button"
            data-testid="shots-add-beat-btn"
            onClick={handleAddBeat}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            Add Beat
          </button>

          <button
            type="button"
            data-testid="shots-load-to-canvas-btn"
            disabled={frames.length === 0}
            onClick={onLoadAllBeatsToCanvas}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Sync Beats to Canvas
          </button>
        </div>
      </div>

      {/* Scrollable 9:16 Shot Sequence Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {frames.length === 0 ? (
          <div className="max-w-md mx-auto my-12 p-6 bg-[#0B1217] border border-[#1E2E37] rounded-lg text-center space-y-3">
            <Clapperboard className="w-8 h-8 text-[#F28C28] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#F1F5F6]">No beats on this board yet</p>
            <button
              type="button"
              onClick={handleAddBeat}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add First Beat
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 max-w-[1720px] mx-auto">
            {frames.map((frame, idx) => (
              <article
                key={frame.id}
                data-testid={`shot-sequence-card-${idx}`}
                className="flex flex-col sm:flex-row gap-3.5 p-3.5 bg-[#0B1217] border border-[#1E2E37] hover:border-[#2BB3C0]/55 rounded-lg transition-colors"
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
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    Pin to Canvas
                  </button>
                </div>

                {/* Editable Beat Direction & Framing Controls */}
                <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-mono text-xs font-bold text-[#F28C28] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        aria-label={`Beat ${idx + 1} section title`}
                        value={frame.section}
                        onChange={(e) => updateFrame(frame.id, { section: e.target.value })}
                        className="min-w-0 flex-1 text-base sm:text-sm font-semibold text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none truncate"
                      />
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move beat ${idx + 1} up`}
                        disabled={idx === 0}
                        onClick={() => handleMoveBeat(idx, -1)}
                        className="p-1 text-[#7D939E] hover:text-[#F1F5F6] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move beat ${idx + 1} down`}
                        disabled={idx === frames.length - 1}
                        onClick={() => handleMoveBeat(idx, 1)}
                        className="p-1 text-[#7D939E] hover:text-[#F1F5F6] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete beat ${idx + 1}`}
                        onClick={() => handleDeleteBeat(frame.id)}
                        className="p-1 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Timing + Shot Size + Camera Move */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 truncate">
                        Start (s)
                      </label>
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
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 truncate">
                        End (s)
                      </label>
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
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 truncate">
                        Shot
                      </label>
                      <select
                        aria-label={`Beat ${idx + 1} shot size`}
                        value={frame.shotType}
                        onChange={(e) =>
                          updateFrame(frame.id, { shotType: e.target.value as ShotSizeCode })
                        }
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-1.5 py-1 text-base sm:text-xs font-mono text-[#E2EBEE] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0] truncate"
                      >
                        {SHOT_SIZES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5 truncate">
                        Move
                      </label>
                      <select
                        aria-label={`Beat ${idx + 1} camera move`}
                        value={frame.cameraMove}
                        onChange={(e) =>
                          updateFrame(frame.id, {
                            cameraMove: e.target.value as CameraMovementKind,
                          })
                        }
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-1.5 py-1 text-base sm:text-xs text-[#E2EBEE] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0] truncate"
                      >
                        {CAMERA_MOVES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Split Screen & Full-Width On-Screen Hook */}
                  <div className="space-y-1.5">
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">
                        Frame Layout
                      </label>
                      <select
                        aria-label={`Beat ${idx + 1} split layout`}
                        value={frame.splitScreenMode}
                        onChange={(e) =>
                          updateFrame(frame.id, {
                            splitScreenMode: e.target.value as SplitScreenMode,
                          })
                        }
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs text-[#E2EBEE] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                      >
                        {SPLIT_MODES.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">
                        On-Screen Title
                      </label>
                      <input
                        type="text"
                        value={frame.onScreenText}
                        onChange={(e) => updateFrame(frame.id, { onScreenText: e.target.value })}
                        placeholder="Hook caption overlay..."
                        className="min-w-0 w-full min-h-[38px] sm:min-h-0 px-2 py-1 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#4F636E] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">
                      Visual Cue &amp; Action
                    </label>
                    <textarea
                      rows={2}
                      value={frame.visualCue}
                      onChange={(e) => updateFrame(frame.id, { visualCue: e.target.value })}
                      className="w-full px-2 py-1.5 text-base sm:text-xs leading-relaxed text-[#D7E2E7] bg-[#070B0E] border border-[#24353F] rounded resize-none focus:outline-none focus:border-[#2BB3C0]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-[#7D939E] mb-0.5">
                      Spoken Line
                    </label>
                    <textarea
                      rows={2}
                      value={frame.spokenScript}
                      onChange={(e) => updateFrame(frame.id, { spokenScript: e.target.value })}
                      placeholder="Spoken beat dialogue..."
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
