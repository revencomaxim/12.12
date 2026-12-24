import React from 'react';
import { ArrowUpDown, RotateCcw, Sparkles } from 'lucide-react';
import {
  CarouselDisplacementWavePreset,
  CarouselOverlayDirection,
  CarouselOverlayEffects,
  CarouselSlideDesign,
} from '../utils/carouselPhotoUtils';
import {
  CAROUSEL_DISPLACEMENT_PRESETS,
  CarouselDisplacementPreset,
  flipOverlayDirection,
  resetDesignOverlayEffects,
  resolveOverlayEffects,
  syncScrimTypeWithDirection,
} from '../utils/carouselDisplacementUtils';
import { DisplacementPresetThumbnail } from './DisplacementPresetThumbnail';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface EffectsIntensityPanelProps {
  design: CarouselSlideDesign;
  onUpdateDesign: (updater: (prev: CarouselSlideDesign) => CarouselSlideDesign) => void;
  onApplyPreset: (preset: CarouselDisplacementPreset, scope: 'current' | 'all') => void;
  onApplyEffectsToAllSlides: (effects: CarouselOverlayEffects) => void;
}

const DIRECTION_OPTIONS: readonly {
  id: CarouselOverlayDirection;
  label: string;
}[] = [
  { id: 'bottom', label: 'Bottom ↑' },
  { id: 'top', label: 'Top ↓' },
  { id: 'left', label: 'Left →' },
  { id: 'right', label: 'Right ←' },
  { id: 'center', label: 'Center' },
];

const SHAPE_MODES: readonly {
  id: CarouselDisplacementWavePreset;
  label: string;
}[] = [
  { id: 'none', label: 'Straight' },
  { id: 'curved', label: 'Curved' },
  { id: 'ripple', label: 'Ripple' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'wavy', label: 'Wavy' },
  { id: 'liquid', label: 'Liquid' },
];

export const EffectsIntensityPanel: React.FC<EffectsIntensityPanelProps> = ({
  design,
  onUpdateDesign,
  onApplyPreset,
  onApplyEffectsToAllSlides,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const fx = resolveOverlayEffects(design);

  const patchEffects = (patch: Partial<CarouselOverlayEffects>) => {
    onUpdateDesign((prev) => {
      const current = resolveOverlayEffects(prev);
      const nextDirection = patch.direction ?? current.direction;
      const nextPreset = patch.displacementPreset ?? current.displacementPreset;
      const nextEffects: CarouselOverlayEffects = {
        direction: nextDirection,
        stretchX: patch.stretchX ?? current.stretchX,
        stretchY: patch.stretchY ?? current.stretchY,
        curveDepth:
          patch.curveDepth ??
          (patch.displacementPreset && patch.displacementPreset !== 'none' && current.curveDepth < 25
            ? 60
            : current.curveDepth),
        displacementPreset: nextPreset,
        displacementIntensity: patch.displacementIntensity ?? current.displacementIntensity,
      };
      const syncedScrimType = syncScrimTypeWithDirection(
        prev.scrim.type === 'none' ? 'mid-fade-bottom' : prev.scrim.type,
        nextDirection
      );
      return {
        ...prev,
        scrim: {
          ...prev.scrim,
          type: syncedScrimType,
          opacity: prev.scrim.opacity < 0.15 ? 0.94 : prev.scrim.opacity,
        },
        overlayEffects: nextEffects,
      };
    });
  };

  const handleFlipDirection = () => {
    const flipped = flipOverlayDirection(fx.direction);
    onUpdateDesign((prev) => {
      const current = resolveOverlayEffects(prev);
      const nextScrimType = syncScrimTypeWithDirection(
        prev.scrim.type === 'none' ? 'mid-fade-bottom' : prev.scrim.type,
        flipped
      );
      const anchorTop = flipped === 'top';
      return {
        ...prev,
        scrim: {
          ...prev.scrim,
          type: nextScrimType,
        },
        overlayEffects: {
          ...current,
          direction: flipped,
        },
        // Gently mirror top/bottom text stack when flipping between bottom and top
        textLayers:
          flipped === 'top' || flipped === 'bottom'
            ? prev.textLayers.map((l) => {
                if (l.role === 'headline') return { ...l, y: anchorTop ? 25 : 74 };
                if (l.role === 'body') return { ...l, y: anchorTop ? 39 : 86 };
                return l;
              })
            : prev.textLayers,
      };
    });
  };

  return (
    <div
      data-testid="effects-intensity-panel"
      className="space-y-3.5 pt-3 border-t border-[#1A2830]"
    >
      {/* Visual Displacement Presets Suite */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F6]">
            <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />{t('visual:effectsIntensity.visualDisplacementPresets')}</span>
          <span className="text-[10px] font-mono text-[#7D939E]">
            {CAROUSEL_DISPLACEMENT_PRESETS.length}{t('visual:effectsIntensity.effects')}</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {CAROUSEL_DISPLACEMENT_PRESETS.map((preset) => {
            const isApplied = design.appliedPresetId === preset.id;
            return (
              <div
                key={preset.id}
                data-testid={`displacement-preset-${preset.id}`}
                className={`p-1.5 rounded border transition-colors ${
                  isApplied
                    ? 'bg-[#122028] border-[#38bdf8]'
                    : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onApplyPreset(preset, 'current')}
                  title={preset.tagline}
                  className="w-full flex items-center gap-2 text-left cursor-pointer"
                >
                  <DisplacementPresetThumbnail preset={preset} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-[#F1F5F6] truncate">
                      {preset.name}
                    </div>
                    <div className="text-[10px] text-[#7D939E] truncate capitalize">
                      {preset.overlayEffects.displacementPreset === 'none'
                        ? preset.overlayEffects.direction
                        : `${preset.overlayEffects.displacementPreset} · ${preset.overlayEffects.direction}`}
                    </div>
                  </div>
                </button>
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`displacement-preset-slide-${preset.id}`}
                    onClick={() => onApplyPreset(preset, 'current')}
                    className="flex-1 py-0.5 text-[10px] text-[#D7E2E7] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] rounded cursor-pointer"
                  >{t('visual:effectsIntensity.slide')}</button>
                  <button
                    type="button"
                    data-testid={`displacement-preset-all-${preset.id}`}
                    onClick={() => onApplyPreset(preset, 'all')}
                    className="flex-1 py-0.5 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
                  >{t('visual:effectsIntensity.all')}</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Directionality & Displacement Geometry */}
      <div className="space-y-2.5 p-2.5 rounded-lg bg-[#080D11] border border-[#1E2E37]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F1F5F6]">{t('visual:effectsIntensity.effectsIntensityAmpDirection')}</span>
          <button
            type="button"
            data-testid="displacement-flip-btn"
            onClick={handleFlipDirection}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#52CAD6] rounded cursor-pointer"
          >
            <ArrowUpDown className="w-3 h-3" />
            <span>{t('visual:effectsIntensity.flipDirection')}</span>
          </button>
        </div>

        {/* Direction Picker */}
        <div className="space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:effectsIntensity.overlayOriginDirection')}</span>
          <div className="grid grid-cols-5 gap-1">
            {DIRECTION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`displacement-dir-${opt.id}`}
                aria-pressed={fx.direction === opt.id}
                onClick={() => patchEffects({ direction: opt.id })}
                className={`py-1 px-1 text-[10px] rounded border cursor-pointer truncate ${
                  fx.direction === opt.id
                    ? 'bg-[#13222B] text-[#F1F5F6] border-[#2BB3C0] font-semibold'
                    : 'bg-[#0B1116] text-[#8CA0AB] border-[#1E2E37] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Shape / Wave Mode */}
        <div className="space-y-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:effectsIntensity.displacementShape')}</span>
          <div className="grid grid-cols-3 gap-1">
            {SHAPE_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                data-testid={`displacement-mode-${mode.id}`}
                aria-pressed={fx.displacementPreset === mode.id}
                onClick={() => patchEffects({ displacementPreset: mode.id })}
                className={`py-1 px-1.5 text-[10px] rounded border cursor-pointer truncate ${
                  fx.displacementPreset === mode.id
                    ? 'bg-[#1F170F] text-[#7dd3fc] border-[#38bdf8] font-semibold'
                    : 'bg-[#0B1116] text-[#8CA0AB] border-[#1E2E37] hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Granular Stretch & Intensity Sliders */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div>
            <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-1">
              <span>{t('visual:effectsIntensity.horizontalStretchX')}</span>
              <span
                data-testid="overlay-stretch-x-value"
                className="font-mono tabular-nums text-[#D7E2E7]"
              >
                {fx.stretchX}%
              </span>
            </div>
            <input
              type="range"
              data-testid="overlay-stretch-x-slider"
              aria-label={t('visual:effectsIntensity.horizontalOverlayStretch')}
              min={25}
              max={200}
              step={5}
              value={fx.stretchX}
              onChange={(e) => patchEffects({ stretchX: Number(e.target.value) })}
              className="w-full accent-[#2BB3C0]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-1">
              <span>{t('visual:effectsIntensity.verticalStretchY')}</span>
              <span
                data-testid="overlay-stretch-y-value"
                className="font-mono tabular-nums text-[#D7E2E7]"
              >
                {fx.stretchY}%
              </span>
            </div>
            <input
              type="range"
              data-testid="overlay-stretch-y-slider"
              aria-label={t('visual:effectsIntensity.verticalOverlayStretch')}
              min={25}
              max={200}
              step={5}
              value={fx.stretchY}
              onChange={(e) => patchEffects({ stretchY: Number(e.target.value) })}
              className="w-full accent-[#2BB3C0]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-1">
              <span>{t('visual:effectsIntensity.curveArchDepth')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">{fx.curveDepth}%</span>
            </div>
            <input
              type="range"
              data-testid="overlay-curve-depth-slider"
              aria-label={t('visual:effectsIntensity.curveArchDepth2')}
              min={0}
              max={100}
              step={2}
              value={fx.curveDepth}
              onChange={(e) => patchEffects({ curveDepth: Number(e.target.value) })}
              className="w-full accent-[#38bdf8]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#8CA0AB] mb-1">
              <span>{t('visual:effectsIntensity.effectIntensity')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">
                {fx.displacementIntensity}%
              </span>
            </div>
            <input
              type="range"
              data-testid="overlay-displacement-intensity-slider"
              aria-label={t('visual:effectsIntensity.displacementEffectIntensity')}
              min={0}
              max={100}
              step={2}
              value={fx.displacementIntensity}
              onChange={(e) => patchEffects({ displacementIntensity: Number(e.target.value) })}
              className="w-full accent-[#38bdf8]"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#152028]">
          <button
            type="button"
            data-testid="overlay-effects-reset-btn"
            aria-label={t('visual:effectsIntensity.resetEffectsToDefaultZero')}
            onClick={() => onUpdateDesign(resetDesignOverlayEffects)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-[#D7E2E7] hover:text-white bg-[#0B1217] hover:bg-[#132029] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#2BB3C0]" />
            <span>{t('visual:effectsIntensity.resetEffects')}</span>
          </button>

          <button
            type="button"
            data-testid="overlay-effects-apply-all-btn"
            onClick={() => onApplyEffectsToAllSlides(fx)}
            className="px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
          >{t('visual:effectsIntensity.applyEffectsToAllSlides')}</button>
        </div>
      </div>
    </div>
  );
};
