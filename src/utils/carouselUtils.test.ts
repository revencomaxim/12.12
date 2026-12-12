import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAROUSEL_FRAMEWORKS,
  CAROUSEL_SLIDE_PRESETS,
  CAROUSEL_TOPICS,
  FREE_LOCAL_CAROUSEL_SPARKS,
  MAX_CAROUSEL_SLIDES,
  MIN_CAROUSEL_SLIDES,
  TOPIC_CAROUSEL_SPARKS,
  carouselDeckToPlainText,
  clampCarouselSlideCount,
  createBlankCarouselDeck,
  pickFreeCarouselSparks,
  sanitizeCarouselSlides,
} from './carouselUtils';

test('CAROUSEL_FRAMEWORKS ships 4 life + teaching structures with valid slide maps', () => {
  assert.equal(CAROUSEL_FRAMEWORKS.length, 4);
  for (const fw of CAROUSEL_FRAMEWORKS) {
    assert.ok(fw.label.length > 4);
    assert.ok(fw.slideMap.length >= 5);
  }
});

test('CAROUSEL_TOPICS organizes ideas across Lifestyle, Teaching, Showing, Month Recap, and Journey', () => {
  assert.equal(CAROUSEL_TOPICS.length, 5);
  for (const topic of CAROUSEL_TOPICS) {
    const sparks = TOPIC_CAROUSEL_SPARKS[topic.id];
    assert.ok(sparks.length >= 5, `Topic ${topic.id} should have at least 5 free sparks`);
    const picked = pickFreeCarouselSparks(0, 4, topic.id);
    assert.equal(picked.length, 4);
    assert.equal(picked[0], sparks[0]);
  }
});

test('pickFreeCarouselSparks wraps cleanly around the free local carousel bank', () => {
  const first = pickFreeCarouselSparks(0, 4);
  const wrapped = pickFreeCarouselSparks(FREE_LOCAL_CAROUSEL_SPARKS.length - 1, 4);
  assert.equal(first.length, 4);
  assert.equal(wrapped.length, 4);
  assert.equal(wrapped[0], FREE_LOCAL_CAROUSEL_SPARKS[FREE_LOCAL_CAROUSEL_SPARKS.length - 1]);
  assert.equal(wrapped[1], FREE_LOCAL_CAROUSEL_SPARKS[0]);
});

test('clampCarouselSlideCount and presets enforce full 1-15 slide range', () => {
  assert.equal(MIN_CAROUSEL_SLIDES, 1);
  assert.equal(MAX_CAROUSEL_SLIDES, 15);
  assert.equal(CAROUSEL_SLIDE_PRESETS[0], 1);
  assert.equal(CAROUSEL_SLIDE_PRESETS[CAROUSEL_SLIDE_PRESETS.length - 1], 15);
  assert.equal(clampCarouselSlideCount(0), 1);
  assert.equal(clampCarouselSlideCount(1), 1);
  assert.equal(clampCarouselSlideCount(11), 11);
  assert.equal(clampCarouselSlideCount(15), 15);
  assert.equal(clampCarouselSlideCount(22), 15);
  assert.equal(clampCarouselSlideCount(Number.NaN, 7), 7);
});

test('createBlankCarouselDeck supports 1 to 15 slides with adaptive roles', () => {
  const single = createBlankCarouselDeck(1, 'Moody Lighting & BTS Breakdown');
  assert.equal(single.slides.length, 1);
  assert.equal(single.slides[0].slideNumber, 1);
  assert.equal(single.slides[0].role, 'Single Hero Slide');

  const deck6 = createBlankCarouselDeck(6, 'Moody Lighting & BTS Breakdown');
  assert.equal(deck6.slides.length, 6);
  assert.equal(deck6.slides[0].slideNumber, 1);
  assert.equal(deck6.slides[0].role, 'Cover Hook');
  assert.equal(deck6.slides[5].slideNumber, 6);
  assert.equal(deck6.slides[5].role, 'Save & Follow CTA');

  const deck15 = createBlankCarouselDeck(15, 'Deep Breakdown');
  assert.equal(deck15.slides.length, 15);
  assert.equal(deck15.slides[0].role, 'Cover Hook');
  assert.equal(deck15.slides[13].slideNumber, 14);
  assert.equal(deck15.slides[14].slideNumber, 15);
  assert.equal(deck15.slides[14].role, 'Save & Follow CTA');
});

test('sanitizeCarouselSlides normalizes numbers up to 15 slides and falls back safely', () => {
  const clean = sanitizeCarouselSlides([
    { role: 'Hook', headline: 'Stop Flat Lighting', bodyCopy: 'Use negative fill.', visualDirection: 'BTS' },
    { role: 'CTA', headline: 'Save This', bodyCopy: 'Follow for more.', visualDirection: 'Hero frame' },
  ]);
  assert.equal(clean.length, 2);
  assert.equal(clean[0].slideNumber, 1);
  assert.equal(clean[1].slideNumber, 2);
  assert.ok(clean[0].layoutCue.length > 0);

  const raw18 = Array.from({ length: 18 }, (_, i) => ({
    role: `Slide ${i + 1}`,
    headline: `Head ${i + 1}`,
    bodyCopy: 'Tight line',
    visualDirection: 'Frame',
  }));
  const capped = sanitizeCarouselSlides(raw18, 15);
  assert.equal(capped.length, 15);
  assert.equal(capped[14].slideNumber, 15);

  const fallback = sanitizeCarouselSlides([], 1);
  assert.equal(fallback.length, 1);
});

test('carouselDeckToPlainText renders all slides and Instagram caption cleanly', () => {
  const deck = createBlankCarouselDeck(4);
  deck.title = 'Gym Lighting Breakdown';
  deck.caption = 'Save this for your next shoot.';
  const text = carouselDeckToPlainText(deck);
  assert.ok(text.includes('CAROUSEL DECK: Gym Lighting Breakdown'));
  assert.ok(text.includes('SLIDE 01 — COVER HOOK'));
  assert.ok(text.includes('SLIDE 04 — SAVE & FOLLOW CTA'));
  assert.ok(text.includes('Save this for your next shoot.'));
});
