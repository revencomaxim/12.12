import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  Film,
  GripHorizontal,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  StrategyBoardItem,
  StrategyBoardNoteChecklistItem,
} from '../types/strategyBoardItem';
import { createStarterStrategyBoardItems } from '../types/strategyBoardItem';
import {
  computeNextCardDropPosition,
  createStrategyBoardItem,
  deleteStrategyBoardItem,
  fetchStrategyBoardItems,
  updateStrategyBoardItem,
} from '../utils/strategyBoardItemsClient';
import {
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  getSafeR2MediaUrl,
} from '../types/reelsFeed';
import type { CreatorProfile } from '../utils/onboardingUtils';
import type { IdeaNote, ReasoningLevel, ScriptBlueprint } from '../types/script';
import { StrategyBoardAgentPanel } from './StrategyBoardAgentPanel';
import { subscribeEcosystemEvent } from '../utils/ecosystemBus';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StrategyBoardHomeViewProps {
  userId: string;
  boardId: string;
  boardTitle: string;
  agentOpen: boolean;
  onToggleAgentOpen: (open: boolean) => void;
  creatorProfile?: CreatorProfile | null;
  activeBrandName?: string;
  activeBrandVoice?: string;
  workspaceSummary?: string;
  reasoningLevel?: ReasoningLevel;
  savedScripts: ScriptBlueprint[];
  ideaNotes: IdeaNote[];
  externalPromptRequest?: { id: number; text: string } | null;
  onConsumeExternalPrompt?: () => void;
  onOpenScriptStudio: (scriptId?: string) => void;
  onOpenVideoRadar: () => void;
  onOpenAdvancedNodeCanvas: () => void;
  onOpenReelByShortcode?: (shortcode: string) => void;
  refreshSignal?: number;
  onShowToast?: (message: string) => void;
}

interface DragState {
  id: string;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  moved: boolean;
}

function getCardDimensions(type: StrategyBoardItem['item_type']): { w: number; h: number } {
  switch (type) {
    case 'reel':
      return { w: 280, h: 320 };
    case 'breakdown':
      return { w: 540, h: 290 };
    case 'script':
      return { w: 480, h: 250 };
    case 'note':
    default:
      return { w: 340, h: 240 };
  }
}

export const StrategyBoardHomeView: React.FC<StrategyBoardHomeViewProps> = ({
  userId,
  boardId,
  boardTitle,
  agentOpen,
  onToggleAgentOpen,
  creatorProfile,
  activeBrandName,
  activeBrandVoice,
  workspaceSummary,
  reasoningLevel,
  savedScripts,
  ideaNotes,
  externalPromptRequest,
  onConsumeExternalPrompt,
  onOpenScriptStudio,
  onOpenVideoRadar,
  onOpenAdvancedNodeCanvas,
  onOpenReelByShortcode,
  refreshSignal = 0,
  onShowToast,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [items, setItems] = useState<StrategyBoardItem[]>([]);
  const [isUsingStarterCards, setIsUsingStarterCards] = useState(false);
  const [loading, setLoading] = useState(true);
  const [noteComposerOpen, setNoteComposerOpen] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteBody, setNewNoteBody] = useState('');
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const dragSuppressClickRef = useRef<string | null>(null);
  const itemsRef = useRef<StrategyBoardItem[]>(items);
  itemsRef.current = items;

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const { items: fetched } = await fetchStrategyBoardItems(userId, boardId);
      if (fetched.length > 0) {
        setItems(fetched);
        setIsUsingStarterCards(false);
      } else {
        const topScript = savedScripts[0];
        const topScriptLines = topScript?.timeline?.slice(0, 2).map((b) => ({
          spoken: b.spokenScript || b.onScreenText || 'Opening hook',
          shot: b.cameraAndFraming || b.visualCue || 'Tight key-lit framing',
        }));
        const topNoteItems: StrategyBoardNoteChecklistItem[] = ideaNotes
          .slice(0, 3)
          .map((n) => ({
            id: n.id,
            text: n.title || n.content.slice(0, 48),
            done: n.status === 'implemented',
          }));
        const starters = createStarterStrategyBoardItems(boardId, {
          topScriptTitle: topScript?.title,
          topScriptId: topScript?.id,
          topScriptLines,
          topNoteItems,
        });
        setItems(starters);
        setIsUsingStarterCards(true);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, boardId, refreshSignal]);

  const [highlightedCardIds, setHighlightedCardIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  // Live Four-Hands EcosystemBus sync: refetch board immediately when Agent mutates cards + pulse-highlight
  useEffect(() => {
    return subscribeEcosystemEvent('board:updated', (payload) => {
      void loadBoard();
      const idsToPulse = [
        ...(Array.isArray(payload.highlightIds) ? payload.highlightIds : []),
        ...(payload.itemId ? [payload.itemId] : []),
      ].filter(Boolean);
      if (idsToPulse.length > 0) {
        setHighlightedCardIds((prev) => {
          const next = { ...prev };
          for (const id of idsToPulse) next[id] = true;
          return next;
        });
        window.setTimeout(() => {
          setHighlightedCardIds((prev) => {
            const next = { ...prev };
            for (const id of idsToPulse) delete next[id];
            return next;
          });
        }, 2800);
      }
    });
  }, [loadBoard]);

  const selectedItems = useMemo(
    () => items.filter((item) => item.is_selected),
    [items]
  );

  const handleToggleSelect = async (item: StrategyBoardItem) => {
    if (dragSuppressClickRef.current === item.id) {
      dragSuppressClickRef.current = null;
      return;
    }
    const nextSelected = !item.is_selected;
    setItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, is_selected: nextSelected } : it))
    );
    await updateStrategyBoardItem(userId, boardId, item.id, {
      is_selected: nextSelected,
    });
  };

  const handleClearSelection = async () => {
    const selected = items.filter((it) => it.is_selected);
    setItems((prev) => prev.map((it) => ({ ...it, is_selected: false })));
    await Promise.all(
      selected.map((it) =>
        updateStrategyBoardItem(userId, boardId, it.id, { is_selected: false })
      )
    );
  };

  const handleDeleteCard = async (itemId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== itemId));
    await deleteStrategyBoardItem(userId, boardId, itemId);
    onShowToast?.('Removed card from Strategy Board');
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newNoteTitle.trim() || 'Production Note';
    const body = newNoteBody.trim();
    if (!body && !newNoteTitle.trim()) return;

    const lines = body
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const checklist: StrategyBoardNoteChecklistItem[] =
      lines.length > 1
        ? lines.map((line, idx) => ({
            id: `note-chk-${Date.now()}-${idx}`,
            text: line.replace(/^[-*•]\s*/, ''),
            done: false,
          }))
        : [];

    const pos = computeNextCardDropPosition(items);
    const { item } = await createStrategyBoardItem(userId, {
      board_id: boardId,
      item_type: 'note',
      title,
      body,
      payload: {
        checklist,
        status_label: 'ACTIVE',
      },
      pos_x: pos.pos_x,
      pos_y: pos.pos_y,
      is_selected: true,
    });

    setItems((prev) => [...prev, item]);
    setNewNoteTitle('');
    setNewNoteBody('');
    setNoteComposerOpen(false);
    onShowToast?.(`Added "${item.title}" to Strategy Board`);
  };

  const handleToggleChecklistItem = async (
    item: StrategyBoardItem,
    checkId: string
  ) => {
    const list = Array.isArray(item.payload?.checklist) ? item.payload.checklist : [];
    const nextList = list.map((c) =>
      c.id === checkId ? { ...c, done: !c.done } : c
    );
    const nextPayload = { ...item.payload, checklist: nextList };
    setItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, payload: nextPayload } : it))
    );
    await updateStrategyBoardItem(userId, boardId, item.id, {
      payload: nextPayload,
    });
  };

  const handleDropReplyToBoard = async ({
    title,
    body,
  }: {
    title: string;
    body: string;
  }) => {
    const pos = computeNextCardDropPosition(itemsRef.current);
    const { item } = await createStrategyBoardItem(userId, {
      board_id: boardId,
      item_type: 'note',
      title,
      body,
      payload: {
        status_label: 'AI SYNTHESIS',
      },
      pos_x: pos.pos_x,
      pos_y: pos.pos_y,
      is_selected: true,
    });
    setItems((prev) => [...prev, item]);
    onShowToast?.(`Pinned "${item.title}" onto Strategy Board`);
  };

  // Dragging handlers for desktop spatial positioning
  useEffect(() => {
    if (!dragState) return;
    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      const moved = dragState.moved || Math.hypot(dx, dy) > 4;
      const nextX = Math.max(12, Math.round(dragState.origX + dx));
      const nextY = Math.max(12, Math.round(dragState.origY + dy));

      if (moved !== dragState.moved) {
        setDragState((prev) => (prev ? { ...prev, moved: true } : prev));
      }
      setItems((prev) =>
        prev.map((it) =>
          it.id === dragState.id ? { ...it, pos_x: nextX, pos_y: nextY } : it
        )
      );
    };

    const onPointerUp = () => {
      const current = itemsRef.current.find((it) => it.id === dragState.id);
      if (dragState.moved) {
        dragSuppressClickRef.current = dragState.id;
        if (current) {
          void updateStrategyBoardItem(userId, boardId, current.id, {
            pos_x: current.pos_x,
            pos_y: current.pos_y,
          });
        }
      }
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [dragState, userId, boardId]);

  // Compute dynamic hairline SVG connectors between linked cards
  const connectors = useMemo(() => {
    const pairs: Array<{
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      highlighted: boolean;
    }> = [];
    const reels = items.filter((it) => it.item_type === 'reel');
    for (const card of items) {
      if (card.item_type !== 'breakdown' && card.item_type !== 'script') continue;
      const refCode = card.payload?.source_shortcode || card.ref_id;
      if (!refCode) continue;
      const matchReel = reels.find(
        (r) => r.ref_id === refCode || r.payload?.shortcode === refCode
      );
      if (!matchReel) continue;
      const rDim = getCardDimensions(matchReel.item_type);
      const cDim = getCardDimensions(card.item_type);
      pairs.push({
        id: `${matchReel.id}-${card.id}`,
        x1: matchReel.pos_x + rDim.w,
        y1: matchReel.pos_y + Math.round(rDim.h * 0.45),
        x2: card.pos_x,
        y2: card.pos_y + Math.round(cDim.h * 0.35),
        highlighted: Boolean(matchReel.is_selected || card.is_selected),
      });
    }
    return pairs;
  }, [items]);

  const canvasHeight = useMemo(() => {
    let maxBottom = 680;
    for (const item of items) {
      const dim = getCardDimensions(item.item_type);
      maxBottom = Math.max(maxBottom, item.pos_y + dim.h + 80);
    }
    return maxBottom;
  }, [items]);

  const renderCardContent = (item: StrategyBoardItem) => {
    const p = item.payload || {};

    if (item.item_type === 'reel') {
      const shortcode = p.shortcode || item.ref_id || '';
      const thumbSrc =
        getSafeR2MediaUrl(p.thumb_url) ||
        (shortcode && shortcode !== 'starter-reel-ref'
          ? `/api/reels/${encodeURIComponent(shortcode)}/thumb`
          : null);

      return (
        <>
          <header className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#38bdf8] shrink-0">{t('workspace:strategyHome.pinnedReel')}</span>
              <span className="text-[12px] text-[#f7f8f8] truncate">
                @{String(p.creator_handle || 'creator').replace(/^@/, '')}
              </span>
            </div>
            <span className="px-1.5 py-0.5 rounded-[6px] bg-[#22c55e]/12 border border-[#22c55e]/30 text-[#34d399] font-mono text-[11px] font-medium tabular-nums shrink-0">
              {formatOutlierMultiplier(p.outlier_score)}
            </span>
          </header>

          <div className="relative w-full aspect-[9/16] max-h-56 rounded-[6px] overflow-hidden border border-[#222B35] bg-[#0B0E11]">
            {thumbSrc && !failedThumbIds[item.id] ? (
              <img
                src={thumbSrc}
                alt={item.title}
                loading="lazy"
                onError={() =>
                  setFailedThumbIds((prev) =>
                    prev[item.id] ? prev : { ...prev, [item.id]: true }
                  )
                }
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-3 text-center bg-gradient-to-b from-[#161D26] via-[#10151C] to-[#0B0E11]">
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#222B35] bg-[#13181E]/90">
                  <Film className="w-5 h-5 text-[#8D99A6]" />
                </div>
                <span className="text-[12px] font-medium text-[#D6DEE6] line-clamp-2">
                  {item.title}
                </span>
              </div>
            )}
            {p.duration_label && (
              <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-[4px] bg-[#0B0E11]/90 border border-[#222B35] font-mono text-[11px] text-[#F3F5F7] tabular-nums">
                {p.duration_label}
              </div>
            )}
          </div>

          <footer className="flex items-center justify-between gap-2 pt-2 border-t border-[#222B35]">
            <span className="font-mono text-[11px] text-[#8D99A6] tabular-nums truncate">
              {formatCompactMetric(p.views)}{' '}{t('workspace:strategyHome.views')}{' '}
              {formatEngagementPercent(p.engagement_rate, p.views)}{t('workspace:strategyHome.eng')}</span>
            {shortcode && shortcode !== 'starter-reel-ref' && onOpenReelByShortcode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenReelByShortcode(shortcode);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38bdf8] hover:underline cursor-pointer shrink-0"
              >
                <span>{t('workspace:strategyHome.open')}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </footer>
        </>
      );
    }

    if (item.item_type === 'breakdown') {
      const beats = Array.isArray(p.beats) ? p.beats : [];
      return (
        <>
          <header className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#222B35]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="shrink-0 px-2 py-0.5 rounded-[6px] bg-[#123138] border border-[#1D4D57] font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">{t('workspace:strategyHome.videoBreakdown')}</span>
              <h2 className="font-title text-[14px] font-semibold text-[#F3F5F7] truncate">
                {item.title}
              </h2>
            </div>
            {item.is_selected && (
              <span className="shrink-0 font-mono text-[10px] text-[#38bdf8]">{t('workspace:strategyHome.selected')}</span>
            )}
          </header>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            <div className="md:col-span-4 space-y-1">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">{t('workspace:strategyHome.hookFormula')}</div>
              <p className="text-[12px] leading-[1.45] text-[#F3F5F7]">
                {p.hook_formula || item.body}
              </p>
            </div>

            <div className="md:col-span-5 space-y-1">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">{t('workspace:strategyHome.pacingBeatSheet')}</div>
              {beats.length > 0 ? (
                <ul className="space-y-1 font-mono text-[11px] tabular-nums">
                  {beats.slice(0, 3).map((b, idx) => (
                    <li key={idx} className="flex items-baseline justify-between gap-2">
                      <span className="text-[#38bdf8] shrink-0">{b.timecode}</span>
                      <span className="font-body text-[#F3F5F7] text-right truncate">
                        {b.cue}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] text-[#8D99A6] line-clamp-3">{item.body}</p>
              )}
            </div>

            <div className="md:col-span-3 space-y-1">
              <div className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">{t('workspace:strategyHome.contrastMechanism')}</div>
              <p className="text-[12px] leading-[1.45] text-[#D6DEE6]">
                {p.contrast_mechanism || t('workspace:auto.highContrastOpeningProofBefore')}
              </p>
            </div>
          </div>
        </>
      );
    }

    if (item.item_type === 'script') {
      const rows = Array.isArray(p.script_rows) ? p.script_rows : [];
      return (
        <>
          <header className="flex items-center justify-between gap-2 pb-2 border-b border-[#222B35]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="shrink-0 px-2 py-0.5 rounded-[6px] bg-[#123138] font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">{t('workspace:strategyHome.shootReadyScript')}</span>
              <h2 className="font-title text-[13px] font-semibold text-[#F3F5F7] truncate">
                {item.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenScriptStudio(p.source_script_id || item.ref_id || undefined);
              }}
              className="shrink-0 font-mono text-[11px] text-[#38bdf8] hover:underline cursor-pointer"
            >
              {p.duration_label || 'OPEN STUDIO →'}
            </button>
          </header>

          {rows.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div className="font-label text-[10px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">{t('workspace:strategyHome.spokenLine')}</div>
              <div className="font-label text-[10px] font-bold uppercase tracking-[0.06em] text-[#8D99A6]">{t('workspace:strategyHome.shotLighting')}</div>
              {rows.slice(0, 2).map((row, idx) => (
                <React.Fragment key={idx}>
                  <p className="text-[12px] leading-[1.4] text-[#F3F5F7]">{row.spoken}</p>
                  <p className="text-[12px] leading-[1.4] text-[#8D99A6]">{row.shot}</p>
                </React.Fragment>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-[#D6DEE6] whitespace-pre-wrap line-clamp-5">
              {item.body}
            </p>
          )}
        </>
      );
    }

    // Note card
    const checklist = Array.isArray(p.checklist) ? p.checklist : [];
    return (
      <>
        <header className="flex items-center justify-between gap-2 pb-2 border-b border-[#222B35]">
          <span className="font-label text-[12px] font-bold uppercase tracking-[0.06em] text-[#8D99A6] truncate">
            {item.title}
          </span>
          <CheckSquare className="w-3.5 h-3.5 text-[#8D99A6] shrink-0" />
        </header>

        {checklist.length > 0 ? (
          <ul className="space-y-1.5">
            {checklist.map((chk) => (
              <li
                key={chk.id}
                onClick={(e) => e.stopPropagation()}
                className="flex items-start gap-2"
              >
                <input
                  type="checkbox"
                  checked={chk.done}
                  onChange={() => void handleToggleChecklistItem(item, chk.id)}
                  className="mt-0.5 rounded-[4px] bg-[#08090a] border-white/[0.14] text-[#38bdf8] focus:ring-[#38bdf8] cursor-pointer"
                />
                <span
                  className={`text-[12px] leading-[1.4] ${
                    chk.done ? 'text-[#8D99A6] line-through' : 'text-[#F3F5F7]'
                  }`}
                >
                  {chk.text}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12px] leading-[1.5] text-[#D6DEE6] whitespace-pre-wrap line-clamp-6">
            {item.body}
          </p>
        )}

        <footer className="pt-2 border-t border-[#222B35] flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-[#8D99A6]">
            {checklist.length > 0
              ? `${checklist.filter((c) => c.done).length}/${checklist.length} DONE`
              : 'BOARD NOTE'}
          </span>
          <span className="font-mono text-[10px] text-[#38B27A]">
            {p.status_label || 'ON TRACK'}
          </span>
        </footer>
      </>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#0B0E11] lg:overflow-hidden">
      {/* Left (~72%): Spatial Dot-Grid Canvas */}
      <main
        data-testid="strategy-board-canvas"
        className="flex-1 min-w-0 min-h-0 canvas-dot-grid relative overflow-auto flex flex-col justify-between p-4 sm:p-6"
      >
        {/* Top Canvas Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 relative z-20 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="board-add-note-btn"
              onClick={() => setNoteComposerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#191a1f] border border-white/[0.10] hover:border-white/[0.20] text-[12px] font-medium text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{t('workspace:strategyHome.addNote')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenVideoRadar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#13181E] border border-[#222B35] hover:border-[#1D4D57] text-[12px] font-medium text-[#C2CBD4] hover:text-[#F3F5F7] transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-[#38B27A]" />
              <span>{t('workspace:strategyHome.pullFromVideoradar')}</span>
            </button>

            {isUsingStarterCards && (
              <button
                type="button"
                data-testid="launch-starter-war-room-btn"
                onClick={() => {
                  if (!agentOpen) onToggleAgentOpen(true);
                  const niche =
                    creatorProfile?.radarProfile?.nicheLabel ||
                    creatorProfile?.aiContext?.nicheLabel ||
                    creatorProfile?.niche ||
                    '';
                  window.dispatchEvent(
                    new CustomEvent('youtumax:launch-starter-war-room', {
                      detail: { niche },
                    })
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#8b5cf6]/12 border border-[#8b5cf6]/30 hover:bg-[#8b5cf6]/20 text-[12px] font-semibold text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#a78bfa]" />
                <span>{t('workspace:strategyHome.launchStarterWorkspace')}</span>
              </button>
            )}

            {selectedItems.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearSelection()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#38bdf8]/12 border border-[#38bdf8]/30 text-[11px] font-mono text-[#38bdf8] hover:border-[#38bdf8]/50 cursor-pointer"
              >
                <span>{selectedItems.length}{' '}{t('workspace:strategyHome.selected2')}</span>
                <X className="w-3 h-3 text-[#8D99A6]" />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="board-open-node-studio-btn"
            onClick={onOpenAdvancedNodeCanvas}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#13181E] border border-[#222B35] hover:border-[#2E3A47] text-[12px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] transition-colors cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t('workspace:strategyHome.nodeAmpBrandStudio')}</span>
          </button>
        </div>

        {/* Inline Note Composer */}
        {noteComposerOpen && (
          <form
            onSubmit={(e) => void handleCreateNote(e)}
            className="mb-4 max-w-md bg-[#111215] border border-white/[0.14] rounded-[10px] p-3.5 space-y-2.5 relative z-20"
          >
            <div className="flex items-center justify-between">
              <span className="font-label text-[11px] font-bold uppercase tracking-[0.06em] text-[#38bdf8]">{t('workspace:strategyHome.newStrategyBoardNote')}</span>
              <button
                type="button"
                onClick={() => setNoteComposerOpen(false)}
                className="text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={newNoteTitle}
              onChange={(e) => setNewNoteTitle(e.target.value)}
              placeholder={t('workspace:strategyHome.noteTitleEGQ4')}
              className="w-full px-3 py-1.5 rounded-[6px] bg-[#191a1f] border border-white/[0.10] text-[13px] text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-[#38bdf8]/60"
            />
            <textarea
              rows={3}
              value={newNoteBody}
              onChange={(e) => setNewNoteBody(e.target.value)}
              placeholder={t('workspace:strategyHome.writeIdeasOrSeparateLines')}
              className="w-full px-3 py-1.5 rounded-[6px] bg-[#191a1f] border border-white/[0.10] text-[13px] text-[#f7f8f8] placeholder:text-[#8a8f98] focus:outline-none focus:border-[#38bdf8]/60"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteComposerOpen(false)}
                className="px-3 py-1.5 rounded-[6px] text-[12px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >{t('workspace:strategyHome.cancel')}</button>
              <button
                type="submit"
                data-testid="board-save-note-btn"
                className="px-3 py-1.5 rounded-[6px] bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[12px] font-semibold cursor-pointer"
              >{t('workspace:strategyHome.pinToBoard')}</button>
            </div>
          </form>
        )}

        {/* Spatial Canvas Stage */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#8D99A6] font-mono">{t('workspace:strategyHome.loadingStrategyBoard')}</div>
        ) : (
          <div className="flex-1">
            {/* Desktop Coordinate Spatial Canvas */}
            <div
              className="hidden lg:block relative w-full min-w-[920px]"
              style={{ height: `${canvasHeight}px` }}
            >
              {/* Dynamic Hairline SVG Connectors (follow real card coordinates) */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none z-0"
                fill="none"
                aria-hidden="true"
              >
                {connectors.map((c) => {
                  const midX = Math.round((c.x1 + c.x2) / 2);
                  return (
                    <g key={c.id}>
                      <path
                        d={`M ${c.x1} ${c.y1} C ${midX} ${c.y1}, ${midX} ${c.y2}, ${c.x2} ${c.y2}`}
                        stroke={c.highlighted ? '#38bdf8' : 'rgba(255,255,255,0.14)'}
                        strokeWidth={1}
                        strokeOpacity={c.highlighted ? 0.65 : 1}
                        strokeDasharray={c.highlighted ? '4 4' : undefined}
                      />
                      <circle
                        cx={c.x1}
                        cy={c.y1}
                        r={3}
                        fill={c.highlighted ? '#38bdf8' : 'rgba(255,255,255,0.18)'}
                      />
                      <circle
                        cx={c.x2}
                        cy={c.y2}
                        r={3}
                        fill={c.highlighted ? '#38bdf8' : 'rgba(255,255,255,0.18)'}
                      />
                    </g>
                  );
                })}
              </svg>

              {items.map((item) => {
                const dim = getCardDimensions(item.item_type);
                const isPulsed = Boolean(highlightedCardIds[item.id]);
                return (
                  <article
                    key={item.id}
                    data-entity-id={item.id}
                    data-canvas-card={item.item_type}
                    data-selected={String(Boolean(item.is_selected))}
                    data-testid={`board-card-${item.id}`}
                    onClick={() => void handleToggleSelect(item)}
                    style={{
                      left: `${item.pos_x}px`,
                      top: `${item.pos_y}px`,
                      width: `${dim.w}px`,
                    }}
                    className={`absolute z-10 bg-[#111215] rounded-xl p-4 flex flex-col gap-3 cursor-pointer transition-all duration-[180ms] ${
                      isPulsed
                        ? 'border border-[#7c3aed]/70 ring-2 ring-[#7c3aed]/45'
                        : item.is_selected
                          ? 'border border-[#7c3aed]/60'
                          : 'border border-white/[0.09] hover:border-white/[0.18]'
                    }`}
                  >
                    {/* Subtle Drag & Delete Strip */}
                    <div className="flex items-center justify-between -mt-1 -mb-1">
                      <button
                        type="button"
                        aria-label={t('workspace:auto.drag', { v1: item.title })}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDragState({
                            id: item.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: item.pos_x,
                            origY: item.pos_y,
                            moved: false,
                          });
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="p-0.5 text-[#5B6773] hover:text-[#8D99A6] cursor-grab active:cursor-grabbing"
                      >
                        <GripHorizontal className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('workspace:auto.remove', { v1: item.title })}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCard(item.id);
                        }}
                        className="p-0.5 text-[#5B6773] hover:text-[#E04F4F] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {renderCardContent(item)}
                  </article>
                );
              })}
            </div>

            {/* Mobile / Tablet Responsive Card Grid */}
            <div className="lg:hidden grid grid-cols-1 gap-4 pb-6">
              {items.map((item) => (
                <article
                  key={item.id}
                  data-canvas-card={item.item_type}
                  data-selected={String(Boolean(item.is_selected))}
                  onClick={() => void handleToggleSelect(item)}
                  className={`bg-[#111215] rounded-xl p-4 flex flex-col gap-3 cursor-pointer transition-colors ${
                    item.is_selected
                      ? 'border border-[#38bdf8]/60'
                      : 'border border-white/[0.09]'
                  }`}
                >
                  <div className="flex justify-end -mb-2">
                    <button
                      type="button"
                      aria-label={t('workspace:auto.remove', { v1: item.title })}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteCard(item.id);
                      }}
                      className="p-1 text-[#5B6773] hover:text-[#E04F4F] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {renderCardContent(item)}
                </article>
              ))}
            </div>
          </div>
        )}

        {/* Collapsed AI Agent Bottom Bar (strictly renders ONLY when panel is collapsed) */}
        {!agentOpen && (
          <div className="pt-4 pb-2 sticky bottom-0 z-20">
            <StrategyBoardAgentPanel
              isOpen={false}
              onToggleOpen={onToggleAgentOpen}
              userId={userId}
              boardId={boardId}
              boardTitle={boardTitle}
              selectedItems={selectedItems}
              allItems={items}
              creatorProfile={creatorProfile}
              activeBrandName={activeBrandName}
              activeBrandVoice={activeBrandVoice}
              workspaceSummary={workspaceSummary}
              reasoningLevel={reasoningLevel}
              externalPromptRequest={externalPromptRequest}
              onConsumeExternalPrompt={onConsumeExternalPrompt}
              onDropReplyToBoard={handleDropReplyToBoard}
              onOpenVideoRadar={onOpenVideoRadar}
              renderCollapsedBar={true}
            />
          </div>
        )}
      </main>

      {/* Expanded Right-Side AI Agent Panel (strictly renders ONLY when open) */}
      {agentOpen && (
        <StrategyBoardAgentPanel
          isOpen={true}
          onToggleOpen={onToggleAgentOpen}
          userId={userId}
          boardId={boardId}
          boardTitle={boardTitle}
          selectedItems={selectedItems}
          allItems={items}
          creatorProfile={creatorProfile}
          activeBrandName={activeBrandName}
          activeBrandVoice={activeBrandVoice}
          workspaceSummary={workspaceSummary}
          reasoningLevel={reasoningLevel}
          externalPromptRequest={externalPromptRequest}
          onConsumeExternalPrompt={onConsumeExternalPrompt}
          onDropReplyToBoard={handleDropReplyToBoard}
          onOpenVideoRadar={onOpenVideoRadar}
          renderCollapsedBar={false}
        />
      )}
    </div>
  );
};
