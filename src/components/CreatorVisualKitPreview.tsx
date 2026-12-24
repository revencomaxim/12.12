import React, { useEffect } from 'react';
import { Eye, Sparkles } from 'lucide-react';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import { CAROUSEL_FONT_COMBINATIONS } from '../utils/carouselPhotoUtils';
import { ensureDesignStudioFontsLoaded } from '../utils/onDemandFonts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CreatorVisualKitPreviewProps {
  visualKit: CreatorPersonalization['visualKit'];
  profileName: string;
  niche?: string;
  instagramHandle?: string;
}

export const CreatorVisualKitPreview: React.FC<CreatorVisualKitPreviewProps> = ({
  visualKit,
  profileName,
  niche,
  instagramHandle,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  useEffect(() => {
    ensureDesignStudioFontsLoaded();
  }, []);

  const pairing =
    CAROUSEL_FONT_COMBINATIONS.find((c) => c.id === visualKit.fontPairingId) ||
    CAROUSEL_FONT_COMBINATIONS[0];

  const scrimGradient =
    visualKit.scrimIntensity === 'deep'
      ? 'linear-gradient(180deg, rgba(6,8,12,0.45) 0%, rgba(6,8,12,0.88) 70%, rgba(5,7,10,0.96) 100%)'
      : visualKit.scrimIntensity === 'subtle'
        ? 'linear-gradient(180deg, rgba(6,8,12,0.12) 0%, rgba(6,8,12,0.52) 72%, rgba(5,7,10,0.72) 100%)'
        : 'linear-gradient(180deg, rgba(6,8,12,0.24) 0%, rgba(6,8,12,0.72) 70%, rgba(5,7,10,0.88) 100%)';

  const aspectClass =
    visualKit.defaultAspectRatio === '16:9'
      ? 'aspect-video max-w-[340px]'
      : visualKit.defaultAspectRatio === '3:4'
        ? 'aspect-[3/4] max-w-[270px]'
        : 'aspect-[4/5] max-w-[260px]';

  const slideCountDots = Array.from({ length: visualKit.defaultSlideCount }, (_, i) => i);
  const rawHandle = visualKit.watermarkHandle.trim() || (instagramHandle || '').trim();
  const watermarkText = rawHandle
    ? rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle}`
    : '@yourhandle';
  const cleanNicheSegment = (niche || '')
    .split(/[+·,&/|]/)[0]
    ?.trim()
    .slice(0, 26);
  const localizedNicheSegment = cleanNicheSegment
    ? translateNicheFromActiveLanguage(cleanNicheSegment)
    : '';
  const previewHeadline = localizedNicheSegment
    ? t('visual:visualKitPreview.headlineWithNiche', { niche: localizedNicheSegment })
    : t('visual:visualKitPreview.headlineDefault');

  return (
    <div
      data-testid="visual-kit-live-preview"
      className="rounded-3xl bg-[#0B0E14]/90 border border-white/[0.08] p-5 flex flex-col items-center justify-between gap-4 shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
    >
      <div className="w-full flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
          <Eye className="w-3.5 h-3.5 text-cyan-400" />
          <span>{t('visual:visualKitPreview.liveCoverPreview')}</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/[0.08] px-2.5 py-0.5 text-[11px] font-mono text-[#94A3B8] whitespace-nowrap shrink-0">
          <span>{visualKit.defaultAspectRatio}</span>
          <span>·</span>
          <span>{visualKit.defaultSlideCount}{' '}{t('visual:visualKitPreview.slides')}</span>
        </div>
      </div>

      <div
        className={`relative w-full ${aspectClass} rounded-2xl overflow-hidden border border-white/[0.12] bg-[#0F141C] flex flex-col justify-between p-5 transition-all duration-300 shadow-[0_20px_50px_rgba(0,0,0,0.6)]`}
      >
        {/* Simulated cinematic gradient backdrop tinted by primary + secondary kit hexes */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 22% 18%, ${visualKit.primaryAccentHex}38 0%, transparent 55%), radial-gradient(circle at 84% 78%, ${visualKit.secondaryAccentHex}28 0%, transparent 55%), linear-gradient(155deg, #161D29 0%, #0A0D12 100%)`,
          }}
        />
        {/* Dynamic Scrim Layer */}
        <div
          className="absolute inset-0 pointer-events-none transition-all duration-300"
          style={{ background: scrimGradient }}
        />

        {/* Top Slide Tag + Slide Count Dots */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
            style={{
              backgroundColor: `${visualKit.primaryAccentHex}22`,
              color: visualKit.primaryAccentHex,
              border: `1px solid ${visualKit.primaryAccentHex}45`,
              fontFamily: pairing.accentFont,
            }}
          >
            <Sparkles className="w-2.5 h-2.5" />
            {profileName || t('visual:auto.creatorKit')}
          </span>

          <div className="flex items-center gap-1">
            {slideCountDots.map((idx) => (
              <span
                key={idx}
                className="rounded-full transition-all"
                style={{
                  width: idx === 0 ? 14 : 4,
                  height: 4,
                  backgroundColor:
                    idx === 0 ? visualKit.primaryAccentHex : 'rgba(255,255,255,0.28)',
                }}
              />
            ))}
          </div>
        </div>

        {/* Center/Bottom Typography Preview */}
        <div className="relative z-10 space-y-2.5 mt-auto">
          <div
            className="text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{
              color: visualKit.secondaryAccentHex,
              fontFamily: pairing.accentFont,
            }}
          >{t('visual:visualKitPreview.k01CarouselCover')}</div>
          <div
            className="text-xl leading-[1.08] text-[#F8FAFC] break-words"
            style={{
              fontFamily: pairing.headlineFont,
              fontWeight: pairing.headlineWeight,
              textTransform: pairing.headlineTransform,
              letterSpacing: `${pairing.letterSpacing}em`,
              fontStyle: pairing.italic ? 'italic' : 'normal',
            }}
          >
            {previewHeadline}
          </div>
          <p
            className="text-xs leading-relaxed text-[#CBD5E1]/90"
            style={{ fontFamily: pairing.bodyFont }}
          >{t('visual:visualKitPreview.builtAutomaticallyFromYourActive')}</p>

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-white/[0.1]">
            {visualKit.showWatermark ? (
              <span
                className="text-[11px] font-mono tracking-wide"
                style={{ color: visualKit.secondaryAccentHex }}
              >
                {watermarkText}
              </span>
            ) : (
              <span className="text-[11px] text-[#64748B] italic">{t('visual:visualKitPreview.watermarkHidden')}</span>
            )}
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: visualKit.primaryAccentHex,
                color: '#090B0E',
              }}
            >{t('visual:visualKitPreview.swipe')}</span>
          </div>
        </div>
      </div>

      <div className="w-full grid grid-cols-3 gap-2 text-center pt-1">
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">{t('visual:visualKitPreview.headline')}</div>
          <div className="text-[11px] font-medium text-[#E2E8F0] truncate mt-0.5">
            {pairing.headlineFont}
          </div>
        </div>
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">{t('visual:visualKitPreview.body')}</div>
          <div className="text-[11px] font-medium text-[#E2E8F0] truncate mt-0.5">
            {pairing.bodyFont}
          </div>
        </div>
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">{t('visual:visualKitPreview.scrim')}</div>
          <div className="text-[11px] font-medium text-[#E2E8F0] capitalize mt-0.5">
            {visualKit.scrimIntensity}
          </div>
        </div>
      </div>
    </div>
  );
};
