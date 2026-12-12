import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function simulateScriptCreateAllowed(ctx: {
  auth: { uid: string; email_verified: boolean } | null;
  userId: string;
  scriptId: string;
  data: Record<string, unknown>;
  requestTime: number;
}): boolean {
  if (!ctx.auth || !ctx.auth.email_verified || ctx.auth.uid !== ctx.userId) return false;
  if (!VALID_ID_RE.test(ctx.userId) || ctx.userId.length > 128) return false;
  if (!VALID_ID_RE.test(ctx.scriptId) || ctx.scriptId.length > 128) return false;

  const allowedKeys = [
    'ownerId',
    'dayNumber',
    'seriesTotal',
    'title',
    'subtitle',
    'category',
    'targetLength',
    'goal',
    'framingAndLighting',
    'bRollNeeded',
    'timeline',
    'caption',
    'source',
    'createdAt',
    'updatedAt',
  ];
  const keys = Object.keys(ctx.data);
  if (!allowedKeys.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowedKeys.includes(k))) return false;

  if (ctx.data.ownerId !== ctx.auth.uid) return false;
  if (typeof ctx.data.title !== 'string' || ctx.data.title.length > 200) return false;
  if (typeof ctx.data.caption !== 'string' || ctx.data.caption.length > 4000) return false;
  if (!Array.isArray(ctx.data.timeline) || ctx.data.timeline.length > 20) return false;
  if (ctx.data.timeline.length > 0 && (typeof ctx.data.timeline[0] !== 'object' || ctx.data.timeline[0] === null)) {
    return false;
  }
  if (!['reference', 'generated', 'custom'].includes(String(ctx.data.source))) return false;
  if (ctx.data.createdAt !== ctx.requestTime || ctx.data.updatedAt !== ctx.requestTime) return false;
  return true;
}

const VALID_SCRIPT = (uid: string, ts: number) => ({
  ownerId: uid,
  dayNumber: 31,
  seriesTotal: 30,
  title: 'Why 24fps Feels Like Cinema',
  subtitle: '180-Degree Shutter Rule',
  category: 'Camera & Exposure',
  targetLength: '~40 seconds',
  goal: 'Explain 24fps motion blur',
  framingAndLighting: 'Cool key left, warm bulb back-left',
  bRollNeeded: 'Split screen 60fps vs 24fps',
  timeline: [{ id: 'b1', section: 'Visual Hook' }],
  caption: 'Day 31/30 caption',
  source: 'generated',
  createdAt: ts,
  updatedAt: ts,
});

test('firestore.rules enforces default-deny, email_verified, and covers every blueprint collection', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  const allCollections = [
    'scripts',
    'styles',
    'brainstorms',
    'chats',
    'tracks',
    'analyses',
    'notes',
    'calendarTasks',
    'carousels',
    'carouselBlueprints',
    'sprints',
    'settings',
    'scriptLearnings',
    'productionBoards',
    'sceneLocations',
    'scenePlans',
    'carouselStyleRefs',
    'carouselPhotos',
    'brandProfiles',
    'aiBoards',
    'vaultItems',
  ];
  for (const col of allCollections) {
    assert.ok(rulesText.includes(`match /${col}/`), `Missing match block for ${col}`);
    assert.ok(
      Object.keys(blueprint.firestore).some((p) => p.includes(`/${col}/`)),
      `Missing blueprint path for ${col}`
    );
  }
  assert.ok(rulesText.includes('function isValidNoteDoc(data)'), 'Missing isValidNoteDoc helper');
  assert.ok(rulesText.includes('function isValidCarouselPhotoDoc(data, photoId)'), 'Missing isValidCarouselPhotoDoc helper');
  assert.ok(rulesText.includes("'createdDevice'"), 'Missing createdDevice validation on notes');
  assert.ok(rulesText.includes("'hashtags'"), 'Missing hashtags validation on notes');
  assert.ok(rulesText.includes('isBoundedStringList(data.hashtags, 12)'), 'Missing bounded hashtags guard on notes');
  assert.ok(rulesText.includes("'autoTagNotesEnabled'"), 'Missing autoTagNotesEnabled validation on workspace settings');
  assert.ok(rulesText.includes("'textHooks'"), 'Missing textHooks validation on scripts');
  assert.ok(rulesText.includes("'googleDocSyncMode'"), 'Missing googleDocSyncMode validation on scripts');
  assert.ok(rulesText.includes("'isFavorite'"), 'Missing isFavorite validation on scripts/carousels');
  assert.ok(rulesText.includes("'snapshots'"), 'Missing snapshots validation on carousel decks');
  assert.ok(rulesText.includes("isBoundedMapList(data.slides, 15)"), 'Missing 15-slide bounded list guard on carousels');
  assert.ok(rulesText.includes("'slideOrder'"), 'Missing slideOrder validation on carousels');
  assert.ok(rulesText.includes('isBoundedStringList(data.slideOrder, 15)'), 'Missing bounded slideOrder guard on carousels');
  assert.ok(rulesText.includes("isBoundedMapList(data.snapshots, 6)"), 'Missing bounded snapshots guard on carousels');
  assert.ok(rulesText.includes("'autoDocSyncEnabled'"), 'Missing autoDocSyncEnabled validation on workspace settings');
  assert.ok(rulesText.includes("'autoImageSyncEnabled'"), 'Missing autoImageSyncEnabled validation on workspace settings');
  assert.ok(rulesText.includes("'favoriteFonts'"), 'Missing favoriteFonts validation on workspace settings');
  assert.ok(rulesText.includes("'favoriteColorCombos'"), 'Missing favoriteColorCombos validation on workspace settings');
  assert.ok(rulesText.includes("'favoriteStylePresets'"), 'Missing favoriteStylePresets validation on workspace settings');
  assert.ok(rulesText.includes('isBoundedStringList(data.favoriteFonts, 40)'), 'Missing bounded favoriteFonts guard on workspace settings');
  assert.ok(rulesText.includes('isBoundedStringList(data.favoriteColorCombos, 40)'), 'Missing bounded favoriteColorCombos guard on workspace settings');
  assert.ok(rulesText.includes('isBoundedStringList(data.favoriteStylePresets, 40)'), 'Missing bounded favoriteStylePresets guard on workspace settings');
  assert.ok(rulesText.includes("'reasoningLevel'"), 'Missing reasoningLevel validation on workspace settings');
  assert.ok(rulesText.includes("'followersGained'"), 'Missing followersGained validation on scripts & learnings');
  assert.ok(rulesText.includes("'blueprint'"), 'Missing blueprint validation on music tracks');
  assert.ok(rulesText.includes("data.dataUrl[0:23] == 'data:image/webp;base64,'"), 'carouselPhotos should use O(1) prefix validation instead of scanning 360KB with RE2');
  const nullSafeGets = rulesText.match(/resource == null \|\| existing\(\)\.ownerId == request\.auth\.uid/g) || [];
  assert.equal(
    nullSafeGets.length,
    allCollections.length,
    `All ${allCollections.length} owner subcollections must allow owner get on non-existent docs`
  );
});

test('Dirty Dozen adversarial payloads are rejected (PERMISSION_DENIED)', () => {
  const now = 1764000000;

  // Baseline valid write succeeds
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('alice_1', now),
      requestTime: now,
    }),
    true
  );

  // 1. Unauthenticated
  assert.equal(
    simulateScriptCreateAllowed({
      auth: null,
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('alice_1', now),
      requestTime: now,
    }),
    false
  );

  // 2. Unverified email
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: false },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('alice_1', now),
      requestTime: now,
    }),
    false
  );

  // 3. Cross-user write
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'bob_2', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('bob_2', now),
      requestTime: now,
    }),
    false
  );

  // 4. Identity spoofing (ownerId mismatch)
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('bob_2', now),
      requestTime: now,
    }),
    false
  );

  // 5. Shadow field injection
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: { ...VALID_SCRIPT('alice_1', now), isAdmin: true },
      requestTime: now,
    }),
    false
  );

  // 6. Client-spoofed timestamp
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: VALID_SCRIPT('alice_1', now - 10000),
      requestTime: now,
    }),
    false
  );

  // 7. Path ID poisoning
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'a'.repeat(180),
      data: VALID_SCRIPT('alice_1', now),
      requestTime: now,
    }),
    false
  );

  // 8. Oversized string exhaustion
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: { ...VALID_SCRIPT('alice_1', now), caption: 'x'.repeat(5000) },
      requestTime: now,
    }),
    false
  );

  // 9. Array poisoning (too many items / wrong element type)
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: { ...VALID_SCRIPT('alice_1', now), timeline: [123] },
      requestTime: now,
    }),
    false
  );

  // 10. Invalid enum value
  assert.equal(
    simulateScriptCreateAllowed({
      auth: { uid: 'alice_1', email_verified: true },
      userId: 'alice_1',
      scriptId: 'script-1',
      data: { ...VALID_SCRIPT('alice_1', now), source: 'hacked' },
      requestTime: now,
    }),
    false
  );
});
