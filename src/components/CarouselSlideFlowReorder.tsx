import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, Plus } from 'lucide-react';
import type { CarouselSlide } from '../utils/carouselUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CarouselSlideFlowReorderProps {
  slides: CarouselSlide[];
  activeSlideIndex: number;
  onSelectSlide: (index: number) => void;
  onReorderSlides: (fromIndex: number, toIndex: number) => void;
  onAddSlide?: () => void;
  canAddSlide?: boolean;
  maxSlides?: number;
  reorderNotice?: string | null;
}

export const CarouselSlideFlowReorder: React.FC<CarouselSlideFlowReorderProps> = ({
  slides,
  activeSlideIndex,
  onSelectSlide,
  onReorderSlides,
  onAddSlide,
  canAddSlide = false,
  maxSlides = 15,
  reorderNotice = null,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorderSlides);
  onReorderRef.current = onReorderSlides;
  const slidesCountRef = useRef(slides.length);
  slidesCountRef.current = slides.length;

  const activeDragRef = useRef<{
    pointerId: number;
    fromIndex: number;
    currentTarget: number;
    startX: number;
    startY: number;
    thresholdPx: number;
    started: boolean;
  } | null>(null);

  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      const drag = activeDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.started) {
        if (Math.hypot(dx, dy) < drag.thresholdPx) return;
        drag.started = true;
        setDragIdx(drag.fromIndex);
        setDropIdx(drag.fromIndex);
      }

      // Auto-scroll container gently when dragging near edges
      const listEl = listRef.current;
      if (listEl) {
        const rect = listEl.getBoundingClientRect();
        if (e.clientY < rect.top + 24) {
          listEl.scrollTop = Math.max(0, listEl.scrollTop - 10);
        } else if (e.clientY > rect.bottom - 24) {
          listEl.scrollTop += 10;
        }
      }

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const row = el?.closest<HTMLElement>('[data-flow-index]');
      if (!row) return;
      const targetIdx = Number.parseInt(row.dataset.flowIndex ?? '', 10);
      if (Number.isFinite(targetIdx) && targetIdx >= 0 && targetIdx < slidesCountRef.current) {
        drag.currentTarget = targetIdx;
        setDropIdx(targetIdx);
      }
    };

    const finishDrag = (e: PointerEvent, commit: boolean) => {
      const drag = activeDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      activeDragRef.current = null;
      const { fromIndex, currentTarget, started } = drag;
      setDragIdx(null);
      setDropIdx(null);

      if (started) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);

        if (
          commit &&
          fromIndex !== currentTarget &&
          fromIndex >= 0 &&
          currentTarget >= 0 &&
          fromIndex < slidesCountRef.current &&
          currentTarget < slidesCountRef.current
        ) {
          onReorderRef.current(fromIndex, currentTarget);
        }
      }
    };

    const handleWindowPointerUp = (e: PointerEvent) => finishDrag(e, true);
    const handleWindowPointerCancel = (e: PointerEvent) => finishDrag(e, false);

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerCancel);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerCancel);
    };
  }, []);

  const handleRowPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    fromIndex: number
  ) => {
    if (slides.length < 2) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-reorder-ignore="true"]')) return;

    const isHandle = Boolean(targetEl?.closest('[data-drag-handle="true"]'));
    // On touch/pen screens, require dragging from the grip handle so vertical list scrolling still works smoothly
    if (e.pointerType !== 'mouse' && !isHandle) return;

    activeDragRef.current = {
      pointerId: e.pointerId,
      fromIndex,
      currentTarget: fromIndex,
      startX: e.clientX,
      startY: e.clientY,
      thresholdPx: isHandle ? 3 : 5,
      started: false,
    };
  };

  return (
    <div
      data-testid="planner-slide-flow-panel"
      className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:carouselSlideFlow.slideFlowDragToReorder')}</span>
          <span className="text-[11px] font-mono tabular-nums text-[#7D939E]">
            {slides.length}/{maxSlides}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {reorderNotice && (
            <span
              role="status"
              data-testid="planner-reorder-status"
              className="text-[11px] font-mono text-[#6EE7B7]"
            >
              {reorderNotice}
            </span>
          )}
          {canAddSlide && onAddSlide && (
            <button
              type="button"
              onClick={onAddSlide}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#2BB3C0] bg-[#0D161C] hover:bg-[#13222B] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
            >
              <Plus className="w-3 h-3" />{t('visual:carouselSlideFlow.addSlide')}</button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        data-testid="planner-slide-flow-list"
        role="list"
        aria-label={t('visual:carouselSlideFlow.reorderableCarouselSlides')}
        className={`space-y-1.5 max-h-64 overflow-y-auto pr-0.5 ${dragIdx !== null ? 'select-none' : ''}`}
      >
        {slides.map((slide, idx) => {
          const isActive = idx === activeSlideIndex;
          const isDragged = dragIdx === idx;
          const isDropTarget = dropIdx === idx && dragIdx !== null && dragIdx !== idx;

          return (
            <div
              key={slide.id}
              role="listitem"
              data-testid="planner-flow-slide"
              data-flow-index={idx}
              data-slide-id={slide.id}
              onPointerDown={(e) => handleRowPointerDown(e, idx)}
              className={`group flex items-center gap-2 px-2 py-1.5 rounded-md border transition-all select-none ${
                isDropTarget
                  ? 'border-[#2BB3C0] ring-2 ring-[#2BB3C0]/80 bg-[#122631]'
                  : isActive
                    ? 'border-[#38bdf8] bg-[#131F27]'
                    : 'border-[#1B2A33] bg-[#0C1318] hover:border-[#2C424E]'
              } ${isDragged ? 'opacity-50 ring-1 ring-[#38bdf8]/60' : ''} ${
                slides.length > 1 ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              <span
                role="presentation"
                data-drag-handle="true"
                data-testid={`planner-flow-handle-${idx + 1}`}
                title={t('visual:carouselSlideFlow.dragToReorderSlide')}
                className={`p-1 rounded text-[#6E8591] hover:text-[#D7E2E7] touch-none shrink-0 ${
                  slides.length > 1 ? 'cursor-grab active:cursor-grabbing' : 'opacity-30'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
              </span>

              <button
                type="button"
                onClick={() => {
                  if (suppressClickRef.current) return;
                  onSelectSlide(idx);
                }}
                onKeyDown={(e) => {
                  if (e.altKey && e.key === 'ArrowUp' && idx > 0) {
                    e.preventDefault();
                    onReorderSlides(idx, idx - 1);
                  } else if (e.altKey && e.key === 'ArrowDown' && idx < slides.length - 1) {
                    e.preventDefault();
                    onReorderSlides(idx, idx + 1);
                  }
                }}
                aria-current={isActive ? 'step' : undefined}
                aria-label={t('visual:auto.selectSlide', { v1: idx + 1, v2: slide.headline || slide.role })}
                className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
              >
                <span
                  className={`shrink-0 w-6 h-5 inline-flex items-center justify-center rounded text-[10px] font-mono tabular-nums font-bold ${
                    isActive
                      ? 'bg-[#38bdf8] text-[#070B0E]'
                      : 'bg-[#131F27] text-[#2BB3C0] border border-[#22343F]'
                  }`}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#8CA0AB] truncate">
                    {slide.role || t('visual:auto.slide', { v1: idx + 1 })}
                  </div>
                  <div className="text-xs font-medium text-[#F1F5F6] truncate">
                    {slide.headline || t('visual:auto.untitledSlide')}
                  </div>
                </div>
              </button>

              {slides.length > 1 && (
                <div
                  data-reorder-ignore="true"
                  className="flex items-center gap-0.5 shrink-0"
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={t('visual:auto.moveSlideEarlier', { v1: idx + 1 })}
                    onClick={() => onReorderSlides(idx, idx - 1)}
                    className="p-1 text-[#7D939E] hover:text-[#F1F5F6] disabled:opacity-25 cursor-pointer"
                    title={t('visual:carouselSlideFlow.moveEarlier')}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    aria-label={t('visual:auto.moveSlideLater', { v1: idx + 1 })}
                    onClick={() => onReorderSlides(idx, idx + 1)}
                    className="p-1 text-[#7D939E] hover:text-[#F1F5F6] disabled:opacity-25 cursor-pointer"
                    title={t('visual:carouselSlideFlow.moveLater')}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
