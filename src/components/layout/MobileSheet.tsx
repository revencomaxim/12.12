import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { OverlayPortal } from '../OverlayPortal';
import { LAYER_CLASS } from '../../utils/layerScale';
import {
  computeSheetBackdropOpacity,
  evaluateSwipeMinimizeMove,
  shouldCommitSwipeMinimize,
} from '../../utils/videoDetailsSheetUtils';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import { useLanguage } from '../../i18n/LanguageContext';

export interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  /** Optional custom header rendered instead of the default title/close row */
  headerContent?: React.ReactNode;
  /** Optional sticky footer inside the sheet */
  footerContent?: React.ReactNode;
  /** Maximum height token — 'tall' (90dvh), 'medium' (80dvh), 'auto' (content-fit up to 85dvh) */
  heightMode?: 'tall' | 'medium' | 'auto';
  overlayId: string;
  tier?: 'SIDE_DRAWER' | 'MODAL_DIALOG';
  testId?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * Unified iOS-native slide-up sheet primitive for YouTuMax Mobile OS.
 * - Portaled via OverlayPortal with reference-counted scroll lock (body + workspace scroller).
 * - Strict unmount when closed (`if (!open) return null`) for zero background DOM overhead.
 * - Vertical swipe-down-to-close on drag handle or scrolled-to-top body (never intercepts
 *   left-edge horizontal back-swipe gestures in iOS Safari).
 * - Keyboard-safe positioning via `useVisualViewport()`.
 */
export const MobileSheet: React.FC<MobileSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerContent,
  footerContent,
  heightMode = 'tall',
  overlayId,
  tier = 'MODAL_DIALOG',
  testId,
  ariaLabel,
  children,
}) => {
  const { t } = useLanguage();
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef({
    active: false,
    startedFromHandle: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    offsetY: 0,
    isDragging: false,
  });

  const visualViewport = useVisualViewport(open);

  useEffect(() => {
    if (!open) {
      setDragOffsetY(0);
      setIsDragging(false);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const beginTouch = (e: React.TouchEvent, fromHandle: boolean) => {
    const touch = e.touches[0];
    if (!touch) return;
    // Never capture gestures originating near the left screen edge so iOS Safari back-swipe stays native
    if (!fromHandle && touch.clientX <= 24) return;
    dragStateRef.current = {
      active: true,
      startedFromHandle: fromHandle,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      offsetY: 0,
      isDragging: false,
    };
  };

  const moveTouch = (e: React.TouchEvent) => {
    const state = dragStateRef.current;
    if (!state.active) return;
    const touch = e.touches[0];
    if (!touch) return;

    const result = evaluateSwipeMinimizeMove({
      startY: state.startY,
      startX: state.startX,
      currentY: touch.clientY,
      currentX: touch.clientX,
      startedFromHandle: state.startedFromHandle,
      bodyScrollTop: bodyRef.current?.scrollTop ?? 0,
      isDragging: state.isDragging,
    });

    if (result.isDragging) {
      state.isDragging = true;
      state.offsetY = result.offsetY;
      setIsDragging(true);
      setDragOffsetY(result.offsetY);
    } else if (state.isDragging) {
      state.offsetY = 0;
      setDragOffsetY(0);
    }
  };

  const endTouch = () => {
    const state = dragStateRef.current;
    if (!state.active) return;
    const shouldClose =
      state.isDragging &&
      shouldCommitSwipeMinimize(state.offsetY, Date.now() - state.startTime);

    dragStateRef.current.active = false;
    dragStateRef.current.isDragging = false;
    dragStateRef.current.offsetY = 0;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      onClose();
    }
  };

  const backdropOpacity = computeSheetBackdropOpacity(dragOffsetY);
  const maxHeightFraction =
    heightMode === 'tall' ? 0.9 : heightMode === 'medium' ? 0.8 : 0.85;
  const computedMaxHeight =
    visualViewport.height && visualViewport.height > 0
      ? `${Math.max(260, Math.round(visualViewport.height * maxHeightFraction))}px`
      : heightMode === 'tall'
        ? '90dvh'
        : heightMode === 'medium'
          ? '80dvh'
          : '85dvh';

  const containerStyle: React.CSSProperties =
    visualViewport.isKeyboardOpen && visualViewport.height
      ? {
          height: `${visualViewport.height}px`,
          top: `${visualViewport.offsetTop}px`,
        }
      : {};

  const layerClass =
    tier === 'SIDE_DRAWER' ? LAYER_CLASS.SIDE_DRAWER : LAYER_CLASS.MODAL_DIALOG;

  return (
    <OverlayPortal
      tier={tier}
      overlayTier={tier === 'SIDE_DRAWER' ? 'drawer' : 'modal'}
      overlayId={overlayId}
      onForceClose={onClose}
      lockScroll
    >
      <div
        data-modal-portal="true"
        data-testid={testId ? `${testId}-backdrop` : undefined}
        style={containerStyle}
        className={`fixed inset-x-0 top-0 bottom-0 ${layerClass} flex flex-col justify-end`}
      >
        {/* Scrim Backdrop */}
        <div
          aria-hidden="true"
          onClick={onClose}
          style={{ opacity: backdropOpacity }}
          className="absolute inset-0 bg-[#08090a]/80 backdrop-blur-xs transition-opacity duration-150"
        />

        {/* Sheet Surface */}
        <section
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel || title || t('workspace:auto.sheet')}
          data-testid={testId}
          onClick={(e) => e.stopPropagation()}
          style={{
            maxHeight: computedMaxHeight,
            transform: dragOffsetY > 0 ? `translate3d(0, ${dragOffsetY}px, 0)` : undefined,
            transition: isDragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="relative w-full max-w-[100vw] sm:max-w-2xl min-w-0 mx-auto rounded-t-[24px] bg-[#111215] border-t border-x border-white/[0.10] shadow-[0_-18px_54px_rgba(0,0,0,0.78)] flex flex-col overflow-hidden text-[#f7f8f8]"
        >
          {/* Drag Handle Zone */}
          <div
            data-testid={testId ? `${testId}-drag-handle` : undefined}
            onTouchStart={(e) => beginTouch(e, true)}
            onTouchMove={moveTouch}
            onTouchEnd={endTouch}
            onTouchCancel={endTouch}
            className="shrink-0 pt-2.5 pb-1.5 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
          >
            <div className="w-10 h-1 rounded-full bg-white/20" aria-hidden="true" />
          </div>

          {/* Header */}
          {headerContent ? (
            <div
              onTouchStart={(e) => beginTouch(e, true)}
              onTouchMove={moveTouch}
              onTouchEnd={endTouch}
              onTouchCancel={endTouch}
              className="shrink-0 px-4 pb-3 border-b border-white/[0.09] min-w-0 overflow-x-hidden"
            >
              {headerContent}
            </div>
          ) : title ? (
            <div
              onTouchStart={(e) => beginTouch(e, true)}
              onTouchMove={moveTouch}
              onTouchEnd={endTouch}
              onTouchCancel={endTouch}
              className="shrink-0 px-4 pb-3 border-b border-white/[0.09] flex items-center justify-between gap-3 min-w-0"
            >
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold tracking-tight text-[#f7f8f8] truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[11.5px] text-[#8a8f98] truncate mt-0.5">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('workspace:auto.closeTitle', { v1: title })}
                data-testid={testId ? `${testId}-close-btn` : undefined}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -mr-1.5 rounded-xl text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          ) : null}

          {/* Scrollable Body */}
          <div
            ref={bodyRef}
            onTouchStart={(e) => beginTouch(e, false)}
            onTouchMove={moveTouch}
            onTouchEnd={endTouch}
            onTouchCancel={endTouch}
            className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-3.5"
            style={
              footerContent
                ? undefined
                : { paddingBottom: 'max(20px, env(safe-area-inset-bottom, 0px))' }
            }
          >
            {children}
          </div>

          {/* Optional Sticky Footer */}
          {footerContent && (
            <div
              className="shrink-0 px-4 pt-3 border-t border-white/[0.09] bg-[#08090a]/95 min-w-0 overflow-x-hidden"
              style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom, 0px))' }}
            >
              {footerContent}
            </div>
          )}
        </section>
      </div>
    </OverlayPortal>
  );
};
