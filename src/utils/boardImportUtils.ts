import type {
  AiBoard,
  AiBoardEdge,
  AiBoardNode,
  BrandProfile,
  SocialPlatform,
} from '../types/aiBoard.ts';

export interface BoardNodeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImportedBoardNodeSpec {
  kind: AiBoardNode['kind'];
  title: string;
  content: string;
  sourceUrl?: string;
  thumbnailUrl?: string;
  platform?: SocialPlatform;
  creatorHandle?: string;
  highlights?: string[];
  tags?: string[];
  viewsLabel?: string;
  likesLabel?: string;
  width?: number;
  height?: number;
  accentColor?: string;
  edgeLabel?: string;
  imageDataUrl?: string;
  visualBlueprintData?: AiBoardNode['visualBlueprintData'];
}

export const DEFAULT_COLLISION_GAP_PX = 64;

/**
 * Checks whether two axis-aligned bounding boxes collide when inflated by `gap` pixels.
 * Guarantees at least `gap` px of open air between edges on X or Y.
 */
export function doRectsOverlap(
  a: BoardNodeRect,
  b: BoardNodeRect,
  gap = DEFAULT_COLLISION_GAP_PX
): boolean {
  const safeGap = Math.max(0, gap);
  return !(
    a.x + a.width + safeGap <= b.x ||
    b.x + b.width + safeGap <= a.x ||
    a.y + a.height + safeGap <= b.y ||
    b.y + b.height + safeGap <= a.y
  );
}

/**
 * Computes bounding boxes of all existing nodes on a board and returns a guaranteed
 * collision-free open coordinate with >= `gap` px spacing (default 64px, always >= 60px).
 */
export function findCollisionFreePosition(
  existingNodes: BoardNodeRect[],
  newSize: { width: number; height: number },
  options?: {
    gap?: number;
    preferredOrigin?: { x: number; y: number };
    minX?: number;
    maxRightX?: number;
  }
): { x: number; y: number } {
  const gap = Math.max(60, options?.gap ?? DEFAULT_COLLISION_GAP_PX);
  const originX = options?.preferredOrigin?.x ?? 80;
  const originY = options?.preferredOrigin?.y ?? 100;
  const width = Math.max(180, Math.round(newSize.width));
  const height = Math.max(120, Math.round(newSize.height));
  const minXBound = options?.minX ?? 40;
  const maxRightBound = options?.maxRightX;

  if (!existingNodes || existingNodes.length === 0) {
    return { x: Math.max(minXBound, originX), y: originY };
  }

  const normalized = existingNodes.map((n) => ({
    x: Number.isFinite(n.x) ? n.x : 0,
    y: Number.isFinite(n.y) ? n.y : 0,
    width: Number.isFinite(n.width) && n.width > 0 ? n.width : 340,
    height: Number.isFinite(n.height) && n.height > 0 ? n.height : 240,
  }));

  const isFree = (x: number, y: number): boolean => {
    const candidate: BoardNodeRect = { x, y, width, height };
    return !normalized.some((rect) => doRectsOverlap(candidate, rect, gap));
  };

  // Compute global bounds of existing cards
  let minX = Infinity;
  let minY = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  for (const r of normalized) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxRight) maxRight = r.x + r.width;
    if (r.y + r.height > maxBottom) maxBottom = r.y + r.height;
  }

  // 1. Try clean anchor candidates first: preferred origin, clean column to the right,
  //    or clean row below the lowest existing card.
  const anchorCandidates: Array<{ x: number; y: number }> = [
    { x: originX, y: originY },
    { x: Math.round(Math.max(minXBound, minX)), y: Math.round(maxBottom + gap) },
    { x: Math.round(Math.max(minXBound, maxRight + gap)), y: Math.round(Math.max(80, minY)) },
  ];

  // Also test directly below and directly to the right of each existing node
  for (const r of normalized) {
    anchorCandidates.push({ x: Math.round(r.x), y: Math.round(r.y + r.height + gap) });
    anchorCandidates.push({ x: Math.round(r.x + r.width + gap), y: Math.round(r.y) });
  }

  // First check candidates strictly inside any requested horizontal zone bounds
  if (maxRightBound !== undefined || options?.minX !== undefined) {
    const zoneAnchors = anchorCandidates.filter(
      (c) =>
        c.x >= minXBound &&
        c.y >= 40 &&
        (maxRightBound === undefined || c.x + width <= maxRightBound) &&
        isFree(c.x, c.y)
    );
    if (zoneAnchors.length > 0) {
      zoneAnchors.sort((a, b) => {
        const distA = Math.hypot(a.x - originX, a.y - originY);
        const distB = Math.hypot(b.x - originX, b.y - originY);
        return distA - distB;
      });
      return zoneAnchors[0];
    }
  }

  // Prefer the clean open slot closest to the natural reading flow
  const validAnchors = anchorCandidates.filter(
    (c) => c.x >= minXBound && c.y >= 40 && isFree(c.x, c.y)
  );
  if (validAnchors.length > 0) {
    validAnchors.sort((a, b) => {
      const distA = Math.hypot(a.x - originX, a.y - originY);
      const distB = Math.hypot(b.x - originX, b.y - originY);
      return distA - distB;
    });
    return validAnchors[0];
  }

  // 2. Deterministic fallback: place cleanly in a brand-new column past maxRight
  return {
    x: Math.round(Math.max(minXBound, maxRight + gap)),
    y: Math.round(Math.max(80, minY)),
  };
}

/**
 * Strips messy file prefixes/extensions and returns a crisp studio board title.
 */
export function suggestCleanBoardTitle(
  rawTitle?: string | null,
  fallback = 'New Strategy Board'
): string {
  let clean = String(rawTitle || '')
    .replace(/^(?:active\s+blueprint|blueprint|video\s+blueprint|visual\s+blueprint|copilot\s+reply|inspiration|note|vault)\s*[:\-–—]\s*/i, '')
    .replace(/\bYTSave\.to[_\-\s]*/gi, '')
    .replace(/\.(?:mp4|mov|webm|m4v|avi|mkv)\b/gi, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return fallback;
  if (clean.length > 52) {
    clean = `${clean.slice(0, 49).trim()}…`;
  }
  return clean;
}

/**
 * Creates a brand-new, clean luxury board with the imported item neatly placed on the left
 * and wired cleanly to a fresh AI Agent Chat node on the right—leaving all existing boards untouched.
 */
export function createCleanBoardWithImportedNode(params: {
  title: string;
  brand?: BrandProfile | null;
  nodeSpec: ImportedBoardNodeSpec;
  folderId?: string;
  nowIso?: string;
}): { board: AiBoard; importedNodeId: string; chatNodeId: string } {
  const { brand, nodeSpec, folderId, nowIso = new Date().toISOString() } = params;
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 6);

  const boardId = `board-${stamp}-${rand}`;
  const importedNodeId = `node-import-${stamp}-${rand}`;
  const chatNodeId = `node-chat-${stamp}-${rand}`;
  const cleanTitle = suggestCleanBoardTitle(params.title || nodeSpec.title);

  const cardWidth = Math.max(320, nodeSpec.width ?? 360);
  const cardHeight = Math.max(220, nodeSpec.height ?? 270);
  const cardX = 80;
  const cardY = 100;

  const chatX = cardX + cardWidth + 96; // 96px clean air gap
  const chatY = 100;

  const importedNode: AiBoardNode = {
    id: importedNodeId,
    kind: nodeSpec.kind,
    title: nodeSpec.title.slice(0, 120) || cleanTitle,
    x: cardX,
    y: cardY,
    width: cardWidth,
    height: cardHeight,
    zIndex: 4,
    accentColor: nodeSpec.accentColor || '#D6A662',
    content: nodeSpec.content,
    ...(nodeSpec.sourceUrl ? { sourceUrl: nodeSpec.sourceUrl } : {}),
    ...(nodeSpec.thumbnailUrl ? { thumbnailUrl: nodeSpec.thumbnailUrl } : {}),
    ...(nodeSpec.platform ? { platform: nodeSpec.platform } : {}),
    ...(nodeSpec.creatorHandle ? { creatorHandle: nodeSpec.creatorHandle } : {}),
    ...(nodeSpec.highlights && nodeSpec.highlights.length > 0
      ? { highlights: nodeSpec.highlights.slice(0, 6) }
      : {}),
    ...(nodeSpec.tags && nodeSpec.tags.length > 0 ? { tags: nodeSpec.tags.slice(0, 8) } : {}),
    ...(nodeSpec.viewsLabel ? { viewsLabel: nodeSpec.viewsLabel } : {}),
    ...(nodeSpec.likesLabel ? { likesLabel: nodeSpec.likesLabel } : {}),
    ...(nodeSpec.imageDataUrl ? { imageDataUrl: nodeSpec.imageDataUrl } : {}),
    ...(nodeSpec.visualBlueprintData ? { visualBlueprintData: nodeSpec.visualBlueprintData } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const chatNode: AiBoardNode = {
    id: chatNodeId,
    kind: 'chat',
    title: 'YouTuMax AI Agent',
    x: chatX,
    y: chatY,
    width: 480,
    height: 560,
    zIndex: 5,
    accentColor: '#D6A662',
    content: '',
    chatMessages: [
      {
        id: `msg-import-init-${stamp}`,
        role: 'assistant',
        text: `**${cleanTitle}** is loaded and connected.\n\nAsk me to break down the hook, turn this into a filming-ready script, or map out variations.`,
        toolMode: 'short-script',
        connectedSourceCount: 1,
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const edge: AiBoardEdge = {
    id: `edge-import-${stamp}-${rand}`,
    sourceId: importedNodeId,
    sourceType: 'node',
    targetId: chatNodeId,
    label: nodeSpec.edgeLabel || 'Connected Source',
  };

  const board: AiBoard = {
    id: boardId,
    title: cleanTitle,
    description: `Dedicated workspace board for ${cleanTitle}.`,
    brandId: brand?.id || 'brand-ottercrew',
    ...(folderId ? { folderId } : {}),
    viewport: { x: 40, y: 104, zoom: 0.84 },
    groups: [],
    nodes: [importedNode, chatNode],
    edges: [edge],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { board, importedNodeId, chatNodeId };
}

/**
 * Places a new node into an existing board using guaranteed collision-free bounding-box layout
 * (>= 64px clearance from ALL existing nodes) and wires it cleanly to the board's chat node if present.
 * Never mutates or overlaps any existing node on the board.
 */
export function placeImportedNodeIntoExistingBoard(
  board: AiBoard,
  nodeSpec: ImportedBoardNodeSpec,
  options?: { nowIso?: string; gap?: number }
): { board: AiBoard; importedNodeId: string } {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 6);
  const importedNodeId = `node-import-${stamp}-${rand}`;

  const width = Math.max(320, nodeSpec.width ?? 320);
  const height = Math.max(200, nodeSpec.height ?? 250);

  // Include all existing nodes in collision avoidance so the new card NEVER overlaps anything
  const existingRects: BoardNodeRect[] = (board.nodes || []).map((n) => ({
    x: n.x,
    y: n.y,
    width: n.width || 320,
    height: n.height || 240,
  }));

  const chatNode = (board.nodes || []).find((n) => n.kind === 'chat');
  const isOutputCard = nodeSpec.kind === 'content-project' || nodeSpec.kind === 'output';
  const hasLeftZoneRoom = Boolean(chatNode && chatNode.x - width - 96 >= 40);

  const pos = findCollisionFreePosition(existingRects, { width, height }, {
    gap: Math.max(60, options?.gap ?? DEFAULT_COLLISION_GAP_PX),
    ...(chatNode
      ? isOutputCard
        ? {
            preferredOrigin: { x: chatNode.x + chatNode.width + 96, y: chatNode.y },
            minX: chatNode.x + chatNode.width + 96,
          }
        : hasLeftZoneRoom
          ? {
              preferredOrigin: { x: 48, y: 48 },
              maxRightX: chatNode.x - 96,
            }
          : {}
      : {}),
  });

  const maxZ = (board.nodes || []).reduce((acc, n) => Math.max(acc, n.zIndex || 1), 1);

  const importedNode: AiBoardNode = {
    id: importedNodeId,
    kind: nodeSpec.kind,
    title: nodeSpec.title.slice(0, 120) || 'Imported Item',
    x: pos.x,
    y: pos.y,
    width,
    height,
    zIndex: maxZ + 1,
    accentColor: nodeSpec.accentColor || '#D6A662',
    content: nodeSpec.content,
    ...(nodeSpec.sourceUrl ? { sourceUrl: nodeSpec.sourceUrl } : {}),
    ...(nodeSpec.thumbnailUrl ? { thumbnailUrl: nodeSpec.thumbnailUrl } : {}),
    ...(nodeSpec.platform ? { platform: nodeSpec.platform } : {}),
    ...(nodeSpec.creatorHandle ? { creatorHandle: nodeSpec.creatorHandle } : {}),
    ...(nodeSpec.highlights && nodeSpec.highlights.length > 0
      ? { highlights: nodeSpec.highlights.slice(0, 6) }
      : {}),
    ...(nodeSpec.tags && nodeSpec.tags.length > 0 ? { tags: nodeSpec.tags.slice(0, 8) } : {}),
    ...(nodeSpec.viewsLabel ? { viewsLabel: nodeSpec.viewsLabel } : {}),
    ...(nodeSpec.likesLabel ? { likesLabel: nodeSpec.likesLabel } : {}),
    ...(nodeSpec.imageDataUrl ? { imageDataUrl: nodeSpec.imageDataUrl } : {}),
    ...(nodeSpec.visualBlueprintData ? { visualBlueprintData: nodeSpec.visualBlueprintData } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextEdges: AiBoardEdge[] = chatNode
    ? [
        ...(board.edges || []),
        {
          id: `edge-import-${stamp}-${rand}`,
          sourceId: importedNodeId,
          sourceType: 'node',
          targetId: chatNode.id,
          label: nodeSpec.edgeLabel || 'Connected Source',
        },
      ]
    : [...(board.edges || [])];

  return {
    board: {
      ...board,
      nodes: [...(board.nodes || []), importedNode],
      edges: nextEdges,
      updatedAt: nowIso,
    },
    importedNodeId,
  };
}
