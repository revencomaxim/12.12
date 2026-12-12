import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAuthTransition,
  shouldPreserveInMemoryCreatorProfile,
} from './authSessionLifecycleUtils';
import {
  getSharedAudioContext,
  releaseMediaElement,
  resetSharedAudioContextForTest,
} from './mediaCleanupUtils';
import type { CreatorProfile } from './onboardingUtils';

describe('authSessionLifecycleUtils', () => {
  it('classifies first session resolution as bootstrap', () => {
    assert.equal(
      classifyAuthTransition({
        event: 'INITIAL_SESSION',
        hasBootstrapped: false,
        prevUserId: null,
        nextUserId: 'user-1',
      }),
      'bootstrap'
    );
  });

  it('treats TOKEN_REFRESHED, INITIAL_SESSION, and duplicate SIGNED_IN for the same user as silent-refresh', () => {
    for (const event of ['TOKEN_REFRESHED', 'INITIAL_SESSION', 'SIGNED_IN', 'STORAGE_SYNC']) {
      assert.equal(
        classifyAuthTransition({
          event,
          hasBootstrapped: true,
          prevUserId: 'user-1',
          nextUserId: 'user-1',
          prevEmailVerified: true,
          nextEmailVerified: true,
        }),
        'silent-refresh',
        `Expected ${event} for same user to be silent-refresh`
      );
    }
  });

  it('triggers signed-out only on explicit SIGNED_OUT or cross-tab sign-out when a user was signed in', () => {
    assert.equal(
      classifyAuthTransition({
        event: 'SIGNED_OUT',
        hasBootstrapped: true,
        prevUserId: 'user-1',
        nextUserId: null,
      }),
      'signed-out'
    );
    assert.equal(
      classifyAuthTransition({
        event: 'STORAGE_SYNC',
        hasBootstrapped: true,
        prevUserId: 'user-1',
        nextUserId: null,
      }),
      'signed-out'
    );
    // Transient null on TOKEN_REFRESHED must NOT wipe active workspace
    assert.equal(
      classifyAuthTransition({
        event: 'TOKEN_REFRESHED',
        hasBootstrapped: true,
        prevUserId: 'user-1',
        nextUserId: null,
      }),
      'silent-refresh'
    );
  });

  it('detects real account switches and email verification upgrades as user-changed', () => {
    assert.equal(
      classifyAuthTransition({
        event: 'SIGNED_IN',
        hasBootstrapped: true,
        prevUserId: 'user-1',
        nextUserId: 'user-2',
        prevEmailVerified: true,
        nextEmailVerified: true,
      }),
      'user-changed'
    );
    assert.equal(
      classifyAuthTransition({
        event: 'USER_UPDATED',
        hasBootstrapped: true,
        prevUserId: 'user-1',
        nextUserId: 'user-1',
        prevEmailVerified: false,
        nextEmailVerified: true,
      }),
      'user-changed'
    );
  });

  it('preserves a resolved in-memory CreatorProfile when a background reconnect returns null', () => {
    const resolvedProfile = {
      userUid: 'user-1',
      calibratedByUid: 'user-1',
      onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
    } as CreatorProfile;

    assert.equal(
      shouldPreserveInMemoryCreatorProfile(resolvedProfile, null, 'user-1'),
      true
    );
    assert.equal(
      shouldPreserveInMemoryCreatorProfile(resolvedProfile, null, 'user-2'),
      false
    );
    assert.equal(
      shouldPreserveInMemoryCreatorProfile(resolvedProfile, resolvedProfile, 'user-1'),
      false
    );
  });
});

describe('mediaCleanupUtils', () => {
  it('reuses a single AudioContext singleton and recreates only if closed', () => {
    resetSharedAudioContextForTest();
    let constructions = 0;
    let resumeCalls = 0;

    class MockAudioContext {
      state: AudioContextState = 'running';
      resume() {
        resumeCalls += 1;
        this.state = 'running';
        return Promise.resolve();
      }
      constructor() {
        constructions += 1;
      }
    }

    const Ctor = MockAudioContext as unknown as typeof AudioContext;
    const first = getSharedAudioContext(Ctor);
    const second = getSharedAudioContext(Ctor);
    assert.ok(first);
    assert.strictEqual(first, second);
    assert.equal(constructions, 1);

    // Suspended instance should resume rather than construct a new one
    (first as unknown as MockAudioContext).state = 'suspended';
    const third = getSharedAudioContext(Ctor);
    assert.strictEqual(third, first);
    assert.equal(constructions, 1);
    assert.equal(resumeCalls, 1);

    // Closed instance should cleanly construct a fresh replacement
    (first as unknown as MockAudioContext).state = 'closed';
    const fourth = getSharedAudioContext(Ctor);
    assert.notStrictEqual(fourth, first);
    assert.equal(constructions, 2);

    resetSharedAudioContextForTest();
  });

  it('cleanly pauses, removes src, and calls load() when releasing an HTMLMediaElement', () => {
    const calls: string[] = [];
    const fakeVideo = {
      pause: () => calls.push('pause'),
      removeAttribute: (name: string) => calls.push(`removeAttribute:${name}`),
      load: () => calls.push('load'),
    } as unknown as HTMLVideoElement;

    releaseMediaElement(fakeVideo);
    assert.deepEqual(calls, ['pause', 'removeAttribute:src', 'load']);

    // Null-safe and error-safe
    assert.doesNotThrow(() => releaseMediaElement(null));
    assert.doesNotThrow(() =>
      releaseMediaElement({
        pause: () => {
          throw new Error('detached');
        },
        removeAttribute: () => {
          throw new Error('detached');
        },
        load: () => {
          throw new Error('detached');
        },
      } as unknown as HTMLVideoElement)
    );
  });
});
