import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  buildDefaultSlideDesign,
  detectSlideLayoutIssues,
} from './carouselPhotoUtils';
import {
  CAROUSEL_SLIDE_LAYOUTS,
  CAROUSEL_SLIDE_LAYOUT_CATEGORIES,
  applySlideLayoutToDesign,
} from './carouselSlideLayouts';

test('CAROUSEL_SLIDE_LAYOUTS includes Hero Quote, Step-by-Step List, and Comparison Table with valid categories', () => {
  const names = CAROUSEL_SLIDE_LAYOUTS.map((l) => l.name);
  assert.ok(names.includes('Hero Quote'), 'Expected Hero Quote layout');
  assert.ok(names.includes('Step-by-Step List'), 'Expected Step-by-Step List layout');
  assert.ok(names.includes('Comparison Table'), 'Expected Comparison Table layout');

  const validCats = new Set(CAROUSEL_SLIDE_LAYOUT_CATEGORIES.map((c) => c.id));
  for (const layout of CAROUSEL_SLIDE_LAYOUTS) {
    assert.ok(validCats.has(layout.category), `Invalid category ${layout.category} on ${layout.id}`);
    assert.ok(layout.tagline.length > 10);
  }
});

test('applySlideLayoutToDesign preserves uploaded photo, framing, and badges while applying layout structure', () => {
  const base = buildDefaultSlideDesign(
    {
      headline: 'Light shapes mood before color grading',
      bodyCopy: 'Turn off overhead lights. Use one directional soft source. Add a warm practical.',
      role: 'Slide 2',
      slideNumber: 2,
    },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    1,
    7,
    '4:5'
  );
  const withPhoto = {
    ...base,
    photoId: 'photo-gym-01',
    photoName: 'gym-darkroom.jpg',
    photoPanX: 12,
    photoPanY: -8,
    photoZoom: 1.25,
  };

  const heroQuote = CAROUSEL_SLIDE_LAYOUTS.find((l) => l.id === 'layout-hero-quote')!;
  const applied = applySlideLayoutToDesign(withPhoto, heroQuote, {
    preserveCopy: true,
    aspectRatio: '4:5',
    slideIndex: 1,
    totalSlides: 7,
  });

  assert.equal(applied.photoId, 'photo-gym-01');
  assert.equal(applied.photoName, 'gym-darkroom.jpg');
  assert.equal(applied.photoPanX, 12);
  assert.equal(applied.photoPanY, -8);
  assert.equal(applied.photoZoom, 1.25);
  assert.equal(applied.appliedPresetId, 'layout-hero-quote');
  const headline = applied.textLayers.find((l) => l.role === 'headline');
  assert.ok(headline, 'Hero Quote should include a headline layer');
  assert.ok(headline.text.includes('Light shapes mood before color grading'));
  assert.equal(headline.italic, true);
});

test('every pre-designed layout produces zero overlapping layers and stays within safe margins across 4:5 and 16:9', () => {
  const base = buildDefaultSlideDesign(
    {
      headline: 'Short Punchy Headline',
      bodyCopy: 'First concrete point. Second concrete point. Third concrete point.',
      role: 'Slide 1',
      slideNumber: 1,
    },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    0,
    5,
    '4:5'
  );

  for (const aspectRatio of ['4:5', '3:4', '16:9'] as const) {
    for (const layout of CAROUSEL_SLIDE_LAYOUTS) {
      const applied = applySlideLayoutToDesign(base, layout, {
        preserveCopy: false,
        aspectRatio,
        slideIndex: 0,
        totalSlides: 5,
      });
      assert.ok(applied.textLayers.length >= 2, `${layout.id} should create at least 2 layers`);
      assert.ok(
        applied.textLayers.every((l) => l.role !== 'kicker'),
        `${layout.id} must not emit a kicker layer`
      );
      const issues = detectSlideLayoutIssues(applied, aspectRatio);
      assert.equal(
        issues.length,
        0,
        `Layout ${layout.id} (${aspectRatio}) had layout issues: ${issues.map((i) => i.message).join('; ')}`
      );
    }
  }
});

test('Comparison Table layout builds two non-overlapping side-by-side columns', () => {
  const base = buildDefaultSlideDesign(
    {
      headline: 'Before vs After Lighting',
      bodyCopy: 'Comparing setups',
      role: 'Slide 3',
      slideNumber: 3,
    },
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    2,
    7,
    '4:5'
  );
  const compLayout = CAROUSEL_SLIDE_LAYOUTS.find((l) => l.id === 'layout-comparison-table')!;
  const applied = applySlideLayoutToDesign(base, compLayout, {
    preserveCopy: true,
    aspectRatio: '4:5',
    slideIndex: 2,
    totalSlides: 7,
  });

  const leftLayers = applied.textLayers.filter((l) => l.x < 40);
  const rightLayers = applied.textLayers.filter((l) => l.x > 60);
  assert.equal(leftLayers.length, 2, 'Expected left column header + body');
  assert.equal(rightLayers.length, 2, 'Expected right column header + body');
});
