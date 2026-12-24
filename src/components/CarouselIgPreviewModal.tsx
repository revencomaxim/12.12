import React, { useEffect, useRef, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  Heart,
  ImagePlus,
  MessageCircle,
  Pause,
  Play,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CAROUSEL_TRANSITION_OPTIONS,
  CarouselAspectRatio,
  buildDefaultSlideDesign,
  computeCssTextEffectStyle,
  ensureSlideTextReadability,
  getExportDimensions,
  getTypographyCanvasScale,
  hexToRgb,
  parseAccentTextSegments,
  resolveSlideTransition,
  sanitizeSlideDesign,
} from '../utils/carouselPhotoUtils';
import type { CarouselDeck } from '../utils/carouselUtils';
import { formatBadgeDisplayLabel } from '../utils/carouselFeaturesUtils';
import { buildCssImageFilter } from '../utils/carouselDisplacementUtils';
import { CarouselDisplacementOverlayLayer } from './CarouselDisplacementOverlayLayer';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { buildUnicodeSafeFontStack } from '../utils/visualI18nUtils.ts';

interface CarouselIgPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: CarouselDeck;
  aspectRatio: CarouselAspectRatio;
  photoUrls: Record<string, string>;
  initialSlideIndex?: number;
  creatorHandle?: string;
}

export const CarouselIgPreviewModal: React.FC<CarouselIgPreviewModalProps> = ({
  isOpen,
  onClose,
  deck,
  aspectRatio,
  photoUrls,
  initialSlideIndex = 0,
  creatorHandle,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const displayHandle =
    (creatorHandle || '').replace(/^@/, '').trim() || 'creator';
  const [previewMode, setPreviewMode] = useState<'feed-swipe' | 'profile-grid'>('feed-swipe');
  const [gridCropMode, setGridCropMode] = useState<'3:4' | '1:1'>('3:4');
  const [slideIdx, setSlideIdx] = useState(initialSlideIndex);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [transitionTick, setTransitionTick] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const swipeStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSlideIdx(Math.max(0, Math.min(deck.slides.length - 1, initialSlideIndex)));
      setTransitionTick(0);
      setIsAutoPlaying(false);
    }
  }, [isOpen, initialSlideIndex, deck.slides.length]);

  useEffect(() => {
    if (!isOpen || !isAutoPlaying || previewMode !== 'feed-swipe' || deck.slides.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      setSlideDir('next');
      setSlideIdx((curr) => (curr + 1) % deck.slides.length);
      setTransitionTick((t) => t + 1);
    }, 1700);
    return () => window.clearInterval(timer);
  }, [isOpen, isAutoPlaying, previewMode, deck.slides.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (previewMode === 'feed-swipe') {
        if (e.key === 'ArrowRight') {
          setIsAutoPlaying(false);
          setSlideDir('next');
          setSlideIdx((c) => Math.min(deck.slides.length - 1, c + 1));
          setTransitionTick((t) => t + 1);
        } else if (e.key === 'ArrowLeft') {
          setIsAutoPlaying(false);
          setSlideDir('prev');
          setSlideIdx((c) => Math.max(0, c - 1));
          setTransitionTick((t) => t + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, previewMode, deck.slides.length, onClose]);

  if (!isOpen || deck.slides.length === 0) return null;

  const safeIdx = Math.max(0, Math.min(deck.slides.length - 1, slideIdx));
  const currentSlide = deck.slides[safeIdx];
  const rawCurrentDesign = currentSlide.design
    ? sanitizeSlideDesign(currentSlide.design, currentSlide, safeIdx, deck.slides.length)
    : buildDefaultSlideDesign(currentSlide, BUILT_IN_CAROUSEL_STYLE_REFS[0], safeIdx, deck.slides.length, aspectRatio);
  const currentDesign = ensureSlideTextReadability(rawCurrentDesign, {
    hasPhoto: Boolean(rawCurrentDesign.photoId && photoUrls[rawCurrentDesign.photoId]),
  });

  const exportDims = getExportDimensions(aspectRatio);
  const feedPreviewWidthPx = aspectRatio === '16:9' ? 380 : 340;
  const feedScaleFactor = (feedPreviewWidthPx / exportDims.width) * getTypographyCanvasScale(aspectRatio);

  const effectiveTransition = resolveSlideTransition(currentSlide.transition, deck.slideTransition);
  const animClass =
    transitionTick === 0 || effectiveTransition === 'none'
      ? ''
      : effectiveTransition === 'slide'
        ? slideDir === 'prev'
          ? 'animate-carousel-slide-prev'
          : 'animate-carousel-slide-next'
        : effectiveTransition === 'fade'
          ? 'animate-carousel-fade'
          : effectiveTransition === 'zoom'
            ? 'animate-carousel-zoom'
            : 'animate-carousel-blur-dissolve';

  const navigateSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(deck.slides.length - 1, nextIdx));
    if (clamped === safeIdx) return;
    setIsAutoPlaying(false);
    setSlideDir(clamped > safeIdx ? 'next' : 'prev');
    setSlideIdx(clamped);
    setTransitionTick((t) => t + 1);
  };

  // Cover Slide 01 for 3x3 grid crop preview
  const coverSlide = deck.slides[0];
  const rawCoverDesign = coverSlide.design
    ? sanitizeSlideDesign(coverSlide.design, coverSlide, 0, deck.slides.length)
    : buildDefaultSlideDesign(coverSlide, BUILT_IN_CAROUSEL_STYLE_REFS[0], 0, deck.slides.length, aspectRatio);
  const coverPhotoUrl = rawCoverDesign.photoId ? photoUrls[rawCoverDesign.photoId] ?? null : null;
  const coverDesign = ensureSlideTextReadability(rawCoverDesign, {
    hasPhoto: Boolean(coverPhotoUrl),
  });
  const gridTileWidthPx = 126;
  const gridScaleFactor = (gridTileWidthPx / exportDims.width) * getTypographyCanvasScale(aspectRatio);

  const renderSlideContent = (
    slideDesign: typeof currentDesign,
    slideIndex: number,
    photoUrl: string | null,
    typeScaleFactor: number,
    compact = false
  ) => (
    <>
      {photoUrl ? (
        slideDesign.panoramic ? (
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div
              className="relative h-full"
              style={{
                width: `${slideDesign.panoramic.spanCount * 100}%`,
                left: `-${slideDesign.panoramic.sliceIndex * 100}%`,
              }}
            >
              <img
                src={photoUrl}
                alt={tVis('visual:auto.slide', { v1: slideIndex + 1 })}
                draggable={false}
                className="w-full h-full object-cover"
                style={{
                  objectPosition: `50% ${50 - slideDesign.photoPanY}%`,
                  transform: `scale(${slideDesign.photoZoom})`,
                  transformOrigin: 'center center',
                  filter: buildCssImageFilter(slideDesign.imageAdjustments),
                }}
              />
            </div>
          </div>
        ) : (
          <img
            src={photoUrl}
            alt={tVis('visual:auto.slide', { v1: slideIndex + 1 })}
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            style={{
              objectPosition: `${50 - slideDesign.photoPanX}% ${50 - slideDesign.photoPanY}%`,
              transform: `scale(${slideDesign.photoZoom})`,
              transformOrigin: 'center center',
              filter: buildCssImageFilter(slideDesign.imageAdjustments),
            }}
          />
        )
      ) : (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[#5B707B]"
          style={
            slideDesign.backgroundColor
              ? { backgroundColor: slideDesign.backgroundColor }
              : { background: 'linear-gradient(to bottom, #111B22, #070B0E)' }
          }
        >
          <ImagePlus className={compact ? 'w-4 h-4' : 'w-6 h-6'} />
          {!compact && <span className="text-[11px]">{tVis('visual:carouselIgPreview.noPhotoOnSlide')}{' '}{slideIndex + 1}</span>}
        </div>
      )}

      <CarouselDisplacementOverlayLayer design={slideDesign} testIdPrefix="ig-preview" />

      {slideDesign.textLayers.map((layer) => {
        const transformed =
          layer.textTransform === 'uppercase'
            ? layer.text.toUpperCase()
            : layer.textTransform === 'lowercase'
              ? layer.text.toLowerCase()
              : layer.text;
        const segments = parseAccentTextSegments(transformed);
        const fontSizePx = Math.max(compact ? 4.5 : 8, layer.fontSize * typeScaleFactor);
        const { r: br, g: bg, b: bb } = hexToRgb(layer.backdropColor || '#0B1116');
        const backdropBg =
          layer.backdrop === 'solid'
            ? `rgba(${br}, ${bg}, ${bb}, 0.86)`
            : layer.backdrop === 'frost'
              ? `rgba(${br}, ${bg}, ${bb}, 0.56)`
              : 'transparent';
        const effectResult = computeCssTextEffectStyle(
          layer,
          fontSizePx,
          typeScaleFactor,
          slideDesign.scrim.color || slideDesign.backgroundColor || '#070B0E'
        );

        return (
          <div
            key={layer.id}
            style={{
              left: `${layer.x}%`,
              top: `${layer.y}%`,
              width: `${layer.maxWidth}%`,
              transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
              textAlign: layer.align,
            }}
            className="absolute z-10 pointer-events-none"
          >
            <div
              style={{
                fontFamily: buildUnicodeSafeFontStack(layer.fontFamily),
                fontSize: `${fontSizePx}px`,
                fontWeight: layer.fontWeight,
                lineHeight: layer.lineHeight,
                letterSpacing: `${layer.letterSpacing}em`,
                fontStyle: layer.italic ? 'italic' : 'normal',
                color: layer.color,
                backgroundColor: backdropBg,
                padding:
                  layer.backdrop !== 'none'
                    ? `${Math.max(2, fontSizePx * 0.28)}px ${Math.max(4, fontSizePx * 0.42)}px`
                    : '1px 2px',
                borderRadius: layer.backdrop !== 'none' ? `${Math.max(2, fontSizePx * 0.2)}px` : undefined,
                ...(effectResult.containerStyle as React.CSSProperties),
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              <span style={effectResult.highlightSpanStyle as React.CSSProperties | undefined}>
                {segments.map((seg, segIdx) => (
                  <span
                    key={segIdx}
                    style={
                      seg.accent
                        ? {
                            fontFamily: buildUnicodeSafeFontStack(layer.accentFontFamily),
                            color: layer.accentColor,
                            fontSize:
                              layer.accentFontFamily === 'Caveat' ||
                              layer.accentFontFamily === 'Dancing Script'
                                ? `${fontSizePx * 1.18}px`
                                : `${fontSizePx}px`,
                            fontWeight:
                              layer.accentFontFamily === 'Caveat' ||
                              layer.accentFontFamily === 'Dancing Script'
                                ? 600
                                : 500,
                          }
                        : undefined
                    }
                  >
                    {seg.text}
                  </span>
                ))}
              </span>
            </div>
          </div>
        );
      })}

      {/* Visual Badges Layer */}
      {(slideDesign.badges ?? []).map((badge) => {
        const cornerClass =
          badge.corner === 'top-left'
            ? 'top-2.5 left-2.5'
            : badge.corner === 'top-right'
              ? 'top-2.5 right-2.5'
              : badge.corner === 'bottom-left'
                ? 'bottom-2.5 left-2.5'
                : 'bottom-2.5 right-2.5';
        const accent = badge.accentColor || '#38bdf8';

        if (badge.kind === 'progress-dots') {
          return (
            <div
              key={badge.id}
              className={`absolute ${cornerClass} z-20 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 border border-white/15 pointer-events-none ${
                compact ? 'scale-75 origin-top-left' : ''
              }`}
            >
              {deck.slides.map((_, dotIdx) => (
                <span
                  key={dotIdx}
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    width: dotIdx === slideIndex ? '12px' : '5px',
                    backgroundColor: dotIdx === slideIndex ? accent : 'rgba(255,255,255,0.34)',
                  }}
                />
              ))}
            </div>
          );
        }

        const label = formatBadgeDisplayLabel(badge, slideIndex, deck.slides.length);
        return (
          <div
            key={badge.id}
            className={`absolute ${cornerClass} z-20 px-2 py-0.5 rounded-full font-mono font-semibold pointer-events-none ${
              compact ? 'text-[7px]' : 'text-[10px]'
            }`}
            style={{
              backgroundColor: badge.kind === 'swipe-arrow' ? accent : 'rgba(7, 11, 14, 0.78)',
              color: badge.kind === 'swipe-arrow' ? '#070B0E' : '#F1F5F6',
              border: `1px solid ${accent}88`,
            }}
          >
            {label}
          </div>
        );
      })}
    </>
  );

  const activePhotoUrl = currentDesign.photoId ? photoUrls[currentDesign.photoId] ?? null : null;

  const modalContent = (
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto`}
      role="dialog"
      aria-modal="true"
      aria-label={tVis('visual:carouselIgPreview.instagramMobileSwipeAndProfile')}
      onClick={onClose}
    >
      <div
        data-testid="carousel-ig-preview-modal"
        className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-[#0B1115] border border-[#24353F] rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1C2A32] bg-[#080D11]">
          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-md border border-[#24353F] bg-[#0D1418] p-0.5"
              role="tablist"
              aria-label={tVis('visual:carouselIgPreview.instagramPreviewMode')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'feed-swipe'}
                onClick={() => setPreviewMode('feed-swipe')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  previewMode === 'feed-swipe'
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-semibold'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />{tVis('visual:carouselIgPreview.feedSwipePreview')}</button>
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'profile-grid'}
                onClick={() => setPreviewMode('profile-grid')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  previewMode === 'profile-grid'
                    ? 'bg-[#38bdf8] text-[#070B0E] font-semibold'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />{tVis('visual:carouselIgPreview.igProfile33Grid')}</button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {previewMode === 'feed-swipe' && (
              <button
                type="button"
                onClick={() => setIsAutoPlaying((p) => !p)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                  isAutoPlaying
                    ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                    : 'bg-[#121D24] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
                }`}
              >
                {isAutoPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />{tVis('visual:carouselIgPreview.pauseReelPlay')}</>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#2BB3C0]" />{tVis('visual:carouselIgPreview.autoPlaySlides')}</>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tVis('visual:carouselIgPreview.closeInstagramPreview')}
              className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 flex flex-col items-center">
          {previewMode === 'feed-swipe' ? (
            <div className="w-full max-w-[360px] bg-[#000000] border border-[#262626] rounded-xl overflow-hidden shadow-xl">
              {/* IG Post Header */}
              <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#1A1A1A]">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#38bdf8] to-[#2BB3C0] p-[1.5px]">
                    <div className="w-full h-full rounded-full bg-[#090F13] flex items-center justify-center text-[10px] font-mono font-bold text-[#F1F5F6]">
                      R
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white leading-none">
                      {displayHandle}
                    </div>
                    <div className="text-[10px] text-[#A8A8A8] mt-0.5">
                      {CAROUSEL_TRANSITION_OPTIONS.find((o) => o.id === effectiveTransition)?.label ?? tVis('visual:carouselTypography.slide')} · {safeIdx + 1}/{deck.slides.length}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-[#2BB3C0] tabular-nums">
                  {String(safeIdx + 1).padStart(2, '0')} / {String(deck.slides.length).padStart(2, '0')}
                </span>
              </div>

              {/* Swipeable Media Frame */}
              <div
                className={`relative w-full ${
                  aspectRatio === '16:9'
                    ? 'aspect-video'
                    : aspectRatio === '3:4'
                      ? 'aspect-[3/4]'
                      : 'aspect-[4/5]'
                } bg-[#070B0E] overflow-hidden select-none touch-pan-y`}
                onPointerDown={(e) => {
                  swipeStartXRef.current = e.clientX;
                }}
                onPointerUp={(e) => {
                  if (swipeStartXRef.current === null) return;
                  const deltaX = e.clientX - swipeStartXRef.current;
                  swipeStartXRef.current = null;
                  if (deltaX < -36 && safeIdx < deck.slides.length - 1) {
                    navigateSlide(safeIdx + 1);
                  } else if (deltaX > 36 && safeIdx > 0) {
                    navigateSlide(safeIdx - 1);
                  }
                }}
              >
                <div
                  key={`ig-preview-${currentSlide.id}-${transitionTick}`}
                  className={`absolute inset-0 ${animClass}`}
                >
                  {renderSlideContent(currentDesign, safeIdx, activePhotoUrl, feedScaleFactor)}
                </div>

                {safeIdx > 0 && (
                  <button
                    type="button"
                    aria-label={tVis('visual:carouselIgPreview.previousPreviewSlide')}
                    onClick={() => navigateSlide(safeIdx - 1)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                {safeIdx < deck.slides.length - 1 && (
                  <button
                    type="button"
                    aria-label={tVis('visual:carouselIgPreview.nextPreviewSlide')}
                    onClick={() => navigateSlide(safeIdx + 1)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Action Icons + IG Pagination Dots */}
              <div className="px-3 pt-2.5 pb-1.5 flex items-center justify-between">
                <div className="flex items-center gap-3.5 text-white">
                  <Heart className="w-5 h-5" />
                  <MessageCircle className="w-5 h-5" />
                  <Send className="w-5 h-5" />
                </div>
                <div className="flex items-center gap-1">
                  {deck.slides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={tVis('visual:auto.jumpToSlide', { v1: idx + 1 })}
                      onClick={() => navigateSlide(idx)}
                      className={`rounded-full transition-all cursor-pointer ${
                        idx === safeIdx
                          ? 'w-2 h-2 bg-[#3897F0]'
                          : 'w-1.5 h-1.5 bg-[#525252] hover:bg-[#8E8E8E]'
                      }`}
                    />
                  ))}
                </div>
                <Bookmark className="w-5 h-5 text-white" />
              </div>

              {/* Caption Preview */}
              <div className="px-3 pb-3 text-xs text-[#E5E5E5] leading-snug">
                <span className="font-semibold text-white mr-1.5">{displayHandle}</span>
                <span className={captionExpanded ? 'whitespace-pre-wrap' : 'line-clamp-2'}>
                  {deck.caption || deck.title}
                </span>
                {(deck.caption?.length || 0) > 70 && (
                  <button
                    type="button"
                    onClick={() => setCaptionExpanded((p) => !p)}
                    className="text-[#8E8E8E] hover:text-white ml-1 cursor-pointer"
                  >
                    {captionExpanded ? 'less' : 'more'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <IgProfileGridSimulator
              gridCropMode={gridCropMode}
              onChangeCropMode={setGridCropMode}
              coverSlot={renderSlideContent(coverDesign, 0, coverPhotoUrl, gridScaleFactor, true)}
            />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="carousel-ig-preview-modal" onForceClose={onClose} lockScroll>
      {modalContent}
    </OverlayPortal>
  );
};

const IG_GRID_REFS_KEY = 'cutline_ig_grid_refs_v1';

interface IgProfileGridSimulatorProps {
  gridCropMode: '3:4' | '1:1';
  onChangeCropMode: (m: '3:4' | '1:1') => void;
  coverSlot: React.ReactNode;
}

const DEFAULT_FEED_TILES = [
  { tag: 'REEL', title: '3-Second Hook', grad: 'from-[#10242E] via-[#080D11] to-[#1A130C]' },
  { tag: 'HOW-TO', title: 'Step-by-Step', grad: 'from-[#1C140C] via-[#090D11] to-[#0D1E26]' },
  { tag: 'MYTH', title: 'Myth vs Proof', grad: 'from-[#0D1E26] via-[#070B0E] to-[#13191D]' },
  { tag: 'DAILY', title: 'Routine Notes', grad: 'from-[#161E24] via-[#090E12] to-[#1D150D]' },
  { tag: 'GUIDE', title: 'Core Checklist', grad: 'from-[#0B161C] via-[#070B0E] to-[#192329]' },
  { tag: 'STORY', title: 'Behind the Work', grad: 'from-[#141C24] via-[#080C10] to-[#1A120E]' },
  { tag: 'CASE', title: 'Real Breakdown', grad: 'from-[#0F1E25] via-[#070B0E] to-[#151E24]' },
  { tag: 'SAVE', title: 'Quick Framework', grad: 'from-[#1B1610] via-[#090D11] to-[#101C24]' },
];

const IgProfileGridSimulator: React.FC<IgProfileGridSimulatorProps> = ({
  gridCropMode,
  onChangeCropMode,
  coverSlot,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [customTiles, setCustomTiles] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(IG_GRID_REFS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
    } catch {
      return [];
    }
  });

  const handleUploadFeedRefs = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 8);
    if (!files.length) return;
    Promise.all(
      files.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const img = new Image();
              img.onload = () => {
                const c = document.createElement('canvas');
                const size = 240;
                c.width = size;
                c.height = Math.round(size * (4 / 3));
                const ctx = c.getContext('2d');
                if (ctx) {
                  const scale = Math.max(c.width / img.width, c.height / img.height);
                  const w = img.width * scale;
                  const h = img.height * scale;
                  ctx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
                  resolve(c.toDataURL('image/jpeg', 0.72));
                } else {
                  resolve('');
                }
              };
              img.src = String(reader.result || '');
            };
            reader.readAsDataURL(file);
          })
      )
    ).then((urls) => {
      const valid = urls.filter(Boolean);
      const merged = [...valid, ...customTiles].slice(0, 8);
      setCustomTiles(merged);
      try {
        window.localStorage.setItem(IG_GRID_REFS_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota
      }
    });
    e.target.value = '';
  };

  const handleClearCustomTiles = () => {
    setCustomTiles([]);
    try {
      window.localStorage.removeItem(IG_GRID_REFS_KEY);
    } catch {
      // ignore
    }
  };

  return (
    <div className="w-full max-w-md space-y-3" data-testid="ig-3x3-grid-simulator">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleUploadFeedRefs}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#17262F] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
          >
            <ImagePlus className="w-3 h-3 text-[#2BB3C0]" />{t('visual:carouselIgPreview.loadMyFeedShots')}</button>
          {customTiles.length > 0 && (
            <button
              type="button"
              onClick={handleClearCustomTiles}
              className="px-2 py-1 text-[10px] text-[#8CA0AB] hover:text-[#F1F5F6] border border-[#1E2E37] rounded cursor-pointer"
            >{t('visual:carouselIgPreview.reset')}</button>
          )}
        </div>
        <div className="inline-flex rounded border border-[#24353F] bg-[#080D11] p-0.5">
          <button
            type="button"
            onClick={() => onChangeCropMode('3:4')}
            className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${
              gridCropMode === '3:4'
                ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                : 'text-[#7D939E]'
            }`}
          >{t('visual:carouselIgPreview.k34Vertical')}</button>
          <button
            type="button"
            onClick={() => onChangeCropMode('1:1')}
            className={`px-2 py-1 text-[11px] font-mono rounded cursor-pointer ${
              gridCropMode === '1:1'
                ? 'bg-[#17242C] text-[#F1F5F6] font-semibold'
                : 'text-[#7D939E]'
            }`}
          >{t('visual:carouselIgPreview.k11Square')}</button>
        </div>
      </div>

      {/* Instagram Profile Header Mini Mock */}
      <div className="bg-[#000000] border border-[#262626] rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#38bdf8] to-[#2BB3C0] p-[2px]">
              <div className="w-full h-full rounded-full bg-[#090F13] flex items-center justify-center text-xs font-mono font-bold text-white">
                R
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold text-white">{t('visual:carouselIgPreview.yourhandle')}</div>
              <div className="text-[11px] text-[#8E8E8E]">{t('visual:carouselIgPreview.creatorProfile33Feed')}</div>
            </div>
          </div>
          <span className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:carouselIgPreview.k9Posts')}</span>
        </div>

        {/* Full 3x3 IG Feed Grid (Slot #1 = Live Cover, Slots #2-9 = Uploaded real feed or darkroom harmony tiles) */}
        <div className="grid grid-cols-3 gap-1">
          <div
            data-testid="ig-profile-grid-cover-slot"
            className={`relative w-full ${
              gridCropMode === '3:4' ? 'aspect-[3/4]' : 'aspect-square'
            } bg-[#080D11] overflow-hidden ring-2 ring-[#38bdf8]`}
          >
            {coverSlot}
            <span className="absolute top-1 left-1/2 -translate-x-1/2 z-30 px-1.5 py-0.5 text-[7px] font-mono bg-[#38bdf8] text-[#070B0E] font-bold rounded shadow">{t('visual:carouselIgPreview.newCover')}</span>
          </div>

          {DEFAULT_FEED_TILES.map((tile, idx) => {
            const customImg = customTiles[idx];
            return (
              <div
                key={idx}
                className={`relative w-full ${
                  gridCropMode === '3:4' ? 'aspect-[3/4]' : 'aspect-square'
                } bg-gradient-to-br ${tile.grad} border border-[#181818] overflow-hidden flex flex-col justify-between p-2`}
              >
                {customImg ? (
                  <img
                    src={customImg}
                    alt={t('visual:auto.feedReference', { v1: idx + 2 })}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <span className="text-[8px] font-mono text-[#6E828E]">{tile.tag}</span>
                    <span className="text-[10px] font-semibold text-[#C6D4DB]/80 leading-tight">
                      {tile.title}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
