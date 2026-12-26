import { deduplicateMindmapBullets } from './qaWave3Helpers.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import type {
  AiBoard,
  AiBoardChatMessage,
  AiBoardEdge,
  AiBoardGroup,
  AiBoardNode,
  AiCustomSkill,
  BoardTemplate,
  BoardVersionSnapshot,
  BrandProfile,
  ConnectedSourceSummary,
  CopilotWorkspaceAction,
  CopilotWorkspaceActionType,
  GuidedNextStepSuggestion,
  MindmapStructure,
  MomentumTaskProgress,
  ReadyProjectPayload,
  ReferenceShotFrame,
  ReferenceVideoItem,
  SocialPlatform,
  StudioPostProject,
  VaultItem,
  WebCitation,
} from '../types/aiBoard.ts';
import type { ProductionFormat, ScriptBlueprint } from '../types/script.ts';
import type { CarouselDeck } from './carouselUtils.ts';
import {
  extractCleanScriptTitleHint,
  parseStructuredScriptFromMarkdown,
  stripChatMarkdown,
} from './chatToScriptUtils.ts';
import {
  formatVisualBlueprintForCopilotMention,
  normalizeSetupGroup,
} from './visualBlueprintUtils.ts';
import { findCollisionFreePosition } from './boardImportUtils.ts';
import {
  ALL_PRODUCTION_FORMATS,
  buildReadyProjectDisplayText,
  normalizeReadyProjectPayload,
} from './productionFormatUtils.ts';

export function clampText(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.slice(0, maxLen) : '';
}

export function extractPlatformFromUrl(rawUrl: string): SocialPlatform {
  const lower = (rawUrl || '').trim().toLowerCase();
  if (!lower) return 'web';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('instagram.com') || lower.includes('instagr.am')) return 'instagram';
  if (lower.includes('tiktok.com')) return 'tiktok';
  if (lower.includes('linkedin.com')) return 'linkedin';
  if (lower.includes('facebook.com') || lower.includes('fb.watch') || lower.includes('fb.com')) return 'facebook';
  if (lower.includes('twitter.com') || lower.includes('x.com')) return 'x';
  if (lower.startsWith('http://') || lower.startsWith('https://')) return 'web';
  return 'other';
}

export const BOARD_GROUP_PAD_X = 20;
export const BOARD_GROUP_PAD_TOP = 48;
export const BOARD_GROUP_PAD_BOTTOM = 20;
export const BOARD_GROUP_CARD_GAP = 16;
export const BOARD_STANDARD_CARD_WIDTH = 320;
export const BOARD_ZONE_GAP_X = 96;

export function getBoardNodeVisualHeight(
  node: AiBoardNode,
  measuredHeights?: Record<string, number>
): number {
  if (node.collapsed) return 44;
  const raw = measuredHeights?.[node.id] ?? node.height ?? 180;
  return Math.max(96, Math.round(Number.isFinite(raw) ? raw : 180));
}

/**
 * Returns IDs of all non-chat nodes whose center falls inside a Group's bounding box.
 */
export function getGroupMemberNodeIds(group: AiBoardGroup, nodes: AiBoardNode[]): string[] {
  const minX = group.x;
  const maxX = group.x + group.width;
  const minY = group.y;
  const maxY = group.y + (group.collapsed ? Math.max(group.height, 48) : group.height);

  return nodes
    .filter((node) => {
      if (
        node.kind === 'chat' ||
        node.kind === 'annotation' ||
        node.kind === 'content-project' ||
        node.kind === 'output'
      ) {
        return false;
      }
      const cx = node.x + node.width / 2;
      const cy = node.y + (node.collapsed ? 22 : (node.height || 180) / 2);
      return cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
    })
    .map((n) => n.id);
}

/**
 * Deduplicates board edges so when a Group is wired to a target node (e.g. AI Chat),
 * only ONE trunk wire is rendered for that Group and redundant child-node wires
 * inside that already-wired Group are suppressed.
 */
export function computeCanvasRenderEdges(board: AiBoard): AiBoardEdge[] {
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const groupMap = new Map(board.groups.map((g) => [g.id, g]));

  // Track which member node IDs are already covered by a group-level wire to a specific targetId
  const coveredMembersByTarget = new Map<string, Set<string>>();
  for (const edge of board.edges) {
    if (edge.sourceType !== 'group') continue;
    const grp = groupMap.get(edge.sourceId);
    if (!grp || !nodeMap.has(edge.targetId)) continue;
    let set = coveredMembersByTarget.get(edge.targetId);
    if (!set) {
      set = new Set<string>();
      coveredMembersByTarget.set(edge.targetId, set);
    }
    for (const memberId of getGroupMemberNodeIds(grp, board.nodes)) {
      set.add(memberId);
    }
  }

  const seenEdgeKey = new Set<string>();
  const result: AiBoardEdge[] = [];

  for (const edge of board.edges) {
    if (!nodeMap.has(edge.targetId)) continue;
    if (edge.sourceType === 'group') {
      if (!groupMap.has(edge.sourceId)) continue;
      const key = `group:${edge.sourceId}->${edge.targetId}`;
      if (seenEdgeKey.has(key)) continue;
      seenEdgeKey.add(key);
      result.push(edge);
    } else {
      if (!nodeMap.has(edge.sourceId)) continue;
      const covered = coveredMembersByTarget.get(edge.targetId);
      if (covered && covered.has(edge.sourceId)) {
        continue;
      }
      const key = `node:${edge.sourceId}->${edge.targetId}`;
      if (seenEdgeKey.has(key)) continue;
      seenEdgeKey.add(key);
      result.push(edge);
    }
  }

  return result;
}

/**
 * Resolves all connected context cards for a target AI Chat node:
 * 1. Direct edges from a node -> chat node
 * 2. Group edges from a group -> chat node (auto-gathering all member cards inside that group)
 * 3. Explicit `@Card Title` mentions inside the current user message
 */
export function resolveChatConnectedContext(params: {
  board: AiBoard;
  chatNodeId: string;
  brand: BrandProfile | null;
  promptText?: string;
}): {
  sources: ConnectedSourceSummary[];
  contextPromptBlock: string;
  brandVoiceBlock: string;
  pausedCount: number;
  wiredGroupTitles: string[];
  unwiredCount: number;
} {
  const { board, chatNodeId, brand, promptText = '' } = params;
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const groupMap = new Map(board.groups.map((g) => [g.id, g]));

  const collected = new Map<string, ConnectedSourceSummary>();
  const wiredGroupSet = new Set<string>();
  let pausedCount = 0;

  const pushNode = (
    node: AiBoardNode,
    via: ConnectedSourceSummary['via'],
    viaLabel?: string
  ) => {
    if (node.kind === 'chat' || node.kind === 'annotation' || node.id === chatNodeId) return;
    if (collected.has(node.id)) return;
    const highlightsText =
      Array.isArray(node.highlights) && node.highlights.length > 0
        ? `\nKey points: ${node.highlights.join(' | ')}`
        : '';
    const urlLine = node.sourceUrl ? `\nURL: ${node.sourceUrl}` : '';
    const fileLine = node.fileName ? `\nAttached File: ${node.fileName}` : '';
    const attachmentsLine =
      Array.isArray(node.attachments) && node.attachments.length > 0
        ? `\nAttachments (${node.attachments.length}):\n${node.attachments
            .map(
              (a) =>
                `- [${a.kind.toUpperCase()}] ${a.name}${a.aiSummary ? `: ${a.aiSummary.slice(0, 260)}` : ''}`
            )
            .join('\n')}`
        : '';
    const voiceLine =
      node.kind === 'voice' && typeof node.durationSeconds === 'number'
        ? `\nVoice Recording (${node.durationSeconds}s transcript)`
        : '';
    const creatorLine =
      node.kind === 'creator-profile' && node.creatorProfileData
        ? `\nCreator: ${node.creatorProfileData.displayName} (${node.creatorProfileData.handle}) · ${node.creatorProfileData.followersLabel}\nTop Posts:\n${node.creatorProfileData.posts
            .slice(0, 8)
            .map((p) => `- ${p.title} (${p.viewsLabel}, ${p.outlierMultiplier})`)
            .join('\n')}`
        : '';
    const projectLine =
      node.kind === 'content-project' && node.contentProjectData
        ? `\nPost Draft (${node.contentProjectData.status}): ${node.contentProjectData.postText}`
        : '';
    const blueprintLine =
      node.kind === 'visual-blueprint' && node.visualBlueprintData
        ? `\n${formatVisualBlueprintForCopilotMention(node.visualBlueprintData)}`
        : '';
    const rawPreview = `${node.content || ''}${highlightsText}${attachmentsLine}${creatorLine}${projectLine}${blueprintLine}${fileLine}${voiceLine}${urlLine}`.trim();
    const previewCeiling = node.kind === 'visual-blueprint' ? 16000 : 4800;
    collected.set(node.id, {
      id: node.id,
      title: node.title || 'Untitled Card',
      kind: node.kind,
      via,
      viaLabel,
      contentPreview: rawPreview.slice(0, previewCeiling),
    });
  };

  // 1 & 2. Wired edges targeting this chat node (skip paused edges)
  for (const edge of board.edges) {
    if (edge.targetId !== chatNodeId) continue;
    if (edge.isPaused) {
      pausedCount += 1;
      continue;
    }
    if (edge.sourceType === 'node') {
      const node = nodeMap.get(edge.sourceId);
      if (node) pushNode(node, 'direct');
    } else if (edge.sourceType === 'group') {
      const group = groupMap.get(edge.sourceId);
      if (group) {
        wiredGroupSet.add(group.title);
        const memberIds = getGroupMemberNodeIds(group, board.nodes);
        for (const memberId of memberIds) {
          const member = nodeMap.get(memberId);
          if (member) pushNode(member, 'group', group.title);
        }
      }
    }
  }

  // 3. Explicit @mentions in promptText (match against node title or group title)
  const lowerPrompt = promptText.toLowerCase();
  if (lowerPrompt.includes('@')) {
    for (const node of board.nodes) {
      if (node.kind === 'chat') continue;
      const needle = `@${node.title.toLowerCase()}`;
      if (node.title.trim() && lowerPrompt.includes(needle)) {
        pushNode(node, 'mention', `@${node.title}`);
      }
    }
    for (const group of board.groups) {
      const needle = `@${group.title.toLowerCase()}`;
      if (group.title.trim() && lowerPrompt.includes(needle)) {
        wiredGroupSet.add(group.title);
        const memberIds = getGroupMemberNodeIds(group, board.nodes);
        for (const memberId of memberIds) {
          const member = nodeMap.get(memberId);
          if (member) pushNode(member, 'mention', `@${group.title}`);
        }
      }
    }
  }

  const sources = Array.from(collected.values());
  const eligibleNodes = board.nodes.filter(
    (n) =>
      n.kind !== 'chat' &&
      n.kind !== 'annotation' &&
      n.kind !== 'content-project' &&
      n.kind !== 'output' &&
      n.id !== chatNodeId
  );
  const unwiredCount = eligibleNodes.filter((n) => !collected.has(n.id)).length;

  // Organize wired sources by their Group / Domain so the AI clearly sees My Business, My Voice, Hooks, New Video Ideas, Expert Brain, Inspiration, etc.
  const groupedSections = new Map<string, ConnectedSourceSummary[]>();
  for (const src of sources) {
    const sectionKey =
      src.via === 'group'
        ? `WIRED GROUP: ${src.viaLabel || 'Board Group'}`
        : src.via === 'mention'
          ? `EXPLICIT @MENTION: ${src.viaLabel || '@'}`
          : 'DIRECTLY WIRED CARDS';
    const list = groupedSections.get(sectionKey) || [];
    list.push(src);
    groupedSections.set(sectionKey, list);
  }

  let runningIdx = 1;
  const sectionBlocks: string[] = [];
  for (const [sectionHeader, items] of groupedSections.entries()) {
    const lines = items.map((src) => {
      const idx = runningIdx++;
      return `[Source ${idx} · ${src.kind.toUpperCase()} · ${src.via === 'group' ? `Group: ${src.viaLabel}` : src.via === 'mention' ? `Mentioned: ${src.viaLabel}` : 'Direct Wire'}] ${src.title}\n${src.contentPreview}`;
    });
    sectionBlocks.push(`=== ${sectionHeader} (${items.length} ${items.length === 1 ? 'source' : 'sources'}) ===\n${lines.join('\n\n')}`);
  }

  const contextPromptBlock = sectionBlocks.join('\n\n');

  const chillHype = typeof brand?.toneChillHype === 'number' ? brand.toneChillHype : 40;
  const filteredUnhinged =
    typeof brand?.toneFilteredUnhinged === 'number' ? brand.toneFilteredUnhinged : 35;

  const brandVoiceBlock = brand
    ? [
        `BRAND PROFILE: ${brand.name} (${brand.handle || brand.name})`,
        brand.tagline ? `TAGLINE: ${brand.tagline}` : '',
        brand.roleTitle ? `ROLE: ${brand.roleTitle}` : '',
        `NICHE: ${brand.niche}`,
        brand.businessSummary ? `BUSINESS: ${brand.businessSummary}` : '',
        brand.brandSummary ? `BRAND SUMMARY: ${brand.brandSummary}` : '',
        `VOICE SUMMARY: ${brand.voiceSummary}`,
        `TONE AXES: Chill↔Hype=${chillHype}/100 | Filtered↔Unhinged=${filteredUnhinged}/100`,
        `TONE ATTRIBUTES: ${brand.toneAttributes.join(', ')}`,
        `SPEAKING STYLE: ${brand.speakingStyle}`,
        brand.writingStyle ? `WRITING STYLE: ${brand.writingStyle}` : '',
        `TARGET AUDIENCE: ${brand.targetAudience}`,
        `CORE OFFER: ${brand.coreOffer}`,
        brand.contentPillars && brand.contentPillars.length > 0
          ? `CONTENT PILLARS: ${brand.contentPillars.join(' | ')}`
          : '',
        brand.topPhrases.length > 0 ? `SIGNATURE PHRASES: ${brand.topPhrases.join(' | ')}` : '',
        brand.avoidRules.length > 0 ? `STRICT AVOID RULES: ${brand.avoidRules.join(' | ')}` : '',
        brand.customDetails && brand.customDetails.length > 0
          ? `CUSTOM BRAND DETAILS: ${brand.customDetails
              .filter((d) => d.label || d.value)
              .map((d) => `${d.label}: ${d.value}`)
              .join(' ; ')}`
          : '',
        brand.sampleScripts.length > 0
          ? `VOICE SAMPLE EXCERPT: ${brand.sampleScripts[0].slice(0, 500)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  return {
    sources,
    contextPromptBlock,
    brandVoiceBlock,
    pausedCount,
    wiredGroupTitles: Array.from(wiredGroupSet),
    unwiredCount,
  };
}

/**
 * Wires every group and every ungrouped card on an AI Board into the target AI Chat node (and unpauses all incoming wires)
 * so the AI Agent utilizes 100% of the board's 5-step groups, custom groups, and cards.
 */
export function wireAllBoardSourcesToChat(
  board: AiBoard,
  chatNodeId?: string,
  nowIso = new Date().toISOString()
): AiBoard {
  const targetChat =
    (chatNodeId ? board.nodes.find((n) => n.id === chatNodeId && n.kind === 'chat') : undefined) ||
    board.nodes.find((n) => n.kind === 'chat');
  if (!targetChat) return board;

  const targetId = targetChat.id;
  const existingEdges = board.edges.map((e) =>
    e.targetId === targetId && e.isPaused ? { ...e, isPaused: false } : e
  );

  const hasEdgeFrom = (sourceType: 'node' | 'group', sourceId: string) =>
    existingEdges.some(
      (e) => e.targetId === targetId && e.sourceType === sourceType && e.sourceId === sourceId
    );

  const newEdges: AiBoardEdge[] = [...existingEdges];
  const stamp = Date.now();

  // 1. Wire every group on the board into the target chat node (and prune redundant per-child edges)
  const groupedNodeIds = new Set<string>();
  board.groups.forEach((grp, idx) => {
    const memberIds = getGroupMemberNodeIds(grp, board.nodes);
    memberIds.forEach((id) => groupedNodeIds.add(id));
    if (!hasEdgeFrom('group', grp.id)) {
      newEdges.push({
        id: `edge-wireall-grp-${stamp}-${idx}`,
        sourceId: grp.id,
        sourceType: 'group',
        targetId,
        label: grp.title.slice(0, 28),
      });
    }
  });

  // Prune redundant child-node edges targeting this chat when their parent group is wired
  const dedupedEdges = newEdges.filter(
    (e) =>
      !(
        e.targetId === targetId &&
        e.sourceType === 'node' &&
        groupedNodeIds.has(e.sourceId)
      )
  );

  // 2. Wire every ungrouped non-chat, non-annotation node directly into the target chat node
  board.nodes.forEach((node, idx) => {
    if (node.kind === 'chat' || node.kind === 'annotation' || node.id === targetId) return;
    if (groupedNodeIds.has(node.id)) return;
    if (node.kind === 'content-project' || node.kind === 'output') return;
    if (!dedupedEdges.some((e) => e.targetId === targetId && e.sourceType === 'node' && e.sourceId === node.id)) {
      dedupedEdges.push({
        id: `edge-wireall-node-${stamp}-${idx}`,
        sourceId: node.id,
        sourceType: 'node',
        targetId,
        label: node.title.slice(0, 24),
      });
    }
  });

  return {
    ...board,
    edges: dedupedEdges,
    updatedAt: nowIso,
  };
}

export function estimateChatContextTokens(params: {
  promptText: string;
  contextPromptBlock: string;
  brandVoiceBlock: string;
  history: Array<{ text: string }>;
}): {
  contextTokens: number;
  brandTokens: number;
  historyTokens: number;
  promptTokens: number;
  totalEstimatedTokens: number;
} {
  const approx = (s: string) => (s ? Math.max(1, Math.ceil(s.length / 4)) : 0);
  const contextTokens = approx(params.contextPromptBlock);
  const brandTokens = approx(params.brandVoiceBlock);
  const historyTokens = params.history.slice(-10).reduce((acc, m) => acc + approx(m.text), 0);
  const promptTokens = approx(params.promptText);
  return {
    contextTokens,
    brandTokens,
    historyTokens,
    promptTokens,
    totalEstimatedTokens: contextTokens + brandTokens + historyTokens + promptTokens,
  };
}

/**
 * Detects an active `/` slash command or `@` source mention trigger right before the caret.
 */
export function detectInlineTrigger(
  text: string,
  caretIndex: number
): {
  type: 'slash' | 'mention';
  query: string;
  startIndex: number;
  endIndex: number;
} | null {
  const safeCaret = Math.max(0, Math.min(text.length, caretIndex));
  const before = text.slice(0, safeCaret);

  // Find the last '/' or '@' that is either at index 0 or preceded by whitespace
  let triggerIdx = -1;
  let triggerType: 'slash' | 'mention' | null = null;

  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i];
    if (ch === '\n') break;
    if ((ch === '/' || ch === '@') && (i === 0 || /\s/.test(before[i - 1]))) {
      const candidate = before.slice(i + 1);
      // Do not keep trigger active after two spaces or punctuation-ending phrase for slash
      if (ch === '/' && candidate.includes(' ')) {
        break;
      }
      if (candidate.length <= 40) {
        triggerIdx = i;
        triggerType = ch === '/' ? 'slash' : 'mention';
      }
      break;
    }
  }

  if (triggerIdx === -1 || !triggerType) return null;

  return {
    type: triggerType,
    query: before.slice(triggerIdx + 1),
    startIndex: triggerIdx,
    endIndex: safeCaret,
  };
}

export function applyInlineTriggerSelection(
  text: string,
  trigger: { startIndex: number; endIndex: number },
  replacement: string
): { nextText: string; nextCaret: number } {
  const prefix = text.slice(0, trigger.startIndex);
  const suffix = text.slice(trigger.endIndex);
  const spacer = suffix.startsWith(' ') || replacement.endsWith(' ') ? '' : ' ';
  const nextText = `${prefix}${replacement}${spacer}${suffix}`;
  const nextCaret = prefix.length + replacement.length + spacer.length;
  return { nextText, nextCaret };
}

/**
 * Generates collision-free canvas nodes and wiring edges from a structured Mindmap response.
 */
export function buildMindmapNodesAndEdges(params: {
  mindmap: MindmapStructure;
  anchorX: number;
  anchorY: number;
  baseZIndex: number;
  chatNodeId?: string;
  nowIso?: string;
}): {
  nodes: AiBoardNode[];
  edges: AiBoardEdge[];
} {
  const { mindmap, anchorX, anchorY, baseZIndex, chatNodeId, nowIso = new Date().toISOString() } =
    params;
  const stamp = Date.now();
  const branchColors = ['#2A2D35', '#2A2D35', '#2A2D35', '#2A2D35', '#2A2D35', '#2A2D35'];

  const centerId = `mm-center-${stamp}`;
  const centerNode: AiBoardNode = {
    id: centerId,
    kind: 'mindmap',
    title: clampText(mindmap.centerTopic || 'Content Mindmap', 140),
    x: Math.round(anchorX),
    y: Math.round(anchorY + 120),
    width: 280,
    height: 120,
    zIndex: baseZIndex + 1,
    accentColor: '#2A2D35',
    mindmapLevel: 0,
    content: `${mindmap.branches.length} strategic branches mapped from your wired board context.`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nodes: AiBoardNode[] = [centerNode];
  const edges: AiBoardEdge[] = [];

  if (chatNodeId) {
    edges.push({
      id: `edge-${centerId}-${chatNodeId}`,
      sourceId: centerId,
      sourceType: 'node',
      targetId: chatNodeId,
      label: 'Mindmap',
    });
  }

  const branchSpacingY = 188;
  const totalHeight = Math.max(1, mindmap.branches.length) * branchSpacingY;
  const startY = Math.max(48, Math.round(anchorY + 120 - totalHeight / 2 + branchSpacingY / 2));

  mindmap.branches.slice(0, 8).forEach((branch, idx) => {
    const branchId = `mm-branch-${stamp}-${idx + 1}`;
    const accent = branchColors[idx % branchColors.length];
    const cleanBullets = deduplicateMindmapBullets(
      (branch.bullets || []).map((b) => clampText(b, 220)),
      5
    );
    nodes.push({
      id: branchId,
      kind: 'mindmap',
      title: `${clampText(branch.category || `Branch ${idx + 1}`, 32)}: ${clampText(branch.title, 90)}`,
      x: Math.round(anchorX + 340),
      y: Math.round(startY + idx * branchSpacingY),
      width: 310,
      height: 164,
      zIndex: baseZIndex + 2 + idx,
      accentColor: accent,
      mindmapLevel: 1,
      content: cleanBullets.map((b) => `• ${b}`).join('\n'),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    edges.push({
      id: `edge-${centerId}-${branchId}`,
      sourceId: centerId,
      sourceType: 'node',
      targetId: branchId,
      label: clampText(branch.category, 24),
    });
  });

  return { nodes, edges };
}

/**
 * Instantiates a fresh, genuinely distinct interactive AiBoard tailored to each template's
 * specific category, format, and creative workflow (zero recycled generic cards).
 */
export function instantiateBoardFromTemplate(params: {
  template: BoardTemplate;
  brandId: string;
  folderId?: string;
  nowIso?: string;
}): AiBoard {
  const { template, brandId, folderId, nowIso = new Date().toISOString() } = params;
  const stamp = Date.now();
  const boardId = `board-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
  const grp1Id = `grp-${stamp}-1`;
  const grp2Id = `grp-${stamp}-2`;
  const grp3Id = `grp-${stamp}-3`;
  const chatId = `node-${stamp}-chat`;

  const cat = template.category;
  const tagLine = (template.tags || []).slice(0, 4).join(' · ') || template.formatLabel;

  // Build category-tailored group architecture & unique cards so every theme is genuinely different
  type BlueprintSpec = {
    accent1: string;
    accent2: string;
    accent3?: string;
    icon1: string;
    icon2: string;
    icon3?: string;
    sub1: string;
    sub2: string;
    sub3?: string;
    group3Title?: string;
    card2Title: string;
    card2Content: string;
    card2Highlights: string[];
    card3Title?: string;
    card3Content?: string;
    card3Highlights?: string[];
    focusPreset: 'poppy-balanced' | 'hook-specialist' | 'deep-strategist' | 'voice-match';
  };

  let spec: BlueprintSpec;
  if (cat === 'Carousels' || template.toolMode === 'carousel') {
    spec = {
      accent1: '#2BB3C0',
      accent2: '#38bdf8',
      accent3: '#6366F1',
      icon1: '🃏',
      icon2: '✍️',
      icon3: '🎯',
      sub1: `Reference swipe structure for ${template.title}`,
      sub2: 'Slide-by-slide tension, micro-copy & save triggers',
      sub3: 'Visual direction, typography & cover hook variants',
      group3Title: 'Slide Design & Save CTA',
      card2Title: `${template.title} — 7-Slide Story Spine`,
      card2Content:
        `Slide 1 (Cover): Bold pattern-interrupt claim tied to "${template.title}".\nSlide 2 (Stakes): Why the default approach quietly fails.\nSlides 3–5 (Steps): One sharp tactical shift per slide (<28 words).\nSlide 6 (Proof): Real frame, metric, or before/after comparison.\nSlide 7 (Save CTA): Exact reason to bookmark + keyword reply.`,
      card2Highlights: ['Max 28 words per slide', 'Open loop from slide 1 → slide 2', 'Bookmark-worthy cheat sheet on slide 6'],
      card3Title: 'Typography & Cover Hook Variations',
      card3Content:
        `Visual vibe: High-contrast editorial layout (${tagLine}).\nCover Test A: Numbers + concrete timeframe.\nCover Test B: Contrarian myth-buster headline.\nCover Test C: Before/After split proof visual.`,
      card3Highlights: ['4:5 mobile safe zone', 'Strong contrast hierarchy', 'Consistent corner slide counter'],
      focusPreset: 'hook-specialist',
    };
  } else if (cat === 'YouTube' || template.toolMode === 'youtube-script') {
    spec = {
      accent1: '#EF4444',
      accent2: '#38bdf8',
      accent3: '#10B981',
      icon1: '📺',
      icon2: '🎬',
      icon3: '📈',
      sub1: `Packaging & click psychology for ${template.title}`,
      sub2: 'Act I–III retention loops, re-hooks & B-roll beats',
      sub3: 'Thumbnail visual split-tests & title curiosity gap',
      group3Title: 'Packaging · Titles & Thumbnails',
      card2Title: 'Retention Architecture (0:00 → Payoff)',
      card2Content:
        `0:00–0:25 Hook Confirmation: Prove the title/thumbnail visually immediately—no slow intro.\n0:25–1:30 Stakes & Open Loop: Plant the central question that only resolves in Act III.\nAct II Escalation: 3 progressive beats with pattern-interrupt visuals every 25–40s.\nAct III Payoff + Bridge: Deliver the promised result and link directly into the next watch.`,
      card2Highlights: ['Zero throat-clearing intro', 'Visual proof within 12 seconds', 'Re-hook every 60–90 seconds'],
      card3Title: `Title & Thumbnail Concepts (${template.title})`,
      card3Content:
        `Concept 1 (Curiosity Gap): Clean 3-word visual + unmistakable contrast emotion.\nConcept 2 (Process / Transformation): Raw "Before" vs polished "After" frame.\nConcept 3 (Challenge / Proof): Concrete stake + single focal subject.`,
      card3Highlights: ['Test thumbnail at 180px width', 'Title + Thumbnail never repeat same words'],
      focusPreset: 'deep-strategist',
    };
  } else if (cat === 'Ads & Hooks' || cat === 'Sales' || template.toolMode === 'static-ad' || template.toolMode === 'hook-pack') {
    spec = {
      accent1: '#EC4899',
      accent2: '#38bdf8',
      accent3: '#10B981',
      icon1: '⚡',
      icon2: '🎯',
      icon3: '💰',
      sub1: `Winning angles & scroll-stop mechanics for ${template.title}`,
      sub2: 'Buyer objections, desire triggers & proof stack',
      sub3: 'Direct-response CTA, urgency & offer framing',
      group3Title: 'Conversion & Offer Stack',
      card2Title: `Objection & Desire Matrix — ${template.title}`,
      card2Content:
        `Core Frustration: What your buyer already tried that wasted time or money.\nSkepticism Killer: One undeniable visual demo or real metric inside the first 4 seconds.\nDream Outcome: Specific transformation framed in concrete daily life—not vague hype.`,
      card2Highlights: ['Call out exact ICP in line 1', 'Show proof before pitching offer', '3 hook variations per core body'],
      card3Title: 'High-Converting CTA & Angle Tests',
      card3Content:
        `Angle A (Problem → Relief): Lead with the painful bottleneck.\nAngle B (Us vs Old Way): Visual side-by-side comparison.\nAngle C (Founder Demo): Raw handheld walkthrough with clear next step.`,
      card3Highlights: ['Single clear CTA action', 'Zero friction next step'],
      focusPreset: 'hook-specialist',
    };
  } else if (cat === 'Newsletters & VSLs' || cat === 'Copywriting' || template.toolMode === 'vsl-page' || template.toolMode === 'landing-page') {
    spec = {
      accent1: '#6366F1',
      accent2: '#2BB3C0',
      accent3: '#38bdf8',
      icon1: '✉️',
      icon2: '🧠',
      icon3: '🚀',
      sub1: `Core thesis & narrative lead for ${template.title}`,
      sub2: 'Unique mechanism, story proof & reader belief shifts',
      sub3: 'Subject lines, P.S. hooks & conversion bridge',
      group3Title: 'Subject Lines & Belief Bridge',
      card2Title: `Belief Shift & Mechanism (${template.title})`,
      card2Content:
        `Old Belief: What the audience thinks is holding them back.\nNew Mechanism: The exact framework/process behind "${template.title}".\nMicro-Story Proof: One lived moment, client win, or real behind-the-scenes lesson.\nActionable Takeaway: One step the reader can apply in 10 minutes today.`,
      card2Highlights: ['Write to 1 specific person', 'Lead with tension, not greetings', 'Short rhythmic paragraphs'],
      card3Title: '5 Curiosity Subject Line Angles',
      card3Content:
        `1. Contrarian confession about ${template.formatLabel}\n2. Specific number + real result breakdown\n3. "The mistake I almost shipped..." story opener\n4. Direct utility cheat sheet\n5. P.S. soft-offer bridge`,
      card3Highlights: ['Under 45 characters for mobile preview', 'Pair with intriguing preview text'],
      focusPreset: 'voice-match',
    };
  } else if (cat === 'Visuals' || template.toolMode === 'create-image') {
    spec = {
      accent1: '#A855F7',
      accent2: '#38bdf8',
      accent3: '#2BB3C0',
      icon1: '🎨',
      icon2: '📷',
      icon3: '💡',
      sub1: `Visual moodboard & composition specs for ${template.title}`,
      sub2: 'Camera framing, lighting ratios & color palette DNA',
      sub3: 'On-set shot list & post-grade finishing cues',
      group3Title: 'Lighting, Lens & Grade Specs',
      card2Title: `Visual Direction Brief — ${template.title}`,
      card2Content:
        `Focal Subject & Framing: Clean hero silhouette with strong figure-ground separation.\nLighting Direction: Motivated directional key light + controlled negative fill.\nMotion & Pacing: Intentional camera movement synced to sound design hits.`,
      card2Highlights: ['Motivated key + rim separation', 'Deliberate negative space for text', 'Consistent color mood across cuts'],
      card3Title: 'Shot Sequence & Visual Anchors',
      card3Content:
        `Shot 1 (0–2s): Hero macro or dramatic lighting reveal.\nShot 2 (2–6s): Wide context establishing the environment.\nShot 3 (6–12s): Tactile hands-in-frame detail or motion match cut.\nShot 4 (Payoff): Final graded hero frame.`,
      card3Highlights: ['Match cut between shot 2 and 3', 'Natural SFX layered under visual'],
      focusPreset: 'poppy-balanced',
    };
  } else {
    // IG Reels / TikTok / Creator Signature / Marketing / Power Users — tailored per template title & format
    const lowerTitle = `${template.title} ${template.description}`.toLowerCase();
    const isStory = lowerTitle.includes('story') || lowerTitle.includes('cinematic') || lowerTitle.includes('film');
    spec = {
      accent1: isStory ? '#2BB3C0' : '#38bdf8',
      accent2: isStory ? '#38bdf8' : '#10B981',
      accent3: '#EC4899',
      icon1: isStory ? '🎞️' : '🔥',
      icon2: isStory ? '🎥' : '⚡',
      icon3: '🚀',
      sub1: `Core creative angle & inspiration for ${template.title}`,
      sub2: isStory
        ? 'Visual storytelling beats, lighting & sound design pacing'
        : '0–3s hook tension, spoken delivery & visual pattern interrupts',
      sub3: 'Publish checklist, caption angle & engagement trigger',
      group3Title: isStory ? 'Shot List & Sound Design' : 'Hook Lab & Retention Beats',
      card2Title: isStory
        ? `Cinematic Beat Sheet — ${template.title}`
        : `0–3s Scroll-Stop & Pacing — ${template.title}`,
      card2Content: isStory
        ? `Opening Frame (0–2s): Start mid-action with strong visual contrast and ambient sound.\nTension Build (2–14s): Escalate stakes through 3 purposeful camera angles (wide → tight → detail).\nEmotional Turn (14–28s): Pause the music for the key insight line.\nFinal Frame: Clean visual callback that rewards re-watching.`
        : `Visual Hook (0–2s): Show the unmistakable end result or tension before explaining.\nSpoken Hook (0–3s): 1 crisp line (<11 words) that breaks a common assumption around "${template.title}".\nMid-Video Twist (12–20s): Introduce the unexpected proof or demo.\nLoop Ending: Tie the final sentence straight back into frame 1.`,
      card2Highlights: isStory
        ? ['Start mid-motion (zero dead air)', 'Visual shift every 2.5–4 seconds', 'Sound design drives the cut']
        : ['Pattern interrupt in first 1.5s', 'Spoken hook under 11 words', 'Seamless loop back to opening line'],
      card3Title: `Execution Plan (${template.formatLabel})`,
      card3Content:
        `Format Focus: ${template.formatLabel} · ${tagLine}\nStarter Angle: ${template.starterPrompt}\nComment Trigger: End with a sharp either/or question viewers want to debate.`,
      card3Highlights: ['Draft 3 hook openings first', 'Type /done in chat when ready for Content Studio'],
      focusPreset: isStory ? 'voice-match' : 'hook-specialist',
    };
  }

  const groups: AiBoardGroup[] = [
    {
      id: grp1Id,
      icon: spec.icon1,
      title: template.groupNames[0],
      subtitle: spec.sub1,
      x: 40,
      y: 40,
      width: 390,
      height: 310,
      accentColor: spec.accent1,
      createdAt: nowIso,
    },
    {
      id: grp2Id,
      icon: spec.icon2,
      title: template.groupNames[1],
      subtitle: spec.sub2,
      x: 40,
      y: 382,
      width: 390,
      height: 310,
      accentColor: spec.accent2,
      createdAt: nowIso,
    },
  ];

  const nodes: AiBoardNode[] = [
    {
      id: `node-${stamp}-brief`,
      kind: 'note',
      title: template.sampleCardTitle,
      x: 64,
      y: 108,
      width: 342,
      height: 215,
      zIndex: 2,
      accentColor: spec.accent1,
      content: template.sampleCardContent,
      highlights: (template.tags || []).slice(0, 3),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `node-${stamp}-craft`,
      kind: 'note',
      title: spec.card2Title,
      x: 64,
      y: 450,
      width: 342,
      height: 215,
      zIndex: 3,
      accentColor: spec.accent2,
      content: spec.card2Content,
      highlights: spec.card2Highlights,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const edges: AiBoardEdge[] = [
    {
      id: `edge-${stamp}-1`,
      sourceId: grp1Id,
      sourceType: 'group',
      targetId: chatId,
      label: template.groupNames[0],
    },
    {
      id: `edge-${stamp}-2`,
      sourceId: grp2Id,
      sourceType: 'group',
      targetId: chatId,
      label: template.groupNames[1],
    },
  ];

  if (spec.group3Title && spec.card3Title && spec.card3Content) {
    groups.push({
      id: grp3Id,
      icon: spec.icon3 || '✨',
      title: spec.group3Title,
      subtitle: spec.sub3 || 'Execution details wired to YouTuMax AI Agent',
      x: 40,
      y: 724,
      width: 390,
      height: 270,
      accentColor: spec.accent3 || '#6366F1',
      createdAt: nowIso,
    });
    nodes.push({
      id: `node-${stamp}-exec`,
      kind: 'note',
      title: spec.card3Title,
      x: 64,
      y: 792,
      width: 342,
      height: 180,
      zIndex: 4,
      accentColor: spec.accent3 || '#6366F1',
      content: spec.card3Content,
      highlights: spec.card3Highlights || [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    edges.push({
      id: `edge-${stamp}-3`,
      sourceId: grp3Id,
      sourceType: 'group',
      targetId: chatId,
      label: spec.group3Title,
    });
  }

  nodes.push({
    id: chatId,
    kind: 'chat',
    title: `${template.formatLabel} AI Chat`,
    x: 510,
    y: 58,
    width: 530,
    height: 660,
    zIndex: 5,
    accentColor: '#6366F1',
    content: '',
    chatFocusPreset: spec.focusPreset,
    chatBrandId: brandId,
    chatMessages: [
      {
        id: `msg-${stamp}-init`,
        role: 'assistant',
        text: `Dedicated board created: **${template.title}** (${template.category} · ${template.formatLabel}).\n\nAll ${groups.length} custom groups are wired into this chat. Drop extra links or clips into your groups, use the bottom toolbar to add cards or Mindmap branches, or run this tailored starter prompt:\n\n> ${template.starterPrompt}\n\nWhen you're happy with your draft, type \`/done\` (or "I'm done") to spawn your **Ready Post** for Content Studio.`,
        toolMode: template.toolMode,
        focusPreset: spec.focusPreset,
        connectedSourceCount: groups.length,
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return {
    id: boardId,
    title: template.title,
    description: template.description,
    brandId,
    ...(folderId ? { folderId } : {}),
    templateId: template.id,
    viewport: { x: 40, y: 104, zoom: 0.84 },
    groups,
    nodes,
    edges,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const BOARD_TOP_CHROME_CLEARANCE_PX = 124;
export const BOARD_LEFT_DOCK_CLEARANCE_PX = 148;
export const BOARD_BOTTOM_DOCK_CLEARANCE_PX = 108;

export const DEFAULT_BOARD_VIEWPORT = { x: 40, y: 104, zoom: 0.84 } as const;

export function ensureBoardTopClearanceViewport(
  viewport?: { x: number; y: number; zoom: number } | null
): { x: number; y: number; zoom: number } {
  if (!viewport || !Number.isFinite(viewport.x) || !Number.isFinite(viewport.y)) {
    return { ...DEFAULT_BOARD_VIEWPORT };
  }
  const zoom = Number.isFinite(viewport.zoom) ? viewport.zoom : 0.84;
  // Migrate only untouched legacy initial framing defaults (y <= 36 with x = 40 or 56)
  // so top canvas nodes never render clipped behind the 112px AI Helper / top-center chrome.
  if ((viewport.x === 40 || viewport.x === 56) && viewport.y <= 36) {
    return { x: viewport.x, y: 104, zoom };
  }
  return { x: viewport.x, y: viewport.y, zoom };
}

/**
 * Ensures untouched default board viewports on desktop (>= 768px, non-fullscreen)
 * start past the dual left floating dock (x=16..126px) so Inspiration & Outliers
 * and 10 Hooks chips are never overlapped by the left dock.
 */
export function ensureBoardDesktopSafeViewport(
  viewport?: { x: number; y: number; zoom: number } | null,
  options?: { isDesktop?: boolean; isBoardFullscreen?: boolean }
): { x: number; y: number; zoom: number } {
  const base = ensureBoardTopClearanceViewport(viewport);
  const isDesktop = options?.isDesktop ?? false;
  const isBoardFullscreen = options?.isBoardFullscreen ?? false;
  if (isDesktop && !isBoardFullscreen) {
    if ((base.x === 40 || base.x === 56) && base.y === 104) {
      return { x: 128, y: base.y, zoom: base.zoom };
    }
  }
  return base;
}

export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = 4
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > thresholdPx;
}

export function computeBoardFitViewport(
  board: AiBoard,
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number; zoom: number } {
  const boxes = [
    ...board.groups.map((g) => ({ x: g.x, y: g.y, w: g.width, h: g.height })),
    ...board.nodes.map((n) => ({ x: n.x, y: n.y, w: n.width, h: n.height })),
  ];
  if (boxes.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { ...DEFAULT_BOARD_VIEWPORT, x: 128, zoom: 1 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }

  const isMobile = canvasWidth < 768;
  const padLeft = isMobile ? 16 : canvasWidth >= 1024 ? Math.max(BOARD_LEFT_DOCK_CLEARANCE_PX, 196) : 84;
  const padRight = isMobile ? 16 : 44;
  const padTop = isMobile ? 72 : BOARD_TOP_CHROME_CLEARANCE_PX;
  const padBottom = isMobile ? 140 : Math.max(BOARD_BOTTOM_DOCK_CLEARANCE_PX, 108);
  const availW = Math.max(200, canvasWidth - padLeft - padRight);
  const availH = Math.max(180, canvasHeight - padTop - padBottom);
  const contentW = Math.max(200, maxX - minX);
  const contentH = Math.max(200, maxY - minY);
  const scaleX = availW / contentW;
  const scaleY = availH / contentH;
  const rawScale = Math.min(scaleX, scaleY);
  const minZoom = isMobile ? 0.22 : 0.32;
  const zoom = Math.max(minZoom, Math.min(1.12, Math.floor(rawScale * 100) / 100));

  const x = Math.round(padLeft + Math.max(0, (availW - contentW * zoom) / 2) - minX * zoom);
  const y = Math.round(padTop + Math.max(0, (availH - contentH * zoom) / 2) - minY * zoom);

  return { x, y, zoom };
}

/**
 * Converts any AI Board script/chat output into a ready-to-edit YouTuMax ScriptBlueprint.
 * First attempts structured beat parsing (preserving timestamps, visual actions, on-screen text,
 * and spoken lines); falls back to clean sentence/paragraph distribution with zero markdown mess
 * and zero placeholder stubs.
 */
export function convertBoardOutputToScriptBlueprint(params: {
  title: string;
  content: string;
  brandName?: string;
  dayNumber?: number;
  seriesTotal?: number;
}): ScriptBlueprint {
  const structured = parseStructuredScriptFromMarkdown(params);
  if (structured) {
    return structured;
  }

  const nowIso = new Date().toISOString();
  const stamp = Date.now();
  const cleanedRaw = stripChatMarkdown(params.content || '');
  const cleanTitle =
    clampText(
      stripChatMarkdown(params.title || '') || extractCleanScriptTitleHint(cleanedRaw, 'AI Script Draft'),
      160
    ).trim() || 'AI Script Draft';

  const rawParagraphs = (params.content || '')
    .split(/\n{2,}/)
    .map((p) => stripChatMarkdown(p))
    .filter((p) => p.length > 0);

  // Split into clean sentences so short plain drafts distribute naturally without placeholder stubs
  const sentences = cleanedRaw
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const units = rawParagraphs.length >= 4 ? rawParagraphs : sentences.length > rawParagraphs.length ? sentences : rawParagraphs;

  const segments = [
    { timeSegment: '0:00–0:04', section: 'Visual Hook' },
    { timeSegment: '0:04–0:10', section: 'Agitate / Setup' },
    { timeSegment: '0:10–0:18', section: 'Step 1 / Proof' },
    { timeSegment: '0:18–0:26', section: 'Step 2 / Escalation' },
    { timeSegment: '0:26–0:34', section: 'Step 3 / Secret Sauce' },
    { timeSegment: '0:34–0:40', section: 'CTA & Payoff' },
  ];

  // Distribute units across the 6 beats proportionally when >= 6 units, or keep clean editable beats without ugly placeholders
  const distributed: string[] = segments.map((_, idx) => {
    if (units.length === 0) return '';
    if (units.length <= segments.length) {
      return units[idx] || '';
    }
    const start = Math.floor((idx * units.length) / segments.length);
    const end = Math.floor(((idx + 1) * units.length) / segments.length);
    return units.slice(start, Math.max(start + 1, end)).join(' ');
  });

  const timeline = segments.map((seg, idx) => {
    const chunk = distributed[idx] || '';
    const firstWords = chunk
      .replace(/[^\w\s'-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 4)
      .join(' ')
      .toUpperCase();

    return {
      id: `beat-${stamp}-${idx + 1}`,
      timeSegment: seg.timeSegment,
      section: seg.section,
      visualCue: idx === 0 ? 'Punchy visual proof opener + clean camera framing' : 'Cut to B-roll or tight reframe',
      onScreenText: clampText(firstWords || seg.section.toUpperCase(), 48),
      spokenScript: clampText(chunk, 900),
    };
  });

  const brandLabel = params.brandName || 'YouTuMax';
  const brandSlug = brandLabel.toLowerCase().replace(/[^a-z0-9]/g, '') || 'creator';

  return {
    id: `script-board-${stamp}`,
    dayNumber: params.dayNumber ?? 1,
    seriesTotal: params.seriesTotal ?? 30,
    title: cleanTitle,
    subtitle: `Sent from ${brandLabel} AI Chat`,
    category: brandLabel,
    targetLength: '~40 seconds',
    goal: clampText(units[0] || cleanTitle, 320),
    studioSetup: {
      framingAndLighting: 'Clean, well-lit framing tailored to your setup and environment.',
      bRollNeeded: 'Visual proof shots, close-ups, and step-by-step cutaways.',
    },
    timeline,
    caption: clampText(
      `${cleanTitle}\n\nSave this breakdown to revisit later.\n\n#${brandSlug} #contentcreator`,
      1800
    ),
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Converts an AI Board carousel outline / output into a ready-to-design CarouselDeck.
 */
export function convertBoardOutputToCarouselDeck(params: {
  title: string;
  content: string;
  brandName?: string;
  aspectRatio?: '4:5' | '3:4' | '16:9';
}): CarouselDeck {
  const nowIso = new Date().toISOString();
  const stamp = Date.now();
  const cleanTitle = clampText(params.title || 'AI Board Carousel', 140).trim() || 'AI Board Carousel';

  // Try parsing slide blocks from markdown ("Slide 1:" or numbered lists)
  const rawChunks = (params.content || '')
    .split(/(?=(?:^|\n)(?:\*{0,2}Slide\s+\d+|#{1,3}\s*Slide\s+\d+|\d+\.\s))/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const slideCount = Math.max(5, Math.min(8, rawChunks.length || 6));
  const defaultRoles = [
    'Hook Cover',
    'The Problem',
    'Key Shift',
    'Step 1',
    'Step 2',
    'Proof / Example',
    'Summary',
    'Save CTA',
  ];

  const slides = Array.from({ length: slideCount }, (_, idx) => {
    const raw = rawChunks[idx] || '';
    const lines = raw
      .split('\n')
      .map((l) => l.replace(/^[\-*#>\d.)\s]+/, '').replace(/\*\*/g, '').trim())
      .filter(Boolean);
    const headline = clampText(
      lines[0] || (idx === 0 ? cleanTitle : defaultRoles[idx] || `Slide ${idx + 1}`),
      110
    );
    const bodyCopy = clampText(
      lines.slice(1).join(' ') || (idx === 0 ? 'Swipe to steal the exact breakdown.' : raw.slice(0, 260)),
      420
    );

    return {
      id: `cslide-${stamp}-${idx + 1}`,
      slideNumber: idx + 1,
      role: defaultRoles[idx] || `Slide ${idx + 1}`,
      headline,
      bodyCopy,
      visualDirection:
        idx === 0
          ? 'High-contrast cover frame with bold centered headline'
          : 'Clean editorial layout with generous negative space and crisp visual cue',
      layoutCue: idx === 0 ? 'Hero Cover' : idx === slideCount - 1 ? 'CTA Card' : 'Point + Proof',
    };
  });

  const resolvedBrand = resolveWorkspaceBrandName(params.brandName);
  return {
    id: `cdeck-board-${stamp}`,
    title: cleanTitle,
    subtitle: `Built in ${resolvedBrand} AI Board`,
    formatLabel: `${resolvedBrand} Swipe System`,
    slides,
    slideOrder: slides.map((s) => s.id),
    caption: clampText(
      `${cleanTitle}\n\nBookmark this carousel so you have the blueprint ready before your next upload.`,
      1800
    ),
    aspectRatio: params.aspectRatio || '4:5',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Strict Firestore payload sanitizers enforcing all field length and array bounds.
 */
export function sanitizeBrandProfileForCloud(brand: BrandProfile): BrandProfile {
  const nowIso = new Date().toISOString();
  const clampSlider = (val: unknown, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(100, Math.round(val))) : fallback;

  return {
    id: clampText(brand.id || `brand-${Date.now()}`, 120),
    name: clampText(brand.name || 'Untitled Brand', 120).trim() || 'Untitled Brand',
    handle: clampText(brand.handle, 80),
    ...(brand.tagline ? { tagline: clampText(brand.tagline, 240) } : {}),
    niche: clampText(brand.niche, 240),
    ...(brand.roleTitle ? { roleTitle: clampText(brand.roleTitle, 140) } : {}),
    ...(brand.businessSummary ? { businessSummary: clampText(brand.businessSummary, 1400) } : {}),
    ...(brand.writingStyle ? { writingStyle: clampText(brand.writingStyle, 1400) } : {}),
    ...(brand.brandSummary ? { brandSummary: clampText(brand.brandSummary, 1600) } : {}),
    ...(Array.isArray(brand.contentPillars)
      ? {
          contentPillars: brand.contentPillars
            .slice(0, 12)
            .map((p) => clampText(p, 160))
            .filter(Boolean),
        }
      : {}),
    toneChillHype: clampSlider(brand.toneChillHype, 38),
    toneFilteredUnhinged: clampSlider(brand.toneFilteredUnhinged, 34),
    ...(Array.isArray(brand.customDetails)
      ? {
          customDetails: brand.customDetails.slice(0, 16).map((d, idx) => ({
            id: clampText(d.id || `detail-${idx}`, 80),
            label: clampText(d.label, 120),
            value: clampText(d.value, 1000),
          })),
        }
      : {}),
    ...(Array.isArray(brand.connectedWebsites)
      ? {
          connectedWebsites: brand.connectedWebsites
            .slice(0, 12)
            .map((w) => clampText(w, 300))
            .filter(Boolean),
        }
      : {}),
    avatarColor: /^#[0-9a-fA-F]{3,8}$/.test(brand.avatarColor || '') ? brand.avatarColor : '#38bdf8',
    isDefault: Boolean(brand.isDefault),
    socialLinks: {
      instagram: clampText(brand.socialLinks?.instagram, 300),
      youtube: clampText(brand.socialLinks?.youtube, 300),
      tiktok: clampText(brand.socialLinks?.tiktok, 300),
      linkedin: clampText(brand.socialLinks?.linkedin, 300),
      ...(brand.socialLinks?.facebook ? { facebook: clampText(brand.socialLinks.facebook, 300) } : {}),
      ...(brand.socialLinks?.x ? { x: clampText(brand.socialLinks.x, 300) } : {}),
      website: clampText(brand.socialLinks?.website, 300),
    },
    voiceSummary: clampText(brand.voiceSummary, 1600),
    toneAttributes: (brand.toneAttributes || []).slice(0, 12).map((t) => clampText(t, 60)).filter(Boolean),
    speakingStyle: clampText(brand.speakingStyle, 1200),
    topPhrases: (brand.topPhrases || []).slice(0, 12).map((p) => clampText(p, 180)).filter(Boolean),
    targetAudience: clampText(brand.targetAudience, 1000),
    coreOffer: clampText(brand.coreOffer, 1000),
    avoidRules: (brand.avoidRules || []).slice(0, 12).map((r) => clampText(r, 220)).filter(Boolean),
    sampleScripts: (brand.sampleScripts || []).slice(0, 6).map((s) => clampText(s, 2500)).filter(Boolean),
    createdAt: clampText(brand.createdAt || nowIso, 60),
    updatedAt: clampText(brand.updatedAt || nowIso, 60),
  };
}

function sanitizeChatMessageForCloud(m: AiBoardChatMessage, mIdx: number, nowIso: string): AiBoardChatMessage {
  return {
    id: clampText(m.id || `msg-${mIdx}`, 120),
    role: m.role === 'user' ? 'user' : 'assistant',
    text: clampText(m.text, 6000),
    ...(m.toolMode ? { toolMode: m.toolMode } : {}),
    ...(m.focusPreset ? { focusPreset: m.focusPreset } : {}),
    ...(typeof m.connectedSourceCount === 'number'
      ? { connectedSourceCount: Math.max(0, Math.min(99, Math.round(m.connectedSourceCount))) }
      : {}),
    ...(typeof m.estimatedTokens === 'number' && Number.isFinite(m.estimatedTokens)
      ? { estimatedTokens: Math.max(0, Math.min(200_000, Math.round(m.estimatedTokens))) }
      : {}),
    ...(typeof m.rating === 'number' && Number.isFinite(m.rating)
      ? { rating: Math.max(1, Math.min(5, Math.round(m.rating))) }
      : {}),
    ...(typeof m.landingPageHtml === 'string' && m.landingPageHtml.length > 0
      ? { landingPageHtml: clampText(m.landingPageHtml, 24_000) }
      : {}),
    ...(Array.isArray(m.presentationSlides) && m.presentationSlides.length > 0
      ? {
          presentationSlides: m.presentationSlides.slice(0, 12).map((sl) => ({
            title: clampText(sl.title, 140),
            bullets: (sl.bullets || []).slice(0, 6).map((b) => clampText(b, 240)),
            ...(sl.speakerNote ? { speakerNote: clampText(sl.speakerNote, 400) } : {}),
          })),
        }
      : {}),
    ...(Array.isArray(m.citations) && m.citations.length > 0
      ? {
          citations: m.citations
            .filter((c) => c && typeof c.uri === 'string' && /^https?:\/\//i.test(c.uri))
            .slice(0, 8)
            .map((c) => ({
              title: clampText(c.title || c.uri, 120),
              uri: clampText(c.uri, 500),
            })),
        }
      : {}),
    ...(typeof m.imageDataUrl === 'string' &&
    m.imageDataUrl.startsWith('data:image/') &&
    m.imageDataUrl.length <= 120_000
      ? { imageDataUrl: m.imageDataUrl }
      : {}),
    createdAt: clampText(m.createdAt || nowIso, 60),
  };
}

export function sanitizeAiBoardForCloud(board: AiBoard): AiBoard {
  const nowIso = new Date().toISOString();
  const validNodeKinds = new Set<AiBoardNode['kind']>([
    'link',
    'note',
    'voice',
    'file',
    'image',
    'mindmap',
    'output',
    'chat',
    'website',
    'annotation',
    'image-editor',
    'creator-profile',
    'content-project',
    'visual-blueprint',
  ]);
  const validPlatforms = new Set<SocialPlatform>([
    'youtube',
    'instagram',
    'tiktok',
    'linkedin',
    'facebook',
    'x',
    'web',
    'other',
  ]);

  const sanitizedNodes: AiBoardNode[] = (board.nodes || []).slice(0, 80).map((n, idx) => {
    const safeImage =
      typeof n.imageDataUrl === 'string' &&
      n.imageDataUrl.startsWith('data:image/') &&
      n.imageDataUrl.length <= 160_000
        ? n.imageDataUrl
        : undefined;

    return {
      id: clampText(n.id || `node-${idx}`, 120),
      kind: validNodeKinds.has(n.kind) ? n.kind : 'note',
      title: clampText(n.title || 'Untitled Card', 180),
      x: Number.isFinite(n.x) ? Math.max(-20000, Math.min(20000, Math.round(n.x))) : 80,
      y: Number.isFinite(n.y) ? Math.max(-20000, Math.min(20000, Math.round(n.y))) : 80,
      width: Number.isFinite(n.width) ? Math.max(160, Math.min(1400, Math.round(n.width))) : 320,
      height: Number.isFinite(n.height) ? Math.max(64, Math.min(1400, Math.round(n.height))) : 180,
      zIndex: Number.isFinite(n.zIndex) ? Math.max(1, Math.min(999, Math.round(n.zIndex))) : idx + 1,
      accentColor: /^#[0-9a-fA-F]{3,8}$/.test(n.accentColor || '') ? n.accentColor : '#38bdf8',
      ...(n.collapsed ? { collapsed: true } : {}),
      ...(n.brandTagId ? { brandTagId: clampText(n.brandTagId, 120) } : {}),
      content: clampText(n.content, 6000),
      ...(n.sourceUrl ? { sourceUrl: clampText(n.sourceUrl, 500) } : {}),
      ...(n.platform && validPlatforms.has(n.platform) ? { platform: n.platform } : {}),
      ...(Array.isArray(n.highlights) && n.highlights.length > 0
        ? {
            highlights: n.highlights
              .slice(0, 10)
              .map((h) => clampText(h, 240))
              .filter(Boolean),
          }
        : {}),
      ...(safeImage ? { imageDataUrl: safeImage } : {}),
      ...(typeof n.thumbnailUrl === 'string' && (/^https?:\/\//i.test(n.thumbnailUrl.trim()) || n.thumbnailUrl.trim().startsWith('/api/'))
        ? { thumbnailUrl: clampText(n.thumbnailUrl.trim(), 500) }
        : {}),
      ...(typeof n.videoUrl === 'string' && (/^https?:\/\//i.test(n.videoUrl.trim()) || n.videoUrl.trim().startsWith('/api/'))
        ? { videoUrl: clampText(n.videoUrl.trim(), 600) }
        : {}),
      ...(typeof n.localMediaId === 'string' && n.localMediaId.trim()
        ? { localMediaId: clampText(n.localMediaId.trim(), 120) }
        : {}),
      ...(typeof n.compressionLabel === 'string' && n.compressionLabel.trim()
        ? { compressionLabel: clampText(n.compressionLabel.trim(), 120) }
        : {}),
      ...(typeof n.durationSeconds === 'number' && Number.isFinite(n.durationSeconds)
        ? { durationSeconds: Math.max(0, Math.min(3600, Math.round(n.durationSeconds))) }
        : {}),
      ...(n.fileName ? { fileName: clampText(n.fileName, 180) } : {}),
      ...(n.mindmapLevel === 0 || n.mindmapLevel === 1 || n.mindmapLevel === 2
        ? { mindmapLevel: n.mindmapLevel }
        : {}),
      ...(n.outputFormat ? { outputFormat: n.outputFormat } : {}),
      ...(n.annotationStyle
        ? {
            annotationStyle: {
              fontSize: Math.max(14, Math.min(96, Math.round(n.annotationStyle.fontSize || 34))),
              bold: Boolean(n.annotationStyle.bold),
              italic: Boolean(n.annotationStyle.italic),
              align:
                n.annotationStyle.align === 'center' || n.annotationStyle.align === 'right'
                  ? n.annotationStyle.align
                  : 'left',
              ...(n.annotationStyle.textColor
                ? { textColor: clampText(n.annotationStyle.textColor, 20) }
                : {}),
              ...(n.annotationStyle.bgColor
                ? { bgColor: clampText(n.annotationStyle.bgColor, 30) }
                : {}),
            },
          }
        : {}),
      ...(n.imageEditorConfig
        ? {
            imageEditorConfig: {
              aspectRatio: n.imageEditorConfig.aspectRatio || '16:9',
              batchCount: Math.max(1, Math.min(4, Math.round(n.imageEditorConfig.batchCount || 2))),
              quality: n.imageEditorConfig.quality || 'high',
              prompt: clampText(n.imageEditorConfig.prompt, 1200),
              ...(typeof n.imageEditorConfig.referenceImageDataUrl === 'string' &&
              n.imageEditorConfig.referenceImageDataUrl.length <= 140_000
                ? { referenceImageDataUrl: n.imageEditorConfig.referenceImageDataUrl }
                : {}),
              ...(Array.isArray(n.imageEditorConfig.variants)
                ? {
                    variants: n.imageEditorConfig.variants.slice(0, 4).map((v, vIdx) => ({
                      id: clampText(v.id || `var-${vIdx}`, 80),
                      title: clampText(v.title, 120),
                      imageDataUrl:
                        typeof v.imageDataUrl === 'string' && v.imageDataUrl.length <= 120_000
                          ? v.imageDataUrl
                          : '',
                      summary: clampText(v.summary, 280),
                    })),
                  }
                : {}),
              ...(Array.isArray(n.imageEditorConfig.history)
                ? {
                    history: n.imageEditorConfig.history.slice(0, 6).map((h, hIdx) => ({
                      id: clampText(h.id || `hist-${hIdx}`, 80),
                      prompt: clampText(h.prompt, 400),
                      createdAt: clampText(h.createdAt || nowIso, 60),
                      variants: (h.variants || []).slice(0, 4).map((v, vIdx) => ({
                        id: clampText(v.id || `hvar-${vIdx}`, 80),
                        title: clampText(v.title, 120),
                        imageDataUrl:
                          typeof v.imageDataUrl === 'string' && v.imageDataUrl.length <= 90_000
                            ? v.imageDataUrl
                            : '',
                        summary: clampText(v.summary, 240),
                      })),
                    })),
                  }
                : {}),
            },
          }
        : {}),
      ...(n.creatorProfileData
        ? {
            creatorProfileData: {
              handle: clampText(n.creatorProfileData.handle, 80),
              displayName: clampText(n.creatorProfileData.displayName, 120),
              platform: validPlatforms.has(n.creatorProfileData.platform)
                ? n.creatorProfileData.platform
                : 'instagram',
              followersLabel: clampText(n.creatorProfileData.followersLabel, 40),
              postsCountLabel: clampText(n.creatorProfileData.postsCountLabel, 40),
              mode: n.creatorProfileData.mode || 'latest-outliers',
              limit: Math.max(3, Math.min(20, Math.round(n.creatorProfileData.limit || 10))),
              lastSyncedLabel: clampText(n.creatorProfileData.lastSyncedLabel, 80),
              autoRefreshDaily: Boolean(n.creatorProfileData.autoRefreshDaily),
              posts: (n.creatorProfileData.posts || []).slice(0, 10).map((p, pIdx) => ({
                id: clampText(p.id || `cp-${pIdx}`, 80),
                title: clampText(p.title, 140),
                viewsLabel: clampText(p.viewsLabel, 40),
                likesLabel: clampText(p.likesLabel, 40),
                outlierMultiplier: clampText(p.outlierMultiplier, 40),
                isOutlier: Boolean(p.isOutlier),
                publishedLabel: clampText(p.publishedLabel, 40),
                ...(p.sourceUrl ? { sourceUrl: clampText(p.sourceUrl, 400) } : {}),
              })),
            },
          }
        : {}),
      ...(n.contentProjectData
        ? {
            contentProjectData: {
              title: clampText(n.contentProjectData.title, 160),
              postText: clampText(n.contentProjectData.postText, 6000),
              status: n.contentProjectData.status || 'draft',
              targetChannels: (n.contentProjectData.targetChannels || [])
                .filter((c) => validPlatforms.has(c))
                .slice(0, 6),
              ...(n.contentProjectData.scheduledAt
                ? { scheduledAt: clampText(n.contentProjectData.scheduledAt, 60) }
                : {}),
              ...(n.contentProjectData.mediaKind
                ? { mediaKind: n.contentProjectData.mediaKind }
                : {}),
              ...(n.contentProjectData.productionFormat &&
              ALL_PRODUCTION_FORMATS.includes(n.contentProjectData.productionFormat)
                ? { productionFormat: n.contentProjectData.productionFormat }
                : {}),
              ...(n.contentProjectData.audioDirection
                ? { audioDirection: clampText(n.contentProjectData.audioDirection, 240) }
                : {}),
              ...(n.contentProjectData.summaryLine
                ? { summaryLine: clampText(n.contentProjectData.summaryLine, 240) }
                : {}),
              ...(n.contentProjectData.sourceChatNodeId
                ? { sourceChatNodeId: clampText(n.contentProjectData.sourceChatNodeId, 120) }
                : {}),
              ...(n.contentProjectData.readyProject
                ? {
                    readyProject: normalizeReadyProjectPayload(
                      n.contentProjectData.readyProject,
                      n.contentProjectData.productionFormat || 'talking_head'
                    ),
                  }
                : {}),
            },
          }
        : {}),
      ...(n.visualBlueprintData
        ? {
            visualBlueprintData: {
              sourceAnalysisId: clampText(
                n.visualBlueprintData.sourceAnalysisId ||
                  (n.visualBlueprintData as { analysisId?: string }).analysisId ||
                  n.id,
                120
              ),
              importedAtIso:
                clampText(n.visualBlueprintData.importedAtIso, 80) || new Date().toISOString(),
              videoTitle: clampText(n.visualBlueprintData.videoTitle, 180),
              ...(n.visualBlueprintData.remixedConcept
                ? { remixedConcept: clampText(n.visualBlueprintData.remixedConcept, 400) }
                : {}),
              blueprintSummary: {
                totalDurationSec: Number(n.visualBlueprintData.blueprintSummary?.totalDurationSec || 15),
                totalCuts: Math.max(
                  1,
                  Math.round(Number(n.visualBlueprintData.blueprintSummary?.totalCuts || 1))
                ),
                averageShotLengthSec: Number(
                  n.visualBlueprintData.blueprintSummary?.averageShotLengthSec || 2
                ),
                hookCutsFirst3Sec: Math.max(
                  0,
                  Math.round(Number(n.visualBlueprintData.blueprintSummary?.hookCutsFirst3Sec || 1))
                ),
                pacingStyle: clampText(n.visualBlueprintData.blueprintSummary?.pacingStyle, 140),
                colorAndMoodOverview: clampText(
                  n.visualBlueprintData.blueprintSummary?.colorAndMoodOverview,
                  260
                ),
                audioStrategy: clampText(
                  n.visualBlueprintData.blueprintSummary?.audioStrategy,
                  260
                ),
              },
              scenes: (n.visualBlueprintData.scenes || []).slice(0, 48).map((sc, sIdx) => ({
                sceneNumber: Math.max(1, Math.round(Number(sc.sceneNumber || sIdx + 1))),
                startSec: Number(sc.startSec || 0),
                endSec: Number(sc.endSec || 1),
                durationSec: Number(sc.durationSec || 1),
                keyframeSec: Number(sc.keyframeSec || 0.5),
                shotSize: clampText(sc.shotSize, 80),
                cameraAngle: clampText(sc.cameraAngle, 80),
                lensAndDepth: clampText(sc.lensAndDepth, 100),
                cameraMovement: clampText(sc.cameraMovement, 100),
                lightingAndFraming: clampText(sc.lightingAndFraming, 240),
                actionAndSubject: clampText(sc.actionAndSubject, 280),
                onScreenText: clampText(sc.onScreenText, 180),
                cutAndAudioTrigger: clampText(sc.cutAndAudioTrigger, 200),
                soloCreatorTip: clampText(sc.soloCreatorTip, 220),
                setupGroup: normalizeSetupGroup(sc.setupGroup, sc.cameraMovement, sc.shotSize),
                ...(sc.yourRecreation ? { yourRecreation: clampText(sc.yourRecreation, 360) } : {}),
                ...(sc.thumbnailId
                  ? { thumbnailId: clampText(sc.thumbnailId, 160) }
                  : sc.thumbnailDataUrl
                    ? {
                        thumbnailId: `bpthumb:${clampText(n.visualBlueprintData?.sourceAnalysisId || n.id || 'bp', 64).replace(/[^a-zA-Z0-9_-]/g, '') || 'bp'}:s${Math.max(1, Math.round(Number(sc.sceneNumber || sIdx + 1)))}:thumb`,
                      }
                    : {}),
                ...(sc.customImageId
                  ? { customImageId: clampText(sc.customImageId, 160) }
                  : sc.customImageDataUrl
                    ? {
                        customImageId: `bpthumb:${clampText(n.visualBlueprintData?.sourceAnalysisId || n.id || 'bp', 64).replace(/[^a-zA-Z0-9_-]/g, '') || 'bp'}:s${Math.max(1, Math.round(Number(sc.sceneNumber || sIdx + 1)))}:custom`,
                      }
                    : {}),
              })),
              ...(Array.isArray(n.visualBlueprintData.remixedVoiceover)
                ? {
                    remixedVoiceover: n.visualBlueprintData.remixedVoiceover
                      .slice(0, 48)
                      .map((vo) => ({
                        sceneNumber: Math.max(1, Math.round(Number(vo.sceneNumber || 1))),
                        startSec: Number(vo.startSec || 0),
                        endSec: Number(vo.endSec || 1),
                        spokenLine: clampText(vo.spokenLine, 260),
                      })),
                  }
                : {}),
            },
          }
        : {}),
      ...(n.scrapedAtLabel ? { scrapedAtLabel: clampText(n.scrapedAtLabel, 80) } : {}),
      ...(n.scrapedDomain ? { scrapedDomain: clampText(n.scrapedDomain, 160) } : {}),
      ...(n.kind === 'chat'
        ? {
            chatFocusPreset: n.chatFocusPreset || 'poppy-balanced',
            ...(n.chatProductionFormat
              ? { chatProductionFormat: n.chatProductionFormat }
              : {}),
            chatBrandId: n.chatBrandId === null ? null : clampText(n.chatBrandId || board.brandId, 120),
            ...(n.chatSkillId ? { chatSkillId: clampText(n.chatSkillId, 120) } : {}),
            ...(n.activeChatThreadId
              ? { activeChatThreadId: clampText(n.activeChatThreadId, 120) }
              : {}),
            ...(n.chatSettings ? { chatSettings: { ...n.chatSettings } } : {}),
            ...(Array.isArray(n.chatThreads)
              ? {
                  chatThreads: n.chatThreads.slice(0, 12).map((th, tIdx) => ({
                    id: clampText(th.id || `thread-${tIdx}`, 120),
                    title: clampText(th.title || `Conversation ${tIdx + 1}`, 120),
                    updatedAt: clampText(th.updatedAt || nowIso, 60),
                    messages: (th.messages || [])
                      .slice(-24)
                      .map((m, mIdx) => sanitizeChatMessageForCloud(m, mIdx, nowIso)),
                  })),
                }
              : {}),
            chatMessages: (n.chatMessages || [])
              .slice(-30)
              .map((m, mIdx) => sanitizeChatMessageForCloud(m, mIdx, nowIso)),
          }
        : {}),
      createdAt: clampText(n.createdAt || nowIso, 60),
      updatedAt: clampText(n.updatedAt || nowIso, 60),
    };
  });

  const sanitizedGroups: AiBoardGroup[] = (board.groups || []).slice(0, 20).map((g, idx) => ({
    id: clampText(g.id || `grp-${idx}`, 120),
    title: clampText(g.title || 'Group', 120),
    subtitle: clampText(g.subtitle, 200),
    ...(g.icon ? { icon: clampText(g.icon, 16) } : {}),
    ...(g.collapsed ? { collapsed: true } : {}),
    ...(g.brandId ? { brandId: clampText(g.brandId, 120) } : {}),
    x: Number.isFinite(g.x) ? Math.max(-20000, Math.min(20000, Math.round(g.x))) : 40,
    y: Number.isFinite(g.y) ? Math.max(-20000, Math.min(20000, Math.round(g.y))) : 40,
    width: Number.isFinite(g.width) ? Math.max(240, Math.min(2400, Math.round(g.width))) : 380,
    height: Number.isFinite(g.height) ? Math.max(120, Math.min(2400, Math.round(g.height))) : 320,
    accentColor: /^#[0-9a-fA-F]{3,8}$/.test(g.accentColor || '') ? g.accentColor : '#38bdf8',
    createdAt: clampText(g.createdAt || nowIso, 60),
  }));

  const sanitizedEdges: AiBoardEdge[] = (board.edges || []).slice(0, 120).map((e, idx) => ({
    id: clampText(e.id || `edge-${idx}`, 120),
    sourceId: clampText(e.sourceId, 120),
    sourceType: e.sourceType === 'group' ? 'group' : 'node',
    targetId: clampText(e.targetId, 120),
    ...(e.label ? { label: clampText(e.label, 80) } : {}),
    ...(e.isPaused ? { isPaused: true } : {}),
  }));

  const sanitizedSnapshots: BoardVersionSnapshot[] | undefined = Array.isArray(board.versionHistory)
    ? board.versionHistory.slice(-15).map((snap, sIdx) => ({
        id: clampText(snap.id || `ver-${sIdx}`, 120),
        versionNumber: Math.max(1, Math.round(snap.versionNumber || sIdx + 1)),
        authorName: clampText(snap.authorName || 'Creator', 80),
        summary: clampText(snap.summary || 'Board snapshot', 220),
        nodeCount: Math.max(0, Math.round(snap.nodeCount || snap.nodes?.length || 0)),
        groupCount: Math.max(0, Math.round(snap.groupCount || snap.groups?.length || 0)),
        edgeCount: Math.max(0, Math.round(snap.edgeCount || snap.edges?.length || 0)),
        createdAt: clampText(snap.createdAt || nowIso, 60),
        nodes: (snap.nodes || []).slice(0, 40).map((n) => ({
          ...n,
          content: clampText(n.content, 1200),
          imageDataUrl: undefined,
          chatMessages: undefined,
          chatThreads: undefined,
        })),
        groups: (snap.groups || []).slice(0, 15),
        edges: (snap.edges || []).slice(0, 60),
      }))
    : undefined;

  const rawZoom = Number(board.viewport?.zoom);
  const safeZoom = Number.isFinite(rawZoom) ? Math.max(0.25, Math.min(2.5, rawZoom)) : 0.9;

  return {
    id: clampText(board.id || `board-${Date.now()}`, 120),
    title: clampText(board.title || 'Untitled AI Board', 180).trim() || 'Untitled AI Board',
    description: clampText(board.description, 500),
    brandId: clampText(board.brandId || 'brand-ottercrew', 120),
    ...(board.folderId ? { folderId: clampText(board.folderId, 120) } : {}),
    ...(board.templateId ? { templateId: clampText(board.templateId, 120) } : {}),
    ...(board.notes ? { notes: clampText(board.notes, 10000) } : {}),
    ...(sanitizedSnapshots ? { versionHistory: sanitizedSnapshots } : {}),
    ...(board.shareMode ? { shareMode: board.shareMode } : {}),
    ...(board.shareSlug ? { shareSlug: clampText(board.shareSlug, 120) } : {}),
    ...(board.deletedAt ? { deletedAt: clampText(board.deletedAt, 60) } : {}),
    nodes: sanitizedNodes,
    groups: sanitizedGroups,
    edges: sanitizedEdges,
    viewport: ensureBoardTopClearanceViewport(board.viewport),
    starred: Boolean(board.starred),
    createdAt: clampText(board.createdAt || nowIso, 60),
    updatedAt: clampText(board.updatedAt || nowIso, 60),
  };
}

export function sanitizeVaultItemForCloud(item: VaultItem): VaultItem {
  const nowIso = new Date().toISOString();
  const validKinds = new Set<VaultItem['kind']>([
    'video',
    'hook',
    'script',
    'creator',
    'carousel',
    'note',
    'group',
  ]);
  const validPlatforms = new Set<SocialPlatform>([
    'youtube',
    'instagram',
    'tiktok',
    'linkedin',
    'facebook',
    'x',
    'web',
    'other',
  ]);
  return {
    id: clampText(item.id || `vault-${Date.now()}`, 120),
    brandId: clampText(item.brandId || 'brand-ottercrew', 120),
    kind: validKinds.has(item.kind) ? item.kind : 'note',
    title: clampText(item.title || 'Saved Swipe', 180).trim() || 'Saved Swipe',
    platform: validPlatforms.has(item.platform) ? item.platform : 'other',
    ...(item.sourceUrl ? { sourceUrl: clampText(item.sourceUrl, 500) } : {}),
    ...(item.creatorHandle ? { creatorHandle: clampText(item.creatorHandle, 80) } : {}),
    content: clampText(item.content, 5000),
    whyItWorks: clampText(item.whyItWorks, 1200),
    tags: (item.tags || []).slice(0, 10).map((t) => clampText(t, 40)).filter(Boolean),
    createdAt: clampText(item.createdAt || nowIso, 60),
    updatedAt: clampText(item.updatedAt || nowIso, 60),
  };
}

/**
 * Neatly auto-arranges the board into a clear Left-to-Right 3-Zone layout ("Tidy Board"):
 * - Left Zone: Input Groups & loose input/context cards in aligned column(s) with uniform 20px padding & 16px gaps.
 * - Center Zone: YouTuMax AI Agent Chat node(s) anchored with >= 96px horizontal breathing room.
 * - Right Zone: Finalized Ready Post (`content-project`) & output cards cleanly aligned >= 96px to the right.
 */
export function autoArrangeAiBoard(
  board: AiBoard,
  nowIso = new Date().toISOString(),
  options?: { measuredHeights?: Record<string, number> }
): AiBoard {
  const measuredHeights = options?.measuredHeights;
  const padX = BOARD_GROUP_PAD_X;
  const padTop = BOARD_GROUP_PAD_TOP;
  const padBottom = BOARD_GROUP_PAD_BOTTOM;
  const cardGapY = BOARD_GROUP_CARD_GAP;
  const groupGapY = 28;
  const colGapX = 32;
  const zoneGapX = 104; // >= 96px horizontal gap between Left, Center, and Right zones
  const startY = 48;
  const colWrapBudgetY = 860;

  const placedNodeIds = new Set<string>();
  const updatedGroups: AiBoardGroup[] = [];
  const updatedNodesMap = new Map<string, AiBoardNode>();

  // First pass: lay out each Group's internal stack & determine exact dimensions
  interface LaidOutGroup {
    group: AiBoardGroup;
    members: AiBoardNode[];
    width: number;
    fullHeight: number;
    effectiveHeight: number;
  }

  const claimedMemberIds = new Set<string>();
  const laidOutGroups: LaidOutGroup[] = board.groups.map((grp) => {
    const memberIds = getGroupMemberNodeIds(grp, board.nodes).filter(
      (id) => !claimedMemberIds.has(id)
    );
    memberIds.forEach((id) => claimedMemberIds.add(id));
    const members = memberIds
      .map((id) => board.nodes.find((n) => n.id === id))
      .filter((n): n is AiBoardNode => Boolean(n && n.kind !== 'chat'))
      .sort((a, b) => a.y - b.y || a.x - b.x);

    const widestMember = members.reduce(
      (maxW, m) => Math.max(maxW, Math.min(380, m.width || BOARD_STANDARD_CARD_WIDTH)),
      BOARD_STANDARD_CARD_WIDTH
    );
    const cardWidth = Math.max(BOARD_STANDARD_CARD_WIDTH, widestMember);
    const groupWidth = cardWidth + padX * 2;

    let innerHeightSum = 0;
    members.forEach((m, idx) => {
      const h = getBoardNodeVisualHeight(m, measuredHeights);
      innerHeightSum += h + (idx > 0 ? cardGapY : 0);
    });

    const fullHeight =
      members.length > 0
        ? Math.max(180, padTop + innerHeightSum + padBottom)
        : Math.max(180, grp.height || 200);
    const effectiveHeight = grp.collapsed ? 48 : fullHeight;

    return { group: grp, members, width: groupWidth, fullHeight, effectiveHeight };
  });

  // Arrange Left-Zone Group Columns cleanly (wrap to a second column if >2 groups & tall)
  let currentColX = 48;
  let currentColY = startY;
  let currentColMaxW = 0;
  let groupsInCol = 0;

  for (const item of laidOutGroups) {
    if (
      groupsInCol > 0 &&
      (currentColY + item.effectiveHeight > colWrapBudgetY || groupsInCol >= 3)
    ) {
      currentColX += currentColMaxW + colGapX;
      currentColY = startY;
      currentColMaxW = 0;
      groupsInCol = 0;
    }

    const gx = currentColX;
    const gy = currentColY;
    let cardCursorY = gy + padTop;

    for (const member of item.members) {
      const cardH = getBoardNodeVisualHeight(member, measuredHeights);
      const cardW = item.width - padX * 2;
      updatedNodesMap.set(member.id, {
        ...member,
        x: gx + padX,
        y: cardCursorY,
        width: cardW,
        height: cardH,
        updatedAt: nowIso,
      });
      placedNodeIds.add(member.id);
      cardCursorY += cardH + cardGapY;
    }

    updatedGroups.push({
      ...item.group,
      x: gx,
      y: gy,
      width: item.width,
      height: item.fullHeight,
    });

    currentColMaxW = Math.max(currentColMaxW, item.width);
    currentColY += item.effectiveHeight + groupGapY;
    groupsInCol += 1;
  }

  // Partition ungrouped nodes into Left Zone (loose inputs) vs Center Zone (chat) vs Right Zone (outputs / ready posts)
  const ungrouped = board.nodes.filter((n) => n.kind !== 'annotation' && !placedNodeIds.has(n.id));
  const chatNodes = ungrouped.filter((n) => n.kind === 'chat');
  const rightOutputNodes = ungrouped.filter(
    (n) => n.kind === 'content-project' || n.kind === 'output'
  );
  const leftLooseInputNodes = ungrouped.filter(
    (n) => n.kind !== 'chat' && n.kind !== 'content-project' && n.kind !== 'output'
  );

  let leftZoneMaxRight = updatedGroups.reduce((acc, g) => Math.max(acc, g.x + g.width), 0);

  if (leftLooseInputNodes.length > 0) {
    let looseX = leftZoneMaxRight > 0 ? leftZoneMaxRight + colGapX : 48;
    let looseY = startY;
    let looseColMaxW = BOARD_STANDARD_CARD_WIDTH;

    for (const u of leftLooseInputNodes) {
      const w =
        u.kind === 'visual-blueprint' || u.kind === 'image-editor' || u.kind === 'creator-profile'
          ? Math.max(BOARD_STANDARD_CARD_WIDTH, Math.min(380, u.width || 350))
          : BOARD_STANDARD_CARD_WIDTH;
      const h = getBoardNodeVisualHeight(u, measuredHeights);

      if (looseY > startY && looseY + h > colWrapBudgetY) {
        looseX += looseColMaxW + colGapX;
        looseY = startY;
        looseColMaxW = w;
      }

      updatedNodesMap.set(u.id, {
        ...u,
        x: looseX,
        y: looseY,
        width: w,
        height: h,
        updatedAt: nowIso,
      });
      looseColMaxW = Math.max(looseColMaxW, w);
      leftZoneMaxRight = Math.max(leftZoneMaxRight, looseX + w);
      looseY += h + cardGapY;
    }
  }

  // Center Zone: AI Agent Chat
  const centerZoneX = leftZoneMaxRight > 0 ? leftZoneMaxRight + zoneGapX : 48;
  let chatCursorX = centerZoneX;
  for (const chat of chatNodes) {
    const w = Math.max(460, Math.min(600, chat.width || 520));
    const h = Math.max(580, Math.min(760, chat.height || 640));
    updatedNodesMap.set(chat.id, {
      ...chat,
      x: chatCursorX,
      y: startY,
      width: w,
      height: h,
      updatedAt: nowIso,
    });
    chatCursorX += w + 48;
  }

  const centerZoneMaxRight =
    chatNodes.length > 0
      ? chatCursorX - 48
      : leftZoneMaxRight > 0
        ? leftZoneMaxRight
        : 0;

  // Right Zone: Ready Posts & Output cards
  if (rightOutputNodes.length > 0) {
    const rightZoneX = centerZoneMaxRight > 0 ? centerZoneMaxRight + zoneGapX : 48;
    let ry = startY;
    for (const outNode of rightOutputNodes) {
      const w =
        outNode.kind === 'content-project'
          ? Math.max(360, Math.min(400, outNode.width || 380))
          : BOARD_STANDARD_CARD_WIDTH;
      const h = getBoardNodeVisualHeight(outNode, measuredHeights);
      updatedNodesMap.set(outNode.id, {
        ...outNode,
        x: rightZoneX,
        y: ry,
        width: w,
        height: h,
        updatedAt: nowIso,
      });
      ry += h + 24;
    }
  }

  const nextNodes = board.nodes.map((n) => updatedNodesMap.get(n.id) || n);

  return {
    ...board,
    groups: updatedGroups,
    nodes: nextNodes,
    updatedAt: nowIso,
  };
}

/**
 * Forks an AI Chat node along with all incoming wired edges so creators can branch and test parallel angles.
 */
export function forkChatNode(
  board: AiBoard,
  chatNodeId: string,
  nowIso = new Date().toISOString()
): { nextBoard: AiBoard; forkedNodeId: string } | null {
  const sourceChat = board.nodes.find((n) => n.id === chatNodeId && n.kind === 'chat');
  if (!sourceChat) return null;

  const stamp = Date.now();
  const suffix = Math.random().toString(36).slice(2, 6);
  const forkedNodeId = `node-chat-fork-${stamp}-${suffix}`;
  const maxZ = Math.max(1, ...board.nodes.map((n) => n.zIndex || 1)) + 1;

  const forkedNode: AiBoardNode = {
    ...sourceChat,
    id: forkedNodeId,
    title: `${sourceChat.title.replace(/\s*\(Fork\)$/i, '')} (Fork)`,
    x: sourceChat.x + sourceChat.width + 52,
    y: sourceChat.y + 24,
    zIndex: maxZ,
    chatMessages: (sourceChat.chatMessages || []).map((m, idx) => ({
      ...m,
      id: `msg-fork-${stamp}-${idx}`,
    })),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const clonedEdges: AiBoardEdge[] = board.edges
    .filter((e) => e.targetId === chatNodeId)
    .map((e, idx) => ({
      ...e,
      id: `edge-fork-${stamp}-${idx}-${suffix}`,
      targetId: forkedNodeId,
    }));

  return {
    forkedNodeId,
    nextBoard: {
      ...board,
      nodes: [...board.nodes, forkedNode],
      edges: [...board.edges, ...clonedEdges],
      updatedAt: nowIso,
    },
  };
}

/**
 * Duplicates a non-chat card slightly offset from the original.
 */
export function duplicateBoardNode(
  board: AiBoard,
  nodeId: string,
  nowIso = new Date().toISOString()
): { nextBoard: AiBoard; duplicatedNodeId: string } | null {
  const source = board.nodes.find((n) => n.id === nodeId);
  if (!source) return null;
  if (source.kind === 'chat') {
    const forked = forkChatNode(board, nodeId, nowIso);
    return forked
      ? { nextBoard: forked.nextBoard, duplicatedNodeId: forked.forkedNodeId }
      : null;
  }

  const stamp = Date.now();
  const duplicatedNodeId = `node-dup-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
  const maxZ = Math.max(1, ...board.nodes.map((n) => n.zIndex || 1)) + 1;
  const copy: AiBoardNode = {
    ...source,
    id: duplicatedNodeId,
    title: `${source.title} (Copy)`,
    x: source.x + 28,
    y: source.y + 28,
    zIndex: maxZ,
    highlights: source.highlights ? [...source.highlights] : undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    duplicatedNodeId,
    nextBoard: {
      ...board,
      nodes: [...board.nodes, copy],
      updatedAt: nowIso,
    },
  };
}

/**
 * Searches non-chat and chat board nodes by title, content, highlights, or source URL.
 */
export function filterBoardNodesByQuery(board: AiBoard, query: string): AiBoardNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return board.nodes.filter((n) => {
    const hay = [
      n.title,
      n.content,
      n.sourceUrl || '',
      n.platform || '',
      ...(n.highlights || []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

/**
 * Resolves a workspace display brand name from Creator DNA / brand profile / user display name
 * without ever injecting hardcoded placeholder initials.
 */
export function resolveWorkspaceBrandName(
  brandName?: string | null,
  userDisplayName?: string | null
): string {
  const cleanBrand = typeof brandName === 'string' ? brandName.trim() : '';
  if (cleanBrand) return cleanBrand;
  const cleanUser = typeof userDisplayName === 'string' ? userDisplayName.trim() : '';
  if (cleanUser) return cleanUser;
  return 'My Workspace';
}

/**
 * Exports an entire AI Board (Groups, Source Cards, Outputs, and AI Chat threads) to clean Markdown.
 */
export function exportBoardToMarkdown(board: AiBoard, brandName = 'My Workspace'): string {
  const resolvedBrand = resolveWorkspaceBrandName(brandName);
  const lines: string[] = [
    `# ${board.title}`,
    `Brand: ${resolvedBrand} | Cards: ${board.nodes.length} | Groups: ${board.groups.length}`,
    '',
  ];

  if (board.description) {
    lines.push(board.description, '');
  }

  const groupedIds = new Set<string>();
  for (const grp of board.groups) {
    const memberIds = getGroupMemberNodeIds(grp, board.nodes);
    lines.push(`## Group: ${grp.title}`);
    if (grp.subtitle) lines.push(`_${grp.subtitle}_`);
    lines.push('');
    for (const id of memberIds) {
      const node = board.nodes.find((n) => n.id === id);
      if (!node) continue;
      groupedIds.add(id);
      lines.push(`### ${node.title} (${node.kind.toUpperCase()})`);
      if (node.sourceUrl) lines.push(`Source: ${node.sourceUrl}`);
      if (node.content) lines.push(node.content);
      if (node.highlights?.length) {
        lines.push(...node.highlights.map((h) => `- ${h}`));
      }
      lines.push('');
    }
  }

  const ungrouped = board.nodes.filter((n) => n.kind !== 'chat' && !groupedIds.has(n.id));
  if (ungrouped.length > 0) {
    lines.push('## Additional Board Cards', '');
    for (const node of ungrouped) {
      lines.push(`### ${node.title} (${node.kind.toUpperCase()})`);
      if (node.sourceUrl) lines.push(`Source: ${node.sourceUrl}`);
      if (node.content) lines.push(node.content);
      lines.push('');
    }
  }

  const chats = board.nodes.filter((n) => n.kind === 'chat');
  for (const chat of chats) {
    lines.push(`## AI Chat: ${chat.title}`, '');
    for (const msg of chat.chatMessages || []) {
      lines.push(`**${msg.role === 'user' ? 'Creator' : resolvedBrand + ' AI'}:**`, msg.text, '');
    }
  }

  return lines.join('\n').trim();
}

/**
 * Turns the user's current board layout into a reusable BoardTemplate.
 */
export function createCustomTemplateFromBoard(board: AiBoard): BoardTemplate {
  const firstGroup = board.groups[0]?.title || 'Inspiration';
  const secondGroup = board.groups[1]?.title || 'Research & Notes';
  const sampleCard = board.nodes.find((n) => n.kind !== 'chat');
  const primaryChat = board.nodes.find((n) => n.kind === 'chat');
  const firstUserMsg = primaryChat?.chatMessages?.find((m) => m.role === 'user')?.text;

  return {
    id: `custom-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: clampText(board.title || 'My Saved Board Template', 100),
    category: 'Creator Signature',
    formatLabel: 'Saved Template',
    description: clampText(
      board.description || `Custom reusable board cloned from "${board.title}".`,
      220
    ),
    starterPrompt: clampText(
      firstUserMsg ||
        'Use the wired cards in this board to draft a scroll-stopping script and 5 viral hooks in my Brand Voice DNA.',
      400
    ),
    groupNames: [firstGroup, secondGroup],
    sampleCardTitle: clampText(sampleCard?.title || 'Starter Brief', 90),
    sampleCardContent: clampText(
      sampleCard?.content || 'Drop your inspiration links, PDFs, or voice notes inside this group.',
      600
    ),
    toolMode: 'short-script',
  };
}

export type VideoRadarPlatformFilter =
  | 'all'
  | 'instagram'
  | 'youtube-shorts'
  | 'tiktok'
  | 'youtube-long'
  | SocialPlatform;

export function parseNumericViewsFromLabel(label?: string): number | null {
  const raw = (label || '').trim();
  if (!raw) return null;
  // Never confuse Likes-only labels (e.g. "9,247 likes · 191 comments") with real View counts
  const explicitViewMatch = raw.match(/(\d[\d,.]*)\s*([kmb])?\s*(?:\+?\s*)?(?:views?|plays?|vizion[aă]ri)\b/i);
  if (explicitViewMatch) {
    const base = parseFloat(explicitViewMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(base) || base <= 0) return null;
    const suffix = (explicitViewMatch[2] || '').toLowerCase();
    if (suffix === 'b') return Math.round(base * 1_000_000_000);
    if (suffix === 'm') return Math.round(base * 1_000_000);
    if (suffix === 'k') return Math.round(base * 1_000);
    return Math.round(base);
  }
  if (/like|comment|share|save/i.test(raw)) {
    return null;
  }
  const bareMatch = raw.match(/^(\d[\d,.]*)\s*([kmb])?\+?$/i);
  if (!bareMatch) return null;
  const base = parseFloat(bareMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(base) || base <= 0) return null;
  const suffix = (bareMatch[2] || '').toLowerCase();
  if (suffix === 'b') return Math.round(base * 1_000_000_000);
  if (suffix === 'm') return Math.round(base * 1_000_000);
  if (suffix === 'k') return Math.round(base * 1_000);
  return Math.round(base);
}

/**
 * Filters the Reference Video Database by search query, platform (including Instagram Reels, YouTube Shorts, TikTok, YouTube 16:9), format style, origin, and minimum views.
 */
export function filterReferenceVideos(
  videos: ReferenceVideoItem[],
  filters: {
    query?: string;
    platform?: VideoRadarPlatformFilter;
    formatStyle?: string;
    origin?: 'all' | 'curated' | 'ai-scout' | 'saved';
    minViews?: number;
    maxViews?: number;
    sortBy?: 'default' | 'views-desc' | 'views-asc';
  }
): ReferenceVideoItem[] {
  const q = (filters.query || '').trim().toLowerCase();
  const plat = filters.platform || 'all';
  const minViews = typeof filters.minViews === 'number' && filters.minViews > 0 ? filters.minViews : 0;
  const maxViews = typeof filters.maxViews === 'number' && filters.maxViews > 0 ? filters.maxViews : undefined;

  const filtered = videos.filter((v) => {
    if (plat !== 'all') {
      if (plat === 'instagram') {
        if (v.platform !== 'instagram') return false;
      } else if (plat === 'tiktok') {
        if (v.platform !== 'tiktok') return false;
      } else if (plat === 'youtube-shorts') {
        if (v.platform !== 'youtube') return false;
        const sec = parseDurationToSeconds(v.durationLabel);
        const isShort =
          Boolean(v.sourceUrl?.includes('/shorts/')) ||
          (sec !== undefined && sec <= 65) ||
          Boolean(v.tags?.some((t) => /short|vertical|9:16/i.test(t)));
        if (!isShort) return false;
      } else if (plat === 'youtube-long') {
        if (v.platform !== 'youtube') return false;
        const sec = parseDurationToSeconds(v.durationLabel);
        const isLong =
          !v.sourceUrl?.includes('/shorts/') &&
          (sec === undefined || sec > 65);
        if (!isLong) return false;
      } else if (v.platform !== plat) {
        return false;
      }
    }
    if (
      filters.formatStyle &&
      filters.formatStyle !== 'All Formats' &&
      v.formatStyle.toLowerCase() !== filters.formatStyle.toLowerCase()
    ) {
      return false;
    }
    if (filters.origin && filters.origin !== 'all' && v.origin !== filters.origin) {
      return false;
    }
    if (minViews > 0 || maxViews !== undefined) {
      const parsedViews = parseNumericViewsFromLabel(v.viewsLabel);
      if (parsedViews === null) return false;
      if (minViews > 0 && parsedViews < minViews) return false;
      if (maxViews !== undefined && parsedViews > maxViews) return false;
    }
    if (!q) return true;
    const hay = [
      v.title,
      v.creatorHandle,
      v.niche,
      v.formatStyle,
      v.openingHook,
      v.visualFormula,
      v.whyItTrends,
      v.voiceFitReason,
      v.remakeBlueprint,
      ...(v.tags || []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });

  if (filters.sortBy === 'views-desc') {
    return [...filtered].sort((a, b) => {
      const va = parseNumericViewsFromLabel(a.viewsLabel) ?? -1;
      const vb = parseNumericViewsFromLabel(b.viewsLabel) ?? -1;
      return vb - va;
    });
  }
  if (filters.sortBy === 'views-asc') {
    return [...filtered].sort((a, b) => {
      const va = parseNumericViewsFromLabel(a.viewsLabel) ?? Number.MAX_SAFE_INTEGER;
      const vb = parseNumericViewsFromLabel(b.viewsLabel) ?? Number.MAX_SAFE_INTEGER;
      return va - vb;
    });
  }
  return filtered;
}

/**
 * Converts a ReferenceVideoItem into a cloud-syncable VaultItem (kind: 'video') so it persists in Firestore vaultItems.
 */
export function convertReferenceVideoToVaultItem(
  video: ReferenceVideoItem,
  brandId: string
): VaultItem {
  const nowIso = video.createdAt || new Date().toISOString();
  const structuredBody = [
    `Format: ${video.formatStyle}`,
    `Niche: ${video.niche}`,
    `Hook: ${video.openingHook}`,
    `Visual Formula: ${video.visualFormula}`,
    `Brand Voice Fit: ${video.voiceFitReason}`,
    `Remake Blueprint: ${video.remakeBlueprint}`,
    ...(video.previewVideoUrl ? [`Preview Stream: ${video.previewVideoUrl}`] : []),
  ].join('\n\n');

  return sanitizeVaultItemForCloud({
    id: video.id.startsWith('vault-') ? video.id : `vault-ref-${video.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(-32)}`,
    brandId: brandId || video.brandId,
    kind: 'video',
    title: video.title,
    platform: video.platform,
    ...(video.sourceUrl ? { sourceUrl: video.sourceUrl } : {}),
    creatorHandle: video.creatorHandle,
    content: structuredBody,
    whyItWorks: video.whyItTrends || video.voiceFitReason,
    tags: Array.from(new Set(['ref-video', video.platform, ...(video.tags || [])])).slice(0, 10),
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

/**
 * Parses a saved video VaultItem back into a ReferenceVideoItem for display in the Reference Video Database.
 */
export function convertVaultItemToReferenceVideo(item: VaultItem): ReferenceVideoItem | null {
  if (item.kind !== 'video') return null;

  const extractField = (label: string): string => {
    const match = item.content.match(new RegExp(`^${label}:\\s*(.+)$`, 'im'));
    return match ? match[1].trim() : '';
  };

  const previewVideoUrl = extractField('Preview Stream');
  const resolvedThumb =
    resolveVideoEmbedInfo(previewVideoUrl || item.sourceUrl).thumbnailUrl;

  return {
    id: item.id,
    brandId: item.brandId,
    title: item.title,
    creatorHandle: item.creatorHandle || '@creator',
    platform: item.platform || 'instagram',
    ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
    ...(previewVideoUrl ? { previewVideoUrl } : {}),
    niche: extractField('Niche') || 'Saved Video Reference',
    formatStyle: extractField('Format') || 'Cinematic Storytelling',
    openingHook: extractField('Hook') || item.content.split('\n')[0] || item.title,
    visualFormula:
      extractField('Visual Formula') || 'Study frame pacing, opening hook, and visual proof.',
    whyItTrends: item.whyItWorks || 'Saved high-retention reference video.',
    voiceFitReason:
      extractField('Brand Voice Fit') || 'Saved directly to your personal brand video vault.',
    remakeBlueprint:
      extractField('Remake Blueprint') || item.content.slice(0, 420),
    thumbnailUrl: resolvedThumb,
    tags: item.tags || ['video'],
    origin: item.tags?.includes('ai-scout') ? 'ai-scout' : 'saved',
    createdAt: item.createdAt,
  };
}

export interface VideoEmbedInfo {
  platform: SocialPlatform;
  videoId?: string;
  embedUrl?: string;
  thumbnailUrl?: string;
  isEmbeddable: boolean;
}

export interface VideoEmbedOptions {
  autoplay?: boolean;
  muted?: boolean;
}

/**
 * Resolves a public video URL (YouTube, Instagram Reel/Post, TikTok) into its embed player URL and poster thumbnail.
 */
export function resolveVideoEmbedInfo(
  url?: string,
  options: VideoEmbedOptions = {}
): VideoEmbedInfo {
  const raw = (url || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) {
    return { platform: 'other', isEmbeddable: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { platform: 'other', isEmbeddable: false };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathParts = parsed.pathname.split('/').filter(Boolean);

  // YouTube (watch?v=, youtu.be/, /shorts/, /embed/)
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let videoId = '';
    if (host === 'youtu.be' && pathParts[0]) {
      videoId = pathParts[0];
    } else if (parsed.searchParams.get('v')) {
      videoId = parsed.searchParams.get('v') || '';
    } else if ((pathParts[0] === 'shorts' || pathParts[0] === 'embed' || pathParts[0] === 'live') && pathParts[1]) {
      videoId = pathParts[1];
    }
    const cleanId = videoId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanId) {
      const qs = new URLSearchParams({ rel: '0', playsinline: '1', modestbranding: '1' });
      if (options.autoplay) qs.set('autoplay', '1');
      if (options.muted) qs.set('mute', '1');
      return {
        platform: 'youtube',
        videoId: cleanId,
        embedUrl: `https://www.youtube.com/embed/${cleanId}?${qs.toString()}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
        isEmbeddable: true,
      };
    }
    return { platform: 'youtube', isEmbeddable: false };
  }

  // Instagram (/reel/CODE, /reels/CODE, /p/CODE, or /{username}/reel/CODE)
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    let kind = '';
    let code = '';
    if (pathParts[0] === 'reel' || pathParts[0] === 'reels' || pathParts[0] === 'p') {
      kind = pathParts[0];
      code = pathParts[1] || '';
    } else if (pathParts[1] === 'reel' || pathParts[1] === 'reels' || pathParts[1] === 'p') {
      kind = pathParts[1];
      code = pathParts[2] || '';
    }
    if (kind && code) {
      const cleanCode = code.replace(/[^a-zA-Z0-9_-]/g, '');
      const normalizedKind = kind === 'p' ? 'p' : 'reel';
      if (cleanCode) {
        return {
          platform: 'instagram',
          videoId: cleanCode,
          embedUrl: `https://www.instagram.com/${normalizedKind}/${cleanCode}/embed/`,
          isEmbeddable: true, // Verified: Instagram /reel/{code}/embed/ serves HTTP 200 without X-Frame-Options blocking
        };
      }
    }
    return { platform: 'instagram', isEmbeddable: false };
  }

  // TikTok (/@handle/video/ID)
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const videoIdx = pathParts.indexOf('video');
    const videoId = videoIdx >= 0 ? pathParts[videoIdx + 1] : '';
    const cleanId = (videoId || '').replace(/[^0-9]/g, '');
    if (cleanId) {
      const qs = new URLSearchParams({
        music_info: '1',
        description: '0',
        rel: '0',
        ...(options.autoplay ? { autoplay: '1' } : {}),
      });
      return {
        platform: 'tiktok',
        videoId: cleanId,
        embedUrl: `https://www.tiktok.com/player/v1/${cleanId}?${qs.toString()}`,
        isEmbeddable: true,
      };
    }
    return { platform: 'tiktok', isEmbeddable: false };
  }

  return { platform: 'web', isEmbeddable: false };
}

/**
 * Extracts unique 11-character YouTube video IDs from public YouTube search HTML payloads.
 */
export function parseYouTubeSearchVideoIds(html: string, limit = 16): string[] {
  if (!html || typeof html !== 'string') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const regex = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const id = match[1];
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export interface ParsedYouTubeSearchCandidate {
  videoId: string;
  title?: string;
  channel?: string;
  durationLabel?: string;
  durationSeconds?: number;
  viewsLabel?: string;
  publishedLabel?: string;
  descriptionSnippet?: string;
  isShort?: boolean;
}

export type LiveVideoFormatMode = 'all' | 'vertical-short' | 'long-form';

/**
 * Parses a clock string like "0:45", "1:02", or "14:17" into total seconds.
 */
export function parseDurationToSeconds(durationLabel?: string): number | undefined {
  const raw = (durationLabel || '').trim().toUpperCase();
  if (!raw) return undefined;
  if (raw === 'SHORTS' || raw === 'SHORT') return 45;
  const parts = raw.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

/**
 * Recursively parses rich video metadata (Shorts shelves via shortsLockupViewModel + standard videoRenderer)
 * from YouTube search HTML ytInitialData, strictly respecting vertical-short vs long-form filtering.
 */
export function parseYouTubeSearchCandidates(
  html: string,
  limit = 16,
  formatMode: LiveVideoFormatMode = 'all'
): ParsedYouTubeSearchCandidate[] {
  if (!html || typeof html !== 'string') return [];
  const seen = new Set<string>();
  const shortCandidates: ParsedYouTubeSearchCandidate[] = [];
  const longCandidates: ParsedYouTubeSearchCandidate[] = [];

  const readRunsText = (runs: unknown): string => {
    if (!Array.isArray(runs)) return '';
    return runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
          ? (r as { text: string }).text
          : ''
      )
      .join('')
      .trim();
  };

  try {
    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx !== -1) {
      const afterMarker = html.slice(startIdx + marker.length);
      const endIdx = afterMarker.indexOf(';</script>');
      if (endIdx > 0) {
        const parsed = JSON.parse(afterMarker.slice(0, endIdx)) as unknown;

        const walk = (node: unknown) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            for (const el of node) walk(el);
            return;
          }
          const rec = node as Record<string, unknown>;

          // 1. Modern YouTube 9:16 Shorts Lockup View Model (highest priority for vertical Reels/Shorts)
          if (rec.shortsLockupViewModel && typeof rec.shortsLockupViewModel === 'object') {
            const s = rec.shortsLockupViewModel as Record<string, unknown>;
            const vid =
              ((
                s.onTap as
                  | { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } }
                  | undefined
              )?.innertubeCommand?.reelWatchEndpoint?.videoId ||
                (typeof s.entityId === 'string'
                  ? s.entityId.replace(/^shorts-shelf-item-/, '')
                  : '')) as string;
            if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
              seen.add(vid);
              const overlay = s.overlayMetadata as
                | {
                    primaryText?: { content?: string };
                    secondaryText?: { content?: string };
                  }
                | undefined;
              const rawTitle =
                overlay?.primaryText?.content ||
                (typeof s.accessibilityText === 'string'
                  ? s.accessibilityText.replace(/,\s*[\d.,KMB]+\s*views.*$/i, '')
                  : '');
              const rawViews = overlay?.secondaryText?.content || '';
              shortCandidates.push({
                videoId: vid,
                title: rawTitle ? rawTitle.trim().slice(0, 140) : undefined,
                durationLabel: '0:45',
                durationSeconds: 45,
                viewsLabel: rawViews ? rawViews.trim().slice(0, 40) : undefined,
                isShort: true,
              });
            }
          }

          // 2. Legacy Reel Item Renderer
          if (rec.reelItemRenderer && typeof rec.reelItemRenderer === 'object') {
            const r = rec.reelItemRenderer as Record<string, unknown>;
            const vid = typeof r.videoId === 'string' ? r.videoId : '';
            if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
              seen.add(vid);
              const headline =
                (r.headline as { simpleText?: string } | undefined)?.simpleText || '';
              shortCandidates.push({
                videoId: vid,
                title: headline ? headline.trim().slice(0, 140) : undefined,
                durationLabel: '0:45',
                durationSeconds: 45,
                isShort: true,
              });
            }
          }

          // 3. Standard Video Renderer (classify strictly by /shorts/ URL or <= 65s duration)
          if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
            const vr = rec.videoRenderer as Record<string, unknown>;
            const vid = typeof vr.videoId === 'string' ? vr.videoId : '';
            if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid) && !seen.has(vid)) {
              seen.add(vid);
              const snippetRuns = (
                vr.detailedMetadataSnippets as
                  | Array<{ snippetText?: { runs?: unknown } }>
                  | undefined
              )?.[0]?.snippetText?.runs;
              const altSnippetRuns = (vr.descriptionSnippet as { runs?: unknown } | undefined)
                ?.runs;
              const rawLength = (vr.lengthText as { simpleText?: string } | undefined)?.simpleText;
              const rawViews = (vr.shortViewCountText as { simpleText?: string } | undefined)
                ?.simpleText;
              const rawPublished = (vr.publishedTimeText as { simpleText?: string } | undefined)
                ?.simpleText;
              const title = readRunsText((vr.title as { runs?: unknown } | undefined)?.runs);
              const channel = readRunsText((vr.ownerText as { runs?: unknown } | undefined)?.runs);
              const descriptionSnippet = readRunsText(snippetRuns || altSnippetRuns);
              const navUrl =
                (
                  vr.navigationEndpoint as
                    | { commandMetadata?: { webCommandMetadata?: { url?: string } } }
                    | undefined
                )?.commandMetadata?.webCommandMetadata?.url || '';
              const durationSeconds = parseDurationToSeconds(rawLength);
              const isShort =
                navUrl.includes('/shorts/') ||
                (durationSeconds !== undefined && durationSeconds <= 65);

              const entry: ParsedYouTubeSearchCandidate = {
                videoId: vid,
                title: title || undefined,
                channel: channel || undefined,
                durationLabel: rawLength || (isShort ? '0:45' : undefined),
                durationSeconds,
                viewsLabel: rawViews || undefined,
                publishedLabel: rawPublished || undefined,
                descriptionSnippet: descriptionSnippet || undefined,
                isShort,
              };

              if (isShort) {
                shortCandidates.push(entry);
              } else {
                longCandidates.push(entry);
              }
            }
          }

          for (const val of Object.values(rec)) {
            if (val && typeof val === 'object') walk(val);
          }
        };

        walk(parsed);
      }
    }
  } catch {
    // Fall back gracefully below for 'all' mode
  }

  if (formatMode === 'vertical-short') {
    return shortCandidates.slice(0, limit);
  }
  if (formatMode === 'long-form') {
    return longCandidates.slice(0, limit);
  }

  const combined = [...longCandidates, ...shortCandidates];
  if (combined.length < limit) {
    for (const id of parseYouTubeSearchVideoIds(html, limit)) {
      if (!seen.has(id)) {
        seen.add(id);
        combined.push({ videoId: id });
        if (combined.length >= limit) break;
      }
    }
  }
  return combined.slice(0, limit);
}

/**
 * Ensures every ReferenceVideoItem always has 4 structured visual storyboard frames for in-site playback.
 */
export function buildDefaultShotFrames(
  video: Pick<ReferenceVideoItem, 'title' | 'openingHook' | 'shotFrames'> &
    Partial<Pick<ReferenceVideoItem, 'visualFormula' | 'remakeBlueprint'>>
): ReferenceShotFrame[] {
  if (Array.isArray(video.shotFrames) && video.shotFrames.length >= 2) {
    return video.shotFrames.slice(0, 6);
  }
  const hookWords = (video.openingHook || video.title)
    .replace(/["']/g, '')
    .split(/\s+/)
    .slice(0, 6)
    .join(' ');
  const formulaSegments = (video.visualFormula || '')
    .split(/->|→|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  return [
    {
      timestamp: '0:00',
      shotType: 'Cold Open Hook',
      visualDescription: video.openingHook || `Scroll-stopping opener for "${video.title}"`,
      onScreenText: hookWords.toUpperCase() || 'WATCH THIS',
      lightingCue: 'High-contrast key light · crisp subject separation',
      colorMood: '#38bdf8',
    },
    {
      timestamp: '0:04',
      shotType: 'Visual Proof / Pivot',
      visualDescription:
        formulaSegments[1] || formulaSegments[0] || video.visualFormula || 'Show the tactile before-and-after shift.',
      onScreenText: 'THE SHIFT',
      lightingCue: '45° directional key · clean shadow falloff',
      colorMood: '#2BB3C0',
    },
    {
      timestamp: '0:15',
      shotType: 'Detail & Process',
      visualDescription:
        formulaSegments[2] || video.remakeBlueprint || 'Tight detail cut + crisp audio layer revealing how it works.',
      onScreenText: 'EXACT BREAKDOWN',
      lightingCue: 'Warm practical highlight + crisp macro texture',
      colorMood: '#6366F1',
    },
    {
      timestamp: 'CTA',
      shotType: 'Final Frame & Save Trigger',
      visualDescription: video.remakeBlueprint || 'Hold final hero frame and deliver 1 clear takeaway to earn saves.',
      onScreenText: 'SAVE FOR YOUR NEXT SHOOT',
      lightingCue: 'Graded hero look · clean silhouette',
      colorMood: '#10B981',
    },
  ];
}

function escapeXmlSafe(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Builds a sharp dark-cinema storyboard SVG preview image URL for cards without a hotlinkable remote poster.
 */
export function buildReferenceVideoPosterSvgDataUrl(
  video: Pick<ReferenceVideoItem, 'title' | 'platform' | 'formatStyle' | 'openingHook' | 'shotFrames'>
): string {
  const frames = buildDefaultShotFrames(video);
  const first = frames[0];
  const mood = /^#[0-9a-fA-F]{6}$/.test(first?.colorMood || '') ? first.colorMood! : '#38bdf8';
  const hookLine = (first?.onScreenText || video.title || 'REFERENCE').slice(0, 34);
  const cueLine = (first?.lightingCue || video.formatStyle || 'Cinematic Reference').slice(0, 48);
  const plat = (video.platform || 'instagram').toUpperCase();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1115"/>
      <stop offset="55%" stop-color="#131E26"/>
      <stop offset="100%" stop-color="#070A0D"/>
    </linearGradient>
    <radialGradient id="glow" cx="76%" cy="24%" r="60%">
      <stop offset="0%" stop-color="${mood}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${mood}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <rect width="640" height="360" fill="url(#glow)"/>
  <g stroke="#2C3F4D" stroke-width="1.5" fill="none" opacity="0.65">
    <path d="M28 52 V28 H52"/><path d="M588 28 H612 V52"/>
    <path d="M28 308 V332 H52"/><path d="M588 332 H612 V308"/>
  </g>
  <text x="42" y="54" fill="${mood}" font-family="ui-monospace, monospace" font-size="13" font-weight="700" letter-spacing="1.4">${escapeXmlSafe(plat)} · ${escapeXmlSafe((video.formatStyle || 'STORYBOARD').slice(0, 28).toUpperCase())}</text>
  <text x="42" y="168" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="800">${escapeXmlSafe(hookLine)}</text>
  <text x="42" y="204" fill="#CBD5E1" font-family="system-ui, -apple-system, sans-serif" font-size="15">${escapeXmlSafe((first?.shotType || '0:00 Hook').slice(0, 32))} — ${escapeXmlSafe((video.title || '').slice(0, 40))}</text>
  <rect x="42" y="274" width="556" height="40" rx="8" fill="#070B0E" fill-opacity="0.72" stroke="#24353F"/>
  <text x="58" y="299" fill="#94A3B8" font-family="ui-monospace, monospace" font-size="12">FRAME CUE: ${escapeXmlSafe(cueLine)}</text>
</svg>`;

  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(svg);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return `data:image/svg+xml;base64,${btoa(bin)}`;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Tightly recalculates group bounding boxes with uniform inner padding (20px sides/bottom,
 * 48px top header clearance) so the frame both EXPANDS and SHRINKS to match the real
 * rendered height/width of its enclosed cards/memos — zero cut-off cards ever.
 */
export function recalculateGroupBounds(
  groups: AiBoardGroup[],
  nodes: AiBoardNode[],
  options?: {
    targetGroupIds?: string[];
    membershipMap?: Record<string, string[]>;
    measuredHeights?: Record<string, number>;
  }
): AiBoardGroup[] {
  const padX = BOARD_GROUP_PAD_X;
  const padTop = BOARD_GROUP_PAD_TOP;
  const padBottom = BOARD_GROUP_PAD_BOTTOM;
  const targetSet = options?.targetGroupIds?.length ? new Set(options.targetGroupIds) : null;

  let changed = false;
  const nextGroups = groups.map((group) => {
    if (targetSet && !targetSet.has(group.id)) return group;

    const explicitIds = options?.membershipMap?.[group.id];
    const memberIds =
      explicitIds !== undefined ? explicitIds : getGroupMemberNodeIds(group, nodes);
    const members = nodes.filter((n) => n.kind !== 'chat' && memberIds.includes(n.id));
    if (members.length === 0) {
      if (explicitIds !== undefined && (group.width !== 360 || group.height !== 180)) {
        changed = true;
        return { ...group, width: 360, height: 180 };
      }
      return group;
    }

    let minLeft = Infinity;
    let minTop = Infinity;
    let maxRight = -Infinity;
    let maxBottom = -Infinity;

    for (const m of members) {
      const mh = getBoardNodeVisualHeight(m, options?.measuredHeights);
      minLeft = Math.min(minLeft, m.x);
      minTop = Math.min(minTop, m.y);
      maxRight = Math.max(maxRight, m.x + m.width);
      maxBottom = Math.max(maxBottom, m.y + mh);
    }

    const nextX = Math.round(minLeft - padX);
    const nextY = Math.round(minTop - padTop);
    const nextW = Math.min(2400, Math.max(280, Math.round(maxRight - minLeft + padX * 2)));
    const nextH = Math.min(2600, Math.max(140, Math.round(maxBottom - minTop + padTop + padBottom)));

    if (
      nextX === group.x &&
      nextY === group.y &&
      nextW === group.width &&
      nextH === group.height
    ) {
      return group;
    }

    changed = true;
    return {
      ...group,
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
    };
  });

  return changed ? nextGroups : groups;
}

/**
 * Finds the target non-collapsed Group whose bounds contain a card's center point.
 */
export function findDropTargetGroup(
  center: { x: number; y: number },
  groups: AiBoardGroup[],
  excludeGroupIds?: string[]
): AiBoardGroup | null {
  const excluded = excludeGroupIds?.length ? new Set(excludeGroupIds) : null;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g.collapsed) continue;
    if (excluded && excluded.has(g.id)) continue;
    if (
      center.x >= g.x &&
      center.x <= g.x + g.width &&
      center.y >= g.y &&
      center.y <= g.y + g.height
    ) {
      return g;
    }
  }
  return null;
}

/**
 * Reflows all member cards inside a Group into a clean vertical stack (`20px` sides/bottom,
 * `48px` top header clearance, `16px` vertical gap between cards) and updates group bounds.
 */
export function reflowGroupAndMembers(
  groups: AiBoardGroup[],
  nodes: AiBoardNode[],
  groupId: string,
  options?: {
    explicitMemberIds?: string[];
    measuredHeights?: Record<string, number>;
    nowIso?: string;
  }
): { groups: AiBoardGroup[]; nodes: AiBoardNode[] } {
  const targetGroup = groups.find((g) => g.id === groupId);
  if (!targetGroup || targetGroup.collapsed) {
    return { groups, nodes };
  }

  const memberIds =
    options?.explicitMemberIds ?? getGroupMemberNodeIds(targetGroup, nodes);
  const members = nodes
    .filter((n) => n.kind !== 'chat' && memberIds.includes(n.id))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  if (members.length === 0) {
    return { groups, nodes };
  }

  const cardWidth = Math.max(
    BOARD_STANDARD_CARD_WIDTH,
    ...members.map((m) => Math.min(380, m.width || BOARD_STANDARD_CARD_WIDTH))
  );
  let cursorY = targetGroup.y + BOARD_GROUP_PAD_TOP;
  const updates = new Map<string, { x: number; y: number; width: number }>();

  for (const m of members) {
    const mh = getBoardNodeVisualHeight(m, options?.measuredHeights);
    updates.set(m.id, {
      x: targetGroup.x + BOARD_GROUP_PAD_X,
      y: cursorY,
      width: cardWidth,
    });
    cursorY += mh + BOARD_GROUP_CARD_GAP;
  }

  const nextNodes = nodes.map((n) => {
    const patch = updates.get(n.id);
    return patch ? { ...n, ...patch } : n;
  });

  const nextGroups = recalculateGroupBounds(groups, nextNodes, {
    targetGroupIds: [groupId],
    membershipMap: { [groupId]: members.map((m) => m.id) },
    measuredHeights: options?.measuredHeights,
  });

  return { groups: nextGroups, nodes: nextNodes };
}

/**
 * Snaps a dragged card cleanly into `targetGroupId`'s stack and grows the container cleanly,
 * while also shrinking any previous group(s) the card detached from.
 */
export function snapCardIntoGroup(
  board: AiBoard,
  nodeId: string,
  targetGroupId: string,
  options?: {
    previousGroupIds?: string[];
    measuredHeights?: Record<string, number>;
    nowIso?: string;
  }
): AiBoard {
  const targetGroup = board.groups.find((g) => g.id === targetGroupId);
  const dragged = board.nodes.find((n) => n.id === nodeId);
  if (!targetGroup || !dragged || dragged.kind === 'chat') return board;

  const existingMemberIds = getGroupMemberNodeIds(targetGroup, board.nodes).filter(
    (id) => id !== nodeId
  );
  const allMemberIds = [...existingMemberIds, nodeId];
  const { groups: afterSnapGroups, nodes: afterSnapNodes } = reflowGroupAndMembers(
    board.groups,
    board.nodes,
    targetGroupId,
    {
      explicitMemberIds: allMemberIds,
      measuredHeights: options?.measuredHeights,
      nowIso: options?.nowIso,
    }
  );

  let finalGroups = afterSnapGroups;
  const prevToShrink = (options?.previousGroupIds || []).filter((id) => id !== targetGroupId);
  if (prevToShrink.length > 0) {
    const map: Record<string, string[]> = {};
    for (const gid of prevToShrink) {
      const grp = finalGroups.find((g) => g.id === gid);
      if (grp) {
        map[gid] = getGroupMemberNodeIds(grp, afterSnapNodes).filter((id) => id !== nodeId);
      }
    }
    finalGroups = recalculateGroupBounds(finalGroups, afterSnapNodes, {
      targetGroupIds: prevToShrink,
      membershipMap: map,
      measuredHeights: options?.measuredHeights,
    });
  }

  return {
    ...board,
    groups: finalGroups,
    nodes: afterSnapNodes,
    updatedAt: options?.nowIso || new Date().toISOString(),
  };
}

/**
 * Automatically updates tracked AI Board group containers so dragging, resizing, attaching,
 * or deleting a card keeps the group border proportional (expanding AND shrinking).
 */
export function autoFitGroupBoundsForNode(
  groups: AiBoardGroup[],
  nodes: AiBoardNode[],
  movedNodeId: string,
  trackedGroupIds: string[],
  measuredHeights?: Record<string, number>
): AiBoardGroup[] {
  if (!trackedGroupIds.length) return groups;
  const movedNode = nodes.find((n) => n.id === movedNodeId);
  if (!movedNode || movedNode.kind === 'chat') return groups;

  const membershipMap: Record<string, string[]> = {};
  for (const g of groups) {
    if (!trackedGroupIds.includes(g.id)) continue;
    const members = new Set(getGroupMemberNodeIds(g, nodes));
    members.add(movedNodeId);
    membershipMap[g.id] = Array.from(members);
  }
  return recalculateGroupBounds(groups, nodes, {
    targetGroupIds: trackedGroupIds,
    membershipMap,
    measuredHeights,
  });
}

/**
 * Prevents cards & memos from overlapping on the board:
 * - When resizing or expanding a card (`mode: 'reflow'`), automatically pushes lower/right
 *   colliding cards cleanly out of the way and cascades smoothly with `gap` padding.
 * - When dragging a card (`mode: 'block-or-push'`), blocks dropping on top of another card
 *   by resolving the dragged card cleanly to the nearest non-overlapping edge, or cascades inside groups.
 */
export function resolveCardOverlapAndReflow(
  nodes: AiBoardNode[],
  activeNodeId: string,
  options?: {
    mode?: 'reflow' | 'block-drag';
    gap?: number;
  }
): AiBoardNode[] {
  const mode = options?.mode || 'reflow';
  const gap = Math.max(8, options?.gap ?? 20);
  const activeIdx = nodes.findIndex((n) => n.id === activeNodeId);
  if (activeIdx < 0) return nodes;
  const activeNode = nodes[activeIdx];
  if (activeNode.kind === 'annotation' || activeNode.kind === 'chat') return nodes;

  const getH = (n: AiBoardNode) => (n.collapsed ? 44 : n.height);

  if (mode === 'block-drag') {
    const aw = activeNode.width;
    const ah = getH(activeNode);
    let nx = activeNode.x;
    let ny = activeNode.y;
    let moved = false;

    for (let pass = 0; pass < 4; pass++) {
      let collided = false;
      for (const other of nodes) {
        if (other.id === activeNodeId || other.kind === 'annotation' || other.kind === 'chat') continue;
        const ow = other.width;
        const oh = getH(other);
        const overlapX = Math.min(nx + aw + gap, other.x + ow + gap) - Math.max(nx, other.x);
        const overlapY = Math.min(ny + ah + gap, other.y + oh + gap) - Math.max(ny, other.y);
        if (overlapX > 0 && overlapY > 0) {
          collided = true;
          moved = true;
          const acx = nx + aw / 2;
          const acy = ny + ah / 2;
          const ocx = other.x + ow / 2;
          const ocy = other.y + oh / 2;
          if (overlapX < overlapY) {
            nx = acx < ocx ? Math.round(other.x - aw - gap) : Math.round(other.x + ow + gap);
          } else {
            ny = acy < ocy ? Math.round(other.y - ah - gap) : Math.round(other.y + oh + gap);
          }
          break;
        }
      }
      if (!collided) break;
    }

    if (!moved) return nodes;
    return nodes.map((n) => (n.id === activeNodeId ? { ...n, x: nx, y: ny } : n));
  }

  // mode === 'reflow': Keep active node stationary and cascade colliding neighbors cleanly downwards/rightwards
  const copy = nodes.map((n) => ({ ...n }));
  const queue: string[] = [activeNodeId];
  const visited = new Set<string>();
  let changed = false;

  while (queue.length > 0 && visited.size < 40) {
    const curId = queue.shift()!;
    if (visited.has(curId)) continue;
    visited.add(curId);
    const cur = copy.find((n) => n.id === curId);
    if (!cur) continue;
    const cw = cur.width;
    const ch = getH(cur);

    for (let i = 0; i < copy.length; i++) {
      const other = copy[i];
      if (other.id === curId || other.id === activeNodeId || other.kind === 'annotation' || other.kind === 'chat') {
        continue;
      }
      const ow = other.width;
      const oh = getH(other);
      const horizOverlap = cur.x < other.x + ow + gap && cur.x + cw + gap > other.x;
      const vertOverlap = cur.y < other.y + oh + gap && cur.y + ch + gap > other.y;
      if (horizOverlap && vertOverlap) {
        const pushDownY = Math.round(cur.y + ch + gap);
        const pushRightX = Math.round(cur.x + cw + gap);
        const dxNeeded = Math.abs(pushRightX - other.x);
        const dyNeeded = Math.abs(pushDownY - other.y);
        // Prefer vertical stack reflow unless cards are strongly side-by-side in separate columns
        const isSideBySide = Math.abs(cur.y - other.y) < 36 && other.x >= cur.x;
        if (isSideBySide && dxNeeded <= dyNeeded * 1.35) {
          other.x = pushRightX;
        } else {
          other.y = pushDownY;
        }
        changed = true;
        queue.push(other.id);
      }
    }
  }

  return changed ? copy : nodes;
}

/**
 * Computes proportional target card height on the Strategy Board when a card or memo expands
 * due to typed or dictated text, without ever shrinking below `currentHeight` or `minHeight`.
 */
export function computeAutoCardHeight(params: {
  currentHeight: number;
  textScrollHeight: number;
  chromeHeight?: number;
  minHeight?: number;
  maxHeight?: number;
}): number {
  const chrome = Math.max(60, Math.round(params.chromeHeight ?? 116));
  const minH = Math.max(120, Math.round(params.minHeight ?? 160));
  const maxH = Math.max(minH, Math.round(params.maxHeight ?? 1200));
  const needed = Math.ceil(Math.max(0, params.textScrollHeight) + chrome);
  const clamped = Math.min(maxH, Math.max(minH, needed));
  return Math.max(Math.round(params.currentHeight), clamped);
}

/**
 * Replaces legacy "OtterCrew" / "MR.Studio" / "Cutline Studio" / "Revenco Films" display copy
 * with the unified "YouTuMax" / "@youtumax" brand identity.
 */
export function migrateLegacyBrandText(text: string): string {
  if (!text) return text;
  return text
    .replace(/@ottercrew\b/gi, '@youtumax')
    .replace(/@mr\.studio\b/gi, '@youtumax')
    .replace(/ottercrew\.com/gi, 'youtumax.com')
    .replace(/https?:\/\/mr\.studio/gi, 'https://youtumax.com')
    .replace(/instagram\.com\/ottercrew/gi, 'instagram.com/youtumax')
    .replace(/youtube\.com\/@ottercrew/gi, 'youtube.com/@youtumax')
    .replace(/tiktok\.com\/@ottercrew/gi, 'tiktok.com/@youtumax')
    .replace(/\bOtterCrew\b/gi, 'YouTuMax')
    .replace(/\bCutline Studio\b/gi, 'YouTuMax')
    .replace(/\bRevenco Films\b/gi, 'YouTuMax')
    .replace(/\bMR\.Studio\b/g, 'YouTuMax')
    .replace(/\bmr\.studio\b/g, 'youtumax.com')
    .replace(/\bMR\.?\s*Studio\b/gi, 'YouTuMax')
    .replace(/\bMR\s+AI\s+Chat\b/gi, 'YouTuMax AI Agent')
    .replace(/\bMR\s+Agent\s+Chat\b/gi, 'YouTuMax AI Agent')
    .replace(/\bMR\s+Agent\b/gi, 'YouTuMax AI Agent')
    .replace(/\bMR\s+Copilot\b/gi, 'YouTuMax AI Agent')
    .replace(/\bYouTuMax\s+Copilot\b/gi, 'YouTuMax AI Agent')
    .replace(/\bYouTuMax\s+Agent\b/gi, 'YouTuMax AI Agent')
    .replace(/\bStrategy\s+AI\s+Chat\b/gi, 'YouTuMax AI Agent');
}

/**
 * Toggles an edge's paused/muted state so creators can temporarily stop a connected node/group
 * from injecting tokens without losing wire layout.
 */
export function toggleEdgePausedState(board: AiBoard, edgeId: string, nowIso = new Date().toISOString()): AiBoard {
  return {
    ...board,
    edges: board.edges.map((e) => (e.id === edgeId ? { ...e, isPaused: !e.isPaused } : e)),
    updatedAt: nowIso,
  };
}

/**
 * Computes IDs of all nodes intersecting a world-space marquee selection rectangle.
 */
export function computeMarqueeSelectedNodeIds(
  nodes: AiBoardNode[],
  rect: { x: number; y: number; width: number; height: number }
): string[] {
  const rx1 = Math.min(rect.x, rect.x + rect.width);
  const ry1 = Math.min(rect.y, rect.y + rect.height);
  const rx2 = Math.max(rect.x, rect.x + rect.width);
  const ry2 = Math.max(rect.y, rect.y + rect.height);
  if (rx2 - rx1 < 4 && ry2 - ry1 < 4) return [];

  return nodes
    .filter((n) => {
      const nx1 = n.x;
      const ny1 = n.y;
      const nx2 = n.x + n.width;
      const ny2 = n.y + n.height;
      return nx1 < rx2 && nx2 > rx1 && ny1 < ry2 && ny2 > ry1;
    })
    .map((n) => n.id);
}

/**
 * Removes a group container and its outgoing edges while leaving all member nodes intact on canvas.
 */
export function ungroupNodes(board: AiBoard, groupId: string, nowIso = new Date().toISOString()): AiBoard {
  return {
    ...board,
    groups: board.groups.filter((g) => g.id !== groupId),
    edges: board.edges.filter((e) => !(e.sourceType === 'group' && e.sourceId === groupId)),
    updatedAt: nowIso,
  };
}

/**
 * Appends a numbered version snapshot onto board.versionHistory (max 25 kept).
 */
export function recordBoardVersionSnapshot(
  board: AiBoard,
  summary: string,
  authorName = 'Creator',
  nowIso = new Date().toISOString()
): AiBoard {
  const existing = board.versionHistory || [];
  const nextNumber =
    existing.length > 0 ? Math.max(...existing.map((s) => s.versionNumber)) + 1 : 1;
  const snapshot: BoardVersionSnapshot = {
    id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    versionNumber: nextNumber,
    authorName,
    summary: clampText(summary || 'Saved board checkpoint', 200),
    nodeCount: board.nodes.length,
    groupCount: board.groups.length,
    edgeCount: board.edges.length,
    createdAt: nowIso,
    nodes: board.nodes.map((n) => ({ ...n })),
    groups: board.groups.map((g) => ({ ...g })),
    edges: board.edges.map((e) => ({ ...e })),
  };
  return {
    ...board,
    versionHistory: [...existing, snapshot].slice(-25),
    updatedAt: nowIso,
  };
}

/**
 * Restores nodes, groups, and edges from a saved version snapshot while preserving history.
 */
export function restoreBoardVersionSnapshot(
  board: AiBoard,
  snapshotId: string,
  nowIso = new Date().toISOString()
): AiBoard {
  const target = (board.versionHistory || []).find((s) => s.id === snapshotId);
  if (!target) return board;
  const withPreRestore = recordBoardVersionSnapshot(
    board,
    `Auto-checkpoint before restoring v${target.versionNumber}`,
    'Creator',
    nowIso
  );
  return {
    ...withPreRestore,
    nodes: target.nodes.map((n) => ({ ...n })),
    groups: target.groups.map((g) => ({ ...g })),
    edges: target.edges.map((e) => ({ ...e })),
    updatedAt: nowIso,
  };
}

export interface GlobalSearchWorkspaceResult {
  boards: AiBoard[];
  nodeMatches: Array<{ boardId: string; boardTitle: string; node: AiBoardNode; snippet: string }>;
  chatMatches: Array<{
    boardId: string;
    boardTitle: string;
    chatNodeId: string;
    chatTitle: string;
    threadId?: string;
    messageId: string;
    role: 'user' | 'assistant';
    snippet: string;
  }>;
}

/**
 * Global cross-board full-text search across Board titles, all Card/Transcript bodies, AND all Chat Thread transcripts.
 */
export function globalSearchWorkspace(
  boards: AiBoard[],
  query: string
): GlobalSearchWorkspaceResult {
  const activeBoards = boards.filter((b) => !b.deletedAt);
  const q = query.trim().toLowerCase();
  if (!q) {
    return { boards: activeBoards, nodeMatches: [], chatMatches: [] };
  }

  const matchedBoards = activeBoards.filter(
    (b) => b.title.toLowerCase().includes(q) || b.description.toLowerCase().includes(q)
  );

  const nodeMatches: GlobalSearchWorkspaceResult['nodeMatches'] = [];
  const chatMatches: GlobalSearchWorkspaceResult['chatMatches'] = [];

  for (const b of activeBoards) {
    for (const n of b.nodes) {
      if (n.kind !== 'chat') {
        const hay = `${n.title}\n${n.content}\n${n.sourceUrl || ''}\n${(n.highlights || []).join(' ')}`;
        const idx = hay.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const start = Math.max(0, idx - 32);
          nodeMatches.push({
            boardId: b.id,
            boardTitle: b.title,
            node: n,
            snippet: hay.slice(start, start + 140).replace(/\s+/g, ' ').trim(),
          });
        }
      } else {
        const threads = n.chatThreads && n.chatThreads.length > 0
          ? n.chatThreads
          : [{ id: 'default', title: 'Main', messages: n.chatMessages || [] }];
        for (const th of threads) {
          for (const msg of th.messages || []) {
            const idx = (msg.text || '').toLowerCase().indexOf(q);
            if (idx >= 0) {
              const start = Math.max(0, idx - 32);
              chatMatches.push({
                boardId: b.id,
                boardTitle: b.title,
                chatNodeId: n.id,
                chatTitle: n.title,
                threadId: th.id,
                messageId: msg.id,
                role: msg.role,
                snippet: msg.text.slice(start, start + 140).replace(/\s+/g, ' ').trim(),
              });
            }
          }
        }
      }
    }
  }

  return {
    boards: matchedBoards,
    nodeMatches: nodeMatches.slice(0, 30),
    chatMatches: chatMatches.slice(0, 30),
  };
}

/**
 * Generates aspect-ratio-accurate SVG studio concept art for Image Editor batches & Chat visual generations.
 */
export function buildImageConceptSvgDataUrl(params: {
  title: string;
  headline: string;
  subline?: string;
  accentColor?: string;
  aspectRatio?: 'auto' | '1:1' | '16:9' | '4:3' | '9:16' | '4:5';
  variantIndex?: number;
}): string {
  const ratio = params.aspectRatio || '16:9';
  const [w, h] =
    ratio === '1:1'
      ? [640, 640]
      : ratio === '9:16'
        ? [540, 960]
        : ratio === '4:5'
          ? [640, 800]
          : ratio === '4:3'
            ? [640, 480]
            : [640, 360];

  const accents = ['#38bdf8', '#2BB3C0', '#6366F1', '#10B981'];
  const accent =
    params.accentColor && /^#[0-9a-fA-F]{6}$/.test(params.accentColor)
      ? params.accentColor
      : accents[(params.variantIndex || 0) % accents.length];
  const titleLine = escapeXmlSafe((params.title || 'STUDIO CONCEPT').slice(0, 42).toUpperCase());
  const headLine = escapeXmlSafe((params.headline || 'Visual Concept Frame').slice(0, 36));
  const subLine = escapeXmlSafe((params.subline || 'Gemini 4 Hydrogen Art Direction').slice(0, 52));
  const variantBadge = `VARIANT 0${(params.variantIndex || 0) + 1} · ${ratio.toUpperCase()}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070B0E"/>
      <stop offset="52%" stop-color="#111B24"/>
      <stop offset="100%" stop-color="#080D12"/>
    </linearGradient>
    <radialGradient id="spot" cx="72%" cy="28%" r="58%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect width="${w}" height="${h}" fill="url(#spot)"/>
  <rect x="28" y="28" width="${w - 56}" height="${h - 56}" rx="18" fill="none" stroke="#24353F" stroke-width="1.5"/>
  <text x="52" y="72" fill="${accent}" font-family="ui-monospace, monospace" font-size="13" font-weight="700" letter-spacing="1.4">${variantBadge}</text>
  <text x="52" y="${Math.round(h * 0.46)}" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="${w < 600 ? 28 : 32}" font-weight="800">${headLine}</text>
  <text x="52" y="${Math.round(h * 0.46 + 38)}" fill="#CBD5E1" font-family="system-ui, -apple-system, sans-serif" font-size="15">${titleLine}</text>
  <rect x="52" y="${h - 92}" width="${w - 104}" height="40" rx="8" fill="#0B1115" fill-opacity="0.82" stroke="#2C3F4D"/>
  <text x="68" y="${h - 67}" fill="#94A3B8" font-family="ui-monospace, monospace" font-size="12">${subLine}</text>
</svg>`;

  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(svg);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return `data:image/svg+xml;base64,${btoa(bin)}`;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Computes the live 11-step Momentum checklist (10 Core + 1 Bonus) and completion metrics.
 */
export function computeAgentMomentum(params: {
  boards: AiBoard[];
  vaultItems: VaultItem[];
  studioPosts?: StudioPostProject[];
  hasUsedDiscovery?: boolean;
  hasShared?: boolean;
}): {
  tasks: MomentumTaskProgress[];
  completedCount: number;
  totalCount: number;
  percent: number;
  streakDays: number;
} {
  const activeBoards = params.boards.filter((b) => !b.deletedAt);
  const allNodes = activeBoards.flatMap((b) => b.nodes);
  const allChatMsgs = allNodes
    .filter((n) => n.kind === 'chat')
    .flatMap((n) => [
      ...(n.chatMessages || []),
      ...((n.chatThreads || []).flatMap((t) => t.messages || [])),
    ]);

  const hasSource = allNodes.some(
    (n) => n.kind === 'link' || n.kind === 'website' || n.kind === 'file' || n.kind === 'creator-profile'
  );
  const hasAskedChat = allChatMsgs.some((m) => m.role === 'user');
  const hasDiscover = Boolean(params.hasUsedDiscovery) || allNodes.some((n) => n.kind === 'creator-profile');
  const hasScript =
    allNodes.some((n) => n.outputFormat === 'short-script' || n.outputFormat === 'youtube-script') ||
    allChatMsgs.some((m) => m.role === 'assistant' && (m.toolMode === 'short-script' || m.toolMode === 'youtube-script'));
  const hasPlannedPost =
    (params.studioPosts?.length || 0) > 0 || allNodes.some((n) => n.kind === 'content-project');
  const hasCreatedImage =
    allNodes.some((n) => n.kind === 'image-editor' || n.kind === 'image') ||
    allChatMsgs.some((m) => Boolean(m.imageDataUrl));
  const hasEditedImage = allNodes.some(
    (n) => n.kind === 'image-editor' && (n.imageEditorConfig?.variants?.length || 0) > 0
  );
  const hasCarousel =
    allNodes.some((n) => n.outputFormat === 'carousel') ||
    allChatMsgs.some((m) => m.toolMode === 'carousel');
  const hasRecording = allNodes.some((n) => n.kind === 'voice');
  const hasVault = params.vaultItems.length > 0;
  const hasSharedBoard =
    Boolean(params.hasShared) ||
    activeBoards.some((b) => b.shareMode === 'public-view' || b.shareMode === 'public-comment');

  const tasks: MomentumTaskProgress[] = [
    { id: 'mom-source', label: 'Add a source', rewardLabel: 'Step 1', completed: hasSource, actionSection: 'canvas' },
    { id: 'mom-ask', label: 'Ask about your sources', rewardLabel: 'Step 2', completed: hasAskedChat, actionSection: 'canvas' },
    { id: 'mom-discover', label: 'Find inspiration in Discover', rewardLabel: 'Step 3', completed: hasDiscover, actionSection: 'canvas' },
    { id: 'mom-script', label: 'Create a script', rewardLabel: 'Step 4', completed: hasScript, actionSection: 'canvas' },
    { id: 'mom-plan', label: 'Plan a post in Studio', rewardLabel: 'Step 5', completed: hasPlannedPost, actionSection: 'studio' },
    { id: 'mom-img-create', label: 'Create an image concept', rewardLabel: 'Step 6', completed: hasCreatedImage, actionSection: 'canvas' },
    { id: 'mom-img-edit', label: 'Run an Image Editor batch', rewardLabel: 'Step 7', completed: hasEditedImage, actionSection: 'canvas' },
    { id: 'mom-carousel', label: 'Create a carousel', rewardLabel: 'Step 8', completed: hasCarousel, actionSection: 'canvas' },
    { id: 'mom-record', label: 'Record a voice note', rewardLabel: 'Step 9', completed: hasRecording, actionSection: 'canvas' },
    { id: 'mom-vault', label: 'Save something to your Vault', rewardLabel: 'Step 10', completed: hasVault, actionSection: 'vault' },
    { id: 'mom-share', label: 'Share a board link', rewardLabel: 'Bonus', completed: hasSharedBoard, actionSection: 'boards' },
  ];

  const completedCount = tasks.filter((t) => t.completed).length;
  return {
    tasks,
    completedCount,
    totalCount: tasks.length,
    percent: Math.round((completedCount / tasks.length) * 100),
    streakDays: Math.max(1, Math.min(30, completedCount)),
  };
}

/**
 * Extracts verified HTTP(S) WebCitation entries from Gemini groundingChunks metadata.
 */
export function extractWebCitationsFromGrounding(groundingChunks: unknown): WebCitation[] {
  if (!Array.isArray(groundingChunks)) return [];
  const seen = new Set<string>();
  const out: WebCitation[] = [];
  for (const chunk of groundingChunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
    const uri = typeof web?.uri === 'string' ? web.uri.trim() : '';
    if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    const title =
      typeof web?.title === 'string' && web.title.trim()
        ? web.title.trim().slice(0, 120)
        : uri.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80);
    out.push({ title, uri: uri.slice(0, 500) });
    if (out.length >= 10) break;
  }
  return out;
}

const VALID_COPILOT_ACTION_TYPES = new Set<CopilotWorkspaceActionType>([
  'save_to_vault',
  'create_board_card',
  'create_board_group',
  'create_strategy_board',
  'wire_all_board_sources',
  'create_idea_note',
  'create_script_draft',
  'create_studio_post',
  'create_board_template',
  'create_brand_profile',
  'move_or_schedule_item',
  'create_carousel_draft',
  'schedule_calendar_post',
  'run_brainstorm',
  'activate_or_train_skill',
  'navigate_view',
]);

/**
 * Computes today's dateKey, next Monday's dateKey, and a 10-day reference table so Copilot can resolve
 * phrases like "next Monday", "tomorrow", or "this Friday" into exact YYYY-MM-DD keys.
 */
export function getUpcomingWeekScheduleBlock(nowDate = new Date()): {
  todayKey: string;
  nextMondayKey: string;
  scheduleBlock: string;
} {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayKey = fmt(nowDate);
  const dayOfWeek = nowDate.getUTCDay();
  const daysUntilNextMonday = dayOfWeek === 1 ? 7 : (8 - dayOfWeek) % 7 || 7;
  const nextMon = new Date(nowDate.getTime() + daysUntilNextMonday * 86_400_000);
  const nextMondayKey = fmt(nextMon);

  const lines: string[] = [
    `Today: ${weekdays[dayOfWeek]} (${todayKey})`,
    `Next Monday: ${nextMondayKey}`,
  ];
  for (let offset = 1; offset <= 10; offset++) {
    const dt = new Date(nowDate.getTime() + offset * 86_400_000);
    const label = offset === 1 ? 'Tomorrow' : `In ${offset} days`;
    lines.push(`- ${label} (${weekdays[dt.getUTCDay()]}): ${fmt(dt)}`);
  }

  return {
    todayKey,
    nextMondayKey,
    scheduleBlock: lines.join('\n'),
  };
}

/**
 * Validates and normalizes AI-issued Copilot workspace actions before execution on the client.
 */
export function normalizeCopilotWorkspaceActions(raw: unknown): CopilotWorkspaceAction[] {
  if (!Array.isArray(raw)) return [];
  const validPlatforms = new Set<SocialPlatform>([
    'youtube',
    'instagram',
    'tiktok',
    'linkedin',
    'facebook',
    'x',
    'web',
    'other',
  ]);
  const out: CopilotWorkspaceAction[] = [];
  raw.slice(0, 8).forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawType = String(rec.type || '') as CopilotWorkspaceActionType;
    if (!VALID_COPILOT_ACTION_TYPES.has(rawType)) return;
    const title = clampText(rec.title || rec.sourceItemTitle || 'Workspace Item', 160).trim() || 'Workspace Item';
    const rawPlat = typeof rec.platform === 'string' ? rec.platform.toLowerCase() : '';
    const sourceUrl =
      typeof rec.sourceUrl === 'string' && /^https?:\/\//i.test(rec.sourceUrl.trim())
        ? clampText(rec.sourceUrl.trim(), 500)
        : undefined;
    const inferredPlat = sourceUrl ? extractPlatformFromUrl(sourceUrl) : 'other';
    const platform: SocialPlatform = validPlatforms.has(rawPlat as SocialPlatform)
      ? (rawPlat as SocialPlatform)
      : inferredPlat;

    const resolvedDateKey =
      typeof rec.scheduledDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.scheduledDateKey)
        ? rec.scheduledDateKey
        : typeof rec.targetDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.targetDateKey)
          ? rec.targetDateKey
          : undefined;

    const normalizedChannels = Array.isArray(rec.studioChannels)
      ? rec.studioChannels
          .map((ch) => String(ch || '').toLowerCase() as SocialPlatform)
          .filter((ch) => validPlatforms.has(ch))
          .slice(0, 6)
      : undefined;

    out.push({
      id: clampText(rec.id || `act-${Date.now()}-${idx}`, 100),
      type: rawType,
      title,
      ...(typeof rec.content === 'string' && rec.content.trim()
        ? { content: clampText(rec.content.trim(), 4000) }
        : {}),
      platform,
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(typeof rec.creatorHandle === 'string' && rec.creatorHandle.trim()
        ? { creatorHandle: clampText(rec.creatorHandle.trim(), 80) }
        : {}),
      ...(typeof rec.whyItWorks === 'string' && rec.whyItWorks.trim()
        ? { whyItWorks: clampText(rec.whyItWorks.trim(), 800) }
        : {}),
      ...(Array.isArray(rec.tags)
        ? {
            tags: rec.tags
              .slice(0, 8)
              .map((t) => clampText(String(t || '').trim(), 32))
              .filter(Boolean),
          }
        : {}),
      ...(rec.vaultKind === 'video' ||
      rec.vaultKind === 'hook' ||
      rec.vaultKind === 'carousel' ||
      rec.vaultKind === 'creator' ||
      rec.vaultKind === 'note'
        ? { vaultKind: rec.vaultKind }
        : {}),
      ...(typeof rec.targetView === 'string' && rec.targetView.trim()
        ? { targetView: clampText(rec.targetView.trim(), 60) }
        : {}),
      ...(typeof rec.targetSubSection === 'string' && rec.targetSubSection.trim()
        ? { targetSubSection: clampText(rec.targetSubSection.trim(), 40) }
        : {}),
      ...(rec.cardKind === 'note' || rec.cardKind === 'link' || rec.cardKind === 'output'
        ? { cardKind: rec.cardKind }
        : {}),
      ...(typeof rec.groupTitle === 'string' && rec.groupTitle.trim()
        ? { groupTitle: clampText(rec.groupTitle.trim(), 120) }
        : {}),
      ...(normalizedChannels && normalizedChannels.length > 0 ? { studioChannels: normalizedChannels } : {}),
      ...(typeof rec.voiceSummary === 'string' && rec.voiceSummary.trim()
        ? { voiceSummary: clampText(rec.voiceSummary.trim(), 600) }
        : {}),
      ...(typeof rec.niche === 'string' && rec.niche.trim()
        ? { niche: clampText(rec.niche.trim(), 140) }
        : {}),
      ...(typeof rec.sourceItemTitle === 'string' && rec.sourceItemTitle.trim()
        ? { sourceItemTitle: clampText(rec.sourceItemTitle.trim(), 160) }
        : {}),
      ...(resolvedDateKey
        ? {
            scheduledDateKey: resolvedDateKey,
            targetDateKey: resolvedDateKey,
          }
        : {}),
      ...(typeof rec.scheduledTime === 'string' && rec.scheduledTime.trim()
        ? { scheduledTime: clampText(rec.scheduledTime.trim(), 16) }
        : {}),
      ...(typeof rec.skillName === 'string' && rec.skillName.trim()
        ? { skillName: clampText(rec.skillName.trim(), 100) }
        : {}),
      ...(typeof rec.skillPrompt === 'string' && rec.skillPrompt.trim()
        ? { skillPrompt: clampText(rec.skillPrompt.trim(), 2000) }
        : {}),
    });
  });
  return out;
}

/**
 * Builds a complete, structured snapshot of everything built, written, and read across the entire MR workspace
 * so MR Copilot natively understands Idea Notes, Boards, Scripts, Carousels, Vault, Studio Posts, Templates, Brands, Calendar, and Learnings.
 */
export function buildFullWorkspaceContextSnapshot(params: {
  boards: AiBoard[];
  activeBoardId: string;
  brands: BrandProfile[];
  activeBrandId: string;
  vaultItems: VaultItem[];
  studioPosts?: Array<{
    id: string;
    title: string;
    status: string;
    targetChannels?: string[];
    scheduledDateKey?: string;
    content?: string;
  }>;
  customTemplates?: Array<{
    id: string;
    title: string;
    category?: string;
    formatLabel?: string;
  }>;
  ideaNotes: Array<{
    id: string;
    title: string;
    content: string;
    category?: string;
    pinned?: boolean;
    updatedAt?: string;
  }>;
  scripts: ScriptBlueprint[];
  activeScriptId?: string | null;
  carouselDecks: CarouselDeck[];
  scoutedVideos?: Array<{
    title: string;
    creatorHandle?: string;
    platform?: string;
    sourceUrl?: string;
    openingHook?: string;
    visualFormula?: string;
  }>;
  igPulseSnapshot?: {
    username: string;
    followersCount: number;
    totalViews: number | null;
    totalLikes: number;
    avgEngagementRate: number;
    recentPosts: Array<{
      shortcode: string;
      title: string;
      viewCount: number | null;
      likeCount: number;
      isVideo: boolean;
    }>;
  } | null;
  brainstormSessions?: Array<{
    rawThought: string;
    ideas: Array<{ title: string; contrarianAngle?: string }>;
  }>;
  calendarTasks?: Array<{
    id: string;
    title: string;
    dateKey: string;
    time?: string;
    completed?: boolean;
    platform?: string;
  }>;
  scriptLearnings?: Array<{
    title?: string;
    summary?: string;
    verdictSummary?: string;
    hookFormulaLearned?: string;
    reusableRulesForAI?: string[];
    createdAt?: string;
  }>;
  maxChars?: number;
}): string {
  const maxChars = params.maxChars ?? 18000;
  const sections: string[] = [];

  const activeBoard =
    params.boards.find((b) => b.id === params.activeBoardId && !b.deletedAt) ||
    params.boards.find((b) => !b.deletedAt);

  if (activeBoard) {
    const nodeLines = activeBoard.nodes.slice(0, 22).map((n) => {
      if (n.kind === 'chat') {
        const lastAssistant = (n.chatMessages || [])
          .filter((m) => m.role === 'assistant')
          .slice(-1)[0];
        return `- [AI CHAT: ${n.title}]${lastAssistant ? ` Last reply: ${lastAssistant.text.slice(0, 220).replace(/\s+/g, ' ')}` : ''}`;
      }
      const preview = (n.content || '').replace(/\s+/g, ' ').trim().slice(0, 260);
      return `- [${n.kind.toUpperCase()}: ${n.title}]${n.sourceUrl ? ` (${n.sourceUrl})` : ''}: ${preview}`;
    });
    sections.push(
      `## ACTIVE AI BOARD: "${activeBoard.title}" (${activeBoard.nodes.length} cards, ${activeBoard.groups.length} groups)\n` +
        `Groups: ${activeBoard.groups.map((g) => g.title).join(', ') || 'None'}\n` +
        nodeLines.join('\n')
    );
  }

  const otherBoards = params.boards.filter((b) => !b.deletedAt && b.id !== activeBoard?.id);
  if (otherBoards.length > 0) {
    sections.push(
      `## OTHER AI BOARDS (${otherBoards.length})\n` +
        otherBoards
          .slice(0, 8)
          .map(
            (b) =>
              `- "${b.title}" (${b.nodes.length} cards: ${b.nodes
                .filter((n) => n.kind !== 'chat')
                .slice(0, 5)
                .map((n) => `${n.title}: ${(n.content || '').replace(/\s+/g, ' ').slice(0, 90)}`)
                .join(' | ')})`
          )
          .join('\n')
    );
  }

  if (params.ideaNotes.length > 0) {
    sections.push(
      `## WRITTEN IDEA NOTES & MEMOS (${params.ideaNotes.length})\n` +
        params.ideaNotes
          .slice(0, 14)
          .map((note) => {
            const body = (note.content || '').replace(/\s+/g, ' ').trim().slice(0, 900);
            return `- [${note.pinned ? 'PINNED · ' : ''}${note.category || 'Note'}] "${note.title}": ${body || '(empty note)'}`;
          })
          .join('\n')
    );
  }

  if (params.scripts.length > 0) {
    const activeScr = params.activeScriptId
      ? params.scripts.find((s) => s.id === params.activeScriptId)
      : undefined;
    if (activeScr) {
      const beatLines = (activeScr.timeline || [])
        .slice(0, 8)
        .map(
          (b, idx) =>
            `  ${idx + 1}. [${b.timeSegment || '0:00'} ${b.section || 'Beat'}] Spoken: "${(b.spokenScript || '').replace(/\s+/g, ' ').slice(0, 140)}" | Visual: ${(b.visualCue || '').replace(/\s+/g, ' ').slice(0, 100)}`
        )
        .join('\n');
      sections.push(
        `## CURRENTLY OPEN SCRIPT IN SCRIPT STUDIO: "${activeScr.title}" (${activeScr.targetLength || 'Short'}, ${activeScr.productionStage || 'draft'})\n` +
          `Goal: ${(activeScr.goal || '').slice(0, 160)}\n` +
          (beatLines || '  (No timeline beats yet)')
      );
    }
    sections.push(
      `## SAVED SCRIPTS (${params.scripts.length})\n` +
        params.scripts
          .slice(0, 10)
          .map((s) => {
            const hook = s.timeline?.[0]?.spokenScript || s.subtitle || '';
            return `- "${s.title}" (${s.targetLength || 'Short'}, ${s.productionStage || 'draft'}) · Goal: ${(s.goal || '').slice(0, 120)} · Hook: ${hook.slice(0, 160).replace(/\s+/g, ' ')}`;
          })
          .join('\n')
    );
  }

  if (params.carouselDecks.length > 0) {
    sections.push(
      `## CAROUSEL DECKS (${params.carouselDecks.length})\n` +
        params.carouselDecks
          .slice(0, 8)
          .map(
            (d) =>
              `- "${d.title}" (${d.slides?.length || 0} slides): ${(d.slides || [])
                .slice(0, 3)
                .map((sl) => sl.headline)
                .join(' / ')}`
          )
          .join('\n')
    );
  }

  if (params.vaultItems.length > 0) {
    sections.push(
      `## SWIPE VAULT & SAVED VIDEOS (${params.vaultItems.length})\n` +
        params.vaultItems
          .slice(0, 12)
          .map(
            (v) =>
              `- [${v.kind.toUpperCase()} · ${v.platform}] "${v.title}"${v.creatorHandle ? ` by ${v.creatorHandle}` : ''}${v.sourceUrl ? ` (${v.sourceUrl})` : ''} — ${(v.whyItWorks || v.content || '').replace(/\s+/g, ' ').slice(0, 140)}`
          )
          .join('\n')
    );
  }

  if (params.studioPosts && params.studioPosts.length > 0) {
    sections.push(
      `## CONTENT STUDIO POSTS (${params.studioPosts.length})\n` +
        params.studioPosts
          .slice(0, 10)
          .map(
            (p) =>
              `- [${(p.status || 'draft').toUpperCase()}] "${p.title}"${p.targetChannels?.length ? ` (${p.targetChannels.join('/')})` : ''}${p.scheduledDateKey ? ` -> ${p.scheduledDateKey}` : ''} — ${(p.content || '').replace(/\s+/g, ' ').slice(0, 120)}`
          )
          .join('\n')
    );
  }

  if (params.customTemplates && params.customTemplates.length > 0) {
    sections.push(
      `## SAVED CUSTOM BOARD TEMPLATES (${params.customTemplates.length})\n` +
        params.customTemplates
          .slice(0, 8)
          .map((t) => `- "${t.title}" (${t.category || 'Custom'} · ${t.formatLabel || 'Template'})`)
          .join('\n')
    );
  }

  const activeBrand =
    params.brands.find((b) => b.id === params.activeBrandId) || params.brands[0];
  if (activeBrand) {
    sections.push(
      `## ACTIVE BRAND VOICE DNA: ${activeBrand.name} (${activeBrand.handle || ''})\n` +
        `Niche: ${activeBrand.niche} | Offer: ${activeBrand.coreOffer || 'Creator ecosystem'} | Audience: ${activeBrand.targetAudience || ''}\n` +
        `Tone: ${activeBrand.voiceSummary}`
    );
  }
  if (params.brands.length > 1) {
    sections.push(
      `## ALL BRAND PROFILES (${params.brands.length})\n` +
        params.brands.map((b) => `- ${b.name} (${b.handle || ''}): ${b.niche}`).join('\n')
    );
  }

  if (params.calendarTasks && params.calendarTasks.length > 0) {
    sections.push(
      `## CALENDAR SCHEDULE (${params.calendarTasks.length})\n` +
        params.calendarTasks
          .slice(0, 10)
          .map(
            (t) =>
              `- ${t.dateKey}${t.time ? ` ${t.time}` : ''}: ${t.title} [${t.completed ? 'Done' : 'Planned'}]`
          )
          .join('\n')
    );
  }

  if (params.scoutedVideos && params.scoutedVideos.length > 0) {
    sections.push(
      `## VIDEO RADAR · SCOUTED REFERENCES (${params.scoutedVideos.length})\n` +
        params.scoutedVideos
          .slice(0, 10)
          .map(
            (v) =>
              `- [${(v.platform || 'video').toUpperCase()}] "${v.title}"${v.creatorHandle ? ` by ${v.creatorHandle}` : ''}${v.sourceUrl ? ` (${v.sourceUrl})` : ''} — Hook: ${(v.openingHook || v.visualFormula || '').replace(/\s+/g, ' ').slice(0, 120)}`
          )
          .join('\n')
    );
  }

  if (params.igPulseSnapshot) {
    const ig = params.igPulseSnapshot;
    const totalViewsSegment =
      typeof ig.totalViews === 'number' && ig.totalViews > 0
        ? ` · ${ig.totalViews.toLocaleString()} verified views`
        : '';
    sections.push(
      `## DAILY INSTAGRAM PULSE (@${ig.username} · ${ig.followersCount.toLocaleString()} followers${totalViewsSegment} · ${ig.totalLikes.toLocaleString()} likes · ${ig.avgEngagementRate}% eng)\n` +
        (ig.recentPosts || [])
          .slice(0, 8)
          .map(
            (p) =>
              `- [${p.isVideo ? 'REEL' : 'POST'} ${p.shortcode}] "${p.title.slice(0, 72)}" — ${typeof p.viewCount === 'number' && p.viewCount > 0 ? `${p.viewCount.toLocaleString()} views, ` : ''}${p.likeCount} likes`
          )
          .join('\n')
    );
  }

  if (params.brainstormSessions && params.brainstormSessions.length > 0) {
    sections.push(
      `## RECENT BRAINSTORM SESSIONS (${params.brainstormSessions.length})\n` +
        params.brainstormSessions
          .slice(0, 5)
          .map(
            (bs) =>
              `- Spark: "${bs.rawThought.slice(0, 100)}" -> Ideas: ${bs.ideas
                .slice(0, 3)
                .map((id) => `"${id.title.slice(0, 60)}"`)
                .join(', ')}`
          )
          .join('\n')
    );
  }

  if (params.scriptLearnings && params.scriptLearnings.length > 0) {
    sections.push(
      `## CREATOR STYLE LEARNINGS (${params.scriptLearnings.length})\n` +
        params.scriptLearnings
          .slice(0, 6)
          .map(
            (l) =>
              `- ${l.title || 'Learning'}: ${(l.summary || l.verdictSummary || l.hookFormulaLearned || '').slice(0, 150)}`
          )
          .join('\n')
    );
  }

  return sections.join('\n\n').slice(0, maxChars);
}

/**
 * Sanitizes a user-trained AI Specialist Skill record before saving to state or cloud storage.
 */
export function sanitizeCustomSkillForCloud(raw: Partial<AiCustomSkill>): AiCustomSkill {
  const nowIso = new Date().toISOString();
  return {
    id: clampText(raw.id || `skill-${Date.now()}`, 120),
    name: clampText(raw.name || 'Custom Specialist Skill', 80).trim() || 'Custom Specialist Skill',
    tagline: clampText(raw.tagline || '', 180).trim(),
    userPrompt: clampText(raw.userPrompt || '', 2400).trim(),
    ...(Array.isArray(raw.referenceUrls) && raw.referenceUrls.length > 0
      ? {
          referenceUrls: raw.referenceUrls
            .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
            .slice(0, 6)
            .map((u) => clampText(u.trim(), 400)),
        }
      : {}),
    scope: raw.scope === 'today' ? 'today' : 'always',
    ...(raw.dateKey ? { dateKey: clampText(raw.dateKey, 20) } : {}),
    researchSummary: clampText(raw.researchSummary || '', 3200).trim(),
    corePrinciples: (Array.isArray(raw.corePrinciples) ? raw.corePrinciples : [])
      .slice(0, 10)
      .map((p) => clampText(String(p || '').trim(), 280))
      .filter(Boolean),
    frameworks: (Array.isArray(raw.frameworks) ? raw.frameworks : [])
      .slice(0, 6)
      .map((f) => ({
        title: clampText(String(f?.title || '').trim(), 120),
        steps: (Array.isArray(f?.steps) ? f.steps : [])
          .slice(0, 8)
          .map((s) => clampText(String(s || '').trim(), 220))
          .filter(Boolean),
      }))
      .filter((f) => f.title),
    signatureTechniques: (Array.isArray(raw.signatureTechniques) ? raw.signatureTechniques : [])
      .slice(0, 10)
      .map((t) => clampText(String(t || '').trim(), 240))
      .filter(Boolean),
    antiPatterns: (Array.isArray(raw.antiPatterns) ? raw.antiPatterns : [])
      .slice(0, 8)
      .map((a) => clampText(String(a || '').trim(), 240))
      .filter(Boolean),
    ...(Array.isArray(raw.citations) && raw.citations.length > 0
      ? {
          citations: raw.citations
            .filter((c) => c && typeof c.uri === 'string' && /^https?:\/\//i.test(c.uri))
            .slice(0, 10)
            .map((c) => ({
              title: clampText(c.title || c.uri, 120),
              uri: clampText(c.uri, 500),
            })),
        }
      : {}),
    createdAt: clampText(raw.createdAt || nowIso, 60),
    updatedAt: clampText(raw.updatedAt || nowIso, 60),
  };
}

/**
 * Formats an active trained Specialist Skill into a high-authority instruction block for Gemini 4 Hydrogen.
 */
export function buildSkillSystemPromptBlock(skill?: AiCustomSkill | null): string {
  if (!skill || !skill.name) return '';
  const parts: string[] = [
    `ACTIVE TRAINED SPECIALIST SKILL: ${skill.name.toUpperCase()}${skill.tagline ? ` — ${skill.tagline}` : ''}`,
    skill.scope === 'today' ? `SKILL MODE: Today's Dedicated Focus (${skill.dateKey || 'Active Session'})` : 'SKILL MODE: Permanent Specialist Persona',
    `CREATOR BRIEF: ${skill.userPrompt}`,
    skill.researchSummary ? `DEEP RESEARCH MASTERY DOCTRINE:\n${skill.researchSummary}` : '',
    skill.corePrinciples.length > 0
      ? `NON-NEGOTIABLE EXPERT PRINCIPLES:\n${skill.corePrinciples.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
      : '',
    skill.frameworks.length > 0
      ? `EXECUTION FRAMEWORKS:\n${skill.frameworks
          .map((fw) => `- ${fw.title}: ${fw.steps.join(' -> ')}`)
          .join('\n')}`
      : '',
    skill.signatureTechniques.length > 0
      ? `SIGNATURE CRAFT TECHNIQUES:\n${skill.signatureTechniques.map((t) => `- ${t}`).join('\n')}`
      : '',
    skill.antiPatterns.length > 0
      ? `AMATEUR MISTAKES TO STRICTLY AVOID:\n${skill.antiPatterns.map((a) => `- Avoid: ${a}`).join('\n')}`
      : '',
  ].filter(Boolean);
  return parts.join('\n\n').slice(0, 6000);
}

export interface StructuredAiBulletItem {
  label?: string;
  body: string;
  indent: number;
  indexBadge?: string;
}

export type StructuredAiBlock =
  | { kind: 'paragraph'; text: string; label?: string }
  | { kind: 'bullets'; items: StructuredAiBulletItem[] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; language: string; code: string };

export interface StructuredAiSection {
  id: string;
  title: string;
  badge?: string;
  blocks: StructuredAiBlock[];
}

export interface ParsedStructuredAiReply {
  introBlocks: StructuredAiBlock[];
  sections: StructuredAiSection[];
}

function cleanRawHeading(line: string): { title: string; badge?: string } {
  const stripped = line
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/\*\*/g, '')
    .trim();

  // Detect e.g. "Post 1 — Monday, Dec 7 (Instagram Reel)" or "1. Exact Instagram Search Queries" or "Step 2: Visual Hook"
  const postOrStepMatch = stripped.match(
    /^(Post\s+\d+|Day\s+\d+|Step\s+\d+|Slide\s+\d+|Beat\s+\d+|Option\s+[A-Z0-9]+|Phase\s+\d+|\d+\.)\s*[—–\-:]?\s*(.+)$/i
  );
  if (postOrStepMatch) {
    const rawBadge = postOrStepMatch[1].replace(/\.$/, '').trim().toUpperCase();
    const restTitle = postOrStepMatch[2].trim();
    return {
      badge: rawBadge.length <= 12 ? rawBadge : undefined,
      title: restTitle || stripped,
    };
  }
  return { title: stripped };
}

function extractKeyValueFromLine(rawLine: string): { label?: string; body: string } {
  const trimmed = rawLine.trim();
  // Match "**Title:** *Webcam to Cinema Rig*" or "**Opening Hook (0:00–0:02):** Hold the cheap..."
  const boldKeyMatch = trimmed.match(/^\*\*([^*]{2,56}?)\*\*\s*[:—–-]\s*(.+)$/);
  if (boldKeyMatch) {
    return {
      label: boldKeyMatch[1].replace(/:$/, '').trim(),
      body: boldKeyMatch[2].trim(),
    };
  }
  const boldInsideColonMatch = trimmed.match(/^\*\*([^*]{2,56}?):\*\*\s*(.+)$/);
  if (boldInsideColonMatch) {
    return {
      label: boldInsideColonMatch[1].trim(),
      body: boldInsideColonMatch[2].trim(),
    };
  }
  // Match "* **Opening Hook:**" with empty body (header bullet for sub-bullets)
  const boldOnlyHeader = trimmed.match(/^\*\*([^*]{2,56}?):?\*\*$/);
  if (boldOnlyHeader) {
    return {
      label: boldOnlyHeader[1].replace(/:$/, '').trim(),
      body: '',
    };
  }
  return { body: trimmed };
}

/**
 * Parses a raw markdown response from MR Copilot or MR Agent Chat into clean visual cards,
 * key-value bullet items, quote callouts, and code blocks so it is effortless to scan.
 */
export function parseStructuredAiReply(rawText: string): ParsedStructuredAiReply {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { introBlocks: [], sections: [] };
  }

  const lines = normalized.split('\n');
  const introBlocks: StructuredAiBlock[] = [];
  const sections: StructuredAiSection[] = [];
  let currentSection: StructuredAiSection | null = null;
  let pendingBullets: StructuredAiBulletItem[] = [];
  let inCodeFence = false;
  let codeLang = '';
  let codeLines: string[] = [];

  const targetBlocks = (): StructuredAiBlock[] =>
    currentSection ? currentSection.blocks : introBlocks;

  const flushBullets = () => {
    if (pendingBullets.length > 0) {
      targetBlocks().push({ kind: 'bullets', items: pendingBullets });
      pendingBullets = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Handle ``` code fences
    if (trimmed.startsWith('```')) {
      flushBullets();
      if (!inCodeFence) {
        inCodeFence = true;
        codeLang = trimmed.slice(3).trim() || 'text';
        codeLines = [];
      } else {
        targetBlocks().push({
          kind: 'code',
          language: codeLang,
          code: codeLines.join('\n'),
        });
        inCodeFence = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushBullets();
      continue;
    }

    // Horizontal rule `---` or `***`
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushBullets();
      continue;
    }

    // Markdown Heading (`#` through `######`) OR standalone bold section title like `**Post 1 — Monday**`
    const isMarkdownHeading = /^#{1,6}\s+.+/.test(trimmed);
    const isStandaloneSectionHeader =
      !isMarkdownHeading &&
      /^(?:\*\*)?(?:Post\s+\d+|Day\s+\d+|Step\s+\d+|Slide\s+\d+|Phase\s+\d+)(?:\s*[—–\-:]\s*.+)(?:\*\*)?$/i.test(
        trimmed
      ) &&
      trimmed.length <= 120;

    if (isMarkdownHeading || isStandaloneSectionHeader) {
      flushBullets();
      const { title, badge } = cleanRawHeading(trimmed);
      if (title) {
        currentSection = {
          id: `sec-${sections.length + 1}`,
          title,
          ...(badge ? { badge } : {}),
          blocks: [],
        };
        sections.push(currentSection);
        continue;
      }
    }

    // Blockquote (`> ...`)
    if (trimmed.startsWith('>')) {
      flushBullets();
      const quoteText = trimmed.replace(/^>\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      if (quoteText) {
        targetBlocks().push({ kind: 'quote', text: quoteText });
      }
      continue;
    }

    // Bullet item (`* `, `- `, `• `, or numbered `1. ` inside a section)
    const bulletMatch = rawLine.match(/^(\s*)(?:[*•-]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      const leadingSpaces = bulletMatch[1]?.length || 0;
      const indent = leadingSpaces >= 2 ? 1 : 0;
      const contentPart = bulletMatch[2].trim();
      const numMatch = rawLine.trim().match(/^(\d+)[.)]\s+/);
      const { label, body } = extractKeyValueFromLine(contentPart);
      pendingBullets.push({
        ...(label ? { label } : {}),
        body,
        indent,
        ...(numMatch ? { indexBadge: numMatch[1] } : {}),
      });
      continue;
    }

    // Regular paragraph line (may also be a `**Title:** Value` key-value line!)
    flushBullets();
    const cleanedLine = trimmed.replace(/^#{1,6}\s*/, '');
    if (!cleanedLine) continue;
    const { label, body } = extractKeyValueFromLine(cleanedLine);
    if (label) {
      targetBlocks().push({ kind: 'paragraph', label, text: body });
    } else {
      targetBlocks().push({ kind: 'paragraph', text: cleanedLine });
    }
  }

  flushBullets();
  if (inCodeFence && codeLines.length > 0) {
    targetBlocks().push({
      kind: 'code',
      language: codeLang,
      code: codeLines.join('\n'),
    });
  }

  // Pass 4 Hygiene: prevent mixed card numbering like `01, 02, BEAT 1, BEAT 2, 05, 06`.
  // If only a subset of sections carry custom badges (e.g. BEAT 1 / BEAT 2 amidst numbered cards),
  // clear those partial badges so every section renders consistent sequential 01, 02, 03... numbering.
  if (sections.length > 1) {
    const badgedCount = sections.filter((s) => Boolean(s.badge)).length;
    if (badgedCount > 0 && badgedCount < sections.length) {
      for (const sec of sections) {
        delete sec.badge;
      }
    }
  }

  return { introBlocks, sections };
}

/**
 * Progressive Guided New Board System
 * Default new boards start clean with Step 1 (Inspiration) + Step 2 (My Business & What I Do) + MR AI Chat,
 * and progressively expand one step at a time via "Next Step →" or "AI Suggest Next", finishing with `/done` Ready Post.
 */
export function createDefaultGuidedBoard(params: {
  brand?: BrandProfile | null;
  boardCount?: number;
  folderId?: string;
  nowIso?: string;
}): AiBoard {
  const { boardCount = 1, folderId, nowIso = new Date().toISOString() } = params;
  const brand = params.brand ?? {
    id: 'brand-workspace',
    name: 'My Workspace',
    handle: '@creator',
    niche: 'Short-form content',
    businessSummary: '',
    brandSummary: '',
    targetAudience: '',
    coreOffer: '',
    contentPillars: [],
    toneAttributes: [],
  };
  const brandName = (brand.name || 'My Workspace').trim() || 'My Workspace';
  const brandId = brand.id || 'brand-workspace';
  const stamp = Date.now();
  const grpInspId = `grp-${stamp}-insp`;
  const grpBizId = `grp-${stamp}-biz`;
  const chatId = `node-${stamp}-chat`;

  const businessLines = [
    brand.businessSummary ||
      brand.brandSummary ||
      `${brandName}${brand.handle && brand.handle !== '@creator' ? ` (${brand.handle})` : ''} — ${brand.niche || 'Short-form content'}.`,
    brand.targetAudience ? `Audience: ${brand.targetAudience}` : '',
    brand.coreOffer ? `Core Offer: ${brand.coreOffer}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    id: `board-${stamp}-${Math.random().toString(36).slice(2, 5)}`,
    title: `${brandName} Board ${boardCount}`,
    description: 'Guided strategy board: Inspiration + My Business wired directly to YouTuMax AI Agent.',
    brandId,
    ...(folderId ? { folderId } : {}),
    viewport: { x: 40, y: 104, zoom: 0.84 },
    groups: [
      {
        id: grpInspId,
        icon: '💡',
        title: 'Step 1 · Inspiration',
        subtitle: 'Drop your raw idea, video link, uploaded clip, or spark here',
        x: 44,
        y: 44,
        width: 390,
        height: 310,
        accentColor: '#2A2D35',
        createdAt: nowIso,
      },
      {
        id: grpBizId,
        icon: '🏢',
        title: 'Step 2 · My Business & What I Do',
        subtitle: 'Auto-loaded from your Brand DNA so every draft stays on-brand',
        brandId,
        x: 44,
        y: 388,
        width: 390,
        height: 300,
        accentColor: '#2A2D35',
        createdAt: nowIso,
      },
    ],
    nodes: [
      {
        id: `node-${stamp}-idea`,
        kind: 'note',
        title: translateFromActiveLanguage(
          'board:guidedDefault.inspirationNoteTitle',
          undefined,
          'Drop Your Idea Here'
        ),
        x: 68,
        y: 112,
        width: 342,
        height: 210,
        zIndex: 2,
        accentColor: '#2A2D35',
        content: translateFromActiveLanguage(
          'board:guidedDefault.inspirationNoteContent',
          undefined,
          'Write your raw idea, paste an Instagram/TikTok/YouTube link, or upload a reference clip into this Inspiration group.\n\nUse the bottom toolbar to add notes, links, or media, click Mindmap on any card to expand branches, or message the AI Agent card directly.'
        ),
        highlights: [
          translateFromActiveLanguage(
            'board:guidedDefault.inspirationHighlight1',
            undefined,
            'Paste a link or add notes from the bottom toolbar'
          ),
          translateFromActiveLanguage(
            'board:guidedDefault.inspirationHighlight2',
            undefined,
            'Select any card to generate Mindmap branches'
          ),
          translateFromActiveLanguage(
            'board:guidedDefault.inspirationHighlight3',
            undefined,
            'Type /done in chat to create a Ready Post'
          ),
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-${stamp}-biz`,
        kind: 'note',
        title: `${brandName} — What I Do & Offer`,
        x: 68,
        y: 456,
        width: 342,
        height: 205,
        zIndex: 3,
        accentColor: '#2A2D35',
        brandTagId: brandId,
        content: businessLines,
        highlights: (brand.contentPillars || brand.toneAttributes || []).slice(0, 3),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: chatId,
        kind: 'chat',
        title:
          brandName.toLowerCase() === 'youtumax' ||
          brandName.toLowerCase() === 'my workspace'
            ? 'YouTuMax AI Agent'
            : `${brandName} · YouTuMax AI Agent`,
        x: 512,
        y: 52,
        width: 530,
        height: 640,
        zIndex: 4,
        accentColor: '#2A2D35',
        content: '',
        chatFocusPreset: 'poppy-balanced',
        chatBrandId: brandId,
        chatMessages: [
          {
            id: `msg-${stamp}-init`,
            role: 'assistant',
            text: translateFromActiveLanguage(
              'board:guidedDefault.agentWelcomeText',
              { brandName },
              `**${brandName} Strategy Board Ready**\n\n**Step 1 · Inspiration** and **Step 2 · My Business & What I Do** are wired into this chat.\n\n• Drop your idea, link, or clip into **Inspiration**, or add new cards from the bottom toolbar.\n• Select any note and click **Mindmap** to branch angles, or ask me directly to draft hooks and scripts.\n• When we finish crafting your script or post, type \`/done\` or **"I'm done"** to create your **Ready Post** card for Content Studio.`
            ),
            toolMode: 'chat',
            connectedSourceCount: 2,
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    edges: [
      {
        id: `edge-${stamp}-insp`,
        sourceId: grpInspId,
        sourceType: 'group',
        targetId: chatId,
        label: 'Inspiration',
      },
      {
        id: `edge-${stamp}-biz`,
        sourceId: grpBizId,
        sourceType: 'group',
        targetId: chatId,
        label: 'My Business',
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface GuidedStepDescriptor {
  stepKey: 'voice' | 'creators' | 'ideas' | 'expert-brain' | 'ready-post';
  stepNumber: number;
  icon: string;
  groupTitle: string;
  groupSubtitle: string;
  accentColor: string;
  buttonLabel: string;
}

export function getNextGuidedBoardStep(board: AiBoard): GuidedStepDescriptor | null {
  const titles = board.groups.map((g) => g.title.toLowerCase());
  const hasVoice = titles.some((t) => t.includes('voice') || t.includes('tone') || t.includes('my content'));
  if (!hasVoice) {
    return {
      stepKey: 'voice',
      stepNumber: board.groups.length + 1,
      icon: '🎙️',
      groupTitle: `Step ${board.groups.length + 1} · My Voice & Content`,
      groupSubtitle: 'Your speaking style, signature phrases & avoid rules wired to YouTuMax AI Agent',
      accentColor: '#10B981',
      buttonLabel: 'Next: My Voice & Content',
    };
  }

  const hasCreators = titles.some((t) => t.includes('creator') || t.includes('benchmark') || t.includes('competitor'));
  if (!hasCreators) {
    return {
      stepKey: 'creators',
      stepNumber: board.groups.length + 1,
      icon: '🌟',
      groupTitle: `Step ${board.groups.length + 1} · Creators & Inspiration`,
      groupSubtitle: 'Reference creators, outlier Reels & visual styles to study and remix',
      accentColor: '#EC4899',
      buttonLabel: 'Next: Creators & Inspiration',
    };
  }

  const hasIdeas = titles.some((t) => t.includes('new video idea') || t.includes('video ideas') || t.includes('brainstorm'));
  if (!hasIdeas) {
    return {
      stepKey: 'ideas',
      stepNumber: board.groups.length + 1,
      icon: '🎬',
      groupTitle: `Step ${board.groups.length + 1} · New Video Ideas`,
      groupSubtitle: 'Type any rough ideas or angles here — AI blends them with your prior steps',
      accentColor: '#38bdf8',
      buttonLabel: 'Next: New Video Ideas',
    };
  }

  const hasExpert = titles.some((t) => t.includes('expert brain') || t.includes('100 viral hooks') || t.includes('playbook'));
  if (!hasExpert) {
    return {
      stepKey: 'expert-brain',
      stepNumber: board.groups.length + 1,
      icon: '🧠',
      groupTitle: `Step ${board.groups.length + 1} · Expert Brain (100 Viral Hooks)`,
      groupSubtitle: 'Proven hook formulas, pacing structures & craft playbooks wired to chat',
      accentColor: '#6366F1',
      buttonLabel: 'Next: Expert Brain (Hooks)',
    };
  }

  const hasReadyPost = board.nodes.some((n) => n.kind === 'content-project');
  if (!hasReadyPost) {
    return {
      stepKey: 'ready-post',
      stepNumber: board.groups.length + 1,
      icon: '🚀',
      groupTitle: 'Ready Post · Content Studio',
      groupSubtitle: 'Finalize & schedule your post straight into Content Studio',
      accentColor: '#10B981',
      buttonLabel: 'Finish: Create Ready Post',
    };
  }

  return null;
}

export function appendGuidedStepToBoard(params: {
  board: AiBoard;
  brand: BrandProfile;
  customSuggestion?: GuidedNextStepSuggestion | null;
  nowIso?: string;
}): { board: AiBoard; addedLabel: string; addedGroupId?: string; addedNodeId?: string } {
  const { board, brand, customSuggestion, nowIso = new Date().toISOString() } = params;
  const stamp = Date.now();
  const maxZ = board.nodes.reduce((m, n) => Math.max(m, n.zIndex || 1), 3);
  const targetChat = board.nodes.find((n) => n.kind === 'chat');

  // If no custom suggestion and next default step is Ready Post, spawn Ready Post directly
  const defaultNext = !customSuggestion ? getNextGuidedBoardStep(board) : null;
  if (!customSuggestion && defaultNext?.stepKey === 'ready-post') {
    const latestAssistant = targetChat?.chatMessages
      ?.slice()
      .reverse()
      .find((m) => m.role === 'assistant')?.text;
    const spawned = spawnReadyPostNodeFromChat({
      board,
      assistantText: latestAssistant || '',
      nowIso,
    });
    return {
      board: spawned.board,
      addedLabel: 'Ready Post · Content Studio',
      addedNodeId: spawned.nodeId,
    };
  }

  const estimateGuidedCardHeight = (content: string, highlights?: string[]) => {
    const lines = Math.max(
      3,
      (content || '')
        .split('\n')
        .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 40)), 0)
    );
    const hlHeight = highlights && highlights.length > 0 ? 48 : 0;
    return Math.max(185, Math.min(280, 96 + lines * 18 + hlHeight));
  };

  // Compute Left-Zone placement strictly to the left of the Center AI Agent Chat node (never below Chat)
  const leftGroups = board.groups.filter((g) => !targetChat || g.x < targetChat.x);
  const groupWidth = BOARD_STANDARD_CARD_WIDTH + BOARD_GROUP_PAD_X * 2;
  const col1X = 48;
  const col1Groups = leftGroups.filter((g) => g.x < col1X + groupWidth);
  const col1Bottom = col1Groups.reduce(
    (m, g) => Math.max(m, g.y + (g.collapsed ? 48 : g.height)),
    48
  );
  const maxLeftColBottom = leftGroups.reduce(
    (m, g) => Math.max(m, g.y + (g.collapsed ? 48 : g.height)),
    48
  );

  // If Column 1 is tall (> 720px), start a clean second Left-Zone column so groups never become an endless vertical tower
  let groupX = col1X;
  let groupY = leftGroups.length === 0 ? 48 : col1Bottom + 28;
  if (col1Groups.length >= 2 && col1Bottom > 700) {
    const col2X = col1X + groupWidth + 32;
    const col2Groups = leftGroups.filter((g) => g.x >= col2X - 40);
    const col2Bottom = col2Groups.reduce(
      (m, g) => Math.max(m, g.y + (g.collapsed ? 48 : g.height)),
      48
    );
    if (col2Groups.length === 0 || col2Bottom <= col1Bottom) {
      groupX = col2X;
      groupY = col2Groups.length === 0 ? 48 : col2Bottom + 28;
    } else {
      groupY = maxLeftColBottom + 28;
    }
  }

  // Ensure Center AI Chat & Right Zone shift right if needed to preserve >= 96px Left-to-Center gap
  const neededChatMinX = groupX + groupWidth + 104;
  const shiftRightDelta =
    targetChat && targetChat.x < neededChatMinX ? neededChatMinX - targetChat.x : 0;

  const shiftedExistingNodes =
    shiftRightDelta > 0
      ? board.nodes.map((n) =>
          n.id === targetChat?.id ||
          n.kind === 'chat' ||
          n.kind === 'content-project' ||
          n.kind === 'output' ||
          (targetChat && n.x >= targetChat.x)
            ? { ...n, x: n.x + shiftRightDelta }
            : n
        )
      : board.nodes;

  const groupId = `grp-step-${stamp}-${Math.random().toString(36).slice(2, 5)}`;

  if (customSuggestion) {
    const cards = customSuggestion.starterCards.slice(0, 2);
    let cardCursorY = groupY + BOARD_GROUP_PAD_TOP;
    const newNodes: AiBoardNode[] = cards.map((c, idx) => {
      const h = estimateGuidedCardHeight(c.content, c.highlights);
      const node: AiBoardNode = {
        id: `node-aisug-${stamp}-${idx}`,
        kind: 'note',
        title: c.title,
        x: groupX + BOARD_GROUP_PAD_X,
        y: cardCursorY,
        width: BOARD_STANDARD_CARD_WIDTH,
        height: h,
        zIndex: maxZ + 1 + idx,
        accentColor: customSuggestion.accentColor || '#38bdf8',
        content: c.content,
        highlights: c.highlights || [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      cardCursorY += h + BOARD_GROUP_CARD_GAP;
      return node;
    });

    const computedGroupHeight =
      newNodes.length > 0
        ? cardCursorY - BOARD_GROUP_CARD_GAP - groupY + BOARD_GROUP_PAD_BOTTOM
        : 220;

    const newGroup: AiBoardGroup = {
      id: groupId,
      icon: customSuggestion.icon || '🎯',
      title: customSuggestion.groupTitle,
      subtitle: customSuggestion.groupSubtitle,
      x: groupX,
      y: groupY,
      width: groupWidth,
      height: computedGroupHeight,
      accentColor: customSuggestion.accentColor || '#38bdf8',
      createdAt: nowIso,
    };

    const newEdges: AiBoardEdge[] = targetChat
      ? [
          ...board.edges,
          {
            id: `edge-step-${stamp}`,
            sourceId: groupId,
            sourceType: 'group',
            targetId: targetChat.id,
            label: customSuggestion.groupTitle.slice(0, 28),
          },
        ]
      : board.edges;

    return {
      board: {
        ...board,
        groups: [...board.groups, newGroup],
        nodes: [...shiftedExistingNodes, ...newNodes],
        edges: newEdges,
        updatedAt: nowIso,
      },
      addedLabel: customSuggestion.groupTitle,
      addedGroupId: groupId,
    };
  }

  if (!defaultNext) {
    return { board, addedLabel: 'All guided steps complete' };
  }

  let starterNodes: AiBoardNode[] = [];
  if (defaultNext.stepKey === 'voice') {
    const voiceText = [
      brand.voiceSummary || 'Direct, human, high-contrast storytelling.',
      brand.speakingStyle ? `Speaking Style: ${brand.speakingStyle}` : '',
      brand.topPhrases?.length ? `Signature Phrases: ${brand.topPhrases.slice(0, 4).join(' · ')}` : '',
      brand.avoidRules?.length ? `Avoid: ${brand.avoidRules.slice(0, 3).join(' · ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const hl = (brand.toneAttributes || ['Direct', 'Visual', 'Zero Fluff']).slice(0, 4);
    starterNodes = [
      {
        id: `node-voice-${stamp}`,
        kind: 'note',
        title: `${brand.name} Voice & Content Rules`,
        x: groupX + BOARD_GROUP_PAD_X,
        y: groupY + BOARD_GROUP_PAD_TOP,
        width: BOARD_STANDARD_CARD_WIDTH,
        height: estimateGuidedCardHeight(voiceText, hl),
        zIndex: maxZ + 1,
        accentColor: defaultNext.accentColor,
        brandTagId: brand.id,
        content: voiceText,
        highlights: hl,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  } else if (defaultNext.stepKey === 'creators') {
    const txt =
      'Drop 1–3 creators or breakout Reels/Shorts from Video Radar into this box.\n\nNote what caught your eye:\n• Opening visual frame (0–2s)\n• Cut rhythm & sound cues\n• Why viewers saved or commented';
    const hl = ['Paste IG/TikTok/YT creator URLs', 'Drop clips from Video Radar', 'Auto-wired into YouTuMax AI Agent'];
    starterNodes = [
      {
        id: `node-creators-${stamp}`,
        kind: 'note',
        title: 'Reference Creators & Winning Formats',
        x: groupX + BOARD_GROUP_PAD_X,
        y: groupY + BOARD_GROUP_PAD_TOP,
        width: BOARD_STANDARD_CARD_WIDTH,
        height: estimateGuidedCardHeight(txt, hl),
        zIndex: maxZ + 1,
        accentColor: defaultNext.accentColor,
        content: txt,
        highlights: hl,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  } else if (defaultNext.stepKey === 'ideas') {
    const txt =
      'Type any rough idea, headline, or shoot concept here—even messy bullet points.\n\nYouTuMax AI Agent will combine your ideas here with your Inspiration, Business, Voice, and Creator references automatically:\n1. ';
    const hl = ['Type raw ideas directly here', 'Blends with Steps 1–3', 'Ask chat to turn #1 into a script'];
    starterNodes = [
      {
        id: `node-ideas-${stamp}`,
        kind: 'note',
        title: 'My New Video Ideas (Type Freely)',
        x: groupX + BOARD_GROUP_PAD_X,
        y: groupY + BOARD_GROUP_PAD_TOP,
        width: BOARD_STANDARD_CARD_WIDTH,
        height: estimateGuidedCardHeight(txt, hl),
        zIndex: maxZ + 1,
        accentColor: defaultNext.accentColor,
        content: txt,
        highlights: hl,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  } else {
    const txt =
      'PROVEN OPENING PATTERNS:\n1. Contrarian Proof: "Everyone shoots [X] wrong—watch what happens when I move ONE light."\n2. Specific Result + Constraint: "How I filmed a $10K commercial look in a tiny room with 1 lens."\n3. Visual Mid-Action Reveal: Start on the dramatic final frame, then smash-cut to raw behind-the-scenes.\n4. Myth Buster: "Stop buying [gear/tool] until you fix this 3-second framing mistake."\n\nSwap this card with any Expert Brain framework or custom skill!';
    const hl = ['0–2s visual proof before talking', '1 tension shift every 5–7 seconds', 'Loop ending back to hook'];
    starterNodes = [
      {
        id: `node-expert-${stamp}`,
        kind: 'note',
        title: '100 Viral Hooks & Retention Playbook',
        x: groupX + BOARD_GROUP_PAD_X,
        y: groupY + BOARD_GROUP_PAD_TOP,
        width: BOARD_STANDARD_CARD_WIDTH,
        height: estimateGuidedCardHeight(txt, hl),
        zIndex: maxZ + 1,
        accentColor: defaultNext.accentColor,
        content: txt,
        highlights: hl,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  }

  const starterHeight = starterNodes[0]?.height ?? 220;
  const newGroup: AiBoardGroup = {
    id: groupId,
    icon: defaultNext.icon,
    title: defaultNext.groupTitle,
    subtitle: defaultNext.groupSubtitle,
    x: groupX,
    y: groupY,
    width: groupWidth,
    height: BOARD_GROUP_PAD_TOP + starterHeight + BOARD_GROUP_PAD_BOTTOM,
    accentColor: defaultNext.accentColor,
    createdAt: nowIso,
  };

  const newEdges: AiBoardEdge[] = targetChat
    ? [
        ...board.edges,
        {
          id: `edge-step-${stamp}`,
          sourceId: groupId,
          sourceType: 'group',
          targetId: targetChat.id,
          label: defaultNext.groupTitle.slice(0, 28),
        },
      ]
    : board.edges;

  return {
    board: {
      ...board,
      groups: [...board.groups, newGroup],
      nodes: [...shiftedExistingNodes, ...starterNodes],
      edges: newEdges,
      updatedAt: nowIso,
    },
    addedLabel: defaultNext.groupTitle,
    addedGroupId: groupId,
  };
}

/**
 * Spawns OR updates a linked Ready Post (`content-project`) card to the right of AI Agent Chat
 * using guaranteed collision-free placement and structured ReadyProjectPayload.
 */
export function spawnReadyPostNodeFromChat(params: {
  board: AiBoard;
  assistantText?: string;
  customTitle?: string;
  readyProject?: ReadyProjectPayload;
  sourceChatNodeId?: string;
  nowIso?: string;
}): { board: AiBoard; nodeId: string; updatedExisting: boolean } {
  const {
    board,
    assistantText = '',
    customTitle,
    readyProject,
    sourceChatNodeId,
    nowIso = new Date().toISOString(),
  } = params;
  const stamp = Date.now();
  const chatNode =
    (sourceChatNodeId
      ? board.nodes.find((n) => n.id === sourceChatNodeId)
      : undefined) || board.nodes.find((n) => n.kind === 'chat');
  const maxZ = board.nodes.reduce((m, n) => Math.max(m, n.zIndex || 1), 4);

  const normalizedReady = readyProject
    ? normalizeReadyProjectPayload(readyProject, readyProject.productionFormat)
    : undefined;
  const cleanedText = normalizedReady
    ? buildReadyProjectDisplayText(normalizedReady)
    : assistantText.trim();
  const extractedTitle = extractCleanScriptTitleHint(cleanedText, `${board.title} — Ready Post`);
  const postTitle = clampText(
    normalizedReady?.title || customTitle || extractedTitle || `${board.title} — Ready Post`,
    110
  );
  const postBody = clampText(
    cleanedText || `Finalized deliverable from "${board.title}".`,
    5600
  );
  const targetChannels: SocialPlatform[] =
    normalizedReady?.platforms && normalizedReady.platforms.length > 0
      ? normalizedReady.platforms
      : ['instagram', 'tiktok', 'youtube'];
  const productionFormat: ProductionFormat =
    normalizedReady?.productionFormat || 'talking_head';

  // Find existing Ready Post linked to this chat node so repeat /done updates cleanly instead of duplicating
  const existingReadyEdge = chatNode
    ? board.edges.find((e) => {
        if (e.sourceId !== chatNode.id || e.sourceType !== 'node') return false;
        const target = board.nodes.find((n) => n.id === e.targetId);
        return target?.kind === 'content-project';
      })
    : undefined;
  const existingReadyNode =
    (chatNode
      ? board.nodes.find(
          (n) =>
            n.kind === 'content-project' &&
            n.contentProjectData?.sourceChatNodeId === chatNode.id
        )
      : undefined) ||
    (existingReadyEdge
      ? board.nodes.find((n) => n.id === existingReadyEdge.targetId && n.kind === 'content-project')
      : undefined);

  if (existingReadyNode) {
    const nextNodes = board.nodes.map((n) =>
      n.id === existingReadyNode.id
        ? {
            ...n,
            title: postTitle,
            content: postBody,
            accentColor: '#38bdf8',
            contentProjectData: {
              ...n.contentProjectData,
              title: postTitle,
              postText: postBody,
              status: 'ready' as const,
              targetChannels,
              mediaKind: 'script' as const,
              productionFormat,
              ...(normalizedReady?.audioDirection
                ? { audioDirection: normalizedReady.audioDirection }
                : {}),
              ...(normalizedReady?.summaryLine
                ? { summaryLine: normalizedReady.summaryLine }
                : {}),
              ...(chatNode ? { sourceChatNodeId: chatNode.id } : {}),
              ...(normalizedReady ? { readyProject: normalizedReady } : {}),
            },
            updatedAt: nowIso,
          }
        : n
    );
    return {
      board: {
        ...board,
        nodes: nextNodes,
        updatedAt: nowIso,
      },
      nodeId: existingReadyNode.id,
      updatedExisting: true,
    };
  }

  const cardWidth = 390;
  const cardHeight = 420;
  const preferredOrigin = chatNode
    ? { x: chatNode.x + chatNode.width + 68, y: chatNode.y }
    : { x: 1090, y: 72 };
  const existingRects = (board.nodes || []).map((n) => ({
    x: n.x,
    y: n.y,
    width: n.width || 340,
    height: n.height || 240,
  }));
  const spawnPos = findCollisionFreePosition(
    existingRects,
    { width: cardWidth, height: cardHeight },
    { gap: 64, preferredOrigin }
  );

  const nodeId = `node-ready-post-${stamp}`;
  const readyNode: AiBoardNode = {
    id: nodeId,
    kind: 'content-project',
    title: postTitle,
    x: spawnPos.x,
    y: spawnPos.y,
    width: cardWidth,
    height: cardHeight,
    zIndex: maxZ + 1,
    accentColor: '#38bdf8',
    content: postBody,
    contentProjectData: {
      title: postTitle,
      postText: postBody,
      status: 'ready',
      targetChannels,
      mediaKind: 'script',
      productionFormat,
      ...(normalizedReady?.audioDirection
        ? { audioDirection: normalizedReady.audioDirection }
        : {}),
      ...(normalizedReady?.summaryLine
        ? { summaryLine: normalizedReady.summaryLine }
        : {}),
      ...(chatNode ? { sourceChatNodeId: chatNode.id } : {}),
      ...(normalizedReady ? { readyProject: normalizedReady } : {}),
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextEdges: AiBoardEdge[] = chatNode
    ? [
        ...board.edges,
        {
          id: `edge-ready-${stamp}`,
          sourceId: chatNode.id,
          sourceType: 'node',
          targetId: nodeId,
          label: 'Ready Post',
        },
      ]
    : board.edges;

  return {
    board: {
      ...board,
      nodes: [...board.nodes, readyNode],
      edges: nextEdges,
      updatedAt: nowIso,
    },
    nodeId,
    updatedExisting: false,
  };
}

/**
 * Creates a brand-new dedicated board tailored to a Vault swipe/theme so opening
 * a Vault item never overlaps or clutters an existing board.
 */
export function createDedicatedBoardFromVaultItem(params: {
  item: VaultItem;
  brand: BrandProfile;
  folderId?: string;
  nowIso?: string;
}): AiBoard {
  const { item, brand, folderId, nowIso = new Date().toISOString() } = params;
  const stamp = Date.now();
  const base = createDefaultGuidedBoard({
    brand,
    boardCount: 1,
    folderId,
    nowIso,
  });

  const inspGroup = base.groups[0];
  const chatNode = base.nodes.find((n) => n.kind === 'chat');
  const swipeCard: AiBoardNode = {
    id: `node-vault-seed-${stamp}`,
    kind: item.sourceUrl ? 'link' : 'note',
    title: item.title,
    x: inspGroup.x + 24,
    y: inspGroup.y + 68,
    width: 342,
    height: 220,
    zIndex: 3,
    accentColor: '#38bdf8',
    platform: item.platform,
    ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
    content: [item.content, item.whyItWorks ? `\nWhy it works: ${item.whyItWorks}` : '']
      .filter(Boolean)
      .join('\n'),
    highlights: (item.tags || []).slice(0, 4),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Replace the blank "Drop Your Idea Here" placeholder with the actual Vault swipe card
  const nextNodes = base.nodes
    .filter((n) => !n.title.includes('Drop Your Idea Here'))
    .map((n) =>
      n.id === chatNode?.id
        ? {
            ...n,
            chatMessages: [
              {
                id: `msg-vault-init-${stamp}`,
                role: 'assistant' as const,
                text: `Dedicated board created from Vault swipe: **${item.title}** (${item.kind.toUpperCase()} · ${item.platform}).\n\nIt is loaded in **Step 1 · Inspiration** alongside **Step 2 · My Business & What I Do**. Use the bottom toolbar to add extra notes or links, or ask me to remix this swipe for **${brand.name}** right now!`,
                toolMode: item.kind === 'carousel' ? ('carousel' as const) : ('short-script' as const),
                connectedSourceCount: 2,
                createdAt: nowIso,
              },
            ],
          }
        : n
    );

  return {
    ...base,
    title: item.title.slice(0, 80),
    description: `Dedicated board built from Vault swipe (${item.kind} · ${item.platform})`,
    nodes: [swipeCard, ...nextNodes],
  };
}

/**
 * Resolves vertical overlaps between groups stacked in the same column after a group expands.
 */
export function resolveVerticalGroupStackCollisions(
  groups: AiBoardGroup[],
  nodes: AiBoardNode[],
  preMembersByGroupId?: Record<string, string[]>,
  stackGap = 28
): { groups: AiBoardGroup[]; nodes: AiBoardNode[] } {
  const memberMap: Record<string, string[]> = preMembersByGroupId ? { ...preMembersByGroupId } : {};
  if (!preMembersByGroupId) {
    const claimed = new Set<string>();
    for (const grp of groups) {
      const ids = getGroupMemberNodeIds(grp, nodes).filter((id) => !claimed.has(id));
      ids.forEach((id) => claimed.add(id));
      memberMap[grp.id] = ids;
    }
  }

  const sortedGroups = [...groups].sort((a, b) => a.y - b.y || a.x - b.x);
  const groupPosMap = new Map(sortedGroups.map((g) => [g.id, { ...g }]));
  const nodeShiftY = new Map<string, number>();

  for (let i = 0; i < sortedGroups.length; i += 1) {
    const upper = groupPosMap.get(sortedGroups[i].id)!;
    const upperBottom = upper.y + (upper.collapsed ? 48 : upper.height) + stackGap;

    for (let j = i + 1; j < sortedGroups.length; j += 1) {
      const lower = groupPosMap.get(sortedGroups[j].id)!;
      const overlapsHorizontally =
        lower.x < upper.x + upper.width - 12 && lower.x + lower.width > upper.x + 12;
      if (overlapsHorizontally && lower.y < upperBottom) {
        const deltaY = Math.round(upperBottom - lower.y);
        groupPosMap.set(lower.id, { ...lower, y: lower.y + deltaY });
        for (const mId of memberMap[lower.id] || []) {
          nodeShiftY.set(mId, (nodeShiftY.get(mId) || 0) + deltaY);
        }
      }
    }
  }

  if (nodeShiftY.size === 0 && !sortedGroups.some((g) => groupPosMap.get(g.id)?.y !== g.y)) {
    return { groups, nodes };
  }

  return {
    groups: groups.map((g) => groupPosMap.get(g.id) || g),
    nodes:
      nodeShiftY.size > 0
        ? nodes.map((n) => {
            const dy = nodeShiftY.get(n.id);
            return dy ? { ...n, y: n.y + dy } : n;
          })
        : nodes,
  };
}

/**
 * Creates a new Note card directly inside `groupId`, stacked cleanly below any existing
 * group cards (`16px` gap, `20px` inner padding, uniform `320px` card width), uncollapsing
 * the group if collapsed, recalculating group bounds, and resolving lower column collisions.
 */
export function addNoteToGroup(
  board: AiBoard,
  groupId: string,
  options?: {
    noteId?: string;
    title?: string;
    content?: string;
    measuredHeights?: Record<string, number>;
    nowIso?: string;
  }
): { board: AiBoard; createdNode: AiBoardNode } | null {
  const targetGroup = board.groups.find((g) => g.id === groupId);
  if (!targetGroup) return null;

  const nowIso = options?.nowIso || new Date().toISOString();
  const noteId =
    options?.noteId || `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // Snapshot existing group memberships before expanding/reflowing so neighboring groups never lose/swallow cards
  const preMembersByGroupId: Record<string, string[]> = {};
  const claimed = new Set<string>();
  for (const grp of board.groups) {
    const ids = getGroupMemberNodeIds(grp, board.nodes).filter((id) => !claimed.has(id));
    ids.forEach((id) => claimed.add(id));
    preMembersByGroupId[grp.id] = ids;
  }

  const existingMemberIds = preMembersByGroupId[groupId] || [];
  const existingMembers = board.nodes
    .filter((n) => existingMemberIds.includes(n.id))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const maxMemberBottom = existingMembers.reduce((maxY, m) => {
    const mh = getBoardNodeVisualHeight(m, options?.measuredHeights);
    return Math.max(maxY, m.y + mh);
  }, targetGroup.y + BOARD_GROUP_PAD_TOP);

  const initialY =
    existingMembers.length === 0
      ? targetGroup.y + BOARD_GROUP_PAD_TOP
      : maxMemberBottom + BOARD_GROUP_CARD_GAP;

  const maxZ = board.nodes.reduce((m, n) => Math.max(m, n.zIndex || 1), 1);
  const createdNode: AiBoardNode = {
    id: noteId,
    kind: 'note',
    title: options?.title ?? 'Creator Note',
    x: targetGroup.x + BOARD_GROUP_PAD_X,
    y: initialY,
    width: BOARD_STANDARD_CARD_WIDTH,
    height: 175,
    zIndex: maxZ + 1,
    accentColor: '#38bdf8',
    content: options?.content ?? '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const uncollapsedGroups = board.groups.map((g) =>
    g.id === groupId ? { ...g, collapsed: false } : g
  );
  const nextNodesRaw = [...board.nodes, createdNode];
  const updatedMemberIds = [...existingMemberIds, noteId];
  preMembersByGroupId[groupId] = updatedMemberIds;

  const reflowed = reflowGroupAndMembers(uncollapsedGroups, nextNodesRaw, groupId, {
    explicitMemberIds: updatedMemberIds,
    measuredHeights: options?.measuredHeights,
    nowIso,
  });

  const resolved = resolveVerticalGroupStackCollisions(
    reflowed.groups,
    reflowed.nodes,
    preMembersByGroupId
  );

  const updatedCreated =
    resolved.nodes.find((n) => n.id === noteId) ||
    reflowed.nodes.find((n) => n.id === noteId) ||
    createdNode;

  return {
    createdNode: updatedCreated,
    board: {
      ...board,
      groups: resolved.groups,
      nodes: resolved.nodes,
      updatedAt: nowIso,
    },
  };
}

export function applyBoardPinToggle(
  board: AiBoard,
  nowIso = new Date().toISOString()
): { board: AiBoard; nextPinned: boolean } {
  const nextPinned = !(board.pinned || board.starred);
  return {
    nextPinned,
    board: {
      ...board,
      pinned: nextPinned,
      starred: nextPinned,
      updatedAt: nowIso,
    },
  };
}

export function applyBoardArchiveToggle(
  board: AiBoard,
  nowIso = new Date().toISOString()
): { board: AiBoard; nextArchived: boolean } {
  const nextArchived = !board.archived;
  return {
    nextArchived,
    board: {
      ...board,
      archived: nextArchived,
      archivedAt: nextArchived ? nowIso : undefined,
      updatedAt: nowIso,
    },
  };
}

export function sortStrategyBoardsForSidebar(boards: AiBoard[]): AiBoard[] {
  return boards
    .filter((b) => !b.deletedAt && !b.archived)
    .slice()
    .sort((a, b) => {
      const aPin = a.pinned || a.starred ? 1 : 0;
      const bPin = b.pinned || b.starred ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
}








