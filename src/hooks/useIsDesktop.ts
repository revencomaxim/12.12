import { useEffect, useState } from 'react';

export const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

/**
 * Pure helper that partitions an ordered list into two independent vertical masonry columns:
 * even indices (0, 2, 4, ...) go into `left`, odd indices (1, 3, 5, ...) go into `right`.
 */
export function splitIntoMasonryColumns<T>(items: readonly T[]): {
  left: T[];
  right: T[];
} {
  const left: T[] = [];
  const right: T[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (i % 2 === 0) {
      left.push(items[i]);
    } else {
      right.push(items[i]);
    }
  }
  return { left, right };
}

function getMatchesSafely(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

/**
 * SSR/hydration-safe media query hook that defaults cleanly on the server
 * and stays synchronized whenever the viewport crosses the `768px` breakpoint.
 */
export function useIsDesktop(query: string = DESKTOP_MEDIA_QUERY): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => getMatchesSafely(query));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    setIsDesktop(mql.matches);

    const onChange = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches);
    };

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }

    // Legacy Safari fallback
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return isDesktop;
}
