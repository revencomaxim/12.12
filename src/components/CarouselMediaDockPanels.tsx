import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Camera,
  Check,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderArchive,
  History,
  LayoutGrid,
  Loader2,
  RotateCcw,
  ScanSearch,
  Smartphone,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  CarouselAspectRatio,
  CarouselBadgeCorner,
  CarouselBadgeKind,
  CarouselOverlayEffects,
  CarouselSlideDesign,
  CarouselStyleReference,
  CarouselTextLayer,
} from '../utils/carouselPhotoUtils';
import {
  CarouselDisplacementPreset,
  resolveOverlayEffects,
} from '../utils/carouselDisplacementUtils';
import { CAROUSEL_BADGE_PRESETS } from '../utils/carouselFeaturesUtils';
import { CarouselSlideLayoutBlueprint } from '../utils/carouselSlideLayouts';
import { CarouselDeck } from '../utils/carouselUtils';
import { ImageToolsToolbar } from './ImageToolsToolbar';
import { EffectsIntensityPanel } from './EffectsIntensityPanel';
import { SlideLayoutLibraryPanel } from './SlideLayoutLibraryPanel';
import { ColorDnaLutPanel } from './ColorDnaLutPanel';
import type { ColorDnaProfile } from '../utils/colorLutUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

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

export interface CarouselMediaDockPanelsProps {
  activeGroup: 'visual' | 'layout' | 'ai' | 'export';
  deck: CarouselDeck;
  safeSlideIdx: number;
  aspectRatio: CarouselAspectRatio;
  activeDesign: CarouselSlideDesign;
  activeLayer: CarouselTextLayer | undefined;
  activePhotoUrl: string | null;
  isPhotoPanMode: boolean;
  onTogglePhotoPanMode: () => void;
  onUpdateActiveDesign: (updater: (prev: CarouselSlideDesign) => CarouselSlideDesign) => void;
  onUpdateActiveLayer: (patch: Partial<CarouselTextLayer>) => void;
  onNudgePhotoPan: (dx: number, dy: number) => void;
  onApplyDisplacementPreset: (preset: CarouselDisplacementPreset) => void;
  onApplyOverlayEffectsToAllSlides: (effects: CarouselOverlayEffects) => void;
  onRequestUploadPhoto: () => void;
  onAddBadge: (kind: CarouselBadgeKind) => void;
  onUpdateBadge: (id: string, patch: { label?: string; corner?: CarouselBadgeCorner }) => void;
  onRemoveBadge: (id: string) => void;
  favoriteStylePresetIds: string[];
  onToggleFavoriteStylePreset: (id: string) => void;
  onApplySlideLayout: (layout: CarouselSlideLayoutBlueprint, scope?: 'current' | 'all', preserveCopy?: boolean) => void;
  showSafeZones: boolean;
  onToggleSafeZones: () => void;
  onAutoFixVisibility: () => void;
  onQuickFixActiveLayout: () => void;
  activeLayoutIssueCount: number;
  copyMode: 'from-photos' | 'use-deck';
  onChangeCopyMode: (m: 'from-photos' | 'use-deck') => void;
  topicBrief: string;
  onChangeTopicBrief: (v: string) => void;
  selectedFontRefId: string;
  onChangeSelectedFontRefId: (v: string) => void;
  selectedVisualRefId: string;
  onChangeSelectedVisualRefId: (v: string) => void;
  fontReferences: CarouselStyleReference[];
  visualReferences: CarouselStyleReference[];
  allReferencesCount: number;
  isDesigningAi: boolean;
  isAuditingLayout: boolean;
  isRunningSmartLayout: boolean;
  onRunAiAutoDesign: () => void;
  onSmartLayout: (scope: 'active' | 'all') => void;
  onRunAiLayoutAudit: (scope: 'active' | 'all') => void;
  onOpenVaultModal: () => void;
  onOpenHookVariantsModal: () => void;
  onResetToAi: () => void;
  layoutAuditReport: {
    summary: string;
    slides: Array<{
      slideNumber: number;
      status: string;
      hasOverlap: boolean;
      visualOverlap: boolean;
      safeMarginViolation: boolean;
      orientationOk: boolean;
      issues: string[];
      layerFixes: unknown[];
    }>;
  } | null;
  onCloseLayoutAuditReport: () => void;
  onApplyAiAuditFixes: () => void;
  onNavigateToSlide: (idx: number) => void;
  onChangeAspectRatio: (ratio: CarouselAspectRatio) => void;
  onOpenIgPreviewModal: () => void;
  onOpenSnapshotsModal: () => void;
  onQuickSnapshot: () => void;
  snapshotSavedPulse: boolean;
  isExportingSingle: boolean;
  isExportingZip: boolean;
  isExportingReelVideo?: boolean;
  reelExportProgress?: number;
  activeColorDnaName?: string | null;
  onApplyColorDna?: (dna: ColorDnaProfile, scope: 'slide' | 'deck') => void;
  onExportActivePng: () => void;
  onExportAllZip: () => void;
  onExportReelVideo?: (transition: 'crossfade' | 'slide' | 'zoom') => void;
}

export const CarouselMediaDockPanels: React.FC<CarouselMediaDockPanelsProps> = ({
  activeGroup,
  deck,
  safeSlideIdx,
  aspectRatio,
  activeDesign,
  activeLayer,
  activePhotoUrl,
  isPhotoPanMode,
  onTogglePhotoPanMode,
  onUpdateActiveDesign,
  onUpdateActiveLayer,
  onNudgePhotoPan,
  onApplyDisplacementPreset,
  onApplyOverlayEffectsToAllSlides,
  onRequestUploadPhoto,
  onAddBadge,
  onUpdateBadge,
  onRemoveBadge,
  favoriteStylePresetIds,
  onToggleFavoriteStylePreset,
  onApplySlideLayout,
  showSafeZones,
  onToggleSafeZones,
  onAutoFixVisibility,
  onQuickFixActiveLayout,
  activeLayoutIssueCount,
  copyMode,
  onChangeCopyMode,
  topicBrief,
  onChangeTopicBrief,
  selectedFontRefId,
  onChangeSelectedFontRefId,
  selectedVisualRefId,
  onChangeSelectedVisualRefId,
  fontReferences,
  visualReferences,
  allReferencesCount,
  isDesigningAi,
  isAuditingLayout,
  isRunningSmartLayout,
  onRunAiAutoDesign,
  onSmartLayout,
  onRunAiLayoutAudit,
  onOpenVaultModal,
  onOpenHookVariantsModal,
  onResetToAi,
  layoutAuditReport,
  onCloseLayoutAuditReport,
  onApplyAiAuditFixes,
  onNavigateToSlide,
  onChangeAspectRatio,
  onOpenIgPreviewModal,
  onOpenSnapshotsModal,
  onQuickSnapshot,
  snapshotSavedPulse,
  isExportingSingle,
  isExportingZip,
  isExportingReelVideo = false,
  reelExportProgress = 0,
  activeColorDnaName = null,
  onApplyColorDna,
  onExportActivePng,
  onExportAllZip,
  onExportReelVideo,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [reelTransition, setReelTransition] = React.useState<'crossfade' | 'slide' | 'zoom'>('crossfade');
  if (activeGroup === 'visual') {
    return (
      <div className="space-y-4" data-testid="carousel-compartment-visual">
        {/* Section 1: Photo Framing, Zoom, Pan, Tone & Contrast Scrim */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7">
            <ImageToolsToolbar
              design={activeDesign}
              hasPhoto={Boolean(activePhotoUrl)}
              isPhotoPanMode={isPhotoPanMode && Boolean(activePhotoUrl)}
              onTogglePhotoPanMode={onTogglePhotoPanMode}
              onUpdateDesign={onUpdateActiveDesign}
              onNudgePan={onNudgePhotoPan}
              onRequestUploadPhoto={onRequestUploadPhoto}
            />
          </div>

          {/* Photo Contrast Scrim & Mid-Fade */}
          <div className="lg:col-span-5 p-2.5 rounded-md bg-[#080D11] border border-[#1A2830] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#A2B3BC]">{t('visual:carouselMedia.contrastScrimAmpMidFade')}</span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8CA0AB] cursor-pointer">{t('visual:carouselMedia.tint')}<input
                  type="color"
                  data-testid="scrim-color-picker"
                  aria-label={t('visual:carouselMedia.scrimColor')}
                  value={activeDesign.scrim.color}
                  onChange={(e) =>
                    onUpdateActiveDesign((prev) => ({
                      ...prev,
                      scrim: { ...prev.scrim, color: e.target.value },
                    }))
                  }
                  className="w-5 h-5 rounded border border-[#24353F] bg-transparent cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'none', label: 'None' },
                  { id: 'bottom', label: 'Bottom' },
                  { id: 'top', label: 'Top' },
                  { id: 'vignette', label: 'Vignette' },
                  { id: 'full', label: 'Full' },
                  { id: 'mid-fade-bottom', label: 'Mid ↓' },
                  { id: 'mid-fade-top', label: 'Mid ↑' },
                  { id: 'mid-split-bottom', label: 'Split' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`scrim-type-btn-${item.id}`}
                  onClick={() =>
                    onUpdateActiveDesign((prev) => {
                      const nextDir =
                        item.id === 'top' || item.id === 'mid-fade-top'
                          ? 'top'
                          : item.id === 'vignette'
                            ? 'center'
                            : 'bottom';
                      const currentFx = resolveOverlayEffects(prev);
                      return {
                        ...prev,
                        scrim: {
                          ...prev.scrim,
                          type: item.id,
                          opacity:
                            item.id !== 'none' && prev.scrim.opacity < 0.2
                              ? item.id.startsWith('mid-')
                                ? 0.96
                                : 0.48
                              : prev.scrim.opacity,
                        },
                        ...(prev.overlayEffects
                          ? { overlayEffects: { ...currentFx, direction: nextDir } }
                          : {}),
                      };
                    })
                  }
                  className={`py-1 px-1 text-[10px] rounded border cursor-pointer whitespace-nowrap truncate ${
                    activeDesign.scrim.type === item.id
                      ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                      : 'bg-[#111215] text-[#8a8f98] border-[#191a1f] hover:text-[#f7f8f8]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-[#8a8f98] mb-1">
                <span>{t('visual:carouselMedia.scrimStrength')}</span>
                <span className="font-mono tabular-nums text-[#f7f8f8]">
                  {Math.round(activeDesign.scrim.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label={t('visual:carouselMedia.scrimOpacity')}
                min={0}
                max={1}
                step={0.02}
                value={activeDesign.scrim.opacity}
                onChange={(e) =>
                  onUpdateActiveDesign((prev) => ({
                    ...prev,
                    scrim: { ...prev.scrim, opacity: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[#ffffff]"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Displacement Presets, Color DNA LUT, Analog Film Grain & Badges */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-[#1A2830]">
          <div className="lg:col-span-7">
            <EffectsIntensityPanel
              design={activeDesign}
              onUpdateDesign={onUpdateActiveDesign}
              onApplyPreset={onApplyDisplacementPreset}
              onApplyEffectsToAllSlides={onApplyOverlayEffectsToAllSlides}
            />
          </div>

          <div className="lg:col-span-5 space-y-3">
            {/* Film Stock Emulation & Color DNA -> .cube 3D LUT */}
            {onApplyColorDna && (
              <ColorDnaLutPanel
                onApplyColorDna={onApplyColorDna}
                activeDnaName={activeColorDnaName}
              />
            )}

            {/* Film Grain */}
            <div className="p-2.5 rounded-md bg-[#080D11] border border-[#1A2830] space-y-1.5">
              <div className="flex justify-between text-[11px] text-[#A2B3BC]">
                <span className="font-semibold">{t('visual:carouselMedia.analogFilmGrain')}</span>
                <span className="font-mono tabular-nums text-[#D7E2E7]">
                  {Math.round((activeDesign.filmGrain ?? 0) * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label={t('visual:carouselMedia.filmGrainStrength')}
                min={0}
                max={0.35}
                step={0.02}
                value={activeDesign.filmGrain ?? 0}
                onChange={(e) =>
                  onUpdateActiveDesign((prev) => ({
                    ...prev,
                    filmGrain: Number(e.target.value),
                  }))
                }
                className="w-full accent-[#ffffff]"
              />
            </div>

            {/* Visual Badges & Progress Indicators */}
            <div className="p-2.5 rounded-md bg-[#111215] border border-[#191a1f] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#d0d6e0]">{t('visual:carouselMedia.badgesAmpProgressIndicators')}</span>
                <span className="font-mono text-[10px] text-[#8a8f98]">
                  {(activeDesign.badges ?? []).length}/4
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CAROUSEL_BADGE_PRESETS.map((preset) => {
                  const exists = (activeDesign.badges ?? []).some((b) => b.kind === preset.kind);
                  return (
                    <button
                      key={preset.kind}
                      type="button"
                      data-testid={`badge-preset-${preset.kind}`}
                      disabled={exists || (activeDesign.badges ?? []).length >= 4}
                      onClick={() => onAddBadge(preset.kind)}
                      className={`px-2 py-1 text-[10px] font-mono rounded border cursor-pointer disabled:opacity-45 ${
                        exists
                          ? 'bg-[#191a1f] text-[#f7f8f8] border-white/30'
                          : 'bg-[#08090a] text-[#d0d6e0] border-[#191a1f] hover:border-white/30'
                      }`}
                    >
                      {exists ? `✓ ${preset.buttonLabel}` : `+ ${preset.buttonLabel}`}
                    </button>
                  );
                })}
              </div>

              {(activeDesign.badges ?? []).length > 0 && (
                <div className="space-y-1">
                  {(activeDesign.badges ?? []).map((badge) => (
                    <div
                      key={badge.id}
                      className="flex items-center gap-1.5 p-1 rounded bg-[#0D1418] border border-[#1E2E37]"
                    >
                      <input
                        type="text"
                        aria-label={t('visual:auto.badgeTextFor', { v1: badge.kind })}
                        value={badge.label}
                        disabled={badge.kind === 'progress-dots'}
                        onChange={(e) => onUpdateBadge(badge.id, { label: e.target.value })}
                        className="flex-1 min-w-0 px-2 py-0.5 text-[11px] font-mono text-[#F1F5F6] bg-[#080D11] border border-[#24353F] rounded disabled:opacity-50"
                      />
                      <div className="w-[72px] shrink-0">
                        <ObsidianSelect
                          size="sm"
                          ariaLabel={`Badge corner for ${badge.kind}`}
                          value={badge.corner}
                          onChange={(val) =>
                            onUpdateBadge(badge.id, {
                              corner: val as CarouselBadgeCorner,
                            })
                          }
                          options={[
                            { value: 'top-left', label: 'TL' },
                            { value: 'top-right', label: 'TR' },
                            { value: 'bottom-left', label: 'BL' },
                            { value: 'bottom-right', label: 'BR' },
                          ]}
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={t('visual:auto.removeBadge', { v1: badge.kind })}
                        onClick={() => onRemoveBadge(badge.id)}
                        className="p-0.5 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'layout') {
    return (
      <div className="space-y-3" data-testid="carousel-compartment-layout">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left: Precision Placement, 9-Point Snap, Nudge & Quick Fixes */}
          {activeLayer && (
            <div className="lg:col-span-5 p-2.5 rounded-md bg-[#080D11] border border-[#1A2830] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#F1F5F6]">{t('visual:carouselMedia.positionAmpSnap')}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onAutoFixVisibility}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-[#f7f8f8] bg-[#111215] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3 text-[#d0d6e0]" />{t('visual:carouselMedia.visibility')}</button>
                  <button
                    type="button"
                    onClick={onToggleSafeZones}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded border cursor-pointer ${
                      showSafeZones
                        ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                        : 'bg-[#111215] text-[#8a8f98] border-[#191a1f]'
                    }`}
                  >
                    {showSafeZones ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}{t('visual:carouselMedia.guides')}</button>
                  {activeLayoutIssueCount > 0 && (
                    <button
                      type="button"
                      onClick={onQuickFixActiveLayout}
                      className="px-2 py-0.5 text-[10px] font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded cursor-pointer"
                    >{t('visual:carouselMedia.fix')}{activeLayoutIssueCount})
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-start gap-4">
                <div className="grid grid-cols-3 gap-1 w-24">
                  <div />
                  <button
                    type="button"
                    aria-label={t('visual:carouselMedia.moveTextUp')}
                    onClick={() => onUpdateActiveLayer({ y: Math.max(6, activeLayer.y - 2) })}
                    className="p-1.5 flex items-center justify-center bg-[#111215] border border-[#191a1f] rounded text-[#f7f8f8] cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <div />
                  <button
                    type="button"
                    aria-label={t('visual:carouselMedia.moveTextLeft')}
                    onClick={() => onUpdateActiveLayer({ x: Math.max(6, activeLayer.x - 2) })}
                    className="p-1.5 flex items-center justify-center bg-[#111215] border border-[#191a1f] rounded text-[#f7f8f8] cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('visual:carouselMedia.centerText')}
                    onClick={() => onUpdateActiveLayer({ x: 50, y: 50 })}
                    className="p-1.5 flex items-center justify-center text-[9px] font-mono bg-[#191a1f] border border-white/20 rounded text-[#f7f8f8] cursor-pointer"
                  >
                    50
                  </button>
                  <button
                    type="button"
                    aria-label={t('visual:carouselMedia.moveTextRight')}
                    onClick={() => onUpdateActiveLayer({ x: Math.min(94, activeLayer.x + 2) })}
                    className="p-1.5 flex items-center justify-center bg-[#111215] border border-[#191a1f] rounded text-[#f7f8f8] cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  <div />
                  <button
                    type="button"
                    aria-label={t('visual:carouselMedia.moveTextDown')}
                    onClick={() => onUpdateActiveLayer({ y: Math.min(94, activeLayer.y + 2) })}
                    className="p-1.5 flex items-center justify-center bg-[#111215] border border-[#191a1f] rounded text-[#f7f8f8] cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <div />
                </div>

                <div className="grid grid-cols-3 gap-1 w-24">
                  {ANCHOR_POINTS.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      title={pt.label}
                      aria-label={t('visual:auto.snapTo', { v1: pt.label })}
                      onClick={() =>
                        onUpdateActiveLayer({
                          x: pt.x,
                          y: pt.y,
                          align: ANCHOR_ALIGN[pt.id],
                        })
                      }
                      className="h-6 flex items-center justify-center bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#8a8f98]" />
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-w-[140px] grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-[10px] text-[#8a8f98]">
                      <span>X</span>
                      <span className="font-mono">{Math.round(activeLayer.x)}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('visual:carouselMedia.horizontalXPosition')}
                      min={6}
                      max={94}
                      value={activeLayer.x}
                      onChange={(e) => onUpdateActiveLayer({ x: Number(e.target.value) })}
                      className="w-full accent-[#ffffff]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-[#8a8f98]">
                      <span>Y</span>
                      <span className="font-mono">{Math.round(activeLayer.y)}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('visual:carouselMedia.verticalYPosition')}
                      min={6}
                      max={94}
                      value={activeLayer.y}
                      onChange={(e) => onUpdateActiveLayer({ y: Number(e.target.value) })}
                      className="w-full accent-[#ffffff]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-[#8a8f98]">
                      <span>{t('visual:carouselMedia.width')}</span>
                      <span className="font-mono">{activeLayer.maxWidth}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('visual:carouselMedia.textMaxWidth')}
                      min={28}
                      max={92}
                      step={2}
                      value={activeLayer.maxWidth}
                      onChange={(e) => onUpdateActiveLayer({ maxWidth: Number(e.target.value) })}
                      className="w-full accent-[#ffffff]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-[#8a8f98]">
                      <span>{t('visual:carouselMedia.tilt')}</span>
                      <span className="font-mono">{activeLayer.rotation}°</span>
                    </div>
                    <input
                      type="range"
                      aria-label={t('visual:carouselMedia.textRotation')}
                      min={-15}
                      max={15}
                      step={1}
                      value={activeLayer.rotation}
                      onChange={(e) => onUpdateActiveLayer({ rotation: Number(e.target.value) })}
                      className="w-full accent-[#ffffff]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Right: Pre-Designed Slide Layout Library */}
          <div className="lg:col-span-7">
            <SlideLayoutLibraryPanel
              appliedPresetId={activeDesign.appliedPresetId}
              activeSlideNumber={deck.slides[safeSlideIdx]?.slideNumber ?? safeSlideIdx + 1}
              totalSlides={deck.slides.length}
              favoriteIds={favoriteStylePresetIds}
              onToggleFavorite={onToggleFavoriteStylePreset}
              onApplyLayout={onApplySlideLayout}
            />
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'ai') {
    return (
      <div className="space-y-2.5" data-testid="carousel-compartment-ai">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded border border-[#24353F] bg-[#080D11] p-0.5 shrink-0"
            role="group"
            aria-label={t('visual:carouselMedia.aiCopySourceMode')}
          >
            <button
              type="button"
              onClick={() => onChangeCopyMode('from-photos')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                copyMode === 'from-photos'
                  ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                  : 'text-[#7D939E] hover:text-[#D7E2E7]'
              }`}
            >{t('visual:carouselMedia.writeFromPhotos')}</button>
            <button
              type="button"
              onClick={() => onChangeCopyMode('use-deck')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                copyMode === 'use-deck'
                  ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                  : 'text-[#7D939E] hover:text-[#D7E2E7]'
              }`}
            >{t('visual:carouselMedia.useDeckCopy')}</button>
          </div>

          <input
            type="text"
            aria-label={t('visual:carouselMedia.optionalAiStoryOrVibe')}
            value={topicBrief}
            onChange={(e) => onChangeTopicBrief(e.target.value)}
            placeholder={
              copyMode === 'from-photos'
                ? t('visual:auto.optionalTopicVibeEG')
                : t('visual:auto.optionalVisualMoodNoteFor')
            }
            className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs text-[#f7f8f8] placeholder:text-[#6b7280] bg-[#08090a] border border-[#191a1f] rounded focus:outline-none focus:border-white/40"
          />

          <div className="w-40 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={t('visual:ariaLabels.fontReferencePreset')}
              value={selectedFontRefId}
              onChange={onChangeSelectedFontRefId}
              options={[
                { value: 'auto', label: 'Font Ref: Auto' },
                ...fontReferences.map((r) => ({
                  value: r.id,
                  label: `Font: ${r.name}`,
                })),
              ]}
            />
          </div>

          <div className="w-40 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={t('visual:ariaLabels.visualStyleReferencePreset')}
              value={selectedVisualRefId}
              onChange={onChangeSelectedVisualRefId}
              options={[
                { value: 'auto', label: 'Visual Ref: Auto' },
                ...visualReferences.map((r) => ({
                  value: r.id,
                  label: `Visual: ${r.name}`,
                })),
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isDesigningAi}
            onClick={onRunAiAutoDesign}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] focus-visible:outline-2 focus-visible:outline-white/70 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {isDesigningAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {isDesigningAi ? t('visual:auto.analyzingPhotos') : t('visual:auto.aiAutoDesignSlides')}
          </button>

          <button
            type="button"
            data-testid="smart-layout-slide-btn"
            disabled={isRunningSmartLayout || isAuditingLayout}
            onClick={() => onSmartLayout('active')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] focus-visible:outline-2 focus-visible:outline-white/70 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {isRunningSmartLayout ? <Loader2 className="w-3 h-3 animate-spin" /> : <LayoutGrid className="w-3 h-3" />}{t('visual:carouselMedia.smartLayoutSlide')}</button>

          <button
            type="button"
            data-testid="smart-layout-deck-btn"
            disabled={isRunningSmartLayout || isAuditingLayout}
            onClick={() => onSmartLayout('all')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#f7f8f8] bg-[#191a1f] hover:bg-[#23252d] border border-white/20 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <LayoutGrid className="w-3 h-3 text-[#d0d6e0]" />{t('visual:carouselMedia.smartLayoutDeck')}</button>

          <button
            type="button"
            data-testid="ai-review-current-slide-btn"
            disabled={isAuditingLayout || isRunningSmartLayout}
            onClick={() => onRunAiLayoutAudit('active')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#f7f8f8] bg-[#111215] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <ScanSearch className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.aiReviewSlide')}</button>

          <button
            type="button"
            disabled={isAuditingLayout || isRunningSmartLayout}
            onClick={() => onRunAiLayoutAudit('all')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#f7f8f8] bg-[#111215] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <ScanSearch className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.aiReviewDeck')}</button>

          <button
            type="button"
            data-testid="open-hook-variants-btn"
            onClick={onOpenHookVariantsModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#f7f8f8] bg-[#111215] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer whitespace-nowrap transition-colors"
          >
            <Wand2 className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.hookAB')}</button>

          <button
            type="button"
            onClick={onOpenVaultModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#d0d6e0] bg-[#111215] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer whitespace-nowrap transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.styleVault')}{allReferencesCount})
          </button>

          {activeDesign.aiSnapshot && (
            <button
              type="button"
              onClick={onResetToAi}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#8a8f98] hover:text-[#f7f8f8] bg-[#08090a] border border-[#191a1f] rounded cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />{t('visual:carouselMedia.resetAi')}</button>
          )}
        </div>

        {layoutAuditReport && (
          <div
            data-testid="ai-layout-audit-panel"
            className="p-2.5 rounded bg-[#111215] border border-white/15 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs text-[#f7f8f8] leading-snug">{layoutAuditReport.summary}</div>
              <button
                type="button"
                aria-label={t('visual:carouselMedia.closeAiLayoutAuditReport')}
                onClick={onCloseLayoutAuditReport}
                className="p-0.5 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {layoutAuditReport.slides.map((s) => {
                const isClean =
                  s.status === 'clean' &&
                  !s.hasOverlap &&
                  !s.visualOverlap &&
                  !s.safeMarginViolation &&
                  s.orientationOk;
                return (
                  <button
                    key={s.slideNumber}
                    type="button"
                    onClick={() => onNavigateToSlide(s.slideNumber - 1)}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded border cursor-pointer ${
                      isClean
                        ? 'bg-[#0C201B] text-[#6EE7B7] border-[#10B981]/40'
                        : 'bg-[#2C1417] text-[#FCA5A5] border-[#F87171]/50'
                    }`}
                  >
                    S{String(s.slideNumber).padStart(2, '0')} · {isClean ? t('visual:photoCarousel.clean') : t('visual:auto.issue')}
                  </button>
                );
              })}
              {layoutAuditReport.slides.some(
                (s) =>
                  s.hasOverlap ||
                  s.visualOverlap ||
                  s.safeMarginViolation ||
                  !s.orientationOk ||
                  s.layerFixes.length > 0
              ) && (
                <button
                  type="button"
                  onClick={onApplyAiAuditFixes}
                  className="ml-auto px-2.5 py-1 text-[11px] font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded cursor-pointer"
                >{t('visual:carouselMedia.applyAiFixes')}</button>
              )}
            </div>
          </div>
        )}

        {activeDesign.aiReasoning && (
          <p className="text-[11px] text-[#9ca3af] bg-[#08090a] border border-[#191a1f] rounded px-2.5 py-1.5">
            <span className="font-mono text-[#f7f8f8]">{t('visual:carouselMedia.aiPlacement')}{' '}</span>
            {activeDesign.aiReasoning}
          </p>
        )}
      </div>
    );
  }

  // activeGroup === 'export'
  return (
    <div className="space-y-3" data-testid="carousel-compartment-export">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Aspect Ratio Selection */}
        <div className="space-y-1">
          <span className="block text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">{t('visual:carouselMedia.exportAspectRatio')}</span>
          <div
            className="inline-flex rounded border border-[#191a1f] bg-[#08090a] p-0.5"
            role="group"
            aria-label={t('visual:carouselMedia.carouselExportAspectRatio')}
          >
            {(['4:5', '3:4', '16:9'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => onChangeAspectRatio(ratio)}
                className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded cursor-pointer whitespace-nowrap ${
                  aspectRatio === ratio
                    ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {ratio === '4:5'
                  ? '4:5 · 1080×1350'
                  : ratio === '3:4'
                    ? '3:4 · 1080×1440'
                    : '16:9 · 1920×1080'}
              </button>
            ))}
          </div>
        </div>

        {/* Preview, Snapshots & Downloads */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="open-ig-preview-btn"
            onClick={onOpenIgPreviewModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.igSwipeAmpGrid')}</button>

          <button
            type="button"
            onClick={onQuickSnapshot}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
              snapshotSavedPulse
                ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                : 'text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border-[#191a1f]'
            }`}
          >
            {snapshotSavedPulse ? <Check className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5 text-[#d0d6e0]" />}
            {snapshotSavedPulse ? t('visual:auto.snapshotSaved') : t('visual:carouselSnapshots.saveSnapshot')}
          </button>

          <button
            type="button"
            data-testid="open-snapshots-btn"
            onClick={onOpenSnapshotsModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] hover:border-white/30 rounded cursor-pointer whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5 text-[#d0d6e0]" />{t('visual:carouselMedia.history')}{deck.snapshots?.length ?? 0})
          </button>

          <button
            type="button"
            disabled={isExportingSingle}
            onClick={onExportActivePng}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#f7f8f8] bg-[#111215] hover:bg-[#191a1f] border border-[#191a1f] rounded cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isExportingSingle ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#d0d6e0]" />
            )}{t('visual:carouselMedia.exportSlidePng')}</button>

          <button
            type="button"
            disabled={isExportingZip}
            onClick={onExportAllZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {isExportingZip ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderArchive className="w-3.5 h-3.5" />
            )}{t('visual:carouselMedia.downloadAllZip')}</button>

          {onExportReelVideo && (
            <div className="inline-flex items-center gap-1 rounded bg-[#111215] border border-white/20 p-0.5">
              <div className="w-24 shrink-0">
                <ObsidianSelect
                  size="sm"
                  ariaLabel={t('visual:ariaLabels.reelVideoTransition')}
                  value={reelTransition}
                  onChange={(val) =>
                    setReelTransition(val as 'crossfade' | 'slide' | 'zoom')
                  }
                  options={[
                    { value: 'crossfade', label: 'Fade' },
                    { value: 'slide', label: 'Slide' },
                    { value: 'zoom', label: 'Zoom' },
                  ]}
                />
              </div>
              <button
                type="button"
                data-testid="export-carousel-reel-video-btn"
                disabled={isExportingReelVideo}
                onClick={() => onExportReelVideo(reelTransition)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded cursor-pointer disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                {isExportingReelVideo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Film className="w-3.5 h-3.5" />
                )}
                {isExportingReelVideo
                  ? t('visual:auto.renderingReel', { v1: reelExportProgress })
                  : t('visual:auto.export916ReelWebm')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
