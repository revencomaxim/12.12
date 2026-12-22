import React, { useEffect } from 'react';
import { ArrowRight, Clock, Sparkles, TrendingUp, X } from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';
import { MobileSheet } from './layout/MobileSheet';
import { LAYER_CLASS } from '../utils/layerScale';
import type { MatchedViralFormat } from '../utils/exploreFormatMatcher';

export interface IdeaFormatMatchSheetProps {
  open: boolean;
  rawIdea: string;
  matches: readonly MatchedViralFormat[];
  onClose: () => void;
  onUseFormat: (format: MatchedViralFormat, rawIdea: string) => void;
}

export const IdeaFormatMatchSheet: React.FC<IdeaFormatMatchSheetProps> = ({
  open,
  rawIdea,
  matches,
  onClose,
  onUseFormat,
}) => {
  const isMobile =
    typeof window !== 'undefined' ? window.innerWidth < 768 : false;

  useEffect(() => {
    if (!open || isMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isMobile, onClose]);

  if (!open) return null;

  const content = (
    <div className="space-y-3.5 min-w-0">
      <div className="rounded-xl border border-white/[0.09] bg-[#191a1f] px-3.5 py-2.5 space-y-0.5">
        <div className="text-[10.5px] font-mono uppercase tracking-[0.1em] text-[#8a8f98]">
          Your Rough Idea
        </div>
        <p
          data-testid="idea-format-match-raw-idea"
          className="text-sm font-medium text-[#f7f8f8] leading-snug break-words"
        >
          {rawIdea}
        </p>
      </div>

      <div className="space-y-2.5">
        {matches.map((match, idx) => (
          <div
            key={match.id}
            data-testid={`idea-format-match-card-${idx}`}
            className="rounded-xl border border-white/[0.09] bg-[#111215] hover:border-white/[0.16] p-3.5 space-y-2.5 transition-colors"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#191a1f] border border-white/[0.1] text-[11px] font-medium text-[#d0d6e0]">
                  {match.formatBadge}
                </span>
                {match.outlierMultiplierLabel && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums ${
                      match.sourceReel
                        ? 'bg-[#22c55e]/12 border border-[#22c55e]/35 text-[#22c55e]'
                        : 'bg-[#191a1f] border border-white/[0.1] text-[#d0d6e0]'
                    }`}
                  >
                    {match.sourceReel && <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />}
                    <span>{match.outlierMultiplierLabel}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono text-[#8a8f98] tabular-nums">
                {match.viewsLabel && <span>{match.viewsLabel}</span>}
                {match.durationLabel && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{match.durationLabel}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#f7f8f8] leading-snug">
                {match.title}
                {match.creatorHandle && (
                  <span className="ml-1.5 text-xs font-normal text-[#8a8f98]">
                    · {match.creatorHandle}
                  </span>
                )}
              </h3>
              <p className="text-xs text-[#8a8f98] leading-relaxed">
                {match.structuralAngle}
              </p>
            </div>

            <button
              type="button"
              data-testid={`idea-format-use-btn-${idx}`}
              onClick={() => onUseFormat(match, rawIdea)}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Use This Format</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        overlayId="idea-format-match-sheet"
        testId="idea-format-match-sheet"
        title="Pick a Proven Structure"
        subtitle="3 viral structures matched from your Explore feed — zero extra credits"
        heightMode="tall"
      >
        {content}
      </MobileSheet>
    );
  }

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="idea-format-match-sheet" onForceClose={onClose} lockScroll>
      <div
        data-testid="idea-format-match-backdrop"
        onClick={onClose}
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/75 backdrop-blur-sm p-4`}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pick a Proven Structure"
          data-testid="idea-format-match-sheet"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-xl max-h-[86dvh] flex flex-col rounded-2xl bg-[#111215] border border-white/[0.12] shadow-[0_24px_72px_rgba(0,0,0,0.85)] overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/[0.08] bg-[#08090a]/70 shrink-0">
            <div className="min-w-0 space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-[#8a8f98]">
                <Sparkles className="w-3.5 h-3.5 text-[#7c3aed] shrink-0" aria-hidden="true" />
                <span>Viral Structure Match</span>
              </div>
              <h2 className="text-base font-semibold text-[#f7f8f8]">
                Pick a Proven Structure
              </h2>
              <p className="text-xs text-[#8a8f98]">
                Matched from loaded Explore outliers — your idea + proven pacing in 1 click.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close viral structure match modal"
              data-testid="idea-format-match-close-btn"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] rounded-xl border border-white/[0.1] bg-[#191a1f] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-5">{content}</div>
        </div>
      </div>
    </OverlayPortal>
  );
};
