import React, { useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  Clock,
  Copy,
  Film,
  HelpCircle,
  Link2,
  Loader2,
  MessageSquare,
  Mic,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Timer,
  X,
} from 'lucide-react';
import {
  NATIVE_IG_STICKER_LABELS,
  STORY_VISUAL_TYPE_LABELS,
  type NativeIgStickerType,
} from '../constants/storyStudio';
import type { NormalizedQuickStoryFrame } from '../utils/quickIgStoriesUtils';

export interface StoryStudioFrameCardProps {
  frame: NormalizedQuickStoryFrame;
  frameIndex: number;
  totalFrames: number;
  isCopied: boolean;
  isRegenerating: boolean;
  onCopy: () => void;
  onUpdateFrame: (patch: Partial<NormalizedQuickStoryFrame>) => void;
  onRegenerateFrame: (instruction: string) => Promise<void>;
}

function getStickerIcon(type: NativeIgStickerType) {
  switch (type) {
    case 'poll':
      return BarChart3;
    case 'question_box':
      return MessageSquare;
    case 'emoji_slider':
      return SlidersHorizontal;
    case 'quiz':
      return HelpCircle;
    case 'link':
      return Link2;
    case 'countdown':
      return Timer;
    case 'add_yours':
    case 'reveal':
      return Sparkles;
    case 'mention':
      return Tag;
    default:
      return Sparkles;
  }
}

function getVisualTypeIcon(type?: NormalizedQuickStoryFrame['visualType']) {
  if (type === 'talking_head') return Mic;
  if (type === 'broll_text') return Film;
  if (type === 'static_photo') return Camera;
  return Film;
}

const QUICK_TWEAK_PRESETS = [
  'Make it punchier',
  'Switch to a Poll sticker',
  'Make it B-roll instead',
  'Different hook angle',
] as const;

export const StoryStudioFrameCard: React.FC<StoryStudioFrameCardProps> = ({
  frame,
  frameIndex,
  totalFrames,
  isCopied,
  isRegenerating,
  onCopy,
  onUpdateFrame,
  onRegenerateFrame,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [regenPopoverOpen, setRegenPopoverOpen] = useState(false);
  const [tweakText, setTweakText] = useState('');

  const frameNumStr = String(frame.frameNumber).padStart(2, '0');
  const totalStr = String(totalFrames).padStart(2, '0');
  const VisualIcon = getVisualTypeIcon(frame.visualType);
  const StickerIcon = frame.stickerSpec ? getStickerIcon(frame.stickerSpec.type) : Sparkles;

  const handleRunRegen = async (instruction: string) => {
    setRegenPopoverOpen(false);
    setIsEditing(false);
    await onRegenerateFrame(instruction);
    setTweakText('');
  };

  return (
    <li
      data-testid={`quick-ig-frame-${frame.frameNumber}`}
      className={`rounded-2xl bg-[#111419]/90 border transition-colors p-4 space-y-3 ${
        isRegenerating
          ? 'border-[#F59E0B]/50 opacity-85'
          : 'border-white/[0.08] hover:border-white/[0.14]'
      }`}
    >
      {/* Top Row: Frame index + clean unboxed metadata + per-frame actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="font-mono text-xs font-semibold text-[#F59E0B] tabular-nums whitespace-nowrap">
            Frame {frameNumStr}/{totalStr}
          </span>
          <span aria-hidden="true" className="text-white/20">
            ·
          </span>
          <span className="text-xs font-medium text-[#F8FAFC] truncate max-w-[180px]">
            {frame.frameRole}
          </span>
          {frame.visualType && (
            <>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-[#94A3B8] whitespace-nowrap">
                <VisualIcon className="w-3 h-3 text-[#CBD5E1]" aria-hidden="true" />
                <span>{STORY_VISUAL_TYPE_LABELS[frame.visualType]}</span>
              </span>
            </>
          )}
          {typeof frame.estimatedSeconds === 'number' && frame.estimatedSeconds > 0 && (
            <>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#94A3B8] tabular-nums whitespace-nowrap">
                <Clock className="w-3 h-3" aria-hidden="true" />
                <span>~{frame.estimatedSeconds}s</span>
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Desktop-only Single-Frame Regenerate & Inline Edit controls */}
          <button
            type="button"
            disabled={isRegenerating}
            data-testid={`story-frame-regen-${frame.frameNumber}`}
            onClick={() => setRegenPopoverOpen((prev) => !prev)}
            aria-label={`Regenerate Frame ${frameNumStr}`}
            aria-expanded={regenPopoverOpen}
            className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-amber-500/15 border border-white/[0.08] hover:border-[#F59E0B]/40 text-[11px] text-[#CBD5E1] hover:text-[#FDE68A] cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isRegenerating ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-[#F59E0B]" />
                <span>Regenerating...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3 h-3" />
                <span>Regenerate</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isRegenerating}
            data-testid={`story-frame-edit-${frame.frameNumber}`}
            onClick={() => {
              setIsEditing((prev) => !prev);
              setRegenPopoverOpen(false);
            }}
            aria-label={isEditing ? `Done editing Frame ${frameNumStr}` : `Edit Frame ${frameNumStr}`}
            className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors whitespace-nowrap disabled:opacity-50 ${
              isEditing
                ? 'bg-amber-500/15 border-[#F59E0B]/45 text-[#FDE68A]'
                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-[#CBD5E1]'
            }`}
          >
            <Pencil className="w-3 h-3" />
            <span>{isEditing ? 'Done' : 'Edit'}</span>
          </button>

          <button
            type="button"
            onClick={onCopy}
            aria-label={`Copy Frame ${frameNumStr}`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-[#CBD5E1] cursor-pointer transition-colors whitespace-nowrap"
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
      </div>

      {/* Inline Single-Frame Regeneration Tweak Bar (Desktop) */}
      {regenPopoverOpen && !isRegenerating && (
        <div
          data-testid={`story-frame-regen-panel-${frame.frameNumber}`}
          className="hidden md:block rounded-xl bg-[#0B0D10]/90 border border-[#F59E0B]/30 p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#FDE68A]">
              Regenerate Frame {frameNumStr} only (surrounding frames stay intact)
            </span>
            <button
              type="button"
              onClick={() => setRegenPopoverOpen(false)}
              aria-label="Close regenerate options"
              className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TWEAK_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void handleRunRegen(preset)}
                className="px-2.5 py-1 rounded-lg bg-[#151922] hover:bg-amber-500/15 border border-white/[0.08] hover:border-[#F59E0B]/40 text-[11px] text-[#CBD5E1] hover:text-[#FDE68A] transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid={`story-frame-regen-input-${frame.frameNumber}`}
              value={tweakText}
              onChange={(e) => setTweakText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleRunRegen(tweakText);
                }
              }}
              placeholder="Optional tweak (e.g. shorter, add Question Box, B-roll shot)..."
              className="flex-1 h-8 px-2.5 rounded-lg bg-[#111419] border border-white/[0.1] focus:border-[#F59E0B]/60 text-xs text-[#F8FAFC] placeholder:text-[#64748B] outline-none"
            />
            <button
              type="button"
              data-testid={`story-frame-regen-submit-${frame.frameNumber}`}
              onClick={() => void handleRunRegen(tweakText)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Run</span>
            </button>
          </div>
        </div>
      )}

      {/* Visual Direction */}
      {isEditing ? (
        <div className="space-y-2.5">
          <div>
            <label
              htmlFor={`frame-visual-${frameIndex}`}
              className="block text-[11px] text-[#94A3B8] mb-1"
            >
              Visual Direction
            </label>
            <input
              id={`frame-visual-${frameIndex}`}
              type="text"
              value={frame.visualCue}
              onChange={(e) => onUpdateFrame({ visualCue: e.target.value })}
              className="w-full h-9 px-3 rounded-lg bg-[#0B0D10] border border-white/[0.12] focus:border-[#F59E0B]/60 text-xs text-[#F8FAFC] outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={`frame-text-${frameIndex}`}
              className="block text-[11px] text-[#94A3B8] mb-1"
            >
              On-Screen Text
            </label>
            <textarea
              id={`frame-text-${frameIndex}`}
              rows={2}
              value={frame.onScreenText}
              onChange={(e) => onUpdateFrame({ onScreenText: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-white/[0.12] focus:border-[#F59E0B]/60 text-sm text-[#F8FAFC] outline-none resize-y"
            />
          </div>
          {frame.visualType !== 'static_photo' && (
            <div>
              <label
                htmlFor={`frame-spoken-${frameIndex}`}
                className="block text-[11px] text-[#94A3B8] mb-1"
              >
                Spoken Script (Talking Head)
              </label>
              <textarea
                id={`frame-spoken-${frameIndex}`}
                rows={2}
                value={frame.spokenScript || ''}
                onChange={(e) =>
                  onUpdateFrame({
                    spokenScript: e.target.value.trim() ? e.target.value : null,
                  })
                }
                placeholder="Optional spoken line for camera clip..."
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-white/[0.12] focus:border-[#F59E0B]/60 text-xs text-[#E2E8F0] outline-none resize-y"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {frame.visualCue && (
            <div className="text-xs text-[#94A3B8] leading-relaxed">
              <span className="text-[11px] font-medium text-[#64748B] mr-1.5">Visual:</span>
              <span className="text-[#CBD5E1]">{frame.visualCue}</span>
            </div>
          )}

          {/* On-Screen Overlay Text */}
          <div className="rounded-xl bg-[#0B0D10]/75 border border-white/[0.06] px-3.5 py-2.5">
            <div className="text-[11px] text-[#64748B] mb-1">On-Screen Text</div>
            <p className="text-sm text-[#F8FAFC] leading-relaxed font-medium">
              {frame.onScreenText}
            </p>
          </div>

          {/* Spoken Script (ONLY rendered when present & non-empty) */}
          {frame.spokenScript && frame.spokenScript.trim().length > 0 && (
            <div className="text-xs text-[#CBD5E1] leading-relaxed">
              <span className="text-[11px] font-medium text-[#94A3B8] mr-1.5">Spoken:</span>
              <span className="italic text-[#E2E8F0]">&ldquo;{frame.spokenScript}&rdquo;</span>
            </div>
          )}
        </div>
      )}

      {/* Interactive Native IG Sticker Card (structured stickerSpec OR legacy fallback) */}
      {frame.stickerSpec ? (
        <div
          data-testid={`story-frame-sticker-${frame.frameNumber}`}
          className="rounded-xl bg-cyan-500/[0.07] border border-cyan-400/25 px-3 py-2.5 space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE]">
              <StickerIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{NATIVE_IG_STICKER_LABELS[frame.stickerSpec.type] || frame.stickerSpec.type}</span>
            </div>
            {frame.stickerSpec.placementNote && (
              <span className="text-[11px] text-[#94A3B8] truncate max-w-[260px]">
                {frame.stickerSpec.placementNote}
              </span>
            )}
          </div>
          <div className="text-xs text-[#F8FAFC] font-medium">{frame.stickerSpec.promptText}</div>
          {Array.isArray(frame.stickerSpec.options) && frame.stickerSpec.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {frame.stickerSpec.options.map((opt, optIdx) => (
                <span
                  key={`${opt}-${optIdx}`}
                  className="px-2 py-0.5 rounded-md bg-[#0B0D10]/80 border border-cyan-400/20 text-[11px] text-[#E2E8F0]"
                >
                  {opt}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : frame.interactiveSticker ? (
        <div className="text-xs text-[#22D3EE] pt-0.5">
          <span className="text-[#94A3B8] mr-1.5">Sticker:</span>
          <span>{frame.interactiveSticker}</span>
        </div>
      ) : null}

      {/* Retention Note Footer */}
      {frame.retentionNote && (
        <div className="pt-2 border-t border-white/[0.06] text-[11px] text-[#94A3B8] leading-snug">
          <span className="text-[#64748B] mr-1">Retention:</span>
          <span>{frame.retentionNote}</span>
        </div>
      )}
    </li>
  );
};
