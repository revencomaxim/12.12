import { useEffect, useState } from 'react';

export interface VisualViewportState {
  /** Live visual viewport height in px (shrinks cleanly when iOS software keyboard opens). */
  height: number | null;
  /** Live visual viewport top offset in px (accounts for iOS Safari keyboard pan/scroll). */
  offsetTop: number;
  /** Estimated software keyboard inset in px (0 when closed). */
  keyboardInset: number;
  /** True when the iOS/mobile software keyboard is likely open. */
  isKeyboardOpen: boolean;
}

const DEFAULT_STATE: VisualViewportState = {
  height: null,
  offsetTop: 0,
  keyboardInset: 0,
  isKeyboardOpen: false,
};

function readVisualViewport(): VisualViewportState {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  const vv = window.visualViewport;
  if (!vv) {
    return {
      height: window.innerHeight,
      offsetTop: 0,
      keyboardInset: 0,
      isKeyboardOpen: false,
    };
  }

  const layoutHeight = window.innerHeight || vv.height;
  const height = Math.round(vv.height);
  const offsetTop = Math.max(0, Math.round(vv.offsetTop));
  const rawInset = Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop));
  // Ignore tiny toolbar fluctuations (< 110px) so bottom bars don't jitter on Safari address-bar collapse
  const isKeyboardOpen = rawInset >= 110;
  return {
    height,
    offsetTop: isKeyboardOpen ? offsetTop : 0,
    keyboardInset: isKeyboardOpen ? rawInset : 0,
    isKeyboardOpen,
  };
}

/**
 * Tracks `window.visualViewport` height & offsetTop for iOS Safari keyboard-safe sheets
 * and composers. Automatically resets `offsetTop` and `keyboardInset` back to 0 when the
 * keyboard dismisses so iOS 26 never leaves fixed drawers drifted out of place.
 */
export function useVisualViewport(enabled = true): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>(() =>
    enabled ? readVisualViewport() : DEFAULT_STATE
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setState(DEFAULT_STATE);
      return;
    }

    let rafId = 0;
    const sync = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const next = readVisualViewport();
        setState((prev) =>
          prev.height === next.height &&
          prev.offsetTop === next.offsetTop &&
          prev.keyboardInset === next.keyboardInset &&
          prev.isKeyboardOpen === next.isKeyboardOpen
            ? prev
            : next
        );
      });
    };

    const handleFocusOut = () => {
      // Allow iOS Safari ~120ms to finish dismissing keyboard before resetting drift
      window.setTimeout(sync, 120);
    };

    sync();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, [enabled]);

  return state;
}
