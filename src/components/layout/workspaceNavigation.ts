import type { LibrarySubTab, StudioTab } from '../../utils/mobileNavUtils';

export type WorkspaceSection =
  | 'discover'
  | 'vault'
  | 'studio'
  | 'content-studio'
  | 'pipeline'
  | 'dna';

export type DiscoverSubTab = 'videoradar' | 'sounds' | 'tracked';
export type VaultSubTab = 'saved-reels' | 'blueprints' | 'saved-sounds' | 'quick-notes';
export type StudioSubTab = 'ai-agent' | 'scripts' | 'carousels';
export type ContentStudioNavSubTab = 'studio';
export type PipelineSubTab = 'board';
export type DnaSubTab = 'profile' | 'usage' | 'system-status';

export type WorkspaceSubTab =
  | DiscoverSubTab
  | VaultSubTab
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
  studio: StudioSubTab;
  'content-studio': ContentStudioNavSubTab;
  pipeline: PipelineSubTab;
  dna: DnaSubTab;
}

export const DEFAULT_SUB_TABS: WorkspaceSubTabMap = {
  discover: 'videoradar',
  vault: 'saved-reels',
  studio: 'ai-agent',
  'content-studio': 'studio',
  pipeline: 'board',
  dna: 'profile',
};

export const SECTION_SUB_TABS: {
  discover: SubTabDescriptor<DiscoverSubTab>[];
  vault: SubTabDescriptor<VaultSubTab>[];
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
  studio: [
    { id: 'ai-agent', label: 'AI Agent' },
    { id: 'scripts', label: 'Script Studio' },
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
  studio: { step: '03', label: 'Studio', mobileLabel: 'Studio' },
  'content-studio': { label: 'Content Studio', mobileLabel: 'Studio' },
  pipeline: { step: '04', label: 'Pipeline', mobileLabel: 'Pipeline' },
  dna: { label: 'Creator DNA', mobileLabel: 'DNA' },
};

const VALID_SECTIONS: readonly WorkspaceSection[] = [
  'discover',
  'vault',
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

    if (rawSection === 'calendar') {
      return {
        section: 'pipeline',
        subTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'timeline',
      };
    }

    if (!isWorkspaceSection(rawSection)) return fallback;

    const subTabs: WorkspaceSubTabMap = { ...DEFAULT_SUB_TABS };
    if (isValidSubTabForSection(rawSection, rawTab)) {
      (subTabs as Record<WorkspaceSection, WorkspaceSubTab>)[rawSection] = rawTab;
    }

    const discoverTrackedMode =
      rawSection === 'discover' && subTabs.discover === 'tracked' && rawMode === 'my-channel'
        ? ('my-channel' as const)
        : undefined;
    const pipelineMode =
      rawSection === 'pipeline' && rawMode === 'timeline'
        ? ('timeline' as const)
        : undefined;

    return {
      section: rawSection,
      subTabs,
      ...(discoverTrackedMode ? { discoverTrackedMode } : {}),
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
    } else if (section === 'pipeline' || section === 'content-studio') {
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
  if (section === 'studio') {
    if (subTab === 'scripts') return 'studio';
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
