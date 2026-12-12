import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  CAROUSEL_COLOR_PALETTES,
  CAROUSEL_FONT_COMBINATIONS,
  CAROUSEL_FONT_OPTIONS,
  PhotoDecodeSyncError,
  applySlideOrder,
  autoTuneLayerVisibility,
  buildBrandPaletteFromStyleDNA,
  buildDefaultSlideDesign,
  buildPhotoDecodeFailureError,
  buildStoredZipArchive,
  bytesToBase64DataUrl,
  clampPositionWithSnap,
  deriveSlideOrder,
  detectSlideLayoutIssues,
  evaluateLayerReadability,
  haveCarouselSlideOrderChanged,
  isDirectlySyncableRasterMime,
  parseAccentTextSegments,
  reorderDeckWithSlideOrder,
  resolveEffectiveImageMime,
  sanitizeSlideDesign,
  smartRepositionSlideLayout,
  sniffImageMimeFromBytes,
} from './carouselPhotoUtils';

test('sniffImageMimeFromBytes detects JPEG, PNG, WebP, GIF, and HEIC headers', () => {
  assert.equal(sniffImageMimeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(
    sniffImageMimeFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/png'
  );
  assert.equal(
    sniffImageMimeFromBytes(
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
    ),
    'image/webp'
  );
  assert.equal(
    sniffImageMimeFromBytes(
      new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])
    ),
    'image/heic'
  );
  assert.equal(sniffImageMimeFromBytes(new Uint8Array([])), null);
});

test('resolveEffectiveImageMime recovers MIME when IndexedDB Blob.type is missing', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(resolveEffectiveImageMime('', pngBytes), 'image/png');
  assert.equal(resolveEffectiveImageMime('application/octet-stream', pngBytes), 'image/png');
  assert.equal(
    resolveEffectiveImageMime('', new Uint8Array([1, 2, 3, 4]), 'slide_cover.webp'),
    'image/webp'
  );
});

test('bytesToBase64DataUrl round-trips binary bytes cleanly', () => {
  const original = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
  const dataUrl = bytesToBase64DataUrl(original, 'image/png');
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const decoded = Uint8Array.from(Buffer.from(dataUrl.split(',')[1], 'base64'));
  assert.deepEqual(decoded, original);
});

test('isDirectlySyncableRasterMime accepts webp, jpeg, png and rejects heic', () => {
  assert.equal(isDirectlySyncableRasterMime('image/jpeg'), true);
  assert.equal(isDirectlySyncableRasterMime('image/png'), true);
  assert.equal(isDirectlySyncableRasterMime('image/webp'), true);
  assert.equal(isDirectlySyncableRasterMime('image/heic'), false);
});

test('buildPhotoDecodeFailureError classifies empty blobs and HEIC gracefully', () => {
  const emptyErr = buildPhotoDecodeFailureError(0, 'image/jpeg');
  assert.ok(emptyErr instanceof PhotoDecodeSyncError);
  assert.equal(emptyErr.kind, 'empty_blob');
  assert.match(emptyErr.message, /empty/i);

  const heicErr = buildPhotoDecodeFailureError(4096, 'image/heic');
  assert.equal(heicErr.kind, 'heic_unsupported');
  assert.match(heicErr.message, /HEIC/i);
});

test('CAROUSEL_COLOR_PALETTES, CAROUSEL_FONT_COMBINATIONS, and CAROUSEL_FONT_OPTIONS maintain expected counts', () => {
  assert.equal(CAROUSEL_COLOR_PALETTES.length, 24);
  assert.equal(CAROUSEL_FONT_COMBINATIONS.length, 20);
  assert.ok(CAROUSEL_FONT_OPTIONS.length >= 30);
});

test('parseAccentTextSegments splits asterisk highlights accurately', () => {
  assert.deepEqual(parseAccentTextSegments('Why *dark* shadows win'), [
    { text: 'Why ', accent: false },
    { text: 'dark', accent: true },
    { text: ' shadows win', accent: false },
  ]);
  assert.deepEqual(parseAccentTextSegments('Plain copy'), [{ text: 'Plain copy', accent: false }]);
});

test('slide order helpers preserve deck sequencing and detect order changes', () => {
  const slides = [
    { id: 's1', slideNumber: 1 },
    { id: 's2', slideNumber: 2 },
    { id: 's3', slideNumber: 3 },
  ];
  assert.deepEqual(deriveSlideOrder(slides), ['s1', 's2', 's3']);

  const reordered = reorderDeckWithSlideOrder(slides, 0, 2);
  assert.deepEqual(reordered.slideOrder, ['s2', 's3', 's1']);
  assert.equal(reordered.movedSlideId, 's1');
  assert.equal(haveCarouselSlideOrderChanged(slides, reordered.slides), true);
  assert.equal(haveCarouselSlideOrderChanged(slides, slides), false);

  const applied = applySlideOrder(slides, ['s3', 's1']);
  assert.deepEqual(applied.map((s) => s.id), ['s3', 's1', 's2']);
  assert.deepEqual(applied.map((s) => s.slideNumber), [1, 2, 3]);
});

test('evaluateLayerReadability and autoTuneLayerVisibility improve low-contrast white-on-bright layouts', () => {
  const low = evaluateLayerReadability(0.85, '#FFFFFF', 0.1, '#070B0E', 'none', '#0B1116');
  assert.equal(low.status, 'low');

  const base = buildDefaultSlideDesign({ headline: 'Bright Shot', bodyCopy: 'Sub' }, BUILT_IN_CAROUSEL_STYLE_REFS[0], 0, 5);
  const tuned = autoTuneLayerVisibility(base.textLayers[0], 0.85, { type: 'none', opacity: 0.1, color: '#070B0E' });
  assert.ok(tuned.scrim.opacity >= 0.78);
  assert.equal(tuned.layer.backdrop, 'frost');
});

test('detectSlideLayoutIssues and smartRepositionSlideLayout move layers out of clipping & protected zones', () => {
  const base = buildDefaultSlideDesign(
    { headline: 'Subject Headline', bodyCopy: 'Supporting text' },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    5,
    '4:5'
  );
  const riskyDesign = sanitizeSlideDesign(
    {
      ...base,
      protectedZones: [{ x: 50, y: 68, w: 30, h: 25, label: 'Face' }],
      textLayers: [
        { ...base.textLayers[0], x: 50, y: 68 },
        { ...base.textLayers[1], x: 50, y: 69 },
      ],
    },
    { headline: 'Subject Headline', bodyCopy: 'Supporting text' },
    0,
    5
  );
  const issues = detectSlideLayoutIssues(riskyDesign, '4:5');
  assert.ok(issues.some((i) => i.kind === 'subject-block'));

  const fixed = smartRepositionSlideLayout(riskyDesign, '4:5');
  assert.equal(fixed.changed, true);
  assert.ok(fixed.movedLayerIds.length > 0);
  assert.ok(fixed.clearedVisualElements.includes('Face'));
  assert.equal(clampPositionWithSnap(50.8, 49.5, true).snappedX, 50);
});

test('buildBrandPaletteFromStyleDNA returns 3 themed presets and buildStoredZipArchive produces valid PK ZIP headers', () => {
  const brand = buildBrandPaletteFromStyleDNA({
    id: 'dna-1',
    name: 'Creator Blueprint',
    sourceLabel: 'Test',
    voiceTone: 'Direct',
    pacingFormula: 'Fast',
    hookPattern: 'Bold claim',
    visualSignature: 'Technical dark',
    captionFormula: 'Short CTA',
    defaultFraming: 'Medium',
    targetDurationSeconds: 45,
    targetWordRange: [90, 130],
    beatStructure: [],
    signaturePhrases: [],
  });
  assert.equal(brand.presets.length, 3);

  const zip = buildStoredZipArchive([
    { name: 'slide-01.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
  ]);
  // Local file header PK\x03\x04
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  // EOCD PK\x05\x06 at zip.length - 22
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);
});
