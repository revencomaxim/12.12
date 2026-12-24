import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import type { CarouselDeck } from '../utils/carouselUtils';
import { analyzeCarouselDeckReadiness } from '../utils/visualCarouselPolishModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface CarouselDeckReadinessBarProps {
  deck: CarouselDeck;
  onJumpToSlide: (slideIndex: number) => void;
}

export const CarouselDeckReadinessBar: React.FC<CarouselDeckReadinessBarProps> = ({
  deck,
  onJumpToSlide,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const report = useMemo(() => analyzeCarouselDeckReadiness(deck), [deck]);

  return (
    <div
      data-testid="carousel-deck-readiness-bar"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06] text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#94A3B8] min-w-0">
        {report.summarySegments.map((segment, idx) => (
          <React.Fragment key={segment}>
            {idx > 0 && (
              <span aria-hidden="true" className="text-[#475569]">
                ·
              </span>
            )}
            <span
              className={
                idx === 0
                  ? 'font-mono tabular-nums text-[#E2E8F0] font-medium'
                  : segment.startsWith('Needs') || segment.endsWith('empty')
                    ? 'text-[#38bdf8]'
                    : 'text-[#94A3B8]'
              }
            >
              {segment}
            </span>
          </React.Fragment>
        ))}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {report.firstEmptySlideIndex !== null ? (
          <button
            type="button"
            data-testid="carousel-jump-empty-slide-btn"
            onClick={() => onJumpToSlide(report.firstEmptySlideIndex!)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer whitespace-nowrap"
          >
            <span>{t('visual:carouselReadiness.jumpToSlide')}{' '}{report.firstEmptySlideIndex + 1}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <span className="text-[11px] text-[#7D939E] truncate max-w-[260px]">
            {report.nextActionLabel}
          </span>
        )}
      </div>
    </div>
  );
};
