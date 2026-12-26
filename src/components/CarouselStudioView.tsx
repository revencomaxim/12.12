import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '../utils/chunkLoadRecovery';
import { ensureDesignStudioFontsLoaded } from '../utils/onDemandFonts';
import { ensureDisplayFontsLoaded } from '../utils/fontLoader';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  Check,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { ProductionStage, StyleDNA } from '../types/script';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import {
  CAROUSEL_FRAMEWORKS,
  CAROUSEL_SLIDE_PRESETS,
  CAROUSEL_TOPICS,
  CarouselDeck,
  CarouselFormatId,
  CarouselIdea,
  CarouselReferenceBlueprint,
  CarouselSlide,
  CarouselTopicId,
  MAX_CAROUSEL_SLIDES,
  MIN_CAROUSEL_SLIDES,
  carouselDeckToPlainText,
  clampCarouselSlideCount,
  createBlankCarouselDeck,
  pickFreeCarouselSparks,
  pickNicheCarouselSparks,
  sanitizeCarouselSlides,
} from '../utils/carouselUtils';
import type { CreatorProfile } from '../utils/onboardingUtils';
import {
  getCarouselStage,
  getStageMeta,
  isCarouselInPipeline,
  PRODUCTION_STAGES,
} from '../utils/workflowUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { mergeTranscriptText } from '../utils/dictationUtils';
import type { CarouselNoteSeed } from '../utils/notesUtils';
import { parseJsonResponse } from '../utils/scriptUtils';
import { InstagramCaptionToolbar } from './InstagramCaptionToolbar';
import { ObsidianSelect } from './ObsidianSelect';
import { MobileSheet } from './layout/MobileSheet';
import { CarouselDeckReadinessBar } from './CarouselDeckReadinessBar';
import { extractPointsFromCarousel, type CaptionListStyle } from '../utils/captionUtils';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CAROUSEL_FONT_COMBINATIONS,
  CAROUSEL_TRANSITION_OPTIONS,
  CarouselSlideTransition,
  CarouselStyleReference,
  buildBrandPaletteFromStyleDNA,
  isValidCarouselTransition,
  reorderCarouselSlides,
  resolveActiveIndexAfterReorder,
  resolveSlideTransition,
} from '../utils/carouselPhotoUtils';
import type { CarouselWorkspaceMode } from '../utils/mobileNavUtils';
import type { ImageSyncSummary } from '../utils/syncEngineUtils';
import {
  applyVisualKitToCarouselDeck,
  filterCarouselDecks,
  populateDeckSlideDesignsFromCopy,
  syncSlideCopyToPhotoLayers,
  toggleDeckFavorite,
} from '../utils/carouselFeaturesUtils';
import { CarouselSlideFlowReorder } from './CarouselSlideFlowReorder';
import type { CarouselFavoriteKind, CarouselFavorites } from '../utils/carouselFavoritesUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

const PhotoCarouselDesigner = lazyWithRetry(() =>
  import('./PhotoCarouselDesigner').then((m) => ({ default: m.PhotoCarouselDesigner }))
);

interface CarouselStudioViewProps {
  decks: CarouselDeck[];
  activeDeckId: string;
  onSelectDeck: (id: string) => void;
  onSaveDeck: (deck: CarouselDeck) => void;
  onDeleteDeck: (id: string) => void;
  referenceBlueprints: CarouselReferenceBlueprint[];
  onAddReferenceBlueprint: (bp: CarouselReferenceBlueprint) => void;
  styleReferences?: CarouselStyleReference[];
  onSaveStyleReference?: (ref: CarouselStyleReference) => void;
  onDeleteStyleReference?: (id: string) => void;
  activeStyle: StyleDNA;
  ultraEcoMode: boolean;
  incomingSeed?: CarouselNoteSeed | null;
  onConsumeIncomingSeed?: () => void;
  onRepurposeToScript?: (deck: CarouselDeck) => Promise<void>;
  isRepurposingToScript?: boolean;
  workspaceMode?: CarouselWorkspaceMode;
  onChangeWorkspaceMode?: (mode: CarouselWorkspaceMode) => void;
  onPhotoUploaded?: (photoId: string, blob: Blob, fileName: string) => void | Promise<void>;
  photoSyncVersion?: number;
  imageSyncSummary?: ImageSyncSummary;
  onSyncImagesNow?: () => void;
  isSyncingImages?: boolean;
  autoImageSyncEnabled?: boolean;
  carouselFavorites?: CarouselFavorites;
  onToggleCarouselFavorite?: (kind: CarouselFavoriteKind, id: string) => void;
  creatorProfile?: CreatorProfile | null;
  onAddToPipeline?: (deck: CarouselDeck) => void;
  visualKit?: CreatorPersonalization['visualKit'] | null;
  defaultCta?: string;
  defaultCaptionListStyle?: CaptionListStyle;
  savedCtas?: Array<{ id: string; label?: string; text: string }>;
  onOpenVisualStudio?: (seed: import('./visual-studio/types').VisualStudioSeedPayload) => void;
}

interface UploadedRefImage {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

export const CarouselStudioView: React.FC<CarouselStudioViewProps> = ({
  decks,
  activeDeckId,
  onSelectDeck,
  onSaveDeck,
  onDeleteDeck,
  referenceBlueprints,
  onAddReferenceBlueprint,
  styleReferences = [],
  onSaveStyleReference = () => {},
  onDeleteStyleReference = () => {},
  activeStyle,
  ultraEcoMode,
  incomingSeed,
  onConsumeIncomingSeed,
  onRepurposeToScript,
  isRepurposingToScript = false,
  workspaceMode: controlledWorkspaceMode,
  onChangeWorkspaceMode,
  onPhotoUploaded,
  photoSyncVersion = 0,
  imageSyncSummary,
  onSyncImagesNow,
  isSyncingImages = false,
  autoImageSyncEnabled = true,
  carouselFavorites,
  onToggleCarouselFavorite,
  creatorProfile = null,
  onAddToPipeline,
  visualKit = null,
  defaultCta = '',
  defaultCaptionListStyle = 'cinematic',
  savedCtas = [],
  onOpenVisualStudio,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  useEffect(() => {
    ensureDisplayFontsLoaded();
    ensureDesignStudioFontsLoaded();
  }, []);
  const [internalWorkspaceMode, setInternalWorkspaceMode] = useState<'photo-designer' | 'script-planner'>(
    'photo-designer'
  );
  const workspaceMode = controlledWorkspaceMode ?? internalWorkspaceMode;
  const setWorkspaceMode = (nextMode: CarouselWorkspaceMode) => {
    if (nextMode === 'photo-designer' && activeDeck && workspaceMode !== 'photo-designer') {
      const syncedDeck = populateDeckSlideDesignsFromCopy(activeDeck, {
        overwriteExistingText: true,
      });
      const finalDeck = visualKit
        ? applyVisualKitToCarouselDeck(syncedDeck, visualKit, {
            applyFontCombination: true,
            defaultCta,
            overwriteAspectRatio: false,
          })
        : syncedDeck;
      onSaveDeck(finalDeck);
    }
    if (onChangeWorkspaceMode) {
      onChangeWorkspaceMode(nextMode);
    } else {
      setInternalWorkspaceMode(nextMode);
    }
  };

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) ?? decks[0] ?? null,
    [decks, activeDeckId]
  );

  const resolvedCreatorHandle = useMemo(() => {
    const normalize = (raw?: string | null): string => {
      if (!raw) return '';
      const cleaned = raw
        .trim()
        .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
        .replace(/[/?#].*$/, '')
        .replace(/^@+/, '')
        .replace(/[^a-zA-Z0-9._]/g, '')
        .trim();
      if (!cleaned || cleaned.toLowerCase() === 'yourhandle' || cleaned.toLowerCase() === 'creator') {
        return '';
      }
      return `@${cleaned}`;
    };
    return (
      normalize(visualKit?.watermarkHandle) ||
      normalize(creatorProfile?.instagramHandle) ||
      normalize(creatorProfile?.aiContext?.creatorHandle) ||
      normalize(creatorProfile?.calibratedByName) ||
      normalize(activeStyle?.name) ||
      ''
    );
  }, [
    visualKit?.watermarkHandle,
    creatorProfile?.instagramHandle,
    creatorProfile?.aiContext?.creatorHandle,
    creatorProfile?.calibratedByName,
    activeStyle?.name,
  ]);

  const [deckFilterMode, setDeckFilterMode] = useState<'all' | 'favorites'>('all');
  const favoriteDecksCount = useMemo(
    () => decks.filter((d) => Boolean(d.isFavorite)).length,
    [decks]
  );
  const visibleDecks = useMemo(
    () => filterCarouselDecks(decks, deckFilterMode),
    [decks, deckFilterMode]
  );

  // Generator state
  const [selectedTopic, setSelectedTopic] = useState<CarouselTopicId | 'all'>('all');
  const [selectedFormat, setSelectedFormat] = useState<CarouselFormatId>('life-to-lesson');
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string>(
    referenceBlueprints[0]?.id ?? ''
  );
  const [slideCount, setSlideCount] = useState<number>(() => visualKit?.defaultSlideCount ?? 7);
  useEffect(() => {
    if (visualKit?.defaultSlideCount) {
      setSlideCount(visualKit.defaultSlideCount);
    }
  }, [visualKit?.defaultSlideCount]);
  const [topicInput, setTopicInput] = useState('');
  const [sparkOffset, setSparkOffset] = useState(0);
  const [ideas, setIdeas] = useState<CarouselIdea[]>([]);
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState(false);
  const [ideasProgressStage, setIdeasProgressStage] = useState('Mapping swipe arc & hooks…');
  const [buildingIdeaId, setBuildingIdeaId] = useState<string | null>(null);
  const [buildingIdeaTarget, setBuildingIdeaTarget] = useState<'planner' | 'photo'>('planner');
  const [buildProgressStage, setBuildProgressStage] = useState('Structuring slide arc…');

  // Crisp staged progress copy during 20-26s /api/carousels/ideas & /api/carousels/generate runs
  useEffect(() => {
    if (!isGeneratingIdeas) return;
    const stages = [
      'Mapping swipe arc & hooks…',
      'Shaping 3 high-save angles…',
      'Finalizing cover hooks & save triggers…',
    ];
    let idx = 0;
    setIdeasProgressStage(stages[0]);
    const timer = window.setInterval(() => {
      idx = Math.min(stages.length - 1, idx + 1);
      setIdeasProgressStage(stages[idx]);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [isGeneratingIdeas]);

  useEffect(() => {
    if (!buildingIdeaId) return;
    const stages = [
      `Structuring ${slideCount}-slide swipe arc…`,
      'Writing slide copy & layout cues…',
      'Syncing slides with your Visual Kit…',
    ];
    let idx = 0;
    setBuildProgressStage(stages[0]);
    const timer = window.setInterval(() => {
      idx = Math.min(stages.length - 1, idx + 1);
      setBuildProgressStage(stages[idx]);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [buildingIdeaId, slideCount]);
  const [ideaComboId, setIdeaComboId] = useState<string>('brand-signature');
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  // Slide preview & editor state
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [mobileStudioActionsOpen, setMobileStudioActionsOpen] = useState(false);
  const [plannerSlideDir, setPlannerSlideDir] = useState<'next' | 'prev'>('next');
  const [plannerTransitionTick, setPlannerTransitionTick] = useState(0);
  const [draggedPlannerIdx, setDraggedPlannerIdx] = useState<number | null>(null);
  const [dropPlannerIdx, setDropPlannerIdx] = useState<number | null>(null);
  const [plannerReorderNotice, setPlannerReorderNotice] = useState<string | null>(null);
  const plannerNoticeTimerRef = useRef<number | null>(null);
  const [copiedDeck, setCopiedDeck] = useState(false);
  const carouselCaptionRef = useRef<HTMLTextAreaElement | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);

  // 2nd-Pass "Director Polish" state for Carousels
  const [isPolishingDeck, setIsPolishingDeck] = useState(false);
  const [polishDeckError, setPolishDeckError] = useState<string | null>(null);
  const [prePolishDeckSnapshot, setPrePolishDeckSnapshot] = useState<CarouselDeck | null>(null);
  const [polishDeckReport, setPolishDeckReport] = useState<{
    deckId: string;
    summary: string;
    isFallback?: boolean;
    upgrades: Array<{
      target: string;
      before: string;
      after: string;
      reason: string;
    }>;
  } | null>(null);

  // Reference Carousel Reverse-Engineer drawer
  const [showAnalyzer, setShowAnalyzer] = useState(false);
  const [refHandle, setRefHandle] = useState('@imvonta_');
  const [refNotes, setRefNotes] = useState('');
  const [refImages, setRefImages] = useState<UploadedRefImage[]>([]);
  const [isAnalyzingRef, setIsAnalyzingRef] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);
  const [loadedFromNoteTitle, setLoadedFromNoteTitle] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const topicInputRef = useRef<HTMLTextAreaElement | null>(null);
  const ideasSectionRef = useRef<HTMLDivElement | null>(null);
  const deckEditorRef = useRef<HTMLDivElement | null>(null);
  const [pendingScroll, setPendingScroll] = useState<{
    target: 'topic' | 'ideas' | 'editor';
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingScroll || typeof window === 'undefined') return;
    const el =
      pendingScroll.target === 'topic'
        ? topicInputRef.current
        : pendingScroll.target === 'ideas'
          ? ideasSectionRef.current
          : deckEditorRef.current;

    if (!el) return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const block: ScrollLogicalPosition = pendingScroll.target === 'topic' ? 'center' : 'start';

    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        el.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block,
        });
        if (pendingScroll.target === 'topic') {
          topicInputRef.current?.focus({ preventScroll: true });
        }
        setPendingScroll(null);
      });
    });

    return () => {
      window.cancelAnimationFrame(outerRaf);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
    };
  }, [pendingScroll, ideas.length, activeDeckId]);

  // Load Idea Note prompt automatically when user clicks "Send to Carousels"
  useEffect(() => {
    if (!incomingSeed) return;
    setWorkspaceMode('script-planner');
    setTopicInput(incomingSeed.prompt);
    setLoadedFromNoteTitle(incomingSeed.noteTitle);
    setGenError(null);
    if (incomingSeed.suggestedTopic && incomingSeed.suggestedTopic !== 'all') {
      const matched = CAROUSEL_TOPICS.find((t) => t.id === incomingSeed.suggestedTopic);
      setSelectedTopic(incomingSeed.suggestedTopic);
      if (matched && selectedFormat !== 'custom-blueprint') {
        setSelectedFormat(matched.defaultFormat);
        const fw = CAROUSEL_FRAMEWORKS.find((f) => f.id === matched.defaultFormat);
        if (fw) setSlideCount(fw.recommendedSlides);
      }
    }
    onConsumeIncomingSeed?.();
    setPendingScroll({ target: 'topic', nonce: Date.now() });
  }, [incomingSeed, onConsumeIncomingSeed, selectedFormat]);

  const activeTopicCategory = useMemo(
    () => (selectedTopic === 'all' ? null : CAROUSEL_TOPICS.find((t) => t.id === selectedTopic) ?? null),
    [selectedTopic]
  );

  const activeFramework = useMemo(
    () => CAROUSEL_FRAMEWORKS.find((f) => f.id === selectedFormat) ?? CAROUSEL_FRAMEWORKS[0],
    [selectedFormat]
  );

  const activeBlueprint = useMemo(
    () =>
      selectedFormat === 'custom-blueprint'
        ? referenceBlueprints.find((b) => b.id === selectedBlueprintId) ?? referenceBlueprints[0] ?? null
        : null,
    [selectedFormat, referenceBlueprints, selectedBlueprintId]
  );

  const visibleSparks = useMemo(
    () =>
      creatorProfile
        ? pickNicheCarouselSparks(sparkOffset, 4, selectedTopic, creatorProfile)
        : pickFreeCarouselSparks(sparkOffset, 4, selectedTopic),
    [sparkOffset, selectedTopic, creatorProfile]
  );

  const safeSlideIdx = activeDeck
    ? Math.min(activeSlideIndex, Math.max(0, activeDeck.slides.length - 1))
    : 0;
  const currentSlide = activeDeck?.slides[safeSlideIdx] ?? null;

  const handleSelectTopicPillar = (nextTopic: CarouselTopicId | 'all') => {
    setSelectedTopic(nextTopic);
    setSparkOffset(0);
    setGenError(null);
    if (nextTopic !== 'all') {
      const matched = CAROUSEL_TOPICS.find((t) => t.id === nextTopic);
      if (matched && selectedFormat !== 'custom-blueprint') {
        setSelectedFormat(matched.defaultFormat);
        const fw = CAROUSEL_FRAMEWORKS.find((f) => f.id === matched.defaultFormat);
        if (fw) setSlideCount(fw.recommendedSlides);
      }
    }
  };

  const handleGenerateIdeas = async () => {
    setGenError(null);
    if (!topicInput.trim() && !activeTopicCategory) {
      setGenError('Pick a topic pillar (like Lifestyle, Teaching, Month Recap, or Journey) or type a specific idea first.');
      return;
    }

    setIsGeneratingIdeas(true);
    try {
      const res = await aiFetch('/api/carousels/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topicInput.trim(),
          topicCategoryLabel: activeTopicCategory?.label,
          topicCategoryHint: activeTopicCategory?.promptHint,
          formatLabel: activeBlueprint ? activeBlueprint.name : activeFramework.label,
          formatGuide: activeBlueprint ? activeBlueprint.lifeTeachingBalance : activeFramework.guide,
          slideCount,
          styleDNA: activeStyle,
          referenceBlueprint: activeBlueprint ?? undefined,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = await parseJsonResponse<{ ideas?: CarouselIdea[]; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate carousel ideas.');
      }
      const nextIdeas: CarouselIdea[] = Array.isArray(data.ideas)
        ? data.ideas.map((item: CarouselIdea, idx: number) => ({
            ...item,
            id: item.id || `cidea-${Date.now()}-${idx}`,
            slideCount: item.slideCount || slideCount,
          }))
        : [];
      setIdeas(nextIdeas);
      if (nextIdeas.length > 0) {
        setPendingScroll({ target: 'ideas', nonce: Date.now() });
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Carousel idea generation failed.');
    } finally {
      setIsGeneratingIdeas(false);
    }
  };

  const handleBuildDeckFromIdea = async (
    idea: CarouselIdea,
    options: { openPhotoDesigner?: boolean } = {}
  ) => {
    const targetMode: 'planner' | 'photo' = options.openPhotoDesigner ? 'photo' : 'planner';
    setGenError(null);
    setBuildingIdeaId(idea.id);
    setBuildingIdeaTarget(targetMode);
    try {
      const targetSlides = Math.max(1, Math.min(15, Math.round(Number(slideCount || idea.slideCount || 7))));
      const res = await aiFetch('/api/carousels/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: idea.title,
          coverHook: idea.coverHook,
          storyToLessonArc: idea.storyToLessonArc,
          visualConcept: idea.visualConcept,
          saveTrigger: idea.saveTrigger,
          formatLabel: activeBlueprint ? activeBlueprint.name : activeFramework.label,
          slideCount: targetSlides,
          styleDNA: activeStyle,
          referenceBlueprint: activeBlueprint ?? undefined,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = await parseJsonResponse<{
        title?: string;
        subtitle?: string;
        slides?: unknown;
        caption?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate slide deck.');
      }

      const now = new Date().toISOString();
      const baseDeck: CarouselDeck = {
        id: `cdeck-${Date.now()}`,
        title: data.title || idea.title,
        subtitle: data.subtitle || idea.coverHook,
        formatLabel: activeBlueprint ? activeBlueprint.name : activeFramework.label,
        aspectRatio: visualKit?.defaultAspectRatio || '4:5',
        slides: sanitizeCarouselSlides(data.slides, targetSlides),
        caption: data.caption || '',
        createdAt: now,
        updatedAt: now,
      };

      const brandPalette = buildBrandPaletteFromStyleDNA(activeStyle);
      const useBrandSignature = ideaComboId === 'brand-signature';
      const populatedDeck = populateDeckSlideDesignsFromCopy(baseDeck, {
        preset: BUILT_IN_CAROUSEL_STYLE_REFS[0],
        combinationId: useBrandSignature ? undefined : ideaComboId,
        brandPreset: useBrandSignature ? brandPalette.presets[0] : null,
        overwriteExistingText: true,
      });
      const styledDeck = visualKit
        ? applyVisualKitToCarouselDeck(populatedDeck, visualKit, {
            applyFontCombination: useBrandSignature || !ideaComboId,
            defaultCta,
          })
        : populatedDeck;

      onSaveDeck(styledDeck);
      onSelectDeck(styledDeck.id);
      setActiveSlideIndex(0);
      if (targetMode === 'photo') {
        setTransferNotice(
          `Idea text from "${styledDeck.title}" auto-transferred onto all ${styledDeck.slides.length} Photo Manager slides.`
        );
        setWorkspaceMode('photo-designer');
      } else {
        setPendingScroll({ target: 'editor', nonce: Date.now() });
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Deck generation failed.');
    } finally {
      setBuildingIdeaId(null);
    }
  };

  const handlePushActiveDeckCopyToPhotoManager = () => {
    if (!activeDeck) return;
    const synced = populateDeckSlideDesignsFromCopy(activeDeck, {
      overwriteExistingText: true,
    });
    const finalDeck = visualKit
      ? applyVisualKitToCarouselDeck(synced, visualKit, {
          applyFontCombination: true,
          defaultCta,
          overwriteAspectRatio: false,
        })
      : synced;
    onSaveDeck(finalDeck);
    setActiveSlideIndex(0);
    setTransferNotice(
      `Synced script copy & Visual Kit from "${finalDeck.title}" onto all ${finalDeck.slides.length} Photo Manager slides.`
    );
    setWorkspaceMode('photo-designer');
  };

  const handleCreateBlankDeck = () => {
    const rawBlank = createBlankCarouselDeck(
      slideCount,
      activeBlueprint ? activeBlueprint.name : activeFramework.label,
      {
        aspectRatio: visualKit?.defaultAspectRatio,
        watermarkHandle: visualKit?.watermarkHandle,
        defaultCta,
      }
    );
    const blank = visualKit
      ? applyVisualKitToCarouselDeck(rawBlank, visualKit, { defaultCta })
      : rawBlank;
    onSaveDeck(blank);
    onSelectDeck(blank.id);
    setActiveSlideIndex(0);
  };

  const handleUpdateDeckField = <K extends keyof CarouselDeck>(
    field: K,
    value: CarouselDeck[K]
  ) => {
    if (!activeDeck) return;
    onSaveDeck({
      ...activeDeck,
      [field]: value,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUpdateSlideField = <K extends keyof CarouselSlide>(
    slideId: string,
    field: K,
    value: CarouselSlide[K]
  ) => {
    if (!activeDeck) return;
    const preset = BUILT_IN_CAROUSEL_STYLE_REFS[0];
    const ratio = activeDeck.aspectRatio === '3:4' || activeDeck.aspectRatio === '16:9' ? activeDeck.aspectRatio : '4:5';
    const totalSlides = activeDeck.slides.length || 1;
    const shouldSyncDesign = field === 'headline' || field === 'bodyCopy';
    onSaveDeck({
      ...activeDeck,
      slides: activeDeck.slides.map((s, idx) => {
        if (s.id !== slideId) return s;
        const nextSlide: CarouselSlide = { ...s, [field]: value };
        if (!shouldSyncDesign) return nextSlide;
        return syncSlideCopyToPhotoLayers(nextSlide, idx, totalSlides, preset, ratio, true);
      }),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleReorderPlannerSlides = (fromIdx: number, toIdx: number) => {
    if (
      !activeDeck ||
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= activeDeck.slides.length ||
      toIdx >= activeDeck.slides.length
    ) {
      return;
    }
    const reordered = reorderCarouselSlides(activeDeck.slides, fromIdx, toIdx);
    onSaveDeck({
      ...activeDeck,
      slides: reordered,
      slideOrder: reordered.map((s) => s.id),
      updatedAt: new Date().toISOString(),
    });
    setActiveSlideIndex((curr) => resolveActiveIndexAfterReorder(curr, fromIdx, toIdx));
    setPlannerSlideDir(toIdx >= fromIdx ? 'next' : 'prev');
    setPlannerTransitionTick((n) => n + 1);
    setPlannerReorderNotice(`Moved ${fromIdx + 1} → ${toIdx + 1} · Saved`);
    if (plannerNoticeTimerRef.current) window.clearTimeout(plannerNoticeTimerRef.current);
    plannerNoticeTimerRef.current = window.setTimeout(() => setPlannerReorderNotice(null), 2600);
  };

  const handleAddSlide = () => {
    if (!activeDeck || activeDeck.slides.length >= MAX_CAROUSEL_SLIDES) return;
    const nextNum = activeDeck.slides.length + 1;
    const newSlide: CarouselSlide = {
      id: `cslide-${Date.now()}`,
      slideNumber: nextNum,
      role: `Slide ${nextNum}`,
      headline: `New Takeaway ${nextNum}`,
      bodyCopy: 'Keep copy tight—one concrete insight per slide.',
      visualDirection: 'Candid 4:5 frame grab or BTS photo.',
      layoutCue: '4:5 darkroom still · lower-third copy',
    };
    const nextSlides = [...activeDeck.slides, newSlide];
    handleUpdateDeckField('slides', nextSlides);
    setActiveSlideIndex(nextSlides.length - 1);
  };

  const handleRemoveSlide = (slideId: string) => {
    if (!activeDeck || activeDeck.slides.length <= MIN_CAROUSEL_SLIDES) return;
    const filtered = activeDeck.slides
      .filter((s) => s.id !== slideId)
      .map((s, idx) => ({ ...s, slideNumber: idx + 1 }));
    handleUpdateDeckField('slides', filtered);
    setActiveSlideIndex((curr) => Math.min(curr, filtered.length - 1));
  };

  const handleRefImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setRefError(null);
    const remaining = Math.max(0, MAX_CAROUSEL_SLIDES - refImages.length);
    const picked = Array.from(files).slice(0, remaining);

    const loaded: UploadedRefImage[] = [];
    for (const file of picked) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > 5 * 1024 * 1024) {
        setRefError(`${file.name} exceeds 5 MB. Use standard screenshots.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read image'));
        reader.readAsDataURL(file);
      }).catch(() => '');
      const comma = dataUrl.indexOf(',');
      if (comma === -1) continue;
      loaded.push({
        id: `refimg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        data: dataUrl.slice(comma + 1),
        previewUrl: dataUrl,
      });
    }
    if (loaded.length > 0) {
      setRefImages((prev) => [...prev, ...loaded].slice(0, MAX_CAROUSEL_SLIDES));
    }
  };

  const handleAnalyzeReference = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefError(null);
    if (refImages.length === 0 && refNotes.trim().length < 25) {
      setRefError('Upload 1–15 carousel screenshots or paste slide text/captions to analyze.');
      return;
    }

    setIsAnalyzingRef(true);
    try {
      const res = await aiFetch('/api/carousels/analyze-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creatorHandle: refHandle.trim() || '@imvonta_',
          pastedNotes: refNotes.trim(),
          images: refImages.map((img) => ({ mimeType: img.mimeType, data: img.data })),
          ecoMode: ultraEcoMode,
        }),
      });
      const data = await parseJsonResponse<{ blueprint?: CarouselReferenceBlueprint; error?: string }>(res);
      if (!res.ok || !data.blueprint) {
        throw new Error(data.error || 'Reference carousel analysis failed.');
      }
      const bp = data.blueprint;
      onAddReferenceBlueprint(bp);
      setSelectedBlueprintId(bp.id);
      setSelectedFormat('custom-blueprint');
      setRefImages([]);
      setRefNotes('');
      setShowAnalyzer(false);
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Unable to analyze carousel right now.');
    } finally {
      setIsAnalyzingRef(false);
    }
  };

  const handleCopyDeckText = async () => {
    if (!activeDeck) return;
    try {
      await navigator.clipboard.writeText(carouselDeckToPlainText(activeDeck));
      setCopiedDeck(true);
      window.setTimeout(() => setCopiedDeck(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadDeckText = () => {
    if (!activeDeck) return;
    const blob = new Blob([carouselDeckToPlainText(activeDeck)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = sanitizeDownloadFilename(activeDeck.title, 'carousel-deck', 48);
    a.href = url;
    a.download = `${slug || 'carousel-deck'}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyCaption = async () => {
    if (!activeDeck) return;
    try {
      await navigator.clipboard.writeText(activeDeck.caption);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRunCarouselDirectorPolish = async () => {
    if (!activeDeck || isPolishingDeck) return;
    setIsPolishingDeck(true);
    setPolishDeckError(null);
    const exactSnapshot: CarouselDeck = JSON.parse(JSON.stringify(activeDeck));
    try {
      const res = await aiFetch('/api/director/polish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'carousel',
          deck: activeDeck,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        summaryNote?: string;
        polishedTitle?: string;
        polishedSubtitle?: string;
        polishedCaption?: string;
        slideUpdates?: Array<{
          slideIndex?: number;
          headline?: string;
          bodyCopy?: string;
          visualDirection?: string;
        }>;
        changes?: Array<{
          target: string;
          before: string;
          after: string;
          reason: string;
        }>;
        _structuredFallback?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Director Polish could not complete.');
      }

      const incomingSlides = Array.isArray(data.slideUpdates) ? data.slideUpdates : [];
      const mergedSlides: CarouselSlide[] = activeDeck.slides.map((slide, idx) => {
        const match =
          incomingSlides.find((s) => Number(s.slideIndex) === idx) || incomingSlides[idx];
        if (!match) return slide;
        return {
          ...slide,
          headline: match.headline?.trim() || slide.headline,
          bodyCopy: match.bodyCopy?.trim() || slide.bodyCopy,
          visualDirection: match.visualDirection?.trim() || slide.visualDirection,
        };
      });

      const baseUpdated: CarouselDeck = {
        ...activeDeck,
        title: data.polishedTitle?.trim() || activeDeck.title,
        subtitle: data.polishedSubtitle?.trim() || activeDeck.subtitle,
        slides: mergedSlides,
        caption: data.polishedCaption?.trim() || activeDeck.caption,
        updatedAt: new Date().toISOString(),
      };
      const syncedUpdated = populateDeckSlideDesignsFromCopy(baseUpdated, {
        overwriteExistingText: true,
      });

      setPrePolishDeckSnapshot(exactSnapshot);
      onSaveDeck(syncedUpdated);
      setPolishDeckReport({
        deckId: activeDeck.id,
        summary:
          data.summaryNote ||
          'Director Polish tightened cover tension, slide progression, and save trigger.',
        isFallback: Boolean(data._structuredFallback),
        upgrades: Array.isArray(data.changes) ? data.changes : [],
      });
    } catch (err) {
      setPolishDeckError(err instanceof Error ? err.message : 'Director Polish failed.');
    } finally {
      setIsPolishingDeck(false);
    }
  };

  const handleUndoCarouselDirectorPolish = () => {
    if (!prePolishDeckSnapshot) return;
    onSaveDeck({
      ...prePolishDeckSnapshot,
      updatedAt: new Date().toISOString(),
    });
    setPrePolishDeckSnapshot(null);
    setPolishDeckReport(null);
  };

  const handleAcceptCarouselDirectorPolish = () => {
    setPrePolishDeckSnapshot(null);
    setPolishDeckReport(null);
  };

  const renderCarouselDirectorPolishPanel = () => {
    if (!activeDeck) return null;
    return (
      <>
        {polishDeckError && (
          <div
            role="alert"
            data-testid="carousel-polish-error-banner"
            className="bg-[#2A1414] border border-[#EF4444]/40 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FCA5A5]"
          >
            <span>{polishDeckError}</span>
            <button
              type="button"
              data-testid="carousel-retry-cleanly-btn"
              onClick={() => void handleRunCarouselDirectorPolish()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />{tVis('visual:carouselStudio.retryCleanly')}</button>
          </div>
        )}
        {polishDeckReport && polishDeckReport.deckId === activeDeck.id && (
          <section
            data-testid="director-polish-review-panel"
            aria-label={tVis('visual:carouselStudio.carouselDirectorPolishReview')}
            className="bg-[#091318] md:bg-[#0D1016]/92 md:backdrop-blur-xl border border-[#2BB3C0]/50 md:border-[#2BB3C0]/35 rounded-lg md:rounded-2xl p-3.5 space-y-2.5 md:shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{tVis('visual:carouselStudio.directorQualityGate2ndPass')}</span>
                </div>
                <p className="text-xs text-[#D7E2E7]">{polishDeckReport.summary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {polishDeckReport.isFallback && (
                  <button
                    type="button"
                    data-testid="carousel-retry-cleanly-btn"
                    onClick={() => void handleRunCarouselDirectorPolish()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#38bdf8] bg-[#191a1f] border border-[#38bdf8]/45 rounded-md md:rounded-lg cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />{tVis('visual:carouselStudio.retryCleanly')}</button>
                )}
                {prePolishDeckSnapshot && (
                  <button
                    type="button"
                    data-testid="director-polish-undo-btn"
                    onClick={handleUndoCarouselDirectorPolish}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] md:bg-white/[0.05] border border-[#24353F] md:border-white/[0.08] hover:border-[#38bdf8]/50 rounded-md md:rounded-lg cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />{tVis('visual:carouselStudio.undo')}</button>
                )}
                <button
                  type="button"
                  data-testid="director-polish-accept-btn"
                  onClick={handleAcceptCarouselDirectorPolish}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#6EE7B7] rounded-md md:rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />{tVis('visual:carouselStudio.acceptAll')}</button>
              </div>
            </div>
            {polishDeckReport.upgrades.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-0.5">
                {polishDeckReport.upgrades.map((upg, idx) => (
                  <div
                    key={`${upg.target}-${idx}`}
                    data-testid="director-polish-upgrade-item"
                    className="bg-[#0D161C] md:bg-[#0B0D10]/70 border border-[#1E313B] md:border-white/[0.07] rounded md:rounded-xl p-2 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#7DE3ED] font-semibold">
                        {upg.target}
                      </span>
                      <span className="text-[10px] text-[#8CA0AB]">{upg.reason}</span>
                    </div>
                    {upg.before && (
                      <p className="text-[11px] text-[#8CA0AB] line-through decoration-[#EF4444]/60">
                        {upg.before}
                      </p>
                    )}
                    <p className="text-xs text-[#F1F5F6] font-medium">{upg.after}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </>
    );
  };

  const hasPolishBanner = Boolean(
    polishDeckError || (polishDeckReport && activeDeck && polishDeckReport.deckId === activeDeck.id)
  );
  const directorPolishNode = hasPolishBanner ? renderCarouselDirectorPolishPanel() : null;

  if (workspaceMode === 'photo-designer') {
    return (
      <div
        data-testid="carousel-studio-shell"
        className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#060A0D] md:bg-[#0B0D10]"
      >
        {/* Mobile Compact Studio Header Bar (Strictly < 768px; Desktop uses floating glass chrome) */}
        <header className="md:hidden shrink-0 px-3 py-2 border-b border-[#19252D] bg-[#090F13] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <span className="hidden sm:inline font-display text-base font-bold tracking-tight text-[#F1F5F6] whitespace-nowrap">{tVis('visual:carouselStudio.carouselStudio')}</span>

            {/* Workspace Mode Switcher */}
            <div
              className="inline-flex rounded-lg border border-white/[0.1] bg-[#070B0E] p-0.5 shrink-0"
              role="tablist"
              aria-label={tVis('visual:carouselStudio.carouselStudioMode')}
            >
              <button
                type="button"
                role="tab"
                data-testid="carousel-mode-photo-btn"
                aria-selected={true}
                onClick={() => setWorkspaceMode('photo-designer')}
                className="min-h-[36px] px-3 py-1 text-xs font-semibold rounded-md bg-[#38bdf8] text-[#070B0E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">{tVis('visual:carouselStudio.photo')}</span>
                <span className="hidden sm:inline">{tVis('visual:carouselStudio.photoDesigner')}</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="carousel-mode-planner-btn"
                aria-selected={false}
                onClick={() => setWorkspaceMode('script-planner')}
                className="min-h-[36px] px-3 py-1 text-xs font-medium rounded-md text-[#8CA0AB] hover:text-[#F1F5F6] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">{tVis('visual:carouselStudio.planner')}</span>
                <span className="hidden sm:inline">{tVis('visual:carouselStudio.copyPlanner')}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCreateBlankDeck}
              aria-label={tVis('visual:carouselStudio.newCarouselDeck')}
              className="inline-flex items-center justify-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E2EBEE] bg-[#111B21] hover:bg-[#192832] border border-white/[0.1] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{tVis('visual:carouselStudio.new')}</span>
            </button>

            <button
              type="button"
              data-testid="carousel-mobile-actions-btn"
              aria-label={tVis('visual:carouselStudio.carouselActions')}
              onClick={() => setMobileStudioActionsOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#131B24] hover:bg-[#1B2632] border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <MoreHorizontal className="w-4 h-4 text-[#38bdf8]" />
              <span>{tVis('visual:carouselStudio.actions')}</span>
            </button>
          </div>
        </header>

        {hasPolishBanner && (
          <div className="md:hidden shrink-0 px-2 sm:px-4 py-2 bg-[#060A0D] border-b border-[#19252D]">
            {directorPolishNode}
          </div>
        )}

        {/* Full-Height Live Preview + Bottom Categorized Tool Dock */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeDeck ? (
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center bg-[#0B0E11] text-[#8D99A6] text-xs font-mono gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" />
                  <span>{tVis('visual:carouselStudio.loadingCarouselDesigner')}</span>
                </div>
              }
            >
              <PhotoCarouselDesigner
                deck={activeDeck}
                onSaveDeck={onSaveDeck}
                styleReferences={styleReferences}
                onSaveStyleReference={onSaveStyleReference}
                onDeleteStyleReference={onDeleteStyleReference}
                activeStyle={activeStyle}
                ultraEcoMode={ultraEcoMode}
                onPhotoUploaded={onPhotoUploaded}
                photoSyncVersion={photoSyncVersion}
                imageSyncSummary={imageSyncSummary}
                onSyncImagesNow={onSyncImagesNow}
                isSyncingImages={isSyncingImages}
                autoImageSyncEnabled={autoImageSyncEnabled}
                initialBannerMessage={transferNotice}
                carouselFavorites={carouselFavorites}
                onToggleCarouselFavorite={onToggleCarouselFavorite}
                workspaceMode={workspaceMode}
                onChangeWorkspaceMode={setWorkspaceMode}
                allDecks={decks}
                onSelectDeck={(id) => {
                  onSelectDeck(id);
                  setActiveSlideIndex(0);
                }}
                onCreateNewDeck={handleCreateBlankDeck}
                onAddToPipeline={onAddToPipeline}
                onRunDirectorPolish={() => void handleRunCarouselDirectorPolish()}
                isPolishingDeck={isPolishingDeck}
                directorPolishPanel={directorPolishNode}
                visualKit={visualKit}
                defaultCta={defaultCta}
                creatorHandle={resolvedCreatorHandle}
              />
            </Suspense>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 gap-4">
              <div className="bg-[#0D1418] md:bg-[#0D1016]/88 md:backdrop-blur-xl border border-[#1C2A32] md:border-white/[0.08] rounded-lg md:rounded-3xl p-8 text-center space-y-4 max-w-sm md:shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                <Layers className="w-8 h-8 text-[#38bdf8] mx-auto" />
                <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">{tVis('visual:carouselStudio.startAPhotoCarouselDeck')}</h2>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateBlankDeck}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 rounded-md md:rounded-xl cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />{tVis('visual:carouselStudio.createBlankDeck')}</button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('script-planner')}
                    className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#D7E2E7] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] rounded-xl cursor-pointer"
                  >{tVis('visual:carouselStudio.copyPlanner')}</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Actions Sheet for Photo Designer */}
        <MobileSheet
          open={mobileStudioActionsOpen}
          onClose={() => setMobileStudioActionsOpen(false)}
          overlayId="carousel-mobile-actions-sheet"
          title={tVis('visual:carouselStudio.carouselActions2')}
          subtitle={activeDeck?.title || tVis('visual:carouselStudio.photoDesigner')}
          testId="carousel-mobile-actions-sheet"
        >
          <div className="space-y-2.5 pb-1">
            {decks.length > 1 && (
              <div className="space-y-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#7E90A0]">{tVis('visual:carouselStudio.switchSavedDeck')}</span>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={tVis('visual:ariaLabels.switchSavedCarouselDeck')}
                  value={activeDeck?.id ?? ''}
                  onChange={(nextId) => {
                    onSelectDeck(nextId);
                    setActiveSlideIndex(0);
                    setMobileStudioActionsOpen(false);
                  }}
                  options={filterCarouselDecks(decks, 'all').map((d) => ({
                    value: d.id,
                    label: `${d.isFavorite ? '★ ' : ''}${d.title || 'Untitled Carousel'} (${d.slides.length})`,
                  }))}
                />
              </div>
            )}

            {activeDeck && onOpenVisualStudio && (
              <button
                type="button"
                data-testid="carousel-design-visual-btn"
                onClick={() => {
                  setMobileStudioActionsOpen(false);
                  onOpenVisualStudio({
                    id: `seed-carousel-${activeDeck.id}-${Date.now()}`,
                    source: 'carousel',
                    title: activeDeck.title || 'Carousel Deck',
                    aspectRatio: '4:5',
                    slides: activeDeck.slides.map((s, idx) => ({
                      title: `Slide ${idx + 1}`,
                      tag: `${activeDeck.title || 'CAROUSEL'} · 0${idx + 1}`,
                      headline: s.headline || activeDeck.title,
                      subhead: s.bodyCopy || '',
                    })),
                  });
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#38bdf8] text-[#0B0E11] text-sm font-bold flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>{tVis('visual:carouselStudio.designInVisualStudio')}</span>
                </span>
                <span className="text-[11px] font-mono">{tVis('visual:carouselStudio.k45Deck')}</span>
              </button>
            )}

            {activeDeck && (
              <button
                type="button"
                data-testid="carousel-director-polish-btn"
                disabled={isPolishingDeck}
                onClick={() => {
                  setMobileStudioActionsOpen(false);
                  void handleRunCarouselDirectorPolish();
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#131B24] border border-[#2BB3C0]/40 text-left flex items-center justify-between gap-3 text-sm font-semibold text-[#E2E8F0] cursor-pointer disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-2.5">
                  {isPolishingDeck ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                  ) : (
                    <Wand2 className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                  )}
                  <span>{isPolishingDeck ? 'Polishing...' : tVis('visual:carouselStudio.directorPolish')}</span>
                </span>
                <span className="text-[11px] font-mono text-[#7DD3FC]">{tVis('visual:carouselStudio.hookAmpFlow')}</span>
              </button>
            )}

            {activeDeck && onAddToPipeline && (() => {
              const inPipeline = isCarouselInPipeline(activeDeck);
              const stageLabel = getStageMeta(getCarouselStage(activeDeck)).shortLabel;
              return (
                <button
                  type="button"
                  data-testid="carousel-add-to-pipeline-btn"
                  aria-pressed={inPipeline}
                  onClick={() => {
                    onAddToPipeline(activeDeck);
                    setMobileStudioActionsOpen(false);
                  }}
                  className={`w-full min-h-[48px] px-3.5 rounded-xl border text-left flex items-center justify-between gap-3 text-sm font-medium cursor-pointer ${
                    inPipeline
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-[#131B24] text-[#E2E8F0] border-white/[0.1]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    {inPipeline ? (
                      <Check className="w-4 h-4 shrink-0" />
                    ) : (
                      <Clapperboard className="w-4 h-4 text-[#38bdf8] shrink-0" />
                    )}
                    <span>{inPipeline ? tVis('visual:auto.inPipeline') : tVis('visual:auto.addToPipeline')}</span>
                  </span>
                  <span className="text-[11px] text-[#8A9AA8]">{stageLabel}</span>
                </button>
              );
            })()}

            {activeDeck && (
              <button
                type="button"
                data-testid="carousel-favorite-toggle"
                aria-pressed={Boolean(activeDeck.isFavorite)}
                onClick={() => {
                  onSaveDeck(toggleDeckFavorite(activeDeck));
                  setMobileStudioActionsOpen(false);
                }}
                className={`w-full min-h-[46px] px-3.5 rounded-xl border text-left flex items-center justify-between gap-3 text-sm font-medium cursor-pointer ${
                  activeDeck.isFavorite
                    ? 'bg-[#191a1f] text-[#7dd3fc] border-[#38bdf8]/60'
                    : 'bg-[#0C1016] text-[#CBD5E1] border-white/[0.1]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Star
                    className={`w-4 h-4 ${
                      activeDeck.isFavorite ? 'fill-[#38bdf8] text-[#38bdf8]' : 'text-[#8CA0AB]'
                    }`}
                  />
                  <span>{activeDeck.isFavorite ? tVis('visual:auto.favoritedDeck') : tVis('visual:auto.favoriteDeck')}</span>
                </span>
                <span className="text-[11px] text-[#8A9AA8]">
                  {activeDeck.isFavorite ? tVis('visual:auto.saved') : tVis('visual:auto.star')}
                </span>
              </button>
            )}
          </div>
        </MobileSheet>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 md:pt-14 pb-20 space-y-5 md:space-y-6">
      {/* Header */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#1A2830] md:border-b-0 pb-4 md:pb-1">
        <div className="space-y-1">
          <p className="text-xs font-mono text-[#2BB3C0]">{tVis('visual:carouselStudio.aiPhotoCarouselStudioCalibrated')}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-tight">{tVis('visual:carouselStudio.copyPlanner')}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 md:rounded-2xl md:bg-[#0D1016]/88 md:backdrop-blur-xl md:border md:border-white/[0.09] md:p-1.5 md:shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
          {/* Workspace Mode Switcher */}
          <div
            className="inline-flex rounded-md md:rounded-xl border border-[#24353F] md:border-white/[0.08] bg-[#080D11] md:bg-black/35 p-0.5"
            role="tablist"
            aria-label={tVis('visual:carouselStudio.carouselStudioMode')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => setWorkspaceMode('photo-designer')}
              className="px-3 py-1.5 text-xs font-medium rounded md:rounded-lg transition-colors cursor-pointer whitespace-nowrap text-[#8CA0AB] hover:text-[#F1F5F6]"
            >{tVis('visual:carouselStudio.photoDesigner')}</button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              onClick={() => setWorkspaceMode('script-planner')}
              className="px-3 py-1.5 text-xs font-medium rounded md:rounded-lg transition-colors cursor-pointer whitespace-nowrap bg-[#17242C] md:bg-[#38bdf8] text-[#F1F5F6] md:text-[#0B0D10] font-semibold"
            >{tVis('visual:carouselStudio.copyPlanner')}</button>
          </div>

          {activeDeck && (
            <button
              type="button"
              data-testid="carousel-favorite-toggle"
              aria-pressed={Boolean(activeDeck.isFavorite)}
              aria-label={
                activeDeck.isFavorite
                  ? tVis('visual:auto.unfavoriteCarousel', { v1: activeDeck.title })
                  : tVis('visual:auto.favoriteCarousel', { v1: activeDeck.title })
              }
              onClick={() => onSaveDeck(toggleDeckFavorite(activeDeck))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md md:rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                activeDeck.isFavorite
                  ? 'bg-[#191a1f] text-[#7dd3fc] border-[#38bdf8]'
                  : 'bg-[#111B21] md:bg-white/[0.04] text-[#8CA0AB] border-[#24353F] md:border-white/[0.08] hover:border-[#38bdf8] hover:text-[#F1F5F6]'
              }`}
              title={activeDeck.isFavorite ? tVis('visual:auto.removeDeckFromFavorites') : tVis('visual:auto.starFavoriteCarouselDeck')}
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  activeDeck.isFavorite ? 'fill-[#38bdf8] text-[#38bdf8]' : ''
                }`}
              />
              {activeDeck.isFavorite ? tVis('visual:auto.favorited') : tVis('visual:auto.favorite')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAnalyzer((prev) => !prev)}
            aria-expanded={showAnalyzer}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium border rounded-md md:rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
              showAnalyzer
                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                : 'bg-[#111B21] md:bg-white/[0.04] text-[#D7E2E7] border-[#24353F] md:border-white/[0.08] hover:border-[#2BB3C0]'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            {showAnalyzer ? tVis('visual:auto.closeReferenceAnalyzer') : tVis('visual:auto.analyzeReferenceCarousel')}
          </button>

          <button
            type="button"
            onClick={handleCreateBlankDeck}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#E2EBEE] bg-[#111B21] md:bg-white/[0.04] hover:bg-[#192832] md:hover:bg-white/[0.08] border border-[#24353F] md:border-white/[0.08] hover:border-[#38bdf8]/50 rounded-md md:rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />{tVis('visual:carouselStudio.newDeck')}</button>
        </div>
      </section>

      {/* Script & Copy Planner Workspace */}
      {workspaceMode === 'script-planner' && (
        <div className="space-y-6">
      {/* Reference Carousel Reverse-Engineer Panel (for @imvonta_ screenshots or pasted slides) */}
      {showAnalyzer && (
        <section
          aria-label={tVis('visual:carouselStudio.reverseEngineerReferenceCarousel')}
          className="bg-[#0D1418] md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-[#2BB3C0]/45 rounded-lg md:rounded-3xl p-5 sm:p-6 space-y-4 md:shadow-[0_20px_56px_rgba(0,0,0,0.55)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{tVis('visual:carouselStudio.reverseEngineerAnyCreatorApos')}</div>
              <h2 className="font-display text-xl font-bold text-[#F1F5F6] mt-0.5">{tVis('visual:carouselStudio.extractSlideBlueprintFromScreenshots')}</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAnalyzer(false)}
              aria-label={tVis('visual:carouselStudio.closeReferenceAnalyzer')}
              className="p-1.5 text-[#7D939E] hover:text-[#F1F5F6] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAnalyzeReference} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="ref-creator-handle" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">{tVis('visual:carouselStudio.creatorHandle')}</label>
                <input
                  id="ref-creator-handle"
                  type="text"
                  value={refHandle}
                  onChange={(e) => setRefHandle(e.target.value)}
                  placeholder="@imvonta_"
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="md:col-span-2">
                <span className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">{tVis('visual:carouselStudio.uploadCarouselScreenshotsUpTo')}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => void handleRefImageFiles(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#2BB3C0]" />{tVis('visual:carouselStudio.selectSlideScreenshots')}{refImages.length}/15)
                  </button>
                  {refImages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setRefImages([])}
                      className="text-xs text-[#8CA0AB] hover:text-[#F87171] cursor-pointer"
                    >{tVis('visual:carouselStudio.clearImages')}</button>
                  )}
                </div>
                {refImages.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {refImages.map((img) => (
                      <div key={img.id} className="relative w-14 h-16 rounded border border-[#24353F] overflow-hidden bg-[#090F13]">
                        {img.previewUrl?.trim() ? (
                          <img src={img.previewUrl} alt={img.name} className="w-full h-full object-cover" />
                        ) : null}
                        <button
                          type="button"
                          aria-label={tVis('visual:auto.remove', { v1: img.name })}
                          onClick={() => setRefImages((prev) => prev.filter((x) => x.id !== img.id))}
                          className="absolute top-0.5 right-0.5 p-0.5 bg-black/75 text-white rounded cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="ref-carousel-notes" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">{tVis('visual:carouselStudio.optionalPasteSlideCopyCaptions')}</label>
              <textarea
                id="ref-carousel-notes"
                rows={3}
                value={refNotes}
                onChange={(e) => setRefNotes(e.target.value)}
                placeholder={tVis('visual:carouselStudio.exampleSlide1OpensWith')}
                className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            {refError && (
              <p role="alert" className="text-xs text-[#FCA5A5]">
                {refError}
              </p>
            )}

            <button
              type="submit"
              disabled={isAnalyzingRef}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              {isAnalyzingRef && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isAnalyzingRef ? tVis('visual:auto.extractingBlueprint') : tVis('visual:auto.extractReusableCarouselBlueprint')}
            </button>
          </form>
        </section>
      )}

      {/* Main Generator + Studio Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Fast Carousel Idea Generator + Saved Decks */}
        <div className="lg:col-span-5 space-y-5">
          {/* Step 1: Fast Carousel Idea Builder */}
          <section className="bg-[#0D1418] md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-[#1C2A32] md:border-white/[0.08] rounded-lg md:rounded-3xl p-5 space-y-4 md:shadow-[0_20px_56px_rgba(0,0,0,0.55)]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#F1F5F6]">{tVis('visual:carouselStudio.k01GenerateCarouselIdeas')}</h2>
              <span className="font-mono text-[11px] tabular-nums text-[#7D939E]">
                {tVis('visual:plurals.slides', { count: slideCount })}
              </span>
            </div>

            {/* Topic Pillar Selector (Lifestyle, Teaching, Showing, Month Recap, Journey) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#A2B3BC]">{tVis('visual:carouselStudio.contentTopicPillar')}</span>
                <span className="text-[11px] font-mono text-[#7D939E]">
                  {activeTopicCategory ? activeTopicCategory.shortLabel : tVis('visual:auto.all5Pillars')}
                </span>
              </div>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label={tVis('visual:carouselStudio.carouselContentTopicPillars')}
              >
                <button
                  type="button"
                  onClick={() => handleSelectTopicPillar('all')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    selectedTopic === 'all'
                      ? 'bg-[#2BB3C0]/15 text-[#2BB3C0] border-[#2BB3C0]/60 font-semibold'
                      : 'bg-[#090F13] text-[#8CA0AB] border-[#1E2E37] hover:border-[#2C404C] hover:text-[#F1F5F6]'
                  }`}
                >{tVis('visual:carouselStudio.allTopics')}</button>
                {CAROUSEL_TOPICS.map((pillar) => {
                  const active = selectedTopic === pillar.id;
                  return (
                    <button
                      key={pillar.id}
                      type="button"
                      onClick={() => handleSelectTopicPillar(pillar.id)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                          : 'bg-[#090F13] text-[#C6D4DB] border-[#1E2E37] hover:border-[#2BB3C0]/60 hover:text-[#F1F5F6]'
                      }`}
                    >
                      {pillar.shortLabel}
                    </button>
                  );
                })}
              </div>
              {activeTopicCategory && (
                <p className="text-[11px] text-[#8CA0AB] leading-snug">
                  {activeTopicCategory.tagline}
                </p>
              )}
            </div>

            {/* Framework Selector */}
            <div className="space-y-2 pt-2 border-t border-[#1A2830] md:border-white/[0.07]">
              <div className="text-xs font-semibold text-[#A2B3BC]">{tVis('visual:carouselStudio.carouselStyleFormula')}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CAROUSEL_FRAMEWORKS.map((fw) => {
                  const isSelected = selectedFormat === fw.id;
                  return (
                    <button
                      key={fw.id}
                      type="button"
                      onClick={() => {
                        setSelectedFormat(fw.id);
                        setSlideCount(fw.recommendedSlides);
                      }}
                      className={`p-3 text-left rounded-md md:rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#122028] md:bg-[#38bdf8]/10 border-[#38bdf8] md:border-[#38bdf8]/60'
                          : 'bg-[#090F13] md:bg-white/[0.03] border-[#1E2E37] md:border-white/[0.07] hover:border-[#2C404C] md:hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#F1F5F6]">
                        {tVis(`visual:carouselFrameworks.${fw.id}.label`)}
                      </div>
                      <div className="mt-1 text-[11px] text-[#8CA0AB] leading-snug">
                        {tVis(`visual:carouselFrameworks.${fw.id}.tagline`)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {referenceBlueprints.length > 0 && (
                <div className="pt-1 space-y-1.5">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{tVis('visual:carouselStudio.yourReverseEngineeredBlueprints')}</div>
                  <div className="space-y-1.5">
                    {referenceBlueprints.map((bp) => {
                      const isSelected =
                        selectedFormat === 'custom-blueprint' && activeBlueprint?.id === bp.id;
                      return (
                        <button
                          key={bp.id}
                          type="button"
                          onClick={() => {
                            setSelectedBlueprintId(bp.id);
                            setSelectedFormat('custom-blueprint');
                          }}
                          className={`w-full p-2.5 text-left rounded-md md:rounded-xl border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#10242A] border-[#2BB3C0]'
                              : 'bg-[#090F13] md:bg-white/[0.03] border-[#1E2E37] md:border-white/[0.07] hover:border-[#2BB3C0]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F1F5F6]">{bp.name}</span>
                            <span className="font-mono text-[11px] text-[#2BB3C0]">{bp.creatorHandle}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#8CA0AB] line-clamp-2">
                            {bp.hookFormula}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Slide Count Selector (1-15) */}
            <div className="space-y-2 pt-2 border-t border-[#1A2830] md:border-white/[0.07]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#A2B3BC]">{tVis('visual:carouselStudio.slideCount')}<span className="font-mono text-[11px] text-[#7D939E]">(1–15)</span>
                </span>
                <div className="flex items-center gap-1" role="group" aria-label={tVis('visual:carouselStudio.exactSlideCount1To')}>
                  <button
                    type="button"
                    aria-label={tVis('visual:carouselStudio.decreaseSlideCount')}
                    disabled={slideCount <= MIN_CAROUSEL_SLIDES}
                    onClick={() => setSlideCount((c) => clampCarouselSlideCount(c - 1))}
                    className="w-6 h-7 text-xs font-mono rounded md:rounded-lg border border-[#24353F] md:border-white/[0.08] bg-[#090F13] md:bg-white/[0.04] text-[#C6D4DB] hover:border-[#2BB3C0] cursor-pointer disabled:opacity-35"
                  >
                    -
                  </button>
                  <div className="w-28 shrink-0">
                    <ObsidianSelect
                      size="sm"
                      data-testid="planner-slide-count-select"
                      ariaLabel={tVis('visual:ariaLabels.exactSlideCount1To15')}
                      value={String(slideCount)}
                      onChange={(val) => setSlideCount(clampCarouselSlideCount(Number(val)))}
                      options={Array.from({ length: MAX_CAROUSEL_SLIDES }, (_, i) => i + 1).map((n) => ({
                        value: String(n),
                        label: tVis('visual:plurals.slides', { count: n }),
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={tVis('visual:carouselStudio.increaseSlideCount')}
                    disabled={slideCount >= MAX_CAROUSEL_SLIDES}
                    onClick={() => setSlideCount((c) => clampCarouselSlideCount(c + 1))}
                    className="w-6 h-7 text-xs font-mono rounded md:rounded-lg border border-[#24353F] md:border-white/[0.08] bg-[#090F13] md:bg-white/[0.04] text-[#C6D4DB] hover:border-[#2BB3C0] cursor-pointer disabled:opacity-35"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tVis('visual:carouselStudio.quickSlideCountPresets')}>
                {CAROUSEL_SLIDE_PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    data-testid={`planner-slide-preset-${n}`}
                    onClick={() => setSlideCount(n)}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded md:rounded-lg border transition-colors cursor-pointer ${
                      slideCount === n
                        ? 'bg-[#38bdf8] md:bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] md:border-[#38bdf8] font-semibold'
                        : 'bg-[#090F13] md:bg-white/[0.03] text-[#8CA0AB] border-[#24353F] md:border-white/[0.08] hover:border-[#2BB3C0]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Topic / Life Moment Input */}
            <div className="space-y-2">
              {loadedFromNoteTitle && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-md md:rounded-xl bg-[#10242A] border border-[#2BB3C0]/45 text-xs text-[#7DE3ED]"
                >
                  <span className="truncate">{tVis('visual:carouselStudio.loadedFromIdeaNote')}<strong className="font-semibold text-[#F1F5F6]">{loadedFromNoteTitle}</strong>
                  </span>
                  <button
                    type="button"
                    aria-label={tVis('visual:carouselStudio.dismissLoadedNoteBanner')}
                    onClick={() => setLoadedFromNoteTitle(null)}
                    className="text-[#7DE3ED]/80 hover:text-[#F1F5F6] cursor-pointer shrink-0 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="carousel-topic-input" className="text-xs font-semibold text-[#A2B3BC]">{tVis('visual:carouselStudio.lifeMomentLessonOrVisual')}</label>
                <VoiceDictationButton
                  compact
                  label={tVis('visual:auto.dictate')}
                  onTranscript={(spoken) =>
                    setTopicInput((prev) => mergeTranscriptText(prev, spoken))
                  }
                />
              </div>
              <textarea
                ref={topicInputRef}
                id="carousel-topic-input"
                rows={3}
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                placeholder={tVis('visual:carouselStudio.example3BeginnerMistakesPeople')}
                className="scroll-mt-24 w-full px-3 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            {/* 4 Instant Free Local Carousel Sparks */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-[#7D939E]">{tVis('visual:carouselStudio.instant')}{' '}{activeTopicCategory ? `${activeTopicCategory.shortLabel} ` : ''}{tVis('visual:carouselStudio.sparks')}</span>
                <button
                  type="button"
                  onClick={() => setSparkOffset((prev) => prev + 4)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2BB3C0] hover:text-[#4AD1DF] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />{tVis('visual:carouselStudio.shuffle')}</button>
              </div>
              <div className="space-y-1.5">
                {visibleSparks.map((spark) => (
                  <button
                    key={spark}
                    type="button"
                    onClick={() => setTopicInput(spark)}
                    className="w-full px-3 py-2 text-left text-xs text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#090F13] md:bg-white/[0.03] hover:bg-[#111B21] md:hover:bg-white/[0.06] border border-[#1A2830] md:border-white/[0.07] hover:border-[#2BB3C0]/60 rounded-md md:rounded-xl transition-colors cursor-pointer leading-snug"
                  >
                    {spark}
                  </button>
                ))}
              </div>
            </div>

            {genError && (
              <p role="alert" className="text-xs text-[#FCA5A5]">
                {genError}
              </p>
            )}

            <button
              type="button"
              disabled={isGeneratingIdeas}
              onClick={() => void handleGenerateIdeas()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B0D10] bg-[#38bdf8] md:bg-[#38bdf8] hover:bg-[#7dd3fc] md:hover:bg-sky-400 rounded-md md:rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {isGeneratingIdeas ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{ideasProgressStage}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />{tVis('visual:carouselStudio.generate3CarouselIdeas')}</>
              )}
            </button>

            {/* Generated Carousel Ideas */}
            {ideas.length > 0 && (
              <div
                ref={ideasSectionRef}
                className="scroll-mt-24 pt-4 border-t border-[#1A2830] md:border-white/[0.07] space-y-3 animate-view-enter"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">{tVis('visual:carouselStudio.pickAnAngleScriptDeck')}</div>
                  <div className="w-56 sm:w-64 min-w-0">
                    <ObsidianSelect
                      size="sm"
                      ariaLabel={tVis('visual:ariaLabels.starterLookForPhotoManagerConversion')}
                      value={ideaComboId}
                      onChange={setIdeaComboId}
                      options={[
                        {
                          value: 'brand-signature',
                          label: `Style DNA: ${activeStyle?.name || 'Brand Signature'}`,
                        },
                        ...CAROUSEL_FONT_COMBINATIONS.map((combo) => ({
                          value: combo.id,
                          label: `${combo.name} (${combo.vibeTag})`,
                        })),
                      ]}
                    />
                  </div>
                </div>
                {ideas.map((idea) => {
                  const isBuilding = buildingIdeaId === idea.id;
                  return (
                    <div
                      key={idea.id}
                      data-testid={`carousel-idea-card-${idea.id}`}
                      className="bg-[#090F13] md:bg-white/[0.03] border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-2xl p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#F1F5F6] leading-snug">
                          {idea.title}
                        </h3>
                        <span className="font-mono text-[11px] tabular-nums text-[#2BB3C0] shrink-0">
                          {tVis('visual:plurals.slides', { count: idea.slideCount })}
                        </span>
                      </div>
                      <p className="text-xs text-[#38bdf8] font-medium">{tVis('visual:carouselStudio.coverLdquo')}{idea.coverHook}{tVis('visual:carouselStudio.rdquo')}</p>
                      <p className="text-xs text-[#A2B3BC] leading-relaxed">
                        {idea.storyToLessonArc}
                      </p>
                      <p className="text-[11px] text-[#7D939E]">{tVis('visual:carouselStudio.visuals')}{' '}{idea.visualConcept}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={Boolean(buildingIdeaId)}
                          onClick={() => void handleBuildDeckFromIdea(idea, { openPhotoDesigner: false })}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBuilding && buildingIdeaTarget === 'planner' ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span className="truncate">{buildProgressStage}</span>
                            </>
                          ) : (
                            <>
                              <Layers className="w-3.5 h-3.5" />{tVis('visual:carouselStudio.build')}{' '}{slideCount}{tVis('visual:carouselStudio.slideDeck')}</>
                          )}
                        </button>
                        <button
                          type="button"
                          data-testid={`send-idea-to-photo-btn-${idea.id}`}
                          disabled={Boolean(buildingIdeaId)}
                          onClick={() => void handleBuildDeckFromIdea(idea, { openPhotoDesigner: true })}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBuilding && buildingIdeaTarget === 'photo' ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span className="truncate">{buildProgressStage}</span>
                            </>
                          ) : (
                            <>
                              <Wand2 className="w-3.5 h-3.5" />{tVis('visual:carouselStudio.sendToAiPhotoManager')}</>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Saved Carousel Decks Library */}
          <section className="bg-[#0D1418] md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-[#1C2A32] md:border-white/[0.08] rounded-lg md:rounded-3xl p-4 sm:p-5 space-y-3 md:shadow-[0_20px_56px_rgba(0,0,0,0.55)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#F1F5F6]">{tVis('visual:carouselStudio.savedCarouselDecks')}{' '}
                <span className="font-mono text-xs tabular-nums text-[#2BB3C0]">
                  ({decks.length})
                </span>
              </h2>
              <div
                className="inline-flex rounded border border-[#24353F] bg-[#080D11] p-0.5"
                role="group"
                aria-label={tVis('visual:carouselStudio.filterSavedCarouselDecks')}
              >
                <button
                  type="button"
                  onClick={() => setDeckFilterMode('all')}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                    deckFilterMode === 'all'
                      ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                      : 'text-[#7D939E] hover:text-[#D7E2E7]'
                  }`}
                >{tVis('visual:carouselStudio.all')}{decks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDeckFilterMode('favorites')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                    deckFilterMode === 'favorites'
                      ? 'bg-[#191a1f] text-[#7dd3fc] font-semibold'
                      : 'text-[#7D939E] hover:text-[#D7E2E7]'
                  }`}
                >{tVis('visual:carouselStudio.fav')}{favoriteDecksCount})
                </button>
              </div>
            </div>

            {visibleDecks.length === 0 ? (
              <p className="text-xs text-[#7D939E] py-3">
                {deckFilterMode === 'favorites'
                  ? tVis('visual:auto.noFavoriteDecksYetStar')
                  : tVis('visual:auto.noDecksYetGenerateA')}
              </p>
            ) : (
              <div className="divide-y divide-[#1A2830] max-h-60 overflow-y-auto -mx-4 px-4">
                {visibleDecks.map((d) => {
                  const isSelected = activeDeck?.id === d.id;
                  return (
                    <div
                      key={d.id}
                      className={`py-2.5 flex items-start justify-between gap-2 ${
                        isSelected ? 'bg-[#121E25] -mx-4 px-4' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDeck(d.id);
                          setActiveSlideIndex(0);
                        }}
                        className="flex-1 text-left cursor-pointer min-w-0"
                      >
                        <div className="text-[11px] font-mono tabular-nums text-[#2BB3C0]">
                          {d.slides.length}{' '}{tVis('visual:carouselStudio.slides')}{' '}{getStageMeta(getCarouselStage(d)).shortLabel} · {d.formatLabel}
                        </div>
                        <div className="text-sm font-medium text-[#F1F5F6] truncate mt-0.5">
                          {d.title || tVis('visual:auto.untitledCarousel')}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={d.isFavorite ? tVis('visual:auto.unstar', { v1: d.title }) : tVis('visual:auto.star2', { v1: d.title })}
                        onClick={() => onSaveDeck(toggleDeckFavorite(d))}
                        className={`p-1.5 cursor-pointer shrink-0 ${
                          d.isFavorite
                            ? 'text-[#38bdf8]'
                            : 'text-[#6D828D] hover:text-[#38bdf8]'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${d.isFavorite ? 'fill-[#38bdf8]' : ''}`} />
                      </button>
                      <button
                        type="button"
                        aria-label={tVis('visual:auto.deleteCarousel', { v1: d.title })}
                        onClick={() => onDeleteDeck(d.id)}
                        className="p-1.5 text-[#6D828D] hover:text-[#F87171] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Interactive Slide Deck Editor & Live 4:5 Instagram Preview */}
        <div ref={deckEditorRef} className="lg:col-span-7 scroll-mt-24">
          {!activeDeck ? (
            <div className="bg-[#0D1418] md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-[#1C2A32] md:border-white/[0.08] rounded-lg md:rounded-3xl p-10 text-center space-y-4 md:shadow-[0_20px_56px_rgba(0,0,0,0.55)]">
              <Layers className="w-8 h-8 text-[#38bdf8] mx-auto" />
              <h2 className="font-display text-2xl font-bold text-[#F1F5F6]">{tVis('visual:carouselStudio.buildYourFirstCarouselDeck')}</h2>
              <p className="text-sm text-[#A2B3BC] max-w-md mx-auto">{tVis('visual:carouselStudio.pickALifeToLesson')}</p>
              <button
                type="button"
                onClick={handleCreateBlankDeck}
                className="px-4 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-md md:rounded-xl cursor-pointer"
              >{tVis('visual:carouselStudio.createBlank')}{' '}{slideCount}{tVis('visual:carouselStudio.slideDeck')}</button>
            </div>
          ) : (
            <div className="bg-[#0D1418] md:bg-[#0D1117]/88 md:backdrop-blur-xl border border-[#1C2A32] md:border-white/[0.08] rounded-lg md:rounded-3xl p-5 sm:p-6 space-y-6 md:shadow-[0_20px_56px_rgba(0,0,0,0.55)]">
              {/* Deck Header & Export Actions */}
              <div className="min-w-0 max-w-full space-y-3.5 border-b border-[#1A2830] md:border-white/[0.07] pb-4">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-[11px] font-mono tabular-nums text-[#2BB3C0] truncate">
                      {activeDeck.formatLabel} · {activeDeck.slides.length}{tVis('visual:carouselStudio.slides2')}</div>
                    <input
                      type="text"
                      aria-label={tVis('visual:carouselStudio.carouselDeckTitle')}
                      value={activeDeck.title}
                      onChange={(e) => handleUpdateDeckField('title', e.target.value)}
                      className="min-w-0 w-full font-display text-2xl font-bold text-[#F1F5F6] bg-transparent border-b border-transparent hover:border-[#24353F] focus:border-[#2BB3C0] focus:outline-none pb-0.5"
                    />
                  </div>
                  {/* 1-Tap Production Pipeline Stage Selector */}
                  <div
                    className="flex flex-wrap items-center gap-1.5 shrink-0 min-w-0"
                    role="group"
                    aria-label={tVis('visual:carouselStudio.carouselProductionStage')}
                  >
                    {PRODUCTION_STAGES.map((stage) => {
                      const current = getCarouselStage(activeDeck);
                      const isActive = current === stage.id;
                      return (
                        <button
                          key={stage.id}
                          type="button"
                          onClick={() =>
                            onSaveDeck({
                              ...activeDeck,
                              productionStage: stage.id as ProductionStage,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          aria-pressed={isActive}
                          className={`px-2.5 py-1 text-[11px] font-mono rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                              : 'bg-[#090F13] md:bg-white/[0.03] text-[#8CA0AB] border-[#1E2E37] md:border-white/[0.08] hover:border-[#2BB3C0]/60 hover:text-[#F1F5F6]'
                          }`}
                        >
                          {stage.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {/* Single Primary Focal CTA */}
                  <button
                    type="button"
                    data-testid="sync-planner-to-photo-btn"
                    onClick={handlePushActiveDeckCopyToPhotoManager}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    title={tVis('visual:carouselStudio.transferAllSlideHeadlinesBody')}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{tVis('visual:carouselStudio.openInPhotoDesigner')}</span>
                  </button>

                  {/* Secondary Studio Actions */}
                  {onOpenVisualStudio && (
                    <button
                      type="button"
                      data-testid="carousel-planner-design-visual-btn"
                      onClick={() =>
                        onOpenVisualStudio({
                          id: `seed-carousel-${activeDeck.id}-${Date.now()}`,
                          source: 'carousel',
                          title: activeDeck.title || 'Carousel Deck',
                          aspectRatio: '4:5',
                          slides: activeDeck.slides.map((s, idx) => ({
                            title: `Slide ${idx + 1}`,
                            tag: `${activeDeck.title || 'CAROUSEL'} · 0${idx + 1}`,
                            headline: s.headline || activeDeck.title,
                            subhead: s.bodyCopy || '',
                          })),
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E2E8F0] bg-[#10161E] hover:bg-[#17202B] border border-white/[0.12] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      title={tVis('visual:carouselStudio.openSlidesInVisualStory')}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
                      <span>{tVis('visual:carouselStudio.designVisual')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="carousel-director-polish-btn"
                    disabled={isPolishingDeck}
                    onClick={() => void handleRunCarouselDirectorPolish()}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#E2E8F0] bg-[#10161E] hover:bg-[#17202B] border border-[#2BB3C0]/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                    title={tVis('visual:carouselStudio.run2ndPassDirectorQuality')}
                  >
                    {isPolishingDeck ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" aria-hidden="true" />
                        <span>{tVis('visual:carouselStudio.polishing')}</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                        <span>{tVis('visual:carouselStudio.directorPolish')}</span>
                      </>
                    )}
                  </button>

                  {onAddToPipeline && (() => {
                    const inPipeline = isCarouselInPipeline(activeDeck);
                    const stageLabel = getStageMeta(getCarouselStage(activeDeck)).shortLabel;
                    return (
                      <button
                        type="button"
                        data-testid="carousel-planner-add-to-pipeline-btn"
                        aria-pressed={inPipeline}
                        title={
                          inPipeline
                            ? tVis('visual:auto.inShootBoard', { v1: stageLabel })
                            : tVis('visual:auto.addCarouselDeckToShoot')
                        }
                        onClick={() => onAddToPipeline(activeDeck)}
                        className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                          inPipeline
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/20'
                            : 'bg-[#10161E] hover:bg-[#17202B] text-[#E2E8F0] border border-white/[0.12]'
                        }`}
                      >
                        {inPipeline ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Clapperboard className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                        )}
                        <span>{inPipeline ? tVis('visual:auto.inPipeline') : tVis('visual:auto.addToPipeline')}</span>
                      </button>
                    );
                  })()}

                  {/* Quiet Utility Cluster */}
                  <div className="inline-flex flex-wrap items-center gap-1.5">
                    {onRepurposeToScript && (
                      <button
                        type="button"
                        disabled={isRepurposingToScript}
                        onClick={() => void onRepurposeToScript(activeDeck)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#0A0E13] hover:bg-[#131B24] border border-white/[0.08] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        {isRepurposingToScript ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            <span>{tVis('visual:carouselStudio.converting')}</span>
                          </>
                        ) : (
                          <>
                            <Clapperboard className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />
                            <span>{tVis('visual:carouselStudio.toReelScript')}</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyDeckText()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#0A0E13] hover:bg-[#131B24] border border-white/[0.08] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {copiedDeck ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#34D399]" />
                          <span>{tVis('visual:carouselStudio.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                          <span>{tVis('visual:carouselStudio.copy')}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadDeckText}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#0A0E13] hover:bg-[#131B24] border border-white/[0.08] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>{tVis('visual:carouselStudio.txt')}</span>
                    </button>
                  </div>
                </div>
              </div>

              <CarouselDeckReadinessBar
                deck={activeDeck}
                onJumpToSlide={(idx) => {
                  setPlannerSlideDir(idx >= safeSlideIdx ? 'next' : 'prev');
                  setPlannerTransitionTick((n) => n + 1);
                  setActiveSlideIndex(idx);
                }}
              />

              {renderCarouselDirectorPolishPanel()}

              {/* Live 4:5 Instagram Frame Preview + Slide Editor */}
              {currentSlide && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                  {/* Live Darkroom Slide Preview */}
                  <div className="md:col-span-5 space-y-3">
                    <div
                      data-testid="carousel-slide-preview"
                      className="aspect-[4/5] w-full bg-gradient-to-b from-[#0C171D] via-[#070B0E] to-[#120E09] border border-[#24353F] md:border-white/[0.1] rounded-lg md:rounded-2xl p-5 flex flex-col justify-between relative overflow-hidden md:shadow-[0_18px_48px_rgba(0,0,0,0.65)]"
                    >
                      {(() => {
                        const t = resolveSlideTransition(
                          currentSlide.transition,
                          activeDeck.slideTransition
                        );
                        const animClass =
                          plannerTransitionTick === 0 || t === 'none'
                            ? ''
                            : t === 'slide'
                              ? plannerSlideDir === 'prev'
                                ? 'animate-carousel-slide-prev'
                                : 'animate-carousel-slide-next'
                              : t === 'fade'
                                ? 'animate-carousel-fade'
                                : t === 'zoom'
                                  ? 'animate-carousel-zoom'
                                  : 'animate-carousel-blur-dissolve';
                        return (
                          <div
                            key={`planner-slide-${currentSlide.id}-${plannerTransitionTick}`}
                            className={`flex flex-col justify-between h-full ${animClass}`}
                          >
                            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                              <span>{resolvedCreatorHandle}</span>
                              <span className="tabular-nums">
                                {String(currentSlide.slideNumber).padStart(2, '0')} /{' '}
                                {String(activeDeck.slides.length).padStart(2, '0')}
                              </span>
                            </div>

                            <div className="space-y-3 my-auto">
                              <div className="text-[10px] font-mono uppercase tracking-widest text-[#38bdf8]">
                                {currentSlide.role}
                              </div>
                              <div className="font-display text-2xl font-bold text-[#F1F5F6] leading-tight">
                                {currentSlide.headline || tVis('visual:auto.slideHeadline')}
                              </div>
                              <p className="text-xs text-[#C6D4DB] leading-relaxed">
                                {currentSlide.bodyCopy}
                              </p>
                            </div>

                            <div className="pt-3 border-t border-[#1E2E37] text-[10px] font-mono text-[#7D939E] leading-snug">{tVis('visual:carouselStudio.shot')}{' '}{currentSlide.visualDirection}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Slide Navigation Strip (Drag numbers to reorder slides) */}
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-label={tVis('visual:carouselStudio.previousSlide')}
                        disabled={safeSlideIdx === 0}
                        onClick={() => {
                          setPlannerSlideDir('prev');
                          setPlannerTransitionTick((n) => n + 1);
                          setActiveSlideIndex((i) => Math.max(0, i - 1));
                        }}
                        className="p-2 text-[#D7E2E7] bg-[#111B21] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="flex flex-wrap items-center justify-center gap-1">
                        {activeDeck.slides.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            draggable
                            title={tVis('visual:auto.slideDragToReorder', { v1: s.slideNumber })}
                            onDragStart={(e) => {
                              setDraggedPlannerIdx(idx);
                              setDropPlannerIdx(idx);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(idx));
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dropPlannerIdx !== idx) setDropPlannerIdx(idx);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const fromIdx =
                                draggedPlannerIdx !== null
                                  ? draggedPlannerIdx
                                  : Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
                              setDraggedPlannerIdx(null);
                              setDropPlannerIdx(null);
                              if (Number.isFinite(fromIdx) && fromIdx >= 0 && fromIdx !== idx) {
                                handleReorderPlannerSlides(fromIdx, idx);
                              }
                            }}
                            onDragEnd={() => {
                              setDraggedPlannerIdx(null);
                              setDropPlannerIdx(null);
                            }}
                            onClick={() => {
                              setPlannerSlideDir(idx >= safeSlideIdx ? 'next' : 'prev');
                              setPlannerTransitionTick((n) => n + 1);
                              setActiveSlideIndex(idx);
                            }}
                            className={`w-7 h-7 text-xs font-mono tabular-nums rounded border transition-all cursor-grab active:cursor-grabbing ${
                              dropPlannerIdx === idx &&
                              draggedPlannerIdx !== null &&
                              draggedPlannerIdx !== idx
                                ? 'border-[#2BB3C0] ring-2 ring-[#2BB3C0]/80 bg-[#132630] text-[#F1F5F6]'
                                : idx === safeSlideIdx
                                  ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                                  : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:border-[#2BB3C0]'
                            }`}
                          >
                            {s.slideNumber}
                          </button>
                        ))}
                        {activeDeck.slides.length < MAX_CAROUSEL_SLIDES && (
                          <button
                            type="button"
                            aria-label={tVis('visual:carouselStudio.addSlide')}
                            onClick={handleAddSlide}
                            className="w-7 h-7 flex items-center justify-center text-[#2BB3C0] bg-[#090F13] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label={tVis('visual:carouselStudio.nextSlide')}
                        disabled={safeSlideIdx >= activeDeck.slides.length - 1}
                        onClick={() => {
                          setPlannerSlideDir('next');
                          setPlannerTransitionTick((n) => n + 1);
                          setActiveSlideIndex((i) => Math.min(activeDeck.slides.length - 1, i + 1));
                        }}
                        className="p-2 text-[#D7E2E7] bg-[#111B21] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-40"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Interactive Sortable Slide Flow Panel (Drag-and-drop + Touch + Move Up/Down) */}
                    <CarouselSlideFlowReorder
                      slides={activeDeck.slides}
                      activeSlideIndex={safeSlideIdx}
                      onSelectSlide={(idx) => {
                        setPlannerSlideDir(idx >= safeSlideIdx ? 'next' : 'prev');
                        setPlannerTransitionTick((n) => n + 1);
                        setActiveSlideIndex(idx);
                      }}
                      onReorderSlides={handleReorderPlannerSlides}
                      onAddSlide={handleAddSlide}
                      canAddSlide={activeDeck.slides.length < MAX_CAROUSEL_SLIDES}
                      maxSlides={MAX_CAROUSEL_SLIDES}
                      reorderNotice={plannerReorderNotice}
                    />
                  </div>

                  {/* Active Slide Editable Fields */}
                  <div className="md:col-span-7 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs uppercase tracking-wider text-[#d0d6e0]">{tVis('visual:carouselStudio.editingSlide')}{' '}{currentSlide.slideNumber}{' '}{tVis('visual:carouselStudio.of')}{' '}{activeDeck.slides.length}
                      </span>
                      {activeDeck.slides.length > MIN_CAROUSEL_SLIDES && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSlide(currentSlide.id)}
                          className="inline-flex items-center gap-1 text-xs text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />{tVis('visual:carouselStudio.removeSlide')}</button>
                      )}
                    </div>

                    <div>
                      <label htmlFor="slide-role-input" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.slideRole')}</label>
                      <input
                        id="slide-role-input"
                        type="text"
                        value={currentSlide.role}
                        onChange={(e) =>
                          handleUpdateSlideField(currentSlide.id, 'role', e.target.value)
                        }
                        className="w-full px-3 py-2 text-xs font-mono text-[#38bdf8] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>

                    <div>
                      <label htmlFor="slide-headline-input" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.onSlideHeadline')}</label>
                      <input
                        id="slide-headline-input"
                        type="text"
                        value={currentSlide.headline}
                        onChange={(e) =>
                          handleUpdateSlideField(currentSlide.id, 'headline', e.target.value)
                        }
                        className="w-full px-3 py-2 text-sm font-semibold text-[#F1F5F6] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>

                    <div>
                      <label htmlFor="slide-body-input" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.slideCopyKeepTightAmp')}</label>
                      <textarea
                        id="slide-body-input"
                        rows={3}
                        value={currentSlide.bodyCopy}
                        onChange={(e) =>
                          handleUpdateSlideField(currentSlide.id, 'bodyCopy', e.target.value)
                        }
                        className="w-full px-3 py-2 text-sm text-[#E2EBEE] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>

                    <div>
                      <label htmlFor="slide-visual-input" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.photoFrameGrabDirection')}</label>
                      <textarea
                        id="slide-visual-input"
                        rows={2}
                        value={currentSlide.visualDirection}
                        onChange={(e) =>
                          handleUpdateSlideField(currentSlide.id, 'visualDirection', e.target.value)
                        }
                        className="w-full px-3 py-2 text-xs text-[#C6D4DB] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="slide-layout-input" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.layoutAmpTypographyCue')}</label>
                        <input
                          id="slide-layout-input"
                          type="text"
                          value={currentSlide.layoutCue}
                          onChange={(e) =>
                            handleUpdateSlideField(currentSlide.id, 'layoutCue', e.target.value)
                          }
                          className="w-full px-3 py-2 text-xs font-mono text-[#8CA0AB] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl focus:outline-none focus:border-[#2BB3C0]"
                        />
                      </div>
                      <div>
                        <label htmlFor="planner-slide-transition-select" className="block text-xs font-semibold text-[#A2B3BC] mb-1">{tVis('visual:carouselStudio.slideTransitionEffect')}</label>
                        <ObsidianSelect
                          id="planner-slide-transition-select"
                          size="sm"
                          ariaLabel={tVis('visual:ariaLabels.slideTransitionEffect')}
                          value={currentSlide.transition ?? 'inherit'}
                          onChange={(val) => {
                            if (val === 'inherit') {
                              handleUpdateSlideField(currentSlide.id, 'transition', undefined);
                            } else if (isValidCarouselTransition(val)) {
                              handleUpdateSlideField(
                                currentSlide.id,
                                'transition',
                                val as CarouselSlideTransition
                              );
                            }
                            setPlannerTransitionTick((n) => n + 1);
                          }}
                          options={[
                            {
                              value: 'inherit',
                              label: `Deck Default (${
                                CAROUSEL_TRANSITION_OPTIONS.find(
                                  (o) =>
                                    o.id === resolveSlideTransition(undefined, activeDeck.slideTransition)
                                )?.label ?? 'Slide'
                              })`,
                            },
                            ...CAROUSEL_TRANSITION_OPTIONS.map((opt) => ({
                              value: opt.id,
                              label: opt.label,
                            })),
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Instagram Caption Box */}
              <div className="pt-4 border-t border-[#1A2830] md:border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="carousel-caption-input" className="text-xs font-semibold text-[#A2B3BC]">{tVis('visual:carouselStudio.instagramCaptionPasteReadyEmoji')}</label>
                  <button
                    type="button"
                    onClick={() => void handleCopyCaption()}
                    className="inline-flex items-center gap-1 text-xs text-[#2BB3C0] hover:text-[#4AD1DF] cursor-pointer"
                  >
                    {copiedCaption ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#34D399]" />{tVis('visual:carouselStudio.copiedCaption')}</>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />{tVis('visual:carouselStudio.copyCaption')}</>
                    )}
                  </button>
                </div>

                <InstagramCaptionToolbar
                  value={activeDeck.caption}
                  onChange={(nextCaption) => handleUpdateDeckField('caption', nextCaption)}
                  textareaRef={carouselCaptionRef}
                  defaultHook={activeDeck.slides[0]?.headline || activeDeck.title}
                  sourceBuildLabel="Build from Slides"
                  onBuildFromSource={() => extractPointsFromCarousel(activeDeck)}
                  defaultListStyle={defaultCaptionListStyle}
                  savedCtas={savedCtas}
                  creatorHandle={resolvedCreatorHandle}
                  testIdPrefix="carousel-ig-caption"
                />

                <textarea
                  ref={carouselCaptionRef}
                  id="carousel-caption-input"
                  rows={6}
                  value={activeDeck.caption}
                  onChange={(e) => handleUpdateDeckField('caption', e.target.value)}
                  className="w-full px-3 py-2.5 text-sm text-[#E2EBEE] bg-[#090F13] md:bg-[#0B0D10]/70 border border-[#24353F] md:border-white/[0.08] rounded-md md:rounded-xl leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>
          )}
        </div>
      </div>
        </div>
      )}
    </div>
  );
};
