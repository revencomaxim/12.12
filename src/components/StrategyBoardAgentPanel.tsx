import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronRight,
  Loader2,
  Maximize2,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import type { StrategyBoardItem } from '../types/strategyBoardItem';
import type { ReasoningLevel } from '../types/script';
import type { CreatorProfile } from '../utils/onboardingUtils';
import {
  createNewAgentThread,
  loadAgentThreadsFromStorage,
  saveAgentThreadsToStorage,
  type PersistedAgentMessage,
  type PersistedAgentThread,
} from '../utils/copilotThreadUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StrategyBoardAgentPanelProps {
  isOpen: boolean;
  onToggleOpen: (open: boolean) => void;
  userId: string;
  boardId: string;
  boardTitle: string;
  selectedItems: StrategyBoardItem[];
  allItems: StrategyBoardItem[];
  creatorProfile?: CreatorProfile | null;
  activeBrandName?: string;
  activeBrandVoice?: string;
  workspaceSummary?: string;
  creatorNervousSystemPrompt?: string;
  reasoningLevel?: ReasoningLevel;
  externalPromptRequest?: { id: number; text: string } | null;
  onConsumeExternalPrompt?: () => void;
  onDropReplyToBoard: (payload: { title: string; body: string }) => Promise<void> | void;
  onOpenVideoRadar?: () => void;
  onNavigateToScriptStudio?: (title: string, body: string) => void;
  renderCollapsedBar?: boolean;
}

function summarizeSelectedContext(selectedItems: StrategyBoardItem[]): string {
  if (selectedItems.length === 0) return '';
  return selectedItems
    .map((item, idx) => {
      const p = item.payload || {};
      const lines = [
        `[Card ${idx + 1} · ${item.item_type.toUpperCase()}] ${item.title}`,
        item.body ? `Summary: ${item.body}` : '',
        p.creator_handle ? `Creator: @${p.creator_handle}` : '',
        typeof p.outlier_score === 'number' ? `Outlier: ${p.outlier_score.toFixed(1)}x` : '',
        typeof p.views === 'number' ? `Views: ${p.views.toLocaleString()}` : '',
        p.hook_formula ? `Hook Formula: ${p.hook_formula}` : '',
        p.contrast_mechanism ? `Contrast Mechanism: ${p.contrast_mechanism}` : '',
        Array.isArray(p.beats) && p.beats.length > 0
          ? `Beats: ${p.beats.map((b) => `${b.timecode} ${b.cue}`).join(' | ')}`
          : '',
        Array.isArray(p.script_rows) && p.script_rows.length > 0
          ? `Script Lines: ${p.script_rows.map((r) => `${r.spoken} (${r.shot})`).join(' | ')}`
          : '',
        Array.isArray(p.checklist) && p.checklist.length > 0
          ? `Checklist: ${p.checklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${c.text}`).join(' | ')}`
          : '',
      ].filter(Boolean);
      return lines.join('\n');
    })
    .join('\n\n');
}

function extractDropTitle(text: string, fallbackTitle: string): string {
  const firstLine = (text || '')
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(/^Angle:\s*/i, '').trim())
    .find(Boolean);
  if (!firstLine) return fallbackTitle;
  return firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine;
}

export const StrategyBoardAgentPanel: React.FC<StrategyBoardAgentPanelProps> = ({
  isOpen,
  onToggleOpen,
  userId,
  boardId,
  boardTitle,
  selectedItems,
  allItems,
  creatorProfile,
  activeBrandName = 'Creator Studio',
  activeBrandVoice = '',
  workspaceSummary = '',
  creatorNervousSystemPrompt = '',
  reasoningLevel = 'MEDIUM',
  externalPromptRequest,
  onConsumeExternalPrompt,
  onDropReplyToBoard,
  onOpenVideoRadar,
  renderCollapsedBar = false,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const threadStorageKeySuffix = `${userId || 'guest'}:board-${boardId || 'default'}`;

  const [thread, setThread] = useState<PersistedAgentThread>(() => {
    const saved = loadAgentThreadsFromStorage(threadStorageKeySuffix);
    if (saved[0]) return saved[0];
    return createNewAgentThread({
      userId: threadStorageKeySuffix,
      contextScope: 'workspace',
      title: t('agent.panel.threadTitle', { boardTitle }),
    });
  });

  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [droppedMessageIds, setDroppedMessageIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastConsumedPromptIdRef = useRef<number | null>(null);

  useEffect(() => {
    const saved = loadAgentThreadsFromStorage(threadStorageKeySuffix);
    if (saved[0]) {
      setThread(saved[0]);
    } else {
      setThread(
        createNewAgentThread({
          userId: threadStorageKeySuffix,
          contextScope: 'workspace',
          title: t('agent.panel.threadTitle', { boardTitle }),
        })
      );
    }
  }, [threadStorageKeySuffix, boardTitle]);

  useEffect(() => {
    saveAgentThreadsToStorage(threadStorageKeySuffix, [thread], thread.id);
  }, [thread, threadStorageKeySuffix]);

  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isOpen, thread.messages.length, isSending]);

  const sendPrompt = async (rawPrompt: string) => {
    const clean = rawPrompt.trim();
    if (!clean || isSending) return;

    if (!isOpen) {
      onToggleOpen(true);
    }

    const nowIso = new Date().toISOString();
    const userMsg: PersistedAgentMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: nowIso,
    };

    const assistantId = `assistant-${Date.now() + 1}`;
    const placeholderAssistant: PersistedAgentMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: nowIso,
      isStreaming: true,
    };

    const historyForRequest = thread.messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setThread((prev) => ({
      ...prev,
      messages: [...prev.messages, userMsg, placeholderAssistant],
      updatedAt: nowIso,
    }));
    setInputValue('');
    setIsSending(true);
    setStatusLabel(t('agent.panel.readingContext'));

    const selectedSummary = summarizeSelectedContext(selectedItems);
    const boardSummary =
      selectedSummary ||
      allItems
        .slice(0, 6)
        .map((c) => `- [${c.item_type}] ${c.title}: ${c.body}`)
        .join('\n');

    try {
      const resp = await aiFetch('/api/copilot/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson, application/json',
        },
        body: JSON.stringify({
          stream: true,
          message: clean,
          contextScope: 'workspace',
          history: historyForRequest,
          threadId: thread.id,
          reasoningLevel,
          focusPreset: 'short-script',
          brandName: activeBrandName,
          brandVoice: activeBrandVoice,
          activeView: `Strategy Board · ${boardTitle}`,
          selectedContext:
            selectedItems.length > 0
              ? {
                  kind: 'board',
                  title: `${selectedItems.length} Selected Strategy Board Card${
                    selectedItems.length === 1 ? '' : 's'
                  }`,
                  snippet: selectedSummary,
                }
              : undefined,
          workspaceSummary: [workspaceSummary, boardSummary ? `ACTIVE BOARD CARDS:\n${boardSummary}` : '']
            .filter(Boolean)
            .join('\n\n'),
          creatorProfile: creatorProfile || undefined,
          ...(creatorNervousSystemPrompt ? { creatorNervousSystemPrompt } : {}),
        }),
      });

      const contentType = String(resp.headers.get('content-type') || '');
      let finalReply = '';

      if (contentType.includes('application/x-ndjson') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedFinal = false;

        const readChunkWithTimeout = async () => {
          let timerId: ReturnType<typeof setTimeout> | null = null;
          try {
            return await Promise.race([
              reader.read(),
              new Promise<never>((_, reject) => {
                timerId = setTimeout(
                  () => reject(new Error(t('agent.panel.streamTimedOut'))),
                  90_000
                );
              }),
            ]);
          } finally {
            if (timerId !== null) clearTimeout(timerId);
          }
        };

        try {
          streamLoop: while (true) {
            const { value, done } = await readChunkWithTimeout();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const rawLine of lines) {
              const trimmed = rawLine.trim();
              if (!trimmed) continue;
              try {
                const evt = JSON.parse(trimmed) as {
                  type?: string;
                  step?: { label?: string; title?: string };
                  payload?: { reply?: string };
                  error?: string;
                };
                if (evt.type === 'step' && evt.step) {
                  setStatusLabel(evt.step.label || evt.step.title || t('agent.panel.synthesizing'));
                } else if (evt.type === 'final' && evt.payload) {
                  finalReply = String(evt.payload.reply || '').trim();
                  receivedFinal = true;
                  void reader.cancel().catch(() => {});
                  break streamLoop;
                } else if (evt.type === 'error') {
                  throw new Error(evt.error || t('agent.panel.failedToRespond'));
                }
              } catch (parseErr) {
                if (parseErr instanceof Error && parseErr.message) {
                  throw parseErr;
                }
              }
            }
          }
          if (!receivedFinal && buffer.trim()) {
            try {
              const trailing = JSON.parse(buffer.trim()) as {
                type?: string;
                payload?: { reply?: string };
                reply?: string;
              };
              if (trailing?.type === 'final' && trailing.payload?.reply) {
                finalReply = String(trailing.payload.reply).trim();
              } else if (trailing?.reply) {
                finalReply = String(trailing.reply).trim();
              }
            } catch {
              // ignore trailing fragment
            }
          }
        } finally {
          void reader.cancel().catch(() => {});
        }
      } else {
        const data = (await resp.json()) as { reply?: string; error?: string };
        if (!resp.ok) {
          throw new Error(data.error || t('agent.panel.requestFailed'));
        }
        finalReply = String(data.reply || '').trim();
      }

      if (!finalReply) {
        finalReply = t('agent.panel.emptyFallbackReply');
      }

      setThread((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === assistantId
            ? { ...m, text: finalReply, isStreaming: false }
            : m
        ),
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('agent.panel.couldNotReach');
      setThread((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text: t('agent.panel.unableToComplete', { error: msg }),
                isStreaming: false,
              }
            : m
        ),
        updatedAt: new Date().toISOString(),
      }));
    } finally {
      setIsSending(false);
      setStatusLabel(null);
    }
  };

  useEffect(() => {
    if (
      externalPromptRequest &&
      externalPromptRequest.id !== lastConsumedPromptIdRef.current
    ) {
      lastConsumedPromptIdRef.current = externalPromptRequest.id;
      const promptText = externalPromptRequest.text;
      onConsumeExternalPrompt?.();
      if (promptText.trim()) {
        void sendPrompt(promptText);
      }
    }
  }, [externalPromptRequest]);

  const selectedCount = selectedItems.length;
  const selectedLabel = t('agent.panel.selectedCardsCount', { count: selectedCount });
  const compactCountLabel = t('agent.panel.compactCardsCount', { count: selectedCount });

  // Collapsed State: ONLY the single floating bottom bar input is rendered
  if (!isOpen) {
    if (!renderCollapsedBar) return null;
    return (
      <form
        id="collapsed-agent-bar"
        data-testid="collapsed-agent-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(inputValue);
        }}
        className="max-w-2xl w-full mx-auto bg-[#13181E] border border-[#222B35] rounded-full px-3 py-2 flex items-center justify-between gap-2 shadow-xl"
      >
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <span
            data-testid="collapsed-agent-selected-pill"
            className="px-2.5 py-1 rounded-full bg-[#123138] border border-[#1D4D57] font-mono text-[11px] text-[#F3F5F7] tabular-nums shrink-0"
          >
            {compactCountLabel}
          </span>
          <input
            id="collapsed-agent-input"
            data-testid="ai-agent-prompt-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t('agent.panel.askPlaceholder')}
            aria-label={t('agent.panel.askAria')}
            className="w-full bg-transparent border-0 p-0 text-[13px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="expand-agent-btn"
            onClick={() => onToggleOpen(true)}
            aria-label={t('agent.panel.expandAria')}
            title={t('agent.panel.expandAria')}
            className="inline-flex items-center justify-center w-8 h-8 rounded-full text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#0B0E11] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="submit"
            disabled={!inputValue.trim() || isSending}
            aria-label={t('agent.panel.sendAria')}
            className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#8b5cf6] text-[#0B0E11] hover:opacity-90 disabled:opacity-45 transition-opacity cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </form>
    );
  }

  const handleDropMessage = async (msg: PersistedAgentMessage) => {
    await onDropReplyToBoard({
      title: extractDropTitle(msg.text, t('agent.panel.defaultDropTitle')),
      body: msg.text,
    });
    setDroppedMessageIds((prev) => ({ ...prev, [msg.id]: true }));
  };

  const handleResetThread = () => {
    setThread(
      createNewAgentThread({
        userId: threadStorageKeySuffix,
        contextScope: 'workspace',
        title: t('agent.panel.threadTitle', { boardTitle }),
      })
    );
    setDroppedMessageIds({});
  };

  return (
    <aside
      id="ai-agent-panel"
      data-testid="ai-agent-panel"
      aria-label={t('agent.panel.panelAria')}
      className="fixed inset-x-0 bottom-0 max-h-[75dvh] rounded-t-[12px] z-40 lg:static lg:inset-auto lg:max-h-none lg:rounded-none lg:z-auto w-full lg:w-[380px] shrink-0 bg-[#13181E] border-t lg:border-t-0 lg:border-l border-[#222B35] flex flex-col justify-between min-h-0 overflow-hidden shadow-2xl lg:shadow-none"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#222B35] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-label text-[16px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">
            {t('agent.panel.headerTitle')}
          </span>
          <span
            id="selected-context-pill"
            data-testid="selected-context-pill"
            className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#123138] border border-[#1D4D57] text-[#F3F5F7] font-mono text-[11px] tabular-nums truncate"
          >
            {selectedLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {thread.messages.length > 0 && (
            <button
              type="button"
              onClick={handleResetThread}
              title={t('agent.panel.clearThreadTitle')}
              aria-label={t('agent.panel.clearThreadAria')}
              className="p-1.5 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#0B0E11] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            id="collapse-agent-btn"
            data-testid="collapse-agent-btn"
            type="button"
            onClick={() => onToggleOpen(false)}
            aria-label={t('agent.panel.collapseAria')}
            title={t('agent.panel.collapseAria')}
            className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#0B0E11] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Synthesis Thread */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3"
      >
        {thread.messages.length === 0 ? (
          <div className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8b5cf6]">
                {t('agent.panel.readyToSynthesize')}
              </span>
              <span className="font-mono text-[11px] text-[#8D99A6] tabular-nums">
                {t('agent.panel.activeCount', { count: selectedCount })}
              </span>
            </div>
            <p className="text-[13px] leading-[1.45] text-[#C2CBD4]">
              {t('agent.panel.emptyDescription')}
            </p>
            {selectedItems.length > 0 && (
              <div className="pt-2 border-t border-[#222B35] space-y-1">
                {selectedItems.slice(0, 3).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono uppercase text-[#8b5cf6] shrink-0">
                      {item.item_type}
                    </span>
                    <span className="text-[#F3F5F7] truncate">{item.title}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          thread.messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div
                  key={msg.id}
                  className="self-end max-w-[88%] bg-[#0B0E11] border border-[#222B35] rounded-[10px] px-3 py-2"
                >
                  <p className="text-[13px] leading-[1.45] text-[#F3F5F7] whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </div>
              );
            }

            const isDropped = Boolean(droppedMessageIds[msg.id]);

            return (
              <div
                key={msg.id}
                className="flex flex-col gap-3 bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8b5cf6] inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    {selectedCount > 0
                      ? t('agent.panel.synthesisSources', { count: selectedCount })
                      : t('agent.panel.synthesisBoard')}
                  </span>
                  {msg.isStreaming && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#38B27A]">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      {t('agent.panel.liveBadge')}
                    </span>
                  )}
                </div>

                {msg.isStreaming && !msg.text ? (
                  <div className="text-[12px] text-[#8D99A6] py-2">
                    {statusLabel || t('agent.panel.synthesizingSelected')}
                  </div>
                ) : (
                  <div className="text-[13px] leading-[1.5] text-[#D6DEE6] whitespace-pre-wrap">
                    {msg.text}
                  </div>
                )}

                {!msg.isStreaming && msg.text && (
                  <div className="pt-2 border-t border-[#222B35]">
                    <button
                      type="button"
                      data-testid="agent-drop-to-board-btn"
                      onClick={() => void handleDropMessage(msg)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-[12px] font-medium transition-colors cursor-pointer ${
                        isDropped
                          ? 'bg-[#123138] border-[#1D4D57] text-[#38B27A]'
                          : 'bg-[#13181E] border-[#222B35] text-[#F3F5F7] hover:border-[#8b5cf6]'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isDropped ? t('agent.panel.droppedToBoard') : t('agent.panel.dropToBoardBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer: 3 Quick-Action Chips + Single Prompt Input */}
      <div className="p-4 border-t border-[#222B35] flex flex-col gap-3 bg-[#13181E] shrink-0">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={isSending}
            onClick={() =>
              void sendPrompt(
                selectedCount > 0
                  ? `Synthesize the ${selectedCount} selected Strategy Board cards into one unified hook angle, pacing structure, and visual contrast direction.`
                  : 'Synthesize the active Strategy Board cards into a cohesive high-retention video concept.'
              )
            }
            className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#0B0E11] border border-[#222B35] text-[#8D99A6] text-[12px] font-medium hover:text-[#F3F5F7] hover:border-[#8b5cf6] transition-colors cursor-pointer disabled:opacity-50"
          >
            {t('agent.panel.chipSynthesizeSelected')}
          </button>
          <button
            type="button"
            disabled={isSending}
            onClick={() =>
              void sendPrompt(
                `Write a shoot-ready 30-second vertical Reel script in my voice based on ${
                  selectedCount > 0 ? 'the selected board cards' : 'this Strategy Board'
                }, with timecoded spoken lines and lighting/shot directions.`
              )
            }
            className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#0B0E11] border border-[#222B35] text-[#8D99A6] text-[12px] font-medium hover:text-[#F3F5F7] hover:border-[#8b5cf6] transition-colors cursor-pointer disabled:opacity-50"
          >
            {t('agent.panel.chipShootReadyScript')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (onOpenVideoRadar) {
                onOpenVideoRadar();
              } else {
                void sendPrompt(
                  'Suggest 3 high-outlier visual hook angles in my active niche that I should scout in VideoRadar next.'
                );
              }
            }}
            className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#0B0E11] border border-[#222B35] text-[#8D99A6] text-[12px] font-medium hover:text-[#F3F5F7] hover:border-[#8b5cf6] transition-colors cursor-pointer"
          >
            {t('agent.panel.chipFindOutliers')}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(inputValue);
          }}
          className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#0B0E11] border border-[#222B35] focus-within:border-[#8b5cf6] transition-colors"
        >
          <input
            id="agent-prompt-input"
            data-testid="ai-agent-prompt-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t('agent.panel.askPlaceholder')}
            aria-label={t('agent.panel.askAria')}
            className="flex-1 min-w-0 bg-transparent border-0 p-0 text-[13px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!inputValue.trim() || isSending}
            aria-label={t('agent.panel.sendAria')}
            className="inline-flex items-center justify-center w-8 h-8 rounded-[6px] bg-[#8b5cf6] text-[#0B0E11] hover:opacity-90 disabled:opacity-45 transition-opacity shrink-0 cursor-pointer"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </aside>
  );
};
