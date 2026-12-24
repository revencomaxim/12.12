import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  Camera,
  CheckSquare,
  Clapperboard,
  Compass,
  Download,
  Film,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  ScrollText,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SceneLocation,
  ScenePlan,
  SceneShot,
  SceneShotCategory,
  SceneVibeId,
  SceneZone,
  WorkoutPresetId,
} from '../types/script';
import {
  BUILT_IN_STUDIO_ROOM_PRESETS,
  FLOOR_TWO_ELEVATION,
  SCENE_VIBES,
  WORKOUT_PRESETS,
  filterScenePlansForLocation,
  getShotCodeForIndex,
  sanitizeBrandFreeText,
} from '../utils/sceneDirectorUtils';
import {
  SCENE_DOCK_GROUPS,
  SceneDockGroupId,
  toggleDockGroup,
} from '../utils/studioDockUtils';
import { lazyWithRetry } from '../utils/chunkLoadRecovery';
import {
  resolveFullscreenShortcutAction,
  resolveWorkspaceFullscreenClasses,
} from '../utils/viewportUtils';
const GymMonochrome3DMap = lazyWithRetry(() =>
  import('./GymMonochrome3DMap').then((mod) => ({ default: mod.GymMonochrome3DMap }))
);
import { StudioBottomDock, StudioDockItem } from './StudioBottomDock';
import { SceneDirectorDockPanels } from './SceneDirectorDockPanels';
import { OnSetChecklistModal } from './OnSetChecklistModal';
import { LocationScannerModal } from './LocationScannerModal';
import { ObsidianSelect } from './ObsidianSelect';
import {
  buildSceneShotListText,
  buildStarterScenePlanForLocation,
  computeSceneReadiness,
  duplicateSceneShot,
} from '../utils/visualPrepTemplates';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SceneDirectorViewProps {
  locations: SceneLocation[];
  plans: ScenePlan[];
  activeLocationId: string;
  activePlanId: string;
  ecoMode: boolean;
  onSelectLocationId: (locationId: string) => void;
  onSelectPlanId: (planId: string) => void;
  onSaveLocation: (location: SceneLocation) => void;
  onDeleteLocation: (locationId: string) => void;
  onSavePlan: (plan: ScenePlan) => void;
  onDeletePlan: (planId: string) => void;
  onSendToStoryboard: (plan: ScenePlan, location: SceneLocation) => void;
  onSendToScript: (plan: ScenePlan, location: SceneLocation) => void;
}

async function compressDataUrlToJpeg(dataUrl: string, maxDim = 760): Promise<string> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = dataUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return dataUrl;
  }
}

export const SceneDirectorView: React.FC<SceneDirectorViewProps> = ({
  locations,
  plans,
  activeLocationId,
  activePlanId,
  ecoMode,
  onSelectLocationId,
  onSelectPlanId,
  onSaveLocation,
  onDeleteLocation,
  onSavePlan,
  onDeletePlan,
  onSendToStoryboard,
  onSendToScript,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const activeLocation = useMemo(
    () =>
      locations.find((l) => l.id === activeLocationId) ||
      locations[0] ||
      BUILT_IN_STUDIO_ROOM_PRESETS[0],
    [locations, activeLocationId]
  );

  const plansForLocation = useMemo(
    () => filterScenePlansForLocation(plans, activeLocation.id),
    [plans, activeLocation.id]
  );

  const activePlan = useMemo(
    () => plansForLocation.find((p) => p.id === activePlanId) || plansForLocation[0],
    [plansForLocation, activePlanId]
  );

  // Builder state
  const [workoutPreset, setWorkoutPreset] = useState<WorkoutPresetId>(
    activePlan?.workoutPreset || 'custom'
  );
  const [exercises, setExercises] = useState<string[]>(
    activePlan?.exercises?.length
      ? activePlan.exercises
      : ['Opening Hook Frame', 'Core Demonstration Beat', 'Close-Up Proof Cutaway', 'Closing Takeaway']
  );
  const [newExerciseText, setNewExerciseText] = useState('');
  const [vibe, setVibe] = useState<SceneVibeId>(activePlan?.vibe || 'moody-darkroom');
  const [targetDuration, setTargetDuration] = useState<number>(
    activePlan?.targetDurationSeconds || 45
  );
  const [directorPromptNote, setDirectorPromptNote] = useState('');

  // CapCut-Style Bottom Dock State (defaults collapsed on mobile so the live map fills the screen)
  const [activeDockGroup, setActiveDockGroup] = useState<SceneDockGroupId | null>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? null : 'shots'
  );
  const [isTallTray, setIsTallTray] = useState(false);

  // Selection & Filters
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(
    activePlan?.shots?.[0]?.id || null
  );
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'impossible' | SceneShotCategory>('all');
  const [floorFilter, setFloorFilter] = useState<'all' | 1 | 2>('all');
  const [showAiStill, setShowAiStill] = useState(true);

  // Modals & Async Status
  const [showChecklistModal, setShowChecklistModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showWalkthroughModal, setShowWalkthroughModal] = useState(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [generatingStillShotId, setGeneratingStillShotId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const blocked = showChecklistModal || showScannerModal || showWalkthroughModal;
      const action = resolveFullscreenShortcutAction(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          targetTagName: target?.tagName,
          targetIsContentEditable: target?.isContentEditable,
        },
        isFullscreen,
        blocked
      );
      if (action === 'enter') {
        event.preventDefault();
        setIsFullscreen(true);
      } else if (action === 'exit') {
        event.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, showChecklistModal, showScannerModal, showWalkthroughModal]);

  useEffect(() => {
    if (activePlan && activePlan.id !== activePlanId) {
      onSelectPlanId(activePlan.id);
      setSelectedShotId(activePlan.shots[0]?.id || null);
    } else if (!activePlan) {
      if (activePlanId) onSelectPlanId('');
      setSelectedShotId(null);
    }
  }, [activeLocation.id, activePlan, activePlanId, onSelectPlanId]);

  const zoneMap = useMemo(
    () => new Map(activeLocation.zones.map((z) => [z.id, z])),
    [activeLocation.zones]
  );

  const selectedShot: SceneShot | null = useMemo(() => {
    if (!activePlan || activePlan.shots.length === 0) return null;
    return activePlan.shots.find((s) => s.id === selectedShotId) || activePlan.shots[0];
  }, [activePlan, selectedShotId]);

  const filteredShots = useMemo(() => {
    if (!activePlan) return [];
    return activePlan.shots.filter((shot) => {
      if (floorFilter !== 'all' && shot.floor !== floorFilter) return false;
      if (categoryFilter === 'impossible') return shot.isImpossibleAngle || shot.category === 'impossible';
      if (categoryFilter !== 'all') return shot.category === categoryFilter;
      return true;
    });
  }, [activePlan, categoryFilter, floorFilter]);

  const filmedCount = useMemo(
    () => (activePlan ? activePlan.shots.filter((s) => s.filmed).length : 0),
    [activePlan]
  );

  const impossibleCount = useMemo(
    () =>
      activePlan
        ? activePlan.shots.filter((s) => s.isImpossibleAngle || s.category === 'impossible').length
        : 0,
    [activePlan]
  );

  const sceneReadiness = useMemo(() => computeSceneReadiness(activePlan), [activePlan]);

  const flashToast = (msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleSelectWorkoutPreset = (presetId: WorkoutPresetId) => {
    setWorkoutPreset(presetId);
    const meta = WORKOUT_PRESETS.find((p) => p.id === presetId);
    if (meta) {
      setExercises([...meta.defaultExercises]);
    }
  };

  const handleAddExercise = () => {
    const clean = sanitizeBrandFreeText(newExerciseText, 70);
    if (!clean) return;
    if (!exercises.includes(clean)) {
      setExercises((prev) => [...prev, clean].slice(0, 12));
    }
    setNewExerciseText('');
  };

  const handleGenerateScenePlan = async (options?: { forceRefresh?: boolean }) => {
    setStatusError(null);
    setIsGeneratingPlan(true);
    try {
      const resp = await aiFetch('/api/scenes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location: activeLocation,
          workoutPreset,
          exercises,
          vibe,
          targetDurationSeconds: targetDuration,
          directorNotes: directorPromptNote,
          ecoMode,
          ...(options?.forceRefresh ? { forceRefresh: true } : {}),
        }),
      });
      const data = (await resp.json()) as { scenePlan?: ScenePlan; error?: string };
      if (!resp.ok || !data.scenePlan) {
        throw new Error(data.error || 'Could not generate cinematic scene plan.');
      }
      onSavePlan(data.scenePlan);
      onSelectPlanId(data.scenePlan.id);
      if (data.scenePlan.shots[0]) {
        setSelectedShotId(data.scenePlan.shots[0].id);
        setSelectedZoneId(data.scenePlan.shots[0].zoneId);
      }
      setActiveDockGroup('shots');
      flashToast(`Generated ${data.scenePlan.shots.length} A-to-Z shots pinned across ${activeLocation.name}.`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Scene plan generation failed.');
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleToggleShotFilmed = (shotId: string) => {
    if (!activePlan) return;
    const updated: ScenePlan = {
      ...activePlan,
      shots: activePlan.shots.map((s) =>
        s.id === shotId ? { ...s, filmed: !s.filmed } : s
      ),
      updatedAt: new Date().toISOString(),
    };
    onSavePlan(updated);
  };

  const handleUpdateShotField = <K extends keyof SceneShot>(
    shotId: string,
    field: K,
    value: SceneShot[K]
  ) => {
    if (!activePlan) return;
    const updated: ScenePlan = {
      ...activePlan,
      shots: activePlan.shots.map((s) => (s.id === shotId ? { ...s, [field]: value } : s)),
      updatedAt: new Date().toISOString(),
    };
    onSavePlan(updated);
  };

  const handleAddShotInZone = (zone: SceneZone) => {
    const idx = activePlan ? activePlan.shots.length : 0;
    const code = getShotCodeForIndex(idx);
    const baseY = zone.floor === 2 ? FLOOR_TWO_ELEVATION : 0;
    const newShot: SceneShot = {
      id: `shot-custom-${Date.now()}`,
      orderIndex: idx,
      shotCode: code,
      timecode: `0:${String(Math.min(55, idx * 4)).padStart(2, '0')}–0:${String(Math.min(59, idx * 4 + 4)).padStart(2, '0')}`,
      phase: 'Creative Cutaway',
      title: `Custom Shot in ${zone.name.split('&')[0].trim()}`,
      exerciseOrBeat: exercises[0] || 'Custom Action Beat',
      category: 'impossible',
      isImpossibleAngle: true,
      zoneId: zone.id,
      floor: zone.floor,
      cameraPos: {
        x: Number((zone.bounds.x + (idx % 2 === 0 ? 1.2 : -1.2)).toFixed(2)),
        y: Number((baseY + 1.2).toFixed(2)),
        z: Number((zone.bounds.z + (idx % 3 === 0 ? 1.0 : -1.0)).toFixed(2)),
      },
      targetPos: {
        x: zone.bounds.x,
        y: Number((baseY + 1.45).toFixed(2)),
        z: zone.bounds.z,
      },
      cameraPlacement: zone.signatureAngles[0] || `Low architectural frame inside ${zone.name}.`,
      lensAndSettings: '24mm (1x) · 24fps · 1/48s · -0.6 EV',
      lightingDirection: zone.lightingProfile,
      movementAndAction: 'Slow controlled push-in holding clean geometric lines.',
      foregroundTrick: 'Use nearby architectural edge or foreground element to frame depth.',
      soundCue: 'Natural room ambience + sharp movement transient.',
      soloRigTip: 'Prop phone on mini tripod or flat surface and roll a clean 15s take.',
      filmed: false,
    };
    const nowIso = new Date().toISOString();
    const updated: ScenePlan = activePlan
      ? {
          ...activePlan,
          shots: [...activePlan.shots, newShot],
          updatedAt: nowIso,
        }
      : {
          id: `scene-plan-${activeLocation.id}-${Date.now()}`,
          title: `${activeLocation.name} — Custom Scene Plan`,
          subtitle: activeLocation.subtitle || `Custom shot list for ${activeLocation.name}`,
          locationId: activeLocation.id,
          workoutPreset,
          exercises: [...exercises],
          vibe,
          targetDurationSeconds: targetDuration,
          visualStoryArc: `Custom shot list staged inside ${activeLocation.name}.`,
          lightingBlueprint: zone.lightingProfile,
          directorNotes: 'Pin additional zones or run AI Scene Director to expand this sequence.',
          shots: [newShot],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
    onSavePlan(updated);
    if (!activePlan) {
      onSelectPlanId(updated.id);
    }
    setSelectedShotId(newShot.id);
    setSelectedZoneId(zone.id);
    flashToast(`Pinned Shot [${code}] to ${zone.name}.`);
  };

  const handleDeleteShot = (shotId: string) => {
    if (!activePlan || activePlan.shots.length <= 1) return;
    const remaining = activePlan.shots
      .filter((s) => s.id !== shotId)
      .map((s, idx) => ({ ...s, orderIndex: idx, shotCode: getShotCodeForIndex(idx) }));
    const updated: ScenePlan = {
      ...activePlan,
      shots: remaining,
      updatedAt: new Date().toISOString(),
    };
    onSavePlan(updated);
    if (selectedShotId === shotId) {
      setSelectedShotId(remaining[0]?.id || null);
    }
  };

  const handleQuickStarterPlan = () => {
    const starter = buildStarterScenePlanForLocation(activeLocation, vibe, targetDuration);
    onSavePlan(starter);
    onSelectPlanId(starter.id);
    if (starter.shots[0]) {
      setSelectedShotId(starter.shots[0].id);
      setSelectedZoneId(starter.shots[0].zoneId);
    }
    setActiveDockGroup('shots');
    flashToast(`Created ${starter.shots.length}-shot starter plan pinned to ${activeLocation.name}.`);
  };

  const handleDuplicateShot = (shotId: string) => {
    if (!activePlan) return;
    const prevIds = new Set(activePlan.shots.map((s) => s.id));
    const nextShots = duplicateSceneShot(activePlan.shots, shotId);
    const updated: ScenePlan = {
      ...activePlan,
      shots: nextShots,
      updatedAt: new Date().toISOString(),
    };
    onSavePlan(updated);
    const inserted = nextShots.find((s) => !prevIds.has(s.id));
    if (inserted) {
      setSelectedShotId(inserted.id);
      setSelectedZoneId(inserted.zoneId);
      flashToast(`Duplicated as Shot [${inserted.shotCode}] (${inserted.title}).`);
    }
  };

  const handleStepShot = (delta: -1 | 1) => {
    if (!activePlan || activePlan.shots.length === 0) return;
    const currentIdx = Math.max(
      0,
      activePlan.shots.findIndex((s) => s.id === (selectedShot?.id || selectedShotId))
    );
    const nextIdx = (currentIdx + delta + activePlan.shots.length) % activePlan.shots.length;
    const target = activePlan.shots[nextIdx];
    if (target) {
      setSelectedShotId(target.id);
      setSelectedZoneId(target.zoneId);
    }
  };

  const handleCopySceneShotList = () => {
    if (!activePlan) return;
    const text = buildSceneShotListText(activePlan, activeLocation);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => flashToast('Copied scene shot list to clipboard.'),
        () => setStatusError('Clipboard permission blocked.')
      );
    } else {
      flashToast('Shot list prepared.');
    }
  };

  const handleGenerateConceptStill = async (
    shot: SceneShot,
    options?: { forceRefresh?: boolean }
  ) => {
    setStatusError(null);
    setGeneratingStillShotId(shot.id);
    try {
      const zone = zoneMap.get(shot.zoneId);
      const vibeMeta = SCENE_VIBES.find((v) => v.id === (activePlan?.vibe || vibe)) || SCENE_VIBES[0];
      const resp = await aiFetch('/api/scenes/concept-still', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shotTitle: shot.title,
          exerciseOrBeat: shot.exerciseOrBeat,
          zoneName: zone?.name || `Floor ${shot.floor}`,
          cameraPlacement: shot.cameraPlacement,
          lightingDirection: shot.lightingDirection,
          foregroundTrick: shot.foregroundTrick,
          vibeLabel: vibeMeta.label,
          ...(options?.forceRefresh ? { forceRefresh: true } : {}),
        }),
      });
      const data = (await resp.json()) as { imageDataUrl?: string; error?: string };
      if (!resp.ok || !data.imageDataUrl) {
        throw new Error(data.error || 'Could not generate AI concept still.');
      }
      const compressed = await compressDataUrlToJpeg(data.imageDataUrl, 760);
      handleUpdateShotField(shot.id, 'aiConceptImageDataUrl', compressed);
      setShowAiStill(true);
      flashToast(`Generated 9:16 AI concept still for Shot [${shot.shotCode}].`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Concept still generation failed.');
    } finally {
      setGeneratingStillShotId(null);
    }
  };

  const activeVibeMeta =
    SCENE_VIBES.find((v) => v.id === (activePlan?.vibe || vibe)) || SCENE_VIBES[0];

  const sceneDockItems: readonly StudioDockItem<SceneDockGroupId>[] = useMemo(() => {
    const iconMap: Record<SceneDockGroupId, React.ReactNode> = {
      shots: <Layers className="w-4 h-4" />,
      inspector: <Camera className="w-4 h-4" />,
      director: <ScrollText className="w-4 h-4" />,
      ai: <Sparkles className="w-4 h-4" />,
      location: <MapPin className="w-4 h-4" />,
      export: <Download className="w-4 h-4" />,
    };
    return SCENE_DOCK_GROUPS.map((g) => ({
      ...g,
      icon: iconMap[g.id],
      badge:
        g.id === 'shots'
          ? activePlan?.shots.length ?? 0
          : g.id === 'location'
            ? activeLocation.zones.length
            : null,
      hasActivityDot: g.id === 'inspector' && Boolean(selectedShot),
    }));
  }, [activePlan?.shots.length, activeLocation.zones.length, selectedShot]);

  return (
    <div
      data-testid="scene-director-studio"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={resolveWorkspaceFullscreenClasses(
        isFullscreen,
        'flex-1 min-h-0 flex flex-col overflow-hidden bg-[#060A0D]',
        'bg-[#060A0D]'
      )}
    >
      {/* Slim 1-Row Studio Top Bar */}
      <div className="shrink-0 px-2.5 sm:px-4 py-1.5 border-b border-[#17232B] bg-[#0A1014] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
          <Compass className="w-4 h-4 text-[#2BB3C0] shrink-0" />
          {plans.length > 1 ? (
            <div className="w-48 sm:w-56 min-w-0">
              <ObsidianSelect
                size="sm"
                ariaLabel={t('visual:ariaLabels.activeScenePlan')}
                value={activePlan?.id || ''}
                onChange={(nextId) => {
                  const found = plans.find((p) => p.id === nextId);
                  if (found) {
                    onSelectPlanId(found.id);
                    setSelectedShotId(found.shots[0]?.id || null);
                    setSelectedZoneId(null);
                  }
                }}
                options={plans.map((p) => ({
                  value: p.id,
                  label: `${p.title} (${p.shots.length})`,
                }))}
              />
            </div>
          ) : (
            <h1 className="text-xs sm:text-sm font-semibold text-white truncate min-w-0">
              {activePlan?.title || t('visual:auto.k3dSceneDirector')}
            </h1>
          )}

          <div className="inline-flex items-center gap-1.5 shrink-0" data-testid="scene-readiness-indicator">
            {sceneReadiness.totalShots > 0 && (
              <div className="hidden sm:block w-12 h-1.5 rounded-full bg-[#15222B] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    sceneReadiness.percentFilmed >= 100
                      ? 'bg-[#34D399]'
                      : sceneReadiness.percentFilmed > 0
                        ? 'bg-[#38bdf8]'
                        : 'bg-[#2BB3C0]'
                  }`}
                  style={{ width: `${sceneReadiness.percentFilmed}%` }}
                />
              </div>
            )}
            <span className="font-mono text-[10px] text-[#7DE3ED] tabular-nums whitespace-nowrap shrink-0">
              {filmedCount}/{activePlan?.shots.length || 0}
              <span className="hidden sm:inline">{' '}{t('visual:sceneDirector.filmed')}</span>
              {sceneReadiness.totalShots > 0 && (
                <span className="hidden md:inline text-[#38bdf8]"> · {sceneReadiness.percentFilmed}%</span>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Desktop quick location selector */}
          <div className="hidden md:inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#7D939E] shrink-0" />
            <div className="w-44 min-w-0">
              <ObsidianSelect
                size="sm"
                ariaLabel={t('visual:ariaLabels.selectFilmedLocation')}
                value={activeLocation.id}
                onChange={(nextId) => {
                  onSelectLocationId(nextId);
                  setSelectedZoneId(null);
                }}
                options={locations.map((loc) => ({
                  value: loc.id,
                  label: `${loc.name} (${loc.zones.length}z)`,
                }))}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowChecklistModal(true)}
            className="inline-flex items-center gap-1 rounded border border-[#24353F] bg-[#0D1418] hover:border-[#2BB3C0] px-2 sm:px-2.5 py-1 text-[11px] font-medium text-[#E2EBEE] cursor-pointer whitespace-nowrap"
          >
            <CheckSquare className="w-3 h-3 text-[#2BB3C0]" />
            <span>{t('visual:sceneDirector.onSet')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveDockGroup((curr) => (curr === 'ai' ? null : 'ai'))}
            className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 rounded bg-[#38bdf8] hover:bg-[#38bdf8] px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            <span>{t('visual:sceneDirector.aiShoot')}</span>
          </button>

          <button
            type="button"
            data-testid="scene-fullscreen-btn"
            aria-pressed={isFullscreen}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? t('visual:auto.exitFullscreenSceneDirectorEsc') : t('visual:auto.fullscreenSceneDirectorF')}
            className={`min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 rounded border px-2 sm:px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              isFullscreen
                ? 'border-[#2BB3C0] bg-[#0F242C] text-[#7DE3ED]'
                : 'border-[#24353F] bg-[#0D1418] text-[#E2EBEE] hover:border-[#2BB3C0]'
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('visual:sceneDirector.exitFull')}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('visual:sceneDirector.full')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Always-Visible Live 2D/3D Floor Blueprint Stage */}
      <div
        data-testid="scene-live-map-stage"
        className="flex-1 min-h-0 relative overflow-hidden bg-[#070709]"
      >
        {/* Floating Feedback Toast / Error Pill (never pushes down the live map) */}
        {(statusError || statusToast) && (
          <div
            className={`absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] px-3 py-1 rounded-md bg-[#0A141B]/95 border ${
              statusError ? 'border-[#F87171]/60 text-[#FCA5A5]' : 'border-[#2BB3C0]/55 text-[#7DE3ED]'
            } shadow-lg flex items-center gap-2 text-[11px] backdrop-blur-sm`}
          >
            <span className="truncate">{statusError || statusToast}</span>
            <button
              type="button"
              aria-label={t('visual:sceneDirector.dismissStatusMessage')}
              onClick={() => {
                setStatusError(null);
                setStatusToast(null);
              }}
              className="text-[#8CA0AB] hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <Suspense
          fallback={
            <div className="w-full h-full min-h-[360px] flex items-center justify-center bg-[#090F13] text-xs font-mono text-[#7D939E]">{t('visual:sceneDirector.loading3dStudioMap')}</div>
          }
        >
          <GymMonochrome3DMap
            fillContainer
            location={activeLocation}
            shots={activePlan?.shots || []}
            selectedZoneId={selectedZoneId}
            selectedShotId={selectedShot?.id || null}
            onSelectZone={setSelectedZoneId}
            onSelectShot={(shotId) => {
              setSelectedShotId(shotId);
              const found = activePlan?.shots.find((s) => s.id === shotId);
              if (found) setSelectedZoneId(found.zoneId);
            }}
            onToggleShotFilmed={handleToggleShotFilmed}
            onAddShotInZone={handleAddShotInZone}
          />
        </Suspense>
      </div>

      {/* CapCut-Style Bottom Categorized Tool Dock */}
      <StudioBottomDock
        items={sceneDockItems}
        activeGroup={activeDockGroup}
        onSelectGroup={(id) => {
          const next = toggleDockGroup(activeDockGroup, id);
          setActiveDockGroup(next.activeGroup);
        }}
        onCollapse={() => setActiveDockGroup(null)}
        testIdPrefix="scene-dock"
        isTallTray={isTallTray}
        onToggleTallTray={() => setIsTallTray((prev) => !prev)}
        trayHeaderActions={
          activeDockGroup === 'shots' && selectedShot ? (
            <button
              type="button"
              onClick={() => setActiveDockGroup('inspector')}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-[#7DE3ED] bg-[#10242D] border border-[#2BB3C0]/55 rounded cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3 h-3" />{t('visual:sceneDirector.inspect')}{selectedShot.shotCode}]
            </button>
          ) : null
        }
      >
        {activeDockGroup && (
          <SceneDirectorDockPanels
            activeGroup={activeDockGroup}
            activeLocation={activeLocation}
            locations={locations}
            plans={plansForLocation}
            activePlan={activePlan}
            zoneMap={zoneMap}
            selectedShot={selectedShot}
            selectedZoneId={selectedZoneId}
            filteredShots={filteredShots}
            filmedCount={filmedCount}
            impossibleCount={impossibleCount}
            categoryFilter={categoryFilter}
            floorFilter={floorFilter}
            showAiStill={showAiStill}
            generatingStillShotId={generatingStillShotId}
            workoutPreset={workoutPreset}
            exercises={exercises}
            newExerciseText={newExerciseText}
            vibe={vibe}
            targetDuration={targetDuration}
            directorPromptNote={directorPromptNote}
            isGeneratingPlan={isGeneratingPlan}
            activeVibeShortLabel={activeVibeMeta.shortLabel}
            onChangeCategoryFilter={setCategoryFilter}
            onChangeFloorFilter={setFloorFilter}
            onSelectShotAndZone={(shotId, zoneId) => {
              setSelectedShotId(shotId);
              setSelectedZoneId(zoneId);
            }}
            onInspectShot={(shotId, zoneId) => {
              setSelectedShotId(shotId);
              setSelectedZoneId(zoneId);
              setActiveDockGroup('inspector');
            }}
            onToggleShotFilmed={handleToggleShotFilmed}
            onDeleteShot={handleDeleteShot}
            onToggleShowAiStill={() => setShowAiStill((v) => !v)}
            onGenerateConceptStill={(shot, opts) => void handleGenerateConceptStill(shot, opts)}
            onUpdateShotText={(shotId, text) => handleUpdateShotField(shotId, 'onScreenText', text)}
            onSelectPlan={(plan) => {
              onSelectPlanId(plan.id);
              setSelectedShotId(plan.shots[0]?.id || null);
              setSelectedZoneId(null);
            }}
            onDeletePlan={onDeletePlan}
            onSelectWorkoutPreset={handleSelectWorkoutPreset}
            onRemoveExercise={(ex) => setExercises((prev) => prev.filter((item) => item !== ex))}
            onChangeNewExerciseText={setNewExerciseText}
            onAddExercise={handleAddExercise}
            onChangeVibe={setVibe}
            onChangeTargetDuration={setTargetDuration}
            onChangeDirectorPromptNote={setDirectorPromptNote}
            onGenerateScenePlan={(opts) => void handleGenerateScenePlan(opts)}
            onSelectLocationId={(locId) => {
              onSelectLocationId(locId);
              setSelectedZoneId(null);
            }}
            onDeleteLocation={onDeleteLocation}
            onOpenScannerModal={() => setShowScannerModal(true)}
            onOpenWalkthroughModal={() => setShowWalkthroughModal(true)}
            onLoadRoomPreset={(preset) => {
              const alreadySaved = locations.some((l) => l.id === preset.id);
              if (!alreadySaved) {
                onSaveLocation(preset);
              }
              onSelectLocationId(preset.id);
              setSelectedZoneId(preset.zones[0]?.id || null);
              flashToast(`Loaded 3D set "${preset.name}".`);
            }}
            onSelectZoneId={setSelectedZoneId}
            onAddShotInZone={handleAddShotInZone}
            onOpenChecklistModal={() => setShowChecklistModal(true)}
            onSendToStoryboard={onSendToStoryboard}
            onSendToScript={onSendToScript}
            sceneReadiness={sceneReadiness}
            onCreateQuickStarterPlan={handleQuickStarterPlan}
            onDuplicateShot={handleDuplicateShot}
            onStepShot={handleStepShot}
            onCopyShotList={handleCopySceneShotList}
          />
        )}
      </StudioBottomDock>

      {/* Fullscreen On-Set Mobile Checklist Modal */}
      {showChecklistModal && activePlan && (
        <OnSetChecklistModal
          plan={activePlan}
          location={activeLocation}
          onToggleFilmed={handleToggleShotFilmed}
          onLocateOnMap={(shotId, zoneId) => {
            setSelectedShotId(shotId);
            setSelectedZoneId(zoneId);
          }}
          onClose={() => setShowChecklistModal(false)}
        />
      )}

      {/* Location Scanner Modal */}
      {showScannerModal && (
        <LocationScannerModal
          ecoMode={ecoMode}
          onSaveLocation={(loc) => {
            onSaveLocation(loc);
            onSelectLocationId(loc.id);
            setSelectedZoneId(loc.zones[0]?.id || null);
            flashToast(`Mapped "${loc.name}" (${loc.zones.length} zones) onto the 3D viewer.`);
          }}
          onClose={() => setShowScannerModal(false)}
        />
      )}

      {/* Reference Walkthrough Video Modal */}
      {showWalkthroughModal && activeLocation.referenceVideoUrl && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="scene-walkthrough-modal"
          onForceClose={() => setShowWalkthroughModal(false)}
          lockScroll
        >
        <div className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/85 flex items-center justify-center p-4`}>
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#09090b] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <Film className="w-4 h-4 text-zinc-400" />
                <span>{activeLocation.name}{' '}{t('visual:sceneDirector.spatialWalkthroughReference')}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowWalkthroughModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                aria-label={t('visual:sceneDirector.closeWalkthroughPreview')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center">
              <video
                src={activeLocation.referenceVideoUrl}
                controls
                playsInline
                className="w-full max-h-[72dvh] object-contain"
              />
            </div>
            <div className="px-4 py-2.5 border-t border-zinc-800 text-[11px] text-zinc-400 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <Clapperboard className="w-3.5 h-3.5" />{t('visual:sceneDirector.scrubRealAnglesToVerify')}</span>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};
