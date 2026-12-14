import React from 'react';
import {
  Clapperboard,
  Columns2,
  FileText,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ScriptBlueprint, TimelineBeat } from '../types/script';
import {
  computeSpokenScriptMetrics,
  type ScriptStudioViewMode,
} from '../utils/agentScriptPipelineUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface ScriptStudioAdaptiveEditorProps {
  script: ScriptBlueprint;
  activeView: ScriptStudioViewMode;
  onChangeView: (view: ScriptStudioViewMode) => void;
  onBeatFieldChange: (beatId: string, field: keyof TimelineBeat, value: string) => void;
  onAddBeat: () => void;
  onRemoveBeat: (beatId: string) => void;
  onRequestRewriteBeat: (beatId: string) => void;
  rewritingBeatId: string | null;
  rewriteInstruction: string;
  onChangeRewriteInstruction: (val: string) => void;
  onApplyRewriteBeat: (beatId: string) => void;
  onCancelRewriteBeat: () => void;
  isRewriting: boolean;
  rewriteError: string | null;
  cameraGear?: string;
  focusedBeatId?: string | null;
}

const VIEW_TABS: Array<{
  id: ScriptStudioViewMode;
  label: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'spoken',
    label: 'Spoken Script',
    icon: <FileText className="w-3.5 h-3.5" />,
  },
  {
    id: 'two_column',
    label: '2-Column Shoot Sheet',
    icon: <Columns2 className="w-3.5 h-3.5" />,
  },
  {
    id: 'shot_list',
    label: 'Shot List',
    icon: <Clapperboard className="w-3.5 h-3.5" />,
  },
];

export const ScriptStudioAdaptiveEditor: React.FC<ScriptStudioAdaptiveEditorProps> = ({
  script,
  activeView,
  onChangeView,
  onBeatFieldChange,
  onAddBeat,
  onRemoveBeat,
  onRequestRewriteBeat,
  rewritingBeatId,
  rewriteInstruction,
  onChangeRewriteInstruction,
  onApplyRewriteBeat,
  onCancelRewriteBeat,
  isRewriting,
  rewriteError,
  cameraGear,
  focusedBeatId,
}) => {
  const fullSpokenText =
    script.timeline
      .map((b) => (b.spokenScript || b.voiceover || '').trim())
      .filter(Boolean)
      .join('\n\n') ||
    script.full_spoken_script ||
    '';

  const metrics = computeSpokenScriptMetrics(fullSpokenText);

  const renderInlineRewriteBar = (beat: TimelineBeat) => {
    if (rewritingBeatId !== beat.id) return null;
    return (
      <div className="mt-3 pt-3 border-t border-[#222B35] space-y-2">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={rewriteInstruction}
            onChange={(e) => onChangeRewriteInstruction(e.target.value)}
            placeholder={`How should we rewrite "${beat.section}"? (e.g., tighter hook${cameraGear ? ` using ${cameraGear}` : ''})`}
            className="flex-1 px-3 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#64748B] bg-[#0B0E11] border border-[#222B35] rounded-md focus:outline-none focus:border-[#E89D3C]/60"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onApplyRewriteBeat(beat.id)}
              disabled={isRewriting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0E11] bg-[#E89D3C] hover:bg-[#F2AA4C] rounded-md cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3 h-3" />
              {isRewriting ? 'Rewriting...' : 'Apply Rewrite'}
            </button>
            <button
              type="button"
              onClick={onCancelRewriteBeat}
              className="px-2.5 py-1.5 text-xs text-[#94A3B8] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
        {rewriteError && (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {rewriteError}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Non-Destructive Adaptive View Switcher + Live Spoken Read-Time Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222B35] bg-[#13181E] px-3.5 py-2.5">
        <div
          data-testid="script-studio-view-switcher"
          role="tablist"
          aria-label="Script Studio editor view"
          className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#0B0E11] border border-[#222B35]"
        >
          {VIEW_TABS.map((tab) => {
            const isSelected = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`studio-view-tab-${tab.id}`}
                onClick={() => onChangeView(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#123138] text-[#F4F6F8] border border-[#38B27A]/45 shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#F4F6F8] border border-transparent'
                }`}
              >
                <span className={isSelected ? 'text-[#38B27A]' : 'text-[#64748B]'}>
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div
            data-testid="script-studio-spoken-metrics"
            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0B0E11] border border-[#222B35] font-mono text-[11px] tabular-nums text-[#CBD5E1]"
          >
            <span>
              <strong className="text-[#F4F6F8]">{metrics.wordCount}</strong> words
            </span>
            <span className="text-[#475569]">·</span>
            <span className="text-[#38B27A] font-medium">
              {metrics.formattedDuration} read
            </span>
          </div>

          <button
            type="button"
            onClick={onAddBeat}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#F4F6F8] bg-[#0B0E11] border border-[#222B35] hover:border-[#E89D3C]/60 rounded-lg cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#E89D3C]" />
            {activeView === 'shot_list' ? 'Add Shot' : 'Add Section'}
          </button>
        </div>
      </div>

      {/* VIEW 1: SPOKEN SCRIPT / TELEPROMPTER VIEW (Talking Head) */}
      {activeView === 'spoken' && (
        <div
          data-testid="script-studio-spoken-view"
          className="space-y-3"
        >
          {script.timeline.map((beat, idx) => {
            const spokenVal = beat.spokenScript || beat.voiceover || '';
            const isFocused = focusedBeatId === beat.id;
            return (
              <div
                key={beat.id}
                data-beat-id={beat.id}
                data-testid={`spoken-section-card-${idx}`}
                className={`rounded-xl border bg-[#0F141A] p-4 sm:p-5 transition-colors ${
                  isFocused
                    ? 'border-[#E89D3C] ring-1 ring-[#E89D3C]/40'
                    : 'border-[#222B35] hover:border-[#303D4A]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#1D252E]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <input
                      type="text"
                      aria-label={`Section name for beat ${idx + 1}`}
                      value={beat.section}
                      onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                      className="font-display text-[15px] uppercase tracking-[0.08em] font-semibold text-[#E89D3C] bg-transparent border-b border-transparent hover:border-[#222B35] focus:border-[#E89D3C] focus:outline-none min-w-[90px] max-w-[200px]"
                    />
                    <input
                      type="text"
                      aria-label={`Timecode for ${beat.section}`}
                      value={beat.timeSegment}
                      onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                      className="font-mono text-[11px] tabular-nums text-[#94A3B8] bg-[#13181E] border border-[#222B35] rounded px-2 py-0.5 w-24 focus:outline-none focus:border-[#38B27A]/60"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRequestRewriteBeat(beat.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] bg-[#13181E] border border-[#222B35] hover:border-[#E89D3C]/50 hover:text-white rounded-md cursor-pointer transition-colors"
                    >
                      Rewrite
                    </button>
                    {script.timeline.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${beat.section}`}
                        onClick={() => onRemoveBeat(beat.id)}
                        className="p-1.5 text-[#64748B] hover:text-[#F87171] rounded cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Verbatim Spoken Script Block (Inter, clean teleprompter readability) */}
                <AutoResizeTextarea
                  rows={2}
                  data-testid={`spoken-script-textarea-${idx}`}
                  aria-label={`Spoken script for ${beat.section}`}
                  value={spokenVal}
                  placeholder="Write your verbatim spoken dialogue here..."
                  onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                  className="w-full bg-transparent text-[15px] sm:text-[16px] leading-[1.7] text-[#F4F6F8] placeholder:text-[#475569] focus:outline-none resize-none"
                />

                {/* Optional subtle inline delivery cue ([pause], [lean in], etc.) */}
                <div className="mt-3 pt-2.5 border-t border-[#1A222B] flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#64748B] shrink-0">
                    Delivery Note
                  </span>
                  <input
                    type="text"
                    aria-label={`Delivery note for ${beat.section}`}
                    value={beat.deliveryNote || ''}
                    onChange={(e) => onBeatFieldChange(beat.id, 'deliveryNote', e.target.value)}
                    placeholder="Optional subtle cue e.g. [pause] · [lean in] · [drop energy]"
                    className="flex-1 bg-transparent font-mono text-[11.5px] text-[#38B27A] placeholder:text-[#475569] focus:outline-none"
                  />
                </div>

                {renderInlineRewriteBar(beat)}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: 2-COLUMN SHOOT-READY VIEW (Voiceover + B-Roll & Hybrid) */}
      {activeView === 'two_column' && (
        <div
          data-testid="script-studio-two-column-view"
          className="space-y-3"
        >
          {/* Column Header Row (desktop) */}
          <div className="hidden md:grid md:grid-cols-2 gap-4 px-4 py-2 rounded-lg bg-[#13181E] border border-[#222B35]">
            <span className="font-display text-[12px] uppercase tracking-[0.08em] text-[#E89D3C] font-semibold">
              Spoken Line (Verbatim)
            </span>
            <span className="font-display text-[12px] uppercase tracking-[0.08em] text-[#38B27A] font-semibold">
              Shot / Framing / B-Roll / Lighting / On-Screen Text
            </span>
          </div>

          {script.timeline.map((beat, idx) => {
            const spokenVal = beat.spokenScript || beat.voiceover || '';
            const isFocused = focusedBeatId === beat.id;
            return (
              <div
                key={beat.id}
                data-beat-id={beat.id}
                className={`rounded-xl border bg-[#0F141A] p-4 transition-colors ${
                  isFocused
                    ? 'border-[#E89D3C] ring-1 ring-[#E89D3C]/40'
                    : 'border-[#222B35]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-[#1D252E]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      aria-label={`Section for row ${idx + 1}`}
                      value={beat.section}
                      onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                      className="font-display text-[14px] uppercase tracking-[0.06em] font-semibold text-[#F4F6F8] bg-transparent focus:outline-none w-32"
                    />
                    <input
                      type="text"
                      aria-label={`Timecode for ${beat.section}`}
                      value={beat.timeSegment}
                      onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                      className="font-mono text-[11px] tabular-nums text-[#94A3B8] bg-[#13181E] border border-[#222B35] rounded px-2 py-0.5 w-24 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRequestRewriteBeat(beat.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] bg-[#13181E] border border-[#222B35] hover:border-[#E89D3C]/50 rounded-md cursor-pointer"
                    >
                      Rewrite
                    </button>
                    {script.timeline.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${beat.section}`}
                        onClick={() => onRemoveBeat(beat.id)}
                        className="p-1.5 text-[#64748B] hover:text-[#F87171] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Left: Verbatim Spoken Line */}
                  <div className="space-y-1.5">
                    <label className="md:hidden block font-display text-[11px] uppercase tracking-[0.08em] text-[#E89D3C] font-semibold">
                      Spoken Line
                    </label>
                    <AutoResizeTextarea
                      rows={2}
                      data-testid={`two-col-spoken-${idx}`}
                      aria-label={`Spoken line for ${beat.section}`}
                      value={spokenVal}
                      placeholder="Exact spoken dialogue or voiceover line..."
                      onChange={(e) => onBeatFieldChange(beat.id, 'spokenScript', e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#0B0E11] border border-[#222B35] focus:border-[#E89D3C]/60 focus:outline-none text-[14px] leading-relaxed text-[#F4F6F8] placeholder:text-[#475569]"
                    />
                  </div>

                  {/* Right: Visual Shot / B-Roll / Lighting + On-Screen Text */}
                  <div className="space-y-2">
                    <label className="md:hidden block font-display text-[11px] uppercase tracking-[0.08em] text-[#38B27A] font-semibold">
                      Shot / Framing / B-Roll / Lighting
                    </label>
                    <AutoResizeTextarea
                      rows={2}
                      aria-label={`Visual cue for ${beat.section}`}
                      value={beat.visualCue || beat.cameraAndFraming || ''}
                      placeholder="Camera framing, cutaway B-roll, practical lighting, or movement..."
                      onChange={(e) => onBeatFieldChange(beat.id, 'visualCue', e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#0B0E11] border border-[#222B35] focus:border-[#38B27A]/60 focus:outline-none text-[13.5px] leading-relaxed text-[#CBD5E1] placeholder:text-[#475569]"
                    />
                    <input
                      type="text"
                      aria-label={`On-screen text for ${beat.section}`}
                      value={beat.onScreenText || ''}
                      onChange={(e) => onBeatFieldChange(beat.id, 'onScreenText', e.target.value)}
                      placeholder="On-screen text / graphic overlay (optional)"
                      className="w-full px-2.5 py-1.5 rounded-md bg-[#13181E] border border-[#222B35] focus:border-[#E89D3C]/50 focus:outline-none font-mono text-[11px] text-[#E89D3C] placeholder:text-[#475569]"
                    />
                  </div>
                </div>

                {renderInlineRewriteBar(beat)}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 3: CINEMATIC SHOT LIST VIEW (Timecoded Rows) */}
      {activeView === 'shot_list' && (
        <div
          data-testid="script-studio-shot-list-view"
          className="rounded-xl border border-[#222B35] bg-[#0F141A] overflow-x-auto"
        >
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#222B35] bg-[#13181E]">
                <th className="py-2.5 px-3 font-display text-[11.5px] uppercase tracking-[0.08em] text-[#94A3B8] w-32">
                  Timecode
                </th>
                <th className="py-2.5 px-3 font-display text-[11.5px] uppercase tracking-[0.08em] text-[#F4F6F8]">
                  Shot / Framing / Camera Move
                </th>
                <th className="py-2.5 px-3 font-display text-[11.5px] uppercase tracking-[0.08em] text-[#CBD5E1]">
                  Lighting / Visual Note
                </th>
                <th className="py-2.5 px-3 font-display text-[11.5px] uppercase tracking-[0.08em] text-[#E89D3C] w-52">
                  Audio / SFX
                </th>
                <th className="py-2.5 px-3 w-20 text-right font-display text-[11.5px] uppercase tracking-[0.08em] text-[#64748B]">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D252E]">
              {script.timeline.map((beat, idx) => (
                <tr
                  key={beat.id}
                  data-beat-id={beat.id}
                  className="align-top hover:bg-[#13181E]/60 transition-colors"
                >
                  <td className="p-3 space-y-1">
                    <input
                      type="text"
                      aria-label={`Timecode for shot ${idx + 1}`}
                      value={beat.timeSegment}
                      onChange={(e) => onBeatFieldChange(beat.id, 'timeSegment', e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#0B0E11] border border-[#222B35] font-mono text-[11.5px] tabular-nums text-[#E89D3C] focus:outline-none focus:border-[#E89D3C]/60"
                    />
                    <input
                      type="text"
                      aria-label={`Shot label ${idx + 1}`}
                      value={beat.section}
                      onChange={(e) => onBeatFieldChange(beat.id, 'section', e.target.value)}
                      className="w-full px-1 py-0.5 bg-transparent font-mono text-[10px] uppercase tracking-wider text-[#94A3B8] focus:outline-none"
                    />
                  </td>
                  <td className="p-3">
                    <AutoResizeTextarea
                      rows={2}
                      aria-label={`Shot framing and camera move for shot ${idx + 1}`}
                      value={beat.cameraAndFraming || beat.visualCue || ''}
                      placeholder="e.g. Close-up on hands or clean eye-level framing"
                      onChange={(e) =>
                        onBeatFieldChange(beat.id, 'cameraAndFraming', e.target.value)
                      }
                      className="w-full px-2.5 py-1.5 rounded bg-[#0B0E11] border border-[#222B35] text-[13px] text-[#F4F6F8] placeholder:text-[#475569] focus:outline-none focus:border-[#38B27A]/60"
                    />
                  </td>
                  <td className="p-3">
                    <AutoResizeTextarea
                      rows={2}
                      aria-label={`Lighting and visual note for shot ${idx + 1}`}
                      value={beat.actionAndLighting || ''}
                      placeholder="Natural window light, clean background, clear subject action"
                      onChange={(e) =>
                        onBeatFieldChange(beat.id, 'actionAndLighting', e.target.value)
                      }
                      className="w-full px-2.5 py-1.5 rounded bg-[#0B0E11] border border-[#222B35] text-[13px] text-[#CBD5E1] placeholder:text-[#475569] focus:outline-none focus:border-[#38B27A]/60"
                    />
                  </td>
                  <td className="p-3">
                    <AutoResizeTextarea
                      rows={2}
                      aria-label={`Audio or SFX cue for shot ${idx + 1}`}
                      value={beat.audioOrCutCue || ''}
                      placeholder="Sub-bass hit, crisp match cut, foley"
                      onChange={(e) => onBeatFieldChange(beat.id, 'audioOrCutCue', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#0B0E11] border border-[#222B35] font-mono text-[11.5px] text-[#E89D3C] placeholder:text-[#475569] focus:outline-none focus:border-[#E89D3C]/60"
                    />
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onRequestRewriteBeat(beat.id)}
                        className="px-2 py-1 text-[11px] text-[#CBD5E1] hover:text-white bg-[#13181E] border border-[#222B35] rounded cursor-pointer"
                      >
                        Edit
                      </button>
                      {script.timeline.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove shot ${idx + 1}`}
                          onClick={() => onRemoveBeat(beat.id)}
                          className="p-1 text-[#64748B] hover:text-[#F87171] rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
