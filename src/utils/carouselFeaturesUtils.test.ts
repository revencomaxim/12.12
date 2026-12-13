import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOrUpdateBadgeOnDesign,
  applyHookVariantToDeck,
  applyPanoramicSplitToSlides,
  applyVisualKitToCarouselDeck,
  buildBrandKitFromSlideDesign,
  clearPanoramicGroupFromSlides,
  computePanoramicDrawRect,
  createDeckSnapshot,
  deleteDeckSnapshot,
  filterCarouselDecks,
  formatBadgeDisplayLabel,
  removeBadgeFromDesign,
  restoreDeckSnapshot,
  syncSlideStyleAcrossDeck,
  toggleDeckFavorite,
  updateBadgeOnDesign,
} from './carouselFeaturesUtils';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  buildDefaultSlideDesign,
  sanitizeSlideDesign,
} from './carouselPhotoUtils';
import { createBlankCarouselDeck, sanitizeDeckSnapshots } from './carouselUtils';

test('Panoramic split geometry aligns adjacent tiles with zero horizontal seam', () => {
  // Wide 16:9 image (1920x1080) split across 2 portrait 4:5 (1080x1350) tiles
  const tile0 = computePanoramicDrawRect({
    imgWidth: 1920,
    imgHeight: 1080,
    canvasWidth: 1080,
    canvasHeight: 1350,
    sliceIndex: 0,
    spanCount: 2,
    panY: 0,
    zoom: 1,
  });
  const tile1 = computePanoramicDrawRect({
    imgWidth: 1920,
    imgHeight: 1080,
    canvasWidth: 1080,
    canvasHeight: 1350,
    sliceIndex: 1,
    spanCount: 2,
    panY: 0,
    zoom: 1,
  });

  // Same scaled dimensions & vertical offset, shifted cleanly by exactly 1 canvasWidth (1080px)
  assert.equal(tile0.drawW, tile1.drawW);
  assert.equal(tile0.drawH, tile1.drawH);
  assert.equal(tile0.offsetY, tile1.offsetY);
  assert.equal(Math.round(tile0.offsetX - tile1.offsetX), 1080);

  // Virtual width (2160) / 1350 = 1.6, image ratio 1.777 -> drawW = 1350 * (16/9) = 2400
  assert.equal(Math.round(tile0.drawW), 2400);
  assert.equal(Math.round(tile0.drawH), 1350);
});

test('applyPanoramicSplitToSlides & clearPanoramicGroupFromSlides manage consecutive slices cleanly', () => {
  const deck = createBlankCarouselDeck(5);
  const splitSlides = applyPanoramicSplitToSlides(
    deck.slides,
    1,
    3,
    'cphoto-pano-1',
    'wide-gym.jpg'
  );

  assert.equal(splitSlides[0].design?.panoramic, undefined);
  assert.equal(splitSlides[1].design?.photoId, 'cphoto-pano-1');
  assert.equal(splitSlides[1].design?.panoramic?.spanCount, 3);
  assert.equal(splitSlides[1].design?.panoramic?.sliceIndex, 0);
  assert.equal(splitSlides[2].design?.panoramic?.sliceIndex, 1);
  assert.equal(splitSlides[3].design?.panoramic?.sliceIndex, 2);
  assert.equal(
    splitSlides[1].design?.panoramic?.groupId,
    splitSlides[3].design?.panoramic?.groupId
  );

  // Sanitize preserves panoramic metadata cleanly
  const sanitizedSlice2 = sanitizeSlideDesign(
    splitSlides[2].design,
    splitSlides[2],
    2,
    5
  );
  assert.deepEqual(sanitizedSlice2.panoramic, splitSlides[2].design?.panoramic);

  const groupId = splitSlides[1].design!.panoramic!.groupId;
  const cleared = clearPanoramicGroupFromSlides(splitSlides, groupId);
  assert.equal(cleared[1].design?.panoramic, undefined);
  assert.equal(cleared[2].design?.panoramic, undefined);
  assert.equal(cleared[3].design?.panoramic, undefined);
});

test('syncSlideStyleAcrossDeck propagates Slide 01 typography hierarchy, colors, & scrim across deck', () => {
  const deck = createBlankCarouselDeck(4);
  deck.slides[0].design = {
    ...buildDefaultSlideDesign(deck.slides[0], BUILT_IN_CAROUSEL_STYLE_REFS[0], 0, 4),
    scrim: { type: 'vignette', opacity: 0.65, color: '#111827' },
    textLayers: [
      {
        id: 'layer-headline-1',
        role: 'headline',
        text: 'Slide 1 Hook',
        x: 50,
        y: 65,
        maxWidth: 80,
        fontFamily: 'Playfair Display',
        accentFontFamily: 'Dancing Script',
        fontSize: 88,
        fontWeight: 700,
        lineHeight: 1.05,
        letterSpacing: 0.04,
        align: 'left',
        textTransform: 'uppercase',
        italic: false,
        color: '#FAF0E6',
        accentColor: '#38BDF8',
        shadowStrength: 0.85,
        backdrop: 'frost',
        backdropColor: '#0B1116',
        rotation: 0,
      },
      {
        id: 'layer-body-1',
        role: 'body',
        text: 'Teaser line',
        x: 50,
        y: 82,
        maxWidth: 78,
        fontFamily: 'Plus Jakarta Sans',
        accentFontFamily: 'Dancing Script',
        fontSize: 34,
        fontWeight: 500,
        lineHeight: 1.4,
        letterSpacing: 0,
        align: 'left',
        textTransform: 'none',
        italic: false,
        color: '#CBD5E1',
        accentColor: '#38BDF8',
        shadowStrength: 0.5,
        backdrop: 'none',
        backdropColor: '#0B1116',
        rotation: 0,
      },
    ],
  };

  const synced = syncSlideStyleAcrossDeck(deck.slides, 0);
  const s3Headline = synced[2].design?.textLayers.find((l) => l.role === 'headline');
  const s3Body = synced[2].design?.textLayers.find((l) => l.role === 'body');

  assert.equal(synced[2].design?.scrim.type, 'vignette');
  assert.equal(synced[2].design?.scrim.opacity, 0.65);
  assert.equal(s3Headline?.fontFamily, 'Playfair Display');
  assert.equal(s3Headline?.fontSize, 88);
  assert.equal(s3Headline?.color, '#FAF0E6');
  assert.equal(s3Headline?.accentColor, '#38BDF8');
  assert.equal(s3Headline?.text, deck.slides[2].headline); // Preserves destination text!
  assert.equal(s3Body?.fontFamily, 'Plus Jakarta Sans');
  assert.equal(s3Body?.fontSize, 34);

  const brandKit = buildBrandKitFromSlideDesign({
    name: 'Midnight Serif Kit',
    design: synced[0].design!,
  });
  assert.equal(brandKit.headlineFont, 'Playfair Display');
  assert.equal(brandKit.bodyFont, 'Plus Jakarta Sans');
  assert.equal(brandKit.primaryColor, '#FAF0E6');
  assert.equal(brandKit.accentColor, '#38BDF8');
  assert.equal(brandKit.defaultScrimType, 'vignette');
});

test('Visual badges can be added, updated, formatted dynamically, sanitized, and removed', () => {
  const slide = createBlankCarouselDeck(7).slides[0];
  let design = buildDefaultSlideDesign(slide, BUILT_IN_CAROUSEL_STYLE_REFS[0], 0, 7);

  design = addOrUpdateBadgeOnDesign(design, 'exif-pill', '#F28C28');
  design = addOrUpdateBadgeOnDesign(design, 'progress-counter', '#2BB3C0');
  assert.equal(design.badges?.length, 2);

  // Duplicate kind does not duplicate badge
  design = addOrUpdateBadgeOnDesign(design, 'exif-pill', '#F28C28');
  assert.equal(design.badges?.length, 2);

  const counterBadge = design.badges!.find((b) => b.kind === 'progress-counter')!;
  assert.equal(formatBadgeDisplayLabel(counterBadge, 2, 7), '03 / 07');

  const exifBadge = design.badges!.find((b) => b.kind === 'exif-pill')!;
  design = updateBadgeOnDesign(design, exifBadge.id, {
    label: '35mm · f/1.4',
    corner: 'bottom-left',
  });
  assert.equal(design.badges!.find((b) => b.id === exifBadge.id)?.label, '35mm · f/1.4');
  assert.equal(design.badges!.find((b) => b.id === exifBadge.id)?.corner, 'bottom-left');

  const sanitized = sanitizeSlideDesign(design, slide, 0, 7);
  assert.equal(sanitized.badges?.length, 2);

  design = removeBadgeFromDesign(design, exifBadge.id);
  design = removeBadgeFromDesign(design, counterBadge.id);
  assert.equal(design.badges, undefined);
});

test('applyHookVariantToDeck updates Slide 01 headline/subline layers and deck caption', () => {
  const deck = createBlankCarouselDeck(5);
  deck.slides[0].design = buildDefaultSlideDesign(
    deck.slides[0],
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    5
  );

  const updated = applyHookVariantToDeck(deck, {
    id: 'var-2',
    angleLabel: 'Contrarian',
    coverHeadline: 'Stop *Buying* Lenses.',
    coverSubline: 'One bounce card beats a $2k prime.',
    pairedCaption: 'Save this lighting rule before your next shoot.\n\n#filmmaking',
    rationale: 'Challenges gear obsession',
  });

  assert.equal(updated.slides[0].headline, 'Stop Buying Lenses.');
  assert.equal(
    updated.slides[0].design?.textLayers.find((l) => l.role === 'headline')?.text,
    'Stop *Buying* Lenses.'
  );
  assert.equal(
    updated.slides[0].design?.textLayers.find((l) => l.role === 'body')?.text,
    'One bounce card beats a $2k prime.'
  );
  assert.match(updated.caption, /Save this lighting rule/);
});

test('Favorites filtering and Version Snapshot create/restore/delete + capping work deterministically', () => {
  const d1 = { ...createBlankCarouselDeck(4), id: 'd1', title: 'Deck 1', updatedAt: '2026-11-28T10:00:00Z' };
  const d2 = { ...createBlankCarouselDeck(4), id: 'd2', title: 'Deck 2', updatedAt: '2026-11-29T10:00:00Z' };

  const d1Fav = toggleDeckFavorite(d1, '2026-11-29T12:00:00Z');
  assert.equal(d1Fav.isFavorite, true);
  assert.equal(d1Fav.favoritedAt, '2026-11-29T12:00:00Z');

  const sortedAll = filterCarouselDecks([d2, d1Fav], 'all');
  assert.equal(sortedAll[0].id, 'd1'); // Favorite floats first
  assert.equal(filterCarouselDecks([d2, d1Fav], 'favorites').length, 1);

  const d1Unfav = toggleDeckFavorite(d1Fav, '2026-11-29T12:05:00Z');
  assert.equal(d1Unfav.isFavorite, undefined);

  // Snapshots
  let snapDeck = createDeckSnapshot(d2, 'v1 Minimal', '2026-11-29T13:00:00Z');
  assert.equal(snapDeck.snapshots?.length, 1);
  const v1Id = snapDeck.snapshots![0].id;

  // Mutate live slides & caption
  snapDeck = {
    ...snapDeck,
    caption: 'Mutated caption',
    slides: snapDeck.slides.map((s, idx) =>
      idx === 0 ? { ...s, headline: 'Mutated Hook' } : s
    ),
  };

  // Restore snapshot v1
  const restored = restoreDeckSnapshot(snapDeck, v1Id, '2026-11-29T13:10:00Z');
  assert.equal(restored.slides[0].headline, d2.slides[0].headline);
  assert.equal(restored.caption, d2.caption);
  assert.equal(restored.snapshots?.length, 1);

  // Cap at 6 snapshots max
  let manySnaps = restored;
  for (let i = 0; i < 8; i++) {
    manySnaps = createDeckSnapshot(manySnaps, `Snap ${i}`);
  }
  assert.equal(manySnaps.snapshots?.length, 6);
  assert.equal(manySnaps.snapshots?.[0].label, 'Snap 7');

  // sanitizeDeckSnapshots enforces cap and compacts slides
  const cleanSnaps = sanitizeDeckSnapshots(manySnaps.snapshots);
  assert.equal(cleanSnaps.length, 6);

  const afterDelete = deleteDeckSnapshot(restored, v1Id);
  assert.equal(afterDelete.snapshots, undefined);
});

test('applyVisualKitToCarouselDeck applies aspectRatio, fonts, accents, scrim, watermark, and closing CTA immutably', () => {
  const deck = createBlankCarouselDeck(5);
  const originalTitle = deck.title;
  const updated = applyVisualKitToCarouselDeck(
    deck,
    {
      defaultAspectRatio: '3:4',
      defaultSlideCount: 5,
      fontPairingId: 'editorial-serif-luxury',
      primaryAccentHex: '#F28C28',
      secondaryAccentHex: '#2BB3C0',
      scrimIntensity: 'deep',
      watermarkHandle: '@northstar',
      showWatermark: true,
    },
    { defaultCta: 'Comment KIT for the breakdown' }
  );

  assert.equal(deck.aspectRatio, '4:5'); // Input deck not mutated
  assert.equal(updated.title, originalTitle);
  assert.equal(updated.aspectRatio, '3:4');

  const slide0 = updated.slides[0];
  assert.equal(slide0.design?.scrim.opacity, 0.88);
  assert.equal(
    slide0.design?.textLayers.find((l) => l.role === 'headline')?.accentColor,
    '#F28C28'
  );
  assert.equal(
    slide0.design?.textLayers.find((l) => l.role === 'body')?.accentColor,
    '#2BB3C0'
  );
  const watermarkBadge = slide0.design?.badges?.find((b) => b.id === 'badge-visual-kit-watermark');
  assert.equal(watermarkBadge?.label, '@northstar');
  assert.equal(watermarkBadge?.corner, 'top-left');

  const closingSlide = updated.slides[updated.slides.length - 1];
  assert.equal(closingSlide.bodyCopy, 'Comment KIT for the breakdown');
});

