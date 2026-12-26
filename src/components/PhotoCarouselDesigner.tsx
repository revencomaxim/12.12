import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  GripVertical,
  History,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  LayoutGrid,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  Palette,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Star,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wand2,
  X,
  CloudUpload,
  RefreshCw,
} from 'lucide-react';
import { StudioBottomDock, StudioDockItem } from './StudioBottomDock';
import { ObsidianSelect } from './ObsidianSelect';
import {
  CarouselDockGroupId,
  computeFittedCarouselCanvas,
  shouldStartLayerDrag,
} from '../utils/studioDockUtils';
import { StyleDNA } from '../types/script';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import type { ImageSyncSummary } from '../utils/syncEngineUtils';
import { aiFetch } from '../utils/aiClientUtils';
import { parseJsonResponse } from '../utils/scriptUtils';
import {
  CAROUSEL_SLIDE_PRESETS,
  CarouselDeck,
  CarouselSlide,
  MAX_CAROUSEL_SLIDES,
  MIN_CAROUSEL_SLIDES,
  clampCarouselSlideCount,
} from '../utils/carouselUtils';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CAROUSEL_COLOR_PALETTES,
  CAROUSEL_FONT_COMBINATIONS,
  CAROUSEL_FONT_OPTIONS,
  CAROUSEL_FRAME_STYLE_OPTIONS,
  CAROUSEL_SAFE_MARGIN_PCT,
  CAROUSEL_TEXT_EFFECT_OPTIONS,
  CAROUSEL_TRANSITION_OPTIONS,
  CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT,
  CAROUSEL_VISUAL_TEMPLATES,
  CarouselAspectRatio,
  CarouselBadgeCorner,
  CarouselBadgeKind,
  CarouselColorPalette,
  CarouselFontCombination,
  CarouselFontCombinationCategory,
  CarouselFrameStyle,
  CarouselProtectedZone,
  CarouselScrimType,
  CarouselSlideDesign,
  CarouselSlideTransition,
  CarouselStyleReference,
  CarouselTextBackdrop,
  CarouselTextEffect,
  CarouselTextLayer,
  CarouselVisualTemplate,
  ReadabilityEvaluation,
  StyleDnaBrandPalettePreset,
  applyBrandPalettePresetToDesign,
  applyColorPaletteToDesign,
  applyFontCombinationToDesign,
  applyStylePresetToSlideDesign,
  applyTextEffectPresetToLayer,
  applyVisualTemplateToDesign,
  autoTuneLayerVisibility,
  buildBrandPaletteFromStyleDNA,
  buildDefaultSlideDesign,
  buildStoredZipArchive,
  clampPositionWithSnap,
  computeCssTextEffectStyle,
  computeRelativeLuminance,
  deriveSlideOrder,
  detectSlideLayoutIssues,
  ensureSlideTextReadability,
  estimateScrimAlphaAtY,
  evaluateLayerReadability,
  getExportDimensions,
  getTypographyCanvasScale,
  hexToRgb,
  invertSlideDesignContrast,
  isValidCarouselTransition,
  parseAccentTextSegments,
  reorderCarouselSlides,
  reorderDeckWithSlideOrder,
  resolveActiveIndexAfterReorder,
  resolveSlideTransition,
  resolveSmartTextEffectColor,
  sanitizeSlideDesign,
  smartRepositionSlideLayout,
} from '../utils/carouselPhotoUtils';
import {
  CarouselDisplacementPreset,
  applyDisplacementPresetToDesign,
  batchApplyOverlayEffectsToSlides,
  buildCssImageFilter,
  resolveOverlayEffects,
  snapPhotoPanWithGuides,
} from '../utils/carouselDisplacementUtils';
import type { CarouselOverlayEffects } from '../utils/carouselPhotoUtils';
import {
  CarouselSlideLayoutBlueprint,
  applySlideLayoutToDesign,
} from '../utils/carouselSlideLayouts';
import { ensureDesignStudioFontsLoaded } from '../utils/onDemandFonts';
import { ensureDisplayFontsLoaded } from '../utils/fontLoader';
import { SlideLayoutLibraryPanel } from './SlideLayoutLibraryPanel';
import { CarouselDisplacementOverlayLayer } from './CarouselDisplacementOverlayLayer';
import { EffectsIntensityPanel } from './EffectsIntensityPanel';
import {
  CAROUSEL_BADGE_PRESETS,
  CarouselHookVariant,
  addOrUpdateBadgeOnDesign,
  applyHookVariantToDeck,
  applyPanoramicSplitToSlides,
  applyVisualKitToCarouselDeck,
  buildBrandKitFromSlideDesign,
  clearPanoramicGroupFromSlides,
  createDeckSnapshot,
  deleteDeckSnapshot,
  filterCarouselDecks,
  formatBadgeDisplayLabel,
  removeBadgeFromDesign,
  restoreDeckSnapshot,
  syncSlideCopyToPhotoLayers,
  syncSlideStyleAcrossDeck,
  toggleDeckFavorite,
  updateBadgeOnDesign,
} from '../utils/carouselFeaturesUtils';
import {
  getCarouselStage,
  getStageMeta,
  isCarouselInPipeline,
} from '../utils/workflowUtils';
import {
  compressPhotoForAi,
  loadCarouselPhotoBlob,
  saveCarouselPhotoBlob,
} from '../utils/carouselPhotoStorage';
import {
  renderCarouselSlideToDataUrl,
  renderCarouselSlideToPngBytes,
  samplePhotoRegionLuminance,
  triggerBinaryDownload,
} from '../utils/carouselCanvasExport';
import { CarouselStyleVaultModal } from './CarouselStyleVaultModal';
import { CarouselIgPreviewModal } from './CarouselIgPreviewModal';
import { CarouselHookVariantsModal } from './CarouselHookVariantsModal';
import { CarouselSnapshotsModal } from './CarouselSnapshotsModal';
import { CarouselTypographyDockPanels } from './CarouselTypographyDockPanels';
import { CarouselMediaDockPanels } from './CarouselMediaDockPanels';
import { CarouselSlidesDockPanel } from './CarouselSlidesDockPanel';
import {
  CarouselFavoriteKind,
  CarouselFavorites,
  EMPTY_CAROUSEL_FAVORITES,
  isCarouselFavorite,
  sortWithFavoritesFirst,
  toggleCarouselFavorite,
} from '../utils/carouselFavoritesUtils';
import {
  ColorDnaProfile,
  colorDnaToCarouselAdjustments,
} from '../utils/colorLutUtils';
import { exportCarouselSlidesToReelVideo } from '../utils/carouselVideoExport';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { buildUnicodeSafeFontStack, sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

interface PhotoCarouselDesignerProps {
  deck: CarouselDeck;
  onSaveDeck: (deck: CarouselDeck) => void;
  styleReferences: CarouselStyleReference[];
  onSaveStyleReference: (ref: CarouselStyleReference) => void;
  onDeleteStyleReference: (id: string) => void;
  activeStyle: StyleDNA;
  ultraEcoMode: boolean;
  onPhotoUploaded?: (photoId: string, blob: Blob, fileName: string) => void | Promise<void>;
  photoSyncVersion?: number;
  imageSyncSummary?: ImageSyncSummary;
  onSyncImagesNow?: () => void;
  isSyncingImages?: boolean;
  autoImageSyncEnabled?: boolean;
  initialBannerMessage?: string | null;
  carouselFavorites?: CarouselFavorites;
  onToggleCarouselFavorite?: (kind: CarouselFavoriteKind, id: string) => void;
  creatorHandle?: string;
  // Desktop consolidated floating-pill header props (>= 768px)
  workspaceMode?: 'photo-designer' | 'script-planner';
  onChangeWorkspaceMode?: (mode: 'photo-designer' | 'script-planner') => void;
  allDecks?: CarouselDeck[];
  onSelectDeck?: (id: string) => void;
  onCreateNewDeck?: () => void;
  onAddToPipeline?: (deck: CarouselDeck) => void;
  onRunDirectorPolish?: () => void;
  isPolishingDeck?: boolean;
  directorPolishPanel?: React.ReactNode;
  visualKit?: CreatorPersonalization['visualKit'] | null;
  defaultCta?: string;
}

const FONT_CATEGORY_GROUPS: Array<{
  category: 'display' | 'sans' | 'serif' | 'script' | 'mono';
  label: string;
}> = [
  { category: 'display', label: 'Display & Hook Fonts' },
  { category: 'sans', label: 'Modern Clean Sans' },
  { category: 'serif', label: 'Editorial & Luxury Serifs' },
  { category: 'script', label: 'Handwritten & Script' },
  { category: 'mono', label: 'Technical & Field Mono' },
];

const FILM_GRAIN_SVG_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 120 120' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.9'/%3E%3C/svg%3E\")";

const ANCHOR_POINTS: Array<{ id: string; label: string; x: number; y: number }> = [
  { id: 'tl', label: 'Top Left', x: 50, y: 14 },
  { id: 'tc', label: 'Top Center', x: 50, y: 14 },
  { id: 'tr', label: 'Top Right', x: 50, y: 14 },
  { id: 'ml', label: 'Mid Left', x: 50, y: 50 },
  { id: 'mc', label: 'Center', x: 50, y: 50 },
  { id: 'mr', label: 'Mid Right', x: 50, y: 50 },
  { id: 'bl', label: 'Bottom Left', x: 50, y: 82 },
  { id: 'bc', label: 'Bottom Center', x: 50, y: 82 },
  { id: 'br', label: 'Bottom Right', x: 50, y: 82 },
];

const ANCHOR_ALIGN: Record<string, 'left' | 'center' | 'right'> = {
  tl: 'left',
  ml: 'left',
  bl: 'left',
  tc: 'center',
  mc: 'center',
  bc: 'center',
  tr: 'right',
  mr: 'right',
  br: 'right',
};

function estimateEffectiveScrimAlphaAtY(design: CarouselSlideDesign, yPct: number): number {
  return estimateScrimAlphaAtY(design.scrim, yPct);
}

export const PhotoCarouselDesigner: React.FC<PhotoCarouselDesignerProps> = ({
  deck,
  onSaveDeck,
  styleReferences,
  onSaveStyleReference,
  onDeleteStyleReference,
  activeStyle,
  ultraEcoMode,
  onPhotoUploaded,
  photoSyncVersion = 0,
  imageSyncSummary,
  onSyncImagesNow,
  isSyncingImages = false,
  autoImageSyncEnabled = true,
  initialBannerMessage = null,
  carouselFavorites: controlledFavorites,
  onToggleCarouselFavorite: controlledOnToggleFavorite,
  creatorHandle,
  workspaceMode = 'photo-designer',
  onChangeWorkspaceMode,
  allDecks = [],
  onSelectDeck,
  onCreateNewDeck,
  onAddToPipeline,
  onRunDirectorPolish,
  isPolishingDeck = false,
  directorPolishPanel,
  visualKit = null,
  defaultCta = '',
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  useEffect(() => {
    ensureDisplayFontsLoaded();
    ensureDesignStudioFontsLoaded();
  }, []);

  const [internalFavorites, setInternalFavorites] =
    useState<CarouselFavorites>(EMPTY_CAROUSEL_FAVORITES);
  const favorites = controlledFavorites ?? internalFavorites;
  const handleToggleFavorite = useCallback(
    (kind: CarouselFavoriteKind, id: string) => {
      if (controlledOnToggleFavorite) {
        controlledOnToggleFavorite(kind, id);
      } else {
        setInternalFavorites((prev) => toggleCarouselFavorite(prev, kind, id));
      }
    },
    [controlledOnToggleFavorite]
  );

  const favoriteFontOptions = useMemo(() => {
    const byFamily = new Map(CAROUSEL_FONT_OPTIONS.map((f) => [f.family, f]));
    return favorites.fonts
      .map((family) => byFamily.get(family))
      .filter((item): item is (typeof CAROUSEL_FONT_OPTIONS)[number] => Boolean(item));
  }, [favorites.fonts]);

  const allReferences = useMemo<CarouselStyleReference[]>(() => {
    const customIds = new Set(styleReferences.map((r) => r.id));
    const builtIns = BUILT_IN_CAROUSEL_STYLE_REFS.filter((b) => !customIds.has(b.id));
    return [...styleReferences, ...builtIns];
  }, [styleReferences]);

  const brandPalette = useMemo(
    () => buildBrandPaletteFromStyleDNA(activeStyle),
    [activeStyle]
  );

  const fontReferences = useMemo(
    () => allReferences.filter((r) => r.role === 'font' || r.role === 'both'),
    [allReferences]
  );
  const visualReferences = useMemo(
    () => allReferences.filter((r) => r.role === 'visual' || r.role === 'both'),
    [allReferences]
  );

  // Active slide & layer selection
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [slideTransitionDir, setSlideTransitionDir] = useState<'next' | 'prev'>('next');
  const [transitionTick, setTransitionTick] = useState(0);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [selectedLayerId, setSelectedLayerId] = useState<string>('');
  const [activeColorDna, setActiveColorDna] = useState<ColorDnaProfile | null>(null);
  const [isExportingReelVideo, setIsExportingReelVideo] = useState(false);
  const [reelExportProgress, setReelExportProgress] = useState(0);
  const [activeDockGroup, setActiveDockGroup] = useState<CarouselDockGroupId | null>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? null : 'slides'
  );
  const [lastTypographySubTab, setLastTypographySubTab] = useState<
    'text' | 'fonts' | 'colors' | 'styles'
  >('text');
  const [lastCanvasSubTab, setLastCanvasSubTab] = useState<'visual' | 'layout'>('visual');
  const [isTallTray, setIsTallTray] = useState(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [mobileOptionsMenuOpen, setMobileOptionsMenuOpen] = useState(false);
  const [isEditingDeckTitle, setIsEditingDeckTitle] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileOptionsMenuRef = useRef<HTMLDivElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const [stageBounds, setStageBounds] = useState<{ w: number; h: number }>({ w: 680, h: 460 });
  const [comboCategoryFilter, setComboCategoryFilter] = useState<
    'all' | CarouselFontCombinationCategory
  >('all');
  const [paletteToneFilter, setPaletteToneFilter] = useState<'all' | 'favorites' | 'dark' | 'light'>('all');
  const [stylePresetFavoritesOnly, setStylePresetFavoritesOnly] = useState(false);
  const [paletteApplyAllSlides, setPaletteApplyAllSlides] = useState(false);

  // Drag-and-drop slide reordering state (native HTML5 DnD for desktop + pointer drag for touch/pen)
  const [draggedSlideIdx, setDraggedSlideIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const [dropEdge, setDropEdge] = useState<'before' | 'after' | null>(null);
  const [visualRefreshTick, setVisualRefreshTick] = useState(0);
  const [recentlyMovedSlideId, setRecentlyMovedSlideId] = useState<string | null>(null);
  const recentlyMovedTimerRef = useRef<number | null>(null);
  const htmlDragSourceRef = useRef<number | null>(null);
  const filmstripListRef = useRef<HTMLDivElement | null>(null);
  const filmstripSuppressClickRef = useRef(false);
  const deckSlidesLenRef = useRef(deck.slides.length);
  deckSlidesLenRef.current = deck.slides.length;
  const slideOrder = useMemo(() => deriveSlideOrder(deck.slides), [deck.slides]);
  const filmstripDragRef = useRef<{
    pointerId: number;
    fromIndex: number;
    currentTarget: number;
    startX: number;
    startY: number;
    thresholdPx: number;
    started: boolean;
  } | null>(null);

  // AI auto-design & layout audit options
  const [copyMode, setCopyMode] = useState<'from-photos' | 'use-deck'>('from-photos');
  const [topicBrief, setTopicBrief] = useState('');
  const [selectedFontRefId, setSelectedFontRefId] = useState<string>('auto');
  const [selectedVisualRefId, setSelectedVisualRefId] = useState<string>('auto');
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showIgPreviewModal, setShowIgPreviewModal] = useState(false);
  const [showHookVariantsModal, setShowHookVariantsModal] = useState(false);
  const [showSnapshotsModal, setShowSnapshotsModal] = useState(false);
  const [showSaveBrandKitRow, setShowSaveBrandKitRow] = useState(false);
  const [brandKitNameInput, setBrandKitNameInput] = useState('');
  const [isDesigningAi, setIsDesigningAi] = useState(false);
  const [isAuditingLayout, setIsAuditingLayout] = useState(false);
  const [isRunningSmartLayout, setIsRunningSmartLayout] = useState(false);
  const [layoutAuditReport, setLayoutAuditReport] = useState<{
    overallStatus: string;
    summary: string;
    slides: Array<{
      slideNumber: number;
      status: string;
      hasOverlap: boolean;
      visualOverlap: boolean;
      safeMarginViolation: boolean;
      orientationOk: boolean;
      flaggedLayerIds: string[];
      detectedKeyElements?: CarouselProtectedZone[];
      issues: string[];
      layerFixes: Array<{
        id: string;
        x: number;
        y: number;
        maxWidth?: number;
        fontSize?: number;
        align?: 'left' | 'center' | 'right';
        rotation: number;
      }>;
    }>;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<string | null>(initialBannerMessage);

  useEffect(() => {
    if (initialBannerMessage) {
      setAiStatus(initialBannerMessage);
    }
  }, [initialBannerMessage]);

  // Canvas preview state
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{
    x: number | null;
    y: number | null;
    labelX?: string | null;
    labelY?: string | null;
    active?: boolean;
  }>({
    x: null,
    y: null,
    labelX: null,
    labelY: null,
    active: false,
  });
  const [snapshotSavedPulse, setSnapshotSavedPulse] = useState(false);
  const panGuideTimeoutRef = useRef<number | null>(null);
  const snapshotPulseTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (panGuideTimeoutRef.current !== null) {
        window.clearTimeout(panGuideTimeoutRef.current);
      }
      if (snapshotPulseTimeoutRef.current !== null) {
        window.clearTimeout(snapshotPulseTimeoutRef.current);
      }
    };
  }, []);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const photoUrlsRef = useRef<Record<string, string>>({});
  photoUrlsRef.current = photoUrls;

  // Real pixel luminance contrast readout for active layer
  const [sampledLuminance, setSampledLuminance] = useState<number>(0.18);

  // Export state
  const [isExportingSingle, setIsExportingSingle] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [exportToast, setExportToast] = useState<string | null>(null);

  // Undo / Redo history for slides array
  const [undoStack, setUndoStack] = useState<CarouselSlide[][]>([]);
  const [redoStack, setRedoStack] = useState<CarouselSlide[][]>([]);

  // Refs
  const bulkUploadInputRef = useRef<HTMLInputElement | null>(null);
  const singleUploadInputRef = useRef<HTMLInputElement | null>(null);
  const panoramicUploadInputRef = useRef<HTMLInputElement | null>(null);
  const panoramicSpanRef = useRef<2 | 3>(2);
  const replaceTargetIndexRef = useRef<number>(0);
  const canvasFrameRef = useRef<HTMLDivElement | null>(null);
  const textEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const [canvasWidthPx, setCanvasWidthPx] = useState(420);
  const [zoomViewport, setZoomViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  // Drag state
  const [isPhotoPanMode, setIsPhotoPanMode] = useState(false);
  const photoPanDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originPanX: number;
    originPanY: number;
    snapshotBeforeDrag: CarouselSlide[];
    moved: boolean;
  } | null>(null);
  const dragStateRef = useRef<{
    layerId: string;
    pointerId: number;
    pointerType: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    snapshotBeforeDrag: CarouselSlide[];
    moved: boolean;
  } | null>(null);

  const aspectRatio: CarouselAspectRatio =
    deck.aspectRatio === '3:4' || deck.aspectRatio === '16:9' ? deck.aspectRatio : '4:5';
  const deckTransition: CarouselSlideTransition = isValidCarouselTransition(deck.slideTransition)
    ? deck.slideTransition
    : 'slide';
  const safeSlideIdx = Math.min(activeSlideIndex, Math.max(0, deck.slides.length - 1));
  const activeSlide = deck.slides[safeSlideIdx] ?? null;
  const slideTransition: CarouselSlideTransition = resolveSlideTransition(
    activeSlide?.transition,
    deckTransition
  );

  const navigateToSlide = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(deck.slides.length - 1, nextIndex));
      if (clamped === safeSlideIdx) return;
      setSlideTransitionDir(clamped > safeSlideIdx ? 'next' : 'prev');
      setTransitionTick((t) => t + 1);
      setActiveSlideIndex(clamped);
    },
    [deck.slides.length, safeSlideIdx]
  );

  // Live Transition Preview Playback Loop
  useEffect(() => {
    if (!isPlayingPreview) return;
    if (deck.slides.length <= 1) {
      setIsPlayingPreview(false);
      return;
    }
    const timer = window.setInterval(() => {
      setSlideTransitionDir('next');
      setTransitionTick((t) => t + 1);
      setActiveSlideIndex((curr) => (curr + 1) % deck.slides.length);
    }, 1600);
    return () => window.clearInterval(timer);
  }, [isPlayingPreview, deck.slides.length]);

  useEffect(() => {
    if (!exportMenuOpen && !optionsMenuOpen && !mobileOptionsMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
      if (optionsMenuOpen && optionsMenuRef.current && !optionsMenuRef.current.contains(target)) {
        setOptionsMenuOpen(false);
      }
      if (
        mobileOptionsMenuOpen &&
        mobileOptionsMenuRef.current &&
        !mobileOptionsMenuRef.current.contains(target)
      ) {
        setMobileOptionsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [exportMenuOpen, optionsMenuOpen, mobileOptionsMenuOpen]);

  useEffect(() => {
    const anyModalOpen =
      showVaultModal || showIgPreviewModal || showHookVariantsModal || showSnapshotsModal;
    if (anyModalOpen) return;
    if (
      !isPreviewExpanded &&
      !exportMenuOpen &&
      !optionsMenuOpen &&
      !mobileOptionsMenuOpen &&
      activeDockGroup === null
    ) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (exportMenuOpen) {
        event.preventDefault();
        setExportMenuOpen(false);
        return;
      }
      if (optionsMenuOpen) {
        event.preventDefault();
        setOptionsMenuOpen(false);
        return;
      }
      if (mobileOptionsMenuOpen) {
        event.preventDefault();
        setMobileOptionsMenuOpen(false);
        return;
      }
      if (isPreviewExpanded) {
        event.preventDefault();
        setIsPreviewExpanded(false);
        return;
      }
      if (activeDockGroup !== null) {
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
          activeEl.blur();
          return;
        }
        event.preventDefault();
        setActiveDockGroup(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isPreviewExpanded,
    exportMenuOpen,
    optionsMenuOpen,
    mobileOptionsMenuOpen,
    activeDockGroup,
    showVaultModal,
    showIgPreviewModal,
    showHookVariantsModal,
    showSnapshotsModal,
  ]);

  const activeDesign: CarouselSlideDesign = useMemo(() => {
    const rawDesign = !activeSlide
      ? buildDefaultSlideDesign(
          { headline: 'Slide 1', bodyCopy: '', role: 'Cover', slideNumber: 1 },
          BUILT_IN_CAROUSEL_STYLE_REFS[0],
          0,
          1,
          aspectRatio
        )
      : activeSlide.design
        ? sanitizeSlideDesign(activeSlide.design, activeSlide, safeSlideIdx, deck.slides.length)
        : buildDefaultSlideDesign(
            activeSlide,
            BUILT_IN_CAROUSEL_STYLE_REFS[0],
            safeSlideIdx,
            deck.slides.length,
            aspectRatio
          );
    const hasPhoto = Boolean(rawDesign.photoId && photoUrls[rawDesign.photoId]);
    return ensureSlideTextReadability(rawDesign, { hasPhoto });
  }, [activeSlide, safeSlideIdx, deck.slides.length, aspectRatio, photoUrls]);

  const activeLayer: CarouselTextLayer | null = useMemo(() => {
    if (activeDesign.textLayers.length === 0) return null;
    return (
      activeDesign.textLayers.find((l) => l.id === selectedLayerId) ??
      activeDesign.textLayers.find((l) => l.role === 'headline') ??
      activeDesign.textLayers[0]
    );
  }, [activeDesign.textLayers, selectedLayerId]);

  // Keep selectedLayerId synced when changing slides
  useEffect(() => {
    if (!activeLayer) {
      setSelectedLayerId('');
    } else if (activeLayer.id !== selectedLayerId) {
      setSelectedLayerId(activeLayer.id);
    }
  }, [activeLayer, selectedLayerId]);

  useEffect(() => {
    if (!isPreviewExpanded || typeof window === 'undefined') return;
    const syncSize = () => {
      setZoomViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, [isPreviewExpanded]);

  // Measure live stage container so preview canvas ALWAYS fits cleanly above the bottom dock
  useEffect(() => {
    if (isPreviewExpanded) return;
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const updateBounds = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120) {
        const nextW = Math.round(rect.width);
        const nextH = Math.round(rect.height);
        setStageBounds((prev) =>
          Math.round(prev.w) === nextW && Math.round(prev.h) === nextH
            ? prev
            : { w: rect.width, h: rect.height }
        );
      }
    };
    updateBounds();
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateBounds();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [isPreviewExpanded]);

  // Measure live canvas width for exact 1080px-proportional WYSIWYG typography
  useEffect(() => {
    const el = canvasFrameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 120) {
        const nextW = Math.round(w);
        setCanvasWidthPx((prev) => (Math.round(prev) === nextW ? prev : w));
      }
    };
    updateWidth();
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateWidth();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [aspectRatio, stageBounds.w, stageBounds.h, isPreviewExpanded, zoomViewport.w, zoomViewport.h]);

  // Hydrate photo Blobs from IndexedDB for all slides in active deck
  useEffect(() => {
    let cancelled = false;
    const neededPhotoIds = Array.from(
      new Set(
        deck.slides
          .map((s) => s.design?.photoId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const missing = neededPhotoIds.filter((id) => !photoUrlsRef.current[id]);
    if (missing.length === 0) return;

    void (async () => {
      const additions: Record<string, string> = {};
      for (const pid of missing) {
        const blob = await loadCarouselPhotoBlob(pid);
        if (cancelled) {
          for (const url of Object.values(additions)) {
            try {
              URL.revokeObjectURL(url);
            } catch {
              // ignore
            }
          }
          return;
        }
        if (blob) {
          additions[pid] = URL.createObjectURL(blob);
        }
      }
      if (cancelled) {
        for (const url of Object.values(additions)) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
        return;
      }
      if (Object.keys(additions).length > 0) {
        setPhotoUrls((prev) => ({ ...prev, ...additions }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [deck.slides, photoSyncVersion]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of Object.values(photoUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const activePhotoUrl = activeDesign.photoId ? photoUrls[activeDesign.photoId] ?? null : null;

  // Sample real pixel luminance behind the active text layer whenever photo or position changes
  useEffect(() => {
    if (!activeLayer) return;
    if (!activePhotoUrl) {
      const bgHex = activeDesign.backgroundColor || '#070B0E';
      const bgRgb = hexToRgb(bgHex);
      setSampledLuminance(computeRelativeLuminance(bgRgb.r, bgRgb.g, bgRgb.b));
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void samplePhotoRegionLuminance(activePhotoUrl, aspectRatio, activeDesign, {
        x: activeLayer.x,
        y: activeLayer.y,
        maxWidth: activeLayer.maxWidth,
        heightPct: 14,
      })
        .then((lum) => {
          if (!cancelled) setSampledLuminance(lum);
        })
        .catch(() => {
          if (!cancelled) setSampledLuminance(0.25);
        });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activePhotoUrl,
    activeDesign.backgroundColor,
    aspectRatio,
    activeDesign.photoPanX,
    activeDesign.photoPanY,
    activeDesign.photoZoom,
    activeLayer?.id,
    activeLayer?.x,
    activeLayer?.y,
    activeLayer?.maxWidth,
  ]);

  const activeReadability: ReadabilityEvaluation | null = useMemo(() => {
    if (!activeLayer) return null;
    const effScrimAlpha = estimateEffectiveScrimAlphaAtY(activeDesign, activeLayer.y);
    const hasAccentSyntax = /\*[^*]+\*/.test(activeLayer.text);
    return evaluateLayerReadability(
      sampledLuminance,
      activeLayer.color,
      effScrimAlpha,
      activeDesign.scrim.color,
      activeLayer.backdrop,
      activeLayer.backdropColor,
      hasAccentSyntax ? activeLayer.accentColor : undefined
    );
  }, [activeLayer, activeDesign, sampledLuminance]);

  const activeLayoutIssues = useMemo(
    () => detectSlideLayoutIssues(activeDesign, aspectRatio),
    [activeDesign, aspectRatio]
  );

  const activeAiAuditSlide = useMemo(
    () => layoutAuditReport?.slides.find((s) => s.slideNumber === safeSlideIdx + 1) ?? null,
    [layoutAuditReport, safeSlideIdx]
  );

  const hasSafeMarginBreach = useMemo(
    () =>
      activeLayoutIssues.some((i) => i.kind === 'clipping') ||
      Boolean(activeAiAuditSlide?.safeMarginViolation),
    [activeLayoutIssues, activeAiAuditSlide]
  );

  const canvasProtectedZones = useMemo(() => {
    const combined: CarouselProtectedZone[] = [...activeDesign.protectedZones];
    if (activeAiAuditSlide?.detectedKeyElements?.length) {
      for (const el of activeAiAuditSlide.detectedKeyElements) {
        const dup = combined.some(
          (z) => Math.abs(z.x - el.x) < 6 && Math.abs(z.y - el.y) < 6 && Math.abs(z.w - el.w) < 10
        );
        if (!dup) combined.push(el);
      }
    }
    return combined;
  }, [activeDesign.protectedZones, activeAiAuditSlide]);

  const flaggedLayerIssueMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const iss of activeLayoutIssues) {
      const tag =
        iss.kind === 'clipping'
          ? 'Outside Safe Margin'
          : iss.kind === 'subject-block'
            ? 'Blocks Key Visual'
            : iss.kind === 'overlap'
              ? 'Text Overlap'
              : 'Orientation';
      for (const lid of iss.layerIds) {
        if (!map.has(lid)) map.set(lid, tag);
      }
    }
    if (activeAiAuditSlide) {
      const aiTag = activeAiAuditSlide.visualOverlap
        ? 'AI: Blocks Key Visual'
        : activeAiAuditSlide.safeMarginViolation
          ? 'AI: Safe Margin'
          : activeAiAuditSlide.hasOverlap
            ? 'AI: Text Overlap'
            : 'AI: Placement';
      for (const lid of activeAiAuditSlide.flaggedLayerIds || []) {
        if (!map.has(lid)) map.set(lid, aiTag);
      }
    }
    return map;
  }, [activeLayoutIssues, activeAiAuditSlide]);

  const slideTransitionClass = useMemo(() => {
    if (transitionTick === 0 || slideTransition === 'none') return '';
    if (slideTransition === 'slide') {
      return slideTransitionDir === 'prev'
        ? 'animate-carousel-slide-prev'
        : 'animate-carousel-slide-next';
    }
    if (slideTransition === 'fade') return 'animate-carousel-fade';
    if (slideTransition === 'zoom') return 'animate-carousel-zoom';
    if (slideTransition === 'blur-dissolve') return 'animate-carousel-blur-dissolve';
    return '';
  }, [transitionTick, slideTransition, slideTransitionDir]);

  const commitSlides = useCallback(
    (nextSlides: CarouselSlide[], recordHistory = true, extraDeckFields?: Partial<CarouselDeck>) => {
      if (recordHistory) {
        setUndoStack((prev) => [...prev.slice(-24), deck.slides]);
        setRedoStack([]);
      }
      const normalizedSlides = nextSlides.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
      onSaveDeck({
        ...deck,
        ...extraDeckFields,
        slides: normalizedSlides,
        slideOrder: extraDeckFields?.slideOrder ?? deriveSlideOrder(normalizedSlides),
        updatedAt: new Date().toISOString(),
      });
    },
    [deck, onSaveDeck]
  );

  const updateActiveDesign = useCallback(
    (updater: (prev: CarouselSlideDesign) => CarouselSlideDesign, recordHistory = true) => {
      if (!activeSlide) return;
      const nextDesign = updater(activeDesign);
      const primaryHeadline = nextDesign.textLayers.find((l) => l.role === 'headline')?.text;
      const primaryBody = nextDesign.textLayers.find((l) => l.role === 'body')?.text;

      const nextSlides = deck.slides.map((s, idx) =>
        idx === safeSlideIdx
          ? {
              ...s,
              ...(typeof primaryHeadline === 'string'
                ? { headline: primaryHeadline.replace(/\*/g, '').slice(0, 200) }
                : {}),
              ...(typeof primaryBody === 'string'
                ? { bodyCopy: primaryBody.replace(/\*/g, '').slice(0, 1000) }
                : {}),
              design: nextDesign,
            }
          : s
      );
      commitSlides(nextSlides, recordHistory);
    },
    [activeSlide, activeDesign, deck.slides, safeSlideIdx, commitSlides]
  );

  const updateActiveLayer = useCallback(
    (patch: Partial<CarouselTextLayer>, recordHistory = true) => {
      if (!activeLayer) return;
      updateActiveDesign(
        (prev) => ({
          ...prev,
          textLayers: prev.textLayers.map((l) =>
            l.id === activeLayer.id ? { ...l, ...patch } : l
          ),
        }),
        recordHistory
      );
    },
    [activeLayer, updateActiveDesign]
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-24), deck.slides]);
    const normalized = previous.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
    onSaveDeck({
      ...deck,
      slides: normalized,
      slideOrder: deriveSlideOrder(normalized),
      updatedAt: new Date().toISOString(),
    });
    setVisualRefreshTick((t) => t + 1);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-24), deck.slides]);
    const normalized = next.map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
    onSaveDeck({
      ...deck,
      slides: normalized,
      slideOrder: deriveSlideOrder(normalized),
      updatedAt: new Date().toISOString(),
    });
    setVisualRefreshTick((t) => t + 1);
  };

  // Slide Count Selector (1–15)
  const handleSetSlideCount = (targetCount: number) => {
    const clamped = clampCarouselSlideCount(targetCount, deck.slides.length || 7);
    if (clamped === deck.slides.length) return;
    const nextSlides: CarouselSlide[] = [];
    for (let i = 0; i < clamped; i++) {
      if (deck.slides[i]) {
        nextSlides.push({ ...deck.slides[i], slideNumber: i + 1 });
      } else {
        const num = i + 1;
        const role =
          clamped === 1
            ? 'Single Hero Slide'
            : i === 0
              ? 'Cover Hook'
              : i === clamped - 1
                ? 'Takeaway & Save CTA'
                : `Slide ${num}`;
        const baseSlide: CarouselSlide = {
          id: `cslide-${Date.now()}-${num}`,
          slideNumber: num,
          role,
          headline: num === 1 ? 'Your *scroll-stopping* hook' : `Key moment ${num}`,
          bodyCopy: 'Drop a photo or click AI Auto-Design to craft tailored copy.',
          visualDirection: 'Uploaded photo frame',
          layoutCue: `${aspectRatio} photo overlay`,
        };
        baseSlide.design = buildDefaultSlideDesign(
          baseSlide,
          allReferences.find((r) => r.id === selectedVisualRefId) ?? BUILT_IN_CAROUSEL_STYLE_REFS[0],
          i,
          clamped,
          aspectRatio
        );
        nextSlides.push(baseSlide);
      }
    }
    commitSlides(nextSlides);
    setActiveSlideIndex((curr) => Math.min(curr, clamped - 1));
  };

  // Ordered Multi-Photo Upload: file[0] -> Slide 1, file[1] -> Slide 2, ...
  const handleBulkPhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAiError(null);
    const imageFiles = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, MAX_CAROUSEL_SLIDES);

    if (imageFiles.length === 0) {
      setAiError('Please select image files (JPG, PNG, or WebP).');
      return;
    }

    const targetCount = Math.max(
      deck.slides.length,
      Math.min(MAX_CAROUSEL_SLIDES, imageFiles.length)
    );
    const nextSlides: CarouselSlide[] = [];
    for (let i = 0; i < targetCount; i++) {
      if (deck.slides[i]) {
        nextSlides.push({ ...deck.slides[i], slideNumber: i + 1 });
      } else {
        const num = i + 1;
        const role = i === targetCount - 1 ? 'Takeaway & Save CTA' : `Slide ${num}`;
        const created: CarouselSlide = {
          id: `cslide-${Date.now()}-${num}`,
          slideNumber: num,
          role,
          headline: `Slide ${num}`,
          bodyCopy: '',
          visualDirection: 'Uploaded photo',
          layoutCue: `${aspectRatio} photo overlay`,
        };
        created.design = buildDefaultSlideDesign(
          created,
          BUILT_IN_CAROUSEL_STYLE_REFS[0],
          i,
          targetCount,
          aspectRatio
        );
        nextSlides.push(created);
      }
    }

    const newUrlMap: Record<string, string> = {};
    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      const photoId = `cphoto-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      await saveCarouselPhotoBlob(photoId, file);
      void onPhotoUploaded?.(photoId, file, file.name);
      newUrlMap[photoId] = URL.createObjectURL(file);

      const slide = nextSlides[i];
      const baseDesign = slide.design
        ? sanitizeSlideDesign(slide.design, slide, i, targetCount)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], i, targetCount);

      nextSlides[i] = {
        ...slide,
        design: {
          ...baseDesign,
          photoId,
          photoName: file.name,
          photoPanX: 0,
          photoPanY: 0,
          photoZoom: 1,
        },
      };
    }

    setPhotoUrls((prev) => ({ ...prev, ...newUrlMap }));
    commitSlides(nextSlides);
    setActiveSlideIndex(0);
    setAiStatus(
      `Loaded ${imageFiles.length} photo${imageFiles.length === 1 ? '' : 's'} in exact upload order (Slide 1 → Slide ${imageFiles.length}).`
    );
  };

  // Single-Slide Photo Replace
  const handleReplaceSinglePhoto = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const idx = replaceTargetIndexRef.current;
    const targetSlide = deck.slides[idx];
    if (!targetSlide) return;

    const previousPhotoId = targetSlide.design?.photoId;
    const isPreviousUsedElsewhere =
      Boolean(previousPhotoId) &&
      deck.slides.some((s, i) => i !== idx && s.design?.photoId === previousPhotoId);

    const photoId = `cphoto-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    await saveCarouselPhotoBlob(photoId, file);
    void onPhotoUploaded?.(photoId, file, file.name);
    const previewUrl = URL.createObjectURL(file);
    setPhotoUrls((prev) => {
      const next = { ...prev, [photoId]: previewUrl };
      if (previousPhotoId && !isPreviousUsedElsewhere && previousPhotoId !== photoId) {
        const staleUrl = next[previousPhotoId];
        if (staleUrl && staleUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(staleUrl);
          } catch {
            // ignore
          }
        }
        delete next[previousPhotoId];
      }
      return next;
    });

    const baseDesign = targetSlide.design
      ? sanitizeSlideDesign(targetSlide.design, targetSlide, idx, deck.slides.length)
      : buildDefaultSlideDesign(targetSlide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length);

    const nextSlides = deck.slides.map((s, i) =>
      i === idx
        ? {
            ...s,
            design: {
              ...baseDesign,
              photoId,
              photoName: file.name,
              photoPanX: 0,
              photoPanY: 0,
              photoZoom: 1,
            },
          }
        : s
    );
    commitSlides(nextSlides);
    setActiveSlideIndex(idx);
  };

  useEffect(() => {
    return () => {
      if (recentlyMovedTimerRef.current !== null) {
        window.clearTimeout(recentlyMovedTimerRef.current);
      }
    };
  }, []);

  const handleReorderSlide = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= deck.slides.length ||
        toIdx >= deck.slides.length
      ) {
        return;
      }
      const { slides: reordered, slideOrder: nextSlideOrder, movedSlideId } =
        reorderDeckWithSlideOrder(deck.slides, fromIdx, toIdx);
      commitSlides(reordered, true, { slideOrder: nextSlideOrder });
      setActiveSlideIndex((curr) => resolveActiveIndexAfterReorder(curr, fromIdx, toIdx));

      // Remap AI layout audit report slide numbers so badges follow moved slides
      setLayoutAuditReport((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          slides: prev.slides
            .map((entry) => {
              const oldIdx = entry.slideNumber - 1;
              if (oldIdx < 0 || oldIdx >= deck.slides.length) return entry;
              const newIdx = resolveActiveIndexAfterReorder(oldIdx, fromIdx, toIdx);
              return { ...entry, slideNumber: newIdx + 1 };
            })
            .sort((a, b) => a.slideNumber - b.slideNumber),
        };
      });

      // Trigger visual refresh on canvas & filmstrip
      setSlideTransitionDir(toIdx >= fromIdx ? 'next' : 'prev');
      setTransitionTick((t) => t + 1);
      setVisualRefreshTick((t) => t + 1);

      if (movedSlideId) {
        setRecentlyMovedSlideId(movedSlideId);
        if (recentlyMovedTimerRef.current !== null) {
          window.clearTimeout(recentlyMovedTimerRef.current);
        }
        recentlyMovedTimerRef.current = window.setTimeout(() => {
          setRecentlyMovedSlideId(null);
        }, 750);
      }

      setAiStatus(
        `Moved Slide ${fromIdx + 1} → Slide ${toIdx + 1} · Updated slide order and renumbered deck.`
      );
    },
    [deck.slides, commitSlides]
  );

  const handleReorderSlideRef = useRef(handleReorderSlide);
  handleReorderSlideRef.current = handleReorderSlide;

  useEffect(() => {
    const handleFilmstripPointerMove = (e: PointerEvent) => {
      const drag = filmstripDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.started) {
        if (Math.hypot(dx, dy) < drag.thresholdPx) return;
        drag.started = true;
        setDraggedSlideIdx(drag.fromIndex);
        setDropTargetIdx(drag.fromIndex);
      }

      const stripEl = filmstripListRef.current;
      if (stripEl) {
        const rect = stripEl.getBoundingClientRect();
        if (e.clientX < rect.left + 28) {
          stripEl.scrollLeft = Math.max(0, stripEl.scrollLeft - 12);
        } else if (e.clientX > rect.right - 28) {
          stripEl.scrollLeft += 12;
        }
      }

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const card = el?.closest<HTMLElement>('[data-slide-number]');
      if (!card) return;
      const num = Number.parseInt(card.dataset.slideNumber ?? '', 10);
      const targetIdx = num - 1;
      if (Number.isFinite(targetIdx) && targetIdx >= 0 && targetIdx < deckSlidesLenRef.current) {
        drag.currentTarget = targetIdx;
        setDropTargetIdx(targetIdx);
      }
    };

    const finishFilmstripDrag = (e: PointerEvent, commit: boolean) => {
      const drag = filmstripDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      filmstripDragRef.current = null;
      const { fromIndex, currentTarget, started } = drag;
      setDraggedSlideIdx(null);
      setDropTargetIdx(null);

      if (started) {
        filmstripSuppressClickRef.current = true;
        window.setTimeout(() => {
          filmstripSuppressClickRef.current = false;
        }, 80);
        if (commit && fromIndex !== currentTarget) {
          handleReorderSlideRef.current(fromIndex, currentTarget);
        }
      }
    };

    const onUp = (e: PointerEvent) => finishFilmstripDrag(e, true);
    const onCancel = (e: PointerEvent) => finishFilmstripDrag(e, false);

    window.addEventListener('pointermove', handleFilmstripPointerMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', handleFilmstripPointerMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, []);

  const handleMoveSlide = (fromIdx: number, delta: -1 | 1) => {
    handleReorderSlide(fromIdx, fromIdx + delta);
  };

  const handleDeleteSlideAt = (idx: number) => {
    if (deck.slides.length <= MIN_CAROUSEL_SLIDES) return;
    const filtered = deck.slides.filter((_, i) => i !== idx);
    commitSlides(filtered);
    setActiveSlideIndex((curr) => Math.min(curr, filtered.length - 1));
  };

  const handleAddSlide = () => {
    if (deck.slides.length >= MAX_CAROUSEL_SLIDES) return;
    handleSetSlideCount(deck.slides.length + 1);
    setActiveSlideIndex(deck.slides.length);
  };

  // Pointer drag on Live Canvas
  const handleLayerPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: CarouselTextLayer
  ) => {
    e.stopPropagation();
    setSelectedLayerId(layer.id);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    dragStateRef.current = {
      layerId: layer.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: layer.x,
      originY: layer.y,
      snapshotBeforeDrag: deck.slides,
      moved: false,
    };
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const frame = canvasFrameRef.current;
    if (!drag || !frame || drag.pointerId !== e.pointerId) return;

    const deltaClientX = e.clientX - drag.startClientX;
    const deltaClientY = e.clientY - drag.startClientY;

    if (!drag.moved) {
      if (!shouldStartLayerDrag(deltaClientX, deltaClientY, drag.pointerType)) {
        return;
      }
      drag.moved = true;
      if (typeof window !== 'undefined' && window.innerWidth < 768 && activeDockGroup !== null) {
        setActiveDockGroup(null);
      }
    }

    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = (deltaClientX / rect.width) * 100;
    const dyPct = (deltaClientY / rect.height) * 100;

    const snapped = clampPositionWithSnap(drag.originX + dxPct, drag.originY + dyPct, !e.altKey);
    const labelForX =
      snapped.snappedX === 50
        ? 'Center'
        : snapped.snappedX !== null
          ? 'Safe'
          : null;
    const labelForY =
      snapped.snappedY === 50
        ? 'Center'
        : snapped.snappedY === 33 || snapped.snappedY === 67
          ? 'Thirds'
          : snapped.snappedY !== null
            ? 'Safe'
            : null;
    setSnapGuides({
      x: snapped.snappedX,
      y: snapped.snappedY,
      labelX: labelForX,
      labelY: labelForY,
      active: true,
    });

    updateActiveDesign(
      (prev) => ({
        ...prev,
        textLayers: prev.textLayers.map((l) =>
          l.id === drag.layerId ? { ...l, x: snapped.x, y: snapped.y } : l
        ),
      }),
      false
    );
  };

  const handleLayerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      setUndoStack((prev) => [...prev.slice(-24), drag.snapshotBeforeDrag]);
      setRedoStack([]);
    }
    dragStateRef.current = null;
    setSnapGuides({ x: null, y: null, labelX: null, labelY: null, active: false });
  };

  // Direct Canvas Photo Pan Handlers (active in Pan mode OR when dragging directly on an image surface)
  const handleCanvasPhotoPanDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePhotoUrl) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;
    if (!isPhotoPanMode && targetEl?.closest('[data-testid^="carousel-text-layer-"]')) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    setSnapGuides((prev) => ({ ...prev, active: true }));
    photoPanDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originPanX: activeDesign.photoPanX,
      originPanY: activeDesign.photoPanY,
      snapshotBeforeDrag: deck.slides,
      moved: false,
    };
  };

  const handleCanvasPhotoPanMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const panDrag = photoPanDragRef.current;
    const frame = canvasFrameRef.current;
    if (!panDrag || !frame || panDrag.pointerId !== e.pointerId) return;

    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - panDrag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - panDrag.startClientY) / rect.height) * 100;

    if (Math.abs(dxPct) > 0.3 || Math.abs(dyPct) > 0.3) {
      panDrag.moved = true;
    }

    const snappedPan = snapPhotoPanWithGuides(
      panDrag.originPanX + dxPct,
      panDrag.originPanY + dyPct,
      !e.altKey
    );
    setSnapGuides({
      x: snappedPan.snappedX,
      y: snappedPan.snappedY,
      labelX: snappedPan.labelX,
      labelY: snappedPan.labelY,
      active: true,
    });

    updateActiveDesign(
      (prev) => ({
        ...prev,
        photoPanX: snappedPan.photoPanX,
        photoPanY: snappedPan.photoPanY,
      }),
      false
    );
  };

  const handleCanvasPhotoPanUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const panDrag = photoPanDragRef.current;
    if (!panDrag || panDrag.pointerId !== e.pointerId) return;
    if (panDrag.moved) {
      setUndoStack((prev) => [...prev.slice(-24), panDrag.snapshotBeforeDrag]);
      setRedoStack([]);
    }
    photoPanDragRef.current = null;
    setSnapGuides({ x: null, y: null, labelX: null, labelY: null, active: false });
  };

  const handleNudgePhotoPan = (dx: number, dy: number) => {
    const snapped = snapPhotoPanWithGuides(
      activeDesign.photoPanX + dx,
      activeDesign.photoPanY + dy,
      true
    );
    updateActiveDesign((prev) => ({
      ...prev,
      photoPanX: snapped.photoPanX,
      photoPanY: snapped.photoPanY,
    }));
    if (panGuideTimeoutRef.current !== null) {
      window.clearTimeout(panGuideTimeoutRef.current);
    }
    setSnapGuides({
      x: snapped.snappedX,
      y: snapped.snappedY,
      labelX: snapped.labelX,
      labelY: snapped.labelY,
      active: true,
    });
    panGuideTimeoutRef.current = window.setTimeout(() => {
      setSnapGuides({ x: null, y: null, labelX: null, labelY: null, active: false });
      panGuideTimeoutRef.current = null;
    }, 900);
  };

  // Wrap highlighted text in *accent* markers
  const handleToggleAccentWrap = () => {
    if (!activeLayer) return;
    const el = textEditorRef.current;
    const val = activeLayer.text;
    if (!el) {
      updateActiveLayer({ text: `${val} *highlight*`.trim() });
      return;
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) {
      const selected = val.slice(start, end);
      const isWrapped = selected.startsWith('*') && selected.endsWith('*') && selected.length > 2;
      const replacement = isWrapped ? selected.slice(1, -1) : `*${selected}*`;
      const next = val.slice(0, start) + replacement + val.slice(end);
      updateActiveLayer({ text: next });
    } else {
      // Wrap the last word cleanly if nothing selected
      const words = val.trim().split(/\s+/);
      if (words.length > 0 && words[0]) {
        const last = words[words.length - 1];
        words[words.length - 1] =
          last.startsWith('*') && last.endsWith('*') ? last.slice(1, -1) : `*${last}*`;
        updateActiveLayer({ text: words.join(' ') });
      }
    }
  };

  const handleAddTextLayer = () => {
    const visualKitCombo = visualKit?.fontPairingId
      ? CAROUSEL_FONT_COMBINATIONS.find((c) => c.id === visualKit.fontPairingId)
      : undefined;
    const newLayer: CarouselTextLayer = {
      id: `layer-custom-${Date.now()}`,
      role: 'custom',
      text: 'New *accent* note',
      x: 50,
      y: 26,
      maxWidth: 78,
      fontFamily: activeLayer?.fontFamily || visualKitCombo?.bodyFont || 'Montserrat',
      accentFontFamily: activeLayer?.accentFontFamily || visualKitCombo?.accentFont || 'Montserrat',
      fontSize: 42,
      fontWeight: 600,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: 'center',
      textTransform: 'none',
      italic: false,
      color: activeLayer?.color || '#FFFFFF',
      accentColor: activeLayer?.accentColor || visualKit?.primaryAccentHex || '#38bdf8',
      shadowStrength: 0.6,
      backdrop: 'none',
      backdropColor: '#0B1116',
      rotation: 0,
    };
    updateActiveDesign((prev) => ({
      ...prev,
      textLayers: [...prev.textLayers, newLayer],
    }));
    setSelectedLayerId(newLayer.id);
  };

  const handleDuplicateActiveLayer = () => {
    if (!activeLayer || activeDesign.textLayers.length >= 8) return;
    const copy: CarouselTextLayer = {
      ...activeLayer,
      id: `layer-copy-${Date.now()}`,
      role: 'custom',
      y: Math.min(92, activeLayer.y + 8),
    };
    updateActiveDesign((prev) => ({
      ...prev,
      textLayers: [...prev.textLayers, copy],
    }));
    setSelectedLayerId(copy.id);
  };

  const handleDeleteActiveLayer = () => {
    if (!activeLayer || activeDesign.textLayers.length <= 1) return;
    const remaining = activeDesign.textLayers.filter((l) => l.id !== activeLayer.id);
    updateActiveDesign((prev) => ({
      ...prev,
      textLayers: remaining,
    }));
    setSelectedLayerId(remaining[0]?.id ?? '');
  };

  const handleAutoFixVisibility = () => {
    if (!activeLayer) return;
    const tuned = autoTuneLayerVisibility(activeLayer, sampledLuminance, activeDesign.scrim);
    updateActiveDesign((prev) => ({
      ...prev,
      scrim: tuned.scrim,
      textLayers: prev.textLayers.map((l) => (l.id === activeLayer.id ? tuned.layer : l)),
    }));
  };

  const handleSetActiveSlideTransition = (val: string) => {
    if (!activeSlide) return;
    if (val === 'inherit') {
      const nextSlides = deck.slides.map((s, idx) => {
        if (idx !== safeSlideIdx) return s;
        const { transition: _removed, ...rest } = s;
        return rest;
      });
      commitSlides(nextSlides);
      setTransitionTick((t) => t + 1);
      return;
    }
    if (!isValidCarouselTransition(val)) return;
    const nextSlides = deck.slides.map((s, idx) =>
      idx === safeSlideIdx ? { ...s, transition: val } : s
    );
    commitSlides(nextSlides);
    setTransitionTick((t) => t + 1);
  };

  const handleApplyActiveTransitionToAll = () => {
    const nextSlides = deck.slides.map((s) => ({ ...s, transition: slideTransition }));
    commitSlides(nextSlides, true, { slideTransition });
    setTransitionTick((t) => t + 1);
    const label = CAROUSEL_TRANSITION_OPTIONS.find((o) => o.id === slideTransition)?.label ?? slideTransition;
    setAiStatus(`Applied "${label}" transition to all ${deck.slides.length} slides.`);
  };

  const handleQuickFixActiveLayout = () => {
    const result = smartRepositionSlideLayout(activeDesign, aspectRatio, activeAiAuditSlide);
    updateActiveDesign(() => result.design);
    setShowSafeZones(false);
    setLayoutAuditReport((prev) =>
      prev
        ? {
            ...prev,
            slides: prev.slides.map((s) =>
              s.slideNumber === safeSlideIdx + 1
                ? {
                    ...s,
                    status: 'clean',
                    hasOverlap: false,
                    visualOverlap: false,
                    safeMarginViolation: false,
                    orientationOk: true,
                    flaggedLayerIds: [],
                    issues: [],
                    layerFixes: [],
                  }
                : s
            ),
          }
        : null
    );
    setAiStatus(result.summary);
  };

  // Shared AI Multimodal Layout Analysis caller (used by both AI Review & Smart Layout)
  const fetchAiLayoutAnalysis = async (scope: 'active' | 'all') => {
    const targetIndices =
      scope === 'active'
        ? [safeSlideIdx]
        : deck.slides.map((_, idx) => idx);

    const payloadSlides: Array<{
      slideNumber: number;
      role: string;
      mimeType: string;
      imageData: string;
      textLayers: CarouselTextLayer[];
      protectedZones: CarouselProtectedZone[];
      localIssues: string[];
    }> = [];

    for (const i of targetIndices) {
      const s = deck.slides[i];
      if (!s) continue;
      const d = s.design
        ? sanitizeSlideDesign(s.design, s, i, deck.slides.length)
        : buildDefaultSlideDesign(s, BUILT_IN_CAROUSEL_STYLE_REFS[0], i, deck.slides.length, aspectRatio);

      let src: string | null = d.photoId ? photoUrls[d.photoId] ?? null : null;
      let tempUrl: string | null = null;
      if (!src && d.photoId) {
        const blob = await loadCarouselPhotoBlob(d.photoId);
        if (blob) {
          tempUrl = URL.createObjectURL(blob);
          src = tempUrl;
        }
      }
      try {
        const rendered = await renderCarouselSlideToDataUrl(src, d, aspectRatio, 720, 0.78, {
          slideIndex: i,
          totalSlides: deck.slides.length,
        });
        const localIssues = detectSlideLayoutIssues(d, aspectRatio).map((iss) => iss.message);
        payloadSlides.push({
          slideNumber: i + 1,
          role: s.role,
          mimeType: rendered.mimeType,
          imageData: rendered.data,
          textLayers: d.textLayers,
          protectedZones: d.protectedZones,
          localIssues,
        });
      } finally {
        if (tempUrl) URL.revokeObjectURL(tempUrl);
      }
    }

    const res = await aiFetch('/api/carousels/audit-layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slides: payloadSlides,
        aspectRatio,
        ecoMode: ultraEcoMode,
      }),
    });

    const data = await parseJsonResponse<{
      audit?: {
        overallStatus?: string;
        summary?: string;
        slides?: Array<{
          slideNumber: number;
          status: string;
          hasOverlap: boolean;
          visualOverlap?: boolean;
          safeMarginViolation?: boolean;
          orientationOk: boolean;
          flaggedLayerIds?: string[];
          detectedKeyElements?: CarouselProtectedZone[];
          issues: string[];
          layerFixes: Array<{
            id: string;
            x: number;
            y: number;
            maxWidth?: number;
            fontSize?: number;
            align?: 'left' | 'center' | 'right';
            rotation: number;
          }>;
        }>;
      };
      error?: string;
    }>(res);

    if (!res.ok || !data.audit || !Array.isArray(data.audit.slides)) {
      throw new Error(data.error || 'AI layout inspection failed.');
    }

    const normalizedSlides = data.audit.slides.map((s) => ({
      slideNumber: Number(s.slideNumber) || safeSlideIdx + 1,
      status: s.status || 'clean',
      hasOverlap: Boolean(s.hasOverlap),
      visualOverlap: Boolean(s.visualOverlap),
      safeMarginViolation: Boolean(s.safeMarginViolation),
      orientationOk: s.orientationOk !== false,
      flaggedLayerIds: Array.isArray(s.flaggedLayerIds) ? s.flaggedLayerIds : [],
      detectedKeyElements: Array.isArray(s.detectedKeyElements)
        ? s.detectedKeyElements
            .slice(0, 4)
            .map((z) => ({
              x: Math.max(0, Math.min(100, Number(z.x) || 0)),
              y: Math.max(0, Math.min(100, Number(z.y) || 0)),
              w: Math.max(4, Math.min(100, Number(z.w) || 20)),
              h: Math.max(4, Math.min(100, Number(z.h) || 20)),
              label: typeof z.label === 'string' && z.label.trim() ? z.label.slice(0, 48) : 'Key Visual',
            }))
        : [],
      issues: Array.isArray(s.issues) ? s.issues : [],
      layerFixes: Array.isArray(s.layerFixes) ? s.layerFixes : [],
    }));

    return {
      overallStatus: data.audit.overallStatus,
      summary: data.audit.summary,
      slides: normalizedSlides,
    };
  };

  // AI Multimodal Carousel Reader: Inspects active slide or full deck for visual element overlaps, 6% safe margins & orientation
  const handleRunAiLayoutAudit = async (scope: 'active' | 'all' = 'all') => {
    setAiError(null);
    setAiStatus(null);
    setIsAuditingLayout(true);
    try {
      const analysis = await fetchAiLayoutAnalysis(scope);
      const anyIssue = analysis.slides.some(
        (s) => s.visualOverlap || s.safeMarginViolation || s.hasOverlap || !s.orientationOk
      );
      const anyZones = analysis.slides.some((s) => (s.detectedKeyElements?.length ?? 0) > 0);
      setShowSafeZones(anyIssue || anyZones);

      setLayoutAuditReport({
        overallStatus: analysis.overallStatus || (anyIssue ? 'issues' : 'clean'),
        summary: analysis.summary || 'AI completed visual element & safe-margin layout review.',
        slides: analysis.slides,
      });
      setAiStatus(analysis.summary || 'AI layout review complete.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not run AI layout inspection.');
    } finally {
      setIsAuditingLayout(false);
    }
  };

  // Smart Layout: runs existing AI analysis and automatically repositions any text boxes inside visual-element or frame safe margins
  const handleSmartLayout = async (scope: 'active' | 'all' = 'active') => {
    setAiError(null);
    setAiStatus(null);
    setIsRunningSmartLayout(true);
    try {
      const analysis = await fetchAiLayoutAnalysis(scope);
      let movedSlidesCount = 0;
      let totalMovedLayers = 0;
      const clearedVisualNames = new Set<string>();

      const nextSlides = deck.slides.map((slide, idx) => {
        const reportSlide = analysis.slides.find((s) => s.slideNumber === idx + 1);
        if (!reportSlide) return slide;

        const base = slide.design
          ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
          : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);

        const result = smartRepositionSlideLayout(base, aspectRatio, reportSlide);
        if (result.movedLayerIds.length > 0) {
          movedSlidesCount += 1;
          totalMovedLayers += result.movedLayerIds.length;
          for (const lbl of result.clearedVisualElements) clearedVisualNames.add(lbl);
        }
        return result.changed ? { ...slide, design: result.design } : slide;
      });

      const anySlideModified = nextSlides.some((s, idx) => s !== deck.slides[idx]);
      if (anySlideModified) {
        commitSlides(nextSlides);
      }
      // Hide AI analysis overlay lines automatically once Smart Layout finishes fixing
      setShowSafeZones(false);

      const clearedList = Array.from(clearedVisualNames).slice(0, 3).join(', ');
      const smartSummary =
        totalMovedLayers > 0
          ? clearedList
            ? `Smart Layout repositioned ${totalMovedLayers} text box${totalMovedLayers === 1 ? '' : 'es'} across ${movedSlidesCount} slide${movedSlidesCount === 1 ? '' : 's'} clear of ${clearedList} safe margins.`
            : `Smart Layout repositioned ${totalMovedLayers} text box${totalMovedLayers === 1 ? '' : 'es'} across ${movedSlidesCount} slide${movedSlidesCount === 1 ? '' : 's'} clear of visual elements & safe margins.`
          : scope === 'active'
            ? `Smart Layout checked Slide ${safeSlideIdx + 1} — all text boxes are already clear of visual element safe margins.`
            : `Smart Layout checked all ${deck.slides.length} slides — all text boxes are clear of visual element safe margins.`;

      setLayoutAuditReport({
        overallStatus: 'clean',
        summary: smartSummary,
        slides: analysis.slides.map((s) => ({
          ...s,
          status: 'clean',
          hasOverlap: false,
          visualOverlap: false,
          safeMarginViolation: false,
          orientationOk: true,
          flaggedLayerIds: [],
          issues: [],
          layerFixes: [],
        })),
      });
      setAiStatus(smartSummary);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Smart Layout could not analyze this slide.');
    } finally {
      setIsRunningSmartLayout(false);
    }
  };

  const handleApplyAiAuditFixes = () => {
    if (!layoutAuditReport) return;
    let fixedCount = 0;

    const nextSlides = deck.slides.map((slide, idx) => {
      const reportSlide = layoutAuditReport.slides.find((s) => s.slideNumber === idx + 1);
      if (!reportSlide) return slide;

      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);

      const result = smartRepositionSlideLayout(base, aspectRatio, reportSlide);
      if (!result.changed) return slide;

      fixedCount += 1;
      return { ...slide, design: result.design };
    });

    if (fixedCount > 0) {
      commitSlides(nextSlides);
    }

    // Automatically hide AI review overlay lines after applying fixes
    setShowSafeZones(false);

    const fixSummary =
      fixedCount > 0
        ? `Smart Layout applied placement & visual safe-margin fixes across ${fixedCount} slide${fixedCount === 1 ? '' : 's'}.`
        : 'Layout verified clear — AI analysis lines hidden.';

    setLayoutAuditReport((prev) =>
      prev
        ? {
            ...prev,
            overallStatus: 'clean',
            summary: fixSummary,
            slides: prev.slides.map((s) => ({
              ...s,
              status: 'clean',
              hasOverlap: false,
              visualOverlap: false,
              safeMarginViolation: false,
              orientationOk: true,
              flaggedLayerIds: [],
              issues: [],
              layerFixes: [],
            })),
          }
        : null
    );
    setAiStatus(fixSummary);
  };

  const handleResetToAi = () => {
    if (!activeDesign.aiSnapshot) return;
    updateActiveDesign((prev) => ({
      ...prev,
      scrim: { ...prev.aiSnapshot!.scrim },
      textLayers: prev.aiSnapshot!.textLayers.map((l) => ({ ...l })),
    }));
  };

  const handleApplyStyleToAllSlides = () => {
    const nextSlides = syncSlideStyleAcrossDeck(deck.slides, safeSlideIdx);
    commitSlides(nextSlides);
    setAiStatus(
      `Synced Slide ${safeSlideIdx + 1} typography, hierarchy, colors & scrim across all ${deck.slides.length} slides.`
    );
  };

  const handleApplyVisualKit = () => {
    if (!visualKit) return;
    const updated = applyVisualKitToCarouselDeck(deck, visualKit, { defaultCta });
    onSaveDeck(updated);
    setAiStatus(
      `Applied Profile Visual Kit (${visualKit.defaultAspectRatio}) across all ${updated.slides.length} slides.`
    );
  };

  // Feature 1: Seamless Panoramic Split across 2 or 3 consecutive slides
  const handlePanoramicPhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const span = panoramicSpanRef.current;
    if (deck.slides.length < 2) {
      setAiError('Panoramic Split requires at least 2 slides in the deck.');
      return;
    }
    const photoId = `cpano-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveCarouselPhotoBlob(photoId, file);
    void onPhotoUploaded?.(photoId, file, file.name);
    const previewUrl = URL.createObjectURL(file);
    setPhotoUrls((prev) => ({ ...prev, [photoId]: previewUrl }));

    const nextSlides = applyPanoramicSplitToSlides(
      deck.slides,
      safeSlideIdx,
      span,
      photoId,
      file.name
    );
    commitSlides(nextSlides);
    const actualSpan = Math.min(span, deck.slides.length);
    setAiStatus(
      `Split "${file.name}" seamlessly across ${actualSpan} consecutive slides starting at Slide ${Math.min(safeSlideIdx + 1, deck.slides.length - actualSpan + 1)}.`
    );
  };

  const handleSplitCurrentPhotoPanoramic = (span: 2 | 3) => {
    if (!activeDesign.photoId) {
      panoramicSpanRef.current = span;
      panoramicUploadInputRef.current?.click();
      return;
    }
    if (deck.slides.length < 2) {
      setAiError('Panoramic Split requires at least 2 slides in the deck.');
      return;
    }
    const nextSlides = applyPanoramicSplitToSlides(
      deck.slides,
      safeSlideIdx,
      span,
      activeDesign.photoId,
      activeDesign.photoName
    );
    commitSlides(nextSlides);
    setAiStatus(
      `Stretched active photo seamlessly across ${Math.min(span, deck.slides.length)} consecutive slides.`
    );
  };

  const handleClearPanoramic = () => {
    if (!activeDesign.panoramic) return;
    const nextSlides = clearPanoramicGroupFromSlides(deck.slides, activeDesign.panoramic.groupId);
    commitSlides(nextSlides);
    setAiStatus('Unlinked panoramic split back into independent slide photos.');
  };

  // Feature 3: Save active slide typography & palette into reusable Brand Kit (Firestore `carouselStyleRefs`)
  const handleSaveBrandKit = (e: React.FormEvent) => {
    e.preventDefault();
    const kit = buildBrandKitFromSlideDesign({
      name: brandKitNameInput.trim() || `${deck.title || 'Studio'} Brand Kit`,
      design: activeDesign,
    });
    onSaveStyleReference(kit);
    setSelectedFontRefId(kit.id);
    setSelectedVisualRefId(kit.id);
    setShowSaveBrandKitRow(false);
    setBrandKitNameInput('');
    setAiStatus(`Saved "${kit.name}" to your reusable Brand Kits & Style Presets.`);
  };

  // Feature 4: One-Click Visual Badges & Progress Indicators
  const handleAddBadge = (kind: CarouselBadgeKind) => {
    const accent = activeLayer?.accentColor || '#38bdf8';
    updateActiveDesign((prev) => addOrUpdateBadgeOnDesign(prev, kind, accent));
  };

  const handleUpdateBadge = (
    badgeId: string,
    patch: { label?: string; corner?: CarouselBadgeCorner; accentColor?: string }
  ) => {
    updateActiveDesign((prev) => updateBadgeOnDesign(prev, badgeId, patch));
  };

  const handleRemoveBadge = (badgeId: string) => {
    updateActiveDesign((prev) => removeBadgeFromDesign(prev, badgeId));
  };

  // Feature 5: Apply Hook A/B Variant + Paired Caption
  const handleApplyHookVariant = (variant: CarouselHookVariant) => {
    const updatedDeck = applyHookVariantToDeck(deck, variant);
    commitSlides(updatedDeck.slides, true, { caption: updatedDeck.caption });
    setActiveSlideIndex(0);
    setAiStatus(`Applied ${variant.angleLabel} Hook to Slide 01 and synced your Instagram caption.`);
  };

  // Feature 6: Named Version Snapshots (Save, Restore, Delete)
  const handleCreateSnapshot = (label: string) => {
    const nextDeck = createDeckSnapshot(deck, label);
    onSaveDeck(nextDeck);
    const createdLabel = nextDeck.snapshots?.[0]?.label || label;
    setAiStatus(`Saved snapshot "${createdLabel}" (${nextDeck.snapshots?.length ?? 1}/6) to local history.`);
  };

  const handleQuickSnapshot = () => {
    const nextNum = (deck.snapshots?.length ?? 0) + 1;
    const timeStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const label = `v${nextNum} · Slide ${safeSlideIdx + 1} (${timeStr})`;
    handleCreateSnapshot(label);
    setExportToast('Snapshot saved ✓');
    setSnapshotSavedPulse(true);
    if (snapshotPulseTimeoutRef.current !== null) {
      window.clearTimeout(snapshotPulseTimeoutRef.current);
    }
    snapshotPulseTimeoutRef.current = window.setTimeout(() => {
      setSnapshotSavedPulse(false);
      setExportToast((curr) => (curr === 'Snapshot saved ✓' ? null : curr));
      snapshotPulseTimeoutRef.current = null;
    }, 2400);
  };

  const handleRestoreSnapshot = (snapshotId: string) => {
    const targetSnap = (deck.snapshots ?? []).find((s) => s.id === snapshotId);
    if (!targetSnap) return;
    const restored = restoreDeckSnapshot(deck, snapshotId);
    commitSlides(restored.slides, true, {
      caption: restored.caption,
      ...(restored.aspectRatio ? { aspectRatio: restored.aspectRatio } : {}),
      ...(restored.slideTransition ? { slideTransition: restored.slideTransition } : {}),
    });
    setActiveSlideIndex(0);
    setAiStatus(`Restored snapshot "${targetSnap.label}". Undo available if you want to revert.`);
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    onSaveDeck(deleteDeckSnapshot(deck, snapshotId));
  };

  const handleApplyVaultPreset = (
    ref: CarouselStyleReference,
    mode: 'both' | 'font' | 'visual',
    scope: 'current' | 'all' = 'all'
  ) => {
    if (mode === 'both' || mode === 'font') setSelectedFontRefId(ref.id);
    if (mode === 'both' || mode === 'visual') setSelectedVisualRefId(ref.id);

    const fontRef = mode === 'both' || mode === 'font' ? ref : null;
    const visualRef = mode === 'both' || mode === 'visual' ? ref : null;

    if (scope === 'current') {
      updateActiveDesign((prev) => applyStylePresetToSlideDesign(prev, fontRef, visualRef));
      return;
    }

    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, ref, idx, deck.slides.length);
      return {
        ...slide,
        design: applyStylePresetToSlideDesign(base, fontRef, visualRef),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(`Applied "${ref.name}" (${mode}) across all ${deck.slides.length} slides.`);
  };

  const handleApplyBrandPalette = (
    preset: StyleDnaBrandPalettePreset,
    scope: 'current' | 'all' = 'current',
    applyFonts = false
  ) => {
    if (scope === 'current') {
      updateActiveDesign((prev) => applyBrandPalettePresetToDesign(prev, preset, applyFonts));
      setAiStatus(
        `Applied ${brandPalette.profileName} "${preset.label}" palette to Slide ${safeSlideIdx + 1}.`
      );
      return;
    }
    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      return {
        ...slide,
        design: applyBrandPalettePresetToDesign(base, preset, applyFonts),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(
      `Applied ${brandPalette.profileName} "${preset.label}" palette across all ${deck.slides.length} slides.`
    );
  };

  const handleApplyFontCombination = (
    combo: CarouselFontCombination,
    scope: 'current' | 'all' = 'current',
    applyColorsAndEffect = true
  ) => {
    if (scope === 'current') {
      updateActiveDesign((prev) =>
        applyFontCombinationToDesign(prev, combo, {
          applyColors: applyColorsAndEffect,
          applyEffect: applyColorsAndEffect,
        })
      );
      setAiStatus(`Applied "${combo.name}" pairing to Slide ${safeSlideIdx + 1}.`);
      return;
    }
    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      return {
        ...slide,
        design: applyFontCombinationToDesign(base, combo, {
          applyColors: applyColorsAndEffect,
          applyEffect: applyColorsAndEffect,
        }),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(`Applied "${combo.name}" pairing across all ${deck.slides.length} slides.`);
  };

  const handleInvertSlideContrast = () => {
    updateActiveDesign((prev) => invertSlideDesignContrast(prev));
    setAiStatus(`Inverted Slide ${safeSlideIdx + 1} dark/light contrast polarity.`);
  };

  const handleApplyColorPalette = (
    pal: CarouselColorPalette,
    scope: 'current' | 'all' = paletteApplyAllSlides ? 'all' : 'current'
  ) => {
    if (scope === 'current') {
      updateActiveDesign((prev) => applyColorPaletteToDesign(prev, pal));
      setAiStatus(`Applied "${pal.name}" color palette to Slide ${safeSlideIdx + 1}.`);
      return;
    }
    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      return {
        ...slide,
        design: applyColorPaletteToDesign(base, pal),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(`Applied "${pal.name}" color palette across all ${deck.slides.length} slides.`);
  };

  const handleApplyVisualTemplate = (
    template: CarouselVisualTemplate,
    scope: 'current' | 'all' = 'current'
  ) => {
    if (scope === 'current') {
      updateActiveDesign((prev) => applyVisualTemplateToDesign(prev, template, aspectRatio));
      setAiStatus(`Applied "${template.name}" template to Slide ${safeSlideIdx + 1}.`);
      return;
    }
    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      return {
        ...slide,
        design: applyVisualTemplateToDesign(base, template, aspectRatio),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(`Applied "${template.name}" template across all ${deck.slides.length} slides.`);
  };

  const handleApplyDisplacementPreset = (
    preset: CarouselDisplacementPreset,
    scope: 'current' | 'all' = 'current'
  ) => {
    if (scope === 'current') {
      updateActiveDesign((prev) => applyDisplacementPresetToDesign(prev, preset, aspectRatio));
      setAiStatus(`Applied "${preset.name}" displacement effect to Slide ${safeSlideIdx + 1}.`);
      return;
    }
    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      return {
        ...slide,
        design: applyDisplacementPresetToDesign(base, preset, aspectRatio),
      };
    });
    commitSlides(nextSlides);
    setAiStatus(`Applied "${preset.name}" displacement effect across all ${deck.slides.length} slides.`);
  };

  const handleApplyOverlayEffectsToAllSlides = (effects: CarouselOverlayEffects) => {
    const nextSlides = batchApplyOverlayEffectsToSlides(
      deck.slides,
      {
        ...activeDesign,
        overlayEffects: { ...effects },
      },
      aspectRatio
    );
    commitSlides(nextSlides);
    setAiStatus(
      `Batch applied displacement, stretch & intensity settings across all ${deck.slides.length} slides.`
    );
  };

  const handleApplySlideLayout = (
    layout: CarouselSlideLayoutBlueprint,
    scope: 'current' | 'all' = 'current',
    preserveCopy = true
  ) => {
    if (scope === 'current') {
      const nextDesign = applySlideLayoutToDesign(activeDesign, layout, {
        preserveCopy,
        aspectRatio,
        slideIndex: safeSlideIdx,
        totalSlides: deck.slides.length,
      });
      const primaryHeadline = nextDesign.textLayers.find((l) => l.role === 'headline')?.text;
      const primaryBody = nextDesign.textLayers.find((l) => l.role === 'body')?.text;
      const nextSlides = deck.slides.map((s, idx) =>
        idx === safeSlideIdx
          ? {
              ...s,
              ...(typeof primaryHeadline === 'string'
                ? { headline: primaryHeadline.replace(/\*/g, '').slice(0, 200) }
                : {}),
              ...(typeof primaryBody === 'string'
                ? { bodyCopy: primaryBody.replace(/\*/g, '').slice(0, 1000) }
                : {}),
              design: nextDesign,
            }
          : s
      );
      commitSlides(nextSlides);
      setSelectedLayerId(
        nextDesign.textLayers.find((l) => l.role === 'headline')?.id ??
          nextDesign.textLayers[0]?.id ??
          ''
      );
      setVisualRefreshTick((t) => t + 1);
      setTransitionTick((t) => t + 1);
      setAiStatus(`Applied "${layout.name}" layout to Slide ${safeSlideIdx + 1}.`);
      return;
    }

    const nextSlides = deck.slides.map((slide, idx) => {
      const base = slide.design
        ? sanitizeSlideDesign(slide.design, slide, idx, deck.slides.length)
        : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
      const nextDesign = applySlideLayoutToDesign(base, layout, {
        preserveCopy,
        aspectRatio,
        slideIndex: idx,
        totalSlides: deck.slides.length,
      });
      const primaryHeadline = nextDesign.textLayers.find((l) => l.role === 'headline')?.text;
      const primaryBody = nextDesign.textLayers.find((l) => l.role === 'body')?.text;
      return {
        ...slide,
        ...(typeof primaryHeadline === 'string'
          ? { headline: primaryHeadline.replace(/\*/g, '').slice(0, 200) }
          : {}),
        ...(typeof primaryBody === 'string'
          ? { bodyCopy: primaryBody.replace(/\*/g, '').slice(0, 1000) }
          : {}),
        design: nextDesign,
      };
    });
    commitSlides(nextSlides);
    setVisualRefreshTick((t) => t + 1);
    setTransitionTick((t) => t + 1);
    setAiStatus(`Applied "${layout.name}" layout across all ${deck.slides.length} slides.`);
  };

  const handleResyncSlideCopyFromPlanner = () => {
    if (!activeSlide) return;
    const updatedSlide = syncSlideCopyToPhotoLayers(
      activeSlide,
      safeSlideIdx,
      deck.slides.length,
      allReferences.find((r) => r.id === selectedVisualRefId) ?? BUILT_IN_CAROUSEL_STYLE_REFS[0],
      aspectRatio,
      true
    );
    const nextSlides = deck.slides.map((s, idx) => (idx === safeSlideIdx ? updatedSlide : s));
    commitSlides(nextSlides);
    setAiStatus(`Synced written copy from Slide ${safeSlideIdx + 1} script onto canvas layers.`);
  };

  // AI Multimodal Photo Analysis & Auto-Typography
  const handleRunAiAutoDesign = async () => {
    setAiError(null);
    setAiStatus(null);
    setIsDesigningAi(true);
    try {
      const uploadedImages: Array<{ slideNumber: number; mimeType: string; data: string }> = [];
      for (let i = 0; i < deck.slides.length; i++) {
        const s = deck.slides[i];
        if (s.design?.photoId) {
          const blob = await loadCarouselPhotoBlob(s.design.photoId);
          if (blob) {
            const compressed = await compressPhotoForAi(blob, 768, 0.78);
            uploadedImages.push({
              slideNumber: i + 1,
              mimeType: compressed.mimeType,
              data: compressed.data,
            });
          }
        }
      }

      if (uploadedImages.length === 0) {
        setAiError('Upload at least 1 slide photo first so AI can analyze the image composition and visibility.');
        setIsDesigningAi(false);
        return;
      }

      const chosenFontRef =
        selectedFontRefId !== 'auto'
          ? allReferences.find((r) => r.id === selectedFontRefId) ?? null
          : null;
      const chosenVisualRef =
        selectedVisualRefId !== 'auto'
          ? allReferences.find((r) => r.id === selectedVisualRefId) ?? null
          : null;

      const res = await aiFetch('/api/carousels/design-photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: uploadedImages,
          copyMode: copyMode === 'use-deck' ? 'from-draft' : 'from-photos',
          topicPrompt: topicBrief.trim(),
          existingSlides: deck.slides.map((s, idx) => ({
            slideNumber: idx + 1,
            role: s.role,
            headline: s.headline,
            bodyCopy: s.bodyCopy,
          })),
          aspectRatio,
          fontReference: chosenFontRef,
          visualReference: chosenVisualRef,
          availablePresets: allReferences.slice(0, 12),
          styleDNA: activeStyle,
          ecoMode: ultraEcoMode,
        }),
      });

      interface AiSlideResult {
        slideNumber: number;
        role?: string;
        headline?: string;
        bodyCopy?: string;
        visualNote?: string;
        protectedZones?: CarouselSlideDesign['protectedZones'];
        scrim?: CarouselSlideDesign['scrim'];
        textLayers?: CarouselSlideDesign['textLayers'];
      }

      const data = await parseJsonResponse<{
        designResult?: {
          deckTitle?: string;
          deckSubtitle?: string;
          caption?: string;
          appliedPresetId?: string;
          slides?: AiSlideResult[];
        };
        error?: string;
      }>(res);

      const result = data.designResult;
      if (!res.ok || !result || !Array.isArray(result.slides)) {
        throw new Error(data.error || 'AI photo carousel design failed.');
      }

      const matchedPreset = result.appliedPresetId
        ? allReferences.find((r) => r.id === result.appliedPresetId)
        : undefined;

      const nextSlides = deck.slides.map((orig, idx) => {
        const aiSlide =
          result.slides!.find((item) => item.slideNumber === idx + 1) ?? result.slides![idx];
        if (!aiSlide) return orig;

        const mergedFallback = {
          slideNumber: idx + 1,
          role: aiSlide.role || orig.role,
          headline: aiSlide.headline || orig.headline,
          bodyCopy: aiSlide.bodyCopy ?? orig.bodyCopy,
        };

        const sanitizedDesign = sanitizeSlideDesign(
          {
            scrim: aiSlide.scrim,
            protectedZones: aiSlide.protectedZones,
            textLayers: aiSlide.textLayers,
            aiReasoning: aiSlide.visualNote,
            photoId: orig.design?.photoId,
            photoName: orig.design?.photoName,
            photoPanX: orig.design?.photoPanX ?? 0,
            photoPanY: orig.design?.photoPanY ?? 0,
            photoZoom: orig.design?.photoZoom ?? 1,
            appliedPresetId: result.appliedPresetId || orig.design?.appliedPresetId,
          },
          mergedFallback,
          idx,
          deck.slides.length
        );

        sanitizedDesign.aiSnapshot = {
          scrim: { ...sanitizedDesign.scrim },
          textLayers: sanitizedDesign.textLayers.map((l) => ({ ...l })),
        };

        return {
          ...orig,
          role: mergedFallback.role,
          headline: mergedFallback.headline.replace(/\*/g, ''),
          bodyCopy: mergedFallback.bodyCopy.replace(/\*/g, ''),
          design: sanitizedDesign,
        };
      });

      commitSlides(nextSlides, true, {
        ...(result.deckTitle ? { title: result.deckTitle } : {}),
        ...(result.deckSubtitle ? { subtitle: result.deckSubtitle } : {}),
        ...(result.caption ? { caption: result.caption } : {}),
      });

      setAiStatus(
        `AI designed ${uploadedImages.length} photo slide${uploadedImages.length === 1 ? '' : 's'}${matchedPreset ? ` using "${matchedPreset.name}"` : ''} — subjects protected & visibility checked.`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not auto-design photo carousel.');
    } finally {
      setIsDesigningAi(false);
    }
  };

  // High-Res PNG Export (Active Slide)
  const handleExportActivePng = async () => {
    if (!activeSlide) return;
    setIsExportingSingle(true);
    setExportToast(null);
    try {
      const pngBytes = await renderCarouselSlideToPngBytes(
        activePhotoUrl,
        activeDesign,
        aspectRatio,
        { slideIndex: safeSlideIdx, totalSlides: deck.slides.length }
      );
      const slug = sanitizeDownloadFilename(deck.title, 'carousel', 36);
      const filename = `${slug || 'carousel'}-slide-${String(safeSlideIdx + 1).padStart(2, '0')}-${aspectRatio.replace(':', 'x')}.png`;
      triggerBinaryDownload(pngBytes, 'image/png', filename);
      setExportToast(`Exported ${filename} (${getExportDimensions(aspectRatio).label})`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not export slide PNG.');
    } finally {
      setIsExportingSingle(false);
    }
  };

  // High-Res ZIP Export (All Slides)
  const handleExportAllZip = async () => {
    setIsExportingZip(true);
    setExportToast(null);
    try {
      const files: Array<{ name: string; bytes: Uint8Array }> = [];
      for (let i = 0; i < deck.slides.length; i++) {
        const s = deck.slides[i];
        const d = s.design
          ? sanitizeSlideDesign(s.design, s, i, deck.slides.length)
          : buildDefaultSlideDesign(s, BUILT_IN_CAROUSEL_STYLE_REFS[0], i, deck.slides.length);
        let src: string | null = d.photoId ? photoUrls[d.photoId] ?? null : null;
        let tempUrl: string | null = null;
        if (!src && d.photoId) {
          const blob = await loadCarouselPhotoBlob(d.photoId);
          if (blob) {
            tempUrl = URL.createObjectURL(blob);
            src = tempUrl;
          }
        }
        try {
          const pngBytes = await renderCarouselSlideToPngBytes(src, d, aspectRatio, {
            slideIndex: i,
            totalSlides: deck.slides.length,
          });
          files.push({
            name: `slide-${String(i + 1).padStart(2, '0')}.png`,
            bytes: pngBytes,
          });
        } finally {
          if (tempUrl) URL.revokeObjectURL(tempUrl);
        }
      }

      const zipBytes = buildStoredZipArchive(files);
      const slug = sanitizeDownloadFilename(deck.title, 'carousel', 36);
      const filename = `${slug || 'carousel'}-${deck.slides.length}slides-${aspectRatio.replace(':', 'x')}.zip`;
      triggerBinaryDownload(zipBytes, 'application/zip', filename);
      setExportToast(
        `Downloaded ${deck.slides.length} PNGs (${getExportDimensions(aspectRatio).label}) in ${filename}`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not build ZIP export.');
    } finally {
      setIsExportingZip(false);
    }
  };

  // Apply Film Stock / Extracted Color DNA across active slide or entire deck
  const handleApplyColorDna = (dna: ColorDnaProfile, scope: 'slide' | 'deck') => {
    setActiveColorDna(dna);
    const mapped = colorDnaToCarouselAdjustments(dna);
    const applyToDesign = (prev: CarouselSlideDesign): CarouselSlideDesign => ({
      ...prev,
      imageAdjustments: {
        brightness: mapped.brightness,
        contrast: mapped.contrast,
        saturation: mapped.saturation,
        blur: prev.imageAdjustments?.blur ?? 0,
      },
      filmGrain: Math.min(0.35, Number((mapped.grain / 180).toFixed(2))),
      scrim: {
        ...prev.scrim,
        color: mapped.shadowTint,
      },
    });

    if (scope === 'slide') {
      updateActiveDesign(applyToDesign);
      setExportToast(`Applied "${dna.name}" film look to Slide ${safeSlideIdx + 1}`);
    } else {
      const nextSlides = deck.slides.map((s, idx) => {
        const base = s.design
          ? sanitizeSlideDesign(s.design, s, idx, deck.slides.length)
          : buildDefaultSlideDesign(s, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, deck.slides.length, aspectRatio);
        return {
          ...s,
          design: applyToDesign(base),
        };
      });
      commitSlides(nextSlides);
      setExportToast(`Applied "${dna.name}" film look across all ${deck.slides.length} slides`);
    }
  };

  // Animated 9:16 Reel Video Export (Ken Burns + Transitions + Film DNA)
  const handleExportReelVideo = async (transition: 'crossfade' | 'slide' | 'zoom') => {
    if (isExportingReelVideo) return;
    setIsExportingReelVideo(true);
    setReelExportProgress(4);
    setExportToast(null);
    const createdUrls: string[] = [];
    try {
      const renderedSlides: Array<{ dataUrl: string }> = [];
      for (let i = 0; i < deck.slides.length; i++) {
        const s = deck.slides[i];
        const d = s.design
          ? sanitizeSlideDesign(s.design, s, i, deck.slides.length)
          : buildDefaultSlideDesign(s, BUILT_IN_CAROUSEL_STYLE_REFS[0], i, deck.slides.length, aspectRatio);
        let src: string | null = d.photoId ? photoUrls[d.photoId] ?? null : null;
        let tempUrl: string | null = null;
        if (!src && d.photoId) {
          const blob = await loadCarouselPhotoBlob(d.photoId);
          if (blob) {
            tempUrl = URL.createObjectURL(blob);
            src = tempUrl;
          }
        }
        try {
          const rendered = await renderCarouselSlideToDataUrl(
            src,
            d,
            aspectRatio,
            1080,
            0.9,
            {
              slideIndex: i,
              totalSlides: deck.slides.length,
            }
          );
          renderedSlides.push({ dataUrl: `data:${rendered.mimeType};base64,${rendered.data}` });
        } finally {
          if (tempUrl) URL.revokeObjectURL(tempUrl);
        }
      }

      const { blob, extension } = await exportCarouselSlidesToReelVideo({
        slides: renderedSlides,
        transitionType: transition,
        filmDna: activeColorDna,
        onProgress: (pct) => setReelExportProgress(pct),
      });

      const slug = sanitizeDownloadFilename(deck.title, 'carousel', 32);
      const url = URL.createObjectURL(blob);
      createdUrls.push(url);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slug || 'carousel'}-reel-9x16.${extension}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportToast(`Exported animated 9:16 Reel (${slug || 'carousel'}-reel-9x16.${extension})`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not render 9:16 Reel video.');
    } finally {
      window.setTimeout(() => {
        createdUrls.forEach((u) => URL.revokeObjectURL(u));
      }, 2000);
      setIsExportingReelVideo(false);
      setReelExportProgress(0);
    }
  };

  const exportDims = getExportDimensions(aspectRatio);
  const scaleFactor =
    (canvasWidthPx / exportDims.width) * getTypographyCanvasScale(aspectRatio);
  const uploadedCount = deck.slides.filter((s) => Boolean(s.design?.photoId)).length;

  const ratioNumeric =
    aspectRatio === '16:9' ? 16 / 9 : aspectRatio === '3:4' ? 3 / 4 : 4 / 5;
  const activeStageW = isPreviewExpanded ? Math.max(240, zoomViewport.w - 48) : stageBounds.w;
  const activeStageH = isPreviewExpanded ? Math.max(240, zoomViewport.h - 148) : stageBounds.h;
  const { width: fittedPreviewW, height: fittedPreviewH } = computeFittedCarouselCanvas(
    activeStageW,
    activeStageH,
    ratioNumeric,
    activeStageW < 640
  );
  const deckInPipeline = isCarouselInPipeline(deck);
  const deckPipelineStageLabel = getStageMeta(getCarouselStage(deck)).shortLabel;

  type PrimaryCarouselDockId = 'slides' | 'typography' | 'canvas' | 'ai' | 'export';

  const activePrimaryDock: PrimaryCarouselDockId | null = useMemo(() => {
    if (activeDockGroup === null) return null;
    if (activeDockGroup === 'slides') return 'slides';
    if (
      activeDockGroup === 'text' ||
      activeDockGroup === 'fonts' ||
      activeDockGroup === 'colors' ||
      activeDockGroup === 'styles'
    ) {
      return 'typography';
    }
    if (activeDockGroup === 'visual' || activeDockGroup === 'layout') return 'canvas';
    if (activeDockGroup === 'ai') return 'ai';
    return 'export';
  }, [activeDockGroup]);

  const selectGroupedDock = useCallback(
    (primaryId: PrimaryCarouselDockId) => {
      if (activePrimaryDock === primaryId) {
        setActiveDockGroup(null);
        return;
      }
      if (primaryId === 'slides') {
        setActiveDockGroup('slides');
      } else if (primaryId === 'typography') {
        setActiveDockGroup(lastTypographySubTab);
      } else if (primaryId === 'canvas') {
        setActiveDockGroup(lastCanvasSubTab);
      } else if (primaryId === 'ai') {
        setActiveDockGroup('ai');
      } else {
        setActiveDockGroup('export');
      }
    },
    [activePrimaryDock, lastTypographySubTab, lastCanvasSubTab]
  );

  const carouselDockItems: readonly StudioDockItem<PrimaryCarouselDockId>[] = useMemo(
    () => [
      {
        id: 'slides',
        label: tVis('visual:photoCarousel.dock.slides'),
        subtitle: tVis('visual:photoCarousel.dock.slidesSub'),
        icon: <Layers className="w-4 h-4" />,
        badge: deck.slides.length,
      },
      {
        id: 'typography',
        label: tVis('visual:photoCarousel.dock.typography'),
        subtitle: tVis('visual:photoCarousel.dock.typographySub'),
        icon: <Type className="w-4 h-4" />,
      },
      {
        id: 'canvas',
        label: tVis('visual:photoCarousel.dock.canvas'),
        subtitle: tVis('visual:photoCarousel.dock.canvasSub'),
        icon: <SlidersHorizontal className="w-4 h-4" />,
        hasActivityDot: activeLayoutIssues.length > 0,
      },
      {
        id: 'ai',
        label: tVis('visual:photoCarousel.dock.ai'),
        subtitle: tVis('visual:photoCarousel.dock.aiSub'),
        icon: <Wand2 className="w-4 h-4" />,
        hasActivityDot: Boolean(layoutAuditReport),
      },
      {
        id: 'export',
        label: tVis('visual:photoCarousel.dock.export'),
        subtitle: tVis('visual:photoCarousel.dock.exportSub'),
        icon: <Download className="w-4 h-4" />,
      },
    ],
    [deck.slides.length, activeLayoutIssues.length, layoutAuditReport, tVis]
  );

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#08090a]">
      {/* Hidden File Inputs */}
      <input
        ref={bulkUploadInputRef}
        type="file"
        accept="image/*"
        multiple
        data-testid="carousel-bulk-photo-input"
        onChange={(e) => {
          void handleBulkPhotoUpload(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={singleUploadInputRef}
        type="file"
        accept="image/*"
        data-testid="carousel-single-photo-input"
        onChange={(e) => {
          void handleReplaceSinglePhoto(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={panoramicUploadInputRef}
        type="file"
        accept="image/*"
        data-testid="carousel-panoramic-photo-input"
        onChange={(e) => {
          void handlePanoramicPhotoUpload(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* DESKTOP (>= 768px) COMPACT SINGLE-ROW FLAT OBSIDIAN TOOLBAR — keeps slide canvas front and center */}
      <div
        data-testid="carousel-desktop-toolbar"
        className="hidden md:flex items-center justify-between gap-2 px-4 py-1.5 border-b border-[#191a1f] bg-[#08090a] shrink-0 z-30"
      >
        {/* Left: Mode Toggle, Deck Selector/Title & Slide Readout */}
        <div
          data-testid="carousel-desktop-left-pill"
          className="inline-flex items-center gap-1.5 min-w-0"
        >
          {onChangeWorkspaceMode && (
            <div
              className="inline-flex items-center rounded-lg bg-[#111215] border border-[#191a1f] p-0.5 shrink-0"
              role="tablist"
              aria-label={tVis('visual:photoCarousel.carouselStudioMode')}
            >
              <button
                type="button"
                role="tab"
                data-testid="carousel-desktop-mode-photo-btn"
                aria-selected={workspaceMode === 'photo-designer'}
                onClick={() => onChangeWorkspaceMode('photo-designer')}
                className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'photo-designer'
                    ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {tVis('visual:photoCarousel.photoDesigner')}
              </button>
              <button
                type="button"
                role="tab"
                data-testid="carousel-desktop-mode-planner-btn"
                aria-selected={workspaceMode === 'script-planner'}
                onClick={() => onChangeWorkspaceMode('script-planner')}
                className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'script-planner'
                    ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {tVis('visual:photoCarousel.copyPlanner')}
              </button>
            </div>
          )}

          <span className="w-px h-4 bg-[#191a1f] shrink-0" aria-hidden="true" />

          {/* Deck Switcher + Inline Rename */}
          <div className="flex items-center gap-1 min-w-0 flex-1 max-w-[160px] lg:max-w-[220px] xl:max-w-[300px]">
            {isEditingDeckTitle || !onSelectDeck || allDecks.length <= 1 ? (
              <input
                type="text"
                aria-label={tVis('visual:photoCarousel.carouselDeckTitle')}
                title={deck.title || tVis('visual:auto.untitledCarousel')}
                value={deck.title}
                autoFocus={isEditingDeckTitle}
                onBlur={() => setIsEditingDeckTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setIsEditingDeckTitle(false);
                  }
                }}
                onChange={(e) =>
                  onSaveDeck({ ...deck, title: e.target.value, updatedAt: new Date().toISOString() })
                }
                placeholder={tVis('visual:photoCarousel.untitledCarousel')}
                className="px-2 py-1 text-xs font-medium text-[#f7f8f8] bg-[#111215] border border-[#191a1f] rounded-lg min-w-0 flex-1 w-full focus:outline-none focus:border-white/40 truncate"
              />
            ) : (
              <div
                className="min-w-0 flex-1 w-full"
                title={deck.title || tVis('visual:auto.untitledCarousel')}
              >
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tVis('visual:ariaLabels.switchSavedCarouselDeck')}
                  title={deck.title || tVis('visual:auto.untitledCarousel')}
                  value={deck.id}
                  onChange={(nextId) => {
                    onSelectDeck(nextId);
                    setActiveSlideIndex(0);
                  }}
                  options={filterCarouselDecks(allDecks, 'all').map((d) => ({
                    value: d.id,
                    label: `${d.isFavorite ? '★ ' : ''}${d.title || 'Untitled Carousel'} (${d.slides.length})`,
                  }))}
                />
              </div>
            )}

            {onSelectDeck && allDecks.length > 1 && (
              <button
                type="button"
                aria-label={
                  isEditingDeckTitle
                    ? tVis('visual:auto.doneRenamingDeck')
                    : tVis('visual:auto.renameCurrentCarouselDeck')
                }
                title={
                  isEditingDeckTitle
                    ? tVis('visual:auto.doneRenaming')
                    : tVis('visual:auto.renameDeck')
                }
                onClick={() => setIsEditingDeckTitle((v) => !v)}
                className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  isEditingDeckTitle
                    ? 'bg-[#191a1f] border-white/30 text-[#f7f8f8]'
                    : 'bg-transparent border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#111215]'
                }`}
              >
                {isEditingDeckTitle ? <Check className="w-3 h-3" /> : <Pencil className="w-3 h-3" />}
              </button>
            )}
          </div>

          <span className="w-px h-4 bg-[#191a1f] shrink-0" aria-hidden="true" />

          {/* Compact Slide & Layout Status */}
          <div className="flex items-center gap-1.5 px-1.5 shrink-0">
            <span
              data-testid="carousel-desktop-slide-number"
              className="font-mono text-[11px] font-semibold text-[#f7f8f8] tabular-nums whitespace-nowrap shrink-0"
            >
              {String(activeSlide?.slideNumber ?? safeSlideIdx + 1).padStart(2, '0')}/
              {String(deck.slides.length).padStart(2, '0')}
            </span>

            {activeReadability && (
              <span
                className={`hidden xl:inline-flex items-center gap-1 font-mono text-[10px] whitespace-nowrap ${
                  activeReadability.status === 'high'
                    ? 'text-[#22c55e]'
                    : activeReadability.status === 'medium'
                      ? 'text-[#38bdf8]'
                      : 'text-[#fb7185]'
                }`}
                title={activeReadability.recommendation}
              >
                {activeReadability.status === 'low' ? (
                  <ShieldAlert className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3" />
                )}
                {activeReadability.label}
              </span>
            )}

            {activeLayoutIssues.length === 0 ? (
              <span
                data-testid="carousel-desktop-layout-status"
                className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[#22c55e] whitespace-nowrap"
              >
                <Check className="w-3 h-3" />
                <span className="hidden lg:inline">{tVis('visual:photoCarousel.clean')}</span>
              </span>
            ) : (
              <button
                type="button"
                data-testid="carousel-desktop-layout-status"
                onClick={handleQuickFixActiveLayout}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] text-[#fb7185] bg-[#fb7185]/15 hover:bg-[#fb7185]/25 border border-[#fb7185]/40 rounded-md cursor-pointer whitespace-nowrap"
              >
                <ShieldAlert className="w-3 h-3" />
                {tVis('visual:photoCarousel.fix')}
                {activeLayoutIssues.length})
              </button>
            )}
          </div>
        </div>

        {/* Right: Undo/Redo, Canvas Options Popover (secondary actions), & Primary Export Menu */}
        <div
          data-testid="carousel-desktop-right-pill"
          className="inline-flex items-center gap-1.5 shrink-0"
        >
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            aria-label={tVis('visual:photoCarousel.undoEdit')}
            title={tVis('visual:photoCarousel.undo')}
            className="p-1.5 text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#111215] rounded-lg disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            aria-label={tVis('visual:photoCarousel.redoEdit')}
            title={tVis('visual:photoCarousel.redo')}
            className="p-1.5 text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#111215] rounded-lg disabled:opacity-30 transition-colors cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          {/* Secondary Canvas & Deck Options Popover */}
          <div ref={optionsMenuRef} className="relative">
            <button
              type="button"
              data-testid="carousel-desktop-options-btn"
              aria-expanded={optionsMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setExportMenuOpen(false);
                setOptionsMenuOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                optionsMenuOpen
                  ? 'bg-[#191a1f] text-[#f7f8f8] border-white/[0.2]'
                  : 'bg-[#111215] text-[#d0d6e0] border-[#191a1f] hover:border-white/[0.16] hover:text-[#f7f8f8]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span>{tVis('visual:photoCarousel.canvasOptions')}</span>
              <span className="font-mono text-[10px] text-[#8a8f98]">{aspectRatio}</span>
              <ChevronDown className="w-3 h-3 text-[#8a8f98]" />
            </button>

            {optionsMenuOpen && (
              <div
                role="menu"
                data-testid="carousel-desktop-options-popover"
                className="absolute right-0 top-[calc(100%+6px)] z-50 w-64 rounded-xl bg-[#111215] border border-[#191a1f] shadow-[0_18px_48px_rgba(0,0,0,0.75)] p-2 space-y-2"
              >
                {/* Aspect Ratio */}
                <div className="space-y-1">
                  <div
                    data-testid="carousel-desktop-aspect-toggle"
                    role="group"
                    aria-label={tVis('visual:photoCarousel.canvasAspectRatioPreview')}
                    className="grid grid-cols-3 gap-1 rounded-lg bg-[#08090a] border border-[#191a1f] p-0.5"
                  >
                    {(['4:5', '3:4', '16:9'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        data-testid={`desktop-ratio-${ratio.replace(':', '-')}-btn`}
                        aria-pressed={aspectRatio === ratio}
                        onClick={() =>
                          onSaveDeck({
                            ...deck,
                            aspectRatio: ratio,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                          aspectRatio === ratio
                            ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                            : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#191a1f] pt-1.5 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="desktop-toggle-guides-btn"
                    onClick={() => setShowSafeZones((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {showSafeZones ? (
                        <Eye className="w-3.5 h-3.5 text-[#38bdf8]" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[#8a8f98]" />
                      )}
                      <span>{tVis('visual:photoCarousel.guides')}</span>
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        showSafeZones ? 'bg-[#22c55e]' : 'bg-[#8a8f98]/40'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="desktop-carousel-expand-preview-btn"
                    onClick={() => {
                      setOptionsMenuOpen(false);
                      setIsPreviewExpanded(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{tVis('visual:photoCarousel.zoom')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="desktop-toolbar-snapshot-btn"
                    onClick={handleQuickSnapshot}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {snapshotSavedPulse ? (
                        <Check className="w-3.5 h-3.5 text-[#22c55e]" />
                      ) : (
                        <Camera className="w-3.5 h-3.5 text-[#38bdf8]" />
                      )}
                      <span>
                        {snapshotSavedPulse
                          ? tVis('visual:auto.saved')
                          : tVis('visual:auto.snapshot')}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    data-testid="carousel-desktop-favorite-toggle"
                    aria-pressed={Boolean(deck.isFavorite)}
                    onClick={() => onSaveDeck(toggleDeckFavorite(deck))}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Star
                        className={`w-3.5 h-3.5 ${
                          deck.isFavorite ? 'fill-[#38bdf8] text-[#38bdf8]' : 'text-[#8a8f98]'
                        }`}
                      />
                      <span>
                        {deck.isFavorite
                          ? tVis('visual:auto.removeDeckFromFavorites')
                          : tVis('visual:auto.starFavoriteCarouselDeck')}
                      </span>
                    </span>
                  </button>

                  {onCreateNewDeck && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOptionsMenuOpen(false);
                        onCreateNewDeck();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] hover:text-[#f7f8f8] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{tVis('visual:photoCarousel.newCarouselDeck')}</span>
                    </button>
                  )}
                </div>

                {(onRunDirectorPolish || onAddToPipeline) && (
                  <div className="border-t border-[#191a1f] pt-1.5 space-y-1">
                    {onRunDirectorPolish && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="carousel-desktop-director-polish-btn"
                        disabled={isPolishingDeck}
                        onClick={() => {
                          setOptionsMenuOpen(false);
                          onRunDirectorPolish();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#38bdf8] hover:bg-[#38bdf8]/10 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isPolishingDeck ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{tVis('visual:carouselStudio.directorPolish')}</span>
                      </button>
                    )}

                    {onAddToPipeline && (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="carousel-desktop-add-to-pipeline-btn"
                        aria-pressed={deckInPipeline}
                        onClick={() => {
                          setOptionsMenuOpen(false);
                          onAddToPipeline(deck);
                        }}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          deckInPipeline
                            ? 'text-[#22c55e] bg-[#22c55e]/10 hover:bg-[#22c55e]/15'
                            : 'text-[#f7f8f8] hover:bg-[#191a1f]'
                        }`}
                      >
                        {deckInPipeline ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Clapperboard className="w-3.5 h-3.5 shrink-0 text-[#8b5cf6]" />
                        )}
                        <span>
                          {deckInPipeline
                            ? tVis('visual:auto.inPipeline')
                            : tVis('visual:auto.addToPipeline')}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Export Dropdown Menu (PNG, ZIP, IG Preview, Snapshots) */}
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              data-testid="carousel-desktop-export-menu-btn"
              aria-expanded={exportMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setOptionsMenuOpen(false);
                setExportMenuOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold rounded-lg bg-[#ffffff] text-[#08090a] hover:bg-[#e7e9ee] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isExportingSingle || isExportingZip ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{tVis('visual:photoCarousel.export')}</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                data-testid="carousel-desktop-export-popover"
                className="absolute right-0 top-[calc(100%+6px)] z-50 w-52 rounded-xl bg-[#111215] border border-[#191a1f] shadow-[0_18px_48px_rgba(0,0,0,0.75)] p-1.5 space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isExportingSingle}
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleExportActivePng();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-[#f7f8f8] hover:bg-[#191a1f] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-3.5 h-3.5 text-[#38bdf8]" />
                    {tVis('visual:photoCarousel.exportSlidePng')}
                  </span>
                  <span className="font-mono text-[10px] text-[#8a8f98]">S{safeSlideIdx + 1}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={isExportingZip}
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleExportAllZip();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#38bdf8] hover:bg-[#38bdf8]/12 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <FolderArchive className="w-3.5 h-3.5" />
                    {tVis('visual:photoCarousel.downloadAllZip')}
                  </span>
                  <span className="font-mono text-[10px] opacity-80">{deck.slides.length}</span>
                </button>
                <div className="my-1 border-t border-[#191a1f]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setShowIgPreviewModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-[#191a1f] transition-colors cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>{tVis('visual:photoCarousel.igSwipeAmpGridPreview')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setShowSnapshotsModal(true);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-[#191a1f] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-[#8b5cf6]" />
                    {tVis('visual:photoCarousel.versionSnapshots')}
                  </span>
                  <span className="font-mono text-[10px] text-[#8a8f98]">
                    {deck.snapshots?.length ?? 0}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Director Polish Report Banner (if active) */}
      {directorPolishPanel && (
        <div className="hidden md:block shrink-0 px-4 py-1 z-20">
          {directorPolishPanel}
        </div>
      )}

      {/* MOBILE (< 768px) Compact Single-Row Flat Obsidian Control Bar — zero horizontal overflow */}
      <div
        data-testid="carousel-mobile-toolbar"
        className="md:hidden shrink-0 px-2.5 py-1.5 border-b border-[#191a1f] bg-[#08090a] flex items-center justify-between gap-1.5 z-30"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            data-testid="carousel-canvas-slide-number"
            className="font-mono text-[11px] font-semibold text-[#f7f8f8] tabular-nums whitespace-nowrap"
          >
            {tVis('visual:photoCarousel.slide')}{' '}
            {String(activeSlide?.slideNumber ?? safeSlideIdx + 1).padStart(2, '0')}/
            {String(deck.slides.length).padStart(2, '0')}
          </span>

          {activeLayoutIssues.length === 0 ? (
            <span
              data-testid="carousel-layout-status"
              className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[#22c55e] whitespace-nowrap"
            >
              <Check className="w-3 h-3" />
            </span>
          ) : (
            <button
              type="button"
              data-testid="carousel-layout-status"
              onClick={handleQuickFixActiveLayout}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] text-[#fb7185] bg-[#fb7185]/15 border border-[#fb7185]/40 rounded cursor-pointer whitespace-nowrap"
            >
              <ShieldAlert className="w-3 h-3" />
              {tVis('visual:photoCarousel.fix')}
              {activeLayoutIssues.length})
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            aria-label={tVis('visual:photoCarousel.undoEdit')}
            className="p-2 text-[#8a8f98] hover:text-[#f7f8f8] bg-[#111215] border border-[#191a1f] rounded-lg disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            aria-label={tVis('visual:photoCarousel.redoEdit')}
            className="p-2 text-[#8a8f98] hover:text-[#f7f8f8] bg-[#111215] border border-[#191a1f] rounded-lg disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          {/* Mobile Canvas Options Popover */}
          <div ref={mobileOptionsMenuRef} className="relative">
            <button
              type="button"
              data-testid="carousel-mobile-options-btn"
              aria-expanded={mobileOptionsMenuOpen}
              aria-label={tVis('visual:photoCarousel.canvasOptions')}
              onClick={() => setMobileOptionsMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-2 text-[11px] font-medium text-[#d0d6e0] bg-[#111215] border border-[#191a1f] rounded-lg cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            {mobileOptionsMenuOpen && (
              <div
                role="menu"
                data-testid="carousel-mobile-options-popover"
                className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl bg-[#111215] border border-[#191a1f] shadow-[0_18px_48px_rgba(0,0,0,0.8)] p-2 space-y-1.5"
              >
                <div
                  data-testid="canvas-aspect-ratio-toggle"
                  role="group"
                  aria-label={tVis('visual:photoCarousel.canvasAspectRatioPreview')}
                  className="grid grid-cols-3 gap-1 rounded-lg bg-[#08090a] border border-[#191a1f] p-0.5"
                >
                  {(['4:5', '3:4', '16:9'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      data-testid={`canvas-ratio-${ratio.replace(':', '-')}-btn`}
                      aria-pressed={aspectRatio === ratio}
                      onClick={() =>
                        onSaveDeck({
                          ...deck,
                          aspectRatio: ratio,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className={`py-1.5 text-[11px] font-mono tabular-nums rounded-md cursor-pointer ${
                        aspectRatio === ratio
                          ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                          : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="toggle-ai-lines-btn"
                  onClick={() => setShowSafeZones((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    {showSafeZones ? <Eye className="w-3.5 h-3.5 text-[#38bdf8]" /> : <EyeOff className="w-3.5 h-3.5 text-[#8a8f98]" />}
                    <span>{tVis('visual:photoCarousel.guides')}</span>
                  </span>
                  <span className={`w-2 h-2 rounded-full ${showSafeZones ? 'bg-[#22c55e]' : 'bg-[#8a8f98]/40'}`} />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="carousel-expand-preview-btn"
                  onClick={() => {
                    setMobileOptionsMenuOpen(false);
                    setIsPreviewExpanded(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>{tVis('visual:photoCarousel.zoom')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="toolbar-snapshot-btn"
                  onClick={() => {
                    handleQuickSnapshot();
                    setMobileOptionsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#d0d6e0] hover:bg-[#191a1f] cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>{snapshotSavedPulse ? tVis('visual:auto.saved') : tVis('visual:auto.snapshot')}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={isExportingZip}
                  onClick={() => {
                    setMobileOptionsMenuOpen(false);
                    void handleExportAllZip();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#38bdf8] hover:bg-[#38bdf8]/10 cursor-pointer disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <FolderArchive className="w-3.5 h-3.5" />
                    <span>{tVis('visual:photoCarousel.downloadAllZip')}</span>
                  </span>
                  <span className="font-mono text-[10px]">{deck.slides.length}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isExportingSingle}
            onClick={() => void handleExportActivePng()}
            className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e7e9ee] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isExportingSingle ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Download className="w-3 h-3" />
            )}
            <span>{tVis('visual:photoCarousel.png')}</span>
          </button>
        </div>
      </div>

      {/* Always-Visible Centered Live Preview Stage (portaled to body at z-[95] when Zoom is active) */}
      {(() => {
        const previewCanvasInner = (
          <>
            {/* Mobile (< 768px) Top Status / Validation Alert — wraps 2+ lines cleanly with separate dismiss column & Upload Photos recovery CTA */}
            {(aiError || aiStatus || exportToast) && (
              <div
                data-testid="carousel-mobile-status-alert"
                className={`md:hidden absolute ${
                  isPreviewExpanded ? 'top-3' : 'top-1.5'
                } left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[366px] px-3 py-2 rounded-xl bg-[#111215]/95 border ${
                  aiError ? 'border-[#F87171]/60' : 'border-white/15'
                } shadow-[0_12px_32px_rgba(0,0,0,0.75)] grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 text-[11px] backdrop-blur-xl`}
              >
                <div className="min-w-0 space-y-1.5">
                  {aiError ? (
                    <>
                      <p role="alert" className="text-[#FCA5A5] whitespace-normal break-words leading-snug">
                        {aiError}
                      </p>
                      {!activePhotoUrl && (
                        <button
                          type="button"
                          data-testid="carousel-error-upload-photos-btn"
                          onClick={() => {
                            setAiError(null);
                            replaceTargetIndexRef.current = safeSlideIdx;
                            bulkUploadInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-[11px] font-semibold cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>{tVis('visual:photoCarousel.uploadPhotosAction')}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <p role="status" className="text-[#f7f8f8] whitespace-normal break-words leading-snug">
                      {exportToast || aiStatus}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={tVis('visual:photoCarousel.dismissNotice')}
                  onClick={() => {
                    setAiError(null);
                    setAiStatus(null);
                    setExportToast(null);
                  }}
                  className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Desktop (>= 768px) Snapshot / Status Toast — portaled to bottom-right safe zone so Slide 1 @handle is never covered */}
            {(aiError || aiStatus || exportToast) &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  data-testid="carousel-desktop-status-toast"
                  className={`hidden md:flex fixed bottom-5 right-5 z-[85] max-w-md px-3.5 py-2 rounded-xl bg-[#111215]/95 border ${
                    aiError ? 'border-[#F87171]/60' : 'border-white/15'
                  } shadow-[0_16px_48px_rgba(0,0,0,0.72)] items-center gap-2.5 text-xs backdrop-blur-xl`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      aiError ? 'bg-[#F87171]' : 'bg-[#ffffff]'
                    }`}
                  />
                  {aiError ? (
                    <p role="alert" className="text-[#FCA5A5] truncate">
                      {aiError}
                    </p>
                  ) : (
                    <p role="status" className="text-[#7dd3fc] truncate">
                      {exportToast || aiStatus}
                    </p>
                  )}
                  <button
                    type="button"
                    aria-label={tVis('visual:photoCarousel.dismissNotice')}
                    onClick={() => {
                      setAiError(null);
                      setAiStatus(null);
                      setExportToast(null);
                    }}
                    className="text-[#7D939E] hover:text-[#F1F5F6] shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>,
                document.body
              )}

        {/* Previous Slide Button */}
        {deck.slides.length > 1 && (
          <button
            type="button"
            aria-label={tVis('visual:photoCarousel.previousSlide')}
            disabled={safeSlideIdx === 0}
            onClick={() => {
              setIsPlayingPreview(false);
              navigateToSlide(Math.max(0, safeSlideIdx - 1));
            }}
            className="absolute left-1.5 sm:left-4 z-20 w-10 h-10 rounded-full flex items-center justify-center bg-[#0A1116]/80 md:bg-[#0D1016]/75 md:backdrop-blur-xl hover:bg-[#14232C] md:hover:bg-[#161B24] border border-[#233440]/85 md:border-white/[0.09] md:hover:border-[#38bdf8]/45 text-[#D7E2E7] hover:text-white disabled:opacity-25 transition-all cursor-pointer shadow-lg"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {/* Next Slide Button */}
        {deck.slides.length > 1 && (
          <button
            type="button"
            aria-label={tVis('visual:photoCarousel.nextSlide')}
            disabled={safeSlideIdx >= deck.slides.length - 1}
            onClick={() => {
              setIsPlayingPreview(false);
              navigateToSlide(Math.min(deck.slides.length - 1, safeSlideIdx + 1));
            }}
            className="absolute right-1.5 sm:right-4 z-20 w-10 h-10 rounded-full flex items-center justify-center bg-[#0A1116]/80 md:bg-[#0D1016]/75 md:backdrop-blur-xl hover:bg-[#14232C] md:hover:bg-[#161B24] border border-[#233440]/85 md:border-white/[0.09] md:hover:border-[#38bdf8]/45 text-[#D7E2E7] hover:text-white disabled:opacity-25 transition-all cursor-pointer shadow-lg"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {/* Live WYSIWYG Photo Canvas — always sized to fit 100% inside stageBounds */}
        <div
          ref={canvasFrameRef}
          data-testid="carousel-live-canvas"
          data-aspect-ratio={aspectRatio}
          data-transition={slideTransition}
          data-slide-number={activeSlide?.slideNumber ?? safeSlideIdx + 1}
          data-visual-refresh-tick={visualRefreshTick}
          data-applied-layout={activeDesign.appliedPresetId || ''}
          data-photo-pan-mode={isPhotoPanMode && activePhotoUrl ? 'true' : 'false'}
          onPointerDown={handleCanvasPhotoPanDown}
          onPointerMove={handleCanvasPhotoPanMove}
          onPointerUp={handleCanvasPhotoPanUp}
          onPointerCancel={handleCanvasPhotoPanUp}
          className={`relative rounded-md md:rounded-xl overflow-hidden border border-[#24353F] md:border-white/[0.10] bg-[#070B0E] select-none shadow-[0_18px_48px_rgba(0,0,0,0.65)] md:shadow-[0_24px_70px_rgba(0,0,0,0.72)] shrink-0 ${
            isPhotoPanMode && activePhotoUrl ? 'cursor-move ring-2 ring-[#2BB3C0]/70' : ''
          }`}
          style={{
            width: `${Math.round(fittedPreviewW)}px`,
            height: `${Math.round(fittedPreviewH)}px`,
            touchAction: 'none',
          }}
        >
              <div
                key={`slide-stage-${activeSlide?.id ?? safeSlideIdx}-${transitionTick}-${visualRefreshTick}`}
                className={`absolute inset-0 ${slideTransitionClass}`}
              >
              {/* Cover-cropped Photo Layer (supports seamless multi-slide panoramic split) */}
              {activePhotoUrl ? (
                activeDesign.panoramic ? (
                  <div
                    data-testid="carousel-panoramic-photo"
                    data-pano-slice={`${activeDesign.panoramic.sliceIndex + 1}/${activeDesign.panoramic.spanCount}`}
                    className="absolute inset-0 overflow-hidden pointer-events-none"
                  >
                    <div
                      className="relative h-full"
                      style={{
                        width: `${activeDesign.panoramic.spanCount * 100}%`,
                        left: `-${activeDesign.panoramic.sliceIndex * 100}%`,
                      }}
                    >
                      <img
                        data-testid="carousel-canvas-photo"
                        src={activePhotoUrl}
                        alt={activeDesign.photoName || tVis('visual:auto.slidePanoramicPhoto', { v1: safeSlideIdx + 1 })}
                        draggable={false}
                        className="w-full h-full object-cover"
                        style={{
                          objectPosition: `50% ${50 - activeDesign.photoPanY}%`,
                          transform: `scale(${activeDesign.photoZoom})`,
                          transformOrigin: 'center center',
                          filter: buildCssImageFilter(activeDesign.imageAdjustments),
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <img
                    data-testid="carousel-canvas-photo"
                    src={activePhotoUrl}
                    alt={activeDesign.photoName || tVis('visual:auto.slidePhoto', { v1: safeSlideIdx + 1 })}
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    style={{
                      objectPosition: `${50 - activeDesign.photoPanX}% ${50 - activeDesign.photoPanY}%`,
                      transform: `scale(${activeDesign.photoZoom})`,
                      transformOrigin: 'center center',
                      filter: buildCssImageFilter(activeDesign.imageAdjustments),
                    }}
                  />
                )
              ) : activeDesign.appliedPresetId?.startsWith('layout-') ? (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      activeDesign.backgroundColor && activeDesign.backgroundColor !== '#070B0E'
                        ? activeDesign.backgroundColor
                        : 'radial-gradient(circle at 50% 25%, #16181f 0%, #0d0e12 62%, #08090a 100%)',
                  }}
                />
              ) : (
                <div
                  className={`absolute inset-0 pointer-events-none flex flex-col items-center gap-1.5 px-4 text-center ${
                    activeDesign.scrim.type === 'mid-fade-top'
                      ? 'justify-end pb-8'
                      : 'justify-start pt-5 sm:pt-8'
                  }`}
                  style={{
                    background: activeDesign.scrim.type.startsWith('mid-')
                      ? 'linear-gradient(165deg, #1b1d24 0%, #111215 52%, #08090a 100%)'
                      : activeDesign.backgroundColor
                        ? activeDesign.backgroundColor
                        : 'linear-gradient(to bottom, #111215, #08090a)',
                  }}
                >
                  <ImagePlus className="w-5 h-5 text-[#8a8f98]/60" />
                  <p className="text-[11px] sm:text-xs text-[#8a8f98] max-w-[230px] leading-snug">
                    {tVis('visual:photoCarousel.useSlidesBelowOrUpload', { number: safeSlideIdx + 1 })}
                  </p>
                </div>
              )}

              {/* Adaptive Directional & Displacement Scrim Overlay */}
              <CarouselDisplacementOverlayLayer design={activeDesign} testIdPrefix="carousel-canvas" />

              {/* Analog Film Grain Texture Overlay */}
              {Boolean(activeDesign.filmGrain && activeDesign.filmGrain > 0.005) && (
                <div
                  data-testid="carousel-film-grain-overlay"
                  className="absolute inset-0 pointer-events-none z-10"
                  style={{
                    backgroundImage: FILM_GRAIN_SVG_URI,
                    opacity: Math.min(0.45, (activeDesign.filmGrain ?? 0) * 1.25),
                    mixBlendMode: 'overlay',
                  }}
                />
              )}

              {/* Editorial Frame Style Overlay */}
              {activeDesign.frameStyle === 'hairline' && (
                <div
                  data-testid="carousel-frame-overlay"
                  className="absolute pointer-events-none z-15"
                  style={{
                    inset: '3.8%',
                    border: `1.5px solid ${activeDesign.textLayers.find((l) => l.role === 'headline')?.color || '#F4F4F0'}66`,
                  }}
                />
              )}
              {activeDesign.frameStyle === 'editorial-mat' && (
                <div
                  data-testid="carousel-frame-overlay"
                  className="absolute inset-0 pointer-events-none z-15"
                  style={{
                    border: `${Math.max(8, Math.round(canvasWidthPx * 0.028))}px solid ${activeDesign.backgroundColor || '#F5F2EB'}`,
                    boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.14)',
                  }}
                />
              )}
              {activeDesign.frameStyle === 'cinema-bars' && (
                <>
                  <div
                    data-testid="carousel-frame-overlay"
                    className="absolute top-0 left-0 right-0 pointer-events-none z-15 bg-[#050709]"
                    style={{ height: '5.5%' }}
                  />
                  <div
                    className="absolute bottom-0 left-0 right-0 pointer-events-none z-15 bg-[#050709]"
                    style={{ height: '5.5%' }}
                  />
                </>
              )}

              {/* 6% Safe Margin Boundary Overlay (strictly obeys AI Lines toggle) */}
              {showSafeZones && (
                <div
                  data-testid="carousel-safe-margin-overlay"
                  data-breached={hasSafeMarginBreach ? 'true' : 'false'}
                  className={`absolute pointer-events-none z-15 border border-dashed rounded-sm ${
                    hasSafeMarginBreach
                      ? 'border-[#F87171]/90 bg-[#F87171]/[0.03]'
                      : 'border-[#2BB3C0]/55'
                  }`}
                  style={{
                    top: `${CAROUSEL_SAFE_MARGIN_PCT.top}%`,
                    right: `${CAROUSEL_SAFE_MARGIN_PCT.right}%`,
                    bottom: `${CAROUSEL_SAFE_MARGIN_PCT.bottom}%`,
                    left: `${CAROUSEL_SAFE_MARGIN_PCT.left}%`,
                  }}
                >
                  <span
                    className={`inline-block px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider rounded-br ${
                      hasSafeMarginBreach
                        ? 'bg-[#7F1D1D]/95 text-[#FECACA]'
                        : 'bg-black/75 text-[#7DE3ED]'
                    }`}
                  >
                    {hasSafeMarginBreach
                      ? tVis('visual:auto.safeMarginBreachFrame', { v1: CAROUSEL_SAFE_MARGIN_PCT.top })
                      : tVis('visual:auto.safeMargin', { v1: CAROUSEL_SAFE_MARGIN_PCT.top })}
                  </span>
                </div>
              )}

              {/* AI Protected Key Visual Element Zones + 3% Safe-Margin Halo Overlay (strictly obeys AI Lines toggle) */}
              {showSafeZones &&
                canvasProtectedZones.map((zone, zIdx) => {
                  const bufLeft = Math.max(0, zone.x - CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT);
                  const bufTop = Math.max(0, zone.y - CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT);
                  const bufRight = Math.min(100, zone.x + zone.w + CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT);
                  const bufBottom = Math.min(100, zone.y + zone.h + CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT);
                  return (
                    <React.Fragment key={`zone-${zIdx}`}>
                      <div
                        data-testid="carousel-protected-zone-safe-margin"
                        className="absolute z-14 border border-dotted border-[#38bdf8]/55 bg-[#38bdf8]/[0.05] pointer-events-none rounded-sm"
                        style={{
                          left: `${bufLeft}%`,
                          top: `${bufTop}%`,
                          width: `${Math.max(4, bufRight - bufLeft)}%`,
                          height: `${Math.max(4, bufBottom - bufTop)}%`,
                        }}
                      />
                      <div
                        data-testid="carousel-protected-zone"
                        className="absolute z-15 border border-dashed border-[#38bdf8]/90 bg-[#38bdf8]/15 pointer-events-none"
                        style={{
                          left: `${zone.x}%`,
                          top: `${zone.y}%`,
                          width: `${zone.w}%`,
                          height: `${zone.h}%`,
                        }}
                      >
                        <span className="inline-block px-1 py-0.5 text-[9px] font-mono bg-black/85 text-[#38bdf8]">{tVis('visual:photoCarousel.keyVisual')}{zone.label} (+{CAROUSEL_VISUAL_ELEMENT_SAFE_MARGIN_PCT}{tVis('visual:photoCarousel.margin')}</span>
                      </div>
                    </React.Fragment>
                  );
                })}

              {/* Rule-of-Thirds & Center Alignment Grid (visible while panning or moving layers) */}
              {(isPhotoPanMode || snapGuides.active || snapGuides.x !== null || snapGuides.y !== null) && (
                <div
                  data-testid="carousel-alignment-grid"
                  className="absolute inset-0 pointer-events-none z-20"
                >
                  <div className="absolute top-0 bottom-0 left-[33.3%] border-l border-dashed border-white/25" />
                  <div className="absolute top-0 bottom-0 left-[66.7%] border-l border-dashed border-white/25" />
                  <div className="absolute left-0 right-0 top-[33.3%] border-t border-dashed border-white/25" />
                  <div className="absolute left-0 right-0 top-[66.7%] border-t border-dashed border-white/25" />
                  <div className="absolute top-0 bottom-0 left-1/2 border-l border-dotted border-[#2BB3C0]/40" />
                  <div className="absolute left-0 right-0 top-1/2 border-t border-dotted border-[#2BB3C0]/40" />
                </div>
              )}

              {/* Smart Magnetic Snapping Guides (visible during layer drag or image pan snap) */}
              {snapGuides.x !== null && (
                <div
                  data-testid="carousel-snap-guide-x"
                  className="absolute top-0 bottom-0 w-px bg-[#2BB3C0] pointer-events-none z-30"
                  style={{ left: `${snapGuides.x}%` }}
                >
                  {snapGuides.labelX && (
                    <span className="absolute top-2 left-1 px-1 py-0.5 text-[9px] font-mono font-semibold bg-[#070B0E]/90 text-[#7DE3ED] border border-[#2BB3C0]/60 rounded whitespace-nowrap">
                      {snapGuides.labelX}
                    </span>
                  )}
                </div>
              )}
              {snapGuides.y !== null && (
                <div
                  data-testid="carousel-snap-guide-y"
                  className="absolute left-0 right-0 h-px bg-[#2BB3C0] pointer-events-none z-30"
                  style={{ top: `${snapGuides.y}%` }}
                >
                  {snapGuides.labelY && (
                    <span className="absolute left-2 top-1 px-1 py-0.5 text-[9px] font-mono font-semibold bg-[#070B0E]/90 text-[#7DE3ED] border border-[#2BB3C0]/60 rounded whitespace-nowrap">
                      {snapGuides.labelY}
                    </span>
                  )}
                </div>
              )}

              {/* Interactive Draggable Text Layers */}
              {activeDesign.textLayers.map((layer) => {
                const isLayerSelected = activeLayer?.id === layer.id;
                const layerIssueTag = flaggedLayerIssueMap.get(layer.id) ?? null;
                const showLayerIssue = showSafeZones && Boolean(layerIssueTag);
                const transformedText =
                  layer.textTransform === 'uppercase'
                    ? layer.text.toUpperCase()
                    : layer.textTransform === 'lowercase'
                      ? layer.text.toLowerCase()
                      : layer.text;
                const segments = parseAccentTextSegments(transformedText);
                const fontSizePx = Math.max(4, layer.fontSize * scaleFactor);
                const { r: br, g: bg, b: bb } = hexToRgb(layer.backdropColor || '#0B1116');
                const backdropBg =
                  layer.backdrop === 'solid'
                    ? `rgba(${br}, ${bg}, ${bb}, 0.86)`
                    : layer.backdrop === 'frost'
                      ? `rgba(${br}, ${bg}, ${bb}, 0.56)`
                      : 'transparent';

                return (
                  <div
                    key={layer.id}
                    data-testid={`carousel-text-layer-${layer.role}`}
                    data-layout-issue={showLayerIssue ? 'true' : 'false'}
                    onPointerDown={(e) => handleLayerPointerDown(e, layer)}
                    onPointerMove={handleLayerPointerMove}
                    onPointerUp={handleLayerPointerUp}
                    onPointerCancel={handleLayerPointerUp}
                    style={{
                      left: `${layer.x}%`,
                      top: `${layer.y}%`,
                      width: `${layer.maxWidth}%`,
                      transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
                      textAlign: layer.align,
                    }}
                    className={`absolute z-20 rounded transition-shadow ${
                      isPhotoPanMode && activePhotoUrl
                        ? 'pointer-events-none opacity-85'
                        : 'cursor-grab active:cursor-grabbing'
                    } ${
                      showLayerIssue
                        ? 'ring-2 ring-[#F87171] ring-offset-1 ring-offset-black/40 bg-[#F87171]/10'
                        : isLayerSelected
                          ? 'ring-1 ring-[#2BB3C0] ring-offset-1 ring-offset-transparent'
                          : 'hover:ring-1 hover:ring-white/35'
                    }`}
                  >
                    {showLayerIssue && layerIssueTag && (
                      <span
                        data-testid={`carousel-layer-issue-badge-${layer.role}`}
                        className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider bg-[#7F1D1D] text-[#FECACA] border border-[#F87171]/70 rounded shadow"
                      >
                        {layerIssueTag}
                      </span>
                    )}
                    {(() => {
                      const effectResult = computeCssTextEffectStyle(
                        layer,
                        fontSizePx,
                        scaleFactor,
                        activeDesign.scrim.color || activeDesign.backgroundColor || '#070B0E'
                      );
                      return (
                        <div
                          style={{
                            fontFamily: buildUnicodeSafeFontStack(layer.fontFamily),
                            fontSize: `${fontSizePx}px`,
                            fontWeight: layer.fontWeight,
                            lineHeight: layer.lineHeight,
                            letterSpacing: `${layer.letterSpacing}em`,
                            fontStyle: layer.italic ? 'italic' : 'normal',
                            color: layer.color,
                            backgroundColor: backdropBg,
                            backdropFilter: layer.backdrop === 'frost' ? 'blur(8px)' : undefined,
                            padding:
                              layer.backdrop !== 'none'
                                ? `${Math.max(4, fontSizePx * 0.3)}px ${Math.max(8, fontSizePx * 0.45)}px`
                                : '2px 4px',
                            borderRadius: layer.backdrop !== 'none' ? `${Math.max(4, fontSizePx * 0.22)}px` : undefined,
                            ...(effectResult.containerStyle as React.CSSProperties),
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                          }}
                        >
                          <span style={effectResult.highlightSpanStyle as React.CSSProperties | undefined}>
                            {segments.map((seg, segIdx) => (
                              <span
                                key={segIdx}
                                style={
                                  seg.accent
                                    ? {
                                        fontFamily: buildUnicodeSafeFontStack(layer.accentFontFamily),
                                        color: layer.accentColor,
                                        fontSize:
                                          layer.accentFontFamily === 'Caveat' ||
                                          layer.accentFontFamily === 'Dancing Script'
                                            ? `${fontSizePx * 1.18}px`
                                            : `${fontSizePx}px`,
                                        fontWeight:
                                          layer.accentFontFamily === 'Caveat' ||
                                          layer.accentFontFamily === 'Dancing Script'
                                            ? 600
                                            : 500,
                                        fontStyle:
                                          layer.accentFontFamily === 'Playfair Display' ||
                                          layer.accentFontFamily === 'Cormorant Garamond' ||
                                          layer.accentFontFamily === 'Instrument Serif' ||
                                          layer.accentFontFamily === 'Lora' ||
                                          layer.accentFontFamily === 'Fraunces' ||
                                          layer.accentFontFamily === 'EB Garamond' ||
                                          layer.accentFontFamily === 'Bodoni Moda'
                                            ? 'italic'
                                            : 'normal',
                                        letterSpacing: '0em',
                                      }
                                    : undefined
                                }
                              >
                                {seg.text}
                              </span>
                            ))}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}

              {/* Feature 4: Corner Visual Badges & Progress Indicators */}
              {(activeDesign.badges ?? []).map((badge) => {
                const cornerClass =
                  badge.corner === 'top-left'
                    ? 'top-3 left-3'
                    : badge.corner === 'top-right'
                      ? 'top-3 right-3'
                      : badge.corner === 'bottom-left'
                        ? 'bottom-3 left-3'
                        : 'bottom-3 right-3';
                const accent = badge.accentColor || '#38bdf8';

                if (badge.kind === 'progress-dots') {
                  return (
                    <div
                      key={badge.id}
                      data-testid={`carousel-canvas-badge-${badge.kind}`}
                      className={`absolute ${cornerClass} z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/75 border border-white/15 pointer-events-none`}
                    >
                      {deck.slides.map((_, dotIdx) => (
                        <span
                          key={dotIdx}
                          className="h-1.5 rounded-full transition-all"
                          style={{
                            width: dotIdx === safeSlideIdx ? '14px' : '5px',
                            backgroundColor: dotIdx === safeSlideIdx ? accent : 'rgba(255,255,255,0.34)',
                          }}
                        />
                      ))}
                    </div>
                  );
                }

                const label = formatBadgeDisplayLabel(badge, safeSlideIdx, deck.slides.length);
                return (
                  <div
                    key={badge.id}
                    data-testid={`carousel-canvas-badge-${badge.kind}`}
                    className={`absolute ${cornerClass} z-20 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold pointer-events-none`}
                    style={{
                      backgroundColor: badge.kind === 'swipe-arrow' ? accent : 'rgba(7, 11, 14, 0.8)',
                      color: badge.kind === 'swipe-arrow' ? '#070B0E' : '#F1F5F6',
                      border: `1px solid ${accent}88`,
                    }}
                  >
                    {label}
                  </div>
                );
              })}
              </div>
            </div>

        {/* Floating Quick Layer Action Bar (shown when dock is collapsed or fullscreen zoom is active) */}
        {activeLayer && (activeDockGroup === null || isPreviewExpanded) && (
          <div
            data-testid="carousel-quick-layer-bar"
            className="absolute bottom-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 md:px-3 py-1 md:py-1.5 rounded-md md:rounded-full bg-[#0A131A]/92 md:bg-[#0D1016]/90 border border-[#243742] md:border-white/[0.09] shadow-lg md:shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl max-w-[94%] overflow-x-auto no-scrollbar"
          >
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED] md:text-[#38bdf8] px-1 whitespace-nowrap">
              {activeLayer.role}
            </span>
            <button
              type="button"
              aria-label={tVis('visual:photoCarousel.decreaseSelectedTextSize')}
              onClick={() =>
                updateActiveLayer({ fontSize: Math.max(18, activeLayer.fontSize - 4) })
              }
              className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#E2EBEE] bg-[#111E26] md:bg-white/[0.05] hover:bg-[#1A2D39] md:hover:bg-white/[0.10] border border-[#263A46] md:border-white/[0.08] rounded md:rounded-lg cursor-pointer"
            >
              A-
            </button>
            <button
              type="button"
              aria-label={tVis('visual:photoCarousel.increaseSelectedTextSize')}
              onClick={() =>
                updateActiveLayer({ fontSize: Math.min(140, activeLayer.fontSize + 4) })
              }
              className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#E2EBEE] bg-[#111E26] md:bg-white/[0.05] hover:bg-[#1A2D39] md:hover:bg-white/[0.10] border border-[#263A46] md:border-white/[0.08] rounded md:rounded-lg cursor-pointer"
            >
              A+
            </button>
            <span className="w-px h-3.5 bg-[#243742] md:bg-white/[0.08] mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={() => {
                setIsPreviewExpanded(false);
                setActiveDockGroup('text');
              }}
              className="px-1.5 md:px-2 py-0.5 text-[10px] font-medium text-[#D7E2E7] hover:text-white bg-[#0F1B22] md:bg-white/[0.04] border border-[#233440] md:border-white/[0.08] rounded md:rounded-lg cursor-pointer whitespace-nowrap"
            >{tVis('visual:photoCarousel.editText')}</button>
            <button
              type="button"
              onClick={() => {
                setIsPreviewExpanded(false);
                setActiveDockGroup('fonts');
              }}
              className="px-1.5 md:px-2 py-0.5 text-[10px] font-medium text-[#D7E2E7] hover:text-white bg-[#0F1B22] md:bg-white/[0.04] border border-[#233440] md:border-white/[0.08] rounded md:rounded-lg cursor-pointer whitespace-nowrap"
            >{tVis('visual:photoCarousel.fonts')}</button>
            <button
              type="button"
              onClick={() => {
                setIsPreviewExpanded(false);
                setActiveDockGroup('colors');
              }}
              className="px-1.5 md:px-2 py-0.5 text-[10px] font-medium text-[#D7E2E7] hover:text-white bg-[#0F1B22] md:bg-white/[0.04] border border-[#233440] md:border-white/[0.08] rounded md:rounded-lg cursor-pointer whitespace-nowrap"
            >{tVis('visual:photoCarousel.colors')}</button>
          </div>
        )}
        </>
        );

        if (isPreviewExpanded && typeof document !== 'undefined') {
          return (
            <>
              <div
                ref={stageContainerRef}
                aria-hidden="true"
                className="flex-1 min-h-0"
              />
              {createPortal(
                <div
                  data-testid="carousel-live-preview-stage"
                  data-expanded="true"
                  className="fixed inset-0 z-[95] flex flex-col bg-[#07090D]/95 backdrop-blur-xl overflow-hidden"
                >
                  <div className="shrink-0 px-6 py-4 px-safe pt-[max(1rem,env(safe-area-inset-top))] flex items-center justify-between gap-3">
                    <span className="px-3 py-1.5 rounded-xl bg-[#111215]/90 backdrop-blur-xl border border-white/[0.1] font-mono text-xs font-semibold text-[#f7f8f8] truncate">
                      {tVis('visual:photoCarousel.slide')}{' '}
                      {String(activeSlide?.slideNumber ?? safeSlideIdx + 1).padStart(2, '0')}/
                      {String(deck.slides.length).padStart(2, '0')}{' '}
                      {tVis('visual:photoCarousel.dragTextDirectly')}
                    </span>
                    <button
                      type="button"
                      data-testid="carousel-collapse-preview-btn"
                      onClick={() => setIsPreviewExpanded(false)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer shadow-lg shrink-0"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>{tVis('visual:photoCarousel.done')}</span>
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 relative flex items-center justify-center px-6 pb-16">
                    {previewCanvasInner}
                  </div>
                </div>,
                document.body
              )}
            </>
          );
        }

        return (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#08090a]">
            {/* Collision-free Empty-Photo Upload Bar rendered OUTSIDE the canvas so editable text layers never block taps */}
            {!activePhotoUrl && (
              <div
                data-testid="carousel-empty-photo-upload-bar"
                className="shrink-0 px-3 py-1.5 border-b border-[#191a1f] bg-[#111215] flex items-center justify-center gap-2 z-20"
              >
                <button
                  type="button"
                  data-testid="carousel-empty-photo-upload-btn"
                  onClick={() => {
                    replaceTargetIndexRef.current = safeSlideIdx;
                    singleUploadInputRef.current?.click();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[32px] px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{tVis('visual:photoCarousel.uploadPhotoSlide', { number: safeSlideIdx + 1 })}</span>
                </button>
              </div>
            )}
            <div
              ref={stageContainerRef}
              data-testid="carousel-live-preview-stage"
              data-expanded="false"
              className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden px-1.5 sm:px-6 py-1 sm:py-2 bg-[#08090a]"
            >
              {previewCanvasInner}
            </div>
          </div>
        );
      })()}

      {/* Bottom Categorized Tool Dock — 5 scannable primary groups with in-tray sub-tabs */}
      <StudioBottomDock
        items={carouselDockItems}
        activeGroup={activePrimaryDock}
        onSelectGroup={selectGroupedDock}
        onCollapse={() => setActiveDockGroup(null)}
        testIdPrefix="carousel-dock"
        variant="floating-pill"
        floatingMode="contained"
        isTallTray={isTallTray}
        onToggleTallTray={() => setIsTallTray((prev) => !prev)}
        trayHeaderActions={
          activePrimaryDock === 'slides' ? (
            <button
              type="button"
              onClick={() => bulkUploadInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold bg-[#ffffff] text-[#08090a] hover:bg-[#e7e9ee] rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <Upload className="w-3 h-3" />
              {tVis('visual:photoCarousel.upload')}
            </button>
          ) : activePrimaryDock === 'typography' ? (
            <div
              data-testid="carousel-dock-subtabs-typography"
              role="tablist"
              aria-label={tVis('visual:photoCarousel.dock.typography')}
              className="inline-flex items-center rounded-lg bg-[#08090a] border border-[#191a1f] p-0.5"
            >
              {(
                [
                  { id: 'text' as const, label: tVis('visual:photoCarousel.dock.tabText') },
                  { id: 'fonts' as const, label: tVis('visual:photoCarousel.dock.tabFonts') },
                  { id: 'colors' as const, label: tVis('visual:photoCarousel.dock.tabColors') },
                  { id: 'styles' as const, label: tVis('visual:photoCarousel.dock.tabStyles') },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={activeDockGroup === sub.id}
                  data-testid={`carousel-dock-subtab-${sub.id}`}
                  onClick={() => {
                    setLastTypographySubTab(sub.id);
                    setActiveDockGroup(sub.id);
                  }}
                  className={`px-2 py-1 text-[10px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeDockGroup === sub.id
                      ? 'bg-[#ffffff] text-[#08090a]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          ) : activePrimaryDock === 'canvas' ? (
            <div
              data-testid="carousel-dock-subtabs-canvas"
              role="tablist"
              aria-label={tVis('visual:photoCarousel.dock.canvas')}
              className="inline-flex items-center rounded-lg bg-[#08090a] border border-[#191a1f] p-0.5"
            >
              {(
                [
                  { id: 'visual' as const, label: tVis('visual:photoCarousel.dock.tabVisual') },
                  { id: 'layout' as const, label: tVis('visual:photoCarousel.dock.tabLayout') },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={activeDockGroup === sub.id}
                  data-testid={`carousel-dock-subtab-${sub.id}`}
                  onClick={() => {
                    setLastCanvasSubTab(sub.id);
                    setActiveDockGroup(sub.id);
                  }}
                  className={`px-2.5 py-1 text-[10px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeDockGroup === sub.id
                      ? 'bg-[#ffffff] text-[#08090a]'
                      : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        {activeDockGroup === "slides" && (
          <CarouselSlidesDockPanel
            deck={deck}
            safeSlideIdx={safeSlideIdx}
            aspectRatio={aspectRatio}
            activeDesign={activeDesign}
            uploadedCount={uploadedCount}
            photoUrls={photoUrls}
            slideOrder={slideOrder}
            visualRefreshTick={visualRefreshTick}
            deckTransition={deckTransition}
            isPlayingPreview={isPlayingPreview}
            onTogglePlayingPreview={() => setIsPlayingPreview((prev) => !prev)}
            onChangeDeckTransition={(next) => {
              onSaveDeck({
                ...deck,
                slideTransition: next,
                updatedAt: new Date().toISOString(),
              });
              setTransitionTick((t) => t + 1);
            }}
            onChangeActiveSlideTransition={handleSetActiveSlideTransition}
            onApplyActiveTransitionToAll={handleApplyActiveTransitionToAll}
            onSetSlideCount={handleSetSlideCount}
            onRequestBulkUpload={() => bulkUploadInputRef.current?.click()}
            onRequestReplacePhoto={(idx) => {
              replaceTargetIndexRef.current = idx;
              singleUploadInputRef.current?.click();
            }}
            onSelectSlide={(idx) => {
              setIsPlayingPreview(false);
              navigateToSlide(idx);
            }}
            onMoveSlide={handleMoveSlide}
            onReorderSlide={handleReorderSlide}
            onDeleteSlideAt={handleDeleteSlideAt}
            onAddSlide={handleAddSlide}
            onSplitPanoramic={handleSplitCurrentPhotoPanoramic}
            onClearPanoramic={handleClearPanoramic}
            onRequestUploadNewPanoramic={() => {
              panoramicSpanRef.current = 2;
              panoramicUploadInputRef.current?.click();
            }}
            imageSyncSummary={imageSyncSummary}
            autoImageSyncEnabled={autoImageSyncEnabled}
            onSyncImagesNow={onSyncImagesNow}
            isSyncingImages={isSyncingImages}
            filmstripListRef={filmstripListRef}
            htmlDragSourceRef={htmlDragSourceRef}
            filmstripSuppressClickRef={filmstripSuppressClickRef}
            filmstripDragRef={filmstripDragRef}
            draggedSlideIdx={draggedSlideIdx}
            setDraggedSlideIdx={setDraggedSlideIdx}
            dropTargetIdx={dropTargetIdx}
            setDropTargetIdx={setDropTargetIdx}
            dropEdge={dropEdge}
            setDropEdge={setDropEdge}
            recentlyMovedSlideId={recentlyMovedSlideId}
          />
        )}

        {(activeDockGroup === "text" ||
          activeDockGroup === "fonts" ||
          activeDockGroup === "colors" ||
          activeDockGroup === "styles") && (
          <CarouselTypographyDockPanels
            activeGroup={activeDockGroup}
            activeDesign={activeDesign}
            activeLayer={activeLayer ?? undefined}
            deckSlideCount={deck.slides.length}
            deckTitle={deck.title}
            favorites={favorites}
            favoriteFontOptions={favoriteFontOptions}
            brandPalette={brandPalette}
            allReferences={allReferences}
            comboCategoryFilter={comboCategoryFilter}
            onChangeComboCategoryFilter={setComboCategoryFilter}
            paletteToneFilter={paletteToneFilter}
            onChangePaletteToneFilter={setPaletteToneFilter}
            paletteApplyAllSlides={paletteApplyAllSlides}
            onTogglePaletteApplyAllSlides={() => setPaletteApplyAllSlides((prev) => !prev)}
            stylePresetFavoritesOnly={stylePresetFavoritesOnly}
            onChangeStylePresetFavoritesOnly={setStylePresetFavoritesOnly}
            showSaveBrandKitRow={showSaveBrandKitRow}
            onToggleSaveBrandKitRow={() => {
              setBrandKitNameInput((curr) => curr || `${deck.title || "Darkroom"} Kit`);
              setShowSaveBrandKitRow((prev) => !prev);
            }}
            brandKitNameInput={brandKitNameInput}
            onChangeBrandKitNameInput={setBrandKitNameInput}
            onSaveBrandKit={handleSaveBrandKit}
            textEditorRef={textEditorRef}
            onSelectLayerId={setSelectedLayerId}
            onAddTextLayer={handleAddTextLayer}
            onDuplicateActiveLayer={handleDuplicateActiveLayer}
            onDeleteActiveLayer={handleDeleteActiveLayer}
            onUpdateActiveLayer={updateActiveLayer}
            onUpdateActiveDesign={updateActiveDesign}
            onToggleAccentWrap={handleToggleAccentWrap}
            onToggleFavorite={handleToggleFavorite}
            onApplyBrandPalette={handleApplyBrandPalette}
            onApplyColorPalette={handleApplyColorPalette}
            onInvertSlideContrast={handleInvertSlideContrast}
            onApplyVisualTemplate={handleApplyVisualTemplate}
            onApplyFontCombination={handleApplyFontCombination}
            onApplyVaultPreset={handleApplyVaultPreset}
            onApplyStyleToAllSlides={handleApplyStyleToAllSlides}
            onApplyVisualKit={visualKit ? handleApplyVisualKit : undefined}
            onOpenVaultModal={() => setShowVaultModal(true)}
            onResyncSlideCopyFromPlanner={handleResyncSlideCopyFromPlanner}
          />
        )}

        {(activeDockGroup === "visual" ||
          activeDockGroup === "layout" ||
          activeDockGroup === "ai" ||
          activeDockGroup === "export") && (
          <CarouselMediaDockPanels
            activeGroup={activeDockGroup}
            deck={deck}
            safeSlideIdx={safeSlideIdx}
            aspectRatio={aspectRatio}
            activeDesign={activeDesign}
            activeLayer={activeLayer ?? undefined}
            activePhotoUrl={activePhotoUrl}
            isPhotoPanMode={isPhotoPanMode}
            onTogglePhotoPanMode={() => setIsPhotoPanMode((v) => !v)}
            onUpdateActiveDesign={updateActiveDesign}
            onUpdateActiveLayer={updateActiveLayer}
            onNudgePhotoPan={handleNudgePhotoPan}
            onApplyDisplacementPreset={handleApplyDisplacementPreset}
            onApplyOverlayEffectsToAllSlides={handleApplyOverlayEffectsToAllSlides}
            onRequestUploadPhoto={() => {
              replaceTargetIndexRef.current = safeSlideIdx;
              singleUploadInputRef.current?.click();
            }}
            onAddBadge={handleAddBadge}
            onUpdateBadge={handleUpdateBadge}
            onRemoveBadge={handleRemoveBadge}
            favoriteStylePresetIds={favorites.stylePresets}
            onToggleFavoriteStylePreset={(id) => handleToggleFavorite("stylePresets", id)}
            onApplySlideLayout={handleApplySlideLayout}
            showSafeZones={showSafeZones}
            onToggleSafeZones={() => setShowSafeZones((prev) => !prev)}
            onAutoFixVisibility={handleAutoFixVisibility}
            onQuickFixActiveLayout={handleQuickFixActiveLayout}
            activeLayoutIssueCount={activeLayoutIssues.length}
            copyMode={copyMode}
            onChangeCopyMode={setCopyMode}
            topicBrief={topicBrief}
            onChangeTopicBrief={setTopicBrief}
            selectedFontRefId={selectedFontRefId}
            onChangeSelectedFontRefId={setSelectedFontRefId}
            selectedVisualRefId={selectedVisualRefId}
            onChangeSelectedVisualRefId={setSelectedVisualRefId}
            fontReferences={fontReferences}
            visualReferences={visualReferences}
            allReferencesCount={allReferences.length}
            isDesigningAi={isDesigningAi}
            isAuditingLayout={isAuditingLayout}
            isRunningSmartLayout={isRunningSmartLayout}
            onRunAiAutoDesign={() => void handleRunAiAutoDesign()}
            onSmartLayout={(scope) => void handleSmartLayout(scope)}
            onRunAiLayoutAudit={(scope) => void handleRunAiLayoutAudit(scope)}
            onOpenVaultModal={() => setShowVaultModal(true)}
            onOpenHookVariantsModal={() => setShowHookVariantsModal(true)}
            onResetToAi={handleResetToAi}
            layoutAuditReport={layoutAuditReport}
            onCloseLayoutAuditReport={() => {
              setLayoutAuditReport(null);
              setShowSafeZones(false);
            }}
            onApplyAiAuditFixes={handleApplyAiAuditFixes}
            onNavigateToSlide={navigateToSlide}
            onChangeAspectRatio={(ratio) =>
              onSaveDeck({
                ...deck,
                aspectRatio: ratio,
                updatedAt: new Date().toISOString(),
              })
            }
            onOpenIgPreviewModal={() => setShowIgPreviewModal(true)}
            onOpenSnapshotsModal={() => setShowSnapshotsModal(true)}
            onQuickSnapshot={handleQuickSnapshot}
            snapshotSavedPulse={snapshotSavedPulse}
            isExportingSingle={isExportingSingle}
            isExportingZip={isExportingZip}
            isExportingReelVideo={isExportingReelVideo}
            reelExportProgress={reelExportProgress}
            activeColorDnaName={activeColorDna?.name ?? null}
            onApplyColorDna={handleApplyColorDna}
            onExportActivePng={() => void handleExportActivePng()}
            onExportAllZip={() => void handleExportAllZip()}
            onExportReelVideo={(transition) => void handleExportReelVideo(transition)}
          />
        )}
      </StudioBottomDock>

      {/* Creator Reference Style Vault Modal */}
      <CarouselStyleVaultModal
        isOpen={showVaultModal}
        onClose={() => setShowVaultModal(false)}
        allReferences={allReferences}
        selectedFontRefId={selectedFontRefId}
        selectedVisualRefId={selectedVisualRefId}
        onSelectFontRef={setSelectedFontRefId}
        onSelectVisualRef={setSelectedVisualRefId}
        onApplyPresetToDeck={(ref, mode) => {
          handleApplyVaultPreset(ref, mode, 'all');
          setShowVaultModal(false);
        }}
        onSaveStyleReference={onSaveStyleReference}
        onDeleteStyleReference={onDeleteStyleReference}
        ultraEcoMode={ultraEcoMode}
      />

      {/* Interactive Mobile Swipe & 3x3 IG Profile Grid Preview Modal */}
      <CarouselIgPreviewModal
        isOpen={showIgPreviewModal}
        onClose={() => setShowIgPreviewModal(false)}
        deck={deck}
        aspectRatio={aspectRatio}
        photoUrls={photoUrls}
        initialSlideIndex={safeSlideIdx}
        creatorHandle={creatorHandle}
      />

      {/* Slide 01 Hook A/B Variants & Paired Captions Modal */}
      <CarouselHookVariantsModal
        isOpen={showHookVariantsModal}
        onClose={() => setShowHookVariantsModal(false)}
        deck={deck}
        activeStyle={activeStyle}
        ultraEcoMode={ultraEcoMode}
        onApplyVariant={handleApplyHookVariant}
      />

      {/* Named Deck Version Snapshots Modal */}
      <CarouselSnapshotsModal
        isOpen={showSnapshotsModal}
        onClose={() => setShowSnapshotsModal(false)}
        deck={deck}
        onCreateSnapshot={handleCreateSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
      />
    </div>
  );
};
