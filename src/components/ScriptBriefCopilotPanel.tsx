import React, { useEffect, useRef } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  Loader2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';

export interface BriefCopilotPatch {
  expressTopic?: string;
  expressProof?: string;
  expressVideoGoal?: string;
  expressDeliveryFormat?: string;
  subject?: string;
  hook_angle?: string;
  personal_proof?: string;
  video_goal?: string;
  shoot_style?: string;
  storyAngleAnswer?: string;
  mustIncludeLine?: string;
  targetDurationSec?: 20 | 35 | 45 | 60 | 90;
  patchSummary?: string;
}

export interface BriefCopilotContextUsed {
  hasDna: boolean;
  hasBrainMemory: boolean;
  hasChannelPulse: boolean;
}

export interface BriefCopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestedPatch?: BriefCopilotPatch | null;
  followUpChips?: string[];
  applied?: boolean;
  undone?: boolean;
}

export const BRIEF_COPILOT_STARTER_PROMPTS = [
  'Give me 3 raw hooks for my niche',
  'Flip this angle to my story',
  'Sharpen my brief for retention',
] as const;

const PATCH_FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  expressTopic: 'Topic / Scene',
  expressProof: 'Proof / Mood',
  expressVideoGoal: 'Video Goal',
  expressDeliveryFormat: 'Delivery',
  subject: 'Idea',
  hook_angle: 'Opening Hook',
  personal_proof: 'Personal Proof',
  video_goal: 'Goal',
  shoot_style: 'Delivery',
  storyAngleAnswer: 'Story Angle',
  mustIncludeLine: 'Must-Include',
  targetDurationSec: 'Duration',
});

export function getPatchEntries(patch?: BriefCopilotPatch | null): Array<{
  key: string;
  label: string;
  value: string;
}> {
  if (!patch) return [];
  const orderedKeys = [
    'expressTopic',
    'expressProof',
    'expressVideoGoal',
    'expressDeliveryFormat',
    'subject',
    'hook_angle',
    'personal_proof',
    'storyAngleAnswer',
    'video_goal',
    'shoot_style',
    'mustIncludeLine',
    'targetDurationSec',
  ] as const;

  const entries: Array<{ key: string; label: string; value: string }> = [];
  for (const key of orderedKeys) {
    const raw = patch[key];
    if (raw === undefined || raw === null || raw === '') continue;
    entries.push({
      key,
      label: PATCH_FIELD_LABELS[key] || key,
      value: key === 'targetDurationSec' ? `${raw}s` : String(raw),
    });
  }
  return entries;
}

export interface ScriptBriefCopilotPanelProps {
  messages: BriefCopilotMessage[];
  inputValue: string;
  isLoading: boolean;
  errorMessage: string | null;
  canUndo: boolean;
  mode: 'express' | 'advanced';
  sourceReelHandle?: string | null;
  contextUsed?: BriefCopilotContextUsed | null;
  onChangeInput: (val: string) => void;
  onSendMessage: (messageText?: string) => void;
  onApplyPatch: (messageId: string, patch: BriefCopilotPatch) => void;
  onUndoPatch: (messageId?: string) => void;
  onRetryLast?: () => void;
  onCloseDesktop?: () => void;
  isMobile?: boolean;
}

export const ScriptBriefCopilotPanel: React.FC<ScriptBriefCopilotPanelProps> = ({
  messages,
  inputValue,
  isLoading,
  errorMessage,
  canUndo,
  mode,
  sourceReelHandle,
  contextUsed,
  onChangeInput,
  onSendMessage,
  onApplyPatch,
  onUndoPatch,
  onRetryLast,
  onCloseDesktop,
  isMobile = false,
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || isLoading) return;
    onSendMessage(inputValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (inputValue.trim() && !isLoading) {
        onSendMessage(inputValue);
      }
    }
  };

  const latestAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const activeContextSources = contextUsed
    ? [
        contextUsed.hasDna ? 'DNA' : null,
        contextUsed.hasBrainMemory ? 'Brain' : null,
        contextUsed.hasChannelPulse ? 'Channel Pulse' : null,
      ].filter((label): label is string => Boolean(label))
    : [];

  return (
    <section
      aria-label="Ask AI Co-Pilot"
      data-testid="brief-copilot-panel"
      className={`flex flex-col min-h-0 overflow-hidden bg-[#080C10] ${
        isMobile ? 'h-full' : 'border-l border-[#18242C] h-full'
      }`}
    >
      {/* Sub-header (always on desktop; on mobile only when Undo is available to avoid duplicating the tab bar) */}
      {(!isMobile || canUndo) && (
      <div className="px-3.5 py-2.5 border-b border-[#18242C] bg-[#0A0F14] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-6 w-6 rounded-md bg-[#12262C] border border-[#2BB3C0]/35 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-[#F1F5F6] truncate">
                Ask AI Co-Pilot
              </span>
              <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium bg-emerald-500/12 border border-emerald-400/30 text-emerald-300 shrink-0 tabular-nums">
                0 cr
              </span>
            </div>
            <p className="text-[11px] text-[#7D939E] truncate leading-tight">
              {sourceReelHandle
                ? `Sharpening ${mode === 'express' ? 'Express' : 'Advanced'} brief from @${sourceReelHandle}`
                : `Sharpening your ${mode === 'express' ? 'Express' : 'Advanced'} brief`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canUndo && (
            <button
              type="button"
              data-testid="copilot-header-undo-btn"
              onClick={() => onUndoPatch()}
              className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg border border-[#2A3B46] bg-[#10181F] hover:border-[#F28C28]/60 text-[11px] font-medium text-[#D6E3E8] hover:text-[#FEF3C7] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-3 h-3 text-[#F28C28]" aria-hidden="true" />
              <span>Undo</span>
            </button>
          )}
          {!isMobile && onCloseDesktop && (
            <button
              type="button"
              aria-label="Close Ask AI panel"
              data-testid="copilot-close-desktop-btn"
              onClick={onCloseDesktop}
              className="inline-flex items-center justify-center h-7 w-7 rounded-lg border border-[#1E2C35] bg-[#0E161C] text-[#7D939E] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      )}

      {/* Grounding Status Pill (always visible on both desktop & mobile once Ask AI replies) */}
      {contextUsed && (
        <div className="px-3.5 py-1.5 border-b border-[#18242C] bg-[#090E13] shrink-0">
          <div
            data-testid="copilot-context-pill"
            className={`inline-flex items-center gap-1.5 max-w-full rounded-md border px-2 py-0.5 text-[10.5px] font-medium leading-tight ${
              activeContextSources.length > 0
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                activeContextSources.length > 0 ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              {activeContextSources.length > 0
                ? `Grounded in ${activeContextSources.join(' · ')}`
                : 'Calibrate DNA for sharper hooks'}
            </span>
          </div>
        </div>
      )}

      {/* Messages / Empty State */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="py-3 space-y-3.5">
            <div className="rounded-xl border border-[#1B2932] bg-[#0C1318] p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6FAFC]">
                <MessageSquare className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>Direct before you generate</span>
              </div>
              <p className="text-xs text-[#91A5B0] leading-relaxed">
                Brainstorm raw hooks, flip the viral angle to your own story, and apply suggestions
                straight into your brief — free before spending script credits.
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-[11px] font-medium text-[#7D939E] uppercase tracking-wider">
                Quick starters
              </span>
              <div className="flex flex-col gap-2">
                {BRIEF_COPILOT_STARTER_PROMPTS.map((starter, idx) => (
                  <button
                    key={starter}
                    type="button"
                    disabled={isLoading}
                    data-testid={`copilot-starter-${idx}`}
                    onClick={() => onSendMessage(starter)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#1E2E38] bg-[#0D151B] hover:border-[#2BB3C0]/60 hover:bg-[#112028] text-left text-xs font-medium text-[#D6E3E8] hover:text-[#F1F5F6] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span className="min-w-0 leading-snug">{starter}</span>
                    <Sparkles
                      className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0 opacity-80"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const patchEntries = getPatchEntries(msg.suggestedPatch);
            const showFollowUps =
              msg.role === 'assistant' &&
              msg.id === latestAssistantId &&
              !isLoading &&
              Array.isArray(msg.followUpChips) &&
              msg.followUpChips.length > 0;

            return (
              <div
                key={msg.id}
                data-testid={
                  msg.role === 'user' ? 'copilot-user-message' : 'copilot-assistant-message'
                }
                className={`space-y-2 ${msg.role === 'user' ? 'flex flex-col items-end' : ''}`}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'max-w-[88%] rounded-2xl rounded-br-sm px-3.5 py-2.5 bg-[#192630] border border-[#283B48] text-xs text-[#F1F5F6] leading-relaxed whitespace-pre-wrap break-words'
                      : 'w-full rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[#0D1419] border border-[#1D2B34] text-xs text-[#E2EBEE] leading-relaxed whitespace-pre-wrap break-words'
                  }
                >
                  {msg.text}
                </div>

                {/* Suggested Brief Patch Card */}
                {msg.role === 'assistant' && msg.suggestedPatch && patchEntries.length > 0 && (
                  <div
                    data-testid="copilot-patch-card"
                    className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                      msg.applied && !msg.undone
                        ? 'border-emerald-500/40 bg-[#0B1714]'
                        : 'border-[#F28C28]/40 bg-[#14110D]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#FDE68A]">
                          {msg.suggestedPatch.patchSummary || 'Suggested brief update'}
                        </div>
                        <div className="text-[10.5px] text-[#9EB1BC]">
                          {patchEntries.length} {patchEntries.length === 1 ? 'field' : 'fields'} ready
                        </div>
                      </div>
                      {msg.applied && !msg.undone ? (
                        <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 shrink-0">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>Applied</span>
                        </span>
                      ) : msg.undone ? (
                        <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium bg-white/[0.06] border border-white/[0.12] text-[#A1B2BC] shrink-0">
                          Reverted
                        </span>
                      ) : null}
                    </div>

                    <dl className="space-y-1.5">
                      {patchEntries.map((entry) => (
                        <div
                          key={entry.key}
                          className="rounded-lg bg-black/25 border border-white/[0.06] px-2.5 py-1.5 text-[11px] space-y-0.5"
                        >
                          <dt className="font-mono text-[10px] uppercase tracking-wider text-[#F28C28]">
                            {entry.label}
                          </dt>
                          <dd className="text-[#E9F0F3] leading-snug break-words">{entry.value}</dd>
                        </div>
                      ))}
                    </dl>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {!msg.applied || msg.undone ? (
                        <button
                          type="button"
                          data-testid="copilot-apply-brief-btn"
                          onClick={() => onApplyPatch(msg.id, msg.suggestedPatch!)}
                          className="flex-1 min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg bg-[#F28C28] hover:bg-[#FF9E3D] text-[#070B0E] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Apply to Brief</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="copilot-undo-brief-btn"
                          onClick={() => onUndoPatch(msg.id)}
                          className="flex-1 min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg border border-emerald-400/45 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Undo</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Follow-up Quick Chips (strictly <= 32 chars each, wraps cleanly on 390px) */}
                {showFollowUps && (
                  <div
                    data-testid="copilot-followup-chips"
                    className="flex flex-wrap gap-1.5 pt-0.5 pr-1"
                  >
                    {msg.followUpChips!.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => onSendMessage(chip)}
                        className="min-h-[44px] md:min-h-[30px] px-3 py-1.5 rounded-lg border border-[#1E2E38] bg-[#0C141A] hover:border-[#2BB3C0]/60 text-[11.5px] font-medium text-[#B8CBD4] hover:text-[#E6FAFC] transition-colors cursor-pointer text-left leading-tight"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {isLoading && (
          <div
            data-testid="copilot-loading-indicator"
            className="rounded-xl border border-[#1D2B34] bg-[#0D1419] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#9EB1BC]"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0] shrink-0" />
            <span>Thinking like a director…</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            data-testid="copilot-error-banner"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2 flex-wrap"
          >
            <div className="flex items-start gap-1.5 min-w-0 flex-1">
              <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
              <span className="break-words">{errorMessage}</span>
            </div>
            {onRetryLast && (
              <button
                type="button"
                onClick={onRetryLast}
                className="min-h-[44px] md:min-h-[30px] px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-3.5 py-2.5 border-t border-[#18242C] bg-[#0A0F14] flex items-end gap-2 shrink-0"
      >
        <textarea
          ref={inputRef}
          rows={1}
          maxLength={800}
          disabled={isLoading}
          data-testid="copilot-chat-input"
          value={inputValue}
          onChange={(e) => onChangeInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask for hooks, angle flips..."
          className="flex-1 min-w-0 min-h-[44px] max-h-[104px] px-3 py-2.5 rounded-xl bg-[#070B0E] border border-[#22313B] focus:border-[#2BB3C0] focus:outline-none text-base md:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] resize-none leading-snug disabled:opacity-60"
        />
        <button
          type="submit"
          aria-label="Send message to Ask AI"
          data-testid="copilot-send-btn"
          disabled={isLoading || !inputValue.trim()}
          className="h-[44px] w-[44px] rounded-xl bg-[#2BB3C0] hover:bg-[#4CC9D4] text-[#051014] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ArrowUp className="w-4 h-4" />
          )}
        </button>
      </form>
    </section>
  );
};
