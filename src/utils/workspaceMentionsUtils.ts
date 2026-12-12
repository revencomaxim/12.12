import type { AiBoard, VaultItem } from '../types/aiBoard.ts';
import type { BrainstormSession, IdeaNote, ScriptBlueprint } from '../types/script.ts';
import type { CarouselDeck } from './carouselUtils.ts';
import { formatVisualBlueprintForCopilotMention } from './visualBlueprintUtils.ts';

export type WorkspaceMentionCategoryId =
  | 'scripts'
  | 'brainstorms'
  | 'carousels'
  | 'notes'
  | 'vault'
  | 'board';

export interface WorkspaceMentionCategoryMeta {
  id: WorkspaceMentionCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  accentColor: string;
}

export const WORKSPACE_MENTION_CATEGORIES: WorkspaceMentionCategoryMeta[] = [
  {
    id: 'scripts',
    label: 'Scripts',
    shortLabel: 'Script',
    description: 'Tag a script by stage (Idea, Scripted, Shot, Edited, Posted)',
    accentColor: '#F28C28',
  },
  {
    id: 'brainstorms',
    label: 'Brainstorms & Ideas',
    shortLabel: 'Idea',
    description: 'Tag brainstorm sessions or specific generated idea angles',
    accentColor: '#2BB3C0',
  },
  {
    id: 'carousels',
    label: 'Carousels',
    shortLabel: 'Carousel',
    description: 'Tag multi-slide carousel decks and slide copy',
    accentColor: '#A855F7',
  },
  {
    id: 'notes',
    label: 'Quick Notes',
    shortLabel: 'Note',
    description: 'Tag hooks, B-roll memos, film ideas, or gear sparks',
    accentColor: '#10B981',
  },
  {
    id: 'vault',
    label: 'Swipe Vault',
    shortLabel: 'Vault',
    description: 'Tag saved viral hooks, videos, creators, and references',
    accentColor: '#EC4899',
  },
  {
    id: 'board',
    label: 'Board Sources',
    shortLabel: 'Board',
    description: 'Tag wired groups, cards, links, or notes on this Strategy Board',
    accentColor: '#38BDF8',
  },
];

export interface WorkspaceMentionItem {
  id: string;
  category: WorkspaceMentionCategoryId;
  subType: string;
  subTypeLabel: string;
  label: string;
  /** Token inserted after `@`, e.g. `Script: Day 23 S-Log3` */
  insertToken: string;
  preview: string;
  contextText: string;
}

export interface WorkspaceMentionCatalogInput {
  board?: AiBoard | null;
  scripts?: ScriptBlueprint[];
  brainstormSessions?: BrainstormSession[];
  carouselDecks?: CarouselDeck[];
  ideaNotes?: IdeaNote[];
  vaultItems?: VaultItem[];
}

const SCRIPT_STAGE_LABELS: Record<string, string> = {
  idea: 'Idea',
  scripted: 'Scripted',
  shot: 'Shot',
  edited: 'Edited',
  posted: 'Posted',
};

const NOTE_CATEGORY_LABELS: Record<string, string> = {
  'film-idea': 'Film Idea',
  hook: 'Hook',
  'b-roll': 'B-Roll',
  'gear-edit': 'Gear & Edit',
  spark: 'Spark',
};

const VAULT_KIND_LABELS: Record<string, string> = {
  hook: 'Hook',
  video: 'Video',
  carousel: 'Carousel',
  script: 'Script',
  creator: 'Creator',
  note: 'Note',
};

function cleanOneLine(text: string | undefined | null, maxLen = 110): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function sanitizeTokenTitle(raw: string, maxLen = 52): string {
  const cleaned = (raw || 'Untitled')
    .replace(/[@\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned || 'Untitled';
}

export function buildWorkspaceMentionCatalog(
  input: WorkspaceMentionCatalogInput
): WorkspaceMentionItem[] {
  const items: WorkspaceMentionItem[] = [];

  // 1. Scripts (categorized by productionStage)
  const scripts = (input.scripts || []).filter((s) => !s.archived);
  for (const sc of scripts.slice(0, 60)) {
    const stage = (sc.productionStage || 'idea').toLowerCase();
    const stageLabel = SCRIPT_STAGE_LABELS[stage] || 'Script';
    const title = sanitizeTokenTitle(sc.title || `Day ${sc.dayNumber}`);
    const firstBeat =
      sc.timeline?.[0]?.spokenScript || sc.timeline?.[0]?.onScreenText || sc.subtitle || '';
    const beatsText = (sc.timeline || [])
      .slice(0, 8)
      .map((b) => `[${b.timeSegment} ${b.section}] ${b.spokenScript || b.onScreenText || ''}`.trim())
      .join('\n');
    items.push({
      id: `script:${sc.id}`,
      category: 'scripts',
      subType: stage,
      subTypeLabel: stageLabel,
      label: sc.title || `Day ${sc.dayNumber}`,
      insertToken: `Script: ${title}`,
      preview: cleanOneLine(firstBeat || sc.goal || sc.category),
      contextText: [
        `TITLE: ${sc.title} (Stage: ${stageLabel}, Category: ${sc.category || 'Reel'}, Length: ${sc.targetLength || '30s'})`,
        sc.goal ? `GOAL: ${sc.goal}` : '',
        beatsText ? `BEATS:\n${beatsText}` : '',
        sc.caption ? `CAPTION: ${sc.caption.slice(0, 400)}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // 2. Brainstorms & Ideas (sessions + synthesized idea angles)
  for (const bs of (input.brainstormSessions || []).slice(0, 25)) {
    const sessionTitle = sanitizeTokenTitle(bs.rawThought || 'Brainstorm Session', 48);
    const ideaTitles = (bs.ideas || []).map((i) => i.title).filter(Boolean);
    items.push({
      id: `brainstorm-session:${bs.id}`,
      category: 'brainstorms',
      subType: 'session',
      subTypeLabel: 'Session',
      label: cleanOneLine(bs.rawThought || 'Brainstorm Session', 70),
      insertToken: `Brainstorm: ${sessionTitle}`,
      preview:
        ideaTitles.length > 0
          ? `${ideaTitles.length} ideas · ${cleanOneLine(ideaTitles[0], 70)}`
          : cleanOneLine(bs.niche || 'Brainstorm session'),
      contextText: [
        `BRAINSTORM SPARK: ${bs.rawThought}`,
        bs.niche ? `NICHE: ${bs.niche}` : '',
        ideaTitles.length > 0 ? `GENERATED IDEAS:\n- ${ideaTitles.join('\n- ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });

    for (const idea of (bs.ideas || []).slice(0, 6)) {
      const ideaTitle = sanitizeTokenTitle(idea.title || 'Idea Angle', 48);
      items.push({
        id: `brainstorm-idea:${bs.id}:${idea.id}`,
        category: 'brainstorms',
        subType: 'idea-angle',
        subTypeLabel: 'Idea Angle',
        label: idea.title || 'Idea Angle',
        insertToken: `Idea: ${ideaTitle}`,
        preview: cleanOneLine(idea.visualHookConcept || idea.contrarianAngle || idea.whyOriginal || idea.subtitle),
        contextText: [
          `IDEA TITLE: ${idea.title}`,
          idea.subtitle ? `SUBTITLE: ${idea.subtitle}` : '',
          idea.visualHookConcept ? `VISUAL HOOK: ${idea.visualHookConcept}` : '',
          idea.contrarianAngle ? `ANGLE: ${idea.contrarianAngle}` : '',
          idea.secretSauceTwist ? `TWIST: ${idea.secretSauceTwist}` : '',
          idea.whyOriginal ? `WHY IT WORKS: ${idea.whyOriginal}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      });
    }
  }

  // 3. Carousels (categorized by stage or format)
  for (const deck of (input.carouselDecks || []).slice(0, 40)) {
    const stage = (deck.productionStage || 'idea').toLowerCase();
    const stageLabel = SCRIPT_STAGE_LABELS[stage] || 'Deck';
    const deckTitle = sanitizeTokenTitle(deck.title || 'Carousel Deck', 48);
    const slidesText = (deck.slides || [])
      .slice(0, 10)
      .map((sl, idx) => `Slide ${idx + 1}: ${sl.headline || ''} — ${sl.bodyCopy || ''}`.trim())
      .join('\n');
    items.push({
      id: `carousel:${deck.id}`,
      category: 'carousels',
      subType: stage,
      subTypeLabel: stageLabel,
      label: deck.title || 'Carousel Deck',
      insertToken: `Carousel: ${deckTitle}`,
      preview: `${(deck.slides || []).length} slides · ${cleanOneLine(deck.subtitle || deck.slides?.[0]?.headline || deck.formatLabel)}`,
      contextText: [
        `CAROUSEL DECK: ${deck.title} (${(deck.slides || []).length} slides, Format: ${deck.formatLabel || 'Carousel'})`,
        slidesText ? `SLIDES:\n${slidesText}` : '',
        deck.caption ? `CAPTION: ${deck.caption.slice(0, 360)}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // 4. Quick Notes (categorized by IdeaNoteCategory)
  for (const note of (input.ideaNotes || []).slice(0, 50)) {
    const cat = (note.category || 'spark').toLowerCase();
    const catLabel = NOTE_CATEGORY_LABELS[cat] || 'Note';
    const noteTitle = sanitizeTokenTitle(note.title || 'Quick Note', 48);
    items.push({
      id: `note:${note.id}`,
      category: 'notes',
      subType: cat,
      subTypeLabel: catLabel,
      label: note.title || 'Quick Note',
      insertToken: `Note: ${noteTitle}`,
      preview: cleanOneLine(note.content || (note.hashtags || []).join(' ')),
      contextText: [
        `NOTE (${catLabel}): ${note.title}`,
        note.content ? note.content.slice(0, 900) : '',
        note.hashtags && note.hashtags.length > 0 ? `TAGS: ${note.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // 5. Swipe Vault (categorized by VaultItemKind)
  for (const item of (input.vaultItems || []).slice(0, 50)) {
    const kind = (item.kind || 'note').toLowerCase();
    const kindLabel = VAULT_KIND_LABELS[kind] || 'Vault';
    const itemTitle = sanitizeTokenTitle(item.title || 'Vault Reference', 48);
    items.push({
      id: `vault:${item.id}`,
      category: 'vault',
      subType: kind,
      subTypeLabel: kindLabel,
      label: item.title || 'Vault Reference',
      insertToken: `Vault: ${itemTitle}`,
      preview: cleanOneLine(item.whyItWorks || item.content || item.creatorHandle),
      contextText: [
        `SWIPE VAULT (${kindLabel} · ${item.platform || 'web'}): ${item.title}`,
        item.creatorHandle ? `CREATOR: ${item.creatorHandle}` : '',
        item.content ? `CONTENT: ${item.content.slice(0, 800)}` : '',
        item.whyItWorks ? `WHY IT WORKS: ${item.whyItWorks.slice(0, 400)}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // 6. Active Strategy Board Sources (groups + non-chat cards)
  if (input.board) {
    for (const g of input.board.groups || []) {
      const groupTitle = sanitizeTokenTitle(g.title || 'Board Group', 48);
      const childNodes = (input.board.nodes || []).filter((n) => {
        if (n.kind === 'chat') return false;
        const cx = n.x + n.width / 2;
        const cy = n.y + n.height / 2;
        return cx >= g.x && cx <= g.x + g.width && cy >= g.y && cy <= g.y + g.height;
      });
      items.push({
        id: `board-group:${g.id}`,
        category: 'board',
        subType: 'group',
        subTypeLabel: 'Group',
        label: g.title || 'Board Group',
        insertToken: groupTitle,
        preview: `${childNodes.length} card${childNodes.length === 1 ? '' : 's'} in group`,
        contextText: [
          `BOARD GROUP: ${g.title}`,
          ...childNodes
            .slice(0, 8)
            .map((n) => `- [${n.kind.toUpperCase()}] ${n.title}: ${cleanOneLine(n.content, 240)}`),
        ].join('\n'),
      });
    }

    for (const n of (input.board.nodes || []).filter((node) => node.kind !== 'chat')) {
      if (n.kind === 'visual-blueprint' && n.visualBlueprintData) {
        const bp = n.visualBlueprintData;
        const bpTitle = sanitizeTokenTitle(bp.videoTitle || n.title || 'Video Blueprint', 48);
        const bpSum = bp.blueprintSummary;
        items.push({
          id: `board-node:${n.id}`,
          category: 'board',
          subType: 'visual-blueprint',
          subTypeLabel: 'Blueprint',
          label: bp.videoTitle || n.title || 'Visual Blueprint',
          insertToken: `Blueprint: ${bpTitle}`,
          preview: `${bpSum.totalCuts} cuts · ${bpSum.averageShotLengthSec}s ASL · ${cleanOneLine(bpSum.pacingStyle, 52)}`,
          contextText: formatVisualBlueprintForCopilotMention(bp),
        });
        continue;
      }
      const nodeTitle = sanitizeTokenTitle(n.title || 'Board Card', 48);
      const kindLabel = n.kind.toUpperCase();
      items.push({
        id: `board-node:${n.id}`,
        category: 'board',
        subType: n.kind,
        subTypeLabel: kindLabel,
        label: n.title || 'Board Card',
        insertToken: nodeTitle,
        preview: cleanOneLine(n.content || n.sourceUrl || n.highlights?.join(' · ')),
        contextText: [
          `BOARD CARD (${kindLabel}): ${n.title}`,
          n.sourceUrl ? `URL: ${n.sourceUrl}` : '',
          n.content ? n.content.slice(0, 1000) : '',
          n.highlights && n.highlights.length > 0 ? `HIGHLIGHTS: ${n.highlights.join('; ')}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      });
    }
  }

  return items;
}

export interface WorkspaceMentionCategoryRow {
  meta: WorkspaceMentionCategoryMeta;
  count: number;
  subTypeSummary: string;
}

export interface WorkspaceMentionSubTypeChip {
  id: string;
  label: string;
  count: number;
}

export interface FilteredWorkspaceMentions {
  mode: 'categories' | 'items' | 'search';
  categoryRows: WorkspaceMentionCategoryRow[];
  activeCategoryMeta: WorkspaceMentionCategoryMeta | null;
  subTypes: WorkspaceMentionSubTypeChip[];
  items: WorkspaceMentionItem[];
}

export function filterWorkspaceMentions(params: {
  catalog: WorkspaceMentionItem[];
  query: string;
  activeCategory: WorkspaceMentionCategoryId | null;
  activeSubType: string | null;
}): FilteredWorkspaceMentions {
  const { catalog, activeCategory, activeSubType } = params;
  const q = (params.query || '').trim().toLowerCase();

  const buildCategoryRows = (filterText?: string): WorkspaceMentionCategoryRow[] => {
    return WORKSPACE_MENTION_CATEGORIES.map((meta) => {
      const catItems = catalog.filter((it) => it.category === meta.id);
      const distinctLabels = Array.from(new Set(catItems.map((it) => it.subTypeLabel))).slice(0, 4);
      return {
        meta,
        count: catItems.length,
        subTypeSummary: distinctLabels.join(' · ') || meta.description,
      };
    }).filter((row) => {
      if (!filterText) return true;
      return (
        row.meta.label.toLowerCase().includes(filterText) ||
        row.meta.shortLabel.toLowerCase().includes(filterText) ||
        row.meta.id.includes(filterText)
      );
    });
  };

  // Case 1: Root view with empty query -> show categorized sections first
  if (!activeCategory && !q) {
    return {
      mode: 'categories',
      categoryRows: buildCategoryRows(),
      activeCategoryMeta: null,
      subTypes: [],
      items: [],
    };
  }

  // Case 2: User drilled into a specific section (e.g. Scripts -> filter by Idea/Scripted/Shot/Posted)
  if (activeCategory) {
    const meta = WORKSPACE_MENTION_CATEGORIES.find((c) => c.id === activeCategory) || null;
    const inCategory = catalog.filter((it) => it.category === activeCategory);

    const subTypeCounts = new Map<string, { label: string; count: number }>();
    for (const it of inCategory) {
      const prev = subTypeCounts.get(it.subType);
      if (prev) {
        prev.count += 1;
      } else {
        subTypeCounts.set(it.subType, { label: it.subTypeLabel, count: 1 });
      }
    }
    const subTypes: WorkspaceMentionSubTypeChip[] = Array.from(subTypeCounts.entries()).map(
      ([id, info]) => ({ id, label: info.label, count: info.count })
    );

    const filteredItems = inCategory
      .filter((it) => !activeSubType || it.subType === activeSubType)
      .filter((it) => {
        if (!q) return true;
        return (
          it.label.toLowerCase().includes(q) ||
          it.subTypeLabel.toLowerCase().includes(q) ||
          it.preview.toLowerCase().includes(q)
        );
      })
      .slice(0, 14);

    return {
      mode: 'items',
      categoryRows: [],
      activeCategoryMeta: meta,
      subTypes,
      items: filteredItems,
    };
  }

  // Case 3: Cross-category search while typing after `@` (e.g. `@script` or `@slog3`)
  const matchingCategoryRows = buildCategoryRows(q);
  const matchingItems = catalog
    .filter((it) => {
      const catMeta = WORKSPACE_MENTION_CATEGORIES.find((c) => c.id === it.category);
      return (
        it.label.toLowerCase().includes(q) ||
        it.insertToken.toLowerCase().includes(q) ||
        it.subTypeLabel.toLowerCase().includes(q) ||
        it.preview.toLowerCase().includes(q) ||
        (catMeta?.label.toLowerCase().includes(q) ?? false)
      );
    })
    .slice(0, 12);

  return {
    mode: 'search',
    categoryRows: matchingCategoryRows,
    activeCategoryMeta: null,
    subTypes: [],
    items: matchingItems,
  };
}

/**
 * Extracts full structured context for every `@Mention` referenced inside a user message
 * so the AI receives the exact script beats, brainstorm ideas, carousel slides, quick notes,
 * vault references, or board cards the creator tagged.
 */
export function resolveMentionedWorkspaceContext(
  promptText: string,
  catalog: WorkspaceMentionItem[]
): {
  matchedItems: WorkspaceMentionItem[];
  contextBlock: string;
} {
  const lower = (promptText || '').toLowerCase();
  if (!lower.includes('@') || !catalog.length) {
    return { matchedItems: [], contextBlock: '' };
  }

  const matched: WorkspaceMentionItem[] = [];
  const seenIds = new Set<string>();

  const normalizedPrompt = lower.replace(/\s+/g, ' ');
  for (const item of catalog) {
    if (seenIds.has(item.id)) continue;
    const tokenNorm = item.insertToken.toLowerCase().replace(/\s+/g, ' ');
    const labelNorm = item.label.toLowerCase().replace(/\s+/g, ' ');
    const tokenStem = tokenNorm.replace(/…$/, '').trim();
    const tokenNeedle = `@${tokenNorm}`;
    const stemNeedle = tokenStem.length >= 10 ? `@${tokenStem}` : '';
    const labelNeedle = `@${labelNorm}`;
    const prefixedLabelNeedle = `@script: ${labelNorm}`;
    const prefixedBlueprintNeedle = `@blueprint: ${labelNorm}`;
    if (
      (item.insertToken.length >= 2 && normalizedPrompt.includes(tokenNeedle)) ||
      (stemNeedle && normalizedPrompt.includes(stemNeedle)) ||
      (item.label.length >= 4 &&
        (normalizedPrompt.includes(labelNeedle) ||
          (item.category === 'scripts' && normalizedPrompt.includes(prefixedLabelNeedle)) ||
          (item.subType === 'visual-blueprint' &&
            normalizedPrompt.includes(prefixedBlueprintNeedle))))
    ) {
      seenIds.add(item.id);
      matched.push(item);
      if (matched.length >= 6) break;
    }
  }

  if (matched.length === 0) {
    return { matchedItems: [], contextBlock: '' };
  }

  const contextBlock = [
    `### EXPLICITLY @MENTIONED WORKSPACE SOURCES (${matched.length})`,
    ...matched.map((m, idx) => {
      const catLabel =
        WORKSPACE_MENTION_CATEGORIES.find((c) => c.id === m.category)?.label || m.category;
      return `#### [${idx + 1}] ${catLabel} · ${m.subTypeLabel} — @${m.insertToken}\n${m.contextText}`;
    }),
  ].join('\n\n');

  return { matchedItems: matched, contextBlock };
}
