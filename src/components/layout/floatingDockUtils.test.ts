import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SUB_TABS } from './workspaceNavigation';
import {
  DEFAULT_FLOATING_DOCK_ORDER,
  DEFAULT_PRIMARY_DOCK_ORDER,
  DEFAULT_SECONDARY_DOCK_ORDER,
  FLOATING_DOCK_STORAGE_KEY,
  PRIMARY_DOCK_STORAGE_KEY,
  SECONDARY_DOCK_STORAGE_KEY,
  loadFloatingDockOrder,
  loadPrimaryDockOrder,
  loadSecondaryDockOrder,
  reorderDockIds,
  reorderPrimaryDockIds,
  reorderSecondaryDockIds,
  resolveActiveDockId,
  sanitizeDockOrder,
  sanitizePrimaryDockOrder,
  sanitizeSecondaryDockOrder,
  saveFloatingDockOrder,
  savePrimaryDockOrder,
  saveSecondaryDockOrder,
} from './floatingDockUtils';

test('sanitizeDockOrder strips invalid/duplicate entries and inserts content-studio directly after studio', () => {
  assert.deepEqual(sanitizeDockOrder(null), [...DEFAULT_FLOATING_DOCK_ORDER]);
  assert.deepEqual(sanitizeDockOrder(['notes', 'invalid-id', 'notes', 'dna']), [
    'notes',
    'dna',
    'discover',
    'vault',
    'studio',
    'content-studio',
    'pipeline',
    'pulse',
    'calendar',
  ]);
});

test('primary and secondary sanitizers keep pills strictly disjoint with clean defaults', () => {
  assert.deepEqual(sanitizePrimaryDockOrder(null), [
    'discover',
    'vault',
    'studio',
    'content-studio',
    'pipeline',
    'pulse',
    'dna',
  ]);
  assert.deepEqual(sanitizeSecondaryDockOrder(null), ['notes', 'calendar']);

  // Mixing secondary IDs into primary sanitizer strips them cleanly
  assert.deepEqual(sanitizePrimaryDockOrder(['notes', 'dna', 'calendar', 'vault', 'dna']), [
    'dna',
    'vault',
    'discover',
    'studio',
    'content-studio',
    'pipeline',
    'pulse',
  ]);

  // Mixing primary IDs into secondary sanitizer strips them cleanly
  assert.deepEqual(sanitizeSecondaryDockOrder(['discover', 'calendar', 'studio', 'notes']), [
    'calendar',
    'notes',
  ]);
});

test('reorderDockIds moves source item before or after target without duplicates', () => {
  const before = reorderDockIds(DEFAULT_FLOATING_DOCK_ORDER, 'notes', 'discover', 'before');
  assert.equal(before[0], 'notes');
  assert.equal(before[1], 'discover');
  assert.equal(before.length, DEFAULT_FLOATING_DOCK_ORDER.length);

  const after = reorderDockIds(DEFAULT_FLOATING_DOCK_ORDER, 'discover', 'studio', 'after');
  assert.deepEqual(after.slice(0, 3), ['vault', 'studio', 'discover']);
  assert.equal(after.length, DEFAULT_FLOATING_DOCK_ORDER.length);

  const unchanged = reorderDockIds(DEFAULT_FLOATING_DOCK_ORDER, 'vault', 'vault', 'before');
  assert.deepEqual(unchanged, [...DEFAULT_FLOATING_DOCK_ORDER]);
});

test('primary and secondary group reorders work independently', () => {
  const primary = reorderPrimaryDockIds(DEFAULT_PRIMARY_DOCK_ORDER, 'dna', 'discover', 'before');
  assert.deepEqual(primary, [
    'dna',
    'discover',
    'vault',
    'studio',
    'content-studio',
    'pipeline',
    'pulse',
  ]);

  const secondary = reorderSecondaryDockIds(
    DEFAULT_SECONDARY_DOCK_ORDER,
    'calendar',
    'notes',
    'before'
  );
  assert.deepEqual(secondary, ['calendar', 'notes']);
});

test('loadFloatingDockOrder and saveFloatingDockOrder persist sanitized order safely', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  const reordered = reorderDockIds(DEFAULT_FLOATING_DOCK_ORDER, 'dna', 'discover', 'before');
  saveFloatingDockOrder(reordered, mockStorage);
  assert.ok(store.has(FLOATING_DOCK_STORAGE_KEY));
  assert.deepEqual(loadFloatingDockOrder(mockStorage), reordered);

  // Corrupted JSON falls back cleanly
  store.set(FLOATING_DOCK_STORAGE_KEY, '{broken json');
  assert.deepEqual(loadFloatingDockOrder(mockStorage), [...DEFAULT_FLOATING_DOCK_ORDER]);
});

test('dual pill persistence migrates cleanly from legacy key and inserts content-studio right after studio', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  // Seed only legacy single-dock key (pre-content-studio)
  store.set(
    FLOATING_DOCK_STORAGE_KEY,
    JSON.stringify(['studio', 'calendar', 'discover', 'notes', 'dna', 'vault', 'pipeline', 'pulse'])
  );

  // Migrates relative ordering cleanly into both pills, placing content-studio directly after studio
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'studio',
    'content-studio',
    'discover',
    'dna',
    'vault',
    'pipeline',
    'pulse',
  ]);
  assert.deepEqual(loadSecondaryDockOrder(mockStorage), ['calendar', 'notes']);

  // Saved primary order missing content-studio also migrates it directly after studio
  store.set(
    PRIMARY_DOCK_STORAGE_KEY,
    JSON.stringify(['pulse', 'discover', 'vault', 'studio', 'pipeline', 'dna'])
  );
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'pulse',
    'discover',
    'vault',
    'studio',
    'content-studio',
    'pipeline',
    'dna',
  ]);

  // Saving new keys overrides legacy cleanly
  savePrimaryDockOrder(
    ['pulse', 'discover', 'vault', 'studio', 'content-studio', 'pipeline', 'dna'],
    mockStorage
  );
  saveSecondaryDockOrder(['notes', 'calendar'], mockStorage);
  assert.ok(store.has(PRIMARY_DOCK_STORAGE_KEY));
  assert.ok(store.has(SECONDARY_DOCK_STORAGE_KEY));
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'pulse',
    'discover',
    'vault',
    'studio',
    'content-studio',
    'pipeline',
    'dna',
  ]);
  assert.deepEqual(loadSecondaryDockOrder(mockStorage), ['notes', 'calendar']);
});

test('resolveActiveDockId enforces mutually exclusive active highlighting across all 9 items', () => {
  assert.equal(
    resolveActiveDockId({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'videoradar' },
      discoverTrackedMode: 'creators',
    }),
    'discover'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'tracked' },
      discoverTrackedMode: 'my-channel',
    }),
    'pulse'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'tracked' },
      discoverTrackedMode: 'creators',
    }),
    'discover'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'saved-reels' },
    }),
    'vault'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'quick-notes' },
    }),
    'notes'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'ai-agent' },
    }),
    'studio'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'content-studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'content-studio'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'pipeline',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
      pipelineMode: 'shoot-board',
    }),
    'pipeline'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'pipeline',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
      pipelineMode: 'timeline',
    }),
    'calendar'
  );

  assert.equal(
    resolveActiveDockId({
      activeSection: 'dna',
      activeSubTabs: { ...DEFAULT_SUB_TABS, dna: 'profile' },
    }),
    'dna'
  );
});
