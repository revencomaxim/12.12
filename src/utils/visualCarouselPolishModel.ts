import type { CarouselDeck } from './carouselUtils';
import type {
  TastePackId,
  VisualAspectRatio,
  VisualKitSummary,
  VisualLayoutMode,
  VisualSlide,
} from '../components/visual-studio/types';
import { getExportDimensions, getPhotoSlotCount } from '../components/visual-studio/types';
import { getTastePackById } from '../components/visual-studio/tastePacks';

export interface CarouselReadinessReport {
  totalSlides: number;
  filledSlides: number;
  hasCoverHook: boolean;
  hasClosingCta: boolean;
  hasCaption: boolean;
  firstEmptySlideIndex: number | null;
  summarySegments: string[];
  nextActionLabel: string;
}

export function analyzeCarouselDeckReadiness(deck: CarouselDeck): CarouselReadinessReport {
  const slides = Array.isArray(deck.slides) ? deck.slides : [];
  const totalSlides = slides.length;
  const filledSlides = slides.filter(
    (s) => Boolean(s.headline?.trim()) || Boolean(s.bodyCopy?.trim())
  ).length;
  const firstEmptyIdx = slides.findIndex(
    (s) => !s.headline?.trim() && !s.bodyCopy?.trim()
  );

  const firstSlide = slides[0];
  const lastSlide = slides[totalSlides - 1];
  const hasCoverHook = Boolean(firstSlide?.headline?.trim() && firstSlide.headline.trim().length >= 6);
  const hasClosingCta = Boolean(
    totalSlides > 1
      ? lastSlide?.headline?.trim() || lastSlide?.bodyCopy?.trim()
      : firstSlide?.bodyCopy?.trim()
  );
  const hasCaption = Boolean(deck.caption?.trim());

  const summarySegments: string[] = [
    `${filledSlides}/${totalSlides} slides drafted`,
    hasCoverHook ? 'Cover hook set' : 'Needs cover hook',
    hasClosingCta ? 'Closer ready' : 'Needs closing CTA',
    hasCaption ? 'Caption ready' : 'Caption empty',
  ];

  let nextActionLabel = 'Ready to open in Photo Designer or Visual Studio';
  if (!hasCoverHook) {
    nextActionLabel = 'Tighten Slide 1 headline so viewers swipe past the cover.';
  } else if (firstEmptyIdx !== -1) {
    nextActionLabel = `Finish Slide ${firstEmptyIdx + 1} copy before designing frames.`;
  } else if (!hasCaption) {
    nextActionLabel = 'Add a short Instagram caption & save trigger below.';
  }

  return {
    totalSlides,
    filledSlides,
    hasCoverHook,
    hasClosingCta,
    hasCaption,
    firstEmptySlideIndex: firstEmptyIdx === -1 ? null : firstEmptyIdx,
    summarySegments,
    nextActionLabel,
  };
}

export type VisualCompositionPresetId =
  | 'editorial-hook'
  | 'minimal-quote'
  | 'split-proof'
  | 'cinema-card';

export interface VisualCompositionPreset {
  id: VisualCompositionPresetId;
  label: string;
  hint: string;
  layoutMode: VisualLayoutMode;
  tastePackId: TastePackId;
  readabilityScrim: number;
  headlineAlign: 'left' | 'center';
  headlineY: number;
  subheadY: number;
  tagY: number;
  headlineSize: number;
}

export const VISUAL_COMPOSITION_PRESETS: readonly VisualCompositionPreset[] = [
  {
    id: 'editorial-hook',
    label: 'Editorial Hook',
    hint: 'Bold lower-third headline + high legibility scrim',
    layoutMode: 'single',
    tastePackId: 'night-cinema',
    readabilityScrim: 58,
    headlineAlign: 'left',
    headlineY: 0.68,
    subheadY: 0.79,
    tagY: 0.12,
    headlineSize: 74,
  },
  {
    id: 'minimal-quote',
    label: 'Centered Statement',
    hint: 'Clean editorial center lockup with soft vignette',
    layoutMode: 'single',
    tastePackId: 'editorial-magazine',
    readabilityScrim: 48,
    headlineAlign: 'center',
    headlineY: 0.48,
    subheadY: 0.61,
    tagY: 0.16,
    headlineSize: 66,
  },
  {
    id: 'split-proof',
    label: 'Before / After Split',
    hint: '2-frame comparison with crisp top hook',
    layoutMode: 'split',
    tastePackId: 'clean-tech',
    readabilityScrim: 42,
    headlineAlign: 'center',
    headlineY: 0.18,
    subheadY: 0.85,
    tagY: 0.08,
    headlineSize: 60,
  },
  {
    id: 'cinema-card',
    label: 'Gallery Matte',
    hint: 'Framed cinema print with clean caption underneath',
    layoutMode: 'polaroid',
    tastePackId: 'warm-minimalist',
    readabilityScrim: 28,
    headlineAlign: 'center',
    headlineY: 0.76,
    subheadY: 0.85,
    tagY: 0.09,
    headlineSize: 56,
  },
];

export function getVisualCompositionPreset(
  presetId: VisualCompositionPresetId
): VisualCompositionPreset | undefined {
  return VISUAL_COMPOSITION_PRESETS.find((p) => p.id === presetId);
}

/**
 * Applies a studio composition preset to a VisualSlide while strictly preserving
 * all uploaded photo slots and user-authored text strings.
 */
export function applyVisualCompositionPreset(
  slide: VisualSlide,
  presetId: VisualCompositionPresetId,
  visualKit?: VisualKitSummary | null
): VisualSlide {
  const preset = getVisualCompositionPreset(presetId);
  if (!preset) return slide;

  const pack = getTastePackById(preset.tastePackId, visualKit);
  const anchorX = preset.headlineAlign === 'left' ? 0.1 : 0.5;
  const maxWidthRatio = preset.headlineAlign === 'left' ? 0.82 : 0.86;

  return {
    ...slide,
    layoutMode: preset.layoutMode,
    tastePackId: pack.id,
    backgroundColor: pack.backgroundColor,
    grade: {
      ...pack.grade,
      readabilityScrim: preset.readabilityScrim,
    },
    texts: slide.texts.map((layer) => {
      if (layer.role === 'headline') {
        return {
          ...layer,
          x: anchorX,
          y: preset.headlineY,
          maxWidthRatio,
          align: preset.headlineAlign,
          fontId: pack.headlineFont,
          fontSize: preset.headlineSize,
          uppercase: pack.headlineUppercase,
          color: pack.textColor,
          visible: true,
        };
      }
      if (layer.role === 'subhead') {
        return {
          ...layer,
          x: anchorX,
          y: preset.subheadY,
          maxWidthRatio,
          align: preset.headlineAlign,
          fontId: pack.subheadFont,
          color: pack.textColor,
        };
      }
      if (layer.role === 'tag') {
        return {
          ...layer,
          x: anchorX,
          y: preset.tagY,
          align: preset.headlineAlign,
          color: pack.accentColor,
        };
      }
      return layer;
    }),
  };
}

export interface VisualSlideStateSummary {
  resolutionLabel: string;
  slotFilledCount: number;
  slotRequiredCount: number;
  photoStatusLabel: string;
  scrimStatusLabel: string;
  headlinePreview: string;
}

export function summarizeVisualSlideState(
  slide: VisualSlide,
  aspectRatio: VisualAspectRatio
): VisualSlideStateSummary {
  const dims = getExportDimensions(aspectRatio);
  const slotRequiredCount = getPhotoSlotCount(slide.layoutMode);
  const slotFilledCount = slide.photos
    .slice(0, slotRequiredCount)
    .filter((p) => Boolean(p.src)).length;

  const photoStatusLabel =
    slotFilledCount === 0
      ? `No photo (${slotRequiredCount} ${slotRequiredCount === 1 ? 'frame' : 'frames'} open)`
      : slotFilledCount < slotRequiredCount
        ? `${slotFilledCount}/${slotRequiredCount} photos loaded`
        : `${slotFilledCount}/${slotRequiredCount} ${slotRequiredCount === 1 ? 'photo' : 'photos'} ready`;

  const scrim = Math.round(slide.grade.readabilityScrim);
  const scrimStatusLabel =
    scrim >= 45
      ? `Scrim ${scrim}% · High contrast`
      : scrim >= 20
        ? `Scrim ${scrim}% · Balanced`
        : `Scrim ${scrim}% · Raw`;

  const rawHeadline =
    slide.texts.find((t) => t.role === 'headline' && t.visible)?.text?.trim() ||
    slide.title ||
    'Untitled Slide';

  return {
    resolutionLabel: `${dims.width}×${dims.height}`,
    slotFilledCount,
    slotRequiredCount,
    photoStatusLabel,
    scrimStatusLabel,
    headlinePreview: rawHeadline.slice(0, 42),
  };
}

export function reorderVisualSlides(
  slides: VisualSlide[],
  fromIndex: number,
  toIndex: number
): VisualSlide[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= slides.length ||
    toIndex >= slides.length ||
    fromIndex === toIndex
  ) {
    return slides;
  }
  const next = [...slides];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function resolveActiveSlideIndexAfterMove(
  activeIndex: number,
  fromIndex: number,
  toIndex: number
): number {
  if (fromIndex === toIndex) return activeIndex;
  if (activeIndex === fromIndex) return toIndex;
  if (fromIndex < activeIndex && toIndex >= activeIndex) return activeIndex - 1;
  if (fromIndex > activeIndex && toIndex <= activeIndex) return activeIndex + 1;
  return activeIndex;
}
