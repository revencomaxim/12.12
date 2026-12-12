import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import {
  LEGACY_SCRIPTS_STORAGE_KEY,
  SCRIPTS_INDEX_STORAGE_KEY,
  clearAllScriptStorage,
  compressScriptPayload,
  decompressScriptPayload,
  getScriptItemStorageKey,
  loadScriptsFromStorage,
  syncScriptsToStorage,
  type StorageLike,
} from './scriptStorage';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  public setCalls: string[] = [];
  public removeCalls: string[] = [];

  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.setCalls.push(key);
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.removeCalls.push(key);
    this.map.delete(key);
  }

  resetStats(): void {
    this.setCalls = [];
    this.removeCalls = [];
  }
}

function makeScript(id: string, title: string, updatedAt = '2026-11-26T10:00:00.000Z'): ScriptBlueprint {
  return {
    id,
    dayNumber: 31,
    seriesTotal: 30,
    title,
    subtitle: 'Locking the 180-Degree Shutter Rule',
    category: 'Camera & Exposure',
    targetLength: '~40 seconds',
    goal: 'Show why filming everyday gym action in 60fps looks like TV news and how 24fps at 1/50 adds cinema weight.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing, cool key light on left, warm tungsten accent behind.',
      bRollNeeded: 'Split-screen: 60fps rigid dumbbell curl vs 24fps motion-blur curl; shutter dial close-up.',
    },
    timeline: [
      {
        id: `${id}-b1`,
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen comparison with moody gym contrast',
        onScreenText: 'STOP SHOOTING 60FPS',
        spokenScript: 'If your gym reels look like a TV broadcast instead of a film, check your frame rate.',
      },
      {
        id: `${id}-b2`,
        timeSegment: '0:04 – 0:14',
        section: 'Step 1',
        visualCue: 'Close-up of shutter dial locking to 1/50',
        onScreenText: 'LOCK 24FPS / 1/50',
        spokenScript: 'Lock 24fps and double your shutter speed to 1 over 50 so every movement carries weight.',
      },
    ],
    caption: 'Day 31/30 🎬 Why 60fps ruins cinematic footage — plus exact ND filter workflow! 🔥 #filmmaking',
    createdAt: updatedAt,
    updatedAt,
  };
}

describe('scriptStorage compression and granular sync', () => {
  it('losslessly compresses and decompresses script JSON including Unicode and emojis', () => {
    const script = makeScript('s1', 'Why 60fps Ruins Cinematic Footage 🎬 — 日本語 & Café');
    const raw = JSON.stringify(script);
    const compressed = compressScriptPayload(raw);

    assert.ok(compressed.startsWith('lz1:'), 'Expected realistic script JSON to use lz1 compression');
    assert.ok(
      compressed.length < raw.length,
      `Expected compressed (${compressed.length}) < raw (${raw.length})`
    );
    const restored = decompressScriptPayload(compressed);
    assert.equal(restored, raw);
    assert.deepEqual(JSON.parse(restored), script);
  });

  it('migrates legacy monolithic cutline_saved_scripts_v1 into granular compressed v2 entries', () => {
    const storage = new MemoryStorage();
    const s1 = makeScript('s1', 'First Film');
    const s2 = makeScript('s2', 'Second Film');
    storage.setItem(LEGACY_SCRIPTS_STORAGE_KEY, JSON.stringify([s1, s2]));

    const loaded = loadScriptsFromStorage(storage, []);
    assert.equal(loaded.migratedFromLegacy, true);
    assert.equal(loaded.scripts.length, 2);
    assert.equal(loaded.scripts[0].title, 'First Film');
    assert.equal(loaded.scripts[1].title, 'Second Film');

    // Legacy monolithic key removed, v2 index + per-script items present
    assert.equal(storage.getItem(LEGACY_SCRIPTS_STORAGE_KEY), null);
    assert.ok(storage.getItem(SCRIPTS_INDEX_STORAGE_KEY));
    assert.ok(storage.getItem(getScriptItemStorageKey('s1')));
    assert.ok(storage.getItem(getScriptItemStorageKey('s2')));
  });

  it('writes ONLY the modified script key on edit and skips index write when order is unchanged', () => {
    const storage = new MemoryStorage();
    const scripts = [
      makeScript('s1', 'Script One'),
      makeScript('s2', 'Script Two'),
      makeScript('s3', 'Script Three'),
    ];

    const initial = syncScriptsToStorage(storage, scripts, {});
    assert.deepEqual(initial.writtenIds, ['s1', 's2', 's3']);
    assert.equal(initial.indexUpdated, true);

    storage.resetStats();

    // Edit ONLY s2
    const updatedScripts = scripts.map((s) =>
      s.id === 's2'
        ? { ...s, title: 'Script Two (Edited)', updatedAt: '2026-11-26T10:05:00.000Z' }
        : s
    );
    const next = syncScriptsToStorage(
      storage,
      updatedScripts,
      initial.fingerprints,
      scripts.map((s) => s.id)
    );

    assert.deepEqual(next.writtenIds, ['s2']);
    assert.deepEqual(next.removedIds, []);
    assert.equal(next.indexUpdated, false);
    assert.deepEqual(storage.setCalls, [getScriptItemStorageKey('s2')]);

    // Verify reload reads updated script accurately
    const reloaded = loadScriptsFromStorage(storage, []);
    assert.equal(reloaded.scripts.find((s) => s.id === 's2')?.title, 'Script Two (Edited)');
  });

  it('deletes only the removed script key and updates the index', () => {
    const storage = new MemoryStorage();
    const scripts = [makeScript('s1', 'Keep Me'), makeScript('s2', 'Delete Me')];
    const initial = syncScriptsToStorage(storage, scripts, {});

    storage.resetStats();
    const remaining = [scripts[0]];
    const next = syncScriptsToStorage(
      storage,
      remaining,
      initial.fingerprints,
      scripts.map((s) => s.id)
    );

    assert.deepEqual(next.writtenIds, []);
    assert.deepEqual(next.removedIds, ['s2']);
    assert.equal(next.indexUpdated, true);
    assert.equal(storage.getItem(getScriptItemStorageKey('s2')), null);
    assert.ok(storage.getItem(getScriptItemStorageKey('s1')));
  });

  it('skips individually corrupted entries without losing healthy scripts and clears cleanly', () => {
    const storage = new MemoryStorage();
    const scripts = [makeScript('s1', 'Healthy One'), makeScript('s2', 'Corrupt One')];
    syncScriptsToStorage(storage, scripts, {});
    storage.setItem(getScriptItemStorageKey('s2'), 'lz1:\u9999\u9999invalid');

    const loaded = loadScriptsFromStorage(storage, []);
    assert.equal(loaded.scripts.length, 1);
    assert.equal(loaded.scripts[0].id, 's1');

    clearAllScriptStorage(storage);
    assert.equal(storage.length, 0);
  });
});
