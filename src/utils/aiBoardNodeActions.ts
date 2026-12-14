import type { MindmapStructure } from '../types/aiBoard.ts';
import type { WorkspaceSearchMatch } from './rootNetworkUtils.ts';
import type { WorkspaceMentionItem } from './workspaceMentionsUtils.ts';
import { stripMarkdownPlainText } from './markdownDisplay.ts';

const META_OPENING_LINE_REGEX =
  /^(?:here(?:'s| is| are)|sure[!,.]?|great[!,.]?|absolutely[!,.]?|certainly[!,.]?|below (?:is|are)|i(?:'ve| have) (?:created|drafted|put together|outlined)|let(?:'s| us))\b/i;

const RAW_INTERNAL_ID_REGEX = /^(?:script-agent-|board-item-|node-|msg-|item-)[a-z0-9_-]{4,}$/i;

/**
 * Derives a clean, descriptive card title from an AI Agent reply (or preceding user prompt)
 * instead of generic "[Brand] Draft".
 */
export function deriveBoardCardTitleFromReply(
  replyText: string,
  precedingUserPrompt?: string | null,
  fallbackTitle = 'Strategy Note'
): string {
  const lines = String(replyText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const rawLine of lines.slice(0, 8)) {
    const cleaned = stripMarkdownPlainText(rawLine)
      .replace(/^(?:[-*•]\s*|\d+[.)]\s*)/, '')
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .replace(/:$/, '')
      .trim();
    if (!cleaned || cleaned.length < 4) continue;
    if (META_OPENING_LINE_REGEX.test(cleaned)) continue;
    if (RAW_INTERNAL_ID_REGEX.test(cleaned)) continue;
    return cleaned.length > 64 ? `${cleaned.slice(0, 61).trimEnd()}…` : cleaned;
  }

  const promptClean = stripMarkdownPlainText(String(precedingUserPrompt || ''))
    .replace(/^(?:write|create|build|generate|make|help me|draft)\s+(?:a|an|me|some)?\s*/i, '')
    .trim();
  if (promptClean.length >= 4 && !RAW_INTERNAL_ID_REGEX.test(promptClean)) {
    const titled = promptClean.charAt(0).toUpperCase() + promptClean.slice(1);
    return titled.length > 64 ? `${titled.slice(0, 61).trimEnd()}…` : titled;
  }

  const fb = stripMarkdownPlainText(fallbackTitle).trim();
  return fb && fb.length >= 2 ? fb.slice(0, 64) : 'Strategy Note';
}

/**
 * Extracts structured strategy nodes / pillars / steps from an AI Agent assistant reply
 * so users can materialize them onto the Strategy Board with 1 click ("Add Generated Nodes to Board").
 */
export function extractStrategyNodesFromAssistantReply(
  replyText: string,
  fallbackRootTitle = 'Strategy Map'
): MindmapStructure | null {
  const raw = String(replyText || '').trim();
  if (raw.length < 60) return null;

  const lines = raw.split(/\r?\n/);
  const nodes: Array<{ title: string; notes: string[] }> = [];
  let current: { title: string; notes: string[] } | null = null;

  const headingOrItemRegex =
    /^(?:#{2,4}\s+(.+)|(?:\d+[.)]|[-*•])\s+\*\*([^*]{3,80})\*\*[:\s—–-]*(.*)|(?:\d+[.)])\s+([A-Z][^:\n]{3,72})(?:[:—–-]\s*(.*))?)$/;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const match = trimmed.match(headingOrItemRegex);
    if (match) {
      const rawHeading = match[1] || match[2] || match[4] || '';
      const trailingBody = match[3] || match[5] || '';
      const cleanHeading = stripMarkdownPlainText(rawHeading)
        .replace(/^(?:step|node|pillar|phase|part)\s*\d+[:.\s-]*/i, (m) => m.trim() + ' ')
        .replace(/:$/, '')
        .trim();

      if (cleanHeading.length >= 3 && !META_OPENING_LINE_REGEX.test(cleanHeading)) {
        current = {
          title: cleanHeading.slice(0, 60),
          notes: [],
        };
        const cleanTrail = stripMarkdownPlainText(trailingBody).trim();
        if (cleanTrail.length >= 4) {
          current.notes.push(cleanTrail.slice(0, 140));
        }
        nodes.push(current);
        continue;
      }
    }

    if (current && current.notes.length < 3) {
      const noteText = stripMarkdownPlainText(trimmed.replace(/^[-*•]\s*/, '')).trim();
      if (noteText.length >= 6 && !META_OPENING_LINE_REGEX.test(noteText)) {
        current.notes.push(noteText.slice(0, 140));
      }
    }
  }

  if (nodes.length < 2) return null;

  const capped = nodes.slice(0, 8);
  const rootTitle = deriveBoardCardTitleFromReply(raw, undefined, fallbackRootTitle);

  return {
    centerTopic: rootTitle,
    branches: capped.map((item, idx) => ({
      category: `Node ${idx + 1}`,
      title: item.title,
      bullets: item.notes.length > 0 ? item.notes : ['Generated from AI Agent strategy'],
    })),
  };
}

/**
 * Merges localSearchAssets and workspaceMentionCatalog so "@" mentions ALWAYS include
 * real saved Script Studio drafts AND Notes with clean titles (never empty or raw script-agent-* IDs).
 */
export function mergeCleanBoardMentionAssets(
  localSearchAssets: readonly WorkspaceSearchMatch[],
  workspaceMentionCatalog: readonly WorkspaceMentionItem[]
): WorkspaceSearchMatch[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const merged: WorkspaceSearchMatch[] = [];

  const pushClean = (candidate: WorkspaceSearchMatch) => {
    const rawId = String(candidate.id || '').trim();
    if (!rawId) return;
    const rawTitle = stripMarkdownPlainText(String(candidate.title || '')).trim();
    if (!rawTitle || RAW_INTERNAL_ID_REGEX.test(rawTitle)) return;

    const cleanSubtitle = stripMarkdownPlainText(String(candidate.subtitle || '')).trim();
    const dedupeKey = `${candidate.type}:${rawTitle.toLowerCase()}`;
    if (seenIds.has(rawId) || seenKeys.has(dedupeKey)) return;

    seenIds.add(rawId);
    seenKeys.add(dedupeKey);
    merged.push({
      ...candidate,
      title: rawTitle,
      subtitle: cleanSubtitle || candidate.subtitle,
    });
  };

  for (const item of localSearchAssets) {
    pushClean(item);
  }

  for (const item of workspaceMentionCatalog) {
    const mappedType: WorkspaceSearchMatch['type'] =
      item.category === 'scripts'
        ? 'script'
        : item.category === 'vault'
          ? 'hook'
          : item.category === 'notes'
            ? 'timeline'
            : 'board_item';
    const rawId = item.id.replace(/^(?:script|note|vault|board|carousel):/i, '');
    pushClean({
      id: rawId || item.id,
      type: mappedType,
      title: item.label,
      subtitle: item.subTypeLabel || item.preview,
      payload: {
        category: item.category,
        content: item.contextText || item.preview,
      },
    });
  }

  return merged;
}
