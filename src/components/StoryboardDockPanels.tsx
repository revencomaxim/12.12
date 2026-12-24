import React from 'react';
import { ObsidianSelect } from './ObsidianSelect';
import {
  ArrowUpRight,
  Check,
  CheckSquare,
  Circle,
  Clapperboard,
  Clock,
  Compass,
  Download,
  Eraser,
  Focus,
  Grid,
  Hand,
  Highlighter,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  Trash2,
  Type as TypeIcon,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CanvasBoardItem,
  CanvasDrawTool,
  ProductionBoard,
  ScriptBlueprint,
  StoryboardBeatLane,
} from '../types/script';
import {
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  STORYBOARD_LANES,
} from '../utils/storyboardCanvasUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type StoryboardCanvasMode = 'select' | 'pan' | CanvasDrawTool;

export interface StoryboardBoardsDockPanelProps {
  boards: ProductionBoard[];
  activeBoardId: string;
  boardSearch: string;
  onChangeBoardSearch: (q: string) => void;
  scripts: ScriptBlueprint[];
  scriptPickerId: string;
  onChangeScriptPickerId: (id: string) => void;
  onSelectBoard: (id: string) => void;
  onDeleteBoard: (board: ProductionBoard) => void;
  onCreateBlankBoard: () => void;
  onCreateFromPickedScript: () => void;
  onOpenSceneDirector?: () => void;
  payloadKb: number;
  maxPayloadKb: number;
}

export const StoryboardBoardsDockPanel: React.FC<StoryboardBoardsDockPanelProps> = ({
  boards,
  activeBoardId,
  boardSearch,
  onChangeBoardSearch,
  scripts,
  scriptPickerId,
  onChangeScriptPickerId,
  onSelectBoard,
  onDeleteBoard,
  onCreateBlankBoard,
  onCreateFromPickedScript,
  onOpenSceneDirector,
  payloadKb,
  maxPayloadKb,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  return (
    <div className="space-y-3" data-testid="storyboard-boards-dock-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px] max-w-[260px]">
          <Search
            className="w-3.5 h-3.5 text-[#6D828D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label={t('visual:storyboardDock.searchProductionBoards')}
            value={boardSearch}
            onChange={(e) => onChangeBoardSearch(e.target.value)}
            placeholder={t('visual:storyboardDock.searchBoards')}
            className="w-full min-h-[38px] sm:min-h-0 pl-8 pr-2.5 py-1.5 text-base sm:text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
          />
        </div>

        {scripts.length > 0 && (
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-[#070B0E] border border-[#1E2E37] rounded-md p-1 w-full sm:w-auto">
            <div className="flex-1 sm:flex-initial min-w-0 sm:w-[210px]">
              <ObsidianSelect
                ariaLabel={t('visual:ariaLabels.chooseScriptToGenerateStoryboardFrom')}
                size="sm"
                value={scriptPickerId}
                onChange={(nextVal) => onChangeScriptPickerId(nextVal)}
                options={scripts.map((s) => ({
                  value: s.id,
                  label: `${s.archived ? '[Archive] ' : ''}${s.title || 'Untitled Script'}`,
                }))}
              />
            </div>
            <button
              type="button"
              data-testid="generate-board-from-script-btn"
              onClick={onCreateFromPickedScript}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap shrink-0"
            >
              <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.buildFromScript')}</button>
          </div>
        )}

        <button
          type="button"
          data-testid="new-blank-board-btn"
          onClick={onCreateBlankBoard}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.blankBoard')}</button>

        {onOpenSceneDirector && (
          <button
            type="button"
            data-testid="storyboard-open-scenes-btn"
            onClick={onOpenSceneDirector}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#0D1418] hover:bg-[#162129] border border-[#2A3B45] hover:border-[#F1F5F6] rounded cursor-pointer whitespace-nowrap shrink-0"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.k3dSceneMap')}</button>
        )}

        <span
          title={t('visual:storyboardDock.syncedCloudBoardSizeBudget')}
          className={`ml-auto font-mono text-[11px] tabular-nums whitespace-nowrap ${
            payloadKb > maxPayloadKb * 0.85 ? 'text-[#7dd3fc]' : 'text-[#6D828D]'
          }`}
        >{t('visual:storyboardDock.sync')}{payloadKb}{t('visual:storyboardDock.kb')}{' '}{maxPayloadKb}{t('visual:storyboardDock.kb2')}</span>
      </div>

      {boards.length === 0 ? (
        <p className="py-4 text-xs text-[#7D939E] text-center border border-[#1A2830] rounded-md bg-[#070B0E]">{t('visual:storyboardDock.noBoardsMatchCreateA')}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {boards.map((board) => {
            const isSel = activeBoardId === board.id;
            const linksCount = board.drawings.filter(
              (d) => d.tool === 'arrow' && d.fromItemId && d.toItemId
            ).length;
            return (
              <div
                key={board.id}
                className={`flex items-start justify-between gap-2 p-2.5 rounded-md border transition-colors ${
                  isSel
                    ? 'bg-[#121F27] border-[#2BB3C0]/60'
                    : 'bg-[#070B0E] border-[#1B2A33] hover:border-[#2B404D]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectBoard(board.id)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="text-[10px] font-mono tabular-nums text-[#2BB3C0]">
                    {board.canvasItems.length}{' '}{t('visual:storyboardDock.cards')}{' '}{linksCount}{t('visual:storyboardDock.links')}</div>
                  <div
                    className={`text-xs leading-snug truncate mt-0.5 ${
                      isSel ? 'font-semibold text-[#F1F5F6]' : 'text-[#C2D0D7]'
                    }`}
                  >
                    {board.title}
                  </div>
                  {board.subtitle && (
                    <div className="text-[10px] text-[#6D828D] truncate mt-0.5">
                      {board.subtitle}
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={t('visual:auto.deleteBoard', { v1: board.title })}
                  onClick={() => onDeleteBoard(board)}
                  className="p-1 text-[#6D828D] hover:text-[#F87171] rounded cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface StoryboardAddDockPanelProps {
  onAddCard: (kind: 'memo' | 'cue-card' | 'checklist') => void;
  onTriggerImageUpload: () => void;
  onActivateCalloutMode: () => void;
}

export const StoryboardAddDockPanel: React.FC<StoryboardAddDockPanelProps> = ({
  onAddCard,
  onTriggerImageUpload,
  onActivateCalloutMode,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" data-testid="storyboard-add-dock-panel">
      <button
        type="button"
        data-testid="add-memo-btn"
        onClick={() => onAddCard('memo')}
        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#24353F] bg-[#0D1418] hover:border-[#38bdf8] hover:bg-[#141D22] text-left cursor-pointer transition-colors"
      >
        <span className="w-8 h-8 rounded-md bg-[#38bdf8]/15 text-[#38bdf8] flex items-center justify-center shrink-0">
          <StickyNote className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('visual:storyboardDock.memo')}</div>
          <div className="text-[10px] text-[#7D939E] truncate">{t('visual:storyboardDock.directorNote')}</div>
        </div>
      </button>

      <button
        type="button"
        data-testid="add-cue-card-btn"
        onClick={() => onAddCard('cue-card')}
        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#24353F] bg-[#0D1418] hover:border-[#2BB3C0] hover:bg-[#141D22] text-left cursor-pointer transition-colors"
      >
        <span className="w-8 h-8 rounded-md bg-[#2BB3C0]/15 text-[#2BB3C0] flex items-center justify-center shrink-0">
          <Clock className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('visual:storyboardDock.shotCue')}</div>
          <div className="text-[10px] text-[#7D939E] truncate">{t('visual:storyboardDock.lensAmpTiming')}</div>
        </div>
      </button>

      <button
        type="button"
        data-testid="add-checklist-btn"
        onClick={() => onAddCard('checklist')}
        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#24353F] bg-[#0D1418] hover:border-[#34D399] hover:bg-[#141D22] text-left cursor-pointer transition-colors"
      >
        <span className="w-8 h-8 rounded-md bg-[#34D399]/15 text-[#34D399] flex items-center justify-center shrink-0">
          <CheckSquare className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('visual:storyboardDock.checklist')}</div>
          <div className="text-[10px] text-[#7D939E] truncate">{t('visual:storyboardDock.shootPrep')}</div>
        </div>
      </button>

      <button
        type="button"
        data-testid="add-image-card-btn"
        onClick={onTriggerImageUpload}
        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#24353F] bg-[#0D1418] hover:border-[#38BDF8] hover:bg-[#141D22] text-left cursor-pointer transition-colors"
      >
        <span className="w-8 h-8 rounded-md bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('visual:storyboardDock.photo')}</div>
          <div className="text-[10px] text-[#7D939E] truncate">{t('visual:storyboardDock.uploadStill')}</div>
        </div>
      </button>

      <button
        type="button"
        data-testid="add-callout-btn"
        onClick={onActivateCalloutMode}
        className="col-span-2 sm:col-span-1 flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#24353F] bg-[#0D1418] hover:border-[#7dd3fc] hover:bg-[#141D22] text-left cursor-pointer transition-colors"
      >
        <span className="w-8 h-8 rounded-md bg-[#7dd3fc]/15 text-[#7dd3fc] flex items-center justify-center shrink-0">
          <TypeIcon className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">{t('visual:storyboardDock.callout')}</div>
          <div className="text-[10px] text-[#7D939E] truncate">{t('visual:storyboardDock.pinTextTag')}</div>
        </div>
      </button>
    </div>
  );
};

interface StoryboardDrawDockPanelProps {
  mode: StoryboardCanvasMode;
  onChangeMode: (mode: StoryboardCanvasMode) => void;
  strokeColor: string;
  onChangeStrokeColor: (hex: string) => void;
  activeSwatches: string[];
  drawingsCount: number;
  onClearDrawings: () => void;
}

export const StoryboardDrawDockPanel: React.FC<StoryboardDrawDockPanelProps> = ({
  mode,
  onChangeMode,
  strokeColor,
  onChangeStrokeColor,
  activeSwatches,
  drawingsCount,
  onClearDrawings,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const tools: Array<{
    id: StoryboardCanvasMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'pan', label: 'Pan', icon: Hand },
    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
    { id: 'pen', label: 'Pen', icon: PenTool },
    { id: 'highlighter', label: 'Highlight', icon: Highlighter },
    { id: 'rect', label: 'Box', icon: Square },
    { id: 'circle', label: 'Circle', icon: Circle },
    { id: 'text', label: 'Callout', icon: TypeIcon },
  ];

  return (
    <div className="space-y-3" data-testid="storyboard-draw-dock-panel">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="toolbar"
        aria-label={t('visual:storyboardDock.canvasDrawingTools')}
      >
        {tools.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            aria-label={label}
            onClick={() => onChangeMode(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              mode === id
                ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                : 'bg-[#0D1418] text-[#C2D0D7] border-[#24353F] hover:text-[#F1F5F6] hover:border-[#2BB3C0]/60'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#18252D]">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:storyboardDock.inkColor')}</span>
          <div className="flex items-center gap-2 px-2 py-1 bg-[#070B0E] border border-[#1E2E37] rounded-md">
            {activeSwatches.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={t('visual:auto.selectInkColor', { v1: hex })}
                onClick={() => onChangeStrokeColor(hex)}
                className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                  strokeColor.toUpperCase() === hex.toUpperCase()
                    ? 'ring-2 ring-white scale-110'
                    : 'opacity-85 hover:opacity-100'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <button
          type="button"
          aria-label={t('visual:storyboardDock.clearCanvasConnectorsAndDrawings')}
          disabled={drawingsCount === 0}
          onClick={onClearDrawings}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FCA5A5] bg-[#1F1215] hover:bg-[#2B171B] border border-[#F87171]/35 rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap"
        >
          <Eraser className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.clearInkAmpLinks')}{drawingsCount})
        </button>
      </div>
    </div>
  );
};

interface StoryboardLayoutDockPanelProps {
  itemsCount: number;
  isOrganizingAi: boolean;
  snapToGrid: boolean;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  onTidyGrid: () => void;
  onAiAutoOrganize: () => void;
  onToggleSnapToGrid: () => void;
  onZoomStep: (nextZoom: number) => void;
  onFitView: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const StoryboardLayoutDockPanel: React.FC<StoryboardLayoutDockPanelProps> = ({
  itemsCount,
  isOrganizingAi,
  snapToGrid,
  zoom,
  canUndo,
  canRedo,
  onTidyGrid,
  onAiAutoOrganize,
  onToggleSnapToGrid,
  onZoomStep,
  onFitView,
  onUndo,
  onRedo,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="storyboard-layout-dock-panel">
      <button
        type="button"
        data-testid="tidy-grid-btn"
        onClick={onTidyGrid}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer whitespace-nowrap"
      >
        <LayoutGrid className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />{t('visual:storyboardDock.tidyGrid')}</button>

      <button
        type="button"
        data-testid="ai-auto-organize-btn"
        disabled={isOrganizingAi || itemsCount === 0}
        onClick={onAiAutoOrganize}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
      >
        {isOrganizingAi ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        <span>{isOrganizingAi ? 'Organizing...' : t('visual:freeformCanvas.aiAutoOrganize')}</span>
      </button>

      <button
        type="button"
        aria-pressed={snapToGrid}
        aria-label={t('visual:storyboardDock.toggleGridSnap')}
        onClick={onToggleSnapToGrid}
        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
          snapToGrid
            ? 'bg-[#10242A] text-[#2BB3C0] border-[#2BB3C0]/55'
            : 'bg-[#0D1418] text-[#A2B3BC] border-[#24353F] hover:text-[#F1F5F6]'
        }`}
      >
        <Grid className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.snap')}{snapToGrid ? 'On' : t('visual:auto.off')}
      </button>

      <div className="flex items-center gap-1 px-1.5 py-1 bg-[#070B0E] border border-[#1E2E37] rounded-md">
        <button
          type="button"
          data-testid="zoom-out-btn"
          aria-label={t('visual:storyboardDock.zoomOut')}
          onClick={() =>
            onZoomStep(zoom <= 0.5 ? Math.max(MIN_CANVAS_ZOOM, zoom - 0.1) : zoom - 0.15)
          }
          className="p-1.5 text-[#A2B3BC] hover:text-[#F1F5F6] rounded cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid="zoom-reset-btn"
          title={t('visual:storyboardDock.resetZoomTo100')}
          onClick={() => onZoomStep(1)}
          className="text-xs font-mono tabular-nums w-12 text-center text-[#E2EBEE] hover:text-[#2BB3C0] cursor-pointer"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          data-testid="zoom-in-btn"
          aria-label={t('visual:storyboardDock.zoomIn')}
          onClick={() =>
            onZoomStep(zoom < 0.5 ? zoom + 0.1 : Math.min(MAX_CANVAS_ZOOM, zoom + 0.2))
          }
          className="p-1.5 text-[#A2B3BC] hover:text-[#F1F5F6] rounded cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid="zoom-fit-btn"
          aria-label={t('visual:storyboardDock.fitAllCardsInsideCanvas')}
          onClick={onFitView}
          className="px-2 py-1 text-[11px] font-mono text-[#2BB3C0] hover:bg-[#13222B] rounded cursor-pointer whitespace-nowrap"
        >{t('visual:storyboardDock.fitAll')}</button>
      </div>

      <div className="flex items-center gap-1 ml-auto">
        <button
          type="button"
          aria-label={t('visual:storyboardDock.undoCanvasChange')}
          disabled={!canUndo}
          onClick={onUndo}
          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-[#C2D0D7] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap"
        >
          <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.undo')}</button>
        <button
          type="button"
          aria-label={t('visual:storyboardDock.redoCanvasChange')}
          disabled={!canRedo}
          onClick={onRedo}
          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-[#C2D0D7] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap"
        >
          <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />{t('visual:storyboardDock.redo')}</button>
      </div>
    </div>
  );
};

interface StoryboardBeatsDockPanelProps {
  items: CanvasBoardItem[];
  beatFilter: 'all' | StoryboardBeatLane;
  beatCounts: Map<StoryboardBeatLane, number>;
  visibleBeatMatchCount: number;
  onSelectBeatFilter: (beat: 'all' | StoryboardBeatLane) => void;
}

export const StoryboardBeatsDockPanel: React.FC<StoryboardBeatsDockPanelProps> = ({
  items,
  beatFilter,
  beatCounts,
  visibleBeatMatchCount,
  onSelectBeatFilter,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  return (
    <div className="space-y-2.5" data-testid="beat-filters-bar">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="beat-filter-all"
          onClick={() => onSelectBeatFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap transition-colors ${
            beatFilter === 'all'
              ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
              : 'bg-[#0D1418] text-[#A2B3BC] border-[#24353F] hover:text-[#F1F5F6]'
          }`}
        >{t('visual:storyboardDock.allBeats')}{items.length})
        </button>
        {STORYBOARD_LANES.map((lane) => {
          const count = beatCounts.get(lane.id) || 0;
          const active = beatFilter === lane.id;
          return (
            <button
              key={lane.id}
              type="button"
              data-testid={`beat-filter-${lane.id}`}
              onClick={() => onSelectBeatFilter(lane.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#13222B] text-[#F1F5F6] border-[#2BB3C0]'
                  : 'bg-[#0D1418] text-[#A2B3BC] border-[#24353F] hover:text-[#F1F5F6]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: lane.accentColor }}
                aria-hidden="true"
              />
              <span>
                {lane.indexLabel} {lane.title}
              </span>
              <span className="font-mono opacity-75">({count})</span>
            </button>
          );
        })}
        {(beatCounts.get('unsorted') || 0) > 0 && (
          <button
            type="button"
            data-testid="beat-filter-unsorted"
            onClick={() => onSelectBeatFilter('unsorted')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap transition-colors ${
              beatFilter === 'unsorted'
                ? 'bg-[#13222B] text-[#F1F5F6] border-[#2BB3C0]'
                : 'bg-[#0D1418] text-[#A2B3BC] border-[#24353F] hover:text-[#F1F5F6]'
            }`}
          >{t('visual:storyboardDock.unassigned')}{beatCounts.get('unsorted') || 0})
          </button>
        )}
      </div>

      <p className="text-[11px] font-mono text-[#7D939E]">
        {beatFilter === 'all'
          ? t('visual:auto.showingAllStoryBeatsOn')
          : t('visual:auto.highlightingMatchingCardsNewCards', { v1: visibleBeatMatchCount, v2: beatFilter })}
      </p>
    </div>
  );
};

interface StoryboardViewDockPanelProps {
  boardTheme: 'dark' | 'white';
  focusMode: boolean;
  isNativeFullscreen: boolean;
  isExportingPng: boolean;
  exportSuccess: boolean;
  subtitle: string;
  onChangeSubtitle: (val: string) => void;
  onToggleBoardTheme: () => void;
  onToggleFocusMode: () => void;
  onToggleNativeFullscreen: () => void;
  onExportPng: () => void;
  onExportNle?: (format: 'fcpxml' | 'edl' | 'srt') => void;
  onCopyShotList?: () => void;
}

export const StoryboardViewDockPanel: React.FC<StoryboardViewDockPanelProps> = ({
  boardTheme,
  focusMode,
  isNativeFullscreen,
  isExportingPng,
  exportSuccess,
  subtitle,
  onChangeSubtitle,
  onToggleBoardTheme,
  onToggleFocusMode,
  onToggleNativeFullscreen,
  onExportPng,
  onExportNle,
  onCopyShotList,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const isWhite = boardTheme === 'white';

  return (
    <div className="space-y-3" data-testid="storyboard-view-dock-panel">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="canvas-theme-toggle-btn"
          aria-pressed={isWhite}
          aria-label={t('visual:auto.switchStoryboardToMode', { v1: isWhite ? 'Black' : 'White' })}
          onClick={onToggleBoardTheme}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F1F5F6] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#7dd3fc]/60 rounded-md cursor-pointer whitespace-nowrap"
        >
          {isWhite ? (
            <Moon className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
          )}
          <span>{isWhite ? t('visual:auto.darkBoard') : t('visual:auto.whiteBoard')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleFocusMode}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#38bdf8]/60 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Focus className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
          <span>{focusMode ? t('visual:storyboardStudio.exitFocusF') : t('visual:auto.focusModeF')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleNativeFullscreen}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0]/60 rounded-md cursor-pointer whitespace-nowrap"
        >
          {isNativeFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
          )}
          <span>{isNativeFullscreen ? t('visual:auto.exitFullscreen') : t('visual:auto.fullscreen')}</span>
        </button>

        {onCopyShotList && (
          <button
            type="button"
            data-testid="dock-copy-shotlist-btn"
            onClick={onCopyShotList}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer whitespace-nowrap"
          >
            <CheckSquare className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{t('visual:storyboardDock.copySheet')}</span>
          </button>
        )}

        {onExportNle && (
          <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-[#070B0E] border border-[#1E2E37]">
            {(['srt', 'edl', 'fcpxml'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                data-testid={`dock-export-${fmt}-btn`}
                onClick={() => onExportNle(fmt)}
                className="px-2.5 py-1.5 text-[11px] font-mono uppercase text-[#7DE3ED] hover:bg-[#13222B] rounded cursor-pointer whitespace-nowrap"
              >
                .{fmt}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          disabled={isExportingPng}
          onClick={onExportPng}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap sm:ml-auto"
        >
          {isExportingPng ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : exportSuccess ? (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{exportSuccess ? t('visual:auto.shootSheetSaved') : t('visual:storyStudio.exportPng')}</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <label
          htmlFor="storyboard-subtitle-dock-input"
          className="text-[11px] font-mono uppercase tracking-wider text-[#7D939E] whitespace-nowrap"
        >{t('visual:storyboardDock.lookNotes')}</label>
        <input
          id="storyboard-subtitle-dock-input"
          type="text"
          aria-label={t('visual:storyboardDock.productionBoardSubtitle')}
          value={subtitle}
          onChange={(e) => onChangeSubtitle(e.target.value)}
          placeholder={t('visual:storyboardDock.projectSubtitleCameraPackageOr')}
          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-[#E2EBEE] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
        />
      </div>
    </div>
  );
};
