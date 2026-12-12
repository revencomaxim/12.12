import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import {
  filterScriptLibrary,
  isScriptArchived,
  isScriptFavorite,
  partitionScriptsByArchive,
  pickNextVisibleScriptId,
  setScriptArchiveState,
  setScriptFavoriteState,
} from './scriptArchiveUtils';

function makeScript(
  id: string,
  overrides: Partial<ScriptBlueprint> = {}
): ScriptBlueprint {
  const now = '2026-11-27T10:00:00.000Z';
  return {
    id,
    dayNumber: 1,
    seriesTotal: 30,
    title: `Script ${id}`,
    subtitle: 'Subtitle',
    category: 'Camera',
    targetLength: '~40 seconds',
    goal: 'Teach lighting',
    studioSetup: { framingAndLighting: 'Key left', bRollNeeded: 'Gym clip' },
    timeline: [
      {
        id: `${id}-b1`,
        timeSegment: '0:00 - 0:04',
        section: 'Hook',
        visualCue: 'Talking head',
        onScreenText: 'FIX THIS',
        spokenScript: 'Stop doing this on camera.',
      },
    ],
    caption: 'Save this',
    productionStage: 'idea',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('partitionScriptsByArchive separates active scripts from archived scripts', () => {
  const s1 = makeScript('s1');
  const s2 = makeScript('s2', { archived: true, archivedAt: '2026-11-27T11:00:00.000Z' });
  const s3 = makeScript('s3', { archived: false });

  const { active, archived } = partitionScriptsByArchive([s1, s2, s3]);
  assert.deepEqual(
    active.map((s) => s.id),
    ['s1', 's3']
  );
  assert.deepEqual(
    archived.map((s) => s.id),
    ['s2']
  );
  assert.equal(isScriptArchived(s2), true);
  assert.equal(isScriptArchived(s1), false);
});

test('filterScriptLibrary filters by view, production stage, and search query', () => {
  const list = [
    makeScript('a1', { title: '60fps Mistake', goal: 'Teach frame rate', productionStage: 'idea' }),
    makeScript('a2', { title: 'Key Light Hack', productionStage: 'shot' }),
    makeScript('z1', { title: 'Posted Reel 24fps', productionStage: 'posted', archived: true }),
    makeScript('z2', { title: 'Saved LUT Idea', productionStage: 'idea', archived: true }),
  ];

  assert.deepEqual(
    filterScriptLibrary(list, { view: 'active' }).map((s) => s.id),
    ['a1', 'a2']
  );
  assert.deepEqual(
    filterScriptLibrary(list, { view: 'archive' }).map((s) => s.id),
    ['z1', 'z2']
  );
  assert.deepEqual(
    filterScriptLibrary(list, { view: 'archive', stageFilter: 'posted' }).map((s) => s.id),
    ['z1']
  );
  assert.deepEqual(
    filterScriptLibrary(list, { view: 'active', searchQuery: 'light' }).map((s) => s.id),
    ['a2']
  );
});

test('setScriptArchiveState archives and restores cleanly with timestamps', () => {
  const base = makeScript('s1', { productionStage: 'posted' });
  const archived = setScriptArchiveState(base, true, '2026-11-27T12:00:00.000Z');
  assert.equal(archived.archived, true);
  assert.equal(archived.archivedAt, '2026-11-27T12:00:00.000Z');
  assert.equal(archived.updatedAt, '2026-11-27T12:00:00.000Z');

  const restored = setScriptArchiveState(archived, false, '2026-11-27T13:00:00.000Z');
  assert.equal(restored.archived, false);
  assert.equal(restored.archivedAt, undefined);
  assert.equal(restored.updatedAt, '2026-11-27T13:00:00.000Z');
});

test('pickNextVisibleScriptId chooses next script in the active view', () => {
  const list = [
    makeScript('a1'),
    makeScript('a2'),
    makeScript('z1', { archived: true }),
  ];
  assert.equal(pickNextVisibleScriptId(list, 'a1', 'active'), 'a2');
  assert.equal(pickNextVisibleScriptId([makeScript('a1'), makeScript('z1', { archived: true })], 'a1', 'active'), 'z1');
});

test('setScriptFavoriteState and favorites library view track favorited active scripts cleanly', () => {
  const s1 = makeScript('s1', { title: 'Camera Trap' });
  const s2 = makeScript('s2', { title: 'Gym B-Roll', isFavorite: true, favoritedAt: '2026-11-28T09:00:00.000Z' });
  const s3 = makeScript('s3', { title: 'Archived Star', isFavorite: true, archived: true });

  const starred = setScriptFavoriteState(s1, true, '2026-11-29T12:00:00.000Z');
  assert.equal(isScriptFavorite(starred), true);
  assert.equal(starred.favoritedAt, '2026-11-29T12:00:00.000Z');

  const unstarred = setScriptFavoriteState(starred, false, '2026-11-29T12:05:00.000Z');
  assert.equal(isScriptFavorite(unstarred), false);
  assert.equal(unstarred.favoritedAt, undefined);

  const { active, favorites, archived } = partitionScriptsByArchive([starred, s2, s3]);
  assert.equal(active.length, 2);
  assert.deepEqual(favorites.map((s) => s.id), ['s1', 's2']);
  assert.deepEqual(archived.map((s) => s.id), ['s3']);

  assert.deepEqual(
    filterScriptLibrary([starred, s2, s3], { view: 'favorites' }).map((s) => s.id),
    ['s1', 's2']
  );
  assert.deepEqual(
    filterScriptLibrary([starred, s2, s3], { view: 'favorites', searchQuery: 'gym' }).map((s) => s.id),
    ['s2']
  );
});
