import React, { useEffect, useState } from 'react';
import { Check, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import type { StyleDNA } from '../types/script';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import type { CarouselDeck } from '../utils/carouselUtils';
import { CarouselHookVariant } from '../utils/carouselFeaturesUtils';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import { parseJsonResponse } from '../utils/scriptUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CarouselHookVariantsModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: CarouselDeck;
  activeStyle: StyleDNA;
  ultraEcoMode: boolean;
  onApplyVariant: (variant: CarouselHookVariant) => void;
}

export const CarouselHookVariantsModal: React.FC<CarouselHookVariantsModalProps> = ({
  isOpen,
  onClose,
  deck,
  activeStyle,
  ultraEcoMode,
  onApplyVariant,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [variants, setVariants] = useState<CarouselHookVariant[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const slideSummary = deck.slides
        .map(
          (s, idx) =>
            `Slide ${idx + 1} (${s.role}): ${s.headline || '(no headline)'}${s.bodyCopy ? ` — ${s.bodyCopy}` : ''}`
        )
        .join('\n')
        .slice(0, 2400);

      const res = await aiFetch('/api/carousels/hook-variants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: deck.title,
          subtitle: deck.subtitle,
          formatLabel: deck.formatLabel,
          slideSummary,
          styleDNA: activeStyle,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = await parseJsonResponse<{
        variants?: CarouselHookVariant[];
        error?: string;
      }>(res);
      if (!res.ok || !Array.isArray(data.variants) || data.variants.length === 0) {
        throw new Error(data.error || 'Could not generate hook variants.');
      }
      setVariants(data.variants);
      setSelectedId(data.variants[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hook generation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeVariant = variants.find((v) => v.id === selectedId) ?? variants[0] ?? null;

  const modalContent = (
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto`}
      role="dialog"
      aria-modal="true"
      aria-label={t('visual:carouselHookVariants.slide01HookAB')}
      onClick={onClose}
    >
      <div
        data-testid="carousel-hook-variants-modal"
        className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-[#0B1115] border border-[#24353F] rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1C2A32] bg-[#080D11]">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:carouselHookVariants.slide01HookLab')}</div>
            <h3 className="text-sm sm:text-base font-bold text-[#F1F5F6]">{t('visual:carouselHookVariants.generate3ABCover')}</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />{t('visual:carouselHookVariants.generating')}</>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {variants.length > 0 ? t('visual:auto.regenerate3Variants') : t('visual:auto.generate3HookVariants')}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('visual:carouselHookVariants.closeHookVariantsModal')}
              className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {error && (
            <p role="alert" className="text-xs text-[#FCA5A5] bg-[#2C1417] border border-[#F87171]/40 rounded px-3 py-2">
              {error}
            </p>
          )}

          {variants.length === 0 && !isLoading && (
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 text-center space-y-3">
              <Wand2 className="w-7 h-7 text-[#2BB3C0] mx-auto" />
              <div className="text-sm font-semibold text-[#F1F5F6]">{t('visual:carouselHookVariants.test3ScrollStoppingAngles')}{deck.title || t('visual:auto.thisCarousel')}{t('visual:carouselHookVariants.rdquo')}</div>
              <p className="text-xs text-[#8CA0AB] max-w-md mx-auto leading-relaxed">{t('visual:carouselHookVariants.aiReadsYourDeckApos')}</p>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />{t('visual:carouselHookVariants.generateCuriosityContrarianAmpMinimal')}</button>
            </div>
          )}

          {variants.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* Variant Cards List */}
              <div className="md:col-span-5 space-y-2.5">
                {variants.map((v) => {
                  const selected = activeVariant?.id === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedId(v.id)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1.5 ${
                        selected
                          ? 'bg-[#12212A] border-[#38bdf8]'
                          : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2BB3C0]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#2BB3C0]">
                          {v.angleLabel}{t('visual:carouselHookVariants.angle')}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#38bdf8]" />}
                      </div>
                      <div className="text-sm font-bold text-[#F1F5F6] leading-snug">
                        {v.coverHeadline.replace(/\*/g, '')}
                      </div>
                      <div className="text-[11px] text-[#9BB0BA] leading-snug">
                        {v.rationale}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Variant Live Cover & Caption Preview */}
              {activeVariant && (
                <div className="md:col-span-7 bg-[#080D11] border border-[#1E2E37] rounded-lg p-4 space-y-3.5">
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:carouselHookVariants.slide01Preview')}{activeVariant.angleLabel})
                    </div>
                    <div className="p-4 rounded-md bg-gradient-to-b from-[#0E181E] to-[#070B0E] border border-[#24353F] space-y-1.5">
                      <div className="font-display text-xl font-bold text-[#F1F5F6] leading-tight">
                        {activeVariant.coverHeadline}
                      </div>
                      <p className="text-xs text-[#C6D4DB] leading-relaxed">
                        {activeVariant.coverSubline}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:carouselHookVariants.pairedInstagramCaption')}</div>
                    <div className="p-3 rounded-md bg-[#0B1217] border border-[#1A2830] text-xs text-[#DCE5EA] whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                      {activeVariant.pairedCaption}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onApplyVariant(activeVariant);
                      onClose();
                    }}
                    className="w-full py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                  >{t('visual:carouselHookVariants.apply')}{activeVariant.angleLabel}{t('visual:carouselHookVariants.hookToSlide01Amp')}</button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="carousel-hook-variants-modal" onForceClose={onClose} lockScroll>
      {modalContent}
    </OverlayPortal>
  );
};
