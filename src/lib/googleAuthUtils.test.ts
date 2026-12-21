import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GoogleAuthFlowError,
  PENDING_REDIRECT_TTL_MS,
  buildStandaloneGoogleSignInUrl,
  executeGoogleSignInWithFallback,
  formatFirebaseAuthErrorMessage,
  hasOAuthCallbackParams,
  isPopupBlockedError,
  isPopupClosedByUserError,
  isPrivateUserStorageKey,
  isRunningInsideIframe,
  parsePendingRedirect,
  purgeUserLocalDataKeys,
  readPendingUrlGoogleSignInAction,
  serializePendingRedirect,
  stripGoogleSignInQueryParam,
} from './googleAuthUtils';

test('classifies Firebase and GIS popup-blocked errors accurately', () => {
  assert.equal(isPopupBlockedError({ code: 'auth/popup-blocked', message: 'Blocked' }), true);
  assert.equal(isPopupBlockedError(new Error('popup_failed_to_open')), true);
  assert.equal(
    isPopupBlockedError(new Error('Your browser blocked the Google sign-in popup.')),
    true
  );
  assert.equal(isPopupBlockedError({ code: 'auth/popup-closed-by-user' }), false);
  assert.equal(isPopupClosedByUserError({ code: 'auth/popup-closed-by-user' }), true);
  assert.equal(isPopupClosedByUserError({ code: 'auth/cancelled-popup-request' }), true);
});

test('detects iframe context safely including cross-origin SecurityError', () => {
  const sameObj = {};
  assert.equal(isRunningInsideIframe({ self: sameObj, top: sameObj }), false);
  assert.equal(isRunningInsideIframe({ self: {}, top: {} }), true);
  const throwingWin = {
    self: {},
    get top() {
      throw new Error('SecurityError: Blocked a frame with origin');
    },
  };
  assert.equal(isRunningInsideIframe(throwingWin), true);
});

test('executeGoogleSignInWithFallback returns signed_in when popup succeeds', async () => {
  let redirectCalled = false;
  let savedCount = 0;

  const outcome = await executeGoogleSignInWithFallback({
    requireDocsScope: false,
    inIframe: false,
    signInPopup: async () => ({ user: { uid: 'u1' }, accessToken: null }),
    signInRedirect: async () => {
      redirectCalled = true;
    },
    savePendingRedirect: () => {
      savedCount += 1;
    },
    clearPendingRedirect: () => {},
  });

  assert.equal(outcome.status, 'signed_in');
  assert.deepEqual(outcome.user, { uid: 'u1' });
  assert.equal(redirectCalled, false);
  assert.equal(savedCount, 0);
});

test('executeGoogleSignInWithFallback automatically redirects top-level when popup is blocked', async () => {
  let savedState: unknown = null;
  let redirectCalled = false;
  let cleared = false;

  const outcome = await executeGoogleSignInWithFallback({
    requireDocsScope: true,
    inIframe: false,
    signInPopup: async () => {
      throw { code: 'auth/popup-blocked', message: 'Popup blocked by browser' };
    },
    signInRedirect: async () => {
      redirectCalled = true;
    },
    savePendingRedirect: (state) => {
      savedState = state;
    },
    clearPendingRedirect: () => {
      cleared = true;
    },
    nowMs: () => 1700000000000,
  });

  assert.equal(outcome.status, 'redirecting');
  assert.equal(redirectCalled, true);
  assert.equal(cleared, false);
  assert.deepEqual(savedState, { requireDocsScope: true, startedAt: 1700000000000 });
});

test('executeGoogleSignInWithFallback surfaces iframe new-tab error when blocked inside an iframe', async () => {
  let redirectCalled = false;

  await assert.rejects(
    async () =>
      executeGoogleSignInWithFallback({
        requireDocsScope: false,
        inIframe: true,
        signInPopup: async () => {
          throw { code: 'auth/popup-blocked', message: 'Popup blocked' };
        },
        signInRedirect: async () => {
          redirectCalled = true;
        },
        savePendingRedirect: () => {},
        clearPendingRedirect: () => {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof GoogleAuthFlowError);
      assert.equal(err.isPopupBlocked, true);
      assert.equal(err.inIframe, true);
      assert.match(err.message, /new tab/i);
      return true;
    }
  );

  assert.equal(redirectCalled, false);
});

test('executeGoogleSignInWithFallback does not auto-redirect when user intentionally closed popup', async () => {
  let redirectCalled = false;

  await assert.rejects(
    async () =>
      executeGoogleSignInWithFallback({
        requireDocsScope: false,
        inIframe: false,
        signInPopup: async () => {
          throw { code: 'auth/popup-closed-by-user' };
        },
        signInRedirect: async () => {
          redirectCalled = true;
        },
        savePendingRedirect: () => {},
        clearPendingRedirect: () => {},
      }),
    (err: unknown) => {
      assert.ok(err instanceof GoogleAuthFlowError);
      assert.equal(err.isPopupClosedByUser, true);
      assert.equal(err.isPopupBlocked, false);
      return true;
    }
  );

  assert.equal(redirectCalled, false);
});

test('executeGoogleSignInWithFallback clears pending redirect if redirect initiation throws', async () => {
  let cleared = false;

  await assert.rejects(
    async () =>
      executeGoogleSignInWithFallback({
        requireDocsScope: false,
        inIframe: false,
        signInPopup: async () => {
          throw { code: 'auth/popup-blocked' };
        },
        signInRedirect: async () => {
          throw { code: 'auth/web-storage-unsupported', message: 'Storage disabled' };
        },
        savePendingRedirect: () => {},
        clearPendingRedirect: () => {
          cleared = true;
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof GoogleAuthFlowError);
      assert.match(err.message, /storage was blocked/i);
      return true;
    }
  );

  assert.equal(cleared, true);
});

test('standalone new-tab URL helpers build, parse, and strip query parameter cleanly', () => {
  const url = buildStandaloneGoogleSignInUrl('https://app.example.com/?tab=docs', true);
  assert.equal(url, 'https://app.example.com/?tab=docs&ytm_google_auth=docs');

  const parsedDocs = readPendingUrlGoogleSignInAction('?tab=docs&ytm_google_auth=docs');
  assert.deepEqual(parsedDocs, { requireDocsScope: true });

  const parsedSignIn = readPendingUrlGoogleSignInAction('?ytm_google_auth=signin');
  assert.deepEqual(parsedSignIn, { requireDocsScope: false });

  assert.equal(readPendingUrlGoogleSignInAction('?tab=docs'), null);
  assert.equal(stripGoogleSignInQueryParam(url), 'https://app.example.com/?tab=docs');
});

test('pending redirect storage serialization respects TTL', () => {
  const serialized = serializePendingRedirect({
    requireDocsScope: true,
    startedAt: 1_000_000,
  });
  assert.deepEqual(parsePendingRedirect(serialized, 1_005_000), {
    requireDocsScope: true,
    startedAt: 1_000_000,
  });
  assert.equal(parsePendingRedirect(serialized, 1_000_000 + PENDING_REDIRECT_TTL_MS + 1), null);
});

test('formatFirebaseAuthErrorMessage never points users at blocked popup dead-ends', () => {
  const topLevelMsg = formatFirebaseAuthErrorMessage(
    { code: 'auth/popup-blocked' },
    'google',
    { inIframe: false }
  );
  assert.match(topLevelMsg, /this tab/i);

  const iframeMsg = formatFirebaseAuthErrorMessage(
    { code: 'auth/popup-blocked' },
    'google',
    { inIframe: true }
  );
  assert.match(iframeMsg, /new tab/i);
});

test('purgeUserLocalDataKeys clears ALL cutline_*, youtumax_*, mr_*, and sb-* keys on sign out', () => {
  const store = new Map<string, string>([
    ['cutline_notes_v1', '[]'],
    ['cutline_creator_profile_v1', '{}'],
    ['cutline_script_item_v2:starter-day-31', '{}'],
    ['mr_sound_clip_stats_v1', '{}'],
    ['sb-proj-auth-token', '{"access_token":"abc"}'],
    ['youtumax_calibration_memory_v1', '{}'],
    ['youtumax_floating_dock_primary_order', '["discover","vault"]'],
    ['youtumax_floating_dock_hint_dismissed_v1', '1'],
    ['youtumax_personal_helper_name', 'Poppy'],
    ['theme_preference', 'dark'],
  ]);

  const fakeStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };

  assert.equal(isPrivateUserStorageKey('cutline_notes_v1'), true);
  assert.equal(isPrivateUserStorageKey('youtumax_calibration_memory_v1'), true);
  assert.equal(isPrivateUserStorageKey('youtumax_floating_dock_primary_order'), true);
  assert.equal(isPrivateUserStorageKey('youtumax_personal_helper_name'), true);
  assert.equal(isPrivateUserStorageKey('theme_preference'), false);

  const removed = purgeUserLocalDataKeys(fakeStorage);
  assert.ok(removed.includes('cutline_notes_v1'));
  assert.ok(removed.includes('cutline_script_item_v2:starter-day-31'));
  assert.ok(removed.includes('mr_sound_clip_stats_v1'));
  assert.ok(removed.includes('sb-proj-auth-token'));
  assert.ok(removed.includes('youtumax_calibration_memory_v1'));
  assert.ok(removed.includes('youtumax_floating_dock_primary_order'));
  assert.ok(removed.includes('youtumax_personal_helper_name'));

  assert.equal(store.has('cutline_notes_v1'), false);
  assert.equal(store.has('cutline_creator_profile_v1'), false);
  assert.equal(store.has('cutline_script_item_v2:starter-day-31'), false);
  assert.equal(store.has('mr_sound_clip_stats_v1'), false);
  assert.equal(store.has('sb-proj-auth-token'), false);
  assert.equal(store.has('youtumax_calibration_memory_v1'), false);
  assert.equal(store.has('youtumax_floating_dock_primary_order'), false);
  assert.equal(store.has('youtumax_floating_dock_hint_dismissed_v1'), false);
  assert.equal(store.has('youtumax_personal_helper_name'), false);
  assert.equal(store.has('theme_preference'), true);
});

test('hasOAuthCallbackParams detects active OAuth callbacks and ignores error redirects', () => {
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/'), false);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/?landing=1'), false);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/#access_token=abc&refresh_token=def'), true);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/?code=pkce_123'), true);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/?ytm_google_auth=signin'), true);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/#type=recovery&access_token=abc'), true);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/?error=access_denied&error_description=Cancelled'), false);
  assert.equal(hasOAuthCallbackParams('https://youtumax.com/?code=stale&error=invalid_request'), false);
});

test('purgeUserLocalDataKeys preserves sb-* auth tokens and PKCE verifiers when preserveSupabaseAuth is true', () => {
  const store = new Map<string, string>([
    ['cutline_notes_v1', '[]'],
    ['youtumax_calibration_memory_v1', '{}'],
    ['sb-proj-auth-token', '{"access_token":"abc"}'],
    ['sb-proj-auth-token-code-verifier', 'pkce-verifier'],
    ['supabase.auth.token', '{}'],
    ['ytm_google_redirect_pending_v1', '{}'],
    ['theme_preference', 'dark'],
  ]);
  const fakeStorage = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };

  purgeUserLocalDataKeys(fakeStorage, { preserveSupabaseAuth: true });
  assert.equal(store.has('cutline_notes_v1'), false);
  assert.equal(store.has('youtumax_calibration_memory_v1'), false);
  assert.equal(store.has('sb-proj-auth-token'), true);
  assert.equal(store.has('sb-proj-auth-token-code-verifier'), true);
  assert.equal(store.has('supabase.auth.token'), true);
  assert.equal(store.has('ytm_google_redirect_pending_v1'), true);
  assert.equal(store.has('theme_preference'), true);
});
