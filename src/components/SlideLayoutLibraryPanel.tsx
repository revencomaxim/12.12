import React, { useMemo, useState } from 'react';
import { Check, Star } from 'lucide-react';
import {
  CAROUSEL_SLIDE_LAYOUTS,
  CAROUSEL_SLIDE_LAYOUT_CATEGORIES,
  CarouselSlideLayoutBlueprint,
  CarouselSlideLayoutCategory,
  CarouselSlideLayoutPreviewKind,
} from '../utils/carouselSlideLayouts';
import { sortWithFavoritesFirst } from '../utils/carouselFavoritesUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SlideLayoutLibraryPanelProps {
  appliedPresetId?: string;
  activeSlideNumber: number;
  totalSlides: number;
  favoriteIds: readonly string[];
  onToggleFavorite: (layoutId: string) => void;
  onApplyLayout: (
    layout: CarouselSlideLayoutBlueprint,
    scope: 'current' | 'all',
    preserveCopy: boolean
  ) => void;
}

function LayoutWireframeThumbnail({ kind, accentHex }: { kind: CarouselSlideLayoutPreviewKind; accentHex: string }) {
  switch (kind) {
    case 'hero-quote':
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-2 bg-[#070B0E] border border-white/15 rounded-sm">
          <span className="text-[11px] font-serif leading-none" style={{ color: accentHex }}>
            “
          </span>
          <div className="w-4/5 h-1.5 rounded-full bg-white/85" />
          <div className="w-3/5 h-1.5 rounded-full bg-white/75" />
          <div className="w-2/5 h-1 rounded-full bg-white/35 mt-0.5" />
        </div>
      );
    case 'step-list':
      return (
        <div className="w-full h-full flex flex-col justify-between p-1.5 bg-[#070B0E] rounded-sm">
          <div className="w-3/4 h-1.5 rounded-full bg-white/85" />
          <div className="space-y-1">
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                className="flex items-center gap-1 px-1 py-0.5 rounded-[2px] bg-white/10 border border-white/10"
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accentHex }} />
                <span className="flex-1 h-1 rounded-full bg-white/65" />
              </div>
            ))}
          </div>
        </div>
      );
    case 'comparison-table':
      return (
        <div className="w-full h-full flex flex-col justify-between p-1.5 bg-[#070B0E] rounded-sm">
          <div className="w-3/5 h-1.5 mx-auto rounded-full bg-white/85" />
          <div className="grid grid-cols-2 gap-1 flex-1 mt-1">
            <div className="flex flex-col gap-1 p-1 rounded-[2px] bg-[#3B1519]/75 border border-[#FCA5A5]/30">
              <div className="h-1 w-3/4 rounded-full bg-[#FCA5A5]" />
              <div className="h-0.5 w-full rounded-full bg-white/50" />
              <div className="h-0.5 w-4/5 rounded-full bg-white/50" />
            </div>
            <div className="flex flex-col gap-1 p-1 rounded-[2px] bg-[#0E2E36]/80 border border-[#2BB3C0]/45">
              <div className="h-1 w-3/4 rounded-full" style={{ backgroundColor: accentHex }} />
              <div className="h-0.5 w-full rounded-full bg-white/70" />
              <div className="h-0.5 w-4/5 rounded-full bg-white/70" />
            </div>
          </div>
        </div>
      );
    case 'stat-spotlight':
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-2 bg-[#070B0E] rounded-sm">
          <span className="text-[12px] font-mono font-bold leading-none" style={{ color: accentHex }}>
            84%
          </span>
          <div className="w-4/5 h-1.5 rounded-full bg-white/85" />
          <div className="w-3/5 h-1 rounded-full bg-white/40" />
        </div>
      );
    case 'checklist':
      return (
        <div className="w-full h-full flex flex-col justify-between p-1.5 bg-[#070B0E] border border-white/15 rounded-sm">
          <div className="w-2/3 h-1.5 rounded-full bg-white/85" />
          <div className="p-1 rounded-[2px] bg-white/10 space-y-1">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-[1px] shrink-0" style={{ backgroundColor: accentHex }} />
                <span className="flex-1 h-0.5 rounded-full bg-white/70" />
              </div>
            ))}
          </div>
          <div className="w-1/2 h-0.5 rounded-full" style={{ backgroundColor: accentHex }} />
        </div>
      );
    case 'myth-vs-reality':
      return (
        <div className="w-full h-full flex flex-col justify-between p-1.5 bg-[#070B0E] rounded-sm">
          <div className="w-2/3 h-1.5 rounded-full bg-white/85" />
          <div className="space-y-1">
            <div className="p-1 rounded-[2px] bg-[#2D1418] border border-[#FCA5A5]/25">
              <div className="w-1/3 h-0.5 rounded-full bg-[#FCA5A5] mb-0.5" />
              <div className="w-4/5 h-0.5 rounded-full bg-white/55" />
            </div>
            <div className="p-1 rounded-[2px] bg-[#13212A] border border-[#38bdf8]/45">
              <div className="w-2/5 h-0.5 rounded-full mb-0.5" style={{ backgroundColor: accentHex }} />
              <div className="w-5/6 h-0.5 rounded-full bg-white/80" />
            </div>
          </div>
        </div>
      );
    case 'editorial-cover':
      return (
        <div className="w-full h-full flex flex-col justify-end p-1.5 bg-gradient-to-b from-[#1E2D36] via-[#101A21] to-[#070B0E] border border-white/15 rounded-sm">
          <div className="w-4/5 h-1.5 rounded-full bg-white/90 mb-1" />
          <div className="w-3/5 h-1 rounded-full bg-white/45" />
        </div>
      );
    case 'cta-card':
    default:
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-1.5 bg-[#070B0E] border border-white/15 rounded-sm">
          <div className="w-3/4 h-1.5 rounded-full bg-white/90" />
          <div className="w-4/5 h-0.5 rounded-full bg-white/45" />
          <div className="w-4/5 h-2.5 rounded-[2px]" style={{ backgroundColor: accentHex }} />
        </div>
      );
  }
}

export const SlideLayoutLibraryPanel: React.FC<SlideLayoutLibraryPanelProps> = ({
  appliedPresetId,
  activeSlideNumber,
  totalSlides,
  favoriteIds,
  onToggleFavorite,
  onApplyLayout,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [selectedCategory, setSelectedCategory] = useState<'all' | CarouselSlideLayoutCategory>('all');
  const [preserveCopy, setPreserveCopy] = useState(true);

  const visibleLayouts = useMemo(() => {
    const filtered =
      selectedCategory === 'all'
        ? CAROUSEL_SLIDE_LAYOUTS
        : CAROUSEL_SLIDE_LAYOUTS.filter((layout) => layout.category === selectedCategory);
    return sortWithFavoritesFirst(filtered, (layout) => layout.id, favoriteIds);
  }, [selectedCategory, favoriteIds]);

  return (
    <div data-testid="slide-layout-library-panel" className="space-y-3">
      {/* Header + Copy Preservation Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#F1F5F6]">{t('visual:slideLayout.slideLayoutLibrary')}</h4>
          <p className="text-[10px] text-[#7D939E]">{t('visual:slideLayout.applyStructuredCompositionsToSlide')}{String(activeSlideNumber).padStart(2, '0')}{t('visual:slideLayout.whileKeepingYourPhoto')}</p>
        </div>

        <label className="inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono text-[#D7E2E7] bg-[#080D11] border border-[#1E2E37] rounded cursor-pointer select-none">
          <input
            type="checkbox"
            data-testid="slide-layout-preserve-copy-toggle"
            checked={preserveCopy}
            onChange={(e) => setPreserveCopy(e.target.checked)}
            className="accent-[#2BB3C0] cursor-pointer"
          />
          <span>{t('visual:slideLayout.keepSlideCopy')}</span>
        </label>
      </div>

      {/* Category Filter Row */}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('visual:slideLayout.filterSlideLayoutsByCategory')}>
        {CAROUSEL_SLIDE_LAYOUT_CATEGORIES.map((cat) => {
          const active = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`slide-layout-cat-${cat.id}`}
              aria-pressed={active}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-2 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#13222B] text-[#7DE3ED] border-[#2BB3C0] font-semibold'
                  : 'bg-[#080D11] text-[#8CA0AB] border-[#1E2E37] hover:text-[#F1F5F6]'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Pre-Designed Layout Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[430px] overflow-y-auto pr-1">
        {visibleLayouts.map((layout) => {
          const isApplied = appliedPresetId === layout.id;
          const isFav = favoriteIds.includes(layout.id);
          return (
            <div
              key={layout.id}
              data-testid={`slide-layout-card-${layout.id}`}
              data-applied={isApplied ? 'true' : 'false'}
              className={`p-2 rounded-md border transition-colors flex flex-col justify-between gap-2 ${
                isApplied
                  ? 'bg-[#112028] border-[#38bdf8]'
                  : 'bg-[#080D11] border-[#1E2E37] hover:border-[#2C424E]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  onClick={() => onApplyLayout(layout, 'current', preserveCopy)}
                  aria-label={t('visual:auto.applyLayoutToSlide', { v1: layout.name, v2: activeSlideNumber })}
                  className="w-12 h-14 shrink-0 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#2BB3C0] rounded-sm"
                >
                  <LayoutWireframeThumbnail kind={layout.previewKind} accentHex={layout.accentHex} />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => onApplyLayout(layout, 'current', preserveCopy)}
                      className="text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-[#F1F5F6] truncate">
                          {layout.name}
                        </span>
                        {isApplied && (
                          <Check className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <span className="inline-block mt-0.5 text-[9px] font-mono uppercase tracking-wider text-[#7DE3ED]">
                        {layout.badgeLabel}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid={`favorite-layout-${layout.id}`}
                      aria-label={`${isFav ? 'Remove' : 'Add'} ${layout.name} ${isFav ? 'from' : 'to'} favorites`}
                      aria-pressed={isFav}
                      onClick={() => onToggleFavorite(layout.id)}
                      className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                        isFav ? 'text-[#38bdf8]' : 'text-[#5B707B] hover:text-[#7dd3fc]'
                      }`}
                    >
                      <Star className="w-3 h-3" fill={isFav ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                  </div>

                  <p className="mt-1 text-[10px] leading-snug text-[#8CA0AB] line-clamp-2">
                    {layout.tagline}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 pt-1 border-t border-[#152229]">
                <button
                  type="button"
                  data-testid={`apply-layout-slide-${layout.id}`}
                  onClick={() => onApplyLayout(layout, 'current', preserveCopy)}
                  className="flex-1 py-1 text-[10px] font-medium text-[#E2EBEE] bg-[#121D24] hover:bg-[#192832] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                >{t('visual:slideLayout.applyToSlide')}{String(activeSlideNumber).padStart(2, '0')}
                </button>
                {totalSlides > 1 && (
                  <button
                    type="button"
                    data-testid={`apply-layout-all-${layout.id}`}
                    onClick={() => onApplyLayout(layout, 'all', preserveCopy)}
                    className="px-2 py-1 text-[10px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
                    title={t('visual:auto.applyLayoutAcrossAllSlides', { v1: layout.name, v2: totalSlides })}
                  >{t('visual:slideLayout.all')}</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
