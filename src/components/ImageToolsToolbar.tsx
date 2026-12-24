import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Hand,
  ImagePlus,
  RotateCcw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CarouselImageAdjustments, CarouselSlideDesign } from '../utils/carouselPhotoUtils';
import {
  DEFAULT_IMAGE_ADJUSTMENTS,
  nudgePhotoPan,
  stepPhotoZoom,
} from '../utils/carouselDisplacementUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ImageToolsToolbarProps {
  design: CarouselSlideDesign;
  hasPhoto: boolean;
  isPhotoPanMode: boolean;
  onTogglePhotoPanMode: () => void;
  onUpdateDesign: (updater: (prev: CarouselSlideDesign) => CarouselSlideDesign) => void;
  onNudgePan?: (dx: number, dy: number) => void;
  onRequestUploadPhoto: () => void;
}

export const ImageToolsToolbar: React.FC<ImageToolsToolbarProps> = ({
  design,
  hasPhoto,
  isPhotoPanMode,
  onTogglePhotoPanMode,
  onUpdateDesign,
  onNudgePan,
  onRequestUploadPhoto,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [showToneControls, setShowToneControls] = useState(false);

  const adj: CarouselImageAdjustments = design.imageAdjustments ?? DEFAULT_IMAGE_ADJUSTMENTS;
  const hasToneChanges =
    adj.brightness !== 100 ||
    adj.contrast !== 100 ||
    adj.saturation !== 100 ||
    adj.blur > 0;
  const hasCropChanges =
    Math.abs(design.photoZoom - 1) > 0.01 ||
    design.photoPanX !== 0 ||
    design.photoPanY !== 0;

  const updateAdjustments = (patch: Partial<CarouselImageAdjustments>) => {
    onUpdateDesign((prev) => {
      const current = prev.imageAdjustments ?? DEFAULT_IMAGE_ADJUSTMENTS;
      return {
        ...prev,
        imageAdjustments: {
          brightness: patch.brightness ?? current.brightness,
          contrast: patch.contrast ?? current.contrast,
          saturation: patch.saturation ?? current.saturation,
          blur: patch.blur ?? current.blur,
        },
      };
    });
  };

  return (
    <div
      data-testid="image-tools-toolbar"
      className="w-full max-w-[480px] mx-auto mt-2.5 rounded-lg border border-[#1E2E37] bg-[#0B1217]/95 px-2.5 py-2 space-y-2 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Zoom Out / Slider / Zoom In */}
        <div className="flex items-center gap-1.5 flex-1 min-w-[185px]">
          <button
            type="button"
            data-testid="image-zoom-out-btn"
            aria-label={t('visual:imageTools.zoomOutSlidePhoto')}
            title={t('visual:imageTools.zoomOut10')}
            disabled={!hasPhoto || design.photoZoom <= 1}
            onClick={() =>
              onUpdateDesign((prev) => ({
                ...prev,
                photoZoom: stepPhotoZoom(prev.photoZoom, -0.1),
              }))
            }
            className="p-1.5 rounded bg-[#080D11] border border-[#24353F] text-[#D7E2E7] hover:text-white hover:border-[#2BB3C0] disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            data-testid="image-zoom-slider"
            aria-label={t('visual:imageTools.slidePhotoZoomLevel')}
            min={1}
            max={2}
            step={0.05}
            disabled={!hasPhoto}
            value={design.photoZoom}
            onChange={(e) =>
              onUpdateDesign((prev) => ({
                ...prev,
                photoZoom: Number(e.target.value),
              }))
            }
            className="flex-1 min-w-[68px] accent-[#2BB3C0] disabled:opacity-40 cursor-pointer"
          />

          <button
            type="button"
            data-testid="image-zoom-in-btn"
            aria-label={t('visual:imageTools.zoomInSlidePhoto')}
            title={t('visual:imageTools.zoomIn10')}
            disabled={!hasPhoto || design.photoZoom >= 2}
            onClick={() =>
              onUpdateDesign((prev) => ({
                ...prev,
                photoZoom: stepPhotoZoom(prev.photoZoom, 0.1),
              }))
            }
            className="p-1.5 rounded bg-[#080D11] border border-[#24353F] text-[#D7E2E7] hover:text-white hover:border-[#2BB3C0] disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <span
            data-testid="image-zoom-readout"
            className="text-[11px] font-mono tabular-nums text-[#9FB3BE] w-10 text-right shrink-0"
          >
            {design.photoZoom.toFixed(2)}x
          </span>
        </div>

        {/* 4-Way Pan Nudge Controls + Canvas Drag-Pan Toggle + Tone Adjustments + Upload */}
        <div className="flex items-center gap-1 flex-wrap">
          <div
            className="inline-flex items-center rounded border border-[#24353F] bg-[#080D11] p-0.5"
            role="group"
            aria-label={t('visual:imageTools.panImagePosition')}
          >
            <button
              type="button"
              data-testid="image-pan-left-btn"
              aria-label={t('visual:imageTools.panPhotoLeft')}
              title={t('visual:imageTools.panLeft')}
              disabled={!hasPhoto}
              onClick={() => {
                if (onNudgePan) {
                  onNudgePan(-6, 0);
                } else {
                  onUpdateDesign((prev) => ({
                    ...prev,
                    ...nudgePhotoPan(prev.photoPanX, prev.photoPanY, -6, 0),
                  }));
                }
              }}
              className="p-1 text-[#A2B3BC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              data-testid="image-pan-up-btn"
              aria-label={t('visual:imageTools.panPhotoUp')}
              title={t('visual:imageTools.panUp')}
              disabled={!hasPhoto}
              onClick={() => {
                if (onNudgePan) {
                  onNudgePan(0, -6);
                } else {
                  onUpdateDesign((prev) => ({
                    ...prev,
                    ...nudgePhotoPan(prev.photoPanX, prev.photoPanY, 0, -6),
                  }));
                }
              }}
              className="p-1 text-[#A2B3BC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              data-testid="image-pan-down-btn"
              aria-label={t('visual:imageTools.panPhotoDown')}
              title={t('visual:imageTools.panDown')}
              disabled={!hasPhoto}
              onClick={() => {
                if (onNudgePan) {
                  onNudgePan(0, 6);
                } else {
                  onUpdateDesign((prev) => ({
                    ...prev,
                    ...nudgePhotoPan(prev.photoPanX, prev.photoPanY, 0, 6),
                  }));
                }
              }}
              className="p-1 text-[#A2B3BC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowDown className="w-3 h-3" />
            </button>
            <button
              type="button"
              data-testid="image-pan-right-btn"
              aria-label={t('visual:imageTools.panPhotoRight')}
              title={t('visual:imageTools.panRight')}
              disabled={!hasPhoto}
              onClick={() => {
                if (onNudgePan) {
                  onNudgePan(6, 0);
                } else {
                  onUpdateDesign((prev) => ({
                    ...prev,
                    ...nudgePhotoPan(prev.photoPanX, prev.photoPanY, 6, 0),
                  }));
                }
              }}
              className="p-1 text-[#A2B3BC] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="image-pan-mode-toggle"
            aria-pressed={isPhotoPanMode}
            disabled={!hasPhoto}
            onClick={onTogglePhotoPanMode}
            title={t('visual:imageTools.dragDirectlyOnTheSlide')}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer disabled:opacity-35 ${
              isPhotoPanMode
                ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                : 'bg-[#080D11] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
            }`}
          >
            <Hand className="w-3 h-3" />
            <span>{t('visual:imageTools.pan')}</span>
          </button>

          <button
            type="button"
            data-testid="image-adjust-drawer-btn"
            aria-expanded={showToneControls}
            disabled={!hasPhoto}
            onClick={() => setShowToneControls((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer disabled:opacity-35 ${
              showToneControls || hasToneChanges
                ? 'bg-[#15242E] text-[#38bdf8] border-[#38bdf8]/70'
                : 'bg-[#080D11] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>{t('visual:imageTools.adjust')}</span>
          </button>

          {hasCropChanges && (
            <button
              type="button"
              data-testid="image-reset-crop-btn"
              aria-label={t('visual:imageTools.resetPhotoZoomAndPan')}
              title={t('visual:imageTools.resetZoomAndPan')}
              onClick={() =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  photoZoom: 1,
                  photoPanX: 0,
                  photoPanY: 0,
                }))
              }
              className="p-1.5 rounded bg-[#080D11] border border-[#24353F] text-[#9FB3BE] hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}

          <button
            type="button"
            data-testid="image-replace-photo-btn"
            aria-label={hasPhoto ? t('visual:auto.replaceSlidePhoto') : t('visual:auto.uploadSlidePhoto')}
            title={hasPhoto ? t('visual:auto.replaceSlidePhoto2') : t('visual:auto.uploadSlidePhoto2')}
            onClick={onRequestUploadPhoto}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#080D11] border border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0] cursor-pointer"
          >
            <ImagePlus className="w-3 h-3 text-[#2BB3C0]" />
            <span>{hasPhoto ? t('visual:auto.swap') : t('visual:carouselStudio.photo')}</span>
          </button>
        </div>
      </div>

      {/* Expandable Tone & Focus Adjustments */}
      {showToneControls && hasPhoto && (
        <div
          data-testid="image-tone-adjustments-drawer"
          className="pt-2 border-t border-[#1A2830] grid grid-cols-2 sm:grid-cols-4 gap-2.5"
        >
          <div>
            <div className="flex justify-between text-[10px] text-[#8CA0AB] mb-0.5">
              <span>{t('visual:imageTools.brightness')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">{adj.brightness}%</span>
            </div>
            <input
              type="range"
              data-testid="image-brightness-slider"
              aria-label={t('visual:imageTools.imageBrightness')}
              min={50}
              max={150}
              step={2}
              value={adj.brightness}
              onChange={(e) => updateAdjustments({ brightness: Number(e.target.value) })}
              className="w-full accent-[#38bdf8]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-[#8CA0AB] mb-0.5">
              <span>{t('visual:imageTools.contrast')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">{adj.contrast}%</span>
            </div>
            <input
              type="range"
              data-testid="image-contrast-slider"
              aria-label={t('visual:imageTools.imageContrast')}
              min={50}
              max={150}
              step={2}
              value={adj.contrast}
              onChange={(e) => updateAdjustments({ contrast: Number(e.target.value) })}
              className="w-full accent-[#38bdf8]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-[#8CA0AB] mb-0.5">
              <span>{t('visual:imageTools.saturation')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">{adj.saturation}%</span>
            </div>
            <input
              type="range"
              data-testid="image-saturation-slider"
              aria-label={t('visual:imageTools.imageSaturation')}
              min={0}
              max={180}
              step={5}
              value={adj.saturation}
              onChange={(e) => updateAdjustments({ saturation: Number(e.target.value) })}
              className="w-full accent-[#2BB3C0]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-[#8CA0AB] mb-0.5">
              <span>{t('visual:imageTools.softBlur')}</span>
              <span className="font-mono tabular-nums text-[#D7E2E7]">{adj.blur}{t('visual:imageTools.px')}</span>
            </div>
            <input
              type="range"
              data-testid="image-blur-slider"
              aria-label={t('visual:imageTools.imageBlur')}
              min={0}
              max={12}
              step={0.5}
              value={adj.blur}
              onChange={(e) => updateAdjustments({ blur: Number(e.target.value) })}
              className="w-full accent-[#2BB3C0]"
            />
          </div>

          {hasToneChanges && (
            <div className="col-span-2 sm:col-span-4 flex justify-end">
              <button
                type="button"
                data-testid="image-reset-tone-btn"
                onClick={() => updateAdjustments(DEFAULT_IMAGE_ADJUSTMENTS)}
                className="text-[10px] font-mono text-[#2BB3C0] hover:text-[#7DE3ED] cursor-pointer"
              >{t('visual:imageTools.resetImageTone')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
