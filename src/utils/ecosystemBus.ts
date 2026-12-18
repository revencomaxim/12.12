import { useSyncExternalStore } from 'react';

export type LinkedAssetType =
  | 'reel'
  | 'template'
  | 'script'
  | 'hook'
  | 'board_item'
  | 'timeline';

export interface LinkedAgentAsset {
  id: string;
  type: LinkedAssetType;
  title: string;
  subtitle?: string;
  shortcode?: string;
  thumbnail_url?: string;
  payload?: Record<string, unknown>;
}

export interface LinkToastEvent {
  id: string;
  action: 'linked' | 'unlinked';
  asset: LinkedAgentAsset;
  totalCount: number;
}

import {
  buildProfileStorageKey,
  getActiveStorageScope,
  removeScopedItem,
} from './scopedStorage';

const LINKED_ASSETS_SCOPED_KEY = 'linked_agent_assets';

function getCurrentLinkedAssetsStorageKey(
  userIdOverride?: string | null,
  profileIdOverride?: string | null
): string {
  const scope = getActiveStorageScope();
  const uid = userIdOverride !== undefined ? userIdOverride : scope.userId;
  const pid = profileIdOverride !== undefined ? profileIdOverride : scope.profileId;
  return buildProfileStorageKey(uid, pid, LINKED_ASSETS_SCOPED_KEY);
}

let activeLinkedAssetsKey = getCurrentLinkedAssetsStorageKey();
let linkedAssetsSnapshot: LinkedAgentAsset[] = loadLinkedAssetsForKey(activeLinkedAssetsKey);
const assetListeners = new Set<() => void>();
const toastListeners = new Set<(event: LinkToastEvent) => void>();

function loadLinkedAssetsForKey(storageKey: string): LinkedAgentAsset[] {
  if (typeof window === 'undefined' || !window.sessionStorage) return [];
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const validTypes = new Set<LinkedAssetType>([
      'reel',
      'template',
      'script',
      'hook',
      'board_item',
      'timeline',
    ]);
    const out: LinkedAgentAsset[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const type = item.type as LinkedAssetType;
      const id = String(item.id || '').trim();
      const title = String(item.title || '').trim();
      if (!id || !title || !validTypes.has(type)) continue;
      const key = getLinkedAssetKey(type, id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id,
        type,
        title: title.slice(0, 140),
        ...(typeof item.subtitle === 'string' && item.subtitle.trim()
          ? { subtitle: item.subtitle.trim().slice(0, 140) }
          : {}),
        ...(typeof item.shortcode === 'string' && item.shortcode.trim()
          ? { shortcode: item.shortcode.trim().slice(0, 64) }
          : {}),
        ...(typeof item.thumbnail_url === 'string' && item.thumbnail_url.trim()
          ? { thumbnail_url: item.thumbnail_url.trim().slice(0, 500) }
          : {}),
        ...(item.payload && typeof item.payload === 'object'
          ? { payload: item.payload as Record<string, unknown> }
          : {}),
      });
    }
    return out.slice(0, 20);
  } catch {
    return [];
  }
}

function persistLinkedAssets(next: LinkedAgentAsset[]) {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(activeLinkedAssetsKey, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues silently
  }
}

/**
 * Switches the linked-asset chip tray to the specified `(userId, profileId)`
 * partition so Profile 1 and Profile 2 (or Account A and Account B) never share
 * linked context chips.
 */
export function switchLinkedAssetsScope(
  userId: string | null | undefined,
  profileId: string | null | undefined
): LinkedAgentAsset[] {
  const nextKey = getCurrentLinkedAssetsStorageKey(userId, profileId);
  activeLinkedAssetsKey = nextKey;
  linkedAssetsSnapshot = loadLinkedAssetsForKey(nextKey);
  emitAssetsChanged();
  return linkedAssetsSnapshot;
}

/**
 * Synchronously resets all module-level linked assets and live workspace
 * snapshot state (called on sign-out and account switching).
 */
export function resetEcosystemBusState(): void {
  removeScopedItem(activeLinkedAssetsKey, undefined, 'session');
  linkedAssetsSnapshot = [];
  liveWorkspaceStateSnapshot = {
    activePage: 'aiboard',
    activeSurface: 'aiboard',
    activeReelShortcode: null,
    selectedBoardCardIds: [],
    activeScriptId: null,
    activeTimelineTab: 'Upcoming',
    videoEditorState: null,
    recentActions: [],
  };
  emitAssetsChanged();
  emitLiveStateChanged();
}

function emitAssetsChanged() {
  for (const listener of assetListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function emitToast(event: LinkToastEvent) {
  for (const listener of toastListeners) {
    try {
      listener(event);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getLinkedAssetKey(type: LinkedAssetType, id: string): string {
  return `${type}:${String(id || '').trim()}`;
}

export function getLinkedAssets(): LinkedAgentAsset[] {
  return linkedAssetsSnapshot;
}

export function isAssetLinked(type: LinkedAssetType, id: string): boolean {
  const targetKey = getLinkedAssetKey(type, id);
  return linkedAssetsSnapshot.some(
    (item) => getLinkedAssetKey(item.type, item.id) === targetKey
  );
}

export function linkAssetToAgent(
  asset: LinkedAgentAsset,
  options?: { silent?: boolean }
): LinkedAgentAsset[] {
  const cleanId = String(asset.id || '').trim();
  const cleanTitle = String(asset.title || '').trim() || 'Untitled Asset';
  if (!cleanId) return linkedAssetsSnapshot;

  const normalized: LinkedAgentAsset = {
    id: cleanId,
    type: asset.type,
    title: cleanTitle.slice(0, 140),
    ...(asset.subtitle?.trim() ? { subtitle: asset.subtitle.trim().slice(0, 140) } : {}),
    ...(asset.shortcode?.trim() ? { shortcode: asset.shortcode.trim().slice(0, 64) } : {}),
    ...(asset.thumbnail_url?.trim()
      ? { thumbnail_url: asset.thumbnail_url.trim().slice(0, 500) }
      : {}),
    ...(asset.payload && typeof asset.payload === 'object' ? { payload: asset.payload } : {}),
  };

  const targetKey = getLinkedAssetKey(normalized.type, normalized.id);
  const existingIdx = linkedAssetsSnapshot.findIndex(
    (item) => getLinkedAssetKey(item.type, item.id) === targetKey
  );

  if (existingIdx >= 0) {
    const merged: LinkedAgentAsset = {
      ...linkedAssetsSnapshot[existingIdx],
      ...normalized,
      payload: normalized.payload ?? linkedAssetsSnapshot[existingIdx].payload,
    };
    const next = [...linkedAssetsSnapshot];
    next[existingIdx] = merged;
    linkedAssetsSnapshot = next;
    persistLinkedAssets(next);
    emitAssetsChanged();
    return next;
  }

  const next = [...linkedAssetsSnapshot, normalized].slice(-20);
  linkedAssetsSnapshot = next;
  persistLinkedAssets(next);
  emitAssetsChanged();

  if (!options?.silent) {
    emitToast({
      id: `link-toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'linked',
      asset: normalized,
      totalCount: next.length,
    });
  }

  return next;
}

export function unlinkAssetFromAgent(
  type: LinkedAssetType,
  id: string
): LinkedAgentAsset[] {
  const targetKey = getLinkedAssetKey(type, id);
  const existing = linkedAssetsSnapshot.find(
    (item) => getLinkedAssetKey(item.type, item.id) === targetKey
  );
  if (!existing) return linkedAssetsSnapshot;

  const next = linkedAssetsSnapshot.filter(
    (item) => getLinkedAssetKey(item.type, item.id) !== targetKey
  );
  linkedAssetsSnapshot = next;
  persistLinkedAssets(next);
  emitAssetsChanged();
  return next;
}

export function toggleAssetLinkToAgent(
  asset: LinkedAgentAsset,
  options?: { silent?: boolean }
): { linked: boolean; assets: LinkedAgentAsset[] } {
  if (isAssetLinked(asset.type, asset.id)) {
    const assets = unlinkAssetFromAgent(asset.type, asset.id);
    return { linked: false, assets };
  }
  const assets = linkAssetToAgent(asset, options);
  return { linked: true, assets };
}

export function clearLinkedAssets(): void {
  if (linkedAssetsSnapshot.length === 0) return;
  linkedAssetsSnapshot = [];
  persistLinkedAssets([]);
  emitAssetsChanged();
}

export function subscribeLinkedAssets(listener: () => void): () => void {
  assetListeners.add(listener);
  return () => {
    assetListeners.delete(listener);
  };
}

export function subscribeLinkToast(
  listener: (event: LinkToastEvent) => void
): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

export function useLinkedAgentAssets(): LinkedAgentAsset[] {
  return useSyncExternalStore(
    subscribeLinkedAssets,
    getLinkedAssets,
    getLinkedAssets
  );
}

/* ============================================================================
 * ECOSYSTEM PHASE A — THE NERVOUS SYSTEM
 * Live Workspace State Snapshot (0ms, 0 tokens) + Domain Refresh Event Bus
 * ========================================================================== */

export interface LiveRadarFilterSnapshot {
  scope?: string;
  minViews?: string | number;
  videoFormat?: string;
  sortOrder?: string;
}

export type MobileOpenSheetId =
  | 'command-hub'
  | 'personal-helper'
  | 'quick-create'
  | 'ai-agent'
  | 'video-details'
  | 'radar-filters'
  | 'script-library'
  | 'script-inspector'
  | 'board-actions'
  | 'board-library'
  | null;

export interface LiveWorkspaceStateSnapshot {
  activePage: string;
  activeSection?: string | null;
  activeSubTab?: string | null;
  isMobileViewport?: boolean;
  openMobileSheet?: MobileOpenSheetId;
  activeProfileId?: string | null;
  activeReelShortcode: string | null;
  selectedBoardCardIds: string[];
  activeScriptId: string | null;
  activeBeatIndex?: number | null;
  activeStudioInspectorTab?: string | null;
  activeVisualStudioProjectId?: string | null;
  activeCarouselDeckId?: string | null;
  activeNoteId?: string | null;
  activeTimelineTab: string | null;
  radarFilters?: LiveRadarFilterSnapshot | null;
  visibleReelShortcodes?: string[];
  activeSfxCategory?: string | null;
  activeSurface?: string | null;
  videoEditorState?: LiveVideoEditorStateSnapshot | null;
  recentActions: string[];
}

export interface LiveVideoEditorStateSnapshot {
  linkedScriptTitle?: string | null;
  clipCount: number;
  cutCount: number;
  savedSec: number;
  missingBeats?: number[];
}

export type EcosystemDomainEvent =
  | 'board:updated'
  | 'timeline:updated'
  | 'scripts:updated'
  | 'visual_studio:updated'
  | 'vault:updated'
  | 'radar:updated'
  | 'channels:updated'
  | 'image_notes:updated'
  | 'sfx:updated';

export interface EcosystemDomainEventPayload {
  event: EcosystemDomainEvent;
  source?: string;
  toolName?: string;
  profileId?: string;
  tabName?: string;
  groupName?: string;
  itemId?: string;
  shortcode?: string;
  scriptId?: string;
  scriptRecord?: Record<string, unknown>;
  visualProject?: Record<string, unknown>;
  updatedAt?: string;
  sfxCueIds?: string[];
  highlightIds?: string[];
  timestamp: number;
}

export type AgentNavigateTargetView =
  | 'home'
  | 'aiboard'
  | 'videoradar'
  | 'studio'
  | 'visual-studio'
  | 'carousels'
  | 'storyboard'
  | 'brainstorm'
  | 'content-studio'
  | 'vault'
  | 'notes'
  | 'sounds'
  | 'sfx'
  | 'sound-lab'
  | 'calendar'
  | 'pipeline'
  | 'dm-inbox'
  | 'video-analyzer'
  | 'video-editor'
  | 'pulse'
  | 'dna';

export type AgentUiCommand =
  | {
      command: 'navigate';
      targetView: AgentNavigateTargetView;
      subTarget?: 'sfx' | 'lab';
      studioMode?: 'editor' | 'pipeline' | 'filming';
      inspectorTab?: 'brief' | 'shoot' | 'hooks' | 'sfx' | 'caption' | 'publish' | 'edit' | 'results';
      entityId?: string;
    }
  | {
      command: 'radar_set_filters';
      scope?: string;
      minViews?: string | number;
      videoFormat?: string;
      sortOrder?: string;
      autoFetch?: boolean;
    }
  | {
      command: 'open_entity';
      entityType: 'reel' | 'script' | 'board_card' | 'sfx_cue' | 'image_note' | 'visual_project';
      entityId: string;
    }
  | {
      command: 'highlight_element';
      selector: string;
      label?: string;
      durationMs?: number;
    };

export interface AgentActionReceiptItem {
  id: string;
  toolName?: string;
  tool?: string;
  label: string;
  detail?: string;
  targetView?:
    | 'aiboard'
    | 'home'
    | 'timeline'
    | 'calendar'
    | 'pipeline'
    | 'studio'
    | 'visual-studio'
    | 'video-editor'
    | 'radar'
    | 'vault'
    | 'sound'
    | 'sounds'
    | 'sfx'
    | 'sound-lab'
    | 'notes';
  subTarget?: 'sfx' | 'lab';
  tabName?: string;
  groupName?: string;
  itemId?: string;
  shortcode?: string;
  searchQuery?: string;
  foundReels?: Array<{
    shortcode: string;
    title: string;
    creator_handle: string;
    views: number | null;
    outlier_score: number | null;
    thumb_url?: string | null;
  }>;
  domainEvent?: EcosystemDomainEvent | null;
  scriptBlueprint?: { id?: string; [key: string]: unknown };
  visualProject?: { id?: string; projectId?: string; [key: string]: unknown };
  destination?: {
    page:
      | 'aiboard'
      | 'home'
      | 'timeline'
      | 'calendar'
      | 'pipeline'
      | 'studio'
      | 'visual-studio'
      | 'video-editor'
      | 'radar'
      | 'vault'
      | 'sound'
      | 'sounds'
      | 'sfx'
      | 'sound-lab'
      | 'notes';
    tabName?: string;
    groupName?: string;
    itemId?: string;
    shortcode?: string;
    scriptId?: string;
  };
  cached?: boolean;
  undoMeta?: {
    toolName: string;
    entityType: 'board_item' | 'timeline_item' | 'script' | 'vault_reel' | 'channel' | 'image_note';
    action: 'created' | 'updated' | 'deleted';
    entityId: string;
    previousData?: Record<string, unknown> | null;
  };
  payload?: Record<string, unknown>;
}

const MAX_RECENT_WORKSPACE_ACTIONS = 5;

let liveWorkspaceStateSnapshot: LiveWorkspaceStateSnapshot = {
  activePage: 'aiboard',
  activeSurface: 'aiboard',
  activeSection: 'discover',
  activeSubTab: 'videoradar',
  isMobileViewport: false,
  openMobileSheet: null,
  activeProfileId: 'profile-primary',
  activeReelShortcode: null,
  selectedBoardCardIds: [],
  activeScriptId: null,
  activeBeatIndex: null,
  activeStudioInspectorTab: null,
  activeVisualStudioProjectId: null,
  activeCarouselDeckId: null,
  activeNoteId: null,
  activeTimelineTab: 'Upcoming',
  radarFilters: null,
  visibleReelShortcodes: [],
  activeSfxCategory: null,
  videoEditorState: null,
  recentActions: [],
};

const liveStateListeners = new Set<() => void>();
const domainEventListeners = new Map<
  EcosystemDomainEvent,
  Set<(payload: EcosystemDomainEventPayload) => void>
>();
const uiCommandListeners = new Set<(command: AgentUiCommand) => void>();

function emitLiveStateChanged() {
  for (const listener of liveStateListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areRadarFiltersEqual(
  a?: LiveRadarFilterSnapshot | null,
  b?: LiveRadarFilterSnapshot | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.scope === b.scope &&
    String(a.minViews ?? '') === String(b.minViews ?? '') &&
    a.videoFormat === b.videoFormat &&
    a.sortOrder === b.sortOrder
  );
}

function areVideoEditorStatesEqual(
  a?: LiveVideoEditorStateSnapshot | null,
  b?: LiveVideoEditorStateSnapshot | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (
    (a.linkedScriptTitle ?? null) !== (b.linkedScriptTitle ?? null) ||
    a.clipCount !== b.clipCount ||
    a.cutCount !== b.cutCount ||
    a.savedSec !== b.savedSec
  ) {
    return false;
  }
  const aBeats = a.missingBeats ?? [];
  const bBeats = b.missingBeats ?? [];
  if (aBeats.length !== bBeats.length) return false;
  for (let i = 0; i < aBeats.length; i += 1) {
    if (aBeats[i] !== bBeats[i]) return false;
  }
  return true;
}

export function getLiveWorkspaceState(): LiveWorkspaceStateSnapshot {
  return liveWorkspaceStateSnapshot;
}

export function updateLiveWorkspaceState(
  patch: Partial<LiveWorkspaceStateSnapshot>
): LiveWorkspaceStateSnapshot {
  const prev = liveWorkspaceStateSnapshot;
  const nextActivePage =
    typeof patch.activePage === 'string' && patch.activePage.trim()
      ? patch.activePage.trim().slice(0, 64)
      : prev.activePage;
  const nextProfileId =
    patch.activeProfileId === undefined
      ? prev.activeProfileId ?? null
      : patch.activeProfileId
        ? String(patch.activeProfileId).trim().slice(0, 80)
        : null;
  const nextReelShortcode =
    patch.activeReelShortcode === undefined
      ? prev.activeReelShortcode
      : patch.activeReelShortcode
        ? String(patch.activeReelShortcode).trim().slice(0, 64)
        : null;
  const nextSelectedIds =
    patch.selectedBoardCardIds === undefined
      ? prev.selectedBoardCardIds
      : Array.from(
          new Set(
            patch.selectedBoardCardIds
              .map((id) => String(id || '').trim())
              .filter(Boolean)
          )
        ).slice(0, 40);
  const nextActiveScriptId =
    patch.activeScriptId === undefined
      ? prev.activeScriptId
      : patch.activeScriptId
        ? String(patch.activeScriptId).trim().slice(0, 80)
        : null;
  const nextActiveTimelineTab =
    patch.activeTimelineTab === undefined
      ? prev.activeTimelineTab
      : patch.activeTimelineTab
        ? String(patch.activeTimelineTab).trim().slice(0, 60)
        : null;
  const nextRadarFilters: LiveRadarFilterSnapshot | null =
    patch.radarFilters === undefined
      ? prev.radarFilters ?? null
      : patch.radarFilters
        ? {
            ...(patch.radarFilters.scope !== undefined
              ? { scope: String(patch.radarFilters.scope).trim().slice(0, 40) }
              : {}),
            ...(patch.radarFilters.minViews !== undefined
              ? { minViews: patch.radarFilters.minViews }
              : {}),
            ...(patch.radarFilters.videoFormat !== undefined
              ? { videoFormat: String(patch.radarFilters.videoFormat).trim().slice(0, 60) }
              : {}),
            ...(patch.radarFilters.sortOrder !== undefined
              ? { sortOrder: String(patch.radarFilters.sortOrder).trim().slice(0, 40) }
              : {}),
          }
        : null;
  const nextVisibleReels =
    patch.visibleReelShortcodes === undefined
      ? prev.visibleReelShortcodes ?? []
      : Array.from(
          new Set(
            patch.visibleReelShortcodes
              .map((code) => String(code || '').trim().slice(0, 64))
              .filter(Boolean)
          )
        ).slice(0, 5);
  const nextActiveSfxCategory =
    patch.activeSfxCategory === undefined
      ? prev.activeSfxCategory ?? null
      : patch.activeSfxCategory
        ? String(patch.activeSfxCategory).trim().slice(0, 60)
        : null;
  const nextActiveSection =
    patch.activeSection === undefined
      ? prev.activeSection ?? null
      : patch.activeSection
        ? String(patch.activeSection).trim().slice(0, 48)
        : null;
  const nextActiveSubTab =
    patch.activeSubTab === undefined
      ? prev.activeSubTab ?? null
      : patch.activeSubTab
        ? String(patch.activeSubTab).trim().slice(0, 48)
        : null;
  const nextIsMobileViewport =
    patch.isMobileViewport === undefined
      ? Boolean(prev.isMobileViewport)
      : Boolean(patch.isMobileViewport);
  const nextOpenMobileSheet: MobileOpenSheetId =
    patch.openMobileSheet === undefined
      ? prev.openMobileSheet ?? null
      : patch.openMobileSheet;
  const nextActiveBeatIndex =
    patch.activeBeatIndex === undefined
      ? prev.activeBeatIndex ?? null
      : typeof patch.activeBeatIndex === 'number' && Number.isFinite(patch.activeBeatIndex)
        ? Math.max(0, Math.floor(patch.activeBeatIndex))
        : null;
  const nextActiveStudioInspectorTab =
    patch.activeStudioInspectorTab === undefined
      ? prev.activeStudioInspectorTab ?? null
      : patch.activeStudioInspectorTab
        ? String(patch.activeStudioInspectorTab).trim().slice(0, 32)
        : null;
  const nextActiveVisualStudioProjectId =
    patch.activeVisualStudioProjectId === undefined
      ? prev.activeVisualStudioProjectId ?? null
      : patch.activeVisualStudioProjectId
        ? String(patch.activeVisualStudioProjectId).trim().slice(0, 80)
        : null;
  const nextActiveCarouselDeckId =
    patch.activeCarouselDeckId === undefined
      ? prev.activeCarouselDeckId ?? null
      : patch.activeCarouselDeckId
        ? String(patch.activeCarouselDeckId).trim().slice(0, 80)
        : null;
  const nextActiveNoteId =
    patch.activeNoteId === undefined
      ? prev.activeNoteId ?? null
      : patch.activeNoteId
        ? String(patch.activeNoteId).trim().slice(0, 80)
        : null;
  const nextActiveSurface =
    patch.activeSurface === undefined
      ? prev.activeSurface ?? nextActivePage
      : patch.activeSurface
        ? String(patch.activeSurface).trim().slice(0, 64)
        : null;
  const nextVideoEditorState: LiveVideoEditorStateSnapshot | null =
    patch.videoEditorState === undefined
      ? prev.videoEditorState ?? null
      : patch.videoEditorState
        ? {
            ...(patch.videoEditorState.linkedScriptTitle
              ? {
                  linkedScriptTitle: String(patch.videoEditorState.linkedScriptTitle)
                    .trim()
                    .slice(0, 80),
                }
              : {}),
            clipCount: Math.max(0, Math.floor(Number(patch.videoEditorState.clipCount) || 0)),
            cutCount: Math.max(0, Math.floor(Number(patch.videoEditorState.cutCount) || 0)),
            savedSec: Math.max(
              0,
              Math.round((Number(patch.videoEditorState.savedSec) || 0) * 10) / 10
            ),
            ...(Array.isArray(patch.videoEditorState.missingBeats) &&
            patch.videoEditorState.missingBeats.length > 0
              ? {
                  missingBeats: Array.from(
                    new Set(
                      patch.videoEditorState.missingBeats
                        .map((n) => Math.floor(Number(n)))
                        .filter((n) => Number.isFinite(n) && n > 0)
                    )
                  ).slice(0, 10),
                }
              : {}),
          }
        : null;
  const nextRecentActions =
    patch.recentActions === undefined
      ? prev.recentActions
      : patch.recentActions
          .map((item) => String(item || '').trim().slice(0, 140))
          .filter(Boolean)
          .slice(-MAX_RECENT_WORKSPACE_ACTIONS);

  if (
    nextActivePage === prev.activePage &&
    nextActiveSurface === (prev.activeSurface ?? null) &&
    nextActiveSection === (prev.activeSection ?? null) &&
    nextActiveSubTab === (prev.activeSubTab ?? null) &&
    nextIsMobileViewport === Boolean(prev.isMobileViewport) &&
    nextOpenMobileSheet === (prev.openMobileSheet ?? null) &&
    nextProfileId === (prev.activeProfileId ?? null) &&
    nextReelShortcode === prev.activeReelShortcode &&
    nextActiveScriptId === prev.activeScriptId &&
    nextActiveBeatIndex === (prev.activeBeatIndex ?? null) &&
    nextActiveStudioInspectorTab === (prev.activeStudioInspectorTab ?? null) &&
    nextActiveVisualStudioProjectId === (prev.activeVisualStudioProjectId ?? null) &&
    nextActiveCarouselDeckId === (prev.activeCarouselDeckId ?? null) &&
    nextActiveNoteId === (prev.activeNoteId ?? null) &&
    nextActiveTimelineTab === prev.activeTimelineTab &&
    nextActiveSfxCategory === (prev.activeSfxCategory ?? null) &&
    areRadarFiltersEqual(nextRadarFilters, prev.radarFilters) &&
    areVideoEditorStatesEqual(nextVideoEditorState, prev.videoEditorState) &&
    areStringArraysEqual(nextVisibleReels, prev.visibleReelShortcodes ?? []) &&
    areStringArraysEqual(nextSelectedIds, prev.selectedBoardCardIds) &&
    areStringArraysEqual(nextRecentActions, prev.recentActions)
  ) {
    return prev;
  }

  liveWorkspaceStateSnapshot = {
    activePage: nextActivePage,
    activeSurface: nextActiveSurface,
    activeSection: nextActiveSection,
    activeSubTab: nextActiveSubTab,
    isMobileViewport: nextIsMobileViewport,
    openMobileSheet: nextOpenMobileSheet,
    activeProfileId: nextProfileId,
    activeReelShortcode: nextReelShortcode,
    selectedBoardCardIds: nextSelectedIds,
    activeScriptId: nextActiveScriptId,
    activeBeatIndex: nextActiveBeatIndex,
    activeStudioInspectorTab: nextActiveStudioInspectorTab,
    activeVisualStudioProjectId: nextActiveVisualStudioProjectId,
    activeCarouselDeckId: nextActiveCarouselDeckId,
    activeNoteId: nextActiveNoteId,
    activeTimelineTab: nextActiveTimelineTab,
    radarFilters: nextRadarFilters,
    visibleReelShortcodes: nextVisibleReels,
    activeSfxCategory: nextActiveSfxCategory,
    videoEditorState: nextVideoEditorState,
    recentActions: nextRecentActions,
  };
  emitLiveStateChanged();
  return liveWorkspaceStateSnapshot;
}

export function recordRecentWorkspaceAction(label: string): LiveWorkspaceStateSnapshot {
  const clean = String(label || '').trim().slice(0, 140);
  if (!clean) return liveWorkspaceStateSnapshot;
  const filtered = liveWorkspaceStateSnapshot.recentActions.filter((entry) => entry !== clean);
  return updateLiveWorkspaceState({
    recentActions: [...filtered, clean].slice(-MAX_RECENT_WORKSPACE_ACTIONS),
  });
}

export function subscribeLiveWorkspaceState(listener: () => void): () => void {
  liveStateListeners.add(listener);
  return () => {
    liveStateListeners.delete(listener);
  };
}

export function useLiveWorkspaceState(): LiveWorkspaceStateSnapshot {
  return useSyncExternalStore(
    subscribeLiveWorkspaceState,
    getLiveWorkspaceState,
    getLiveWorkspaceState
  );
}

export function emitEcosystemEvent(
  event: EcosystemDomainEvent,
  detail?: Omit<EcosystemDomainEventPayload, 'event' | 'timestamp'>
): void {
  const payload: EcosystemDomainEventPayload = {
    event,
    ...(detail || {}),
    timestamp: Date.now(),
  };
  const listeners = domainEventListeners.get(event);
  if (!listeners || listeners.size === 0) return;
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeEcosystemEvent(
  event: EcosystemDomainEvent,
  listener: (payload: EcosystemDomainEventPayload) => void
): () => void {
  let set = domainEventListeners.get(event);
  if (!set) {
    set = new Set();
    domainEventListeners.set(event, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function dispatchAgentUiCommand(command: AgentUiCommand): void {
  if (!command || typeof command !== 'object' || !('command' in command)) return;
  for (const listener of uiCommandListeners) {
    try {
      listener(command);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeAgentUiCommand(
  listener: (command: AgentUiCommand) => void
): () => void {
  uiCommandListeners.add(listener);
  return () => {
    uiCommandListeners.delete(listener);
  };
}

export function emitActionsExecutedEvents(actions: AgentActionReceiptItem[]): void {
  if (!Array.isArray(actions) || actions.length === 0) return;
  const emitted = new Set<EcosystemDomainEvent>();

  for (const action of actions) {
    if (!action || typeof action !== 'object') continue;
    if (action.label) {
      recordRecentWorkspaceAction(action.label);
    }
    const tool = action.toolName || action.tool;
    const domainEvent = action.domainEvent;
    const tabName = action.tabName || action.destination?.tabName;
    const groupName = action.groupName || action.destination?.groupName;
    const itemId = action.itemId || action.destination?.itemId;
    const shortcode = action.shortcode || action.destination?.shortcode;
    const scriptId = action.scriptBlueprint?.id || action.destination?.scriptId || itemId;

    const targetEvent: EcosystemDomainEvent | null =
      domainEvent ||
      (tool === 'pin_to_board' || tool === 'board_manage'
        ? 'board:updated'
        : tool === 'add_to_timeline' || tool === 'timeline_manage'
          ? 'timeline:updated'
          : tool === 'write_to_script_studio' ||
              tool === 'studio_workspace_manage' ||
              tool === 'studio_multiformat_draft'
            ? 'scripts:updated'
            : tool === 'vault_manage'
              ? 'vault:updated'
              : tool === 'radar_taste_calibrate'
                ? 'radar:updated'
                : tool === 'channels_manage'
                  ? 'channels:updated'
                  : tool === 'image_notes_manage'
                    ? 'image_notes:updated'
                    : tool === 'sfx_match_and_search'
                      ? 'sfx:updated'
                      : null);

    if (!targetEvent || emitted.has(targetEvent)) continue;
    emitted.add(targetEvent);

    emitEcosystemEvent(targetEvent, {
      source: 'ai_agent_brain',
      tabName,
      groupName,
      itemId,
      shortcode,
      scriptId,
      ...(action.scriptBlueprint ? { scriptRecord: action.scriptBlueprint } : {}),
      ...(itemId && targetEvent === 'board:updated' ? { highlightIds: [itemId] } : {}),
    });
  }
}


