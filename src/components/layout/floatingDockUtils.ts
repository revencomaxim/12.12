import type { WorkspaceSection, WorkspaceSubTabMap } from './workspaceNavigation';

export type PrimaryDockItemId =
  | 'discover'
  | 'brainstorm'
  | 'vault'
  | 'dm-inbox'
  | 'video-analyzer'
  | 'studio'
  | 'video-editor'
  | 'carousels'
  | 'content-studio'
  | 'pipeline'
  | 'pulse'
  | 'dna';

export type SecondaryDockItemId = 'notes' | 'calendar' | 'storyboard';

export type FloatingDockItemId = PrimaryDockItemId | SecondaryDockItemId;

export const FLOATING_DOCK_STORAGE_KEY = 'youtumax_floating_dock_order';
export const PRIMARY_DOCK_STORAGE_KEY = 'youtumax_floating_dock_primary_order';
export const SECONDARY_DOCK_STORAGE_KEY = 'youtumax_floating_dock_secondary_order';

export const DEFAULT_PRIMARY_DOCK_ORDER: readonly PrimaryDockItemId[] = [
  'discover',
  'brainstorm',
  'vault',
  'dm-inbox',
  'video-analyzer',
  'studio',
  'video-editor',
  'carousels',
  'content-studio',
  'pipeline',
  'pulse',
  'dna',
] as const;

export const DEFAULT_SECONDARY_DOCK_ORDER: readonly SecondaryDockItemId[] = [
  'notes',
  'calendar',
  'storyboard',
] as const;

export const DEFAULT_FLOATING_DOCK_ORDER: readonly FloatingDockItemId[] = [
  'discover',
  'brainstorm',
  'vault',
  'dm-inbox',
  'video-analyzer',
  'studio',
  'video-editor',
  'carousels',
  'content-studio',
  'pipeline',
  'pulse',
  'notes',
  'calendar',
  'storyboard',
  'dna',
] as const;

const VALID_DOCK_ID_SET = new Set<string>(DEFAULT_FLOATING_DOCK_ORDER);
const VALID_PRIMARY_ID_SET = new Set<string>(DEFAULT_PRIMARY_DOCK_ORDER);
const VALID_SECONDARY_ID_SET = new Set<string>(DEFAULT_SECONDARY_DOCK_ORDER);

export function isFloatingDockItemId(value: unknown): value is FloatingDockItemId {
  return typeof value === 'string' && VALID_DOCK_ID_SET.has(value);
}

export function isPrimaryDockItemId(value: unknown): value is PrimaryDockItemId {
  return typeof value === 'string' && VALID_PRIMARY_ID_SET.has(value);
}

export function isSecondaryDockItemId(value: unknown): value is SecondaryDockItemId {
  return typeof value === 'string' && VALID_SECONDARY_ID_SET.has(value);
}

function insertAfterAnchor<T extends FloatingDockItemId>(
  list: T[],
  item: T,
  anchors: readonly FloatingDockItemId[]
): boolean {
  for (const anchor of anchors) {
    const idx = list.indexOf(anchor as T);
    if (idx !== -1) {
      list.splice(idx + 1, 0, item);
      return true;
    }
  }
  return false;
}

function sanitizeGroupOrder<T extends FloatingDockItemId>(
  raw: unknown,
  defaults: readonly T[],
  guard: (value: unknown) => value is T
): T[] {
  const result: T[] = [];
  const seen = new Set<T>();

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (guard(entry) && !seen.has(entry)) {
        seen.add(entry);
        result.push(entry);
      }
    }
  }

  for (const canonicalId of defaults) {
    if (!seen.has(canonicalId)) {
      seen.add(canonicalId);
      // Preserve user-customized ordering while cleanly slotting newly added dock icons
      // right after their canonical neighbor:
      //  - 'brainstorm'     -> directly after 'discover'
      //  - 'dm-inbox'       -> directly after 'vault' (or 'discover')
      //  - 'video-analyzer' -> directly after 'dm-inbox' (or 'vault')
      //  - 'carousels'      -> directly after 'studio'
      //  - 'content-studio' -> directly after 'carousels' (or 'studio' if absent)
      //  - 'storyboard'     -> directly after 'calendar'
      if (
        canonicalId === ('brainstorm' as T) &&
        insertAfterAnchor(result, canonicalId, ['discover'])
      ) {
        continue;
      }
      if (
        canonicalId === ('dm-inbox' as T) &&
        insertAfterAnchor(result, canonicalId, ['vault', 'discover'])
      ) {
        continue;
      }
      if (
        canonicalId === ('video-analyzer' as T) &&
        insertAfterAnchor(result, canonicalId, ['dm-inbox', 'vault', 'discover'])
      ) {
        continue;
      }
      if (
        canonicalId === ('video-editor' as T) &&
        insertAfterAnchor(result, canonicalId, ['studio'])
      ) {
        continue;
      }
      if (
        canonicalId === ('carousels' as T) &&
        insertAfterAnchor(result, canonicalId, ['video-editor', 'studio'])
      ) {
        continue;
      }
      if (
        canonicalId === ('content-studio' as T) &&
        insertAfterAnchor(result, canonicalId, ['carousels', 'studio'])
      ) {
        continue;
      }
      if (
        canonicalId === ('storyboard' as T) &&
        insertAfterAnchor(result, canonicalId, ['calendar'])
      ) {
        continue;
      }
      result.push(canonicalId);
    }
  }

  return result;
}

/**
 * Sanitizes any persisted or untrusted full dock order array:
 * - keeps only valid canonical IDs
 * - drops duplicates (preserving first occurrence)
 * - migrates missing new dock items directly after their canonical neighbors
 * - appends any other missing canonical IDs in default order
 */
export function sanitizeDockOrder(raw: unknown): FloatingDockItemId[] {
  return sanitizeGroupOrder(raw, DEFAULT_FLOATING_DOCK_ORDER, isFloatingDockItemId);
}

export function sanitizePrimaryDockOrder(raw: unknown): PrimaryDockItemId[] {
  return sanitizeGroupOrder(raw, DEFAULT_PRIMARY_DOCK_ORDER, isPrimaryDockItemId);
}

export function sanitizeSecondaryDockOrder(raw: unknown): SecondaryDockItemId[] {
  return sanitizeGroupOrder(raw, DEFAULT_SECONDARY_DOCK_ORDER, isSecondaryDockItemId);
}

function resolveStorage<T extends Pick<Storage, 'getItem'> | Pick<Storage, 'setItem'>>(
  storage: T | null | undefined
): T | Storage | null {
  if (storage !== undefined) return storage;
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export function loadFloatingDockOrder(
  storage?: Pick<Storage, 'getItem'> | null
): FloatingDockItemId[] {
  const target = resolveStorage(storage);
  if (!target) return [...DEFAULT_FLOATING_DOCK_ORDER];

  try {
    const raw = target.getItem(FLOATING_DOCK_STORAGE_KEY);
    if (!raw) return [...DEFAULT_FLOATING_DOCK_ORDER];
    return sanitizeDockOrder(JSON.parse(raw));
  } catch {
    return [...DEFAULT_FLOATING_DOCK_ORDER];
  }
}

export function saveFloatingDockOrder(
  order: readonly FloatingDockItemId[],
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target = resolveStorage(storage);
  if (!target) return;

  try {
    target.setItem(FLOATING_DOCK_STORAGE_KEY, JSON.stringify(sanitizeDockOrder(order)));
  } catch {
    // ignore storage quota or private-mode restrictions
  }
}

/**
 * Loads the primary floating pill order, cleanly migrating any legacy
 * `youtumax_floating_dock_order` preference if the new key does not exist yet.
 */
export function loadPrimaryDockOrder(
  storage?: Pick<Storage, 'getItem'> | null
): PrimaryDockItemId[] {
  const target = resolveStorage(storage);
  if (!target) return [...DEFAULT_PRIMARY_DOCK_ORDER];

  try {
    const primaryRaw = target.getItem(PRIMARY_DOCK_STORAGE_KEY);
    if (primaryRaw) {
      return sanitizePrimaryDockOrder(JSON.parse(primaryRaw));
    }

    const legacyRaw = target.getItem(FLOATING_DOCK_STORAGE_KEY);
    if (legacyRaw) {
      return sanitizePrimaryDockOrder(JSON.parse(legacyRaw));
    }

    return [...DEFAULT_PRIMARY_DOCK_ORDER];
  } catch {
    return [...DEFAULT_PRIMARY_DOCK_ORDER];
  }
}

export function savePrimaryDockOrder(
  order: readonly PrimaryDockItemId[],
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target = resolveStorage(storage);
  if (!target) return;

  try {
    target.setItem(PRIMARY_DOCK_STORAGE_KEY, JSON.stringify(sanitizePrimaryDockOrder(order)));
  } catch {
    // ignore storage quota or private-mode restrictions
  }
}

/**
 * Loads the secondary quick-utility pill order (`notes`, `calendar`, `storyboard`),
 * cleanly migrating relative order from any legacy `youtumax_floating_dock_order`.
 */
export function loadSecondaryDockOrder(
  storage?: Pick<Storage, 'getItem'> | null
): SecondaryDockItemId[] {
  const target = resolveStorage(storage);
  if (!target) return [...DEFAULT_SECONDARY_DOCK_ORDER];

  try {
    const secondaryRaw = target.getItem(SECONDARY_DOCK_STORAGE_KEY);
    if (secondaryRaw) {
      return sanitizeSecondaryDockOrder(JSON.parse(secondaryRaw));
    }

    const legacyRaw = target.getItem(FLOATING_DOCK_STORAGE_KEY);
    if (legacyRaw) {
      return sanitizeSecondaryDockOrder(JSON.parse(legacyRaw));
    }

    return [...DEFAULT_SECONDARY_DOCK_ORDER];
  } catch {
    return [...DEFAULT_SECONDARY_DOCK_ORDER];
  }
}

export function saveSecondaryDockOrder(
  order: readonly SecondaryDockItemId[],
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target = resolveStorage(storage);
  if (!target) return;

  try {
    target.setItem(SECONDARY_DOCK_STORAGE_KEY, JSON.stringify(sanitizeSecondaryDockOrder(order)));
  } catch {
    // ignore storage quota or private-mode restrictions
  }
}

function reorderWithinGroup<T extends FloatingDockItemId>(
  clean: T[],
  sourceId: T,
  targetId: T,
  position: 'before' | 'after' = 'before'
): T[] {
  if (sourceId === targetId) return clean;

  const withoutSource = clean.filter((id) => id !== sourceId);
  const targetIdx = withoutSource.indexOf(targetId);
  if (targetIdx === -1) return clean;

  const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
  const next = [...withoutSource];
  next.splice(insertIdx, 0, sourceId);
  return next;
}

/**
 * Reorders `sourceId` relative to `targetId` without mutating the input array.
 */
export function reorderDockIds(
  currentOrder: readonly FloatingDockItemId[],
  sourceId: FloatingDockItemId,
  targetId: FloatingDockItemId,
  position: 'before' | 'after' = 'before'
): FloatingDockItemId[] {
  return reorderWithinGroup(sanitizeDockOrder(currentOrder), sourceId, targetId, position);
}

export function reorderPrimaryDockIds(
  currentOrder: readonly PrimaryDockItemId[],
  sourceId: PrimaryDockItemId,
  targetId: PrimaryDockItemId,
  position: 'before' | 'after' = 'before'
): PrimaryDockItemId[] {
  return reorderWithinGroup(sanitizePrimaryDockOrder(currentOrder), sourceId, targetId, position);
}

export function reorderSecondaryDockIds(
  currentOrder: readonly SecondaryDockItemId[],
  sourceId: SecondaryDockItemId,
  targetId: SecondaryDockItemId,
  position: 'before' | 'after' = 'before'
): SecondaryDockItemId[] {
  return reorderWithinGroup(sanitizeSecondaryDockOrder(currentOrder), sourceId, targetId, position);
}

export interface ActiveDockResolutionInput {
  activeSection: WorkspaceSection;
  activeSubTabs: WorkspaceSubTabMap;
  discoverTrackedMode?: 'creators' | 'my-channel';
  studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
  pipelineMode?: 'shoot-board' | 'timeline';
}

/**
 * Guarantees strictly mutually exclusive active highlighting across all 12 floating dock icons.
 * Exactly one icon is active for any workspace state.
 */
export function resolveActiveDockId({
  activeSection,
  activeSubTabs,
  discoverTrackedMode = 'creators',
  studioScriptsMode = 'scripts',
  pipelineMode = 'shoot-board',
}: ActiveDockResolutionInput): FloatingDockItemId {
  if (activeSection === 'discover') {
    if (activeSubTabs.discover === 'tracked' && discoverTrackedMode === 'my-channel') {
      return 'pulse';
    }
    return 'discover';
  }

  if (activeSection === 'vault') {
    if (activeSubTabs.vault === 'quick-notes') {
      return 'notes';
    }
    return 'vault';
  }

  if (activeSection === 'dm-inbox') {
    return 'dm-inbox';
  }

  if (activeSection === 'video-analyzer') {
    return 'video-analyzer';
  }

  if (activeSection === 'studio') {
    if (activeSubTabs.studio === 'carousels') {
      return 'carousels';
    }
    if (activeSubTabs.studio === 'scripts') {
      if (studioScriptsMode === 'brainstorm') return 'brainstorm';
      if (studioScriptsMode === 'storyboard') return 'storyboard';
    }
    return 'studio';
  }

  if (activeSection === 'video-editor') {
    return 'video-editor';
  }

  if (activeSection === 'content-studio') {
    return 'content-studio';
  }

  if (activeSection === 'pipeline') {
    if (pipelineMode === 'timeline') {
      return 'calendar';
    }
    return 'pipeline';
  }

  return 'dna';
}
