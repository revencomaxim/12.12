import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { StudioCanvasLayoutMode } from '../../utils/scriptStudioUtils';
import {
  HERO_FORMAT_PREVIEWS,
  HERO_FORMAT_PREVIEW_ORDER,
  HERO_PREMISE_TITLE,
} from '../../utils/landingProofData';

export const HeroFormatPreview: React.FC = () => {
  const { t } = useLanguage();
  const [activeMode, setActiveMode] = useState<StudioCanvasLayoutMode>('talking_head');
  const [filmedShots, setFilmedShots] = useState<Record<string, boolean>>({
    'shot-01': true,
    'shot-02': false,
    'shot-03': false,
  });
  const [imgFailed, setImgFailed] = useState(false);

  const preview = HERO_FORMAT_PREVIEWS[activeMode];

  const toggleShotFilmed = (shotId: string) => {
    setFilmedShots((prev) => ({
      ...prev,
      [shotId]: !prev[shotId],
    }));
  };

  return (
    <div
      data-testid="hero-format-preview"
      className="rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
    >
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161B23] px-3.5 py-2.5 sm:px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-['Barlow_Condensed',sans-serif] uppercase tracking-[0.14em] text-zinc-400">
            <span className="text-[#38bdf8] font-semibold">
              {t('public.landing.proof.heroPreview.productionStudio')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{preview.shelfLabel}</span>
          </div>
          <p className="mt-0.5 truncate text-xs sm:text-[13px] font-semibold text-zinc-100">
            {HERO_PREMISE_TITLE}
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center rounded border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#34D399]">
          {preview.criticBadge}
        </span>
      </div>

      {/* 4-Format Deliverable Switcher */}
      <div
        role="tablist"
        aria-label={t('public.landing.proof.heroPreview.formatSwitcherAria')}
        className="grid grid-cols-2 sm:grid-cols-4 border-b border-white/[0.08] bg-[#0D1015]"
      >
        {HERO_FORMAT_PREVIEW_ORDER.map((mode) => {
          const item = HERO_FORMAT_PREVIEWS[mode];
          const isActive = mode === activeMode;
          return (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`hero-preview-tab-${mode}`}
              onClick={() => setActiveMode(mode)}
              className={`min-h-[44px] px-2.5 py-2 text-xs font-semibold transition-colors border-b-2 whitespace-nowrap ${
                isActive
                  ? 'border-[#38bdf8] bg-[#161B23] text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
              }`}
            >
              {item.tabLabel}
            </button>
          );
        })}
      </div>

      {/* Studio Sub-tabs & Format Spec Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#11151B] px-3.5 py-2 sm:px-4 text-[11px]">
        <div className="flex items-center gap-1.5 font-mono text-zinc-400">
          {preview.studioTabs.map((tab, idx) => (
            <React.Fragment key={tab}>
              <span className={idx === 0 ? 'text-zinc-100 font-semibold' : 'text-zinc-500'}>
                {tab}
              </span>
              {idx < preview.studioTabs.length - 1 && (
                <span aria-hidden="true" className="text-zinc-600">
                  |
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-zinc-400">{preview.formatBadge}</span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="text-[#38bdf8]">{preview.audioBadge}</span>
        </div>
      </div>

      {/* Mode-Specific Deliverable Canvas */}
      <div className="p-3 sm:p-4 min-h-[272px] sm:min-h-[296px]">
        {activeMode === 'talking_head' && preview.talkingHeadBeats && (
          <div className="space-y-2 sm:space-y-2.5">
            {preview.talkingHeadBeats.map((beat) => (
              <div
                key={beat.time}
                className="rounded-lg border border-white/[0.07] bg-[#161B23]/80 p-2.5 sm:p-3"
              >
                <div className="flex items-center justify-between gap-2 mb-0.5 sm:mb-1">
                  <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                    {beat.section}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">{beat.time}</span>
                </div>
                <p className="text-[12.5px] sm:text-[13px] leading-snug text-zinc-100">{beat.spoken}</p>
                <p className="mt-1 font-mono text-[10.5px] sm:text-[11px] text-zinc-400">{beat.cue}</p>
              </div>
            ))}
          </div>
        )}

        {activeMode === 'shot_list' && preview.shotListItems && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_118px] gap-3 items-start">
            <div className="space-y-2">
              {preview.shotListItems.map((shot) => {
                const isFilmed = Boolean(filmedShots[shot.id]);
                return (
                  <div
                    key={shot.id}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      isFilmed
                        ? 'border-[#10B981]/35 bg-[#10B981]/[0.06]'
                        : 'border-white/[0.07] bg-[#161B23]/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-['Barlow_Condensed',sans-serif] text-xs font-semibold uppercase tracking-[0.12em] text-[#38bdf8]">
                            {shot.shotNumber}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">{shot.time}</span>
                        </div>
                        <p className="mt-0.5 text-xs font-semibold text-zinc-100">
                          {shot.framing}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleShotFilmed(shot.id)}
                        aria-pressed={isFilmed}
                        aria-label={t('public.landing.proof.heroPreview.markShotAria', {
                          shot: shot.shotNumber,
                          state: isFilmed
                            ? t('public.landing.proof.heroPreview.stateNotFilmed')
                            : t('public.landing.proof.heroPreview.stateFilmed'),
                        })}
                        className={`shrink-0 min-h-[44px] min-w-[44px] -my-1.5 -mr-1 inline-flex items-center justify-center rounded-md border px-2 text-[11px] font-mono transition-colors ${
                          isFilmed
                            ? 'border-[#10B981]/45 bg-[#10B981]/15 text-[#34D399]'
                            : 'border-white/[0.1] bg-[#11151B] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {isFilmed
                          ? t('public.landing.proof.heroPreview.marked')
                          : t('public.landing.proof.heroPreview.mark')}
                      </button>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-zinc-300">
                      {shot.actionLighting}
                    </p>
                    <p className="mt-1 font-mono text-[10.5px] text-zinc-400">
                      {t('public.landing.proof.heroPreview.cutSfx', { sfx: shot.cutSfx })}
                    </p>
                  </div>
                );
              })}
            </div>

            {preview.storyboardRefFrame && (
              <figure className="rounded-lg border border-white/[0.08] bg-[#0D1015] p-2">
                <div className="relative aspect-[9/16] w-full max-w-[116px] mx-auto overflow-hidden rounded border border-white/[0.08] bg-[#161B23]">
                  {!imgFailed ? (
                    <img
                      src={preview.storyboardRefFrame.imageUrl}
                      alt={preview.storyboardRefFrame.alt}
                      width={360}
                      height={640}
                      loading="eager"
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center font-mono text-[10px] text-zinc-400">
                      <span>{t('public.landing.proof.heroPreview.refFrameFallback')}</span>
                      <span className="mt-1 text-[#38bdf8]">
                        {t('public.landing.proof.heroPreview.refFrameLight')}
                      </span>
                    </div>
                  )}
                </div>
                <figcaption className="mt-2 text-center">
                  <div className="font-mono text-[10px] text-zinc-300">
                    {preview.storyboardRefFrame.caption}
                  </div>
                  <div className="font-mono text-[10px] text-[#38bdf8]">
                    {t('public.landing.proof.heroPreview.optionalCost', {
                      cost: preview.storyboardRefFrame.creditCost,
                    })}
                  </div>
                </figcaption>
              </figure>
            )}
          </div>
        )}

        {activeMode === 'hybrid_storyboard' && preview.storyboardPairs && (
          <div className="space-y-2.5">
            {preview.storyboardPairs.map((pair) => (
              <div
                key={pair.time}
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-white/[0.07] bg-[#161B23]/80 p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                      {t('public.landing.proof.heroPreview.voiceoverHeading')}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">{pair.time}</span>
                  </div>
                  <p className="text-xs leading-snug text-zinc-100">{pair.voiceover}</p>
                </div>
                <div className="border-t sm:border-t-0 sm:border-l border-white/[0.07] pt-2 sm:pt-0 sm:pl-3">
                  <div className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400 mb-1">
                    {t('public.landing.proof.heroPreview.brollHeading')}
                  </div>
                  <p className="text-xs leading-snug text-zinc-300">{pair.broll}</p>
                  <p className="mt-1 font-mono text-[10.5px] text-[#38bdf8]">{pair.overlay}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeMode === 'dual_role_script' && preview.dualRoleLines && (
          <div className="space-y-2.5">
            {preview.dualRoleLines.map((row) => {
              const isEditor = row.speaker === 'EDITOR';
              return (
                <div
                  key={row.id}
                  className="rounded-lg border border-white/[0.07] bg-[#161B23]/80 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-['Barlow_Condensed',sans-serif] text-xs font-bold uppercase tracking-[0.14em] ${
                          isEditor ? 'text-[#38bdf8]' : 'text-zinc-200'
                        }`}
                      >
                        {row.speaker}
                      </span>
                      <span className="font-mono text-[10.5px] text-zinc-400">{row.eyeline}</span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">{row.time}</span>
                  </div>
                  <p className="text-[13px] leading-snug text-zinc-100">{row.line}</p>
                  <p className="mt-1 font-mono text-[10.5px] text-zinc-400">{row.cue}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Verification Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0D1015] px-3.5 py-2 sm:px-4 font-mono text-[11px] text-zinc-400">
        <span>{t('public.landing.proof.heroPreview.footerCredits')}</span>
        <span className="text-[#34D399]">{t('public.landing.proof.heroPreview.footerReady')}</span>
      </div>
    </div>
  );
};
