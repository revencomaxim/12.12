import React from 'react';
import {
  Camera,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Video,
  X,
  Zap,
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
  SCENE_SHOT_CATEGORIES,
  SCENE_VIBES,
  WORKOUT_PRESETS,
} from '../utils/sceneDirectorUtils';
import { SceneDockGroupId } from '../utils/studioDockUtils';
import { SceneShotFramingVisual } from './SceneShotFramingVisual';
import { ObsidianSelect } from './ObsidianSelect';
import type { SceneReadinessSummary } from '../utils/visualPrepTemplates';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SceneDirectorDockPanelsProps {
  activeGroup: SceneDockGroupId;
  activeLocation: SceneLocation;
  locations: SceneLocation[];
  plans: ScenePlan[];
  activePlan: ScenePlan | undefined;
  zoneMap: Map<string, SceneZone>;
  selectedShot: SceneShot | null;
  selectedZoneId: string | null;
  filteredShots: SceneShot[];
  filmedCount: number;
  impossibleCount: number;
  categoryFilter: 'all' | 'impossible' | SceneShotCategory;
  floorFilter: 'all' | 1 | 2;
  showAiStill: boolean;
  generatingStillShotId: string | null;
  workoutPreset: WorkoutPresetId;
  exercises: string[];
  newExerciseText: string;
  vibe: SceneVibeId;
  targetDuration: number;
  directorPromptNote: string;
  isGeneratingPlan: boolean;
  activeVibeShortLabel: string;
  onChangeCategoryFilter: (next: 'all' | 'impossible' | SceneShotCategory) => void;
  onChangeFloorFilter: (next: 'all' | 1 | 2) => void;
  onSelectShotAndZone: (shotId: string, zoneId: string) => void;
  onInspectShot: (shotId: string, zoneId: string) => void;
  onToggleShotFilmed: (shotId: string) => void;
  onDeleteShot: (shotId: string) => void;
  onToggleShowAiStill: () => void;
  onGenerateConceptStill: (shot: SceneShot, options?: { forceRefresh?: boolean }) => void;
  onUpdateShotText: (shotId: string, text: string) => void;
  onSelectPlan: (plan: ScenePlan) => void;
  onDeletePlan: (planId: string) => void;
  onSelectWorkoutPreset: (presetId: WorkoutPresetId) => void;
  onRemoveExercise: (exercise: string) => void;
  onChangeNewExerciseText: (val: string) => void;
  onAddExercise: () => void;
  onChangeVibe: (vibe: SceneVibeId) => void;
  onChangeTargetDuration: (sec: number) => void;
  onChangeDirectorPromptNote: (val: string) => void;
  onGenerateScenePlan: (options?: { forceRefresh?: boolean }) => void;
  onSelectLocationId: (locationId: string) => void;
  onDeleteLocation: (locationId: string) => void;
  onOpenScannerModal: () => void;
  onOpenWalkthroughModal: () => void;
  onLoadRoomPreset?: (preset: SceneLocation) => void;
  onSelectZoneId: (zoneId: string | null) => void;
  onAddShotInZone: (zone: SceneZone) => void;
  onOpenChecklistModal: () => void;
  onSendToStoryboard: (plan: ScenePlan, location: SceneLocation) => void;
  onSendToScript: (plan: ScenePlan, location: SceneLocation) => void;
  sceneReadiness?: SceneReadinessSummary;
  onCreateQuickStarterPlan?: () => void;
  onDuplicateShot?: (shotId: string) => void;
  onStepShot?: (delta: -1 | 1) => void;
  onCopyShotList?: () => void;
}

export const SceneDirectorDockPanels: React.FC<SceneDirectorDockPanelsProps> = ({
  activeGroup,
  activeLocation,
  locations,
  plans,
  activePlan,
  zoneMap,
  selectedShot,
  selectedZoneId,
  filteredShots,
  filmedCount,
  impossibleCount,
  categoryFilter,
  floorFilter,
  showAiStill,
  generatingStillShotId,
  workoutPreset,
  exercises,
  newExerciseText,
  vibe,
  targetDuration,
  directorPromptNote,
  isGeneratingPlan,
  activeVibeShortLabel,
  onChangeCategoryFilter,
  onChangeFloorFilter,
  onSelectShotAndZone,
  onInspectShot,
  onToggleShotFilmed,
  onDeleteShot,
  onToggleShowAiStill,
  onGenerateConceptStill,
  onUpdateShotText,
  onSelectPlan,
  onDeletePlan,
  onSelectWorkoutPreset,
  onRemoveExercise,
  onChangeNewExerciseText,
  onAddExercise,
  onChangeVibe,
  onChangeTargetDuration,
  onChangeDirectorPromptNote,
  onGenerateScenePlan,
  onSelectLocationId,
  onDeleteLocation,
  onOpenScannerModal,
  onOpenWalkthroughModal,
  onLoadRoomPreset,
  onSelectZoneId,
  onAddShotInZone,
  onOpenChecklistModal,
  onSendToStoryboard,
  onSendToScript,
  sceneReadiness,
  onCreateQuickStarterPlan,
  onDuplicateShot,
  onStepShot,
  onCopyShotList,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const renderEmptyLocationPlanState = (panelName: string) => (
    <div
      data-testid="scene-empty-location-state"
      className="rounded-lg border border-[#1E2F39] bg-[#0B1217] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="space-y-1 min-w-0">
        <p className="text-xs font-semibold text-[#F1F5F6]">{t('visual:sceneDirectorDock.noScenesPlannedFor')}{activeLocation.name}{t('visual:sceneDirectorDock.yet')}</p>
        <p className="text-[11px] text-[#8CA0AB]">{t('visual:sceneDirectorDock.shotsStayStrictlyBoundTo')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onCreateQuickStarterPlan && (
          <button
            type="button"
            data-testid="scene-instant-starter-btn"
            onClick={onCreateQuickStarterPlan}
            className="min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#2BB3C0]/60 bg-[#0D1E26] hover:bg-[#142D38] px-3 py-2 text-xs font-semibold text-[#7DE3ED] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Zap className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>{t('visual:sceneDirectorDock.instant5ShotStarter')}</span>
          </button>
        )}
        <button
          type="button"
          data-testid="generate-scenes-for-location-btn"
          disabled={isGeneratingPlan}
          onClick={() => onGenerateScenePlan()}
          aria-label={t('visual:auto.generateScenesFor', { v1: activeLocation.name, v2: panelName })}
          className="min-h-[36px] sm:min-h-0 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] px-3.5 py-2 text-xs font-semibold text-[#070B0E] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          {isGeneratingPlan ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>
            {isGeneratingPlan ? 'Generating...' : t('visual:auto.generateScenesFor2', { v1: activeLocation.name })}
          </span>
        </button>
      </div>
    </div>
  );

  if (activeGroup === 'shots' && !activePlan) {
    return renderEmptyLocationPlanState('shots');
  }

  if (activeGroup === 'shots' && activePlan) {
    return (
      <div className="space-y-2.5" data-testid="scene-dock-panel-shots">
        {/* Compact Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => onChangeCategoryFilter('all')}
              className={`shrink-0 rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                  : 'bg-[#0C1419] text-[#8CA0AB] border border-[#1E2E37] hover:text-white'
              }`}
            >{t('visual:sceneDirectorDock.all')}{activePlan.shots.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeCategoryFilter('impossible')}
              className={`shrink-0 inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                categoryFilter === 'impossible'
                  ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                  : 'bg-[#0C1419] text-[#38bdf8] border border-[#38bdf8]/35 hover:border-[#38bdf8]'
              }`}
            >
              <Sparkles className="w-3 h-3" />{t('visual:sceneDirectorDock.impossible')}{impossibleCount})
            </button>
            {SCENE_SHOT_CATEGORIES.filter((c) => c.id !== 'impossible').map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onChangeCategoryFilter(cat.id)}
                className={`shrink-0 rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  categoryFilter === cat.id
                    ? 'bg-[#172832] text-[#F1F5F6] border border-[#2BB3C0]/60'
                    : 'bg-[#0C1419] text-[#8CA0AB] border border-[#1E2E37] hover:text-white'
                }`}
              >
                {cat.shortLabel}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onCopyShotList && (
              <button
                type="button"
                data-testid="scene-shots-copy-list-btn"
                onClick={onCopyShotList}
                className="inline-flex items-center gap-1 rounded border border-[#1E2E37] bg-[#0C1419] hover:border-[#2BB3C0] px-2 py-1 text-[10px] font-medium text-[#D7E2E7] hover:text-white cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3 h-3 text-[#2BB3C0]" />
                <span className="hidden sm:inline">{t('visual:sceneDirectorDock.copyList')}</span>
              </button>
            )}
            <div className="flex items-center gap-1">
              {(['all', 1, 2] as const).map((fl) => (
                <button
                  key={String(fl)}
                  type="button"
                  onClick={() => onChangeFloorFilter(fl)}
                  className={`rounded px-2 py-0.5 text-[10px] font-mono transition-colors cursor-pointer ${
                    floorFilter === fl
                      ? 'bg-[#1A2B35] text-white border border-[#2BB3C0]/50'
                      : 'text-[#7D939E] hover:text-white border border-transparent'
                  }`}
                >
                  {fl === 'all' ? t('visual:auto.allF') : `F${fl}`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Horizontal Shot Strip */}
        {filteredShots.length === 0 ? (
          <div className="rounded-lg border border-[#1C2A33] bg-[#0B1217] p-4 text-center text-xs text-[#8CA0AB]">{t('visual:sceneDirectorDock.noShotsMatchThisFilter')}</div>
        ) : (
          <div className="flex items-stretch gap-2 overflow-x-auto pb-1 no-scrollbar">
            {filteredShots.map((shot) => {
              const zone = zoneMap.get(shot.zoneId);
              const isSel = selectedShot?.id === shot.id;
              return (
                <div
                  key={shot.id}
                  onClick={() => onSelectShotAndZone(shot.id, shot.zoneId)}
                  className={`shrink-0 w-[235px] sm:w-[260px] rounded-lg border p-2.5 transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
                    isSel
                      ? 'border-[#2BB3C0] bg-[#102028]'
                      : 'border-[#1B2A33] bg-[#0B1217] hover:border-[#2C424E]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleShotFilmed(shot.id);
                        }}
                        aria-label={t('visual:auto.toggleFilmedForShot', { v1: shot.shotCode })}
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          shot.filmed
                            ? 'bg-[#2BB3C0] border-[#2BB3C0] text-[#070B0E]'
                            : 'border-[#4D636F] text-transparent hover:border-[#2BB3C0]'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-[11px] font-bold text-[#7DE3ED] shrink-0">
                        [{shot.shotCode}]
                      </span>
                      <span
                        className={`text-xs font-semibold truncate ${
                          shot.filmed ? 'line-through text-[#6E8490]' : 'text-[#F1F5F6]'
                        }`}
                      >
                        {shot.title}
                      </span>
                    </div>
                    {activePlan.shots.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteShot(shot.id);
                        }}
                        aria-label={t('visual:auto.deleteShot', { v1: shot.shotCode })}
                        className="p-0.5 text-[#647A86] hover:text-[#F87171] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-[#9FB3BE] leading-snug line-clamp-2">
                    {shot.cameraPlacement}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#17232B] text-[10px] font-mono text-[#7D939E]">
                    <span className="truncate">
                      F{shot.floor} · {zone?.name.split('&')[0].trim() || t('visual:auto.zone')}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectShot(shot.id, shot.zoneId);
                      }}
                      className="text-[#38bdf8] hover:text-[#38bdf8] font-semibold uppercase tracking-wider shrink-0 cursor-pointer"
                    >{t('visual:sceneDirectorDock.frame')}</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (activeGroup === 'inspector' && activePlan && selectedShot) {
    return (
      <div className="flex flex-col sm:flex-row gap-3 items-start" data-testid="scene-dock-panel-inspector">
        {/* Compact 9:16 Framing Mockup / AI Concept Still */}
        <div className="w-[150px] sm:w-[168px] shrink-0 space-y-1.5 mx-auto sm:mx-0">
          <SceneShotFramingVisual
            shot={selectedShot}
            zoneName={zoneMap.get(selectedShot.zoneId)?.name || `Floor ${selectedShot.floor}`}
            vibe={activePlan.vibe}
            showAiStill={showAiStill}
          />
          <div className="flex items-center gap-1">
            {selectedShot.aiConceptImageDataUrl && (
              <button
                type="button"
                onClick={onToggleShowAiStill}
                className="flex-1 rounded border border-[#24353F] bg-[#0D1418] py-1 text-[10px] font-medium text-[#D7E2E7] hover:text-white cursor-pointer"
              >
                {showAiStill ? t('visual:auto.diagram') : t('visual:auto.aiStill')}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onGenerateConceptStill(
                  selectedShot,
                  selectedShot.aiConceptImageDataUrl ? { forceRefresh: true } : undefined
                )
              }
              disabled={generatingStillShotId === selectedShot.id}
              title={
                selectedShot.aiConceptImageDataUrl
                  ? t('visual:auto.reRunFreshAiConcept')
                  : t('visual:auto.generateAiConceptStill')
              }
              className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#2BB3C0] py-1 px-2 text-[10px] font-semibold text-[#070B0E] hover:bg-[#3CC8D6] disabled:opacity-50 cursor-pointer"
            >
              {generatingStillShotId === selectedShot.id ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <ImageIcon className="w-3 h-3" />
              )}
              <span>
                {generatingStillShotId === selectedShot.id
                  ? 'Rendering...'
                  : selectedShot.aiConceptImageDataUrl
                    ? t('visual:auto.regen')
                    : t('visual:auto.aiStill')}
              </span>
            </button>
          </div>
        </div>

        {/* Technical Cinematography Breakdown */}
        <div className="flex-1 min-w-0 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#18252E]">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]">{t('visual:sceneDirectorDock.shot')}{selectedShot.shotCode}] · {selectedShot.timecode} · {selectedShot.phase}
                {sceneReadiness && (
                  <span className="text-[#38bdf8] ml-1.5">· {sceneReadiness.statusLabel}</span>
                )}
              </div>
              <h3 className="text-sm font-semibold text-white truncate">{selectedShot.title}</h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onStepShot && activePlan.shots.length > 1 && (
                <div className="inline-flex items-center rounded border border-[#24353F] bg-[#0B1217] overflow-hidden">
                  <button
                    type="button"
                    data-testid="scene-inspector-prev-shot-btn"
                    aria-label={t('visual:sceneDirectorDock.previousShot')}
                    onClick={() => onStepShot(-1)}
                    className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[26px] flex items-center justify-center text-[#9FB3BE] hover:text-white hover:bg-[#132028] cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid="scene-inspector-next-shot-btn"
                    aria-label={t('visual:sceneDirectorDock.nextShot')}
                    onClick={() => onStepShot(1)}
                    className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[26px] flex items-center justify-center border-l border-[#24353F] text-[#9FB3BE] hover:text-white hover:bg-[#132028] cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {onDuplicateShot && (
                <button
                  type="button"
                  data-testid="scene-inspector-duplicate-shot-btn"
                  title={t('visual:sceneDirectorDock.duplicateShotAsAnAlternate')}
                  onClick={() => onDuplicateShot(selectedShot.id)}
                  className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 rounded border border-[#24353F] bg-[#0D1418] hover:border-[#2BB3C0] px-2 py-1 text-[11px] font-medium text-[#D7E2E7] hover:text-white cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-[#2BB3C0]" />
                  <span className="hidden sm:inline">{t('visual:sceneDirectorDock.dup')}</span>
                </button>
              )}
              {onCopyShotList && (
                <button
                  type="button"
                  data-testid="scene-inspector-copy-list-btn"
                  title={t('visual:sceneDirectorDock.copyFullSceneShotList')}
                  onClick={onCopyShotList}
                  className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 rounded border border-[#24353F] bg-[#0D1418] hover:border-[#38bdf8]/70 px-2 py-1 text-[11px] font-medium text-[#D7E2E7] hover:text-white cursor-pointer"
                >
                  <span className="hidden sm:inline">{t('visual:sceneDirectorDock.copyList')}</span>
                  <span className="sm:hidden">{t('visual:sceneDirectorDock.list')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleShotFilmed(selectedShot.id)}
                className={`min-h-[36px] sm:min-h-0 shrink-0 inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedShot.filmed
                    ? 'bg-[#2BB3C0] text-[#070B0E]'
                    : 'border border-[#2A3F4B] bg-[#0D1418] text-[#E2EBEE] hover:border-[#2BB3C0]'
                }`}
              >
                <Check className="w-3 h-3" />
                <span>{selectedShot.filmed ? t('visual:auto.filmed') : t('visual:auto.markFilmed')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div className="rounded border border-[#1A2932] bg-[#0B1217] p-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E] flex items-center gap-1">
                <Camera className="w-3 h-3 text-[#2BB3C0]" />{t('visual:sceneDirectorDock.cameraPlacement')}</span>
              <p className="text-[11px] text-[#E2EBEE] mt-0.5 leading-snug">
                {selectedShot.cameraPlacement}
              </p>
            </div>
            <div className="rounded border border-[#1A2932] bg-[#0B1217] p-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:sceneDirectorDock.lensFpsLighting')}</span>
              <p className="font-mono text-[11px] text-[#7DE3ED] mt-0.5">
                {selectedShot.lensAndSettings}
              </p>
              <p className="text-[11px] text-[#9FB3BE] mt-0.5 leading-snug">
                {selectedShot.lightingDirection}
              </p>
            </div>
            <div className="rounded border border-[#1A2932] bg-[#0B1217] p-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:sceneDirectorDock.foregroundImpossibleTrick')}</span>
              <p className="text-[11px] text-[#7dd3fc] mt-0.5 leading-snug">
                {selectedShot.foregroundTrick}
              </p>
            </div>
            <div className="rounded border border-[#1A2932] bg-[#0B1217] p-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:sceneDirectorDock.soloRigSoundCue')}</span>
              <p className="text-[11px] text-[#D7E2E7] mt-0.5 leading-snug">
                {selectedShot.soloRigTip}
              </p>
              <p className="text-[10px] text-[#8CA0AB] mt-0.5">{selectedShot.soundCue}</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <label
              htmlFor="scene-shot-overlay-input"
              className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E] shrink-0"
            >{t('visual:sceneDirectorDock.onScreenText')}</label>
            <input
              id="scene-shot-overlay-input"
              type="text"
              value={selectedShot.onScreenText || ''}
              onChange={(e) => onUpdateShotText(selectedShot.id, e.target.value)}
              placeholder={t('visual:sceneDirectorDock.eGZeroNoise')}
              className="flex-1 rounded border border-[#22333D] bg-[#070C10] px-2.5 py-1 text-xs text-white placeholder-[#5B727E] focus:border-[#2BB3C0] focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'director' && activePlan) {
    return (
      <div className="space-y-3" data-testid="scene-dock-panel-director">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E] shrink-0 mr-1">{t('visual:sceneDirectorDock.plans')}</span>
          {plans.map((p) => {
            const isSel = p.id === activePlan.id;
            return (
              <div
                key={p.id}
                className={`shrink-0 inline-flex items-center rounded border transition-colors ${
                  isSel
                    ? 'border-[#2BB3C0] bg-[#10242D] text-white'
                    : 'border-[#1E2E37] bg-[#0B1217] text-[#8CA0AB] hover:text-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectPlan(p)}
                  className="px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                >
                  {p.title} ({p.shots.length})
                </button>
                {plans.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeletePlan(p.id)}
                    aria-label={t('visual:auto.delete2', { v1: p.title })}
                    className="pr-1.5 text-[#6D838F] hover:text-[#F87171] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="rounded-lg border border-[#1B2A33] bg-[#0B1217] p-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[#7DE3ED]">{t('visual:sceneDirectorDock.visualStoryArc')}</p>
            <p className="text-[11px] text-[#D7E2E7] mt-1 leading-relaxed">
              {activePlan.visualStoryArc}
            </p>
          </div>
          <div className="rounded-lg border border-[#1B2A33] bg-[#0B1217] p-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:sceneDirectorDock.lighting')}{activeVibeShortLabel}
            </p>
            <p className="text-[11px] text-[#D7E2E7] mt-1 leading-relaxed">
              {activePlan.lightingBlueprint}
            </p>
          </div>
          <div className="rounded-lg border border-[#1B2A33] bg-[#0B1217] p-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[#8CA0AB]">{t('visual:sceneDirectorDock.soloShootFlow')}{activePlan.shots.length}{' '}{t('visual:sceneDirectorDock.shots')}{' '}{impossibleCount}{t('visual:sceneDirectorDock.impossible2')}</p>
            <p className="text-[11px] text-[#D7E2E7] mt-1 leading-relaxed">
              {activePlan.directorNotes}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'ai') {
    return (
      <div className="space-y-3" data-testid="scene-generator-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {WORKOUT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectWorkoutPreset(preset.id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  workoutPreset === preset.id
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                    : 'bg-[#0C1419] text-[#8CA0AB] border border-[#1E2E37] hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 text-[11px] text-[#8CA0AB]">
            <span className="font-mono text-[10px] uppercase">{t('visual:sceneDirectorDock.length')}</span>
            {[30, 45, 60, 90].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onChangeTargetDuration(sec)}
                className={`rounded px-2 py-0.5 font-mono text-[11px] tabular-nums cursor-pointer ${
                  targetDuration === sec
                    ? 'bg-white text-[#070B0E] font-semibold'
                    : 'border border-[#1E2E37] text-[#8CA0AB] hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {exercises.map((ex) => (
            <span
              key={ex}
              className="inline-flex items-center gap-1 rounded border border-[#243742] bg-[#0D171D] px-2 py-0.5 text-[11px] text-[#E2EBEE]"
            >
              <span>{ex}</span>
              <button
                type="button"
                onClick={() => onRemoveExercise(ex)}
                className="text-[#7D939E] hover:text-white cursor-pointer"
                aria-label={t('visual:auto.remove', { v1: ex })}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              value={newExerciseText}
              onChange={(e) => onChangeNewExerciseText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddExercise();
                }
              }}
              placeholder={t('visual:sceneDirectorDock.addExercise')}
              className="rounded border border-[#22333D] bg-[#070C10] px-2 py-0.5 text-[11px] text-white placeholder-[#5B727E] focus:border-[#2BB3C0] focus:outline-none w-32"
            />
            <button
              type="button"
              onClick={onAddExercise}
              className="rounded border border-[#243742] bg-[#101C23] px-2 py-0.5 text-[11px] font-medium text-white hover:border-[#2BB3C0] cursor-pointer"
            >{t('visual:sceneDirectorDock.add')}</button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {SCENE_VIBES.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => onChangeVibe(v.id)}
              className={`shrink-0 rounded border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                vibe === v.id
                  ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-white'
                  : 'border-[#1E2E37] bg-[#0B1217] text-[#8CA0AB] hover:text-white'
              }`}
            >
              <div className="text-[11px] font-semibold">{v.label}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={directorPromptNote}
            onChange={(e) => onChangeDirectorPromptNote(e.target.value)}
            placeholder={t('visual:sceneDirectorDock.optionalDirectorNoteEG')}
            className="flex-1 rounded border border-[#22333D] bg-[#070C10] px-2.5 py-1.5 text-xs text-white placeholder-[#5B727E] focus:border-[#2BB3C0] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onGenerateScenePlan()}
            disabled={isGeneratingPlan}
            className="inline-flex items-center justify-center gap-1.5 rounded bg-[#38bdf8] hover:bg-[#38bdf8] px-4 py-1.5 text-xs font-semibold text-[#070B0E] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {isGeneratingPlan ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {isGeneratingPlan ? t('visual:auto.directingShots') : t('visual:auto.generateAToZScene')}
            </span>
          </button>
          {activePlan && (
            <button
              type="button"
              data-testid="scene-plan-rerun-fresh-btn"
              disabled={isGeneratingPlan}
              title={t('visual:sceneDirectorDock.reRunFreshScenePlan')}
              aria-label={t('visual:sceneDirectorDock.reRunFreshScenePlan2')}
              onClick={() => onGenerateScenePlan({ forceRefresh: true })}
              className="inline-flex items-center justify-center gap-1 rounded border border-[#24353F] hover:border-[#2BB3C0] bg-[#0B1217] px-3 py-1.5 text-xs font-medium text-[#D7E2E7] hover:text-white disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#2BB3C0]" />
              <span>{t('visual:sceneDirectorDock.reRunFresh')}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (activeGroup === 'location') {
    return (
      <div className="space-y-2.5" data-testid="scene-dock-panel-location">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
            <div className="w-48 min-w-0">
              <ObsidianSelect
                size="sm"
                ariaLabel={t('visual:ariaLabels.selectFilmedLocationInDock')}
                value={activeLocation.id}
                onChange={onSelectLocationId}
                options={locations.map((loc) => ({
                  value: loc.id,
                  label: `${loc.name} (${loc.zones.length} zones)`,
                }))}
              />
            </div>
            {!activeLocation.isDefaultGym && locations.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteLocation(activeLocation.id)}
                className="ml-1 p-0.5 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                title={t('visual:sceneDirectorDock.deleteCustomLocation')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenScannerModal}
            className="inline-flex items-center gap-1 rounded bg-[#2BB3C0] hover:bg-[#3CC8D6] px-2.5 py-1 text-xs font-semibold text-[#070B0E] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('visual:sceneDirectorDock.scanNewLocation')}</span>
          </button>

          {activeLocation.referenceVideoUrl && (
            <button
              type="button"
              onClick={onOpenWalkthroughModal}
              className="inline-flex items-center gap-1 rounded border border-[#24353F] bg-[#0D1418] px-2.5 py-1 text-xs font-medium text-[#D7E2E7] hover:text-white cursor-pointer"
            >
              <Video className="w-3.5 h-3.5 text-[#2BB3C0]" />
              <span>{t('visual:sceneDirectorDock.walkthroughClip')}</span>
            </button>
          )}

          {onLoadRoomPreset && (
            <div className="flex flex-wrap items-center gap-1 ml-auto">
              {BUILT_IN_STUDIO_ROOM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`room-preset-${preset.id}`}
                  onClick={() => onLoadRoomPreset(preset)}
                  className={`px-2 py-1 text-[10px] font-mono rounded border cursor-pointer ${
                    activeLocation.id === preset.id
                      ? 'bg-[#12222B] text-[#7DE3ED] border-[#2BB3C0]'
                      : 'bg-[#080D11] text-[#9BB0BA] border-[#1F2E36] hover:border-[#2BB3C0] hover:text-white'
                  }`}
                >
                  + {preset.name.split('(')[0].trim()}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Clickable Zones + Quick Pin Shot */}
        <div className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {activeLocation.zones.map((z) => {
            const isSel = z.id === selectedZoneId;
            return (
              <div
                key={z.id}
                className={`shrink-0 rounded border px-2.5 py-1.5 flex items-center gap-2 ${
                  isSel
                    ? 'border-[#2BB3C0] bg-[#10242D] text-white'
                    : 'border-[#1B2A33] bg-[#0B1217] text-[#C8D6DD]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectZoneId(isSel ? null : z.id)}
                  className="text-left text-[11px] font-medium cursor-pointer"
                >
                  <span className="font-mono text-[10px] text-[#7DE3ED] mr-1">F{z.floor}</span>
                  <span>{z.name.split('&')[0].trim()}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddShotInZone(z)}
                  title={t('visual:auto.pinNewShotIn', { v1: z.name })}
                  className="inline-flex items-center gap-0.5 rounded bg-[#162730] hover:bg-[#2BB3C0] hover:text-[#070B0E] px-1.5 py-0.5 text-[10px] font-semibold text-[#7DE3ED] transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />{t('visual:sceneDirectorDock.pin')}</button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (activeGroup === 'export' && activePlan) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="scene-dock-panel-export">
        <button
          type="button"
          onClick={onOpenChecklistModal}
          className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-[#243742] bg-[#0D171D] hover:border-[#2BB3C0] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          <CheckSquare className="w-4 h-4 text-[#2BB3C0]" />
          <span className="tabular-nums">{t('visual:sceneDirectorDock.onSetChecklist')}{filmedCount}/{activePlan.shots.length})
          </span>
        </button>

        {onCopyShotList && (
          <button
            type="button"
            data-testid="scene-export-copy-list-btn"
            onClick={onCopyShotList}
            className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-[#243742] bg-[#0D171D] hover:border-[#2BB3C0] px-3 py-2 text-xs font-semibold text-[#7DE3ED] cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>{t('visual:sceneDirectorDock.copyShotList')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onSendToStoryboard(activePlan, activeLocation)}
          className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-[#243742] bg-[#0D171D] hover:border-[#38bdf8] px-3 py-2 text-xs font-semibold text-[#E2EBEE] cursor-pointer"
        >
          <Layers className="w-4 h-4 text-[#38bdf8]" />
          <span>{t('visual:sceneDirectorDock.sendToStoryboard')}</span>
        </button>

        <button
          type="button"
          onClick={() => onSendToScript(activePlan, activeLocation)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#38bdf8] px-3.5 py-2 text-xs font-semibold text-[#070B0E] cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>{t('visual:sceneDirectorDock.sendToScriptWriter')}</span>
        </button>

        {activeLocation.referenceVideoUrl && (
          <button
            type="button"
            onClick={onOpenWalkthroughModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#243742] bg-[#0D171D] px-3 py-2 text-xs font-medium text-[#9FB3BE] hover:text-white cursor-pointer"
          >
            <Film className="w-4 h-4" />
            <span>{t('visual:sceneDirectorDock.watchWalkthrough')}</span>
          </button>
        )}
      </div>
    );
  }

  if (
    !activePlan &&
    (activeGroup === 'inspector' || activeGroup === 'director' || activeGroup === 'export')
  ) {
    return renderEmptyLocationPlanState(activeGroup);
  }

  return null;
};
