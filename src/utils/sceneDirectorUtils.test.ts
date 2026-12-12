import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_GYM_LAYOUT_VERSION,
  DEFAULT_TWO_FLOOR_GYM_LOCATION,
  SCENE_PLAN_SAFE_MAX_BYTES,
  createStarterPushDayScenePlan,
  estimateScenePlanBytes,
  normalizeAiScenePlan,
  normalizeScannedLocation,
  sanitizeBrandFreeText,
  sanitizeScenePlanForSync,
  scenePlanToScriptBlueprint,
  scenePlanToStoryboard,
  upgradeDefaultGymLocationIfStale,
  upgradeStarterScenePlanIfStale,
} from './sceneDirectorUtils';

test('sanitizeBrandFreeText removes gym brand names and logo references', () => {
  const input = 'Film outside Basic-Fit entrance under the orange logo before walking past McFIT racks.';
  const cleaned = sanitizeBrandFreeText(input);
  assert.equal(/basic[\s\-]*fit/i.test(cleaned), false);
  assert.equal(/mcfit/i.test(cleaned), false);
  assert.equal(/orange\s+logo/i.test(cleaned), false);
  assert.ok(cleaned.includes('the gym'));
});

test('DEFAULT_TWO_FLOOR_GYM_LOCATION covers all 10 1:1 video-matched zones across 2 floors with zero overlaps and zero gym branding', () => {
  assert.equal(DEFAULT_TWO_FLOOR_GYM_LOCATION.floors, 2);
  assert.equal(DEFAULT_TWO_FLOOR_GYM_LOCATION.layoutVersion, DEFAULT_GYM_LAYOUT_VERSION);
  assert.equal(DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.length, 10);

  const floor1 = DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.filter((z) => z.floor === 1);
  const floor2 = DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.filter((z) => z.floor === 2);
  assert.equal(floor1.length, 8);
  assert.equal(floor2.length, 2);

  // Verify zero interior overlap among all Floor 1 zones (exact 1:1 spatial separation)
  for (let i = 0; i < floor1.length; i++) {
    for (let j = i + 1; j < floor1.length; j++) {
      const a = floor1[i].bounds;
      const b = floor1[j].bounds;
      const overlapX = Math.min(a.x + a.width / 2, b.x + b.width / 2) - Math.max(a.x - a.width / 2, b.x - b.width / 2);
      const overlapZ = Math.min(a.z + a.depth / 2, b.z + b.depth / 2) - Math.max(a.z - a.depth / 2, b.z - b.depth / 2);
      assert.ok(
        overlapX <= 0.01 || overlapZ <= 0.01,
        `Floor 1 zones "${floor1[i].id}" and "${floor1[j].id}" must not overlap (overlapX=${overlapX.toFixed(2)}, overlapZ=${overlapZ.toFixed(2)})`
      );
    }
  }

  const serialized = JSON.stringify(DEFAULT_TWO_FLOOR_GYM_LOCATION);
  assert.equal(/basic[\s\-]*fit/i.test(serialized), false);
  assert.equal(/mcfit/i.test(serialized), false);
});

test('createStarterPushDayScenePlan creates 10 valid A-to-Z shots spanning both floors with impossible angles', () => {
  const plan = createStarterPushDayScenePlan();
  assert.equal(plan.shots.length, 10);
  const zoneIds = new Set(DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.map((z) => z.id));
  for (const shot of plan.shots) {
    assert.ok(zoneIds.has(shot.zoneId), `Zone ${shot.zoneId} must exist in location`);
  }
  assert.ok(plan.shots.filter((s) => s.isImpossibleAngle).length >= 3);
  assert.ok(plan.shots.some((s) => s.floor === 2));
  assert.equal(/basic[\s\-]*fit/i.test(JSON.stringify(plan)), false);
});

test('normalizeAiScenePlan clamps coordinates, strips brand strings, and recovers missing zone IDs', () => {
  const plan = normalizeAiScenePlan(
    {
      title: 'Basic-Fit Heavy Push Film',
      directorNotes: 'Keep Basic Fit logo out.',
      shots: [
        {
          title: 'Turnstile Wipe',
          zoneId: 'turnstile-lobby',
          category: 'impossible',
          cameraPos: { x: 999, y: -5, z: 999 },
          targetPos: { x: -4.5, y: 1.5, z: 10 },
        },
        {
          title: 'Unknown Zone Fallback',
          zoneId: 'non-existent-zone',
          category: 'invalid-cat',
        },
      ],
    },
    {
      location: DEFAULT_TWO_FLOOR_GYM_LOCATION,
      workoutPreset: 'push',
      exercises: ['Incline Press', 'Cable Flyes'],
      vibe: 'moody-darkroom',
      targetDurationSeconds: 40,
    }
  );

  assert.equal(/basic[\s\-]*fit/i.test(plan.title), false);
  assert.equal(plan.shots.length, 2);
  assert.equal(plan.shots[0].isImpossibleAngle, true);
  assert.ok(plan.shots[0].cameraPos.x <= 5 && plan.shots[0].cameraPos.y >= 0.25);
  assert.equal(plan.shots[1].category, 'wide');
  assert.ok(DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.some((z) => z.id === plan.shots[1].zoneId));
});

test('normalizeScannedLocation produces brand-free mapped zones with valid 3D bounds', () => {
  const loc = normalizeScannedLocation({
    name: 'Basic-Fit Downtown Studio',
    zones: [
      { name: 'Main Loft', floor: 1, zoneType: 'free-weights', equipment: ['Barbells', 'Benches'] },
      { name: 'Upper Deck', floor: 2, zoneType: 'mezzanine', equipment: ['Squat Racks'] },
    ],
  });

  assert.equal(/basic[\s\-]*fit/i.test(loc.name), false);
  assert.equal(loc.floors, 2);
  assert.equal(loc.zones.length, 2);
  assert.equal(loc.zones[1].floor, 2);
});

test('scenePlanToStoryboard and scenePlanToScriptBlueprint convert cleanly into valid workspace documents', () => {
  const plan = createStarterPushDayScenePlan();
  const board = scenePlanToStoryboard(plan, DEFAULT_TWO_FLOOR_GYM_LOCATION);
  assert.equal(board.aspectRatio, '9:16');
  assert.equal(board.frames.length, 10);
  assert.ok(board.lightingNodes.length >= 4);
  assert.equal(board.timelineCues.length, 10);

  const script = scenePlanToScriptBlueprint(plan, DEFAULT_TWO_FLOOR_GYM_LOCATION, 32, 30);
  assert.equal(script.timeline.length, 6);
  assert.equal(script.dayNumber, 32);
  assert.ok(script.studioSetup.bRollNeeded.includes('[A]'));
});

test('sanitizeScenePlanForSync drops oversized AI still payloads to stay under Firestore 1MB ceiling', () => {
  const plan = createStarterPushDayScenePlan();
  const hugeDataUrl = `data:image/jpeg;base64,${'A'.repeat(160_000)}`;
  plan.shots = plan.shots.map((s) => ({ ...s, aiConceptImageDataUrl: hugeDataUrl }));

  assert.ok(estimateScenePlanBytes(plan) > SCENE_PLAN_SAFE_MAX_BYTES);
  const synced = sanitizeScenePlanForSync(plan);
  assert.ok(estimateScenePlanBytes(synced) <= SCENE_PLAN_SAFE_MAX_BYTES);
  assert.equal(synced.shots.some((s) => Boolean(s.aiConceptImageDataUrl)), false);
});

test('upgradeDefaultGymLocationIfStale and upgradeStarterScenePlanIfStale replace untouched gym defaults with neutral loft and empty starter plans', () => {
  const staleV1Gym = {
    ...DEFAULT_TWO_FLOOR_GYM_LOCATION,
    layoutVersion: 1,
    zones: DEFAULT_TWO_FLOOR_GYM_LOCATION.zones.slice(0, 8),
  };
  const upgradedLocs = upgradeDefaultGymLocationIfStale([staleV1Gym]);
  assert.equal(upgradedLocs[0].id, 'preset-room-loft-window');

  const staleStarter = {
    ...createStarterPushDayScenePlan(DEFAULT_TWO_FLOOR_GYM_LOCATION),
    shots: createStarterPushDayScenePlan(DEFAULT_TWO_FLOOR_GYM_LOCATION).shots.slice(0, 3),
  };
  const upgradedPlans = upgradeStarterScenePlanIfStale([staleStarter], DEFAULT_TWO_FLOOR_GYM_LOCATION);
  assert.equal(upgradedPlans.length, 0);
});

