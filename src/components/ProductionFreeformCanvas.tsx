import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  CheckSquare,
  Clapperboard,
  Clock,
  Copy,
  Eye,
  Film,
  FolderKanban,
  Hand,
  Highlighter,
  ImagePlus,
  LayoutGrid,
  Maximize2,
  Moon,
  MousePointer2,
  PenTool,
  Pin,
  Plus,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  Tag,
  Trash2,
  Type as TypeIcon,
  Undo2,
  ZoomIn,
} from 'lucide-react';
import type {
  CanvasBoardItem,
  CanvasDrawTool,
  CanvasPoint,
  CanvasStroke,
  ConnectorLineStyle,
  ConnectorPort,
  StoryboardBeatLane,
} from '../types/script';
import {
  formatSecondsCompact,
  resolveStoryboardGearDefaults,
  simplifyStrokePoints,
} from '../utils/storyboardUtils';
import type { CreatorGearFormat } from '../types/creatorPersonalization';
import { compressImageFileToDataUrl } from '../utils/storyboardExport';
import { ObsidianSelect } from './ObsidianSelect';
import {
  STORYBOARD_LANES,
  TOUCH_DRAG_START_PX,
  TOUCH_MENU_HOLD_MS,
  TOUCH_MOVE_CANCEL_PX,
  TOUCH_SELECT_HOLD_MS,
  alignCanvasItems,
  arrangeCanvasItemsInGrid,
  buildConnectorSvgPath,
  clampCardSize,
  clampContextMenuPosition,
  computeFitViewTransform,
  computeGridMetricsForZoom,
  computePinchZoomPan,
  computeSmartDragPosition,
  computeTouchHoldProgress,
  computeZoomAtCursor,
  createDuplicatedCard,
  distributeCanvasItems,
  findMarqueeSelectedIds,
  findNextFreeGridSpot,
  getCardPortPosition,
  getCardVisualHeight,
  resolveConnectorEndpoints,
  shouldCancelTouchHoldForMove,
  type CanvasAlignmentAction,
} from '../utils/storyboardCanvasUtils';
import {
  STORYBOARD_DOCK_GROUPS,
  type StoryboardDockGroupId,
} from '../utils/studioDockUtils';
import { StudioBottomDock, type StudioDockItem } from './StudioBottomDock';
import {
  StoryboardAddDockPanel,
  StoryboardBeatsDockPanel,
  StoryboardDrawDockPanel,
  StoryboardLayoutDockPanel,
} from './StoryboardDockPanels';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type StoryboardBoardTheme = 'dark' | 'white';

interface ProductionFreeformCanvasProps {
  boardId?: string;
  items: CanvasBoardItem[];
  drawings: CanvasStroke[];
  currentSecond: number;
  selectedCardId: string | null;
  focusMode: boolean;
  inspectorOpen: boolean;
  isOrganizingAi: boolean;
  aiOrganizeSummary?: string | null;
  boardTheme?: StoryboardBoardTheme;
  framesCount?: number;
  onToggleBoardTheme?: () => void;
  onSelectCard: (cardId: string | null) => void;
  onToggleFocusMode: () => void;
  onToggleInspector: () => void;
  onOpenInspectorWithTab?: (tab: 'specs' | 'references') => void;
  onPromoteCardToTimelineCue?: (card: CanvasBoardItem) => void;
  onLoadScriptBeats?: () => void;
  onAiAutoOrganize: () => void;
  onJumpToSecond: (second: number) => void;
  onChangeCanvas: (nextItems: CanvasBoardItem[], nextDrawings: CanvasStroke[]) => void;
  activeDockGroup?: StoryboardDockGroupId | null;
  onSelectDockGroup?: (id: StoryboardDockGroupId) => void;
  onCollapseDock?: () => void;
  boardsCount?: number;
  timelineCuesCount?: number;
  boardsDockPanel?: React.ReactNode;
  cardDockPanel?: React.ReactNode;
  refsDockPanel?: React.ReactNode;
  timelineDockPanel?: React.ReactNode;
  viewDockPanel?: React.ReactNode;
  gearFormat?: Partial<CreatorGearFormat>;
}

type CanvasMode = 'select' | 'pan' | CanvasDrawTool;

const DARK_SWATCHES = ['#38bdf8', '#2BB3C0', '#34D399', '#7dd3fc', '#F87171', '#E2EBEE'];
const WHITE_SWATCHES = ['#38bdf8', '#0E7490', '#059669', '#38bdf8', '#DC2626', '#0F172A'];
const PORTS: Array<Exclude<ConnectorPort, 'auto'>> = ['top', 'right', 'bottom', 'left'];

export const ProductionFreeformCanvas: React.FC<ProductionFreeformCanvasProps> = ({
  boardId,
  items,
  drawings,
  currentSecond,
  selectedCardId,
  focusMode,
  inspectorOpen,
  isOrganizingAi,
  aiOrganizeSummary,
  boardTheme = 'dark',
  framesCount = 0,
  onToggleBoardTheme,
  onSelectCard,
  onToggleInspector,
  onOpenInspectorWithTab,
  onPromoteCardToTimelineCue,
  onLoadScriptBeats,
  onAiAutoOrganize,
  onJumpToSecond,
  onChangeCanvas,
  activeDockGroup = null,
  onSelectDockGroup,
  onCollapseDock,
  gearFormat,
  boardsCount = 0,
  timelineCuesCount = 0,
  boardsDockPanel,
  cardDockPanel,
  refsDockPanel,
  timelineDockPanel,
  viewDockPanel,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const boardRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadWorldSpotRef = useRef<CanvasPoint | null>(null);
  const [isTallDockTray, setIsTallDockTray] = useState(false);

  const isWhite = boardTheme === 'white';
  const activeSwatches = isWhite ? WHITE_SWATCHES : DARK_SWATCHES;

  const [mode, setMode] = useState<CanvasMode>('select');
  const [strokeColor, setStrokeColor] = useState('#2BB3C0');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [zoom, setZoom] = useState(0.95);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 620 });
  const [hasMeasuredViewport, setHasMeasuredViewport] = useState(false);
  const lastAutoFitBoardKeyRef = useRef<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showBeatFilters, setShowBeatFilters] = useState(true);
  const [beatFilter, setBeatFilter] = useState<'all' | StoryboardBeatLane>('all');
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    localX: number;
    localY: number;
    worldPt: CanvasPoint;
    targetCardId: string | null;
  } | null>(null);

  // Keep latest zoom/pan in refs for smooth passive-false wheel zoom
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    let resizeRafId = 0;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nextW = Math.round(rect.width);
        const nextH = Math.round(rect.height);
        setViewportSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
        setHasMeasuredViewport(true);
      }
    };
    updateSize();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (resizeRafId) cancelAnimationFrame(resizeRafId);
            resizeRafId = requestAnimationFrame(() => {
              resizeRafId = 0;
              updateSize();
            });
          })
        : null;
    ro?.observe(el);

    const onWheel = (e: WheelEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest('[data-onboarding-scroll="true"], [data-testid="onboarding-experience"]') ||
        (typeof document !== 'undefined' &&
          Boolean(document.querySelector('[data-testid="onboarding-experience"]')))
      ) {
        return;
      }
      e.preventDefault();
      setContextMenu(null);
      const rect = el.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0016);
      const nextTarget = zoomRef.current * factor;
      const res = computeZoomAtCursor(
        zoomRef.current,
        panRef.current,
        nextTarget,
        anchorX,
        anchorY
      );
      setZoom(res.zoom);
      setPan(res.pan);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('orientationchange', updateSize);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      ro?.disconnect();
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('orientationchange', updateSize);
    };
  }, []);

  // Auto-center camera on board mount or board switch once real canvas dimensions are known
  useEffect(() => {
    if (!hasMeasuredViewport) return;
    const key = boardId ?? '__default__';
    if (lastAutoFitBoardKeyRef.current === key) return;
    lastAutoFitBoardKeyRef.current = key;

    if (items.length === 0) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }

    const fit = computeFitViewTransform(items, viewportSize.width, viewportSize.height, 68);
    const cappedZoom = Math.min(1, fit.zoom);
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
    const centerWorldX = (minX + maxX) / 2;
    const centerWorldY = (minY + maxY) / 2;
    setZoom(cappedZoom);
    setPan({
      x: Math.round(viewportSize.width / 2 - centerWorldX * cappedZoom),
      y: Math.round(viewportSize.height / 2 - centerWorldY * cappedZoom),
    });
  }, [boardId, hasMeasuredViewport, items, viewportSize.width, viewportSize.height]);

  // Auto-collapse beat filter bar in short rotated phone landscape Focus Mode so board fills screen
  useEffect(() => {
    if (!focusMode) return;
    const syncCompactLandscape = () => {
      if (window.innerHeight <= 480) {
        setShowBeatFilters(false);
      }
    };
    syncCompactLandscape();
    window.addEventListener('resize', syncCompactLandscape);
    return () => window.removeEventListener('resize', syncCompactLandscape);
  }, [focusMode]);

  const keyboardHandlersRef = useRef({
    onUndo: () => {},
    onRedo: () => {},
    onDuplicateSelected: () => {},
    onDeleteSelected: () => {},
    onFitAll: () => {},
  });

  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setPendingCalloutPos(null);
        setConnectingDraft(null);
        setSelectedConnectorId(null);
        return;
      }
      if (isEditable(e.target)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          keyboardHandlersRef.current.onRedo();
        } else {
          keyboardHandlersRef.current.onUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        keyboardHandlersRef.current.onDuplicateSelected();
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'v') {
          setMode('select');
        } else if (lower === 'h') {
          setMode('pan');
        } else if (lower === 'a') {
          setMode('arrow');
        } else if (lower === 'p') {
          setMode('pen');
        } else if (e.key === '0') {
          keyboardHandlersRef.current.onFitAll();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          keyboardHandlersRef.current.onDeleteSelected();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Undo / redo history stack
  const [undoStack, setUndoStack] = useState<
    Array<{ items: CanvasBoardItem[]; drawings: CanvasStroke[] }>
  >([]);
  const [redoStack, setRedoStack] = useState<
    Array<{ items: CanvasBoardItem[]; drawings: CanvasStroke[] }>
  >([]);

  // Active gesture state
  const [draftStroke, setDraftStroke] = useState<CanvasStroke | null>(null);
  const [draggingCard, setDraggingCard] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origPositions: Map<string, { x: number; y: number }>;
    hasCommittedSnapshot: boolean;
  } | null>(null);
  const [resizingCard, setResizingCard] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origWidth: number;
    origHeight: number;
    hasCommittedSnapshot: boolean;
  } | null>(null);
  const [smartGuides, setSmartGuides] = useState<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  });
  const [panningStart, setPanningStart] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [connectingDraft, setConnectingDraft] = useState<{
    fromItemId: string;
    fromPort: Exclude<ConnectorPort, 'auto'>;
    startPt: CanvasPoint;
    cursorPt: CanvasPoint;
    hoverTargetId: string | null;
    hoverTargetPort: Exclude<ConnectorPort, 'auto'> | null;
  } | null>(null);
  const [pendingCalloutPos, setPendingCalloutPos] = useState<CanvasPoint | null>(null);
  const [calloutDraftText, setCalloutDraftText] = useState('');

  // Touch gesture state (iPhone / iPad):
  // - Single-finger touch + move immediately pans the storyboard in any direction
  // - Hold >= 1s selects card (or activates box-select) & enables dragging
  // - Hold >= 3s opens contextual options / tools menu
  // - Two-finger pinch zooms smoothly around midpoint
  const activeTouchPointersRef = useRef<Map<number, { clientX: number; clientY: number }>>(
    new Map()
  );
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startPan: CanvasPoint;
    startMidLocal: CanvasPoint;
  } | null>(null);
  const touchHoldSelectTimerRef = useRef<number | null>(null);
  const touchHoldMenuTimerRef = useRef<number | null>(null);
  const touchHoldTickTimerRef = useRef<number | null>(null);
  const touchGestureRef = useRef<{
    pointerId: number;
    targetCardId: string | null;
    startClientX: number;
    startClientY: number;
    localX: number;
    localY: number;
    origPanX: number;
    origPanY: number;
    startedAt: number;
    stage: 'pending' | 'panning' | 'select-ready' | 'dragging-card' | 'marquee' | 'menu-open';
    editableTarget: HTMLInputElement | HTMLTextAreaElement | null;
    cardWasSelectedAtStart: boolean;
  } | null>(null);
  const [touchHoldVisual, setTouchHoldVisual] = useState<{
    localX: number;
    localY: number;
    targetCardId: string | null;
    elapsedMs: number;
    stage: 'pending' | 'select-ready';
  } | null>(null);

  const effectiveSelectedIds = useMemo(() => {
    if (selectedItemIds.length > 0) return selectedItemIds;
    return selectedCardId ? [selectedCardId] : [];
  }, [selectedItemIds, selectedCardId]);

  const itemsById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);

  const latestTouchCtxRef = useRef({
    items,
    itemsById,
    effectiveSelectedIds,
    onSelectCard,
  });
  latestTouchCtxRef.current = {
    items,
    itemsById,
    effectiveSelectedIds,
    onSelectCard,
  };

  const clearTouchHoldTimers = () => {
    if (touchHoldSelectTimerRef.current !== null) {
      window.clearTimeout(touchHoldSelectTimerRef.current);
      touchHoldSelectTimerRef.current = null;
    }
    if (touchHoldMenuTimerRef.current !== null) {
      window.clearTimeout(touchHoldMenuTimerRef.current);
      touchHoldMenuTimerRef.current = null;
    }
    if (touchHoldTickTimerRef.current !== null) {
      window.clearInterval(touchHoldTickTimerRef.current);
      touchHoldTickTimerRef.current = null;
    }
    setTouchHoldVisual(null);
  };

  useEffect(() => {
    return () => {
      clearTouchHoldTimers();
    };
  }, []);

  const selectedConnector = useMemo(
    () => drawings.find((d) => d.id === selectedConnectorId && d.tool === 'arrow') ?? null,
    [drawings, selectedConnectorId]
  );

  const commitChange = (nextItems: CanvasBoardItem[], nextDrawings: CanvasStroke[]) => {
    setUndoStack((prev) => [...prev.slice(-19), { items, drawings }]);
    setRedoStack([]);
    onChangeCanvas(nextItems, nextDrawings);
  };

  const handleUndo = () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, { items, drawings }]);
    onChangeCanvas(prev.items, prev.drawings);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, { items, drawings }]);
    onChangeCanvas(next.items, next.drawings);
  };

  const toWorldCoords = (clientX: number, clientY: number): CanvasPoint => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 80, y: 80 };
    const x = (clientX - rect.left - pan.x) / zoom;
    const y = (clientY - rect.top - pan.y) / zoom;
    return { x: Math.round(x), y: Math.round(y) };
  };

  const getViewportCenterWorld = (): CanvasPoint => ({
    x: Math.round((viewportSize.width / 2 - pan.x) / zoom),
    y: Math.round((viewportSize.height / 2 - pan.y) / zoom),
  });

  const handleAddCard = (
    kind: 'memo' | 'cue-card' | 'checklist',
    customWorldSpot?: CanvasPoint
  ) => {
    const cardW = 268;
    const cardH = kind === 'checklist' ? 220 : 210;
    const spot = findNextFreeGridSpot(
      items,
      customWorldSpot ?? getViewportCenterWorld(),
      cardW,
      cardH
    );
    const activeBeatLane: StoryboardBeatLane | undefined =
      showBeatFilters && beatFilter !== 'all' ? beatFilter : undefined;

    const newItem: CanvasBoardItem = {
      id: `citem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind,
      x: spot.x,
      y: spot.y,
      width: cardW,
      height: cardH,
      title:
        kind === 'cue-card'
          ? `Shot Cue @ ${formatSecondsCompact(currentSecond)}`
          : kind === 'checklist'
            ? '3-Min Shoot Prep'
            : 'Director Memo',
      body:
        kind === 'cue-card'
          ? 'Action, lens move, or visual interrupt note...'
          : kind === 'checklist'
            ? 'Prep notes before rolling...'
            : 'Write lighting tweaks, story sparks, or audio cues...',
      accentColor:
        kind === 'cue-card' ? '#2BB3C0' : kind === 'checklist' ? '#34D399' : '#38bdf8',
      linkedSecond: Math.round(currentSecond * 10) / 10,
      zIndex: items.reduce((m, it) => Math.max(m, it.zIndex || 1), 1) + 1,
      ...(activeBeatLane ? { lane: activeBeatLane } : {}),
      ...(kind === 'cue-card'
        ? (() => {
            const lensLabel = resolveStoryboardGearDefaults(gearFormat).defaultLensLabel;
            return {
              shotSize: 'CU' as const,
              ...(lensLabel ? { lensMm: lensLabel } : {}),
            };
          })()
        : {}),
      ...(kind === 'checklist'
        ? {
            checklistItems: [
              { id: `chk-${Date.now()}-1`, text: 'Verify 0–3s visual hook & on-screen headline', done: false },
              { id: `chk-${Date.now()}-2`, text: 'Check audio clarity & closing CTA beat', done: false },
            ],
          }
        : {}),
    };
    commitChange([...items, newItem], drawings);
    setSelectedItemIds([newItem.id]);
    onSelectCard(newItem.id);
    setMode('select');
  };

  const handleDuplicateCard = (card: CanvasBoardItem) => {
    const dup = createDuplicatedCard(card, items);
    commitChange([...items, dup], drawings);
    setSelectedItemIds([dup.id]);
    onSelectCard(dup.id);
  };

  const handleImageFile = async (file: File, customWorldSpot?: CanvasPoint) => {
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please choose an image file (PNG, JPG, WebP).');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxEdgePx: 540,
        quality: 0.72,
      });
      const spot = findNextFreeGridSpot(
        items,
        customWorldSpot ?? getViewportCenterWorld(),
        256,
        240
      );
      const newItem: CanvasBoardItem = {
        id: `cimg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'image',
        x: spot.x,
        y: spot.y,
        width: 256,
        height: 240,
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 48) || 'Reference Frame',
        body: 'Visual moodboard reference',
        accentColor: '#2BB3C0',
        imageDataUrl: compressed,
        linkedSecond: Math.round(currentSecond * 10) / 10,
        zIndex: items.reduce((m, it) => Math.max(m, it.zIndex || 1), 1) + 1,
      };
      commitChange([...items, newItem], drawings);
      setSelectedItemIds([newItem.id]);
      onSelectCard(newItem.id);
      setMode('select');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not process image.');
    }
  };

  const handleTidyGrid = () => {
    const tidied = arrangeCanvasItemsInGrid(items, 3);
    commitChange(tidied, drawings);
  };

  const handleZoomStep = (nextZoom: number) => {
    const res = computeZoomAtCursor(
      zoom,
      pan,
      nextZoom,
      viewportSize.width / 2,
      viewportSize.height / 2
    );
    setZoom(res.zoom);
    setPan(res.pan);
  };

  const handleFitView = () => {
    const fit = computeFitViewTransform(items, viewportSize.width, viewportSize.height, 68);
    setZoom(Math.min(1, fit.zoom));
    if (items.length === 0) {
      setPan({ x: 0, y: 0 });
      return;
    }
    const cappedZoom = Math.min(1, fit.zoom);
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
    setPan({
      x: Math.round(viewportSize.width / 2 - ((minX + maxX) / 2) * cappedZoom),
      y: Math.round(viewportSize.height / 2 - ((minY + maxY) / 2) * cappedZoom),
    });
  };

  keyboardHandlersRef.current = {
    onUndo: handleUndo,
    onRedo: handleRedo,
    onDuplicateSelected: () => {
      if (effectiveSelectedIds.length !== 1) return;
      const target = itemsById.get(effectiveSelectedIds[0]);
      if (target) handleDuplicateCard(target);
    },
    onDeleteSelected: () => {
      if (selectedConnectorId) {
        commitChange(
          items,
          drawings.filter((d) => d.id !== selectedConnectorId)
        );
        setSelectedConnectorId(null);
        return;
      }
      if (effectiveSelectedIds.length > 0) {
        const removeSet = new Set(effectiveSelectedIds);
        const nextItems = items.filter((it) => !removeSet.has(it.id));
        const nextDrawings = drawings.filter(
          (d) =>
            !(d.fromItemId && removeSet.has(d.fromItemId)) &&
            !(d.toItemId && removeSet.has(d.toItemId))
        );
        commitChange(nextItems, nextDrawings);
        setSelectedItemIds([]);
        if (selectedCardId && removeSet.has(selectedCardId)) {
          onSelectCard(null);
        }
      }
    },
    onFitAll: handleFitView,
  };

  const handleApplyAlignment = (action: CanvasAlignmentAction) => {
    const next = alignCanvasItems(items, effectiveSelectedIds, action);
    commitChange(next, drawings);
  };

  const handleDistribute = (axis: 'horizontal' | 'vertical') => {
    const next = distributeCanvasItems(items, effectiveSelectedIds, axis);
    commitChange(next, drawings);
  };

  const detectNearestPortOnOtherCard = (
    worldPt: CanvasPoint,
    excludeCardId: string
  ): { cardId: string; port: Exclude<ConnectorPort, 'auto'> } | null => {
    for (let i = items.length - 1; i >= 0; i--) {
      const card = items[i];
      if (card.id === excludeCardId) continue;
      const cardH = getCardVisualHeight(card);
      const pad = 18;
      if (
        worldPt.x >= card.x - pad &&
        worldPt.x <= card.x + card.width + pad &&
        worldPt.y >= card.y - pad &&
        worldPt.y <= card.y + cardH + pad
      ) {
        let bestPort: Exclude<ConnectorPort, 'auto'> = 'left';
        let bestDist = Infinity;
        for (const p of PORTS) {
          const pos = getCardPortPosition(card, p);
          const d = Math.hypot(worldPt.x - pos.x, worldPt.y - pos.y);
          if (d < bestDist) {
            bestDist = d;
            bestPort = p;
          }
        }
        return { cardId: card.id, port: bestPort };
      }
    }
    return null;
  };

  const startTouchGesture = (
    e: React.PointerEvent<HTMLElement>,
    targetCardId: string | null,
    editableTarget: HTMLInputElement | HTMLTextAreaElement | null = null
  ) => {
    activeTouchPointersRef.current.set(e.pointerId, {
      clientX: e.clientX,
      clientY: e.clientY,
    });

    const boardEl = boardRef.current;
    try {
      boardEl?.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without active native pointer capture
    }

    // Two-finger pinch-to-zoom & two-finger pan
    if (activeTouchPointersRef.current.size === 2) {
      clearTouchHoldTimers();
      touchGestureRef.current = null;
      setDraggingCard(null);
      setMarqueeBox(null);
      setPanningStart(null);
      setSmartGuides({ x: null, y: null });

      const pts = Array.from(activeTouchPointersRef.current.values());
      const rect = boardEl?.getBoundingClientRect();
      const startDist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
      const midClientX = (pts[0].clientX + pts[1].clientX) / 2;
      const midClientY = (pts[0].clientY + pts[1].clientY) / 2;
      pinchStateRef.current = {
        startDist,
        startZoom: zoomRef.current,
        startPan: { ...panRef.current },
        startMidLocal: {
          x: rect ? midClientX - rect.left : midClientX,
          y: rect ? midClientY - rect.top : midClientY,
        },
      };
      return;
    }

    if (activeTouchPointersRef.current.size > 2) {
      return;
    }

    setContextMenu(null);
    clearTouchHoldTimers();

    const rect = boardEl?.getBoundingClientRect();
    const localX = rect ? e.clientX - rect.left : 24;
    const localY = rect ? e.clientY - rect.top : 24;

    // Explicit Pan mode: single-finger always pans immediately
    if (mode === 'pan') {
      touchGestureRef.current = {
        pointerId: e.pointerId,
        targetCardId: null,
        startClientX: e.clientX,
        startClientY: e.clientY,
        localX,
        localY,
        origPanX: panRef.current.x,
        origPanY: panRef.current.y,
        startedAt: Date.now(),
        stage: 'panning',
        editableTarget: null,
        cardWasSelectedAtStart: false,
      };
      return;
    }

    const startedAt = Date.now();
    const cardWasSelectedAtStart = Boolean(
      targetCardId && latestTouchCtxRef.current.effectiveSelectedIds.includes(targetCardId)
    );

    touchGestureRef.current = {
      pointerId: e.pointerId,
      targetCardId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      localX,
      localY,
      origPanX: panRef.current.x,
      origPanY: panRef.current.y,
      startedAt,
      stage: 'pending',
      editableTarget,
      cardWasSelectedAtStart,
    };

    // Show progress ring only after 220ms of holding still so normal swipes stay completely clean
    touchHoldTickTimerRef.current = window.setInterval(() => {
      const g = touchGestureRef.current;
      if (!g || (g.stage !== 'pending' && g.stage !== 'select-ready')) {
        if (touchHoldTickTimerRef.current !== null) {
          window.clearInterval(touchHoldTickTimerRef.current);
          touchHoldTickTimerRef.current = null;
        }
        return;
      }
      const elapsed = Date.now() - g.startedAt;
      if (elapsed >= 220) {
        setTouchHoldVisual({
          localX: g.localX,
          localY: g.localY,
          targetCardId: g.targetCardId,
          elapsedMs: elapsed,
          stage: g.stage === 'select-ready' ? 'select-ready' : 'pending',
        });
      }
    }, 50);

    // 1-second hold: enter Select & Drag mode
    touchHoldSelectTimerRef.current = window.setTimeout(() => {
      const g = touchGestureRef.current;
      if (!g || g.stage !== 'pending') return;
      g.stage = 'select-ready';

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(15);
        } catch {
          // ignore vibration restrictions
        }
      }

      setSelectedConnectorId(null);
      if (g.targetCardId) {
        const ctx = latestTouchCtxRef.current;
        if (!ctx.effectiveSelectedIds.includes(g.targetCardId)) {
          setSelectedItemIds([g.targetCardId]);
        }
        ctx.onSelectCard(g.targetCardId);
      }

      setTouchHoldVisual({
        localX: g.localX,
        localY: g.localY,
        targetCardId: g.targetCardId,
        elapsedMs: TOUCH_SELECT_HOLD_MS,
        stage: 'select-ready',
      });
    }, TOUCH_SELECT_HOLD_MS);

    // 3-second hold without moving: open contextual Options / Tools menu
    touchHoldMenuTimerRef.current = window.setTimeout(() => {
      const g = touchGestureRef.current;
      if (!g || (g.stage !== 'pending' && g.stage !== 'select-ready')) return;
      g.stage = 'menu-open';
      clearTouchHoldTimers();

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([20, 40, 20]);
        } catch {
          // ignore vibration restrictions
        }
      }

      setSelectedConnectorId(null);
      if (g.targetCardId) {
        setSelectedItemIds([g.targetCardId]);
        latestTouchCtxRef.current.onSelectCard(g.targetCardId);
      }

      const rectNow = boardRef.current?.getBoundingClientRect();
      const worldX = Math.round(
        ((rectNow ? g.startClientX - rectNow.left : g.localX) - panRef.current.x) /
          zoomRef.current
      );
      const worldY = Math.round(
        ((rectNow ? g.startClientY - rectNow.top : g.localY) - panRef.current.y) /
          zoomRef.current
      );

      setContextMenu({
        localX: g.localX,
        localY: g.localY,
        worldPt: { x: worldX, y: worldY },
        targetCardId: g.targetCardId,
      });
    }, TOUCH_MENU_HOLD_MS);
  };

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setContextMenu(null);
    if (e.button === 2) return;

    // On touch screens (iPhone / iPad), default swipe pans the board, 1s hold selects/drags, 3s hold opens tools
    if (e.pointerType === 'touch' && (mode === 'select' || mode === 'pan')) {
      startTouchGesture(e, null, null);
      return;
    }

    if (mode === 'pan' || isSpacePressed || e.button === 1) {
      if (e.button === 1) e.preventDefault();
      setPanningStart({
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    const pt = toWorldCoords(e.clientX, e.clientY);

    if (mode === 'select') {
      setSelectedConnectorId(null);
      if (!e.shiftKey) {
        setSelectedItemIds([]);
        onSelectCard(null);
      }
      setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (mode === 'text') {
      setPendingCalloutPos(pt);
      setCalloutDraftText('');
      return;
    }

    const stroke: CanvasStroke = {
      id: `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      tool: mode,
      color: strokeColor,
      strokeWidth: mode === 'highlighter' ? Math.max(10, strokeWidth * 3) : strokeWidth,
      points: [pt, pt],
    };
    setDraftStroke(stroke);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Handle touch gestures (2-finger pinch, immediate swipe-to-pan, or post-1s hold drag/marquee)
    if (e.pointerType === 'touch') {
      if (activeTouchPointersRef.current.has(e.pointerId)) {
        activeTouchPointersRef.current.set(e.pointerId, {
          clientX: e.clientX,
          clientY: e.clientY,
        });
      }

      if (pinchStateRef.current && activeTouchPointersRef.current.size >= 2) {
        const pts = Array.from(activeTouchPointersRef.current.values());
        const rect = boardRef.current?.getBoundingClientRect();
        const currentDist = Math.hypot(
          pts[1].clientX - pts[0].clientX,
          pts[1].clientY - pts[0].clientY
        );
        const midClientX = (pts[0].clientX + pts[1].clientX) / 2;
        const midClientY = (pts[0].clientY + pts[1].clientY) / 2;
        const nextTransform = computePinchZoomPan({
          startZoom: pinchStateRef.current.startZoom,
          startPan: pinchStateRef.current.startPan,
          startDist: pinchStateRef.current.startDist,
          currentDist,
          startMidLocal: pinchStateRef.current.startMidLocal,
          currentMidLocal: {
            x: rect ? midClientX - rect.left : midClientX,
            y: rect ? midClientY - rect.top : midClientY,
          },
        });
        setZoom(nextTransform.zoom);
        setPan(nextTransform.pan);
        return;
      }

      const g = touchGestureRef.current;
      if (g && g.pointerId === e.pointerId) {
        const dx = e.clientX - g.startClientX;
        const dy = e.clientY - g.startClientY;

        if (g.stage === 'pending') {
          if (shouldCancelTouchHoldForMove(dx, dy, TOUCH_MOVE_CANCEL_PX)) {
            clearTouchHoldTimers();
            g.stage = 'panning';
            setPan({
              x: Math.round(g.origPanX + dx),
              y: Math.round(g.origPanY + dy),
            });
          }
          return;
        }

        if (g.stage === 'panning') {
          setPan({
            x: Math.round(g.origPanX + dx),
            y: Math.round(g.origPanY + dy),
          });
          return;
        }

        if (g.stage === 'menu-open') {
          return;
        }

        if (g.stage === 'select-ready') {
          if (shouldCancelTouchHoldForMove(dx, dy, TOUCH_DRAG_START_PX)) {
            clearTouchHoldTimers();
            if (g.targetCardId) {
              g.stage = 'dragging-card';
              const ctx = latestTouchCtxRef.current;
              const activeGroup = ctx.effectiveSelectedIds.includes(g.targetCardId)
                ? ctx.effectiveSelectedIds
                : [g.targetCardId];
              const origPositions = new Map<string, { x: number; y: number }>();
              for (const id of activeGroup) {
                const target = ctx.itemsById.get(id);
                if (target) origPositions.set(id, { x: target.x, y: target.y });
              }
              const nextDragState = {
                id: g.targetCardId,
                startClientX: g.startClientX,
                startClientY: g.startClientY,
                origPositions,
                hasCommittedSnapshot: true,
              };
              setUndoStack((prev) => [...prev.slice(-19), { items, drawings }]);
              setRedoStack([]);
              setDraggingCard(nextDragState);

              const primaryOrig = origPositions.get(g.targetCardId);
              const primaryItem = ctx.itemsById.get(g.targetCardId);
              if (primaryOrig && primaryItem) {
                const rawX = primaryOrig.x + dx / zoom;
                const rawY = primaryOrig.y + dy / zoom;
                const others = items.filter((it) => !origPositions.has(it.id));
                const snapRes = computeSmartDragPosition(primaryItem, others, rawX, rawY, {
                  snapToGrid,
                  gridSize: 16,
                  threshold: 8,
                });
                const appliedDx = snapRes.x - primaryOrig.x;
                const appliedDy = snapRes.y - primaryOrig.y;
                setSmartGuides({ x: snapRes.guideX, y: snapRes.guideY });
                onChangeCanvas(
                  items.map((item) => {
                    const orig = origPositions.get(item.id);
                    if (!orig) return item;
                    return {
                      ...item,
                      x: Math.round(orig.x + appliedDx),
                      y: Math.round(orig.y + appliedDy),
                    };
                  }),
                  drawings
                );
              }
            } else {
              g.stage = 'marquee';
              const startWorld = toWorldCoords(g.startClientX, g.startClientY);
              const curWorld = toWorldCoords(e.clientX, e.clientY);
              setMarqueeBox({
                x1: startWorld.x,
                y1: startWorld.y,
                x2: curWorld.x,
                y2: curWorld.y,
              });
            }
          }
          return;
        }
        // 'dragging-card' and 'marquee' fall through to the unified handlers below
      }
    }

    if (panningStart) {
      setPan({
        x: panningStart.origPanX + (e.clientX - panningStart.startClientX),
        y: panningStart.origPanY + (e.clientY - panningStart.startClientY),
      });
      return;
    }

    if (connectingDraft) {
      const pt = toWorldCoords(e.clientX, e.clientY);
      const hit = detectNearestPortOnOtherCard(pt, connectingDraft.fromItemId);
      setConnectingDraft((prev) =>
        prev
          ? {
              ...prev,
              cursorPt: pt,
              hoverTargetId: hit?.cardId ?? null,
              hoverTargetPort: hit?.port ?? null,
            }
          : null
      );
      return;
    }

    if (resizingCard) {
      const dx = (e.clientX - resizingCard.startClientX) / zoom;
      const dy = (e.clientY - resizingCard.startClientY) / zoom;
      const sized = clampCardSize(
        resizingCard.origWidth + dx,
        resizingCard.origHeight + dy,
        { snapToGrid, gridSize: 16 }
      );
      if (!resizingCard.hasCommittedSnapshot) {
        setUndoStack((prev) => [...prev.slice(-19), { items, drawings }]);
        setRedoStack([]);
        setResizingCard((prev) => (prev ? { ...prev, hasCommittedSnapshot: true } : null));
      }
      onChangeCanvas(
        items.map((item) =>
          item.id === resizingCard.id
            ? { ...item, width: sized.width, height: sized.height }
            : item
        ),
        drawings
      );
      return;
    }

    if (draggingCard) {
      const dx = (e.clientX - draggingCard.startClientX) / zoom;
      const dy = (e.clientY - draggingCard.startClientY) / zoom;
      const primaryOrig = draggingCard.origPositions.get(draggingCard.id);
      const primaryItem = itemsById.get(draggingCard.id);
      if (!primaryOrig || !primaryItem) return;

      const rawX = primaryOrig.x + dx;
      const rawY = primaryOrig.y + dy;
      const others = items.filter((it) => !draggingCard.origPositions.has(it.id));
      const snapRes = computeSmartDragPosition(primaryItem, others, rawX, rawY, {
        snapToGrid,
        gridSize: 16,
        threshold: 8,
      });

      const appliedDx = snapRes.x - primaryOrig.x;
      const appliedDy = snapRes.y - primaryOrig.y;
      setSmartGuides({ x: snapRes.guideX, y: snapRes.guideY });

      if (!draggingCard.hasCommittedSnapshot) {
        setUndoStack((prev) => [...prev.slice(-19), { items, drawings }]);
        setRedoStack([]);
        setDraggingCard((prev) => (prev ? { ...prev, hasCommittedSnapshot: true } : null));
      }

      onChangeCanvas(
        items.map((item) => {
          const orig = draggingCard.origPositions.get(item.id);
          if (!orig) return item;
          return {
            ...item,
            x: Math.round(orig.x + appliedDx),
            y: Math.round(orig.y + appliedDy),
          };
        }),
        drawings
      );
      return;
    }

    if (marqueeBox) {
      const pt = toWorldCoords(e.clientX, e.clientY);
      setMarqueeBox((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      return;
    }

    if (draftStroke) {
      const pt = toWorldCoords(e.clientX, e.clientY);
      if (draftStroke.tool === 'pen' || draftStroke.tool === 'highlighter') {
        setDraftStroke((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
      } else {
        setDraftStroke((prev) => (prev ? { ...prev, points: [prev.points[0], pt] } : null));
      }
    }
  };

  const handleBoardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
      if (activeTouchPointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }
      const g = touchGestureRef.current;
      if (g && g.pointerId === e.pointerId) {
        clearTouchHoldTimers();
        touchGestureRef.current = null;
        if (g.stage === 'pending' && g.editableTarget && g.cardWasSelectedAtStart) {
          g.editableTarget.focus();
        }
      }
    }

    if (panningStart) {
      setPanningStart(null);
    }

    if (resizingCard) {
      setResizingCard(null);
    }

    if (connectingDraft) {
      const pt = toWorldCoords(e.clientX, e.clientY);
      const hit = detectNearestPortOnOtherCard(pt, connectingDraft.fromItemId);
      if (hit) {
        const fromItem = itemsById.get(connectingDraft.fromItemId);
        const toItem = itemsById.get(hit.cardId);
        if (fromItem && toItem) {
          const p1 = getCardPortPosition(fromItem, connectingDraft.fromPort);
          const p2 = getCardPortPosition(toItem, hit.port);
          const newConnector: CanvasStroke = {
            id: `conn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            tool: 'arrow',
            color: strokeColor,
            strokeWidth: 2,
            points: [p1, p2],
            fromItemId: fromItem.id,
            toItemId: toItem.id,
            fromPort: connectingDraft.fromPort,
            toPort: hit.port,
            arrowLabel: '',
            lineStyle: 'curved',
          };
          commitChange(items, [...drawings, newConnector]);
          setSelectedConnectorId(newConnector.id);
        }
      }
      setConnectingDraft(null);
      return;
    }

    if (draggingCard) {
      setDraggingCard(null);
      setSmartGuides({ x: null, y: null });
    }

    if (marqueeBox) {
      const span = Math.hypot(marqueeBox.x2 - marqueeBox.x1, marqueeBox.y2 - marqueeBox.y1);
      if (span > 10) {
        const matched = findMarqueeSelectedIds(items, marqueeBox);
        setSelectedItemIds(matched);
        onSelectCard(matched[0] ?? null);
      }
      setMarqueeBox(null);
    }

    if (draftStroke) {
      const finalized: CanvasStroke = {
        ...draftStroke,
        points:
          draftStroke.tool === 'pen' || draftStroke.tool === 'highlighter'
            ? simplifyStrokePoints(draftStroke.points, 4, 96)
            : draftStroke.points,
      };
      commitChange(items, [...drawings, finalized]);
      setDraftStroke(null);
    }
  };

  const handleConfirmCallout = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingCalloutPos) return;
    const text = calloutDraftText.trim();
    if (text) {
      const stroke: CanvasStroke = {
        id: `text-${Date.now()}`,
        tool: 'text',
        color: strokeColor,
        strokeWidth: 2,
        points: [pendingCalloutPos],
        text,
      };
      commitChange(items, [...drawings, stroke]);
    }
    setPendingCalloutPos(null);
    setCalloutDraftText('');
  };

  const updateConnector = (connectorId: string, patch: Partial<CanvasStroke>) => {
    commitChange(
      items,
      drawings.map((d) => (d.id === connectorId ? { ...d, ...patch } : d))
    );
  };

  const allStrokes = useMemo(
    () => (draftStroke ? [...drawings, draftStroke] : drawings),
    [drawings, draftStroke]
  );

  const resolveInkColor = (rawColor: string) => {
    if (isWhite && rawColor.toUpperCase() === '#E2EBEE') return '#0F172A';
    if (!isWhite && rawColor.toUpperCase() === '#0F172A') return '#E2EBEE';
    return rawColor;
  };

  const renderStroke = (stroke: CanvasStroke) => {
    const visibleColor = resolveInkColor(stroke.color);

    if (stroke.tool === 'text' && stroke.text) {
      const pts = stroke.points;
      if (!pts || pts.length === 0) return null;
      return (
        <g key={stroke.id} transform={`translate(${pts[0].x}, ${pts[0].y})`}>
          <rect
            x="-4"
            y="-16"
            width={Math.max(84, stroke.text.length * 8 + 14)}
            height="22"
            rx="4"
            fill={isWhite ? '#FFFFFF' : '#070B0E'}
            fillOpacity="0.92"
            stroke={visibleColor}
            strokeWidth="1"
          />
          <text x="4" y="0" fill={visibleColor} fontSize="13" fontWeight="700" fontFamily="monospace">
            {stroke.text}
          </text>
        </g>
      );
    }

    if (stroke.tool === 'pen' || stroke.tool === 'highlighter') {
      const pts = stroke.points;
      if (!pts || pts.length === 0) return null;
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
      return (
        <path
          key={stroke.id}
          d={d}
          fill="none"
          stroke={visibleColor}
          strokeWidth={stroke.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity={stroke.tool === 'highlighter' ? 0.35 : 0.95}
        />
      );
    }

    if (stroke.tool === 'arrow') {
      const geo = resolveConnectorEndpoints(stroke, itemsById);
      const { pathD, labelPoint, headAngleRad } = buildConnectorSvgPath(
        geo.start,
        geo.end,
        geo.fromPort,
        geo.toPort,
        stroke.lineStyle || 'curved'
      );
      const isSelected = selectedConnectorId === stroke.id;
      const strokeHex = isSelected
        ? '#38bdf8'
        : resolveInkColor(stroke.color || (isWhite ? '#0E7490' : '#2BB3C0'));
      const headLen = 11;
      const hx1 = geo.end.x - headLen * Math.cos(headAngleRad - Math.PI / 6);
      const hy1 = geo.end.y - headLen * Math.sin(headAngleRad - Math.PI / 6);
      const hx2 = geo.end.x - headLen * Math.cos(headAngleRad + Math.PI / 6);
      const hy2 = geo.end.y - headLen * Math.sin(headAngleRad + Math.PI / 6);

      return (
        <g
          key={stroke.id}
          data-testid={`canvas-connector-${stroke.id}`}
          data-magnetic={geo.isMagnetic ? 'true' : 'false'}
          className="pointer-events-auto cursor-pointer"
          onPointerDown={(e) => {
            if (e.button === 2 || mode !== 'select') return;
            e.stopPropagation();
            setContextMenu(null);
            setSelectedConnectorId(stroke.id);
          }}
        >
          {/* Wide invisible hit target for easy click selection */}
          <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
          <path
            d={pathD}
            fill="none"
            stroke={strokeHex}
            strokeWidth={isSelected ? Math.max(2.5, stroke.strokeWidth + 0.5) : stroke.strokeWidth}
            strokeDasharray={stroke.lineStyle === 'dashed' ? '6 5' : undefined}
            strokeLinecap="round"
          />
          <path
            d={`M ${hx1} ${hy1} L ${geo.end.x} ${geo.end.y} L ${hx2} ${hy2}`}
            fill="none"
            stroke={strokeHex}
            strokeWidth={isSelected ? Math.max(2.5, stroke.strokeWidth + 0.5) : stroke.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {geo.isMagnetic && (
            <circle cx={geo.start.x} cy={geo.start.y} r="3.5" fill={strokeHex} />
          )}
          {stroke.arrowLabel && (
            <g transform={`translate(${labelPoint.x}, ${labelPoint.y})`}>
              <rect
                x={-(stroke.arrowLabel.length * 3.6 + 8)}
                y="-10"
                width={stroke.arrowLabel.length * 7.2 + 16}
                height="20"
                rx="4"
                fill={isWhite ? '#FFFFFF' : '#090F13'}
                stroke={strokeHex}
                strokeWidth="1"
              />
              <text
                x="0"
                y="3.5"
                textAnchor="middle"
                fill={isWhite ? '#0F172A' : '#E2EBEE'}
                fontSize="10"
                fontFamily="monospace"
              >
                {stroke.arrowLabel}
              </text>
            </g>
          )}
        </g>
      );
    }

    const pts = stroke.points;
    if (!pts || pts.length === 0) return null;
    const start = pts[0];
    const end = pts[pts.length - 1];

    if (stroke.tool === 'rect') {
      const rx = Math.min(start.x, end.x);
      const ry = Math.min(start.y, end.y);
      const rw = Math.abs(end.x - start.x);
      const rh = Math.abs(end.y - start.y);
      return (
        <rect
          key={stroke.id}
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          rx="4"
          fill={visibleColor}
          fillOpacity="0.1"
          stroke={visibleColor}
          strokeWidth={stroke.strokeWidth}
        />
      );
    }

    if (stroke.tool === 'circle') {
      const cx = (start.x + end.x) / 2;
      const cy = (start.y + end.y) / 2;
      const rx = Math.abs(end.x - start.x) / 2;
      const ry = Math.abs(end.y - start.y) / 2;
      return (
        <ellipse
          key={stroke.id}
          cx={cx}
          cy={cy}
          rx={rx}
          ry={ry}
          fill={visibleColor}
          fillOpacity="0.1"
          stroke={visibleColor}
          strokeWidth={stroke.strokeWidth}
        />
      );
    }

    return null;
  };

  const selectedConnectorGeo = useMemo(() => {
    if (!selectedConnector) return null;
    return resolveConnectorEndpoints(selectedConnector, itemsById);
  }, [selectedConnector, itemsById]);

  const magneticConnectorCount = useMemo(
    () => drawings.filter((d) => d.tool === 'arrow' && d.fromItemId && d.toItemId).length,
    [drawings]
  );

  const beatCounts = useMemo(() => {
    const counts = new Map<StoryboardBeatLane, number>([
      ['hook', 0],
      ['setup', 0],
      ['escalation', 0],
      ['payoff', 0],
      ['unsorted', 0],
    ]);
    for (const item of items) {
      const lane = item.lane && counts.has(item.lane) ? item.lane : 'unsorted';
      counts.set(lane, (counts.get(lane) || 0) + 1);
    }
    return counts;
  }, [items]);

  const visibleBeatMatchCount = useMemo(() => {
    if (!showBeatFilters || beatFilter === 'all') return items.length;
    return items.filter((it) => (it.lane || 'unsorted') === beatFilter).length;
  }, [items, showBeatFilters, beatFilter]);

  const dockItems = useMemo<StudioDockItem<StoryboardDockGroupId>[]>(() => {
    const icons: Record<StoryboardDockGroupId, React.ReactNode> = {
      boards: <FolderKanban className="w-4 h-4" aria-hidden="true" />,
      add: <Plus className="w-4 h-4" aria-hidden="true" />,
      draw: <PenTool className="w-4 h-4" aria-hidden="true" />,
      layout: <LayoutGrid className="w-4 h-4" aria-hidden="true" />,
      beats: <Tag className="w-4 h-4" aria-hidden="true" />,
      card: <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />,
      refs: <Film className="w-4 h-4" aria-hidden="true" />,
      timeline: <Clock className="w-4 h-4" aria-hidden="true" />,
      view: <Eye className="w-4 h-4" aria-hidden="true" />,
    };
    return STORYBOARD_DOCK_GROUPS.map((g) => ({
      ...g,
      icon: icons[g.id],
      badge:
        g.id === 'boards'
          ? boardsCount > 0
            ? boardsCount
            : null
          : g.id === 'timeline'
            ? timelineCuesCount > 0
              ? timelineCuesCount
              : null
            : null,
      hasActivityDot:
        (g.id === 'draw' && mode !== 'select') ||
        (g.id === 'beats' && beatFilter !== 'all') ||
        (g.id === 'card' && (Boolean(selectedCardId) || inspectorOpen)),
    }));
  }, [boardsCount, timelineCuesCount, mode, beatFilter, selectedCardId]);

  const selectedCardTitle = useMemo(() => {
    if (!selectedCardId) return null;
    return itemsById.get(selectedCardId)?.title || null;
  }, [itemsById, selectedCardId]);

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden"
      data-testid="freeform-production-canvas"
      data-board-theme={boardTheme}
    >
      {/* Hidden Photo Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const customSpot = pendingUploadWorldSpotRef.current ?? undefined;
          pendingUploadWorldSpotRef.current = null;
          if (file) void handleImageFile(file, customSpot);
          e.target.value = '';
        }}
      />

      {/* Always-Visible Infinite Zoomable Spatial Grid Surface */}
      <div
        ref={boardRef}
        data-testid="freeform-canvas-surface"
        data-pan-x={Math.round(pan.x)}
        data-pan-y={Math.round(pan.y)}
        data-zoom={zoom}
        onPointerDown={handleBoardPointerDown}
        onPointerMove={handleBoardPointerMove}
        onPointerUp={handleBoardPointerUp}
        onPointerCancel={handleBoardPointerUp}
        onDoubleClick={(e) => {
          if (e.target === boardRef.current && mode === 'select') {
            handleAddCard('memo', toWorldCoords(e.clientX, e.clientY));
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          // Suppress browser synthetic long-press contextmenu during active touch holds (1s/3s managed explicitly)
          if (touchGestureRef.current !== null) return;
          const rect = boardRef.current?.getBoundingClientRect();
          const localX = rect ? e.clientX - rect.left : 24;
          const localY = rect ? e.clientY - rect.top : 24;
          setContextMenu({
            localX,
            localY,
            worldPt: toWorldCoords(e.clientX, e.clientY),
            targetCardId: null,
          });
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData?.files || []);
          const imgFile = files.find((f) => f.type.startsWith('image/'));
          if (imgFile) {
            e.preventDefault();
            void handleImageFile(imgFile);
          }
        }}
        className={`relative w-full flex-1 min-h-[180px] overflow-hidden select-none touch-none [-webkit-touch-callout:none] ${
          isWhite ? 'bg-[#FFFFFF]' : 'bg-[#070B0E]'
        } ${
          mode === 'pan' || isSpacePressed
            ? 'cursor-grab active:cursor-grabbing'
            : mode === 'select'
              ? 'cursor-default'
              : 'cursor-crosshair'
        }`}
      >
        {/* Desktop Left Quick-Tool Rail */}
        <div
          data-testid="desktop-canvas-tool-rail"
          onPointerDown={(e) => e.stopPropagation()}
          className={`hidden lg:flex flex-col items-center gap-1 p-1.5 rounded-lg border shadow-xl backdrop-blur-sm z-30 absolute top-3 left-3 max-h-[calc(100%-64px)] overflow-y-auto no-scrollbar ${
            isWhite
              ? 'bg-white/95 border-[#CBD5E1] text-[#0F172A]'
              : 'bg-[#090F13]/95 border-[#1E2E37] text-[#E2EBEE]'
          }`}
        >
          {(
            [
              { id: 'select', label: 'Select (V)', icon: MousePointer2 },
              { id: 'pan', label: 'Pan (H)', icon: Hand },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
              className={`w-8 h-8 flex items-center justify-center rounded transition-colors cursor-pointer shrink-0 ${
                mode === id
                  ? 'bg-[#2BB3C0] text-[#070B0E]'
                  : isWhite
                    ? 'text-[#334155] hover:bg-[#F1F5F9]'
                    : 'text-[#A2B3BC] hover:text-[#F1F5F6] hover:bg-[#132028]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </button>
          ))}

          <span className={`w-5 h-px my-0.5 shrink-0 ${isWhite ? 'bg-[#E2E8F0]' : 'bg-[#1A2830]'}`} aria-hidden="true" />

          <button
            type="button"
            title={tVis('visual:freeformCanvas.addDirectorMemo')}
            aria-label={tVis('visual:freeformCanvas.addDirectorMemo2')}
            onClick={() => handleAddCard('memo')}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#38bdf8] hover:bg-[#FFF7ED]' : 'text-[#38bdf8] hover:bg-[#1A150E]'
            }`}
          >
            <StickyNote className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title={tVis('visual:freeformCanvas.addShotCueCard')}
            aria-label={tVis('visual:freeformCanvas.addShotCueCard2')}
            onClick={() => handleAddCard('cue-card')}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#0E7490] hover:bg-[#E0F2FE]' : 'text-[#2BB3C0] hover:bg-[#0D1E24]'
            }`}
          >
            <Clock className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title={tVis('visual:freeformCanvas.addShootPrepChecklist')}
            aria-label={tVis('visual:freeformCanvas.addShootPrepChecklist2')}
            onClick={() => handleAddCard('checklist')}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#059669] hover:bg-[#ECFDF5]' : 'text-[#34D399] hover:bg-[#0E1F18]'
            }`}
          >
            <CheckSquare className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title={tVis('visual:freeformCanvas.uploadReferenceImage')}
            aria-label={tVis('visual:freeformCanvas.uploadReferenceImage2')}
            onClick={() => {
              pendingUploadWorldSpotRef.current = null;
              fileInputRef.current?.click();
            }}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#0284C7] hover:bg-[#F0F9FF]' : 'text-[#38BDF8] hover:bg-[#0D1C26]'
            }`}
          >
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title={tVis('visual:freeformCanvas.pinTextCallout')}
            aria-label={tVis('visual:freeformCanvas.pinTextCallout2')}
            aria-pressed={mode === 'text'}
            onClick={() => setMode('text')}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              mode === 'text'
                ? 'bg-[#7dd3fc] text-[#070B0E]'
                : isWhite
                  ? 'text-[#38bdf8] hover:bg-[#FFFBEB]'
                  : 'text-[#7dd3fc] hover:bg-[#1E1A0E]'
            }`}
          >
            <TypeIcon className="w-4 h-4" aria-hidden="true" />
          </button>

          <span className={`w-5 h-px my-0.5 shrink-0 ${isWhite ? 'bg-[#E2E8F0]' : 'bg-[#1A2830]'}`} aria-hidden="true" />

          {(
            [
              { id: 'arrow', label: 'Arrow Connector (A)', icon: ArrowUpRight },
              { id: 'pen', label: 'Freehand Pen (P)', icon: PenTool },
              { id: 'highlighter', label: 'Highlighter', icon: Highlighter },
              { id: 'rect', label: 'Frame Box', icon: Square },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
              className={`w-8 h-8 flex items-center justify-center rounded transition-colors cursor-pointer shrink-0 ${
                mode === id
                  ? 'bg-[#2BB3C0] text-[#070B0E]'
                  : isWhite
                    ? 'text-[#334155] hover:bg-[#F1F5F9]'
                    : 'text-[#A2B3BC] hover:text-[#F1F5F6] hover:bg-[#132028]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </button>
          ))}

          <span className={`w-5 h-px my-0.5 shrink-0 ${isWhite ? 'bg-[#E2E8F0]' : 'bg-[#1A2830]'}`} aria-hidden="true" />

          <button
            type="button"
            title={tVis('visual:freeformCanvas.tidyGrid')}
            aria-label={tVis('visual:freeformCanvas.tidyGridLayout')}
            onClick={handleTidyGrid}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#0E7490] hover:bg-[#F1F5F9]' : 'text-[#2BB3C0] hover:bg-[#132028]'
            }`}
          >
            <LayoutGrid className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            title={tVis('visual:freeformCanvas.aiAutoOrganize')}
            aria-label={tVis('visual:freeformCanvas.aiAutoOrganize')}
            disabled={isOrganizingAi || items.length === 0}
            onClick={onAiAutoOrganize}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer disabled:opacity-40 shrink-0 ${
              isWhite ? 'text-[#38bdf8] hover:bg-[#FFF7ED]' : 'text-[#38bdf8] hover:bg-[#1A150E]'
            }`}
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </button>
          {onLoadScriptBeats && framesCount > 0 && (
            <button
              type="button"
              data-testid="rail-load-beats-btn"
              title={tVis('visual:auto.loadScriptBeatsOntoCanvas', { v1: framesCount })}
              aria-label={tVis('visual:auto.loadScriptBeatsOntoCanvas', { v1: framesCount })}
              onClick={onLoadScriptBeats}
              className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
                isWhite ? 'text-[#0E7490] hover:bg-[#E0F2FE]' : 'text-[#7DE3ED] hover:bg-[#0D1E24]'
              }`}
            >
              <Clapperboard className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            title={tVis('visual:freeformCanvas.fitAllCards0')}
            aria-label={tVis('visual:freeformCanvas.fitAllCards')}
            onClick={handleFitView}
            className={`w-8 h-8 flex items-center justify-center rounded cursor-pointer shrink-0 ${
              isWhite ? 'text-[#334155] hover:bg-[#F1F5F9]' : 'text-[#A2B3BC] hover:text-[#F1F5F6] hover:bg-[#132028]'
            }`}
          >
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Minimal Floating Status Feedback (AI Organize / Upload / Active Beat Filter) */}
        {(aiOrganizeSummary || uploadError || (showBeatFilters && beatFilter !== 'all')) && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-[68px] left-2 lg:bottom-11 lg:left-16 z-40 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-32px)] lg:max-w-[calc(100%-240px)]"
          >
            {showBeatFilters && beatFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setBeatFilter('all')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border cursor-pointer shadow-lg ${
                  isWhite
                    ? 'bg-white/95 text-[#0E7490] border-[#0E7490]/50'
                    : 'bg-[#0B1217]/95 text-[#2BB3C0] border-[#2BB3C0]/55'
                }`}
              >
                <span>{tVis('visual:freeformCanvas.beat')}{' '}{beatFilter} ({visibleBeatMatchCount})</span>
                <span className="opacity-70">×</span>
              </button>
            )}
            {aiOrganizeSummary && (
              <div
                className={`px-2.5 py-1 text-[11px] font-mono rounded border shadow-lg ${
                  isWhite
                    ? 'bg-white/95 text-[#0E7490] border-[#CBD5E1]'
                    : 'bg-[#0B1217]/95 text-[#2BB3C0] border-[#1E2E37]'
                }`}
              >
                {aiOrganizeSummary}
              </div>
            )}
            {uploadError && (
              <p
                role="alert"
                className="px-2.5 py-1 text-[11px] text-[#FCA5A5] bg-[#1F1215]/95 border border-[#F87171]/45 rounded shadow-lg"
              >
                {uploadError}
              </p>
            )}
          </div>
        )}

        {/* Minimal Floating Top-Right Quick HUD (Mode + Undo/Redo + Zoom/Fit) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute top-2.5 right-2.5 z-40 flex items-center gap-1 px-1.5 py-1 rounded-md border shadow-xl backdrop-blur-sm ${
            isWhite
              ? 'bg-white/92 border-[#CBD5E1] text-[#0F172A]'
              : 'bg-[#090F13]/92 border-[#1E2E37] text-[#E2EBEE]'
          }`}
        >
          {mode !== 'select' && (
            <button
              type="button"
              onClick={() => setMode('select')}
              title={tVis('visual:freeformCanvas.returnToSelectMode')}
              className="px-2 py-0.5 text-[11px] font-mono font-semibold text-[#070B0E] bg-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
            >
              {mode.toUpperCase()} ×
            </button>
          )}
          <button
            type="button"
            aria-label={tVis('visual:freeformCanvas.quickUndo')}
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="p-1 rounded hover:bg-[#16232B]/50 disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={tVis('visual:freeformCanvas.quickRedo')}
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            className="p-1 rounded hover:bg-[#16232B]/50 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className={`w-px h-3.5 ${isWhite ? 'bg-[#CBD5E1]' : 'bg-[#1E2E37]'}`} aria-hidden="true" />
          <button
            type="button"
            onClick={() => handleZoomStep(1)}
            title={tVis('visual:freeformCanvas.resetZoomTo100')}
            className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums cursor-pointer hover:text-[#2BB3C0]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={handleFitView}
            title={tVis('visual:freeformCanvas.fitAllCards')}
            className="px-1.5 py-0.5 text-[11px] font-mono text-[#2BB3C0] hover:underline cursor-pointer"
          >{tVis('visual:freeformCanvas.fit')}</button>
        </div>
        {/* Edge-to-Edge Adaptive Infinite SVG Grid */}
        {(() => {
          const metrics = computeGridMetricsForZoom(zoom);
          const minorSize = Math.max(4, metrics.minorScreenPx);
          const majorSize = Math.max(16, metrics.majorScreenPx);
          const offsetX = ((pan.x % majorSize) + majorSize) % majorSize;
          const offsetY = ((pan.y % majorSize) + majorSize) % majorSize;
          const minorOffsetX = ((pan.x % minorSize) + minorSize) % minorSize;
          const minorOffsetY = ((pan.y % minorSize) + minorSize) % minorSize;

          return (
            <svg
              data-testid="canvas-infinite-grid"
              aria-hidden="true"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              <defs>
                <pattern
                  id="canvas-minor-grid"
                  width={minorSize}
                  height={minorSize}
                  x={minorOffsetX}
                  y={minorOffsetY}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${minorSize} 0 L 0 0 0 ${minorSize}`}
                    fill="none"
                    stroke={isWhite ? '#CBD5E1' : '#1A2830'}
                    strokeOpacity={isWhite ? Math.min(0.6, metrics.minorOpacity + 0.25) : metrics.minorOpacity}
                    strokeWidth="1"
                  />
                </pattern>
                <pattern
                  id="canvas-major-grid"
                  width={majorSize}
                  height={majorSize}
                  x={offsetX}
                  y={offsetY}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${majorSize} 0 L 0 0 0 ${majorSize}`}
                    fill="none"
                    stroke={isWhite ? '#94A3B8' : '#243844'}
                    strokeOpacity={isWhite ? Math.min(0.55, metrics.majorOpacity + 0.1) : metrics.majorOpacity}
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#canvas-minor-grid)" />
              <rect width="100%" height="100%" fill="url(#canvas-major-grid)" />
            </svg>
          );
        })()}
        {/* Multi-Select Floating Alignment Bar */}
        {effectiveSelectedIds.length >= 2 && (
          <div
            data-testid="floating-alignment-toolbar"
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1 border rounded-md px-2 py-1 shadow-2xl ${
              isWhite
                ? 'bg-white/95 border-[#0E7490]/50'
                : 'bg-[#0B1115]/95 border-[#2BB3C0]/55'
            }`}
          >
            <span
              className={`text-[11px] font-mono tabular-nums pr-1.5 border-r whitespace-nowrap ${
                isWhite ? 'text-[#0E7490] border-[#CBD5E1]' : 'text-[#2BB3C0] border-[#1E2E37]'
              }`}
            >
              {effectiveSelectedIds.length}{tVis('visual:freeformCanvas.selected')}</span>
            {(
              [
                { id: 'left', label: 'Align left edges', icon: AlignStartVertical },
                { id: 'center', label: 'Align horizontal centers', icon: AlignCenterVertical },
                { id: 'right', label: 'Align right edges', icon: AlignEndVertical },
                { id: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
                { id: 'middle', label: 'Align vertical middles', icon: AlignCenterHorizontal },
                { id: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => handleApplyAlignment(id)}
                className={`p-1.5 rounded cursor-pointer ${
                  isWhite
                    ? 'text-[#334155] hover:text-[#0E7490] hover:bg-[#F1F5F9]'
                    : 'text-[#D7E2E7] hover:text-[#2BB3C0] hover:bg-[#13222B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ))}
            {effectiveSelectedIds.length >= 3 && (
              <>
                <span className={`w-px h-4 mx-0.5 ${isWhite ? 'bg-[#CBD5E1]' : 'bg-[#1E2E37]'}`} aria-hidden="true" />
                <button
                  type="button"
                  aria-label={tVis('visual:freeformCanvas.distributeHorizontally')}
                  title={tVis('visual:freeformCanvas.distributeHorizontally')}
                  onClick={() => handleDistribute('horizontal')}
                  className={`p-1.5 rounded cursor-pointer ${
                    isWhite
                      ? 'text-[#334155] hover:text-[#38bdf8] hover:bg-[#F1F5F9]'
                      : 'text-[#D7E2E7] hover:text-[#38bdf8] hover:bg-[#13222B]'
                  }`}
                >
                  <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={tVis('visual:freeformCanvas.distributeVertically')}
                  title={tVis('visual:freeformCanvas.distributeVertically')}
                  onClick={() => handleDistribute('vertical')}
                  className={`p-1.5 rounded cursor-pointer ${
                    isWhite
                      ? 'text-[#334155] hover:text-[#38bdf8] hover:bg-[#F1F5F9]'
                      : 'text-[#D7E2E7] hover:text-[#38bdf8] hover:bg-[#13222B]'
                  }`}
                >
                  <AlignVerticalDistributeCenter className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleApplyAlignment('match-width')}
              className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                isWhite
                  ? 'text-[#334155] hover:text-[#0E7490] hover:bg-[#F1F5F9]'
                  : 'text-[#D7E2E7] hover:text-[#2BB3C0] hover:bg-[#13222B]'
              }`}
            >{tVis('visual:freeformCanvas.matchWidth')}</button>
          </div>
        )}

        {/* World Transform Container */}
        <div
          className="absolute inset-0 origin-top-left pointer-events-none"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* Smart Alignment Crosshairs */}
          {smartGuides.x !== null && (
            <div
              data-testid="canvas-smart-guide-x"
              style={{ left: smartGuides.x, top: -4000, height: 8000 }}
              className="absolute w-px border-l border-dashed border-[#2BB3C0]/80 pointer-events-none z-40"
            />
          )}
          {smartGuides.y !== null && (
            <div
              data-testid="canvas-smart-guide-y"
              style={{ top: smartGuides.y, left: -4000, width: 8000 }}
              className="absolute h-px border-t border-dashed border-[#2BB3C0]/80 pointer-events-none z-40"
            />
          )}

          {/* Marquee Multi-Select Rectangle */}
          {marqueeBox && (
            <div
              style={{
                left: Math.min(marqueeBox.x1, marqueeBox.x2),
                top: Math.min(marqueeBox.y1, marqueeBox.y2),
                width: Math.abs(marqueeBox.x2 - marqueeBox.x1),
                height: Math.abs(marqueeBox.y2 - marqueeBox.y1),
              }}
              className="absolute border border-[#2BB3C0] bg-[#2BB3C0]/10 pointer-events-none z-50"
            />
          )}

          {/* Boundless Vector Drawings & Magnetic Connectors Layer */}
          <svg
            className={`absolute top-0 left-0 w-px h-px overflow-visible ${
              mode === 'select' || mode === 'pan' || isSpacePressed
                ? 'pointer-events-none'
                : 'pointer-events-auto'
            }`}
            style={{ zIndex: 18 }}
          >
            {allStrokes.map(renderStroke)}
            {connectingDraft && (() => {
              const targetPort = connectingDraft.hoverTargetPort || 'left';
              const { pathD } = buildConnectorSvgPath(
                connectingDraft.startPt,
                connectingDraft.cursorPt,
                connectingDraft.fromPort,
                targetPort,
                'curved'
              );
              return (
                <path
                  d={pathD}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              );
            })()}
          </svg>

          {/* Draggable & Resizable Memos, Cue Cards, Checklists & Reference Pins */}
          {items.map((item) => {
            const isSelected = effectiveSelectedIds.includes(item.id);
            const isConnectTarget = connectingDraft?.hoverTargetId === item.id;
            const cardHeight = getCardVisualHeight(item);
            const isDimmedByBeat =
              showBeatFilters &&
              beatFilter !== 'all' &&
              (item.lane || 'unsorted') !== beatFilter;

            const shotMetaParts: string[] = [];
            if (item.shotSize) shotMetaParts.push(item.shotSize);
            if (item.lensMm) shotMetaParts.push(item.lensMm);
            if (item.cameraMove) shotMetaParts.push(item.cameraMove);

            return (
              <div
                key={item.id}
                data-testid={`canvas-item-${item.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                data-beat-dimmed={isDimmedByBeat ? 'true' : 'false'}
                onPointerDown={(e) => {
                  if (e.pointerType === 'touch') {
                    if (mode === 'select' || mode === 'pan') {
                      e.stopPropagation();
                      startTouchGesture(e, item.id, null);
                    }
                    return;
                  }
                  if (e.button === 2 || mode !== 'select' || isSpacePressed) return;
                  e.stopPropagation();
                  setContextMenu(null);
                  setSelectedConnectorId(null);
                  if (e.shiftKey) {
                    const exists = effectiveSelectedIds.includes(item.id);
                    const next = exists
                      ? effectiveSelectedIds.filter((id) => id !== item.id)
                      : [...effectiveSelectedIds, item.id];
                    setSelectedItemIds(next);
                    onSelectCard(next[0] ?? null);
                    return;
                  }
                  const activeGroup = effectiveSelectedIds.includes(item.id)
                    ? effectiveSelectedIds
                    : [item.id];
                  if (!effectiveSelectedIds.includes(item.id)) {
                    setSelectedItemIds([item.id]);
                  }
                  onSelectCard(item.id);

                  // Start drag from anywhere on card body/border when not clicking inside interactive inputs/buttons
                  const targetEl = e.target as HTMLElement | null;
                  if (e.button === 0 && (!targetEl || !targetEl.closest('input, textarea, select, button, label'))) {
                    const origPositions = new Map<string, { x: number; y: number }>();
                    for (const id of activeGroup) {
                      const target = itemsById.get(id);
                      if (target) origPositions.set(id, { x: target.x, y: target.y });
                    }
                    setDraggingCard({
                      id: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origPositions,
                      hasCommittedSnapshot: false,
                    });
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (touchGestureRef.current !== null) return;
                  const rect = boardRef.current?.getBoundingClientRect();
                  const localX = rect ? e.clientX - rect.left : 24;
                  const localY = rect ? e.clientY - rect.top : 24;
                  setSelectedConnectorId(null);
                  setSelectedItemIds([item.id]);
                  onSelectCard(item.id);
                  setContextMenu({
                    localX,
                    localY,
                    worldPt: toWorldCoords(e.clientX, e.clientY),
                    targetCardId: item.id,
                  });
                }}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.width,
                  height: cardHeight,
                  zIndex: isSelected ? 35 : item.zIndex || 2,
                }}
                className={`group pointer-events-auto absolute flex flex-col rounded-lg border transition-[border-color,opacity] duration-150 ${
                  isDimmedByBeat ? 'opacity-25 hover:opacity-80' : 'opacity-100'
                } ${
                  isWhite
                    ? `bg-white shadow-sm ${
                        isConnectTarget
                          ? 'border-[#38bdf8] ring-2 ring-[#38bdf8]/45'
                          : isSelected
                            ? 'border-[#0E7490] ring-1 ring-[#0E7490]/40'
                            : 'border-[#CBD5E1] hover:border-[#94A3B8]'
                      }`
                    : `bg-[#0D1418]/96 ${
                        isConnectTarget
                          ? 'border-[#38bdf8] ring-2 ring-[#38bdf8]/45'
                          : isSelected
                            ? 'border-[#2BB3C0] ring-1 ring-[#2BB3C0]/40'
                            : 'border-[#1E2E37] hover:border-[#2E4450]'
                      }`
                }`}
              >
                {/* 4 Magnetic Connection Ports */}
                {mode === 'select' &&
                  PORTS.map((port) => {
                    const posClass =
                      port === 'top'
                        ? '-top-2 left-1/2 -translate-x-1/2'
                        : port === 'right'
                          ? 'top-1/2 -right-2 -translate-y-1/2'
                          : port === 'bottom'
                            ? '-bottom-2 left-1/2 -translate-x-1/2'
                            : 'top-1/2 -left-2 -translate-y-1/2';
                    const highlighted =
                      connectingDraft?.hoverTargetId === item.id &&
                      connectingDraft?.hoverTargetPort === port;
                    return (
                      <button
                        key={port}
                        type="button"
                        aria-label={tVis('visual:auto.connectFromPortOf', { v1: port, v2: item.title })}
                        data-testid={`card-port-${item.id}-${port}`}
                        onPointerDown={(e) => {
                          if (e.button === 2) return;
                          e.stopPropagation();
                          setContextMenu(null);
                          const startPt = getCardPortPosition(item, port);
                          setConnectingDraft({
                            fromItemId: item.id,
                            fromPort: port,
                            startPt,
                            cursorPt: startPt,
                            hoverTargetId: null,
                            hoverTargetPort: null,
                          });
                        }}
                        className={`absolute ${posClass} w-4 h-4 rounded-full border-2 transition-opacity cursor-crosshair z-40 ${
                          isWhite
                            ? 'border-[#0E7490] bg-white hover:bg-[#0E7490]'
                            : 'border-[#2BB3C0] bg-[#070B0E] hover:bg-[#2BB3C0]'
                        } ${
                          highlighted
                            ? 'opacity-100 scale-125 bg-[#38bdf8] border-[#38bdf8]'
                            : isSelected || connectingDraft
                              ? 'opacity-95'
                              : 'opacity-0 group-hover:opacity-95 focus:opacity-95'
                        }`}
                      />
                    );
                  })}

                {/* Dedicated Card Drag Handle Strip */}
                <div
                  data-testid={`card-drag-handle-${item.id}`}
                  onPointerDown={(e) => {
                    // On touch screens, let card handle participate in unified swipe-to-pan / 1s-hold-to-drag / 3s-hold-menu
                    if (e.pointerType === 'touch') return;
                    if (e.button === 2 || mode !== 'select' || isSpacePressed) return;
                    if (e.shiftKey) return;
                    e.stopPropagation();
                    setContextMenu(null);
                    setSelectedConnectorId(null);
                    const activeGroup = effectiveSelectedIds.includes(item.id)
                      ? effectiveSelectedIds
                      : [item.id];
                    if (!effectiveSelectedIds.includes(item.id)) {
                      setSelectedItemIds([item.id]);
                      onSelectCard(item.id);
                    }
                    const origPositions = new Map<string, { x: number; y: number }>();
                    for (const id of activeGroup) {
                      const target = itemsById.get(id);
                      if (target) origPositions.set(id, { x: target.x, y: target.y });
                    }
                    setDraggingCard({
                      id: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origPositions,
                      hasCommittedSnapshot: false,
                    });
                  }}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 border-b rounded-t-lg cursor-grab active:cursor-grabbing select-none ${
                    isWhite
                      ? 'bg-[#F1F5F9] border-[#E2E8F0]'
                      : 'bg-[#090F13]/80 border-[#17232A]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: item.accentColor || '#38bdf8' }}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-[10px] font-mono uppercase tracking-wider truncate ${
                        isWhite ? 'text-[#475569]' : 'text-[#7D939E]'
                      }`}
                    >
                      {item.kind === 'cue-card'
                        ? tVis('visual:auto.shotCue')
                        : item.kind === 'checklist'
                          ? tVis('visual:auto.checklist')
                          : item.kind === 'image'
                            ? tVis('visual:auto.shotdeckRef')
                            : tVis('visual:auto.memo')}
                      {item.lane && item.lane !== 'unsorted' ? ` · ${item.lane}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {typeof item.linkedSecond === 'number' && (
                      <button
                        type="button"
                        title={tVis('visual:freeformCanvas.jumpTimelinePlayheadToThis')}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => onJumpToSecond(item.linkedSecond ?? 0)}
                        className={`text-[11px] font-mono tabular-nums hover:underline cursor-pointer shrink-0 ${
                          isWhite ? 'text-[#0E7490]' : 'text-[#2BB3C0]'
                        }`}
                      >
                        @{formatSecondsCompact(item.linkedSecond)}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={tVis('visual:auto.deleteBoardCard', { v1: item.title })}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        const nextItems = items.filter((it) => it.id !== item.id);
                        const nextDrawings = drawings.filter(
                          (d) => d.fromItemId !== item.id && d.toItemId !== item.id
                        );
                        commitChange(nextItems, nextDrawings);
                        setSelectedItemIds((prev) => prev.filter((id) => id !== item.id));
                        if (selectedCardId === item.id) onSelectCard(null);
                      }}
                      className={`p-0.5 hover:text-[#F87171] cursor-pointer shrink-0 ${
                        isWhite ? 'text-[#64748B]' : 'text-[#6D828D]'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Editable Card Title */}
                <div className="px-2.5 pt-2">
                  <input
                    type="text"
                    aria-label={tVis('visual:freeformCanvas.boardCardTitle')}
                    value={item.title}
                    onPointerDown={(e) => {
                      if (e.pointerType === 'touch') {
                        if (document.activeElement === e.currentTarget) {
                          e.stopPropagation();
                          return;
                        }
                        if (mode === 'select' || mode === 'pan') {
                          e.preventDefault();
                          e.stopPropagation();
                          startTouchGesture(e, item.id, e.currentTarget);
                        }
                        return;
                      }
                      if (e.shiftKey) return;
                      e.stopPropagation();
                    }}
                    onChange={(e) =>
                      onChangeCanvas(
                        items.map((it) =>
                          it.id === item.id ? { ...it, title: e.target.value } : it
                        ),
                        drawings
                      )
                    }
                    className={`w-full bg-transparent text-xs font-semibold focus:outline-none border-b border-transparent pb-0.5 ${
                      isWhite
                        ? 'text-[#0F172A] focus:border-[#CBD5E1]'
                        : 'text-[#F1F5F6] focus:border-[#24353F]'
                    }`}
                  />
                </div>

                {/* Unboxed Tabular Shot Telemetry + Palette Swatches */}
                {(shotMetaParts.length > 0 || (item.paletteHexes && item.paletteHexes.length > 0)) && (
                  <div
                    className={`px-2.5 pt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
                      isWhite ? 'text-[#475569]' : 'text-[#7D939E]'
                    }`}
                  >
                    <span className="truncate">{shotMetaParts.join(' · ')}</span>
                    {item.paletteHexes && item.paletteHexes.length > 0 && (
                      <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                        {item.paletteHexes.slice(0, 3).map((hex) => (
                          <span
                            key={hex}
                            className={`w-2.5 h-2.5 rounded-xs border ${isWhite ? 'border-slate-300' : 'border-white/15'}`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                    )}
                  </div>
                )}

                {item.imageDataUrl && (
                  <div className="px-2.5 pt-2 flex-1 min-h-0">
                    <img
                      src={item.imageDataUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className={`w-full h-full min-h-[72px] object-cover rounded border ${
                        isWhite ? 'border-[#E2E8F0]' : 'border-[#1E2E37]'
                      }`}
                    />
                  </div>
                )}

                {/* Interactive Checklist Tasks */}
                {item.kind === 'checklist' &&
                Array.isArray(item.checklistItems) &&
                item.checklistItems.length > 0 ? (
                  <div className="p-2.5 space-y-1.5 flex-1 min-h-0 overflow-y-auto">
                    {item.checklistItems.map((task) => (
                      <label
                        key={task.id}
                        onPointerDown={(e) => e.stopPropagation()}
                        className={`flex items-center gap-2 text-xs cursor-pointer ${
                          isWhite ? 'text-[#334155]' : 'text-[#C6D4DB]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={(e) =>
                            commitChange(
                              items.map((it) =>
                                it.id === item.id
                                  ? {
                                      ...it,
                                      checklistItems: (it.checklistItems || []).map((t) =>
                                        t.id === task.id ? { ...t, done: e.target.checked } : t
                                      ),
                                    }
                                  : it
                              ),
                              drawings
                            )
                          }
                          className={`rounded text-[#34D399] ${
                            isWhite ? 'border-[#CBD5E1] bg-white' : 'border-[#2A3B45] bg-[#070B0E]'
                          }`}
                        />
                        <span className={task.done ? 'line-through opacity-55' : ''}>
                          {task.text}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className={item.imageDataUrl ? 'px-3 py-2 shrink-0' : 'px-3 pt-1.5 pb-2.5 flex-1 min-h-0 flex flex-col'}>
                    <textarea
                      rows={item.imageDataUrl ? 2 : 5}
                      aria-label={tVis('visual:freeformCanvas.boardCardNotes')}
                      value={item.body}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'touch') {
                          if (document.activeElement === e.currentTarget) {
                            e.stopPropagation();
                            return;
                          }
                          if (mode === 'select' || mode === 'pan') {
                            e.preventDefault();
                            e.stopPropagation();
                            startTouchGesture(e, item.id, e.currentTarget);
                          }
                          return;
                        }
                        if (e.shiftKey) return;
                        e.stopPropagation();
                      }}
                      onChange={(e) =>
                        onChangeCanvas(
                          items.map((it) =>
                            it.id === item.id ? { ...it, body: e.target.value } : it
                          ),
                          drawings
                        )
                      }
                      className={`w-full flex-1 min-h-0 bg-transparent text-xs leading-[1.55] resize-none overflow-y-auto focus:outline-none ${
                        isWhite ? 'text-[#334155]' : 'text-[#C6D4DB]'
                      }`}
                    />
                  </div>
                )}

                {/* Bottom-Right Interactive Card Resize Grip */}
                {mode === 'select' && (
                  <button
                    type="button"
                    aria-label={tVis('visual:auto.resizeCard', { v1: item.title })}
                    data-testid={`card-resize-handle-${item.id}`}
                    onPointerDown={(e) => {
                      if (e.button === 2) return;
                      e.stopPropagation();
                      setContextMenu(null);
                      setSelectedItemIds([item.id]);
                      onSelectCard(item.id);
                      setResizingCard({
                        id: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origWidth: item.width || 232,
                        origHeight: cardHeight,
                        hasCommittedSnapshot: false,
                      });
                    }}
                    className={`absolute bottom-0.5 right-0.5 w-4 h-4 flex items-end justify-end p-0.5 cursor-nwse-resize transition-opacity z-40 ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-90 focus:opacity-100'
                    }`}
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                      <path
                        d="M 2 9 L 9 2 M 6 9 L 9 6"
                        stroke={isSelected ? (isWhite ? '#0E7490' : '#2BB3C0') : '#7D939E'}
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating Quick Actions Toolbar Above Selected Card */}
        {effectiveSelectedIds.length === 1 &&
          !draggingCard &&
          !resizingCard &&
          !connectingDraft &&
          !contextMenu &&
          !selectedConnector && (() => {
            const selCard = itemsById.get(effectiveSelectedIds[0]);
            if (!selCard) return null;
            const screenCenterX = (selCard.x + selCard.width / 2) * zoom + pan.x;
            const screenTopY = selCard.y * zoom + pan.y - 44;
            const leftPx = Math.max(64, Math.min(viewportSize.width - 284, screenCenterX - 135));
            const topPx = Math.max(12, Math.min(viewportSize.height - 90, screenTopY));
            return (
              <div
                data-testid="floating-card-actions-bar"
                onPointerDown={(e) => e.stopPropagation()}
                style={{ left: leftPx, top: topPx }}
                className={`hidden sm:flex absolute z-45 items-center gap-1 px-1.5 py-1 rounded-md border shadow-2xl backdrop-blur-sm ${
                  isWhite
                    ? 'bg-white/95 border-[#0E7490]/50 text-[#0F172A]'
                    : 'bg-[#0B1115]/95 border-[#2BB3C0]/55 text-[#E2EBEE]'
                }`}
              >
                <button
                  type="button"
                  title={tVis('visual:freeformCanvas.drawMagneticArrowFromThis')}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const startPt = getCardPortPosition(selCard, 'right');
                    setConnectingDraft({
                      fromItemId: selCard.id,
                      fromPort: 'right',
                      startPt,
                      cursorPt: startPt,
                      hoverTargetId: null,
                      hoverTargetPort: null,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded hover:bg-[#13222B] hover:text-[#2BB3C0] cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span>Link</span>
                </button>
                <button
                  type="button"
                  title={tVis('visual:freeformCanvas.duplicateCardCmdCtrlD')}
                  onClick={() => handleDuplicateCard(selCard)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded hover:bg-[#13222B] hover:text-[#38bdf8] cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  <span>{tVis('visual:freeformCanvas.copy')}</span>
                </button>
                <button
                  type="button"
                  title={tVis('visual:freeformCanvas.editCardSpecsInInspector')}
                  onClick={() => {
                    onSelectCard(selCard.id);
                    if (onOpenInspectorWithTab) {
                      onOpenInspectorWithTab('specs');
                    } else if (!inspectorOpen) {
                      onToggleInspector();
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded hover:bg-[#13222B] hover:text-[#2BB3C0] cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span>{tVis('visual:freeformCanvas.specs')}</span>
                </button>
                {onPromoteCardToTimelineCue && (
                  <button
                    type="button"
                    title={tVis('visual:freeformCanvas.pinToShootTimeline')}
                    onClick={() => onPromoteCardToTimelineCue(selCard)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded hover:bg-[#13222B] hover:text-[#34D399] cursor-pointer whitespace-nowrap"
                  >
                    <Pin className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                    <span>{tVis('visual:freeformCanvas.cue')}</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label={tVis('visual:freeformCanvas.deleteSelectedCard')}
                  title={tVis('visual:freeformCanvas.deleteCardDel')}
                  onClick={() => {
                    const nextItems = items.filter((it) => it.id !== selCard.id);
                    const nextDrawings = drawings.filter(
                      (d) => d.fromItemId !== selCard.id && d.toItemId !== selCard.id
                    );
                    commitChange(nextItems, nextDrawings);
                    setSelectedItemIds([]);
                    onSelectCard(null);
                  }}
                  className="p-1 text-[#7D939E] hover:text-[#F87171] rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })()}

        {/* Connector Popover Inspector */}
        {selectedConnector && selectedConnectorGeo && (
          <div
            data-testid="connector-editor-popover"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: Math.min(520, Math.max(16, selectedConnectorGeo.midPoint.x * zoom + pan.x - 130)),
              top: Math.max(12, Math.min(440, selectedConnectorGeo.midPoint.y * zoom + pan.y - 72)),
            }}
            className={`absolute z-50 border rounded-md p-2 shadow-2xl flex flex-wrap items-center gap-1.5 ${
              isWhite
                ? 'bg-white border-[#0E7490]'
                : 'bg-[#0B1115] border-[#2BB3C0]'
            }`}
          >
            <input
              type="text"
              aria-label={tVis('visual:freeformCanvas.connectorTransitionLabel')}
              value={selectedConnector.arrowLabel || ''}
              onChange={(e) =>
                updateConnector(selectedConnector.id, { arrowLabel: e.target.value })
              }
              placeholder={tVis('visual:freeformCanvas.transitionLabelEGMatch')}
              className={`w-40 px-2 py-1 text-xs border rounded focus:outline-none focus:border-[#2BB3C0] ${
                isWhite
                  ? 'text-[#0F172A] bg-[#F8FAFC] border-[#CBD5E1]'
                  : 'text-[#F1F5F6] bg-[#070B0E] border-[#24353F]'
              }`}
            />
            <div className="w-28 shrink-0">
              <ObsidianSelect
                size="sm"
                ariaLabel={tVis('visual:ariaLabels.connectorRoutingStyle')}
                value={selectedConnector.lineStyle || 'curved'}
                onChange={(val) =>
                  updateConnector(selectedConnector.id, {
                    lineStyle: val as ConnectorLineStyle,
                  })
                }
                options={[
                  { value: 'curved', label: 'Curved' },
                  { value: 'elbow', label: 'Elbow' },
                  { value: 'dashed', label: 'Dashed' },
                ]}
              />
            </div>
            {selectedConnector.fromItemId && selectedConnector.toItemId && (
              <button
                type="button"
                aria-label={tVis('visual:freeformCanvas.swapConnectorDirection')}
                title={tVis('visual:freeformCanvas.swapConnectorDirection')}
                onClick={() =>
                  updateConnector(selectedConnector.id, {
                    fromItemId: selectedConnector.toItemId,
                    toItemId: selectedConnector.fromItemId,
                    fromPort: selectedConnector.toPort,
                    toPort: selectedConnector.fromPort,
                  })
                }
                className={`p-1.5 border rounded cursor-pointer ${
                  isWhite
                    ? 'text-[#334155] hover:text-[#0E7490] bg-[#F8FAFC] border-[#CBD5E1]'
                    : 'text-[#D7E2E7] hover:text-[#2BB3C0] bg-[#0D1418] border-[#24353F]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label={tVis('visual:freeformCanvas.deleteSelectedConnector')}
              onClick={() => {
                commitChange(
                  items,
                  drawings.filter((d) => d.id !== selectedConnector.id)
                );
                setSelectedConnectorId(null);
              }}
              className={`p-1.5 border rounded cursor-pointer ${
                isWhite
                  ? 'text-[#DC2626] hover:bg-[#FEF2F2] border-[#FCA5A5]'
                  : 'text-[#FCA5A5] hover:bg-[#1F1215] border-[#F87171]/40'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Inline Text Callout Input Popover */}
        {pendingCalloutPos && (
          <form
            onSubmit={handleConfirmCallout}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: Math.min(320, Math.max(12, pendingCalloutPos.x * zoom + pan.x)),
              top: Math.min(440, Math.max(12, pendingCalloutPos.y * zoom + pan.y)),
            }}
            className={`absolute z-50 border border-[#38bdf8] rounded-md p-2 shadow-2xl flex items-center gap-1.5 ${
              isWhite ? 'bg-white' : 'bg-[#0D1418]'
            }`}
          >
            <input
              type="text"
              autoFocus
              aria-label={tVis('visual:freeformCanvas.canvasCalloutLabel')}
              value={calloutDraftText}
              onChange={(e) => setCalloutDraftText(e.target.value)}
              placeholder={tVis('visual:freeformCanvas.eGWhipPanRight')}
              className={`px-2 py-1 text-xs border rounded focus:outline-none focus:border-[#2BB3C0] ${
                isWhite
                  ? 'text-[#0F172A] bg-[#F8FAFC] border-[#CBD5E1]'
                  : 'text-[#F1F5F6] bg-[#070B0E] border-[#24353F]'
              }`}
            />
            <button
              type="submit"
              className="px-2 py-1 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] rounded cursor-pointer"
            >{tVis('visual:freeformCanvas.pin')}</button>
          </form>
        )}

        {/* Right-Click Spatial Context Menu */}
        {contextMenu && (() => {
          const targetCard = contextMenu.targetCardId
            ? itemsById.get(contextMenu.targetCardId) ?? null
            : null;
          const menuPos = clampContextMenuPosition(
            contextMenu.localX,
            contextMenu.localY,
            284,
            targetCard ? 410 : 415,
            viewportSize.width,
            viewportSize.height
          );
          const menuShellClass = isWhite
            ? 'bg-white border-[#CBD5E1] text-[#0F172A] shadow-2xl'
            : 'bg-[#0B1115] border-[#24353F] text-[#F1F5F6] shadow-2xl';
          const menuSubLabelClass = isWhite
            ? 'text-[10px] font-mono uppercase tracking-wider text-[#64748B]'
            : 'text-[10px] font-mono uppercase tracking-wider text-[#7D939E]';
          const menuBtnClass = isWhite
            ? 'text-left text-xs px-2 py-1.5 rounded hover:bg-[#F1F5F9] text-[#0F172A] flex items-center gap-2 cursor-pointer transition-colors'
            : 'text-left text-xs px-2 py-1.5 rounded hover:bg-[#13222B] text-[#E2EBEE] flex items-center gap-2 cursor-pointer transition-colors';
          const chipBtnClass = isWhite
            ? 'px-2 py-1 text-[11px] font-medium rounded border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#E2E8F0] text-[#0F172A] cursor-pointer'
            : 'px-2 py-1 text-[11px] font-medium rounded border border-[#24353F] bg-[#0D1418] hover:border-[#2BB3C0] text-[#E2EBEE] cursor-pointer';
          const dividerClass = isWhite ? 'border-t border-[#E2E8F0] my-1.5' : 'border-t border-[#1A2830] my-1.5';

          return (
            <div
              role="menu"
              aria-label={targetCard ? tVis('visual:auto.cardOptionsMenu') : tVis('visual:auto.boardToolsMenu')}
              data-testid="canvas-context-menu"
              onPointerDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              style={{ left: menuPos.x, top: menuPos.y, width: 284 }}
              className={`absolute z-50 rounded-lg border p-2.5 space-y-1.5 max-h-[calc(100%-20px)] overflow-y-auto ${menuShellClass}`}
            >
              {targetCard ? (
                <>
                  <div className="flex items-center justify-between gap-2 px-1 pb-1">
                    <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.cardOptions')}</span>
                    <span className="text-[11px] font-semibold truncate max-w-[140px]">
                      {targetCard.title}
                    </span>
                  </div>
                  <div className={dividerClass} />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSelectedItemIds([targetCard.id]);
                      onSelectCard(targetCard.id);
                      if (!inspectorOpen) onToggleInspector();
                      setContextMenu(null);
                    }}
                    className={`w-full ${menuBtnClass}`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                    <span>{tVis('visual:freeformCanvas.editSpecsInInspector')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleDuplicateCard(targetCard);
                      setContextMenu(null);
                    }}
                    className={`w-full ${menuBtnClass}`}
                  >
                    <Copy className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                    <span>{tVis('visual:freeformCanvas.duplicateCard')}</span>
                  </button>

                  <div className={dividerClass} />
                  <div className="px-1 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.cardSize')}</span>
                      <span className="text-[10px] font-mono tabular-nums opacity-75">
                        {targetCard.width}×{getCardVisualHeight(targetCard)}{tVis('visual:freeformCanvas.px')}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { label: 'Compact', w: 192, h: 136 },
                          { label: 'Default', w: 232, h: 165 },
                          { label: 'Wide', w: 320, h: 185 },
                          { label: 'Poster', w: 384, h: 310 },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            const sized = clampCardSize(preset.w, preset.h);
                            commitChange(
                              items.map((it) =>
                                it.id === targetCard.id
                                  ? { ...it, width: sized.width, height: sized.height }
                                  : it
                              ),
                              drawings
                            );
                            setContextMenu(null);
                          }}
                          className={chipBtnClass}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const sized = clampCardSize(
                            targetCard.width + 24,
                            getCardVisualHeight(targetCard) + 24
                          );
                          commitChange(
                            items.map((it) =>
                              it.id === targetCard.id
                                ? { ...it, width: sized.width, height: sized.height }
                                : it
                            ),
                            drawings
                          );
                          setContextMenu(null);
                        }}
                        className={chipBtnClass}
                      >{tVis('visual:freeformCanvas.k24pxLarger')}</button>
                      <button
                        type="button"
                        onClick={() => {
                          const sized = clampCardSize(
                            targetCard.width - 24,
                            getCardVisualHeight(targetCard) - 24
                          );
                          commitChange(
                            items.map((it) =>
                              it.id === targetCard.id
                                ? { ...it, width: sized.width, height: sized.height }
                                : it
                            ),
                            drawings
                          );
                          setContextMenu(null);
                        }}
                        className={chipBtnClass}
                      >{tVis('visual:freeformCanvas.k24pxSmaller')}</button>
                    </div>
                  </div>

                  <div className={dividerClass} />
                  <div className="px-1 space-y-1">
                    <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.assignBeatTag')}</span>
                    <div className="flex flex-wrap gap-1">
                      {STORYBOARD_LANES.map((lane) => (
                        <button
                          key={lane.id}
                          type="button"
                          onClick={() => {
                            commitChange(
                              items.map((it) =>
                                it.id === targetCard.id ? { ...it, lane: lane.id } : it
                              ),
                              drawings
                            );
                            setContextMenu(null);
                          }}
                          className={`${chipBtnClass} inline-flex items-center gap-1`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: lane.accentColor }}
                            aria-hidden="true"
                          />
                          {lane.title.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={dividerClass} />
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const maxZ = items.reduce((m, it) => Math.max(m, it.zIndex || 1), 1);
                        commitChange(
                          items.map((it) =>
                            it.id === targetCard.id ? { ...it, zIndex: maxZ + 1 } : it
                          ),
                          drawings
                        );
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.front')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const minZ = items.reduce((m, it) => Math.min(m, it.zIndex || 1), 1);
                        commitChange(
                          items.map((it) =>
                            it.id === targetCard.id
                              ? { ...it, zIndex: Math.max(1, minZ - 1) }
                              : it
                          ),
                          drawings
                        );
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.back')}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const nextItems = items.filter((it) => it.id !== targetCard.id);
                      const nextDrawings = drawings.filter(
                        (d) => d.fromItemId !== targetCard.id && d.toItemId !== targetCard.id
                      );
                      commitChange(nextItems, nextDrawings);
                      setSelectedItemIds((prev) => prev.filter((id) => id !== targetCard.id));
                      if (selectedCardId === targetCard.id) onSelectCard(null);
                      setContextMenu(null);
                    }}
                    className={`w-full text-left text-xs px-2 py-1.5 rounded flex items-center gap-2 cursor-pointer ${
                      isWhite
                        ? 'text-[#DC2626] hover:bg-[#FEF2F2]'
                        : 'text-[#FCA5A5] hover:bg-[#1F1215]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tVis('visual:freeformCanvas.deleteCard')}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="px-1">
                    <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.createAtCursor')}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      data-testid="ctx-add-memo-btn"
                      onClick={() => {
                        handleAddCard('memo', contextMenu.worldPt);
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <StickyNote className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.memo')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="ctx-add-cue-btn"
                      onClick={() => {
                        handleAddCard('cue-card', contextMenu.worldPt);
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <Clock className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.shotCue')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleAddCard('checklist', contextMenu.worldPt);
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.checklist')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingCalloutPos(contextMenu.worldPt);
                        setCalloutDraftText('');
                        setContextMenu(null);
                      }}
                      className={menuBtnClass}
                    >
                      <TypeIcon className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.callout')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pendingUploadWorldSpotRef.current = contextMenu.worldPt;
                        setContextMenu(null);
                        fileInputRef.current?.click();
                      }}
                      className={`col-span-2 ${menuBtnClass}`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                      <span>{tVis('visual:freeformCanvas.uploadImageHere')}</span>
                    </button>
                  </div>

                  <div className={dividerClass} />
                  <div className="px-1 space-y-1">
                    <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.tools')}</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'select', label: 'Select' },
                          { id: 'pan', label: 'Pan' },
                          { id: 'arrow', label: 'Arrow' },
                          { id: 'pen', label: 'Pen' },
                          { id: 'highlighter', label: 'Highlight' },
                          { id: 'rect', label: 'Box' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setMode(t.id);
                            setContextMenu(null);
                          }}
                          className={`${chipBtnClass} ${
                            mode === t.id ? 'border-[#2BB3C0] text-[#2BB3C0]' : ''
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={dividerClass} />
                  <div className="px-1 space-y-1">
                    <span className={menuSubLabelClass}>{tVis('visual:freeformCanvas.boardAmpView')}</span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleFitView();
                          setContextMenu(null);
                        }}
                        className={menuBtnClass}
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        <span>{tVis('visual:freeformCanvas.fitAll')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleZoomStep(1);
                          setContextMenu(null);
                        }}
                        className={menuBtnClass}
                      >
                        <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{tVis('visual:freeformCanvas.zoom100')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleTidyGrid();
                          setContextMenu(null);
                        }}
                        className={menuBtnClass}
                      >
                        <LayoutGrid className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        <span>{tVis('visual:freeformCanvas.tidyGrid')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isOrganizingAi || items.length === 0}
                        onClick={() => {
                          onAiAutoOrganize();
                          setContextMenu(null);
                        }}
                        className={`${menuBtnClass} disabled:opacity-45`}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                        <span>{tVis('visual:freeformCanvas.aiOrganize')}</span>
                      </button>
                      {onToggleBoardTheme && (
                        <button
                          type="button"
                          data-testid="ctx-toggle-theme-btn"
                          onClick={() => {
                            onToggleBoardTheme();
                            setContextMenu(null);
                          }}
                          className={menuBtnClass}
                        >
                          {isWhite ? (
                            <Moon className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
                          ) : (
                            <Sun className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
                          )}
                          <span>{isWhite ? tVis('visual:auto.blackBoard') : tVis('visual:auto.whiteBoard')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowBeatFilters((prev) => !prev);
                          setContextMenu(null);
                        }}
                        className={menuBtnClass}
                      >
                        <Tag className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        <span>{showBeatFilters ? tVis('visual:auto.hideBeats') : tVis('visual:auto.showBeats')}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* Touch Long-Press Visual Ring & Stage Prompt (1s Select/Drag -> 3s Tools Menu) */}
        {touchHoldVisual && (() => {
          const prog = computeTouchHoldProgress(touchHoldVisual.elapsedMs);
          const isSelectReady = touchHoldVisual.stage === 'select-ready';
          const ringRadius = 15;
          const circumference = 2 * Math.PI * ringRadius;
          const activeRatio = isSelectReady ? prog.menuProgress : prog.selectProgress;
          const dashOffset = circumference * (1 - activeRatio);
          const labelX = Math.max(
            12,
            Math.min(viewportSize.width - 248, touchHoldVisual.localX - 118)
          );
          const labelY = Math.max(12, touchHoldVisual.localY - 66);

          return (
            <div
              data-testid="touch-hold-indicator"
              data-touch-stage={touchHoldVisual.stage}
              style={{ left: labelX, top: labelY }}
              className={`absolute z-50 pointer-events-none flex items-center gap-2 px-2.5 py-1.5 rounded-lg border shadow-2xl ${
                isWhite
                  ? isSelectReady
                    ? 'bg-white/95 border-[#38bdf8] text-[#0F172A]'
                    : 'bg-white/95 border-[#0E7490] text-[#0F172A]'
                  : isSelectReady
                    ? 'bg-[#0B1115]/95 border-[#38bdf8] text-[#F1F5F6]'
                    : 'bg-[#0B1115]/95 border-[#2BB3C0] text-[#F1F5F6]'
              }`}
            >
              <svg width="34" height="34" viewBox="0 0 36 36" className="shrink-0 -rotate-90" aria-hidden="true">
                <circle
                  cx="18"
                  cy="18"
                  r={ringRadius}
                  fill="none"
                  stroke={isWhite ? '#E2E8F0' : '#1E2E37'}
                  strokeWidth="3"
                />
                <circle
                  cx="18"
                  cy="18"
                  r={ringRadius}
                  fill="none"
                  stroke={isSelectReady ? '#38bdf8' : isWhite ? '#0E7490' : '#2BB3C0'}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-semibold whitespace-nowrap">
                  {isSelectReady
                    ? touchHoldVisual.targetCardId
                      ? tVis('visual:auto.selectedDragToMove')
                      : tVis('visual:auto.selectReadyDragBox')
                    : tVis('visual:auto.hold1sToSelect')}
                </div>
                <div
                  className={`text-[10px] font-mono whitespace-nowrap ${
                    isWhite ? 'text-[#475569]' : 'text-[#8CA0AB]'
                  }`}
                >
                  {isSelectReady ? tVis('visual:auto.keepHolding3sForTools') : tVis('visual:auto.moveNowToPanBoard')}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Quiet Bottom Telemetry & Controls Hint */}
        <div className="absolute bottom-2 left-2 right-2 lg:left-16 flex items-end justify-between gap-3 pointer-events-none">
          <div className="flex flex-col items-start gap-1.5 min-w-0 shrink-0">
            <div
              data-testid="canvas-touch-hint"
              className={`px-2 py-0.5 border rounded text-[10px] font-mono leading-snug max-w-full lg:hidden [@media(max-height:500px)]:hidden ${
                isWhite
                  ? 'bg-white/92 border-[#CBD5E1] text-[#475569]'
                  : 'bg-[#090F13]/90 border-[#1E2E37] text-[#8CA0AB]'
              }`}
            >{tVis('visual:freeformCanvas.swipeToPanHold1s')}</div>
            <div
              data-testid="canvas-grid-telemetry"
              className={`px-2.5 py-1 [@media(max-height:500px)]:px-2 [@media(max-height:500px)]:py-0.5 [@media(max-height:500px)]:text-[10px] border rounded text-[11px] font-mono tabular-nums whitespace-nowrap ${
                isWhite
                  ? 'bg-white/92 border-[#CBD5E1] text-[#475569]'
                  : 'bg-[#090F13]/90 border-[#1E2E37] text-[#7D939E]'
              }`}
            >
              {items.length}{' '}{tVis('visual:freeformCanvas.cards')}{' '}{magneticConnectorCount}{' '}{tVis('visual:freeformCanvas.links')}{' '}
              {Math.round(viewportSize.width / zoom)}×{Math.round(viewportSize.height / zoom)}{tVis('visual:freeformCanvas.px')}</div>
          </div>
          <div
            className={`px-2.5 py-1 border rounded text-[11px] font-mono hidden lg:block [@media(max-height:500px)]:hidden min-w-0 truncate ${
              isWhite
                ? 'bg-white/92 border-[#CBD5E1] text-[#475569]'
                : 'bg-[#090F13]/90 border-[#1E2E37] text-[#7D939E]'
            }`}
          >{tVis('visual:freeformCanvas.doubleClickToAddMemo')}</div>
        </div>
      </div>

      {/* CapCut-Style Categorized Bottom Tool Dock */}
      {onSelectDockGroup && onCollapseDock && (
        <StudioBottomDock
          items={dockItems}
          activeGroup={activeDockGroup}
          onSelectGroup={onSelectDockGroup}
          onCollapse={onCollapseDock}
          testIdPrefix="storyboard-dock"
          isTallTray={isTallDockTray}
          onToggleTallTray={() => setIsTallDockTray((prev) => !prev)}
          traySubtitleOverride={
            activeDockGroup === 'card' && selectedCardTitle
              ? `Editing "${selectedCardTitle}"`
              : undefined
          }
        >
          {activeDockGroup === 'boards' && boardsDockPanel}
          {activeDockGroup === 'add' && (
            <StoryboardAddDockPanel
              onAddCard={(kind) => handleAddCard(kind)}
              onTriggerImageUpload={() => {
                pendingUploadWorldSpotRef.current = null;
                fileInputRef.current?.click();
              }}
              onActivateCalloutMode={() => {
                setMode('text');
                onCollapseDock();
              }}
            />
          )}
          {activeDockGroup === 'draw' && (
            <StoryboardDrawDockPanel
              mode={mode}
              onChangeMode={setMode}
              strokeColor={strokeColor}
              onChangeStrokeColor={setStrokeColor}
              activeSwatches={activeSwatches}
              drawingsCount={drawings.length}
              onClearDrawings={() => {
                commitChange(items, []);
                setSelectedConnectorId(null);
              }}
            />
          )}
          {activeDockGroup === 'layout' && (
            <StoryboardLayoutDockPanel
              itemsCount={items.length}
              isOrganizingAi={isOrganizingAi}
              snapToGrid={snapToGrid}
              zoom={zoom}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onTidyGrid={handleTidyGrid}
              onAiAutoOrganize={onAiAutoOrganize}
              onToggleSnapToGrid={() => setSnapToGrid((prev) => !prev)}
              onZoomStep={handleZoomStep}
              onFitView={handleFitView}
              onUndo={handleUndo}
              onRedo={handleRedo}
            />
          )}
          {activeDockGroup === 'beats' && (
            <StoryboardBeatsDockPanel
              items={items}
              beatFilter={beatFilter}
              beatCounts={beatCounts}
              visibleBeatMatchCount={visibleBeatMatchCount}
              onSelectBeatFilter={(nextBeat) => {
                setShowBeatFilters(true);
                setBeatFilter(nextBeat);
              }}
            />
          )}
          {activeDockGroup === 'card' && cardDockPanel}
          {activeDockGroup === 'refs' && refsDockPanel}
          {activeDockGroup === 'timeline' && timelineDockPanel}
          {activeDockGroup === 'view' && viewDockPanel}
        </StudioBottomDock>
      )}
    </div>
  );
};

