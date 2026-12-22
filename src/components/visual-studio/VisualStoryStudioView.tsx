import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FolderHeart,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  Pin,
  Plus,
  Redo2,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import type { ScriptBlueprint } from '../../types/script';
import { MobileFilmModeOverlay } from '../projects/MobileFilmModeOverlay';
import {
  extractFilmModeShots,
  seedVisualShotsFromScript,
} from '../../utils/reelProjectStages';
import { MobileSheet } from '../layout/MobileSheet';
import { ensureDisplayFontsLoaded } from '../../utils/fontLoader';
import { emitEcosystemEvent, subscribeEcosystemEvent } from '../../utils/ecosystemBus';
import { syncCreditsFromResponse } from '../../utils/billingEvents';
import {
  createImageNote,
  fetchImageNoteBlobUrl,
  fetchImageNotes,
} from '../../utils/imageNotesClient';
import {
  computeNextCardDropPosition,
  createStrategyBoardItem,
} from '../../utils/strategyBoardItemsClient';
import type { UserImageNoteRow } from '../../types/imageNotes';
import {
  createArtDirectorSnapshotDataUrl,
  exportSlideToBlob,
  renderSlideToCanvas,
  triggerDelayedBlobDownload,
  type LayerHitBox,
  type SnapGuidesState,
} from './canvasRenderer';
import {
  createGraphicOverlay,
  createInitialSlide,
  DEFAULT_GRADE,
  getTastePackById,
} from './tastePacks';
import {
  getExportDimensions,
  type AiArtDirectorResult,
  type ColorGradeSettings,
  type GraphicOverlayKind,
  type GraphicOverlayLayer,
  type TastePackId,
  type TextLayer,
  type TextLayerRole,
  type VisualAspectRatio,
  type VisualKitSummary,
  type VisualLayoutMode,
  type VisualProjectState,
  type VisualSlide,
  type VisualStudioSeedPayload,
} from './types';
import {
  VisualStudioInspector,
  type InspectorTab,
} from './VisualStudioInspector';
import { VisualStageCompositionBar } from './VisualStageCompositionBar';
import {
  applyVisualCompositionPreset,
  getVisualCompositionPreset,
  reorderVisualSlides,
  resolveActiveSlideIndexAfterMove,
  type VisualCompositionPresetId,
} from '../../utils/visualCarouselPolishModel';
import {
  buildProjectFromSeed,
  createDefaultProject,
  loadVisualProjectFromLocalStorage,
  saveVisualProjectToLocalStorage,
} from './visualStudioStorage';
import {
  loadVisualProjectFromCloud,
  saveVisualProjectToCloud,
} from '../../lib/cloudSqlSync';

export interface VisualStoryStudioViewProps {
  userId: string;
  profileId: string;
  activeBoardId?: string | null;
  creatorNiche?: string;
  visualKit?: VisualKitSummary | null;
  linkedScript?: ScriptBlueprint | null;
  onContinueToEdit?: () => void;
  onShotsReady?: (scriptId: string) => void;
  incomingSeed?: VisualStudioSeedPayload | null;
  onConsumeIncomingSeed?: () => void;
  incomingProject?: VisualProjectState | null;
  onConsumeIncomingProject?: () => void;
  onOpenCarouselStudio?: () => void;
}

const MAX_UNDO_HISTORY = 35;

export const VisualStoryStudioView: React.FC<VisualStoryStudioViewProps> = ({
  userId,
  profileId,
  activeBoardId = null,
  creatorNiche = '',
  visualKit = null,
  linkedScript = null,
  onContinueToEdit,
  onShotsReady,
  incomingSeed = null,
  onConsumeIncomingSeed,
  incomingProject = null,
  onConsumeIncomingProject,
  onOpenCarouselStudio,
}) => {
  const [filmModeOpen, setFilmModeOpen] = useState(false);
  const [project, setProject] = useState<VisualProjectState>(() => {
    if (incomingProject && Array.isArray(incomingProject.slides) && incomingProject.slides.length > 0) {
      return incomingProject;
    }
    if (incomingSeed) {
      return buildProjectFromSeed(incomingSeed, visualKit);
    }
    if (linkedScript) {
      const storedForScript = loadVisualProjectFromLocalStorage(
        userId,
        profileId,
        linkedScript.id
      );
      if (storedForScript) return storedForScript;
      const seeded = seedVisualShotsFromScript(linkedScript, visualKit);
      saveVisualProjectToLocalStorage(userId, profileId, seeded);
      return seeded;
    }
    return (
      loadVisualProjectFromLocalStorage(userId, profileId) ||
      createDefaultProject(visualKit)
    );
  });

  // Switch/auto-seed per-script 9:16 Shot List whenever linkedScript changes
  const lastLinkedScriptIdRef = useRef<string | null>(linkedScript?.id ?? null);
  useEffect(() => {
    const nextScriptId = linkedScript?.id ?? null;
    if (nextScriptId === lastLinkedScriptIdRef.current) {
      if (nextScriptId) onShotsReady?.(nextScriptId);
      return;
    }
    lastLinkedScriptIdRef.current = nextScriptId;
    if (!linkedScript) {
      const standalone =
        loadVisualProjectFromLocalStorage(userId, profileId) ||
        createDefaultProject(visualKit);
      setProject(standalone);
      setHistoryPast([]);
      setHistoryFuture([]);
      return;
    }
    const existing = loadVisualProjectFromLocalStorage(userId, profileId, linkedScript.id);
    if (existing) {
      setProject(existing);
    } else {
      const seeded = seedVisualShotsFromScript(linkedScript, visualKit);
      saveVisualProjectToLocalStorage(userId, profileId, seeded);
      setProject(seeded);
    }
    setHistoryPast([]);
    setHistoryFuture([]);
    onShotsReady?.(linkedScript.id);
  }, [linkedScript, userId, profileId, visualKit, onShotsReady]);

  const [historyPast, setHistoryPast] = useState<VisualProjectState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<VisualProjectState[]>([]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('taste');
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<VisualCompositionPresetId | null>(null);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [snapGuides, setSnapGuides] = useState<SnapGuidesState | null>(null);

  // Loaded HTMLImageElements keyed by src URL for zero-flicker 60fps canvas rendering
  const [imageCache, setImageCache] = useState<Record<string, HTMLImageElement>>({});
  const ownedBlobUrlsRef = useRef<Set<string>>(new Set());
  const preAgentProjectRef = useRef<VisualProjectState | null>(null);
  const projectRef = useRef<VisualProjectState>(project);
  projectRef.current = project;

  // Export & Save status
  const [isExporting, setIsExporting] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isPinningBoard, setIsPinningBoard] = useState(false);
  const [statusToast, setStatusToast] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  // Image Notes Picker modal
  const [notesPickerSlot, setNotesPickerSlot] = useState<number | null>(null);
  const [imageNotesList, setImageNotesList] = useState<UserImageNoteRow[]>([]);
  const [imageNotesThumbs, setImageNotesThumbs] = useState<Record<string, string>>({});
  const [isLoadingNotes, setIsLoadingNotes] = useState(false);

  // Optional 1-Tap AI Art Director (EXPLICIT click only — never auto-runs)
  const [isRunningAiDirector, setIsRunningAiDirector] = useState(false);
  const [aiDirection, setAiDirection] = useState<AiArtDirectorResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [mobileActionsSheetOpen, setMobileActionsSheetOpen] = useState(false);

  // Defer specialty display fonts (Bebas Neue, Caveat, Oswald, Playfair Display) until Visual Studio mounts
  useEffect(() => {
    ensureDisplayFontsLoaded();
  }, []);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitBoxesRef = useRef<LayerHitBox[]>([]);
  const draggingRef = useRef<{
    layerId: string;
    kind: 'text' | 'graphic';
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
    snapshotBeforeDrag: VisualProjectState;
  } | null>(null);

  const activeSlide: VisualSlide = useMemo(() => {
    const idx = Math.max(0, Math.min(project.slides.length - 1, project.activeSlideIndex));
    return project.slides[idx] || project.slides[0];
  }, [project.slides, project.activeSlideIndex]);

  const showToast = useCallback((kind: 'ok' | 'error', text: string) => {
    setStatusToast({ kind, text });
    window.setTimeout(() => {
      setStatusToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  // Consume incoming seed from Studio IG Story / Carousel / Image Notes
  const lastConsumedSeedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!incomingSeed || incomingSeed.id === lastConsumedSeedIdRef.current) return;
    lastConsumedSeedIdRef.current = incomingSeed.id;
    const seeded = buildProjectFromSeed(incomingSeed, visualKit);
    setProject(seeded);
    setHistoryPast([]);
    setHistoryFuture([]);
    setAiDirection(null);
    setActiveLayerId(seeded.slides[0]?.texts[1]?.id || null);
    onConsumeIncomingSeed?.();
  }, [incomingSeed, visualKit, onConsumeIncomingSeed]);

  // Consume incoming Brain V2 agent project passed via App.tsx
  const lastConsumedAgentProjIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !incomingProject ||
      !Array.isArray(incomingProject.slides) ||
      incomingProject.slides.length === 0 ||
      incomingProject.projectId === lastConsumedAgentProjIdRef.current
    ) {
      return;
    }
    lastConsumedAgentProjIdRef.current = incomingProject.projectId;
    if (!projectRef.current.projectId.startsWith('vp-agent-')) {
      preAgentProjectRef.current = projectRef.current;
    }
    setProject(incomingProject);
    setHistoryPast([]);
    setHistoryFuture([]);
    setAiDirection(null);
    setActiveLayerId(incomingProject.slides[0]?.texts[1]?.id || null);
    saveVisualProjectToLocalStorage(userId, profileId, incomingProject);
    showToast('ok', `Loaded visual deck: ${incomingProject.title}`);
    onConsumeIncomingProject?.();
  }, [incomingProject, userId, profileId, onConsumeIncomingProject, showToast]);

  // Live EcosystemBus listener for Brain V2 Visual Story creation & server Undo
  useEffect(() => {
    return subscribeEcosystemEvent('visual_studio:updated', (payload) => {
      if (payload.visualProject && Array.isArray((payload.visualProject as any).slides)) {
        const nextProj = payload.visualProject as unknown as VisualProjectState;
        if (!projectRef.current.projectId.startsWith('vp-agent-')) {
          preAgentProjectRef.current = projectRef.current;
        }
        setProject(nextProj);
        setHistoryPast([]);
        setHistoryFuture([]);
        setAiDirection(null);
        setActiveLayerId(nextProj.slides[0]?.texts[1]?.id || null);
        saveVisualProjectToLocalStorage(userId, profileId, nextProj);
        showToast('ok', `Updated by Brain: ${nextProj.title}`);
        return;
      }
      // Undo signal (no visualProject payload) -> revert agent deck cleanly
      if (projectRef.current.projectId.startsWith('vp-agent-')) {
        const restored = preAgentProjectRef.current || createDefaultProject(visualKit);
        preAgentProjectRef.current = null;
        setProject(restored);
        setHistoryPast([]);
        setHistoryFuture([]);
        saveVisualProjectToLocalStorage(userId, profileId, restored);
        showToast('ok', 'Reverted Brain changes in Visual Studio.');
      }
    });
  }, [userId, profileId, visualKit, showToast]);

  // Rehydrate saved Image Notes into CORS-safe same-origin blob URLs
  useEffect(() => {
    let cancelled = false;
    const missingNoteIds = new Set<string>();
    for (const slide of project.slides) {
      for (const slot of slide.photos) {
        if (slot.imageNoteId && !slot.src) {
          missingNoteIds.add(slot.imageNoteId);
        }
      }
    }
    if (missingNoteIds.size === 0) return;

    void (async () => {
      const resolvedMap: Record<string, string> = {};
      for (const noteId of missingNoteIds) {
        try {
          const blobUrl = await fetchImageNoteBlobUrl(noteId);
          if (cancelled) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          ownedBlobUrlsRef.current.add(blobUrl);
          resolvedMap[noteId] = blobUrl;
        } catch {
          // ignore if deleted
        }
      }
      if (!cancelled && Object.keys(resolvedMap).length > 0) {
        setProject((prev) => ({
          ...prev,
          slides: prev.slides.map((slide) => ({
            ...slide,
            photos: slide.photos.map((slot) =>
              slot.imageNoteId && !slot.src && resolvedMap[slot.imageNoteId]
                ? { ...slot, src: resolvedMap[slot.imageNoteId] }
                : slot
            ),
          })),
        }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [project.slides]);

  // Preload active slide image URLs into HTMLImageElements
  useEffect(() => {
    const urls = activeSlide.photos
      .map((p) => p.src)
      .filter((u): u is string => Boolean(u && !imageCache[u]));
    if (urls.length === 0) return;

    let cancelled = false;
    for (const url of urls) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!cancelled) {
          setImageCache((prev) => ({ ...prev, [url]: img }));
        }
      };
      img.src = url;
    }
    return () => {
      cancelled = true;
    };
  }, [activeSlide.photos, imageCache]);

  // Revoke owned blob URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of ownedBlobUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      ownedBlobUrlsRef.current.clear();
    };
  }, []);

  // Hydrate Stage-3 Shot List from cloud (`studio_records/visualProjects`) when newer or missing locally
  const isCloudSyncEligibleUser = Boolean(
    userId && userId !== 'local-user' && userId !== 'guest' && userId !== 'local'
  );
  const cloudProjectKey = linkedScript?.id
    ? `script-${linkedScript.id}`
    : `standalone-${profileId || 'default'}`;
  const lastCloudHydratedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isCloudSyncEligibleUser) return;
    if (lastCloudHydratedKeyRef.current === cloudProjectKey) return;
    lastCloudHydratedKeyRef.current = cloudProjectKey;
    let cancelled = false;
    void loadVisualProjectFromCloud(cloudProjectKey).then((cloudProj) => {
      if (cancelled || !cloudProj) return;
      const localProj = loadVisualProjectFromLocalStorage(
        userId,
        profileId,
        linkedScript?.id ?? null
      );
      const cloudTs = Date.parse(cloudProj.updatedAt || '');
      const localTs = Date.parse(localProj?.updatedAt || '');
      const shouldAdoptCloud =
        !localProj ||
        (Number.isFinite(cloudTs) && (!Number.isFinite(localTs) || cloudTs > localTs));
      if (shouldAdoptCloud) {
        const merged: VisualProjectState = {
          ...cloudProj,
          ...(linkedScript?.id ? { linkedScriptId: linkedScript.id } : {}),
        };
        setProject(merged);
        saveVisualProjectToLocalStorage(userId, profileId, merged);
        if (linkedScript?.id) onShotsReady?.(linkedScript.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCloudSyncEligibleUser, cloudProjectKey, userId, profileId, linkedScript?.id, onShotsReady]);

  // Debounced autosave to scoped localStorage + cloud `studio_records/visualProjects`
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveVisualProjectToLocalStorage(userId, profileId, project);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [userId, profileId, project]);

  useEffect(() => {
    if (!isCloudSyncEligibleUser) return;
    const timer = window.setTimeout(() => {
      void saveVisualProjectToCloud(cloudProjectKey, project).catch(() => {
        // offline or unauthenticated fallback — localStorage remains authoritative
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isCloudSyncEligibleUser, cloudProjectKey, project]);

  const commitProject = useCallback(
    (updater: (prev: VisualProjectState) => VisualProjectState, recordHistory = true) => {
      setProject((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setHistoryPast((past) => [...past.slice(-(MAX_UNDO_HISTORY - 1)), prev]);
          setHistoryFuture([]);
        }
        return next;
      });
    },
    []
  );

  const updateActiveSlide = useCallback(
    (updater: (slide: VisualSlide) => VisualSlide, recordHistory = true) => {
      commitProject((prev) => {
        const idx = Math.max(0, Math.min(prev.slides.length - 1, prev.activeSlideIndex));
        const slides = prev.slides.map((s, i) => (i === idx ? updater(s) : s));
        return { ...prev, slides, updatedAt: new Date().toISOString() };
      }, recordHistory);
    },
    [commitProject]
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((future) => [project, ...future.slice(0, MAX_UNDO_HISTORY - 1)]);
      setProject(previous);
      return past.slice(0, -1);
    });
  }, [project]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setHistoryPast((past) => [...past.slice(-(MAX_UNDO_HISTORY - 1)), project]);
      setProject(next);
      return future.slice(1);
    });
  }, [project]);

  // Keyboard shortcuts: Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z redo, Cmd/Ctrl+V paste photo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditingText) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const blobUrl = URL.createObjectURL(file);
            ownedBlobUrlsRef.current.add(blobUrl);
            updateActiveSlide((slide) => ({
              ...slide,
              photos: slide.photos.map((p, idx) =>
                idx === 0
                  ? { ...p, src: blobUrl, imageNoteId: null, label: file.name || 'Pasted Image', offsetX: 0, offsetY: 0, zoom: 1 }
                  : p
              ),
            }));
            showToast('ok', 'Pasted photo onto canvas.');
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [handleUndo, handleRedo, updateActiveSlide, showToast]);

  const activeLoadedImages = useMemo(() => {
    const map: Record<number, CanvasImageSource | null> = {};
    for (const slot of activeSlide.photos) {
      map[slot.slotIndex] = slot.src ? imageCache[slot.src] || null : null;
    }
    return map;
  }, [activeSlide.photos, imageCache]);

  // Live DPR-aware canvas preview render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const previewW = 540;
    const previewH = project.aspectRatio === '4:5' ? 675 : 960;
    const targetW = Math.round(previewW * dpr);
    const targetH = Math.round(previewH * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const boxes = renderSlideToCanvas(ctx, activeSlide, {
      width: targetW,
      height: targetH,
      aspectRatio: project.aspectRatio,
      loadedImages: activeLoadedImages,
      showSafeZones,
      activeLayerId,
      snapGuides,
      compareOriginal,
    });
    hitBoxesRef.current = boxes;
  }, [
    activeSlide,
    project.aspectRatio,
    activeLoadedImages,
    showSafeZones,
    activeLayerId,
    snapGuides,
    compareOriginal,
  ]);

  // Re-render once Google Fonts finish loading
  useEffect(() => {
    let mounted = true;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!mounted) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        hitBoxesRef.current = renderSlideToCanvas(ctx, activeSlide, {
          width: canvas.width,
          height: canvas.height,
          aspectRatio: project.aspectRatio,
          loadedImages: activeLoadedImages,
          showSafeZones,
          activeLayerId,
          snapGuides,
          compareOriginal,
        });
      });
    }
    return () => {
      mounted = false;
    };
  }, [
    activeSlide,
    project.aspectRatio,
    activeLoadedImages,
    showSafeZones,
    activeLayerId,
    snapGuides,
    compareOriginal,
  ]);

  // Pointer drag-to-reposition with magnetic center X/Y snap guides
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    // Topmost layer wins hit test
    const boxes = [...hitBoxesRef.current].reverse();
    const hit = boxes.find(
      (b) =>
        nx >= b.x - 0.02 &&
        nx <= b.x + b.width + 0.02 &&
        ny >= b.y - 0.02 &&
        ny <= b.y + b.height + 0.02
    );

    if (!hit) {
      setActiveLayerId(null);
      return;
    }

    setActiveLayerId(hit.id);
    setInspectorTab(hit.kind === 'text' ? 'type' : 'graphics');

    const layer =
      hit.kind === 'text'
        ? activeSlide.texts.find((t) => t.id === hit.id)
        : activeSlide.graphics.find((g) => g.id === hit.id);
    if (!layer) return;

    canvas.setPointerCapture(e.pointerId);
    draggingRef.current = {
      layerId: hit.id,
      kind: hit.kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: layer.x,
      originY: layer.y,
      moved: false,
      snapshotBeforeDrag: project,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    const dx = (e.clientX - drag.startClientX) / rect.width;
    const dy = (e.clientY - drag.startClientY) / rect.height;
    if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) {
      drag.moved = true;
    }

    let nextX = Math.max(0.06, Math.min(0.94, drag.originX + dx));
    let nextY = Math.max(0.06, Math.min(0.94, drag.originY + dy));

    const snapX = Math.abs(nextX - 0.5) < 0.018;
    const snapY = Math.abs(nextY - 0.5) < 0.018;
    if (snapX) nextX = 0.5;
    if (snapY) nextY = 0.5;

    setSnapGuides(snapX || snapY ? { verticalCenter: snapX, horizontalCenter: snapY } : null);

    updateActiveSlide((slide) => {
      if (drag.kind === 'text') {
        return {
          ...slide,
          texts: slide.texts.map((t) =>
            t.id === drag.layerId ? { ...t, x: nextX, y: nextY } : t
          ),
        };
      }
      return {
        ...slide,
        graphics: slide.graphics.map((g) =>
          g.id === drag.layerId ? { ...g, x: nextX, y: nextY } : g
        ),
      };
    }, false);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    if (drag?.moved) {
      setHistoryPast((past) => [
        ...past.slice(-(MAX_UNDO_HISTORY - 1)),
        drag.snapshotBeforeDrag,
      ]);
      setHistoryFuture([]);
    }
    draggingRef.current = null;
    setSnapGuides(null);
  };

  // Drag & drop photo directly onto canvas
  const handleDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    handleUploadPhotoSlot(0, file);
  };

  const handleUploadPhotoSlot = (slotIndex: number, file: File) => {
    const blobUrl = URL.createObjectURL(file);
    ownedBlobUrlsRef.current.add(blobUrl);
    updateActiveSlide((slide) => ({
      ...slide,
      photos: slide.photos.map((p, idx) =>
        idx === slotIndex
          ? {
              ...p,
              src: blobUrl,
              imageNoteId: null,
              label: file.name.slice(0, 32),
              offsetX: 0,
              offsetY: 0,
              zoom: 1,
            }
          : p
      ),
    }));
    showToast('ok', `Loaded "${file.name}" into Frame ${slotIndex + 1}.`);
  };

  const handleApplyTastePack = (packId: TastePackId) => {
    setActivePresetId(null);
    const pack = getTastePackById(packId, visualKit);
    updateActiveSlide((slide) => ({
      ...slide,
      tastePackId: pack.id,
      backgroundColor: pack.backgroundColor,
      grade: { ...pack.grade },
      graphics: pack.defaultGraphicKinds.map((kind) =>
        createGraphicOverlay(kind, pack.accentColor)
      ),
      texts: slide.texts.map((t) => {
        if (t.role === 'headline') {
          return {
            ...t,
            fontId: pack.headlineFont,
            uppercase: pack.headlineUppercase,
            color: pack.textColor,
          };
        }
        if (t.role === 'subhead') {
          return { ...t, fontId: pack.subheadFont };
        }
        if (t.role === 'tag') {
          return { ...t, fontId: pack.tagFont, color: pack.accentColor };
        }
        if (t.role === 'cta-pill') {
          return { ...t, pillColor: pack.accentColor };
        }
        return t;
      }),
    }));
  };

  const handleApplyCompositionPreset = (presetId: VisualCompositionPresetId) => {
    const preset = getVisualCompositionPreset(presetId);
    updateActiveSlide((slide) => applyVisualCompositionPreset(slide, presetId, visualKit));
    setActivePresetId(presetId);
    showToast('ok', `Applied "${preset?.label ?? 'Framing'}" preset.`);
  };

  const handleAddGraphic = (kind: GraphicOverlayKind) => {
    const pack = getTastePackById(activeSlide.tastePackId, visualKit);
    const layer = createGraphicOverlay(kind, pack.accentColor);
    updateActiveSlide((slide) => ({
      ...slide,
      graphics: [...slide.graphics, layer],
    }));
    setActiveLayerId(layer.id);
  };

  const handleAddText = (role: TextLayerRole) => {
    const pack = getTastePackById(activeSlide.tastePackId, visualKit);
    const id = `txt-${role}-${Date.now().toString(36)}`;
    const base: TextLayer =
      role === 'headline'
        ? {
            id,
            role,
            text: 'NEW HEADLINE',
            visible: true,
            x: 0.5,
            y: 0.5,
            maxWidthRatio: 0.84,
            fontId: pack.headlineFont,
            fontSize: 80,
            fontWeight: 700,
            uppercase: pack.headlineUppercase,
            align: 'center',
            letterSpacing: 1,
            lineHeight: 1.08,
            color: pack.textColor,
            shadow: true,
            outline: false,
            pillBackground: false,
            pillColor: pack.accentColor,
            opacity: 1,
          }
        : role === 'subhead'
          ? {
              id,
              role,
              text: 'Add supporting line here',
              visible: true,
              x: 0.5,
              y: 0.62,
              maxWidthRatio: 0.78,
              fontId: pack.subheadFont,
              fontSize: 34,
              fontWeight: 500,
              uppercase: false,
              align: 'center',
              letterSpacing: 0,
              lineHeight: 1.35,
              color: '#DCE4EC',
              shadow: true,
              outline: false,
              pillBackground: false,
              pillColor: 'rgba(11, 14, 17, 0.72)',
              opacity: 0.94,
            }
          : role === 'tag'
            ? {
                id,
                role,
                text: 'STUDIO NOTE',
                visible: true,
                x: 0.5,
                y: 0.2,
                maxWidthRatio: 0.75,
                fontId: 'jetbrains-mono',
                fontSize: 26,
                fontWeight: 600,
                uppercase: true,
                align: 'center',
                letterSpacing: 4,
                lineHeight: 1.2,
                color: pack.accentColor,
                shadow: true,
                outline: false,
                pillBackground: false,
                pillColor: 'rgba(11, 14, 17, 0.72)',
                opacity: 0.96,
              }
            : {
                id,
                role: 'cta-pill',
                text: 'SAVE THIS FRAME',
                visible: true,
                x: 0.5,
                y: 0.85,
                maxWidthRatio: 0.72,
                fontId: 'inter',
                fontSize: 28,
                fontWeight: 700,
                uppercase: true,
                align: 'center',
                letterSpacing: 2,
                lineHeight: 1.2,
                color: '#0B0E11',
                shadow: false,
                outline: false,
                pillBackground: true,
                pillColor: pack.accentColor,
                opacity: 1,
              };

    updateActiveSlide((slide) => ({
      ...slide,
      texts: [...slide.texts, base],
    }));
    setActiveLayerId(id);
  };

  // Image Notes Picker loader (strictly same-origin blob URLs)
  const openImageNotesPicker = async (slotIndex: number) => {
    setNotesPickerSlot(slotIndex);
    setIsLoadingNotes(true);
    try {
      const notes = await fetchImageNotes({ profileId });
      setImageNotesList(notes);
      for (const note of notes.slice(0, 18)) {
        if (!imageNotesThumbs[note.id]) {
          fetchImageNoteBlobUrl(note.id)
            .then((url) => {
              ownedBlobUrlsRef.current.add(url);
              setImageNotesThumbs((prev) => ({ ...prev, [note.id]: url }));
            })
            .catch(() => {});
        }
      }
    } catch {
      setImageNotesList([]);
    } finally {
      setIsLoadingNotes(false);
    }
  };

  const handleSelectNoteIntoSlot = async (note: UserImageNoteRow) => {
    if (notesPickerSlot === null) return;
    const slotIdx = notesPickerSlot;
    setNotesPickerSlot(null);
    try {
      const blobUrl = imageNotesThumbs[note.id] || (await fetchImageNoteBlobUrl(note.id));
      ownedBlobUrlsRef.current.add(blobUrl);
      updateActiveSlide((slide) => ({
        ...slide,
        photos: slide.photos.map((p, idx) =>
          idx === slotIdx
            ? {
                ...p,
                src: blobUrl,
                imageNoteId: note.id,
                label: (note.note_text || 'Image Note').slice(0, 28),
                offsetX: 0,
                offsetY: 0,
                zoom: 1,
              }
            : p
        ),
      }));
      showToast('ok', `Loaded Image Note into Frame ${slotIdx + 1}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load image note.');
    }
  };

  // Export PNG / JPEG
  const handleDownload = async (format: 'png' | 'jpeg') => {
    setIsExporting(true);
    try {
      const { blob, width, height } = await exportSlideToBlob({
        slide: activeSlide,
        aspectRatio: project.aspectRatio,
        loadedImages: activeLoadedImages,
        format,
        quality: 0.94,
      });
      const ext = format === 'jpeg' ? 'jpg' : 'png';
      const slug = (activeSlide.title || 'visual-frame')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40);
      triggerDelayedBlobDownload(
        blob,
        `youtumax-${slug || 'story'}-${width}x${height}.${ext}`
      );
      showToast('ok', `Exported ${width}×${height} ${ext.toUpperCase()}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  // Save rendered PNG to Image Notes (R2 + user_image_notes)
  const handleSaveToImageNotes = async () => {
    setIsSavingNote(true);
    try {
      const { blob, width, height } = await exportSlideToBlob({
        slide: activeSlide,
        aspectRatio: project.aspectRatio,
        loadedImages: activeLoadedImages,
        format: 'png',
      });
      const headline =
        activeSlide.texts.find((t) => t.role === 'headline')?.text || activeSlide.title;
      const filename = `visual-studio-${project.aspectRatio.replace(':', 'x')}-${Date.now()}.png`;
      await createImageNote({
        file: blob,
        filename,
        profileId,
        noteText: `Visual Studio (${project.aspectRatio} · ${width}×${height}): ${headline}`.slice(
          0,
          480
        ),
        targetType: 'standalone',
        tags: ['visual-studio', project.aspectRatio, activeSlide.tastePackId],
      });
      emitEcosystemEvent('image_notes:updated', { profileId });
      showToast('ok', 'Saved rendered design to Image Notes.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save to Image Notes.');
    } finally {
      setIsSavingNote(false);
    }
  };

  // Pin rendered visual to Strategy Board (uploads to Image Notes for durable R2 asset + creates board card)
  const handlePinToStrategyBoard = async () => {
    setIsPinningBoard(true);
    try {
      const { blob, width, height } = await exportSlideToBlob({
        slide: activeSlide,
        aspectRatio: project.aspectRatio,
        loadedImages: activeLoadedImages,
        format: 'jpeg',
        quality: 0.92,
      });
      const headline =
        activeSlide.texts.find((t) => t.role === 'headline')?.text || activeSlide.title;
      const savedNote = await createImageNote({
        file: blob,
        filename: `board-visual-${Date.now()}.jpg`,
        profileId,
        noteText: `Strategy Board Visual (${project.aspectRatio}): ${headline}`.slice(0, 480),
        targetType: 'standalone',
        tags: ['visual-studio', 'strategy-board'],
      });
      emitEcosystemEvent('image_notes:updated', { profileId });

      const pos = computeNextCardDropPosition([]);
      await createStrategyBoardItem(userId, {
        board_id: activeBoardId || 'default',
        item_type: 'note',
        title: headline.slice(0, 120) || 'Visual Studio Frame',
        body: `${project.aspectRatio} (${width}×${height}) · ${activeSlide.tastePackId}`,
        payload: {
          imageNoteId: savedNote.id,
          thumb_url: `/api/image-notes/${encodeURIComponent(savedNote.id)}/image`,
          aspectRatio: project.aspectRatio,
          tastePackId: activeSlide.tastePackId,
          width,
          height,
        },
        pos_x: pos.pos_x,
        pos_y: pos.pos_y,
      });
      emitEcosystemEvent('board:updated', { profileId });
      showToast('ok', 'Pinned visual card to Strategy Board.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not pin to Strategy Board.');
    } finally {
      setIsPinningBoard(false);
    }
  };

  // Explicit 1-Tap AI Art Director (NEVER auto-fires on upload or slider drags)
  const handleRunAiArtDirector = async () => {
    setIsRunningAiDirector(true);
    setAiError(null);
    try {
      const imageDataUrl = createArtDirectorSnapshotDataUrl({
        slide: activeSlide,
        aspectRatio: project.aspectRatio,
        loadedImages: activeLoadedImages,
        maxDimension: 768,
      });
      const headline =
        activeSlide.texts.find((t) => t.role === 'headline')?.text || '';
      const res = await fetch('/api/visual-studio/art-direct', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl,
          aspectRatio: project.aspectRatio,
          headline,
          creatorNiche,
        }),
      });
      await syncCreditsFromResponse(res);
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        direction?: AiArtDirectorResult;
        error?: string;
      };
      if (!res.ok || !data.direction) {
        throw new Error(data.error || 'AI Art Director could not analyze this frame.');
      }
      setAiDirection(data.direction);
      showToast('ok', 'AI Art Director suggestions ready.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI Art Director failed.');
    } finally {
      setIsRunningAiDirector(false);
    }
  };

  const applyAiDirectionVisuals = (dir: AiArtDirectorResult) => {
    const pack = getTastePackById(dir.recommendedPack, visualKit);
    const headlineY =
      dir.safeTextZone === 'top' ? 0.28 : dir.safeTextZone === 'middle' ? 0.5 : 0.67;
    const subheadY = Math.min(0.84, headlineY + 0.12);
    updateActiveSlide((slide) => ({
      ...slide,
      tastePackId: pack.id,
      backgroundColor: pack.backgroundColor,
      grade: {
        ...pack.grade,
        readabilityScrim: dir.recommendedScrim,
      },
      texts: slide.texts.map((t) => {
        if (t.role === 'headline') {
          return {
            ...t,
            y: headlineY,
            fontId: pack.headlineFont,
            uppercase: pack.headlineUppercase,
            color: pack.textColor,
          };
        }
        if (t.role === 'subhead') {
          return { ...t, y: subheadY, fontId: pack.subheadFont };
        }
        return t;
      }),
    }));
    showToast('ok', `Applied ${pack.name} + ${dir.safeTextZone} safe framing.`);
  };

  const applyHookToHeadline = (hookText: string) => {
    updateActiveSlide((slide) => {
      const hasHeadline = slide.texts.some((t) => t.role === 'headline');
      if (hasHeadline) {
        return {
          ...slide,
          texts: slide.texts.map((t) =>
            t.role === 'headline' ? { ...t, text: hookText, visible: true } : t
          ),
        };
      }
      return slide;
    });
  };

  const applyCtaSuggestion = (ctaText: string) => {
    const pack = getTastePackById(activeSlide.tastePackId, visualKit);
    updateActiveSlide((slide) => {
      const existing = slide.texts.find((t) => t.role === 'cta-pill');
      if (existing) {
        return {
          ...slide,
          texts: slide.texts.map((t) =>
            t.id === existing.id ? { ...t, text: ctaText, visible: true } : t
          ),
        };
      }
      return {
        ...slide,
        texts: [
          ...slide.texts,
          {
            id: `txt-cta-${Date.now().toString(36)}`,
            role: 'cta-pill',
            text: ctaText,
            visible: true,
            x: 0.5,
            y: 0.86,
            maxWidthRatio: 0.72,
            fontId: 'inter',
            fontSize: 28,
            fontWeight: 700,
            uppercase: true,
            align: 'center',
            letterSpacing: 2,
            lineHeight: 1.2,
            color: '#0B0E11',
            shadow: false,
            outline: false,
            pillBackground: true,
            pillColor: pack.accentColor,
            opacity: 1,
          },
        ],
      };
    });
  };

  // Multi-slide deck operations
  const handleAddSlide = () => {
    setActivePresetId(null);
    commitProject((prev) => {
      const nextIdx = prev.slides.length;
      const newSlide = createInitialSlide(nextIdx, activeSlide.tastePackId, visualKit);
      return {
        ...prev,
        slides: [...prev.slides, newSlide],
        activeSlideIndex: nextIdx,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleDuplicateSlide = () => {
    setActivePresetId(null);
    commitProject((prev) => {
      const clone: VisualSlide = {
        ...JSON.parse(JSON.stringify(activeSlide)),
        id: `slide-${Date.now().toString(36)}`,
        title: `${activeSlide.title} Copy`,
      };
      const nextSlides = [...prev.slides];
      nextSlides.splice(prev.activeSlideIndex + 1, 0, clone);
      return {
        ...prev,
        slides: nextSlides,
        activeSlideIndex: prev.activeSlideIndex + 1,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleDeleteSlide = (idx: number) => {
    if (project.slides.length <= 1) return;
    setActivePresetId(null);
    commitProject((prev) => {
      const nextSlides = prev.slides.filter((_, i) => i !== idx);
      return {
        ...prev,
        slides: nextSlides,
        activeSlideIndex: Math.min(prev.activeSlideIndex, nextSlides.length - 1),
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleMoveActiveSlide = (delta: -1 | 1) => {
    if (project.slides.length <= 1) return;
    commitProject((prev) => {
      const targetIdx = prev.activeSlideIndex + delta;
      if (targetIdx < 0 || targetIdx >= prev.slides.length) return prev;
      const nextSlides = reorderVisualSlides(prev.slides, prev.activeSlideIndex, targetIdx);
      const nextActive = resolveActiveSlideIndexAfterMove(
        prev.activeSlideIndex,
        prev.activeSlideIndex,
        targetIdx
      );
      return {
        ...prev,
        slides: nextSlides,
        activeSlideIndex: nextActive,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const exportDims = getExportDimensions(project.aspectRatio);
  const hasAnyPhoto = activeSlide.photos.some((p) => Boolean(p.src));
  const filmModeShots = useMemo(
    () => extractFilmModeShots(project, linkedScript),
    [project, linkedScript]
  );

  return (
    <div
      data-testid="visual-story-studio-view"
      className={`w-full max-w-[1440px] mx-auto px-3 sm:px-5 ${
        linkedScript ? 'pt-3 sm:pt-4' : 'pt-3 sm:pt-4 md:pt-6'
      } pb-24 md:pb-10 space-y-3.5 overflow-x-clip`}
    >
      {/* Top Studio Control Header */}
      <header className="bg-[#111215] border border-white/[0.09] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 pr-1">
            {onOpenCarouselStudio && (
              <button
                type="button"
                data-testid="vs-open-carousels-btn"
                onClick={onOpenCarouselStudio}
                className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] text-[11px] font-medium text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
                title="Back to Carousel Studio"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Carousels</span>
              </button>
            )}
            <div className="flex flex-col">
              <h1 className="text-sm font-semibold tracking-tight text-[#f7f8f8] whitespace-nowrap leading-tight">
                Shot List
              </h1>
              <span className="hidden sm:inline text-[10.5px] text-[#8a8f98] leading-tight whitespace-nowrap">
                9:16 visual beats &amp; filming cues
              </span>
            </div>
          </div>

          {/* 9:16 vs 4:5 Aspect Ratio Toggle */}
          <div
            role="group"
            aria-label="Canvas aspect ratio"
            className="inline-flex items-center rounded-lg bg-[#08090a] border border-white/[0.09] p-0.5"
          >
            {(['9:16', '4:5'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                data-testid={`vs-aspect-${ratio.replace(':', '-')}`}
                onClick={() =>
                  commitProject((prev) => ({ ...prev, aspectRatio: ratio }))
                }
                className={`min-h-[44px] md:min-h-0 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  project.aspectRatio === ratio
                    ? 'bg-[#191a1f] text-[#f7f8f8] border border-white/[0.16]'
                    : 'text-[#8a8f98] hover:text-[#d0d6e0] border border-transparent'
                }`}
              >
                {ratio === '9:16' ? '9:16 Story' : '4:5 Post'}
              </button>
            ))}
          </div>

          {/* Undo / Redo / Compare / Safe Zones / Reset */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Undo"
              title="Undo (Cmd/Ctrl+Z)"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-1.5 rounded-lg bg-[#191a1f] border border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8] disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo (Cmd/Ctrl+Shift+Z)"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-1.5 rounded-lg bg-[#191a1f] border border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8] disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Hold Original"
              title="Hold to compare raw original photo"
              data-testid="vs-compare-original-btn"
              onPointerDown={() => setCompareOriginal(true)}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              onPointerCancel={() => setCompareOriginal(false)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-2.5 md:px-2 py-1.5 rounded-lg border text-xs md:text-[11px] font-medium cursor-pointer select-none whitespace-nowrap ${
                compareOriginal
                  ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                  : 'bg-[#191a1f] border-white/[0.09] text-[#d0d6e0] hover:text-[#f7f8f8]'
              }`}
            >
              <Eye className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden sm:inline">Hold Original</span>
              <span className="sm:hidden">Original</span>
            </button>
            <button
              type="button"
              aria-label="Toggle Safe Zones"
              data-testid="vs-safe-zones-toggle"
              onClick={() => setShowSafeZones((v) => !v)}
              className={`hidden md:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                showSafeZones
                  ? 'bg-red-500/15 border-red-400/50 text-red-200'
                  : 'bg-[#0C1016] border-white/[0.08] text-[#B8C7D6] hover:text-white'
              }`}
              title="Toggle Instagram Safe-Zone guide (never included in export)"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Safe Zones</span>
            </button>
            <button
              type="button"
              aria-label="Reset active slide"
              title="Reset active slide"
              onClick={() => {
                const fresh = createInitialSlide(
                  project.activeSlideIndex,
                  activeSlide.tastePackId,
                  visualKit
                );
                updateActiveSlide(() => fresh);
                setActivePresetId(null);
                setAiDirection(null);
              }}
              className="hidden md:inline-flex items-center justify-center p-1.5 rounded-lg bg-[#0C1016] border border-white/[0.08] text-[#9EB0C0] hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right Actions: Film Mode + Quiet Secondary Tools + Export CTA */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Start Film Mode"
            data-testid="start-film-mode-btn"
            onClick={() => setFilmModeOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 rounded-lg bg-[#191a1f] hover:border-white/[0.2] border border-[#22c55e]/40 text-xs font-semibold text-[#f7f8f8] cursor-pointer whitespace-nowrap"
          >
            <Video className="w-4 h-4 md:w-3.5 md:h-3.5 text-[#22c55e]" aria-hidden="true" />
            <span>Film Mode</span>
          </button>

          <button
            type="button"
            aria-label="AI Art Director"
            data-testid="vs-ai-art-director-btn"
            disabled={isRunningAiDirector}
            onClick={() => void handleRunAiArtDirector()}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D131B] hover:bg-[#16202C] border border-[#2BB3C0]/40 text-xs font-semibold text-[#D6F5F8] cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isRunningAiDirector ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#2BB3C0]" />
            )}
            <span>AI Art Director</span>
            <span className="font-mono text-[10px] text-[#7DD3FC]/80 tabular-nums">1 cr</span>
          </button>

          <button
            type="button"
            aria-label="Save to Notes"
            data-testid="vs-save-image-notes-btn"
            disabled={isSavingNote}
            onClick={() => void handleSaveToImageNotes()}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D131B] hover:bg-[#16202C] border border-white/[0.09] text-xs font-medium text-[#CBD5E1] cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isSavingNote ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
            ) : (
              <BookmarkPlus className="w-3.5 h-3.5 text-[#94A3B8]" />
            )}
            <span>Save to Notes</span>
          </button>

          <button
            type="button"
            aria-label="Pin to Board"
            data-testid="vs-pin-strategy-board-btn"
            disabled={isPinningBoard}
            onClick={() => void handlePinToStrategyBoard()}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D131B] hover:bg-[#16202C] border border-white/[0.09] text-xs font-medium text-[#CBD5E1] cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isPinningBoard ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E89D3C]" />
            ) : (
              <Pin className="w-3.5 h-3.5 text-[#94A3B8]" />
            )}
            <span>Pin to Board</span>
          </button>

          <button
            type="button"
            aria-label="Export PNG"
            data-testid="vs-export-png-btn"
            disabled={isExporting}
            onClick={() => void handleDownload('png')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 md:w-3.5 md:h-3.5 animate-spin" />
            ) : (
              <Download className="w-4 h-4 md:w-3.5 md:h-3.5" />
            )}
            <span className="md:hidden">Export</span>
            <span className="hidden md:inline">Export PNG</span>
          </button>

          <button
            type="button"
            aria-label="Export JPG"
            data-testid="vs-export-jpg-btn"
            disabled={isExporting}
            onClick={() => void handleDownload('jpeg')}
            className="hidden md:inline-flex items-center justify-center px-2 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] text-[11px] font-mono text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer disabled:opacity-50"
          >
            JPG
          </button>

          <button
            type="button"
            aria-label="Export and Actions"
            data-testid="vs-mobile-actions-btn"
            onClick={() => setMobileActionsSheetOpen(true)}
            className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3 rounded-lg bg-[#191a1f] border border-white/[0.12] text-xs font-semibold text-[#f7f8f8] cursor-pointer whitespace-nowrap"
          >
            <MoreHorizontal className="w-4 h-4 text-[#d0d6e0]" />
            <span>Actions</span>
          </button>
        </div>
      </header>

      {/* Status Toast */}
      {statusToast && (
        <div
          role="status"
          data-testid="vs-status-toast"
          className={`rounded-lg px-3.5 py-2 text-xs font-medium flex items-center justify-between border ${
            statusToast.kind === 'ok'
              ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-200'
              : 'bg-red-500/12 border-red-400/35 text-red-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusToast.kind === 'ok' && <Check className="w-3.5 h-3.5 text-emerald-300" />}
            {statusToast.text}
          </span>
          <button
            type="button"
            onClick={() => setStatusToast(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Optional AI Art Director Result Bar */}
      {(aiDirection || aiError) && (
        <section
          data-testid="vs-ai-director-panel"
          className="rounded-xl bg-[#0E161E] border border-[#2BB3C0]/35 p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Art Director · Vertex AI Direction</span>
              </div>
              {aiError ? (
                <p className="text-xs text-red-300">{aiError}</p>
              ) : (
                <p className="text-xs text-[#DCE4EC]">{aiDirection?.rationale}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {aiDirection && (
                <button
                  type="button"
                  data-testid="vs-apply-ai-direction-btn"
                  onClick={() => applyAiDirectionVisuals(aiDirection)}
                  className="px-2.5 py-1 rounded-md bg-[#2BB3C0] text-[#071014] text-xs font-bold cursor-pointer"
                >
                  Apply Pack ({aiDirection.recommendedPack}) + Scrim {aiDirection.recommendedScrim}%
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss AI Art Director panel"
                onClick={() => {
                  setAiDirection(null);
                  setAiError(null);
                }}
                className="p-1 rounded hover:bg-white/[0.08] text-[#8FA1B2] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {aiDirection && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 pt-1">
              {aiDirection.hookSuggestions.map((hook, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => applyHookToHeadline(hook)}
                  className="text-left p-2 rounded-lg bg-[#0A1016] hover:bg-[#131E29] border border-white/[0.08] hover:border-[#2BB3C0]/50 transition-colors cursor-pointer"
                >
                  <div className="text-[10px] font-mono text-[#7E92A4]">Hook {i + 1} · Tap to apply</div>
                  <div className="text-xs text-[#F1F5F9] font-medium mt-0.5">{hook}</div>
                </button>
              ))}
              <button
                type="button"
                onClick={() => applyCtaSuggestion(aiDirection.ctaSuggestion)}
                className="text-left p-2 rounded-lg bg-[#141A12] hover:bg-[#1B2418] border border-[#E89D3C]/35 hover:border-[#E89D3C] transition-colors cursor-pointer"
              >
                <div className="text-[10px] font-mono text-[#E89D3C]">CTA Pill · Tap to apply</div>
                <div className="text-xs text-[#F5F7FA] font-semibold mt-0.5">
                  {aiDirection.ctaSuggestion}
                </div>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Main Workspace: Interactive Canvas Stage + Tactile Inspector */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* Center Canvas Stage */}
        <div className="w-full flex-1 min-w-0 flex flex-col gap-3">
          <VisualStageCompositionBar
            slide={activeSlide}
            aspectRatio={project.aspectRatio}
            activePresetId={activePresetId}
            onApplyPreset={handleApplyCompositionPreset}
          />
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropFile}
            className="relative w-full rounded-xl bg-[#08090a] border border-white/[0.09] p-3 sm:p-5 flex flex-col items-center justify-center min-h-[430px] lg:min-h-[620px]"
          >
            {/* Interactive Preview Canvas */}
            <div
              className="relative mx-auto flex items-center justify-center rounded-lg overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.12]"
              style={{
                width:
                  project.aspectRatio === '4:5'
                    ? 'min(100%, 420px)'
                    : 'min(100%, 340px)',
                aspectRatio: project.aspectRatio === '4:5' ? '4 / 5' : '9 / 16',
              }}
            >
              <canvas
                ref={canvasRef}
                data-testid="visual-studio-canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                style={{ touchAction: 'none' }}
                className="w-full h-full block cursor-grab active:cursor-grabbing select-none"
              />

              {/* Quick Photo Upload CTA Pill when slot 0 has no image yet */}
              {!hasAnyPhoto && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 bg-[#0B0E11]/88 backdrop-blur-md border border-white/[0.14] rounded-lg px-2.5 py-1.5 shadow-lg">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F5F7FA] hover:text-[#E89D3C] cursor-pointer whitespace-nowrap">
                    <ImagePlus className="w-3.5 h-3.5 text-[#E89D3C]" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      data-testid="vs-stage-upload-input"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadPhotoSlot(0, file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <span className="text-white/20">|</span>
                  <button
                    type="button"
                    onClick={() => void openImageNotesPicker(0)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2BB3C0] hover:text-[#67E8F9] cursor-pointer whitespace-nowrap"
                  >
                    <FolderHeart className="w-3.5 h-3.5" />
                    <span>Image Notes</span>
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[11px] text-[#7D8F9F] font-mono">
              <span>Drag text &amp; graphics directly on canvas</span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">Drop photo or Cmd+V to import</span>
            </div>
          </div>

          {/* Multi-Slide Storyboard Deck Strip */}
          <section
            data-testid="vs-slide-deck-strip"
            className="bg-[#111215] border border-white/[0.09] rounded-xl px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2"
          >
            <div className="flex items-center gap-1.5 pr-2 border-r border-white/[0.08] shrink-0">
              <LayoutGrid className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span className="text-[11px] font-mono tabular-nums uppercase tracking-wider text-[#8a8f98]">
                Deck ({project.slides.length})
              </span>
            </div>

            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto pb-0.5 sm:pb-0">
              {project.slides.map((slide, idx) => {
                const isActive = idx === project.activeSlideIndex;
                const headlineText =
                  slide.texts.find((t) => t.role === 'headline' && t.text.trim())?.text.trim() ||
                  slide.title ||
                  `Slide ${idx + 1}`;
                const loadedPhotos = slide.photos.filter((p) => Boolean(p.src)).length;
                return (
                  <div
                    key={slide.id}
                    className={`group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border shrink-0 transition-colors max-w-[196px] ${
                      isActive
                        ? 'bg-[#191a1f] border-[#7c3aed]/60 text-[#f7f8f8]'
                        : 'bg-[#08090a] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.16]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`vs-slide-chip-${idx}`}
                      onClick={() => {
                        setActivePresetId(null);
                        setProject((prev) => ({ ...prev, activeSlideIndex: idx }));
                      }}
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                    >
                      <span
                        className={`text-[10px] font-mono tabular-nums font-bold shrink-0 ${
                          isActive ? 'text-[#c4b5fd]' : 'text-[#8a8f98]'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-xs font-medium truncate max-w-[110px]">
                        {headlineText}
                      </span>
                      {loadedPhotos > 0 && (
                        <span className="text-[10px] font-mono tabular-nums text-[#2BB3C0] shrink-0">
                          {loadedPhotos}p
                        </span>
                      )}
                    </button>
                    {project.slides.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete slide ${idx + 1}`}
                        onClick={() => handleDeleteSlide(idx)}
                        className="opacity-55 hover:opacity-100 hover:text-red-300 cursor-pointer shrink-0 p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="ml-auto flex items-center gap-1.5 shrink-0 pl-1">
              {project.slides.length > 1 && (
                <div className="inline-flex items-center rounded-lg bg-[#0C1016] border border-white/[0.08] p-0.5">
                  <button
                    type="button"
                    aria-label="Move active slide left"
                    title="Move active slide left"
                    data-testid="vs-move-slide-left-btn"
                    disabled={project.activeSlideIndex <= 0}
                    onClick={() => handleMoveActiveSlide(-1)}
                    className="p-1 rounded text-[#B6C5D3] hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move active slide right"
                    title="Move active slide right"
                    data-testid="vs-move-slide-right-btn"
                    disabled={project.activeSlideIndex >= project.slides.length - 1}
                    onClick={() => handleMoveActiveSlide(1)}
                    className="p-1 rounded text-[#B6C5D3] hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <button
                type="button"
                title="Duplicate active slide"
                onClick={handleDuplicateSlide}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#0C1016] hover:bg-[#17212C] border border-white/[0.08] text-[11px] text-[#B6C5D3] cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                <span className="hidden sm:inline">Duplicate</span>
              </button>
              <button
                type="button"
                data-testid="vs-add-slide-btn"
                onClick={handleAddSlide}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.16] border border-white/[0.09] text-xs font-semibold text-[#f7f8f8] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Slide</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right / Bottom Tactile Inspector */}
        <VisualStudioInspector
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          slide={activeSlide}
          visualKit={visualKit}
          activeLayerId={activeLayerId}
          onSelectLayer={setActiveLayerId}
          onApplyTastePack={handleApplyTastePack}
          onChangeLayoutMode={(mode: VisualLayoutMode) => {
            setActivePresetId(null);
            updateActiveSlide((slide) => ({ ...slide, layoutMode: mode }));
          }}
          onUploadPhotoSlot={handleUploadPhotoSlot}
          onClearPhotoSlot={(slotIndex) =>
            updateActiveSlide((slide) => ({
              ...slide,
              photos: slide.photos.map((p, idx) =>
                idx === slotIndex
                  ? { ...p, src: null, imageNoteId: null, label: '', offsetX: 0, offsetY: 0, zoom: 1 }
                  : p
              ),
            }))
          }
          onUpdatePhotoSlot={(slotIndex, patch) =>
            updateActiveSlide(
              (slide) => ({
                ...slide,
                photos: slide.photos.map((p, idx) =>
                  idx === slotIndex ? { ...p, ...patch } : p
                ),
              }),
              false
            )
          }
          onOpenImageNotesPicker={(slotIndex) => void openImageNotesPicker(slotIndex)}
          onUpdateGrade={(patch: Partial<ColorGradeSettings>) =>
            updateActiveSlide(
              (slide) => ({ ...slide, grade: { ...slide.grade, ...patch } }),
              false
            )
          }
          onResetGrade={() =>
            updateActiveSlide((slide) => ({ ...slide, grade: { ...DEFAULT_GRADE } }))
          }
          onAddGraphic={handleAddGraphic}
          onUpdateGraphic={(id, patch) =>
            updateActiveSlide(
              (slide) => ({
                ...slide,
                graphics: slide.graphics.map((g) => (g.id === id ? { ...g, ...patch } : g)),
              }),
              false
            )
          }
          onDeleteGraphic={(id) => {
            updateActiveSlide((slide) => ({
              ...slide,
              graphics: slide.graphics.filter((g) => g.id !== id),
            }));
            if (activeLayerId === id) setActiveLayerId(null);
          }}
          onAddText={handleAddText}
          onUpdateText={(id, patch) =>
            updateActiveSlide(
              (slide) => ({
                ...slide,
                texts: slide.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)),
              }),
              false
            )
          }
          onDeleteText={(id) => {
            updateActiveSlide((slide) => ({
              ...slide,
              texts: slide.texts.filter((t) => t.id !== id),
            }));
            if (activeLayerId === id) setActiveLayerId(null);
          }}
        />
      </div>

      {/* Image Notes Picker Modal */}
      {notesPickerSlot !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pick from Image Notes"
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNotesPickerSlot(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[80vh] rounded-2xl bg-[#0F141B] border border-white/[0.12] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderHeart className="w-4 h-4 text-[#2BB3C0]" />
                <h2 className="text-sm font-bold text-[#F5F7FA]">
                  Pick from Image Notes (Frame {notesPickerSlot + 1})
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close Image Notes picker"
                onClick={() => setNotesPickerSlot(null)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-1 rounded hover:bg-white/[0.08] text-[#9EB0C0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto">
              {isLoadingNotes ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#8A9AA8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#E89D3C]" />
                  <span>Loading saved Image Notes...</span>
                </div>
              ) : imageNotesList.length === 0 ? (
                <div className="py-12 text-center space-y-1">
                  <p className="text-sm font-medium text-[#E2E8F0]">No Image Notes yet</p>
                  <p className="text-xs text-[#7E90A0]">
                    Save screenshots or photos in Image Notes to reuse them here without CORS issues.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {imageNotesList.map((note) => {
                    const thumb = imageNotesThumbs[note.id];
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => void handleSelectNoteIntoSlot(note)}
                        className="group text-left rounded-xl bg-[#0A0E14] border border-white/[0.09] hover:border-[#E89D3C] overflow-hidden transition-colors cursor-pointer"
                      >
                        <div className="h-32 bg-[#070A0E] flex items-center justify-center overflow-hidden">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={note.note_text || 'Image note'}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <Layers className="w-5 h-5 text-[#5D6D7D]" />
                          )}
                        </div>
                        <div className="p-2">
                          <p className="text-[11px] text-[#DCE4EC] line-clamp-2">
                            {note.note_text || 'Visual Reference'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Export / Actions Sheet (< md) */}
      <MobileSheet
        open={mobileActionsSheetOpen}
        onClose={() => setMobileActionsSheetOpen(false)}
        overlayId="vs-mobile-actions-sheet"
        title="Export & Studio Actions"
        subtitle={`${exportDims.width}×${exportDims.height} · ${project.aspectRatio}`}
        testId="vs-mobile-actions-sheet"
      >
        <div className="space-y-2 pb-2">
          {onOpenCarouselStudio && (
            <button
              type="button"
              aria-label="Open Carousel Studio"
              data-testid="vs-sheet-open-carousels-btn"
              onClick={() => {
                setMobileActionsSheetOpen(false);
                onOpenCarouselStudio();
              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0C1016] border border-white/[0.1] text-left flex items-center justify-between gap-3 text-sm font-medium text-[#E2E8F0] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <ArrowLeft className="w-4 h-4 text-[#E89D3C]" />
                <span>Open Carousel Studio</span>
              </span>
              <span className="text-[11px] text-[#8A9AA8]">Copy &amp; Slides</span>
            </button>
          )}

          <button
            type="button"
            aria-label="AI Art Director"
            data-testid="vs-sheet-ai-art-director-btn"
            disabled={isRunningAiDirector}
            onClick={() => {
              setMobileActionsSheetOpen(false);
              void handleRunAiArtDirector();
            }}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#1A2430] border border-[#2BB3C0]/45 text-left flex items-center justify-between gap-3 text-sm font-semibold text-[#A5F3FC] cursor-pointer disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-2.5">
              {isRunningAiDirector ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#2BB3C0]" />
              )}
              <span>AI Art Director</span>
            </span>
            <span className="text-[11px] font-mono text-[#7DD3FC] tabular-nums">1 cr · 1-Tap Polish</span>
          </button>

          <button
            type="button"
            aria-label="Save to Notes"
            data-testid="vs-sheet-save-notes-btn"
            disabled={isSavingNote}
            onClick={() => {
              setMobileActionsSheetOpen(false);
              void handleSaveToImageNotes();
            }}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#131B24] border border-white/[0.1] text-left flex items-center justify-between gap-3 text-sm font-medium text-[#E2E8F0] cursor-pointer disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-2.5">
              {isSavingNote ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#2BB3C0]" />
              ) : (
                <BookmarkPlus className="w-4 h-4 text-[#2BB3C0]" />
              )}
              <span>Save to Notes</span>
            </span>
            <span className="text-[11px] text-[#8A9AA8]">Image Notes</span>
          </button>

          <button
            type="button"
            aria-label="Pin to Board"
            data-testid="vs-sheet-pin-board-btn"
            disabled={isPinningBoard}
            onClick={() => {
              setMobileActionsSheetOpen(false);
              void handlePinToStrategyBoard();
            }}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#131B24] border border-white/[0.1] text-left flex items-center justify-between gap-3 text-sm font-medium text-[#E2E8F0] cursor-pointer disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-2.5">
              {isPinningBoard ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#E89D3C]" />
              ) : (
                <Pin className="w-4 h-4 text-[#E89D3C]" />
              )}
              <span>Pin to Board</span>
            </span>
            <span className="text-[11px] text-[#8A9AA8]">Strategy Board</span>
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              aria-label="Export PNG"
              data-testid="vs-sheet-export-png-btn"
              disabled={isExporting}
              onClick={() => {
                setMobileActionsSheetOpen(false);
                void handleDownload('png');
              }}
              className="min-h-[48px] px-3 rounded-xl bg-[#ffffff] text-[#08090a] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Export PNG</span>
            </button>
            <button
              type="button"
              aria-label="Export JPG"
              data-testid="vs-sheet-export-jpg-btn"
              disabled={isExporting}
              onClick={() => {
                setMobileActionsSheetOpen(false);
                void handleDownload('jpeg');
              }}
              className="min-h-[48px] px-3 rounded-xl bg-[#191a1f] border border-white/[0.12] text-[#f7f8f8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#d0d6e0]" />
              <span>Export JPG</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.08]">
            <button
              type="button"
              aria-label="Toggle Safe Zones"
              data-testid="vs-sheet-safe-zones-btn"
              onClick={() => {
                setShowSafeZones((v) => !v);
                setMobileActionsSheetOpen(false);
              }}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                showSafeZones
                  ? 'bg-red-500/15 border-red-400/50 text-red-200'
                  : 'bg-[#0C1016] border-white/[0.1] text-[#CBD5E1]'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>{showSafeZones ? 'Hide Safe Zones' : 'Safe Zones'}</span>
            </button>
            <button
              type="button"
              aria-label="Reset active slide"
              data-testid="vs-sheet-reset-slide-btn"
              onClick={() => {
                const fresh = createInitialSlide(
                  project.activeSlideIndex,
                  activeSlide.tastePackId,
                  visualKit
                );
                updateActiveSlide(() => fresh);
                setAiDirection(null);
                setMobileActionsSheetOpen(false);
              }}
              className="min-h-[44px] px-3 rounded-xl bg-[#0C1016] border border-white/[0.1] text-xs font-medium text-[#CBD5E1] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Slide</span>
            </button>
          </div>
        </div>
      </MobileSheet>

      {/* Stage 3 Forward Bar -> Stage 4 Edit */}
      {onContinueToEdit && (
        <div
          data-testid="shots-stage-forward-bar"
          className="rounded-xl bg-[#111215] border border-white/[0.09] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-xs text-[#8a8f98]">
            <span className="font-mono text-[#d0d6e0] tabular-nums">
              {project.slides.length} {project.slides.length === 1 ? 'shot' : 'shots'}
            </span>{' '}
            ready in {project.aspectRatio}. Film now or move to Edit.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilmModeOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#191a1f] border border-white/[0.12] hover:border-white/[0.2] text-xs font-semibold text-[#f7f8f8] cursor-pointer whitespace-nowrap"
            >
              <Video className="w-3.5 h-3.5 text-[#22c55e]" aria-hidden="true" />
              <span>Film Mode</span>
            </button>
            <button
              type="button"
              data-testid="shots-stage-continue-edit-btn"
              onClick={onContinueToEdit}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Continue to Edit</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* High-Contrast Lens-Aligned Mobile Film Mode Teleprompter Overlay */}
      <MobileFilmModeOverlay
        open={filmModeOpen}
        projectTitle={linkedScript?.title || project.title}
        shots={filmModeShots}
        initialShotIndex={project.activeSlideIndex}
        onClose={() => setFilmModeOpen(false)}
      />
    </div>
  );
};
