import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAROUSEL_DISPLACEMENT_PRESETS,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_OVERLAY_EFFECTS,
  ZERO_STATE_OVERLAY_EFFECTS,
  applyDisplacementPresetToDesign,
  batchApplyOverlayEffectsToSlides,
  buildCssImageFilter,
  buildDirectionalCssScrim,
  buildDisplacementOverlayPath,
  computeOverlayTransformStyle,
  flipOverlayDirection,
  nudgePhotoPan,
  resetDesignOverlayEffects,
  resolveOverlayEffects,
  snapPhotoPanWithGuides,
  stepPhotoZoom,
  syncScrimTypeWithDirection,
} from './carouselDisplacementUtils';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  buildDefaultSlideDesign,
  sanitizeSlideDesign,
} from './carouselPhotoUtils';

function assertNoUndefinedDeep(value: unknown, path = 'root'): void {
  if (value === undefined) {
    assert.fail(`Found undefined value at ${path}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoUndefinedDeep(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) {
        assert.fail(`Found undefined property at ${path}.${key}`);
      }
      assertNoUndefinedDeep(val, `${path}.${key}`);
    }
  }
}

test('CAROUSEL_DISPLACEMENT_PRESETS includes Ripple, Glitch, Wavy, Liquid, and Curved up/down presets', () => {
  const names = CAROUSEL_DISPLACEMENT_PRESETS.map((p) => p.name);
  assert.ok(CAROUSEL_DISPLACEMENT_PRESETS.length >= 10);
  assert.ok(names.includes('Ripple'));
  assert.ok(names.includes('Glitch'));
  assert.ok(names.includes('Wavy'));
  assert.ok(names.includes('Liquid'));
  assert.ok(names.includes('Curved Arch ↓'));
  assert.ok(names.includes('Curved Dome ↑'));
  assert.ok(names.includes('White Mid ↓'));
  assert.ok(names.includes('White Mid ↑'));
});

test('flipOverlayDirection reverses bottom/top and left/right cleanly', () => {
  assert.equal(flipOverlayDirection('bottom'), 'top');
  assert.equal(flipOverlayDirection('top'), 'bottom');
  assert.equal(flipOverlayDirection('left'), 'right');
  assert.equal(flipOverlayDirection('right'), 'left');
  assert.equal(flipOverlayDirection('center'), 'bottom');
});

test('syncScrimTypeWithDirection keeps mid-fade and edge scrim types synced with flip direction', () => {
  assert.equal(syncScrimTypeWithDirection('mid-fade-bottom', 'top'), 'mid-fade-top');
  assert.equal(syncScrimTypeWithDirection('mid-fade-top', 'bottom'), 'mid-fade-bottom');
  assert.equal(syncScrimTypeWithDirection('bottom', 'top'), 'top');
  assert.equal(syncScrimTypeWithDirection('top', 'bottom'), 'bottom');
  assert.equal(syncScrimTypeWithDirection('none', 'center'), 'vignette');
});

test('computeOverlayTransformStyle clamps stretchX/stretchY to 25..200% and sets anchored transformOrigin', () => {
  const stretched = computeOverlayTransformStyle({
    ...DEFAULT_OVERLAY_EFFECTS,
    direction: 'top',
    stretchX: 145,
    stretchY: 160,
  });
  assert.equal(stretched.transform, 'scale(1.450, 1.600)');
  assert.equal(stretched.transformOrigin, 'center top');

  const clampedLow = computeOverlayTransformStyle({
    ...DEFAULT_OVERLAY_EFFECTS,
    direction: 'left',
    stretchX: 5,
    stretchY: 400,
  });
  assert.equal(clampedLow.transform, 'scale(0.250, 2.000)');
  assert.equal(clampedLow.transformOrigin, 'left center');
});

test('buildDisplacementOverlayPath generates valid SVG paths for curved, ripple, glitch, wavy, and liquid across directions', () => {
  const straight = buildDisplacementOverlayPath(
    { ...DEFAULT_OVERLAY_EFFECTS, displacementPreset: 'none', curveDepth: 0 },
    'mid-fade-bottom'
  );
  assert.equal(straight, null);

  const modes = ['curved', 'ripple', 'glitch', 'wavy', 'liquid'] as const;
  const dirs = ['bottom', 'top', 'left', 'right'] as const;

  for (const mode of modes) {
    for (const dir of dirs) {
      const res = buildDisplacementOverlayPath(
        {
          ...DEFAULT_OVERLAY_EFFECTS,
          direction: dir,
          displacementPreset: mode,
          curveDepth: 65,
          displacementIntensity: 80,
        },
        'mid-fade-bottom'
      );
      assert.ok(res, `Expected path for ${mode} (${dir})`);
      assert.ok(res.svgPath.startsWith('M '));
      assert.ok(res.svgPath.endsWith(' Z'));
      assert.ok(res.points.length >= 14);
    }
  }
});

test('buildDirectionalCssScrim reflects flipped top/bottom/left/right gradients', () => {
  const base = buildDefaultSlideDesign(
    { headline: 'Hook', bodyCopy: 'Detail', role: 'Cover', slideNumber: 1 },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    7,
    '4:5'
  );
  const bottomCss = buildDirectionalCssScrim({
    ...base,
    scrim: { type: 'mid-fade-bottom', color: '#FFFFFF', opacity: 0.96 },
    overlayEffects: { ...DEFAULT_OVERLAY_EFFECTS, direction: 'bottom' },
  });
  const topCss = buildDirectionalCssScrim({
    ...base,
    scrim: { type: 'mid-fade-bottom', color: '#FFFFFF', opacity: 0.96 },
    overlayEffects: { ...DEFAULT_OVERLAY_EFFECTS, direction: 'top' },
  });
  const leftCss = buildDirectionalCssScrim({
    ...base,
    scrim: { type: 'mid-fade-bottom', color: '#FFFFFF', opacity: 0.96 },
    overlayEffects: { ...DEFAULT_OVERLAY_EFFECTS, direction: 'left' },
  });
  assert.ok(bottomCss?.includes('to bottom'));
  assert.ok(topCss?.includes('to top'));
  assert.ok(leftCss?.includes('to right'));
});

test('applyDisplacementPresetToDesign applies Ripple preset and preserves photo without undefined fields', () => {
  const base = buildDefaultSlideDesign(
    { headline: 'Why 14-Year-Old Me', bodyCopy: 'Gaming taught pacing.', role: 'Cover', slideNumber: 1 },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    7,
    '4:5'
  );
  base.photoId = 'photo-123';
  base.photoName = 'frame.jpg';

  const ripple = CAROUSEL_DISPLACEMENT_PRESETS.find((p) => p.id === 'disp-ripple')!;
  const updated = applyDisplacementPresetToDesign(base, ripple, '4:5');

  assert.equal(updated.photoId, 'photo-123');
  assert.equal(updated.overlayEffects?.displacementPreset, 'ripple');
  assert.equal(updated.overlayEffects?.direction, 'bottom');
  assert.equal(updated.appliedPresetId, 'disp-ripple');
  assertNoUndefinedDeep(updated);

  const reset = resetDesignOverlayEffects({
    ...updated,
    overlayEffects: {
      direction: 'top',
      stretchX: 165,
      stretchY: 140,
      curveDepth: 88,
      displacementPreset: 'liquid',
      displacementIntensity: 92,
    },
  });
  assert.deepEqual(reset.overlayEffects, ZERO_STATE_OVERLAY_EFFECTS);
  assert.equal(reset.overlayEffects?.displacementPreset, 'none');
  assert.equal(reset.overlayEffects?.curveDepth, 0);
  assert.equal(reset.overlayEffects?.displacementIntensity, 0);
  assert.equal(reset.overlayEffects?.stretchX, 100);
  assert.equal(reset.overlayEffects?.stretchY, 100);
  assert.equal(reset.overlayEffects?.direction, 'bottom');
  assert.equal('appliedPresetId' in reset, false);
  assertNoUndefinedDeep(reset);
});

test('buildCssImageFilter, stepPhotoZoom, and nudgePhotoPan enforce bounds and clean defaults', () => {
  assert.equal(buildCssImageFilter(DEFAULT_IMAGE_ADJUSTMENTS), undefined);
  const filter = buildCssImageFilter({
    brightness: 118,
    contrast: 112,
    saturation: 85,
    blur: 2,
  });
  assert.equal(filter, 'brightness(118%) contrast(112%) saturate(85%) blur(2px)');

  assert.equal(stepPhotoZoom(1, 0.1), 1.1);
  assert.equal(stepPhotoZoom(1.95, 0.2), 2);
  assert.equal(stepPhotoZoom(1.05, -0.2), 1);

  assert.deepEqual(nudgePhotoPan(10, -10, 8, -5), { photoPanX: 18, photoPanY: -15 });
  assert.deepEqual(nudgePhotoPan(45, -45, 20, -20), { photoPanX: 50, photoPanY: -50 });
});

test('sanitizeSlideDesign clamps overlayEffects and imageAdjustments and emits zero undefined properties', () => {
  const base = buildDefaultSlideDesign(
    { headline: 'Test', bodyCopy: 'Sub', role: 'Cover', slideNumber: 1 },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    5,
    '4:5'
  );
  const sanitized = sanitizeSlideDesign(
    {
      ...base,
      overlayEffects: {
        direction: 'top',
        stretchX: 999,
        stretchY: 10,
        curveDepth: 150,
        displacementPreset: 'liquid',
        displacementIntensity: -20,
      },
      imageAdjustments: {
        brightness: 250,
        contrast: 10,
        saturation: 300,
        blur: 40,
      },
    },
    { headline: 'Test', bodyCopy: 'Sub', role: 'Cover', slideNumber: 1 },
    0,
    5
  );

  assert.deepEqual(sanitized.overlayEffects, {
    direction: 'top',
    stretchX: 200,
    stretchY: 25,
    curveDepth: 100,
    displacementPreset: 'liquid',
    displacementIntensity: 0,
  });
  assert.deepEqual(sanitized.imageAdjustments, {
    brightness: 150,
    contrast: 50,
    saturation: 180,
    blur: 12,
  });
  assertNoUndefinedDeep(sanitized);

  const sanitizedWithoutExtras = sanitizeSlideDesign(
    base,
    { headline: 'Test', bodyCopy: 'Sub', role: 'Cover', slideNumber: 1 },
    0,
    5
  );
  assertNoUndefinedDeep(sanitizedWithoutExtras);
});

test('snapPhotoPanWithGuides snaps pan coordinates to Center, Thirds, and Safe edges with guide positions', () => {
  const centered = snapPhotoPanWithGuides(2.4, -1.8, true);
  assert.equal(centered.photoPanX, 0);
  assert.equal(centered.photoPanY, 0);
  assert.equal(centered.snappedX, 50);
  assert.equal(centered.snappedY, 50);
  assert.equal(centered.labelX, 'Center');
  assert.equal(centered.labelY, 'Center');

  const thirds = snapPhotoPanWithGuides(15.2, -18.5, true);
  assert.equal(thirds.photoPanX, 17);
  assert.equal(thirds.photoPanY, -17);
  assert.equal(thirds.snappedX, 33.3);
  assert.equal(thirds.snappedY, 66.7);
  assert.equal(thirds.labelX, '1/3');
  assert.equal(thirds.labelY, '2/3');

  const altDisabled = snapPhotoPanWithGuides(2.4, -1.8, false);
  assert.equal(altDisabled.photoPanX, 2);
  assert.equal(altDisabled.photoPanY, -2);
  assert.equal(altDisabled.snappedX, null);
  assert.equal(altDisabled.snappedY, null);
});

test('batchApplyOverlayEffectsToSlides applies current effects to all slides while keeping each slide photo and text', () => {
  const slides = [
    {
      id: 'slide-1',
      slideNumber: 1,
      role: 'Cover',
      headline: 'Slide 1',
      bodyCopy: 'Body 1',
      visualDirection: 'Wide shot',
      layoutCue: 'Bottom arch',
      design: {
        ...buildDefaultSlideDesign(
          { headline: 'Slide 1', bodyCopy: 'Body 1', role: 'Cover', slideNumber: 1 },
          BUILT_IN_CAROUSEL_STYLE_REFS[0],
          0,
          2,
          '4:5'
        ),
        photoId: 'p1',
        appliedPresetId: 'disp-wavy',
        overlayEffects: {
          direction: 'top' as const,
          stretchX: 130,
          stretchY: 115,
          curveDepth: 72,
          displacementPreset: 'wavy' as const,
          displacementIntensity: 84,
        },
      },
    },
    {
      id: 'slide-2',
      slideNumber: 2,
      role: 'Step',
      headline: 'Slide 2',
      bodyCopy: 'Body 2',
      visualDirection: 'Detail shot',
      layoutCue: 'Top fade',
      design: {
        ...buildDefaultSlideDesign(
          { headline: 'Slide 2', bodyCopy: 'Body 2', role: 'Step', slideNumber: 2 },
          BUILT_IN_CAROUSEL_STYLE_REFS[0],
          1,
          2,
          '4:5'
        ),
        photoId: 'p2',
      },
    },
  ];

  const batchResult = batchApplyOverlayEffectsToSlides(slides, slides[0].design!, '4:5');
  assert.equal(batchResult.length, 2);
  assert.equal(batchResult[1].design?.photoId, 'p2');
  assert.equal(batchResult[1].design?.overlayEffects?.displacementPreset, 'wavy');
  assert.equal(batchResult[1].design?.overlayEffects?.stretchX, 130);
  assert.equal(batchResult[1].design?.overlayEffects?.displacementIntensity, 84);
  assert.equal(batchResult[1].design?.appliedPresetId, 'disp-wavy');
  assertNoUndefinedDeep(batchResult);
});
