import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_CAROUSEL_FAVORITES,
  MAX_CAROUSEL_FAVORITES_PER_KIND,
  isCarouselFavorite,
  mergeCarouselFavorites,
  sanitizeCarouselFavorites,
  sortWithFavoritesFirst,
  toggleCarouselFavorite,
} from './carouselFavoritesUtils';

test('toggleCarouselFavorite adds and removes fonts, color combos, and style presets cleanly', () => {
  let state = EMPTY_CAROUSEL_FAVORITES;

  state = toggleCarouselFavorite(state, 'fonts', 'Fraunces');
  state = toggleCarouselFavorite(state, 'fonts', 'Anton');
  assert.deepEqual(state.fonts, ['Anton', 'Fraunces']);
  assert.equal(isCarouselFavorite(state, 'fonts', 'Fraunces'), true);
  assert.equal(isCarouselFavorite(state, 'fonts', 'Montserrat'), false);

  // Removing Fraunces leaves Anton intact
  state = toggleCarouselFavorite(state, 'fonts', 'Fraunces');
  assert.deepEqual(state.fonts, ['Anton']);

  // Color combos and style presets stay independent
  state = toggleCarouselFavorite(state, 'colorCombos', 'pure-chalk');
  state = toggleCarouselFavorite(state, 'stylePresets', 'white-mid-displacement');
  state = toggleCarouselFavorite(state, 'stylePresets', 'playfair-lato');
  assert.deepEqual(state.colorCombos, ['pure-chalk']);
  assert.deepEqual(state.stylePresets, ['playfair-lato', 'white-mid-displacement']);
});

test('sanitizeCarouselFavorites deduplicates, trims, and enforces strict Firestore-safe caps', () => {
  const overfilled = Array.from({ length: 55 }, (_, idx) => `item-${idx}`);
  const clean = sanitizeCarouselFavorites({
    fonts: ['  Anton  ', 'Anton', '', 42, 'Fraunces'],
    colorCombos: overfilled,
    stylePresets: ['a'.repeat(120)],
  });

  assert.deepEqual(clean.fonts, ['Anton', 'Fraunces']);
  assert.equal(clean.colorCombos.length, MAX_CAROUSEL_FAVORITES_PER_KIND);
  assert.equal(clean.stylePresets[0].length, 80);
});

test('mergeCarouselFavorites preserves both cloud and local favorites without duplicates', () => {
  const local = sanitizeCarouselFavorites({
    fonts: ['Anton', 'Syne'],
    colorCombos: ['pure-chalk'],
    stylePresets: ['white-mid-displacement'],
  });
  const cloud = sanitizeCarouselFavorites({
    fonts: ['Fraunces', 'Anton'],
    colorCombos: ['sunburst-charcoal'],
    stylePresets: ['playfair-lato', 'white-mid-displacement'],
  });

  const merged = mergeCarouselFavorites(local, cloud);
  assert.deepEqual(merged.fonts, ['Fraunces', 'Anton', 'Syne']);
  assert.deepEqual(merged.colorCombos, ['sunburst-charcoal', 'pure-chalk']);
  assert.deepEqual(merged.stylePresets, ['playfair-lato', 'white-mid-displacement']);
});

test('sortWithFavoritesFirst bubbles favorited items to top while preserving relative order', () => {
  const items = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
    { id: 'd', label: 'D' },
  ];
  const sorted = sortWithFavoritesFirst(items, (x) => x.id, ['c', 'a']);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['a', 'c', 'b', 'd']
  );
});
