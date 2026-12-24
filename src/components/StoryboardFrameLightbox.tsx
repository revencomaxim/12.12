import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { TimelineBeat } from '../types/script';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { LAYER_CLASS } from '../utils/layerScale';
import {
  isSafeStoryboardFrameUrl,
  STORYBOARD_FRAME_CREDIT_COST,
  type StoryboardFrameErrorState,
  type StoryboardFrameStylePreset,
} from '../utils/scriptStudioUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface StoryboardFrameLightboxProps {
  open: boolean;
  beat: TimelineBeat | null;
  beatIndex: number;
  creditCost?: number;
  isGenerating?: boolean;
  error?: StoryboardFrameErrorState | null;
  stylePreset: StoryboardFrameStylePreset;
  onChangeStylePreset: (preset: StoryboardFrameStylePreset) => void;
  onRegenerate: (preset: StoryboardFrameStylePreset) => void;
  onRemove: () => void;
  onClose: () => void;
}

export const StoryboardFrameLightbox: React.FC<StoryboardFrameLightboxProps> = ({
  open,
  beat,
  beatIndex,
  creditCost = STORYBOARD_FRAME_CREDIT_COST,
  isGenerating = false,
  error = null,
  stylePreset,
  onChangeStylePreset,
  onRegenerate,
  onRemove,
  onClose,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setIsDesktop(window.innerWidth >= 768);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    if (!open) {
      setCopiedPrompt(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !beat) return null;

  const safeUrl = isSafeStoryboardFrameUrl(beat.storyboardFrameUrl)
    ? beat.storyboardFrameUrl!.trim()
    : null;
  const beatLabel = beat.section?.trim() || `Shot ${String(beatIndex + 1).padStart(2, '0')}`;
  const compiledPrompt = (beat.storyboardFramePrompt || '').trim();
  const aspectLabel = beat.storyboardFrameAspect === '16:9' ? '16:9' : '9:16';

  const handleCopyPrompt = async () => {
    if (!compiledPrompt) return;
    try {
      await navigator.clipboard.writeText(compiledPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // ignore clipboard denial in restricted frames
    }
  };

  const innerContent = (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 items-start min-w-0">
      {/* 9:16 Full-Height Frame Preview */}
      <div className="md:col-span-5 flex justify-center min-w-0">
        <div
          className={`relative w-full max-w-[240px] md:max-w-[290px] ${
            aspectLabel === '16:9' ? 'aspect-video' : 'aspect-[9/16]'
          } rounded-xl overflow-hidden border border-white/[0.14] bg-[#070B0E] shadow-2xl`}
        >
          {safeUrl ? (
            <img
              src={safeUrl}
              data-testid="storyboard-lightbox-img"
              alt={t('visual:auto.referenceFrameFor', { v1: beatLabel })}
              className={`w-full h-full object-cover transition-opacity ${
                isGenerating ? 'opacity-45' : 'opacity-100'
              }`}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[#7D939E]">{t('visual:storyboardLightbox.noReferenceFrame')}</div>
          )}
          {isGenerating && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#070B0E]/60 backdrop-blur-[1px]">
              <Loader2 className="w-6 h-6 text-[#7DE3ED] animate-spin" aria-hidden="true" />
              <span className="text-xs font-medium text-[#E2EBEE]">{t('visual:storyboardLightbox.regeneratingFrame')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Director Metadata & Controls */}
      <div className="md:col-span-7 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-[#2BB3C0]/15 border border-[#2BB3C0]/35 font-mono text-[11px] font-semibold text-[#7DE3ED] tabular-nums">
            #{String(beatIndex + 1).padStart(2, '0')}
          </span>
          {beat.timeSegment && (
            <span className="font-mono text-[11px] tabular-nums px-2 py-0.5 rounded bg-[#0D1418] border border-white/[0.1] text-[#7dd3fc]">
              {beat.timeSegment}
            </span>
          )}
          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#0D1418] border border-white/[0.1] text-[#9EB1BC]">
            {aspectLabel}
          </span>
        </div>

        {/* Framing & Action Context */}
        {(beat.cameraAndFraming || beat.actionAndLighting) && (
          <div className="rounded-lg bg-[#0D1418]/90 border border-white/[0.08] p-3 space-y-2 text-xs">
            {beat.cameraAndFraming && (
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-[#2BB3C0] mb-0.5">{t('visual:storyboardLightbox.framingAmpMovement')}</span>
                <p className="text-[#E2EBEE] leading-relaxed">{beat.cameraAndFraming}</p>
              </div>
            )}
            {beat.actionAndLighting && (
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-[#9EB1BC] mb-0.5">{t('visual:storyboardLightbox.actionAmpLighting')}</span>
                <p className="text-[#CBD5E1] leading-relaxed">{beat.actionAndLighting}</p>
              </div>
            )}
          </div>
        )}

        {/* Compiled Director Prompt */}
        {compiledPrompt && (
          <div className="rounded-lg bg-[#090F13] border border-white/[0.08] p-3 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8CA0AB]">{t('visual:storyboardLightbox.compiledDirectorPrompt')}</span>
              <button
                type="button"
                data-testid="storyboard-lightbox-copy-prompt-btn"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-[26px] px-2.5 md:px-2 py-1 md:py-0.5 rounded-md bg-[#0D1418] border border-white/[0.1] hover:border-[#2BB3C0]/50 text-[11px] font-medium text-[#CBD5E1] hover:text-[#F1F5F6] cursor-pointer transition-colors"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>{t('visual:storyboardLightbox.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    <span>{t('visual:storyboardLightbox.copyPrompt')}</span>
                  </>
                )}
              </button>
            </div>
            <p
              data-testid="storyboard-lightbox-prompt"
              className="text-xs leading-relaxed text-[#A2B3BC] max-h-[140px] overflow-y-auto whitespace-pre-wrap break-words"
            >
              {compiledPrompt}
            </p>
          </div>
        )}

        {/* Style Preset Switcher */}
        <div className="space-y-1.5">
          <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-[#8CA0AB]">{t('visual:storyboardLightbox.regenerateStyle')}</span>
          <div
            role="group"
            aria-label={t('visual:storyboardLightbox.lightboxRegenerateStyle')}
            className="inline-flex items-center rounded-lg bg-[#090F13] border border-white/[0.1] p-1 gap-1"
          >
            <button
              type="button"
              aria-pressed={stylePreset === 'photoreal_frame'}
              disabled={isGenerating}
              onClick={() => onChangeStylePreset('photoreal_frame')}
              className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[30px] px-3 py-1.5 md:py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                stylePreset === 'photoreal_frame'
                  ? 'bg-[#2BB3C0]/20 text-[#7DE3ED] border border-[#2BB3C0]/45'
                  : 'text-[#8CA0AB] hover:text-[#E2EBEE] border border-transparent'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('visual:storyboardLightbox.cameraStill')}</span>
            </button>
            <button
              type="button"
              aria-pressed={stylePreset === 'director_sketch'}
              disabled={isGenerating}
              onClick={() => onChangeStylePreset('director_sketch')}
              className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[30px] px-3 py-1.5 md:py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                stylePreset === 'director_sketch'
                  ? 'bg-[#38bdf8]/18 text-[#7dd3fc] border border-[#38bdf8]/45'
                  : 'text-[#8CA0AB] hover:text-[#E2EBEE] border border-transparent'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('visual:storyboardLightbox.storyboardSketch')}</span>
            </button>
          </div>
        </div>

        {/* Inline Error + Refund Notice */}
        {error && (
          <div
            role="alert"
            data-testid="storyboard-lightbox-error"
            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 space-y-1.5"
          >
            <div className="flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error.message}</span>
            </div>
            {error.refunded && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-medium text-emerald-200">
                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{t('visual:storyboardLightbox.noCreditsWereCharged')}</span>
              </div>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="storyboard-lightbox-regenerate-btn"
            disabled={isGenerating}
            onClick={() => onRegenerate(stylePreset)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-[38px] px-4 py-2 rounded-lg bg-[#2BB3C0] hover:bg-[#38C4D1] disabled:opacity-50 text-xs font-semibold text-[#070B0E] transition-colors cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{isGenerating ? 'Generating...' : t('visual:storyFrameCard.regenerate')}</span>
            <span className="font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 rounded bg-[#070B0E]/20 text-[#070B0E]">
              {creditCost}{t('visual:storyboardLightbox.cr')}</span>
          </button>

          <button
            type="button"
            data-testid="storyboard-lightbox-remove-btn"
            disabled={isGenerating}
            onClick={onRemove}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0D1418] hover:bg-[#231013] border border-white/[0.12] hover:border-rose-500/45 text-xs font-medium text-[#CBD5E1] hover:text-rose-200 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('visual:storyboardLightbox.remove')}</span>
            <span className="font-mono text-[10.5px] text-[#7D939E]">0 cr</span>
          </button>
        </div>
      </div>
    </div>
  );

  // Mobile (< md): Native MobileSheet
  if (!isDesktop) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        title={beatLabel}
        subtitle={t('visual:storyboardSlot.referenceFrame916')}
        overlayId="storyboard-frame-lightbox"
        tier="MODAL_DIALOG"
        heightMode="tall"
        testId="storyboard-frame-lightbox-mobile"
      >
        {innerContent}
      </MobileSheet>
    );
  }

  // Desktop (>= md): Centered OverlayPortal Dialog
  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="storyboard-frame-lightbox"
      onForceClose={onClose}
      lockScroll
    >
      <div
        data-modal-portal="true"
        data-testid="storyboard-frame-lightbox-backdrop"
        onClick={onClose}
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#06090C]/80 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6`}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label={t('visual:auto.referenceFrameFor', { v1: beatLabel })}
          data-testid="storyboard-frame-lightbox-desktop"
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0F151B] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.78)] overflow-hidden text-[#F3F5F7]"
        >
          <header className="shrink-0 px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#F8FAFC] truncate">{beatLabel}</h2>
              <p className="text-[11px] text-[#8CA0AB]">{t('visual:storyboardLightbox.storyboardReferenceFrameVisualStudio')}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('visual:storyboardLightbox.closeReferenceFrameLightbox')}
              data-testid="storyboard-lightbox-close-btn"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto p-5">{innerContent}</div>
        </section>
      </div>
    </OverlayPortal>
  );
};
