import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CloudUpload,
  Columns3,
  GripVertical,
  ImagePlus,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CAROUSEL_SLIDE_PRESETS,
  CarouselDeck,
  MAX_CAROUSEL_SLIDES,
  MIN_CAROUSEL_SLIDES,
  clampCarouselSlideCount,
} from '../utils/carouselUtils';
import {
  CAROUSEL_TRANSITION_OPTIONS,
  CarouselAspectRatio,
  CarouselSlideDesign,
  CarouselSlideTransition,
  isValidCarouselTransition,
} from '../utils/carouselPhotoUtils';
import type { ImageSyncSummary } from '../utils/syncEngineUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface CarouselSlidesDockPanelProps {
  deck: CarouselDeck;
  safeSlideIdx: number;
  aspectRatio: CarouselAspectRatio;
  activeDesign: CarouselSlideDesign;
  uploadedCount: number;
  photoUrls: Record<string, string>;
  slideOrder: string[];
  visualRefreshTick: number;
  deckTransition: CarouselSlideTransition;
  isPlayingPreview: boolean;
  onTogglePlayingPreview: () => void;
  onChangeDeckTransition: (next: CarouselSlideTransition) => void;
  onChangeActiveSlideTransition: (val: string) => void;
  onApplyActiveTransitionToAll: () => void;
  onSetSlideCount: (n: number) => void;
  onRequestBulkUpload: () => void;
  onRequestReplacePhoto: (idx: number) => void;
  onSelectSlide: (idx: number) => void;
  onMoveSlide: (idx: number, delta: -1 | 1) => void;
  onReorderSlide: (fromIdx: number, toIdx: number) => void;
  onDeleteSlideAt: (idx: number) => void;
  onAddSlide: () => void;
  onSplitPanoramic: (span: 2 | 3) => void;
  onClearPanoramic: () => void;
  onRequestUploadNewPanoramic: () => void;
  imageSyncSummary?: ImageSyncSummary;
  autoImageSyncEnabled?: boolean;
  onSyncImagesNow?: () => void;
  isSyncingImages?: boolean;
  filmstripListRef: React.RefObject<HTMLDivElement | null>;
  htmlDragSourceRef: React.MutableRefObject<number | null>;
  filmstripSuppressClickRef: React.MutableRefObject<boolean>;
  filmstripDragRef: React.MutableRefObject<{
    pointerId: number;
    fromIndex: number;
    currentTarget: number;
    startX: number;
    startY: number;
    thresholdPx: number;
    started: boolean;
  } | null>;
  draggedSlideIdx: number | null;
  setDraggedSlideIdx: React.Dispatch<React.SetStateAction<number | null>>;
  dropTargetIdx: number | null;
  setDropTargetIdx: React.Dispatch<React.SetStateAction<number | null>>;
  dropEdge: 'before' | 'after' | null;
  setDropEdge: React.Dispatch<React.SetStateAction<'before' | 'after' | null>>;
  recentlyMovedSlideId: string | null;
}

export const CarouselSlidesDockPanel: React.FC<CarouselSlidesDockPanelProps> = ({
  deck,
  safeSlideIdx,
  aspectRatio,
  activeDesign,
  uploadedCount,
  photoUrls,
  slideOrder,
  visualRefreshTick,
  deckTransition,
  isPlayingPreview,
  onTogglePlayingPreview,
  onChangeDeckTransition,
  onChangeActiveSlideTransition,
  onApplyActiveTransitionToAll,
  onSetSlideCount,
  onRequestBulkUpload,
  onRequestReplacePhoto,
  onSelectSlide,
  onMoveSlide,
  onReorderSlide,
  onDeleteSlideAt,
  onAddSlide,
  onSplitPanoramic,
  onClearPanoramic,
  onRequestUploadNewPanoramic,
  imageSyncSummary,
  autoImageSyncEnabled = true,
  onSyncImagesNow,
  isSyncingImages = false,
  filmstripListRef,
  htmlDragSourceRef,
  filmstripSuppressClickRef,
  filmstripDragRef,
  draggedSlideIdx,
  setDraggedSlideIdx,
  dropTargetIdx,
  setDropTargetIdx,
  dropEdge,
  setDropEdge,
  recentlyMovedSlideId,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const activeSlide = deck.slides[safeSlideIdx];

  return (
    <div className="space-y-2.5" data-testid="carousel-compartment-slides">
      {/* Row 1: Slide Count, Upload in Order, Transitions, Play & Panoramic */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1" role="group" aria-label={t('visual:carouselSlidesDock.slideCountSelector1To')}>
            <span className="text-[10px] font-mono text-[#7D939E]">{t('visual:carouselSlidesDock.count')}</span>
            {CAROUSEL_SLIDE_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                data-testid={`designer-slide-preset-${n}`}
                onClick={() => onSetSlideCount(n)}
                className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded md:rounded-lg border cursor-pointer ${
                  deck.slides.length === n
                    ? 'bg-[#38bdf8] md:bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] md:border-[#38bdf8] font-semibold'
                    : 'bg-[#080D11] md:bg-white/[0.04] text-[#8CA0AB] border-[#24353F] md:border-white/[0.08] hover:border-[#2BB3C0]'
                }`}
              >
                {n}
              </button>
            ))}
            <div className="w-16 shrink-0">
              <ObsidianSelect
                size="sm"
                data-testid="designer-slide-count-select"
                ariaLabel={t('visual:ariaLabels.exactDeckSlideCount1To')}
                value={String(clampCarouselSlideCount(deck.slides.length, 7))}
                onChange={(val) => onSetSlideCount(Number(val))}
                options={Array.from({ length: MAX_CAROUSEL_SLIDES }, (_, i) => i + 1).map((n) => ({
                  value: String(n),
                  label: String(n),
                }))}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onRequestBulkUpload}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#F1F5F6] bg-[#14232C] hover:bg-[#1B2F3B] border border-[#2BB3C0]/60 rounded cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3 h-3 text-[#2BB3C0]" />{t('visual:carouselSlidesDock.uploadPhotos')}{uploadedCount}/{deck.slides.length})
          </button>

          {imageSyncSummary && (
            <div
              data-testid="carousel-image-sync-badge"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono text-[#A2B3BC] bg-[#080D11] border border-[#1E2E37] rounded whitespace-nowrap"
            >
              <CloudUpload
                className={`w-3 h-3 ${
                  autoImageSyncEnabled &&
                  imageSyncSummary.missingFromCloud === 0 &&
                  imageSyncSummary.totalReferenced > 0
                    ? 'text-[#34D399]'
                    : 'text-[#2BB3C0]'
                }`}
              />
              <span>
                {autoImageSyncEnabled
                  ? imageSyncSummary.totalReferenced === 0
                    ? t('visual:auto.syncReady')
                    : `${imageSyncSummary.syncedToCloud}/${imageSyncSummary.totalReferenced} Synced`
                  : t('visual:auto.local')}
              </span>
              {onSyncImagesNow &&
                (imageSyncSummary.missingFromCloud > 0 || imageSyncSummary.missingLocally > 0) && (
                  <button
                    type="button"
                    disabled={isSyncingImages}
                    onClick={onSyncImagesNow}
                    className="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-semibold text-[#070B0E] bg-[#2BB3C0] rounded cursor-pointer"
                  >
                    <RefreshCw className={`w-2.5 h-2.5 ${isSyncingImages ? 'animate-spin' : ''}`} />{t('visual:carouselSlidesDock.sync')}</button>
                )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="w-36 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={t('visual:ariaLabels.deckDefaultTransitionEffect')}
              value={deckTransition}
              onChange={(val) => {
                if (isValidCarouselTransition(val)) {
                  onChangeDeckTransition(val);
                }
              }}
              options={CAROUSEL_TRANSITION_OPTIONS.map((opt) => ({
                value: opt.id,
                label: t('visual:carouselSlidesDock.deckPrefix', { label: opt.label }),
              }))}
            />
          </div>

          <div className="w-36 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={t('visual:ariaLabels.slideTransitionEffect')}
              data-testid="active-slide-transition-select"
              value={activeSlide?.transition ?? 'inherit'}
              onChange={onChangeActiveSlideTransition}
              options={[
                { value: 'inherit', label: t('visual:carouselSlidesDock.slideInherit') },
                ...CAROUSEL_TRANSITION_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label: t('visual:carouselSlidesDock.slidePrefix', { label: opt.label }),
                })),
              ]}
            />
          </div>

          <button
            type="button"
            onClick={onApplyActiveTransitionToAll}
            className="px-2 py-1 text-[10px] text-[#2BB3C0] hover:text-[#66DCE8] border border-[#1E2E37] rounded cursor-pointer whitespace-nowrap"
          >{t('visual:carouselSlidesDock.applyAll')}</button>

          <button
            type="button"
            onClick={onTogglePlayingPreview}
            aria-pressed={isPlayingPreview}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
              isPlayingPreview
                ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
            }`}
          >
            {isPlayingPreview ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3 text-[#2BB3C0]" />}
            {isPlayingPreview ? t('visual:auto.stop') : t('visual:auto.play')}
          </button>

          {/* Panoramic Split Quick Action */}
          {activeDesign.panoramic ? (
            <button
              type="button"
              data-testid="unlink-panoramic-btn"
              onClick={onClearPanoramic}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono text-[#FCA5A5] bg-[#2A1215] border border-[#F87171]/45 rounded cursor-pointer whitespace-nowrap"
            >
              <Columns3 className="w-3 h-3" />{t('visual:carouselSlidesDock.unlinkPano')}</button>
          ) : (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                data-testid="split-pano-2-btn"
                disabled={deck.slides.length < 2}
                onClick={() => onSplitPanoramic(2)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10px] text-[#E2EBEE] bg-[#080D11] border border-[#24353F] hover:border-[#38bdf8] rounded cursor-pointer disabled:opacity-40 whitespace-nowrap"
                title={t('visual:carouselSlidesDock.splitPhotoSeamlesslyAcross2')}
              >
                <Columns3 className="w-3 h-3 text-[#38bdf8]" />{t('visual:carouselSlidesDock.pano2')}</button>
              <button
                type="button"
                data-testid="split-pano-3-btn"
                disabled={deck.slides.length < 3}
                onClick={() => onSplitPanoramic(3)}
                className="px-2 py-1 text-[10px] text-[#E2EBEE] bg-[#080D11] border border-[#24353F] hover:border-[#38bdf8] rounded cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                3×
              </button>
              {activeDesign.photoId && (
                <button
                  type="button"
                  onClick={onRequestUploadNewPanoramic}
                  className="px-1.5 py-1 text-[10px] text-[#2BB3C0] hover:text-[#66DCE8] cursor-pointer whitespace-nowrap"
                >{t('visual:carouselSlidesDock.newPano')}</button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Horizontal CapCut-style Drag-and-Drop Slide Filmstrip */}
      <div
        ref={filmstripListRef}
        data-testid="carousel-filmstrip"
        data-slide-order={slideOrder.join(',')}
        data-visual-refresh-tick={visualRefreshTick}
        className={`flex items-stretch gap-2 overflow-x-auto pb-1.5 pr-4 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-white/15 hover:[&::-webkit-scrollbar-thumb]:bg-white/25 [&::-webkit-scrollbar-thumb]:rounded-full ${draggedSlideIdx !== null ? 'select-none' : ''}`}
      >
        {deck.slides.map((slide, idx) => {
          const displaySlideNum = slide.slideNumber || idx + 1;
          const isSelected = idx === safeSlideIdx;
          const isDragged = draggedSlideIdx === idx;
          const isDropTarget =
            dropTargetIdx === idx && draggedSlideIdx !== null && draggedSlideIdx !== idx;
          const isRecentlyMoved = recentlyMovedSlideId === slide.id;
          const thumbUrl = slide.design?.photoId ? photoUrls[slide.design.photoId] : null;
          return (
            <div
              key={slide.id}
              data-testid="carousel-filmstrip-slide"
              data-slide-id={slide.id}
              data-slide-number={displaySlideNum}
              draggable={deck.slides.length > 1}
              onDragStart={(e) => {
                if (deck.slides.length < 2) {
                  e.preventDefault();
                  return;
                }
                const targetEl = e.target as HTMLElement | null;
                if (targetEl?.closest('[data-filmstrip-ignore="true"]')) {
                  e.preventDefault();
                  return;
                }
                htmlDragSourceRef.current = idx;
                setDraggedSlideIdx(idx);
                setDropTargetIdx(idx);
                setDropEdge(null);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
                e.dataTransfer.setData('application/x-cutline-slide-id', slide.id);
              }}
              onDragOver={(e) => {
                if (deck.slides.length < 2) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const sourceIdx = htmlDragSourceRef.current ?? draggedSlideIdx;
                if (sourceIdx !== null && sourceIdx !== idx) {
                  setDropTargetIdx(idx);
                  setDropEdge(sourceIdx < idx ? 'after' : 'before');
                } else if (sourceIdx === idx) {
                  setDropTargetIdx(idx);
                  setDropEdge(null);
                }
              }}
              onDragLeave={(e) => {
                const related = e.relatedTarget as Node | null;
                if (related && e.currentTarget.contains(related)) return;
                if (dropTargetIdx === idx) {
                  setDropTargetIdx(null);
                  setDropEdge(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const parsed = Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
                const fromIdx =
                  htmlDragSourceRef.current !== null
                    ? htmlDragSourceRef.current
                    : Number.isFinite(parsed)
                      ? parsed
                      : draggedSlideIdx;
                htmlDragSourceRef.current = null;
                setDraggedSlideIdx(null);
                setDropTargetIdx(null);
                setDropEdge(null);
                if (fromIdx !== null && fromIdx !== idx) {
                  onReorderSlide(fromIdx, idx);
                }
              }}
              onDragEnd={() => {
                htmlDragSourceRef.current = null;
                setDraggedSlideIdx(null);
                setDropTargetIdx(null);
                setDropEdge(null);
              }}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' || deck.slides.length < 2) return;
                const targetEl = e.target as HTMLElement | null;
                if (targetEl?.closest('[data-filmstrip-ignore="true"]')) return;
                const isHandle = Boolean(targetEl?.closest('[data-drag-handle="true"]'));
                if (!isHandle) return;
                filmstripDragRef.current = {
                  pointerId: e.pointerId,
                  fromIndex: idx,
                  currentTarget: idx,
                  startX: e.clientX,
                  startY: e.clientY,
                  thresholdPx: 3,
                  started: false,
                };
              }}
              className={`group relative shrink-0 select-none ${
                aspectRatio === '16:9' ? 'w-32' : 'w-[82px]'
              } rounded md:rounded-xl border overflow-hidden transition-all cursor-grab active:cursor-grabbing ${
                isDropTarget
                  ? 'border-[#2BB3C0] ring-2 ring-[#2BB3C0]/80 scale-[1.03] bg-[#132630]'
                  : isRecentlyMoved
                    ? 'border-[#2BB3C0] ring-2 ring-[#2BB3C0]/60 bg-[#11242D]'
                    : isSelected
                      ? 'border-[#38bdf8] md:border-[#38bdf8] bg-[#132028] md:bg-white/[0.06]'
                      : 'border-[#1E2E37] md:border-white/[0.08] bg-[#0D1418] md:bg-white/[0.03] hover:border-[#2C424E] md:hover:border-white/[0.18]'
              } ${isDragged ? 'opacity-45 scale-[0.97]' : ''}`}
            >
              {isDropTarget && dropEdge === 'before' && (
                <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#2BB3C0] z-30" />
              )}
              {isDropTarget && dropEdge === 'after' && (
                <div className="pointer-events-none absolute inset-y-0 right-0 w-1 bg-[#2BB3C0] z-30" />
              )}

              <button
                type="button"
                onClick={() => {
                  if (filmstripSuppressClickRef.current) return;
                  onSelectSlide(idx);
                }}
                aria-label={t('visual:auto.selectSlide', { v1: displaySlideNum, v2: slide.headline || slide.role })}
                className="block w-full text-left cursor-pointer"
              >
                <div
                  className={`relative ${
                    aspectRatio === '16:9'
                      ? 'aspect-video'
                      : aspectRatio === '3:4'
                        ? 'aspect-[3/4]'
                        : 'aspect-[4/5]'
                  } w-full bg-[#070B0E] overflow-hidden`}
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={t('visual:auto.slide', { v1: displaySlideNum })}
                      draggable={false}
                      className="w-full h-full object-cover pointer-events-none"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-0.5 text-[#5B707B] px-1 text-center">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span className="text-[9px] font-mono">{t('visual:carouselSlidesDock.noPhoto')}</span>
                    </div>
                  )}
                  <div
                    data-testid={`filmstrip-slide-badge-${displaySlideNum}`}
                    className="absolute top-1 left-1 px-1 py-0.5 text-[9px] font-mono font-semibold bg-black/75 text-[#F1F5F6] rounded tabular-nums"
                  >
                    {String(displaySlideNum).padStart(2, '0')}
                  </div>
                  {slide.design?.panoramic && (
                    <div
                      data-testid={`filmstrip-slide-pano-${displaySlideNum}`}
                      className="absolute bottom-1 right-1 px-1 py-0.5 text-[8px] font-mono uppercase bg-[#38bdf8] text-[#070B0E] font-bold rounded"
                    >
                      P{slide.design.panoramic.sliceIndex + 1}/{slide.design.panoramic.spanCount}
                    </div>
                  )}
                </div>
              </button>

              {deck.slides.length > 1 && (
                <span
                  role="presentation"
                  data-drag-handle="true"
                  data-testid={`filmstrip-drag-handle-${displaySlideNum}`}
                  title={t('visual:carouselSlidesDock.dragToReorderSlide')}
                  className="absolute top-1 right-1 z-10 p-0.5 bg-black/70 text-[#A2B3BC] hover:text-[#F1F5F6] rounded touch-none cursor-grab"
                >
                  <GripVertical className="w-3 h-3" />
                </span>
              )}

              <div
                data-filmstrip-ignore="true"
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                className="flex items-center justify-between px-1 py-0.5 bg-[#090F13] border-t border-[#1A2830]"
              >
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={t('visual:auto.moveSlideLeft', { v1: displaySlideNum })}
                    onClick={() => onMoveSlide(idx, -1)}
                    className="p-0.5 text-[#8CA0AB] hover:text-[#F1F5F6] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowLeft className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === deck.slides.length - 1}
                    aria-label={t('visual:auto.moveSlideRight', { v1: displaySlideNum })}
                    onClick={() => onMoveSlide(idx, 1)}
                    className="p-0.5 text-[#8CA0AB] hover:text-[#F1F5F6] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={t('visual:auto.replacePhotoOnSlide', { v1: displaySlideNum })}
                    onClick={() => onRequestReplacePhoto(idx)}
                    className="p-0.5 text-[#2BB3C0] hover:text-[#66DCE8] cursor-pointer"
                    title={t('visual:carouselSlidesDock.uploadOrReplacePhoto')}
                  >
                    <ImagePlus className="w-2.5 h-2.5" />
                  </button>
                  {deck.slides.length > MIN_CAROUSEL_SLIDES && (
                    <button
                      type="button"
                      aria-label={t('visual:auto.removeSlide', { v1: displaySlideNum })}
                      onClick={() => onDeleteSlideAt(idx)}
                      className="p-0.5 text-[#7D939E] hover:text-[#F87171] cursor-pointer"
                      title={t('visual:carouselSlidesDock.removeSlide')}
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {deck.slides.length < MAX_CAROUSEL_SLIDES && (
          <button
            type="button"
            onClick={onAddSlide}
            className="shrink-0 w-16 flex flex-col items-center justify-center gap-1 rounded md:rounded-xl border border-dashed border-[#24353F] md:border-white/[0.12] hover:border-[#38bdf8] bg-[#080D11] md:bg-white/[0.02] text-[#7D939E] hover:text-[#F1F5F6] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="text-[10px] font-medium">{t('visual:carouselSlidesDock.add')}</span>
          </button>
        )}
      </div>
    </div>
  );
};
