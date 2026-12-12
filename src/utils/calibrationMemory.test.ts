import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalibrationSummary,
  findCalibrationMemoryRecord,
  loadCalibrationRecordFromStorage,
  mergeCalibrationProfiles,
  profileBelongsToIdentity,
  resolveCalibrationUserKeys,
  saveCalibrationRecordToStorage,
  stampProfileWithIdentity,
  upsertCalibrationMemoryRegistry,
  type CalibrationMemoryRegistry,
  type StorageLike,
} from './calibrationMemory';
import { sanitizeCreatorProfilePayload, shouldShowOnboardingGate } from './onboardingUtils';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('resolveCalibrationUserKeys isolates authenticated users by uid/email and guests by browser key', () => {
  assert.deepEqual(
    resolveCalibrationUserKeys({ uid: 'uid-1', email: 'Alice@Example.com', isGuest: false }),
    ['uid:uid-1', 'email:alice@example.com']
  );
  assert.deepEqual(resolveCalibrationUserKeys({ isGuest: true }), ['guest:browser']);
});

test('stampProfileWithIdentity records who skipped or completed, when, and preserves partial user info', () => {
  const partialDraft = sanitizeCreatorProfilePayload({
    instagramHandle: '@test.creator',
    selectedNichePresetIds: ['fitness', 'education'],
    customNiches: ['Mobility'],
    occupationsSkills: ['Coach'],
    weeklyCadence: '5 posts / week',
  });

  const skipped = stampProfileWithIdentity(
    partialDraft,
    { uid: 'user-a', email: 'alice@studio.dev', displayName: 'Alice Rivera', isGuest: false },
    'skipped',
    '2026-12-06T08:15:00.000Z'
  );

  assert.equal(skipped.calibratedByUid, 'user-a');
  assert.equal(skipped.calibratedByEmail, 'alice@studio.dev');
  assert.equal(skipped.calibratedByName, 'Alice Rivera');
  assert.equal(skipped.calibrationStatus, 'skipped');
  assert.equal(skipped.onboardingSkippedAt, '2026-12-06T08:15:00.000Z');
  assert.equal(skipped.onboardingCompletedAt, null);
  assert.equal(skipped.instagramHandle, '@test.creator');
  assert.deepEqual(skipped.occupationsSkills, ['Coach']);
  assert.equal(shouldShowOnboardingGate(skipped, { isGuest: false, cloudHydrated: true }), false);

  const completed = stampProfileWithIdentity(
    skipped,
    { uid: 'user-a', email: 'alice@studio.dev', displayName: 'Alice Rivera', isGuest: false },
    'completed',
    '2026-12-06T09:30:00.000Z'
  );

  assert.equal(completed.calibrationStatus, 'completed');
  assert.equal(completed.onboardingCompletedAt, '2026-12-06T09:30:00.000Z');
  assert.equal(completed.onboardingSkippedAt, null);
  assert.equal(completed.instagramHandle, '@test.creator');
});

test('per-user calibration memory isolates User A, User B, and Guest without cross-account leakage', () => {
  const storage = createMemoryStorage();
  const userA = { uid: 'uid-alice', email: 'alice@example.com', displayName: 'Alice', isGuest: false };
  const userB = { uid: 'uid-bob', email: 'bob@example.com', displayName: 'Bob', isGuest: false };
  const guest = { isGuest: true };

  const aliceProfile = stampProfileWithIdentity(
    { instagramHandle: '@alice.fit', selectedNichePresetIds: ['fitness'] },
    userA,
    'completed',
    '2026-12-06T08:00:00.000Z'
  );
  const guestProfile = stampProfileWithIdentity(
    { instagramHandle: '@guest.tester', selectedNichePresetIds: ['saas'] },
    guest,
    'skipped',
    '2026-12-06T08:05:00.000Z'
  );

  saveCalibrationRecordToStorage(userA, aliceProfile, storage);
  saveCalibrationRecordToStorage(guest, guestProfile, storage);

  const loadedAlice = loadCalibrationRecordFromStorage(userA, storage);
  const loadedBob = loadCalibrationRecordFromStorage(userB, storage);
  const loadedGuest = loadCalibrationRecordFromStorage(guest, storage);

  assert.ok(loadedAlice);
  assert.equal(loadedAlice?.status, 'completed');
  assert.equal(loadedAlice?.email, 'alice@example.com');
  assert.equal(loadedAlice?.recordedAt, '2026-12-06T08:00:00.000Z');
  assert.equal(loadedAlice?.profile.instagramHandle, '@alice.fit');

  assert.equal(loadedBob, null);
  assert.equal(profileBelongsToIdentity(aliceProfile, userB), false);
  assert.equal(profileBelongsToIdentity(aliceProfile, userA), true);
  assert.equal(profileBelongsToIdentity(guestProfile, userB), false);
  assert.equal(profileBelongsToIdentity(guestProfile, guest), true);

  assert.ok(loadedGuest);
  assert.equal(loadedGuest?.status, 'skipped');
  assert.equal(loadedGuest?.profile.instagramHandle, '@guest.tester');
});

test('mergeCalibrationProfiles prefers completed over skipped and picks newest among equal statuses', () => {
  const skippedNewer = sanitizeCreatorProfilePayload({
    userUid: 'uid-1',
    instagramHandle: '@handle.one',
    onboardingCompletedAt: null,
    onboardingSkippedAt: '2026-12-06T12:00:00.000Z',
    updatedAt: '2026-12-06T12:00:00.000Z',
  });
  const completedOlder = sanitizeCreatorProfilePayload({
    userUid: 'uid-1',
    calibratedByEmail: 'creator@example.com',
    instagramHandle: '@handle.full',
    onboardingCompletedAt: '2026-12-06T10:00:00.000Z',
    onboardingSkippedAt: null,
    updatedAt: '2026-12-06T10:00:00.000Z',
  });

  const mergedCompletedWins = mergeCalibrationProfiles(skippedNewer, completedOlder);
  assert.equal(mergedCompletedWins?.onboardingCompletedAt, '2026-12-06T10:00:00.000Z');
  assert.equal(mergedCompletedWins?.instagramHandle, '@handle.full');

  const completedNewer = sanitizeCreatorProfilePayload({
    userUid: 'uid-1',
    instagramHandle: '@handle.updated',
    onboardingCompletedAt: '2026-12-06T14:00:00.000Z',
    updatedAt: '2026-12-06T14:00:00.000Z',
  });
  const mergedNewestWins = mergeCalibrationProfiles(completedOlder, completedNewer);
  assert.equal(mergedNewestWins?.instagramHandle, '@handle.updated');
  assert.equal(mergedNewestWins?.calibratedByEmail, 'creator@example.com');
});

test('upsertCalibrationMemoryRegistry consolidates email alias into uid key and buildCalibrationSummary formats who/when/info', () => {
  let registry: CalibrationMemoryRegistry = {};
  const emailOnlyProfile = stampProfileWithIdentity(
    { instagramHandle: '@demo.creator', selectedNichePresetIds: ['marketing'] },
    { email: 'demo@example.com', displayName: 'Demo Creator', isGuest: false },
    'skipped',
    '2026-12-06T10:00:00.000Z'
  );
  registry = upsertCalibrationMemoryRegistry(
    registry,
    { email: 'demo@example.com', displayName: 'Demo Creator', isGuest: false },
    emailOnlyProfile
  );
  assert.ok(registry['email:demo@example.com']);

  const uidProfile = stampProfileWithIdentity(
    { instagramHandle: '@demo.creator', selectedNichePresetIds: ['marketing', 'saas'] },
    { uid: 'uid-demo', email: 'demo@example.com', displayName: 'Demo Creator', isGuest: false },
    'completed',
    '2026-12-06T11:00:00.000Z'
  );
  registry = upsertCalibrationMemoryRegistry(
    registry,
    { uid: 'uid-demo', email: 'demo@example.com', displayName: 'Demo Creator', isGuest: false },
    uidProfile
  );
  assert.equal(registry['email:demo@example.com'], undefined);
  assert.ok(registry['uid:uid-demo']);

  const found = findCalibrationMemoryRecord(registry, {
    uid: 'uid-demo',
    email: 'demo@example.com',
  });
  assert.ok(found);

  const summary = buildCalibrationSummary(found!.profile);
  assert.equal(summary.status, 'completed');
  assert.equal(summary.statusLabel, 'Calibrated');
  assert.equal(summary.whoLabel, 'Demo Creator (demo@example.com)');
  assert.equal(summary.whenIso, '2026-12-06T11:00:00.000Z');
  assert.ok(summary.savedInfoItems.some((item) => item.label === 'Instagram' && item.value === '@demo.creator'));
  assert.ok(summary.savedInfoItems.some((item) => item.label === 'Niches' && /Marketing/i.test(item.value)));
});

test('mergeCalibrationProfiles preserves newer brandIdentity edits from local save against older completed cloud snapshot', () => {
  const olderCloud = sanitizeCreatorProfilePayload({
    userUid: 'uid-dna',
    onboardingCompletedAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    brandIdentity: {
      brandName: 'Old Brand',
      positioning: 'Old positioning',
      targetAudience: 'Beginners',
      coreOffers: 'Old guide',
      visualVibe: 'Minimal',
      toneOfVoice: 'Direct',
    },
  });

  const newerLocal = sanitizeCreatorProfilePayload({
    userUid: 'uid-dna',
    onboardingCompletedAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-12T08:00:00.000Z',
    brandIdentity: {
      brandName: 'Refreshed Brand',
      positioning: 'Updated positioning for 2027',
      targetAudience: 'Busy Founders',
      coreOffers: '90-Day Coaching',
      visualVibe: 'Editorial Dark',
      toneOfVoice: 'Crisp',
    },
  });

  const merged = mergeCalibrationProfiles(olderCloud, newerLocal);
  assert.equal(merged?.brandIdentity?.brandName, 'Refreshed Brand');
  assert.equal(merged?.brandIdentity?.positioning, 'Updated positioning for 2027');
  assert.equal(merged?.brandIdentity?.coreOffers, '90-Day Coaching');
  assert.equal(merged?.updatedAt, '2026-12-12T08:00:00.000Z');
});

