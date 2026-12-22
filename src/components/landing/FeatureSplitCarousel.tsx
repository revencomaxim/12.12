import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  const animState = active ? 'ytm-mini-active' : 'ytm-mini-idle';

  if (id === 'videoradar') {
    return (
      <div className={`w-full h-full flex items-center justify-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 ${animState}`}>
        <div className="w-[23%] sm:w-[27%] h-[112px] sm:h-[116px] rounded-lg border border-white/[0.07] bg-[#13171F] p-2 flex flex-col justify-between opacity-55">
          <div className="text-[9px] font-mono tabular-nums text-zinc-500">1.2x</div>
          <div className="space-y-1">
            <div className="h-1.5 w-3/4 rounded-full bg-white/10" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/[0.06]" />
          </div>
          <div className="text-[9px] font-mono tabular-nums text-zinc-500">38K</div>
        </div>

        <div className="ytm-mini-radar-card relative w-[48%] sm:w-[38%] h-[128px] sm:h-[132px] rounded-xl border border-[#F59E0B]/55 bg-gradient-to-b from-[#1E1A14] via-[#151820] to-[#0E1117] p-2 sm:p-2.5 flex flex-col justify-between shadow-[0_12px_30px_-10px_rgba(245,158,11,0.32)]">
          <div className="flex items-center justify-between gap-1">
            <span className="font-mono text-[9.5px] sm:text-[10px] font-bold tracking-tight text-[#F59E0B] tabular-nums whitespace-nowrap">
              4.8x OUTLIER
            </span>
            <span className="font-mono text-[9px] text-[#34D399] tabular-nums whitespace-nowrap">29s</span>
          </div>
          <div className="space-y-1.5">
            <div className="h-2 w-10/12 rounded-full bg-white/20" />
            <div className="h-1.5 w-7/12 rounded-full bg-[#F59E0B]/40" />
          </div>
          <div className="flex items-center justify-between gap-1 text-[9.5px] sm:text-[10px] font-mono tabular-nums whitespace-nowrap">
            <span className="text-zinc-200 font-semibold">412K</span>
            <span className="text-[#F59E0B]">Adapt →</span>
          </div>
        </div>

        <div className="w-[23%] sm:w-[27%] h-[112px] sm:h-[116px] rounded-lg border border-white/[0.07] bg-[#13171F] p-2 flex flex-col justify-between opacity-55">
          <div className="text-[9px] font-mono tabular-nums text-zinc-500">2.1x</div>
          <div className="space-y-1">
            <div className="h-1.5 w-2/3 rounded-full bg-white/10" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/[0.06]" />
          </div>
          <div className="text-[9px] font-mono tabular-nums text-zinc-500">84K</div>
        </div>
      </div>
    );
  }

  if (id === 'ask_ai_brief') {
    return (
      <div className={`w-full h-full flex flex-col justify-center gap-2 px-4 ${animState}`}>
        <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#0D1016] px-3 py-2">
          <span className="text-[11px] text-zinc-300 truncate">
            &ldquo;Make the opener sharper for solo filmmakers&rdquo;
          </span>
          <span className="font-mono text-[10px] font-semibold text-[#F59E0B] shrink-0 ml-2">
            AI
          </span>
        </div>

        <div className="ytm-mini-hook-patch rounded-xl border border-[#F59E0B]/45 bg-[#191713] px-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-[#F59E0B] font-semibold">Hook Patch Applied</span>
            <span className="text-[#34D399]">0:00–0:03</span>
          </div>
          <div className="text-xs font-semibold text-white leading-snug">
            &ldquo;Turn off the ceiling bulb. Keep one lamp 45° off cheek.&rdquo;
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px] text-zinc-400">
          <div className="rounded border border-white/[0.07] bg-[#12161E] px-2 py-1 text-center text-zinc-200">
            01 Hook
          </div>
          <div className="rounded border border-white/[0.07] bg-[#12161E] px-2 py-1 text-center">
            02 Proof
          </div>
          <div className="rounded border border-white/[0.07] bg-[#12161E] px-2 py-1 text-center">
            03 Payoff
          </div>
        </div>
      </div>
    );
  }

  if (id === 'script_studio') {
    return (
      <div className={`w-full h-full flex flex-col justify-center gap-2 px-4 ${animState}`}>
        <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
          <span>Voice DNA · Direct</span>
          <span className="text-[#34D399] tabular-nums">28s · 3 beats</span>
        </div>

        <div className="space-y-1.5">
          <div className="ytm-mini-beat-1 rounded-lg border border-[#F59E0B]/50 bg-[#1B1813] px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-[#F59E0B] tabular-nums">0:00</span>
            <span className="text-[11px] font-medium text-white truncate flex-1">
              Kill the overhead light before pressing record.
            </span>
          </div>
          <div className="ytm-mini-beat-2 rounded-lg border border-white/[0.08] bg-[#12161E] px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-zinc-400 tabular-nums">0:06</span>
            <span className="text-[11px] text-zinc-300 truncate flex-1">
              Drop ISO to 400 and angle one warm key lamp.
            </span>
          </div>
          <div className="ytm-mini-beat-3 rounded-lg border border-white/[0.08] bg-[#12161E] px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-zinc-400 tabular-nums">0:19</span>
            <span className="text-[11px] text-zinc-300 truncate flex-1">
              Same room, same lens — instant cinema contrast.
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (id === 'visual_studio') {
    return (
      <div className={`w-full h-full flex items-center justify-center gap-3 px-4 ${animState}`}>
        <div className="ytm-mini-frame-916 relative h-[134px] w-[78px] rounded-xl border border-[#F59E0B]/55 bg-gradient-to-b from-[#251E14] via-[#131922] to-[#090B0E] p-2 flex flex-col justify-between overflow-hidden shrink-0">
          <svg
            aria-hidden="true"
            viewBox="0 0 78 134"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            <path
              d="M10 18V10H18M68 18V10H60M10 116V124H18M68 116V124H60"
              stroke="#F59E0B"
              strokeWidth="1.4"
              fill="none"
              opacity="0.7"
            />
            <circle cx="39" cy="54" r="14" stroke="#F59E0B" strokeWidth="1" fill="none" opacity="0.35" />
          </svg>
          <span className="relative font-mono text-[9px] font-bold text-[#F59E0B] tabular-nums">
            9:16
          </span>
          <span className="relative font-mono text-[8.5px] text-zinc-200 tabular-nums">
            28mm · f/2
          </span>
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="rounded-lg border border-white/[0.09] bg-[#12161E] px-2.5 py-2">
            <div className="flex items-center justify-between font-mono text-[9.5px]">
              <span className="text-[#F59E0B]">Shot 01</span>
              <span className="text-zinc-400">2700K Key</span>
            </div>
            <div className="mt-1 text-[11px] font-medium text-zinc-100 truncate">
              Tight push-in on desk lamp click
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.07] bg-[#10141B] px-2.5 py-2 opacity-80">
            <div className="flex items-center justify-between font-mono text-[9.5px]">
              <span className="text-zinc-300">Shot 02</span>
              <span className="text-zinc-500">Top-down</span>
            </div>
            <div className="mt-1 text-[11px] text-zinc-400 truncate">
              Before / after waveform reveal
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`w-full h-full flex flex-col justify-center gap-2.5 px-4 ${animState}`}>
      <div className="flex items-baseline justify-between">
        <div>
          <div className="font-mono text-[10px] text-zinc-400">7-Day Reel Views</div>
          <div className="text-2xl font-bold tracking-tight text-white tabular-nums">184.2K</div>
        </div>
        <div className="ytm-mini-kpi-pulse font-mono text-xs font-semibold text-[#34D399] tabular-nums">
          +38.4%
        </div>
      </div>

      <svg
        aria-hidden="true"
        viewBox="0 0 260 66"
        className="w-full h-[64px] overflow-visible"
      >
        <defs>
          <linearGradient id="ytmPulseFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M4 54 L48 46 L92 49 L136 30 L180 34 L224 16 L256 8 L256 64 L4 64 Z"
          fill="url(#ytmPulseFill)"
        />
        <path
          className="ytm-mini-pulse-line"
          d="M4 54 L48 46 L92 49 L136 30 L180 34 L224 16 L256 8"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="256" cy="8" r="4" fill="#F59E0B" />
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
  const total = LANDING_FEATURES.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchResumeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const rotateBy = useCallback(
    (delta: number) => {
      setActiveIndex((prev) => stepFeatureIndex(prev, delta, total));
    },
    [total]
  );

  useEffect(() => {
    if (isPaused || prefersReducedMotion || autoRotateMs <= 0) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => stepFeatureIndex(prev, 1, total));
    }, autoRotateMs);
    return () => window.clearInterval(timer);
  }, [autoRotateMs, isPaused, prefersReducedMotion, total]);

  useEffect(() => {
    return () => {
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
      }
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    setIsPaused(true);
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
      touchResumeTimerRef.current = null;
    }
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    touchStartXRef.current = null;
    if (startX !== null && endX !== null) {
      const dx = endX - startX;
      if (Math.abs(dx) >= 36) {
        rotateBy(dx < 0 ? 1 : -1);
      }
    }
    touchResumeTimerRef.current = window.setTimeout(() => {
      setIsPaused(false);
    }, 1800);
  };

  return (
    <section
      aria-label="YouTuMax feature showcase"
      data-testid="feature-split-carousel"
      data-active-index={activeIndex}
      data-active-feature={LANDING_FEATURES[activeIndex]?.id}
      className="relative w-full overflow-x-clip"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 3-Split Stage: Left (prev), Center (active), Right (next) */}
      <div className="relative mx-auto w-full max-w-[1160px] h-[276px] sm:h-[296px] lg:h-[304px] flex items-center justify-center">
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

          const slotClass =
            slotRole === 'center'
              ? 'ytm-split-slot-center z-20 opacity-100 border-[#F59E0B]/45 bg-[#12161E] shadow-[0_24px_64px_-22px_rgba(245,158,11,0.28)]'
              : slotRole === 'left'
                ? 'ytm-split-slot-left z-10 opacity-45 hover:opacity-70 border-white/[0.08] bg-[#0F131A] cursor-pointer'
                : slotRole === 'right'
                  ? 'ytm-split-slot-right z-10 opacity-45 hover:opacity-70 border-white/[0.08] bg-[#0F131A] cursor-pointer'
                  : offset < 0
                    ? 'ytm-split-slot-far-left z-0 opacity-0 pointer-events-none border-transparent bg-[#0F131A]'
                    : 'ytm-split-slot-far-right z-0 opacity-0 pointer-events-none border-transparent bg-[#0F131A]';

          return (
            <div
              key={feature.id}
              data-testid={`feature-card-${feature.id}`}
              data-slot={slotRole}
              aria-hidden={!isVisible}
              className={`ytm-split-card absolute top-1/2 left-1/2 w-[72%] sm:w-[410px] lg:w-[436px] h-[258px] sm:h-[278px] lg:h-[286px] rounded-2xl border overflow-hidden select-none ${slotClass}`}
            >
              {isAdjacent ? (
                <button
                  type="button"
                  data-testid={`feature-slot-trigger-${slotRole}`}
                  aria-label={
                    slotRole === 'left'
                      ? `Previous feature: ${feature.title}`
                      : `Next feature: ${feature.title}`
                  }
                  onClick={() => rotateBy(slotRole === 'left' ? -1 : 1)}
                  className="w-full h-full flex flex-col justify-between p-4 text-left focus-visible:outline-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold tracking-tight text-zinc-200 whitespace-nowrap">
                      {feature.title}
                    </span>
                    <span className="font-mono text-[10.5px] text-zinc-400 tabular-nums whitespace-nowrap">
                      {feature.metricLabel}
                    </span>
                  </div>

                  <div className="my-2 flex-1 min-h-0 rounded-xl border border-white/[0.06] bg-[#0A0D12] overflow-hidden">
                    <FeatureMiniPreview id={feature.id} active={false} />
                  </div>

                  <p className="text-sm font-semibold tracking-normal text-zinc-300 truncate">
                    {feature.caption}
                  </p>
                </button>
              ) : (
                <div className="w-full h-full flex flex-col justify-between p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-[13px] font-bold tracking-normal text-[#F59E0B] whitespace-nowrap">
                      {feature.title}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-zinc-400 tabular-nums whitespace-nowrap">
                      {feature.metricLabel}
                    </span>
                  </div>

                  <div className="my-2.5 flex-1 min-h-0 rounded-xl border border-white/[0.08] bg-[#0A0D12] overflow-hidden">
                    <FeatureMiniPreview id={feature.id} active={isCenter} />
                  </div>

                  <p
                    data-testid="feature-active-caption"
                    className="text-base sm:text-lg font-bold tracking-normal text-white text-center truncate"
                  >
                    {feature.caption}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Compact Accessible Controls (every target >= 44x44px) */}
      <div className="mt-1 flex items-center justify-center gap-1">
        <button
          type="button"
          data-testid="carousel-prev-btn"
          aria-label="Previous feature"
          onClick={() => rotateBy(-1)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        <div role="tablist" aria-label="Select feature preview" className="flex items-center">
          {LANDING_FEATURES.map((feature, index) => {
            const isSelected = index === activeIndex;
            return (
              <button
                key={feature.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`Show ${feature.title}`}
                data-testid={`carousel-dot-${feature.id}`}
                onClick={() => setActiveIndex(index)}
                className="inline-flex h-11 min-w-[44px] items-center justify-center cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className={`block h-1.5 rounded-full transition-all duration-300 ${
                    isSelected ? 'w-6 bg-[#F59E0B]' : 'w-1.5 bg-zinc-600 hover:bg-zinc-400'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="carousel-next-btn"
          aria-label="Next feature"
          onClick={() => rotateBy(1)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>
    </section>
  );
};
