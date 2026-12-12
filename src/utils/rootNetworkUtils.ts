import type {
  LinkedAgentAsset,
  LinkedAssetType,
} from './ecosystemBus.ts';

function getLinkedAssetKey(type: LinkedAssetType, id: string): string {
  return `${type}:${String(id || '').trim()}`;
}

export type WorkspaceSearchTypeFilter =
  | 'all'
  | 'reel'
  | 'template'
  | 'script'
  | 'hook'
  | 'timeline'
  | 'board';

export interface WorkspaceSearchMatch {
  id: string;
  type: LinkedAssetType;
  title: string;
  subtitle?: string;
  shortcode?: string;
  thumbnail_url?: string;
  payload?: Record<string, unknown>;
}

export interface AtMentionTriggerMatch {
  active: boolean;
  query: string;
  startIndex: number;
  endIndex: number;
}

export const LINKED_ASSET_TYPE_LABELS: Record<
  LinkedAssetType,
  { short: string; label: string }
> = {
  reel: { short: 'Reel', label: 'VideoRadar Reel' },
  template: { short: 'Template', label: 'Template' },
  script: { short: 'Script', label: 'Script' },
  hook: { short: 'Hook', label: 'Vault Hook' },
  board_item: { short: 'Board', label: 'Board Note' },
  timeline: { short: 'Timeline', label: 'Schedule & Timeline' },
};

/**
 * Detects whether the user's cursor sits inside an active `@query` mention token.
 * Ignores email addresses (must be at start of string or preceded by whitespace / opening bracket).
 */
export function parseAtMentionTrigger(
  text: string,
  cursorPos?: number
): AtMentionTriggerMatch | null {
  const safeText = String(text || '');
  const caret =
    typeof cursorPos === 'number' && cursorPos >= 0 && cursorPos <= safeText.length
      ? cursorPos
      : safeText.length;

  const beforeCaret = safeText.slice(0, caret);
  const atIndex = beforeCaret.lastIndexOf('@');
  if (atIndex === -1) return null;

  // Ensure `@` is at index 0 or preceded by whitespace / opening paren / quote (not email)
  if (atIndex > 0) {
    const prevChar = beforeCaret[atIndex - 1];
    if (!/[\s([{"']/.test(prevChar)) return null;
  }

  const rawQuery = beforeCaret.slice(atIndex + 1);
  // Stop triggering on newlines, brackets, or overly long text
  if (/[\r\n[\]]/.test(rawQuery) || rawQuery.length > 48) return null;
  // Allow up to 2 spaces in search query (e.g. `@talking head`), cancel if > 2 spaces
  const spaceMatches = rawQuery.match(/\s/g);
  if (spaceMatches && spaceMatches.length > 2) return null;

  return {
    active: true,
    query: rawQuery,
    startIndex: atIndex,
    endIndex: caret,
  };
}

/**
 * Removes the raw `@query` span cleanly from the prompt text when an item is selected
 * into the Linked Context Tray, keeping surrounding prompt copy intact.
 */
export function stripAtMentionToken(
  text: string,
  startIndex: number,
  endIndex: number
): { nextText: string; nextCursor: number } {
  const safeText = String(text || '');
  const clampedStart = Math.max(0, Math.min(startIndex, safeText.length));
  const clampedEnd = Math.max(clampedStart, Math.min(endIndex, safeText.length));

  const before = safeText.slice(0, clampedStart);
  const after = safeText.slice(clampedEnd);

  let combined = '';
  let nextCursor = clampedStart;

  if (before.endsWith(' ') && after.startsWith(' ')) {
    combined = before + after.slice(1);
    nextCursor = before.length;
  } else if (!before.trim() && after.startsWith(' ')) {
    combined = after.replace(/^\s+/, '');
    nextCursor = 0;
  } else {
    combined = before + after;
    nextCursor = before.length;
  }

  return {
    nextText: combined,
    nextCursor: Math.max(0, Math.min(nextCursor, combined.length)),
  };
}

export function matchesWorkspaceSearchType(
  assetType: LinkedAssetType,
  filter: WorkspaceSearchTypeFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'board') return assetType === 'board_item';
  return assetType === filter;
}

function scoreMatch(item: WorkspaceSearchMatch, queryLower: string): number {
  if (!queryLower) return 10;
  const titleLower = item.title.toLowerCase();
  const subLower = (item.subtitle || '').toLowerCase();
  const shortLower = (item.shortcode || '').toLowerCase();
  const typeLabel = LINKED_ASSET_TYPE_LABELS[item.type].short.toLowerCase();

  if (titleLower === queryLower || shortLower === queryLower) return 100;
  if (titleLower.startsWith(queryLower)) return 85;
  if (titleLower.includes(queryLower)) return 65;
  if (subLower.includes(queryLower)) return 45;
  if (typeLabel.startsWith(queryLower)) return 35;
  return 0;
}

/**
 * Merges read-only server Supabase matches with local workspace assets,
 * deduplicates by `type:id`, ranks by relevance, and caps at 8 compact items.
 */
export function mergeHybridWorkspaceSearchResults(params: {
  serverMatches: WorkspaceSearchMatch[];
  localMatches: WorkspaceSearchMatch[];
  query: string;
  typeFilter: WorkspaceSearchTypeFilter;
  limit?: number;
}): WorkspaceSearchMatch[] {
  const limit = Math.max(1, Math.min(params.limit ?? 8, 12));
  const queryLower = String(params.query || '').trim().toLowerCase();

  const mergedByKey = new Map<string, WorkspaceSearchMatch>();

  const upsert = (raw: WorkspaceSearchMatch, preferIncomingVisuals: boolean) => {
    if (!raw || !raw.id || !raw.title) return;
    if (!matchesWorkspaceSearchType(raw.type, params.typeFilter)) return;
    const key = getLinkedAssetKey(raw.type, raw.id);
    const existing = mergedByKey.get(key);
    if (!existing) {
      mergedByKey.set(key, { ...raw });
      return;
    }
    mergedByKey.set(key, {
      ...existing,
      title: preferIncomingVisuals && raw.title ? raw.title : existing.title,
      subtitle: existing.subtitle || raw.subtitle,
      shortcode: existing.shortcode || raw.shortcode,
      thumbnail_url: preferIncomingVisuals
        ? raw.thumbnail_url || existing.thumbnail_url
        : existing.thumbnail_url || raw.thumbnail_url,
      payload: existing.payload || raw.payload,
    });
  };

  for (const local of params.localMatches || []) {
    upsert(local, false);
  }
  for (const srv of params.serverMatches || []) {
    upsert(srv, true);
  }

  const scored = Array.from(mergedByKey.values())
    .map((item) => ({ item, score: scoreMatch(item, queryLower) }))
    .filter(({ score }) => (queryLower ? score > 0 : true));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.title.localeCompare(b.item.title);
  });

  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Determines whether unselected board cards must be excluded because explicit linkedAssets are attached.
 */
export function shouldIsolateBoardContextForLinkedAssets(params: {
  linkedAssetCount: number;
  manualBoardScope: 'selected' | 'chat_only' | 'entire_board' | null;
}): boolean {
  if (params.linkedAssetCount <= 0) return false;
  return params.manualBoardScope !== 'entire_board';
}

/**
 * Builds the exact Tier 2 prompt injection block for server-hydrated linked assets.
 */
export function buildHydratedLinkedAssetsBlock(
  hydratedEntries: Array<{
    asset: Pick<LinkedAgentAsset, 'id' | 'type' | 'title' | 'subtitle' | 'shortcode'>;
    hydratedContent: string;
  }>
): string {
  const valid = hydratedEntries.filter(
    (entry) => entry && entry.asset && (entry.hydratedContent.trim() || entry.asset.title.trim())
  );
  if (valid.length === 0) return '';

  const formatted = valid
    .map((entry, idx) => {
      const typeLabel = LINKED_ASSET_TYPE_LABELS[entry.asset.type]?.label || entry.asset.type;
      const metaBits = [
        entry.asset.subtitle ? entry.asset.subtitle : '',
        entry.asset.shortcode ? `shortcode: ${entry.asset.shortcode}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      return [
        `[Linked Asset ${idx + 1} · ${typeLabel}] ${entry.asset.title}${metaBits ? ` (${metaBits})` : ''}`,
        entry.hydratedContent.trim() || '(Referenced asset attached by user)',
      ].join('\n');
    })
    .join('\n\n---\n\n');

  return [
    '=== TIER 2 — EXPLICITLY LINKED REFERENCE MATERIAL (EXACT HYDRATED RECORDS) ===',
    'The user explicitly linked the following workspace assets for this request. Use these exact records faithfully without inventing missing details or pulling in unrelated board items:',
    formatted,
  ].join('\n\n');
}
