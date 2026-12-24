import React from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Maximize2,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { TimelineBeat } from '../types/script';
import {
  hasBeatVisualCueForFrame,
  isSafeStoryboardFrameUrl,
  STORYBOARD_FRAME_CREDIT_COST,
  type StoryboardFrameErrorState,
  type StoryboardFrameStylePreset,
} from '../utils/scriptStudioUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface StoryboardFrameSlotProps {
  beat: TimelineBeat;
  beatIndex: number;
  variant: 'editor' | 'table' | 'reference';
  /** Compact (Cue Sheet) vs medium (On-Set / Shoot) thumbnail size for `reference` variant */
  referenceSize?: 'compact' | 'medium';
  /** Context key for deterministic test IDs on `reference` thumbnails */
  referenceContext?: 'onset' | 'cuesheet' | 'shoot';
  creditCost?: number;
  isGenerating?: boolean;
  error?: StoryboardFrameErrorState | null;
  stylePreset?: StoryboardFrameStylePreset;
  onChangeStylePreset?: (preset: StoryboardFrameStylePreset) => void;
  onGenerate?: (preset: StoryboardFrameStylePreset) => void;
  onRemove?: () => void;
  onOpenLightbox?: () => void;
}

export const StoryboardFrameSlot: React.FC<StoryboardFrameSlotProps> = ({
  beat,
  beatIndex,
  variant,
  referenceSize = 'medium',
  referenceContext = 'onset',
  creditCost = STORYBOARD_FRAME_CREDIT_COST,
  isGenerating = false,
  error = null,
  stylePreset = 'photoreal_frame',
  onChangeStylePreset,
  onGenerate,
  onRemove,
  onOpenLightbox,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const safeUrl = isSafeStoryboardFrameUrl(beat.storyboardFrameUrl)
    ? beat.storyboardFrameUrl!.trim()
    : null;
  const canGenerate = hasBeatVisualCueForFrame(beat);
  const beatLabel = beat.section?.trim() || `Shot ${String(beatIndex + 1).padStart(2, '0')}`;

  // -------------------------------------------------------------------------
  // REFERENCE VARIANT (On-Set, Shoot, Cue Sheet)
  // Never renders empty boxes; only appears once a frame has been generated.
  // -------------------------------------------------------------------------
  if (variant === 'reference') {
    if (!safeUrl) return null;
    const isCompact = referenceSize === 'compact';
    return (
      <button
        type="button"
        data-testid={`storyboard-ref-thumb-${referenceContext}-${beatIndex}`}
        onClick={onOpenLightbox}
        aria-label={t('visual:auto.openReferenceFrameFor', { v1: beatLabel })}
        className={`group relative shrink-0 overflow-hidden rounded-lg border border-white/[0.14] hover:border-[#2BB3C0]/70 bg-[#070B0E] transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#2BB3C0]/60 ${
          isCompact
            ? 'w-[50px] h-[88px] min-h-[44px] min-w-[44px]'
            : 'w-[76px] h-[135px] sm:w-[84px] sm:h-[149px]'
        }`}
      >
        <img
          src={safeUrl}
          alt={t('visual:auto.referenceFrameFor', { v1: beatLabel })}
          loading="lazy"
          className="w-full h-full object-cover"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-1 right-1 inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#070B0E]/80 text-[#E2EBEE] border border-white/[0.15] opacity-90 group-hover:opacity-100 group-hover:border-[#2BB3C0]/60 transition-opacity"
        >
          <Maximize2 className="w-3 h-3" />
        </span>
      </button>
    );
  }

  // -------------------------------------------------------------------------
  // TABLE VARIANT (Desktop Shot Table >= md)
  // 54x96px 9:16 preview thumbnail or compact "+ Frame" trigger
  // -------------------------------------------------------------------------
  if (variant === 'table') {
    if (isGenerating) {
      return (
        <div
          data-testid={`shot-table-frame-loading-${beatIndex}`}
          aria-label={t('visual:auto.generatingReferenceFrameFor', { v1: beatLabel })}
          className="w-[54px] h-[96px] mx-auto rounded-md border border-[#2BB3C0]/35 bg-[#0D1418] overflow-hidden relative flex flex-col items-center justify-center gap-1"
        >
          <div className="absolute inset-0 bg-gradient-to-b from-[#2BB3C0]/10 via-white/[0.06] to-transparent animate-pulse" />
          <Sparkles className="w-3.5 h-3.5 text-[#7DE3ED] animate-pulse relative z-10" aria-hidden="true" />
          <span className="font-mono text-[9px] text-[#7DE3ED] relative z-10">9:16</span>
        </div>
      );
    }

    if (safeUrl) {
      return (
        <button
          type="button"
          data-testid={`shot-table-frame-thumb-${beatIndex}`}
          onClick={onOpenLightbox}
          title={t('visual:auto.viewReferenceFrameFor', { v1: beatLabel })}
          aria-label={t('visual:auto.viewReferenceFrameFor', { v1: beatLabel })}
          className="group relative block w-[54px] h-[96px] mx-auto overflow-hidden rounded-md border border-white/[0.14] hover:border-[#2BB3C0]/80 bg-[#070B0E] cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-[#2BB3C0]/60"
        >
          <img
            src={safeUrl}
            alt={t('visual:auto.referenceFrameFor', { v1: beatLabel })}
            loading="lazy"
            className="w-full h-full object-cover"
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 py-0.5 bg-[#070B0E]/80 text-[9px] font-mono text-[#E2EBEE] text-center opacity-0 group-hover:opacity-100 transition-opacity"
          > {t('visual:storyboardSlot.expand')} </span>
        </button>
      );
    }

    return (
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          data-testid={`shot-table-generate-frame-btn-${beatIndex}`}
          disabled={!canGenerate || !onGenerate}
          onClick={() => onGenerate?.(stylePreset)}
          title={
            canGenerate
              ? t('visual:auto.generate916ReferenceFrame', { v1: creditCost })
              : t('visual:auto.addFramingOrActionNotes')
          }
          className="w-[62px] h-[72px] rounded-md border border-dashed border-white/[0.16] hover:border-[#2BB3C0]/65 bg-[#0D1418]/75 hover:bg-[#0F1B22] disabled:opacity-45 disabled:cursor-not-allowed flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer"
        >
          <ImageIcon className="w-3.5 h-3.5 text-[#7DE3ED]" aria-hidden="true" />
          <span className="text-[10px] font-medium text-[#CBD5E1] leading-tight">{t('visual:storyboardSlot.frame')}</span>
          <span className="font-mono text-[9.5px] tabular-nums text-[#7dd3fc]">{creditCost}{' '}{t('visual:storyboardSlot.cr')}</span>
        </button>
        {error && (
          <span
            className="text-[9px] leading-tight text-center text-rose-300 max-w-[70px] truncate"
            title={error.refunded ? t('visual:auto.noCreditsWereCharged', { v1: error.message }) : error.message}
          >
            {error.refunded ? t('visual:auto.refunded') : t('visual:auto.error')}
          </span>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // EDITOR VARIANT (Tab 1 Shot List Cards & Tab 1 Storyboard B-Roll Column)
  // -------------------------------------------------------------------------
  const renderStyleToggle = (compact = false) => (
    <div
      role="group"
      aria-label={t('visual:auto.referenceFrameStyleFor', { v1: beatLabel })}
      data-testid={`storyboard-style-toggle-${beatIndex}`}
      className="inline-flex flex-wrap items-center rounded-md bg-[#090F13] border border-white/[0.09] p-0.5 gap-0.5 max-w-full"
    >
      <button
        type="button"
        data-testid={`storyboard-style-photoreal-${beatIndex}`}
        aria-pressed={stylePreset === 'photoreal_frame'}
        aria-label={t('visual:storyboardSlot.cameraStill')}
        title={t('visual:storyboardSlot.cameraStill')}
        disabled={isGenerating}
        onClick={() => onChangeStylePreset?.('photoreal_frame')}
        className={`inline-flex items-center justify-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
          compact ? 'min-h-[44px] md:min-h-[24px] py-1 md:py-0.5' : 'min-h-[44px] md:min-h-[26px] py-1 md:py-0.5'
        } ${
          stylePreset === 'photoreal_frame'
            ? 'bg-[#2BB3C0]/20 text-[#7DE3ED] border border-[#2BB3C0]/45'
            : 'text-[#8CA0AB] hover:text-[#E2EBEE] border border-transparent'
        }`}
      >
        <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{t('visual:storyboardSlot.cameraStill')}</span>
      </button>
      <button
        type="button"
        data-testid={`storyboard-style-sketch-${beatIndex}`}
        aria-pressed={stylePreset === 'director_sketch'}
        aria-label={t('visual:storyboardSlot.storyboardSketch')}
        title={t('visual:storyboardSlot.storyboardSketch')}
        disabled={isGenerating}
        onClick={() => onChangeStylePreset?.('director_sketch')}
        className={`inline-flex items-center justify-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
          compact ? 'min-h-[44px] md:min-h-[24px] py-1 md:py-0.5' : 'min-h-[44px] md:min-h-[26px] py-1 md:py-0.5'
        } ${
          stylePreset === 'director_sketch'
            ? 'bg-[#38bdf8]/18 text-[#7dd3fc] border border-[#38bdf8]/45'
            : 'text-[#8CA0AB] hover:text-[#E2EBEE] border border-transparent'
        }`}
      >
        <Pencil className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{t('visual:storyboardSlot.sketch')}</span>
      </button>
    </div>
  );

  const renderErrorBanner = () => {
    if (!error) return null;
    return (
      <div
        role="alert"
        data-testid={`storyboard-frame-error-${beatIndex}`}
        className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 space-y-1.5 min-w-0"
      >
        <div className="flex items-start gap-1.5 text-xs text-rose-200 leading-snug">
          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0 break-words">{error.message}</span>
        </div>
        {error.refunded && (
          <div
            data-testid={`storyboard-frame-refund-pill-${beatIndex}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-medium text-emerald-200"
          >
            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{t('visual:storyboardSlot.noCreditsWereCharged')}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid={`storyboard-frame-slot-${beatIndex}`}
      className="rounded-lg bg-[#0D1418]/75 border border-white/[0.08] px-3 py-2.5 min-w-0 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <ImageIcon className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#8CA0AB] whitespace-nowrap">{t('visual:storyboardSlot.referenceFrame916')}</span>
        </div>
        {renderStyleToggle(Boolean(safeUrl))}
      </div>

      {isGenerating ? (
        <div
          data-testid={`storyboard-frame-loading-${beatIndex}`}
          className="flex items-center gap-3 min-w-0"
        >
          <div className="relative w-[84px] sm:w-[92px] aspect-[9/16] shrink-0 rounded-lg border border-[#2BB3C0]/40 bg-[#090F13] overflow-hidden flex flex-col items-center justify-center gap-1.5">
            <div className="absolute inset-0 bg-gradient-to-br from-[#2BB3C0]/12 via-white/[0.06] to-[#38bdf8]/10 animate-pulse" />
            <Sparkles className="w-4 h-4 text-[#7DE3ED] animate-pulse relative z-10" aria-hidden="true" />
            <span className="font-mono text-[9.5px] text-[#7DE3ED] relative z-10">9:16</span>
          </div>
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-[#E2EBEE]">{t('visual:storyboardSlot.generating')}{stylePreset === 'director_sketch' ? t('visual:storyboardLightbox.storyboardSketch') : t('visual:storyboardLightbox.cameraStill')}...
            </p>
            <p className="text-[11px] text-[#7D939E] leading-relaxed">{t('visual:storyboardSlot.composingACleanVerticalReference')}</p>
          </div>
        </div>
      ) : safeUrl ? (
        <div className="flex flex-wrap items-start gap-2.5 min-w-0">
          <button
            type="button"
            data-testid={`storyboard-frame-thumb-btn-${beatIndex}`}
            onClick={onOpenLightbox}
            aria-label={t('visual:auto.expandReferenceFrameFor', { v1: beatLabel })}
            className="group relative w-[78px] sm:w-[88px] aspect-[9/16] shrink-0 overflow-hidden rounded-lg border border-white/[0.14] hover:border-[#2BB3C0]/75 bg-[#070B0E] transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#2BB3C0]/60"
          >
            <img
              src={safeUrl}
              data-testid={`storyboard-frame-img-${beatIndex}`}
              alt={t('visual:auto.referenceFrameFor', { v1: beatLabel })}
              loading="lazy"
              className="w-full h-full object-cover"
            />
            <span
              aria-hidden="true"
              className="absolute bottom-1.5 right-1.5 inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#070B0E]/80 border border-white/[0.18] text-[#F1F5F6] opacity-90 group-hover:opacity-100"
            >
              <Maximize2 className="w-3 h-3" />
            </span>
          </button>

          <div className="flex-1 min-w-[130px] flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid={`storyboard-expand-frame-btn-${beatIndex}`}
                onClick={onOpenLightbox}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[30px] px-2.5 py-1.5 md:py-1 rounded-md bg-[#090F13] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-medium text-[#E2EBEE] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#7DE3ED] shrink-0" aria-hidden="true" />
                <span>{t('visual:storyboardSlot.expand')}</span>
              </button>

              <button
                type="button"
                data-testid={`storyboard-regenerate-frame-btn-${beatIndex}`}
                disabled={!canGenerate || !onGenerate}
                onClick={() => onGenerate?.(stylePreset)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[30px] px-2.5 py-1.5 md:py-1 rounded-md bg-[#2BB3C0]/12 hover:bg-[#2BB3C0]/20 border border-[#2BB3C0]/40 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-[#E2EBEE] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#7DE3ED] shrink-0" aria-hidden="true" />
                <span>{t('visual:storyboardSlot.regenerate')}</span>
                <span className="font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 rounded bg-[#090F13]/85 text-[#7dd3fc] border border-[#38bdf8]/30 whitespace-nowrap shrink-0">
                  {creditCost}{t('visual:storyboardSlot.cr')}</span>
              </button>

              <button
                type="button"
                data-testid={`storyboard-remove-frame-btn-${beatIndex}`}
                onClick={onRemove}
                className="inline-flex items-center justify-center gap-1 min-h-[44px] md:min-h-[30px] px-2.5 py-1.5 md:py-1 rounded-md bg-[#090F13] hover:bg-[#231013] border border-white/[0.1] hover:border-rose-500/40 text-xs font-medium text-[#9EB1BC] hover:text-rose-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('visual:storyboardSlot.remove')}</span>
                <span className="font-mono text-[10px] text-[#6D828D] whitespace-nowrap shrink-0">0 cr</span>
              </button>
            </div>
            <p className="text-[11px] text-[#7D939E] leading-snug">{t('visual:storyboardSlot.syncedToOnSetAmp')}</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div
              aria-hidden="true"
              className="w-8 h-[56px] shrink-0 rounded-md border border-dashed border-white/[0.16] bg-[#090F13]/80 flex items-center justify-center"
            >
              <span className="font-mono text-[9px] text-[#64748B]">9:16</span>
            </div>
            <p className="text-xs text-[#8CA0AB] leading-snug min-w-0">
              {canGenerate
                ? t('visual:auto.generateAnOptionalVerticalCamera')
                : t('visual:auto.addFramingOrActionNotes2')}
            </p>
          </div>

          <button
            type="button"
            data-testid={`storyboard-generate-frame-btn-${beatIndex}`}
            disabled={!canGenerate || !onGenerate}
            onClick={() => onGenerate?.(stylePreset)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[32px] px-3 py-2 md:py-1.5 rounded-lg bg-[#2BB3C0]/14 hover:bg-[#2BB3C0]/24 border border-[#2BB3C0]/45 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-[#F1F5F6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#7DE3ED] shrink-0" aria-hidden="true" />
            <span>{t('visual:storyboardSlot.generateFrame')}</span>
            <span
              data-testid={`storyboard-generate-credit-badge-${beatIndex}`}
              className="font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 rounded bg-[#090F13]/90 text-[#7dd3fc] border border-[#38bdf8]/35 whitespace-nowrap shrink-0"
            >
              {creditCost}{t('visual:storyboardSlot.cr')}</span>
          </button>
        </div>
      )}

      {renderErrorBanner()}
    </div>
  );
};
