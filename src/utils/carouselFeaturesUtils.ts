import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CAROUSEL_FONT_COMBINATIONS,
  CarouselAspectRatio,
  CarouselBadgeCorner,
  CarouselBadgeKind,
  CarouselFontCombination,
  CarouselSlideBadge,
  CarouselSlideDesign,
  CarouselStyleReference,
  StyleDnaBrandPalettePreset,
  applyBrandPalettePresetToDesign,
  applyFontCombinationToDesign,
  buildDefaultSlideDesign,
  sanitizeSlideDesign,
} from './carouselPhotoUtils';
import type { CarouselDeck, CarouselDeckSnapshot, CarouselSlide } from './carouselUtils';
import type { CreatorPersonalization } from '../types/creatorPersonalization';

// ============================================================================
// FEATURE 1: SEAMLESS PANORAMIC SPLIT (Multi-Slide Photo Pan Geometry)
// ============================================================================

export interface PanoramicDrawRect {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
}

/**
 * Computes exact source-to-tile draw coordinates when one wide photo spans
 * 2 or 3 consecutive portrait/square carousel slides seamlessly.
 */
export function computePanoramicDrawRect(params: {
  imgWidth: number;
  imgHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  sliceIndex: number;
  spanCount: 2 | 3;
  panY?: number;
  zoom?: number;
}): PanoramicDrawRect {
  const safeImgW = Math.max(1, params.imgWidth || 1);
  const safeImgH = Math.max(1, params.imgHeight || 1);
  const safeSpan = params.spanCount === 3 ? 3 : 2;
  const safeSlice = Math.max(0, Math.min(safeSpan - 1, Math.floor(params.sliceIndex || 0)));

  const virtualWidth = params.canvasWidth * safeSpan;
  const virtualHeight = params.canvasHeight;
  const imgRatio = safeImgW / safeImgH;
  const virtualRatio = virtualWidth / virtualHeight;

  let baseW = virtualWidth;
  let baseH = virtualHeight;
  if (imgRatio > virtualRatio) {
    baseH = virtualHeight;
    baseW = baseH * imgRatio;
  } else {
    baseW = virtualWidth;
    baseH = baseW / imgRatio;
  }

  const clampedZoom = Math.max(1, Math.min(2, params.zoom ?? 1));
  const clampedPanY = Math.max(-50, Math.min(50, params.panY ?? 0));
  const drawW = baseW * clampedZoom;
  const drawH = baseH * clampedZoom;

  const maxOffsetY = Math.max(0, (drawH - virtualHeight) / 2);
  const virtualOriginX = (virtualWidth - drawW) / 2;

  return {
    offsetX: virtualOriginX - safeSlice * params.canvasWidth,
    offsetY: (virtualHeight - drawH) / 2 + (clampedPanY / 50) * maxOffsetY,
    drawW,
    drawH,
  };
}

/**
 * Splits a single wide photo seamlessly across 2 or 3 consecutive slides starting at `startIndex`.
 */
export function applyPanoramicSplitToSlides(
  slides: readonly CarouselSlide[],
  startIndex: number,
  requestedSpan: 2 | 3,
  photoId: string,
  photoName?: string
): CarouselSlide[] {
  if (slides.length < 2) return slides.map((s) => ({ ...s }));
  const maxSpan = Math.min(requestedSpan, slides.length) as 2 | 3;
  const clampedStart = Math.max(0, Math.min(slides.length - maxSpan, startIndex));
  const spanCount: 2 | 3 = clampedStart + maxSpan <= slides.length ? maxSpan : 2;
  const groupId = `pano-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return slides.map((slide, idx) => {
    const baseDesign = slide.design
      ? sanitizeSlideDesign(slide.design, slide, idx, slides.length)
      : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, slides.length);

    if (idx >= clampedStart && idx < clampedStart + spanCount) {
      const sliceIndex = idx - clampedStart;
      return {
        ...slide,
        design: {
          ...baseDesign,
          photoId,
          photoName: photoName || baseDesign.photoName || 'Panoramic Frame',
          photoPanX: 0,
          photoPanY: 0,
          photoZoom: 1,
          panoramic: {
            groupId,
            spanCount,
            sliceIndex,
          },
        },
      };
    }

    return slide;
  });
}

export function clearPanoramicGroupFromSlides(
  slides: readonly CarouselSlide[],
  groupId: string
): CarouselSlide[] {
  return slides.map((slide) => {
    if (!slide.design?.panoramic || slide.design.panoramic.groupId !== groupId) {
      return slide;
    }
    const { panoramic: _removed, ...restDesign } = slide.design;
    return {
      ...slide,
      design: restDesign,
    };
  });
}

// ============================================================================
// FEATURE 3: SLIDE-TO-SLIDE STYLE LOCK & CUSTOM BRAND KIT EXPORT
// ============================================================================

/**
 * Propagates an anchor slide's typography, hierarchy sizes, palette, shadow,
 * backdrop style, and contrast scrim cleanly to every slide in the deck while
 * preserving each slide's copy, coordinates, protected zones, and photos.
 */
export function syncSlideStyleAcrossDeck(
  slides: readonly CarouselSlide[],
  anchorIndex = 0
): CarouselSlide[] {
  if (slides.length === 0) return [];
  const safeAnchorIdx = Math.max(0, Math.min(slides.length - 1, anchorIndex));
  const anchorSlide = slides[safeAnchorIdx];
  const anchorDesign = anchorSlide.design
    ? sanitizeSlideDesign(anchorSlide.design, anchorSlide, safeAnchorIdx, slides.length)
    : buildDefaultSlideDesign(anchorSlide, BUILT_IN_CAROUSEL_STYLE_REFS[0], safeAnchorIdx, slides.length);

  const srcHeadline =
    anchorDesign.textLayers.find((l) => l.role === 'headline') ?? anchorDesign.textLayers[0];
  const srcBody = anchorDesign.textLayers.find((l) => l.role === 'body');
  const anchorBadgeAccent = anchorDesign.badges?.[0]?.accentColor || srcHeadline?.accentColor;

  return slides.map((slide, idx) => {
    const base = slide.design
      ? sanitizeSlideDesign(slide.design, slide, idx, slides.length)
      : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, slides.length);

    const {
      filmGrain: _omitGrain,
      frameStyle: _omitFrame,
      backgroundColor: _omitBg,
      appliedPresetId: _omitPreset,
      ...baseClean
    } = base;

    return {
      ...slide,
      design: {
        ...baseClean,
        ...(anchorDesign.appliedPresetId ? { appliedPresetId: anchorDesign.appliedPresetId } : {}),
        scrim: { ...anchorDesign.scrim },
        ...(anchorDesign.filmGrain !== undefined ? { filmGrain: anchorDesign.filmGrain } : {}),
        ...(anchorDesign.frameStyle ? { frameStyle: anchorDesign.frameStyle } : {}),
        ...(anchorDesign.backgroundColor ? { backgroundColor: anchorDesign.backgroundColor } : {}),
        ...(base.badges && anchorBadgeAccent
          ? {
              badges: base.badges.map((b) => ({ ...b, accentColor: anchorBadgeAccent })),
            }
          : {}),
        textLayers: base.textLayers.map((layer) => {
          const template =
            layer.role === 'headline'
              ? srcHeadline
              : layer.role === 'body'
                ? srcBody ?? srcHeadline
                : srcHeadline;
          if (!template) return layer;
          const {
            effectColor: _omitEffectColor,
            effectStrength: _omitEffectStrength,
            textEffect: _omitTextEffect,
            ...layerRest
          } = layer;
          return {
            ...layerRest,
            fontFamily: template.fontFamily,
            accentFontFamily: template.accentFontFamily,
            fontSize: template.fontSize,
            fontWeight: template.fontWeight,
            lineHeight: template.lineHeight,
            letterSpacing: template.letterSpacing,
            textTransform: template.textTransform,
            italic: template.italic,
            align: template.align,
            color: template.color,
            accentColor: template.accentColor,
            shadowStrength: template.shadowStrength,
            backdrop: template.backdrop,
            backdropColor: template.backdropColor,
            textEffect: template.textEffect ?? 'none',
            ...(typeof template.effectColor === 'string' && template.effectColor
              ? { effectColor: template.effectColor }
              : {}),
            ...(typeof template.effectStrength === 'number' && Number.isFinite(template.effectStrength)
              ? { effectStrength: template.effectStrength }
              : {}),
          };
        }),
      },
    };
  });
}

/**
 * Converts any active slide design into a reusable CarouselStyleReference Brand Kit
 * stored in Firestore `carouselStyleRefs`.
 */
export function buildBrandKitFromSlideDesign(params: {
  name: string;
  creatorHandle?: string;
  design: CarouselSlideDesign;
}): CarouselStyleReference {
  const { design } = params;
  const headline = design.textLayers.find((l) => l.role === 'headline') ?? design.textLayers[0];
  const body = design.textLayers.find((l) => l.role === 'body') ?? headline;

  const cleanName = params.name.trim().slice(0, 120) || 'Custom Brand Kit';
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);

  return {
    id: `brandkit-${slug || 'custom'}-${Date.now().toString(36)}`,
    name: cleanName,
    role: 'both',
    creatorHandle: (params.creatorHandle || '@yourhandle').trim().slice(0, 60),
    tagline: `Saved Brand Kit · ${headline?.fontFamily || 'Montserrat'} + ${body?.fontFamily || 'DM Sans'}`,
    headlineFont: headline?.fontFamily || 'Montserrat',
    accentFont: headline?.accentFontFamily || 'Caveat',
    bodyFont: body?.fontFamily || 'DM Sans',
    headlineWeight: headline?.fontWeight || 700,
    headlineTransform: headline?.textTransform || 'none',
    headlineLetterSpacing: headline?.letterSpacing ?? 0,
    headlineSizeRatio: Math.max(36, Math.min(136, Math.round(headline?.fontSize || 74))),
    bodySizeRatio: Math.max(20, Math.min(84, Math.round(body?.fontSize || 32))),
    primaryColor: headline?.color || '#FFFFFF',
    accentColor: headline?.accentColor || '#38bdf8',
    secondaryColor: body?.color || '#DCE5EA',
    defaultScrimType: design.scrim.type,
    defaultScrimOpacity: design.scrim.opacity,
    defaultScrimColor: design.scrim.color,
    defaultShadowStrength: headline?.shadowStrength ?? 0.65,
    defaultAlign: headline?.align || 'center',
    placementBias: `Headline anchored near ${Math.round(headline?.y ?? 70)}% Y`,
    visualRules: `Saved from live slide (${design.scrim.type} scrim at ${Math.round(design.scrim.opacity * 100)}%).`,
    typographyNotes: `${headline?.fontFamily || 'Montserrat'} ${headline?.fontWeight || 700} paired with ${headline?.accentFontFamily || 'Caveat'} highlights.`,
    createdAt: new Date().toISOString(),
  };
}

// ============================================================================
// FEATURE 4: ONE-CLICK VISUAL BADGES & PROGRESS INDICATORS
// ============================================================================

export interface CarouselBadgePreset {
  kind: CarouselBadgeKind;
  buttonLabel: string;
  defaultText: string;
  defaultCorner: CarouselBadgeCorner;
}

export const CAROUSEL_BADGE_PRESETS: readonly CarouselBadgePreset[] = [
  {
    kind: 'exif-pill',
    buttonLabel: 'Spec / Tag',
    defaultText: 'PART 01 · PLAYBOOK',
    defaultCorner: 'top-left',
  },
  {
    kind: 'progress-dots',
    buttonLabel: 'Progress Dots',
    defaultText: 'DOTS',
    defaultCorner: 'bottom-left',
  },
  {
    kind: 'progress-counter',
    buttonLabel: 'Counter 01/07',
    defaultText: 'AUTO',
    defaultCorner: 'top-right',
  },
  {
    kind: 'swipe-arrow',
    buttonLabel: 'Swipe Cue →',
    defaultText: 'SWIPE →',
    defaultCorner: 'bottom-right',
  },
  {
    kind: 'before-after',
    buttonLabel: 'Before / After',
    defaultText: 'RAW → GRADED',
    defaultCorner: 'top-left',
  },
];

export function formatBadgeDisplayLabel(
  badge: CarouselSlideBadge,
  slideIndex: number,
  totalSlides: number
): string {
  const num = String(Math.max(1, slideIndex + 1)).padStart(2, '0');
  const tot = String(Math.max(1, totalSlides)).padStart(2, '0');
  if (badge.kind === 'progress-counter') {
    const trimmed = badge.label.trim();
    if (!trimmed || trimmed.toUpperCase() === 'AUTO' || /^\d{2}\s*\/\s*\d{2}$/.test(trimmed)) {
      return `${num} / ${tot}`;
    }
    return trimmed;
  }
  return badge.label || '';
}

export function addOrUpdateBadgeOnDesign(
  design: CarouselSlideDesign,
  kind: CarouselBadgeKind,
  accentColor = '#38bdf8'
): CarouselSlideDesign {
  const preset = CAROUSEL_BADGE_PRESETS.find((p) => p.kind === kind) ?? CAROUSEL_BADGE_PRESETS[0];
  const existing = design.badges ?? [];
  if (existing.some((b) => b.kind === kind)) {
    return design;
  }
  if (existing.length >= 4) {
    return design;
  }
  const newBadge: CarouselSlideBadge = {
    id: `badge-${kind}-${Date.now().toString(36)}`,
    kind,
    label: preset.defaultText,
    corner: preset.defaultCorner,
    accentColor,
  };
  return {
    ...design,
    badges: [...existing, newBadge],
  };
}

export function updateBadgeOnDesign(
  design: CarouselSlideDesign,
  badgeId: string,
  patch: Partial<CarouselSlideBadge>
): CarouselSlideDesign {
  const current = design.badges ?? [];
  return {
    ...design,
    badges: current.map((b) => (b.id === badgeId ? { ...b, ...patch } : b)),
  };
}

export function removeBadgeFromDesign(
  design: CarouselSlideDesign,
  badgeId: string
): CarouselSlideDesign {
  const remaining = (design.badges ?? []).filter((b) => b.id !== badgeId);
  if (remaining.length === 0) {
    const { badges: _removed, ...rest } = design;
    return rest;
  }
  return {
    ...design,
    badges: remaining,
  };
}

// ============================================================================
// FEATURE 5: HOOK A/B VARIANTS & CAPTION PAIRING
// ============================================================================

export interface CarouselHookVariant {
  id: string;
  angleLabel: 'Curiosity' | 'Contrarian' | 'Minimal';
  coverHeadline: string;
  coverSubline: string;
  pairedCaption: string;
  rationale: string;
}

export function applyHookVariantToDeck(
  deck: CarouselDeck,
  variant: CarouselHookVariant
): CarouselDeck {
  if (!deck.slides || deck.slides.length === 0) return deck;
  const nextSlides = deck.slides.map((slide, idx) => {
    if (idx !== 0) return slide;
    const plainHeadline = variant.coverHeadline.replace(/\*/g, '').trim();
    const plainSubline = variant.coverSubline.replace(/\*/g, '').trim();

    if (!slide.design) {
      return {
        ...slide,
        headline: plainHeadline || slide.headline,
        bodyCopy: plainSubline || slide.bodyCopy,
      };
    }

    const updatedLayers = slide.design.textLayers.map((layer) => {
      if (layer.role === 'headline') {
        return { ...layer, text: variant.coverHeadline.trim() || layer.text };
      }
      if (layer.role === 'body' && variant.coverSubline.trim()) {
        return { ...layer, text: variant.coverSubline.trim() };
      }
      return layer;
    });

    return {
      ...slide,
      headline: plainHeadline || slide.headline,
      bodyCopy: plainSubline || slide.bodyCopy,
      design: {
        ...slide.design,
        textLayers: updatedLayers,
      },
    };
  });

  return {
    ...deck,
    slides: nextSlides,
    caption: variant.pairedCaption.trim() || deck.caption,
    updatedAt: new Date().toISOString(),
  };
}

// ============================================================================
// FEATURE 6: FAVORITE DECKS & VERSION SNAPSHOTS
// ============================================================================

export function toggleDeckFavorite(
  deck: CarouselDeck,
  nowIso: string = new Date().toISOString()
): CarouselDeck {
  const nextFav = !Boolean(deck.isFavorite);
  if (nextFav) {
    return {
      ...deck,
      isFavorite: true,
      favoritedAt: nowIso,
      updatedAt: nowIso,
    };
  }
  const { isFavorite: _f, favoritedAt: _fa, ...rest } = deck;
  return {
    ...rest,
    updatedAt: nowIso,
  };
}

export function filterCarouselDecks(
  decks: readonly CarouselDeck[],
  view: 'all' | 'favorites'
): CarouselDeck[] {
  const filtered = view === 'favorites' ? decks.filter((d) => Boolean(d.isFavorite)) : [...decks];
  return filtered.sort((a, b) => {
    if (Boolean(a.isFavorite) !== Boolean(b.isFavorite)) {
      return a.isFavorite ? -1 : 1;
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function createDeckSnapshot(
  deck: CarouselDeck,
  label: string,
  nowIso: string = new Date().toISOString()
): CarouselDeck {
  const existing = deck.snapshots ?? [];
  const compactSlides: CarouselSlide[] = deck.slides.map((slide) => {
    if (!slide.design) return { ...slide };
    const { aiSnapshot: _omit, ...leanDesign } = slide.design;
    return { ...slide, design: leanDesign };
  });

  const cleanLabel =
    label.trim().slice(0, 64) || `v${existing.length + 1} Snapshot`;

  const snapshot: CarouselDeckSnapshot = {
    id: `snap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    label: cleanLabel,
    createdAt: nowIso,
    ...(deck.aspectRatio ? { aspectRatio: deck.aspectRatio } : {}),
    ...(deck.slideTransition ? { slideTransition: deck.slideTransition } : {}),
    slides: compactSlides,
    caption: deck.caption,
  };

  return {
    ...deck,
    snapshots: [snapshot, ...existing].slice(0, 6),
    updatedAt: nowIso,
  };
}

export function restoreDeckSnapshot(
  deck: CarouselDeck,
  snapshotId: string,
  nowIso: string = new Date().toISOString()
): CarouselDeck {
  const snap = (deck.snapshots ?? []).find((s) => s.id === snapshotId);
  if (!snap) return deck;
  return {
    ...deck,
    ...(snap.aspectRatio ? { aspectRatio: snap.aspectRatio } : {}),
    ...(snap.slideTransition ? { slideTransition: snap.slideTransition } : {}),
    slides: snap.slides.map((s) => ({ ...s })),
    caption: snap.caption,
    updatedAt: nowIso,
  };
}

export function deleteDeckSnapshot(
  deck: CarouselDeck,
  snapshotId: string,
  nowIso: string = new Date().toISOString()
): CarouselDeck {
  const nextSnaps = (deck.snapshots ?? []).filter((s) => s.id !== snapshotId);
  if (nextSnaps.length === 0) {
    const { snapshots: _removed, ...rest } = deck;
    return { ...rest, updatedAt: nowIso };
  }
  return {
    ...deck,
    snapshots: nextSnaps,
    updatedAt: nowIso,
  };
}

// ============================================================================
// FEATURE 7: IDEA / PLANNER COPY → AI PHOTO CAROUSEL MANAGER AUTO-TRANSFER
// ============================================================================

/**
 * Transfers a single slide's written `role`, `headline`, and `bodyCopy` cleanly
 * into its Photo Designer `design.textLayers` while preserving existing photos,
 * coordinates, and fonts when present.
 */
export function syncSlideCopyToPhotoLayers(
  slide: CarouselSlide,
  slideIndex: number,
  totalSlides: number,
  preset: CarouselStyleReference = BUILT_IN_CAROUSEL_STYLE_REFS[0],
  aspectRatio: CarouselAspectRatio = '4:5',
  overwriteExistingText = true
): CarouselSlide {
  if (!slide.design) {
    return {
      ...slide,
      design: buildDefaultSlideDesign(slide, preset, slideIndex, totalSlides, aspectRatio),
    };
  }

  const baseDesign = sanitizeSlideDesign(slide.design, slide, slideIndex, totalSlides);
  if (!overwriteExistingText) {
    return { ...slide, design: baseDesign };
  }

  const headlineText = (slide.headline || `Slide ${slide.slideNumber} Headline`).slice(0, 320);
  const bodyText = (slide.bodyCopy || '').trim().slice(0, 320);

  let hasHeadline = false;
  let hasBody = false;

  const updatedLayers = baseDesign.textLayers
    .filter((layer) => layer.role !== 'kicker')
    .map((layer) => {
      if (layer.role === 'headline' && !hasHeadline) {
        hasHeadline = true;
        return { ...layer, text: headlineText };
      }
      if (layer.role === 'body' && !hasBody) {
        hasBody = true;
        return { ...layer, text: bodyText };
      }
      return layer;
    });

  const referenceTemplate = buildDefaultSlideDesign(
    slide,
    preset,
    slideIndex,
    totalSlides,
    aspectRatio
  );

  if (!hasHeadline) {
    const fallbackHeadline = referenceTemplate.textLayers.find((l) => l.role === 'headline');
    if (fallbackHeadline) updatedLayers.unshift(fallbackHeadline);
  }
  if (!hasBody && bodyText) {
    const fallbackBody = referenceTemplate.textLayers.find((l) => l.role === 'body');
    if (fallbackBody) updatedLayers.push(fallbackBody);
  }

  // Filter empty non-essential body layers if bodyCopy was cleared
  const cleanedLayers = updatedLayers.filter((l) =>
    l.role === 'body' ? Boolean(l.text.trim()) : true
  );

  return {
    ...slide,
    design: {
      ...baseDesign,
      textLayers: cleanedLayers.length > 0 ? cleanedLayers : referenceTemplate.textLayers,
    },
  };
}

/**
 * Automatically populates Photo Manager `design` objects across every slide in a
 * `CarouselDeck` directly from its generated Idea / Script Planner slide copy,
 * optionally applying a Top-20 font combination or Style DNA Brand Palette.
 */
export function populateDeckSlideDesignsFromCopy(
  deck: CarouselDeck,
  options: {
    preset?: CarouselStyleReference;
    combinationId?: string;
    brandPreset?: StyleDnaBrandPalettePreset | null;
    overwriteExistingText?: boolean;
  } = {}
): CarouselDeck {
  const aspectRatio: CarouselAspectRatio =
    deck.aspectRatio === '3:4' || deck.aspectRatio === '16:9' ? deck.aspectRatio : '4:5';
  const preset = options.preset ?? BUILT_IN_CAROUSEL_STYLE_REFS[0];
  const combo: CarouselFontCombination | undefined = options.combinationId
    ? CAROUSEL_FONT_COMBINATIONS.find((c) => c.id === options.combinationId)
    : undefined;
  const overwrite = options.overwriteExistingText !== false;
  const total = deck.slides.length || 1;

  const populatedSlides = deck.slides.map((slide, idx) => {
    const synced = syncSlideCopyToPhotoLayers(slide, idx, total, preset, aspectRatio, overwrite);
    let design = synced.design!;

    if (options.brandPreset) {
      design = applyBrandPalettePresetToDesign(design, options.brandPreset, !combo);
    }
    if (combo) {
      design = applyFontCombinationToDesign(design, combo, {
        applyColors: !options.brandPreset,
        applyEffect: true,
      });
    }

    return {
      ...synced,
      design: {
        ...design,
        aiSnapshot: {
          scrim: { ...design.scrim },
          textLayers: design.textLayers.map((l) => ({ ...l })),
        },
      },
    };
  });

  return {
    ...deck,
    slides: populatedSlides,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Applies a profile's Visual Kit (primary/secondary accents, font pairing,
 * default aspect ratio, scrim intensity, watermark handle, and optional CTA)
 * across every slide in a CarouselDeck.
 */
export function applyVisualKitToCarouselDeck(
  deck: CarouselDeck,
  visualKit: CreatorPersonalization['visualKit'] | null | undefined,
  options: {
    applyFontCombination?: boolean;
    defaultCta?: string;
    overwriteAspectRatio?: boolean;
  } = {}
): CarouselDeck {
  if (!visualKit) return deck;
  const aspectRatio: CarouselAspectRatio =
    options.overwriteAspectRatio === false && deck.aspectRatio
      ? deck.aspectRatio
      : visualKit.defaultAspectRatio;
  const scrimOpacity =
    visualKit.scrimIntensity === 'subtle'
      ? 0.45
      : visualKit.scrimIntensity === 'deep'
        ? 0.88
        : 0.72;
  const combo =
    options.applyFontCombination !== false
      ? CAROUSEL_FONT_COMBINATIONS.find((c) => c.id === visualKit.fontPairingId) ||
        CAROUSEL_FONT_COMBINATIONS[0]
      : undefined;
  const total = deck.slides.length || 1;
  const cleanHandle = (visualKit.watermarkHandle || '').trim();
  const cleanCta = (options.defaultCta || '').trim();

  const updatedSlides = deck.slides.map((slide, idx) => {
    const baseDesign = slide.design
      ? sanitizeSlideDesign(slide.design, slide, idx, total)
      : buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], idx, total, aspectRatio);

    let nextDesign = combo
      ? applyFontCombinationToDesign(baseDesign, combo, {
          applyColors: false,
          applyEffect: true,
        })
      : { ...baseDesign };

    nextDesign = {
      ...nextDesign,
      scrim: {
        ...nextDesign.scrim,
        type: nextDesign.scrim.type === 'none' ? 'bottom' : nextDesign.scrim.type,
        opacity: scrimOpacity,
      },
      textLayers: nextDesign.textLayers.map((layer) => ({
        ...layer,
        ...(combo
          ? {
              fontFamily: layer.role === 'headline' ? combo.headlineFont : combo.bodyFont,
              accentFontFamily: combo.accentFont,
            }
          : {}),
        accentColor:
          layer.role === 'headline'
            ? visualKit.primaryAccentHex
            : visualKit.secondaryAccentHex,
        ...(layer.role === 'body' && nextDesign.textLayers.length > 1
          ? { effectColor: visualKit.secondaryAccentHex }
          : {}),
      })),
    };

    const preservedBadges = (nextDesign.badges ?? []).filter(
      (b) => b.id !== 'badge-visual-kit-watermark'
    );
    if (visualKit.showWatermark && cleanHandle) {
      if (preservedBadges.length < 4) {
        nextDesign = {
          ...nextDesign,
          badges: [
            ...preservedBadges,
            {
              id: 'badge-visual-kit-watermark',
              kind: 'exif-pill',
              label: cleanHandle,
              corner: 'top-left',
              accentColor: visualKit.primaryAccentHex,
            },
          ],
        };
      }
    } else if (preservedBadges.length > 0) {
      nextDesign = { ...nextDesign, badges: preservedBadges };
    } else if (nextDesign.badges) {
      const { badges: _removed, ...rest } = nextDesign;
      nextDesign = rest;
    }

    // Apply default CTA to closing slide only if still placeholder/empty
    let nextBodyCopy = slide.bodyCopy;
    const isClosingSlide = total > 1 && idx === total - 1;
    if (
      isClosingSlide &&
      cleanCta &&
      (!nextBodyCopy.trim() ||
        /bookmark this deck and follow @yourhandle/i.test(nextBodyCopy))
    ) {
      nextBodyCopy = cleanCta;
      nextDesign = {
        ...nextDesign,
        textLayers: nextDesign.textLayers.map((layer) =>
          layer.role === 'body' ? { ...layer, text: cleanCta } : layer
        ),
      };
    }

    return {
      ...slide,
      bodyCopy: nextBodyCopy,
      design: nextDesign,
    };
  });

  return {
    ...deck,
    aspectRatio,
    slides: updatedSlides,
    updatedAt: new Date().toISOString(),
  };
}


