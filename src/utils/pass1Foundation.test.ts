import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildProfileStorageKey,
  buildUserStorageKey,
  getActiveStorageScope,
  getScopedJson,
  purgeAllPrivateWorkspaceStorage,
  purgeUserScopedStorage,
  setActiveStorageScope,
  setScopedJson,
  type StorageLike,
} from './scopedStorage';
import {
  clearAllScriptStorage,
  loadScriptsFromStorage,
  syncScriptsToStorage,
} from './scriptStorage';
import {
  createProfileRecord,
  hydrateCreatorProfileRecord,
  hydrateProfileCollection,
  loadProfileCollectionFromStorage,
  saveProfileCollectionToStorage,
} from './creatorProfiles';
import {
  createNewAgentThread,
  loadActiveAgentThreadId,
  loadAgentThreadsFromStorage,
  saveAgentThreadsToStorage,
} from './copilotThreadUtils';
import {
  countCreatorMemoryRules,
  createEmptyCreatorMemoryStore,
  loadStoredCreatorMemory,
  saveStoredCreatorMemory,
} from './creatorMemoryUtils';
import {
  buildLocalVoiceDnaFallbackFromText,
  loadStoredVoiceDna,
  saveStoredVoiceDna,
} from './voiceDnaUtils';
import {
  createDefaultInstagramPulseState,
  loadInstagramPulseState,
  saveInstagramPulseState,
} from './instagramPulseUtils';
import {
  getLinkedAssets,
  linkAssetToAgent,
  resetEcosystemBusState,
  switchLinkedAssetsScope,
} from './ecosystemBus';
import {
  buildImmutableScriptPreImage,
  classifyScriptWriteIntent,
  extractDraftableScriptFromReply,
  reconcileNoteDeleteCascade,
  reconcileScriptDeleteCascade,
  reconcileScriptRenameCascade,
} from './agentWriteGuard';
import { CROSS_APP_COPILOT_TOOL_DECLARATIONS } from '../services/copilotCrossAppAgent';
import type { CalendarPlanItem, ProductionBoard, ScriptBlueprint } from '../types/script';

function installMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  const storage: StorageLike = {
    get length() {
      return store.size;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: storage,
    sessionStorage: storage,
  };
  (globalThis as unknown as { localStorage?: StorageLike }).localStorage = storage;
  (globalThis as unknown as { sessionStorage?: StorageLike }).sessionStorage = storage;
  return storage;
}

function makeScript(id: string, title: string, hook = 'Opening hook'): ScriptBlueprint {
  const now = new Date().toISOString();
  return {
    id,
    dayNumber: 1,
    seriesTotal: 1,
    title,
    subtitle: 'Short-form draft',
    category: 'Education',
    targetLength: '30s',
    goal: 'Educate viewers',
    studioSetup: {
      framingAndLighting: 'Close-up A-roll with softbox key',
      bRollNeeded: 'Desk product cutaways',
    },
    timeline: [],
    caption: 'Test caption',
    sections: [
      {
        label: 'Hook',
        timecode: '0:00-0:05',
        spoken_line: hook,
        visual_cue: 'Close-up A-roll',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

// =====================================================================
// PILLAR 1: USER-SCOPED STORAGE (ytm:v3:*) & SYNCHRONOUS SIGN-OUT PURGE
// =====================================================================

test('scopedStorage isolates Account A from Account B and purges cleanly on sign-out', () => {
  const storage = installMemoryStorage();
  setActiveStorageScope('uid-alpha', 'prof-1');
  assert.deepEqual(getActiveStorageScope(), { userId: 'uid-alpha', profileId: 'prof-1' });

  const userKeyA = buildUserStorageKey('uid-alpha', 'repurpose_queue');
  const userKeyB = buildUserStorageKey('uid-beta', 'repurpose_queue');
  const profKey = buildProfileStorageKey('uid-alpha', 'prof-1', 'brainstorm_session');
  assert.equal(userKeyA, 'ytm:v3:uid-alpha:repurpose_queue');
  assert.equal(profKey, 'ytm:v3:uid-alpha:prof-1:brainstorm_session');

  setScopedJson(userKeyA, [{ id: 'rp-1', title: 'Alpha Reel' }], storage);
  storage.setItem('cutline_saved_scripts_v1', JSON.stringify([{ id: 'legacy-1' }]));
  storage.setItem('ytm_repurpose_drafts_v1', JSON.stringify([{ id: 'legacy-rp' }]));

  // Account B must not see Account A's scoped data
  assert.deepEqual(getScopedJson(userKeyB, [], storage), []);

  // Synchronous sign-out purge wipes Account A + all legacy private keys
  purgeUserScopedStorage('uid-alpha', { localStorage: storage, sessionStorage: storage });
  assert.equal(storage.getItem(userKeyA), null);

  purgeAllPrivateWorkspaceStorage({ localStorage: storage, sessionStorage: storage });
  assert.equal(storage.getItem('cutline_saved_scripts_v1'), null);
  assert.equal(storage.getItem('ytm_repurpose_drafts_v1'), null);
});

test('scriptStorage isolates scripts by userId and never migrates legacy unscoped scripts into authenticated sessions', () => {
  const storage = installMemoryStorage();
  storage.setItem(
    'cutline_saved_scripts_v1',
    JSON.stringify([makeScript('legacy-otter', 'Legacy Unscoped Script')])
  );

  // Authenticated Account A sees zero legacy residue
  const freshA = loadScriptsFromStorage(storage, [], 'uid-fresh-a');
  assert.deepEqual(freshA.scripts, []);

  // Account A saves its own script
  syncScriptsToStorage(
    storage,
    [makeScript('sc-a1', 'Alpha Script')],
    {},
    [],
    'uid-fresh-a'
  );
  const loadedA = loadScriptsFromStorage(storage, [], 'uid-fresh-a');
  assert.equal(loadedA.scripts.length, 1);
  assert.equal(loadedA.scripts[0].title, 'Alpha Script');

  // Account B sees zero scripts from Account A
  const loadedB = loadScriptsFromStorage(storage, [], 'uid-fresh-b');
  assert.deepEqual(loadedB.scripts, []);

  // Clearing script storage removes all entries
  clearAllScriptStorage(storage, 'uid-fresh-a');
  assert.deepEqual(loadScriptsFromStorage(storage, [], 'uid-fresh-a').scripts, []);
});

// =====================================================================
// PILLAR 2: ZERO FRESH-ACCOUNT DEMO AUTO-SEEDING
// =====================================================================

test('createProfileRecord and hydrateCreatorProfileRecord never inherit Profile 1 or demo defaults when clean', () => {
  installMemoryStorage();

  const baseCollection = hydrateProfileCollection(null);
  const { created: blankProfile } = createProfileRecord(
    baseCollection,
    'Profile 2 — Fitness',
    {
      niche: 'Strength & Mobility',
      seedFromActiveDefaults: false,
    }
  );

  assert.equal(blankProfile.niche, 'Strength & Mobility');
  assert.equal(countCreatorMemoryRules(blankProfile.creatorMemory), 0);
  assert.deepEqual(blankProfile.radarProfile?.interestTags ?? [], []);
  assert.equal(blankProfile.voiceDna, null);

  const hydratedEmpty = hydrateCreatorProfileRecord({
    id: 'prof-empty',
    name: 'Blank Creator',
    niche: '',
    radarProfile: {
      nicheLabel: '',
      nicheKey: '',
      voiceSummary: '',
      interestTags: [],
    },
    creatorMemory: createEmptyCreatorMemoryStore(),
    voiceDna: null,
  });

  assert.equal(hydratedEmpty.niche, '');
  assert.equal(hydratedEmpty.radarProfile?.nicheLabel ?? '', '');
  assert.deepEqual(hydratedEmpty.radarProfile?.interestTags ?? [], []);
});

// =====================================================================
// PILLAR 3: STRICT (userId, activeProfileId) MULTI-PROFILE PARTITIONING
// =====================================================================

test('multi-profile state partitions AI Agent threads, Creator Memory, Voice DNA, IG Pulse, and Linked Assets strictly by (userId, activeProfileId)', () => {
  const storage = installMemoryStorage();

  // 1. AI Agent threads
  const t1 = {
    ...createNewAgentThread({ userId: 'uid-1', contextScope: 'auto' }),
    id: 'thread-p1',
    title: 'Filmmaking Chat',
  };
  const t2 = {
    ...createNewAgentThread({ userId: 'uid-1', contextScope: 'auto' }),
    id: 'thread-p2',
    title: 'Cooking Chat',
  };
  saveAgentThreadsToStorage('uid-1', [t1], t1.id, 'profile-1');
  saveAgentThreadsToStorage('uid-1', [t2], t2.id, 'profile-2');

  assert.equal(loadAgentThreadsFromStorage('uid-1', 'profile-1')[0].title, 'Filmmaking Chat');
  assert.equal(loadActiveAgentThreadId('uid-1', 'profile-1'), 'thread-p1');
  assert.equal(loadAgentThreadsFromStorage('uid-1', 'profile-2')[0].title, 'Cooking Chat');
  assert.equal(loadActiveAgentThreadId('uid-1', 'profile-2'), 'thread-p2');
  assert.deepEqual(loadAgentThreadsFromStorage('uid-2', 'profile-1'), []);

  // 2. Creator Memory
  const nowIso = new Date().toISOString();
  const mem1 = {
    ...createEmptyCreatorMemoryStore(nowIso),
    activeContext: [
      {
        id: 'r1',
        text: 'Filmmaking gear breakdowns',
        category: 'activeContext' as const,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
  };
  const mem2 = {
    ...createEmptyCreatorMemoryStore(nowIso),
    activeContext: [
      {
        id: 'r2',
        text: '30-minute plant-based dinners',
        category: 'activeContext' as const,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
  };
  saveStoredCreatorMemory(mem1, 'uid-1', 'profile-1');
  saveStoredCreatorMemory(mem2, 'uid-1', 'profile-2');
  assert.equal(
    loadStoredCreatorMemory('uid-1', 'profile-1').activeContext[0]?.text,
    'Filmmaking gear breakdowns'
  );
  assert.equal(
    loadStoredCreatorMemory('uid-1', 'profile-2').activeContext[0]?.text,
    '30-minute plant-based dinners'
  );

  // 3. Voice DNA
  const voice1 = {
    ...buildLocalVoiceDnaFallbackFromText('Here is why your camera exposure is flat.', 140),
    toneAndEnergy: 'Cinematic & technical',
  };
  const voice2 = {
    ...buildLocalVoiceDnaFallbackFromText('Let us simmer this garlic pasta sauce fast.', 165),
    toneAndEnergy: 'Warm kitchen energy',
  };
  saveStoredVoiceDna(voice1, 'uid-1', 'profile-1');
  saveStoredVoiceDna(voice2, 'uid-1', 'profile-2');
  assert.equal(loadStoredVoiceDna('uid-1', 'profile-1')?.toneAndEnergy, 'Cinematic & technical');
  assert.equal(loadStoredVoiceDna('uid-1', 'profile-2')?.toneAndEnergy, 'Warm kitchen energy');

  // 4. Instagram Pulse
  saveInstagramPulseState(
    createDefaultInstagramPulseState('@cinema_creator'),
    'uid-1',
    'profile-1'
  );
  saveInstagramPulseState(
    createDefaultInstagramPulseState('@chef_creator'),
    'uid-1',
    'profile-2'
  );
  assert.equal(
    loadInstagramPulseState('', 'uid-1', 'profile-1').instagramUrlOrHandle,
    '@cinema_creator'
  );
  assert.equal(
    loadInstagramPulseState('', 'uid-1', 'profile-2').instagramUrlOrHandle,
    '@chef_creator'
  );

  // 5. Ecosystem Bus linked assets
  switchLinkedAssetsScope('uid-1', 'profile-1');
  linkAssetToAgent({ id: 'asset-p1', type: 'script', title: 'Camera Rig Script' });
  assert.equal(getLinkedAssets().length, 1);

  switchLinkedAssetsScope('uid-1', 'profile-2');
  assert.equal(getLinkedAssets().length, 0);
  linkAssetToAgent({ id: 'asset-p2', type: 'script', title: 'Sourdough Hook' });
  assert.equal(getLinkedAssets()[0].title, 'Sourdough Hook');

  switchLinkedAssetsScope('uid-1', 'profile-1');
  assert.equal(getLinkedAssets()[0].title, 'Camera Rig Script');

  resetEcosystemBusState();
  assert.equal(getLinkedAssets().length, 0);

  // 6. CreatorProfilesCollection persists activeProfileId = profile-2 across reload
  const base = hydrateProfileCollection(null);
  const { collection: withP2, created: p2 } = createProfileRecord(base, 'Kitchen', {
    niche: 'Cooking',
    seedFromActiveDefaults: false,
  });
  saveProfileCollectionToStorage(
    { ...withP2, activeProfileId: p2.id },
    storage,
    'uid-1'
  );
  const reloaded = loadProfileCollectionFromStorage(undefined, storage, 'uid-1');
  assert.equal(reloaded.activeProfileId, p2.id);
  const accountBLoaded = loadProfileCollectionFromStorage(undefined, storage, 'uid-2');
  assert.notEqual(accountBLoaded.activeProfileId, p2.id);
});

// =====================================================================
// PILLAR 4: SAFE AI AGENT WRITES, create_script vs update_script,
//           IMMUTABLE PRE-IMAGE UNDO & RENAME/DELETE CASCADES
// =====================================================================

test('AI Agent tool schema separates create_script (no scriptId) from update_script and removes create_or_update_script', () => {
  const names = CROSS_APP_COPILOT_TOOL_DECLARATIONS.map((d) => d.name);
  assert.ok(names.includes('create_script'), 'create_script must be declared');
  assert.ok(names.includes('update_script'), 'update_script must be declared');
  assert.ok(!names.includes('create_or_update_script'), 'legacy create_or_update_script must be removed');

  const createDecl = CROSS_APP_COPILOT_TOOL_DECLARATIONS.find((d) => d.name === 'create_script');
  const createProps = Object.keys(
    (createDecl?.parameters as { properties?: Record<string, unknown> })?.properties || {}
  );
  assert.ok(!createProps.includes('scriptId'), 'create_script must NOT accept scriptId');
  assert.ok(!createProps.includes('activeScriptId'), 'create_script must NOT accept activeScriptId');

  const updateDecl = CROSS_APP_COPILOT_TOOL_DECLARATIONS.find((d) => d.name === 'update_script');
  const updateProps = Object.keys(
    (updateDecl?.parameters as { properties?: Record<string, unknown> })?.properties || {}
  );
  assert.ok(updateProps.includes('targetScriptId'), 'update_script must require targetScriptId');
});

test('classifyScriptWriteIntent enforces Read-Only Default, explicit create_new, and named-target update_existing', () => {
  const existing = [
    { id: 'sc-1', title: 'Morning Routine' },
    { id: 'sc-2', title: '3 Lighting Mistakes' },
  ];

  // Conversational drafting & explicit prohibitions MUST stay read-only
  assert.equal(
    classifyScriptWriteIntent('write a hook about morning coffee', existing).mode,
    'read_only'
  );
  assert.equal(
    classifyScriptWriteIntent('give me a 20-second hook + CTA for creators', existing).mode,
    'read_only'
  );
  assert.equal(
    classifyScriptWriteIntent('give me 3 hook ideas, do NOT create a script', existing).mode,
    'read_only'
  );
  assert.equal(
    classifyScriptWriteIntent('brainstorm angles for Morning Routine, do not save anything', existing).mode,
    'read_only'
  );
  // Unnamed update request must NOT silently overwrite an active script
  assert.equal(
    classifyScriptWriteIntent('update my script with a stronger hook', existing).mode,
    'read_only'
  );

  // Explicit new script creation
  assert.equal(
    classifyScriptWriteIntent('create a new script about Sony FX30 low-light settings in Script Studio', existing).mode,
    'create_new'
  );

  // Explicit update of a named existing script
  const namedUpdate = classifyScriptWriteIntent(
    'tighten the hook in Morning Routine',
    existing
  );
  assert.equal(namedUpdate.mode, 'update_existing');
  assert.equal(namedUpdate.matchedScript?.id, 'sc-1');
});

test('buildImmutableScriptPreImage isolates snapshot from later mutations & extractDraftableScriptFromReply detects hook/CTA replies', () => {
  const original = makeScript('sc-99', 'Original Title', 'Original Hook');
  const preImage = buildImmutableScriptPreImage(original);

  // Mutate original in place
  original.title = 'Mutated Title';
  original.sections![0].spoken_line = 'Mutated Hook';

  assert.equal(preImage.title, 'Original Title');
  assert.equal(preImage.sections![0].spoken_line, 'Original Hook');

  const draftable = extractDraftableScriptFromReply(
    'Hook: Stop spending $2,000 on lenses before fixing your lighting.\nBody: Put a single softbox at 45 degrees and drop your ISO.\nCTA: Comment LIGHT for my 3-point diagram.'
  );
  assert.ok(draftable !== null, 'Should detect hook + CTA conversational reply');
  assert.ok(draftable!.title.length > 0);

  assert.equal(extractDraftableScriptFromReply('Sounds good! Let me know.'), null);
});

test('rename and delete cascades propagate script titles and detach orphan references cleanly', () => {
  const now = new Date().toISOString();
  const calendarTasks: CalendarPlanItem[] = [
    {
      id: 't1',
      title: 'Old Script Name',
      dateKey: '2026-12-15',
      category: 'film',
      priority: 'important',
      completed: false,
      linkedScriptId: 'sc-1',
      linkedNoteId: 'note-1',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 't2',
      title: 'Other Task',
      dateKey: '2026-12-16',
      category: 'edit',
      priority: 'normal',
      completed: false,
      linkedScriptId: 'sc-2',
      linkedNoteId: 'note-2',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const productionBoards: ProductionBoard[] = [
    {
      id: 'sb-1',
      title: 'Old Script Name',
      subtitle: 'Reel storyboard',
      linkedScriptId: 'sc-1',
      totalDurationSeconds: 30,
      aspectRatio: '9:16',
      lightingPresetName: 'Studio Key',
      frames: [],
      lightingNodes: [],
      canvasItems: [],
      drawings: [],
      timelineCues: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sb-2',
      title: 'Unrelated Board',
      subtitle: 'Other board',
      linkedScriptId: 'sc-2',
      totalDurationSeconds: 45,
      aspectRatio: '9:16',
      lightingPresetName: 'Natural',
      frames: [],
      lightingNodes: [],
      canvasItems: [],
      drawings: [],
      timelineCues: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  // Rename cascade
  const renamed = reconcileScriptRenameCascade(
    'sc-1',
    'Old Script Name',
    'Renamed Viral Hook',
    calendarTasks,
    productionBoards
  );
  assert.equal(renamed.changedCalendarTasks.length, 1);
  assert.equal(renamed.calendarTasks[0].title, 'Renamed Viral Hook');
  assert.equal(renamed.changedProductionBoards.length, 1);
  assert.equal(renamed.productionBoards[0].title, 'Renamed Viral Hook');
  assert.equal(renamed.calendarTasks[1].title, 'Other Task');

  // Script delete cascade
  const deletedScript = reconcileScriptDeleteCascade(
    'sc-1',
    renamed.calendarTasks,
    renamed.productionBoards
  );
  assert.equal(deletedScript.changedCalendarTasks.length, 1);
  assert.equal(deletedScript.calendarTasks[0].linkedScriptId, undefined);
  assert.equal(deletedScript.changedProductionBoards.length, 1);
  assert.equal(deletedScript.productionBoards[0].linkedScriptId, undefined);

  // Note delete cascade
  const deletedNote = reconcileNoteDeleteCascade(
    'note-1',
    deletedScript.calendarTasks
  );
  assert.equal(deletedNote.changedCalendarTasks.length, 1);
  assert.equal(deletedNote.calendarTasks[0].linkedNoteId, undefined);
  assert.equal(deletedNote.calendarTasks[1].linkedNoteId, 'note-2');
});
