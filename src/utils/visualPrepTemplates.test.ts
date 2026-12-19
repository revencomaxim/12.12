import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORYBOARD_QUICK_TEMPLATES,
  applyStoryboardTemplate,
  buildSceneShotListText,
  buildStarterScenePlanForLocation,
  buildStoryboardShotListText,
  computeSceneReadiness,
  computeStoryboardReadiness,
  duplicateSceneShot,
  duplicateStoryboardFrame,
  reflowStoryboardBeatTimings,
} from './visualPrepTemplates';
import { createBlankProductionBoard } from './storyboardUtils';
import { BUILT_IN_STUDIO_ROOM_PRESETS } from './sceneDirectorUtils';

test('applyStoryboardTemplate populates frames, timeline cues, canvas cards, and reaches Publish-Ready', () => {
  const blank = createBlankProductionBoard('Test Reel');
  const emptyBoard = { ...blank, frames: [], canvasItems: [], timelineCues: [], drawings: [] };
  assert.equal(computeStoryboardReadiness(emptyBoard).statusLabel, 'Blank');

  const populated = applyStoryboardTemplate(emptyBoard, 'retention-reel-30s');
  assert.equal(populated.frames.length, STORYBOARD_QUICK_TEMPLATES[0].beats.length);
  assert.equal(populated.timelineCues.length, populated.frames.length);
  assert.ok(populated.canvasItems.length >= populated.frames.length);
  assert.equal(populated.totalDurationSeconds, 30);

  const readiness = computeStoryboardReadiness(populated);
  assert.equal(readiness.statusLabel, 'Publish-Ready');
  assert.ok(readiness.score >= 85);

  const text = buildStoryboardShotListText(populated);
  assert.match(text, /Pattern Interrupt Hook/);
  assert.match(text, /STOP DOING THIS/);
});

test('reflowStoryboardBeatTimings and duplicateStoryboardFrame keep sequential zero-gap timing', () => {
  const blank = createBlankProductionBoard('Reflow Test');
  const populated = applyStoryboardTemplate(blank, 'before-after-split');
  const firstId = populated.frames[0].id;

  const duplicated = duplicateStoryboardFrame(populated.frames, firstId);
  assert.equal(duplicated.length, populated.frames.length + 1);
  assert.match(duplicated[1].section, /\(Copy\)/);
  assert.equal(duplicated[0].startSec, 0);
  assert.equal(duplicated[1].startSec, duplicated[0].endSec);
  for (let i = 0; i < duplicated.length; i += 1) {
    assert.equal(duplicated[i].beatIndex, i);
  }

  const gapped = duplicated.map((f, idx) => (idx === 2 ? { ...f, startSec: 99, endSec: 103 } : f));
  const reflowed = reflowStoryboardBeatTimings(gapped);
  assert.equal(reflowed[2].startSec, reflowed[1].endSec);
  assert.equal(reflowed[2].endSec - reflowed[2].startSec, 4);
});

test('buildStarterScenePlanForLocation pins shots strictly to location zones and computes readiness cleanly', () => {
  const location = BUILT_IN_STUDIO_ROOM_PRESETS[0];
  const zoneIds = new Set(location.zones.map((z) => z.id));

  const plan = buildStarterScenePlanForLocation(location, 'moody-darkroom', 45);
  assert.equal(plan.locationId, location.id);
  assert.equal(plan.shots.length, 5);
  for (const shot of plan.shots) {
    assert.ok(zoneIds.has(shot.zoneId));
    assert.equal(shot.filmed, false);
  }

  assert.equal(computeSceneReadiness(plan).statusLabel, 'Prepping');
  const dupShots = duplicateSceneShot(plan.shots, plan.shots[0].id);
  assert.equal(dupShots.length, 6);
  assert.equal(dupShots[1].shotCode, 'B');
  assert.equal(dupShots[5].shotCode, 'F');

  const filmedAll = {
    ...plan,
    shots: plan.shots.map((s) => ({ ...s, filmed: true })),
  };
  assert.equal(computeSceneReadiness(filmedAll).statusLabel, 'Wrap-Ready');

  const sheet = buildSceneShotListText(filmedAll, location);
  assert.match(sheet, /5\/5 filmed/);
  assert.match(sheet, /\[x\] \[A\]/);
});
