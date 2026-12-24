import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ObsidianSelect } from './ObsidianSelect';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import {
  Check,
  Clapperboard,
  Columns2,
  Download,
  FileText,
  Film,
  Focus,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  CanvasBoardItem,
  ProductionBoard,
  ScriptBlueprint,
  StoryboardFrame,
  TimelineCuePoint,
} from '../types/script';
import {
  BOARD_PAYLOAD_SAFE_MAX_BYTES,
  createCanvasCardsFromFrames,
  estimateBoardPayloadBytes,
  sanitizeProductionBoardForSync,
} from '../utils/storyboardUtils';
import { exportProductionBoardPng } from '../utils/storyboardExport';
import {
  buildNleProjectFromStoryboard,
  generateEdl,
  generateFcpxml,
  generateSrt,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import { supportsFcpxmlExport } from '../utils/gravityPromptUtils';
import type { CreatorGearFormat } from '../types/creatorPersonalization';
import { ProductionFreeformCanvas, type StoryboardBoardTheme } from './ProductionFreeformCanvas';
import { StoryboardTimelineBar } from './StoryboardTimelineBar';
import { StoryboardSequenceGrid } from './StoryboardSequenceGrid';
import { ConfirmDialog } from './ConfirmDialog';
import { ShotDeckReferenceDrawer, type InspectorDrawerTab } from './ShotDeckReferenceDrawer';
import {
  StoryboardBoardsDockPanel,
  StoryboardViewDockPanel,
} from './StoryboardDockPanels';
import {
  buildShotDeckPlateSvgDataUrl,
  type ShotDeckReferencePlate,
} from '../utils/shotDeckReferences';
import {
  applyAiOrganizePlan,
  findNextFreeGridSpot,
} from '../utils/storyboardCanvasUtils';
import {
  toggleDockGroup,
  type StoryboardDockGroupId,
} from '../utils/studioDockUtils';
import {
  DEFAULT_VIDEO_TAXONOMY_UI_STATE,
  type VideoTaxonomyUiState,
} from '../constants/videoTaxonomy';
import {
  VideoTaxonomySelectorBar,
  toTaxonomyRequestPayload,
} from './VideoTaxonomySelectorBar';
import { MatchedSfxPackBar } from './MatchedSfxPackBar';
import { AttachedVisualNotesStrip } from './AttachedVisualNotesStrip';
import {
  STORYBOARD_QUICK_TEMPLATES,
  applyStoryboardTemplate,
  buildStoryboardShotListText,
  computeStoryboardReadiness,
  type StoryboardTemplateId,
} from '../utils/visualPrepTemplates';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

interface StoryboardStudioViewProps {
  boards: ProductionBoard[];
  activeBoardId: string;
  scripts: ScriptBlueprint[];
  ultraEcoMode?: boolean;
  onSelectBoard: (boardId: string) => void;
  onSaveBoard: (board: ProductionBoard) => void;
  onDeleteBoard: (boardId: string) => void;
  onCreateBlankBoard: () => void;
  onGenerateBoardFromScript: (script: ScriptBlueprint) => void;
  onOpenLinkedScript?: (scriptId: string) => void;
  onOpenSceneDirector?: () => void;
  onCreateScriptInStudio?: () => void;
  editingSoftware?: string;
  gearFormat?: Partial<CreatorGearFormat>;
  onOpenSfxVault?: () => void;
  activeProfileId?: string;
  imageNotesRefreshKey?: number;
  onOpenImageNoteForStoryboard?: (boardId: string, boardTitle: string) => void;
}

export const StoryboardStudioView: React.FC<StoryboardStudioViewProps> = ({
  boards,
  activeBoardId,
  scripts,
  ultraEcoMode = true,
  onSelectBoard,
  onSaveBoard,
  onDeleteBoard,
  onCreateBlankBoard,
  onGenerateBoardFromScript,
  onOpenLinkedScript,
  onOpenSceneDirector,
  onCreateScriptInStudio,
  editingSoftware,
  gearFormat,
  onOpenSfxVault,
  activeProfileId,
  imageNotesRefreshKey = 0,
  onOpenImageNoteForStoryboard,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const activeBoard = useMemo(
    () => boards.find((b) => b.id === activeBoardId) ?? boards[0] ?? null,
    [boards, activeBoardId]
  );

  const matchedSfxInput = useMemo(() => {
    if (!activeBoard) {
      return { contentText: '', explicitCues: [] as string[], packTitle: '' };
    }
    const linkedScript = activeBoard.linkedScriptId
      ? scripts.find((s) => s.id === activeBoard.linkedScriptId) ?? null
      : null;

    const explicitCues: string[] = [];
    for (const cue of activeBoard.timelineCues || []) {
      if (cue.cueType === 'audio') {
        const title = String(cue.title || '').trim();
        const note = String(cue.actionNote || '').trim();
        if (title) explicitCues.push(title);
        if (note) explicitCues.push(note);
      }
    }
    for (const beat of linkedScript?.timeline || []) {
      const cue = String(beat.audioOrCutCue || '').trim();
      if (cue) explicitCues.push(cue);
    }

    const textParts: string[] = [];
    const pushIf = (v?: string | null) => {
      const s = String(v || '').trim();
      if (s) textParts.push(s);
    };
    pushIf(activeBoard.title);
    pushIf(activeBoard.subtitle);
    for (const cue of activeBoard.timelineCues || []) {
      pushIf(cue.title);
      pushIf(cue.actionNote);
    }
    for (const frame of activeBoard.frames || []) {
      pushIf(frame.section);
      pushIf(frame.cameraMove);
      pushIf(frame.visualCue);
      pushIf(frame.bRollNote);
      pushIf(frame.spokenScript);
      pushIf(frame.onScreenText);
      pushIf(frame.lightingNote);
    }
    for (const item of activeBoard.canvasItems || []) {
      pushIf(item.title);
      pushIf(item.body);
    }
    pushIf(linkedScript?.audioDirection);

    return {
      contentText: textParts.join('\n'),
      explicitCues,
      packTitle: activeBoard.title || 'Storyboard',
    };
  }, [activeBoard, scripts]);

  const focusContainerRef = useRef<HTMLDivElement | null>(null);

  const [boardSearch, setBoardSearch] = useState('');
  const [currentSecond, setCurrentSecond] = useState<number>(0);
  const [scriptPickerId, setScriptPickerId] = useState<string>(() => scripts[0]?.id ?? '');

  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [studioSubView, setStudioSubView] = useState<'canvas' | 'shots'>('canvas');
  const [desktopInspectorOpen, setDesktopInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorDrawerTab>('specs');

  // CapCut-style bottom dock compartment state (collapsed by default on desktop for full-canvas focus)
  const [activeDockGroup, setActiveDockGroup] = useState<StoryboardDockGroupId | null>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? null : 'add'
  );

  // Fullscreen Calm Focus Mode state
  const [focusMode, setFocusMode] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [isOrganizingAi, setIsOrganizingAi] = useState(false);
  const [aiOrganizeSummary, setAiOrganizeSummary] = useState<string | null>(null);
  const [taxonomyState, setTaxonomyState] = useState<VideoTaxonomyUiState>(
    DEFAULT_VIDEO_TAXONOMY_UI_STATE
  );
  const [boardTheme, setBoardTheme] = useState<StoryboardBoardTheme>(() => {
    try {
      return window.localStorage.getItem('storyboard-board-theme') === 'white' ? 'white' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const handleToggleBoardTheme = () => {
    setBoardTheme((prev) => {
      const next: StoryboardBoardTheme = prev === 'dark' ? 'white' : 'dark';
      try {
        window.localStorage.setItem('storyboard-board-theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Export & status
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pendingDeleteBoard, setPendingDeleteBoard] = useState<ProductionBoard | null>(null);
  const [pendingTemplateId, setPendingTemplateId] = useState<StoryboardTemplateId | null>(null);

  const enterFocusMode = () => {
    setFocusMode(true);
    setActiveDockGroup(null);
  };

  const exitFocusMode = () => {
    setFocusMode(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleToggleNativeFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
      return;
    }
    const targetEl = focusContainerRef.current ?? document.documentElement;
    void targetEl.requestFullscreen?.().catch(() => {});
  };

  useEffect(() => {
    if (!aiOrganizeSummary) return;
    const timer = window.setTimeout(() => setAiOrganizeSummary(null), 4500);
    return () => window.clearTimeout(timer);
  }, [aiOrganizeSummary]);

  useEffect(() => {
    const onResize = () => {
      setIsDesktopViewport(window.innerWidth >= 1024);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setFocusMode((prev) => {
          const next = !prev;
          if (next) {
            setActiveDockGroup(null);
          } else if (typeof document !== 'undefined' && document.fullscreenElement) {
            void document.exitFullscreen?.().catch(() => {});
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filteredBoards = useMemo(() => {
    const q = boardSearch.trim().toLowerCase();
    if (!q) return boards;
    return boards.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.subtitle.toLowerCase().includes(q)
    );
  }, [boards, boardSearch]);

  const payloadKb = useMemo(() => {
    if (!activeBoard) return 0;
    return Math.round(estimateBoardPayloadBytes(activeBoard) / 1024);
  }, [activeBoard]);

  const maxPayloadKb = Math.round(BOARD_PAYLOAD_SAFE_MAX_BYTES / 1024);

  const selectedCanvasCard = useMemo(() => {
    if (!activeBoard || !selectedCardId) return null;
    return activeBoard.canvasItems.find((it) => it.id === selectedCardId) ?? null;
  }, [activeBoard, selectedCardId]);

  const magneticLinksCount = useMemo(() => {
    if (!activeBoard) return 0;
    return activeBoard.drawings.filter((d) => d.tool === 'arrow' && d.fromItemId && d.toItemId).length;
  }, [activeBoard]);

  const boardReadiness = useMemo(
    () => (activeBoard ? computeStoryboardReadiness(activeBoard) : undefined),
    [activeBoard]
  );

  const commitBoardUpdate = (patch: Partial<ProductionBoard>) => {
    if (!activeBoard) return;
    const updated = sanitizeProductionBoardForSync({
      ...activeBoard,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
    onSaveBoard(updated);
  };

  const handleUpdateCanvasCard = (cardId: string, patch: Partial<CanvasBoardItem>) => {
    if (!activeBoard) return;
    commitBoardUpdate({
      canvasItems: activeBoard.canvasItems.map((it) =>
        it.id === cardId ? { ...it, ...patch } : it
      ),
    });
  };

  const handlePinReferencePlate = (plate: ShotDeckReferencePlate) => {
    if (!activeBoard) return;
    const preferredLane =
      plate.shotSize === 'WS' || plate.shotSize === 'MCU'
        ? 'setup'
        : plate.shotSize === 'ECU' || plate.shotSize === 'TOP_DOWN'
          ? 'escalation'
          : 'hook';
    const spot = findNextFreeGridSpot(activeBoard.canvasItems, undefined, 232, 230);

    const newItem: CanvasBoardItem = {
      id: `cref-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'image',
      x: spot.x,
      y: spot.y,
      width: 232,
      height: 230,
      title: plate.title,
      body: plate.lightingRecipe,
      accentColor: plate.paletteHexes[1] || '#2BB3C0',
      imageDataUrl: buildShotDeckPlateSvgDataUrl(plate),
      linkedSecond: Math.round(currentSecond * 10) / 10,
      zIndex: activeBoard.canvasItems.reduce((m, it) => Math.max(m, it.zIndex || 1), 1) + 1,
      lane: preferredLane,
      shotSize: plate.shotSize,
      lensMm: plate.lensMm,
      cameraMove: plate.cameraMove,
      lightingMood: plate.lightingMood,
      paletteHexes: [...plate.paletteHexes],
      referenceTags: plate.tags.slice(0, 4),
      referencePlateId: plate.id,
    };
    commitBoardUpdate({
      canvasItems: [...activeBoard.canvasItems, newItem],
    });
    setSelectedCardId(newItem.id);
    setAiOrganizeSummary(`Pinned "${plate.shotSize} · ${plate.lensMm}" reference`);
  };

  const handleApplyReferenceLook = (plate: ShotDeckReferencePlate) => {
    if (!activeBoard || !selectedCanvasCard) return;
    handleUpdateCanvasCard(selectedCanvasCard.id, {
      shotSize: plate.shotSize,
      lensMm: plate.lensMm,
      cameraMove: plate.cameraMove,
      lightingMood: plate.lightingMood,
      paletteHexes: [...plate.paletteHexes],
      referencePlateId: plate.id,
    });
    setAiOrganizeSummary(`Applied ${plate.lightingMood} look to "${selectedCanvasCard.title}"`);
  };

  const handlePromoteCardToTimelineCue = (card: CanvasBoardItem) => {
    if (!activeBoard) return;
    const startSec = Math.max(0, Number(card.linkedSecond ?? currentSecond) || 0);
    const newCue: TimelineCuePoint = {
      id: `cue-card-${Date.now().toString(36)}`,
      startSec,
      endSec: Math.min(activeBoard.totalDurationSeconds, startSec + 3),
      title: card.title.slice(0, 80) || 'Canvas Cue',
      actionNote: card.body.slice(0, 240),
      onScreenText: '',
      cueType: card.kind === 'image' ? 'broll' : 'shot',
      color: card.accentColor || '#2BB3C0',
    };
    commitBoardUpdate({
      timelineCues: [...activeBoard.timelineCues, newCue],
    });
    setActiveDockGroup('timeline');
    setAiOrganizeSummary(`Pinned "${card.title}" to timeline @${startSec}s`);
  };

  const handleAiAutoOrganize = async () => {
    if (!activeBoard || activeBoard.canvasItems.length === 0) return;
    setStatusError(null);
    setIsOrganizingAi(true);
    try {
      const res = await aiFetch('/api/storyboard/organize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeBoard.title,
          subtitle: activeBoard.subtitle,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
          ...toTaxonomyRequestPayload(taxonomyState),
          items: activeBoard.canvasItems.map((it) => ({
            id: it.id,
            kind: it.kind,
            title: it.title,
            body: it.body,
            linkedSecond: it.linkedSecond,
            shotSize: it.shotSize,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not auto-organize storyboard cards.');
      }

      const applied = applyAiOrganizePlan(activeBoard.canvasItems, activeBoard.drawings, {
        assignments: Array.isArray(data.assignments) ? data.assignments : [],
        connectors: Array.isArray(data.connectors) ? data.connectors : [],
      });
      commitBoardUpdate({
        canvasItems: applied.items,
        drawings: applied.drawings,
      });
      setAiOrganizeSummary(
        `Organized ${applied.items.length} cards · +${applied.addedConnectors} magnetic links`
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'AI Auto-Organize failed.');
    } finally {
      setIsOrganizingAi(false);
    }
  };

  const handleExportNle = (format: 'fcpxml' | 'edl' | 'srt') => {
    if (!activeBoard) return;
    const project = buildNleProjectFromStoryboard(activeBoard, 24);
    const slug = sanitizeDownloadFilename(activeBoard.title, 'storyboard', 48);
    if (format === 'fcpxml') {
      triggerTextFileDownload(`${slug || 'storyboard'}.fcpxml`, generateFcpxml(project), 'application/xml');
    } else if (format === 'edl') {
      triggerTextFileDownload(`${slug || 'storyboard'}.edl`, generateEdl(project), 'text/plain');
    } else {
      triggerTextFileDownload(`${slug || 'storyboard'}.srt`, generateSrt(project), 'text/plain');
    }
    setAiOrganizeSummary(`Exported ${format.toUpperCase()} timeline markers`);
  };

  const commitTemplateApply = (templateId: StoryboardTemplateId) => {
    if (!activeBoard) return;
    const tplMeta = STORYBOARD_QUICK_TEMPLATES.find((t) => t.id === templateId);
    const updated = applyStoryboardTemplate(activeBoard, templateId);
    onSaveBoard(updated);
    setSelectedCardId(null);
    setCurrentSecond(0);
    setStudioSubView('shots');
    setAiOrganizeSummary(
      `Applied "${tplMeta?.shortLabel || 'Template'}" (${updated.frames.length} beats synced)`
    );
  };

  const handleApplyTemplate = (templateId: StoryboardTemplateId) => {
    if (!activeBoard) return;
    if (activeBoard.frames.length > 0) {
      setPendingTemplateId(templateId);
      return;
    }
    commitTemplateApply(templateId);
  };

  const handleCopyShotList = () => {
    if (!activeBoard) return;
    const text = buildStoryboardShotListText(activeBoard);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => setAiOrganizeSummary('Copied shot list to clipboard'),
        () => setStatusError('Clipboard permission blocked — copy from exported file instead.')
      );
    } else {
      setAiOrganizeSummary('Shot list ready for export');
    }
  };

  const handleExportPng = async () => {
    if (!activeBoard) return;
    setStatusError(null);
    setIsExportingPng(true);
    try {
      await exportProductionBoardPng(activeBoard);
      setExportSuccess(true);
      window.setTimeout(() => setExportSuccess(false), 2400);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not export shoot sheet PNG.');
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleCreateFromPickedScript = () => {
    const target = scripts.find((s) => s.id === scriptPickerId) ?? scripts[0];
    if (target) {
      onGenerateBoardFromScript(target);
    }
  };

  const handleSelectDockGroup = (id: StoryboardDockGroupId) => {
    if (isDesktopViewport && (id === 'card' || id === 'refs')) {
      const targetTab: InspectorDrawerTab = id === 'refs' ? 'references' : 'specs';
      if (desktopInspectorOpen && inspectorTab === targetTab) {
        setDesktopInspectorOpen(false);
      } else {
        setInspectorTab(targetTab);
        setDesktopInspectorOpen(true);
        setActiveDockGroup(null);
      }
      return;
    }
    const next = toggleDockGroup(activeDockGroup, id);
    setActiveDockGroup(next.activeGroup);
  };

  const handleLoadScriptBeatsToCanvas = () => {
    if (!activeBoard || activeBoard.frames.length === 0) return;
    const nonBeatItems = activeBoard.canvasItems.filter((it) => !it.id.startsWith('beat-'));
    const nonBeatDrawings = activeBoard.drawings.filter((d) => !d.id.startsWith('beat-conn-'));
    const maxBottom = nonBeatItems.reduce(
      (maxY, it) => Math.max(maxY, it.y + (it.height || 190)),
      0
    );
    const startY = nonBeatItems.length > 0 ? maxBottom + 48 : 64;
    const { items: beatItems, connectors: beatConnectors } = createCanvasCardsFromFrames(
      activeBoard,
      startY
    );
    commitBoardUpdate({
      canvasItems: [...nonBeatItems, ...beatItems],
      drawings: [...nonBeatDrawings, ...beatConnectors],
    });
    setStudioSubView('canvas');
    setAiOrganizeSummary(`Loaded ${beatItems.length} shot beats onto canvas`);
  };

  const handlePinFrameToCanvas = (frame: StoryboardFrame) => {
    if (!activeBoard) return;
    const existingId = `beat-${frame.id}`;
    const existing = activeBoard.canvasItems.find((it) => it.id === existingId);
    if (existing) {
      setSelectedCardId(existing.id);
      setStudioSubView('canvas');
      return;
    }
    const spot = findNextFreeGridSpot(activeBoard.canvasItems, undefined, 268, 218);
    const bodyLines = [
      frame.visualCue ? `Visual: ${frame.visualCue}` : '',
      frame.spokenScript ? `Line: "${frame.spokenScript}"` : '',
      frame.onScreenText ? `Text: ${frame.onScreenText}` : '',
    ].filter(Boolean);
    const newItem: CanvasBoardItem = {
      id: existingId,
      kind: 'cue-card',
      x: spot.x,
      y: spot.y,
      width: 268,
      height: 218,
      title: `#${frame.beatIndex + 1} · ${frame.section}`,
      body: bodyLines.join('\n') || 'Shot cue notes',
      accentColor: frame.beatIndex === 0 ? '#38bdf8' : '#2BB3C0',
      linkedSecond: frame.startSec,
      zIndex: activeBoard.canvasItems.reduce((m, it) => Math.max(m, it.zIndex || 1), 1) + 1,
      lane: frame.beatIndex === 0 ? 'hook' : 'escalation',
      shotSize: frame.shotType,
      cameraMove: frame.cameraMove,
      lightingMood: frame.framingMood,
    };
    commitBoardUpdate({
      canvasItems: [...activeBoard.canvasItems, newItem],
    });
    setSelectedCardId(newItem.id);
    setStudioSubView('canvas');
    setAiOrganizeSummary(`Pinned "#${frame.beatIndex + 1} ${frame.section}" to canvas`);
  };

  const isWhite = boardTheme === 'white';

  return (
    <div
      ref={focusContainerRef}
      data-testid="storyboard-studio-view"
      data-focus-fullscreen={focusMode ? 'true' : 'false'}
      className={
        focusMode
          ? `fixed inset-0 z-[70] w-screen h-[100dvh] flex flex-col pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0px,env(safe-area-inset-bottom))] px-safe overflow-hidden ${
              isWhite ? 'bg-[#F8FAFC] text-[#0F172A]' : 'bg-[#08090a] text-[#f7f8f8]'
            }`
          : 'w-full flex-1 min-h-0 flex flex-col overflow-hidden bg-[#08090a] text-[#f7f8f8]'
      }
    >
      {/* Compact Studio Header Bar (Standard Mode) */}
      {!focusMode && (
        <header
          data-testid="storyboard-studio-header"
          className="shrink-0 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 px-3 sm:px-4 py-2 bg-[#111215] border-b border-white/[0.09]"
        >
          <div className="flex flex-wrap md:flex-nowrap items-center gap-2 min-w-0 flex-1">
            <span className="hidden lg:inline-block font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a8f98] whitespace-nowrap shrink-0">{tVis('visual:storyboardStudio.storyboard')}</span>
            {activeBoard ? (
              <>
                <input
                  type="text"
                  aria-label={tVis('visual:storyboardStudio.productionBoardTitle')}
                  title={activeBoard.title}
                  value={activeBoard.title}
                  onChange={(e) => commitBoardUpdate({ title: e.target.value })}
                  className="min-w-[100px] w-[160px] sm:w-[190px] md:w-auto md:flex-1 md:max-w-[260px] xl:max-w-[340px] font-display text-sm sm:text-base font-bold text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none truncate"
                />
                {boards.length > 1 && (
                  <div className="hidden xl:block w-[164px] shrink-0">
                    <ObsidianSelect
                      ariaLabel={tVis('visual:ariaLabels.switchProductionBoard')}
                      data-testid="header-board-switcher"
                      size="sm"
                      value={activeBoard.id}
                      onChange={(nextVal) => {
                        onSelectBoard(nextVal);
                        setSelectedCardId(null);
                        setCurrentSecond(0);
                      }}
                      options={boards.map((b) => ({
                        value: b.id,
                        label: b.title,
                      }))}
                    />
                  </div>
                )}
                <div
                  className="inline-flex items-center bg-[#08090a] border border-white/[0.09] rounded-lg p-0.5 shrink-0"
                  role="tablist"
                  aria-label={tVis('visual:storyboardStudio.storyboardWorkspaceView')}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubView === 'canvas'}
                    data-testid="storyboard-subview-canvas-btn"
                    onClick={() => setStudioSubView('canvas')}
                    className={`inline-flex items-center gap-1 min-h-[36px] md:min-h-0 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      studioSubView === 'canvas'
                        ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                        : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tVis('visual:storyboardStudio.canvas')}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubView === 'shots'}
                    data-testid="storyboard-subview-shots-btn"
                    onClick={() => setStudioSubView('shots')}
                    className={`inline-flex items-center gap-1 min-h-[36px] md:min-h-0 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                      studioSubView === 'shots'
                        ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                        : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="tabular-nums">{tVis('visual:storyboardStudio.shots')}{activeBoard.frames.length})</span>
                  </button>
                </div>
                {boardReadiness && (
                  <span
                    data-testid="header-readiness-badge"
                    title={tVis('visual:auto.storyboardReadiness', { v1: boardReadiness.statusLabel })}
                    className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded font-mono text-[10px] tabular-nums whitespace-nowrap shrink-0 border ${
                      boardReadiness.score >= 85
                        ? 'text-[#34D399] border-[#34D399]/35 bg-[#0D1F1A]'
                        : boardReadiness.score >= 55
                          ? 'text-[#38bdf8] border-[#38bdf8]/35 bg-[#1B160D]'
                          : 'text-[#7DE3ED] border-[#2BB3C0]/35 bg-[#0D1920]'
                    }`}
                  >
                    {boardReadiness.score}%
                  </span>
                )}
                <span className="hidden 2xl:inline font-mono text-[11px] text-[#7D939E] tabular-nums whitespace-nowrap shrink-0">
                  {activeBoard.canvasItems.length}{' '}{tVis('visual:storyboardStudio.cards')}{' '}{magneticLinksCount}{tVis('visual:storyboardStudio.links')}</span>
                {activeBoard.linkedScriptId && onOpenLinkedScript && (
                  <button
                    type="button"
                    onClick={() => onOpenLinkedScript(activeBoard.linkedScriptId!)}
                    title={tVis('visual:storyboardStudio.openLinkedScriptInScript')}
                    className="hidden md:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-[#2BB3C0] bg-[#0D161C] border border-[#2BB3C0]/35 hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{tVis('visual:storyboardStudio.linkedScript')}</span>
                  </button>
                )}
              </>
            ) : (
              <h1 className="font-display text-lg font-bold text-[#F1F5F6] truncate">{tVis('visual:storyboardStudio.storyboardStudio')}</h1>
            )}
          </div>

          {activeBoard && (
            <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 shrink-0">
              {studioSubView === 'canvas' && (
                <button
                  type="button"
                  data-testid="desktop-inspector-toggle-btn"
                  aria-pressed={desktopInspectorOpen}
                  onClick={() => setDesktopInspectorOpen((prev) => !prev)}
                  title={tVis('visual:storyboardStudio.toggleCardSpecsShotdeckRefs')}
                  className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                    desktopInspectorOpen
                      ? 'bg-[#10242A] text-[#2BB3C0] border-[#2BB3C0]/60'
                      : 'bg-[#0D1418] text-[#E2EBEE] border-[#24353F] hover:border-[#2BB3C0]/60'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span>{tVis('visual:storyboardStudio.inspector')}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="storyboard-theme-toggle-btn"
                aria-pressed={isWhite}
                onClick={handleToggleBoardTheme}
                title={isWhite ? tVis('visual:auto.switchToDarkBoard') : tVis('visual:auto.switchToWhiteBoard')}
                className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                  isWhite
                    ? 'bg-white text-[#0F172A] border-[#CBD5E1] hover:bg-[#F1F5F9]'
                    : 'bg-[#0D1418] text-[#E2EBEE] border-[#24353F] hover:border-[#7dd3fc]/60'
                }`}
              >
                {isWhite ? (
                  <Moon className="w-3.5 h-3.5 text-[#0F172A]" aria-hidden="true" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
                )}
                <span className="hidden md:inline">{isWhite ? tVis('visual:auto.dark') : tVis('visual:auto.white')}</span>
              </button>

              <button
                type="button"
                data-testid="calm-focus-toggle-btn"
                onClick={enterFocusMode}
                title={tVis('visual:storyboardStudio.enterFullscreenFocusModeF')}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] hover:border-[#38bdf8]/60 rounded cursor-pointer whitespace-nowrap"
              >
                <Focus className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span className="hidden sm:inline">{tVis('visual:storyboardStudio.focus')}</span>
              </button>

              {supportsFcpxmlExport(editingSoftware) && (
                <button
                  type="button"
                  data-testid="storyboard-export-fcpxml-btn"
                  onClick={() => handleExportNle('fcpxml')}
                  title={tVis('visual:auto.exportTimelineMarkersTitleCuts', { v1: editingSoftware ?? '' })}
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-mono text-[#7DE3ED] bg-[#0D161C] hover:bg-[#13222B] border border-[#2BB3C0]/45 rounded cursor-pointer whitespace-nowrap"
                >
                  <Film className="w-3 h-3" aria-hidden="true" />{tVis('visual:storyboardStudio.fcpxml')}</button>
              )}

              <button
                type="button"
                data-testid="export-shoot-sheet-png-btn"
                disabled={isExportingPng}
                onClick={() => void handleExportPng()}
                className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {isExportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : exportSuccess ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{exportSuccess ? tVis('visual:auto.saved') : tVis('visual:storyStudio.exportPng')}</span>
              </button>
            </div>
          )}
        </header>
      )}

      {/* Desktop Format / Editing Style / Content Archetype Strip */}
      {!focusMode && activeBoard && (
        <VideoTaxonomySelectorBar
          compact
          lightMode={isWhite}
          testIdPrefix="storyboard-taxonomy"
          value={taxonomyState}
          onChange={setTaxonomyState}
        />
      )}

      {/* Desktop Auto-Matched SFX Pack Bar */}
      {!focusMode && activeBoard && (
        <div
          className={`hidden md:block px-3 py-2 border-b shrink-0 ${
            isWhite
              ? 'bg-[#F1F5F9] border-[#CBD5E1]'
              : 'bg-[#090F13] border-[#1E2E37]'
          }`}
        >
          <MatchedSfxPackBar
            contentText={matchedSfxInput.contentText}
            explicitCues={matchedSfxInput.explicitCues}
            packTitle={matchedSfxInput.packTitle}
            onOpenVault={onOpenSfxVault}
            lightMode={isWhite}
            testIdPrefix="storyboard-matched-sfx"
          />
          {activeProfileId && onOpenImageNoteForStoryboard && (
            <div className="mt-2">
              <AttachedVisualNotesStrip
                profileId={activeProfileId}
                targetType="storyboard"
                targetId={activeBoard.id}
                targetLabel={activeBoard.title || 'Untitled Storyboard'}
                refreshKey={imageNotesRefreshKey}
                lightMode={isWhite}
                onAddImageNote={() =>
                  onOpenImageNoteForStoryboard(
                    activeBoard.id,
                    activeBoard.title || 'Untitled Storyboard'
                  )
                }
                testIdPrefix="storyboard-visual-notes"
              />
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Calm Focus Mode Top Anchor Bar (Optimized for Desktop + iPhone Portrait/Landscape) */}
      {focusMode && activeBoard && (
        <div
          data-testid="calm-focus-anchor-bar"
          className={`flex items-center justify-between gap-2 sm:gap-3 border-b px-2.5 py-1.5 sm:px-4 sm:py-2 [@media(max-height:500px)]:py-1 [@media(max-height:500px)]:px-2.5 shrink-0 ${
            isWhite
              ? 'bg-white border-[#CBD5E1] text-[#0F172A]'
              : 'bg-[#090F13] border-[#1E2E37] text-[#F1F5F6]'
          }`}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <span className="hidden lg:inline [@media(max-height:500px)]:hidden text-xs font-mono text-[#38bdf8] whitespace-nowrap">{tVis('visual:storyboardStudio.fullscreenFocusMode')}</span>
            <span
              aria-hidden="true"
              className={`hidden lg:inline [@media(max-height:500px)]:hidden ${isWhite ? 'text-[#CBD5E1]' : 'text-[#2A3B45]'}`}
            >
              ·
            </span>
            <h2 className="text-xs sm:text-sm font-semibold truncate">{activeBoard.title}</h2>
            {selectedCanvasCard && (
              <>
                <span
                  aria-hidden="true"
                  className={`hidden sm:inline [@media(max-height:500px)]:hidden ${isWhite ? 'text-[#CBD5E1]' : 'text-[#2A3B45]'}`}
                >
                  ·
                </span>
                <span
                  className={`hidden sm:inline [@media(max-height:500px)]:hidden text-xs truncate ${
                    isWhite ? 'text-[#0E7490]' : 'text-[#2BB3C0]'
                  }`}
                >{tVis('visual:storyboardStudio.active')}{selectedCanvasCard.title}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="focus-theme-toggle-btn"
              aria-pressed={isWhite}
              aria-label={tVis('visual:auto.switchStoryboardToMode', { v1: isWhite ? 'Black' : 'White' })}
              onClick={handleToggleBoardTheme}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 [@media(max-height:500px)]:py-1 text-[11px] sm:text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                isWhite
                  ? 'bg-[#0F172A] text-white border-[#0F172A] hover:bg-[#1E293B]'
                  : 'bg-[#0D1418] text-[#F1F5F6] border-[#24353F] hover:border-[#7dd3fc]/60'
              }`}
            >
              {isWhite ? (
                <Moon className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-[#7dd3fc]" aria-hidden="true" />
              )}
              <span className="hidden sm:inline [@media(max-height:500px)]:hidden">
                {isWhite ? tVis('visual:auto.blackBoard') : tVis('visual:auto.whiteBoard')}
              </span>
              <span className="sm:hidden [@media(max-height:500px)]:inline">
                {isWhite ? tVis('visual:auto.black') : tVis('visual:auto.white')}
              </span>
            </button>

            <button
              type="button"
              data-testid="focus-native-fullscreen-btn"
              onClick={handleToggleNativeFullscreen}
              title={tVis('visual:storyboardStudio.toggleBrowserWindowFullscreen')}
              className={`hidden lg:inline-flex [@media(max-height:500px)]:hidden items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                isWhite
                  ? 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1] hover:bg-[#E2E8F0]'
                  : 'bg-[#0D1418] text-[#E2EBEE] border-[#24353F] hover:border-[#2BB3C0]/60'
              }`}
            >
              {isNativeFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              )}
              <span>{isNativeFullscreen ? tVis('visual:auto.windowed') : tVis('visual:auto.browserFullscreen')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isDesktopViewport) {
                  setInspectorTab('references');
                  setDesktopInspectorOpen((prev) =>
                    inspectorTab === 'references' ? !prev : true
                  );
                } else {
                  setActiveDockGroup('refs');
                }
              }}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 [@media(max-height:500px)]:py-1 text-[11px] sm:text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                isWhite
                  ? 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1] hover:border-[#38bdf8]'
                  : 'bg-[#0D1418] text-[#E2EBEE] border-[#24353F] hover:border-[#38bdf8]/60'
              }`}
            >
              <Film className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              <span className="hidden sm:inline [@media(max-height:500px)]:hidden">{tVis('visual:storyboardStudio.shotdeckRefs')}</span>
              <span className="sm:hidden [@media(max-height:500px)]:inline">{tVis('visual:storyboardStudio.refs')}</span>
            </button>

            <button
              type="button"
              data-testid="exit-calm-focus-btn"
              onClick={exitFocusMode}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 [@media(max-height:500px)]:py-1 text-[11px] sm:text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
            >
              <Focus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline [@media(max-height:500px)]:hidden">{tVis('visual:storyboardStudio.exitFocusF')}</span>
              <span className="sm:hidden [@media(max-height:500px)]:inline">{tVis('visual:storyboardStudio.exit')}</span>
            </button>
          </div>
        </div>
      )}

      {statusError && (
        <p
          role="alert"
          className="px-4 py-1.5 text-xs text-[#FCA5A5] bg-[#1F1215] border-b border-[#F87171]/40 shrink-0"
        >
          {statusError}
        </p>
      )}

      {/* Main Live Stage + Bottom Dock Shell */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {!activeBoard ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-lg w-full bg-[#0D1418] border border-[#1C2A32] rounded-lg p-8 text-center space-y-4">
              <Clapperboard className="w-10 h-10 text-[#38bdf8] mx-auto" aria-hidden="true" />
              <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">{tVis('visual:storyboardStudio.planYourVisualStoryboardOn')}</h2>
              <p className="text-sm text-[#8CA0AB]">{tVis('visual:storyboardStudio.startABlankZoomableCanvas')}</p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {scripts[0] ? (
                  <button
                    type="button"
                    onClick={() => onGenerateBoardFromScript(scripts[0])}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                  >
                    <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />{tVis('visual:storyboardStudio.generateFromLdquo')}{scripts[0].title.slice(0, 32)}{tVis('visual:storyboardStudio.rdquo')}</button>
                ) : (
                  onCreateScriptInStudio && (
                    <button
                      type="button"
                      data-testid="storyboard-empty-create-script-btn"
                      onClick={onCreateScriptInStudio}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 rounded-md cursor-pointer transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{tVis('visual:storyboardStudio.createScriptInStudioRarr')}</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  data-testid="new-blank-board-btn"
                  onClick={onCreateBlankBoard}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />{tVis('visual:storyboardStudio.startBlankProject')}</button>
              </div>
            </div>
          </div>
        ) : !focusMode && studioSubView === 'shots' ? (
          <StoryboardSequenceGrid
            frames={activeBoard.frames}
            lightingNodes={activeBoard.lightingNodes}
            totalDurationSeconds={activeBoard.totalDurationSeconds}
            readiness={boardReadiness}
            onChangeFrames={(nextFrames) => commitBoardUpdate({ frames: nextFrames })}
            onPinFrameToCanvas={handlePinFrameToCanvas}
            onLoadAllBeatsToCanvas={handleLoadScriptBeatsToCanvas}
            onApplyTemplate={handleApplyTemplate}
            onCopyShotList={handleCopyShotList}
            onOpenSceneDirector={onOpenSceneDirector}
          />
        ) : (
          <div className="relative flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              <ProductionFreeformCanvas
                boardId={activeBoard.id}
                items={activeBoard.canvasItems}
                gearFormat={gearFormat}
                drawings={activeBoard.drawings}
                currentSecond={currentSecond}
                selectedCardId={selectedCardId}
                focusMode={focusMode}
                inspectorOpen={
                  isDesktopViewport
                    ? desktopInspectorOpen
                    : activeDockGroup === 'card' || activeDockGroup === 'refs'
                }
                isOrganizingAi={isOrganizingAi}
                aiOrganizeSummary={aiOrganizeSummary}
                boardTheme={boardTheme}
                framesCount={activeBoard.frames.length}
                onToggleBoardTheme={handleToggleBoardTheme}
                onSelectCard={(cardId) => {
                  setSelectedCardId(cardId);
                }}
                onToggleFocusMode={() => {
                  if (focusMode) {
                    exitFocusMode();
                  } else {
                    enterFocusMode();
                  }
                }}
                onToggleInspector={() => {
                  if (isDesktopViewport) {
                    setInspectorTab('specs');
                    setDesktopInspectorOpen((prev) => !prev);
                  } else {
                    setActiveDockGroup((prev) => (prev === 'card' ? null : 'card'));
                  }
                }}
                onOpenInspectorWithTab={(tab) => {
                  if (isDesktopViewport) {
                    setInspectorTab(tab);
                    setDesktopInspectorOpen(true);
                  } else {
                    setActiveDockGroup(tab === 'references' ? 'refs' : 'card');
                  }
                }}
                onPromoteCardToTimelineCue={handlePromoteCardToTimelineCue}
                onLoadScriptBeats={handleLoadScriptBeatsToCanvas}
                onAiAutoOrganize={() => void handleAiAutoOrganize()}
                onJumpToSecond={(sec) => {
                  setCurrentSecond(sec);
                  setActiveDockGroup('timeline');
                }}
                onChangeCanvas={(nextItems, nextDrawings) =>
                  commitBoardUpdate({
                    canvasItems: nextItems,
                    drawings: nextDrawings,
                  })
                }
                activeDockGroup={activeDockGroup}
                onSelectDockGroup={handleSelectDockGroup}
                onCollapseDock={() => setActiveDockGroup(null)}
                boardsCount={boards.length}
                timelineCuesCount={activeBoard.timelineCues.length}
                boardsDockPanel={
                  <StoryboardBoardsDockPanel
                    boards={filteredBoards}
                    activeBoardId={activeBoard.id}
                    boardSearch={boardSearch}
                    onChangeBoardSearch={setBoardSearch}
                    scripts={scripts}
                    scriptPickerId={scriptPickerId}
                    onChangeScriptPickerId={setScriptPickerId}
                    onSelectBoard={(boardId) => {
                      onSelectBoard(boardId);
                      setSelectedCardId(null);
                      setCurrentSecond(0);
                    }}
                    onDeleteBoard={setPendingDeleteBoard}
                    onCreateBlankBoard={onCreateBlankBoard}
                    onCreateFromPickedScript={handleCreateFromPickedScript}
                    onOpenSceneDirector={onOpenSceneDirector}
                    payloadKb={payloadKb}
                    maxPayloadKb={maxPayloadKb}
                  />
                }
                cardDockPanel={
                  <ShotDeckReferenceDrawer
                    open
                    variant="dock"
                    activeTab="specs"
                    selectedCard={selectedCanvasCard}
                    hasActiveFrame={false}
                    boardTheme={boardTheme}
                    focusMode={focusMode}
                    onChangeTab={(tab) => setActiveDockGroup(tab === 'references' ? 'refs' : 'card')}
                    onClose={() => setActiveDockGroup(null)}
                    onUpdateCard={handleUpdateCanvasCard}
                    onPinReferencePlate={handlePinReferencePlate}
                    onApplyReferenceLook={handleApplyReferenceLook}
                    onPromoteCardToTimelineCue={handlePromoteCardToTimelineCue}
                  />
                }
                refsDockPanel={
                  <ShotDeckReferenceDrawer
                    open
                    variant="dock"
                    activeTab="references"
                    selectedCard={selectedCanvasCard}
                    hasActiveFrame={false}
                    boardTheme={boardTheme}
                    focusMode={focusMode}
                    onChangeTab={(tab) => setActiveDockGroup(tab === 'references' ? 'refs' : 'card')}
                    onClose={() => setActiveDockGroup(null)}
                    onUpdateCard={handleUpdateCanvasCard}
                    onPinReferencePlate={handlePinReferencePlate}
                    onApplyReferenceLook={handleApplyReferenceLook}
                    onPromoteCardToTimelineCue={handlePromoteCardToTimelineCue}
                  />
                }
                timelineDockPanel={
                  <StoryboardTimelineBar
                    board={activeBoard}
                    currentSecond={currentSecond}
                    onSeekSecond={setCurrentSecond}
                    onChangeCues={(nextCues) => commitBoardUpdate({ timelineCues: nextCues })}
                  />
                }
                viewDockPanel={
                  <StoryboardViewDockPanel
                    boardTheme={boardTheme}
                    focusMode={focusMode}
                    isNativeFullscreen={isNativeFullscreen}
                    isExportingPng={isExportingPng}
                    exportSuccess={exportSuccess}
                    subtitle={activeBoard.subtitle}
                    onChangeSubtitle={(val) => commitBoardUpdate({ subtitle: val })}
                    onToggleBoardTheme={handleToggleBoardTheme}
                    onToggleFocusMode={() => {
                      if (focusMode) {
                        exitFocusMode();
                      } else {
                        enterFocusMode();
                      }
                    }}
                    onToggleNativeFullscreen={handleToggleNativeFullscreen}
                    onExportPng={() => void handleExportPng()}
                    onExportNle={handleExportNle}
                    onCopyShotList={handleCopyShotList}
                  />
                }
              />
            </div>

            {isDesktopViewport && desktopInspectorOpen && (
              <ShotDeckReferenceDrawer
                open
                variant="drawer"
                activeTab={inspectorTab}
                selectedCard={selectedCanvasCard}
                hasActiveFrame={false}
                boardTheme={boardTheme}
                focusMode={focusMode}
                onChangeTab={setInspectorTab}
                onClose={() => setDesktopInspectorOpen(false)}
                onUpdateCard={handleUpdateCanvasCard}
                onPinReferencePlate={handlePinReferencePlate}
                onApplyReferenceLook={handleApplyReferenceLook}
                onPromoteCardToTimelineCue={handlePromoteCardToTimelineCue}
              />
            )}
          </div>
        )}
      </main>

      <ConfirmDialog
        open={pendingDeleteBoard !== null}
        title={tVis('visual:storyboardStudio.deleteProductionBoard')}
        description={
          pendingDeleteBoard
            ? tVis('visual:auto.permanentlyDeleteIncludingItsCards', { v1: pendingDeleteBoard.title })
            : ''
        }
        confirmLabel="Delete Board"
        destructive
        onCancel={() => setPendingDeleteBoard(null)}
        onConfirm={() => {
          if (pendingDeleteBoard) {
            onDeleteBoard(pendingDeleteBoard.id);
          }
          setPendingDeleteBoard(null);
        }}
      />

      <ConfirmDialog
        open={pendingTemplateId !== null}
        title={tVis('visual:storyboardStudio.replaceExistingBeatSequence')}
        description={(() => {
          const tpl = STORYBOARD_QUICK_TEMPLATES.find((t) => t.id === pendingTemplateId);
          return tpl
            ? `Applying "${tpl.label}" will replace the current beats, timeline cues, and generated canvas beat cards on this board.`
            : 'Applying this template will replace the current beats and timeline cues on this board.';
        })()}
        confirmLabel="Apply Template"
        onCancel={() => setPendingTemplateId(null)}
        onConfirm={() => {
          const id = pendingTemplateId;
          setPendingTemplateId(null);
          if (id) {
            commitTemplateApply(id);
          }
        }}
      />
    </div>
  );
};
