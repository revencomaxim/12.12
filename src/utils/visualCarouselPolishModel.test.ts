import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VISUAL_COMPOSITION_PRESETS,
  analyzeCarouselDeckReadiness,
  applyVisualCompositionPreset,
  reorderVisualSlides,
  resolveActiveSlideIndexAfterMove,
  summarizeVisualSlideState,
} from './visualCarouselPolishModel';
import type { CarouselDeck } from './carouselUtils';
import type { VisualSlide } from '../components/visual-studio/types';
import { DEFAULT_GRADE } from '../components/visual-studio/tastePacks';

function makeDeck(overrides?: Partial<CarouselDeck>): CarouselDeck {
  return {
    id: 'deck-1',
    title: 'Lighting System',
    subtitle: 'Studio lighting checklist',
    formatLabel: 'Life to Lesson',
    caption: '',
    slides: [
      {
        id: 's1',
        slideNumber: 1,
        role: 'Cover Hook',
        headline: 'Why your studio looks flat',
        bodyCopy: 'Three subtle shifts fix it.',
        visualDirection: 'Wide moody desk shot',
        layoutCue: 'Top left headline',
      },
      {
        id: 's2',
        slideNumber: 2,
        role: 'Body',
        headline: '',
        bodyCopy: '',
        visualDirection: '',
        layoutCue: 'Center card',
      },
      {
        id: 's3',
        slideNumber: 3,
        role: 'CTA',
        headline: 'Save this lighting checklist',
        bodyCopy: 'Comment LIGHT for the diagram.',
        visualDirection: 'Overhead desk diagram',
        layoutCue: 'Centered CTA',
      },
    ],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

function makeVisualSlide(id = 'slide-1'): VisualSlide {
  return {
    id,
    title: 'Slide 1',
    tastePackId: 'night-cinema',
    layoutMode: 'single',
    backgroundColor: '#0B0E11',
    grade: { ...DEFAULT_GRADE, readabilityScrim: 30 },
    photos: [
      {
        slotIndex: 0,
        src: 'blob:user-photo-1',
        label: 'studio.jpg',
        offsetX: 0,
        offsetY: 0,
        zoom: 1,
      },
      { slotIndex: 1, src: null, offsetX: 0, offsetY: 0, zoom: 1 },
      { slotIndex: 2, src: null, offsetX: 0, offsetY: 0, zoom: 1 },
    ],
    graphics: [],
    texts: [
      {
        id: 't-tag',
        role: 'tag',
        text: 'FRAME 01',
        visible: true,
        x: 0.5,
        y: 0.1,
        maxWidthRatio: 0.7,
        fontId: 'jetbrains-mono',
        fontSize: 24,
        fontWeight: 600,
        align: 'center',
        letterSpacing: 2,
        lineHeight: 1.2,
        color: '#E89D3C',
        shadow: false,
        outline: false,
        pillBackground: false,
        pillColor: '#000',
        opacity: 1,
      },
      {
        id: 't-head',
        role: 'headline',
        text: 'One key light changes everything',
        visible: true,
        x: 0.5,
        y: 0.5,
        maxWidthRatio: 0.85,
        fontId: 'oswald',
        fontSize: 70,
        fontWeight: 700,
        align: 'center',
        letterSpacing: 1,
        lineHeight: 1.05,
        color: '#F8FAFC',
        shadow: true,
        outline: false,
        pillBackground: false,
        pillColor: '#000',
        opacity: 1,
      },
      {
        id: 't-sub',
        role: 'subhead',
        text: 'Keep negative fill on the shadow side.',
        visible: true,
        x: 0.5,
        y: 0.65,
        maxWidthRatio: 0.8,
        fontId: 'inter',
        fontSize: 32,
        fontWeight: 400,
        align: 'center',
        letterSpacing: 0,
        lineHeight: 1.35,
        color: '#CBD5E1',
        shadow: false,
        outline: false,
        pillBackground: false,
        pillColor: '#000',
        opacity: 1,
      },
    ],
  };
}

test('analyzeCarouselDeckReadiness reports filled counts, missing slide index, and caption status', () => {
  const report = analyzeCarouselDeckReadiness(makeDeck());

  assert.equal(report.totalSlides, 3);
  assert.equal(report.filledSlides, 2);
  assert.equal(report.hasCoverHook, true);
  assert.equal(report.hasClosingCta, true);
  assert.equal(report.hasCaption, false);
  assert.equal(report.firstEmptySlideIndex, 1);
  assert.match(report.nextActionLabel, /Slide 2/);
});

test('applyVisualCompositionPreset updates layout, alignment, and scrim while preserving uploaded photo and user copy', () => {
  assert.equal(VISUAL_COMPOSITION_PRESETS.length, 4);
  const original = makeVisualSlide();
  const updated = applyVisualCompositionPreset(original, 'split-proof');

  assert.equal(updated.layoutMode, 'split');
  assert.equal(updated.tastePackId, 'clean-tech');
  assert.equal(updated.grade.readabilityScrim, 42);
  assert.equal(updated.photos[0].src, 'blob:user-photo-1');
  assert.equal(
    updated.texts.find((t) => t.role === 'headline')?.text,
    'One key light changes everything'
  );
  assert.equal(
    updated.texts.find((t) => t.role === 'subhead')?.text,
    'Keep negative fill on the shadow side.'
  );
});

test('summarizeVisualSlideState outputs clean resolution, photo slot status, and scrim legibility readout', () => {
  const slide = applyVisualCompositionPreset(makeVisualSlide(), 'split-proof');
  const summary = summarizeVisualSlideState(slide, '4:5');

  assert.equal(summary.resolutionLabel, '1080×1350');
  assert.equal(summary.slotFilledCount, 1);
  assert.equal(summary.slotRequiredCount, 2);
  assert.equal(summary.photoStatusLabel, '1/2 photos loaded');
  assert.match(summary.scrimStatusLabel, /42%/);
  assert.equal(summary.headlinePreview, 'One key light changes everything');
});

test('reorderVisualSlides and resolveActiveSlideIndexAfterMove maintain slide integrity', () => {
  const slides = [makeVisualSlide('a'), makeVisualSlide('b'), makeVisualSlide('c')];
  const moved = reorderVisualSlides(slides, 0, 2);

  assert.deepEqual(
    moved.map((s) => s.id),
    ['b', 'c', 'a']
  );
  assert.equal(resolveActiveSlideIndexAfterMove(0, 0, 2), 2);
  assert.equal(resolveActiveSlideIndexAfterMove(1, 0, 2), 0);
  assert.equal(resolveActiveSlideIndexAfterMove(2, 2, 0), 0);
});
