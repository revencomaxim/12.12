import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';
import {
  collectReferencedCarouselPhotoIds,
  computeImageSyncSummary,
  getScriptDocSyncStatus,
  isCloudPhotoPayloadWithinBudget,
  isScriptDocOutOfSync,
  MAX_CLOUD_CAROUSEL_PHOTO_BYTES,
  planAutoDocSyncQueue,
} from './syncEngineUtils.ts';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: 's1',
    dayNumber: 31,
    seriesTotal: 30,
    title: 'Test Script',
    subtitle: 'Subtitle',
    category: 'Camera',
    targetLength: '~40s',
    goal: 'Teach lighting',
    studioSetup: { framingAndLighting: 'Key left', bRollNeeded: 'Tight dial' },
    timeline: [],
    caption: 'Caption',
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:05:00.000Z',
    ...overrides,
  };
}

test('Auto Doc Sync strictly syncs dedicated linked scripts when out of sync and never overwrites appended docs', () => {
  const dedicatedPending = makeScript({
    id: 's-dedicated-pending',
    googleDocId: 'doc-1',
    googleDocSyncMode: 'dedicated',
    googleDocSyncedAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:01:00.000Z',
  });
  const dedicatedFresh = makeScript({
    id: 's-dedicated-fresh',
    googleDocId: 'doc-2',
    googleDocSyncMode: 'dedicated',
    googleDocSyncedAt: '2026-11-29T10:01:00.000Z',
    updatedAt: '2026-11-29T10:01:01.000Z', // 1s within tolerance -> no infinite loop
  });
  const appendedDoc = makeScript({
    id: 's-appended',
    googleDocId: 'doc-3',
    googleDocSyncMode: 'appended',
    googleDocSyncedAt: '2026-11-29T09:00:00.000Z',
    updatedAt: '2026-11-29T10:05:00.000Z',
  });
  const optedOut = makeScript({
    id: 's-opted-out',
    googleDocId: 'doc-4',
    googleDocSyncMode: 'dedicated',
    autoDocSync: false,
  });

  assert.equal(isScriptDocOutOfSync(dedicatedPending), true);
  assert.equal(isScriptDocOutOfSync(dedicatedFresh), false);
  assert.equal(isScriptDocOutOfSync(appendedDoc), false);
  assert.equal(isScriptDocOutOfSync(optedOut), false);

  assert.equal(getScriptDocSyncStatus(appendedDoc), 'appended-only');
  assert.equal(getScriptDocSyncStatus(dedicatedPending), 'pending');
  assert.equal(getScriptDocSyncStatus(dedicatedFresh), 'synced');

  const queueOff = planAutoDocSyncQueue([dedicatedPending, dedicatedFresh, appendedDoc], {
    globalEnabled: false,
    hasAccessToken: true,
  });
  assert.equal(queueOff.length, 0);

  const queueNoToken = planAutoDocSyncQueue([dedicatedPending, dedicatedFresh, appendedDoc], {
    globalEnabled: true,
    hasAccessToken: false,
  });
  assert.equal(queueNoToken.length, 0);

  const queueActive = planAutoDocSyncQueue(
    [dedicatedPending, dedicatedFresh, appendedDoc, optedOut],
    { globalEnabled: true, hasAccessToken: true }
  );
  assert.deepEqual(
    queueActive.map((s) => s.id),
    ['s-dedicated-pending']
  );
});

test('Auto Image Sync enforces byte limits and tracks referenced vs cloud/local coverage', () => {
  const decks: CarouselDeck[] = [
    {
      id: 'd1',
      title: 'Deck 1',
      subtitle: '',
      formatLabel: 'Photo',
      caption: '',
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
      slides: [
        {
          id: 'sl1',
          slideNumber: 1,
          role: 'Hook',
          headline: 'H1',
          bodyCopy: '',
          visualDirection: '',
          layoutCue: '',
          design: {
            scrim: { type: 'bottom', opacity: 0.5, color: '#000000' },
            protectedZones: [],
            textLayers: [],
            photoId: 'cphoto-1',
            photoPanX: 50,
            photoPanY: 50,
            photoZoom: 1,
          },
        },
        {
          id: 'sl2',
          slideNumber: 2,
          role: 'Step 1',
          headline: 'H2',
          bodyCopy: '',
          visualDirection: '',
          layoutCue: '',
          design: {
            scrim: { type: 'bottom', opacity: 0.5, color: '#000000' },
            protectedZones: [],
            textLayers: [],
            photoId: 'cphoto-2',
            photoPanX: 50,
            photoPanY: 50,
            photoZoom: 1,
          },
        },
      ],
    },
  ];

  assert.deepEqual(collectReferencedCarouselPhotoIds(decks), ['cphoto-1', 'cphoto-2']);
  const summary = computeImageSyncSummary(
    decks,
    new Set(['cphoto-1']),
    new Set(['cphoto-2'])
  );
  assert.deepEqual(summary, {
    totalReferenced: 2,
    syncedToCloud: 1,
    missingFromCloud: 1,
    availableLocally: 1,
    missingLocally: 1,
  });

  assert.equal(
    isCloudPhotoPayloadWithinBudget(150_000, 'data:image/webp;base64,abc'),
    true
  );
  assert.equal(
    isCloudPhotoPayloadWithinBudget(MAX_CLOUD_CAROUSEL_PHOTO_BYTES + 1, 'data:image/webp;base64,abc'),
    false
  );
});
