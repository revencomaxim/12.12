import React, { useEffect, useState } from 'react';

interface ShowcaseReel {
  id: string;
  categoryLabel: string;
  badgeText: string;
  outlierBadge: string;
  signalBreakdown: string;
  title: string;
  views: string;
  hold: string;
  gradientClass: string;
  glowClass: string;
}

const RADAR_CATEGORIES = [
  'Storytelling',
  'Solo Filmmaking',
  'Visual Hooks',
  'Content Strategy',
] as const;

const SIMULATED_REELS: ShowcaseReel[] = [
  {
    id: 'reel-storytelling',
    categoryLabel: 'Storytelling',
    badgeText: 'Storytelling',
    outlierBadge: '11.8x OUTLIER',
    signalBreakdown: 'Hook: Visual Pattern Interrupt',
    title: 'The 3-Beat Storytelling Loop',
    views: '1.4M views',
    hold: '94% hold',
    gradientClass: 'from-[#2B1D0E] via-[#131118] to-[#08080C]',
    glowClass: 'bg-[radial-gradient(circle_at_30%_25%,rgba(245,158,11,0.28),transparent_55%)]',
  },
  {
    id: 'reel-filmmaking',
    categoryLabel: 'Solo Filmmaking',
    badgeText: 'Filmmaking',
    outlierBadge: '8.4x OUTLIER',
    signalBreakdown: 'Pacing: High Retention',
    title: 'How I Shoot Solo Cinema at Home',
    views: '684K views',
    hold: '89% hold',
    gradientClass: 'from-[#121D29] via-[#0E1018] to-[#07070B]',
    glowClass: 'bg-[radial-gradient(circle_at_70%_25%,rgba(56,189,248,0.22),transparent_55%)]',
  },
  {
    id: 'reel-hooks',
    categoryLabel: 'Visual Hooks',
    badgeText: 'Hook Craft',
    outlierBadge: '9.6x OUTLIER',
    signalBreakdown: 'Format: First-Person Story',
    title: 'Why Viewers Drop at 0:03',
    views: '920K views',
    hold: '91% hold',
    gradientClass: 'from-[#231426] via-[#120E18] to-[#07070B]',
    glowClass: 'bg-[radial-gradient(circle_at_50%_20%,rgba(245,158,11,0.22),transparent_55%)]',
  },
  {
    id: 'reel-strategy',
    categoryLabel: 'Content Strategy',
    badgeText: 'Creative Vlog',
    outlierBadge: '7.2x OUTLIER',
    signalBreakdown: 'Arc: Curiosity Payoff',
    title: 'Turning Boring Days Into Viral Reels',
    views: '512K views',
    hold: '87% hold',
    gradientClass: 'from-[#0F241E] via-[#0E1314] to-[#07070B]',
    glowClass: 'bg-[radial-gradient(circle_at_35%_30%,rgba(16,185,129,0.22),transparent_55%)]',
  },
];

export const VideoRadarShowcase: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SIMULATED_REELS.length);
    }, 3200);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div
      className="mt-8 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-4 sm:p-5"
      aria-label="Animated VideoRadar demonstration"
    >
      {/* Top Animated Category Strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {RADAR_CATEGORIES.map((category, idx) => {
            const isActive = idx === activeIndex;
            return (
              <span
                key={category}
                className={`rounded-full border px-3 py-1 font-mono text-[10.5px] font-medium transition-all duration-300 ${
                  isActive
                    ? 'border-amber-500/55 bg-amber-500/15 text-amber-400 shadow-[0_0_16px_-4px_rgba(245,158,11,0.45)]'
                    : 'border-white/[0.08] bg-[#111419] text-[#A1A1AA]'
                }`}
              >
                {category}
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.1em] text-[#71717A]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
          <span>SCANNING BREAKOUT REELS</span>
        </div>
      </div>

      {/* 4-Card Vertical Reel Showcase Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SIMULATED_REELS.map((reel, idx) => {
          const isScanned = idx === activeIndex;
          return (
            <div
              key={reel.id}
              className={`ytm-reel-card relative overflow-hidden rounded-xl border bg-[#090A0D] p-2.5 transition-all duration-500 ${
                isScanned
                  ? 'is-scanned -translate-y-1.5 scale-[1.02] border-amber-500/70 shadow-[0_18px_40px_-14px_rgba(245,158,11,0.28),0_0_0_1px_rgba(245,158,11,0.25)]'
                  : 'border-white/[0.08]'
              }`}
            >
              <div
                className={`relative aspect-[9/13] overflow-hidden rounded-lg bg-gradient-to-br ${reel.gradientClass}`}
              >
                {/* Atmospheric Lighting & Rule-of-Thirds Overlay */}
                <div className={`absolute inset-0 ${reel.glowClass}`} />
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-20">
                  <div className="border-r border-b border-white/20" />
                  <div className="border-r border-b border-white/20" />
                  <div className="border-b border-white/20" />
                  <div className="border-r border-b border-white/20" />
                  <div className="border-r border-b border-white/20" />
                  <div className="border-b border-white/20" />
                  <div className="border-r border-white/20" />
                  <div className="border-r border-white/20" />
                  <div />
                </div>

                <div className="ytm-reel-scan-line" />

                {/* Top Badges */}
                <div className="absolute top-2.5 right-2.5 left-2.5 flex items-center justify-between gap-1.5">
                  <span className="rounded bg-black/65 px-2 py-0.5 font-mono text-[9.5px] text-[#E4E4E7] backdrop-blur-sm">
                    {reel.badgeText}
                  </span>
                  <span className="rounded border border-amber-500/50 bg-amber-500/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.4)]">
                    {reel.outlierBadge}
                  </span>
                </div>

                {/* Floating Signal Breakdown */}
                <div
                  className={`absolute inset-x-2.5 top-1/2 -translate-y-1/2 rounded-lg border border-amber-500/40 bg-[#0B0D10]/90 px-2.5 py-2 backdrop-blur-md transition-all duration-300 ${
                    isScanned ? 'translate-y-[-50%] opacity-100' : 'pointer-events-none translate-y-[-40%] opacity-0'
                  }`}
                >
                  <div className="font-mono text-[9px] tracking-[0.1em] text-amber-400">
                    SIGNAL BREAKDOWN
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-[#F8FAFC]">
                    {reel.signalBreakdown}
                  </div>
                </div>

                {/* Bottom Title & Progress */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-3 pt-8">
                  <div className="text-xs font-semibold leading-snug text-[#F8FAFC]">
                    {reel.title}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#A1A1AA]">
                    <span>{reel.views}</span>
                    <span className="text-emerald-400">{reel.hold}</span>
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/15">
                    <div className="ytm-reel-progress-fill h-full rounded-full bg-amber-400" />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
