import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Video, X } from 'lucide-react';
import type { FilmModeShotCard } from '../../utils/reelProjectStages';

export interface MobileFilmModeOverlayProps {
  open: boolean;
  projectTitle: string;
  shots: FilmModeShotCard[];
  initialShotIndex?: number;
  onClose: () => void;
}

export const MobileFilmModeOverlay: React.FC<MobileFilmModeOverlayProps> = ({
  open,
  projectTitle,
  shots,
  initialShotIndex = 0,
  onClose,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentIndex(Math.max(0, Math.min(shots.length - 1, initialShotIndex)));
  }, [open, initialShotIndex, shots.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      } else if (ev.key === 'ArrowRight' || ev.key === ' ') {
        ev.preventDefault();
        setCurrentIndex((prev) => Math.min(shots.length - 1, prev + 1));
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, shots.length, onClose]);

  if (!open || shots.length === 0) return null;

  const activeShot = shots[Math.min(currentIndex, shots.length - 1)] || shots[0];
  const isFirst = currentIndex <= 0;
  const isLast = currentIndex >= shots.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Film Mode Teleprompter"
      data-testid="mobile-film-mode-overlay"
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const startX = touchStartXRef.current;
        touchStartXRef.current = null;
        const endX = e.changedTouches[0]?.clientX;
        if (startX === null || endX === undefined) return;
        const delta = endX - startX;
        if (delta < -48 && !isLast) {
          setCurrentIndex((prev) => Math.min(shots.length - 1, prev + 1));
        } else if (delta > 48 && !isFirst) {
          setCurrentIndex((prev) => Math.max(0, prev - 1));
        }
      }}
      className="fixed inset-0 z-[90] bg-[#08090a] text-[#f7f8f8] flex flex-col justify-between pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[calc(env(safe-area-inset-bottom,0px)+16px)] px-4 sm:px-8 overflow-y-auto"
    >
      {/* Top Lens-Aligned Teleprompter Region (kept high near the front camera lens) */}
      <div className="w-full max-w-2xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#191a1f] border border-white/[0.12] font-mono text-xs font-semibold text-[#f7f8f8] tabular-nums">
              <Video className="w-3.5 h-3.5 text-[#22c55e]" aria-hidden="true" />
              <span data-testid="film-mode-shot-counter">
                Shot {currentIndex + 1} of {shots.length}
              </span>
            </span>
            <span className="text-xs text-[#8a8f98] truncate hidden sm:inline">
              {projectTitle}
            </span>
          </div>

          <button
            type="button"
            data-testid="film-mode-close-x-btn"
            aria-label="Exit Film Mode"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl bg-[#111215] border border-white/[0.1] text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Framing & Camera Cue directly below camera lens */}
        <div
          data-testid="film-mode-framing-cue"
          className="rounded-xl bg-[#111215] border border-white/[0.09] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#22c55e]">
              {activeShot.title} · {activeShot.timeSegment}
            </div>
            <p className="text-xs sm:text-sm text-[#d0d6e0] mt-0.5 leading-snug">
              {activeShot.framingCue}
            </p>
          </div>
        </div>

        {/* High-Contrast Large Spoken Line positioned near the top lens */}
        <div className="rounded-2xl bg-[#111215] border border-white/[0.12] p-5 sm:p-7 space-y-3">
          <p
            data-testid="film-mode-spoken-line"
            className="text-[22px] sm:text-[24px] leading-[1.4] font-medium tracking-[-0.01em] text-[#f7f8f8]"
          >
            {activeShot.spokenLine}
          </p>
          {activeShot.onScreenText && (
            <div className="pt-2 border-t border-white/[0.08] text-xs font-mono text-[#8a8f98]">
              On-screen: <span className="text-[#d0d6e0]">{activeShot.onScreenText}</span>
            </div>
          )}
        </div>

        {/* Subtle Progress Dots */}
        <div className="flex items-center justify-center gap-1.5 pt-1" aria-hidden="true">
          {shots.map((shot, idx) => (
            <span
              key={shot.index}
              className={`h-1.5 rounded-full transition-all ${
                idx === currentIndex
                  ? 'w-6 bg-[#ffffff]'
                  : idx < currentIndex
                    ? 'w-2 bg-[#22c55e]'
                    : 'w-2 bg-white/[0.16]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Bottom Thumb-Zone Controls */}
      <div className="w-full max-w-2xl mx-auto pt-6 space-y-2.5">
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            data-testid="film-mode-prev-btn"
            disabled={isFirst}
            onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
            className="min-h-[52px] px-3 rounded-xl bg-[#111215] border border-white/[0.1] text-sm font-semibold text-[#f7f8f8] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-35"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Prev</span>
          </button>

          <button
            type="button"
            data-testid="film-mode-next-btn"
            onClick={() => {
              if (isLast) {
                onClose();
              } else {
                setCurrentIndex((prev) => Math.min(shots.length - 1, prev + 1));
              }
            }}
            className="col-span-2 min-h-[52px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {isLast ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Finish Shots</span>
              </>
            ) : (
              <>
                <span>Next Shot</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          data-testid="film-mode-done-btn"
          onClick={onClose}
          className="w-full min-h-[48px] px-4 rounded-xl bg-[#191a1f] border border-white/[0.1] text-xs font-semibold text-[#d0d6e0] hover:text-[#f7f8f8] inline-flex items-center justify-center cursor-pointer"
        >
          Done Filming
        </button>
      </div>
    </div>
  );
};
