import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  FEATURE_ROTATION_INTERVAL_MS,
  LANDING_FEATURES,
  getCircularSlotOffset,
  stepFeatureIndex,
  type LandingFeatureItem,
} from '../../utils/landingMinimalModel';

interface FeaturePreviewProps {
  id: LandingFeatureItem['id'];
  active: boolean;
}

const FeatureMiniPreview: React.FC<FeaturePreviewProps> = ({ id, active }) => {
  const { t } = useLanguage();
  const animState = active ? 'ytm-mini-active' : 'ytm-mini-idle';

  if (id === 'videoradar') {
    return (
      <div className={`w-full h-full flex items-center justify-center gap-1.5 sm:gap-2.5 px-2 sm:px-3 py-2 ${animState}`}>
        {/* Average Reel Left */}
        <div className="w-[25%] sm:w-[26%] min-w-0 h-[132px] rounded-xl border border-white/[0.08] bg-[#191a1f] p-2 sm:p-2.5 flex flex-col justify-between opacity-55 overflow-hidden">
          <span className="font-mono text-[8.5px] sm:text-[9.5px] tabular-nums text-[#8a8f98] whitespace-nowrap truncate">
            {t('public.landing.carousel.previews.radar.avgLeft')}
          </span>
          <div className="space-y-1.5">
            <div className="h-1.5 w-4/5 rounded-full bg-white/15" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/[0.08]" />
          </div>
          <span className="font-mono text-[8.5px] sm:text-[9.5px] tabular-nums text-[#8a8f98] whitespace-nowrap truncate">
            {t('public.landing.carousel.previews.radar.viewsLeft')}
          </span>
        </div>

        {/* Breakout Center 9:16 Card */}
        <div className="ytm-mini-radar-card relative w-[46%] sm:w-[42%] min-w-0 h-[150px] rounded-xl border border-[#22c55e]/45 bg-gradient-to-b from-[#161a1d] via-[#111215] to-[#08090a] px-2.5 py-2.5 flex flex-col justify-between shadow-[0_14px_34px_-14px_rgba(34,197,94,0.3)] overflow-hidden">
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="inline-flex items-center rounded-md bg-[#22c55e]/15 px-1.5 py-0.5 font-mono text-[9px] sm:text-[9.5px] font-semibold tabular-nums text-[#22c55e] whitespace-nowrap shrink-0">
              {t('public.landing.carousel.previews.radar.avgCenter')}
            </span>
            <span className="font-mono text-[9px] sm:text-[9.5px] tabular-nums text-[#8a8f98] shrink-0">9:16</span>
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="text-[10.5px] sm:text-[11px] font-medium leading-snug text-[#f7f8f8]">
              {t('public.landing.carousel.previews.radar.centerTitle')}
            </div>
            <div className="h-1 w-2/3 rounded-full bg-[#22c55e]/35" />
          </div>
          <div className="flex items-center justify-between gap-1.5 min-w-0 font-mono text-[9px] sm:text-[10px] tabular-nums">
            <span className="font-semibold text-[#f7f8f8] whitespace-nowrap shrink-0">
              {t('public.landing.carousel.previews.radar.viewsCenter')}
            </span>
            <span className="text-[#22c55e] whitespace-nowrap truncate min-w-0 text-right">
              {t('public.landing.carousel.previews.radar.breakout')}
            </span>
          </div>
        </div>

        {/* Average Reel Right */}
        <div className="w-[25%] sm:w-[26%] min-w-0 h-[132px] rounded-xl border border-white/[0.08] bg-[#191a1f] p-2 sm:p-2.5 flex flex-col justify-between opacity-55 overflow-hidden">
          <span className="font-mono text-[8.5px] sm:text-[9.5px] tabular-nums text-[#8a8f98] whitespace-nowrap truncate">
            {t('public.landing.carousel.previews.radar.avgRight')}
          </span>
          <div className="space-y-1.5">
            <div className="h-1.5 w-3/4 rounded-full bg-white/15" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/[0.08]" />
          </div>
          <span className="font-mono text-[8.5px] sm:text-[9.5px] tabular-nums text-[#8a8f98] whitespace-nowrap truncate">
            {t('public.landing.carousel.previews.radar.viewsRight')}
          </span>
        </div>
      </div>
    );
  }

  if (id === 'ask_ai_brief') {
    return (
      <div className={`w-full h-full grid grid-cols-12 gap-2.5 px-3.5 py-2.5 items-center ${animState}`}>
        {/* Left: Isolated 3s Viral Structure */}
        <div className="col-span-5 h-full rounded-xl border border-white/[0.09] bg-[#191a1f] p-2.5 flex flex-col justify-between">
          <div className="font-mono text-[9.5px] uppercase tracking-wide text-[#8a8f98]">
            {t('public.landing.carousel.previews.askAi.structureLabel')}
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[#f7f8f8] leading-snug">
              {t('public.landing.carousel.previews.askAi.structureTitle')}
            </div>
            <p className="mt-1 text-[10px] leading-snug text-[#8a8f98]">
              {t('public.landing.carousel.previews.askAi.structureDesc')}
            </p>
          </div>
          <span className="inline-flex w-fit items-center rounded-md border border-white/[0.12] bg-[#111215] px-2 py-0.5 font-mono text-[9.5px] text-[#d0d6e0]">
            {t('public.landing.carousel.previews.askAi.applyBadge')}
          </span>
        </div>

        {/* Right: 3 Concise Hook Rewrites */}
        <div className="col-span-7 flex flex-col justify-center gap-1.5">
          <div className="ytm-mini-hook-patch rounded-lg border border-white/[0.16] bg-[#191a1f] px-2.5 py-1.5">
            <div className="font-mono text-[9px] text-[#22c55e]">
              {t('public.landing.carousel.previews.askAi.hook1Badge')}
            </div>
            <div className="text-[11px] font-medium text-[#f7f8f8] truncate">
              {t('public.landing.carousel.previews.askAi.hook1Text')}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#111215] px-2.5 py-1.5">
            <div className="font-mono text-[9px] text-[#8a8f98]">
              {t('public.landing.carousel.previews.askAi.hook2Badge')}
            </div>
            <div className="text-[11px] text-[#d0d6e0] truncate">
              {t('public.landing.carousel.previews.askAi.hook2Text')}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.08] bg-[#111215] px-2.5 py-1.5">
            <div className="font-mono text-[9px] text-[#8a8f98]">
              {t('public.landing.carousel.previews.askAi.hook3Badge')}
            </div>
            <div className="text-[11px] text-[#d0d6e0] truncate">
              {t('public.landing.carousel.previews.askAi.hook3Text')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (id === 'script_studio') {
    return (
      <div className={`w-full h-full flex flex-col justify-center gap-2 px-3.5 py-2.5 ${animState}`}>
        {/* Red AI Slop crossed out */}
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] px-3 py-2">
          <div className="flex items-center justify-between font-mono text-[9.5px]">
            <span className="font-semibold text-rose-400">
              {t('public.landing.carousel.previews.script.slopBadge')}
            </span>
            <span className="text-[#8a8f98]">
              {t('public.landing.carousel.previews.script.genericFiller')}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-rose-200/75 line-through decoration-rose-400/80 truncate">
            {t('public.landing.carousel.previews.script.slopLine')}
          </p>
        </div>

        {/* Natural Spoken Voice Match */}
        <div className="ytm-mini-beat-1 rounded-xl border border-[#22c55e]/35 bg-[#191a1f] px-3 py-2.5 space-y-1">
          <div className="flex items-center justify-between font-mono text-[9.5px]">
            <span className="inline-flex items-center rounded bg-[#22c55e]/15 px-1.5 py-0.5 font-semibold text-[#22c55e] tabular-nums">
              {t('public.landing.carousel.previews.script.voiceMatch')}
            </span>
            <span className="text-[#8a8f98] tabular-nums">
              {t('public.landing.carousel.previews.script.durationSpoken')}
            </span>
          </div>
          <p className="text-[11.5px] font-medium text-[#f7f8f8] leading-snug">
            {t('public.landing.carousel.previews.script.matchedLine')}
          </p>
        </div>
      </div>
    );
  }

  if (id === 'visual_studio') {
    return (
      <div className={`w-full h-full grid grid-cols-3 gap-2.5 px-3.5 py-2.5 items-center ${animState}`}>
        {[
          {
            time: t('public.landing.carousel.previews.visual.frame1Time'),
            label: t('public.landing.carousel.previews.visual.frame1Label'),
            note: t('public.landing.carousel.previews.visual.frame1Note'),
          },
          {
            time: t('public.landing.carousel.previews.visual.frame2Time'),
            label: t('public.landing.carousel.previews.visual.frame2Label'),
            note: t('public.landing.carousel.previews.visual.frame2Note'),
          },
          {
            time: t('public.landing.carousel.previews.visual.frame3Time'),
            label: t('public.landing.carousel.previews.visual.frame3Label'),
            note: t('public.landing.carousel.previews.visual.frame3Note'),
          },
        ].map((frame, i) => (
          <div
            key={frame.time}
            className={`h-[142px] rounded-xl border p-2 flex flex-col justify-between ${
              i === 0
                ? 'ytm-mini-frame-916 border-white/[0.18] bg-[#191a1f]'
                : 'border-white/[0.09] bg-[#111215]'
            }`}
          >
            <div className="flex items-center justify-between font-mono text-[9px] tabular-nums">
              <span className={i === 0 ? 'text-[#f7f8f8] font-semibold' : 'text-[#8a8f98]'}>
                {frame.time}
              </span>
              <span className="text-[#8a8f98]">9:16</span>
            </div>
            <svg
              aria-hidden="true"
              viewBox="0 0 64 56"
              className="w-full h-11 opacity-80"
            >
              <rect
                x="4"
                y="4"
                width="56"
                height="48"
                rx="6"
                fill="#08090a"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="1"
              />
              {i === 0 && (
                <circle
                  cx="32"
                  cy="26"
                  r="11"
                  fill="none"
                  stroke="#d0d6e0"
                  strokeWidth="1.2"
                  opacity="0.7"
                />
              )}
              {i === 1 && (
                <path
                  d="M14 36 L26 22 L38 30 L50 18"
                  fill="none"
                  stroke="#d0d6e0"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              )}
              {i === 2 && (
                <>
                  <line x1="32" y1="8" x2="32" y2="48" stroke="#22c55e" strokeWidth="1.2" />
                  <rect x="12" y="18" width="14" height="20" rx="2" fill="rgba(255,255,255,0.08)" />
                  <rect x="38" y="18" width="14" height="20" rx="2" fill="rgba(34,197,94,0.22)" />
                </>
              )}
            </svg>
            <div>
              <div className="text-[10.5px] font-semibold text-[#f7f8f8] leading-tight truncate">
                {frame.label}
              </div>
              <div className="text-[9px] text-[#8a8f98] truncate">{frame.note}</div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`w-full h-full flex flex-col justify-center gap-2 px-4 py-2.5 ${animState}`}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] text-[#8a8f98]">
            {t('public.landing.carousel.previews.pulse.label')}
          </div>
          <div className="text-xl font-bold tracking-tight text-[#f7f8f8] tabular-nums">
            618.4K
          </div>
        </div>
        <span className="ytm-mini-kpi-pulse inline-flex items-center rounded-md bg-[#22c55e]/15 px-2 py-1 font-mono text-[10.5px] font-semibold text-[#22c55e] tabular-nums whitespace-nowrap">
          {t('public.landing.carousel.previews.pulse.badge')}
        </span>
      </div>

      <svg
        aria-hidden="true"
        viewBox="0 0 280 72"
        className="w-full h-[70px] overflow-visible"
      >
        <defs>
          <linearGradient id="ytmPulseEmeraldFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22c55e" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1="0" y1="62" x2="280" y2="62" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        <line x1="0" y1="34" x2="280" y2="34" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        <path
          d="M4 58 L46 54 L90 52 L134 46 L176 40 L218 22 L272 10 L272 66 L4 66 Z"
          fill="url(#ytmPulseEmeraldFill)"
        />
        <path
          className="ytm-mini-pulse-line"
          d="M4 58 L46 54 L90 52 L134 46 L176 40 L218 22 L272 10"
          fill="none"
          stroke="#22c55e"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="272" cy="10" r="4" fill="#22c55e" />
      </svg>
    </div>
  );
};

export interface FeatureSplitCarouselProps {
  autoRotateMs?: number;
}

export const FeatureSplitCarousel: React.FC<FeatureSplitCarouselProps> = ({
  autoRotateMs = FEATURE_ROTATION_INTERVAL_MS,
}) => {
  const { t } = useLanguage();
  const total = LANDING_FEATURES.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHoverOrFocusPaused, setIsHoverOrFocusPaused] = useState(false);
  const [manualTogglePaused, setManualTogglePaused] = useState(false);
  const [userStoppedAutoplay, setUserStoppedAutoplay] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isDesktopFinePointer, setIsDesktopFinePointer] = useState(false);

  const mobileTrackRef = useRef<HTMLDivElement | null>(null);
  const mobileSyncRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktopMq = window.matchMedia('(min-width: 768px) and (pointer: fine)');
    const syncMedia = () => {
      setPrefersReducedMotion(reducedMq.matches);
      setIsDesktopFinePointer(desktopMq.matches);
    };
    syncMedia();
    reducedMq.addEventListener('change', syncMedia);
    desktopMq.addEventListener('change', syncMedia);
    return () => {
      reducedMq.removeEventListener('change', syncMedia);
      desktopMq.removeEventListener('change', syncMedia);
    };
  }, []);

  const isAutoplayActive =
    isDesktopFinePointer &&
    !prefersReducedMotion &&
    !userStoppedAutoplay &&
    !manualTogglePaused &&
    !isHoverOrFocusPaused &&
    autoRotateMs > 0;

  useEffect(() => {
    if (!isAutoplayActive) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => stepFeatureIndex(prev, 1, total));
    }, autoRotateMs);
    return () => window.clearInterval(timer);
  }, [autoRotateMs, isAutoplayActive, total]);

  useEffect(() => {
    return () => {
      if (mobileSyncRafRef.current !== null) {
        window.cancelAnimationFrame(mobileSyncRafRef.current);
      }
    };
  }, []);

  const scrollMobileTrackToIndex = useCallback((index: number) => {
    const track = mobileTrackRef.current;
    if (!track) return;
    const cardEl = track.children[index] as HTMLElement | undefined;
    if (!cardEl) return;
    const targetLeft = Math.max(0, cardEl.offsetLeft - (track.clientWidth - cardEl.clientWidth) / 2);
    track.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, []);

  const handleUserSelectIndex = useCallback(
    (index: number) => {
      setUserStoppedAutoplay(true);
      setActiveIndex(index);
      scrollMobileTrackToIndex(index);
    },
    [scrollMobileTrackToIndex]
  );

  const handleUserStep = useCallback(
    (delta: number) => {
      setUserStoppedAutoplay(true);
      setActiveIndex((prev) => {
        const next = stepFeatureIndex(prev, delta, total);
        scrollMobileTrackToIndex(next);
        return next;
      });
    },
    [scrollMobileTrackToIndex, total]
  );

  const handleToggleAutoplay = useCallback(() => {
    if (userStoppedAutoplay || manualTogglePaused) {
      setUserStoppedAutoplay(false);
      setManualTogglePaused(false);
    } else {
      setManualTogglePaused(true);
    }
  }, [manualTogglePaused, userStoppedAutoplay]);

  const handleMobileTrackScroll = useCallback(() => {
    const track = mobileTrackRef.current;
    if (!track) return;
    if (mobileSyncRafRef.current !== null) {
      window.cancelAnimationFrame(mobileSyncRafRef.current);
    }
    mobileSyncRafRef.current = window.requestAnimationFrame(() => {
      const trackCenter = track.scrollLeft + track.clientWidth / 2;
      let closestIdx = 0;
      let minDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < track.children.length; i += 1) {
        const child = track.children[i] as HTMLElement;
        const childCenter = child.offsetLeft + child.clientWidth / 2;
        const dist = Math.abs(childCenter - trackCenter);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = i;
        }
      }
      setActiveIndex((prev) => (prev === closestIdx ? prev : closestIdx));
    });
  }, []);

  return (
    <section
      id="features"
      aria-label={t('public.landing.carousel.sectionAria')}
      data-testid="feature-split-carousel"
      data-active-index={activeIndex}
      data-active-feature={LANDING_FEATURES[activeIndex]?.id}
      data-autoplay-stopped={userStoppedAutoplay ? 'true' : 'false'}
      data-autoplay-active={isAutoplayActive ? 'true' : 'false'}
      className="relative w-full overflow-x-clip scroll-mt-16"
      onMouseEnter={() => setIsHoverOrFocusPaused(true)}
      onMouseLeave={() => setIsHoverOrFocusPaused(false)}
      onFocus={() => setIsHoverOrFocusPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsHoverOrFocusPaused(false);
        }
      }}
    >
      {/* Named 5-Pill Selector Bar (contained horizontal scroll on mobile, >=44px tap targets) */}
      <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6">
        <div className="flex items-center justify-center gap-2">
          <div
            role="tablist"
            aria-label={t('public.landing.carousel.tablistAria')}
            className="flex items-center gap-1.5 overflow-x-auto py-1 max-w-full"
            style={{ scrollbarWidth: 'none' }}
          >
            {LANDING_FEATURES.map((feature, index) => {
              const isSelected = index === activeIndex;
              return (
                <button
                  key={feature.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`feature-pill-${feature.id}`}
                  onClick={() => handleUserSelectIndex(index)}
                  className={`ytm-no-active-scale relative inline-flex min-h-[44px] shrink-0 items-center justify-center overflow-hidden rounded-full border px-3.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-white/[0.18] bg-[#191a1f] text-[#f7f8f8]'
                      : 'border-white/[0.08] bg-[#111215] text-[#8a8f98] hover:border-white/[0.14] hover:text-[#d0d6e0]'
                  }`}
                >
                  <span>{t(`public.landing.carousel.features.${feature.id}.pillLabel`)}</span>
                  {isSelected && isAutoplayActive && (
                    <span
                      key={`pill-progress-${activeIndex}`}
                      aria-hidden="true"
                      style={{ '--ytm-pill-duration': `${autoRotateMs}ms` } as React.CSSProperties}
                      className="ytm-pill-progress-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[#7c3aed]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Desktop-only WCAG 2.2.2 Pause / Play toggle */}
          <button
            type="button"
            data-testid="carousel-autoplay-toggle"
            aria-label={
              isAutoplayActive
                ? t('public.landing.carousel.pauseAria')
                : t('public.landing.carousel.resumeAria')
            }
            aria-pressed={!isAutoplayActive}
            onClick={handleToggleAutoplay}
            className="ytm-no-active-scale hidden md:inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.09] bg-[#111215] text-[#8a8f98] hover:border-white/[0.16] hover:text-[#f7f8f8] transition-colors cursor-pointer"
          >
            {isAutoplayActive ? (
              <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor">
                <rect x="3" y="2.5" width="3.5" height="11" rx="1" />
                <rect x="9.5" y="2.5" width="3.5" height="11" rx="1" />
              </svg>
            ) : (
              <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor">
                <path d="M4 2.5L13 8L4 13.5V2.5Z" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Desktop (>= md): 3-Split Coverflow Stage (Left + Center + Right) */}
      <div className="hidden md:block mt-3">
        <div className="relative mx-auto w-full max-w-[1200px] h-[296px] lg:h-[304px] flex items-center justify-center">
          {LANDING_FEATURES.map((feature, index) => {
            const offset = getCircularSlotOffset(index, activeIndex, total);
            const slotRole =
              offset === 0
                ? 'center'
                : offset === -1
                  ? 'left'
                  : offset === 1
                    ? 'right'
                    : 'offstage';
            const isCenter = slotRole === 'center';
            const isAdjacent = slotRole === 'left' || slotRole === 'right';
            const isVisible = isCenter || isAdjacent;
            const fPill = t(`public.landing.carousel.features.${feature.id}.pillLabel`);
            const fTitle = t(`public.landing.carousel.features.${feature.id}.title`);
            const fMetric = t(`public.landing.carousel.features.${feature.id}.metricLabel`);
            const fCaption = t(`public.landing.carousel.features.${feature.id}.caption`);

            const slotClass =
              slotRole === 'center'
                ? 'ytm-split-slot-center z-20 opacity-100 border-white/[0.16] bg-[#111215]'
                : slotRole === 'left'
                  ? 'ytm-split-slot-left z-10 opacity-45 hover:opacity-70 border-white/[0.09] bg-[#111215] cursor-pointer'
                  : slotRole === 'right'
                    ? 'ytm-split-slot-right z-10 opacity-45 hover:opacity-70 border-white/[0.09] bg-[#111215] cursor-pointer'
                    : offset < 0
                      ? 'ytm-split-slot-far-left z-0 opacity-0 pointer-events-none border-transparent bg-[#111215]'
                      : 'ytm-split-slot-far-right z-0 opacity-0 pointer-events-none border-transparent bg-[#111215]';

            return (
              <div
                key={feature.id}
                data-testid={`feature-card-${feature.id}`}
                data-slot={slotRole}
                aria-hidden={!isVisible}
                style={
                  isCenter
                    ? {
                        backgroundImage:
                          'radial-gradient(65% 50% at 50% 0%, rgba(124, 58, 237, 0.14) 0%, rgba(17, 18, 21, 0) 100%)',
                      }
                    : undefined
                }
                className={`ytm-split-card absolute top-1/2 left-1/2 w-[520px] lg:w-[580px] h-[278px] lg:h-[286px] rounded-2xl border overflow-hidden select-none ${slotClass}`}
              >
                {isAdjacent ? (
                  <button
                    type="button"
                    data-testid={`feature-slot-trigger-${slotRole}`}
                    aria-label={
                      slotRole === 'left'
                        ? t('public.landing.carousel.prevFeatureAria', { title: fTitle })
                        : t('public.landing.carousel.nextFeatureAria', { title: fTitle })
                    }
                    onClick={() => handleUserStep(slotRole === 'left' ? -1 : 1)}
                    className="ytm-no-active-scale w-full h-full flex flex-col justify-between p-4 text-left focus-visible:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#d0d6e0] whitespace-nowrap">
                        {fPill} · {fTitle}
                      </span>
                      <span className="font-mono text-[10.5px] text-[#8a8f98] tabular-nums whitespace-nowrap">
                        {fMetric}
                      </span>
                    </div>

                    <div className="my-2.5 flex-1 min-h-0 rounded-xl border border-white/[0.08] bg-[#08090a] overflow-hidden">
                      <FeatureMiniPreview id={feature.id} active={false} />
                    </div>

                    <p className="text-sm font-semibold text-[#d0d6e0] truncate">
                      {fCaption}
                    </p>
                  </button>
                ) : (
                  <div className="w-full h-full flex flex-col justify-between p-4 lg:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f7f8f8] whitespace-nowrap">
                        {fPill} · {fTitle}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#22c55e] tabular-nums whitespace-nowrap">
                        {fMetric}
                      </span>
                    </div>

                    <div className="my-2.5 flex-1 min-h-0 rounded-xl border border-white/[0.09] bg-[#08090a] overflow-hidden">
                      <FeatureMiniPreview id={feature.id} active={isCenter} />
                    </div>

                    <p
                      data-testid="feature-active-caption"
                      className="text-base font-semibold tracking-tight text-[#f7f8f8] text-center truncate"
                    >
                      {fCaption}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop Compact Prev / Next Controls (>=44x44px) */}
        <div className="mt-1 flex items-center justify-center gap-2">
          <button
            type="button"
            data-testid="carousel-prev-btn"
            aria-label={t('public.landing.carousel.prevAria')}
            onClick={() => handleUserStep(-1)}
            className="ytm-no-active-scale inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.09] bg-[#111215] text-[#8a8f98] hover:border-white/[0.16] hover:text-[#f7f8f8] transition-colors cursor-pointer"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>

          <button
            type="button"
            data-testid="carousel-next-btn"
            aria-label={t('public.landing.carousel.nextAria')}
            onClick={() => handleUserStep(1)}
            className="ytm-no-active-scale inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.09] bg-[#111215] text-[#8a8f98] hover:border-white/[0.16] hover:text-[#f7f8f8] transition-colors cursor-pointer"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile (< md): Native Scroll-Snap Track (84vw active card + next card peeking, ZERO auto-rotation) */}
      <div className="md:hidden mt-2.5">
        <div
          ref={mobileTrackRef}
          onScroll={handleMobileTrackScroll}
          data-testid="mobile-feature-snap-track"
          className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1"
          style={{ scrollbarWidth: 'none' }}
        >
          {LANDING_FEATURES.map((feature, index) => {
            const isSelected = index === activeIndex;
            const fPill = t(`public.landing.carousel.features.${feature.id}.pillLabel`);
            const fTitle = t(`public.landing.carousel.features.${feature.id}.title`);
            const fMetric = t(`public.landing.carousel.features.${feature.id}.metricLabel`);
            const fCaption = t(`public.landing.carousel.features.${feature.id}.caption`);
            return (
              <div
                key={feature.id}
                data-testid={`mobile-feature-card-${feature.id}`}
                style={
                  isSelected
                    ? {
                        backgroundImage:
                          'radial-gradient(65% 50% at 50% 0%, rgba(124, 58, 237, 0.14) 0%, rgba(17, 18, 21, 0) 100%)',
                      }
                    : undefined
                }
                className={`w-[84vw] max-w-[340px] shrink-0 snap-center rounded-2xl border p-3.5 flex flex-col justify-between h-[264px] transition-colors ${
                  isSelected
                    ? 'border-white/[0.16] bg-[#111215]'
                    : 'border-white/[0.09] bg-[#111215]/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#f7f8f8] whitespace-nowrap">
                    {fPill} · {fTitle}
                  </span>
                  <span className="font-mono text-[10.5px] font-medium text-[#22c55e] tabular-nums whitespace-nowrap">
                    {fMetric}
                  </span>
                </div>

                <div className="my-2 flex-1 min-h-0 rounded-xl border border-white/[0.08] bg-[#08090a] overflow-hidden">
                  <FeatureMiniPreview id={feature.id} active={isSelected} />
                </div>

                <p className="text-sm font-semibold text-[#f7f8f8] text-center truncate">
                  {fCaption}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
