import type { LibrarySubTab, StudioTab } from '../../utils/mobileNavUtils';

export type WorkspaceSection =
  | 'discover'
  | 'vault'
  | 'dm-inbox'
  | 'video-analyzer'
  | 'studio'
  | 'content-studio'
  | 'pipeline'
  | 'dna';

export type DiscoverSubTab = 'videoradar' | 'sounds' | 'tracked';
export type VaultSubTab = 'saved-reels' | 'blueprints' | 'saved-sounds' | 'quick-notes';
export type DmInboxSubTab = 'inbox';
export type VideoAnalyzerSubTab = 'analyzer';
export type StudioSubTab = 'ai-agent' | 'scripts' | 'visual-studio' | 'carousels';
export type ContentStudioNavSubTab = 'studio';
export type PipelineSubTab = 'board';
export type DnaSubTab = 'profile' | 'usage' | 'system-status';

export type WorkspaceSubTab =
  | DiscoverSubTab
  | VaultSubTab
  | DmInboxSubTab
  | VideoAnalyzerSubTab
  | StudioSubTab
  | ContentStudioNavSubTab
  | PipelineSubTab
  | DnaSubTab;

export interface SubTabDescriptor<T extends string = WorkspaceSubTab> {
  id: T;
  label: string;
}

export interface WorkspaceSubTabMap {
  discover: DiscoverSubTab;
  vault: VaultSubTab;
  'dm-inbox': DmInboxSubTab;
  'video-analyzer': VideoAnalyzerSubTab;
  studio: StudioSubTab;
  'content-studio': ContentStudioNavSubTab;
  pipeline: PipelineSubTab;
  dna: DnaSubTab;
}

export const DEFAULT_SUB_TABS: WorkspaceSubTabMap = {
  discover: 'videoradar',
  vault: 'saved-reels',
  'dm-inbox': 'inbox',
  'video-analyzer': 'analyzer',
  studio: 'scripts',
  'content-studio': 'studio',
  pipeline: 'board',
  dna: 'profile',
};

export const SECTION_SUB_TABS: {
  discover: SubTabDescriptor<DiscoverSubTab>[];
  vault: SubTabDescriptor<VaultSubTab>[];
  'dm-inbox': SubTabDescriptor<DmInboxSubTab>[];
  'video-analyzer': SubTabDescriptor<VideoAnalyzerSubTab>[];
  studio: SubTabDescriptor<StudioSubTab>[];
  'content-studio': SubTabDescriptor<ContentStudioNavSubTab>[];
  pipeline: SubTabDescriptor<PipelineSubTab>[];
  dna: SubTabDescriptor<DnaSubTab>[];
} = {
  discover: [
    { id: 'videoradar', label: 'VideoRadar' },
    { id: 'sounds', label: 'Sounds Library' },
    { id: 'tracked', label: 'Tracked Channels' },
  ],
  vault: [
    { id: 'saved-reels', label: 'Saved Reels' },
    { id: 'blueprints', label: 'Blueprints' },
    { id: 'saved-sounds', label: 'Saved Sounds' },
    { id: 'quick-notes', label: 'Quick Notes' },
  ],
  'dm-inbox': [],
  'video-analyzer': [],
  studio: [
    { id: 'scripts', label: 'Script Studio' },
    { id: 'ai-agent', label: 'Strategy Board' },
    { id: 'visual-studio', label: 'Visual Studio' },
    { id: 'carousels', label: 'Carousels' },
  ],
  'content-studio': [],
  pipeline: [],
  dna: [
    { id: 'profile', label: 'Creator DNA' },
    { id: 'usage', label: 'Plan & Usage' },
    { id: 'system-status', label: 'System Status' },
  ],
};

export const SECTION_TITLES: Record<WorkspaceSection, { step?: string; label: string; mobileLabel: string }> = {
  discover: { step: '01', label: 'Discover', mobileLabel: 'Discover' },
  vault: { step: '02', label: 'Vault', mobileLabel: 'Vault' },
  'dm-inbox': { label: 'DM Inbox', mobileLabel: 'DM Inbox' },
  'video-analyzer': { label: 'Video Analyzer', mobileLabel: 'Analyzer' },
  studio: { step: '03', label: 'Studio', mobileLabel: 'Studio' },
  'content-studio': { label: 'Repurpose', mobileLabel: 'Studio' },
  pipeline: { step: '04', label: 'Pipeline', mobileLabel: 'Pipeline' },
  dna: { label: 'Creator DNA', mobileLabel: 'DNA' },
};

export interface DesktopSubTabContext {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  isAdmin?: boolean;
}

/**
 * Returns the desktop-only (>= 768px) top floating glass sub-tab pills.
 * Enforces clean, de-mixed desktop architecture:
 * - Discover: VideoRadar | Sounds Library ONLY (My Channel Pulse hides pill)
 * - Vault: Saved Reels | Blueprints | Saved Sounds ONLY (Notes hides pill)
 * - Studio: AI Agent | Script Studio ONLY (Brainstorm, Carousels, Storyboard hide pill)
 * - Repurpose / Pipeline / Calendar: standalone (no sub-tab pill)
 * - Creator DNA: Profile & Brand DNA | Plan & Usage (+ System Status ONLY when isAdmin === true)
 */
export function getDesktopSubTabsForView({
  activeSection,
  activeSubTabs,
  discoverTrackedMode = 'creators',
  studioScriptsMode = 'scripts',
  isAdmin = false,
}: DesktopSubTabContext): SubTabDescriptor[] {
  if (activeSection === 'discover') {
    if (activeSubTabs.discover === 'tracked' && discoverTrackedMode === 'my-channel') {
      return [];
    }
    return SECTION_SUB_TABS.discover.filter((tab) => tab.id !== 'tracked');
  }

  if (activeSection === 'vault') {
    if (activeSubTabs.vault === 'quick-notes') {
      return [];
    }
    return SECTION_SUB_TABS.vault.filter((tab) => tab.id !== 'quick-notes');
  }

  if (activeSection === 'studio') {
    if (activeSubTabs.studio === 'carousels') {
      return [];
    }
    if (
      activeSubTabs.studio === 'scripts' &&
      (studioScriptsMode === 'brainstorm' || studioScriptsMode === 'storyboard')
    ) {
      return [];
    }
    return SECTION_SUB_TABS.studio.filter((tab) => tab.id !== 'carousels');
  }

  if (activeSection === 'dna') {
    const base: SubTabDescriptor<DnaSubTab>[] = [
      { id: 'profile', label: 'Profile & Brand DNA' },
      { id: 'usage', label: 'Plan & Usage' },
    ];
    if (isAdmin) {
      base.push({ id: 'system-status', label: 'System Status' });
    }
    return base;
  }

  return [];
}

/**
 * Returns mobile (< 768px) sub-tabs strictly preserving all existing mobile layouts
 * while still honoring admin-only visibility for System Status inside Creator DNA.
 */
export function getMobileSubTabsForSection(
  section: WorkspaceSection,
  isAdmin = false
): SubTabDescriptor[] {
  if (section === 'dna' && !isAdmin) {
    return SECTION_SUB_TABS.dna.filter((tab) => tab.id !== 'system-status');
  }
  return SECTION_SUB_TABS[section];
}

/**
 * Resolves the clean standalone section pill label on desktop (>= 768px)
 * whenever the active dock destination has no top sub-tab pill.
 */
export function getDesktopStandaloneSectionLabel({
  activeSection,
  activeSubTabs,
  discoverTrackedMode = 'creators',
  studioScriptsMode = 'scripts',
  pipelineMode = 'shoot-board',
}: DesktopSubTabContext): { step?: string; label: string } {
  if (activeSection === 'discover' && activeSubTabs.discover === 'tracked' && discoverTrackedMode === 'my-channel') {
    return { label: 'My Channel Pulse' };
  }
  if (activeSection === 'vault' && activeSubTabs.vault === 'quick-notes') {
    return { label: 'Notes' };
  }
  if (activeSection === 'studio' && activeSubTabs.studio === 'carousels') {
    return { label: 'Carousels' };
  }
  if (activeSection === 'studio' && activeSubTabs.studio === 'scripts') {
    if (studioScriptsMode === 'brainstorm') return { label: 'Brainstorm' };
    if (studioScriptsMode === 'storyboard') return { label: 'Storyboard' };
  }
  if (activeSection === 'dm-inbox') {
    return { label: 'DM Inbox' };
  }
  if (activeSection === 'video-analyzer') {
    return { label: 'Video Analyzer' };
  }
  if (activeSection === 'content-studio') {
    return { label: 'Repurpose' };
  }
  if (activeSection === 'pipeline') {
    return pipelineMode === 'timeline'
      ? { label: 'Timeline & Calendar' }
      : { step: SECTION_TITLES.pipeline.step, label: SECTION_TITLES.pipeline.label };
  }
  return {
    step: SECTION_TITLES[activeSection].step,
    label: SECTION_TITLES[activeSection].label,
  };
}

const VALID_SECTIONS: readonly WorkspaceSection[] = [
  'discover',
  'vault',
  'dm-inbox',
  'video-analyzer',
  'studio',
  'content-studio',
  'pipeline',
  'dna',
];

export function isWorkspaceSection(val: string | null | undefined): val is WorkspaceSection {
  return typeof val === 'string' && (VALID_SECTIONS as readonly string[]).includes(val);
}

export function isValidSubTabForSection(
  section: WorkspaceSection,
  tab: string | null | undefined
): tab is WorkspaceSubTab {
  if (!tab) return false;
  if (section === 'pipeline') return tab === 'board';
  if (section === 'content-studio') return tab === 'studio';
  if (section === 'dm-inbox') return tab === 'inbox';
  if (section === 'video-analyzer') return tab === 'analyzer';
  return SECTION_SUB_TABS[section].some((item) => item.id === tab);
}

/**
 * Returns true if the URL currently carries landing-page preview or OAuth/callback
 * parameters that MUST NOT be overwritten by workspace URL sync.
 */
export function hasBlockedUrlSyncParams(href: string): boolean {
  try {
    const url = new URL(href);
    if (url.pathname === '/landing') return true;
    const params = url.searchParams;
    if (params.get('landing') === '1') return true;
    if (params.has('ytm_google_auth')) return true;
    if (params.has('code') || params.has('state') || params.has('oauth_verifier')) return true;
    if (params.get('auth') === '1') return true;
    return false;
  } catch {
    return true;
  }
}

export function parseWorkspaceLocationFromUrl(href: string): {
  section: WorkspaceSection;
  subTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
} {
  const fallback = {
    section: 'discover' as WorkspaceSection,
    subTabs: { ...DEFAULT_SUB_TABS },
  };
  if (hasBlockedUrlSyncParams(href)) return fallback;

  try {
    const url = new URL(href);
    const rawSection = url.searchParams.get('section')?.trim().toLowerCase();
    const rawTab = url.searchParams.get('tab')?.trim().toLowerCase();
    const rawMode = url.searchParams.get('mode')?.trim().toLowerCase();

    if (rawSection === 'pulse') {
      return {
        section: 'discover',
        subTabs: { ...DEFAULT_SUB_TABS, discover: 'tracked' },
        discoverTrackedMode: 'my-channel',
      };
    }

    if (rawSection === 'brainstorm') {
      return {
        section: 'studio',
        subTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
        studioScriptsMode: 'brainstorm',
      };
    }

    if (rawSection === 'carousels') {
      return {
        section: 'studio',
        subTabs: { ...DEFAULT_SUB_TABS, studio: 'carousels' },
      };
    }

    if (rawSection === 'storyboard') {
      return {
        section: 'studio',
        subTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
        studioScriptsMode: 'storyboard',
      };
    }

    if (rawSection === 'notes') {
      return {
        section: 'vault',
        subTabs: { ...DEFAULT_SUB_TABS, vault: 'quick-notes' },
      };
    }

    if (rawSection === 'repurpose') {
      return {
        section: 'content-studio',
        subTabs: { ...DEFAULT_SUB_TABS },
      };
    }

    if (rawSection === 'calendar') {
      return {
        section: 'pipeline',
        subTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'timeline',
      };
    }

    if (!isWorkspaceSection(rawSection)) {
      if (rawTab === 'status' || rawTab === 'system-status') {
        return {
          section: 'dna',
          subTabs: { ...DEFAULT_SUB_TABS, dna: 'system-status' },
        };
      }
      return fallback;
    }

    const subTabs: WorkspaceSubTabMap = { ...DEFAULT_SUB_TABS };
    const normalizedTab = rawSection === 'dna' && rawTab === 'status' ? 'system-status' : rawTab;
    if (isValidSubTabForSection(rawSection, normalizedTab)) {
      (subTabs as Record<WorkspaceSection, WorkspaceSubTab>)[rawSection] = normalizedTab;
    }

    const discoverTrackedMode =
      rawSection === 'discover' && subTabs.discover === 'tracked' && rawMode === 'my-channel'
        ? ('my-channel' as const)
        : undefined;
    const studioScriptsMode =
      rawSection === 'studio' &&
      subTabs.studio === 'scripts' &&
      (rawMode === 'brainstorm' || rawMode === 'storyboard')
        ? (rawMode as 'brainstorm' | 'storyboard')
        : undefined;
    const pipelineMode =
      rawSection === 'pipeline' && rawMode === 'timeline'
        ? ('timeline' as const)
        : undefined;

    return {
      section: rawSection,
      subTabs,
      ...(discoverTrackedMode ? { discoverTrackedMode } : {}),
      ...(studioScriptsMode ? { studioScriptsMode } : {}),
      ...(pipelineMode ? { pipelineMode } : {}),
    };
  } catch {
    return fallback;
  }
}

export function syncWorkspaceUrl(
  section: WorkspaceSection,
  tab: WorkspaceSubTab,
  options?: {
    discoverTrackedMode?: 'creators' | 'my-channel';
    studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
    pipelineMode?: 'shoot-board' | 'timeline';
  }
): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  if (hasBlockedUrlSyncParams(window.location.href)) return;

  try {
    const url = new URL(window.location.href);
    const currentSection = url.searchParams.get('section');
    const currentTab = url.searchParams.get('tab');

    if (section === 'discover' && tab === 'tracked' && options?.discoverTrackedMode === 'my-channel') {
      if (currentSection === 'pulse' && !currentTab) return;
      url.searchParams.set('section', 'pulse');
      url.searchParams.delete('tab');
    } else if (section === 'vault' && tab === 'quick-notes') {
      if (currentSection === 'notes' && !currentTab) return;
      url.searchParams.set('section', 'notes');
      url.searchParams.delete('tab');
    } else if (section === 'studio' && tab === 'carousels') {
      if (currentSection === 'carousels' && !currentTab) return;
      url.searchParams.set('section', 'carousels');
      url.searchParams.delete('tab');
    } else if (section === 'studio' && tab === 'scripts' && options?.studioScriptsMode === 'brainstorm') {
      if (currentSection === 'brainstorm' && !currentTab) return;
      url.searchParams.set('section', 'brainstorm');
      url.searchParams.delete('tab');
    } else if (section === 'studio' && tab === 'scripts' && options?.studioScriptsMode === 'storyboard') {
      if (currentSection === 'storyboard' && !currentTab) return;
      url.searchParams.set('section', 'storyboard');
      url.searchParams.delete('tab');
    } else if (section === 'pipeline' && options?.pipelineMode === 'timeline') {
      if (currentSection === 'calendar' && !currentTab) return;
      url.searchParams.set('section', 'calendar');
      url.searchParams.delete('tab');
    } else if (section === 'content-studio') {
      if (currentSection === 'repurpose' && !currentTab) return;
      url.searchParams.set('section', 'repurpose');
      url.searchParams.delete('tab');
    } else if (
      section === 'pipeline' ||
      section === 'dm-inbox' ||
      section === 'video-analyzer'
    ) {
      if (currentSection === section && !currentTab) return;
      url.searchParams.set('section', section);
      url.searchParams.delete('tab');
    } else {
      if (currentSection === section && currentTab === tab) return;
      url.searchParams.set('section', section);
      url.searchParams.set('tab', tab);
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore history API errors in sandboxed iframes
  }
}

export interface LegacyTabRouteResolution {
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sound-lab';
  vaultBlueprintsMode?: 'blueprints' | 'hooks' | 'analyzer' | 'dm-inbox' | 'docs';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
}

/**
 * Maps any existing StudioTab (+ optional LibrarySubTab) into the unified 4-step
 * workspace structure so zero legacy navigation calls or AI Agent actions break.
 */
export function mapLegacyTabToWorkspace(
  tab: StudioTab,
  librarySubTab?: LibrarySubTab | string
): LegacyTabRouteResolution {
  switch (tab) {
    case 'videoradar':
      return { section: 'discover', subTab: 'videoradar' };
    case 'sound':
      return { section: 'discover', subTab: 'sounds', discoverSoundsMode: 'sound-lab' };
    case 'tracked':
      return { section: 'discover', subTab: 'tracked', discoverTrackedMode: 'creators' };
    case 'performance':
      return { section: 'discover', subTab: 'tracked', discoverTrackedMode: 'my-channel' };
    case 'vault':
      return { section: 'vault', subTab: 'saved-reels' };
    case 'library': {
      if (librarySubTab === 'reels-feed') {
        return { section: 'vault', subTab: 'saved-reels' };
      }
      if (librarySubTab === 'hooks') {
        return { section: 'vault', subTab: 'blueprints', vaultBlueprintsMode: 'hooks' };
      }
      if (librarySubTab === 'dm-inbox') {
        return { section: 'vault', subTab: 'blueprints', vaultBlueprintsMode: 'dm-inbox' };
      }
      if (librarySubTab === 'docs') {
        return { section: 'vault', subTab: 'blueprints', vaultBlueprintsMode: 'docs' };
      }
      if (librarySubTab === 'pipeline') {
        return { section: 'pipeline', subTab: 'board', pipelineMode: 'shoot-board' };
      }
      return { section: 'vault', subTab: 'blueprints', vaultBlueprintsMode: 'blueprints' };
    }
    case 'analyzer':
      return { section: 'vault', subTab: 'blueprints', vaultBlueprintsMode: 'analyzer' };
    case 'notes':
      return { section: 'vault', subTab: 'quick-notes' };
    case 'aiboard':
    case 'scenes':
    case 'director':
      return { section: 'studio', subTab: 'ai-agent' };
    case 'studio':
      return { section: 'studio', subTab: 'scripts', studioScriptsMode: 'scripts' };
    case 'brainstorm':
      return { section: 'studio', subTab: 'scripts', studioScriptsMode: 'brainstorm' };
    case 'storyboard':
      return { section: 'studio', subTab: 'scripts', studioScriptsMode: 'storyboard' };
    case 'carousels':
      return { section: 'studio', subTab: 'carousels' };
    case 'schedule':
    case 'home':
      return { section: 'pipeline', subTab: 'board', pipelineMode: 'timeline' };
    case 'profile':
      return { section: 'dna', subTab: 'profile' };
    case 'system-status':
      return { section: 'dna', subTab: 'system-status' };
    default:
      return { section: 'discover', subTab: 'videoradar' };
  }
}

export function mapWorkspaceToLegacyTab(
  section: WorkspaceSection,
  subTab: WorkspaceSubTab
): StudioTab {
  if (section === 'discover') {
    if (subTab === 'sounds') return 'sound';
    if (subTab === 'tracked') return 'tracked';
    return 'videoradar';
  }
  if (section === 'vault') {
    if (subTab === 'quick-notes') return 'notes';
    if (subTab === 'blueprints') return 'library';
    return 'vault';
  }
  if (section === 'dm-inbox') {
    return 'library';
  }
  if (section === 'video-analyzer') {
    return 'analyzer';
  }
  if (section === 'studio') {
    if (subTab === 'scripts') return 'studio';
    if (subTab === 'visual-studio') return 'studio';
    if (subTab === 'carousels') return 'carousels';
    return 'aiboard';
  }
  if (section === 'content-studio') {
    return 'aiboard';
  }
  if (section === 'pipeline') {
    return 'schedule';
  }
  if (section === 'dna') {
    if (subTab === 'system-status') return 'system-status';
    return 'profile';
  }
  return 'videoradar';
}
