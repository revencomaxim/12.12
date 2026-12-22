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

export type DiscoverSubTab = 'videoradar' | 'sounds' | 'tracked';
export type VaultSubTab = 'saved-reels' | 'blueprints' | 'saved-sounds' | 'quick-notes';
export type DmInboxSubTab = 'inbox';
export type VideoAnalyzerSubTab = 'analyzer';
export type StudioSubTab = 'ai-agent' | 'scripts' | 'visual-studio' | 'carousels';
export type VideoEditorSubTab = 'editor';
export type ContentStudioNavSubTab = 'studio';
export type PipelineSubTab = 'board';
export type DnaSubTab = 'profile' | 'usage' | 'account' | 'system-status';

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
  vault: 'saved-reels',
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
    { id: 'videoradar', label: 'Explore' },
    { id: 'sounds', label: 'Sounds Library' },
    { id: 'tracked', label: 'Tracked Channels' },
  ],
  vault: [
    { id: 'saved-reels', label: 'Saved' },
    { id: 'blueprints', label: 'All Drafts' },
    { id: 'saved-sounds', label: 'Saved Sounds' },
    { id: 'quick-notes', label: 'Quick Notes' },
  ],
  'dm-inbox': [],
  'video-analyzer': [],
  studio: [
    { id: 'scripts', label: 'Script' },
    { id: 'ai-agent', label: 'Strategy Board' },
    { id: 'visual-studio', label: 'Shot List' },
    { id: 'carousels', label: 'Carousels' },
  ],
  'video-editor': [],
  'content-studio': [],
  pipeline: [],
  dna: [
    { id: 'profile', label: 'Your Style' },
    { id: 'usage', label: 'Plan & Billing' },
    { id: 'account', label: 'Account' },
    { id: 'system-status', label: 'Admin' },
  ],
};

export const SECTION_TITLES: Record<WorkspaceSection, { step?: string; label: string; mobileLabel: string }> = {
  discover: { step: '01', label: 'Explore', mobileLabel: 'Explore' },
  vault: { step: '02', label: 'Projects', mobileLabel: 'Projects' },
  'dm-inbox': { label: 'DM Inbox', mobileLabel: 'DM Inbox' },
  'video-analyzer': { label: 'Video Analyzer', mobileLabel: 'Analyzer' },
  studio: { step: '03', label: 'Projects', mobileLabel: 'Projects' },
  'video-editor': { label: 'Edit', mobileLabel: 'Edit' },
  'content-studio': { label: 'Repurpose', mobileLabel: 'Repurpose' },
  pipeline: { step: '04', label: 'Projects', mobileLabel: 'Projects' },
  dna: { label: 'Style', mobileLabel: 'Style' },
};

/* ============================================================================
 * 4-DESTINATION FLOW SHELL MODEL (SPRINT UX-1)
 * Explore · Projects · Insights · Style
 * ========================================================================== */

export type TopDestinationId = 'explore' | 'projects' | 'insights' | 'style';

export interface TopDestinationDescriptor {
  id: TopDestinationId;
  label: string;
  subtitle: string;
}

export const TOP_DESTINATIONS: readonly TopDestinationDescriptor[] = [
  {
    id: 'explore',
    label: 'Explore',
    subtitle: 'Trending Reels beating their channel average',
  },
  {
    id: 'projects',
    label: 'Projects',
    subtitle: 'Drafts, scripts, shot lists & edits',
  },
  {
    id: 'insights',
    label: 'Insights',
    subtitle: "What's working on your Instagram",
  },
  {
    id: 'style',
    label: 'Style',
    subtitle: 'Auto-learned from your niche & best Reels',
  },
] as const;

export interface DestinationSubViewDescriptor {
  id: string;
  label: string;
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
}

export const EXPLORE_SUB_VIEWS: readonly DestinationSubViewDescriptor[] = [
  { id: 'for-you', label: 'For You', section: 'discover', subTab: 'videoradar' },
  { id: 'saved', label: 'Saved', section: 'vault', subTab: 'saved-reels' },
] as const;

export const PROJECTS_SUB_VIEWS: readonly DestinationSubViewDescriptor[] = [
  { id: 'all-drafts', label: 'All Drafts', section: 'vault', subTab: 'blueprints' },
  { id: 'script', label: 'Script', section: 'studio', subTab: 'scripts' },
  { id: 'shot-list', label: 'Shot List', section: 'studio', subTab: 'visual-studio' },
  { id: 'edit', label: 'Edit', section: 'video-editor', subTab: 'editor' },
] as const;

export function getStyleSubViews(isAdmin: boolean): DestinationSubViewDescriptor[] {
  const base: DestinationSubViewDescriptor[] = [
    { id: 'your-style', label: 'Your Style', section: 'dna', subTab: 'profile' },
    { id: 'plan-billing', label: 'Plan & Billing', section: 'dna', subTab: 'usage' },
    { id: 'account', label: 'Account', section: 'dna', subTab: 'account' },
  ];
  if (isAdmin) {
    base.push({ id: 'admin', label: 'Admin', section: 'dna', subTab: 'system-status' });
  }
  return base;
}

export function resolveTopDestination(params: {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
}): TopDestinationId {
  const { activeSection, activeSubTabs, discoverTrackedMode = 'creators' } = params;
  if (activeSection === 'dna') {
    return 'style';
  }
  if (
    activeSection === 'discover' &&
    activeSubTabs.discover === 'tracked' &&
    discoverTrackedMode === 'my-channel'
  ) {
    return 'insights';
  }
  if (
    activeSection === 'discover' ||
    (activeSection === 'vault' && activeSubTabs.vault === 'saved-reels') ||
    activeSection === 'video-analyzer'
  ) {
    return 'explore';
  }
  return 'projects';
}

export function resolveLegacyTabToDestination(legacyTab: string): {
  destination: TopDestinationId;
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
  discoverTrackedMode?: 'creators' | 'my-channel';
  discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
  vaultBlueprintsMode?: 'blueprints' | 'hooks' | 'analyzer' | 'dm-inbox' | 'docs';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
} {
  const clean = String(legacyTab || '').trim().toLowerCase();
  if (clean === 'pulse' || clean === 'channel-pulse' || clean === 'insights') {
    return {
      destination: 'insights',
      section: 'discover',
      subTab: 'tracked',
      discoverTrackedMode: 'my-channel',
    };
  }
  if (clean === 'explore' || clean === 'for-you') {
    return { destination: 'explore', section: 'discover', subTab: 'videoradar' };
  }
  if (clean === 'saved' || clean === 'saved-reels') {
    return { destination: 'explore', section: 'vault', subTab: 'saved-reels' };
  }
  if (clean === 'projects' || clean === 'all-drafts' || clean === 'blueprints') {
    return {
      destination: 'projects',
      section: 'vault',
      subTab: 'blueprints',
      vaultBlueprintsMode: 'blueprints',
    };
  }
  if (clean === 'visual-studio' || clean === 'shot-list' || clean === 'shots') {
    return { destination: 'projects', section: 'studio', subTab: 'visual-studio' };
  }
  if (clean === 'edit' || clean === 'editor' || clean === 'rough-cut') {
    return { destination: 'projects', section: 'video-editor', subTab: 'editor' };
  }
  if (clean === 'dna' || clean === 'style' || clean === 'your-style') {
    return { destination: 'style', section: 'dna', subTab: 'profile' };
  }
  if (clean === 'billing' || clean === 'usage' || clean === 'plan' || clean === 'plan-billing') {
    return { destination: 'style', section: 'dna', subTab: 'usage' };
  }
  if (clean === 'account' || clean === 'settings') {
    return { destination: 'style', section: 'dna', subTab: 'account' };
  }
  if (clean === 'admin' || clean === 'system-status') {
    return { destination: 'style', section: 'dna', subTab: 'system-status' };
  }
  if (clean === 'dm-inbox') {
    return { destination: 'projects', section: 'dm-inbox', subTab: 'inbox' };
  }
  if (clean === 'video-analyzer') {
    return { destination: 'explore', section: 'video-analyzer', subTab: 'analyzer' };
  }
  if (clean === 'pipeline' || clean === 'shoot-board') {
    return { destination: 'projects', section: 'pipeline', subTab: 'board', pipelineMode: 'shoot-board' };
  }
  if (clean === 'calendar' || clean === 'timeline') {
    return { destination: 'projects', section: 'pipeline', subTab: 'board', pipelineMode: 'timeline' };
  }
  if (clean === 'sounds') {
    return { destination: 'explore', section: 'discover', subTab: 'sounds', discoverSoundsMode: 'library' };
  }
  const resolved = mapLegacyTabToWorkspace(clean as StudioTab);
  const subTabs: WorkspaceSubTabMap = { ...DEFAULT_SUB_TABS, [resolved.section]: resolved.subTab };
  return {
    destination: resolveTopDestination({
      activeSection: resolved.section,
      activeSubTabs: subTabs,
      discoverTrackedMode: resolved.discoverTrackedMode,
    }),
    ...resolved,
  };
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
}: DesktopSubTabContext): SubTabDescriptor[] {
  if (activeSection === 'discover') {
    if (activeSubTabs.discover === 'tracked') {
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
    if (!advancedMode) {
      return [];
    }
    return SECTION_SUB_TABS.studio.filter((tab) => tab.id !== 'carousels');
  }

  if (activeSection === 'dna') {
    const base: SubTabDescriptor<DnaSubTab>[] = [
      { id: 'profile', label: 'Your Style' },
      { id: 'usage', label: 'Plan & Billing' },
      { id: 'account', label: 'Account' },
    ];
    if (isAdmin) {
      base.push({ id: 'system-status', label: 'Admin' });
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
  advancedMode = true
): SubTabDescriptor[] {
  if (section === 'dna') {
    return isAdmin
      ? SECTION_SUB_TABS.dna
      : SECTION_SUB_TABS.dna.filter((tab) => tab.id !== 'system-status');
  }
  if (!advancedMode) {
    if (section === 'discover') {
      return SECTION_SUB_TABS.discover.filter((tab) => tab.id !== 'tracked');
    }
    if (section === 'studio') {
      // Single focused Script Studio in Core Loop — omit redundant 1-item sub-tab bar to preserve mobile viewport
      return [];
    }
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
  if (activeSection === 'discover' && activeSubTabs.discover === 'tracked') {
    return {
      label: discoverTrackedMode === 'my-channel' ? 'Insights' : 'Tracked Channels',
    };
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
  if (activeSection === 'video-editor') {
    return { label: 'Edit' };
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
    const rawProject = url.searchParams.get('project')?.trim();
    const rawStage = url.searchParams.get('stage')?.trim().toLowerCase();
    if (rawProject) {
      if (rawStage === 'edit') {
        return {
          section: 'video-editor',
          subTabs: { ...DEFAULT_SUB_TABS },
        };
      }
      if (rawStage === 'shots') {
        return {
          section: 'studio',
          subTabs: { ...DEFAULT_SUB_TABS, studio: 'visual-studio' },
        };
      }
      return {
        section: 'studio',
        subTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
        studioScriptsMode: 'scripts',
      };
    }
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
  // EXPLORE
  {
    id: 'videoradar',
    section: 'discover',
    subTab: 'videoradar',
    label: 'Explore',
    description: 'Trending Reels beating their channel average',
    icon: 'radar',
    group: 'discover',
    surfaceKey: 'videoradar',
    keywords: ['explore', 'radar', 'videoradar', 'reels', 'discover', 'feed', 'viral', 'trending'],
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
    label: 'Insights',
    description: "What's working on your Instagram",
    icon: 'activity',
    group: 'discover',
    surfaceKey: 'pulse',
    discoverTrackedMode: 'my-channel',
    advancedOnly: true,
    keywords: ['insights', 'pulse', 'channel pulse', 'analytics', 'channel', 'performance', 'outliers'],
  },
  {
    id: 'tracked',
    section: 'discover',
    subTab: 'tracked',
    label: 'Tracked Channels',
    description: 'Follow favorite creators for ideas',
    icon: 'users',
    group: 'discover',
    surfaceKey: 'tracked',
    discoverTrackedMode: 'creators',
    advancedOnly: true,
    keywords: ['tracked', 'creators', 'competitors', 'watchlist'],
  },

  // CREATE
  {
    id: 'studio',
    section: 'studio',
    subTab: 'scripts',
    label: 'Script',
    description: 'Written in your voice',
    icon: 'file-text',
    group: 'create',
    surfaceKey: 'studio',
    studioScriptsMode: 'scripts',
    keywords: ['script', 'script studio', 'write', 'teleprompter', 'beats', 'editor'],
  },
  {
    id: 'video-editor',
    section: 'video-editor',
    subTab: 'editor',
    label: 'Edit',
    description: 'Timeline, captions & export',
    icon: 'scissors',
    group: 'create',
    surfaceKey: 'video-editor',
    keywords: [
      'edit',
      'video editor',
      'local video editor',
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
    label: 'Shot List',
    description: '9:16 visual beats & filming cues',
    icon: 'palette',
    group: 'create',
    surfaceKey: 'visual-studio',
    advancedOnly: true,
    keywords: ['shot list', 'shots', 'visual studio', 'visual', 'design', 'graphics', 'stories', 'frames', '9:16'],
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
    label: 'Your Style',
    description: 'Auto-learned from your niche & best Reels',
    icon: 'dna',
    group: 'system',
    surfaceKey: 'dna',
    keywords: ['style', 'your style', 'dna', 'profile', 'brand', 'voice', 'visual kit', 'niche'],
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
  query = ''
): OrganizedToolDirectoryGroup[] {
  const q = query.trim().toLowerCase();
  const basePool = q || includeAllTools
    ? WORKSPACE_TOOL_REGISTRY
    : WORKSPACE_TOOL_REGISTRY.filter((item) => !item.advancedOnly);

  const filtered = q
    ? basePool.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.keywords.some((k) => k.toLowerCase().includes(q))
      )
    : basePool;

  return WORKSPACE_TOOL_GROUP_ORDER.map((group) => ({
    group,
    label: WORKSPACE_TOOL_GROUP_LABELS[group],
    items: filtered.filter((item) => item.group === group),
  })).filter((bucket) => bucket.items.length > 0);
}

export interface WorkspacePageGuide {
  title: string;
  subtitle: string;
}

const WORKSPACE_PAGE_GUIDES: Record<string, WorkspacePageGuide> = {
  videoradar: {
    title: 'Explore',
    subtitle: 'Trending Reels beating their channel average. Save winners or adapt them in one click.',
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
    title: 'Insights',
    subtitle: "What's working on your Instagram — recent views, winners, and patterns.",
  },
  'video-analyzer': {
    title: 'Video Analyzer',
    subtitle: 'Paste or upload a video to break down its hook, pacing, and shots.',
  },
  vault: {
    title: 'Projects & Saved',
    subtitle: 'Everything you saved—reference videos, drafts, hooks, and sounds.',
  },
  notes: {
    title: 'Quick Notes',
    subtitle: 'Capture ideas, photos, and reminders before they slip away.',
  },
  studio: {
    title: 'Script',
    subtitle: 'Written in your voice — beat-by-beat script, shoot sheet, and teleprompter.',
  },
  'video-editor': {
    title: 'Edit',
    subtitle: 'Timeline, captions & export — cut silence and export ready-to-post MP4s locally.',
  },
  'visual-studio': {
    title: 'Shot List',
    subtitle: '9:16 visual beats & filming cues for Stories, covers, and visual frames.',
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
    subtitle: 'Arrange references, notes, and ideas visually with AI Coach.',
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
    title: 'Your Style',
    subtitle: 'Auto-learned from your niche & best Reels so every suggestion sounds like you.',
  },
};

export function getWorkspacePageGuide(surfaceKey: string): WorkspacePageGuide {
  return (
    WORKSPACE_PAGE_GUIDES[surfaceKey] ?? {
      title: 'YouTuMax Studio',
      subtitle: 'Discover ideas, write scripts, edit videos, and stay on schedule.',
    }
  );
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

