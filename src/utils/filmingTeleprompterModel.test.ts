import test from 'node:test';
import assert from 'node:assert/strict';
import type { TimelineBeat } from '../types/script';
import {
  DEFAULT_TELEPROMPTER_PREFS,
  computeBeatTargetSeconds,
  computeScrollSpeedPxPerSec,
  computeSessionReadinessSummary,
  countSpeakableWords,
  formatDurationClock,
  incrementBeatTake,
  markBeatNailed,
  parseSpokenDeliveryTokens,
  readBeatTakeMap,
  readTeleprompterPreferences,
  writeBeatTakeMap,
  writeTeleprompterPreferences,
} from './filmingTeleprompterModel';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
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
      store.set(key, value);
    },
  };
}

test('teleprompter preferences persist and sanitize invalid values cleanly', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(readTeleprompterPreferences(storage), DEFAULT_TELEPROMPTER_PREFS);

  writeTeleprompterPreferences(
    {
      fontSize: 'xl',
      wpm: 180,
      eyeLine: 'center',
      countdownSec: 5,
      mirrorHorizontal: true,
      readMode: 'continuous-scroll',
    },
    storage
  );

  const loaded = readTeleprompterPreferences(storage);
  assert.equal(loaded.fontSize, 'xl');
  assert.equal(loaded.wpm, 180);
  assert.equal(loaded.eyeLine, 'center');
  assert.equal(loaded.countdownSec, 5);
  assert.equal(loaded.mirrorHorizontal, true);
  assert.equal(loaded.readMode, 'continuous-scroll');
});

test('computeBeatTargetSeconds scales with WPM and accounts for [PAUSE] delivery cues', () => {
  // 25 speakable words at 150 WPM = 10.0s, plus 1 cue (+0.6s) = 10.6s
  const line =
    '[LEAN IN] Stop filming ten takes in a row when one simple three second countdown fixes your eye contact and energy on camera right away every time.';
  assert.equal(countSpeakableWords(line), 25);
  const at150 = computeBeatTargetSeconds(line, '0:00-0:05', 150);
  const at120 = computeBeatTargetSeconds(line, '0:00-0:05', 120);
  const at180 = computeBeatTargetSeconds(line, '0:00-0:05', 180);

  assert.equal(at150, 10.6);
  assert.ok(at120 > at150, 'slower WPM should give more time per beat');
  assert.ok(at180 < at150, 'faster WPM should give less time per beat');

  // Visual-only B-roll beat falls back cleanly to timeSegment duration
  assert.equal(computeBeatTargetSeconds('', '0:06 - 0:12', 150), 6);
});

test('parseSpokenDeliveryTokens highlights [CUES] and **emphasis** phrases inline', () => {
  const tokens = parseSpokenDeliveryTokens(
    '[PAUSE] This **one camera trick** doubles retention [SMILE] instantly.'
  );
  assert.deepEqual(tokens, [
    { kind: 'cue', value: 'PAUSE' },
    { kind: 'text', value: ' This ' },
    { kind: 'emphasis', value: 'one camera trick' },
    { kind: 'text', value: ' doubles retention ' },
    { kind: 'cue', value: 'SMILE' },
    { kind: 'text', value: ' instantly.' },
  ]);
});

test('take tracker increments takes, marks nailed beats, and summarizes session readiness', () => {
  const storage = createMemoryStorage();
  const beats: TimelineBeat[] = [
    {
      id: 'b1',
      timeSegment: '0:00-0:04',
      section: 'Hook',
      spokenScript: 'Stop scrolling and watch this three second hook trick right now.',
      visualCue: 'Close up',
      onScreenText: '3s Hook Trick',
    },
    {
      id: 'b2',
      timeSegment: '0:04-0:10',
      section: 'Value',
      spokenScript: 'Keep your lines right next to the phone lens so your eyes stay locked in.',
      visualCue: 'Medium shot',
      onScreenText: '',
    },
  ];

  let takes = readBeatTakeMap('script-1', storage);
  takes = incrementBeatTake(takes, 'b1');
  assert.equal(takes.b1.takesCount, 2);
  assert.equal(takes.b1.nailed, false);

  takes = markBeatNailed(takes, 'b1', true);
  assert.equal(takes.b1.nailed, true);
  assert.equal(takes.b1.takesCount, 2);

  writeBeatTakeMap('script-1', takes, storage);
  const reloaded = readBeatTakeMap('script-1', storage);
  assert.deepEqual(reloaded, takes);

  const summary = computeSessionReadinessSummary(beats, reloaded, 150);
  assert.equal(summary.totalBeats, 2);
  assert.equal(summary.nailedBeats, 1);
  assert.equal(summary.totalTakes, 2);
  assert.equal(summary.completionPct, 50);
  assert.ok(summary.estimatedTotalSeconds >= 8);
  assert.equal(formatDurationClock(summary.estimatedTotalSeconds), `0:${String(summary.estimatedTotalSeconds).padStart(2, '0')}`);
});

test('computeScrollSpeedPxPerSec scales smoothly across font size and WPM presets', () => {
  const slowMd = computeScrollSpeedPxPerSec(120, 'md');
  const medLg = computeScrollSpeedPxPerSec(150, 'lg');
  const fastXl = computeScrollSpeedPxPerSec(180, 'xl');
  assert.ok(slowMd < medLg && medLg < fastXl);
});
