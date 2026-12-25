import React, { useEffect, useRef } from 'react';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Check,
  Loader2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildCleanPatchSummary,
  dispatchCopilotFollowUpChipClick,
  formatBriefPatchPreviewItems,
  resolveCopilotPatchCtaLabel,
  sanitizeCopilotDisplayText,
  toTypedCopilotActionChip,
  type BriefCopilotCurrentBriefSnapshot,
  type BriefCopilotIdeaOption,
  type BriefCopilotNormalizedPatch,
  type BriefPatchPreviewItem,
  type CopilotActionChip,
  type CopilotIntentMode,
} from '../utils/briefCopilotUtils';

export type { BriefCopilotIdeaOption, CopilotActionChip };
export type BriefCopilotPatch = BriefCopilotNormalizedPatch;

export interface BriefCopilotContextUsed {
  hasDna: boolean;
  hasBrainMemory: boolean;
  hasChannelPulse: boolean;
}

export interface BriefCopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  intentMode?: CopilotIntentMode;
  text: string;
  ideaOptions?: BriefCopilotIdeaOption[];
  selectedIdeaIdx?: number | null;
  suggestedPatch?: BriefCopilotPatch | null;
  followUpChips?: Array<string | CopilotActionChip>;
  applied?: boolean;
  undone?: boolean;
}

export const BRIEF_COPILOT_STARTER_PROMPTS = [
  'Give me 5 ideas in my niche for this format',
  'Break down why this Reel went viral',
  'Help me write a real proof detail',
  'Critique honestly — why might this fail?',
] as const;

const BRIEF_COPILOT_STARTER_KEYS = [
  'studio:briefCopilot.starters.ideas5',
  'studio:briefCopilot.starters.viralBreakdown',
  'studio:briefCopilot.starters.realProof',
  'studio:briefCopilot.starters.honestCritique',
] as const;

export function getPatchEntries(
  patch?: BriefCopilotPatch | null,
  currentBrief?: BriefCopilotCurrentBriefSnapshot | null
): BriefPatchPreviewItem[] {
  return formatBriefPatchPreviewItems(patch, currentBrief);
}

export const handleCopilotFollowUpChipClick = dispatchCopilotFollowUpChipClick;

export interface ScriptBriefCopilotPanelProps {
  messages: BriefCopilotMessage[];
  inputValue: string;
  isLoading: boolean;
  isGenerating?: boolean;
  errorMessage: string | null;
  canUndo: boolean;
  mode: 'express' | 'advanced';
  currentBrief?: BriefCopilotCurrentBriefSnapshot | null;
  sourceReelHandle?: string | null;
  contextUsed?: BriefCopilotContextUsed | null;
  groundedNiche?: string | null;
  onChangeInput: (val: string) => void;
  onSendMessage: (messageText?: string) => void;
  onTriggerGenerate?: () => void;
  onSelectIdea?: (messageId: string, ideaIndex: number, idea: BriefCopilotIdeaOption) => void;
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
  isGenerating = false,
  errorMessage,
  canUndo,
  mode,
  currentBrief,
  sourceReelHandle,
  contextUsed,
  groundedNiche,
  onChangeInput,
  onSendMessage,
  onTriggerGenerate,
  onSelectIdea,
  onApplyPatch,
  onUndoPatch,
  onRetryLast,
  onCloseDesktop,
  isMobile = false,
}) => {
  useRequireNamespace('studio');
  const { t, language } = useLanguage();
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const generateClickLockRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isGenerating) {
      generateClickLockRef.current = false;
    }
  }, [isGenerating]);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const localizedStarterPrompts = BRIEF_COPILOT_STARTER_KEYS.map((key, idx) => {
    const val = t(key);
    return val && val !== key ? val : BRIEF_COPILOT_STARTER_PROMPTS[idx];
  });
  const localizedModeLabel =
    mode === 'express'
      ? t('studio:briefCopilot.modeExpress')
      : t('studio:briefCopilot.modeAdvanced');

  useEffect(() => {
    if (messages.length === 0 && !isLoading) return;
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || isLoading) return;
    // Pass no overrideText so parent clears composer immediately on send
    onSendMessage();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (inputValue.trim() && !isLoading) {
        onSendMessage();
      }
    }
  };

  const latestAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const cleanNiche = (groundedNiche || '').trim();
  const localizedNiche = cleanNiche && language ? translateNicheFromActiveLanguage(cleanNiche) : '';
  const hasDna = Boolean(contextUsed?.hasDna || cleanNiche);
  const activeContextSources = [
    hasDna
      ? localizedNiche
        ? t('studio:briefCopilot.sourceDnaWithNiche', { niche: localizedNiche })
        : t('studio:briefCopilot.sourceDna')
      : null,
    contextUsed?.hasBrainMemory ? t('studio:briefCopilot.sourceBrain') : null,
    contextUsed?.hasChannelPulse ? t('studio:briefCopilot.sourceChannelPulse') : null,
  ].filter((label): label is string => Boolean(label));

  const showContextPill = Boolean(contextUsed || cleanNiche);

  return (
    <section
      aria-label={t('studio:briefCopilot.askAiCoPilot')}
      data-testid="brief-copilot-panel"
      className={`flex flex-col min-h-0 overflow-hidden bg-[#08090a] ${
        isMobile ? 'h-full' : 'border-l border-white/[0.09] h-full'
      }`}
    >
      {/* Sub-header (always on desktop; on mobile only when Undo is available to avoid duplicating the tab bar) */}
      {(!isMobile || canUndo) && (
        <div className="px-3.5 py-2.5 border-b border-white/[0.09] bg-[#111215] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-6 w-6 rounded-md bg-[#191a1f] border border-white/[0.12] flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-semibold text-[#f7f8f8] truncate">
                  {t('studio:briefCopilot.askAiCoPilot')}
                </span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium bg-[#22c55e]/12 border border-[#22c55e]/30 text-[#22c55e] shrink-0 tabular-nums">
                  {t('studio:briefInterview.creditsCount', { count: 0 })}
                </span>
              </div>
              <p className="text-[11px] text-[#8a8f98] truncate leading-tight">
                {sourceReelHandle
                  ? t('studio:auto.sharpeningBriefFrom', { v1: localizedModeLabel, v2: sourceReelHandle })
                  : t('studio:auto.sharpeningYourBrief', { v1: localizedModeLabel })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canUndo && (
              <button
                type="button"
                data-testid="copilot-header-undo-btn"
                onClick={() => onUndoPatch()}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.24] text-[11px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Undo2 className="w-3 h-3 text-[#d0d6e0]" aria-hidden="true" />
                <span>{t('studio:briefCopilot.undo')}</span>
              </button>
            )}
            {!isMobile && onCloseDesktop && (
              <button
                type="button"
                aria-label={t('studio:briefCopilot.closeAskAiPanel')}
                data-testid="copilot-close-desktop-btn"
                onClick={onCloseDesktop}
                className="inline-flex items-center justify-center h-7 w-7 rounded-lg border border-white/[0.1] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.22] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Grounding Status Pill (always synced with the exact active DNA niche used on the left Brief) */}
      {showContextPill && (
        <div className="px-3.5 py-1.5 border-b border-white/[0.09] bg-[#111215]/70 shrink-0">
          <div
            data-testid="copilot-context-pill"
            className={`inline-flex items-center gap-1.5 max-w-full rounded-md border px-2 py-0.5 text-[10.5px] font-medium leading-tight ${
              activeContextSources.length > 0
                ? 'border-[#22c55e]/30 bg-[#22c55e]/12 text-[#bbf7d0]'
                : 'border-white/[0.1] bg-[#191a1f] text-[#8a8f98]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                activeContextSources.length > 0 ? 'bg-[#22c55e]' : 'bg-[#8a8f98]'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              {activeContextSources.length > 0
                ? t('studio:auto.groundedIn', { v1: activeContextSources.join(' · ') })
                : t('studio:auto.calibrateDnaForSharperHooks')}
            </span>
          </div>
        </div>
      )}

      {/* Messages / Empty State */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="py-3 space-y-3.5">
            <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f7f8f8]">
                <MessageSquare className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                <span>{t('studio:briefCopilot.directBeforeYouGenerate')}</span>
              </div>
              <p className="text-xs text-[#8a8f98] leading-relaxed">
                {t('studio:briefCopilot.brainstormNicheSpecificIdeasBreakDown')}
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-[11px] font-medium text-[#8a8f98] uppercase tracking-wider">
                {t('studio:briefCopilot.quickStarters')}
              </span>
              <div className="flex flex-col gap-2">
                {localizedStarterPrompts.map((starter, idx) => (
                  <button
                    key={BRIEF_COPILOT_STARTER_KEYS[idx]}
                    type="button"
                    disabled={isLoading}
                    data-testid={`copilot-starter-${idx}`}
                    onClick={() => onSendMessage(starter)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-left text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span className="min-w-0 leading-snug">{starter}</span>
                    <Sparkles
                      className="w-3.5 h-3.5 text-[#a78bfa] shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const patchEntries = formatBriefPatchPreviewItems(
              msg.suggestedPatch,
              msg.applied && !msg.undone ? null : currentBrief
            );
            const patchSummaryTitle = buildCleanPatchSummary(
              patchEntries,
              msg.suggestedPatch?.patchSummary
            );
            const ideaOptions = Array.isArray(msg.ideaOptions) ? msg.ideaOptions : [];
            const safeDisplayText =
              msg.role === 'assistant' ? sanitizeCopilotDisplayText(msg.text) : msg.text;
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
                {safeDisplayText && (
                  <div
                    className={
                      msg.role === 'user'
                        ? 'max-w-[88%] rounded-2xl rounded-br-sm px-3.5 py-2.5 bg-[#191a1f] border border-white/[0.12] text-xs text-[#f7f8f8] leading-relaxed whitespace-pre-wrap break-words'
                        : 'w-full rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[#111215] border border-white/[0.09] text-xs text-[#d0d6e0] leading-relaxed whitespace-pre-wrap break-words'
                    }
                  >
                    {safeDisplayText}
                  </div>
                )}

                {/* Clickable Niche-Tailored Idea Cards */}
                {msg.role === 'assistant' && ideaOptions.length > 0 && (
                  <div data-testid="copilot-idea-cards" className="space-y-2">
                    {ideaOptions.map((idea, idx) => {
                      const isSelected = msg.selectedIdeaIdx === idx && !msg.undone;
                      return (
                        <div
                          key={`${msg.id}-idea-${idx}`}
                          data-testid={`copilot-idea-card-${idx}`}
                          className={`rounded-xl border p-3 space-y-2 transition-colors ${
                            isSelected
                              ? 'border-[#22c55e]/40 bg-[#0d1912]'
                              : 'border-white/[0.09] bg-[#111215] hover:border-white/[0.18]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="mt-0.5 inline-flex h-5 min-w-[22px] items-center justify-center rounded-md bg-[#38bdf8]/12 border border-[#38bdf8]/30 px-1 font-mono text-[10px] font-semibold text-[#38bdf8] shrink-0 tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-xs font-semibold text-[#f7f8f8] leading-snug break-words">
                                  {idea.title}
                                </div>
                                <p className="text-[11.5px] text-[#d0d6e0] leading-snug break-words">
                                  {idea.topic}
                                </p>
                              </div>
                            </div>
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-[#22c55e]/12 border border-[#22c55e]/30 text-[#34d399] shrink-0">
                                <Check className="w-3 h-3" aria-hidden="true" />
                                <span>{t('studio:briefCopilot.used')}</span>
                              </span>
                            )}
                          </div>

                          {idea.whyItFits && (
                            <p className="text-[11px] text-[#8a8f98] leading-snug break-words">
                              {idea.whyItFits}
                            </p>
                          )}

                          {idea.proofPrompt && (
                            <div className="rounded-lg bg-[#08090a] border border-white/[0.08] px-2.5 py-1.5 text-[11px] text-[#8a8f98] leading-snug break-words">
                              <span className="font-mono text-[10px] uppercase tracking-wider text-[#38bdf8] mr-1.5">
                                {t('studio:briefCopilot.proofCue')}
                              </span>
                              <span className="text-[#d0d6e0]">{idea.proofPrompt}</span>
                            </div>
                          )}

                          {onSelectIdea && (
                            <button
                              type="button"
                              data-testid={`copilot-use-idea-btn-${idx}`}
                              onClick={() => onSelectIdea(msg.id, idx, idea)}
                              className={`w-full min-h-[44px] md:min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                isSelected
                                  ? 'border border-white/[0.14] bg-[#191a1f] text-[#f7f8f8] hover:border-white/[0.24]'
                                  : 'bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a]'
                              }`}
                            >
                              <span>{isSelected ? t('studio:auto.useThisIdeaAgain') : t('studio:auto.useThisIdea')}</span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Suggested Brief Patch Card */}
                {msg.role === 'assistant' && msg.suggestedPatch && patchEntries.length > 0 && (
                  <div
                    data-testid="copilot-patch-card"
                    className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                      msg.applied && !msg.undone
                        ? 'border-[#22c55e]/40 bg-[#0d1912]'
                        : 'border-white/[0.14] bg-[#111215]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#f7f8f8]">
                          {patchSummaryTitle}
                        </div>
                        <div className="text-[10.5px] text-[#8a8f98]">
                          {t('studio:plurals.fieldsReady', { count: patchEntries.length })}
                        </div>
                      </div>
                      {msg.applied && !msg.undone ? (
                        <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold bg-[#22c55e]/12 border border-[#22c55e]/30 text-[#34d399] shrink-0">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>{t('studio:briefCopilot.applied')}</span>
                        </span>
                      ) : msg.undone ? (
                        <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium bg-[#191a1f] border border-white/[0.12] text-[#8a8f98] shrink-0">
                          {t('studio:briefCopilot.reverted')}
                        </span>
                      ) : null}
                    </div>

                    <dl className="space-y-1.5">
                      {patchEntries.map((entry) => (
                        <div
                          key={entry.key}
                          data-testid={`copilot-patch-entry-${entry.key}`}
                          className="rounded-lg bg-[#08090a] border border-white/[0.08] px-2.5 py-1.5 text-[11px] space-y-1"
                        >
                          <dt className="font-mono text-[10px] uppercase tracking-wider text-[#8a8f98] flex items-center justify-between gap-2">
                            <span>{entry.label}</span>
                            {entry.key === 'keyPoints' && (
                              <span className="text-[9.5px] text-[#38bdf8]">
                                {entry.keyPointsMode === 'replace' ? t('studio:auto.replacesPoints') : t('studio:auto.addsToBrief')}
                              </span>
                            )}
                          </dt>
                          {Array.isArray(entry.items) && entry.items.length > 0 ? (
                            <dd className="space-y-1">
                              <ol className="space-y-1">
                                {entry.items.map((pt, ptIdx) => (
                                  <li
                                    key={`${entry.key}-${ptIdx}`}
                                    className="flex items-start gap-1.5 text-[#f7f8f8] leading-snug break-words"
                                  >
                                    <span className="font-mono text-[10px] text-[#38bdf8] mt-0.5 shrink-0 tabular-nums">
                                      {ptIdx + 1}.
                                    </span>
                                    <span>{pt}</span>
                                  </li>
                                ))}
                              </ol>
                            </dd>
                          ) : (
                            <dd className="text-[#f7f8f8] leading-snug break-words">
                              {entry.value}
                            </dd>
                          )}
                        </div>
                      ))}
                    </dl>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {!msg.applied || msg.undone ? (
                        <button
                          type="button"
                          data-testid="copilot-apply-brief-btn"
                          onClick={() => onApplyPatch(msg.id, msg.suggestedPatch!)}
                          className="flex-1 min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <span>{resolveCopilotPatchCtaLabel(msg.intentMode, msg.suggestedPatch)}</span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="copilot-undo-brief-btn"
                          onClick={() => onUndoPatch(msg.id)}
                          className="flex-1 min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg border border-white/[0.14] bg-[#191a1f] hover:border-white/[0.26] text-[#f7f8f8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{t('studio:briefCopilot.undo')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Follow-up Quick Chips (strictly typed actions: send_message | apply_patch | generate_script) */}
                {showFollowUps && (
                  <div
                    data-testid="copilot-followup-chips"
                    className="flex flex-wrap gap-1.5 pt-0.5 pr-1"
                  >
                    {msg.followUpChips!
                      .map((rawChip) => toTypedCopilotActionChip(rawChip))
                      .filter((chip): chip is CopilotActionChip => chip !== null)
                      .map((typedChip, chipIdx) => {
                        const isGenerateChip = typedChip.kind === 'generate_script';
                        const isApplyPatchChip = typedChip.kind === 'apply_patch';
                        return (
                          <button
                            key={`${typedChip.kind}-${typedChip.label}-${chipIdx}`}
                            type="button"
                            data-chip-kind={typedChip.kind}
                            data-testid={
                              isGenerateChip
                                ? 'copilot-generate-action-chip'
                                : isApplyPatchChip
                                  ? 'copilot-apply-patch-chip'
                                  : 'copilot-followup-chip'
                            }
                            disabled={isGenerateChip ? isGenerating : isLoading}
                            onClick={() => {
                              if (isGenerateChip) {
                                if (isGenerating || generateClickLockRef.current) return;
                                generateClickLockRef.current = true;
                                window.setTimeout(() => {
                                  generateClickLockRef.current = false;
                                }, 1200);
                              }
                              handleCopilotFollowUpChipClick(typedChip, {
                                onSendMessage,
                                onApplyPatch: (patch) => onApplyPatch(msg.id, patch),
                                onTriggerGenerate,
                                isGenerating,
                              });
                            }}
                            className={
                              isGenerateChip
                                ? 'min-h-[44px] md:min-h-[32px] px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] border border-transparent text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer text-left leading-tight disabled:opacity-50 disabled:cursor-not-allowed'
                                : 'min-h-[44px] md:min-h-[30px] px-3 py-1.5 rounded-lg border border-white/[0.09] bg-[#191a1f] hover:border-white/[0.2] text-[11.5px] font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer text-left leading-tight disabled:opacity-50'
                            }
                          >
                            <span>{typedChip.label}</span>
                            {isGenerateChip && (
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })
        )}

        {isLoading && (
          <div
            data-testid="copilot-loading-indicator"
            className="rounded-xl border border-white/[0.09] bg-[#111215] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#8a8f98]"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8b5cf6] shrink-0" />
            <span>{t('studio:briefCopilot.thinkingLikeADirector')}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            data-testid="copilot-error-banner"
            className="rounded-xl border border-[#f43f5e]/30 bg-[#f43f5e]/12 px-3 py-2.5 text-xs text-[#fda4af] flex items-center justify-between gap-2 flex-wrap"
          >
            <div className="flex items-start gap-1.5 min-w-0 flex-1">
              <AlertCircle className="w-3.5 h-3.5 text-[#fb7185] shrink-0 mt-0.5" />
              <span className="break-words">{errorMessage}</span>
            </div>
            {onRetryLast && (
              <button
                type="button"
                onClick={onRetryLast}
                className="min-h-[44px] md:min-h-[30px] px-3 rounded-lg bg-[#f43f5e]/20 hover:bg-[#f43f5e]/30 border border-[#f43f5e]/40 text-xs font-semibold text-[#fda4af] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t('studio:briefCopilot.retry')}</span>
              </button>
            )}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-3.5 py-2.5 border-t border-white/[0.09] bg-[#111215] flex items-end gap-2 shrink-0"
      >
        <AutoResizeTextarea
          ref={inputRef}
          rows={isMobile ? 2 : 1}
          minHeight={isMobile ? 56 : 44}
          maxHeight={112}
          maxLength={800}
          disabled={isLoading}
          data-testid="copilot-chat-input"
          value={inputValue}
          onChange={(e) => onChangeInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('studio:briefCopilot.askForIdeasHooksOrBrief')}
          className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#191a1f] border border-white/[0.1] focus:border-[#8b5cf6] focus:outline-none text-base md:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] leading-snug disabled:opacity-60"
        />
        <button
          type="submit"
          aria-label={t('studio:briefCopilot.sendMessageToAskAi')}
          data-testid="copilot-send-btn"
          disabled={isLoading || !inputValue.trim()}
          className="h-[44px] w-[44px] rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
