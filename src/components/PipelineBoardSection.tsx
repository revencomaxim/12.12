import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Columns3,
  GalleryHorizontalEnd,
  GripVertical,
  Layers,
  Sparkles,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import type { ProductionStage, ScriptBlueprint, ScriptPerformanceLog } from '../types/script';
import { PostPublishCheckinModal } from './PostPublishCheckinModal';
import type { CarouselDeck } from '../utils/carouselUtils';
import {
  getCarouselStage,
  getNextProductionStage,
  getScriptStage,
  getStageMeta,
  PRODUCTION_STAGES,
} from '../utils/workflowUtils';
import {
  getAdjacentStages,
  parsePipelineDragPayload,
  pickInitialPipelineStage,
  readStoredPipelineViewMode,
  serializePipelineDragPayload,
  shouldIgnorePipelineKeyboardNav,
  writeStoredPipelineViewMode,
  type PipelineDragPayload,
  type PipelineViewMode,
} from '../utils/pipelineBoardUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface PipelineBoardSectionProps {
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  seriesModeEnabled?: boolean;
  activeProfileId?: string;
  onOpenScript: (scriptId: string) => void;
  onStartFilmingScript: (scriptId: string) => void;
  onAdvanceScriptStage: (script: ScriptBlueprint, nextStage: ProductionStage) => void;
  onSaveScriptPerformanceLog?: (script: ScriptBlueprint, log: ScriptPerformanceLog) => void;
  onOpenCarousel: (deckId: string) => void;
  onAdvanceCarouselStage: (deck: CarouselDeck, nextStage: ProductionStage) => void;
}

type PipelineFilter = 'all' | 'scripts' | 'carousels';

interface PipelineCardItem {
  kind: 'script' | 'carousel';
  id: string;
  stage: ProductionStage;
  title: string;
  meta: string;
  outcomeLabel?: string;
  script?: ScriptBlueprint;
  deck?: CarouselDeck;
}

interface MoveToastState {
  itemTitle: string;
  itemId: string;
  itemType: 'script' | 'carousel';
  fromStage: ProductionStage;
  toStage: ProductionStage;
}

export const PipelineBoardSection: React.FC<PipelineBoardSectionProps> = ({
  scripts,
  carouselDecks,
  seriesModeEnabled = false,
  activeProfileId,
  onOpenScript,
  onStartFilmingScript,
  onAdvanceScriptStage,
  onSaveScriptPerformanceLog,
  onOpenCarousel,
  onAdvanceCarouselStage,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [filter, setFilter] = useState<PipelineFilter>('all');
  const [checkinScript, setCheckinScript] = useState<ScriptBlueprint | null>(null);
  const [viewMode, setViewMode] = useState<PipelineViewMode>(() => readStoredPipelineViewMode());
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  const itemsByStage = useMemo(() => {
    const grouped: Record<ProductionStage, PipelineCardItem[]> = {
      idea: [],
      scripted: [],
      shot: [],
      edited: [],
      posted: [],
    };

    if (filter === 'all' || filter === 'scripts') {
      for (const script of scripts) {
        const stage = getScriptStage(script);
        grouped[stage].push({
          kind: 'script',
          id: script.id,
          stage,
          title: script.title || 'Untitled Script',
          meta: seriesModeEnabled
            ? `Day ${script.dayNumber} · ${script.targetLength || '~40s'}`
            : `${script.targetLength || '~40s'}`,
          outcomeLabel: script.performanceLog?.outcome
            ? script.performanceLog.outcome.toUpperCase()
            : undefined,
          script,
        });
      }
    }

    if (filter === 'all' || filter === 'carousels') {
      for (const deck of carouselDecks) {
        const stage = getCarouselStage(deck);
        grouped[stage].push({
          kind: 'carousel',
          id: deck.id,
          stage,
          title: deck.title || 'Untitled Carousel',
          meta: `${deck.slides.length} slides · Carousel`,
          deck,
        });
      }
    }

    return grouped;
  }, [scripts, carouselDecks, filter, seriesModeEnabled]);

  const [activeStage, setActiveStage] = useState<ProductionStage>(() =>
    pickInitialPipelineStage({
      idea: itemsByStage.idea.length,
      scripted: itemsByStage.scripted.length,
      shot: itemsByStage.shot.length,
      edited: itemsByStage.edited.length,
      posted: itemsByStage.posted.length,
    })
  );

  // Drag-and-drop state (desktop only)
  const [draggedItem, setDraggedItem] = useState<PipelineDragPayload | null>(null);
  const draggedItemRef = useRef<PipelineDragPayload | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<ProductionStage | null>(null);
  const wasDraggingRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);

  // Quick "Move to..." popover (great on mobile touch & quick keyboard-free jumps)
  const [moveMenuCardKey, setMoveMenuCardKey] = useState<string | null>(null);

  // Brief confirmation toast with "Go to [Stage]" & "Undo"
  const [moveToast, setMoveToast] = useState<MoveToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktopViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Both mobile and desktop respect the user toggle (default: carousel; Overview/Columns stacks all stages)
  const effectiveViewMode: PipelineViewMode = viewMode;

  const handleSelectViewMode = (nextMode: PipelineViewMode) => {
    setViewMode(nextMode);
    writeStoredPipelineViewMode(nextMode);
  };

  const clearDragState = useCallback(() => {
    draggedItemRef.current = null;
    setDraggedItem(null);
    setDragOverTarget(null);
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
    }
    dragResetTimerRef.current = window.setTimeout(() => {
      wasDraggingRef.current = false;
      dragResetTimerRef.current = null;
    }, 80);
  }, []);

  // Safety cleanup in case drag ends outside window or is cancelled via Escape
  useEffect(() => {
    if (!draggedItem) return;
    const handleWindowEnd = () => clearDragState();
    window.addEventListener('dragend', handleWindowEnd);
    return () => {
      window.removeEventListener('dragend', handleWindowEnd);
    };
  }, [draggedItem, clearDragState]);

  // Close open quick-move popover on outside click or Escape
  useEffect(() => {
    if (!moveMenuCardKey) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-move-stage-popover="true"]')) return;
      setMoveMenuCardKey(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoveMenuCardKey(null);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [moveMenuCardKey]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (dragResetTimerRef.current !== null) window.clearTimeout(dragResetTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const { currentStage: activeStageMeta, prevStage, nextStage } = useMemo(
    () => getAdjacentStages(activeStage),
    [activeStage]
  );

  // Desktop keyboard left/right slide switching (strictly ignoring focused inputs or open modals)
  useEffect(() => {
    if (effectiveViewMode !== 'carousel') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const hasOpenModal = Boolean(document.querySelector('[data-modal-portal="true"]'));
      if (shouldIgnorePipelineKeyboardNav(document.activeElement as HTMLElement | null, hasOpenModal)) {
        return;
      }
      if (e.key === 'ArrowLeft' && prevStage) {
        e.preventDefault();
        setActiveStage(prevStage.id);
      } else if (e.key === 'ArrowRight' && nextStage) {
        e.preventDefault();
        setActiveStage(nextStage.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [effectiveViewMode, prevStage, nextStage]);

  const showMoveToast = useCallback((nextToast: MoveToastState) => {
    setMoveToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setMoveToast(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const moveItemToStage = useCallback(
    (
      itemId: string,
      itemType: 'script' | 'carousel',
      fromStage: ProductionStage,
      targetStage: ProductionStage,
      opts?: { showToast?: boolean }
    ) => {
      if (fromStage === targetStage) return;

      if (itemType === 'script') {
        const script = scripts.find((s) => s.id === itemId);
        if (!script) return;
        onAdvanceScriptStage(script, targetStage);
        if (opts?.showToast !== false) {
          showMoveToast({
            itemTitle: script.title || 'Untitled Script',
            itemId,
            itemType,
            fromStage,
            toStage: targetStage,
          });
        }
      } else {
        const deck = carouselDecks.find((d) => d.id === itemId);
        if (!deck) return;
        onAdvanceCarouselStage(deck, targetStage);
        if (opts?.showToast !== false) {
          showMoveToast({
            itemTitle: deck.title || 'Untitled Carousel',
            itemId,
            itemType,
            fromStage,
            toStage: targetStage,
          });
        }
      }
    },
    [scripts, carouselDecks, onAdvanceScriptStage, onAdvanceCarouselStage, showMoveToast]
  );

  const handleCardDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>, card: PipelineCardItem) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button[data-no-drag="true"], a')) {
        e.preventDefault();
        return;
      }
      const payload: PipelineDragPayload = {
        id: card.id,
        itemType: card.kind,
        fromStageId: card.stage,
      };
      const serialized = serializePipelineDragPayload(payload);
      wasDraggingRef.current = true;
      draggedItemRef.current = payload;
      setMoveMenuCardKey(null);
      setDraggedItem(payload);
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', serialized);
          e.dataTransfer.setData('application/json', serialized);
        } catch {
          // Some browsers restrict setData on synthetic events
        }
      }
    },
    []
  );

  const resolveDropPayload = useCallback(
    (e: React.DragEvent<HTMLElement>): PipelineDragPayload | null => {
      if (draggedItemRef.current) return draggedItemRef.current;
      if (draggedItem) return draggedItem;
      try {
        const rawJson = e.dataTransfer?.getData('application/json') || '';
        const parsedJson = parsePipelineDragPayload(rawJson);
        if (parsedJson) return parsedJson;
        const rawText = e.dataTransfer?.getData('text/plain') || '';
        const parsedText = parsePipelineDragPayload(rawText);
        if (parsedText) return parsedText;
        const cleanId = rawText.trim();
        if (cleanId) {
          const matchedScript = scripts.find((s) => s.id === cleanId);
          if (matchedScript) {
            return {
              id: matchedScript.id,
              itemType: 'script',
              fromStageId: getScriptStage(matchedScript),
            };
          }
          const matchedDeck = carouselDecks.find((d) => d.id === cleanId);
          if (matchedDeck) {
            return {
              id: matchedDeck.id,
              itemType: 'carousel',
              fromStageId: getCarouselStage(matchedDeck),
            };
          }
        }
      } catch {
        // ignore dataTransfer read restrictions
      }
      return null;
    },
    [draggedItem, scripts, carouselDecks]
  );

  const handleDragEnterStage = useCallback(
    (e: React.DragEvent<HTMLElement>, stageId: ProductionStage) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
      }
      const activeDrag = draggedItemRef.current || draggedItem;
      if (activeDrag && activeDrag.fromStageId === stageId) return;
      setDragOverTarget((curr) => (curr === stageId ? curr : stageId));
    },
    [draggedItem]
  );

  const handleDragOverStage = useCallback(
    (e: React.DragEvent<HTMLElement>, stageId: ProductionStage) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
      }
      const activeDrag = draggedItemRef.current || draggedItem;
      if (activeDrag && activeDrag.fromStageId === stageId) return;
      if (dragOverTarget !== stageId) {
        setDragOverTarget(stageId);
      }
    },
    [draggedItem, dragOverTarget]
  );

  const handleDragLeaveStage = useCallback(
    (e: React.DragEvent<HTMLElement>, stageId: ProductionStage) => {
      const related = e.relatedTarget as Node | null;
      if (related && e.currentTarget.contains(related)) return;
      setDragOverTarget((curr) => (curr === stageId ? null : curr));
    },
    []
  );

  const handleDropToStage = useCallback(
    (e: React.DragEvent<HTMLElement>, targetStageId: ProductionStage) => {
      e.preventDefault();
      e.stopPropagation();
      const payload = resolveDropPayload(e);
      clearDragState();
      if (!payload || payload.fromStageId === targetStageId) return;
      moveItemToStage(payload.id, payload.itemType, payload.fromStageId, targetStageId, {
        showToast: true,
      });
    },
    [resolveDropPayload, clearDragState, moveItemToStage]
  );

  const handleUndoLastMove = useCallback(() => {
    if (!moveToast) return;
    moveItemToStage(moveToast.itemId, moveToast.itemType, moveToast.toStage, moveToast.fromStage, {
      showToast: false,
    });
    setActiveStage(moveToast.fromStage);
    setMoveToast(null);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, [moveToast, moveItemToStage]);

  const renderCard = (card: PipelineCardItem) => {
    const cardKey = `${card.kind}-${card.id}`;
    const nextCardStage = getNextProductionStage(card.stage);
    const isSourceDragging =
      draggedItem?.id === card.id && draggedItem?.itemType === card.kind;
    const isMoveMenuOpen = moveMenuCardKey === cardKey;

    return (
      <article
        key={cardKey}
        data-testid={`pipeline-card-${card.id}`}
        draggable={isDesktopViewport}
        onDragStart={(e) => handleCardDragStart(e, card)}
        onDragEnd={clearDragState}
        className={`relative rounded-xl border p-3.5 space-y-2.5 transition-all ${
          isDesktopViewport ? 'cursor-grab active:cursor-grabbing' : ''
        } ${
          isSourceDragging
            ? 'opacity-45 scale-[0.98] border-[#38bdf8]/50 bg-[#08090a]'
            : 'bg-[#08090a] border-white/[0.09] hover:border-white/[0.18]'
        }`}
      >
        <div className="flex items-start gap-2">
          {/* Desktop Drag Grip Handle */}
          <span
            aria-hidden="true"
            title={t('explore:pipelineBoard.dragCardToAnotherStage')}
            className="hidden md:inline-flex items-center justify-center pt-0.5 text-[#52525B] hover:text-[#A1A1AA] shrink-0"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>

          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (wasDraggingRef.current) return;
              if (card.kind === 'script') {
                onOpenScript(card.id);
              } else {
                onOpenCarousel(card.id);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (card.kind === 'script') {
                  onOpenScript(card.id);
                } else {
                  onOpenCarousel(card.id);
                }
              }
            }}
            className="flex-1 min-w-0 text-left cursor-pointer space-y-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-md"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#8a8f98]">
              <span className="inline-flex items-center gap-1.5 truncate">
                {card.kind === 'script' ? (
                  <Clapperboard className="w-3 h-3 text-[#8b5cf6] shrink-0" aria-hidden="true" />
                ) : (
                  <Layers className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{card.meta}</span>
              </span>
              {card.outcomeLabel && (
                <span
                  className={
                    card.outcomeLabel === 'BANGER'
                      ? 'text-emerald-400 font-semibold shrink-0'
                      : card.outcomeLabel === 'FLOP'
                        ? 'text-red-300 shrink-0'
                        : 'text-[#A1A1AA] shrink-0'
                  }
                >
                  {card.outcomeLabel}
                </span>
              )}
            </div>
            <div className="text-sm font-semibold text-[#F8FAFC] leading-snug line-clamp-2">
              {card.title}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-white/[0.06] flex-nowrap">
          <div className="flex items-center gap-1.5 min-w-0">
            {card.kind === 'script' && card.stage === 'scripted' ? (
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartFilmingScript(card.id);
                }}
                className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-0 px-3 md:px-2 py-1 text-xs md:text-[11px] font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg cursor-pointer whitespace-nowrap transition-colors shrink-0"
              >
                <Video className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" aria-hidden="true" />
                <span>{t('explore:pipelineBoard.film')}</span>
              </button>
            ) : (
              <span className="text-[11px] font-mono text-[#71717A] whitespace-nowrap">
                {card.kind === 'script' ? t('explore:auto.reel') : t('explore:pipelineBoard.carousel')}
              </span>
            )}

            {/* Quick "Move to..." Popover (1-tap jump to any stage on mobile & desktop) */}
            <div className="relative shrink-0" data-move-stage-popover="true">
              <button
                type="button"
                data-no-drag="true"
                aria-label={t('explore:auto.moveToAnotherStage', { v1: card.title })}
                aria-expanded={isMoveMenuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setMoveMenuCardKey((curr) => (curr === cardKey ? null : cardKey));
                }}
                className={`inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-0 px-3 md:px-2 py-1 text-xs md:text-[11px] font-medium rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                  isMoveMenuOpen
                    ? 'border-[#38bdf8]/45 bg-[#38bdf8]/12 text-[#38bdf8]'
                    : 'border-white/[0.09] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.18]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" aria-hidden="true" />
                <span>{t('explore:pipelineBoard.move')}</span>
              </button>

              {isMoveMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 bottom-full mb-1.5 z-30 w-48 rounded-xl border border-white/[0.12] bg-[#111419] p-1 shadow-2xl space-y-0.5"
                >
                  <div className="px-2.5 py-1 text-[10px] font-mono text-[#71717A]">{t('explore:pipelineBoard.moveToStage')}{' '}</div>
                  {PRODUCTION_STAGES.map((stageOpt) => {
                    const isCurrent = stageOpt.id === card.stage;
                    return (
                      <button
                        key={stageOpt.id}
                        type="button"
                        role="menuitem"
                        data-no-drag="true"
                        disabled={isCurrent}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMoveMenuCardKey(null);
                          moveItemToStage(card.id, card.kind, card.stage, stageOpt.id, {
                            showToast: true,
                          });
                        }}
                        className={`w-full min-h-[44px] md:min-h-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                          isCurrent
                            ? 'text-[#38bdf8] bg-[#38bdf8]/12 cursor-default font-medium'
                            : 'text-[#d0d6e0] hover:bg-white/[0.06] hover:text-[#f7f8f8] cursor-pointer'
                        }`}
                      >
                        <span className="truncate">{stageOpt.shortLabel}</span>
                        {isCurrent && <span className="text-[10px] font-mono">{t('explore:pipelineBoard.here')}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {nextCardStage ? (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                moveItemToStage(card.id, card.kind, card.stage, nextCardStage, {
                  showToast: true,
                });
              }}
              aria-label={t('explore:auto.advanceTo', { v1: card.title, v2: nextCardStage })}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[28px] px-3 md:px-2 py-1 text-xs md:text-[11px] font-medium text-[#f7f8f8] bg-[#191a1f] hover:bg-white/[0.08] border border-white/[0.10] hover:border-white/[0.22] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{getStageMeta(nextCardStage).shortLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 md:w-3 md:h-3" aria-hidden="true" />
            </button>
          ) : card.kind === 'script' && card.script ? (
            <button
              type="button"
              data-no-drag="true"
              data-testid={`pipeline-log-results-btn-${card.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setCheckinScript(card.script ?? null);
              }}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[28px] px-3 md:px-2.5 py-1 text-xs md:text-[11px] font-semibold text-[#c4b5fd] bg-[#8b5cf6]/12 hover:bg-[#8b5cf6]/20 border border-[#8b5cf6]/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#8b5cf6]" aria-hidden="true" />
              <span>
                {card.script.performanceLog && card.script.performanceLog.outcome !== 'untested'
                  ? t('explore:auto.updateResults')
                  : t('explore:pipelineBoard.log10sResults')}
              </span>
            </button>
          ) : (
            <span className="text-xs font-mono text-emerald-400">{t('explore:pipelineBoard.shipped')}</span>
          )}
        </div>
      </article>
    );
  };

  const activeStageCards = itemsByStage[activeStage];

  return (
    <section
      aria-label={t('explore:pipelineBoard.visualProductionPipelineBoard')}
      data-testid="pipeline-board-section"
      className="space-y-4 min-w-0 max-w-full"
    >
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#F8FAFC]">{t('explore:pipelineBoard.productionBoard')}{' '}</h2>
          <p className="text-xs text-[#8D99A6] mt-0.5">{t('explore:pipelineBoard.trackYourScriptsAndCarouselsFrom')}{' '}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {/* Existing Filter Pills: All | Scripts | Carousels */}
          <div
            className="inline-flex bg-[#111419] border border-white/[0.08] rounded-lg p-1 overflow-x-auto scrollbar-none max-w-full"
            role="group"
            aria-label={t('explore:pipelineBoard.filterPipelineItems')}
          >
            {(
              [
                { id: 'all', label: `All (${scripts.length + carouselDecks.length})` },
                { id: 'scripts', label: `Scripts (${scripts.length})` },
                { id: 'carousels', label: `Carousels (${carouselDecks.length})` },
              ] as Array<{ id: PipelineFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`min-h-[44px] md:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filter === opt.id
                    ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Responsive View Switcher: Carousel (default) | Overview (mobile) / Columns (desktop) */}
          <div
            role="group"
            aria-label={t('explore:pipelineBoard.pipelineLayoutView')}
            data-testid="pipeline-view-mode-toggle"
            className="inline-flex items-center bg-[#111419] border border-white/[0.08] rounded-lg p-1 shrink-0"
          >
            <button
              type="button"
              data-testid="pipeline-view-carousel-btn"
              aria-pressed={viewMode === 'carousel'}
              onClick={() => handleSelectViewMode('carousel')}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                viewMode === 'carousel'
                  ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <GalleryHorizontalEnd className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('explore:pipelineBoard.carousel')}</span>
            </button>
            <button
              type="button"
              data-testid="pipeline-view-columns-btn"
              aria-pressed={viewMode === 'columns'}
              onClick={() => handleSelectViewMode('columns')}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                viewMode === 'columns'
                  ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="md:hidden">{t('explore:pipelineBoard.overview')}</span>
              <span className="hidden md:inline">{t('explore:pipelineBoard.columns')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ============================================================
          UNIFIED STAGE-CAROUSEL VIEW (Default on Mobile & Desktop)
          ============================================================ */}
      {effectiveViewMode === 'carousel' ? (
        <div data-testid="pipeline-carousel-view" className="space-y-4">
          {/* Sticky Stage Pill Bar (solid dark slate on mobile for 60fps scroll, glass on desktop) */}
          <div
            role="tablist"
            aria-label={t('explore:pipelineBoard.pipelineProductionStages')}
            data-testid="pipeline-stage-pill-bar"
            className="sticky top-2 md:top-16 z-20 max-w-6xl mx-auto bg-[#111419]/95 md:bg-[#111419]/85 md:backdrop-blur-md border border-white/[0.08] rounded-2xl p-1.5 flex items-center gap-1.5 shadow-lg"
          >
            <button
              type="button"
              aria-label={t('explore:pipelineBoard.previousStage')}
              disabled={!prevStage}
              onClick={() => prevStage && setActiveStage(prevStage.id)}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-9 md:h-9 rounded-xl border border-white/[0.09] bg-[#08090a] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.20] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex-1 flex items-center md:justify-center gap-1.5 overflow-x-auto scrollbar-none px-0.5">
              {PRODUCTION_STAGES.map((stageMeta) => {
                const count = itemsByStage[stageMeta.id].length;
                const isActive = activeStage === stageMeta.id;
                const isDropHovered = dragOverTarget === stageMeta.id;
                const isValidDropTarget =
                  Boolean(draggedItem) && draggedItem?.fromStageId !== stageMeta.id;

                return (
                  <button
                    key={stageMeta.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`pipeline-stage-pill-${stageMeta.id}`}
                    onClick={() => setActiveStage(stageMeta.id)}
                    onDragEnter={(e) => handleDragEnterStage(e, stageMeta.id)}
                    onDragOver={(e) => handleDragOverStage(e, stageMeta.id)}
                    onDragLeave={(e) => handleDragLeaveStage(e, stageMeta.id)}
                    onDrop={(e) => handleDropToStage(e, stageMeta.id)}
                    className={`inline-flex items-center gap-2 min-h-[44px] md:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                      isDropHovered
                        ? 'border-[#7c3aed] bg-[#7c3aed]/20 text-[#c4b5fd] scale-[1.03] font-semibold'
                        : isActive
                          ? 'border-[#ffffff] bg-[#ffffff] text-[#08090a] font-semibold'
                          : isValidDropTarget
                            ? 'border-dashed border-[#7c3aed]/50 bg-[#7c3aed]/[0.08] text-[#f7f8f8]'
                            : 'border-transparent bg-transparent text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="pointer-events-none">{stageMeta.shortLabel}</span>
                    <span
                      className={`pointer-events-none font-mono text-[11px] tabular-nums ${
                        isDropHovered
                          ? 'text-[#c4b5fd]'
                          : isActive
                            ? 'text-[#08090a]/80 font-bold'
                            : 'text-[#8a8f98]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label={t('explore:pipelineBoard.nextStage')}
              disabled={!nextStage}
              onClick={() => nextStage && setActiveStage(nextStage.id)}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-9 md:h-9 rounded-xl border border-white/[0.09] bg-[#08090a] text-[#d0d6e0] hover:text-[#f7f8f8] hover:border-white/[0.20] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Focused Active Stage Slide + Peeking Adjacent Slides (Desktop lg:+) */}
          <div className="max-w-6xl mx-auto flex items-stretch gap-3 min-w-0">
            {/* Left Adjacent Stage Peek (Clickable & Droppable on lg:+) */}
            <div className="hidden lg:flex w-44 shrink-0">
              {prevStage ? (
                <button
                  type="button"
                  data-testid={`pipeline-peek-prev-${prevStage.id}`}
                  onClick={() => setActiveStage(prevStage.id)}
                  onDragEnter={(e) => handleDragEnterStage(e, prevStage.id)}
                  onDragOver={(e) => handleDragOverStage(e, prevStage.id)}
                  onDragLeave={(e) => handleDragLeaveStage(e, prevStage.id)}
                  onDrop={(e) => handleDropToStage(e, prevStage.id)}
                  className={`w-full rounded-2xl border p-3.5 flex flex-col justify-between text-left cursor-pointer transition-all ${
                    dragOverTarget === prevStage.id
                      ? 'border-[#7c3aed] bg-[#7c3aed]/15 scale-[1.02]'
                      : 'border-white/[0.09] bg-[#111215]/70 hover:bg-[#191a1f] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="pointer-events-none space-y-2 min-w-0 w-full">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[#71717A]">
                      <span className="inline-flex items-center gap-1">
                        <ArrowLeft className="w-3 h-3" />
                        <span>{t('explore:pipelineBoard.prev')}</span>
                      </span>
                      <span className="tabular-nums text-[#38bdf8]">
                        {itemsByStage[prevStage.id].length}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[#E4E4E7] truncate">
                      {prevStage.label}
                    </div>
                    <div className="space-y-1.5 pt-1">
                      {itemsByStage[prevStage.id].slice(0, 2).map((preview) => (
                        <div
                          key={`${preview.kind}-${preview.id}`}
                          className="rounded-lg border border-white/[0.05] bg-[#0B0D10]/70 px-2 py-1.5 text-[11px] text-[#71717A] truncate"
                        >
                          {preview.title}
                        </div>
                      ))}
                      {itemsByStage[prevStage.id].length === 0 && (
                        <div className="text-[11px] text-[#52525B] pt-1">{t('explore:pipelineBoard.emptyStage')}</div>
                      )}
                    </div>
                  </div>
                  <div className="pointer-events-none text-[11px] text-[#71717A] pt-3">
                    {draggedItem ? t('explore:auto.dropHereToMove') : t('explore:auto.clickToView')}
                  </div>
                </button>
              ) : (
                <div aria-hidden="true" className="w-full rounded-2xl border border-white/[0.03] bg-[#111419]/20" />
              )}
            </div>

            {/* Active Stage Slide */}
            <div
              data-testid={`pipeline-col-${activeStage}`}
              onDragEnter={(e) => handleDragEnterStage(e, activeStage)}
              onDragOver={(e) => handleDragOverStage(e, activeStage)}
              onDragLeave={(e) => handleDragLeaveStage(e, activeStage)}
              onDrop={(e) => handleDropToStage(e, activeStage)}
              className={`flex-1 min-w-0 bg-[#111215] border rounded-2xl p-4 sm:p-5 space-y-4 transition-colors ${
                dragOverTarget === activeStage
                  ? 'border-[#38bdf8] bg-[#38bdf8]/[0.06]'
                  : 'border-white/[0.09]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base sm:text-lg font-semibold text-[#f7f8f8] truncate">
                      {activeStageMeta.label}
                    </h3>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#38bdf8]">
                      {t('explore:pipelineBoard.itemsCount', { count: activeStageCards.length })}
                    </span>
                  </div>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">{activeStageMeta.hint}</p>
                </div>

                {activeStageCards.length > 0 && (
                  <div className="hidden md:flex items-center gap-1.5 text-[11px] text-[#71717A]">
                    <GripVertical className="w-3.5 h-3.5 text-[#52525B]" aria-hidden="true" />
                    <span>{t('explore:pipelineBoard.dragCardsToSideRailsOr')}</span>
                  </div>
                )}
              </div>

              {activeStageCards.length === 0 ? (
                <div
                  className={`min-h-[220px] rounded-xl border border-dashed flex flex-col items-center justify-center gap-3 px-5 py-10 text-center transition-colors ${
                    dragOverTarget === activeStage
                      ? 'border-[#38bdf8] bg-[#38bdf8]/10'
                      : 'border-white/[0.1] bg-[#08090a]/60'
                  }`}
                >
                  <div className="text-sm font-semibold text-[#E4E4E7]">
                    {scripts.length + carouselDecks.length === 0
                      ? t('explore:auto.yourProductionBoardIsEmpty')
                      : t('explore:auto.noItemsIn', { v1: activeStageMeta.label })}
                  </div>
                  <p className="text-xs text-[#8D99A6] max-w-sm">
                    {draggedItem
                      ? t('explore:auto.dropHereToMoveInto', { v1: activeStageMeta.label })
                      : scripts.length + carouselDecks.length === 0
                        ? t('explore:auto.createAScriptInCreate')
                        : t('explore:auto.dragACardFromAnother', { v1: activeStageMeta.label })}
                  </p>
                  {scripts.length + carouselDecks.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      {prevStage && (
                        <button
                          type="button"
                          onClick={() => setActiveStage(prevStage.id)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.10] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>{t('explore:pipelineBoard.view')}{' '}{prevStage.shortLabel} ({itemsByStage[prevStage.id].length})
                          </span>
                        </button>
                      )}
                      {nextStage && (
                        <button
                          type="button"
                          onClick={() => setActiveStage(nextStage.id)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-white/[0.10] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer transition-colors"
                        >
                          <span>{t('explore:pipelineBoard.view')}{' '}{nextStage.shortLabel} ({itemsByStage[nextStage.id].length})
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {activeStageCards.map((card) => renderCard(card))}
                </div>
              )}
            </div>

            {/* Right Adjacent Stage Peek (Clickable & Droppable on lg:+) */}
            <div className="hidden lg:flex w-44 shrink-0">
              {nextStage ? (
                <button
                  type="button"
                  data-testid={`pipeline-peek-next-${nextStage.id}`}
                  onClick={() => setActiveStage(nextStage.id)}
                  onDragEnter={(e) => handleDragEnterStage(e, nextStage.id)}
                  onDragOver={(e) => handleDragOverStage(e, nextStage.id)}
                  onDragLeave={(e) => handleDragLeaveStage(e, nextStage.id)}
                  onDrop={(e) => handleDropToStage(e, nextStage.id)}
                  className={`w-full rounded-2xl border p-3.5 flex flex-col justify-between text-left cursor-pointer transition-all ${
                    dragOverTarget === nextStage.id
                      ? 'border-[#7c3aed] bg-[#7c3aed]/15 scale-[1.02]'
                      : 'border-white/[0.09] bg-[#111215]/70 hover:bg-[#191a1f] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="pointer-events-none space-y-2 min-w-0 w-full">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-[#71717A]">
                      <span className="inline-flex items-center gap-1">
                        <span>{t('explore:pipelineBoard.next')}</span>
                        <ArrowRight className="w-3 h-3" />
                      </span>
                      <span className="tabular-nums text-[#38bdf8]">
                        {itemsByStage[nextStage.id].length}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[#E4E4E7] truncate">
                      {nextStage.label}
                    </div>
                    <div className="space-y-1.5 pt-1">
                      {itemsByStage[nextStage.id].slice(0, 2).map((preview) => (
                        <div
                          key={`${preview.kind}-${preview.id}`}
                          className="rounded-lg border border-white/[0.05] bg-[#0B0D10]/70 px-2 py-1.5 text-[11px] text-[#71717A] truncate"
                        >
                          {preview.title}
                        </div>
                      ))}
                      {itemsByStage[nextStage.id].length === 0 && (
                        <div className="text-[11px] text-[#52525B] pt-1">{t('explore:pipelineBoard.emptyStage')}</div>
                      )}
                    </div>
                  </div>
                  <div className="pointer-events-none text-[11px] text-[#71717A] pt-3">
                    {draggedItem ? t('explore:auto.dropHereToMove') : t('explore:auto.clickToView')}
                  </div>
                </button>
              ) : (
                <div aria-hidden="true" className="w-full rounded-2xl border border-white/[0.03] bg-[#111419]/20" />
              )}
            </div>
          </div>

          {/* ============================================================
              FLOATING LEFT & RIGHT EDGE DROP RAILS (Desktop Drag Active)
              Left rail fixed at `left-36` so it clears both left floating dock pills!
              ============================================================ */}
          {draggedItem && prevStage && (
            <div
              data-testid="pipeline-drop-rail-prev"
              onDragEnter={(e) => handleDragEnterStage(e, prevStage.id)}
              onDragOver={(e) => handleDragOverStage(e, prevStage.id)}
              onDragLeave={(e) => handleDragLeaveStage(e, prevStage.id)}
              onDrop={(e) => handleDropToStage(e, prevStage.id)}
              className={`hidden md:flex fixed left-36 top-1/2 -translate-y-1/2 z-40 w-36 h-48 rounded-2xl border-2 border-dashed flex-col items-center justify-center gap-2 p-3 text-center transition-all backdrop-blur-md ${
                dragOverTarget === prevStage.id
                  ? 'border-[#7c3aed] bg-[#7c3aed]/15 text-[#c4b5fd] scale-[1.03]'
                  : 'border-[#7c3aed]/45 bg-[#08090a]/90 text-[#f7f8f8] shadow-2xl'
              }`}
            >
              <ArrowLeft className="pointer-events-none w-5 h-5 text-[#a78bfa]" />
              <div className="pointer-events-none text-[11px] font-mono text-[#A1A1AA]">{t('explore:pipelineBoard.moveTo')}</div>
              <div className="pointer-events-none text-xs font-semibold leading-tight">{prevStage.shortLabel}</div>
              <div className="pointer-events-none text-[11px] font-mono tabular-nums text-[#71717A]">
                {itemsByStage[prevStage.id].length}{' '}{t('explore:pipelineBoard.items')}{' '}</div>
            </div>
          )}

          {draggedItem && nextStage && (
            <div
              data-testid="pipeline-drop-rail-next"
              onDragEnter={(e) => handleDragEnterStage(e, nextStage.id)}
              onDragOver={(e) => handleDragOverStage(e, nextStage.id)}
              onDragLeave={(e) => handleDragLeaveStage(e, nextStage.id)}
              onDrop={(e) => handleDropToStage(e, nextStage.id)}
              className={`hidden md:flex fixed right-5 top-1/2 -translate-y-1/2 z-40 w-36 h-48 rounded-2xl border-2 border-dashed flex-col items-center justify-center gap-2 p-3 text-center transition-all backdrop-blur-md ${
                dragOverTarget === nextStage.id
                  ? 'border-[#7c3aed] bg-[#7c3aed]/15 text-[#c4b5fd] scale-[1.03]'
                  : 'border-[#7c3aed]/45 bg-[#08090a]/90 text-[#f7f8f8] shadow-2xl'
              }`}
            >
              <ArrowRight className="pointer-events-none w-5 h-5 text-[#a78bfa]" />
              <div className="pointer-events-none text-[11px] font-mono text-[#A1A1AA]">{t('explore:pipelineBoard.moveTo')}</div>
              <div className="pointer-events-none text-xs font-semibold leading-tight">{nextStage.shortLabel}</div>
              <div className="pointer-events-none text-[11px] font-mono tabular-nums text-[#71717A]">
                {itemsByStage[nextStage.id].length}{' '}{t('explore:pipelineBoard.items')}{' '}</div>
            </div>
          )}
        </div>
      ) : (
        /* ============================================================
           SECONDARY DESKTOP COLUMNS OVERVIEW (Cross-Column Drag & Drop)
           ============================================================ */
        <div
          data-testid="pipeline-columns-view"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5"
        >
          {PRODUCTION_STAGES.map((stageMeta) => {
            const cards = itemsByStage[stageMeta.id];
            const isHovered = dragOverTarget === stageMeta.id;
            const isValidTarget =
              Boolean(draggedItem) && draggedItem?.fromStageId !== stageMeta.id;

            return (
              <div
                key={stageMeta.id}
                data-testid={`pipeline-col-${stageMeta.id}`}
                onDragEnter={(e) => handleDragEnterStage(e, stageMeta.id)}
                onDragOver={(e) => handleDragOverStage(e, stageMeta.id)}
                onDragLeave={(e) => handleDragLeaveStage(e, stageMeta.id)}
                onDrop={(e) => handleDropToStage(e, stageMeta.id)}
                className={`rounded-2xl border p-3 flex flex-col gap-2.5 min-h-[260px] transition-all ${
                  isHovered
                    ? 'border-[#7c3aed] bg-[#7c3aed]/[0.08]'
                    : isValidTarget
                      ? 'border-dashed border-[#7c3aed]/40 bg-[#111215]'
                      : 'border-white/[0.09] bg-[#111215]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#F8FAFC] truncate">
                      {stageMeta.label}
                    </h3>
                    <p className="text-[11px] text-[#71717A] truncate">{stageMeta.hint}</p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#38bdf8] shrink-0">
                    {cards.length}
                  </span>
                </div>

                {cards.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-8 text-[11px] text-[#71717A] text-center">
                    {isHovered ? t('explore:auto.dropInto', { v1: stageMeta.shortLabel }) : t('explore:auto.noItemsIn', { v1: stageMeta.label })}
                  </div>
                ) : (
                  <div className="space-y-2.5">{cards.map((card) => renderCard(card))}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Toast with 1-Click "Go to [Stage]" & "Undo" */}
      {moveToast && (
        <div
          role="status"
          data-testid="pipeline-move-toast"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] bg-[#111215]/95 backdrop-blur-md border border-white/[0.14] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2.5 text-xs text-[#f7f8f8]"
        >
          <span className="truncate max-w-[220px] sm:max-w-[300px]">{t('explore:pipelineBoard.moved')}{' '}<span className="font-semibold text-[#38bdf8]">{moveToast.itemTitle}</span>{' '}{t('explore:pipelineBoard.to')}{' '}
            <span className="font-semibold">{getStageMeta(moveToast.toStage).shortLabel}</span>
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            {moveToast.itemType === 'script' && moveToast.toStage === 'posted' && (
              <button
                type="button"
                data-testid="pipeline-toast-log-results-btn"
                onClick={() => {
                  const matched = scripts.find((s) => s.id === moveToast.itemId) || null;
                  if (matched) {
                    setCheckinScript(matched);
                  }
                  setMoveToast(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold cursor-pointer whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3 h-3 text-[#8b5cf6]" aria-hidden="true" />
                <span>{t('explore:pipelineBoard.log10sResults')}</span>
              </button>
            )}
            {effectiveViewMode === 'carousel' && activeStage !== moveToast.toStage && (
              <button
                type="button"
                onClick={() => {
                  setActiveStage(moveToast.toStage);
                  setMoveToast(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold cursor-pointer whitespace-nowrap transition-colors"
              >{t('explore:pipelineBoard.goTo')}{' '}{getStageMeta(moveToast.toStage).shortLabel}
              </button>
            )}
            <button
              type="button"
              onClick={handleUndoLastMove}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.12] bg-[#191a1f] hover:border-white/[0.22] text-[#d0d6e0] hover:text-[#f7f8f8] font-medium cursor-pointer whitespace-nowrap transition-colors"
            >
              <Undo2 className="w-3 h-3" />
              <span>{t('explore:pipelineBoard.undo')}</span>
            </button>
            <button
              type="button"
              aria-label={t('explore:pipelineBoard.dismissNotification')}
              onClick={() => setMoveToast(null)}
              className="p-1 text-[#71717A] hover:text-[#F8FAFC] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <PostPublishCheckinModal
        script={checkinScript}
        profileId={activeProfileId}
        onClose={() => setCheckinScript(null)}
        onSaved={(savedScript, log) => {
          onSaveScriptPerformanceLog?.(savedScript, log);
        }}
      />
    </section>
  );
};
