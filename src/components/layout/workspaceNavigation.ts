import type { LibrarySubTab, StudioTab } from '../../utils/mobileNavUtils';
import type { AgentNavigateTargetView } from '../../utils/ecosystemBus';

export type ActiveTab = StudioTab;

export type WorkspaceSection =
  | 'discover'
  | 'vault'
  | 'dm-inbox'
  | 'video-analyzer'
  | 'studio'
  | 'video-editor'
  | 'content-studio'
  | 'pipeline'
  | 'dna';

export type DiscoverSubTab = 'videoradar' | 'tracked' | 'saved' | 'sounds';
export type VaultSubTab = 'projects' | 'blueprints' | 'saved-sounds' | 'quick-notes' | 'saved-reels';
export type DmInboxSubTab = 'inbox';
export type VideoAnalyzerSubTab = 'analyzer';
export type StudioSubTab = 'ai-agent' | 'scripts' | 'visual-studio' | 'carousels';
export type VideoEditorSubTab = 'editor';
export type ContentStudioNavSubTab = 'studio';
export type PipelineSubTab = 'board';
export type DnaSubTab = 'profile' | 'usage' | 'system-status';

export type WorkspaceSubTab =
  | DiscoverSubTab
  | VaultSubTab
  | DmInboxSubTab
  | VideoAnalyzerSubTab
  | StudioSubTab
  | VideoEditorSubTab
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
  'video-editor': VideoEditorSubTab;
  'content-studio': ContentStudioNavSubTab;
  pipeline: PipelineSubTab;
  dna: DnaSubTab;
}

export const DEFAULT_SUB_TABS: WorkspaceSubTabMap = {
  discover: 'videoradar',
  vault: 'projects',
  'dm-inbox': 'inbox',
  'video-analyzer': 'analyzer',
  studio: 'scripts',
  'video-editor': 'editor',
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
  'video-editor': SubTabDescriptor<VideoEditorSubTab>[];
  'content-studio': SubTabDescriptor<ContentStudioNavSubTab>[];
  pipeline: SubTabDescriptor<PipelineSubTab>[];
  dna: SubTabDescriptor<DnaSubTab>[];
} = {
  discover: [
    { id: 'videoradar', label: 'Feed' },
    { id: 'tracked', label: 'Tracked' },
    { id: 'saved', label: 'Saved' },
    { id: 'sounds', label: 'Sounds' },
  ],
  vault: [
    { id: 'projects', label: 'Projects' },
    { id: 'blueprints', label: 'Blueprints / Hooks' },
    { id: 'saved-sounds', label: 'Saved Sounds' },
    { id: 'quick-notes', label: 'Quick Notes' },
  ],
  'dm-inbox': [],
  'video-analyzer': [],
  studio: [
    { id: 'scripts', label: 'Projects' },
    { id: 'ai-agent', label: 'Strategy Board' },
    { id: 'visual-studio', label: 'Visual Studio' },
    { id: 'carousels', label: 'Carousels' },
  ],
  'video-editor': [],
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
  vault: { step: '02', label: 'Library', mobileLabel: 'Library' },
  'dm-inbox': { label: 'DM Inbox', mobileLabel: 'DM Inbox' },
  'video-analyzer': { label: 'Video Analyzer', mobileLabel: 'Analyzer' },
  studio: { step: '03', label: 'Create', mobileLabel: 'Create' },
  'video-editor': { label: 'Video Editor', mobileLabel: 'Editor' },
  'content-studio': { label: 'Repurpose', mobileLabel: 'Repurpose' },
  pipeline: { step: '04', label: 'Plan', mobileLabel: 'Plan' },
  dna: { label: 'Creator Profile', mobileLabel: 'Profile' },
};

export type WorkspaceNavTranslator = (
  key: string,
  params?: Record<string, string | number>
) => string;

function trNav(t: WorkspaceNavTranslator | undefined, key: string, fallback: string): string {
  if (!t) return fallback;
  const resolved = t(key);
  return resolved && resolved !== key ? resolved : fallback;
}

const SECTION_LABEL_KEYS: Record<WorkspaceSection, { labelKey: string; mobileKey: string }> = {
  discover: { labelKey: 'nav.sections.discover', mobileKey: 'nav.sections.discoverMobile' },
  vault: { labelKey: 'nav.sections.vault', mobileKey: 'nav.sections.vaultMobile' },
  'dm-inbox': { labelKey: 'nav.sections.dmInbox', mobileKey: 'nav.sections.dmInboxMobile' },
  'video-analyzer': {
    labelKey: 'nav.sections.videoAnalyzer',
    mobileKey: 'nav.sections.videoAnalyzerMobile',
  },
  studio: { labelKey: 'nav.sections.studio', mobileKey: 'nav.sections.studioMobile' },
  'video-editor': {
    labelKey: 'nav.sections.videoEditor',
    mobileKey: 'nav.sections.videoEditorMobile',
  },
  'content-studio': {
    labelKey: 'nav.sections.contentStudio',
    mobileKey: 'nav.sections.contentStudioMobile',
  },
  pipeline: { labelKey: 'nav.sections.pipeline', mobileKey: 'nav.sections.pipelineMobile' },
  dna: { labelKey: 'nav.sections.dna', mobileKey: 'nav.sections.dnaMobile' },
};

const SUBTAB_LABEL_KEYS: Record<string, string> = {
  videoradar: 'nav.subtabs.feed',
  tracked: 'nav.subtabs.tracked',
  saved: 'nav.subtabs.saved',
  sounds: 'nav.subtabs.sounds',
  projects: 'nav.subtabs.projects',
  blueprints: 'nav.subtabs.blueprintsHooks',
  'saved-sounds': 'nav.subtabs.savedSounds',
  'quick-notes': 'nav.subtabs.quickNotes',
  scripts: 'nav.subtabs.projects',
  'ai-agent': 'nav.subtabs.strategyBoard',
  'visual-studio': 'nav.subtabs.visualStudio',
  carousels: 'nav.subtabs.carousels',
  profile: 'nav.subtabs.creatorDna',
  usage: 'nav.subtabs.planUsage',
  'system-status': 'nav.subtabs.systemStatus',
};

export function getLocalizedSectionMeta(
  section: WorkspaceSection,
  t?: WorkspaceNavTranslator
): { step?: string; label: string; mobileLabel: string } {
  const base = SECTION_TITLES[section];
  const keys = SECTION_LABEL_KEYS[section];
  return {
    step: base.step,
    label: trNav(t, keys.labelKey, base.label),
    mobileLabel: trNav(t, keys.mobileKey, base.mobileLabel),
  };
}

function localizeSubTabs<T extends string>(
  tabs: SubTabDescriptor<T>[],
  t?: WorkspaceNavTranslator
): SubTabDescriptor<T>[] {
  if (!t) return tabs;
  return tabs.map((tab) => {
    const key = SUBTAB_LABEL_KEYS[tab.id];
    return {
      ...tab,
      label: key ? trNav(t, key, tab.label) : tab.label,
    };
  });
}

export interface DesktopSubTabContext {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  isAdmin?: boolean;
  /** When false (default public SaaS Core Loop), hides secondary Advanced studios from top sub-tabs */
  advancedMode?: boolean;
  t?: WorkspaceNavTranslator;
}

/**
 * Returns the desktop-only (>= 768px) top floating glass sub-tab pills.
 * Enforces clean, de-mixed desktop architecture:
 * - Discover: VideoRadar | Sounds Library ONLY (My Channel Pulse hides pill)
 * - Vault: Saved Reels | Blueprints | Saved Sounds (Core Loop hides Blueprints archive)
 * - Studio: Script Studio ONLY in Core Loop; adds Strategy Board | Visual Studio in Advanced Mode
 * - Repurpose / Pipeline / Calendar: standalone (no sub-tab pill)
 * - Creator DNA: Profile & Brand DNA | Plan & Usage (+ System Status ONLY when isAdmin === true)
 */
export function getDesktopSubTabsForView({
  activeSection,
  activeSubTabs,
  discoverTrackedMode = 'creators',
  studioScriptsMode = 'scripts',
  isAdmin = false,
  advancedMode = true,
  t,
}: DesktopSubTabContext): SubTabDescriptor[] {
  if (activeSection === 'discover') {
    if (activeSubTabs.discover === 'tracked' && discoverTrackedMode === 'my-channel') {
      return [];
    }
    return localizeSubTabs(SECTION_SUB_TABS.discover, t);
  }

  if (activeSection === 'vault') {
    if (activeSubTabs.vault === 'quick-notes') {
      return [];
    }
    return localizeSubTabs(
      SECTION_SUB_TABS.vault.filter((tab) => tab.id !== 'quick-notes'),
      t
    );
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
    if (!advancedMode) {
      return [];
    }
    return localizeSubTabs(
      SECTION_SUB_TABS.studio.filter((tab) => tab.id !== 'carousels'),
      t
    );
  }

  if (activeSection === 'dna') {
    const base: SubTabDescriptor<DnaSubTab>[] = [
      { id: 'profile', label: trNav(t, 'nav.subtabs.profileBrandDna', 'Profile & Brand DNA') },
      { id: 'usage', label: trNav(t, 'nav.subtabs.planUsage', 'Plan & Usage') },
    ];
    if (isAdmin) {
      base.push({
        id: 'system-status',
        label: trNav(t, 'nav.subtabs.systemStatus', 'System Status'),
      });
    }
    return base;
  }

  return [];
}

/**
 * Returns mobile (< 768px) sub-tabs strictly preserving all existing mobile layouts
 * while honoring admin-only visibility for System Status and Core Loop vs Advanced Mode gating.
 */
export function getMobileSubTabsForSection(
  section: WorkspaceSection,
  isAdmin = false,
  advancedMode = true,
  t?: WorkspaceNavTranslator
): SubTabDescriptor[] {
  if (section === 'dna') {
    const list = isAdmin
      ? SECTION_SUB_TABS.dna
      : SECTION_SUB_TABS.dna.filter((tab) => tab.id !== 'system-status');
    return localizeSubTabs(list, t);
  }
  if (!advancedMode) {
    if (section === 'discover') {
      return localizeSubTabs(
        SECTION_SUB_TABS.discover.filter((tab) => tab.id !== 'sounds'),
        t
      );
    }
    if (section === 'studio') {
      // Single focused Projects launchpad/workspace in Core Loop — omit redundant 1-item sub-tab bar to preserve mobile viewport
      return [];
    }
  }
  return localizeSubTabs(SECTION_SUB_TABS[section], t);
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
  t,
}: DesktopSubTabContext): { step?: string; label: string } {
  if (activeSection === 'discover' && activeSubTabs.discover === 'tracked') {
    return {
      label:
        discoverTrackedMode === 'my-channel'
          ? trNav(t, 'nav.standalone.myChannelPulse', 'My Channel Pulse')
          : trNav(t, 'nav.standalone.trackedChannels', 'Tracked Channels'),
    };
  }
  if (activeSection === 'vault' && activeSubTabs.vault === 'quick-notes') {
    return { label: trNav(t, 'nav.standalone.notes', 'Notes') };
  }
  if (activeSection === 'studio' && activeSubTabs.studio === 'carousels') {
    return { label: trNav(t, 'nav.standalone.carousels', 'Carousels') };
  }
  if (activeSection === 'studio' && activeSubTabs.studio === 'scripts') {
    if (studioScriptsMode === 'brainstorm') {
      return { label: trNav(t, 'nav.standalone.brainstorm', 'Brainstorm') };
    }
    if (studioScriptsMode === 'storyboard') {
      return { label: trNav(t, 'nav.standalone.storyboard', 'Storyboard') };
    }
  }
  if (activeSection === 'dm-inbox') {
    return { label: trNav(t, 'nav.standalone.dmInbox', 'DM Inbox') };
  }
  if (activeSection === 'video-analyzer') {
    return { label: trNav(t, 'nav.standalone.videoAnalyzer', 'Video Analyzer') };
  }
  if (activeSection === 'video-editor') {
    return { label: trNav(t, 'nav.standalone.videoEditor', 'Video Editor') };
  }
  if (activeSection === 'content-studio') {
    return { label: trNav(t, 'nav.standalone.repurpose', 'Repurpose') };
  }
  if (activeSection === 'pipeline') {
    if (pipelineMode === 'timeline') {
      return { label: trNav(t, 'nav.standalone.timelineCalendar', 'Timeline & Calendar') };
    }
    const meta = getLocalizedSectionMeta('pipeline', t);
    return { step: meta.step, label: meta.label };
  }
  const meta = getLocalizedSectionMeta(activeSection, t);
  return {
    step: meta.step,
    label: meta.label,
  };
}

const VALID_SECTIONS: readonly WorkspaceSection[] = [
  'discover',
  'vault',
  'dm-inbox',
  'video-analyzer',
  'studio',
  'video-editor',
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
  if (section === 'video-editor') return tab === 'editor';
  if (section === 'vault' && tab === 'saved-reels') return true;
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

    if (rawSection === 'rough-cut' || rawSection === 'video-editor') {
      return {
        section: 'video-editor',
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
      section === 'video-analyzer' ||
      section === 'video-editor'
    ) {
      if (currentSection === section && !currentTab) return;
      url.searchParams.set('section', section);
      url.searchParams.delete('tab');
    } else {
      if (currentSection === section && currentTab === tab) return;
      url.searchParams.set('section', section);
      url.searchParams.set('tab', tab);
    }
    const existingState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const nextState = existingState.ytmWorkspaceNav
      ? existingState
      : {
          ...existingState,
          ...serializeWorkspaceHistoryState({
            section,
            subTab: tab,
            discoverTrackedMode: options?.discoverTrackedMode,
            studioScriptsMode: options?.studioScriptsMode,
            pipelineMode: options?.pipelineMode,
          }),
        };
    window.history.replaceState(nextState, '', url.toString());
  } catch {
    // ignore history API errors in sandboxed iframes
  }
}

export interface LegacyTabRouteResolution {
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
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
    case 'video-editor':
      return { section: 'video-editor', subTab: 'editor' };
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
  if (section === 'video-editor') {
    return 'video-editor';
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

/* ============================================================================
 * SINGLE-SOURCE WORKSPACE TOOL REGISTRY (DESKTOP + MOBILE COMMAND HUB + BRAIN V2)
 * ========================================================================== */

export type WorkspaceToolGroup = 'discover' | 'create' | 'plan' | 'system';

export type WorkspaceToolIconKey =
  | 'radar'
  | 'music'
  | 'sparkles'
  | 'audio-waveform'
  | 'users'
  | 'scan-eye'
  | 'activity'
  | 'file-text'
  | 'scissors'
  | 'palette'
  | 'layers'
  | 'clapperboard'
  | 'repeat'
  | 'lightbulb'
  | 'layout-grid'
  | 'bookmark'
  | 'sticky-note'
  | 'kanban'
  | 'calendar'
  | 'message-square'
  | 'dna'
  | 'settings';

export interface WorkspaceToolRegistryItem {
  id: string;
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  label: string;
  description: string;
  icon: WorkspaceToolIconKey;
  group: WorkspaceToolGroup;
  surfaceKey: string;
  keywords: string[];
  /** When true, tucked behind the Advanced Studios toggle by default for focused Discover-to-Shoot SaaS UX */
  advancedOnly?: boolean;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  /** Action-only entry (e.g., Settings modal) that does not switch the underlying workspace section */
  actionType?: 'open-settings';
}

export const WORKSPACE_TOOL_GROUP_LABELS: Record<WorkspaceToolGroup, string> = {
  discover: 'Discover & Research',
  create: 'Create & Edit',
  plan: 'Library & Plan',
  system: 'Profile & Settings',
};

export const WORKSPACE_TOOL_GROUP_ORDER: readonly WorkspaceToolGroup[] = [
  'discover',
  'create',
  'plan',
  'system',
] as const;

export const WORKSPACE_TOOL_REGISTRY: readonly WorkspaceToolRegistryItem[] = [
  // DISCOVER
  {
    id: 'videoradar',
    section: 'discover',
    subTab: 'videoradar',
    label: 'VideoRadar',
    description: 'Find viral videos in niche',
    icon: 'radar',
    group: 'discover',
    surfaceKey: 'videoradar',
    keywords: ['radar', 'reels', 'discover', 'feed', 'viral', 'trending'],
  },
  {
    id: 'sounds',
    section: 'discover',
    subTab: 'sounds',
    label: 'Sounds Library',
    description: 'Find trending music and audio',
    icon: 'music',
    group: 'discover',
    surfaceKey: 'sounds',
    discoverSoundsMode: 'library',
    keywords: ['music', 'audio', 'sounds', 'tracks', 'trending audio'],
  },
  {
    id: 'sfx-vault',
    section: 'discover',
    subTab: 'sounds',
    label: 'SFX Vault',
    description: 'Browse sound effects and risers',
    icon: 'audio-waveform',
    group: 'discover',
    surfaceKey: 'sfx-vault',
    discoverSoundsMode: 'sfx-vault',
    keywords: ['sfx', 'sound effects', 'risers', 'whoosh', 'hits'],
  },
  {
    id: 'sound-lab',
    section: 'discover',
    subTab: 'sounds',
    label: 'AI Sound Lab',
    description: 'Generate custom background music',
    icon: 'sparkles',
    group: 'discover',
    surfaceKey: 'sound-lab',
    discoverSoundsMode: 'sound-lab',
    advancedOnly: true,
    keywords: ['sound lab', 'ai music', 'generate audio', 'score'],
  },
  {
    id: 'video-analyzer',
    section: 'video-analyzer',
    subTab: 'analyzer',
    label: 'Video Analyzer',
    description: 'Break down hooks and pacing',
    icon: 'scan-eye',
    group: 'discover',
    surfaceKey: 'video-analyzer',
    advancedOnly: true,
    keywords: ['analyze', 'breakdown', 'blueprint', 'hooks', 'pacing'],
  },
  {
    id: 'pulse',
    section: 'discover',
    subTab: 'tracked',
    label: 'My Channel Pulse',
    description: 'Track your channel growth stats',
    icon: 'activity',
    group: 'discover',
    surfaceKey: 'pulse',
    discoverTrackedMode: 'my-channel',
    advancedOnly: true,
    keywords: ['pulse', 'analytics', 'channel', 'performance', 'outliers'],
  },
  {
    id: 'tracked',
    section: 'discover',
    subTab: 'tracked',
    label: 'Tracked Channels',
    description: 'Automatic competitor breakouts & X-ray audits',
    icon: 'users',
    group: 'discover',
    surfaceKey: 'tracked',
    discoverTrackedMode: 'creators',
    keywords: ['tracked', 'creators', 'competitors', 'watchlist'],
  },

  // CREATE
  {
    id: 'studio',
    section: 'studio',
    subTab: 'scripts',
    label: 'Projects',
    description: 'Scripts, dialogues, shot lists & storyboards',
    icon: 'file-text',
    group: 'create',
    surfaceKey: 'studio',
    studioScriptsMode: 'scripts',
    keywords: ['project', 'projects', 'script', 'write', 'teleprompter', 'beats', 'editor'],
  },
  {
    id: 'video-editor',
    section: 'video-editor',
    subTab: 'editor',
    label: 'Video Editor',
    description: 'Cut silence, captions and export',
    icon: 'scissors',
    group: 'create',
    surfaceKey: 'video-editor',
    keywords: [
      'video editor',
      'rough cut',
      'silence',
      'captions',
      'srt',
      'mp4',
      'fcpxml',
      'lufs',
      'trim',
      'cut',
    ],
  },
  {
    id: 'visual-studio',
    section: 'studio',
    subTab: 'visual-studio',
    label: 'Visual Studio',
    description: 'Design stories and cover graphics',
    icon: 'palette',
    group: 'create',
    surfaceKey: 'visual-studio',
    advancedOnly: true,
    keywords: ['visual', 'design', 'graphics', 'stories', 'frames'],
  },
  {
    id: 'carousels',
    section: 'studio',
    subTab: 'carousels',
    label: 'Carousels',
    description: 'Build multi-slide photo posts',
    icon: 'layers',
    group: 'create',
    surfaceKey: 'carousels',
    advancedOnly: true,
    keywords: ['carousel', 'slides', 'instagram', 'deck', 'photos'],
  },
  {
    id: 'storyboard',
    section: 'studio',
    subTab: 'scripts',
    label: 'Storyboard',
    description: 'Plan shots and visual scenes',
    icon: 'clapperboard',
    group: 'create',
    surfaceKey: 'storyboard',
    studioScriptsMode: 'storyboard',
    advancedOnly: true,
    keywords: ['storyboard', 'shots', 'scenes', 'b-roll', 'filming'],
  },
  {
    id: 'content-studio',
    section: 'content-studio',
    subTab: 'studio',
    label: 'Repurpose',
    description: 'Adapt posts for other platforms',
    icon: 'repeat',
    group: 'create',
    surfaceKey: 'content-studio',
    advancedOnly: true,
    keywords: ['repurpose', 'content studio', 'threads', 'linkedin', 'posts'],
  },
  {
    id: 'brainstorm',
    section: 'studio',
    subTab: 'scripts',
    label: 'Brainstorm',
    description: 'Generate fresh hooks and angles',
    icon: 'lightbulb',
    group: 'create',
    surfaceKey: 'brainstorm',
    studioScriptsMode: 'brainstorm',
    advancedOnly: true,
    keywords: ['brainstorm', 'ideas', 'angles', 'hooks', 'sparks'],
  },

  // PLAN
  {
    id: 'aiboard',
    section: 'studio',
    subTab: 'ai-agent',
    label: 'Strategy Board',
    description: 'Plan campaigns on visual board',
    icon: 'layout-grid',
    group: 'plan',
    surfaceKey: 'aiboard',
    advancedOnly: true,
    keywords: ['board', 'strategy', 'canvas', 'agent', 'ai'],
  },
  {
    id: 'vault',
    section: 'vault',
    subTab: 'saved-reels',
    label: 'Library',
    description: 'Saved videos, hooks and sounds',
    icon: 'bookmark',
    group: 'plan',
    surfaceKey: 'vault',
    keywords: ['vault', 'library', 'saved', 'bookmarks', 'blueprints', 'hook bank'],
  },
  {
    id: 'notes',
    section: 'vault',
    subTab: 'quick-notes',
    label: 'Quick Notes',
    description: 'Save ideas, photos and reminders',
    icon: 'sticky-note',
    group: 'plan',
    surfaceKey: 'notes',
    keywords: ['notes', 'ideas', 'photos', 'reminders', 'capture'],
  },
  {
    id: 'pipeline',
    section: 'pipeline',
    subTab: 'board',
    label: 'Production Board',
    description: 'Track ideas from draft to post',
    icon: 'kanban',
    group: 'plan',
    surfaceKey: 'pipeline',
    pipelineMode: 'shoot-board',
    keywords: ['pipeline', 'shoot', 'board', 'kanban', 'production'],
  },
  {
    id: 'calendar',
    section: 'pipeline',
    subTab: 'board',
    label: 'Content Calendar',
    description: 'Schedule filming and posting dates',
    icon: 'calendar',
    group: 'plan',
    surfaceKey: 'calendar',
    pipelineMode: 'timeline',
    advancedOnly: true,
    keywords: ['calendar', 'timeline', 'schedule', 'dates', 'plan'],
  },
  {
    id: 'dm-inbox',
    section: 'dm-inbox',
    subTab: 'inbox',
    label: 'DM Inbox',
    description: 'Reels sent from Instagram DMs',
    icon: 'message-square',
    group: 'plan',
    surfaceKey: 'dm-inbox',
    advancedOnly: true,
    keywords: ['dm', 'inbox', 'messages', 'instagram', 'replies'],
  },

  // SYSTEM
  {
    id: 'dna',
    section: 'dna',
    subTab: 'profile',
    label: 'Creator Profile',
    description: 'Your voice, niche and style',
    icon: 'dna',
    group: 'system',
    surfaceKey: 'dna',
    keywords: ['dna', 'profile', 'brand', 'voice', 'visual kit', 'niche'],
  },
  {
    id: 'settings',
    section: 'dna',
    subTab: 'profile',
    label: 'Settings',
    description: 'Sync, backup and app preferences',
    icon: 'settings',
    group: 'system',
    surfaceKey: 'settings',
    keywords: ['settings', 'preferences', 'sync', 'backup', 'account'],
    actionType: 'open-settings',
  },
] as const;

export const ADVANCED_SURFACE_KEY_SET: ReadonlySet<string> = new Set(
  WORKSPACE_TOOL_REGISTRY.filter((item) => item.advancedOnly).map((item) => item.surfaceKey)
);

export function isSurfaceAdvancedOnly(surfaceKey: string): boolean {
  return ADVANCED_SURFACE_KEY_SET.has(surfaceKey);
}

export function getVisibleToolsForMode(advancedMode: boolean): WorkspaceToolRegistryItem[] {
  return advancedMode
    ? [...WORKSPACE_TOOL_REGISTRY]
    : WORKSPACE_TOOL_REGISTRY.filter((item) => !item.advancedOnly);
}

export interface OrganizedToolDirectoryGroup {
  group: WorkspaceToolGroup;
  label: string;
  items: WorkspaceToolRegistryItem[];
}

/**
 * Groups all workspace tools by creator workflow stage for the desktop All Tools
 * directory and mobile All Tools sheet, with instant keyword filtering.
 */
export function getOrganizedToolDirectory(
  includeAllTools = true,
  query = '',
  t?: WorkspaceNavTranslator
): OrganizedToolDirectoryGroup[] {
  const q = query.trim().toLowerCase();
  const basePool = q || includeAllTools
    ? WORKSPACE_TOOL_REGISTRY
    : WORKSPACE_TOOL_REGISTRY.filter((item) => !item.advancedOnly);

  const localizedPool = t
    ? basePool.map((item) => ({
        ...item,
        label: trNav(t, `nav.tools.${item.id}.label`, item.label),
        description: trNav(t, `nav.tools.${item.id}.desc`, item.description),
      }))
    : basePool;

  const filtered = q
    ? localizedPool.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.keywords.some((k) => k.toLowerCase().includes(q))
      )
    : localizedPool;

  return WORKSPACE_TOOL_GROUP_ORDER.map((group) => ({
    group,
    label: trNav(t, `nav.toolGroups.${group}`, WORKSPACE_TOOL_GROUP_LABELS[group]),
    items: filtered.filter((item) => item.group === group),
  })).filter((bucket) => bucket.items.length > 0);
}

export interface WorkspacePageGuide {
  title: string;
  subtitle: string;
}

const WORKSPACE_PAGE_GUIDES: Record<string, WorkspacePageGuide> = {
  videoradar: {
    title: 'Discover Viral Videos',
    subtitle: 'Spot high-performing videos in your niche and save winners to your Library.',
  },
  sounds: {
    title: 'Sounds Library',
    subtitle: 'Find trending music tracks to match your next video.',
  },
  'sfx-vault': {
    title: 'SFX Vault',
    subtitle: 'Browse risers, hits, and transitions for your edits.',
  },
  'sound-lab': {
    title: 'AI Sound Lab',
    subtitle: 'Create custom background music tailored to your pacing.',
  },
  tracked: {
    title: 'Tracked Channels',
    subtitle: 'Follow creators you admire to spot their top-performing videos.',
  },
  pulse: {
    title: 'My Channel Pulse',
    subtitle: 'Review your recent videos and see what outperformed your average.',
  },
  'video-analyzer': {
    title: 'Video Analyzer',
    subtitle: 'Paste or upload a video to break down its hook, pacing, and shots.',
  },
  vault: {
    title: 'Your Library',
    subtitle: 'Everything you saved—reference videos, hooks, blueprints, and sounds.',
  },
  notes: {
    title: 'Quick Notes',
    subtitle: 'Capture ideas, photos, and reminders before they slip away.',
  },
  studio: {
    title: 'Projects',
    subtitle: 'Create and edit scripts, dialogues, shot lists, and storyboards in one workspace.',
  },
  'video-editor': {
    title: 'Video Editor',
    subtitle: 'Cut silence automatically, style captions, and export ready-to-post MP4s.',
  },
  'visual-studio': {
    title: 'Visual Studio',
    subtitle: 'Design Instagram Stories, cover frames, and visual posts.',
  },
  carousels: {
    title: 'Carousels',
    subtitle: 'Create swipeable multi-slide posts matched to your voice.',
  },
  storyboard: {
    title: 'Storyboard',
    subtitle: 'Map out your shots, B-roll, and visual beats before filming.',
  },
  brainstorm: {
    title: 'Brainstorm',
    subtitle: 'Turn a rough idea into strong hooks and fresh video angles.',
  },
  aiboard: {
    title: 'Strategy Board',
    subtitle: 'Arrange references, notes, and ideas visually with AI help.',
  },
  'content-studio': {
    title: 'Repurpose & Post Packaging',
    subtitle: 'Turn one video into captions, threads, and posts for every platform.',
  },
  pipeline: {
    title: 'Production Board',
    subtitle: 'Move your videos cleanly from idea to scripted, filmed, edited, and posted.',
  },
  calendar: {
    title: 'Content Calendar',
    subtitle: 'Schedule your filming sessions and publishing days.',
  },
  'dm-inbox': {
    title: 'Instagram DM Inbox',
    subtitle: 'Reels you send to @youtumaxapp appear here ready to save or analyze.',
  },
  dna: {
    title: 'Creator Profile',
    subtitle: 'Set your niche, voice, and style so every AI suggestion sounds like you.',
  },
};

export function getWorkspacePageGuide(
  surfaceKey: string,
  t?: WorkspaceNavTranslator
): WorkspacePageGuide {
  const base = WORKSPACE_PAGE_GUIDES[surfaceKey];
  if (!base) {
    return {
      title: trNav(t, 'nav.pageGuides.fallback.title', 'YouTuMax Studio'),
      subtitle: trNav(
        t,
        'nav.pageGuides.fallback.subtitle',
        'Discover ideas, write scripts, edit videos, and stay on schedule.'
      ),
    };
  }
  return {
    title: trNav(t, `nav.pageGuides.${surfaceKey}.title`, base.title),
    subtitle: trNav(t, `nav.pageGuides.${surfaceKey}.subtitle`, base.subtitle),
  };
}

export interface WorkspaceRuntimeRouteState {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
}

/**
 * Resolves the canonical, non-collapsing surface key for Brain V2 `liveSurfaceContext`
 * and active-item highlighting in the Mobile Command Hub.
 */
export function resolveCanonicalSurfaceKey({
  activeSection,
  activeSubTabs,
  discoverTrackedMode = 'creators',
  discoverSoundsMode = 'library',
  studioScriptsMode = 'scripts',
  pipelineMode = 'shoot-board',
}: WorkspaceRuntimeRouteState): string {
  if (activeSection === 'content-studio') return 'content-studio';
  if (activeSection === 'dm-inbox') return 'dm-inbox';
  if (activeSection === 'video-analyzer') return 'video-analyzer';
  if (activeSection === 'video-editor') return 'video-editor';
  if (activeSection === 'dna') return 'dna';
  if (activeSection === 'pipeline') {
    return pipelineMode === 'timeline' ? 'calendar' : 'pipeline';
  }
  if (activeSection === 'discover') {
    if (activeSubTabs.discover === 'sounds') {
      if (discoverSoundsMode === 'sfx-vault') return 'sfx-vault';
      if (discoverSoundsMode === 'sound-lab') return 'sound-lab';
      return 'sounds';
    }
    if (activeSubTabs.discover === 'tracked') {
      return discoverTrackedMode === 'my-channel' ? 'pulse' : 'tracked';
    }
    return 'videoradar';
  }
  if (activeSection === 'vault') {
    if (activeSubTabs.vault === 'quick-notes') return 'notes';
    return 'vault';
  }
  if (activeSection === 'studio') {
    if (activeSubTabs.studio === 'visual-studio') return 'visual-studio';
    if (activeSubTabs.studio === 'carousels') return 'carousels';
    if (activeSubTabs.studio === 'ai-agent') return 'aiboard';
    if (studioScriptsMode === 'brainstorm') return 'brainstorm';
    if (studioScriptsMode === 'storyboard') return 'storyboard';
    return 'studio';
  }
  return 'videoradar';
}

/**
 * Returns true when the active workspace is a secondary destination reached via the
 * Mobile OS Command Hub (Video Editor, DNA, DM Inbox, Video Analyzer, Repurpose, Pulse, Calendar,
 * Brainstorm, Storyboard, Notes, Visual Studio, Carousels), so the 5th thumb dock slot
 * (`Hub`) highlights cleanly.
 */
export function isSecondaryMobileHubDestination(state: WorkspaceRuntimeRouteState): boolean {
  const key = resolveCanonicalSurfaceKey(state);
  return (
    key === 'video-editor' ||
    key === 'dna' ||
    key === 'dm-inbox' ||
    key === 'video-analyzer' ||
    key === 'content-studio' ||
    key === 'pulse' ||
    key === 'calendar' ||
    key === 'brainstorm' ||
    key === 'storyboard' ||
    key === 'notes'
  );
}

export interface AgentNavigateResolution {
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
  studioViewMode?: 'editor' | 'pipeline';
  openFilming?: boolean;
}

/**
 * Single canonical resolver for Brain V2 `AgentUiCommand` (`command === 'navigate'`).
 * Fixes:
 * - `calendar` explicitly sets `pipelineMode: 'timeline'` (not stuck on shoot-board)
 * - `sounds` defaults to Music Library (`discoverSoundsMode: 'library'`) unless
 *   `subTarget === 'sfx'` or `subTarget === 'lab'` is explicitly requested
 * - Full coverage of all 20 workspace destinations across desktop and mobile
 */
export function resolveAgentNavigateTarget(
  targetView: AgentNavigateTargetView | string,
  subTarget?: 'sfx' | 'lab',
  studioMode?: 'editor' | 'pipeline' | 'filming'
): AgentNavigateResolution {
  switch (targetView) {
    case 'videoradar':
      return { section: 'discover', subTab: 'videoradar' };
    case 'sounds':
      return {
        section: 'discover',
        subTab: 'sounds',
        discoverSoundsMode:
          subTarget === 'sfx' ? 'sfx-vault' : subTarget === 'lab' ? 'sound-lab' : 'library',
      };
    case 'sfx':
      return {
        section: 'discover',
        subTab: 'sounds',
        discoverSoundsMode: 'sfx-vault',
      };
    case 'sound-lab':
      return {
        section: 'discover',
        subTab: 'sounds',
        discoverSoundsMode: 'sound-lab',
      };
    case 'pulse':
      return {
        section: 'discover',
        subTab: 'tracked',
        discoverTrackedMode: 'my-channel',
      };
    case 'video-analyzer':
      return { section: 'video-analyzer', subTab: 'analyzer' };
    case 'video-editor':
    case 'rough-cut':
    case 'rough_cut':
      return { section: 'video-editor', subTab: 'editor' };
    case 'dm-inbox':
      return { section: 'dm-inbox', subTab: 'inbox' };
    case 'vault':
      return { section: 'vault', subTab: 'saved-reels' };
    case 'notes':
      return { section: 'vault', subTab: 'quick-notes' };
    case 'aiboard':
      return { section: 'studio', subTab: 'ai-agent' };
    case 'visual-studio':
      return { section: 'studio', subTab: 'visual-studio' };
    case 'carousels':
      return { section: 'studio', subTab: 'carousels' };
    case 'brainstorm':
      return {
        section: 'studio',
        subTab: 'scripts',
        studioScriptsMode: 'brainstorm',
      };
    case 'storyboard':
      return {
        section: 'studio',
        subTab: 'scripts',
        studioScriptsMode: 'storyboard',
      };
    case 'content-studio':
      return { section: 'content-studio', subTab: 'studio' };
    case 'studio':
      return {
        section: 'studio',
        subTab: 'scripts',
        studioScriptsMode: 'scripts',
        studioViewMode: studioMode === 'pipeline' ? 'pipeline' : 'editor',
        openFilming: studioMode === 'filming',
      };
    case 'pipeline':
      return {
        section: 'pipeline',
        subTab: 'board',
        pipelineMode: 'shoot-board',
      };
    case 'calendar':
    case 'home':
      return {
        section: 'pipeline',
        subTab: 'board',
        pipelineMode: 'timeline',
      };
    case 'dna':
      return { section: 'dna', subTab: 'profile' };
    default:
      return { section: 'discover', subTab: 'videoradar' };
  }
}

export type PersonalHelperAskAction =
  | 'board-mobile-chat'
  | 'board-desktop-agent'
  | 'global-copilot-sheet';

/**
 * Resolves how tapping "Ask [Helper]" opens AI Agent chat without hitting the
 * mobile Strategy Board dead no-op (where `!isStudioAiAgent` unmounts the global sheet).
 */
export function resolveAskPersonalHelperAction(params: {
  isMobileViewport: boolean;
  isStudioAiAgent: boolean;
}): PersonalHelperAskAction {
  if (params.isStudioAiAgent) {
    return params.isMobileViewport ? 'board-mobile-chat' : 'board-desktop-agent';
  }
  return 'global-copilot-sheet';
}

/**
 * Resets scroll position to top on the real `[data-workspace-scroll-container="true"]`
 * scroller (with `window.scrollTo(0, 0)` fallback).
 */
export function resetWorkspaceScrollPosition(
  doc: Pick<Document, 'querySelector'> | null = typeof document !== 'undefined' ? document : null,
  win: Pick<Window, 'scrollTo'> | null = typeof window !== 'undefined' ? window : null
): void {
  const scroller = doc?.querySelector?.('[data-workspace-scroll-container="true"]') as
    | (HTMLElement & { scrollTo?: (opts: ScrollToOptions | number, y?: number) => void })
    | null;
  if (scroller) {
    if (typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ top: 0 });
    } else {
      scroller.scrollTop = 0;
    }
    return;
  }
  if (win && typeof win.scrollTo === 'function') {
    win.scrollTo(0, 0);
  }
}

export function serializeWorkspaceHistoryState(state: {
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
}) {
  return {
    ytmWorkspaceNav: {
      section: state.section,
      subTab: state.subTab,
      ...(state.discoverTrackedMode ? { discoverTrackedMode: state.discoverTrackedMode } : {}),
      ...(state.discoverSoundsMode ? { discoverSoundsMode: state.discoverSoundsMode } : {}),
      ...(state.studioScriptsMode ? { studioScriptsMode: state.studioScriptsMode } : {}),
      ...(state.pipelineMode ? { pipelineMode: state.pipelineMode } : {}),
    },
  };
}

