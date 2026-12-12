import type {
  CanvasBoardItem,
  CanvasPoint,
  CanvasStroke,
  ConnectorLineStyle,
  ConnectorPort,
  StoryboardBeatLane,
} from '../types/script.ts';

export interface StoryboardLaneDefinition {
  id: Exclude<StoryboardBeatLane, 'unsorted'>;
  indexLabel: string;
  title: string;
  subtitle: string;
  accentColor: string;
  x: number;
}

export const LANE_COLUMN_WIDTH = 248;
export const LANE_COLUMN_GAP = 16;
export const LANE_START_X = 24;
export const LANE_HEADER_Y = 20;
export const LANE_CONTENT_Y = 82;
export const LANE_CARD_GAP_Y = 20;

export const STORYBOARD_LANES: StoryboardLaneDefinition[] = [
  {
    id: 'hook',
    indexLabel: '01.',
    title: 'Hook',
    subtitle: '0–4s interrupt & contrast',
    accentColor: '#F28C28',
    x: LANE_START_X,
  },
  {
    id: 'setup',
    indexLabel: '02.',
    title: 'Setup',
    subtitle: 'Framing, rig & context',
    accentColor: '#2BB3C0',
    x: LANE_START_X + (LANE_COLUMN_WIDTH + LANE_COLUMN_GAP),
  },
  {
    id: 'escalation',
    indexLabel: '03.',
    title: 'Escalation',
    subtitle: 'B-roll proof & momentum',
    accentColor: '#38BDF8',
    x: LANE_START_X + (LANE_COLUMN_WIDTH + LANE_COLUMN_GAP) * 2,
  },
  {
    id: 'payoff',
    indexLabel: '04.',
    title: 'Payoff / CTA',
    subtitle: 'Result, twist & save cue',
    accentColor: '#34D399',
    x: LANE_START_X + (LANE_COLUMN_WIDTH + LANE_COLUMN_GAP) * 3,
  },
];

export const VALID_LANES = new Set<StoryboardBeatLane>([
  'hook',
  'setup',
  'escalation',
  'payoff',
  'unsorted',
]);

export const MIN_CARD_WIDTH = 176;
export const MAX_CARD_WIDTH = 640;
export const MIN_CARD_HEIGHT = 120;
export const MAX_CARD_HEIGHT = 680;

export function clampCardSize(
  width: number,
  height: number,
  options: { snapToGrid?: boolean; gridSize?: number } = {}
): { width: number; height: number } {
  const step = options.gridSize ?? 16;
  const snappedW = options.snapToGrid ? Math.round(width / step) * step : Math.round(width);
  const snappedH = options.snapToGrid ? Math.round(height / step) * step : Math.round(height);
  return {
    width: Math.max(MIN_CARD_WIDTH, Math.min(MAX_CARD_WIDTH, snappedW)),
    height: Math.max(MIN_CARD_HEIGHT, Math.min(MAX_CARD_HEIGHT, snappedH)),
  };
}

export function getCardVisualHeight(item: CanvasBoardItem): number {
  const base = Math.max(MIN_CARD_HEIGHT, Math.round(item.height || 165));
  if (item.kind === 'image' || item.imageDataUrl) {
    return item.height ? Math.max(160, base) : 240;
  }
  if (item.kind === 'checklist' && Array.isArray(item.checklistItems) && item.checklistItems.length > 0) {
    return Math.max(base, 110 + item.checklistItems.length * 24);
  }
  return base;
}

export function getCardPortPosition(
  item: CanvasBoardItem,
  port: Exclude<ConnectorPort, 'auto'>
): CanvasPoint {
  const w = Math.max(140, Math.round(item.width || 250));
  const h = getCardVisualHeight(item);
  switch (port) {
    case 'top':
      return { x: Math.round(item.x + w / 2), y: Math.round(item.y) };
    case 'right':
      return { x: Math.round(item.x + w), y: Math.round(item.y + h / 2) };
    case 'bottom':
      return { x: Math.round(item.x + w / 2), y: Math.round(item.y + h) };
    case 'left':
      return { x: Math.round(item.x), y: Math.round(item.y + h / 2) };
  }
}

export function chooseOptimalConnectorPorts(
  fromItem: CanvasBoardItem,
  toItem: CanvasBoardItem
): {
  fromPort: Exclude<ConnectorPort, 'auto'>;
  toPort: Exclude<ConnectorPort, 'auto'>;
} {
  const fromH = getCardVisualHeight(fromItem);
  const toH = getCardVisualHeight(toItem);
  const fromCx = fromItem.x + fromItem.width / 2;
  const fromCy = fromItem.y + fromH / 2;
  const toCx = toItem.x + toItem.width / 2;
  const toCy = toItem.y + toH / 2;

  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { fromPort: 'right', toPort: 'left' }
      : { fromPort: 'left', toPort: 'right' };
  }
  return dy >= 0
    ? { fromPort: 'bottom', toPort: 'top' }
    : { fromPort: 'top', toPort: 'bottom' };
}

export interface ResolvedConnectorGeometry {
  start: CanvasPoint;
  end: CanvasPoint;
  fromPort: Exclude<ConnectorPort, 'auto'>;
  toPort: Exclude<ConnectorPort, 'auto'>;
  isMagnetic: boolean;
  midPoint: CanvasPoint;
}

export function resolveConnectorEndpoints(
  stroke: CanvasStroke,
  itemsById: ReadonlyMap<string, CanvasBoardItem>
): ResolvedConnectorGeometry {
  const fromItem = stroke.fromItemId ? itemsById.get(stroke.fromItemId) : undefined;
  const toItem = stroke.toItemId ? itemsById.get(stroke.toItemId) : undefined;

  if (fromItem && toItem) {
    const autoPorts = chooseOptimalConnectorPorts(fromItem, toItem);
    const resolvedFrom: Exclude<ConnectorPort, 'auto'> =
      stroke.fromPort && stroke.fromPort !== 'auto' ? stroke.fromPort : autoPorts.fromPort;
    const resolvedTo: Exclude<ConnectorPort, 'auto'> =
      stroke.toPort && stroke.toPort !== 'auto' ? stroke.toPort : autoPorts.toPort;

    const start = getCardPortPosition(fromItem, resolvedFrom);
    const end = getCardPortPosition(toItem, resolvedTo);

    return {
      start,
      end,
      fromPort: resolvedFrom,
      toPort: resolvedTo,
      isMagnetic: true,
      midPoint: {
        x: Math.round((start.x + end.x) / 2),
        y: Math.round((start.y + end.y) / 2),
      },
    };
  }

  const pts = stroke.points || [];
  const start = pts[0] ?? { x: 0, y: 0 };
  const end = pts[pts.length - 1] ?? start;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const inferredFrom: Exclude<ConnectorPort, 'auto'> =
    Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top';
  const inferredTo: Exclude<ConnectorPort, 'auto'> =
    inferredFrom === 'right'
      ? 'left'
      : inferredFrom === 'left'
        ? 'right'
        : inferredFrom === 'bottom'
          ? 'top'
          : 'bottom';

  return {
    start,
    end,
    fromPort: inferredFrom,
    toPort: inferredTo,
    isMagnetic: false,
    midPoint: {
      x: Math.round((start.x + end.x) / 2),
      y: Math.round((start.y + end.y) / 2),
    },
  };
}

function getPortTangentVector(port: Exclude<ConnectorPort, 'auto'>): CanvasPoint {
  switch (port) {
    case 'top':
      return { x: 0, y: -1 };
    case 'right':
      return { x: 1, y: 0 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
  }
}

export interface ConnectorPathResult {
  pathD: string;
  labelPoint: CanvasPoint;
  headAngleRad: number;
}

export function buildConnectorSvgPath(
  start: CanvasPoint,
  end: CanvasPoint,
  fromPort: Exclude<ConnectorPort, 'auto'>,
  toPort: Exclude<ConnectorPort, 'auto'>,
  lineStyle: ConnectorLineStyle = 'curved'
): ConnectorPathResult {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);

  if (lineStyle === 'elbow') {
    const midX = Math.round((start.x + end.x) / 2);
    const midY = Math.round((start.y + end.y) / 2);
    const horizStart = fromPort === 'left' || fromPort === 'right';

    if (horizStart) {
      const pathD = `M ${start.x} ${start.y} L ${midX} ${start.y} L ${midX} ${end.y} L ${end.x} ${end.y}`;
      const headAngleRad = end.x >= midX ? 0 : Math.PI;
      return {
        pathD,
        labelPoint: { x: midX, y: midY },
        headAngleRad: Math.abs(end.x - midX) < 1 ? Math.atan2(end.y - start.y, 0.001) : headAngleRad,
      };
    }

    const pathD = `M ${start.x} ${start.y} L ${start.x} ${midY} L ${end.x} ${midY} L ${end.x} ${end.y}`;
    const headAngleRad = end.y >= midY ? Math.PI / 2 : -Math.PI / 2;
    return {
      pathD,
      labelPoint: { x: midX, y: midY },
      headAngleRad: Math.abs(end.y - midY) < 1 ? Math.atan2(0.001, end.x - start.x) : headAngleRad,
    };
  }

  // Smooth cubic Bezier for 'curved' and 'dashed'
  const offset = Math.max(36, Math.min(130, Math.round(dist * 0.42)));
  const t1 = getPortTangentVector(fromPort);
  const t2 = getPortTangentVector(toPort);

  const c1x = Math.round(start.x + t1.x * offset);
  const c1y = Math.round(start.y + t1.y * offset);
  const c2x = Math.round(end.x + t2.x * offset);
  const c2y = Math.round(end.y + t2.y * offset);

  const pathD = `M ${start.x} ${start.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${end.x} ${end.y}`;

  // Cubic Bezier midpoint at t=0.5
  const labelPoint = {
    x: Math.round(0.125 * start.x + 0.375 * c1x + 0.375 * c2x + 0.125 * end.x),
    y: Math.round(0.125 * start.y + 0.375 * c1y + 0.375 * c2y + 0.125 * end.y),
  };

  // Tangent near t=1 points from control point 2 toward end
  const tanDx = end.x - c2x;
  const tanDy = end.y - c2y;
  const headAngleRad =
    Math.hypot(tanDx, tanDy) > 2
      ? Math.atan2(tanDy, tanDx)
      : Math.atan2(end.y - start.y, end.x - start.x);

  return { pathD, labelPoint, headAngleRad };
}

export type CanvasAlignmentAction =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'match-width';

export function alignCanvasItems(
  items: CanvasBoardItem[],
  selectedIds: string[],
  action: CanvasAlignmentAction
): CanvasBoardItem[] {
  const idSet = new Set(selectedIds);
  const selected = items.filter((it) => idSet.has(it.id));
  if (selected.length < 2) return items;

  const minX = Math.min(...selected.map((it) => it.x));
  const maxRight = Math.max(...selected.map((it) => it.x + it.width));
  const minY = Math.min(...selected.map((it) => it.y));
  const maxBottom = Math.max(...selected.map((it) => it.y + getCardVisualHeight(it)));
  const centerX = Math.round((minX + maxRight) / 2);
  const middleY = Math.round((minY + maxBottom) / 2);
  const avgWidth = Math.round(
    selected.reduce((sum, it) => sum + it.width, 0) / selected.length
  );

  return items.map((item) => {
    if (!idSet.has(item.id)) return item;
    const h = getCardVisualHeight(item);
    switch (action) {
      case 'left':
        return { ...item, x: Math.round(minX) };
      case 'center':
        return { ...item, x: Math.round(centerX - item.width / 2) };
      case 'right':
        return { ...item, x: Math.round(maxRight - item.width) };
      case 'top':
        return { ...item, y: Math.round(minY) };
      case 'middle':
        return { ...item, y: Math.round(middleY - h / 2) };
      case 'bottom':
        return { ...item, y: Math.round(maxBottom - h) };
      case 'match-width':
        return { ...item, width: Math.max(180, Math.min(420, avgWidth)) };
    }
  });
}

export function distributeCanvasItems(
  items: CanvasBoardItem[],
  selectedIds: string[],
  axis: 'horizontal' | 'vertical'
): CanvasBoardItem[] {
  const idSet = new Set(selectedIds);
  const selected = items.filter((it) => idSet.has(it.id));
  if (selected.length < 3) return items;

  const nextPos = new Map<string, { x?: number; y?: number }>();

  if (axis === 'horizontal') {
    const sorted = [...selected].sort((a, b) => a.x - b.x);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalWidths = sorted.reduce((acc, it) => acc + it.width, 0);
    const totalSpan = last.x + last.width - first.x;
    const gap = Math.max(16, (totalSpan - totalWidths) / (sorted.length - 1));
    let cursorX = first.x;
    for (const item of sorted) {
      nextPos.set(item.id, { x: Math.round(cursorX) });
      cursorX += item.width + gap;
    }
  } else {
    const sorted = [...selected].sort((a, b) => a.y - b.y);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const lastH = getCardVisualHeight(last);
    const totalHeights = sorted.reduce((acc, it) => acc + getCardVisualHeight(it), 0);
    const totalSpan = last.y + lastH - first.y;
    const gap = Math.max(16, (totalSpan - totalHeights) / (sorted.length - 1));
    let cursorY = first.y;
    for (const item of sorted) {
      nextPos.set(item.id, { y: Math.round(cursorY) });
      cursorY += getCardVisualHeight(item) + gap;
    }
  }

  return items.map((item) => {
    const patch = nextPos.get(item.id);
    return patch ? { ...item, ...patch } : item;
  });
}

export interface SmartSnapDragResult {
  x: number;
  y: number;
  guideX: number | null;
  guideY: number | null;
}

export function computeSmartDragPosition(
  movingItem: CanvasBoardItem,
  otherItems: CanvasBoardItem[],
  rawTargetX: number,
  rawTargetY: number,
  options: { snapToGrid: boolean; gridSize?: number; threshold?: number }
): SmartSnapDragResult {
  const threshold = options.threshold ?? 8;
  const gridSize = options.gridSize ?? 16;
  const movingH = getCardVisualHeight(movingItem);

  let bestX = rawTargetX;
  let bestDx = threshold + 1;
  let guideX: number | null = null;

  let bestY = rawTargetY;
  let bestDy = threshold + 1;
  let guideY: number | null = null;

  const movingXAnchors = [
    { offset: 0, pos: rawTargetX },
    { offset: movingItem.width / 2, pos: rawTargetX + movingItem.width / 2 },
    { offset: movingItem.width, pos: rawTargetX + movingItem.width },
  ];
  const movingYAnchors = [
    { offset: 0, pos: rawTargetY },
    { offset: movingH / 2, pos: rawTargetY + movingH / 2 },
    { offset: movingH, pos: rawTargetY + movingH },
  ];

  for (const other of otherItems) {
    if (other.id === movingItem.id) continue;
    const otherH = getCardVisualHeight(other);
    const otherXs = [other.x, other.x + other.width / 2, other.x + other.width];
    const otherYs = [other.y, other.y + otherH / 2, other.y + otherH];

    for (const anchor of movingXAnchors) {
      for (const targetX of otherXs) {
        const dist = Math.abs(anchor.pos - targetX);
        if (dist < bestDx && dist <= threshold) {
          bestDx = dist;
          bestX = targetX - anchor.offset;
          guideX = Math.round(targetX);
        }
      }
    }

    for (const anchor of movingYAnchors) {
      for (const targetY of otherYs) {
        const dist = Math.abs(anchor.pos - targetY);
        if (dist < bestDy && dist <= threshold) {
          bestDy = dist;
          bestY = targetY - anchor.offset;
          guideY = Math.round(targetY);
        }
      }
    }
  }

  if (guideX === null && options.snapToGrid) {
    bestX = Math.round(bestX / gridSize) * gridSize;
  }
  if (guideY === null && options.snapToGrid) {
    bestY = Math.round(bestY / gridSize) * gridSize;
  }

  return {
    x: Math.round(bestX),
    y: Math.round(bestY),
    guideX,
    guideY,
  };
}

export function findMarqueeSelectedIds(
  items: CanvasBoardItem[],
  rect: { x1: number; y1: number; x2: number; y2: number }
): string[] {
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);

  return items
    .filter((item) => {
      const h = getCardVisualHeight(item);
      return !(
        item.x + item.width < minX ||
        item.x > maxX ||
        item.y + h < minY ||
        item.y > maxY
      );
    })
    .map((item) => item.id);
}

export function inferLaneHeuristic(item: CanvasBoardItem, index: number, total: number): Exclude<StoryboardBeatLane, 'unsorted'> {
  if (item.lane && item.lane !== 'unsorted' && VALID_LANES.has(item.lane)) {
    return item.lane;
  }
  const text = `${item.title} ${item.body}`.toLowerCase();
  if (/\b(hook|scroll|pattern|0-3|opening|attention|intro)\b/.test(text)) return 'hook';
  if (/\b(cta|outro|save|follow|payoff|twist|result|final)\b/.test(text)) return 'payoff';
  if (/\b(b-roll|proof|escalat|conflict|climax|demo|action|insert)\b/.test(text)) return 'escalation';
  if (/\b(setup|light|rig|camera|desk|context|framing)\b/.test(text)) return 'setup';

  if (total <= 1) return 'hook';
  const ratio = index / Math.max(1, total - 1);
  if (ratio < 0.25) return 'hook';
  if (ratio < 0.55) return 'setup';
  if (ratio < 0.8) return 'escalation';
  return 'payoff';
}

export function tidyCanvasItemsIntoLanes(
  items: CanvasBoardItem[],
  options: { assignMissingLanes?: boolean } = {}
): CanvasBoardItem[] {
  const laneBuckets = new Map<StoryboardBeatLane, CanvasBoardItem[]>();
  for (const lane of STORYBOARD_LANES) {
    laneBuckets.set(lane.id, []);
  }
  laneBuckets.set('unsorted', []);

  items.forEach((item, idx) => {
    const lane: StoryboardBeatLane =
      item.lane && item.lane !== 'unsorted' && VALID_LANES.has(item.lane)
        ? item.lane
        : options.assignMissingLanes
          ? inferLaneHeuristic(item, idx, items.length)
          : 'unsorted';
    const list = laneBuckets.get(lane) ?? [];
    list.push({ ...item, lane });
    laneBuckets.set(lane, list);
  });

  const positioned = new Map<string, CanvasBoardItem>();

  for (const laneDef of STORYBOARD_LANES) {
    const bucket = (laneBuckets.get(laneDef.id) || []).sort((a, b) => {
      const secA = typeof a.linkedSecond === 'number' ? a.linkedSecond : a.y;
      const secB = typeof b.linkedSecond === 'number' ? b.linkedSecond : b.y;
      return secA - secB;
    });
    let cursorY = LANE_CONTENT_Y;
    for (const item of bucket) {
      const nextWidth = Math.min(LANE_COLUMN_WIDTH - 16, Math.max(212, item.width || 232));
      const updated: CanvasBoardItem = {
        ...item,
        x: laneDef.x + 8,
        y: cursorY,
        width: nextWidth,
        lane: laneDef.id,
      };
      positioned.set(item.id, updated);
      cursorY += getCardVisualHeight(updated) + LANE_CARD_GAP_Y;
    }
  }

  // Tidy any remaining unsorted cards in a neat staging column on the right
  const unsortedBucket = (laneBuckets.get('unsorted') || []).sort((a, b) => a.y - b.y);
  let unsortedY = LANE_CONTENT_Y;
  const unsortedX = LANE_START_X + (LANE_COLUMN_WIDTH + LANE_COLUMN_GAP) * STORYBOARD_LANES.length;
  for (const item of unsortedBucket) {
    const nextWidth = Math.min(LANE_COLUMN_WIDTH - 16, Math.max(212, item.width || 232));
    const updated: CanvasBoardItem = {
      ...item,
      x: unsortedX + 8,
      y: unsortedY,
      width: nextWidth,
      lane: 'unsorted',
    };
    positioned.set(item.id, updated);
    unsortedY += getCardVisualHeight(updated) + LANE_CARD_GAP_Y;
  }

  return items.map((item) => positioned.get(item.id) ?? item);
}

export interface AiOrganizePlanPayload {
  assignments: Array<{
    id: string;
    lane: 'hook' | 'setup' | 'escalation' | 'payoff';
    suggestedTags?: string[];
  }>;
  connectors?: Array<{
    fromItemId: string;
    toItemId: string;
    label?: string;
  }>;
}

export function applyAiOrganizePlan(
  items: CanvasBoardItem[],
  drawings: CanvasStroke[],
  plan: AiOrganizePlanPayload
): { items: CanvasBoardItem[]; drawings: CanvasStroke[]; addedConnectors: number } {
  const assignmentById = new Map(
    (plan.assignments || []).map((a) => [a.id, a])
  );

  const laneUpdated = items.map((item, idx) => {
    const assigned = assignmentById.get(item.id);
    const lane: Exclude<StoryboardBeatLane, 'unsorted'> =
      assigned && VALID_LANES.has(assigned.lane)
        ? assigned.lane
        : inferLaneHeuristic(item, idx, items.length);

    const tags =
      assigned?.suggestedTags && assigned.suggestedTags.length > 0
        ? assigned.suggestedTags.map((t) => String(t).trim().slice(0, 24)).filter(Boolean).slice(0, 4)
        : item.referenceTags;

    return {
      ...item,
      lane,
      ...(tags && tags.length > 0 ? { referenceTags: tags } : {}),
    };
  });

  const packedItems = tidyCanvasItemsIntoLanes(laneUpdated, { assignMissingLanes: true });
  const itemById = new Map(packedItems.map((it) => [it.id, it]));

  const existingPairs = new Set(
    drawings
      .filter((d) => d.fromItemId && d.toItemId)
      .map((d) => `${d.fromItemId}->${d.toItemId}`)
  );

  const nextDrawings = [...drawings];
  let addedConnectors = 0;

  for (const conn of plan.connectors || []) {
    if (!conn.fromItemId || !conn.toItemId || conn.fromItemId === conn.toItemId) continue;
    const fromItem = itemById.get(conn.fromItemId);
    const toItem = itemById.get(conn.toItemId);
    if (!fromItem || !toItem) continue;
    const pairKey = `${fromItem.id}->${toItem.id}`;
    if (existingPairs.has(pairKey)) continue;
    existingPairs.add(pairKey);

    const ports = chooseOptimalConnectorPorts(fromItem, toItem);
    const p1 = getCardPortPosition(fromItem, ports.fromPort);
    const p2 = getCardPortPosition(toItem, ports.toPort);

    nextDrawings.push({
      id: `conn-ai-${Date.now().toString(36)}-${addedConnectors}`,
      tool: 'arrow',
      color: '#2BB3C0',
      strokeWidth: 2,
      points: [p1, p2],
      fromItemId: fromItem.id,
      toItemId: toItem.id,
      fromPort: 'auto',
      toPort: 'auto',
      arrowLabel: conn.label ? String(conn.label).trim().slice(0, 32) : '',
      lineStyle: 'curved',
    });
    addedConnectors++;
  }

  return { items: packedItems, drawings: nextDrawings, addedConnectors };
}

/**
 * Finds the next non-overlapping (x, y) spot inside a lane column so newly added
 * memos, checklists, or pinned ShotDeck plates never land on top of existing cards.
 */
export function findNextFreeLaneSpot(
  items: CanvasBoardItem[],
  preferredLane?: Exclude<StoryboardBeatLane, 'unsorted'>
): { x: number; y: number; lane: Exclude<StoryboardBeatLane, 'unsorted'> } {
  const laneOrder = STORYBOARD_LANES.map((l) => l.id);

  const columnBottomForLane = (laneId: Exclude<StoryboardBeatLane, 'unsorted'>): number => {
    const laneDef = STORYBOARD_LANES.find((l) => l.id === laneId)!;
    const colMinX = laneDef.x - 20;
    const colMaxX = laneDef.x + LANE_COLUMN_WIDTH + 20;
    let maxBottom = LANE_CONTENT_Y;
    for (const item of items) {
      const inSameLane = item.lane === laneId;
      const itemCenterX = item.x + item.width / 2;
      const visuallyInColumn = itemCenterX >= colMinX && itemCenterX <= colMaxX;
      if (inSameLane || visuallyInColumn) {
        maxBottom = Math.max(maxBottom, item.y + getCardVisualHeight(item) + LANE_CARD_GAP_Y);
      }
    }
    return Math.round(maxBottom);
  };

  let chosenLane: Exclude<StoryboardBeatLane, 'unsorted'> = preferredLane ?? laneOrder[0];
  if (!preferredLane) {
    let bestY = Number.POSITIVE_INFINITY;
    for (const candidate of laneOrder) {
      const yBottom = columnBottomForLane(candidate);
      if (yBottom < bestY) {
        bestY = yBottom;
        chosenLane = candidate;
      }
    }
  }

  const chosenDef = STORYBOARD_LANES.find((l) => l.id === chosenLane) ?? STORYBOARD_LANES[0];
  return {
    x: chosenDef.x + 10,
    y: columnBottomForLane(chosenLane),
    lane: chosenLane,
  };
}

export const MIN_CANVAS_ZOOM = 0.2;
export const MAX_CANVAS_ZOOM = 2.5;

export function clampCanvasZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, Math.round(zoom * 1000) / 1000));
}

/**
 * Computes the next zoom and pan so zooming via wheel or buttons stays
 * anchored cleanly around a screen-space cursor or viewport center point.
 */
export function computeZoomAtCursor(
  currentZoom: number,
  currentPan: CanvasPoint,
  targetZoom: number,
  anchorScreenX: number,
  anchorScreenY: number
): { zoom: number; pan: CanvasPoint } {
  const safeCurrent = clampCanvasZoom(currentZoom);
  const nextZoom = clampCanvasZoom(targetZoom);
  const worldX = (anchorScreenX - currentPan.x) / safeCurrent;
  const worldY = (anchorScreenY - currentPan.y) / safeCurrent;

  return {
    zoom: nextZoom,
    pan: {
      x: Math.round(anchorScreenX - worldX * nextZoom),
      y: Math.round(anchorScreenY - worldY * nextZoom),
    },
  };
}

export interface AdaptiveGridMetrics {
  minorWorldStep: number;
  majorWorldStep: number;
  minorScreenPx: number;
  majorScreenPx: number;
  minorOpacity: number;
  majorOpacity: number;
}

/**
 * Scales adaptive minor & major world grid lines so zooming way out reveals
 * a broad macro architectural grid and zooming in expands crisp fine cells.
 */
export function computeGridMetricsForZoom(zoom: number): AdaptiveGridMetrics {
  const z = clampCanvasZoom(zoom);
  const minorWorldStep = z < 0.35 ? 128 : z < 0.65 ? 64 : 32;
  const majorWorldStep = minorWorldStep * 4;
  return {
    minorWorldStep,
    majorWorldStep,
    minorScreenPx: minorWorldStep * z,
    majorScreenPx: majorWorldStep * z,
    minorOpacity: z < 0.3 ? 0.14 : 0.26,
    majorOpacity: z < 0.35 ? 0.42 : 0.5,
  };
}

/**
 * Computes zoom & pan to frame all cards comfortably inside the viewport.
 */
export function computeFitViewTransform(
  items: CanvasBoardItem[],
  viewportWidth: number,
  viewportHeight: number,
  paddingPx = 56
): { zoom: number; pan: CanvasPoint } {
  const w = Math.max(320, viewportWidth);
  const h = Math.max(240, viewportHeight);
  if (items.length === 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    const itemH = getCardVisualHeight(item);
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + itemH);
  }

  const contentW = Math.max(120, maxX - minX);
  const contentH = Math.max(120, maxY - minY);
  const availW = Math.max(120, w - paddingPx * 2);
  const availH = Math.max(120, h - paddingPx * 2);
  const fitZoom = Math.max(
    MIN_CANVAS_ZOOM,
    Math.min(1.15, Math.min(availW / contentW, availH / contentH))
  );
  const roundedZoom = Math.round(fitZoom * 100) / 100;
  const centerWorldX = (minX + maxX) / 2;
  const centerWorldY = (minY + maxY) / 2;

  return {
    zoom: roundedZoom,
    pan: {
      x: Math.round(w / 2 - centerWorldX * roundedZoom),
      y: Math.round(h / 2 - centerWorldY * roundedZoom),
    },
  };
}

/**
 * Arranges canvas cards cleanly into a balanced spatial grid (no column boxes)
 * ordered by cue second then canvas position.
 */
export function arrangeCanvasItemsInGrid(
  items: CanvasBoardItem[],
  cols = 3
): CanvasBoardItem[] {
  if (items.length === 0) return items;
  const sorted = [...items].sort((a, b) => {
    const secA = typeof a.linkedSecond === 'number' ? a.linkedSecond : 9999;
    const secB = typeof b.linkedSecond === 'number' ? b.linkedSecond : 9999;
    if (secA !== secB) return secA - secB;
    return a.y - b.y || a.x - b.x;
  });

  const colCount = Math.max(1, Math.min(cols, sorted.length));
  const startX = 48;
  const startY = 48;
  const gapX = 88;
  const gapY = 42;

  // Compute max card width per column so custom resized cards never overlap or get shrunk
  const colWidths = new Array<number>(colCount).fill(232);
  sorted.forEach((item, idx) => {
    const col = idx % colCount;
    const w = Math.max(MIN_CARD_WIDTH, Math.min(MAX_CARD_WIDTH, item.width || 232));
    colWidths[col] = Math.max(colWidths[col], w);
  });

  const colX = new Array<number>(colCount).fill(startX);
  for (let c = 1; c < colCount; c++) {
    colX[c] = colX[c - 1] + colWidths[c - 1] + gapX;
  }

  const colY = new Array<number>(colCount).fill(startY);
  const placed = new Map<string, CanvasBoardItem>();

  sorted.forEach((item, idx) => {
    const col = idx % colCount;
    const width = Math.max(MIN_CARD_WIDTH, Math.min(MAX_CARD_WIDTH, item.width || 232));
    const nextItem: CanvasBoardItem = {
      ...item,
      x: colX[col],
      y: colY[col],
      width,
    };
    placed.set(item.id, nextItem);
    colY[col] += getCardVisualHeight(nextItem) + gapY;
  });

  return items.map((item) => placed.get(item.id) ?? item);
}

/**
 * Finds the nearest non-overlapping spot on the open grid around an optional
 * viewport center point so newly added cards never stack on top of existing cards.
 */
export function findNextFreeGridSpot(
  items: CanvasBoardItem[],
  anchorWorld?: CanvasPoint,
  cardWidth = 232,
  cardHeight = 180
): CanvasPoint {
  const baseX = anchorWorld ? Math.round((anchorWorld.x - cardWidth / 2) / 32) * 32 : 48;
  const baseY = anchorWorld ? Math.round((anchorWorld.y - cardHeight / 2) / 32) * 32 : 64;

  const overlapsAny = (x: number, y: number): boolean => {
    const pad = 20;
    return items.some((it) => {
      const h = getCardVisualHeight(it);
      return !(
        x + cardWidth + pad <= it.x ||
        x >= it.x + it.width + pad ||
        y + cardHeight + pad <= it.y ||
        y >= it.y + h + pad
      );
    });
  };

  if (!overlapsAny(baseX, baseY)) {
    return { x: baseX, y: baseY };
  }

  const stepX = cardWidth + 32;
  const stepY = cardHeight + 32;
  for (let ring = 1; ring <= 12; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        const cx = baseX + dx * stepX;
        const cy = Math.max(24, baseY + dy * stepY);
        if (!overlapsAny(cx, cy)) {
          return { x: cx, y: cy };
        }
      }
    }
  }

  return { x: baseX + 40, y: baseY + 40 };
}

/**
 * Clamps a floating context menu inside the visible canvas viewport so it
 * never overflows off the right or bottom edges.
 */
export function clampContextMenuPosition(
  localX: number,
  localY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 12
): CanvasPoint {
  const maxX = Math.max(padding, viewportWidth - menuWidth - padding);
  const maxY = Math.max(padding, viewportHeight - menuHeight - padding);
  return {
    x: Math.round(Math.max(padding, Math.min(maxX, localX))),
    y: Math.round(Math.max(padding, Math.min(maxY, localY))),
  };
}

/**
 * Creates a cleanly offset duplicate of a canvas card above all existing layers.
 */
export function createDuplicatedCard(
  source: CanvasBoardItem,
  existingItems: CanvasBoardItem[]
): CanvasBoardItem {
  const maxZ = existingItems.reduce((m, it) => Math.max(m, it.zIndex || 1), 1);
  const nowToken = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const copySuffix = source.title.endsWith('(Copy)') ? '' : ' (Copy)';
  return {
    ...source,
    id: `citem-${nowToken}`,
    x: Math.round(source.x + 28),
    y: Math.round(source.y + 28),
    title: `${source.title}${copySuffix}`.slice(0, 80),
    zIndex: maxZ + 1,
    ...(source.paletteHexes ? { paletteHexes: [...source.paletteHexes] } : {}),
    ...(source.referenceTags ? { referenceTags: [...source.referenceTags] } : {}),
    ...(source.checklistItems
      ? {
          checklistItems: source.checklistItems.map((t, idx) => ({
            ...t,
            id: `chk-${nowToken}-${idx}`,
          })),
        }
      : {}),
  };
}

/**
 * iPhone / touch-screen gesture timings for the storyboard canvas:
 * - Immediate touch + move: pan the storyboard freely in any direction.
 * - Hold >= 1000ms: activate selection & drag (card drag or marquee select).
 * - Hold >= 3000ms without moving: open contextual options / board tools menu.
 */
export const TOUCH_SELECT_HOLD_MS = 1000;
export const TOUCH_MENU_HOLD_MS = 3000;
export const TOUCH_MOVE_CANCEL_PX = 10;
export const TOUCH_DRAG_START_PX = 7;

export type TouchHoldStage = 'pending' | 'select-ready' | 'menu-ready';

export function resolveTouchHoldStage(elapsedMs: number): TouchHoldStage {
  if (!Number.isFinite(elapsedMs) || elapsedMs < TOUCH_SELECT_HOLD_MS) {
    return 'pending';
  }
  if (elapsedMs >= TOUCH_MENU_HOLD_MS) {
    return 'menu-ready';
  }
  return 'select-ready';
}

export function computeTouchHoldProgress(elapsedMs: number): {
  stage: TouchHoldStage;
  selectProgress: number;
  menuProgress: number;
} {
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const stage = resolveTouchHoldStage(safeElapsed);
  const selectProgress = Math.min(1, safeElapsed / TOUCH_SELECT_HOLD_MS);
  const menuProgress =
    safeElapsed <= TOUCH_SELECT_HOLD_MS
      ? 0
      : Math.min(
          1,
          (safeElapsed - TOUCH_SELECT_HOLD_MS) / (TOUCH_MENU_HOLD_MS - TOUCH_SELECT_HOLD_MS)
        );
  return { stage, selectProgress, menuProgress };
}

export function shouldCancelTouchHoldForMove(
  dx: number,
  dy: number,
  thresholdPx = TOUCH_MOVE_CANCEL_PX
): boolean {
  return Math.hypot(dx, dy) > thresholdPx;
}

export interface PinchTransformInput {
  startZoom: number;
  startPan: CanvasPoint;
  startDist: number;
  currentDist: number;
  startMidLocal: CanvasPoint;
  currentMidLocal: CanvasPoint;
}

/**
 * Computes two-finger pinch zoom + pan while keeping the world coordinate
 * underneath the starting finger midpoint locked to the moving midpoint.
 */
export function computePinchZoomPan(input: PinchTransformInput): {
  zoom: number;
  pan: CanvasPoint;
} {
  const safeStartZoom = clampCanvasZoom(input.startZoom);
  const ratio =
    input.startDist > 4 && Number.isFinite(input.currentDist) && input.currentDist > 0
      ? input.currentDist / input.startDist
      : 1;
  const nextZoom = clampCanvasZoom(safeStartZoom * ratio);
  const worldMidX = (input.startMidLocal.x - input.startPan.x) / safeStartZoom;
  const worldMidY = (input.startMidLocal.y - input.startPan.y) / safeStartZoom;

  return {
    zoom: nextZoom,
    pan: {
      x: Math.round(input.currentMidLocal.x - worldMidX * nextZoom),
      y: Math.round(input.currentMidLocal.y - worldMidY * nextZoom),
    },
  };
}

