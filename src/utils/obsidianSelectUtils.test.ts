import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeObsidianSelectPosition,
  getNextEnabledOptionIndex,
  partitionObsidianSelectOptions,
  type ObsidianSelectOption,
} from './obsidianSelectUtils';

test('partitionObsidianSelectOptions preserves flat options and partitions grouped options in insertion order', () => {
  const flat: ObsidianSelectOption[] = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
  ];
  const flatGroups = partitionObsidianSelectOptions(flat);
  assert.equal(flatGroups.length, 1);
  assert.equal(flatGroups[0].groupLabel, null);
  assert.deepEqual(
    flatGroups[0].items.map((i) => ({ value: i.option.value, flatIndex: i.flatIndex })),
    [
      { value: 'a', flatIndex: 0 },
      { value: 'b', flatIndex: 1 },
    ]
  );

  const mixed: ObsidianSelectOption[] = [
    { value: 'fav1', label: 'Fav Serif', group: '★ Favorite Fonts' },
    { value: 'sans1', label: 'Inter', group: 'Modern Sans' },
    { value: 'fav2', label: 'Fav Sans', group: '★ Favorite Fonts' },
    { value: 'add', label: '+ Create New...' },
  ];
  const mixedGroups = partitionObsidianSelectOptions(mixed);
  assert.equal(mixedGroups.length, 3);
  assert.equal(mixedGroups[0].groupLabel, '★ Favorite Fonts');
  assert.deepEqual(
    mixedGroups[0].items.map((i) => i.flatIndex),
    [0, 2]
  );
  assert.equal(mixedGroups[1].groupLabel, 'Modern Sans');
  assert.deepEqual(
    mixedGroups[1].items.map((i) => i.flatIndex),
    [1]
  );
  assert.equal(mixedGroups[2].groupLabel, null);
  assert.deepEqual(
    mixedGroups[2].items.map((i) => i.flatIndex),
    [3]
  );
});

test('getNextEnabledOptionIndex skips disabled items and wraps cleanly in both directions', () => {
  const options: ObsidianSelectOption[] = [
    { value: '1', label: 'One' },
    { value: '2', label: 'Two', disabled: true },
    { value: '3', label: 'Three' },
    { value: '4', label: 'Four', disabled: true },
  ];

  assert.equal(getNextEnabledOptionIndex(options, 0, 1), 2);
  assert.equal(getNextEnabledOptionIndex(options, 2, 1), 0);
  assert.equal(getNextEnabledOptionIndex(options, 0, -1), 2);
  assert.equal(getNextEnabledOptionIndex(options, 2, -1), 0);

  const allDisabled: ObsidianSelectOption[] = [
    { value: '1', label: 'One', disabled: true },
  ];
  assert.equal(getNextEnabledOptionIndex(allDisabled, 0, 1), -1);
  assert.equal(getNextEnabledOptionIndex([], -1, 1), -1);
});

test('computeObsidianSelectPosition places popover below when space allows and flips upward near bottom edge', () => {
  const below = computeObsidianSelectPosition(
    { left: 100, top: 120, bottom: 156, width: 160 },
    1280,
    800
  );
  assert.equal(below.placement, 'bottom');
  assert.equal(below.top, 162);
  assert.equal(below.minWidth, 160);
  assert.equal(below.maxWidth, 320);

  const flipped = computeObsidianSelectPosition(
    { left: 100, top: 680, bottom: 716, width: 140 },
    1280,
    800
  );
  assert.equal(flipped.placement, 'top');
  assert.equal(flipped.bottom, 800 - 680 + 6);
  assert.equal(flipped.minWidth, 140);
  assert.equal(flipped.maxWidth, 320);
});

test('computeObsidianSelectPosition clamps horizontal position within narrow viewports and never exceeds maxWidth 320 unless trigger is wider', () => {
  const rightEdge = computeObsidianSelectPosition(
    { left: 1180, top: 100, bottom: 136, width: 140 },
    1280,
    800
  );
  assert.equal(rightEdge.left, 1128);
  assert.equal(rightEdge.maxWidth, 140);

  const wideTrigger = computeObsidianSelectPosition(
    { left: 40, top: 100, bottom: 136, width: 420 },
    1280,
    800
  );
  assert.equal(wideTrigger.minWidth, 420);
  assert.equal(wideTrigger.maxWidth, 420);
});
