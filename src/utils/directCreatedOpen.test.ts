import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferCreatedScriptArtifactKind,
  resolveCreateLaunchpadOnNavigation,
  resolveDirectOpenDestination,
} from './directCreatedOpen.ts';

test('resolveDirectOpenDestination routes newly created scripts directly into Script Editor (desktop + mobile)', () => {
  const dest = resolveDirectOpenDestination({
    kind: 'script',
    id: 'script-123',
  });

  assert.equal(dest.section, 'studio');
  assert.equal(dest.subTab, 'scripts');
  assert.equal(dest.studioScriptsMode, 'scripts');
  assert.equal(dest.studioViewMode, 'editor');
  assert.equal(dest.studioMobileScreen, 'editor');
  assert.equal(dest.bypassCreateLaunchpad, true);
  assert.equal(dest.activeScriptId, 'script-123');
  assert.equal(dest.activeBoardId, undefined);
});

test('resolveDirectOpenDestination routes newly created shot lists directly into the Shot List editor (never launchpad)', () => {
  const dest = resolveDirectOpenDestination({
    kind: 'shot_list',
    id: 'shotlist-456',
  });

  assert.equal(dest.section, 'studio');
  assert.equal(dest.subTab, 'scripts');
  assert.equal(dest.studioScriptsMode, 'scripts');
  assert.equal(dest.studioViewMode, 'editor');
  assert.equal(dest.studioMobileScreen, 'editor');
  assert.equal(dest.bypassCreateLaunchpad, true);
  assert.equal(dest.activeScriptId, 'shotlist-456');
});

test('resolveDirectOpenDestination routes newly created ProductionBoard storyboards directly into Storyboard Canvas', () => {
  const dest = resolveDirectOpenDestination({
    kind: 'storyboard',
    id: 'board-789',
  });

  assert.equal(dest.section, 'studio');
  assert.equal(dest.subTab, 'scripts');
  assert.equal(dest.studioScriptsMode, 'storyboard');
  assert.equal(dest.studioViewMode, 'editor');
  assert.equal(dest.studioMobileScreen, 'editor');
  assert.equal(dest.bypassCreateLaunchpad, true);
  assert.equal(dest.activeBoardId, 'board-789');
  assert.equal(dest.activeScriptId, undefined);
});

test('resolveDirectOpenDestination routes 4-shelf hybrid storyboard projects directly into Studio Hybrid Editor', () => {
  const dest = resolveDirectOpenDestination({
    kind: 'storyboard',
    id: 'hybrid-sb-101',
    storyboardSurface: 'studio_hybrid',
  });

  assert.equal(dest.section, 'studio');
  assert.equal(dest.subTab, 'scripts');
  assert.equal(dest.studioScriptsMode, 'scripts');
  assert.equal(dest.studioViewMode, 'editor');
  assert.equal(dest.studioMobileScreen, 'editor');
  assert.equal(dest.bypassCreateLaunchpad, true);
  assert.equal(dest.activeScriptId, 'hybrid-sb-101');
});

test('resolveDirectOpenDestination honors openInVideoEditor handoff for scripts', () => {
  const dest = resolveDirectOpenDestination({
    kind: 'script',
    id: 'script-ve-202',
    openInVideoEditor: true,
  });

  assert.equal(dest.section, 'video-editor');
  assert.equal(dest.subTab, 'editor');
  assert.equal(dest.bypassCreateLaunchpad, true);
  assert.equal(dest.activeScriptId, 'script-ve-202');
});

test('resolveCreateLaunchpadOnNavigation dismisses launchpad on direct creation and preserves manual Create nav', () => {
  // Creation always dismisses launchpad
  assert.equal(
    resolveCreateLaunchpadOnNavigation({
      currentShowLaunchpad: true,
      intent: 'direct_open_created',
      targetSection: 'studio',
      targetSubTab: 'scripts',
    }),
    false
  );

  // Opening an existing project from Library -> Projects or Continue always dismisses launchpad
  assert.equal(
    resolveCreateLaunchpadOnNavigation({
      currentShowLaunchpad: true,
      intent: 'open_existing_project',
      targetSection: 'studio',
      targetSubTab: 'scripts',
    }),
    false
  );

  // Route sync cannot clobber launchpad back to true while direct-open guard is active
  assert.equal(
    resolveCreateLaunchpadOnNavigation({
      currentShowLaunchpad: true,
      intent: 'route_sync',
      targetSection: 'studio',
      targetSubTab: 'scripts',
      directOpenGuardActive: true,
    }),
    false
  );

  // Explicit user click on Create nav STILL opens the 4-card launchpad
  assert.equal(
    resolveCreateLaunchpadOnNavigation({
      currentShowLaunchpad: false,
      intent: 'explicit_create_nav',
      targetSection: 'studio',
      targetSubTab: 'scripts',
      directOpenGuardActive: true,
    }),
    true
  );

  // Explicit nav to another tab leaves launchpad state untouched
  assert.equal(
    resolveCreateLaunchpadOnNavigation({
      currentShowLaunchpad: false,
      intent: 'explicit_create_nav',
      targetSection: 'discover',
      targetSubTab: 'videoradar',
    }),
    false
  );
});

test('inferCreatedScriptArtifactKind classifies shot lists, hybrid storyboards, and talking-head scripts accurately', () => {
  assert.deepEqual(
    inferCreatedScriptArtifactKind({
      productionFormat: 'broll_montage',
      videoFormat: 'cinematic_broll',
    }),
    { kind: 'shot_list' }
  );

  assert.deepEqual(
    inferCreatedScriptArtifactKind({
      creativeBrief: { formatId: 'before_after' },
    }),
    { kind: 'shot_list' }
  );

  assert.deepEqual(
    inferCreatedScriptArtifactKind({
      videoFormat: 'voiceover_broll',
    }),
    { kind: 'storyboard', storyboardSurface: 'studio_hybrid' }
  );

  assert.deepEqual(
    inferCreatedScriptArtifactKind({
      productionFormat: 'talking_head',
      videoFormat: 'talking_head',
    }),
    { kind: 'script' }
  );
});
