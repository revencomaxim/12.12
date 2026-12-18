import React, { useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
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
  compileTeleprompterBlocks,
  computeBeatWordCount,
  formatFullSpokenCopyText,
  type DesktopScriptCanvasMode,
} from '../utils/scriptStudioUtils';
import {
  segmentTextWithRhythmHighlights,
  type InjectedRhythmPhrase,
} from '../utils/scriptRhythmUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ScriptRoughCutEditor } from './ScriptRoughCutEditor';
import type { VisualKitSummary } from './visual-studio/types';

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
  visualKit?: VisualKitSummary | null;
  onUpdateScript?: (script: ScriptBlueprint) => void;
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
  visualKit = null,
  onUpdateScript,
}) => {
  const [openRewriteMenuBeatId, setOpenRewriteMenuBeatId] = useState<string | null>(null);
  const [copiedFullSpoken, setCopiedFullSpoken] = useState(false);

  const beatPaceById = new Map(
    (paceReport?.beats || []).map((b) => [b.beatId, b])
  );

  const addButtonLabel =
    activeFormat === 'cinematic_visual'
      ? 'Add Shot'
      : activeFormat === 'custom_plan'
        ? 'Add Block'
        : 'Add Beat';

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
            <Loader2 className="w-3.5 h-3.5 md:w-3 md:h-3 animate-spin text-[#F28C28]" aria-hidden="true" />
          ) : (
            <Wand2 className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#F28C28]" aria-hidden="true" />
          )}
          <span>{isThisRewriting ? 'Rewriting...' : 'Quick Rewrite'}</span>
        </button>

        {isMenuOpen && (
          <div
            role="menu"
            aria-label={`Quick rewrite options for ${beat.section}`}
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
                <span>{preset.label}</span>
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
        <div className="flex items-center gap-2">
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
            placeholder={`Custom rewrite for "${beat.section}"${cameraGear ? ` (using ${cameraGear})` : ''}...`}
            className="flex-1 px-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#64748B] bg-[#090F13] border border-white/[0.1] rounded-md focus:outline-none focus:border-[#2BB3C0]"
          />
          <button
            type="button"
            onClick={() => onApplyRewriteBeat(beat.id)}
            disabled={isRewriting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isRewriting ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{isRewriting ? 'Rewriting...' : 'Apply'}</span>
          </button>
          <button
            type="button"
            onClick={onCancelRewriteBeat}
            className="px-2 py-1.5 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
          >
            Cancel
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

  // Mode 4: Rough Cut & Voice Studio
  if (canvasMode === 'rough_cut') {
    return (
      <div data-testid="desktop-canvas-rough-cut" className="min-w-0">
        <ScriptRoughCutEditor
          script={script}
          visualKit={visualKit}
          onUpdateScript={onUpdateScript}
        />
      </div>
    );
  }

  // Mode 3: Clean Read / Teleprompter
  if (canvasMode === 'teleprompter') {
    const blocks = compileTeleprompterBlocks(script.timeline, script.full_spoken_script);
    return (
      <div
        data-testid="desktop-canvas-teleprompter"
        className="rounded-xl border border-white/[0.08] bg-[#090F13] p-4 sm:p-6 xl:p-8 space-y-5 sm:space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[#F1F5F6]">
              Clean Read &amp; Teleprompter
            </h2>
            <p className="text-xs text-[#7D939E]">
              Pure spoken lines for live rehearsal or straight-to-camera reading.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              data-testid="teleprompter-rehearsal-toggle-btn"
              onClick={onToggleRehearsal}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                showRehearsal
                  ? 'bg-[#10242A] text-[#7DE3ED] border-[#2BB3C0]/45'
                  : 'bg-[#0D1418] text-[#C6D4DB] border-white/[0.1] hover:border-white/[0.2]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{showRehearsal ? 'Hide Timer' : 'Rehearsal Timer'}</span>
            </button>
            <button
              type="button"
              data-testid="teleprompter-copy-full-btn"
              onClick={() => void handleCopyFullSpoken()}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedFullSpoken ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copied Full Script</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy Full Spoken Script</span>
                </>
              )}
            </button>
          </div>
        </div>

        {showRehearsal && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#0D1418] border border-white/[0.08] px-4 py-3">
            <div className="font-mono text-lg font-medium tabular-nums text-[#F1F5F6]">
              {elapsedSeconds}s{' '}
              <span className="text-xs text-[#7D939E]">/ ~{scriptTargetSeconds}s target</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleTimerRunning}
                className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-2 md:py-1.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
              >
                {timerRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{timerRunning ? 'Pause' : 'Start Read'}</span>
              </button>
              <button
                type="button"
                onClick={onResetTimer}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 text-xs text-[#C6D4DB] border border-white/[0.1] hover:bg-white/[0.05] rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}

        {blocks.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#7D939E]">
            No spoken lines drafted yet. Switch to Spoken Script to write Beat 01.
          </p>
        ) : (
          <div className="space-y-6 max-w-2xl">
            {blocks.map((block, idx) => (
              <div key={block.id} className="space-y-1.5">
                <div className="flex items-center gap-2 text-[11px] font-mono text-[#6D828D] tabular-nums">
                  <span className="text-[#2BB3C0]">{String(idx + 1).padStart(2, '0')}</span>
                  {block.timeSegment && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{block.timeSegment}</span>
                    </>
                  )}
                  {block.section && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#8CA0AB]">{block.section}</span>
                    </>
                  )}
                  {block.deliveryNote && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#34D399]/80">{block.deliveryNote}</span>
                    </>
                  )}
                </div>
                <p className="text-lg xl:text-xl leading-[1.85] text-[#F4F6F8] font-normal tracking-[-0.005em]">
                  {block.spokenText}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Mode 2: Shot Sheet (Responsive: Stacked production cards on < md, 2-column table strictly on md+)
  if (canvasMode === 'two_column') {
    return (
      <div data-testid="desktop-canvas-two-column" className="space-y-3 min-w-0">
        <div
          data-testid="shot-sheet-desktop-header"
          className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 rounded-lg bg-[#090F13] border border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]"
        >
          <div className="col-span-6 text-[#F28C28]">Spoken Line (Verbatim)</div>
          <div className="col-span-6 text-[#2BB3C0]">Shot / Visual / On-Screen Text / SFX</div>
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
                  ? 'border-[#F28C28] ring-1 ring-[#F28C28]/40'
                  : 'border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                  <span className="inline-flex items-center justify-center px-1.5 h-6 rounded-md bg-white/[0.05] border border-white/[0.08] font-mono text-[11px] tabular-nums text-[#F28C28] font-semibold shrink-0">
                    <span className="md:hidden mr-0.5 text-[#8CA0AB]">#</span>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    size={1}
                    aria-label={`Beat label ${idx + 1}`}
                    value={beat.section}
                    onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                    className="w-full min-w-0 flex-1 text-xs font-semibold uppercase tracking-wider text-[#F28C28] bg-transparent border-b border-transparent hover:border-white/[0.12] focus:border-[#F28C28] focus:outline-none truncate"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <input
                    type="text"
                    size={1}
                    aria-label={`Timecode for ${beat.section}`}
                    value={beat.timeSegment}
                    onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                    className="font-mono text-[11px] tabular-nums text-[#8CA0AB] bg-[#0D1418] border border-white/[0.08] rounded px-2 py-1 md:py-0.5 w-[116px] md:w-[86px] focus:outline-none focus:border-[#2BB3C0]"
                  />
                  {renderQuickRewriteControl(beat)}
                  {script.timeline.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${beat.section}`}
                      onClick={() => onRemoveBeat(beat.id)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] rounded-md cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start min-w-0">
                <div className="md:col-span-6 space-y-1 min-w-0">
                  <label
                    htmlFor={`shot-spoken-${beat.id}`}
                    className="md:hidden block text-[10px] font-mono uppercase tracking-[0.12em] text-[#F28C28]"
                  >
                    Spoken
                  </label>
                  <AutoResizeTextarea
                    id={`shot-spoken-${beat.id}`}
                    rows={3}
                    aria-label={`Spoken line for ${beat.section}`}
                    value={spokenVal}
                    placeholder="Exact spoken dialogue..."
                    onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                    className="w-full px-3 py-2 text-[14px] leading-relaxed text-[#F4F6F8] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#F28C28]/70"
                  />
                </div>
                <div className="md:col-span-6 space-y-2.5 md:space-y-2 min-w-0">
                  <div className="space-y-1">
                    <label
                      htmlFor={`shot-visual-${beat.id}`}
                      className="md:hidden block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                    >
                      Visual / Shot
                    </label>
                    <AutoResizeTextarea
                      id={`shot-visual-${beat.id}`}
                      rows={2}
                      aria-label={`Visual shot for ${beat.section}`}
                      value={visualVal}
                      placeholder="Camera framing, B-roll shot, or action..."
                      onChange={(e) => onBeatFieldChange(beat.id, 'visualCue', e.target.value)}
                      className="w-full px-3 py-2 text-[13px] leading-relaxed text-[#CBD5E1] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]/70"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="space-y-1 md:space-y-0">
                      <label
                        htmlFor={`shot-onscreen-${beat.id}`}
                        className="md:hidden block text-[10px] font-mono uppercase tracking-[0.12em] text-[#F28C28]"
                      >
                        On-Screen
                      </label>
                      <input
                        id={`shot-onscreen-${beat.id}`}
                        type="text"
                        aria-label={`On-screen text for ${beat.section}`}
                        value={beat.onScreenText || ''}
                        onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                        placeholder="On-screen text"
                        className="w-full px-2.5 py-2 md:py-1.5 text-xs md:text-[11px] font-mono text-[#F28C28] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#F28C28]/60"
                      />
                    </div>
                    <div className="space-y-1 md:space-y-0">
                      <label
                        htmlFor={`shot-sfx-${beat.id}`}
                        className="md:hidden block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                      >
                        SFX / Cut
                      </label>
                      <input
                        id={`shot-sfx-${beat.id}`}
                        type="text"
                        aria-label={`SFX or cut cue for ${beat.section}`}
                        value={beat.audioOrCutCue || ''}
                        onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                        placeholder="SFX / cut cue"
                        className="w-full px-2.5 py-2 md:py-1.5 text-xs md:text-[11px] font-mono text-[#2BB3C0] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#2BB3C0]/60"
                      />
                    </div>
                  </div>
                  {/* Delivery Note visible cleanly on mobile stacked shot card */}
                  <div className="md:hidden space-y-1">
                    <label
                      htmlFor={`shot-delivery-${beat.id}`}
                      className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/80"
                    >
                      Delivery
                    </label>
                    <input
                      id={`shot-delivery-${beat.id}`}
                      type="text"
                      aria-label={`Delivery note for ${beat.section}`}
                      value={beat.deliveryNote || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                      placeholder="Tone, pace, or energy cue..."
                      className="w-full px-2.5 py-2 text-xs text-[#A7F3D0] placeholder:text-[#475569] bg-[#0D1418] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#34D399]/60"
                    />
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

  // Mode 1 (Default): Spoken Script Beat Cards
  return (
    <div data-testid="desktop-canvas-spoken" className="space-y-3.5">
      {script.timeline.map((beat, idx) => {
        const spokenVal = beat.spokenScript || beat.voiceover || '';
        const beatWords = computeBeatWordCount(beat);
        const beatPace = beatPaceById.get(beat.id);
        const isDragging = beatPace?.status === 'dragging';
        const isFocused = focusedBeatId === beat.id;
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
            className={`rounded-xl border bg-[#090F13] p-3.5 sm:p-5 space-y-4 transition-colors min-w-0 ${
              isFocused
                ? 'border-[#F28C28] ring-1 ring-[#F28C28]/40'
                : 'border-white/[0.08] hover:border-white/[0.14]'
            }`}
          >
            {/* Crisp Beat Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-2.5 border-b border-white/[0.06]">
              <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/[0.05] border border-white/[0.08] font-mono text-[11px] tabular-nums text-[#F28C28] font-semibold shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <input
                  type="text"
                  size={1}
                  data-testid={`desktop-beat-section-input-${idx}`}
                  aria-label={`Beat section name ${idx + 1}`}
                  value={beat.section}
                  onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                  className="w-full min-w-0 flex-1 text-xs font-semibold uppercase tracking-[0.07em] text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-white/[0.15] focus:border-[#2BB3C0] focus:outline-none truncate"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 max-w-full">
                <span
                  data-testid={`desktop-beat-duration-pill-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0D1418] border border-white/[0.06] shrink-0"
                >
                  <input
                    type="text"
                    size={1}
                    aria-label={`Time segment for ${beat.section}`}
                    value={beat.timeSegment}
                    onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                    className="w-[110px] md:w-[82px] font-mono text-[11px] tabular-nums text-[#8CA0AB] bg-transparent focus:text-[#F1F5F6] focus:outline-none"
                  />
                  <span aria-hidden="true" className="text-[#2C404C] text-[11px]">
                    ·
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                      isDragging ? 'text-[#FBBF24]' : 'text-[#7D939E]'
                    }`}
                  >
                    {beatWords}w{beatPace ? ` · ~${beatPace.estimatedSeconds}s` : ''}
                    {isDragging ? ' · Slow' : ''}
                  </span>
                </span>
                {renderQuickRewriteControl(beat)}
                {script.timeline.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove ${beat.section} beat`}
                    onClick={() => onRemoveBeat(beat.id)}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 p-2 md:p-1.5 text-[#6D828D] hover:text-[#F87171] hover:bg-[#231013] rounded-md cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Spoken Script Front-and-Center */}
            <div className="space-y-1.5">
              <label
                htmlFor={`desktop-spoken-beat-${beat.id}`}
                className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#6D828D]"
              >
                Spoken Script
              </label>
              <AutoResizeTextarea
                id={`desktop-spoken-beat-${beat.id}`}
                rows={2}
                data-testid={`desktop-beat-spoken-${idx}`}
                aria-label={`Spoken script for ${beat.section}`}
                value={spokenVal}
                placeholder="Write your verbatim spoken lines here..."
                onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                className={`w-full px-3.5 py-2.5 text-[15px] leading-relaxed text-[#F4F6F8] placeholder:text-[#4B606B] bg-[#0D1418]/75 border border-white/[0.07] focus:border-[#2BB3C0] focus:bg-[#0D1418] focus:outline-none rounded-lg transition-colors ${
                  injectedForBeat.length > 0 && rhythmReviewReport?.isFlashActive
                    ? 'bg-[#1A1308] border-[#F28C28]/60'
                    : ''
                }`}
              />

              {injectedForBeat.length > 0 && (
                <div className="mt-2 rounded-lg px-3 py-2 border border-[#F28C28]/30 bg-[#12161A] text-xs leading-relaxed text-[#D7E2E7]">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] mb-1">
                    Added Rhythm
                  </div>
                  <p>
                    {segmentTextWithRhythmHighlights(spokenVal, injectedForBeat).map((seg, sIdx) =>
                      seg.highlighted ? (
                        <mark
                          key={sIdx}
                          className="bg-[#F28C28]/25 text-[#FDE68A] px-1 py-0.5 rounded border-b border-[#F28C28] font-semibold"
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

            {/* Scannable 2-Column Wrapped Director Metadata Grid (Zero '...' truncation) */}
            <div
              data-testid={`desktop-beat-director-grid-${idx}`}
              className="pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
            >
              <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                <label
                  htmlFor={`desktop-visual-${beat.id}`}
                  className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#7D939E]"
                >
                  Visual / Shot
                </label>
                <AutoResizeTextarea
                  id={`desktop-visual-${beat.id}`}
                  rows={1}
                  aria-label={`Visual cue for ${beat.section}`}
                  value={beat.visualCue || beat.cameraAndFraming || ''}
                  onChange={(e) => onBeatFieldChange(beat.id, 'visualCue', e.target.value)}
                  placeholder="Camera framing or B-roll cue..."
                  className="w-full bg-transparent text-xs leading-relaxed text-[#D7E2E7] placeholder:text-[#4B606B] focus:text-[#F1F5F6] focus:outline-none"
                />
              </div>

              <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#34D399]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                <label
                  htmlFor={`desktop-delivery-${beat.id}`}
                  className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#34D399]/80"
                >
                  Delivery
                </label>
                <AutoResizeTextarea
                  id={`desktop-delivery-${beat.id}`}
                  rows={1}
                  aria-label={`Delivery note for ${beat.section}`}
                  value={beat.deliveryNote || ''}
                  onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                  placeholder="Tone, pause, or energy cue..."
                  className="w-full bg-transparent text-xs leading-relaxed text-[#A7F3D0] placeholder:text-[#4B606B] focus:text-[#34D399] focus:outline-none"
                />
              </div>

              <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#2BB3C0]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                <label
                  htmlFor={`desktop-sfx-${beat.id}`}
                  className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]"
                >
                  SFX / Cut
                </label>
                <AutoResizeTextarea
                  id={`desktop-sfx-${beat.id}`}
                  rows={1}
                  aria-label={`SFX or cut cue for ${beat.section}`}
                  value={beat.audioOrCutCue || ''}
                  onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                  placeholder="Whoosh, riser, or hard cut..."
                  className="w-full bg-transparent text-xs leading-relaxed text-[#7DE3ED] placeholder:text-[#4B606B] focus:text-[#9CEEF5] focus:outline-none"
                />
              </div>

              <div className="rounded-lg bg-[#0D1418]/65 border border-white/[0.06] focus-within:border-[#F28C28]/60 px-3 py-2 space-y-1 transition-colors min-w-0">
                <label
                  htmlFor={`desktop-onscreen-${beat.id}`}
                  className="block text-[10px] font-mono uppercase tracking-[0.12em] text-[#F28C28]"
                >
                  On-Screen
                </label>
                <AutoResizeTextarea
                  id={`desktop-onscreen-${beat.id}`}
                  rows={1}
                  aria-label={`On-screen text for ${beat.section}`}
                  value={beat.onScreenText || ''}
                  onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                  placeholder="Optional text overlay..."
                  className="w-full bg-transparent text-xs font-mono leading-relaxed text-[#FDE68A] placeholder:text-[#4B606B] focus:text-[#F28C28] focus:outline-none"
                />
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
};
