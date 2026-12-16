import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areVideoRadarFiltersEqual,
  countActiveVideoRadarFilters,
  createDefaultVideoRadarFilterSnapshot,
  DEFAULT_VIDEO_RADAR_MIN_VIEWS,
  hasNonDefaultVideoRadarFilters,
  RADAR_SCOPE_OPTIONS,
} from './videoRadarFilterDraftUtils';

test('videoRadarFilterDraftUtils', async (t) => {
  await t.test('creates clean defaults matching profile niche and baseline filters (minViews=All)', () => {
    const base = createDefaultVideoRadarFilterSnapshot('Filmmaking');
    assert.equal(base.radarScope, 'my_niche');
    assert.equal(base.selectedFormat, 'all');
    assert.equal(base.activeNicheLabel, 'Filmmaking');
    assert.equal(base.minViews, DEFAULT_VIDEO_RADAR_MIN_VIEWS);
    assert.equal(base.minViews, '');
    assert.equal(base.sortBy, 'fresh_mix');
    assert.equal(RADAR_SCOPE_OPTIONS.length, 2);
    assert.equal(countActiveVideoRadarFilters(base, 'Filmmaking', { includeFormat: true }), 0);
    assert.equal(hasNonDefaultVideoRadarFilters(base, 'Filmmaking'), false);
  });

  await t.test('selecting 25K+ activates draft changes and increments floating Filters badge to 1', () => {
    const base = createDefaultVideoRadarFilterSnapshot('Filmmaking');
    const with25k = {
      ...base,
      minViews: '25000',
    };
    assert.equal(areVideoRadarFiltersEqual(base, with25k), false);
    assert.equal(countActiveVideoRadarFilters(with25k, 'Filmmaking', { includeFormat: true }), 1);
    assert.equal(hasNonDefaultVideoRadarFilters(with25k, 'Filmmaking'), true);
  });

  await t.test('detects draft equality ignoring whitespace and channel order', () => {
    const a = {
      ...createDefaultVideoRadarFilterSnapshot('Creator Economy'),
      keywordInput: '  hooks  ',
      selectedChannels: ['Kallaway', 'aliabdaal'],
    };
    const b = {
      ...createDefaultVideoRadarFilterSnapshot('creator economy'),
      keywordInput: 'hooks',
      selectedChannels: ['aliabdaal', 'kallaway'],
    };
    assert.equal(areVideoRadarFiltersEqual(a, b), true);

    const c = {
      ...b,
      selectedFormat: 'talking_head' as const,
    };
    assert.equal(areVideoRadarFiltersEqual(a, c), false);

    const d = {
      ...b,
      radarScope: 'adjacent_craft' as const,
    };
    assert.equal(areVideoRadarFiltersEqual(a, d), false);
  });

  await t.test('counts active filters accurately with and without format filter', () => {
    const draft = {
      ...createDefaultVideoRadarFilterSnapshot('Fitness'),
      radarScope: 'adjacent_craft' as const,
      selectedFormat: 'talking_head' as const,
      minViews: '100000',
    };
    assert.equal(countActiveVideoRadarFilters(draft, 'Fitness', { includeFormat: false }), 2);
    assert.equal(countActiveVideoRadarFilters(draft, 'Fitness', { includeFormat: true }), 3);
    assert.equal(hasNonDefaultVideoRadarFilters(draft, 'Fitness'), true);
  });
});
