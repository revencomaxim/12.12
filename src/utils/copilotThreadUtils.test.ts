import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackThreadTitle,
  createNewAgentThread,
  getThreadDateBucket,
  groupThreadsByDateBucket,
  loadActiveAgentThreadId,
  loadAgentThreadsFromStorage,
  saveAgentThreadsToStorage,
  type PersistedAgentThread,
} from './copilotThreadUtils.ts';
import {
  createEmptyCreatorMemoryStore,
  groupCreatorMemoryForAgentModal,
  mapAgentUiGroupToCategory,
  mergeCreatorMemoryDeterministic,
} from './creatorMemoryUtils.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

test('copilotThreadUtils isolates persistent threads cleanly by userId', () => {
  const storage = createMemoryStorage();
  const threadA = createNewAgentThread({
    userId: 'uid-alice',
    contextScope: 'workspace',
    title: 'Moody Gym Shot List',
    nowIso: '2026-12-08T10:00:00.000Z',
  });
  const threadB = createNewAgentThread({
    userId: 'uid-bob',
    contextScope: 'discovery',
    title: 'Viral Tech Trends',
    nowIso: '2026-12-08T10:00:00.000Z',
  });

  saveAgentThreadsToStorage('uid-alice', [threadA], threadA.id, storage);
  saveAgentThreadsToStorage('uid-bob', [threadB], threadB.id, storage);

  const loadedAlice = loadAgentThreadsFromStorage('uid-alice', storage);
  const loadedBob = loadAgentThreadsFromStorage('uid-bob', storage);

  assert.equal(loadedAlice.length, 1);
  assert.equal(loadedAlice[0].title, 'Moody Gym Shot List');
  assert.equal(loadActiveAgentThreadId('uid-alice', storage), threadA.id);

  assert.equal(loadedBob.length, 1);
  assert.equal(loadedBob[0].title, 'Viral Tech Trends');
  assert.equal(loadActiveAgentThreadId('uid-bob', storage), threadB.id);
});

test('getThreadDateBucket and groupThreadsByDateBucket categorize Today, Yesterday, Previous 7 Days, and Older', () => {
  const now = new Date(2026, 11, 8, 15, 0, 0); // Dec 8, 2026 local
  const isoLocalDaysAgo = (days: number) =>
    new Date(2026, 11, 8 - days, 12, 0, 0).toISOString();

  assert.equal(getThreadDateBucket(isoLocalDaysAgo(0), now), 'Today');
  assert.equal(getThreadDateBucket(isoLocalDaysAgo(1), now), 'Yesterday');
  assert.equal(getThreadDateBucket(isoLocalDaysAgo(4), now), 'Previous 7 Days');
  assert.equal(getThreadDateBucket(isoLocalDaysAgo(15), now), 'Older');

  const threads: PersistedAgentThread[] = [
    createNewAgentThread({ userId: 'u1', title: 'Old Strategy', nowIso: isoLocalDaysAgo(14) }),
    createNewAgentThread({ userId: 'u1', title: 'Shot List Today', nowIso: isoLocalDaysAgo(0) }),
    createNewAgentThread({ userId: 'u1', title: 'Hook Audit Yesterday', nowIso: isoLocalDaysAgo(1) }),
    createNewAgentThread({ userId: 'u1', title: 'Week Reel Plan', nowIso: isoLocalDaysAgo(5) }),
  ];

  const grouped = groupThreadsByDateBucket(threads, '', now);
  assert.deepEqual(
    grouped.map((g) => g.bucket),
    ['Today', 'Yesterday', 'Previous 7 Days', 'Older']
  );

  const filtered = groupThreadsByDateBucket(threads, 'shot list', now);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].threads[0].title, 'Shot List Today');
});

test('buildFallbackThreadTitle strips markdown, URLs, and @mentions into concise title', () => {
  assert.equal(
    buildFallbackThreadTitle('Check @[Moody Gym] https://example.com and build a silent shot list'),
    'Check Moody Gym and build'
  );
  assert.equal(buildFallbackThreadTitle('   '), 'New Chat');
});

test('groupCreatorMemoryForAgentModal buckets rules across the 4 Agent Memory UI groups', () => {
  const merged = mergeCreatorMemoryDeterministic({
    currentMemory: createEmptyCreatorMemoryStore('2026-12-08T10:00:00.000Z'),
    newSignals: [
      {
        category: mapAgentUiGroupToCategory('creative_style'),
        memoryGroup: 'creative_style',
        text: 'Prefer tight 1.5s match cuts in openings',
        source: 'user',
        pinned: true,
      },
      {
        category: mapAgentUiGroupToCategory('workflow_gear'),
        memoryGroup: 'workflow_gear',
        text: 'Camera Gear: Fujifilm X-S20 + 23mm f/1.4',
        source: 'settings',
      },
      {
        category: mapAgentUiGroupToCategory('active_projects'),
        memoryGroup: 'active_projects',
        text: 'Active Series: 10-part Solo Creator Sprint',
        source: 'user',
      },
      {
        category: mapAgentUiGroupToCategory('rules_preferences'),
        memoryGroup: 'rules_preferences',
        text: 'Never generate talking lines on silent blueprints',
        source: 'user',
      },
    ],
  });

  const grouped = groupCreatorMemoryForAgentModal(merged);
  assert.equal(grouped.creative_style.length, 1);
  assert.equal(grouped.workflow_gear.length, 1);
  assert.equal(grouped.active_projects.length, 1);
  assert.equal(grouped.rules_preferences.length, 1);
});
