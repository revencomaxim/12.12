import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Dna, Radar } from 'lucide-react';

export interface DnaTransitionBridgeProps {
  nicheLabel: string;
  onComplete: () => void;
  durationMs?: number;
}

/**
 * Post-Creator DNA onboarding completion bridge.
 * Shown strictly on fresh DNA submission (never on page refresh for returning users).
 * Auto-advances after ~2 seconds or immediately when clicking "Enter Workspace".
 */
export const DnaTransitionBridge: React.FC<DnaTransitionBridgeProps> = ({
  nicheLabel,
  onComplete,
  durationMs = 2000,
}) => {
  const [progress, setProgress] = useState(14);
  const cleanNiche = nicheLabel.trim() || 'your niche';

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setProgress(100);
    });
    const timer = window.setTimeout(() => {
      onComplete();
    }, durationMs);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [durationMs, onComplete]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="dna-transition-bridge"
      className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-[#0B0D10]/96 backdrop-blur-md"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#111419] p-6 sm:p-7 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Subtle Tungsten Amber ambient highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-72 h-40 rounded-full bg-amber-500/15 blur-3xl"
        />

        <div className="relative space-y-5">
          {/* Icon + Eyebrow */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-amber-400">
              <Dna className="w-3.5 h-3.5" />
              <span>Creator DNA Locked</span>
            </div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#A1A1AA]">
              <Radar className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
              <span>01 Discover</span>
            </span>
          </div>

          {/* Main Bridge Headline */}
          <div className="space-y-2">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#F8FAFC] leading-snug">
              Locking in your Creator DNA → Tuning VideoRadar to{' '}
              <span className="text-amber-400">{cleanNiche}</span>...
            </h1>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              Calibrating your Discover feed, outlier benchmarks, and AI Agent voice profile.
            </p>
          </div>

          {/* Slim Animated Progress Bar */}
          <div className="space-y-2">
            <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] ease-out"
                style={{
                  width: `${progress}%`,
                  transitionDuration: `${Math.max(400, durationMs - 150)}ms`,
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5 text-[#D4D4D8]">
                <CheckCircle2 className="w-3 h-3 text-amber-400" />
                Voice &amp; niche synced
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3 text-amber-400/80" />
                VideoRadar ready
              </span>
            </div>
          </div>

          {/* Instant Skip CTA */}
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              data-testid="dna-bridge-enter-workspace-btn"
              onClick={onComplete}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[#F59E0B] hover:bg-amber-400 text-xs font-semibold text-[#0B0D10] cursor-pointer transition-colors"
            >
              <span>Enter Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
