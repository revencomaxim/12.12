import React, { useMemo } from 'react';
import { LayoutGrid } from 'lucide-react';
import type { VisualAspectRatio, VisualSlide } from './types';
import {
  VISUAL_COMPOSITION_PRESETS,
  summarizeVisualSlideState,
  type VisualCompositionPresetId,
} from '../../utils/visualCarouselPolishModel';
import { useLanguage, useRequireNamespace } from '../../i18n/LanguageContext';

interface VisualStageCompositionBarProps {
  slide: VisualSlide;
  aspectRatio: VisualAspectRatio;
  activePresetId: VisualCompositionPresetId | null;
  onApplyPreset: (presetId: VisualCompositionPresetId) => void;
}

export const VisualStageCompositionBar: React.FC<VisualStageCompositionBarProps> = ({
  slide,
  aspectRatio,
  activePresetId,
  onApplyPreset,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const summary = useMemo(
    () => summarizeVisualSlideState(slide, aspectRatio),
    [slide, aspectRatio]
  );
  const scrimPct = Math.round(slide.grade.readabilityScrim);
  const localizedPhotoStatus =
    summary.slotFilledCount === 0
      ? t('visual:stageComposition.noPhotoFramesOpen', { count: summary.slotRequiredCount })
      : summary.slotFilledCount < summary.slotRequiredCount
        ? t('visual:stageComposition.photosLoaded', {
            filled: summary.slotFilledCount,
            total: summary.slotRequiredCount,
          })
        : t('visual:stageComposition.photosReady', {
            filled: summary.slotFilledCount,
            total: summary.slotRequiredCount,
          });
  const localizedScrimStatus =
    scrimPct >= 45
      ? t('visual:stageComposition.scrimHighContrast', { pct: scrimPct })
      : scrimPct >= 20
        ? t('visual:stageComposition.scrimBalanced', { pct: scrimPct })
        : t('visual:stageComposition.scrimRaw', { pct: scrimPct });

  return (
    <div
      data-testid="vs-stage-composition-bar"
      className="w-full rounded-xl bg-[#0D1219] border border-white/[0.08] px-3.5 py-2.5 space-y-2.5"
    >
      {/* Clean unboxed studio frame metadata (zero pill enclosures) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#94A3B8]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums min-w-0">
          <span className="text-[#E2E8F0] font-medium">{summary.resolutionLabel}</span>
          <span aria-hidden="true" className="text-[#475569]">
            ·
          </span>
          <span>{localizedPhotoStatus}</span>
          <span aria-hidden="true" className="text-[#475569]">
            ·
          </span>
          <span>{localizedScrimStatus}</span>
        </div>
        <span className="hidden sm:inline text-[11px] text-[#64748B]">{t('visual:stageComposition.k1TapFramingPresetsKeep')}</span>
      </div>

      {/* 1-Tap Composition Presets */}
      <div
        role="group"
        aria-label={t('visual:stageComposition.quickFramingPresets')}
        className="grid grid-cols-2 2xl:grid-cols-4 gap-1.5 min-w-0"
      >
        {VISUAL_COMPOSITION_PRESETS.map((preset) => {
          const isActive = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`vs-preset-${preset.id}`}
              aria-pressed={isActive}
              title={t(`visual:presets.${preset.id}.hint`)}
              onClick={() => onApplyPreset(preset.id)}
              className={`min-h-[44px] md:min-h-[36px] px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-1.5 min-w-0 ${
                isActive
                  ? 'bg-[#191a1f] border-white/[0.28] text-[#f7f8f8]'
                  : 'bg-[#111215] border-white/[0.09] hover:border-white/[0.18] text-[#d0d6e0] hover:text-[#f7f8f8]'
              }`}
            >
              <LayoutGrid
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-[#f7f8f8]' : 'text-[#8a8f98]'
                }`}
              />
              <span className="text-[11px] sm:text-xs font-medium leading-tight line-clamp-2">{t(`visual:presets.${preset.id}.label`)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
