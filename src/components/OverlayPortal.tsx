import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  LAYER_SCALE,
  OVERLAY_ROOT_ID,
  closeOverlayEntry,
  closeOverlaysByTier,
  computeAnchoredPopoverPosition,
  hasActiveModalOverlay,
  openOverlayEntry,
  type LayerKey,
  type OverlayRegistryEntry,
  type OverlayTier,
} from '../utils/layerScale';

interface OverlayActionsValue {
  openOverlay: (id: string, tier: OverlayTier) => void;
  closeOverlay: (id: string) => void;
  closeTier: (tier: OverlayTier) => void;
  dismissAllPopovers: () => void;
}

interface OverlayContextValue extends OverlayActionsValue {
  registry: OverlayRegistryEntry[];
  isOverlayActive: (id: string) => boolean;
}

const OverlayContext = createContext<OverlayContextValue | null>(null);
const OverlayActionsContext = createContext<OverlayActionsValue | null>(null);
const NOOP = () => {};

export function getOrCreateOverlayRoot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let root = document.getElementById(OVERLAY_ROOT_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = OVERLAY_ROOT_ID;
    root.setAttribute('data-youtumax-overlays', 'true');
    document.body.appendChild(root);
  }
  return root;
}

export const OverlayProvider: React.FC<{
  children: React.ReactNode;
  activeRouteKey?: string;
}> = ({ children, activeRouteKey }) => {
  const [registry, setRegistry] = useState<OverlayRegistryEntry[]>([]);
  const listenersRef = useRef<Map<string, () => void>>(new Map());

  const openOverlay = useCallback((id: string, tier: OverlayTier) => {
    setRegistry((prev) => {
      const next = openOverlayEntry(prev, { id, tier });
      if (next === prev) return prev;
      const nextIds = new Set(next.map((e) => e.id));
      for (const item of prev) {
        if (!nextIds.has(item.id) && item.id !== id) {
          const cb = listenersRef.current.get(item.id);
          if (cb) window.setTimeout(cb, 0);
        }
      }
      return next;
    });
  }, []);

  const closeOverlay = useCallback((id: string) => {
    setRegistry((prev) => closeOverlayEntry(prev, id));
  }, []);

  const closeTier = useCallback((tier: OverlayTier) => {
    setRegistry((prev) => {
      const next = closeOverlaysByTier(prev, tier);
      if (next === prev) return prev;
      const nextIds = new Set(next.map((e) => e.id));
      for (const item of prev) {
        if (!nextIds.has(item.id)) {
          const cb = listenersRef.current.get(item.id);
          if (cb) window.setTimeout(cb, 0);
        }
      }
      return next;
    });
  }, []);

  const dismissAllPopovers = useCallback(() => {
    closeTier('popover');
  }, [closeTier]);

  const isOverlayActive = useCallback(
    (id: string) => registry.some((item) => item.id === id),
    [registry]
  );

  // Close open dropdowns/popovers cleanly whenever the route/tab switches
  useEffect(() => {
    if (activeRouteKey === undefined) return;
    dismissAllPopovers();
  }, [activeRouteKey, dismissAllPopovers]);

  // Global Escape dismissal for active popovers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissAllPopovers();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissAllPopovers]);

  // Lock background document scroll when any modal-tier overlay is active
  const modalLocked = useMemo(() => hasActiveModalOverlay(registry), [registry]);
  useEffect(() => {
    if (typeof document === 'undefined' || !modalLocked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [modalLocked]);

  const actionsValue = useMemo<OverlayActionsValue>(
    () => ({
      openOverlay,
      closeOverlay,
      closeTier,
      dismissAllPopovers,
    }),
    [openOverlay, closeOverlay, closeTier, dismissAllPopovers]
  );

  const value = useMemo<OverlayContextValue>(
    () => ({
      registry,
      openOverlay,
      closeOverlay,
      closeTier,
      dismissAllPopovers,
      isOverlayActive,
    }),
    [registry, openOverlay, closeOverlay, closeTier, dismissAllPopovers, isOverlayActive]
  );

  return (
    <OverlayActionsContext.Provider value={actionsValue}>
      <OverlayContext.Provider value={value}>
        <OverlayDismissListenerMapContext.Provider value={listenersRef.current}>
          {children}
        </OverlayDismissListenerMapContext.Provider>
      </OverlayContext.Provider>
    </OverlayActionsContext.Provider>
  );
};

const OverlayDismissListenerMapContext = createContext<Map<string, () => void> | null>(null);

function useOverlayRegistration(
  id: string,
  tier: OverlayTier,
  isOpen?: boolean,
  onForceClose?: () => void
) {
  const actions = useContext(OverlayActionsContext);
  const listeners = useContext(OverlayDismissListenerMapContext);
  const onForceCloseRef = useRef(onForceClose);
  onForceCloseRef.current = onForceClose;

  const hasForceClose = Boolean(onForceClose);
  useEffect(() => {
    if (!listeners || !hasForceClose) return;
    const invoke = () => {
      onForceCloseRef.current?.();
    };
    listeners.set(id, invoke);
    return () => {
      listeners.delete(id);
    };
  }, [id, listeners, hasForceClose]);

  useEffect(() => {
    if (!actions || isOpen === undefined) return;
    if (isOpen) {
      actions.openOverlay(id, tier);
    } else {
      actions.closeOverlay(id);
    }
    return () => {
      actions.closeOverlay(id);
    };
  }, [actions, id, tier, isOpen]);

  return actions;
}

/**
 * Registers a floating window/menu with the global OverlayCoordinator.
 * Handles mutual exclusion (opening menu B closes menu A; opening a modal closes active popovers).
 */
export function useOverlay(
  id: string,
  tier: OverlayTier,
  isOpen?: boolean,
  onForceClose?: () => void
) {
  const actions = useOverlayRegistration(id, tier, isOpen, onForceClose);
  const ctx = useContext(OverlayContext);

  const open = useCallback(() => {
    actions?.openOverlay(id, tier);
  }, [actions, id, tier]);

  const close = useCallback(() => {
    actions?.closeOverlay(id);
  }, [actions, id]);

  const dismissPopovers = useCallback(() => {
    actions?.dismissAllPopovers();
  }, [actions]);

  return {
    isActive: ctx ? ctx.isOverlayActive(id) : Boolean(isOpen),
    open,
    close,
    dismissPopovers,
  };
}

export function useDismissAllPopovers() {
  const actions = useContext(OverlayActionsContext);
  return actions?.dismissAllPopovers ?? NOOP;
}

interface OverlayPortalProps {
  children: React.ReactNode;
  tier?: LayerKey;
  overlayId?: string;
  overlayTier?: OverlayTier;
  onForceClose?: () => void;
  lockScroll?: boolean;
}

/**
 * Renders floating windows, dropdowns, drawers, and modals directly inside `#youtumax-overlay-root`
 * on `document.body`, escaping all parent stacking contexts (`backdrop-filter`, `transform`, `overflow-hidden`).
 */
export const OverlayPortal: React.FC<OverlayPortalProps> = ({
  children,
  tier = 'MODAL_DIALOG',
  overlayId,
  overlayTier,
  onForceClose,
  lockScroll = false,
}) => {
  const generatedIdRef = useRef(`overlay-${Math.random().toString(36).slice(2, 9)}`);
  const effectiveId = overlayId || generatedIdRef.current;
  const effectiveTier: OverlayTier =
    overlayTier ||
    (tier === 'DROPDOWN_POPOVER' ? 'popover' : tier === 'SIDE_DRAWER' ? 'drawer' : 'modal');

  useOverlayRegistration(effectiveId, effectiveTier, true, onForceClose);

  useEffect(() => {
    if (!lockScroll || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [lockScroll]);

  const root = getOrCreateOverlayRoot();
  if (!root) return <>{children}</>;

  return createPortal(
    <div
      data-overlay-layer={tier}
      style={{ position: 'relative', zIndex: LAYER_SCALE[tier] }}
    >
      {children}
    </div>,
    root
  );
};

interface AnchoredPopoverProps {
  isOpen: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  overlayId: string;
  children: React.ReactNode;
  preferredSide?: 'bottom' | 'top';
  preferredAlign?: 'start' | 'end';
  offset?: number;
  margin?: number;
  className?: string;
  style?: React.CSSProperties;
  role?: string;
  ariaLabel?: string;
  testId?: string;
  estimatedWidth?: number;
  estimatedHeight?: number;
}

/**
 * Portaled, viewport-clamped, auto-flipping dropdown/popover component.
 * Automatically closes on outside click, Escape key, or external overlay mutual exclusion.
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({
  isOpen,
  anchorRef,
  onClose,
  overlayId,
  children,
  preferredSide = 'bottom',
  preferredAlign = 'start',
  offset = 8,
  margin = 12,
  className = '',
  style,
  role = 'menu',
  ariaLabel,
  testId,
  estimatedWidth = 280,
  estimatedHeight = 320,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number } | null>(
    null
  );

  useOverlayRegistration(overlayId, 'popover', isOpen, onClose);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const anchorRect = anchor.getBoundingClientRect();
    const popEl = popoverRef.current;
    const popW = popEl?.offsetWidth || estimatedWidth;
    const popH = popEl?.scrollHeight || popEl?.offsetHeight || estimatedHeight;
    const next = computeAnchoredPopoverPosition({
      anchorRect,
      popoverWidth: popW,
      popoverHeight: popH,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      preferredSide,
      preferredAlign,
      offset,
      margin,
    });
    setCoords((prev) =>
      prev &&
      prev.top === next.top &&
      prev.left === next.left &&
      prev.maxHeight === next.maxHeight
        ? prev
        : {
            top: next.top,
            left: next.left,
            maxHeight: next.maxHeight,
          }
    );
  }, [anchorRef, estimatedHeight, estimatedWidth, margin, offset, preferredAlign, preferredSide]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setCoords((prev) => (prev === null ? prev : null));
      return;
    }
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, anchorRef]);

  if (!isOpen) return null;

  const root = getOrCreateOverlayRoot();
  const fallbackAnchor = anchorRef.current?.getBoundingClientRect();
  const fallbackPos = fallbackAnchor
    ? computeAnchoredPopoverPosition({
        anchorRect: fallbackAnchor,
        popoverWidth: estimatedWidth,
        popoverHeight: estimatedHeight,
        viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
        viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
        preferredSide,
        preferredAlign,
        offset,
        margin,
      })
    : { top: 64, left: 16, maxHeight: 420 };

  const activeCoords = coords ?? {
    top: fallbackPos.top,
    left: fallbackPos.left,
    maxHeight: fallbackPos.maxHeight,
  };

  const content = (
    <div
      ref={popoverRef}
      role={role}
      aria-label={ariaLabel}
      data-testid={testId}
      className={`overflow-y-auto overscroll-contain ${className}`}
      style={{
        position: 'fixed',
        top: activeCoords.top,
        left: activeCoords.left,
        maxHeight: `min(${activeCoords.maxHeight}px, calc(100dvh - 24px))`,
        zIndex: LAYER_SCALE.DROPDOWN_POPOVER,
        ...style,
      }}
    >
      {children}
    </div>
  );

  return root ? createPortal(content, root) : content;
};
