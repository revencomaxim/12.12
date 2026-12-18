export type StudioTab =
  | 'home'
  | 'brainstorm'
  | 'notes'
  | 'studio'
  | 'storyboard'
  | 'aiboard'
  | 'scenes'
  | 'carousels'
  | 'analyzer'
  | 'director'
  | 'sound'
  | 'library'
  | 'videoradar'
  | 'tracked'
  | 'schedule'
  | 'performance'
  | 'vault'
  | 'profile'
  | 'video-editor'
  | 'system-status';

export type StudioMobileScreen = 'overview' | 'editor';
export type StudioViewMode = 'editor' | 'pipeline';
export type LibrarySubTab = 'vault' | 'reels-feed' | 'hooks' | 'dm-inbox' | 'pipeline' | 'docs';
export const LIBRARY_SUB_TABS: readonly LibrarySubTab[] = [
  'vault',
  'reels-feed',
  'hooks',
  'dm-inbox',
  'pipeline',
  'docs',
] as const;

export function isLibrarySubTab(value: unknown): value is LibrarySubTab {
  return typeof value === 'string' && (LIBRARY_SUB_TABS as readonly string[]).includes(value);
}

export type CarouselWorkspaceMode = 'photo-designer' | 'script-planner';

export interface MobileNavLocation {
  tab: StudioTab;
  subView?: string;
  itemId?: string;
}

export const DEFAULT_ROOT_LOCATION: MobileNavLocation = {
  tab: 'aiboard',
};

/**
 * Normalizes removed legacy studio tabs (`scenes`, `director`) cleanly onto the Home AI Agent Board.
 */
export function normalizeStudioTab(tab: StudioTab | string | null | undefined): StudioTab {
  if (!tab || tab === 'scenes' || tab === 'director') {
    return 'aiboard';
  }
  return tab as StudioTab;
}

const TAB_LABELS: Record<StudioTab, string> = {
  home: 'Schedule & Focus',
  schedule: 'Schedule & Focus',
  brainstorm: 'Brainstorm',
  notes: 'Priority Notes',
  studio: 'Script Studio',
  storyboard: 'Storyboard',
  aiboard: 'AI Agent Board',
  scenes: 'AI Agent Board',
  carousels: 'Carousels',
  analyzer: 'Video Analyzer',
  director: 'AI Agent Board',
  sound: 'Sound Lab',
  library: 'Saved Vault & Hooks',
  videoradar: 'VideoRadar',
  tracked: 'Tracked Channels',
  performance: 'My Channel',
  vault: 'Saved Vault & Hooks',
  profile: 'Profile & Brand DNA',
  'video-editor': 'Video Editor',
  'system-status': 'System Status',
};

export function sameMobileLocation(
  a: MobileNavLocation | null | undefined,
  b: MobileNavLocation | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.tab === b.tab &&
    (a.subView || '') === (b.subView || '') &&
    (a.itemId || '') === (b.itemId || '')
  );
}

export function pushMobileNavLocation(
  stack: MobileNavLocation[],
  next: MobileNavLocation,
  maxEntries = 30
): MobileNavLocation[] {
  const normalizedNext: MobileNavLocation = {
    ...next,
    tab: normalizeStudioTab(next.tab),
  };
  const top = stack[stack.length - 1];
  if (sameMobileLocation(top, normalizedNext)) {
    return stack;
  }
  const appended = [...stack, normalizedNext];
  if (appended.length > maxEntries) {
    return appended.slice(appended.length - maxEntries);
  }
  return appended;
}

/**
 * Resolves where tapping the persistent mobile Back button goes from `current`.
 */
export function resolveMobileBackTarget(
  stack: MobileNavLocation[],
  current: MobileNavLocation
): {
  canGoBack: boolean;
  target: MobileNavLocation | null;
  nextStack: MobileNavLocation[];
} {
  const normalizedCurrent: MobileNavLocation = {
    ...current,
    tab: normalizeStudioTab(current.tab),
  };
  const trimmed = [...stack];
  while (trimmed.length > 0 && sameMobileLocation(trimmed[trimmed.length - 1], normalizedCurrent)) {
    trimmed.pop();
  }

  if (
    normalizedCurrent.tab === 'studio' &&
    (normalizedCurrent.subView === 'editor' || normalizedCurrent.subView === 'pipeline')
  ) {
    const overviewTarget: MobileNavLocation = { tab: 'studio', subView: 'overview' };
    const cleanStack = [...trimmed];
    while (
      cleanStack.length > 0 &&
      sameMobileLocation(cleanStack[cleanStack.length - 1], overviewTarget)
    ) {
      cleanStack.pop();
    }
    return {
      canGoBack: true,
      target: overviewTarget,
      nextStack: cleanStack,
    };
  }

  if (
    normalizedCurrent.tab === 'library' &&
    (normalizedCurrent.subView === 'docs' ||
      normalizedCurrent.subView === 'pipeline' ||
      normalizedCurrent.subView === 'hooks' ||
      normalizedCurrent.subView === 'dm-inbox')
  ) {
    if (trimmed.length > 0) {
      const prev = trimmed.pop()!;
      return {
        canGoBack: true,
        target: prev,
        nextStack: trimmed,
      };
    }
    return {
      canGoBack: true,
      target: { tab: 'library', subView: 'vault' },
      nextStack: [],
    };
  }

  if (normalizedCurrent.tab === 'carousels' && normalizedCurrent.subView === 'script-planner') {
    if (trimmed.length > 0) {
      const prev = trimmed.pop()!;
      return {
        canGoBack: true,
        target: prev,
        nextStack: trimmed,
      };
    }
    return {
      canGoBack: true,
      target: { tab: 'carousels', subView: 'photo-designer' },
      nextStack: [],
    };
  }

  if (trimmed.length > 0) {
    const prev = trimmed.pop()!;
    return {
      canGoBack: true,
      target: prev,
      nextStack: trimmed,
    };
  }

  if (normalizedCurrent.tab !== 'aiboard') {
    return {
      canGoBack: true,
      target: { tab: 'aiboard' },
      nextStack: [],
    };
  }

  return {
    canGoBack: false,
    target: null,
    nextStack: [],
  };
}

export function formatMobileLocationTitle(location: MobileNavLocation): string {
  const tab = normalizeStudioTab(location.tab);
  if (tab === 'studio') {
    if (location.subView === 'editor') return 'Writing Script';
    if (location.subView === 'pipeline') return 'Studio Pipeline';
    return 'Studio Overview';
  }
  if (tab === 'carousels') {
    if (location.subView === 'script-planner') return 'Carousel Planner';
    return 'Photo Designer';
  }
  if (tab === 'library') {
    if (location.subView === 'docs') return 'Google Docs';
    if (location.subView === 'pipeline') return 'Pipeline Board';
    if (location.subView === 'hooks') return 'Hook Bank (210+)';
    if (location.subView === 'dm-inbox') return 'DM Inbox';
    return 'Reference Vault';
  }
  return TAB_LABELS[tab] || 'Studio';
}

export function getMobileBackButtonLabel(
  stack: MobileNavLocation[],
  current: MobileNavLocation
): string | null {
  const { canGoBack, target } = resolveMobileBackTarget(stack, current);
  if (!canGoBack || !target) return null;

  const normalizedCurrentTab = normalizeStudioTab(current.tab);
  if (
    normalizedCurrentTab === 'studio' &&
    (current.subView === 'editor' || current.subView === 'pipeline')
  ) {
    return 'Back to Studio';
  }
  if (target.tab === 'studio' && target.subView === 'overview') {
    return 'Back to Studio';
  }
  if (target.tab === 'aiboard') {
    return 'Back to AI Agent Board';
  }
  if (target.tab === 'home') {
    return 'Back to Schedule';
  }
  return `Back to ${formatMobileLocationTitle(target)}`;
}
