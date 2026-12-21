import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIRST_OUTPUT_READY_TOAST_MESSAGE,
  FIRST_WIN_ACTIVATION_BANNER_COPY,
  FIRST_WIN_BANNER_DISMISSED_KEY,
  ONBOARDING_FORMAT_QUICK_PICKS,
  dismissFirstWinActivationBanner,
  isFirstWinActivationBannerDismissed,
  normalizePreferredOnboardingFormat,
  resolvePostOnboardingDestination,
  shouldShowFirstWinActivationBanner,
  type StorageLike,
} from './onboardingActivation.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test('resolvePostOnboardingDestination always routes straight to VideoRadar with zero hardcoded 7-day starter scripts', () => {
  const dest = resolvePostOnboardingDestination({
    primaryNiche: 'Fitness & Strength',
    preferredFormat: 'talking_head',
  });

  assert.equal(dest.section, 'discover');
  assert.equal(dest.subTab, 'videoradar');
  assert.equal(dest.nicheQuery, 'Fitness & Strength');
  assert.equal(dest.preferredFormat, 'talking_head');
  assert.equal(dest.seedStarterSevenDayScripts, false);
});

test('resolvePostOnboardingDestination falls back cleanly to detectedFormats or all when skipped', () => {
  const skipped = resolvePostOnboardingDestination();
  assert.equal(skipped.section, 'discover');
  assert.equal(skipped.subTab, 'videoradar');
  assert.equal(skipped.nicheQuery, null);
  assert.equal(skipped.preferredFormat, 'all');
  assert.equal(skipped.seedStarterSevenDayScripts, false);

  const inferred = resolvePostOnboardingDestination({
    primaryNiche: 'Filmmaking',
    detectedFormats: ['unknown_legacy_id', 'cinematic_broll'],
  });
  assert.equal(inferred.preferredFormat, 'cinematic_broll');
});

test('ONBOARDING_FORMAT_QUICK_PICKS exposes the 4 canonical quick-pick formats', () => {
  assert.deepEqual(
    ONBOARDING_FORMAT_QUICK_PICKS.map((f) => f.id),
    ['talking_head', 'cinematic_broll', 'voiceover_broll', 'skit_character']
  );
  assert.equal(normalizePreferredOnboardingFormat('skit_character'), 'skit_character');
  assert.equal(normalizePreferredOnboardingFormat('invalid_fmt'), 'all');
});

test('First-Win Activation Banner shows ONLY for 0-script users and persists manual/auto dismissal', () => {
  const storage = createMemoryStorage();
  assert.equal(isFirstWinActivationBannerDismissed(storage), false);
  assert.equal(
    shouldShowFirstWinActivationBanner({
      totalGeneratedScriptsCount: 0,
      dismissed: isFirstWinActivationBannerDismissed(storage),
    }),
    true
  );

  // Returning user with >= 1 script never sees the banner even if not dismissed
  assert.equal(
    shouldShowFirstWinActivationBanner({
      totalGeneratedScriptsCount: 1,
      dismissed: false,
    }),
    false
  );

  // Dismissing persists to storage and hides banner
  dismissFirstWinActivationBanner(storage);
  assert.equal(storage.getItem(FIRST_WIN_BANNER_DISMISSED_KEY), '1');
  assert.equal(isFirstWinActivationBannerDismissed(storage), true);
  assert.equal(
    shouldShowFirstWinActivationBanner({
      totalGeneratedScriptsCount: 0,
      dismissed: isFirstWinActivationBannerDismissed(storage),
    }),
    false
  );

  assert.match(FIRST_WIN_ACTIVATION_BANNER_COPY, /Step 1 of 1/);
  assert.match(FIRST_WIN_ACTIVATION_BANNER_COPY, /Adapt Script/);
  assert.match(FIRST_OUTPUT_READY_TOAST_MESSAGE, /First output ready/);
});
