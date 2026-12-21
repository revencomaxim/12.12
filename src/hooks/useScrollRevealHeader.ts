import { useCallback, useEffect, useRef, type RefObject } from 'react';
import {
  evaluateScrollRevealStep,
  hasFocusedHeaderControl,
  isEligibleVerticalScroller,
} from '../utils/scrollRevealUtils';

export interface UseScrollRevealHeaderOptions {
  /** Primary workspace scroll container (`[data-workspace-scroll-container="true"]`) */
  scrollContainerRef: RefObject<HTMLElement | null>;
  /** Upper header wrapper element mutated directly via `data-header-hidden` (zero React re-renders) */
  headerRef: RefObject<HTMLElement | null>;
  /** Optional content stage wrapper mutated via `data-header-hidden` for full-viewport layouts */
  contentWrapperRef?: RefObject<HTMLElement | null>;
  /** Any route/section/sub-tab key whose change immediately resets the header to visible */
  resetKey: string;
  /** When true, keeps header in normal flow (always visible, never scroll-reveal overlays content) */
  disabled?: boolean;
}

export interface UseScrollRevealHeaderResult {
  /** Resets direction tracking and reveals the header immediately (e.g. after programmatic scroll) */
  resetHeaderVisibility: (suppressMs?: number) => void;
}

/**
 * Zero-re-render global scroll-down-hide / scroll-up-reveal hook for the workspace
 * upper header & sub-tab bar.
 *
 * Directly toggles `data-header-hidden="true" | "false"` on `headerRef.current`
 * (and optional `contentWrapperRef.current`) inside a single rAF-throttled passive
 * scroll handler so scrolling NEVER triggers React re-renders across the workspace tree.
 */
export function useScrollRevealHeader({
  scrollContainerRef,
  headerRef,
  contentWrapperRef,
  resetKey,
  disabled = false,
}: UseScrollRevealHeaderOptions): UseScrollRevealHeaderResult {
  const isHiddenRef = useRef(false);
  const lastScrollTopByElRef = useRef<WeakMap<HTMLElement, number>>(new WeakMap());
  const activeScrollerRef = useRef<HTMLElement | null>(null);
  const accumulatedDeltaRef = useRef(0);
  const suppressUntilMsRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const pendingTargetRef = useRef<HTMLElement | null>(null);

  const applyHeaderHiddenDom = useCallback(
    (hidden: boolean) => {
      const value = hidden ? 'true' : 'false';
      const headerEl = headerRef.current;
      if (headerEl && headerEl.getAttribute('data-header-hidden') !== value) {
        headerEl.setAttribute('data-header-hidden', value);
      }
      const wrapperEl = contentWrapperRef?.current;
      if (wrapperEl && wrapperEl.getAttribute('data-header-hidden') !== value) {
        wrapperEl.setAttribute('data-header-hidden', value);
      }
    },
    [headerRef, contentWrapperRef]
  );

  const resetHeaderVisibility = useCallback(
    (suppressMs = 140) => {
      isHiddenRef.current = false;
      applyHeaderHiddenDom(false);
      lastScrollTopByElRef.current = new WeakMap();
      activeScrollerRef.current = null;
      accumulatedDeltaRef.current = 0;
      pendingTargetRef.current = null;
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      suppressUntilMsRef.current = now + Math.max(0, suppressMs);
    },
    [applyHeaderHiddenDom]
  );

  // Immediately reset to visible whenever switching workspace sections or sub-tabs or toggling disabled
  useEffect(() => {
    resetHeaderVisibility(160);
  }, [resetKey, disabled, resetHeaderVisibility]);

  // Keep header visible whenever a control inside the header receives focus
  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl) return;

    const handleFocusIn = () => {
      if (hasFocusedHeaderControl(headerEl)) {
        isHiddenRef.current = false;
        applyHeaderHiddenDom(false);
        accumulatedDeltaRef.current = 0;
      }
    };

    headerEl.addEventListener('focusin', handleFocusIn);
    return () => headerEl.removeEventListener('focusin', handleFocusIn);
  }, [headerRef, applyHeaderHiddenDom]);

  // Capture-phase rAF-throttled passive scroll listener across the primary scroller + nested vertical panels
  useEffect(() => {
    if (disabled) {
      isHiddenRef.current = false;
      applyHeaderHiddenDom(false);
      return;
    }
    const containerEl = scrollContainerRef.current;
    if (!containerEl) return;

    lastScrollTopByElRef.current.set(containerEl, Math.max(0, containerEl.scrollTop));
    activeScrollerRef.current = containerEl;

    const processScrollTarget = (target: HTMLElement) => {
      const primary = scrollContainerRef.current;
      if (!primary) return;
      const headerEl = headerRef.current;

      if (!isEligibleVerticalScroller(target, primary, headerEl)) {
        return;
      }

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const currentScrollTop = target.scrollTop;

      if (
        now < suppressUntilMsRef.current ||
        primary.getAttribute('data-snap-assisting') === 'true'
      ) {
        lastScrollTopByElRef.current.set(target, Math.max(0, currentScrollTop));
        activeScrollerRef.current = target;
        accumulatedDeltaRef.current = 0;
        return;
      }

      // When switching from one vertical scroll panel to another, initialize baseline cleanly
      if (activeScrollerRef.current !== target) {
        activeScrollerRef.current = target;
        accumulatedDeltaRef.current = 0;
      }

      let prevTracked = lastScrollTopByElRef.current.get(target);
      if (prevTracked === undefined) {
        if (target === primary && currentScrollTop > 64 && !isHiddenRef.current) {
          prevTracked = 0;
        } else {
          lastScrollTopByElRef.current.set(target, Math.max(0, currentScrollTop));
          if (currentScrollTop <= 24 && isHiddenRef.current) {
            isHiddenRef.current = false;
            applyHeaderHiddenDom(false);
          }
          return;
        }
      }

      const next = evaluateScrollRevealStep({
        scrollTop: currentScrollTop,
        clientHeight: target.clientHeight,
        scrollHeight: target.scrollHeight,
        prevScrollTop: prevTracked,
        accumulatedDelta: accumulatedDeltaRef.current,
        isHidden: isHiddenRef.current,
        headerHasFocusedControl: hasFocusedHeaderControl(headerEl),
      });

      lastScrollTopByElRef.current.set(target, next.prevScrollTop);
      accumulatedDeltaRef.current = next.accumulatedDelta;

      if (next.isHidden !== isHiddenRef.current) {
        isHiddenRef.current = next.isHidden;
        applyHeaderHiddenDom(next.isHidden);
      }
    };

    const onCaptureScroll = (event: Event) => {
      const rawTarget = event.target;
      if (!(rawTarget instanceof HTMLElement)) return;
      pendingTargetRef.current = rawTarget;

      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = null;
        const target = pendingTargetRef.current;
        pendingTargetRef.current = null;
        if (target) {
          processScrollTarget(target);
        }
      });
    };

    containerEl.addEventListener('scroll', onCaptureScroll, {
      capture: true,
      passive: true,
    });

    return () => {
      containerEl.removeEventListener('scroll', onCaptureScroll, { capture: true });
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [scrollContainerRef, headerRef, applyHeaderHiddenDom, disabled]);

  return {
    resetHeaderVisibility,
  };
}
